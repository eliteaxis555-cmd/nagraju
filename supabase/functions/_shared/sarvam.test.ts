/**
 * Local smoke tests for the shared Sarvam transport and safe logging helper.
 * Zero dependencies — run with `node --test supabase/functions/_shared/sarvam.test.ts`.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { buildInteractionPath, DEFAULT_TIMEOUT_MS, SarvamError, sarvamRequest } from './sarvam.ts';
import { maskPhoneForLog, redactPii, safeLog } from './log.ts';

const FIXTURE_KEY = 'sarvam-fixture-key-do-not-commit-001';
const FIXTURE_PHONE = '+91 98765 43210';
const FIXTURE_TRANSCRIPT = 'fixture transcript words that must never be logged';

type ResponsePlan = { status: number; body?: unknown; headers?: Record<string, string> };

function makeResponse(status: number, body: unknown, headers: Record<string, string> = {}) {
  const raw =
    body === undefined ? '' : typeof body === 'string' ? body : JSON.stringify(body);
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: {
      get(name: string): string | null {
        const lower = name.toLowerCase();
        for (const key of Object.keys(headers)) {
          if (key.toLowerCase() === lower) return headers[key];
        }
        return null;
      },
    },
    text: async () => raw,
  };
}

function createFetch(script: Array<ResponsePlan | Error>) {
  const calls: Array<{ url: string; init: any }> = [];
  const fetchImpl = async (url: string, init: any) => {
    const index = calls.length;
    calls.push({ url, init });
    const plan = script[Math.min(index, script.length - 1)];
    if (plan instanceof Error) throw plan;
    return makeResponse(plan.status, plan.body, plan.headers ?? {});
  };
  return { calls, fetchImpl };
}

function createSleep() {
  const delays: number[] = [];
  const sleep = async (ms: number) => {
    delays.push(ms);
  };
  return { delays, sleep };
}

async function withCapturedLogs(fn: (lines: string[]) => Promise<void>): Promise<void> {
  const lines: string[] = [];
  const originals = {
    log: console.log,
    warn: console.warn,
    error: console.error,
    info: console.info,
    debug: console.debug,
  };
  const capture = (...args: unknown[]) => {
    lines.push(args.map((a) => (typeof a === 'string' ? a : String(a))).join(' '));
  };
  console.log = capture;
  console.warn = capture;
  console.error = capture;
  console.info = capture;
  console.debug = capture;
  try {
    await fn(lines);
  } finally {
    console.log = originals.log;
    console.warn = originals.warn;
    console.error = originals.error;
    console.info = originals.info;
    console.debug = originals.debug;
  }
}

test('sarvamRequest passes through a successful JSON body and sends the caller key as X-API-Key', async () => {
  const { calls, fetchImpl } = createFetch([
    { status: 200, body: { ok: true, id: 'interaction-1' } },
  ]);
  const { delays, sleep } = createSleep();

  const result = await sarvamRequest(
    'GET',
    '/api/analytics/v1/org/ws/interactions',
    null,
    FIXTURE_KEY,
    { fetchImpl, sleep },
  );

  assert.deepEqual(result, { ok: true, id: 'interaction-1' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].init.method, 'GET');
  assert.equal(calls[0].init.headers['X-API-Key'], FIXTURE_KEY);
  assert.equal(
    calls[0].url,
    'https://apps.sarvam.ai/api/analytics/v1/org/ws/interactions',
  );
  assert.deepEqual(delays, []);
});

test('sarvamRequest sends X-API-Key with the caller key on initial and retry attempts', async () => {
  const { calls, fetchImpl } = createFetch([
    { status: 500 },
    { status: 200, body: { ok: true } },
  ]);
  const { sleep } = createSleep();

  await withCapturedLogs(async (lines) => {
    const result = await sarvamRequest('GET', '/api/v1/test', null, FIXTURE_KEY, {
      fetchImpl,
      sleep,
    });
    assert.deepEqual(result, { ok: true });
    for (const line of lines) assert.ok(!line.includes(FIXTURE_KEY));
  });

  assert.equal(calls.length, 2);
  assert.equal(calls[0].init.headers['X-API-Key'], FIXTURE_KEY);
  assert.equal(calls[1].init.headers['X-API-Key'], FIXTURE_KEY);
});

test('sarvamRequest retries 429 on a safe GET then succeeds', async () => {
  const { calls, fetchImpl } = createFetch([
    { status: 429 },
    { status: 200, body: { ok: true } },
  ]);
  const { delays, sleep } = createSleep();

  await withCapturedLogs(async () => {
    const result = await sarvamRequest('GET', '/api/v1/ratelimited', null, FIXTURE_KEY, {
      fetchImpl,
      sleep,
    });
    assert.deepEqual(result, { ok: true });
  });

  assert.equal(calls.length, 2);
  assert.equal(delays.length, 1);
  assert.ok(delays[0] > 0);
});

test('sarvamRequest exhausts a repeatedly failing GET after exactly 3 attempts and 2 sleeps', async () => {
  const { calls, fetchImpl } = createFetch([
    { status: 500 },
    { status: 500 },
    { status: 500 },
  ]);
  const { delays, sleep } = createSleep();

  await withCapturedLogs(async (lines) => {
    await assert.rejects(
      () =>
        sarvamRequest('GET', '/api/v1/test', null, FIXTURE_KEY, {
          fetchImpl,
          sleep,
        }),
      (err: unknown) => {
        assert.ok(err instanceof SarvamError);
        assert.equal(err.status, 500);
        assert.equal(err.category, 'http');
        assert.equal(err.attempts, 3);
        const serialized = `${err.message} ${JSON.stringify(err)} ${String(err.stack ?? '')}`;
        assert.ok(!serialized.includes(FIXTURE_KEY));
        return true;
      },
    );
    assert.ok(lines.length >= 3);
    for (const line of lines) assert.ok(!line.includes(FIXTURE_KEY));
  });

  assert.equal(calls.length, 3);
  assert.equal(delays.length, 2);
});

test('sarvamRequest does not retry a create-style POST after a timeout', async () => {
  let aborted = false;
  let signalSeen: AbortSignal | undefined;
  const calls: Array<{ url: string; init: any }> = [];
  const fetchImpl = (url: string, init: any) => {
    calls.push({ url, init });
    signalSeen = init.signal;
    return new Promise((_resolve, reject) => {
      init.signal.addEventListener('abort', () => {
        aborted = true;
        reject(new Error('aborted'));
      });
    });
  };
  const { delays, sleep } = createSleep();

  await withCapturedLogs(async (lines) => {
    await assert.rejects(
      () =>
        sarvamRequest(
          'POST',
          '/api/app-authoring/v1/deployments',
          { name: 'staging', phone: FIXTURE_PHONE, transcript: FIXTURE_TRANSCRIPT },
          FIXTURE_KEY,
          { fetchImpl, sleep, timeoutMs: 15 },
        ),
      (err: unknown) => {
        assert.ok(err instanceof SarvamError);
        assert.equal(err.category, 'timeout');
        assert.equal(err.status, null);
        assert.equal(err.attempts, 1);
        return true;
      },
    );
    assert.ok(lines.length > 0);
    for (const line of lines) {
      assert.ok(!line.includes(FIXTURE_KEY));
      assert.ok(!line.includes('9876543210'));
      assert.ok(!line.includes(FIXTURE_TRANSCRIPT));
    }
  });

  assert.equal(calls.length, 1);
  assert.equal(aborted, true);
  assert.equal(signalSeen?.aborted, true);
  assert.deepEqual(delays, []);
});

test('sarvamRequest aborts a hanging fetch on timeout and throws a typed SarvamError', async () => {
  const signals: AbortSignal[] = [];
  const fetchImpl = (_url: string, init: any) => {
    signals.push(init.signal);
    return new Promise((_resolve, reject) => {
      init.signal.addEventListener('abort', () => reject(new Error('timed out')));
    });
  };
  const { sleep } = createSleep();

  await withCapturedLogs(async () => {
    await assert.rejects(
      () =>
        sarvamRequest('GET', '/api/v1/slow', null, FIXTURE_KEY, {
          fetchImpl,
          sleep,
          timeoutMs: 10,
        }),
      (err: unknown) =>
        err instanceof SarvamError &&
        err.category === 'timeout' &&
        err.status === null &&
        err.attempts === 1,
    );
  });

  assert.equal(signals.length, 1);
  assert.equal(signals[0].aborted, true);
});

test('sarvam.ts log output never contains the key, a fixture phone number or fixture transcript text', async () => {
  const { fetchImpl } = createFetch([
    { status: 500 },
    { status: 500 },
    { status: 500 },
  ]);
  const { sleep } = createSleep();
  const body = { phone: FIXTURE_PHONE, transcript: FIXTURE_TRANSCRIPT };

  await withCapturedLogs(async (lines) => {
    await assert.rejects(() =>
      sarvamRequest(
        'GET',
        '/api/v1/test?phone=%2B919876543210',
        body,
        FIXTURE_KEY,
        { fetchImpl, sleep },
      ),
    );
    assert.ok(lines.length >= 3);
    for (const line of lines) {
      assert.ok(!line.includes(FIXTURE_KEY));
      assert.ok(!line.includes('9876543210'));
      assert.ok(!line.includes('98765'));
      assert.ok(!line.includes('43210'));
      assert.ok(!line.includes(FIXTURE_TRANSCRIPT));
      assert.ok(!line.includes('fixture transcript'));
    }
  });
});

test('buildInteractionPath URL-encodes the interaction_id path segment', () => {
  assert.equal(buildInteractionPath('20261217/abc-123'), '20261217%2Fabc-123');
});

// --- Task 2: hardened transport contract behaviour cases ---

test('behaviour 1: GET 500, 500, 200 resolves with the 200 body after exactly 3 fetch calls and 2 recorded sleeps', async () => {
  const { calls, fetchImpl } = createFetch([
    { status: 500, body: { error: 'first' } },
    { status: 500, body: { error: 'second' } },
    { status: 200, body: { ok: true, attempt: 3 } },
  ]);
  const { delays, sleep } = createSleep();

  await withCapturedLogs(async (lines) => {
    const result = await sarvamRequest(
      'GET',
      '/api/v1/retry-after-two',
      null,
      FIXTURE_KEY,
      { fetchImpl, sleep },
    );
    assert.deepEqual(result, { ok: true, attempt: 3 });
    assert.ok(lines.length >= 2);
  });

  assert.equal(calls.length, 3);
  assert.equal(delays.length, 2);
  assert.ok(delays.every((ms) => ms >= 0));
});

test('behaviour 2: POST create (idempotent false) makes exactly 1 fetch call on 500 or timeout and throws status/category only', async () => {
  const fetch500 = createFetch([
    { status: 500, body: { secret: FIXTURE_TRANSCRIPT, phone: FIXTURE_PHONE } },
  ]);
  const sleep500 = createSleep();
  await withCapturedLogs(async () => {
    await assert.rejects(
      () =>
        sarvamRequest(
          'POST',
          '/api/app-authoring/v1/orgs/o/workspaces/w/deployments',
          { phone: FIXTURE_PHONE },
          FIXTURE_KEY,
          { fetchImpl: fetch500.fetchImpl, sleep: sleep500.sleep },
        ),
      (err: unknown) => {
        assert.ok(err instanceof SarvamError);
        assert.equal(err.category, 'http');
        assert.equal(err.status, 500);
        assert.equal(err.attempts, 1);
        const serialized = `${err.name} ${err.message} ${JSON.stringify(err)} ${String(err.stack ?? '')}`;
        assert.ok(!serialized.includes(FIXTURE_KEY));
        assert.ok(!serialized.includes(FIXTURE_TRANSCRIPT));
        assert.ok(!serialized.includes('9876543210'));
        return true;
      },
    );
  });
  assert.equal(fetch500.calls.length, 1);
  assert.deepEqual(sleep500.delays, []);

  const signals: AbortSignal[] = [];
  const hangingFetch = (_url: string, init: any) => {
    signals.push(init.signal);
    return new Promise((_resolve, reject) => {
      init.signal.addEventListener('abort', () => reject(new Error('aborted')));
    });
  };
  const sleepTimeout = createSleep();
  await withCapturedLogs(async () => {
    await assert.rejects(
      () =>
        sarvamRequest(
          'POST',
          '/api/outbounds/v1/orgs/o/workspaces/w/outbounds',
          { phone: FIXTURE_PHONE },
          FIXTURE_KEY,
          { fetchImpl: hangingFetch, sleep: sleepTimeout.sleep, timeoutMs: 10 },
        ),
      (err: unknown) =>
        err instanceof SarvamError &&
        err.category === 'timeout' &&
        err.status === null &&
        err.attempts === 1,
    );
  });
  assert.equal(signals.length, 1);
  assert.deepEqual(sleepTimeout.delays, []);
});

test('behaviour 3: POST explicitly flagged idempotent retries on 429 up to the same 3-attempt ceiling', async () => {
  const { calls, fetchImpl } = createFetch([
    { status: 429 },
    { status: 429 },
    { status: 200, body: { ok: true } },
  ]);
  const { delays, sleep } = createSleep();
  await withCapturedLogs(async () => {
    const result = await sarvamRequest(
      'POST',
      '/api/v1/idempotent',
      { a: 1 },
      FIXTURE_KEY,
      { fetchImpl, sleep, idempotent: true },
    );
    assert.deepEqual(result, { ok: true });
  });
  assert.equal(calls.length, 3);
  assert.equal(delays.length, 2);

  const exhausted = createFetch([
    { status: 429 },
    { status: 429 },
    { status: 429 },
    { status: 429 },
  ]);
  const sleep2 = createSleep();
  await withCapturedLogs(async () => {
    await assert.rejects(
      () =>
        sarvamRequest('POST', '/api/v1/idempotent', { a: 1 }, FIXTURE_KEY, {
          fetchImpl: exhausted.fetchImpl,
          sleep: sleep2.sleep,
          idempotent: true,
        }),
      (err: unknown) =>
        err instanceof SarvamError &&
        err.category === 'rate_limited' &&
        err.status === 429 &&
        err.attempts === 3,
    );
  });
  assert.equal(exhausted.calls.length, 3);
  assert.equal(sleep2.delays.length, 2);
});

test('behaviour 4: empty/null body is passed through unchanged and a transport throw becomes SarvamError', async () => {
  const { calls, fetchImpl } = createFetch([{ status: 200, body: { ok: true } }]);
  const { sleep } = createSleep();
  await sarvamRequest('GET', '/api/v1/null-body', null, FIXTURE_KEY, {
    fetchImpl,
    sleep,
  });
  assert.equal(calls[0].init.body, null);

  const empty = createFetch([{ status: 200, body: { ok: true } }]);
  await sarvamRequest('GET', '/api/v1/empty-body', '', FIXTURE_KEY, {
    fetchImpl: empty.fetchImpl,
    sleep,
  });
  assert.equal(empty.calls[0].init.body, '');

  const noBody = createFetch([{ status: 200, body: { ok: true } }]);
  await sarvamRequest('GET', '/api/v1/undefined-body', undefined, FIXTURE_KEY, {
    fetchImpl: noBody.fetchImpl,
    sleep,
  });
  assert.equal('body' in noBody.calls[0].init, false);
  assert.equal(noBody.calls[0].init.body, undefined);

  const transportError = new Error('socket closed');
  const failing = createFetch([transportError]);
  await withCapturedLogs(async () => {
    await assert.rejects(
      () =>
        sarvamRequest('GET', '/api/v1/network-down', null, FIXTURE_KEY, {
          fetchImpl: failing.fetchImpl,
          sleep,
        }),
      (err: unknown) =>
        err instanceof SarvamError &&
        err.category === 'network' &&
        err.status === null &&
        err.attempts === 1,
    );
  });
  assert.equal(failing.calls.length, 1);
});

test('behaviour 5: two concurrent sarvamRequest calls keep independent attempt counters and abort signals', async () => {
  const delaysA: number[] = [];
  const delaysB: number[] = [];
  const callsA: Array<{ init: any }> = [];
  const callsB: Array<{ init: any }> = [];
  const signalsA: AbortSignal[] = [];
  const signalsB: AbortSignal[] = [];

  const fetchA = async (_url: string, init: any) => {
    callsA.push({ init });
    signalsA.push(init.signal);
    if (callsA.length < 3) return makeResponse(500, { which: 'A' });
    return makeResponse(200, { which: 'A', done: true });
  };
  const fetchB = async (_url: string, init: any) => {
    callsB.push({ init });
    signalsB.push(init.signal);
    return makeResponse(500, { which: 'B' });
  };

  await withCapturedLogs(async () => {
    const results = await Promise.allSettled([
      sarvamRequest('GET', '/api/v1/concurrent-a', null, FIXTURE_KEY, {
        fetchImpl: fetchA,
        sleep: async (ms: number) => {
          delaysA.push(ms);
        },
      }),
      sarvamRequest('POST', '/api/v1/concurrent-b', { a: 1 }, FIXTURE_KEY, {
        fetchImpl: fetchB,
        sleep: async (ms: number) => {
          delaysB.push(ms);
        },
      }),
    ]);
    assert.equal(results[0].status, 'fulfilled');
    if (results[0].status === 'fulfilled') {
      assert.deepEqual(results[0].value, { which: 'A', done: true });
    }
    assert.equal(results[1].status, 'rejected');
    if (results[1].status === 'rejected') {
      const err = results[1].reason;
      assert.ok(err instanceof SarvamError);
      assert.equal(err.attempts, 1);
      assert.equal(err.status, 500);
    }
  });

  assert.equal(callsA.length, 3);
  assert.equal(delaysA.length, 2);
  assert.equal(callsB.length, 1);
  assert.equal(delaysB.length, 0);
  const allSignals = [...signalsA, ...signalsB];
  assert.equal(new Set(allSignals).size, allSignals.length);
  for (const signal of allSignals) assert.equal(signal.aborted, false);
});

test('behaviour 6: redactPii strips phone-like and transcript-keyed values at any nesting depth while leaving counts, ids and statuses intact', () => {
  const fixture = {
    id: 'interaction-xyz-001',
    count: 3,
    status: 'ok',
    meta: {
      caller: { phoneNumber: '+91 98765 43210', mobile: '9032510011' },
      transcript: 'fixture transcript words that must never be logged',
      en_text: 'english utterance secret',
      indic_text: 'indic utterance secret',
      note: 'call +919032510011 now',
      batches: [
        { status: 'queued', count: 2, phone: '9876543210' },
        [{ transcript: 'deep transcript secret', id: 'call-9' }],
      ],
    },
  };
  const redacted = redactPii(fixture) as any;
  const serialized = JSON.stringify(redacted);

  assert.equal(redacted.id, 'interaction-xyz-001');
  assert.equal(redacted.count, 3);
  assert.equal(redacted.status, 'ok');
  assert.equal(redacted.meta.caller.phoneNumber, '****3210');
  assert.equal(redacted.meta.caller.mobile, '****0011');
  assert.equal(redacted.meta.transcript, '[redacted]');
  assert.equal(redacted.meta.en_text, '[redacted]');
  assert.equal(redacted.meta.indic_text, '[redacted]');
  assert.equal(redacted.meta.batches[0].status, 'queued');
  assert.equal(redacted.meta.batches[0].count, 2);
  assert.equal(redacted.meta.batches[0].phone, '****3210');
  assert.equal(redacted.meta.batches[1][0].transcript, '[redacted]');
  assert.equal(redacted.meta.batches[1][0].id, 'call-9');
  assert.equal(redacted.meta.note, 'call ****0011 now');

  for (const forbidden of [
    '9876543210',
    '98765',
    '43210',
    '9032510011',
    'fixture transcript',
    'english utterance',
    'indic utterance',
    'deep transcript',
  ]) {
    assert.ok(!serialized.includes(forbidden), `redacted payload leaked ${forbidden}`);
  }

  assert.equal(maskPhoneForLog('+91 98765 43210'), '****3210');
  assert.equal(maskPhoneForLog('9032510011'), '****0011');
  assert.ok(!maskPhoneForLog('+91 98765 43210').includes('98765'));
});

test('behaviour 7: every attempt carries X-API-Key with the caller-supplied key and error/retry logs contain neither key nor fixture PII', async () => {
  const { calls, fetchImpl } = createFetch([
    { status: 500, body: { phone: FIXTURE_PHONE, transcript: FIXTURE_TRANSCRIPT } },
    { status: 429, body: { phone: FIXTURE_PHONE, transcript: FIXTURE_TRANSCRIPT } },
    { status: 200, body: { ok: true } },
  ]);
  const { sleep } = createSleep();

  await withCapturedLogs(async (lines) => {
    const result = await sarvamRequest(
      'GET',
      '/api/v1/logs?user_phone=%2B919876543210',
      { phone: FIXTURE_PHONE, transcript: FIXTURE_TRANSCRIPT },
      FIXTURE_KEY,
      { fetchImpl, sleep },
    );
    assert.deepEqual(result, { ok: true });

    safeLog('error', 'direct_safe_log_check', {
      apiKey: FIXTURE_KEY,
      nested: {
        phone: FIXTURE_PHONE,
        transcript: FIXTURE_TRANSCRIPT,
        count: 5,
        status: 'ok',
      },
    });

    assert.ok(lines.length >= 3);
    let sawRetry = false;
    for (const line of lines) {
      const parsed = JSON.parse(line);
      assert.equal(typeof parsed.level, 'string');
      if (parsed.msg === 'sarvam_request_retry') sawRetry = true;
      assert.ok(!line.includes(FIXTURE_KEY));
      assert.ok(!line.includes('9876543210'));
      assert.ok(!line.includes('98765'));
      assert.ok(!line.includes('43210'));
      assert.ok(!line.includes(FIXTURE_TRANSCRIPT));
      assert.ok(!line.includes('fixture transcript'));
    }
    assert.equal(sawRetry, true);
  });

  assert.equal(calls.length, 3);
  for (const call of calls) {
    assert.equal(call.init.headers['X-API-Key'], FIXTURE_KEY);
  }
});

test('429 honours a parseable Retry-After header capped by the timeout budget, and falls back to exponential backoff otherwise', async () => {
  const capped = createFetch([
    { status: 429, headers: { 'Retry-After': '2' } },
    { status: 200, body: { ok: true } },
  ]);
  const cappedSleep = createSleep();
  await withCapturedLogs(async () => {
    await sarvamRequest('GET', '/api/v1/ra-capped', null, FIXTURE_KEY, {
      fetchImpl: capped.fetchImpl,
      sleep: cappedSleep.sleep,
      timeoutMs: 1500,
    });
  });
  assert.equal(capped.calls.length, 2);
  assert.deepEqual(cappedSleep.delays, [1500]);

  const invalid = createFetch([
    { status: 429, headers: { 'Retry-After': 'not-a-delay' } },
    { status: 200, body: { ok: true } },
  ]);
  const invalidSleep = createSleep();
  await withCapturedLogs(async () => {
    await sarvamRequest('GET', '/api/v1/ra-invalid', null, FIXTURE_KEY, {
      fetchImpl: invalid.fetchImpl,
      sleep: invalidSleep.sleep,
      timeoutMs: 1500,
    });
  });
  assert.deepEqual(invalidSleep.delays, [250]);

  const absent = createFetch([{ status: 429 }, { status: 200, body: { ok: true } }]);
  const absentSleep = createSleep();
  await withCapturedLogs(async () => {
    await sarvamRequest('GET', '/api/v1/ra-absent', null, FIXTURE_KEY, {
      fetchImpl: absent.fetchImpl,
      sleep: absentSleep.sleep,
      timeoutMs: 1500,
    });
  });
  assert.deepEqual(absentSleep.delays, [250]);
});

test('behaviour 8: PHONE_KEY_RE masks callback_number and number keys in redactPii and safeLog while non-phone fields stay intact', async () => {
  const fixture = {
    callback_number: '+919032510011',
    number: '9876543210',
    callback_requested: 'yes',
    caller_name: 'Ravi',
    status: 'ok',
    count: 2,
  };
  const redacted = redactPii(fixture) as any;
  assert.equal(redacted.callback_number, '****0011');
  assert.equal(redacted.number, '****3210');
  assert.equal(redacted.callback_requested, 'yes');
  assert.equal(redacted.caller_name, 'Ravi');
  assert.equal(redacted.status, 'ok');
  assert.equal(redacted.count, 2);
  const serialized = JSON.stringify(redacted);
  assert.ok(!serialized.includes('9032510011'));
  assert.ok(!serialized.includes('9876543210'));

  await withCapturedLogs(async (lines) => {
    safeLog('info', 'callback_redaction_check', {
      callback_number: '+919032510011',
      number: '9876543210',
      callback_requested: 'yes',
      caller_name: 'Ravi',
    });
    assert.equal(lines.length, 1);
    const parsed = JSON.parse(lines[0]);
    assert.equal(parsed.fields.callback_number, '****0011');
    assert.equal(parsed.fields.number, '****3210');
    assert.equal(parsed.fields.callback_requested, 'yes');
    assert.equal(parsed.fields.caller_name, 'Ravi');
    assert.ok(!lines[0].includes('9032510011'));
    assert.ok(!lines[0].includes('9876543210'));
  });
});

test('sarvamRequest uses a 15000 ms default timeout when timeoutMs is not supplied', async () => {
  assert.equal(DEFAULT_TIMEOUT_MS, 15000);
  const recordedDelays: number[] = [];
  const realSetTimeout = globalThis.setTimeout;
  (globalThis as any).setTimeout = (_handler: unknown, ms?: number) => {
    recordedDelays.push(Number(ms));
    return realSetTimeout(() => {}, 0);
  };
  try {
    const { calls, fetchImpl } = createFetch([{ status: 200, body: { ok: true } }]);
    const { sleep } = createSleep();
    await withCapturedLogs(async () => {
      const result = await sarvamRequest(
        'GET',
        '/api/v1/default-timeout',
        null,
        FIXTURE_KEY,
        { fetchImpl, sleep },
      );
      assert.deepEqual(result, { ok: true });
    });
    assert.equal(calls.length, 1);
  } finally {
    (globalThis as any).setTimeout = realSetTimeout;
  }
  assert.ok(
    recordedDelays.includes(15000),
    `expected a 15000 ms default timeout, saw ${JSON.stringify(recordedDelays)}`,
  );
});

test('safeLog scrubs phone-like digit runs embedded in the log message itself', async () => {
  await withCapturedLogs(async (lines) => {
    safeLog('info', 'caller +91 98765 43210 said hello', { count: 1, status: 'ok' });
    assert.equal(lines.length, 1);
    assert.ok(!lines[0].includes('9876543210'));
    assert.ok(!lines[0].includes('98765'));
    assert.ok(!lines[0].includes('43210'));
    const parsed = JSON.parse(lines[0]);
    assert.equal(parsed.fields.count, 1);
    assert.equal(parsed.fields.status, 'ok');
  });
});

test('successful analytics-shaped responses carrying phone/transcript data are returned without logging their contents', async () => {
  const { fetchImpl } = createFetch([
    {
      status: 200,
      body: {
        ok: true,
        user_contact: FIXTURE_PHONE,
        transcript: FIXTURE_TRANSCRIPT,
      },
    },
  ]);
  const { sleep } = createSleep();
  await withCapturedLogs(async (lines) => {
    const result = await sarvamRequest(
      'GET',
      '/api/analytics/v1/org/ws/interactions',
      null,
      FIXTURE_KEY,
      { fetchImpl, sleep },
    );
    assert.equal((result as any).ok, true);
    for (const line of lines) {
      assert.ok(!line.includes('9876543210'));
      assert.ok(!line.includes('98765'));
      assert.ok(!line.includes('43210'));
      assert.ok(!line.includes(FIXTURE_KEY));
      assert.ok(!line.includes(FIXTURE_TRANSCRIPT));
    }
  });
});

// --- Code-review hardening regression tests (WR-01, WR-02, WR-03, WR-08, IN-05) ---

test('WR-01: timeout stays active through a stalled 2xx body read and yields a typed timeout SarvamError with redacted log', async () => {
  const calls: Array<{ url: string; init: any }> = [];
  const fetchImpl = (url: string, init: any) => {
    calls.push({ url, init });
    return Promise.resolve({
      status: 200,
      ok: true,
      headers: {},
      text: () =>
        new Promise<string>((_resolve, reject) => {
          init.signal.addEventListener('abort', () =>
            reject(new Error(`aborted during body read ${FIXTURE_KEY} ${FIXTURE_PHONE}`)),
          );
        }),
    });
  };
  const { delays, sleep } = createSleep();

  await withCapturedLogs(async (lines) => {
    await assert.rejects(
      () =>
        sarvamRequest('GET', '/api/v1/body-stall', null, FIXTURE_KEY, {
          fetchImpl,
          sleep,
          timeoutMs: 15,
        }),
      (err: unknown) => {
        assert.ok(err instanceof SarvamError);
        assert.equal(err.category, 'timeout');
        assert.equal(err.status, null);
        assert.equal(err.attempts, 1);
        const serialized = `${err.name} ${err.message} ${JSON.stringify(err)} ${String(err.stack ?? '')}`;
        assert.ok(!serialized.includes(FIXTURE_KEY));
        assert.ok(!serialized.includes('9876543210'));
        return true;
      },
    );
    assert.ok(lines.length >= 1);
    assert.ok(lines.some((line) => line.includes('sarvam_request_timeout')));
    for (const line of lines) {
      assert.ok(!line.includes(FIXTURE_KEY));
      assert.ok(!line.includes('9876543210'));
      assert.ok(!line.includes('98765'));
      assert.ok(!line.includes('43210'));
    }
  });

  assert.equal(calls.length, 1);
  assert.equal(calls[0].init.signal.aborted, true);
  assert.deepEqual(delays, []);
});

test('WR-01: a 2xx body read rejection without abort becomes a typed network SarvamError with redacted log', async () => {
  const calls: Array<{ url: string; init: any }> = [];
  const fetchImpl = async (url: string, init: any) => {
    calls.push({ url, init });
    return {
      status: 200,
      ok: true,
      headers: {},
      text: async () => {
        throw new Error(`socket closed mid-body ${FIXTURE_KEY} ${FIXTURE_PHONE}`);
      },
    };
  };
  const { delays, sleep } = createSleep();

  await withCapturedLogs(async (lines) => {
    await assert.rejects(
      () =>
        sarvamRequest('GET', '/api/v1/body-reject', null, FIXTURE_KEY, {
          fetchImpl,
          sleep,
          timeoutMs: 1000,
        }),
      (err: unknown) => {
        assert.ok(err instanceof SarvamError);
        assert.equal(err.category, 'network');
        assert.equal(err.status, null);
        assert.equal(err.attempts, 1);
        const serialized = `${err.name} ${err.message} ${JSON.stringify(err)} ${String(err.stack ?? '')}`;
        assert.ok(!serialized.includes(FIXTURE_KEY));
        assert.ok(!serialized.includes('9876543210'));
        return true;
      },
    );
    assert.ok(lines.length >= 1);
    assert.ok(lines.some((line) => line.includes('sarvam_request_network_error')));
    for (const line of lines) {
      assert.ok(!line.includes(FIXTURE_KEY));
      assert.ok(!line.includes('9876543210'));
      assert.ok(!line.includes('98765'));
      assert.ok(!line.includes('43210'));
    }
  });

  assert.equal(calls.length, 1);
  assert.deepEqual(delays, []);
});

test('WR-02: PATCH 500 is not retried by default (1 fetch) and retries only with idempotent: true; PUT stays retry-safe', async () => {
  const patchDefault = createFetch([
    { status: 500 },
    { status: 200, body: { ok: true } },
  ]);
  const sleepDefault = createSleep();
  await withCapturedLogs(async () => {
    await assert.rejects(
      () =>
        sarvamRequest(
          'PATCH',
          '/api/app-authoring/v1/orgs/o/workspaces/w/deployments/dep-1',
          { app_version: 2 },
          FIXTURE_KEY,
          { fetchImpl: patchDefault.fetchImpl, sleep: sleepDefault.sleep },
        ),
      (err: unknown) =>
        err instanceof SarvamError &&
        err.category === 'http' &&
        err.status === 500 &&
        err.attempts === 1,
    );
  });
  assert.equal(patchDefault.calls.length, 1);
  assert.deepEqual(sleepDefault.delays, []);

  const patchIdempotent = createFetch([
    { status: 500 },
    { status: 500 },
    { status: 200, body: { ok: true, version: 2 } },
  ]);
  const sleepIdempotent = createSleep();
  await withCapturedLogs(async () => {
    const result = await sarvamRequest(
      'PATCH',
      '/api/app-authoring/v1/orgs/o/workspaces/w/deployments/dep-1',
      { app_version: 2 },
      FIXTURE_KEY,
      {
        fetchImpl: patchIdempotent.fetchImpl,
        sleep: sleepIdempotent.sleep,
        idempotent: true,
      },
    );
    assert.deepEqual(result, { ok: true, version: 2 });
  });
  assert.equal(patchIdempotent.calls.length, 3);
  assert.equal(sleepIdempotent.delays.length, 2);

  const putRetry = createFetch([
    { status: 500 },
    { status: 500 },
    { status: 200, body: { ok: true } },
  ]);
  const sleepPut = createSleep();
  await withCapturedLogs(async () => {
    const result = await sarvamRequest('PUT', '/api/v1/resource', { a: 1 }, FIXTURE_KEY, {
      fetchImpl: putRetry.fetchImpl,
      sleep: sleepPut.sleep,
    });
    assert.deepEqual(result, { ok: true });
  });
  assert.equal(putRetry.calls.length, 3);
  assert.equal(sleepPut.delays.length, 2);
});

test('WR-03: absolute URLs, scheme-prefixed paths and protocol-relative paths are rejected before any fetch; relative paths still work', async () => {
  const badPaths = [
    'https://evil.example/steal',
    'http://evil.example/steal',
    'HTTPS://evil.example/steal',
    'javascript:alert(1)',
    'ftp://evil.example/file',
    '//evil.example/steal',
  ];
  for (const badPath of badPaths) {
    let fetchCalled = false;
    const fetchImpl = async () => {
      fetchCalled = true;
      return makeResponse(200, { ok: true });
    };
    const { sleep } = createSleep();
    await assert.rejects(
      () => sarvamRequest('GET', badPath, null, FIXTURE_KEY, { fetchImpl, sleep }),
      (err: unknown) => {
        assert.ok(err instanceof SarvamError);
        assert.equal(err.category, 'config');
        assert.equal(err.status, null);
        const serialized = `${err.message} ${JSON.stringify(err)}`;
        assert.ok(!serialized.includes(FIXTURE_KEY));
        return true;
      },
    );
    assert.equal(fetchCalled, false, `fetch must not be called for ${badPath}`);
  }

  const { calls, fetchImpl } = createFetch([{ status: 200, body: { ok: true } }]);
  const { sleep } = createSleep();
  const result = await sarvamRequest(
    'GET',
    'api/v1/relative-without-slash',
    null,
    FIXTURE_KEY,
    { fetchImpl, sleep },
  );
  assert.deepEqual(result, { ok: true });
  assert.equal(calls[0].url, 'https://apps.sarvam.ai/api/v1/relative-without-slash');
});

test('WR-08: redactPii and safeLog redact compound secret key names while non-secret keys stay intact', async () => {
  const fixture = {
    sarvam_api_key: 'sarvam-fixture-secret-001',
    webhook_signing_secret: 'webhook-fixture-secret-002',
    signing_secret: 'signing-fixture-secret-003',
    tool_secret: 'tool-fixture-secret-004',
    cron_secret: 'cron-fixture-secret-005',
    x_api_key: 'xapi-fixture-secret-006',
    passwd: 'passwd-fixture-secret-007',
    cookie: 'cookie-fixture-secret-008',
    matched_count: 4,
    status: 'ok',
    callback_requested: 'yes',
  };
  const redacted = redactPii(fixture) as any;
  const serialized = JSON.stringify(redacted);
  for (const key of [
    'sarvam_api_key',
    'webhook_signing_secret',
    'signing_secret',
    'tool_secret',
    'cron_secret',
    'x_api_key',
    'passwd',
    'cookie',
  ]) {
    assert.equal(redacted[key], '[redacted]', `${key} must be redacted`);
  }
  assert.equal(redacted.matched_count, 4);
  assert.equal(redacted.status, 'ok');
  assert.equal(redacted.callback_requested, 'yes');
  assert.ok(!serialized.includes('fixture-secret'));

  await withCapturedLogs(async (lines) => {
    safeLog('info', 'secret_key_redaction_check', {
      sarvam_api_key: 'sarvam-fixture-secret-001',
      cron_secret: 'cron-fixture-secret-005',
      matched_count: 4,
      status: 'ok',
    });
    assert.equal(lines.length, 1);
    const parsed = JSON.parse(lines[0]);
    assert.equal(parsed.fields.sarvam_api_key, '[redacted]');
    assert.equal(parsed.fields.cron_secret, '[redacted]');
    assert.equal(parsed.fields.matched_count, 4);
    assert.equal(parsed.fields.status, 'ok');
    assert.ok(!lines[0].includes('fixture-secret'));
  });
});

test('IN-05: redactPii redacts non-cyclic shared references normally and only marks true cycles as [Circular]', () => {
  const shared = { phone: '+91 98765 43210', status: 'shared-ok' };
  const cyclic: Record<string, unknown> = { phone: '+91 98765 43210', status: 'cycle-node' };
  cyclic.self = cyclic;
  const payload = { first: shared, second: shared, cyclic };
  const redacted = redactPii(payload) as any;
  assert.equal(redacted.first.status, 'shared-ok');
  assert.equal(redacted.second.status, 'shared-ok');
  assert.equal(redacted.first.phone, '****3210');
  assert.equal(redacted.second.phone, '****3210');
  assert.equal(redacted.cyclic.status, 'cycle-node');
  assert.equal(redacted.cyclic.self, '[Circular]');
  const serialized = JSON.stringify(redacted);
  assert.ok(!serialized.includes('9876543210'));
  assert.ok(!serialized.includes('98765'));
  assert.ok(!serialized.includes('43210'));
});

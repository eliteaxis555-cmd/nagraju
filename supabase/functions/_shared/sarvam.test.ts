/**
 * Local smoke tests for the shared Sarvam transport and safe logging helper.
 * Zero dependencies — run with `node --test supabase/functions/_shared/sarvam.test.ts`.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { buildInteractionPath, SarvamError, sarvamRequest } from './sarvam.ts';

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

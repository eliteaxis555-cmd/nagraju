// Zero-dependency tests for the Phase 5 on-demand call audio stream:
// shared Sarvam non-buffering transport, recording stream handler, read-only
// Supabase recording store adapter and thin `recording-stream` Deno entry
// (PRIV-02, UI-03, UI-14, T-5-22..T-5-26).
// Run with: node --test tests/phase5-recording-stream.test.mjs
//
// Fake fetch/auth/store/Request/Response only; no network, database,
// credentials or env-file reads are used.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  DEFAULT_TIMEOUT_MS,
  SarvamError,
  buildInteractionPath,
  sarvamRequest,
  sarvamStreamRequest,
} from '../supabase/functions/_shared/sarvam.ts';

const readRepo = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');

const FIXTURE_KEY = 'sarvam-fixture-key-phase5-stream-001';
const RECORDINGS_PATH = '/api/analytics/v1/org/ws/app/recordings/20261219%2Fabc';

function makeHeaders(entries = {}) {
  const headers = new Headers();
  for (const [key, value] of Object.entries(entries)) headers.set(key, value);
  return headers;
}

function makeStreamResponse(body, contentType = 'audio/wav') {
  const headers = contentType === null ? makeHeaders() : makeHeaders({ 'content-type': contentType });
  return {
    status: 200,
    headers,
    body,
    text() {
      throw new Error('upstream text() must not be read on a 2xx response');
    },
    json() {
      throw new Error('upstream json() must not be read on a 2xx response');
    },
  };
}

function makeErrorResponse(status, headersObj = {}, opts = {}) {
  const state = { drains: 0 };
  const res = {
    status,
    headers: makeHeaders(headersObj),
    state,
    body: {
      cancel: async () => {
        state.drains += 1;
      },
    },
  };
  if (opts.cancelOnly !== true) {
    res.text = async () => {
      state.drains += 1;
      return 'upstream-error-body';
    };
  }
  return res;
}

function createFetch(script) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    const index = calls.length;
    calls.push({ url, init });
    const plan = script[Math.min(index, script.length - 1)];
    if (plan instanceof Error) throw plan;
    if (typeof plan === 'function') return plan(url, init);
    return plan;
  };
  return { calls, fetchImpl };
}

function createSleep() {
  const delays = [];
  const sleep = async (ms) => {
    delays.push(ms);
  };
  return { delays, sleep };
}

async function withCapturedLogs(fn) {
  const lines = [];
  const originals = {
    log: console.log,
    warn: console.warn,
    error: console.error,
    info: console.info,
    debug: console.debug,
  };
  const capture = (...args) => {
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

// ---------------------------------------------------------------------------
// Task 1: sarvamStreamRequest transport tests
// ---------------------------------------------------------------------------

test('1. sarvamStreamRequest returns the upstream 2xx body stream by identity without reading it and sends X-API-Key', async () => {
  const streamObject = { kind: 'fake-upstream-stream-object' };
  const { calls, fetchImpl } = createFetch([makeStreamResponse(streamObject, 'audio/wav')]);

  const result = await sarvamStreamRequest('GET', RECORDINGS_PATH, FIXTURE_KEY, { fetchImpl });

  assert.strictEqual(result.body, streamObject);
  assert.equal(result.status, 200);
  assert.equal(result.contentType, 'audio/wav');
  assert.equal(calls.length, 1);
  assert.equal(
    calls[0].url,
    'https://apps.sarvam.ai/api/analytics/v1/org/ws/app/recordings/20261219%2Fabc',
  );
  assert.equal(calls[0].init.method, 'GET');
  assert.equal(calls[0].init.headers['X-API-Key'], FIXTURE_KEY);
  assert.ok(calls[0].init.signal instanceof AbortSignal);
});

test('2. sarvamStreamRequest passes a custom content-type through and defaults missing/blank to audio/wav', async () => {
  const custom = await sarvamStreamRequest(
    'GET',
    '/api/analytics/v1/recordings/custom',
    FIXTURE_KEY,
    { fetchImpl: createFetch([makeStreamResponse('custom-body', 'audio/x-wav')]).fetchImpl },
  );
  assert.equal(custom.contentType, 'audio/x-wav');

  const missing = await sarvamStreamRequest(
    'GET',
    '/api/analytics/v1/recordings/missing-header',
    FIXTURE_KEY,
    { fetchImpl: createFetch([makeStreamResponse('missing-body', null)]).fetchImpl },
  );
  assert.equal(missing.contentType, 'audio/wav');

  const blank = await sarvamStreamRequest(
    'GET',
    '/api/analytics/v1/recordings/blank-header',
    FIXTURE_KEY,
    { fetchImpl: createFetch([makeStreamResponse('blank-body', '   ')]).fetchImpl },
  );
  assert.equal(blank.contentType, 'audio/wav');
});

test('3. sarvamStreamRequest retries a 503 GET, drains the failed body and returns the second stream', async () => {
  const firstError = makeErrorResponse(503);
  const secondBody = { kind: 'second-attempt-body' };
  const { calls, fetchImpl } = createFetch([firstError, makeStreamResponse(secondBody)]);
  const { delays, sleep } = createSleep();

  await withCapturedLogs(async () => {
    const result = await sarvamStreamRequest(
      'GET',
      RECORDINGS_PATH,
      FIXTURE_KEY,
      { fetchImpl, sleep },
    );
    assert.strictEqual(result.body, secondBody);
    assert.equal(result.status, 200);
  });

  assert.equal(calls.length, 2);
  assert.ok(firstError.state.drains >= 1, 'failed 503 body must be drained/cancelled');
  assert.deepEqual(delays, [250]);
  assert.equal(calls[0].init.headers['X-API-Key'], FIXTURE_KEY);
  assert.equal(calls[1].init.headers['X-API-Key'], FIXTURE_KEY);
});

test('4. sarvamStreamRequest throws SarvamError status 404 attempts 1 without retrying or leaking body/key', async () => {
  const error404 = makeErrorResponse(404);
  const { calls, fetchImpl } = createFetch([error404]);
  const { delays, sleep } = createSleep();

  await withCapturedLogs(async (lines) => {
    await assert.rejects(
      () =>
        sarvamStreamRequest('GET', '/api/analytics/v1/recordings/missing', FIXTURE_KEY, {
          fetchImpl,
          sleep,
        }),
      (err) => {
        assert.ok(err instanceof SarvamError);
        assert.equal(err.category, 'http');
        assert.equal(err.status, 404);
        assert.equal(err.attempts, 1);
        const serialized = `${err.name} ${err.message} ${JSON.stringify(err)} ${String(err.stack ?? '')}`;
        assert.ok(!serialized.includes(FIXTURE_KEY));
        assert.ok(!serialized.includes('upstream-error-body'));
        return true;
      },
    );
    assert.ok(lines.length >= 1);
    assert.ok(lines.some((line) => line.includes('sarvam_stream_failed')));
  });

  assert.equal(calls.length, 1);
  assert.deepEqual(delays, []);
  assert.ok(error404.state.drains >= 1);
});

test('5. sarvamStreamRequest honours a numeric 429 Retry-After via injected sleep and cancels the error body', async () => {
  const limited = makeErrorResponse(429, { 'Retry-After': '2' }, { cancelOnly: true });
  const { calls, fetchImpl } = createFetch([limited, makeStreamResponse('after-429')]);
  const { delays, sleep } = createSleep();

  await withCapturedLogs(async () => {
    const result = await sarvamStreamRequest(
      'GET',
      '/api/analytics/v1/recordings/rate-limited',
      FIXTURE_KEY,
      { fetchImpl, sleep },
    );
    assert.equal(result.body, 'after-429');
  });

  assert.equal(calls.length, 2);
  assert.deepEqual(delays, [2000]);
  assert.ok(limited.state.drains >= 1, 'cancel-only error body must be cancelled');
});

test('6. sarvamStreamRequest does not retry POST 503 unless idempotent: true is set (then 3 attempts)', async () => {
  const postDefault = createFetch([makeErrorResponse(503)]);
  const sleepDefault = createSleep();
  await withCapturedLogs(async () => {
    await assert.rejects(
      () =>
        sarvamStreamRequest('POST', '/api/analytics/v1/recordings/post', FIXTURE_KEY, {
          fetchImpl: postDefault.fetchImpl,
          sleep: sleepDefault.sleep,
        }),
      (err) =>
        err instanceof SarvamError &&
        err.category === 'http' &&
        err.status === 503 &&
        err.attempts === 1,
    );
  });
  assert.equal(postDefault.calls.length, 1);
  assert.deepEqual(sleepDefault.delays, []);

  const postIdempotent = createFetch([
    makeErrorResponse(503),
    makeErrorResponse(503),
    makeStreamResponse('third-attempt'),
  ]);
  const sleepIdempotent = createSleep();
  await withCapturedLogs(async () => {
    const result = await sarvamStreamRequest(
      'POST',
      '/api/analytics/v1/recordings/post',
      FIXTURE_KEY,
      { fetchImpl: postIdempotent.fetchImpl, sleep: sleepIdempotent.sleep, idempotent: true },
    );
    assert.equal(result.body, 'third-attempt');
  });
  assert.equal(postIdempotent.calls.length, 3);
  assert.deepEqual(sleepIdempotent.delays, [250, 500]);

  const postExhausted = createFetch([
    makeErrorResponse(503),
    makeErrorResponse(503),
    makeErrorResponse(503),
    makeErrorResponse(503),
  ]);
  const sleepExhausted = createSleep();
  await withCapturedLogs(async () => {
    await assert.rejects(
      () =>
        sarvamStreamRequest('POST', '/api/analytics/v1/recordings/post', FIXTURE_KEY, {
          fetchImpl: postExhausted.fetchImpl,
          sleep: sleepExhausted.sleep,
          idempotent: true,
        }),
      (err) => err instanceof SarvamError && err.status === 503 && err.attempts === 3,
    );
  });
  assert.equal(postExhausted.calls.length, 3);
  assert.deepEqual(sleepExhausted.delays, [250, 500]);
});

test('7. sarvamStreamRequest turns a network throw into a typed network SarvamError with no retry', async () => {
  const failing = createFetch([new Error('socket closed')]);
  const { delays, sleep } = createSleep();

  await withCapturedLogs(async (lines) => {
    await assert.rejects(
      () =>
        sarvamStreamRequest('GET', '/api/analytics/v1/recordings/network', FIXTURE_KEY, {
          fetchImpl: failing.fetchImpl,
          sleep,
        }),
      (err) =>
        err instanceof SarvamError &&
        err.category === 'network' &&
        err.status === null &&
        err.attempts === 1,
    );
    assert.ok(lines.some((line) => line.includes('sarvam_stream_network_error')));
  });

  assert.equal(failing.calls.length, 1);
  assert.deepEqual(delays, []);
});

test('8. sarvamStreamRequest aborts a hanging fetch on timeout and throws a typed timeout SarvamError with no retry', async () => {
  assert.equal(DEFAULT_TIMEOUT_MS, 15000);
  let fetchCalls = 0;
  let signalSeen;
  const hangingFetch = (_url, init) => {
    fetchCalls += 1;
    signalSeen = init.signal;
    return new Promise((_resolve, reject) => {
      init.signal.addEventListener('abort', () => reject(new Error('aborted')));
    });
  };

  await withCapturedLogs(async (lines) => {
    await assert.rejects(
      () =>
        sarvamStreamRequest('GET', '/api/analytics/v1/recordings/slow', FIXTURE_KEY, {
          fetchImpl: hangingFetch,
          timeoutMs: 20,
        }),
      (err) =>
        err instanceof SarvamError &&
        err.category === 'timeout' &&
        err.status === null &&
        err.attempts === 1,
    );
    assert.ok(lines.some((line) => line.includes('sarvam_stream_timeout')));
  });

  assert.equal(fetchCalls, 1);
  assert.equal(signalSeen?.aborted, true);
});

test('9. sarvamStreamRequest rejects absolute, scheme-prefixed and protocol-relative paths before any fetch', async () => {
  for (const badPath of [
    'https://evil.test/x',
    'http://evil.test/x',
    'HTTPS://evil.test/x',
    'javascript:alert(1)',
    'ftp://evil.test/file',
    '//evil',
  ]) {
    let fetchCalls = 0;
    const fetchImpl = async () => {
      fetchCalls += 1;
      return makeStreamResponse('must-not-happen');
    };
    await assert.rejects(
      () => sarvamStreamRequest('GET', badPath, FIXTURE_KEY, { fetchImpl }),
      (err) => {
        assert.ok(err instanceof SarvamError);
        assert.equal(err.category, 'config');
        assert.equal(err.status, null);
        const serialized = `${err.message} ${JSON.stringify(err)}`;
        assert.ok(!serialized.includes(FIXTURE_KEY));
        return true;
      },
      badPath,
    );
    assert.equal(fetchCalls, 0, `fetch must not be called for ${badPath}`);
  }
});

test('10. sarvamStreamRequest rejects a blank API key with a config error before any fetch', async () => {
  let fetchCalls = 0;
  await assert.rejects(
    () =>
      sarvamStreamRequest('GET', RECORDINGS_PATH, '', {
        fetchImpl: async () => {
          fetchCalls += 1;
          return makeStreamResponse('must-not-happen');
        },
      }),
    (err) =>
      err instanceof SarvamError &&
      err.category === 'config' &&
      err.status === null &&
      err.attempts === 0,
  );
  assert.equal(fetchCalls, 0);
});

test('11. stream retry and failure logs never contain the API key', async () => {
  const exhausted = createFetch([
    makeErrorResponse(500),
    makeErrorResponse(500),
    makeErrorResponse(500),
  ]);
  const { delays, sleep } = createSleep();

  await withCapturedLogs(async (lines) => {
    await assert.rejects(
      () =>
        sarvamStreamRequest('GET', RECORDINGS_PATH, FIXTURE_KEY, { fetchImpl: exhausted.fetchImpl, sleep }),
      (err) =>
        err instanceof SarvamError && err.status === 500 && err.attempts === 3 && err.category === 'http',
    );
    assert.ok(lines.length >= 3);
    assert.ok(lines.some((line) => line.includes('sarvam_stream_retry')));
    assert.ok(lines.some((line) => line.includes('sarvam_stream_failed')));
    for (const line of lines) {
      assert.ok(!line.includes(FIXTURE_KEY));
      assert.ok(!line.includes('upstream-error-body'));
    }
  });

  assert.equal(exhausted.calls.length, 3);
  assert.deepEqual(delays, [250, 500]);
});

test('12. sarvam.ts stays additive: Phase 1 static contract, stream export, no buffering and no forbidden tokens', () => {
  const source = readRepo('supabase/functions/_shared/sarvam.ts');

  assert.match(source, /import\s*\{\s*redactPii\s*,\s*safeLog\s*\}\s*from\s*['"]\.\/log\.ts['"]/);
  assert.match(source, /export (async )?function sarvamRequest\b/);
  assert.match(source, /export class SarvamError\b/);
  assert.match(source, /export function buildInteractionPath\b/);
  assert.match(source, /export async function sarvamStreamRequest\b/);
  assert.match(source, /export interface SarvamStreamResult\b/);
  assert.ok(source.includes("'X-API-Key': apiKey"));
  assert.ok(source.includes('safeLog('));
  assert.ok(source.includes('redactPii('));

  assert.ok(
    !/createDeployment|listWebhookDeliveries|listInteractions|createInstantOutbound/.test(source),
    'sarvam.ts must not add endpoint-specific wrapper names',
  );
  assert.ok(!/process\.env|Deno\.env/.test(source), 'sarvam.ts must not read env vars');
  assert.ok(!/\b(enum|namespace)\s+[A-Za-z_]/.test(source), 'sarvam.ts must stay erasable TypeScript');
  assert.ok(!source.includes('console.'), 'sarvam.ts must not log directly');
  assert.ok(!source.includes('arrayBuffer('), 'sarvam.ts must never buffer response bodies');

  const start = source.indexOf('export async function sarvamStreamRequest');
  assert.ok(start > 0, 'sarvamStreamRequest export must exist');
  const block = source.slice(start);
  assert.ok(
    !/arrayBuffer|\.blob\(|await res\.text\(|await res\.json\(/.test(block),
    'sarvamStreamRequest must not read/blob/buffer the upstream body',
  );

  assert.equal(typeof sarvamRequest, 'function');
  assert.equal(buildInteractionPath('20261219/abc'), '20261219%2Fabc');
});

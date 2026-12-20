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
import { createRecordingStreamHandler } from '../supabase/functions/_shared/recording-stream-handler.ts';
import { createSupabaseRecordingStore } from '../supabase/functions/_shared/recording-store-supabase.ts';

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

// ---------------------------------------------------------------------------
// Task 2: read-only Supabase recording store adapter tests
// ---------------------------------------------------------------------------

const CALL_ID = '00000000-0000-4000-8000-000000000525';
const AGENT_ID = '00000000-0000-4000-8000-000000000535';
const USER_ID = '00000000-0000-4000-8000-000000000505';
const GOOD_TOKEN = 'phase5-fixture-token-good';

function makeRecordingClient(responses = []) {
  const calls = [];
  let index = 0;
  const next = () => {
    const entry = responses[index];
    index += 1;
    const resolved = typeof entry === 'function' ? entry(calls) : entry;
    if (resolved instanceof Error) throw resolved;
    return resolved === undefined ? { data: null, error: null } : resolved;
  };
  const from = (table) => {
    calls.push({ op: 'from', table });
    const chain = {
      select(columns) {
        calls.push({ op: 'select', table, columns });
        return chain;
      },
      eq(column, value) {
        calls.push({ op: 'eq', table, column, value });
        return chain;
      },
      async maybeSingle() {
        calls.push({ op: 'maybeSingle', table });
        return await Promise.resolve().then(() => next());
      },
    };
    return chain;
  };
  return { calls, from };
}

function selectCalls(client) {
  return client.calls
    .filter((c) => c.op === 'select')
    .map((c) => ({ table: c.table, columns: c.columns }));
}

function eqCalls(client) {
  return client.calls
    .filter((c) => c.op === 'eq')
    .map((c) => ({ table: c.table, column: c.column, value: c.value }));
}

test('13. recording store happy path selects exact calls/agents/settings columns, filters by id and normalises values', async () => {
  const client = makeRecordingClient([
    {
      data: {
        id: CALL_ID,
        interaction_id: ' 20261219/synthetic-1 ',
        agent_id: ` ${AGENT_ID} `,
        audio_state: 'remote',
      },
      error: null,
    },
    { data: { sarvam_app_id: ' app-123 ' }, error: null },
    { data: { sarvam_org_id: ' org-1 ', sarvam_workspace_id: ' ws-1 ' }, error: null },
  ]);
  const store = createSupabaseRecordingStore(client);

  const result = await store.getCallForAudio(CALL_ID);

  assert.deepEqual(result, {
    ok: true,
    call: { id: CALL_ID, interaction_id: '20261219/synthetic-1', app_id: 'app-123' },
    settings: { sarvam_org_id: 'org-1', sarvam_workspace_id: 'ws-1' },
  });
  assert.deepEqual(selectCalls(client), [
    { table: 'calls', columns: 'id, interaction_id, agent_id, audio_state' },
    { table: 'agents', columns: 'sarvam_app_id' },
    { table: 'settings', columns: 'sarvam_org_id, sarvam_workspace_id' },
  ]);
  assert.deepEqual(eqCalls(client), [
    { table: 'calls', column: 'id', value: CALL_ID },
    { table: 'agents', column: 'id', value: AGENT_ID },
    { table: 'settings', column: 'id', value: 1 },
  ]);
  assert.equal(client.calls.filter((c) => c.op === 'maybeSingle').length, 3);
});

test('14. recording store skips the agents query when call.agent_id is absent and returns app_id null', async () => {
  const client = makeRecordingClient([
    {
      data: { id: CALL_ID, interaction_id: '20261219/abc', agent_id: null, audio_state: 'remote' },
      error: null,
    },
    { data: { sarvam_org_id: 'org-1', sarvam_workspace_id: 'ws-1' }, error: null },
  ]);
  const result = await createSupabaseRecordingStore(client).getCallForAudio(CALL_ID);

  assert.equal(result.ok, true);
  assert.deepEqual(result.call, { id: CALL_ID, interaction_id: '20261219/abc', app_id: null });
  assert.ok(!client.calls.some((c) => c.table === 'agents'));
  assert.deepEqual(selectCalls(client), [
    { table: 'calls', columns: 'id, interaction_id, agent_id, audio_state' },
    { table: 'settings', columns: 'sarvam_org_id, sarvam_workspace_id' },
  ]);
  assert.equal(eqCalls(client).length, 2);
});

test('15. recording store returns call_not_found for blank ids and missing call rows without querying settings', async () => {
  for (const badId of ['', '   ', null, undefined, 42]) {
    const client = makeRecordingClient([]);
    const result = await createSupabaseRecordingStore(client).getCallForAudio(badId);
    assert.deepEqual(result, { ok: false, error: 'call_not_found' }, String(badId));
    assert.equal(client.calls.length, 0, `no client calls for ${String(badId)}`);
  }

  const missingClient = makeRecordingClient([{ data: null, error: null }]);
  const missing = await createSupabaseRecordingStore(missingClient).getCallForAudio(CALL_ID);
  assert.deepEqual(missing, { ok: false, error: 'call_not_found' });
  assert.deepEqual(selectCalls(missingClient), [
    { table: 'calls', columns: 'id, interaction_id, agent_id, audio_state' },
  ]);
  assert.ok(!missingClient.calls.some((c) => c.table === 'settings'));
});

test('16. recording store maps query errors, agent errors and throws to sanitised codes', async () => {
  const callsErrClient = makeRecordingClient([
    { data: null, error: { code: 'P0001', message: 'calls boom 9876543210' } },
  ]);
  const callsErr = await createSupabaseRecordingStore(callsErrClient).getCallForAudio(CALL_ID);
  assert.deepEqual(callsErr, { ok: false, error: 'store_error' });
  assert.ok(!callsErrClient.calls.some((c) => c.table === 'settings'));
  assert.ok(!JSON.stringify(callsErr).includes('boom'));

  const settingsErrClient = makeRecordingClient([
    {
      data: { id: CALL_ID, interaction_id: '20261219/abc', agent_id: null, audio_state: 'remote' },
      error: null,
    },
    { data: null, error: { message: 'settings boom' } },
  ]);
  const settingsErr = await createSupabaseRecordingStore(settingsErrClient).getCallForAudio(CALL_ID);
  assert.deepEqual(settingsErr, { ok: false, error: 'store_error' });
  assert.ok(!JSON.stringify(settingsErr).includes('boom'));

  const agentErrClient = makeRecordingClient([
    {
      data: { id: CALL_ID, interaction_id: '20261219/abc', agent_id: AGENT_ID, audio_state: 'remote' },
      error: null,
    },
    { data: null, error: { message: 'agents boom' } },
    { data: { sarvam_org_id: 'org-1', sarvam_workspace_id: 'ws-1' }, error: null },
  ]);
  const agentErr = await createSupabaseRecordingStore(agentErrClient).getCallForAudio(CALL_ID);
  assert.equal(agentErr.ok, true);
  assert.equal(agentErr.call.app_id, null);
  assert.equal(agentErr.settings.sarvam_org_id, 'org-1');

  const thrownClient = makeRecordingClient([new Error('transport down 9876543210')]);
  const thrown = await createSupabaseRecordingStore(thrownClient).getCallForAudio(CALL_ID);
  assert.deepEqual(thrown, { ok: false, error: 'store_error' });
  assert.ok(!JSON.stringify(thrown).includes('transport down'));

  const badRowClient = makeRecordingClient([
    {
      data: { id: 123, interaction_id: '20261219/abc', agent_id: null, audio_state: 'remote' },
      error: null,
    },
    { data: { sarvam_org_id: 'org-1', sarvam_workspace_id: 'ws-1' }, error: null },
  ]);
  const badRow = await createSupabaseRecordingStore(badRowClient).getCallForAudio(CALL_ID);
  assert.deepEqual(badRow, { ok: false, error: 'store_error' });
});

test('17. recording store normalises missing/blank/non-string settings and call fields to null', async () => {
  const missingSettingsClient = makeRecordingClient([
    {
      data: { id: CALL_ID, interaction_id: '  ', agent_id: 42, audio_state: 'remote' },
      error: null,
    },
    { data: null, error: null },
  ]);
  const missingSettings = await createSupabaseRecordingStore(missingSettingsClient).getCallForAudio(
    CALL_ID,
  );
  assert.deepEqual(missingSettings, {
    ok: true,
    call: { id: CALL_ID, interaction_id: null, app_id: null },
    settings: { sarvam_org_id: null, sarvam_workspace_id: null },
  });
  assert.ok(!missingSettingsClient.calls.some((c) => c.table === 'agents'));

  const oddSettingsClient = makeRecordingClient([
    {
      data: { id: CALL_ID, interaction_id: 99, agent_id: null, audio_state: 'remote' },
      error: null,
    },
    { data: { sarvam_org_id: { nested: true }, sarvam_workspace_id: '' }, error: null },
  ]);
  const oddSettings = await createSupabaseRecordingStore(oddSettingsClient).getCallForAudio(CALL_ID);
  assert.deepEqual(oddSettings, {
    ok: true,
    call: { id: CALL_ID, interaction_id: null, app_id: null },
    settings: { sarvam_org_id: null, sarvam_workspace_id: null },
  });
});

test('18. recording-store-supabase.ts stays read-only, injected and free of logging/env/write methods', () => {
  const source = readRepo('supabase/functions/_shared/recording-store-supabase.ts');
  assert.match(
    source,
    /import\s+type\s*\{\s*RecordingStore\s*\}\s*from\s*'\.\/recording-stream-handler\.ts'/,
  );
  assert.ok(source.includes('createSupabaseRecordingStore'));
  assert.ok(source.includes("from('calls')"));
  assert.ok(source.includes("from('agents')"));
  assert.ok(source.includes("from('settings')"));
  assert.ok(source.includes('sarvam_app_id'));
  assert.ok(source.includes('sarvam_org_id'));
  assert.ok(source.includes('sarvam_workspace_id'));
  assert.ok(source.includes('audio_state'));
  assert.ok(!source.includes('node:'));
  assert.ok(!source.includes('Deno.'));
  assert.ok(!source.includes('process.env'));
  assert.ok(!source.includes('console.'));
  assert.ok(!source.includes('fetch('));
  assert.ok(!/\.(insert|update|delete|upsert)\s*\(/.test(source));
  assert.ok(!source.includes('.rpc('));
  assert.ok(!/storage/i.test(source));
  assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(source));
  assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(source));
  assert.ok(!/Bearer\s+[A-Za-z0-9._-]{10,}/.test(source));
});

// ---------------------------------------------------------------------------
// Task 2: recording-stream handler tests
// ---------------------------------------------------------------------------

const STORE_OK = {
  ok: true,
  call: { id: CALL_ID, interaction_id: '20261219/interaction-1', app_id: 'app/id' },
  settings: { sarvam_org_id: 'org one', sarvam_workspace_id: 'ws/two' },
};

const EXPECTED_RECORDING_URL =
  'https://apps.sarvam.ai/api/analytics/v1/org%20one/ws%2Ftwo/app%2Fid/recordings/20261219%2Finteraction-1';

function makeHandlerAuth({ role = 'admin', active = true } = {}) {
  const calls = [];
  return {
    calls,
    async verifyAccessToken(token) {
      calls.push({ op: 'verifyAccessToken' });
      return token === GOOD_TOKEN ? { id: USER_ID } : null;
    },
    async loadProfile(userId) {
      calls.push({ op: 'loadProfile', userId });
      return { id: userId, role, active, full_name: 'Synthetic Staff' };
    },
  };
}

function makeRecordingStore(result) {
  const calls = [];
  return {
    calls,
    async getCallForAudio(callId) {
      calls.push(callId);
      if (result instanceof Error) throw result;
      return typeof result === 'function' ? result(callId) : result;
    },
  };
}

function makeUpstreamFetch(options = {}) {
  const calls = [];
  const streams = [];
  const bodyText = options.bodyText ?? 'wave-bytes';
  const status = options.status;
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    if (options.throwError) throw options.throwError;
    if (status !== undefined && (status < 200 || status >= 300)) {
      return makeErrorResponse(status, options.headers ?? {});
    }
    const headers =
      options.contentType === null
        ? makeHeaders()
        : makeHeaders({ 'content-type': options.contentType ?? 'audio/wav' });
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(bodyText));
        controller.close();
      },
    });
    streams.push(stream);
    return {
      status: 200,
      headers,
      body: stream,
      text() {
        throw new Error('upstream text() must not be read');
      },
      json() {
        throw new Error('upstream json() must not be read');
      },
    };
  };
  return { calls, streams, fetchImpl };
}

function makeHandler(options = {}) {
  const auth = makeHandlerAuth({ role: options.role ?? 'admin', active: options.active ?? true });
  const storeResult = 'storeResult' in options ? options.storeResult : STORE_OK;
  const store = makeRecordingStore(storeResult);
  const upstreamOptions = options.upstreamOptions ?? {};
  const upstream = makeUpstreamFetch(upstreamOptions);
  const sarvamApiKey = 'sarvamApiKey' in options ? options.sarvamApiKey : FIXTURE_KEY;
  const handler = createRecordingStreamHandler({
    auth,
    store,
    sarvamApiKey,
    fetchImpl: upstream.fetchImpl,
    timeoutMs: options.timeoutMs,
  });
  return { auth, store, upstream, handler };
}

function makeRecordingRequest(options = {}) {
  const method = options.method ?? 'GET';
  const token = 'token' in options ? options.token : GOOD_TOKEN;
  const callId = 'callId' in options ? options.callId : CALL_ID;
  const headers = {};
  if (token !== null) headers.authorization = `Bearer ${token}`;
  let target = 'https://example.test/functions/v1/recording-stream';
  if (options.rawQuery !== undefined) {
    target += `?${options.rawQuery}`;
  } else if (callId !== null) {
    target += `?call_id=${encodeURIComponent(callId)}`;
  }
  return new Request(target, { method, headers });
}

test('19. handler streams 200 WAV for admin/manager/agent by passing the upstream stream by identity with no-store/nosniff headers', async () => {
  for (const role of ['admin', 'manager', 'agent']) {
    const { store, upstream, handler } = makeHandler({ role });
    const response = await handler(makeRecordingRequest());

    assert.equal(response.status, 200, role);
    assert.equal(response.headers.get('content-type'), 'audio/wav');
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    assert.strictEqual(response.body, upstream.streams[0]);
    assert.equal(await response.text(), 'wave-bytes');
    assert.deepEqual(store.calls, [CALL_ID]);
    assert.equal(upstream.calls.length, 1);
    assert.equal(upstream.calls[0].url, EXPECTED_RECORDING_URL);
    assert.equal(upstream.calls[0].init.method, 'GET');
    assert.equal(upstream.calls[0].init.headers['X-API-Key'], FIXTURE_KEY);
    const headerText = JSON.stringify([...response.headers.entries()]);
    assert.ok(!headerText.includes(FIXTURE_KEY));
    assert.ok(!headerText.includes('20261219'));
  }
});

test('20. handler passes a custom upstream content-type through and defaults to audio/wav when absent', async () => {
  const custom = makeHandler({ upstreamOptions: { contentType: 'audio/x-wav' } });
  const customResponse = await custom.handler(makeRecordingRequest());
  assert.equal(customResponse.headers.get('content-type'), 'audio/x-wav');
  assert.equal(await customResponse.text(), 'wave-bytes');

  const missing = makeHandler({ upstreamOptions: { contentType: null } });
  const missingResponse = await missing.handler(makeRecordingRequest());
  assert.equal(missingResponse.headers.get('content-type'), 'audio/wav');
  assert.equal(await missingResponse.text(), 'wave-bytes');
});

test('21. handler denies unauthenticated (401), viewer and inactive profiles (403) before store or upstream calls', async () => {
  const missingHeader = makeHandler();
  const missingRes = await missingHeader.handler(makeRecordingRequest({ token: null }));
  assert.equal(missingRes.status, 401);
  assert.deepEqual(await missingRes.json(), { ok: false, error: 'unauthorized' });
  assert.equal(missingHeader.auth.calls.length, 0);
  assert.equal(missingHeader.store.calls.length, 0);
  assert.equal(missingHeader.upstream.calls.length, 0);

  const wrongToken = makeHandler();
  const wrongRes = await wrongToken.handler(makeRecordingRequest({ token: 'wrong-token' }));
  assert.equal(wrongRes.status, 401);
  assert.deepEqual(await wrongRes.json(), { ok: false, error: 'unauthorized' });
  assert.ok(wrongToken.auth.calls.some((c) => c.op === 'verifyAccessToken'));
  assert.ok(!wrongToken.auth.calls.some((c) => c.op === 'loadProfile'));
  assert.equal(wrongToken.store.calls.length, 0);
  assert.equal(wrongToken.upstream.calls.length, 0);

  for (const options of [
    { role: 'viewer', active: true },
    { role: 'admin', active: false },
    { role: 'manager', active: false },
  ]) {
    const denied = makeHandler(options);
    const res = await denied.handler(makeRecordingRequest());
    assert.equal(res.status, 403, JSON.stringify(options));
    assert.deepEqual(await res.json(), { ok: false, error: 'forbidden' });
    assert.equal(denied.store.calls.length, 0, JSON.stringify(options));
    assert.equal(denied.upstream.calls.length, 0, JSON.stringify(options));
  }
});

test('22. handler rejects non-GET methods with 405 Allow: GET before auth, store or upstream calls', async () => {
  for (const method of ['POST', 'HEAD', 'PUT', 'DELETE']) {
    const { auth, store, upstream, handler } = makeHandler();
    const res = await handler(makeRecordingRequest({ method }));
    assert.equal(res.status, 405, method);
    assert.equal(res.headers.get('allow'), 'GET');
    assert.equal(auth.calls.length, 0, method);
    assert.equal(store.calls.length, 0, method);
    assert.equal(upstream.calls.length, 0, method);
    if (method !== 'HEAD') {
      assert.deepEqual(await res.json(), { ok: false, error: 'method_not_allowed' });
    }
  }
});

test('23. handler rejects missing or non-UUID call_id with 400 invalid_request before store or upstream calls', async () => {
  const cases = [
    { callId: null },
    { callId: '' },
    { callId: 'not-a-uuid' },
    { callId: `${CALL_ID}-extra` },
    { callId: '00000000-0000-4000-8000-00000000052' },
    { rawQuery: 'call_id=%20%20' },
    { rawQuery: 'call_id=not-a-uuid' },
  ];
  for (const options of cases) {
    const { store, upstream, handler } = makeHandler();
    const res = await handler(makeRecordingRequest(options));
    assert.equal(res.status, 400, JSON.stringify(options));
    assert.deepEqual(await res.json(), { ok: false, error: 'invalid_request' });
    assert.equal(store.calls.length, 0, JSON.stringify(options));
    assert.equal(upstream.calls.length, 0, JSON.stringify(options));
  }
});

test('24. handler returns constant 500 server_misconfigured when the configured Sarvam key is blank before auth/store/upstream', async () => {
  for (const sarvamApiKey of ['', '   ', null, undefined]) {
    const { auth, store, upstream, handler } = makeHandler({ sarvamApiKey });
    const res = await handler(makeRecordingRequest());
    assert.equal(res.status, 500);
    assert.deepEqual(await res.json(), { ok: false, error: 'server_misconfigured' });
    assert.equal(auth.calls.length, 0);
    assert.equal(store.calls.length, 0);
    assert.equal(upstream.calls.length, 0);
  }
});

test('25. handler maps store call_not_found to 404 call_not_found and other store failures to sanitised 500 internal_error', async () => {
  const notFound = makeHandler({ storeResult: { ok: false, error: 'call_not_found' } });
  const notFoundRes = await notFound.handler(makeRecordingRequest());
  assert.equal(notFoundRes.status, 404);
  assert.deepEqual(await notFoundRes.json(), { ok: false, error: 'call_not_found' });
  assert.deepEqual(notFound.store.calls, [CALL_ID]);
  assert.equal(notFound.upstream.calls.length, 0);

  for (const storeResult of [
    { ok: false, error: 'store_error' },
    new Error('store boom 9876543210'),
    null,
    'bad',
    {},
  ]) {
    const failing = makeHandler({ storeResult });
    const res = await failing.handler(makeRecordingRequest());
    assert.equal(res.status, 500, String(storeResult));
    const text = await res.text();
    assert.deepEqual(JSON.parse(text), { ok: false, error: 'internal_error' });
    assert.ok(!text.includes('store boom'));
    assert.ok(!text.includes('9876543210'));
    assert.equal(failing.upstream.calls.length, 0);
  }
});

test('26. handler returns 404 recording_unavailable without any upstream call when call/agent/settings prerequisites are missing', async () => {
  const baseCall = { id: CALL_ID, interaction_id: '20261219/interaction-1', app_id: 'app/id' };
  const baseSettings = { sarvam_org_id: 'org one', sarvam_workspace_id: 'ws/two' };
  const cases = [
    { ok: true, call: { ...baseCall, interaction_id: null }, settings: baseSettings },
    { ok: true, call: { ...baseCall, interaction_id: '   ' }, settings: baseSettings },
    { ok: true, call: { ...baseCall, app_id: null }, settings: baseSettings },
    { ok: true, call: { ...baseCall, app_id: '' }, settings: baseSettings },
    { ok: true, call: baseCall, settings: { ...baseSettings, sarvam_org_id: null } },
    { ok: true, call: baseCall, settings: { ...baseSettings, sarvam_workspace_id: '  ' } },
    { ok: true, call: null, settings: baseSettings },
    { ok: true, call: baseCall, settings: null },
  ];
  for (const storeResult of cases) {
    const { store, upstream, handler } = makeHandler({ storeResult });
    const res = await handler(makeRecordingRequest());
    assert.equal(res.status, 404, JSON.stringify(storeResult));
    assert.deepEqual(await res.json(), { ok: false, error: 'recording_unavailable' });
    assert.deepEqual(store.calls, [CALL_ID]);
    assert.equal(upstream.calls.length, 0, JSON.stringify(storeResult));
  }
});

test('27. handler maps upstream 404 to 404 recording_unavailable with no key/body/url/interaction leak', async () => {
  const { store, upstream, handler } = makeHandler({ upstreamOptions: { status: 404 } });
  await withCapturedLogs(async (lines) => {
    const res = await handler(makeRecordingRequest());
    assert.equal(res.status, 404);
    const text = await res.text();
    assert.deepEqual(JSON.parse(text), { ok: false, error: 'recording_unavailable' });
    assert.ok(!text.includes(FIXTURE_KEY));
    assert.ok(!text.includes('upstream-error-body'));
    assert.ok(!text.includes('20261219/interaction-1'));
    assert.ok(!text.includes('apps.sarvam.ai'));
    assert.ok(!text.includes('https://'));
    assert.equal(upstream.calls.length, 1);
    assert.deepEqual(store.calls, [CALL_ID]);
    for (const line of lines) {
      assert.ok(!line.includes(FIXTURE_KEY));
      assert.ok(!line.includes('upstream-error-body'));
    }
  });
});

test('28. handler maps upstream 503 (after retries) to 502 recording_upstream_failed with a sanitised body', async () => {
  const { upstream, handler } = makeHandler({ upstreamOptions: { status: 503 } });
  await withCapturedLogs(async (lines) => {
    const res = await handler(makeRecordingRequest());
    assert.equal(res.status, 502);
    const text = await res.text();
    assert.deepEqual(JSON.parse(text), { ok: false, error: 'recording_upstream_failed' });
    assert.ok(!text.includes(FIXTURE_KEY));
    assert.ok(!text.includes('upstream-error-body'));
    assert.ok(!text.includes('20261219'));
    assert.ok(!text.includes('apps.sarvam.ai'));
    assert.ok(!text.includes('https://'));
    assert.equal(upstream.calls.length, 3);
    assert.ok(lines.length >= 3);
    for (const line of lines) {
      assert.ok(!line.includes(FIXTURE_KEY));
      assert.ok(!line.includes('upstream-error-body'));
    }
  });
});

test('29. handler maps an upstream network throw to 502 recording_upstream_failed with one attempt and no raw error leak', async () => {
  const throwError = new Error(
    `upstream boom ${FIXTURE_KEY} https://apps.sarvam.ai/x 20261219/interaction-1`,
  );
  const { upstream, handler } = makeHandler({ upstreamOptions: { throwError } });
  await withCapturedLogs(async (lines) => {
    const res = await handler(makeRecordingRequest());
    assert.equal(res.status, 502);
    const text = await res.text();
    assert.deepEqual(JSON.parse(text), { ok: false, error: 'recording_upstream_failed' });
    assert.ok(!text.includes(FIXTURE_KEY));
    assert.ok(!text.includes('upstream boom'));
    assert.ok(!text.includes('apps.sarvam.ai'));
    assert.ok(!text.includes('20261219/interaction-1'));
    assert.equal(upstream.calls.length, 1);
    for (const line of lines) {
      assert.ok(!line.includes(FIXTURE_KEY));
      assert.ok(!line.includes('upstream boom'));
    }
  });
});

test('30. recording-stream-handler.ts stays pure: role gate, encoded path, no buffering/storage/logging/env/secret literals', () => {
  const source = readRepo('supabase/functions/_shared/recording-stream-handler.ts');
  assert.ok(!source.includes('node:'));
  assert.ok(!source.includes('process.env'));
  assert.ok(!source.includes('Deno.'));
  assert.ok(!source.includes('fetch('));
  assert.ok(!source.includes('console.'));
  assert.ok(!source.includes('.from('));
  assert.ok(!source.includes('.rpc('));
  assert.ok(!source.includes('arrayBuffer'));
  assert.ok(!/\.blob\(|\.text\(|\.json\(/.test(source));
  assert.ok(!/storage/i.test(source));
  assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(source));
  assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(source));
  assert.ok(!/Bearer\s+[A-Za-z0-9._-]{10,}/.test(source));
  assert.match(
    source,
    /import\s+type\s*\{[^}]*DashboardAuthAdapter[^}]*\}\s*from\s*'\.\/dashboard-auth\.ts'/,
  );
  const dashboardAuthImport = source.match(
    /import\s*\{([^}]*)\}\s*from\s*'\.\/dashboard-auth\.ts'/,
  );
  assert.ok(dashboardAuthImport, 'runtime dashboard-auth import must exist');
  for (const name of ['authenticateDashboardRequest', 'jsonResponse', 'methodNotAllowed']) {
    assert.ok(new RegExp(`\\b${name}\\b`).test(dashboardAuthImport[1]), `${name} import`);
  }
  const sarvamImport = source.match(/import\s*\{([^}]*)\}\s*from\s*'\.\/sarvam\.ts'/);
  assert.ok(sarvamImport, 'runtime sarvam import must exist');
  for (const name of ['buildInteractionPath', 'sarvamStreamRequest', 'SarvamError']) {
    assert.ok(new RegExp(`\\b${name}\\b`).test(sarvamImport[1]), `${name} import`);
  }
  assert.match(source, /roles:\s*\[\s*'admin',\s*'manager',\s*'agent'\s*\]/);
  assert.ok(!source.includes("'viewer'"));
  assert.ok(source.includes("'cache-control': 'no-store'"));
  assert.ok(source.includes("'x-content-type-options': 'nosniff'"));
  assert.ok(source.includes('encodeURIComponent'));
  assert.ok(source.includes('buildInteractionPath('));
  assert.ok(!source.includes('sarvamRequest('));
  assert.ok(!source.includes('https://apps.sarvam.ai'));
  assert.ok(!/https?:\/\//.test(source));
  assert.ok(source.includes('createRecordingStreamHandler'));
});

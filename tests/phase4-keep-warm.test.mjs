// Zero-dependency tests for the Phase 4 keep-warm handler, thin cron entry and
// auth-free live warm route (JOB-01, OPS-05, T-4-07/T-4-10).
// Run with: node --test tests/phase4-keep-warm.test.mjs
//
// Fake fetch and mock clocks only; no network, database, credentials or env
// file reads. Fixture secrets/URLs are synthetic test literals.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  KEEP_WARM_TIMEOUT_MS,
  createKeepWarmHandler,
} from '../supabase/functions/_shared/keep-warm.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const CRON_SECRET = 'synthetic_cron_secret_for_keep_warm_tests';
const OTHER_SECRET = 'synthetic_wrong_cron_secret_only';
const LIVE_WARM_URL = 'https://project.test/functions/v1/live-call/warm';

function makeFakeFetch(impl = async () => ({ status: 200 })) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    return impl(url, init);
  };
  return { calls, fetchImpl };
}

function makeHandler(fetchImpl, overrides = {}) {
  return createKeepWarmHandler({
    cronSecret: CRON_SECRET,
    liveWarmUrl: LIVE_WARM_URL,
    fetchImpl,
    ...overrides,
  });
}

function warmRequest({ method = 'POST', secret = CRON_SECRET } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (secret !== null && secret !== undefined) {
    headers['x-cron-secret'] = secret;
  }
  return new Request('https://project.test/functions/v1/keep-warm', {
    method,
    headers,
  });
}

async function readJson(response) {
  const text = await response.text();
  return { text, body: JSON.parse(text) };
}

async function captureLogs(fn) {
  const lines = [];
  const original = {
    log: console.log,
    warn: console.warn,
    error: console.error,
    debug: console.debug,
  };
  const sink = (...args) => {
    lines.push(args.map((arg) => (typeof arg === 'string' ? arg : String(arg))).join(' '));
  };
  console.log = sink;
  console.warn = sink;
  console.error = sink;
  console.debug = sink;
  try {
    const value = await fn();
    return { value, lines };
  } finally {
    console.log = original.log;
    console.warn = original.warn;
    console.error = original.error;
    console.debug = original.debug;
  }
}

function envReads(src) {
  return [...src.matchAll(/Deno\.env\.get\('([^']+)'\)/g)]
    .map((match) => match[1])
    .sort();
}

test('1. KEEP_WARM_TIMEOUT_MS default is 3000 ms', () => {
  assert.equal(KEEP_WARM_TIMEOUT_MS, 3000);
});

test('2. handler returns constant 500 for missing secret or non-https warm URL with zero fetch calls', async () => {
  const cases = [
    { cronSecret: '', liveWarmUrl: LIVE_WARM_URL },
    { cronSecret: '   ', liveWarmUrl: LIVE_WARM_URL },
    { cronSecret: CRON_SECRET, liveWarmUrl: 'http://project.test/warm' },
    { cronSecret: CRON_SECRET, liveWarmUrl: '' },
    { cronSecret: CRON_SECRET, liveWarmUrl: undefined },
  ];
  for (const overrides of cases) {
    const { calls, fetchImpl } = makeFakeFetch();
    const handler = createKeepWarmHandler({ fetchImpl, ...overrides });
    const res = await handler(warmRequest());
    const { text, body } = await readJson(res);
    assert.equal(res.status, 500);
    assert.deepEqual(body, { ok: false, error: 'server_misconfigured' });
    assert.equal(calls.length, 0);
    assert.ok(!text.includes('http://'));
    assert.ok(!text.includes(CRON_SECRET));
  }
});

test('3. non-POST requests return 405 with zero fetch calls', async () => {
  const { calls, fetchImpl } = makeFakeFetch();
  const handler = makeHandler(fetchImpl);
  for (const method of ['GET', 'PUT', 'DELETE', 'HEAD']) {
    const res = await handler(warmRequest({ method }));
    const { body } = await readJson(res);
    assert.equal(res.status, 405);
    assert.deepEqual(body, { ok: false, error: 'method_not_allowed' });
  }
  assert.equal(calls.length, 0);
});

test('4. missing/wrong x-cron-secret returns 401 with zero fetch calls', async () => {
  const { calls, fetchImpl } = makeFakeFetch();
  const handler = makeHandler(fetchImpl);
  for (const secret of [null, '', OTHER_SECRET]) {
    const res = await handler(warmRequest({ secret }));
    const { body } = await readJson(res);
    assert.equal(res.status, 401);
    assert.deepEqual(body, { ok: false, error: 'unauthorized' });
  }
  assert.equal(calls.length, 0);
});

test('5. authenticated POST makes one GET to the exact warm URL and returns latency summary', async () => {
  const { calls, fetchImpl } = makeFakeFetch(async () => ({ status: 200 }));
  const nowValues = [1000, 1042];
  let nowIndex = 0;
  const handler = makeHandler(fetchImpl, { now: () => nowValues[nowIndex++] });

  const res = await handler(warmRequest());
  const { body } = await readJson(res);
  assert.equal(res.status, 200);
  assert.deepEqual(body, {
    ok: true,
    live_ok: true,
    live_status: 200,
    latency_ms: 42,
  });
  assert.deepEqual(Object.keys(body).sort(), ['latency_ms', 'live_ok', 'live_status', 'ok']);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, LIVE_WARM_URL);
  assert.equal(calls[0].init.method, 'GET');
  assert.ok(calls[0].init.signal instanceof AbortSignal);
  assert.equal(calls[0].init.signal.aborted, false);
});

test('6. non-200 upstream status reports live_ok false and the numeric status', async () => {
  for (const status of [204, 401, 500, 503]) {
    const { calls, fetchImpl } = makeFakeFetch(async () => ({ status }));
    const handler = makeHandler(fetchImpl, { now: () => 500 });
    const res = await handler(warmRequest());
    const { body } = await readJson(res);
    assert.equal(res.status, 200);
    assert.equal(body.ok, true);
    assert.equal(body.live_ok, false);
    assert.equal(body.live_status, status);
    assert.equal(body.latency_ms, 0);
    assert.equal(calls.length, 1);
  }
});

test('7. thrown fetch returns HTTP 200 with live_ok false, live_status null and finite latency', async () => {
  const { fetchImpl } = makeFakeFetch(async () => {
    throw new Error('synthetic_network_failure');
  });
  const nowValues = [250, 280];
  let nowIndex = 0;
  const handler = makeHandler(fetchImpl, { now: () => nowValues[nowIndex++] });
  const res = await handler(warmRequest());
  const { body } = await readJson(res);
  assert.equal(res.status, 200);
  assert.deepEqual(body, {
    ok: true,
    live_ok: false,
    live_status: null,
    latency_ms: 30,
  });
});

test('8. never-resolving fetch returns promptly via the AbortController timeout path', async () => {
  let capturedSignal = null;
  const { fetchImpl } = makeFakeFetch(
    (_url, init) =>
      new Promise(() => {
        capturedSignal = init.signal;
      }),
  );
  const handler = makeHandler(fetchImpl, { timeoutMs: 20 });
  const started = Date.now();
  const res = await handler(warmRequest());
  const elapsed = Date.now() - started;
  const { body } = await readJson(res);
  assert.equal(res.status, 200);
  assert.equal(body.ok, true);
  assert.equal(body.live_ok, false);
  assert.equal(body.live_status, null);
  assert.ok(Number.isFinite(body.latency_ms) && body.latency_ms >= 0);
  assert.ok(elapsed < 1000, 'timeout path resolves quickly');
  assert.ok(capturedSignal !== null && capturedSignal.aborted === true);
});

test('9. responses and logs never contain the secret, live warm URL or marker path segment', async () => {
  const markerUrl =
    'https://project.test/marker-distinct-path/functions/v1/live-call/warm?marker=distinct_marker_segment';
  const { fetchImpl } = makeFakeFetch(async () => ({ status: 200 }));
  const handler = makeHandler(fetchImpl, { liveWarmUrl: markerUrl });

  const run = await captureLogs(async () => {
    const res = await handler(warmRequest());
    return readJson(res);
  });
  const logs = run.lines.join('\n');
  assert.ok(logs.length > 0, 'handler logs a safe summary');
  for (const forbidden of [
    CRON_SECRET,
    markerUrl,
    'marker-distinct-path',
    'distinct_marker_segment',
    'live-call/warm',
  ]) {
    assert.ok(!logs.includes(forbidden), `logs must not contain ${forbidden}`);
    assert.ok(!run.value.text.includes(forbidden), `response must not contain ${forbidden}`);
  }
  assert.equal(run.value.body.ok, true);
  assert.equal(run.value.body.live_ok, true);
  assert.equal(run.value.body.live_status, 200);
  assert.ok(
    Number.isFinite(run.value.body.latency_ms) && run.value.body.latency_ms >= 0,
  );
  assert.deepEqual(Object.keys(run.value.body).sort(), [
    'latency_ms',
    'live_ok',
    'live_status',
    'ok',
  ]);

  // Error path is also leak-free.
  const failing = makeFakeFetch(async () => {
    throw new Error('synthetic_network_failure');
  });
  const failRun = await captureLogs(async () => {
    const res = await makeHandler(failing.fetchImpl, { liveWarmUrl: markerUrl })(warmRequest());
    return readJson(res);
  });
  const failLogs = failRun.lines.join('\n');
  for (const forbidden of [CRON_SECRET, markerUrl, 'marker-distinct-path', 'live_warm_url']) {
    assert.ok(!failLogs.includes(forbidden));
    assert.ok(!failRun.value.text.includes(forbidden));
  }
});

test('10. keep-warm.ts stays pure and accesses fetch only through injected/global fallback', () => {
  const src = read('supabase/functions/_shared/keep-warm.ts');
  assert.ok(src.includes('constantTimeEqualString'));
  assert.ok(src.includes("from './webhook-processor.ts'"));
  assert.ok(src.includes('safeLog'));
  assert.ok(src.includes("from './log.ts'"));
  assert.ok(src.includes('deps.fetchImpl ?? globalThis.fetch'));
  assert.ok(src.includes('globalThis.fetch'));
  assert.ok(!src.includes('fetch('), 'no raw fetch( token');
  for (const forbidden of ['node:', 'process.env', 'Deno.env', 'console.']) {
    assert.ok(!src.includes(forbidden), `keep-warm.ts must not contain ${forbidden}`);
  }
  assert.ok(!src.includes('console.log'));
  assert.ok(!src.includes('console.error'));
  assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(src));
  assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(src));
  assert.ok(!/Bearer\s+[A-Za-z0-9._-]{10,}/.test(src));
});

test('11. keep-warm entry reads only SUPABASE_URL/CRON_SECRET and delegates to the handler', () => {
  const src = read('supabase/functions/keep-warm/index.ts');
  assert.deepEqual(envReads(src), ['CRON_SECRET', 'SUPABASE_URL']);
  assert.ok(src.includes('Deno.serve('));
  assert.ok(src.includes('createKeepWarmHandler({'));
  assert.ok(src.includes('/functions/v1/live-call/warm'));
  assert.ok(src.includes("JSON.stringify({ ok: false, error: 'server_misconfigured' })"));
  assert.ok(!src.includes('supabase-js'));
  for (const forbidden of [
    'console.',
    'fetch(',
    'process.env',
    '.from(',
    'verifyJwt',
    'getUser',
    '.env.local',
    '${',
    'net.http_post',
    'cron.schedule',
  ]) {
    assert.ok(!src.includes(forbidden), `keep-warm entry must not contain ${forbidden}`);
  }
  assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(src));
  assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(src));
  assert.ok(!/Bearer\s+[A-Za-z0-9._-]{10,}/.test(src));
});

test('12. live-call /warm route stays auth-free constant GET/HEAD and touches no handler or store', () => {
  const src = read('supabase/functions/live-call/index.ts');
  assert.ok(src.includes("'/warm'"));
  assert.ok(src.includes('warm: true'));
  assert.ok(src.includes('jsonResponse(200, { ok: true, warm: true })'));

  const warmStart = src.indexOf("if (pathname.endsWith('/warm')");
  assert.ok(warmStart >= 0, 'warm branch exists');
  const returnIndex = src.indexOf(
    'return jsonResponse(200, { ok: true, warm: true });',
    warmStart,
  );
  assert.ok(returnIndex > warmStart, 'warm branch returns constant 200');
  const closeIndex = src.indexOf('}', returnIndex);
  assert.ok(closeIndex > returnIndex);
  const branch = src.slice(warmStart, closeIndex + 1);
  assert.ok(branch.includes("req.method === 'GET'"));
  assert.ok(branch.includes("req.method === 'HEAD'"));
  assert.ok(branch.includes("{ ok: true, warm: true }"));
  for (const forbidden of ['toolSecret', 'hookHandler', 'toolHandler', 'store']) {
    assert.ok(!branch.includes(forbidden), `warm branch must not reference ${forbidden}`);
  }
});

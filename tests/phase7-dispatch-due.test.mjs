// Zero-dependency tests for the Phase 7 dispatch-due handler, dispatch store
// adapter and thin cron-secret Edge entry (FOLLOW-04, FOLLOW-06, FOLLOW-07,
// FOLLOW-08, T-7-17..T-7-21).
// Run with: node --test tests/phase7-dispatch-due.test.mjs
//
// Fake store/outbound/clock, Request/Response only; no network, database,
// credentials or env-file reads. Synthetic `+9190000000xx` phones, secret and
// fixed UUIDs only.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDispatchDueHandler } from '../supabase/functions/_shared/callback-dispatch-handler.ts';
import { createSupabaseCallbackDispatchStore } from '../supabase/functions/_shared/callback-dispatch-store-supabase.ts';
import {
  callbackWindowFromSettings,
  planAutoCallback,
  planAutoRetry,
} from '../supabase/functions/_shared/callback-scheduler.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const HANDLER_PATH = 'supabase/functions/_shared/callback-dispatch-handler.ts';
const STORE_PATH = 'supabase/functions/_shared/callback-dispatch-store-supabase.ts';
const ENTRY_PATH = 'supabase/functions/dispatch-due/index.ts';

const SECRET = 'synthetic-cron-secret-0001';
const NOW_MS = Date.parse('2026-12-21T04:00:00.000Z'); // Monday 09:30 IST
const NOW_ISO = '2026-12-21T04:00:00.000Z';

const PHONE_1 = '+919000000041';
const PHONE_2 = '+919000000042';
const AGENT_PHONE = '+919000000049';
const FOLLOWUP_ID_1 = '00000000-0000-4000-8000-000000000751';
const FOLLOWUP_ID_2 = '00000000-0000-4000-8000-000000000752';
const FOLLOWUP_ID_3 = '00000000-0000-4000-8000-000000000753';
const FOLLOWUP_ID_4 = '00000000-0000-4000-8000-000000000754';

const OPEN_SETTINGS = {
  callback_auto_enabled: true,
  callback_start: '09:00',
  callback_end: '18:00',
  callback_days: [1, 2, 3, 4, 5, 6],
  callback_max_attempts: 3,
  callback_gap_minutes: 15,
  callback_max_days_ahead: 7,
  max_parallel_instant: 4,
};

const OUTBOUND_CONFIG = {
  orgId: 'synthetic-org',
  workspaceId: 'synthetic-workspace',
  appId: 'synthetic-app',
  appVersion: 7,
  connectionId: 'synthetic-connection',
  agentPhoneNumber: AGENT_PHONE,
  callbackAutoEnabled: true,
  callbackStart: '09:00',
  callbackEnd: '18:00',
  callbackDays: [1, 2, 3, 4, 5, 6],
  callbackMaxAttempts: 3,
  callbackGapMinutes: 15,
  callbackMaxDaysAhead: 7,
  maxParallelInstant: 4,
};

const ROW_DATETIME = {
  id: FOLLOWUP_ID_1,
  requested_text: 'Please call about switches',
  requested_due_at: '2026-12-21T05:00:00.000Z',
  due_at: '2026-12-21T05:00:00.000Z',
  source_started_at: '2026-12-21T03:50:00.000Z',
};
const ROW_TEXT = {
  id: FOLLOWUP_ID_2,
  requested_text: 'today at 11:00 am',
  requested_due_at: null,
  due_at: null,
  source_started_at: '2026-12-21T03:50:00.000Z',
};
const ROW_NEEDS_TIME = {
  id: FOLLOWUP_ID_3,
  requested_text: 'sometime tomorrow maybe',
  requested_due_at: null,
  due_at: null,
  source_started_at: '2026-12-21T03:50:00.000Z',
};
const ROW_ADJUSTED = {
  id: FOLLOWUP_ID_4,
  requested_text: 'late evening callback',
  requested_due_at: '2026-12-21T16:00:00.000Z',
  due_at: null,
  source_started_at: null,
};

const CLAIMED_ROW_1 = {
  followup_id: FOLLOWUP_ID_1,
  phone_e164: PHONE_1,
  caller_name: 'Synthetic Caller One',
  previous_summary: 'Previous synthetic summary one',
  requested_text: 'Please call about switches',
  ticket_summary: 'Ticket summary one',
  source_call_summary: 'Source call summary one',
  attempt_number: 1,
  max_attempts: 3,
  mode: 'auto',
};
const CLAIMED_ROW_2 = {
  followup_id: FOLLOWUP_ID_2,
  phone_e164: PHONE_2,
  caller_name: '  Synthetic   Caller Two ',
  previous_summary: '  Previous synthetic summary two ',
  requested_text: '  Please call about wires  ',
  ticket_summary: '   ',
  source_call_summary: 'Source call summary two',
  attempt_number: 2,
  max_attempts: 3,
  mode: 'auto',
};

function makeRequest({ method = 'POST', headers, body } = {}) {
  const finalHeaders =
    headers !== undefined ? headers : { 'x-cron-secret': SECRET };
  const init = { method, headers: finalHeaders };
  if (method !== 'GET' && method !== 'HEAD' && body !== undefined) {
    init.body = typeof body === 'string' ? body : JSON.stringify(body);
  }
  return new Request('https://example.test/functions/v1/dispatch-due', init);
}

async function readJson(response) {
  const text = await response.text();
  return { text, body: JSON.parse(text) };
}

function makeStore(overrides = {}) {
  const calls = [];
  const defaults = {
    getDispatchSettings: async () => ({ ok: true, settings: OPEN_SETTINGS }),
    getOutboundConfig: async () => ({
      ok: true,
      configured: true,
      config: OUTBOUND_CONFIG,
    }),
    listUnpreparedAutoCallbacks: async () => ({ ok: true, rows: [] }),
    commitCallbackPlan: async () => ({ ok: true, data: { ok: true, changed: true } }),
    claimDueCallbacks: async () => ({
      ok: true,
      data: { claimed: [], skipped: { dnc: 0, phone: 0, open_call: 0 } },
    }),
    recordCallbackDispatch: async () => ({ ok: true, data: { ok: true, changed: true } }),
  };
  const store = {};
  for (const method of Object.keys(defaults)) {
    store[method] = async (...args) => {
      calls.push({ method, args });
      const override = overrides[method];
      if (typeof override === 'function') return override(...args);
      if (override !== undefined) return override;
      return defaults[method](...args);
    };
    if (method in overrides && overrides[method] instanceof Error) {
      store[method] = async (...args) => {
        calls.push({ method, args });
        throw overrides[method];
      };
    }
  }
  return { store, calls };
}

function makeOutbound(options = {}) {
  const calls = [];
  const outbound = {
    available: options.available === undefined ? true : options.available,
    async placeCallback(input) {
      calls.push({ method: 'placeCallback', input });
      if (options.throws) {
        throw new Error('provider boom ' + PHONE_1 + ' ' + SECRET);
      }
      if (typeof options.placeCallback === 'function') {
        return options.placeCallback(input);
      }
      if (options.placeCallback !== undefined) return options.placeCallback;
      return { ok: true, attempt_id: 'synthetic-attempt-0001' };
    },
  };
  return { outbound, calls };
}

function expectedPlan(row, settings = OPEN_SETTINGS) {
  const requestedAtMs = row.requested_due_at
    ? Date.parse(row.requested_due_at)
    : row.due_at
      ? Date.parse(row.due_at)
      : NaN;
  const callStartedAtMs = row.source_started_at
    ? Date.parse(row.source_started_at)
    : NaN;
  return planAutoCallback({
    nowMs: NOW_MS,
    requestedAtMs,
    requestedText: row.requested_text,
    callStartedAtMs,
    window: callbackWindowFromSettings(settings),
  });
}

function expectedCommitPayload(row) {
  const plan = expectedPlan(row);
  return {
    due_at: plan.needsTime ? null : new Date(plan.dueAtMs).toISOString(),
    requested_due_at:
      plan.requestedAtMs === null ? null : new Date(plan.requestedAtMs).toISOString(),
    adjusted: plan.adjusted === true,
    needs_time: plan.needsTime === true,
  };
}

function handlerFor({ store, outbound, cronSecret = SECRET, now = () => NOW_MS } = {}) {
  return createDispatchDueHandler({ store, outbound, cronSecret, now });
}

function assertCountsOnly(text) {
  for (const forbidden of [
    PHONE_1,
    PHONE_2,
    AGENT_PHONE,
    'Synthetic Caller',
    'Previous synthetic summary',
    'Ticket summary',
    'Source call summary',
    'synthetic-attempt-0001',
    'synthetic-attempt-0002',
    SECRET,
    'provider boom',
  ]) {
    assert.ok(!text.includes(forbidden), 'response leaked ' + forbidden);
  }
}

// ---------------------------------------------------------------------------
// Static source purity
// ---------------------------------------------------------------------------

test('1. dispatch handler is pure erasable TypeScript with injected ports and scheduler/transport imports', () => {
  assert.ok(existsSync(path.join(root, HANDLER_PATH)), 'handler must exist');
  const source = read(HANDLER_PATH);

  for (const forbidden of [
    'node:',
    'process.env',
    'Deno.env',
    'Deno.serve',
    'fetch(',
    'console.',
    'enum ',
    'namespace ',
    '.from(',
    '.rpc(',
    '.insert(',
    '.update(',
    '.delete(',
    '.upsert(',
    'getUser',
    'verifyJwt',
    'writeFile',
    'require(',
    'sk_',
    'whsec_',
    'SARVAM_API_KEY',
    'api_key',
  ]) {
    assert.ok(!source.includes(forbidden), 'handler must not contain ' + forbidden);
  }
  assert.ok(!source.includes('${'), 'handler must not use string interpolation');
  assert.ok(!/Bearer\s+[A-Za-z0-9._-]{10,}/.test(source), 'no bearer literal');

  assert.ok(
    source.includes("import { constantTimeEqualString } from './webhook-processor.ts';"),
    'imports Phase 3 constantTimeEqualString helper',
  );
  assert.ok(!source.includes('function constantTimeEqualString'), 'does not re-implement constant-time compare');
  assert.ok(source.includes("from './callback-scheduler.ts'"), 'imports callback scheduler');
  for (const helper of [
    'callbackAutoGateOpen',
    'callbackWindowFromSettings',
    'planAutoCallback',
    'planAutoRetry',
  ]) {
    assert.ok(source.includes(helper), 'uses scheduler helper ' + helper);
  }
  assert.ok(source.includes("from './outbound-sarvam.ts'"), 'imports outbound module');
  assert.ok(source.includes('buildCallbackAgentVariables'), 'uses callback variables builder');

  assert.ok(source.includes('export interface DispatchDueStore'), 'exports DispatchDueStore');
  assert.ok(source.includes('export interface OutboundPort'), 'exports OutboundPort');
  assert.ok(
    source.includes('export function createDispatchDueHandler('),
    'exports createDispatchDueHandler',
  );
  assert.ok(source.includes("request.headers.get('x-cron-secret')"), 'reads x-cron-secret header');
  assert.ok(source.includes('constantTimeEqualString(provided, cronSecret)'), 'constant-time compares secret');
  assert.ok(source.includes("Allow: 'POST'"), '405 sets Allow POST');
  assert.ok(source.includes('server_misconfigured'), 'has misconfigured guard');
  assert.ok(source.includes('provider_not_configured'), 'has provider-not-configured path');
  assert.ok(source.includes('clock_failed'), 'has clock validation failure path');
  assert.ok(source.includes('claimDueCallbacks('), 'claims via store port');
  assert.ok(source.includes('recordCallbackDispatch('), 'records dispatch via store port');
  assert.ok(source.includes('placeCallback('), 'dials via injected outbound port');
});

test('2. dispatch store adapter is a pure injected-client wrapper around allowlisted reads and 016 RPCs', () => {
  assert.ok(existsSync(path.join(root, STORE_PATH)), 'store must exist');
  const source = read(STORE_PATH);
  for (const forbidden of [
    'node:',
    'process.env',
    'Deno',
    'fetch(',
    'console.',
    'enum ',
    'namespace ',
    '.insert(',
    '.update(',
    '.delete(',
    '.upsert(',
    'store.schema',
    'table(',
    'sk_',
    'api_key',
  ]) {
    assert.ok(!source.includes(forbidden), 'store must not contain ' + forbidden);
  }
  assert.ok(!source.includes('${'), 'store must not use string interpolation');
  assert.ok(
    source.includes('export function createSupabaseCallbackDispatchStore('),
    'exports createSupabaseCallbackDispatchStore',
  );
  for (const rpcName of [
    'list_unprepared_auto_callbacks',
    'commit_callback_plan',
    'claim_due_callbacks',
    'record_callback_dispatch',
  ]) {
    assert.ok(source.includes(rpcName), 'wraps RPC ' + rpcName);
  }
  assert.ok(source.includes('createSupabaseOutboundConfigStore'), 'delegates outbound config read');
});

test('3. dispatch-due entry documents route/requirements/Phase 8 handoff and stays thin with optional SARVAM_API_KEY', () => {
  assert.ok(existsSync(path.join(root, ENTRY_PATH)), 'entry must exist');
  const source = read(ENTRY_PATH);

  assert.ok(
    source.includes("import { createClient } from 'npm:@supabase/supabase-js@2.120.1';"),
    'imports pinned createClient',
  );
  const versions = [...source.matchAll(/npm:@supabase\/supabase-js@([^']+)/g)].map(
    (match) => match[1],
  );
  assert.deepEqual(versions, ['2.120.1']);
  assert.equal((source.match(/npm:@supabase\/supabase-js@/g) ?? []).length, 1);

  assert.ok(
    source.includes("from '../_shared/callback-dispatch-store-supabase.ts'"),
    'imports dispatch store adapter',
  );
  assert.ok(
    source.includes("from '../_shared/callback-dispatch-handler.ts'"),
    'imports dispatch handler',
  );
  assert.ok(source.includes("from '../_shared/outbound-sarvam.ts'"), 'imports outbound module');
  assert.ok(source.includes('createSupabaseCallbackDispatchStore(client)'), 'wires store');
  assert.ok(source.includes('createSarvamOutboundPort({ apiKey: sarvamApiKey })'), 'wires outbound port');
  assert.ok(source.includes('createDispatchDueHandler({'), 'wires handler');
  assert.ok(source.includes('store,'), 'passes store');
  assert.ok(source.includes('outbound,'), 'passes outbound');
  assert.ok(source.includes('cronSecret,'), 'passes cron secret');
  assert.ok(source.includes('now: () => Date.now()'), 'passes injected now');
  assert.ok(source.includes('createClient(supabaseUrl, serviceRoleKey, {'), 'creates service client');
  assert.ok(source.includes('persistSession: false'), 'disables session persistence');
  assert.ok(source.includes('autoRefreshToken: false'), 'disables token refresh');
  assert.ok(source.includes('Deno.serve(() => misconfiguredResponse())'), 'guards misconfiguration');
  assert.ok(source.includes('Deno.serve((req) => handler(req))'), 'delegates to handler');

  for (const requirement of ['FOLLOW-04', 'FOLLOW-06', 'FOLLOW-07', 'FOLLOW-08']) {
    assert.ok(source.includes(requirement), 'links requirement ' + requirement);
  }
  assert.ok(source.includes('Route: POST /functions/v1/dispatch-due'), 'documents route');
  assert.ok(source.includes('--no-verify-jwt'), 'documents --no-verify-jwt');
  assert.ok(source.includes('x-cron-secret'), 'documents header auth');
  assert.ok(source.includes('CRON_SECRET'), 'documents CRON_SECRET');
  assert.ok(source.includes('Phase 8 owns pg_cron scheduling and job_runs'), 'documents Phase 8 ownership');
  assert.ok(source.includes('no cron.schedule'), 'states no cron schedule here');
  assert.ok(source.includes('SARVAM_API_KEY'), 'documents optional Sarvam key');
  assert.ok(!source.includes('cron.schedule('), 'no cron.schedule call');
  assert.ok(!source.includes('net.http_post'), 'no pg_net scheduling');
});

test('4. dispatch-due entry reads only required env plus optional SARVAM_API_KEY and has JSON-only constant misconfigured guard', () => {
  const source = read(ENTRY_PATH);

  const envNames = [...source.matchAll(/Deno\.env\.get\('([^']+)'\)/g)]
    .map((match) => match[1])
    .sort();
  assert.deepEqual(envNames, [
    'CRON_SECRET',
    'SARVAM_API_KEY',
    'SUPABASE_SERVICE_ROLE_KEY',
    'SUPABASE_URL',
  ]);
  assert.equal((source.match(/Deno\.env\b/g) ?? []).length, 4);
  assert.ok(source.includes("const supabaseUrl = Deno.env.get('SUPABASE_URL');"));
  assert.ok(source.includes("const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');"));
  assert.ok(source.includes("const cronSecret = Deno.env.get('CRON_SECRET');"));
  assert.ok(source.includes("const sarvamApiKey = Deno.env.get('SARVAM_API_KEY') ?? '';"));

  assert.ok(
    source.includes("JSON.stringify({ ok: false, error: 'server_misconfigured' })"),
    'guard returns constant misconfigured body',
  );
  assert.ok(source.includes('status: 500'), 'guard status 500');
  assert.ok(source.includes("'content-type': 'application/json'"), 'guard content-type json');
  assert.equal((source.match(/new Response\(/g) ?? []).length, 1, 'one Response construction');
  assert.ok(!source.includes("'OPTIONS'"), 'cron-only guard has no OPTIONS preflight handling');
  assert.ok(!source.includes('preflightResponse'), 'no OPTIONS preflight helper');
  assert.ok(!source.includes('access-control-allow-origin'), 'cron-only entry has no CORS preflight');
  assert.ok(
    source.includes('cronSecret.trim().length === 0'),
    'required cron secret rejects blank values',
  );

  for (const forbidden of [
    'console.',
    'process.env',
    'fetch(',
    'verifyJwt',
    'getUser',
    '.from(',
    '.rpc(',
    '.env.local',
    'require(',
    'import(',
    'JSON.parse',
    'request.json',
    'readJsonBody',
    "from 'node:",
    'node:',
    'api.sarvam.ai',
    'planAutoCallback',
    'buildCallbackAgentVariables',
    'claim_due_callbacks',
    'record_callback_dispatch',
    'callback_auto_gate_open',
  ]) {
    assert.ok(!source.includes(forbidden), 'entry must not contain ' + forbidden);
  }
  assert.ok(!source.includes('${'), 'entry must not interpolate strings');
  assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(source), 'no sk_ literal');
  assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(source), 'no whsec_ literal');
  assert.ok(!/Bearer\s+[A-Za-z0-9._-]{10,}/.test(source), 'no bearer literal');
});

// ---------------------------------------------------------------------------
// Auth, method, misconfiguration and body behavior
// ---------------------------------------------------------------------------

test('5. missing/blank cronSecret returns fixed 500 JSON server_misconfigured with no OPTIONS preflight', async () => {
  for (const badSecret of [undefined, '', '   ', null]) {
    const { store, calls } = makeStore();
    const { outbound, calls: outboundCalls } = makeOutbound();
    const handler = createDispatchDueHandler({
      store,
      outbound,
      cronSecret: badSecret,
      now: () => NOW_MS,
    });

    for (const method of ['POST', 'OPTIONS', 'GET']) {
      const response = await handler(makeRequest({ method, headers: { 'x-cron-secret': SECRET } }));
      const { text, body } = await readJson(response);
      const label = String(badSecret) + ' ' + method;
      assert.equal(response.status, 500, label);
      assert.equal(response.headers.get('content-type'), 'application/json', label);
      assert.deepEqual(body, { ok: false, error: 'server_misconfigured' }, label);
      assert.ok(!text.includes('access-control-allow'), label);
      assert.notEqual(response.status, 204, label);
    }
    assert.equal(calls.length, 0);
    assert.equal(outboundCalls.length, 0);
  }
});

test('6. non-POST requests including OPTIONS return 405 method_not_allowed with Allow POST and zero calls', async () => {
  for (const method of ['GET', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']) {
    const { store, calls } = makeStore();
    const { outbound, calls: outboundCalls } = makeOutbound();
    const handler = handlerFor({ store, outbound });
    const response = await handler(makeRequest({ method, headers: { 'x-cron-secret': SECRET } }));
    const { body } = await readJson(response);
    assert.equal(response.status, 405, method);
    assert.equal(response.headers.get('allow'), 'POST', method);
    assert.equal(response.headers.get('content-type'), 'application/json', method);
    assert.deepEqual(body, { ok: false, error: 'method_not_allowed' }, method);
    assert.notEqual(response.status, 204, method);
    assert.equal(calls.length, 0, method);
    assert.equal(outboundCalls.length, 0, method);
  }
});

test('7. wrong/missing/blank x-cron-secret returns 401 unauthorized before any store or outbound call', async () => {
  const headerCases = [
    ['missing header', {}],
    ['wrong secret', { 'x-cron-secret': 'synthetic-wrong-secret' }],
    ['blank secret', { 'x-cron-secret': '   ' }],
    ['extra char secret', { 'x-cron-secret': SECRET + 'x' }],
    ['authorization only', { authorization: 'Bearer synthetic-token-0001' }],
  ];
  for (const [label, headers] of headerCases) {
    const { store, calls } = makeStore();
    const { outbound, calls: outboundCalls } = makeOutbound();
    const handler = handlerFor({ store, outbound });
    const response = await handler(makeRequest({ headers }));
    const { text, body } = await readJson(response);
    assert.equal(response.status, 401, label);
    assert.equal(response.headers.get('content-type'), 'application/json', label);
    assert.deepEqual(body, { ok: false, error: 'unauthorized' }, label);
    assert.equal(calls.length, 0, label);
    assert.equal(outboundCalls.length, 0, label);
    assert.ok(!text.includes(SECRET), label + ' secret leak');
    assert.ok(!text.includes('synthetic-token-0001'), label + ' token leak');
  }
});

test('8. authenticated POST does not require or parse a JSON body', async () => {
  for (const body of [undefined, '', '{not-json', 'null', '[]']) {
    const { store, calls } = makeStore({
      getDispatchSettings: { ok: true, settings: { ...OPEN_SETTINGS, callback_auto_enabled: false } },
    });
    const { outbound } = makeOutbound();
    const handler = handlerFor({ store, outbound });
    const init = { method: 'POST', headers: { 'x-cron-secret': SECRET } };
    if (body !== undefined) init.body = body;
    const request = new Request('https://example.test/functions/v1/dispatch-due', init);
    const response = await handler(request);
    const { body: responseBody } = await readJson(response);
    assert.equal(response.status, 200, JSON.stringify(body));
    assert.equal(responseBody.ok, true, JSON.stringify(body));
    assert.deepEqual(calls.map((call) => call.method), ['getDispatchSettings']);
  }
});

// ---------------------------------------------------------------------------
// Gate closed matrix
// ---------------------------------------------------------------------------

test('9. closed/incomplete callback gate returns 200 gate_open false with zero list/claim/outbound calls', async () => {
  const cases = [
    ['auto disabled', { ...OPEN_SETTINGS, callback_auto_enabled: false }],
    ['auto unset', { ...OPEN_SETTINGS, callback_auto_enabled: null }],
    ['start missing', { ...OPEN_SETTINGS, callback_start: null }],
    ['end missing', { ...OPEN_SETTINGS, callback_end: null }],
    ['days missing', { ...OPEN_SETTINGS, callback_days: null }],
    ['days empty', { ...OPEN_SETTINGS, callback_days: [] }],
    ['days malformed', { ...OPEN_SETTINGS, callback_days: [1, 9] }],
    ['max attempts missing', { ...OPEN_SETTINGS, callback_max_attempts: null }],
    ['max attempts out of range', { ...OPEN_SETTINGS, callback_max_attempts: 0 }],
    ['gap missing', { ...OPEN_SETTINGS, callback_gap_minutes: null }],
    ['gap out of range', { ...OPEN_SETTINGS, callback_gap_minutes: 1441 }],
    ['max days missing', { ...OPEN_SETTINGS, callback_max_days_ahead: null }],
    ['max days out of range', { ...OPEN_SETTINGS, callback_max_days_ahead: 61 }],
  ];
  for (const [label, settings] of cases) {
    const { store, calls } = makeStore({
      getDispatchSettings: { ok: true, settings },
    });
    const { outbound, calls: outboundCalls } = makeOutbound();
    const handler = handlerFor({ store, outbound });
    const response = await handler(makeRequest());
    const { body } = await readJson(response);
    assert.equal(response.status, 200, label);
    assert.deepEqual(
      body,
      {
        ok: true,
        gate_open: false,
        dialed: 0,
        prepared: 0,
        needs_time: 0,
        claimed: 0,
        failed: 0,
        reason: 'auto_disabled',
      },
      label,
    );
    assert.deepEqual(calls.map((call) => call.method), ['getDispatchSettings'], label);
    assert.equal(outboundCalls.length, 0, label);
  }
});

// ---------------------------------------------------------------------------
// Gate open prepare/plan/commit flows
// ---------------------------------------------------------------------------

test('10. gate open lists 50 unprepared rows and commits exact planAutoCallback payloads (datetime/text/needs-time/adjusted)', async () => {
  const rows = [ROW_DATETIME, ROW_TEXT, ROW_NEEDS_TIME, ROW_ADJUSTED];
  const { store, calls } = makeStore({
    listUnpreparedAutoCallbacks: async () => ({ ok: true, rows }),
  });
  const { outbound, calls: outboundCalls } = makeOutbound({ available: false });
  const handler = handlerFor({ store, outbound });
  const response = await handler(makeRequest());
  const { text, body } = await readJson(response);

  const window = callbackWindowFromSettings(OPEN_SETTINGS);
  const planDatetime = expectedPlan(ROW_DATETIME);
  assert.equal(planDatetime.needsTime, false);
  assert.equal(planDatetime.adjusted, false);
  assert.equal(new Date(planDatetime.dueAtMs).toISOString(), '2026-12-21T05:00:00.000Z');
  assert.equal(new Date(planDatetime.requestedAtMs).toISOString(), '2026-12-21T05:00:00.000Z');

  const planText = expectedPlan(ROW_TEXT);
  assert.equal(planText.needsTime, false);
  assert.equal(new Date(planText.dueAtMs).toISOString(), '2026-12-21T05:30:00.000Z');

  const planNeeds = expectedPlan(ROW_NEEDS_TIME);
  assert.equal(planNeeds.needsTime, true);
  assert.equal(planNeeds.requestedAtMs, null);

  const planAdjusted = expectedPlan(ROW_ADJUSTED);
  assert.equal(planAdjusted.needsTime, false);
  assert.equal(planAdjusted.adjusted, true);
  assert.equal(new Date(planAdjusted.dueAtMs).toISOString(), '2026-12-22T03:30:00.000Z');
  assert.equal(new Date(planAdjusted.requestedAtMs).toISOString(), '2026-12-21T16:00:00.000Z');
  assert.ok(window);

  assert.equal(response.status, 200);
  assert.deepEqual(body, {
    ok: true,
    gate_open: true,
    provider_configured: false,
    prepared: 3,
    needs_time: 1,
    claimed: 0,
    dialed: 0,
    failed: 0,
    reason: 'provider_not_configured',
  });
  assert.equal(outboundCalls.length, 0);
  assertCountsOnly(text);

  const listCall = calls.find((call) => call.method === 'listUnpreparedAutoCallbacks');
  assert.ok(listCall);
  assert.deepEqual(listCall.args, [50]);

  const commitCalls = calls.filter((call) => call.method === 'commitCallbackPlan');
  assert.equal(commitCalls.length, 4);
  for (let i = 0; i < rows.length; i += 1) {
    assert.deepEqual(commitCalls[i].args[0], rows[i].id, rows[i].id);
    assert.deepEqual(commitCalls[i].args[1], expectedCommitPayload(rows[i]), rows[i].id);
  }
  assert.deepEqual(
    commitCalls.map((call) => call.args[1].needs_time),
    [false, false, true, false],
  );
  assert.deepEqual(
    commitCalls.map((call) => call.args[1].adjusted),
    [false, false, false, true],
  );
  assert.equal(commitCalls[2].args[1].due_at, null);
  assert.equal(commitCalls[2].args[1].requested_due_at, null);

  const methodNames = calls.map((call) => call.method);
  assert.ok(!methodNames.includes('claimDueCallbacks'));
  assert.ok(!methodNames.includes('getOutboundConfig'));
  assert.ok(!methodNames.includes('recordCallbackDispatch'));
});

test('11. committed plan failures are counted without throwing and later rows continue', async () => {
  let commitIndex = 0;
  const { store, calls } = makeStore({
    listUnpreparedAutoCallbacks: async () => ({ ok: true, rows: [ROW_DATETIME, ROW_TEXT] }),
    commitCallbackPlan: async () => {
      commitIndex += 1;
      if (commitIndex === 1) return { ok: false, error: 'invalid_payload' };
      return { ok: true, data: { ok: true, changed: true } };
    },
    claimDueCallbacks: async () => ({
      ok: true,
      data: { claimed: [], skipped: { dnc: 0, phone: 0, open_call: 0 } },
    }),
  });
  const { outbound } = makeOutbound();
  const handler = handlerFor({ store, outbound });
  const response = await handler(makeRequest());
  const { body } = await readJson(response);
  assert.equal(response.status, 200);
  assert.deepEqual(body, {
    ok: true,
    gate_open: true,
    provider_configured: true,
    prepared: 1,
    needs_time: 0,
    claimed: 0,
    dialed: 0,
    failed: 1,
    record_failed: 0,
    skipped: { dnc: 0, phone: 0, open_call: 0 },
  });
  assert.equal(calls.filter((call) => call.method === 'commitCallbackPlan').length, 2);
});

test('11a. commit_callback_plan changed false is not counted as prepared or needs_time', async () => {
  let commitIndex = 0;
  const { store, calls } = makeStore({
    listUnpreparedAutoCallbacks: async () => ({
      ok: true,
      rows: [ROW_DATETIME, ROW_TEXT, ROW_NEEDS_TIME],
    }),
    commitCallbackPlan: async () => {
      commitIndex += 1;
      if (commitIndex === 1) return { ok: true, data: { ok: true, changed: false } };
      if (commitIndex === 2) return { ok: true, data: { ok: true, changed: true } };
      return { ok: true, data: { ok: true, changed: false } };
    },
    claimDueCallbacks: async () => ({
      ok: true,
      data: { claimed: [], skipped: { dnc: 0, phone: 0, open_call: 0 } },
    }),
  });
  const { outbound } = makeOutbound();
  const handler = handlerFor({ store, outbound });
  const response = await handler(makeRequest());
  const { body } = await readJson(response);
  assert.equal(response.status, 200);
  assert.deepEqual(body, {
    ok: true,
    gate_open: true,
    provider_configured: true,
    prepared: 1,
    needs_time: 0,
    claimed: 0,
    dialed: 0,
    failed: 0,
    record_failed: 0,
    skipped: { dnc: 0, phone: 0, open_call: 0 },
  });
  assert.equal(calls.filter((call) => call.method === 'commitCallbackPlan').length, 3);
});

test('12. provider unavailable or outbound config unconfigured returns provider_configured false with zero claim/dial after prepare', async () => {
  const cases = [
    {
      label: 'outbound port unavailable',
      outboundOptions: { available: false },
      configOverride: undefined,
      expectedConfigCalls: 0,
    },
    {
      label: 'outbound config unconfigured',
      outboundOptions: { available: true },
      configOverride: { ok: true, configured: false, missing: ['appId'] },
      expectedConfigCalls: 1,
    },
    {
      label: 'outbound config read error',
      outboundOptions: { available: true },
      configOverride: { ok: false, error: 'store_error' },
      expectedConfigCalls: 1,
    },
    {
      label: 'outbound config throws',
      outboundOptions: { available: true },
      configOverride: async () => {
        throw new Error('config boom ' + SECRET);
      },
      expectedConfigCalls: 1,
    },
  ];
  for (const c of cases) {
    const { store, calls } = makeStore({
      listUnpreparedAutoCallbacks: async () => ({ ok: true, rows: [ROW_DATETIME] }),
      ...(c.configOverride !== undefined ? { getOutboundConfig: c.configOverride } : {}),
    });
    const { outbound, calls: outboundCalls } = makeOutbound(c.outboundOptions);
    const handler = handlerFor({ store, outbound });
    const response = await handler(makeRequest());
    const { text, body } = await readJson(response);
    assert.equal(response.status, 200, c.label);
    assert.deepEqual(
      body,
      {
        ok: true,
        gate_open: true,
        provider_configured: false,
        prepared: 1,
        needs_time: 0,
        claimed: 0,
        dialed: 0,
        failed: 0,
        reason: 'provider_not_configured',
      },
      c.label,
    );
    assert.equal(outboundCalls.length, 0, c.label);
    const methods = calls.map((call) => call.method);
    assert.ok(!methods.includes('claimDueCallbacks'), c.label + ' no claim');
    assert.ok(!methods.includes('recordCallbackDispatch'), c.label + ' no record');
    assert.equal(
      methods.filter((name) => name === 'getOutboundConfig').length,
      c.expectedConfigCalls,
      c.label,
    );
    assert.ok(!text.includes(SECRET), c.label + ' secret leak');
    assert.ok(!text.includes('config boom'), c.label + ' raw error leak');
  }
});

// ---------------------------------------------------------------------------
// Claim, dial, record dispatch
// ---------------------------------------------------------------------------

test('13. configured dispatch claims with now ISO and max_parallel_instant, dials exact outbound inputs, records success and returns counts only', async () => {
  const { store, calls } = makeStore({
    listUnpreparedAutoCallbacks: async () => ({ ok: true, rows: [ROW_DATETIME] }),
    claimDueCallbacks: async () => ({
      ok: true,
      data: {
        claimed: [CLAIMED_ROW_1, CLAIMED_ROW_2],
        skipped: { dnc: 1, phone: 2, open_call: 3 },
      },
    }),
  });
  const { outbound, calls: outboundCalls } = makeOutbound({
    placeCallback: async (input) => ({
      ok: true,
      attempt_id:
        input.userPhoneNumber === PHONE_1
          ? 'synthetic-attempt-0001'
          : 'synthetic-attempt-0002',
    }),
  });
  const handler = handlerFor({ store, outbound });
  const response = await handler(makeRequest());
  const { text, body } = await readJson(response);

  assert.equal(response.status, 200);
  assert.deepEqual(body, {
    ok: true,
    gate_open: true,
    provider_configured: true,
    prepared: 1,
    needs_time: 0,
    claimed: 2,
    dialed: 2,
    failed: 0,
    record_failed: 0,
    skipped: { dnc: 1, phone: 2, open_call: 3 },
  });
  assertCountsOnly(text);
  assert.deepEqual(Object.keys(body).sort(), [
    'claimed',
    'dialed',
    'failed',
    'gate_open',
    'needs_time',
    'ok',
    'prepared',
    'provider_configured',
    'record_failed',
    'skipped',
  ]);

  const claimCall = calls.find((call) => call.method === 'claimDueCallbacks');
  assert.ok(claimCall);
  assert.deepEqual(claimCall.args, [NOW_ISO, OPEN_SETTINGS.max_parallel_instant]);

  const expectedVariables1 = {
    caller_name: 'Synthetic Caller One',
    previous_summary: 'Previous synthetic summary one',
    callback_time_text: 'Please call about switches',
    call_type: 'callback',
    ticket_reason: 'Ticket summary one',
  };
  const expectedVariables2 = {
    caller_name: 'Synthetic Caller Two',
    previous_summary: 'Previous synthetic summary two',
    callback_time_text: 'Please call about wires',
    call_type: 'callback',
    ticket_reason: 'Source call summary two',
  };
  assert.deepEqual(
    Object.keys(expectedVariables1).sort(),
    ['call_type', 'callback_time_text', 'caller_name', 'previous_summary', 'ticket_reason'],
  );
  assert.equal(outboundCalls.length, 2);
  assert.deepEqual(outboundCalls[0].input, {
    orgId: OUTBOUND_CONFIG.orgId,
    workspaceId: OUTBOUND_CONFIG.workspaceId,
    appId: OUTBOUND_CONFIG.appId,
    appVersion: OUTBOUND_CONFIG.appVersion,
    connectionId: OUTBOUND_CONFIG.connectionId,
    agentPhoneNumber: OUTBOUND_CONFIG.agentPhoneNumber,
    userPhoneNumber: PHONE_1,
    agentVariables: expectedVariables1,
  });
  assert.deepEqual(outboundCalls[1].input, {
    orgId: OUTBOUND_CONFIG.orgId,
    workspaceId: OUTBOUND_CONFIG.workspaceId,
    appId: OUTBOUND_CONFIG.appId,
    appVersion: OUTBOUND_CONFIG.appVersion,
    connectionId: OUTBOUND_CONFIG.connectionId,
    agentPhoneNumber: OUTBOUND_CONFIG.agentPhoneNumber,
    userPhoneNumber: PHONE_2,
    agentVariables: expectedVariables2,
  });
  assert.deepEqual(Object.keys(outboundCalls[0].input.agentVariables).sort(), [
    'call_type',
    'callback_time_text',
    'caller_name',
    'previous_summary',
    'ticket_reason',
  ]);

  const recordCalls = calls.filter((call) => call.method === 'recordCallbackDispatch');
  assert.deepEqual(recordCalls.map((call) => call.args), [
    [FOLLOWUP_ID_1, 'synthetic-attempt-0001', true, null, null],
    [FOLLOWUP_ID_2, 'synthetic-attempt-0002', true, null, null],
  ]);
  // Successful dispatch only records ok=true; the row stays dialing awaiting
  // staff-triggered record_callback_result (no automatic result ingestion or
  // retry/missed transition is initiated here).
  assert.equal(recordCalls.every((call) => call.args[2] === true), true);
  assert.equal(calls.filter((call) => call.method === 'recordCallbackResult').length, 0);
});

test('14. dispatch-record failure after outbound success counts dialed and record_failed separately without fabricating success', async () => {
  let recordIndex = 0;
  const { store, calls } = makeStore({
    claimDueCallbacks: async () => ({
      ok: true,
      data: {
        claimed: [CLAIMED_ROW_1, CLAIMED_ROW_2],
        skipped: { dnc: 0, phone: 0, open_call: 0 },
      },
    }),
    recordCallbackDispatch: async () => {
      recordIndex += 1;
      if (recordIndex === 1) {
        throw new Error('record boom ' + PHONE_1 + ' ' + SECRET);
      }
      return { ok: true, data: { ok: true, changed: true } };
    },
  });
  const { outbound, calls: outboundCalls } = makeOutbound();
  const handler = handlerFor({ store, outbound });
  const response = await handler(makeRequest());
  const { text, body } = await readJson(response);

  assert.equal(response.status, 200);
  assert.equal(body.claimed, 2);
  assert.equal(body.dialed, 2);
  assert.equal(body.failed, 0);
  assert.equal(body.record_failed, 1);
  assert.equal(outboundCalls.length, 2);
  assert.equal(calls.filter((call) => call.method === 'recordCallbackDispatch').length, 2);
  assertCountsOnly(text);
});

test('15. provider failure computes planAutoRetry retry due and records ok false provider_error then continues', async () => {
  const window = callbackWindowFromSettings(OPEN_SETTINGS);
  const expectedRetry = new Date(
    planAutoRetry({
      nowMs: NOW_MS,
      gapMinutes: OPEN_SETTINGS.callback_gap_minutes,
      window,
    }).dueAtMs,
  ).toISOString();
  assert.equal(expectedRetry, '2026-12-21T04:15:00.000Z');

  const { store, calls } = makeStore({
    claimDueCallbacks: async () => ({
      ok: true,
      data: {
        claimed: [CLAIMED_ROW_1, CLAIMED_ROW_2],
        skipped: { dnc: 0, phone: 0, open_call: 0 },
      },
    }),
  });
  let placeIndex = 0;
  const { outbound, calls: outboundCalls } = makeOutbound({
    placeCallback: async () => {
      placeIndex += 1;
      if (placeIndex === 1) {
        return { ok: false, error: 'provider_error' };
      }
      return { ok: true, attempt_id: 'synthetic-attempt-0002' };
    },
  });
  const handler = handlerFor({ store, outbound });
  const response = await handler(makeRequest());
  const { text, body } = await readJson(response);

  assert.equal(response.status, 200);
  assert.deepEqual(body, {
    ok: true,
    gate_open: true,
    provider_configured: true,
    prepared: 0,
    needs_time: 0,
    claimed: 2,
    dialed: 1,
    failed: 1,
    record_failed: 0,
    skipped: { dnc: 0, phone: 0, open_call: 0 },
  });
  assert.equal(outboundCalls.length, 2);
  const recordCalls = calls.filter((call) => call.method === 'recordCallbackDispatch');
  assert.deepEqual(recordCalls.map((call) => call.args), [
    [FOLLOWUP_ID_1, null, false, 'provider_error', expectedRetry],
    [FOLLOWUP_ID_2, 'synthetic-attempt-0002', true, null, null],
  ]);
  assertCountsOnly(text);
});

test('16. provider throw records provider_error with retry due; record failure increments record_failed without throwing', async () => {
  const window = callbackWindowFromSettings(OPEN_SETTINGS);
  const expectedRetry = new Date(
    planAutoRetry({
      nowMs: NOW_MS,
      gapMinutes: 15,
      window,
    }).dueAtMs,
  ).toISOString();
  const { store, calls } = makeStore({
    claimDueCallbacks: async () => ({
      ok: true,
      data: { claimed: [CLAIMED_ROW_1], skipped: {} },
    }),
    recordCallbackDispatch: async () => ({ ok: false, error: 'store_error' }),
  });
  const { outbound, calls: outboundCalls } = makeOutbound({ throws: true });
  const handler = handlerFor({ store, outbound });
  const response = await handler(makeRequest());
  const { text, body } = await readJson(response);
  assert.equal(response.status, 200);
  assert.equal(outboundCalls.length, 1);
  assert.equal(body.failed, 1);
  assert.equal(body.record_failed, 1);
  assert.equal(body.dialed, 0);
  const recordCall = calls.find((call) => call.method === 'recordCallbackDispatch');
  assert.deepEqual(recordCall.args, [
    FOLLOWUP_ID_1,
    null,
    false,
    'provider_error',
    expectedRetry,
  ]);
  assertCountsOnly(text);
});

test('17. claim failure returns 500 claim_failed; settings/list read failures return fixed safe codes', async () => {
  for (const override of [
    { ok: false, error: 'rpc_error raw ' + SECRET },
    async () => {
      throw new Error('claim boom ' + PHONE_1 + ' ' + SECRET);
    },
  ]) {
    const { store } = makeStore({ claimDueCallbacks: override });
    const { outbound } = makeOutbound();
    const handler = handlerFor({ store, outbound });
    const response = await handler(makeRequest());
    const { text, body } = await readJson(response);
    assert.equal(response.status, 500);
    assert.deepEqual(body, { ok: false, error: 'claim_failed' });
    assert.ok(!text.includes(SECRET));
    assert.ok(!text.includes(PHONE_1));
    assert.ok(!text.includes('rpc_error'));
  }

  const settingsCases = [
    { ok: false, error: 'store_error raw ' + SECRET },
    null,
    async () => {
      throw new Error('settings boom ' + PHONE_1 + ' ' + SECRET);
    },
  ];
  for (const override of settingsCases) {
    const { store } = makeStore({ getDispatchSettings: override });
    const { outbound, calls: outboundCalls } = makeOutbound();
    const handler = handlerFor({ store, outbound });
    const response = await handler(makeRequest());
    const { text, body } = await readJson(response);
    assert.equal(response.status, 500);
    assert.deepEqual(body, { ok: false, error: 'settings_failed' });
    assert.equal(outboundCalls.length, 0);
    assert.ok(!text.includes(SECRET));
    assert.ok(!text.includes(PHONE_1));
    assert.ok(!text.includes('boom'));
  }

  const listCases = [
    { ok: false, error: 'rpc_error' },
    async () => {
      throw new Error('list boom ' + SECRET);
    },
  ];
  for (const override of listCases) {
    const { store } = makeStore({ listUnpreparedAutoCallbacks: override });
    const { outbound, calls: outboundCalls } = makeOutbound();
    const handler = handlerFor({ store, outbound });
    const response = await handler(makeRequest());
    const { text, body } = await readJson(response);
    assert.equal(response.status, 500);
    assert.deepEqual(body, { ok: false, error: 'list_failed' });
    assert.equal(outboundCalls.length, 0);
    assert.ok(!text.includes(SECRET));
    assert.ok(!text.includes('boom'));
  }
});

test('18. invalid clock returns fixed 500 clock_failed before list/commit/claim with zero commits', async () => {
  const clockCases = [
    ['throws', () => {
      throw new Error('clock boom ' + SECRET);
    }],
    ['NaN', () => NaN],
    ['Infinity', () => Infinity],
  ];
  for (const [label, now] of clockCases) {
    const { store, calls } = makeStore({
      listUnpreparedAutoCallbacks: async () => ({ ok: true, rows: [ROW_DATETIME, ROW_TEXT] }),
      claimDueCallbacks: async () => ({
        ok: true,
        data: { claimed: [CLAIMED_ROW_1], skipped: {} },
      }),
    });
    const { outbound, calls: outboundCalls } = makeOutbound();
    const handler = handlerFor({ store, outbound, now });
    const response = await handler(makeRequest());
    const { text, body } = await readJson(response);
    assert.equal(response.status, 500, label);
    assert.deepEqual(body, { ok: false, error: 'clock_failed' }, label);
    assert.ok(!text.includes(SECRET), label + ' secret leak');
    assert.ok(!text.includes('boom'), label + ' raw error leak');
    assert.deepEqual(
      calls.map((call) => call.method),
      ['getDispatchSettings'],
      label + ' validates clock before list/commit/claim',
    );
    assert.equal(calls.filter((call) => call.method === 'commitCallbackPlan').length, 0, label);
    assert.equal(outboundCalls.length, 0, label);
  }
});

// ---------------------------------------------------------------------------
// Store adapter fake client
// ---------------------------------------------------------------------------

function makeFakeDispatchClient(options = {}) {
  const calls = [];
  const rows = options.rows ?? {};
  const errors = options.errors ?? {};
  const rpcResponses = options.rpcResponses ?? {};
  const client = {
    async rpc(name, params) {
      calls.push({ op: 'rpc', name, params });
      const entry = rpcResponses[name];
      if (typeof entry === 'function') return entry(name, params);
      if (entry instanceof Error) throw entry;
      if (entry !== undefined) return entry;
      return { data: { ok: true, changed: true }, error: null };
    },
    from(table) {
      calls.push({ op: 'from', table });
      const chain = {
        select(columns, selectOptions) {
          calls.push({ op: 'select', table, columns, selectOptions });
          return chain;
        },
        eq(column, value) {
          calls.push({ op: 'eq', table, column, value });
          return chain;
        },
        order(column, orderOptions) {
          calls.push({ op: 'order', table, column, orderOptions });
          return chain;
        },
        limit(count) {
          calls.push({ op: 'limit', table, count });
          return chain;
        },
        async maybeSingle() {
          calls.push({ op: 'maybeSingle', table });
          if (errors[table]) throw errors[table] instanceof Error ? errors[table] : new Error('table error');
          return { data: rows[table] ?? null, error: errors[table] ?? null };
        },
        insert() {
          calls.push({ op: 'write', table, kind: 'insert' });
          throw new Error('direct write forbidden');
        },
        update() {
          calls.push({ op: 'write', table, kind: 'update' });
          throw new Error('direct write forbidden');
        },
        delete() {
          calls.push({ op: 'write', table, kind: 'delete' });
          throw new Error('direct write forbidden');
        },
        upsert() {
          calls.push({ op: 'write', table, kind: 'upsert' });
          throw new Error('direct write forbidden');
        },
      };
      return chain;
    },
  };
  return { client, calls };
}

test('19. dispatch store reads allowlisted settings columns and delegates outbound config', async () => {
  const settingsRow = {
    ...OPEN_SETTINGS,
    secret_extra_column: 'must-not-leak',
  };
  const outboundSettings = {
    sarvam_org_id: 'synthetic-org',
    sarvam_workspace_id: 'synthetic-workspace',
    connection_id: 'synthetic-connection',
    outbound_agent_number: AGENT_PHONE,
    deployment_app_version: 4,
  };
  const agentRow = { sarvam_app_id: 'synthetic-app', app_version: 7 };
  const { client, calls } = makeFakeDispatchClient({
    rows: { settings: settingsRow, agents: agentRow },
  });
  const store = createSupabaseCallbackDispatchStore(client);

  const settingsResult = await store.getDispatchSettings();
  assert.equal(settingsResult.ok, true);
  assert.deepEqual(settingsResult.settings, OPEN_SETTINGS);
  assert.equal(Object.prototype.hasOwnProperty.call(settingsResult.settings, 'secret_extra_column'), false);

  const settingsSelect = calls.find((call) => call.op === 'select' && call.table === 'settings');
  assert.ok(settingsSelect);
  assert.equal(
    settingsSelect.columns,
    'callback_auto_enabled,callback_start,callback_end,callback_days,callback_max_attempts,callback_gap_minutes,callback_max_days_ahead,max_parallel_instant',
  );
  const settingsEq = calls.find(
    (call) => call.op === 'eq' && call.table === 'settings' && call.column === 'id',
  );
  assert.ok(settingsEq);
  assert.equal(settingsEq.value, 1);

  // Outbound config delegation uses its own allowlisted settings select + agents query.
  const outboundClient = makeFakeDispatchClient({
    rows: { settings: outboundSettings, agents: agentRow },
  });
  const outboundStore = createSupabaseCallbackDispatchStore(outboundClient.client);
  const configResult = await outboundStore.getOutboundConfig();
  assert.equal(configResult.ok, true);
  assert.equal(configResult.configured, true);
  assert.equal(configResult.config.orgId, 'synthetic-org');
  assert.equal(configResult.config.workspaceId, 'synthetic-workspace');
  assert.equal(configResult.config.appId, 'synthetic-app');
  assert.equal(configResult.config.appVersion, 7);
  assert.equal(configResult.config.connectionId, 'synthetic-connection');
  assert.equal(configResult.config.agentPhoneNumber, AGENT_PHONE);
  const agentsSelect = outboundClient.calls.find(
    (call) => call.op === 'select' && call.table === 'agents',
  );
  assert.ok(agentsSelect);
  assert.equal(agentsSelect.columns, 'sarvam_app_id, app_version');
  const agentsOrder = outboundClient.calls.find((call) => call.op === 'order' && call.table === 'agents');
  assert.deepEqual(agentsOrder.orderOptions, { ascending: false, nullsFirst: false });
  assert.equal(outboundClient.calls.find((call) => call.op === 'limit' && call.table === 'agents').count, 1);

  const missingAgentClient = makeFakeDispatchClient({
    rows: { settings: outboundSettings, agents: null },
  });
  const missingAgentStore = createSupabaseCallbackDispatchStore(missingAgentClient.client);
  const missingResult = await missingAgentStore.getOutboundConfig();
  assert.equal(missingResult.ok, true);
  assert.equal(missingResult.configured, false);
  assert.ok(missingResult.missing.includes('appId'));
});

test('20. dispatch store maps settings read errors and throws to store_error without leaking raw text', async () => {
  const { client } = makeFakeDispatchClient({
    errors: { settings: { message: 'raw db error ' + SECRET } },
  });
  const store = createSupabaseCallbackDispatchStore(client);
  assert.deepEqual(await store.getDispatchSettings(), { ok: false, error: 'store_error' });

  const nullRow = makeFakeDispatchClient({ rows: { settings: null } });
  assert.deepEqual(
    await createSupabaseCallbackDispatchStore(nullRow.client).getDispatchSettings(),
    { ok: false, error: 'store_error' },
  );

  const throwingClient = {
    from() {
      throw new Error('boom ' + SECRET);
    },
    async rpc() {
      return { data: { ok: true }, error: null };
    },
  };
  assert.deepEqual(
    await createSupabaseCallbackDispatchStore(throwingClient).getDispatchSettings(),
    { ok: false, error: 'store_error' },
  );
});

test('21. dispatch store listUnprepared calls exact RPC once, allowlists rows, and maps errors safely', async () => {
  const { client, calls } = makeFakeDispatchClient({
    rpcResponses: {
      list_unprepared_auto_callbacks: {
        data: {
          ok: true,
          rows: [
            {
              id: FOLLOWUP_ID_1,
              requested_text: 'Synthetic request',
              requested_due_at: '2026-12-21T05:00:00.000Z',
              due_at: '2026-12-21T05:00:00.000Z',
              source_started_at: '2026-12-21T03:50:00.000Z',
              phone_e164: PHONE_1,
              extra: 'drop me',
            },
            'malformed',
            { id: FOLLOWUP_ID_2 },
          ],
        },
        error: null,
      },
    },
  });
  const store = createSupabaseCallbackDispatchStore(client);
  const listed = await store.listUnpreparedAutoCallbacks(50);
  assert.deepEqual(listed, {
    ok: true,
    rows: [
      {
        id: FOLLOWUP_ID_1,
        requested_text: 'Synthetic request',
        requested_due_at: '2026-12-21T05:00:00.000Z',
        due_at: '2026-12-21T05:00:00.000Z',
        source_started_at: '2026-12-21T03:50:00.000Z',
      },
      {
        id: FOLLOWUP_ID_2,
        requested_text: null,
        requested_due_at: null,
        due_at: null,
        source_started_at: null,
      },
    ],
  });
  const rpcCalls = calls.filter((call) => call.op === 'rpc');
  assert.equal(rpcCalls.length, 1);
  assert.equal(rpcCalls[0].name, 'list_unprepared_auto_callbacks');
  assert.deepEqual(rpcCalls[0].params, { p_limit: 50 });
  assert.equal(calls.some((call) => call.op === 'write'), false);

  const errorCases = [
    [
      { data: null, error: { message: 'invalid_payload raw ' + PHONE_1 } },
      { ok: false, error: 'invalid_payload' },
    ],
    [
      { data: null, error: { message: 'unexpected raw db failure' } },
      { ok: false, error: 'rpc_error' },
    ],
    [{ data: { ok: false, error: 'followup_not_found' }, error: null }, { ok: false, error: 'followup_not_found' }],
    [{ data: null, error: null }, { ok: false, error: 'invalid_rpc_response' }],
    [{ data: [], error: null }, { ok: false, error: 'invalid_rpc_response' }],
    [new Error('transport boom ' + SECRET), { ok: false, error: 'store_error' }],
  ];
  for (const [response, expected] of errorCases) {
    const fake = makeFakeDispatchClient({
      rpcResponses: { list_unprepared_auto_callbacks: response },
    });
    const result = await createSupabaseCallbackDispatchStore(fake.client).listUnpreparedAutoCallbacks(50);
    assert.deepEqual(result, expected);
  }

  const emptyRows = makeFakeDispatchClient({
    rpcResponses: { list_unprepared_auto_callbacks: { data: { ok: true }, error: null } },
  });
  const empty = await createSupabaseCallbackDispatchStore(emptyRows.client).listUnpreparedAutoCallbacks(50);
  assert.deepEqual(empty, { ok: true, rows: [] });
});

test('22. dispatch store commit/claim/record call exact RPC names and params once and map errors', async () => {
  const { client, calls } = makeFakeDispatchClient({
    rpcResponses: {
      commit_callback_plan: { data: { ok: true, changed: true }, error: null },
      claim_due_callbacks: {
        data: {
          ok: true,
          gate_open: true,
          claimed: [CLAIMED_ROW_1],
          skipped_dnc: 1,
          skipped_phone: 2,
          skipped_open_call: 0,
          extra: 'ignore',
        },
        error: null,
      },
      record_callback_dispatch: { data: { ok: true, changed: true, status: 'dialing' }, error: null },
    },
  });
  const store = createSupabaseCallbackDispatchStore(client);

  const plan = {
    due_at: '2026-12-21T05:00:00.000Z',
    requested_due_at: '2026-12-21T05:00:00.000Z',
    adjusted: false,
    needs_time: false,
  };
  const commitResult = await store.commitCallbackPlan(FOLLOWUP_ID_1, plan);
  assert.equal(commitResult.ok, true);
  const commitCall = calls.find((call) => call.op === 'rpc' && call.name === 'commit_callback_plan');
  assert.deepEqual(commitCall.params, {
    p_followup_id: FOLLOWUP_ID_1,
    p_due_at: '2026-12-21T05:00:00.000Z',
    p_requested_due_at: '2026-12-21T05:00:00.000Z',
    p_adjusted: false,
    p_needs_time: false,
  });
  assert.equal(calls.filter((call) => call.op === 'rpc' && call.name === 'commit_callback_plan').length, 1);

  const claimResult = await store.claimDueCallbacks(NOW_ISO, 4);
  assert.equal(claimResult.ok, true);
  assert.deepEqual(claimResult.data.claimed, [CLAIMED_ROW_1]);
  assert.deepEqual(claimResult.data.skipped, { dnc: 1, phone: 2, open_call: 0 });
  const claimCall = calls.find((call) => call.op === 'rpc' && call.name === 'claim_due_callbacks');
  assert.deepEqual(claimCall.params, { p_now: NOW_ISO, p_limit: 4 });
  assert.equal(calls.filter((call) => call.op === 'rpc' && call.name === 'claim_due_callbacks').length, 1);

  const successRecord = await store.recordCallbackDispatch(
    FOLLOWUP_ID_1,
    'synthetic-attempt-0001',
    true,
    null,
    null,
  );
  assert.equal(successRecord.ok, true);
  const failureRecord = await store.recordCallbackDispatch(
    FOLLOWUP_ID_1,
    null,
    false,
    'provider_error',
    '2026-12-21T04:15:00.000Z',
  );
  assert.equal(failureRecord.ok, true);
  const recordCalls = calls.filter((call) => call.op === 'rpc' && call.name === 'record_callback_dispatch');
  assert.equal(recordCalls.length, 2);
  assert.deepEqual(recordCalls[0].params, {
    p_followup_id: FOLLOWUP_ID_1,
    p_attempt_id: 'synthetic-attempt-0001',
    p_ok: true,
    p_error_code: null,
    p_retry_due_at: null,
  });
  assert.deepEqual(recordCalls[1].params, {
    p_followup_id: FOLLOWUP_ID_1,
    p_attempt_id: null,
    p_ok: false,
    p_error_code: 'provider_error',
    p_retry_due_at: '2026-12-21T04:15:00.000Z',
  });

  // Claim response validation: non-array claimed -> [] and non-object skipped -> {}.
  const malformedClaim = makeFakeDispatchClient({
    rpcResponses: {
      claim_due_callbacks: {
        data: { ok: true, claimed: 'nope', skipped: 'nope' },
        error: null,
      },
    },
  });
  const malformedResult = await createSupabaseCallbackDispatchStore(
    malformedClaim.client,
  ).claimDueCallbacks(NOW_ISO, 4);
  assert.deepEqual(malformedResult, { ok: true, data: { claimed: [], skipped: { dnc: 0, phone: 0, open_call: 0 } } });

  const errorCases = [
    { response: { data: null, error: { message: 'forbidden_actor raw text' } }, expected: 'forbidden_actor' },
    { response: { data: { ok: false, error: 'followup_not_found' }, error: null }, expected: 'followup_not_found' },
    { response: { data: { ok: false, error: 'invalid_followup_state' }, error: null }, expected: 'invalid_followup_state' },
    { response: { data: { ok: false, error: 'raw database exploded' }, error: null }, expected: 'rpc_error' },
    { response: { data: { ok: false }, error: null }, expected: 'invalid_rpc_response' },
    { response: { data: 'string', error: null }, expected: 'invalid_rpc_response' },
    { response: new Error('boom raw text'), expected: 'store_error' },
  ];
  for (const c of errorCases) {
    const fake = makeFakeDispatchClient({
      rpcResponses: {
        commit_callback_plan: c.response,
        claim_due_callbacks: c.response,
        record_callback_dispatch: c.response,
      },
    });
    const fakeStore = createSupabaseCallbackDispatchStore(fake.client);
    assert.deepEqual(await fakeStore.commitCallbackPlan(FOLLOWUP_ID_1, plan), {
      ok: false,
      error: c.expected,
    });
    assert.deepEqual(await fakeStore.claimDueCallbacks(NOW_ISO, 4), {
      ok: false,
      error: c.expected,
    });
    assert.deepEqual(
      await fakeStore.recordCallbackDispatch(FOLLOWUP_ID_1, null, false, 'provider_error', null),
      { ok: false, error: c.expected },
    );
  }
});

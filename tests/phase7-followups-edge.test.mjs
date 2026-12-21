// Zero-dependency unit tests for the Phase 7 follow-up HTTP handlers and
// injected-client Supabase store adapter (FOLLOW-04, FOLLOW-05, FOLLOW-07,
// FOLLOW-08, UI-06, T-7-13..T-7-16).
// Run with: node --test tests/phase7-followups-edge.test.mjs
//
// Fake auth/store/outbound adapters, fixed clock and Request/Response only;
// no network, database, credentials or env-file reads. Synthetic phones only.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createFollowupsCreateHandler,
  createFollowupsUpdateHandler,
  createFollowupsCallHandler,
} from '../supabase/functions/_shared/followups-handlers.ts';
import { createSupabaseFollowupsStore } from '../supabase/functions/_shared/followups-store-supabase.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const TOKEN = 'tok-synthetic-7-04';
const USER_ID = '00000000-0000-4000-8000-000000000704';
const CONTACT_ID = '00000000-0000-4000-8000-000000000711';
const TICKET_ID = '00000000-0000-4000-8000-000000000712';
const FOLLOWUP_ID = '00000000-0000-4000-8000-000000000713';
const CALL_ID = '00000000-0000-4000-8000-000000000714';
const ASSIGNEE_ID = '00000000-0000-4000-8000-000000000715';
const OTHER_ID = '00000000-0000-4000-8000-000000000716';
const PHONE = '+919000000704';
const CALLER_NAME = 'Synthetic Caller';
const REQUESTED_TEXT = 'Please call tomorrow at 10:00';
const NOTE_TEXT = 'Synthetic private note';
const RAW_DB_TEXT = 'raw-db-detail-Synthetic-Secret';

const NOW_MS = Date.parse('2026-12-21T04:00:00.000Z'); // Monday 09:30 IST
const RETRY_DUE_ISO = '2026-12-21T04:15:00.000Z'; // +15 min, inside window

const DEFAULT_SETTINGS = {
  callback_auto_enabled: false,
  callback_start: '09:00',
  callback_end: '20:00',
  callback_days: [1, 2, 3, 4, 5, 6],
  callback_max_attempts: 3,
  callback_gap_minutes: 15,
  callback_max_days_ahead: 7,
};

const DEFAULT_OUTBOUND_CONFIG = {
  orgId: 'org-synthetic',
  workspaceId: 'ws-synthetic',
  appId: 'app-synthetic',
  appVersion: 3,
  connectionId: 'conn-synthetic',
  agentPhoneNumber: '+919000000705',
};

const FOLLOWUP_STORE_METHODS = [
  'createFollowup',
  'updateFollowup',
  'claimCallNow',
  'recordCallbackDispatch',
  'recordCallbackResult',
  'getCallbackSettings',
  'getOutboundConfig',
];

function makeAuth(options = {}) {
  const calls = [];
  const profile =
    options.profile !== undefined
      ? options.profile
      : { id: USER_ID, role: 'admin', active: true, full_name: 'Synthetic Admin' };
  return {
    calls,
    async verifyAccessToken(token) {
      calls.push({ op: 'verifyAccessToken', token });
      if (options.verifyThrows) throw new Error(`verify boom ${TOKEN} ${PHONE}`);
      if (options.verifyNull) return null;
      if (options.verifyResult !== undefined) return options.verifyResult;
      const id = profile && typeof profile.id === 'string' ? profile.id : USER_ID;
      return { id };
    },
    async loadProfile(userId) {
      calls.push({ op: 'loadProfile', userId });
      if (options.profileThrows) throw new Error(`profile boom ${TOKEN} ${RAW_DB_TEXT}`);
      if (options.profileRaw !== undefined) return options.profileRaw;
      return profile;
    },
  };
}

function makeFollowupsStore(handlers = {}) {
  const calls = [];
  const defaults = {
    createFollowup: () => ({
      ok: true,
      data: {
        ok: true,
        created: true,
        followup: {
          id: FOLLOWUP_ID,
          contact_id: CONTACT_ID,
          ticket_id: TICKET_ID,
          kind: 'callback',
          status: 'scheduled',
          mode: 'manual',
          phone_e164: PHONE,
          requested_text: REQUESTED_TEXT,
          due_at: '2026-12-22T04:30:00.000Z',
          requested_due_at: '2026-12-22T04:30:00.000Z',
          adjusted: false,
          needs_review: false,
          attempts: 0,
          assigned_to: ASSIGNEE_ID,
          note: NOTE_TEXT,
          created_at: '2026-12-21T04:00:00.000Z',
          updated_at: '2026-12-21T04:00:00.000Z',
          last_attempt_id: 'attempt-secret-id',
        },
        superseded_ids: [OTHER_ID],
        superseded_count: 1,
      },
    }),
    updateFollowup: () => ({
      ok: true,
      data: {
        ok: true,
        changed: true,
        action: 'snooze',
        followup: {
          id: FOLLOWUP_ID,
          contact_id: CONTACT_ID,
          ticket_id: TICKET_ID,
          kind: 'callback',
          status: 'scheduled',
          mode: 'manual',
          phone_e164: PHONE,
          requested_text: REQUESTED_TEXT,
          due_at: '2026-12-21T04:30:00.000Z',
          requested_due_at: '2026-12-21T04:30:00.000Z',
          adjusted: false,
          needs_review: false,
          attempts: 0,
          assigned_to: ASSIGNEE_ID,
          note: NOTE_TEXT,
          created_at: '2026-12-21T04:00:00.000Z',
          updated_at: '2026-12-21T04:05:00.000Z',
          last_attempt_id: 'attempt-secret-id',
        },
      },
    }),
    claimCallNow: () => ({
      ok: true,
      data: {
        ok: true,
        changed: true,
        followup_id: FOLLOWUP_ID,
        contact_id: CONTACT_ID,
        ticket_id: TICKET_ID,
        phone_e164: PHONE,
        requested_text: REQUESTED_TEXT,
        requested_due_at: null,
        caller_name: CALLER_NAME,
        previous_summary: 'Previous synthetic summary',
        ticket_summary: 'Ticket synthetic summary',
        source_call_summary: 'Source call synthetic summary',
        attempt_number: 1,
        max_attempts: 3,
        mode: 'manual',
      },
    }),
    recordCallbackDispatch: () => ({
      ok: true,
      data: {
        ok: true,
        changed: true,
        status: 'dialing',
        notified: false,
        next_due_at: null,
      },
    }),
    recordCallbackResult: () => ({
      ok: true,
      data: {
        ok: true,
        changed: true,
        status: 'done',
        ticket_updated: true,
        ticket_id: TICKET_ID,
        result_outcome: 'info_given',
        notified: false,
        next_due_at: null,
        phone_e164: PHONE,
        caller_name: CALLER_NAME,
        note: NOTE_TEXT,
      },
    }),
    getCallbackSettings: () => ({ ok: true, settings: { ...DEFAULT_SETTINGS } }),
    getOutboundConfig: () => ({
      ok: true,
      configured: true,
      config: { ...DEFAULT_OUTBOUND_CONFIG },
    }),
  };

  const store = {};
  for (const method of FOLLOWUP_STORE_METHODS) {
    store[method] = async (...args) => {
      calls.push({ method, args });
      const override = handlers[method];
      if (typeof override === 'function') {
        const value = override(...args);
        if (value instanceof Error) throw value;
        return value;
      }
      if (override instanceof Error) throw override;
      if (override !== undefined) return override;
      return defaults[method](...args);
    };
  }
  return { store, calls };
}

function makeOutbound(options = {}) {
  const calls = [];
  const outbound = {
    available: options.available !== undefined ? options.available : true,
    async placeCallback(input) {
      calls.push({ method: 'placeCallback', args: [input] });
      if (options.placeThrows) throw new Error(`provider boom ${PHONE} ${RAW_DB_TEXT}`);
      if (options.placeResult !== undefined) return options.placeResult;
      return { ok: true, attempt_id: options.attemptId ?? 'attempt-syn-1' };
    },
  };
  return { outbound, calls };
}

function makeRequest({ body, method = 'POST', headers } = {}) {
  const finalHeaders =
    headers !== undefined
      ? headers
      : {
          authorization: `Bearer ${TOKEN}`,
          'content-type': 'application/json',
        };
  const init = { method, headers: finalHeaders };
  if (method !== 'GET' && method !== 'HEAD' && body !== undefined) {
    init.body = typeof body === 'string' ? body : JSON.stringify(body);
  }
  return new Request('https://example.test/functions/v1/followups-test', init);
}

async function readJson(response) {
  const text = await response.text();
  return { text, body: JSON.parse(text) };
}

function validCreateBody(overrides = {}) {
  return {
    kind: 'callback',
    contact_id: CONTACT_ID,
    ticket_id: TICKET_ID,
    phone_e164: PHONE,
    requested_text: REQUESTED_TEXT,
    due_at: '2026-12-22T04:30:00.000Z',
    assigned_to: ASSIGNEE_ID,
    note: 'Synthetic follow-up note',
    ...overrides,
  };
}

function validUpdateBody(overrides = {}) {
  return {
    followup_id: FOLLOWUP_ID,
    action: 'snooze',
    patch: { minutes: 30 },
    ...overrides,
  };
}

function validCallBody(overrides = {}) {
  return {
    followup_id: FOLLOWUP_ID,
    action: 'call_now',
    ...overrides,
  };
}

function validResultBody(overrides = {}) {
  return {
    followup_id: FOLLOWUP_ID,
    action: 'record_result',
    connected: true,
    call_id: CALL_ID,
    outcome: 'info_given',
    note: 'Spoke to synthetic caller',
    ...overrides,
  };
}

function createHandlers(options = {}) {
  const auth = makeAuth({ profile: options.profile, ...(options.auth || {}) });
  const { store, calls: storeCalls } = makeFollowupsStore(options.storeHandlers || {});
  const { outbound, calls: outboundCalls } = makeOutbound(options.outboundOptions || {});
  const now = options.now !== undefined ? options.now : () => NOW_MS;
  return {
    auth,
    store,
    storeCalls,
    outbound,
    outboundCalls,
    createHandler: createFollowupsCreateHandler({ auth, store }),
    updateHandler: createFollowupsUpdateHandler({ auth, store }),
    callHandler: createFollowupsCallHandler({ auth, store, outbound, now }),
  };
}

function storeMethods(...names) {
  return (storeCalls) => storeCalls.map((call) => call.method).filter((m) => names.includes(m));
}

function assertNoLeak(text, extra = []) {
  for (const secret of [PHONE, CALLER_NAME, REQUESTED_TEXT, NOTE_TEXT, TOKEN, RAW_DB_TEXT, ...extra]) {
    assert.ok(!text.includes(secret), `response must not leak ${secret}`);
  }
}

// ---------------------------------------------------------------------------
// Static source assertions
// ---------------------------------------------------------------------------

test('1. followups-handlers.ts stays pure and exports the store/outbound ports and three factories', () => {
  const rel = 'supabase/functions/_shared/followups-handlers.ts';
  assert.ok(existsSync(path.join(root, rel)), 'followups-handlers.ts must exist');
  const source = read(rel);

  for (const forbidden of [
    'node:',
    'process.env',
    'Deno.env',
    'fetch(',
    'console.',
    'enum ',
    'namespace ',
    '.from(',
    '.rpc(',
    'Deno.serve',
    'new Response(',
    'body.actor',
    'body.role',
    'actor_id',
    'dashboard-auth-supabase',
    'followups-store-supabase',
    'outbound-store-supabase',
    'callback-dispatch',
  ]) {
    assert.ok(!source.includes(forbidden), `handler source must not contain ${forbidden}`);
  }
  assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(source), 'no sk_ literal');
  assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(source), 'no whsec_ literal');
  assert.ok(!/Bearer\s+[A-Za-z0-9._-]{10,}/.test(source), 'no bearer literal');

  assert.ok(source.includes("from './dashboard-auth.ts'"), 'imports dashboard-auth helpers');
  for (const helper of [
    'DashboardAuthAdapter',
    'DashboardRole',
    'authenticateDashboardRequest',
    'jsonResponse',
    'methodNotAllowed',
    'preflightResponse',
    'readJsonBody',
  ]) {
    assert.ok(source.includes(helper), `imports/uses ${helper}`);
  }
  assert.ok(source.includes("from './followups-rules.ts'"), 'imports follow-ups rules');
  for (const helper of [
    'validateFollowupCreateInput',
    'validateFollowupUpdateInput',
    'validateFollowupsCallInput',
    'mapFollowupFailure',
  ]) {
    assert.ok(source.includes(helper), `uses ${helper}`);
  }
  assert.ok(source.includes("from './outbound-sarvam.ts'"), 'imports outbound helpers');
  assert.ok(source.includes('buildCallbackAgentVariables'), 'uses buildCallbackAgentVariables');
  assert.ok(source.includes("from './callback-scheduler.ts'"), 'imports callback scheduler');
  for (const helper of ['callbackWindowFromSettings', 'planAutoRetry']) {
    assert.ok(source.includes(helper), `uses ${helper}`);
  }

  assert.ok(source.includes('export interface FollowupsStore'), 'exports FollowupsStore');
  assert.ok(source.includes('export interface OutboundPort'), 'exports OutboundPort');
  for (const factory of [
    'createFollowupsCreateHandler',
    'createFollowupsUpdateHandler',
    'createFollowupsCallHandler',
  ]) {
    assert.ok(source.includes(`export function ${factory}(`), `exports ${factory}`);
    assert.ok(source.includes(`${factory}(`), `declares ${factory}`);
  }
  assert.equal(
    (source.match(/preflightResponse\(\['POST'\]\)/g) ?? []).length,
    3,
    'all three handlers use OPTIONS preflight',
  );
  assert.equal(
    (source.match(/FOLLOWUP_ROLES/g) ?? []).length >= 3,
    true,
    'all three handlers use the shared follow-up roles',
  );
  assert.ok(source.includes("['admin', 'manager', 'agent']"), 'follow-up roles are admin/manager/agent');
  assert.ok(
    source.includes("request.method === 'OPTIONS'") &&
      source.includes("request.method !== 'POST'"),
    'OPTIONS and non-POST checks exist',
  );
  const sourceWithoutHandlers = source;
  assert.equal(
    (sourceWithoutHandlers.match(/request\.method === 'OPTIONS'/g) ?? []).length,
    3,
    'three OPTIONS checks',
  );
  assert.ok(
    source.indexOf("request.method === 'OPTIONS'") <
      source.indexOf("request.method !== 'POST'"),
    'OPTIONS preflight is checked before the non-POST 405',
  );
  assert.ok(source.includes('profile.id'), 'actor is derived from the verified profile id');
  assert.ok(source.includes("action: 'call_now'"), 'call_now response includes action');
  assert.ok(source.includes("error: 'provider_not_configured'"), 'honest provider_not_configured');
  assert.ok(source.includes("error: 'provider_error'"), 'honest provider_error');
  assert.ok(source.includes("error: 'invalid_response'"), 'invalid_response error');
  assert.ok(source.includes("error: 'internal_error'"), 'internal_error error');
});

test('2. followups-store-supabase.ts stays a pure injected-client adapter over the five RPCs and settings reads', () => {
  const rel = 'supabase/functions/_shared/followups-store-supabase.ts';
  assert.ok(existsSync(path.join(root, rel)), 'followups-store-supabase.ts must exist');
  const source = read(rel);

  for (const forbidden of [
    'node:',
    'process.env',
    'Deno.env',
    'fetch(',
    'console.',
    'enum ',
    'namespace ',
    'Deno.serve',
    'new Response(',
    '.insert(',
    '.update(',
    '.delete(',
    '.upsert(',
    'Bearer ',
  ]) {
    assert.ok(!source.includes(forbidden), `store source must not contain ${forbidden}`);
  }
  assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(source), 'no sk_ literal');
  assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(source), 'no whsec_ literal');

  assert.ok(source.includes('export function createSupabaseFollowupsStore('), 'exports store factory');
  assert.ok(source.includes("from './outbound-store-supabase.ts'"), 'imports outbound config store');
  assert.ok(source.includes('createSupabaseOutboundConfigStore'), 'delegates outbound config');
  for (const rpc of [
    'create_followup',
    'update_followup',
    'claim_followup_call_now',
    'record_callback_dispatch',
    'record_callback_result',
  ]) {
    assert.ok(source.includes(`'${rpc}'`), `wraps ${rpc}`);
  }
  for (const param of [
    'p_actor',
    'p_followup',
    'p_followup_id',
    'p_action',
    'p_patch',
    'p_attempt_id',
    'p_ok',
    'p_error_code',
    'p_retry_due_at',
    'p_connected',
    'p_call_id',
    'p_outcome',
    'p_note',
  ]) {
    assert.ok(source.includes(param), `uses RPC param ${param}`);
  }
  assert.ok(
    source.includes(
      "callback_auto_enabled,callback_start,callback_end,callback_days,callback_max_attempts,callback_gap_minutes,callback_max_days_ahead",
    ),
    'selects only allowlisted callback settings columns',
  );
  assert.ok(source.includes('.maybeSingle()'), 'uses maybeSingle for settings read');
  for (const code of [
    'forbidden_actor',
    'followup_not_found',
    'contact_not_found',
    'ticket_not_found',
    'call_not_found',
    'assignee_not_found',
    'invalid_payload',
    'invalid_action',
    'invalid_followup_state',
    'followup_dialing',
    'contact_not_callable',
    'contact_do_not_call',
    'phone_required',
    'call_not_transferred',
    'provider_not_configured',
    'store_error',
    'rpc_error',
    'invalid_rpc_response',
  ]) {
    assert.ok(source.includes(`'${code}'`), `maps known error code ${code}`);
  }
});

// ---------------------------------------------------------------------------
// OPTIONS / method / auth / body pipeline
// ---------------------------------------------------------------------------

const HANDLERS = [
  {
    name: 'followups-create',
    pick: (bundle) => bundle.createHandler,
    validBody: () => validCreateBody(),
    prefix: 'createFollowup',
  },
  {
    name: 'followups-update',
    pick: (bundle) => bundle.updateHandler,
    validBody: () => validUpdateBody(),
    prefix: 'updateFollowup',
  },
  {
    name: 'followups-call',
    pick: (bundle) => bundle.callHandler,
    validBody: () => validResultBody(),
    prefix: 'recordCallbackResult',
  },
];

test('3. OPTIONS preflight returns 204 exact CORS headers with zero auth/store/outbound calls for all three handlers', async () => {
  for (const def of HANDLERS) {
    const bundle = createHandlers();
    const handler = def.pick(bundle);
    const preflight = await handler(makeRequest({ method: 'OPTIONS', headers: {} }));
    assert.equal(preflight.status, 204, def.name);
    assert.equal(preflight.headers.get('access-control-allow-origin'), '*', def.name);
    assert.equal(preflight.headers.get('access-control-allow-methods'), 'POST, OPTIONS', def.name);
    assert.equal(
      preflight.headers.get('access-control-allow-headers'),
      'authorization, apikey, content-type',
      def.name,
    );
    assert.equal(await preflight.text(), '', def.name);
    assert.equal(bundle.auth.calls.length, 0, def.name);
    assert.equal(bundle.storeCalls.length, 0, def.name);
    assert.equal(bundle.outboundCalls.length, 0, def.name);

    const unauthorized = await handler(makeRequest({ method: 'POST', headers: {} }));
    assert.equal(unauthorized.status, 401, def.name);
    assert.equal(unauthorized.headers.get('access-control-allow-origin'), '*', def.name);
    assert.equal(unauthorized.headers.get('content-type'), 'application/json', def.name);
    const parsed = await readJson(unauthorized);
    assert.deepEqual(parsed.body, { ok: false, error: 'unauthorized' }, def.name);
  }
});

test('4. non-POST requests return 405 Allow POST before auth/body/store/outbound', async () => {
  for (const def of HANDLERS) {
    for (const method of ['GET', 'PUT', 'DELETE', 'PATCH']) {
      const bundle = createHandlers();
      const handler = def.pick(bundle);
      const response = await handler(
        makeRequest({
          method,
          body: method === 'GET' || method === 'DELETE' ? undefined : def.validBody(),
        }),
      );
      const { body } = await readJson(response);
      assert.equal(response.status, 405, `${def.name} ${method}`);
      assert.equal(response.headers.get('allow'), 'POST', `${def.name} ${method}`);
      assert.equal(response.headers.get('access-control-allow-origin'), '*', `${def.name} ${method}`);
      assert.deepEqual(body, { ok: false, error: 'method_not_allowed' }, `${def.name} ${method}`);
      assert.equal(bundle.auth.calls.length, 0, `${def.name} ${method}`);
      assert.equal(bundle.storeCalls.length, 0, `${def.name} ${method}`);
      assert.equal(bundle.outboundCalls.length, 0, `${def.name} ${method}`);
    }
  }
});

test('5. auth failures return 401/403 before body validation with zero store/outbound calls', async () => {
  for (const def of HANDLERS) {
    const cases = [
      {
        label: 'missing authorization header',
        authOptions: {},
        headers: { 'content-type': 'application/json' },
        body: '{not-json',
        expected: 401,
        expectedBody: { ok: false, error: 'unauthorized' },
      },
      {
        label: 'malformed authorization scheme',
        authOptions: {},
        headers: { authorization: 'Basic abc', 'content-type': 'application/json' },
        body: def.validBody(),
        expected: 401,
        expectedBody: { ok: false, error: 'unauthorized' },
      },
      {
        label: 'verifyAccessToken throws',
        authOptions: { verifyThrows: true },
        headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
        body: def.validBody(),
        expected: 401,
        expectedBody: { ok: false, error: 'unauthorized' },
      },
      {
        label: 'verifyAccessToken returns null',
        authOptions: { verifyNull: true },
        headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
        body: def.validBody(),
        expected: 401,
        expectedBody: { ok: false, error: 'unauthorized' },
      },
      {
        label: 'loadProfile throws',
        authOptions: { profileThrows: true },
        headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
        body: def.validBody(),
        expected: 403,
        expectedBody: { ok: false, error: 'forbidden' },
      },
      {
        label: 'inactive profile',
        authOptions: { profile: { id: USER_ID, role: 'admin', active: false } },
        headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
        body: def.validBody(),
        expected: 403,
        expectedBody: { ok: false, error: 'forbidden' },
      },
      {
        label: 'unknown role',
        authOptions: { profile: { id: USER_ID, role: 'owner', active: true } },
        headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
        body: def.validBody(),
        expected: 403,
        expectedBody: { ok: false, error: 'forbidden' },
      },
      {
        label: 'viewer denied before malformed body',
        authOptions: { profile: { id: USER_ID, role: 'viewer', active: true } },
        headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
        body: '{not-json',
        expected: 403,
        expectedBody: { ok: false, error: 'forbidden' },
      },
    ];

    for (const c of cases) {
      const bundle = createHandlers({ profile: c.authOptions.profile, auth: c.authOptions });
      const handler = def.pick(bundle);
      const response = await handler(makeRequest({ headers: c.headers, body: c.body }));
      const { text, body } = await readJson(response);
      assert.equal(response.status, c.expected, `${def.name} ${c.label}`);
      assert.equal(response.headers.get('access-control-allow-origin'), '*', `${def.name} ${c.label}`);
      assert.deepEqual(body, c.expectedBody, `${def.name} ${c.label}`);
      assertNoLeak(text);
      assert.equal(bundle.storeCalls.length, 0, `${def.name} ${c.label}`);
      assert.equal(bundle.outboundCalls.length, 0, `${def.name} ${c.label}`);
    }
  }
});

test('6. role matrix allows admin/manager/agent and denies viewer with zero store/outbound calls', async () => {
  for (const role of ['admin', 'manager', 'agent', 'viewer']) {
    for (const def of HANDLERS) {
      const bundle = createHandlers({ profile: { id: USER_ID, role, active: true } });
      const handler = def.pick(bundle);
      const response = await handler(makeRequest({ body: def.validBody() }));
      const { body } = await readJson(response);
      if (role === 'viewer') {
        assert.equal(response.status, 403, `${def.name} ${role}`);
        assert.deepEqual(body, { ok: false, error: 'forbidden' }, `${def.name} ${role}`);
        assert.equal(bundle.storeCalls.length, 0, `${def.name} ${role}`);
        assert.equal(bundle.outboundCalls.length, 0, `${def.name} ${role}`);
      } else {
        assert.equal(response.status, 200, `${def.name} ${role}`);
        assert.equal(bundle.storeCalls.length, 1, `${def.name} ${role}`);
        assert.ok(
          bundle.storeCalls[0].method.startsWith(def.prefix),
          `${def.name} ${role} calls ${def.prefix}*`,
        );
      }
    }
  }
});

test('7. malformed, oversized and unknown-key bodies are rejected before any store/outbound call', async () => {
  for (const def of HANDLERS) {
    const bundle = createHandlers();
    const handler = def.pick(bundle);

    for (const raw of ['{not-json', '[]', 'null', '"text"', '123']) {
      const response = await handler(makeRequest({ body: raw }));
      const { text, body } = await readJson(response);
      assert.equal(response.status, 400, `${def.name} ${raw}`);
      assert.equal(response.headers.get('access-control-allow-origin'), '*');
      assert.deepEqual(body, { ok: false, error: 'invalid_json' }, `${def.name} ${raw}`);
      assertNoLeak(text);
    }

    const oversized = JSON.stringify({ ...def.validBody(), note: 'x'.repeat(70000) });
    const bigResponse = await handler(makeRequest({ body: oversized }));
    const bigParsed = await readJson(bigResponse);
    assert.equal(bigResponse.status, 413, `${def.name} oversized`);
    assert.deepEqual(bigParsed.body, { ok: false, error: 'payload_too_large' }, `${def.name} oversized`);

    const unknown = await handler(makeRequest({ body: { ...def.validBody(), extra_key: true } }));
    const unknownParsed = await readJson(unknown);
    assert.equal(unknown.status, 400, `${def.name} unknown key`);
    assert.deepEqual(unknownParsed.body, { ok: false, error: 'invalid_payload' }, `${def.name} unknown key`);

    const actorInjection = await handler(
      makeRequest({ body: { ...def.validBody(), actor: OTHER_ID, role: 'admin' } }),
    );
    const actorParsed = await readJson(actorInjection);
    assert.equal(actorInjection.status, 400, `${def.name} actor injection`);
    assert.deepEqual(actorParsed.body, { ok: false, error: 'invalid_payload' });

    assert.equal(bundle.storeCalls.length, 0, `${def.name} zero store calls`);
    assert.equal(bundle.outboundCalls.length, 0, `${def.name} zero outbound calls`);
  }
});

// ---------------------------------------------------------------------------
// Create / update handlers
// ---------------------------------------------------------------------------

test('8. followups-create validates, passes the verified actor and returns allowlisted RPC data only', async () => {
  const bundle = createHandlers();
  const response = await bundle.createHandler(
    makeRequest({
      body: {
        kind: 'CALLBACK',
        contact_id: CONTACT_ID,
        ticket_id: TICKET_ID,
        phone_e164: ` ${PHONE} `,
        requested_text: `  ${REQUESTED_TEXT}  `,
        due_at: '2026-12-22T10:00:00+05:30',
        assigned_to: ASSIGNEE_ID,
        note: '  Synthetic follow-up note  ',
      },
    }),
  );
  const { text, body } = await readJson(response);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('access-control-allow-origin'), '*');
  assert.deepEqual(bundle.storeCalls, [
    {
      method: 'createFollowup',
      args: [
        USER_ID,
        {
          kind: 'callback',
          contact_id: CONTACT_ID,
          ticket_id: TICKET_ID,
          phone_e164: PHONE,
          requested_text: REQUESTED_TEXT,
          due_at: '2026-12-22T04:30:00.000Z',
          assigned_to: ASSIGNEE_ID,
          note: 'Synthetic follow-up note',
        },
      ],
    },
  ]);
  assert.deepEqual(body.ok, true);
  assert.deepEqual(body.created, true);
  assert.equal(body.superseded_count, 1);
  assert.equal(body.followup.id, FOLLOWUP_ID);
  assert.equal(body.followup.status, 'scheduled');
  assert.equal('phone_e164' in body.followup, false, 'phone is not echoed');
  assert.equal('requested_text' in body.followup, false, 'requested text is not echoed');
  assert.equal('note' in body.followup, false, 'note is not echoed');
  assert.equal('last_attempt_id' in body.followup, false, 'attempt id is not echoed');
  assert.equal('superseded_ids' in body, false, 'superseded ids are not echoed');
  assert.deepEqual(Object.keys(body).sort(), ['created', 'followup', 'ok', 'superseded_count']);
  assertNoLeak(text, ['attempt-secret-id', OTHER_ID]);
  assert.deepEqual(
    bundle.auth.calls,
    [
      { op: 'verifyAccessToken', token: TOKEN },
      { op: 'loadProfile', userId: USER_ID },
    ],
  );
});

test('9. followups-create rejects invalid fields and maps store failures/throws/invalid responses safely', async () => {
  const invalidBodies = [
    {},
    { kind: 'callback' },
    validCreateBody({ kind: 'nope' }),
    validCreateBody({ contact_id: 'not-a-uuid' }),
    validCreateBody({ phone_e164: '9000000704' }),
    validCreateBody({ due_at: '2026-13-40T99:00:00Z' }),
    validCreateBody({ note: 'x'.repeat(1001) }),
    validCreateBody({ requested_text: 'x'.repeat(501) }),
    validCreateBody({ assigned_to: 'bad' }),
    { ...validCreateBody(), source_call_id: FOLLOWUP_ID },
  ];
  for (const body of invalidBodies) {
    const bundle = createHandlers();
    const response = await bundle.createHandler(makeRequest({ body }));
    const parsed = await readJson(response);
    assert.equal(response.status, 400, JSON.stringify(body).slice(0, 80));
    assert.deepEqual(parsed.body, { ok: false, error: 'invalid_payload' });
    assert.equal(bundle.storeCalls.length, 0);
  }

  const storeCases = [
    { handler: () => ({ ok: false, error: 'contact_not_found' }), status: 404, error: 'contact_not_found' },
    { handler: () => ({ ok: false, error: 'contact_do_not_call' }), status: 409, error: 'contact_do_not_call' },
    { handler: () => ({ ok: false, error: 'phone_required' }), status: 400, error: 'phone_required' },
    { handler: () => ({ ok: false, error: 'forbidden_actor' }), status: 403, error: 'forbidden' },
    { handler: () => ({ ok: false, error: 'invalid_payload' }), status: 400, error: 'invalid_payload' },
    { handler: () => ({ ok: false, error: `unknown ${RAW_DB_TEXT}` }), status: 500, error: 'internal_error' },
    { handler: () => ({ ok: true, data: { ok: false } }), status: 500, error: 'invalid_response' },
    { handler: () => ({ ok: true, data: 'nope' }), status: 500, error: 'invalid_response' },
    { handler: () => 'nope', status: 500, error: 'invalid_response' },
    { handler: () => new Error(`boom ${PHONE} ${RAW_DB_TEXT}`), status: 500, error: 'internal_error' },
  ];

  for (const c of storeCases) {
    const bundle = createHandlers({ storeHandlers: { createFollowup: c.handler } });
    const response = await bundle.createHandler(makeRequest({ body: validCreateBody() }));
    const { text, body } = await readJson(response);
    assert.equal(response.status, c.status, String(JSON.stringify(c)));
    assert.equal(response.headers.get('access-control-allow-origin'), '*');
    assert.deepEqual(body, { ok: false, error: c.error });
    assertNoLeak(text);
    assert.equal(bundle.storeCalls.length, 1, 'store called exactly once');
  }
});

test('10. followups-update supports all actions with strict patch validation and the verified actor', async () => {
  const cases = [
    {
      body: validUpdateBody({ action: 'snooze', patch: { minutes: 30 } }),
      action: 'snooze',
      patch: { minutes: 30 },
    },
    {
      body: validUpdateBody({
        action: 'set_time',
        patch: { due_at: '2026-12-22T10:00:00+05:30' },
      }),
      action: 'set_time',
      patch: { due_at: '2026-12-22T04:30:00.000Z' },
    },
    {
      body: validUpdateBody({ action: 'reassign', patch: { assigned_to: ASSIGNEE_ID } }),
      action: 'reassign',
      patch: { assigned_to: ASSIGNEE_ID },
    },
    {
      body: validUpdateBody({ action: 'reassign', patch: { assigned_to: null } }),
      action: 'reassign',
      patch: { assigned_to: null },
    },
    {
      body: validUpdateBody({ action: 'close', patch: {} }),
      action: 'close',
      patch: { note: null },
    },
    {
      body: validUpdateBody({ action: 'close', patch: { note: '  Done  ' } }),
      action: 'close',
      patch: { note: 'Done' },
    },
  ];

  for (const c of cases) {
    const bundle = createHandlers({
      storeHandlers: {
        updateFollowup: (actor, followupId, action, patch) => ({
          ok: true,
          data: {
            ok: true,
            changed: true,
            action,
            followup: {
              id: followupId,
              status: 'done',
              phone_e164: PHONE,
              requested_text: REQUESTED_TEXT,
              note: NOTE_TEXT,
              updated_at: '2026-12-21T04:05:00.000Z',
            },
          },
        }),
      },
    });
    const response = await bundle.updateHandler(makeRequest({ body: c.body }));
    const { text, body } = await readJson(response);
    assert.equal(response.status, 200, c.action);
    assert.equal(body.ok, true);
    assert.equal(body.changed, true);
    assert.equal(body.action, c.action);
    assert.equal(body.followup.id, FOLLOWUP_ID);
    assert.equal('phone_e164' in body.followup, false);
    assert.equal('requested_text' in body.followup, false);
    assert.equal('note' in body.followup, false);
    assertNoLeak(text);
    assert.deepEqual(bundle.storeCalls, [
      {
        method: 'updateFollowup',
        args: [USER_ID, FOLLOWUP_ID, c.action, c.patch],
      },
    ]);
  }

  const invalidBodies = [
    { followup_id: 'bad', action: 'snooze', patch: { minutes: 10 } },
    { followup_id: FOLLOWUP_ID, action: 'delete', patch: {} },
    { followup_id: FOLLOWUP_ID, action: 'snooze', patch: { minutes: 0 } },
    { followup_id: FOLLOWUP_ID, action: 'snooze', patch: { minutes: 1441 } },
    { followup_id: FOLLOWUP_ID, action: 'snooze', patch: { minutes: 10, extra: true } },
    { followup_id: FOLLOWUP_ID, action: 'snooze', patch: {} },
    { followup_id: FOLLOWUP_ID, action: 'set_time', patch: { due_at: null } },
    { followup_id: FOLLOWUP_ID, action: 'set_time', patch: { due_at: 'bad' } },
    { followup_id: FOLLOWUP_ID, action: 'reassign', patch: { assigned_to: 'bad' } },
    { followup_id: FOLLOWUP_ID, action: 'close', patch: { note: 'x'.repeat(501) } },
    { followup_id: FOLLOWUP_ID, action: 'close', patch: { extra: 1 } },
    { followup_id: FOLLOWUP_ID, action: 'close', patch: null },
  ];
  for (const body of invalidBodies) {
    const bundle = createHandlers();
    const response = await bundle.updateHandler(makeRequest({ body }));
    const parsed = await readJson(response);
    assert.equal(response.status, 400, JSON.stringify(body).slice(0, 80));
    assert.ok(
      parsed.body.error === 'invalid_payload' || parsed.body.error === 'invalid_action',
      `expected invalid_payload/invalid_action, got ${parsed.body.error}`,
    );
    assert.equal(bundle.storeCalls.length, 0);
  }

  for (const c of [
    { handler: () => ({ ok: false, error: 'followup_not_found' }), status: 404, error: 'followup_not_found' },
    { handler: () => ({ ok: false, error: 'assignee_not_found' }), status: 404, error: 'assignee_not_found' },
    { handler: () => ({ ok: false, error: 'invalid_followup_state' }), status: 409, error: 'invalid_followup_state' },
    { handler: () => ({ ok: false, error: 'forbidden_actor' }), status: 403, error: 'forbidden' },
    { handler: () => ({ ok: false, error: `wrapped ${RAW_DB_TEXT}` }), status: 500, error: 'internal_error' },
    { handler: () => ({ ok: true, data: { ok: false } }), status: 500, error: 'invalid_response' },
    { handler: () => new Error(`boom ${PHONE}`), status: 500, error: 'internal_error' },
  ]) {
    const bundle = createHandlers({ storeHandlers: { updateFollowup: c.handler } });
    const response = await bundle.updateHandler(
      makeRequest({ body: validUpdateBody({ action: 'snooze', patch: { minutes: 15 } }) }),
    );
    const { text, body } = await readJson(response);
    assert.equal(response.status, c.status);
    assert.deepEqual(body, { ok: false, error: c.error });
    assertNoLeak(text);
  }
});

// ---------------------------------------------------------------------------
// followups-call: call_now
// ---------------------------------------------------------------------------

test('11. call_now returns honest 409 provider_not_configured with zero claim/provider calls when unavailable/unconfigured', async () => {
  const cases = [
    {
      label: 'outbound unavailable',
      outboundOptions: { available: false },
      storeHandlers: {},
      expectConfigCall: false,
    },
    {
      label: 'outbound config configured false',
      outboundOptions: { available: true },
      storeHandlers: {
        getOutboundConfig: () => ({ ok: true, configured: false, missing: ['appId'] }),
      },
      expectConfigCall: true,
    },
    {
      label: 'outbound config read error',
      outboundOptions: { available: true },
      storeHandlers: { getOutboundConfig: () => ({ ok: false, error: 'store_error' }) },
      expectConfigCall: true,
    },
    {
      label: 'outbound config read throws',
      outboundOptions: { available: true },
      storeHandlers: { getOutboundConfig: () => new Error(`boom ${RAW_DB_TEXT}`) },
      expectConfigCall: true,
    },
    {
      label: 'outbound config missing config object',
      outboundOptions: { available: true },
      storeHandlers: { getOutboundConfig: () => ({ ok: true, configured: true }) },
      expectConfigCall: true,
    },
  ];

  for (const c of cases) {
    const bundle = createHandlers({
      storeHandlers: c.storeHandlers,
      outboundOptions: c.outboundOptions,
    });
    const response = await bundle.callHandler(makeRequest({ body: validCallBody() }));
    const { text, body } = await readJson(response);
    assert.equal(response.status, 409, c.label);
    assert.equal(response.headers.get('access-control-allow-origin'), '*', c.label);
    assert.deepEqual(body, { ok: false, error: 'provider_not_configured' }, c.label);
    assertNoLeak(text);
    assert.equal(bundle.outboundCalls.length, 0, `${c.label} zero provider calls`);
    assert.deepEqual(
      storeMethods('claimCallNow', 'recordCallbackDispatch', 'recordCallbackResult')(bundle.storeCalls),
      [],
      `${c.label} zero claim/write RPCs`,
    );
    assert.equal(
      storeMethods('getOutboundConfig')(bundle.storeCalls).length,
      c.expectConfigCall ? 1 : 0,
      `${c.label} config read count`,
    );
    assert.equal(storeMethods('getCallbackSettings')(bundle.storeCalls).length, 0, c.label);
  }
});

test('12. call_now claim failures map to safe statuses with zero provider calls', async () => {
  const cases = [
    { error: 'followup_not_found', status: 404, body: 'followup_not_found' },
    { error: 'followup_dialing', status: 409, body: 'followup_dialing' },
    { error: 'contact_not_callable', status: 409, body: 'contact_not_callable' },
    { error: 'invalid_followup_state', status: 409, body: 'invalid_followup_state' },
    { error: 'phone_required', status: 400, body: 'phone_required' },
    { error: 'forbidden_actor', status: 403, body: 'forbidden' },
    { error: `unknown ${RAW_DB_TEXT}`, status: 500, body: 'internal_error' },
  ];
  for (const c of cases) {
    const bundle = createHandlers({
      storeHandlers: { claimCallNow: () => ({ ok: false, error: c.error }) },
    });
    const response = await bundle.callHandler(makeRequest({ body: validCallBody() }));
    const { text, body } = await readJson(response);
    assert.equal(response.status, c.status, c.error);
    assert.deepEqual(body, { ok: false, error: c.body }, c.error);
    assertNoLeak(text);
    assert.equal(bundle.outboundCalls.length, 0, c.error);
    assert.equal(
      storeMethods('recordCallbackDispatch', 'recordCallbackResult', 'getCallbackSettings')(bundle.storeCalls).length,
      0,
      c.error,
    );
  }

  for (const override of [
    () => ({ ok: true, data: { ok: false } }),
    () => ({ ok: true, data: null }),
    () => 'nope',
    () => new Error(`claim boom ${RAW_DB_TEXT}`),
  ]) {
    const bundle = createHandlers({ storeHandlers: { claimCallNow: override } });
    const response = await bundle.callHandler(makeRequest({ body: validCallBody() }));
    const { text, body } = await readJson(response);
    assert.equal(response.status, 500);
    assert.ok(
      body.error === 'invalid_response' || body.error === 'internal_error',
      `got ${body.error}`,
    );
    assertNoLeak(text);
    assert.equal(bundle.outboundCalls.length, 0);
  }
});

test('13. call_now success builds exact variables, places one callback, records dispatch and returns no PII/attempt id', async () => {
  const bundle = createHandlers({
    storeHandlers: {
      claimCallNow: () => ({
        ok: true,
        data: {
          ok: true,
          changed: true,
          followup_id: FOLLOWUP_ID,
          phone_e164: PHONE,
          requested_text: `${REQUESTED_TEXT}   extra   spaces`,
          caller_name: `  ${CALLER_NAME}  `,
          previous_summary: ' Previous synthetic summary ',
          ticket_summary: '  Ticket synthetic summary  ',
          source_call_summary: 'Source call synthetic summary',
          attempt_number: 1,
          max_attempts: 3,
          mode: 'manual',
        },
      }),
    },
  });
  const response = await bundle.callHandler(makeRequest({ body: validCallBody() }));
  const { text, body } = await readJson(response);

  assert.equal(response.status, 200);
  assert.equal(response.headers.get('access-control-allow-origin'), '*');
  assert.deepEqual(body, {
    ok: true,
    action: 'call_now',
    followup_id: FOLLOWUP_ID,
    status: 'dialing',
    dispatched: true,
  });
  assert.deepEqual(Object.keys(body).sort(), ['action', 'dispatched', 'followup_id', 'ok', 'status']);
  assertNoLeak(text, ['attempt-syn-1', 'Ticket synthetic summary', 'Previous synthetic summary']);

  assert.deepEqual(bundle.outboundCalls, [
    {
      method: 'placeCallback',
      args: [
        {
          orgId: DEFAULT_OUTBOUND_CONFIG.orgId,
          workspaceId: DEFAULT_OUTBOUND_CONFIG.workspaceId,
          appId: DEFAULT_OUTBOUND_CONFIG.appId,
          appVersion: DEFAULT_OUTBOUND_CONFIG.appVersion,
          connectionId: DEFAULT_OUTBOUND_CONFIG.connectionId,
          agentPhoneNumber: DEFAULT_OUTBOUND_CONFIG.agentPhoneNumber,
          userPhoneNumber: PHONE,
          agentVariables: {
            caller_name: CALLER_NAME,
            previous_summary: 'Previous synthetic summary',
            callback_time_text: `${REQUESTED_TEXT} extra spaces`,
            call_type: 'callback',
            ticket_reason: 'Ticket synthetic summary',
          },
        },
      ],
    },
  ]);
  assert.deepEqual(Object.keys(bundle.outboundCalls[0].args[0].agentVariables).sort(), [
    'call_type',
    'callback_time_text',
    'caller_name',
    'previous_summary',
    'ticket_reason',
  ]);

  const ordered = bundle.storeCalls.map((call) => call.method);
  assert.deepEqual(ordered, ['getOutboundConfig', 'claimCallNow', 'recordCallbackDispatch']);
  assert.deepEqual(bundle.storeCalls[1], {
    method: 'claimCallNow',
    args: [USER_ID, FOLLOWUP_ID],
  });
  assert.deepEqual(bundle.storeCalls[2], {
    method: 'recordCallbackDispatch',
    args: [FOLLOWUP_ID, 'attempt-syn-1', true, null, null],
  });
});

test('14. call_now falls back to the source-call summary when the ticket summary is empty', async () => {
  const bundle = createHandlers({
    storeHandlers: {
      claimCallNow: () => ({
        ok: true,
        data: {
          ok: true,
          changed: true,
          followup_id: FOLLOWUP_ID,
          phone_e164: PHONE,
          requested_text: '',
          caller_name: CALLER_NAME,
          previous_summary: '',
          ticket_summary: '',
          source_call_summary: 'Source call summary fallback',
        },
      }),
    },
  });
  const response = await bundle.callHandler(makeRequest({ body: validCallBody() }));
  assert.equal(response.status, 200);
  const outboundInput = bundle.outboundCalls[0].args[0];
  assert.equal(outboundInput.agentVariables.ticket_reason, 'Source call summary fallback');
  assert.equal(outboundInput.agentVariables.callback_time_text, '');
  assert.equal(outboundInput.agentVariables.call_type, 'callback');
});

test('15. call_now provider failure records one failed dispatch with computed retry due and returns 502 provider_error', async () => {
  const providerCases = [
    { label: 'ok false', placeResult: { ok: false, error: 'provider_error' } },
    { label: 'throws', placeThrows: true },
    { label: 'missing attempt id', placeResult: { ok: true, attempt_id: '   ' } },
    { label: 'invalid result', placeResult: 'nope' },
  ];

  for (const c of providerCases) {
    const bundle = createHandlers({ outboundOptions: c });
    const response = await bundle.callHandler(makeRequest({ body: validCallBody() }));
    const { text, body } = await readJson(response);
    assert.equal(response.status, 502, c.label);
    assert.equal(response.headers.get('access-control-allow-origin'), '*', c.label);
    assert.deepEqual(body, { ok: false, error: 'provider_error' }, c.label);
    assertNoLeak(text, ['attempt-syn-1']);
    assert.equal(bundle.outboundCalls.length, 1, c.label);
    assert.equal(storeMethods('recordCallbackDispatch')(bundle.storeCalls).length, 1, c.label);
    assert.deepEqual(
      bundle.storeCalls.filter((call) => call.method === 'recordCallbackDispatch')[0],
      {
        method: 'recordCallbackDispatch',
        args: [FOLLOWUP_ID, null, false, 'provider_error', RETRY_DUE_ISO],
      },
      c.label,
    );
    assert.equal(
      storeMethods('getCallbackSettings')(bundle.storeCalls).length,
      1,
      `${c.label} reads callback settings once`,
    );
  }
});

test('16. call_now provider failure still returns 502 when settings read fails, now is unavailable or dispatch record throws', async () => {
  const cases = [
    {
      label: 'settings read fails',
      storeHandlers: {
        getCallbackSettings: () => ({ ok: false, error: 'store_error' }),
        recordCallbackDispatch: () => ({
          ok: false,
          error: 'store_error',
        }),
      },
      expectedRetry: null,
    },
    {
      label: 'settings read throws',
      storeHandlers: {
        getCallbackSettings: () => new Error(`settings boom ${RAW_DB_TEXT}`),
      },
      expectedRetry: null,
    },
    {
      label: 'no now provider',
      now: null,
      expectedRetry: null,
    },
    {
      label: 'dispatch record throws',
      storeHandlers: {
        recordCallbackDispatch: () => new Error(`dispatch boom ${RAW_DB_TEXT}`),
      },
      expectedRetry: RETRY_DUE_ISO,
    },
  ];

  for (const c of cases) {
    const bundle = createHandlers({
      storeHandlers: c.storeHandlers,
      outboundOptions: { placeResult: { ok: false, error: 'provider_error' } },
      now: c.now === null ? undefined : c.now,
    });
    // createHandlers defaults now when undefined, so explicitly remove for the no-now case.
    if (c.now === null) {
      const { store, outbound } = bundle;
      const callHandler = createFollowupsCallHandler({
        auth: bundle.auth,
        store,
        outbound,
      });
      const response = await callHandler(makeRequest({ body: validCallBody() }));
      const { text, body } = await readJson(response);
      assert.equal(response.status, 502, c.label);
      assert.deepEqual(body, { ok: false, error: 'provider_error' }, c.label);
      assertNoLeak(text);
      const dispatches = bundle.storeCalls.filter((call) => call.method === 'recordCallbackDispatch');
      assert.equal(dispatches.length, 1, c.label);
      assert.equal(dispatches[0].args[4], null, c.label);
      continue;
    }
    const response = await bundle.callHandler(makeRequest({ body: validCallBody() }));
    const { text, body } = await readJson(response);
    assert.equal(response.status, 502, c.label);
    assert.deepEqual(body, { ok: false, error: 'provider_error' }, c.label);
    assertNoLeak(text);
    const dispatches = bundle.storeCalls.filter((call) => call.method === 'recordCallbackDispatch');
    assert.equal(dispatches.length, 1, `${c.label} one dispatch record`);
    assert.equal(dispatches[0].args[4], c.expectedRetry, `${c.label} retry due`);
  }
});

test('17. call_now dispatch record failure on provider success returns 500 and never fabricates success', async () => {
  const cases = [
    {
      label: 'dispatch ok false',
      override: () => ({ ok: false, error: 'store_error' }),
      expected: { status: 500, error: 'internal_error' },
    },
    {
      label: 'dispatch mapped failure',
      override: () => ({ ok: false, error: 'followup_not_found' }),
      expected: { status: 404, error: 'followup_not_found' },
    },
    {
      label: 'dispatch mapped invalid_followup_state after row closed',
      override: () => ({ ok: false, error: 'invalid_followup_state' }),
      expected: { status: 409, error: 'invalid_followup_state' },
    },
    {
      label: 'dispatch throws',
      override: () => new Error(`dispatch boom ${RAW_DB_TEXT}`),
      expected: { status: 500, error: 'internal_error' },
    },
    {
      label: 'dispatch invalid data',
      override: () => ({ ok: true, data: { ok: false } }),
      expected: { status: 500, error: 'invalid_response' },
    },
  ];

  for (const c of cases) {
    const bundle = createHandlers({
      storeHandlers: { recordCallbackDispatch: c.override },
    });
    const response = await bundle.callHandler(makeRequest({ body: validCallBody() }));
    const { text, body } = await readJson(response);
    assert.equal(response.status, c.expected.status, c.label);
    assert.deepEqual(body, { ok: false, error: c.expected.error }, c.label);
    assert.equal('dispatched' in body, false, c.label);
    assertNoLeak(text, ['attempt-syn-1']);
    assert.equal(bundle.outboundCalls.length, 1, c.label);
  }
});

test('18. call_now rejects extra or missing body fields with zero config/claim/provider calls', async () => {
  const invalidBodies = [
    { followup_id: FOLLOWUP_ID },
    { followup_id: 'bad', action: 'call_now' },
    { followup_id: FOLLOWUP_ID, action: 'dial_now' },
    { followup_id: FOLLOWUP_ID, action: 'call_now', connected: true },
    { followup_id: FOLLOWUP_ID, action: 'call_now', actor: OTHER_ID },
  ];
  for (const body of invalidBodies) {
    const bundle = createHandlers();
    const response = await bundle.callHandler(makeRequest({ body }));
    const { text, body: parsed } = await readJson(response);
    assert.equal(response.status, 400);
    assert.ok(
      parsed.error === 'invalid_payload' || parsed.error === 'invalid_action',
      `got ${parsed.error}`,
    );
    assertNoLeak(text);
    assert.equal(bundle.storeCalls.length, 0);
    assert.equal(bundle.outboundCalls.length, 0);
  }
});

// ---------------------------------------------------------------------------
// followups-call: record_result
// ---------------------------------------------------------------------------

test('19. record_result connected passes actor/fields and returns only the allowlisted RPC shape', async () => {
  const bundle = createHandlers();
  const response = await bundle.callHandler(
    makeRequest({
      body: validResultBody({
        connected: true,
        call_id: CALL_ID,
        outcome: 'TICKET_CREATED',
        note: `  ${NOTE_TEXT}  `,
        retry_due_at: '2026-12-23T04:00:00.000Z',
      }),
    }),
  );
  const { text, body } = await readJson(response);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('access-control-allow-origin'), '*');
  assert.deepEqual(bundle.storeCalls, [
    {
      method: 'recordCallbackResult',
      args: [
        USER_ID,
        {
          followup_id: FOLLOWUP_ID,
          connected: true,
          call_id: CALL_ID,
          outcome: 'ticket_created',
          note: NOTE_TEXT,
          retry_due_at: null,
        },
      ],
    },
  ]);
  assert.equal(storeMethods('getCallbackSettings')(bundle.storeCalls).length, 0, 'connected does not compute retry');
  assert.deepEqual(Object.keys(body).sort(), [
    'changed',
    'followup_id',
    'next_due_at',
    'notified',
    'ok',
    'result_outcome',
    'status',
    'ticket_id',
    'ticket_updated',
  ]);
  assert.deepEqual(body, {
    ok: true,
    changed: true,
    status: 'done',
    ticket_updated: true,
    ticket_id: TICKET_ID,
    result_outcome: 'info_given',
    notified: false,
    next_due_at: null,
    followup_id: FOLLOWUP_ID,
  });
  assert.equal('phone_e164' in body, false);
  assert.equal('caller_name' in body, false);
  assert.equal('note' in body, false);
  assertNoLeak(text);
});

test('20. record_result rejects invalid body shapes and outcome with connected false with zero store calls', async () => {
  const invalidBodies = [
    { followup_id: FOLLOWUP_ID, action: 'record_result' },
    { followup_id: FOLLOWUP_ID, action: 'record_result', connected: 'yes' },
    { followup_id: FOLLOWUP_ID, action: 'record_result', connected: false, outcome: 'info_given' },
    { followup_id: FOLLOWUP_ID, action: 'record_result', connected: true, outcome: 'not_real' },
    { followup_id: FOLLOWUP_ID, action: 'record_result', connected: true, call_id: 'bad' },
    { followup_id: FOLLOWUP_ID, action: 'record_result', connected: true, note: 'x'.repeat(501) },
    { followup_id: FOLLOWUP_ID, action: 'record_result', connected: false, retry_due_at: 'bad' },
    { followup_id: FOLLOWUP_ID, action: 'record_result', connected: true, extra: 1 },
    { followup_id: FOLLOWUP_ID, action: 'record_result', connected: true, actor: OTHER_ID },
  ];
  for (const body of invalidBodies) {
    const bundle = createHandlers();
    const response = await bundle.callHandler(makeRequest({ body }));
    const { text, body: parsed } = await readJson(response);
    assert.equal(response.status, 400, JSON.stringify(body).slice(0, 100));
    assert.deepEqual(parsed, { ok: false, error: 'invalid_payload' });
    assertNoLeak(text);
    assert.equal(bundle.storeCalls.length, 0);
  }

  const invalidAction = await createHandlers().callHandler(
    makeRequest({ body: { followup_id: FOLLOWUP_ID, action: 'call_later' } }),
  );
  assert.equal(invalidAction.status, 400);
  assert.deepEqual((await readJson(invalidAction)).body, { ok: false, error: 'invalid_action' });
});

test('21. record_result not connected computes retry_due_at from callback settings and planAutoRetry', async () => {
  const bundle = createHandlers();
  const response = await bundle.callHandler(
    makeRequest({
      body: {
        followup_id: FOLLOWUP_ID,
        action: 'record_result',
        connected: false,
        note: 'No answer',
      },
    }),
  );
  const { text, body } = await readJson(response);
  assert.equal(response.status, 200);
  assert.deepEqual(body, {
    ok: true,
    changed: true,
    status: 'done',
    ticket_updated: true,
    ticket_id: TICKET_ID,
    result_outcome: 'info_given',
    notified: false,
    next_due_at: null,
    followup_id: FOLLOWUP_ID,
  });
  assertNoLeak(text);
  const resultCalls = bundle.storeCalls.filter((c) => c.method === 'recordCallbackResult');
  assert.equal(resultCalls.length, 1);
  assert.deepEqual(resultCalls[0].args, [
    USER_ID,
    {
      followup_id: FOLLOWUP_ID,
      connected: false,
      call_id: null,
      outcome: null,
      note: 'No answer',
      retry_due_at: RETRY_DUE_ISO,
    },
  ]);
  assert.equal(storeMethods('getCallbackSettings')(bundle.storeCalls).length, 1);
});

test('22. record_result not connected respects explicit retry_due_at and falls back to null on settings failure', async () => {
  // Explicit validated retry_due_at is normalised and no settings read happens.
  {
    const bundle = createHandlers();
    const response = await bundle.callHandler(
      makeRequest({
        body: {
          followup_id: FOLLOWUP_ID,
          action: 'record_result',
          connected: false,
          retry_due_at: '2026-12-22T10:00:00+05:30',
        },
      }),
    );
    assert.equal(response.status, 200);
    const resultCall = bundle.storeCalls.find((c) => c.method === 'recordCallbackResult');
    assert.equal(resultCall.args[1].retry_due_at, '2026-12-22T04:30:00.000Z');
    assert.equal(storeMethods('getCallbackSettings')(bundle.storeCalls).length, 0);
  }

  // Settings read failure yields null retry due but still calls the RPC.
  for (const settingsOverride of [
    () => ({ ok: false, error: 'store_error' }),
    () => new Error(`settings boom ${RAW_DB_TEXT}`),
  ]) {
    const bundle = createHandlers({
      storeHandlers: { getCallbackSettings: settingsOverride },
    });
    const response = await bundle.callHandler(
      makeRequest({
        body: {
          followup_id: FOLLOWUP_ID,
          action: 'record_result',
          connected: false,
        },
      }),
    );
    const { text } = await readJson(response);
    assert.equal(response.status, 200);
    assertNoLeak(text);
    const resultCall = bundle.storeCalls.find((c) => c.method === 'recordCallbackResult');
    assert.equal(resultCall.args[1].retry_due_at, null);
    assert.equal(resultCall.args[1].outcome, null);
  }
});

test('23. record_result maps store failures and invalid responses safely', async () => {
  const cases = [
    { handler: () => ({ ok: false, error: 'invalid_followup_state' }), status: 409, error: 'invalid_followup_state' },
    { handler: () => ({ ok: false, error: 'call_not_found' }), status: 404, error: 'call_not_found' },
    { handler: () => ({ ok: false, error: 'followup_not_found' }), status: 404, error: 'followup_not_found' },
    { handler: () => ({ ok: false, error: 'invalid_payload' }), status: 400, error: 'invalid_payload' },
    { handler: () => ({ ok: false, error: 'forbidden_actor' }), status: 403, error: 'forbidden' },
    { handler: () => ({ ok: false, error: `raw ${RAW_DB_TEXT}` }), status: 500, error: 'internal_error' },
    { handler: () => ({ ok: true, data: { ok: false } }), status: 500, error: 'invalid_response' },
    { handler: () => ({ ok: true, data: null }), status: 500, error: 'invalid_response' },
    { handler: () => 'nope', status: 500, error: 'invalid_response' },
    { handler: () => new Error(`boom ${RAW_DB_TEXT}`), status: 500, error: 'internal_error' },
  ];
  for (const c of cases) {
    const bundle = createHandlers({ storeHandlers: { recordCallbackResult: c.handler } });
    const response = await bundle.callHandler(makeRequest({ body: validResultBody() }));
    const { text, body } = await readJson(response);
    assert.equal(response.status, c.status);
    assert.deepEqual(body, { ok: false, error: c.error });
    assertNoLeak(text);
    assert.equal(bundle.outboundCalls.length, 0);
  }

  // Not-connected result capture on a missed row is rejected cleanly (no
  // duplicate callback_missed notification) and maps to 409.
  const missedBundle = createHandlers({
    storeHandlers: {
      recordCallbackResult: () => ({ ok: false, error: 'invalid_followup_state' }),
    },
  });
  const missedResponse = await missedBundle.callHandler(
    makeRequest({
      body: {
        followup_id: FOLLOWUP_ID,
        action: 'record_result',
        connected: false,
      },
    }),
  );
  const missedParsed = await readJson(missedResponse);
  assert.equal(missedResponse.status, 409);
  assert.deepEqual(missedParsed.body, { ok: false, error: 'invalid_followup_state' });
  assert.equal(missedBundle.storeCalls.filter((call) => call.method === 'recordCallbackResult').length, 1);
});

// ---------------------------------------------------------------------------
// Supabase follow-ups store adapter
// ---------------------------------------------------------------------------

function makeRpcClient(options = {}) {
  const rpcCalls = [];
  const fromCalls = [];
  const client = {
    rpcCalls,
    fromCalls,
    async rpc(name, params) {
      rpcCalls.push({ name, params });
      if (options.rpcThrows) throw new Error(`rpc boom ${RAW_DB_TEXT}`);
      if (typeof options.rpcHandler === 'function') {
        return options.rpcHandler(name, params);
      }
      if (options.rpcResult !== undefined) return options.rpcResult;
      return { data: { ok: true, changed: true }, error: null };
    },
    from(table) {
      const query = {
        table,
        calls: [],
      };
      const chain = {
        select(columns, opts) {
          query.calls.push({ op: 'select', columns, opts });
          return chain;
        },
        eq(column, value) {
          query.calls.push({ op: 'eq', column, value });
          return chain;
        },
        order(column, opts) {
          query.calls.push({ op: 'order', column, opts });
          return chain;
        },
        limit(count) {
          query.calls.push({ op: 'limit', count });
          return chain;
        },
        maybeSingle() {
          query.calls.push({ op: 'maybeSingle' });
          const handler = options.fromHandler;
          if (typeof handler === 'function') return Promise.resolve(handler(table, query.calls));
          if (options.fromThrows) return Promise.reject(new Error(`from boom ${RAW_DB_TEXT}`));
          return Promise.resolve({ data: {}, error: null });
        },
      };
      fromCalls.push(query);
      return chain;
    },
  };
  return client;
}

test('24. store adapter calls the exact RPC names and params once for all five wrappers', async () => {
  {
    const client = makeRpcClient();
    const store = createSupabaseFollowupsStore(client);
    const input = { kind: 'callback', contact_id: CONTACT_ID };
    const res = await store.createFollowup('actor-1', input);
    assert.deepEqual(res, { ok: true, data: { ok: true, changed: true } });
    assert.deepEqual(client.rpcCalls, [{ name: 'create_followup', params: { p_actor: 'actor-1', p_followup: input } }]);
    assert.equal(client.fromCalls.length, 0, 'no table access for RPC wrapper');
  }
  {
    const client = makeRpcClient();
    const store = createSupabaseFollowupsStore(client);
    const patch = { minutes: 30 };
    await store.updateFollowup('actor-1', FOLLOWUP_ID, 'snooze', patch);
    assert.deepEqual(client.rpcCalls, [
      {
        name: 'update_followup',
        params: {
          p_actor: 'actor-1',
          p_followup_id: FOLLOWUP_ID,
          p_action: 'snooze',
          p_patch: patch,
        },
      },
    ]);
  }
  {
    const client = makeRpcClient();
    const store = createSupabaseFollowupsStore(client);
    await store.claimCallNow('actor-1', FOLLOWUP_ID);
    assert.deepEqual(client.rpcCalls, [
      {
        name: 'claim_followup_call_now',
        params: { p_actor: 'actor-1', p_followup_id: FOLLOWUP_ID },
      },
    ]);
  }
  {
    const client = makeRpcClient();
    const store = createSupabaseFollowupsStore(client);
    await store.recordCallbackDispatch(FOLLOWUP_ID, 'attempt-1', true, null, null);
    assert.deepEqual(client.rpcCalls, [
      {
        name: 'record_callback_dispatch',
        params: {
          p_followup_id: FOLLOWUP_ID,
          p_attempt_id: 'attempt-1',
          p_ok: true,
          p_error_code: null,
          p_retry_due_at: null,
        },
      },
    ]);
  }
  {
    const client = makeRpcClient();
    const store = createSupabaseFollowupsStore(client);
    await store.recordCallbackDispatch(FOLLOWUP_ID, null, false, 'provider_error', RETRY_DUE_ISO);
    assert.deepEqual(client.rpcCalls, [
      {
        name: 'record_callback_dispatch',
        params: {
          p_followup_id: FOLLOWUP_ID,
          p_attempt_id: null,
          p_ok: false,
          p_error_code: 'provider_error',
          p_retry_due_at: RETRY_DUE_ISO,
        },
      },
    ]);
  }
  {
    const client = makeRpcClient();
    const store = createSupabaseFollowupsStore(client);
    await store.recordCallbackResult('actor-1', {
      followup_id: FOLLOWUP_ID,
      connected: true,
      call_id: CALL_ID,
      outcome: 'info_given',
      note: 'Synthetic note',
      retry_due_at: null,
    });
    assert.deepEqual(client.rpcCalls, [
      {
        name: 'record_callback_result',
        params: {
          p_actor: 'actor-1',
          p_followup_id: FOLLOWUP_ID,
          p_connected: true,
          p_call_id: CALL_ID,
          p_outcome: 'info_given',
          p_note: 'Synthetic note',
          p_retry_due_at: null,
        },
      },
    ]);
  }
  {
    const client = makeRpcClient();
    const store = createSupabaseFollowupsStore(client);
    await store.recordCallbackResult('actor-1', {
      followup_id: FOLLOWUP_ID,
      connected: false,
    });
    assert.deepEqual(client.rpcCalls, [
      {
        name: 'record_callback_result',
        params: {
          p_actor: 'actor-1',
          p_followup_id: FOLLOWUP_ID,
          p_connected: false,
          p_call_id: null,
          p_outcome: null,
          p_note: null,
          p_retry_due_at: null,
        },
      },
    ]);
  }
});

test('25. store adapter maps RPC errors, non-object responses, missing ok and throws without leaking raw text', async () => {
  const successSamples = [
    { name: 'create_followup' },
    { name: 'update_followup' },
    { name: 'claim_followup_call_now' },
    { name: 'record_callback_dispatch' },
    { name: 'record_callback_result' },
  ];
  const run = async (rpcHandler) => {
    const client = makeRpcClient({ rpcHandler });
    const store = createSupabaseFollowupsStore(client);
    return store.claimCallNow('actor-1', FOLLOWUP_ID);
  };

  for (const res of [
    { data: { ok: false, error: 'followup_not_found' }, error: null },
    { data: { ok: false, error: 'invalid_payload' }, error: null },
    { data: { ok: false, error: 'forbidden_actor: detail' }, error: null },
    { data: { ok: false, error: 'contact_not_callable' }, error: null },
    { data: { ok: false, error: 'invalid_followup_state' }, error: null },
    { data: { ok: false, error: 'followup_dialing' }, error: null },
    { data: { ok: false, error: 'contact_do_not_call' }, error: null },
    { data: { ok: false, error: 'phone_required' }, error: null },
    { data: { ok: false, error: 'call_not_found' }, error: null },
    { data: { ok: false, error: 'ticket_not_found' }, error: null },
    { data: { ok: false, error: 'contact_not_found' }, error: null },
    { data: { ok: false, error: 'assignee_not_found' }, error: null },
    { data: { ok: false, error: 'call_not_transferred' }, error: null },
    { data: { ok: false, error: 'provider_not_configured' }, error: null },
    { data: { ok: false, error: 'invalid_action' }, error: null },
    { data: { ok: false, error: 'store_error' }, error: null },
    { data: { ok: false, error: 'rpc_error' }, error: null },
    { data: { ok: false, error: 'invalid_rpc_response' }, error: null },
  ]) {
    const result = await run(() => res);
    assert.deepEqual(result, { ok: false, error: res.data.error.split(':')[0] });
  }

  for (const [res, expected] of [
    [{ data: null, error: null }, 'invalid_rpc_response'],
    [{ data: [], error: null }, 'invalid_rpc_response'],
    [{ data: 'nope', error: null }, 'invalid_rpc_response'],
    [null, 'invalid_rpc_response'],
    [{ data: { ok: false, error: `weird ${RAW_DB_TEXT}` }, error: null }, 'rpc_error'],
    [{ data: { ok: false }, error: null }, 'rpc_error'],
    [{ data: { ok: false, error: 'invalid_payload' }, error: { message: 'something' } }, 'rpc_error'],
    [{ data: { ok: true }, error: { message: 'forbidden_actor' } }, 'forbidden_actor'],
    [{ data: { ok: true }, error: { message: `permission denied ${RAW_DB_TEXT}` } }, 'rpc_error'],
  ]) {
    const result = await run(() => res);
    assert.deepEqual(result, { ok: false, error: expected });
    assert.ok(!JSON.stringify(result).includes(RAW_DB_TEXT), 'no raw db text');
  }

  const throwing = await makeRpcClient({ rpcThrows: true });
  const store = createSupabaseFollowupsStore(throwing);
  const thrownResult = await store.claimCallNow('actor-1', FOLLOWUP_ID);
  assert.deepEqual(thrownResult, { ok: false, error: 'store_error' });
  assert.ok(!JSON.stringify(thrownResult).includes(RAW_DB_TEXT));
});

test('26. store adapter getCallbackSettings selects allowlisted callback columns and fails closed', async () => {
  const row = { ...DEFAULT_SETTINGS };
  const client = makeRpcClient({ fromHandler: () => ({ data: row, error: null }) });
  const store = createSupabaseFollowupsStore(client);
  const res = await store.getCallbackSettings();
  assert.deepEqual(res, { ok: true, settings: row });
  assert.equal(client.rpcCalls.length, 0, 'settings read does not call RPC');
  assert.equal(client.fromCalls.length, 1);
  assert.equal(client.fromCalls[0].table, 'settings');
  assert.deepEqual(client.fromCalls[0].calls, [
    {
      op: 'select',
      columns:
        'callback_auto_enabled,callback_start,callback_end,callback_days,callback_max_attempts,callback_gap_minutes,callback_max_days_ahead',
      opts: undefined,
    },
    { op: 'eq', column: 'id', value: 1 },
    { op: 'maybeSingle' },
  ]);

  for (const handler of [
    () => ({ data: row, error: { message: `boom ${RAW_DB_TEXT}` } }),
    () => ({ data: null, error: null }),
    () => ({ data: [], error: null }),
    () => 'nope',
  ]) {
    const failClient = makeRpcClient({ fromHandler: handler });
    const failStore = createSupabaseFollowupsStore(failClient);
    const failRes = await failStore.getCallbackSettings();
    assert.deepEqual(failRes, { ok: false, error: 'store_error' });
  }

  const throwingClient = makeRpcClient({ fromThrows: true });
  const throwingStore = createSupabaseFollowupsStore(throwingClient);
  assert.deepEqual(await throwingStore.getCallbackSettings(), { ok: false, error: 'store_error' });
});

test('27. store adapter getOutboundConfig delegates to the shared outbound config store with no direct writes', async () => {
  const client = makeRpcClient({
    fromHandler: (table) => {
      if (table === 'settings') {
        return {
          data: {
            sarvam_org_id: 'org-synthetic',
            sarvam_workspace_id: 'ws-synthetic',
            connection_id: 'conn-synthetic',
            outbound_agent_number: '+919000000705',
            deployment_app_version: 3,
            callback_auto_enabled: false,
            callback_start: '09:00',
            callback_end: '20:00',
            callback_days: [1, 2, 3, 4, 5, 6],
            callback_max_attempts: 3,
            callback_gap_minutes: 15,
            callback_max_days_ahead: 7,
            max_parallel_instant: 3,
          },
          error: null,
        };
      }
      if (table === 'agents') {
        return { data: { sarvam_app_id: 'app-synthetic', app_version: 3 }, error: null };
      }
      return { data: null, error: null };
    },
  });
  const store = createSupabaseFollowupsStore(client);
  const res = await store.getOutboundConfig();
  assert.equal(res.ok, true);
  assert.equal(res.configured, true);
  assert.equal(res.config.orgId, 'org-synthetic');
  assert.equal(res.config.workspaceId, 'ws-synthetic');
  assert.equal(res.config.appId, 'app-synthetic');
  assert.equal(res.config.appVersion, 3);
  assert.equal(res.config.connectionId, 'conn-synthetic');
  assert.equal(res.config.agentPhoneNumber, '+919000000705');

  assert.equal(client.fromCalls.length, 2);
  assert.equal(client.fromCalls[0].table, 'settings');
  const outboundSelect = client.fromCalls[0].calls.find((c) => c.op === 'select');
  assert.ok(outboundSelect.columns.includes('sarvam_org_id'));
  assert.ok(outboundSelect.columns.includes('sarvam_workspace_id'));
  assert.ok(outboundSelect.columns.includes('connection_id'));
  assert.ok(outboundSelect.columns.includes('outbound_agent_number'));
  assert.deepEqual(client.fromCalls[0].calls[1], { op: 'eq', column: 'id', value: 1 });
  assert.deepEqual(client.fromCalls[0].calls[2], { op: 'maybeSingle' });

  assert.equal(client.fromCalls[1].table, 'agents');
  assert.deepEqual(client.fromCalls[1].calls[0], {
    op: 'select',
    columns: 'sarvam_app_id, app_version',
    opts: undefined,
  });
  assert.equal(client.fromCalls[1].calls[1].op, 'order');
  assert.deepEqual(client.fromCalls[1].calls[2], { op: 'limit', count: 1 });
  assert.deepEqual(client.fromCalls[1].calls[3], { op: 'maybeSingle' });
  assert.equal(client.rpcCalls.length, 0, 'outbound config read does not call RPC or write');
});

test('28. handler and store inputs are not mutated and no response echoes secrets or PII', async () => {
  const body = validCreateBody();
  const snapshot = JSON.stringify(body);
  const bundle = createHandlers();
  const response = await bundle.createHandler(makeRequest({ body }));
  const { text } = await readJson(response);
  assert.equal(JSON.stringify(body), snapshot, 'request body must not be mutated');
  assertNoLeak(text, ['attempt-secret-id', OTHER_ID]);

  const input = { kind: 'callback', contact_id: CONTACT_ID, note: 'Synthetic note' };
  const inputSnapshot = JSON.stringify(input);
  const client = makeRpcClient();
  const store = createSupabaseFollowupsStore(client);
  await store.createFollowup('actor-1', input);
  assert.equal(JSON.stringify(input), inputSnapshot, 'store input must not be mutated');
  await store.recordCallbackResult('actor-1', {
    followup_id: FOLLOWUP_ID,
    connected: true,
  });
  assert.deepEqual(client.rpcCalls.length, 2);
});

// ---------------------------------------------------------------------------
// Static source assertions: thin Deno entries
// ---------------------------------------------------------------------------

const ENTRIES = [
  {
    file: 'supabase/functions/followups-create/index.ts',
    name: 'followups-create',
    handlerName: 'createFollowupsCreateHandler',
    requirements: ['FOLLOW-05', 'FOLLOW-08'],
    envNames: ['SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_URL'],
    envAccessCount: 2,
  },
  {
    file: 'supabase/functions/followups-update/index.ts',
    name: 'followups-update',
    handlerName: 'createFollowupsUpdateHandler',
    requirements: ['FOLLOW-04', 'FOLLOW-05', 'FOLLOW-06'],
    envNames: ['SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_URL'],
    envAccessCount: 2,
  },
  {
    file: 'supabase/functions/followups-call/index.ts',
    name: 'followups-call',
    handlerName: 'createFollowupsCallHandler',
    requirements: ['FOLLOW-05', 'FOLLOW-07', 'FOLLOW-08'],
    envNames: ['SARVAM_API_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_URL'],
    envAccessCount: 3,
  },
];

const ALL_ENTRY_HANDLER_NAMES = ENTRIES.map((entry) => entry.handlerName);

const ENTRY_FORBIDDEN_PATTERNS = [
  'console.',
  'process.env',
  'fetch(',
  'verifyJwt',
  'supabase.auth.getUser',
  '.from(',
  '.rpc(',
  '.insert(',
  '.update(',
  '.delete(',
  '.upsert(',
  '.env.local',
  'require(',
  'import(',
  'JSON.parse',
  'request.json',
  'readJsonBody',
  'createSarvamOutboundPort',
  'Date.now',
  'new Response(',
];

function entryEnvReads(source) {
  return [...source.matchAll(/Deno\.env\.get\('([^']+)'\)/g)]
    .map((match) => match[1])
    .sort();
}

test('29. all three followups entries are thin, pinned, OPTIONS-aware and wired to the tested handlers', () => {
  for (const entry of ENTRIES) {
    assert.ok(existsSync(path.join(root, entry.file)), `${entry.name} entry must exist`);
    const source = read(entry.file);

    // Pinned supabase-js import only.
    assert.ok(
      source.includes("import { createClient } from 'npm:@supabase/supabase-js@2.120.1';"),
      `${entry.name} imports pinned createClient`,
    );
    const versions = [...source.matchAll(/npm:@supabase\/supabase-js@([^']+)/g)].map(
      (match) => match[1],
    );
    assert.deepEqual(versions, ['2.120.1'], `${entry.name} imports only the pinned version`);
    assert.ok(!/supabase-js@3/.test(source), `${entry.name} must not use supabase-js v3`);
    assert.ok(
      !/npm:@supabase\/supabase-js@[^'\s]*next/.test(source),
      `${entry.name} must not use a pre-release next supabase-js`,
    );

    // Handler + adapter imports.
    assert.ok(
      source.includes(
        `import { ${entry.handlerName} } from '../_shared/followups-handlers.ts';`,
      ),
      `${entry.name} imports ${entry.handlerName}`,
    );
    assert.ok(
      source.includes(
        "import { createSupabaseDashboardAuth } from '../_shared/dashboard-auth-supabase.ts';",
      ),
      `${entry.name} imports createSupabaseDashboardAuth`,
    );
    assert.ok(
      source.includes(
        "import { createSupabaseFollowupsStore } from '../_shared/followups-store-supabase.ts';",
      ),
      `${entry.name} imports createSupabaseFollowupsStore`,
    );

    for (const other of ALL_ENTRY_HANDLER_NAMES) {
      if (other === entry.handlerName) continue;
      assert.ok(!source.includes(other), `${entry.name} must not reference ${other}`);
    }

    // Env allowlist.
    assert.deepEqual(
      entryEnvReads(source),
      entry.envNames,
      `${entry.name} reads only the allowlisted env names`,
    );
    assert.equal(
      (source.match(/Deno\.env\b/g) ?? []).length,
      entry.envAccessCount,
      `${entry.name} has the exact expected Deno.env access count`,
    );
    for (const envName of entry.envNames) {
      assert.ok(
        source.includes(`Deno.env.get('${envName}')`),
        `${entry.name} reads ${envName}`,
      );
    }
    if (entry.name === 'followups-call') {
      assert.ok(
        source.includes("const sarvamApiKey = Deno.env.get('SARVAM_API_KEY') ?? '';"),
        'followups-call treats SARVAM_API_KEY as optional with empty fallback',
      );
    } else {
      assert.ok(
        !source.includes('SARVAM_API_KEY'),
        `${entry.name} must not read or mention SARVAM_API_KEY`,
      );
    }

    // Guard condition must not reference the optional Sarvam key and must be
    // driven only by the Supabase env names.
    const misconfiguredCallIndex = source.indexOf('Deno.serve((req) => misconfiguredResponse(req))');
    assert.ok(misconfiguredCallIndex > 0, `${entry.name} misconfigured serve exists`);
    const ifStart = source.lastIndexOf('if (', misconfiguredCallIndex);
    assert.ok(ifStart > 0, `${entry.name} misconfigured if exists`);
    const guardCondition = source.slice(ifStart, misconfiguredCallIndex);
    for (const envName of ['supabaseUrl', 'serviceRoleKey']) {
      assert.ok(guardCondition.includes(envName), `${entry.name} guard checks ${envName}`);
    }
    if (entry.name === 'followups-call') {
      assert.ok(
        !guardCondition.includes('sarvamApiKey') && !guardCondition.includes('SARVAM_API_KEY'),
        'followups-call blank SARVAM_API_KEY is not a hard misconfiguration',
      );
    }

    // Thin/secret-free entry hygiene.
    for (const forbidden of ENTRY_FORBIDDEN_PATTERNS) {
      if (forbidden === 'new Response(') continue; // the guard has the single Response construction
      if (
        entry.name === 'followups-call' &&
        (forbidden === 'createSarvamOutboundPort' || forbidden === 'Date.now')
      ) {
        continue; // followups-call is the only entry wiring the outbound port and clock
      }
      assert.ok(
        !source.includes(forbidden),
        `${entry.name} must not contain ${forbidden}`,
      );
    }
    assert.equal(
      (source.match(/new Response\(/g) ?? []).length,
      1,
      `${entry.name} has exactly one Response construction (the guard)`,
    );
    assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(source), `${entry.name} no sk_ literal`);
    assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(source), `${entry.name} no whsec_ literal`);
    assert.ok(
      !/Bearer\s+[A-Za-z0-9._-]{10,}/.test(source),
      `${entry.name} no bearer token literal`,
    );
    assert.ok(!source.includes('${'), `${entry.name} must not use string interpolation`);

    // Header docs.
    assert.ok(source.includes('--no-verify-jwt'), `${entry.name} documents --no-verify-jwt`);
    assert.ok(source.includes('Authorization'), `${entry.name} documents Authorization header`);
    assert.ok(source.includes('Bearer'), `${entry.name} documents Bearer token`);
    assert.ok(source.includes('active profile'), `${entry.name} documents active profile check`);
    assert.ok(source.includes('getUser'), `${entry.name} documents Supabase Auth getUser`);
    assert.ok(
      source.includes(`Route: POST /functions/v1/${entry.name}`),
      `${entry.name} documents its route`,
    );
    assert.ok(source.includes('invokeDashboardFunction'), `${entry.name} documents browser invoke`);
    assert.ok(source.includes('publishable apikey'), `${entry.name} documents apikey header`);
    for (const requirement of entry.requirements) {
      assert.ok(
        source.includes(requirement),
        `${entry.name} links requirement ${requirement}`,
      );
    }
    assert.ok(
      /never logged, echoed, interpolated or placed in\s+\*\s*responses/.test(source),
      `${entry.name} documents secrets/env handling`,
    );

    // OPTIONS-aware misconfigured guard.
    assert.ok(
      source.includes("JSON.stringify({ ok: false, error: 'server_misconfigured' })"),
      `${entry.name} guard returns the constant misconfigured body`,
    );
    assert.ok(source.includes('status: 204'), `${entry.name} guard returns 204 for OPTIONS`);
    assert.ok(source.includes('status: 500'), `${entry.name} guard returns 500 for misconfigured requests`);
    assert.ok(
      source.includes('Deno.serve((req) => misconfiguredResponse(req))'),
      `${entry.name} serves the constant guard when misconfigured`,
    );
    assert.ok(
      source.includes('Deno.serve((req) => handler(req))'),
      `${entry.name} delegates requests to the handler`,
    );
    assert.ok(source.includes("req.method === 'OPTIONS'"), `${entry.name} guard handles OPTIONS`);
    assert.ok(
      source.includes("'access-control-allow-origin': '*'"),
      `${entry.name} guard sets allow-origin`,
    );
    assert.ok(
      source.includes("'access-control-allow-methods': 'POST, OPTIONS'"),
      `${entry.name} guard sets allow-methods`,
    );
    assert.ok(
      source.includes("'access-control-allow-headers': 'authorization, apikey, content-type'"),
      `${entry.name} guard sets allow-headers`,
    );
    assert.ok(
      source.includes("'content-type': 'application/json'"),
      `${entry.name} guard sets JSON content type`,
    );
    const guardLine = source
      .split(/\r?\n/)
      .find((line) => line.includes("error: 'server_misconfigured'"));
    assert.ok(guardLine, `${entry.name} guard line exists`);
    for (const envName of ['supabaseUrl', 'serviceRoleKey', 'sarvamApiKey']) {
      assert.ok(!guardLine.includes(envName), `${entry.name} guard line must not reference ${envName}`);
    }
    const responseLine = source
      .split(/\r?\n/)
      .find((line) => line.includes('new Response('));
    assert.ok(responseLine, `${entry.name} response line exists`);
    for (const envName of ['supabaseUrl', 'serviceRoleKey', 'sarvamApiKey']) {
      assert.ok(!responseLine.includes(envName), `${entry.name} response line must not reference ${envName}`);
    }

    // Client + handler wiring.
    assert.ok(
      source.includes("const supabaseUrl = Deno.env.get('SUPABASE_URL');"),
      `${entry.name} reads SUPABASE_URL`,
    );
    assert.ok(
      source.includes("const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');"),
      `${entry.name} reads SUPABASE_SERVICE_ROLE_KEY`,
    );
    assert.ok(
      source.includes('createClient(supabaseUrl, serviceRoleKey, {'),
      `${entry.name} creates the service client from env names only`,
    );
    assert.ok(source.includes('persistSession: false'), `${entry.name} disables session persistence`);
    assert.ok(source.includes('autoRefreshToken: false'), `${entry.name} disables auto refresh`);
    assert.ok(
      source.includes('auth: createSupabaseDashboardAuth(client)'),
      `${entry.name} wires the Supabase auth adapter`,
    );
    assert.ok(
      source.includes('store: createSupabaseFollowupsStore(client)'),
      `${entry.name} wires the Supabase followups store adapter`,
    );
    assert.ok(
      source.includes(`const handler = ${entry.handlerName}({`),
      `${entry.name} creates its matching handler with injected adapters`,
    );

    if (entry.name === 'followups-call') {
      assert.ok(
        source.includes("import { createSarvamOutboundPort } from '../_shared/outbound-sarvam.ts';"),
        'followups-call imports createSarvamOutboundPort',
      );
      assert.ok(
        source.includes('outbound: createSarvamOutboundPort({ apiKey: sarvamApiKey })'),
        'followups-call wires the outbound port with the optional API key',
      );
      assert.ok(
        source.includes('now: () => Date.now()'),
        'followups-call injects the clock for retry planning',
      );
    } else {
      assert.ok(
        !source.includes('outbound-sarvam.ts'),
        `${entry.name} must not import the outbound provider module`,
      );
    }
  }
});

test('30. static guard behavior contract: OPTIONS 204 CORS and constant 500 JSON with allow-origin', () => {
  for (const entry of ENTRIES) {
    const source = read(entry.file);
    assert.ok(
      source.includes('const preflight = Boolean(req && req.method === \'OPTIONS\');'),
      `${entry.name} tests OPTIONS explicitly`,
    );
    assert.ok(
      source.includes(
        "preflight ? null : JSON.stringify({ ok: false, error: 'server_misconfigured' })",
      ),
      `${entry.name} guard returns null body for OPTIONS and constant JSON otherwise`,
    );
    assert.ok(
      source.includes("'access-control-allow-origin': '*'"),
      `${entry.name} both guard responses set allow-origin`,
    );
    // Guard body is a literal with no interpolation or env references.
    const guardBodyStart = source.indexOf("JSON.stringify({ ok: false, error: 'server_misconfigured' })");
    const guardBody = source.slice(guardBodyStart, guardBodyStart + 80);
    assert.ok(!guardBody.includes('${'), `${entry.name} guard body not interpolated`);
    assert.ok(
      !guardBody.includes('supabaseUrl') && !guardBody.includes('serviceRoleKey'),
      `${entry.name} guard body contains no env values`,
    );
  }
});

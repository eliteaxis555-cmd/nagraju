// Zero-dependency tests for the Phase 7 transfer-sync handler, store adapter
// and thin browser-facing Edge entry (FOLLOW-02, PIPE-03, PRIV-04, SEC-03,
// T-7-19..T-7-21).
// Run with: node --test tests/phase7-transfer-sync.test.mjs
//
// Fake auth/store/analytics/clock, Request/Response only; no network,
// database, credentials or env-file reads. Synthetic `+9190000000xx` phones,
// tokens and fixed UUIDs only.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createTransferSyncHandler } from '../supabase/functions/_shared/transfer-sync-handler.ts';
import { createSupabaseTransferSyncStore } from '../supabase/functions/_shared/transfer-sync-store-supabase.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const HANDLER_PATH = 'supabase/functions/_shared/transfer-sync-handler.ts';
const STORE_PATH = 'supabase/functions/_shared/transfer-sync-store-supabase.ts';
const ENTRY_PATH = 'supabase/functions/transfer-sync/index.ts';

const TOKEN = 'synthetic-transfer-token-0001';
const USER_ID = '00000000-0000-4000-8000-000000000801';
const NOW_MS = Date.parse('2026-12-21T04:00:00.000Z'); // Monday 09:30 IST
const NOW_ISO = '2026-12-21T04:00:00.000Z';
const PHONE = '+919000000081';
const SECRET = 'synthetic-sarvam-analytics-key-0001';

const SYNC_CONFIG = {
  ok: true,
  configured: true,
  orgId: 'synthetic-org',
  workspaceId: 'synthetic-workspace',
  appId: 'synthetic-app',
};

const CALL_ID_1 = '00000000-0000-4000-8000-000000000811';
const CALL_ID_2 = '00000000-0000-4000-8000-000000000812';
const CALL_ID_3 = '00000000-0000-4000-8000-000000000813';
const CALL_ID_4 = '00000000-0000-4000-8000-000000000814';
const CALL_ID_5 = '00000000-0000-4000-8000-000000000815';
const INT_1 = '20261221/synthetic-int-1';
const INT_2 = '20261221/synthetic-int-2';
const INT_3 = '20261221/synthetic-int-3';
const INT_4 = '20261221/synthetic-int-4';

function makeRequest({ method = 'POST', headers, body } = {}) {
  const finalHeaders =
    headers !== undefined
      ? headers
      : { authorization: 'Bearer ' + TOKEN, 'content-type': 'application/json' };
  const init = { method, headers: finalHeaders };
  if (method !== 'GET' && method !== 'HEAD' && body !== undefined) {
    init.body = typeof body === 'string' ? body : JSON.stringify(body);
  }
  return new Request('https://example.test/functions/v1/transfer-sync', init);
}

async function readJson(response) {
  const text = await response.text();
  return { text, body: JSON.parse(text) };
}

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
      if (options.verifyThrows) throw new Error('verify boom ' + TOKEN + ' ' + PHONE);
      if (options.verifyNull) return null;
      if (options.verifyResult !== undefined) return options.verifyResult;
      const id = profile && typeof profile.id === 'string' ? profile.id : USER_ID;
      return { id };
    },
    async loadProfile(userId) {
      calls.push({ op: 'loadProfile', userId });
      if (options.profileThrows) throw new Error('profile boom ' + TOKEN + ' ' + PHONE);
      if (profile === null) return null;
      if (options.profileRaw !== undefined) return options.profileRaw;
      return profile;
    },
  };
}

function makeStore(overrides = {}) {
  const calls = [];
  const defaults = {
    getSyncConfig: async () => ({ ...SYNC_CONFIG }),
    listTransferredCallsInWindow: async () => ({ ok: true, calls: [] }),
    applyTransferEnrichment: async () => ({
      ok: true,
      data: { ok: true, changed: true },
    }),
  };
  const store = {};
  for (const method of Object.keys(defaults)) {
    store[method] = async (...args) => {
      calls.push({ method, args });
      const override = overrides[method];
      if (typeof override === 'function') return override(...args);
      if (override instanceof Error) throw override;
      if (override !== undefined) return override;
      return defaults[method](...args);
    };
  }
  return { store, calls };
}

function makeAnalytics(options = {}) {
  const calls = [];
  const analytics = {
    available: options.available === undefined ? true : options.available,
    async listInteractions(input) {
      calls.push({ method: 'listInteractions', input });
      if (options.throws) throw new Error('analytics boom ' + SECRET + ' ' + PHONE);
      if (typeof options.listInteractions === 'function') {
        return options.listInteractions(input);
      }
      if (options.listInteractions !== undefined) return options.listInteractions;
      return { ok: true, interactions: [] };
    },
  };
  return { analytics, calls };
}

function handlerFor({ auth, store, analytics, now = () => NOW_MS } = {}) {
  return createTransferSyncHandler({ auth, store, analytics, now });
}

function assertNoSensitive(text) {
  for (const forbidden of [
    TOKEN,
    SECRET,
    PHONE,
    INT_1,
    INT_2,
    INT_3,
    INT_4,
    'synthetic transcript',
    'Synthetic Caller',
    'user_contact',
    'verify boom',
    'profile boom',
    'analytics boom',
  ]) {
    assert.ok(!text.includes(forbidden), 'response leaked ' + forbidden);
  }
}

// ---------------------------------------------------------------------------
// Static source purity
// ---------------------------------------------------------------------------

test('1. transfer-sync handler is pure erasable TypeScript with injected auth/store/analytics/clock', () => {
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

  assert.ok(source.includes("from './dashboard-auth.ts'"), 'imports dashboard-auth helpers');
  for (const helper of [
    'authenticateDashboardRequest',
    'jsonResponse',
    'methodNotAllowed',
    'preflightResponse',
    'readJsonBody',
  ]) {
    assert.ok(source.includes(helper), 'uses auth helper ' + helper);
  }
  assert.ok(source.includes("from './followups-rules.ts'"), 'imports followups-rules');
  assert.ok(source.includes('validateTransferSyncInput'), 'uses transfer sync validator');
  assert.ok(source.includes('mapFollowupFailure'), 'uses followup failure mapper');
  assert.ok(source.includes("from './transfer-analytics.ts'"), 'imports transfer analytics parser');
  assert.ok(source.includes('parseTransferEnrichment'), 'uses parseTransferEnrichment');

  assert.ok(source.includes('export interface TransferSyncStore'), 'exports TransferSyncStore');
  assert.ok(source.includes('export interface AnalyticsPort'), 'exports AnalyticsPort');
  assert.ok(
    source.includes('export function createTransferSyncHandler('),
    'exports createTransferSyncHandler',
  );
  assert.ok(source.includes("roles: ['admin', 'manager']"), 'roles restricted to admin/manager');
  assert.ok(source.includes("preflightResponse(['POST'])"), 'OPTIONS uses preflightResponse POST');
  assert.ok(source.includes('readJsonBody(request)'), 'reads body through capped helper');
  assert.ok(source.includes('parseTransferEnrichment(interaction)'), 'parses enrichment');
  assert.ok(source.includes("'analytics'"), 'passes analytics source');
  assert.ok(source.includes('provider_not_configured'), 'handles provider_not_configured');
  assert.ok(source.includes('provider_error'), 'handles provider_error');

  const optionsIdx = source.indexOf("request.method === 'OPTIONS'");
  const preflightIdx = source.indexOf("preflightResponse(['POST'])");
  const notAllowedIdx = source.indexOf("methodNotAllowed(['POST'])");
  const authIdx = source.indexOf('authenticateDashboardRequest(');
  const bodyIdx = source.indexOf('readJsonBody(request)');
  const validateIdx = source.indexOf('validateTransferSyncInput(');
  const analyticsCheckIdx = source.indexOf('analytics.available === true');
  const configIdx = source.indexOf('await store.getSyncConfig()');
  assert.ok(optionsIdx > 0 && preflightIdx > optionsIdx, 'OPTIONS before 405');
  assert.ok(notAllowedIdx > preflightIdx, 'preflight before 405');
  assert.ok(authIdx > notAllowedIdx, 'auth before body');
  assert.ok(bodyIdx > authIdx, 'body after auth');
  assert.ok(validateIdx > bodyIdx, 'validation after body');
  assert.ok(analyticsCheckIdx > validateIdx, 'analytics check after validation');
  assert.ok(configIdx > analyticsCheckIdx, 'config read after analytics availability check');
});

test('2. transfer-sync store adapter is a pure injected-client wrapper with allowlisted reads and enrichment RPC', () => {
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
    'sk_',
    'api_key',
  ]) {
    assert.ok(!source.includes(forbidden), 'store must not contain ' + forbidden);
  }
  assert.ok(!source.includes('${'), 'store must not use string interpolation');
  assert.ok(
    source.includes('export function createSupabaseTransferSyncStore('),
    'exports createSupabaseTransferSyncStore',
  );
  assert.ok(source.includes('apply_transfer_enrichment'), 'calls apply_transfer_enrichment RPC');
  assert.ok(source.includes("from('settings')"), 'reads settings table');
  assert.ok(source.includes("from('agents')"), 'reads agents table');
  assert.ok(source.includes("from('calls')"), 'reads calls table');
  assert.ok(source.includes("'sarvam_org_id,sarvam_workspace_id'"), 'allowlisted settings columns');
  assert.ok(source.includes("'sarvam_app_id'"), 'allowlisted agent column');
  assert.ok(source.includes("'id,interaction_id'"), 'allowlisted call columns');
  assert.ok(source.includes('{ ascending: false, nullsFirst: false }'), 'orders agent version desc');
  assert.ok(source.includes('{ ascending: true }'), 'orders calls started_at asc');
  assert.ok(source.includes('500'), 'limits transferred calls window to 500');
});

test('3. transfer-sync entry documents route/FOLLOW-02/role auth and stays thin with optional SARVAM_API_KEY', () => {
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

  for (const importLine of [
    "import { createSupabaseDashboardAuth } from '../_shared/dashboard-auth-supabase.ts';",
    "import { createSupabaseTransferSyncStore } from '../_shared/transfer-sync-store-supabase.ts';",
    "import { createTransferSyncHandler } from '../_shared/transfer-sync-handler.ts';",
    "import { createSarvamAnalyticsPort } from '../_shared/transfer-analytics.ts';",
  ]) {
    assert.ok(source.includes(importLine), 'imports ' + importLine);
  }
  assert.ok(source.includes('auth: createSupabaseDashboardAuth(client)'), 'wires auth adapter');
  assert.ok(source.includes('store: createSupabaseTransferSyncStore(client)'), 'wires store adapter');
  assert.ok(
    source.includes('analytics: createSarvamAnalyticsPort({ apiKey: sarvamApiKey })'),
    'wires analytics port',
  );
  assert.ok(source.includes('now: () => Date.now()'), 'passes injected now');
  assert.ok(source.includes('createTransferSyncHandler({'), 'wires handler');
  assert.ok(source.includes('createClient(supabaseUrl, serviceRoleKey, {'), 'creates service client');
  assert.ok(source.includes('persistSession: false'), 'disables session persistence');
  assert.ok(source.includes('autoRefreshToken: false'), 'disables token refresh');
  assert.ok(source.includes('Deno.serve((req) => handler(req))'), 'delegates to handler');

  assert.ok(source.includes('Route: POST /functions/v1/transfer-sync'), 'documents route');
  assert.ok(source.includes('FOLLOW-02'), 'links FOLLOW-02');
  assert.ok(source.includes('--no-verify-jwt'), 'documents --no-verify-jwt');
  assert.ok(source.includes('Authorization'), 'documents Authorization header');
  assert.ok(source.includes('Bearer'), 'documents Bearer token');
  assert.ok(source.includes('admin and manager'), 'documents admin/manager role restriction');
  assert.ok(source.includes('active profile'), 'documents active profile check');
  assert.ok(source.includes('invokeDashboardFunction'), 'documents browser invoke helper');
  assert.ok(source.includes('human_override'), 'documents staff override preservation');
  assert.ok(source.includes('provider_not_configured'), 'documents honest blank-key result');
  assert.ok(source.includes('SARVAM_API_KEY'), 'documents optional Sarvam key');
});

test('4. transfer-sync entry has OPTIONS-aware misconfigured guard, exact env reads and no forbidden surface', () => {
  const source = read(ENTRY_PATH);

  const envNames = [...source.matchAll(/Deno\.env\.get\('([^']+)'\)/g)]
    .map((match) => match[1])
    .sort();
  assert.deepEqual(envNames, [
    'SARVAM_API_KEY',
    'SUPABASE_SERVICE_ROLE_KEY',
    'SUPABASE_URL',
  ]);
  assert.equal((source.match(/Deno\.env\b/g) ?? []).length, 3);
  assert.ok(source.includes("const supabaseUrl = Deno.env.get('SUPABASE_URL');"));
  assert.ok(source.includes("const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');"));
  assert.ok(source.includes("const sarvamApiKey = Deno.env.get('SARVAM_API_KEY') ?? '';"));
  assert.ok(source.includes('typeof supabaseUrl !== \'string\''), 'guards missing Supabase URL');
  assert.ok(source.includes('typeof serviceRoleKey !== \'string\''), 'guards missing service role key');
  const guardIfStart = source.indexOf('if (\n  typeof supabaseUrl');
  const guardIfEnd = source.indexOf(') {\n  Deno.serve((req) => misconfiguredResponse(req));');
  assert.ok(guardIfStart > 0 && guardIfEnd > guardIfStart, 'misconfigured guard block exists');
  const guardCondition = source.slice(guardIfStart, guardIfEnd);
  assert.ok(!guardCondition.includes('sarvamApiKey'), 'blank SARVAM_API_KEY is not a misconfiguration');
  assert.ok(!guardCondition.includes('SARVAM_API_KEY'), 'blank SARVAM_API_KEY is not a misconfiguration');

  assert.ok(
    source.includes("JSON.stringify({ ok: false, error: 'server_misconfigured' })"),
    'guard returns constant misconfigured body',
  );
  assert.ok(source.includes('status: 500'), 'non-OPTIONS guard status 500');
  assert.ok(source.includes('status: 204'), 'OPTIONS guard status 204');
  assert.ok(source.includes("'content-type': 'application/json'"), 'JSON content-type header');
  assert.equal((source.match(/new Response\(/g) ?? []).length, 1, 'one Response construction');
  assert.ok(source.includes("req.method === 'OPTIONS'"), 'guard handles OPTIONS');
  assert.ok(source.includes("'access-control-allow-origin': '*'"), 'guard sets allow-origin');
  assert.ok(
    source.includes("'access-control-allow-methods': 'POST, OPTIONS'"),
    'guard sets allow-methods',
  );
  assert.ok(
    source.includes("'access-control-allow-headers': 'authorization, apikey, content-type'"),
    'guard sets allow-headers',
  );
  assert.ok(
    source.includes('Deno.serve((req) => misconfiguredResponse(req))'),
    'serves guard when misconfigured',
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
    'validateTransferSyncInput',
    'parseTransferEnrichment',
    'apply_transfer_enrichment',
  ]) {
    assert.ok(!source.includes(forbidden), 'entry must not contain ' + forbidden);
  }
  assert.ok(!source.includes('${'), 'entry must not interpolate strings');
  assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(source), 'no sk_ literal');
  assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(source), 'no whsec_ literal');
  assert.ok(!/Bearer\s+[A-Za-z0-9._-]{10,}/.test(source), 'no bearer literal');
});

// ---------------------------------------------------------------------------
// Preflight, method, auth and role matrix
// ---------------------------------------------------------------------------

test('5. OPTIONS returns 204 exact CORS preflight with zero auth/store/analytics calls', async () => {
  const auth = makeAuth();
  const { store, calls: storeCalls } = makeStore();
  const { analytics, calls: analyticsCalls } = makeAnalytics();
  const handler = handlerFor({ auth, store, analytics });
  const response = await handler(makeRequest({ method: 'OPTIONS', headers: {} }));
  assert.equal(response.status, 204);
  assert.equal(response.headers.get('access-control-allow-origin'), '*');
  assert.equal(response.headers.get('access-control-allow-methods'), 'POST, OPTIONS');
  assert.equal(
    response.headers.get('access-control-allow-headers'),
    'authorization, apikey, content-type',
  );
  assert.equal(await response.text(), '');
  assert.equal(auth.calls.length, 0);
  assert.equal(storeCalls.length, 0);
  assert.equal(analyticsCalls.length, 0);
});

test('6. non-POST returns 405 method_not_allowed with Allow POST and zero calls', async () => {
  for (const method of ['GET', 'PUT', 'PATCH', 'DELETE']) {
    const auth = makeAuth();
    const { store, calls: storeCalls } = makeStore();
    const { analytics, calls: analyticsCalls } = makeAnalytics();
    const handler = handlerFor({ auth, store, analytics });
    const response = await handler(makeRequest({ method, body: { days: 1 } }));
    const { body } = await readJson(response);
    assert.equal(response.status, 405, method);
    assert.equal(response.headers.get('allow'), 'POST', method);
    assert.equal(response.headers.get('access-control-allow-origin'), '*', method);
    assert.deepEqual(body, { ok: false, error: 'method_not_allowed' }, method);
    assert.equal(auth.calls.length, 0, method);
    assert.equal(storeCalls.length, 0, method);
    assert.equal(analyticsCalls.length, 0, method);
  }
});

test('7. auth failures return 401/403 before body parsing with zero store/analytics calls and no token leak', async () => {
  const cases = [
    {
      label: 'missing authorization header',
      authOptions: {},
      headers: { 'content-type': 'application/json' },
      status: 401,
      error: 'unauthorized',
      authCalls: 0,
    },
    {
      label: 'non-bearer authorization header',
      authOptions: {},
      headers: { authorization: 'Basic abc', 'content-type': 'application/json' },
      status: 401,
      error: 'unauthorized',
      authCalls: 0,
    },
    {
      label: 'verify null',
      authOptions: { verifyNull: true },
      headers: undefined,
      status: 401,
      error: 'unauthorized',
      authCalls: 1,
    },
    {
      label: 'verify throws',
      authOptions: { verifyThrows: true },
      headers: undefined,
      status: 401,
      error: 'unauthorized',
      authCalls: 1,
    },
    {
      label: 'profile null',
      authOptions: { profile: null },
      headers: undefined,
      status: 403,
      error: 'forbidden',
      authCalls: 2,
    },
    {
      label: 'profile throws',
      authOptions: { profileThrows: true },
      headers: undefined,
      status: 403,
      error: 'forbidden',
      authCalls: 2,
    },
    {
      label: 'inactive profile',
      authOptions: { profile: { id: USER_ID, role: 'admin', active: false } },
      headers: undefined,
      status: 403,
      error: 'forbidden',
      authCalls: 2,
    },
    {
      label: 'unknown role',
      authOptions: { profile: { id: USER_ID, role: 'superuser', active: true } },
      headers: undefined,
      status: 403,
      error: 'forbidden',
      authCalls: 2,
    },
    {
      label: 'agent role',
      authOptions: { profile: { id: USER_ID, role: 'agent', active: true } },
      headers: undefined,
      status: 403,
      error: 'forbidden',
      authCalls: 2,
    },
    {
      label: 'viewer role',
      authOptions: { profile: { id: USER_ID, role: 'viewer', active: true } },
      headers: undefined,
      status: 403,
      error: 'forbidden',
      authCalls: 2,
    },
  ];

  for (const c of cases) {
    const auth = makeAuth(c.authOptions);
    const { store, calls: storeCalls } = makeStore();
    const { analytics, calls: analyticsCalls } = makeAnalytics();
    const handler = handlerFor({ auth, store, analytics });
    const response = await handler(makeRequest({ body: '{not-json', headers: c.headers }));
    const { text, body } = await readJson(response);
    assert.equal(response.status, c.status, c.label);
    assert.equal(response.headers.get('access-control-allow-origin'), '*', c.label);
    assert.deepEqual(body, { ok: false, error: c.error }, c.label);
    assert.equal(auth.calls.length, c.authCalls, c.label);
    assert.equal(storeCalls.length, 0, c.label);
    assert.equal(analyticsCalls.length, 0, c.label);
    assertNoSensitive(text);
    assert.ok(!text.includes('not-json'), c.label + ' body leak');
  }
});

test('8. role matrix: admin and manager allowed; agent and viewer 403 with zero store/analytics calls', async () => {
  for (const role of ['admin', 'manager', 'agent', 'viewer']) {
    const auth = makeAuth({ profile: { id: USER_ID, role, active: true } });
    const { store, calls: storeCalls } = makeStore();
    const { analytics, calls: analyticsCalls } = makeAnalytics();
    const handler = handlerFor({ auth, store, analytics });
    const response = await handler(makeRequest({ body: {} }));
    const { text, body } = await readJson(response);
    if (role === 'admin' || role === 'manager') {
      assert.equal(response.status, 200, role);
      assert.equal(body.ok, true, role);
      assert.deepEqual(auth.calls, [
        { op: 'verifyAccessToken', token: TOKEN },
        { op: 'loadProfile', userId: USER_ID },
      ], role);
      assert.equal(storeCalls.length, 2, role);
      assert.equal(analyticsCalls.length, 1, role);
    } else {
      assert.equal(response.status, 403, role);
      assert.deepEqual(body, { ok: false, error: 'forbidden' }, role);
      assert.equal(storeCalls.length, 0, role);
      assert.equal(analyticsCalls.length, 0, role);
    }
    assertNoSensitive(text);
  }
});

// ---------------------------------------------------------------------------
// Body parsing and validation
// ---------------------------------------------------------------------------

test('9. malformed, non-object and oversize bodies map to 400/413 with zero store/analytics calls', async () => {
  const cases = [
    { label: 'malformed json', body: '{not-json', status: 400, error: 'invalid_json' },
    { label: 'array body', body: JSON.stringify([1, 2]), status: 400, error: 'invalid_json' },
    { label: 'null body', body: 'null', status: 400, error: 'invalid_json' },
    { label: 'string body', body: JSON.stringify('text'), status: 400, error: 'invalid_json' },
    {
      label: 'oversize body',
      body: JSON.stringify({ days: 1, pad: 'x'.repeat(65536) }),
      status: 413,
      error: 'payload_too_large',
    },
  ];
  for (const c of cases) {
    const auth = makeAuth();
    const { store, calls: storeCalls } = makeStore();
    const { analytics, calls: analyticsCalls } = makeAnalytics();
    const handler = handlerFor({ auth, store, analytics });
    const response = await handler(makeRequest({ body: c.body }));
    const { text, body } = await readJson(response);
    assert.equal(response.status, c.status, c.label);
    assert.equal(response.headers.get('access-control-allow-origin'), '*', c.label);
    assert.deepEqual(body, { ok: false, error: c.error }, c.label);
    assert.equal(storeCalls.length, 0, c.label);
    assert.equal(analyticsCalls.length, 0, c.label);
    assert.ok(!text.includes('{not-json'), c.label + ' raw body leak');
    assert.ok(!text.includes('xxxx'), c.label + ' raw oversize leak');
    assertNoSensitive(text);
  }
});

test('10. validateTransferSyncInput accepts optional days 1..7 default 1 and rejects unknown keys/bounds with 400 invalid_request', async () => {
  const invalidBodies = [
    ['unknown key', { days: 1, extra: true }],
    ['days zero', { days: 0 }],
    ['days 8', { days: 8 }],
    ['days negative', { days: -1 }],
    ['days fractional', { days: 1.5 }],
    ['days string', { days: '1' }],
    ['days null', { days: null }],
    ['days boolean', { days: true }],
    ['__proto__ key', JSON.parse('{"days":1,"__proto__":{"polluted":true}}')],
  ];
  for (const [label, body] of invalidBodies) {
    const auth = makeAuth();
    const { store, calls: storeCalls } = makeStore();
    const { analytics, calls: analyticsCalls } = makeAnalytics();
    const handler = handlerFor({ auth, store, analytics });
    const response = await handler(makeRequest({ body }));
    const { text, body: responseBody } = await readJson(response);
    assert.equal(response.status, 400, label);
    assert.deepEqual(responseBody, { ok: false, error: 'invalid_request' }, label);
    assert.equal(storeCalls.length, 0, label);
    assert.equal(analyticsCalls.length, 0, label);
    assertNoSensitive(text);
  }

  // Validation happens before the analytics availability check.
  const unavailableHandler = handlerFor({
    auth: makeAuth(),
    store: makeStore().store,
    analytics: makeAnalytics({ available: false }).analytics,
  });
  const invalidOnUnavailable = await unavailableHandler(makeRequest({ body: { days: 8 } }));
  assert.equal(invalidOnUnavailable.status, 400);
  assert.deepEqual(await invalidOnUnavailable.json(), { ok: false, error: 'invalid_request' });

  const validCases = [
    ['empty object default 1', {}, 1],
    ['days 1', { days: 1 }, 1],
    ['days 3', { days: 3 }, 3],
    ['days 7', { days: 7 }, 7],
  ];
  for (const [label, body, days] of validCases) {
    const auth = makeAuth();
    const { store, calls: storeCalls } = makeStore();
    const { analytics, calls: analyticsCalls } = makeAnalytics();
    const handler = handlerFor({ auth, store, analytics });
    const response = await handler(makeRequest({ body }));
    const json = await response.json();
    assert.equal(response.status, 200, label);
    assert.equal(json.days, days, label);
    const expectedTo = new Date(NOW_MS).toISOString();
    const expectedFrom = new Date(NOW_MS - days * 86400000).toISOString();
    assert.equal(json.to, expectedTo, label);
    assert.equal(json.from, expectedFrom, label);
    assert.deepEqual(storeCalls[1].args, [expectedFrom, expectedTo], label);
    assert.deepEqual(analyticsCalls[0].input, {
      orgId: SYNC_CONFIG.orgId,
      workspaceId: SYNC_CONFIG.workspaceId,
      appId: SYNC_CONFIG.appId,
      from: expectedFrom,
      to: expectedTo,
      limit: 1000,
    }, label);
  }
});

// ---------------------------------------------------------------------------
// Provider and config honesty
// ---------------------------------------------------------------------------

test('11. analytics unavailable returns 409 provider_not_configured with zero store/analytics calls', async () => {
  const auth = makeAuth();
  const { store, calls: storeCalls } = makeStore();
  const { analytics, calls: analyticsCalls } = makeAnalytics({ available: false });
  const handler = handlerFor({ auth, store, analytics });
  const response = await handler(makeRequest({ body: {} }));
  const { text, body } = await readJson(response);
  assert.equal(response.status, 409);
  assert.equal(response.headers.get('access-control-allow-origin'), '*');
  assert.deepEqual(body, { ok: false, error: 'provider_not_configured' });
  assert.equal(storeCalls.length, 0);
  assert.equal(analyticsCalls.length, 0);
  assertNoSensitive(text);
});

test('12. sync config errors map safely; unconfigured config returns 409 with zero analytics calls', async () => {
  const errorCases = [
    { label: 'store_error', override: { ok: false, error: 'store_error' } },
    { label: 'raw unknown', override: { ok: false, error: 'raw db failure ' + TOKEN + ' ' + PHONE } },
    { label: 'invalid_rpc_response', override: { ok: false, error: 'invalid_rpc_response' } },
    { label: 'non-object', override: null },
    { label: 'missing ok', override: { configured: true } },
    {
      label: 'throw',
      override: async () => {
        throw new Error('config boom ' + TOKEN + ' ' + PHONE);
      },
    },
  ];
  for (const c of errorCases) {
    const auth = makeAuth();
    const { store, calls: storeCalls } = makeStore({ getSyncConfig: c.override });
    const { analytics, calls: analyticsCalls } = makeAnalytics();
    const handler = handlerFor({ auth, store, analytics });
    const response = await handler(makeRequest({ body: {} }));
    const { text, body } = await readJson(response);
    assert.equal(response.status, 500, c.label);
    assert.equal(response.headers.get('access-control-allow-origin'), '*', c.label);
    assert.deepEqual(body, { ok: false, error: 'internal_error' }, c.label);
    assert.equal(storeCalls.length, 1, c.label);
    assert.equal(analyticsCalls.length, 0, c.label);
    assertNoSensitive(text);
    assert.ok(!text.includes('raw db failure'), c.label + ' raw error leak');
  }

  for (const missing of [['appId'], ['orgId', 'workspaceId', 'appId']]) {
    const auth = makeAuth();
    const configResult = { ok: true, configured: false, missing };
    const { store, calls: storeCalls } = makeStore({ getSyncConfig: configResult });
    const { analytics, calls: analyticsCalls } = makeAnalytics();
    const handler = handlerFor({ auth, store, analytics });
    const response = await handler(makeRequest({ body: {} }));
    const { text, body } = await readJson(response);
    assert.equal(response.status, 409, missing.join(','));
    assert.deepEqual(body, { ok: false, error: 'provider_not_configured' });
    assert.equal(storeCalls.length, 1);
    assert.equal(analyticsCalls.length, 0);
    assertNoSensitive(text);
  }
});

// ---------------------------------------------------------------------------
// Enrichment mapping and counts
// ---------------------------------------------------------------------------

test('13. configured flow applies only matched forwarded_calls enrichment with connected/failing mapping and exact window args', async () => {
  const calls = [
    { id: CALL_ID_1, interaction_id: ' ' + INT_1 + ' ' },
    { id: CALL_ID_2, interaction_id: INT_2 },
  ];
  const interactions = [
    {
      interaction_id: INT_1,
      user_contact: PHONE,
      transcript: [{ role: 'user', en_text: 'synthetic transcript secret' }],
      forwarded_calls: [{ status: 'failed' }, { status: 'connected', destination: PHONE }],
    },
    {
      interaction_id: INT_2,
      forwarded_calls: [{ status: 'busy' }, { status: 'voicemail' }],
    },
    {
      interaction_id: '20261221/unmatched-extra',
      forwarded_calls: [{ status: 'connected' }],
    },
  ];
  const auth = makeAuth();
  const { store, calls: storeCalls } = makeStore({
    listTransferredCallsInWindow: { ok: true, calls },
    applyTransferEnrichment: async (callId, answered, status, source) => ({
      ok: true,
      data: {
        ok: true,
        changed: true,
        transfer_answered: answered,
        transfer_status: status,
        source,
        call_id: callId,
      },
    }),
  });
  const { analytics, calls: analyticsCalls } = makeAnalytics({
    listInteractions: { ok: true, interactions },
  });
  const handler = handlerFor({ auth, store, analytics, now: () => NOW_MS });
  const response = await handler(makeRequest({ body: { days: 3 } }));
  const { text, body } = await readJson(response);

  const expectedTo = new Date(NOW_MS).toISOString();
  const expectedFrom = new Date(NOW_MS - 3 * 86400000).toISOString();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('access-control-allow-origin'), '*');
  assert.deepEqual(body, {
    ok: true,
    from: expectedFrom,
    to: expectedTo,
    days: 3,
    calls_scanned: 2,
    interactions_scanned: 3,
    matched: 2,
    enriched: 2,
    unchanged: 0,
    human_override: 0,
    skipped: 0,
    failed: 0,
  });
  assertNoSensitive(text);
  for (const forbidden of ['unmatched-extra', 'forwarded_calls', 'transcript', 'synthetic-org', 'synthetic-workspace', 'synthetic-app']) {
    assert.ok(!text.includes(forbidden), 'response must not include ' + forbidden);
  }

  assert.deepEqual(storeCalls.map((call) => call.method), [
    'getSyncConfig',
    'listTransferredCallsInWindow',
    'applyTransferEnrichment',
    'applyTransferEnrichment',
  ]);
  assert.deepEqual(storeCalls[1].args, [expectedFrom, expectedTo]);
  assert.deepEqual(analyticsCalls, [
    {
      method: 'listInteractions',
      input: {
        orgId: SYNC_CONFIG.orgId,
        workspaceId: SYNC_CONFIG.workspaceId,
        appId: SYNC_CONFIG.appId,
        from: expectedFrom,
        to: expectedTo,
        limit: 1000,
      },
    },
  ]);
  assert.deepEqual(storeCalls[2].args, [CALL_ID_1, true, 'connected', 'analytics']);
  assert.deepEqual(storeCalls[3].args, [CALL_ID_2, false, 'voicemail', 'analytics']);
});

test('14. unmatched/null/missing-parse calls are skipped; only matched calls are applied', async () => {
  const calls = [
    { id: CALL_ID_1, interaction_id: INT_1 },
    { id: CALL_ID_2, interaction_id: INT_2 },
    { id: CALL_ID_3, interaction_id: null },
    { id: CALL_ID_4, interaction_id: '   ' },
    { id: CALL_ID_5, interaction_id: INT_4 },
  ];
  const interactions = [
    { interaction_id: INT_1, forwarded_calls: [{ status: 'no_answer' }] },
    { interaction_id: INT_2, forwarded_calls: [{ status: 'unexpected_status' }] },
    { interaction_id: INT_4 },
  ];
  const auth = makeAuth();
  const { store, calls: storeCalls } = makeStore({
    listTransferredCallsInWindow: { ok: true, calls },
    applyTransferEnrichment: { ok: true, data: { ok: true, changed: true } },
  });
  const { analytics } = makeAnalytics({ listInteractions: { ok: true, interactions } });
  const handler = handlerFor({ auth, store, analytics });
  const response = await handler(makeRequest({ body: {} }));
  const { text, body } = await readJson(response);
  assert.equal(response.status, 200);
  assert.equal(body.calls_scanned, 5);
  assert.equal(body.interactions_scanned, 3);
  assert.equal(body.matched, 1);
  assert.equal(body.enriched, 1);
  assert.equal(body.unchanged, 0);
  assert.equal(body.human_override, 0);
  assert.equal(body.skipped, 4);
  assert.equal(body.failed, 0);
  const applyCalls = storeCalls.filter((call) => call.method === 'applyTransferEnrichment');
  assert.equal(applyCalls.length, 1);
  assert.deepEqual(applyCalls[0].args, [CALL_ID_1, false, 'no_answer', 'analytics']);
  assertNoSensitive(text);
});

test('15. human_override, unchanged, RPC errors and throws are counted separately while the loop continues', async () => {
  const calls = [
    { id: CALL_ID_1, interaction_id: INT_1 },
    { id: CALL_ID_2, interaction_id: INT_2 },
    { id: CALL_ID_3, interaction_id: INT_3 },
    { id: CALL_ID_4, interaction_id: INT_4 },
    { id: CALL_ID_5, interaction_id: INT_1 },
  ];
  const interactions = [
    { interaction_id: INT_1, forwarded_calls: [{ status: 'connected' }] },
    { interaction_id: INT_2, forwarded_calls: [{ status: 'failed' }] },
    { interaction_id: INT_3, forwarded_calls: [{ status: 'busy' }] },
    { interaction_id: INT_4, forwarded_calls: [{ status: 'no_answer' }] },
  ];
  let applyIndex = 0;
  const auth = makeAuth();
  const { store, calls: storeCalls } = makeStore({
    listTransferredCallsInWindow: { ok: true, calls },
    applyTransferEnrichment: async () => {
      applyIndex += 1;
      if (applyIndex === 1) {
        return { ok: true, data: { ok: true, changed: true } };
      }
      if (applyIndex === 2) {
        return { ok: true, data: { ok: true, changed: false, reason: 'human_override' } };
      }
      if (applyIndex === 3) {
        return { ok: true, data: { ok: true, changed: false, reason: 'unchanged' } };
      }
      if (applyIndex === 4) {
        return { ok: false, error: 'call_not_transferred' };
      }
      throw new Error('apply boom ' + TOKEN + ' ' + PHONE);
    },
  });
  const { analytics } = makeAnalytics({ listInteractions: { ok: true, interactions } });
  const handler = handlerFor({ auth, store, analytics });
  const response = await handler(makeRequest({ body: {} }));
  const { text, body } = await readJson(response);
  assert.equal(response.status, 200);
  assert.deepEqual(body, {
    ok: true,
    from: '2026-12-20T04:00:00.000Z',
    to: NOW_ISO,
    days: 1,
    calls_scanned: 5,
    interactions_scanned: 4,
    matched: 5,
    enriched: 1,
    unchanged: 1,
    human_override: 1,
    skipped: 0,
    failed: 2,
  });
  assert.equal(storeCalls.filter((call) => call.method === 'applyTransferEnrichment').length, 5);
  assertNoSensitive(text);
});

test('16. analytics failure or malformed response returns 502 provider_error without raw leak and zero applies', async () => {
  const analyticsCases = [
    { label: 'provider error result', options: { listInteractions: { ok: false, error: 'provider_error' } } },
    { label: 'provider_not_configured result', options: { listInteractions: { ok: false, error: 'provider_not_configured' } } },
    { label: 'malformed interactions', options: { listInteractions: { ok: true, interactions: 'nope' } } },
    { label: 'null result', options: { listInteractions: null } },
    { label: 'throw', options: { throws: true } },
  ];
  for (const c of analyticsCases) {
    const auth = makeAuth();
    const { store, calls: storeCalls } = makeStore({
      listTransferredCallsInWindow: {
        ok: true,
        calls: [{ id: CALL_ID_1, interaction_id: INT_1 }],
      },
    });
    const { analytics, calls: analyticsCalls } = makeAnalytics(c.options);
    const handler = handlerFor({ auth, store, analytics });
    const response = await handler(makeRequest({ body: {} }));
    const { text, body } = await readJson(response);
    assert.equal(response.status, 502, c.label);
    assert.equal(response.headers.get('access-control-allow-origin'), '*', c.label);
    assert.deepEqual(body, { ok: false, error: 'provider_error' }, c.label);
    assert.equal(analyticsCalls.length, 1, c.label);
    assert.equal(
      storeCalls.filter((call) => call.method === 'applyTransferEnrichment').length,
      0,
      c.label,
    );
    assertNoSensitive(text);
    assert.ok(!text.includes('analytics boom'), c.label + ' raw error leak');
  }
});

test('17. transferred-calls read failures and thrown store/clock failures map to fixed 500 internal_error', async () => {
  const listCases = [
    { ok: false, error: 'store_error' },
    { ok: false, error: 'raw list failure ' + TOKEN + ' ' + PHONE },
    async () => {
      throw new Error('list boom ' + TOKEN + ' ' + PHONE);
    },
  ];
  for (const override of listCases) {
    const auth = makeAuth();
    const { store, calls: storeCalls } = makeStore({
      listTransferredCallsInWindow: override,
    });
    const { analytics, calls: analyticsCalls } = makeAnalytics();
    const handler = handlerFor({ auth, store, analytics });
    const response = await handler(makeRequest({ body: {} }));
    const { text, body } = await readJson(response);
    assert.equal(response.status, 500);
    assert.equal(response.headers.get('access-control-allow-origin'), '*');
    assert.deepEqual(body, { ok: false, error: 'internal_error' });
    assert.equal(storeCalls.length, 2);
    assert.equal(analyticsCalls.length, 0);
    assertNoSensitive(text);
    assert.ok(!text.includes('raw list failure'));
    assert.ok(!text.includes('list boom'));
  }

  const clockCases = [
    () => {
      throw new Error('clock boom ' + TOKEN);
    },
    () => NaN,
    () => 'not-a-number',
  ];
  for (const badNow of clockCases) {
    const auth = makeAuth();
    const { store, calls: storeCalls } = makeStore();
    const { analytics, calls: analyticsCalls } = makeAnalytics();
    const handler = handlerFor({ auth, store, analytics, now: badNow });
    const response = await handler(makeRequest({ body: {} }));
    const { text, body } = await readJson(response);
    assert.equal(response.status, 500);
    assert.deepEqual(body, { ok: false, error: 'internal_error' });
    assert.equal(storeCalls.length, 1);
    assert.equal(analyticsCalls.length, 0);
    assertNoSensitive(text);
    assert.ok(!text.includes('clock boom'));
  }
});

// ---------------------------------------------------------------------------
// Store adapter fake client
// ---------------------------------------------------------------------------

function makeFakeSyncClient(options = {}) {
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
      const resultFor = () => {
        if (errors[table] instanceof Error) throw errors[table];
        return { data: rows[table] ?? null, error: errors[table] ?? null };
      };
      const chain = {
        select(columns, selectOptions) {
          calls.push({ op: 'select', table, columns, selectOptions });
          return chain;
        },
        eq(column, value) {
          calls.push({ op: 'eq', table, column, value });
          return chain;
        },
        gte(column, value) {
          calls.push({ op: 'gte', table, column, value });
          return chain;
        },
        lte(column, value) {
          calls.push({ op: 'lte', table, column, value });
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
          if (errors[table] instanceof Error) throw errors[table];
          return { data: rows[table] ?? null, error: errors[table] ?? null };
        },
        then(resolve, reject) {
          try {
            return Promise.resolve(resultFor()).then(resolve, reject);
          } catch (error) {
            return Promise.reject(error).then(resolve, reject);
          }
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

test('18. transfer-sync store getSyncConfig selects allowlisted columns in order and reports missing field names only', async () => {
  const { client, calls } = makeFakeSyncClient({
    rows: {
      settings: {
        sarvam_org_id: '  synthetic-org  ',
        sarvam_workspace_id: '  synthetic-workspace  ',
        secret_extra: 'must-not-leak',
      },
      agents: { sarvam_app_id: '  synthetic-app  ', app_version: 9 },
    },
  });
  const store = createSupabaseTransferSyncStore(client);
  const result = await store.getSyncConfig();
  assert.deepEqual(result, {
    ok: true,
    configured: true,
    orgId: 'synthetic-org',
    workspaceId: 'synthetic-workspace',
    appId: 'synthetic-app',
  });
  assert.deepEqual(calls, [
    { op: 'from', table: 'settings' },
    {
      op: 'select',
      table: 'settings',
      columns: 'sarvam_org_id,sarvam_workspace_id',
      selectOptions: undefined,
    },
    { op: 'eq', table: 'settings', column: 'id', value: 1 },
    { op: 'maybeSingle', table: 'settings' },
    { op: 'from', table: 'agents' },
    {
      op: 'select',
      table: 'agents',
      columns: 'sarvam_app_id',
      selectOptions: undefined,
    },
    {
      op: 'order',
      table: 'agents',
      column: 'app_version',
      orderOptions: { ascending: false, nullsFirst: false },
    },
    { op: 'limit', table: 'agents', count: 1 },
    { op: 'maybeSingle', table: 'agents' },
  ]);
  assert.equal(calls.some((call) => call.op === 'write'), false);

  const missingCases = [
    [
      { sarvam_org_id: '  ', sarvam_workspace_id: 'synthetic-ws-val' },
      { sarvam_app_id: 'synthetic-app-val' },
      ['orgId'],
    ],
    [
      { sarvam_org_id: 'synthetic-org-val', sarvam_workspace_id: null },
      { sarvam_app_id: '' },
      ['workspaceId', 'appId'],
    ],
    [
      { sarvam_org_id: null, sarvam_workspace_id: null },
      null,
      ['orgId', 'workspaceId', 'appId'],
    ],
  ];
  for (const [settings, agent, expectedMissing] of missingCases) {
    let agentRead = false;
    const fake = makeFakeSyncClient({
      rows: {
        settings,
        get agents() {
          agentRead = true;
          return agent;
        },
      },
    });
    const missingResult = await createSupabaseTransferSyncStore(fake.client).getSyncConfig();
    assert.ok(agentRead);
    assert.deepEqual(missingResult, {
      ok: true,
      configured: false,
      missing: expectedMissing,
    });
    const serialized = JSON.stringify(missingResult);
    for (const value of [
      'synthetic-org-val',
      'synthetic-ws-val',
      'synthetic-app-val',
    ]) {
      assert.ok(!serialized.includes(value), 'missing result must not contain values');
    }
  }
});

test('19. transfer-sync store getSyncConfig maps read/query errors and throws to store_error', async () => {
  const settingsError = makeFakeSyncClient({
    errors: { settings: { message: 'raw settings failure ' + SECRET } },
  });
  assert.deepEqual(
    await createSupabaseTransferSyncStore(settingsError.client).getSyncConfig(),
    { ok: false, error: 'store_error' },
  );

  const settingsNull = makeFakeSyncClient({ rows: { settings: null, agents: {} } });
  assert.deepEqual(
    await createSupabaseTransferSyncStore(settingsNull.client).getSyncConfig(),
    { ok: false, error: 'store_error' },
  );

  const agentsError = makeFakeSyncClient({
    rows: { settings: { sarvam_org_id: 'org', sarvam_workspace_id: 'ws' } },
    errors: { agents: { message: 'raw agents failure' } },
  });
  assert.deepEqual(
    await createSupabaseTransferSyncStore(agentsError.client).getSyncConfig(),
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
    await createSupabaseTransferSyncStore(throwingClient).getSyncConfig(),
    { ok: false, error: 'store_error' },
  );
});

test('20. transfer-sync store listTransferredCallsInWindow uses exact filters/order/limit and allowlists rows', async () => {
  const fromIso = '2026-12-20T04:00:00.000Z';
  const toIso = '2026-12-21T04:00:00.000Z';
  const { client, calls } = makeFakeSyncClient({
    rows: {
      calls: [
        { id: CALL_ID_1, interaction_id: ' ' + INT_1 + ' ', phone_e164: PHONE, extra: 'drop' },
        { id: CALL_ID_2, interaction_id: null },
        { id: '   ', interaction_id: INT_2 },
        'malformed',
        { id: CALL_ID_3, interaction_id: '   ' },
      ],
    },
  });
  const store = createSupabaseTransferSyncStore(client);
  const result = await store.listTransferredCallsInWindow(fromIso, toIso);
  assert.deepEqual(result, {
    ok: true,
    calls: [
      { id: CALL_ID_1, interaction_id: INT_1 },
      { id: CALL_ID_2, interaction_id: null },
      { id: CALL_ID_3, interaction_id: null },
    ],
  });
  assert.deepEqual(calls, [
    { op: 'from', table: 'calls' },
    { op: 'select', table: 'calls', columns: 'id,interaction_id', selectOptions: undefined },
    { op: 'eq', table: 'calls', column: 'transferred', value: true },
    { op: 'gte', table: 'calls', column: 'started_at', value: fromIso },
    { op: 'lte', table: 'calls', column: 'started_at', value: toIso },
    { op: 'order', table: 'calls', column: 'started_at', orderOptions: { ascending: true } },
    { op: 'limit', table: 'calls', count: 500 },
  ]);
  assert.equal(calls.some((call) => call.op === 'write'), false);

  const empty = makeFakeSyncClient({ rows: { calls: [] } });
  assert.deepEqual(
    await createSupabaseTransferSyncStore(empty.client).listTransferredCallsInWindow(fromIso, toIso),
    { ok: true, calls: [] },
  );

  const errorCases = [
    { errors: { calls: { message: 'raw calls failure ' + SECRET } } },
    { errors: { calls: new Error('calls boom') } },
    { rows: { calls: null } },
    { rows: { calls: 'nope' } },
  ];
  for (const c of errorCases) {
    const fake = makeFakeSyncClient(c);
    assert.deepEqual(
      await createSupabaseTransferSyncStore(fake.client).listTransferredCallsInWindow(fromIso, toIso),
      { ok: false, error: 'store_error' },
    );
  }
});

test('21. transfer-sync store applyTransferEnrichment calls exact RPC once and maps errors without raw text', async () => {
  const { client, calls } = makeFakeSyncClient({
    rpcResponses: {
      apply_transfer_enrichment: {
        data: {
          ok: true,
          changed: true,
          transfer_answered: true,
          transfer_status: 'connected',
          source: 'analytics',
        },
        error: null,
      },
    },
  });
  const store = createSupabaseTransferSyncStore(client);
  const result = await store.applyTransferEnrichment(CALL_ID_1, true, 'connected', 'analytics');
  assert.equal(result.ok, true);
  assert.equal(result.data.changed, true);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], {
    op: 'rpc',
    name: 'apply_transfer_enrichment',
    params: {
      p_call_id: CALL_ID_1,
      p_transfer_answered: true,
      p_transfer_status: 'connected',
      p_source: 'analytics',
    },
  });

  const humanOverride = makeFakeSyncClient({
    rpcResponses: {
      apply_transfer_enrichment: {
        data: { ok: true, changed: false, reason: 'human_override', transfer_answered: true },
        error: null,
      },
    },
  });
  const humanResult = await createSupabaseTransferSyncStore(
    humanOverride.client,
  ).applyTransferEnrichment(CALL_ID_1, false, 'failed', 'analytics');
  assert.deepEqual(humanResult, {
    ok: true,
    data: { ok: true, changed: false, reason: 'human_override', transfer_answered: true },
  });

  const errorCases = [
    [{ data: null, error: { message: 'call_not_found raw ' + PHONE } }, 'call_not_found'],
    [{ data: null, error: { message: 'call_not_transferred' } }, 'call_not_transferred'],
    [{ data: null, error: { message: 'invalid_payload raw' } }, 'invalid_payload'],
    [{ data: null, error: { message: 'forbidden_actor raw' } }, 'forbidden_actor'],
    [{ data: null, error: { message: 'unexpected raw db failure' } }, 'rpc_error'],
    [{ data: { ok: false, error: 'call_not_found' }, error: null }, 'call_not_found'],
    [{ data: { ok: false, error: 'raw exploded' }, error: null }, 'rpc_error'],
    [{ data: { ok: false }, error: null }, 'invalid_rpc_response'],
    [{ data: null, error: null }, 'invalid_rpc_response'],
    [{ data: 'text', error: null }, 'invalid_rpc_response'],
    [new Error('rpc boom ' + SECRET), 'store_error'],
  ];
  for (const [response, expectedError] of errorCases) {
    const fake = makeFakeSyncClient({
      rpcResponses: { apply_transfer_enrichment: response },
    });
    const fakeResult = await createSupabaseTransferSyncStore(
      fake.client,
    ).applyTransferEnrichment(CALL_ID_1, false, 'no_answer', 'analytics');
    assert.deepEqual(fakeResult, { ok: false, error: expectedError });
    assert.ok(!JSON.stringify(fakeResult).includes('raw'));
  }
});

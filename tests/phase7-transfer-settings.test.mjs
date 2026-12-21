// Zero-dependency unit tests for the Phase 7 transfer-settings-update HTTP
// handler and thin Edge entry (FOLLOW-01, FOLLOW-02, UI-06, T-7-13, T-7-15).
// Run with: node --test tests/phase7-transfer-settings.test.mjs
//
// Fake auth/store adapters and Request/Response only; no network, database,
// credentials or env-file reads. Synthetic values only.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createTransferSettingsUpdateHandler } from '../supabase/functions/_shared/transfer-handlers.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const TOKEN = 'tok-synthetic-7-04-transfer';
const USER_ID = '00000000-0000-4000-8000-000000000741';
const OTHER_ID = '00000000-0000-4000-8000-000000000742';
const PHONE = '+919000000706';
const TRANSFER_NUMBER = '+919000000707';
const RAW_DB_TEXT = 'raw-db-detail-Synthetic-transfer-secret';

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
      if (options.verifyThrows) throw new Error(`verify boom ${TOKEN} ${TRANSFER_NUMBER}`);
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

function makeStore(override) {
  const calls = [];
  const store = {
    async updateTransferSettings(actor, patch) {
      calls.push({ method: 'updateTransferSettings', args: [actor, patch] });
      if (typeof override === 'function') {
        const value = override(actor, patch);
        if (value instanceof Error) throw value;
        return value;
      }
      if (override instanceof Error) throw override;
      if (override !== undefined) return override;
      return { ok: true, data: { ok: true, changed: true, changed_fields: ['transfer_enabled'] } };
    },
  };
  return { store, calls };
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
  return new Request('https://example.test/functions/v1/transfer-settings-update', init);
}

async function readJson(response) {
  const text = await response.text();
  return { text, body: JSON.parse(text) };
}

function makeHandler(options = {}) {
  const auth = makeAuth({ profile: options.profile, ...(options.auth || {}) });
  const { store, calls } = makeStore(options.storeOverride);
  const handler = createTransferSettingsUpdateHandler({ auth, store });
  return { auth, store, calls, handler };
}

function assertNoEcho(text, extra = []) {
  for (const secret of [TRANSFER_NUMBER, PHONE, RAW_DB_TEXT, TOKEN, '09:00', '18:30', ...extra]) {
    assert.ok(!text.includes(secret), `response must not echo ${secret}`);
  }
}

// ---------------------------------------------------------------------------
// Static source assertions
// ---------------------------------------------------------------------------

test('1. transfer-handlers.ts stays pure and exports the store port and handler factory', () => {
  const rel = 'supabase/functions/_shared/transfer-handlers.ts';
  assert.ok(existsSync(path.join(root, rel)), 'transfer-handlers.ts must exist');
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
    'transfer-store-supabase',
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
  assert.ok(source.includes('validateTransferSettingsPatch'), 'uses validateTransferSettingsPatch');
  assert.ok(source.includes('mapFollowupFailure'), 'uses mapFollowupFailure');

  assert.ok(source.includes('export interface TransferSettingsStore'), 'exports TransferSettingsStore');
  assert.ok(
    source.includes('export function createTransferSettingsUpdateHandler('),
    'exports createTransferSettingsUpdateHandler',
  );
  assert.ok(source.includes("['admin', 'manager']"), 'roles restricted to admin and manager');
  assert.ok(source.includes('TRANSFER_ROLES'), 'uses shared transfer roles');
  assert.ok(source.includes('profile.id'), 'actor is derived from the verified profile id');
  assert.ok(
    source.includes("request.method === 'OPTIONS'") &&
      source.includes("request.method !== 'POST'"),
    'OPTIONS and non-POST checks exist',
  );
  assert.ok(
    source.indexOf("request.method === 'OPTIONS'") <
      source.indexOf("request.method !== 'POST'"),
    'OPTIONS preflight is checked before the non-POST 405',
  );
  assert.ok(source.includes("preflightResponse(['POST'])"), 'uses shared preflight helper');
  assert.ok(source.includes("error: 'invalid_request'"), 'invalid_request error');
  assert.ok(source.includes("error: 'invalid_payload'"), 'invalid_payload error');
  assert.ok(source.includes("error: 'invalid_response'"), 'invalid_response error');
  assert.ok(source.includes("error: 'internal_error'"), 'internal_error error');
  assert.ok(source.includes('changed: data.changed === true'), 'allowlists changed boolean');
  assert.ok(source.includes('changed_fields: changedFields'), 'allowlists changed_fields');
  assert.ok(
    source.includes('TRANSFER_FIELD_NAMES') && source.includes('transfer_number'),
    'changed_fields filtered to allowlisted field names',
  );
  // Response construction contains only the three allowlisted keys.
  const responseStart = source.indexOf('return jsonResponse(200, {');
  assert.ok(responseStart > 0, 'success response exists');
  const responseBlock = source.slice(responseStart, responseStart + 220);
  assert.ok(responseBlock.includes('ok: true'));
  assert.ok(responseBlock.includes('changed: data.changed === true'));
  assert.ok(responseBlock.includes('changed_fields: changedFields'));
  assert.ok(!responseBlock.includes('transfer_number:'), 'response does not echo transfer number');
  assert.ok(!responseBlock.includes('transfer_start'), 'response does not echo transfer hours');
});

test('2. transfer-settings-update entry is thin, pinned, OPTIONS-aware and wired to tested modules', () => {
  const rel = 'supabase/functions/transfer-settings-update/index.ts';
  assert.ok(existsSync(path.join(root, rel)), 'transfer-settings-update entry must exist');
  const source = read(rel);

  assert.ok(
    source.includes("import { createClient } from 'npm:@supabase/supabase-js@2.120.1';"),
    'imports pinned createClient',
  );
  const versions = [...source.matchAll(/npm:@supabase\/supabase-js@([^']+)/g)].map(
    (match) => match[1],
  );
  assert.deepEqual(versions, ['2.120.1'], 'imports only the pinned version');
  assert.ok(!/supabase-js@3/.test(source), 'must not use supabase-js v3');
  assert.ok(
    !/npm:@supabase\/supabase-js@[^'\s]*next/.test(source),
    'must not use a pre-release next supabase-js',
  );

  assert.ok(
    source.includes(
      "import { createTransferSettingsUpdateHandler } from '../_shared/transfer-handlers.ts';",
    ),
    'imports createTransferSettingsUpdateHandler',
  );
  assert.ok(
    source.includes(
      "import { createSupabaseDashboardAuth } from '../_shared/dashboard-auth-supabase.ts';",
    ),
    'imports createSupabaseDashboardAuth',
  );
  assert.ok(
    source.includes(
      "import { createSupabaseTransferStore } from '../_shared/transfer-store-supabase.ts';",
    ),
    'imports createSupabaseTransferStore',
  );

  const envReads = [...source.matchAll(/Deno\.env\.get\('([^']+)'\)/g)]
    .map((match) => match[1])
    .sort();
  assert.deepEqual(envReads, ['SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_URL'], 'only allowed env names');
  assert.equal((source.match(/Deno\.env\b/g) ?? []).length, 2, 'exactly two Deno.env accesses');
  for (const envName of ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY']) {
    assert.ok(source.includes(`Deno.env.get('${envName}')`), `reads ${envName}`);
  }
  for (const forbiddenEnv of ['SARVAM_API_KEY', 'TOOL_SECRET', 'CRON_SECRET', 'TICKET_TOOL_MODE']) {
    assert.ok(!source.includes(forbiddenEnv), `must not mention ${forbiddenEnv}`);
  }

  for (const forbidden of [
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
  ]) {
    assert.ok(!source.includes(forbidden), `entry must not contain ${forbidden}`);
  }
  assert.equal(
    (source.match(/new Response\(/g) ?? []).length,
    1,
    'one Response construction (the misconfigured guard)',
  );
  assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(source), 'no sk_ literal');
  assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(source), 'no whsec_ literal');
  assert.ok(!/Bearer\s+[A-Za-z0-9._-]{10,}/.test(source), 'no bearer token literal');
  assert.ok(!source.includes('${'), 'must not use string interpolation');

  assert.ok(source.includes('--no-verify-jwt'), 'documents --no-verify-jwt');
  assert.ok(source.includes('Authorization'), 'documents Authorization header');
  assert.ok(source.includes('Bearer'), 'documents Bearer token');
  assert.ok(source.includes('active profile'), 'documents active profile check');
  assert.ok(source.includes('getUser'), 'documents Supabase Auth getUser');
  assert.ok(
    source.includes('Route: POST /functions/v1/transfer-settings-update'),
    'documents its route',
  );
  for (const requirement of ['FOLLOW-01', 'FOLLOW-02', 'UI-06']) {
    assert.ok(source.includes(requirement), `links requirement ${requirement}`);
  }
  assert.ok(source.includes('admin/manager'), 'documents admin/manager role gate');
  assert.ok(
    /never logged, echoed, interpolated or placed in\s+\*\s*responses/.test(source),
    'documents secrets/env handling',
  );

  // OPTIONS-aware misconfigured guard.
  assert.ok(
    source.includes("JSON.stringify({ ok: false, error: 'server_misconfigured' })"),
    'guard returns the constant misconfigured body',
  );
  assert.ok(source.includes('status: 204'), 'guard returns 204 for OPTIONS');
  assert.ok(source.includes('status: 500'), 'guard returns 500 for misconfigured requests');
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
  assert.ok(source.includes("'content-type': 'application/json'"), 'guard sets JSON content type');
  assert.ok(
    source.includes('Deno.serve((req) => misconfiguredResponse(req))'),
    'serves the constant guard when misconfigured',
  );
  assert.ok(source.includes('Deno.serve((req) => handler(req))'), 'delegates requests to the handler');
  const guardLine = source
    .split(/\r?\n/)
    .find((line) => line.includes("error: 'server_misconfigured'"));
  assert.ok(guardLine, 'guard line exists');
  for (const envName of ['supabaseUrl', 'serviceRoleKey']) {
    assert.ok(!guardLine.includes(envName), `guard line must not reference ${envName}`);
  }
  const responseLine = source.split(/\r?\n/).find((line) => line.includes('new Response('));
  assert.ok(responseLine, 'response line exists');
  for (const envName of ['supabaseUrl', 'serviceRoleKey']) {
    assert.ok(!responseLine.includes(envName), `response line must not reference ${envName}`);
  }
  assert.ok(
    source.includes("const supabaseUrl = Deno.env.get('SUPABASE_URL');"),
    'reads SUPABASE_URL',
  );
  assert.ok(
    source.includes("const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');"),
    'reads SUPABASE_SERVICE_ROLE_KEY',
  );
  assert.ok(
    source.includes('createClient(supabaseUrl, serviceRoleKey, {'),
    'creates the service client from env names only',
  );
  assert.ok(source.includes('persistSession: false'), 'disables session persistence');
  assert.ok(source.includes('autoRefreshToken: false'), 'disables auto refresh');
  assert.ok(
    source.includes('auth: createSupabaseDashboardAuth(client)'),
    'wires the Supabase auth adapter',
  );
  assert.ok(
    source.includes('store: createSupabaseTransferStore(client)'),
    'wires the Supabase transfer store adapter',
  );
  assert.ok(
    source.includes('const handler = createTransferSettingsUpdateHandler({'),
    'creates its matching handler with injected adapters',
  );
});

// ---------------------------------------------------------------------------
// OPTIONS / method / auth pipeline
// ---------------------------------------------------------------------------

test('3. OPTIONS preflight returns 204 exact CORS headers with zero auth/store calls', async () => {
  const bundle = makeHandler();
  const preflight = await bundle.handler(makeRequest({ method: 'OPTIONS', headers: {} }));
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), '*');
  assert.equal(preflight.headers.get('access-control-allow-methods'), 'POST, OPTIONS');
  assert.equal(
    preflight.headers.get('access-control-allow-headers'),
    'authorization, apikey, content-type',
  );
  assert.equal(await preflight.text(), '');
  assert.equal(bundle.auth.calls.length, 0);
  assert.equal(bundle.calls.length, 0);

  const unauthorized = await bundle.handler(makeRequest({ method: 'POST', headers: {} }));
  assert.equal(unauthorized.status, 401);
  assert.equal(unauthorized.headers.get('access-control-allow-origin'), '*');
  assert.equal(unauthorized.headers.get('content-type'), 'application/json');
  assert.deepEqual((await readJson(unauthorized)).body, { ok: false, error: 'unauthorized' });

  const success = await bundle.handler(makeRequest({ body: { patch: { transfer_enabled: false } } }));
  assert.equal(success.status, 200);
  assert.equal(success.headers.get('access-control-allow-origin'), '*');
  assert.equal(success.headers.get('content-type'), 'application/json');
});

test('4. non-POST requests return 405 Allow POST before auth/store', async () => {
  for (const method of ['GET', 'PUT', 'DELETE', 'PATCH']) {
    const bundle = makeHandler();
    const response = await bundle.handler(
      makeRequest({
        method,
        body: method === 'GET' || method === 'DELETE' ? undefined : { patch: { transfer_enabled: false } },
      }),
    );
    const { body } = await readJson(response);
    assert.equal(response.status, 405, method);
    assert.equal(response.headers.get('allow'), 'POST', method);
    assert.equal(response.headers.get('access-control-allow-origin'), '*', method);
    assert.deepEqual(body, { ok: false, error: 'method_not_allowed' }, method);
    assert.equal(bundle.auth.calls.length, 0, method);
    assert.equal(bundle.calls.length, 0, method);
  }
});

test('5. auth failures return 401/403 before body validation with zero store calls', async () => {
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
      body: { patch: { transfer_enabled: false } },
      expected: 401,
      expectedBody: { ok: false, error: 'unauthorized' },
    },
    {
      label: 'verifyAccessToken throws',
      authOptions: { verifyThrows: true },
      headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
      body: { patch: { transfer_enabled: false } },
      expected: 401,
      expectedBody: { ok: false, error: 'unauthorized' },
    },
    {
      label: 'verifyAccessToken returns null',
      authOptions: { verifyNull: true },
      headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
      body: { patch: { transfer_enabled: false } },
      expected: 401,
      expectedBody: { ok: false, error: 'unauthorized' },
    },
    {
      label: 'loadProfile throws',
      authOptions: { profileThrows: true },
      headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
      body: { patch: { transfer_enabled: false } },
      expected: 403,
      expectedBody: { ok: false, error: 'forbidden' },
    },
    {
      label: 'inactive profile',
      authOptions: { profile: { id: USER_ID, role: 'admin', active: false } },
      headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
      body: { patch: { transfer_enabled: false } },
      expected: 403,
      expectedBody: { ok: false, error: 'forbidden' },
    },
    {
      label: 'unknown role',
      authOptions: { profile: { id: USER_ID, role: 'owner', active: true } },
      headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
      body: { patch: { transfer_enabled: false } },
      expected: 403,
      expectedBody: { ok: false, error: 'forbidden' },
    },
    {
      label: 'agent denied before malformed body',
      authOptions: { profile: { id: USER_ID, role: 'agent', active: true } },
      headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
      body: '{not-json',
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
    const bundle = makeHandler({ profile: c.authOptions.profile, auth: c.authOptions });
    const response = await bundle.handler(makeRequest({ headers: c.headers, body: c.body }));
    const { text, body } = await readJson(response);
    assert.equal(response.status, c.expected, c.label);
    assert.equal(response.headers.get('access-control-allow-origin'), '*', c.label);
    assert.deepEqual(body, c.expectedBody, c.label);
    assertNoEcho(text);
    assert.equal(bundle.calls.length, 0, c.label);
  }
});

test('6. role matrix allows admin and manager; agent and viewer denied 403 with zero store calls', async () => {
  for (const role of ['admin', 'manager', 'agent', 'viewer']) {
    const bundle = makeHandler({ profile: { id: USER_ID, role, active: true } });
    const response = await bundle.handler(makeRequest({ body: { patch: { transfer_enabled: false } } }));
    const { body } = await readJson(response);
    if (role === 'admin' || role === 'manager') {
      assert.equal(response.status, 200, role);
      assert.equal(bundle.calls.length, 1, role);
      assert.equal(bundle.calls[0].args[0], USER_ID, role);
    } else {
      assert.equal(response.status, 403, role);
      assert.equal(response.headers.get('access-control-allow-origin'), '*', role);
      assert.deepEqual(body, { ok: false, error: 'forbidden' }, role);
      assert.equal(bundle.calls.length, 0, role);
    }
  }
});

// ---------------------------------------------------------------------------
// Body validation
// ---------------------------------------------------------------------------

test('7. malformed, oversized and invalid outer body shapes return fixed errors with zero store calls', async () => {
  const malformed = [
    { raw: '{not-json', status: 400, error: 'invalid_json' },
    { raw: '[]', status: 400, error: 'invalid_json' },
    { raw: 'null', status: 400, error: 'invalid_json' },
    { raw: '"text"', status: 400, error: 'invalid_json' },
    { raw: '123', status: 400, error: 'invalid_json' },
    { body: {}, status: 400, error: 'invalid_request' },
    { body: { patch: null }, status: 400, error: 'invalid_request' },
    { body: { patch: [] }, status: 400, error: 'invalid_request' },
    { body: { patch: 'x' }, status: 400, error: 'invalid_request' },
    { body: { patch: 1 }, status: 400, error: 'invalid_request' },
    { body: { patch: true }, status: 400, error: 'invalid_request' },
    { body: { patch: null, other: 1 }, status: 400, error: 'invalid_request' },
    {
      body: { patch: { transfer_enabled: false }, extra: true },
      status: 400,
      error: 'invalid_request',
    },
    {
      body: { patch: { transfer_enabled: false }, actor: OTHER_ID },
      status: 400,
      error: 'invalid_request',
    },
    {
      body: { patch: { transfer_enabled: false }, role: 'admin' },
      status: 400,
      error: 'invalid_request',
    },
    {
      body: { patch: { transfer_enabled: false }, transfer_enabled: false },
      status: 400,
      error: 'invalid_request',
    },
    {
      raw: '{"patch":{"transfer_enabled":false},"__proto__":{"x":1}}',
      status: 400,
      error: 'invalid_request',
    },
  ];

  for (const c of malformed) {
    const bundle = makeHandler();
    const request =
      c.raw !== undefined ? makeRequest({ body: c.raw }) : makeRequest({ body: c.body });
    const response = await bundle.handler(request);
    const { text, body } = await readJson(response);
    assert.equal(response.status, c.status, JSON.stringify(c).slice(0, 100));
    assert.equal(response.headers.get('access-control-allow-origin'), '*');
    assert.deepEqual(body, { ok: false, error: c.error }, JSON.stringify(c).slice(0, 100));
    assertNoEcho(text);
    assert.equal(bundle.calls.length, 0);
  }

  const oversized = JSON.stringify({
    patch: { transfer_enabled: false },
    padding: 'x'.repeat(70000),
  });
  const bundle = makeHandler();
  const bigResponse = await bundle.handler(makeRequest({ body: oversized }));
  const bigParsed = await readJson(bigResponse);
  assert.equal(bigResponse.status, 413);
  assert.equal(bigResponse.headers.get('access-control-allow-origin'), '*');
  assert.deepEqual(bigParsed.body, { ok: false, error: 'payload_too_large' });
  assert.equal(bundle.calls.length, 0);
});

test('8. invalid patch values are rejected with 400 invalid_payload and zero store calls', async () => {
  const invalidPatches = [
    {},
    { unknown_key: true },
    { transfer_enabled: true, callback_auto_enabled: true },
    { start_hook_mode: 'off' },
    { transfer_enabled: 'true' },
    { transfer_enabled: 1 },
    { transfer_enabled: null },
    { large_order_rule_confirmed: 'false' },
    { large_order_rule_confirmed: 0 },
    { large_order_rule_confirmed: null },
    { transfer_number: '9000000707' },
    { transfer_number: '+91' },
    { transfer_number: '' },
    { transfer_number: '   ' },
    { transfer_number: 1234567890 },
    { transfer_number: true },
    { transfer_start: '25:00' },
    { transfer_start: '9:00' },
    { transfer_start: '09:60' },
    { transfer_start: '09:00:99' },
    { transfer_start: '09:00:00:00' },
    { transfer_start: 900 },
    { transfer_start: true },
    { transfer_end: '24:00' },
    { transfer_end: '09:00:60' },
    { transfer_end: 1830 },
    { transfer_days: [7] },
    { transfer_days: [-1] },
    { transfer_days: [1, 1] },
    { transfer_days: [1, '2'] },
    { transfer_days: [1.5] },
    { transfer_days: '1' },
    { transfer_days: { 0: 1 } },
    { transfer_days: [[]] },
    { transfer_days: [null] },
    { transfer_days: [true] },
  ];

  for (const patch of invalidPatches) {
    const bundle = makeHandler();
    const response = await bundle.handler(makeRequest({ body: { patch } }));
    const { text, body } = await readJson(response);
    assert.equal(response.status, 400, JSON.stringify(patch));
    assert.equal(response.headers.get('access-control-allow-origin'), '*');
    assert.deepEqual(body, { ok: false, error: 'invalid_payload' }, JSON.stringify(patch));
    assertNoEcho(text);
    assert.equal(bundle.calls.length, 0, JSON.stringify(patch));
  }

  for (const raw of [
    '{"patch":{"__proto__":{"x":1}}}',
    '{"patch":{"constructor":{"x":1}}}',
    '{"patch":{"prototype":{"x":1}}}',
  ]) {
    const bundle = makeHandler();
    const response = await bundle.handler(makeRequest({ body: raw }));
    const parsed = await readJson(response);
    assert.equal(response.status, 400, raw);
    assert.equal(parsed.body.error, 'invalid_payload', raw);
    assert.equal(bundle.calls.length, 0, raw);
  }
});

test('9. valid patches pass the verified actor and normalised patch to exactly one store call', async () => {
  const cases = [
    {
      patch: { transfer_enabled: false },
      expected: { transfer_enabled: false },
      changed: true,
      changedFields: ['transfer_enabled'],
    },
    {
      patch: { transfer_number: `  ${TRANSFER_NUMBER}  ` },
      expected: { transfer_number: TRANSFER_NUMBER },
      changed: true,
      changedFields: ['transfer_number'],
    },
    {
      patch: { transfer_number: null },
      expected: { transfer_number: null },
      changed: true,
      changedFields: ['transfer_number'],
    },
    {
      patch: {
        transfer_enabled: true,
        transfer_number: TRANSFER_NUMBER,
        transfer_start: ' 09:00 ',
        transfer_end: ' 18:30 ',
        transfer_days: [1, 2, 3, 4, 5, 6],
        large_order_rule_confirmed: true,
      },
      expected: {
        transfer_enabled: true,
        transfer_number: TRANSFER_NUMBER,
        transfer_start: '09:00',
        transfer_end: '18:30',
        transfer_days: [1, 2, 3, 4, 5, 6],
        large_order_rule_confirmed: true,
      },
      changed: true,
      changedFields: ['transfer_enabled', 'transfer_number', 'transfer_start'],
    },
    {
      patch: { transfer_days: [] },
      expected: { transfer_days: null },
      changed: true,
      changedFields: ['transfer_days'],
    },
    {
      patch: { transfer_start: '09:00:30', transfer_end: null },
      expected: { transfer_start: '09:00:30', transfer_end: null },
      changed: true,
      changedFields: [],
    },
  ];

  for (const c of cases) {
    const bundle = makeHandler({
      storeOverride: (actor, patch) => ({
        ok: true,
        data: {
          ok: true,
          changed: c.changed,
          changed_fields: c.changedFields,
          transfer_number: TRANSFER_NUMBER,
          transfer_start: '09:00',
          transfer_end: '18:30',
          transfer_days: [1, 2],
          large_order_rule_confirmed: true,
          phone_e164: PHONE,
          raw: RAW_DB_TEXT,
        },
      }),
    });
    const response = await bundle.handler(makeRequest({ body: { patch: c.patch } }));
    const { text, body } = await readJson(response);
    assert.equal(response.status, 200, JSON.stringify(c.patch));
    assert.equal(response.headers.get('access-control-allow-origin'), '*');
    assert.equal(response.headers.get('content-type'), 'application/json');
    assert.deepEqual(bundle.calls, [
      { method: 'updateTransferSettings', args: [USER_ID, c.expected] },
    ]);
    assert.deepEqual(body, {
      ok: true,
      changed: c.changed,
      changed_fields: c.changedFields,
    });
    assert.deepEqual(Object.keys(body).sort(), ['changed', 'changed_fields', 'ok']);
    assertNoEcho(text);
  }
});

test('10. changed_fields are filtered to allowlisted field names and no values are echoed on success', async () => {
  const bundle = makeHandler({
    storeOverride: () => ({
      ok: true,
      data: {
        ok: true,
        changed: false,
        changed_fields: [
          'transfer_number',
          TRANSFER_NUMBER,
          'transfer_start',
          '09:00',
          'unknown_field',
          123,
          null,
          'transfer_enabled',
          'transfer_enabled',
        ],
        transfer_number: TRANSFER_NUMBER,
        transfer_start: '09:00',
      },
    }),
  });
  const response = await bundle.handler(makeRequest({ body: { patch: { transfer_enabled: false } } }));
  const { text, body } = await readJson(response);
  assert.equal(response.status, 200);
  assert.deepEqual(body, {
    ok: true,
    changed: false,
    changed_fields: ['transfer_number', 'transfer_start', 'transfer_enabled'],
  });
  assertNoEcho(text);
  assert.ok(!text.includes('unknown_field'));
  assert.ok(!text.includes('"123"'));
});

test('11. store failures map to fixed safe errors without echoing transfer values or raw text', async () => {
  const cases = [
    { override: { ok: false, error: 'forbidden_actor' }, status: 403, error: 'forbidden' },
    { override: { ok: false, error: 'invalid_payload' }, status: 400, error: 'invalid_payload' },
    { override: { ok: false, error: 'invalid_request' }, status: 400, error: 'invalid_request' },
    { override: { ok: false, error: 'store_error' }, status: 500, error: 'internal_error' },
    { override: { ok: false, error: 'rpc_error' }, status: 500, error: 'internal_error' },
    { override: { ok: false, error: 'invalid_rpc_response' }, status: 500, error: 'internal_error' },
    { override: { ok: false, error: `unknown ${RAW_DB_TEXT}` }, status: 500, error: 'internal_error' },
    { override: { ok: false, error: `forbidden_actor ${TRANSFER_NUMBER}` }, status: 500, error: 'internal_error' },
    { override: { ok: false }, status: 500, error: 'internal_error' },
    { override: new Error(`store boom ${TRANSFER_NUMBER} ${RAW_DB_TEXT}`), status: 500, error: 'internal_error' },
  ];

  for (const c of cases) {
    const bundle = makeHandler({
      storeOverride: typeof c.override === 'function' ? c.override : () => c.override,
    });
    const response = await bundle.handler(
      makeRequest({ body: { patch: { transfer_number: TRANSFER_NUMBER } } }),
    );
    const { text, body } = await readJson(response);
    assert.equal(response.status, c.status, JSON.stringify(c.override));
    assert.equal(response.headers.get('access-control-allow-origin'), '*');
    assert.deepEqual(body, { ok: false, error: c.error });
    assertNoEcho(text);
    assert.ok(!text.includes('forbidden_actor'));
    assert.equal(bundle.calls.length, 1);
  }
});

test('12. invalid store response shapes return fixed 500 errors without claiming success', async () => {
  const cases = [
    { override: () => 'nope', error: 'invalid_response' },
    { override: () => null, error: 'invalid_response' },
    { override: () => ({}), error: 'invalid_response' },
    { override: () => ({ ok: true }), error: 'invalid_response' },
    { override: () => ({ ok: true, data: null }), error: 'invalid_response' },
    { override: () => ({ ok: true, data: [] }), error: 'invalid_response' },
    { override: () => ({ ok: true, data: { ok: false } }), error: 'invalid_response' },
    { override: () => ({ ok: true, data: { ok: 'true', changed: true, changed_fields: [] } }), error: 'invalid_response' },
  ];

  for (const c of cases) {
    const bundle = makeHandler({ storeOverride: c.override });
    const response = await bundle.handler(
      makeRequest({ body: { patch: { transfer_enabled: false } } }),
    );
    const { text, body } = await readJson(response);
    assert.equal(response.status, 500);
    assert.equal(response.headers.get('access-control-allow-origin'), '*');
    assert.deepEqual(body, { ok: false, error: c.error });
    assert.ok(!('changed' in body));
    assert.ok(!('changed_fields' in body));
    assertNoEcho(text);
  }
});

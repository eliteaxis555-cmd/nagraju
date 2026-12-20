// Zero-dependency unit tests for the Phase 6 organisation-editor HTTP handlers
// (UI-08, UI-09, OPS-01, KNOW-01, T-6-17..T-6-20).
// Run with: node --test tests/phase6-org.test.mjs
//
// Fake auth/store adapters and Request/Response only; no network, database,
// credentials or env-file reads. Synthetic test values only.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createBranchesUpdateHandler,
  createHoursUpdateHandler,
  createStaffUpdateHandler,
} from '../supabase/functions/_shared/org-handlers.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const TOKEN = 'tok-synthetic-6-05';
const USER_ID = '00000000-0000-4000-8000-000000000705';
const BRANCH_ID = '00000000-0000-4000-8000-000000000710';
const STAFF_ID = '00000000-0000-4000-8000-000000000720';

const TEST_PHONE = '+919000000705';
const TEST_PHONE_DIGITS = '9000000705';
const TEST_NAME = 'Synthetic Staff Member';
const TEST_BRANCH_NAME = 'Synthetic Branch';
const RAW_STORE_DETAIL = 'raw-store-detail';

const STORE_METHODS = [
  'saveBranch',
  'saveBusinessHours',
  'saveHolidays',
  'saveStaffMember',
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
      if (options.verifyThrows) throw new Error(`verify boom ${TEST_PHONE} ${TOKEN}`);
      if (options.verifyNull) return null;
      if (options.verifyResult !== undefined) return options.verifyResult;
      const id = profile && typeof profile.id === 'string' ? profile.id : USER_ID;
      return { id };
    },
    async loadProfile(userId) {
      calls.push({ op: 'loadProfile', userId });
      if (options.profileThrows) throw new Error(`profile boom ${TEST_PHONE} ${TOKEN}`);
      if (options.profileRaw !== undefined) return options.profileRaw;
      return profile;
    },
  };
}

function makeStore(handlers = {}) {
  const calls = [];
  const store = {};
  for (const method of STORE_METHODS) {
    store[method] = async (...args) => {
      calls.push({ method, args });
      const override = handlers[method];
      if (typeof override === 'function') return override(...args);
      if (override !== undefined) return override;
      return { ok: true, data: { ok: true, changed: true } };
    };
  }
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
  return new Request('https://example.test/functions/v1/org-test', init);
}

async function readJson(response) {
  const text = await response.text();
  return { text, body: JSON.parse(text) };
}

function validBranch(overrides = {}) {
  return {
    code: 'synthetic_branch',
    name: TEST_BRANCH_NAME,
    sells: ['Wires', 'Lighting'],
    phone_e164: TEST_PHONE,
    address: 'Synthetic address',
    landmark: 'Synthetic landmark',
    hours: 'Mon-Sat 9:00-20:00',
    is_head_office: false,
    needs_confirmation: true,
    active: true,
    sort: 4,
    ...overrides,
  };
}

function validStaff(overrides = {}) {
  return {
    name: TEST_NAME,
    department: 'Counter',
    phone_e164: TEST_PHONE,
    days: [1, 2, 3, 4, 5, 6],
    from_time: '09:00',
    to_time: '20:00',
    rank: 2,
    active: true,
    ...overrides,
  };
}

const HANDLERS = [
  {
    name: 'branches-update',
    create: createBranchesUpdateHandler,
    method: 'saveBranch',
    validBody: () => ({
      branch_id: BRANCH_ID,
      branch: { name: TEST_BRANCH_NAME },
    }),
    expectedArgs: () => [USER_ID, BRANCH_ID, { name: TEST_BRANCH_NAME }],
  },
  {
    name: 'hours-update',
    create: createHoursUpdateHandler,
    method: 'saveBusinessHours',
    validBody: () => ({
      action: 'hours',
      rows: [{ day_of_week: 1, closed: true }],
    }),
    expectedArgs: () => [
      USER_ID,
      [{ day_of_week: 1, closed: true, open_time: null, close_time: null }],
    ],
  },
  {
    name: 'staff-update',
    create: createStaffUpdateHandler,
    method: 'saveStaffMember',
    validBody: () => ({
      staff_id: STAFF_ID,
      member: { active: false },
    }),
    expectedArgs: () => [USER_ID, STAFF_ID, { active: false }],
  },
];

async function invokeBranches(body, handlers) {
  const auth = makeAuth();
  const { store, calls } = makeStore(handlers);
  const response = await createBranchesUpdateHandler({ auth, store })(makeRequest({ body }));
  const { text, body: parsed } = await readJson(response);
  return { response, text, body: parsed, calls, auth };
}

async function invokeHours(body, handlers) {
  const auth = makeAuth();
  const { store, calls } = makeStore(handlers);
  const response = await createHoursUpdateHandler({ auth, store })(makeRequest({ body }));
  const { text, body: parsed } = await readJson(response);
  return { response, text, body: parsed, calls, auth };
}

async function invokeStaff(body, handlers) {
  const auth = makeAuth();
  const { store, calls } = makeStore(handlers);
  const response = await createStaffUpdateHandler({ auth, store })(makeRequest({ body }));
  const { text, body: parsed } = await readJson(response);
  return { response, text, body: parsed, calls, auth };
}

function assertInvalid(result, label) {
  assert.equal(result.response.status, 400, label);
  assert.deepEqual(result.body, { ok: false, error: 'invalid_request' }, label);
  assert.equal(result.calls.length, 0, label);
}

// ---------------------------------------------------------------------------
// Static source assertions
// ---------------------------------------------------------------------------

test('1. org-handlers.ts stays pure, imports auth helpers and editor rules, and exports three factories', () => {
  const rel = 'supabase/functions/_shared/org-handlers.ts';
  assert.ok(existsSync(path.join(root, rel)), 'org-handlers.ts must exist');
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
    'body.actor',
    'body.role',
    'actor_id',
    'dashboard-auth-supabase',
    'admin-store-supabase',
    'new Response(',
  ]) {
    assert.ok(!source.includes(forbidden), `handler source must not contain ${forbidden}`);
  }
  assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(source), 'no sk_ literal');
  assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(source), 'no whsec_ literal');
  assert.ok(!/Bearer\s+[A-Za-z0-9._-]{10,}/.test(source), 'no bearer literal');

  assert.ok(source.includes("from './dashboard-auth.ts'"), 'imports dashboard-auth helpers');
  for (const helper of [
    'DashboardAuthAdapter',
    'authenticateDashboardRequest',
    'jsonResponse',
    'methodNotAllowed',
    'preflightResponse',
    'readJsonBody',
  ]) {
    assert.ok(source.includes(helper), `imports/uses ${helper}`);
  }
  assert.ok(source.includes("from './editor-rules.ts'"), 'imports shared editor rules');
  for (const helper of [
    'isPlainObject',
    'isUuid',
    'mapAdminStoreFailure',
    'validateBranchInput',
    'validateBusinessHoursInput',
    'validateHolidaysInput',
    'validateStaffInput',
  ]) {
    assert.ok(source.includes(helper), `uses ${helper}`);
  }

  for (const factory of [
    'createBranchesUpdateHandler',
    'createHoursUpdateHandler',
    'createStaffUpdateHandler',
  ]) {
    assert.ok(source.includes(`export function ${factory}(`), `exports ${factory}`);
  }
  assert.ok(source.includes('export interface OrgStore'), 'exports OrgStore');
  assert.equal(
    (source.match(/\['admin', 'manager'\]/g) ?? []).length,
    3,
    'all three handlers restrict roles to admin and manager',
  );
  assert.equal(
    (source.match(/verifiedActorId\(profile\)/g) ?? []).length,
    3,
    'every handler derives the actor from the verified profile',
  );
  assert.ok(source.includes('profile.id'), 'actor is derived from verified profile id');
  assert.ok(
    source.includes("if (request && request.method === 'OPTIONS')") &&
      source.includes('preflightResponse([\'POST\'])'),
    'OPTIONS preflight is wired to preflightResponse',
  );
  assert.ok(
    source.indexOf("request.method === 'OPTIONS'") <
      source.indexOf("request.method !== 'POST'"),
    'OPTIONS preflight is checked before the non-POST 405',
  );

  for (const entry of HANDLERS) {
    const handler = entry.create({ auth: makeAuth(), store: makeStore().store });
    assert.equal(typeof handler, 'function', `${entry.name} factory returns a request handler`);
  }
});

// ---------------------------------------------------------------------------
// Valid requests, role matrix and pipeline order
// ---------------------------------------------------------------------------

test('2. each handler returns 200 with the store data only and calls its method once with the verified actor', async () => {
  for (const entry of HANDLERS) {
    const auth = makeAuth();
    const { store, calls } = makeStore({
      [entry.method]: async () => ({
        ok: true,
        data: { ok: true, changed: false, handler: entry.name },
      }),
    });
    const handler = entry.create({ auth, store });
    const response = await handler(makeRequest({ body: entry.validBody() }));
    const { body } = await readJson(response);

    assert.equal(response.status, 200, entry.name);
    assert.equal(response.headers.get('content-type'), 'application/json', entry.name);
    assert.equal(response.headers.get('access-control-allow-origin'), '*', entry.name);
    assert.deepEqual(body, { ok: true, changed: false, handler: entry.name }, entry.name);
    assert.deepEqual(calls, [{ method: entry.method, args: entry.expectedArgs() }], entry.name);
    assert.deepEqual(
      auth.calls,
      [
        { op: 'verifyAccessToken', token: TOKEN },
        { op: 'loadProfile', userId: USER_ID },
      ],
      entry.name,
    );
  }
});

test('3. role matrix: admin and manager allowed; agent and viewer denied 403 with zero store calls', async () => {
  for (const role of ['admin', 'manager', 'agent', 'viewer']) {
    for (const entry of HANDLERS) {
      const auth = makeAuth({ profile: { id: USER_ID, role, active: true } });
      const { store, calls } = makeStore();
      const handler = entry.create({ auth, store });
      const response = await handler(makeRequest({ body: entry.validBody() }));
      const { body } = await readJson(response);
      const allowed = role === 'admin' || role === 'manager';

      if (allowed) {
        assert.equal(response.status, 200, `${entry.name} ${role}`);
        assert.equal(calls.length, 1, `${entry.name} ${role}`);
        assert.equal(calls[0].method, entry.method, `${entry.name} ${role}`);
        assert.equal(calls[0].args[0], USER_ID, `${entry.name} ${role}`);
      } else {
        assert.equal(response.status, 403, `${entry.name} ${role}`);
        assert.deepEqual(body, { ok: false, error: 'forbidden' }, `${entry.name} ${role}`);
        assert.equal(response.headers.get('access-control-allow-origin'), '*', `${entry.name} ${role}`);
        assert.equal(calls.length, 0, `${entry.name} ${role}`);
      }
    }
  }
});

test('4. OPTIONS preflight returns 204 CORS headers before auth/store and JSON responses set allow-origin', async () => {
  for (const entry of HANDLERS) {
    const auth = makeAuth();
    const { store, calls } = makeStore();
    const handler = entry.create({ auth, store });
    const preflight = await handler(makeRequest({ method: 'OPTIONS', headers: {} }));
    assert.equal(preflight.status, 204, entry.name);
    assert.equal(preflight.headers.get('access-control-allow-origin'), '*', entry.name);
    assert.equal(preflight.headers.get('access-control-allow-methods'), 'POST, OPTIONS', entry.name);
    assert.equal(
      preflight.headers.get('access-control-allow-headers'),
      'authorization, apikey, content-type',
      entry.name,
    );
    assert.equal(auth.calls.length, 0, entry.name);
    assert.equal(calls.length, 0, entry.name);

    const unauthorized = await handler(makeRequest({ method: 'POST', headers: {} }));
    assert.equal(unauthorized.status, 401, entry.name);
    assert.equal(unauthorized.headers.get('access-control-allow-origin'), '*', entry.name);
    assert.equal(unauthorized.headers.get('content-type'), 'application/json', entry.name);
  }
});

test('5. non-POST requests return 405 with Allow POST before any auth or store call', async () => {
  for (const entry of HANDLERS) {
    for (const method of ['GET', 'PUT', 'DELETE', 'PATCH']) {
      const auth = makeAuth();
      const { store, calls } = makeStore();
      const handler = entry.create({ auth, store });
      const response = await handler(
        makeRequest({
          method,
          body: method === 'GET' || method === 'DELETE' ? undefined : entry.validBody(),
        }),
      );
      const { body } = await readJson(response);
      assert.equal(response.status, 405, `${entry.name} ${method}`);
      assert.equal(response.headers.get('allow'), 'POST', `${entry.name} ${method}`);
      assert.deepEqual(body, { ok: false, error: 'method_not_allowed' }, `${entry.name} ${method}`);
      assert.equal(auth.calls.length, 0, `${entry.name} ${method}`);
      assert.equal(calls.length, 0, `${entry.name} ${method}`);
    }
  }
});

test('6. auth failures return 401/403 before body validation and zero store calls even for malformed bodies', async () => {
  const cases = [
    {
      label: 'missing authorization header',
      authOptions: {},
      headers: { 'content-type': 'application/json' },
      body: '{not-json',
      status: 401,
      error: 'unauthorized',
      authCalls: 0,
    },
    {
      label: 'non-bearer authorization header',
      authOptions: {},
      headers: { authorization: 'Basic abc', 'content-type': 'application/json' },
      body: '{not-json',
      status: 401,
      error: 'unauthorized',
      authCalls: 0,
    },
    {
      label: 'blank bearer token',
      authOptions: {},
      headers: { authorization: 'Bearer ', 'content-type': 'application/json' },
      body: '{not-json',
      status: 401,
      error: 'unauthorized',
      authCalls: 0,
    },
    {
      label: 'verify null',
      authOptions: { verifyNull: true },
      headers: undefined,
      body: '{not-json',
      status: 401,
      error: 'unauthorized',
      authCalls: 1,
    },
    {
      label: 'verify throws',
      authOptions: { verifyThrows: true },
      headers: undefined,
      body: '{not-json',
      status: 401,
      error: 'unauthorized',
      authCalls: 1,
    },
    {
      label: 'profile null',
      authOptions: { profile: null },
      headers: undefined,
      body: '{not-json',
      status: 403,
      error: 'forbidden',
      authCalls: 2,
    },
    {
      label: 'profile throws',
      authOptions: { profileThrows: true },
      headers: undefined,
      body: '{not-json',
      status: 403,
      error: 'forbidden',
      authCalls: 2,
    },
    {
      label: 'inactive profile',
      authOptions: { profile: { id: USER_ID, role: 'admin', active: false } },
      headers: undefined,
      body: '{not-json',
      status: 403,
      error: 'forbidden',
      authCalls: 2,
    },
    {
      label: 'unknown role',
      authOptions: { profile: { id: USER_ID, role: 'superuser', active: true } },
      headers: undefined,
      body: '{not-json',
      status: 403,
      error: 'forbidden',
      authCalls: 2,
    },
  ];

  for (const entry of HANDLERS) {
    for (const c of cases) {
      const auth = makeAuth(c.authOptions);
      const { store, calls } = makeStore();
      const handler = entry.create({ auth, store });
      const response = await handler(makeRequest({ body: c.body, headers: c.headers }));
      const { text, body } = await readJson(response);
      assert.equal(response.status, c.status, `${entry.name} ${c.label}`);
      assert.deepEqual(body, { ok: false, error: c.error }, `${entry.name} ${c.label}`);
      assert.equal(auth.calls.length, c.authCalls, `${entry.name} ${c.label}`);
      assert.equal(calls.length, 0, `${entry.name} ${c.label}`);
      assert.ok(!text.includes(TOKEN), `${entry.name} ${c.label} token leak`);
      assert.ok(!text.includes('not-json'), `${entry.name} ${c.label} body leak`);
      assert.ok(!text.includes('verify boom'), `${entry.name} ${c.label} error leak`);
      assert.ok(!text.includes('profile boom'), `${entry.name} ${c.label} error leak`);
    }
  }
});

test('7. malformed, non-object and oversize bodies map to 400/413 with zero store calls', async () => {
  const cases = [
    { label: 'malformed json', body: '{not-json', status: 400, error: 'invalid_json' },
    { label: 'array body', body: JSON.stringify([1, 2]), status: 400, error: 'invalid_json' },
    { label: 'null body', body: 'null', status: 400, error: 'invalid_json' },
    { label: 'string body', body: JSON.stringify('text'), status: 400, error: 'invalid_json' },
    {
      label: 'oversize body',
      body: JSON.stringify({ data: 'x'.repeat(65536) }),
      status: 413,
      error: 'payload_too_large',
    },
  ];
  for (const entry of HANDLERS) {
    for (const c of cases) {
      const auth = makeAuth();
      const { store, calls } = makeStore();
      const response = await entry.create({ auth, store })(makeRequest({ body: c.body }));
      const { text, body } = await readJson(response);
      assert.equal(response.status, c.status, `${entry.name} ${c.label}`);
      assert.deepEqual(body, { ok: false, error: c.error }, `${entry.name} ${c.label}`);
      assert.equal(calls.length, 0, `${entry.name} ${c.label}`);
      assert.equal(auth.calls.length, 2, `${entry.name} ${c.label}`);
      assert.equal(response.headers.get('access-control-allow-origin'), '*', `${entry.name} ${c.label}`);
      assert.ok(!text.includes('{not-json'), `${entry.name} ${c.label} raw body leak`);
      assert.ok(!text.includes('xxxx'), `${entry.name} ${c.label} raw body leak`);
    }
  }
});

test('8. unknown top-level keys and missing required fields are rejected with 400 and zero store calls', async () => {
  for (const entry of HANDLERS) {
    const base = entry.validBody();
    const unknownKeyBodies = [
      { ...base, actor_id: USER_ID },
      { ...base, actor: USER_ID },
      { ...base, role: 'admin' },
      { ...base, profile_id: USER_ID },
      { ...base, constructor: 'bad' },
      { ...base, unknown: true },
    ];
    for (const body of unknownKeyBodies) {
      const auth = makeAuth();
      const { store, calls } = makeStore();
      const response = await entry.create({ auth, store })(makeRequest({ body }));
      assert.equal(response.status, 400, entry.name);
      assert.deepEqual(await response.json(), { ok: false, error: 'invalid_request' }, entry.name);
      assert.equal(calls.length, 0, entry.name);
    }

    const { auth, store, calls } = { auth: makeAuth(), ...makeStore() };
    const emptyResponse = await entry.create({ auth, store })(makeRequest({ body: {} }));
    assert.equal(emptyResponse.status, 400, entry.name);
    assert.deepEqual(await emptyResponse.json(), { ok: false, error: 'invalid_request' }, entry.name);
    assert.equal(calls.length, 0, entry.name);
  }

  const missingCases = [
    ['branches-update', { branch: { code: 'x', name: 'Synthetic Branch' } }],
    ['branches-update', { branch_id: null }],
    ['hours-update', { rows: [] }],
    ['hours-update', { action: 'hours' }],
    ['hours-update', { action: 'holidays' }],
    ['staff-update', { member: { active: false } }],
    ['staff-update', { staff_id: null }],
  ];
  for (const [name, body] of missingCases) {
    const entry = HANDLERS.find((h) => h.name === name);
    const { store, calls } = makeStore();
    const response = await entry.create({ auth: makeAuth(), store })(makeRequest({ body }));
    assert.equal(response.status, 400, `${name} ${JSON.stringify(body)}`);
    assert.deepEqual(
      await response.json(),
      { ok: false, error: 'invalid_request' },
      `${name} ${JSON.stringify(body)}`,
    );
    assert.equal(calls.length, 0, name);
  }
});

// ---------------------------------------------------------------------------
// Store failure and result mapping
// ---------------------------------------------------------------------------

test('9. store failures map through mapAdminStoreFailure with fixed safe bodies and no raw error leak', async () => {
  const cases = [
    { error: 'branch_not_found', status: 404, body: { ok: false, error: 'branch_not_found' } },
    { error: 'staff_not_found', status: 404, body: { ok: false, error: 'staff_not_found' } },
    { error: 'invalid_payload', status: 400, body: { ok: false, error: 'invalid_payload' } },
    { error: 'invalid_action', status: 400, body: { ok: false, error: 'invalid_action' } },
    { error: 'invalid_reason', status: 400, body: { ok: false, error: 'invalid_reason' } },
    { error: 'forbidden_actor', status: 403, body: { ok: false, error: 'forbidden' } },
    {
      error: 'stale_catalog_version',
      status: 409,
      body: { ok: false, error: 'stale_catalog_version' },
    },
    {
      error: `raw database failure ${TEST_PHONE} ${TEST_NAME} ${TOKEN}`,
      status: 500,
      body: { ok: false, error: 'internal_error' },
    },
    { error: 'store_error', status: 500, body: { ok: false, error: 'internal_error' } },
    { error: 'rpc_error', status: 500, body: { ok: false, error: 'internal_error' } },
    { error: 'invalid_rpc_response', status: 500, body: { ok: false, error: 'internal_error' } },
  ];
  for (const entry of HANDLERS) {
    for (const c of cases) {
      const auth = makeAuth();
      const { store, calls } = makeStore({
        [entry.method]: async () => ({ ok: false, error: c.error }),
      });
      const response = await entry.create({ auth, store })(
        makeRequest({ body: entry.validBody() }),
      );
      const { text, body } = await readJson(response);
      assert.equal(response.status, c.status, `${entry.name} ${c.error}`);
      assert.deepEqual(body, c.body, `${entry.name} ${c.error}`);
      assert.equal(response.headers.get('access-control-allow-origin'), '*', `${entry.name} ${c.error}`);
      assert.equal(calls.length, 1, `${entry.name} ${c.error}`);
      assert.ok(!text.includes(TEST_PHONE), `${entry.name} phone leak`);
      assert.ok(!text.includes(TEST_PHONE_DIGITS), `${entry.name} phone digits leak`);
      assert.ok(!text.includes(TEST_NAME), `${entry.name} name leak`);
      assert.ok(!text.includes(TOKEN), `${entry.name} token leak`);
      assert.ok(!text.includes('raw database failure'), `${entry.name} raw error leak`);
    }
  }
});

test('10. invalid store results and thrown store errors map to fixed 500 responses without leaks', async () => {
  const badResults = [
    { ok: true, data: { ok: false, changed: true } },
    { ok: true, data: { changed: true } },
    { ok: true, data: [] },
    { ok: true, data: 'text' },
    { ok: true, data: null },
    { ok: true, data: 42 },
    null,
    [],
    'text',
  ];
  for (const entry of HANDLERS) {
    for (const bad of badResults) {
      const auth = makeAuth();
      const { store, calls } = makeStore({
        [entry.method]: async () => bad,
      });
      const response = await entry.create({ auth, store })(
        makeRequest({ body: entry.validBody() }),
      );
      const { body } = await readJson(response);
      assert.equal(response.status, 500, `${entry.name} ${JSON.stringify(bad)}`);
      assert.deepEqual(body, { ok: false, error: 'invalid_response' }, entry.name);
      assert.equal(calls.length, 1, entry.name);
    }

    for (const malformed of [{}, { ok: 'true', data: { ok: true } }]) {
      const auth = makeAuth();
      const { store, calls } = makeStore({
        [entry.method]: async () => malformed,
      });
      const response = await entry.create({ auth, store })(
        makeRequest({ body: entry.validBody() }),
      );
      assert.equal(response.status, 500, `${entry.name} ${JSON.stringify(malformed)}`);
      assert.deepEqual(await response.json(), { ok: false, error: 'internal_error' }, entry.name);
      assert.equal(calls.length, 1, entry.name);
    }

    const auth = makeAuth();
    const { store, calls } = makeStore({
      [entry.method]: async () => {
        throw new Error(`boom ${TEST_PHONE} ${TEST_NAME} ${TOKEN}`);
      },
    });
    const response = await entry.create({ auth, store })(
      makeRequest({ body: entry.validBody() }),
    );
    const { text, body } = await readJson(response);
    assert.equal(response.status, 500, entry.name);
    assert.deepEqual(body, { ok: false, error: 'internal_error' }, entry.name);
    assert.equal(calls.length, 1, entry.name);
    for (const needle of [TEST_PHONE, TEST_PHONE_DIGITS, TEST_NAME, TOKEN, 'boom']) {
      assert.ok(!text.includes(needle), `${entry.name} leak ${needle}`);
    }
  }
});

// ---------------------------------------------------------------------------
// Branches validation and normalisation
// ---------------------------------------------------------------------------

test('11. branches-update creates with null branch_id, normalises fields and passes one verified actor call', async () => {
  const result = await invokeBranches(
    {
      branch_id: null,
      branch: {
        code: 'synthetic_branch',
        name: `  ${TEST_BRANCH_NAME}  `,
        sells: [' Wires ', 'Wires', 'Lighting', ''],
        phone_e164: ` ${TEST_PHONE} `,
        address: ' Synthetic address ',
        landmark: ' Synthetic landmark ',
        hours: ' Mon-Sat 9:00-20:00 ',
        is_head_office: false,
        needs_confirmation: true,
        active: true,
        sort: 4,
      },
    },
    {
      saveBranch: async () => ({ ok: true, data: { ok: true, changed: true, branch: { id: BRANCH_ID } } }),
    },
  );
  assert.equal(result.response.status, 200);
  assert.deepEqual(result.body, { ok: true, changed: true, branch: { id: BRANCH_ID } });
  assert.equal(result.calls.length, 1);
  assert.equal(result.calls[0].method, 'saveBranch');
  assert.deepEqual(result.calls[0].args, [
    USER_ID,
    null,
    {
      code: 'synthetic_branch',
      name: TEST_BRANCH_NAME,
      sells: ['Wires', 'Lighting'],
      phone_e164: TEST_PHONE,
      address: 'Synthetic address',
      landmark: 'Synthetic landmark',
      hours: 'Mon-Sat 9:00-20:00',
      is_head_office: false,
      needs_confirmation: true,
      active: true,
      sort: 4,
    },
  ]);

  const minimal = await invokeBranches({
    branch_id: null,
    branch: {
      code: 'a'.repeat(40),
      name: 'n'.repeat(120),
      sells: [],
      hours: '   ',
      sort: -1000,
    },
  });
  assert.equal(minimal.response.status, 200);
  assert.deepEqual(minimal.calls[0].args, [
    USER_ID,
    null,
    {
      code: 'a'.repeat(40),
      name: 'n'.repeat(120),
      sells: null,
      hours: null,
      sort: -1000,
    },
  ]);

  const maxSort = await invokeBranches({
    branch_id: null,
    branch: { code: 'head_office', name: 'Head Office', sort: 1000, phone_e164: null },
  });
  assert.equal(maxSort.response.status, 200);
  assert.equal(maxSort.calls[0].args[2].sort, 1000);
  assert.equal(maxSort.calls[0].args[2].phone_e164, null);
});

test('12. branches-update updates partially, rejects code changes and rejects invalid create/update payloads', async () => {
  const updated = await invokeBranches({
    branch_id: BRANCH_ID,
    branch: { name: ' Renamed Branch ', active: false, sort: 0 },
  });
  assert.equal(updated.response.status, 200);
  assert.equal(updated.calls.length, 1);
  assert.equal(updated.calls[0].method, 'saveBranch');
  assert.deepEqual(updated.calls[0].args, [
    USER_ID,
    BRANCH_ID,
    { name: 'Renamed Branch', active: false, sort: 0 },
  ]);

  // Code is immutable on update: any code key is rejected.
  for (const branch of [
    { code: 'other_branch', name: 'X' },
    { code: 'synthetic_branch' },
    { code: 'other_branch' },
    { name: 'X', code: 'other_branch' },
  ]) {
    assertInvalid(
      await invokeBranches({ branch_id: BRANCH_ID, branch }),
      `branch update code change ${JSON.stringify(branch)}`,
    );
  }
  assertInvalid(await invokeBranches({ branch_id: BRANCH_ID, branch: {} }), 'empty update branch');

  // Invalid branch ids (null is create semantics, tested separately).
  for (const branchId of ['not-a-uuid', '', '   ', `${BRANCH_ID} `, 123, true, [], {}]) {
    assertInvalid(
      await invokeBranches({ branch_id: branchId, branch: { name: 'X' } }),
      `branch_id=${JSON.stringify(branchId)}`,
    );
  }
  assertInvalid(
    await invokeBranches({ branch_id: null, branch: { name: 'Missing code create' } }),
    'create without code/name',
  );

  // Non-object branch values.
  for (const branch of [null, [], 'text', 42, true, undefined]) {
    const body = branch === undefined ? { branch_id: null } : { branch_id: null, branch };
    assertInvalid(await invokeBranches(body), `branch value=${JSON.stringify(branch)}`);
  }

  const invalidBranches = [
    { name: 'Missing code' },
    { code: 'missing_name' },
    { code: '', name: 'X' },
    { code: 'Head_Office', name: 'X' },
    { code: 'head office', name: 'X' },
    { code: '-head', name: 'X' },
    { code: 'head.office', name: 'X' },
    { code: 'head/office', name: 'X' },
    { code: 'a'.repeat(41), name: 'X' },
    { code: 123, name: 'X' },
    { code: 'x', name: '   ' },
    { code: 'x', name: 'n'.repeat(121) },
    { code: 'x', name: 42 },
    { code: 'x', name: 'X', phone_e164: '919000000705' },
    { code: 'x', name: 'X', phone_e164: '+0190000000' },
    { code: 'x', name: 'X', phone_e164: '+9190000' },
    { code: 'x', name: 'X', phone_e164: '+91 9000000705' },
    { code: 'x', name: 'X', phone_e164: 123 },
    { code: 'x', name: 'X', sells: 'Wires' },
    { code: 'x', name: 'X', sells: Array.from({ length: 21 }, (_, i) => `s${i}`) },
    { code: 'x', name: 'X', sells: ['x'.repeat(81)] },
    { code: 'x', name: 'X', sells: [1] },
    { code: 'x', name: 'X', address: 'a'.repeat(301) },
    { code: 'x', name: 'X', landmark: 'a'.repeat(301) },
    { code: 'x', name: 'X', hours: 'h'.repeat(501) },
    { code: 'x', name: 'X', hours: { mon: '9-5' } },
    { code: 'x', name: 'X', hours: ['9-5'] },
    { code: 'x', name: 'X', is_head_office: 'true' },
    { code: 'x', name: 'X', needs_confirmation: 1 },
    { code: 'x', name: 'X', active: null },
    { code: 'x', name: 'X', sort: -1001 },
    { code: 'x', name: 'X', sort: 1001 },
    { code: 'x', name: 'X', sort: 1.5 },
    { code: 'x', name: 'X', sort: '1' },
    { code: 'x', name: 'X', sort: true },
    { code: 'x', name: 'X', id: USER_ID },
    { code: 'x', name: 'X', updated_by: USER_ID },
  ];
  for (const branch of invalidBranches) {
    assertInvalid(
      await invokeBranches({ branch_id: null, branch }),
      `create branch ${JSON.stringify(branch).slice(0, 80)}`,
    );
  }

  // Unknown keys on update are also rejected with zero store calls.
  for (const branch of [
    { name: 'X', id: USER_ID },
    { name: 'X', updated_at: '2026-01-01T00:00:00Z' },
    { name: 'X', phone: TEST_PHONE },
    { name: 'X', active: 'false' },
    { name: 'X', sort: 1001 },
  ]) {
    assertInvalid(
      await invokeBranches({ branch_id: BRANCH_ID, branch }),
      `update branch ${JSON.stringify(branch)}`,
    );
  }
});

// ---------------------------------------------------------------------------
// Business hours, holidays and action dispatch
// ---------------------------------------------------------------------------

test('13. hours-update action hours accepts 0..7 normalised rows and clears with an empty array', async () => {
  const cleared = await invokeHours({ action: 'hours', rows: [] });
  assert.equal(cleared.response.status, 200);
  assert.equal(cleared.calls.length, 1);
  assert.equal(cleared.calls[0].method, 'saveBusinessHours');
  assert.deepEqual(cleared.calls[0].args, [USER_ID, []]);

  const rows = [
    { day_of_week: 0, closed: true },
    { day_of_week: 1, open_time: '09:00', close_time: '20:00' },
    { day_of_week: 2, closed: false, open_time: '09:00:30', close_time: '20:30:00' },
    { day_of_week: 3, closed: true, open_time: null, close_time: null },
  ];
  const result = await invokeHours({ action: 'hours', rows });
  assert.equal(result.response.status, 200);
  assert.equal(result.calls.length, 1);
  assert.equal(result.calls[0].method, 'saveBusinessHours');
  assert.deepEqual(result.calls[0].args, [
    USER_ID,
    [
      { day_of_week: 0, closed: true, open_time: null, close_time: null },
      { day_of_week: 1, closed: false, open_time: '09:00', close_time: '20:00' },
      { day_of_week: 2, closed: false, open_time: '09:00:30', close_time: '20:30:00' },
      { day_of_week: 3, closed: true, open_time: null, close_time: null },
    ],
  ]);

  const sevenDays = Array.from({ length: 7 }, (_, i) => ({
    day_of_week: i,
    closed: true,
  }));
  const allDays = await invokeHours({ action: 'hours', rows: sevenDays });
  assert.equal(allDays.response.status, 200);
  assert.equal(allDays.calls[0].args[1].length, 7);
});

test('14. hours-update action hours rejects invalid rows, times, duplicates and caps with zero store calls', async () => {
  const invalidRows = [
    null,
    {},
    'rows',
    42,
    Array.from({ length: 8 }, (_, i) => ({ day_of_week: i, closed: true })),
    [{ day_of_week: 7, closed: true }],
    [{ day_of_week: -1, closed: true }],
    [{ day_of_week: 1.5, closed: true }],
    [{ day_of_week: '1', closed: true }],
    [{ closed: true }],
    [{ day_of_week: 1, closed: 'yes' }],
    [{ day_of_week: 1, closed: 1 }],
    [{ day_of_week: 1, closed: null }],
    [{ day_of_week: 1 }],
    [{ day_of_week: 1, closed: false }],
    [{ day_of_week: 1, closed: false, open_time: '09:00' }],
    [{ day_of_week: 1, open_time: '09:00', close_time: '18:00', closed: 'false' }],
    [{ day_of_week: 1, open_time: '9:00', close_time: '18:00' }],
    [{ day_of_week: 1, open_time: '09:00', close_time: '24:00' }],
    [{ day_of_week: 1, open_time: '09:60', close_time: '18:00' }],
    [{ day_of_week: 1, open_time: '', close_time: '18:00' }],
    [
      { day_of_week: 1, open_time: '09:00', close_time: '18:00' },
      { day_of_week: 1, closed: true },
    ],
    [{ day_of_week: 1, closed: true, id: 1 }],
    ['not-an-object'],
    [null],
    [[]],
  ];
  for (const rows of invalidRows) {
    assertInvalid(
      await invokeHours({ action: 'hours', rows }),
      `hours rows=${JSON.stringify(rows).slice(0, 80)}`,
    );
  }
});

test('15. hours-update action holidays accepts 0..200 normalised rows and clears with an empty array', async () => {
  const cleared = await invokeHours({ action: 'holidays', rows: [] });
  assert.equal(cleared.response.status, 200);
  assert.equal(cleared.calls.length, 1);
  assert.equal(cleared.calls[0].method, 'saveHolidays');
  assert.deepEqual(cleared.calls[0].args, [USER_ID, []]);

  const rows = [
    { day: '2026-01-01', name: ' New Year ' },
    { day: '2026-08-15', name: '' },
    { day: '2024-02-29' },
    { day: '2026-12-31', name: null },
  ];
  const result = await invokeHours({ action: 'holidays', rows });
  assert.equal(result.response.status, 200);
  assert.equal(result.calls.length, 1);
  assert.equal(result.calls[0].method, 'saveHolidays');
  assert.deepEqual(result.calls[0].args, [
    USER_ID,
    [
      { day: '2026-01-01', name: 'New Year' },
      { day: '2026-08-15', name: null },
      { day: '2024-02-29', name: null },
      { day: '2026-12-31', name: null },
    ],
  ]);

  const maxRows = Array.from({ length: 200 }, (_, i) => ({
    day: new Date(Date.UTC(2020, 0, 1 + i)).toISOString().slice(0, 10),
  }));
  const atCap = await invokeHours({ action: 'holidays', rows: maxRows });
  assert.equal(atCap.response.status, 200);
  assert.equal(atCap.calls[0].args[1].length, 200);
});

test('16. hours-update action holidays rejects invalid dates/names/duplicates/caps and unknown actions with zero store calls', async () => {
  const invalidRows = [
    null,
    {},
    'rows',
    42,
    [{ name: 'No day' }],
    ...[
      '2023-02-29',
      '2026-13-01',
      '2026-04-31',
      '2026-00-10',
      '2026-1-1',
      '01-01-2026',
      '2026-01-01T00:00:00',
      20260101,
      '',
    ].map((day) => [{ day }]),
    [{ day: '2026-01-01' }, { day: '2026-01-01' }],
    [{ day: '2026-01-01', name: 'n'.repeat(121) }],
    [{ day: '2026-01-01', name: 42 }],
    [{ day: '2026-01-01', name: true }],
    [{ day: '2026-01-01', id: 1 }],
    ['not-an-object'],
    [null],
    [[]],
    Array.from({ length: 201 }, (_, i) => ({
      day: new Date(Date.UTC(2020, 0, 1 + i)).toISOString().slice(0, 10),
    })),
  ];
  for (const rows of invalidRows) {
    assertInvalid(
      await invokeHours({ action: 'holidays', rows }),
      `holidays rows=${JSON.stringify(rows).slice(0, 80)}`,
    );
  }

  // Cross-action rows are rejected by the wrong validator.
  assertInvalid(
    await invokeHours({
      action: 'holidays',
      rows: [{ day_of_week: 1, closed: true }],
    }),
    'holidays with hours row',
  );
  assertInvalid(
    await invokeHours({
      action: 'hours',
      rows: [{ day: '2026-01-01', name: 'New Year' }],
    }),
    'hours with holiday row',
  );

  // Unknown/missing/incorrectly cased actions.
  const badActions = [undefined, null, '', 'Hours', 'HOLIDAYS', 'hours ', 'holidays ', 'other', 42, true, [], {}];
  for (const action of badActions) {
    const body = action === undefined ? { rows: [] } : { action, rows: [] };
    assertInvalid(await invokeHours(body), `action=${JSON.stringify(action)}`);
  }
});

// ---------------------------------------------------------------------------
// Staff validation and normalisation
// ---------------------------------------------------------------------------

test('17. staff-update creates with null staff_id, normalises fields and updates partially', async () => {
  const created = await invokeStaff(
    {
      staff_id: null,
      member: {
        name: `  ${TEST_NAME}  `,
        department: ' Counter ',
        phone_e164: ` ${TEST_PHONE} `,
        days: [5, 1, 3],
        from_time: '09:15',
        to_time: '20:00',
        rank: 2,
        active: true,
      },
    },
    {
      saveStaffMember: async () => ({
        ok: true,
        data: { ok: true, changed: true, staff: { id: STAFF_ID } },
      }),
    },
  );
  assert.equal(created.response.status, 200);
  assert.deepEqual(created.body, { ok: true, changed: true, staff: { id: STAFF_ID } });
  assert.equal(created.calls.length, 1);
  assert.equal(created.calls[0].method, 'saveStaffMember');
  assert.deepEqual(created.calls[0].args, [
    USER_ID,
    null,
    {
      name: TEST_NAME,
      department: 'Counter',
      phone_e164: TEST_PHONE,
      days: [5, 1, 3],
      from_time: '09:15',
      to_time: '20:00',
      rank: 2,
      active: true,
    },
  ]);

  const minimal = await invokeStaff({
    staff_id: null,
    member: {
      name: 'Synthetic Staff',
      phone_e164: TEST_PHONE,
      days: [1],
      from_time: '09:00',
      to_time: '10:00',
    },
  });
  assert.equal(minimal.response.status, 200);
  assert.deepEqual(minimal.calls[0].args, [
    USER_ID,
    null,
    {
      name: 'Synthetic Staff',
      phone_e164: TEST_PHONE,
      days: [1],
      from_time: '09:00',
      to_time: '10:00',
    },
  ]);

  const updated = await invokeStaff({
    staff_id: STAFF_ID,
    member: { active: false, rank: 99 },
  });
  assert.equal(updated.response.status, 200);
  assert.equal(updated.calls.length, 1);
  assert.equal(updated.calls[0].method, 'saveStaffMember');
  assert.deepEqual(updated.calls[0].args, [USER_ID, STAFF_ID, { active: false, rank: 99 }]);
});

test('18. staff-update rejects invalid create/update members, ids and toggles with zero store calls', async () => {
  for (const key of ['name', 'phone_e164', 'days', 'from_time', 'to_time']) {
    const member = validStaff();
    delete member[key];
    assertInvalid(
      await invokeStaff({ staff_id: null, member }),
      `create missing ${key}`,
    );
  }
  assertInvalid(await invokeStaff({ staff_id: null, member: {} }), 'empty create member');
  assertInvalid(
    await invokeStaff({ staff_id: null, member: { active: false } }),
    'create update-only member',
  );

  const invalidMembers = [
    { ...validStaff(), name: '   ' },
    { ...validStaff(), name: 'n'.repeat(121) },
    { ...validStaff(), name: 42 },
    { ...validStaff(), department: 'd'.repeat(81) },
    { ...validStaff(), department: 42 },
    { ...validStaff(), phone_e164: '919000000705' },
    { ...validStaff(), phone_e164: '+0190000000' },
    { ...validStaff(), phone_e164: '+9190000' },
    { ...validStaff(), phone_e164: '91 9000000705' },
    { ...validStaff(), phone_e164: null },
    { ...validStaff(), phone_e164: 42 },
    { ...validStaff(), days: [] },
    { ...validStaff(), days: [0, 0] },
    { ...validStaff(), days: [7] },
    { ...validStaff(), days: [-1] },
    { ...validStaff(), days: [1.5] },
    { ...validStaff(), days: ['1'] },
    { ...validStaff(), days: 'days' },
    { ...validStaff(), days: null },
    { ...validStaff(), from_time: '9:00' },
    { ...validStaff(), from_time: '24:00' },
    { ...validStaff(), from_time: '09:60' },
    { ...validStaff(), from_time: 900 },
    { ...validStaff(), from_time: null },
    { ...validStaff(), to_time: '24:00' },
    { ...validStaff(), to_time: '09:00' },
    { ...validStaff(), rank: 0 },
    { ...validStaff(), rank: 100 },
    { ...validStaff(), rank: 1.5 },
    { ...validStaff(), rank: '2' },
    { ...validStaff(), rank: null },
    { ...validStaff(), active: 'true' },
    { ...validStaff(), active: 1 },
    { ...validStaff(), active: null },
    { ...validStaff(), id: USER_ID },
    { ...validStaff(), updated_by: USER_ID },
    { ...validStaff(), sort: 1 },
  ];
  for (const member of invalidMembers) {
    assertInvalid(
      await invokeStaff({ staff_id: null, member }),
      `create member ${JSON.stringify(member).slice(0, 80)}`,
    );
  }

  const invalidUpdates = [
    {},
    { from_time: '09:00', to_time: '09:00' },
    { from_time: null },
    { to_time: '24:00' },
    { days: [] },
    { days: [1, 1] },
    { days: [7] },
    { phone_e164: '+0190000000' },
    { phone_e164: null },
    { name: 'n'.repeat(121) },
    { name: '   ' },
    { department: 'd'.repeat(81) },
    { rank: 0 },
    { rank: 100 },
    { active: 'false' },
    { id: USER_ID },
    { updated_by: USER_ID },
  ];
  for (const member of invalidUpdates) {
    assertInvalid(
      await invokeStaff({ staff_id: STAFF_ID, member }),
      `update member ${JSON.stringify(member).slice(0, 80)}`,
    );
  }

  for (const staffId of ['not-a-uuid', '', '   ', `${STAFF_ID} `, 123, true, [], {}]) {
    assertInvalid(
      await invokeStaff({ staff_id: staffId, member: { active: false } }),
      `staff_id=${JSON.stringify(staffId)}`,
    );
  }

  for (const member of [null, [], 'text', 42, true]) {
    assertInvalid(
      await invokeStaff({ staff_id: null, member }),
      `member value=${JSON.stringify(member)}`,
    );
  }
});

test('19. responses never contain the token, synthetic PII, bodies or raw store/error text', async () => {
  const piiBody = (entry) => {
    if (entry.name === 'branches-update') {
      return {
        branch_id: BRANCH_ID,
        branch: { name: TEST_NAME, phone_e164: TEST_PHONE, address: 'Synthetic address' },
      };
    }
    if (entry.name === 'hours-update') {
      return {
        action: 'hours',
        rows: [{ day_of_week: 1, open_time: '09:00', close_time: '20:00' }],
      };
    }
    return {
      staff_id: STAFF_ID,
      member: { name: TEST_NAME, phone_e164: TEST_PHONE, active: false },
    };
  };
  const forbidden = [
    TOKEN,
    TEST_PHONE,
    TEST_PHONE_DIGITS,
    TEST_NAME,
    RAW_STORE_DETAIL,
    'Synthetic address',
    'boom',
  ];
  const texts = [];

  for (const entry of HANDLERS) {
    for (const bad of [false, true]) {
      const auth = makeAuth();
      const { store } = makeStore({
        [entry.method]: async () => {
          if (bad) {
            throw new Error(
              `${RAW_STORE_DETAIL} ${TOKEN} ${TEST_PHONE} ${TEST_NAME} boom`,
            );
          }
          return { ok: true, data: { ok: true, changed: true } };
        },
      });
      const response = await entry.create({ auth, store })(makeRequest({ body: piiBody(entry) }));
      texts.push(await response.text());
    }

    const { store: failingStore } = makeStore({
      [entry.method]: async () => ({
        ok: false,
        error: `${RAW_STORE_DETAIL} ${TOKEN} ${TEST_PHONE} ${TEST_NAME}`,
      }),
    });
    const failed = await entry.create({ auth: makeAuth(), store: failingStore })(
      makeRequest({ body: piiBody(entry) }),
    );
    texts.push(await failed.text());

    const invalid = await entry.create({ auth: makeAuth(), store: makeStore().store })(
      makeRequest({
        body: { ...piiBody(entry), unknown: `${TOKEN} ${TEST_PHONE} ${TEST_NAME}` },
      }),
    );
    texts.push(await invalid.text());

    const unauthorized = await entry.create({ auth: makeAuth(), store: makeStore().store })(
      makeRequest({
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(piiBody(entry)),
      }),
    );
    texts.push(await unauthorized.text());
  }

  assert.equal(texts.length, HANDLERS.length * 5);
  for (const text of texts) {
    for (const needle of forbidden) {
      assert.ok(!text.includes(needle), `response leaked ${needle}: ${text}`);
    }
  }
});

// ---------------------------------------------------------------------------
// Thin Deno entry static contracts
// ---------------------------------------------------------------------------

const ORG_ENTRIES = [
  {
    file: 'supabase/functions/branches-update/index.ts',
    name: 'branches-update',
    handlerName: 'createBranchesUpdateHandler',
    requirements: ['UI-08', 'KNOW-01'],
    storeRpcs: ['save_branch'],
  },
  {
    file: 'supabase/functions/hours-update/index.ts',
    name: 'hours-update',
    handlerName: 'createHoursUpdateHandler',
    requirements: ['UI-09', 'OPS-01', 'KNOW-01'],
    storeRpcs: ['save_business_hours', 'save_holidays'],
  },
  {
    file: 'supabase/functions/staff-update/index.ts',
    name: 'staff-update',
    handlerName: 'createStaffUpdateHandler',
    requirements: ['UI-09', 'OPS-01'],
    storeRpcs: ['save_staff_member'],
  },
];

const ALL_ORG_HANDLER_NAMES = ORG_ENTRIES.map((entry) => entry.handlerName);

const FORBIDDEN_ORG_ENV_NAMES = [
  'SARVAM_API_KEY',
  'TOOL_SECRET',
  'CRON_SECRET',
  'SARVAM_WEBHOOK_SIGNING_SECRET',
  'TICKET_TOOL_MODE',
  'START_HOOK_MODE',
  'SUPABASE_ANON_KEY',
];

const FORBIDDEN_ENTRY_PATTERNS = [
  'console.',
  'process.env',
  'fetch(',
  'verifyJwt',
  'supabase.auth.getUser',
  '.from(',
  '.rpc(',
  '.env.local',
  'require(',
  'import(',
  'JSON.parse',
  'request.json',
  'readJsonBody',
];

function envReads(source) {
  return [...source.matchAll(/Deno\.env\.get\('([^']+)'\)/g)]
    .map((match) => match[1])
    .sort();
}

test('20. all three org entries exist, import pinned supabase-js and wire matching handler and shared adapters', () => {
  for (const entry of ORG_ENTRIES) {
    assert.ok(existsSync(path.join(root, entry.file)), `${entry.name} entry must exist`);
    const source = read(entry.file);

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

    assert.ok(
      source.includes(
        `import { ${entry.handlerName} } from '../_shared/org-handlers.ts';`,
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
        "import { createSupabaseAdminStore } from '../_shared/admin-store-supabase.ts';",
      ),
      `${entry.name} imports createSupabaseAdminStore`,
    );
    assert.ok(
      source.includes(`${entry.handlerName}({`),
      `${entry.name} calls its handler factory`,
    );
    assert.ok(
      source.includes(`const handler = ${entry.handlerName}({`),
      `${entry.name} creates its matching handler with injected adapters`,
    );
    for (const other of ALL_ORG_HANDLER_NAMES) {
      if (other === entry.handlerName) continue;
      assert.ok(!source.includes(other), `${entry.name} must not reference ${other}`);
    }
  }
});

test('21. org entries read only SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY and stay thin and secret-free', () => {
  for (const entry of ORG_ENTRIES) {
    const source = read(entry.file);

    assert.deepEqual(
      envReads(source),
      ['SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_URL'],
      `${entry.name} reads only the two allowed env names`,
    );
    assert.equal(
      (source.match(/Deno\.env\b/g) ?? []).length,
      2,
      `${entry.name} has no extra Deno.env accesses`,
    );
    for (const envName of ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY']) {
      assert.ok(
        source.includes(`Deno.env.get('${envName}')`),
        `${entry.name} reads ${envName}`,
      );
    }
    for (const forbidden of FORBIDDEN_ORG_ENV_NAMES) {
      assert.ok(!source.includes(forbidden), `${entry.name} must not mention ${forbidden}`);
    }

    for (const forbidden of FORBIDDEN_ENTRY_PATTERNS) {
      assert.ok(
        !source.includes(forbidden),
        `${entry.name} must not contain ${forbidden}`,
      );
    }
    assert.ok(!source.includes('node:'), `${entry.name} must not import Node modules`);
    assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(source), `${entry.name} no sk_ literal`);
    assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(source), `${entry.name} no whsec_ literal`);
    assert.ok(
      !/Bearer\s+[A-Za-z0-9._-]{10,}/.test(source),
      `${entry.name} no bearer token literal`,
    );
    assert.ok(!source.includes('${'), `${entry.name} must not use string interpolation`);
  }
});

test('22. org entries document route, requirements, --no-verify-jwt, handler-side Bearer auth and browser invoke contract', () => {
  for (const entry of ORG_ENTRIES) {
    const source = read(entry.file);
    assert.ok(source.includes('--no-verify-jwt'), `${entry.name} documents --no-verify-jwt`);
    assert.ok(source.includes('Authorization'), `${entry.name} documents Authorization header`);
    assert.ok(source.includes('Bearer'), `${entry.name} documents Bearer token`);
    assert.ok(source.includes('active profile'), `${entry.name} documents active profile check`);
    assert.ok(source.includes('getUser'), `${entry.name} documents Supabase Auth getUser`);
    assert.ok(
      source.includes(`Route: POST /functions/v1/${entry.name}`),
      `${entry.name} documents its route`,
    );
    assert.ok(
      source.includes('invokeDashboardFunction'),
      `${entry.name} documents the browser invoke helper`,
    );
    assert.ok(source.includes('publishable apikey'), `${entry.name} documents apikey header`);
    assert.ok(source.includes('admin'), `${entry.name} documents admin role restriction`);
    assert.ok(source.includes('manager'), `${entry.name} documents manager role restriction`);
    for (const requirement of entry.requirements) {
      assert.ok(
        source.includes(requirement),
        `${entry.name} links requirement ${requirement}`,
      );
    }
    for (const rpc of entry.storeRpcs) {
      assert.ok(source.includes(rpc), `${entry.name} documents RPC ${rpc}`);
    }
    assert.ok(
      source.includes('../_shared/org-handlers.ts'),
      `${entry.name} documents shared handler module`,
    );
  }
});

test('23. misconfigured guard is constant, non-interpolated, CORS-aware and wired to adapters and Deno.serve', () => {
  for (const entry of ORG_ENTRIES) {
    const source = read(entry.file);

    assert.ok(
      source.includes("JSON.stringify({ ok: false, error: 'server_misconfigured' })"),
      `${entry.name} guard returns the constant misconfigured body`,
    );
    assert.ok(source.includes('status: 500'), `${entry.name} guard uses status 500`);
    assert.equal(
      (source.match(/new Response\(/g) ?? []).length,
      1,
      `${entry.name} has one Response construction (the misconfigured guard)`,
    );
    assert.ok(
      source.includes('Deno.serve((req) => misconfiguredResponse(req))'),
      `${entry.name} serves the constant guard when misconfigured`,
    );
    assert.ok(
      source.includes('Deno.serve((req) => handler(req))'),
      `${entry.name} delegates requests to the handler`,
    );
    assert.ok(source.includes("req.method === 'OPTIONS'"), `${entry.name} guard handles OPTIONS`);
    assert.ok(source.includes("'access-control-allow-origin': '*'"), `${entry.name} guard sets allow-origin`);
    assert.ok(
      source.includes("'access-control-allow-methods': 'POST, OPTIONS'"),
      `${entry.name} guard sets allow-methods`,
    );
    assert.ok(
      source.includes("'access-control-allow-headers': 'authorization, apikey, content-type'"),
      `${entry.name} guard sets allow-headers`,
    );
    assert.ok(source.includes('status: 204'), `${entry.name} guard returns 204 for OPTIONS`);
    assert.ok(source.includes('status: 500'), `${entry.name} guard returns 500 for misconfigured requests`);

    assert.ok(
      source.includes("const supabaseUrl = Deno.env.get('SUPABASE_URL');"),
      `${entry.name} reads SUPABASE_URL`,
    );
    assert.ok(
      source.includes("const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');"),
      `${entry.name} reads SUPABASE_SERVICE_ROLE_KEY`,
    );

    const guardLine = source
      .split(/\r?\n/)
      .find((line) => line.includes("error: 'server_misconfigured'"));
    assert.ok(guardLine, `${entry.name} guard line exists`);
    for (const envName of ['supabaseUrl', 'serviceRoleKey']) {
      assert.ok(
        !guardLine.includes(envName),
        `${entry.name} guard line must not reference ${envName}`,
      );
    }
    const responseLine = source
      .split(/\r?\n/)
      .find((line) => line.includes('new Response('));
    assert.ok(responseLine, `${entry.name} response line exists`);
    for (const envName of ['supabaseUrl', 'serviceRoleKey']) {
      assert.ok(
        !responseLine.includes(envName),
        `${entry.name} response line must not reference ${envName}`,
      );
    }

    assert.ok(
      source.includes('createClient(supabaseUrl, serviceRoleKey, {'),
      `${entry.name} creates the service client from env names only`,
    );
    assert.ok(source.includes('persistSession: false'), `${entry.name} disables session persistence`);
    assert.ok(
      source.includes('autoRefreshToken: false'),
      `${entry.name} disables auto refresh`,
    );
    assert.ok(
      source.includes('auth: createSupabaseDashboardAuth(client)'),
      `${entry.name} wires the Supabase auth adapter`,
    );
    assert.ok(
      source.includes('store: createSupabaseAdminStore(client)'),
      `${entry.name} wires the Supabase admin store adapter`,
    );
  }
});

test('24. org-handlers.ts remains pure and exports the three factories referenced by the entries', () => {
  const source = read('supabase/functions/_shared/org-handlers.ts');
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
    'new Response(',
    'dashboard-auth-supabase',
    'admin-store-supabase',
  ]) {
    assert.ok(!source.includes(forbidden), `org-handlers.ts must not contain ${forbidden}`);
  }
  assert.ok(source.includes("from './dashboard-auth.ts'"));
  assert.ok(source.includes("from './editor-rules.ts'"));
  assert.ok(source.includes("preflightResponse(['POST'])"));
  for (const entry of ORG_ENTRIES) {
    assert.ok(source.includes(`export function ${entry.handlerName}(`));
  }
});

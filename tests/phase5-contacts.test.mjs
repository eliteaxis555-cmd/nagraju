// Zero-dependency unit tests for the Phase 5 contacts-domain HTTP handlers
// (UI-04, UI-14, PRIV-05, CALLER-06, T-5-13..T-5-17).
// Run with: node --test tests/phase5-contacts.test.mjs
//
// Fake auth/store adapters and Request/Response only; no network, database,
// credentials or env-file reads. Synthetic test values only.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createContactsUpdateHandler,
  createContactBlockHandler,
  createContactNoteHandler,
  createLeadScoreOverrideHandler,
  createContactEraseHandler,
} from '../supabase/functions/_shared/contacts-handlers.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const TOKEN = 'tok-synthetic-1';
const USER_ID = '00000000-0000-4000-8000-000000000501';
const CONTACT_ID = '00000000-0000-4000-8000-000000000510';
const OTHER_ID = '00000000-0000-4000-8000-000000000599';

const TEST_PHONE = '+919000000001';
const TEST_PHONE_DIGITS = '9000000001';
const TEST_NAME = 'Synthetic Caller';
const TEST_ALIAS = 'Synthetic Alias';
const TEST_NOTE = 'Synthetic contact note body';
const TEST_REASON = 'Synthetic reason text';

const STORE_METHODS = [
  'updateContact',
  'setContactBlock',
  'addContactNote',
  'overrideLeadScore',
  'eraseContact',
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
      if (profile === null) return null;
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
  return new Request('https://example.test/functions/v1/contacts-test', init);
}

async function readJson(response) {
  const text = await response.text();
  return { text, body: JSON.parse(text) };
}

const HANDLERS = [
  {
    name: 'contacts-update',
    create: createContactsUpdateHandler,
    method: 'updateContact',
    validBody: () => ({ contact_id: CONTACT_ID, patch: { name: TEST_NAME } }),
    expectedArgs: () => [USER_ID, CONTACT_ID, { name: TEST_NAME }],
  },
  {
    name: 'contact-block',
    create: createContactBlockHandler,
    method: 'setContactBlock',
    validBody: () => ({ contact_id: CONTACT_ID, blocked: true, reason: TEST_REASON }),
    expectedArgs: () => [USER_ID, CONTACT_ID, true, TEST_REASON],
  },
  {
    name: 'contact-notes',
    create: createContactNoteHandler,
    method: 'addContactNote',
    validBody: () => ({ contact_id: CONTACT_ID, body: TEST_NOTE }),
    expectedArgs: () => [USER_ID, CONTACT_ID, TEST_NOTE],
  },
  {
    name: 'lead-score-override',
    create: createLeadScoreOverrideHandler,
    method: 'overrideLeadScore',
    validBody: () => ({ contact_id: CONTACT_ID, action: 'lock', reason: TEST_REASON }),
    expectedArgs: () => [USER_ID, CONTACT_ID, 'lock', TEST_REASON],
  },
  {
    name: 'contact-erase',
    create: createContactEraseHandler,
    method: 'eraseContact',
    validBody: () => ({ contact_id: CONTACT_ID, reason: TEST_REASON }),
    expectedArgs: () => [USER_ID, CONTACT_ID, TEST_REASON],
  },
];

// ---------------------------------------------------------------------------
// Static source assertions
// ---------------------------------------------------------------------------

test('1. contacts-handlers.ts stays pure, imports dashboard-auth helpers and exports five factories', () => {
  const rel = 'supabase/functions/_shared/contacts-handlers.ts';
  assert.ok(existsSync(path.join(root, rel)), 'contacts-handlers.ts must exist');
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
    'dashboard-store-supabase',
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
    'mapStoreFailure',
    'methodNotAllowed',
    'readJsonBody',
  ]) {
    assert.ok(source.includes(helper), `imports/uses ${helper}`);
  }

  for (const factory of [
    'createContactsUpdateHandler',
    'createContactBlockHandler',
    'createContactNoteHandler',
    'createLeadScoreOverrideHandler',
    'createContactEraseHandler',
  ]) {
    assert.ok(
      source.includes(`export function ${factory}(`),
      `exports ${factory}`,
    );
  }
  assert.equal(
    (source.match(/\['admin', 'manager'\]/g) ?? []).length,
    4,
    'four handlers restrict roles to admin and manager',
  );
  assert.equal(
    (source.match(/\['admin', 'manager', 'agent'\]/g) ?? []).length,
    1,
    'exactly one handler allows admin, manager and agent',
  );
  assert.ok(source.includes('profile.id'), 'actor is derived from verified profile id');
  assert.equal(
    (source.match(/verifiedActorId\(profile\)/g) ?? []).length,
    5,
    'every handler derives the actor from the verified profile',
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

test('3. role matrix: admin and manager allowed all; agent only contact-notes; viewer denied all', async () => {
  const allowedRoles = {
    'contacts-update': ['admin', 'manager'],
    'contact-block': ['admin', 'manager'],
    'contact-notes': ['admin', 'manager', 'agent'],
    'lead-score-override': ['admin', 'manager'],
    'contact-erase': ['admin', 'manager'],
  };
  for (const role of ['admin', 'manager', 'agent', 'viewer']) {
    for (const entry of HANDLERS) {
      const auth = makeAuth({ profile: { id: USER_ID, role, active: true } });
      const { store, calls } = makeStore();
      const handler = entry.create({ auth, store });
      const response = await handler(makeRequest({ body: entry.validBody() }));
      const { body } = await readJson(response);
      const allowed = allowedRoles[entry.name].includes(role);

      if (allowed) {
        assert.equal(response.status, 200, `${entry.name} ${role}`);
        assert.equal(calls.length, 1, `${entry.name} ${role}`);
        assert.equal(calls[0].method, entry.method, `${entry.name} ${role}`);
        assert.equal(calls[0].args[0], USER_ID, `${entry.name} ${role}`);
      } else {
        assert.equal(response.status, 403, `${entry.name} ${role}`);
        assert.deepEqual(body, { ok: false, error: 'forbidden' }, `${entry.name} ${role}`);
        assert.equal(calls.length, 0, `${entry.name} ${role}`);
      }
    }
  }
});

test('4. non-POST requests return 405 with Allow POST before any auth or store call', async () => {
  for (const entry of HANDLERS) {
    for (const method of ['GET', 'PUT', 'DELETE']) {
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

test('4b. OPTIONS preflight returns 204 CORS headers before auth/store and JSON responses set allow-origin', async () => {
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
  }
});

test('5. auth failures return 401/403 before body validation and zero store calls even for malformed bodies', async () => {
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
    {
      label: 'viewer profile',
      authOptions: { profile: { id: USER_ID, role: 'viewer', active: true } },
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
      const response = await handler(
        makeRequest({ body: c.body, headers: c.headers }),
      );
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

  // Agent is denied on every handler except contact-notes even with malformed body.
  for (const entry of HANDLERS) {
    if (entry.name === 'contact-notes') continue;
    const auth = makeAuth({ profile: { id: USER_ID, role: 'agent', active: true } });
    const { store, calls } = makeStore();
    const response = await entry.create({ auth, store })(
      makeRequest({ body: '{not-json' }),
    );
    assert.equal(response.status, 403, entry.name);
    assert.deepEqual(await response.json(), { ok: false, error: 'forbidden' }, entry.name);
    assert.equal(calls.length, 0, entry.name);
  }
});

test('6. malformed, non-object and oversize bodies map to 400/413 with zero store calls', async () => {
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
      assert.ok(!text.includes('{not-json'), `${entry.name} ${c.label} raw body leak`);
    }
  }
});

test('7. unknown top-level keys and invalid contact ids are rejected with 400 and zero store calls', async () => {
  for (const entry of HANDLERS) {
    const base = entry.validBody();
    const unknownKeyBodies = [
      { ...base, actor_id: USER_ID },
      { ...base, actor: USER_ID },
      { ...base, role: 'admin' },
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

    for (const badId of ['not-a-uuid', '', '   ', `${CONTACT_ID} `, 123, null]) {
      const auth = makeAuth();
      const { store, calls } = makeStore();
      const response = await entry.create({ auth, store })(
        makeRequest({ body: { ...base, contact_id: badId } }),
      );
      assert.equal(response.status, 400, `${entry.name} contact_id=${String(badId)}`);
      assert.deepEqual(
        await response.json(),
        { ok: false, error: 'invalid_request' },
        `${entry.name} contact_id=${String(badId)}`,
      );
      assert.equal(calls.length, 0, entry.name);
    }
  }

  // Missing required top-level fields are rejected.
  const missingCases = [
    ['contacts-update', { contact_id: CONTACT_ID }],
    ['contacts-update', { patch: { name: TEST_NAME } }],
    ['contact-block', { contact_id: CONTACT_ID }],
    ['contact-notes', { contact_id: CONTACT_ID }],
    ['lead-score-override', { contact_id: CONTACT_ID, action: 'lock' }],
    ['contact-erase', { contact_id: CONTACT_ID }],
  ];
  for (const [name, body] of missingCases) {
    const entry = HANDLERS.find((h) => h.name === name);
    const { store, calls } = makeStore();
    const response = await entry.create({ auth: makeAuth(), store })(makeRequest({ body }));
    assert.equal(response.status, 400, name);
    assert.deepEqual(await response.json(), { ok: false, error: 'invalid_request' }, name);
    assert.equal(calls.length, 0, name);
  }
});

// ---------------------------------------------------------------------------
// Store failure and result mapping
// ---------------------------------------------------------------------------

test('8. store failures map through mapStoreFailure with fixed safe bodies and no raw error leak', async () => {
  const cases = [
    { error: 'contact_not_found', status: 404, body: { ok: false, error: 'contact_not_found' } },
    { error: 'forbidden_actor', status: 403, body: { ok: false, error: 'forbidden' } },
    { error: 'invalid_reason', status: 400, body: { ok: false, error: 'invalid_reason' } },
    { error: 'invalid_note', status: 400, body: { ok: false, error: 'invalid_note' } },
    { error: 'invalid_action', status: 400, body: { ok: false, error: 'invalid_action' } },
    { error: 'invalid_payload', status: 400, body: { ok: false, error: 'invalid_payload' } },
    {
      error: `raw database failure ${TEST_PHONE} ${TEST_NAME} ${TOKEN}`,
      status: 500,
      body: { ok: false, error: 'internal_error' },
    },
    { error: 'store_error', status: 500, body: { ok: false, error: 'internal_error' } },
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
      assert.equal(calls.length, 1, `${entry.name} ${c.error}`);
      assert.ok(!text.includes(TEST_PHONE), `${entry.name} phone leak`);
      assert.ok(!text.includes(TEST_NAME), `${entry.name} name leak`);
      assert.ok(!text.includes(TOKEN), `${entry.name} token leak`);
      assert.ok(!text.includes('raw database failure'), `${entry.name} raw error leak`);
    }
  }
});

test('9. invalid store data, non-object results and thrown store errors map to fixed 500 responses', async () => {
  const badResults = [
    { ok: true, data: { ok: false, changed: true } },
    { ok: true, data: { changed: true } },
    { ok: true, data: [] },
    { ok: true, data: 'text' },
    { ok: true, data: null },
    { ok: true, data: 42 },
    null,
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

    const auth = makeAuth();
    const { store, calls } = makeStore({
      [entry.method]: async () => {
        throw new Error(`boom ${TEST_PHONE} ${TEST_NAME} ${TEST_NOTE} ${TOKEN}`);
      },
    });
    const response = await entry.create({ auth, store })(
      makeRequest({ body: entry.validBody() }),
    );
    const { text, body } = await readJson(response);
    assert.equal(response.status, 500, entry.name);
    assert.deepEqual(body, { ok: false, error: 'internal_error' }, entry.name);
    assert.equal(calls.length, 1, entry.name);
    for (const needle of [TEST_PHONE, TEST_PHONE_DIGITS, TEST_NAME, TEST_NOTE, TOKEN, 'boom']) {
      assert.ok(!text.includes(needle), `${entry.name} leak ${needle}`);
    }
  }
});

// ---------------------------------------------------------------------------
// Per-handler validation and normalisation
// ---------------------------------------------------------------------------

async function invokeUpdate(body) {
  const auth = makeAuth();
  const { store, calls } = makeStore();
  const response = await createContactsUpdateHandler({ auth, store })(makeRequest({ body }));
  const { text, body: parsed } = await readJson(response);
  return { response, text, body: parsed, calls, auth };
}

async function invokeBlock(body) {
  const auth = makeAuth();
  const { store, calls } = makeStore();
  const response = await createContactBlockHandler({ auth, store })(makeRequest({ body }));
  const { text, body: parsed } = await readJson(response);
  return { response, text, body: parsed, calls, auth };
}

async function invokeNote(body) {
  const auth = makeAuth();
  const { store, calls } = makeStore();
  const response = await createContactNoteHandler({ auth, store })(makeRequest({ body }));
  const { text, body: parsed } = await readJson(response);
  return { response, text, body: parsed, calls, auth };
}

async function invokeScore(body) {
  const auth = makeAuth();
  const { store, calls } = makeStore();
  const response = await createLeadScoreOverrideHandler({ auth, store })(makeRequest({ body }));
  const { text, body: parsed } = await readJson(response);
  return { response, text, body: parsed, calls, auth };
}

async function invokeErase(body) {
  const auth = makeAuth();
  const { store, calls } = makeStore();
  const response = await createContactEraseHandler({ auth, store })(makeRequest({ body }));
  const { text, body: parsed } = await readJson(response);
  return { response, text, body: parsed, calls, auth };
}

function assertInvalid(result, label) {
  assert.equal(result.response.status, 400, label);
  assert.deepEqual(result.body, { ok: false, error: 'invalid_request' }, label);
  assert.equal(result.calls.length, 0, label);
}

test('10. contacts-update rejects empty patches, unknown patch keys and invalid field types/lengths', async () => {
  for (const patch of [
    undefined,
    null,
    [],
    'text',
    42,
    {},
    { assigned_to: USER_ID },
    { blocked: true },
    { do_not_call: true },
    { score: 100 },
    { id: CONTACT_ID },
    { reason: TEST_REASON },
  ]) {
    const body = patch === undefined ? { contact_id: CONTACT_ID } : { contact_id: CONTACT_ID, patch };
    const result = await invokeUpdate(body);
    assertInvalid(result, `patch=${JSON.stringify(patch)}`);
  }

  for (const badName of ['n'.repeat(201), 123, true, [], {}]) {
    assertInvalid(
      await invokeUpdate({ contact_id: CONTACT_ID, patch: { name: badName } }),
      `name=${String(badName)}`,
    );
  }

  for (const badEmail of [
    'not-an-email',
    'a@b',
    'a b@c.co',
    '@b.co',
    'a@b.',
    `${'a'.repeat(320)}@b.co`,
    123,
    [],
    {},
  ]) {
    assertInvalid(
      await invokeUpdate({ contact_id: CONTACT_ID, patch: { email: badEmail } }),
      `email=${String(badEmail)}`,
    );
  }

  for (const badLanguage of ['l'.repeat(41), 123, [], {}]) {
    assertInvalid(
      await invokeUpdate({ contact_id: CONTACT_ID, patch: { language: badLanguage } }),
      `language=${String(badLanguage)}`,
    );
  }

  for (const key of ['aliases', 'tags']) {
    for (const bad of ['a', 123, {}, true, ['a', 1], [null], [{}], ['x'.repeat(81)]]) {
      assertInvalid(
        await invokeUpdate({ contact_id: CONTACT_ID, patch: { [key]: bad } }),
        `${key}=${JSON.stringify(bad)}`,
      );
    }
    const tooMany = Array.from({ length: 51 }, (_, index) => `item-${index}`);
    assertInvalid(
      await invokeUpdate({ contact_id: CONTACT_ID, patch: { [key]: tooMany } }),
      `${key} over 50 entries`,
    );
  }

  for (const badVip of ['true', 1, 0, null, []]) {
    assertInvalid(
      await invokeUpdate({ contact_id: CONTACT_ID, patch: { is_vip: badVip } }),
      `is_vip=${JSON.stringify(badVip)}`,
    );
  }

  // A valid field alongside an invalid field still rejects with zero store calls.
  assertInvalid(
    await invokeUpdate({
      contact_id: CONTACT_ID,
      patch: { name: TEST_NAME, is_vip: 'yes' },
    }),
    'mixed valid/invalid patch',
  );
});

test('11. contacts-update trims, clears nulls, dedupes arrays in fixed key order and passes only provided keys', async () => {
  const result = await invokeUpdate({
    contact_id: CONTACT_ID,
    patch: {
      is_vip: true,
      tags: [' t1 ', 't1', '', 't2'],
      aliases: [' b ', 'a', 'b', ' a '],
      language: ' Telugu ',
      email: ' user@example.test ',
      name: '  Synthetic Caller  ',
    },
  });
  assert.equal(result.response.status, 200);
  assert.equal(result.calls.length, 1);
  assert.equal(result.calls[0].method, 'updateContact');
  const [actor, contactId, patch] = result.calls[0].args;
  assert.equal(actor, USER_ID);
  assert.equal(contactId, CONTACT_ID);
  assert.deepEqual(patch, {
    name: 'Synthetic Caller',
    email: 'user@example.test',
    language: 'Telugu',
    aliases: ['b', 'a'],
    tags: ['t1', 't2'],
    is_vip: true,
  });
  assert.deepEqual(Object.keys(patch), [
    'name',
    'email',
    'language',
    'aliases',
    'tags',
    'is_vip',
  ]);

  const clears = await invokeUpdate({
    contact_id: CONTACT_ID,
    patch: {
      name: '   ',
      email: '',
      language: '  ',
      aliases: null,
      tags: null,
      is_vip: false,
    },
  });
  assert.equal(clears.response.status, 200);
  assert.deepEqual(clears.calls[0].args, [
    USER_ID,
    CONTACT_ID,
    {
      name: null,
      email: null,
      language: null,
      aliases: [],
      tags: [],
      is_vip: false,
    },
  ]);

  const partial = await invokeUpdate({
    contact_id: CONTACT_ID,
    patch: { name: null, tags: [] },
  });
  assert.equal(partial.response.status, 200);
  assert.deepEqual(partial.calls[0].args, [
    USER_ID,
    CONTACT_ID,
    { name: null, tags: [] },
  ]);
  assert.deepEqual(Object.keys(partial.calls[0].args[2]), ['name', 'tags']);

  const exactLimits = await invokeUpdate({
    contact_id: CONTACT_ID,
    patch: {
      name: 'n'.repeat(200),
      email: `${'a'.repeat(314)}@b.co`,
      language: 'l'.repeat(40),
      aliases: ['x'.repeat(80)],
      tags: Array.from({ length: 50 }, (_, index) => `tag-${index}`),
    },
  });
  assert.equal(exactLimits.response.status, 200, 'exact length limits accepted');
});

test('12. contact-block requires a trimmed 1-500 reason for blocking and ignores reason to null when unblocking', async () => {
  for (const reason of [undefined, null, '', '   ', 'r'.repeat(501)]) {
    const body =
      reason === undefined
        ? { contact_id: CONTACT_ID, blocked: true }
        : { contact_id: CONTACT_ID, blocked: true, reason };
    assertInvalid(await invokeBlock(body), `blocked true reason=${String(reason)}`);
  }
  for (const badReason of [123, true, [], {}]) {
    assertInvalid(
      await invokeBlock({ contact_id: CONTACT_ID, blocked: true, reason: badReason }),
      `bad reason type ${JSON.stringify(badReason)}`,
    );
  }
  for (const badBlocked of [1, 0, 'true', null, [], {}]) {
    assertInvalid(
      await invokeBlock({ contact_id: CONTACT_ID, blocked: badBlocked, reason: TEST_REASON }),
      `blocked=${JSON.stringify(badBlocked)}`,
    );
  }

  const blocked = await invokeBlock({
    contact_id: CONTACT_ID,
    blocked: true,
    reason: `  ${TEST_REASON}  `,
  });
  assert.equal(blocked.response.status, 200);
  assert.deepEqual(blocked.calls[0].args, [USER_ID, CONTACT_ID, true, TEST_REASON]);

  const blocked500 = await invokeBlock({
    contact_id: CONTACT_ID,
    blocked: true,
    reason: 'r'.repeat(500),
  });
  assert.equal(blocked500.response.status, 200);
  assert.equal(blocked500.calls[0].args[3].length, 500);

  const unblocked = await invokeBlock({
    contact_id: CONTACT_ID,
    blocked: false,
    reason: 'ignored reason',
  });
  assert.equal(unblocked.response.status, 200);
  assert.deepEqual(unblocked.calls[0].args, [USER_ID, CONTACT_ID, false, null]);

  const unblockedNoReason = await invokeBlock({
    contact_id: CONTACT_ID,
    blocked: false,
  });
  assert.equal(unblockedNoReason.response.status, 200);
  assert.deepEqual(unblockedNoReason.calls[0].args, [USER_ID, CONTACT_ID, false, null]);

  const unblockedLongReason = await invokeBlock({
    contact_id: CONTACT_ID,
    blocked: false,
    reason: 'r'.repeat(600),
  });
  assert.equal(unblockedLongReason.response.status, 200);
  assert.deepEqual(unblockedLongReason.calls[0].args, [USER_ID, CONTACT_ID, false, null]);

  assertInvalid(
    await invokeBlock({ contact_id: CONTACT_ID, blocked: false, reason: 123 }),
    'unblock non-string reason type',
  );
});

test('13. contact-notes accepts trimmed bodies 1-2000 chars and rejects blank, overlong or non-string bodies', async () => {
  for (const body of [undefined, null, '', '   ', 123, true, [], {}, 'n'.repeat(2001)]) {
    const requestBody = body === undefined ? { contact_id: CONTACT_ID } : { contact_id: CONTACT_ID, body };
    assertInvalid(await invokeNote(requestBody), `note body=${String(body).slice(0, 20)}`);
  }

  const trimmed = await invokeNote({
    contact_id: CONTACT_ID,
    body: `  ${TEST_NOTE}  `,
  });
  assert.equal(trimmed.response.status, 200);
  assert.deepEqual(trimmed.calls[0].args, [USER_ID, CONTACT_ID, TEST_NOTE]);

  const max = await invokeNote({ contact_id: CONTACT_ID, body: 'n'.repeat(2000) });
  assert.equal(max.response.status, 200);
  assert.equal(max.calls[0].args[2].length, 2000);
});

test('14. lead-score-override accepts strict lock/unlock after trim with trimmed 1-500 reason', async () => {
  for (const action of ['LOCK', 'Lock', 'delete', '', '  ', null, 123, []]) {
    assertInvalid(
      await invokeScore({ contact_id: CONTACT_ID, action, reason: TEST_REASON }),
      `action=${JSON.stringify(action)}`,
    );
  }
  for (const reason of [undefined, null, '', '   ', 'r'.repeat(501), 123, [], {}]) {
    const body =
      reason === undefined
        ? { contact_id: CONTACT_ID, action: 'lock' }
        : { contact_id: CONTACT_ID, action: 'lock', reason };
    assertInvalid(await invokeScore(body), `score reason=${String(reason)}`);
  }

  const lock = await invokeScore({
    contact_id: CONTACT_ID,
    action: 'lock',
    reason: `  ${TEST_REASON}  `,
  });
  assert.equal(lock.response.status, 200);
  assert.deepEqual(lock.calls[0].args, [USER_ID, CONTACT_ID, 'lock', TEST_REASON]);

  const unlock = await invokeScore({
    contact_id: CONTACT_ID,
    action: 'unlock',
    reason: 'r'.repeat(500),
  });
  assert.equal(unlock.response.status, 200);
  assert.equal(unlock.calls[0].args[2], 'unlock');
  assert.equal(unlock.calls[0].args[3].length, 500);

  const trimmedAction = await invokeScore({
    contact_id: CONTACT_ID,
    action: '  lock  ',
    reason: TEST_REASON,
  });
  assert.equal(trimmedAction.response.status, 200);
  assert.equal(trimmedAction.calls[0].args[2], 'lock');
});

test('15. contact-erase requires a trimmed 1-500 reason', async () => {
  for (const reason of [undefined, null, '', '   ', 'r'.repeat(501), 123, true, [], {}]) {
    const body =
      reason === undefined ? { contact_id: CONTACT_ID } : { contact_id: CONTACT_ID, reason };
    assertInvalid(await invokeErase(body), `erase reason=${String(reason)}`);
  }

  const trimmed = await invokeErase({
    contact_id: CONTACT_ID,
    reason: `  ${TEST_REASON}  `,
  });
  assert.equal(trimmed.response.status, 200);
  assert.deepEqual(trimmed.calls[0].args, [USER_ID, CONTACT_ID, TEST_REASON]);

  const max = await invokeErase({ contact_id: CONTACT_ID, reason: 'r'.repeat(500) });
  assert.equal(max.response.status, 200);
  assert.equal(max.calls[0].args[2].length, 500);
});

test('16. responses never contain the token, synthetic PII or raw store/body error text', async () => {
  const piiBody = (entry) => {
    if (entry.name === 'contacts-update') {
      return {
        contact_id: CONTACT_ID,
        patch: { name: TEST_NAME, email: 'caller@example.test', aliases: [TEST_ALIAS] },
      };
    }
    if (entry.name === 'contact-block') {
      return { contact_id: CONTACT_ID, blocked: true, reason: TEST_REASON };
    }
    if (entry.name === 'contact-notes') {
      return { contact_id: CONTACT_ID, body: TEST_NOTE };
    }
    if (entry.name === 'lead-score-override') {
      return { contact_id: CONTACT_ID, action: 'lock', reason: TEST_REASON };
    }
    return { contact_id: CONTACT_ID, reason: TEST_REASON };
  };
  const forbidden = [TOKEN, TEST_PHONE, TEST_PHONE_DIGITS, TEST_NAME, TEST_ALIAS, TEST_NOTE, 'raw-store-detail'];
  const texts = [];

  for (const entry of HANDLERS) {
    for (const bad of [false, true]) {
      const auth = makeAuth();
      const { store } = makeStore({
        [entry.method]: async () => {
          if (bad) {
            throw new Error(
              `raw-store-detail ${TOKEN} ${TEST_PHONE} ${TEST_NAME} ${TEST_ALIAS} ${TEST_NOTE}`,
            );
          }
          return { ok: true, data: { ok: true, changed: true } };
        },
      });
      const response = await entry.create({ auth, store })(makeRequest({ body: piiBody(entry) }));
      texts.push(await response.text());
    }

    // Store failure text with PII is mapped to fixed internal_error.
    const { store: failingStore } = makeStore({
      [entry.method]: async () => ({
        ok: false,
        error: `raw-store-detail ${TOKEN} ${TEST_PHONE} ${TEST_NAME} ${TEST_ALIAS} ${TEST_NOTE}`,
      }),
    });
    const failed = await entry.create({ auth: makeAuth(), store: failingStore })(
      makeRequest({ body: piiBody(entry) }),
    );
    texts.push(await failed.text());

    // Invalid request containing PII returns constant invalid_request.
    const invalid = await entry.create({ auth: makeAuth(), store: makeStore().store })(
      makeRequest({ body: { ...piiBody(entry), unknown: `${TOKEN} ${TEST_PHONE} ${TEST_NAME}` } }),
    );
    texts.push(await invalid.text());

    // Unauthorized request with PII body returns constant unauthorized.
    const unauthorized = await entry.create({ auth: makeAuth(), store: makeStore().store })(
      makeRequest({
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(piiBody(entry)),
      }),
    );
    texts.push(await unauthorized.text());
  }

  assert.ok(texts.length === HANDLERS.length * 5);
  for (const text of texts) {
    for (const needle of forbidden) {
      assert.ok(!text.includes(needle), `response leaked ${needle}: ${text}`);
    }
  }
});

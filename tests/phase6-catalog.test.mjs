// Zero-dependency unit and static tests for the Phase 6 catalog backend
// (UI-07, KNOW-01, T-6-13..T-6-16): catalog-handlers.ts plus the thin
// catalog-update and catalog-import Edge entries.
// Run with: node --test tests/phase6-catalog.test.mjs
//
// Fake auth/store adapters and Web Request/Response only; no network, database,
// credentials or env-file reads. Synthetic test values only.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createCatalogUpdateHandler,
  createCatalogImportHandler,
} from '../supabase/functions/_shared/catalog-handlers.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const TOKEN = 'tok-synthetic-604';
const USER_ID = '00000000-0000-4000-8000-000000000604';
const ITEM_ID = '00000000-0000-4000-8000-000000000612';
const TEST_BRAND = 'Synthetic Catalog Brand';
const TEST_SERIES = 'Synthetic Catalog Series';
const TEST_NOTES = 'Synthetic catalog note';
const TEST_PRODUCT = 'Synthetic Product Detail';

const STORE_METHODS = ['saveCatalogItem', 'importCatalogItems'];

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
      if (options.verifyThrows) throw new Error(`verify boom ${TEST_BRAND} ${TOKEN}`);
      if (options.verifyNull) return null;
      if (options.verifyResult !== undefined) return options.verifyResult;
      const id = profile && typeof profile.id === 'string' ? profile.id : USER_ID;
      return { id };
    },
    async loadProfile(userId) {
      calls.push({ op: 'loadProfile', userId });
      if (options.profileThrows) throw new Error(`profile boom ${TEST_BRAND} ${TOKEN}`);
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
  return new Request('https://example.test/functions/v1/catalog-test', init);
}

async function readJson(response) {
  const text = await response.text();
  return { text, body: JSON.parse(text) };
}

const HANDLERS = [
  {
    name: 'catalog-update',
    create: createCatalogUpdateHandler,
    method: 'saveCatalogItem',
    validBody: () => ({
      item_id: ITEM_ID,
      item: {
        category: 'wires',
        brand: TEST_BRAND,
        series: TEST_SERIES,
        price: 1234.5,
        price_unit: 'per coil',
        pack_sizes: ['90m', '180m'],
        notes: TEST_NOTES,
      },
    }),
    expectedArgs: () => [
      USER_ID,
      ITEM_ID,
      {
        category: 'wires',
        brand: TEST_BRAND,
        series: TEST_SERIES,
        price: 1234.5,
        price_unit: 'per coil',
        pack_sizes: ['90m', '180m'],
        notes: TEST_NOTES,
      },
    ],
    invalidBodyError: 'invalid_request',
  },
  {
    name: 'catalog-import',
    create: createCatalogImportHandler,
    method: 'importCatalogItems',
    validBody: () => ({
      rows: [{ category: 'switches', brand: TEST_BRAND, price: 99 }],
    }),
    expectedArgs: () => [
      USER_ID,
      [
        {
          category: 'switches',
          brand: TEST_BRAND,
          price: 99,
          needs_confirmation: true,
          active: true,
          price_approx: false,
          recommended: false,
          on_request: false,
        },
      ],
    ],
    invalidBodyError: 'invalid_import',
  },
];

// ---------------------------------------------------------------------------
// Static source assertions: handler module
// ---------------------------------------------------------------------------

test('1. catalog-handlers.ts is pure erasable TypeScript importing shared auth and editor-rules helpers', () => {
  const rel = 'supabase/functions/_shared/catalog-handlers.ts';
  assert.ok(existsSync(path.join(root, rel)), 'catalog-handlers.ts must exist');
  const source = read(rel);

  for (const forbidden of [
    'node:',
    'Deno',
    'process.env',
    'fetch(',
    'console.',
    'enum ',
    'namespace ',
    '.from(',
    '.rpc(',
    '.insert(',
    '.update(',
    '.upsert(',
    '.delete(',
    'JSON.parse',
    'new Response(',
    'require(',
    'import(',
    'body.actor',
    'body.role',
    'actor_id',
    'dashboard-auth-supabase',
    'admin-store-supabase',
    '${',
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

  assert.ok(source.includes("from './editor-rules.ts'"), 'imports editor-rules helpers');
  for (const helper of [
    'isPlainObject',
    'isUuid',
    'mapAdminStoreFailure',
    'validateCatalogImportRows',
    'validateCatalogItemInput',
  ]) {
    assert.ok(source.includes(helper), `imports/uses ${helper}`);
  }

  assert.ok(source.includes('export interface CatalogStore'), 'exports CatalogStore');
  assert.ok(source.includes('export function createCatalogUpdateHandler('), 'exports update factory');
  assert.ok(source.includes('export function createCatalogImportHandler('), 'exports import factory');
  assert.ok(source.includes('saveCatalogItem('), 'store save method referenced');
  assert.ok(source.includes('importCatalogItems('), 'store import method referenced');
  assert.ok(source.includes('profile.id'), 'actor is derived from verified profile id');
  assert.equal(
    (source.match(/\['admin', 'manager'\]/g) ?? []).length,
    2,
    'both handlers restrict roles to admin and manager',
  );
  assert.ok(source.includes("['item_id', 'item']"), 'update body allowlist is item_id and item');
  assert.ok(source.includes("['rows']"), 'import body allowlist is rows');

  const preflightIndex = source.indexOf("return preflightResponse(['POST']);");
  const methodIndex = source.indexOf("return methodNotAllowed(['POST']);");
  assert.ok(preflightIndex > 0, 'handles OPTIONS with CORS preflight');
  assert.ok(methodIndex > preflightIndex, 'OPTIONS preflight runs before the 405 method check');
  assert.ok(
    source.includes("if (request && request.method === 'OPTIONS')"),
    'OPTIONS check precedes other request work',
  );
  assert.ok(source.includes('readJsonBody(request, maxBodyBytes)'), 'reads JSON body via shared helper');
  assert.ok(
    source.includes('const CATALOG_IMPORT_MAX_BODY_BYTES = 4 * 1024 * 1024;'),
    'defines import-only 4 MiB body cap',
  );
  assert.ok(
    source.includes('CATALOG_IMPORT_MAX_BODY_BYTES,'),
    'passes the 4 MiB cap only from the import handler',
  );
  assert.ok(source.includes('mapAdminStoreFailure(result.error)'), 'maps store failures via shared helper');
  assert.ok(source.includes('invalid_response'), 'guards invalid store response shape');
  assert.ok(source.includes('internal_error'), 'has fixed catch-all error');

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

test('3. role matrix: admin and manager allowed; agent and viewer denied with zero store calls', async () => {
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

test('4. non-POST requests return 405 with Allow POST before any auth or store call', async () => {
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
      assert.equal(response.headers.get('access-control-allow-origin'), '*', `${entry.name} ${method}`);
      assert.deepEqual(body, { ok: false, error: 'method_not_allowed' }, `${entry.name} ${method}`);
      assert.equal(auth.calls.length, 0, `${entry.name} ${method}`);
      assert.equal(calls.length, 0, `${entry.name} ${method}`);
    }
  }
});

test('5. OPTIONS preflight returns 204 CORS headers before auth/store and JSON responses set allow-origin', async () => {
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
    assert.equal(preflight.headers.get('access-control-max-age'), '86400', entry.name);
    assert.equal(auth.calls.length, 0, entry.name);
    assert.equal(calls.length, 0, entry.name);

    const unauthorized = await handler(makeRequest({ method: 'POST', headers: {} }));
    assert.equal(unauthorized.status, 401, entry.name);
    assert.equal(unauthorized.headers.get('access-control-allow-origin'), '*', entry.name);

    const onlyContentType = await handler(
      makeRequest({ method: 'POST', headers: { 'content-type': 'application/json' }, body: '{bad' }),
    );
    assert.equal(onlyContentType.status, 401, entry.name);
    assert.equal(onlyContentType.headers.get('access-control-allow-origin'), '*', entry.name);
  }
});

test('6. auth failures return 401/403 before body validation and zero store calls even for malformed bodies', async () => {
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
      label: 'empty bearer token',
      authOptions: {},
      headers: { authorization: 'Bearer   ', 'content-type': 'application/json' },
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
      label: 'agent profile',
      authOptions: { profile: { id: USER_ID, role: 'agent', active: true } },
      headers: undefined,
      status: 403,
      error: 'forbidden',
      authCalls: 2,
    },
    {
      label: 'viewer profile',
      authOptions: { profile: { id: USER_ID, role: 'viewer', active: true } },
      headers: undefined,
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
      const response = await handler(makeRequest({ body: c.body ?? '{not-json', headers: c.headers }));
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
    { label: 'array body', body: JSON.stringify([1, 901]), status: 400, error: 'invalid_json' },
    { label: 'null body', body: 'null', status: 400, error: 'invalid_json' },
    { label: 'string body', body: JSON.stringify('text'), status: 400, error: 'invalid_json' },
    { label: 'number body', body: '42', status: 400, error: 'invalid_json' },
  ];
  for (const entry of HANDLERS) {
    for (const c of cases) {
      const auth = makeAuth();
      const { store, calls } = makeStore();
      const response = await entry.create({ auth, store })(makeRequest({ body: c.body }));
      const { text, body } = await readJson(response);
      assert.equal(response.status, c.status, `${entry.name} ${c.label}`);
      assert.equal(response.headers.get('access-control-allow-origin'), '*', `${entry.name} ${c.label}`);
      assert.deepEqual(body, { ok: false, error: c.error }, `${entry.name} ${c.label}`);
      assert.equal(calls.length, 0, `${entry.name} ${c.label}`);
      assert.equal(auth.calls.length, 2, `${entry.name} ${c.label}`);
      assert.ok(!text.includes('{not-json'), `${entry.name} ${c.label} raw body leak`);
      assert.ok(!text.includes('x'.repeat(100)), `${entry.name} ${c.label} raw payload leak`);
    }

    const oversizeBody =
      entry.name === 'catalog-import'
        ? JSON.stringify({ data: 'x'.repeat(4 * 1024 * 1024 + 100) })
        : JSON.stringify({ data: 'x'.repeat(70000) });
    const auth = makeAuth();
    const { store, calls } = makeStore();
    const response = await entry.create({ auth, store })(makeRequest({ body: oversizeBody }));
    const { text, body } = await readJson(response);
    const capLabel = entry.name === 'catalog-import' ? 'over 4 MiB' : 'over 64 KiB';
    assert.equal(response.status, 413, `${entry.name} ${capLabel}`);
    assert.equal(response.headers.get('access-control-allow-origin'), '*', `${entry.name} ${capLabel}`);
    assert.deepEqual(body, { ok: false, error: 'payload_too_large' }, `${entry.name} ${capLabel}`);
    assert.equal(calls.length, 0, `${entry.name} ${capLabel}`);
    assert.equal(auth.calls.length, 2, `${entry.name} ${capLabel}`);
    assert.ok(!text.includes('x'.repeat(100)), `${entry.name} ${capLabel} raw payload leak`);
  }
});

test('8. unknown top-level keys and injected actor/role fields are rejected with 400 and zero store calls', async () => {
  for (const entry of HANDLERS) {
    const base = entry.validBody();
    const unknownKeyBodies = [
      { ...base, actor_id: USER_ID },
      { ...base, actor: USER_ID },
      { ...base, role: 'admin' },
      { ...base, changed_by: USER_ID },
      { ...base, unknown: true },
    ];
    for (const body of unknownKeyBodies) {
      const auth = makeAuth();
      const { store, calls } = makeStore();
      const response = await entry.create({ auth, store })(makeRequest({ body }));
      const { text, body: parsed } = await readJson(response);
      assert.equal(response.status, 400, entry.name);
      assert.equal(parsed.ok, false, entry.name);
      assert.equal(parsed.error, entry.invalidBodyError, entry.name);
      if (entry.invalidBodyError === 'invalid_import') {
        assert.ok(Array.isArray(parsed.errors), `${entry.name} import errors array`);
        assert.ok(parsed.errors.length > 0, `${entry.name} import errors present`);
      }
      assert.equal(calls.length, 0, entry.name);
      assert.ok(!text.includes(USER_ID), `${entry.name} actor id not echoed`);
    }
  }
});

// ---------------------------------------------------------------------------
// Per-handler validation and normalisation
// ---------------------------------------------------------------------------

async function invokeUpdate(body) {
  const auth = makeAuth();
  const { store, calls } = makeStore();
  const response = await createCatalogUpdateHandler({ auth, store })(makeRequest({ body }));
  const { text, body: parsed } = await readJson(response);
  return { response, text, body: parsed, calls, auth };
}

async function invokeImport(body) {
  const auth = makeAuth();
  const { store, calls } = makeStore();
  const response = await createCatalogImportHandler({ auth, store })(makeRequest({ body }));
  const { text, body: parsed } = await readJson(response);
  return { response, text, body: parsed, calls, auth };
}

function assertInvalidUpdate(result, label) {
  assert.equal(result.response.status, 400, label);
  assert.deepEqual(result.body, { ok: false, error: 'invalid_request' }, label);
  assert.equal(result.calls.length, 0, label);
}

function assertInvalidImport(result, label, expectedErrors) {
  assert.equal(result.response.status, 400, label);
  assert.equal(result.body.ok, false, label);
  assert.equal(result.body.error, 'invalid_import', label);
  assert.ok(Array.isArray(result.body.errors), `${label} errors array`);
  if (expectedErrors !== undefined) {
    assert.deepEqual(result.body.errors, expectedErrors, label);
  }
  assert.equal(result.calls.length, 0, label);
}

const VALID_ITEM = {
  category: 'wires',
  brand: TEST_BRAND,
  series: TEST_SERIES,
  price: 1234.5,
  price_unit: 'per coil',
  pack_sizes: ['90m', '180m'],
  notes: TEST_NOTES,
};

test('9. catalog-update validates top-level keys, item_id uuid/null and plain item object', async () => {
  assertInvalidUpdate(await invokeUpdate({}), 'empty body');
  assertInvalidUpdate(await invokeUpdate({ item_id: ITEM_ID }), 'missing item');
  assertInvalidUpdate(await invokeUpdate({ item: VALID_ITEM }), 'missing item_id');

  for (const badId of ['not-a-uuid', '', '   ', `${ITEM_ID} `, 123, true, [], {}]) {
    assertInvalidUpdate(
      await invokeUpdate({ item_id: badId, item: VALID_ITEM }),
      `item_id=${JSON.stringify(badId)}`,
    );
  }

  for (const badItem of [null, [], 'text', 42, true, {}]) {
    assertInvalidUpdate(
      await invokeUpdate({ item_id: ITEM_ID, item: badItem }),
      `item=${JSON.stringify(badItem)}`,
    );
  }

  // item_id null is the create path and requires category + brand.
  assertInvalidUpdate(await invokeUpdate({ item_id: null, item: { price: 99 } }), 'create partial');
  assertInvalidUpdate(await invokeUpdate({ item_id: null, item: { category: 'wires' } }), 'create no brand');
  assertInvalidUpdate(await invokeUpdate({ item_id: null, item: { brand: TEST_BRAND } }), 'create no category');

  const created = await invokeUpdate({
    item_id: null,
    item: { category: 'wires', brand: TEST_BRAND },
  });
  assert.equal(created.response.status, 200);
  assert.deepEqual(created.calls, [
    { method: 'saveCatalogItem', args: [USER_ID, null, { category: 'wires', brand: TEST_BRAND }] },
  ]);

  // item_id non-null is the update path and accepts a partial item.
  const updated = await invokeUpdate({ item_id: ITEM_ID, item: { price: 100 } });
  assert.equal(updated.response.status, 200);
  assert.deepEqual(updated.calls, [
    { method: 'saveCatalogItem', args: [USER_ID, ITEM_ID, { price: 100 }] },
  ]);
});

test('10. catalog-update rejects invalid item fields, unknown keys and prototype keys with zero store calls', async () => {
  const invalidItems = [
    ['category', 'Wires'],
    ['category', 'unknown'],
    ['category', ''],
    ['category', null],
    ['category', 123],
    ['brand', ''],
    ['brand', '   '],
    ['brand', 'b'.repeat(201)],
    ['brand', 123],
    ['brand', null],
    ['series', 's'.repeat(201)],
    ['series', 123],
    ['series', []],
    ['price', -1],
    ['price', 10000000],
    ['price', '100'],
    ['price', true],
    ['price_unit', 'u'.repeat(41)],
    ['price_unit', 123],
    ['pack_sizes', 'not-an-array'],
    ['pack_sizes', ['a', 1]],
    ['pack_sizes', [null]],
    ['pack_sizes', ['x'.repeat(21)]],
    ['pack_sizes', Array.from({ length: 21 }, (_, index) => `p-${index}`)],
    ['notes', 'n'.repeat(1001)],
    ['notes', 123],
    ['notes', true],
    ['price_approx', 1],
    ['recommended', 'true'],
    ['on_request', null],
    ['needs_confirmation', []],
    ['active', 0],
    ['unknown_key', 'value'],
    ['id', ITEM_ID],
    ['updated_at', '2026-12-20T00:00:00Z'],
    ['updated_by', USER_ID],
  ];

  for (const [key, value] of invalidItems) {
    assertInvalidUpdate(
      await invokeUpdate({ item_id: ITEM_ID, item: { ...VALID_ITEM, [key]: value } }),
      `${key}=${JSON.stringify(value)}`,
    );
  }

  // Unknown prototype-shaped keys in the item object are rejected.
  const protoBody =
    '{"item_id":null,"item":{"category":"wires","brand":"B","__proto__":{"polluted":true}}}';
  const protoResult = await (async () => {
    const auth = makeAuth();
    const { store, calls } = makeStore();
    const response = await createCatalogUpdateHandler({ auth, store })(
      makeRequest({ body: protoBody }),
    );
    const { body: parsed } = await readJson(response);
    return { response, body: parsed, calls };
  })();
  assertInvalidUpdate(protoResult, '__proto__ key');
  assertInvalidUpdate(
    await invokeUpdate({
      item_id: ITEM_ID,
      item: { category: 'wires', brand: TEST_BRAND, constructor: 'x' },
    }),
    'constructor key',
  );

  // A valid field alongside an invalid field still rejects with zero store calls.
  assertInvalidUpdate(
    await invokeUpdate({ item_id: ITEM_ID, item: { ...VALID_ITEM, active: 'yes' } }),
    'mixed valid/invalid item',
  );
});

test('11. catalog-update normalises strings, nulls, arrays and booleans without mutating input', async () => {
  const rawItem = {
    category: 'wires',
    brand: `  ${TEST_BRAND}  `,
    series: '   ',
    price: null,
    price_unit: '  per coil  ',
    price_approx: true,
    pack_sizes: [' 90m ', '90m', '', '180m'],
    recommended: false,
    on_request: true,
    notes: '  ',
    needs_confirmation: false,
    active: true,
  };
  const payload = { item_id: ITEM_ID, item: rawItem };
  const snapshot = JSON.parse(JSON.stringify(payload));
  const result = await invokeUpdate(payload);
  assert.equal(result.response.status, 200);
  assert.deepEqual(payload, snapshot, 'request payload must not be mutated');
  assert.equal(result.calls.length, 1);
  assert.equal(result.calls[0].method, 'saveCatalogItem');
  const [actor, itemId, clean] = result.calls[0].args;
  assert.equal(actor, USER_ID);
  assert.equal(itemId, ITEM_ID);
  assert.notEqual(clean, rawItem, 'store receives a normalised copy');
  assert.deepEqual(clean, {
    category: 'wires',
    brand: TEST_BRAND,
    series: null,
    price: null,
    price_unit: 'per coil',
    price_approx: true,
    pack_sizes: ['90m', '180m'],
    recommended: false,
    on_request: true,
    notes: null,
    needs_confirmation: false,
    active: true,
  });

  const emptyPack = await invokeUpdate({
    item_id: ITEM_ID,
    item: { pack_sizes: [], notes: '   ', series: null, price_unit: '' },
  });
  assert.equal(emptyPack.response.status, 200);
  assert.deepEqual(emptyPack.calls[0].args, [
    USER_ID,
    ITEM_ID,
    { pack_sizes: null, notes: null, series: null, price_unit: null },
  ]);

  const limits = await invokeUpdate({
    item_id: ITEM_ID,
    item: {
      brand: 'b'.repeat(200),
      series: 's'.repeat(200),
      price: 9999999,
      price_unit: 'u'.repeat(40),
      notes: 'n'.repeat(1000),
      pack_sizes: Array.from({ length: 20 }, (_, index) => `p${String(index).padStart(19, '0')}`),
    },
  });
  assert.equal(limits.response.status, 200, 'exact length limits accepted');
  assert.equal(limits.calls[0].args[2].price, 9999999);

  const zeroPrice = await invokeUpdate({ item_id: ITEM_ID, item: { price: 0 } });
  assert.equal(zeroPrice.response.status, 200, 'zero price accepted');
  assert.equal(zeroPrice.calls[0].args[2].price, 0);
});

test('12. catalog-import validates body shape, row count boundaries and per-row errors atomically', async () => {
  assertInvalidImport(
    await invokeImport({}),
    'missing rows',
    [{ row: 0, error: 'rows_required' }],
  );
  assertInvalidImport(
    await invokeImport({ rows: null }),
    'null rows',
    [{ row: 0, error: 'rows_required' }],
  );
  assertInvalidImport(
    await invokeImport({ rows: 'text' }),
    'string rows',
    [{ row: 0, error: 'rows_required' }],
  );
  assertInvalidImport(
    await invokeImport({ rows: [] }),
    'empty rows',
    [{ row: 0, error: 'rows_required' }],
  );
  assertInvalidImport(
    await invokeImport({ rows: 'x' }),
    'non-array rows',
    [{ row: 0, error: 'rows_required' }],
  );
  assertInvalidImport(
    await invokeImport({ rows: [{ category: 'wires', brand: 'B' }], extra: true }),
    'unknown top-level key',
    [{ row: 0, error: 'invalid_payload' }],
  );

  const tooMany = Array.from({ length: 501 }, (_, index) => ({
    category: 'wires',
    brand: `Brand ${index}`,
  }));
  assertInvalidImport(
    await invokeImport({ rows: tooMany }),
    '501 rows',
    [{ row: 0, error: 'too_many_rows' }],
  );

  const mixed = [
    { category: 'wires', brand: 'Good Brand' },
    { category: 'not-a-category', brand: 'Bad Category' },
    { brand: 'Missing Category' },
    { category: 'wires', brand: 'B', unknown_key: true },
    'not-an-object',
    null,
  ];
  assertInvalidImport(await invokeImport({ rows: mixed }), 'mixed invalid rows', [
    { row: 2, error: 'invalid_payload' },
    { row: 3, error: 'invalid_payload' },
    { row: 4, error: 'invalid_payload' },
    { row: 5, error: 'invalid_payload' },
    { row: 6, error: 'invalid_payload' },
  ]);

  // Unknown prototype-shaped row key is rejected.
  const protoRows =
    '{"rows":[{"category":"wires","brand":"B","__proto__":{"polluted":true}}]}';
  const auth = makeAuth();
  const { store, calls } = makeStore();
  const protoResponse = await createCatalogImportHandler({ auth, store })(
    makeRequest({ body: protoRows }),
  );
  const protoParsed = await readJson(protoResponse);
  assertInvalidImport(
    { response: protoResponse, body: protoParsed.body, calls },
    '__proto__ row key',
    [{ row: 1, error: 'invalid_payload' }],
  );
});

test('13. catalog-import normalises rows with defaults and accepted explicit flags, including 500 rows', async () => {
  const explicitRow = {
    category: 'lighting',
    brand: `  ${TEST_BRAND}  `,
    series: `  ${TEST_SERIES}  `,
    price: 250.25,
    price_unit: '  per piece  ',
    price_approx: true,
    pack_sizes: [' 1pc ', '1pc', ''],
    recommended: true,
    on_request: true,
    notes: `  ${TEST_NOTES}  `,
    needs_confirmation: false,
    active: false,
  };
  const payload = { rows: [explicitRow] };
  const snapshot = JSON.parse(JSON.stringify(payload));
  const explicit = await invokeImport(payload);
  assert.equal(explicit.response.status, 200);
  assert.deepEqual(payload, snapshot, 'import payload must not be mutated');
  assert.equal(explicit.calls.length, 1);
  assert.equal(explicit.calls[0].method, 'importCatalogItems');
  assert.equal(explicit.calls[0].args[0], USER_ID);
  assert.deepEqual(explicit.calls[0].args[1], [
    {
      category: 'lighting',
      brand: TEST_BRAND,
      series: TEST_SERIES,
      price: 250.25,
      price_unit: 'per piece',
      price_approx: true,
      pack_sizes: ['1pc'],
      recommended: true,
      on_request: true,
      notes: TEST_NOTES,
      needs_confirmation: false,
      active: false,
    },
  ]);

  const defaulted = await invokeImport({
    rows: [{ category: 'switches', brand: ` ${TEST_BRAND} ` }],
  });
  assert.equal(defaulted.response.status, 200);
  assert.deepEqual(defaulted.calls[0].args[1], [
    {
      category: 'switches',
      brand: TEST_BRAND,
      needs_confirmation: true,
      active: true,
      price_approx: false,
      recommended: false,
      on_request: false,
    },
  ]);

  const rows500 = Array.from({ length: 500 }, (_, index) => ({
    category: 'wires',
    brand: `Brand ${index}`,
  }));
  const max = await invokeImport({ rows: rows500 });
  assert.equal(max.response.status, 200, '500 rows accepted');
  assert.equal(max.calls.length, 1);
  assert.equal(max.calls[0].args[1].length, 500);
  assert.equal(max.calls[0].args[1][0].needs_confirmation, true);
  assert.equal(max.calls[0].args[1][499].brand, 'Brand 499');
});

test('13b. catalog-import accepts a valid >64 KiB body (up to 500 rows) while still rejecting >4 MiB with 413', async () => {
  const rows = Array.from({ length: 500 }, (_, index) => ({
    category: 'wires',
    brand: `Brand ${index}`,
    series: `Series ${index}`,
    price: index + 1,
    price_unit: 'per piece',
    notes: `Synthetic catalog import note for row ${index}`,
  }));
  const payload = { rows };
  const raw = JSON.stringify(payload);
  assert.ok(raw.length > 65536, 'synthetic 500-row import body exceeds the 64 KiB default cap');
  assert.ok(raw.length < 4 * 1024 * 1024, 'synthetic 500-row import body stays under the 4 MiB import cap');

  const auth = makeAuth();
  const { store, calls } = makeStore({
    importCatalogItems: async () => ({
      ok: true,
      data: { ok: true, inserted: 500, updated: 0, unchanged: 0 },
    }),
  });
  const response = await createCatalogImportHandler({ auth, store })(makeRequest({ body: raw }));
  const { body } = await readJson(response);
  assert.equal(response.status, 200, 'valid >64 KiB import body accepted');
  assert.deepEqual(body, { ok: true, inserted: 500, updated: 0, unchanged: 0 });
  assert.equal(calls.length, 1, 'store called once');
  assert.equal(calls[0].method, 'importCatalogItems');
  assert.equal(calls[0].args[0], USER_ID);
  assert.equal(calls[0].args[1].length, 500);

  const hugeRows = [
    { category: 'wires', brand: 'x'.repeat(4 * 1024 * 1024 + 100) },
  ];
  const huge = await invokeImport({ rows: hugeRows });
  assert.equal(huge.response.status, 413, 'import body over 4 MiB rejected');
  assert.deepEqual(huge.body, { ok: false, error: 'payload_too_large' });
  assert.equal(huge.calls.length, 0, 'oversize import makes zero store calls');
});

// ---------------------------------------------------------------------------
// Store failure and result mapping
// ---------------------------------------------------------------------------

test('14. store failures map through mapAdminStoreFailure with fixed safe bodies and no raw error leak', async () => {
  const cases = [
    { error: 'forbidden_actor', status: 403, body: { ok: false, error: 'forbidden' } },
    { error: 'item_not_found', status: 404, body: { ok: false, error: 'item_not_found' } },
    { error: 'invalid_payload', status: 400, body: { ok: false, error: 'invalid_payload' } },
    { error: 'invalid_import', status: 400, body: { ok: false, error: 'invalid_import' } },
    {
      error: 'stale_catalog_version',
      status: 409,
      body: { ok: false, error: 'stale_catalog_version' },
    },
    { error: 'store_error', status: 500, body: { ok: false, error: 'internal_error' } },
    { error: 'rpc_error', status: 500, body: { ok: false, error: 'internal_error' } },
    {
      error: `raw database failure ${TEST_PRODUCT} ${TEST_BRAND} ${TOKEN}`,
      status: 500,
      body: { ok: false, error: 'internal_error' },
    },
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
      assert.equal(response.headers.get('access-control-allow-origin'), '*', `${entry.name} ${c.error}`);
      assert.deepEqual(body, c.body, `${entry.name} ${c.error}`);
      assert.equal(calls.length, 1, `${entry.name} ${c.error}`);
      assert.ok(!text.includes(TOKEN), `${entry.name} token leak`);
      assert.ok(!text.includes(TEST_PRODUCT), `${entry.name} product leak`);
      assert.ok(!text.includes(TEST_BRAND), `${entry.name} brand leak`);
      assert.ok(!text.includes('raw database failure'), `${entry.name} raw error leak`);
    }
  }
});

test('15. invalid store data shapes and thrown store errors map to fixed 500 responses', async () => {
  const badResults = [
    { ok: true, data: { ok: false, changed: true } },
    { ok: true, data: { changed: true } },
    { ok: true, data: [] },
    { ok: true, data: 'text' },
    { ok: true, data: null },
    { ok: true, data: 42 },
    null,
    undefined,
    'text',
    [],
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

    const missingOk = makeStore({ [entry.method]: async () => ({}) });
    const emptyResult = await entry.create({ auth: makeAuth(), store: missingOk.store })(
      makeRequest({ body: entry.validBody() }),
    );
    assert.equal(emptyResult.status, 500, entry.name);
    assert.deepEqual(await emptyResult.json(), { ok: false, error: 'internal_error' }, entry.name);

    const auth = makeAuth();
    const { store, calls } = makeStore({
      [entry.method]: async () => {
        throw new Error(
          `boom ${TEST_PRODUCT} ${TEST_BRAND} ${TEST_SERIES} ${TEST_NOTES} ${TOKEN}`,
        );
      },
    });
    const response = await entry.create({ auth, store })(
      makeRequest({ body: entry.validBody() }),
    );
    const { text, body } = await readJson(response);
    assert.equal(response.status, 500, entry.name);
    assert.deepEqual(body, { ok: false, error: 'internal_error' }, entry.name);
    assert.equal(calls.length, 1, entry.name);
    for (const needle of [TEST_PRODUCT, TEST_BRAND, TEST_SERIES, TEST_NOTES, TOKEN, 'boom']) {
      assert.ok(!text.includes(needle), `${entry.name} leak ${needle}`);
    }
  }
});

test('16. responses never contain the token, synthetic PII or raw store/body error text', async () => {
  const forbidden = [TOKEN, TEST_PRODUCT, TEST_BRAND, TEST_SERIES, TEST_NOTES, 'raw-store-detail'];
  const texts = [];

  for (const entry of HANDLERS) {
    for (const bad of [false, true]) {
      const auth = makeAuth();
      const { store } = makeStore({
        [entry.method]: async () => {
          if (bad) {
            throw new Error(
              `raw-store-detail ${TOKEN} ${TEST_PRODUCT} ${TEST_BRAND} ${TEST_SERIES} ${TEST_NOTES}`,
            );
          }
          return { ok: true, data: { ok: true, changed: true } };
        },
      });
      const response = await entry.create({ auth, store })(
        makeRequest({ body: entry.validBody() }),
      );
      texts.push(await response.text());
    }

    const { store: failingStore } = makeStore({
      [entry.method]: async () => ({
        ok: false,
        error: `raw-store-detail ${TOKEN} ${TEST_PRODUCT} ${TEST_BRAND} ${TEST_SERIES} ${TEST_NOTES}`,
      }),
    });
    const failed = await entry.create({ auth: makeAuth(), store: failingStore })(
      makeRequest({ body: entry.validBody() }),
    );
    texts.push(await failed.text());

    const invalid = await entry.create({ auth: makeAuth(), store: makeStore().store })(
      makeRequest({
        body: { ...entry.validBody(), unknown: `${TOKEN} ${TEST_PRODUCT} ${TEST_BRAND}` },
      }),
    );
    texts.push(await invalid.text());

    const unauthorized = await entry.create({ auth: makeAuth(), store: makeStore().store })(
      makeRequest({
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          ...entry.validBody(),
          note: `${TOKEN} ${TEST_PRODUCT} ${TEST_BRAND}`,
        }),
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
// Static source assertions: thin Deno entries
// ---------------------------------------------------------------------------

const ENTRIES = [
  {
    file: 'supabase/functions/catalog-update/index.ts',
    name: 'catalog-update',
    handlerName: 'createCatalogUpdateHandler',
    requirements: ['UI-07', 'KNOW-01'],
  },
  {
    file: 'supabase/functions/catalog-import/index.ts',
    name: 'catalog-import',
    handlerName: 'createCatalogImportHandler',
    requirements: ['UI-07', 'KNOW-01'],
  },
];

const ALL_HANDLER_NAMES = ENTRIES.map((entry) => entry.handlerName);

const FORBIDDEN_ENV_NAMES = [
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
  '.auth.getUser(',
  '.from(',
  '.rpc(',
  '.insert(',
  '.update(',
  '.upsert(',
  '.delete(',
  '.env.local',
  'require(',
  'import(',
  'JSON.parse',
  'request.json',
  'readJsonBody',
  'node:',
  'process.',
];

function envReads(source) {
  return [...source.matchAll(/Deno\.env\.get\('([^']+)'\)/g)]
    .map((match) => match[1])
    .sort();
}

test('17. both catalog entries exist and import only the pinned supabase-js version', () => {
  for (const entry of ENTRIES) {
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
    assert.ok(!/npm:@supabase\/supabase-js@2\.120\.1-/.test(source));
  }
});

test('18. each entry imports its own handler and the shared auth/admin-store adapters only', () => {
  for (const entry of ENTRIES) {
    const source = read(entry.file);

    assert.ok(
      source.includes(
        `import { ${entry.handlerName} } from '../_shared/catalog-handlers.ts';`,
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

    for (const other of ALL_HANDLER_NAMES) {
      if (other === entry.handlerName) continue;
      assert.ok(!source.includes(other), `${entry.name} must not reference ${other}`);
    }
  }
});

test('19. env reads use only SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY via Deno.env.get', () => {
  for (const entry of ENTRIES) {
    const source = read(entry.file);
    assert.deepEqual(
      envReads(source),
      ['SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_URL'],
      `${entry.name} reads only the two allowed env names`,
    );
    assert.equal(
      (source.match(/Deno\.env\b/g) ?? []).length,
      2,
      `${entry.name} has exactly two Deno.env accesses`,
    );
    for (const envName of ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY']) {
      assert.ok(
        source.includes(`Deno.env.get('${envName}')`),
        `${entry.name} reads ${envName}`,
      );
    }
    for (const forbidden of FORBIDDEN_ENV_NAMES) {
      assert.ok(!source.includes(forbidden), `${entry.name} must not mention ${forbidden}`);
    }
  }
});

test('20. entries stay thin and secret-free: no logs, fetch, direct table access, env files or inline parsing', () => {
  for (const entry of ENTRIES) {
    const source = read(entry.file);
    for (const forbidden of FORBIDDEN_ENTRY_PATTERNS) {
      assert.ok(
        !source.includes(forbidden),
        `${entry.name} must not contain ${forbidden}`,
      );
    }
    assert.ok(!source.includes('Node'), `${entry.name} must not mention Node imports`);
    assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(source), `${entry.name} no sk_ literal`);
    assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(source), `${entry.name} no whsec_ literal`);
    assert.ok(
      !/Bearer\s+[A-Za-z0-9._-]{10,}/.test(source),
      `${entry.name} no bearer token literal`,
    );
    assert.ok(!source.includes('${'), `${entry.name} must not use string interpolation`);
    assert.ok(
      source.split(/\r?\n/).length <= 100,
      `${entry.name} stays a thin entry`,
    );
  }
});

test('21. entries document --no-verify-jwt, handler-side Bearer auth, route and requirements', () => {
  for (const entry of ENTRIES) {
    const source = read(entry.file);
    assert.ok(source.includes('--no-verify-jwt'), `${entry.name} documents --no-verify-jwt`);
    assert.ok(source.includes('Authorization'), `${entry.name} documents Authorization header`);
    assert.ok(source.includes('Bearer'), `${entry.name} documents Bearer token`);
    assert.ok(source.includes('active profile'), `${entry.name} documents active profile check`);
    assert.ok(source.includes('getUser'), `${entry.name} documents Auth getUser verification`);
    assert.ok(
      source.includes(`Route: POST /functions/v1/${entry.name}`),
      `${entry.name} documents its route`,
    );
    assert.ok(
      source.includes('invokeDashboardFunction'),
      `${entry.name} documents the browser invoke helper`,
    );
    assert.ok(source.includes('publishable apikey'), `${entry.name} documents apikey header`);
    assert.ok(source.includes('handler-side'), `${entry.name} documents handler-side verification`);
    for (const requirement of entry.requirements) {
      assert.ok(
        source.includes(requirement),
        `${entry.name} links requirement ${requirement}`,
      );
    }
  }
});

test('22. misconfigured guard is constant, non-interpolated, CORS/OPTIONS aware and wired to adapters and Deno.serve', () => {
  for (const entry of ENTRIES) {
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
    assert.ok(source.includes('status: 500'), `${entry.name} guard returns 500 when misconfigured`);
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
    const guardStart = source.indexOf('function misconfiguredResponse');
    const guardEnd = source.indexOf('if (', guardStart + 1);
    assert.ok(guardStart > 0 && guardEnd > guardStart, `${entry.name} guard function exists`);
    const guardBlock = source.slice(guardStart, guardEnd);
    for (const needle of ['supabaseUrl', 'serviceRoleKey', 'Deno.env', '${']) {
      assert.ok(!guardBlock.includes(needle), `${entry.name} guard block must not contain ${needle}`);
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
    assert.ok(
      source.includes('const handler = ' + entry.handlerName + '({'),
      `${entry.name} creates its matching handler with injected adapters`,
    );
  }
});

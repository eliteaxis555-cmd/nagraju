// Zero-dependency unit tests for the Phase 6 knowledge-publish HTTP handler
// (KNOW-02, KNOW-03, UI-07, T-6-26..T-6-29).
// Run with: node --test tests/phase6-knowledge.test.mjs
//
// Fake auth/store adapters, Request/Response and synthetic rows only; no
// network, database, credentials or env-file reads.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createKnowledgePublishHandler } from '../supabase/functions/_shared/knowledge-publish-handler.ts';
import { buildKnowledgeBlock } from '../supabase/functions/_shared/knowledge-block.ts';
import { isOutOfDate } from '../supabase/functions/_shared/editor-rules.ts';
import { createSupabaseAdminStore } from '../supabase/functions/_shared/admin-store-supabase.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const HANDLER_PATH = 'supabase/functions/_shared/knowledge-publish-handler.ts';
const ENTRY_PATH = 'supabase/functions/knowledge-publish/index.ts';

const TOKEN = 'tok-synthetic-knowledge-1';
const USER_ID = '00000000-0000-4000-8000-000000000701';
const MANAGER_ID = '00000000-0000-4000-8000-000000000702';
const PUBLICATION_ID = 41;
const AGENT_ID = '00000000-0000-4000-8000-000000000798';
const TEST_PHONE = '+919000000101';
const TEST_PHONE_DIGITS = '9000000101';

const STORE_METHODS = [
  'getKnowledgeDataset',
  'publishKnowledgeBlock',
  'recordKnowledgeApplied',
  'markKnowledgeStagingTested',
  'getAgentAppId',
];

const DEFAULT_PUBLICATION = {
  id: PUBLICATION_ID,
  catalog_version: 7,
  created_at: '2026-12-20T00:00:00.000Z',
  apply_method: null,
  applied_app_id: null,
  applied_agent_version: null,
  applied_at: null,
  staging_tested_at: null,
  staging_tested_note: null,
  note: 'Synthetic publish note',
};

function fixtureDataset() {
  return {
    branches: [
      {
        code: 'synth_main',
        name: 'Synthetic Main Branch',
        sells: ['wires', 'switches'],
        phone_e164: TEST_PHONE,
        address: 'Synthetic Address One',
        landmark: 'Synthetic Landmark',
        hours: '9 AM to 6 PM',
        is_head_office: true,
        needs_confirmation: false,
        active: true,
        sort: 1,
      },
      {
        code: 'synth_unconfirmed',
        name: 'Synthetic Unconfirmed Branch',
        sells: ['lighting'],
        phone_e164: '+919000000102',
        address: 'Synthetic Address Two',
        landmark: 'Synthetic Landmark Two',
        hours: null,
        is_head_office: false,
        needs_confirmation: true,
        active: true,
        sort: 2,
      },
      {
        code: 'synth_inactive',
        name: 'Synthetic Inactive Branch',
        sells: ['lighting'],
        phone_e164: '+919000000103',
        address: 'Synthetic Address Three',
        landmark: 'Synthetic Landmark Three',
        hours: null,
        is_head_office: false,
        needs_confirmation: false,
        active: false,
        sort: 3,
      },
    ],
    catalog_items: [
      {
        category: 'switches',
        brand: 'Synthetic Switch',
        series: 'Alpha',
        price: 125.5,
        price_unit: 'per piece',
        price_approx: true,
        pack_sizes: null,
        recommended: false,
        on_request: false,
        notes: null,
        needs_confirmation: false,
        active: true,
      },
      {
        category: 'switches',
        brand: 'Synthetic Unitless',
        series: 'Beta',
        price: 99,
        price_unit: null,
        price_approx: false,
        pack_sizes: null,
        recommended: false,
        on_request: false,
        notes: null,
        needs_confirmation: false,
        active: true,
      },
      {
        category: 'switches',
        brand: 'Synthetic Priceless',
        series: 'Gamma',
        price: null,
        price_unit: 'per piece',
        price_approx: false,
        pack_sizes: null,
        recommended: false,
        on_request: false,
        notes: null,
        needs_confirmation: false,
        active: true,
      },
      {
        category: 'wires',
        brand: 'Synthetic Wire',
        series: 'Coil One',
        price: null,
        price_unit: null,
        price_approx: false,
        pack_sizes: ['90', '180'],
        recommended: true,
        on_request: true,
        notes: 'Synthetic wire note',
        needs_confirmation: false,
        active: true,
      },
      {
        category: 'wires',
        brand: 'Synthetic Wire Priced',
        series: 'Coil Two',
        price: 3400,
        price_unit: 'per coil',
        price_approx: false,
        pack_sizes: ['90'],
        recommended: false,
        on_request: false,
        notes: null,
        needs_confirmation: false,
        active: true,
      },
      {
        category: 'lighting',
        brand: 'Synthetic Unconfirmed',
        series: 'Delta',
        price: 450,
        price_unit: 'per piece',
        price_approx: false,
        pack_sizes: null,
        recommended: false,
        on_request: false,
        notes: null,
        needs_confirmation: true,
        active: true,
      },
      {
        category: 'lighting',
        brand: 'Synthetic Inactive',
        series: 'Epsilon',
        price: 550,
        price_unit: 'per piece',
        price_approx: false,
        pack_sizes: null,
        recommended: false,
        on_request: false,
        notes: null,
        needs_confirmation: false,
        active: false,
      },
    ],
    business_hours: [
      { day_of_week: 0, open_time: null, close_time: null, closed: true },
      { day_of_week: 1, open_time: '09:00', close_time: '18:00', closed: false },
    ],
    holidays: [{ day: '2026-12-25', name: 'Synthetic Holiday' }],
    settings: {
      catalog_version: 7,
      published_catalog_version: 6,
      languages: ['Telugu', 'Hindi'],
      transfer_enabled: false,
      start_hook_mode: 'off',
      timezone: 'Asia/Kolkata',
    },
  };
}

function generatorInputFromDataset(dataset) {
  const settings = dataset && dataset.settings ? dataset.settings : {};
  return {
    branches: dataset && dataset.branches ? dataset.branches : [],
    catalog_items: dataset && dataset.catalog_items ? dataset.catalog_items : [],
    business_hours: dataset && dataset.business_hours ? dataset.business_hours : [],
    holidays: dataset && dataset.holidays ? dataset.holidays : [],
    settings: {
      catalog_version: settings.catalog_version,
      languages: settings.languages,
      transfer_enabled: settings.transfer_enabled,
      start_hook_mode: settings.start_hook_mode,
      timezone: settings.timezone,
    },
    transfer: null,
  };
}

function expectedBlock(dataset = fixtureDataset()) {
  return buildKnowledgeBlock(generatorInputFromDataset(dataset));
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
      if (options.verifyThrows) throw new Error(`verify boom ${TOKEN} ${TEST_PHONE}`);
      if (options.verifyNull) return null;
      if (options.verifyResult !== undefined) return options.verifyResult;
      const id = profile && typeof profile.id === 'string' ? profile.id : USER_ID;
      return { id };
    },
    async loadProfile(userId) {
      calls.push({ op: 'loadProfile', userId });
      if (options.profileThrows) throw new Error(`profile boom ${TOKEN} ${TEST_PHONE}`);
      if (profile === null) return null;
      if (options.profileRaw !== undefined) return options.profileRaw;
      return profile;
    },
  };
}

function makeStore(overrides = {}) {
  const calls = [];
  const store = {};
  for (const method of STORE_METHODS) {
    store[method] = async (...args) => {
      calls.push({ method, args });
      const override = overrides[method];
      if (typeof override === 'function') return override(...args);
      if (override !== undefined) return override;
      if (method === 'getKnowledgeDataset') {
        return { ok: true, dataset: fixtureDataset() };
      }
      if (method === 'getAgentAppId') {
        return { ok: true, app_id: 'synthetic-agent-app' };
      }
      if (method === 'publishKnowledgeBlock') {
        return {
          ok: true,
          data: { ok: true, changed: true, publication: { ...DEFAULT_PUBLICATION } },
        };
      }
      if (method === 'recordKnowledgeApplied') {
        return {
          ok: true,
          data: {
            ok: true,
            changed: true,
            publication_id: PUBLICATION_ID,
            agent_id: AGENT_ID,
            app_version: 9,
          },
        };
      }
      return {
        ok: true,
        data: {
          ok: true,
          changed: true,
          publication_id: PUBLICATION_ID,
          staging_tested_at: '2026-12-20T00:10:00.000Z',
        },
      };
    };
  }
  return { store, calls };
}

function makeRequest({ body, method = 'POST', headers } = {}) {
  const finalHeaders =
    headers !== undefined
      ? headers
      : { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' };
  const init = { method, headers: finalHeaders };
  if (method !== 'GET' && method !== 'HEAD' && body !== undefined) {
    init.body = typeof body === 'string' ? body : JSON.stringify(body);
  }
  return new Request('https://example.test/functions/v1/knowledge-publish', init);
}

async function readJson(response) {
  const text = await response.text();
  return { text, body: JSON.parse(text) };
}

function makeFakeAdminClient(rowsByTable, options = {}) {
  const calls = [];
  const client = {
    async rpc(name, params) {
      calls.push({ op: 'rpc', name, params });
      return { data: { ok: true, changed: true }, error: null };
    },
    from(table) {
      calls.push({ op: 'from', table });
      return {
        select(columns) {
          calls.push({ op: 'select', table, columns });
          const result = {
            data: rowsByTable[table],
            error: options.errors && options.errors[table] ? options.errors[table] : null,
          };
          const promise = Promise.resolve(result);
          promise.eq = (column, value) => {
            calls.push({ op: 'eq', table, column, value });
            return { maybeSingle: async () => result };
          };
          promise.maybeSingle = async () => result;
          return promise;
        },
      };
    },
  };
  return { client, calls };
}

const ACTION_CASES = [
  {
    name: 'preview',
    body: () => ({ action: 'preview' }),
    methods: ['getKnowledgeDataset'],
  },
  {
    name: 'publish',
    body: () => ({
      action: 'publish',
      catalog_version: 7,
      note: 'Synthetic publish note',
    }),
    methods: ['getKnowledgeDataset', 'publishKnowledgeBlock'],
  },
  {
    name: 'record_applied',
    body: () => ({
      action: 'record_applied',
      publication_id: PUBLICATION_ID,
      app_id: 'synthetic-app-id',
      agent_version: 9,
      apply_method: 'paste',
      note: 'Synthetic apply note',
    }),
    methods: ['recordKnowledgeApplied'],
  },
  {
    name: 'mark_staging_tested',
    body: () => ({
      action: 'mark_staging_tested',
      publication_id: PUBLICATION_ID,
      note: 'Synthetic staging note',
    }),
    methods: ['markKnowledgeStagingTested'],
  },
];

// ---------------------------------------------------------------------------
// Static source assertions
// ---------------------------------------------------------------------------

test('1. knowledge-publish-handler.ts is pure erasable TypeScript wired to auth, editor rules and confirmed-only generator', () => {
  assert.ok(existsSync(path.join(root, HANDLER_PATH)), 'handler must exist');
  const source = read(HANDLER_PATH);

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
    '.insert(',
    '.update(',
    '.delete(',
    '.upsert(',
    'Deno.serve',
    'new Response(',
    'body.actor',
    'body.role',
    'actor_id',
    'SARVAM',
    'api_key',
    'getUser',
    'writeFile',
    'require(',
  ]) {
    assert.ok(!source.includes(forbidden), `handler source must not contain ${forbidden}`);
  }
  assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(source), 'no sk_ literal');
  assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(source), 'no whsec_ literal');
  assert.ok(!/Bearer\s+[A-Za-z0-9._-]{10,}/.test(source), 'no bearer literal');
  assert.ok(!source.includes('${'), 'handler must not use string interpolation');

  assert.ok(source.includes("from './dashboard-auth.ts'"), 'imports dashboard-auth helpers');
  for (const helper of [
    'DashboardAuthAdapter',
    'authenticateDashboardRequest',
    'readJsonBody',
    'methodNotAllowed',
    'jsonResponse',
    'preflightResponse',
  ]) {
    assert.ok(source.includes(helper), `imports/uses ${helper}`);
  }
  assert.ok(source.includes("from './editor-rules.ts'"), 'imports editor-rules helpers');
  for (const helper of [
    'validateKnowledgePublishRequest',
    'isOutOfDate',
    'mapAdminStoreFailure',
  ]) {
    assert.ok(source.includes(helper), `imports/uses ${helper}`);
  }
  assert.ok(source.includes("from './knowledge-block.ts'"), 'imports knowledge-block generator');
  assert.ok(source.includes('buildKnowledgeBlock('), 'uses buildKnowledgeBlock');
  assert.ok(source.includes('export interface KnowledgePublishStore'), 'exports KnowledgePublishStore');
  assert.ok(
    source.includes('export function createKnowledgePublishHandler('),
    'exports createKnowledgePublishHandler',
  );
  for (const method of [
    'getKnowledgeDataset()',
    'publishKnowledgeBlock(',
    'recordKnowledgeApplied(',
    'markKnowledgeStagingTested(',
    'getAgentAppId()',
  ]) {
    assert.ok(source.includes(method), `store contract uses ${method}`);
  }
  assert.ok(source.includes("preflightResponse(['POST'])"), 'OPTIONS uses preflightResponse POST');
  const optionsIdx = source.indexOf("request.method === 'OPTIONS'");
  const preflightIdx = source.indexOf("preflightResponse(['POST'])");
  const notAllowedIdx = source.indexOf("methodNotAllowed(['POST'])");
  assert.ok(optionsIdx > 0 && preflightIdx > optionsIdx, 'OPTIONS handled before 405');
  assert.ok(notAllowedIdx > preflightIdx, 'preflight returned before 405');
  assert.ok(source.includes("roles: ['admin', 'manager']"), 'roles restricted to admin/manager');
  assert.ok(
    source.includes('verifiedActorId(authResult.profile)'),
    'actor derives from verified profile',
  );
});

// ---------------------------------------------------------------------------
// Preflight, method and CORS behavior
// ---------------------------------------------------------------------------

test('2. OPTIONS returns 204 CORS preflight with zero auth/store calls; non-POST returns 405 Allow POST', async () => {
  const auth = makeAuth();
  const { store, calls } = makeStore();
  const handler = createKnowledgePublishHandler({ auth, store });
  assert.equal(typeof handler, 'function');

  const preflight = await handler(makeRequest({ method: 'OPTIONS', headers: {} }));
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), '*');
  assert.equal(preflight.headers.get('access-control-allow-methods'), 'POST, OPTIONS');
  assert.equal(
    preflight.headers.get('access-control-allow-headers'),
    'authorization, apikey, content-type',
  );
  assert.equal(auth.calls.length, 0);
  assert.equal(calls.length, 0);

  const unauthorized = await handler(makeRequest({ method: 'POST', headers: {} }));
  assert.equal(unauthorized.status, 401);
  assert.equal(unauthorized.headers.get('access-control-allow-origin'), '*');

  for (const method of ['GET', 'PUT', 'DELETE']) {
    const freshAuth = makeAuth();
    const fresh = makeStore();
    const freshHandler = createKnowledgePublishHandler({ auth: freshAuth, store: fresh.store });
    const response = await freshHandler(
      makeRequest({
        method,
        body: method === 'DELETE' ? undefined : { action: 'preview' },
      }),
    );
    const { body } = await readJson(response);
    assert.equal(response.status, 405, method);
    assert.equal(response.headers.get('allow'), 'POST', method);
    assert.deepEqual(body, { ok: false, error: 'method_not_allowed' }, method);
    assert.equal(freshAuth.calls.length, 0, method);
    assert.equal(fresh.calls.length, 0, method);
  }
});

// ---------------------------------------------------------------------------
// Auth and role matrix
// ---------------------------------------------------------------------------

test('3. auth failures return 401/403 before body parsing with zero store calls and no token leak', async () => {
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
      label: 'viewer profile',
      authOptions: { profile: { id: USER_ID, role: 'viewer', active: true } },
      headers: undefined,
      status: 403,
      error: 'forbidden',
      authCalls: 2,
    },
  ];

  for (const c of cases) {
    const auth = makeAuth(c.authOptions);
    const { store, calls } = makeStore();
    const handler = createKnowledgePublishHandler({ auth, store });
    const response = await handler(makeRequest({ body: '{not-json', headers: c.headers }));
    const { text, body } = await readJson(response);
    assert.equal(response.status, c.status, c.label);
    assert.deepEqual(body, { ok: false, error: c.error }, c.label);
    assert.equal(auth.calls.length, c.authCalls, c.label);
    assert.equal(calls.length, 0, c.label);
    assert.ok(!text.includes(TOKEN), `${c.label} token leak`);
    assert.ok(!text.includes('not-json'), `${c.label} body leak`);
    assert.ok(!text.includes('verify boom'), `${c.label} error leak`);
    assert.ok(!text.includes('profile boom'), `${c.label} error leak`);
    assert.ok(!text.includes(TEST_PHONE), `${c.label} phone leak`);
  }
});

test('4. role matrix: admin and manager allowed on every action; agent and viewer 403 with zero store calls', async () => {
  for (const role of ['admin', 'manager', 'agent', 'viewer']) {
    for (const entry of ACTION_CASES) {
      const auth = makeAuth({ profile: { id: USER_ID, role, active: true } });
      const { store, calls } = makeStore();
      const handler = createKnowledgePublishHandler({ auth, store });
      const response = await handler(makeRequest({ body: entry.body() }));
      const { body } = await readJson(response);

      if (role === 'admin' || role === 'manager') {
        assert.equal(response.status, 200, `${entry.name} ${role}`);
        assert.equal(body.ok, true, `${entry.name} ${role}`);
        assert.deepEqual(
          calls.map((call) => call.method),
          entry.methods,
          `${entry.name} ${role}`,
        );
        for (const call of calls) {
          if (call.method === 'publishKnowledgeBlock'
            || call.method === 'recordKnowledgeApplied'
            || call.method === 'markKnowledgeStagingTested') {
            assert.equal(call.args[0], USER_ID, `${entry.name} ${role} actor`);
          }
        }
        assert.deepEqual(
          auth.calls,
          [
            { op: 'verifyAccessToken', token: TOKEN },
            { op: 'loadProfile', userId: USER_ID },
          ],
          `${entry.name} ${role}`,
        );
      } else {
        assert.equal(response.status, 403, `${entry.name} ${role}`);
        assert.deepEqual(body, { ok: false, error: 'forbidden' }, `${entry.name} ${role}`);
        assert.equal(calls.length, 0, `${entry.name} ${role}`);
        assert.equal(auth.calls.length, 2, `${entry.name} ${role}`);
      }
    }
  }
});

// ---------------------------------------------------------------------------
// Body parsing and validation
// ---------------------------------------------------------------------------

test('5. malformed, non-object and oversize bodies map to 400/413 with zero store calls', async () => {
  const cases = [
    { label: 'malformed json', body: '{not-json', status: 400, error: 'invalid_json' },
    { label: 'array body', body: JSON.stringify([1, 2]), status: 400, error: 'invalid_json' },
    { label: 'null body', body: 'null', status: 400, error: 'invalid_json' },
    { label: 'string body', body: JSON.stringify('text'), status: 400, error: 'invalid_json' },
    {
      label: 'oversize body',
      body: JSON.stringify({ action: 'preview', pad: 'x'.repeat(65536) }),
      status: 413,
      error: 'payload_too_large',
    },
  ];
  for (const c of cases) {
    const auth = makeAuth();
    const { store, calls } = makeStore();
    const handler = createKnowledgePublishHandler({ auth, store });
    const response = await handler(makeRequest({ body: c.body }));
    const { text, body } = await readJson(response);
    assert.equal(response.status, c.status, c.label);
    assert.deepEqual(body, { ok: false, error: c.error }, c.label);
    assert.equal(calls.length, 0, c.label);
    assert.equal(auth.calls.length, 2, c.label);
    assert.ok(!text.includes('{not-json'), `${c.label} raw body leak`);
    assert.ok(!text.includes('xxxx'), `${c.label} raw oversize leak`);
    assert.ok(!text.includes(TOKEN), `${c.label} token leak`);
  }
});

test('6. invalid actions, unknown keys and invalid fields are rejected with 400 invalid_request and zero store calls', async () => {
  const invalidBodies = [
    ['missing action', {}],
    ['unknown action', { action: 'delete' }],
    ['non-string action', { action: 1 }],
    ['preview extra key', { action: 'preview', catalog_version: 7 }],
    ['preview actor/role keys', { action: 'preview', actor_id: USER_ID, role: 'admin' }],
    ['publish missing catalog_version', { action: 'publish' }],
    ['publish zero catalog_version', { action: 'publish', catalog_version: 0 }],
    ['publish negative catalog_version', { action: 'publish', catalog_version: -1 }],
    ['publish string catalog_version', { action: 'publish', catalog_version: '7' }],
    ['publish fractional catalog_version', { action: 'publish', catalog_version: 1.5 }],
    ['publish extra actor_id', { action: 'publish', catalog_version: 7, actor_id: USER_ID }],
    ['publish note too long', { action: 'publish', catalog_version: 7, note: 'n'.repeat(501) }],
    ['publish note number', { action: 'publish', catalog_version: 7, note: 12 }],
    ['record_applied missing publication_id', { action: 'record_applied' }],
    ['record_applied zero publication_id', {
      action: 'record_applied',
      publication_id: 0,
      agent_version: 9,
      apply_method: 'paste',
    }],
    ['record_applied missing agent_version', {
      action: 'record_applied',
      publication_id: PUBLICATION_ID,
      apply_method: 'paste',
    }],
    ['record_applied negative agent_version', {
      action: 'record_applied',
      publication_id: PUBLICATION_ID,
      agent_version: -1,
      apply_method: 'paste',
    }],
    ['record_applied missing apply_method', {
      action: 'record_applied',
      publication_id: PUBLICATION_ID,
      agent_version: 9,
    }],
    ['record_applied invalid apply_method', {
      action: 'record_applied',
      publication_id: PUBLICATION_ID,
      agent_version: 9,
      apply_method: 'api',
    }],
    ['record_applied app_id too long', {
      action: 'record_applied',
      publication_id: PUBLICATION_ID,
      app_id: 'a'.repeat(201),
      agent_version: 9,
      apply_method: 'paste',
    }],
    ['record_applied app_id wrong type', {
      action: 'record_applied',
      publication_id: PUBLICATION_ID,
      app_id: 123,
      agent_version: 9,
      apply_method: 'paste',
    }],
    ['record_applied extra actor_id', {
      action: 'record_applied',
      publication_id: PUBLICATION_ID,
      app_id: 'synthetic-app-id',
      agent_version: 9,
      apply_method: 'paste',
      actor_id: USER_ID,
    }],
    ['record_applied note too long', {
      action: 'record_applied',
      publication_id: PUBLICATION_ID,
      app_id: 'synthetic-app-id',
      agent_version: 9,
      apply_method: 'paste',
      note: 'n'.repeat(501),
    }],
    ['mark_staging_tested missing publication_id', { action: 'mark_staging_tested' }],
    ['mark_staging_tested string publication_id', {
      action: 'mark_staging_tested',
      publication_id: '41',
    }],
    ['mark_staging_tested extra apply_method', {
      action: 'mark_staging_tested',
      publication_id: PUBLICATION_ID,
      apply_method: 'paste',
    }],
    ['mark_staging_tested note too long', {
      action: 'mark_staging_tested',
      publication_id: PUBLICATION_ID,
      note: 'n'.repeat(501),
    }],
  ];

  for (const [label, body] of invalidBodies) {
    const auth = makeAuth();
    const { store, calls } = makeStore();
    const handler = createKnowledgePublishHandler({ auth, store });
    const response = await handler(makeRequest({ body }));
    const { text, body: responseBody } = await readJson(response);
    assert.equal(response.status, 400, label);
    assert.deepEqual(responseBody, { ok: false, error: 'invalid_request' }, label);
    assert.equal(calls.length, 0, label);
    assert.ok(!text.includes(TOKEN), `${label} token leak`);
  }

  const rawProto = '{"action":"preview","__proto__":{"polluted":true}}';
  const protoAuth = makeAuth();
  const protoStore = makeStore();
  const protoResponse = await createKnowledgePublishHandler({
    auth: protoAuth,
    store: protoStore.store,
  })(makeRequest({ body: rawProto }));
  assert.equal(protoResponse.status, 400);
  assert.deepEqual(await protoResponse.json(), { ok: false, error: 'invalid_request' });
  assert.equal(protoStore.calls.length, 0);
});

// ---------------------------------------------------------------------------
// Preview and confirmed-only generator behavior
// ---------------------------------------------------------------------------

test('7. preview uses buildKnowledgeBlock on pinned {ok:true,dataset}, lists confirmed rows and excludes unconfirmed/unit-less/inactive', async () => {
  const auth = makeAuth();
  const { store, calls } = makeStore();
  const handler = createKnowledgePublishHandler({ auth, store });
  const response = await handler(makeRequest({ body: { action: 'preview' } }));
  const { body } = await readJson(response);
  const expected = expectedBlock();

  assert.equal(response.status, 200);
  assert.equal(response.headers.get('access-control-allow-origin'), '*');
  assert.equal(body.ok, true);
  assert.equal(body.catalog_version, 7);
  assert.equal(body.published_catalog_version, 6);
  assert.equal(body.out_of_date, true);
  assert.equal(body.confirmed_only, true);
  assert.equal(body.knowledge_text, expected.text);
  assert.equal(body.preview, expected.preview);
  assert.deepEqual(body.included, expected.included);
  assert.deepEqual(body.excluded, expected.excluded);
  assert.deepEqual(body.warnings, ['TRANSFER_OFF']);

  assert.ok(
    body.included.some(
      (entry) =>
        entry.type === 'branch'
        && entry.ref === 'branch:synth_main'
        && entry.label === 'Synthetic Main Branch',
    ),
  );
  assert.deepEqual(
    body.included.map((entry) => entry.label).sort(),
    [
      'Synthetic Main Branch',
      'Synthetic Switch Alpha',
      'Synthetic Wire Coil One',
      'Synthetic Wire Priced Coil Two',
    ].sort(),
  );

  assert.equal(body.excluded.length, 7);
  const expectedExcluded = [
    { type: 'branch', label: 'Synthetic Unconfirmed Branch', reason: 'needs_confirmation' },
    { type: 'branch', label: 'Synthetic Inactive Branch', reason: 'inactive' },
    { type: 'catalog', label: 'Synthetic Inactive Epsilon', reason: 'inactive' },
    { type: 'catalog', label: 'Synthetic Unconfirmed Delta', reason: 'needs_confirmation' },
    { type: 'catalog', label: 'Synthetic Priceless Gamma', reason: 'price_missing' },
    { type: 'catalog', label: 'Synthetic Unitless Beta', reason: 'price_unit_missing' },
    { type: 'catalog', label: 'Synthetic Wire Priced Coil Two', reason: 'wire_never_priced' },
  ];
  for (const expectedEntry of expectedExcluded) {
    assert.ok(
      body.excluded.some(
        (entry) =>
          entry.type === expectedEntry.type
          && entry.label === expectedEntry.label
          && entry.reason === expectedEntry.reason,
      ),
      `excluded entry ${expectedEntry.label} (${expectedEntry.reason})`,
    );
  }

  for (const requiredText of [
    '# Agent Knowledge Block',
    'This block contains confirmed rows only.',
    'Synthetic Main Branch',
    'Sells: wires, switches.',
    '+91 90000 00101',
    'Synthetic Address One',
    'Synthetic Landmark',
    'Hours: 9 AM to 6 PM.',
    'around ₹125.50 per piece (approximate)',
    'Synthetic Wire Coil One',
    'Coil lengths: 90, 180 metres.',
    'Recommended.',
    'Available on request.',
    'Notes: Synthetic wire note',
    'Sunday: Closed',
    'Monday: 09:00 to 18:00',
    'Holiday closure: 2026-12-25 (Synthetic Holiday)',
    'Transfers are OFF. Never transfer.',
    'Never quote a wire price.',
  ]) {
    assert.ok(body.knowledge_text.includes(requiredText), `text contains ${requiredText}`);
  }
  for (const forbiddenText of [
    'Synthetic Unconfirmed Branch',
    'Synthetic Inactive Branch',
    'Synthetic Unconfirmed Delta',
    'Synthetic Inactive Epsilon',
    'Synthetic Address Two',
    'Synthetic Address Three',
    '3400',
    'per coil',
    '₹99',
    '6:00 PM to 9:00 PM',
  ]) {
    assert.ok(
      !body.knowledge_text.includes(forbiddenText),
      `text must not contain ${forbiddenText}`,
    );
  }
  assert.ok(body.preview.includes('# Knowledge Block Preview'));
  assert.ok(body.preview.includes('Confirmed only: yes'));
  assert.ok(body.preview.includes('wire_never_priced'));
  assert.ok(body.preview.includes('price_unit_missing'));
  assert.ok(body.preview.includes('TRANSFER_OFF'));

  assert.deepEqual(calls.map((call) => call.method), ['getKnowledgeDataset']);
  assert.deepEqual(calls[0].args, []);
});

test('8. preview normalises missing dataset/table/settings fields and never reads a data key', async () => {
  const emptyWarnings = [
    'CATALOG_VERSION_MISSING',
    'NO_CONFIRMED_BRANCHES',
    'NO_CONFIRMED_PRICES',
    'NO_WIRE_NOTES_CONFIRMED',
    'HOURS_NOT_ENTERED',
    'TRANSFER_OFF',
  ];
  const emptyCases = [
    ['empty dataset object', { ok: true, dataset: {} }],
    [
      'missing dataset key with data present',
      {
        ok: true,
        data: { branches: fixtureDataset().branches, settings: { catalog_version: 99 } },
      },
    ],
    ['null dataset', { ok: true, dataset: null }],
    [
      'non-array fields and null settings',
      {
        ok: true,
        dataset: {
          branches: 'nope',
          catalog_items: null,
          business_hours: {},
          holidays: 'x',
          settings: null,
        },
      },
    ],
  ];

  for (const [label, readResult] of emptyCases) {
    const auth = makeAuth();
    const { store, calls } = makeStore({ getKnowledgeDataset: readResult });
    const handler = createKnowledgePublishHandler({ auth, store });
    const response = await handler(makeRequest({ body: { action: 'preview' } }));
    const { body } = await readJson(response);
    assert.equal(response.status, 200, label);
    assert.equal(body.ok, true, label);
    assert.equal(body.catalog_version, null, label);
    assert.equal(body.published_catalog_version, null, label);
    assert.equal(body.out_of_date, true, label);
    assert.equal(body.confirmed_only, true, label);
    assert.deepEqual(body.included, [], label);
    assert.deepEqual(body.excluded, [], label);
    assert.deepEqual(body.warnings, emptyWarnings, label);
    assert.ok(body.knowledge_text.includes('Knowledge version (catalog_version): not set'), label);
    assert.ok(body.knowledge_text.includes('Opening hours have not been entered'), label);
    assert.ok(body.knowledge_text.includes('Transfers are OFF'), label);
    assert.deepEqual(calls.map((call) => call.method), ['getKnowledgeDataset'], label);
  }

  const partial = fixtureDataset();
  const partialDataset = {
    branches: [partial.branches[0]],
    settings: { catalog_version: 3 },
  };
  const partialAuth = makeAuth();
  const partialStore = makeStore({
    getKnowledgeDataset: { ok: true, dataset: partialDataset },
  });
  const partialResponse = await createKnowledgePublishHandler({
    auth: partialAuth,
    store: partialStore.store,
  })(makeRequest({ body: { action: 'preview' } }));
  const { body: partialBody } = await readJson(partialResponse);
  assert.equal(partialResponse.status, 200);
  assert.equal(partialBody.catalog_version, 3);
  assert.equal(partialBody.published_catalog_version, null);
  assert.equal(partialBody.out_of_date, true);
  assert.deepEqual(
    partialBody.included.map((entry) => entry.ref),
    ['branch:synth_main'],
  );
  assert.deepEqual(partialBody.warnings, [
    'NO_CONFIRMED_PRICES',
    'NO_WIRE_NOTES_CONFIRMED',
    'TRANSFER_OFF',
  ]);
});

test('9. out_of_date matrix matches isOutOfDate for null, greater, equal and numeric strings', async () => {
  const matrix = [
    [null, null, true],
    [undefined, undefined, true],
    [5, null, true],
    [5, undefined, true],
    [5, 4, true],
    [5, 5, false],
    [4, 5, false],
    [7, 6, true],
    [7, 7, false],
    [6, 7, false],
    ['5', '4', true],
    ['5', '5', false],
    ['5', 5, false],
    [5, '5', false],
    ['abc', 4, true],
    [5, '', true],
    [5, 'abc', true],
    [NaN, 4, true],
  ];
  for (const [catalog, published, expected] of matrix) {
    assert.equal(
      isOutOfDate(catalog, published),
      expected,
      `isOutOfDate(${String(catalog)}, ${String(published)})`,
    );
  }

  const previewCases = [
    { catalog: 5, published: 4, expected: true },
    { catalog: 5, published: 5, expected: false },
    { catalog: 4, published: 5, expected: false },
    { catalog: '5', published: '4', expected: true },
    { catalog: '5', published: '5', expected: false },
    { catalog: null, published: null, expected: true },
    { catalog: 5, published: null, expected: true },
  ];
  for (const c of previewCases) {
    const label = JSON.stringify(c);
    const dataset = {
      branches: [],
      catalog_items: [],
      business_hours: [],
      holidays: [],
      settings: {
        catalog_version: c.catalog,
        published_catalog_version: c.published,
      },
    };
    const auth = makeAuth();
    const { store } = makeStore({ getKnowledgeDataset: { ok: true, dataset } });
    const response = await createKnowledgePublishHandler({ auth, store })(
      makeRequest({ body: { action: 'preview' } }),
    );
    const { body } = await readJson(response);
    assert.equal(response.status, 200, label);
    assert.equal(body.out_of_date, c.expected, label);
    assert.equal(
      body.catalog_version,
      c.catalog === null ? null : Number(c.catalog),
      label,
    );
    assert.equal(body.published_catalog_version, c.published, label);
  }
});

test('10. preview binds real createSupabaseAdminStore(fakeClient) to the handler with pinned dataset shape agreement', async () => {
  const fixture = fixtureDataset();
  const { client, calls: clientCalls } = makeFakeAdminClient({
    branches: fixture.branches,
    catalog_items: fixture.catalog_items,
    business_hours: fixture.business_hours,
    holidays: fixture.holidays,
    settings: fixture.settings,
  });
  const store = createSupabaseAdminStore(client);

  const datasetResult = await store.getKnowledgeDataset();
  assert.equal(datasetResult.ok, true);
  assert.equal(Object.prototype.hasOwnProperty.call(datasetResult, 'data'), false);
  assert.deepEqual(Object.keys(datasetResult.dataset).sort(), [
    'branches',
    'business_hours',
    'catalog_items',
    'holidays',
    'settings',
  ]);
  assert.deepEqual(datasetResult.dataset.branches, fixture.branches);
  assert.deepEqual(datasetResult.dataset.catalog_items, fixture.catalog_items);
  assert.deepEqual(datasetResult.dataset.business_hours, fixture.business_hours);
  assert.deepEqual(datasetResult.dataset.holidays, fixture.holidays);
  assert.deepEqual(datasetResult.dataset.settings, fixture.settings);

  const auth = makeAuth();
  const handler = createKnowledgePublishHandler({ auth, store });
  const response = await handler(makeRequest({ body: { action: 'preview' } }));
  const { body } = await readJson(response);
  const expected = buildKnowledgeBlock(generatorInputFromDataset(datasetResult.dataset));

  assert.equal(response.status, 200);
  assert.equal(body.ok, true);
  assert.equal(body.knowledge_text, expected.text);
  assert.equal(body.preview, expected.preview);
  assert.deepEqual(body.included, expected.included);
  assert.deepEqual(body.excluded, expected.excluded);
  assert.deepEqual(body.warnings, expected.warnings);
  assert.equal(body.catalog_version, 7);
  assert.equal(body.published_catalog_version, 6);
  assert.equal(body.out_of_date, true);
  assert.equal(body.confirmed_only, true);

  assert.ok(
    body.included.some(
      (entry) => entry.type === 'branch' && entry.label === 'Synthetic Main Branch',
    ),
  );
  assert.ok(
    body.excluded.some(
      (entry) =>
        entry.label === 'Synthetic Unitless Beta' && entry.reason === 'price_unit_missing',
    ),
  );

  const selectedTables = clientCalls
    .filter((call) => call.op === 'select')
    .map((call) => call.table);
  for (const table of [
    'branches',
    'catalog_items',
    'business_hours',
    'holidays',
    'settings',
  ]) {
    assert.equal(
      selectedTables.filter((name) => name === table).length,
      2,
      `adapter selected ${table} twice (direct + handler)`,
    );
  }
  assert.equal(
    clientCalls.filter(
      (call) =>
        call.op === 'eq'
        && call.table === 'settings'
        && call.column === 'id'
        && call.value === 1,
    ).length,
    2,
  );
  assert.equal(clientCalls.filter((call) => call.op === 'rpc').length, 0);
  assert.equal(auth.calls.length, 2);
});

// ---------------------------------------------------------------------------
// Publish: stale protection, payload and idempotent response
// ---------------------------------------------------------------------------

test('11. publish rejects stale catalog_version with 409 and zero writes', async () => {
  for (const stale of [6, 8]) {
    const auth = makeAuth();
    const { store, calls } = makeStore();
    const handler = createKnowledgePublishHandler({ auth, store });
    const response = await handler(
      makeRequest({ body: { action: 'publish', catalog_version: stale } }),
    );
    const { text, body } = await readJson(response);
    assert.equal(response.status, 409, `stale ${stale}`);
    assert.deepEqual(body, { ok: false, error: 'stale_catalog_version' }, `stale ${stale}`);
    assert.deepEqual(calls.map((call) => call.method), ['getKnowledgeDataset']);
    assert.ok(!text.includes('Agent Knowledge Block'));
    assert.ok(!text.includes(TOKEN));
  }

  const dataset = fixtureDataset();
  dataset.settings.catalog_version = null;
  const auth = makeAuth();
  const { store, calls } = makeStore({
    getKnowledgeDataset: { ok: true, dataset },
  });
  const response = await createKnowledgePublishHandler({ auth, store })(
    makeRequest({ body: { action: 'publish', catalog_version: 1 } }),
  );
  assert.equal(response.status, 409);
  assert.deepEqual(await response.json(), { ok: false, error: 'stale_catalog_version' });
  assert.deepEqual(calls.map((call) => call.method), ['getKnowledgeDataset']);
});

test('12. publish success sends exact RPC payload with verified actor and merges the generated block', async () => {
  const expected = expectedBlock();
  const publication = { ...DEFAULT_PUBLICATION, note: 'Synthetic publish note' };
  const auth = makeAuth();
  const { store, calls } = makeStore({
    publishKnowledgeBlock: async () => ({
      ok: true,
      data: { ok: true, changed: true, publication },
    }),
  });
  const handler = createKnowledgePublishHandler({ auth, store });
  const response = await handler(
    makeRequest({
      body: {
        action: 'publish',
        catalog_version: 7,
        note: 'Synthetic publish note',
      },
    }),
  );
  const { body } = await readJson(response);

  assert.equal(response.status, 200);
  assert.deepEqual(body, {
    ok: true,
    changed: true,
    publication,
    knowledge_text: expected.text,
    preview: expected.preview,
    included: expected.included,
    excluded: expected.excluded,
    warnings: expected.warnings,
  });
  assert.deepEqual(calls.map((call) => call.method), [
    'getKnowledgeDataset',
    'publishKnowledgeBlock',
  ]);
  assert.equal(calls[1].args[0], USER_ID);
  assert.deepEqual(calls[1].args[1], {
    catalog_version: 7,
    knowledge_text: expected.text,
    preview: expected.preview,
    included: expected.included,
    excluded: expected.excluded,
    warnings: expected.warnings,
    note: 'Synthetic publish note',
  });
});

test('13. publish idempotent changed false path returns changed false and null note when omitted', async () => {
  for (const changedValue of [false, 'yes', 1, undefined]) {
    const publication = { ...DEFAULT_PUBLICATION, note: null };
    const data = { ok: true, publication };
    if (changedValue !== undefined) data.changed = changedValue;
    const expected = expectedBlock();
    const auth = makeAuth();
    const { store, calls } = makeStore({
      publishKnowledgeBlock: async () => ({ ok: true, data }),
    });
    const handler = createKnowledgePublishHandler({ auth, store });
    const response = await handler(
      makeRequest({ body: { action: 'publish', catalog_version: 7 } }),
    );
    const { body } = await readJson(response);

    assert.equal(response.status, 200, `changed=${String(changedValue)}`);
    assert.equal(body.changed, false, `strict changed true check (${String(changedValue)})`);
    assert.deepEqual(body.publication, publication);
    assert.equal(body.knowledge_text, expected.text);
    assert.equal(body.preview, expected.preview);
    assert.deepEqual(body.included, expected.included);
    assert.deepEqual(body.excluded, expected.excluded);
    assert.deepEqual(body.warnings, expected.warnings);
    assert.equal(calls[1].args[0], USER_ID);
    assert.equal(calls[1].args[1].catalog_version, 7);
    assert.equal(calls[1].args[1].note, null);
  }
});

// ---------------------------------------------------------------------------
// Manual-assisted apply recording and staging verification
// ---------------------------------------------------------------------------

test('14. record_applied with provided app_id sends exact payload/method once with verified manager actor', async () => {
  for (const method of ['paste', 'mcp']) {
    const recordData = {
      ok: true,
      changed: true,
      publication_id: PUBLICATION_ID,
      agent_id: AGENT_ID,
      app_version: 9,
    };
    const auth = makeAuth({
      profile: {
        id: MANAGER_ID,
        role: 'manager',
        active: true,
        full_name: 'Synthetic Manager',
      },
    });
    const { store, calls } = makeStore({
      recordKnowledgeApplied: async () => ({ ok: true, data: recordData }),
    });
    const handler = createKnowledgePublishHandler({ auth, store });
    const response = await handler(
      makeRequest({
        body: {
          action: 'record_applied',
          publication_id: PUBLICATION_ID,
          app_id: method === 'paste' ? '  synthetic-app-id  ' : 'synthetic-app-id',
          agent_version: 9,
          apply_method: method,
          note: 'Synthetic apply note',
        },
      }),
    );
    const { text, body } = await readJson(response);

    assert.equal(response.status, 200, method);
    assert.deepEqual(body, recordData, method);
    assert.equal(calls.length, 1, method);
    assert.equal(calls[0].method, 'recordKnowledgeApplied', method);
    assert.deepEqual(
      calls[0].args,
      [
        MANAGER_ID,
        {
          publication_id: PUBLICATION_ID,
          app_id: 'synthetic-app-id',
          agent_version: 9,
          apply_method: method,
          note: 'Synthetic apply note',
        },
      ],
      method,
    );
    assert.ok(!text.includes(TOKEN), `${method} token leak`);
    assert.ok(!text.includes('Synthetic apply note'), `${method} note echo`);
  }
});

test('15. record_applied resolves omitted/blank app_id from getAgentAppId and returns 400 app_id_required when absent', async () => {
  const recordData = {
    ok: true,
    changed: true,
    publication_id: PUBLICATION_ID,
    agent_id: AGENT_ID,
    app_version: 9,
  };

  const bodies = [
    ['omitted', { action: 'record_applied', publication_id: PUBLICATION_ID, agent_version: 9, apply_method: 'mcp' }],
    ['null', { action: 'record_applied', publication_id: PUBLICATION_ID, app_id: null, agent_version: 9, apply_method: 'mcp' }],
    ['blank', { action: 'record_applied', publication_id: PUBLICATION_ID, app_id: '   ', agent_version: 9, apply_method: 'mcp' }],
  ];
  for (const [label, body] of bodies) {
    const auth = makeAuth();
    const { store, calls } = makeStore({
      getAgentAppId: async () => ({ ok: true, app_id: 'resolved-app-id' }),
      recordKnowledgeApplied: async () => ({ ok: true, data: recordData }),
    });
    const handler = createKnowledgePublishHandler({ auth, store });
    const response = await handler(makeRequest({ body }));
    const { body: responseBody } = await readJson(response);
    assert.equal(response.status, 200, label);
    assert.deepEqual(responseBody, recordData, label);
    assert.deepEqual(
      calls.map((call) => call.method),
      ['getAgentAppId', 'recordKnowledgeApplied'],
      label,
    );
    assert.deepEqual(
      calls[1].args,
      [
        USER_ID,
        {
          publication_id: PUBLICATION_ID,
          app_id: 'resolved-app-id',
          agent_version: 9,
          apply_method: 'mcp',
          note: null,
        },
      ],
      label,
    );
  }

  for (const readResult of [
    { ok: true, app_id: null },
    { ok: true, app_id: '   ' },
    { ok: true, app_id: 123 },
  ]) {
    const auth = makeAuth();
    const { store, calls } = makeStore({ getAgentAppId: readResult });
    const handler = createKnowledgePublishHandler({ auth, store });
    const response = await handler(
      makeRequest({
        body: {
          action: 'record_applied',
          publication_id: PUBLICATION_ID,
          agent_version: 9,
          apply_method: 'paste',
        },
      }),
    );
    const { body } = await readJson(response);
    assert.equal(response.status, 400, JSON.stringify(readResult));
    assert.deepEqual(body, { ok: false, error: 'app_id_required' });
    assert.deepEqual(calls.map((call) => call.method), ['getAgentAppId']);
  }

  const readFailures = [
    { label: 'store_error mapping', result: { ok: false, error: 'store_error' }, status: 500, error: 'internal_error' },
    { label: 'unknown error mapping', result: { ok: false, error: `raw ${TOKEN} ${TEST_PHONE}` }, status: 500, error: 'internal_error' },
    { label: 'forbidden actor mapping', result: { ok: false, error: 'forbidden_actor' }, status: 403, error: 'forbidden' },
    { label: 'non-object result', result: null, status: 500, error: 'invalid_response' },
    { label: 'array result', result: [], status: 500, error: 'invalid_response' },
    { label: 'missing ok result', result: { app_id: 'synthetic-app-id' }, status: 500, error: 'invalid_response' },
  ];
  for (const c of readFailures) {
    const auth = makeAuth();
    const { store, calls } = makeStore({ getAgentAppId: c.result });
    const handler = createKnowledgePublishHandler({ auth, store });
    const response = await handler(
      makeRequest({
        body: {
          action: 'record_applied',
          publication_id: PUBLICATION_ID,
          agent_version: 9,
          apply_method: 'paste',
        },
      }),
    );
    const { text, body } = await readJson(response);
    assert.equal(response.status, c.status, c.label);
    assert.deepEqual(body, { ok: false, error: c.error }, c.label);
    assert.deepEqual(calls.map((call) => call.method), ['getAgentAppId'], c.label);
    assert.ok(!text.includes(TOKEN), `${c.label} token leak`);
    assert.ok(!text.includes(TEST_PHONE), `${c.label} phone leak`);
  }

  const throwAuth = makeAuth();
  const throwStore = makeStore({
    getAgentAppId: async () => {
      throw new Error(`agent app read boom ${TOKEN} ${TEST_PHONE}`);
    },
  });
  const throwResponse = await createKnowledgePublishHandler({
    auth: throwAuth,
    store: throwStore.store,
  })(
    makeRequest({
      body: {
        action: 'record_applied',
        publication_id: PUBLICATION_ID,
        agent_version: 9,
        apply_method: 'paste',
      },
    }),
  );
  const { text: throwText, body: throwBody } = await readJson(throwResponse);
  assert.equal(throwResponse.status, 500);
  assert.deepEqual(throwBody, { ok: false, error: 'internal_error' });
  assert.deepEqual(throwStore.calls.map((call) => call.method), ['getAgentAppId']);
  assert.ok(!throwText.includes(TOKEN));
  assert.ok(!throwText.includes(TEST_PHONE));
  assert.ok(!throwText.includes('boom'));
});

test('16. mark_staging_tested sends exact payload and returns pinned changed true/false RPC shapes unchanged', async () => {
  const changedData = {
    ok: true,
    changed: true,
    publication_id: PUBLICATION_ID,
    staging_tested_at: '2026-12-20T00:10:00.000Z',
  };
  const repeatData = {
    ok: true,
    changed: false,
    publication_id: PUBLICATION_ID,
    staging_tested_at: '2026-12-20T00:10:00.000Z',
  };
  const cases = [
    {
      label: 'changed true',
      data: changedData,
      body: {
        action: 'mark_staging_tested',
        publication_id: PUBLICATION_ID,
        note: 'Synthetic staging note',
      },
      expectedNote: 'Synthetic staging note',
    },
    {
      label: 'idempotent changed false',
      data: repeatData,
      body: {
        action: 'mark_staging_tested',
        publication_id: PUBLICATION_ID,
        note: 'Synthetic staging note',
      },
      expectedNote: 'Synthetic staging note',
    },
    {
      label: 'note omitted',
      data: { ...changedData, changed: false },
      body: { action: 'mark_staging_tested', publication_id: PUBLICATION_ID },
      expectedNote: null,
    },
  ];

  for (const c of cases) {
    const auth = makeAuth();
    const { store, calls } = makeStore({
      markKnowledgeStagingTested: async () => ({ ok: true, data: c.data }),
    });
    const handler = createKnowledgePublishHandler({ auth, store });
    const response = await handler(makeRequest({ body: c.body }));
    const { body } = await readJson(response);
    assert.equal(response.status, 200, c.label);
    assert.deepEqual(body, c.data, c.label);
    assert.equal(body.publication_id, PUBLICATION_ID, c.label);
    assert.equal(body.staging_tested_at, '2026-12-20T00:10:00.000Z', c.label);
    assert.equal(calls.length, 1, c.label);
    assert.equal(calls[0].method, 'markKnowledgeStagingTested', c.label);
    assert.deepEqual(
      calls[0].args,
      [
        USER_ID,
        { publication_id: PUBLICATION_ID, note: c.expectedNote },
      ],
      c.label,
    );
  }
});

// ---------------------------------------------------------------------------
// Store failure mapping, invalid responses and sanitized errors
// ---------------------------------------------------------------------------

test('17. store failures map through mapAdminStoreFailure with safe statuses and no raw error/token/body leak', async () => {
  const writeActions = [
    {
      name: 'publish',
      method: 'publishKnowledgeBlock',
      body: { action: 'publish', catalog_version: 7, note: 'Synthetic note text' },
      callCount: 2,
    },
    {
      name: 'record_applied',
      method: 'recordKnowledgeApplied',
      body: {
        action: 'record_applied',
        publication_id: PUBLICATION_ID,
        app_id: 'synthetic-app-id',
        agent_version: 9,
        apply_method: 'paste',
        note: 'Synthetic apply note',
      },
      callCount: 1,
    },
    {
      name: 'mark_staging_tested',
      method: 'markKnowledgeStagingTested',
      body: {
        action: 'mark_staging_tested',
        publication_id: PUBLICATION_ID,
        note: 'Synthetic staging note',
      },
      callCount: 1,
    },
  ];

  const errorCases = [
    { error: 'stale_catalog_version', status: 409, expected: 'stale_catalog_version' },
    { error: 'publication_not_found', status: 404, expected: 'publication_not_found' },
    { error: 'invalid_payload', status: 400, expected: 'invalid_payload' },
    { error: 'forbidden_actor', status: 403, expected: 'forbidden' },
    { error: 'provider_error', status: 502, expected: 'provider_error' },
    { error: 'store_error', status: 500, expected: 'internal_error' },
    { error: 'rpc_error', status: 500, expected: 'internal_error' },
    {
      error: `raw database failure ${TEST_PHONE} ${TOKEN} Synthetic note text`,
      status: 500,
      expected: 'internal_error',
    },
  ];

  for (const action of writeActions) {
    for (const c of errorCases) {
      const auth = makeAuth();
      const { store, calls } = makeStore({
        [action.method]: async () => ({ ok: false, error: c.error }),
      });
      const handler = createKnowledgePublishHandler({ auth, store });
      const response = await handler(makeRequest({ body: action.body }));
      const { text, body } = await readJson(response);
      const label = `${action.name} ${c.error}`;
      assert.equal(response.status, c.status, label);
      assert.deepEqual(body, { ok: false, error: c.expected }, label);
      assert.equal(calls.length, action.callCount, label);
      assert.ok(!text.includes(TOKEN), `${label} token leak`);
      assert.ok(!text.includes(TEST_PHONE), `${label} phone leak`);
      assert.ok(!text.includes('raw database failure'), `${label} raw error leak`);
      assert.ok(!text.includes('Synthetic Main Branch'), `${label} knowledge text leak`);
      assert.ok(!text.includes('Agent Knowledge Block'), `${label} knowledge text leak`);
      assert.ok(!text.includes('Synthetic note text'), `${label} note leak`);
      assert.ok(!text.includes('Synthetic apply note'), `${label} note leak`);
      assert.ok(!text.includes('Synthetic staging note'), `${label} note leak`);
    }
  }

  const previewCases = [
    {
      label: 'read store_error',
      result: { ok: false, error: 'store_error' },
      status: 500,
      expected: 'internal_error',
    },
    {
      label: 'read forbidden_actor',
      result: { ok: false, error: 'forbidden_actor' },
      status: 403,
      expected: 'forbidden',
    },
    {
      label: 'read unknown error',
      result: { ok: false, error: `raw read ${TOKEN} ${TEST_PHONE}` },
      status: 500,
      expected: 'internal_error',
    },
    {
      label: 'read null result',
      result: null,
      status: 500,
      expected: 'invalid_response',
    },
    {
      label: 'read array result',
      result: [],
      status: 500,
      expected: 'invalid_response',
    },
    {
      label: 'read missing ok',
      result: { data: { ok: true } },
      status: 500,
      expected: 'invalid_response',
    },
    {
      label: 'read non-boolean ok',
      result: { ok: 'yes', dataset: {} },
      status: 500,
      expected: 'invalid_response',
    },
  ];
  for (const c of previewCases) {
    const auth = makeAuth();
    const { store, calls } = makeStore({ getKnowledgeDataset: c.result });
    const handler = createKnowledgePublishHandler({ auth, store });
    const response = await handler(makeRequest({ body: { action: 'preview' } }));
    const { text, body } = await readJson(response);
    assert.equal(response.status, c.status, c.label);
    assert.deepEqual(body, { ok: false, error: c.expected }, c.label);
    assert.deepEqual(calls.map((call) => call.method), ['getKnowledgeDataset'], c.label);
    assert.ok(!text.includes(TOKEN), `${c.label} token leak`);
    assert.ok(!text.includes(TEST_PHONE), `${c.label} phone leak`);
    assert.ok(!text.includes('raw read'), `${c.label} raw error leak`);
  }
});

test('18. invalid store write results map to 500 invalid_response and thrown store/read errors to sanitized 500 internal_error', async () => {
  const writeActions = [
    {
      name: 'publish',
      method: 'publishKnowledgeBlock',
      body: { action: 'publish', catalog_version: 7, note: 'Synthetic publish note' },
      callCount: 2,
    },
    {
      name: 'record_applied',
      method: 'recordKnowledgeApplied',
      body: {
        action: 'record_applied',
        publication_id: PUBLICATION_ID,
        app_id: 'synthetic-app-id',
        agent_version: 9,
        apply_method: 'paste',
        note: 'Synthetic apply note',
      },
      callCount: 1,
    },
    {
      name: 'mark_staging_tested',
      method: 'markKnowledgeStagingTested',
      body: {
        action: 'mark_staging_tested',
        publication_id: PUBLICATION_ID,
        note: 'Synthetic staging note',
      },
      callCount: 1,
    },
  ];

  const badResults = [
    ['null', null],
    ['array', []],
    ['string', 'text'],
    ['missing data', { ok: true }],
    ['null data', { ok: true, data: null }],
    ['array data', { ok: true, data: [] }],
    ['string data', { ok: true, data: 'text' }],
    ['data ok false', { ok: true, data: { ok: false, changed: true } }],
    ['data missing ok', { ok: true, data: { changed: true } }],
    ['non-boolean ok true', { ok: 'true', data: { ok: true } }],
    ['missing ok flag', { data: { ok: true } }],
  ];

  for (const action of writeActions) {
    for (const [label, bad] of badResults) {
      const auth = makeAuth();
      const { store, calls } = makeStore({
        [action.method]: async () => bad,
      });
      const handler = createKnowledgePublishHandler({ auth, store });
      const response = await handler(makeRequest({ body: action.body }));
      const { text, body } = await readJson(response);
      const testLabel = `${action.name} ${label}`;
      assert.equal(response.status, 500, testLabel);
      assert.deepEqual(body, { ok: false, error: 'invalid_response' }, testLabel);
      assert.equal(calls.length, action.callCount, testLabel);
      assert.ok(!text.includes(TOKEN), `${testLabel} token leak`);
      assert.ok(!text.includes(TEST_PHONE), `${testLabel} phone leak`);
      assert.ok(!text.includes('Agent Knowledge Block'), `${testLabel} text leak`);
    }

    const auth = makeAuth();
    const sensitive = `boom ${TOKEN} ${TEST_PHONE} Synthetic Main Branch`;
    const { store, calls } = makeStore({
      [action.method]: async () => {
        throw new Error(sensitive);
      },
    });
    const handler = createKnowledgePublishHandler({ auth, store });
    const response = await handler(makeRequest({ body: action.body }));
    const { text, body } = await readJson(response);
    const throwLabel = `${action.name} throw`;
    assert.equal(response.status, 500, throwLabel);
    assert.deepEqual(body, { ok: false, error: 'internal_error' }, throwLabel);
    assert.equal(calls.length, action.callCount, throwLabel);
    assert.ok(!text.includes(TOKEN), `${throwLabel} token leak`);
    assert.ok(!text.includes(TEST_PHONE), `${throwLabel} phone leak`);
    assert.ok(!text.includes('boom'), `${throwLabel} raw error leak`);
    assert.ok(!text.includes('Synthetic Main Branch'), `${throwLabel} text leak`);
  }

  const auth = makeAuth();
  const { store, calls } = makeStore({
    getKnowledgeDataset: async () => {
      throw new Error(`read boom ${TOKEN} ${TEST_PHONE} Synthetic Main Branch`);
    },
  });
  const handler = createKnowledgePublishHandler({ auth, store });
  const response = await handler(makeRequest({ body: { action: 'preview' } }));
  const { text, body } = await readJson(response);
  assert.equal(response.status, 500);
  assert.deepEqual(body, { ok: false, error: 'internal_error' });
  assert.equal(calls.length, 1);
  assert.ok(!text.includes(TOKEN));
  assert.ok(!text.includes(TEST_PHONE));
  assert.ok(!text.includes('read boom'));
  assert.ok(!text.includes('Synthetic Main Branch'));
});

// ---------------------------------------------------------------------------
// Static assertions for the thin Deno entry
// ---------------------------------------------------------------------------

test('19. knowledge-publish entry exists and imports only pinned supabase-js plus shared auth/store/handler', () => {
  assert.ok(existsSync(path.join(root, ENTRY_PATH)), 'knowledge-publish entry must exist');
  const source = read(ENTRY_PATH);

  assert.ok(
    source.includes("import { createClient } from 'npm:@supabase/supabase-js@2.120.1';"),
    'entry imports pinned createClient',
  );
  const versions = [...source.matchAll(/npm:@supabase\/supabase-js@([^']+)/g)].map(
    (match) => match[1],
  );
  assert.deepEqual(versions, ['2.120.1'], 'only the pinned supabase-js version is imported');
  assert.ok(!/supabase-js@3/.test(source), 'must not use supabase-js v3');
  assert.ok(!/supabase-js@[^'\s]*-/.test(source), 'must not use a prerelease suffix');
  assert.ok(!/supabase-js@[^'\s]*next/.test(source), 'must not use a next prerelease');
  assert.equal(
    (source.match(/npm:@supabase\/supabase-js@/g) ?? []).length,
    1,
    'exactly one pinned supabase-js import',
  );

  assert.ok(
    source.includes(
      "import { createSupabaseDashboardAuth } from '../_shared/dashboard-auth-supabase.ts';",
    ),
    'entry imports createSupabaseDashboardAuth',
  );
  assert.ok(
    source.includes(
      "import { createSupabaseAdminStore } from '../_shared/admin-store-supabase.ts';",
    ),
    'entry imports createSupabaseAdminStore',
  );
  assert.ok(
    source.includes(
      "import { createKnowledgePublishHandler } from '../_shared/knowledge-publish-handler.ts';",
    ),
    'entry imports createKnowledgePublishHandler',
  );
  assert.ok(
    source.includes('const handler = createKnowledgePublishHandler({'),
    'entry creates the handler factory',
  );
  assert.ok(
    source.includes('auth: createSupabaseDashboardAuth(client)'),
    'entry wires the Supabase auth adapter',
  );
  assert.ok(
    source.includes('store: createSupabaseAdminStore(client)'),
    'entry wires the Supabase admin store adapter',
  );
  assert.ok(
    source.includes('createClient(supabaseUrl, serviceRoleKey, {'),
    'entry creates the service client from env names only',
  );
  assert.ok(source.includes('persistSession: false'), 'entry disables session persistence');
  assert.ok(source.includes('autoRefreshToken: false'), 'entry disables auto refresh');
  assert.ok(source.includes('Deno.serve((req) => handler(req))'), 'entry delegates to handler');
  assert.ok(
    source.includes('Deno.serve((req) => misconfiguredResponse(req))'),
    'entry serves constant guard when misconfigured',
  );
});

test('20. knowledge-publish entry reads only SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY and guards misconfiguration with CORS-aware constants', () => {
  const source = read(ENTRY_PATH);

  const envNames = [...source.matchAll(/Deno\.env\.get\('([^']+)'\)/g)]
    .map((match) => match[1])
    .sort();
  assert.deepEqual(envNames, ['SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_URL']);
  assert.equal((source.match(/Deno\.env\b/g) ?? []).length, 2, 'exactly two Deno.env accesses');
  assert.ok(
    source.includes("const supabaseUrl = Deno.env.get('SUPABASE_URL');"),
    'reads SUPABASE_URL',
  );
  assert.ok(
    source.includes("const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');"),
    'reads SUPABASE_SERVICE_ROLE_KEY',
  );
  for (const forbiddenEnv of [
    'SARVAM_API_KEY',
    'SARVAM_WEBHOOK_SIGNING_SECRET',
    'TOOL_SECRET',
    'CRON_SECRET',
    'SUPABASE_ANON_KEY',
    'TICKET_TOOL_MODE',
    'START_HOOK_MODE',
    'api_key',
  ]) {
    assert.ok(!source.includes(forbiddenEnv), `entry must not mention ${forbiddenEnv}`);
  }

  assert.ok(
    source.includes("JSON.stringify({ ok: false, error: 'server_misconfigured' })"),
    'guard returns the constant misconfigured body',
  );
  assert.ok(source.includes('status: 500'), 'guard uses status 500');
  assert.ok(source.includes('status: 204'), 'guard OPTIONS uses status 204');
  assert.equal(
    (source.match(/new Response\(/g) ?? []).length,
    1,
    'entry has one Response construction (the misconfigured guard)',
  );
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

  const guardLine = source
    .split(/\r?\n/)
    .find((line) => line.includes("error: 'server_misconfigured'"));
  assert.ok(guardLine, 'guard line exists');
  for (const envName of ['supabaseUrl', 'serviceRoleKey']) {
    assert.ok(!guardLine.includes(envName), `guard line must not reference ${envName}`);
  }
  const responseLine = source
    .split(/\r?\n/)
    .find((line) => line.includes('new Response('));
  assert.ok(responseLine, 'response construction line exists');
  for (const envName of ['supabaseUrl', 'serviceRoleKey']) {
    assert.ok(!responseLine.includes(envName), `response line must not reference ${envName}`);
  }
});

test('21. knowledge-publish entry stays thin, secret-free and documents route, requirements, --no-verify-jwt and manual paste/MCP apply', () => {
  const source = read(ENTRY_PATH);

  for (const forbidden of [
    'console.',
    'process.env',
    'fetch(',
    'verifyJwt',
    'supabase.auth.getUser',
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
    'SARVAM_API_KEY',
    'api.sarvam.ai',
    'mcp.sarvam.ai',
  ]) {
    assert.ok(!source.includes(forbidden), `entry must not contain ${forbidden}`);
  }
  assert.ok(!source.includes('${'), 'entry must not use string interpolation');
  assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(source), 'no sk_ literal');
  assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(source), 'no whsec_ literal');
  assert.ok(!/Bearer\s+[A-Za-z0-9._-]{10,}/.test(source), 'no bearer token literal');

  // Thin entry: no generation/validation/parsing logic lives here.
  for (const logic of [
    'knowledge_text',
    'buildKnowledgeBlock',
    'validateKnowledgePublishRequest',
    'publish_knowledge_block',
  ]) {
    assert.ok(!source.includes(logic), `entry must stay thin without ${logic}`);
  }

  assert.ok(
    source.includes('Route: POST /functions/v1/knowledge-publish'),
    'documents the route',
  );
  for (const requirement of ['KNOW-02', 'KNOW-03', 'UI-07']) {
    assert.ok(source.includes(requirement), `links requirement ${requirement}`);
  }
  assert.ok(source.includes('--no-verify-jwt'), 'documents --no-verify-jwt');
  assert.ok(source.includes('Authorization'), 'documents Authorization header');
  assert.ok(source.includes('Bearer'), 'documents Bearer token');
  assert.ok(source.includes('active profile'), 'documents active profile check');
  assert.ok(source.includes('invokeDashboardFunction'), 'documents browser invoke helper');
  assert.ok(source.includes('publishable apikey'), 'documents apikey header');
  assert.ok(source.includes('manual-assisted'), 'documents manual-assisted apply');
  assert.ok(source.includes('paste'), 'comments mention paste');
  assert.ok(source.includes('MCP'), 'comments mention MCP');
  assert.ok(
    source.includes('manual-assisted paste or MCP path only'),
    'documents manual paste/MCP path',
  );
  assert.ok(
    source.includes('no unattended authoring API'),
    'documents no unattended authoring API',
  );
});

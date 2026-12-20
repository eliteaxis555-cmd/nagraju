// Zero-dependency unit tests for the Phase 6 settings, agent-modes and
// admin-only users backend (UI-13, UI-10, OPS-01, OPS-02, T-6-21..T-6-25).
// Run with: node --test tests/phase6-settings.test.mjs
//
// Fake auth/store/client adapters and Request/Response only; no network,
// database, credentials or env-file reads. Synthetic emails
// (phase6-*@example.test), synthetic values and synthetic password literals
// only - never real credentials.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createSettingsUpdateHandler,
  createAgentModesHandler,
} from '../supabase/functions/_shared/settings-handlers.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const TOKEN = 'tok-synthetic-phase6-settings-1';
const ACTOR_ID = '00000000-0000-4000-8000-000000000661';
const ACTOR_ID_2 = '00000000-0000-4000-8000-000000000669';
const TARGET_USER_ID = '00000000-0000-4000-8000-000000000662';
const CREATED_USER_ID = '00000000-0000-4000-8000-000000000663';
const OTHER_USER_ID = '00000000-0000-4000-8000-000000000664';
const SYNTHETIC_EMAIL = 'phase6-settings-owner@example.test';
const SYNTHETIC_NEW_EMAIL = 'phase6-new-user@example.test';
const SYNTHETIC_PASSWORD = 'synthetic-pass-phase6-1234';

function makeAuth(options = {}) {
  const calls = [];
  const profile =
    options.profile !== undefined
      ? options.profile
      : { id: ACTOR_ID, role: 'admin', active: true, full_name: 'Synthetic Admin' };
  return {
    calls,
    async verifyAccessToken(token) {
      calls.push({ op: 'verifyAccessToken', token });
      if (options.verifyThrows) throw new Error(`verify boom ${TOKEN} ${SYNTHETIC_EMAIL}`);
      if (options.verifyNull) return null;
      if (options.verifyResult !== undefined) return options.verifyResult;
      const id = profile && typeof profile.id === 'string' ? profile.id : ACTOR_ID;
      return { id };
    },
    async loadProfile(userId) {
      calls.push({ op: 'loadProfile', userId });
      if (options.profileThrows) throw new Error(`profile boom ${TOKEN} ${SYNTHETIC_EMAIL}`);
      if (profile === null) return null;
      if (options.profileRaw !== undefined) return options.profileRaw;
      return profile;
    },
  };
}

function makeSettingsStore(handlers = {}) {
  const calls = [];
  const store = {};
  for (const method of ['updateSettings', 'updateAgentModes']) {
    store[method] = async (...args) => {
      calls.push({ method, args });
      const override = handlers[method];
      if (typeof override === 'function') return override(...args);
      if (override !== undefined) return override;
      return { ok: true, data: { ok: true, changed: true, marker: 'settings-rpc' } };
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
  return new Request('https://example.test/functions/v1/settings-test', init);
}

async function readJson(response) {
  const text = await response.text();
  return { text, body: JSON.parse(text) };
}

const SETTINGS_HANDLERS = [
  {
    name: 'settings-update',
    create: createSettingsUpdateHandler,
    method: 'updateSettings',
    validBody: () => ({ patch: { mask_pii: false } }),
    expectedArgs: () => [ACTOR_ID, { mask_pii: false }],
  },
  {
    name: 'agent-modes',
    create: createAgentModesHandler,
    method: 'updateAgentModes',
    validBody: () => ({ start_hook_mode: 'off', ticket_tool_mode: 'on' }),
    expectedArgs: () => [ACTOR_ID, 'off', 'on'],
  },
];

// ---------------------------------------------------------------------------
// Task 1: settings-update and agent-modes handler module
// ---------------------------------------------------------------------------

test('1. settings-handlers.ts stays pure, imports auth/editor helpers and exports factories', () => {
  const rel = 'supabase/functions/_shared/settings-handlers.ts';
  assert.ok(existsSync(path.join(root, rel)), 'settings-handlers.ts must exist');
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
    'users-store-supabase',
    'new Response(',
  ]) {
    assert.ok(!source.includes(forbidden), `handler source must not contain ${forbidden}`);
  }
  assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(source), 'no sk_ literal');
  assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(source), 'no whsec_ literal');
  assert.ok(!/Bearer\s+[A-Za-z0-9._-]{10,}/.test(source), 'no bearer literal');

  assert.ok(source.includes("from './dashboard-auth.ts'"), 'imports dashboard-auth helpers');
  assert.ok(source.includes("from './editor-rules.ts'"), 'imports editor-rules helpers');
  for (const helper of [
    'DashboardAuthAdapter',
    'DashboardRole',
    'authenticateDashboardRequest',
    'jsonResponse',
    'methodNotAllowed',
    'preflightResponse',
    'readJsonBody',
    'mapAdminStoreFailure',
    'validateSettingsPatch',
    'validateAgentModesInput',
  ]) {
    assert.ok(source.includes(helper), `imports/uses ${helper}`);
  }

  assert.ok(source.includes('export interface SettingsStore'), 'exports SettingsStore');
  assert.ok(source.includes('export function createSettingsUpdateHandler('), 'exports settings handler');
  assert.ok(source.includes('export function createAgentModesHandler('), 'exports agent-modes handler');
  assert.equal(
    (source.match(/\['admin', 'manager'\]/g) ?? []).length,
    2,
    'both handlers restrict roles to admin and manager',
  );
  assert.ok(source.includes('preflightResponse([\'POST\'])'), 'uses OPTIONS preflight response');
  assert.ok(
    source.includes("request.method === 'OPTIONS'") &&
      source.indexOf("request.method === 'OPTIONS'") <
        source.indexOf("request.method !== 'POST'"),
    'OPTIONS check precedes the non-POST 405 check',
  );
  assert.equal(
    (source.match(/verifiedActorId\(profile\)/g) ?? []).length,
    2,
    'both handlers derive the actor from the verified profile',
  );
  assert.ok(source.includes('profile.id'), 'actor is derived from verified profile id');

  for (const entry of SETTINGS_HANDLERS) {
    const handler = entry.create({ auth: makeAuth(), store: makeSettingsStore().store });
    assert.equal(typeof handler, 'function', `${entry.name} factory returns a request handler`);
  }
});

test('2. OPTIONS preflight returns 204 CORS headers before auth/store; JSON responses set allow-origin', async () => {
  for (const entry of SETTINGS_HANDLERS) {
    const auth = makeAuth();
    const { store, calls } = makeSettingsStore();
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
    assert.equal(await preflight.text(), '', entry.name);
    assert.equal(auth.calls.length, 0, entry.name);
    assert.equal(calls.length, 0, entry.name);

    const unauthorized = await handler(makeRequest({ method: 'POST', headers: {} }));
    assert.equal(unauthorized.status, 401, entry.name);
    assert.equal(unauthorized.headers.get('access-control-allow-origin'), '*', entry.name);
    assert.equal(unauthorized.headers.get('content-type'), 'application/json', entry.name);
  }
});

test('3. non-POST requests return 405 with Allow POST before any auth or store call', async () => {
  for (const entry of SETTINGS_HANDLERS) {
    for (const method of ['GET', 'PUT', 'DELETE']) {
      const auth = makeAuth();
      const { store, calls } = makeSettingsStore();
      const handler = entry.create({ auth, store });
      const response = await handler(makeRequest({ method }));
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

test('4. valid requests return 200 with RPC data only and call the store once with the verified actor', async () => {
  for (const entry of SETTINGS_HANDLERS) {
    const auth = makeAuth();
    const { store, calls } = makeSettingsStore({
      [entry.method]: async () => ({
        ok: true,
        data: { ok: true, changed: false, handler: entry.name },
      }),
    });
    const handler = entry.create({ auth, store });
    const response = await handler(makeRequest({ body: entry.validBody() }));
    const { text, body } = await readJson(response);

    assert.equal(response.status, 200, entry.name);
    assert.equal(response.headers.get('content-type'), 'application/json', entry.name);
    assert.equal(response.headers.get('access-control-allow-origin'), '*', entry.name);
    assert.deepEqual(body, { ok: true, changed: false, handler: entry.name }, entry.name);
    assert.deepEqual(calls, [{ method: entry.method, args: entry.expectedArgs() }], entry.name);
    assert.ok(!text.includes(TOKEN), `${entry.name} response must not echo token`);
    assert.ok(!text.includes('patch') && !text.includes('start_hook_mode') && !text.includes('ticket_tool_mode'), `${entry.name} returns RPC data only`);
    assert.deepEqual(
      auth.calls,
      [
        { op: 'verifyAccessToken', token: TOKEN },
        { op: 'loadProfile', userId: ACTOR_ID },
      ],
      entry.name,
    );
  }
});

test('5. role matrix: admin and manager allowed; agent/viewer and invalid profiles denied before store', async () => {
  for (const role of ['admin', 'manager', 'agent', 'viewer']) {
    for (const entry of SETTINGS_HANDLERS) {
      const auth = makeAuth({ profile: { id: ACTOR_ID, role, active: true } });
      const { store, calls } = makeSettingsStore();
      const handler = entry.create({ auth, store });
      const response = await handler(makeRequest({ body: entry.validBody() }));
      const { body } = await readJson(response);
      const allowed = role === 'admin' || role === 'manager';

      if (allowed) {
        assert.equal(response.status, 200, `${entry.name} ${role}`);
        assert.equal(calls.length, 1, `${entry.name} ${role}`);
        assert.equal(calls[0].method, entry.method, `${entry.name} ${role}`);
        assert.equal(calls[0].args[0], ACTOR_ID, `${entry.name} ${role}`);
      } else {
        assert.equal(response.status, 403, `${entry.name} ${role}`);
        assert.equal(response.headers.get('access-control-allow-origin'), '*', `${entry.name} ${role}`);
        assert.deepEqual(body, { ok: false, error: 'forbidden' }, `${entry.name} ${role}`);
        assert.equal(calls.length, 0, `${entry.name} ${role}`);
      }
    }
  }

  // A manager is denied when inactive or carrying an unknown role.
  for (const profile of [
    { id: ACTOR_ID, role: 'admin', active: false },
    { id: ACTOR_ID, role: 'superuser', active: true },
  ]) {
    for (const entry of SETTINGS_HANDLERS) {
      const auth = makeAuth({ profile });
      const { store, calls } = makeSettingsStore();
      const response = await entry.create({ auth, store })(
        makeRequest({ body: entry.validBody() }),
      );
      assert.equal(response.status, 403, `${entry.name} ${profile.role} active=${profile.active}`);
      assert.equal(calls.length, 0, `${entry.name} ${profile.role}`);
    }
  }
});

test('6. auth failures return 401/403 before body validation with zero store calls and no leaks', async () => {
  const cases = [
    {
      label: 'missing authorization header',
      authOptions: {},
      headers: { 'content-type': 'application/json' },
      notJsonBody: true,
      status: 401,
      error: 'unauthorized',
      authCalls: 0,
    },
    {
      label: 'non-bearer authorization header',
      authOptions: {},
      headers: { authorization: 'Basic abc', 'content-type': 'application/json' },
      notJsonBody: true,
      status: 401,
      error: 'unauthorized',
      authCalls: 0,
    },
    {
      label: 'verify null',
      authOptions: { verifyNull: true },
      notJsonBody: true,
      status: 401,
      error: 'unauthorized',
      authCalls: 1,
    },
    {
      label: 'verify throws',
      authOptions: { verifyThrows: true },
      notJsonBody: true,
      status: 401,
      error: 'unauthorized',
      authCalls: 1,
    },
    {
      label: 'verify returns blank id',
      authOptions: { verifyResult: { id: '   ' } },
      notJsonBody: true,
      status: 401,
      error: 'unauthorized',
      authCalls: 1,
    },
    {
      label: 'verify returns non-string id',
      authOptions: { verifyResult: { id: 123 } },
      notJsonBody: true,
      status: 401,
      error: 'unauthorized',
      authCalls: 1,
    },
    {
      label: 'profile null',
      authOptions: { profile: null },
      notJsonBody: true,
      status: 403,
      error: 'forbidden',
      authCalls: 2,
    },
    {
      label: 'profile throws',
      authOptions: { profileThrows: true },
      notJsonBody: true,
      status: 403,
      error: 'forbidden',
      authCalls: 2,
    },
    {
      label: 'inactive profile',
      authOptions: { profile: { id: ACTOR_ID, role: 'admin', active: false } },
      notJsonBody: true,
      status: 403,
      error: 'forbidden',
      authCalls: 2,
    },
    {
      label: 'unknown role',
      authOptions: { profile: { id: ACTOR_ID, role: 'superuser', active: true } },
      notJsonBody: true,
      status: 403,
      error: 'forbidden',
      authCalls: 2,
    },
    {
      label: 'agent profile',
      authOptions: { profile: { id: ACTOR_ID, role: 'agent', active: true } },
      notJsonBody: true,
      status: 403,
      error: 'forbidden',
      authCalls: 2,
    },
    {
      label: 'viewer profile',
      authOptions: { profile: { id: ACTOR_ID, role: 'viewer', active: true } },
      notJsonBody: true,
      status: 403,
      error: 'forbidden',
      authCalls: 2,
    },
  ];

  for (const entry of SETTINGS_HANDLERS) {
    for (const c of cases) {
      const auth = makeAuth(c.authOptions);
      const { store, calls } = makeSettingsStore();
      const handler = entry.create({ auth, store });
      const headers = c.headers !== undefined ? c.headers : undefined;
      const response = await handler(
        makeRequest(c.notJsonBody ? { body: '{not-json', headers } : { body: entry.validBody(), headers }),
      );
      const { text, body } = await readJson(response);
      assert.equal(response.status, c.status, `${entry.name} ${c.label}`);
      assert.equal(response.headers.get('access-control-allow-origin'), '*', `${entry.name} ${c.label}`);
      assert.deepEqual(body, { ok: false, error: c.error }, `${entry.name} ${c.label}`);
      assert.equal(auth.calls.length, c.authCalls, `${entry.name} ${c.label}`);
      assert.equal(calls.length, 0, `${entry.name} ${c.label}`);
      assert.ok(!text.includes(TOKEN), `${entry.name} ${c.label} token leak`);
      assert.ok(!text.includes(SYNTHETIC_EMAIL), `${entry.name} ${c.label} email leak`);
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
    { label: 'number body', body: '123', status: 400, error: 'invalid_json' },
    {
      label: 'oversize body',
      body: JSON.stringify({ data: 'x'.repeat(65536) }),
      status: 413,
      error: 'payload_too_large',
    },
  ];
  for (const entry of SETTINGS_HANDLERS) {
    for (const c of cases) {
      const auth = makeAuth();
      const { store, calls } = makeSettingsStore();
      const response = await entry.create({ auth, store })(makeRequest({ body: c.body }));
      const { text, body } = await readJson(response);
      assert.equal(response.status, c.status, `${entry.name} ${c.label}`);
      assert.equal(response.headers.get('access-control-allow-origin'), '*', `${entry.name} ${c.label}`);
      assert.deepEqual(body, { ok: false, error: c.error }, `${entry.name} ${c.label}`);
      assert.equal(calls.length, 0, `${entry.name} ${c.label}`);
      assert.equal(auth.calls.length, 2, `${entry.name} ${c.label}`);
      assert.ok(!text.includes('{not-json'), `${entry.name} ${c.label} raw body leak`);
      assert.ok(!text.includes('xxxxxxxx'), `${entry.name} ${c.label} raw body leak`);
    }
  }
});

test('8. settings-update accepts only {patch} and rejects disallowed keys, bounds and incomplete rules', async () => {
  const invalidBodies = [
    { label: 'missing patch', body: {} },
    { label: 'extra top-level key', body: { patch: { mask_pii: false }, extra: 'disallowed-marker' } },
    { label: 'client actor_id', body: { patch: { mask_pii: false }, actor_id: ACTOR_ID } },
    { label: 'client actor', body: { patch: { mask_pii: false }, actor: ACTOR_ID } },
    { label: 'client role', body: { patch: { mask_pii: false }, role: 'admin' } },
    { label: 'owlish top-level key', body: JSON.parse('{"patch":{"mask_pii":false},"__proto__":{"x":1}}') },
    { label: 'null patch', body: { patch: null } },
    { label: 'array patch', body: { patch: [] } },
    { label: 'string patch', body: { patch: 'mask_pii' } },
    { label: 'empty patch', body: { patch: {} } },
    { label: 'transfer_enabled disallowed', body: { patch: { transfer_enabled: false } } },
    { label: 'start_hook_mode disallowed', body: { patch: { start_hook_mode: 'off' } } },
    { label: 'ticket_tool_mode disallowed', body: { patch: { ticket_tool_mode: 'on' } } },
    { label: 'catalog_version disallowed', body: { patch: { catalog_version: 2 } } },
    { label: 'published_catalog_version disallowed', body: { patch: { published_catalog_version: 2 } } },
    { label: 'deployment_status disallowed', body: { patch: { deployment_status: 'active' } } },
    { label: 'unknown key', body: { patch: { unknown_key: 'disallowed-marker' } } },
    { label: 'proto patch key', body: JSON.parse('{"patch":{"__proto__":{"x":1}}}') },
    { label: 'non-boolean callback_auto', body: { patch: { callback_auto_enabled: 'yes' } } },
    { label: 'non-boolean mask_pii', body: { patch: { mask_pii: 'true' } } },
    { label: 'non-boolean digest_enabled', body: { patch: { digest_enabled: 1 } } },
    { label: 'bad callback_start', body: { patch: { callback_start: '25:00' } } },
    { label: 'bad callback_end', body: { patch: { callback_end: '9:00' } } },
    { label: 'bad callback_default_time', body: { patch: { callback_default_time: '09:60' } } },
    { label: 'bad digest_time', body: { patch: { digest_time: 'noon' } } },
    { label: 'callback_days out of range', body: { patch: { callback_days: [7] } } },
    { label: 'callback_days duplicate', body: { patch: { callback_days: [1, 1] } } },
    { label: 'callback_days not array', body: { patch: { callback_days: 'mon' } } },
    { label: 'callback_max_attempts low', body: { patch: { callback_max_attempts: 0 } } },
    { label: 'callback_max_attempts high', body: { patch: { callback_max_attempts: 11 } } },
    { label: 'callback_max_attempts fraction', body: { patch: { callback_max_attempts: 1.5 } } },
    { label: 'callback_max_attempts null integer', body: { patch: { callback_max_attempts: null } } },
    { label: 'callback_gap_minutes low', body: { patch: { callback_gap_minutes: 0 } } },
    { label: 'callback_gap_minutes high', body: { patch: { callback_gap_minutes: 1441 } } },
    { label: 'callback_max_days_ahead low', body: { patch: { callback_max_days_ahead: 0 } } },
    { label: 'callback_max_days_ahead high', body: { patch: { callback_max_days_ahead: 61 } } },
    { label: 'callback_max_days_ahead string', body: { patch: { callback_max_days_ahead: '7' } } },
    { label: 'sla_hours zero', body: { patch: { sla_hours: { urgent: 0 } } } },
    { label: 'sla_hours high', body: { patch: { sla_hours: { urgent: 721 } } } },
    { label: 'sla_hours unknown priority', body: { patch: { sla_hours: { unknown: 4 } } } },
    { label: 'sla_hours non-object', body: { patch: { sla_hours: 'urgent' } } },
    { label: 'merge_tickets_hours zero', body: { patch: { merge_tickets_hours: 0 } } },
    { label: 'merge_tickets_hours high', body: { patch: { merge_tickets_hours: 721 } } },
    { label: 'scoring empty', body: { patch: { scoring: {} } } },
    { label: 'scoring unknown weight', body: { patch: { scoring: { weights: { unknown: 5 } } } } },
    { label: 'scoring negative weight', body: { patch: { scoring: { weights: { house_construction: -1 } } } } },
    { label: 'scoring weight high', body: { patch: { scoring: { weights: { house_construction: 101 } } } } },
    { label: 'scoring band order hot', body: { patch: { scoring: { bands: { hot_min: 30, warm_min: 40 } } } } },
    { label: 'scoring band order cold', body: { patch: { scoring: { bands: { cold_min: 45 } } } } },
    { label: 'scoring band order closed', body: { patch: { scoring: { bands: { closed: 2 } } } } },
    { label: 'scoring band high', body: { patch: { scoring: { bands: { hot_min: 101 } } } } },
    { label: 'scoring extra key', body: { patch: { scoring: { extra: {} } } } },
    { label: 'scoring weights not object', body: { patch: { scoring: { weights: [1] } } } },
    { label: 'bad audio_mode', body: { patch: { audio_mode: 'always' } } },
    { label: 'bad audio_archive_cap_mb low', body: { patch: { audio_archive_cap_mb: 49 } } },
    { label: 'bad audio_archive_cap_mb high', body: { patch: { audio_archive_cap_mb: 1025 } } },
    { label: 'bad alert_email value', body: { patch: { alert_email: 'not-an-email' } } },
    { label: 'bad alert_email type', body: { patch: { alert_email: 5 } } },
    { label: 'bad alert_whatsapp long', body: { patch: { alert_whatsapp: 'x'.repeat(41) } } },
    { label: 'bad low_balance_amount negative', body: { patch: { low_balance_amount: -1 } } },
    { label: 'bad low_balance_amount high', body: { patch: { low_balance_amount: 10000000 } } },
    { label: 'bad negative_grace negative', body: { patch: { negative_grace: -0.1 } } },
    { label: 'bad negative_grace high', body: { patch: { negative_grace: 10000000 } } },
    { label: 'languages item too long', body: { patch: { languages: ['x'.repeat(41)] } } },
    {
      label: 'languages too many',
      body: { patch: { languages: Array.from({ length: 21 }, (_, i) => 'lang' + i) } },
    },
    { label: 'languages non-string item', body: { patch: { languages: [1] } } },
    { label: 'languages not array', body: { patch: { languages: 'Telugu' } } },
    { label: 'callback auto incomplete empty', body: { patch: { callback_auto_enabled: true } } },
    {
      label: 'callback auto missing max days',
      body: {
        patch: {
          callback_auto_enabled: true,
          callback_start: '09:00',
          callback_end: '18:00',
          callback_days: [1, 2, 3],
          callback_max_attempts: 3,
          callback_gap_minutes: 30,
        },
      },
    },
    {
      label: 'callback auto empty days',
      body: {
        patch: {
          callback_auto_enabled: true,
          callback_start: '09:00',
          callback_end: '18:00',
          callback_days: [],
          callback_max_attempts: 3,
          callback_gap_minutes: 30,
          callback_max_days_ahead: 7,
        },
      },
    },
  ];

  for (const c of invalidBodies) {
    const auth = makeAuth();
    const { store, calls } = makeSettingsStore();
    const response = await createSettingsUpdateHandler({ auth, store })(
      makeRequest({ body: c.body }),
    );
    const { text, body } = await readJson(response);
    assert.equal(response.status, 400, c.label);
    assert.equal(response.headers.get('access-control-allow-origin'), '*', c.label);
    assert.deepEqual(body, { ok: false, error: 'invalid_request' }, c.label);
    assert.equal(calls.length, 0, c.label);
    assert.equal(auth.calls.length, 2, c.label);
    assert.ok(!text.includes('disallowed-marker'), `${c.label} must not echo values`);
    assert.ok(!text.includes('not-an-email'), `${c.label} must not echo email values`);
    assert.ok(!text.includes('unknown_key'), `${c.label} must not echo keys`);
  }
});

test('9. settings-update forwards validated normalised patches and accepts contract boundaries', async () => {
  const validPatches = [
    {
      label: 'languages normalized',
      input: { languages: [' Telugu ', 'Hindi', 'Telugu', ''] },
      expected: { languages: ['Telugu', 'Hindi'] },
    },
    { label: 'null time allowed', input: { callback_start: null }, expected: { callback_start: null } },
    { label: 'null slas allowed', input: { sla_hours: null }, expected: { sla_hours: null } },
    {
      label: 'nullable notifications cleared',
      input: {
        alert_email: null,
        alert_whatsapp: null,
        low_balance_amount: null,
        negative_grace: null,
        merge_tickets_hours: null,
      },
      expected: {
        alert_email: null,
        alert_whatsapp: null,
        low_balance_amount: null,
        negative_grace: null,
        merge_tickets_hours: null,
      },
    },
    {
      label: 'scoring valid subset',
      input: { scoring: { weights: { house_construction: 20 }, bands: { hot_min: 70 } } },
      expected: { scoring: { weights: { house_construction: 20 }, bands: { hot_min: 70 } } },
    },
    {
      label: 'callback auto complete',
      input: {
        callback_auto_enabled: true,
        callback_start: '09:00',
        callback_end: '18:00',
        callback_days: [1, 2, 3],
        callback_max_attempts: 3,
        callback_gap_minutes: 30,
        callback_max_days_ahead: 7,
      },
      expected: {
        callback_auto_enabled: true,
        callback_start: '09:00',
        callback_end: '18:00',
        callback_days: [1, 2, 3],
        callback_max_attempts: 3,
        callback_gap_minutes: 30,
        callback_max_days_ahead: 7,
      },
    },
    {
      label: 'safe lower and upper bounds',
      input: {
        callback_max_attempts: 10,
        callback_gap_minutes: 1440,
        callback_max_days_ahead: 60,
        audio_archive_cap_mb: 1024,
        audio_mode: 'flagged_only',
        low_balance_amount: 0,
        negative_grace: 0,
        callback_days: [0, 6],
      },
      expected: {
        callback_max_attempts: 10,
        callback_gap_minutes: 1440,
        callback_max_days_ahead: 60,
        audio_archive_cap_mb: 1024,
        audio_mode: 'flagged_only',
        low_balance_amount: 0,
        negative_grace: 0,
        callback_days: [0, 6],
      },
    },
    {
      label: 'sla hours valid subset',
      input: { sla_hours: { urgent: 720, high: null } },
      expected: { sla_hours: { urgent: 720, high: null } },
    },
  ];

  for (const c of validPatches) {
    const auth = makeAuth();
    const { store, calls } = makeSettingsStore();
    const response = await createSettingsUpdateHandler({ auth, store })(
      makeRequest({ body: { patch: c.input } }),
    );
    const { body } = await readJson(response);
    assert.equal(response.status, 200, c.label);
    assert.deepEqual(body, { ok: true, changed: true, marker: 'settings-rpc' }, c.label);
    assert.deepEqual(calls, [{ method: 'updateSettings', args: [ACTOR_ID, c.expected] }], c.label);
  }
});

test('10. settings-update binds actor to verified profile id and rejects client-supplied actor fields', async () => {
  const auth = makeAuth({ profile: { id: ACTOR_ID_2, role: 'manager', active: true } });
  const { store, calls } = makeSettingsStore();
  const response = await createSettingsUpdateHandler({ auth, store })(
    makeRequest({ body: { patch: { mask_pii: true }, actor_id: ACTOR_ID } }),
  );
  assert.equal(response.status, 400);
  assert.equal(calls.length, 0);

  const auth2 = makeAuth({ profile: { id: ACTOR_ID_2, role: 'manager', active: true } });
  const { store: store2, calls: calls2 } = makeSettingsStore();
  const response2 = await createSettingsUpdateHandler({ auth: auth2, store: store2 })(
    makeRequest({ body: { patch: { mask_pii: true } } }),
  );
  assert.equal(response2.status, 200);
  assert.deepEqual(calls2, [{ method: 'updateSettings', args: [ACTOR_ID_2, { mask_pii: true }] }]);
});

test('11. agent-modes validation requires both exact enums and rejects unknown keys', async () => {
  const invalidBodies = [
    { label: 'empty body', body: {} },
    { label: 'missing ticket mode', body: { start_hook_mode: 'off' } },
    { label: 'missing start mode', body: { ticket_tool_mode: 'on' } },
    { label: 'wrong start mode', body: { start_hook_mode: 'on', ticket_tool_mode: 'on' } },
    { label: 'uppercase start mode', body: { start_hook_mode: 'OFF', ticket_tool_mode: 'on' } },
    { label: 'wrong ticket mode off', body: { start_hook_mode: 'off', ticket_tool_mode: 'off' } },
    { label: 'wrong ticket mode full', body: { start_hook_mode: 'off', ticket_tool_mode: 'full' } },
    { label: 'whitespace mode', body: { start_hook_mode: ' off ', ticket_tool_mode: 'on' } },
    { label: 'non-string start', body: { start_hook_mode: true, ticket_tool_mode: 'on' } },
    { label: 'null ticket', body: { start_hook_mode: 'off', ticket_tool_mode: null } },
    { label: 'extra marker key', body: { start_hook_mode: 'off', ticket_tool_mode: 'on', extra: 'disallowed-marker' } },
    { label: 'extra role key', body: { start_hook_mode: 'off', ticket_tool_mode: 'on', role: 'admin' } },
    { label: 'client actor_id key', body: { start_hook_mode: 'off', ticket_tool_mode: 'on', actor_id: ACTOR_ID } },
    { label: 'patch key', body: { patch: {} } },
    { label: 'proto key', body: JSON.parse('{"start_hook_mode":"off","ticket_tool_mode":"on","__proto__":{"x":1}}') },
  ];
  for (const c of invalidBodies) {
    const auth = makeAuth();
    const { store, calls } = makeSettingsStore();
    const response = await createAgentModesHandler({ auth, store })(
      makeRequest({ body: c.body }),
    );
    const { text, body } = await readJson(response);
    assert.equal(response.status, 400, c.label);
    assert.equal(response.headers.get('access-control-allow-origin'), '*', c.label);
    assert.deepEqual(body, { ok: false, error: 'invalid_request' }, c.label);
    assert.equal(calls.length, 0, c.label);
    assert.ok(!text.includes('disallowed-marker'), `${c.label} must not echo values`);
  }

  for (const start of ['off', 'lite', 'full']) {
    for (const ticket of ['on', 'lite']) {
      const auth = makeAuth();
      const { store, calls } = makeSettingsStore();
      const response = await createAgentModesHandler({ auth, store })(
        makeRequest({ body: { start_hook_mode: start, ticket_tool_mode: ticket } }),
      );
      const { body } = await readJson(response);
      assert.equal(response.status, 200, `${start}/${ticket}`);
      assert.deepEqual(body, { ok: true, changed: true, marker: 'settings-rpc' });
      assert.deepEqual(calls, [
        { method: 'updateAgentModes', args: [ACTOR_ID, start, ticket] },
      ]);
    }
  }

  // A no-op RPC result passes through unchanged with one store call.
  const auth = makeAuth();
  const { store, calls } = makeSettingsStore({
    updateAgentModes: async () => ({
      ok: true,
      data: { ok: true, changed: false, start_hook_mode: 'off', ticket_tool_mode: 'on' },
    }),
  });
  const response = await createAgentModesHandler({ auth, store })(
    makeRequest({ body: { start_hook_mode: 'off', ticket_tool_mode: 'on' } }),
  );
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    ok: true,
    changed: false,
    start_hook_mode: 'off',
    ticket_tool_mode: 'on',
  });
  assert.equal(calls.length, 1);
});

test('12. store errors and malformed responses map safely for both handlers without leaks', async () => {
  const errorCases = [
    { result: { ok: false, error: 'forbidden_actor' }, status: 403, body: { ok: false, error: 'forbidden' } },
    { result: { ok: false, error: 'invalid_payload' }, status: 400, body: { ok: false, error: 'invalid_payload' } },
    { result: { ok: false, error: 'user_not_found' }, status: 404, body: { ok: false, error: 'user_not_found' } },
    {
      result: { ok: false, error: 'self_change_forbidden' },
      status: 409,
      body: { ok: false, error: 'self_change_forbidden' },
    },
    { result: { ok: false, error: 'unknown_store_code' }, status: 500, body: { ok: false, error: 'internal_error' } },
    {
      result: { ok: false, error: `raw leak marker ${TOKEN} ${SYNTHETIC_EMAIL}` },
      status: 500,
      body: { ok: false, error: 'internal_error' },
    },
    { result: null, status: 500, body: { ok: false, error: 'invalid_response' } },
    { result: 'ok', status: 500, body: { ok: false, error: 'invalid_response' } },
    { result: [], status: 500, body: { ok: false, error: 'invalid_response' } },
    { result: { ok: true }, status: 500, body: { ok: false, error: 'invalid_response' } },
    { result: { ok: true, data: null }, status: 500, body: { ok: false, error: 'invalid_response' } },
    { result: { ok: true, data: 'x' }, status: 500, body: { ok: false, error: 'invalid_response' } },
    {
      result: { ok: true, data: { ok: false, error: 'secret_value_marker' } },
      status: 500,
      body: { ok: false, error: 'invalid_response' },
    },
    { result: { ok: 'yes', data: { ok: true } }, status: 500, body: { ok: false, error: 'internal_error' } },
    { result: {}, status: 500, body: { ok: false, error: 'internal_error' } },
  ];

  for (const entry of SETTINGS_HANDLERS) {
    for (const c of errorCases) {
      const auth = makeAuth();
      const { store, calls } = makeSettingsStore({ [entry.method]: () => c.result });
      const response = await entry.create({ auth, store })(
        makeRequest({ body: entry.validBody() }),
      );
      const { text, body } = await readJson(response);
      assert.equal(response.status, c.status, `${entry.name} ${JSON.stringify(c.result)}`);
      assert.equal(response.headers.get('access-control-allow-origin'), '*', `${entry.name} ${c.status}`);
      assert.deepEqual(body, c.body, `${entry.name} ${JSON.stringify(c.result)}`);
      assert.equal(calls.length, 1, entry.name);
      assert.ok(!text.includes(TOKEN), `${entry.name} token leak`);
      assert.ok(!text.includes(SYNTHETIC_EMAIL), `${entry.name} email leak`);
      assert.ok(!text.includes('raw leak marker'), `${entry.name} raw error leak`);
      assert.ok(!text.includes('secret_value_marker'), `${entry.name} value leak`);
    }

    const auth = makeAuth();
    const { store, calls } = makeSettingsStore({
      [entry.method]: () => {
        throw new Error(`boom ${TOKEN} ${SYNTHETIC_EMAIL}`);
      },
    });
    const response = await entry.create({ auth, store })(
      makeRequest({ body: entry.validBody() }),
    );
    const { text, body } = await readJson(response);
    assert.equal(response.status, 500, `${entry.name} throw`);
    assert.deepEqual(body, { ok: false, error: 'internal_error' }, `${entry.name} throw`);
    assert.equal(calls.length, 1, `${entry.name} throw`);
    assert.ok(!text.includes(TOKEN), `${entry.name} throw token leak`);
    assert.ok(!text.includes(SYNTHETIC_EMAIL), `${entry.name} throw email leak`);
    assert.ok(!text.includes('boom'), `${entry.name} throw error leak`);
  }
});

// __PHASE6_SETTINGS_TEST_CONTINUE__

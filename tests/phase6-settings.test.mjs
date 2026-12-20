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
import { createUsersAdminHandler } from '../supabase/functions/_shared/users-handlers.ts';
import { createSupabaseUsersStore } from '../supabase/functions/_shared/users-store-supabase.ts';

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

// ---------------------------------------------------------------------------
// Task 2: users-admin handler and server-side Supabase Auth adapter
// ---------------------------------------------------------------------------

const SAMPLE_USERS = [
  {
    id: TARGET_USER_ID,
    email: 'phase6-alpha@example.test',
    full_name: 'Synthetic Alpha',
    role: 'manager',
    active: true,
    created_at: '2026-12-20T10:00:00.000Z',
  },
  {
    id: OTHER_USER_ID,
    email: 'phase6-beta@example.test',
    full_name: null,
    role: 'viewer',
    active: false,
    created_at: '2026-12-20T11:00:00.000Z',
  },
];

function defaultSavedData(userId) {
  return {
    ok: true,
    changed: true,
    profile: {
      id: userId,
      full_name: 'Synthetic Saved',
      role: 'agent',
      active: true,
      created_at: '2026-12-20T12:00:00.000Z',
    },
  };
}

function makeUsersAdminStore(handlers = {}) {
  const calls = [];
  const store = {
    async saveUserProfile(...args) {
      calls.push({ method: 'saveUserProfile', args });
      const override = handlers.saveUserProfile;
      if (typeof override === 'function') return override(...args);
      if (override !== undefined) return override;
      return { ok: true, data: defaultSavedData(args[1]) };
    },
  };
  return { store, calls };
}

function makeUsersAuthStore(handlers = {}) {
  const calls = [];
  const usersStore = {
    async listUsers(...args) {
      calls.push({ method: 'listUsers', args });
      const override = handlers.listUsers;
      if (typeof override === 'function') return override(...args);
      if (override !== undefined) return override;
      return { ok: true, users: SAMPLE_USERS.map((row) => ({ ...row })) };
    },
    async createAuthUser(...args) {
      calls.push({ method: 'createAuthUser', args });
      const override = handlers.createAuthUser;
      if (typeof override === 'function') return override(...args);
      if (override !== undefined) return override;
      const input = args[0] || {};
      const email = typeof input.email === 'string' ? input.email : SYNTHETIC_NEW_EMAIL;
      return { ok: true, user: { id: CREATED_USER_ID, email } };
    },
    async deleteAuthUser(...args) {
      calls.push({ method: 'deleteAuthUser', args });
      const override = handlers.deleteAuthUser;
      if (typeof override === 'function') return override(...args);
      if (override !== undefined) return override;
      return { ok: true };
    },
  };
  return { usersStore, calls };
}

function createUsersTestHandler(options = {}) {
  const auth = options.auth || makeAuth(options.authOptions);
  const { store, calls: storeCalls } = makeUsersAdminStore(options.storeHandlers || {});
  const { usersStore, calls: usersCalls } = makeUsersAuthStore(options.usersHandlers || {});
  const handler = createUsersAdminHandler({ auth, store, usersStore });
  return { handler, auth, storeCalls, usersCalls };
}

function validCreateBody(overrides = {}) {
  return {
    action: 'create',
    email: SYNTHETIC_NEW_EMAIL,
    full_name: 'Synthetic Created User',
    role: 'agent',
    password: SYNTHETIC_PASSWORD,
    ...overrides,
  };
}

function validUpdateBody(overrides = {}) {
  return {
    action: 'update',
    user_id: TARGET_USER_ID,
    patch: { full_name: 'Synthetic Updated', role: 'manager', active: true },
    ...overrides,
  };
}

function omitKey(obj, key) {
  const copy = { ...obj };
  delete copy[key];
  return copy;
}

test('13. users-handlers.ts and users-store-supabase.ts stay pure, read-only and import contract helpers', () => {
  const handlerRel = 'supabase/functions/_shared/users-handlers.ts';
  const storeRel = 'supabase/functions/_shared/users-store-supabase.ts';
  assert.ok(existsSync(path.join(root, handlerRel)), 'users-handlers.ts must exist');
  assert.ok(existsSync(path.join(root, storeRel)), 'users-store-supabase.ts must exist');
  const handlerSource = read(handlerRel);
  const storeSource = read(storeRel);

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
    'actor_id',
    'auth.admin',
    'profile.role',
    'dashboard-auth-supabase',
    'admin-store-supabase',
    'users-store-supabase',
    'new Response(',
    'JSON.stringify',
  ]) {
    assert.ok(!handlerSource.includes(forbidden), `users-handlers must not contain ${forbidden}`);
  }
  assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(handlerSource), 'users-handlers no sk_ literal');
  assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(handlerSource), 'users-handlers no whsec_ literal');
  assert.ok(
    !/Bearer\s+[A-Za-z0-9._-]{10,}/.test(handlerSource),
    'users-handlers no bearer literal',
  );

  assert.ok(handlerSource.includes("from './dashboard-auth.ts'"), 'imports dashboard-auth helpers');
  assert.ok(handlerSource.includes("from './editor-rules.ts'"), 'imports editor-rules helpers');
  for (const helper of [
    'DashboardAuthAdapter',
    'authenticateDashboardRequest',
    'jsonResponse',
    'methodNotAllowed',
    'preflightResponse',
    'readJsonBody',
    'USER_ROLES',
    'isPlainObject',
    'isValidEmail',
    'isUuid',
    'mapAdminStoreFailure',
    'validateUserProfilePatch',
  ]) {
    assert.ok(handlerSource.includes(helper), `users-handlers imports/uses ${helper}`);
  }
  assert.ok(handlerSource.includes('export interface UsersStore'), 'exports UsersStore');
  assert.ok(handlerSource.includes('export interface UsersAuthStore'), 'exports UsersAuthStore');
  assert.ok(
    handlerSource.includes('export function createUsersAdminHandler('),
    'exports createUsersAdminHandler',
  );
  assert.equal(
    (handlerSource.match(/\['admin'\]/g) ?? []).length,
    1,
    'users-admin restricts roles to admin only',
  );
  assert.ok(!handlerSource.includes("['admin', 'manager']"), 'users-admin never allows manager');
  assert.ok(handlerSource.includes("preflightResponse(['POST'])"), 'uses OPTIONS preflight');
  assert.ok(
    handlerSource.includes("request.method === 'OPTIONS'") &&
      handlerSource.indexOf("request.method === 'OPTIONS'") <
        handlerSource.indexOf("request.method !== 'POST'"),
    'OPTIONS check precedes non-POST 405 check',
  );
  assert.equal(
    (handlerSource.match(/verifiedActorId\(authResult\.profile\)/g) ?? []).length,
    1,
    'actor is derived from the verified profile once before dispatch',
  );
  assert.ok(handlerSource.includes('profile.id'), 'actor is derived from verified profile id');
  assert.ok(handlerSource.includes('deleteAuthUser'), 'cleanup calls deleteAuthUser');
  assert.ok(handlerSource.includes('createAuthUser'), 'create path calls createAuthUser');
  assert.ok(handlerSource.includes('saveUserProfile'), 'profile path calls saveUserProfile');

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
    '.rpc(',
    '.insert(',
    '.update(',
    '.upsert(',
    '.delete(',
    'JSON.stringify',
    'dashboard-auth',
    'admin-store',
    'require(',
    'import(',
    '${',
    'auth.getUser',
  ]) {
    assert.ok(!storeSource.includes(forbidden), `users-store must not contain ${forbidden}`);
  }
  assert.ok(!/^\s*import\s/m.test(storeSource), 'users-store has no imports');
  assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(storeSource), 'users-store no sk_ literal');
  assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(storeSource), 'users-store no whsec_ literal');
  assert.ok(
    !/Bearer\s+[A-Za-z0-9._-]{10,}/.test(storeSource),
    'users-store no bearer literal',
  );
  assert.ok(
    storeSource.includes('export function createSupabaseUsersStore('),
    'exports createSupabaseUsersStore',
  );
  assert.ok(storeSource.includes('client.auth.admin.listUsers('), 'uses auth admin listUsers');
  assert.ok(storeSource.includes('client.auth.admin.createUser('), 'uses auth admin createUser');
  assert.ok(storeSource.includes('client.auth.admin.deleteUser('), 'uses auth admin deleteUser');
  assert.ok(storeSource.includes("client.from('profiles').select("), 'reads profiles select');
  assert.ok(
    storeSource.includes("'id,full_name,role,active,created_at'"),
    'selects only allowlisted profile columns',
  );
  assert.ok(storeSource.includes('email_confirm: true'), 'confirms created auth email');
});

test('14. users-admin OPTIONS returns 204 CORS headers before auth/store; non-POST returns 405', async () => {
  const { handler, auth, storeCalls, usersCalls } = createUsersTestHandler();
  const preflight = await handler(makeRequest({ method: 'OPTIONS', headers: {} }));
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), '*');
  assert.equal(preflight.headers.get('access-control-allow-methods'), 'POST, OPTIONS');
  assert.equal(
    preflight.headers.get('access-control-allow-headers'),
    'authorization, apikey, content-type',
  );
  assert.equal(await preflight.text(), '');
  assert.equal(auth.calls.length, 0);
  assert.equal(storeCalls.length, 0);
  assert.equal(usersCalls.length, 0);

  for (const method of ['GET', 'PUT', 'DELETE']) {
    const t = createUsersTestHandler();
    const response = await t.handler(makeRequest({ method }));
    const { body } = await readJson(response);
    assert.equal(response.status, 405, method);
    assert.equal(response.headers.get('allow'), 'POST', method);
    assert.equal(response.headers.get('access-control-allow-origin'), '*', method);
    assert.deepEqual(body, { ok: false, error: 'method_not_allowed' }, method);
    assert.equal(t.auth.calls.length, 0, method);
    assert.equal(t.storeCalls.length, 0, method);
    assert.equal(t.usersCalls.length, 0, method);
  }

  const unauthorized = await handler(makeRequest({ method: 'POST', headers: {} }));
  assert.equal(unauthorized.status, 401);
  assert.equal(unauthorized.headers.get('access-control-allow-origin'), '*');
  assert.equal(unauthorized.headers.get('content-type'), 'application/json');
});

test('15. users-admin role matrix: only admin allowed; manager/agent/viewer denied before store', async () => {
  const bodyByAction = {
    list: () => ({ action: 'list' }),
    create: () => validCreateBody(),
    update: () => validUpdateBody(),
  };
  const expectedCalls = {
    list: { users: 1, store: 0 },
    create: { users: 1, store: 1 },
    update: { users: 0, store: 1 },
  };

  for (const role of ['admin', 'manager', 'agent', 'viewer']) {
    for (const [action, bodyFn] of Object.entries(bodyByAction)) {
      const t = createUsersTestHandler({
        authOptions: { profile: { id: ACTOR_ID, role, active: true } },
      });
      const response = await t.handler(makeRequest({ body: bodyFn() }));
      const { body } = await readJson(response);
      if (role === 'admin') {
        assert.equal(response.status, 200, `${role} ${action}`);
        assert.equal(t.auth.calls.length, 2, `${role} ${action}`);
        assert.equal(t.usersCalls.length, expectedCalls[action].users, `${role} ${action}`);
        assert.equal(t.storeCalls.length, expectedCalls[action].store, `${role} ${action}`);
      } else {
        assert.equal(response.status, 403, `${role} ${action}`);
        assert.equal(response.headers.get('access-control-allow-origin'), '*', `${role} ${action}`);
        assert.deepEqual(body, { ok: false, error: 'forbidden' }, `${role} ${action}`);
        assert.equal(t.auth.calls.length, 2, `${role} ${action}`);
        assert.equal(t.usersCalls.length, 0, `${role} ${action}`);
        assert.equal(t.storeCalls.length, 0, `${role} ${action}`);
      }
    }
  }

  // Denied roles are rejected before body parsing even when the body is malformed.
  for (const role of ['manager', 'agent', 'viewer']) {
    const t = createUsersTestHandler({
      authOptions: { profile: { id: ACTOR_ID, role, active: true } },
    });
    const response = await t.handler(makeRequest({ body: '{not-json' }));
    assert.equal(response.status, 403, role);
    assert.deepEqual(await response.json(), { ok: false, error: 'forbidden' }, role);
    assert.equal(t.usersCalls.length, 0, role);
    assert.equal(t.storeCalls.length, 0, role);
  }

  for (const profile of [
    { id: ACTOR_ID, role: 'admin', active: false },
    { id: ACTOR_ID, role: 'superuser', active: true },
  ]) {
    const t = createUsersTestHandler({ authOptions: { profile } });
    const response = await t.handler(makeRequest({ body: { action: 'list' } }));
    assert.equal(response.status, 403, `${profile.role} active=${profile.active}`);
    assert.equal(t.usersCalls.length, 0);
    assert.equal(t.storeCalls.length, 0);
  }
});

test('16. users-admin auth failures return 401/403 before body validation with no leaks', async () => {
  const cases = [
    {
      label: 'missing authorization header',
      headers: { 'content-type': 'application/json' },
      status: 401,
      error: 'unauthorized',
      authCalls: 0,
    },
    {
      label: 'non-bearer authorization header',
      headers: { authorization: 'Basic abc', 'content-type': 'application/json' },
      status: 401,
      error: 'unauthorized',
      authCalls: 0,
    },
    { label: 'verify null', authOptions: { verifyNull: true }, status: 401, error: 'unauthorized', authCalls: 1 },
    { label: 'verify throws', authOptions: { verifyThrows: true }, status: 401, error: 'unauthorized', authCalls: 1 },
    {
      label: 'verify blank id',
      authOptions: { verifyResult: { id: '   ' } },
      status: 401,
      error: 'unauthorized',
      authCalls: 1,
    },
    {
      label: 'verify non-string id',
      authOptions: { verifyResult: { id: 123 } },
      status: 401,
      error: 'unauthorized',
      authCalls: 1,
    },
    { label: 'profile null', authOptions: { profile: null }, status: 403, error: 'forbidden', authCalls: 2 },
    { label: 'profile throws', authOptions: { profileThrows: true }, status: 403, error: 'forbidden', authCalls: 2 },
    {
      label: 'inactive admin',
      authOptions: { profile: { id: ACTOR_ID, role: 'admin', active: false } },
      status: 403,
      error: 'forbidden',
      authCalls: 2,
    },
    {
      label: 'unknown role',
      authOptions: { profile: { id: ACTOR_ID, role: 'superuser', active: true } },
      status: 403,
      error: 'forbidden',
      authCalls: 2,
    },
    {
      label: 'manager with malformed body',
      authOptions: { profile: { id: ACTOR_ID, role: 'manager', active: true } },
      status: 403,
      error: 'forbidden',
      authCalls: 2,
    },
  ];

  for (const c of cases) {
    const t = createUsersTestHandler({ authOptions: c.authOptions });
    const response = await t.handler(
      makeRequest({ body: '{not-json', headers: c.headers }),
    );
    const { text, body } = await readJson(response);
    assert.equal(response.status, c.status, c.label);
    assert.equal(response.headers.get('access-control-allow-origin'), '*', c.label);
    assert.deepEqual(body, { ok: false, error: c.error }, c.label);
    assert.equal(t.auth.calls.length, c.authCalls, c.label);
    assert.equal(t.storeCalls.length, 0, c.label);
    assert.equal(t.usersCalls.length, 0, c.label);
    assert.ok(!text.includes(TOKEN), `${c.label} token leak`);
    assert.ok(!text.includes(SYNTHETIC_EMAIL), `${c.label} email leak`);
    assert.ok(!text.includes('not-json'), `${c.label} body leak`);
    assert.ok(!text.includes('verify boom'), `${c.label} error leak`);
    assert.ok(!text.includes('profile boom'), `${c.label} error leak`);
  }
});

test('17. users-admin malformed, non-object and oversize bodies map to 400/413 with zero store calls', async () => {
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
  for (const c of cases) {
    const t = createUsersTestHandler();
    const response = await t.handler(makeRequest({ body: c.body }));
    const { text, body } = await readJson(response);
    assert.equal(response.status, c.status, c.label);
    assert.equal(response.headers.get('access-control-allow-origin'), '*', c.label);
    assert.deepEqual(body, { ok: false, error: c.error }, c.label);
    assert.equal(t.auth.calls.length, 2, c.label);
    assert.equal(t.storeCalls.length, 0, c.label);
    assert.equal(t.usersCalls.length, 0, c.label);
    assert.ok(!text.includes('{not-json'), `${c.label} raw body leak`);
    assert.ok(!text.includes('xxxxxxxx'), `${c.label} raw body leak`);
  }
});

test('18. users-admin rejects unknown actions, missing action and unknown top-level keys', async () => {
  const invalidBodies = [
    {},
    { action: 1 },
    { action: null },
    { action: 'delete' },
    { action: 'LIST' },
    { action: 'list', extra: 'disallowed-marker' },
    { action: 'list', user_id: TARGET_USER_ID },
    { action: 'list', actor_id: ACTOR_ID },
    { email: SYNTHETIC_NEW_EMAIL, full_name: 'Synthetic', role: 'agent', password: SYNTHETIC_PASSWORD },
    { ...validCreateBody(), extra: 'disallowed-marker' },
    { ...validCreateBody(), actor_id: ACTOR_ID },
    { ...validCreateBody(), user_id: TARGET_USER_ID },
    { ...validCreateBody(), id: CREATED_USER_ID },
    { ...validUpdateBody(), extra: 'disallowed-marker' },
    { ...validUpdateBody(), actor_id: ACTOR_ID },
    JSON.parse('{"action":"list","__proto__":{"x":1}}'),
    JSON.parse(
      '{"action":"create","email":"phase6-new-user@example.test","full_name":"Synthetic","role":"agent","password":"synthetic-pass-phase6-1234","__proto__":{"x":1}}',
    ),
  ];
  for (let index = 0; index < invalidBodies.length; index += 1) {
    const t = createUsersTestHandler();
    const response = await t.handler(makeRequest({ body: invalidBodies[index] }));
    const { text, body } = await readJson(response);
    assert.equal(response.status, 400, `invalid body ${index}`);
    assert.equal(response.headers.get('access-control-allow-origin'), '*', `invalid body ${index}`);
    assert.deepEqual(body, { ok: false, error: 'invalid_request' }, `invalid body ${index}`);
    assert.equal(t.auth.calls.length, 2, `invalid body ${index}`);
    assert.equal(t.storeCalls.length, 0, `invalid body ${index}`);
    assert.equal(t.usersCalls.length, 0, `invalid body ${index}`);
    assert.ok(!text.includes('disallowed-marker'), `invalid body ${index} value leak`);
    assert.ok(!text.includes(SYNTHETIC_PASSWORD), `invalid body ${index} password leak`);
    assert.ok(!text.includes(SYNTHETIC_NEW_EMAIL), `invalid body ${index} email leak`);
  }
});

test('19. users-admin list action returns sanitised users with one listUsers call and no password/hash leak', async () => {
  const t = createUsersTestHandler();
  const response = await t.handler(makeRequest({ body: { action: 'list' } }));
  const { text, body } = await readJson(response);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('access-control-allow-origin'), '*');
  assert.deepEqual(body, { ok: true, users: SAMPLE_USERS });
  assert.deepEqual(t.usersCalls, [{ method: 'listUsers', args: [] }]);
  assert.deepEqual(t.storeCalls, []);
  assert.equal(t.auth.calls.length, 2);
  assert.ok(!text.includes('password'));

  const dirtyUsers = [
    {
      ...SAMPLE_USERS[0],
      password: SYNTHETIC_PASSWORD,
      hashed_password: 'hash-marker',
      phone: '+919000000009',
      metadata: { secret: 'meta-marker' },
    },
  ];
  const t2 = createUsersTestHandler({
    usersHandlers: { listUsers: () => ({ ok: true, users: dirtyUsers }) },
  });
  const response2 = await t2.handler(makeRequest({ body: { action: 'list' } }));
  const { text: text2, body: body2 } = await readJson(response2);
  assert.equal(response2.status, 200);
  assert.deepEqual(body2, { ok: true, users: SAMPLE_USERS.slice(0, 1) });
  assert.deepEqual(Object.keys(body2.users[0]).sort(), [
    'active',
    'created_at',
    'email',
    'full_name',
    'id',
    'role',
  ]);
  for (const secret of [
    SYNTHETIC_PASSWORD,
    'hash-marker',
    'meta-marker',
    '+919000000009',
  ]) {
    assert.ok(!text2.includes(secret), `list response must not leak ${secret}`);
  }

  // Missing/odd fields are normalised safely inside the allowlist.
  const t3 = createUsersTestHandler({
    usersHandlers: {
      listUsers: () => ({
        ok: true,
        users: [
          {
            id: OTHER_USER_ID,
            email: 123,
            full_name: 5,
            role: null,
            active: 'yes',
            created_at: 99,
            password: SYNTHETIC_PASSWORD,
          },
        ],
      }),
    },
  });
  const response3 = await t3.handler(makeRequest({ body: { action: 'list' } }));
  const { text: text3, body: body3 } = await readJson(response3);
  assert.equal(response3.status, 200);
  assert.deepEqual(body3, {
    ok: true,
    users: [
      {
        id: OTHER_USER_ID,
        email: '',
        full_name: null,
        role: '',
        active: false,
        created_at: null,
      },
    ],
  });
  assert.ok(!text3.includes(SYNTHETIC_PASSWORD));
});

test('20. users-admin list action maps failures and malformed store results safely', async () => {
  const cases = [
    {
      result: { ok: false, error: 'auth_error' },
      status: 502,
      body: { ok: false, error: 'auth_error' },
    },
    {
      result: { ok: false, error: 'store_error' },
      status: 500,
      body: { ok: false, error: 'internal_error' },
    },
    {
      result: { ok: false, error: 'forbidden_actor' },
      status: 403,
      body: { ok: false, error: 'forbidden' },
    },
    {
      result: { ok: false, error: `raw leak marker ${TOKEN} ${SYNTHETIC_EMAIL}` },
      status: 500,
      body: { ok: false, error: 'internal_error' },
    },
    { result: null, status: 500, body: { ok: false, error: 'invalid_response' } },
    { result: 'ok', status: 500, body: { ok: false, error: 'invalid_response' } },
    { result: [], status: 500, body: { ok: false, error: 'invalid_response' } },
    { result: { ok: true }, status: 500, body: { ok: false, error: 'invalid_response' } },
    { result: { ok: true, users: null }, status: 500, body: { ok: false, error: 'invalid_response' } },
    { result: { ok: true, users: 'x' }, status: 500, body: { ok: false, error: 'invalid_response' } },
    {
      result: { ok: true, users: [null] },
      status: 500,
      body: { ok: false, error: 'invalid_response' },
    },
    {
      result: { ok: true, users: [{ email: 'phase6-alpha@example.test' }] },
      status: 500,
      body: { ok: false, error: 'invalid_response' },
    },
    {
      result: { ok: true, users: [{ ...SAMPLE_USERS[0], id: '   ' }] },
      status: 500,
      body: { ok: false, error: 'invalid_response' },
    },
    { result: { ok: 'yes', users: [] }, status: 500, body: { ok: false, error: 'internal_error' } },
    { result: {}, status: 500, body: { ok: false, error: 'internal_error' } },
  ];

  for (let index = 0; index < cases.length; index += 1) {
    const c = cases[index];
    const t = createUsersTestHandler({ usersHandlers: { listUsers: () => c.result } });
    const response = await t.handler(makeRequest({ body: { action: 'list' } }));
    const { text, body } = await readJson(response);
    assert.equal(response.status, c.status, `list failure ${index}`);
    assert.equal(response.headers.get('access-control-allow-origin'), '*', `list failure ${index}`);
    assert.deepEqual(body, c.body, `list failure ${index}`);
    assert.equal(t.usersCalls.length, 1, `list failure ${index}`);
    assert.equal(t.storeCalls.length, 0, `list failure ${index}`);
    assert.ok(!text.includes(TOKEN), `list failure ${index} token leak`);
    assert.ok(!text.includes(SYNTHETIC_EMAIL), `list failure ${index} email leak`);
    assert.ok(!text.includes('raw leak marker'), `list failure ${index} raw error leak`);
  }

  const t = createUsersTestHandler({
    usersHandlers: {
      listUsers: () => {
        throw new Error(`boom ${TOKEN} ${SYNTHETIC_NEW_EMAIL}`);
      },
    },
  });
  const response = await t.handler(makeRequest({ body: { action: 'list' } }));
  const { text, body } = await readJson(response);
  assert.equal(response.status, 500);
  assert.deepEqual(body, { ok: false, error: 'internal_error' });
  assert.equal(t.usersCalls.length, 1);
  assert.equal(t.storeCalls.length, 0);
  assert.ok(!text.includes(TOKEN));
  assert.ok(!text.includes(SYNTHETIC_NEW_EMAIL));
  assert.ok(!text.includes('boom'));
});

test('21. users-admin create validation rejects bad email/full_name/role/active/password and extra keys', async () => {
  const invalidBodies = [
    omitKey(validCreateBody(), 'email'),
    { ...validCreateBody(), email: '' },
    { ...validCreateBody(), email: 'not-an-email' },
    { ...validCreateBody(), email: 'a@b' },
    { ...validCreateBody(), email: 'a b@example.test' },
    { ...validCreateBody(), email: 'a'.repeat(310) + '@example.test' },
    { ...validCreateBody(), email: 123 },
    { ...validCreateBody(), email: null },
    omitKey(validCreateBody(), 'full_name'),
    { ...validCreateBody(), full_name: '' },
    { ...validCreateBody(), full_name: '   ' },
    { ...validCreateBody(), full_name: null },
    { ...validCreateBody(), full_name: 123 },
    { ...validCreateBody(), full_name: 'n'.repeat(201) },
    omitKey(validCreateBody(), 'role'),
    { ...validCreateBody(), role: 'owner' },
    { ...validCreateBody(), role: 'Admin' },
    { ...validCreateBody(), role: 1 },
    { ...validCreateBody(), role: null },
    { ...validCreateBody(), active: 'true' },
    { ...validCreateBody(), active: 1 },
    { ...validCreateBody(), active: null },
    omitKey(validCreateBody(), 'password'),
    { ...validCreateBody(), password: 12345678 },
    { ...validCreateBody(), password: null },
    { ...validCreateBody(), password: '' },
    { ...validCreateBody(), password: 'x'.repeat(7) },
    { ...validCreateBody(), password: 'x'.repeat(73) },
  ];
  for (let index = 0; index < invalidBodies.length; index += 1) {
    const t = createUsersTestHandler();
    const response = await t.handler(makeRequest({ body: invalidBodies[index] }));
    const { text, body } = await readJson(response);
    assert.equal(response.status, 400, `create invalid ${index}`);
    assert.equal(response.headers.get('access-control-allow-origin'), '*', `create invalid ${index}`);
    assert.deepEqual(body, { ok: false, error: 'invalid_request' }, `create invalid ${index}`);
    assert.equal(t.auth.calls.length, 2, `create invalid ${index}`);
    assert.equal(t.storeCalls.length, 0, `create invalid ${index}`);
    assert.equal(t.usersCalls.length, 0, `create invalid ${index}`);
    assert.ok(!text.includes(SYNTHETIC_PASSWORD), `create invalid ${index} password leak`);
    assert.ok(!text.includes(SYNTHETIC_NEW_EMAIL), `create invalid ${index} email leak`);
  }
});

test('22. users-admin create success runs auth create then profile save with verified actor and never returns password', async () => {
  const t = createUsersTestHandler();
  const body = validCreateBody({
    email: '  phase6-new-user@example.test  ',
    full_name: '  Synthetic Created User  ',
    role: 'manager',
  });
  const response = await t.handler(makeRequest({ body }));
  const { text, body: responseBody } = await readJson(response);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('access-control-allow-origin'), '*');
  assert.deepEqual(responseBody, {
    ok: true,
    user: {
      id: CREATED_USER_ID,
      email: 'phase6-new-user@example.test',
      full_name: 'Synthetic Created User',
      role: 'manager',
      active: true,
    },
  });
  assert.deepEqual(Object.keys(responseBody).sort(), ['ok', 'user']);
  assert.deepEqual(Object.keys(responseBody.user).sort(), [
    'active',
    'email',
    'full_name',
    'id',
    'role',
  ]);
  assert.ok(!text.includes(SYNTHETIC_PASSWORD), 'password must not be returned');
  assert.deepEqual(t.usersCalls, [
    {
      method: 'createAuthUser',
      args: [
        {
          email: 'phase6-new-user@example.test',
          password: SYNTHETIC_PASSWORD,
        },
      ],
    },
  ]);
  assert.deepEqual(t.storeCalls, [
    {
      method: 'saveUserProfile',
      args: [
        ACTOR_ID,
        CREATED_USER_ID,
        {
          full_name: 'Synthetic Created User',
          role: 'manager',
          active: true,
        },
      ],
    },
  ]);
  assert.deepEqual(
    Object.keys(t.storeCalls[0].args[2]).sort(),
    ['active', 'full_name', 'role'],
    'profile save patch excludes email/password/action',
  );
  const allCalls = [
    ...t.usersCalls.map((c) => c.method),
    ...t.storeCalls.map((c) => c.method),
  ];
  assert.deepEqual(allCalls, ['createAuthUser', 'saveUserProfile']);

  for (const role of ['admin', 'manager', 'agent', 'viewer']) {
    const r = createUsersTestHandler();
    const res = await r.handler(
      makeRequest({ body: validCreateBody({ role, active: false }) }),
    );
    const { body: resBody, text: resText } = await readJson(res);
    assert.equal(res.status, 200, role);
    assert.equal(resBody.user.role, role, role);
    assert.equal(resBody.user.active, false, role);
    assert.deepEqual(
      r.storeCalls[0].args,
      [ACTOR_ID, CREATED_USER_ID, { full_name: 'Synthetic Created User', role, active: false }],
      role,
    );
    assert.equal(r.usersCalls.length, 1, role);
    assert.ok(!resText.includes(SYNTHETIC_PASSWORD), `${role} password leak`);
  }

  for (const password of ['a'.repeat(8), 'p'.repeat(72)]) {
    const r = createUsersTestHandler();
    const res = await r.handler(
      makeRequest({ body: validCreateBody({ password }) }),
    );
    const { text: resText } = await readJson(res);
    assert.equal(res.status, 200, `password length ${password.length}`);
    assert.equal(r.usersCalls[0].args[0].password, password, `password length ${password.length}`);
    assert.ok(!resText.includes(password), 'password never in response');
  }

  const r = createUsersTestHandler({
    authOptions: { profile: { id: ACTOR_ID_2, role: 'admin', active: true } },
    usersHandlers: {
      createAuthUser: () => ({ ok: true, user: { id: CREATED_USER_ID } }),
    },
  });
  const res = await r.handler(makeRequest({ body: validCreateBody() }));
  const { body: resBody } = await readJson(res);
  assert.equal(res.status, 200);
  assert.equal(resBody.user.email, SYNTHETIC_NEW_EMAIL);
  assert.deepEqual(r.storeCalls[0].args.slice(0, 2), [ACTOR_ID_2, CREATED_USER_ID]);
});

test('23. users-admin create maps auth failures without leaking raw error text or credentials', async () => {
  const cases = [
    {
      result: { ok: false, error: 'email_exists' },
      status: 409,
      body: { ok: false, error: 'email_exists' },
    },
    {
      result: { ok: false, error: 'auth_error' },
      status: 502,
      body: { ok: false, error: 'auth_error' },
    },
    {
      result: { ok: false, error: 'unknown_auth_code' },
      status: 500,
      body: { ok: false, error: 'internal_error' },
    },
    {
      result: { ok: false, error: `raw leak marker ${TOKEN}` },
      status: 500,
      body: { ok: false, error: 'internal_error' },
    },
    { result: null, status: 500, body: { ok: false, error: 'invalid_response' } },
    { result: 'ok', status: 500, body: { ok: false, error: 'invalid_response' } },
    { result: [], status: 500, body: { ok: false, error: 'invalid_response' } },
    { result: { ok: true }, status: 500, body: { ok: false, error: 'invalid_response' } },
    { result: { ok: true, user: null }, status: 500, body: { ok: false, error: 'invalid_response' } },
    { result: { ok: true, user: 'x' }, status: 500, body: { ok: false, error: 'invalid_response' } },
    {
      result: { ok: true, user: { id: '' } },
      status: 500,
      body: { ok: false, error: 'invalid_response' },
    },
    {
      result: { ok: true, user: { id: '   ' } },
      status: 500,
      body: { ok: false, error: 'invalid_response' },
    },
    {
      result: { ok: true, user: { id: 123 } },
      status: 500,
      body: { ok: false, error: 'invalid_response' },
    },
    {
      result: { ok: 'yes', user: { id: CREATED_USER_ID } },
      status: 500,
      body: { ok: false, error: 'internal_error' },
    },
    { result: {}, status: 500, body: { ok: false, error: 'internal_error' } },
  ];

  for (let index = 0; index < cases.length; index += 1) {
    const c = cases[index];
    const t = createUsersTestHandler({
      usersHandlers: { createAuthUser: () => c.result },
    });
    const response = await t.handler(makeRequest({ body: validCreateBody() }));
    const { text, body } = await readJson(response);
    assert.equal(response.status, c.status, `create auth failure ${index}`);
    assert.equal(response.headers.get('access-control-allow-origin'), '*', `create auth failure ${index}`);
    assert.deepEqual(body, c.body, `create auth failure ${index}`);
    assert.equal(t.usersCalls.length, 1, `create auth failure ${index}`);
    assert.equal(t.storeCalls.length, 0, `create auth failure ${index}`);
    assert.ok(!text.includes(SYNTHETIC_PASSWORD), `create auth failure ${index} password leak`);
    assert.ok(!text.includes(TOKEN), `create auth failure ${index} token leak`);
    assert.ok(!text.includes('raw leak marker'), `create auth failure ${index} error leak`);
    assert.ok(!text.includes(SYNTHETIC_NEW_EMAIL), `create auth failure ${index} email leak`);
  }

  const t = createUsersTestHandler({
    usersHandlers: {
      createAuthUser: () => {
        throw new Error(`boom ${TOKEN} ${SYNTHETIC_EMAIL} ${SYNTHETIC_PASSWORD}`);
      },
    },
  });
  const response = await t.handler(makeRequest({ body: validCreateBody() }));
  const { text, body } = await readJson(response);
  assert.equal(response.status, 500);
  assert.deepEqual(body, { ok: false, error: 'internal_error' });
  assert.equal(t.usersCalls.length, 1);
  assert.equal(t.storeCalls.length, 0);
  assert.ok(!text.includes(SYNTHETIC_PASSWORD));
  assert.ok(!text.includes(TOKEN));
  assert.ok(!text.includes(SYNTHETIC_EMAIL));
  assert.ok(!text.includes('boom'));
});

test('24. users-admin create cleans up the auth user when profile save fails or throws', async () => {
  const cases = [
    {
      result: { ok: false, error: 'forbidden_actor' },
      status: 403,
      body: { ok: false, error: 'forbidden' },
    },
    {
      result: { ok: false, error: 'invalid_payload' },
      status: 400,
      body: { ok: false, error: 'invalid_payload' },
    },
    {
      result: { ok: false, error: 'last_admin_required' },
      status: 409,
      body: { ok: false, error: 'last_admin_required' },
    },
    {
      result: { ok: false, error: 'self_change_forbidden' },
      status: 409,
      body: { ok: false, error: 'self_change_forbidden' },
    },
    {
      result: { ok: false, error: 'user_not_found' },
      status: 404,
      body: { ok: false, error: 'user_not_found' },
    },
    {
      result: { ok: false, error: `raw db leak ${TOKEN} ${SYNTHETIC_EMAIL}` },
      status: 500,
      body: { ok: false, error: 'internal_error' },
    },
    { result: null, status: 500, body: { ok: false, error: 'internal_error' } },
    { result: 'ok', status: 500, body: { ok: false, error: 'internal_error' } },
    { result: [], status: 500, body: { ok: false, error: 'internal_error' } },
    { result: { ok: 'yes', data: { ok: true } }, status: 500, body: { ok: false, error: 'internal_error' } },
    { result: {}, status: 500, body: { ok: false, error: 'internal_error' } },
    { result: { ok: true }, status: 500, body: { ok: false, error: 'invalid_response' } },
    { result: { ok: true, data: null }, status: 500, body: { ok: false, error: 'invalid_response' } },
    { result: { ok: true, data: 'x' }, status: 500, body: { ok: false, error: 'invalid_response' } },
    {
      result: { ok: true, data: { ok: false, error: 'secret_marker' } },
      status: 500,
      body: { ok: false, error: 'invalid_response' },
    },
  ];

  for (let index = 0; index < cases.length; index += 1) {
    const c = cases[index];
    const t = createUsersTestHandler({
      storeHandlers: { saveUserProfile: () => c.result },
    });
    const response = await t.handler(makeRequest({ body: validCreateBody() }));
    const { text, body } = await readJson(response);
    assert.equal(response.status, c.status, `profile save failure ${index}`);
    assert.equal(response.headers.get('access-control-allow-origin'), '*', `profile save failure ${index}`);
    assert.deepEqual(body, c.body, `profile save failure ${index}`);
    assert.deepEqual(
      t.usersCalls.map((call) => call.method),
      ['createAuthUser', 'deleteAuthUser'],
      `cleanup called once for profile failure ${index}`,
    );
    assert.deepEqual(t.usersCalls[1].args, [CREATED_USER_ID], `cleanup id ${index}`);
    assert.equal(t.storeCalls.length, 1, `profile save failure ${index}`);
    assert.equal(t.storeCalls[0].method, 'saveUserProfile', `profile save failure ${index}`);
    assert.equal(t.storeCalls[0].args[0], ACTOR_ID, `profile save failure ${index}`);
    assert.equal(t.storeCalls[0].args[1], CREATED_USER_ID, `profile save failure ${index}`);
    assert.ok(!text.includes(SYNTHETIC_PASSWORD), `profile failure ${index} password leak`);
    assert.ok(!text.includes(TOKEN), `profile failure ${index} token leak`);
    assert.ok(!text.includes('raw db leak'), `profile failure ${index} raw leak`);
    assert.ok(!text.includes('secret_marker'), `profile failure ${index} value leak`);
    assert.ok(!text.includes(SYNTHETIC_EMAIL), `profile failure ${index} email leak`);
  }

  const t = createUsersTestHandler({
    storeHandlers: {
      saveUserProfile: () => {
        throw new Error(`boom ${TOKEN} ${SYNTHETIC_EMAIL} ${SYNTHETIC_PASSWORD}`);
      },
    },
  });
  const response = await t.handler(makeRequest({ body: validCreateBody() }));
  const { text, body } = await readJson(response);
  assert.equal(response.status, 500);
  assert.deepEqual(body, { ok: false, error: 'internal_error' });
  assert.deepEqual(t.usersCalls.map((c) => c.method), ['createAuthUser', 'deleteAuthUser']);
  assert.deepEqual(t.usersCalls[1].args, [CREATED_USER_ID]);
  assert.equal(t.storeCalls.length, 1);
  assert.ok(!text.includes(SYNTHETIC_PASSWORD));
  assert.ok(!text.includes(TOKEN));
  assert.ok(!text.includes(SYNTHETIC_EMAIL));
  assert.ok(!text.includes('boom'));

  // Cleanup failures never mask the mapped profile failure or leak auth text.
  for (const cleanupHandlers of [
    { deleteAuthUser: () => ({ ok: false, error: `cleanup raw ${TOKEN}` }) },
    {
      deleteAuthUser: () => {
        throw new Error(`cleanup boom ${TOKEN}`);
      },
    },
  ]) {
    const r = createUsersTestHandler({
      storeHandlers: { saveUserProfile: () => ({ ok: false, error: 'last_admin_required' }) },
      usersHandlers: cleanupHandlers,
    });
    const res = await r.handler(makeRequest({ body: validCreateBody() }));
    const { text: resText, body: resBody } = await readJson(res);
    assert.equal(res.status, 409);
    assert.deepEqual(resBody, { ok: false, error: 'last_admin_required' });
    assert.deepEqual(r.usersCalls.map((c) => c.method), ['createAuthUser', 'deleteAuthUser']);
    assert.ok(!resText.includes(TOKEN));
    assert.ok(!resText.includes('cleanup raw'));
    assert.ok(!resText.includes('cleanup boom'));
  }
});

test('25. users-admin update validates user_id/patch, calls profile save once with verified actor and returns RPC data', async () => {
  const t = createUsersTestHandler();
  const response = await t.handler(
    makeRequest({
      body: {
        action: 'update',
        user_id: TARGET_USER_ID,
        patch: { full_name: '  Synthetic Updated  ', role: 'manager', active: true },
      },
    }),
  );
  const { body } = await readJson(response);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('access-control-allow-origin'), '*');
  assert.deepEqual(body, defaultSavedData(TARGET_USER_ID));
  assert.deepEqual(t.storeCalls, [
    {
      method: 'saveUserProfile',
      args: [
        ACTOR_ID,
        TARGET_USER_ID,
        { full_name: 'Synthetic Updated', role: 'manager', active: true },
      ],
    },
  ]);
  assert.deepEqual(t.usersCalls, []);
  assert.equal(t.auth.calls.length, 2);

  const partials = [
    { input: { active: false }, expected: { active: false } },
    { input: { full_name: null }, expected: { full_name: null } },
    { input: { full_name: '' }, expected: { full_name: null } },
    { input: { role: 'admin' }, expected: { role: 'admin' } },
    { input: { full_name: '  Synthetic Only  ' }, expected: { full_name: 'Synthetic Only' } },
  ];
  for (const c of partials) {
    const r = createUsersTestHandler();
    const res = await r.handler(
      makeRequest({
        body: { action: 'update', user_id: TARGET_USER_ID, patch: c.input },
      }),
    );
    assert.equal(res.status, 200, JSON.stringify(c.input));
    assert.deepEqual(r.storeCalls[0].args, [ACTOR_ID, TARGET_USER_ID, c.expected]);
  }

  const r = createUsersTestHandler({
    authOptions: { profile: { id: ACTOR_ID_2, role: 'admin', active: true } },
  });
  const res = await r.handler(
    makeRequest({ body: validUpdateBody() }),
  );
  assert.equal(res.status, 200);
  assert.deepEqual(r.storeCalls[0].args.slice(0, 2), [ACTOR_ID_2, TARGET_USER_ID]);
});

test('26. users-admin update rejects invalid user_id, patch, unknown keys and invalid values with zero store calls', async () => {
  const base = validUpdateBody();
  const invalidBodies = [
    {},
    { action: 'update' },
    { action: 'update', user_id: TARGET_USER_ID },
    { action: 'update', patch: { active: true } },
    ...['not-a-uuid', '', '   ', `${TARGET_USER_ID} `, 123, null].map((user_id) => ({
      ...base,
      user_id,
    })),
    { ...base, patch: null },
    { ...base, patch: [] },
    { ...base, patch: 'active' },
    { ...base, patch: {} },
    { ...base, patch: { email: SYNTHETIC_EMAIL } },
    { ...base, patch: { password: SYNTHETIC_PASSWORD } },
    { ...base, patch: { id: TARGET_USER_ID } },
    { ...base, patch: { created_at: '2026-12-20T00:00:00.000Z' } },
    { ...base, patch: { role: 'admin', extra: true } },
    { ...base, patch: { role: 'owner' } },
    { ...base, patch: { role: 'ADMIN' } },
    { ...base, patch: { active: 'true' } },
    { ...base, patch: { active: 1 } },
    { ...base, patch: { active: null } },
    { ...base, patch: { full_name: 'n'.repeat(201) } },
    { ...base, patch: { full_name: 123 } },
    JSON.parse(
      '{"action":"update","user_id":"' +
        TARGET_USER_ID +
        '","patch":{"__proto__":{"x":1}}}',
    ),
  ];

  for (let index = 0; index < invalidBodies.length; index += 1) {
    const t = createUsersTestHandler();
    const response = await t.handler(makeRequest({ body: invalidBodies[index] }));
    const { text, body } = await readJson(response);
    assert.equal(response.status, 400, `update invalid ${index}`);
    assert.equal(response.headers.get('access-control-allow-origin'), '*', `update invalid ${index}`);
    assert.deepEqual(body, { ok: false, error: 'invalid_request' }, `update invalid ${index}`);
    assert.equal(t.auth.calls.length, 2, `update invalid ${index}`);
    assert.equal(t.storeCalls.length, 0, `update invalid ${index}`);
    assert.equal(t.usersCalls.length, 0, `update invalid ${index}`);
    assert.ok(!text.includes(SYNTHETIC_PASSWORD), `update invalid ${index} password leak`);
    assert.ok(!text.includes(SYNTHETIC_EMAIL), `update invalid ${index} email leak`);
  }
});

test('27. users-admin update maps SQL/store failures, malformed results and throws safely', async () => {
  const cases = [
    {
      result: { ok: false, error: 'forbidden_actor' },
      status: 403,
      body: { ok: false, error: 'forbidden' },
    },
    {
      result: { ok: false, error: 'invalid_payload' },
      status: 400,
      body: { ok: false, error: 'invalid_payload' },
    },
    {
      result: { ok: false, error: 'last_admin_required' },
      status: 409,
      body: { ok: false, error: 'last_admin_required' },
    },
    {
      result: { ok: false, error: 'self_change_forbidden' },
      status: 409,
      body: { ok: false, error: 'self_change_forbidden' },
    },
    {
      result: { ok: false, error: 'user_not_found' },
      status: 404,
      body: { ok: false, error: 'user_not_found' },
    },
    {
      result: { ok: false, error: `raw db leak ${TOKEN} ${SYNTHETIC_EMAIL}` },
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
      result: { ok: true, data: { ok: false, error: 'secret_marker' } },
      status: 500,
      body: { ok: false, error: 'invalid_response' },
    },
    { result: { ok: 'yes', data: { ok: true } }, status: 500, body: { ok: false, error: 'internal_error' } },
    { result: {}, status: 500, body: { ok: false, error: 'internal_error' } },
  ];

  for (let index = 0; index < cases.length; index += 1) {
    const c = cases[index];
    const t = createUsersTestHandler({
      storeHandlers: { saveUserProfile: () => c.result },
    });
    const response = await t.handler(makeRequest({ body: validUpdateBody() }));
    const { text, body } = await readJson(response);
    assert.equal(response.status, c.status, `update failure ${index}`);
    assert.equal(response.headers.get('access-control-allow-origin'), '*', `update failure ${index}`);
    assert.deepEqual(body, c.body, `update failure ${index}`);
    assert.equal(t.storeCalls.length, 1, `update failure ${index}`);
    assert.equal(t.usersCalls.length, 0, `update failure ${index}`);
    assert.equal(t.auth.calls.length, 2, `update failure ${index}`);
    assert.ok(!text.includes(TOKEN), `update failure ${index} token leak`);
    assert.ok(!text.includes(SYNTHETIC_EMAIL), `update failure ${index} email leak`);
    assert.ok(!text.includes('raw db leak'), `update failure ${index} raw leak`);
    assert.ok(!text.includes('secret_marker'), `update failure ${index} value leak`);
  }

  const t = createUsersTestHandler({
    storeHandlers: {
      saveUserProfile: () => {
        throw new Error(`boom ${TOKEN} ${SYNTHETIC_EMAIL} ${SYNTHETIC_PASSWORD}`);
      },
    },
  });
  const response = await t.handler(makeRequest({ body: validUpdateBody() }));
  const { text, body } = await readJson(response);
  assert.equal(response.status, 500);
  assert.deepEqual(body, { ok: false, error: 'internal_error' });
  assert.equal(t.storeCalls.length, 1);
  assert.equal(t.usersCalls.length, 0);
  assert.ok(!text.includes(TOKEN));
  assert.ok(!text.includes(SYNTHETIC_EMAIL));
  assert.ok(!text.includes(SYNTHETIC_PASSWORD));
  assert.ok(!text.includes('boom'));
});

function makeFakeUsersClient(config = {}) {
  const calls = [];
  const auth = {
    admin: {
      async listUsers(params) {
        calls.push({ op: 'listUsers', params });
        if (config.listUsersThrows) throw new Error(`list boom ${TOKEN} ${SYNTHETIC_EMAIL}`);
        if (config.listUsersResult !== undefined) return config.listUsersResult;
        return { data: { users: [] }, error: null };
      },
      async createUser(attrs) {
        calls.push({ op: 'createUser', attrs });
        if (config.createUserThrows) {
          throw new Error(`create boom ${TOKEN} ${SYNTHETIC_PASSWORD}`);
        }
        if (config.createUserResult !== undefined) return config.createUserResult;
        return {
          data: {
            user: {
              id: CREATED_USER_ID,
              email: attrs && typeof attrs.email === 'string' ? attrs.email : SYNTHETIC_NEW_EMAIL,
            },
          },
          error: null,
        };
      },
      async deleteUser(id) {
        calls.push({ op: 'deleteUser', id });
        if (config.deleteUserThrows) throw new Error(`delete boom ${TOKEN}`);
        if (config.deleteUserResult !== undefined) return config.deleteUserResult;
        return { data: {}, error: null };
      },
    },
  };
  const from = (table) => {
    calls.push({ op: 'from', table });
    if (config.fromThrows) throw new Error('from boom synthetic');
    return {
      select(columns) {
        calls.push({ op: 'select', table, columns });
        if (config.selectThrows) throw new Error('select boom synthetic');
        const res =
          config.profilesResult !== undefined
            ? config.profilesResult
            : { data: [], error: null };
        if (res instanceof Error) return Promise.reject(res);
        return Promise.resolve(res);
      },
    };
  };
  return { client: { auth, from }, calls };
}

function profileFor(user, overrides = {}) {
  return {
    id: user.id,
    full_name: `Synthetic ${String(user.id).slice(-3)}`,
    role: 'agent',
    active: true,
    created_at: '2026-12-20T00:00:00.000Z',
    ...overrides,
  };
}

test('28. users-store listUsers calls auth admin page 1 perPage 200 then allowlisted profiles select and joins only matching rows', async () => {
  const authUserA = {
    id: TARGET_USER_ID,
    email: 'phase6-beta@example.test',
    phone: '+919000000009',
    user_metadata: { password: 'meta-password-marker' },
    app_metadata: { role: 'admin' },
  };
  const authUserB = {
    id: OTHER_USER_ID,
    email: 'phase6-alpha@example.test',
    phone: '+919000000010',
  };
  const authUserNoProfile = {
    id: '00000000-0000-4000-8000-000000000699',
    email: 'phase6-orphan-auth@example.test',
  };
  const profileA = {
    id: TARGET_USER_ID,
    full_name: 'Synthetic Beta',
    role: 'manager',
    active: true,
    created_at: '2026-12-20T10:00:00.000Z',
    password_hash: 'hash-marker',
    email: 'profile-email-marker@example.test',
  };
  const profileB = {
    id: OTHER_USER_ID,
    full_name: null,
    role: 'viewer',
    active: false,
    created_at: '2026-12-20T11:00:00.000Z',
  };
  const profileOrphan = {
    id: '00000000-0000-4000-8000-000000000698',
    full_name: 'Synthetic Orphan',
    role: 'agent',
    active: true,
    created_at: '2026-12-20T12:00:00.000Z',
  };
  const { client, calls } = makeFakeUsersClient({
    listUsersResult: {
      data: { users: [authUserA, authUserNoProfile, authUserB] },
      error: null,
    },
    profilesResult: { data: [profileA, profileB, profileOrphan], error: null },
  });
  const store = createSupabaseUsersStore(client);
  const result = await store.listUsers();

  assert.deepEqual(result, {
    ok: true,
    users: [
      {
        id: OTHER_USER_ID,
        email: 'phase6-alpha@example.test',
        full_name: null,
        role: 'viewer',
        active: false,
        created_at: '2026-12-20T11:00:00.000Z',
      },
      {
        id: TARGET_USER_ID,
        email: 'phase6-beta@example.test',
        full_name: 'Synthetic Beta',
        role: 'manager',
        active: true,
        created_at: '2026-12-20T10:00:00.000Z',
      },
    ],
  });
  assert.deepEqual(calls, [
    { op: 'listUsers', params: { page: 1, perPage: 200 } },
    { op: 'from', table: 'profiles' },
    { op: 'select', table: 'profiles', columns: 'id,full_name,role,active,created_at' },
  ]);
  for (const row of result.users) {
    assert.deepEqual(Object.keys(row).sort(), [
      'active',
      'created_at',
      'email',
      'full_name',
      'id',
      'role',
    ]);
  }
  const serialised = JSON.stringify(result);
  for (const secret of [
    '+919000000009',
    '+919000000010',
    'meta-password-marker',
    'hash-marker',
    'profile-email-marker@example.test',
    'phase6-orphan-auth@example.test',
    'Synthetic Orphan',
    'password',
    'metadata',
    'phone',
  ]) {
    assert.ok(!serialised.includes(secret), `listUsers must not expose ${secret}`);
  }
});

test('29. users-store listUsers sorts by lowercased email then id and treats null/absent email as empty', async () => {
  const tied = [
    { id: '00000000-0000-4000-8000-000000000022', email: 'BETA@Example.Test' },
    { id: '00000000-0000-4000-8000-000000000021', email: 'alpha@example.test' },
    { id: '00000000-0000-4000-8000-000000000023', email: 'Alpha@example.test' },
  ];
  const tiedClient = makeFakeUsersClient({
    listUsersResult: { data: { users: tied }, error: null },
    profilesResult: { data: tied.map((u) => profileFor(u)), error: null },
  });
  const tiedResult = await createSupabaseUsersStore(tiedClient.client).listUsers();
  assert.equal(tiedResult.ok, true);
  assert.deepEqual(
    tiedResult.users.map((u) => u.id),
    [
      '00000000-0000-4000-8000-000000000021',
      '00000000-0000-4000-8000-000000000023',
      '00000000-0000-4000-8000-000000000022',
    ],
  );

  const emptyEmails = [
    { id: '00000000-0000-4000-8000-000000000030', email: 'a@example.test' },
    { id: '00000000-0000-4000-8000-000000000031' },
    { id: '00000000-0000-4000-8000-000000000032', email: null },
    { id: '00000000-0000-4000-8000-000000000033', email: '' },
  ];
  const emptyClient = makeFakeUsersClient({
    listUsersResult: { data: { users: emptyEmails }, error: null },
    profilesResult: { data: emptyEmails.map((u) => profileFor(u)), error: null },
  });
  const emptyResult = await createSupabaseUsersStore(emptyClient.client).listUsers();
  assert.equal(emptyResult.ok, true);
  assert.deepEqual(
    emptyResult.users.map((u) => ({ id: u.id, email: u.email })),
    [
      { id: '00000000-0000-4000-8000-000000000031', email: '' },
      { id: '00000000-0000-4000-8000-000000000032', email: '' },
      { id: '00000000-0000-4000-8000-000000000033', email: '' },
      { id: '00000000-0000-4000-8000-000000000030', email: 'a@example.test' },
    ],
  );
});

test('30. users-store listUsers caps results at 200 rows after deterministic sorting', async () => {
  const allUsers = [];
  for (let index = 0; index < 250; index += 1) {
    const suffix = String(index).padStart(12, '0');
    const emailNumber = String((index * 73) % 250).padStart(3, '0');
    allUsers.push({
      id: `00000000-0000-4000-8000-${suffix}`,
      email: `user-${emailNumber}@example.test`,
    });
  }
  const { client } = makeFakeUsersClient({
    listUsersResult: { data: { users: allUsers }, error: null },
    profilesResult: { data: allUsers.map((u) => profileFor(u)), error: null },
  });
  const result = await createSupabaseUsersStore(client).listUsers();
  assert.equal(result.ok, true);
  assert.equal(result.users.length, 200);
  const expectedIds = allUsers
    .slice()
    .sort((a, b) => {
      const aEmail = a.email.toLowerCase();
      const bEmail = b.email.toLowerCase();
      if (aEmail < bEmail) return -1;
      if (aEmail > bEmail) return 1;
      if (a.id < b.id) return -1;
      if (a.id > b.id) return 1;
      return 0;
    })
    .slice(0, 200)
    .map((u) => u.id);
  assert.deepEqual(
    result.users.map((u) => u.id),
    expectedIds,
  );
  const returnedIds = new Set(result.users.map((u) => u.id));
  const excluded = allUsers.find((u) => !returnedIds.has(u.id));
  assert.ok(excluded, 'expected 50 rows to be excluded by the cap');
});

test('31. users-store listUsers sanitises auth and profile query failures without leaks', async () => {
  const authUser = { id: TARGET_USER_ID, email: 'phase6-alpha@example.test' };
  const authErrorResults = [
    { data: { users: [] }, error: { message: `auth boom ${TOKEN} ${SYNTHETIC_EMAIL}` } },
    { data: { users: [authUser] }, error: { message: 'database query failed' } },
    { data: null, error: null },
    { data: { users: 'x' }, error: null },
    { data: { users: null }, error: null },
    null,
    'str',
    [],
  ];
  for (let index = 0; index < authErrorResults.length; index += 1) {
    const { client, calls } = makeFakeUsersClient({ listUsersResult: authErrorResults[index] });
    const result = await createSupabaseUsersStore(client).listUsers();
    assert.deepEqual(result, { ok: false, error: 'auth_error' }, `auth error ${index}`);
    assert.equal(calls.length, 1, `auth error ${index}`);
    assert.equal(calls[0].op, 'listUsers', `auth error ${index}`);
    const text = JSON.stringify(result);
    assert.ok(!text.includes(TOKEN), `auth error ${index} token leak`);
    assert.ok(!text.includes(SYNTHETIC_EMAIL), `auth error ${index} email leak`);
    assert.ok(!text.includes('auth boom'), `auth error ${index} raw leak`);
  }

  const throwingClient = makeFakeUsersClient({ listUsersThrows: true });
  const throwResult = await createSupabaseUsersStore(throwingClient.client).listUsers();
  assert.deepEqual(throwResult, { ok: false, error: 'auth_error' });
  assert.equal(throwingClient.calls.length, 1);
  assert.ok(!JSON.stringify(throwResult).includes('list boom'));

  const profileErrorConfigs = [
    { profilesResult: { data: null, error: { message: 'db boom marker' } } },
    { profilesResult: { data: [], error: { message: 'db boom marker' } } },
    { profilesResult: { data: 'x', error: null } },
    { profilesResult: { data: null, error: null } },
    { profilesResult: null },
    { profilesResult: new Error('db reject marker') },
    { selectThrows: true },
    { fromThrows: true },
  ];
  for (let index = 0; index < profileErrorConfigs.length; index += 1) {
    const config = {
      listUsersResult: { data: { users: [authUser] }, error: null },
      ...profileErrorConfigs[index],
    };
    const { client, calls } = makeFakeUsersClient(config);
    const result = await createSupabaseUsersStore(client).listUsers();
    assert.deepEqual(result, { ok: false, error: 'store_error' }, `profile error ${index}`);
    assert.equal(calls[0].op, 'listUsers', `profile error ${index}`);
    assert.ok(calls[0].params && calls[0].params.perPage === 200, `profile error ${index}`);
    const text = JSON.stringify(result);
    assert.ok(!text.includes('db boom'), `profile error ${index} raw boom leak`);
    assert.ok(!text.includes('db reject'), `profile error ${index} reject leak`);
    assert.ok(!text.includes('select boom'), `profile error ${index} throw leak`);
    assert.ok(!text.includes('from boom'), `profile error ${index} from leak`);
  }
});

test('32. users-store createAuthUser pins createUser args and maps duplicate/existing text deterministically', async () => {
  const { client, calls } = makeFakeUsersClient({
    createUserResult: {
      data: {
        user: {
          id: CREATED_USER_ID,
          email: SYNTHETIC_NEW_EMAIL,
          phone: '+919000000009',
          password: 'must-not-return',
          user_metadata: { marker: 'metadata-marker' },
        },
      },
      error: null,
    },
  });
  const store = createSupabaseUsersStore(client);
  const result = await store.createAuthUser({
    email: SYNTHETIC_NEW_EMAIL,
    password: SYNTHETIC_PASSWORD,
  });
  assert.deepEqual(result, {
    ok: true,
    user: { id: CREATED_USER_ID, email: SYNTHETIC_NEW_EMAIL },
  });
  assert.deepEqual(Object.keys(result.user).sort(), ['email', 'id']);
  assert.deepEqual(calls, [
    {
      op: 'createUser',
      attrs: {
        email: SYNTHETIC_NEW_EMAIL,
        password: SYNTHETIC_PASSWORD,
        email_confirm: true,
      },
    },
  ]);
  const serialised = JSON.stringify(result);
  for (const secret of [SYNTHETIC_PASSWORD, 'must-not-return', 'metadata-marker', '+919000000009']) {
    assert.ok(!serialised.includes(secret), `createAuthUser must not return ${secret}`);
  }

  const fallback = makeFakeUsersClient({
    createUserResult: { data: { user: { id: CREATED_USER_ID, email: null } }, error: null },
  });
  const fallbackResult = await createSupabaseUsersStore(fallback.client).createAuthUser({
    email: SYNTHETIC_NEW_EMAIL,
    password: SYNTHETIC_PASSWORD,
  });
  assert.deepEqual(fallbackResult, {
    ok: true,
    user: { id: CREATED_USER_ID, email: SYNTHETIC_NEW_EMAIL },
  });

  const errorCases = [
    { error: { message: 'User already registered' }, expected: 'email_exists' },
    { error: { message: 'A user with this email ALREADY exists' }, expected: 'email_exists' },
    { error: { message: 'Email exists' }, expected: 'email_exists' },
    { error: { message: 'duplicate key value violates unique constraint' }, expected: 'email_exists' },
    { error: { message: 'DUPLICATE email' }, expected: 'email_exists' },
    { error: { message: 'Database error saving new user' }, expected: 'auth_error' },
    { error: { message: 'Email rate limit exceeded' }, expected: 'auth_error' },
    { error: { message: `internal provider text ${SYNTHETIC_PASSWORD}` }, expected: 'auth_error' },
    { error: 'already exists', expected: 'email_exists' },
    { error: 'provider down', expected: 'auth_error' },
  ];
  for (let index = 0; index < errorCases.length; index += 1) {
    const c = errorCases[index];
    const fake = makeFakeUsersClient({
      createUserResult: { data: { user: null }, error: c.error },
    });
    const res = await createSupabaseUsersStore(fake.client).createAuthUser({
      email: SYNTHETIC_NEW_EMAIL,
      password: SYNTHETIC_PASSWORD,
    });
    assert.deepEqual(res, { ok: false, error: c.expected }, `create error ${index}`);
    assert.equal(fake.calls.length, 1, `create error ${index}`);
    assert.equal(fake.calls[0].op, 'createUser', `create error ${index}`);
    const text = JSON.stringify(res);
    assert.ok(!text.includes(SYNTHETIC_PASSWORD), `create error ${index} password leak`);
    if (typeof c.error === 'object' && c.error.message) {
      assert.ok(!text.includes(c.error.message), `create error ${index} raw error leak`);
    }
    if (typeof c.error === 'string') {
      assert.ok(!text.includes(c.error), `create error ${index} raw string leak`);
    }
  }
});

test('33. users-store createAuthUser sanitises malformed responses, throws and missing input', async () => {
  const malformedCases = [
    { data: { user: null }, error: null },
    { data: null, error: null },
    { data: { user: 'x' }, error: null },
    { data: { user: { id: '' } }, error: null },
    { data: { user: { id: '   ' } }, error: null },
    { data: { user: { id: 123 } }, error: null },
    null,
    'str',
    [],
  ];
  for (let index = 0; index < malformedCases.length; index += 1) {
    const { client, calls } = makeFakeUsersClient({ createUserResult: malformedCases[index] });
    const result = await createSupabaseUsersStore(client).createAuthUser({
      email: SYNTHETIC_NEW_EMAIL,
      password: SYNTHETIC_PASSWORD,
    });
    assert.deepEqual(result, { ok: false, error: 'auth_error' }, `create malformed ${index}`);
    assert.equal(calls.length, 1, `create malformed ${index}`);
    assert.ok(!JSON.stringify(result).includes(SYNTHETIC_PASSWORD));
  }

  const throwing = makeFakeUsersClient({ createUserThrows: true });
  const throwResult = await createSupabaseUsersStore(throwing.client).createAuthUser({
    email: SYNTHETIC_NEW_EMAIL,
    password: SYNTHETIC_PASSWORD,
  });
  assert.deepEqual(throwResult, { ok: false, error: 'auth_error' });
  assert.equal(throwing.calls.length, 1);
  assert.ok(!JSON.stringify(throwResult).includes('create boom'));
  assert.ok(!JSON.stringify(throwResult).includes(SYNTHETIC_PASSWORD));

  for (const badInput of [
    { email: '', password: SYNTHETIC_PASSWORD },
    { email: '   ', password: SYNTHETIC_PASSWORD },
    { email: SYNTHETIC_NEW_EMAIL, password: '' },
    { email: 123, password: SYNTHETIC_PASSWORD },
    null,
  ]) {
    const fake = makeFakeUsersClient();
    const res = await createSupabaseUsersStore(fake.client).createAuthUser(badInput);
    assert.deepEqual(res, { ok: false, error: 'auth_error' });
    assert.equal(fake.calls.length, 0, 'invalid input must not call Auth admin');
  }
});

test('34. users-store deleteAuthUser is best-effort and sanitises failures and throws', async () => {
  const { client, calls } = makeFakeUsersClient();
  const store = createSupabaseUsersStore(client);
  const result = await store.deleteAuthUser(CREATED_USER_ID);
  assert.deepEqual(result, { ok: true });
  assert.deepEqual(Object.keys(result), ['ok']);
  assert.deepEqual(calls, [{ op: 'deleteUser', id: CREATED_USER_ID }]);

  const dataUser = makeFakeUsersClient({
    deleteUserResult: { data: { user: { id: CREATED_USER_ID } }, error: null },
  });
  assert.deepEqual(
    await createSupabaseUsersStore(dataUser.client).deleteAuthUser(CREATED_USER_ID),
    { ok: true },
  );

  for (const res of [
    { data: null, error: { message: `boom ${TOKEN}` } },
    null,
    'str',
    [],
  ]) {
    const fake = makeFakeUsersClient({ deleteUserResult: res });
    const del = await createSupabaseUsersStore(fake.client).deleteAuthUser(CREATED_USER_ID);
    assert.deepEqual(del, { ok: false, error: 'auth_error' });
    assert.equal(fake.calls.length, 1);
    assert.ok(!JSON.stringify(del).includes(TOKEN));
    assert.ok(!JSON.stringify(del).includes('boom'));
  }

  const throwing = makeFakeUsersClient({ deleteUserThrows: true });
  const throwResult = await createSupabaseUsersStore(throwing.client).deleteAuthUser(CREATED_USER_ID);
  assert.deepEqual(throwResult, { ok: false, error: 'auth_error' });
  assert.equal(throwing.calls.length, 1);
  assert.ok(!JSON.stringify(throwResult).includes('delete boom'));

  for (const badId of ['', '   ', null, 123]) {
    const fake = makeFakeUsersClient();
    const res = await createSupabaseUsersStore(fake.client).deleteAuthUser(badId);
    assert.deepEqual(res, { ok: false, error: 'auth_error' });
    assert.equal(fake.calls.length, 0);
  }
});

test('35. users-store only performs auth admin list/create/delete and allowlisted profiles select (no writes)', async () => {
  const authUser = { id: TARGET_USER_ID, email: 'phase6-alpha@example.test' };
  const { client, calls } = makeFakeUsersClient({
    listUsersResult: { data: { users: [authUser] }, error: null },
    profilesResult: { data: [profileFor(authUser)], error: null },
  });
  const store = createSupabaseUsersStore(client);
  await store.listUsers();
  await store.createAuthUser({ email: SYNTHETIC_NEW_EMAIL, password: SYNTHETIC_PASSWORD });
  await store.deleteAuthUser(CREATED_USER_ID);

  const allowedOps = ['listUsers', 'from', 'select', 'createUser', 'deleteUser'];
  for (const call of calls) {
    assert.ok(allowedOps.includes(call.op), `unexpected auth/profile op ${call.op}`);
    if (call.op === 'from' || call.op === 'select') {
      assert.equal(call.table, 'profiles');
    }
    if (call.op === 'select') {
      assert.equal(call.columns, 'id,full_name,role,active,created_at');
    }
  }
  assert.deepEqual(
    calls.map((c) => c.op),
    ['listUsers', 'from', 'select', 'createUser', 'deleteUser'],
  );
  assert.deepEqual(calls[0], { op: 'listUsers', params: { page: 1, perPage: 200 } });
  assert.deepEqual(calls[1], { op: 'from', table: 'profiles' });
  assert.deepEqual(calls[2], {
    op: 'select',
    table: 'profiles',
    columns: 'id,full_name,role,active,created_at',
  });
  assert.deepEqual(calls[3], {
    op: 'createUser',
    attrs: { email: SYNTHETIC_NEW_EMAIL, password: SYNTHETIC_PASSWORD, email_confirm: true },
  });
  assert.deepEqual(calls[4], { op: 'deleteUser', id: CREATED_USER_ID });
});

// ---------------------------------------------------------------------------
// Task 3: thin Deno entries for settings-update, agent-modes and users-admin
// ---------------------------------------------------------------------------

const ENTRY_TESTS = [
  {
    name: 'settings-update',
    file: 'supabase/functions/settings-update/index.ts',
    handlerName: 'createSettingsUpdateHandler',
    handlerModule: '../_shared/settings-handlers.ts',
    requirements: ['UI-13'],
    wiring: ['auth: createSupabaseDashboardAuth(client)', 'store: createSupabaseAdminStore(client)'],
  },
  {
    name: 'agent-modes',
    file: 'supabase/functions/agent-modes/index.ts',
    handlerName: 'createAgentModesHandler',
    handlerModule: '../_shared/settings-handlers.ts',
    requirements: ['UI-10'],
    wiring: ['auth: createSupabaseDashboardAuth(client)', 'store: createSupabaseAdminStore(client)'],
  },
  {
    name: 'users-admin',
    file: 'supabase/functions/users-admin/index.ts',
    handlerName: 'createUsersAdminHandler',
    handlerModule: '../_shared/users-handlers.ts',
    requirements: ['UI-13'],
    wiring: [
      'auth: createSupabaseDashboardAuth(client)',
      'store: createSupabaseAdminStore(client)',
      'usersStore: createSupabaseUsersStore(client)',
    ],
  },
];

const ALL_ENTRY_HANDLER_NAMES = ENTRY_TESTS.map((entry) => entry.handlerName);

const FORBIDDEN_ENTRY_ENV_NAMES = [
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
  'client.auth',
  '.from(',
  '.rpc(',
  '.env.local',
  'require(',
  'import(',
  'JSON.parse',
  'request.json',
  'readJsonBody',
  'node:',
];

function entryEnvReads(source) {
  return [...source.matchAll(/Deno\.env\.get\('([^']+)'\)/g)]
    .map((match) => match[1])
    .sort();
}

test('36. all three Phase 6 entries exist and import only the pinned supabase-js version', () => {
  for (const entry of ENTRY_TESTS) {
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
  }
});

test('37. each entry imports its own handler and shared adapter factories only', () => {
  for (const entry of ENTRY_TESTS) {
    const source = read(entry.file);
    assert.ok(
      source.includes(
        `import { ${entry.handlerName} } from '${entry.handlerModule}';`,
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
    if (entry.name === 'users-admin') {
      assert.ok(
        source.includes(
          "import { createSupabaseUsersStore } from '../_shared/users-store-supabase.ts';",
        ),
        'users-admin imports createSupabaseUsersStore',
      );
    } else {
      assert.ok(
        !source.includes('createSupabaseUsersStore') &&
          !source.includes('users-store-supabase') &&
          !source.includes('users-handlers'),
        `${entry.name} must not import users-admin modules`,
      );
    }
    assert.ok(source.includes(`const handler = ${entry.handlerName}({`), `${entry.name} factory call`);
    for (const wiring of entry.wiring) {
      assert.ok(source.includes(wiring), `${entry.name} wires ${wiring}`);
    }
    if (entry.name !== 'users-admin') {
      assert.ok(
        source.includes('store: createSupabaseAdminStore(client)'),
        `${entry.name} wires admin store`,
      );
    }
    for (const other of ALL_ENTRY_HANDLER_NAMES) {
      if (other === entry.handlerName) continue;
      assert.ok(!source.includes(other), `${entry.name} must not reference ${other}`);
    }
  }
});

test('38. entries read only SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY via Deno.env.get', () => {
  for (const entry of ENTRY_TESTS) {
    const source = read(entry.file);
    assert.deepEqual(
      entryEnvReads(source),
      ['SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_URL'],
      `${entry.name} reads only the two allowed env names`,
    );
    assert.equal(
      (source.match(/Deno\.env\b/g) ?? []).length,
      2,
      `${entry.name} has exactly two Deno.env accesses`,
    );
    assert.ok(
      source.includes("const supabaseUrl = Deno.env.get('SUPABASE_URL');"),
      `${entry.name} reads SUPABASE_URL`,
    );
    assert.ok(
      source.includes("const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');"),
      `${entry.name} reads SUPABASE_SERVICE_ROLE_KEY`,
    );
    for (const forbiddenEnv of FORBIDDEN_ENTRY_ENV_NAMES) {
      assert.ok(
        !source.includes(forbiddenEnv),
        `${entry.name} must not mention ${forbiddenEnv}`,
      );
    }
  }
});

test('39. entries stay thin and secret-free: no logs, fetch, direct table/auth calls, env files or interpolation', () => {
  for (const entry of ENTRY_TESTS) {
    const source = read(entry.file);
    for (const forbidden of FORBIDDEN_ENTRY_PATTERNS) {
      assert.ok(
        !source.includes(forbidden),
        `${entry.name} must not contain ${forbidden}`,
      );
    }
    assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(source), `${entry.name} no sk_ literal`);
    assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(source), `${entry.name} no whsec_ literal`);
    assert.ok(
      !/Bearer\s+[A-Za-z0-9._-]{10,}/.test(source),
      `${entry.name} no bearer token literal`,
    );
    assert.ok(!source.includes('${'), `${entry.name} must not use string interpolation`);
    assert.equal(
      (source.match(/new Response\(/g) ?? []).length,
      1,
      `${entry.name} has one Response construction (the misconfigured guard)`,
    );
    assert.ok(!source.includes('auth.getUser'), `${entry.name} must not call getUser directly`);
    assert.ok(
      !source.includes('auth.admin'),
      `${entry.name} must not call Auth admin directly`,
    );
    assert.ok(!source.includes('Deno.env.get(`'), `${entry.name} uses no dynamic env keys`);
  }
});

test('40. entries document requirements, route, --no-verify-jwt Bearer auth, active profile check and invoke contract', () => {
  for (const entry of ENTRY_TESTS) {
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
    assert.ok(source.includes('RPC'), `${entry.name} documents role check before RPC/data call`);
    for (const requirement of entry.requirements) {
      assert.ok(source.includes(requirement), `${entry.name} links requirement ${requirement}`);
    }
    assert.ok(
      source.includes('verified profile id'),
      `${entry.name} documents verified actor binding`,
    );
    if (entry.name === 'users-admin') {
      assert.ok(source.includes('Auth admin'), 'users-admin documents server-side Auth admin API');
      assert.ok(source.includes('server-side'), 'users-admin documents server-side auth admin calls');
      assert.ok(source.includes('service-role'), 'users-admin documents service-role client use');
      assert.ok(source.includes('admin accounts'), 'users-admin documents admin-only role');
    } else {
      assert.ok(source.includes('admin and manager'), `${entry.name} documents admin/manager role`);
    }
  }
});

test('41. misconfigured guard is constant, non-interpolated CORS-aware and wired to adapters and Deno.serve', () => {
  for (const entry of ENTRY_TESTS) {
    const source = read(entry.file);
    assert.ok(
      source.includes("JSON.stringify({ ok: false, error: 'server_misconfigured' })"),
      `${entry.name} guard returns the constant misconfigured body`,
    );
    assert.ok(source.includes('status: 500'), `${entry.name} guard uses status 500`);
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
    assert.ok(source.includes('status: 204'), `${entry.name} guard returns 204 for OPTIONS`);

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
    if (entry.name === 'users-admin') {
      assert.ok(
        source.includes('usersStore: createSupabaseUsersStore(client)'),
        'users-admin wires the users store adapter',
      );
    }
    assert.ok(
      source.includes(`const handler = ${entry.handlerName}({`),
      `${entry.name} creates its matching handler with injected adapters`,
    );
  }
});

// __PHASE6_SETTINGS_TEST_CONTINUE__

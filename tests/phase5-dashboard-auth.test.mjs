// Zero-dependency unit tests for the Phase 5 shared dashboard auth helpers,
// Supabase auth adapter and RPC store adapter (UI-01, UI-14, SEC-01, SEC-03,
// PRIV-04, T-5-06, T-5-07, T-5-10).
// Run with: node --test tests/phase5-dashboard-auth.test.mjs
//
// Fake adapters/requests only; no network, database, credentials or env-file
// reads are used.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  MAX_DASHBOARD_BODY_BYTES,
  ROLE_CAPABILITIES,
  authenticateDashboardRequest,
  hasDashboardCapability,
  jsonResponse,
  mapRpcErrorToResponse,
  mapStoreFailure,
  methodNotAllowed,
  readJsonBody,
} from '../supabase/functions/_shared/dashboard-auth.ts';
import { createSupabaseDashboardAuth } from '../supabase/functions/_shared/dashboard-auth-supabase.ts';
import { createSupabaseDashboardStore } from '../supabase/functions/_shared/dashboard-store-supabase.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const TOKEN = 'tok-1';
const USER_ID = '00000000-0000-4000-8000-000000000501';
const CONTACT_ID = '00000000-0000-4000-8000-000000000510';
const CALL_ID = '00000000-0000-4000-8000-000000000520';
const TICKET_ID = '00000000-0000-4000-8000-000000000530';

function makeFakeAuth(options = {}) {
  const calls = [];
  return {
    calls,
    async verifyAccessToken(token) {
      calls.push({ op: 'verifyAccessToken', token });
      if (options.verifyThrows) throw new Error('verify boom');
      if (options.verifyNull) return null;
      return options.verifyResult !== undefined ? options.verifyResult : { id: options.userId ?? USER_ID };
    },
    async loadProfile(userId) {
      calls.push({ op: 'loadProfile', userId });
      if (options.profileThrows) throw new Error('profile boom');
      if (options.profileNull) return null;
      return options.profile !== undefined
        ? options.profile
        : { id: userId, role: 'admin', active: true, full_name: 'Synthetic Admin' };
    },
  };
}

function makeRequest({ method = 'POST', headers = {}, body } = {}) {
  return new Request('https://example.test/functions/v1/test', { method, headers, body });
}

function fakeRequest(headersObj, textValue) {
  const read = typeof textValue === 'function' ? textValue : async () => textValue;
  return { headers: new Headers(headersObj), text: read };
}

test('1. authenticateDashboardRequest accepts a valid active allowed role in verify-then-profile order', async () => {
  const auth = makeFakeAuth();
  const request = makeRequest({ headers: { authorization: `Bearer ${TOKEN}` } });
  const result = await authenticateDashboardRequest(request, { auth, roles: ['admin', 'manager'] });

  assert.equal(result.ok, true);
  assert.equal(result.profile.id, USER_ID);
  assert.equal(result.profile.role, 'admin');
  assert.equal(result.profile.active, true);
  assert.equal(result.profile.full_name, 'Synthetic Admin');
  assert.deepEqual(auth.calls, [
    { op: 'verifyAccessToken', token: TOKEN },
    { op: 'loadProfile', userId: USER_ID },
  ]);
  assert.ok(!JSON.stringify(result.profile).includes(TOKEN));
});

test('2. authenticateDashboardRequest rejects missing/malformed Authorization headers with 401 before any adapter call', async () => {
  const cases = [
    {},
    { authorization: 'Basic abc' },
    { authorization: 'Bearer ' },
    { authorization: 'Bearer     ' },
    { authorization: `Bearer ${TOKEN} extra` },
    { authorization: `bearer ${TOKEN}` },
    { authorization: 'Bearer' },
  ];
  for (const headers of cases) {
    const auth = makeFakeAuth();
    const request = makeRequest({ headers });
    const result = await authenticateDashboardRequest(request, { auth, roles: ['admin'] });
    assert.equal(result.ok, false, JSON.stringify(headers));
    assert.equal(result.response.status, 401, JSON.stringify(headers));
    assert.deepEqual(await result.response.json(), { ok: false, error: 'unauthorized' });
    assert.equal(auth.calls.length, 0, `no adapter calls for ${JSON.stringify(headers)}`);
  }
});

test('3. authenticateDashboardRequest maps verify null/throw to 401 without calling loadProfile', async () => {
  for (const options of [
    { verifyNull: true },
    { verifyResult: null },
    { verifyResult: { id: '   ' } },
    { verifyResult: { id: 123 } },
    { verifyThrows: true },
  ]) {
    const auth = makeFakeAuth(options);
    const request = makeRequest({ headers: { authorization: `Bearer ${TOKEN}` } });
    const result = await authenticateDashboardRequest(request, { auth, roles: ['admin'] });
    assert.equal(result.ok, false);
    assert.equal(result.response.status, 401);
    const body = await result.response.json();
    assert.deepEqual(body, { ok: false, error: 'unauthorized' });
    assert.ok(!JSON.stringify(body).includes('verify boom'));
    assert.ok(!auth.calls.some((c) => c.op === 'loadProfile'));
  }
});

test('4. authenticateDashboardRequest maps missing/inactive/invalid-role/disallowed-role profiles to 403', async () => {
  const profileCases = [
    {
      label: 'null profile',
      options: { profileNull: true },
      roles: ['admin'],
    },
    {
      label: 'inactive profile',
      options: { profile: { id: USER_ID, role: 'admin', active: false } },
      roles: ['admin'],
    },
    {
      label: 'invalid role',
      options: { profile: { id: USER_ID, role: 'superuser', active: true } },
      roles: ['admin'],
    },
    {
      label: 'role not allowed for handler',
      options: { profile: { id: USER_ID, role: 'viewer', active: true } },
      roles: ['admin', 'manager'],
    },
    {
      label: 'agent not allowed for admin-only handler',
      options: { profile: { id: USER_ID, role: 'agent', active: true } },
      roles: ['admin', 'manager'],
    },
    {
      label: 'profile throw',
      options: { profileThrows: true },
      roles: ['admin'],
    },
  ];

  for (const { label, options, roles } of profileCases) {
    const auth = makeFakeAuth(options);
    const request = makeRequest({ headers: { authorization: `Bearer ${TOKEN}` } });
    const result = await authenticateDashboardRequest(request, { auth, roles });
    assert.equal(result.ok, false, label);
    assert.equal(result.response.status, 403, label);
    const body = await result.response.json();
    assert.deepEqual(body, { ok: false, error: 'forbidden' }, label);
    assert.ok(!JSON.stringify(body).includes(TOKEN), label);
    assert.ok(!JSON.stringify(body).includes('profile boom'), label);
  }

  const viewerAuth = makeFakeAuth({
    profile: { id: USER_ID, role: 'viewer', active: true },
  });
  const viewerResult = await authenticateDashboardRequest(
    makeRequest({ headers: { authorization: `Bearer ${TOKEN}` } }),
    { auth: viewerAuth, roles: ['viewer'] },
  );
  assert.equal(viewerResult.ok, true);
  assert.equal(viewerResult.profile.role, 'viewer');
});

test('5. readJsonBody accepts plain objects and rejects malformed/non-object/oversize bodies safely', async () => {
  const ok = await readJsonBody(makeRequest({ body: JSON.stringify({ hello: 'world' }) }));
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.body, { hello: 'world' });

  const tooLargeDefault = await readJsonBody(
    makeRequest({ body: JSON.stringify({ data: 'x'.repeat(MAX_DASHBOARD_BODY_BYTES) }) }),
  );
  assert.equal(tooLargeDefault.ok, false);
  assert.equal(tooLargeDefault.response.status, 413);
  assert.deepEqual(await tooLargeDefault.response.json(), {
    ok: false,
    error: 'payload_too_large',
  });

  for (const body of ['not-json', '[]', 'null', '"text"', '42', 'true']) {
    const res = await readJsonBody(makeRequest({ body }));
    assert.equal(res.ok, false, body);
    assert.equal(res.response.status, 400, body);
    assert.deepEqual(await res.response.json(), { ok: false, error: 'invalid_json' });
  }

  const secretMalformed = await readJsonBody(makeRequest({ body: 'raw-secret-body-value' }));
  assert.equal(secretMalformed.ok, false);
  assert.ok(!(await secretMalformed.response.text()).includes('raw-secret-body-value'));

  // Injected small caps: exact byte length accepted, one over rejected.
  const exact = await readJsonBody(makeRequest({ body: '{"a":12}' }), 8);
  assert.equal(exact.ok, true);
  assert.deepEqual(exact.body, { a: 12 });
  const over = await readJsonBody(makeRequest({ body: '{"a":123}' }), 8);
  assert.equal(over.ok, false);
  assert.equal(over.response.status, 413);

  // UTF-8 multibyte over the byte cap even when character count is under it.
  const multibyte = JSON.stringify({ a: 'é' });
  assert.equal(multibyte.length, 9);
  const overBytes = await readJsonBody(makeRequest({ body: multibyte }), 9);
  assert.equal(overBytes.ok, false);
  assert.equal(overBytes.response.status, 413);

  // Declared content-length over the cap fails before reading.
  const declaredOver = await readJsonBody(
    fakeRequest({ 'content-length': String(MAX_DASHBOARD_BODY_BYTES + 1) }, '{}'),
  );
  assert.equal(declaredOver.ok, false);
  assert.equal(declaredOver.response.status, 413);

  // Non-numeric content-length is ignored in favour of the real body size.
  const nonNumeric = await readJsonBody(fakeRequest({ 'content-length': 'nope' }, '{"ok":1}'));
  assert.equal(nonNumeric.ok, true);
  assert.deepEqual(nonNumeric.body, { ok: 1 });

  // Text read failure -> invalid_json without echoing parser errors.
  const readFailure = await readJsonBody(
    fakeRequest({}, async () => {
      throw new Error('body read failed');
    }),
  );
  assert.equal(readFailure.ok, false);
  assert.equal(readFailure.response.status, 400);
  assert.deepEqual(await readFailure.response.json(), { ok: false, error: 'invalid_json' });
});

test('6. jsonResponse and methodNotAllowed produce fixed JSON/headers', async () => {
  const res = jsonResponse(201, { ok: true }, { 'x-test': 'yes' });
  assert.equal(res.status, 201);
  assert.equal(res.headers.get('content-type'), 'application/json');
  assert.equal(res.headers.get('x-test'), 'yes');
  assert.deepEqual(await res.json(), { ok: true });

  const postOnly = methodNotAllowed(['POST']);
  assert.equal(postOnly.status, 405);
  assert.equal(postOnly.headers.get('allow'), 'POST');
  assert.deepEqual(await postOnly.json(), { ok: false, error: 'method_not_allowed' });

  const two = methodNotAllowed(['GET', 'POST']);
  assert.equal(two.headers.get('allow'), 'GET, POST');
});

test('7. mapRpcErrorToResponse maps known error codes and sanitises unknown errors', async () => {
  const expected = {
    forbidden_actor: [403, 'forbidden'],
    contact_not_found: [404, 'contact_not_found'],
    call_not_found: [404, 'call_not_found'],
    ticket_not_found: [404, 'ticket_not_found'],
    invalid_payload: [400, 'invalid_payload'],
    invalid_action: [400, 'invalid_action'],
    invalid_reason: [400, 'invalid_reason'],
    invalid_note: [400, 'invalid_note'],
    invalid_outcome: [400, 'invalid_outcome'],
    invalid_status: [400, 'invalid_status'],
    invalid_ticket_transition: [400, 'invalid_ticket_transition'],
    invalid_ticket_close: [400, 'invalid_ticket_close'],
    call_not_transferred: [400, 'call_not_transferred'],
  };

  for (const [code, [status, error]] of Object.entries(expected)) {
    for (const input of [code, `ERROR: ${code} detail`, { message: code }]) {
      const res = mapRpcErrorToResponse(input);
      assert.equal(res.status, status, code);
      const body = await res.json();
      assert.deepEqual(body, { ok: false, error }, `${code} -> ${JSON.stringify(body)}`);
    }
  }

  const unknown = mapRpcErrorToResponse(
    new Error('boom +919000000051 raw-db-secret-value'),
  );
  assert.equal(unknown.status, 500);
  const unknownText = await unknown.text();
  assert.deepEqual(JSON.parse(unknownText), { ok: false, error: 'internal_error' });
  assert.ok(!unknownText.includes('boom'));
  assert.ok(!unknownText.includes('+919000000051'));
  assert.ok(!unknownText.includes('raw-db-secret-value'));
});

test('8. mapStoreFailure maps known codes and hides unknown/transport codes', async () => {
  const expected = {
    forbidden_actor: [403, 'forbidden'],
    contact_not_found: [404, 'contact_not_found'],
    call_not_found: [404, 'call_not_found'],
    ticket_not_found: [404, 'ticket_not_found'],
    invalid_payload: [400, 'invalid_payload'],
    invalid_action: [400, 'invalid_action'],
    invalid_reason: [400, 'invalid_reason'],
    invalid_note: [400, 'invalid_note'],
    invalid_outcome: [400, 'invalid_outcome'],
    invalid_status: [400, 'invalid_status'],
    invalid_ticket_transition: [400, 'invalid_ticket_transition'],
    invalid_ticket_close: [400, 'invalid_ticket_close'],
    call_not_transferred: [400, 'call_not_transferred'],
  };

  for (const [code, [status, error]] of Object.entries(expected)) {
    const res = mapStoreFailure(code);
    assert.equal(res.status, status, code);
    assert.deepEqual(await res.json(), { ok: false, error });
  }

  for (const unknown of ['rpc_error', 'store_error', 'invalid_rpc_response', 'contact_not_found extra', '', null, undefined]) {
    const res = mapStoreFailure(unknown);
    assert.equal(res.status, 500, String(unknown));
    assert.deepEqual(await res.json(), { ok: false, error: 'internal_error' });
  }
});

test('9. hasDashboardCapability mirrors the 05-UI-SPEC role matrix', () => {
  const allCapabilities = [
    'viewAll',
    'addNotes',
    'writeContacts',
    'blockContact',
    'lockScore',
    'eraseContact',
    'reviewCalls',
    'streamAudio',
    'updateAnyTicket',
    'updateAssignedTicket',
    'readManagerAlerts',
  ];

  for (const role of ['admin', 'manager', 'agent', 'viewer']) {
    assert.ok(Array.isArray(ROLE_CAPABILITIES[role]), role);
    assert.ok(hasDashboardCapability(role, 'viewAll'), `${role} viewAll`);
  }

  for (const role of ['admin', 'manager']) {
    for (const capability of allCapabilities) {
      assert.equal(hasDashboardCapability(role, capability), true, `${role} ${capability}`);
    }
  }

  for (const capability of ['viewAll', 'addNotes', 'reviewCalls', 'streamAudio', 'updateAssignedTicket']) {
    assert.equal(hasDashboardCapability('agent', capability), true, `agent ${capability}`);
  }
  for (const capability of [
    'writeContacts',
    'blockContact',
    'lockScore',
    'eraseContact',
    'updateAnyTicket',
    'readManagerAlerts',
  ]) {
    assert.equal(hasDashboardCapability('agent', capability), false, `agent ${capability}`);
  }

  for (const capability of allCapabilities) {
    assert.equal(
      hasDashboardCapability('viewer', capability),
      capability === 'viewAll',
      `viewer ${capability}`,
    );
  }

  assert.equal(hasDashboardCapability('root', 'viewAll'), false);
  assert.equal(hasDashboardCapability('admin', 'not_a_capability'), false);
  assert.equal(hasDashboardCapability(null, 'viewAll'), false);
});

function makeFakeAuthClient(options = {}) {
  const calls = [];
  const chain = {
    select(columns) {
      calls.push({ op: 'select', columns });
      return chain;
    },
    eq(column, value) {
      calls.push({ op: 'eq', column, value });
      return chain;
    },
    async maybeSingle() {
      calls.push({ op: 'maybeSingle' });
      if (options.profileThrows) throw new Error('profile query boom');
      return options.profileResult !== undefined
        ? options.profileResult
        : {
            data: { id: USER_ID, role: 'manager', active: true, full_name: 'Synthetic Manager' },
            error: null,
          };
    },
  };
  return {
    calls,
    auth: {
      async getUser(token) {
        calls.push({ op: 'getUser', token });
        if (options.getUserThrows) throw new Error('getUser boom');
        return options.getUserResult !== undefined
          ? options.getUserResult
          : { data: { user: { id: USER_ID } }, error: null };
      },
    },
    from(table) {
      calls.push({ op: 'from', table });
      return chain;
    },
  };
}

test('10. createSupabaseDashboardAuth verifies tokens and loads only allowlisted profile columns', async () => {
  const client = makeFakeAuthClient();
  const auth = createSupabaseDashboardAuth(client);

  const verified = await auth.verifyAccessToken(TOKEN);
  assert.deepEqual(verified, { id: USER_ID });
  assert.deepEqual(client.calls, [{ op: 'getUser', token: TOKEN }]);

  const failingCases = [
    { getUserResult: { data: { user: null }, error: { message: 'invalid' } } },
    { getUserResult: { data: { user: null }, error: null } },
    { getUserResult: { data: null, error: null } },
    { getUserResult: { data: { user: {} }, error: null } },
    { getUserResult: { data: { user: { id: '' } }, error: null } },
    { getUserResult: { data: { user: { id: '   ' } }, error: null } },
    { getUserResult: { data: { user: { id: 123 } }, error: null } },
    { getUserThrows: true },
  ];
  for (const options of failingCases) {
    const failAuth = createSupabaseDashboardAuth(makeFakeAuthClient(options));
    assert.equal(await failAuth.verifyAccessToken(TOKEN), null, JSON.stringify(options));
  }
  for (const badToken of ['', '   ', null, undefined, 123]) {
    const unusedClient = makeFakeAuthClient();
    const unusedAuth = createSupabaseDashboardAuth(unusedClient);
    assert.equal(await unusedAuth.verifyAccessToken(badToken), null);
    assert.equal(unusedClient.calls.length, 0);
  }

  const profileClient = makeFakeAuthClient();
  const profileAuth = createSupabaseDashboardAuth(profileClient);
  const profile = await profileAuth.loadProfile(USER_ID);
  assert.deepEqual(profile, {
    id: USER_ID,
    role: 'manager',
    active: true,
    full_name: 'Synthetic Manager',
  });
  assert.deepEqual(profileClient.calls, [
    { op: 'from', table: 'profiles' },
    { op: 'select', columns: 'id, role, active, full_name' },
    { op: 'eq', column: 'id', value: USER_ID },
    { op: 'maybeSingle' },
  ]);

  const inactiveAuth = createSupabaseDashboardAuth(
    makeFakeAuthClient({
      profileResult: {
        data: { id: USER_ID, role: 'manager', active: false, full_name: 'Inactive' },
        error: null,
      },
    }),
  );
  assert.deepEqual(await inactiveAuth.loadProfile(USER_ID), {
    id: USER_ID,
    role: 'manager',
    active: false,
    full_name: 'Inactive',
  });

  const coercedAuth = createSupabaseDashboardAuth(
    makeFakeAuthClient({
      profileResult: {
        data: { id: USER_ID, role: 42, active: 'yes', full_name: 7 },
        error: null,
      },
    }),
  );
  assert.deepEqual(await coercedAuth.loadProfile(USER_ID), {
    id: USER_ID,
    role: '',
    active: false,
    full_name: null,
  });

  const profileFailures = [
    { profileResult: { data: null, error: { message: 'boom' } } },
    { profileResult: { data: null, error: null } },
    { profileResult: { data: {}, error: null } },
    { profileResult: { data: { id: '', role: 'admin', active: true }, error: null } },
    { profileResult: { data: { id: 42, role: 'admin', active: true }, error: null } },
    { profileThrows: true },
  ];
  for (const options of profileFailures) {
    const failAuth = createSupabaseDashboardAuth(makeFakeAuthClient(options));
    assert.equal(await failAuth.loadProfile(USER_ID), null, JSON.stringify(options));
  }
  for (const badId of ['', '   ', null, undefined, 42]) {
    const unusedClient = makeFakeAuthClient();
    const unusedAuth = createSupabaseDashboardAuth(unusedClient);
    assert.equal(await unusedAuth.loadProfile(badId), null);
    assert.equal(unusedClient.calls.length, 0);
  }
});

function makeFakeRpcClient(responses = []) {
  const calls = [];
  let index = 0;
  return {
    calls,
    async rpc(name, params) {
      calls.push({ name, params });
      const entry = responses[index];
      index += 1;
      if (entry instanceof Error) throw entry;
      if (typeof entry === 'function') return entry();
      if (entry === undefined) return { data: null, error: null };
      return entry;
    },
  };
}

const SUCCESS_DATA = { ok: true, changed: true, marker: 'rpc-json' };

test('11. createSupabaseDashboardStore maps all seven RPCs with exact names and parameter keys', async () => {
  const cases = [
    {
      label: 'updateContact',
      run: (store) => store.updateContact('actor-1', CONTACT_ID, { name: 'Updated' }),
      name: 'update_contact',
      params: {
        p_contact_id: CONTACT_ID,
        p_actor: 'actor-1',
        p_patch: { name: 'Updated' },
      },
    },
    {
      label: 'setContactBlock',
      run: (store) => store.setContactBlock('actor-1', CONTACT_ID, true, 'blocked reason'),
      name: 'set_contact_block',
      params: {
        p_contact_id: CONTACT_ID,
        p_actor: 'actor-1',
        p_blocked: true,
        p_reason: 'blocked reason',
      },
    },
    {
      label: 'addContactNote',
      run: (store) => store.addContactNote('actor-1', CONTACT_ID, 'note body'),
      name: 'add_contact_note',
      params: {
        p_contact_id: CONTACT_ID,
        p_actor: 'actor-1',
        p_body: 'note body',
      },
    },
    {
      label: 'overrideLeadScore',
      run: (store) => store.overrideLeadScore('actor-1', CONTACT_ID, 'lock', 'score reason'),
      name: 'override_lead_score',
      params: {
        p_contact_id: CONTACT_ID,
        p_actor: 'actor-1',
        p_action: 'lock',
        p_reason: 'score reason',
      },
    },
    {
      label: 'eraseContact',
      run: (store) => store.eraseContact('actor-1', CONTACT_ID, 'erase reason'),
      name: 'erase_contact',
      params: {
        p_contact_id: CONTACT_ID,
        p_actor: 'actor-1',
        p_reason: 'erase reason',
      },
    },
    {
      label: 'reviewCall star defaults nulls',
      run: (store) => store.reviewCall('actor-1', CALL_ID, { action: 'star' }),
      name: 'review_call',
      params: {
        p_call_id: CALL_ID,
        p_actor: 'actor-1',
        p_action: 'star',
        p_outcome: null,
        p_transfer_answered: null,
        p_reason: null,
      },
    },
    {
      label: 'reviewCall explicit values',
      run: (store) =>
        store.reviewCall('actor-1', CALL_ID, {
          action: 'correct_outcome',
          outcome: 'spam',
          transfer_answered: false,
          reason: 'review reason',
        }),
      name: 'review_call',
      params: {
        p_call_id: CALL_ID,
        p_actor: 'actor-1',
        p_action: 'correct_outcome',
        p_outcome: 'spam',
        p_transfer_answered: false,
        p_reason: 'review reason',
      },
    },
    {
      label: 'updateTicket',
      run: (store) => store.updateTicket('actor-1', TICKET_ID, { status: 'in_progress' }),
      name: 'update_ticket',
      params: {
        p_ticket_id: TICKET_ID,
        p_actor: 'actor-1',
        p_patch: { status: 'in_progress' },
      },
    },
  ];

  for (const entry of cases) {
    const client = makeFakeRpcClient([{ data: SUCCESS_DATA, error: null }]);
    const store = createSupabaseDashboardStore(client);
    const result = await entry.run(store);
    assert.deepEqual(
      result,
      { ok: true, data: SUCCESS_DATA },
      entry.label,
    );
    assert.equal(client.calls.length, 1, entry.label);
    assert.deepEqual(client.calls[0], { name: entry.name, params: entry.params }, entry.label);
  }
});

test('12. createSupabaseDashboardStore rejects invalid RPC responses without throwing', async () => {
  const invalidResponses = [
    { data: null, error: null },
    { data: {}, error: null },
    { data: { ok: false }, error: null },
    { data: { ok: 'true' }, error: null },
    { data: 'text', error: null },
    { data: 42, error: null },
    { data: [1, 2], error: null },
    { data: { ok: true }, error: { message: 'forbidden_actor' } },
    undefined,
  ];

  for (const response of invalidResponses) {
    const client = makeFakeRpcClient([response]);
    const store = createSupabaseDashboardStore(client);
    const result = await store.updateContact('actor-1', CONTACT_ID, { name: 'x' });
    const expectError =
      response && response.error ? 'forbidden_actor' : 'invalid_rpc_response';
    assert.deepEqual(result, { ok: false, error: expectError }, JSON.stringify(response));
  }
});

test('13. createSupabaseDashboardStore maps known error codes and sanitises unknown/thrown errors', async () => {
  const knownErrors = [
    'forbidden_actor',
    'contact_not_found',
    'call_not_found',
    'ticket_not_found',
    'invalid_payload',
    'invalid_action',
    'invalid_reason',
    'invalid_note',
    'invalid_outcome',
    'invalid_status',
    'invalid_ticket_transition',
    'invalid_ticket_close',
    'call_not_transferred',
  ];

  for (const code of knownErrors) {
    for (const message of [code, `${code}: extra detail`, `prefix ${code} suffix`]) {
      const client = makeFakeRpcClient([{ data: null, error: { code: 'P0001', message } }]);
      const store = createSupabaseDashboardStore(client);
      const result = await store.updateContact('actor-1', CONTACT_ID, { name: 'x' });
      assert.deepEqual(result, { ok: false, error: code }, `${code} :: ${message}`);
    }
  }

  const unknown = await createSupabaseDashboardStore(
    makeFakeRpcClient([
      { data: null, error: { message: 'boom +919000000051 raw-db-secret-value' } },
    ]),
  ).eraseContact('actor-1', CONTACT_ID, 'reason');
  assert.deepEqual(unknown, { ok: false, error: 'rpc_error' });
  assert.ok(!JSON.stringify(unknown).includes('raw-db-secret-value'));
  assert.ok(!JSON.stringify(unknown).includes('+919000000051'));

  const thrown = await createSupabaseDashboardStore(
    makeFakeRpcClient([new Error('transport down +919000000051')]),
  ).reviewCall('actor-1', CALL_ID, { action: 'star' });
  assert.deepEqual(thrown, { ok: false, error: 'store_error' });
});

test('14. shared modules are pure erasable TypeScript with no env, Node/Deno imports, logs or direct table/RPC bypasses', () => {
  const authSource = read('supabase/functions/_shared/dashboard-auth.ts');
  const authSupabaseSource = read('supabase/functions/_shared/dashboard-auth-supabase.ts');
  const storeSource = read('supabase/functions/_shared/dashboard-store-supabase.ts');

  for (const [name, source] of [
    ['dashboard-auth.ts', authSource],
    ['dashboard-auth-supabase.ts', authSupabaseSource],
    ['dashboard-store-supabase.ts', storeSource],
  ]) {
    assert.ok(!source.includes('node:'), `${name} must not import node builtins`);
    assert.ok(!source.includes('process.env'), `${name} must not read process.env`);
    assert.ok(!source.includes('Deno.env'), `${name} must not read Deno.env`);
    assert.ok(!source.includes('Deno.'), `${name} must not use the Deno namespace`);
    assert.ok(!source.includes('fetch('), `${name} must not fetch directly`);
    assert.ok(!source.includes('console.'), `${name} must not log`);
    assert.ok(!/\benum\s+/.test(source), `${name} must not use enum declarations`);
    assert.ok(!/\bnamespace\s+/.test(source), `${name} must not use namespace declarations`);
    assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(source), `${name} must not contain sk_ literals`);
    assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(source), `${name} must not contain whsec_ literals`);
    assert.ok(
      !/Bearer\s+[A-Za-z0-9._-]{10,}/.test(source),
      `${name} must not contain bearer token literals`,
    );
    assert.ok(!source.includes('.env.local'), `${name} must not reference env files`);
    assert.ok(!source.includes('--no-verify-jwt'), `${name} must not contain deploy flags`);
    assert.ok(!source.includes('SUPABASE_SERVICE_ROLE_KEY'), `${name} must not reference service-role env names`);
  }

  assert.match(
    authSource,
    /import\s*\{\s*sanitiseErrorText\s*\}\s*from\s*'\.\/webhook-processor\.ts'/,
    'dashboard-auth.ts must import sanitiseErrorText from webhook-processor.ts',
  );
  assert.ok(!authSource.includes('.from('), 'dashboard-auth.ts must not access tables');
  assert.ok(!authSource.includes('.rpc('), 'dashboard-auth.ts must not call RPCs');
  for (const needle of [
    'export type DashboardRole',
    'export interface DashboardProfile',
    'export interface DashboardAuthAdapter',
    'MAX_DASHBOARD_BODY_BYTES = 65536',
    'export function jsonResponse',
    'export async function authenticateDashboardRequest',
    'export async function readJsonBody',
    'export function methodNotAllowed',
    'export function mapRpcErrorToResponse',
    'export function mapStoreFailure',
    'ROLE_CAPABILITIES',
    'export function hasDashboardCapability',
  ]) {
    assert.ok(authSource.includes(needle), `dashboard-auth.ts must export/contain: ${needle}`);
  }

  assert.equal(
    (authSupabaseSource.match(/\.from\(/g) ?? []).length,
    1,
    'dashboard-auth-supabase.ts must use exactly one table query',
  );
  assert.ok(authSupabaseSource.includes(".from('profiles')"), 'auth adapter reads profiles only');
  assert.ok(!authSupabaseSource.includes('.rpc('), 'auth adapter must not call RPCs');
  assert.ok(!authSupabaseSource.includes('.insert('));
  assert.ok(!authSupabaseSource.includes('.update('));
  assert.ok(!authSupabaseSource.includes('.delete('));
  assert.ok(!authSupabaseSource.includes('.upsert('));
  assert.ok(authSupabaseSource.includes('createSupabaseDashboardAuth'));
  assert.ok(authSupabaseSource.includes('getUser(token)'));
  assert.ok(authSupabaseSource.includes('maybeSingle()'));
  assert.ok(authSupabaseSource.includes("'id, role, active, full_name'"));
  assert.match(
    authSupabaseSource,
    /import\s+type\s*\{\s*DashboardAuthAdapter,\s*DashboardProfile\s*\}\s*from\s*'\.\/dashboard-auth\.ts'/,
  );

  assert.ok(!storeSource.includes('.from('), 'store adapter must not use direct table access');
  assert.ok(!storeSource.includes('.insert('));
  assert.ok(!storeSource.includes('.update('));
  assert.ok(!storeSource.includes('.delete('));
  assert.ok(!storeSource.includes('.upsert('));
  assert.equal(
    (storeSource.match(/client\.rpc\(/g) ?? []).length,
    1,
    'store adapter must route all RPCs through one helper',
  );
  assert.ok(storeSource.includes('createSupabaseDashboardStore'));
  for (const rpcName of [
    'update_contact',
    'set_contact_block',
    'add_contact_note',
    'override_lead_score',
    'erase_contact',
    'review_call',
    'update_ticket',
  ]) {
    assert.ok(storeSource.includes(`'${rpcName}'`), `store adapter must call ${rpcName}`);
  }
  for (const paramKey of [
    'p_contact_id',
    'p_actor',
    'p_patch',
    'p_blocked',
    'p_reason',
    'p_body',
    'p_action',
    'p_call_id',
    'p_outcome',
    'p_transfer_answered',
    'p_ticket_id',
  ]) {
    assert.ok(storeSource.includes(paramKey), `store adapter must send ${paramKey}`);
  }
  for (const code of [
    'forbidden_actor',
    'contact_not_found',
    'call_not_found',
    'ticket_not_found',
    'invalid_payload',
    'invalid_action',
    'invalid_reason',
    'invalid_note',
    'invalid_outcome',
    'invalid_status',
    'invalid_ticket_transition',
    'invalid_ticket_close',
    'call_not_transferred',
    'rpc_error',
    'invalid_rpc_response',
    'store_error',
  ]) {
    assert.ok(storeSource.includes(`'${code}'`), `store adapter must map ${code}`);
  }
});

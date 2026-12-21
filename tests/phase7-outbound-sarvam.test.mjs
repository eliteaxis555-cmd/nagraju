// Zero-dependency tests for the Phase 7 Sarvam instant-outbound module and
// outbound-config store adapter (FOLLOW-07, FOLLOW-08, AGENT-16, PRIV-04,
// WALLET-02, T-7-09, T-7-10).
// Run with: node --test tests/phase7-outbound-sarvam.test.mjs
//
// Fake fetch/sleep/client only; no network, database, credentials or env reads.
// Synthetic phones (`+9190000000xx`), keys and ids only.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  OUTBOUNDS_PATH_PREFIX,
  outboundsPath,
  buildOutboundBody,
  buildCallbackAgentVariables,
  parseOutboundResponse,
  createSarvamOutboundPort,
} from '../supabase/functions/_shared/outbound-sarvam.ts';
import { createSupabaseOutboundConfigStore } from '../supabase/functions/_shared/outbound-store-supabase.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const TEST_KEY = 'synthetic-sarvam-outbound-key-0001';
const AGENT_PHONE = '+919000000011';
const USER_PHONE = '+919000000012';
const CALLER_NAME = 'Synthetic Caller';
const PREVIOUS_SUMMARY = 'Synthetic previous call summary';
const TICKET_SUMMARY = 'Synthetic ticket summary';
const REQUEST_TEXT = 'Synthetic callback time text';
const CSV_SETTINGS_COLUMNS =
  'sarvam_org_id,sarvam_workspace_id,connection_id,outbound_agent_number,deployment_app_version,callback_auto_enabled,callback_start,callback_end,callback_days,callback_max_attempts,callback_gap_minutes,callback_max_days_ahead,max_parallel_instant';

function deepFreeze(value) {
  if (value === null || typeof value !== 'object') return value;
  for (const key of Object.keys(value)) deepFreeze(value[key]);
  return Object.freeze(value);
}

function makeFakeFetch(responses) {
  const calls = [];
  let index = 0;
  const fetchImpl = async (url, init) => {
    calls.push({
      url,
      method: init ? init.method : null,
      headers: init && init.headers ? { ...init.headers } : {},
      body: init ? init.body : undefined,
      hasBody: init ? 'body' in init : false,
    });
    const entry =
      typeof responses === 'function'
        ? responses(index, url, init)
        : responses[Math.min(index, responses.length - 1)];
    index += 1;
    if (typeof entry === 'function') return entry(url, init);
    if (entry instanceof Error) throw entry;
    const status = entry && typeof entry.status === 'number' ? entry.status : 200;
    const body = entry ? entry.body : null;
    return {
      status,
      ok: status >= 200 && status < 300,
      headers: entry && entry.headers ? entry.headers : {},
      text: async () =>
        typeof body === 'string' ? body : JSON.stringify(body === undefined ? {} : body),
    };
  };
  return { fetchImpl, calls };
}

function makeSleepRecorder() {
  const delays = [];
  return {
    delays,
    sleep: async (ms) => {
      delays.push(ms);
    },
  };
}

async function withCapturedLogs(fn) {
  const lines = [];
  const originals = {
    log: console.log,
    warn: console.warn,
    error: console.error,
    info: console.info,
    debug: console.debug,
  };
  const capture = (...args) => {
    lines.push(args.map((arg) => (typeof arg === 'string' ? arg : String(arg))).join(' '));
  };
  console.log = capture;
  console.warn = capture;
  console.error = capture;
  console.info = capture;
  console.debug = capture;
  try {
    const value = await fn(lines);
    return { value, lines };
  } finally {
    console.log = originals.log;
    console.warn = originals.warn;
    console.error = originals.error;
    console.info = originals.info;
    console.debug = originals.debug;
  }
}

function makeValidVariables() {
  return deepFreeze({ caller_name: CALLER_NAME, call_type: 'callback' });
}

function makeValidInput(overrides = {}) {
  return {
    orgId: 'org one',
    workspaceId: 'ws/two',
    appId: 'synthetic-app',
    appVersion: 3,
    connectionId: 'synthetic-connection',
    agentPhoneNumber: AGENT_PHONE,
    userPhoneNumber: USER_PHONE,
    agentVariables: makeValidVariables(),
    ...overrides,
  };
}

function makeFakeClient(config = {}) {
  const calls = [];
  const tables = config.tables || {};

  function makeBuilder(table) {
    const tableConfig = tables[table] || {};
    const builder = {
      select(columns, options) {
        const record = { op: 'select', table, columns };
        if (options !== undefined) record.options = options;
        calls.push(record);
        return builder;
      },
      eq(column, value) {
        calls.push({ op: 'eq', table, column, value });
        return builder;
      },
      order(column, options) {
        calls.push({ op: 'order', table, column, options });
        return builder;
      },
      limit(count) {
        calls.push({ op: 'limit', table, count });
        return builder;
      },
      async maybeSingle() {
        calls.push({ op: 'maybeSingle', table });
        if (tableConfig.singleThrows) throw new Error('synthetic single failure');
        const entry =
          typeof tableConfig.single === 'function'
            ? tableConfig.single()
            : tableConfig.single;
        if (entry === undefined) return { data: null, error: null };
        return entry;
      },
    };
    return builder;
  }

  return {
    calls,
    from(table) {
      calls.push({ op: 'from', table });
      if (config.fromThrows) throw new Error('synthetic from failure');
      return makeBuilder(table);
    },
  };
}

// ---------------------------------------------------------------------------
// Pure payload builders
// ---------------------------------------------------------------------------

test('1. outbounds path prefix, encoding and null handling; parity with sarvam.test.ts fixture', () => {
  assert.equal(OUTBOUNDS_PATH_PREFIX, '/api/outbounds/v1/orgs');
  const fixture = read('supabase/functions/_shared/sarvam.test.ts');
  assert.ok(fixture.includes('/api/outbounds/v1/orgs/o/workspaces/w/outbounds'));
  assert.equal(outboundsPath('o', 'w'), '/api/outbounds/v1/orgs/o/workspaces/w/outbounds');
  assert.equal(
    outboundsPath('  org one  ', ' ws/two '),
    '/api/outbounds/v1/orgs/org%20one/workspaces/ws%2Ftwo/outbounds',
  );

  for (const bad of [null, undefined, '', '   ', 5, {}, [], true]) {
    assert.equal(outboundsPath(bad, 'w'), null, `org=${JSON.stringify(bad)}`);
    assert.equal(outboundsPath('o', bad), null, `workspace=${JSON.stringify(bad)}`);
  }
});

test('2. buildOutboundBody emits exact S8 keys, no webhook_config and never mutates inputs', () => {
  const input = deepFreeze({
    appId: '  synthetic-app  ',
    appVersion: 4,
    connectionId: '  synthetic-connection  ',
    agentPhoneNumber: ' ' + AGENT_PHONE + ' ',
    userPhoneNumber: ' ' + USER_PHONE + ' ',
    agentVariables: { caller_name: CALLER_NAME, call_type: 'callback' },
  });
  const body = buildOutboundBody(input);
  assert.deepEqual(body, {
    app_config: {
      app_id: 'synthetic-app',
      app_version: 4,
      connection_config: {
        connection_id: 'synthetic-connection',
        agent_phone_number: AGENT_PHONE,
      },
      agent_variables: { caller_name: CALLER_NAME, call_type: 'callback' },
    },
    user_config: { user_phone_number: USER_PHONE },
  });
  assert.deepEqual(Object.keys(body), ['app_config', 'user_config']);
  assert.deepEqual(Object.keys(body.app_config), [
    'app_id',
    'app_version',
    'connection_config',
    'agent_variables',
  ]);
  assert.deepEqual(Object.keys(body.app_config.connection_config), [
    'connection_id',
    'agent_phone_number',
  ]);
  assert.deepEqual(Object.keys(body.user_config), ['user_phone_number']);
  assert.equal('webhook_config' in body, false);
  assert.equal('webhook_config' in body.app_config, false);
  assert.equal(JSON.stringify(body).includes('webhook'), false);
  assert.equal(JSON.stringify(body).includes('url'), false);
  assert.notEqual(body.app_config.agent_variables, input.agentVariables);

  const stack = read('.planning/research/STACK.md');
  for (const key of [
    'app_config',
    'app_id',
    'app_version',
    'connection_config',
    'connection_id',
    'agent_phone_number',
    'agent_variables',
    'user_config',
    'user_phone_number',
  ]) {
    assert.ok(stack.includes(key), `STACK S8 parity missing ${key}`);
  }

  // empty plain variables object is valid
  const emptyVars = buildOutboundBody({
    appId: 'a',
    appVersion: 1,
    connectionId: 'c',
    agentPhoneNumber: '+919000000011',
    userPhoneNumber: '+919000000012',
    agentVariables: {},
  });
  assert.deepEqual(emptyVars.app_config.agent_variables, {});
});

test('3. buildOutboundBody rejects invalid fields and non-string variable values', () => {
  const base = {
    appId: 'synthetic-app',
    appVersion: 3,
    connectionId: 'synthetic-connection',
    agentPhoneNumber: AGENT_PHONE,
    userPhoneNumber: USER_PHONE,
    agentVariables: { caller_name: CALLER_NAME },
  };
  const invalids = [
    null,
    undefined,
    [],
    'text',
    { ...base, appId: '' },
    { ...base, appId: '   ' },
    { ...base, appId: 5 },
    { ...base, connectionId: '' },
    { ...base, connectionId: null },
    { ...base, appVersion: 0 },
    { ...base, appVersion: -1 },
    { ...base, appVersion: 1.5 },
    { ...base, appVersion: '3' },
    { ...base, appVersion: null },
    { ...base, appVersion: Number.NaN },
    { ...base, appVersion: Number.POSITIVE_INFINITY },
    { ...base, agentPhoneNumber: '919000000011' },
    { ...base, agentPhoneNumber: '+91 9000000011' },
    { ...base, agentPhoneNumber: '+' + '0'.repeat(10) },
    { ...base, agentPhoneNumber: '+1234567' },
    { ...base, agentPhoneNumber: '+1234567890123456' },
    { ...base, userPhoneNumber: '' },
    { ...base, userPhoneNumber: 919000000012 },
    { ...base, agentVariables: undefined },
    { ...base, agentVariables: null },
    { ...base, agentVariables: [] },
    { ...base, agentVariables: 'x' },
    { ...base, agentVariables: { caller_name: 5 } },
    { ...base, agentVariables: { caller_name: null } },
    { ...base, agentVariables: { caller_name: 'ok', bad: {} } },
  ];
  for (const input of invalids) {
    assert.equal(buildOutboundBody(input), null, `expected null for ${JSON.stringify(input)}`);
  }

  // E.164 boundaries: 8..15 digits after '+' with a leading 1-9.
  for (const validPhone of ['+9190000000a'.replace('a', '1'), '+12345678', '+' + '9'.repeat(15)]) {
    const built = buildOutboundBody({
      ...base,
      agentPhoneNumber: validPhone,
      userPhoneNumber: validPhone,
    });
    assert.notEqual(built, null, `expected valid phone ${validPhone}`);
  }
  assert.equal(
    buildOutboundBody({ ...base, agentPhoneNumber: '+9190000000a' }),
    null,
  );
});

test('4. buildCallbackAgentVariables returns exactly five keys, trims/collapses/caps and falls back to source summary', () => {
  const input = deepFreeze({
    callerName: '  Synthetic \n  Caller  ',
    previousSummary: '  previous   summary\nline ',
    requestedText: '  tomorrow\t 5 pm  ',
    ticketSummary: '  ticket   reason  ',
    sourceCallSummary: 'source reason ignored',
  });
  const vars = buildCallbackAgentVariables(input);
  assert.deepEqual(Object.keys(vars), [
    'caller_name',
    'previous_summary',
    'callback_time_text',
    'call_type',
    'ticket_reason',
  ]);
  assert.deepEqual(vars, {
    caller_name: 'Synthetic Caller',
    previous_summary: 'previous summary line',
    callback_time_text: 'tomorrow 5 pm',
    call_type: 'callback',
    ticket_reason: 'ticket reason',
  });

  // Fallback to source call summary when ticket summary blank/missing/non-string.
  for (const ticketSummary of ['', '   ', null, undefined, 7]) {
    assert.deepEqual(
      buildCallbackAgentVariables({
        callerName: 'x',
        previousSummary: 'y',
        requestedText: 'z',
        ticketSummary,
        sourceCallSummary: '  source   summary ',
      }),
      {
        caller_name: 'x',
        previous_summary: 'y',
        callback_time_text: 'z',
        call_type: 'callback',
        ticket_reason: 'source summary',
      },
    );
  }
  // Both missing -> empty string; all five keys always present.
  assert.deepEqual(buildCallbackAgentVariables({}), {
    caller_name: '',
    previous_summary: '',
    callback_time_text: '',
    call_type: 'callback',
    ticket_reason: '',
  });
  assert.deepEqual(buildCallbackAgentVariables(null), {
    caller_name: '',
    previous_summary: '',
    callback_time_text: '',
    call_type: 'callback',
    ticket_reason: '',
  });

  // Caps: caller_name 120, previous_summary 500, callback_time_text 200, ticket_reason 500.
  const capped = buildCallbackAgentVariables({
    callerName: 'a'.repeat(200),
    previousSummary: 'b'.repeat(700),
    requestedText: 'c'.repeat(300),
    ticketSummary: 'd'.repeat(800),
    sourceCallSummary: 'e'.repeat(900),
  });
  assert.equal(capped.caller_name.length, 120);
  assert.equal(capped.previous_summary.length, 500);
  assert.equal(capped.callback_time_text.length, 200);
  assert.equal(capped.ticket_reason.length, 500);
  const fallbackCapped = buildCallbackAgentVariables({
    ticketSummary: '   ',
    sourceCallSummary: 'e'.repeat(900),
  });
  assert.equal(fallbackCapped.ticket_reason.length, 500);
  assert.ok(fallbackCapped.ticket_reason.startsWith('eeee'));
});

test('5. parseOutboundResponse reads only trimmed attempt_id from a plain object', () => {
  assert.equal(
    parseOutboundResponse({ attempt_id: '  synthetic-attempt-1  ', id: 'ignored', attemptId: 'ignored' }),
    'synthetic-attempt-1',
  );
  for (const raw of [
    null,
    undefined,
    'text',
    42,
    [],
    {},
    { id: 'synthetic-attempt-1' },
    { attemptId: 'synthetic-attempt-1' },
    { attempt_id: '' },
    { attempt_id: '   ' },
    { attempt_id: 5 },
    { attempt_id: null },
    { attempt_id: {} },
  ]) {
    assert.equal(parseOutboundResponse(raw), null, `expected null for ${JSON.stringify(raw)}`);
  }
});

// ---------------------------------------------------------------------------
// Outbound provider port
// ---------------------------------------------------------------------------

test('6. port unavailable returns provider_not_configured with zero fetch calls', async () => {
  for (const apiKey of ['', '   ', undefined, null, 42]) {
    const { fetchImpl, calls } = makeFakeFetch([{ status: 200, body: { attempt_id: 'a' } }]);
    const port = createSarvamOutboundPort({ apiKey, fetchImpl });
    assert.equal(port.available, false, `apiKey=${JSON.stringify(apiKey)}`);
    assert.deepEqual(await port.placeCallback(makeValidInput()), {
      ok: false,
      error: 'provider_not_configured',
    });
    assert.equal(calls.length, 0);
  }
  const validPort = createSarvamOutboundPort({ apiKey: TEST_KEY });
  assert.equal(validPort.available, true);
});

test('7. port invalid input returns invalid_request with zero fetch calls', async () => {
  const invalids = [
    null,
    undefined,
    [],
    'text',
    makeValidInput({ orgId: '' }),
    makeValidInput({ orgId: '   ' }),
    makeValidInput({ workspaceId: '' }),
    makeValidInput({ workspaceId: 5 }),
    makeValidInput({ appId: '   ' }),
    makeValidInput({ appVersion: 0 }),
    makeValidInput({ appVersion: '3' }),
    makeValidInput({ connectionId: '' }),
    makeValidInput({ agentPhoneNumber: '9000000011' }),
    makeValidInput({ userPhoneNumber: '+91 9000000012' }),
    makeValidInput({ agentVariables: [] }),
    makeValidInput({ agentVariables: { x: 1 } }),
    makeValidInput({ agentVariables: undefined }),
  ];
  for (const input of invalids) {
    const { fetchImpl, calls } = makeFakeFetch([{ status: 200, body: { attempt_id: 'a' } }]);
    const { sleep, delays } = makeSleepRecorder();
    const port = createSarvamOutboundPort({ apiKey: TEST_KEY, fetchImpl, sleep });
    assert.deepEqual(
      await port.placeCallback(input),
      { ok: false, error: 'invalid_request' },
      `expected invalid_request for ${JSON.stringify(input)}`,
    );
    assert.equal(calls.length, 0);
    assert.deepEqual(delays, []);
  }
});

test('8. port success sends one POST with X-API-Key, exact body and returns allowlisted attempt id', async () => {
  const { fetchImpl, calls } = makeFakeFetch([
    {
      status: 200,
      body: {
        attempt_id: '  synthetic-attempt/1  ',
        id: 'ignored-id',
        user_contact: USER_PHONE,
        transcript: 'synthetic secret transcript',
        raw_extra: TEST_KEY,
      },
    },
  ]);
  const { sleep, delays } = makeSleepRecorder();
  const port = createSarvamOutboundPort({ apiKey: TEST_KEY, fetchImpl, sleep });
  const input = makeValidInput();
  const result = await port.placeCallback(input);

  assert.deepEqual(result, { ok: true, attempt_id: 'synthetic-attempt/1' });
  assert.deepEqual(Object.keys(result), ['ok', 'attempt_id']);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, 'POST');
  assert.equal(
    calls[0].url,
    'https://apps.sarvam.ai/api/outbounds/v1/orgs/org%20one/workspaces/ws%2Ftwo/outbounds',
  );
  assert.equal(calls[0].headers['X-API-Key'], TEST_KEY);
  assert.equal(calls[0].headers['Content-Type'], 'application/json');
  assert.deepEqual(JSON.parse(calls[0].body), buildOutboundBody(input));
  assert.equal(calls[0].body.includes('webhook_config'), false);
  assert.deepEqual(delays, []);

  const serialized = JSON.stringify(result);
  for (const forbidden of [
    TEST_KEY,
    AGENT_PHONE,
    USER_PHONE,
    '9000000011',
    '9000000012',
    'synthetic secret transcript',
    'ignored-id',
  ]) {
    assert.ok(!serialized.includes(forbidden), `result leaked ${forbidden}`);
  }
});

test('9. port POST 500 and 429 never retry (single attempt) and errors/logs leak no key or PII', async () => {
  for (const status of [500, 429]) {
    const { fetchImpl, calls } = makeFakeFetch([
      {
        status,
        headers: { 'Retry-After': '1' },
        body: {
          error: 'raw provider error ' + TEST_KEY,
          user_contact: USER_PHONE,
          transcript: 'synthetic transcript secret',
        },
      },
      { status: 200, body: { attempt_id: 'would-be-second-attempt' } },
    ]);
    const { sleep, delays } = makeSleepRecorder();
    const port = createSarvamOutboundPort({ apiKey: TEST_KEY, fetchImpl, sleep });

    const run = await withCapturedLogs(async () => port.placeCallback(makeValidInput()));
    assert.deepEqual(run.value, { ok: false, error: 'provider_error' });
    assert.equal(calls.length, 1, `POST ${status} must be a single attempt`);
    assert.deepEqual(delays, []);
    for (const line of run.lines) {
      for (const forbidden of [
        TEST_KEY,
        AGENT_PHONE,
        USER_PHONE,
        '9000000011',
        '9000000012',
        CALLER_NAME,
        'synthetic transcript secret',
        'raw provider error',
      ]) {
        assert.ok(!line.includes(forbidden), `log leaked ${forbidden}`);
      }
    }
  }
});

test('10. port maps missing attempt_id, invalid JSON, thrown fetch and timeout to provider_error', async () => {
  // 200 without a usable attempt_id -> provider_error, never invented id
  for (const body of [
    { id: 'ignored' },
    { attempt_id: '' },
    { attempt_id: 42 },
    'not json',
    null,
  ]) {
    const { fetchImpl, calls } = makeFakeFetch([{ status: 200, body }]);
    const { sleep } = makeSleepRecorder();
    const port = createSarvamOutboundPort({ apiKey: TEST_KEY, fetchImpl, sleep });
    assert.deepEqual(await port.placeCallback(makeValidInput()), {
      ok: false,
      error: 'provider_error',
    });
    assert.equal(calls.length, 1);
  }

  // network throw -> provider_error, single attempt
  {
    const { fetchImpl, calls } = makeFakeFetch([new Error('synthetic socket closed')]);
    const { sleep, delays } = makeSleepRecorder();
    const port = createSarvamOutboundPort({ apiKey: TEST_KEY, fetchImpl, sleep });
    const run = await withCapturedLogs(async () => port.placeCallback(makeValidInput()));
    assert.deepEqual(run.value, { ok: false, error: 'provider_error' });
    assert.equal(calls.length, 1);
    assert.deepEqual(delays, []);
    for (const line of run.lines) {
      assert.ok(!line.includes(TEST_KEY));
      assert.ok(!line.includes('synthetic socket closed'));
      assert.ok(!line.includes('9000000012'));
    }
  }

  // timeout via abort -> provider_error, single attempt
  {
    const signals = [];
    const calls = [];
    const hangingFetch = (url, init) => {
      calls.push({ url, init });
      signals.push(init.signal);
      return new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () => reject(new Error('aborted')));
      });
    };
    const { sleep, delays } = makeSleepRecorder();
    const port = createSarvamOutboundPort({
      apiKey: TEST_KEY,
      fetchImpl: hangingFetch,
      sleep,
      timeoutMs: 10,
    });
    const run = await withCapturedLogs(async () => port.placeCallback(makeValidInput()));
    assert.deepEqual(run.value, { ok: false, error: 'provider_error' });
    assert.equal(calls.length, 1);
    assert.equal(signals.length, 1);
    assert.equal(signals[0].aborted, true);
    assert.deepEqual(delays, []);
    for (const line of run.lines) {
      assert.ok(!line.includes(TEST_KEY));
      assert.ok(!line.includes('9000000012'));
    }
  }
});

// ---------------------------------------------------------------------------
// Outbound config store adapter
// ---------------------------------------------------------------------------

const SETTINGS_ROW = {
  sarvam_org_id: '  synthetic-org  ',
  sarvam_workspace_id: '  synthetic-workspace  ',
  connection_id: '  synthetic-connection  ',
  outbound_agent_number: ' ' + AGENT_PHONE + ' ',
  deployment_app_version: 2,
  callback_auto_enabled: true,
  callback_start: ' 09:00:00 ',
  callback_end: '18:00:00',
  callback_days: [1, 2, 3],
  callback_max_attempts: 3,
  callback_gap_minutes: 30,
  callback_max_days_ahead: 7,
  max_parallel_instant: 2,
  provider_cost: 'must-not-be-selected',
};

test('11. outbound config store selects exact allowlisted columns/order and returns configured config', async () => {
  const client = makeFakeClient({
    tables: {
      settings: { single: { data: SETTINGS_ROW, error: null } },
      agents: {
        single: { data: { sarvam_app_id: '  synthetic-app  ', app_version: 5 }, error: null },
      },
    },
  });
  const store = createSupabaseOutboundConfigStore(client);
  const result = await store.getOutboundConfig();

  assert.deepEqual(result, {
    ok: true,
    configured: true,
    config: {
      orgId: 'synthetic-org',
      workspaceId: 'synthetic-workspace',
      appId: 'synthetic-app',
      appVersion: 5,
      connectionId: 'synthetic-connection',
      agentPhoneNumber: AGENT_PHONE,
      callbackAutoEnabled: true,
      callbackStart: '09:00:00',
      callbackEnd: '18:00:00',
      callbackDays: [1, 2, 3],
      callbackMaxAttempts: 3,
      callbackGapMinutes: 30,
      callbackMaxDaysAhead: 7,
      maxParallelInstant: 2,
    },
  });
  assert.deepEqual(Object.keys(result.config), [
    'orgId',
    'workspaceId',
    'appId',
    'appVersion',
    'connectionId',
    'agentPhoneNumber',
    'callbackAutoEnabled',
    'callbackStart',
    'callbackEnd',
    'callbackDays',
    'callbackMaxAttempts',
    'callbackGapMinutes',
    'callbackMaxDaysAhead',
    'maxParallelInstant',
  ]);
  assert.deepEqual(client.calls, [
    { op: 'from', table: 'settings' },
    { op: 'select', table: 'settings', columns: CSV_SETTINGS_COLUMNS },
    { op: 'eq', table: 'settings', column: 'id', value: 1 },
    { op: 'maybeSingle', table: 'settings' },
    { op: 'from', table: 'agents' },
    { op: 'select', table: 'agents', columns: 'sarvam_app_id, app_version' },
    { op: 'order', table: 'agents', column: 'app_version', options: { ascending: false, nullsFirst: false } },
    { op: 'limit', table: 'agents', count: 1 },
    { op: 'maybeSingle', table: 'agents' },
  ]);
  assert.ok(!JSON.stringify(result).includes('provider_cost'));
});

test('12. outbound config store falls back to deployment_app_version and reports missing provider field names only', async () => {
  for (const agentVersion of [undefined, null, 0, -1, 1.5, 'abc']) {
    const client = makeFakeClient({
      tables: {
        settings: { single: { data: SETTINGS_ROW, error: null } },
        agents: {
          single: { data: { sarvam_app_id: 'synthetic-app', app_version: agentVersion }, error: null },
        },
      },
    });
    const result = await createSupabaseOutboundConfigStore(client).getOutboundConfig();
    assert.equal(result.ok, true);
    assert.equal(result.configured, true);
    assert.equal(result.config.appVersion, 2, `fallback for ${JSON.stringify(agentVersion)}`);
  }

  // String positive integer is accepted too.
  {
    const client = makeFakeClient({
      tables: {
        settings: { single: { data: SETTINGS_ROW, error: null } },
        agents: { single: { data: { sarvam_app_id: 'synthetic-app', app_version: '6' }, error: null } },
      },
    });
    const result = await createSupabaseOutboundConfigStore(client).getOutboundConfig();
    assert.equal(result.configured, true);
    assert.equal(result.config.appVersion, 6);
  }

  // Missing provider fields report field names only, deterministic order.
  {
    const client = makeFakeClient({
      tables: {
        settings: {
          single: {
            data: {
              sarvam_org_id: '',
              sarvam_workspace_id: null,
              connection_id: '   ',
              outbound_agent_number: null,
              deployment_app_version: null,
            },
            error: null,
          },
        },
        agents: { single: { data: null, error: null } },
      },
    });
    const result = await createSupabaseOutboundConfigStore(client).getOutboundConfig();
    assert.deepEqual(result, {
      ok: true,
      configured: false,
      missing: ['orgId', 'workspaceId', 'connectionId', 'agentPhoneNumber', 'appId', 'appVersion'],
    });
    assert.deepEqual(Object.keys(result), ['ok', 'configured', 'missing']);
    for (const value of result.missing) {
      assert.equal(typeof value, 'string');
    }
  }

  // Each single missing field yields just that field name.
  const singleCases = [
    [{ ...SETTINGS_ROW, sarvam_org_id: '   ' }, { sarvam_app_id: 'synthetic-app', app_version: 5 }, 'orgId'],
    [{ ...SETTINGS_ROW, sarvam_workspace_id: null }, { sarvam_app_id: 'synthetic-app', app_version: 5 }, 'workspaceId'],
    [{ ...SETTINGS_ROW, connection_id: '' }, { sarvam_app_id: 'synthetic-app', app_version: 5 }, 'connectionId'],
    [{ ...SETTINGS_ROW, outbound_agent_number: '  ' }, { sarvam_app_id: 'synthetic-app', app_version: 5 }, 'agentPhoneNumber'],
    [{ ...SETTINGS_ROW, deployment_app_version: 2 }, { sarvam_app_id: '   ', app_version: 5 }, 'appId'],
    [{ ...SETTINGS_ROW, deployment_app_version: 0 }, { sarvam_app_id: 'synthetic-app', app_version: null }, 'appVersion'],
  ];
  for (const [settingsRow, agentRow, missingName] of singleCases) {
    const client = makeFakeClient({
      tables: {
        settings: { single: { data: settingsRow, error: null } },
        agents: { single: { data: agentRow, error: null } },
      },
    });
    const result = await createSupabaseOutboundConfigStore(client).getOutboundConfig();
    assert.deepEqual(result, { ok: true, configured: false, missing: [missingName] });
    const serialized = JSON.stringify(result);
    assert.ok(!serialized.includes(AGENT_PHONE));
    assert.ok(!serialized.includes('synthetic-org'));
    assert.ok(!serialized.includes('synthetic-workspace'));
  }
});

test('13. outbound config store maps query errors, missing settings row and throws to store_error without raw text', async () => {
  const errorCases = [
    {
      tables: {
        settings: { single: { data: null, error: { message: 'secret db failure' } } },
        agents: { single: { data: null, error: null } },
      },
    },
    {
      tables: {
        settings: { single: { data: SETTINGS_ROW, error: null } },
        agents: { single: { data: null, error: { message: 'secret agents failure' } } },
      },
    },
    {
      tables: {
        settings: { single: { data: SETTINGS_ROW, error: null } },
        agents: { singleThrows: true },
      },
    },
    {
      tables: {
        settings: { single: { data: null, error: null } },
        agents: { single: { data: null, error: null } },
      },
    },
    {
      tables: {
        settings: { single: { data: 'not-a-row', error: null } },
        agents: { single: { data: null, error: null } },
      },
    },
  ];
  for (const config of errorCases) {
    const result = await createSupabaseOutboundConfigStore(makeFakeClient(config)).getOutboundConfig();
    assert.deepEqual(result, { ok: false, error: 'store_error' });
  }
  const fromThrow = await createSupabaseOutboundConfigStore(
    makeFakeClient({ fromThrows: true }),
  ).getOutboundConfig();
  assert.deepEqual(fromThrow, { ok: false, error: 'store_error' });
});

// ---------------------------------------------------------------------------
// Static purity scans
// ---------------------------------------------------------------------------

test('14. outbound-sarvam.ts is pure erasable TS using shared sarvamRequest with no retry flag/logging/env', () => {
  const src = read('supabase/functions/_shared/outbound-sarvam.ts');
  assert.ok(src.includes("from './sarvam.ts'"));
  assert.ok(src.includes('sarvamRequest'));
  for (const forbidden of [
    'node:',
    'process.env',
    'Deno.env',
    'fetch(',
    'console.',
    'enum ',
    'namespace ',
    'idempotent',
  ]) {
    assert.ok(!src.includes(forbidden), `outbound-sarvam.ts must not contain ${forbidden}`);
  }
  assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(src));
  assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(src));
  assert.ok(!/Bearer\s+[A-Za-z0-9._-]{10,}/.test(src));
});

test('15. outbound-store-supabase.ts is pure injected-client with no writes/logging/env/secrets', () => {
  const src = read('supabase/functions/_shared/outbound-store-supabase.ts');
  assert.ok(src.includes('createSupabaseOutboundConfigStore'));
  assert.ok(src.includes('getOutboundConfig'));
  for (const forbidden of [
    'node:',
    'process.env',
    'Deno.env',
    'fetch(',
    'console.',
    'enum ',
    'namespace ',
    '.insert(',
    '.update(',
    '.upsert(',
    '.delete(',
    '.rpc(',
  ]) {
    assert.ok(!src.includes(forbidden), `outbound-store-supabase.ts must not contain ${forbidden}`);
  }
  assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(src));
  assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(src));
  assert.ok(!/Bearer\s+[A-Za-z0-9._-]{10,}/.test(src));
});

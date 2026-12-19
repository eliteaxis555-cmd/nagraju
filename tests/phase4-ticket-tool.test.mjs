// Zero-dependency tests for the Phase 4 live create_ticket contract and HTTP
// handler (LIVE-01, LIVE-02, LIVE-04, LIVE-06, OPS-05, TICKET-02).
// Run with: node --test tests/phase4-ticket-tool.test.mjs
//
// Mock stores only; no network, database, credentials or env file reads.
// Fixture secrets/phones are synthetic test literals.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CALM_FAILURE_REPLY,
  LITE_TICKET_REPLY,
  TOOL_NAME,
  TOOL_TIMEOUT_MS,
  computeArgsDigest,
  normaliseTicketArguments,
  stableStringify,
} from '../supabase/functions/_shared/tool-request.ts';
import { createTicketToolHandler } from '../supabase/functions/_shared/live-tool-handler.ts';
import { ticketPriority } from '../supabase/functions/_shared/ticket-rules.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const TOOL_SECRET = 'synthetic_tool_secret_for_tests_only';
const TEST_PHONE = '+919000000001';
const TEST_PHONE_DIGITS = '9000000001';
const TEST_NAME = 'Synthetic Caller';
const TEST_SUMMARY = 'Synthetic ticket summary for tests';
const TICKET_ID = '11111111-1111-4111-8111-111111111111';

function validBody(overrides = {}) {
  return {
    interaction_id: '20261218/synthetic-tool-1',
    caller_number: TEST_PHONE,
    ticket_type: 'estimate_request',
    summary: TEST_SUMMARY,
    customer_name: TEST_NAME,
    call_intent: 'house_construction',
    urgency: 'normal',
    sentiment: 'neutral',
    ...overrides,
  };
}

function deepFreeze(value) {
  if (value === null || typeof value !== 'object') return value;
  for (const key of Object.keys(value)) deepFreeze(value[key]);
  return Object.freeze(value);
}

function makeStore(overrides = {}) {
  const calls = [];
  const defaults = {
    applyTicketTool: async () => ({
      ok: true,
      ticket_id: TICKET_ID,
      ticket_number: 'T-0007',
      reply: 'T-0007',
      duplicate: false,
    }),
    getCallerContextBundle: async () => ({ contact: null }),
  };
  const store = {};
  for (const method of Object.keys(defaults)) {
    const impl = overrides[method] ?? defaults[method];
    store[method] = async (...args) => {
      calls.push({ method, args });
      return impl(...args);
    };
  }
  return { store, calls };
}

function makeHandler(store, overrides = {}) {
  return createTicketToolHandler({
    store,
    toolSecret: TOOL_SECRET,
    mode: 'on',
    ...overrides,
  });
}

function toolRequest({ body, method = 'POST', secret = TOOL_SECRET } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (secret !== null && secret !== undefined) {
    headers['x-tool-secret'] = secret;
  }
  const sendBody =
    method === 'GET' || method === 'HEAD'
      ? undefined
      : typeof body === 'string'
        ? body
        : JSON.stringify(body);
  return new Request('https://project.test/functions/v1/live-call/tool-create-ticket', {
    method,
    headers,
    body: sendBody,
  });
}

async function readJson(response) {
  const text = await response.text();
  return { text, body: JSON.parse(text) };
}

async function captureLogs(fn) {
  const lines = [];
  const original = {
    log: console.log,
    warn: console.warn,
    error: console.error,
    debug: console.debug,
  };
  const sink = (...args) => {
    lines.push(args.map((arg) => (typeof arg === 'string' ? arg : String(arg))).join(' '));
  };
  console.log = sink;
  console.warn = sink;
  console.error = sink;
  console.debug = sink;
  try {
    const value = await fn();
    return { value, lines };
  } finally {
    console.log = original.log;
    console.warn = original.warn;
    console.error = original.error;
    console.debug = original.debug;
  }
}

// ---------------------------------------------------------------------------
// Pure contract: constants, normaliser, stableStringify, digest
// ---------------------------------------------------------------------------

test('1. reply/timeout/tool constants are exact', () => {
  assert.equal(TOOL_NAME, 'create_ticket');
  assert.equal(CALM_FAILURE_REPLY, 'I have noted your request, the team will contact you.');
  assert.equal(LITE_TICKET_REPLY, 'I have noted your request.');
  assert.match(LITE_TICKET_REPLY, /noted/i);
  assert.equal(TOOL_TIMEOUT_MS, 2500);
});

test('2. normaliseTicketArguments requires a plain object with a trimmed non-empty interaction_id', () => {
  const ok = normaliseTicketArguments(validBody({ interaction_id: '  20261218/x  ' }));
  assert.ok(ok);
  assert.equal(ok.interaction_id, '20261218/x');

  for (const bad of [
    null,
    undefined,
    [],
    'text',
    42,
    { caller_number: TEST_PHONE },
    { interaction_id: '' },
    { interaction_id: '   ' },
    { interaction_id: 123 },
  ]) {
    assert.equal(normaliseTicketArguments(bad), null, `expected null for ${JSON.stringify(bad)}`);
  }
});

test('3. caller number is read only from call-context fields and normalised to +91 E.164', () => {
  const cases = [
    [{ caller_number: '+919000000001' }, '+919000000001'],
    [{ caller_number: '919000000001' }, '+919000000001'],
    [{ caller_number: '09000000001' }, '+919000000001'],
    [{ caller_number: '9000000001' }, '+919000000001'],
    [{ user_phone_number: '9000000001' }, '+919000000001'],
    [{ user_identifier: '+91 9000000001' }, '+919000000001'],
    [{ caller_number: 'withheld' }, ''],
    [{ caller_number: '   ' }, ''],
    [{ caller_number: '' }, ''],
    [{}, ''],
  ];
  for (const [fields, expected] of cases) {
    const result = normaliseTicketArguments({ interaction_id: '20261218/id', ...fields });
    assert.ok(result);
    assert.equal(result.args.caller_number, expected, JSON.stringify(fields));
  }

  // Spoken fields and callback_number are never identity sources.
  const spoofed = normaliseTicketArguments({
    interaction_id: '20261218/id',
    callback_number: '+919000000002',
    customer_name: '+919000000003',
    summary: 'call me on +919000000004',
  });
  assert.ok(spoofed);
  assert.equal(spoofed.args.caller_number, '');
});

test('4. ticket_type normalisation and priority follow the shared ticketPriority table', () => {
  const estimate = normaliseTicketArguments(
    validBody({ ticket_type: ' Estimate_Request ' }),
  );
  assert.ok(estimate);
  assert.equal(estimate.args.ticket_type, 'estimate_request');
  assert.equal(estimate.args.priority, 'high');
  assert.equal(estimate.args.priority, ticketPriority('estimate_request', '', ''));

  const complaintUrgent = normaliseTicketArguments(
    validBody({ ticket_type: 'complaint', urgency: ' HIGH ', sentiment: 'neutral' }),
  );
  assert.ok(complaintUrgent);
  assert.equal(complaintUrgent.args.priority, 'urgent');
  assert.equal(complaintUrgent.args.urgency, 'high');

  const complaintNegative = normaliseTicketArguments(
    validBody({ ticket_type: 'complaint', urgency: 'normal', sentiment: ' NEGATIVE ' }),
  );
  assert.ok(complaintNegative);
  assert.equal(complaintNegative.args.priority, 'urgent');
  assert.equal(complaintNegative.args.sentiment, 'negative');

  const complaintPlain = normaliseTicketArguments(
    validBody({ ticket_type: 'complaint', urgency: 'low', sentiment: 'neutral' }),
  );
  assert.ok(complaintPlain);
  assert.equal(complaintPlain.args.priority, 'high');

  for (const type of ['product_followup', 'callback']) {
    const result = normaliseTicketArguments(validBody({ ticket_type: type }));
    assert.ok(result);
    assert.equal(result.args.priority, 'normal');
  }

  const invalid = normaliseTicketArguments(
    validBody({ ticket_type: 'nonsense', urgency: 'weird', sentiment: 'odd' }),
  );
  assert.ok(invalid);
  assert.equal(invalid.args.ticket_type, 'other');
  assert.equal(invalid.args.urgency, '');
  assert.equal(invalid.args.sentiment, '');
  assert.equal(invalid.args.priority, 'normal');
});

test('5. summary fallback/alias, allowlisted details, trimming, unknown keys ignored and fixed order', () => {
  const trimmed = normaliseTicketArguments(
    validBody({
      summary: '  Real summary  ',
      ticket_summary: 'ignored alias when summary present',
      requirements_text: '  needs 40 modules  ',
      site_in_vizag: ' YES ',
      estimate_required: ' Not_Asked ',
      unknown_key: 'ignored',
    }),
  );
  assert.ok(trimmed);
  assert.equal(trimmed.args.summary, 'Real summary');
  assert.equal(trimmed.args.requirements_text, 'needs 40 modules');
  assert.equal(trimmed.args.site_in_vizag, 'yes');
  assert.equal(trimmed.args.estimate_required, 'not_asked');
  assert.equal(trimmed.args.priority, 'high');
  assert.ok(!('unknown_key' in trimmed.args));
  assert.equal(trimmed.args.brand, '');

  const alias = normaliseTicketArguments({
    interaction_id: '20261218/alias',
    ticket_type: 'callback',
    ticket_summary: '  Call back after 6pm  ',
  });
  assert.ok(alias);
  assert.equal(alias.args.summary, 'Call back after 6pm');
  assert.equal(alias.args.priority, 'normal');

  const fallback = normaliseTicketArguments({
    interaction_id: '20261218/fallback',
    ticket_type: 'complaint',
  });
  assert.ok(fallback);
  assert.equal(fallback.args.summary, 'Follow-up requested (complaint)');

  const long = normaliseTicketArguments(
    validBody({ summary: 's'.repeat(1500), requirements_text: 'r'.repeat(1500) }),
  );
  assert.ok(long);
  assert.equal(long.args.summary.length, 1000);
  assert.equal(long.args.requirements_text.length, 1000);

  assert.deepEqual(Object.keys(trimmed.args), [
    'caller_number',
    'call_intent',
    'ticket_type',
    'priority',
    'urgency',
    'sentiment',
    'summary',
    'customer_name',
    'site_place',
    'site_in_vizag',
    'estimate_required',
    'requirements_text',
    'product_category',
    'brand',
    'series',
    'quantity_text',
    'callback_time_text',
    'unanswered_question',
  ]);
});

test('6. normaliseTicketArguments never mutates deeply frozen input', () => {
  const input = deepFreeze(validBody({ nested: { a: 1 } }));
  const snapshot = JSON.stringify(input);
  const result = normaliseTicketArguments(input);
  assert.ok(result);
  assert.equal(JSON.stringify(input), snapshot);
});

test('7. stableStringify sorts keys recursively, keeps array order and omits undefined object keys', () => {
  assert.equal(
    stableStringify({ b: 1, a: { d: 2, c: 3 } }),
    stableStringify({ a: { c: 3, d: 2 }, b: 1 }),
  );
  assert.notEqual(
    stableStringify({ a: { c: 3, d: 2 } }),
    stableStringify({ a: { c: 3, d: 4 } }),
  );
  assert.notEqual(stableStringify([2, 1]), stableStringify([1, 2]));
  assert.equal(stableStringify({ a: 1, b: undefined }), '{"a":1}');
  assert.equal(stableStringify([undefined, 1]), '[null,1]');
  assert.throws(() => stableStringify({ f: () => 1 }));
  assert.throws(() => stableStringify(undefined));
});

test('8. computeArgsDigest is stable lowercase SHA-256 hex excluding interaction_id', async () => {
  const first = normaliseTicketArguments(validBody({ interaction_id: '20261218/a' }));
  const reordered = normaliseTicketArguments({
    sentiment: 'neutral',
    urgency: 'normal',
    summary: `  ${TEST_SUMMARY}  `,
    customer_name: TEST_NAME,
    call_intent: 'house_construction',
    ticket_type: ' estimate_request ',
    caller_number: '9000000001',
    interaction_id: '20261218/b',
  });
  const changedType = normaliseTicketArguments(
    validBody({ ticket_type: 'complaint' }),
  );
  const changedSummary = normaliseTicketArguments(
    validBody({ summary: 'A different summary' }),
  );
  assert.ok(first && reordered && changedType && changedSummary);

  const d1 = await computeArgsDigest(first.args);
  const d2 = await computeArgsDigest(reordered.args);
  const d3 = await computeArgsDigest(changedType.args);
  const d4 = await computeArgsDigest(changedSummary.args);

  assert.match(d1, /^[0-9a-f]{64}$/);
  assert.equal(d1, d2, 'whitespace/case/key-order equivalent input must digest the same');
  assert.notEqual(d1, d3, 'changed ticket_type must change the digest');
  assert.notEqual(d1, d4, 'changed summary must change the digest');
});

// ---------------------------------------------------------------------------
// HTTP handler
// ---------------------------------------------------------------------------

test('9. valid on-mode request returns ticket number/id and makes exactly one store call', async () => {
  const { store, calls } = makeStore();
  const handler = makeHandler(store);
  const rawBody = validBody();
  const response = await handler(toolRequest({ body: rawBody }));
  const { body } = await readJson(response);

  assert.equal(response.status, 200);
  assert.equal(body.ok, true);
  assert.equal(body.mode, 'on');
  assert.equal(body.duplicate, false);
  assert.equal(body.ticket_number, 'T-0007');
  assert.equal(body.reply, 'T-0007');
  assert.equal(body.ticket_id, TICKET_ID);
  assert.equal('error' in body, false);
  assert.deepEqual(Object.keys(body).sort(), [
    'duplicate',
    'mode',
    'ok',
    'reply',
    'ticket_id',
    'ticket_number',
  ]);

  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, 'applyTicketTool');
  const input = calls[0].args[0];
  const expected = normaliseTicketArguments(rawBody);
  assert.ok(expected);
  assert.equal(input.tool, 'create_ticket');
  assert.equal(input.interaction_id, '20261218/synthetic-tool-1');
  assert.deepEqual(input.args, expected.args);
  assert.equal(input.argsDigest, await computeArgsDigest(expected.args));
  assert.deepEqual(Object.keys(input).sort(), [
    'args',
    'argsDigest',
    'interaction_id',
    'tool',
  ]);
});

test('10. duplicate store result passes duplicate true through', async () => {
  const { store, calls } = makeStore({
    applyTicketTool: async () => ({
      ok: true,
      ticket_id: TICKET_ID,
      ticket_number: 'T-0007',
      reply: 'T-0007',
      duplicate: true,
    }),
  });
  const response = await makeHandler(store)(toolRequest({ body: validBody() }));
  const { body } = await readJson(response);
  assert.equal(response.status, 200);
  assert.equal(body.duplicate, true);
  assert.equal(body.reply, 'T-0007');
  assert.equal(body.ticket_id, TICKET_ID);
  assert.equal(calls.length, 1);
});

test('11. missing, wrong or empty x-tool-secret returns 401 with zero store calls and no secret echo', async () => {
  for (const secret of [null, 'wrong_secret_value', '']) {
    const { store, calls } = makeStore();
    const response = await makeHandler(store)(toolRequest({ body: validBody(), secret }));
    const { text, body } = await readJson(response);
    assert.equal(response.status, 401, `secret=${String(secret)}`);
    assert.deepEqual(body, { ok: false, error: 'unauthorized' });
    assert.equal(calls.length, 0);
    assert.ok(!text.includes(TOOL_SECRET));
    if (typeof secret === 'string' && secret.length > 0) {
      assert.ok(!text.includes(secret));
    }
  }

  const liteStore = makeStore();
  const liteResponse = await makeHandler(liteStore.store, { mode: 'lite' })(
    toolRequest({ body: validBody(), secret: 'wrong_secret_value' }),
  );
  assert.equal(liteResponse.status, 401);
  assert.equal(liteStore.calls.length, 0);
});

test('12. non-POST requests return 405 with zero store calls', async () => {
  const { store, calls } = makeStore();
  const handler = makeHandler(store);
  for (const method of ['GET', 'PUT', 'DELETE']) {
    const response = await handler(toolRequest({ method }));
    const { body } = await readJson(response);
    assert.equal(response.status, 405, method);
    assert.deepEqual(body, { ok: false, error: 'method_not_allowed' });
  }
  assert.equal(calls.length, 0);
});

test('13. missing/blank secret or invalid mode returns constant 500 misconfigured', async () => {
  const { store, calls } = makeStore();
  for (const deps of [
    { store, toolSecret: '', mode: 'on' },
    { store, toolSecret: '   ', mode: 'on' },
    { store, toolSecret: TOOL_SECRET, mode: 'bogus' },
    { store, toolSecret: TOOL_SECRET, mode: '' },
  ]) {
    const handler = createTicketToolHandler(deps);
    const response = await handler(toolRequest({ body: validBody() }));
    const { body } = await readJson(response);
    assert.equal(response.status, 500);
    assert.deepEqual(body, { ok: false, error: 'server_misconfigured' });
  }
  assert.equal(calls.length, 0);
});

test('14. lite mode returns instant plain noted reply with zero store calls even for malformed body', async () => {
  const { store, calls } = makeStore();
  const handler = makeHandler(store, { mode: 'lite' });
  for (const body of ['{not-json', JSON.stringify(validBody())]) {
    const response = await handler(toolRequest({ body }));
    const { body: parsed } = await readJson(response);
    assert.equal(response.status, 200);
    assert.deepEqual(parsed, {
      ok: true,
      reply: LITE_TICKET_REPLY,
      ticket_number: '',
      ticket_id: '',
      mode: 'lite',
    });
    assert.equal('error' in parsed, false);
  }
  assert.equal(calls.length, 0);
});

test('15. malformed, invalid, store failure, throw, bad result and timeout all return calm 200 fallback with no error key', async () => {
  const cases = [
    {
      name: 'malformed JSON',
      body: '{not-json',
      storeOverrides: {},
      timeoutMs: undefined,
      expectedCalls: 0,
      maxMs: 1000,
    },
    {
      name: 'missing interaction id',
      body: JSON.stringify({ caller_number: TEST_PHONE, ticket_type: 'callback' }),
      storeOverrides: {},
      timeoutMs: undefined,
      expectedCalls: 0,
      maxMs: 1000,
    },
    {
      name: 'store ok false',
      body: JSON.stringify(validBody()),
      storeOverrides: { applyTicketTool: async () => ({ ok: false, error: 'db down' }) },
      timeoutMs: undefined,
      expectedCalls: 1,
      maxMs: 1000,
    },
    {
      name: 'store throws',
      body: JSON.stringify(validBody()),
      storeOverrides: {
        applyTicketTool: async () => {
          throw new Error('database exploded');
        },
      },
      timeoutMs: undefined,
      expectedCalls: 1,
      maxMs: 1000,
    },
    {
      name: 'store returns missing ticket fields',
      body: JSON.stringify(validBody()),
      storeOverrides: {
        applyTicketTool: async () => ({ ok: true, ticket_id: '', ticket_number: 'T-1' }),
      },
      timeoutMs: undefined,
      expectedCalls: 1,
      maxMs: 1000,
    },
    {
      name: 'slow store times out',
      body: JSON.stringify(validBody()),
      storeOverrides: {
        applyTicketTool: async () => {
          await new Promise((resolve) => setTimeout(resolve, 80));
          return { ok: true, ticket_id: TICKET_ID, ticket_number: 'T-0007' };
        },
      },
      timeoutMs: 20,
      expectedCalls: 1,
      maxMs: 500,
    },
  ];

  for (const c of cases) {
    const { store, calls } = makeStore(c.storeOverrides);
    const handler = makeHandler(store, { timeoutMs: c.timeoutMs });
    const started = Date.now();
    const response = await handler(toolRequest({ body: c.body }));
    const elapsed = Date.now() - started;
    const { text, body } = await readJson(response);

    assert.equal(response.status, 200, c.name);
    assert.equal(body.ok, true, c.name);
    assert.equal(body.mode, 'fallback', c.name);
    assert.equal(body.reply, CALM_FAILURE_REPLY, c.name);
    assert.equal(body.ticket_number, '', c.name);
    assert.equal(body.ticket_id, '', c.name);
    assert.equal('error' in body, false, `${c.name} must have no error key`);
    assert.ok(!text.includes('error'), `${c.name} body text must not contain error`);
    assert.equal(calls.length, c.expectedCalls, c.name);
    assert.ok(elapsed < c.maxMs, `${c.name} took ${elapsed}ms`);
  }

  // Allow the delayed mock promise to settle so no timer leaks the test.
  await new Promise((resolve) => setTimeout(resolve, 90));
});

test('16. logs and 200 responses never contain phone digits, summary, caller name or the secret', async () => {
  const captured = await captureLogs(async () => {
    const responses = [];
    const bodies = [];

    const okStore = makeStore();
    const okRes = await makeHandler(okStore.store)(toolRequest({ body: validBody() }));
    responses.push(okRes.status);
    bodies.push(await okRes.text());

    const failStore = makeStore({
      applyTicketTool: async () => {
        throw new Error(`boom ${TEST_PHONE} ${TEST_NAME}`);
      },
    });
    const failRes = await makeHandler(failStore.store)(toolRequest({ body: validBody() }));
    responses.push(failRes.status);
    bodies.push(await failRes.text());

    const badJsonRes = await makeHandler(failStore.store)(
      toolRequest({ body: `not json ${TEST_PHONE} ${TEST_SUMMARY}` }),
    );
    responses.push(badJsonRes.status);
    bodies.push(await badJsonRes.text());

    const liteStore = makeStore();
    const liteRes = await makeHandler(liteStore.store, { mode: 'lite' })(
      toolRequest({ body: validBody() }),
    );
    responses.push(liteRes.status);
    bodies.push(await liteRes.text());

    const unauthRes = await makeHandler(liteStore.store)(
      toolRequest({ body: validBody(), secret: 'wrong_secret_value' }),
    );
    responses.push(unauthRes.status);
    bodies.push(await unauthRes.text());

    return { responses, bodies };
  });

  assert.deepEqual(captured.value.responses, [200, 200, 200, 200, 401]);
  const forbidden = [TEST_PHONE, TEST_PHONE_DIGITS, TEST_SUMMARY, TEST_NAME, TOOL_SECRET];
  for (const line of captured.lines) {
    for (const needle of forbidden) {
      assert.ok(!line.includes(needle), `log line leaked ${needle}: ${line}`);
    }
  }
  for (const body of captured.value.bodies) {
    for (const needle of forbidden) {
      assert.ok(!body.includes(needle), `response body leaked ${needle}: ${body}`);
    }
  }
  assert.ok(captured.lines.length > 0, 'expected safeLog output on exercised paths');
});

// ---------------------------------------------------------------------------
// Static source assertions
// ---------------------------------------------------------------------------

test('17. tool-request.ts and live-tool-handler.ts stay pure, reuse shared helpers and hold no secrets', () => {
  const requestSource = read('supabase/functions/_shared/tool-request.ts');
  const handlerSource = read('supabase/functions/_shared/live-tool-handler.ts');

  for (const [label, source] of [
    ['tool-request.ts', requestSource],
    ['live-tool-handler.ts', handlerSource],
  ]) {
    assert.ok(!source.includes('node:'), `${label} must not import node:`);
    assert.ok(!source.includes('process.env'), `${label} must not read process.env`);
    assert.ok(!source.includes('Deno.env'), `${label} must not read Deno.env`);
    assert.ok(!source.includes('fetch('), `${label} must not call fetch`);
    assert.ok(!source.includes('enum '), `${label} must not declare tsc-only enums`);
    assert.ok(!source.includes('namespace '), `${label} must not declare namespaces`);
    assert.ok(!source.includes('console.log'), `${label} must not log to console.log`);
    assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(source), `${label} must not hold sk_ literals`);
    assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(source), `${label} must not hold whsec_ literals`);
    assert.ok(
      !/Bearer\s+[A-Za-z0-9._-]{10,}/.test(source),
      `${label} must not hold bearer token literals`,
    );
  }

  assert.match(
    requestSource,
    /import\s*\{\s*ticketPriority\s*\}\s*from\s*'\.\/ticket-rules\.ts'/,
  );
  assert.match(
    requestSource,
    /import\s*\{\s*normalisePhoneE164\s*\}\s*from\s*'\.\/phone\.ts'/,
  );

  assert.match(
    handlerSource,
    /import\s*\{\s*constantTimeEqualString\s*\}\s*from\s*'\.\/webhook-processor\.ts'/,
  );
  assert.ok(
    !handlerSource.includes('ticket-rules.ts'),
    'handler must not import ticket-rules directly; tool-request owns priority',
  );
  assert.ok(
    handlerSource.includes("from './tool-request.ts'"),
    'handler imports the shared tool-request module',
  );
  assert.ok(
    !handlerSource.includes('I have noted your request'),
    'handler must not re-declare reply strings; it imports them from tool-request',
  );
});

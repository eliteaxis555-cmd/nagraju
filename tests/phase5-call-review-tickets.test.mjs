// Zero-dependency tests for the Phase 5 call-review and tickets-update HTTP
// handlers (UI-03, UI-05, UI-14, CALLER-06, TICKET-05, TICKET-08).
// Run with: node --test tests/phase5-call-review-tickets.test.mjs
//
// Fake auth/store adapters and Request/Response only; no network, database,
// credentials or env-file reads. Fixture tokens/phones/summaries are synthetic
// test literals.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { OUTPUT_VARIABLE_ENUMS } from '../supabase/functions/_shared/agent-variables.ts';
import { createCallReviewHandler } from '../supabase/functions/_shared/call-review-handler.ts';
import { createTicketsUpdateHandler } from '../supabase/functions/_shared/tickets-handler.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const USER_ID = '00000000-0000-4000-8000-000000000501';
const CALL_ID = '00000000-0000-4000-8000-000000000540';
const TICKET_ID = '00000000-0000-4000-8000-000000000550';
const TOKEN = 'synthetic-token-value-for-05-04-tests';
const PHONE = '+919000000054';
const SUMMARY = 'Synthetic call summary for leak tests';

const CALL_REVIEW_PATH = 'supabase/functions/_shared/call-review-handler.ts';
const TICKETS_PATH = 'supabase/functions/_shared/tickets-handler.ts';

function makeFakeAuth(options = {}) {
  const calls = [];
  const profile =
    options.profile !== undefined
      ? options.profile
      : {
          id: options.userId ?? USER_ID,
          role: options.role ?? 'admin',
          active: options.active ?? true,
          full_name: 'Synthetic Staff',
        };
  return {
    calls,
    async verifyAccessToken(token) {
      calls.push({ op: 'verifyAccessToken', token });
      if (options.verifyNull) return null;
      return { id: options.userId ?? USER_ID };
    },
    async loadProfile(userId) {
      calls.push({ op: 'loadProfile', userId });
      return profile;
    },
  };
}

function setupReview(overrides = {}, authOptions = {}) {
  const storeCalls = [];
  const store = {
    async reviewCall(actor, callId, input) {
      storeCalls.push({ actor, callId, input });
      if (overrides.reviewCall) return overrides.reviewCall(actor, callId, input);
      return { ok: true, data: { ok: true, changed: true, call: { id: callId } } };
    },
  };
  const auth = makeFakeAuth(authOptions);
  const handler = createCallReviewHandler({ auth, store });
  return { handler, storeCalls, auth };
}

function setupTickets(overrides = {}, authOptions = {}) {
  const storeCalls = [];
  const store = {
    async updateTicket(actor, ticketId, patch) {
      storeCalls.push({ actor, ticketId, patch });
      if (overrides.updateTicket) return overrides.updateTicket(actor, ticketId, patch);
      return {
        ok: true,
        data: { ok: true, changed: true, ticket: { id: ticketId, status: 'in_progress' } },
      };
    },
  };
  const auth = makeFakeAuth(authOptions);
  const handler = createTicketsUpdateHandler({ auth, store });
  return { handler, storeCalls, auth };
}

function makeRequest({
  method = 'POST',
  body,
  authorization = `Bearer ${TOKEN}`,
  pathname = '/functions/v1/call-review',
  headers = {},
} = {}) {
  const finalHeaders = { ...headers };
  if (authorization !== null) finalHeaders.authorization = authorization;
  let sendBody;
  if (method !== 'GET' && method !== 'HEAD') {
    if (!finalHeaders['content-type']) finalHeaders['content-type'] = 'application/json';
    sendBody = typeof body === 'string' ? body : JSON.stringify(body ?? {});
  }
  return new Request(`https://project.test${pathname}`, {
    method,
    headers: finalHeaders,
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

function assertNoLeaks(text, extra = []) {
  for (const needle of [TOKEN, PHONE, SUMMARY, ...extra]) {
    assert.ok(!text.includes(needle), `response leaked ${needle}: ${text}`);
  }
}

// ---------------------------------------------------------------------------
// call-review handler
// ---------------------------------------------------------------------------

test('1. call-review correct_outcome accepts every Phase 2 call_outcome value with one store call and verified actor', async () => {
  const outcomes = OUTPUT_VARIABLE_ENUMS.call_outcome;
  assert.ok(Array.isArray(outcomes) && outcomes.length > 0);

  for (const outcome of outcomes) {
    const { handler, storeCalls } = setupReview();
    const response = await handler(
      makeRequest({
        body: { call_id: CALL_ID, action: 'correct_outcome', outcome },
      }),
    );
    const { body } = await readJson(response);
    assert.equal(response.status, 200, outcome);
    assert.deepEqual(body, { ok: true, changed: true, call: { id: CALL_ID } }, outcome);
    assert.equal(storeCalls.length, 1, outcome);
    assert.deepEqual(
      storeCalls[0],
      {
        actor: USER_ID,
        callId: CALL_ID,
        input: {
          action: 'correct_outcome',
          outcome,
          transfer_answered: null,
          reason: null,
        },
      },
      outcome,
    );
  }
});

test('2. call-review correct_outcome trims/lowercases outcome and trims reason with 500-char cap', async () => {
  const trimmed = setupReview();
  const response = await trimmed.handler(
    makeRequest({
      body: {
        call_id: CALL_ID,
        action: 'correct_outcome',
        outcome: ' TRANSFERRED ',
        reason: '  wrong routing  ',
        transfer_answered: null,
      },
    }),
  );
  const { text } = await readJson(response);
  assert.equal(response.status, 200);
  assert.deepEqual(trimmed.storeCalls[0].input, {
    action: 'correct_outcome',
    outcome: 'transferred',
    transfer_answered: null,
    reason: 'wrong routing',
  });
  assertNoLeaks(text);

  const blankReason = setupReview();
  const blankRes = await blankReason.handler(
    makeRequest({
      body: {
        call_id: CALL_ID,
        action: 'correct_outcome',
        outcome: OUTPUT_VARIABLE_ENUMS.call_outcome[0],
        reason: '   ',
      },
    }),
  );
  assert.equal(blankRes.status, 200);
  assert.equal(blankReason.storeCalls[0].input.reason, null);

  const nullReason = setupReview();
  const nullRes = await nullReason.handler(
    makeRequest({
      body: {
        call_id: CALL_ID,
        action: 'correct_outcome',
        outcome: OUTPUT_VARIABLE_ENUMS.call_outcome[0],
        reason: null,
      },
    }),
  );
  assert.equal(nullRes.status, 200);
  assert.equal(nullReason.storeCalls[0].input.reason, null);

  const maxReason = setupReview();
  const maxRes = await maxReason.handler(
    makeRequest({
      body: {
        call_id: CALL_ID,
        action: 'correct_outcome',
        outcome: OUTPUT_VARIABLE_ENUMS.call_outcome[0],
        reason: 'r'.repeat(500),
      },
    }),
  );
  assert.equal(maxRes.status, 200);
  assert.equal(maxReason.storeCalls[0].input.reason.length, 500);

  for (const badReason of ['r'.repeat(501), 42, { text: 'no' }, ['no'], true]) {
    const bad = setupReview();
    const badRes = await bad.handler(
      makeRequest({
        body: {
          call_id: CALL_ID,
          action: 'correct_outcome',
          outcome: OUTPUT_VARIABLE_ENUMS.call_outcome[0],
          reason: badReason,
        },
      }),
    );
    const { body } = await readJson(badRes);
    assert.equal(badRes.status, 400, JSON.stringify(badReason));
    assert.deepEqual(body, { ok: false, error: 'invalid_request' });
    assert.equal(bad.storeCalls.length, 0);
  }
});

test('3. call-review correct_outcome rejects missing/non-string/invalid outcomes and non-null transfer_answered', async () => {
  const validOutcome = OUTPUT_VARIABLE_ENUMS.call_outcome[0];
  const badBodies = [
    { call_id: CALL_ID, action: 'correct_outcome' },
    { call_id: CALL_ID, action: 'correct_outcome', outcome: null },
    { call_id: CALL_ID, action: 'correct_outcome', outcome: 42 },
    { call_id: CALL_ID, action: 'correct_outcome', outcome: true },
    { call_id: CALL_ID, action: 'correct_outcome', outcome: [validOutcome] },
    { call_id: CALL_ID, action: 'correct_outcome', outcome: '' },
    { call_id: CALL_ID, action: 'correct_outcome', outcome: '   ' },
    { call_id: CALL_ID, action: 'correct_outcome', outcome: 'ticket_closed' },
    { call_id: CALL_ID, action: 'correct_outcome', outcome: 'won' },
    { call_id: CALL_ID, action: 'correct_outcome', outcome: 'not_an_outcome' },
    {
      call_id: CALL_ID,
      action: 'correct_outcome',
      outcome: validOutcome,
      transfer_answered: true,
    },
    {
      call_id: CALL_ID,
      action: 'correct_outcome',
      outcome: validOutcome,
      transfer_answered: false,
    },
    {
      call_id: CALL_ID,
      action: 'correct_outcome',
      outcome: validOutcome,
      transfer_answered: 'yes',
    },
  ];

  for (const body of badBodies) {
    const { handler, storeCalls } = setupReview();
    const response = await handler(makeRequest({ body }));
    const { body: parsed } = await readJson(response);
    assert.equal(response.status, 400, JSON.stringify(body));
    assert.deepEqual(parsed, { ok: false, error: 'invalid_request' });
    assert.equal(storeCalls.length, 0);
  }
});

test('4. call-review transfer_answered accepts booleans with optional reason and rejects non-boolean/outcome', async () => {
  for (const value of [true, false]) {
    const { handler, storeCalls } = setupReview();
    const response = await handler(
      makeRequest({
        body: {
          call_id: CALL_ID,
          action: 'transfer_answered',
          transfer_answered: value,
          reason: '  picked up  ',
          outcome: null,
        },
      }),
    );
    assert.equal(response.status, 200, String(value));
    assert.deepEqual(storeCalls[0].input, {
      action: 'transfer_answered',
      outcome: null,
      transfer_answered: value,
      reason: 'picked up',
    });
  }

  const badBodies = [
    { call_id: CALL_ID, action: 'transfer_answered' },
    { call_id: CALL_ID, action: 'transfer_answered', transfer_answered: null },
    { call_id: CALL_ID, action: 'transfer_answered', transfer_answered: 'yes' },
    { call_id: CALL_ID, action: 'transfer_answered', transfer_answered: 1 },
    { call_id: CALL_ID, action: 'transfer_answered', transfer_answered: 0 },
    { call_id: CALL_ID, action: 'transfer_answered', transfer_answered: {} },
    {
      call_id: CALL_ID,
      action: 'transfer_answered',
      transfer_answered: true,
      outcome: OUTPUT_VARIABLE_ENUMS.call_outcome[0],
    },
  ];
  for (const body of badBodies) {
    const { handler, storeCalls } = setupReview();
    const response = await handler(makeRequest({ body }));
    const { body: parsed } = await readJson(response);
    assert.equal(response.status, 400, JSON.stringify(body));
    assert.deepEqual(parsed, { ok: false, error: 'invalid_request' });
    assert.equal(storeCalls.length, 0);
  }
});

test('5. call-review star/unstar accept optional reason and reject outcome, transfer_answered and unknown actions', async () => {
  const star = setupReview();
  const starRes = await star.handler(
    makeRequest({
      body: { call_id: CALL_ID, action: 'star', reason: '  archive this  ' },
    }),
  );
  assert.equal(starRes.status, 200);
  assert.deepEqual(star.storeCalls[0].input, {
    action: 'star',
    outcome: null,
    transfer_answered: null,
    reason: 'archive this',
  });

  const unstar = setupReview();
  const unstarRes = await unstar.handler(
    makeRequest({ body: { call_id: CALL_ID, action: 'unstar' } }),
  );
  assert.equal(unstarRes.status, 200);
  assert.deepEqual(unstar.storeCalls[0].input, {
    action: 'unstar',
    outcome: null,
    transfer_answered: null,
    reason: null,
  });

  for (const action of ['star', 'unstar']) {
    for (const extra of [
      { outcome: OUTPUT_VARIABLE_ENUMS.call_outcome[0] },
      { outcome: 'other' },
      { transfer_answered: true },
      { transfer_answered: false },
      { transfer_answered: 'yes' },
    ]) {
      const { handler, storeCalls } = setupReview();
      const response = await handler(
        makeRequest({ body: { call_id: CALL_ID, action, ...extra } }),
      );
      const { body } = await readJson(response);
      assert.equal(response.status, 400, `${action} ${JSON.stringify(extra)}`);
      assert.deepEqual(body, { ok: false, error: 'invalid_request' });
      assert.equal(storeCalls.length, 0);
    }
  }

  for (const action of ['delete', 'correct', '', '   ', 42, null, undefined]) {
    const { handler, storeCalls } = setupReview();
    const body = { call_id: CALL_ID };
    if (action !== undefined) body.action = action;
    const response = await handler(makeRequest({ body }));
    const { body: parsed } = await readJson(response);
    assert.equal(response.status, 400, `action=${String(action)}`);
    assert.deepEqual(parsed, { ok: false, error: 'invalid_request' });
    assert.equal(storeCalls.length, 0);
  }
});

test('6. call-review rejects unknown body keys, client actor/role fields and invalid call_id', async () => {
  const validStar = { call_id: CALL_ID, action: 'star' };
  const badBodies = [
    {
      ...validStar,
      actor: USER_ID,
      role: 'admin',
      outcome: 'other',
      transfer_answered: null,
      reason: null,
    },
    // Unknown key alongside otherwise valid star action.
    { call_id: CALL_ID, action: 'star', unexpected: true },
    { call_id: CALL_ID, action: 'star', actor: USER_ID },
    { call_id: CALL_ID, action: 'star', role: 'admin' },
    { call_id: CALL_ID, action: 'star', callId: CALL_ID },
    { action: 'star' },
    { call_id: '', action: 'star' },
    { call_id: 'not-a-uuid', action: 'star' },
    { call_id: 123, action: 'star' },
    { call_id: [CALL_ID], action: 'star' },
    { call_id: ` ${CALL_ID}`, action: 'star' },
    { call_id: CALL_ID, action: 'star', reason: 42 },
  ];

  for (const body of badBodies) {
    const { handler, storeCalls } = setupReview();
    const response = await handler(makeRequest({ body }));
    const { text, body: parsed } = await readJson(response);
    assert.equal(response.status, 400, JSON.stringify(body));
    assert.deepEqual(parsed, { ok: false, error: 'invalid_request' });
    assert.equal(storeCalls.length, 0);
    assertNoLeaks(text);
  }
});

test('7. call-review non-POST methods return 405 with Allow POST and zero auth/store calls', async () => {
  for (const method of ['GET', 'PUT', 'DELETE', 'PATCH']) {
    const { handler, storeCalls, auth } = setupReview();
    const response = await handler(
      makeRequest({ method, pathname: '/functions/v1/call-review' }),
    );
    const { body } = await readJson(response);
    assert.equal(response.status, 405, method);
    assert.equal(response.headers.get('allow'), 'POST', method);
    assert.deepEqual(body, { ok: false, error: 'method_not_allowed' });
    assert.equal(storeCalls.length, 0);
    assert.equal(auth.calls.length, 0);
  }
});

test('7b. OPTIONS preflight returns 204 CORS headers with zero auth/store calls and JSON responses set allow-origin', async () => {
  const review = setupReview();
  const reviewPreflight = await review.handler(
    makeRequest({ method: 'OPTIONS', authorization: null, pathname: '/functions/v1/call-review' }),
  );
  assert.equal(reviewPreflight.status, 204);
  assert.equal(reviewPreflight.headers.get('access-control-allow-origin'), '*');
  assert.equal(reviewPreflight.headers.get('access-control-allow-methods'), 'POST, OPTIONS');
  assert.equal(
    reviewPreflight.headers.get('access-control-allow-headers'),
    'authorization, apikey, content-type',
  );
  assert.equal(review.storeCalls.length, 0);
  assert.equal(review.auth.calls.length, 0);
  const reviewUnauth = await review.handler(
    makeRequest({ method: 'POST', authorization: null, pathname: '/functions/v1/call-review' }),
  );
  assert.equal(reviewUnauth.status, 401);
  assert.equal(reviewUnauth.headers.get('access-control-allow-origin'), '*');

  const tickets = setupTickets();
  const ticketsPreflight = await tickets.handler(
    makeRequest({ method: 'OPTIONS', authorization: null, pathname: '/functions/v1/tickets-update' }),
  );
  assert.equal(ticketsPreflight.status, 204);
  assert.equal(ticketsPreflight.headers.get('access-control-allow-origin'), '*');
  assert.equal(ticketsPreflight.headers.get('access-control-allow-methods'), 'POST, OPTIONS');
  assert.equal(tickets.storeCalls.length, 0);
});

test('8. call-review auth failures return 401/403 before store; viewer denied; agent and manager allowed', async () => {
  const unauthCases = [
    { authorization: null },
    { authorization: 'Basic abc' },
    { authorization: 'Bearer ' },
    { authorization: `bearer ${TOKEN}` },
  ];
  for (const options of unauthCases) {
    const { handler, storeCalls } = setupReview();
    const response = await handler(
      makeRequest({
        body: { call_id: CALL_ID, action: 'star' },
        ...options,
      }),
    );
    const { text, body } = await readJson(response);
    assert.equal(response.status, 401, JSON.stringify(options));
    assert.deepEqual(body, { ok: false, error: 'unauthorized' });
    assert.equal(storeCalls.length, 0);
    assertNoLeaks(text);
  }

  const verifyNull = setupReview({}, { verifyNull: true });
  const verifyRes = await verifyNull.handler(
    makeRequest({ body: { call_id: CALL_ID, action: 'star' } }),
  );
  const verifyBody = await verifyRes.json();
  assert.equal(verifyRes.status, 401);
  assert.deepEqual(verifyBody, { ok: false, error: 'unauthorized' });
  assert.equal(verifyNull.storeCalls.length, 0);

  for (const authOptions of [
    { active: false },
    { role: 'viewer' },
    { role: 'root' },
    { profile: null },
  ]) {
    const { handler, storeCalls } = setupReview({}, authOptions);
    const response = await handler(
      makeRequest({ body: { call_id: CALL_ID, action: 'star' } }),
    );
    const { text, body } = await readJson(response);
    assert.equal(response.status, 403, JSON.stringify(authOptions));
    assert.deepEqual(body, { ok: false, error: 'forbidden' });
    assert.equal(storeCalls.length, 0);
    assertNoLeaks(text);
  }

  for (const role of ['agent', 'manager']) {
    const { handler, storeCalls } = setupReview({}, { role });
    const response = await handler(
      makeRequest({ body: { call_id: CALL_ID, action: 'star' } }),
    );
    assert.equal(response.status, 200, role);
    assert.equal(storeCalls.length, 1, role);
    assert.equal(storeCalls[0].actor, USER_ID, role);
  }
});

test('9. call-review rejects oversize and malformed JSON bodies without echoing content', async () => {
  const over = setupReview();
  const overRes = await over.handler(
    makeRequest({
      body: { call_id: CALL_ID, action: 'star', reason: 'x'.repeat(66000) },
    }),
  );
  const overJson = await readJson(overRes);
  assert.equal(overRes.status, 413);
  assert.deepEqual(overJson.body, { ok: false, error: 'payload_too_large' });
  assert.equal(over.storeCalls.length, 0);

  const malformedBodies = [
    `{not-json ${TOKEN} ${PHONE} ${SUMMARY}`,
    '[]',
    'null',
    '"text"',
    '42',
  ];
  for (const body of malformedBodies) {
    const { handler, storeCalls } = setupReview();
    const response = await handler(makeRequest({ body }));
    const { text, body: parsed } = await readJson(response);
    assert.equal(response.status, 400, body.slice(0, 20));
    assert.deepEqual(parsed, { ok: false, error: 'invalid_json' });
    assert.equal(storeCalls.length, 0);
    assertNoLeaks(text);
  }
});

test('10. call-review maps store failure codes to fixed safe responses', async () => {
  const expected = {
    call_not_found: [404, 'call_not_found'],
    forbidden_actor: [403, 'forbidden'],
    call_not_transferred: [400, 'call_not_transferred'],
    invalid_outcome: [400, 'invalid_outcome'],
    invalid_action: [400, 'invalid_action'],
    invalid_reason: [400, 'invalid_reason'],
    invalid_payload: [400, 'invalid_payload'],
    rpc_error: [500, 'internal_error'],
    store_error: [500, 'internal_error'],
    [`boom ${PHONE} ${SUMMARY}`]: [500, 'internal_error'],
  };

  for (const [code, [status, error]] of Object.entries(expected)) {
    const { handler, storeCalls } = setupReview({
      reviewCall: async () => ({ ok: false, error: code }),
    });
    const response = await handler(
      makeRequest({ body: { call_id: CALL_ID, action: 'star' } }),
    );
    const { text, body } = await readJson(response);
    assert.equal(response.status, status, code);
    assert.deepEqual(body, { ok: false, error }, code);
    assert.equal(storeCalls.length, 1, code);
    assertNoLeaks(text);
  }
});

test('11. call-review rejects invalid store result shapes and thrown/non-object results', async () => {
  const badSuccessShapes = [
    { ok: true, data: { ok: false } },
    { ok: true, data: { ok: 'true' } },
    { ok: true, data: { changed: true } },
    { ok: true, data: null },
    { ok: true, data: 'text' },
    { ok: true, data: [1, 2] },
    { ok: true },
  ];
  for (const result of badSuccessShapes) {
    const { handler } = setupReview({ reviewCall: async () => result });
    const response = await handler(
      makeRequest({ body: { call_id: CALL_ID, action: 'star' } }),
    );
    const { text, body } = await readJson(response);
    assert.equal(response.status, 500, JSON.stringify(result));
    assert.deepEqual(body, { ok: false, error: 'invalid_response' });
    assertNoLeaks(text);
  }

  const thrown = setupReview({
    reviewCall: async () => {
      throw new Error(`db exploded ${PHONE} ${SUMMARY} ${TOKEN}`);
    },
  });
  const thrownRes = await thrown.handler(
    makeRequest({ body: { call_id: CALL_ID, action: 'star' } }),
  );
  const thrownJson = await readJson(thrownRes);
  assert.equal(thrownRes.status, 500);
  assert.deepEqual(thrownJson.body, { ok: false, error: 'internal_error' });
  assertNoLeaks(thrownJson.text);

  for (const result of [null, 'text', 42, []]) {
    const { handler } = setupReview({ reviewCall: async () => result });
    const response = await handler(
      makeRequest({ body: { call_id: CALL_ID, action: 'star' } }),
    );
    const { body } = await readJson(response);
    assert.equal(response.status, 500, JSON.stringify(result));
    assert.deepEqual(body, { ok: false, error: 'internal_error' });
  }
});

test('12. call-review responses never leak token/PII/raw errors and handlers emit no console output', async () => {
  const captured = await captureLogs(async () => {
    const bodies = [];

    const ok = setupReview();
    const okRes = await ok.handler(
      makeRequest({ body: { call_id: CALL_ID, action: 'star' } }),
    );
    bodies.push({ status: okRes.status, text: await okRes.text() });

    const storeFail = setupReview({
      reviewCall: async () => {
        throw new Error(`boom ${PHONE} ${SUMMARY} ${TOKEN}`);
      },
    });
    const failRes = await storeFail.handler(
      makeRequest({ body: { call_id: CALL_ID, action: 'star', reason: SUMMARY } }),
    );
    bodies.push({ status: failRes.status, text: await failRes.text() });

    const malformed = await ok.handler(
      makeRequest({ body: `not json ${PHONE} ${SUMMARY} ${TOKEN}` }),
    );
    bodies.push({ status: malformed.status, text: await malformed.text() });

    const unauth = await ok.handler(
      makeRequest({ body: { call_id: CALL_ID, action: 'star' }, authorization: null }),
    );
    bodies.push({ status: unauth.status, text: await unauth.text() });

    const viewer = setupReview({}, { role: 'viewer' });
    const viewerRes = await viewer.handler(
      makeRequest({ body: { call_id: CALL_ID, action: 'star' } }),
    );
    bodies.push({ status: viewerRes.status, text: await viewerRes.text() });

    return bodies;
  });

  assert.deepEqual(
    captured.value.map((item) => item.status),
    [200, 500, 400, 401, 403],
  );
  for (const body of captured.value) {
    assertNoLeaks(body.text);
  }
  assert.equal(captured.lines.length, 0, `unexpected console output: ${captured.lines.join(' | ')}`);
});

// ---------------------------------------------------------------------------
// tickets-update handler
// ---------------------------------------------------------------------------

test('13. tickets-update status-only patch calls store once with verified actor and normalised status', async () => {
  const allStatuses = ['open', 'in_progress', 'waiting_customer', 'resolved', 'closed'];
  for (const status of allStatuses) {
    const { handler, storeCalls } = setupTickets();
    const response = await handler(
      makeRequest({
        pathname: '/functions/v1/tickets-update',
        body: { ticket_id: TICKET_ID, patch: { status } },
      }),
    );
    const { body } = await readJson(response);
    assert.equal(response.status, 200, status);
    assert.deepEqual(body, {
      ok: true,
      changed: true,
      ticket: { id: TICKET_ID, status: 'in_progress' },
    });
    assert.equal(storeCalls.length, 1);
    assert.deepEqual(storeCalls[0], {
      actor: USER_ID,
      ticketId: TICKET_ID,
      patch: { status },
    });
  }

  const normalised = setupTickets();
  const res = await normalised.handler(
    makeRequest({
      pathname: '/functions/v1/tickets-update',
      body: { ticket_id: TICKET_ID, patch: { status: ' CLOSED ' } },
    }),
  );
  assert.equal(res.status, 200);
  assert.deepEqual(normalised.storeCalls[0].patch, { status: 'closed' });
});

test('14. tickets-update rejects invalid status values and non-string status', async () => {
  for (const status of ['done', '', '   ', 'closed-ish', 'OPEN NOW', null, 42, true, [], {}]) {
    const { handler, storeCalls } = setupTickets();
    const response = await handler(
      makeRequest({
        pathname: '/functions/v1/tickets-update',
        body: { ticket_id: TICKET_ID, patch: { status } },
      }),
    );
    const { body } = await readJson(response);
    assert.equal(response.status, 400, JSON.stringify(status));
    assert.deepEqual(body, { ok: false, error: 'invalid_request' });
    assert.equal(storeCalls.length, 0);
  }
});

test('15. tickets-update outcome accepts won/lost/no_response/null and rejects other values', async () => {
  for (const outcome of ['won', 'lost', 'no_response']) {
    const { handler, storeCalls } = setupTickets();
    const response = await handler(
      makeRequest({
        pathname: '/functions/v1/tickets-update',
        body: { ticket_id: TICKET_ID, patch: { outcome } },
      }),
    );
    assert.equal(response.status, 200, outcome);
    assert.deepEqual(storeCalls[0].patch, { outcome });
  }

  const trimmed = setupTickets();
  const trimmedRes = await trimmed.handler(
    makeRequest({
      pathname: '/functions/v1/tickets-update',
      body: { ticket_id: TICKET_ID, patch: { outcome: ' WON ' } },
    }),
  );
  assert.equal(trimmedRes.status, 200);
  assert.deepEqual(trimmed.storeCalls[0].patch, { outcome: 'won' });

  const nullOutcome = setupTickets();
  const nullRes = await nullOutcome.handler(
    makeRequest({
      pathname: '/functions/v1/tickets-update',
      body: { ticket_id: TICKET_ID, patch: { outcome: null } },
    }),
  );
  assert.equal(nullRes.status, 200);
  assert.deepEqual(nullOutcome.storeCalls[0].patch, { outcome: null });

  for (const outcome of ['maybe', 'closed', '', '   ', 0, true, [], {}]) {
    const { handler, storeCalls } = setupTickets();
    const response = await handler(
      makeRequest({
        pathname: '/functions/v1/tickets-update',
        body: { ticket_id: TICKET_ID, patch: { outcome } },
      }),
    );
    const { body } = await readJson(response);
    assert.equal(response.status, 400, JSON.stringify(outcome));
    assert.deepEqual(body, { ok: false, error: 'invalid_request' });
    assert.equal(storeCalls.length, 0);
  }
});

test('16. tickets-update resolution_note trims, maps empty to null, rejects overlong/non-string', async () => {
  const trimmed = setupTickets();
  const trimmedRes = await trimmed.handler(
    makeRequest({
      pathname: '/functions/v1/tickets-update',
      body: {
        ticket_id: TICKET_ID,
        patch: { resolution_note: '  Called after visit  ' },
      },
    }),
  );
  assert.equal(trimmedRes.status, 200);
  assert.deepEqual(trimmed.storeCalls[0].patch, { resolution_note: 'Called after visit' });

  for (const note of ['', '   ', null]) {
    const { handler, storeCalls } = setupTickets();
    const response = await handler(
      makeRequest({
        pathname: '/functions/v1/tickets-update',
        body: { ticket_id: TICKET_ID, patch: { resolution_note: note } },
      }),
    );
    assert.equal(response.status, 200, JSON.stringify(note));
    assert.deepEqual(storeCalls[0].patch, { resolution_note: null });
  }

  const max = setupTickets();
  const maxRes = await max.handler(
    makeRequest({
      pathname: '/functions/v1/tickets-update',
      body: { ticket_id: TICKET_ID, patch: { resolution_note: 'x'.repeat(2000) } },
    }),
  );
  assert.equal(maxRes.status, 200);
  assert.equal(max.storeCalls[0].patch.resolution_note.length, 2000);

  for (const note of ['x'.repeat(2001), 42, true, [], {}]) {
    const { handler, storeCalls } = setupTickets();
    const response = await handler(
      makeRequest({
        pathname: '/functions/v1/tickets-update',
        body: { ticket_id: TICKET_ID, patch: { resolution_note: note } },
      }),
    );
    const { body } = await readJson(response);
    assert.equal(response.status, 400, JSON.stringify(note).slice(0, 30));
    assert.deepEqual(body, { ok: false, error: 'invalid_request' });
    assert.equal(storeCalls.length, 0);
  }
});

test('17. tickets-update note trims and requires 1..2000 characters', async () => {
  const trimmed = setupTickets();
  const trimmedRes = await trimmed.handler(
    makeRequest({
      pathname: '/functions/v1/tickets-update',
      body: { ticket_id: TICKET_ID, patch: { note: '  Done  ' } },
    }),
  );
  assert.equal(trimmedRes.status, 200);
  assert.deepEqual(trimmed.storeCalls[0].patch, { note: 'Done' });

  const max = setupTickets();
  const maxRes = await max.handler(
    makeRequest({
      pathname: '/functions/v1/tickets-update',
      body: { ticket_id: TICKET_ID, patch: { note: 'x'.repeat(2000) } },
    }),
  );
  assert.equal(maxRes.status, 200);
  assert.equal(max.storeCalls[0].patch.note.length, 2000);

  for (const note of ['x'.repeat(2001), '', '   ', null, 42, true, [], {}]) {
    const { handler, storeCalls } = setupTickets();
    const response = await handler(
      makeRequest({
        pathname: '/functions/v1/tickets-update',
        body: { ticket_id: TICKET_ID, patch: { note } },
      }),
    );
    const { body } = await readJson(response);
    assert.equal(response.status, 400, JSON.stringify(note).slice(0, 30));
    assert.deepEqual(body, { ok: false, error: 'invalid_request' });
    assert.equal(storeCalls.length, 0);
  }
});

test('18. tickets-update rejects empty patch, assignment/priority/unknown keys and invalid ticket_id', async () => {
  const validPatch = { status: 'in_progress' };
  const badBodies = [
    { ticket_id: TICKET_ID },
    { ticket_id: TICKET_ID, patch: {} },
    { ticket_id: TICKET_ID, patch: 'text' },
    { ticket_id: TICKET_ID, patch: [] },
    { ticket_id: TICKET_ID, patch: null },
    { ticket_id: TICKET_ID, patch: 42 },
    { ticket_id: TICKET_ID, patch: { assigned_to: USER_ID } },
    { ticket_id: TICKET_ID, patch: { assignee: USER_ID } },
    { ticket_id: TICKET_ID, patch: { priority: 'urgent' } },
    { ticket_id: TICKET_ID, patch: { status: 'in_progress', foo: 'bar' } },
    { ticket_id: TICKET_ID, patch: validPatch, actor: USER_ID },
    { ticket_id: TICKET_ID, patch: validPatch, role: 'admin' },
    { ticket_id: TICKET_ID, patch: validPatch, ticket_create: true },
    { patch: validPatch },
    { ticket_id: '', patch: validPatch },
    { ticket_id: 'not-a-uuid', patch: validPatch },
    { ticket_id: 123, patch: validPatch },
    { ticket_id: ` ${TICKET_ID}`, patch: validPatch },
  ];

  for (const body of badBodies) {
    const { handler, storeCalls } = setupTickets();
    const response = await handler(
      makeRequest({ pathname: '/functions/v1/tickets-update', body }),
    );
    const { text, body: parsed } = await readJson(response);
    assert.equal(response.status, 400, JSON.stringify(body));
    assert.deepEqual(parsed, { ok: false, error: 'invalid_request' });
    assert.equal(storeCalls.length, 0);
    assertNoLeaks(text);
  }
});

test('19. tickets-update preserves combined estimate-close patch and only provided keys', async () => {
  const combined = setupTickets();
  const combinedRes = await combined.handler(
    makeRequest({
      pathname: '/functions/v1/tickets-update',
      body: {
        ticket_id: TICKET_ID,
        patch: {
          status: 'closed',
          outcome: 'won',
          resolution_note: 'Called after visit',
          note: 'Done',
        },
      },
    }),
  );
  assert.equal(combinedRes.status, 200);
  assert.deepEqual(combined.storeCalls[0], {
    actor: USER_ID,
    ticketId: TICKET_ID,
    patch: {
      status: 'closed',
      outcome: 'won',
      resolution_note: 'Called after visit',
      note: 'Done',
    },
  });

  const noteOnly = setupTickets();
  const noteRes = await noteOnly.handler(
    makeRequest({
      pathname: '/functions/v1/tickets-update',
      body: { ticket_id: TICKET_ID, patch: { note: 'N' } },
    }),
  );
  assert.equal(noteRes.status, 200);
  assert.deepEqual(noteOnly.storeCalls[0].patch, { note: 'N' });

  const nullable = setupTickets();
  const nullableRes = await nullable.handler(
    makeRequest({
      pathname: '/functions/v1/tickets-update',
      body: { ticket_id: TICKET_ID, patch: { status: 'resolved', outcome: null } },
    }),
  );
  assert.equal(nullableRes.status, 200);
  assert.deepEqual(nullable.storeCalls[0].patch, { status: 'resolved', outcome: null });
});

test('20. tickets-update maps store failure codes including forbidden/transition/close errors', async () => {
  const expected = {
    forbidden_actor: [403, 'forbidden'],
    invalid_ticket_transition: [400, 'invalid_ticket_transition'],
    invalid_ticket_close: [400, 'invalid_ticket_close'],
    ticket_not_found: [404, 'ticket_not_found'],
    invalid_status: [400, 'invalid_status'],
    invalid_outcome: [400, 'invalid_outcome'],
    invalid_reason: [400, 'invalid_reason'],
    invalid_note: [400, 'invalid_note'],
    invalid_payload: [400, 'invalid_payload'],
    rpc_error: [500, 'internal_error'],
    store_error: [500, 'internal_error'],
    [`boom ${PHONE} ${SUMMARY}`]: [500, 'internal_error'],
  };

  for (const [code, [status, error]] of Object.entries(expected)) {
    const { handler, storeCalls } = setupTickets({
      updateTicket: async () => ({ ok: false, error: code }),
    });
    const response = await handler(
      makeRequest({
        pathname: '/functions/v1/tickets-update',
        body: { ticket_id: TICKET_ID, patch: { status: 'in_progress' } },
      }),
    );
    const { text, body } = await readJson(response);
    assert.equal(response.status, status, code);
    assert.deepEqual(body, { ok: false, error }, code);
    assert.equal(storeCalls.length, 1, code);
    assertNoLeaks(text);
  }
});

test('21. tickets-update rejects invalid store result shapes and thrown/non-object results', async () => {
  const badSuccessShapes = [
    { ok: true, data: { ok: false } },
    { ok: true, data: { ok: 'true' } },
    { ok: true, data: { changed: true } },
    { ok: true, data: null },
    { ok: true, data: 'text' },
    { ok: true, data: [1, 2] },
    { ok: true },
  ];
  for (const result of badSuccessShapes) {
    const { handler } = setupTickets({ updateTicket: async () => result });
    const response = await handler(
      makeRequest({
        pathname: '/functions/v1/tickets-update',
        body: { ticket_id: TICKET_ID, patch: { status: 'in_progress' } },
      }),
    );
    const { text, body } = await readJson(response);
    assert.equal(response.status, 500, JSON.stringify(result));
    assert.deepEqual(body, { ok: false, error: 'invalid_response' });
    assertNoLeaks(text);
  }

  const thrown = setupTickets({
    updateTicket: async () => {
      throw new Error(`db exploded ${PHONE} ${SUMMARY} ${TOKEN}`);
    },
  });
  const thrownRes = await thrown.handler(
    makeRequest({
      pathname: '/functions/v1/tickets-update',
      body: { ticket_id: TICKET_ID, patch: { status: 'in_progress' } },
    }),
  );
  const thrownJson = await readJson(thrownRes);
  assert.equal(thrownRes.status, 500);
  assert.deepEqual(thrownJson.body, { ok: false, error: 'internal_error' });
  assertNoLeaks(thrownJson.text);

  for (const result of [null, 'text', 42, []]) {
    const { handler } = setupTickets({ updateTicket: async () => result });
    const response = await handler(
      makeRequest({
        pathname: '/functions/v1/tickets-update',
        body: { ticket_id: TICKET_ID, patch: { status: 'in_progress' } },
      }),
    );
    const { body } = await readJson(response);
    assert.equal(response.status, 500, JSON.stringify(result));
    assert.deepEqual(body, { ok: false, error: 'internal_error' });
  }
});

test('22. tickets-update HTTP paths: 405/401/403/413/400, viewer denied, agent allowed and forbidden_actor mapped', async () => {
  const validBody = { ticket_id: TICKET_ID, patch: { status: 'in_progress' } };

  const getSetup = setupTickets();
  const getRes = await getSetup.handler(
    makeRequest({ method: 'GET', pathname: '/functions/v1/tickets-update' }),
  );
  const getJson = await readJson(getRes);
  assert.equal(getRes.status, 405);
  assert.equal(getRes.headers.get('allow'), 'POST');
  assert.deepEqual(getJson.body, { ok: false, error: 'method_not_allowed' });
  assert.equal(getSetup.storeCalls.length, 0);
  assert.equal(getSetup.auth.calls.length, 0);

  for (const authorization of [null, 'Basic abc', 'Bearer ', `bearer ${TOKEN}`]) {
    const { handler, storeCalls } = setupTickets();
    const response = await handler(
      makeRequest({ pathname: '/functions/v1/tickets-update', body: validBody, authorization }),
    );
    const { text, body } = await readJson(response);
    assert.equal(response.status, 401, String(authorization));
    assert.deepEqual(body, { ok: false, error: 'unauthorized' });
    assert.equal(storeCalls.length, 0);
    assertNoLeaks(text);
  }

  const verifyNull = setupTickets({}, { verifyNull: true });
  const verifyRes = await verifyNull.handler(
    makeRequest({ pathname: '/functions/v1/tickets-update', body: validBody }),
  );
  assert.equal(verifyRes.status, 401);
  assert.equal(verifyNull.storeCalls.length, 0);

  for (const authOptions of [
    { active: false },
    { role: 'viewer' },
    { role: 'root' },
    { profile: null },
  ]) {
    const { handler, storeCalls } = setupTickets({}, authOptions);
    const response = await handler(
      makeRequest({ pathname: '/functions/v1/tickets-update', body: validBody }),
    );
    const { body } = await readJson(response);
    assert.equal(response.status, 403, JSON.stringify(authOptions));
    assert.deepEqual(body, { ok: false, error: 'forbidden' });
    assert.equal(storeCalls.length, 0);
  }

  for (const role of ['agent', 'manager']) {
    const { handler, storeCalls } = setupTickets({}, { role });
    const response = await handler(
      makeRequest({ pathname: '/functions/v1/tickets-update', body: validBody }),
    );
    assert.equal(response.status, 200, role);
    assert.equal(storeCalls.length, 1, role);
    assert.equal(storeCalls[0].actor, USER_ID, role);
  }

  const agentForbidden = setupTickets(
    { updateTicket: async () => ({ ok: false, error: 'forbidden_actor' }) },
    { role: 'agent' },
  );
  const agentForbiddenRes = await agentForbidden.handler(
    makeRequest({ pathname: '/functions/v1/tickets-update', body: validBody }),
  );
  const agentForbiddenJson = await readJson(agentForbiddenRes);
  assert.equal(agentForbiddenRes.status, 403);
  assert.deepEqual(agentForbiddenJson.body, { ok: false, error: 'forbidden' });

  const over = setupTickets();
  const overRes = await over.handler(
    makeRequest({
      pathname: '/functions/v1/tickets-update',
      body: { ticket_id: TICKET_ID, patch: { note: 'x'.repeat(66000) } },
    }),
  );
  const overJson = await readJson(overRes);
  assert.equal(overRes.status, 413);
  assert.deepEqual(overJson.body, { ok: false, error: 'payload_too_large' });
  assert.equal(over.storeCalls.length, 0);

  for (const body of [`{bad json ${TOKEN} ${PHONE} ${SUMMARY}`, '[]', 'null', '"text"']) {
    const malformed = setupTickets();
    const response = await malformed.handler(
      makeRequest({ pathname: '/functions/v1/tickets-update', body }),
    );
    const { text, body: parsed } = await readJson(response);
    assert.equal(response.status, 400, body.slice(0, 20));
    assert.deepEqual(parsed, { ok: false, error: 'invalid_json' });
    assert.equal(malformed.storeCalls.length, 0);
    assertNoLeaks(text);
  }
});

test('23. tickets-update responses never leak token/PII/raw errors and handlers emit no console output', async () => {
  const captured = await captureLogs(async () => {
    const bodies = [];

    const ok = setupTickets();
    const okRes = await ok.handler(
      makeRequest({
        pathname: '/functions/v1/tickets-update',
        body: { ticket_id: TICKET_ID, patch: { status: 'in_progress' } },
      }),
    );
    bodies.push({ status: okRes.status, text: await okRes.text() });

    const storeFail = setupTickets({
      updateTicket: async () => {
        throw new Error(`boom ${PHONE} ${SUMMARY} ${TOKEN}`);
      },
    });
    const failRes = await storeFail.handler(
      makeRequest({
        pathname: '/functions/v1/tickets-update',
        body: { ticket_id: TICKET_ID, patch: { note: SUMMARY } },
      }),
    );
    bodies.push({ status: failRes.status, text: await failRes.text() });

    const malformed = await ok.handler(
      makeRequest({
        pathname: '/functions/v1/tickets-update',
        body: `not json ${PHONE} ${SUMMARY} ${TOKEN}`,
      }),
    );
    bodies.push({ status: malformed.status, text: await malformed.text() });

    const unauth = await ok.handler(
      makeRequest({
        pathname: '/functions/v1/tickets-update',
        body: { ticket_id: TICKET_ID, patch: { status: 'in_progress' } },
        authorization: null,
      }),
    );
    bodies.push({ status: unauth.status, text: await unauth.text() });

    const viewer = setupTickets({}, { role: 'viewer' });
    const viewerRes = await viewer.handler(
      makeRequest({
        pathname: '/functions/v1/tickets-update',
        body: { ticket_id: TICKET_ID, patch: { status: 'in_progress' } },
      }),
    );
    bodies.push({ status: viewerRes.status, text: await viewerRes.text() });

    return bodies;
  });

  assert.deepEqual(
    captured.value.map((item) => item.status),
    [200, 500, 400, 401, 403],
  );
  for (const body of captured.value) {
    assertNoLeaks(body.text);
  }
  assert.equal(captured.lines.length, 0, `unexpected console output: ${captured.lines.join(' | ')}`);
});

// ---------------------------------------------------------------------------
// Static source assertions for both handlers
// ---------------------------------------------------------------------------

test('24. handlers stay pure, reuse shared helpers/enums and hold no secrets, logs or direct access', () => {
  const reviewSource = read(CALL_REVIEW_PATH);
  const ticketsSource = read(TICKETS_PATH);

  for (const [label, source] of [
    ['call-review-handler.ts', reviewSource],
    ['tickets-handler.ts', ticketsSource],
  ]) {
    assert.ok(!source.includes('node:'), `${label} must not import node builtins`);
    assert.ok(!source.includes('process.env'), `${label} must not read process.env`);
    assert.ok(!source.includes('Deno.env'), `${label} must not read Deno.env`);
    assert.ok(!source.includes('Deno.'), `${label} must not use the Deno namespace`);
    assert.ok(!source.includes('fetch('), `${label} must not call fetch`);
    assert.ok(!source.includes('console.'), `${label} must not log`);
    assert.ok(!source.includes('enum '), `${label} must not declare tsc-only enums`);
    assert.ok(!source.includes('namespace '), `${label} must not declare namespaces`);
    assert.ok(!source.includes('.from('), `${label} must not access tables`);
    assert.ok(!source.includes('.rpc('), `${label} must not call RPCs directly`);
    assert.ok(!source.includes('Deno.serve'), `${label} must not serve HTTP`);
    assert.ok(!source.includes('.env.local'), `${label} must not reference env files`);
    assert.ok(
      !source.includes('SUPABASE_SERVICE_ROLE_KEY'),
      `${label} must not reference service-role env names`,
    );
    assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(source), `${label} must not hold sk_ literals`);
    assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(source), `${label} must not hold whsec_ literals`);
    assert.ok(
      !/Bearer\s+[A-Za-z0-9._-]{10,}/.test(source),
      `${label} must not hold bearer token literals`,
    );
    assert.ok(
      !source.includes('--no-verify-jwt'),
      `${label} must not contain deploy flags`,
    );
    assert.ok(source.includes("from './dashboard-auth.ts'"), `${label} imports dashboard-auth.ts`);
    for (const helper of [
      'authenticateDashboardRequest',
      'readJsonBody',
      'methodNotAllowed',
      'jsonResponse',
      'mapStoreFailure',
    ]) {
      assert.ok(source.includes(helper), `${label} must use shared helper ${helper}`);
    }
  }

  assert.match(
    reviewSource,
    /import\s*\{\s*OUTPUT_VARIABLE_ENUMS\s*\}\s*from\s*'\.\/agent-variables\.ts'/,
    'call-review-handler.ts must import OUTPUT_VARIABLE_ENUMS from agent-variables.ts',
  );
  for (const outcome of OUTPUT_VARIABLE_ENUMS.call_outcome) {
    assert.ok(
      !reviewSource.includes(outcome),
      `call-review-handler.ts must not contain the outcome literal ${outcome}`,
    );
  }
  for (const needle of [
    'export interface CallReviewInput',
    'export interface CallReviewStore',
    'export function createCallReviewHandler',
    'reviewCall(',
    'roles: [',
    "'admin'",
    "'manager'",
    "'agent'",
  ]) {
    assert.ok(reviewSource.includes(needle), `call-review-handler.ts must contain: ${needle}`);
  }

  for (const needle of [
    'export interface TicketsStore',
    'export function createTicketsUpdateHandler',
    'updateTicket(',
    'roles: [',
    "'admin'",
    "'manager'",
    "'agent'",
  ]) {
    assert.ok(ticketsSource.includes(needle), `tickets-handler.ts must contain: ${needle}`);
  }
  assert.ok(
    !ticketsSource.includes('assigned_to'),
    'tickets-handler.ts must not accept or reference assignment fields',
  );
  assert.ok(
    !ticketsSource.includes('assignee'),
    'tickets-handler.ts must not accept or reference assignment fields',
  );
  assert.ok(
    !ticketsSource.includes('tickets-create'),
    'tickets-handler.ts must not reference ticket creation',
  );
  assert.ok(
    !ticketsSource.includes('.insert('),
    'tickets-handler.ts must not perform direct inserts',
  );
  assert.ok(
    !ticketsSource.includes('invalid_ticket_transition') &&
      !ticketsSource.includes('invalid_ticket_close'),
    'tickets-handler.ts must not duplicate SQL transition/estimate-close rules',
  );
});

// ---------------------------------------------------------------------------
// Static source assertions for both thin Deno entries
// ---------------------------------------------------------------------------

const ENTRIES = [
  {
    label: 'call-review',
    file: 'supabase/functions/call-review/index.ts',
    handlerName: 'createCallReviewHandler',
    handlerModule: 'call-review-handler.ts',
    handlerFile: '../_shared/call-review-handler.ts',
    requirements: ['UI-03', 'UI-14', 'CALLER-06'],
    otherHandlerName: 'createTicketsUpdateHandler',
    otherHandlerModule: 'tickets-handler.ts',
    sharedModules: ['call-review-handler.ts', 'dashboard-auth-supabase.ts', 'dashboard-store-supabase.ts'],
  },
  {
    label: 'tickets-update',
    file: 'supabase/functions/tickets-update/index.ts',
    handlerName: 'createTicketsUpdateHandler',
    handlerModule: 'tickets-handler.ts',
    handlerFile: '../_shared/tickets-handler.ts',
    requirements: ['UI-05', 'UI-14', 'TICKET-05', 'TICKET-08'],
    otherHandlerName: 'createCallReviewHandler',
    otherHandlerModule: 'call-review-handler.ts',
    sharedModules: ['dashboard-auth-supabase.ts', 'dashboard-store-supabase.ts', 'tickets-handler.ts'],
  },
];

function envReads(source) {
  return [...source.matchAll(/Deno\.env\.get\('([^']+)'\)/g)]
    .map((match) => match[1])
    .sort();
}

test('25. both entries exist and wire pinned supabase-js, dashboard adapters and the exact handler factory', () => {
  for (const entry of ENTRIES) {
    assert.ok(existsSync(path.join(root, entry.file)), `${entry.label} entry must exist`);
    const source = read(entry.file);

    assert.ok(
      source.includes("import { createClient } from 'npm:@supabase/supabase-js@2.120.1';"),
      `${entry.label} imports pinned createClient`,
    );
    const versions = [...source.matchAll(/npm:@supabase\/supabase-js@([^']+)/g)].map(
      (match) => match[1],
    );
    assert.deepEqual(versions, ['2.120.1'], `${entry.label} imports only the pinned version`);
    assert.ok(!/supabase-js@3/.test(source), `${entry.label} must not import supabase-js v3`);
    assert.ok(
      !/supabase-js@2\.120\.1-/.test(source),
      `${entry.label} must not import a prerelease`,
    );

    assert.ok(
      source.includes(`import { ${entry.handlerName} } from '${entry.handlerFile}';`),
      `${entry.label} imports ${entry.handlerName} from the exact handler file`,
    );
    assert.ok(
      source.includes("from '../_shared/dashboard-auth-supabase.ts'") &&
        source.includes('createSupabaseDashboardAuth'),
      `${entry.label} imports the Supabase dashboard auth adapter`,
    );
    assert.ok(
      source.includes("from '../_shared/dashboard-store-supabase.ts'") &&
        source.includes('createSupabaseDashboardStore'),
      `${entry.label} imports the Supabase dashboard store adapter`,
    );
    assert.ok(source.includes('createSupabaseDashboardAuth(client)'));
    assert.ok(source.includes('createSupabaseDashboardStore(client)'));
    assert.ok(source.includes(`${entry.handlerName}({`));
    assert.equal(
      (source.match(new RegExp(`${entry.handlerName}\\(`, 'g')) ?? []).length,
      1,
      `${entry.label} calls exactly one handler factory`,
    );
    assert.ok(source.includes('Deno.serve('));
    assert.ok(source.includes('handler(req)'));
    assert.match(source, /createClient\(supabaseUrl, serviceRoleKey,\s*\{/);
    assert.ok(source.includes('persistSession: false'));
    assert.ok(source.includes('autoRefreshToken: false'));

    const sharedModules = [...source.matchAll(/from '\.\.\/_shared\/([^']+)'/g)]
      .map((match) => match[1])
      .sort();
    assert.deepEqual(sharedModules, entry.sharedModules, `${entry.label} imports only its shared modules`);
    assert.ok(
      !source.includes(entry.otherHandlerName) && !source.includes(entry.otherHandlerModule),
      `${entry.label} must not import or mention the other entry's handler`,
    );
  }
});

test('26. entries read only SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY via Deno.env.get', () => {
  for (const entry of ENTRIES) {
    const source = read(entry.file);
    assert.deepEqual(envReads(source), ['SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_URL'], entry.label);
    assert.equal(
      (source.match(/Deno\.env\.get\(/g) ?? []).length,
      2,
      `${entry.label} makes exactly two env reads`,
    );
    for (const allowed of ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY']) {
      assert.ok(
        source.includes(`Deno.env.get('${allowed}')`),
        `${entry.label} reads ${allowed} via Deno.env.get`,
      );
    }
    for (const forbidden of [
      'SARVAM_API_KEY',
      'TOOL_SECRET',
      'CRON_SECRET',
      'SARVAM_WEBHOOK_SIGNING_SECRET',
      'TICKET_TOOL_MODE',
      'START_HOOK_MODE',
      'SUPABASE_ANON_KEY',
      'api_key',
    ]) {
      assert.ok(
        !source.includes(forbidden),
        `${entry.label} must not reference ${forbidden}`,
      );
    }
  }
});

test('27. entry comments document route, requirements, --no-verify-jwt and handler-side Bearer active-profile auth', () => {
  for (const entry of ENTRIES) {
    const source = read(entry.file);
    assert.ok(source.includes(`/functions/v1/${entry.label}`), `${entry.label} documents its route`);
    for (const requirement of entry.requirements) {
      assert.ok(source.includes(requirement), `${entry.label} documents ${requirement}`);
    }
    assert.ok(source.includes('--no-verify-jwt'), `${entry.label} documents --no-verify-jwt`);
    assert.ok(source.includes('Bearer'), `${entry.label} documents Bearer auth`);
    assert.ok(source.includes('active profile'), `${entry.label} documents active profile check`);
    assert.ok(source.includes('getUser'), `${entry.label} documents Supabase Auth getUser`);

    for (const inline of [
      'JSON.parse',
      'readJsonBody',
      'authenticateDashboardRequest',
      'x-tool-secret',
      'x-cron-secret',
      'Sarvam-Signature',
    ]) {
      assert.ok(
        !source.includes(inline),
        `${entry.label} must not inline request logic or other routes (${inline})`,
      );
    }
  }
});

test('28. entries stay thin and hold no console, fetch, direct auth/table/RPC access, secret literals or interpolation', () => {
  for (const entry of ENTRIES) {
    const source = read(entry.file);
    for (const token of [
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
      'node:',
    ]) {
      assert.ok(!source.includes(token), `${entry.label} must not contain ${token}`);
    }
    assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(source), `${entry.label} must not hold sk_ literals`);
    assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(source), `${entry.label} must not hold whsec_ literals`);
    assert.ok(
      !/Bearer\s+[A-Za-z0-9._-]{10,}/.test(source),
      `${entry.label} must not hold bearer token literals`,
    );
    assert.ok(!source.includes('${'), `${entry.label} must not use string interpolation`);
    for (const forbiddenLogic of ['.insert(', '.update(', '.delete(', '.upsert(', 'JSON.parse(']) {
      assert.ok(!source.includes(forbiddenLogic), `${entry.label} must not contain ${forbiddenLogic}`);
    }
  }
});

test('29. misconfigured guard is a constant response with no env identifiers or interpolation', () => {
  for (const entry of ENTRIES) {
    const source = read(entry.file);
    assert.ok(source.includes("error: 'server_misconfigured'"));
    assert.ok(
      source.includes("JSON.stringify({ ok: false, error: 'server_misconfigured' })"),
      `${entry.label} guard returns the constant misconfigured body`,
    );
    assert.ok(
      !/JSON\.stringify\(\{[^}]*\b(supabaseUrl|serviceRoleKey)\b/.test(source),
      `${entry.label} must not put env values in a response body`,
    );

    const lines = source.split(/\r?\n/);
    const guardLine = lines.find((line) => line.includes("error: 'server_misconfigured'"));
    assert.ok(guardLine, `${entry.label} guard line exists`);
    const responseLine = lines.find((line) => line.includes('new Response('));
    assert.ok(responseLine, `${entry.label} response construction line exists`);
    for (const envValueName of ['supabaseUrl', 'serviceRoleKey']) {
      assert.ok(
        !guardLine.includes(envValueName),
        `${entry.label} guard line must not reference ${envValueName}`,
      );
      assert.ok(
        !responseLine.includes(envValueName),
        `${entry.label} response line must not reference ${envValueName}`,
      );
    }
    assert.equal(
      (source.match(/new Response\(/g) ?? []).length,
      1,
      `${entry.label} has exactly one Response construction helper`,
    );
    assert.ok(
      source.includes('Deno.serve((req) => misconfiguredResponse(req));'),
      `${entry.label} serves the constant guard when misconfigured`,
    );
    assert.ok(
      source.includes('Deno.serve((req) => handler(req));'),
      `${entry.label} delegates normal requests to the handler`,
    );
    assert.ok(source.includes("req.method === 'OPTIONS'"), `${entry.label} guard handles OPTIONS`);
    assert.ok(source.includes("'access-control-allow-origin': '*'"), `${entry.label} guard sets allow-origin`);
    assert.ok(source.includes("'access-control-allow-methods': 'POST, OPTIONS'"), `${entry.label} guard sets allow-methods`);
    assert.ok(
      source.includes("'access-control-allow-headers': 'authorization, apikey, content-type'"),
      `${entry.label} guard sets allow-headers`,
    );
    assert.ok(source.includes('status: 204'), `${entry.label} guard returns 204 for OPTIONS`);
    assert.ok(source.includes('status: 500'), `${entry.label} guard returns 500 when misconfigured`);
  }
});

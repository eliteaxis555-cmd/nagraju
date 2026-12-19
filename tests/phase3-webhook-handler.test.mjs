// Zero-dependency mocked-store tests for the Phase 3 webhook and retry HTTP
// processor core (PIPE-01, PIPE-02, PIPE-03, PIPE-09, PIPE-11, PRIV-01).
// Run with: node --test tests/phase3-webhook-handler.test.mjs
//
// All stores are in-memory mocks; no network, database, credentials or env
// file reads are used. The signing/cron secrets below are synthetic test
// literals only.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { computeSarvamSignature } from '../supabase/functions/_shared/webhook-signature.ts';
import {
  MAX_EVENT_TRIES,
  MAX_WEBHOOK_BODY_BYTES,
  RETRY_BATCH_LIMIT,
  STALE_RECEIVED_SECONDS,
  WEBHOOK_SOURCE,
  constantTimeEqualString,
  createRetryHandler,
  createWebhookHandler,
  processStoredEvent,
  sanitiseErrorText,
} from '../supabase/functions/_shared/webhook-processor.ts';
import { OUTPUT_VARIABLE_NAMES } from '../supabase/functions/_shared/agent-variables.ts';
import { EXPIRED_TIMESTAMP_MARGIN_SEC } from '../scripts/webhook-fixture.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const TEST_SECRET = 'synthetic_webhook_secret_for_tests_only';
const CRON_SECRET = 'synthetic_cron_secret_for_tests_only';
const NOW_SEC = 1766100000;
const TEST_PHONE = '+919000000001';
const TEST_PHONE_DIGITS = '9000000001';
const CARD_TEXT = 'my card is 4111 1111 1111 1111 please';
const REDACTED_CARD_TEXT = 'my card is **** **** **** **** please';

const RATES = [
  { effective_from: '2026-12-18', client_rate_per_min: 5, increment_sec: 60 },
  { effective_from: '2026-12-19', client_rate_per_min: 7, increment_sec: 60 },
];

const CATALOG = [
  {
    category: 'switches',
    brand: 'Legrand',
    series: 'Allzy',
    price: 23,
    price_approx: false,
    price_unit: 'per module',
    needs_confirmation: false,
    active: true,
  },
];

function makeVars(overrides = {}) {
  const out = {};
  for (const name of OUTPUT_VARIABLE_NAMES) out[name] = '';
  return {
    ...out,
    call_intent: 'branch_info',
    call_outcome: 'info_given',
    product_category: 'none',
    visit_branch: 'none',
    estimate_required: 'not_asked',
    sentiment: 'neutral',
    urgency: 'normal',
    callback_requested: 'no',
    do_not_call: 'no',
    ticket_needed: 'no',
    call_summary: 'Synthetic call summary',
    ...overrides,
  };
}

function makePayload(overrides = {}) {
  return {
    app_id: 'synthetic_app',
    app_version: 3,
    deployment_id: 'synthetic_deployment',
    interaction_id: '20261219/synthetic-handler-1',
    user_phone_number: TEST_PHONE,
    agent_phone_number: '+919000000099',
    duration: 45,
    output_agent_variables: makeVars(),
    final_agent_variables: {},
    start_datetime: '2026-12-19T10:00:00+05:30',
    end_datetime: '2026-12-19T10:00:45+05:30',
    interaction_transcript: [{ role: 'user', en_text: CARD_TEXT }],
    metadata: {},
    ...overrides,
  };
}

function makeStore(overrides = {}) {
  const calls = [];
  const defaults = {
    insertRawEvent: async () => ({ id: 42 }),
    getSettings: async () => ({
      deployment_id: null,
      mask_pii: true,
      scoring: {},
      languages: ['English', 'Telugu', 'Hindi'],
      published_catalog_version: 1,
    }),
    getContactByPhone: async () => null,
    getRates: async () => RATES,
    getConfirmedCatalog: async () => CATALOG,
    applyEvent: async () => ({ ok: true, summary: { ok: true } }),
    markEventFailed: async () => ({ tries: 1 }),
    markEventIgnored: async () => undefined,
    listRetryCandidates: async () => [],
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

function makeWebhookHandler(store, overrides = {}) {
  return createWebhookHandler({
    store,
    secret: TEST_SECRET,
    now: () => NOW_SEC,
    ...overrides,
  });
}

async function signedRequest(options = {}) {
  const {
    body,
    secret = TEST_SECRET,
    timestamp = NOW_SEC,
    sign = true,
    signatureHeader,
    timestampHeader,
    tamperBody = false,
    method = 'POST',
  } = options;
  const rawBody = typeof body === 'string' ? body : JSON.stringify(body);
  const ts = String(timestamp);
  const sig = await computeSarvamSignature(rawBody, ts, secret);
  const headers = { 'content-type': 'application/json' };
  if (sign) {
    headers['sarvam-signature'] = `sha256=${sig}`;
    headers['sarvam-timestamp'] = ts;
  }
  if (signatureHeader !== undefined) {
    if (signatureHeader === null) delete headers['sarvam-signature'];
    else headers['sarvam-signature'] = signatureHeader;
  }
  if (timestampHeader !== undefined) {
    if (timestampHeader === null) delete headers['sarvam-timestamp'];
    else headers['sarvam-timestamp'] = timestampHeader;
  }
  const sendBody = tamperBody ? `${rawBody} ` : rawBody;
  return new Request('https://project.test/functions/v1/webhook-sarvam', {
    method,
    headers,
    body: method === 'GET' || method === 'HEAD' ? undefined : sendBody,
  });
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

function retryRequest(secretHeader, method = 'POST') {
  const headers = {};
  if (secretHeader !== undefined) headers['x-cron-secret'] = secretHeader;
  return new Request('https://project.test/functions/v1/retry-events', {
    method,
    headers,
  });
}

// ---------------------------------------------------------------------------
// Webhook intake
// ---------------------------------------------------------------------------

test('1. constants and valid signed payload saves raw first, normalises and applies', async () => {
  assert.equal(MAX_EVENT_TRIES, 5);
  assert.equal(RETRY_BATCH_LIMIT, 10);
  assert.equal(STALE_RECEIVED_SECONDS, 120);
  assert.equal(WEBHOOK_SOURCE, 'sarvam');

  const payload = makePayload();
  const { store, calls } = makeStore();
  const handler = makeWebhookHandler(store);
  const request = await signedRequest({ body: payload });
  const { value: res } = await captureLogs(() => handler(request));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, state: 'processed' });

  assert.deepEqual(
    calls.map((call) => call.method),
    [
      'insertRawEvent',
      'getSettings',
      'getContactByPhone',
      'getRates',
      'getConfirmedCatalog',
      'applyEvent',
    ],
  );

  const insertInput = calls[0].args[0];
  assert.equal(insertInput.source, 'sarvam');
  assert.equal(insertInput.interaction_id, payload.interaction_id);
  assert.deepEqual(insertInput.payload, payload);
  assert.deepEqual(calls[1].args, []);
  assert.deepEqual(calls[2].args, [TEST_PHONE]);
  assert.deepEqual(calls[3].args, []);
  assert.deepEqual(calls[4].args, []);

  const [eventId, envelope] = calls[5].args;
  assert.equal(eventId, 42);
  assert.equal(envelope.interaction_id, payload.interaction_id);
  assert.equal(envelope.phone_e164, TEST_PHONE);
  assert.equal(Object.keys(envelope.variables).length, 26);
  for (const key of [
    'interaction_id',
    'phone_e164',
    'variables',
    'ticket_plan',
    'callback',
    'score_plan',
    'wallet_plan',
    'review_flags',
    'transcript',
  ]) {
    assert.ok(Object.prototype.hasOwnProperty.call(envelope, key), `expected key ${key}`);
  }
  // Rates from the store are applied (IST date 2026-12-19 -> 7/min, 45s -> 1 min).
  assert.equal(envelope.wallet_plan.billed_minutes, 1);
  assert.equal(envelope.wallet_plan.charge, 7);
  assert.equal(envelope.wallet_plan.rate_effective_from, '2026-12-19');
  // Default settings.mask_pii true masks card-like digits in the transcript.
  assert.equal(envelope.transcript[0].en_text, REDACTED_CARD_TEXT);
});

test('2. mask_pii false leaves the transcript unmasked while null/undefined masks', async () => {
  const falseSettings = {
    deployment_id: null,
    mask_pii: false,
    scoring: {},
    languages: null,
    published_catalog_version: 1,
  };
  const { store: falseStore, calls: falseCalls } = makeStore({
    getSettings: async () => falseSettings,
  });
  const falseHandler = makeWebhookHandler(falseStore);
  const falseReq = await signedRequest({ body: makePayload() });
  const { value: falseRes } = await captureLogs(() => falseHandler(falseReq));
  assert.equal(falseRes.status, 200);
  const falseApply = falseCalls.find((call) => call.method === 'applyEvent');
  assert.equal(falseApply.args[1].transcript[0].en_text, CARD_TEXT);

  const nullSettings = { ...falseSettings, mask_pii: null };
  const { store: nullStore, calls: nullCalls } = makeStore({
    getSettings: async () => nullSettings,
  });
  const nullHandler = makeWebhookHandler(nullStore);
  const nullReq = await signedRequest({ body: makePayload() });
  const { value: nullRes } = await captureLogs(() => nullHandler(nullReq));
  assert.equal(nullRes.status, 200);
  const nullApply = nullCalls.find((call) => call.method === 'applyEvent');
  assert.equal(nullApply.args[1].transcript[0].en_text, REDACTED_CARD_TEXT);
});

test('3. repeat-caller scoring, languages and confirmed catalog context reach normalisation', async () => {
  const payload = makePayload({
    language: 'Hindi',
    output_agent_variables: makeVars({
      call_intent: 'price_enquiry',
      call_outcome: 'info_given',
      brand: 'Legrand',
      series: 'Allzy',
      quoted_items: 'Legrand Allzy ₹23 per module',
    }),
  });
  const { store, calls } = makeStore({
    getSettings: async () => ({
      deployment_id: null,
      mask_pii: true,
      scoring: {},
      languages: ['English', 7, null, 'Telugu'],
      published_catalog_version: 1,
    }),
    getContactByPhone: async () => ({
      id: 'contact-1',
      last_call_at: '2026-12-17T10:00:00+05:30',
    }),
  });
  const handler = makeWebhookHandler(store);
  const request = await signedRequest({ body: payload });
  const { value: res } = await captureLogs(() => handler(request));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, state: 'processed' });

  const applyCall = calls.find((call) => call.method === 'applyEvent');
  const envelope = applyCall.args[1];
  assert.ok(envelope.score_plan.computed);
  assert.ok(
    envelope.score_plan.signals.some((signal) => signal.name === 'repeat_caller_7d'),
    'repeat caller within 7 days adds the repeat_caller_7d signal',
  );
  assert.ok(
    envelope.review_flags.includes('wrong_language'),
    'languages list (strings only) flags an unsupported language',
  );
  assert.equal(envelope.quote_check.mismatch, false);
  assert.deepEqual(envelope.quote_check.matched_series, ['Allzy']);
});

test('3a. quote-check sees unconfirmed/inactive catalog rows for mention-only and priced quotes', async () => {
  const catalogWithIneligible = [
    CATALOG[0],
    {
      category: 'switches',
      brand: 'Schneider',
      series: 'Zencelo',
      price: 220,
      price_approx: false,
      price_unit: null,
      needs_confirmation: true,
      active: true,
    },
    {
      category: 'switches',
      brand: 'Anchor',
      series: 'Roma',
      price: 50,
      price_approx: false,
      price_unit: 'per module',
      needs_confirmation: false,
      active: false,
    },
  ];
  const scenarios = [
    { quoted_items: 'Schneider Zencelo', quoted_amounts: [] },
    { quoted_items: 'Schneider Zencelo ₹220', quoted_amounts: [220] },
    { quoted_items: 'Anchor Roma', quoted_amounts: [] },
  ];

  for (const scenario of scenarios) {
    const payload = makePayload({
      output_agent_variables: makeVars({
        call_intent: 'price_enquiry',
        call_outcome: 'info_given',
        brand: scenario.quoted_items.split(' ')[0],
        series: scenario.quoted_items.split(' ')[1],
        quoted_items: scenario.quoted_items,
      }),
    });
    const { store, calls } = makeStore({
      getConfirmedCatalog: async () => catalogWithIneligible,
    });
    const handler = makeWebhookHandler(store);
    const request = await signedRequest({ body: payload });
    const { value: res } = await captureLogs(() => handler(request));
    assert.equal(res.status, 200, scenario.quoted_items);
    const applyCall = calls.find((call) => call.method === 'applyEvent');
    assert.ok(applyCall, scenario.quoted_items);
    const envelope = applyCall.args[1];
    assert.equal(envelope.quote_check.mismatch, true, scenario.quoted_items);
    assert.equal(
      envelope.quote_check.reason,
      'quoted_item_unconfirmed_or_unitless',
      scenario.quoted_items,
    );
    assert.deepEqual(envelope.quote_check.quoted_amounts, scenario.quoted_amounts);
    assert.ok(
      envelope.review_flags.includes('quoted_mismatch'),
      `${scenario.quoted_items} should flag quoted_mismatch`,
    );
  }
});

test('3b. withheld caller skips the contact lookup and produces no phone number', async () => {
  const payload = makePayload({ user_phone_number: 'Withheld' });
  const { store, calls } = makeStore();
  const handler = makeWebhookHandler(store);
  const request = await signedRequest({ body: payload });
  const { value: res, lines } = await captureLogs(() => handler(request));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, state: 'processed' });
  assert.ok(!calls.some((call) => call.method === 'getContactByPhone'));
  const applyCall = calls.find((call) => call.method === 'applyEvent');
  assert.equal(applyCall.args[1].phone_e164, null);
  assert.equal(applyCall.args[1].withheld, true);
  assert.ok(!lines.join('\n').includes(TEST_PHONE_DIGITS));
});

test('4. duplicate (source, interaction_id) returns 200 duplicate and does not re-apply', async () => {
  const payload = makePayload();
  const { store, calls } = makeStore({
    insertRawEvent: async () => ({ duplicate: true }),
  });
  const handler = makeWebhookHandler(store);
  const request = await signedRequest({ body: payload });
  const { value: res } = await captureLogs(() => handler(request));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, duplicate: true });
  assert.deepEqual(calls.map((call) => call.method), ['insertRawEvent']);
});

test('5. only raw-save failure returns 500 and apply is never called', async () => {
  const failures = [
    async () => ({ error: 'insert failed' }),
    async () => {
      throw new Error(`db down ${TEST_PHONE}`);
    },
  ];
  for (const impl of failures) {
    const { store, calls } = makeStore({ insertRawEvent: impl });
    const handler = makeWebhookHandler(store);
    const request = await signedRequest({ body: makePayload() });
    const { value: res, lines } = await captureLogs(() => handler(request));
    assert.equal(res.status, 500);
    const bodyText = await res.text();
    assert.deepEqual(JSON.parse(bodyText), { ok: false, error: 'raw_save_failed' });
    assert.ok(!calls.some((call) => call.method === 'applyEvent'));
    assert.ok(!calls.some((call) => call.method === 'markEventFailed'));
    const all = bodyText + '\n' + lines.join('\n');
    assert.ok(!all.includes(TEST_PHONE_DIGITS));
    assert.ok(!all.includes(TEST_SECRET));
  }
});

test('6. apply failure marks the event failed with a sanitised capped error and returns 200', async () => {
  const rawError = `boom ${TEST_PHONE} 4111 1111 1111 1111 ${'z'.repeat(700)}`;
  const { store, calls } = makeStore({
    applyEvent: async () => ({ ok: false, error: rawError }),
  });
  const handler = makeWebhookHandler(store);
  const request = await signedRequest({ body: makePayload() });
  const { value: res, lines } = await captureLogs(() => handler(request));
  assert.equal(res.status, 200);
  const bodyText = await res.text();
  assert.deepEqual(JSON.parse(bodyText), { ok: true, state: 'failed' });
  assert.ok(!bodyText.includes('boom'));
  assert.ok(!bodyText.includes(TEST_PHONE_DIGITS));
  assert.ok(!bodyText.includes('4111'));
  assert.ok(!bodyText.includes(TEST_SECRET));

  const markCall = calls.find((call) => call.method === 'markEventFailed');
  assert.ok(markCall);
  assert.equal(markCall.args[0], 42);
  const storedError = markCall.args[1];
  assert.ok(typeof storedError === 'string');
  assert.ok(storedError.length <= 500, `stored error length ${storedError.length}`);
  assert.ok(storedError.length > 0);
  assert.ok(storedError.startsWith('boom'));
  assert.ok(!storedError.includes(TEST_PHONE_DIGITS));
  assert.ok(!storedError.includes(TEST_PHONE));
  assert.ok(!storedError.includes('4111 1111'));
  assert.ok(!storedError.includes(TEST_SECRET));
  assert.ok(storedError.includes('****'));

  const all = bodyText + '\n' + lines.join('\n');
  assert.ok(!all.includes(TEST_PHONE_DIGITS));
  assert.ok(!all.includes('4111'));
  assert.ok(!all.includes(TEST_SECRET));
});

test('7. apply throw and context-load failures mark failed and still return 200', async () => {
  const scenarios = [
    {
      name: 'apply throws',
      store: {
        applyEvent: async () => {
          throw new Error(`rpc boom ${TEST_PHONE}`);
        },
      },
      expected: 'apply_threw',
      applyCalled: true,
    },
    {
      name: 'settings null',
      store: { getSettings: async () => null },
      expected: 'settings_unavailable',
      applyCalled: false,
    },
    {
      name: 'settings throws',
      store: {
        getSettings: async () => {
          throw new Error('settings down');
        },
      },
      expected: 'settings_unavailable',
      applyCalled: false,
    },
    {
      name: 'contact lookup throws',
      store: {
        getContactByPhone: async () => {
          throw new Error('contacts down');
        },
      },
      expected: 'context_load_failed',
      applyCalled: false,
    },
    {
      name: 'rates load throws',
      store: {
        getRates: async () => {
          throw new Error('rates down');
        },
      },
      expected: 'context_load_failed',
      applyCalled: false,
    },
    {
      name: 'catalog load throws',
      store: {
        getConfirmedCatalog: async () => {
          throw new Error('catalog down');
        },
      },
      expected: 'context_load_failed',
      applyCalled: false,
    },
  ];

  for (const scenario of scenarios) {
    const { store, calls } = makeStore(scenario.store);
    const handler = makeWebhookHandler(store);
    const request = await signedRequest({ body: makePayload() });
    const { value: res, lines } = await captureLogs(() => handler(request));
    assert.equal(res.status, 200, scenario.name);
    const bodyText = await res.text();
    assert.deepEqual(JSON.parse(bodyText), { ok: true, state: 'failed' }, scenario.name);
    assert.ok(!bodyText.includes(TEST_PHONE_DIGITS), scenario.name);
    assert.ok(!bodyText.includes('boom'), scenario.name);

    const markCall = calls.find((call) => call.method === 'markEventFailed');
    assert.ok(markCall, `${scenario.name} should mark the event failed`);
    assert.equal(markCall.args[0], 42);
    assert.equal(markCall.args[1], scenario.expected, scenario.name);
    assert.equal(
      calls.some((call) => call.method === 'applyEvent'),
      scenario.applyCalled,
      scenario.name,
    );
    assert.ok(!lines.join('\n').includes(TEST_PHONE_DIGITS), scenario.name);
  }
});

test('7b. a throwing markEventFailed still returns 200 failed without logging PII', async () => {
  const { store } = makeStore({
    getSettings: async () => null,
    markEventFailed: async () => {
      throw new Error(`mark failed ${TEST_PHONE}`);
    },
  });
  const handler = makeWebhookHandler(store);
  const request = await signedRequest({ body: makePayload() });
  const { value: res, lines } = await captureLogs(() => handler(request));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, state: 'failed' });
  const all = lines.join('\n');
  assert.ok(all.includes('webhook_event_mark_failed_failed'));
  assert.ok(!all.includes(TEST_PHONE_DIGITS));
  assert.ok(!all.includes(TEST_SECRET));
});

test('8. missing, wrong, expired, tampered or malformed signatures return 401 before any store call', async () => {
  const payload = makePayload();
  const { store, calls } = makeStore();
  const handler = makeWebhookHandler(store);
  const cases = [
    {
      name: 'missing signature header',
      request: await signedRequest({ body: payload, sign: false }),
      reason: 'missing_signature',
    },
    {
      name: 'empty signature header',
      request: await signedRequest({ body: payload, signatureHeader: '' }),
      reason: 'missing_signature',
    },
    {
      name: 'malformed signature header',
      request: await signedRequest({ body: payload, signatureHeader: 'sha256=nothex' }),
      reason: 'bad_signature',
    },
    {
      name: 'wrong signing secret',
      request: await signedRequest({ body: payload, secret: 'different_synthetic_secret' }),
      reason: 'bad_signature',
    },
    {
      name: 'tampered raw body',
      request: await signedRequest({ body: payload, tamperBody: true }),
      reason: 'bad_signature',
    },
    {
      name: 'tampered signature hex',
      request: await signedRequest({
        body: payload,
        signatureHeader: `sha256=${'a'.repeat(64)}`,
      }),
      reason: 'bad_signature',
    },
    {
      name: 'expired timestamp (older than 5 minutes with safe margin)',
      request: await signedRequest({
        body: payload,
        timestamp: NOW_SEC - EXPIRED_TIMESTAMP_MARGIN_SEC,
      }),
      reason: 'expired',
    },
    {
      name: 'future timestamp beyond 5 minutes with safe margin',
      request: await signedRequest({
        body: payload,
        timestamp: NOW_SEC + EXPIRED_TIMESTAMP_MARGIN_SEC,
      }),
      reason: 'expired',
    },
    {
      name: 'missing timestamp header',
      request: await signedRequest({ body: payload, timestampHeader: null }),
      reason: 'missing_timestamp',
    },
  ];

  for (const item of cases) {
    const { value: res, lines } = await captureLogs(() => handler(item.request));
    assert.equal(res.status, 401, item.name);
    const bodyText = await res.text();
    const body = JSON.parse(bodyText);
    assert.equal(body.ok, false, item.name);
    assert.equal(body.error, 'unauthorized', item.name);
    assert.equal(body.reason, item.reason, item.name);
    assert.deepEqual(Object.keys(body).sort(), ['error', 'ok', 'reason'], item.name);
    assert.ok(!bodyText.includes(TEST_SECRET), item.name);
    assert.ok(!bodyText.includes(TEST_PHONE_DIGITS), item.name);
    assert.ok(!bodyText.includes('4111'), item.name);
    assert.ok(!lines.join('\n').includes(TEST_PHONE_DIGITS), item.name);
    assert.equal(calls.length, 0, `${item.name} must not touch the store`);
  }
});

test('9. missing webhook secret returns 500 misconfigured; non-POST returns 405; no store calls', async () => {
  for (const secret of ['', '   ', undefined]) {
    const { store, calls } = makeStore();
    const handler = createWebhookHandler({ store, secret, now: () => NOW_SEC });
    const request = await signedRequest({ body: makePayload() });
    const { value: res } = await captureLogs(() => handler(request));
    assert.equal(res.status, 500);
    assert.deepEqual(await res.json(), { ok: false, error: 'server_misconfigured' });
    assert.equal(calls.length, 0);
  }

  {
    const { store, calls } = makeStore();
    const handler = makeWebhookHandler(store);
    const request = new Request('https://project.test/functions/v1/webhook-sarvam', {
      method: 'GET',
    });
    const { value: res } = await captureLogs(() => handler(request));
    assert.equal(res.status, 405);
    assert.deepEqual(await res.json(), { ok: false, error: 'method_not_allowed' });
    assert.equal(calls.length, 0);
  }
});

test('9b. oversized webhook body returns 413 before signature/JSON and without store calls', async () => {
  const { store, calls } = makeStore();
  const handler = makeWebhookHandler(store);
  const oversized = JSON.stringify({
    interaction_id: '20261219/too-large',
    pad: 'a'.repeat(MAX_WEBHOOK_BODY_BYTES),
  });
  assert.ok(Buffer.byteLength(oversized, 'utf8') > MAX_WEBHOOK_BODY_BYTES);

  const request = new Request('https://project.test/functions/v1/webhook-sarvam', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: oversized,
  });
  const { value: res, lines } = await captureLogs(() => handler(request));
  assert.equal(res.status, 413);
  assert.deepEqual(await res.json(), { ok: false, error: 'payload_too_large' });
  assert.equal(calls.length, 0);
  assert.ok(!lines.join('\n').includes('aaaa'));

  // A declared Content-Length above the cap is rejected before reading.
  const smallRequest = new Request('https://project.test/functions/v1/webhook-sarvam', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'content-length': String(MAX_WEBHOOK_BODY_BYTES + 1),
    },
    body: '{}',
  });
  const { value: declaredRes } = await captureLogs(() => handler(smallRequest));
  assert.equal(declaredRes.status, 413);
  assert.deepEqual(await declaredRes.json(), { ok: false, error: 'payload_too_large' });
  assert.equal(calls.length, 0);
});

test('10. signed invalid JSON, non-object JSON or missing interaction_id returns 400 without store calls', async () => {
  const { store, calls } = makeStore();
  const handler = makeWebhookHandler(store);

  const badJsonReq = await signedRequest({ body: '{not valid json' });
  const badJson = await captureLogs(() => handler(badJsonReq));
  assert.equal(badJson.value.status, 400);
  assert.deepEqual(await badJson.value.json(), { ok: false, error: 'invalid_json' });

  const arrayReq = await signedRequest({ body: '[1,2,3]' });
  const arrayRes = await captureLogs(() => handler(arrayReq));
  assert.equal(arrayRes.value.status, 400);
  assert.deepEqual(await arrayRes.value.json(), { ok: false, error: 'invalid_json' });

  const missingIdPayload = makePayload();
  delete missingIdPayload.interaction_id;
  const missingIdReq = await signedRequest({ body: missingIdPayload });
  const missingIdRes = await captureLogs(() => handler(missingIdReq));
  assert.equal(missingIdRes.value.status, 400);
  assert.deepEqual(await missingIdRes.value.json(), {
    ok: false,
    error: 'missing_interaction_id',
  });

  assert.equal(calls.length, 0);
});

test('11. unknown deployment is stored, marked ignored and returns 200; matching deployment processes', async () => {
  const ignoredPayload = makePayload({
    deployment_id: 'dep-B',
    interaction_id: '20261219/ignored-1',
  });
  const { store, calls } = makeStore({
    getSettings: async () => ({
      deployment_id: 'dep-A',
      mask_pii: true,
      scoring: {},
      languages: null,
      published_catalog_version: 1,
    }),
  });
  const handler = makeWebhookHandler(store);
  const request = await signedRequest({ body: ignoredPayload });
  const { value: res, lines } = await captureLogs(() => handler(request));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, state: 'ignored' });
  assert.deepEqual(
    calls.map((call) => call.method),
    ['insertRawEvent', 'getSettings', 'markEventIgnored'],
  );
  assert.deepEqual(calls[2].args, [42, 'unknown_deployment']);
  assert.ok(!calls.some((call) => call.method === 'applyEvent'));
  assert.ok(!calls.some((call) => call.method === 'getRates'));
  assert.ok(!lines.join('\n').includes(TEST_PHONE_DIGITS));

  const matchingPayload = makePayload({
    deployment_id: 'dep-A',
    interaction_id: '20261219/matching-1',
  });
  const matching = makeStore({
    getSettings: async () => ({
      deployment_id: 'dep-A',
      mask_pii: true,
      scoring: {},
      languages: null,
      published_catalog_version: 1,
    }),
  });
  const matchingHandler = makeWebhookHandler(matching.store);
  const matchingReq = await signedRequest({ body: matchingPayload });
  const { value: matchingRes } = await captureLogs(() => matchingHandler(matchingReq));
  assert.equal(matchingRes.status, 200);
  assert.deepEqual(await matchingRes.json(), { ok: true, state: 'processed' });
  assert.ok(matching.calls.some((call) => call.method === 'applyEvent'));
  assert.ok(!matching.calls.some((call) => call.method === 'markEventIgnored'));
});

// ---------------------------------------------------------------------------
// Retry reprocessor
// ---------------------------------------------------------------------------

test('12. retry handler authenticates x-cron-secret constant-time and fails closed when misconfigured', async () => {
  for (const headerValue of [
    undefined,
    '',
    'wrong-secret',
    `${CRON_SECRET}x`,
    CRON_SECRET.slice(0, -1),
  ]) {
    const { store, calls } = makeStore();
    const handler = createRetryHandler({ store, cronSecret: CRON_SECRET });
    const request = retryRequest(headerValue);
    const { value: res } = await captureLogs(() => handler(request));
    assert.equal(res.status, 401, `header ${String(headerValue)}`);
    assert.deepEqual(await res.json(), { ok: false, error: 'unauthorized' });
    assert.equal(calls.length, 0);
  }

  for (const cronSecret of ['', '   ', undefined]) {
    const { store, calls } = makeStore();
    const handler = createRetryHandler({ store, cronSecret });
    const request = retryRequest(CRON_SECRET);
    const { value: res } = await captureLogs(() => handler(request));
    assert.equal(res.status, 500);
    assert.deepEqual(await res.json(), { ok: false, error: 'server_misconfigured' });
    assert.equal(calls.length, 0);
  }

  {
    const { store, calls } = makeStore();
    const handler = createRetryHandler({ store, cronSecret: CRON_SECRET });
    const request = retryRequest(CRON_SECRET, 'GET');
    const { value: res } = await captureLogs(() => handler(request));
    assert.equal(res.status, 405);
    assert.deepEqual(await res.json(), { ok: false, error: 'method_not_allowed' });
    assert.equal(calls.length, 0);
  }
});

test('13. retry handler reprocesses failed and stale received candidates, marks failures and reports counts only', async () => {
  const candidatePayload = (id) => makePayload({ interaction_id: id });
  const candidates = [
    {
      id: 101,
      interaction_id: '20261219/retry-1',
      payload: candidatePayload('20261219/retry-1'),
      tries: 1,
      state: 'failed',
    },
    {
      id: 102,
      interaction_id: '20261219/retry-2',
      payload: candidatePayload('20261219/retry-2'),
      tries: 1,
      state: 'failed',
    },
    {
      id: 103,
      interaction_id: '20261219/retry-3',
      payload: candidatePayload('20261219/retry-3'),
      tries: 4,
      state: 'failed',
    },
    {
      id: 104,
      interaction_id: '20261219/retry-4',
      payload: candidatePayload('20261219/retry-4'),
      tries: null,
      state: 'received',
    },
  ];

  const appliedEventIds = [];
  const failedEventIds = [];
  const { store, calls } = makeStore({
    listRetryCandidates: async () => candidates,
    applyEvent: async (eventId) => {
      appliedEventIds.push(eventId);
      if (eventId === 101 || eventId === 104) return { ok: true, summary: { ok: true } };
      return { ok: false, error: `apply failed ${TEST_PHONE}` };
    },
    markEventFailed: async (eventId) => {
      failedEventIds.push(eventId);
      return { tries: eventId === 103 ? MAX_EVENT_TRIES : 2 };
    },
  });
  const handler = createRetryHandler({
    store,
    cronSecret: CRON_SECRET,
    now: () => NOW_SEC,
  });
  const request = retryRequest(CRON_SECRET);
  const { value: res, lines } = await captureLogs(() => handler(request));
  assert.equal(res.status, 200);
  const rawText = await res.text();
  const body = JSON.parse(rawText);
  assert.deepEqual(body, {
    ok: true,
    scanned: 4,
    processed: 2,
    failed: 2,
    ignored: 0,
    exhausted: 1,
  });
  assert.deepEqual(Object.keys(body).sort(), [
    'exhausted',
    'failed',
    'ignored',
    'ok',
    'processed',
    'scanned',
  ]);
  assert.deepEqual(appliedEventIds, [101, 102, 103, 104]);
  assert.deepEqual(failedEventIds, [102, 103]);
  assert.deepEqual(calls[0].args, [RETRY_BATCH_LIMIT]);

  const markCalls = calls.filter((call) => call.method === 'markEventFailed');
  assert.equal(markCalls.length, 2);
  for (const call of markCalls) {
    assert.ok(call.args[1].length <= 500);
    assert.ok(!call.args[1].includes(TEST_PHONE_DIGITS));
  }

  const all = rawText + '\n' + lines.join('\n');
  for (const forbidden of [
    TEST_PHONE,
    TEST_PHONE_DIGITS,
    '4111 1111',
    TEST_SECRET,
    CRON_SECRET,
    '20261219/retry-1',
    'Synthetic call summary',
    'my card is',
    'transcript',
  ]) {
    assert.ok(!all.includes(forbidden), `retry response/logs must not include ${forbidden}`);
  }
});

test('13b. retry exhaustion uses persisted mark tries and logs id-only when marking fails', async () => {
  const candidates = [
    {
      id: 301,
      interaction_id: '20261219/retry-persisted-low',
      payload: makePayload({ interaction_id: '20261219/retry-persisted-low' }),
      tries: 4,
      state: 'failed',
    },
    {
      id: 302,
      interaction_id: '20261219/retry-persisted-high',
      payload: makePayload({ interaction_id: '20261219/retry-persisted-high' }),
      tries: 0,
      state: 'failed',
    },
    {
      id: 303,
      interaction_id: '20261219/retry-mark-error',
      payload: makePayload({ interaction_id: '20261219/retry-mark-error' }),
      tries: 4,
      state: 'failed',
    },
  ];
  const { store } = makeStore({
    listRetryCandidates: async () => candidates,
    applyEvent: async (eventId) => ({ ok: false, error: `apply failed ${TEST_PHONE} ${eventId}` }),
    markEventFailed: async (eventId) => {
      if (eventId === 302) return { tries: MAX_EVENT_TRIES };
      if (eventId === 303) return {}; // simulated RPC error / unpersisted mark
      return { tries: 4 };
    },
  });
  const handler = createRetryHandler({
    store,
    cronSecret: CRON_SECRET,
    now: () => NOW_SEC,
  });
  const request = retryRequest(CRON_SECRET);
  const { value: res, lines } = await captureLogs(() => handler(request));
  assert.equal(res.status, 200);
  const rawText = await res.text();
  assert.deepEqual(JSON.parse(rawText), {
    ok: true,
    scanned: 3,
    processed: 0,
    failed: 3,
    ignored: 0,
    exhausted: 1, // only event 302's persisted tries reached MAX_EVENT_TRIES
  });
  const logText = lines.join('\n');
  assert.ok(logText.includes('webhook_event_mark_failed_failed'));
  assert.ok(logText.includes('"event_id":303'));
  assert.ok(!logText.includes(TEST_PHONE_DIGITS));
  assert.ok(!logText.includes(TEST_SECRET));
  assert.ok(!logText.includes(CRON_SECRET));
});

test('14. retry handler clamps the batch limit, counts ignored events and fails safely when listing fails', async () => {
  for (const [configured, expected] of [
    [undefined, 10],
    [0, 1],
    [3, 3],
    [999, 10],
    [-5, 1],
  ]) {
    const { store, calls } = makeStore({ listRetryCandidates: async () => [] });
    const handler = createRetryHandler({
      store,
      cronSecret: CRON_SECRET,
      ...(configured === undefined ? {} : { limit: configured }),
    });
    const request = retryRequest(CRON_SECRET);
    const { value: res } = await captureLogs(() => handler(request));
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), {
      ok: true,
      scanned: 0,
      processed: 0,
      failed: 0,
      ignored: 0,
      exhausted: 0,
    });
    assert.deepEqual(calls[0].args, [expected], `limit ${String(configured)}`);
  }

  {
    const payload = makePayload({
      interaction_id: '20261219/retry-ignored',
      deployment_id: 'dep-other',
    });
    const { store, calls } = makeStore({
      getSettings: async () => ({
        deployment_id: 'dep-A',
        mask_pii: true,
        scoring: {},
        languages: null,
        published_catalog_version: 1,
      }),
      listRetryCandidates: async () => [
        {
          id: 201,
          interaction_id: payload.interaction_id,
          payload,
          tries: 0,
          state: 'failed',
        },
      ],
    });
    const handler = createRetryHandler({ store, cronSecret: CRON_SECRET });
    const request = retryRequest(CRON_SECRET);
    const { value: res } = await captureLogs(() => handler(request));
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), {
      ok: true,
      scanned: 1,
      processed: 0,
      failed: 0,
      ignored: 1,
      exhausted: 0,
    });
    assert.ok(
      calls.some(
        (call) => call.method === 'markEventIgnored' && call.args[1] === 'unknown_deployment',
      ),
    );
    assert.ok(!calls.some((call) => call.method === 'applyEvent'));
  }

  {
    const { store } = makeStore({
      listRetryCandidates: async () => {
        throw new Error(`list failed ${TEST_PHONE}`);
      },
    });
    const handler = createRetryHandler({ store, cronSecret: CRON_SECRET });
    const request = retryRequest(CRON_SECRET);
    const { value: res, lines } = await captureLogs(() => handler(request));
    assert.equal(res.status, 500);
    assert.deepEqual(await res.json(), { ok: false, error: 'list_failed' });
    assert.ok(!lines.join('\n').includes(TEST_PHONE_DIGITS));
  }
});

// ---------------------------------------------------------------------------
// Helpers, logging hygiene and static source assertions
// ---------------------------------------------------------------------------

test('15. constantTimeEqualString compares equal strings, rejects length mismatches and non-strings without throwing', () => {
  assert.equal(constantTimeEqualString('secret-value', 'secret-value'), true);
  assert.equal(constantTimeEqualString('', ''), true);
  assert.equal(constantTimeEqualString('secret-value', 'secret-valuE'), false);
  assert.equal(constantTimeEqualString('short', 'longer'), false);
  assert.equal(constantTimeEqualString('longer', 'short'), false);
  assert.equal(constantTimeEqualString(null, 'secret'), false);
  assert.equal(constantTimeEqualString(undefined, 'secret'), false);
  assert.equal(constantTimeEqualString(123, '123'), false);
  assert.equal(constantTimeEqualString('secret', null), false);
  assert.equal(constantTimeEqualString('secret', undefined), false);
  assert.equal(constantTimeEqualString(null, undefined), false);
  assert.equal(constantTimeEqualString('secret', 123), false);
  assert.equal(constantTimeEqualString(undefined, undefined), false);
});

test('16. sanitiseErrorText redacts phone-like runs, caps at 500 chars and defaults safely', () => {
  assert.equal(sanitiseErrorText(undefined), 'apply_failed');
  assert.equal(sanitiseErrorText(null), 'apply_failed');
  assert.equal(sanitiseErrorText(''), 'apply_failed');
  assert.equal(sanitiseErrorText({ message: 'boom' }), 'boom');
  assert.equal(sanitiseErrorText({}), 'apply_failed');
  assert.equal(sanitiseErrorText(new Error('something')), 'something');
  const long = 'x'.repeat(900);
  assert.equal(sanitiseErrorText(long).length, 500);
  const withPhone = sanitiseErrorText(`failed for ${TEST_PHONE}`);
  assert.ok(!withPhone.includes(TEST_PHONE_DIGITS));
  assert.ok(withPhone.includes('****'));
});

test('17. all handler logs are structured safeLog lines with no phone, secret, transcript or payload text', async () => {
  const { store } = makeStore({
    applyEvent: async (eventId) => {
      if (eventId === 42) return { ok: false, error: `boom ${TEST_PHONE}` };
      return { ok: true, summary: { ok: true } };
    },
    listRetryCandidates: async () => [
      {
        id: 202,
        interaction_id: '20261219/log-retry',
        payload: makePayload({ interaction_id: '20261219/log-retry' }),
        tries: 0,
        state: 'failed',
      },
    ],
  });
  const webhookHandler = makeWebhookHandler(store);
  const retryHandler = createRetryHandler({
    store,
    cronSecret: CRON_SECRET,
    now: () => NOW_SEC,
  });
  const webhookReq = await signedRequest({ body: makePayload() });
  const retryReq = retryRequest(CRON_SECRET);
  const { lines } = await captureLogs(async () => {
    await webhookHandler(webhookReq);
    await retryHandler(retryReq);
  });
  assert.ok(lines.length >= 2, `expected structured log lines, got ${lines.length}`);
  const forbidden = [
    TEST_PHONE,
    TEST_PHONE_DIGITS,
    '4111 1111',
    TEST_SECRET,
    CRON_SECRET,
    'Synthetic call summary',
    'my card is',
    '20261219/synthetic-handler-1',
    '20261219/log-retry',
  ];
  for (const line of lines) {
    const parsed = JSON.parse(line);
    assert.equal(typeof parsed.msg, 'string');
    assert.equal(typeof parsed.level, 'string');
    assert.equal(typeof parsed.ts, 'string');
    assert.equal(typeof parsed.fields, 'object');
    for (const item of forbidden) {
      assert.ok(!line.includes(item), `log line leaked forbidden value ${item}: ${line}`);
    }
  }
});

test('18. webhook-processor.ts is platform-neutral, uses safeLog/redactPii and has no raw console or network access', () => {
  const source = read('supabase/functions/_shared/webhook-processor.ts');
  assert.ok(!source.includes('node:'), 'no node: imports');
  assert.ok(!source.includes('Deno.'), 'no Deno globals');
  assert.ok(!source.includes('process.env'), 'no env reads');
  assert.ok(!source.includes('fetch('), 'no direct network calls');
  assert.ok(!source.includes('console.'), 'no raw console calls');
  assert.match(
    source,
    /import\s*\{[^}]*\bverifySarvamSignature\b[^}]*\}\s*from\s*'\.\/webhook-signature\.ts'/,
  );
  assert.match(
    source,
    /import\s*\{[^}]*\bnormaliseInboundPayload\b[^}]*\}\s*from\s*'\.\/inbound-payload\.ts'/,
  );
  assert.match(
    source,
    /import\s*\{[^}]*\bisRepeatCallerWithin7Days\b[^}]*\}\s*from\s*'\.\/inbound-payload\.ts'/,
  );
  assert.match(
    source,
    /import\s*\{[^}]*\bextractInteractionId\b[^}]*\}\s*from\s*'\.\/inbound-payload\.ts'/,
  );
  assert.match(
    source,
    /import\s*\{[^}]*\bsafeLog\b[^}]*\}\s*from\s*'\.\/log\.ts'/,
  );
  assert.match(
    source,
    /import\s*\{[^}]*\bredactPii\b[^}]*\}\s*from\s*'\.\/log\.ts'/,
  );
  assert.ok(source.includes('apply_inbound_result'));
  assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(source));
  assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(source));
  assert.ok(!/Bearer [A-Za-z0-9._-]{10,}/.test(source));
  assert.ok(typeof processStoredEvent === 'function');
});

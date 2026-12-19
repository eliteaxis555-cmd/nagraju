// Zero-dependency synthetic fixture tests for Phase 3 (PIPE-01, PIPE-02,
// PIPE-11, PRIV-01). Runs every fixture through normaliseInboundPayload and
// the mocked-store webhook-sarvam handler; no network, database, credentials
// or env-file reads are used.
// Run with: node --test tests/phase3-fixtures.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  OUTPUT_VARIABLE_NAMES,
  validateExtractedVariables,
} from '../supabase/functions/_shared/agent-variables.ts';
import { normaliseInboundPayload } from '../supabase/functions/_shared/inbound-payload.ts';
import { DEFAULT_SCORING } from '../supabase/functions/_shared/scoring.ts';
import { computeSarvamSignature } from '../supabase/functions/_shared/webhook-signature.ts';
import { createWebhookHandler } from '../supabase/functions/_shared/webhook-processor.ts';
import { EXPIRED_TIMESTAMP_MARGIN_SEC } from '../scripts/webhook-fixture.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const FIXTURE_PATH = 'supabase/staging/fixtures/webhook-fixtures/inbound-webhook-fixtures.json';
const fixtures = JSON.parse(read(FIXTURE_PATH));

const REQUIRED_IDS = [
  'basic_branch_info',
  'normal_price_enquiry_legrand_allzy',
  'normal_house_construction_estimate',
  'complaint_urgent_negative',
  'callback_requested_manual',
  'visit_planned_purchase',
  'withheld_number_callback',
  'empty_extraction_abandoned',
  'spam_call',
  'do_not_call_requested',
  'quoted_price_mismatch',
  'out_of_enum_extraction',
  'unknown_item_product_followup',
  'transferred_call',
  'callback_requested_time_unclear',
];

const SECTION3_KEYS = [
  'app_id',
  'app_version',
  'deployment_id',
  'interaction_id',
  'user_phone_number',
  'agent_phone_number',
  'duration',
  'final_agent_variables',
  'output_agent_variables',
  'start_datetime',
  'end_datetime',
  'interaction_transcript',
  'metadata',
];

const SYNTHETIC_PHONE_RE = /^\+9190000000\d{2}$/;

// Confirmed-catalog context used by the local assertions: one confirmed
// Legrand Allzy switch row and a synthetic 5.00/min rate from 2026-01-01.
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

const RATES = [
  { effective_from: '2026-01-01', client_rate_per_min: 5, increment_sec: 60 },
];

const CONTEXT = {
  maskPii: true,
  scoring: DEFAULT_SCORING,
  publishedCatalog: CATALOG,
  languages: null,
  isRepeatCaller7d: false,
  rates: RATES,
};

const TEST_SECRET = 'synthetic_webhook_secret_for_fixture_tests_only';
const NOW_SEC = Math.floor(Date.UTC(2026, 11, 18, 12, 0, 0) / 1000);

const fixtureById = (id) => {
  const found = fixtures.find((fx) => fx.id === id);
  assert.ok(found, `fixture ${id} must exist`);
  return found;
};

const hasOwn = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
const expectedField = (fx, key, fallback) =>
  hasOwn(fx.expected, key) ? fx.expected[key] : fallback;

// ---------------------------------------------------------------------------
// Fixture structure, synthetic-only and privacy checks
// ---------------------------------------------------------------------------

test('1. fixture set has the required synthetic-only ids and full section-3 payload shapes', () => {
  assert.ok(Array.isArray(fixtures));
  assert.ok(fixtures.length >= 14, `expected at least 14 fixtures, got ${fixtures.length}`);

  const ids = fixtures.map((fx) => fx.id);
  assert.equal(new Set(ids).size, ids.length, 'fixture ids must be unique');
  for (const id of REQUIRED_IDS) {
    assert.ok(ids.includes(id), `required fixture id missing: ${id}`);
  }

  for (const fx of fixtures) {
    assert.equal(fx.synthetic_test_only, true, `${fx.id} must be synthetic_test_only`);
    assert.equal(typeof fx.description, 'string', `${fx.id} description`);
    assert.ok(fx.description.length > 10, `${fx.id} description must be descriptive`);
    assert.equal(typeof fx.raw, 'object');
    assert.equal(typeof fx.expected, 'object');

    for (const key of SECTION3_KEYS) {
      assert.ok(hasOwn(fx.raw, key), `${fx.id} raw missing ${key}`);
    }
    assert.ok(Array.isArray(fx.raw.interaction_transcript), `${fx.id} transcript must be an array`);
    assert.equal(typeof fx.raw.duration, 'number', `${fx.id} duration`);
    assert.equal(typeof fx.raw.app_version, 'number', `${fx.id} app_version`);
    assert.match(fx.raw.interaction_id, /^20261218\/synthetic-/, `${fx.id} interaction_id`);
    assert.ok(!fx.raw.interaction_id.includes('..'), `${fx.id} interaction_id must not contain ..`);
    assert.ok(!/\s/.test(fx.raw.interaction_id), `${fx.id} interaction_id must not contain whitespace`);
    assert.ok(fx.raw.start_datetime.startsWith('2026-12-18'), `${fx.id} start date`);
    assert.ok(fx.raw.end_datetime.startsWith('2026-12-18'), `${fx.id} end date`);
    assert.ok(Number.isFinite(Date.parse(fx.raw.start_datetime)), `${fx.id} start parse`);
    assert.ok(Number.isFinite(Date.parse(fx.raw.end_datetime)), `${fx.id} end parse`);

    const outVars = fx.raw.output_agent_variables;
    const finalVars = fx.raw.final_agent_variables;
    for (const [label, vars] of [
      ['output_agent_variables', outVars],
      ['final_agent_variables', finalVars],
    ]) {
      assert.ok(vars !== null && typeof vars === 'object' && !Array.isArray(vars), `${fx.id} ${label}`);
      assert.deepEqual(
        Object.keys(vars).sort(),
        [...OUTPUT_VARIABLE_NAMES].sort(),
        `${fx.id} ${label} must have exactly the 26 output-variable keys`,
      );
      for (const name of OUTPUT_VARIABLE_NAMES) {
        assert.equal(typeof vars[name], 'string', `${fx.id} ${label}.${name} must be a string`);
      }
    }

    const customerName = outVars.customer_name;
    if (customerName !== '') {
      assert.match(customerName, /^Synthetic /, `${fx.id} customer_name must be synthetic`);
    }
  }
});

test('2. fixture phone fields are synthetic-only and interaction ids are safe', () => {
  for (const fx of fixtures) {
    const userPhone = fx.raw.user_phone_number;
    if (userPhone === 'withheld') {
      assert.equal(fx.id, 'withheld_number_callback');
    } else {
      assert.match(userPhone, SYNTHETIC_PHONE_RE, `${fx.id} user_phone_number must be synthetic`);
    }
    assert.match(
      fx.raw.agent_phone_number,
      SYNTHETIC_PHONE_RE,
      `${fx.id} agent_phone_number must be synthetic`,
    );
    for (const [label, vars] of [
      ['output', fx.raw.output_agent_variables],
      ['final', fx.raw.final_agent_variables],
    ]) {
      const callbackNumber = vars.callback_number;
      if (callbackNumber !== '') {
        assert.match(
          callbackNumber,
          SYNTHETIC_PHONE_RE,
          `${fx.id} ${label} callback_number must be synthetic`,
        );
      }
    }
  }

  const fixtureText = read(FIXTURE_PATH);
  const phoneMatches = fixtureText.match(/\+\d{10,15}/g) ?? [];
  assert.ok(phoneMatches.length > 0, 'expected synthetic phone literals in fixtures');
  for (const phone of phoneMatches) {
    assert.match(phone, SYNTHETIC_PHONE_RE, `phone ${phone} must be in the synthetic range`);
  }
  for (const pattern of [
    /sk_[A-Za-z0-9]{10,}/,
    /whsec_[A-Za-z0-9]{10,}/,
    /Bearer [A-Za-z0-9._-]{10,}/,
  ]) {
    assert.doesNotMatch(fixtureText, pattern, `fixture JSON must not contain ${pattern}`);
  }
});

test('3. extracted variables validate against the 26-variable contract (only out_of_enum_extraction is invalid)', () => {
  for (const fx of fixtures) {
    const validation = validateExtractedVariables(fx.raw.output_agent_variables);
    if (fx.id === 'out_of_enum_extraction') {
      assert.deepEqual(validation.outOfEnum, [{ name: 'call_intent', value: 'sales_call' }]);
      assert.ok(validation.errors.length > 0, 'out_of_enum_extraction must report an error');
      assert.equal(validation.missing.length, 0);
    } else {
      assert.equal(validation.ok, true, `${fx.id} extraction should validate cleanly`);
      assert.deepEqual(validation.errors, [], `${fx.id} errors`);
      assert.deepEqual(validation.outOfEnum, [], `${fx.id} outOfEnum`);
      assert.deepEqual(validation.missing, [], `${fx.id} missing`);
    }
    const finalValidation = validateExtractedVariables(fx.raw.final_agent_variables);
    assert.equal(finalValidation.ok, true, `${fx.id} final variables must validate`);
    assert.deepEqual(finalValidation.outOfEnum, []);
  }
});

// ---------------------------------------------------------------------------
// Normalisation expectations for every fixture
// ---------------------------------------------------------------------------

test('4. every fixture normalises to its expected outcome, ticket, callback, visit, transfer, flags, score and wallet plan', () => {
  for (const fx of fixtures) {
    const result = normaliseInboundPayload(fx.raw, CONTEXT);
    const exp = fx.expected;

    assert.equal(result.interaction_id, fx.raw.interaction_id, `${fx.id} interaction_id`);
    assert.equal(result.call_outcome, exp.outcome, `${fx.id} outcome`);
    assert.equal(result.abandoned, exp.abandoned, `${fx.id} abandoned`);
    assert.equal(result.ticket_plan.action, exp.ticket_action, `${fx.id} ticket action`);
    assert.equal(result.ticket_plan.ticket_type, exp.ticket_type, `${fx.id} ticket type`);
    assert.equal(result.ticket_plan.priority, exp.ticket_priority, `${fx.id} ticket priority`);
    assert.equal(result.visit_planned, exp.visit_planned, `${fx.id} visit_planned`);
    assert.equal(result.transferred, exp.transferred, `${fx.id} transferred`);
    assert.equal(result.callback.requested, exp.callback_requested, `${fx.id} callback requested`);
    assert.equal(
      result.callback.due_at,
      expectedField(fx, 'callback_due_at', null),
      `${fx.id} callback due_at`,
    );
    assert.equal(
      result.callback.time_text,
      expectedField(fx, 'callback_time_text', ''),
      `${fx.id} callback time_text`,
    );
    assert.equal(
      result.callback.number_e164,
      expectedField(fx, 'callback_number_e164', null),
      `${fx.id} callback number_e164`,
    );
    if (hasOwn(exp, 'do_not_call')) {
      assert.equal(result.do_not_call, exp.do_not_call, `${fx.id} do_not_call`);
    }
    if (hasOwn(exp, 'withheld')) {
      assert.equal(result.withheld, exp.withheld, `${fx.id} withheld`);
      assert.equal(result.phone_e164, exp.phone_e164, `${fx.id} phone_e164`);
    }

    for (const flag of exp.review_flags_include) {
      assert.ok(result.review_flags.includes(flag), `${fx.id} expected review flag ${flag}`);
    }
    assert.deepEqual(
      result.review_flags,
      [...exp.review_flags_include].sort(),
      `${fx.id} review flags exact match`,
    );
    assert.deepEqual(
      result.review_flags,
      [...new Set(result.review_flags)].sort(),
      `${fx.id} review flags sorted and unique`,
    );

    if (exp.score_computed === false) {
      assert.equal(result.score_plan.computed, false, `${fx.id} score not computed`);
      assert.equal(result.score_plan.score, null, `${fx.id} score null`);
      assert.equal(result.score_plan.band, null, `${fx.id} band null`);
      assert.equal(result.score_plan.reason, 'empty_extraction', `${fx.id} score reason`);
    } else {
      assert.equal(result.score_plan.computed, true, `${fx.id} score computed`);
      assert.equal(result.score_plan.score, exp.score, `${fx.id} score`);
      assert.equal(result.score_plan.band, exp.score_band, `${fx.id} band`);
      if (hasOwn(exp, 'score_forced_closed_reason')) {
        assert.equal(
          result.score_plan.breakdown.forced_closed_reason,
          exp.score_forced_closed_reason,
          `${fx.id} forced closed reason`,
        );
      }
    }

    assert.equal(result.wallet_plan.billable, true, `${fx.id} billable`);
    assert.equal(
      result.wallet_plan.billed_minutes,
      exp.wallet_billed_minutes,
      `${fx.id} billed_minutes`,
    );
    assert.equal(result.wallet_plan.charge, exp.wallet_charge, `${fx.id} charge`);
    assert.equal(result.wallet_plan.rate_effective_from, '2026-01-01', `${fx.id} rate date`);
  }
});

test('5. fixture-specific branch semantics: masking, quote checks, out-of-enum, withheld, callbacks, abandoned, spam, DNC and transfers', () => {
  // Confirmed price enquiry: raw transcript carries synthetic card/OTP digits
  // that are masked on normalisation; quote matches the confirmed catalog row.
  const price = fixtureById('normal_price_enquiry_legrand_allzy');
  const rawText = price.raw.interaction_transcript.map((turn) => turn.en_text ?? '').join(' ');
  assert.ok(rawText.includes('4111 1111 1111 1111'), 'raw fixture should contain synthetic card digits');
  assert.ok(rawText.includes('OTP is 482913'), 'raw fixture should contain synthetic OTP digits');
  const priceResult = normaliseInboundPayload(price.raw, CONTEXT);
  const maskedText = priceResult.transcript
    .map((turn) => `${turn.en_text ?? ''} ${turn.indic_text ?? ''}`)
    .join(' ');
  assert.ok(maskedText.includes('**** **** **** ****'), 'card digits must be masked');
  assert.ok(maskedText.includes('OTP is ******'), 'OTP digits must be masked');
  assert.ok(!maskedText.includes('4111'), 'raw card digits must not remain');
  assert.ok(!maskedText.includes('482913'), 'raw OTP digits must not remain');
  assert.ok(!/\d{13,19}/.test(maskedText), 'no raw 13-19 digit run may remain');
  assert.equal(priceResult.quote_check.mismatch, false);
  assert.deepEqual(priceResult.quote_check.matched_series, ['Allzy']);
  assert.deepEqual(priceResult.quote_check.quoted_amounts, [23]);

  // Quoted mismatch against the confirmed catalog row.
  const mismatch = normaliseInboundPayload(fixtureById('quoted_price_mismatch').raw, CONTEXT);
  assert.equal(mismatch.quote_check.mismatch, true);
  assert.equal(mismatch.quote_check.reason, 'quoted_amount_not_published');
  assert.deepEqual(mismatch.quote_check.quoted_amounts, [99]);
  assert.deepEqual(mismatch.review_flags, ['quoted_mismatch']);
  assert.equal(mismatch.ticket_plan.action, 'none');

  // Out-of-enum extraction keeps the raw value and flags invalid_extraction.
  const outOfEnum = normaliseInboundPayload(fixtureById('out_of_enum_extraction').raw, CONTEXT);
  assert.deepEqual(outOfEnum.raw_out_of_enum, [{ name: 'call_intent', value: 'sales_call' }]);
  assert.equal(outOfEnum.variables.call_intent, '');
  assert.equal(outOfEnum.call_intent, '');
  assert.equal(outOfEnum.invalid_extraction, true);
  assert.equal(outOfEnum.extraction_missing, false);
  assert.equal(outOfEnum.empty_extraction, false);
  assert.ok(outOfEnum.review_flags.includes('invalid_extraction'));

  // Withheld caller: anonymous contact, callback number preserved, no due_at.
  const withheld = normaliseInboundPayload(fixtureById('withheld_number_callback').raw, CONTEXT);
  assert.equal(withheld.phone_e164, null);
  assert.equal(withheld.withheld, true);
  assert.equal(withheld.callback.requested, true);
  assert.equal(withheld.callback.number_e164, '+919000000009');
  assert.equal(withheld.callback.due_at, null);
  assert.equal(withheld.callback.time_text, 'tomorrow morning');
  assert.equal(withheld.ticket_plan.ticket_type, 'callback');
  assert.equal(withheld.ticket_plan.priority, 'normal');

  // Valid callback datetime: manual due_at in UTC, 61 s -> 2 billed minutes / 10.00.
  const manual = normaliseInboundPayload(fixtureById('callback_requested_manual').raw, CONTEXT);
  assert.equal(manual.callback.requested, true);
  assert.equal(manual.callback.due_at, '2026-12-20T11:30:00.000Z');
  assert.equal(manual.callback.time_text, 'tomorrow at 5 pm');
  assert.equal(manual.wallet_plan.billed_minutes, 2);
  assert.equal(manual.wallet_plan.charge, 10);
  assert.equal(manual.ticket_plan.ticket_type, 'callback');
  assert.equal(manual.ticket_plan.priority, 'normal');

  // Unclear callback time: requested text kept verbatim, due_at null.
  const unclear = normaliseInboundPayload(
    fixtureById('callback_requested_time_unclear').raw,
    CONTEXT,
  );
  assert.equal(unclear.callback.requested, true);
  assert.equal(unclear.callback.due_at, null);
  assert.equal(unclear.callback.time_text, 'sometime next week');
  assert.equal(unclear.ticket_plan.ticket_type, 'callback');
  assert.equal(unclear.ticket_plan.priority, 'normal');

  // Empty extraction abandoned call: no ticket, score unchanged.
  const abandoned = normaliseInboundPayload(fixtureById('empty_extraction_abandoned').raw, CONTEXT);
  assert.equal(abandoned.abandoned, true);
  assert.equal(abandoned.empty_extraction, true);
  assert.equal(abandoned.call_outcome, 'abandoned');
  assert.equal(abandoned.ticket_plan.action, 'none');
  assert.equal(abandoned.ticket_plan.reason, 'silent_or_abandoned');
  assert.deepEqual(abandoned.review_flags, ['empty_extraction']);
  assert.equal(abandoned.score_plan.computed, false);
  assert.equal(abandoned.score_plan.score, null);
  assert.equal(abandoned.score_plan.band, null);

  // Spam: score 0 closed forced spam, no ticket.
  const spam = normaliseInboundPayload(fixtureById('spam_call').raw, CONTEXT);
  assert.equal(spam.spam, true);
  assert.equal(spam.score_plan.score, 0);
  assert.equal(spam.score_plan.band, 'closed');
  assert.equal(spam.score_plan.breakdown.forced_closed_reason, 'spam');
  assert.equal(spam.ticket_plan.action, 'none');
  assert.equal(spam.ticket_plan.reason, 'wrong_number_spam_sales');

  // Do not call: score 0 closed forced do_not_call, no callback.
  const dnc = normaliseInboundPayload(fixtureById('do_not_call_requested').raw, CONTEXT);
  assert.equal(dnc.do_not_call, true);
  assert.equal(dnc.callback.requested, false);
  assert.equal(dnc.score_plan.score, 0);
  assert.equal(dnc.score_plan.band, 'closed');
  assert.equal(dnc.score_plan.breakdown.forced_closed_reason, 'do_not_call');

  // Ticket priority rules per plan section 6.
  const estimate = normaliseInboundPayload(
    fixtureById('normal_house_construction_estimate').raw,
    CONTEXT,
  );
  assert.equal(estimate.ticket_plan.ticket_type, 'estimate_request');
  assert.equal(estimate.ticket_plan.priority, 'high');
  assert.equal(estimate.score_plan.score, 75);
  assert.equal(estimate.score_plan.band, 'hot');

  const complaint = normaliseInboundPayload(fixtureById('complaint_urgent_negative').raw, CONTEXT);
  assert.equal(complaint.ticket_plan.ticket_type, 'complaint');
  assert.equal(complaint.ticket_plan.priority, 'urgent');
  assert.ok(complaint.review_flags.includes('negative_sentiment'));
  assert.ok(complaint.review_flags.includes('high_urgency'));
  assert.ok(complaint.review_flags.includes('complaint'));

  const unknownItem = normaliseInboundPayload(
    fixtureById('unknown_item_product_followup').raw,
    CONTEXT,
  );
  assert.equal(unknownItem.ticket_plan.ticket_type, 'product_followup');
  assert.equal(unknownItem.ticket_plan.priority, 'normal');
  assert.equal(
    unknownItem.ticket_plan.summary,
    'Caller asked about an unlisted brand; team will confirm',
  );
  assert.ok(unknownItem.unanswered_question.length > 0);

  // Visit planned: no ticket, branch/time recorded.
  const visit = normaliseInboundPayload(fixtureById('visit_planned_purchase').raw, CONTEXT);
  assert.equal(visit.visit_planned, true);
  assert.equal(visit.visit_branch, 'lighting');
  assert.equal(visit.visit_time_text, 'Saturday morning');
  assert.equal(visit.ticket_plan.action, 'none');

  // Transferred complaint: transferred true, negative sentiment + complaint flags.
  const transferred = normaliseInboundPayload(fixtureById('transferred_call').raw, CONTEXT);
  assert.equal(transferred.transferred, true);
  assert.equal(transferred.call_outcome, 'transferred');
  assert.ok(transferred.review_flags.includes('negative_sentiment'));
  assert.ok(transferred.review_flags.includes('complaint'));
  assert.ok(!transferred.review_flags.includes('high_urgency'));
  assert.equal(transferred.ticket_plan.ticket_type, 'complaint');
  assert.equal(transferred.ticket_plan.priority, 'urgent');
});

// ---------------------------------------------------------------------------
// End-to-end mocked-store handler tests for every fixture
// ---------------------------------------------------------------------------

function makeMockStore() {
  const inserted = new Set();
  const insertCalls = [];
  const applyCalls = [];
  let nextId = 1;
  const store = {
    insertRawEvent: async (input) => {
      insertCalls.push(input);
      if (inserted.has(input.interaction_id)) return { duplicate: true };
      inserted.add(input.interaction_id);
      const id = nextId;
      nextId += 1;
      return { id };
    },
    getSettings: async () => ({
      deployment_id: null,
      mask_pii: true,
      scoring: DEFAULT_SCORING,
      languages: null,
      published_catalog_version: 1,
    }),
    getContactByPhone: async () => null,
    getRates: async () => RATES,
    getConfirmedCatalog: async () => CATALOG,
    applyEvent: async (eventId, envelope) => {
      applyCalls.push({ eventId, envelope });
      return { ok: true, summary: { ok: true } };
    },
    markEventFailed: async () => ({ tries: 1 }),
    markEventIgnored: async () => undefined,
    listRetryCandidates: async () => [],
  };
  return { store, insertCalls, applyCalls, inserted };
}

async function signedRequest(raw, options = {}) {
  const {
    timestamp = NOW_SEC,
    secret = TEST_SECRET,
    sign = true,
    bodyTransform = null,
  } = options;
  const originalBody = JSON.stringify(raw);
  const ts = String(timestamp);
  const sig = await computeSarvamSignature(originalBody, ts, secret);
  const body = bodyTransform ? bodyTransform(originalBody) : originalBody;
  const headers = { 'content-type': 'application/json' };
  if (sign) {
    headers['sarvam-signature'] = `sha256=${sig}`;
    headers['sarvam-timestamp'] = ts;
  }
  return new Request('https://project.test/functions/v1/webhook-sarvam', {
    method: 'POST',
    headers,
    body,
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

test('6. mocked-store handler processes every fixture, filters duplicates and rejects tampered/expired/unsigned requests', async () => {
  const { store, insertCalls, applyCalls } = makeMockStore();
  const handler = createWebhookHandler({
    store,
    secret: TEST_SECRET,
    now: () => NOW_SEC,
  });
  const responseTexts = [];
  const expectStatus = async (request, expectedStatus) => {
    const res = await handler(request);
    const text = await res.text();
    responseTexts.push(text);
    assert.equal(res.status, expectedStatus);
    return JSON.parse(text);
  };

  const { lines } = await captureLogs(async () => {
    for (const fx of fixtures) {
      const body = await expectStatus(await signedRequest(fx.raw), 200);
      assert.deepEqual(body, { ok: true, state: 'processed' }, `${fx.id} response`);
    }

    // Re-send basic_branch_info: duplicate 200 and no second apply.
    const applyCountBefore = applyCalls.length;
    const insertCountBefore = insertCalls.length;
    const duplicate = await expectStatus(
      await signedRequest(fixtureById('basic_branch_info').raw),
      200,
    );
    assert.deepEqual(duplicate, { ok: true, duplicate: true });
    assert.equal(applyCalls.length, applyCountBefore, 'duplicate must not re-apply');
    assert.equal(insertCalls.length, insertCountBefore + 1, 'duplicate insert attempt counted');

    // Tampered body (signature over original body, altered body sent): 401.
    const tamperBody = await expectStatus(
      await signedRequest(fixtureById('basic_branch_info').raw, {
        bodyTransform: (body) => `${body} `,
      }),
      401,
    );
    assert.equal(tamperBody.ok, false);
    assert.equal(tamperBody.error, 'unauthorized');
    assert.equal(tamperBody.reason, 'bad_signature');

    // Expired timestamp (beyond the 300 s window with a safe margin): 401.
    const expiredBody = await expectStatus(
      await signedRequest(fixtureById('basic_branch_info').raw, {
        timestamp: NOW_SEC - EXPIRED_TIMESTAMP_MARGIN_SEC,
      }),
      401,
    );
    assert.equal(expiredBody.ok, false);
    assert.equal(expiredBody.error, 'unauthorized');
    assert.equal(expiredBody.reason, 'expired');

    // Missing signature header: 401.
    const missingBody = await expectStatus(
      await signedRequest(fixtureById('basic_branch_info').raw, { sign: false }),
      401,
    );
    assert.equal(missingBody.ok, false);
    assert.equal(missingBody.error, 'unauthorized');
    assert.equal(missingBody.reason, 'missing_signature');
  });

  // Every fixture applied exactly once with the same envelope as the pure normaliser.
  assert.equal(applyCalls.length, fixtures.length);
  assert.equal(insertCalls.length, fixtures.length + 1); // 15 first inserts + 1 duplicate attempt
  for (let i = 0; i < fixtures.length; i += 1) {
    const fx = fixtures[i];
    const expectedEnvelope = normaliseInboundPayload(fx.raw, CONTEXT);
    assert.equal(insertCalls[i].source, 'sarvam', `${fx.id} insert source`);
    assert.equal(insertCalls[i].interaction_id, fx.raw.interaction_id, `${fx.id} insert id`);
    assert.deepEqual(applyCalls[i].envelope, expectedEnvelope, `${fx.id} applied envelope`);
  }

  // Responses and logs contain no phone digits, transcript text or secret.
  const allText = `${responseTexts.join('\n')}\n${lines.join('\n')}`;
  assert.ok(!allText.includes(TEST_SECRET), 'logs/responses must never include the signing secret');
  const forbidden = new Set();
  for (const fx of fixtures) {
    if (typeof fx.raw.user_phone_number === 'string' && fx.raw.user_phone_number !== 'withheld') {
      forbidden.add(fx.raw.user_phone_number);
      forbidden.add(fx.raw.user_phone_number.replace(/\D/g, '').slice(-10));
    }
    forbidden.add(fx.raw.agent_phone_number);
    forbidden.add(fx.raw.agent_phone_number.replace(/\D/g, '').slice(-10));
    const callbackNumber = fx.raw.output_agent_variables.callback_number;
    if (callbackNumber !== '') {
      forbidden.add(callbackNumber);
      forbidden.add(callbackNumber.replace(/\D/g, '').slice(-10));
    }
    for (const turn of fx.raw.interaction_transcript) {
      for (const key of ['en_text', 'indic_text']) {
        if (typeof turn[key] === 'string' && turn[key].length > 0) forbidden.add(turn[key]);
      }
    }
  }
  for (const value of forbidden) {
    assert.ok(!allText.includes(value), `responses/logs must not include ${value}`);
  }
  // Signs of masking are also never logged or echoed in responses.
  assert.ok(!allText.includes('4111 1111'));
  assert.ok(!allText.includes('Synthetic call summary'));
});

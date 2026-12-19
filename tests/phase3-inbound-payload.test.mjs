// Zero-dependency tests for the Phase 3 inbound payload normaliser.
// Run with: node --test tests/phase3-inbound-payload.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  extractInteractionId,
  isRepeatCallerWithin7Days,
  normaliseInboundPayload,
} from '../supabase/functions/_shared/inbound-payload.ts';
import { OUTPUT_VARIABLE_NAMES } from '../supabase/functions/_shared/agent-variables.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const EXPECTED_KEYS = [
  'interaction_id',
  'app_id',
  'app_version',
  'deployment_id',
  'phone_e164',
  'withheld',
  'dialed_number',
  'customer_name',
  'started_at',
  'ended_at',
  'duration_sec',
  'transcript',
  'variables',
  'raw_out_of_enum',
  'extraction_missing',
  'invalid_extraction',
  'empty_extraction',
  'call_intent',
  'call_outcome',
  'sentiment',
  'urgency',
  'product_category',
  'brand',
  'series',
  'quantity_text',
  'site_in_vizag',
  'estimate_required',
  'quoted_items',
  'visit_branch',
  'visit_time_text',
  'unanswered_question',
  'summary',
  'language',
  'transferred',
  'end_reason',
  'visit_planned',
  'abandoned',
  'spam',
  'do_not_call',
  'ticket_plan',
  'callback',
  'quote_check',
  'score_plan',
  'wallet_plan',
  'review_flags',
];

const blankVars = () => {
  const out = {};
  for (const name of OUTPUT_VARIABLE_NAMES) out[name] = '';
  return out;
};

const vars = (overrides = {}) => ({ ...blankVars(), ...overrides });

const makeVars = (overrides = {}) =>
  vars({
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
  });

function makePayload(overrides = {}) {
  return {
    app_id: 'synthetic_app',
    app_version: 3,
    deployment_id: 'synthetic_deployment',
    interaction_id: '20261219/synthetic-1',
    user_phone_number: '+919000000001',
    agent_phone_number: '+919000000099',
    duration: 45,
    output_agent_variables: makeVars(),
    final_agent_variables: {},
    start_datetime: '2026-12-19T10:00:00+05:30',
    end_datetime: '2026-12-19T10:00:45+05:30',
    interaction_transcript: [{ role: 'user', en_text: 'Synthetic transcript turn' }],
    metadata: {},
    ...overrides,
  };
}

const ctx = (overrides = {}) => ({ maskPii: true, ...overrides });

const CATALOG_ALLZY = [
  {
    brand: 'Legrand',
    series: 'Allzy',
    price: 23,
    price_unit: 'per module',
    needs_confirmation: false,
    active: true,
  },
];

const RATES = [
  { effective_from: '2026-12-18', client_rate_per_min: 5, increment_sec: 60 },
  { effective_from: '2026-12-19', client_rate_per_min: 7, increment_sec: 60 },
];

function deepFreeze(value) {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value)) deepFreeze(value[key]);
  }
  return value;
}

test('1. extractInteractionId returns trimmed non-empty string or null', () => {
  assert.equal(extractInteractionId({ interaction_id: '  20261219/synthetic-1  ' }), '20261219/synthetic-1');
  for (const bad of [
    {},
    { interaction_id: '' },
    { interaction_id: '   ' },
    { interaction_id: 123 },
    { interaction_id: null },
    null,
    undefined,
    [],
    'string',
  ]) {
    assert.equal(extractInteractionId(bad), null, JSON.stringify(bad));
  }
  assert.equal(normaliseInboundPayload({}, ctx()).interaction_id, '');
});

test('2. normal call produces exact envelope keys and parsed fields', () => {
  const payload = makePayload({
    output_agent_variables: makeVars({
      call_intent: 'price_enquiry',
      call_outcome: 'info_given',
      product_category: 'switches',
      brand: 'Legrand',
      series: 'Allzy',
      quantity_text: '20 switches',
      quoted_items: 'Legrand Allzy ₹23 per module',
      call_summary: 'Caller asked for Legrand Allzy price.',
    }),
    duration: 90,
    end_datetime: '2026-12-19T10:01:30+05:30',
  });
  const result = normaliseInboundPayload(
    payload,
    ctx({ rates: RATES, publishedCatalog: CATALOG_ALLZY }),
  );

  assert.deepEqual(Object.keys(result).sort(), [...EXPECTED_KEYS].sort());
  assert.equal(Object.keys(result).length, EXPECTED_KEYS.length);
  assert.deepEqual(Object.keys(result.variables).sort(), [...OUTPUT_VARIABLE_NAMES].sort());
  assert.equal(Object.keys(result.variables).length, 26);

  assert.equal(result.interaction_id, '20261219/synthetic-1');
  assert.equal(result.app_id, 'synthetic_app');
  assert.equal(result.app_version, 3);
  assert.equal(result.deployment_id, 'synthetic_deployment');
  assert.equal(result.phone_e164, '+919000000001');
  assert.equal(result.withheld, false);
  assert.equal(result.dialed_number, '+919000000099');
  assert.equal(result.customer_name, '');
  assert.equal(result.started_at, '2026-12-19T04:30:00.000Z');
  assert.equal(result.ended_at, '2026-12-19T04:31:30.000Z');
  assert.equal(result.duration_sec, 90);
  assert.deepEqual(result.variables, makeVars({
    call_intent: 'price_enquiry',
    call_outcome: 'info_given',
    product_category: 'switches',
    brand: 'Legrand',
    series: 'Allzy',
    quantity_text: '20 switches',
    quoted_items: 'Legrand Allzy ₹23 per module',
    call_summary: 'Caller asked for Legrand Allzy price.',
  }));
  assert.deepEqual(result.raw_out_of_enum, []);
  assert.equal(result.extraction_missing, false);
  assert.equal(result.invalid_extraction, false);
  assert.equal(result.empty_extraction, false);
  assert.equal(result.call_intent, 'price_enquiry');
  assert.equal(result.call_outcome, 'info_given');
  assert.equal(result.sentiment, 'neutral');
  assert.equal(result.urgency, 'normal');
  assert.equal(result.product_category, 'switches');
  assert.equal(result.brand, 'Legrand');
  assert.equal(result.series, 'Allzy');
  assert.equal(result.quantity_text, '20 switches');
  assert.equal(result.site_in_vizag, '');
  assert.equal(result.estimate_required, 'not_asked');
  assert.equal(result.quoted_items, 'Legrand Allzy ₹23 per module');
  assert.equal(result.visit_branch, null);
  assert.equal(result.visit_time_text, '');
  assert.equal(result.unanswered_question, '');
  assert.equal(result.summary, 'Caller asked for Legrand Allzy price.');
  assert.equal(result.language, null);
  assert.equal(result.transferred, false);
  assert.equal(result.end_reason, null);
  assert.equal(result.visit_planned, false);
  assert.equal(result.abandoned, false);
  assert.equal(result.spam, false);
  assert.equal(result.do_not_call, false);
  assert.deepEqual(result.ticket_plan, {
    action: 'none',
    ticket_type: null,
    priority: null,
    summary: '',
    reason: 'no_ticket_trigger',
  });
  assert.deepEqual(result.callback, {
    requested: false,
    time_text: '',
    due_at: null,
    number_e164: null,
  });
  assert.deepEqual(result.quote_check, {
    mismatch: false,
    reason: null,
    quoted_amounts: [23],
    matched_series: ['Allzy'],
  });
  // price_enquiry with series 30 + quantity 10 + talk time 10 = 50 warm.
  assert.equal(result.score_plan.computed, true);
  assert.equal(result.score_plan.score, 50);
  assert.equal(result.score_plan.band, 'warm');
  assert.deepEqual(result.score_plan.signals, [
    { name: 'price_or_product_with_series', points: 30 },
    { name: 'quantity_given', points: 10 },
    { name: 'talk_time_ge_60s', points: 10 },
  ]);
  // 90 s at the 2026-12-18 rate (IST 19th? started 04:30Z = 10:00 IST on 19th).
  assert.equal(result.wallet_plan.billable, true);
  assert.equal(result.wallet_plan.billed_minutes, 2);
  assert.equal(result.wallet_plan.charge, 14);
  assert.equal(result.wallet_plan.rate_effective_from, '2026-12-19');
  assert.deepEqual(result.review_flags, []);
});

test('3. transcript is masked when maskPii is on and unchanged when off', () => {
  const transcript = [
    {
      role: 'user',
      en_text: 'My card is 4111 1111 1111 1111 and OTP is 482913',
      indic_text: 'PIN 4321',
    },
    { role: 'agent', en_text: 'Price is ₹23 per module' },
  ];
  const payload = makePayload({ interaction_transcript: transcript });

  const masked = normaliseInboundPayload(payload, ctx({ maskPii: true }));
  assert.equal(masked.transcript[0].en_text, 'My card is **** **** **** **** and OTP is ******');
  assert.equal(masked.transcript[0].indic_text, 'PIN ****');
  assert.equal(masked.transcript[1].en_text, 'Price is ₹23 per module');

  const plain = normaliseInboundPayload(payload, ctx({ maskPii: false }));
  assert.deepEqual(plain.transcript, transcript);
  assert.equal(plain.transcript[0].en_text, transcript[0].en_text);
});

test('4. output_agent_variables preferred over final; fallback and missing sources', () => {
  const both = makePayload({
    output_agent_variables: makeVars({ call_intent: 'branch_info', call_summary: 'OUT summary' }),
    final_agent_variables: makeVars({ call_intent: 'complaint', call_summary: 'FINAL summary' }),
  });
  const outResult = normaliseInboundPayload(both, ctx());
  assert.equal(outResult.call_intent, 'branch_info');
  assert.equal(outResult.summary, 'OUT summary');

  const fallback = makePayload({
    output_agent_variables: undefined,
    final_agent_variables: makeVars({ call_intent: 'branch_info', call_summary: 'FINAL only' }),
  });
  const finalResult = normaliseInboundPayload(fallback, ctx());
  assert.equal(finalResult.call_intent, 'branch_info');
  assert.equal(finalResult.summary, 'FINAL only');

  const nonObjectOutput = makePayload({
    output_agent_variables: 'not-an-object',
    final_agent_variables: makeVars({ call_intent: 'branch_info', call_summary: 'FINAL after bad output' }),
  });
  assert.equal(normaliseInboundPayload(nonObjectOutput, ctx()).summary, 'FINAL after bad output');

  const neither = makePayload({
    output_agent_variables: null,
    final_agent_variables: undefined,
  });
  const missingResult = normaliseInboundPayload(neither, ctx());
  assert.equal(missingResult.extraction_missing, true);
  assert.equal(missingResult.invalid_extraction, false);
  assert.equal(missingResult.empty_extraction, true);
  assert.equal(missingResult.call_intent, '');
  assert.equal(missingResult.summary, null);
  assert.deepEqual(missingResult.variables, blankVars());
});

test('5. empty extraction, abandoned (<10 s) override and duration 10 boundary', () => {
  const abandonedPayload = makePayload({
    duration: 5,
    output_agent_variables: blankVars(),
    interaction_transcript: null,
  });
  const abandoned = normaliseInboundPayload(
    abandonedPayload,
    ctx({ rates: RATES }),
  );
  assert.equal(abandoned.empty_extraction, true);
  assert.equal(abandoned.extraction_missing, false);
  assert.equal(abandoned.invalid_extraction, false);
  assert.equal(abandoned.abandoned, true);
  assert.equal(abandoned.call_outcome, 'abandoned');
  assert.equal(abandoned.callback.requested, false);
  assert.deepEqual(abandoned.ticket_plan, {
    action: 'none',
    ticket_type: null,
    priority: null,
    summary: '',
    reason: 'silent_or_abandoned',
  });
  assert.deepEqual(abandoned.score_plan, {
    computed: false,
    score: null,
    band: null,
    signals: [],
    breakdown: null,
    reason: 'empty_extraction',
  });
  assert.deepEqual(abandoned.review_flags, ['empty_extraction']);
  assert.equal(abandoned.wallet_plan.billable, true);
  assert.equal(abandoned.wallet_plan.billed_minutes, 1);
  assert.equal(abandoned.wallet_plan.charge, 7);

  // Short but with extracted answers: not abandoned, outcome preserved.
  const shortAnswered = normaliseInboundPayload(
    makePayload({ duration: 5, output_agent_variables: makeVars() }),
    ctx(),
  );
  assert.equal(shortAnswered.empty_extraction, false);
  assert.equal(shortAnswered.abandoned, false);
  assert.equal(shortAnswered.call_outcome, 'info_given');

  // 10 s with empty extraction is not abandoned; missing transcript flags unclear.
  const tenSecondsEmpty = normaliseInboundPayload(
    makePayload({
      duration: 10,
      output_agent_variables: blankVars(),
      interaction_transcript: null,
    }),
    ctx(),
  );
  assert.equal(tenSecondsEmpty.empty_extraction, true);
  assert.equal(tenSecondsEmpty.abandoned, false);
  assert.equal(tenSecondsEmpty.call_outcome, '');
  assert.deepEqual(tenSecondsEmpty.review_flags, ['empty_extraction', 'unclear_transcript']);

  // Numeric-string durations are parsed (score/wallet/abandoned signals kept);
  // invalid values are null.
  const stringDuration = normaliseInboundPayload(
    makePayload({ duration: '61' }),
    ctx({ rates: RATES }),
  );
  assert.equal(stringDuration.duration_sec, 61);
  assert.equal(stringDuration.wallet_plan.billable, true);
  assert.equal(stringDuration.wallet_plan.billed_minutes, 2);
  assert.ok(stringDuration.score_plan.signals.some((s) => s.name === 'talk_time_ge_60s'));
  assert.equal(
    normaliseInboundPayload(makePayload({ duration: '61.2' }), ctx()).duration_sec,
    61.2,
  );
  for (const bad of ['', '   ', 'abc', '-1', 'Infinity', 'NaN', '1e3']) {
    assert.equal(
      normaliseInboundPayload(makePayload({ duration: bad }), ctx()).duration_sec,
      null,
      `duration string ${JSON.stringify(bad)}`,
    );
  }
  for (const bad of [-1, Infinity, NaN, null, undefined, {}, []]) {
    assert.equal(
      normaliseInboundPayload(makePayload({ duration: bad }), ctx()).duration_sec,
      null,
      `duration value ${String(bad)}`,
    );
  }
});

test('6. transferred derives from outcome or CALL_TRANSFER end reason only', () => {
  const byOutcome = normaliseInboundPayload(
    makePayload({
      output_agent_variables: makeVars({
        call_intent: 'callback_request',
        call_outcome: 'transferred',
        ticket_needed: 'no',
      }),
    }),
    ctx(),
  );
  assert.equal(byOutcome.transferred, true);
  assert.equal(byOutcome.end_reason, null);

  // Payload has no transfer field; guess fields are ignored.
  const ignored = normaliseInboundPayload(
    makePayload({ transferred: true, transfer_answered: true }),
    ctx(),
  );
  assert.equal(ignored.transferred, false);

  const byEndReason = normaliseInboundPayload(
    makePayload({ metadata: { end_reason: 'CALL_TRANSFER' } }),
    ctx(),
  );
  assert.equal(byEndReason.transferred, true);
  assert.equal(byEndReason.end_reason, 'CALL_TRANSFER');

  const byEndedBy = normaliseInboundPayload(
    makePayload({ metadata: { ended_by: 'call_transfer' } }),
    ctx(),
  );
  assert.equal(byEndedBy.transferred, true);
  assert.equal(byEndedBy.end_reason, 'call_transfer');

  const notTransfer = normaliseInboundPayload(
    makePayload({ metadata: { end_reason: 'USER_ENDS', ended_by: 'CALL_TRANSFER' } }),
    ctx(),
  );
  assert.equal(notTransfer.transferred, false);
  assert.equal(notTransfer.end_reason, 'USER_ENDS');
});

test('7. visit_planned true only for purchase_visit with a real planned branch', () => {
  const planned = normaliseInboundPayload(
    makePayload({
      output_agent_variables: makeVars({
        call_intent: 'purchase_visit',
        call_outcome: 'visit_planned',
        product_category: 'lighting',
        visit_branch: 'lighting',
        visit_time_text: 'tomorrow at 11',
        ticket_needed: 'no',
        call_summary: 'Plans to visit the lighting branch.',
      }),
      duration: 30,
    }),
    ctx(),
  );
  assert.equal(planned.visit_planned, true);
  assert.equal(planned.visit_branch, 'lighting');
  assert.equal(planned.ticket_plan.action, 'none');
  // purchase_visit 50 + visit_time_given 15 = 65 warm.
  assert.equal(planned.score_plan.score, 65);
  assert.equal(planned.score_plan.band, 'warm');

  for (const branch of ['unsure', 'none', '']) {
    const result = normaliseInboundPayload(
      makePayload({
        output_agent_variables: makeVars({
          call_intent: 'purchase_visit',
          call_outcome: 'visit_planned',
          visit_branch: branch,
        }),
      }),
      ctx(),
    );
    assert.equal(result.visit_planned, false, branch);
    if (branch === 'none' || branch === '') assert.equal(result.visit_branch, null);
  }

  const wrongIntent = normaliseInboundPayload(
    makePayload({
      output_agent_variables: makeVars({ call_intent: 'branch_info', visit_branch: 'lighting' }),
    }),
    ctx(),
  );
  assert.equal(wrongIntent.visit_planned, false);
});

test('8. withheld, blank and unparseable caller numbers never become a phone identity', () => {
  for (const badNumber of ['private', 'WITHHELD', '', '   ', '+91 1234', 'abc', null, undefined]) {
    const result = normaliseInboundPayload(
      makePayload({ user_phone_number: badNumber }),
      ctx(),
    );
    assert.equal(result.phone_e164, null, String(badNumber));
    assert.equal(result.withheld, true, String(badNumber));
  }
  const normal = normaliseInboundPayload(
    makePayload({ user_phone_number: '90000 00001', agent_phone_number: '+91 90000 00099' }),
    ctx(),
  );
  assert.equal(normal.phone_e164, '+919000000001');
  assert.equal(normal.withheld, false);
  assert.equal(normal.dialed_number, '+919000000099');
});

test('9. callback time resolution, callback number and callback ticket', () => {
  const payload = makePayload({
    output_agent_variables: makeVars({
      call_intent: 'callback_request',
      call_outcome: 'callback_requested',
      callback_requested: 'yes',
      callback_time_text: '  tomorrow at 5:30 pm  ',
      callback_datetime: '2026-12-20T17:30+05:30',
      callback_number: '+919000000009',
      ticket_needed: 'yes',
      ticket_type: 'callback',
      ticket_summary: 'Call me tomorrow.',
      call_summary: 'Caller asked for a callback.',
    }),
    duration: 40,
  });
  const result = normaliseInboundPayload(payload, ctx());
  assert.deepEqual(result.callback, {
    requested: true,
    time_text: 'tomorrow at 5:30 pm',
    due_at: '2026-12-20T12:00:00.000Z',
    number_e164: '+919000000009',
  });
  assert.deepEqual(result.ticket_plan, {
    action: 'create',
    ticket_type: 'callback',
    priority: 'normal',
    summary: 'Call me tomorrow.',
    reason: 'callback_requested',
  });

  const invalidDatetime = normaliseInboundPayload(
    makePayload({
      output_agent_variables: makeVars({
        callback_requested: 'yes',
        callback_time_text: 'tomorrow morning',
        callback_datetime: '2026-12-20 17:30',
      }),
    }),
    ctx(),
  );
  assert.equal(invalidDatetime.callback.requested, true);
  assert.equal(invalidDatetime.callback.time_text, 'tomorrow morning');
  assert.equal(invalidDatetime.callback.due_at, null);
  assert.equal(invalidDatetime.invalid_extraction, true);
  assert.ok(invalidDatetime.review_flags.includes('invalid_extraction'));

  const freeText = normaliseInboundPayload(
    makePayload({
      output_agent_variables: makeVars({
        callback_requested: 'yes',
        callback_time_text: ' after 6 ',
      }),
    }),
    ctx(),
  );
  assert.equal(freeText.callback.due_at, null);
  assert.equal(freeText.callback.time_text, 'after 6');
  assert.equal(freeText.callback.number_e164, null);
});

test('10. do_not_call and spam force closed scoring; spam suppresses tickets', () => {
  const dnc = normaliseInboundPayload(
    makePayload({
      output_agent_variables: makeVars({
        call_intent: 'house_construction',
        estimate_required: 'yes',
        quantity_text: '20 switches',
        do_not_call: 'yes',
      }),
      duration: 90,
    }),
    ctx(),
  );
  assert.equal(dnc.do_not_call, true);
  assert.equal(dnc.score_plan.computed, true);
  assert.equal(dnc.score_plan.score, 0);
  assert.equal(dnc.score_plan.band, 'closed');
  assert.equal(dnc.score_plan.breakdown.forced_closed_reason, 'do_not_call');
  assert.ok(dnc.score_plan.breakdown.total > 0);

  const spam = normaliseInboundPayload(
    makePayload({
      output_agent_variables: makeVars({
        call_intent: 'other',
        call_outcome: 'spam',
        ticket_needed: 'no',
        call_summary: 'Wrong number or sales call.',
      }),
    }),
    ctx(),
  );
  assert.equal(spam.spam, true);
  assert.equal(spam.score_plan.computed, true);
  assert.equal(spam.score_plan.score, 0);
  assert.equal(spam.score_plan.band, 'closed');
  assert.equal(spam.score_plan.breakdown.forced_closed_reason, 'spam');
  assert.equal(spam.ticket_plan.action, 'none');
  assert.equal(spam.ticket_plan.reason, 'wrong_number_spam_sales');
});

test('11. complaint, house-construction estimate, callback and fallback ticket plans', () => {
  const complaint = normaliseInboundPayload(
    makePayload({
      output_agent_variables: makeVars({
        call_intent: 'complaint',
        call_outcome: 'message_taken',
        sentiment: 'neutral',
        urgency: 'normal',
        ticket_needed: 'yes',
        ticket_type: 'complaint',
        ticket_summary: 'Complaint about delivery.',
      }),
      duration: 30,
    }),
    ctx(),
  );
  assert.deepEqual(complaint.ticket_plan, {
    action: 'create',
    ticket_type: 'complaint',
    priority: 'high',
    summary: 'Complaint about delivery.',
    reason: 'complaint_past_purchase',
  });
  assert.ok(complaint.review_flags.includes('complaint'));

  const urgentByUrgency = normaliseInboundPayload(
    makePayload({
      output_agent_variables: makeVars({
        call_intent: 'complaint',
        call_outcome: 'message_taken',
        urgency: 'high',
        ticket_needed: 'yes',
        ticket_type: 'complaint',
      }),
    }),
    ctx(),
  );
  assert.equal(urgentByUrgency.ticket_plan.priority, 'urgent');
  assert.ok(urgentByUrgency.review_flags.includes('high_urgency'));
  assert.ok(urgentByUrgency.review_flags.includes('complaint'));

  const urgentBySentiment = normaliseInboundPayload(
    makePayload({
      output_agent_variables: makeVars({
        call_intent: 'complaint',
        call_outcome: 'message_taken',
        sentiment: 'negative',
        ticket_needed: 'yes',
        ticket_type: 'complaint',
      }),
    }),
    ctx(),
  );
  assert.equal(urgentBySentiment.ticket_plan.priority, 'urgent');
  assert.ok(urgentBySentiment.review_flags.includes('negative_sentiment'));

  const estimate = normaliseInboundPayload(
    makePayload({
      output_agent_variables: makeVars({
        call_intent: 'house_construction',
        call_outcome: 'ticket_created',
        estimate_required: 'yes',
        ticket_needed: 'yes',
        ticket_type: 'estimate_request',
        ticket_summary: 'House estimate wanted.',
        quantity_text: '20 switches',
      }),
      duration: 90,
    }),
    ctx(),
  );
  assert.deepEqual(estimate.ticket_plan, {
    action: 'create',
    ticket_type: 'estimate_request',
    priority: 'high',
    summary: 'House estimate wanted.',
    reason: 'house_construction_estimate_requested',
  });
  // 45 + 20 + 10 quantity + 10 talk = 85 hot.
  assert.equal(estimate.score_plan.score, 85);
  assert.equal(estimate.score_plan.band, 'hot');

  const fallbackValued = normaliseInboundPayload(
    makePayload({
      output_agent_variables: makeVars({
        call_intent: 'other',
        call_outcome: 'message_taken',
        ticket_needed: 'no',
        ticket_type: 'callback',
        ticket_summary: '',
        call_summary: 'Please call back.',
      }),
    }),
    ctx(),
  );
  assert.deepEqual(fallbackValued.ticket_plan, {
    action: 'create',
    ticket_type: 'callback',
    priority: 'normal',
    summary: 'Please call back.',
    reason: 'outcome_implies_ticket',
  });

  const fallbackOther = normaliseInboundPayload(
    makePayload({
      output_agent_variables: makeVars({
        call_intent: '',
        call_outcome: 'message_taken',
        ticket_needed: '',
        ticket_type: '',
        ticket_summary: '',
        call_summary: '',
      }),
    }),
    ctx(),
  );
  assert.deepEqual(fallbackOther.ticket_plan, {
    action: 'create',
    ticket_type: 'other',
    priority: 'normal',
    summary: 'Follow-up requested (other)',
    reason: 'outcome_implies_ticket',
  });
});

test('12. quoted_items mismatch flags review; confirmed match stays clean', () => {
  const mismatch = normaliseInboundPayload(
    makePayload({
      output_agent_variables: makeVars({
        call_intent: 'price_enquiry',
        quoted_items: 'Legrand Allzy ₹99 per module',
      }),
    }),
    ctx({ publishedCatalog: CATALOG_ALLZY }),
  );
  assert.equal(mismatch.quote_check.mismatch, true);
  assert.equal(mismatch.quote_check.reason, 'quoted_amount_not_published');
  assert.deepEqual(mismatch.quote_check.quoted_amounts, [99]);
  assert.deepEqual(mismatch.review_flags, ['quoted_mismatch']);

  const match = normaliseInboundPayload(
    makePayload({
      output_agent_variables: makeVars({
        call_intent: 'price_enquiry',
        quoted_items: 'Legrand Allzy ₹23 per module',
      }),
    }),
    ctx({ publishedCatalog: CATALOG_ALLZY }),
  );
  assert.equal(match.quote_check.mismatch, false);
  assert.equal(match.quote_check.reason, null);
  assert.deepEqual(match.quote_check.quoted_amounts, [23]);
  assert.deepEqual(match.quote_check.matched_series, ['Allzy']);
  assert.deepEqual(match.review_flags, []);

  const noCatalog = normaliseInboundPayload(
    makePayload({
      output_agent_variables: makeVars({
        call_intent: 'price_enquiry',
        quoted_items: 'Legrand Allzy ₹23 per module',
      }),
    }),
    ctx({ publishedCatalog: null }),
  );
  assert.equal(noCatalog.quote_check.mismatch, true);
  assert.equal(noCatalog.quote_check.reason, 'quoted_amount_not_published');
  assert.ok(noCatalog.review_flags.includes('quoted_mismatch'));
});

test('13. out-of-enum values stay raw, normalise to empty and flag invalid_extraction', () => {
  const result = normaliseInboundPayload(
    makePayload({
      output_agent_variables: makeVars({
        call_intent: 'sales_call',
        call_outcome: 'info_given',
        ticket_needed: 'no',
        call_summary: 'Caller tried to sell something.',
      }),
    }),
    ctx(),
  );
  assert.equal(result.variables.call_intent, '');
  assert.equal(result.call_intent, '');
  assert.deepEqual(result.raw_out_of_enum, [{ name: 'call_intent', value: 'sales_call' }]);
  assert.equal(result.invalid_extraction, true);
  assert.equal(result.extraction_missing, false);
  assert.ok(result.review_flags.includes('invalid_extraction'));

  const nonString = normaliseInboundPayload(
    makePayload({
      output_agent_variables: makeVars({ brand: 123 }),
    }),
    ctx(),
  );
  assert.equal(nonString.variables.brand, '');
  assert.equal(nonString.invalid_extraction, true);
  assert.ok(nonString.review_flags.includes('invalid_extraction'));
});

test('14. language selection, wrong_language rule and 40-char cap', () => {
  const wrong = normaliseInboundPayload(
    makePayload({ language: 'Hindi' }),
    ctx({ languages: ['Telugu', 'English'] }),
  );
  assert.equal(wrong.language, 'Hindi');
  assert.ok(wrong.review_flags.includes('wrong_language'));

  const matching = normaliseInboundPayload(
    makePayload({ language: 'english' }),
    ctx({ languages: ['English'] }),
  );
  assert.equal(matching.language, 'english');
  assert.ok(!matching.review_flags.includes('wrong_language'));

  const fromMetadata = normaliseInboundPayload(
    makePayload({ metadata: { language: 'English', language_name: 'Telugu' } }),
    ctx({ languages: ['telugu'] }),
  );
  assert.equal(fromMetadata.language, 'English');

  const fromMetadataName = normaliseInboundPayload(
    makePayload({ language: '   ', metadata: { language_name: 'Telugu' } }),
    ctx({ languages: ['Telugu'] }),
  );
  assert.equal(fromMetadataName.language, 'Telugu');

  const noLanguagesSetting = normaliseInboundPayload(
    makePayload({ language: 'Hindi' }),
    ctx({ languages: null }),
  );
  assert.ok(!noLanguagesSetting.review_flags.includes('wrong_language'));

  const noLanguage = normaliseInboundPayload(
    makePayload({ language: undefined }),
    ctx({ languages: ['English'] }),
  );
  assert.equal(noLanguage.language, null);
  assert.ok(!noLanguage.review_flags.includes('wrong_language'));

  const longLanguage = normaliseInboundPayload(
    makePayload({ language: 'x'.repeat(60) }),
    ctx({ languages: ['English'] }),
  );
  assert.equal(longLanguage.language.length, 40);
});

test('15. unclear_transcript only for missing/unreadable transcript at >=10 s', () => {
  const readable = normaliseInboundPayload(makePayload({ duration: 10 }), ctx());
  assert.ok(!readable.review_flags.includes('unclear_transcript'));

  const cases = [
    [10, null, true],
    [10, [], true],
    [10, { en_text: 'hello' }, true],
    [10, [{ role: 'user', en_text: 123, indic_text: null }], true],
    [10, [{ role: 'user', en_text: '   ' }], true],
    [10, [{ role: 'user', text: 'Hello there' }], false],
    [10, [{ role: 'user', indic_text: 'నమస్తే' }], false],
    [9, null, false],
    [10, [{ role: 'user', en_text: 'Hi' }, { role: 'agent', text: 'Hello' }], false],
  ];
  for (const [duration, transcript, expected] of cases) {
    const result = normaliseInboundPayload(
      makePayload({
        duration,
        interaction_transcript: transcript,
        output_agent_variables: makeVars({ call_intent: 'branch_info' }),
      }),
      ctx(),
    );
    assert.equal(
      result.review_flags.includes('unclear_transcript'),
      expected,
      `duration=${duration} transcript=${JSON.stringify(transcript)}`,
    );
  }
});

test('16. review_flags are sorted and unique across all flag sources', () => {
  const result = normaliseInboundPayload(
    makePayload({
      language: 'Hindi',
      interaction_transcript: null,
      duration: 30,
      output_agent_variables: makeVars({
        call_intent: 'complaint',
        call_outcome: 'message_taken',
        product_category: 'not_a_category',
        sentiment: 'negative',
        urgency: 'high',
        quoted_items: 'Legrand Allzy ₹99 per module',
        ticket_needed: 'yes',
        ticket_type: 'complaint',
        call_summary: 'Complaint.',
      }),
    }),
    ctx({ languages: ['English'], publishedCatalog: CATALOG_ALLZY }),
  );
  assert.deepEqual(result.review_flags, [
    'complaint',
    'high_urgency',
    'invalid_extraction',
    'negative_sentiment',
    'quoted_mismatch',
    'unclear_transcript',
    'wrong_language',
  ]);
  assert.deepEqual(result.review_flags, [...result.review_flags].sort());
  assert.equal(new Set(result.review_flags).size, result.review_flags.length);
});

test('17. score_plan repeat caller signal and wallet_plan IST call date', () => {
  const repeat = normaliseInboundPayload(
    makePayload({ duration: 30 }),
    ctx({ isRepeatCaller7d: true }),
  );
  assert.ok(repeat.score_plan.signals.some((s) => s.name === 'repeat_caller_7d'));
  assert.equal(repeat.score_plan.score, 15);
  assert.equal(repeat.score_plan.band, 'cold');

  const beforeMidnight = normaliseInboundPayload(
    makePayload({
      duration: 61,
      start_datetime: '2026-12-18T18:29:59Z',
      end_datetime: '2026-12-18T18:31:00Z',
    }),
    ctx({ rates: RATES }),
  );
  assert.equal(beforeMidnight.wallet_plan.billable, true);
  assert.equal(beforeMidnight.wallet_plan.billed_minutes, 2);
  assert.equal(beforeMidnight.wallet_plan.charge, 10);
  assert.equal(beforeMidnight.wallet_plan.rate_effective_from, '2026-12-18');

  const afterMidnight = normaliseInboundPayload(
    makePayload({
      duration: 61,
      start_datetime: '2026-12-18T18:30:00Z',
      end_datetime: '2026-12-18T18:31:01Z',
    }),
    ctx({ rates: RATES }),
  );
  assert.equal(afterMidnight.wallet_plan.charge, 14);
  assert.equal(afterMidnight.wallet_plan.rate_effective_from, '2026-12-19');

  const noRates = normaliseInboundPayload(makePayload({ duration: 61 }), ctx());
  assert.deepEqual(noRates.wallet_plan, {
    billable: false,
    billed_minutes: 2,
    charge: null,
    rate_effective_from: null,
    skip_reason: 'no_rate',
  });

  assert.equal(typeof isRepeatCallerWithin7Days, 'function');
  assert.equal(isRepeatCallerWithin7Days('2026-12-18T10:00:00Z', '2026-12-19T10:00:00Z'), true);
});

test('18. normaliseInboundPayload never mutates deep-frozen inputs', () => {
  const frozenPayload = deepFreeze(
    makePayload({
      user_phone_number: '+919000000001',
      output_agent_variables: makeVars({
        call_intent: 'price_enquiry',
        series: 'Allzy',
        quoted_items: 'Legrand Allzy ₹23 per module',
        callback_requested: 'yes',
        callback_datetime: '2026-12-20T17:30+05:30',
        callback_time_text: 'evening',
        ticket_needed: 'yes',
        ticket_type: 'callback',
      }),
      interaction_transcript: [
        { role: 'user', en_text: 'Card 4111 1111 1111 1111 OTP is 482913' },
      ],
      metadata: { end_reason: 'CALL_TRANSFER', language: 'English' },
    }),
  );
  const frozenContext = deepFreeze({
    maskPii: true,
    scoring: { weights: { house_construction: 45 }, bands: { hot_min: 70, warm_min: 40, cold_min: 1, closed: 0 } },
    publishedCatalog: JSON.parse(JSON.stringify(CATALOG_ALLZY)),
    languages: ['English'],
    isRepeatCaller7d: true,
    rates: JSON.parse(JSON.stringify(RATES)),
  });

  const result = normaliseInboundPayload(frozenPayload, frozenContext);
  assert.equal(result.phone_e164, '+919000000001');
  assert.equal(result.transferred, true);
  assert.equal(result.language, 'English');
  assert.equal(result.quote_check.mismatch, false);
  assert.deepEqual(result.callback, {
    requested: true,
    time_text: 'evening',
    due_at: '2026-12-20T12:00:00.000Z',
    number_e164: null,
  });
  assert.equal(result.ticket_plan.action, 'create');
  assert.equal(result.ticket_plan.ticket_type, 'callback');
  assert.equal(result.transcript[0].en_text, 'Card **** **** **** **** OTP is ******');
  assert.ok(result.score_plan.signals.some((s) => s.name === 'repeat_caller_7d'));
  assert.equal(result.wallet_plan.billable, true);
  assert.equal(result.wallet_plan.billed_minutes, 1);
  assert.equal(result.wallet_plan.charge, 7);
  assert.equal(result.wallet_plan.skip_reason, null);
});

test('19. static: reuses Phase 2 contracts, no Node/env/I/O, no re-declared enum contract', () => {
  const src = read('supabase/functions/_shared/inbound-payload.ts');
  assert.match(src, /import\s*\{[^}]*validateExtractedVariables[^}]*\}\s*from\s*'\.\/agent-variables\.ts'/s);
  assert.match(src, /import\s*\{[^}]*OUTPUT_VARIABLE_NAMES[^}]*\}\s*from\s*'\.\/agent-variables\.ts'/s);
  assert.match(src, /import\s*\{[^}]*ticketDecisionFromVariables[^}]*\}\s*from\s*'\.\/ticket-rules\.ts'/s);
  assert.match(src, /import\s*\{[^}]*ticketPriority[^}]*\}\s*from\s*'\.\/ticket-rules\.ts'/s);
  assert.ok(src.includes("export { isRepeatCallerWithin7Days } from './scoring.ts';"));
  assert.ok(src.includes("from './phone.ts'"));
  assert.ok(src.includes("from './privacy.ts'"));
  assert.ok(src.includes("from './scoring.ts'"));
  assert.ok(src.includes("from './wallet.ts'"));
  assert.ok(src.includes("from './quote-check.ts'"));
  assert.ok(src.includes("from './callback-time.ts'"));
  assert.ok(!src.includes('OUTPUT_VARIABLE_ENUMS'));
  assert.ok(!/call_intent\s*:\s*\[/.test(src));
  assert.ok(!/OUTPUT_VARIABLE_NAMES\s*=\s*\[/.test(src));
  assert.ok(!/'call_intent'\s*,\s*'/.test(src));
  assert.ok(!src.includes('node:'));
  assert.ok(!src.includes('process.env'));
  assert.ok(!src.includes('Deno.env'));
  assert.ok(!src.includes('fetch('));
  assert.ok(!src.includes('console.'));
  assert.ok(!src.includes('enum '));
  assert.ok(!src.includes('namespace '));
});

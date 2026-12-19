// Zero-dependency tests for Phase 3 scoring, wallet, quote-check and callback-time modules.
// Run with: node --test tests/phase3-scoring-wallet.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_SCORING,
  computeLeadScore,
  isRepeatCallerWithin7Days,
} from '../supabase/functions/_shared/scoring.ts';
import {
  computeBilledMinutes,
  computeCallCharge,
  istDateFromTimestamp,
  selectRateForCallDate,
} from '../supabase/functions/_shared/wallet.ts';
import { detectQuotedMismatch } from '../supabase/functions/_shared/quote-check.ts';
import { resolveCallbackTime } from '../supabase/functions/_shared/callback-time.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const scoreOf = (variables, overrides = {}) =>
  computeLeadScore({
    variables,
    durationSec: 30,
    isRepeatCaller7d: false,
    scoring: DEFAULT_SCORING,
    emptyExtraction: false,
    ...overrides,
  });

test('1. scoring: worked example house_construction + estimate + quantity + 90s = 85 hot', () => {
  assert.deepEqual(DEFAULT_SCORING, {
    weights: {
      house_construction: 45,
      purchase_visit: 50,
      price_or_product_with_series: 30,
      price_or_product_without_series: 20,
      branch_info: 5,
      estimate_required: 20,
      visit_time_given: 15,
      quantity_given: 10,
      talk_time_ge_60s: 10,
      repeat_caller_7d: 10,
    },
    bands: { hot_min: 70, warm_min: 40, cold_min: 1, closed: 0 },
  });

  const result = scoreOf(
    {
      call_intent: 'house_construction',
      estimate_required: 'yes',
      quantity_text: '20 switches',
    },
    { durationSec: 90 },
  );
  assert.equal(result.computed, true);
  assert.equal(result.score, 85);
  assert.equal(result.band, 'hot');
  assert.equal(result.reason, null);
  assert.deepEqual(result.signals, [
    { name: 'house_construction', points: 45 },
    { name: 'estimate_required', points: 20 },
    { name: 'quantity_given', points: 10 },
    { name: 'talk_time_ge_60s', points: 10 },
  ]);
  assert.deepEqual(result.breakdown, {
    weights: DEFAULT_SCORING.weights,
    signals: result.signals,
    total: 85,
    score: 85,
    band: 'hot',
    forced_closed_reason: null,
  });
});

test('2. scoring: intent weights and pricing series variants', () => {
  const visit = scoreOf({ call_intent: 'purchase_visit' }, { durationSec: 10 });
  assert.equal(visit.score, 50);
  assert.equal(visit.band, 'warm');
  assert.deepEqual(visit.signals, [{ name: 'purchase_visit', points: 50 }]);

  const withSeries = scoreOf(
    { call_intent: 'price_enquiry', series: 'Allzy' },
    { durationSec: 10 },
  );
  assert.equal(withSeries.score, 30);
  assert.equal(withSeries.band, 'cold');
  assert.deepEqual(withSeries.signals, [
    { name: 'price_or_product_with_series', points: 30 },
  ]);

  const withoutSeries = scoreOf(
    { call_intent: 'price_enquiry', series: '   ' },
    { durationSec: 10 },
  );
  assert.equal(withoutSeries.score, 20);
  assert.equal(withoutSeries.band, 'cold');
  assert.deepEqual(withoutSeries.signals, [
    { name: 'price_or_product_without_series', points: 20 },
  ]);

  const productWithSeries = scoreOf(
    { call_intent: 'product_enquiry', series: 'Zencelo' },
    { durationSec: 10 },
  );
  assert.equal(productWithSeries.score, 30);

  const branch = scoreOf({ call_intent: 'branch_info' }, { durationSec: 10 });
  assert.equal(branch.score, 5);
  assert.equal(branch.band, 'cold');
  assert.deepEqual(branch.signals, [{ name: 'branch_info', points: 5 }]);

  const other = scoreOf({ call_intent: 'other' }, { durationSec: 10 });
  assert.equal(other.score, 0);
  assert.equal(other.band, 'closed');
  assert.deepEqual(other.signals, []);
});

test('3. scoring: all bonus signals sum and clamp to 100; talk-time boundary 59.9 vs 60', () => {
  const maxed = scoreOf(
    {
      call_intent: 'purchase_visit',
      estimate_required: 'yes',
      visit_time_text: 'tomorrow at 11',
      quantity_text: '20 pieces',
    },
    { durationSec: 60, isRepeatCaller7d: true },
  );
  assert.equal(maxed.score, 100);
  assert.equal(maxed.band, 'hot');
  assert.equal(maxed.breakdown.total, 115);
  assert.deepEqual(
    maxed.signals.map((s) => s.name),
    [
      'purchase_visit',
      'estimate_required',
      'visit_time_given',
      'quantity_given',
      'talk_time_ge_60s',
      'repeat_caller_7d',
    ],
  );

  const under = scoreOf({ call_intent: 'branch_info' }, { durationSec: 59.9 });
  assert.ok(!under.signals.some((s) => s.name === 'talk_time_ge_60s'));
  const at = scoreOf({ call_intent: 'branch_info' }, { durationSec: 60 });
  assert.ok(at.signals.some((s) => s.name === 'talk_time_ge_60s'));
  assert.equal(at.score, 15);
});

test('4. scoring: band boundaries 0/1/39/40/69/70', () => {
  const cases = [
    [0, 'closed'],
    [1, 'cold'],
    [39, 'cold'],
    [40, 'warm'],
    [69, 'warm'],
    [70, 'hot'],
  ];
  for (const [points, expected] of cases) {
    const result = computeLeadScore({
      variables: { call_intent: 'branch_info' },
      durationSec: 1,
      isRepeatCaller7d: false,
      scoring: { weights: { branch_info: points } },
      emptyExtraction: false,
    });
    assert.equal(result.score, points, `score ${points}`);
    assert.equal(result.band, expected, `band ${points}`);
  }
});

test('5. scoring: spam and do_not_call force 0 closed; empty extraction unchanged', () => {
  const spam = scoreOf({
    call_intent: 'purchase_visit',
    call_outcome: 'spam',
    estimate_required: 'yes',
    quantity_text: '20 pieces',
  });
  assert.equal(spam.computed, true);
  assert.equal(spam.score, 0);
  assert.equal(spam.band, 'closed');
  assert.equal(spam.breakdown.forced_closed_reason, 'spam');
  assert.ok(spam.breakdown.total > 0);

  const dnc = scoreOf({
    call_intent: 'house_construction',
    do_not_call: 'yes',
    estimate_required: 'yes',
  });
  assert.equal(dnc.score, 0);
  assert.equal(dnc.band, 'closed');
  assert.equal(dnc.breakdown.forced_closed_reason, 'do_not_call');

  const both = scoreOf({
    call_intent: 'house_construction',
    call_outcome: 'spam',
    do_not_call: 'yes',
  });
  assert.equal(both.score, 0);
  assert.equal(both.band, 'closed');
  assert.equal(both.breakdown.forced_closed_reason, 'spam');

  const empty = scoreOf(
    {
      call_intent: '',
      call_outcome: '',
      do_not_call: '',
    },
    { emptyExtraction: true },
  );
  assert.deepEqual(empty, {
    computed: false,
    score: null,
    band: null,
    signals: [],
    breakdown: null,
    reason: 'empty_extraction',
  });
});

test('6. scoring: custom weights and bands override per key', () => {
  const custom = scoreOf(
    { call_intent: 'house_construction', estimate_required: 'yes' },
    {
      scoring: {
        weights: { house_construction: 10, estimate_required: 5 },
        bands: { hot_min: 15, warm_min: 10, cold_min: 1 },
      },
    },
  );
  assert.equal(custom.score, 15);
  assert.equal(custom.band, 'hot');
  assert.equal(custom.breakdown.weights.house_construction, 10);
  assert.equal(custom.breakdown.weights.estimate_required, 5);
  assert.equal(custom.breakdown.weights.purchase_visit, DEFAULT_SCORING.weights.purchase_visit);
  assert.equal(custom.breakdown.weights.talk_time_ge_60s, 10);

  const defaultsForBad = scoreOf(
    { call_intent: 'branch_info' },
    { scoring: { weights: { branch_info: 'not-a-number' }, bands: null } },
  );
  assert.equal(defaultsForBad.score, 5);
  assert.equal(defaultsForBad.band, 'cold');
});

test('7. scoring: isRepeatCallerWithin7Days window and ordering', () => {
  const started = '2026-12-19T10:00:00.000Z';
  assert.equal(isRepeatCallerWithin7Days('2026-12-12T10:00:00.001Z', started), true);
  assert.equal(isRepeatCallerWithin7Days('2026-12-12T10:00:00.000Z', started), true);
  assert.equal(isRepeatCallerWithin7Days('2026-12-12T09:59:59.999Z', started), false);
  assert.equal(isRepeatCallerWithin7Days('2026-12-11T10:00:00.000Z', started), false);
  assert.equal(isRepeatCallerWithin7Days('2026-12-19T10:00:01.000Z', started), false);
  assert.equal(isRepeatCallerWithin7Days(started, started), false);
  assert.equal(isRepeatCallerWithin7Days('not-a-date', started), false);
  assert.equal(isRepeatCallerWithin7Days('2026-12-18T10:00:00.000Z', 'bad'), false);
  assert.equal(isRepeatCallerWithin7Days(null, started), false);
  assert.equal(isRepeatCallerWithin7Days(undefined, started), false);
});

test('8. wallet: computeBilledMinutes ceil boundaries and increment fallback', () => {
  for (const zero of [0, -1, -60, null, undefined, NaN, Infinity]) {
    assert.equal(computeBilledMinutes(zero), 0, String(zero));
  }
  for (const [duration, expected] of [
    [0.5, 1],
    [59, 1],
    [60, 1],
    [60.01, 2],
    [61, 2],
    [120, 2],
    [120.01, 3],
  ]) {
    assert.equal(computeBilledMinutes(duration), expected, String(duration));
  }
  assert.equal(computeBilledMinutes(61, 30), 3);
  assert.equal(computeBilledMinutes(61, null), 2);
  assert.equal(computeBilledMinutes(61, 0), 2);
  assert.equal(computeBilledMinutes(61, -10), 2);
  assert.equal(computeBilledMinutes(61), 2);
});

test('9. wallet: IST date conversion around midnight (UTC+05:30)', () => {
  assert.equal(istDateFromTimestamp('2026-12-18T18:29:59Z'), '2026-12-18');
  assert.equal(istDateFromTimestamp('2026-12-18T18:30:00Z'), '2026-12-19');
  assert.equal(istDateFromTimestamp('2026-12-19T00:00:00+05:30'), '2026-12-19');
  assert.equal(istDateFromTimestamp('2026-12-18T23:59:59+05:30'), '2026-12-18');
  assert.equal(istDateFromTimestamp('bad'), null);
  assert.equal(istDateFromTimestamp(''), null);
  assert.equal(istDateFromTimestamp(null), null);
  assert.equal(istDateFromTimestamp(undefined), null);
});

test('10. wallet: selectRateForCallDate picks latest effective_from on or before date', () => {
  const rates = [
    { effective_from: '2026-01-01', client_rate_per_min: 5, increment_sec: 60 },
    { effective_from: '2026-12-01', client_rate_per_min: 6, increment_sec: 60 },
    { effective_from: '2027-01-01', client_rate_per_min: 7, increment_sec: 60 },
  ];
  const snapshot = JSON.stringify(rates);
  assert.equal(selectRateForCallDate(rates, '2026-12-18')?.effective_from, '2026-12-01');
  assert.equal(selectRateForCallDate(rates, '2026-12-01')?.effective_from, '2026-12-01');
  assert.equal(selectRateForCallDate(rates, '2026-11-30')?.effective_from, '2026-01-01');
  assert.equal(selectRateForCallDate(rates, '2025-12-31'), null);
  assert.equal(selectRateForCallDate(rates, null), null);
  assert.equal(selectRateForCallDate(rates, '2026-02-30'), null);
  assert.equal(selectRateForCallDate([], '2026-12-18'), null);
  assert.equal(selectRateForCallDate(null, '2026-12-18'), null);
  assert.equal(JSON.stringify(rates), snapshot);
});

test('11. wallet: computeCallCharge boundaries, IST rate change, skips and result shape', () => {
  const rates = [
    { effective_from: '2026-01-01', client_rate_per_min: 5, increment_sec: 60 },
    { effective_from: '2026-12-19', client_rate_per_min: 7, increment_sec: 60 },
  ];
  const base = {
    direction: 'inbound',
    purpose: 'inbound',
    outcome: 'info_given',
    startedAt: '2026-12-18T10:00:00Z',
    rates,
  };

  for (const [duration, minutes, charge] of [
    [59, 1, 5],
    [60, 1, 5],
    [61, 2, 10],
  ]) {
    const result = computeCallCharge({ ...base, durationSec: duration });
    assert.deepEqual(result, {
      billable: true,
      billed_minutes: minutes,
      charge,
      rate_effective_from: '2026-01-01',
      skip_reason: null,
    });
  }
  assert.deepEqual(Object.keys(computeCallCharge({ ...base, durationSec: 61 })).sort(), [
    'billable',
    'billed_minutes',
    'charge',
    'rate_effective_from',
    'skip_reason',
  ]);

  // IST midnight boundary: 18:29:59Z is the 18th, 18:30:00Z is the 19th.
  const beforeMidnight = computeCallCharge({
    ...base,
    durationSec: 61,
    startedAt: '2026-12-18T18:29:59Z',
  });
  assert.equal(beforeMidnight.charge, 10);
  assert.equal(beforeMidnight.rate_effective_from, '2026-01-01');
  const afterMidnight = computeCallCharge({
    ...base,
    durationSec: 61,
    startedAt: '2026-12-18T18:30:00Z',
  });
  assert.equal(afterMidnight.charge, 14);
  assert.equal(afterMidnight.rate_effective_from, '2026-12-19');

  // Custom increment from the rate row and two-decimal rounding.
  const customIncrement = computeCallCharge({
    ...base,
    durationSec: 61,
    rates: [{ effective_from: '2026-01-01', client_rate_per_min: '5.55', increment_sec: 30 }],
  });
  assert.equal(customIncrement.billed_minutes, 3);
  assert.equal(customIncrement.charge, 16.65);

  // Duration zero/negative/missing -> no_duration.
  for (const badDuration of [0, -5, null, undefined, NaN]) {
    const result = computeCallCharge({ ...base, durationSec: badDuration });
    assert.deepEqual(result, {
      billable: false,
      billed_minutes: 0,
      charge: null,
      rate_effective_from: null,
      skip_reason: 'no_duration',
    });
  }

  // Missing rate -> no_rate with billed minutes preserved, never a zero charge.
  const noRate = computeCallCharge({ ...base, durationSec: 61, rates: [] });
  assert.deepEqual(noRate, {
    billable: false,
    billed_minutes: 2,
    charge: null,
    rate_effective_from: null,
    skip_reason: 'no_rate',
  });
  const beforeEarliest = computeCallCharge({
    ...base,
    durationSec: 61,
    startedAt: '2025-06-01T10:00:00Z',
  });
  assert.equal(beforeEarliest.skip_reason, 'no_rate');
  assert.equal(beforeEarliest.charge, null);

  // Invalid start timestamp.
  const badStart = computeCallCharge({ ...base, durationSec: 61, startedAt: 'not-a-date' });
  assert.equal(badStart.billable, false);
  assert.equal(badStart.charge, null);
  assert.equal(badStart.skip_reason, 'invalid_started_at');

  // Unconnected outbound callbacks are never charged.
  for (const outcome of ['not_connected', 'no_answer', 'busy', 'failed', 'unanswered', ' FAILED ']) {
    const result = computeCallCharge({
      ...base,
      durationSec: 45,
      direction: 'outbound',
      purpose: 'callback',
      outcome,
    });
    assert.deepEqual(result, {
      billable: false,
      billed_minutes: 0,
      charge: null,
      rate_effective_from: null,
      skip_reason: 'outbound_not_connected',
    });
  }
  // Outbound connected/answered callbacks charge normally.
  const connected = computeCallCharge({
    ...base,
    durationSec: 61,
    direction: 'outbound',
    purpose: 'callback',
    outcome: 'connected',
  });
  assert.equal(connected.billable, true);
  assert.equal(connected.billed_minutes, 2);
  assert.equal(connected.charge, 10);
  assert.equal(connected.skip_reason, null);
});

test('12. quote-check: published match, missing mismatch and unconfirmed/unitless', () => {
  const confirmed = [
    {
      brand: 'Legrand',
      series: 'Allzy',
      price: 23,
      price_unit: 'per module',
      needs_confirmation: false,
      active: true,
    },
  ];
  const snapshot = JSON.stringify(confirmed);

  assert.deepEqual(detectQuotedMismatch('', confirmed), {
    mismatch: false,
    reason: null,
    quoted_amounts: [],
    matched_series: [],
  });
  assert.deepEqual(detectQuotedMismatch('   ', confirmed), {
    mismatch: false,
    reason: null,
    quoted_amounts: [],
    matched_series: [],
  });
  assert.deepEqual(detectQuotedMismatch('Legrand Allzy ₹23 per module', confirmed), {
    mismatch: false,
    reason: null,
    quoted_amounts: [23],
    matched_series: ['Allzy'],
  });

  const mismatch = detectQuotedMismatch('Legrand Allzy ₹99 per module', confirmed);
  assert.equal(mismatch.mismatch, true);
  assert.equal(mismatch.reason, 'quoted_amount_not_published');
  assert.deepEqual(mismatch.quoted_amounts, [99]);
  assert.deepEqual(mismatch.matched_series, ['Allzy']);

  // Currency variants and bare decimal; coil lengths are not amounts.
  for (const quote of [
    'Legrand Allzy Rs. 23 per module',
    'Legrand Allzy INR 23 per module',
    'Legrand Allzy 23 rupees per module',
    'Legrand Allzy 23.00 per module',
    'Legrand Allzy ₹23.00 per module',
  ]) {
    const result = detectQuotedMismatch(quote, confirmed);
    assert.equal(result.mismatch, false, quote);
    assert.deepEqual(result.quoted_amounts, [23], quote);
  }
  const coil = detectQuotedMismatch('Finolex 90 metres 180 m 300 metres', [
    {
      brand: 'Finolex',
      series: 'Gold',
      price: 2300,
      price_unit: 'per coil',
      needs_confirmation: false,
      active: true,
    },
  ]);
  assert.equal(coil.mismatch, false);
  assert.deepEqual(coil.quoted_amounts, []);

  // Unconfirmed/unit-less Zencelo row only.
  const zenceloIneligible = [
    {
      brand: 'Schneider',
      series: 'Zencelo',
      price: 220,
      price_unit: null,
      needs_confirmation: true,
      active: true,
    },
  ];
  const unconfirmed = detectQuotedMismatch('Schneider Zencelo ₹220', zenceloIneligible);
  assert.equal(unconfirmed.mismatch, true);
  assert.equal(unconfirmed.reason, 'quoted_item_unconfirmed_or_unitless');
  assert.deepEqual(unconfirmed.quoted_amounts, [220]);

  const unconfirmedNoAmount = detectQuotedMismatch('Schneider Zencelo', zenceloIneligible);
  assert.equal(unconfirmedNoAmount.mismatch, true);
  assert.equal(unconfirmedNoAmount.reason, 'quoted_item_unconfirmed_or_unitless');

  // Confirmed unit-bearing Zencelo with matching price is clean.
  const zenceloEligible = [
    {
      brand: 'Schneider',
      series: 'Zencelo',
      price: 220,
      price_unit: 'per module',
      needs_confirmation: false,
      active: true,
    },
  ];
  const eligibleResult = detectQuotedMismatch('Schneider Zencelo ₹220', zenceloEligible);
  assert.equal(eligibleResult.mismatch, false);
  assert.equal(eligibleResult.reason, null);
  assert.deepEqual(eligibleResult.quoted_amounts, [220]);
  assert.deepEqual(eligibleResult.matched_series, ['Zencelo']);

  // Inactive, zero-price and unitless rows are all ineligible for amounts.
  for (const badRow of [
    { ...confirmed[0], active: false },
    { ...confirmed[0], price: 0 },
    { ...confirmed[0], price: null },
    { ...confirmed[0], price_unit: '   ' },
    { ...confirmed[0], needs_confirmation: true },
    { ...confirmed[0], needs_confirmation: null },
  ]) {
    const result = detectQuotedMismatch('Legrand Allzy ₹23', [badRow]);
    assert.equal(result.mismatch, true);
    assert.equal(result.reason, 'quoted_item_unconfirmed_or_unitless');
  }

  // Missing catalog means any quoted amount mismatches; no numbers/names is clean.
  const missingCatalog = detectQuotedMismatch('₹23 per module', null);
  assert.equal(missingCatalog.mismatch, true);
  assert.equal(missingCatalog.reason, 'quoted_amount_not_published');
  assert.deepEqual(missingCatalog.quoted_amounts, [23]);
  const missingNoAmount = detectQuotedMismatch('asked about wiring', null);
  assert.equal(missingNoAmount.mismatch, false);
  assert.equal(missingNoAmount.reason, null);

  assert.equal(JSON.stringify(confirmed), snapshot);
  assert.deepEqual(
    detectQuotedMismatch('Legrand Allzy ₹23 per module', confirmed),
    detectQuotedMismatch('Legrand Allzy ₹23 per module', confirmed),
  );
});

test('13. callback-time: valid IST datetime to UTC, never invents from free text', () => {
  assert.deepEqual(
    resolveCallbackTime({
      callback_datetime: '2026-12-20T17:30+05:30',
      callback_time_text: '  tomorrow 5:30 pm  ',
      call_started_at: '2026-12-19T10:00:00Z',
    }),
    {
      due_at: '2026-12-20T12:00:00.000Z',
      source: 'callback_datetime',
      requested_text: 'tomorrow 5:30 pm',
    },
  );
  assert.deepEqual(
    resolveCallbackTime({
      callback_datetime: '2026-12-20T17:30:45+05:30',
      callback_time_text: 'evening',
    }),
    {
      due_at: '2026-12-20T12:00:45.000Z',
      source: 'callback_datetime',
      requested_text: 'evening',
    },
  );

  for (const invalidDatetime of [
    '2026-12-20T17:30:00',
    '2026-12-20T17:30:00Z',
    '2026-12-20 17:30+05:30',
    '2026-02-30T10:00+05:30',
    '2026-12-20T25:00+05:30',
    'not a date',
    '',
    123,
    null,
    undefined,
  ]) {
    const result = resolveCallbackTime({
      callback_datetime: invalidDatetime,
      callback_time_text: 'tomorrow morning',
    });
    assert.deepEqual(
      result,
      { due_at: null, source: 'none', requested_text: 'tomorrow morning' },
      String(invalidDatetime),
    );
  }

  const freeTextOnly = resolveCallbackTime({
    callback_time_text: '  after 6 in the evening  ',
    call_started_at: '2026-12-19T10:00:00Z',
  });
  assert.deepEqual(freeTextOnly, {
    due_at: null,
    source: 'none',
    requested_text: 'after 6 in the evening',
  });
  assert.deepEqual(resolveCallbackTime({}), {
    due_at: null,
    source: 'none',
    requested_text: '',
  });
  assert.deepEqual(resolveCallbackTime({ callback_time_text: 42 }), {
    due_at: null,
    source: 'none',
    requested_text: '',
  });
});

test('14. static: pure modules without Node, env, I/O or forbidden wallet fields', () => {
  const scoring = read('supabase/functions/_shared/scoring.ts');
  const wallet = read('supabase/functions/_shared/wallet.ts');
  const quote = read('supabase/functions/_shared/quote-check.ts');
  const callback = read('supabase/functions/_shared/callback-time.ts');
  for (const [name, src] of [
    ['scoring.ts', scoring],
    ['wallet.ts', wallet],
    ['quote-check.ts', quote],
    ['callback-time.ts', callback],
  ]) {
    assert.ok(!src.includes('node:'), `${name}: node:`);
    assert.ok(!src.includes('process.env'), `${name}: process.env`);
    assert.ok(!src.includes('Deno.env'), `${name}: Deno.env`);
    assert.ok(!src.includes('fetch('), `${name}: fetch`);
    assert.ok(!src.includes('enum '), `${name}: enum`);
    assert.ok(!src.includes('namespace '), `${name}: namespace`);
    assert.ok(!src.includes('console.'), `${name}: console`);
  }
  assert.ok(!/\b(cost|margin|provider)\b/i.test(wallet));
  assert.ok(!/\b(cost|margin|provider)\b/i.test(Object.keys(computeCallCharge({ durationSec: 0, direction: 'inbound', startedAt: null, rates: null })).join(' ')));
});

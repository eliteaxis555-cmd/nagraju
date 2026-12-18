// Zero-dependency contract tests for the 26 output variables (AGENT-13, PIPE-09).
// Run with: node --test tests/phase2-agent-variables.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  OUTPUT_VARIABLE_NAMES,
  OUTPUT_VARIABLE_SPECS,
  OUTPUT_VARIABLE_ENUMS,
  validateExtractedVariables,
  blankVariables,
} from '../supabase/functions/_shared/agent-variables.ts';

const PLAN_NAMES = [
  'call_intent',
  'call_outcome',
  'product_category',
  'brand',
  'series',
  'quantity_text',
  'customer_name',
  'site_place',
  'site_in_vizag',
  'estimate_required',
  'requirements_text',
  'visit_branch',
  'visit_time_text',
  'quoted_items',
  'ticket_needed',
  'ticket_type',
  'ticket_summary',
  'unanswered_question',
  'sentiment',
  'urgency',
  'callback_requested',
  'callback_time_text',
  'callback_datetime',
  'callback_number',
  'do_not_call',
  'call_summary',
];

const PLAN_ENUMS = {
  call_intent: [
    'branch_info',
    'product_enquiry',
    'price_enquiry',
    'house_construction',
    'purchase_visit',
    'callback_request',
    'complaint',
    'other',
  ],
  call_outcome: [
    'info_given',
    'ticket_created',
    'callback_requested',
    'visit_planned',
    'transferred',
    'message_taken',
    'abandoned',
    'spam',
    'other',
  ],
  product_category: [
    'wires',
    'switches',
    'lighting',
    'sanitary_plumbing',
    'fans_appliances',
    'jaguar',
    'other',
    'none',
  ],
  site_in_vizag: ['yes', 'no', 'unknown'],
  estimate_required: ['yes', 'no', 'not_asked'],
  visit_branch: ['head_office', 'lighting', 'sanitary_fans_appliances', 'jaguar', 'unsure', 'none'],
  ticket_needed: ['yes', 'no'],
  ticket_type: ['estimate_request', 'product_followup', 'complaint', 'callback', 'other'],
  sentiment: ['positive', 'neutral', 'negative'],
  urgency: ['high', 'normal', 'low'],
  callback_requested: ['yes', 'no'],
  do_not_call: ['yes', 'no'],
};

const ENUM_FIELD_NAMES = Object.keys(PLAN_ENUMS);
const STRING_FIELD_NAMES = PLAN_NAMES.filter((name) => !ENUM_FIELD_NAMES.includes(name));

const validExtraction = () => ({
  call_intent: 'price_enquiry',
  call_outcome: 'info_given',
  product_category: 'switches',
  brand: 'Legrand',
  series: 'Allzy',
  quantity_text: '10 pieces',
  customer_name: 'Ravi Kumar',
  site_place: '',
  site_in_vizag: 'unknown',
  estimate_required: 'not_asked',
  requirements_text: '',
  visit_branch: 'none',
  visit_time_text: '',
  quoted_items: 'Legrand Allzy ₹23 per module',
  ticket_needed: 'no',
  ticket_type: '',
  ticket_summary: '',
  unanswered_question: '',
  sentiment: 'neutral',
  urgency: 'normal',
  callback_requested: 'no',
  callback_time_text: '',
  callback_datetime: '2026-12-19T10:30:00+05:30',
  callback_number: '+910000000000',
  do_not_call: 'no',
  call_summary: 'Caller asked for the price of Legrand Allzy switches.',
});

test('1. 26 names in plan order, one spec each, exact enum values', () => {
  assert.equal(OUTPUT_VARIABLE_NAMES.length, 26);
  assert.deepEqual(OUTPUT_VARIABLE_NAMES, PLAN_NAMES);
  assert.equal(new Set(OUTPUT_VARIABLE_NAMES).size, 26);

  assert.equal(OUTPUT_VARIABLE_SPECS.length, 26);
  assert.deepEqual(
    OUTPUT_VARIABLE_SPECS.map((spec) => spec.name),
    OUTPUT_VARIABLE_NAMES,
  );
  assert.equal(ENUM_FIELD_NAMES.length, 12);
  assert.equal(STRING_FIELD_NAMES.length, 14);

  for (const spec of OUTPUT_VARIABLE_SPECS) {
    assert.ok(['enum', 'string'].includes(spec.type), `${spec.name} has a known type`);
    assert.equal(typeof spec.description, 'string');
    assert.ok(spec.description.length > 0, `${spec.name} has a description`);
    if (spec.type === 'enum') {
      assert.ok(ENUM_FIELD_NAMES.includes(spec.name), `${spec.name} is a plan enum field`);
      assert.deepEqual(spec.values, PLAN_ENUMS[spec.name], `${spec.name} enum values match plan`);
    } else {
      assert.ok(STRING_FIELD_NAMES.includes(spec.name), `${spec.name} is a plan string field`);
      assert.equal(spec.values, undefined, `${spec.name} has no enum values`);
    }
  }

  for (const field of ENUM_FIELD_NAMES) {
    assert.deepEqual(OUTPUT_VARIABLE_ENUMS[field], PLAN_ENUMS[field], `${field} enum map`);
  }
  assert.deepEqual(
    Object.keys(OUTPUT_VARIABLE_ENUMS).sort(),
    [...ENUM_FIELD_NAMES].sort(),
    'enum map has exactly the 12 enum fields',
  );
});

test('2. complete valid object passes and normalises all 26 keys; extra keys ignored', () => {
  const input = validExtraction();
  const result = validateExtractedVariables(input);
  assert.deepEqual(result, {
    ok: true,
    errors: [],
    missing: [],
    outOfEnum: [],
    normalised: input,
  });
  assert.deepEqual(Object.keys(result.normalised), PLAN_NAMES);
  assert.equal(Object.keys(result.normalised).length, 26);

  const withExtra = validateExtractedVariables({ ...input, unexpected_extra: 'ignored' });
  assert.equal(withExtra.ok, true);
  assert.equal('unexpected_extra' in withExtra.normalised, false);
  assert.deepEqual(withExtra.normalised, input);
});

test('3. a missing key fails, is listed in missing and normalises to empty', () => {
  const input = validExtraction();
  delete input.brand;
  const result = validateExtractedVariables(input);
  assert.equal(result.ok, false);
  assert.deepEqual(result.missing, ['brand']);
  assert.equal(result.normalised.brand, '');
  assert.equal(Object.keys(result.normalised).length, 26);
  assert.ok(result.errors.length > 0);
  assert.ok(result.errors.some((message) => message.includes('brand')));

  const missingTwo = validExtraction();
  delete missingTwo.call_summary;
  delete missingTwo.ticket_needed;
  const resultTwo = validateExtractedVariables(missingTwo);
  assert.equal(resultTwo.ok, false);
  assert.deepEqual([...resultTwo.missing].sort(), ['call_summary', 'ticket_needed']);
  assert.equal(resultTwo.normalised.call_summary, '');
  assert.equal(resultTwo.normalised.ticket_needed, '');
});

test('4. enum trim/lowercase, out-of-enum raw preserved and normalised empty, empty accepted', () => {
  const trimmed = validateExtractedVariables({
    ...validExtraction(),
    call_intent: '  Price_Enquiry ',
    ticket_needed: ' NO ',
    sentiment: 'NEGATIVE',
  });
  assert.equal(trimmed.ok, true);
  assert.equal(trimmed.normalised.call_intent, 'price_enquiry');
  assert.equal(trimmed.normalised.ticket_needed, 'no');
  assert.equal(trimmed.normalised.sentiment, 'negative');

  const outOfEnum = validateExtractedVariables({
    ...validExtraction(),
    call_intent: 'Weird_Intent',
  });
  assert.equal(outOfEnum.ok, false);
  assert.deepEqual(outOfEnum.outOfEnum, [{ name: 'call_intent', value: 'Weird_Intent' }]);
  assert.equal(outOfEnum.normalised.call_intent, '');
  assert.ok(outOfEnum.errors.length > 0);
  assert.ok(outOfEnum.errors.some((message) => message.includes('call_intent')));

  const emptyEnum = validateExtractedVariables({
    ...validExtraction(),
    product_category: '',
    call_intent: '   ',
  });
  assert.equal(emptyEnum.ok, true);
  assert.equal(emptyEnum.normalised.product_category, '');
  assert.equal(emptyEnum.normalised.call_intent, '');
  assert.deepEqual(emptyEnum.outOfEnum, []);

  // Every enum value is accepted (lowercased) when valid.
  for (const [field, values] of Object.entries(PLAN_ENUMS)) {
    for (const value of values) {
      const result = validateExtractedVariables({ ...validExtraction(), [field]: value.toUpperCase() });
      assert.equal(result.ok, true, `${field}=${value} should validate`);
      assert.equal(result.normalised[field], value);
    }
  }
});

test('5. non-string string fields rejected; non-object/null/array inputs rejected', () => {
  const badStrings = validateExtractedVariables({
    ...validExtraction(),
    brand: 123,
    series: null,
    call_summary: { text: 'not a string' },
    quoted_items: ['Legrand Allzy ₹23'],
  });
  assert.equal(badStrings.ok, false);
  assert.equal(badStrings.normalised.brand, '');
  assert.equal(badStrings.normalised.series, '');
  assert.equal(badStrings.normalised.call_summary, '');
  assert.equal(badStrings.normalised.quoted_items, '');
  for (const field of ['brand', 'series', 'call_summary', 'quoted_items']) {
    assert.ok(badStrings.errors.some((message) => message.includes(field)), `${field} reported`);
  }

  const badEnumType = validateExtractedVariables({ ...validExtraction(), ticket_needed: 1 });
  assert.equal(badEnumType.ok, false);
  assert.equal(badEnumType.normalised.ticket_needed, '');
  assert.deepEqual(badEnumType.outOfEnum, []);
  assert.ok(badEnumType.errors.length > 0);

  const notObjects = [null, undefined, 'a string', 42, true, [], [validExtraction()], new Date()];
  for (const candidate of notObjects) {
    const result = validateExtractedVariables(candidate);
    assert.equal(result.ok, false, `${String(candidate)} must be rejected`);
    assert.ok(result.errors.length > 0);
    assert.equal(result.normalised && typeof result.normalised, 'object');
    assert.deepEqual(result.normalised, blankVariables());
  }
});

test('6. callback_datetime and callback_number validation when non-empty', () => {
  const validDates = ['2026-12-19T10:30+05:30', '2026-12-19T10:30:00+05:30'];
  for (const value of validDates) {
    const result = validateExtractedVariables({ ...validExtraction(), callback_datetime: value });
    assert.equal(result.ok, true, `${value} should be valid`);
    assert.equal(result.normalised.callback_datetime, value);
  }

  const invalidDates = [
    '2026-12-19 10:30:00+05:30',
    '2026-12-19T10:30:00+00:00',
    '2026-12-19T10:30:00Z',
    '19-12-2026T10:30:00+05:30',
    'tomorrow 10:30',
    'not-a-date',
  ];
  for (const value of invalidDates) {
    const result = validateExtractedVariables({ ...validExtraction(), callback_datetime: value });
    assert.equal(result.ok, false, `${value} should be rejected`);
    assert.equal(result.normalised.callback_datetime, '');
    assert.ok(result.errors.some((message) => message.includes('callback_datetime')));
  }

  const validNumbers = ['+910000000000', '+1234567890', '+123456789012345'];
  for (const value of validNumbers) {
    const result = validateExtractedVariables({ ...validExtraction(), callback_number: value });
    assert.equal(result.ok, true, `${value} should be valid`);
    assert.equal(result.normalised.callback_number, value);
  }

  const invalidNumbers = ['9000000000', '+12345', '+1234567890123456', '+91 00000 00000', 'call me'];
  for (const value of invalidNumbers) {
    const result = validateExtractedVariables({ ...validExtraction(), callback_number: value });
    assert.equal(result.ok, false, `${value} should be rejected`);
    assert.equal(result.normalised.callback_number, '');
    assert.ok(result.errors.some((message) => message.includes('callback_number')));
  }

  const emptyCallbacks = validateExtractedVariables({
    ...validExtraction(),
    callback_datetime: '',
    callback_number: '',
  });
  assert.equal(emptyCallbacks.ok, true);
  assert.equal(emptyCallbacks.normalised.callback_datetime, '');
  assert.equal(emptyCallbacks.normalised.callback_number, '');
});

test('7. blankVariables returns all 26 keys empty and validates clean', () => {
  const blank = blankVariables();
  assert.equal(Object.keys(blank).length, 26);
  assert.deepEqual(Object.keys(blank), PLAN_NAMES);
  for (const name of PLAN_NAMES) {
    assert.equal(blank[name], '');
  }
  assert.notEqual(blankVariables(), blank, 'blankVariables returns a fresh object');

  const result = validateExtractedVariables(blank);
  assert.equal(result.ok, true);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.missing, []);
  assert.deepEqual(result.outOfEnum, []);
  assert.deepEqual(result.normalised, blank);
});

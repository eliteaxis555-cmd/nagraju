// Zero-dependency tests for Phase 5 Calls list and Call page contracts.
// Run with: node --test tests/phase5-calls-ui.test.mjs
// Imports only pure .mjs modules plus erasable .ts modules (Node type stripping).

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  PAGE_SIZE,
  CALL_INTENTS,
  CALL_OUTCOMES,
  CALL_SENTIMENTS,
  CALL_PRODUCT_CATEGORIES,
  CALL_SITE_IN_VIZAG,
  CALL_ANSWER_FIELDS,
  CALL_LIST_COLUMNS,
  EMPTY_CALL_FILTERS,
  normaliseCallFilters,
  buildCallListQuerySpec,
  formatExtractedAnswers,
  formatTranscriptTurns,
  formatCurrencyINR,
  buildRecordingRequest,
} from '../src/lib/calls.mjs';

import {
  detectQuotedMismatchLocal,
  relevantCatalogRows,
  comparisonSummary,
} from '../src/lib/quoted-compare.mjs';

import { detectQuotedMismatch } from '../supabase/functions/_shared/quote-check.ts';
import { OUTPUT_VARIABLE_ENUMS } from '../supabase/functions/_shared/agent-variables.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

// ---------------------------------------------------------------------------
// Task 1 - calls.mjs constants and filters
// ---------------------------------------------------------------------------

test('calls.mjs constants match the Phase 2 output-variable enums as sets', () => {
  assert.deepEqual([...CALL_INTENTS].sort(), [...OUTPUT_VARIABLE_ENUMS.call_intent].sort());
  assert.deepEqual([...CALL_OUTCOMES].sort(), [...OUTPUT_VARIABLE_ENUMS.call_outcome].sort());
  assert.deepEqual(
    [...CALL_PRODUCT_CATEGORIES].sort(),
    [...OUTPUT_VARIABLE_ENUMS.product_category].sort(),
  );
  assert.deepEqual(
    [...CALL_SITE_IN_VIZAG].sort(),
    [...OUTPUT_VARIABLE_ENUMS.site_in_vizag].sort(),
  );
  assert.deepEqual([...CALL_SENTIMENTS].sort(), [...OUTPUT_VARIABLE_ENUMS.sentiment].sort());
  assert.equal(PAGE_SIZE, 50);
});

test('CALL_ANSWER_FIELDS is the ordered 16-label list and EMPTY_CALL_FILTERS is the empty shape', () => {
  assert.deepEqual(CALL_ANSWER_FIELDS, [
    { key: 'intent', label: 'Intent' },
    { key: 'outcome', label: 'Outcome' },
    { key: 'sentiment', label: 'Sentiment' },
    { key: 'urgency', label: 'Urgency' },
    { key: 'language', label: 'Language' },
    { key: 'product_category', label: 'Product category' },
    { key: 'brand', label: 'Brand' },
    { key: 'series', label: 'Series' },
    { key: 'quantity_text', label: 'Quantity' },
    { key: 'site_in_vizag', label: 'In Vizag' },
    { key: 'estimate_required', label: 'Estimate required' },
    { key: 'quoted_items', label: 'Quoted items' },
    { key: 'visit_branch', label: 'Visit branch' },
    { key: 'visit_time_text', label: 'Visit time' },
    { key: 'unanswered_question', label: 'Unanswered question' },
    { key: 'summary', label: 'Summary' },
  ]);
  assert.equal(CALL_ANSWER_FIELDS.length, 16);
  assert.deepEqual(EMPTY_CALL_FILTERS, {
    intent: '',
    outcome: '',
    product_category: '',
    brand: '',
    site_in_vizag: '',
    sentiment: '',
    language: '',
    date: '',
    transferred: null,
    flagged: null,
  });
  assert.deepEqual(CALL_LIST_COLUMNS, [
    'id',
    'interaction_id',
    'contact_id',
    'started_at',
    'duration_sec',
    'charge',
    'phone_e164',
    'intent',
    'outcome',
    'product_category',
    'brand',
    'series',
    'sentiment',
    'language',
    'site_in_vizag',
    'transferred',
    'transfer_answered',
    'review_state',
    'review_flags',
    'starred_for_archive',
    'summary',
    'ticket_id',
  ]);
});

test('normaliseCallFilters trims, caps, validates enums/date, parses booleans and never mutates input', () => {
  for (const bad of [null, undefined, 'x', 1, [], true]) {
    assert.deepEqual(normaliseCallFilters(bad), { ...EMPTY_CALL_FILTERS });
  }

  const longBrand = '  ' + 'b'.repeat(150) + '  ';
  const raw = {
    intent: '  price_enquiry  ',
    outcome: ' info_given ',
    product_category: ' wires ',
    brand: longBrand,
    site_in_vizag: ' yes ',
    sentiment: ' neutral ',
    language: '  Telugu ',
    date: ' 2026-12-19 ',
    transferred: 'yes',
    flagged: 'false',
  };
  const snapshot = JSON.stringify(raw);
  const normalised = normaliseCallFilters(raw);
  assert.equal(JSON.stringify(raw), snapshot, 'input must not be mutated');
  assert.deepEqual(normalised, {
    intent: 'price_enquiry',
    outcome: 'info_given',
    product_category: 'wires',
    brand: 'b'.repeat(100),
    site_in_vizag: 'yes',
    sentiment: 'neutral',
    language: 'Telugu',
    date: '2026-12-19',
    transferred: true,
    flagged: false,
  });

  const invalid = normaliseCallFilters({
    intent: 'not_an_intent',
    outcome: 'not_an_outcome',
    product_category: 'not_a_category',
    site_in_vizag: 'maybe',
    sentiment: 'furious',
    language: '   ',
    brand: 42,
    date: '2026-02-29',
    transferred: 'maybe',
    flagged: {},
  });
  assert.deepEqual(invalid, { ...EMPTY_CALL_FILTERS });

  for (const [input, expected] of [
    [true, true],
    [false, false],
    ['true', true],
    ['TRUE', true],
    ['yes', true],
    ['Yes', true],
    ['1', true],
    ['false', false],
    ['no', false],
    ['No', false],
    ['0', false],
    ['', null],
    ['   ', null],
    [null, null],
    [undefined, null],
    ['maybe', null],
    [1, null],
    [{}, null],
  ]) {
    const result = normaliseCallFilters({ transferred: input, flagged: input });
    assert.equal(result.transferred, expected, `transferred ${JSON.stringify(input)}`);
    assert.equal(result.flagged, expected, `flagged ${JSON.stringify(input)}`);
  }
});

test('buildCallListQuerySpec builds frozen lightweight columns and ordered predicates with IST day bounds', () => {
  const empty = buildCallListQuerySpec({});
  assert.deepEqual(empty.columns, CALL_LIST_COLUMNS);
  assert.equal(empty.columnList, CALL_LIST_COLUMNS.join(', '));
  assert.deepEqual(empty.order, { column: 'started_at', ascending: false });
  assert.equal(empty.pageSize, 50);
  assert.deepEqual(empty.predicates, []);
  assert.equal(empty.dateRange, null);
  assert.equal(empty.columns.includes('transcript'), false);
  assert.equal(empty.columns.includes('variables'), false);
  assert.equal(empty.columnList.includes('transcript'), false);
  assert.equal(empty.columnList.includes('variables'), false);

  const full = buildCallListQuerySpec({
    intent: 'price_enquiry',
    outcome: 'info_given',
    product_category: 'wires',
    brand: 'Finolex',
    site_in_vizag: 'yes',
    sentiment: 'neutral',
    language: 'Telugu',
    transferred: true,
    flagged: true,
    date: '2026-12-19',
  });
  assert.deepEqual(full.dateRange, {
    fromUtc: '2026-12-18T18:30:00.000Z',
    toUtc: '2026-12-19T18:30:00.000Z',
  });
  assert.deepEqual(full.predicates, [
    { column: 'intent', op: 'eq', value: 'price_enquiry' },
    { column: 'outcome', op: 'eq', value: 'info_given' },
    { column: 'product_category', op: 'eq', value: 'wires' },
    { column: 'brand', op: 'ilike', value: '%Finolex%' },
    { column: 'site_in_vizag', op: 'eq', value: 'yes' },
    { column: 'sentiment', op: 'eq', value: 'neutral' },
    { column: 'language', op: 'eq', value: 'Telugu' },
    { column: 'transferred', op: 'eq', value: true },
    { column: 'review_state', op: 'eq', value: 'flagged' },
    { column: 'started_at', op: 'gte', value: '2026-12-18T18:30:00.000Z' },
    { column: 'started_at', op: 'lt', value: '2026-12-19T18:30:00.000Z' },
  ]);

  const notFlagged = buildCallListQuerySpec({ flagged: false, transferred: false });
  assert.deepEqual(notFlagged.predicates, [
    { column: 'transferred', op: 'eq', value: false },
    { column: 'review_state', op: 'neq', value: 'flagged' },
  ]);

  const brandOnly = buildCallListQuerySpec({ brand: '  Anchor  ' });
  assert.deepEqual(brandOnly.predicates, [
    { column: 'brand', op: 'ilike', value: '%Anchor%' },
  ]);

  const badDate = buildCallListQuerySpec({ date: '2026-02-30' });
  assert.deepEqual(badDate.predicates, []);
  assert.equal(badDate.dateRange, null);
});

// ---------------------------------------------------------------------------
// Task 1 - formatting helpers and recording request builder
// ---------------------------------------------------------------------------

test('formatExtractedAnswers returns all 16 ordered fields with trimmed values and em-dash placeholders', () => {
  const answers = formatExtractedAnswers({
    intent: ' price_enquiry ',
    outcome: '',
    sentiment: null,
    urgency: 'high',
    language: undefined,
    product_category: 'wires',
    brand: ' Finolex ',
    series: null,
    quantity_text: '2 coils',
    site_in_vizag: 'yes',
    estimate_required: 'no',
    quoted_items: '₹220',
    visit_branch: '',
    visit_time_text: null,
    unanswered_question: ' do you stock X? ',
    summary: ' Caller asked for wire prices. ',
    ignored_extra: 'not shown',
  });
  assert.equal(answers.length, 16);
  assert.deepEqual(
    answers.map((answer) => answer.key),
    CALL_ANSWER_FIELDS.map((field) => field.key),
  );
  assert.deepEqual(
    answers.map((answer) => answer.label),
    CALL_ANSWER_FIELDS.map((field) => field.label),
  );
  assert.deepEqual(
    answers.map((answer) => answer.value),
    [
      'price_enquiry',
      '—',
      '—',
      'high',
      '—',
      'wires',
      'Finolex',
      '—',
      '2 coils',
      'yes',
      'no',
      '₹220',
      '—',
      '—',
      'do you stock X?',
      'Caller asked for wire prices.',
    ],
  );

  for (const bad of [null, undefined, [], 'call', 7]) {
    const safe = formatExtractedAnswers(bad);
    assert.equal(safe.length, 16);
    assert.ok(safe.every((answer) => answer.value === '—'));
  }
});

test('formatTranscriptTurns maps safe text fields, prefers en_text, falls back and skips empty/non-object turns', () => {
  for (const bad of [null, undefined, {}, 'x', 1]) {
    assert.deepEqual(formatTranscriptTurns(bad), []);
  }

  const turns = formatTranscriptTurns([
    { role: ' caller ', en_text: ' Hello ', indic_text: ' నమస్తే ', text: 'ignored' },
    { role: 'agent', en_text: '', indic_text: ' ధన్యవాదాలు ', text: 'ignored' },
    { role: '', text: ' only text ' },
    { role: 'agent', en_text: 'Same', indic_text: ' Same ' },
    { role: 'agent', en_text: '  ', indic_text: '', text: '' },
    null,
    'not an object',
    [],
    { role: 'agent', en_text: '<b>plain text</b>' },
  ]);
  assert.deepEqual(turns, [
    { role: 'caller', displayText: 'Hello', secondaryText: 'నమస్తే' },
    { role: 'agent', displayText: 'ధన్యవాదాలు', secondaryText: '' },
    { role: 'unknown', displayText: 'only text', secondaryText: '' },
    { role: 'agent', displayText: 'Same', secondaryText: '' },
    { role: 'agent', displayText: '<b>plain text</b>', secondaryText: '' },
  ]);
  assert.equal(turns.every((turn) => typeof turn.displayText === 'string'), true);
  assert.equal(
    turns.every((turn) => Object.keys(turn).sort().join(',') === 'displayText,role,secondaryText'),
    true,
  );
});

test('formatCurrencyINR formats en-IN INR values and returns an em dash for invalid input', () => {
  const formatted = formatCurrencyINR(1234.5);
  assert.equal(typeof formatted, 'string');
  assert.ok(formatted.includes('₹'));
  assert.ok(formatted.includes('1,234'));
  assert.equal(formatCurrencyINR('1234.5'), formatted);
  assert.ok(formatCurrencyINR(0).includes('₹'));
  assert.ok(formatCurrencyINR(0).includes('0'));

  for (const bad of [null, undefined, NaN, Infinity, -Infinity, 'abc', '', '   ', true, {}, []]) {
    assert.equal(formatCurrencyINR(bad), '—');
  }
});

test('buildRecordingRequest builds the GET stream URL with bearer and apikey headers only and rejects invalid input', () => {
  const request = buildRecordingRequest({
    supabaseUrl: ' https://example.supabase.co/// ',
    publishableKey: ' pk_test ',
    accessToken: ' tok_test ',
    callId: ' a b&c ',
  });
  assert.deepEqual(request, {
    url: 'https://example.supabase.co/functions/v1/recording-stream?call_id=a%20b%26c',
    headers: {
      apikey: 'pk_test',
      Authorization: 'Bearer tok_test',
    },
  });
  assert.deepEqual(Object.keys(request).sort(), ['headers', 'url']);
  assert.deepEqual(Object.keys(request.headers).sort(), ['Authorization', 'apikey']);
  assert.equal('body' in request, false);
  assert.equal('method' in request, false);

  const valid = {
    supabaseUrl: 'https://example.supabase.co',
    publishableKey: 'pk',
    accessToken: 'tok',
    callId: 'call-1',
  };
  assert.equal(
    buildRecordingRequest(valid).url,
    'https://example.supabase.co/functions/v1/recording-stream?call_id=call-1',
  );

  const invalidRequests = [
    null,
    undefined,
    'x',
    [],
    {},
    { ...valid, supabaseUrl: '' },
    { ...valid, supabaseUrl: '   ' },
    { ...valid, supabaseUrl: '///' },
    { ...valid, supabaseUrl: 123 },
    { ...valid, publishableKey: '' },
    { ...valid, publishableKey: '  ' },
    { ...valid, publishableKey: null },
    { ...valid, accessToken: '' },
    { ...valid, accessToken: '   ' },
    { ...valid, accessToken: 42 },
    { ...valid, callId: '' },
    { ...valid, callId: '   ' },
    { ...valid, callId: null },
  ];
  for (const input of invalidRequests) {
    assert.throws(
      () => buildRecordingRequest(input),
      (error) => error instanceof Error && error.message === 'invalid_request',
    );
  }
});

// ---------------------------------------------------------------------------
// Task 1 - quoted-vs-published comparator parity
// ---------------------------------------------------------------------------

const CATALOG = [
  {
    id: 'c1',
    category: 'wires',
    brand: 'Finolex',
    series: 'FR',
    price: 1200,
    price_unit: 'coil',
    price_approx: false,
    needs_confirmation: false,
    active: true,
  },
  {
    id: 'c2',
    category: 'wires',
    brand: 'Zencelo',
    series: 'Zencelo',
    price: 220,
    price_unit: 'metre',
    price_approx: true,
    needs_confirmation: false,
    active: true,
  },
  {
    id: 'c3',
    category: 'wires',
    brand: 'Polycab',
    series: 'Eco',
    price: 950,
    price_unit: 'coil',
    price_approx: false,
    needs_confirmation: true,
    active: true,
  },
  {
    id: 'c4',
    category: 'switches',
    brand: 'Anchor',
    series: 'Roma',
    price: 85,
    price_unit: 'piece',
    price_approx: false,
    needs_confirmation: false,
    active: true,
  },
  {
    id: 'c5',
    category: 'lighting',
    brand: 'Havells',
    series: 'Led',
    price: 500,
    price_unit: null,
    price_approx: false,
    needs_confirmation: false,
    active: true,
  },
  {
    id: 'c6',
    category: 'switches',
    brand: 'Legrand',
    series: 'Myrius',
    price: 120,
    price_unit: 'piece',
    price_approx: false,
    needs_confirmation: false,
    active: false,
  },
];

const anchorOnly = [CATALOG[3]];

const PARITY_FIXTURES = [
  {
    name: 'Zencelo around ₹220 eligible match',
    quote: 'Zencelo wire is around ₹220 per metre',
    catalog: CATALOG,
    expected: {
      mismatch: false,
      reason: null,
      quoted_amounts: [220],
      matched_series: ['Zencelo'],
    },
  },
  {
    name: 'quoted ₹85 vs published 85 match',
    quote: 'Anchor Roma switch ₹85 each',
    catalog: CATALOG,
    expected: {
      mismatch: false,
      reason: null,
      quoted_amounts: [85],
      matched_series: ['Roma'],
    },
  },
  {
    name: 'quoted 100 vs published 85 mismatch',
    quote: 'Anchor Roma switch ₹100 each',
    catalog: anchorOnly,
    expected: {
      mismatch: true,
      reason: 'quoted_amount_not_published',
      quoted_amounts: [100],
      matched_series: ['Roma'],
    },
  },
  {
    name: 'unconfirmed brand mention mismatch',
    quote: 'Polycab wire ₹950',
    catalog: CATALOG,
    expected: {
      mismatch: true,
      reason: 'quoted_item_unconfirmed_or_unitless',
      quoted_amounts: [950],
      matched_series: [],
    },
  },
  {
    name: 'unitless row mention mismatch',
    quote: 'Havells light ₹500',
    catalog: CATALOG,
    expected: {
      mismatch: true,
      reason: 'quoted_item_unconfirmed_or_unitless',
      quoted_amounts: [500],
      matched_series: [],
    },
  },
  {
    name: 'inactive row mention mismatch',
    quote: 'Legrand Myrius ₹120',
    catalog: CATALOG,
    expected: {
      mismatch: true,
      reason: 'quoted_item_unconfirmed_or_unitless',
      quoted_amounts: [120],
      matched_series: [],
    },
  },
  {
    name: 'empty quote no mismatch',
    quote: '   ',
    catalog: CATALOG,
    expected: {
      mismatch: false,
      reason: null,
      quoted_amounts: [],
      matched_series: [],
    },
  },
  {
    name: 'no amounts and no known name no mismatch',
    quote: 'please call me back tomorrow',
    catalog: CATALOG,
    expected: {
      mismatch: false,
      reason: null,
      quoted_amounts: [],
      matched_series: [],
    },
  },
  {
    name: 'comma amount ₹1,200 matches published 1200',
    quote: 'Finolex FR wire ₹1,200 per coil',
    catalog: CATALOG,
    expected: {
      mismatch: false,
      reason: null,
      quoted_amounts: [1200],
      matched_series: ['FR'],
    },
  },
  {
    name: 'unconfirmed row amount mismatch',
    quote: 'wires at ₹85',
    catalog: [
      {
        id: 'u1',
        category: 'switches',
        brand: 'Anchor',
        series: 'Roma',
        price: 85,
        price_unit: 'piece',
        needs_confirmation: true,
        active: true,
      },
    ],
    expected: {
      mismatch: true,
      reason: 'quoted_amount_not_published',
      quoted_amounts: [85],
      matched_series: [],
    },
  },
  {
    name: 'amount with empty catalog mismatch',
    quote: '₹220',
    catalog: [],
    expected: {
      mismatch: true,
      reason: 'quoted_amount_not_published',
      quoted_amounts: [220],
      matched_series: [],
    },
  },
];

test('detectQuotedMismatchLocal matches quote-check.ts byte-for-byte on all parity fixtures', () => {
  for (const fixture of PARITY_FIXTURES) {
    const local = detectQuotedMismatchLocal(fixture.quote, fixture.catalog);
    const server = detectQuotedMismatch(fixture.quote, fixture.catalog);
    assert.deepEqual(local, server, `parity mismatch for ${fixture.name}`);
    assert.deepEqual(local, fixture.expected, `unexpected result for ${fixture.name}`);
    assert.deepEqual(Object.keys(local).sort(), [
      'matched_series',
      'mismatch',
      'quoted_amounts',
      'reason',
    ]);
  }
});

test('relevantCatalogRows filters case-insensitively by brand/series/category, keeps order/flags and caps at 50', () => {
  assert.deepEqual(relevantCatalogRows({ brand: 'finolex' }, CATALOG).map((row) => row.id), ['c1']);
  assert.deepEqual(relevantCatalogRows({ series: 'rom' }, CATALOG).map((row) => row.id), ['c4']);
  assert.deepEqual(relevantCatalogRows({ series: 'MYRIUS' }, CATALOG).map((row) => row.id), ['c6']);
  assert.deepEqual(
    relevantCatalogRows({ product_category: 'wires' }, CATALOG).map((row) => row.id),
    ['c1', 'c2', 'c3'],
  );
  assert.deepEqual(
    relevantCatalogRows({ brand: 'Anchor', product_category: 'lighting' }, CATALOG).map((row) => row.id),
    ['c4', 'c5'],
  );
  // Ineligible rows stay in the display list with their flags preserved.
  const wires = relevantCatalogRows({ product_category: 'wires' }, CATALOG);
  assert.equal(wires.find((row) => row.id === 'c3').needs_confirmation, true);
  assert.equal(wires.find((row) => row.id === 'c3').active, true);

  assert.deepEqual(relevantCatalogRows({}, CATALOG), []);
  assert.deepEqual(relevantCatalogRows({ brand: '   ' }, CATALOG), []);
  assert.deepEqual(relevantCatalogRows(null, CATALOG), []);
  assert.deepEqual(relevantCatalogRows([], CATALOG), []);
  assert.deepEqual(relevantCatalogRows({ brand: 'Finolex' }, null), []);
  assert.deepEqual(relevantCatalogRows({ brand: 'Fin' }, CATALOG), []);
  assert.deepEqual(relevantCatalogRows({ product_category: 'wire' }, CATALOG), []);

  const many = Array.from({ length: 60 }, (_, index) => ({
    id: `row-${index}`,
    category: 'wires',
    brand: 'Finolex',
    series: `S${index}`,
    price: 10,
    price_unit: 'piece',
    needs_confirmation: index === 0 ? true : false,
    active: true,
  }));
  const capped = relevantCatalogRows({ brand: 'Finolex' }, many);
  assert.equal(capped.length, 50);
  assert.equal(capped[0].id, 'row-0');
  assert.equal(capped[0].needs_confirmation, true);
  assert.equal(capped[49].id, 'row-49');
});

test('comparisonSummary handles no_quote/match/mismatch with full-catalog status scope and independent review flag', () => {
  const noQuote = comparisonSummary(
    { brand: 'Finolex', quoted_items: '   ', catalog_version: 4, review_flags: ['quoted_mismatch'] },
    CATALOG,
  );
  assert.deepEqual(noQuote, {
    status: 'no_quote',
    reason: null,
    quotedAmounts: [],
    matchedSeries: [],
    rows: [CATALOG[0]],
    callCatalogVersion: 4,
    reviewFlagged: true,
  });

  const match = comparisonSummary(
    {
      brand: 'Anchor',
      quoted_items: 'Anchor Roma switch ₹85 each',
      catalog_version: 2,
      review_flags: [],
    },
    CATALOG,
  );
  assert.equal(match.status, 'match');
  assert.equal(match.reason, null);
  assert.deepEqual(match.quotedAmounts, [85]);
  assert.deepEqual(match.matchedSeries, ['Roma']);
  assert.deepEqual(match.rows, [CATALOG[3]]);
  assert.equal(match.callCatalogVersion, 2);
  assert.equal(match.reviewFlagged, false);

  const mismatch = comparisonSummary(
    { brand: 'Anchor', quoted_items: 'Anchor Roma ₹100', catalog_version: 2, review_flags: [] },
    CATALOG,
  );
  assert.equal(mismatch.status, 'mismatch');
  assert.equal(mismatch.reason, 'quoted_amount_not_published');
  assert.deepEqual(mismatch.rows, [CATALOG[3]]);

  // Unconfirmed row outside the filtered display rows but inside the full
  // catalog still drives status/reason (same scope as the server check).
  const outsideUnconfirmed = comparisonSummary(
    {
      brand: 'Finolex',
      series: '',
      product_category: '',
      quoted_items: 'Polycab wire ₹950',
      catalog_version: 5,
      review_flags: [],
    },
    [CATALOG[0], CATALOG[2]],
  );
  assert.equal(outsideUnconfirmed.status, 'mismatch');
  assert.equal(outsideUnconfirmed.reason, 'quoted_item_unconfirmed_or_unitless');
  assert.deepEqual(outsideUnconfirmed.rows, [CATALOG[0]]);

  // Amount mismatch on rows outside the filtered display list.
  const outsideAmount = comparisonSummary(
    { brand: 'Finolex', quoted_items: 'wire ₹999', catalog_version: 2, review_flags: [] },
    CATALOG,
  );
  assert.equal(outsideAmount.status, 'mismatch');
  assert.equal(outsideAmount.reason, 'quoted_amount_not_published');
  assert.deepEqual(outsideAmount.rows, [CATALOG[0]]);

  // Stored flag is reported independently and never hidden by a computed match.
  const flaggedMatch = comparisonSummary(
    {
      brand: 'Anchor',
      quoted_items: 'Anchor Roma switch ₹85',
      catalog_version: 1,
      review_flags: ['quoted_mismatch'],
    },
    CATALOG,
  );
  assert.equal(flaggedMatch.status, 'match');
  assert.equal(flaggedMatch.reviewFlagged, true);

  const unflaggedMismatch = comparisonSummary(
    {
      brand: 'Anchor',
      quoted_items: 'Anchor Roma switch ₹999',
      catalog_version: 1,
      review_flags: ['negative_sentiment'],
    },
    CATALOG,
  );
  assert.equal(unflaggedMismatch.status, 'mismatch');
  assert.equal(unflaggedMismatch.reviewFlagged, false);

  // Catalog version only when a real integer; fallback for absent call/catalog.
  assert.equal(
    comparisonSummary({ quoted_items: 'x', catalog_version: '3' }, CATALOG).callCatalogVersion,
    null,
  );
  assert.equal(
    comparisonSummary({ quoted_items: 'x', catalog_version: 2.5 }, CATALOG).callCatalogVersion,
    null,
  );
  assert.equal(
    comparisonSummary({ quoted_items: 'x', catalog_version: 0 }, CATALOG).callCatalogVersion,
    0,
  );
  const noCall = comparisonSummary(null, null);
  assert.deepEqual(noCall, {
    status: 'no_quote',
    reason: null,
    quotedAmounts: [],
    matchedSeries: [],
    rows: [],
    callCatalogVersion: null,
    reviewFlagged: false,
  });
  const noCatalog = comparisonSummary({ quoted_items: '₹220', catalog_version: 1 }, null);
  assert.equal(noCatalog.status, 'mismatch');
  assert.equal(noCatalog.reason, 'quoted_amount_not_published');
  assert.deepEqual(noCatalog.rows, []);
});

test('pure calls and quoted-compare modules stay dependency-free with no secrets, logging or HTML injection', () => {
  const callsSource = read('src/lib/calls.mjs');
  const compareSource = read('src/lib/quoted-compare.mjs');

  for (const [name, source] of [
    ['calls.mjs', callsSource],
    ['quoted-compare.mjs', compareSource],
  ]) {
    assert.ok(!/@supabase\/supabase-js/.test(source), `${name} must not import supabase-js`);
    assert.ok(!/from\s+['"]react['"]/.test(source), `${name} must not import react`);
    assert.ok(!/from\s+['"]next(\/|['"])/.test(source), `${name} must not import next`);
    assert.ok(!/from\s+['"]node:/.test(source), `${name} must not import Node builtins`);
    assert.ok(!/process\.env/.test(source), `${name} must not read env`);
    assert.ok(!/console\s*\./.test(source), `${name} must not log`);
    assert.ok(!/localStorage|sessionStorage|indexedDB/.test(source), `${name} must not use storage`);
    assert.ok(!source.includes('dangerouslySetInnerHTML'), `${name} must not inject HTML`);
    assert.ok(!/service_role/i.test(source), `${name} must not reference service_role`);
    assert.ok(!/SUPABASE_SERVICE_ROLE_KEY|SARVAM_API_KEY|TOOL_SECRET|CRON_SECRET/.test(source));
    assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(source));
    assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(source));
    assert.ok(!/fetch\s*\(/.test(source), `${name} must not call fetch`);
  }

  assert.match(
    callsSource,
    /import\s*\{\s*istDayRangeUtc,\s*isIstDateString\s*\}\s*from\s*['"]\.\/ist\.mjs['"]/,
  );
  assert.equal((callsSource.match(/^\s*import\s/gm) || []).length, 1);
  assert.equal(/^\s*import\s/m.test(compareSource), false);
  assert.ok(compareSource.includes('detectQuotedMismatchLocal'));
  assert.ok(compareSource.includes('relevantCatalogRows'));
  assert.ok(compareSource.includes('comparisonSummary'));
});

// ---------------------------------------------------------------------------
// Task 2 - Calls list page static contract
// ---------------------------------------------------------------------------

test('Calls list page renders labelled filters, lightweight RLS query, pagination, states, links and Realtime refresh', () => {
  const source = read('src/app/calls/page.jsx');

  assert.ok(source.includes("'use client'"));
  assert.ok(source.includes('v_calls_masked'));
  assert.ok(!/from\('calls'\)/.test(source), 'must read the masked view, not the calls base table');
  assert.ok(source.includes('buildCallListQuerySpec'));
  assert.ok(source.includes('.select(spec.columnList)'));
  assert.ok(source.includes('useLiveRefresh(client, [\'calls\'],'));

  for (const op of ['.eq(', '.neq(', '.ilike(', '.gte(', '.lt(']) {
    assert.ok(source.includes(op), `query must apply predicate op ${op}`);
  }
  assert.ok(source.includes('.range(from, from + PAGE_SIZE)'));
  assert.ok(source.includes('PAGE_SIZE'));
  assert.ok(source.includes('useSearchParams'));
  assert.ok(source.includes('Suspense'));
  assert.match(source, /<Suspense[\s\S]*<CallsView\s*\/>[\s\S]*<\/Suspense>/);

  for (const text of [
    'Intent',
    'Outcome',
    'Product category',
    'Brand',
    'In Vizag',
    'Sentiment',
    'Language',
    'Date (IST)',
    'Transferred',
    'Flagged',
    'Not flagged',
    'Apply',
    'Clear',
    'All intents',
    'All outcomes',
    'All categories',
    'Any',
    'type="date"',
    'aria-label="Date (IST)"',
    'htmlFor="calls-filter-',
    'CALL_INTENTS',
    'CALL_OUTCOMES',
    'CALL_PRODUCT_CATEGORIES',
    'CALL_SITE_IN_VIZAG',
    'CALL_SENTIMENTS',
    'EMPTY_CALL_FILTERS',
    'normaliseCallFilters',
    'No calls match these filters.',
    'Loading calls…',
    'Could not load calls. Try again.',
    'role="alert"',
    'Retry',
    'formatIst(',
    '/call?id=',
    '/contacts?id=',
    'Times shown in IST',
    'Phone numbers are masked for viewer accounts.',
    'Previous',
    'Next',
    'Page {page + 1}',
    'hasMore',
    'formatCurrencyINR',
  ]) {
    assert.ok(source.includes(text), `calls page must contain ${text}`);
  }

  // Table headers / row data.
  for (const text of [
    'Started (IST)',
    'Caller',
    'Intent / Outcome',
    'Product',
    'Sentiment',
    'Language',
    'Transfer',
    'Star',
    'Flags',
    'Summary',
    'Links',
    'scope="col"',
    'row.phone_e164 || \'—\'',
    'row.transfer_answered === true',
    'row.transfer_answered === false',
    'Unknown',
    'row.starred_for_archive',
    'row.review_state === \'flagged\'',
    'row.review_flags.join',
    'Open call',
    'Contact',
  ]) {
    assert.ok(source.includes(text), `calls page row/table contract must contain ${text}`);
  }

  // Viewer masking relies only on the SQL view; never mask/mangle in React.
  assert.ok(!/\.slice\(-4\)/.test(source), 'must not slice phone numbers in React');
  assert.ok(!source.includes('***'), 'must not mask phone numbers in React');
  assert.ok(!/mask_phone|maskPhone/.test(source), 'must not implement client masking helpers');

  // Lightweight list: transcript/variables never appear in this screen source.
  assert.equal(source.includes('transcript'), false, 'list page must not reference transcript');
  assert.equal(source.includes('variables'), false, 'list page must not reference variables');

  // Hygiene: no writes, logging, storage, secrets, cookies, Server Actions or HTML injection.
  assert.ok(!/console\s*\./.test(source), 'no console logging');
  assert.ok(!source.includes('localStorage'));
  assert.ok(!source.includes('sessionStorage'));
  assert.ok(!source.includes('dangerouslySetInnerHTML'));
  assert.ok(!/\.(insert|update|delete|upsert|rpc)\(/.test(source), 'no direct table writes or rpc');
  assert.ok(!/service_role/i.test(source));
  assert.ok(!source.includes("'use server'"));
  assert.ok(!/cookies\s*\(/.test(source));
  assert.ok(!/SUPABASE_SERVICE_ROLE_KEY|SARVAM_API_KEY|TOOL_SECRET|CRON_SECRET/.test(source));
  assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(source));
  assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(source));
  assert.ok(!/Bearer [A-Za-z0-9._~-]{10,}/.test(source));
  assert.ok(!/apps\.sarvam\.ai/.test(source));
});

test('Calls list background Realtime refresh keeps rows mounted without blocking loading', () => {
  const source = read('src/app/calls/page.jsx');
  assert.ok(source.includes('async (pageIndex, filters, options = {}) => {'));
  assert.match(
    source,
    /const background = Boolean\(options && options\.background === true\);\s*if \(!background\) \{\s*setLoading\(true\);/,
  );
  assert.ok(source.includes("useLiveRefresh(client, ['calls'], () => load(page, applied, { background: true }))"));
  assert.equal((source.match(/setLoading\(true\)/g) || []).length, 1);
});

test('Call page keeps audio and rendered call content mounted during background refresh', () => {
  const source = read('src/app/call/page.jsx');
  assert.ok(source.includes('const loadedRef = useRef(false);'));
  assert.match(
    source,
    /const initial = !loadedRef\.current;\s*if \(initial\) \{\s*setLoading\(true\);/,
  );
  assert.equal((source.match(/setLoading\(true\)/g) || []).length, 1);
  assert.ok(source.includes('loadedRef.current = true;'));
  assert.match(source, /useEffect\(\(\) => \{\s*loadedRef\.current = false;[\s\S]*?setLoading\(Boolean\(id\)\);[\s\S]*?\}, \[id\]\);/);
  assert.ok(source.includes("useLiveRefresh(client, ['calls', 'tickets'], () => load())"));
  assert.ok(source.includes('<audio controls autoPlay src={audioUrl} />'));
  assert.ok(!/if \(loading\)\s*\{\s*return[\s\S]{0,160}setAudio/.test(source));
});

test('Call page aborts stale recording fetches, revokes late object URLs and resets audio on id change', () => {
  const source = read('src/app/call/page.jsx');
  assert.ok(source.includes('const audioAbortRef = useRef(null);'));
  assert.ok(source.includes('const audioRequestSeqRef = useRef(0);'));
  assert.ok(source.includes('const activeCallIdRef = useRef(id);'));
  assert.ok(source.includes('activeCallIdRef.current = id;'));
  assert.ok(source.includes('new AbortController()'));
  assert.ok(source.includes('audioAbortRef.current.abort();'));
  assert.match(
    source,
    /const isStale = \(\) =>\s*requestSeq !== audioRequestSeqRef\.current \|\| activeCallIdRef\.current !== requestCallId;/,
  );
  const playBlock = source.slice(source.indexOf('const playAudio = async'), source.indexOf('const runAction = async'));
  assert.ok((playBlock.match(/if \(isStale\(\)\) return;/g) || []).length >= 3);
  assert.match(
    playBlock,
    /const objectUrl = URL\.createObjectURL\(blob\);\s*if \(isStale\(\)\) \{\s*URL\.revokeObjectURL\(objectUrl\);\s*return;\s*\}/,
  );
  assert.match(playBlock, /signal: controller \? controller\.signal : undefined/);
  const idEffect = source.slice(source.indexOf('audioRequestSeqRef.current += 1;', source.indexOf('useLiveRefresh') - 1200));
  assert.ok(idEffect.includes('setAudioStatus(\'idle\')'));
  const stopBlock = source.slice(source.indexOf('function stopAudio()'), source.indexOf('const playAudio = async'));
  assert.ok(stopBlock.includes('audioRequestSeqRef.current += 1;'));
  assert.ok(stopBlock.includes('audioAbortRef.current.abort();'));
  assert.ok(source.includes('onClick={stopAudio}'));
  assert.ok(source.includes('Cancel'));
});

// ---------------------------------------------------------------------------
// Task 3 - Call page static contract
// ---------------------------------------------------------------------------

test('Call page loads masked row/ticket/catalog, renders blocks and guards states accessibly', () => {
  const source = read('src/app/call/page.jsx');

  assert.ok(source.includes("'use client'"));
  assert.ok(source.includes('Suspense'));
  assert.ok(source.includes('useSearchParams'));
  assert.ok(source.includes("const id = searchParams.get('id') || '';"));
  assert.match(source, /<Suspense[\s\S]*<CallView\s*\/>[\s\S]*<\/Suspense>/);
  assert.ok(source.includes('from \'../../lib/session-context.jsx\''));
  assert.ok(source.includes('from \'../../lib/session.mjs\''));
  assert.ok(source.includes('getBrowserConfig'));
  assert.ok(source.includes('invokeDashboardFunction'));
  assert.ok(source.includes('formatIst('));
  assert.ok(source.includes('comparisonSummary'));
  assert.ok(source.includes('fetchAllRows'));
  assert.ok(source.includes("from '../../lib/paging.mjs'"));
  assert.ok(!source.includes('.limit(500)'));
  assert.match(source, /fetchAllRows\(\(\) =>\s*client\s*\.from\('catalog_items'\)/);
  assert.ok(source.includes('formatExtractedAnswers'));
  assert.ok(source.includes('formatTranscriptTurns'));
  assert.ok(source.includes('buildRecordingRequest('));
  assert.ok(source.includes('useLiveRefresh(client, [\'calls\', \'tickets\'],'));
  assert.ok(source.includes('can('));
  assert.ok(source.includes('recording-stream'));

  // Reads: single masked row incl. transcript, linked ticket, publishable catalog rows.
  assert.ok(source.includes('v_calls_masked'));
  assert.ok(source.includes('catalog_items'));
  assert.ok(source.includes("from('tickets')"));
  assert.ok(!/from\('calls'\)/.test(source), 'must read the masked view, not the calls base table');
  for (const field of [
    'transcript',
    'human_override',
    'review_flags',
    'starred_for_archive',
    'transfer_answered',
    'catalog_version',
    'quoted_items',
    'billed_minutes',
    'charge',
    'ticket_id',
  ]) {
    assert.ok(source.includes(field), `call page query/select contract must reference ${field}`);
  }
  for (const field of [
    'price_unit',
    'price_approx',
    'needs_confirmation',
    'active',
    'needs_confirmation',
  ]) {
    assert.ok(source.includes(field), `catalog_items select must reference ${field}`);
  }
  assert.ok(source.includes('.eq(\'id\', id)'));
  assert.ok(source.includes('call.transcript'));
  assert.ok(source.includes('call.phone_e164 || \'—\''));

  // Sections and copy.
  for (const text of [
    'Back to calls',
    'Call — ',
    'Caller',
    'Started',
    'Ended',
    'Duration',
    'Direction',
    'Cost',
    'formatCurrencyINR',
    'Catalog version',
    'Review flags',
    'Recording',
    'Play recording',
    'Stop',
    'No recording is available for this call.',
    'You do not have access to call audio.',
    'Could not load the recording. Try again.',
    'Transcript',
    'No transcript available.',
    'Extracted answers',
    'Quoted vs published list',
    'Quoted by agent',
    'Published list (current confirmed catalog)',
    'Catalog version in force',
    'No quoted items recorded.',
    'No matching published catalog rows.',
    'Match',
    'Mismatch',
    'No quote',
    'quoted_mismatch flagged',
    'Quoted amount is not on the published list.',
    'Quoted item is unconfirmed or has no unit.',
    'Confirmed',
    'Unconfirmed',
    'Unit missing',
    'Inactive',
    'current confirmed catalog',
    'No auto-correction is applied.',
    'Linked ticket',
    'No linked ticket.',
    'T-',
    'padStart(4, \'0\')',
    '/tickets',
    'Staff actions',
    'Viewer accounts are read-only.',
    'Correct outcome',
    'Choose outcome',
    'CALL_OUTCOMES',
    'Reason (optional)',
    'Save outcome',
    'Transfer answered?',
    'Not a transferred call.',
    'Star for archive',
    'Remove star',
    'aria-pressed',
    'Recorded overrides',
    'Outcome corrected:',
    'Transfer answered:',
    'human_override',
    'No call selected.',
    'Call not found.',
    'Loading call…',
    'Retry',
    'role="status"',
    'role="alert"',
    '/contacts?id=',
    '/calls',
  ]) {
    assert.ok(source.includes(text), `call page must contain ${text}`);
  }
  assert.ok(source.includes('htmlFor="call-outcome-select"'));
  assert.ok(source.includes('htmlFor="call-outcome-reason"'));
  assert.ok(source.includes('maxLength={500}'));

  // Transcript rendered as safe text nodes only.
  assert.ok(!source.includes('dangerouslySetInnerHTML'));
  assert.ok(source.includes('turn.displayText'));
  assert.ok(source.includes('turn.secondaryText'));

  // Audio: role-gated on-demand GET via buildRecordingRequest -> blob -> object URL,
  // revoked on Stop/unmount, viewer disabled control with explanation and no fetch.
  assert.ok(source.includes("can(profile?.role, 'streamAudio')"));
  assert.ok(source.includes("can(profile?.role, 'reviewCalls')"));
  assert.ok(source.includes('const { data } = await client.auth.getSession();'));
  assert.ok(source.includes('data?.session?.access_token'));
  assert.ok(source.includes('buildRecordingRequest({'));
  assert.ok(source.includes('accessToken,'));
  assert.match(
    source,
    /fetch\(request\.url,\s*\{\s*method:\s*'GET',\s*headers:\s*request\.headers,\s*signal:\s*controller \? controller\.signal : undefined,\s*\}\)/,
  );
  assert.ok(!source.includes('body:'), 'audio fetch must not send a body');
  assert.ok(source.includes('.blob()'));
  assert.ok(source.includes('URL.createObjectURL(blob)'));
  assert.ok(source.includes('URL.revokeObjectURL('));
  assert.ok(source.includes('onClick={stopAudio}'));
  assert.ok(source.includes('<audio controls autoPlay src={audioUrl} />'));
  assert.match(source, /return \(\) => \{[\s\S]*URL\.revokeObjectURL\(audioUrlRef\.current\)/);
  assert.ok(source.includes('disabled={audioStatus === \'loading\'}'));
  assert.match(source, /<button[^>]*disabled[^>]*>\s*Play recording\s*<\/button>/);
  assert.ok(source.includes('Audio is available to staff roles'));
  assert.ok(source.includes('Viewer accounts see masked phone numbers.'));

  // Staff actions: enum outcomes, transfer yes/no, star toggle and call-review only.
  for (const text of [
    "'correct_outcome'",
    "'transfer_answered'",
    "'star'",
    "'unstar'",
    "invokeDashboardFunction(client, 'call-review',",
    'reason: trimmedReason ? trimmedReason : null',
    'Choose an outcome.',
    'You do not have permission to change this call.',
    'This call no longer exists.',
    'Only a transferred call can be marked answered.',
    'call_not_transferred',
    'Could not save the change. Try again.',
    'aria-pressed={call.transfer_answered === true}',
    'aria-pressed={call.transfer_answered === false}',
    'aria-pressed={Boolean(call.starred_for_archive)}',
    'disabled={savingAction !== null}',
    'formatIst(call.human_override.outcome.at)',
  ]) {
    assert.ok(source.includes(text), `call page staff actions must contain ${text}`);
  }
  assert.ok(source.includes('transfer_answered: true'));
  assert.ok(source.includes('transfer_answered: false'));
  assert.ok(source.includes('outcome: outcomeValue'));
  assert.ok(source.includes('call_id: call.id'));

  // Viewer masking relies only on the SQL view; never mask/mangle in React.
  assert.ok(!/\.slice\(-4\)/.test(source));
  assert.ok(!source.includes('***'));
  assert.ok(!/mask_phone|maskPhone/.test(source));

  // Hygiene: no writes, logging, storage, secrets, direct Sarvam calls, signed URLs,
  // timezone-local formatting or HTML injection. Uses next/link for navigation.
  assert.ok(!/console\s*\./.test(source), 'no console logging');
  assert.ok(!source.includes('localStorage'));
  assert.ok(!source.includes('sessionStorage'));
  assert.ok(!source.includes('indexedDB'));
  assert.ok(!source.includes('dangerouslySetInnerHTML'));
  assert.ok(!/\.(insert|update|delete|upsert|rpc)\(/.test(source), 'no direct table writes or rpc');
  assert.ok(!/service_role/i.test(source));
  assert.ok(!source.includes("'use server'"));
  assert.ok(!/cookies\s*\(/.test(source));
  assert.ok(!source.includes('toLocaleString('));
  assert.ok(!/SUPABASE_SERVICE_ROLE_KEY|SARVAM_API_KEY|TOOL_SECRET|CRON_SECRET/.test(source));
  assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(source));
  assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(source));
  assert.ok(!/Bearer [A-Za-z0-9._~-]{10,}/.test(source));
  assert.ok(!/apps\.sarvam\.ai/.test(source));
  assert.ok(!/createSignedUrl|signed[_ ]?url/i.test(source));
  assert.ok(!source.includes('type="password"'));
  assert.ok(source.includes("from 'next/link'"));
  assert.ok(source.includes('<Link '));
});

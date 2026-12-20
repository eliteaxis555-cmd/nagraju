// Zero-dependency pure contract tests for IST helpers, Today ranking and Realtime signals.
// Run with: node --test tests/phase5-today.test.mjs
// Imports only pure .mjs modules (no React, supabase-js or Next imports).

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  IST_TIME_ZONE,
  toDate,
  formatIst,
  formatIstDate,
  formatIstTime,
  toIstDateString,
  isIstDateString,
  istDayRangeUtc,
} from '../src/lib/ist.mjs';
import {
  VISIT_LOOKBACK_DAYS,
  CALL_LOOKBACK_DAYS,
  FAILED_TRANSFER_RING_MINUTES,
  DUE_SOON_HOURS,
  isSlaConfigured,
  priorityRank,
  buildTodayViewModel,
} from '../src/lib/today.mjs';
import { LIVE_TABLES, createLiveSubscription } from '../src/lib/realtime.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const NOW = new Date('2026-12-19T12:00:00.000Z');

const sectionMap = (view) => Object.fromEntries(view.sections.map((section) => [section.key, section]));

// ---------------------------------------------------------------------------
// IST helpers
// ---------------------------------------------------------------------------

test('IST formatters render deterministic Asia/Kolkata values and invalid markers', () => {
  assert.equal(IST_TIME_ZONE, 'Asia/Kolkata');
  assert.equal(formatIst('2026-12-19T00:00:00Z'), '2026-12-19 05:30 IST');
  assert.equal(formatIst('2026-12-18T18:30:00Z'), '2026-12-19 00:00 IST');
  assert.equal(formatIst('2026-12-19T18:29:59Z'), '2026-12-19 23:59 IST');

  for (const invalid of ['not-a-date', '', null, undefined, {}, NaN, new Date('nope')]) {
    assert.equal(formatIst(invalid), '—');
    assert.equal(formatIstDate(invalid), '—');
    assert.equal(formatIstTime(invalid), '—');
    assert.equal(toIstDateString(invalid), null);
  }

  assert.equal(formatIstDate('2026-12-18T18:30:00Z'), '2026-12-19');
  assert.equal(formatIstTime('2026-12-18T18:30:00Z'), '00:00');
  assert.equal(toIstDateString('2026-12-19T18:29:59Z'), '2026-12-19');

  // Date object, ISO string and epoch ms agree.
  const iso = '2026-12-19T12:34:00Z';
  const ms = Date.parse(iso);
  assert.equal(formatIst(new Date(ms)), formatIst(iso));
  assert.equal(formatIst(ms), formatIst(iso));
  assert.equal(toDate(iso).getTime(), ms);
});

test('istDayRangeUtc maps IST calendar days to UTC ranges (exclusive end) and rejects invalid dates', () => {
  assert.deepEqual(istDayRangeUtc('2026-12-19'), {
    fromUtc: '2026-12-18T18:30:00.000Z',
    toUtc: '2026-12-19T18:30:00.000Z',
  });
  assert.deepEqual(istDayRangeUtc('2024-02-29'), {
    fromUtc: '2024-02-28T18:30:00.000Z',
    toUtc: '2024-02-29T18:30:00.000Z',
  });
  assert.equal(isIstDateString('2024-02-29'), true);
  assert.equal(isIstDateString('2026-02-29'), false);
  assert.equal(isIstDateString('2026-12-19'), true);
  assert.equal(isIstDateString('2026-12-19T00:00:00Z'), false);

  for (const invalid of [
    '2026-02-29',
    '2026-13-01',
    '2026-00-10',
    '2026-04-31',
    '2026-1-1',
    'invalid',
    '',
    null,
    undefined,
  ]) {
    assert.equal(istDayRangeUtc(invalid), null);
  }
});

// ---------------------------------------------------------------------------
// Today view model
// ---------------------------------------------------------------------------

test('Today constants and helpers match the ranked Today contract', () => {
  assert.equal(VISIT_LOOKBACK_DAYS, 14);
  assert.equal(CALL_LOOKBACK_DAYS, 7);
  assert.equal(FAILED_TRANSFER_RING_MINUTES, 30);
  assert.equal(DUE_SOON_HOURS, 4);
  assert.equal(priorityRank('urgent'), 4);
  assert.equal(priorityRank('high'), 3);
  assert.equal(priorityRank('normal'), 2);
  assert.equal(priorityRank('low'), 1);
  assert.equal(priorityRank('unknown'), 0);
  assert.equal(isSlaConfigured({ high: 4 }), true);
  assert.equal(isSlaConfigured({ low: 0.5 }), true);
  for (const bad of [
    null,
    undefined,
    [],
    [4],
    {},
    { high: 0 },
    { high: -2 },
    { high: 'soon' },
    { high: null },
    { high: NaN },
    { other: 4 },
    'high',
  ]) {
    assert.equal(isSlaConfigured(bad), false);
  }
});

test('buildTodayViewModel returns ranked empty sections with honest counts and never throws or mutates', () => {
  const view = buildTodayViewModel({}, { now: NOW });
  assert.equal(view.now, '2026-12-19T12:00:00.000Z');
  assert.equal(view.slaConfigured, false);
  assert.equal(view.balance, null);
  assert.equal(view.lowBalanceThreshold, null);
  assert.deepEqual(
    view.sections.map((section) => section.key),
    [
      'estimate_requests',
      'complaints_urgent',
      'planned_visits',
      'due_callbacks',
      'flagged_calls',
      'missed_lost_calls',
      'failed_transfers',
      'unanswered_questions',
    ],
  );
  assert.deepEqual(
    view.sections.map((section) => section.title),
    [
      'Estimate requests waiting',
      'Complaints & urgent tickets',
      'Planned visits',
      'Callbacks due',
      'Flagged calls (negative sentiment)',
      'Missed & lost calls',
      'Possible failed transfers',
      'Unanswered questions',
    ],
  );
  for (const section of view.sections) {
    assert.equal(section.count, 0);
    assert.deepEqual(section.items, []);
  }

  for (const malformed of [
    null,
    undefined,
    'nope',
    42,
    { tickets: 'bad', calls: {}, followups: null, settings: [], walletBalance: 'x' },
  ]) {
    const result = buildTodayViewModel(malformed, { now: NOW });
    assert.deepEqual(
      result.sections.map((section) => section.key),
      view.sections.map((section) => section.key),
    );
  }

  const input = {
    tickets: [
      null,
      'x',
      {
        id: 't1',
        number: 1,
        type: 'estimate_request',
        priority: 'normal',
        status: 'open',
        summary: 's',
        due_at: null,
        created_at: '2026-12-19T10:00:00Z',
      },
    ],
    calls: [
      null,
      { id: 'c1', contact_id: 'ct1', visit_planned: true, started_at: '2026-12-19T10:25:00Z', summary: 'call' },
    ],
    followups: [
      undefined,
      { id: 'f1', kind: 'callback', status: 'scheduled', due_at: null, created_at: '2026-12-19T10:00:00Z' },
    ],
    walletBalance: 50,
    settings: { low_balance_amount: 100, sla_hours: null },
  };
  const before = JSON.stringify(input);
  const result = buildTodayViewModel(input, { now: NOW });
  assert.equal(JSON.stringify(input), before, 'input must not be mutated');
  assert.ok(result.sections.some((section) => section.key === 'low_balance'));
});

test('estimate_request and complaints_urgent rank by priority then oldest first and exclude resolved/closed', () => {
  const tickets = [
    { id: 'est-normal-new', number: 12, type: 'estimate_request', priority: 'normal', status: 'open', summary: 'Estimate new', due_at: null, created_at: '2026-12-19T10:00:00Z' },
    { id: 'est-normal-old', number: 3, type: 'estimate_request', priority: 'normal', status: 'open', summary: 'Estimate old', due_at: null, created_at: '2026-12-19T09:00:00Z' },
    { id: 'est-urgent', number: 7, type: 'estimate_request', priority: 'urgent', status: 'in_progress', summary: 'Estimate urgent', due_at: null, created_at: '2026-12-19T11:00:00Z' },
    { id: 'est-low', number: 8, type: 'estimate_request', priority: 'low', status: 'waiting_customer', summary: 'Estimate low', due_at: null, created_at: '2026-12-19T08:00:00Z' },
    { id: 'est-resolved', number: 9, type: 'estimate_request', priority: 'urgent', status: 'resolved', summary: 'Resolved', due_at: null, created_at: '2026-12-19T07:00:00Z' },
    { id: 'est-closed', number: 10, type: 'estimate_request', priority: 'urgent', status: 'closed', summary: 'Closed', due_at: null, created_at: '2026-12-19T06:00:00Z' },
    { id: 'complaint-normal', number: 21, type: 'complaint', priority: 'normal', status: 'open', summary: 'Complaint normal', due_at: null, created_at: '2026-12-19T10:00:00Z' },
    { id: 'complaint-old', number: 22, type: 'complaint', priority: 'normal', status: 'in_progress', summary: 'Complaint old', due_at: null, created_at: '2026-12-19T08:00:00Z' },
    { id: 'follow-high', number: 23, type: 'product_followup', priority: 'high', status: 'open', summary: 'Follow high', due_at: null, created_at: '2026-12-19T11:00:00Z' },
    { id: 'follow-urgent', number: 24, type: 'product_followup', priority: 'urgent', status: 'waiting_customer', summary: 'Follow urgent', due_at: null, created_at: '2026-12-19T09:00:00Z' },
    { id: 'other-low', number: 25, type: 'other', priority: 'low', status: 'open', summary: 'Other low', due_at: null, created_at: '2026-12-19T09:00:00Z' },
  ];
  const view = buildTodayViewModel({ tickets }, { now: NOW });
  const map = sectionMap(view);

  assert.deepEqual(map.estimate_requests.items.map((item) => item.id), [
    'est-urgent',
    'est-normal-old',
    'est-normal-new',
    'est-low',
  ]);
  assert.deepEqual(map.complaints_urgent.items.map((item) => item.id), [
    'follow-urgent',
    'follow-high',
    'complaint-old',
    'complaint-normal',
  ]);
  assert.equal(map.estimate_requests.count, 4);
  assert.equal(map.complaints_urgent.count, 4);

  assert.deepEqual(map.estimate_requests.items[1], {
    kind: 'ticket',
    id: 'est-normal-old',
    ticket_number: 'T-0003',
    type: 'estimate_request',
    priority: 'normal',
    status: 'open',
    summary: 'Estimate old',
    due_at: null,
    created_at: '2026-12-19T09:00:00Z',
  });
});

test('planned_visits includes visit_planned calls within the 14-day lookback and sorts newest first', () => {
  const calls = [
    { id: 'v-new', contact_id: 'ct1', visit_planned: true, started_at: '2026-12-19T11:00:00Z', visit_branch: 'Vizag Main', visit_time_text: 'Tomorrow 5pm', summary: 'Visit new' },
    { id: 'v-boundary', contact_id: 'ct2', visit_planned: true, started_at: '2026-12-05T12:00:00Z', visit_branch: 'Gajuwaka', visit_time_text: 'Sat', summary: 'Visit boundary' },
    { id: 'v-old', contact_id: 'ct3', visit_planned: true, started_at: '2026-12-05T11:59:59Z', visit_branch: 'Old', visit_time_text: 'Old', summary: 'Old visit' },
    { id: 'v-false', contact_id: 'ct4', visit_planned: false, started_at: '2026-12-19T10:00:00Z', visit_branch: 'No', visit_time_text: 'No', summary: 'Not visit' },
    { id: 'v-bad-date', contact_id: 'ct5', visit_planned: true, started_at: 'not-a-date', visit_branch: 'Bad', visit_time_text: 'Bad', summary: 'Bad date' },
  ];
  const view = buildTodayViewModel({ calls }, { now: NOW });
  const section = sectionMap(view).planned_visits;
  assert.deepEqual(section.items.map((item) => item.id), ['v-new', 'v-boundary']);
  assert.deepEqual(section.items[0], {
    kind: 'call',
    id: 'v-new',
    contact_id: 'ct1',
    started_at: '2026-12-19T11:00:00Z',
    visit_branch: 'Vizag Main',
    visit_time_text: 'Tomorrow 5pm',
    summary: 'Visit new',
  });
});

test('due_callbacks includes scheduled callbacks due now or with no time, sorts due ascending with nulls last', () => {
  const followups = [
    { id: 'cb-null', contact_id: 'ct1', ticket_id: null, kind: 'callback', status: 'scheduled', mode: 'manual', requested_text: 'Call evening', due_at: null, created_at: '2026-12-19T10:00:00Z' },
    { id: 'cb-due-a', contact_id: 'ct2', ticket_id: null, kind: 'callback', status: 'scheduled', mode: 'manual', requested_text: 'Due A', due_at: '2026-12-19T11:00:00Z', created_at: '2026-12-19T09:00:00Z' },
    { id: 'cb-due-b', contact_id: 'ct3', ticket_id: null, kind: 'callback', status: 'scheduled', mode: 'auto', requested_text: 'Due B', due_at: '2026-12-19T11:00:00Z', created_at: '2026-12-19T08:00:00Z' },
    { id: 'cb-future', contact_id: 'ct4', ticket_id: null, kind: 'callback', status: 'scheduled', mode: 'manual', requested_text: 'Future', due_at: '2026-12-19T13:00:00Z', created_at: '2026-12-19T07:00:00Z' },
    { id: 'cb-done', contact_id: 'ct5', ticket_id: null, kind: 'callback', status: 'done', mode: 'manual', requested_text: 'Done', due_at: '2026-12-19T09:00:00Z', created_at: '2026-12-19T07:00:00Z' },
    { id: 'cb-missed', contact_id: 'ct6', ticket_id: null, kind: 'missed_call', status: 'scheduled', mode: 'manual', requested_text: 'Missed', due_at: '2026-12-19T09:00:00Z', created_at: '2026-12-19T07:00:00Z' },
    { id: 'cb-invalid', contact_id: 'ct7', ticket_id: null, kind: 'callback', status: 'scheduled', mode: 'manual', requested_text: 'Invalid', due_at: 'not-a-date', created_at: '2026-12-19T07:00:00Z' },
    { id: 'cb-exact-now', contact_id: 'ct8', ticket_id: 'tkt1', kind: 'callback', status: 'scheduled', mode: 'manual', requested_text: 'Now', due_at: '2026-12-19T12:00:00Z', created_at: '2026-12-19T06:00:00Z' },
  ];
  const view = buildTodayViewModel({ followups }, { now: NOW });
  const section = sectionMap(view).due_callbacks;
  assert.deepEqual(section.items.map((item) => item.id), [
    'cb-due-b',
    'cb-due-a',
    'cb-exact-now',
    'cb-null',
  ]);
  assert.equal(section.count, 4);
  assert.deepEqual(section.items[3], {
    kind: 'followup',
    id: 'cb-null',
    contact_id: 'ct1',
    ticket_id: null,
    requested_text: 'Call evening',
    due_at: null,
    mode: 'manual',
    created_at: '2026-12-19T10:00:00Z',
  });
});

test('flagged_calls matches negative sentiment or negative_sentiment review flag within 7 days', () => {
  const calls = [
    { id: 'flag-sentiment', contact_id: 'ct1', started_at: '2026-12-19T10:00:00Z', sentiment: 'negative', review_flags: [], summary: 'Negative sentiment' },
    { id: 'flag-review', contact_id: 'ct2', started_at: '2026-12-13T10:00:00Z', sentiment: 'positive', review_flags: ['negative_sentiment', 'other'], summary: 'Review flag' },
    { id: 'flag-boundary', contact_id: 'ct3', started_at: '2026-12-12T12:00:00Z', sentiment: 'neutral', review_flags: ['negative_sentiment'], summary: 'Boundary' },
    { id: 'flag-old', contact_id: 'ct4', started_at: '2026-12-12T11:59:59Z', sentiment: 'negative', review_flags: ['negative_sentiment'], summary: 'Old' },
    { id: 'clean', contact_id: 'ct5', started_at: '2026-12-19T09:00:00Z', sentiment: 'positive', review_flags: ['other'], summary: 'Clean' },
  ];
  const view = buildTodayViewModel({ calls }, { now: NOW });
  const section = sectionMap(view).flagged_calls;
  assert.deepEqual(section.items.map((item) => item.id), [
    'flag-sentiment',
    'flag-review',
    'flag-boundary',
  ]);
  assert.deepEqual(section.items[0].review_flags, []);
  assert.deepEqual(section.items[1].review_flags, ['negative_sentiment', 'other']);
});

test('missed_lost_calls merges abandoned calls (last 7 days) with missed_call follow-ups and sorts by event time', () => {
  const calls = [
    { id: 'aba-new', contact_id: 'ct1', started_at: '2026-12-19T09:00:00Z', outcome: 'abandoned', summary: 'Abandoned new' },
    { id: 'aba-old', contact_id: 'ct2', started_at: '2026-12-01T00:00:00Z', outcome: 'abandoned', summary: 'Abandoned old' },
    { id: 'answered', contact_id: 'ct3', started_at: '2026-12-19T08:00:00Z', outcome: 'answered', summary: 'Answered' },
  ];
  const followups = [
    { id: 'missed-1', contact_id: 'ct4', ticket_id: null, kind: 'missed_call', status: 'scheduled', mode: 'auto', requested_text: 'Call back missed', due_at: null, created_at: '2026-12-19T11:00:00Z' },
    { id: 'missed-2', contact_id: 'ct5', ticket_id: 'tk1', kind: 'missed_call', status: 'needs_review', mode: 'manual', requested_text: 'Review missed', due_at: '2026-12-19T14:00:00Z', created_at: '2026-12-18T11:00:00Z' },
    { id: 'missed-done', contact_id: 'ct6', kind: 'missed_call', status: 'done', created_at: '2026-12-19T10:00:00Z' },
    { id: 'callback', contact_id: 'ct7', kind: 'callback', status: 'scheduled', created_at: '2026-12-19T10:00:00Z' },
  ];
  const view = buildTodayViewModel({ calls, followups }, { now: NOW });
  const section = sectionMap(view).missed_lost_calls;
  assert.deepEqual(section.items.map((item) => item.id), ['missed-1', 'aba-new', 'missed-2']);
  assert.equal(section.items[0].kind, 'followup');
  assert.equal(section.items[0].source, 'missed_call');
  assert.equal(section.items[1].kind, 'call');
  assert.equal(section.items[1].source, 'abandoned_call');
  assert.equal(section.items[1].outcome, 'abandoned');
  assert.equal(section.items[2].kind, 'followup');
  assert.equal(section.items[2].source, 'missed_call');
});

test('failed_transfers covers marked-not-answered and re-ring within 30 minutes, excludes answered/outbound/old', () => {
  const mk = (id, overrides) => ({
    id,
    contact_id: null,
    direction: 'inbound',
    started_at: '2026-12-18T00:00:00Z',
    transferred: false,
    transfer_answered: null,
    outcome: 'answered',
    ...overrides,
  });
  const calls = [
    mk('t-true', { contact_id: 'ct1', started_at: '2026-12-19T08:00:00Z', transferred: true, transfer_answered: true }),
    mk('t-false', { contact_id: 'ct2', started_at: '2026-12-18T08:00:00Z', transferred: true, transfer_answered: false }),
    mk('t-ring', { contact_id: 'ct3', started_at: '2026-12-17T10:00:00Z', transferred: true, transfer_answered: null }),
    mk('t-ring-later', { contact_id: 'ct3', started_at: '2026-12-17T10:30:00Z', transferred: false }),
    mk('t-late', { contact_id: 'ct4', started_at: '2026-12-16T10:00:00Z', transferred: true, transfer_answered: null }),
    mk('t-late-later', { contact_id: 'ct4', started_at: '2026-12-16T10:31:00Z', transferred: false }),
    mk('t-noring', { contact_id: 'ct5', started_at: '2026-12-15T10:00:00Z', transferred: true, transfer_answered: null }),
    mk('t-other-contact', { contact_id: 'ct6', started_at: '2026-12-14T10:00:00Z', transferred: true, transfer_answered: null }),
    mk('t-other-contact-later', { contact_id: 'ct6b', started_at: '2026-12-14T10:10:00Z', transferred: false }),
    mk('t-outbound', { contact_id: 'ct7', started_at: '2026-12-13T10:00:00Z', transferred: true, transfer_answered: null }),
    mk('t-outbound-later', { contact_id: 'ct7', direction: 'outbound', started_at: '2026-12-13T10:10:00Z', transferred: false }),
    mk('t-earlier', { contact_id: 'ct8', started_at: '2026-12-13T10:00:00Z', transferred: true, transfer_answered: null }),
    mk('t-earlier-before', { contact_id: 'ct8', started_at: '2026-12-13T09:50:00Z', transferred: false }),
    mk('t-not-transferred', { contact_id: 'ct9', started_at: '2026-12-19T09:00:00Z', transferred: false, transfer_answered: false }),
    mk('t-old', { contact_id: 'ct10', started_at: '2026-12-12T11:59:59Z', transferred: true, transfer_answered: false }),
    mk('t-ring-undefined-dir', { contact_id: 'ct11', started_at: '2026-12-15T10:00:00Z', transferred: true, transfer_answered: null }),
    mk('t-ring-undefined-dir-later', { contact_id: 'ct11', started_at: '2026-12-15T10:00:01Z', transferred: false }),
  ];
  delete calls[calls.findIndex((c) => c.id === 't-ring-undefined-dir')].direction;
  delete calls[calls.findIndex((c) => c.id === 't-ring-undefined-dir-later')].direction;
  delete calls[calls.findIndex((c) => c.id === 't-ring-later')].direction;

  const view = buildTodayViewModel({ calls }, { now: NOW });
  const section = sectionMap(view).failed_transfers;
  assert.deepEqual(section.items.map((item) => item.id), [
    't-false',
    't-ring',
    't-ring-undefined-dir',
  ]);
  assert.deepEqual(section.items[0], {
    kind: 'call',
    id: 't-false',
    contact_id: 'ct2',
    started_at: '2026-12-18T08:00:00Z',
    transfer_answered: false,
    reason: 'marked_not_answered',
  });
  assert.deepEqual(section.items[1], {
    kind: 'call',
    id: 't-ring',
    contact_id: 'ct3',
    started_at: '2026-12-17T10:00:00Z',
    transfer_answered: null,
    reason: 'rerang_within_30m',
  });
  assert.equal(section.items[2].reason, 'rerang_within_30m');
});

test('unanswered_questions includes trimmed non-empty questions within 7 days, newest first', () => {
  const calls = [
    { id: 'u-new', contact_id: 'ct1', started_at: '2026-12-19T10:00:00Z', unanswered_question: '  Does it include wire?  ', summary: 'Q new' },
    { id: 'u-boundary', contact_id: 'ct2', started_at: '2026-12-12T12:00:00Z', unanswered_question: 'Boundary question', summary: 'Q boundary' },
    { id: 'u-blank', contact_id: 'ct3', started_at: '2026-12-19T09:00:00Z', unanswered_question: '   ', summary: 'Blank' },
    { id: 'u-null', contact_id: 'ct4', started_at: '2026-12-19T09:00:00Z', unanswered_question: null, summary: 'Null' },
    { id: 'u-old', contact_id: 'ct5', started_at: '2026-12-12T11:59:59Z', unanswered_question: 'Old question', summary: 'Old' },
  ];
  const view = buildTodayViewModel({ calls }, { now: NOW });
  const section = sectionMap(view).unanswered_questions;
  assert.deepEqual(section.items.map((item) => item.id), ['u-new', 'u-boundary']);
  assert.equal(section.items[0].unanswered_question, 'Does it include wire?');
});

test('low_balance appears only when threshold is configured and balance <= threshold', () => {
  const noConfig = buildTodayViewModel({ walletBalance: 100 }, { now: NOW });
  assert.equal(noConfig.sections.some((section) => section.key === 'low_balance'), false);
  assert.equal(noConfig.balance, 100);
  assert.equal(noConfig.lowBalanceThreshold, null);

  const below = buildTodayViewModel(
    { walletBalance: 120.5, settings: { low_balance_amount: 500 } },
    { now: NOW },
  );
  const lowSection = below.sections.find((section) => section.key === 'low_balance');
  assert.ok(lowSection);
  assert.equal(lowSection.title, 'Low balance');
  assert.equal(lowSection.count, 1);
  assert.deepEqual(lowSection.items, [{ kind: 'balance', balance: 120.5, threshold: 500 }]);
  assert.equal(below.balance, 120.5);
  assert.equal(below.lowBalanceThreshold, 500);
  assert.equal(below.sections[below.sections.length - 1].key, 'low_balance');

  const equal = buildTodayViewModel(
    { walletBalance: 500, settings: { low_balance_amount: 500 } },
    { now: NOW },
  );
  assert.ok(equal.sections.some((section) => section.key === 'low_balance'));

  const above = buildTodayViewModel(
    { walletBalance: 600, settings: { low_balance_amount: 500 } },
    { now: NOW },
  );
  assert.equal(above.sections.some((section) => section.key === 'low_balance'), false);
  assert.equal(above.balance, 600);
  assert.equal(above.lowBalanceThreshold, 500);

  for (const badThreshold of ['soon', null, NaN, Infinity]) {
    const view = buildTodayViewModel(
      { walletBalance: 100, settings: { low_balance_amount: badThreshold } },
      { now: NOW },
    );
    assert.equal(view.sections.some((section) => section.key === 'low_balance'), false);
    assert.equal(view.lowBalanceThreshold, null);
  }
  for (const badBalance of [NaN, Infinity, 'nope', null, undefined]) {
    const view = buildTodayViewModel(
      { walletBalance: badBalance, settings: { low_balance_amount: 500 } },
      { now: NOW },
    );
    assert.equal(view.sections.some((section) => section.key === 'low_balance'), false);
  }

  const both = buildTodayViewModel(
    {
      walletBalance: 10,
      settings: { low_balance_amount: 100, sla_hours: { high: 4 } },
    },
    { now: NOW },
  );
  assert.deepEqual(both.sections.map((section) => section.key).slice(-2), [
    'low_balance',
    'due_tickets',
  ]);
});

test('due_tickets appears only when sla_hours has a positive priority; includes active tickets due within 4h', () => {
  const activeTicket = {
    id: 't',
    number: 1,
    type: 'other',
    priority: 'high',
    status: 'open',
    summary: 's',
    due_at: '2026-12-19T12:30:00Z',
    created_at: '2026-12-19T08:00:00Z',
  };
  for (const sla of [null, undefined, {}, [], { high: 0 }, { high: -1 }, { high: 'soon' }, { other: 4 }]) {
    const view = buildTodayViewModel(
      { tickets: [activeTicket], settings: { sla_hours: sla } },
      { now: NOW },
    );
    assert.equal(view.slaConfigured, false);
    assert.equal(view.sections.some((section) => section.key === 'due_tickets'), false);
  }

  const tickets = [
    { id: 'due-overdue', number: 5, type: 'other', priority: 'normal', status: 'in_progress', summary: 'Overdue ticket', due_at: '2026-12-19T11:00:00Z', created_at: '2026-12-19T07:00:00Z' },
    { id: 'due-exact-4h', number: 6, type: 'estimate_request', priority: 'high', status: 'open', summary: 'Due in 4h', due_at: '2026-12-19T16:00:00Z', created_at: '2026-12-19T08:00:00Z' },
    { id: 'due-far', number: 7, type: 'other', priority: 'high', status: 'open', summary: 'Due later', due_at: '2026-12-19T16:00:01Z', created_at: '2026-12-19T08:00:00Z' },
    { id: 'due-null', number: 8, type: 'other', priority: 'high', status: 'open', summary: 'No due', due_at: null, created_at: '2026-12-19T08:00:00Z' },
    { id: 'due-resolved', number: 9, type: 'other', priority: 'high', status: 'resolved', summary: 'Resolved', due_at: '2026-12-19T09:00:00Z', created_at: '2026-12-19T07:00:00Z' },
    { id: 'due-closed', number: 10, type: 'other', priority: 'high', status: 'closed', summary: 'Closed', due_at: '2026-12-19T09:00:00Z', created_at: '2026-12-19T07:00:00Z' },
    { id: 'due-bad', number: 11, type: 'other', priority: 'high', status: 'open', summary: 'Bad due', due_at: 'not-a-date', created_at: '2026-12-19T08:00:00Z' },
  ];
  const view = buildTodayViewModel({ tickets, settings: { sla_hours: { high: 4 } } }, { now: NOW });
  assert.equal(view.slaConfigured, true);
  const keys = view.sections.map((section) => section.key);
  assert.equal(keys[keys.length - 1], 'due_tickets');
  const section = sectionMap(view).due_tickets;
  assert.equal(section.title, 'Near / past-due tickets');
  assert.deepEqual(section.items.map((item) => item.id), ['due-overdue', 'due-exact-4h']);
  assert.equal(section.items[0].overdue, true);
  assert.equal(section.items[0].ticket_number, 'T-0005');
  assert.equal(section.items[1].overdue, false);

  const empty = buildTodayViewModel({ tickets: [], settings: { sla_hours: { high: 4 } } }, { now: NOW });
  const emptySection = empty.sections.find((section) => section.key === 'due_tickets');
  assert.ok(emptySection);
  assert.equal(emptySection.count, 0);
});

// ---------------------------------------------------------------------------
// Realtime subscription
// ---------------------------------------------------------------------------

function makeFakeRealtimeClient() {
  const channelNames = [];
  const bindings = [];
  const subscribeCalls = [];
  const removed = [];
  const channel = {
    on(type, filter, callback) {
      bindings.push({ type, filter, callback });
      return channel;
    },
    subscribe(cb) {
      subscribeCalls.push(cb ?? true);
      return channel;
    },
  };
  const client = {
    channel(name) {
      channelNames.push(name);
      return channel;
    },
    removeChannel(ch) {
      removed.push(ch);
      return Promise.resolve('ok');
    },
  };
  return { client, channelNames, bindings, subscribeCalls, removed, channel };
}

function makeFakeTimers() {
  const timers = new Map();
  let nextId = 1;
  const calls = [];
  return {
    calls,
    timers,
    setTimer(fn, ms) {
      const id = nextId++;
      timers.set(id, { fn, ms });
      calls.push({ id, ms });
      return id;
    },
    clearTimer(id) {
      timers.delete(id);
    },
    runAll() {
      for (const [id, timer] of [...timers.entries()]) {
        timers.delete(id);
        timer.fn();
      }
    },
  };
}

test('createLiveSubscription opens one dashboard-live channel with four postgres_changes bindings', () => {
  const fake = makeFakeRealtimeClient();
  const sub = createLiveSubscription(fake.client, { onChange: () => {} });

  assert.equal(sub.channelName, 'dashboard-live');
  assert.deepEqual(sub.tables, LIVE_TABLES);
  assert.deepEqual(LIVE_TABLES, ['calls', 'tickets', 'followups', 'wallet_entries']);
  assert.deepEqual(fake.channelNames, ['dashboard-live']);
  assert.equal(fake.bindings.length, 4);
  assert.deepEqual(
    fake.bindings.map((binding) => binding.filter),
    [
      { event: '*', schema: 'public', table: 'calls' },
      { event: '*', schema: 'public', table: 'tickets' },
      { event: '*', schema: 'public', table: 'followups' },
      { event: '*', schema: 'public', table: 'wallet_entries' },
    ],
  );
  for (const binding of fake.bindings) assert.equal(binding.type, 'postgres_changes');
  assert.equal(fake.subscribeCalls.length, 1);

  sub.stop();
  assert.deepEqual(fake.removed, [fake.channel]);
  sub.stop();
  assert.equal(fake.removed.length, 1);
});

test('Realtime callbacks forward only {table, eventType, id} and strip row payload fields', () => {
  const fake = makeFakeRealtimeClient();
  const timers = makeFakeTimers();
  const batches = [];
  const sub = createLiveSubscription(fake.client, {
    onChange: (batch) => batches.push(batch),
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
  });

  const ticketsBinding = fake.bindings.find((binding) => binding.filter.table === 'tickets');
  assert.ok(ticketsBinding);
  ticketsBinding.callback({
    eventType: 'INSERT',
    new: {
      id: 'row-1',
      phone_e164: '+919876543210',
      transcript: [{ en_text: 'private transcript' }],
      summary: 'PII summary',
    },
    old: {},
  });
  assert.equal(batches.length, 0, 'no callback before debounce timer fires');
  timers.runAll();
  assert.equal(batches.length, 1);
  assert.deepEqual(batches[0], [{ table: 'tickets', eventType: 'INSERT', id: 'row-1' }]);
  assert.deepEqual(Object.keys(batches[0][0]).sort(), ['eventType', 'id', 'table']);
  const serialised = JSON.stringify(batches);
  for (const leak of ['phone', 'transcript', 'private', 'PII', '+919876543210', 'summary']) {
    assert.equal(serialised.includes(leak), false, `signal must not contain ${leak}`);
  }

  // DELETE payloads read id from old; missing id/eventType degrade safely.
  const callsBinding = fake.bindings.find((binding) => binding.filter.table === 'calls');
  callsBinding.callback({
    eventType: 'DELETE',
    new: {},
    old: { id: 'row-2', phone_e164: '+919876543210' },
  });
  callsBinding.callback({ new: {} });
  timers.runAll();
  assert.deepEqual(batches[1], [
    { table: 'calls', eventType: 'DELETE', id: 'row-2' },
    { table: 'calls', eventType: 'UNKNOWN', id: null },
  ]);
  sub.stop();
});

test('createLiveSubscription debounces bursts into one batch and ignores events after stop', () => {
  const fake = makeFakeRealtimeClient();
  const timers = makeFakeTimers();
  const batches = [];
  const sub = createLiveSubscription(fake.client, {
    onChange: (batch) => batches.push(batch),
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
  });
  const ticketsBinding = fake.bindings.find((binding) => binding.filter.table === 'tickets');
  const followupsBinding = fake.bindings.find((binding) => binding.filter.table === 'followups');

  ticketsBinding.callback({ eventType: 'UPDATE', new: { id: 't1' } });
  ticketsBinding.callback({ eventType: 'UPDATE', new: { id: 't2' } });
  followupsBinding.callback({ eventType: 'INSERT', new: { id: 'f1' } });
  assert.equal(timers.calls.length, 1, 'burst schedules exactly one timer');
  assert.equal(timers.calls[0].ms, 250, 'default debounce is 250ms');
  assert.equal(batches.length, 0);

  timers.runAll();
  assert.equal(batches.length, 1);
  assert.deepEqual(batches[0].map((signal) => signal.id), ['t1', 't2', 'f1']);

  ticketsBinding.callback({ eventType: 'UPDATE', new: { id: 't3' } });
  assert.equal(timers.calls.length, 2);

  sub.stop();
  assert.equal(timers.timers.size, 0, 'pending debounce timer cleared on stop');
  assert.equal(fake.removed.length, 1);
  ticketsBinding.callback({ eventType: 'UPDATE', new: { id: 't4' } });
  timers.runAll();
  assert.equal(batches.length, 1);
  assert.equal(timers.calls.length, 2, 'no new timer after stop');
});

test('createLiveSubscription swallows onChange errors and supports custom subset/channel/debounce', () => {
  const fake = makeFakeRealtimeClient();
  const timers = makeFakeTimers();
  const sub = createLiveSubscription(fake.client, {
    tables: ['wallet_entries', 'unknown', 'tickets', 'tickets'],
    channelName: 'custom-channel',
    debounceMs: 100,
    onChange: () => {
      throw new Error('boom');
    },
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
  });
  assert.equal(sub.channelName, 'custom-channel');
  assert.deepEqual(sub.tables, ['tickets', 'wallet_entries']);
  assert.deepEqual(fake.channelNames, ['custom-channel']);
  assert.deepEqual(fake.bindings.map((binding) => binding.filter.table), ['tickets', 'wallet_entries']);
  fake.bindings[0].callback({ eventType: 'INSERT', new: { id: 'w1' } });
  assert.equal(timers.calls[0].ms, 100);
  assert.doesNotThrow(() => timers.runAll());
  sub.stop();
});

// ---------------------------------------------------------------------------
// Static checks for pure modules and hook cleanup
// ---------------------------------------------------------------------------

test('pure libs stay dependency-free and use-live-refresh cleans up on unmount', () => {
  const istSource = read('src/lib/ist.mjs');
  const todaySource = read('src/lib/today.mjs');
  const realtimeSource = read('src/lib/realtime.mjs');
  const hookSource = read('src/lib/use-live-refresh.mjs');

  for (const [name, source] of [
    ['ist.mjs', istSource],
    ['today.mjs', todaySource],
    ['realtime.mjs', realtimeSource],
  ]) {
    assert.ok(!/@supabase\/supabase-js/.test(source), `${name} must not import supabase-js`);
    assert.ok(!/from\s+['"]react['"]/.test(source), `${name} must not import react`);
    assert.ok(!/from\s+['"]next(\/|['"])/.test(source), `${name} must not import next`);
    assert.ok(!/from\s+['"]node:/.test(source), `${name} must not import Node builtins`);
    assert.ok(!/process\.env/.test(source), `${name} must not read env`);
  }

  assert.ok(istSource.includes('Asia/Kolkata'));
  assert.ok(istSource.includes('timeZone: IST_TIME_ZONE'));
  assert.ok(!istSource.includes('toLocaleString'));
  assert.ok(!istSource.includes('getHours('));
  assert.ok(todaySource.includes('buildTodayViewModel'));
  assert.ok(realtimeSource.includes('createLiveSubscription'));

  assert.ok(hookSource.includes("'use client'"));
  assert.ok(hookSource.includes('useEffect'));
  assert.ok(hookSource.includes('useRef'));
  assert.ok(hookSource.includes('createLiveSubscription'));
  assert.match(hookSource, /return \(\) => \{[\s\S]*\.stop\(\)/);
  assert.ok(!hookSource.includes('console'));
  assert.ok(!hookSource.includes('.channel('));
  assert.ok(!hookSource.includes('@supabase/supabase-js'));
});

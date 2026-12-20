// Zero-dependency pure contract tests for the Contacts screen helpers and
// static source contract tests for src/app/contacts/page.jsx.
// Run with: node --test tests/phase5-contacts-ui.test.mjs
// Imports only pure .mjs modules (no React, supabase-js or Next imports).

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  ticketNumberLabel,
  buildContactTimeline,
  formatScoreWhy,
  parseListInput,
  normaliseContactEditForm,
  validateBlockForm,
  validateScoreLockForm,
  validateNoteForm,
  validateEraseForm,
  latestScoreLockReason,
} from '../src/lib/contacts.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

// ---------------------------------------------------------------------------
// Task 1 - pure contacts helpers
// ---------------------------------------------------------------------------

test('ticketNumberLabel pads finite numbers and numeric strings, and rejects invalid input', () => {
  assert.equal(ticketNumberLabel(1), 'T-0001');
  assert.equal(ticketNumberLabel(12345), 'T-12345');
  assert.equal(ticketNumberLabel(0), 'T-0000');
  assert.equal(ticketNumberLabel(42.9), 'T-0042');
  assert.equal(ticketNumberLabel('7'), 'T-0007');
  assert.equal(ticketNumberLabel(' 12345 '), 'T-12345');

  for (const invalid of [null, undefined, '', '   ', 'abc', NaN, Infinity, -Infinity, {}, []]) {
    assert.equal(ticketNumberLabel(invalid), 'T-—');
  }
});

test('buildContactTimeline merges all four kinds newest-first with exact shapes and links', () => {
  const input = {
    calls: [
      {
        id: 'c1',
        started_at: '2026-12-19T10:00:00Z',
        outcome: 'info_given',
        intent: 'price_enquiry',
        summary: '  Price asked  ',
        duration_sec: 45,
        charge: 9.5,
      },
      {
        id: 'c2',
        started_at: '2026-12-19T08:00:00Z',
        outcome: '',
        intent: 'purchase_visit',
        summary: '',
        duration_sec: '45',
        charge: '9.5',
      },
      {
        id: 'c3',
        started_at: '2026-12-19T07:00:00Z',
        summary: 'Bare call',
      },
      { id: 'bad-date', started_at: 'not-a-date', outcome: 'info_given' },
      null,
      'skip-me',
    ],
    tickets: [
      {
        id: 't1',
        number: 12,
        type: 'estimate_request',
        status: 'open',
        priority: 'high',
        created_at: '2026-12-19T11:00:00Z',
      },
      {
        id: 't2',
        number: '3',
        status: 'closed',
        priority: 'low',
        created_at: '2026-12-19T06:00:00Z',
      },
      { id: 't3', number: 4, type: 'other', created_at: 'invalid' },
    ],
    notes: [
      { id: 'n1', body: 'Note body', created_at: '2026-12-19T12:00:00Z' },
      { id: 'n2', body: 42, created_at: '2026-12-19T05:00:00Z' },
      { id: 'n3', body: 'No date' },
    ],
    followups: [
      {
        id: 'f1',
        kind: 'callback',
        status: 'scheduled',
        requested_text: '  Call evening  ',
        mode: 'manual',
        due_at: '2026-12-19T13:00:00Z',
        created_at: '2026-12-19T09:00:00Z',
      },
      {
        id: 'f2',
        kind: 'missed_call',
        status: 'needs_review',
        requested_text: '',
        mode: 'auto',
        due_at: null,
        created_at: '2026-12-19T04:30:00Z',
      },
      { id: 'f3', status: 'done', due_at: 'bad', created_at: 'bad' },
    ],
  };
  const before = JSON.stringify(input);
  const timeline = buildContactTimeline(input);
  assert.equal(JSON.stringify(input), before, 'input must not be mutated');

  assert.deepEqual(
    timeline.map((item) => `${item.kind}:${item.id}`),
    [
      'followup:f1',
      'note:n1',
      'ticket:t1',
      'call:c1',
      'call:c2',
      'call:c3',
      'ticket:t2',
      'note:n2',
      'followup:f2',
    ],
  );

  assert.deepEqual(timeline[0], {
    kind: 'followup',
    id: 'f1',
    at: '2026-12-19T13:00:00.000Z',
    title: 'callback follow-up',
    meta: 'scheduled · Call evening · manual',
    href: null,
  });
  assert.deepEqual(timeline[1], {
    kind: 'note',
    id: 'n1',
    at: '2026-12-19T12:00:00.000Z',
    title: 'Note',
    meta: 'Note body',
    href: null,
  });
  assert.deepEqual(timeline[2], {
    kind: 'ticket',
    id: 't1',
    at: '2026-12-19T11:00:00.000Z',
    title: 'T-0012 — estimate_request',
    meta: 'open · high',
    href: '/tickets',
  });
  assert.deepEqual(timeline[3], {
    kind: 'call',
    id: 'c1',
    at: '2026-12-19T10:00:00.000Z',
    title: 'Call — info_given',
    meta: 'Price asked · 45 s · Charge ₹9.5',
    href: '/call?id=c1',
  });
  assert.deepEqual(timeline[4], {
    kind: 'call',
    id: 'c2',
    at: '2026-12-19T08:00:00.000Z',
    title: 'Call — purchase_visit',
    meta: '',
    href: '/call?id=c2',
  });
  assert.deepEqual(timeline[5], {
    kind: 'call',
    id: 'c3',
    at: '2026-12-19T07:00:00.000Z',
    title: 'Call — call',
    meta: 'Bare call',
    href: '/call?id=c3',
  });
  assert.deepEqual(timeline[6], {
    kind: 'ticket',
    id: 't2',
    at: '2026-12-19T06:00:00.000Z',
    title: 'T-0003 — ticket',
    meta: 'closed · low',
    href: '/tickets',
  });
  assert.deepEqual(timeline[7], {
    kind: 'note',
    id: 'n2',
    at: '2026-12-19T05:00:00.000Z',
    title: 'Note',
    meta: '',
    href: null,
  });
  assert.deepEqual(timeline[8], {
    kind: 'followup',
    id: 'f2',
    at: '2026-12-19T04:30:00.000Z',
    title: 'missed_call follow-up',
    meta: 'needs_review · auto',
    href: null,
  });

  const encoded = buildContactTimeline({
    calls: [{ id: 'a b', started_at: '2026-12-19T10:00:00Z' }],
  });
  assert.equal(encoded[0].href, '/call?id=a%20b');
});

test('buildContactTimeline breaks timestamp ties deterministically and handles non-arrays safely', () => {
  const tie = buildContactTimeline({
    calls: [
      { id: 'c-b', started_at: '2026-12-19T10:00:00Z', outcome: 'answered' },
      { id: 'c-a', started_at: '2026-12-19T10:00:00Z', outcome: 'answered' },
    ],
    tickets: [
      {
        id: 't1',
        number: 1,
        type: 'other',
        status: 'open',
        priority: 'normal',
        created_at: '2026-12-19T10:00:00Z',
      },
    ],
    notes: [{ id: 'n1', body: 'note', created_at: '2026-12-19T10:00:00Z' }],
    followups: [
      {
        id: 'f1',
        kind: 'callback',
        status: 'scheduled',
        mode: 'manual',
        requested_text: 'x',
        due_at: '2026-12-19T10:00:00Z',
        created_at: '2026-12-19T09:00:00Z',
      },
    ],
  });
  assert.deepEqual(
    tie.map((item) => `${item.kind}:${item.id}`),
    ['call:c-a', 'call:c-b', 'ticket:t1', 'note:n1', 'followup:f1'],
  );

  assert.deepEqual(buildContactTimeline(), []);
  assert.deepEqual(buildContactTimeline(null), []);
  assert.deepEqual(
    buildContactTimeline({
      calls: 'bad',
      tickets: null,
      notes: {},
      followups: undefined,
    }),
    [],
  );
  assert.deepEqual(
    buildContactTimeline({
      calls: [{ id: 'x', started_at: 'bad' }],
      notes: [{ id: 'n', body: 'x' }],
    }),
    [],
  );
});

test('formatScoreWhy maps the ten signal labels, points, totals, forced-close reason and history entries', () => {
  const labelPairs = [
    ['house_construction', 'House construction intent'],
    ['purchase_visit', 'Purchase/visit intent'],
    ['price_or_product_with_series', 'Price/product enquiry (series named)'],
    ['price_or_product_without_series', 'Price/product enquiry (no series)'],
    ['branch_info', 'Branch info only'],
    ['estimate_required', 'Estimate wanted'],
    ['visit_time_given', 'Visit time given'],
    ['quantity_given', 'Quantity given (larger purchase)'],
    ['talk_time_ge_60s', 'Talk time 60 s or more'],
    ['repeat_caller_7d', 'Repeat caller in last 7 days'],
  ];
  for (const [name, label] of labelPairs) {
    const result = formatScoreWhy({
      score: 1,
      score_breakdown: { signals: [{ name, points: 10 }] },
    });
    assert.deepEqual(result.signals, [{ name, label, points: 10 }]);
  }

  const contact = {
    score: 75,
    band: 'hot',
    score_breakdown: {
      weights: { house_construction: 45 },
      signals: [
        { name: 'house_construction', points: 45 },
        { name: 'estimate_required', points: 20 },
        { name: 'quantity_given', points: 10 },
        { name: 'custom_unknown_signal', points: 5 },
        { name: '  ', points: 9 },
        { points: 4 },
        null,
        'bad',
      ],
      total: 80,
      score: 75,
      band: 'hot',
      forced_closed_reason: null,
    },
    score_history: [
      {
        at: '2026-12-19T09:00:00Z',
        interaction_id: 'i1',
        score: 40,
        band: 'warm',
        signals: [],
      },
      {
        at: '2026-12-19T11:00:00Z',
        interaction_id: 'i2',
        stale: true,
        score: 20,
        band: 'cold',
        signals: [],
      },
      {
        at: '2026-12-19T10:00:00Z',
        interaction_id: 'i3',
        locked: true,
        skipped: true,
        would_be_score: 62,
        would_be_band: 'warm',
      },
      { at: 'not-a-date', score: 1, band: 'cold' },
      null,
    ],
  };
  const before = JSON.stringify(contact);
  const result = formatScoreWhy(contact);
  assert.equal(JSON.stringify(contact), before, 'input must not be mutated');

  assert.equal(result.hasScore, true);
  assert.deepEqual(result.signals, [
    { name: 'house_construction', label: 'House construction intent', points: 45 },
    { name: 'estimate_required', label: 'Estimate wanted', points: 20 },
    { name: 'quantity_given', label: 'Quantity given (larger purchase)', points: 10 },
    { name: 'custom_unknown_signal', label: 'custom unknown signal', points: 5 },
  ]);
  assert.equal(result.total, 80);
  assert.equal(result.score, 75);
  assert.equal(result.band, 'hot');
  assert.equal(result.forcedClosedReason, null);
  assert.deepEqual(result.history, [
    {
      at: '2026-12-19T11:00:00.000Z',
      kind: 'stale',
      label: 'Stale event (not applied)',
      score: 20,
      band: 'cold',
      note: 'Out of order event',
    },
    {
      at: '2026-12-19T10:00:00.000Z',
      kind: 'skipped_locked',
      label: 'Locked score — skipped',
      score: 62,
      band: 'warm',
      note: 'Score locked; would have been 62 (warm)',
    },
    {
      at: '2026-12-19T09:00:00.000Z',
      kind: 'recalculated',
      label: 'Recalculated',
      score: 40,
      band: 'warm',
      note: '',
    },
  ]);

  const lockedOnly = formatScoreWhy({
    score_breakdown: { signals: [{ name: 'branch_info', points: 5 }] },
    score_history: [{ at: '2026-12-19T10:00:00Z', locked: true, skipped: true }],
  });
  assert.deepEqual(lockedOnly.history, [
    {
      at: '2026-12-19T10:00:00.000Z',
      kind: 'skipped_locked',
      label: 'Locked score — skipped',
      score: null,
      band: null,
      note: 'Score locked; would have been —',
    },
  ]);
});

test('formatScoreWhy falls back to summed points, reads breakdown score/band, and handles missing data', () => {
  const fallback = formatScoreWhy({
    score_breakdown: {
      signals: [
        { name: 'house_construction', points: 45 },
        { name: 'estimate_required', points: 20 },
      ],
      score: 65,
      band: 'warm',
      forced_closed_reason: '  spam  ',
    },
  });
  assert.equal(fallback.hasScore, true);
  assert.equal(fallback.total, 65);
  assert.equal(fallback.score, 65);
  assert.equal(fallback.band, 'warm');
  assert.equal(fallback.forcedClosedReason, 'spam');

  const zeroScore = formatScoreWhy({
    score: 0,
    band: 'closed',
    score_breakdown: { signals: [], total: 0, forced_closed_reason: 'do_not_call' },
  });
  assert.equal(zeroScore.hasScore, true);
  assert.equal(zeroScore.score, 0);
  assert.equal(zeroScore.band, 'closed');
  assert.equal(zeroScore.forcedClosedReason, 'do_not_call');
  assert.equal(zeroScore.total, 0);

  const malformed = formatScoreWhy({
    score: '75',
    band: 3,
    score_breakdown: {
      signals: [{ name: 'branch_info', points: 'bad' }, { name: '', points: 9 }],
      total: NaN,
      forced_closed_reason: '   ',
    },
    score_history: 'not-an-array',
  });
  assert.deepEqual(malformed.signals, [{ name: 'branch_info', label: 'Branch info only', points: 0 }]);
  assert.equal(malformed.total, 0);
  assert.equal(malformed.score, null);
  assert.equal(malformed.band, null);
  assert.equal(malformed.forcedClosedReason, null);
  assert.deepEqual(malformed.history, []);
  assert.equal(malformed.hasScore, true);

  const empty = {
    hasScore: false,
    signals: [],
    total: 0,
    score: null,
    band: null,
    forcedClosedReason: null,
    history: [],
  };
  assert.deepEqual(formatScoreWhy({}), empty);
  assert.deepEqual(formatScoreWhy(null), empty);
  assert.deepEqual(formatScoreWhy(undefined), empty);
  assert.deepEqual(formatScoreWhy('nope'), empty);
});

test('parseListInput splits on commas and newlines, trims, drops empties and dedupes in order', () => {
  assert.deepEqual(parseListInput('a, b\n c ,, a\n\n b '), ['a', 'b', 'c']);
  assert.deepEqual(parseListInput([' x ', 'y', 'x', '', 3, null]), ['x', 'y']);
  assert.deepEqual(parseListInput(''), []);
  assert.deepEqual(parseListInput(' , \n '), []);
  assert.deepEqual(parseListInput(42), []);
  assert.deepEqual(parseListInput(null), []);
  assert.deepEqual(parseListInput(undefined), []);
});

test('normaliseContactEditForm validates fields and returns the exact patch with empties as null', () => {
  const valid = normaliseContactEditForm({
    name: '  Ravi  ',
    email: ' ravi@example.com ',
    language: ' te ',
    aliases: 'Ravi, Ravi garu\nRavi',
    tags: 'vip, wholesale',
    is_vip: true,
  });
  assert.deepEqual(valid, {
    ok: true,
    patch: {
      name: 'Ravi',
      email: 'ravi@example.com',
      language: 'te',
      aliases: ['Ravi', 'Ravi garu'],
      tags: ['vip', 'wholesale'],
      is_vip: true,
    },
  });

  const empties = normaliseContactEditForm({
    name: '   ',
    email: '',
    language: '  ',
    aliases: ' , \n ',
    tags: null,
  });
  assert.deepEqual(empties, {
    ok: true,
    patch: {
      name: null,
      email: null,
      language: null,
      aliases: [],
      tags: [],
      is_vip: false,
    },
  });

  assert.equal(normaliseContactEditForm({ is_vip: 'yes' }).patch.is_vip, false);
  assert.equal(normaliseContactEditForm({ is_vip: 1 }).patch.is_vip, false);
  assert.equal(normaliseContactEditForm({ is_vip: true }).patch.is_vip, true);
  assert.deepEqual(
    normaliseContactEditForm({ aliases: [' a ', 'b'], tags: 't1\nt2, t1' }).patch.aliases,
    ['a', 'b'],
  );
  assert.deepEqual(
    normaliseContactEditForm({ tags: 't1\nt2, t1' }).patch.tags,
    ['t1', 't2'],
  );

  const tooLongName = normaliseContactEditForm({ name: 'a'.repeat(201) });
  assert.equal(tooLongName.ok, false);
  assert.equal(tooLongName.error, 'Name must be 200 characters or fewer.');
  assert.equal(normaliseContactEditForm({ name: 'a'.repeat(200) }).ok, true);

  const badEmail = normaliseContactEditForm({ email: 'not an email' });
  assert.equal(badEmail.ok, false);
  assert.equal(badEmail.error, 'Enter a valid email address.');
  assert.equal(normaliseContactEditForm({ email: 'a'.repeat(315) + '@x.io' }).ok, true);
  assert.equal(normaliseContactEditForm({ email: 'a'.repeat(316) + '@x.io' }).ok, false);

  const tooLongLanguage = normaliseContactEditForm({ language: 'a'.repeat(41) });
  assert.equal(tooLongLanguage.ok, false);
  assert.equal(tooLongLanguage.error, 'Language must be 40 characters or fewer.');
  assert.equal(normaliseContactEditForm({ language: 'a'.repeat(40) }).ok, true);

  const tooManyAliases = normaliseContactEditForm({
    aliases: Array.from({ length: 51 }, (_, index) => 'alias-' + index),
  });
  assert.equal(tooManyAliases.ok, false);
  assert.equal(tooManyAliases.error, 'Up to 50 aliases of 80 characters each.');
  assert.equal(
    normaliseContactEditForm({
      aliases: Array.from({ length: 50 }, (_, index) => 'alias-' + index),
    }).ok,
    true,
  );
  assert.equal(normaliseContactEditForm({ aliases: 'a'.repeat(81) }).ok, false);
  assert.equal(normaliseContactEditForm({ aliases: 'a'.repeat(80) }).ok, true);

  const tooManyTags = normaliseContactEditForm({
    tags: Array.from({ length: 51 }, (_, index) => 'tag-' + index),
  });
  assert.equal(tooManyTags.ok, false);
  assert.equal(tooManyTags.error, 'Up to 50 tags of 80 characters each.');
  assert.equal(
    normaliseContactEditForm({
      tags: Array.from({ length: 50 }, (_, index) => 'tag-' + index),
    }).ok,
    true,
  );
  assert.equal(normaliseContactEditForm({ tags: 'a'.repeat(81) }).ok, false);
  assert.equal(normaliseContactEditForm({ tags: 'a'.repeat(80) }).ok, true);

  const notObject = normaliseContactEditForm(null);
  assert.equal(notObject.ok, false);
  assert.equal(typeof notObject.error, 'string');
});

test('validateBlockForm, validateScoreLockForm, validateNoteForm and validateEraseForm enforce backend boundaries', () => {
  assert.deepEqual(validateBlockForm({ blocked: true, reason: '  spam caller  ' }), {
    ok: true,
    blocked: true,
    reason: 'spam caller',
  });
  assert.equal(validateBlockForm({ blocked: true, reason: 'a'.repeat(500) }).ok, true);
  assert.equal(validateBlockForm({ blocked: true, reason: 'a'.repeat(501) }).ok, false);
  for (const badReason of ['', '   ', null, undefined, 42]) {
    const res = validateBlockForm({ blocked: true, reason: badReason });
    assert.equal(res.ok, false);
    assert.equal(res.error, 'A block reason is required.');
  }
  assert.deepEqual(validateBlockForm({ blocked: false, reason: 'ignored' }), {
    ok: true,
    blocked: false,
    reason: null,
  });
  assert.deepEqual(validateBlockForm({ blocked: false }), {
    ok: true,
    blocked: false,
    reason: null,
  });
  assert.equal(validateBlockForm({ blocked: 'yes', reason: 'x' }).ok, false);
  assert.equal(validateBlockForm({}).ok, false);

  assert.deepEqual(validateScoreLockForm({ action: 'lock', reason: '  manager lock  ' }), {
    ok: true,
    action: 'lock',
    reason: 'manager lock',
  });
  assert.deepEqual(validateScoreLockForm({ action: 'unlock', reason: 'released' }), {
    ok: true,
    action: 'unlock',
    reason: 'released',
  });
  assert.equal(validateScoreLockForm({ action: 'lock', reason: 'a'.repeat(500) }).ok, true);
  for (const badReason of ['', '  ', null, undefined, 'a'.repeat(501)]) {
    const res = validateScoreLockForm({ action: 'lock', reason: badReason });
    assert.equal(res.ok, false);
    assert.equal(res.error, 'A reason is required to change the score lock.');
  }
  for (const badAction of ['delete', '', null, 'LOCK']) {
    assert.equal(validateScoreLockForm({ action: badAction, reason: 'why' }).ok, false);
  }

  assert.deepEqual(validateNoteForm('  Hello there  '), { ok: true, body: 'Hello there' });
  assert.equal(validateNoteForm('a'.repeat(2000)).ok, true);
  for (const bad of ['', '   ', null, undefined, 42, 'a'.repeat(2001)]) {
    const res = validateNoteForm(bad);
    assert.equal(res.ok, false);
    assert.equal(typeof res.error, 'string');
  }

  assert.deepEqual(validateEraseForm({ confirm: true, reason: '  DPDP request  ' }), {
    ok: true,
    reason: 'DPDP request',
  });
  assert.equal(validateEraseForm({ confirm: true, reason: 'a'.repeat(500) }).ok, true);
  for (const confirm of [false, null, undefined, 'true', 1]) {
    const res = validateEraseForm({ confirm, reason: 'DPDP request' });
    assert.equal(res.ok, false);
    assert.equal(res.error, 'Confirm the erasure request.');
  }
  for (const badReason of ['', '   ', null, undefined, 'a'.repeat(501)]) {
    const res = validateEraseForm({ confirm: true, reason: badReason });
    assert.equal(res.ok, false);
    assert.equal(res.error, 'An erasure reason is required.');
  }
});

test('latestScoreLockReason returns the newest score_override lock reason and unlocks/null safely', () => {
  const rows = [
    {
      action: 'score_override',
      created_at: '2026-12-19T09:00:00Z',
      after: { action: 'lock', reason: 'Older lock' },
    },
    {
      action: 'score_override',
      created_at: '2026-12-19T11:00:00Z',
      after: { action: 'lock', reason: 'Newest lock' },
    },
    { action: 'contact_update', created_at: '2026-12-19T12:00:00Z', after: {} },
    {
      action: 'score_override',
      created_at: 'not-a-date',
      after: { action: 'unlock', reason: 'Ignored invalid date' },
    },
    null,
  ];
  const before = JSON.stringify(rows);
  const found = latestScoreLockReason(rows);
  assert.equal(JSON.stringify(rows), before, 'input must not be mutated');
  assert.deepEqual(found, {
    action: 'lock',
    reason: 'Newest lock',
    at: '2026-12-19T11:00:00Z',
  });

  const unlocked = latestScoreLockReason([
    {
      action: 'score_override',
      created_at: '2026-12-19T09:00:00Z',
      after: { action: 'lock', reason: 'Older lock' },
    },
    {
      action: 'score_override',
      created_at: '2026-12-19T10:00:00Z',
      after: { action: 'unlock', reason: 'Released' },
    },
  ]);
  assert.equal(unlocked, null);

  assert.equal(
    latestScoreLockReason([
      { action: 'contact_update', created_at: '2026-12-19T10:00:00Z', after: {} },
      { action: 'contact_block', created_at: '2026-12-19T11:00:00Z', after: {} },
    ]),
    null,
  );

  assert.deepEqual(
    latestScoreLockReason([
      {
        action: 'score_override',
        created_at: '2026-12-19T10:00:00Z',
        after: { action: 'LOCK', reason: 42 },
      },
    ]),
    { action: 'lock', reason: '', at: '2026-12-19T10:00:00Z' },
  );

  assert.equal(
    latestScoreLockReason([
      { action: 'score_override', created_at: '2026-12-19T10:00:00Z', after: null },
    ]),
    null,
  );
  assert.equal(latestScoreLockReason(null), null);
  assert.equal(latestScoreLockReason('bad'), null);
  assert.equal(latestScoreLockReason([]), null);
});

test('contacts.mjs stays pure with no framework, Node, env, logging, storage or secret references', () => {
  const source = read('src/lib/contacts.mjs');
  for (const forbidden of [
    '@supabase/supabase-js',
    "from 'react'",
    'from "react"',
    "from 'next",
    'from "next',
    "from 'node:",
    'from "node:',
    'process.env',
    'console.',
    'localStorage',
    'sessionStorage',
    'dangerouslySetInnerHTML',
    'fetch(',
    'Bearer ',
    'sk_',
    'whsec_',
    'Date.now',
    'Math.random',
    'window.',
    'document.',
  ]) {
    assert.ok(!source.includes(forbidden), `contacts.mjs must not contain ${forbidden}`);
  }
  assert.ok(!/^\s*import\s/m.test(source), 'contacts.mjs must not import anything');
});

// ---------------------------------------------------------------------------
// Task 2 - Contacts page read view (list, profile, timeline, score, notes)
// ---------------------------------------------------------------------------

test('Contacts page imports shared helpers and wraps useSearchParams in Suspense', () => {
  const source = read('src/app/contacts/page.jsx');
  assert.ok(source.includes("'use client'"));
  assert.match(source, /from\s+['"]react['"]/);
  for (const hook of ['Suspense', 'useCallback', 'useEffect', 'useRef', 'useState']) {
    assert.ok(source.includes(hook), `page must use ${hook}`);
  }
  assert.match(source, /import\s*\{[^}]*useSearchParams[^}]*\}\s*from\s*['"]next\/navigation['"]/);
  assert.match(source, /import\s*\{[^}]*useRouter[^}]*\}\s*from\s*['"]next\/navigation['"]/);
  assert.match(source, /import\s+Link\s+from\s+['"]next\/link['"]/);
  assert.ok(source.includes("from '../../lib/session-context.jsx'"));
  assert.ok(source.includes("import { can } from '../../lib/session.mjs'"));
  assert.ok(source.includes("import { invokeDashboardFunction } from '../../lib/edge-client.mjs'"));
  assert.ok(source.includes("import { formatIst } from '../../lib/ist.mjs'"));
  assert.ok(source.includes("from '../../lib/use-live-refresh.mjs'"));
  assert.ok(source.includes('buildContactTimeline'));
  assert.ok(source.includes('formatScoreWhy'));
  assert.ok(source.includes('latestScoreLockReason'));
  assert.ok(source.includes('validateNoteForm'));
  assert.ok(source.includes('<Suspense'));
  assert.ok(source.includes('useSearchParams()'));
  assert.ok(source.includes("searchParams.get('id') || ''"));
  assert.ok(source.includes('useLiveRefresh('));
  assert.ok(source.includes("useLiveRefresh(client, ['calls', 'tickets', 'followups']"));
});

test('Contacts list reads v_contacts_masked with 25 latest entries and honest no-search copy', () => {
  const source = read('src/app/contacts/page.jsx');
  assert.ok(source.includes(".from('v_contacts_masked')"));
  assert.ok(source.includes('.limit(25)'));
  assert.ok(source.includes(".order('last_call_at', { ascending: false, nullsFirst: false })"));
  const listSelectMatch = source.match(
    /\.select\(\s*'id, phone_e164, name, band, score, is_vip, blocked, tags, last_call_at, call_count'\s*\)/,
  );
  assert.ok(listSelectMatch, 'list select must include the list columns');
  for (const col of [
    'phone_e164',
    'name',
    'band',
    'score',
    'is_vip',
    'blocked',
    'tags',
    'last_call_at',
    'call_count',
  ]) {
    assert.ok(listSelectMatch[0].includes(col), `list select must include ${col}`);
  }
  assert.ok(source.includes('href={`/contacts?id=${row.id}`}'));
  assert.ok(source.includes("'Unnamed caller'"));
  assert.ok(source.includes('row.phone_e164'));
  assert.ok(source.includes('row.band'));
  assert.ok(source.includes('row.score'));
  assert.ok(source.includes('row.is_vip'));
  assert.ok(source.includes('row.blocked'));
  assert.ok(source.includes('Last call {formatIst(row.last_call_at)}'));
  assert.ok(source.includes('{row.call_count ?? 0} call(s)'));
  assert.ok(source.includes('Contacts search and filters are not part of this phase.'));
  assert.ok(!source.includes('type="search"'));
  assert.ok(source.includes('Phone numbers are masked for viewer accounts.'));
});

test('Contacts profile loads masked views, tickets, notes and manager-only audit rows in parallel', () => {
  const source = read('src/app/contacts/page.jsx');
  for (const table of [
    'v_contacts_masked',
    'v_calls_masked',
    'v_followups_masked',
    "from('tickets')",
    "from('contact_notes')",
  ]) {
    assert.ok(source.includes(table), `page must read ${table}`);
  }
  assert.ok(source.includes('Promise.all(['));
  for (const forbidden of [".from('contacts')", ".from('calls')", ".from('followups')"]) {
    assert.ok(!source.includes(forbidden), `page must not read base table via ${forbidden}`);
  }
  const profileSelect = source.match(
    /\.from\('v_contacts_masked'\)\s*\.select\(\s*'([^']+)'\s*\)\s*\.eq\('id', contactId\)/,
  );
  assert.ok(profileSelect, 'profile query selects by contact id');
  for (const col of [
    'phone_e164',
    'name',
    'email',
    'language',
    'aliases',
    'tags',
    'is_vip',
    'blocked',
    'block_reason',
    'do_not_call',
    'call_count',
    'last_call_at',
    'last_summary',
    'lead_status',
    'score',
    'band',
    'score_locked',
    'score_breakdown',
    'score_history',
    'visit_planned',
    'created_at',
  ]) {
    assert.ok(profileSelect[1].includes(col), `profile select must include ${col}`);
  }

  const auditIdx = source.indexOf(".from('audit_log')");
  assert.ok(auditIdx >= 0, 'audit query must exist');
  const beforeAudit = source.slice(Math.max(0, auditIdx - 240), auditIdx);
  assert.match(
    beforeAudit,
    /can\(profile\?\.role,\s*'lockScore'\)/,
    'audit query must be inside the lockScore capability guard',
  );
  assert.ok(source.includes("can(profile?.role, 'lockScore')"));
  assert.ok(source.includes(".eq('entity', 'contact')"));
  assert.ok(source.includes(".eq('entity_id', contactId)"));
  assert.ok(source.includes(".eq('action', 'score_override')"));
  assert.ok(source.includes('.limit(1)'));
  assert.ok(source.includes("useLiveRefresh(client, ['calls', 'tickets', 'followups']"));

  assert.ok(!source.includes('transcript'), 'profile calls select must stay lightweight');
  assert.ok(!source.includes('variables'), 'profile calls select must stay lightweight');
});

test('Contacts page renders states, profile, timeline, score panel and role-gated notes accessibly', () => {
  const source = read('src/app/contacts/page.jsx');
  assert.ok(source.includes('role="status"'));
  assert.ok(source.includes('aria-live="polite"'));
  assert.ok(source.includes('role="alert"'));
  assert.ok(source.includes('Loading contacts…'));
  assert.ok(source.includes('Loading contact…'));
  assert.ok(source.includes('Could not load contacts. Try again.'));
  assert.ok(source.includes('Could not load this contact. Try again.'));
  assert.ok(source.includes('Retry'));
  assert.ok(source.includes('Contact not found.'));
  assert.ok(source.includes('No contacts yet.'));
  assert.ok(source.includes('No activity yet.'));
  assert.ok(source.includes('No notes yet.'));
  assert.ok(source.includes('No score yet.'));
  assert.ok(source.includes('onClick={() => load()}'));
  assert.ok(source.includes('onClick={() => loadRecent()}'));

  for (const text of [
    'Unnamed caller',
    'VIP',
    'Blocked',
    'Do not call',
    'Score locked',
    'Phone',
    'Language',
    'Email',
    'Tags',
    'Aliases',
    'Call count',
    'Last call',
    'Visit planned',
    'Block reason',
    'Last summary',
    'Times shown in IST',
    '/call?id=',
    '/tickets',
  ]) {
    assert.ok(source.includes(text), `page must include ${text}`);
  }

  assert.ok(source.includes('formatScoreWhy(contact)'));
  assert.ok(source.includes('buildContactTimeline({ calls, tickets, notes, followups })'));
  assert.ok(source.includes('className="timeline-item"'));
  assert.ok(source.includes('formatIst(item.at)'));
  assert.ok(source.includes('item.href'));
  assert.ok(source.includes('item.meta'));
  assert.ok(source.includes('item.kind'));
  assert.ok(source.includes('formatIst(entry.at)'));
  assert.ok(source.includes('scoreView.signals'));
  assert.ok(source.includes('scoreView.total'));
  assert.ok(source.includes('scoreView.forcedClosedReason'));
  assert.ok(source.includes('scoreView.history'));
  assert.ok(source.includes('latestScoreLockReason(lockAudit)'));
  assert.ok(source.includes('Lock reason:'));
  assert.ok(source.includes('Forced closed:'));
  assert.ok(source.includes('Why-breakdown'));
  assert.ok(!source.includes('.sort('));
  assert.ok(!source.includes('.reverse('));

  assert.ok(source.includes("can(profile?.role, 'addNotes')"));
  assert.ok(source.includes('<label htmlFor="note-body">Add note</label>'));
  assert.ok(source.includes('id="note-body"'));
  assert.ok(source.includes('maxLength={2000}'));
  assert.ok(source.includes('contact-notes'));
  assert.ok(source.includes('validateNoteForm(noteBody)'));
  assert.ok(source.includes('Viewer accounts are read-only.'));
  assert.ok(source.includes('Note added.'));
});

test('Contacts page separates initial loading from background refresh without unmounting the detail view', () => {
  const source = read('src/app/contacts/page.jsx');
  assert.ok(source.includes('const listLoadedRef = useRef(false);'));
  assert.ok(source.includes('const detailLoadedIdRef = useRef(\'\');'));
  assert.match(source, /const initial = !listLoadedRef\.current;\s*if \(initial\) \{\s*setLoading\(true\);/);
  assert.match(
    source,
    /const initial = detailLoadedIdRef\.current !== contactId;\s*if \(initial\) \{\s*setLoading\(true\);/,
  );
  assert.equal((source.match(/setLoading\(true\)/g) || []).length, 2);
  assert.ok(source.includes('listLoadedRef.current = true;'));
  assert.ok(source.includes('detailLoadedIdRef.current = contactId;'));
});

test('Contacts page resets all contact-scoped form, DPDP confirmation and notice state on contactId changes', () => {
  const source = read('src/app/contacts/page.jsx');
  const resetMatch = source.match(
    /useEffect\(\(\) => \{\s*detailLoadedIdRef\.current = '';[\s\S]*?\}, \[contactId\]\);/,
  );
  assert.ok(resetMatch, 'contactId reset effect must exist');
  const resetBlock = resetMatch[0];
  for (const resetCall of [
    'setContact(null);',
    'setCalls([]);',
    'setTickets([]);',
    'setNotes([]);',
    'setFollowups([]);',
    'setLockAudit([]);',
    'setNoteBody(\'\');',
    'setNotice(\'\');',
    'setActionError(\'\');',
    'setEditForm({ ...EMPTY_EDIT_FORM });',
    'setBlockReason(\'\');',
    'setScoreReason(\'\');',
    'setEraseReason(\'\');',
    'setEraseConfirm(false);',
  ]) {
    assert.ok(resetBlock.includes(resetCall), `contactId reset effect must call ${resetCall}`);
  }
  assert.ok(resetBlock.includes('setEraseConfirm(false);'));
  assert.ok(!resetBlock.includes('setEraseConfirm(true)'));
  assert.ok(source.includes('EMPTY_EDIT_FORM'));
});

test('Contacts edit form only re-syncs on contact id change or successful save, not on background array refresh', () => {
  const source = read('src/app/contacts/page.jsx');
  assert.ok(source.includes('function editFormFromValues(source)'));
  assert.match(source, /useEffect\(\(\) => \{\s*if \(!contact\) return;\s*setEditForm\(editFormFromValues\(contact\)\);\s*\}, \[contact\?\.id\]\);/);
  assert.ok(!/\[contact\?\.id,\s*contact\?\.aliases/.test(source));
  assert.ok(!/\[contact\?\.id,\s*contact\?\.tags\]/.test(source));
  assert.ok(!source.includes('[contact?.aliases'));
  assert.ok(!source.includes('[contact?.tags]'));
  assert.match(
    source,
    /const ok = await invokeContactAction\(\s*'contacts-update',[\s\S]*?if \(ok\) \{\s*setEditForm\(editFormFromValues\(validated\.patch\)\);/,
  );
});

test('Contacts page reads masked views only, renders view phone without client masking and stays write-free', () => {
  const source = read('src/app/contacts/page.jsx');
  assert.ok(source.includes('useDashboardSession'));
  for (const forbidden of [
    'console.',
    'localStorage',
    'sessionStorage',
    'dangerouslySetInnerHTML',
    'process.env',
    '@supabase/supabase-js',
    'service_role',
    'window.confirm',
    'toLocaleString',
    'error.message',
    'postgres_changes',
    '.channel(',
    '.slice(-4)',
    '***',
  ]) {
    assert.ok(!source.includes(forbidden), `page must not contain ${forbidden}`);
  }
  for (const writeCall of ['.insert(', '.update(', '.delete(', '.upsert(', '.rpc(']) {
    assert.ok(!source.includes(writeCall), `page must not call ${writeCall}`);
  }
  assert.ok(source.includes('invokeDashboardFunction('));
  assert.ok(source.includes('invokeContactAction('));
});

// ---------------------------------------------------------------------------
// Task 3 - Contacts admin/manager actions and DPDP erase entry point
// ---------------------------------------------------------------------------

test('Contacts page gates every write control with can(profile.role, ...) capabilities', () => {
  const source = read('src/app/contacts/page.jsx');
  for (const capability of [
    'writeContacts',
    'blockContact',
    'lockScore',
    'eraseContact',
    'addNotes',
  ]) {
    assert.ok(
      source.includes(`can(profile?.role, '${capability}')`),
      `page must gate ${capability} via can(profile?.role, ...)`,
    );
  }
  assert.ok(source.includes('<h2>Actions</h2>'));
  assert.ok(source.includes('Viewer accounts are read-only.'));
  assert.ok(source.includes("can(profile?.role, 'addNotes')"));
  assert.ok(!source.includes('can(profile.role'), 'capabilities must use optional chaining');
});

test('Contacts page invokes all five Edge Functions through invokeDashboardFunction with exact payload keys', () => {
  const source = read('src/app/contacts/page.jsx');
  assert.ok(source.includes('invokeDashboardFunction(client, functionName, payload)'));

  const checks = [
    { name: 'contacts-update', keys: ['contact_id', 'patch'] },
    { name: 'contact-block', keys: ['blocked', 'reason'] },
    { name: 'lead-score-override', keys: ['action', 'reason'] },
    { name: 'contact-erase', keys: ['contact_id', 'reason'] },
    { name: 'contact-notes', keys: ['contact_id', 'body'] },
  ];
  for (const check of checks) {
    const needle = `'${check.name}'`;
    const idx = source.indexOf(needle);
    assert.ok(idx >= 0, `${check.name} function name must appear`);
    const slice = source.slice(idx, idx + 260);
    for (const key of check.keys) {
      assert.ok(slice.includes(key), `${check.name} payload must include ${key}`);
    }
  }

  const firstBlock = source.indexOf("'contact-block'");
  const secondBlock = source.indexOf("'contact-block'", firstBlock + 1);
  assert.ok(firstBlock >= 0 && secondBlock > firstBlock, 'block and unblock calls both exist');
  const unblockSlice = source.slice(secondBlock, secondBlock + 220);
  assert.ok(unblockSlice.includes('contact_id'));
  assert.ok(unblockSlice.includes('blocked: false'));
  assert.ok(unblockSlice.includes('reason: null'));

  const eraseIdx = source.indexOf("'contact-erase'");
  const eraseSlice = source.slice(eraseIdx, eraseIdx + 260);
  assert.ok(eraseSlice.includes('contact_id'));
  assert.ok(eraseSlice.includes('reason: validated.reason'));
  assert.ok(source.includes("router.push('/contacts')"));
  assert.ok(source.includes('{ navigateToList: true }'));
});

test('Contacts page uses contacts validators and exact labels, buttons, warning and explanatory copy', () => {
  const source = read('src/app/contacts/page.jsx');
  assert.ok(source.includes('normaliseContactEditForm(editForm)'));
  assert.ok(source.includes('validateBlockForm({ blocked: true, reason: blockReason })'));
  assert.ok(source.includes('validateBlockForm({ blocked: false, reason: blockReason })'));
  assert.ok(source.includes('validateScoreLockForm({ action, reason: scoreReason })'));
  assert.ok(source.includes('validateEraseForm({ confirm: eraseConfirm, reason: eraseReason })'));
  assert.ok(source.includes('validateNoteForm(noteBody)'));

  for (const text of [
    'Edit name',
    'Edit email',
    'Edit language',
    'Aliases (one per line or comma-separated)',
    'Tags (comma-separated)',
    'VIP',
    'Save profile',
    'Block/unblock reason',
    'Block contact',
    'Unblock contact',
    'Score lock reason',
    'Lock score',
    'Unlock score',
    'Erasure reason',
    'I confirm this erasure request (DPDP)',
    'Erase contact',
  ]) {
    assert.ok(source.includes(text), `page must include label/button text: ${text}`);
  }

  assert.ok(
    source.includes(
      'Locking keeps the current score; staff changes are logged in the audit log.',
    ),
  );
  assert.ok(
    source.includes(
      'Deletes this contact, their calls, notes and any stored audio reference; anonymises linked tickets; logs the erasure. Audio is streamed on demand and not stored by the dashboard; provider-side recordings follow the runbook checklist.',
    ),
  );
  assert.ok(
    source.includes(
      'Use a reference code; do not enter the caller name, phone number, email or other personal data (PII) in this audit reason.',
    ),
    'erasure reason UI must warn against entering caller PII',
  );
  assert.ok(source.includes('anonymises linked tickets'));
  assert.ok(source.includes('streamed on demand and not stored'));
  assert.ok(source.includes('provider-side recordings follow the runbook checklist'));
  assert.ok(source.includes("className=\"btn btn-danger\""));
  assert.ok(source.includes('disabled={saving}'));
  assert.ok(source.includes("{contact.score_locked ? 'Unlock score' : 'Lock score'}"));
  assert.ok(source.includes("contact.score_locked ? 'Score unlocked.' : 'Score locked.'"));
  assert.ok(source.includes("'Contact erased.'"));
  assert.ok(source.includes("'Contact updated.'"));
  assert.ok(source.includes("'Contact blocked.'"));
  assert.ok(source.includes("'Contact unblocked.'"));
  assert.ok(source.includes("'Note added.'"));
});

test('Contacts page shows safe mapped errors/notices and keeps write actions free of direct writes, dialogs or logging', () => {
  const source = read('src/app/contacts/page.jsx');
  assert.ok(source.includes('<p role="status" aria-live="polite" className="notice-ok">{notice}</p>'));
  assert.ok(source.includes('<p role="alert" className="notice-error">{actionError}</p>'));
  assert.ok(source.includes("'You do not have permission to do that.'"));
  assert.ok(source.includes("'This contact no longer exists.'"));
  assert.ok(source.includes("'Check the form and try again.'"));
  assert.ok(source.includes("'Could not save the change. Try again.'"));
  assert.ok(source.includes('invokeContactAction'));
  assert.ok(source.includes('mapActionError'));

  for (const forbidden of [
    'console.',
    'localStorage',
    'sessionStorage',
    'dangerouslySetInnerHTML',
    'service_role',
    'window.confirm',
    'window.alert',
    '.slice(-4)',
    '***',
  ]) {
    assert.ok(!source.includes(forbidden), `page must not contain ${forbidden}`);
  }
  for (const writeCall of ['.insert(', '.update(', '.delete(', '.upsert(', '.rpc(']) {
    assert.ok(!source.includes(writeCall), `page must not call ${writeCall}`);
  }
  assert.ok(!source.includes('error.message'), 'page must not render raw error text');
  assert.ok(!source.includes('alert('), 'no browser alert dialog');
});

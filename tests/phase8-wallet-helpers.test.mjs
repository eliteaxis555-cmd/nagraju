// Zero-dependency exhaustive tests for Phase 8 pure format and credit helpers
// (UI-11, WALLET-01, WALLET-03, WALLET-04, SEC-03, SEC-04, PRIV-04).
// Run with: node --test tests/phase8-wallet-helpers.test.mjs
// Only Node builtins and the pure modules under test are imported; no network,
// database, env-file reads or installed packages are required.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  IST_TIME_ZONE,
  formatRupees,
  formatDateTime,
  formatRelativeTime,
  formatDuration,
  formatRequestNumber,
  formatShare,
  formatCount,
} from '../src/lib/format.mjs';
import {
  HOLD_TO_CONFIRM_MS,
  TOAST_MS,
  creditViewMode,
  canRecordTopup,
  canSeeCreditAlerts,
  canSeeCreditGuard,
  canSeeCreditLedger,
  validateTopupForm,
  buildWalletTopupBody,
  generateIdempotencyKey,
  buildTopupConsequence,
  mapWalletError,
  walletAlertState,
  formatDaysCredit,
  groupUsageByIstDay,
  buildCreditViewModel,
} from '../src/lib/credit.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');
const MINUS = '\u2212';
const RUPEE = '\u20b9';
const EM_DASH = '\u2014';

function deepFreeze(value) {
  if (value === null || typeof value !== 'object') return value;
  for (const key of Object.keys(value)) deepFreeze(value[key]);
  return Object.freeze(value);
}

const ALL_ROLES = ['admin', 'manager', 'agent', 'viewer'];

// ---------------------------------------------------------------------------
// format.mjs
// ---------------------------------------------------------------------------

test('formatRupees uses en-IN lakh grouping, paise only when needed and warning minus form', () => {
  assert.equal(formatRupees(0), `${RUPEE}0`);
  assert.equal(formatRupees(1000), `${RUPEE}1,000`);
  assert.equal(formatRupees(104000), `${RUPEE}1,04,000`);
  assert.equal(formatRupees(1234.5), `${RUPEE}1,234.50`);
  assert.equal(formatRupees(1234.56), `${RUPEE}1,234.56`);
  assert.equal(formatRupees(9999999), `${RUPEE}99,99,999`);
  assert.equal(formatRupees(10000000), `${RUPEE}1,00,00,000`);
  assert.equal(formatRupees(-1200), `${MINUS}${RUPEE}1,200`);
  assert.equal(formatRupees(-1234.56), `${MINUS}${RUPEE}1,234.56`);
  assert.equal(formatRupees(-0.5), `${MINUS}${RUPEE}0.50`);
  assert.equal(formatRupees('1500.5'), `${RUPEE}1,500.50`);
  assert.equal(formatRupees(0.004), `${RUPEE}0`);
  for (const invalid of [null, undefined, '', '   ', 'abc', Number.NaN, Infinity, {}, []]) {
    assert.equal(formatRupees(invalid), EM_DASH, String(invalid));
  }
});

test('formatDateTime renders IST dates and times across midnight and year boundaries', () => {
  assert.equal(formatDateTime('2026-12-21T10:40:00.000Z'), '21 Dec 2026, 4:10 PM');
  assert.equal(formatDateTime(new Date('2026-12-21T18:30:00.000Z')), '22 Dec 2026, 12:00 AM');
  assert.equal(formatDateTime('2026-12-21T18:29:00.000Z'), '21 Dec 2026, 11:59 PM');
  assert.equal(formatDateTime('2026-12-21T06:30:00.000Z'), '21 Dec 2026, 12:00 PM');
  assert.equal(formatDateTime('2026-12-21T05:05:00.000Z'), '21 Dec 2026, 10:35 AM');
  assert.equal(formatDateTime('2026-01-01T05:05:00.000Z'), '1 Jan 2026, 10:35 AM');
  assert.equal(formatDateTime('2026-12-31T18:30:00.000Z'), '1 Jan 2027, 12:00 AM');
  for (const invalid of [null, undefined, '', 'not-a-date', Number.NaN]) {
    assert.equal(formatDateTime(invalid), EM_DASH);
  }
});

test('formatRelativeTime uses injected now and stable ranges', () => {
  const now = new Date('2026-12-21T10:40:00.000Z');
  assert.equal(formatRelativeTime('2026-12-21T10:28:00.000Z', now), '12 min ago');
  assert.equal(formatRelativeTime('2026-12-21T10:39:30.000Z', now), 'just now');
  assert.equal(formatRelativeTime('2026-12-21T10:40:00.000Z', now), 'just now');
  assert.equal(formatRelativeTime('2026-12-21T10:45:00.000Z', now), 'just now');
  assert.equal(formatRelativeTime('2026-12-21T10:39:00.000Z', now), '1 min ago');
  assert.equal(formatRelativeTime('2026-12-21T09:41:00.000Z', now), '59 min ago');
  assert.equal(formatRelativeTime('2026-12-21T09:40:00.000Z', now), '1 hr ago');
  assert.equal(formatRelativeTime('2026-12-20T11:40:00.000Z', now), '23 hr ago');
  assert.equal(formatRelativeTime('2026-12-20T10:40:00.000Z', now), '1 day ago');
  assert.equal(formatRelativeTime('2026-12-19T10:40:00.000Z', now), '2 days ago');
  assert.equal(
    formatRelativeTime('2026-12-21T10:28:00.000Z', new Date('2026-12-21T11:28:00.000Z')),
    '1 hr ago',
  );
  assert.equal(formatRelativeTime('2026-12-21T10:28:00.000Z', new Date('2026-12-21T10:40:00.000Z')), '12 min ago');
  for (const invalid of [null, '', 'nope']) {
    assert.equal(formatRelativeTime(invalid, now), EM_DASH);
  }
  assert.equal(formatRelativeTime('2026-12-21T10:28:00.000Z', 'bad-now'), EM_DASH);
});

test('formatDuration renders minute/second pairs and formatRequestNumber pads four digits', () => {
  assert.equal(formatDuration(185), '3 min 05 s');
  assert.equal(formatDuration(45), '0 min 45 s');
  assert.equal(formatDuration(0), '0 min 00 s');
  assert.equal(formatDuration(3600), '60 min 00 s');
  assert.equal(formatDuration(185.4), '3 min 05 s');
  assert.equal(formatDuration('45'), '0 min 45 s');
  for (const invalid of [-1, null, 'abc', Infinity]) {
    assert.equal(formatDuration(invalid), EM_DASH);
  }

  assert.equal(formatRequestNumber(42), 'T-0042');
  assert.equal(formatRequestNumber(7), 'T-0007');
  assert.equal(formatRequestNumber(12345), 'T-12345');
  assert.equal(formatRequestNumber('42'), 'T-0042');
  assert.equal(formatRequestNumber('T-42'), 'T-0042');
  assert.equal(formatRequestNumber('t-0007'), 'T-0007');
  for (const invalid of [null, 'abc', -1, 1.5, {}]) {
    assert.equal(formatRequestNumber(invalid), EM_DASH);
  }
});

test('formatShare uses one decimal percent and formatCount pluralises counts', () => {
  assert.equal(formatShare(1, 4), '25.0%');
  assert.equal(formatShare(1, 3), '33.3%');
  assert.equal(formatShare(2, 3), '66.7%');
  assert.equal(formatShare(0, 10), '0.0%');
  assert.equal(formatShare(10, 10), '100.0%');
  assert.equal(formatShare('1', '4'), '25.0%');
  for (const invalid of [
    [1, 0],
    [0, 0],
    [-1, 4],
    [null, 4],
    ['x', 4],
    [1, null],
  ]) {
    assert.equal(formatShare(invalid[0], invalid[1]), EM_DASH, JSON.stringify(invalid));
  }

  assert.equal(formatCount(1, 'call'), '1 call');
  assert.equal(formatCount(3, 'call'), '3 calls');
  assert.equal(formatCount(0, 'call'), '0 calls');
  assert.equal(formatCount(1, 'day'), '1 day');
  assert.equal(formatCount(2.4, 'day'), '2.4 days');
  assert.equal(formatCount(1, 'entry', 'entries'), '1 entry');
  assert.equal(formatCount(2, 'entry', 'entries'), '2 entries');
  assert.equal(formatCount(null, 'call'), EM_DASH);
  assert.equal(formatCount(5, ''), '5');
  assert.equal(IST_TIME_ZONE, 'Asia/Kolkata');
});

// ---------------------------------------------------------------------------
// Role modes and capability helpers
// ---------------------------------------------------------------------------

test('role modes and capability helpers mirror the Phase 8 credit role matrix', () => {
  for (const role of ALL_ROLES) {
    assert.equal(creditViewMode(role), role);
  }
  for (const bad of ['Admin', 'owner', '', null, undefined, 1, {}]) {
    assert.equal(creditViewMode(bad), null, String(bad));
  }

  assert.equal(canRecordTopup('admin'), true);
  for (const role of ['manager', 'agent', 'viewer', 'owner', '', null, undefined]) {
    assert.equal(canRecordTopup(role), false, String(role));
  }

  for (const role of ['admin', 'manager']) {
    assert.equal(canSeeCreditAlerts(role), true, role);
    assert.equal(canSeeCreditGuard(role), true, role);
  }
  for (const role of ['agent', 'viewer', 'owner', '', null, undefined]) {
    assert.equal(canSeeCreditAlerts(role), false, String(role));
    assert.equal(canSeeCreditGuard(role), false, String(role));
  }

  for (const role of ['admin', 'manager', 'viewer']) {
    assert.equal(canSeeCreditLedger(role), true, role);
  }
  for (const role of ['agent', 'owner', '', null, undefined]) {
    assert.equal(canSeeCreditLedger(role), false, String(role));
  }
});

// ---------------------------------------------------------------------------
// Top-up validation, body building, idempotency, consequence, errors
// ---------------------------------------------------------------------------

test('validateTopupForm validates bounds, decimals, GST, reference and note without mutation', () => {
  const input = deepFreeze({
    amount: ' 1000 ',
    gst_amount: '180',
    reference: '  UTR-123  ',
    note: '  Synthetic note  ',
  });
  const snapshot = JSON.stringify(input);
  const valid = validateTopupForm(input);
  assert.equal(valid.ok, true);
  assert.deepEqual(valid.value, {
    amount: 1000,
    gst_amount: 180,
    reference: 'UTR-123',
    note: 'Synthetic note',
  });
  assert.deepEqual(valid.errors, {});
  assert.equal(valid.summary, '');
  assert.equal(JSON.stringify(input), snapshot, 'validateTopupForm must not mutate input');

  const numeric = validateTopupForm({ amount: 0.01, gst_amount: 0, reference: 'R1', note: '' });
  assert.equal(numeric.ok, true);
  assert.equal(numeric.value.note, null);

  const blankNote = validateTopupForm({ amount: 5, gst_amount: 0, reference: 'R1', note: '   ' });
  assert.equal(blankNote.value.note, null);

  const amountInvalid = [
    { amount: '', gst_amount: 0, reference: 'R1' },
    { amount: 0, gst_amount: 0, reference: 'R1' },
    { amount: -1, gst_amount: 0, reference: 'R1' },
    { amount: 9999999.01, gst_amount: 0, reference: 'R1' },
    { amount: 1.234, gst_amount: 0, reference: 'R1' },
    { amount: 1.005, gst_amount: 0, reference: 'R1' },
    { amount: 'abc', gst_amount: 0, reference: 'R1' },
    { amount: null, gst_amount: 0, reference: 'R1' },
  ];
  for (const form of amountInvalid) {
    const result = validateTopupForm(form);
    assert.equal(result.ok, false, JSON.stringify(form));
    assert.ok(result.errors.amount, `amount error for ${JSON.stringify(form)}`);
    assert.equal(result.value, null);
    assert.equal(result.summary, 'Check the amount, GST and reference and try again.');
  }

  const gstInvalid = [
    { amount: 1000, gst_amount: '', reference: 'R1' },
    { amount: 1000, gst_amount: -1, reference: 'R1' },
    { amount: 1000, gst_amount: 1000.01, reference: 'R1' },
    { amount: 1000, gst_amount: 18.001, reference: 'R1' },
    { amount: 1000, gst_amount: 'abc', reference: 'R1' },
    { amount: 1000, gst_amount: null, reference: 'R1' },
  ];
  for (const form of gstInvalid) {
    const result = validateTopupForm(form);
    assert.equal(result.ok, false, JSON.stringify(form));
    assert.ok(result.errors.gst_amount, `gst error for ${JSON.stringify(form)}`);
    assert.equal(result.value, null);
  }

  const referenceInvalid = [
    { amount: 1000, gst_amount: 0, reference: '' },
    { amount: 1000, gst_amount: 0, reference: '   ' },
    { amount: 1000, gst_amount: 0, reference: 'x'.repeat(121) },
    { amount: 1000, gst_amount: 0, reference: 42 },
    { amount: 1000, gst_amount: 0 },
  ];
  for (const form of referenceInvalid) {
    const result = validateTopupForm(form);
    assert.equal(result.ok, false, JSON.stringify(form));
    assert.ok(result.errors.reference, `reference error for ${JSON.stringify(form)}`);
    assert.equal(result.value, null);
  }

  const noteInvalid = [
    { amount: 1000, gst_amount: 0, reference: 'R1', note: 'n'.repeat(501) },
    { amount: 1000, gst_amount: 0, reference: 'R1', note: { text: 'x' } },
    { amount: 1000, gst_amount: 0, reference: 'R1', note: 42 },
  ];
  for (const form of noteInvalid) {
    const result = validateTopupForm(form);
    assert.equal(result.ok, false, JSON.stringify(form));
    assert.ok(result.errors.note, `note error for ${JSON.stringify(form)}`);
    assert.equal(result.value, null);
  }

  const boundary = validateTopupForm({
    amount: 9999999,
    gst_amount: 9999999,
    reference: 'x'.repeat(120),
    note: 'n'.repeat(500),
  });
  assert.equal(boundary.ok, true);
  assert.equal(boundary.value.amount, 9999999);
  assert.equal(boundary.value.reference.length, 120);
  assert.equal(boundary.value.note.length, 500);

  const empty = validateTopupForm(null);
  assert.equal(empty.ok, false);
  assert.ok(empty.errors.amount && empty.errors.gst_amount && empty.errors.reference);
});

test('buildWalletTopupBody emits the exact strict body and rejects bad values or keys', () => {
  const value = deepFreeze({
    amount: 1000,
    gst_amount: 180,
    reference: '  UTR-123  ',
    note: '  Synthetic note  ',
  });
  const body = buildWalletTopupBody(value, '  idem-p8-0001  ');
  assert.deepEqual(body, {
    amount: 1000,
    gst_amount: 180,
    reference: 'UTR-123',
    note: 'Synthetic note',
    idempotency_key: 'idem-p8-0001',
  });
  assert.deepEqual(Object.keys(body), [
    'amount',
    'gst_amount',
    'reference',
    'note',
    'idempotency_key',
  ]);
  assert.equal(value.reference, '  UTR-123  ', 'input must not be mutated');

  const fromRaw = buildWalletTopupBody(
    { amount: '1000', gst_amount: '0', reference: ' R1 ', note: '   ' },
    'idem-p8-0002',
  );
  assert.deepEqual(fromRaw, {
    amount: 1000,
    gst_amount: 0,
    reference: 'R1',
    note: null,
    idempotency_key: 'idem-p8-0002',
  });

  const fromWrapped = buildWalletTopupBody(
    { ok: true, value: { amount: 5, gst_amount: 0, reference: 'R1', note: null } },
    'idem-p8-0003',
  );
  assert.deepEqual(fromWrapped, {
    amount: 5,
    gst_amount: 0,
    reference: 'R1',
    note: null,
    idempotency_key: 'idem-p8-0003',
  });

  const extraKeyInput = { amount: 5, gst_amount: 0, reference: 'R1', note: null, actor: 'bad', kind: 'topup' };
  const safe = buildWalletTopupBody(extraKeyInput, 'idem-p8-0004');
  assert.deepEqual(Object.keys(safe).sort(), [
    'amount',
    'gst_amount',
    'idempotency_key',
    'note',
    'reference',
  ]);

  for (const [badValue, key] of [
    [{ amount: 0, gst_amount: 0, reference: 'R1', note: null }, 'idem-p8-0001'],
    [{ amount: 5, gst_amount: 6, reference: 'R1', note: null }, 'idem-p8-0001'],
    [{ amount: 5, gst_amount: 0, reference: ' ', note: null }, 'idem-p8-0001'],
    [{ amount: 5, gst_amount: 0, reference: 'R1', note: 'n'.repeat(501) }, 'idem-p8-0001'],
    [{ amount: 5, gst_amount: 0, reference: 'R1', note: null }, 'short'],
    [{ amount: 5, gst_amount: 0, reference: 'R1', note: null }, 'has space key'],
    [{ amount: 5, gst_amount: 0, reference: 'R1', note: null }, 'x'.repeat(101)],
    [{ amount: 5, gst_amount: 0, reference: 'R1', note: null }, null],
    [null, 'idem-p8-0001'],
  ]) {
    assert.equal(buildWalletTopupBody(badValue, key), null, JSON.stringify([badValue, key]));
  }
});

test('generateIdempotencyKey honours injected sources, crypto and safe fallback shapes', () => {
  assert.equal(generateIdempotencyKey(() => 'idem-fixed-0001'), 'idem-fixed-0001');
  assert.equal(generateIdempotencyKey(() => '  idem-fixed-0001  '), 'idem-fixed-0001');
  assert.equal(
    generateIdempotencyKey({ randomUUID: () => '123e4567-e89b-12d3-a456-426614174000' }),
    '123e4567-e89b-12d3-a456-426614174000',
  );
  const numeric = generateIdempotencyKey(() => 0.5);
  assert.match(numeric, /^[A-Za-z0-9._:-]{8,100}$/);
  assert.match(numeric, /^topup-/);
  assert.equal(generateIdempotencyKey(() => 0.5), numeric, 'injected numeric source is deterministic');

  for (const source of [
    undefined,
    () => 'short',
    () => '',
    () => {
      throw new Error('source boom');
    },
    () => Number.NaN,
  ]) {
    const key = generateIdempotencyKey(source);
    assert.equal(typeof key, 'string');
    assert.match(key, /^[A-Za-z0-9._:-]{8,100}$/);
    assert.equal(validateTopupForm({ amount: 1, gst_amount: 0, reference: 'R' }).ok, true);
  }
});

test('buildTopupConsequence returns the exact sentence with rounded new balance', () => {
  const form = deepFreeze({ amount: 1000, gst_amount: 180 });
  const consequence = buildTopupConsequence(form, 500.5);
  assert.equal(consequence.newBalance, 1500.5);
  assert.equal(
    consequence.sentence,
    `Record a top-up of ${RUPEE}1,000? GST ${RUPEE}180 is recorded and invoiced outside the dashboard; it is not added to the credit balance. The new balance will be ${RUPEE}1,500.50. Top-up entries cannot be edited or deleted.`,
  );

  const rounded = buildTopupConsequence({ amount: 0.2, gst_amount: 0 }, 0.1);
  assert.equal(rounded.newBalance, 0.3);
  assert.ok(rounded.sentence.includes(`${RUPEE}0.30`));

  const wrapped = buildTopupConsequence(
    { value: { amount: 250, gst_amount: 45, reference: 'R1', note: null } },
    100,
  );
  assert.equal(wrapped.newBalance, 350);
  assert.ok(wrapped.sentence.includes(`${RUPEE}350`));

  for (const [badForm, balance] of [
    [null, 100],
    [{ amount: 0, gst_amount: 0 }, 100],
    [{ amount: 100, gst_amount: 101 }, 100],
    [{ amount: 100, gst_amount: 18 }, null],
    [{ amount: 100, gst_amount: 18 }, 'bad'],
  ]) {
    assert.equal(buildTopupConsequence(badForm, balance), null);
  }
});

test('mapWalletError maps each known code to safe copy and never echoes raw codes', () => {
  assert.equal(mapWalletError('forbidden'), 'Only admins can record a top-up.');
  assert.equal(mapWalletError('forbidden_actor'), 'Only admins can record a top-up.');
  for (const code of ['invalid_payload', 'invalid_request', 'invalid_reference', 'invalid_amount']) {
    assert.equal(mapWalletError(code), 'Check the amount, GST and reference and try again.');
  }
  const networkCopy = mapWalletError('network_error');
  assert.ok(networkCopy.startsWith('We couldn’t save that. Check your connection and try again.'));
  assert.ok(networkCopy.includes('Refresh the charges and top-ups before trying again'));
  assert.ok(networkCopy.includes('If it keeps happening, call support.'));
  assert.equal(mapWalletError('unknown_code'), 'We couldn’t save that. Try again.');
  assert.equal(mapWalletError(null), 'We couldn’t save that. Try again.');
  assert.equal(mapWalletError({ error: 'raw-secret-value' }), 'We couldn’t save that. Try again.');
  assert.ok(!mapWalletError('raw_db_error_xyz').includes('raw_db_error_xyz'));
});

// ---------------------------------------------------------------------------
// Alert states and days-of-credit copy
// ---------------------------------------------------------------------------

function makeSummary(overrides = {}) {
  const base = {
    ok: true,
    balance: 1000,
    currency: 'INR',
    rate_in_force: null,
    days_of_credit_left: 10,
    average_daily_usage: { amount: 100, window_days: 7 },
    alert_state: {
      level: 'ok',
      low_credit_level: 1000,
      negative_grace: 500,
      reached_grace_limit: false,
    },
  };
  const merged = { ...base, ...overrides };
  if (overrides.alert_state) {
    merged.alert_state = { ...base.alert_state, ...overrides.alert_state };
  }
  return merged;
}

test('walletAlertState covers every alert level with role-safe copy and thresholds', () => {
  const frozenSummary = deepFreeze(
    makeSummary({
      balance: 800,
      alert_state: { level: 'low', low_credit_level: 1000, negative_grace: 500 },
    }),
  );
  const low = walletAlertState(frozenSummary, null);
  assert.equal(low.level, 'low');
  assert.equal(low.threshold, 1000);
  assert.equal(low.negative_grace, 500);
  assert.equal(low.reached_grace_limit, false);
  assert.equal(low.tone, 'warning');
  assert.equal(
    low.copy.admin,
    `Low credit: ${RUPEE}800 is at or below the low-credit level ${RUPEE}1,000. Add credit with Record a top-up.`,
  );
  assert.equal(
    low.copy.manager,
    `Low credit: ${RUPEE}800 is at or below the low-credit level ${RUPEE}1,000. Ask an admin to add credit.`,
  );
  assert.equal(low.copy.viewer, low.copy.manager);
  assert.equal(
    low.copy.agent,
    `Low credit: ${RUPEE}800 is at or below the low-credit level ${RUPEE}1,000. Ask an owner or admin to add credit.`,
  );

  const oneDay = walletAlertState(
    makeSummary({ balance: 1200, days_of_credit_left: 1, alert_state: { level: 'one_day' } }),
  );
  assert.equal(oneDay.level, 'one_day');
  assert.equal(oneDay.tone, 'warning');
  for (const role of ALL_ROLES) {
    assert.equal(oneDay.copy[role], 'About one day of credit left at the recent spend.');
  }

  const zeroGrace = walletAlertState(
    makeSummary({
      balance: -100,
      alert_state: { level: 'zero', negative_grace: 500, reached_grace_limit: false },
    }),
  );
  assert.equal(zeroGrace.level, 'zero');
  assert.equal(zeroGrace.reached_grace_limit, false);
  for (const role of ALL_ROLES) {
    assert.ok(zeroGrace.copy[role].includes('Balance is at or below zero. Calls continue.'));
    assert.ok(
      zeroGrace.copy[role].includes(
        `Negative grace allows the balance to go down to ${MINUS}${RUPEE}500; alerts repeat.`,
      ),
    );
    assert.ok(!zeroGrace.copy[role].includes('reached the negative grace limit'));
  }

  const zeroNoGrace = walletAlertState(
    makeSummary({
      balance: 0,
      alert_state: { level: 'zero', negative_grace: null, reached_grace_limit: false },
    }),
  );
  assert.equal(zeroNoGrace.level, 'zero');
  assert.equal(zeroNoGrace.negative_grace, null);
  for (const role of ALL_ROLES) {
    assert.ok(
      zeroNoGrace.copy[role].includes(
        'No negative grace limit is set; alerts repeat while the balance is zero or negative.',
      ),
    );
  }

  const grace = walletAlertState(
    makeSummary({
      balance: -500,
      alert_state: { level: 'grace', negative_grace: 500, reached_grace_limit: true },
    }),
  );
  assert.equal(grace.level, 'grace');
  assert.equal(grace.reached_grace_limit, true);
  for (const role of ALL_ROLES) {
    assert.ok(grace.copy[role].includes('Balance is at or below zero. Calls continue.'));
    assert.ok(grace.copy[role].includes('The balance has reached the negative grace limit. Calls still continue.'));
  }

  const unset = walletAlertState(
    makeSummary({
      balance: 5000,
      days_of_credit_left: 50,
      alert_state: { level: 'unset', low_credit_level: null, negative_grace: null },
    }),
  );
  assert.equal(unset.level, 'unset');
  assert.equal(unset.threshold, null);
  assert.equal(unset.tone, 'quiet');
  assert.equal(
    unset.copy.admin,
    'No low-credit level is set. Set one in Settings to turn on low-credit alerts.',
  );
  assert.equal(unset.copy.manager, unset.copy.admin);
  assert.equal(unset.copy.viewer, 'No credit alert at current settings.');
  assert.equal(unset.copy.agent, 'No credit alert at current settings.');

  const ok = walletAlertState(makeSummary({ balance: 5000, days_of_credit_left: 50 }));
  assert.equal(ok.level, 'ok');
  assert.equal(ok.tone, 'quiet');
  assert.equal(ok.threshold, 1000);
  for (const role of ALL_ROLES) {
    assert.equal(ok.copy[role], 'No credit alert at current settings.');
  }

  // Settings combine when alert_state is absent; thresholds are never invented.
  const fromSettings = walletAlertState(
    { balance: 800, days_of_credit_left: 8, average_daily_usage: { amount: 100, window_days: 7 } },
    { low_balance_amount: 1000, negative_grace: 500 },
  );
  assert.equal(fromSettings.level, 'low');
  assert.equal(fromSettings.threshold, 1000);
  assert.equal(fromSettings.negative_grace, 500);
  assert.equal(fromSettings.reached_grace_limit, false);

  const noThresholds = walletAlertState({ balance: 100, days_of_credit_left: null }, null);
  assert.equal(noThresholds.level, 'unset');
  assert.equal(noThresholds.threshold, null);
  assert.equal(noThresholds.negative_grace, null);

  const unsetNoSettings = walletAlertState({ balance: 5000, days_of_credit_left: 50 }, {});
  assert.equal(unsetNoSettings.level, 'unset');
  assert.equal(unsetNoSettings.threshold, null);

  const okFromSettings = walletAlertState(
    { balance: 5000, days_of_credit_left: 50 },
    { low_balance_amount: 1000, negative_grace: 500 },
  );
  assert.equal(okFromSettings.level, 'ok');

  const zeroFromSettings = walletAlertState({ balance: -100, days_of_credit_left: 0 }, { negative_grace: 500 });
  assert.equal(zeroFromSettings.level, 'zero');
  const graceFromSettings = walletAlertState(
    { balance: -500, days_of_credit_left: 0 },
    { negative_grace: 500 },
  );
  assert.equal(graceFromSettings.level, 'grace');
  assert.equal(graceFromSettings.reached_grace_limit, true);

  const empty = walletAlertState(null, null);
  assert.equal(empty.level, 'ok');
  assert.equal(empty.threshold, null);
  assert.equal(empty.reached_grace_limit, false);
});

test('formatDaysCredit renders each server days-left variation honestly', () => {
  const avg = { amount: 100, window_days: 7 };
  assert.equal(
    formatDaysCredit(16, { balance: 1600, average_daily_usage: avg }),
    'About 16 days of credit left at the recent spend.',
  );
  assert.equal(
    formatDaysCredit(1.5, { balance: 150, average_daily_usage: avg }),
    'About 1.5 days of credit left at the recent spend.',
  );
  assert.equal(
    formatDaysCredit(1, { balance: 100, average_daily_usage: avg }),
    'About 1 day of credit left at the recent spend.',
  );
  assert.equal(
    formatDaysCredit(0.5, { balance: 50, average_daily_usage: avg }),
    'Less than 1 day of credit left at the recent spend.',
  );
  assert.equal(
    formatDaysCredit(0.9, { balance: 90, average_daily_usage: avg }),
    'Less than 1 day of credit left at the recent spend.',
  );
  assert.equal(
    formatDaysCredit(0, { balance: 0, average_daily_usage: avg }),
    'Balance is zero or below — calls continue.',
  );
  assert.equal(
    formatDaysCredit(0, { balance: 0, average_daily_usage: null }),
    'No usage history yet — there is not enough recent usage to estimate days left.',
  );
  assert.equal(
    formatDaysCredit(5, { balance: -200, average_daily_usage: avg }),
    'Balance is zero or below — calls continue.',
  );
  assert.equal(
    formatDaysCredit(null, { balance: 500, average_daily_usage: avg }),
    'No usage history yet — there is not enough recent usage to estimate days left.',
  );
  assert.equal(
    formatDaysCredit(null, null),
    'No usage history yet — there is not enough recent usage to estimate days left.',
  );
  assert.equal(
    formatDaysCredit(0, { balance: 500, average_daily_usage: avg }),
    'Less than 1 day of credit left at the recent spend.',
  );
  assert.equal(
    formatDaysCredit(0, { balance: 0, average_daily_usage: { amount: 0, window_days: 7 } }),
    'No usage history yet — there is not enough recent usage to estimate days left.',
  );
});

// ---------------------------------------------------------------------------
// IST day grouping
// ---------------------------------------------------------------------------

const CALL_C1 = {
  id: 'c1',
  started_at: '2026-12-21T18:20:00.000Z',
  duration_sec: 185,
  billed_minutes: 4,
  charge: 12.34,
  direction: 'inbound',
  outcome: 'info_given',
  extra: 'must-not-copy',
};

test('groupUsageByIstDay groups by IST midnight/year boundaries, absolute debit and call joins', () => {
  const usage = deepFreeze([
    { id: 1, kind: 'usage', call_id: 'c1', amount: -12.34, created_at: '2026-12-21T18:29:00.000Z' },
    { id: 2, kind: 'usage', call_id: 'c1', amount: -0.66, created_at: '2026-12-21T18:29:30.000Z' },
    { id: 3, kind: 'usage', call_id: 'c2', amount: -50, created_at: '2026-12-21T18:30:00.000Z' },
    { id: 4, kind: 'usage', call_id: null, amount: -5, created_at: '2026-12-31T18:30:00.000Z' },
    { id: 5, kind: 'usage', call_id: 'missing', amount: '7.50', created_at: '2026-12-31T18:29:59.000Z' },
    { id: 6, kind: 'topup', call_id: 'c1', amount: 500, created_at: '2026-12-21T18:29:00.000Z' },
    { id: 7, kind: 'usage', amount: 'not-a-number', created_at: '2026-12-21T18:29:00.000Z' },
    { id: 8, kind: 'usage', amount: -1, created_at: 'not-a-date' },
    null,
    'bad-row',
  ]);
  const callsById = deepFreeze({ c1: CALL_C1 });
  const snapshot = JSON.stringify({ usage, callsById });

  const groups = groupUsageByIstDay(usage, callsById);
  assert.equal(JSON.stringify({ usage, callsById }), snapshot, 'inputs must not be mutated');
  assert.deepEqual(
    groups.map((g) => [g.date, g.label, g.total, g.count]),
    [
      ['2027-01-01', '1 Jan 2027', 5, 1],
      ['2026-12-31', '31 Dec 2026', 7.5, 1],
      ['2026-12-22', '22 Dec 2026', 50, 1],
      ['2026-12-21', '21 Dec 2026', 13, 2],
    ],
  );
  // Newest first: 2027-01-01 then 2026-12-31 then 2026-12-22 then 2026-12-21.
  assert.deepEqual(
    groups.map((g) => g.date),
    ['2027-01-01', '2026-12-31', '2026-12-22', '2026-12-21'],
  );

  const day21 = groups.find((g) => g.date === '2026-12-21');
  assert.deepEqual(day21.calls.map((c) => c.id), [2, 1], 'calls newest first within day');
  assert.equal(day21.calls[0].amount, 0.66);
  assert.equal(day21.calls[0].charge, 0.66);
  assert.equal(day21.calls[0].direction, 'inbound');
  assert.equal(day21.calls[0].started_at, '2026-12-21T18:20:00.000Z');
  assert.equal(day21.calls[0].duration_sec, 185);
  assert.equal(day21.calls[0].billed_minutes, 4);
  assert.equal(day21.calls[0].call_record_unavailable, false);
  assert.equal(day21.calls[0].call_details_unavailable, false);
  assert.equal('extra' in day21.calls[0].call, false);

  const dec22 = groups.find((g) => g.date === '2026-12-22');
  assert.equal(dec22.calls[0].call_id, 'c2');
  assert.equal(dec22.calls[0].call, null);
  assert.equal(dec22.calls[0].call_record_unavailable, false);
  assert.equal(dec22.calls[0].call_details_unavailable, true);

  const jan1 = groups.find((g) => g.date === '2027-01-01');
  assert.equal(jan1.calls[0].call_id, null);
  assert.equal(jan1.calls[0].call_record_unavailable, true);
  assert.equal(jan1.calls[0].call_details_unavailable, false);

  const dec31 = groups.find((g) => g.date === '2026-12-31');
  assert.equal(dec31.calls[0].call_id, 'missing');
  assert.equal(dec31.calls[0].call_details_unavailable, true);
  assert.equal(dec31.calls[0].amount, 7.5);

  // Map lookups work too and non-array usage returns [].
  const mapGroups = groupUsageByIstDay(
    [{ id: 9, kind: 'usage', call_id: 'c1', amount: -10, created_at: '2026-12-21T18:30:00.000Z' }],
    new Map([['c1', CALL_C1]]),
  );
  assert.equal(mapGroups[0].calls[0].call.id, 'c1');
  assert.deepEqual(groupUsageByIstDay(null, {}), []);
  assert.deepEqual(groupUsageByIstDay('bad', null), []);
});

// ---------------------------------------------------------------------------
// Credit view model
// ---------------------------------------------------------------------------

function makeViewModelFixtures() {
  const summary = {
    ok: true,
    balance: 1600,
    currency: 'INR',
    rate_in_force: {
      client_rate_per_min: '4.25',
      increment_sec: 60,
      effective_from: '2026-12-01',
    },
    days_of_credit_left: 16,
    average_daily_usage: { amount: 100, window_days: 7 },
    alert_state: {
      level: 'ok',
      low_credit_level: 1000,
      negative_grace: 500,
      reached_grace_limit: false,
    },
  };
  const entries = [
    { id: 1, kind: 'usage', amount: -12.34, call_id: 'c1', created_at: '2026-12-21T10:00:00.000Z' },
    { id: 2, kind: 'usage', amount: -7.66, call_id: null, created_at: '2026-12-20T10:00:00.000Z' },
    {
      id: 3,
      kind: 'topup',
      amount: 2000,
      gst_amount: 360,
      reference: '  UTR-1  ',
      note: '  First top-up  ',
      call_id: null,
      created_by: 'p1',
      created_at: '2026-12-19T10:00:00.000Z',
    },
    {
      id: 4,
      kind: 'adjustment',
      amount: -50,
      gst_amount: 0,
      reference: ' ADJ-1 ',
      note: ' Adjustment ',
      created_by: 'p2',
      created_at: '2026-12-18T10:00:00.000Z',
    },
    {
      id: 5,
      kind: 'refund',
      amount: 25,
      gst_amount: 0,
      reference: ' REF-1 ',
      note: null,
      created_by: 'missing',
      created_at: '2026-12-17T10:00:00.000Z',
    },
    { id: 6, kind: 'unknown', amount: 1, created_at: '2026-12-21T10:00:00.000Z' },
    { id: 7, kind: 'topup', amount: 'bad', created_at: '2026-12-21T10:00:00.000Z' },
    { id: 8, kind: 'usage', amount: -1, created_at: 'bad-date' },
    null,
    'bad-row',
  ];
  const callsById = { c1: CALL_C1 };
  const profilesById = {
    p1: { id: 'p1', full_name: '  Synthetic Admin  ', role: 'admin' },
    p2: { id: 'p2', full_name: 'Synthetic Manager', role: 'manager' },
  };
  const settings = { low_balance_amount: 1000, negative_grace: 500 };
  return { summary, entries, callsById, profilesById, settings };
}

test('buildCreditViewModel groups days, limits top-ups/adjustments/usage and joins names', () => {
  const fixtures = makeViewModelFixtures();
  const frozenInput = deepFreeze({
    ...fixtures,
    entries: JSON.parse(JSON.stringify(fixtures.entries)),
    role: 'admin',
  });
  const snapshot = JSON.stringify(frozenInput);
  const view = buildCreditViewModel(frozenInput);
  assert.equal(JSON.stringify(frozenInput), snapshot, 'view model must not mutate input');

  assert.equal(view.role, 'admin');
  assert.equal(view.summary.balance, 1600);
  assert.equal(view.summary.currency, 'INR');
  assert.equal(view.summary.rate_in_force.client_rate_per_min, 4.25);
  assert.equal(view.summary.days_of_credit_left, 16);
  assert.equal(view.summary.alert_state.level, 'ok');
  assert.equal(view.alert.level, 'ok');
  assert.deepEqual(view.charges_by_day.map((g) => g.date), ['2026-12-21', '2026-12-20']);
  assert.equal(view.charges_by_day[0].total, 12.34);
  assert.equal(view.charges_by_day[1].total, 7.66);
  assert.equal(view.charges_by_day[1].calls[0].call_record_unavailable, true);
  assert.equal(view.per_call_charges.length, 2);
  assert.equal(view.per_call_charges[0].id, 1);
  assert.equal(view.topups.length, 1);
  assert.equal(view.topups[0].reference, 'UTR-1');
  assert.equal(view.topups[0].note, 'First top-up');
  assert.equal(view.topups[0].recorded_by_name, 'Synthetic Admin');
  assert.equal(view.topups[0].gst_amount, 360);
  assert.deepEqual(view.adjustments.map((a) => a.kind), ['adjustment', 'refund']);
  assert.equal(view.adjustments[0].recorded_by_name, 'Synthetic Manager');
  assert.equal(view.adjustments[1].recorded_by_name, null);
  assert.equal(view.has_adjustments, true);
  assert.equal(view.counts.days, 2);
  assert.equal(view.counts.usage, 2);
  assert.equal(view.counts.topups, 1);
  assert.equal(view.counts.adjustments, 2);
  assert.deepEqual(view.capabilities, {
    record_topup: true,
    see_alerts: true,
    see_guard: true,
    see_ledger: true,
  });

  const serialised = JSON.stringify(view);
  for (const forbidden of ['provider_cost', 'provider_margin', 'extra', 'must-not-copy']) {
    assert.ok(!serialised.includes(forbidden), `view model must not leak ${forbidden}`);
  }

  // Top-ups latest 50, adjustments/refunds latest 20, usage latest 50 sorted newest first.
  const manyEntries = [];
  for (let i = 1; i <= 55; i += 1) {
    manyEntries.push({
      id: i,
      kind: 'topup',
      amount: i,
      gst_amount: 0,
      reference: `R-${i}`,
      note: '',
      created_by: 'p1',
      created_at: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString(),
    });
    manyEntries.push({
      id: 1000 + i,
      kind: i % 2 === 0 ? 'adjustment' : 'refund',
      amount: i,
      created_at: new Date(Date.UTC(2026, 0, 1, 1, i)).toISOString(),
    });
    manyEntries.push({
      id: 2000 + i,
      kind: 'usage',
      amount: -i,
      call_id: null,
      created_at: new Date(Date.UTC(2026, 0, 1, 2, i)).toISOString(),
    });
  }
  const limited = buildCreditViewModel({
    summary: fixtures.summary,
    entries: manyEntries,
    callsById: {},
    profilesById: fixtures.profilesById,
    settings: null,
    role: 'admin',
  });
  assert.equal(limited.topups.length, 50);
  assert.equal(limited.topups[0].id, 55);
  assert.equal(limited.topups[49].id, 6);
  assert.equal(limited.adjustments.length, 20);
  assert.equal(limited.adjustments[0].id, 1055);
  assert.equal(limited.adjustments[19].id, 1036);
  assert.equal(limited.per_call_charges.length, 50);
  assert.equal(limited.per_call_charges[0].id, 2055);
  assert.equal(limited.per_call_charges[49].id, 2006);
  assert.equal(limited.counts.usage, 55);
});

test('buildCreditViewModel applies role filtering and tolerant defaults', () => {
  const fixtures = makeViewModelFixtures();

  const manager = buildCreditViewModel({ ...fixtures, role: 'manager' });
  assert.equal(manager.role, 'manager');
  assert.equal(manager.topups.length, 1);
  assert.equal(manager.capabilities.record_topup, false);
  assert.equal(manager.capabilities.see_alerts, true);
  assert.equal(manager.capabilities.see_guard, true);
  assert.equal(manager.capabilities.see_ledger, true);

  const viewer = buildCreditViewModel({
    ...fixtures,
    settings: { low_balance_amount: 5000, negative_grace: 500 },
    role: 'viewer',
  });
  assert.equal(viewer.role, 'viewer');
  assert.equal(viewer.topups.length, 1);
  assert.equal(viewer.charges_by_day.length, 2);
  assert.equal(viewer.capabilities.record_topup, false);
  assert.equal(viewer.capabilities.see_alerts, false);
  assert.equal(viewer.capabilities.see_guard, false);
  assert.equal(viewer.capabilities.see_ledger, true);
  assert.equal(viewer.alert.level, 'ok', 'viewer alert state does not use restricted settings');

  const agent = buildCreditViewModel({ ...fixtures, role: 'agent' });
  assert.equal(agent.role, 'agent');
  assert.deepEqual(agent.charges_by_day, []);
  assert.deepEqual(agent.per_call_charges, []);
  assert.deepEqual(agent.topups, []);
  assert.deepEqual(agent.adjustments, []);
  assert.equal(agent.has_adjustments, false);
  assert.deepEqual(agent.counts, { days: 0, usage: 0, topups: 0, adjustments: 0 });
  assert.deepEqual(agent.capabilities, {
    record_topup: false,
    see_alerts: false,
    see_guard: false,
    see_ledger: false,
  });
  assert.equal(agent.summary.balance, 1600);

  const invalidRole = buildCreditViewModel({ ...fixtures, role: 'owner' });
  assert.equal(invalidRole.role, null);
  assert.deepEqual(invalidRole.topups, []);
  assert.equal(invalidRole.summary.balance, 1600);
  assert.equal(invalidRole.capabilities.see_ledger, false);

  const withoutRole = buildCreditViewModel({ ...fixtures });
  assert.equal(withoutRole.role, null);
  assert.equal(withoutRole.topups.length, 1);
  assert.equal(withoutRole.capabilities.see_ledger, true);

  const noAdjustments = buildCreditViewModel({
    summary: fixtures.summary,
    entries: fixtures.entries.filter((e) => e && e.kind !== 'adjustment' && e.kind !== 'refund'),
    callsById: fixtures.callsById,
    profilesById: fixtures.profilesById,
    settings: fixtures.settings,
    role: 'admin',
  });
  assert.deepEqual(noAdjustments.adjustments, []);
  assert.equal(noAdjustments.has_adjustments, false);

  const empty = buildCreditViewModel(null);
  assert.equal(empty.role, null);
  assert.deepEqual(empty.charges_by_day, []);
  assert.deepEqual(empty.topups, []);
  assert.equal(empty.summary.balance, null);
  assert.equal(empty.capabilities.record_topup, false);
});

test('buildCreditViewModel normalises malformed summary fields and Map lookups', () => {
  const view = buildCreditViewModel({
    summary: {
      ok: true,
      balance: '500',
      currency: 'USD',
      rate_in_force: { client_rate_per_min: 'bad', increment_sec: 60, effective_from: '2026-12-01' },
      days_of_credit_left: '10',
      average_daily_usage: { amount: 'bad', window_days: 7 },
      alert_state: { level: 'unknown', low_credit_level: '1000', negative_grace: null, reached_grace_limit: 'no' },
    },
    entries: [
      {
        id: 1,
        kind: 'usage',
        amount: -10,
        call_id: 'c1',
        created_at: '2026-12-21T10:00:00.000Z',
      },
    ],
    callsById: new Map([['c1', CALL_C1]]),
    profilesById: new Map([['p1', { id: 'p1', full_name: 'Map Admin' }]]),
    settings: null,
    role: 'admin',
  });
  assert.equal(view.summary.balance, 500);
  assert.equal(view.summary.rate_in_force, null);
  assert.equal(view.summary.days_of_credit_left, 10);
  assert.equal(view.summary.average_daily_usage, null);
  assert.equal(view.charges_by_day[0].calls[0].call.id, 'c1');
  assert.equal(view.summary.alert_state.level, 'low');
  assert.equal(view.summary.alert_state.low_credit_level, 1000);
});

// ---------------------------------------------------------------------------
// Static purity
// ---------------------------------------------------------------------------

test('format.mjs and credit.mjs stay dependency-free with no provider cost or margin fields', () => {
  const format = read('src/lib/format.mjs');
  const credit = read('src/lib/credit.mjs');

  assert.ok(!/^\s*import\s/m.test(format), 'format.mjs must not import anything');
  const creditImports = [
    ...credit.matchAll(/^\s*import\s+.*?from\s+['"]([^'"]+)['"]/gm),
  ].map((m) => m[1]);
  assert.deepEqual(creditImports, ['./format.mjs'], 'credit.mjs only imports pure local format');

  for (const [name, source] of [
    ['format.mjs', format],
    ['credit.mjs', credit],
  ]) {
    for (const forbidden of [
      'react',
      'next/',
      'node:',
      'process.env',
      'Deno',
      'console.',
      'localStorage',
      'sessionStorage',
      'fetch(',
      'http://',
      'https://',
      'window.',
      'document.',
      '@supabase',
      'provider_cost',
      'provider_margin',
      'provider cost',
      'provider margin',
    ]) {
      assert.ok(!source.includes(forbidden), `${name} must not contain ${forbidden}`);
    }
    assert.ok(!/\bcost\b/i.test(source), `${name} must not mention cost fields`);
    assert.ok(!/\bmargin\b/i.test(source), `${name} must not mention margin fields`);
  }
});

test('credit rule constants match the UI contract', () => {
  assert.equal(HOLD_TO_CONFIRM_MS, 1500);
  assert.equal(TOAST_MS, 6000);
});

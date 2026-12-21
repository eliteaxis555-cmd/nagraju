// Zero-dependency boundary tests for Phase 8 pure helpers (format.mjs, credit.mjs).
// Run with: node --test tests/phase8-ui-helpers.test.mjs
// Only Node builtins and the pure local modules under test are imported; no
// network, database, env-file reads or installed packages are required.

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
const DASH = '\u2014';
const ALL_ROLES = ['admin', 'manager', 'agent', 'viewer'];

function deepFreeze(value) {
  if (value === null || typeof value !== 'object') return value;
  for (const key of Object.keys(value)) deepFreeze(value[key]);
  return Object.freeze(value);
}

// ---------------------------------------------------------------------------
// format.mjs boundaries
// ---------------------------------------------------------------------------

test('formatRupees covers zero, Indian grouping, paise, negatives and invalid values', () => {
  assert.equal(formatRupees(0), `${RUPEE}0`);
  assert.equal(formatRupees(-0), `${RUPEE}0`);
  assert.equal(formatRupees(0.004), `${RUPEE}0`);
  assert.equal(formatRupees(0.005), `${RUPEE}0.01`);
  assert.equal(formatRupees(1), `${RUPEE}1`);
  assert.equal(formatRupees(999), `${RUPEE}999`);
  assert.equal(formatRupees(1000), `${RUPEE}1,000`);
  assert.equal(formatRupees(100000), `${RUPEE}1,00,000`);
  assert.equal(formatRupees(104000), `${RUPEE}1,04,000`);
  assert.equal(formatRupees(1234.5), `${RUPEE}1,234.50`);
  assert.equal(formatRupees(1234.56), `${RUPEE}1,234.56`);
  assert.equal(formatRupees(9999999), `${RUPEE}99,99,999`);
  assert.equal(formatRupees(10000000), `${RUPEE}1,00,00,000`);
  assert.equal(formatRupees(-1200), `${MINUS}${RUPEE}1,200`);
  assert.equal(formatRupees(-1.25), `${MINUS}${RUPEE}1.25`);
  assert.equal(formatRupees('1500.5'), `${RUPEE}1,500.50`);
  for (const invalid of [null, undefined, '', '   ', 'abc', Number.NaN, Infinity, -Infinity, {}, []]) {
    assert.equal(formatRupees(invalid), DASH, String(invalid));
  }
});

test('formatDateTime renders IST across midnight, year and month boundaries', () => {
  assert.equal(formatDateTime('2026-12-21T10:40:00.000Z'), '21 Dec 2026, 4:10 PM');
  assert.equal(formatDateTime('2026-12-21T18:29:00.000Z'), '21 Dec 2026, 11:59 PM');
  assert.equal(formatDateTime('2026-12-21T18:30:00.000Z'), '22 Dec 2026, 12:00 AM');
  assert.equal(formatDateTime('2026-12-31T18:30:00.000Z'), '1 Jan 2027, 12:00 AM');
  assert.equal(formatDateTime('2026-12-21T06:30:00.000Z'), '21 Dec 2026, 12:00 PM');
  assert.equal(formatDateTime('2026-12-21T05:05:00.000Z'), '21 Dec 2026, 10:35 AM');
  assert.equal(formatDateTime(new Date('2026-12-21T10:40:00.000Z')), '21 Dec 2026, 4:10 PM');
  for (const invalid of [null, undefined, '', 'not-a-date', Number.NaN]) {
    assert.equal(formatDateTime(invalid), DASH);
  }
});

test('formatRelativeTime is deterministic with injected now and handles invalid inputs', () => {
  const now = new Date('2026-12-21T10:40:00.000Z');
  assert.equal(formatRelativeTime('2026-12-21T10:40:00.000Z', now), 'just now');
  assert.equal(formatRelativeTime('2026-12-21T10:45:00.000Z', now), 'just now');
  assert.equal(formatRelativeTime('2026-12-21T10:39:30.000Z', now), 'just now');
  assert.equal(formatRelativeTime('2026-12-21T10:39:00.000Z', now), '1 min ago');
  assert.equal(formatRelativeTime('2026-12-21T10:28:00.000Z', now), '12 min ago');
  assert.equal(formatRelativeTime('2026-12-21T09:41:00.000Z', now), '59 min ago');
  assert.equal(formatRelativeTime('2026-12-21T09:40:00.000Z', now), '1 hr ago');
  assert.equal(formatRelativeTime('2026-12-20T11:40:00.000Z', now), '23 hr ago');
  assert.equal(formatRelativeTime('2026-12-20T10:40:00.000Z', now), '1 day ago');
  assert.equal(formatRelativeTime('2026-12-19T10:40:00.000Z', now), '2 days ago');
  for (const invalid of [null, undefined, '', 'nope']) {
    assert.equal(formatRelativeTime(invalid, now), DASH);
  }
  assert.equal(formatRelativeTime('2026-12-21T10:28:00.000Z', 'bad-now'), DASH);
});

test('formatDuration, formatRequestNumber, formatShare and formatCount handle boundaries', () => {
  assert.equal(formatDuration(0), '0 min 00 s');
  assert.equal(formatDuration(45), '0 min 45 s');
  assert.equal(formatDuration(185), '3 min 05 s');
  assert.equal(formatDuration(3600), '60 min 00 s');
  assert.equal(formatDuration(185.4), '3 min 05 s');
  assert.equal(formatDuration('45'), '0 min 45 s');
  for (const invalid of [-1, null, undefined, 'abc', Infinity]) {
    assert.equal(formatDuration(invalid), DASH, String(invalid));
  }

  assert.equal(formatRequestNumber(0), 'T-0000');
  assert.equal(formatRequestNumber(42), 'T-0042');
  assert.equal(formatRequestNumber('T-42'), 'T-0042');
  assert.equal(formatRequestNumber('t-0007'), 'T-0007');
  assert.equal(formatRequestNumber(12345), 'T-12345');
  for (const invalid of [null, undefined, 'abc', -1, 1.5, {}]) {
    assert.equal(formatRequestNumber(invalid), DASH, String(invalid));
  }

  assert.equal(formatShare(0, 10), '0.0%');
  assert.equal(formatShare(1, 4), '25.0%');
  assert.equal(formatShare(1, 3), '33.3%');
  assert.equal(formatShare(2, 3), '66.7%');
  assert.equal(formatShare(10, 10), '100.0%');
  assert.equal(formatShare('1', '4'), '25.0%');
  for (const [count, total] of [
    [1, 0],
    [0, 0],
    [-1, 4],
    [null, 4],
    ['x', 4],
    [1, null],
  ]) {
    assert.equal(formatShare(count, total), DASH);
  }

  assert.equal(formatCount(0, 'call'), '0 calls');
  assert.equal(formatCount(1, 'call'), '1 call');
  assert.equal(formatCount(3, 'call'), '3 calls');
  assert.equal(formatCount(1, 'day'), '1 day');
  assert.equal(formatCount(2.4, 'day'), '2.4 days');
  assert.equal(formatCount(1, 'entry', 'entries'), '1 entry');
  assert.equal(formatCount(2, 'entry', 'entries'), '2 entries');
  assert.equal(formatCount(5, ''), '5');
  assert.equal(formatCount(null, 'call'), DASH);
  assert.equal(IST_TIME_ZONE, 'Asia/Kolkata');
});

// ---------------------------------------------------------------------------
// credit.mjs role helpers
// ---------------------------------------------------------------------------

test('role modes and capability helpers match the Credit role matrix', () => {
  for (const role of ALL_ROLES) {
    assert.equal(creditViewMode(role), role);
  }
  for (const role of ['admin', 'manager', 'viewer']) {
    assert.equal(canSeeCreditLedger(role), true, role);
  }
  assert.equal(canSeeCreditLedger('agent'), false);
  for (const bad of ['Admin', 'owner', '', null, undefined, 1, {}]) {
    assert.equal(creditViewMode(bad), null, String(bad));
  }
  assert.equal(canRecordTopup('admin'), true);
  for (const bad of ['manager', 'agent', 'viewer', 'owner', '', null, undefined]) {
    assert.equal(canRecordTopup(bad), false, String(bad));
  }
  for (const role of ['admin', 'manager']) {
    assert.equal(canSeeCreditAlerts(role), true);
    assert.equal(canSeeCreditGuard(role), true);
  }
  for (const role of ['agent', 'viewer', 'owner', '', null, undefined]) {
    assert.equal(canSeeCreditAlerts(role), false, String(role));
    assert.equal(canSeeCreditGuard(role), false, String(role));
  }
  for (const role of ['agent', 'owner', '', null, undefined]) {
    assert.equal(canSeeCreditLedger(role), false, String(role));
  }
  assert.equal(HOLD_TO_CONFIRM_MS, 1500);
  assert.equal(TOAST_MS, 6000);
});

// ---------------------------------------------------------------------------
// Top-up validation, body, idempotency, consequence and error mapping
// ---------------------------------------------------------------------------

test('validateTopupForm enforces bounds, 2 decimals, GST <= amount, reference and note limits', () => {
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
  assert.equal(JSON.stringify(input), snapshot, 'input must not be mutated');

  assert.equal(validateTopupForm({ amount: 0.01, gst_amount: 0, reference: 'R1', note: '' }).ok, true);
  assert.equal(validateTopupForm({ amount: 5, gst_amount: 0, reference: 'R1', note: '   ' }).value.note, null);
  assert.equal(validateTopupForm({ amount: 9999999, gst_amount: 9999999, reference: 'x'.repeat(120), note: 'n'.repeat(500) }).ok, true);

  const invalidAmounts = ['', 0, -1, 9999999.01, 1.234, 1.005, 'abc', null, undefined, Number.NaN];
  for (const amount of invalidAmounts) {
    const result = validateTopupForm({ amount, gst_amount: 0, reference: 'R1' });
    assert.equal(result.ok, false, `amount ${String(amount)}`);
    assert.ok(result.errors.amount);
    assert.equal(result.value, null);
    assert.equal(result.summary, 'Check the amount, GST and reference and try again.');
  }
  for (const gst of ['', -1, 1000.01, 18.001, 'abc', null]) {
    const result = validateTopupForm({ amount: 1000, gst_amount: gst, reference: 'R1' });
    assert.equal(result.ok, false, `gst ${String(gst)}`);
    assert.ok(result.errors.gst_amount);
  }
  for (const reference of ['', '   ', 'x'.repeat(121), 42, undefined]) {
    const result = validateTopupForm({ amount: 1000, gst_amount: 0, reference });
    assert.equal(result.ok, false, `reference ${String(reference)}`);
    assert.ok(result.errors.reference);
  }
  for (const note of ['n'.repeat(501), { text: 'x' }, 42]) {
    const result = validateTopupForm({ amount: 1000, gst_amount: 0, reference: 'R1', note });
    assert.equal(result.ok, false);
    assert.ok(result.errors.note);
  }
  assert.equal(validateTopupForm(null).ok, false);
  assert.equal(validateTopupForm('bad').ok, false);
});

test('buildWalletTopupBody emits exact keys and rejects bad input or short keys', () => {
  const value = deepFreeze({ amount: 1000, gst_amount: 180, reference: '  UTR-123  ', note: '  Note  ' });
  const body = buildWalletTopupBody(value, '  idem-p8-0001  ');
  assert.deepEqual(body, {
    amount: 1000,
    gst_amount: 180,
    reference: 'UTR-123',
    note: 'Note',
    idempotency_key: 'idem-p8-0001',
  });
  assert.deepEqual(Object.keys(body), ['amount', 'gst_amount', 'reference', 'note', 'idempotency_key']);
  assert.equal(value.reference, '  UTR-123  ', 'input must not be mutated');

  assert.deepEqual(buildWalletTopupBody({ amount: '5', gst_amount: '0', reference: ' R1 ', note: '   ' }, 'idem-p8-0002'), {
    amount: 5,
    gst_amount: 0,
    reference: 'R1',
    note: null,
    idempotency_key: 'idem-p8-0002',
  });
  const wrapped = buildWalletTopupBody(
    { ok: true, value: { amount: 5, gst_amount: 0, reference: 'R1', note: null } },
    'idem-p8-0003',
  );
  assert.deepEqual(wrapped, { amount: 5, gst_amount: 0, reference: 'R1', note: null, idempotency_key: 'idem-p8-0003' });
  const extra = buildWalletTopupBody(
    { amount: 5, gst_amount: 0, reference: 'R1', note: null, kind: 'topup', created_by: 'x', call_id: 'y' },
    'idem-p8-0004',
  );
  assert.deepEqual(Object.keys(extra).sort(), ['amount', 'gst_amount', 'idempotency_key', 'note', 'reference']);

  for (const [badValue, key] of [
    [{ amount: 0, gst_amount: 0, reference: 'R1' }, 'idem-p8-0001'],
    [{ amount: 5, gst_amount: 6, reference: 'R1' }, 'idem-p8-0001'],
    [{ amount: 5, gst_amount: 0, reference: '   ' }, 'idem-p8-0001'],
    [{ amount: 5, gst_amount: 0, reference: 'R1' }, 'short'],
    [{ amount: 5, gst_amount: 0, reference: 'R1' }, 'has space'],
    [{ amount: 5, gst_amount: 0, reference: 'R1' }, 'x'.repeat(101)],
    [{ amount: 5, gst_amount: 0, reference: 'R1' }, null],
    [null, 'idem-p8-0001'],
  ]) {
    assert.equal(buildWalletTopupBody(badValue, key), null);
  }
});

test('generateIdempotencyKey uses injected sources, crypto and safe fallback shapes', () => {
  assert.equal(generateIdempotencyKey(() => 'idem-fixed-0001'), 'idem-fixed-0001');
  assert.equal(generateIdempotencyKey(() => '  idem-fixed-0001  '), 'idem-fixed-0001');
  assert.equal(
    generateIdempotencyKey({ randomUUID: () => '123e4567-e89b-12d3-a456-426614174000' }),
    '123e4567-e89b-12d3-a456-426614174000',
  );
  const numeric = generateIdempotencyKey(() => 0.5);
  assert.match(numeric, /^[A-Za-z0-9._:-]{8,100}$/);
  assert.equal(generateIdempotencyKey(() => 0.5), numeric);
  for (const source of [undefined, () => 'short', () => '', () => Number.NaN]) {
    const key = generateIdempotencyKey(source);
    assert.equal(typeof key, 'string');
    assert.match(key, /^[A-Za-z0-9._:-]{8,100}$/);
  }
});

test('buildTopupConsequence rounds the new balance and rejects invalid form/balance', () => {
  const form = deepFreeze({ amount: 1000, gst_amount: 180 });
  const consequence = buildTopupConsequence(form, 500.5);
  assert.equal(consequence.newBalance, 1500.5);
  assert.equal(
    consequence.sentence,
    `Record a top-up of ${RUPEE}1,000? GST ${RUPEE}180 is recorded and invoiced outside the dashboard; it is not added to the credit balance. The new balance will be ${RUPEE}1,500.50. Top-up entries cannot be edited or deleted.`,
  );
  assert.equal(consequence.sentence.includes('GST is recorded on the top-up entry'), false);
  assert.equal(buildTopupConsequence({ amount: 0.2, gst_amount: 0 }, 0.1).newBalance, 0.3);
  assert.equal(buildTopupConsequence({ amount: 250, gst_amount: 45 }, 100).newBalance, 350);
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

test('mapWalletError maps every known code to safe copy and never echoes raw codes', () => {
  assert.equal(mapWalletError('forbidden'), 'Only admins can record a top-up.');
  assert.equal(mapWalletError('forbidden_actor'), 'Only admins can record a top-up.');
  for (const code of ['invalid_payload', 'invalid_request', 'invalid_reference', 'invalid_amount']) {
    assert.equal(mapWalletError(code), 'Check the amount, GST and reference and try again.');
  }
  const network = mapWalletError('network_error');
  assert.match(network, /^We couldn’t save that\. Check your connection and try again\./);
  assert.ok(network.includes('Refresh the charges and top-ups before trying again'));
  assert.ok(network.includes('If it keeps happening, call support.'));
  for (const unknown of [null, undefined, 'raw_db_error_xyz', { error: 'x' }, 42]) {
    const copy = mapWalletError(unknown);
    assert.equal(copy, 'We couldn’t save that. Try again.');
    assert.equal(copy.includes('raw_db_error_xyz'), false);
  }
});

// ---------------------------------------------------------------------------
// Alert states, days-of-credit copy and IST grouping
// ---------------------------------------------------------------------------

function summaryFixture(overrides = {}) {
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

test('walletAlertState covers low, one_day, zero, grace, reached, unset and ok levels', () => {
  const low = walletAlertState(
    deepFreeze(summaryFixture({ balance: 800, alert_state: { level: 'low', low_credit_level: 1000 } })),
    null,
  );
  assert.equal(low.level, 'low');
  assert.equal(low.tone, 'warning');
  assert.equal(low.threshold, 1000);
  assert.equal(low.copy.admin, `Low credit: ${RUPEE}800 is at or below the low-credit level ${RUPEE}1,000. Add credit with Record a top-up.`);
  assert.equal(low.copy.manager, `Low credit: ${RUPEE}800 is at or below the low-credit level ${RUPEE}1,000. Ask an admin to add credit.`);
  assert.equal(low.copy.viewer, low.copy.manager);
  assert.equal(low.copy.agent, `Low credit: ${RUPEE}800 is at or below the low-credit level ${RUPEE}1,000. Ask an owner or admin to add credit.`);

  const oneDay = walletAlertState(summaryFixture({ balance: 1200, days_of_credit_left: 1, alert_state: { level: 'one_day' } }));
  assert.equal(oneDay.level, 'one_day');
  assert.equal(oneDay.tone, 'warning');
  for (const role of ALL_ROLES) {
    assert.equal(oneDay.copy[role], 'About one day of credit left at the recent spend.');
  }

  const zeroGrace = walletAlertState(
    summaryFixture({ balance: -100, alert_state: { level: 'zero', negative_grace: 500, reached_grace_limit: false } }),
  );
  assert.equal(zeroGrace.level, 'zero');
  for (const role of ALL_ROLES) {
    assert.ok(zeroGrace.copy[role].includes('Balance is at or below zero. Calls continue.'));
    assert.ok(zeroGrace.copy[role].includes(`Negative grace allows the balance to go down to ${MINUS}${RUPEE}500; alerts repeat.`));
  }

  const zeroNoGrace = walletAlertState(
    summaryFixture({ balance: 0, alert_state: { level: 'zero', negative_grace: null, reached_grace_limit: false } }),
  );
  assert.equal(
    zeroNoGrace.copy.admin.includes('No negative grace limit is set; alerts repeat while the balance is zero or negative.'),
    true,
  );

  const grace = walletAlertState(
    summaryFixture({ balance: -500, alert_state: { level: 'grace', negative_grace: 500, reached_grace_limit: true } }),
  );
  assert.equal(grace.level, 'grace');
  assert.equal(grace.reached_grace_limit, true);
  assert.ok(grace.copy.manager.includes('The balance has reached the negative grace limit. Calls still continue.'));

  const unset = walletAlertState(
    summaryFixture({ balance: 5000, days_of_credit_left: 50, alert_state: { level: 'unset', low_credit_level: null, negative_grace: null } }),
  );
  assert.equal(unset.level, 'unset');
  assert.equal(unset.tone, 'quiet');
  assert.equal(unset.threshold, null);
  assert.equal(unset.copy.admin, 'No low-credit level is set. Set one in Settings to turn on low-credit alerts.');
  assert.equal(unset.copy.manager, unset.copy.admin);
  assert.equal(unset.copy.viewer, 'No credit alert at current settings.');
  assert.equal(unset.copy.agent, 'No credit alert at current settings.');

  const ok = walletAlertState(summaryFixture({ balance: 5000, days_of_credit_left: 50 }));
  assert.equal(ok.level, 'ok');
  assert.equal(ok.tone, 'quiet');
  for (const role of ALL_ROLES) assert.equal(ok.copy[role], 'No credit alert at current settings.');

  // Fallback to settings when alert_state fields are absent.
  const fromSettings = walletAlertState(
    { balance: 800, days_of_credit_left: 8, average_daily_usage: { amount: 100, window_days: 7 } },
    { low_balance_amount: 1000, negative_grace: 500 },
  );
  assert.equal(fromSettings.level, 'low');
  assert.equal(walletAlertState({ balance: 5000, days_of_credit_left: 50 }, {}).level, 'unset');
  assert.equal(walletAlertState({ balance: -100, days_of_credit_left: 0 }, { negative_grace: 500 }).level, 'zero');
  assert.equal(walletAlertState({ balance: -500, days_of_credit_left: 0 }, { negative_grace: 500 }).level, 'grace');
  const empty = walletAlertState(null, null);
  assert.equal(empty.level, 'ok');
  assert.equal(empty.threshold, null);
  assert.equal(empty.reached_grace_limit, false);
});

test('formatDaysCredit renders each server days-left variation honestly', () => {
  const avg = { amount: 100, window_days: 7 };
  assert.equal(formatDaysCredit(16, { balance: 1600, average_daily_usage: avg }), 'About 16 days of credit left at the recent spend.');
  assert.equal(formatDaysCredit(1.5, { balance: 150, average_daily_usage: avg }), 'About 1.5 days of credit left at the recent spend.');
  assert.equal(formatDaysCredit(1, { balance: 100, average_daily_usage: avg }), 'About 1 day of credit left at the recent spend.');
  assert.equal(formatDaysCredit(0.5, { balance: 50, average_daily_usage: avg }), 'Less than 1 day of credit left at the recent spend.');
  assert.equal(formatDaysCredit(0, { balance: 0, average_daily_usage: avg }), 'Balance is zero or below — calls continue.');
  assert.equal(
    formatDaysCredit(0, { balance: 0, average_daily_usage: null }),
    'No usage history yet — there is not enough recent usage to estimate days left.',
  );
  assert.equal(formatDaysCredit(5, { balance: -200, average_daily_usage: avg }), 'Balance is zero or below — calls continue.');
  assert.equal(
    formatDaysCredit(null, { balance: 500, average_daily_usage: avg }),
    'No usage history yet — there is not enough recent usage to estimate days left.',
  );
  assert.equal(formatDaysCredit(0, { balance: 500, average_daily_usage: avg }), 'Less than 1 day of credit left at the recent spend.');
});

const CALL_FIXTURE = Object.freeze({
  id: 'c1',
  started_at: '2026-12-21T18:20:00.000Z',
  duration_sec: 185,
  billed_minutes: 4,
  charge: 12.34,
  direction: 'inbound',
  outcome: 'info_given',
  extra: 'must-not-copy',
});

test('groupUsageByIstDay groups across IST midnight/year, absolute debits and call joins', () => {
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
  const callsById = deepFreeze({ c1: CALL_FIXTURE });
  const snapshot = JSON.stringify({ usage, callsById });
  const groups = groupUsageByIstDay(usage, callsById);
  assert.equal(JSON.stringify({ usage, callsById }), snapshot, 'inputs must not be mutated');
  assert.deepEqual(groups.map((g) => g.date), ['2027-01-01', '2026-12-31', '2026-12-22', '2026-12-21']);
  assert.deepEqual(
    groups.map((g) => [g.label, g.total, g.count]),
    [
      ['1 Jan 2027', 5, 1],
      ['31 Dec 2026', 7.5, 1],
      ['22 Dec 2026', 50, 1],
      ['21 Dec 2026', 13, 2],
    ],
  );
  const day21 = groups.find((g) => g.date === '2026-12-21');
  assert.deepEqual(day21.calls.map((c) => c.id), [2, 1]);
  assert.equal(day21.calls[0].amount, 0.66);
  assert.equal(day21.calls[0].direction, 'inbound');
  assert.equal('extra' in day21.calls[0].call, false);
  assert.equal(day21.calls[0].call_record_unavailable, false);
  const dec22 = groups.find((g) => g.date === '2026-12-22');
  assert.equal(dec22.calls[0].call_details_unavailable, true);
  assert.equal(dec22.calls[0].call_record_unavailable, false);
  const jan1 = groups.find((g) => g.date === '2027-01-01');
  assert.equal(jan1.calls[0].call_record_unavailable, true);
  assert.equal(groupUsageByIstDay(null, {}).length, 0);
  assert.equal(groupUsageByIstDay('bad', null).length, 0);
});

// ---------------------------------------------------------------------------
// buildCreditViewModel
// ---------------------------------------------------------------------------

function viewModelFixtures() {
  return {
    summary: summaryFixture({
      balance: 1600,
      rate_in_force: { client_rate_per_min: '4.25', increment_sec: 60, effective_from: '2026-12-01' },
      days_of_credit_left: 16,
    }),
    entries: [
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
      null,
    ],
    callsById: { c1: CALL_FIXTURE },
    profilesById: {
      p1: { id: 'p1', full_name: '  Synthetic Admin  ', role: 'admin' },
      p2: { id: 'p2', full_name: 'Synthetic Manager', role: 'manager' },
    },
    settings: { low_balance_amount: 1000, negative_grace: 500 },
  };
}

test('buildCreditViewModel groups days, joins calls/names, caps lists and never mutates input', () => {
  const fixtures = viewModelFixtures();
  const frozen = deepFreeze({ ...fixtures, role: 'admin' });
  const snapshot = JSON.stringify(frozen);
  const view = buildCreditViewModel(frozen);
  assert.equal(JSON.stringify(frozen), snapshot, 'input must not be mutated');

  assert.equal(view.role, 'admin');
  assert.equal(view.summary.balance, 1600);
  assert.equal(view.summary.rate_in_force.client_rate_per_min, 4.25);
  assert.equal(view.alert.level, 'ok');
  assert.deepEqual(view.charges_by_day.map((g) => g.date), ['2026-12-21', '2026-12-20']);
  assert.equal(view.per_call_charges.length, 2);
  assert.equal(view.topups.length, 1);
  assert.equal(view.topups[0].reference, 'UTR-1');
  assert.equal(view.topups[0].note, 'First top-up');
  assert.equal(view.topups[0].recorded_by_name, 'Synthetic Admin');
  assert.equal(view.adjustments.length, 2);
  assert.equal(view.adjustments[0].recorded_by_name, 'Synthetic Manager');
  assert.equal(view.adjustments[1].recorded_by_name, null);
  assert.equal(view.has_adjustments, true);
  assert.deepEqual(view.counts, { days: 2, usage: 2, topups: 1, adjustments: 2 });
  assert.deepEqual(view.capabilities, {
    record_topup: true,
    see_alerts: true,
    see_guard: true,
    see_ledger: true,
  });
  const serialised = JSON.stringify(view);
  assert.equal(serialised.includes('must-not-copy'), false);
  assert.equal(serialised.includes('provider_cost'), false);
  assert.equal(serialised.includes('provider_margin'), false);

  // Role filtering.
  const manager = buildCreditViewModel({ ...fixtures, role: 'manager' });
  assert.equal(manager.capabilities.record_topup, false);
  assert.equal(manager.capabilities.see_alerts, true);
  assert.equal(manager.topups.length, 1);

  const viewer = buildCreditViewModel({ ...fixtures, role: 'viewer', settings: { low_balance_amount: 5000, negative_grace: 500 } });
  assert.equal(viewer.capabilities.see_alerts, false);
  assert.equal(viewer.capabilities.see_guard, false);
  assert.equal(viewer.capabilities.see_ledger, true);
  assert.equal(viewer.topups.length, 1);
  assert.equal(viewer.alert.level, 'ok', 'viewer must not use restricted settings');

  const agent = buildCreditViewModel({ ...fixtures, role: 'agent' });
  assert.deepEqual(agent.charges_by_day, []);
  assert.deepEqual(agent.per_call_charges, []);
  assert.deepEqual(agent.topups, []);
  assert.deepEqual(agent.adjustments, []);
  assert.equal(agent.has_adjustments, false);
  assert.deepEqual(agent.counts, { days: 0, usage: 0, topups: 0, adjustments: 0 });
  assert.deepEqual(agent.capabilities, { record_topup: false, see_alerts: false, see_guard: false, see_ledger: false });
  assert.equal(agent.summary.balance, 1600);

  const invalidRole = buildCreditViewModel({ ...fixtures, role: 'owner' });
  assert.equal(invalidRole.role, null);
  assert.deepEqual(invalidRole.topups, []);
  assert.equal(invalidRole.summary.balance, 1600);

  const malformed = buildCreditViewModel(null);
  assert.equal(malformed.role, null);
  assert.deepEqual(malformed.topups, []);
  assert.equal(malformed.summary.balance, null);
});

test('buildCreditViewModel caps usage at 50, top-ups at 50 and adjustments at 20', () => {
  const entries = [];
  for (let i = 1; i <= 55; i += 1) {
    entries.push({
      id: i,
      kind: 'topup',
      amount: i,
      gst_amount: 0,
      reference: `R-${i}`,
      note: '',
      created_by: 'p1',
      created_at: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString(),
    });
    entries.push({
      id: 1000 + i,
      kind: i % 2 === 0 ? 'adjustment' : 'refund',
      amount: i,
      created_at: new Date(Date.UTC(2026, 0, 1, 1, i)).toISOString(),
    });
    entries.push({
      id: 2000 + i,
      kind: 'usage',
      amount: -i,
      call_id: null,
      created_at: new Date(Date.UTC(2026, 0, 1, 2, i)).toISOString(),
    });
  }
  const view = buildCreditViewModel({
    summary: summaryFixture(),
    entries,
    callsById: {},
    profilesById: {},
    settings: null,
    role: 'admin',
  });
  assert.equal(view.topups.length, 50);
  assert.equal(view.topups[0].id, 55);
  assert.equal(view.topups[49].id, 6);
  assert.equal(view.adjustments.length, 20);
  assert.equal(view.adjustments[0].id, 1055);
  assert.equal(view.adjustments[19].id, 1036);
  assert.equal(view.per_call_charges.length, 50);
  assert.equal(view.per_call_charges[0].id, 2055);
  assert.equal(view.per_call_charges[49].id, 2006);
});

test('buildCreditViewModel tolerates malformed summaries and Map lookups', () => {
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
      { id: 1, kind: 'usage', amount: -10, call_id: 'c1', created_at: '2026-12-21T10:00:00.000Z' },
    ],
    callsById: new Map([['c1', CALL_FIXTURE]]),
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
// Static purity scan
// ---------------------------------------------------------------------------

test('format.mjs and credit.mjs stay dependency-free and free of framework, env, storage or network tokens', () => {
  const format = read('src/lib/format.mjs');
  const credit = read('src/lib/credit.mjs');

  assert.ok(!/^\s*import\s/m.test(format), 'format.mjs must not import anything');
  const creditImports = [...credit.matchAll(/^\s*import\s+.*?from\s+['"]([^'"]+)['"]/gm)].map((m) => m[1]);
  assert.deepEqual(creditImports, ['./format.mjs'], 'credit.mjs only imports pure format.mjs');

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
      'dangerouslySetInnerHTML',
      'provider cost',
      'provider margin',
    ]) {
      assert.ok(!source.includes(forbidden), `${name} must not contain ${forbidden}`);
    }
  }
});

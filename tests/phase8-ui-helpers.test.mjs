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
import {
  REPORT_CAPACITY_THRESHOLD_PERCENT,
  LOST_CALL_MAX_BYTES,
  TOAST_MS as REPORTS_TOAST_MS,
  REPORT_RANGE_PRESETS,
  DEFAULT_REPORT_RANGE,
  REPORT_ACCESS,
  reportAccessFor,
  canViewReportSection,
  canExportReport,
  validateReportDateRange,
  resolveReportRange,
  buildReportRequestBodies,
  REPORT_CHART_CARDS,
  REPORT_SUPPLEMENTARY_CARDS,
  OUTCOME_GROUP_MAP,
  OUTCOME_GROUP_LABELS,
  OUTCOME_LABELS,
  outcomeGroupFor,
  humanizeEnum,
  capacityStatus,
  formatAht,
  csvCell,
  buildCsv,
  exportCsv,
  validateLostCallFile,
  buildLostCallImportBody,
  lostCallImportResultCopy,
  buildManualExportBody,
  canEditPriceList,
  reportErrorMessage,
  mapLostCallError,
  mapBackupError,
  mismatchReasonLabel,
} from '../src/lib/reports.mjs';
import {
  JOB_DEFINITIONS,
  canViewSafetyNet,
  canManageSafetyActions,
  canViewRawJobId,
  isSystemTermVisible,
  jobLabel,
  jobGateState,
  summariseJobHealth,
  safeJobDetailSummary,
  archiveSummary,
  maintenanceSummary,
  exportSummary,
} from '../src/lib/safety-net.mjs';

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

// ---------------------------------------------------------------------------
// reports.mjs role access, range, cards and definitions
// ---------------------------------------------------------------------------

test('reportAccessFor and section helpers match the Reports role matrix', () => {
  assert.deepEqual(reportAccessFor('admin'), {
    full: true,
    limited: false,
    cost: true,
    capacity: true,
    safetyNet: true,
    export: true,
  });
  assert.deepEqual(reportAccessFor('manager'), reportAccessFor('admin'));
  assert.deepEqual(reportAccessFor('viewer'), {
    full: true,
    limited: false,
    cost: true,
    capacity: true,
    safetyNet: false,
    export: true,
  });
  assert.deepEqual(reportAccessFor('agent'), {
    full: false,
    limited: true,
    cost: false,
    capacity: false,
    safetyNet: false,
    export: true,
  });
  for (const bad of ['owner', 'Admin', '', null, undefined, 1, {}, []]) {
    const access = reportAccessFor(bad);
    assert.deepEqual(access, {
      full: false,
      limited: false,
      cost: false,
      capacity: false,
      safetyNet: false,
      export: false,
    });
    assert.equal(canExportReport(bad), false);
    assert.equal(canViewReportSection(bad, 'report-when'), false);
  }
  assert.equal(REPORT_ACCESS.agent.limited, true);
  for (const role of ALL_ROLES) {
    assert.equal(canExportReport(role), true);
  }
  for (const id of [
    'report-when',
    'report-intents',
    'report-ending',
    'report-brands',
    'report-estimates',
    'report-visits',
    'report-unanswered',
    'report-quotes',
    'report-aht',
    'report-sentiment',
    'report-repeat',
  ]) {
    for (const role of ALL_ROLES) {
      assert.equal(canViewReportSection(role, id), true, `${role} ${id}`);
    }
  }
  for (const role of ['admin', 'manager', 'viewer']) {
    assert.equal(canViewReportSection(role, 'report-cost'), true);
    assert.equal(canViewReportSection(role, 'report-limit'), true);
    assert.equal(canViewReportSection(role, 'cost'), true);
    assert.equal(canViewReportSection(role, 'capacity'), true);
  }
  assert.equal(canViewReportSection('agent', 'report-cost'), false);
  assert.equal(canViewReportSection('agent', 'report-limit'), false);
  assert.equal(canViewReportSection('agent', 'cost'), false);
  assert.equal(canViewReportSection('agent', 'capacity'), false);
  for (const role of ['admin', 'manager']) {
    assert.equal(canViewReportSection(role, 'safety-net'), true);
    assert.equal(canViewReportSection(role, 'safety-jobs'), true);
  }
  for (const role of ['agent', 'viewer']) {
    assert.equal(canViewReportSection(role, 'safety-net'), false);
    assert.equal(canViewReportSection(role, 'safety-jobs'), false);
  }
  assert.equal(canViewReportSection('admin', 'unknown-section'), false);
  assert.equal(canViewReportSection('admin', ''), false);
  assert.equal(canViewReportSection('admin', null), false);
});

test('REPORT_RANGE_PRESETS, DEFAULT_REPORT_RANGE and IST resolveReportRange cover all presets', () => {
  assert.deepEqual(REPORT_RANGE_PRESETS, ['Today', '7 days', '30 days', 'Custom']);
  assert.equal(DEFAULT_REPORT_RANGE, '7 days');
  const now = new Date('2026-12-21T10:00:00.000Z');
  assert.deepEqual(resolveReportRange({ preset: 'Today', now }), {
    ok: true,
    error: '',
    preset: 'Today',
    from: '2026-12-21',
    to: '2026-12-21',
  });
  assert.deepEqual(resolveReportRange({ preset: '7 days', now }), {
    ok: true,
    error: '',
    preset: '7 days',
    from: '2026-12-15',
    to: '2026-12-21',
  });
  assert.deepEqual(resolveReportRange({ preset: '30 days', now }), {
    ok: true,
    error: '',
    preset: '30 days',
    from: '2026-11-22',
    to: '2026-12-21',
  });
  assert.equal(resolveReportRange({ preset: 'Today', now: '2026-12-21T18:29:59.000Z' }).to, '2026-12-21');
  assert.equal(resolveReportRange({ preset: 'Today', now: '2026-12-21T18:30:00.000Z' }).to, '2026-12-22');
  assert.deepEqual(
    resolveReportRange({ preset: '7 days', now: '2027-01-01T00:00:00.000Z' }),
    { ok: true, error: '', preset: '7 days', from: '2026-12-26', to: '2027-01-01' },
  );
  assert.deepEqual(
    resolveReportRange({ preset: '7 days', now: '2024-03-01T10:00:00.000Z' }),
    { ok: true, error: '', preset: '7 days', from: '2024-02-24', to: '2024-03-01' },
  );
  assert.deepEqual(
    resolveReportRange({ preset: 'Today', now: Date.UTC(2026, 11, 21, 10, 0, 0) }),
    { ok: true, error: '', preset: 'Today', from: '2026-12-21', to: '2026-12-21' },
  );

  const custom = resolveReportRange({
    preset: 'Custom',
    from: '2026-02-28',
    to: '2026-03-02',
    now,
  });
  assert.deepEqual(custom, {
    ok: true,
    error: '',
    preset: 'Custom',
    from: '2026-02-28',
    to: '2026-03-02',
  });
  assert.equal(
    resolveReportRange({ preset: 'Custom', from: '2026-03-02', to: '2026-02-28' }).ok,
    false,
  );
  assert.equal(
    resolveReportRange({ preset: 'Custom', from: '2026-02-29', to: '2026-03-01' }).ok,
    false,
  );
  assert.equal(
    resolveReportRange({ preset: 'Custom', from: '2024-02-29', to: '2024-02-29' }).ok,
    true,
  );
  assert.equal(resolveReportRange({ preset: 'Custom', from: '', to: '' }).ok, false);
  assert.equal(resolveReportRange({ preset: 'Year', now }).ok, false);
  assert.equal(resolveReportRange({ preset: 'Today', now: 'not-a-date' }).ok, false);
  assert.equal(resolveReportRange(null).ok, false);
});

test('validateReportDateRange accepts real dates only and requires from on or before to', () => {
  assert.deepEqual(validateReportDateRange('2026-12-01', '2026-12-31'), {
    ok: true,
    error: '',
    value: { from: '2026-12-01', to: '2026-12-31' },
  });
  assert.deepEqual(validateReportDateRange('2024-02-29', '2024-02-29').ok, true);
  assert.deepEqual(validateReportDateRange('2026-12-31', '2026-12-01'), {
    ok: false,
    error: 'from_after_to',
    value: null,
  });
  for (const [from, to] of [
    ['2026-02-29', '2026-03-01'],
    ['2026-02-30', '2026-03-01'],
    ['2026-13-01', '2026-12-01'],
    ['2026-00-01', '2026-12-01'],
    ['2026-12-00', '2026-12-01'],
    ['2026-12-32', '2026-12-31'],
    ['2026/12/01', '2026-12-31'],
    ['', '2026-12-31'],
    [null, '2026-12-31'],
    ['2026-12-01', undefined],
  ]) {
    const result = validateReportDateRange(from, to);
    assert.equal(result.ok, false, `${String(from)} -> ${String(to)}`);
    assert.equal(result.error, 'invalid_date');
    assert.equal(result.value, null);
  }
});

test('buildReportRequestBodies emits exact strict bodies for all six report functions', () => {
  const bodies = buildReportRequestBodies('2026-12-15', '2026-12-21');
  assert.deepEqual(Object.keys(bodies), [
    'report-volume',
    'report-intents',
    'report-products',
    'report-outcomes',
    'report-unanswered',
    'report-capacity',
  ]);
  for (const name of Object.keys(bodies)) {
    assert.deepEqual(bodies[name], { from: '2026-12-15', to: '2026-12-21' });
    assert.deepEqual(Object.keys(bodies[name]), ['from', 'to']);
  }
  bodies['report-volume'].from = 'changed';
  assert.equal(
    buildReportRequestBodies('2026-12-15', '2026-12-21')['report-volume'].from,
    '2026-12-15',
  );
  assert.equal(buildReportRequestBodies('2026-12-21', '2026-12-15'), null);
  assert.equal(buildReportRequestBodies('bad', '2026-12-21'), null);
});

test('REPORT_CHART_CARDS and REPORT_SUPPLEMENTARY_CARDS pin exact PDF questions, ids and order', () => {
  assert.deepEqual(
    REPORT_CHART_CARDS.map((card) => card.id),
    [
      'report-when',
      'report-intents',
      'report-ending',
      'report-brands',
      'report-estimates',
      'report-visits',
      'report-unanswered',
      'report-cost',
      'report-limit',
    ],
  );
  assert.deepEqual(
    REPORT_CHART_CARDS.map((card) => card.question),
    [
      'When do people call?',
      'What do callers want?',
      'How are calls ending?',
      'Which brands and series do callers ask about?',
      'How many estimate requests, in and outside Vizag?',
      'Where do buyers plan to visit?',
      'What could the agent not answer?',
      'What does the line cost?',
      'Are we near the call limit?',
    ],
  );
  assert.deepEqual(
    REPORT_CHART_CARDS.map((card) => card.chartType),
    ['bars', 'bars', 'bars', 'table', 'number', 'bars', 'table', 'line', 'line'],
  );
  assert.deepEqual(
    REPORT_CHART_CARDS.map((card) => card.dataSource),
    [
      'report-volume',
      'report-intents',
      'report-outcomes',
      'report-products',
      'report-products',
      'report-products',
      'report-unanswered',
      'report-outcomes',
      'report-capacity',
    ],
  );
  for (const card of REPORT_CHART_CARDS) {
    assert.ok(['bars', 'line', 'table', 'number'].includes(card.chartType));
    assert.ok(Array.isArray(card.tableColumns) && card.tableColumns.length > 0);
    assert.ok(Array.isArray(card.tables) && card.tables.length > 0);
    assert.ok(card.tables.every((table) => Array.isArray(table.columns)));
  }
  assert.equal(REPORT_CHART_CARDS[7].roleGate, 'cost');
  assert.equal(REPORT_CHART_CARDS[8].roleGate, 'capacity');
  assert.equal(REPORT_CHART_CARDS[3].toggleLabels.join('|'), 'With bars|Plain table');
  assert.equal(REPORT_CHART_CARDS[4].toggleLabels.join('|'), 'Numbers|Table');
  assert.equal(REPORT_CHART_CARDS[0].hasChartToggle, true);
  assert.equal(REPORT_CHART_CARDS[6].hasChartToggle, false);
  assert.ok(REPORT_CHART_CARDS[0].tables.some((t) => t.columns.includes('Hour (IST)')));
  assert.ok(REPORT_CHART_CARDS[2].tables.some((t) => t.columns.includes('Handed over to a person')));
  assert.ok(REPORT_CHART_CARDS[6].tables[0].columns.includes('Question'));
  assert.ok(REPORT_CHART_CARDS[7].tables[0].columns.includes('Daily spend (₹)'));
  assert.ok(REPORT_CHART_CARDS[8].tables.some((t) => t.columns.includes('Peak concurrent')));

  assert.deepEqual(
    REPORT_SUPPLEMENTARY_CARDS.map((card) => card.id),
    ['report-quotes', 'report-aht', 'report-sentiment', 'report-repeat'],
  );
  assert.deepEqual(
    REPORT_SUPPLEMENTARY_CARDS.map((card) => card.title),
    ['Quoted prices', 'Average handling time (AHT)', 'Sentiment', 'Repeat callers'],
  );
  assert.ok(REPORT_SUPPLEMENTARY_CARDS[0].question.includes('match the price list'));
  assert.ok(REPORT_SUPPLEMENTARY_CARDS.every((card) => card.dataSource.startsWith('report-')));
});

// ---------------------------------------------------------------------------
// Outcome mapping, labels, humanisation, capacity and AHT
// ---------------------------------------------------------------------------

test('OUTCOME_GROUP_MAP and outcomeGroupFor cover every call_outcome enum value and unspecified', () => {
  assert.equal(outcomeGroupFor('info_given'), 'handled_by_ai');
  assert.equal(outcomeGroupFor('callback_requested'), 'handled_by_ai');
  assert.equal(outcomeGroupFor('visit_planned'), 'handled_by_ai');
  assert.equal(outcomeGroupFor('other'), 'handled_by_ai');
  assert.equal(outcomeGroupFor('ticket_created'), 'request');
  assert.equal(outcomeGroupFor('message_taken'), 'request');
  assert.equal(outcomeGroupFor('transferred'), 'handed_over');
  assert.equal(outcomeGroupFor('abandoned'), 'cut_off');
  assert.equal(outcomeGroupFor('spam'), 'cut_off');
  assert.equal(outcomeGroupFor(''), 'handled_by_ai');
  assert.equal(outcomeGroupFor('unspecified'), 'handled_by_ai');
  assert.equal(outcomeGroupFor(null), 'handled_by_ai');
  assert.equal(outcomeGroupFor(undefined), 'handled_by_ai');
  assert.equal(outcomeGroupFor('brand_new_outcome'), 'handled_by_ai');
  assert.equal(outcomeGroupFor('  transferred  '), 'handed_over');
  for (const outcome of [
    'info_given',
    'ticket_created',
    'callback_requested',
    'visit_planned',
    'transferred',
    'message_taken',
    'abandoned',
    'spam',
    'other',
  ]) {
    assert.ok(Object.prototype.hasOwnProperty.call(OUTCOME_GROUP_MAP, outcome), outcome);
  }
  assert.ok(Object.prototype.hasOwnProperty.call(OUTCOME_GROUP_MAP, 'unspecified'));
  assert.deepEqual(OUTCOME_GROUP_LABELS, {
    handled_by_ai: 'Handled by AI',
    request: 'Request',
    handed_over: 'Handed over to a person',
    cut_off: 'Cut off',
  });
});

test('OUTCOME_LABELS and humanizeEnum cover intents, visit branches, outcomes and sentiment', () => {
  assert.deepEqual(
    Object.fromEntries(
      [
        'info_given',
        'ticket_created',
        'callback_requested',
        'visit_planned',
        'transferred',
        'message_taken',
        'abandoned',
        'spam',
        'other',
        'unspecified',
        '',
      ].map((key) => [key, OUTCOME_LABELS[key]]),
    ),
    {
      info_given: 'Info given',
      ticket_created: 'Request created',
      callback_requested: 'Callback requested',
      visit_planned: 'Visit planned',
      transferred: 'Handed over to a person',
      message_taken: 'Message taken',
      abandoned: 'Cut off',
      spam: 'Spam',
      other: 'Other',
      unspecified: 'Not recorded',
      '': 'Not recorded',
    },
  );

  assert.equal(humanizeEnum('branch_info', 'intent'), 'Branch information');
  assert.equal(humanizeEnum('product_enquiry', 'intent'), 'Product enquiry');
  assert.equal(humanizeEnum('price_enquiry', 'intent'), 'Price enquiry');
  assert.equal(humanizeEnum('house_construction', 'intent'), 'House construction');
  assert.equal(humanizeEnum('purchase_visit', 'intent'), 'Purchase / visit');
  assert.equal(humanizeEnum('callback_request', 'intent'), 'Callback request');
  assert.equal(humanizeEnum('complaint', 'intent'), 'Complaint');
  assert.equal(humanizeEnum('other', 'intent'), 'Other');
  assert.equal(humanizeEnum('unspecified', 'intent'), 'Not recorded');
  assert.equal(humanizeEnum('', 'intent'), 'Not recorded');
  assert.equal(humanizeEnum('head_office', 'visit'), 'Head office');
  assert.equal(humanizeEnum('sanitary_fans_appliances', 'visit'), 'Sanitary, fans & appliances');
  assert.equal(humanizeEnum('jaguar', 'visit'), 'Jaguar');
  assert.equal(humanizeEnum('unsure', 'visit'), 'Unsure');
  assert.equal(humanizeEnum('none', 'visit'), 'Not specified');
  assert.equal(humanizeEnum('not_specified', 'visit'), 'Not specified');
  assert.equal(humanizeEnum('vizag_main', 'visit'), 'vizag_main');
  assert.equal(humanizeEnum('positive', 'sentiment'), 'Positive');
  assert.equal(humanizeEnum('neutral', 'sentiment'), 'Neutral');
  assert.equal(humanizeEnum('negative', 'sentiment'), 'Negative');
  assert.equal(humanizeEnum('unspecified', 'sentiment'), 'Not recorded');
  assert.equal(humanizeEnum('', 'sentiment'), 'Not recorded');
  assert.equal(humanizeEnum('transferred', 'outcome'), 'Handed over to a person');
  assert.equal(humanizeEnum('sanitary_plumbing', 'product'), 'Sanitary & plumbing');
  assert.equal(humanizeEnum('some_new_intent'), 'Some new intent');
  assert.equal(humanizeEnum('purchase_visit'), 'Purchase / visit');
  assert.equal(humanizeEnum(null), '');
});

test('capacityStatus applies the 70 percent threshold for limits 10, 4 and null', () => {
  assert.equal(REPORT_CAPACITY_THRESHOLD_PERCENT, 70);
  const within10 = capacityStatus(0, 10);
  assert.equal(within10.status, 'within');
  assert.equal(within10.thresholdValue, 7);
  assert.equal(within10.thresholdPercent, 70);
  assert.equal(within10.label, 'Within threshold');
  assert.equal(capacityStatus(2.8, 10).status, 'within');
  assert.equal(capacityStatus(6.99, 10).status, 'within');
  assert.equal(capacityStatus(7, 10).status, 'near');
  assert.equal(capacityStatus(7, 10).label, 'At or above 70% of limit');
  assert.equal(capacityStatus(9.99, 10).status, 'near');
  assert.equal(capacityStatus(10, 10).status, 'at_limit');
  assert.equal(capacityStatus(10, 10).label, 'Reached call limit');
  assert.equal(capacityStatus(12, 10).status, 'at_limit');

  const threshold4 = capacityStatus(0, 4);
  assert.equal(threshold4.thresholdValue, 2.8);
  assert.equal(capacityStatus(2.79, 4).status, 'within');
  assert.equal(capacityStatus(2.8, 4).status, 'near');
  assert.equal(capacityStatus(3, 4).status, 'near');
  assert.equal(capacityStatus(3.99, 4).status, 'near');
  assert.equal(capacityStatus(4, 4).status, 'at_limit');

  for (const unconfigured of [capacityStatus(3, null), capacityStatus(3, 0), capacityStatus(3, -1), capacityStatus(null, null)]) {
    assert.equal(unconfigured.status, 'unconfigured');
    assert.equal(unconfigured.thresholdValue, null);
    assert.equal(unconfigured.threshold, null);
  }
  assert.equal(capacityStatus(null, 10).status, 'within');
  assert.equal(capacityStatus('7', '10').status, 'near');
  assert.equal(capacityStatus(-5, 10).status, 'within');
});

test('formatAht formats seconds in the PDF duration style', () => {
  assert.equal(formatAht(0), '0 min 00 s');
  assert.equal(formatAht(45), '0 min 45 s');
  assert.equal(formatAht(134), '2 min 14 s');
  assert.equal(formatAht(185), '3 min 05 s');
  assert.equal(formatAht(134.4), '2 min 14 s');
  assert.equal(formatAht('134'), '2 min 14 s');
  for (const invalid of [-1, null, undefined, 'abc', Infinity]) {
    assert.equal(formatAht(invalid), DASH);
  }
});

// ---------------------------------------------------------------------------
// CSV building, formula guard, export env and upload/backup helpers
// ---------------------------------------------------------------------------

test('csvCell and buildCsv implement RFC 4180 escaping, formula guard and deterministic columns', () => {
  assert.equal(csvCell('plain'), 'plain');
  assert.equal(csvCell(42), '42');
  assert.equal(csvCell(true), 'true');
  assert.equal(csvCell(null), '');
  assert.equal(csvCell(undefined), '');
  assert.equal(csvCell(''), '');
  assert.equal(csvCell('a,b'), '"a,b"');
  assert.equal(csvCell('say "hi"'), '"say ""hi"""');
  assert.equal(csvCell('line1\nline2'), '"line1\nline2"');
  assert.equal(csvCell('line1\r\nline2'), '"line1\r\nline2"');

  assert.equal(csvCell('=SUM(A1)'), "'=SUM(A1)");
  assert.equal(csvCell('+1'), "'+1");
  assert.equal(csvCell('-5'), "'-5");
  assert.equal(csvCell('@cmd'), "'@cmd");
  assert.equal(csvCell('  =cmd'), "'  =cmd");
  assert.equal(csvCell(-1200), "'-1200");
  assert.equal(csvCell('−₹1,200'), '"−₹1,200"');
  assert.equal(csvCell('=1,2'), `"'=1,2"`);
  assert.equal(csvCell('a=b'), 'a=b');

  const columns = deepFreeze([
    { key: 'name', label: 'Name' },
    { key: 'amount', label: 'Amount' },
    { key: 'note', label: 'Note' },
  ]);
  const rows = deepFreeze([
    { name: 'Alpha', amount: -1200, note: '=cmd' },
    { name: 'a,b', amount: 50, note: 'line1\nline2' },
    { note: 'only note' },
  ]);
  const csv = buildCsv(columns, rows);
  assert.equal(
    csv,
    [
      'Name,Amount,Note',
      "Alpha,'-1200,'=cmd",
      '"a,b",50,"line1\nline2"',
      ',,only note',
    ].join('\r\n'),
  );
  assert.equal(
    buildCsv(['A', 'B'], [[1, 'x,y'], ['=a', null]]),
    'A,B\r\n1,"x,y"\r\n\'=a,',
  );
  assert.equal(
    buildCsv(
      [{ key: 'k', label: 'Kind' }, { key: 'n', label: 'Count', value: (row) => row.a + row.b }],
      [{ k: 'sum', a: 1, b: 2 }],
    ),
    'Kind,Count\r\nsum,3',
  );
  assert.equal(buildCsv([], []), '');
  assert.equal(buildCsv(null, null), '');
});

test('exportCsv uses injected Blob/URL/document, revokes the object URL and never uses network or storage', () => {
  const log = [];
  const created = [];
  const revoked = [];
  const anchors = [];
  class FakeBlob {
    constructor(parts, options) {
      this.parts = parts;
      this.type = options && options.type;
      log.push('blob');
    }
  }
  const fakeURL = {
    createObjectURL(blob) {
      created.push(blob);
      log.push('create');
      return 'blob:fake-1';
    },
    revokeObjectURL(url) {
      revoked.push(url);
      log.push('revoke');
    },
  };
  const fakeDocument = {
    createElement(tag) {
      const anchor = {
        tag,
        style: {},
        setAttribute(name, value) {
          this[name] = value;
        },
        click() {
          log.push('click');
        },
      };
      anchors.push(anchor);
      log.push('element');
      return anchor;
    },
    body: {
      appendChild(node) {
        assert.equal(node, anchors[0]);
        log.push('append');
      },
      removeChild(node) {
        assert.equal(node, anchors[0]);
        log.push('remove');
      },
    },
  };
  const columns = deepFreeze([{ key: 'a', label: 'A' }]);
  const rows = deepFreeze([{ a: 1 }]);
  const ok = exportCsv('calls.csv', columns, rows, {
    Blob: FakeBlob,
    URL: fakeURL,
    document: fakeDocument,
  });
  assert.equal(ok, true);
  assert.equal(created.length, 1);
  assert.equal(created[0].type, 'text/csv;charset=utf-8');
  assert.equal(created[0].parts[0], 'A\r\n1');
  assert.equal(anchors[0].download, 'calls.csv');
  assert.equal(anchors[0].href, 'blob:fake-1');
  assert.deepEqual(revoked, ['blob:fake-1']);
  assert.deepEqual(log, ['blob', 'create', 'element', 'append', 'click', 'remove', 'revoke']);

  assert.equal(exportCsv('x.csv', columns, rows, { Blob: FakeBlob, URL: fakeURL, document: null }), false);
  assert.equal(
    exportCsv(
      'x.csv',
      columns,
      rows,
      {
        Blob: class ThrowingBlob {
          constructor() {
            throw new Error('boom');
          }
        },
        URL: fakeURL,
        document: fakeDocument,
      },
    ),
    false,
  );
});

test('validateLostCallFile and buildLostCallImportBody enforce type, size and exact body', () => {
  assert.equal(LOST_CALL_MAX_BYTES, 5 * 1024 * 1024);
  assert.deepEqual(validateLostCallFile({ name: 'report.csv', size: 10, type: '' }), {
    ok: true,
    error: '',
  });
  assert.equal(validateLostCallFile({ name: 'REPORT.CSV', size: 1, type: 'text/plain' }).ok, true);
  assert.equal(validateLostCallFile({ name: 'report.txt', size: 10, type: 'text/csv' }).ok, true);
  assert.equal(
    validateLostCallFile({ name: 'report.txt', size: 10, type: 'text/csv; charset=utf-8' }).ok,
    true,
  );
  assert.equal(
    validateLostCallFile({ name: 'report.csv', size: LOST_CALL_MAX_BYTES, type: '' }).ok,
    true,
  );
  for (const bad of [
    null,
    {},
    { name: '', size: 10, type: 'text/csv' },
    { name: 'report.txt', size: 10, type: 'text/plain' },
    { name: 'report.pdf', size: 10, type: 'application/pdf' },
    { name: 'report.csv', size: 0, type: '' },
    { name: 'report.csv', size: -1, type: '' },
    { name: 'report.csv', size: LOST_CALL_MAX_BYTES + 1, type: '' },
    { name: 'report.csv', size: '10', type: '' },
    { name: 'report.csv', size: null, type: '' },
  ]) {
    const result = validateLostCallFile(bad);
    assert.equal(result.ok, false, JSON.stringify(bad));
    assert.equal(result.error, 'Choose a non-empty CSV file up to 5 MB.');
  }

  assert.deepEqual(buildLostCallImportBody('  a,b\n1,2\n  '), { csv_text: 'a,b\n1,2' });
  assert.deepEqual(Object.keys(buildLostCallImportBody('a,b')), ['csv_text']);
  for (const bad of ['', '   ', null, undefined, 42, {}]) {
    assert.equal(buildLostCallImportBody(bad), null);
  }
  assert.equal(buildLostCallImportBody('a'.repeat(LOST_CALL_MAX_BYTES + 1)), null);
});

test('lostCallImportResultCopy, manual export body, price-list gate and safe error maps', () => {
  const okCopy = lostCallImportResultCopy({
    rows_received: 12,
    matched_existing_calls: 3,
    missed_calls_created: 2,
    followups_created: 2,
    duplicates_skipped: 1,
    invalid_rows: 0,
  });
  assert.equal(okCopy.tone, 'success');
  assert.equal(okCopy.warning, false);
  assert.equal(
    okCopy.text,
    'Lost-call report processed: 12 rows received, 3 matched existing calls, 2 missed calls created, 2 missed-call callbacks created, 1 duplicates skipped, 0 invalid rows ignored.',
  );
  const invalidCopy = lostCallImportResultCopy({ rows_received: 5, followups_created: 1, invalid_rows: 2 });
  assert.equal(invalidCopy.tone, 'warning');
  assert.equal(invalidCopy.warning, true);
  assert.ok(invalidCopy.text.includes('2 invalid rows ignored.'));
  assert.ok(
    invalidCopy.text.includes("Check the report covers the phone line's number and the intended week."),
  );
  const emptyCopy = lostCallImportResultCopy({ rows_received: 5, followups_created: 0, invalid_rows: 0 });
  assert.equal(emptyCopy.tone, 'warning');
  assert.equal(emptyCopy.warning, true);
  assert.ok(emptyCopy.text.includes('0 missed-call callbacks created'));
  const malformed = lostCallImportResultCopy(null);
  assert.equal(malformed.tone, 'warning');
  assert.ok(malformed.text.includes('Lost-call report processed: 0 rows received'));
  assert.equal(REPORTS_TOAST_MS, 6000);

  const body = buildManualExportBody();
  assert.deepEqual(body, { action: 'manual' });
  assert.deepEqual(Object.keys(body), ['action']);
  assert.notEqual(buildManualExportBody(), body);

  for (const role of ['admin', 'manager']) assert.equal(canEditPriceList(role), true);
  for (const role of ['agent', 'viewer', 'owner', '', null, undefined]) {
    assert.equal(canEditPriceList(role), false);
  }

  assert.equal(reportErrorMessage('forbidden'), 'You don’t have permission to view this report.');
  assert.equal(reportErrorMessage('invalid_range'), 'Choose a valid date range with From on or before To.');
  for (const code of ['internal_error', 'network_error', 'raw_db_error_xyz', null, undefined]) {
    const copy = reportErrorMessage(code);
    assert.equal(copy, 'We couldn’t load this. Check your connection and try again.');
    assert.equal(copy.includes('raw_db_error_xyz'), false);
  }

  assert.equal(mapLostCallError('invalid_file'), 'Choose a non-empty CSV file up to 5 MB.');
  assert.equal(mapLostCallError('too_large'), 'Choose a non-empty CSV file up to 5 MB.');
  assert.equal(
    mapLostCallError('parse_failed'),
    "Couldn’t process that report. Check it is the provider's CSV call report and try again.",
  );
  assert.equal(mapLostCallError('invalid_payload'), mapLostCallError('parse_failed'));
  assert.equal(mapLostCallError('forbidden'), 'You don’t have permission to upload call reports.');
  assert.equal(
    mapLostCallError('internal_error'),
    'We couldn’t save that. Check your connection and try again. If it keeps happening, call support.',
  );
  assert.equal(mapBackupError('forbidden'), 'You don’t have permission to create backups.');
  assert.equal(mapBackupError('not_configured'), 'Backup storage is not configured.');
  assert.equal(
    mapBackupError('email_not_configured'),
    'We couldn’t save that. Check your connection and try again. If it keeps happening, call support.',
    'dead email_not_configured mapper removed; handler reports email_copy status inside ok:true',
  );
  assert.equal(
    mapBackupError('internal_error'),
    'We couldn’t save that. Check your connection and try again. If it keeps happening, call support.',
  );
  assert.equal(mismatchReasonLabel('quoted_amount_not_published'), 'Quoted amount not in the price list');
  assert.equal(
    mismatchReasonLabel('quoted_item_unconfirmed_or_unitless'),
    'Quoted item unconfirmed or has no unit',
  );
  assert.equal(mismatchReasonLabel('anything_else'), 'Quoted price needs review');
  assert.equal(mismatchReasonLabel(null), 'Quoted price needs review');
});

// ---------------------------------------------------------------------------
// safety-net.mjs definitions, gates, health, allowlists and summaries
// ---------------------------------------------------------------------------

const JOB_IDS_EXPECTED = [
  'keep-warm',
  'dispatch-due',
  'retry-events',
  'reconcile',
  'lost-call-check',
  'ticket-sla',
  'wallet-guard',
  'capacity-watch',
  'daily-digest',
  'audio-archive',
  'daily-maintenance',
  'weekly-export',
  'heartbeat',
];
const JOB_LABELS_EXPECTED = [
  'Keep-warm check',
  'Due callback calling',
  'Retry failed call results',
  'Call sync',
  'Missed-call check',
  'Due-time check',
  'Credit guard',
  'Call limit watch',
  'Daily summary email',
  'Audio archive',
  'Daily cleanup',
  'Weekly backup',
  'Heartbeat',
];
const JOB_SCHEDULES_EXPECTED = [
  'Every 5 minutes',
  'Every minute when a callback is due',
  'Every 5 minutes when a failed call result exists',
  'Every 15 minutes',
  'Hourly when a provider records source exists',
  'Every 5 minutes when a request is near or past due',
  'Every 5 minutes',
  'Every 15 minutes',
  "Daily at the client's chosen time",
  'Every 5 minutes when audio is pending',
  'Daily at 03:00 IST (cron 21:30 UTC previous day)',
  'Weekly Sunday 02:00 IST',
  'Hourly',
];

test('JOB_DEFINITIONS lists all 13 jobs with exact labels, schedules, modes and thresholds', () => {
  assert.equal(JOB_DEFINITIONS.length, 13);
  assert.deepEqual(JOB_DEFINITIONS.map((job) => job.id), JOB_IDS_EXPECTED);
  assert.deepEqual(JOB_DEFINITIONS.map((job) => job.label), JOB_LABELS_EXPECTED);
  assert.deepEqual(JOB_DEFINITIONS.map((job) => job.schedule), JOB_SCHEDULES_EXPECTED);
  const byId = Object.fromEntries(JOB_DEFINITIONS.map((job) => [job.id, job]));
  assert.equal(byId['keep-warm'].mode, 'always');
  assert.equal(byId['keep-warm'].stalenessMinutes, 15);
  assert.equal(byId['dispatch-due'].mode, 'conditional');
  assert.equal(byId['dispatch-due'].stalenessMinutes, null);
  assert.equal(byId['retry-events'].mode, 'conditional');
  assert.equal(byId.reconcile.mode, 'always');
  assert.equal(byId.reconcile.stalenessMinutes, 45);
  assert.equal(byId['lost-call-check'].mode, 'conditional');
  assert.equal(byId['ticket-sla'].gate, 'sla');
  assert.equal(byId['wallet-guard'].stalenessMinutes, 15);
  assert.equal(byId['capacity-watch'].stalenessMinutes, 45);
  assert.equal(byId['daily-digest'].gate, 'digest');
  assert.equal(byId['daily-digest'].stalenessMinutes, 26 * 60);
  assert.equal(byId['audio-archive'].gate, 'audio');
  assert.equal(byId['daily-maintenance'].stalenessMinutes, 26 * 60);
  assert.equal(byId['weekly-export'].stalenessMinutes, 8 * 24 * 60);
  assert.equal(byId.heartbeat.stalenessMinutes, 120);
  assert.ok(byId.reconcile.detailKeys.includes('provider_configured'));
  assert.ok(byId['lost-call-check'].detailKeys.includes('provider_configured'));
  for (const job of JOB_DEFINITIONS) {
    assert.ok(job.label.length > 0);
    assert.ok(!job.label.includes('_'), 'plain labels only');
    assert.ok(Array.isArray(job.detailKeys));
  }
  for (const [id, label] of JOB_IDS_EXPECTED.map((id, index) => [id, JOB_LABELS_EXPECTED[index]])) {
    assert.equal(jobLabel(id), label);
  }
  assert.equal(jobLabel('unknown-job'), '');
  assert.equal(jobLabel(null), '');
});

test('safety-net role visibility hides raw system terms and restricts management to admin/manager', () => {
  for (const role of ['admin', 'manager']) {
    assert.equal(canViewSafetyNet(role), true);
    assert.equal(canManageSafetyActions(role), true);
  }
  for (const role of ['agent', 'viewer', 'owner', '', null, undefined]) {
    assert.equal(canViewSafetyNet(role), false);
    assert.equal(canManageSafetyActions(role), false);
  }
  assert.equal(canViewRawJobId('admin'), true);
  for (const role of ['manager', 'agent', 'viewer', '', null]) {
    assert.equal(canViewRawJobId(role), false);
  }
  assert.equal(isSystemTermVisible('admin', 'keep-warm'), true);
  assert.equal(isSystemTermVisible('admin', ''), false);
  assert.equal(isSystemTermVisible('admin', null), false);
  for (const role of ['manager', 'agent', 'viewer', 'owner', null]) {
    assert.equal(isSystemTermVisible(role, 'keep-warm'), false);
  }
});

test('jobGateState applies SLA, digest and audio mode gates honestly', () => {
  const keepWarm = jobGateState('keep-warm', {});
  assert.equal(keepWarm.open, true);
  assert.equal(keepWarm.label, 'Always on');
  assert.equal(jobGateState('dispatch-due', {}).open, true);
  assert.equal(
    jobGateState('dispatch-due', {}).label,
    'Runs only when an automatic callback is due and the callback gate is complete.',
  );
  assert.equal(
    jobGateState('retry-events', {}).label,
    'Runs only when a failed incoming call result exists.',
  );
  assert.equal(
    jobGateState('lost-call-check', {}).label,
    'Runs hourly when a Vobiz call records source exists; fallback upload below.',
  );

  assert.equal(jobGateState('ticket-sla', {}).open, false);
  assert.equal(jobGateState('ticket-sla', {}).label, 'Off — no due times set');
  assert.equal(jobGateState('ticket-sla', { sla_hours: null }).open, false);
  assert.equal(jobGateState('ticket-sla', { sla_hours: { urgent: null, high: 0 } }).open, false);
  const slaOpen = jobGateState('ticket-sla', { sla_hours: { urgent: 2, high: null } });
  assert.equal(slaOpen.open, true);
  assert.equal(slaOpen.label, 'On — due times set');
  assert.equal(jobGateState('ticket-sla', { sla_hours: { urgent: '2' } }).open, true);
  assert.equal(jobGateState('ticket-sla', { sla_hours: 4 }).open, true);

  assert.equal(jobGateState('daily-digest', {}).open, false);
  assert.equal(jobGateState('daily-digest', {}).label, 'Off — daily summary disabled');
  assert.equal(
    jobGateState('daily-digest', { digest_enabled: false, digest_time: '08:00' }).label,
    'Off — daily summary disabled',
  );
  assert.equal(jobGateState('daily-digest', { digest_enabled: true }).label, 'Off — time not set');
  assert.equal(
    jobGateState('daily-digest', { digest_enabled: true, digest_time: 'bad' }).label,
    'Off — time not set',
  );
  const digestNoEmail = jobGateState('daily-digest', {
    digest_enabled: true,
    digest_time: '08:00',
  });
  assert.equal(digestNoEmail.open, true);
  assert.equal(digestNoEmail.label, 'On — no alert email set');
  assert.equal(digestNoEmail.digestTime, '08:00');
  const digestFull = jobGateState('daily-digest', {
    digest_enabled: true,
    digest_time: '08:00:00',
    alert_email: 'ops@example.com',
  });
  assert.equal(digestFull.open, true);
  assert.equal(digestFull.label, 'On — daily at 08:00 IST');
  assert.equal(digestFull.digestTime, '08:00');

  assert.equal(jobGateState('audio-archive', {}).open, false);
  assert.equal(jobGateState('audio-archive', {}).label, 'Idle — on demand (nothing archived)');
  assert.equal(
    jobGateState('audio-archive', { audio_mode: 'on_demand' }).label,
    'Idle — on demand (nothing archived)',
  );
  const flagged = jobGateState('audio-archive', {
    audio_mode: 'flagged_only',
    audio_archive_cap_mb: 500,
  });
  assert.equal(flagged.open, true);
  assert.equal(flagged.label, 'On — flagged calls only (cap 500 MB)');
  assert.equal(flagged.capMb, 500);
  const allMode = jobGateState('audio-archive', { audio_mode: 'all' });
  assert.equal(allMode.open, true);
  assert.equal(allMode.label, 'On — all calls (not suitable for free plan)');
  assert.equal(jobGateState('audio-archive', { audio_mode: 'bogus' }).audioMode, 'on_demand');
  assert.equal(jobGateState('unknown-job', {}).open, false);
});

function healthRow(job, startedAt, ok, detail) {
  return { id: 1, job, started_at: startedAt, ok, detail };
}

const OPEN_GATES = deepFreeze({
  sla_hours: { urgent: 2 },
  digest_enabled: true,
  digest_time: '08:00',
  alert_email: 'ops@example.com',
  audio_mode: 'flagged_only',
  audio_archive_cap_mb: 500,
});

test('summariseJobHealth never fakes OK, handles gate-off, waiting-for-work and missing runs', () => {
  const now = new Date('2026-12-21T12:00:00.000Z');
  const empty = deepFreeze({ jobRunsByJob: {}, settings: OPEN_GATES, now });
  const result = summariseJobHealth(empty);
  assert.equal(result.rows.length, 13);
  assert.deepEqual(result.rows.map((row) => row.job), JOB_IDS_EXPECTED);
  const byJob = Object.fromEntries(result.rows.map((row) => [row.job, row]));
  assert.equal(byJob['keep-warm'].status, 'No run recorded');
  assert.equal(byJob['dispatch-due'].status, 'Waiting for work');
  assert.equal(byJob['retry-events'].status, 'Waiting for work');
  assert.equal(byJob.reconcile.status, 'No run recorded');
  assert.equal(byJob['lost-call-check'].status, 'Waiting for work');
  assert.equal(byJob['ticket-sla'].status, 'Waiting for work');
  assert.equal(byJob['wallet-guard'].status, 'No run recorded');
  assert.equal(byJob['capacity-watch'].status, 'No run recorded');
  assert.equal(byJob['daily-digest'].status, 'No run recorded');
  assert.equal(byJob['audio-archive'].status, 'Waiting for work');
  assert.equal(byJob['daily-maintenance'].status, 'No run recorded');
  assert.equal(byJob['weekly-export'].status, 'No run recorded');
  assert.equal(byJob.heartbeat.status, 'No run recorded');
  assert.equal(result.rows.some((row) => row.status === 'OK'), false, 'zero rows never OK');
  assert.equal(result.alwaysOnMissing, true);
  assert.equal(result.allAlwaysOnOk, false);
  assert.equal(
    result.notices[0].text,
    'Some always-on jobs have no recorded runs. Check that the schedules are applied and the project is not paused.',
  );
  assert.equal(result.notices[0].tone, 'warning');

  const offGates = summariseJobHealth({ jobRunsByJob: {}, settings: {}, now });
  const offByJob = Object.fromEntries(offGates.rows.map((row) => [row.job, row]));
  assert.equal(offByJob['ticket-sla'].status, 'Off');
  assert.equal(offByJob['daily-digest'].status, 'Off');
  assert.equal(offByJob['audio-archive'].status, 'Off');
  assert.equal(offByJob['dispatch-due'].status, 'Waiting for work');
  assert.equal(offGates.rows.some((row) => row.status === 'OK'), false);
  assert.equal(offGates.alwaysOnMissing, true);
});

test('summariseJobHealth reports OK, Failed, Stale boundaries and conditional no-staleness', () => {
  const now = new Date('2026-12-21T12:00:00.000Z');
  const okRows = {
    'keep-warm': [healthRow('keep-warm', '2026-12-21T11:45:00.000Z', true)],
    reconcile: [healthRow('reconcile', '2026-12-21T11:15:00.000Z', true)],
    'wallet-guard': [healthRow('wallet-guard', '2026-12-21T11:45:00.000Z', true)],
    'capacity-watch': [healthRow('capacity-watch', '2026-12-21T11:15:00.000Z', true)],
    'daily-digest': [healthRow('daily-digest', '2026-12-21T04:30:00.000Z', true)],
    'daily-maintenance': [healthRow('daily-maintenance', '2026-12-20T11:00:00.000Z', true)],
    'weekly-export': [healthRow('weekly-export', '2026-12-14T12:00:00.000Z', true)],
    heartbeat: [healthRow('heartbeat', '2026-12-21T10:00:00.000Z', true)],
    'dispatch-due': [healthRow('dispatch-due', '2026-12-10T10:00:00.000Z', true)],
    'lost-call-check': [healthRow('lost-call-check', '2026-12-10T10:00:00.000Z', true)],
  };
  const okResult = summariseJobHealth({
    jobRunsByJob: deepFreeze(okRows),
    settings: OPEN_GATES,
    now,
  });
  for (const row of okResult.rows) {
    if (row.job === 'retry-events') {
      assert.equal(row.status, 'Waiting for work');
    } else if (row.job === 'ticket-sla') {
      assert.equal(row.status, 'Waiting for work');
    } else if (row.job === 'audio-archive') {
      assert.equal(row.status, 'Waiting for work');
    } else {
      assert.equal(row.status, 'OK', `${row.job} should be OK at exact threshold`);
    }
  }
  assert.equal(okResult.allAlwaysOnOk, true);
  assert.equal(okResult.notices.length, 1);
  assert.equal(okResult.notices[0].tone, 'success');
  assert.equal(okResult.notices[0].text, 'All always-on jobs have a recent successful run.');

  const staleRows = deepFreeze({
    ...okRows,
    'keep-warm': [healthRow('keep-warm', '2026-12-21T11:44:59.000Z', true)],
    reconcile: [healthRow('reconcile', '2026-12-21T11:14:59.000Z', true)],
    'daily-maintenance': [healthRow('daily-maintenance', '2026-12-20T09:59:59.000Z', true)],
    'weekly-export': [healthRow('weekly-export', '2026-12-13T11:59:59.000Z', true)],
    heartbeat: [healthRow('heartbeat', '2026-12-21T09:59:59.000Z', true)],
  });
  const staleResult = summariseJobHealth({
    jobRunsByJob: staleRows,
    settings: OPEN_GATES,
    now,
  });
  const staleByJob = Object.fromEntries(staleResult.rows.map((row) => [row.job, row]));
  for (const id of ['keep-warm', 'reconcile', 'daily-maintenance', 'weekly-export', 'heartbeat']) {
    assert.equal(staleByJob[id].status, 'Stale', id);
    assert.equal(staleByJob[id].stale, true);
  }
  assert.equal(staleResult.alwaysOnProblem, true);
  assert.equal(
    staleResult.notices.some((notice) =>
      notice.text.startsWith('Some scheduled jobs failed or have not run recently: '),
    ),
    true,
  );

  const failedResult = summariseJobHealth({
    jobRunsByJob: deepFreeze({
      ...okRows,
      'keep-warm': [
        healthRow('keep-warm', '2026-12-21T11:59:00.000Z', false),
        healthRow('keep-warm', '2026-12-21T11:59:00.000Z', true),
      ],
      'dispatch-due': [healthRow('dispatch-due', '2026-12-21T11:00:00.000Z', false)],
    }),
    settings: OPEN_GATES,
    now,
  });
  const failedByJob = Object.fromEntries(failedResult.rows.map((row) => [row.job, row]));
  assert.equal(failedByJob['keep-warm'].status, 'Failed');
  assert.equal(failedByJob['keep-warm'].lastRunOk, false);
  assert.equal(failedByJob['dispatch-due'].status, 'Failed');
  assert.equal(failedResult.alwaysOnProblem, true);
  assert.ok(
    failedResult.notices.some((notice) => notice.text.includes('Keep-warm check')),
  );
});

test('summariseJobHealth treats provider_configured false as Not configured, never OK', () => {
  const now = new Date('2026-12-21T12:00:00.000Z');
  const result = summariseJobHealth({
    jobRunsByJob: deepFreeze({
      reconcile: [
        healthRow('reconcile', '2026-12-21T11:50:00.000Z', true, {
          backfilled: 4,
          deliveries_retried: 2,
          provider_configured: false,
        }),
      ],
      'lost-call-check': [
        healthRow('lost-call-check', '2026-12-21T11:50:00.000Z', true, {
          missed_created: 0,
          provider_configured: false,
        }),
      ],
    }),
    settings: OPEN_GATES,
    now,
  });
  const byJob = Object.fromEntries(result.rows.map((row) => [row.job, row]));
  assert.equal(byJob.reconcile.status, 'Not configured');
  assert.equal(byJob.reconcile.notConfigured, true);
  assert.notEqual(byJob.reconcile.status, 'OK');
  assert.equal(byJob['lost-call-check'].status, 'Not configured');
  assert.notEqual(byJob['lost-call-check'].status, 'OK');
  assert.ok(byJob.reconcile.detail.includes('4 backfilled, 2 deliveries retried.'));
  assert.ok(byJob.reconcile.detail.includes('Provider configuration is incomplete; no calls were checked.'));
  assert.equal(result.alwaysOnNotConfigured, true);
  assert.equal(result.allAlwaysOnOk, false);
  assert.ok(
    result.notices.some((notice) =>
      notice.text.includes('Provider configuration is incomplete; no calls were checked.'),
    ),
  );
  assert.equal(
    result.notices.some((notice) => notice.tone === 'success'),
    false,
    'not configured is excluded from all-always-on success',
  );

  const providerTrue = summariseJobHealth({
    jobRunsByJob: deepFreeze({
      reconcile: [
        healthRow('reconcile', '2026-12-21T11:50:00.000Z', true, {
          backfilled: 1,
          deliveries_retried: 0,
          provider_configured: true,
        }),
      ],
    }),
    settings: OPEN_GATES,
    now,
  });
  assert.equal(
    providerTrue.rows.find((row) => row.job === 'reconcile').status,
    'OK',
  );
});

test('summariseJobHealth applies the stricter daily-digest staleness rule after scheduled time plus 2 hours', () => {
  const settings = deepFreeze({
    digest_enabled: true,
    digest_time: '08:00',
    alert_email: 'ops@example.com',
  });
  // 08:00 IST = 02:30 UTC; scheduled + 2 h = 04:30 UTC.
  const afterCutoff = new Date('2026-12-21T12:00:00.000Z');
  const stale = summariseJobHealth({
    jobRunsByJob: deepFreeze({
      'daily-digest': [healthRow('daily-digest', '2026-12-21T04:29:59.000Z', true)],
    }),
    settings,
    now: afterCutoff,
  });
  assert.equal(stale.rows.find((row) => row.job === 'daily-digest').status, 'Stale');
  const fresh = summariseJobHealth({
    jobRunsByJob: deepFreeze({
      'daily-digest': [healthRow('daily-digest', '2026-12-21T04:30:00.000Z', true)],
    }),
    settings,
    now: afterCutoff,
  });
  assert.equal(fresh.rows.find((row) => row.job === 'daily-digest').status, 'OK');

  const beforeCutoff = new Date('2026-12-21T04:00:00.000Z');
  const within26h = summariseJobHealth({
    jobRunsByJob: deepFreeze({
      'daily-digest': [healthRow('daily-digest', '2026-12-20T02:30:00.000Z', true)],
    }),
    settings,
    now: beforeCutoff,
  });
  assert.equal(within26h.rows.find((row) => row.job === 'daily-digest').status, 'OK');
  const over26h = summariseJobHealth({
    jobRunsByJob: deepFreeze({
      'daily-digest': [healthRow('daily-digest', '2026-12-20T01:59:59.000Z', true)],
    }),
    settings,
    now: beforeCutoff,
  });
  assert.equal(over26h.rows.find((row) => row.job === 'daily-digest').status, 'Stale');
});

test('summariseJobHealth marks a not_configured daily digest as Not configured, never OK', () => {
  const settings = deepFreeze({
    digest_enabled: true,
    digest_time: '08:00',
    alert_email: 'ops@example.com',
  });
  const now = new Date('2026-12-21T12:00:00.000Z');
  const result = summariseJobHealth({
    jobRunsByJob: deepFreeze({
      'daily-digest': [
        healthRow('daily-digest', '2026-12-21T04:30:00.000Z', true, {
          delivery_status: 'not_configured',
          sent: false,
        }),
      ],
    }),
    settings,
    now,
  });
  const digest = result.rows.find((row) => row.job === 'daily-digest');
  assert.equal(digest.status, 'Not configured');
  assert.notEqual(digest.status, 'OK');
  assert.equal(digest.notConfigured, true);
  assert.ok(digest.detail.includes('Email delivery not configured; no email was sent.'));
  assert.equal(result.allAlwaysOnOk, false);
  assert.ok(
    result.notices.some((notice) =>
      notice.text.includes('Some scheduled jobs are not configured'),
    ),
  );
  assert.equal(
    result.notices.some((notice) => notice.text.includes('Provider configuration is incomplete')),
    false,
  );

  const accepted = summariseJobHealth({
    jobRunsByJob: deepFreeze({
      'daily-digest': [
        healthRow('daily-digest', '2026-12-21T04:30:00.000Z', true, {
          delivery_status: 'provider_accepted',
          sent: true,
        }),
      ],
    }),
    settings,
    now,
  });
  const acceptedDigest = accepted.rows.find((row) => row.job === 'daily-digest');
  assert.equal(acceptedDigest.status, 'OK');
  assert.ok(
    acceptedDigest.detail.includes('Email accepted by provider (inbox delivery is not confirmed).'),
  );
});

test('safeJobDetailSummary reads only allowlisted keys with type and enum bounds', () => {
  assert.equal(
    safeJobDetailSummary('keep-warm', null),
    'Keeps the live call path warm so tools answer fast.',
  );
  assert.equal(safeJobDetailSummary('unknown-job', { retried: 1 }), null);
  assert.equal(safeJobDetailSummary('audio-archive', null), null);
  assert.equal(safeJobDetailSummary('audio-archive', {}), null);
  assert.equal(safeJobDetailSummary('daily-maintenance', null), null);

  const retry = safeJobDetailSummary('retry-events', {
    retried: 2,
    exhausted: 1,
    phone_e164: '+919999999999',
    raw_error: 'boom',
    email: 'x@example.com',
    answer_transcript: 'secret words',
  });
  assert.equal(
    retry,
    '2 retried, 1 exhausted after 5 tries. Failed incoming call results retry up to 5 times, then alert.',
  );
  for (const forbidden of ['+919999999999', 'boom', 'x@example.com', 'secret words']) {
    assert.equal(retry.includes(forbidden), false);
  }
  assert.equal(
    safeJobDetailSummary('retry-events', { retried: '2', exhausted: null }),
    'Failed incoming call results retry up to 5 times, then alert.',
  );
  assert.equal(
    safeJobDetailSummary('retry-events', { retried: -1, exhausted: 99.9 }),
    '0 retried, 99 exhausted after 5 tries. Failed incoming call results retry up to 5 times, then alert.',
  );

  const reconcile = safeJobDetailSummary('reconcile', {
    backfilled: 4,
    deliveries_retried: 2,
    provider_configured: false,
    phone_number: '+919000000000',
  });
  assert.ok(reconcile.includes('4 backfilled, 2 deliveries retried.'));
  assert.ok(reconcile.includes('Provider configuration is incomplete; no calls were checked.'));
  assert.ok(reconcile.includes('Backfills missing Sarvam calls'));
  assert.equal(reconcile.includes('+919000000000'), false);
  assert.equal(
    safeJobDetailSummary('reconcile', { provider_configured: 'no', backfilled: 1 }).includes(
      'Provider configuration',
    ),
    false,
    'provider_configured must be a boolean',
  );
  assert.ok(
    safeJobDetailSummary('lost-call-check', { missed_created: 3, provider_configured: false }).includes(
      '3 missed calls created.',
    ),
  );
  const audio = safeJobDetailSummary('audio-archive', {
    archived_count: 5,
    archive_bytes: 2048,
    cap_mb: 500,
    evicted_count: 2,
    pending_count: 1,
    secret: 'nope',
  });
  assert.equal(
    audio,
    '5 archived, 2 evicted (oldest unstarred first), 1 pending.',
  );
  const maintenance = safeJobDetailSummary('daily-maintenance', {
    raw_payloads_purged: 10,
    job_logs_purged: 20,
    db_percent: 12.5,
    storage_percent: 35,
    db_percent_overflow: 999,
  });
  assert.equal(
    maintenance,
    '10 raw payloads purged, 20 job records purged; database 12.5%, file storage 35%.',
  );
  assert.equal(
    safeJobDetailSummary('daily-maintenance', {
      raw_payloads_purged: 10,
      job_logs_purged: 20,
      db_percent: 150,
      storage_percent: 35,
    }),
    null,
    'out-of-bounds percent is ignored',
  );
  const weekly = safeJobDetailSummary('weekly-export', {
    copies_kept: 4,
    storage_copy: 'created',
    email_copy: 'accepted',
    trigger: 'weekly',
  });
  assert.equal(
    weekly,
    '4 of 4 copies kept; storage copy created; email copy accepted. Callers, calls (without transcripts), requests, callbacks and credit.',
  );
  assert.ok(
    safeJobDetailSummary('weekly-export', {
      copies_kept: 4,
      storage_copy: 'not-an-enum',
      email_copy: 'accepted',
    }).includes('storage copy not reported'),
  );
  assert.equal(
    safeJobDetailSummary('weekly-export', { copies_kept: 9 }),
    'Callers, calls (without transcripts), requests, callbacks and credit.',
  );
  assert.ok(safeJobDetailSummary('daily-digest', {}).includes('client\'s chosen time'));
  assert.ok(
    safeJobDetailSummary('daily-digest', { delivery_status: 'not_configured', sent: false }).includes(
      'Email delivery not configured; no email was sent.',
    ),
  );
  assert.ok(
    safeJobDetailSummary('daily-digest', { delivery_status: 'failed', sent: false }).includes(
      'Email delivery failed.',
    ),
  );
  assert.equal(
    safeJobDetailSummary('daily-digest', { delivery_status: 'ok', sent: 'yes' }).includes(
      'Email delivery',
    ),
    false,
  );
  assert.ok(safeJobDetailSummary('heartbeat', {}).includes('external uptime monitor'));
  assert.ok(safeJobDetailSummary('ticket-sla', null).includes('Near/past-due alerts'));
});

test('archiveSummary, maintenanceSummary and exportSummary sanitize detail and derive honest labels', () => {
  const archive = archiveSummary(
    deepFreeze({
      archived_count: 3,
      archive_bytes: 5 * 1024 * 1024,
      cap_mb: 500,
      evicted_count: 1,
      pending_count: 2,
      raw_detail: 'ignore me',
      phone_e164: '+919999999999',
    }),
    deepFreeze({ audio_mode: 'flagged_only', audio_archive_cap_mb: 400 }),
  );
  assert.equal(archive.hasDetail, true);
  assert.equal(archive.audioMode, 'flagged_only');
  assert.equal(archive.audioModeLabel, 'Flagged calls only');
  assert.equal(archive.archived_count, 3);
  assert.equal(archive.archive_bytes, 5 * 1024 * 1024);
  assert.equal(archive.cap_mb, 500);
  assert.equal(archive.cap_usage_percent, 1);
  assert.equal(archive.evicted_count, 1);
  assert.equal(archive.pending_count, 2);
  assert.equal(JSON.stringify(archive).includes('+919999999999'), false);
  const archiveEmpty = archiveSummary(null, { audio_mode: 'on_demand' });
  assert.equal(archiveEmpty.hasDetail, false);
  assert.equal(archiveEmpty.audioModeLabel, 'On demand (default)');
  assert.equal(archiveEmpty.cap_mb, 600);
  assert.equal(archiveEmpty.cap_usage_percent, null);
  assert.equal(archiveSummary({ archived_count: '3' }, {}).archived_count, null);

  const maintenance = maintenanceSummary(
    deepFreeze({
      raw_payloads_purged: 10,
      job_logs_purged: 2,
      db_percent: 80,
      storage_percent: 79.9,
      transcript_trimmed: 4,
      transcript_retention_days: 30,
      secret: 'hidden',
    }),
  );
  assert.equal(maintenance.hasDetail, true);
  assert.equal(maintenance.warning80, true);
  assert.equal(maintenance.transcript_trimmed, 4);
  assert.equal(maintenance.transcript_retention_days, 30);
  assert.equal(JSON.stringify(maintenance).includes('hidden'), false);
  assert.equal(maintenanceSummary({ db_percent: 79, storage_percent: 79 }).warning80, false);
  assert.equal(maintenanceSummary({ storage_percent: 85 }).warning80, true);
  assert.equal(maintenanceSummary({ db_percent: 101 }).db_percent, null);
  assert.equal(maintenanceSummary(null).hasDetail, false);
  assert.equal(maintenanceSummary(null).warning80, false);

  const exportOk = exportSummary(
    deepFreeze({
      copies_kept: 4,
      storage_copy: 'created',
      email_copy: 'accepted',
      trigger: 'manual',
      email: 'x@example.com',
    }),
  );
  assert.equal(exportOk.hasDetail, true);
  assert.equal(exportOk.copiesLabel, '4 of 4');
  assert.equal(exportOk.storageCopyLabel, 'Created');
  assert.equal(exportOk.emailCopyLabel, 'Provider accepted');
  assert.equal(exportOk.emailWarning, false);
  assert.equal(exportOk.warningCopy, '');
  assert.equal(exportOk.trigger, 'manual');
  assert.equal(JSON.stringify(exportOk).includes('x@example.com'), false);

  const exportNow = exportSummary({ copies_kept: 2, storage_copy: 'failed', email_copy: 'not_configured' });
  assert.equal(exportNow.storageCopyLabel, 'Failed');
  assert.equal(exportNow.emailCopyLabel, 'Not configured — no email sent');
  assert.equal(exportNow.emailWarning, true);
  assert.ok(exportNow.warningCopy.startsWith('Off-project copy was not sent: the email copy status is Not configured — no email sent.'));
  assert.ok(exportNow.warningCopy.includes('fix the email sender or developer recipient configuration'));
  const exportFailed = exportSummary({ email_copy: 'failed' });
  assert.equal(exportFailed.emailCopyLabel, 'Failed');
  assert.equal(exportFailed.emailWarning, true);
  assert.equal(exportFailed.copiesLabel, 'Copy count is reported by the weekly backup job.');
  assert.equal(exportFailed.storageCopyLabel, 'Not reported');
  assert.equal(exportSummary(null).hasDetail, false);
  assert.equal(exportSummary({ copies_kept: 7, storage_copy: 'nope', trigger: 'manual' }).copies_kept, null);
  assert.equal(exportSummary({ copies_kept: 7 }).copiesLabel, 'Copy count is reported by the weekly backup job.');
});

test('reports.mjs and safety-net.mjs stay dependency-free and free of framework, env, storage or network tokens', () => {
  const reports = read('src/lib/reports.mjs');
  const safety = read('src/lib/safety-net.mjs');
  for (const [name, source] of [
    ['reports.mjs', reports],
    ['safety-net.mjs', safety],
  ]) {
    assert.ok(!/^\s*import\s/m.test(source), `${name} must not import anything`);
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
      '@supabase',
      'dangerouslySetInnerHTML',
    ]) {
      assert.ok(!source.includes(forbidden), `${name} must not contain ${forbidden}`);
    }
    assert.ok(!/\bwindow\.[A-Za-z]/.test(source), `${name} must not access window`);
  }
});

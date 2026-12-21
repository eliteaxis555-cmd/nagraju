// Zero-dependency contract tests for Phase 7 pure follow-up browser helpers.
// Run with: node --test tests/phase7-ui-helpers.test.mjs
// Only Node builtins plus the pure module under test are imported; no network,
// database, env-file reads or installed packages are required.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  FOLLOWUP_KINDS,
  FOLLOWUP_STATUSES,
  FOLLOWUP_OPEN_STATUSES,
  FOLLOWUP_ACTION_LABELS,
  FOLLOWUP_KIND_LABELS,
  FOLLOWUP_STATUS_LABELS,
  FOLLOWUP_MODE_LABELS,
  DEFAULT_FOLLOWUP_FILTERS,
  canActOnFollowups,
  canManageTransferSettings,
  isViewerReadOnly,
  callbackGateStatus,
  effectiveModeLabel,
  followupModeNote,
  validateSnoozeMinutes,
  setTimeInputToIsoUtc,
  validateCloseNote,
  validateTransferSettingsForm,
  validateTransferEnableIntent,
  transferFormFromRow,
  buildFollowupUpdateBody,
  buildFollowupCallBody,
  buildTransferSettingsBody,
  mapFollowupActionError,
  buildFollowupsViewModel,
  isOverdue,
} from '../src/lib/followups.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const UUID_A = '11111111-1111-4111-8111-111111111111';
const UUID_B = '22222222-2222-4222-8222-222222222222';
const UUID_C = '33333333-3333-4333-8333-333333333333';

const NOW = new Date('2026-12-19T12:00:00.000Z');

const OPEN_GATE = Object.freeze({
  callback_auto_enabled: true,
  callback_start: '09:00',
  callback_end: '18:00',
  callback_days: [1, 2, 3, 4, 5, 6],
  callback_max_attempts: 3,
  callback_gap_minutes: 15,
  callback_max_days_ahead: 7,
  transfer_enabled: false,
});

const CLOSED_GATE = Object.freeze({
  callback_auto_enabled: false,
  callback_start: null,
  callback_end: null,
  callback_days: null,
  callback_max_attempts: null,
  callback_gap_minutes: null,
  callback_max_days_ahead: null,
  transfer_enabled: false,
});

function deepFreeze(value) {
  if (value === null || typeof value !== 'object') return value;
  for (const key of Object.keys(value)) deepFreeze(value[key]);
  return Object.freeze(value);
}

// ---------------------------------------------------------------------------
// Constants and capability helpers
// ---------------------------------------------------------------------------

test('constants and labels match the Phase 7 UI contract', () => {
  assert.deepEqual([...FOLLOWUP_KINDS], ['callback', 'message', 'missed_call', 'manual']);
  assert.deepEqual([...FOLLOWUP_STATUSES], [
    'scheduled',
    'dialing',
    'done',
    'missed',
    'needs_review',
    'superseded',
    'cancelled',
  ]);
  assert.deepEqual([...FOLLOWUP_OPEN_STATUSES], ['scheduled', 'dialing', 'needs_review', 'missed']);
  assert.deepEqual({ ...FOLLOWUP_KIND_LABELS }, {
    callback: 'Callback',
    message: 'Message',
    missed_call: 'Missed call',
    manual: 'Manual',
  });
  assert.deepEqual({ ...FOLLOWUP_STATUS_LABELS }, {
    scheduled: 'Scheduled',
    dialing: 'Dialing',
    done: 'Done',
    missed: 'Missed',
    needs_review: 'Needs review',
    superseded: 'Superseded',
    cancelled: 'Cancelled',
  });
  assert.deepEqual({ ...FOLLOWUP_MODE_LABELS }, { manual: 'Manual', auto: 'Auto' });
  assert.deepEqual({ ...DEFAULT_FOLLOWUP_FILTERS }, { kind: 'all', status: 'open', mode: 'all' });
  assert.equal(Object.isFrozen(DEFAULT_FOLLOWUP_FILTERS), true);
  assert.equal(FOLLOWUP_ACTION_LABELS.call_now, 'Call now');
  assert.equal(FOLLOWUP_ACTION_LABELS.snooze, 'Snooze');
  assert.equal(FOLLOWUP_ACTION_LABELS.set_time, 'Set time');
  assert.equal(FOLLOWUP_ACTION_LABELS.reassign, 'Reassign');
  assert.equal(FOLLOWUP_ACTION_LABELS.close, 'Close');
  assert.equal(FOLLOWUP_ACTION_LABELS.record_result, 'Record callback result');
});

test('capability helpers gate actions, transfer settings and viewer read-only', () => {
  for (const role of ['admin', 'manager', 'agent']) {
    assert.equal(canActOnFollowups(role), true, role);
    assert.equal(isViewerReadOnly(role), false, role);
  }
  for (const bad of ['viewer', 'owner', 'Admin', '', null, undefined, 42]) {
    assert.equal(canActOnFollowups(bad), false, String(bad));
  }
  for (const role of ['admin', 'manager']) {
    assert.equal(canManageTransferSettings(role), true, role);
  }
  for (const bad of ['agent', 'viewer', 'owner', '', null, undefined, 1]) {
    assert.equal(canManageTransferSettings(bad), false, String(bad));
  }
  assert.equal(isViewerReadOnly('viewer'), true);
  for (const bad of ['admin', 'manager', 'agent', 'Viewer', '', null, undefined]) {
    assert.equal(isViewerReadOnly(bad), false, String(bad));
  }
});

// ---------------------------------------------------------------------------
// Callback gate and effective mode
// ---------------------------------------------------------------------------

test('callbackGateStatus mirrors server gate completeness with missing field names and honest labels', () => {
  const allFields = [
    'callback_auto_enabled',
    'callback_start',
    'callback_end',
    'callback_days',
    'callback_max_attempts',
    'callback_gap_minutes',
    'callback_max_days_ahead',
  ];

  const empty = callbackGateStatus({});
  assert.equal(empty.gateOpen, false);
  assert.equal(empty.autoEnabled, false);
  assert.deepEqual(empty.missingFields, allFields);
  assert.equal(
    empty.label,
    'Automatic callbacks are off - manual staff tasks; the agent promises no time.',
  );

  for (const malformed of [null, undefined, 'nope', 42, [], true]) {
    const status = callbackGateStatus(malformed);
    assert.equal(status.gateOpen, false);
    assert.deepEqual(status.missingFields, allFields);
  }

  const autoOnly = callbackGateStatus({ callback_auto_enabled: true });
  assert.equal(autoOnly.autoEnabled, true);
  assert.equal(autoOnly.gateOpen, false);
  assert.deepEqual(autoOnly.missingFields, allFields.slice(1));

  const open = callbackGateStatus(OPEN_GATE);
  assert.equal(open.gateOpen, true);
  assert.equal(open.autoEnabled, true);
  assert.deepEqual(open.missingFields, []);
  assert.equal(
    open.label,
    'Automatic callbacks are on - due callbacks dial only inside the callback window.',
  );

  // Boundary values accepted by the server gate.
  const boundaries = callbackGateStatus({
    callback_auto_enabled: true,
    callback_start: '09:00:30',
    callback_end: '23:59',
    callback_days: [0],
    callback_max_attempts: 10,
    callback_gap_minutes: 1440,
    callback_max_days_ahead: 60,
  });
  assert.equal(boundaries.gateOpen, true);
  assert.deepEqual(boundaries.missingFields, []);

  const cases = [
    [{ ...OPEN_GATE, callback_start: '25:00' }, 'callback_start'],
    [{ ...OPEN_GATE, callback_start: '9:00' }, 'callback_start'],
    [{ ...OPEN_GATE, callback_start: null }, 'callback_start'],
    [{ ...OPEN_GATE, callback_end: '18:60' }, 'callback_end'],
    [{ ...OPEN_GATE, callback_days: [] }, 'callback_days'],
    [{ ...OPEN_GATE, callback_days: 'Mon' }, 'callback_days'],
    [{ ...OPEN_GATE, callback_days: [1, 7] }, 'callback_days'],
    [{ ...OPEN_GATE, callback_days: [1, -1] }, 'callback_days'],
    [{ ...OPEN_GATE, callback_days: [1.5] }, 'callback_days'],
    [{ ...OPEN_GATE, callback_days: ['1'] }, 'callback_days'],
    [{ ...OPEN_GATE, callback_max_attempts: 0 }, 'callback_max_attempts'],
    [{ ...OPEN_GATE, callback_max_attempts: 11 }, 'callback_max_attempts'],
    [{ ...OPEN_GATE, callback_max_attempts: '3' }, 'callback_max_attempts'],
    [{ ...OPEN_GATE, callback_gap_minutes: 0 }, 'callback_gap_minutes'],
    [{ ...OPEN_GATE, callback_gap_minutes: 1441 }, 'callback_gap_minutes'],
    [{ ...OPEN_GATE, callback_gap_minutes: null }, 'callback_gap_minutes'],
    [{ ...OPEN_GATE, callback_max_days_ahead: 0 }, 'callback_max_days_ahead'],
    [{ ...OPEN_GATE, callback_max_days_ahead: 61 }, 'callback_max_days_ahead'],
    [{ ...OPEN_GATE, callback_max_days_ahead: true }, 'callback_max_days_ahead'],
    [{ ...OPEN_GATE, callback_auto_enabled: false }, 'callback_auto_enabled'],
    [{ ...OPEN_GATE, callback_auto_enabled: 'true' }, 'callback_auto_enabled'],
  ];
  for (const [settings, missing] of cases) {
    const result = callbackGateStatus(settings);
    assert.equal(result.gateOpen, false, `expected closed for ${missing}`);
    assert.ok(
      result.missingFields.includes(missing),
      `missing fields ${JSON.stringify(result.missingFields)} should include ${missing}`,
    );
  }
});

test('effectiveModeLabel never shows Auto while the gate is closed', () => {
  assert.equal(effectiveModeLabel({ mode: 'auto' }, OPEN_GATE), 'Auto');
  assert.equal(effectiveModeLabel({ mode: 'auto' }, CLOSED_GATE), 'Manual (auto off)');
  assert.equal(effectiveModeLabel({ mode: 'auto' }, {}), 'Manual (auto off)');
  assert.equal(effectiveModeLabel({ mode: 'auto' }, null), 'Manual (auto off)');
  assert.equal(effectiveModeLabel({ mode: 'manual' }, OPEN_GATE), 'Manual');
  assert.equal(effectiveModeLabel({ mode: 'manual' }, CLOSED_GATE), 'Manual');
  assert.equal(effectiveModeLabel({}, OPEN_GATE), 'Manual');
  assert.equal(effectiveModeLabel(null, OPEN_GATE), 'Manual');
  assert.equal(effectiveModeLabel(undefined, OPEN_GATE), 'Manual');
});

test('followupModeNote returns honest manual-default and gate-open sentences', () => {
  const closed = followupModeNote(CLOSED_GATE);
  assert.match(closed, /manual staff task/i);
  assert.match(closed, /promises no time/i);
  assert.match(closed, /nobody is dialled automatically/i);
  assert.equal(followupModeNote({}), closed);
  const open = followupModeNote(OPEN_GATE);
  assert.match(open, /callback window/i);
  assert.match(open, /do-not-call/i);
  assert.notEqual(open, closed);
});

// ---------------------------------------------------------------------------
// Validators and IST set-time conversion
// ---------------------------------------------------------------------------

test('validateSnoozeMinutes accepts integers 1..1440 and rejects everything else', () => {
  assert.deepEqual(validateSnoozeMinutes(1), { ok: true, minutes: 1 });
  assert.deepEqual(validateSnoozeMinutes(15), { ok: true, minutes: 15 });
  assert.deepEqual(validateSnoozeMinutes(1440), { ok: true, minutes: 1440 });
  assert.deepEqual(validateSnoozeMinutes('1'), { ok: true, minutes: 1 });
  assert.deepEqual(validateSnoozeMinutes(' 30 '), { ok: true, minutes: 30 });
  assert.deepEqual(validateSnoozeMinutes('030'), { ok: true, minutes: 30 });

  for (const bad of [
    0,
    -1,
    1441,
    1.5,
    NaN,
    Infinity,
    '0',
    '1441',
    '1.5',
    '1e2',
    '+5',
    'abc',
    '',
    '   ',
    null,
    undefined,
    true,
    {},
    [],
  ]) {
    assert.deepEqual(validateSnoozeMinutes(bad), { ok: false, error: 'invalid_minutes' });
  }
});

test('setTimeInputToIsoUtc converts IST datetime-local to UTC with rollover and calendar checks', () => {
  assert.deepEqual(setTimeInputToIsoUtc('2026-12-19T10:00'), {
    ok: true,
    iso: '2026-12-19T04:30:00.000Z',
  });
  assert.deepEqual(setTimeInputToIsoUtc('2026-12-19T00:30'), {
    ok: true,
    iso: '2026-12-18T19:00:00.000Z',
  });
  assert.deepEqual(setTimeInputToIsoUtc('2026-12-18T23:59'), {
    ok: true,
    iso: '2026-12-18T18:29:00.000Z',
  });
  assert.deepEqual(setTimeInputToIsoUtc('2026-12-19T10:00:30'), {
    ok: true,
    iso: '2026-12-19T04:30:30.000Z',
  });
  assert.deepEqual(setTimeInputToIsoUtc('2024-02-29T12:00'), {
    ok: true,
    iso: '2024-02-29T06:30:00.000Z',
  });
  assert.deepEqual(setTimeInputToIsoUtc(' 2026-12-19T10:00 '), {
    ok: true,
    iso: '2026-12-19T04:30:00.000Z',
  });

  for (const bad of [
    '2026-02-29T10:00',
    '2026-13-01T10:00',
    '2026-00-10T10:00',
    '2026-12-32T10:00',
    '2026-04-31T10:00',
    '2026-12-19T24:00',
    '2026-12-19T10:60',
    '2026-12-19T10:00:60',
    '2026-12-19 10:00',
    '2026-12-19T10',
    '19-12-2026T10:00',
    '2026-12-19T10:00Z',
    '',
    '   ',
    'not-a-date',
    null,
    undefined,
    123,
    {},
  ]) {
    assert.deepEqual(setTimeInputToIsoUtc(bad), { ok: false, error: 'invalid_time' }, String(bad));
  }
});

test('validateCloseNote trims, allows empty as null and caps at 500 characters', () => {
  assert.deepEqual(validateCloseNote(null), { ok: true, note: null });
  assert.deepEqual(validateCloseNote(undefined), { ok: true, note: null });
  assert.deepEqual(validateCloseNote(''), { ok: true, note: null });
  assert.deepEqual(validateCloseNote('   '), { ok: true, note: null });
  assert.deepEqual(validateCloseNote('  Customer confirmed  '), {
    ok: true,
    note: 'Customer confirmed',
  });
  const atLimit = 'a'.repeat(500);
  assert.deepEqual(validateCloseNote(atLimit), { ok: true, note: atLimit });
  assert.deepEqual(validateCloseNote(`  ${atLimit}  `), { ok: true, note: atLimit });
  assert.deepEqual(validateCloseNote('a'.repeat(501)), { ok: false, error: 'invalid_note' });
  for (const bad of [123, true, {}, []]) {
    assert.deepEqual(validateCloseNote(bad), { ok: false, error: 'invalid_note' });
  }
});

// ---------------------------------------------------------------------------
// Transfer settings validation
// ---------------------------------------------------------------------------

test('validateTransferSettingsForm normalises provided fields and rejects unknown or invalid input', () => {
  assert.deepEqual(validateTransferSettingsForm({ transfer_enabled: false }), {
    ok: true,
    patch: { transfer_enabled: false },
  });
  assert.deepEqual(validateTransferSettingsForm({ large_order_rule_confirmed: true }), {
    ok: true,
    patch: { large_order_rule_confirmed: true },
  });

  for (const bad of [
    null,
    undefined,
    'x',
    42,
    [],
    {},
    { transfer_enabled: false, unexpected: 1 },
    { transfer_enabled: 'false' },
    { large_order_rule_confirmed: 1 },
    { transfer_number: 'abc' },
    { transfer_number: '+91123' },
    { transfer_number: '+0123456789' },
    { transfer_number: 919000000001 },
    { transfer_start: '9:00' },
    { transfer_start: '24:00' },
    { transfer_start: '09:60' },
    { transfer_end: '18:00:60' },
    { transfer_end: 900 },
    { transfer_days: [7] },
    { transfer_days: [-1] },
    { transfer_days: [1.5] },
    { transfer_days: ['1'] },
    { transfer_days: [1, 1] },
    { transfer_days: 'Mon' },
  ]) {
    const result = validateTransferSettingsForm(bad);
    assert.equal(result.ok, false, JSON.stringify(bad));
    assert.equal(result.error, 'invalid_payload', JSON.stringify(bad));
  }

  assert.deepEqual(validateTransferSettingsForm({ transfer_number: '  +919000000001  ' }), {
    ok: true,
    patch: { transfer_number: '+919000000001' },
  });
  assert.deepEqual(validateTransferSettingsForm({ transfer_number: '' }), {
    ok: true,
    patch: { transfer_number: null },
  });
  assert.deepEqual(validateTransferSettingsForm({ transfer_number: '   ' }), {
    ok: true,
    patch: { transfer_number: null },
  });
  assert.deepEqual(validateTransferSettingsForm({ transfer_number: null }), {
    ok: true,
    patch: { transfer_number: null },
  });
  assert.deepEqual(validateTransferSettingsForm({ transfer_start: '09:00' }), {
    ok: true,
    patch: { transfer_start: '09:00' },
  });
  assert.deepEqual(validateTransferSettingsForm({ transfer_start: '09:00:30' }), {
    ok: true,
    patch: { transfer_start: '09:00:30' },
  });
  assert.deepEqual(validateTransferSettingsForm({ transfer_end: '' }), {
    ok: true,
    patch: { transfer_end: null },
  });
  assert.deepEqual(validateTransferSettingsForm({ transfer_days: [6, 0] }), {
    ok: true,
    patch: { transfer_days: [0, 6] },
  });
  assert.deepEqual(validateTransferSettingsForm({ transfer_days: [] }), {
    ok: true,
    patch: { transfer_days: null },
  });
  assert.deepEqual(validateTransferSettingsForm({ transfer_days: null }), {
    ok: true,
    patch: { transfer_days: null },
  });
});

test('transferFormFromRow preserves stored HH:MM:SS times and normalises defaults', () => {
  const row = {
    transfer_enabled: true,
    transfer_number: '+919000000001',
    transfer_start: '09:00:30',
    transfer_end: '18:15:45',
    transfer_days: [1, 2, 5],
    large_order_rule_confirmed: true,
  };
  const form = transferFormFromRow(row);
  assert.deepEqual(form, {
    transfer_enabled: true,
    transfer_number: '+919000000001',
    transfer_start: '09:00:30',
    transfer_end: '18:15:45',
    transfer_days: [1, 2, 5],
    large_order_rule_confirmed: true,
  });
  assert.notEqual(form.transfer_days, row.transfer_days, 'transfer_days is copied');
  assert.equal(transferFormFromRow({ transfer_start: '09:00', transfer_end: '18:00' }).transfer_start, '09:00');
  assert.equal(transferFormFromRow({ transfer_start: '09:00', transfer_end: '18:00' }).transfer_end, '18:00');

  const defaults = {
    transfer_enabled: false,
    transfer_number: '',
    transfer_start: '',
    transfer_end: '',
    transfer_days: [],
    large_order_rule_confirmed: false,
  };
  assert.deepEqual(transferFormFromRow(null), defaults);
  assert.deepEqual(
    transferFormFromRow({
      transfer_enabled: 'true',
      transfer_number: 42,
      transfer_start: 5,
      transfer_end: null,
      transfer_days: 'Mon',
      large_order_rule_confirmed: 1,
    }),
    defaults,
  );
});

test('validateTransferSettingsForm and validateTransferEnableIntent enforce the enable completeness gate', () => {
  const completePatch = {
    transfer_enabled: true,
    transfer_number: '+919000000001',
    transfer_start: '09:00',
    transfer_end: '18:00',
    transfer_days: [1, 2, 3, 4, 5],
    large_order_rule_confirmed: false,
  };
  const complete = validateTransferSettingsForm(completePatch);
  assert.equal(complete.ok, true);
  assert.deepEqual(complete.patch, {
    transfer_enabled: true,
    transfer_number: '+919000000001',
    transfer_start: '09:00',
    transfer_end: '18:00',
    transfer_days: [1, 2, 3, 4, 5],
    large_order_rule_confirmed: false,
  });

  for (const incomplete of [
    { transfer_enabled: true },
    { transfer_enabled: true, transfer_number: '+919000000001' },
    {
      transfer_enabled: true,
      transfer_number: '+919000000001',
      transfer_start: '09:00',
      transfer_end: '18:00',
    },
    {
      transfer_enabled: true,
      transfer_number: '',
      transfer_start: '09:00',
      transfer_end: '18:00',
      transfer_days: [1],
    },
    {
      transfer_enabled: true,
      transfer_number: '+919000000001',
      transfer_start: '',
      transfer_end: '18:00',
      transfer_days: [1],
    },
    {
      transfer_enabled: true,
      transfer_number: '+919000000001',
      transfer_start: '09:00',
      transfer_end: null,
      transfer_days: [1],
    },
    {
      transfer_enabled: true,
      transfer_number: '+919000000001',
      transfer_start: '09:00',
      transfer_end: '18:00',
      transfer_days: [],
    },
  ]) {
    const result = validateTransferSettingsForm(incomplete);
    assert.equal(result.ok, false, JSON.stringify(incomplete));
    assert.equal(result.error, 'incomplete_transfer_gate');
  }

  // Enabling with existing complete settings in the current row is allowed.
  const alreadyComplete = {
    transfer_enabled: false,
    transfer_number: '+919000000002',
    transfer_start: '10:00',
    transfer_end: '17:00',
    transfer_days: [0, 1],
  };
  assert.deepEqual(validateTransferSettingsForm({ transfer_enabled: true }, alreadyComplete), {
    ok: true,
    patch: { transfer_enabled: true },
  });
  // Disabling is always allowed even when the current fields are blank.
  assert.deepEqual(validateTransferSettingsForm({ transfer_enabled: false }), {
    ok: true,
    patch: { transfer_enabled: false },
  });
  // Clearing a required field while enabled is refused.
  const enabledCurrent = { ...alreadyComplete, transfer_enabled: true };
  const clearing = validateTransferSettingsForm({ transfer_number: null }, enabledCurrent);
  assert.equal(clearing.ok, false);
  assert.equal(clearing.error, 'incomplete_transfer_gate');

  assert.deepEqual(validateTransferEnableIntent(completePatch, {}), {
    ok: true,
    missingFields: [],
  });
  const blocked = validateTransferEnableIntent({ transfer_enabled: true }, {});
  assert.equal(blocked.ok, false);
  assert.equal(blocked.error, 'incomplete_transfer_gate');
  assert.deepEqual(blocked.missingFields, [
    'transfer_number',
    'transfer_start',
    'transfer_end',
    'transfer_days',
  ]);
  assert.deepEqual(validateTransferEnableIntent({ transfer_enabled: false }, alreadyComplete), {
    ok: true,
    missingFields: [],
  });
  assert.deepEqual(validateTransferEnableIntent(completePatch, { transfer_enabled: true }), {
    ok: true,
    missingFields: [],
  });
});

// ---------------------------------------------------------------------------
// Request body builders
// ---------------------------------------------------------------------------

test('buildFollowupUpdateBody returns exact snooze, set_time, reassign and close bodies or null', () => {
  assert.deepEqual(buildFollowupUpdateBody(UUID_A, 'snooze', { minutes: 30 }), {
    followup_id: UUID_A,
    action: 'snooze',
    patch: { minutes: 30 },
  });
  assert.deepEqual(buildFollowupUpdateBody(UUID_A, 'snooze', { minutes: '15' }), {
    followup_id: UUID_A,
    action: 'snooze',
    patch: { minutes: 15 },
  });
  assert.equal(buildFollowupUpdateBody(UUID_A, 'snooze', { minutes: 0 }), null);
  assert.equal(buildFollowupUpdateBody(UUID_A, 'snooze', {}), null);

  assert.deepEqual(
    buildFollowupUpdateBody(UUID_A, 'set_time', { due_at: '2026-12-19T04:30:00.000Z' }),
    {
      followup_id: UUID_A,
      action: 'set_time',
      patch: { due_at: '2026-12-19T04:30:00.000Z' },
    },
  );
  assert.deepEqual(
    buildFollowupUpdateBody(UUID_A, 'set_time', { due_at: '2026-12-19T10:00:00+05:30' }),
    {
      followup_id: UUID_A,
      action: 'set_time',
      patch: { due_at: '2026-12-19T04:30:00.000Z' },
    },
  );
  assert.equal(buildFollowupUpdateBody(UUID_A, 'set_time', { due_at: 'not-a-date' }), null);
  assert.equal(buildFollowupUpdateBody(UUID_A, 'set_time', {}), null);

  assert.deepEqual(buildFollowupUpdateBody(UUID_A, 'reassign', { assigned_to: UUID_B }), {
    followup_id: UUID_A,
    action: 'reassign',
    patch: { assigned_to: UUID_B },
  });
  assert.deepEqual(buildFollowupUpdateBody(UUID_A, 'reassign', { assigned_to: null }), {
    followup_id: UUID_A,
    action: 'reassign',
    patch: { assigned_to: null },
  });
  assert.deepEqual(buildFollowupUpdateBody(UUID_A, 'reassign', { assigned_to: '' }), {
    followup_id: UUID_A,
    action: 'reassign',
    patch: { assigned_to: null },
  });
  assert.equal(buildFollowupUpdateBody(UUID_A, 'reassign', { assigned_to: 'nope' }), null);

  assert.deepEqual(buildFollowupUpdateBody(UUID_A, 'close', { note: '  Done  ' }), {
    followup_id: UUID_A,
    action: 'close',
    patch: { note: 'Done' },
  });
  assert.deepEqual(buildFollowupUpdateBody(UUID_A, 'close', { note: null }), {
    followup_id: UUID_A,
    action: 'close',
    patch: {},
  });
  assert.deepEqual(buildFollowupUpdateBody(UUID_A, 'close', {}), {
    followup_id: UUID_A,
    action: 'close',
    patch: {},
  });
  assert.deepEqual(buildFollowupUpdateBody(UUID_A, 'close', { note: '   ' }), {
    followup_id: UUID_A,
    action: 'close',
    patch: {},
  });
  assert.equal(buildFollowupUpdateBody(UUID_A, 'close', { note: 'a'.repeat(501) }), null);

  assert.equal(buildFollowupUpdateBody('not-a-uuid', 'snooze', { minutes: 30 }), null);
  assert.equal(buildFollowupUpdateBody(null, 'snooze', { minutes: 30 }), null);
  assert.equal(buildFollowupUpdateBody(UUID_A, 'close_all', {}), null);
  assert.equal(buildFollowupUpdateBody(UUID_A, 'call_now', {}), null);
});

test('buildFollowupCallBody builds call_now/record_result and never sends outcome without connected', () => {
  assert.deepEqual(buildFollowupCallBody(UUID_A, 'call_now'), {
    followup_id: UUID_A,
    action: 'call_now',
  });
  assert.deepEqual(buildFollowupCallBody(UUID_A, 'call_now', { ignored: true, connected: false }), {
    followup_id: UUID_A,
    action: 'call_now',
  });
  assert.equal(buildFollowupCallBody('bad-id', 'call_now'), null);
  assert.equal(buildFollowupCallBody(UUID_A, 'unknown'), null);
  assert.equal(buildFollowupCallBody(UUID_A, 'snooze'), null);

  assert.deepEqual(buildFollowupCallBody(UUID_A, 'record_result', { connected: true }), {
    followup_id: UUID_A,
    action: 'record_result',
    connected: true,
  });
  assert.deepEqual(buildFollowupCallBody(UUID_A, 'record_result', { connected: false }), {
    followup_id: UUID_A,
    action: 'record_result',
    connected: false,
  });
  assert.deepEqual(
    buildFollowupCallBody(UUID_A, 'record_result', {
      connected: true,
      outcome: 'INFO_GIVEN',
      note: '  Spoke to customer  ',
    }),
    {
      followup_id: UUID_A,
      action: 'record_result',
      connected: true,
      outcome: 'info_given',
      note: 'Spoke to customer',
    },
  );
  assert.deepEqual(
    buildFollowupCallBody(UUID_A, 'record_result', {
      connected: true,
      call_id: UUID_B,
      outcome: 'ticket_created',
      note: 'Note',
    }),
    {
      followup_id: UUID_A,
      action: 'record_result',
      connected: true,
      call_id: UUID_B,
      outcome: 'ticket_created',
      note: 'Note',
    },
  );
  // Empty optional strings are omitted rather than sent as empty values.
  assert.deepEqual(
    buildFollowupCallBody(UUID_A, 'record_result', {
      connected: true,
      outcome: '',
      note: '   ',
      call_id: null,
    }),
    { followup_id: UUID_A, action: 'record_result', connected: true },
  );

  // Outcome is only allowed with connected true and must be an allowed value.
  assert.equal(
    buildFollowupCallBody(UUID_A, 'record_result', { connected: false, outcome: 'info_given' }),
    null,
  );
  assert.equal(
    buildFollowupCallBody(UUID_A, 'record_result', { connected: false, outcome: '' }),
    null,
  );
  assert.deepEqual(
    buildFollowupCallBody(UUID_A, 'record_result', { connected: false, outcome: null }),
    { followup_id: UUID_A, action: 'record_result', connected: false },
  );
  assert.equal(
    buildFollowupCallBody(UUID_A, 'record_result', { connected: true, outcome: 'made_up' }),
    null,
  );
  assert.equal(buildFollowupCallBody(UUID_A, 'record_result', {}), null);
  assert.equal(buildFollowupCallBody(UUID_A, 'record_result', { connected: 'true' }), null);
  assert.equal(buildFollowupCallBody(UUID_A, 'record_result', null), null);
  assert.equal(
    buildFollowupCallBody(UUID_A, 'record_result', { connected: true, call_id: 'not-a-uuid' }),
    null,
  );
  assert.equal(
    buildFollowupCallBody(UUID_A, 'record_result', { connected: true, note: 'a'.repeat(501) }),
    null,
  );
  assert.equal(
    buildFollowupCallBody(UUID_A, 'record_result', { connected: true, note: 42 }),
    null,
  );
});

test('buildTransferSettingsBody wraps plain object patches and rejects non-objects', () => {
  assert.deepEqual(buildTransferSettingsBody({ transfer_enabled: false }), {
    patch: { transfer_enabled: false },
  });
  assert.deepEqual(buildTransferSettingsBody({ transfer_days: [1, 2] }), {
    patch: { transfer_days: [1, 2] },
  });
  for (const bad of [null, undefined, 'x', 42, true, []]) {
    assert.equal(buildTransferSettingsBody(bad), null);
  }
});

// ---------------------------------------------------------------------------
// Safe error mapping
// ---------------------------------------------------------------------------

test('mapFollowupActionError maps known codes to safe human messages without echoing raw text', () => {
  const required = [
    'provider_not_configured',
    'contact_not_callable',
    'followup_dialing',
    'followup_not_found',
    'invalid_request',
    'invalid_payload',
    'forbidden',
    'network_error',
    'invalid_response',
    'internal_error',
  ];
  for (const code of required) {
    const message = mapFollowupActionError(code);
    assert.equal(typeof message, 'string', code);
    assert.ok(message.length > 10, code);
    assert.equal(message.includes(code), false, `${code} must not echo raw code`);
  }
  assert.equal(
    mapFollowupActionError('provider_not_configured'),
    'Calling is not configured or the provider is not ready — no call was placed.',
  );
  assert.equal(
    mapFollowupActionError('contact_not_callable'),
    'This contact cannot be called (do-not-call/blocked).',
  );
  assert.equal(mapFollowupActionError('followup_dialing'), 'This follow-up is already dialing.');
  assert.match(mapFollowupActionError('followup_not_found'), /no longer exists/i);
  assert.match(mapFollowupActionError('forbidden'), /permission/i);
  assert.match(mapFollowupActionError('network_error'), /reach the server/i);

  const generic = mapFollowupActionError('');
  assert.equal(generic, 'Something went wrong. Try again.');
  assert.equal(mapFollowupActionError('internal_error'), generic);
  assert.equal(mapFollowupActionError('invalid_response'), generic);
  for (const bad of [
    null,
    undefined,
    42,
    {},
    [],
    '+919000000001',
    'error with phone +919000000001',
    'service_role_failure',
    'token=abc123',
  ]) {
    const message = mapFollowupActionError(bad);
    assert.equal(typeof message, 'string');
    assert.equal(message.includes('+919000000001'), false);
    assert.equal(message.includes('service_role'), false);
    assert.equal(message.includes('token'), false);
    assert.equal(message, generic);
  }
});

// ---------------------------------------------------------------------------
// View model
// ---------------------------------------------------------------------------

function makeViewModelInput() {
  return {
    followups: [
      {
        id: 'f-overdue',
        contact_id: 'c1',
        ticket_id: 't1',
        kind: 'callback',
        status: 'scheduled',
        mode: 'auto',
        phone_e164: '+919000000001',
        requested_text: '  Call after 4pm  ',
        due_at: '2026-12-19T10:00:00.000Z',
        requested_due_at: '2026-12-19T09:00:00.000Z',
        adjusted: true,
        needs_review: false,
        attempts: 2,
        source_call_id: 'call-src',
        done_call_id: null,
        assigned_to: 'p1',
        note: 'Prefers Telugu',
        created_at: '2026-12-19T08:00:00.000Z',
        updated_at: '2026-12-19T09:00:00.000Z',
        auto_prepared_at: null,
        last_attempt_id: 'att-1',
        last_attempt_at: '2026-12-19T10:05:00.000Z',
        last_error_code: 'provider_error',
        result_outcome: null,
      },
      {
        id: 'f-future',
        contact_id: 'c2',
        kind: 'callback',
        status: 'scheduled',
        mode: 'manual',
        phone_e164: '+919000000002',
        requested_text: 'Later today',
        due_at: '2026-12-19T14:00:00.000Z',
        created_at: '2026-12-19T07:00:00.000Z',
      },
      {
        id: 'f-notime',
        contact_id: 'c3',
        kind: 'message',
        status: 'scheduled',
        mode: 'manual',
        phone_e164: '+91******0003',
        requested_text: '   ',
        due_at: null,
        created_at: '2026-12-19T06:00:00.000Z',
      },
      {
        id: 'f-dialing',
        contact_id: 'c1',
        kind: 'callback',
        status: 'dialing',
        mode: 'manual',
        phone_e164: '+919000000001',
        requested_text: 'Dialing now',
        due_at: '2026-12-19T11:00:00.000Z',
        attempts: 1,
        created_at: '2026-12-19T11:00:00.000Z',
      },
      {
        id: 'f-missed',
        contact_id: 'c4',
        kind: 'missed_call',
        status: 'needs_review',
        mode: 'auto',
        phone_e164: '+919000000004',
        requested_text: 'Missed call',
        due_at: '2026-12-19T12:00:00.000Z',
        needs_review: true,
        created_at: '2026-12-19T05:00:00.000Z',
      },
      {
        id: 'f-done-new',
        contact_id: 'c2',
        kind: 'callback',
        status: 'done',
        mode: 'manual',
        phone_e164: '+919000000002',
        requested_text: 'Done new',
        due_at: '2026-12-18T10:00:00.000Z',
        result_outcome: 'info_given',
        done_call_id: 'call-done',
        created_at: '2026-12-18T12:00:00.000Z',
        updated_at: '2026-12-18T13:00:00.000Z',
      },
      {
        id: 'f-done-old',
        contact_id: 'c3',
        kind: 'callback',
        status: 'cancelled',
        mode: 'manual',
        phone_e164: '+91******0003',
        requested_text: 'Cancelled old',
        due_at: '2026-12-17T10:00:00.000Z',
        created_at: '2026-12-17T12:00:00.000Z',
      },
    ],
    contactsById: {
      c1: { id: 'c1', name: 'Asha Rao', phone_e164: '+919000000001' },
      c2: { id: 'c2', name: 'Bala' },
    },
    profilesById: {
      p1: { id: 'p1', full_name: 'Ravi Kumar', role: 'agent', active: true },
    },
    settings: OPEN_GATE,
  };
}

test('isOverdue is true only for open statuses with an earlier finite due time', () => {
  const now = NOW.getTime();
  assert.equal(isOverdue('2026-12-19T11:59:59.000Z', now, 'scheduled'), true);
  assert.equal(isOverdue('2026-12-19T12:00:00.000Z', now, 'scheduled'), false);
  assert.equal(isOverdue('2026-12-19T12:00:01.000Z', now, 'scheduled'), false);
  assert.equal(isOverdue('2026-12-19T11:00:00.000Z', now, 'dialing'), true);
  assert.equal(isOverdue('2026-12-19T11:00:00.000Z', now, 'needs_review'), true);
  assert.equal(isOverdue('2026-12-19T11:00:00.000Z', now, 'missed'), true);
  assert.equal(isOverdue('2026-12-19T11:00:00.000Z', now, 'done'), false);
  assert.equal(isOverdue('2026-12-19T11:00:00.000Z', now, 'cancelled'), false);
  assert.equal(isOverdue('2026-12-19T11:00:00.000Z', now, 'superseded'), false);
  assert.equal(isOverdue(null, now, 'scheduled'), false);
  assert.equal(isOverdue('not-a-date', now, 'scheduled'), false);
  assert.equal(isOverdue('2026-12-19T11:00:00.000Z', NaN, 'scheduled'), false);
  assert.equal(isOverdue('2026-12-19T11:00:00.000Z', now, null), false);
  assert.equal(isOverdue(new Date('2026-12-19T11:00:00.000Z'), NOW, 'scheduled'), true);
});

test('buildFollowupsViewModel defaults to open rows sorted due ascending with no-time last and tie created ascending', () => {
  const input = deepFreeze(makeViewModelInput());
  const before = JSON.stringify(input);
  const view = buildFollowupsViewModel(input, { now: NOW, filters: DEFAULT_FOLLOWUP_FILTERS });
  assert.equal(JSON.stringify(input), before, 'input must not be mutated');

  assert.deepEqual(
    view.rows.map((row) => row.id),
    ['f-overdue', 'f-dialing', 'f-missed', 'f-future', 'f-notime'],
  );
  assert.deepEqual(view.filters, { kind: 'all', status: 'open', mode: 'all' });
  assert.equal(view.now, NOW.toISOString());

  const first = view.rows[0];
  assert.deepEqual(first, {
    id: 'f-overdue',
    contact_id: 'c1',
    ticket_id: 't1',
    kind: 'callback',
    status: 'scheduled',
    mode: 'auto',
    effective_mode_label: 'Auto',
    phone_e164: '+919000000001',
    requested_text: '  Call after 4pm  ',
    due_at: '2026-12-19T10:00:00.000Z',
    requested_due_at: '2026-12-19T09:00:00.000Z',
    adjusted: true,
    needs_review: false,
    attempts: 2,
    source_call_id: 'call-src',
    done_call_id: null,
    assigned_to: 'p1',
    assignee_name: 'Ravi Kumar',
    note: 'Prefers Telugu',
    created_at: '2026-12-19T08:00:00.000Z',
    updated_at: '2026-12-19T09:00:00.000Z',
    auto_prepared_at: null,
    last_attempt_id: 'att-1',
    last_attempt_at: '2026-12-19T10:05:00.000Z',
    last_error_code: 'provider_error',
    result_outcome: null,
    is_open: true,
    overdue: true,
    due_label: '2026-12-19T10:00:00.000Z',
    contact_name: 'Asha Rao',
    requested_label: 'Call after 4pm',
  });

  const noTime = view.rows.find((row) => row.id === 'f-notime');
  assert.equal(noTime.due_label, null);
  assert.equal(noTime.due_at, null);
  assert.equal(noTime.overdue, false);
  assert.equal(noTime.is_open, true);
  assert.equal(noTime.requested_text, '   ');
  assert.equal(noTime.requested_label, 'No request text');
  assert.equal(noTime.contact_name, null);
  assert.equal(noTime.assignee_name, null);
  // View-supplied phone value is passed through untouched (viewer masking is SQL).
  assert.equal(noTime.phone_e164, '+91******0003');

  const future = view.rows.find((row) => row.id === 'f-future');
  assert.equal(future.overdue, false);
  assert.equal(future.effective_mode_label, 'Manual');
  assert.equal(future.requested_label, 'Later today');
  assert.equal(future.contact_name, 'Bala');

  assert.deepEqual(view.counts, {
    total: 5,
    open: 5,
    callbacks: 3,
    messages: 1,
    missed: 1,
    manual: 3,
    overdue: 2,
    no_time: 1,
    auto_effective: 2,
  });
});

test('buildFollowupsViewModel sorts closed rows newest first and supports kind/status/mode filters', () => {
  const input = makeViewModelInput();

  const all = buildFollowupsViewModel(input, {
    now: NOW,
    filters: { kind: 'all', status: 'all', mode: 'all' },
  });
  assert.deepEqual(
    all.rows.map((row) => row.id),
    ['f-overdue', 'f-dialing', 'f-missed', 'f-future', 'f-notime', 'f-done-new', 'f-done-old'],
  );
  const closed = all.rows.filter((row) => !row.is_open);
  assert.deepEqual(closed.map((row) => row.id), ['f-done-new', 'f-done-old']);
  assert.equal(closed[0].result_outcome, 'info_given');
  assert.equal(closed[0].done_call_id, 'call-done');
  assert.equal(closed[0].overdue, false);
  assert.deepEqual(all.counts, {
    total: 7,
    open: 5,
    callbacks: 3,
    messages: 1,
    missed: 1,
    manual: 5,
    overdue: 2,
    no_time: 1,
    auto_effective: 2,
  });

  const callbacks = buildFollowupsViewModel(input, {
    now: NOW,
    filters: { kind: 'callback', status: 'open', mode: 'all' },
  });
  assert.deepEqual(callbacks.rows.map((row) => row.id), ['f-overdue', 'f-dialing', 'f-future']);

  const messages = buildFollowupsViewModel(input, {
    now: NOW,
    filters: { kind: 'message', status: 'open', mode: 'all' },
  });
  assert.deepEqual(messages.rows.map((row) => row.id), ['f-notime']);

  const done = buildFollowupsViewModel(input, {
    now: NOW,
    filters: { kind: 'all', status: 'done', mode: 'all' },
  });
  assert.deepEqual(done.rows.map((row) => row.id), ['f-done-new']);
  assert.deepEqual(done.counts, {
    total: 1,
    open: 0,
    callbacks: 0,
    messages: 0,
    missed: 0,
    manual: 1,
    overdue: 0,
    no_time: 0,
    auto_effective: 0,
  });

  const auto = buildFollowupsViewModel(input, {
    now: NOW,
    filters: { kind: 'all', status: 'open', mode: 'auto' },
  });
  assert.deepEqual(auto.rows.map((row) => row.id), ['f-overdue', 'f-missed']);

  const manual = buildFollowupsViewModel(input, {
    now: NOW,
    filters: { kind: 'all', status: 'open', mode: 'manual' },
  });
  assert.deepEqual(manual.rows.map((row) => row.id), ['f-dialing', 'f-future', 'f-notime']);

  // Invalid filter values fall back to safe defaults.
  const fallback = buildFollowupsViewModel(input, {
    now: NOW,
    filters: { kind: 'bogus', status: 'bogus', mode: 'bogus' },
  });
  assert.deepEqual(fallback.filters, { kind: 'all', status: 'open', mode: 'all' });
  assert.equal(fallback.rows.length, 5);
});

test('buildFollowupsViewModel never shows effective Auto while the gate is closed', () => {
  const input = { ...makeViewModelInput(), settings: CLOSED_GATE };
  const view = buildFollowupsViewModel(input, {
    now: NOW,
    filters: { kind: 'all', status: 'open', mode: 'all' },
  });
  for (const row of view.rows) {
    if (row.id === 'f-future' || row.id === 'f-notime' || row.id === 'f-dialing') {
      assert.equal(row.effective_mode_label, 'Manual');
    } else {
      assert.equal(row.effective_mode_label, 'Manual (auto off)');
    }
  }
  assert.equal(view.counts.auto_effective, 0);
  assert.equal(view.counts.manual, 3);
});

test('buildFollowupsViewModel tolerates malformed input and maps Map lookup structures', () => {
  for (const malformed of [
    null,
    undefined,
    'x',
    42,
    [],
    { followups: 'bad' },
    { followups: [null, 'x', 42, [], { id: 'ok', kind: 'manual', status: 'scheduled' }] },
  ]) {
    const view = buildFollowupsViewModel(malformed, { now: NOW });
    assert.ok(Array.isArray(view.rows));
    assert.equal(typeof view.counts.total, 'number');
  }

  const view = buildFollowupsViewModel(
    {
      followups: [
        {
          id: 'f-map',
          contact_id: 'c1',
          kind: 'manual',
          status: 'scheduled',
          mode: 'manual',
          phone_e164: '+919000000009',
          attempts: '3',
          created_at: '2026-12-19T08:00:00.000Z',
        },
        { id: 'f-bad-date', kind: 'manual', status: 'scheduled', due_at: 'not-a-date' },
        { id: 'f-no-status' },
      ],
      contactsById: new Map([['c1', { name: 'Map Contact' }]]),
      profilesById: new Map(),
      settings: null,
    },
    { now: NOW },
  );
  const mapped = view.rows.find((row) => row.id === 'f-map');
  assert.equal(mapped.contact_name, 'Map Contact');
  assert.equal(mapped.attempts, 3);
  assert.equal(mapped.effective_mode_label, 'Manual');
  assert.equal(mapped.phone_e164, '+919000000009');
  const badDate = view.rows.find((row) => row.id === 'f-bad-date');
  assert.equal(badDate.overdue, false);
  assert.equal(badDate.due_label, 'not-a-date');
  assert.equal(badDate.requested_label, 'No request text');
});

// ---------------------------------------------------------------------------
// Static purity scan
// ---------------------------------------------------------------------------

test('src/lib/followups.mjs is dependency-free and free of framework, env, network and storage tokens', () => {
  const source = read('src/lib/followups.mjs');
  assert.ok(!/^\s*import\s/m.test(source), 'must have no imports');
  assert.ok(!/@supabase/.test(source));
  assert.ok(!/from\s+['"]react['"]/.test(source));
  assert.ok(!/from\s+['"]next(\/|['"])/.test(source));
  assert.ok(!/from\s+['"]node:/.test(source));
  assert.ok(!source.includes('process.env'));
  assert.ok(!source.includes('fetch('));
  assert.ok(!source.includes('console'));
  assert.ok(!source.includes('localStorage'));
  assert.ok(!source.includes('sessionStorage'));
  assert.ok(!/service_role/i.test(source));
  assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(source));
  assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(source));
  assert.ok(!/Bearer [A-Za-z0-9._~-]{10,}/.test(source));
  for (const exportName of [
    'FOLLOWUP_KINDS',
    'FOLLOWUP_STATUSES',
    'FOLLOWUP_OPEN_STATUSES',
    'FOLLOWUP_ACTION_LABELS',
    'FOLLOWUP_KIND_LABELS',
    'FOLLOWUP_STATUS_LABELS',
    'FOLLOWUP_MODE_LABELS',
    'DEFAULT_FOLLOWUP_FILTERS',
    'canActOnFollowups',
    'canManageTransferSettings',
    'isViewerReadOnly',
    'callbackGateStatus',
    'effectiveModeLabel',
    'followupModeNote',
    'validateSnoozeMinutes',
    'setTimeInputToIsoUtc',
    'validateCloseNote',
    'validateTransferSettingsForm',
    'validateTransferEnableIntent',
    'transferFormFromRow',
    'buildFollowupUpdateBody',
    'buildFollowupCallBody',
    'buildTransferSettingsBody',
    'mapFollowupActionError',
    'buildFollowupsViewModel',
    'isOverdue',
  ]) {
    assert.ok(source.includes(exportName), `module should export/use ${exportName}`);
  }
});

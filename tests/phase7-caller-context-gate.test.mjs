// Zero-dependency tests for the additive migration 016 marker-gated
// hook-full caller-context transfer gating (FOLLOW-01, FOLLOW-09, LIVE-05,
// CALLER-04, T-7-11).
// Run with: node --test tests/phase7-caller-context-gate.test.mjs
//
// No network, database, credentials or env reads. Synthetic phones
// (`+9190000000xx`) and names only. Existing tests/phase4-caller-context.test.mjs
// keeps proving legacy bundles without the transfer_gate marker.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CALLER_CONTEXT_VARIABLE_NAMES,
  buildCallerContextVariables,
  selectRotaTransfer,
} from '../supabase/functions/_shared/caller-context.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const NINE_KEYS = [
  'caller_name',
  'caller_known',
  'language',
  'previous_summary',
  'open_ticket',
  'business_status',
  'transfer_available',
  'transfer_number',
  'is_blocked',
];

const FRIDAY_HOURS_OPEN = [
  { day_of_week: 5, open_time: '09:00:00', close_time: '18:00:00', closed: false },
];
const FRIDAY_HOURS_LATE = [
  { day_of_week: 5, open_time: '09:00:00', close_time: '22:00:00', closed: false },
];

function istMs(localDateTime) {
  return Date.parse(localDateTime + '+05:30');
}

function deepFreeze(value) {
  if (value === null || typeof value !== 'object') return value;
  for (const key of Object.keys(value)) deepFreeze(value[key]);
  return Object.freeze(value);
}

function makeMarkerSettings(overrides = {}) {
  return {
    transfer_enabled: true,
    transfer_gate: true,
    transfer_number: '+919000000002',
    transfer_start: '10:00:00',
    transfer_end: '18:00:00',
    transfer_days: [5],
    large_order_rule_confirmed: false,
    timezone: 'Asia/Kolkata',
    ...overrides,
  };
}

function makeLegacySettings(overrides = {}) {
  return {
    transfer_enabled: true,
    timezone: 'Asia/Kolkata',
    ...overrides,
  };
}

function makeStaff(overrides = {}) {
  return {
    name: 'Front Desk',
    phone_e164: '+91 90000 00002',
    days: [5],
    from_time: '10:00:00',
    to_time: '18:00:00',
    rank: 1,
    active: true,
    ...overrides,
  };
}

function makeBundle(overrides = {}) {
  return {
    contact: null,
    open_ticket: null,
    business_hours: FRIDAY_HOURS_OPEN,
    holidays: [],
    staff_directory: [makeStaff()],
    settings: makeMarkerSettings(),
    ...overrides,
  };
}

const NONE = { available: 'no', number: '' };
const YES_FRONT = { available: 'yes', number: '+919000000002' };

// ---------------------------------------------------------------------------
// Legacy bundles (no transfer_gate marker) keep Phase 4 behaviour
// ---------------------------------------------------------------------------

test('1. legacy settings without transfer_gate marker still transfer using existing Phase 4 rota behaviour', () => {
  for (const marker of [undefined, false]) {
    const settings = makeLegacySettings();
    if (marker !== undefined) settings.transfer_gate = marker;
    const bundle = makeBundle({ settings });
    assert.deepEqual(
      selectRotaTransfer(bundle, istMs('2026-12-18T12:00:00'), 'open'),
      YES_FRONT,
      `marker=${JSON.stringify(marker)}`,
    );
  }

  // Legacy settings have no destination/hours at all; they still take the old path.
  const legacyOnly = makeBundle({
    settings: makeLegacySettings({ transfer_number: undefined, transfer_start: undefined }),
  });
  assert.deepEqual(
    selectRotaTransfer(legacyOnly, istMs('2026-12-18T12:11:00'), 'open'),
    YES_FRONT,
  );

  // Existing legacy gates still apply: disabled, closed/holiday, blocked, no rota.
  assert.deepEqual(
    selectRotaTransfer(
      makeBundle({ settings: makeLegacySettings({ transfer_enabled: false }) }),
      istMs('2026-12-18T12:00:00'),
      'open',
    ),
    NONE,
  );
  assert.deepEqual(
    selectRotaTransfer(makeBundle({ settings: makeLegacySettings() }), istMs('2026-12-18T12:00:00'), 'closed'),
    NONE,
  );
  assert.deepEqual(
    selectRotaTransfer(makeBundle({ settings: makeLegacySettings() }), istMs('2026-12-18T12:00:00'), 'holiday'),
    NONE,
  );
  assert.deepEqual(
    selectRotaTransfer(
      makeBundle({ settings: makeLegacySettings(), contact: { blocked: true } }),
      istMs('2026-12-18T12:00:00'),
      'open',
    ),
    NONE,
  );
  assert.deepEqual(
    selectRotaTransfer(
      makeBundle({ settings: makeLegacySettings(), staff_directory: [] }),
      istMs('2026-12-18T10:00:00'),
      'open',
    ),
    NONE,
  );

  const vars = buildCallerContextVariables(
    makeBundle({ settings: makeLegacySettings() }),
    istMs('2026-12-18T12:00:00'),
  );
  assert.deepEqual(Object.keys(vars), NINE_KEYS);
  assert.equal(vars.transfer_available, 'yes');
  assert.equal(vars.transfer_number, '+919000000002');
});

// ---------------------------------------------------------------------------
// Marker-gated strict transfer behaviour
// ---------------------------------------------------------------------------

test('2. marker true complete + within window + rota returns yes with lowest-rank deterministic tie-breaks', () => {
  const completeBundle = makeBundle();
  assert.deepEqual(
    selectRotaTransfer(completeBundle, istMs('2026-12-18T12:00:00'), 'open'),
    YES_FRONT,
  );

  // Lowest rank wins.
  const ranked = makeBundle({
    staff_directory: [
      makeStaff({ name: 'Front Desk', phone_e164: '+91 90000 00002', rank: 2 }),
      makeStaff({ name: 'Backup Desk', phone_e164: '+91 90000 00003', rank: 1 }),
    ],
  });
  assert.deepEqual(
    selectRotaTransfer(ranked, istMs('2026-12-18T12:00:00'), 'open'),
    { available: 'yes', number: '+919000000003' },
  );

  // Same rank: name ascending wins.
  const tieName = makeBundle({
    staff_directory: [
      makeStaff({ name: 'Zeta', phone_e164: '+91 90000 00002', rank: 1 }),
      makeStaff({ name: 'Alpha', phone_e164: '+91 90000 00003', rank: 1 }),
    ],
  });
  assert.deepEqual(
    selectRotaTransfer(tieName, istMs('2026-12-18T12:00:00'), 'open'),
    { available: 'yes', number: '+919000000003' },
  );

  // Same rank and same name: normalized lower phone wins.
  const tiePhone = makeBundle({
    staff_directory: [
      makeStaff({ name: 'Alpha', phone_e164: '9000000003', rank: 1 }),
      makeStaff({ name: 'Alpha', phone_e164: '9000000002', rank: 1 }),
    ],
  });
  assert.deepEqual(
    selectRotaTransfer(tiePhone, istMs('2026-12-18T12:00:00'), 'open'),
    { available: 'yes', number: '+919000000002' },
  );

  // Normalization still applies to the chosen row.
  const normalized = makeBundle({
    staff_directory: [makeStaff({ phone_e164: '9000000002' })],
  });
  assert.deepEqual(
    selectRotaTransfer(normalized, istMs('2026-12-18T12:00:00'), 'open'),
    YES_FRONT,
  );

  // Unknown business status is not closed/holiday, so complete gated rota still allows.
  assert.deepEqual(
    selectRotaTransfer(completeBundle, istMs('2026-12-18T12:00:00'), 'unknown'),
    YES_FRONT,
  );
});

test('3. marker true incomplete destination/start/end/days or disabled returns no', () => {
  const when = istMs('2026-12-18T12:00:00');
  const incompleteOverrides = [
    { transfer_number: null },
    { transfer_number: '' },
    { transfer_number: '   ' },
    { transfer_number: 5 },
    { transfer_start: null },
    { transfer_start: '' },
    { transfer_start: 'bad' },
    { transfer_start: '25:00' },
    { transfer_end: null },
    { transfer_end: '24:00' },
    { transfer_end: 'bad' },
    { transfer_days: null },
    { transfer_days: [] },
    { transfer_days: [7] },
    { transfer_days: ['5'] },
    { transfer_enabled: false },
    { transfer_enabled: undefined },
  ];
  for (const overrides of incompleteOverrides) {
    const bundle = makeBundle({ settings: makeMarkerSettings(overrides) });
    assert.deepEqual(
      selectRotaTransfer(bundle, when, 'open'),
      NONE,
      `expected no for ${JSON.stringify(overrides)}`,
    );
  }

  // Start equal to end is complete in the gate but never an open slot.
  const equalTimes = makeBundle({
    settings: makeMarkerSettings({ transfer_start: '10:00', transfer_end: '10:00' }),
  });
  assert.deepEqual(
    selectRotaTransfer(equalTimes, istMs('2026-12-18T10:00:00'), 'open'),
    NONE,
  );
  assert.deepEqual(
    selectRotaTransfer(equalTimes, istMs('2026-12-18T12:00:00'), 'open'),
    NONE,
  );

  // Missing/non-object settings still fail the transfer_enabled check.
  for (const settings of [null, undefined, {}, 'text']) {
    assert.deepEqual(
      selectRotaTransfer(makeBundle({ settings }), when, 'open'),
      NONE,
      JSON.stringify(settings),
    );
  }
});

test('4. marker true outside transfer window or rota coverage returns no, including overnight windows', () => {
  const dayBundle = makeBundle();
  assert.deepEqual(
    selectRotaTransfer(dayBundle, istMs('2026-12-18T09:59:59'), 'open'),
    NONE,
  );
  assert.deepEqual(
    selectRotaTransfer(dayBundle, istMs('2026-12-18T10:00:00'), 'open'),
    YES_FRONT,
  );
  assert.deepEqual(
    selectRotaTransfer(dayBundle, istMs('2026-12-18T17:59:59'), 'open'),
    YES_FRONT,
  );
  assert.deepEqual(
    selectRotaTransfer(dayBundle, istMs('2026-12-18T18:00:00'), 'open'),
    NONE,
  );
  assert.deepEqual(
    selectRotaTransfer(dayBundle, istMs('2026-12-19T12:00:00'), 'open'),
    NONE,
  );

  // Overnight window: Friday 22:00 -> Saturday 02:00, rota same window/days [5].
  const overnightSettings = makeMarkerSettings({
    transfer_start: '22:00:00',
    transfer_end: '02:00:00',
    transfer_days: [5],
  });
  const overnightStaff = makeStaff({
    days: [5],
    from_time: '22:00:00',
    to_time: '02:00:00',
  });
  const overnightBundle = makeBundle({
    settings: overnightSettings,
    staff_directory: [overnightStaff],
  });
  assert.deepEqual(
    selectRotaTransfer(overnightBundle, istMs('2026-12-18T21:59:59'), 'open'),
    NONE,
  );
  assert.deepEqual(
    selectRotaTransfer(overnightBundle, istMs('2026-12-18T22:00:00'), 'open'),
    YES_FRONT,
  );
  assert.deepEqual(
    selectRotaTransfer(overnightBundle, istMs('2026-12-18T23:59:59'), 'open'),
    YES_FRONT,
  );
  assert.deepEqual(
    selectRotaTransfer(overnightBundle, istMs('2026-12-19T01:00:00'), 'open'),
    YES_FRONT,
  );
  assert.deepEqual(
    selectRotaTransfer(overnightBundle, istMs('2026-12-19T02:00:00'), 'open'),
    NONE,
  );
  assert.deepEqual(
    selectRotaTransfer(overnightBundle, istMs('2026-12-18T01:00:00'), 'open'),
    NONE,
  );

  // Marker window open but no rota row covers now.
  assert.deepEqual(
    selectRotaTransfer(
      makeBundle({ staff_directory: [makeStaff({ days: [6] })] }),
      istMs('2026-12-18T12:00:00'),
      'open',
    ),
    NONE,
  );
  assert.deepEqual(
    selectRotaTransfer(
      makeBundle({
        staff_directory: [
          makeStaff({ from_time: '12:00:00', to_time: '13:00:00' }),
        ],
      }),
      istMs('2026-12-18T11:00:00'),
      'open',
    ),
    NONE,
  );
  assert.deepEqual(
    selectRotaTransfer(
      makeBundle({ staff_directory: [makeStaff({ active: false })] }),
      istMs('2026-12-18T12:00:00'),
      'open',
    ),
    NONE,
  );
  assert.deepEqual(
    selectRotaTransfer(
      makeBundle({ staff_directory: [makeStaff({ phone_e164: 'withheld' })] }),
      istMs('2026-12-18T12:00:00'),
      'open',
    ),
    NONE,
  );
});

test('5. marker true still blocks on closed/holiday, blocked caller and no rota/malformed bundle', () => {
  const when = istMs('2026-12-18T12:00:00');
  assert.deepEqual(selectRotaTransfer(makeBundle(), when, 'closed'), NONE);
  assert.deepEqual(selectRotaTransfer(makeBundle(), when, 'holiday'), NONE);
  assert.deepEqual(
    selectRotaTransfer(makeBundle({ contact: { blocked: true } }), when, 'open'),
    NONE,
  );
  assert.deepEqual(
    selectRotaTransfer(makeBundle({ contact: { blocked: false } }), when, 'open'),
    YES_FRONT,
  );
  assert.deepEqual(
    selectRotaTransfer(makeBundle({ staff_directory: [] }), when, 'open'),
    NONE,
  );
  for (const badBundle of [null, undefined, 'text', 42, [], { settings: 'bad' }]) {
    assert.deepEqual(selectRotaTransfer(badBundle, when, 'open'), NONE);
  }
});

// ---------------------------------------------------------------------------
// Caller-context variables output stays exactly nine keys
// ---------------------------------------------------------------------------

test('6. buildCallerContextVariables keeps exactly nine keys for marker-gated, incomplete, outside-window and legacy bundles', () => {
  assert.deepEqual([...CALLER_CONTEXT_VARIABLE_NAMES], NINE_KEYS);

  const bundle = {
    contact: {
      name: '  Synthetic Caller  ',
      language: ' Telugu ',
      last_summary: ' Previous synthetic summary ',
      blocked: false,
      is_vip: true,
    },
    open_ticket: {
      number: 'T-0007',
      type: 'complaint',
      status: 'open',
      summary: 'Synthetic ticket summary',
    },
    business_hours: FRIDAY_HOURS_OPEN,
    holidays: [],
    staff_directory: [makeStaff()],
    settings: makeMarkerSettings(),
  };
  const frozen = deepFreeze(JSON.parse(JSON.stringify(bundle)));
  const vars = buildCallerContextVariables(frozen, istMs('2026-12-18T12:00:00'));

  assert.deepEqual(Object.keys(vars), NINE_KEYS);
  assert.deepEqual(vars, {
    caller_name: 'Synthetic Caller',
    caller_known: 'yes',
    language: 'Telugu',
    previous_summary: 'Previous synthetic summary',
    open_ticket: 'Open ticket T-0007 (complaint, open): Synthetic ticket summary',
    business_status: 'open',
    transfer_available: 'yes',
    transfer_number: '+919000000002',
    is_blocked: 'no',
  });
  assert.equal('is_vip' in vars, false);
  assert.equal('transfer_gate' in vars, false);
  assert.deepEqual(frozen, bundle);

  // Marker incomplete -> transfer off; other nine variables still computed.
  const incompleteVars = buildCallerContextVariables(
    { ...bundle, settings: makeMarkerSettings({ transfer_number: '' }) },
    istMs('2026-12-18T12:00:00'),
  );
  assert.deepEqual(Object.keys(incompleteVars), NINE_KEYS);
  assert.equal(incompleteVars.business_status, 'open');
  assert.equal(incompleteVars.transfer_available, 'no');
  assert.equal(incompleteVars.transfer_number, '');
  assert.equal(incompleteVars.caller_known, 'yes');

  // Marker window closed while business is open and rota would otherwise cover.
  const lateStaff = makeStaff({
    from_time: '09:00:00',
    to_time: '22:00:00',
  });
  const outsideWindowVars = buildCallerContextVariables(
    {
      ...bundle,
      business_hours: FRIDAY_HOURS_LATE,
      staff_directory: [lateStaff],
      settings: makeMarkerSettings({ transfer_start: '10:00:00', transfer_end: '18:00:00' }),
    },
    istMs('2026-12-18T19:00:00'),
  );
  assert.deepEqual(Object.keys(outsideWindowVars), NINE_KEYS);
  assert.equal(outsideWindowVars.business_status, 'open');
  assert.equal(outsideWindowVars.transfer_available, 'no');
  assert.equal(outsideWindowVars.transfer_number, '');

  // Legacy bundle without marker still emits nine keys and allows transfer.
  const legacyVars = buildCallerContextVariables(
    {
      ...bundle,
      settings: makeLegacySettings(),
    },
    istMs('2026-12-18T12:00:00'),
  );
  assert.deepEqual(Object.keys(legacyVars), NINE_KEYS);
  assert.equal(legacyVars.transfer_available, 'yes');
  assert.equal(legacyVars.transfer_number, '+919000000002');
});

// ---------------------------------------------------------------------------
// Static source assertions
// ---------------------------------------------------------------------------

test('7. caller-context.ts imports the transfer gate additively and stays pure erasable TS', () => {
  const src = read('supabase/functions/_shared/caller-context.ts');
  assert.ok(src.includes("from './phone.ts'"));
  assert.ok(src.includes('normalisePhoneE164'));
  assert.ok(src.includes("from './transfer-gate.ts'"));
  assert.ok(src.includes('transferGateOpen'));
  assert.ok(src.includes('isWithinTransferWindow'));
  assert.ok(src.includes('transfer_gate'));
  assert.ok(src.includes('buildCallerContextVariables'));
  assert.ok(src.includes('selectRotaTransfer'));
  assert.ok(src.includes('CALLER_CONTEXT_VARIABLE_NAMES'));
  for (const forbidden of [
    'node:',
    'process.env',
    'Deno.env',
    'fetch(',
    'console.',
    'enum ',
    'namespace ',
  ]) {
    assert.ok(!src.includes(forbidden), `caller-context.ts must not contain ${forbidden}`);
  }
  assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(src));
  assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(src));
  assert.ok(!/Bearer\s+[A-Za-z0-9._-]{10,}/.test(src));
});

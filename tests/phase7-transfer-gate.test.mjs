// Zero-dependency tests for the Phase 7 pure transfer gate, IST window,
// hours formatter, TransferConfig builder and transfer settings store adapter
// (FOLLOW-01, FOLLOW-02, FOLLOW-09, KNOW-02, T-7-11, T-7-12).
// Run with: node --test tests/phase7-transfer-gate.test.mjs
//
// Fake client only; no network, database, credentials or env reads. Synthetic
// phones (`+9190000000xx`) and ids only.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  TRANSFER_SETTINGS_KEYS,
  TRANSFER_TIME_ZONE,
  E164_RE,
  parseTimeToMinutes,
  parseDays,
  transferGateOpen,
  istPartsFromEpochMs,
  isWithinTransferWindow,
  formatTransferHours,
  buildTransferConfig,
  transferGateMissingFields,
} from '../supabase/functions/_shared/transfer-gate.ts';
import { createSupabaseTransferStore } from '../supabase/functions/_shared/transfer-store-supabase.ts';
import { decideTransfer } from '../supabase/functions/_shared/transfer-rules.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const TRANSFER_PHONE = '+919000000002';
const ACTOR_ID = '00000000-0000-4000-8000-000000000701';
const TRANSFER_COLUMNS =
  'transfer_enabled,transfer_number,transfer_start,transfer_end,transfer_days,large_order_rule_confirmed';

function istMs(localDateTime) {
  return Date.parse(localDateTime + '+05:30');
}

function deepFreeze(value) {
  if (value === null || typeof value !== 'object') return value;
  for (const key of Object.keys(value)) deepFreeze(value[key]);
  return Object.freeze(value);
}

function makeSettings(overrides = {}) {
  return {
    transfer_enabled: true,
    transfer_number: TRANSFER_PHONE,
    transfer_start: '10:00',
    transfer_end: '18:00',
    transfer_days: [5],
    ...overrides,
  };
}

function makeFakeClient(config = {}) {
  const calls = [];
  const rpcResponses = config.rpcResponses || [];
  let rpcIndex = 0;

  const builder = {
    select(columns) {
      calls.push({ op: 'select', table: 'settings', columns });
      return builder;
    },
    eq(column, value) {
      calls.push({ op: 'eq', table: 'settings', column, value });
      return builder;
    },
    async maybeSingle() {
      calls.push({ op: 'maybeSingle', table: 'settings' });
      if (config.singleThrows) throw new Error('synthetic single failure');
      if (config.readError) {
        return { data: null, error: { message: 'synthetic raw db error' } };
      }
      return { data: config.row, error: null };
    },
  };

  return {
    calls,
    from(table) {
      calls.push({ op: 'from', table });
      if (config.fromThrows) throw new Error('synthetic from failure');
      return builder;
    },
    async rpc(name, params) {
      calls.push({ op: 'rpc', name, params });
      const entry = rpcResponses[rpcIndex];
      rpcIndex += 1;
      if (entry instanceof Error) throw entry;
      if (typeof entry === 'function') return entry(name, params);
      if (entry === undefined) return { data: null, error: null };
      return entry;
    },
  };
}

// ---------------------------------------------------------------------------
// Pure gate / parsing helpers
// ---------------------------------------------------------------------------

test('1. exported constants and E.164 regex', () => {
  assert.deepEqual([...TRANSFER_SETTINGS_KEYS], [
    'transfer_enabled',
    'transfer_number',
    'transfer_start',
    'transfer_end',
    'transfer_days',
    'large_order_rule_confirmed',
  ]);
  assert.equal(TRANSFER_SETTINGS_KEYS.length, 6);
  assert.equal(TRANSFER_TIME_ZONE, 'Asia/Kolkata');
  assert.ok(E164_RE instanceof RegExp);
  for (const valid of ['+919000000002', '+12345678', '+123456789012345']) {
    assert.equal(E164_RE.test(valid), true, valid);
  }
  for (const invalid of [
    '919000000002',
    '+91 9000000002',
    '+01900000002',
    '+1234567',
    '+1234567890123456',
    '+91900000000a',
    '',
  ]) {
    assert.equal(E164_RE.test(invalid), false, invalid);
  }
});

test('2. parseTimeToMinutes accepts HH:MM/HH:MM:SS and rejects invalid values', () => {
  const valid = [
    ['00:00', 0],
    ['09:30', 570],
    ['18:00', 1080],
    ['23:59', 1439],
    ['23:59:59', 1439],
    ['09:05:59', 545],
    ['  10:00  ', 600],
    ['00:00:00', 0],
  ];
  for (const [input, expected] of valid) {
    assert.equal(parseTimeToMinutes(input), expected, input);
  }
  const invalid = [
    null,
    undefined,
    1200,
    {},
    [],
    '',
    '   ',
    '9:00',
    '09:0',
    '24:00',
    '25:00',
    '12:60',
    '12:00:60',
    '12',
    'abc',
    '-1:00',
    '09:00:5',
    '09:00:000',
    '09:00:00:00',
  ];
  for (const input of invalid) {
    assert.equal(parseTimeToMinutes(input), null, JSON.stringify(input));
  }
});

test('3. parseDays validates, dedupes, sorts and returns null on empty/invalid input', () => {
  assert.deepEqual(parseDays([1, 3, 5]), [1, 3, 5]);
  assert.deepEqual(parseDays([5, 1, 5]), [1, 5]);
  assert.deepEqual(parseDays([0, 1, 2, 3, 4, 5, 6]), [0, 1, 2, 3, 4, 5, 6]);

  const input = deepFreeze([5, 1, 2]);
  assert.deepEqual(parseDays(input), [1, 2, 5]);
  assert.deepEqual(input, [5, 1, 2]);

  for (const invalid of [
    null,
    undefined,
    [],
    {},
    '1,2',
    [0, 7],
    [-1],
    [1.5],
    [1, '2'],
    [Number.NaN],
    [Number.POSITIVE_INFINITY],
    [null],
  ]) {
    assert.equal(parseDays(invalid), null, JSON.stringify(invalid));
  }
});

test('4. transferGateOpen completeness matrix', () => {
  assert.equal(transferGateOpen(makeSettings()), true);
  assert.equal(
    transferGateOpen(makeSettings({ transfer_number: '  +919000000002  ' })),
    true,
  );
  assert.equal(
    transferGateOpen(makeSettings({ transfer_start: '10:00:00', transfer_end: '18:00:00' })),
    true,
  );
  // Start equal to end is accepted by completeness; the window check rejects it.
  const equalTimes = makeSettings({ transfer_start: '10:00', transfer_end: '10:00' });
  assert.equal(transferGateOpen(equalTimes), true);
  assert.equal(isWithinTransferWindow(equalTimes, istMs('2026-12-18T10:00:00')), false);

  const invalidCases = [
    null,
    undefined,
    [],
    'text',
    {},
    makeSettings({ transfer_enabled: false }),
    makeSettings({ transfer_enabled: 'true' }),
    makeSettings({ transfer_enabled: 1 }),
    makeSettings({ transfer_number: null }),
    makeSettings({ transfer_number: '' }),
    makeSettings({ transfer_number: '   ' }),
    makeSettings({ transfer_number: 919000000002 }),
    makeSettings({ transfer_start: null }),
    makeSettings({ transfer_start: '25:00' }),
    makeSettings({ transfer_start: '9:00' }),
    makeSettings({ transfer_end: null }),
    makeSettings({ transfer_end: '12:60' }),
    makeSettings({ transfer_days: null }),
    makeSettings({ transfer_days: [] }),
    makeSettings({ transfer_days: [7] }),
    makeSettings({ transfer_days: ['5'] }),
    makeSettings({ transfer_days: [1, 1.5] }),
  ];
  for (const settings of invalidCases) {
    assert.equal(transferGateOpen(settings), false, JSON.stringify(settings));
  }
});

test('5. istPartsFromEpochMs uses fixed +05:30 IST calendar parts', () => {
  const beforeMidnight = Date.parse('2026-12-18T18:29:59Z');
  const atMidnight = Date.parse('2026-12-18T18:32:00Z');
  assert.deepEqual(istPartsFromEpochMs(beforeMidnight), {
    date: '2026-12-18',
    dayOfWeek: 5,
    minutes: 23 * 60 + 59,
  });
  assert.deepEqual(istPartsFromEpochMs(atMidnight), {
    date: '2026-12-19',
    dayOfWeek: 6,
    minutes: 2,
  });
  // 18:30Z is exactly 00:00 IST on the 19th.
  assert.deepEqual(istPartsFromEpochMs(Date.parse('2026-12-18T18:30:00Z')), {
    date: '2026-12-19',
    dayOfWeek: 6,
    minutes: 0,
  });
  // Non-finite input falls back to epoch 0 (1970-01-01 05:30 IST, Thursday).
  assert.deepEqual(istPartsFromEpochMs(Number.NaN), {
    date: '1970-01-01',
    dayOfWeek: 4,
    minutes: 330,
  });
});

test('6. isWithinTransferWindow same-day, overnight, equal-times, day and invalid semantics', () => {
  const sameDay = makeSettings({
    transfer_start: '10:00',
    transfer_end: '18:00',
    transfer_days: [5],
  });
  assert.equal(isWithinTransferWindow(sameDay, istMs('2026-12-18T09:59:59')), false);
  assert.equal(isWithinTransferWindow(sameDay, istMs('2026-12-18T10:00:00')), true);
  assert.equal(isWithinTransferWindow(sameDay, istMs('2026-12-18T17:59:59')), true);
  assert.equal(isWithinTransferWindow(sameDay, istMs('2026-12-18T18:00:00')), false);
  assert.equal(isWithinTransferWindow(sameDay, istMs('2026-12-19T12:00:00')), false);

  // Window check is independent of transfer_enabled/number, only gateway fields.
  assert.equal(
    isWithinTransferWindow(
      { transfer_start: '10:00', transfer_end: '18:00', transfer_days: [5] },
      istMs('2026-12-18T12:00:00'),
    ),
    true,
  );

  const overnight = makeSettings({
    transfer_start: '22:00',
    transfer_end: '02:00',
    transfer_days: [5],
  });
  assert.equal(isWithinTransferWindow(overnight, istMs('2026-12-18T21:59:59')), false);
  assert.equal(isWithinTransferWindow(overnight, istMs('2026-12-18T22:00:00')), true);
  assert.equal(isWithinTransferWindow(overnight, istMs('2026-12-18T23:59:59')), true);
  // Previous day's continuation before end.
  assert.equal(isWithinTransferWindow(overnight, istMs('2026-12-19T00:00:00')), true);
  assert.equal(isWithinTransferWindow(overnight, istMs('2026-12-19T01:59:59')), true);
  assert.equal(isWithinTransferWindow(overnight, istMs('2026-12-19T02:00:00')), false);
  // Friday 01:00 belongs to Thursday's shift, not Friday's.
  assert.equal(isWithinTransferWindow(overnight, istMs('2026-12-18T01:00:00')), false);

  // Sunday -> Monday week boundary for overnight shifts.
  const sundayOvernight = makeSettings({
    transfer_start: '22:00',
    transfer_end: '02:00',
    transfer_days: [0],
  });
  assert.equal(isWithinTransferWindow(sundayOvernight, istMs('2026-12-21T01:00:00')), true);
  assert.equal(isWithinTransferWindow(sundayOvernight, istMs('2026-12-21T02:00:00')), false);

  const equalTimes = makeSettings({ transfer_start: '10:00', transfer_end: '10:00' });
  assert.equal(isWithinTransferWindow(equalTimes, istMs('2026-12-18T10:00:00')), false);
  assert.equal(isWithinTransferWindow(equalTimes, istMs('2026-12-18T12:00:00')), false);

  for (const badNow of [Number.NaN, Number.POSITIVE_INFINITY, null, undefined, '2026-12-18']) {
    assert.equal(isWithinTransferWindow(sameDay, badNow), false);
  }
  for (const badSettings of [
    null,
    {},
    makeSettings({ transfer_start: null }),
    makeSettings({ transfer_end: null }),
    makeSettings({ transfer_days: null }),
  ]) {
    assert.equal(isWithinTransferWindow(badSettings, istMs('2026-12-18T12:00:00')), false);
  }
});

test('7. formatTransferHours deterministic day rules, overnight suffix, off and incomplete', () => {
  const base = makeSettings({ transfer_start: '10:00', transfer_end: '18:00' });
  const cases = [
    [[0, 1, 2, 3, 4, 5, 6], 'Every day 10:00 to 18:00 IST'],
    [[1, 2, 3, 4, 5, 6], 'Monday to Saturday 10:00 to 18:00 IST'],
    [[1, 2, 3], 'Monday to Wednesday 10:00 to 18:00 IST'],
    [[0, 1, 2], 'Sunday to Tuesday 10:00 to 18:00 IST'],
    [[4, 5, 6], 'Thursday to Saturday 10:00 to 18:00 IST'],
    [[0, 2, 4], 'Sun, Tue, Thu 10:00 to 18:00 IST'],
    [[0, 6], 'Sun, Sat 10:00 to 18:00 IST'],
    [[5], 'Fri 10:00 to 18:00 IST'],
    [[0], 'Sun 10:00 to 18:00 IST'],
    [[1, 2, 3, 5], 'Monday to Wednesday, Fri 10:00 to 18:00 IST'],
    [[3, 1, 2, 1], 'Monday to Wednesday 10:00 to 18:00 IST'],
  ];
  for (const [days, expected] of cases) {
    const settings = deepFreeze({ ...base, transfer_days: days });
    assert.equal(formatTransferHours(settings), expected, JSON.stringify(days));
  }

  // HH:MM:SS inputs and overnight windows.
  assert.equal(
    formatTransferHours(
      makeSettings({
        transfer_start: '09:05:00',
        transfer_end: '18:00:00',
        transfer_days: [1],
      }),
    ),
    'Mon 09:05 to 18:00 IST',
  );
  assert.equal(
    formatTransferHours(
      makeSettings({
        transfer_start: '22:00',
        transfer_end: '02:00',
        transfer_days: [0, 1],
      }),
    ),
    'Sun, Mon 22:00 to 02:00 IST',
  );

  // Disabled ("off") returns '' because the gate fields are not open.
  assert.equal(
    formatTransferHours(makeSettings({ transfer_enabled: false })),
    '',
  );
  assert.equal(
    formatTransferHours({ ...makeSettings(), transfer_enabled: undefined }),
    '',
  );

  // Incomplete/invalid fields return ''.
  for (const bad of [
    null,
    undefined,
    {},
    makeSettings({ transfer_number: '' }),
    makeSettings({ transfer_number: '   ' }),
    makeSettings({ transfer_start: null }),
    makeSettings({ transfer_start: 'bad' }),
    makeSettings({ transfer_end: null }),
    makeSettings({ transfer_days: null }),
    makeSettings({ transfer_days: [] }),
    makeSettings({ transfer_days: [9] }),
  ]) {
    assert.equal(formatTransferHours(bad), '', JSON.stringify(bad));
  }
});

test('8. buildTransferConfig fails closed unless transferGateOpen is true and trims number', () => {
  const complete = deepFreeze(
    makeSettings({
      transfer_number: '  +919000000002  ',
      transfer_start: '10:00',
      transfer_end: '18:00',
      transfer_days: [1, 2, 3, 4, 5, 6],
    }),
  );
  assert.deepEqual(buildTransferConfig(complete), {
    enabled: true,
    number: TRANSFER_PHONE,
    hours: 'Monday to Saturday 10:00 to 18:00 IST',
  });
  assert.deepEqual(Object.keys(buildTransferConfig(complete)), ['enabled', 'number', 'hours']);

  // Disabled complete -> disabled empty config.
  assert.deepEqual(
    buildTransferConfig({ ...complete, transfer_enabled: false }),
    { enabled: false, number: '', hours: '' },
  );
  // Missing transfer_enabled -> disabled empty config.
  assert.deepEqual(
    buildTransferConfig({ ...complete, transfer_enabled: undefined }),
    { enabled: false, number: '', hours: '' },
  );
  // Incomplete enabled -> disabled empty config.
  for (const overrides of [
    { transfer_number: '' },
    { transfer_number: null },
    { transfer_start: null },
    { transfer_start: '25:00' },
    { transfer_end: null },
    { transfer_end: '00:60' },
    { transfer_days: null },
    { transfer_days: [] },
    { transfer_days: [7] },
  ]) {
    assert.deepEqual(
      buildTransferConfig({ ...complete, ...overrides }),
      { enabled: false, number: '', hours: '' },
      JSON.stringify(overrides),
    );
  }
  for (const bad of [null, undefined, [], 'text']) {
    assert.deepEqual(buildTransferConfig(bad), { enabled: false, number: '', hours: '' });
  }
});

test('9. transferGateMissingFields lists names only regardless of transfer_enabled', () => {
  assert.deepEqual(transferGateMissingFields(makeSettings()), []);
  assert.deepEqual(transferGateMissingFields(makeSettings({ transfer_enabled: false })), []);
  assert.deepEqual(transferGateMissingFields({}), [
    'transfer_number',
    'transfer_start',
    'transfer_end',
    'transfer_days',
  ]);
  assert.deepEqual(transferGateMissingFields(null), [
    'transfer_number',
    'transfer_start',
    'transfer_end',
    'transfer_days',
  ]);
  assert.deepEqual(transferGateMissingFields(makeSettings({ transfer_number: '   ' })), [
    'transfer_number',
  ]);
  assert.deepEqual(transferGateMissingFields(makeSettings({ transfer_start: '24:00' })), [
    'transfer_start',
  ]);
  assert.deepEqual(transferGateMissingFields(makeSettings({ transfer_end: 'bad' })), [
    'transfer_end',
  ]);
  assert.deepEqual(transferGateMissingFields(makeSettings({ transfer_days: [] })), [
    'transfer_days',
  ]);
  assert.deepEqual(
    transferGateMissingFields({
      transfer_enabled: false,
      transfer_number: null,
      transfer_start: null,
      transfer_end: null,
      transfer_days: null,
    }),
    ['transfer_number', 'transfer_start', 'transfer_end', 'transfer_days'],
  );

  const incomplete = deepFreeze({
    transfer_enabled: true,
    transfer_number: '',
    transfer_start: null,
    transfer_end: '18:00',
    transfer_days: [5],
    secret_phone_value: TRANSFER_PHONE,
  });
  const missing = transferGateMissingFields(incomplete);
  assert.deepEqual(missing, ['transfer_number', 'transfer_start']);
  const serialized = JSON.stringify(missing);
  assert.ok(!serialized.includes(TRANSFER_PHONE));
  assert.ok(!serialized.includes('secret'));
});

test('10. decideTransfer never-transfer reasons always complete_without_transfer across all flag combinations', () => {
  const neverReasons = [
    'address',
    'price',
    'estimate_details',
    'visit_planning',
    'branch_specific_staff',
    'branch_info',
    'other',
  ];
  const flagNames = [
    'transfers_enabled',
    'transfer_hours_known',
    'within_transfer_hours',
    'someone_available',
    'large_order_rule_confirmed',
  ];
  const destinations = [null, '', TRANSFER_PHONE, undefined];

  for (const reason of neverReasons) {
    for (let mask = 0; mask < 32; mask += 1) {
      for (const destination of destinations) {
        const input = { reason, destination_number: destination };
        flagNames.forEach((name, index) => {
          if (mask & (1 << index)) input[name] = true;
          else if (index % 2 === 0) input[name] = false;
          else input[name] = undefined;
        });
        const decision = decideTransfer(input);
        assert.equal(decision.action, 'complete_without_transfer', `${reason}/${mask}`);
        assert.equal(decision.otherwise_ticket_type, null, `${reason}/${mask}`);
        assert.equal(decision.reason, 'never_transfer_question', `${reason}/${mask}`);
      }
    }
  }

  // Eligible reasons still transfer only when every gate is open.
  assert.deepEqual(
    decideTransfer({
      reason: 'asks_person',
      transfers_enabled: true,
      destination_number: TRANSFER_PHONE,
      transfer_hours_known: true,
      within_transfer_hours: true,
      someone_available: true,
    }),
    { action: 'transfer', otherwise_ticket_type: null, reason: 'transfer_eligible' },
  );
  assert.equal(
    decideTransfer({
      reason: 'large_contractor_order',
      transfers_enabled: true,
      destination_number: TRANSFER_PHONE,
      transfer_hours_known: true,
      within_transfer_hours: true,
      someone_available: true,
      large_order_rule_confirmed: false,
    }).action,
    'message_and_ticket',
  );
});

// ---------------------------------------------------------------------------
// Transfer settings store adapter
// ---------------------------------------------------------------------------

test('11. getTransferConfig selects exact allowlisted columns and builds transfer config + settings summary', async () => {
  const row = deepFreeze({
    transfer_enabled: true,
    transfer_number: '  +919000000002  ',
    transfer_start: '10:00:00',
    transfer_end: '18:00:00',
    transfer_days: [1, 2, 3, 4, 5],
    large_order_rule_confirmed: true,
    callback_secret_unrelated: 'never selected',
  });
  const client = makeFakeClient({ row });
  const result = await createSupabaseTransferStore(client).getTransferConfig();

  assert.deepEqual(result, {
    ok: true,
    transfer: {
      enabled: true,
      number: TRANSFER_PHONE,
      hours: 'Monday to Friday 10:00 to 18:00 IST',
    },
    settings: {
      transfer_enabled: true,
      transfer_configured: true,
      missing: [],
      large_order_rule_confirmed: true,
    },
  });
  assert.deepEqual(Object.keys(result), ['ok', 'transfer', 'settings']);
  assert.deepEqual(Object.keys(result.settings), [
    'transfer_enabled',
    'transfer_configured',
    'missing',
    'large_order_rule_confirmed',
  ]);
  assert.deepEqual(client.calls, [
    { op: 'from', table: 'settings' },
    { op: 'select', table: 'settings', columns: TRANSFER_COLUMNS },
    { op: 'eq', table: 'settings', column: 'id', value: 1 },
    { op: 'maybeSingle', table: 'settings' },
  ]);
  assert.ok(!JSON.stringify(result).includes('callback_secret_unrelated'));
});

test('12. getTransferConfig returns disabled/incomplete config safely without writing', async () => {
  // Disabled but complete: generated config disabled and empty, no missing fields.
  {
    const client = makeFakeClient({
      row: {
        transfer_enabled: false,
        transfer_number: TRANSFER_PHONE,
        transfer_start: '10:00',
        transfer_end: '18:00',
        transfer_days: [1, 2, 3, 4, 5],
        large_order_rule_confirmed: false,
      },
    });
    const result = await createSupabaseTransferStore(client).getTransferConfig();
    assert.deepEqual(result, {
      ok: true,
      transfer: { enabled: false, number: '', hours: '' },
      settings: {
        transfer_enabled: false,
        transfer_configured: false,
        missing: [],
        large_order_rule_confirmed: false,
      },
    });
  }

  // Enabled but incomplete: disabled empty transfer config + missing names.
  {
    const client = makeFakeClient({
      row: {
        transfer_enabled: true,
        transfer_number: null,
        transfer_start: '10:00',
        transfer_end: null,
        transfer_days: [],
        large_order_rule_confirmed: false,
      },
    });
    const result = await createSupabaseTransferStore(client).getTransferConfig();
    assert.deepEqual(result, {
      ok: true,
      transfer: { enabled: false, number: '', hours: '' },
      settings: {
        transfer_enabled: true,
        transfer_configured: false,
        missing: ['transfer_number', 'transfer_end', 'transfer_days'],
        large_order_rule_confirmed: false,
      },
    });
  }
});

test('13. getTransferConfig maps missing row, query errors and throws to store_error', async () => {
  for (const config of [
    { row: null },
    { row: 'not-a-row' },
    { row: undefined },
    { readError: true },
    { singleThrows: true },
    { fromThrows: true },
  ]) {
    const result = await createSupabaseTransferStore(makeFakeClient(config)).getTransferConfig();
    assert.deepEqual(result, { ok: false, error: 'store_error' });
  }
});

test('14. updateTransferSettings calls the 016 RPC exactly once with actor/patch and returns ok data', async () => {
  const patch = deepFreeze({ transfer_enabled: true, transfer_number: TRANSFER_PHONE });
  const rpcData = { ok: true, changed: true, changed_fields: ['transfer_enabled', 'transfer_number'] };
  const client = makeFakeClient({
    rpcResponses: [{ data: rpcData, error: null }],
  });
  const store = createSupabaseTransferStore(client);
  const result = await store.updateTransferSettings(ACTOR_ID, patch);

  assert.deepEqual(result, { ok: true, data: rpcData });
  assert.deepEqual(Object.keys(result), ['ok', 'data']);
  assert.deepEqual(client.calls, [
    {
      op: 'rpc',
      name: 'update_transfer_settings',
      params: { p_actor: ACTOR_ID, p_patch: patch },
    },
  ]);
  assert.equal(client.calls.length, 1);
  assert.deepEqual(patch, { transfer_enabled: true, transfer_number: TRANSFER_PHONE });
  assert.deepEqual(result.data, rpcData);
});

test('15. updateTransferSettings maps known/unknown errors, invalid responses and throws without raw text', async () => {
  const rawSecret = 'synthetic raw db error text ' + TRANSFER_PHONE;
  const cases = [
    {
      label: 'res.error forbidden_actor',
      response: { data: null, error: { message: 'forbidden_actor' } },
      expected: { ok: false, error: 'forbidden_actor' },
    },
    {
      label: 'res.error invalid_payload prefix',
      response: { data: null, error: { message: 'invalid_payload: bad patch' } },
      expected: { ok: false, error: 'invalid_payload' },
    },
    {
      label: 'res.error store_error',
      response: { data: null, error: { message: 'store_error' } },
      expected: { ok: false, error: 'store_error' },
    },
    {
      label: 'res.error unknown',
      response: { data: null, error: { message: rawSecret } },
      expected: { ok: false, error: 'rpc_error' },
    },
    {
      label: 'res.error string invalid_payload',
      response: { data: null, error: 'invalid_payload' },
      expected: { ok: false, error: 'invalid_payload' },
    },
    {
      label: 'data ok false invalid_payload',
      response: { data: { ok: false, error: 'invalid_payload' }, error: null },
      expected: { ok: false, error: 'invalid_payload' },
    },
    {
      label: 'data ok false unknown',
      response: { data: { ok: false, error: rawSecret }, error: null },
      expected: { ok: false, error: 'rpc_error' },
    },
    {
      label: 'data null',
      response: { data: null, error: null },
      expected: { ok: false, error: 'invalid_rpc_response' },
    },
    {
      label: 'data array',
      response: { data: [], error: null },
      expected: { ok: false, error: 'invalid_rpc_response' },
    },
    {
      label: 'data string',
      response: { data: 'text', error: null },
      expected: { ok: false, error: 'invalid_rpc_response' },
    },
    {
      label: 'res null',
      response: null,
      expected: { ok: false, error: 'invalid_rpc_response' },
    },
    {
      label: 'rpc throws',
      response: new Error(rawSecret),
      expected: { ok: false, error: 'store_error' },
    },
  ];

  for (const testCase of cases) {
    const client = makeFakeClient({ rpcResponses: [testCase.response] });
    const result = await createSupabaseTransferStore(client).updateTransferSettings(ACTOR_ID, {
      transfer_enabled: false,
    });
    assert.deepEqual(result, testCase.expected, testCase.label);
    assert.equal(client.calls.length, 1, `${testCase.label}: one RPC call`);
    assert.equal(client.calls[0].name, 'update_transfer_settings');
    const serialized = JSON.stringify(result);
    assert.ok(!serialized.includes('raw db error'), `${testCase.label}: no raw error leak`);
    assert.ok(!serialized.includes('9000000002'), `${testCase.label}: no phone leak`);
  }
});

// ---------------------------------------------------------------------------
// Static purity scans
// ---------------------------------------------------------------------------

test('16. transfer-gate.ts is pure erasable TS with no imports/env/network/logging', () => {
  const src = read('supabase/functions/_shared/transfer-gate.ts');
  for (const needle of [
    'transferGateOpen',
    'isWithinTransferWindow',
    'formatTransferHours',
    'buildTransferConfig',
    'transferGateMissingFields',
  ]) {
    assert.ok(src.includes(needle), `missing ${needle}`);
  }
  for (const forbidden of [
    'import ',
    'node:',
    'process.env',
    'Deno.env',
    'fetch(',
    'console.',
    'enum ',
    'namespace ',
  ]) {
    assert.ok(!src.includes(forbidden), `transfer-gate.ts must not contain ${forbidden}`);
  }
  assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(src));
  assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(src));
  assert.ok(!/Bearer\s+[A-Za-z0-9._-]{10,}/.test(src));
});

test('17. transfer-store-supabase.ts is pure injected-client with no writes/logging/env/secrets', () => {
  const src = read('supabase/functions/_shared/transfer-store-supabase.ts');
  for (const needle of [
    'createSupabaseTransferStore',
    'getTransferConfig',
    'updateTransferSettings',
    'update_transfer_settings',
    'buildTransferConfig',
    'transferGateOpen',
    'transferGateMissingFields',
  ]) {
    assert.ok(src.includes(needle), `missing ${needle}`);
  }
  for (const forbidden of [
    'node:',
    'process.env',
    'Deno.env',
    'fetch(',
    'console.',
    'enum ',
    'namespace ',
    '.insert(',
    '.update(',
    '.upsert(',
    '.delete(',
  ]) {
    assert.ok(!src.includes(forbidden), `transfer-store-supabase.ts must not contain ${forbidden}`);
  }
  assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(src));
  assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(src));
  assert.ok(!/Bearer\s+[A-Za-z0-9._-]{10,}/.test(src));
});

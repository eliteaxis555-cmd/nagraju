// Zero-dependency tests for the Phase 6 shared editor-rules module
// (KNOW-01, KNOW-03, KNOW-04, OPS-01, OPS-02, T-6-06, T-6-08).
// Run with: node --test tests/phase6-editor-rules.test.mjs
//
// Synthetic data only; no network, database, credentials or env-file reads.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  APPLY_METHODS,
  CATALOG_CATEGORIES,
  DEPLOYMENT_STEP_ACTIONS,
  RELEASE_ACTIONS,
  RELEASE_STRATEGIES,
  SCORING_BAND_KEYS,
  SCORING_WEIGHT_KEYS,
  SETTINGS_ALLOWED_KEYS,
  SLA_PRIORITY_KEYS,
  START_HOOK_MODES,
  TICKET_TOOL_MODES,
  USER_ROLES,
  isOutOfDate,
  isPlainObject,
  isValidEmail,
  isValidTime,
  isUuid,
  mapAdminStoreFailure,
  normaliseStringArray,
  validateAgentModesInput,
  validateBranchInput,
  validateBusinessHoursInput,
  validateCatalogImportRows,
  validateCatalogItemInput,
  validateHolidaysInput,
  validateKnowledgePublishRequest,
  validateReleaseInput,
  validateSettingsPatch,
  validateStaffInput,
  validateUserProfilePatch,
} from '../supabase/functions/_shared/editor-rules.ts';
import { DEFAULT_SCORING } from '../supabase/functions/_shared/scoring.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const USER_ID = '00000000-0000-4000-8000-000000000601';
const ITEM_ID = '00000000-0000-4000-8000-000000000602';
const SYNTHETIC_EMAIL = 'phase6-test@example.test';
const SYNTHETIC_PHONE = '+919000000601';

function deepFreeze(value) {
  if (value === null || typeof value !== 'object') return value;
  for (const key of Object.keys(value)) deepFreeze(value[key]);
  return Object.freeze(value);
}

function invalid(result) {
  assert.equal(result.ok, false);
  assert.equal(typeof result.error, 'string');
  assert.ok(result.error.length > 0);
}

function valid(result) {
  assert.equal(result.ok, true, JSON.stringify(result));
  return result.value;
}

function validCatalogItem(overrides = {}) {
  return {
    category: 'wires',
    brand: 'Synthetic Brand',
    series: 'Synthetic Series',
    price: 1234.5,
    price_unit: 'per coil',
    price_approx: false,
    pack_sizes: ['90m', '180m'],
    recommended: false,
    on_request: false,
    notes: 'Synthetic note',
    needs_confirmation: true,
    active: true,
    ...overrides,
  };
}

function validBranch(overrides = {}) {
  return {
    code: 'synthetic_branch',
    name: 'Synthetic Branch',
    sells: ['Wires', 'Lighting'],
    phone_e164: SYNTHETIC_PHONE,
    address: 'Synthetic address',
    landmark: 'Synthetic landmark',
    hours: 'Mon-Sat 9:00-20:00',
    is_head_office: false,
    needs_confirmation: true,
    active: true,
    sort: 4,
    ...overrides,
  };
}

function validStaff(overrides = {}) {
  return {
    name: 'Synthetic Staff',
    department: 'Counter',
    phone_e164: SYNTHETIC_PHONE,
    days: [1, 2, 3, 4, 5, 6],
    from_time: '09:00',
    to_time: '20:00',
    rank: 2,
    active: true,
    ...overrides,
  };
}

test('1. exports exact Phase 6 constants and scores parity with DEFAULT_SCORING', () => {
  assert.deepEqual(CATALOG_CATEGORIES, [
    'wires',
    'switches',
    'lighting',
    'sanitary_plumbing',
    'fans_appliances',
    'jaguar',
    'other',
  ]);
  assert.deepEqual(SETTINGS_ALLOWED_KEYS, [
    'languages',
    'callback_auto_enabled',
    'callback_start',
    'callback_end',
    'callback_days',
    'callback_max_attempts',
    'callback_gap_minutes',
    'callback_max_days_ahead',
    'callback_default_time',
    'sla_hours',
    'merge_tickets_hours',
    'missed_call_task',
    'scoring',
    'audio_mode',
    'audio_archive_cap_mb',
    'digest_enabled',
    'digest_time',
    'alert_email',
    'alert_whatsapp',
    'low_balance_amount',
    'negative_grace',
    'mask_pii',
  ]);
  assert.equal(SETTINGS_ALLOWED_KEYS.length, 22);
  assert.deepEqual(SCORING_WEIGHT_KEYS.slice().sort(), Object.keys(DEFAULT_SCORING.weights).sort());
  assert.equal(SCORING_WEIGHT_KEYS.length, 10);
  assert.deepEqual(SCORING_BAND_KEYS.slice().sort(), Object.keys(DEFAULT_SCORING.bands).sort());
  assert.deepEqual(SLA_PRIORITY_KEYS, ['urgent', 'high', 'normal', 'low']);
  assert.deepEqual(START_HOOK_MODES, ['off', 'lite', 'full']);
  assert.deepEqual(TICKET_TOOL_MODES, ['on', 'lite']);
  assert.deepEqual(APPLY_METHODS, ['paste', 'mcp']);
  assert.deepEqual(RELEASE_ACTIONS, ['release', 'rollback']);
  assert.deepEqual(RELEASE_STRATEGIES, ['pause_resume', 'active_patch']);
  assert.deepEqual(DEPLOYMENT_STEP_ACTIONS, [
    'sync',
    'pause',
    'resume',
    'update_version',
    'release',
    'rollback',
    'active_patch',
  ]);
  assert.deepEqual(USER_ROLES, ['admin', 'manager', 'agent', 'viewer']);
});

test('2. pure helpers isPlainObject/isUuid/isValidEmail/isValidTime/normaliseStringArray behave strictly', () => {
  assert.equal(isPlainObject({}), true);
  assert.equal(isPlainObject(Object.create(null)), true);
  for (const value of [null, undefined, [], new Date(), 'x', 42, true, () => {}]) {
    assert.equal(isPlainObject(value), false, String(value));
  }

  assert.equal(isUuid(USER_ID), true);
  assert.equal(isUuid('00000000-0000-4000-8000-0000000006AA'), true);
  for (const value of ['', 'not-a-uuid', '00000000-0000-4000-8000-00000000060', 42, null]) {
    assert.equal(isUuid(value), false, String(value));
  }

  assert.equal(isValidEmail(SYNTHETIC_EMAIL), true);
  assert.equal(isValidEmail(' a@b.co '), true);
  for (const value of ['', 'no-at', 'a@b', 'a b@c.d', '@x.y', `${'a'.repeat(321)}@b.co`, 42, null]) {
    assert.equal(isValidEmail(value), false, String(value));
  }

  for (const value of ['00:00', '09:05', '23:59', '09:05:59', '00:00:00', '23:59:59']) {
    assert.equal(isValidTime(value), true, value);
  }
  for (const value of ['', '9:05', '24:00', '23:60', '09:05:60', '09:05:5', '09:05:123', 905, null]) {
    assert.equal(isValidTime(value), false, String(value));
  }

  assert.deepEqual(normaliseStringArray([' a ', 'a', '', '  ', 'b', 'b']), ['a', 'b']);
  assert.deepEqual(normaliseStringArray([]), []);
  assert.equal(normaliseStringArray('x'), null);
  assert.equal(normaliseStringArray([1]), null);
  assert.equal(normaliseStringArray(['a', null]), null);
  assert.equal(normaliseStringArray(null), null);
  const frozen = deepFreeze([' a ', 'b']);
  assert.deepEqual(normaliseStringArray(frozen), ['a', 'b']);
});

test('3. validateCatalogItemInput validates create/update bounds, rejects unknown keys and never mutates', () => {
  const create = validateCatalogItemInput(deepFreeze(validCatalogItem()), { isCreate: true });
  const value = valid(create);
  assert.deepEqual(value, validCatalogItem());

  // Minimal create: only required keys survive, omitted optionals are not invented.
  const minimal = valid(
    validateCatalogItemInput(deepFreeze({ category: 'switches', brand: ' Synthetic ' }), {
      isCreate: true,
    }),
  );
  assert.deepEqual(minimal, { category: 'switches', brand: 'Synthetic' });

  invalid(validateCatalogItemInput({ brand: 'X' }, { isCreate: true }));
  invalid(validateCatalogItemInput({ category: 'wires' }, { isCreate: true }));
  invalid(validateCatalogItemInput({ category: 'unknown', brand: 'X' }, { isCreate: true }));
  invalid(validateCatalogItemInput({ category: 'wires', brand: '   ' }, { isCreate: true }));
  invalid(validateCatalogItemInput({ category: 'wires', brand: 'X'.repeat(201) }, { isCreate: true }));
  invalid(validateCatalogItemInput({}, { isCreate: false }));
  invalid(validateCatalogItemInput(null, { isCreate: true }));
  invalid(validateCatalogItemInput([], { isCreate: true }));
  invalid(validateCatalogItemInput({ category: 'wires', brand: 'X', id: USER_ID }, { isCreate: true }));
  invalid(validateCatalogItemInput({ category: 'wires', brand: 'X', updated_by: USER_ID }, { isCreate: true }));
  invalid(
    validateCatalogItemInput(JSON.parse('{"category":"wires","brand":"X","__proto__":{"a":1}}'), {
      isCreate: true,
    }),
  );
  invalid(
    validateCatalogItemInput(JSON.parse('{"category":"wires","brand":"X","constructor":"bad"}'), {
      isCreate: true,
    }),
  );

  // Price boundaries.
  assert.equal(valid(validateCatalogItemInput({ category: 'wires', brand: 'X', price: 0 }, { isCreate: true })).price, 0);
  assert.equal(
    valid(validateCatalogItemInput({ category: 'wires', brand: 'X', price: 9999999 }, { isCreate: true })).price,
    9999999,
  );
  assert.equal(
    valid(validateCatalogItemInput({ category: 'wires', brand: 'X', price: null }, { isCreate: true })).price,
    null,
  );
  for (const price of [-1, 10000000, 1.2e9, '100', NaN, Infinity, true]) {
    invalid(validateCatalogItemInput({ category: 'wires', brand: 'X', price }, { isCreate: true }));
  }

  // Strings and pack sizes.
  assert.equal(
    valid(validateCatalogItemInput({ category: 'wires', brand: 'X', price_unit: 'p'.repeat(40) }, { isCreate: true }))
      .price_unit,
    'p'.repeat(40),
  );
  invalid(validateCatalogItemInput({ category: 'wires', brand: 'X', price_unit: 'p'.repeat(41) }, { isCreate: true }));
  assert.equal(
    valid(validateCatalogItemInput({ category: 'wires', brand: 'X', price_unit: '  ' }, { isCreate: true })).price_unit,
    null,
  );
  const packs = Array.from({ length: 20 }, (_, i) => `size-${i}`);
  assert.deepEqual(
    valid(validateCatalogItemInput({ category: 'wires', brand: 'X', pack_sizes: packs }, { isCreate: true })).pack_sizes,
    packs,
  );
  invalid(
    validateCatalogItemInput({ category: 'wires', brand: 'X', pack_sizes: [...packs, 'extra'] }, { isCreate: true }),
  );
  invalid(validateCatalogItemInput({ category: 'wires', brand: 'X', pack_sizes: ['x'.repeat(21)] }, { isCreate: true }));
  invalid(validateCatalogItemInput({ category: 'wires', brand: 'X', pack_sizes: [1] }, { isCreate: true }));
  invalid(validateCatalogItemInput({ category: 'wires', brand: 'X', pack_sizes: '90m' }, { isCreate: true }));
  assert.deepEqual(
    valid(validateCatalogItemInput({ category: 'wires', brand: 'X', pack_sizes: ['90m', ' 90m ', ''] }, { isCreate: true }))
      .pack_sizes,
    ['90m'],
  );
  assert.equal(
    valid(validateCatalogItemInput({ category: 'wires', brand: 'X', pack_sizes: [] }, { isCreate: true })).pack_sizes,
    null,
  );
  assert.equal(
    valid(validateCatalogItemInput({ category: 'wires', brand: 'X', notes: 'n'.repeat(1000) }, { isCreate: true })).notes,
    'n'.repeat(1000),
  );
  invalid(validateCatalogItemInput({ category: 'wires', brand: 'X', notes: 'n'.repeat(1001) }, { isCreate: true }));
  for (const key of ['price_approx', 'recommended', 'on_request', 'needs_confirmation', 'active']) {
    for (const bad of [1, 'true', null, undefined]) {
      invalid(validateCatalogItemInput({ category: 'wires', brand: 'X', [key]: bad }, { isCreate: true }));
    }
  }

  // Update accepts partial payloads without requiring category/brand and keeps only provided keys.
  const partial = valid(validateCatalogItemInput(deepFreeze({ price: 250, active: false }), { isCreate: false }));
  assert.deepEqual(partial, { price: 250, active: false });
});

test('4. validateCatalogImportRows validates 1..500 rows with 1-based errors, defaults and no PII', () => {
  const rows = deepFreeze([
    { category: 'wires', brand: 'Synthetic Brand', series: 'Synthetic Series', price: 10 },
    {
      category: 'lighting',
      brand: 'Synthetic Light',
      price_approx: true,
      recommended: true,
      on_request: true,
      needs_confirmation: false,
      active: false,
    },
  ]);
  const result = validateCatalogImportRows(rows);
  assert.equal(result.ok, true);
  assert.deepEqual(result.value, result.rows);
  assert.deepEqual(result.value[0], {
    category: 'wires',
    brand: 'Synthetic Brand',
    series: 'Synthetic Series',
    price: 10,
    needs_confirmation: true,
    active: true,
    price_approx: false,
    recommended: false,
    on_request: false,
  });
  assert.equal(result.value[1].price_approx, true);
  assert.equal(result.value[1].needs_confirmation, false);

  for (const badRows of [[], null, 'rows', { rows: [] }, Array.from({ length: 501 }, () => ({ category: 'wires', brand: 'X' }))]) {
    const bad = validateCatalogImportRows(badRows);
    assert.equal(bad.ok, false);
    assert.equal(bad.error, 'invalid_import');
    assert.ok(Array.isArray(bad.errors));
    assert.ok(bad.errors.length >= 1);
    for (const entry of bad.errors) {
      assert.equal(typeof entry.row, 'number');
      assert.equal(typeof entry.error, 'string');
      assert.ok(!entry.error.includes('Synthetic'));
    }
  }

  const mixed = validateCatalogImportRows([
    { category: 'wires', brand: 'Synthetic Brand' },
    { category: 'bad', brand: 'Synthetic Brand' },
    'not-an-object',
    { category: 'lighting', brand: 'Synthetic Light' },
  ]);
  assert.equal(mixed.ok, false);
  assert.equal(mixed.error, 'invalid_import');
  assert.deepEqual(mixed.errors, [
    { row: 2, error: 'invalid_payload' },
    { row: 3, error: 'invalid_payload' },
  ]);

  const maxRows = Array.from({ length: 500 }, () => ({ category: 'wires', brand: 'Synthetic Brand' }));
  assert.equal(validateCatalogImportRows(maxRows).ok, true);
});

test('5. validateBranchInput validates code slug, immutable update code, phone and bounds without mutation', () => {
  const created = valid(validateBranchInput(deepFreeze(validBranch()), { isCreate: true }));
  assert.deepEqual(created, validBranch());

  assert.equal(valid(validateBranchInput({ code: 'head_office', name: 'Head office' }, { isCreate: true })).code, 'head_office');
  assert.equal(valid(validateBranchInput({ code: 'a'.repeat(40), name: 'Branch' }, { isCreate: true })).code, 'a'.repeat(40));
  invalid(validateBranchInput({ code: 'a'.repeat(41), name: 'Branch' }, { isCreate: true }));
  for (const code of ['', 'Head_Office', 'head office', '-head', 'head.office', 'head/office']) {
    invalid(validateBranchInput({ code, name: 'Synthetic Branch' }, { isCreate: true }), code);
  }
  invalid(validateBranchInput({ name: 'Synthetic Branch' }, { isCreate: true }));
  invalid(validateBranchInput({ code: 'head_office' }, { isCreate: true }));
  invalid(validateBranchInput({ code: 'head_office', name: '   ' }, { isCreate: true }));
  invalid(validateBranchInput({ code: 'head_office', name: 'n'.repeat(121) }, { isCreate: true }));

  // Update: code immutable (any code key rejected), other fields partial.
  invalid(validateBranchInput({ code: 'head_office', name: 'New Name' }, { isCreate: false }));
  invalid(validateBranchInput({ code: 'other' }, { isCreate: false }));
  invalid(validateBranchInput({}, { isCreate: false }));
  const updated = valid(validateBranchInput(deepFreeze({ name: 'Renamed', active: false }), { isCreate: false }));
  assert.deepEqual(updated, { name: 'Renamed', active: false });
  invalid(validateBranchInput({ id: USER_ID }, { isCreate: false }));

  // Sells.
  assert.deepEqual(
    valid(validateBranchInput({ name: 'B', sells: [' Wires ', 'Wires', ''] }, { isCreate: false })).sells,
    ['Wires'],
  );
  assert.equal(valid(validateBranchInput({ name: 'B', sells: [] }, { isCreate: false })).sells, null);
  assert.equal(valid(validateBranchInput({ name: 'B', sells: null }, { isCreate: false })).sells, null);
  invalid(validateBranchInput({ name: 'B', sells: Array.from({ length: 21 }, (_, i) => `s${i}`) }, { isCreate: false }));
  invalid(validateBranchInput({ name: 'B', sells: ['x'.repeat(81)] }, { isCreate: false }));
  invalid(validateBranchInput({ name: 'B', sells: [1] }, { isCreate: false }));

  // Phone.
  assert.equal(valid(validateBranchInput({ name: 'B', phone_e164: '+9190000000' }, { isCreate: false })).phone_e164, '+9190000000');
  assert.equal(valid(validateBranchInput({ name: 'B', phone_e164: null }, { isCreate: false })).phone_e164, null);
  assert.equal(valid(validateBranchInput({ name: 'B', phone_e164: '  ' }, { isCreate: false })).phone_e164, null);
  for (const phone of ['919000000001', '+0190000000', '+9190000', '+91 9000000001', '+91-9000000001', 123]) {
    invalid(validateBranchInput({ name: 'B', phone_e164: phone }, { isCreate: false }), String(phone));
  }

  // Address/landmark/hours.
  assert.equal(valid(validateBranchInput({ name: 'B', address: 'a'.repeat(300) }, { isCreate: false })).address, 'a'.repeat(300));
  invalid(validateBranchInput({ name: 'B', address: 'a'.repeat(301) }, { isCreate: false }));
  invalid(validateBranchInput({ name: 'B', landmark: 'a'.repeat(301) }, { isCreate: false }));
  assert.equal(valid(validateBranchInput({ name: 'B', hours: 'h'.repeat(500) }, { isCreate: false })).hours, 'h'.repeat(500));
  invalid(validateBranchInput({ name: 'B', hours: 'h'.repeat(501) }, { isCreate: false }));
  invalid(validateBranchInput({ name: 'B', hours: { mon: '9-5' } }, { isCreate: false }));
  invalid(validateBranchInput({ name: 'B', hours: ['9-5'] }, { isCreate: false }));
  assert.equal(valid(validateBranchInput({ name: 'B', hours: '  ' }, { isCreate: false })).hours, null);

  // Booleans and sort.
  for (const key of ['is_head_office', 'needs_confirmation', 'active']) {
    invalid(validateBranchInput({ name: 'B', [key]: 'true' }, { isCreate: false }));
  }
  assert.equal(valid(validateBranchInput({ name: 'B', sort: -1000 }, { isCreate: false })).sort, -1000);
  assert.equal(valid(validateBranchInput({ name: 'B', sort: 1000 }, { isCreate: false })).sort, 1000);
  for (const sort of [-1001, 1001, 1.5, '1', true]) {
    invalid(validateBranchInput({ name: 'B', sort }, { isCreate: false }), String(sort));
  }
});

test('6. validateBusinessHoursInput handles 0..7 unique days, closed rules and time validity', () => {
  assert.deepEqual(valid(validateBusinessHoursInput([])), []);
  const rows = [
    { day_of_week: 0, closed: true },
    { day_of_week: 1, open_time: '09:00', close_time: '20:00' },
    { day_of_week: 2, closed: false, open_time: '09:00:30', close_time: '20:30:00' },
    { day_of_week: 3, open_time: '09:00', close_time: '18:00', closed: false },
    { day_of_week: 4, open_time: '09:00', close_time: '18:00' },
    { day_of_week: 5, open_time: '09:00', close_time: '18:00' },
    { day_of_week: 6, closed: true, open_time: null, close_time: null },
  ];
  const frozen = deepFreeze(rows);
  const value = valid(validateBusinessHoursInput(frozen));
  assert.equal(value.length, 7);
  assert.deepEqual(value[0], { day_of_week: 0, closed: true, open_time: null, close_time: null });
  assert.deepEqual(value[1], { day_of_week: 1, closed: false, open_time: '09:00', close_time: '20:00' });

  invalid(validateBusinessHoursInput(null));
  invalid(validateBusinessHoursInput({}));
  invalid(validateBusinessHoursInput(Array.from({ length: 8 }, (_, i) => ({ day_of_week: i % 8, closed: true }))));
  invalid(validateBusinessHoursInput([{ day_of_week: 7, closed: true }]));
  invalid(validateBusinessHoursInput([{ day_of_week: -1, closed: true }]));
  invalid(validateBusinessHoursInput([{ day_of_week: 1.5, closed: true }]));
  invalid(validateBusinessHoursInput([{ day_of_week: '1', closed: true }]));
  invalid(validateBusinessHoursInput([{ closed: true }]));
  invalid(validateBusinessHoursInput([{ day_of_week: 1, closed: 'yes' }]));
  invalid(validateBusinessHoursInput([{ day_of_week: 1, closed: true, id: 1 }]));
  invalid(validateBusinessHoursInput([{ day_of_week: 1, closed: 'false' }]));
  invalid(validateBusinessHoursInput([{ day_of_week: 1, open_time: '09:00', close_time: '18:00' }, { day_of_week: 1, closed: true }]));
  invalid(validateBusinessHoursInput([{ day_of_week: 1, closed: false }]));
  invalid(validateBusinessHoursInput([{ day_of_week: 1, closed: false, open_time: '09:00' }]));
  invalid(validateBusinessHoursInput([{ day_of_week: 1, closed: false, open_time: '9:00', close_time: '18:00' }]));
  invalid(validateBusinessHoursInput([{ day_of_week: 1, closed: false, open_time: '09:00', close_time: '24:00' }]));
  invalid(validateBusinessHoursInput([{ day_of_week: 1, closed: true, open_time: '' }]));
});

test('7. validateHolidaysInput validates real unique dates, names and row caps', () => {
  assert.deepEqual(valid(validateHolidaysInput([])), []);
  const rows = deepFreeze([
    { day: '2026-01-01', name: ' New Year ' },
    { day: '2026-08-15', name: '' },
    { day: '2024-02-29' },
    { day: '2026-12-31', name: null },
  ]);
  const value = valid(validateHolidaysInput(rows));
  assert.deepEqual(value, [
    { day: '2026-01-01', name: 'New Year' },
    { day: '2026-08-15', name: null },
    { day: '2024-02-29', name: null },
    { day: '2026-12-31', name: null },
  ]);

  invalid(validateHolidaysInput(null));
  invalid(validateHolidaysInput('rows'));
  invalid(validateHolidaysInput([{ name: 'No day' }]));
  for (const day of ['2023-02-29', '2026-13-01', '2026-04-31', '2026-00-10', '2026-1-1', '01-01-2026', '2026-01-01T00:00:00', 20260101]) {
    invalid(validateHolidaysInput([{ day }]), String(day));
  }
  invalid(validateHolidaysInput([{ day: '2026-01-01' }, { day: '2026-01-01' }]));
  invalid(validateHolidaysInput([{ day: '2026-01-01', name: 'n'.repeat(121) }]));
  invalid(validateHolidaysInput([{ day: '2026-01-01', name: 42 }]));
  invalid(validateHolidaysInput([{ day: '2026-01-01', id: 1 }]));
  invalid(validateHolidaysInput(Array.from({ length: 201 }, (_, i) => ({ day: `2026-01-${String((i % 28) + 1).padStart(2, '0')}-${i}` }))));
  const tooMany = Array.from({ length: 201 }, (_, i) => {
    const year = 2020 + Math.floor(i / 366);
    const dayOfYear = (i % 366) + 1;
    const date = new Date(Date.UTC(year, 0, dayOfYear));
    return { day: date.toISOString().slice(0, 10) };
  });
  invalid(validateHolidaysInput(tooMany));
});

test('8. validateStaffInput enforces create/update rules, unique days and from != to', () => {
  const created = valid(validateStaffInput(deepFreeze(validStaff()), { isCreate: true }));
  assert.deepEqual(created, validStaff());
  const minimal = valid(
    validateStaffInput(
      { name: ' Synthetic ', phone_e164: SYNTHETIC_PHONE, days: [1], from_time: '09:00', to_time: '10:00' },
      { isCreate: true },
    ),
  );
  assert.deepEqual(minimal, {
    name: 'Synthetic',
    phone_e164: SYNTHETIC_PHONE,
    days: [1],
    from_time: '09:00',
    to_time: '10:00',
  });

  for (const required of ['name', 'phone_e164', 'days', 'from_time', 'to_time']) {
    const body = validStaff();
    delete body[required];
    invalid(validateStaffInput(body, { isCreate: true }), `missing ${required}`);
  }
  invalid(validateStaffInput({}, { isCreate: true }));
  invalid(validateStaffInput(null, { isCreate: true }));
  invalid(validateStaffInput({ ...validStaff(), id: USER_ID }, { isCreate: true }));
  invalid(validateStaffInput({ ...validStaff(), name: 'n'.repeat(121) }, { isCreate: true }));
  invalid(validateStaffInput({ ...validStaff(), department: 'd'.repeat(81) }, { isCreate: true }));
  invalid(validateStaffInput({ ...validStaff(), phone_e164: '919000000001' }, { isCreate: true }));
  invalid(validateStaffInput({ ...validStaff(), phone_e164: null }, { isCreate: true }));
  invalid(validateStaffInput({ ...validStaff(), days: [] }, { isCreate: true }));
  invalid(validateStaffInput({ ...validStaff(), days: [0, 0] }, { isCreate: true }));
  invalid(validateStaffInput({ ...validStaff(), days: [7] }, { isCreate: true }));
  invalid(validateStaffInput({ ...validStaff(), days: [1.5] }, { isCreate: true }));
  invalid(validateStaffInput({ ...validStaff(), days: ['1'] }, { isCreate: true }));
  invalid(validateStaffInput({ ...validStaff(), from_time: '9:00' }, { isCreate: true }));
  invalid(validateStaffInput({ ...validStaff(), to_time: '24:00' }, { isCreate: true }));
  invalid(validateStaffInput({ ...validStaff(), to_time: '09:00' }, { isCreate: true }));
  invalid(validateStaffInput({ ...validStaff(), rank: 0 }, { isCreate: true }));
  invalid(validateStaffInput({ ...validStaff(), rank: 100 }, { isCreate: true }));
  invalid(validateStaffInput({ ...validStaff(), rank: 1.5 }, { isCreate: true }));
  invalid(validateStaffInput({ ...validStaff(), active: 'true' }, { isCreate: true }));

  // Update partial.
  const updated = valid(validateStaffInput(deepFreeze({ active: false, rank: 99 }), { isCreate: false }));
  assert.deepEqual(updated, { active: false, rank: 99 });
  invalid(validateStaffInput({}, { isCreate: false }));
  invalid(validateStaffInput({ from_time: '09:00', to_time: '09:00' }, { isCreate: false }));
  invalid(validateStaffInput({ from_time: null }, { isCreate: false }));
  invalid(validateStaffInput({ days: [] }, { isCreate: false }));
  invalid(validateStaffInput({ phone_e164: '+0190000000' }, { isCreate: false }));
});

test('9. validateSettingsPatch rejects empty/unknown/disallowed keys and validates languages/booleans/times/days/ints', () => {
  invalid(validateSettingsPatch(null));
  invalid(validateSettingsPatch([]));
  invalid(validateSettingsPatch({}));
  for (const key of [
    'transfer_enabled',
    'start_hook_mode',
    'ticket_tool_mode',
    'catalog_version',
    'published_catalog_version',
    'deployment_status',
    'deployment_app_version',
    'provider_margin',
    'unknown_key',
  ]) {
    invalid(validateSettingsPatch({ [key]: true }), key);
  }
  invalid(
    validateSettingsPatch(JSON.parse('{"__proto__":{"a":1}}')),
  );

  // languages
  assert.deepEqual(
    valid(validateSettingsPatch(deepFreeze({ languages: [' Telugu ', 'Hindi', 'Telugu', ''] }))),
    { languages: ['Telugu', 'Hindi'] },
  );
  assert.deepEqual(valid(validateSettingsPatch({ languages: null })), { languages: null });
  assert.deepEqual(valid(validateSettingsPatch({ languages: [] })), { languages: null });
  assert.equal(valid(validateSettingsPatch({ languages: Array.from({ length: 20 }, (_, i) => `l${i}`) })).languages.length, 20);
  invalid(validateSettingsPatch({ languages: Array.from({ length: 21 }, (_, i) => `l${i}`) }));
  invalid(validateSettingsPatch({ languages: ['x'.repeat(41)] }));
  invalid(validateSettingsPatch({ languages: ['ok', 1] }));
  invalid(validateSettingsPatch({ languages: 'Telugu' }));

  // booleans (callback_auto_enabled true requires the completeness fields; covered in test 10)
  assert.deepEqual(valid(validateSettingsPatch({ callback_auto_enabled: false })), {
    callback_auto_enabled: false,
  });
  for (const bad of [1, 0, 'true', null, undefined]) {
    invalid(validateSettingsPatch({ callback_auto_enabled: bad }), `callback_auto_enabled=${String(bad)}`);
  }
  for (const key of ['digest_enabled', 'missed_call_task', 'mask_pii']) {
    assert.deepEqual(valid(validateSettingsPatch({ [key]: true })), { [key]: true });
    assert.deepEqual(valid(validateSettingsPatch({ [key]: false })), { [key]: false });
    for (const bad of [1, 0, 'true', null, undefined]) {
      invalid(validateSettingsPatch({ [key]: bad }), `${key}=${String(bad)}`);
    }
  }

  // times
  for (const key of ['callback_start', 'callback_end', 'callback_default_time', 'digest_time']) {
    assert.deepEqual(valid(validateSettingsPatch({ [key]: '09:30' })), { [key]: '09:30' });
    assert.deepEqual(valid(validateSettingsPatch({ [key]: '09:30:45' })), { [key]: '09:30:45' });
    assert.deepEqual(valid(validateSettingsPatch({ [key]: null })), { [key]: null });
    for (const bad of ['', '9:30', '24:00', '09:60', '09:30:60', 930, true]) {
      invalid(validateSettingsPatch({ [key]: bad }), `${key}=${String(bad)}`);
    }
  }

  // callback_days
  assert.deepEqual(valid(validateSettingsPatch({ callback_days: [0, 6, 3] })), { callback_days: [0, 6, 3] });
  assert.deepEqual(valid(validateSettingsPatch({ callback_days: null })), { callback_days: null });
  assert.deepEqual(valid(validateSettingsPatch({ callback_days: [] })), { callback_days: null });
  for (const bad of [[0, 0], [7], [-1], [1.5], ['1'], [1, '2'], '1,2', {}]) {
    invalid(validateSettingsPatch({ callback_days: bad }), JSON.stringify(bad));
  }

  // numeric bounds
  assert.equal(valid(validateSettingsPatch({ callback_max_attempts: 1 })).callback_max_attempts, 1);
  assert.equal(valid(validateSettingsPatch({ callback_max_attempts: 10 })).callback_max_attempts, 10);
  assert.equal(valid(validateSettingsPatch({ callback_gap_minutes: 1 })).callback_gap_minutes, 1);
  assert.equal(valid(validateSettingsPatch({ callback_gap_minutes: 1440 })).callback_gap_minutes, 1440);
  assert.equal(valid(validateSettingsPatch({ callback_max_days_ahead: 1 })).callback_max_days_ahead, 1);
  assert.equal(valid(validateSettingsPatch({ callback_max_days_ahead: 60 })).callback_max_days_ahead, 60);
  for (const [key, badValues] of [
    ['callback_max_attempts', [0, 11, 1.5, '3', null]],
    ['callback_gap_minutes', [0, 1441, 1.5, '5', null]],
    ['callback_max_days_ahead', [0, 61, 1.5, '5', null]],
  ]) {
    for (const bad of badValues) invalid(validateSettingsPatch({ [key]: bad }), `${key}=${String(bad)}`);
  }
});

test('10. validateSettingsPatch validates sla_hours, merge, scoring, audio, email, amounts and callback completeness', () => {
  // sla_hours
  assert.deepEqual(
    valid(validateSettingsPatch({ sla_hours: { urgent: 4, high: null, normal: 720, low: 0.5 } })),
    { sla_hours: { urgent: 4, high: null, normal: 720, low: 0.5 } },
  );
  assert.deepEqual(valid(validateSettingsPatch({ sla_hours: null })), { sla_hours: null });
  assert.deepEqual(valid(validateSettingsPatch({ sla_hours: {} })), { sla_hours: null });
  for (const bad of [{ critical: 1 }, { urgent: 0 }, { urgent: -1 }, { urgent: 721 }, { urgent: '4' }, { urgent: NaN }, 'urgent', []]) {
    invalid(validateSettingsPatch({ sla_hours: bad }), JSON.stringify(bad));
  }

  // merge_tickets_hours
  assert.deepEqual(valid(validateSettingsPatch({ merge_tickets_hours: 1 })), { merge_tickets_hours: 1 });
  assert.deepEqual(valid(validateSettingsPatch({ merge_tickets_hours: 720 })), { merge_tickets_hours: 720 });
  assert.deepEqual(valid(validateSettingsPatch({ merge_tickets_hours: null })), { merge_tickets_hours: null });
  for (const bad of [0, 721, 1.5, '5']) invalid(validateSettingsPatch({ merge_tickets_hours: bad }));

  // scoring
  const bands = { hot_min: 85, warm_min: 50, cold_min: 5, closed: 0 };
  const fullScoring = { weights: { house_construction: 0, purchase_visit: 100 }, bands };
  assert.deepEqual(valid(validateSettingsPatch({ scoring: deepFreeze(fullScoring) })), { scoring: fullScoring });
  assert.deepEqual(valid(validateSettingsPatch({ scoring: { bands: { hot_min: 90 } } })), {
    scoring: { bands: { hot_min: 90 } },
  });
  assert.deepEqual(valid(validateSettingsPatch({ scoring: { weights: { branch_info: 0 } } })), {
    scoring: { weights: { branch_info: 0 } },
  });
  assert.deepEqual(valid(validateSettingsPatch({ scoring: { bands: { closed: 0, cold_min: 0 } } })), {
    scoring: { bands: { closed: 0, cold_min: 0 } },
  });
  invalid(validateSettingsPatch({ scoring: {} }));
  invalid(validateSettingsPatch({ scoring: null }));
  invalid(validateSettingsPatch({ scoring: { extra: {} } }));
  invalid(validateSettingsPatch({ scoring: { weights: {} } }));
  invalid(validateSettingsPatch({ scoring: { bands: {} } }));
  invalid(validateSettingsPatch({ scoring: { weights: { unknown_signal: 10 } } }));
  invalid(validateSettingsPatch({ scoring: { weights: { branch_info: 101 } } }));
  invalid(validateSettingsPatch({ scoring: { weights: { branch_info: -1 } } }));
  invalid(validateSettingsPatch({ scoring: { weights: { branch_info: '5' } } }));
  invalid(validateSettingsPatch({ scoring: { weights: [] } }));
  invalid(validateSettingsPatch({ scoring: { bands: { hot_min: 101 } } }));
  invalid(validateSettingsPatch({ scoring: { bands: { hot_min: -1 } } }));
  invalid(validateSettingsPatch({ scoring: { bands: { unknown_band: 1 } } }));
  invalid(validateSettingsPatch({ scoring: { bands: { closed: 10, cold_min: 5 } } }));
  invalid(validateSettingsPatch({ scoring: { bands: { cold_min: 60, warm_min: 40 } } }));
  invalid(validateSettingsPatch({ scoring: { bands: { warm_min: 90, hot_min: 70 } } }));
  invalid(validateSettingsPatch({ scoring: { bands: { hot_min: 0 } } }));

  // audio
  for (const mode of ['on_demand', 'flagged_only', 'all']) {
    assert.deepEqual(valid(validateSettingsPatch({ audio_mode: mode })), { audio_mode: mode });
  }
  for (const bad of ['all_audio', '', null, 1]) invalid(validateSettingsPatch({ audio_mode: bad }));
  assert.deepEqual(valid(validateSettingsPatch({ audio_archive_cap_mb: 50 })), { audio_archive_cap_mb: 50 });
  assert.deepEqual(valid(validateSettingsPatch({ audio_archive_cap_mb: 1024 })), { audio_archive_cap_mb: 1024 });
  for (const bad of [49, 1025, 100.5, '600', null]) invalid(validateSettingsPatch({ audio_archive_cap_mb: bad }));

  // notifications / amounts
  assert.deepEqual(valid(validateSettingsPatch({ alert_email: ` ${SYNTHETIC_EMAIL} ` })), {
    alert_email: SYNTHETIC_EMAIL,
  });
  assert.deepEqual(valid(validateSettingsPatch({ alert_email: null })), { alert_email: null });
  assert.deepEqual(valid(validateSettingsPatch({ alert_email: '   ' })), { alert_email: null });
  for (const bad of ['not-an-email', 'a@b', `${'a'.repeat(321)}@b.co`, 42]) {
    invalid(validateSettingsPatch({ alert_email: bad }), String(bad));
  }
  assert.deepEqual(valid(validateSettingsPatch({ alert_whatsapp: ' +919000000601 ' })), {
    alert_whatsapp: SYNTHETIC_PHONE,
  });
  assert.deepEqual(valid(validateSettingsPatch({ alert_whatsapp: '  ' })), { alert_whatsapp: null });
  assert.deepEqual(valid(validateSettingsPatch({ alert_whatsapp: null })), { alert_whatsapp: null });
  invalid(validateSettingsPatch({ alert_whatsapp: 'x'.repeat(41) }));
  invalid(validateSettingsPatch({ alert_whatsapp: 42 }));
  for (const key of ['low_balance_amount', 'negative_grace']) {
    assert.deepEqual(valid(validateSettingsPatch({ [key]: 0 })), { [key]: 0 });
    assert.deepEqual(valid(validateSettingsPatch({ [key]: 9999999 })), { [key]: 9999999 });
    assert.deepEqual(valid(validateSettingsPatch({ [key]: 10.5 })), { [key]: 10.5 });
    assert.deepEqual(valid(validateSettingsPatch({ [key]: null })), { [key]: null });
    for (const bad of [-1, 10000000, '5', true, NaN, Infinity]) {
      invalid(validateSettingsPatch({ [key]: bad }), `${key}=${String(bad)}`);
    }
  }

  // callback completeness when enabling auto callbacks
  const completeCallback = {
    callback_auto_enabled: true,
    callback_start: '10:00',
    callback_end: '18:00',
    callback_days: [1, 2, 3, 4, 5],
    callback_max_attempts: 3,
    callback_gap_minutes: 30,
    callback_max_days_ahead: 7,
  };
  const callbackValue = valid(validateSettingsPatch(deepFreeze(completeCallback)));
  assert.deepEqual(callbackValue, completeCallback);
  for (const missing of [
    'callback_start',
    'callback_end',
    'callback_days',
    'callback_max_attempts',
    'callback_gap_minutes',
    'callback_max_days_ahead',
  ]) {
    const body = { ...completeCallback };
    delete body[missing];
    invalid(validateSettingsPatch(body), `missing ${missing}`);
  }
  invalid(validateSettingsPatch({ ...completeCallback, callback_start: null }));
  invalid(validateSettingsPatch({ ...completeCallback, callback_end: null }));
  invalid(validateSettingsPatch({ ...completeCallback, callback_days: [] }));
  assert.deepEqual(valid(validateSettingsPatch({ callback_auto_enabled: false })), {
    callback_auto_enabled: false,
  });
});

test('11. isOutOfDate implements the fail-safe matrix and never throws', () => {
  const truthy = [
    [5, null],
    [5, undefined],
    [5, ''],
    [5, '   '],
    [5, 'abc'],
    [5, 'NaN'],
    [5, 'Infinity'],
    [5, '0x10'],
    [5, Infinity],
    [5, NaN],
    [null, 5],
    [undefined, 5],
    ['', 5],
    ['   ', 5],
    ['abc', 5],
    [{}, 5],
    [[], 5],
    [true, 5],
    [null, null],
    [undefined, undefined],
    [NaN, NaN],
    [5, 4],
    [10, 9],
    ['10', '9'],
    [6, '5'],
    [1, 0],
    [0.5, 0],
    [null, '5'],
    ['5', null],
  ];
  for (const [catalog, published] of truthy) {
    assert.equal(isOutOfDate(catalog, published), true, `${JSON.stringify(catalog)} vs ${JSON.stringify(published)}`);
  }

  const falsy = [
    [5, 5],
    ['5', '5'],
    [' 5 ', '5'],
    [5, '5'],
    ['5', 5],
    [4, 5],
    ['3', '5'],
    [0, 0],
    ['0', '0'],
    [0, 1],
  ];
  for (const [catalog, published] of falsy) {
    assert.equal(isOutOfDate(catalog, published), false, `${JSON.stringify(catalog)} vs ${JSON.stringify(published)}`);
  }

  // Never throws for weird inputs.
  assert.equal(isOutOfDate(Symbol('x'), 1), true);
  assert.equal(isOutOfDate(1, Symbol('x')), true);
  assert.equal(typeof isOutOfDate(1, 1), 'boolean');
});

test('12. validateAgentModesInput, validateKnowledgePublishRequest and validateReleaseInput enforce exact shapes', () => {
  assert.deepEqual(valid(validateAgentModesInput({ start_hook_mode: 'off', ticket_tool_mode: 'on' })), {
    start_hook_mode: 'off',
    ticket_tool_mode: 'on',
  });
  assert.deepEqual(valid(validateAgentModesInput({ start_hook_mode: 'full', ticket_tool_mode: 'lite' })), {
    start_hook_mode: 'full',
    ticket_tool_mode: 'lite',
  });
  invalid(validateAgentModesInput({ start_hook_mode: 'off' }));
  invalid(validateAgentModesInput({ ticket_tool_mode: 'on' }));
  invalid(validateAgentModesInput({ start_hook_mode: 'on', ticket_tool_mode: 'on' }));
  invalid(validateAgentModesInput({ start_hook_mode: 'off', ticket_tool_mode: 'off' }));
  invalid(validateAgentModesInput({ start_hook_mode: 'off', ticket_tool_mode: 'on', extra: true }));
  invalid(validateAgentModesInput(null));

  // knowledge publish request
  assert.deepEqual(valid(validateKnowledgePublishRequest({ action: 'preview' })), { action: 'preview' });
  invalid(validateKnowledgePublishRequest({ action: 'preview', note: 'x' }));
  assert.deepEqual(
    valid(validateKnowledgePublishRequest(deepFreeze({ action: 'publish', catalog_version: 7, note: ' note ' }))),
    { action: 'publish', catalog_version: 7, note: 'note' },
  );
  assert.deepEqual(valid(validateKnowledgePublishRequest({ action: 'publish', catalog_version: 7 })), {
    action: 'publish',
    catalog_version: 7,
    note: null,
  });
  for (const bad of [
    { action: 'publish' },
    { action: 'publish', catalog_version: 0 },
    { action: 'publish', catalog_version: -1 },
    { action: 'publish', catalog_version: 1.5 },
    { action: 'publish', catalog_version: '7' },
    { action: 'publish', catalog_version: 7, note: 'n'.repeat(501) },
    { action: 'publish', catalog_version: 7, extra: true },
  ]) {
    invalid(validateKnowledgePublishRequest(bad), JSON.stringify(bad));
  }
  assert.deepEqual(
    valid(
      validateKnowledgePublishRequest(
        deepFreeze({
          action: 'record_applied',
          publication_id: 12,
          app_id: ' Synthetic App ',
          agent_version: 4,
          apply_method: 'mcp',
          note: ' synthetic note ',
        }),
      ),
    ),
    {
      action: 'record_applied',
      publication_id: 12,
      app_id: 'Synthetic App',
      agent_version: 4,
      apply_method: 'mcp',
      note: 'synthetic note',
    },
  );
  assert.deepEqual(
    valid(
      validateKnowledgePublishRequest({
        action: 'record_applied',
        publication_id: 12,
        agent_version: 4,
        apply_method: 'paste',
      }),
    ),
    {
      action: 'record_applied',
      publication_id: 12,
      app_id: null,
      agent_version: 4,
      apply_method: 'paste',
      note: null,
    },
  );
  for (const bad of [
    { action: 'record_applied', publication_id: 0, agent_version: 4, apply_method: 'paste' },
    { action: 'record_applied', publication_id: 1, agent_version: 0, apply_method: 'paste' },
    { action: 'record_applied', publication_id: 1, agent_version: 4, apply_method: 'api' },
    { action: 'record_applied', publication_id: 1, agent_version: 4 },
    { action: 'record_applied', publication_id: 1, agent_version: 4, apply_method: 'paste', app_id: 'a'.repeat(201) },
    { action: 'record_applied', publication_id: 1, agent_version: 4, apply_method: 'paste', app_id: 42 },
    { action: 'record_applied', publication_id: 1, agent_version: 4, apply_method: 'paste', note: 'n'.repeat(501) },
    { action: 'record_applied', publication_id: 1, agent_version: 4, apply_method: 'paste', extra: 1 },
  ]) {
    invalid(validateKnowledgePublishRequest(bad), JSON.stringify(bad));
  }
  assert.deepEqual(
    valid(validateKnowledgePublishRequest({ action: 'mark_staging_tested', publication_id: 12 })),
    { action: 'mark_staging_tested', publication_id: 12, note: null },
  );
  assert.deepEqual(
    valid(validateKnowledgePublishRequest({ action: 'mark_staging_tested', publication_id: 12, note: ' tested ' })),
    { action: 'mark_staging_tested', publication_id: 12, note: 'tested' },
  );
  invalid(validateKnowledgePublishRequest({ action: 'mark_staging_tested' }));
  invalid(validateKnowledgePublishRequest({ action: 'mark_staging_tested', publication_id: 0 }));
  invalid(validateKnowledgePublishRequest({ action: 'mark_staging_tested', publication_id: 1, note: 'n'.repeat(501) }));
  invalid(validateKnowledgePublishRequest({ action: 'mark_staging_tested', publication_id: 1, extra: 1 }));
  invalid(validateKnowledgePublishRequest({ action: 'apply' }));
  invalid(validateKnowledgePublishRequest({}));
  invalid(validateKnowledgePublishRequest(null));

  // release
  assert.deepEqual(
    valid(validateReleaseInput(deepFreeze({ action: 'release', target_app_version: 4, confirm: true }))),
    { action: 'release', target_app_version: 4, strategy: 'pause_resume', confirm: true },
  );
  assert.deepEqual(
    valid(
      validateReleaseInput({
        action: 'rollback',
        target_app_version: 2,
        strategy: 'active_patch',
        confirm: false,
      }),
    ),
    { action: 'rollback', target_app_version: 2, strategy: 'active_patch', confirm: false },
  );
  for (const bad of [
    { action: 'release', target_app_version: 4 },
    { action: 'release', target_app_version: 0, confirm: true },
    { action: 'release', target_app_version: 1.5, confirm: true },
    { action: 'release', target_app_version: '4', confirm: true },
    { action: 'deploy', target_app_version: 4, confirm: true },
    { action: 'release', target_app_version: 4, strategy: 'in_place', confirm: true },
    { action: 'release', target_app_version: 4, strategy: null, confirm: true },
    { action: 'release', target_app_version: 4, confirm: 'true' },
    { action: 'release', target_app_version: 4, confirm: true, extra: 1 },
    { action: 'release', target_app_version: 4, confirm: 1 },
  ]) {
    invalid(validateReleaseInput(bad), JSON.stringify(bad));
  }
  invalid(validateReleaseInput(null));
});

test('13. validateUserProfilePatch enforces keys, role allowlist, full_name length and non-empty patch', () => {
  assert.deepEqual(valid(validateUserProfilePatch(deepFreeze({ full_name: ' Synthetic User ' }))), {
    full_name: 'Synthetic User',
  });
  assert.deepEqual(valid(validateUserProfilePatch({ full_name: null })), { full_name: null });
  assert.deepEqual(valid(validateUserProfilePatch({ full_name: '   ' })), { full_name: null });
  assert.deepEqual(valid(validateUserProfilePatch({ role: 'manager' })), { role: 'manager' });
  assert.deepEqual(valid(validateUserProfilePatch({ active: false })), { active: false });
  assert.deepEqual(valid(validateUserProfilePatch({ full_name: 'n'.repeat(200), role: 'admin', active: true })), {
    full_name: 'n'.repeat(200),
    role: 'admin',
    active: true,
  });
  invalid(validateUserProfilePatch({}));
  invalid(validateUserProfilePatch(null));
  invalid(validateUserProfilePatch({ full_name: 'n'.repeat(201) }));
  invalid(validateUserProfilePatch({ full_name: 42 }));
  invalid(validateUserProfilePatch({ role: 'superuser' }));
  invalid(validateUserProfilePatch({ role: 'Admin' }));
  invalid(validateUserProfilePatch({ active: 'false' }));
  invalid(validateUserProfilePatch({ id: USER_ID }));
  invalid(validateUserProfilePatch({ email: SYNTHETIC_EMAIL }));
  invalid(validateUserProfilePatch({ patch: { role: 'admin' } }));
});

test('14. mapAdminStoreFailure maps every known code to a fixed response and hides unknown text', async () => {
  const expected = [
    ['forbidden_actor', 403, 'forbidden'],
    ['item_not_found', 404, 'item_not_found'],
    ['branch_not_found', 404, 'branch_not_found'],
    ['staff_not_found', 404, 'staff_not_found'],
    ['publication_not_found', 404, 'publication_not_found'],
    ['user_not_found', 404, 'user_not_found'],
    ['invalid_payload', 400, 'invalid_payload'],
    ['invalid_action', 400, 'invalid_action'],
    ['invalid_reason', 400, 'invalid_reason'],
    ['invalid_import', 400, 'invalid_import'],
    ['confirmation_required', 400, 'confirmation_required'],
    ['stale_catalog_version', 409, 'stale_catalog_version'],
    ['last_admin_required', 409, 'last_admin_required'],
    ['self_change_forbidden', 409, 'self_change_forbidden'],
    ['target_version_not_recorded', 409, 'target_version_not_recorded'],
    ['staging_test_required', 409, 'staging_test_required'],
    ['deployment_not_configured', 409, 'deployment_not_configured'],
    ['active_patch_not_verified', 409, 'active_patch_not_verified'],
    ['already_on_version', 409, 'already_on_version'],
    ['provider_error', 502, 'provider_error'],
  ];

  for (const [code, status, bodyError] of expected) {
    for (const input of [code, ` ${code} `]) {
      const res = mapAdminStoreFailure(input);
      assert.equal(res.status, status, code);
      assert.equal(res.headers.get('content-type'), 'application/json');
      assert.equal(res.headers.get('access-control-allow-origin'), '*');
      assert.deepEqual(await res.json(), { ok: false, error: bodyError }, code);
    }
  }

  const unknownInputs = [
    'rpc_error',
    'store_error',
    'invalid_rpc_response',
    'invalid_payload extra detail',
    'forbidden_actor +919000000601 raw-db-secret-value',
    '',
    '   ',
    null,
    undefined,
    42,
    {},
    new Error('boom +919000000601 raw-db-secret-value'),
    new Error('forbidden_actor extra detail'),
  ];
  for (const input of unknownInputs) {
    const res = mapAdminStoreFailure(input);
    assert.equal(res.status, 500, String(input));
    const text = await res.text();
    assert.deepEqual(JSON.parse(text), { ok: false, error: 'internal_error' });
    assert.ok(!text.includes('boom'));
    assert.ok(!text.includes('raw-db-secret-value'));
    assert.ok(!text.includes('+919000000601'));
    assert.ok(!text.includes('forbidden_actor'));
  }
});

test('15. editor-rules.ts is pure erasable TypeScript with no env/network/logging/table access or secret literals', () => {
  const source = read('supabase/functions/_shared/editor-rules.ts');

  assert.ok(!source.includes('node:'), 'must not import node builtins');
  assert.ok(!source.includes('Deno.'), 'must not use Deno');
  assert.ok(!source.includes('process.env'), 'must not read process.env');
  assert.ok(!source.includes('fetch('), 'must not fetch');
  assert.ok(!source.includes('console.'), 'must not log');
  assert.ok(!/\benum\s+/.test(source), 'must not use enum declarations');
  assert.ok(!/\bnamespace\s+/.test(source), 'must not use namespace declarations');
  assert.ok(!source.includes('.from('), 'must not access tables');
  assert.ok(!source.includes('.rpc('), 'must not call RPCs');
  assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(source), 'must not contain sk_ literals');
  assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(source), 'must not contain whsec_ literals');
  assert.ok(!/Bearer\s+[A-Za-z0-9._-]{10,}/.test(source), 'must not contain bearer literals');
  assert.ok(!source.includes('.env.local'), 'must not reference env files');
  assert.ok(!source.includes('--no-verify-jwt'), 'must not contain deploy flags');
  assert.ok(!source.includes('SUPABASE_SERVICE_ROLE_KEY'), 'must not reference service-role env names');

  assert.match(
    source,
    /import\s*\{\s*jsonResponse\s*\}\s*from\s*'\.\/dashboard-auth\.ts'/,
    'must import jsonResponse from ./dashboard-auth.ts',
  );
  for (const needle of [
    'export const CATALOG_CATEGORIES',
    'export const SETTINGS_ALLOWED_KEYS',
    'export const SCORING_WEIGHT_KEYS',
    'export const SCORING_BAND_KEYS',
    'export const SLA_PRIORITY_KEYS',
    'export const START_HOOK_MODES',
    'export const TICKET_TOOL_MODES',
    'export const APPLY_METHODS',
    'export const RELEASE_ACTIONS',
    'export const RELEASE_STRATEGIES',
    'export const DEPLOYMENT_STEP_ACTIONS',
    'export const USER_ROLES',
    'export function isPlainObject',
    'export function isUuid',
    'export function isValidEmail',
    'export function isValidTime',
    'export function normaliseStringArray',
    'export function validateCatalogItemInput',
    'export function validateCatalogImportRows',
    'export function validateBranchInput',
    'export function validateBusinessHoursInput',
    'export function validateHolidaysInput',
    'export function validateStaffInput',
    'export function validateSettingsPatch',
    'export function validateAgentModesInput',
    'export function validateKnowledgePublishRequest',
    'export function validateReleaseInput',
    'export function validateUserProfilePatch',
    'export function mapAdminStoreFailure',
    'export function isOutOfDate',
  ]) {
    assert.ok(source.includes(needle), `editor-rules.ts must contain: ${needle}`);
  }
  for (const code of [
    'forbidden_actor',
    'item_not_found',
    'branch_not_found',
    'staff_not_found',
    'publication_not_found',
    'user_not_found',
    'invalid_payload',
    'invalid_action',
    'invalid_reason',
    'invalid_import',
    'confirmation_required',
    'stale_catalog_version',
    'last_admin_required',
    'self_change_forbidden',
    'target_version_not_recorded',
    'staging_test_required',
    'deployment_not_configured',
    'active_patch_not_verified',
    'already_on_version',
    'provider_error',
    'internal_error',
  ]) {
    assert.ok(source.includes(`'${code}'`), `editor-rules.ts must map ${code}`);
  }
});

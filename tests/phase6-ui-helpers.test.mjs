// Zero-dependency tests for Phase 6 pure browser helpers.
// Run with: node --test tests/phase6-ui-helpers.test.mjs
// Only pure modules plus existing shared TypeScript parity modules are imported;
// no network, database, environment file reads or installed packages are used.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  PHASE6_CAPABILITIES,
  canManage,
  isManagerOrAdmin,
  isAdmin,
} from '../src/lib/admin-capabilities.mjs';
import { ROLES, CAPABILITIES } from '../src/lib/session.mjs';
import {
  CATALOG_CATEGORIES,
  DAY_LABELS,
  SCORING_WEIGHT_KEYS,
  SCORING_WEIGHT_LABELS,
  SCORING_BAND_KEYS,
  SLA_PRIORITY_KEYS,
  SLA_PRIORITY_LABELS,
  parseCatalogCsv,
  validateCatalogForm,
  validateBranchForm,
  branchHoursText,
  validateHoursForm,
  validateHolidaysForm,
  validateStaffForm,
  catalogChangeFields,
  outOfDateBanner,
  settingsFormFromRow,
  validateSettingsForm,
} from '../src/lib/editors.mjs';
import {
  outOfDateState,
  EXCLUDED_REASON_LABELS,
  formatExcludedReason,
  formatIncludedEntry,
  summarisePublishResult,
  buildPublishBody,
  buildRecordAppliedBody,
  buildStagingTestedBody,
  isStagingTested,
  applyMethodLabel,
  stagingReady,
} from '../src/lib/knowledge.mjs';
import {
  DAY_LABELS as HOURS_DAY_LABELS,
  istPartsFromEpochMs,
  computeBusinessStatus,
  selectRotaTransfer,
  whoIsOnRotaNow,
  formatBusinessStatus,
  formatTimeRange,
} from '../src/lib/hours.mjs';
import {
  AGENT_OUTPUT_VARIABLE_NAMES,
  START_HOOK_MODES,
  TICKET_TOOL_MODES,
  RELEASE_ACTIONS,
  RELEASE_STRATEGIES,
  modeLabel,
  deploymentStatusLabel,
  currentCallCountLabel,
  versionsForRollback,
  validateReleaseForm,
  buildReleaseBody,
  buildRollbackBody,
  buildAgentModesBody,
} from '../src/lib/agent.mjs';
import {
  computeBusinessStatus as tsComputeBusinessStatus,
  selectRotaTransfer as tsSelectRotaTransfer,
  istPartsFromEpochMs as tsIstPartsFromEpochMs,
} from '../supabase/functions/_shared/caller-context.ts';
import { OUTPUT_VARIABLE_NAMES } from '../supabase/functions/_shared/agent-variables.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const PURE_MODULES = [
  'src/lib/admin-capabilities.mjs',
  'src/lib/editors.mjs',
  'src/lib/knowledge.mjs',
  'src/lib/hours.mjs',
  'src/lib/agent.mjs',
];

function deepFreeze(value) {
  if (value === null || typeof value !== 'object') return value;
  for (const key of Object.keys(value)) deepFreeze(value[key]);
  return Object.freeze(value);
}

// ---------------------------------------------------------------------------
// Capability matrix
// ---------------------------------------------------------------------------

test('PHASE6_CAPABILITIES has the exact role matrix and helper predicates', () => {
  const expected = {
    manageCatalog: ['admin', 'manager'],
    manageBranches: ['admin', 'manager'],
    manageStaffHours: ['admin', 'manager'],
    manageSettings: ['admin', 'manager'],
    manageUsers: ['admin'],
    manageAgentModes: ['admin', 'manager'],
    manageRelease: ['admin', 'manager'],
    publishKnowledge: ['admin', 'manager'],
    viewPublish: ['admin', 'manager'],
    viewSettings: ['admin', 'manager'],
  };
  assert.deepEqual(Object.keys(PHASE6_CAPABILITIES).sort(), Object.keys(expected).sort());
  for (const [capability, roles] of Object.entries(expected)) {
    assert.deepEqual([...PHASE6_CAPABILITIES[capability]], roles, capability);
    for (const role of ['admin', 'manager', 'agent', 'viewer']) {
      assert.equal(
        canManage(role, capability),
        roles.includes(role),
        `${role} ${capability}`,
      );
    }
    for (const invalidRole of [undefined, null, '', 'superuser', 'Admin', 42, {}, []]) {
      assert.equal(canManage(invalidRole, capability), false);
    }
  }
  for (const role of ['admin', 'manager', 'agent', 'viewer']) {
    assert.equal(canManage(role, 'notACapability'), false);
    assert.equal(canManage(role, 'toString'), false);
    assert.equal(canManage(role, null), false);
  }
  assert.equal(isManagerOrAdmin('admin'), true);
  assert.equal(isManagerOrAdmin('manager'), true);
  assert.equal(isManagerOrAdmin('agent'), false);
  assert.equal(isManagerOrAdmin('viewer'), false);
  assert.equal(isManagerOrAdmin(null), false);
  assert.equal(isManagerOrAdmin('Admin'), false);
  assert.equal(isAdmin('admin'), true);
  assert.equal(isAdmin('manager'), false);
  assert.equal(isAdmin('agent'), false);
  assert.equal(isAdmin('viewer'), false);
  assert.equal(isAdmin(undefined), false);
});

test('session.mjs CAPABILITIES stays frozen and untouched by Phase 6 capabilities', () => {
  assert.deepEqual(ROLES, ['admin', 'manager', 'agent', 'viewer']);
  assert.deepEqual(Object.keys(CAPABILITIES).sort(), [
    'addNotes',
    'blockContact',
    'eraseContact',
    'lockScore',
    'readManagerAlerts',
    'reviewCalls',
    'streamAudio',
    'updateAnyTicket',
    'updateAssignedTicket',
    'writeContacts',
  ]);
  assert.deepEqual(CAPABILITIES.writeContacts, ['admin', 'manager']);
  assert.deepEqual(CAPABILITIES.addNotes, ['admin', 'manager', 'agent']);
  assert.deepEqual(CAPABILITIES.blockContact, ['admin', 'manager']);
  assert.deepEqual(CAPABILITIES.lockScore, ['admin', 'manager']);
  assert.deepEqual(CAPABILITIES.eraseContact, ['admin', 'manager']);
  assert.deepEqual(CAPABILITIES.reviewCalls, ['admin', 'manager', 'agent']);
  assert.deepEqual(CAPABILITIES.streamAudio, ['admin', 'manager', 'agent']);
  assert.deepEqual(CAPABILITIES.updateAnyTicket, ['admin', 'manager']);
  assert.deepEqual(CAPABILITIES.updateAssignedTicket, ['agent']);
  assert.deepEqual(CAPABILITIES.readManagerAlerts, ['admin', 'manager']);
  const sessionSource = read('src/lib/session.mjs');
  assert.ok(!sessionSource.includes('PHASE6_CAPABILITIES'));
  assert.ok(!sessionSource.includes('manageCatalog'));
  assert.ok(!sessionSource.includes('admin-capabilities'));
});

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

test('editor constants match schema categories, day labels, scoring seed keys and SLA priorities', () => {
  assert.deepEqual([...CATALOG_CATEGORIES], [
    'wires',
    'switches',
    'lighting',
    'sanitary_plumbing',
    'fans_appliances',
    'jaguar',
    'other',
  ]);
  assert.deepEqual([...DAY_LABELS], [
    'Sunday',
    'Monday',
    'Tuesday',
    'Wednesday',
    'Thursday',
    'Friday',
    'Saturday',
  ]);
  assert.equal(SCORING_WEIGHT_KEYS.length, 10);
  assert.deepEqual([...SCORING_WEIGHT_KEYS], [
    'house_construction',
    'purchase_visit',
    'price_or_product_with_series',
    'price_or_product_without_series',
    'branch_info',
    'estimate_required',
    'visit_time_given',
    'quantity_given',
    'talk_time_ge_60s',
    'repeat_caller_7d',
  ]);
  for (const key of SCORING_WEIGHT_KEYS) {
    assert.equal(typeof SCORING_WEIGHT_LABELS[key], 'string');
    assert.ok(SCORING_WEIGHT_LABELS[key].length > 0);
  }
  assert.deepEqual([...SCORING_BAND_KEYS].sort(), ['closed', 'cold_min', 'hot_min', 'warm_min']);
  assert.deepEqual([...SLA_PRIORITY_KEYS], ['urgent', 'high', 'normal', 'low']);
  assert.deepEqual(SLA_PRIORITY_LABELS, {
    urgent: 'Urgent',
    high: 'High',
    normal: 'Normal',
    low: 'Low',
  });
});

// ---------------------------------------------------------------------------
// CSV parsing
// ---------------------------------------------------------------------------

test('parseCatalogCsv handles quoted commas/newlines, CRLF, blank lines, headers case-insensitively and normalises rows', () => {
  const csv = [
    'Category , Brand , Series,Price,Price_Unit,Price_Approx,Pack_Sizes,Recommended,On_Request,Notes,Needs_Confirmation',
    'wires,Finolex,,"","",no,"90;180;300",yes,true,"Coil note, with comma\r\nand newline",',
    '',
    'switches,Legrand,Myra,120.50,piece,TRUE,"",0,1,"Quoted ""quote"" note",false',
  ].join('\r\n');
  const result = parseCatalogCsv(csv);
  assert.equal(result.ok, true);
  assert.equal(result.rows.length, 2);
  assert.deepEqual(result.rows[0], {
    category: 'wires',
    brand: 'Finolex',
    series: null,
    price: null,
    price_unit: null,
    price_approx: false,
    pack_sizes: ['90', '180', '300'],
    recommended: true,
    on_request: true,
    notes: 'Coil note, with comma\r\nand newline',
    needs_confirmation: true,
    active: true,
  });
  assert.deepEqual(result.rows[1], {
    category: 'switches',
    brand: 'Legrand',
    series: 'Myra',
    price: 120.5,
    price_unit: 'piece',
    price_approx: true,
    pack_sizes: null,
    recommended: false,
    on_request: true,
    notes: 'Quoted "quote" note',
    needs_confirmation: false,
    active: true,
  });
});

test('parseCatalogCsv defaults optional headers and needs_confirmation true, and keeps pack_sizes commas literal', () => {
  const csv = 'category,brand,pack_sizes,price_approx,notes\nwires,Polycab,"90, 180",no,"note, here"\n';
  const result = parseCatalogCsv(csv);
  assert.equal(result.ok, true);
  assert.equal(result.rows.length, 1);
  assert.deepEqual(result.rows[0], {
    category: 'wires',
    brand: 'Polycab',
    series: null,
    price: null,
    price_unit: null,
    price_approx: false,
    pack_sizes: ['90, 180'],
    recommended: false,
    on_request: false,
    notes: 'note, here',
    needs_confirmation: true,
    active: true,
  });

  const minimal = parseCatalogCsv('brand,category\nPolycab,wires\n');
  assert.equal(minimal.ok, true);
  assert.equal(minimal.rows[0].needs_confirmation, true);
  assert.equal(minimal.rows[0].active, true);
  assert.equal(minimal.rows[0].price_approx, false);
  assert.equal(minimal.rows[0].recommended, false);
  assert.equal(minimal.rows[0].on_request, false);
});

test('parseCatalogCsv rejects missing required headers, unknown/duplicate headers and empty input without throwing', () => {
  const missing = parseCatalogCsv('brand,series\nPolycab,Etira\n');
  assert.equal(missing.ok, false);
  assert.equal(missing.errors[0].row, 1);
  assert.match(missing.errors[0].error, /category/i);

  const unknown = parseCatalogCsv('category,brand,active\nwires,Polycab,true\n');
  assert.equal(unknown.ok, false);
  assert.ok(unknown.errors.some((entry) => /unknown column: active/i.test(entry.error)));

  const duplicate = parseCatalogCsv('category,brand,brand\nwires,Polycab,Polycab\n');
  assert.equal(duplicate.ok, false);
  assert.ok(duplicate.errors.some((entry) => /duplicate column/i.test(entry.error)));

  for (const input of ['', '   \n\r\n', 'category,brand\n', null, undefined, 42, {}]) {
    const result = parseCatalogCsv(input);
    assert.equal(result.ok, false);
    assert.ok(Array.isArray(result.errors) && result.errors.length > 0);
    assert.equal(typeof result.errors[0].row, 'number');
    assert.equal(typeof result.errors[0].error, 'string');
  }
});

test('parseCatalogCsv collects row errors, caps at 20 errors and rejects over maxRows', () => {
  const bad = parseCatalogCsv(
    'category,brand,price,price_approx,notes\n' +
      'unknown,Brand1,10,false,\n' +
      'wires,,abc,maybe,"' + 'x'.repeat(1001) + '"\n',
  );
  assert.equal(bad.ok, false);
  assert.ok(bad.errors.length >= 4);
  for (const entry of bad.errors) {
    assert.equal(typeof entry.row, 'number');
    assert.equal(typeof entry.error, 'string');
  }
  assert.ok(bad.errors.every((entry) => entry.row === 2 || entry.row === 3));

  const manyBadRows = ['category,brand'];
  for (let i = 0; i < 30; i += 1) manyBadRows.push('invalid,Brand' + i);
  const capped = parseCatalogCsv(manyBadRows.join('\n'));
  assert.equal(capped.ok, false);
  assert.equal(capped.errors.length, 20);

  const over = parseCatalogCsv('category,brand\nwires,A\nwires,B\nwires,C\n', { maxRows: 2 });
  assert.equal(over.ok, false);
  assert.match(over.errors[0].error, /maximum is 2/);

  const limitOne = parseCatalogCsv('category,brand\nwires,A\n', { maxRows: 1 });
  assert.equal(limitOne.ok, true);

  const bigRows = ['category,brand'];
  for (let i = 0; i < 501; i += 1) bigRows.push('wires,Brand' + i);
  const defaultCap = parseCatalogCsv(bigRows.join('\n'));
  assert.equal(defaultCap.ok, false);
  assert.match(defaultCap.errors[0].error, /maximum is 500/);

  const invalidOption = parseCatalogCsv('category,brand\nwires,A\n', { maxRows: 'nope' });
  assert.equal(invalidOption.ok, true);
});

test('parseCatalogCsv validates booleans, prices, categories, pack sizes and column counts without throwing', () => {
  const invalid = parseCatalogCsv(
    'category,brand,price,price_approx,recommended,on_request,needs_confirmation,pack_sizes\n' +
      'wires,Brand,-5,notbool,yes,yes,maybe,"a;b"\n' +
      'wires,Brand2,10000000,false,false,false,false,"aaaaaaaaaaaaaaaaaaaaa"\n',
  );
  assert.equal(invalid.ok, false);
  assert.ok(invalid.errors.some((entry) => entry.row === 2 && /price/i.test(entry.error)));
  assert.ok(invalid.errors.some((entry) => entry.row === 2 && /boolean|true or false/i.test(entry.error)));
  assert.ok(invalid.errors.some((entry) => entry.row === 3 && /price/i.test(entry.error)));
  assert.ok(invalid.errors.some((entry) => entry.row === 3 && /pack size/i.test(entry.error)));

  const tooManyColumns = parseCatalogCsv('category,brand\nwires,Brand,extra\n');
  assert.equal(tooManyColumns.ok, false);
  assert.match(tooManyColumns.errors[0].error, /too many columns/i);

  const booleans = parseCatalogCsv(
    'category,brand,price_approx,recommended,on_request,needs_confirmation\n' +
      'other,Brand,0,No,YES,False\n',
  );
  assert.equal(booleans.ok, true);
  assert.equal(booleans.rows[0].price_approx, false);
  assert.equal(booleans.rows[0].recommended, false);
  assert.equal(booleans.rows[0].on_request, true);
  assert.equal(booleans.rows[0].needs_confirmation, false);

  const unterminated = parseCatalogCsv('category,brand,notes\nwires,Brand,"unterminated\n');
  assert.equal(unterminated.ok, false);
  assert.ok(unterminated.errors.some((entry) => /unterminated/i.test(entry.error)));
});

// ---------------------------------------------------------------------------
// Catalog and branch forms
// ---------------------------------------------------------------------------

test('validateCatalogForm normalises create/update payloads, rejects invalid bounds and never mutates input', () => {
  const createForm = deepFreeze({
    category: ' switches ',
    brand: ' Legrand ',
    series: ' Myra ',
    price: '120.50',
    price_unit: ' piece ',
    price_approx: true,
    pack_sizes: '1, 2, 3',
    recommended: false,
    on_request: true,
    notes: '  note text  ',
    needs_confirmation: false,
    active: true,
  });
  const created = validateCatalogForm(createForm, { isCreate: true });
  assert.equal(created.ok, true);
  assert.deepEqual(created.value, {
    category: 'switches',
    brand: 'Legrand',
    series: 'Myra',
    price: 120.5,
    price_unit: 'piece',
    price_approx: true,
    pack_sizes: ['1', '2', '3'],
    recommended: false,
    on_request: true,
    notes: 'note text',
    needs_confirmation: false,
    active: true,
  });
  assert.deepEqual(createForm.pack_sizes, '1, 2, 3');

  const minimalCreate = validateCatalogForm({ category: 'wires', brand: 'Finolex' }, { isCreate: true });
  assert.equal(minimalCreate.ok, true);
  assert.deepEqual(minimalCreate.value, {
    category: 'wires',
    brand: 'Finolex',
    price_approx: false,
    recommended: false,
    on_request: false,
    needs_confirmation: true,
    active: true,
  });

  const partialUpdate = validateCatalogForm({ price: '' }, { isCreate: false });
  assert.deepEqual(partialUpdate, { ok: true, value: { price: null } });

  const invalidCases = [
    [{ category: 'bad', brand: 'X' }, { isCreate: true }],
    [{ category: 'wires', brand: '   ' }, { isCreate: true }],
    [{ category: 'wires', brand: 'X', price: -1 }, { isCreate: true }],
    [{ category: 'wires', brand: 'X', price: 10000000 }, { isCreate: true }],
    [{ category: 'wires', brand: 'X', price: 'abc' }, { isCreate: true }],
    [{ category: 'wires', brand: 'X', price_unit: 'x'.repeat(41) }, { isCreate: true }],
    [{ category: 'wires', brand: 'X', pack_sizes: Array.from({ length: 21 }, (_, i) => 's' + i) }, { isCreate: true }],
    [{ category: 'wires', brand: 'X', pack_sizes: ['x'.repeat(21)] }, { isCreate: true }],
    [{ category: 'wires', brand: 'X', notes: 'n'.repeat(1001) }, { isCreate: true }],
    [{ category: 'wires', brand: 'X', price_approx: 'yes' }, { isCreate: true }],
    [{ category: 'wires', brand: 'X', active: 'true' }, { isCreate: true }],
    [{ category: 'wires', brand: 'X', extra: 1 }, { isCreate: true }],
    [{}, { isCreate: false }],
    [null, { isCreate: true }],
    ['nope', { isCreate: true }],
  ];
  for (const [input, options] of invalidCases) {
    const result = validateCatalogForm(input, options);
    assert.equal(result.ok, false, JSON.stringify(input));
    assert.equal(typeof result.error, 'string');
    assert.ok(Array.isArray(result.errors) && result.errors.length > 0);
  }
});

test('validateBranchForm normalises create/update payloads and rejects code mutation and bad fields', () => {
  const createForm = deepFreeze({
    code: ' head_office ',
    name: ' Head office ',
    sells: 'Electrical goods, Lighting',
    phone_e164: ' +919000000010 ',
    address: ' 12 Example Road  ',
    landmark: ' Near Example Junction ',
    hours: ' Mon-Sat 9:30 to 20:00 ',
    is_head_office: true,
    needs_confirmation: false,
    active: true,
    sort: '3',
  });
  const created = validateBranchForm(createForm, { isCreate: true });
  assert.equal(created.ok, true);
  assert.deepEqual(created.value, {
    code: 'head_office',
    name: 'Head office',
    sells: ['Electrical goods', 'Lighting'],
    phone_e164: '+919000000010',
    address: '12 Example Road',
    landmark: 'Near Example Junction',
    hours: 'Mon-Sat 9:30 to 20:00',
    is_head_office: true,
    needs_confirmation: false,
    active: true,
    sort: 3,
  });
  assert.deepEqual(createForm.sells, 'Electrical goods, Lighting');

  const minimal = validateBranchForm({ code: 'jaguar', name: 'Jaguar' }, { isCreate: true });
  assert.equal(minimal.ok, true);
  assert.deepEqual(minimal.value, {
    code: 'jaguar',
    name: 'Jaguar',
    is_head_office: false,
    needs_confirmation: true,
    active: true,
    sort: 0,
  });

  const update = validateBranchForm(
    { name: 'Lighting branch', phone_e164: '', sells: '', sort: -1000 },
    { isCreate: false },
  );
  assert.equal(update.ok, true);
  assert.deepEqual(update.value, {
    name: 'Lighting branch',
    phone_e164: null,
    sells: [],
    sort: -1000,
  });

  const invalidCases = [
    [{ name: 'X' }, { isCreate: true }],
    [{ code: 'Bad Code', name: 'X' }, { isCreate: true }],
    [{ code: 'x'.repeat(41), name: 'X' }, { isCreate: true }],
    [{ code: 'x', name: '' }, { isCreate: true }],
    [{ name: 'X', code: 'head_office' }, { isCreate: false }],
    [{ name: 'X', phone_e164: '9000000010' }, { isCreate: false }],
    [{ name: 'X', phone_e164: '+123' }, { isCreate: false }],
    [{ name: 'X', address: 'a'.repeat(301) }, { isCreate: false }],
    [{ name: 'X', landmark: 'a'.repeat(301) }, { isCreate: false }],
    [{ name: 'X', hours: 'h'.repeat(501) }, { isCreate: false }],
    [{ name: 'X', hours: { mon: '9-6' } }, { isCreate: false }],
    [{ name: 'X', sells: Array.from({ length: 21 }, (_, i) => 's' + i) }, { isCreate: false }],
    [{ name: 'X', sells: ['x'.repeat(81)] }, { isCreate: false }],
    [{ name: 'X', sort: 1001 }, { isCreate: false }],
    [{ name: 'X', sort: 1.5 }, { isCreate: false }],
    [{ name: 'X', sort: '' }, { isCreate: false }],
    [{ name: 'X', active: 'yes' }, { isCreate: false }],
    [{ name: 'X', extra: true }, { isCreate: false }],
    [{}, { isCreate: false }],
    [null, { isCreate: true }],
  ];
  for (const [input, options] of invalidCases) {
    const result = validateBranchForm(input, options);
    assert.equal(result.ok, false, JSON.stringify(input));
    assert.equal(typeof result.error, 'string');
  }
});

test('branchHoursText flattens strings, arrays and objects safely and never throws', () => {
  assert.equal(branchHoursText(null), '');
  assert.equal(branchHoursText(undefined), '');
  assert.equal(branchHoursText('  Mon-Sat: 9:30 AM - 8:00 PM  '), 'Mon-Sat: 9:30 AM - 8:00 PM');
  assert.equal(branchHoursText('Line one\nLine two'), 'Line one Line two');
  assert.equal(branchHoursText(42), '42');
  assert.equal(branchHoursText({ mon: '9-6', tue: null, wed: '' }), 'mon: 9-6; tue; wed');
  assert.equal(
    branchHoursText(['Open', { from: '09:00', to: '18:00' }, null]),
    'Open, from: 09:00; to: 18:00',
  );
  const cyclic = { name: 'loop' };
  cyclic.self = cyclic;
  assert.equal(branchHoursText(cyclic), 'name: loop; self');
});

// ---------------------------------------------------------------------------
// Hours, holidays and staff forms
// ---------------------------------------------------------------------------

test('validateHoursForm accepts seven-day schedules, closed rows, clearing and rejects invalid rows', () => {
  const validRows = deepFreeze([
    { day_of_week: 0, closed: true, open_time: null, close_time: null },
    { day_of_week: '1', closed: false, open_time: '9:00', close_time: '18:00:00' },
    { day_of_week: 2, closed: false, open_time: '09:00:00', close_time: '18:00' },
  ]);
  const result = validateHoursForm(validRows);
  assert.equal(result.ok, true);
  assert.deepEqual(result.value, [
    { day_of_week: 0, open_time: null, close_time: null, closed: true },
    { day_of_week: 1, open_time: '09:00', close_time: '18:00', closed: false },
    { day_of_week: 2, open_time: '09:00', close_time: '18:00', closed: false },
  ]);
  assert.deepEqual(validateHoursForm([]), { ok: true, value: [] });

  const closedWithStale = validateHoursForm([
    { day_of_week: 3, closed: true, open_time: 'bad', close_time: 'bad' },
  ]);
  assert.equal(closedWithStale.ok, true);
  assert.deepEqual(closedWithStale.value, [
    { day_of_week: 3, open_time: null, close_time: null, closed: true },
  ]);

  const invalidCases = [
    null,
    {},
    'rows',
    Array.from({ length: 8 }, (_, i) => ({ day_of_week: i, closed: true })),
    [{ day_of_week: 7, closed: true }],
    [{ day_of_week: 1, closed: true }, { day_of_week: 1, closed: true }],
    [{ day_of_week: 1, closed: false, open_time: '09:00', close_time: null }],
    [{ day_of_week: 1, closed: false, open_time: '25:00', close_time: '18:00' }],
    [{ day_of_week: 1, closed: false, open_time: '09:60', close_time: '18:00' }],
    [{ day_of_week: 1, closed: 'false', open_time: '09:00', close_time: '18:00' }],
    [{ day_of_week: 1, closed: true, extra: 1 }],
    ['not an object'],
  ];
  for (const input of invalidCases) {
    const outcome = validateHoursForm(input);
    assert.equal(outcome.ok, false, JSON.stringify(input));
    assert.equal(typeof outcome.error, 'string');
  }
});

test('validateHolidaysForm validates real dates, duplicates, names and count limits', () => {
  const rows = deepFreeze([
    { day: ' 2026-01-26 ', name: ' Republic Day ' },
    { day: '2028-02-29', name: '' },
  ]);
  const result = validateHolidaysForm(rows);
  assert.equal(result.ok, true);
  assert.deepEqual(result.value, [
    { day: '2026-01-26', name: 'Republic Day' },
    { day: '2028-02-29', name: null },
  ]);
  assert.deepEqual(validateHolidaysForm([]), { ok: true, value: [] });

  const many = Array.from({ length: 201 }, (_, i) => {
    const day = String((i % 28) + 1).padStart(2, '0');
    const month = String((Math.floor(i / 28) % 12) + 1).padStart(2, '0');
    const year = 2026 + Math.floor(i / (28 * 12));
    return { day: `${year}-${month}-${day}`, name: null };
  });
  const invalidCases = [
    null,
    {},
    [
      { day: '2026-02-29', name: 'Not leap' },
      { day: '2026-02-29', name: 'Not leap' },
    ],
    [{ day: '2027-02-29', name: null }],
    [{ day: '2026-13-01', name: null }],
    [{ day: '2026-00-10', name: null }],
    [{ day: '26-01-01', name: null }],
    [{ day: '2026-01-01', name: null }, { day: '2026-01-01', name: 'dup' }],
    [{ day: '2026-01-01', name: 'n'.repeat(121) }],
    [{ day: '2026-01-01', name: 42 }],
    [{ day: '2026-01-01', name: null, extra: true }],
    [{ name: 'No date' }],
    many,
    ['nope'],
  ];
  for (const input of invalidCases) {
    const outcome = validateHolidaysForm(input);
    assert.equal(outcome.ok, false, JSON.stringify(input).slice(0, 80));
    assert.equal(typeof outcome.error, 'string');
  }
});

test('validateStaffForm normalises create/update payloads and rejects invalid days, times, phone and rank', () => {
  const createForm = deepFreeze({
    name: ' Synthetic Staff ',
    department: ' Counter ',
    phone_e164: ' +919000000020 ',
    days: ['3', 1, 3.0],
    from_time: '9:00',
    to_time: '18:00:00',
    rank: '2',
    active: true,
  });
  const created = validateStaffForm(createForm, { isCreate: true });
  assert.equal(created.ok, false, 'duplicate day 3 must be rejected');

  const validCreate = validateStaffForm(
    {
      name: ' Synthetic Staff ',
      department: ' Counter ',
      phone_e164: ' +919000000020 ',
      days: ['3', 1],
      from_time: '9:00',
      to_time: '18:00:00',
      rank: '2',
      active: true,
    },
    { isCreate: true },
  );
  assert.equal(validCreate.ok, true);
  assert.deepEqual(validCreate.value, {
    name: 'Synthetic Staff',
    department: 'Counter',
    phone_e164: '+919000000020',
    days: [1, 3],
    from_time: '09:00',
    to_time: '18:00',
    rank: 2,
    active: true,
  });

  const minimal = validateStaffForm(
    {
      name: 'Synthetic Minimal',
      phone_e164: '+919000000021',
      days: [5],
      from_time: '09:00',
      to_time: '17:00',
    },
    { isCreate: true },
  );
  assert.equal(minimal.ok, true);
  assert.deepEqual(minimal.value, {
    name: 'Synthetic Minimal',
    phone_e164: '+919000000021',
    days: [5],
    from_time: '09:00',
    to_time: '17:00',
    rank: 1,
    active: true,
  });

  const update = validateStaffForm({ active: false, department: '' }, { isCreate: false });
  assert.equal(update.ok, true);
  assert.deepEqual(update.value, { active: false, department: null });

  const invalidCases = [
    [{}, { isCreate: true }],
    [{ name: '', phone_e164: '+919000000021', days: [1], from_time: '09:00', to_time: '17:00' }, { isCreate: true }],
    [{ name: 'X', phone_e164: '9000000021', days: [1], from_time: '09:00', to_time: '17:00' }, { isCreate: true }],
    [{ name: 'X', phone_e164: '+919000000021', days: [], from_time: '09:00', to_time: '17:00' }, { isCreate: true }],
    [{ name: 'X', phone_e164: '+919000000021', days: [1, 1], from_time: '09:00', to_time: '17:00' }, { isCreate: true }],
    [{ name: 'X', phone_e164: '+919000000021', days: [7], from_time: '09:00', to_time: '17:00' }, { isCreate: true }],
    [{ name: 'X', phone_e164: '+919000000021', days: [1.5], from_time: '09:00', to_time: '17:00' }, { isCreate: true }],
    [{ name: 'X', phone_e164: '+919000000021', days: [1], from_time: '09:00', to_time: '09:00' }, { isCreate: true }],
    [{ name: 'X', phone_e164: '+919000000021', days: [1], from_time: '25:00', to_time: '17:00' }, { isCreate: true }],
    [{ name: 'X', phone_e164: '+919000000021', days: [1], from_time: '09:00', to_time: '17:00', rank: 0 }, { isCreate: true }],
    [{ name: 'X', phone_e164: '+919000000021', days: [1], from_time: '09:00', to_time: '17:00', rank: 100 }, { isCreate: true }],
    [{ name: 'n'.repeat(121), phone_e164: '+919000000021', days: [1], from_time: '09:00', to_time: '17:00' }, { isCreate: true }],
    [{ name: 'X', phone_e164: '+919000000021', days: [1], from_time: '09:00', to_time: '17:00', department: 'd'.repeat(81) }, { isCreate: true }],
    [{ name: 'X', phone_e164: '+919000000021', days: [1], from_time: '09:00', to_time: '17:00', active: 'yes' }, { isCreate: true }],
    [{ name: 'X', phone_e164: '+919000000021', days: [1], from_time: '09:00', to_time: '17:00', extra: 1 }, { isCreate: true }],
    [{}, { isCreate: false }],
    [null, { isCreate: true }],
  ];
  for (const [input, options] of invalidCases) {
    const outcome = validateStaffForm(input, options);
    assert.equal(outcome.ok, false, JSON.stringify(input).slice(0, 80));
    assert.equal(typeof outcome.error, 'string');
  }
});

// ---------------------------------------------------------------------------
// Change fields and out-of-date banner
// ---------------------------------------------------------------------------

test('catalogChangeFields returns sorted allowlisted changed fields with JSON-safe equality', () => {
  const before = {
    id: 'synthetic-id',
    category: 'switches',
    brand: 'Legrand',
    series: null,
    price: 120,
    price_unit: 'piece',
    pack_sizes: ['1', '2'],
    notes: 'old',
    needs_confirmation: true,
    updated_at: 'old-time',
  };
  const after = {
    id: 'synthetic-id',
    category: 'switches',
    brand: 'Legrand',
    series: null,
    price: 125,
    price_unit: 'piece',
    pack_sizes: ['1', '2'],
    notes: 'new',
    needs_confirmation: false,
    updated_at: 'new-time',
  };
  assert.deepEqual(catalogChangeFields(before, after), [
    'needs_confirmation',
    'notes',
    'price',
  ]);
  assert.deepEqual(catalogChangeFields(before, { ...before, id: 'other', updated_at: 'later' }), []);
  assert.deepEqual(catalogChangeFields({ series: undefined }, { series: null }), []);
  assert.deepEqual(catalogChangeFields({ pack_sizes: ['1'] }, { pack_sizes: ['1', '2'] }), ['pack_sizes']);
  assert.deepEqual(catalogChangeFields(null, before), [
    'brand',
    'category',
    'needs_confirmation',
    'notes',
    'pack_sizes',
    'price',
    'price_unit',
  ]);
  assert.deepEqual(catalogChangeFields(null, null), []);
});

test('outOfDateBanner applies the fail-safe rule and message exactly', () => {
  const message = 'Agent knowledge is out of date';
  const cases = [
    [5, 4, true],
    [4, 4, false],
    [3, 4, false],
    ['5', '4', true],
    [' 4 ', 4, false],
    [4, '5', false],
    [null, 4, true],
    [undefined, 4, true],
    [5, null, true],
    [5, undefined, true],
    [5, '', true],
    [5, '   ', true],
    [5, 'abc', true],
    ['', 4, true],
    ['abc', 4, true],
    [NaN, 4, true],
    [5, Infinity, true],
    [true, 4, true],
    [{}, 4, true],
  ];
  for (const [catalog, published, expected] of cases) {
    const result = outOfDateBanner(catalog, published);
    assert.equal(result.outOfDate, expected, `${String(catalog)} vs ${String(published)}`);
    assert.equal(result.message, expected ? message : '');
  }
});

// ---------------------------------------------------------------------------
// Settings form helpers
// ---------------------------------------------------------------------------

test('settingsFormFromRow normalises fields to form strings/booleans without inventing defaults', () => {
  const emptyForm = settingsFormFromRow(null);
  assert.equal(emptyForm.languages, '');
  assert.equal(emptyForm.callback_auto_enabled, false);
  assert.equal(emptyForm.callback_start, '');
  assert.equal(emptyForm.callback_end, '');
  assert.deepEqual(emptyForm.callback_days, []);
  assert.equal(emptyForm.callback_max_attempts, '');
  assert.equal(emptyForm.callback_gap_minutes, '');
  assert.equal(emptyForm.callback_max_days_ahead, '');
  assert.equal(emptyForm.callback_default_time, '');
  assert.deepEqual(emptyForm.sla_hours, { urgent: '', high: '', normal: '', low: '' });
  assert.equal(emptyForm.merge_tickets_hours, '');
  assert.equal(emptyForm.missed_call_task, false);
  assert.deepEqual(Object.keys(emptyForm.scoring.weights).sort(), [...SCORING_WEIGHT_KEYS].sort());
  assert.ok(Object.values(emptyForm.scoring.weights).every((value) => value === ''));
  assert.deepEqual(Object.keys(emptyForm.scoring.bands).sort(), [...SCORING_BAND_KEYS].sort());
  assert.ok(Object.values(emptyForm.scoring.bands).every((value) => value === ''));
  assert.equal(emptyForm.audio_mode, '');
  assert.equal(emptyForm.audio_archive_cap_mb, '');
  assert.equal(emptyForm.digest_enabled, false);
  assert.equal(emptyForm.digest_time, '');
  assert.equal(emptyForm.alert_email, '');
  assert.equal(emptyForm.alert_whatsapp, '');
  assert.equal(emptyForm.low_balance_amount, '');
  assert.equal(emptyForm.negative_grace, '');
  assert.equal(emptyForm.mask_pii, true);

  const row = deepFreeze({
    languages: ['English', 'Hindi', ''],
    callback_auto_enabled: true,
    callback_start: '09:00:00',
    callback_end: '18:30:00',
    callback_days: [2, 0, 2],
    callback_max_attempts: 3,
    callback_gap_minutes: 30,
    callback_max_days_ahead: 7,
    callback_default_time: '10:15:00',
    sla_hours: { urgent: 2, high: null, normal: '4', low: 12.5 },
    merge_tickets_hours: 24,
    missed_call_task: true,
    scoring: {
      weights: { house_construction: 45, purchase_visit: 50 },
      bands: { hot_min: 70, warm_min: 40, cold_min: 1, closed: 0 },
    },
    audio_mode: 'flagged_only',
    audio_archive_cap_mb: 600,
    digest_enabled: true,
    digest_time: '07:30:00',
    alert_email: ' alerts@example.test ',
    alert_whatsapp: '+919000000099',
    low_balance_amount: '250.50',
    negative_grace: 0,
    mask_pii: false,
    extra_column: 'ignored',
  });
  const form = settingsFormFromRow(row);
  assert.equal(form.languages, 'English, Hindi');
  assert.equal(form.callback_auto_enabled, true);
  assert.equal(form.callback_start, '09:00');
  assert.equal(form.callback_end, '18:30');
  assert.deepEqual(form.callback_days, [0, 2]);
  assert.equal(form.callback_max_attempts, '3');
  assert.equal(form.callback_gap_minutes, '30');
  assert.equal(form.callback_max_days_ahead, '7');
  assert.equal(form.callback_default_time, '10:15');
  assert.deepEqual(form.sla_hours, { urgent: '2', high: '', normal: '4', low: '12.5' });
  assert.equal(form.merge_tickets_hours, '24');
  assert.equal(form.missed_call_task, true);
  assert.equal(form.scoring.weights.house_construction, '45');
  assert.equal(form.scoring.weights.purchase_visit, '50');
  assert.equal(form.scoring.weights.branch_info, '');
  assert.deepEqual(form.scoring.bands, {
    closed: '0',
    cold_min: '1',
    warm_min: '40',
    hot_min: '70',
  });
  assert.equal(form.audio_mode, 'flagged_only');
  assert.equal(form.audio_archive_cap_mb, '600');
  assert.equal(form.digest_enabled, true);
  assert.equal(form.digest_time, '07:30');
  assert.equal(form.alert_email, 'alerts@example.test');
  assert.equal(form.alert_whatsapp, '+919000000099');
  assert.equal(form.low_balance_amount, '250.50');
  assert.equal(form.negative_grace, '0');
  assert.equal(form.mask_pii, false);
  assert.deepEqual(row.languages, ['English', 'Hindi', '']);
  assert.equal('extra_column' in form, false);
});

test('validateSettingsForm languages section parses, trims, dedupes and bounds the list', () => {
  assert.deepEqual(validateSettingsForm('languages', { languages: ' English, Hindi, English ' }), {
    ok: true,
    patch: { languages: ['English', 'Hindi'] },
  });
  assert.deepEqual(validateSettingsForm('languages', { languages: 'English\nTelugu' }), {
    ok: true,
    patch: { languages: ['English', 'Telugu'] },
  });
  assert.deepEqual(validateSettingsForm('languages', { languages: '   ' }), {
    ok: true,
    patch: { languages: null },
  });
  assert.deepEqual(validateSettingsForm('languages', { languages: ['English', ' Hindi ', ''] }), {
    ok: true,
    patch: { languages: ['English', 'Hindi'] },
  });
  const tooMany = Array.from({ length: 21 }, (_, i) => 'Lang' + i).join(',');
  assert.equal(validateSettingsForm('languages', { languages: tooMany }).ok, false);
  assert.equal(validateSettingsForm('languages', { languages: 'x'.repeat(41) }).ok, false);
  assert.equal(validateSettingsForm('languages', { languages: 42 }).ok, false);
  assert.equal(validateSettingsForm('languages', { languages: [42] }).ok, false);
});

test('validateSettingsForm callback section enforces bounds and auto completeness', () => {
  const baseCallback = {
    callback_auto_enabled: false,
    callback_start: '',
    callback_end: '',
    callback_days: [],
    callback_max_attempts: '',
    callback_gap_minutes: '',
    callback_max_days_ahead: '',
    callback_default_time: '',
    missed_call_task: false,
  };
  assert.deepEqual(validateSettingsForm('callback', baseCallback), {
    ok: true,
    patch: {
      callback_auto_enabled: false,
      callback_start: null,
      callback_end: null,
      callback_days: null,
      callback_default_time: null,
      missed_call_task: false,
    },
  });

  const complete = {
    callback_auto_enabled: true,
    callback_start: '09:00',
    callback_end: '18:00:00',
    callback_days: [0, 2, 4],
    callback_max_attempts: '3',
    callback_gap_minutes: '30',
    callback_max_days_ahead: '7',
    callback_default_time: '10:30',
    missed_call_task: true,
  };
  assert.deepEqual(validateSettingsForm('callback', complete), {
    ok: true,
    patch: {
      callback_auto_enabled: true,
      callback_start: '09:00',
      callback_end: '18:00',
      callback_days: [0, 2, 4],
      callback_max_attempts: 3,
      callback_gap_minutes: 30,
      callback_max_days_ahead: 7,
      callback_default_time: '10:30',
      missed_call_task: true,
    },
  });
  assert.deepEqual(validateSettingsForm('callback', { ...complete, callback_days: '1, 3' }).patch.callback_days, [1, 3]);

  const invalidCases = [
    { ...complete, callback_start: '' },
    { ...complete, callback_end: '' },
    { ...complete, callback_days: [] },
    { ...complete, callback_days: [1, 1] },
    { ...complete, callback_days: [7] },
    { ...complete, callback_days: [1.5] },
    { ...complete, callback_max_attempts: '' },
    { ...complete, callback_max_attempts: '0' },
    { ...complete, callback_max_attempts: '11' },
    { ...complete, callback_max_attempts: '1.5' },
    { ...complete, callback_gap_minutes: '0' },
    { ...complete, callback_gap_minutes: '1441' },
    { ...complete, callback_max_days_ahead: '0' },
    { ...complete, callback_max_days_ahead: '61' },
    { ...complete, callback_start: '25:00' },
    { ...complete, callback_end: '9:99' },
    { ...complete, callback_default_time: 'bad' },
    { ...complete, callback_auto_enabled: 'maybe' },
    { ...complete, missed_call_task: 'maybe' },
  ];
  for (const input of invalidCases) {
    const result = validateSettingsForm('callback', input);
    assert.equal(result.ok, false, JSON.stringify(input));
    assert.equal(typeof result.error, 'string');
  }
  const edges = validateSettingsForm('callback', {
    ...complete,
    callback_max_attempts: '1',
    callback_gap_minutes: '1',
    callback_max_days_ahead: '1',
  });
  assert.equal(edges.ok, true);
  const upper = validateSettingsForm('callback', {
    ...complete,
    callback_max_attempts: '10',
    callback_gap_minutes: '1440',
    callback_max_days_ahead: '60',
  });
  assert.equal(upper.ok, true);
});

test('validateSettingsForm sla, merge and pii sections mirror server bounds', () => {
  assert.deepEqual(validateSettingsForm('sla', { sla_hours: { urgent: '', high: '', normal: '', low: '' } }), {
    ok: true,
    patch: { sla_hours: null },
  });
  assert.deepEqual(validateSettingsForm('sla', { sla_hours: { urgent: '2', high: '', normal: '4.5', low: 12 } }), {
    ok: true,
    patch: { sla_hours: { urgent: 2, high: null, normal: 4.5, low: 12 } },
  });
  assert.deepEqual(validateSettingsForm('sla', { urgent: '', high: '1', normal: '', low: '' }), {
    ok: true,
    patch: { sla_hours: { urgent: null, high: 1, normal: null, low: null } },
  });
  const slaInvalid = [
    { sla_hours: { urgent: 0 } },
    { sla_hours: { urgent: 721 } },
    { sla_hours: { urgent: 'abc' } },
    { sla_hours: { urgent: -1 } },
    { sla_hours: { urgent: 2, critical: 1 } },
  ];
  for (const input of slaInvalid) {
    assert.equal(validateSettingsForm('sla', input).ok, false, JSON.stringify(input));
  }

  assert.deepEqual(validateSettingsForm('merge', { merge_tickets_hours: '' }), {
    ok: true,
    patch: { merge_tickets_hours: null },
  });
  assert.deepEqual(validateSettingsForm('merge', { merge_tickets_hours: '24' }), {
    ok: true,
    patch: { merge_tickets_hours: 24 },
  });
  assert.equal(validateSettingsForm('merge', { merge_tickets_hours: '1' }).ok, true);
  assert.equal(validateSettingsForm('merge', { merge_tickets_hours: '720' }).ok, true);
  for (const input of ['0', '721', '1.5', 'abc']) {
    assert.equal(validateSettingsForm('merge', { merge_tickets_hours: input }).ok, false, input);
  }

  assert.deepEqual(validateSettingsForm('pii', { mask_pii: false }), { ok: true, patch: { mask_pii: false } });
  assert.deepEqual(validateSettingsForm('pii', { mask_pii: true }), { ok: true, patch: { mask_pii: true } });
  assert.deepEqual(validateSettingsForm('pii', {}), { ok: true, patch: { mask_pii: true } });
  assert.equal(validateSettingsForm('pii', { mask_pii: 'maybe' }).ok, false);
});

test('validateSettingsForm scoring section validates weights, bands, bounds, ordering and unknown keys', () => {
  const row = {
    scoring: {
      weights: Object.fromEntries(SCORING_WEIGHT_KEYS.map((key) => [key, 10])),
      bands: { closed: 0, cold_min: 1, warm_min: 40, hot_min: 70 },
    },
  };
  const form = settingsFormFromRow(row);
  const valid = validateSettingsForm('scoring', form);
  assert.equal(valid.ok, true);
  assert.equal(valid.patch.scoring.weights.house_construction, 10);
  assert.deepEqual(valid.patch.scoring.bands, { closed: 0, cold_min: 1, warm_min: 40, hot_min: 70 });

  const boundaryForm = {
    scoring: {
      weights: Object.fromEntries(SCORING_WEIGHT_KEYS.map((key, i) => [key, i === 0 ? 0 : 100])),
      bands: { closed: 0, cold_min: 0, warm_min: 100, hot_min: 100 },
    },
  };
  assert.equal(validateSettingsForm('scoring', boundaryForm).ok, true);

  const weightsOnly = validateSettingsForm('scoring', { scoring: { weights: { branch_info: '5' } } });
  assert.deepEqual(weightsOnly, { ok: true, patch: { scoring: { weights: { branch_info: 5 } } } });

  const invalidCases = [
    { scoring: { weights: { branch_info: -1 } } },
    { scoring: { weights: { branch_info: 101 } } },
    { scoring: { weights: { branch_info: '' } } },
    { scoring: { weights: { branch_info: 'abc' } } },
    { scoring: { weights: { unknown_weight: 5 } } },
    { scoring: { bands: { hot_min: 101 } } },
    { scoring: { bands: { closed: 0, cold_min: 50, warm_min: 40, hot_min: 70 } } },
    { scoring: { bands: { hot_min: 70, warm_min: 40, cold_min: 1, closed: 2 } } },
    { scoring: { bands: { closed: 10, cold_min: 5 } } },
    { scoring: { bands: { unknown_band: 1 } } },
    { scoring: {} },
    { scoring: { extra: {} } },
    { scoring: 'nope' },
    {},
  ];
  for (const input of invalidCases) {
    const outcome = validateSettingsForm('scoring', input);
    assert.equal(outcome.ok, false, JSON.stringify(input));
    assert.equal(typeof outcome.error, 'string');
  }
});

test('validateSettingsForm audio and notifications sections mirror server bounds and email shape', () => {
  for (const mode of ['on_demand', 'flagged_only', 'all']) {
    const result = validateSettingsForm('audio', { audio_mode: mode, audio_archive_cap_mb: '600' });
    assert.deepEqual(result, { ok: true, patch: { audio_mode: mode, audio_archive_cap_mb: 600 } });
  }
  assert.equal(validateSettingsForm('audio', { audio_mode: 'on_demand', audio_archive_cap_mb: '50' }).ok, true);
  assert.equal(validateSettingsForm('audio', { audio_mode: 'on_demand', audio_archive_cap_mb: '1024' }).ok, true);
  for (const input of [
    { audio_mode: 'bad', audio_archive_cap_mb: '600' },
    { audio_mode: '', audio_archive_cap_mb: '600' },
    { audio_mode: 'on_demand', audio_archive_cap_mb: '49' },
    { audio_mode: 'on_demand', audio_archive_cap_mb: '1025' },
    { audio_mode: 'on_demand', audio_archive_cap_mb: '' },
    { audio_mode: 'on_demand', audio_archive_cap_mb: '1.5' },
  ]) {
    assert.equal(validateSettingsForm('audio', input).ok, false, JSON.stringify(input));
  }

  const notifications = {
    digest_enabled: true,
    digest_time: '08:30',
    alert_email: ' alerts@example.test ',
    alert_whatsapp: ' +919000000099 ',
    low_balance_amount: '1000',
    negative_grace: '0',
  };
  assert.deepEqual(validateSettingsForm('notifications', notifications), {
    ok: true,
    patch: {
      digest_enabled: true,
      digest_time: '08:30',
      alert_email: 'alerts@example.test',
      alert_whatsapp: '+919000000099',
      low_balance_amount: 1000,
      negative_grace: 0,
    },
  });
  assert.deepEqual(
    validateSettingsForm('notifications', {
      digest_enabled: false,
      digest_time: '',
      alert_email: '',
      alert_whatsapp: '',
      low_balance_amount: '',
      negative_grace: '',
    }),
    {
      ok: true,
      patch: {
        digest_enabled: false,
        digest_time: null,
        alert_email: null,
        alert_whatsapp: null,
        low_balance_amount: null,
        negative_grace: null,
      },
    },
  );

  const invalidNotifications = [
    { ...notifications, alert_email: 'not-an-email' },
    { ...notifications, alert_email: 'a'.repeat(320) + '@example.test' },
    { ...notifications, alert_whatsapp: 'x'.repeat(41) },
    { ...notifications, low_balance_amount: '-1' },
    { ...notifications, low_balance_amount: '10000000' },
    { ...notifications, negative_grace: 'abc' },
    { ...notifications, digest_time: '25:00' },
    { ...notifications, digest_enabled: 'maybe' },
    { ...notifications, alert_email: 42 },
  ];
  for (const input of invalidNotifications) {
    assert.equal(validateSettingsForm('notifications', input).ok, false, JSON.stringify(input));
  }
});

test('validateSettingsForm rejects unknown sections and non-object forms without mutating inputs', () => {
  for (const section of ['unknown', '', null, 42]) {
    const result = validateSettingsForm(section, {});
    assert.equal(result.ok, false);
    assert.equal(typeof result.error, 'string');
  }
  for (const form of [null, undefined, 'x', 42, []]) {
    const result = validateSettingsForm('languages', form);
    assert.equal(result.ok, false);
    assert.equal(typeof result.error, 'string');
  }
  const form = deepFreeze({ languages: 'English, Hindi' });
  const result = validateSettingsForm('languages', form);
  assert.equal(result.ok, true);
  assert.equal(form.languages, 'English, Hindi');
});

// ---------------------------------------------------------------------------
// Knowledge helpers
// ---------------------------------------------------------------------------

test('outOfDateState applies the fail-safe rule and returns parsed versions plus message', () => {
  const message = 'Agent knowledge is out of date';
  assert.deepEqual(outOfDateState(5, 4), {
    outOfDate: true,
    catalogVersion: 5,
    publishedCatalogVersion: 4,
    message,
  });
  assert.deepEqual(outOfDateState('6', '6'), {
    outOfDate: false,
    catalogVersion: 6,
    publishedCatalogVersion: 6,
    message: '',
  });
  assert.deepEqual(outOfDateState(3, '4'), {
    outOfDate: false,
    catalogVersion: 3,
    publishedCatalogVersion: 4,
    message: '',
  });
  for (const [catalog, published] of [
    [null, 4],
    [undefined, 4],
    [5, null],
    [5, undefined],
    [5, ''],
    [5, 'not-a-number'],
    ['', 4],
    ['abc', 4],
    [NaN, 4],
    [5, Infinity],
  ]) {
    const result = outOfDateState(catalog, published);
    assert.equal(result.outOfDate, true, `${String(catalog)} vs ${String(published)}`);
    assert.equal(result.message, message);
  }
  const missing = outOfDateState(null, null);
  assert.equal(missing.catalogVersion, null);
  assert.equal(missing.publishedCatalogVersion, null);
  assert.equal(missing.outOfDate, true);
});

test('excluded reason labels, included entry formatting and publish summary are safe and deterministic', () => {
  assert.deepEqual(Object.keys(EXCLUDED_REASON_LABELS).sort(), [
    'inactive',
    'needs_confirmation',
    'price_missing',
    'price_unit_missing',
    'wire_never_priced',
  ]);
  for (const reason of Object.keys(EXCLUDED_REASON_LABELS)) {
    assert.equal(formatExcludedReason(reason), EXCLUDED_REASON_LABELS[reason]);
  }
  assert.equal(formatExcludedReason('some_new_reason'), 'Some new reason');
  assert.equal(formatExcludedReason(''), 'Unknown reason');
  assert.equal(formatExcludedReason(null), 'Unknown reason');
  assert.equal(formatExcludedReason(42), 'Unknown reason');

  assert.equal(
    formatIncludedEntry({ type: 'branch', ref: 'branch:head_office', label: 'Head office' }),
    'Branch: Head office',
  );
  assert.equal(
    formatIncludedEntry({
      type: 'catalog',
      ref: 'catalog:switches:Legrand:Myra',
      label: 'Legrand Myra',
      missing_fields: ['sells', ' hours '],
    }),
    'Catalog: Legrand Myra (missing: sells, hours)',
  );
  assert.equal(formatIncludedEntry({ type: 'branch', ref: 'branch:row-1' }), 'Branch: branch:row-1');
  assert.equal(formatIncludedEntry({ type: 'other', label: 'Thing' }), 'Entry: Thing');
  assert.equal(formatIncludedEntry(null), '');

  const summary = summarisePublishResult({
    included: [
      { type: 'branch', ref: 'b1', label: 'Branch one' },
      { type: 'catalog', ref: 'c1', label: 'Item one' },
      { type: 'catalog', ref: 'c2', label: 'Item two' },
    ],
    excluded: [{ type: 'catalog', ref: 'c3', reason: 'needs_confirmation' }],
    warnings: ['NO_WIRE_NOTES_CONFIRMED', '', ' TRANSFER_OFF '],
  });
  assert.deepEqual(summary, {
    includedBranches: 1,
    includedCatalog: 2,
    includedTotal: 3,
    excludedCount: 1,
    warnings: ['NO_WIRE_NOTES_CONFIRMED', 'TRANSFER_OFF'],
  });
  assert.deepEqual(summarisePublishResult(null), {
    includedBranches: 0,
    includedCatalog: 0,
    includedTotal: 0,
    excludedCount: 0,
    warnings: [],
  });
});

test('knowledge-publish request builders return exact action payloads without network calls', () => {
  assert.deepEqual(buildPublishBody(5, ' reviewed note '), {
    action: 'publish',
    catalog_version: 5,
    note: 'reviewed note',
  });
  assert.deepEqual(buildPublishBody('7', '  '), {
    action: 'publish',
    catalog_version: 7,
  });
  assert.equal('note' in buildPublishBody(5, undefined), false);

  assert.deepEqual(
    buildRecordAppliedBody({
      publicationId: '12',
      appId: ' synthetic-app-id ',
      agentVersion: '4',
      applyMethod: 'paste',
      note: ' applied ',
    }),
    {
      action: 'record_applied',
      publication_id: 12,
      app_id: 'synthetic-app-id',
      agent_version: 4,
      apply_method: 'paste',
      note: 'applied',
    },
  );
  assert.deepEqual(
    buildRecordAppliedBody({
      publicationId: 3,
      appId: '   ',
      agentVersion: 5,
      applyMethod: 'mcp',
    }),
    {
      action: 'record_applied',
      publication_id: 3,
      agent_version: 5,
      apply_method: 'mcp',
    },
  );
  assert.equal(buildRecordAppliedBody(null).action, 'record_applied');

  assert.deepEqual(buildStagingTestedBody({ publicationId: '9', note: ' tested ' }), {
    action: 'mark_staging_tested',
    publication_id: 9,
    note: 'tested',
  });
  assert.deepEqual(buildStagingTestedBody({ publicationId: 9 }), {
    action: 'mark_staging_tested',
    publication_id: 9,
  });
  assert.equal(buildStagingTestedBody(undefined).action, 'mark_staging_tested');
});

test('isStagingTested, stagingReady and applyMethodLabel handle known and unknown values', () => {
  assert.equal(isStagingTested(null), false);
  assert.equal(isStagingTested({}), false);
  assert.equal(isStagingTested({ staging_tested_at: null }), false);
  assert.equal(isStagingTested({ staging_tested_at: '' }), false);
  assert.equal(isStagingTested({ staging_tested_at: '2026-12-18T10:00:00Z' }), true);
  assert.equal(isStagingTested('nope'), false);

  assert.equal(stagingReady({ applied_agent_version: 4 }), true);
  assert.equal(stagingReady({ applied_agent_version: '4' }), true);
  assert.equal(stagingReady({ applied_agent_version: 0 }), false);
  assert.equal(stagingReady({ applied_agent_version: -1 }), false);
  assert.equal(stagingReady({ applied_agent_version: 1.5 }), false);
  assert.equal(stagingReady({ applied_agent_version: null }), false);
  assert.equal(stagingReady({}), false);
  assert.equal(stagingReady(null), false);

  assert.equal(applyMethodLabel('paste'), 'Paste (manual)');
  assert.equal(applyMethodLabel('mcp'), 'MCP session');
  assert.equal(applyMethodLabel('PASTE'), 'Paste (manual)');
  assert.equal(applyMethodLabel('other'), 'other');
  assert.equal(applyMethodLabel(''), 'Not recorded');
  assert.equal(applyMethodLabel(null), 'Not recorded');
});

// ---------------------------------------------------------------------------
// Static purity and hygiene scans
// ---------------------------------------------------------------------------

test('pure browser helpers contain no framework/node/env/network/log/storage/secret/direct-write tokens', () => {
  for (const file of PURE_MODULES) {
    assert.ok(existsSync(path.join(root, file)), `${file} must exist`);
    const source = read(file);
    assert.ok(!/^\s*import\s/m.test(source), `${file} must not import modules`);
    assert.ok(!/\brequire\s*\(/.test(source), `${file} must not require modules`);
    assert.ok(!/\bimport\s*\(/.test(source), `${file} must not use dynamic import`);
    assert.ok(!source.includes('@supabase'), `${file} must not reference supabase-js`);
    assert.ok(!/from\s+['"]react['"]/.test(source), `${file} must not import react`);
    assert.ok(!/from\s+['"]next(\/|['"])/.test(source), `${file} must not import next`);
    assert.ok(!/from\s+['"]node:/.test(source), `${file} must not import node builtins`);
    assert.ok(!source.includes('process.env'), `${file} must not read env`);
    assert.ok(!source.includes('Deno'), `${file} must not reference Deno`);
    assert.ok(!/\bfetch\s*\(/.test(source), `${file} must not call fetch`);
    assert.ok(!/\bconsole\s*\./.test(source), `${file} must not log`);
    assert.ok(!source.includes('localStorage'), `${file} must not use localStorage`);
    assert.ok(!source.includes('sessionStorage'), `${file} must not use sessionStorage`);
    assert.ok(!source.includes('dangerouslySetInnerHTML'), `${file} must not inject HTML`);
    assert.ok(!/\bXMLHttpRequest\b/.test(source), `${file} must not use XMLHttpRequest`);
    assert.ok(!/\bWebSocket\b/.test(source), `${file} must not use WebSocket`);
    assert.ok(!/\beval\s*\(/.test(source), `${file} must not evaluate strings`);
    assert.ok(!/new\s+Function\b/.test(source), `${file} must not construct functions`);
    assert.ok(!/\bdocument\s*\./.test(source), `${file} must not touch document`);
    assert.ok(!/\bwindow\s*\./.test(source), `${file} must not touch window`);
    assert.ok(!/\.(rpc|insert|update|upsert|delete)\s*\(/.test(source), `${file} must not call a data client`);
    assert.ok(!/(?<!Array)\.from\s*\(/.test(source), `${file} must not call a table query`);
    assert.ok(!/service_role/i.test(source), `${file} must not reference service_role`);
    assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(source), `${file} must not contain sk_ literals`);
    assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(source), `${file} must not contain whsec_ literals`);
    assert.ok(!/Bearer [A-Za-z0-9._~-]{10,}/.test(source), `${file} must not contain Bearer tokens`);
    for (const name of [
      'SUPABASE_SERVICE_ROLE_KEY',
      'SARVAM_API_KEY',
      'TOOL_SECRET',
      'CRON_SECRET',
    ]) {
      assert.ok(!source.includes(name), `${file} must not reference ${name}`);
    }
  }
});

// ---------------------------------------------------------------------------
// Task 2 - hours parity and whoIsOnRotaNow
// ---------------------------------------------------------------------------

const FRI_0859_IST = Date.parse('2026-12-18T03:29:00Z');
const FRI_0900_IST = Date.parse('2026-12-18T03:30:00Z');
const FRI_1730_IST = Date.parse('2026-12-18T12:00:00Z');
const FRI_1800_IST = Date.parse('2026-12-18T12:30:00Z');
const FRI_1830_IST = Date.parse('2026-12-18T13:00:00Z');
const FRI_2300_IST = Date.parse('2026-12-18T17:30:00Z');
const FRI_0100_IST = Date.parse('2026-12-17T19:30:00Z');
const FRI_0200_IST = Date.parse('2026-12-17T20:30:00Z');
const FRI_1200_IST = Date.parse('2026-12-18T06:30:00Z');
const SAT_0100_IST = Date.parse('2026-12-18T19:30:00Z');
const SAT_0300_IST = Date.parse('2026-12-18T21:30:00Z');
const SAT_0900_IST = Date.parse('2026-12-19T03:30:00Z');
const SUN_2300_IST = Date.parse('2026-12-20T17:30:00Z');
const MON_0100_IST = Date.parse('2026-12-20T19:30:00Z');
const MON_1200_IST = Date.parse('2026-12-21T06:30:00Z');

const FRIDAY_HOURS = [
  { day_of_week: 5, open_time: '09:00:00', close_time: '18:00:00', closed: false },
];
const FRIDAY_SETTINGS = { transfer_enabled: true, timezone: 'Asia/Kolkata' };

test('hours DAY_LABELS and istPartsFromEpochMs match caller-context.ts parity', () => {
  assert.deepEqual([...HOURS_DAY_LABELS], [...DAY_LABELS]);
  const epochs = [
    FRI_0859_IST,
    FRI_0900_IST,
    FRI_1730_IST,
    FRI_1800_IST,
    FRI_2300_IST,
    SAT_0100_IST,
    SAT_0900_IST,
    Date.parse('2026-12-18T18:29:59Z'),
    Date.parse('2026-12-18T18:30:00Z'),
    0,
    -1,
    NaN,
    null,
    undefined,
    'not-a-number',
  ];
  for (const epoch of epochs) {
    assert.deepEqual(
      istPartsFromEpochMs(epoch),
      tsIstPartsFromEpochMs(epoch),
      String(epoch),
    );
  }
  assert.deepEqual(istPartsFromEpochMs(FRI_0900_IST), {
    date: '2026-12-18',
    dayOfWeek: 5,
    minutes: 540,
  });
  assert.deepEqual(istPartsFromEpochMs(Date.parse('2026-12-18T18:30:00Z')), {
    date: '2026-12-19',
    dayOfWeek: 6,
    minutes: 0,
  });
});

test('hours computeBusinessStatus matches caller-context.ts over open/closed/holiday/unknown/overnight cases', () => {
  const overnight = [
    { day_of_week: 5, open_time: '22:00:00', close_time: '02:00:00', closed: false },
  ];
  const sundayOvernight = [
    { day_of_week: 0, open_time: '22:00:00', close_time: '02:00:00', closed: false },
  ];
  const closedMonday = [
    ...sundayOvernight,
    { day_of_week: 1, open_time: '09:00:00', close_time: '18:00:00', closed: true },
  ];
  const cases = [
    { label: 'empty hours', hours: [], holidays: [{ day: '2026-12-18', name: 'Synthetic Holiday' }], now: FRI_0900_IST, expected: 'unknown' },
    { label: 'null hours', hours: null, holidays: [], now: FRI_0900_IST, expected: 'unknown' },
    { label: 'object hours', hours: {}, holidays: [], now: FRI_0900_IST, expected: 'unknown' },
    { label: 'before open', hours: FRIDAY_HOURS, holidays: [], now: FRI_0859_IST, expected: 'closed' },
    { label: 'at open', hours: FRIDAY_HOURS, holidays: [], now: FRI_0900_IST, expected: 'open' },
    { label: 'inside', hours: FRIDAY_HOURS, holidays: [], now: FRI_1730_IST, expected: 'open' },
    { label: 'at close exclusive', hours: FRIDAY_HOURS, holidays: [], now: FRI_1800_IST, expected: 'closed' },
    { label: 'closed flag wins', hours: [{ day_of_week: 5, open_time: '09:00:00', close_time: '18:00:00', closed: true }], holidays: [], now: FRI_0900_IST, expected: 'closed' },
    { label: 'holiday wins', hours: FRIDAY_HOURS, holidays: [{ day: '2026-12-18', name: 'Holiday' }], now: FRI_0900_IST, expected: 'holiday' },
    { label: 'holiday timestamp day', hours: FRIDAY_HOURS, holidays: [{ day: ' 2026-12-18T00:00:00Z ' }], now: FRI_0900_IST, expected: 'holiday' },
    { label: 'missing today row', hours: FRIDAY_HOURS, holidays: [], now: SAT_0900_IST, expected: 'unknown' },
    { label: 'null open time', hours: [{ day_of_week: 5, open_time: null, close_time: '18:00:00', closed: false }], holidays: [], now: FRI_0900_IST, expected: 'unknown' },
    { label: 'null close time', hours: [{ day_of_week: 5, open_time: '09:00:00', close_time: null, closed: false }], holidays: [], now: FRI_0900_IST, expected: 'unknown' },
    { label: 'equal open close', hours: [{ day_of_week: 5, open_time: '09:00:00', close_time: '09:00:00', closed: false }], holidays: [], now: FRI_0900_IST, expected: 'closed' },
    { label: 'string day and HH:MM', hours: [{ day_of_week: '5', open_time: '09:00', close_time: '18:00', closed: false }], holidays: [], now: FRI_0900_IST, expected: 'open' },
    { label: 'invalid now', hours: FRIDAY_HOURS, holidays: [], now: NaN, expected: 'unknown' },
    { label: 'overnight fri 23:00', hours: overnight, holidays: [], now: FRI_2300_IST, expected: 'open' },
    { label: 'overnight fri 01:00 no thursday row', hours: overnight, holidays: [], now: FRI_0100_IST, expected: 'closed' },
    { label: 'overnight fri 02:00', hours: overnight, holidays: [], now: FRI_0200_IST, expected: 'closed' },
    { label: 'overnight fri 12:00', hours: overnight, holidays: [], now: FRI_1200_IST, expected: 'closed' },
    { label: 'overnight continuation sat 01:00', hours: overnight, holidays: [], now: SAT_0100_IST, expected: 'open' },
    { label: 'overnight after close sat 03:00', hours: overnight, holidays: [], now: SAT_0300_IST, expected: 'unknown' },
    { label: 'sunday overnight sun 23:00', hours: sundayOvernight, holidays: [], now: SUN_2300_IST, expected: 'open' },
    { label: 'sunday overnight mon 01:00', hours: sundayOvernight, holidays: [], now: MON_0100_IST, expected: 'open' },
    { label: 'sunday overnight mon 12:00', hours: sundayOvernight, holidays: [], now: MON_1200_IST, expected: 'unknown' },
    { label: 'closed monday continuation wins', hours: closedMonday, holidays: [], now: MON_0100_IST, expected: 'open' },
    { label: 'closed monday daytime', hours: closedMonday, holidays: [], now: MON_1200_IST, expected: 'closed' },
    { label: 'malformed rows ignored', hours: [null, 'x', 4, ...FRIDAY_HOURS], holidays: [null, 'x'], now: FRI_1730_IST, expected: 'open' },
    { label: 'midnight boundary', hours: [{ day_of_week: 5, open_time: '09:00:00', close_time: '23:59:00', closed: false }, { day_of_week: 6, open_time: '00:00:00', close_time: '18:00:00', closed: false }], holidays: [], now: Date.parse('2026-12-18T18:29:59Z'), expected: 'closed' },
    { label: 'midnight boundary open', hours: [{ day_of_week: 5, open_time: '09:00:00', close_time: '23:59:00', closed: false }, { day_of_week: 6, open_time: '00:00:00', close_time: '18:00:00', closed: false }], holidays: [], now: Date.parse('2026-12-18T18:30:00Z'), expected: 'open' },
  ];
  for (const entry of cases) {
    const browser = computeBusinessStatus(entry.hours, entry.holidays, entry.now);
    const shared = tsComputeBusinessStatus(entry.hours, entry.holidays, entry.now);
    assert.equal(browser, entry.expected, entry.label);
    assert.equal(browser, shared, `parity: ${entry.label}`);
  }
});

test('hours selectRotaTransfer matches caller-context.ts across gating, rota windows and tie-breaks', () => {
  const baseStaff = [
    {
      name: 'Front Desk',
      department: 'Counter',
      phone_e164: '+919000000002',
      days: [5],
      from_time: '09:00:00',
      to_time: '18:00:00',
      rank: 2,
      active: true,
    },
    {
      name: 'Backup Desk',
      department: 'Counter',
      phone_e164: '+919000000003',
      days: [5],
      from_time: '09:00:00',
      to_time: '18:00:00',
      rank: 1,
      active: true,
    },
  ];
  const baseBundle = {
    contact: null,
    settings: FRIDAY_SETTINGS,
    staff_directory: baseStaff,
  };
  const bundles = [
    baseBundle,
    { ...baseBundle, settings: { transfer_enabled: false } },
    { ...baseBundle, settings: null },
    { ...baseBundle, settings: 'nope' },
    { ...baseBundle, contact: { blocked: true } },
    { ...baseBundle, contact: { blocked: false } },
    {
      ...baseBundle,
      staff_directory: [
        ...baseStaff,
        {
          name: 'Inactive Desk',
          phone_e164: '+919000000004',
          days: [5],
          from_time: '09:00:00',
          to_time: '18:00:00',
          rank: 0,
          active: false,
        },
        {
          name: 'Same Time Desk',
          phone_e164: '+919000000005',
          days: [5],
          from_time: '09:00:00',
          to_time: '09:00:00',
          rank: 0,
          active: true,
        },
        {
          name: 'Bad Phone Desk',
          phone_e164: 'withheld',
          days: [5],
          from_time: '09:00:00',
          to_time: '18:00:00',
          rank: 0,
          active: true,
        },
      ],
    },
    {
      ...baseBundle,
      staff_directory: [
        {
          name: 'Tie B',
          phone_e164: '+919000000012',
          days: [5],
          from_time: '09:00:00',
          to_time: '18:00:00',
          rank: 1,
          active: true,
        },
        {
          name: 'Tie A',
          phone_e164: '+919000000011',
          days: [5],
          from_time: '09:00:00',
          to_time: '18:00:00',
          rank: 1,
          active: true,
        },
      ],
    },
    {
      ...baseBundle,
      staff_directory: [
        {
          name: 'Same Name High Phone',
          phone_e164: '+919000000022',
          days: [5],
          from_time: '09:00:00',
          to_time: '18:00:00',
          rank: '1',
          active: true,
        },
        {
          name: 'Same Name Low Phone',
          phone_e164: '9000000021',
          days: [5],
          from_time: '09:00:00',
          to_time: '18:00:00',
          rank: 1,
          active: undefined,
        },
      ],
    },
    {
      ...baseBundle,
      staff_directory: [
        {
          name: 'Overnight Desk',
          phone_e164: '+919000000031',
          days: [5],
          from_time: '22:00:00',
          to_time: '02:00:00',
          rank: 1,
          active: true,
        },
      ],
    },
    {
      ...baseBundle,
      staff_directory: [
        {
          name: 'No Days Desk',
          phone_e164: '+919000000032',
          days: '5',
          from_time: '09:00:00',
          to_time: '18:00:00',
          rank: 1,
          active: true,
        },
      ],
    },
    null,
    'not a bundle',
    {},
  ];
  const epochs = [
    FRI_0859_IST,
    FRI_0900_IST,
    FRI_1730_IST,
    FRI_1800_IST,
    FRI_2300_IST,
    FRI_0100_IST,
    SAT_0100_IST,
    SAT_0300_IST,
    NaN,
  ];
  const statuses = ['open', 'closed', 'holiday', 'unknown'];
  for (const bundle of bundles) {
    for (const epoch of epochs) {
      for (const status of statuses) {
        const browser = selectRotaTransfer(bundle, epoch, status);
        const shared = tsSelectRotaTransfer(bundle, epoch, status);
        assert.deepEqual(browser, shared, `${status} ${epoch}`);
      }
    }
  }

  assert.deepEqual(selectRotaTransfer(baseBundle, FRI_0900_IST, 'open'), {
    available: 'yes',
    number: '+919000000003',
  });
  assert.deepEqual(selectRotaTransfer(baseBundle, FRI_1730_IST, 'open'), {
    available: 'yes',
    number: '+919000000003',
  });
  assert.deepEqual(selectRotaTransfer(baseBundle, FRI_1800_IST, 'open'), {
    available: 'no',
    number: '',
  });
  assert.deepEqual(selectRotaTransfer(baseBundle, FRI_0900_IST, 'closed'), {
    available: 'no',
    number: '',
  });
  assert.deepEqual(selectRotaTransfer(baseBundle, FRI_0900_IST, 'holiday'), {
    available: 'no',
    number: '',
  });
  assert.deepEqual(selectRotaTransfer(baseBundle, FRI_0900_IST, 'unknown'), {
    available: 'yes',
    number: '+919000000003',
  });
  assert.deepEqual(
    selectRotaTransfer({ ...baseBundle, contact: { blocked: true } }, FRI_0900_IST, 'open'),
    { available: 'no', number: '' },
  );
  const overnightBundle = bundles.find(
    (bundle) =>
      bundle &&
      Array.isArray(bundle.staff_directory) &&
      bundle.staff_directory.some((row) => row.name === 'Overnight Desk'),
  );
  assert.deepEqual(selectRotaTransfer(overnightBundle, FRI_2300_IST, 'open'), {
    available: 'yes',
    number: '+919000000031',
  });
  assert.deepEqual(selectRotaTransfer(overnightBundle, SAT_0100_IST, 'open'), {
    available: 'yes',
    number: '+919000000031',
  });
  assert.deepEqual(selectRotaTransfer(overnightBundle, FRI_0100_IST, 'open'), {
    available: 'no',
    number: '',
  });
  assert.deepEqual(selectRotaTransfer(overnightBundle, SAT_0300_IST, 'open'), {
    available: 'no',
    number: '',
  });
});

test('whoIsOnRotaNow reports status, transfers, target and reason codes without mutating input', () => {
  const staff = deepFreeze([
    {
      name: 'Backup Desk',
      department: ' Counter ',
      phone_e164: '+919000000003',
      days: [5],
      from_time: '09:00:00',
      to_time: '18:00:00',
      rank: 1,
      active: true,
    },
  ]);
  const openInput = deepFreeze({
    businessHours: FRIDAY_HOURS,
    holidays: [],
    staffDirectory: staff,
    settings: FRIDAY_SETTINGS,
  });
  assert.deepEqual(whoIsOnRotaNow(openInput, FRI_0900_IST), {
    businessStatus: 'open',
    transfersEnabled: true,
    available: 'yes',
    target: { name: 'Backup Desk', department: 'Counter', phone: '+91 90000 00003' },
    reason: 'available',
  });

  assert.deepEqual(
    whoIsOnRotaNow(
      {
        businessHours: FRIDAY_HOURS,
        holidays: [],
        staffDirectory: staff,
        settings: { transfer_enabled: false },
      },
      FRI_0900_IST,
    ),
    {
      businessStatus: 'open',
      transfersEnabled: false,
      available: 'no',
      target: null,
      reason: 'transfers_disabled',
    },
  );

  const closedHours = [
    { day_of_week: 5, open_time: '09:00:00', close_time: '18:00:00', closed: false },
  ];
  assert.equal(
    whoIsOnRotaNow(
      { businessHours: closedHours, holidays: [], staffDirectory: staff, settings: FRIDAY_SETTINGS },
      FRI_1800_IST,
    ).reason,
    'closed',
  );
  assert.deepEqual(
    whoIsOnRotaNow(
      { businessHours: closedHours, holidays: [], staffDirectory: staff, settings: FRIDAY_SETTINGS },
      FRI_1800_IST,
    ),
    {
      businessStatus: 'closed',
      transfersEnabled: true,
      available: 'no',
      target: null,
      reason: 'closed',
    },
  );
  assert.deepEqual(
    whoIsOnRotaNow(
      {
        businessHours: closedHours,
        holidays: [{ day: '2026-12-18', name: 'Synthetic Holiday' }],
        staffDirectory: staff,
        settings: FRIDAY_SETTINGS,
      },
      FRI_0900_IST,
    ),
    {
      businessStatus: 'holiday',
      transfersEnabled: true,
      available: 'no',
      target: null,
      reason: 'holiday',
    },
  );

  assert.deepEqual(
    whoIsOnRotaNow(
      { businessHours: [], holidays: [], staffDirectory: [], settings: FRIDAY_SETTINGS },
      FRI_0900_IST,
    ),
    {
      businessStatus: 'unknown',
      transfersEnabled: true,
      available: 'no',
      target: null,
      reason: 'unknown_hours',
    },
  );

  // Unknown hours with a covering rota mirrors caller-context: the live hook
  // allows the transfer pool because only closed/holiday block it.
  assert.deepEqual(
    whoIsOnRotaNow(
      { businessHours: [], holidays: [], staffDirectory: staff, settings: FRIDAY_SETTINGS },
      FRI_0900_IST,
    ),
    {
      businessStatus: 'unknown',
      transfersEnabled: true,
      available: 'yes',
      target: { name: 'Backup Desk', department: 'Counter', phone: '+91 90000 00003' },
      reason: 'available',
    },
  );

  assert.equal(
    whoIsOnRotaNow(
      { businessHours: FRIDAY_HOURS, holidays: [], staffDirectory: staff, settings: FRIDAY_SETTINGS },
      FRI_1830_IST,
    ).reason,
    'closed',
  );

  const noCoverage = whoIsOnRotaNow(
    {
      businessHours: FRIDAY_HOURS,
      holidays: [],
      staffDirectory: [
        {
          name: 'Night Desk',
          department: 'Counter',
          phone_e164: '+919000000009',
          days: [5],
          from_time: '18:00:00',
          to_time: '23:00:00',
          rank: 1,
          active: true,
        },
      ],
      settings: FRIDAY_SETTINGS,
    },
    FRI_0900_IST,
  );
  assert.deepEqual(noCoverage, {
    businessStatus: 'open',
    transfersEnabled: true,
    available: 'no',
    target: null,
    reason: 'no_rota_coverage',
  });

  // Snake_case table-style keys are accepted too.
  assert.deepEqual(
    whoIsOnRotaNow(
      {
        business_hours: FRIDAY_HOURS,
        holidays: [],
        staff_directory: staff,
        settings: FRIDAY_SETTINGS,
      },
      FRI_0900_IST,
    ),
    whoIsOnRotaNow(openInput, FRI_0900_IST),
  );

  for (const bad of [null, undefined, {}, 'x', 42]) {
    const result = whoIsOnRotaNow(bad, FRI_0900_IST);
    assert.equal(result.businessStatus, 'unknown');
    assert.equal(result.transfersEnabled, false);
    assert.equal(result.available, 'no');
    assert.equal(result.target, null);
    assert.equal(result.reason, 'transfers_disabled');
  }
});

test('formatBusinessStatus and formatTimeRange format display text safely', () => {
  assert.equal(formatBusinessStatus('open'), 'Open');
  assert.equal(formatBusinessStatus('closed'), 'Closed');
  assert.equal(formatBusinessStatus('holiday'), 'Holiday');
  assert.equal(formatBusinessStatus('unknown'), 'Unknown');
  assert.equal(formatBusinessStatus(null), 'Unknown');
  assert.equal(formatBusinessStatus('other'), 'Unknown');
  assert.equal(formatTimeRange('09:00:00', '18:00'), '09:00 to 18:00');
  assert.equal(formatTimeRange('9:00', '18:30:45'), '09:00 to 18:30');
  assert.equal(formatTimeRange('22:00', '02:00'), '22:00 to 02:00');
  assert.equal(formatTimeRange(null, '18:00'), '');
  assert.equal(formatTimeRange('09:00', 'bad'), '');
  assert.equal(formatTimeRange('25:00', '18:00'), '');
});

// ---------------------------------------------------------------------------
// Task 2 - agent helpers
// ---------------------------------------------------------------------------

test('AGENT_OUTPUT_VARIABLE_NAMES matches agent-variables.ts order exactly (26 names)', () => {
  assert.equal(AGENT_OUTPUT_VARIABLE_NAMES.length, 26);
  assert.deepEqual([...AGENT_OUTPUT_VARIABLE_NAMES], [...OUTPUT_VARIABLE_NAMES]);
  assert.ok(Object.isFrozen(AGENT_OUTPUT_VARIABLE_NAMES));
  assert.equal(AGENT_OUTPUT_VARIABLE_NAMES[0], 'call_intent');
  assert.equal(AGENT_OUTPUT_VARIABLE_NAMES[25], 'call_summary');
  assert.deepEqual([...START_HOOK_MODES], ['off', 'lite', 'full']);
  assert.deepEqual([...TICKET_TOOL_MODES], ['on', 'lite']);
  assert.deepEqual([...RELEASE_ACTIONS], ['release', 'rollback']);
  assert.deepEqual([...RELEASE_STRATEGIES], ['pause_resume', 'active_patch']);
});

test('mode, deployment status and current call count labels use safe honest wording', () => {
  assert.equal(modeLabel('off'), 'Off');
  assert.equal(modeLabel('lite'), 'Lite');
  assert.equal(modeLabel('full'), 'Full');
  assert.equal(modeLabel('on'), 'On');
  assert.equal(modeLabel(' ON '), 'On');
  assert.equal(modeLabel('auto'), 'Unknown');
  assert.equal(modeLabel(''), 'Unknown');
  assert.equal(modeLabel(null), 'Unknown');

  assert.equal(deploymentStatusLabel('active'), 'Active');
  assert.equal(deploymentStatusLabel('PAUSED'), 'Paused');
  assert.equal(deploymentStatusLabel('failed'), 'Failed');
  assert.equal(deploymentStatusLabel('not_configured'), 'Not configured');
  assert.equal(deploymentStatusLabel('pending'), 'pending');
  assert.equal(deploymentStatusLabel(null), 'Not synced');
  assert.equal(deploymentStatusLabel(undefined), 'Not synced');
  assert.equal(deploymentStatusLabel('   '), 'Not synced');

  for (const count of [0, 1, 3, '4']) {
    const label = currentCallCountLabel(count);
    assert.match(label, /Current call count: \d+/);
    assert.ok(label.includes('last 15 minutes'));
    assert.ok(label.includes('rows without end time'));
    assert.ok(label.includes('in-progress calls are recorded after they end'));
  }
  assert.match(currentCallCountLabel(0), /Current call count: 0/);
  assert.match(currentCallCountLabel('4'), /Current call count: 4/);
  for (const bad of [null, undefined, '', 'abc', -1, 1.5, NaN, Infinity, {}, []]) {
    const label = currentCallCountLabel(bad);
    assert.match(label, /unavailable/i);
    assert.ok(label.includes('last 15 minutes'));
    assert.ok(label.includes('rows without end time'));
    assert.ok(label.includes('in-progress calls are recorded after they end'));
  }
});

test('versionsForRollback returns deterministic descending unique versions excluding the current one', () => {
  const versions = deepFreeze([
    { app_version: 3, note: 'old' },
    { app_version: 5, note: 'current' },
    { app_version: '4' },
    { app_version: 3 },
    { app_version: 0 },
    { app_version: -1 },
    { app_version: 1.5 },
    { app_version: 'abc' },
    { note: 'missing version' },
    null,
    'bad',
  ]);
  assert.deepEqual(versionsForRollback(versions, 5), [4, 3]);
  assert.deepEqual(versionsForRollback(versions, '5'), [4, 3]);
  assert.deepEqual(versionsForRollback([1, 2, 3], 3), [2, 1]);
  assert.deepEqual(versionsForRollback([1, 2, 3], null), [3, 2, 1]);
  assert.deepEqual(versionsForRollback([1, 2, 3], 'bad'), [3, 2, 1]);
  assert.deepEqual(versionsForRollback([], 5), []);
  assert.deepEqual(versionsForRollback(null, 5), []);
  assert.deepEqual(versionsForRollback('nope', 5), []);
});

test('validateReleaseForm uses exact input keys, enforces guards and returns the pinned body shape', () => {
  const baseRelease = deepFreeze({
    action: 'release',
    targetVersion: 4,
    strategy: 'pause_resume',
    confirm: true,
    activePatchVerified: false,
    stagingTested: true,
    currentAppVersion: 3,
  });
  assert.deepEqual(validateReleaseForm(baseRelease), {
    ok: true,
    value: {
      action: 'release',
      target_app_version: 4,
      strategy: 'pause_resume',
      confirm: true,
    },
  });

  assert.deepEqual(validateReleaseForm({ ...baseRelease, strategy: undefined }), {
    ok: true,
    value: {
      action: 'release',
      target_app_version: 4,
      strategy: 'pause_resume',
      confirm: true,
    },
  });
  const { strategy: _omitted, ...withoutStrategy } = baseRelease;
  assert.deepEqual(validateReleaseForm(withoutStrategy), {
    ok: true,
    value: {
      action: 'release',
      target_app_version: 4,
      strategy: 'pause_resume',
      confirm: true,
    },
  });
  assert.deepEqual(
    validateReleaseForm({
      ...baseRelease,
      targetVersion: '4',
      currentAppVersion: '3',
    }),
    {
      ok: true,
      value: {
        action: 'release',
        target_app_version: 4,
        strategy: 'pause_resume',
        confirm: true,
      },
    },
  );
  assert.deepEqual(
    validateReleaseForm({
      action: 'release',
      targetVersion: 5,
      strategy: 'active_patch',
      confirm: true,
      activePatchVerified: true,
      stagingTested: true,
      currentAppVersion: 3,
    }),
    {
      ok: true,
      value: {
        action: 'release',
        target_app_version: 5,
        strategy: 'active_patch',
        confirm: true,
      },
    },
  );
  assert.deepEqual(
    validateReleaseForm({
      action: 'rollback',
      targetVersion: 2,
      strategy: 'pause_resume',
      confirm: true,
      activePatchVerified: false,
      stagingTested: true,
      currentAppVersion: 3,
    }),
    {
      ok: true,
      value: {
        action: 'rollback',
        target_app_version: 2,
        strategy: 'pause_resume',
        confirm: true,
      },
    },
  );
  assert.equal(
    validateReleaseForm({
      action: 'rollback',
      targetVersion: 2,
      confirm: true,
      activePatchVerified: false,
      stagingTested: true,
      currentAppVersion: null,
    }).ok,
    true,
  );
  const rollbackUntested = validateReleaseForm({
    action: 'rollback',
    targetVersion: 2,
    strategy: 'pause_resume',
    confirm: true,
    activePatchVerified: false,
    stagingTested: false,
    currentAppVersion: 3,
  });
  assert.equal(rollbackUntested.ok, false);
  assert.ok(
    rollbackUntested.errors.includes(
      'Target version must be staging tested before release or rollback',
    ),
  );
  const releaseUntested = validateReleaseForm({ ...baseRelease, stagingTested: false });
  assert.equal(releaseUntested.ok, false);
  assert.ok(
    releaseUntested.errors.includes(
      'Target version must be staging tested before release or rollback',
    ),
  );
  assert.equal(
    validateReleaseForm({
      action: 'release',
      targetVersion: 3,
      confirm: true,
      activePatchVerified: false,
      stagingTested: true,
      currentAppVersion: 3,
    }).ok,
    true,
  );

  const invalidInputs = [
    null,
    [],
    'release',
    { ...baseRelease, extra: true },
    { ...baseRelease, action: 'other' },
    { ...baseRelease, action: undefined },
    { ...baseRelease, targetVersion: 0 },
    { ...baseRelease, targetVersion: -1 },
    { ...baseRelease, targetVersion: 1.5 },
    { ...baseRelease, targetVersion: 'abc' },
    { ...baseRelease, targetVersion: null },
    { ...baseRelease, strategy: 'other' },
    { ...baseRelease, strategy: null },
    { ...baseRelease, confirm: false },
    { ...baseRelease, confirm: 'true' },
    { ...baseRelease, confirm: undefined },
    { ...baseRelease, activePatchVerified: 'true' },
    { ...baseRelease, activePatchVerified: undefined },
    { ...baseRelease, stagingTested: 'yes' },
    { ...baseRelease, stagingTested: undefined },
    { ...baseRelease, currentAppVersion: 'abc' },
    { ...baseRelease, currentAppVersion: 0 },
    { ...baseRelease, currentAppVersion: 1.5 },
    { ...baseRelease, strategy: 'active_patch', activePatchVerified: false },
    {
      ...baseRelease,
      strategy: 'active_patch',
      activePatchVerified: true,
      stagingTested: false,
    },
    { ...baseRelease, stagingTested: false },
    {
      action: 'rollback',
      targetVersion: 2,
      strategy: 'pause_resume',
      confirm: true,
      activePatchVerified: false,
      stagingTested: false,
      currentAppVersion: 3,
    },
    {
      action: 'rollback',
      targetVersion: 3,
      strategy: 'pause_resume',
      confirm: true,
      activePatchVerified: false,
      stagingTested: false,
      currentAppVersion: 3,
    },
    {
      action: 'rollback',
      targetVersion: '3',
      confirm: true,
      activePatchVerified: false,
      stagingTested: true,
      currentAppVersion: '3',
    },
  ];
  for (const input of invalidInputs) {
    const result = validateReleaseForm(input);
    assert.equal(result.ok, false, JSON.stringify(input));
    assert.ok(Array.isArray(result.errors) && result.errors.length > 0);
    assert.ok(result.errors.every((message) => typeof message === 'string' && message.length > 0));
    assert.equal('value' in result, false);
  }
  assert.equal(baseRelease.targetVersion, 4);
});

test('buildReleaseBody, buildRollbackBody and buildAgentModesBody return exact plain payloads', () => {
  const releaseInput = deepFreeze({
    action: 'release',
    targetVersion: 4,
    strategy: 'pause_resume',
    confirm: true,
    activePatchVerified: false,
    stagingTested: true,
    currentAppVersion: 3,
  });
  const releaseBody = buildReleaseBody(releaseInput);
  assert.deepEqual(releaseBody, {
    action: 'release',
    target_app_version: 4,
    strategy: 'pause_resume',
    confirm: true,
  });
  assert.deepEqual(Object.keys(releaseBody).sort(), [
    'action',
    'confirm',
    'strategy',
    'target_app_version',
  ]);
  assert.deepEqual(
    buildReleaseBody({ action: 'release', target_app_version: '5', strategy: 'active_patch', confirm: true }),
    { action: 'release', target_app_version: 5, strategy: 'active_patch', confirm: true },
  );
  assert.deepEqual(
    buildRollbackBody({
      action: 'rollback',
      targetVersion: 2,
      strategy: 'pause_resume',
      confirm: true,
      activePatchVerified: false,
      stagingTested: false,
      currentAppVersion: 3,
    }),
    { action: 'rollback', target_app_version: 2, strategy: 'pause_resume', confirm: true },
  );
  assert.deepEqual(buildRollbackBody({ targetVersion: 2, confirm: true }), {
    action: 'rollback',
    target_app_version: 2,
    strategy: 'pause_resume',
    confirm: true,
  });
  assert.equal(buildReleaseBody({ targetVersion: 4, confirm: false }).confirm, false);

  for (const [startHookMode, ticketToolMode] of [
    ['off', 'on'],
    ['lite', 'lite'],
    ['full', 'on'],
    ['full', 'lite'],
  ]) {
    assert.deepEqual(buildAgentModesBody({ startHookMode, ticketToolMode }), {
      start_hook_mode: startHookMode,
      ticket_tool_mode: ticketToolMode,
    });
  }
  assert.deepEqual(
    buildAgentModesBody({ start_hook_mode: 'lite', ticket_tool_mode: 'on' }),
    { start_hook_mode: 'lite', ticket_tool_mode: 'on' },
  );
  for (const bad of [
    null,
    undefined,
    {},
    { startHookMode: 'on', ticketToolMode: 'on' },
    { startHookMode: 'off', ticketToolMode: 'off' },
    { startHookMode: 'full', ticketToolMode: 'full' },
    { startHookMode: '', ticketToolMode: 'on' },
  ]) {
    assert.equal(buildAgentModesBody(bad), null, JSON.stringify(bad));
  }
});

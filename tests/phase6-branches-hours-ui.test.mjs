// Zero-dependency tests for the Phase 6 Branches editor (/branches) and
// Staff & hours (/staff-hours) screens (UI-08, UI-09, OPS-01, KNOW-01).
// Run with: node --test tests/phase6-branches-hours-ui.test.mjs
//
// Task 1 covers pure helper usage, the Branches page contract and its static
// assertions. Task 2 covers the Staff & hours page contract (who-would-a-
// transfer-go-to-now panel plus business hours, holidays and rota editors).
// Synthetic values only; no network, database, hosted service or env-file
// reads; loads with no installed dependencies.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  canManage,
  isAdmin,
  isManagerOrAdmin,
} from '../src/lib/admin-capabilities.mjs';
import {
  DAY_LABELS,
  branchHoursText,
  outOfDateBanner,
  validateBranchForm,
  validateHolidaysForm,
  validateHoursForm,
  validateStaffForm,
} from '../src/lib/editors.mjs';
import {
  formatBusinessStatus,
  formatTimeRange,
  istPartsFromEpochMs,
  whoIsOnRotaNow,
} from '../src/lib/hours.mjs';
import { formatIst } from '../src/lib/ist.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');
const flat = (text) => text.replace(/\s+/g, ' ');

const SUNDAY_10AM_IST_MS = Date.UTC(2026, 11, 20, 4, 30);
const SUNDAY_7PM_IST_MS = Date.UTC(2026, 11, 20, 13, 30);

function sampleBranch() {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    code: 'head-office',
    name: 'Head office',
    sells: ['Switches', 'Lighting'],
    phone_e164: '+919876543210',
    address: 'Main road',
    landmark: 'Near clock tower',
    hours: 'Mon-Sat 9:00-18:00',
    is_head_office: true,
    needs_confirmation: true,
    active: true,
    sort: 1,
    updated_at: '2026-12-20T04:30:00Z',
  };
}

function sampleRotaResult(overrides = {}) {
  const input = {
    businessHours: [
      { day_of_week: 0, open_time: '09:00', close_time: '18:00', closed: false },
    ],
    holidays: [],
    staffDirectory: [
      {
        id: '22222222-2222-4222-8222-222222222222',
        name: 'Asha Rao',
        department: 'Counter',
        phone_e164: '+919876543210',
        days: [0],
        from_time: '09:00',
        to_time: '18:00',
        rank: 1,
        active: true,
      },
    ],
    settings: { transfer_enabled: true },
    ...overrides,
  };
  return whoIsOnRotaNow(input, overrides.nowMs ?? SUNDAY_10AM_IST_MS);
}

// ---------------------------------------------------------------------------
// Pure helper checks used by both screens
// ---------------------------------------------------------------------------

test('Phase 6 capability gates allow branches and staff-hours editing only for admin/manager', () => {
  for (const capability of ['manageBranches', 'manageStaffHours', 'publishKnowledge']) {
    assert.equal(canManage('admin', capability), true, `admin ${capability}`);
    assert.equal(canManage('manager', capability), true, `manager ${capability}`);
    assert.equal(canManage('agent', capability), false, `agent ${capability}`);
    assert.equal(canManage('viewer', capability), false, `viewer ${capability}`);
  }
  assert.equal(canManage('admin', 'manageUsers'), true);
  assert.equal(canManage('manager', 'manageUsers'), false);
  assert.equal(canManage('admin', 'unknownCapability'), false);
  assert.equal(canManage('__proto__', 'manageBranches'), false);
  assert.equal(canManage(null, 'manageBranches'), false);
  assert.equal(isManagerOrAdmin('manager'), true);
  assert.equal(isManagerOrAdmin('agent'), false);
  assert.equal(isAdmin('admin'), true);
  assert.equal(isAdmin('manager'), false);
});

test('validateBranchForm normalises edit fields without code mutation and helpers format hours/banner', () => {
  const result = validateBranchForm(
    {
      name: '  Head office  ',
      sells: 'Switches, Lighting',
      phone_e164: ' +919876543210 ',
      address: ' Main road ',
      landmark: ' Near clock tower ',
      hours: ' Mon-Sat 9-6 ',
      active: true,
      needs_confirmation: false,
      sort: '2',
    },
    { isCreate: false },
  );
  assert.equal(result.ok, true);
  assert.deepEqual(result.value, {
    name: 'Head office',
    sells: ['Switches', 'Lighting'],
    phone_e164: '+919876543210',
    address: 'Main road',
    landmark: 'Near clock tower',
    hours: 'Mon-Sat 9-6',
    active: true,
    needs_confirmation: false,
    sort: 2,
  });
  assert.equal(Object.prototype.hasOwnProperty.call(result.value, 'code'), false);

  const codeMutation = validateBranchForm(
    { name: 'Head office', code: 'new-code' },
    { isCreate: false },
  );
  assert.equal(codeMutation.ok, false);
  assert.match(codeMutation.error, /cannot be changed/i);

  const badPhone = validateBranchForm(
    { name: 'Head office', phone_e164: '9876543210' },
    { isCreate: false },
  );
  assert.equal(badPhone.ok, false);
  assert.match(badPhone.error, /E\.164/);

  assert.equal(branchHoursText(null), '');
  assert.equal(branchHoursText('Mon-Sat 9-6'), 'Mon-Sat 9-6');
  assert.equal(branchHoursText({ Monday: '9-6', Sunday: 'closed' }), 'Monday: 9-6; Sunday: closed');

  assert.deepEqual(outOfDateBanner(3, 2), {
    outOfDate: true,
    message: 'Agent knowledge is out of date',
  });
  assert.deepEqual(outOfDateBanner(2, 2), { outOfDate: false, message: '' });
  assert.equal(outOfDateBanner(null, 2).outOfDate, true);
  assert.equal(outOfDateBanner(2, null).outOfDate, true);
});

test('validateHoursForm, validateHolidaysForm and validateStaffForm normalise editor rows', () => {
  assert.deepEqual(DAY_LABELS, [
    'Sunday',
    'Monday',
    'Tuesday',
    'Wednesday',
    'Thursday',
    'Friday',
    'Saturday',
  ]);

  const hours = validateHoursForm([
    { day_of_week: 0, open_time: ' 9:05 ', close_time: '18:30', closed: false },
    { day_of_week: 1, open_time: null, close_time: null, closed: true },
  ]);
  assert.equal(hours.ok, true);
  assert.deepEqual(hours.value, [
    { day_of_week: 0, open_time: '09:05', close_time: '18:30', closed: false },
    { day_of_week: 1, open_time: null, close_time: null, closed: true },
  ]);
  const badHours = validateHoursForm([
    { day_of_week: 2, open_time: '25:00', close_time: '18:00', closed: false },
  ]);
  assert.equal(badHours.ok, false);
  assert.match(badHours.error, /Tuesday/);

  const holidays = validateHolidaysForm([
    { day: '2026-12-25', name: ' Christmas ' },
    { day: '2026-12-31', name: '  ' },
  ]);
  assert.equal(holidays.ok, true);
  assert.deepEqual(holidays.value, [
    { day: '2026-12-25', name: 'Christmas' },
    { day: '2026-12-31', name: null },
  ]);
  const duplicateHoliday = validateHolidaysForm([
    { day: '2026-12-25', name: 'A' },
    { day: '2026-12-25', name: 'B' },
  ]);
  assert.equal(duplicateHoliday.ok, false);
  assert.match(duplicateHoliday.error, /duplicate/i);

  const createdStaff = validateStaffForm(
    {
      name: '  Asha Rao ',
      department: ' Counter ',
      phone_e164: '+919876543210',
      days: [2, 0],
      from_time: '09:00',
      to_time: '17:00',
      rank: '',
      active: true,
    },
    { isCreate: true },
  );
  assert.equal(createdStaff.ok, true);
  assert.deepEqual(createdStaff.value, {
    name: 'Asha Rao',
    department: 'Counter',
    phone_e164: '+919876543210',
    from_time: '09:00',
    to_time: '17:00',
    days: [0, 2],
    rank: 1,
    active: true,
  });
  const sameTimes = validateStaffForm(
    {
      name: 'Asha Rao',
      phone_e164: '+919876543210',
      days: [0],
      from_time: '09:00',
      to_time: '09:00',
    },
    { isCreate: true },
  );
  assert.equal(sameTimes.ok, false);
  assert.match(sameTimes.error, /different/i);
  const noDays = validateStaffForm(
    {
      name: 'Asha Rao',
      phone_e164: '+919876543210',
      days: [],
      from_time: '09:00',
      to_time: '17:00',
    },
    { isCreate: true },
  );
  assert.equal(noDays.ok, false);
  assert.match(noDays.error, /rota day/i);
});

test('whoIsOnRotaNow mirrors caller-context status, rota picking and honest none reasons', () => {
  assert.deepEqual(istPartsFromEpochMs(SUNDAY_10AM_IST_MS), {
    date: '2026-12-20',
    dayOfWeek: 0,
    minutes: 600,
  });

  const available = sampleRotaResult();
  assert.deepEqual(available, {
    businessStatus: 'open',
    transfersEnabled: true,
    available: 'yes',
    target: { name: 'Asha Rao', department: 'Counter', phone: '+91 98765 43210' },
    reason: 'available',
  });

  assert.equal(sampleRotaResult({ settings: { transfer_enabled: false } }).reason, 'transfers_disabled');
  assert.equal(sampleRotaResult({ nowMs: SUNDAY_7PM_IST_MS }).reason, 'closed');
  assert.equal(
    sampleRotaResult({ holidays: [{ day: '2026-12-20', name: 'Holiday' }] }).reason,
    'holiday',
  );
  assert.equal(
    sampleRotaResult({ holidays: [{ day: '2026-12-20', name: 'Holiday' }] }).businessStatus,
    'holiday',
  );
  assert.equal(sampleRotaResult({ businessHours: [], staffDirectory: [] }).reason, 'unknown_hours');
  assert.equal(sampleRotaResult({ staffDirectory: [] }).reason, 'no_rota_coverage');
  assert.equal(
    sampleRotaResult({ staffDirectory: [{ ...sampleRotaResult().target, days: [0], active: false, id: 'x', phone_e164: '+919876543210', from_time: '09:00', to_time: '18:00', rank: 1, name: '' }] }).reason,
    'no_rota_coverage',
  );

  assert.equal(formatBusinessStatus('open'), 'Open');
  assert.equal(formatBusinessStatus('closed'), 'Closed');
  assert.equal(formatBusinessStatus('holiday'), 'Holiday');
  assert.equal(formatBusinessStatus('unknown'), 'Unknown');
  assert.equal(formatTimeRange('09:00:00', '18:00:00'), '09:00 to 18:00');
  assert.equal(formatTimeRange('bad', '18:00'), '');
});

// ---------------------------------------------------------------------------
// Task 1 - Branches editor page (static contract)
// ---------------------------------------------------------------------------

test('Branches page is a static client route reading allowlisted branches and settings versions under RLS', () => {
  const source = read('src/app/branches/page.jsx');
  const text = flat(source);
  assert.ok(source.startsWith("'use client';"));
  for (const needle of [
    'useDashboardSession',
    'useCallback',
    'useEffect',
    'useRef',
    'useState',
    "from '../../lib/session-context.jsx'",
    "from '../../lib/admin-capabilities.mjs'",
    "from '../../lib/edge-client.mjs'",
    "from '../../lib/ist.mjs'",
    "from '../../lib/editors.mjs'",
    'canManage',
    'invokeDashboardFunction',
    'formatIst',
    'validateBranchForm',
    'branchHoursText',
    'outOfDateBanner',
    "from('branches')",
    "from('settings')",
    "select('catalog_version, published_catalog_version')",
    ".eq('id', 1)",
    '.maybeSingle()',
    ".order('sort', { ascending: true })",
    ".order('id', { ascending: true })",
  ]) {
    assert.ok(text.includes(needle), `Branches page should include ${needle}`);
  }
  assert.ok(
    text.includes(
      "'id, code, name, sells, phone_e164, address, landmark, hours, is_head_office, needs_confirmation, active, sort, updated_at'",
    ),
  );
  assert.ok(text.includes('requestSeqRef'));
  assert.ok(source.includes('const seq = requestSeqRef.current + 1'));
});

test('Branches page renders out-of-date banner, confirmation/active badges, branch details and IST timestamps', () => {
  const source = read('src/app/branches/page.jsx');
  const text = flat(source);
  for (const needle of [
    'outOfDateBanner(',
    'banner.outOfDate',
    'banner.message',
    'notice notice-warn',
    'href="/publish"',
    'Publish to agent',
    "canManage(profile?.role, 'publishKnowledge')",
    'Head office',
    'Active',
    'Inactive',
    'Needs confirmation',
    'Confirmed',
    'branch.is_head_office',
    'branch.needs_confirmation',
    'branch.active',
    'branch.code',
    'branch.sells',
    'branch.phone_e164',
    'branch.address',
    'branch.landmark',
    'branch.sort',
    'branchHoursText(branch.hours)',
    'formatIst(branch.updated_at)',
    'Times shown in IST.',
    'Loading branches…',
    'Retry',
    'role="alert"',
    'role="status"',
    'aria-live="polite"',
    'No branches yet',
    'Could not load branches. Try again.',
    'Viewer · read-only',
  ]) {
    assert.ok(text.includes(needle), `Branches page should include ${needle}`);
  }
  assert.ok(
    text.includes(
      'Catalog version {settings?.catalog_version ?? \'—\'} · Published version {settings?.published_catalog_version ?? \'not published\'}.',
    ),
  );
  assert.ok(text.includes("canEdit && !editing ?"));
  assert.ok(text.includes("canEdit && editing ?"));
});

test('Branches edit form is admin/manager only, validates fields and sends branches-update without code mutation', () => {
  const source = read('src/app/branches/page.jsx');
  const text = flat(source);
  assert.ok(text.includes("const canEdit = canManage(profile?.role, 'manageBranches');"));
  for (const needle of [
    'Edit branch',
    'Branch code (cannot be changed)',
    'Branch name',
    'Sells (comma-separated)',
    'Phone (E.164)',
    'Address',
    'Landmark',
    'Hours',
    'Sort order',
    'Stored as text and enters the agent knowledge at publish.',
    'Needs confirmation',
    'Active',
    'Save branch',
    'Saving…',
    'Cancel',
    'validateBranchForm(candidate, { isCreate: false })',
    "invokeDashboardFunction(client, 'branches-update'",
    'branch_id: branch.id',
    'branch: check.value',
    'branchUpdateErrorMessage(code)',
    'Branch saved.',
    'You do not have permission to update branches.',
    'This branch no longer exists. Reload the page.',
    'Check the form and try again.',
    'Could not save the branch. Try again.',
    'disabled={saving}',
    'role="status"',
    'role="alert"',
    'Read-only access — branches can be edited by admin or manager accounts.',
  ]) {
    assert.ok(text.includes(needle), `Branches page should include ${needle}`);
  }
  assert.equal((source.match(/invokeDashboardFunction\(/g) || []).length, 1);
  assert.ok(source.includes('className="textarea"'));

  const candidateStart = source.indexOf('const candidate = {');
  const candidateEnd = source.indexOf('};', candidateStart);
  assert.ok(candidateStart > -1 && candidateEnd > candidateStart);
  const candidateBlock = source.slice(candidateStart, candidateEnd);
  for (const field of [
    'name: form.name',
    'sells: form.sells',
    'phone_e164: form.phone_e164',
    'address: form.address',
    'landmark: form.landmark',
    'hours: form.hours',
    'active: form.active',
    'needs_confirmation: form.needs_confirmation',
    'sort: form.sort',
  ]) {
    assert.ok(candidateBlock.includes(field), `candidate should include ${field}`);
  }
  assert.ok(!candidateBlock.includes('code'));
  assert.ok(!candidateBlock.includes('is_head_office'));
  assert.ok(!source.includes('code:'));
  assert.ok(!source.includes('is_head_office:'));
  assert.ok(
    text.includes(
      "const result = await invokeDashboardFunction(client, 'branches-update', { branch_id: branch.id, branch: check.value, });",
    ),
  );
});

test('Branches page stays write-free, safe-rendering and free of logging, storage, env and secrets', () => {
  const source = read('src/app/branches/page.jsx');
  for (const writeCall of ['.insert(', '.update(', '.delete(', '.upsert(', '.rpc(']) {
    assert.ok(!source.includes(writeCall), `page must not call ${writeCall}`);
  }
  for (const forbidden of [
    'console.',
    'localStorage',
    'sessionStorage',
    'dangerouslySetInnerHTML',
    'process.env',
    '@supabase/supabase-js',
    'NEXT_PUBLIC_',
    'window.',
    'next/image',
    'useSearchParams',
    "'use server'",
    'export const dynamic',
    'cookies(',
    'headers(',
    '<script',
  ]) {
    assert.ok(!source.includes(forbidden), `page must not include ${forbidden}`);
  }
  assert.ok(!/service_role/i.test(source));
  assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(source));
  assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(source));
  assert.ok(!/Bearer [A-Za-z0-9._~-]{10,}/.test(source));

  const imports = Array.from(source.matchAll(/from\s+['"]([^'"]+)['"]/g)).map((match) => match[1]);
  assert.ok(imports.length > 0);
  for (const specifier of imports) {
    assert.ok(
      specifier === 'react' ||
        specifier === 'next/link' ||
        specifier.startsWith('../../lib/'),
      `unexpected import ${specifier}`,
    );
  }
});


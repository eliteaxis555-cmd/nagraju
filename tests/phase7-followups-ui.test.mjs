// Zero-dependency static UI and layout contract tests for Phase 7 plan 07-06.
// Run with: node --test tests/phase7-followups-ui.test.mjs
//
// Only Node builtins plus static source reads are used. Synthetic values only;
// no network, database, env-file reads or installed packages are required.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');
const exists = (rel) => existsSync(path.join(root, rel));
const compact = (source) => source.replace(/\s+/g, ' ');

const ACTIONS_PATH = 'src/components/FollowupActions.jsx';
const TODAY_PATH = 'src/app/page.jsx';
const LAYOUT_PATH = 'src/app/layout.jsx';
const FOLLOWUPS_PATH = 'src/app/followups/page.jsx';

const STAFF_RESULT_COPY =
  'Automatic retries happen only when the provider dispatch fails. Once a call is placed, staff record Connected or Not connected; there is no automatic outbound result callback.';

const MANUAL_DEFAULT_COPY =
  'Automatic callbacks are off — every callback is a manual staff task. The agent promises no time and nobody is dialled automatically.';

const FORBIDDEN_BROWSER_TOKENS = [
  'console.',
  'localStorage',
  'sessionStorage',
  'dangerouslySetInnerHTML',
  'process.env',
  'next/image',
  "'use server'",
  'cookies(',
  'headers(',
  "from '@supabase/supabase-js'",
  'from "@supabase/supabase-js"',
];

// ---------------------------------------------------------------------------
// Shared FollowupActions component
// ---------------------------------------------------------------------------

test('FollowupActions is a client component gated by canActOnFollowups with lazy props fallbacks', () => {
  assert.ok(exists(ACTIONS_PATH), 'shared FollowupActions component must exist');
  const source = read(ACTIONS_PATH);
  assert.ok(source.startsWith("'use client';"));
  for (const needle of [
    'export default function FollowupActions({',
    'client,',
    'profile,',
    'followup,',
    'settings,',
    'profiles,',
    'onChanged,',
    "from '../lib/edge-client.mjs'",
    "from '../lib/calls.mjs'",
    "from '../lib/followups.mjs'",
    'useEffect',
    'useState',
    'canActOnFollowups(role)',
    'const followupId = followup && typeof followup.id === \'string\' ? followup.id.trim() : \'\';',
    'if (!canActOnFollowups(role) || !UUID_RE.test(followupId)) return null;',
    'return (',
    '<FollowupActionsInner',
    'callbackGateStatus(gateSettings)',
    'followupModeNote(gateSettings)',
    'FOLLOWUP_ACTION_LABELS',
    'CALL_OUTCOMES',
  ]) {
    assert.ok(source.includes(needle), `FollowupActions should include ${needle}`);
  }
  // Viewer/read-only and invalid ids return null before any hooks in the inner component.
  assert.ok(source.indexOf('if (!canActOnFollowups(role) || !UUID_RE.test(followupId)) return null;') < source.indexOf('function FollowupActionsInner'));
  assert.ok(!source.includes('validateSetTimeInput'));
});

test('FollowupActions provides all five core actions without gating them on followup kind/status', () => {
  const source = read(ACTIONS_PATH);
  for (const needle of [
    'FOLLOWUP_ACTION_LABELS.call_now',
    'FOLLOWUP_ACTION_LABELS.snooze',
    'FOLLOWUP_ACTION_LABELS.set_time',
    'FOLLOWUP_ACTION_LABELS.reassign',
    'FOLLOWUP_ACTION_LABELS.close',
    'Record callback result',
    'Place an outbound callback call now?',
    'Snooze minutes',
    'Set time (IST)',
    'Reassign to',
    'Close note (optional)',
    'Close as done?',
    'Unassigned',
    'type="datetime-local"',
    'type="number"',
    'min="1"',
    'max="1440"',
    'maxLength={500}',
    '<textarea',
    'className="textarea"',
  ]) {
    assert.ok(source.includes(needle), `FollowupActions should include ${needle}`);
  }

  // Only Record callback result is gated on callback + dialing; the five core actions remain available
  // for Today's Phase 5 projected rows (kind: 'followup', no status field).
  assert.equal((source.match(/followup\.kind/g) || []).length, 1);
  assert.equal((source.match(/followup\.status/g) || []).length, 1);
  assert.ok(source.includes("const canRecordResult = followup.kind === 'callback' && followup.status === 'dialing';"));
  assert.ok(source.includes('{canRecordResult ? ('));

  // Confirmations gate Call now and Close; actions disable while saving.
  assert.ok(source.includes('const [confirmCall, setConfirmCall] = useState(false);'));
  assert.ok(source.includes('const [confirmClose, setConfirmClose] = useState(false);'));
  assert.ok(source.includes('disabled={busy || !confirmCall}'));
  assert.ok(source.includes('disabled={busy || !confirmClose}'));
  assert.ok(source.includes("const busy = saving !== '';"));
  assert.ok(source.includes("setSaving(actionName);"));
  assert.ok(source.includes("setSaving('');"));
  assert.ok(source.includes('disabled={busy}'));
  assert.ok((source.match(/disabled=\{busy/g) || []).length >= 10);
});

test('FollowupActions uses the pure validators, builders, safe error map and exact Edge invoke names', () => {
  const source = read(ACTIONS_PATH);
  for (const needle of [
    'validateSnoozeMinutes(',
    'setTimeInputToIsoUtc(',
    'validateCloseNote(',
    'buildFollowupUpdateBody(',
    'buildFollowupCallBody(',
    'mapFollowupActionError(',
    "invokeDashboardFunction(client, 'followups-update', body)",
    "invokeDashboardFunction(client, 'followups-call', body)",
    'if (typeof onChanged === \'function\') {',
    'await onChanged();',
    'role="alert"',
    'role="status"',
    'notice-error',
    'notice-ok',
  ]) {
    assert.ok(source.includes(needle), `FollowupActions should include ${needle}`);
  }
  assert.equal((source.match(/'followups-update'/g) || []).length, 1);
  assert.equal((source.match(/'followups-call'/g) || []).length, 1);
  assert.equal((source.match(/invokeDashboardFunction\(client, 'followups-update'/g) || []).length, 1);
  assert.equal((source.match(/invokeDashboardFunction\(client, 'followups-call'/g) || []).length, 1);
  assert.equal((source.match(/invokeDashboardFunction\(/g) || []).length, 2);
  // Validation failures show a mapped error and return before building a body or invoking.
  assert.ok(source.includes('if (!check.ok) {'));
  assert.ok(source.includes('if (!converted.ok) {'));
  assert.ok(source.includes('if (!noteCheck.ok) {'));
  assert.ok(source.includes('if (!body) {'));
  assert.ok(source.includes("setError(mapFollowupActionError('invalid_payload'));"));
  assert.ok(source.includes("setError(mapFollowupActionError('network_error'));"));
  assert.ok(source.includes('if (result && result.ok) {'));
  assert.ok(source.includes("result.data.error === 'string'"));
  assert.ok(!source.includes('error.message'));
  assert.ok(!source.includes('result.message'));
});

test('FollowupActions builds exact snooze/set_time/reassign/close and call_now/record_result bodies', () => {
  const source = read(ACTIONS_PATH);
  assert.ok(source.includes("const body = buildFollowupCallBody(followupId, 'call_now');"));
  assert.ok(source.includes("buildFollowupUpdateBody(followupId, 'snooze', { minutes: check.minutes })"));
  assert.ok(source.includes("buildFollowupUpdateBody(followupId, 'set_time', { due_at: converted.iso })"));
  assert.ok(source.includes('buildFollowupUpdateBody(followupId, \'reassign\', {'));
  assert.ok(source.includes("assigned_to: assignedTo === '' ? null : assignedTo,"));
  assert.ok(source.includes('buildFollowupUpdateBody(followupId, \'close\', payload)'));
  assert.ok(source.includes('const payload = noteCheck.note === null ? {} : { note: noteCheck.note };'));
  assert.ok(source.includes("const converted = setTimeInputToIsoUtc(setTimeValue);"));
  assert.ok(source.includes('if (!converted.ok) {'));
  assert.ok(source.includes('const check = validateSnoozeMinutes(snoozeMinutes);'));
  assert.ok(source.includes('const noteCheck = validateCloseNote(closeNote);'));
});

test('FollowupActions Record result controls appear only for callback+dialing and send outcome only with connected true', () => {
  const source = read(ACTIONS_PATH);
  const text = compact(source);
  assert.ok(text.includes('Connected'));
  assert.ok(text.includes('Not connected'));
  assert.ok(source.includes('aria-pressed={resultChoice === \'connected\'}'));
  assert.ok(source.includes('aria-pressed={resultChoice === \'not_connected\'}'));
  assert.ok(source.includes("{resultChoice === 'connected' ? ("));
  assert.ok(source.includes('CALL_OUTCOMES.map((outcome) => ('));
  assert.ok(source.includes('value={resultOutcome}'));
  assert.ok(source.includes("const connected = resultChoice === 'connected';"));
  assert.ok(source.includes('const extras = { connected };'));
  assert.ok(source.includes("if (connected && resultOutcome !== '') extras.outcome = resultOutcome;"));
  assert.ok(source.includes("if (resultNote.trim() !== '') extras.note = resultNote;"));
  assert.ok(source.includes("const body = buildFollowupCallBody(followupId, 'record_result', extras);"));
  assert.ok(source.includes("setResultOutcome('');"));
  // Outcome only included when connected is true; not-connected selection clears it and omits extras.outcome.
  assert.ok(!source.includes('outcome: resultOutcome'));
  assert.ok(source.includes('if (resultChoice !== \'connected\' && resultChoice !== \'not_connected\') return;'));
  assert.ok(text.includes(STAFF_RESULT_COPY));
  assert.ok(source.includes('Record result'));
  assert.ok(text.includes('Record callback result'));
});

test('FollowupActions shows manual-default notice via gate helper, reads only allowlisted gate settings and active profiles lazily', () => {
  const source = read(ACTIONS_PATH);
  assert.ok(source.includes('const [loadedSettings, setLoadedSettings] = useState(null);'));
  assert.ok(source.includes('const [loadedProfiles, setLoadedProfiles] = useState(null);'));
  assert.ok(source.includes('if (hasSettingsProp || !client) return undefined;'));
  assert.ok(source.includes('if (hasProfilesProp || !client) return undefined;'));
  assert.ok(source.includes('const gateSettings = hasSettingsProp ? settings : loadedSettings || {};'));
  assert.ok(source.includes('const profileSource = hasProfilesProp ? profiles : loadedProfiles;'));
  assert.ok(source.includes('profileSource.filter((row) => row && row.active === true)'));

  const settingsSelect = source.match(
    /\.from\('settings'\)\s*\.select\('([^']+)'\)\s*\.eq\('id', 1\)\s*\.maybeSingle\(\)/,
  );
  assert.ok(settingsSelect, 'lazy gate settings query should exist');
  assert.equal(
    settingsSelect[1],
    'callback_auto_enabled, callback_start, callback_end, callback_days, callback_max_attempts, callback_gap_minutes, callback_max_days_ahead',
  );
  for (const restricted of [
    'transfer_number',
    'transfer_start',
    'transfer_end',
    'transfer_days',
    'large_order_rule_confirmed',
  ]) {
    assert.ok(!settingsSelect[1].includes(restricted), `gate select must not include ${restricted}`);
  }

  const profilesSelect = source.match(
    /\.from\('profiles'\)\s*\.select\('([^']+)'\)\s*\.eq\('active', true\)/,
  );
  assert.ok(profilesSelect, 'lazy active profiles query should exist');
  assert.equal(profilesSelect[1], 'id, full_name, role, active');

  assert.ok(source.includes('{!gate.gateOpen ? ('));
  assert.ok(source.includes('notice notice-warn'));
  assert.ok(source.includes('{followupModeNote(gateSettings)}'));
  assert.ok(source.includes('!gate.gateOpen'));
  assert.ok(!source.includes('transfer_'));
});

test('FollowupActions stays free of direct writes, logging, storage, injection, Realtime and unsupported APIs', () => {
  const source = read(ACTIONS_PATH);
  for (const writeCall of ['.insert(', '.update(', '.delete(', '.upsert(', '.rpc(']) {
    assert.ok(!source.includes(writeCall), `component must not call ${writeCall}`);
  }
  for (const banned of [
    ...FORBIDDEN_BROWSER_TOKENS,
    'error.message',
    '.channel(',
    'postgres_changes',
    'NEXT_PUBLIC_',
    'useSearchParams',
    'Suspense',
    'fetch(',
    'window.',
    'document.',
    'eval(',
    'new Function',
  ]) {
    assert.ok(!source.includes(banned), `component must not include ${banned}`);
  }
  assert.ok(!/service_role/i.test(source));
  assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(source));
  assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(source));
  assert.ok(!/Bearer [A-Za-z0-9._~-]{10,}/.test(source));
  assert.ok(!source.includes('.from(\'followups\')'));
  assert.equal((source.match(/\.from\('/g) || []).length, 2);
  assert.ok(source.includes(".from('settings')"));
  assert.ok(source.includes(".from('profiles')"));
});

// ---------------------------------------------------------------------------
// Additive Today integration (Phase 5 contracts preserved)
// ---------------------------------------------------------------------------

test('Today page additively imports and renders FollowupActions on follow-up items with renamed callbacks', () => {
  const source = read(TODAY_PATH);
  assert.ok(source.includes("import FollowupActions from '../components/FollowupActions.jsx';"));
  assert.ok(source.includes('function FollowupItem({ item, client, profile, onChanged }) {'));
  assert.ok(source.includes('<FollowupActions'));
  assert.ok(source.includes('client={client}'));
  assert.ok(source.includes('profile={profile}'));
  assert.ok(source.includes('followup={item}'));
  assert.ok(source.includes('onChanged={onChanged}'));
  assert.ok(source.includes('onChanged={load}'));
  assert.ok(source.includes('function TodayItem({ sectionKey, item, view, client, profile, onChanged }) {'));
  assert.ok(source.includes('<FollowupItem item={item} client={client} profile={profile} onChanged={onChanged} />'));
  assert.ok(source.includes('function TodaySection({ section, view, client, profile, onChanged }) {'));
  assert.ok(source.includes('client={client}'));
  assert.ok(source.includes('onChanged={load}'));
  // FollowupActions is rendered inside FollowupItem for kind 'followup' items.
  assert.ok(source.includes("if (item.kind === 'followup') {"));
  assert.ok(source.includes('<FollowupActions'));
  assert.ok(source.includes('followup={item}'));
});

test('Today page preserves every Phase 5 read, select, paging, Realtime and view-model contract', () => {
  const source = read(TODAY_PATH);
  for (const needle of [
    "import { useDashboardSession } from '../lib/session-context.jsx';",
    "import { buildTodayViewModel } from '../lib/today.mjs';",
    "import { formatIst } from '../lib/ist.mjs';",
    "import { fetchAllRows } from '../lib/paging.mjs';",
    "import { useLiveRefresh } from '../lib/use-live-refresh.mjs';",
    ".from('tickets')",
    ".from('v_calls_masked')",
    ".from('v_followups_masked')",
    "client.from('v_wallet')",
    "client.from('settings')",
    ".select('id, contact_id, ticket_id, kind, status, mode, requested_text, due_at, created_at')",
    ".from('settings').select('sla_hours, low_balance_amount').eq('id', 1).maybeSingle()",
    ".in('status', ['open', 'in_progress', 'waiting_customer'])",
    ".in('kind', ['callback', 'missed_call'])",
    ".in('status', ['scheduled', 'needs_review'])",
    "useLiveRefresh(client, ['calls', 'tickets', 'followups', 'wallet_entries'], load)",
    'buildTodayViewModel(',
    '{ now: new Date() }',
    'view.sections.map(',
    'const loadedRef = useRef(false);',
    'loadedRef.current = true;',
    'const initial = !loadedRef.current;',
    'setLoading(true);',
    'Loading Today…',
    'role="status"',
    'aria-live="polite"',
    'role="alert"',
    'Retry',
    'onClick={() => load()}',
    'Could not load Today. Please try again.',
    'Nothing here right now.',
    'Low balance:',
    'is at or below the alert threshold',
    'Number.isFinite(view.balance)',
    'view.balance <= view.lowBalanceThreshold',
    'view.slaConfigured && item.due_at',
    'view.slaConfigured && item.due_at && item.overdue',
    'Times shown in IST',
    'Wallet balance',
    'SECTION_DESCRIPTIONS',
    '/call?id=',
    '/contacts?id=',
    'href="/tickets"',
    'TRANSFER_REASON_LABELS',
    'marked_not_answered',
    'rerang_within_30m',
    'Abandoned call',
    'Missed call',
    'No time set',
    'Auto',
    'Manual',
    'aria-labelledby={`today-${section.key}`}',
    'id={`today-${section.key}`}',
    'className="section-title"',
    'className="count-badge"',
    'className="today-list"',
    'className="today-item"',
    'className="clip-2"',
    '<h1>Today</h1>',
    '<h2 ',
    'type="button"',
    "new Intl.NumberFormat('en-IN')",
  ]) {
    assert.ok(source.includes(needle), `Today should preserve ${needle}`);
  }
  assert.equal((source.match(/setLoading\(true\)/g) || []).length, 1);
  assert.ok(source.includes('useDashboardSession'));
  assert.ok(source.includes('buildTodayViewModel'));
});

test('Today page keeps Phase 5 forbidden-token hygiene and never handles phone/contacts/sorting inline', () => {
  const source = read(TODAY_PATH);
  assert.ok(!source.includes(".from('calls')"));
  assert.ok(!source.includes(".from('followups')"));
  assert.ok(!source.includes(".from('contacts')"));
  assert.ok(!source.includes('phone'), 'Today must not contain phone tokens');
  assert.ok(!source.includes('.sort('), 'Today must not re-sort inline');
  assert.ok(!source.includes('.reverse('), 'Today must not reorder inline');
  assert.ok(!source.includes('error.message'));
  assert.ok(!source.includes('.channel('));
  assert.ok(!source.includes('postgres_changes'));
  assert.ok(!source.includes('payload'));
  assert.ok(!source.includes('transcript'));
  assert.ok(!source.includes('variables'));
  for (const writeCall of ['.insert(', '.update(', '.delete(', '.upsert(', '.rpc(']) {
    assert.ok(!source.includes(writeCall), `Today must not call ${writeCall}`);
  }
  for (const banned of FORBIDDEN_BROWSER_TOKENS) {
    assert.ok(!source.includes(banned), `Today must not include ${banned}`);
  }
  assert.ok(source.includes('useLiveRefresh('));
});

// ---------------------------------------------------------------------------
// Additive Follow-ups navigation in layout.jsx
// ---------------------------------------------------------------------------

test('layout adds Follow-ups nav item and icon additively while preserving all Phase 5/6 links', () => {
  const source = read(LAYOUT_PATH);
  assert.ok(source.includes("{ href: '/followups', label: 'Follow-ups' }"));
  assert.ok(source.includes("'follow-ups': ("));
  assert.ok(source.includes('ICON_PATHS[name] || ICON_PATHS.today'));
  assert.ok(source.includes('<NavIcon name={item.label.toLowerCase()} />'));
  assert.ok(!source.includes('<img'), 'icons must stay inline SVG');

  const navBlock = source.match(/const NAV_ITEMS = \[([\s\S]*?)\];/);
  assert.ok(navBlock, 'NAV_ITEMS should exist');
  for (const [href, label] of [
    ['/', 'Today'],
    ['/calls', 'Calls'],
    ['/contacts', 'Contacts'],
    ['/tickets', 'Tickets'],
    ['/followups', 'Follow-ups'],
    ['/catalog', 'Catalog'],
    ['/branches', 'Branches'],
    ['/staff-hours', 'Staff & hours'],
    ['/agent', 'Agent'],
  ]) {
    assert.ok(source.includes(`{ href: '${href}', label: '${label}' }`), `nav item ${href}`);
    assert.ok(navBlock[1].includes(`href: '${href}'`), `NAV_ITEMS should include ${href}`);
  }
  // Follow-ups is placed after Tickets and before Catalog.
  assert.ok(navBlock[1].indexOf("'/tickets'") < navBlock[1].indexOf("'/followups'"));
  assert.ok(navBlock[1].indexOf("'/followups'") < navBlock[1].indexOf("'/catalog'"));
  assert.ok(!navBlock[1].includes("'/publish'"));
  assert.ok(!navBlock[1].includes("'/settings'"));

  const managerBlock = source.match(/const MANAGER_NAV_ITEMS = \[([\s\S]*?)\];/);
  assert.ok(managerBlock);
  assert.ok(managerBlock[1].includes("{ href: '/publish', label: 'Publish' }"));
  assert.ok(managerBlock[1].includes("{ href: '/settings', label: 'Settings' }"));
  assert.match(
    source,
    /const navItems = isManagerOrAdmin\(role\)\s*\?\s*\[\.\.\.NAV_ITEMS,\s*\.\.\.MANAGER_NAV_ITEMS\]\s*:\s*NAV_ITEMS;/,
  );
  assert.ok(source.includes("const MOBILE_NAV_HREFS = ['/', '/calls', '/contacts', '/tickets'];"));
  assert.ok(source.includes('{mobileNavItems.map((item) => {'));
});

test('layout preserves the Phase 5/6 shell, session gate, role badge, IST note, sign out and static safety', () => {
  const source = read(LAYOUT_PATH);
  for (const needle of [
    "'use client'",
    'DashboardSessionProvider',
    'useDashboardSession',
    'isManagerOrAdmin',
    'AI Inbound Call Dashboard',
    'Inbound operations',
    'brand-lockup',
    'app-sidebar',
    'app-topbar',
    'mobile-bottom-nav',
    'primary-navigation',
    'Signed in as',
    'Times shown in IST',
    'Sign out',
    'Checking session',
    "status !== 'active'",
    'role="status"',
    'aria-live="polite"',
    'nav-link-active',
    "role === 'viewer' ? 'Viewer · read-only' : role",
    'usePathname',
    'useRouter',
    'if (onLoginRoute) {',
    'const handleSignOut = async () => {',
    'await signOut();',
    "router.replace('/login');",
    'function isActivePath(',
    'onClick={() => setMenuOpen(false)}',
    'onClick={() => setMenuOpen(true)}',
    'aria-controls="primary-navigation"',
    'aria-expanded={menuOpen}',
  ]) {
    assert.ok(source.includes(needle), `layout should preserve ${needle}`);
  }
  assert.ok(!source.includes('@supabase'));
  assert.ok(!source.includes('process.env'));
  assert.ok(!source.includes('console.'));
  assert.ok(!source.includes('localStorage'));
  assert.ok(!source.includes('sessionStorage'));
  assert.ok(!source.includes('dangerouslySetInnerHTML'));
  assert.ok(!source.includes('next/image'));
  assert.ok(!source.includes("'use server'"));
  assert.ok(!/\bcookies\s*\(/.test(source));
  assert.ok(!/service_role/i.test(source));
  assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(source));
  assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(source));
  assert.ok(!/Bearer [A-Za-z0-9._~-]{10,}/.test(source));
});

test('package.json keeps exactly the four pinned dependencies and no dev dependencies', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.deepEqual(pkg.dependencies, {
    '@supabase/supabase-js': '2.120.1',
    next: '16.5.3',
    react: '19.3.1',
    'react-dom': '19.3.1',
  });
  assert.equal(pkg.devDependencies, undefined);
  assert.equal(pkg.optionalDependencies, undefined);
  assert.equal(pkg.peerDependencies, undefined);
});

// Task 3 extends this file with /followups page static assertions.

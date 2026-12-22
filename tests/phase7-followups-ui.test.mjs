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
    'No callbacks due',
    'No visits planned',
    'No conversations yet',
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
    '>Overview</h1>',
    '>Welcome to CallDesk</h1>',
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
  assert.ok(!source.includes('Manual tasks · no auto-dial'), 'Today KPI meta must not always claim manual/no auto-dial');
  assert.ok(source.includes("meta: 'Scheduled callbacks due'"), 'Today KPI meta uses neutral honest wording');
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
  assert.ok(source.includes("const MOBILE_NAV_HREFS = ['/', '/calls', '/tickets', '/followups'];"));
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

// ---------------------------------------------------------------------------
// /followups screen page contract
// ---------------------------------------------------------------------------

test('/followups page is a static-compatible client route with role helpers and no unsupported Next APIs', () => {
  assert.ok(exists(FOLLOWUPS_PATH), 'follow-ups page must exist');
  const source = read(FOLLOWUPS_PATH);
  assert.ok(source.startsWith("'use client';"));
  for (const needle of [
    'export default function FollowupsPage()',
    'useDashboardSession',
    'useCallback',
    'useEffect',
    'useRef',
    'useState',
    "import Link from 'next/link'",
    "from '../../lib/session-context.jsx'",
    "from '../../lib/edge-client.mjs'",
    "from '../../lib/ist.mjs'",
    "from '../../lib/paging.mjs'",
    "from '../../lib/use-live-refresh.mjs'",
    "import FollowupActions from '../../components/FollowupActions.jsx'",
    "from '../../lib/followups.mjs'",
    'canActOnFollowups(profile?.role)',
    'canManageTransferSettings(profile?.role)',
    'isViewerReadOnly(profile?.role)',
    'const canAct = canActOnFollowups(profile?.role);',
    'const canManageTransfers = canManageTransferSettings(profile?.role);',
    'const viewerReadOnly = isViewerReadOnly(profile?.role);',
    "if (status !== 'active') {",
    'Checking session…',
    'Times shown in IST',
    '<h1>Follow-ups</h1>',
    'Callbacks, messages and missed calls. Work each follow-up or let automatic callbacks run',
    'only when the gate is complete.',
    'Viewer · read-only',
    'Viewer read-only:',
    'Viewer read-only: phone numbers are masked by the database views and action controls',
  ]) {
    assert.ok(source.includes(needle), `page should include ${needle}`);
  }
  for (const unsupported of [
    'useSearchParams',
    'searchParams',
    'Suspense',
    'next/image',
    "'use server'",
    'cookies(',
    'headers(',
    'revalidate',
    'generateStaticParams',
    '@supabase/supabase-js',
    'next/navigation',
  ]) {
    assert.ok(!source.includes(unsupported), `page must not include ${unsupported}`);
  }
  // Helper functions are imported and used directly; no inline duplicate gate/mode/body logic.
  for (const symbol of [
    'FOLLOWUP_KINDS',
    'FOLLOWUP_STATUSES',
    'FOLLOWUP_KIND_LABELS',
    'FOLLOWUP_STATUS_LABELS',
    'FOLLOWUP_MODE_LABELS',
    'DEFAULT_FOLLOWUP_FILTERS',
    'callbackGateStatus(settings)',
    'followupModeNote(settings)',
    'effectiveModeLabel({ mode: row.mode }, settings)',
    'buildFollowupsViewModel(',
    'validateTransferSettingsForm(transferForm, currentTransfer)',
    'buildTransferSettingsBody(validated.patch)',
    'mapFollowupActionError(code)',
  ]) {
    assert.ok(source.includes(symbol), `page should use ${symbol}`);
  }
});

test('/followups page reads only allowlisted masked views, profiles and base settings, plus admin/manager gated transfer view', () => {
  const source = read(FOLLOWUPS_PATH);
  const followupsSelect = source.match(
    /\.from\('v_followups_masked'\)\s*\.select\(\s*'([^']+)',?\s*\)/,
  );
  assert.ok(followupsSelect, 'v_followups_masked select should exist');
  const followupColumns = followupsSelect[1]
    .split(',')
    .map((column) => column.trim())
    .filter(Boolean);
  assert.deepEqual([...followupColumns].sort(), [
    'id',
    'contact_id',
    'ticket_id',
    'kind',
    'status',
    'mode',
    'phone_e164',
    'requested_text',
    'due_at',
    'requested_due_at',
    'adjusted',
    'needs_review',
    'attempts',
    'source_call_id',
    'done_call_id',
    'assigned_to',
    'note',
    'created_at',
    'updated_at',
    'auto_prepared_at',
    'last_attempt_id',
    'last_attempt_at',
    'last_error_code',
    'result_outcome',
  ].sort());
  assert.ok(followupColumns.includes('result_outcome'));

  const contactsSelect = source.match(
    /\.from\('v_contacts_masked'\)\s*\.select\('([^']+)'\)/,
  );
  assert.ok(contactsSelect);
  assert.equal(contactsSelect[1], 'id, name, phone_e164');

  const profilesSelect = source.match(/\.from\('profiles'\)\s*\.select\('([^']+)'\)/);
  assert.ok(profilesSelect);
  assert.equal(profilesSelect[1], 'id, full_name, role, active');

  const baseSettingsSelect = source.match(
    /\.from\('settings'\)\s*\.select\(\s*'([^']+)',?\s*\)\s*\.eq\('id', 1\)\s*\.maybeSingle\(\)/,
  );
  assert.ok(baseSettingsSelect, 'base settings select should exist');
  assert.equal(
    baseSettingsSelect[1],
    'callback_auto_enabled, callback_start, callback_end, callback_days, callback_max_attempts, callback_gap_minutes, callback_max_days_ahead, transfer_enabled',
  );
  for (const restricted of [
    'transfer_number',
    'transfer_start',
    'transfer_end',
    'transfer_days',
    'large_order_rule_confirmed',
  ]) {
    assert.ok(
      !baseSettingsSelect[1].includes(restricted),
      `base settings select must exclude restricted column ${restricted}`,
    );
  }

  const transferSelect = source.match(
    /canManageTransferSettings\(profile\?\.role\)\s*\?\s*client\s*\.from\('v_transfer_settings_admin'\)\s*\.select\(\s*'([^']+)',?\s*\)\s*\.eq\('id', 1\)\s*\.maybeSingle\(\)/,
  );
  assert.ok(
    transferSelect,
    'v_transfer_settings_admin must be queried only in a canManageTransferSettings(profile?.role) branch',
  );
  assert.equal(
    transferSelect[1],
    'transfer_enabled, transfer_number, transfer_start, transfer_end, transfer_days, large_order_rule_confirmed',
  );
  assert.equal((source.match(/\.from\('v_transfer_settings_admin'\)/g) || []).length, 1);
  assert.ok(
    source.indexOf("canManageTransferSettings(profile?.role)\n            ? client") <
      source.indexOf(".from('v_transfer_settings_admin')"),
    'role guard must precede the transfer admin view query',
  );
  assert.ok(source.includes('Promise.resolve({ data: null, error: null })'));

  // Never read the base followups table or write directly from the page.
  assert.ok(!source.includes(".from('followups')"));
  assert.ok(!source.includes(".from('calls')"));
  assert.ok(!source.includes(".from('contacts')"));
  assert.equal((source.match(/\.from\('v_followups_masked'\)/g) || []).length, 1);
  assert.equal((source.match(/\.from\('v_contacts_masked'\)/g) || []).length, 1);
  assert.equal((source.match(/\.from\('settings'\)/g) || []).length, 1);
  assert.ok(source.includes('fetchAllRows(() =>'));
  assert.equal((source.match(/fetchAllRows\(/g) || []).length, 3);
});

test('/followups page renders honest gate notices, manual-default wording, missing fields and role-gated settings link', () => {
  const source = read(FOLLOWUPS_PATH);
  const text = compact(source);
  assert.ok(source.includes('const gate = callbackGateStatus(settings);'));
  assert.ok(source.includes('const modeNote = followupModeNote(settings);'));
  assert.ok(source.includes("className={gate.gateOpen ? 'notice stack' : 'notice notice-warn stack'}"));
  assert.ok(source.includes('{gate.label}'));
  assert.ok(text.includes(MANUAL_DEFAULT_COPY));
  assert.ok(source.includes('Missing or invalid gate fields: {gate.missingFields.join(\', \')}'));
  assert.ok(source.includes('gate.missingFields.length > 0'));
  assert.ok(source.includes('Configured callback window:'));
  assert.ok(source.includes('settings.callback_start'));
  assert.ok(source.includes('settings.callback_end'));
  assert.ok(source.includes('{gate.gateOpen ? ('));
  assert.ok(source.includes('{modeNote}'));
  assert.ok(source.includes('{followupModeNote(settings)}') || source.includes('followupModeNote(settings)'));

  // Settings link only for admin/manager; agent/viewer get plain text without a hidden route link.
  assert.ok(
    source.includes(
      '{canManageTransfers ? (\n          <p className="small">\n            <Link href="/settings">Callback rules are managed in Settings</Link>',
    ),
  );
  assert.ok(
    text.includes(
      '<p className="small muted">Callback rules are managed by admins and managers.</p>',
    ),
  );

  // Transfers status note for every active role with honesty about destination/rota/never-transfer.
  assert.ok(source.includes("Transfers are {settings?.transfer_enabled === true ? 'on' : 'off'}"));
  for (const phrase of [
    'Transfers need a',
    'destination number, transfer hours/days and someone available',
    'with the start hook in',
    'full mode the rota picks the destination',
    'Price, address, estimate and visit callers are',
    'never transferred',
  ]) {
    assert.ok(text.includes(phrase), `transfer status note should include ${phrase}`);
  }
});

test('/followups page renders filters, KPI cards and all list fields/links per the screen contract', () => {
  const source = read(FOLLOWUPS_PATH);
  const text = compact(source);
  for (const needle of [
    'aria-labelledby="followups-filters-heading"',
    'id="followups-filters-heading"',
    'htmlFor="followups-filter-kind"',
    'id="followups-filter-kind"',
    'htmlFor="followups-filter-status"',
    'id="followups-filter-status"',
    'htmlFor="followups-filter-mode"',
    'id="followups-filter-mode"',
    'value={filters.kind}',
    'value={filters.status}',
    'value={filters.mode}',
    'FOLLOWUP_KINDS.map',
    'FOLLOWUP_STATUSES.map',
    '<option value="open">Open</option>',
    '<option value="all">All</option>',
    'FOLLOWUP_MODE_LABELS.manual',
    'FOLLOWUP_MODE_LABELS.auto',
    'className="btn btn-secondary" onClick={() => load()}',
    'Refresh',
    'className="kpi-grid"',
    'className="stat-card"',
    "key: 'callbacks'",
    "key: 'messages'",
    "key: 'missed'",
    "key: 'overdue'",
    "key: 'no_time'",
    "key: 'auto_effective'",
    'Open callbacks',
    'Open messages',
    'Missed calls',
    'Overdue',
    'Needs a time',
    'Auto-effective',
    'view.counts[stat.key]',
    'className={row.overdue ? \'card queue-card queue-card--danger\' : \'card queue-card\'}',
    'FOLLOWUP_KIND_LABELS[row.kind]',
    'FOLLOWUP_STATUS_LABELS[row.status]',
    'effectiveModeLabel({ mode: row.mode }, settings)',
    'Overdue</span>',
    'Adjusted</span>',
    'row.adjusted && row.requested_due_at',
    'Requested for {formatIst(row.requested_due_at)}',
    'row.due_label === null',
    'No time set',
    'Due {formatIst(row.due_at)}',
    'Caller asked for:',
    'row.requested_text',
    'No request text',
    'Attempts: {row.attempts}',
    "row.assignee_name || 'Unassigned'",
    'row.result_outcome',
    'Callback result: {row.result_outcome}',
    'row.note',
    'Note: {row.note}',
    'href={`/contacts?id=${row.contact_id}`}',
    'row.contact_name',
    'row.phone_e164',
    'className="mono"',
    '<Link href="/tickets">Ticket</Link>',
    'href={`/call?id=${row.source_call_id}`}',
    'Source call',
    'href={`/call?id=${row.done_call_id}`}',
    'Done call',
    'Nothing waiting right now.',
    'No follow-ups match these filters.',
    'isDefaultFilters',
  ]) {
    assert.ok(source.includes(needle), `page list/filters should include ${needle}`);
  }

  // Shared FollowupActions is rendered only for admin/manager/agent with preloaded props and reload.
  assert.ok(source.includes('{canAct ? ('));
  assert.ok(source.includes('<FollowupActions'));
  assert.ok(source.includes('settings={settings}'));
  assert.ok(source.includes('profiles={profilesList}'));
  assert.ok(source.includes('followup={row}'));
  assert.ok(source.includes('onChanged={load}'));
  assert.equal((source.match(/<FollowupActions/g) || []).length, 1);

  // Empty state text and role-gated action component reference.
  assert.ok(text.includes('No follow-ups match these filters.'));
  assert.ok(text.includes('Nothing waiting right now.'));
  assert.ok(source.includes('canActOnFollowups'));
});

test('/followups page implements loading, error/Retry, Realtime refresh, accessibility and IST labels', () => {
  const source = read(FOLLOWUPS_PATH);
  for (const needle of [
    "Loading follow-ups…",
    'role="status"',
    'aria-live="polite"',
    'role="alert"',
    'notice-error',
    'notice-ok',
    'Retry',
    'onClick={() => load()}',
    'Could not load follow-ups. Try again.',
    "useLiveRefresh(client, ['followups'], load)",
    'requestSeqRef',
    'loadedRef',
    'const initial = !loadedRef.current;',
    'setLoading(true);',
    'loadedRef.current = true;',
    'formatIst(',
    'Times shown in IST',
    'aria-labelledby="followups-gate-heading"',
    'aria-labelledby="followups-list-heading"',
    'aria-labelledby="followups-transfer-heading"',
    'aria-label="Follow-ups summary"',
    'type="button"',
    'type="submit"',
    'noValidate',
    'role="group"',
  ]) {
    assert.ok(source.includes(needle), `page states/a11y should include ${needle}`);
  }
  assert.ok(!source.includes('live updates'), 'must not claim viewer live updates');
  assert.ok(!source.includes('.channel('));
  assert.ok(!source.includes('postgres_changes'));
  assert.ok(!source.includes('toLocaleString('));
  assert.ok(!source.includes('toLocaleDateString('));
  assert.ok(!source.includes('Intl.DateTimeFormat'));
  assert.ok(!source.includes('error.message'));
});

test('/followups page reuses Harbour classes and tokens for the screen, notices, KPIs and cards', () => {
  const page = read(FOLLOWUPS_PATH);
  const actions = read(ACTIONS_PATH);
  const combined = `${page}\n${actions}`;
  for (const cls of [
    'className="page"',
    'className="page-head"',
    'className="page-head-row"',
    'className="page-subtitle"',
    'className="card',
    'className="card-head"',
    'className="notice',
    'notice-warn',
    'notice-error',
    'notice-ok',
    'queue-card',
    'kpi-grid',
    'stat-card',
    'stat-card-label',
    'stat-card-value',
    'stat-card-meta',
    'className="pill',
    'className="btn',
    'btn-primary',
    'btn-secondary',
    'className="input"',
    'className="select"',
    'className="textarea"',
    'className="field"',
    'className="label"',
    'className="row',
    'className="stack"',
    'className="inline-actions"',
    'className="muted',
    'className="small"',
    'className="mono"',
    'stat-card-value numeric',
    'role-badge',
  ]) {
    assert.ok(combined.includes(cls), `UI should reuse Harbour class ${cls}`);
  }
  for (const cssToken of ['--primary', '.queue-card', '.kpi-grid', '.stat-card', '.notice-warn']) {
    assert.ok(read('src/app/globals.css').includes(cssToken), `globals.css should keep ${cssToken}`);
  }
  assert.ok(!page.includes('https://'), 'no external URLs in page');
  assert.ok(!page.includes('<style'));
});

test('/followups page admin/manager transfer panel uses gated view fields, validates and invokes transfer-settings-update once', () => {
  const source = read(FOLLOWUPS_PATH);
  const text = compact(source);
  assert.ok(source.includes('{canManageTransfers ? ('));
  assert.ok(source.includes('id="followups-transfer-panel"'));
  assert.ok(source.includes('onSubmit={handleTransferSave}'));
  assert.ok(source.includes('const handleTransferSave = async (event) => {'));
  assert.ok(source.includes('if (transferSaving) return;'));
  assert.ok(source.includes("if (!client || !canManageTransferSettings(profile?.role)) return;"));
  assert.ok(source.includes('validateTransferSettingsForm(transferForm, currentTransfer)'));
  assert.ok(source.includes('buildTransferSettingsBody(validated.patch)'));
  assert.ok(source.includes('if (!validated || validated.ok !== true) {'));
  assert.ok(source.includes('setTransferError(mapFollowupActionError(code));'));
  assert.ok(source.includes('if (!body) {'));
  assert.ok(source.includes('const result = await invokeDashboardFunction(client, \'transfer-settings-update\', body);'));
  assert.equal((source.match(/'transfer-settings-update'/g) || []).length, 1);
  assert.equal((source.match(/invokeDashboardFunction\(/g) || []).length, 1);
  assert.ok(
    source.indexOf('validateTransferSettingsForm(transferForm, currentTransfer)') <
      source.indexOf("invokeDashboardFunction(client, 'transfer-settings-update', body)"),
    'validation must run before invoke',
  );
  assert.ok(source.includes('setTransferSaving(true);'));
  assert.ok(source.includes('setTransferSaving(false);'));
  assert.ok(source.includes('disabled={transferSaving}'));
  assert.ok(source.includes('<p className="notice notice-error" role="alert">'));
  assert.ok(source.includes('<p className="notice notice-ok" role="status">'));
  assert.ok(text.includes('Transfer settings saved. Changes apply to new calls and the next knowledge publish.'));
  assert.ok(source.includes('await load();'));
  assert.ok(!source.includes("'settings-update'"), 'page must not edit callback rules');

  for (const needle of [
    'id="followups-transfer-enabled"',
    'htmlFor="followups-transfer-enabled"',
    'id="followups-transfer-number"',
    'htmlFor="followups-transfer-number"',
    'Destination number (E.164)',
    'type="time"',
    'id="followups-transfer-start"',
    'htmlFor="followups-transfer-start"',
    'Transfer start (IST)',
    'id="followups-transfer-end"',
    'htmlFor="followups-transfer-end"',
    'Transfer end (IST)',
    'TRANSFER_DAY_LABELS',
    "'Sun'",
    "'Sat'",
    'followups-transfer-day-${dayIndex}',
    'toggleTransferDay',
    'id="followups-large-order-confirmed"',
    'htmlFor="followups-large-order-confirmed"',
    'large_order_rule_confirmed',
    'Enable transfers',
    'Default off',
    'href="/staff-hours"',
    'Staff &amp; hours',
    'Rota and who a transfer would go to now are managed in Staff &amp; hours.',
    'transferFormFromRow',
    'transferForm.transfer_number',
    'transferForm.transfer_start',
    'transferForm.transfer_end',
    'checked={transferForm.transfer_enabled}',
    'checked={transferForm.large_order_rule_confirmed}',
  ]) {
    assert.ok(source.includes(needle), `transfer panel should include ${needle}`);
  }

  for (const phrase of [
    'Transfers stay off until the client supplies a destination number and hours.',
    'Hook-off transfers use one fixed destination',
    'knowledge text states',
    'suggested hours at the next publish',
    'With the start hook in full mode the rota',
    'Outside hours or when no number',
    'creates a ticket and promises no time',
    'Price, address, estimate and visit callers are never transferred.',
    'Changes apply',
    'and are logged.',
    'Default off. Enabling requires a destination number, transfer start/end times',
    'at least one day; the server re-validates and refuses an incomplete',
    'Gates large or contractor order transfers per the transfer table.',
    'does not edit callback rules or claim a provider-level transfer',
  ]) {
    assert.ok(text.includes(phrase), `transfer panel copy should include ${phrase}`);
  }
  assert.ok(!text.includes('verified'), 'no fabricated verified provider transfer result claim');
  // Only admin/manager view data feeds the panel (base settings never carries restricted fields).
  assert.ok(source.includes('transferFormFromRow(transferRow)'));
  assert.ok(!source.includes('transfer_number') || source.indexOf("from('v_transfer_settings_admin')") < source.indexOf('transferFormFromRow(transferRow)'));
});

test('/followups page preserves unsaved transfer form edits across follow-up-only refreshes and saves', () => {
  const source = read(FOLLOWUPS_PATH);
  assert.ok(source.includes('const transferDirtyRef = useRef(false);'));
  assert.ok(source.includes('const transferSeedRoleRef = useRef(null);'));
  assert.ok(source.includes('const transferSeedRequestedRef = useRef(false);'));
  assert.ok(source.includes('const updateTransferForm = (updater) => {'));
  assert.ok(source.includes('transferDirtyRef.current = true;'));
  assert.ok(source.includes('const shouldSeedTransfer ='));
  assert.ok(source.includes('transferSeedRoleRef.current !== roleKey'));
  assert.ok(source.includes('transferSeedRequestedRef.current === true'));
  assert.ok(source.includes('if (shouldSeedTransfer) {'));
  const seedIndex = source.indexOf('if (shouldSeedTransfer) {');
  const seedSetIndex = source.indexOf('setTransferForm(transferFormFromRow(transferRow));');
  assert.ok(seedIndex >= 0 && seedSetIndex > seedIndex, 'transfer form seeding must be gated');
  assert.ok(source.includes('transferSeedRequestedRef.current = true;'));
  assert.ok(
    source.indexOf('transferSeedRequestedRef.current = true;') <
      source.indexOf('await load();'),
    'successful save requests a seed before reloading',
  );
  assert.ok(source.includes("useLiveRefresh(client, ['followups'], load)"));
  assert.ok(source.includes('onClick={() => load()}'));
  assert.ok(source.includes('onChanged={load}'));
  assert.ok(!source.includes('setTransferForm((current)'), 'edits must go through dirty tracking');
  assert.equal((source.match(/updateTransferForm\(/g) || []).length, 6, 'six transfer field handlers mark dirty');
  assert.equal((source.match(/setTransferForm\(/g) || []).length, 2, 'only the dirty helper and gated seed set the form');
});

test('/followups page preserves full transfer times without silent truncation', () => {
  const source = read(FOLLOWUPS_PATH);
  assert.ok(!source.includes('.slice(0, 5)'));
  assert.ok(!source.includes('transfer_start.slice'));
  assert.ok(!source.includes('transfer_end.slice'));
  assert.ok(source.includes('step="1"'));
  assert.ok(source.includes('transferFormFromRow'));
  assert.ok(source.includes("from '../../lib/followups.mjs'"));
});

test('/followups page keeps hygiene: no direct writes, logging, storage, injection, secrets, env, image or new dependencies', () => {
  const source = read(FOLLOWUPS_PATH);
  for (const writeCall of ['.insert(', '.update(', '.delete(', '.upsert(', '.rpc(']) {
    assert.ok(!source.includes(writeCall), `page must not call ${writeCall}`);
  }
  for (const banned of [
    ...FORBIDDEN_BROWSER_TOKENS,
    'error.message',
    'NEXT_PUBLIC_',
    'fetch(',
    'window.',
    'document.',
    'eval(',
    'new Function',
    'data:text/html',
    'action=',
    'service_role',
    'sk_',
    'whsec_',
  ]) {
    assert.ok(!source.includes(banned), `page must not include ${banned}`);
  }
  assert.ok(!/service_role/i.test(source));
  assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(source));
  assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(source));
  assert.ok(!/Bearer [A-Za-z0-9._~-]{10,}/.test(source));
  assert.ok(!/\bimport\s+Image\b/.test(source));
  assert.ok(!source.includes('Sarvam') && !source.includes('sarvam'));

  // Page-level direct invoke is only transfer-settings-update; row actions belong to FollowupActions.
  assert.equal((source.match(/invokeDashboardFunction\(client,/g) || []).length, 1);
  assert.ok(source.includes("invokeDashboardFunction(client, 'transfer-settings-update', body)"));

  const pkg = JSON.parse(read('package.json'));
  assert.deepEqual(pkg.dependencies, {
    '@supabase/supabase-js': '2.120.1',
    next: '16.5.3',
    react: '19.3.1',
    'react-dom': '19.3.1',
  });
  assert.equal(pkg.devDependencies, undefined);
});

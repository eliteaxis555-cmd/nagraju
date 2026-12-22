// Zero-dependency static UI/contract tests for Phase 8 Plan 08-08.
// Run with: node --test tests/phase8-credit-ui.test.mjs
// Only Node builtins plus static source reads; no network, database, env-file
// reads or installed packages are required.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');
const exists = (rel) => existsSync(path.join(root, rel));
const compact = (source) => source.replace(/\s+/g, ' ');

const LAYOUT_PATH = 'src/app/layout.jsx';
const CREDIT_PATH = 'src/app/credit/page.jsx';
const CSS_PATH = 'src/styles/phase8.css';
const GLOBALS_PATH = 'src/app/globals.css';
const NEXT_CONFIG_PATH = 'next.config.mjs';
const PACKAGE_PATH = 'package.json';

const BASE_NAV_ITEMS = [
  ['/', 'Today'],
  ['/calls', 'Calls'],
  ['/contacts', 'Contacts'],
  ['/tickets', 'Tickets'],
  ['/followups', 'Follow-ups'],
  ['/catalog', 'Catalog'],
  ['/branches', 'Branches'],
  ['/staff-hours', 'Staff & hours'],
  ['/agent', 'Agent'],
  ['/reports', 'Reports'],
  ['/credit', 'Credit'],
];

const FORBIDDEN_BROWSER_TOKENS = [
  "'use server'",
  'cookies(',
  'headers(',
  'next/image',
  'next/navigation',
  'useSearchParams',
  'searchParams',
  'Suspense',
  'generateStaticParams',
  'revalidate',
  '@supabase/supabase-js',
  'process.env',
  'console.',
  'localStorage',
  'sessionStorage',
  'dangerouslySetInnerHTML',
  'error.message',
  'window.confirm',
  'fetch(',
  '.insert(',
  '.update(',
  '.delete(',
  '.upsert(',
  '.rpc(',
  "select('*')",
  '<img',
  'eval(',
  'new Function',
  'service_role',
  'NEXT_PUBLIC_',
  'data:text/html',
];

const ADMIN_AGENT_MANAGER_VIEWER = ['admin', 'manager', 'agent', 'viewer'];

// ---------------------------------------------------------------------------
// Additive layout navigation and shell preservation
// ---------------------------------------------------------------------------

test('layout adds Reports and Credit after Agent with inline icons and imports phase8.css additively', () => {
  assert.ok(exists(LAYOUT_PATH));
  assert.ok(exists(CREDIT_PATH));
  assert.ok(exists(CSS_PATH));
  const layout = read(LAYOUT_PATH);

  assert.ok(layout.includes("import '../styles/phase8.css';"));
  assert.ok(layout.includes("import './globals.css';"));

  const navBlock = layout.match(/const NAV_ITEMS = \[([\s\S]*?)\];/);
  assert.ok(navBlock, 'NAV_ITEMS block must exist');
  let previousIndex = -1;
  for (const [href, label] of BASE_NAV_ITEMS) {
    const item = `{ href: '${href}', label: '${label}' }`;
    assert.ok(layout.includes(item), `base nav item must exist: ${href} ${label}`);
    const index = navBlock[1].indexOf(`href: '${href}'`);
    assert.ok(index > previousIndex, `NAV_ITEMS order must preserve ${href} after previous item`);
    previousIndex = index;
  }
  // Phase 7 additive Follow-ups must be present before Phase 8 execution.
  assert.ok(navBlock[1].includes("href: '/followups'"));
  assert.ok(navBlock[1].indexOf("'/agent'") < navBlock[1].indexOf("'/reports'"));
  assert.ok(navBlock[1].indexOf("'/reports'") < navBlock[1].indexOf("'/credit'"));

  // Manager-only entries, mobile nav and shell behavior are unchanged.
  const managerBlock = layout.match(/const MANAGER_NAV_ITEMS = \[([\s\S]*?)\];/);
  assert.ok(managerBlock);
  assert.ok(managerBlock[1].includes("{ href: '/publish', label: 'Publish' }"));
  assert.ok(managerBlock[1].includes("{ href: '/settings', label: 'Settings' }"));
  assert.ok(layout.includes("const MOBILE_NAV_HREFS = ['/', '/calls', '/tickets', '/followups'];"));
  assert.match(
    layout,
    /const navItems = isManagerOrAdmin\(role\)\s*\?\s*\[\.\.\.NAV_ITEMS,\s*\.\.\.MANAGER_NAV_ITEMS\]\s*:\s*NAV_ITEMS;/,
  );
  for (const needle of [
    'function isActivePath(currentPath, href)',
    'const pageTitle = navItems.find((item) => isActivePath(currentPath, item.href))?.label ||',
    'const role = (profile && profile.role) ||',
    'role === \'viewer\' ? \'Viewer · read-only\' : role',
    'Times shown in IST',
    'Signed in as',
    'Sign out',
    'Checking session',
    'status !== \'active\'',
    'if (onLoginRoute) {',
    'const handleSignOut = async () => {',
    'await signOut();',
    "router.replace('/login');",
    'DashboardSessionProvider',
    'useDashboardSession',
    'AI Inbound Call Dashboard',
    'mobile-bottom-nav',
    'primary-navigation',
  ]) {
    assert.ok(layout.includes(needle), `layout must preserve ${needle}`);
  }

  // Inline icons for Credit and Reports, no img/emoji/external assets.
  const iconBlock = layout.match(/const ICON_PATHS = \{([\s\S]*?)\n\};/);
  assert.ok(iconBlock, 'ICON_PATHS block must exist');
  assert.ok(iconBlock[1].includes('reports: ('));
  assert.ok(iconBlock[1].includes('credit: ('));
  assert.ok(iconBlock[1].includes('viewBox="0 0 24 24"') || layout.includes('viewBox="0 0 24 24"'));
  assert.ok(layout.includes('fill="none"'));
  assert.ok(layout.includes('stroke="currentColor"'));
  assert.ok(layout.includes('strokeWidth="2"') || layout.includes('strokeWidth="1.7"'));
  assert.ok(layout.includes('<span className="nav-icon" aria-hidden="true">'));
  assert.ok(layout.includes('<NavIcon name={item.label.toLowerCase()} />'));
  assert.ok(!layout.includes('<img'));
  assert.ok(!/[\u{1F300}-\u{1FAFF}]/u.test(layout), 'layout must not use emoji icons');
  assert.ok(!layout.includes('http://') && !layout.includes('https://'));

  assert.ok(!layout.includes("'/billing'") && !layout.includes('"/billing"'));
  assert.ok(!layout.includes('.planning/design/option1-prototype'));
});

test('package pins, next config, globals.css and zero-dependency hygiene stay unchanged', () => {
  const pkg = JSON.parse(read(PACKAGE_PATH));
  assert.deepEqual(pkg.dependencies, {
    '@supabase/supabase-js': '2.120.1',
    next: '16.5.3',
    react: '19.3.1',
    'react-dom': '19.3.1',
  });
  assert.equal(pkg.devDependencies, undefined);
  assert.equal(pkg.peerDependencies, undefined);
  assert.equal(pkg.optionalDependencies, undefined);
  assert.deepEqual(pkg.scripts, { dev: 'next dev', build: 'next build' });

  const nextConfig = read(NEXT_CONFIG_PATH);
  assert.match(nextConfig, /output:\s*'export'/);
  assert.match(nextConfig, /trailingSlash:\s*true/);
  assert.match(nextConfig, /images:\s*\{\s*unoptimized:\s*true\s*\}/);
  assert.ok(!/\brewrites\s*:/.test(nextConfig));
  assert.ok(!/\bredirects\s*:/.test(nextConfig));
  assert.ok(!/\bheaders\s*:/.test(nextConfig));
  assert.ok(!/\bbasePath\s*:/.test(nextConfig));
  assert.ok(!/\bdistDir\s*:/.test(nextConfig));
  assert.ok(!/\brevalidate\b/.test(nextConfig));
  assert.ok(!nextConfig.includes('next/image'));

  // globals.css is not modified by Phase 8: no p8 layer or PDF canvas token there.
  const globals = read(GLOBALS_PATH);
  assert.ok(globals.includes('--bg'));
  assert.ok(globals.includes('.app-shell'));
  assert.ok(globals.includes('.btn'));
  assert.ok(globals.includes(':focus-visible'));
  assert.ok(!globals.includes('--p8-'));
  assert.ok(!globals.includes('#F7F6F3'));
  assert.ok(!globals.includes('phase8'));
  assert.ok(!globals.includes('option1-prototype'));

  for (const rel of [LAYOUT_PATH, CREDIT_PATH, CSS_PATH]) {
    const source = read(rel);
    assert.ok(!source.includes('.planning/design/option1-prototype'), `${rel} must not import prototype`);
    assert.ok(!source.includes('option1-prototype'), `${rel} must not reference prototype`);
  }
});

// ---------------------------------------------------------------------------
// Single PDF token stylesheet
// ---------------------------------------------------------------------------

test('phase8.css declares exact PDF section 6 tokens and consumes them without raw hex elsewhere', () => {
  const css = read(CSS_PATH);
  assert.ok(css.startsWith('/*'), 'stylesheet header comment expected');

  const exactTokens = [
    ['--p8-canvas', '#F6F7F9'],
    ['--p8-surface', '#FFFFFF'],
    ['--p8-border', '#E6E7EB'],
    ['--p8-input-border', '#C9CCD6'],
    ['--p8-text', '#18181B'],
    ['--p8-text-secondary', '#52525B'],
    ['--p8-text-muted', '#71717A'],
    ['--p8-primary', '#4F46E5'],
    ['--p8-primary-hover', '#4338CA'],
    ['--p8-sidebar', '#FFFFFF'],
    ['--p8-sidebar-text', '#18181B'],
    ['--p8-sidebar-muted', '#71717A'],
    ['--p8-accent', '#4F46E5'],
    ['--p8-focus-ring', '#4F46E5'],
    ['--p8-success', '#15803D'],
    ['--p8-success-bg', '#F0FDF4'],
    ['--p8-warning', '#A16207'],
    ['--p8-warning-bg', '#FEFCE8'],
    ['--p8-danger', '#B91C1C'],
    ['--p8-danger-bg', '#FEF2F2'],
    ['--p8-info', '#4338CA'],
    ['--p8-info-bg', '#EEF2FF'],
    ['--p8-danger-solid', '#B91C1C'],
    ['--p8-interest-hot-ink', '#18181B'],
    ['--p8-interest-hot-bg', '#FDE68A'],
    ['--p8-interest-warm-ink', '#92580A'],
    ['--p8-interest-warm-bg', '#FEF3C7'],
    ['--p8-interest-cold-ink', '#334155'],
    ['--p8-interest-cold-bg', '#E2E8F0'],
    ['--p8-interest-closed-ink', '#52525B'],
    ['--p8-interest-closed-bg', '#F4F4F5'],
    ['--p8-chart-1', '#4F46E5'],
    ['--p8-chart-2', '#A1A1AA'],
    ['--p8-chart-3', '#71717A'],
  ];
  for (const [token, value] of exactTokens) {
    assert.ok(css.includes(`${token}: ${value};`), `${token} must equal ${value}`);
  }

  // Spacing 4/8/12/16/24/32/48, radii 6/8, targets 44/24, focus 2px/2px, motion 150-200ms.
  for (const spacing of ['4px', '8px', '12px', '16px', '24px', '32px', '48px']) {
    assert.ok(css.includes(`--p8-space-`), 'spacing tokens present');
    assert.ok(new RegExp(`--p8-space-\\d: ${spacing};`).test(css), `spacing ${spacing}`);
  }
  assert.ok(css.includes('--p8-radius-control: 9px;'));
  assert.ok(css.includes('--p8-radius-card: 14px;'));
  assert.ok(css.includes('--p8-target-phone: 44px;'));
  assert.ok(css.includes('--p8-target-desktop: 36px;'));
  assert.ok(css.includes('--p8-target-min: 24px;'));
  assert.ok(css.includes('--p8-target-gap: 8px;'));
  assert.ok(css.includes('--p8-row-desktop: 36px;'));
  assert.ok(css.includes('--p8-focus-width: 2px;'));
  assert.ok(css.includes('--p8-focus-offset: 2px;'));
  assert.ok(css.includes('outline: 2px solid var(--p8-focus-ring);'));
  assert.ok(css.includes('outline-offset: 2px;'));
  assert.ok(css.includes('--p8-motion-fast: 150ms;'));
  assert.ok(css.includes('--p8-motion: 200ms;'));
  assert.ok(css.includes('--p8-hold-ms: 1500ms;'));
  assert.ok(css.includes('--p8-toast-ms: 6000ms;'));
  assert.ok(css.includes('transition: width var(--p8-hold-ms) linear;'));

  // Typography scale: 24/32, 20/28, 16/24, 14/20, 12/16, 30/36.
  for (const pair of [
    ['--p8-fs-page-title', '24px'],
    ['--p8-lh-page-title', '32px'],
    ['--p8-fs-title', '20px'],
    ['--p8-lh-title', '28px'],
    ['--p8-fs-section', '16px'],
    ['--p8-lh-section', '24px'],
    ['--p8-fs-body', '16px'],
    ['--p8-lh-body', '24px'],
    ['--p8-fs-table', '14px'],
    ['--p8-lh-table', '20px'],
    ['--p8-fs-meta', '12px'],
    ['--p8-lh-meta', '16px'],
    ['--p8-fs-big', '30px'],
    ['--p8-lh-big', '36px'],
  ]) {
    assert.ok(css.includes(`${pair[0]}: ${pair[1]};`), `${pair[0]} must equal ${pair[1]}`);
  }
  assert.ok(css.includes('font-variant-numeric: tabular-nums;'));
  assert.ok(css.includes('-apple-system'));
  assert.ok(css.includes('Segoe UI'));
  assert.ok(css.includes('Roboto'));
  assert.ok(css.includes('Noto Sans'));

  // Required component classes.
  for (const selector of [
    '.p8-page',
    '.p8-header',
    '.p8-page-title',
    '.p8-subtitle',
    '.p8-card',
    '.p8-card-head',
    '.p8-btn',
    '.p8-btn-primary',
    '.p8-btn-secondary',
    '.p8-btn-ghost',
    '.p8-btn-danger-solid',
    '.p8-input',
    '.p8-field',
    '.p8-label',
    '.p8-field-hint',
    '.p8-field-error',
    '.p8-banner',
    '.p8-banner-warning',
    '.p8-banner-danger',
    '.p8-banner-info',
    '.p8-banner-success',
    '.p8-chip',
    '.p8-chip-success',
    '.p8-chip-warning',
    '.p8-chip-danger',
    '.p8-chip-info',
    '.p8-chip-neutral',
    '.p8-meter',
    '.p8-meter-fill',
    '.p8-meter-text',
    '.p8-skip-link',
    '.p8-skeleton',
    '.p8-toast',
    '.p8-dialog',
    '.p8-hold-button',
    '.p8-hold-fill',
    '.p8-spinner',
    '.p8-table',
    '.p8-table--cards',
    '.p8-table-wrap',
    '.p8-list-card',
    '.p8-empty',
    '.p8-no-permission',
    '.p8-sr-only',
    '.p8-section-nav',
    '.p8-date-chips',
    '.p8-export',
    '.p8-file-input',
    '.p8-progress',
    '.p8-kpi-grid',
    '.p8-stat-card',
    '.p8-clip-2',
    '.p8-interest-hot',
    '.p8-interest-warm',
    '.p8-interest-cold',
    '.p8-interest-closed',
    '.p8-chart',
    '.p8-chart-bars',
    '.p8-chart-line',
    '.p8-chart-label',
  ]) {
    assert.ok(css.includes(selector), `stylesheet must define ${selector}`);
  }

  // Flat cards with no surface shadows; shadows only on overlays.
  const cardBlock = css.match(/\.p8-card\s*\{([^}]*)\}/);
  assert.ok(cardBlock);
  assert.ok(cardBlock[1].includes('border: 1px solid var(--p8-border);'));
  assert.ok(cardBlock[1].includes('border-radius: var(--p8-radius-card);'));
  assert.ok(cardBlock[1].includes('box-shadow: none;'));
  const shadowUses = [...css.matchAll(/box-shadow:\s*var\(--p8-shadow-overlay\)/g)];
  assert.ok(shadowUses.length >= 2, 'overlay shadows (dialog/toast) use overlay token');
  assert.ok(!/\.p8-card[^}]*box-shadow:\s*0\s/.test(css));

  // Telugu rules.
  const teluguBlock = css.match(/:lang\(te\)\s*\{([^}]*)\}/);
  assert.ok(teluguBlock, ':lang(te) block must exist');
  assert.ok(teluguBlock[1].includes('line-height: 1.7;'));
  assert.ok(teluguBlock[1].includes('font-size: calc(1em + 1px);'));
  assert.ok(teluguBlock[1].includes('font-weight: 400;'));
  assert.ok(teluguBlock[1].includes('text-transform: none;'));
  assert.ok(teluguBlock[1].includes('letter-spacing: normal;'));

  // Reduced motion and phone/tablet responsiveness.
  assert.ok(css.includes('@media (prefers-reduced-motion: reduce)'));
  assert.ok(css.includes('transition: none !important;'));
  assert.ok(css.includes('animation: none !important;'));
  assert.ok(css.includes('@media (max-width: 640px)'));
  assert.ok(css.includes('@media (min-width: 641px)'));
  assert.ok(css.includes('max-width: var(--p8-page-max);'));
  assert.ok(css.includes('--p8-page-max: 1680px;'));
  assert.ok(css.includes('overflow-wrap: anywhere;'));
  assert.ok(css.includes('.p8-table thead th'));
  assert.ok(css.includes('position: sticky;'));
  assert.ok(css.includes('content: attr(data-label);'));
  assert.ok(css.includes('.p8-table--cards td[data-primary="true"]'));
  assert.ok(css.includes('.p8-chart-bars'));
  assert.ok(css.includes('border-bottom: 1px solid var(--p8-input-border);'));

  // No gradients, pie/donut, external assets, CSS imports or external fonts.
  assert.ok(!/gradient/i.test(css), 'no gradients');
  assert.ok(!/\bpie\b/i.test(css), 'no pie charts');
  assert.ok(!/\bdonut\b/i.test(css), 'no donut charts');
  assert.ok(!/url\(/.test(css), 'no url() assets');
  assert.ok(!/@import/.test(css), 'no CSS imports');
  assert.ok(!/https?:\/\//.test(css), 'no external URLs');
  assert.ok(!/shimmer/i.test(css), 'skeleton must not shimmer');

  // Raw hex appears only in the token block.
  const rootBlock = css.match(/:root\s*\{([\s\S]*?)\n\}/);
  assert.ok(rootBlock, ':root token block must exist');
  const withoutRoot = css.replace(rootBlock[0], '');
  assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(withoutRoot), 'no raw hex outside the token block');
});

// ---------------------------------------------------------------------------
// Credit page route, hygiene and role matrix
// ---------------------------------------------------------------------------

test('credit page is a static-export-safe client route with strict hygiene', () => {
  assert.ok(exists(CREDIT_PATH));
  const page = read(CREDIT_PATH);
  assert.ok(page.startsWith("'use client';"), 'credit page must be a client component');

  for (const needle of [
    "import Link from 'next/link';",
    "from '../../lib/session-context.jsx'",
    "from '../../lib/edge-client.mjs'",
    "from '../../lib/use-live-refresh.mjs'",
    "from '../../lib/paging.mjs'",
    "from '../../lib/ist.mjs'",
    "from '../../lib/format.mjs'",
    "from '../../lib/credit.mjs'",
    'useDashboardSession',
    'invokeDashboardFunction',
    'useLiveRefresh',
    'fetchAllRows',
    'buildCreditViewModel',
    'formatDaysCredit',
    'formatRupees',
    'formatDateTime',
    'formatRelativeTime',
    'formatDuration',
    'formatCount',
    'creditViewMode',
    'canRecordTopup',
    'canSeeCreditAlerts',
    'canSeeCreditGuard',
    'canSeeCreditLedger',
    'validateTopupForm',
    'buildWalletTopupBody',
    'generateIdempotencyKey',
    'buildTopupConsequence',
    'mapWalletError',
    'HOLD_TO_CONFIRM_MS',
    'TOAST_MS',
  ]) {
    assert.ok(page.includes(needle), `credit page must include ${needle}`);
  }

  for (const forbidden of [
    ...FORBIDDEN_BROWSER_TOKENS,
    '/billing',
    'Billing',
    'option1-prototype',
  ]) {
    assert.ok(!page.includes(forbidden), `credit page must not include ${forbidden}`);
  }
  assert.ok(!/billing/i.test(page), 'credit page must not mention billing');
  assert.ok(!/#[0-9a-fA-F]{6}\b/.test(page), 'no 6-digit raw hex in credit page');
  assert.ok(!/#[0-9a-fA-F]{3}\b/.test(page), 'no 3-digit raw hex in credit page');
  assert.ok(!page.includes('http://') && !page.includes('https://'));
  assert.ok(!page.includes('toLocaleString('));
  assert.ok(!/\bsk_[A-Za-z0-9]{10,}/.test(page));
  assert.ok(!/\bwhsec_[A-Za-z0-9]{10,}/.test(page));
  assert.ok(!/Bearer [A-Za-z0-9._~-]{10,}/.test(page));

  // New screen JSX uses only p8-* classes in static className literals.
  for (const match of page.matchAll(/className="([^"]+)"/g)) {
    for (const token of match[1].split(/\s+/).filter(Boolean)) {
      assert.ok(token.startsWith('p8-'), `className token ${token} must be p8-*`);
    }
  }
  // Dynamic chip class strings also stay p8-*.
  assert.ok(page.includes("'p8-chip p8-chip-success'"));
  assert.ok(page.includes("'p8-chip p8-chip-danger'"));

  // Header, skip link, main landmark, footer.
  assert.ok(page.includes('<h1 className="p8-page-title">Credit</h1>'));
  assert.ok(page.includes('Balance, charges and top-ups for the phone line.'));
  assert.ok(page.includes('className="p8-skip-link"'));
  assert.ok(page.includes('href="#main-content"'));
  assert.ok(page.includes('Skip to main content'));
  assert.ok(page.includes('id="main-content"'));
  assert.ok(page.includes('<main id="main-content" className="p8-page">'));
  assert.ok((page.match(/All times shown in IST\./g) || []).length === 1);
  assert.ok(page.includes('If it keeps happening, contact your administrator or support.'));
});

test('credit page gates roles before queries, uses exact allowlists and exact invoke names', () => {
  const page = read(CREDIT_PATH);

  // Role derivation and mode gating before any query/call.
  assert.ok(page.includes('const mode = creditViewMode(role);'));
  assert.ok(page.includes('if (!client || status !== \'active\' || mode === null) return null;'));
  assert.ok(page.includes('if (status === \'active\' && client && mode !== null) {'));
  assert.ok(page.includes('if (mode === null) {'));

  const roleLines = [
    'const canTopup = mode !== null && canRecordTopup(mode);',
    'const canLedger = mode !== null && canSeeCreditLedger(mode);',
    'const canAlerts = mode !== null && canSeeCreditAlerts(mode);',
    'const canGuard = mode !== null && canSeeCreditGuard(mode);',
  ];
  for (const line of roleLines) {
    assert.ok(page.includes(line), `role helper line: ${line}`);
  }
  const roleIndex = page.indexOf('const mode = creditViewMode(role);');
  const firstQueryIndex = page.indexOf(".from('wallet_entries')");
  assert.ok(roleIndex >= 0 && firstQueryIndex > roleIndex, 'role gating precedes any table query');

  // Agent branch makes only the wallet-summary call and no ledger/settings/job queries.
  const agentStart = page.indexOf("if (mode === 'agent') {");
  const agentEnd = page.indexOf('const usageFrom = usageWindowStartIso(Date.now());');
  assert.ok(agentStart >= 0 && agentEnd > agentStart, 'agent branch must exist before ledger reads');
  const agentBranch = page.slice(agentStart, agentEnd);
  assert.ok(agentBranch.includes("invokeDashboardFunction(client, 'wallet-summary', {})"));
  for (const forbidden of ['wallet_entries', 'v_calls_masked', 'profiles', 'settings', 'job_runs', 'wallet-topup']) {
    assert.ok(!agentBranch.includes(forbidden), `agent branch must not reference ${forbidden}`);
  }

  // Exact allowlisted column strings.
  const pageText = compact(page);
  assert.ok(
    pageText.includes(
      "const WALLET_ENTRY_COLUMNS = 'id, kind, amount, gst_amount, reference, note, call_id, created_by, created_at';",
    ),
  );
  assert.ok(
    pageText.includes(
      "const CALL_COLUMNS = 'id, started_at, duration_sec, billed_minutes, charge, direction, outcome';",
    ),
  );
  assert.ok(pageText.includes("const PROFILE_COLUMNS = 'id, full_name';"));
  assert.ok(
    pageText.includes(
      "const SETTINGS_COLUMNS = 'low_balance_amount, negative_grace, alert_email, alert_whatsapp, digest_enabled, digest_time';",
    ),
  );
  assert.ok(pageText.includes("const JOB_RUN_COLUMNS = 'id, job, started_at, ok, detail';"));

  // Exact table/query usage.
  assert.equal((page.match(/\.from\('wallet_entries'\)/g) || []).length, 3);
  assert.equal((page.match(/\.from\('v_calls_masked'\)/g) || []).length, 1);
  assert.equal((page.match(/\.from\('profiles'\)/g) || []).length, 1);
  assert.equal((page.match(/\.from\('settings'\)/g) || []).length, 1);
  assert.equal((page.match(/\.from\('job_runs'\)/g) || []).length, 1);
  assert.ok(page.includes(".eq('kind', 'usage')"));
  assert.ok(page.includes(".eq('kind', 'topup')"));
  assert.ok(page.includes(".in('kind', ['adjustment', 'refund'])"));
  assert.ok(page.includes('.gte(\'created_at\', usageFrom)'));
  assert.ok(page.includes('.limit(50)'));
  assert.ok(page.includes('.limit(20)'));
  assert.ok(page.includes(".eq('job', 'wallet-guard')"));
  assert.ok(page.includes('.limit(1)'));
  assert.ok(page.includes(".eq('id', 1)"));

  // Settings and job_runs are gated by canAlerts/canGuard; ledger roles only.
  assert.match(page, /canAlerts\s*\?\s*client\.from\('settings'\)/);
  assert.match(page, /canGuard\s*\?\s*client\s*\.from\('job_runs'\)/);
  assert.match(page, /\{canAlerts \? \(\s*<section/);
  assert.match(page, /\{canGuard \? \(\s*<section/);
  assert.match(page, /\{canLedger \? \(/);
  assert.match(page, /\{canTopup \? \(/);

  // Never read base tables, PII/transcript/provider fields or restricted settings.
  for (const forbiddenTable of [
    ".from('calls')",
    ".from('contacts')",
    ".from('followups')",
    ".from('transfers')",
    ".from('transcripts')",
    'transfer_number',
    'transfer_start',
    'transfer_end',
    'transfer_days',
    'large_order_rule_confirmed',
    'transcript',
    'variables',
    'provider_cost',
    'provider_margin',
    'cost_per_min',
    'margin_',
  ]) {
    assert.ok(!page.includes(forbiddenTable), `credit page must not include ${forbiddenTable}`);
  }
  for (const constantMatch of page.matchAll(
    /const (?:WALLET_ENTRY_COLUMNS|CALL_COLUMNS|PROFILE_COLUMNS|SETTINGS_COLUMNS|JOB_RUN_COLUMNS) =\s*'([^']+)'/g,
  )) {
    for (const forbiddenColumn of [
      '*',
      'transcript',
      'variables',
      'payload',
      'provider_cost',
      'provider_margin',
    ]) {
      assert.ok(
        !constantMatch[1].includes(forbiddenColumn),
        `allowlist constant must not include ${forbiddenColumn}`,
      );
    }
  }
  for (const match of page.matchAll(/\.select\(\s*'([^']*)'\s*\)/g)) {
    assert.ok(!match[1].includes('*'), 'no wildcard select column list');
  }
  for (const match of page.matchAll(/const (?:WALLET_ENTRY_COLUMNS|CALL_COLUMNS|PROFILE_COLUMNS|SETTINGS_COLUMNS|JOB_RUN_COLUMNS) =\s*'([^']+)'/g)) {
    assert.ok(!match[1].includes('*'), 'allowlist constant must not be wildcard');
  }

  // Exact invoke names and body builders; single top-up call, no auto retry.
  const invokeNames = [
    ...page.matchAll(/invokeDashboardFunction\(\s*client,\s*'([^']+)'/g),
  ].map((m) => m[1]);
  assert.deepEqual([...new Set(invokeNames)].sort(), ['wallet-summary', 'wallet-topup']);
  assert.equal((page.match(/invokeDashboardFunction\(client, 'wallet-summary', \{\}\)/g) || []).length, 2);
  assert.equal((page.match(/invokeDashboardFunction\(client, 'wallet-topup', body\)/g) || []).length, 1);
  assert.ok(page.includes('const body = buildWalletTopupBody(validatedValue, idempotencyKeyRef.current);'));
  assert.ok(page.includes('if (savingRef.current || !online) return;'));
  assert.ok(page.includes('savingRef.current = true;'));
  assert.ok(!page.includes('setInterval('));
});

// ---------------------------------------------------------------------------
// Copy, role views, care level 3 dialog, states, accessibility, Realtime
// ---------------------------------------------------------------------------

test('credit page implements role-specific views and required honesty copy', () => {
  const page = read(CREDIT_PATH);
  const text = compact(page);

  for (const phrase of [
    'Prepaid credit balance',
    'Sum of top-ups, per-call charges, adjustments and refunds.',
    'Call rate:',
    'Call cost tracking is not set up yet. Add your per-minute rate to show call charges.',
    'Past calls keep their stored charge; a rate change applies from its effective date.',
    'Only the client rate is stored. Provider cost and margin are not stored in the database and are never shown here.',
    'Calls are never stopped automatically when credit runs out. Alerts repeat below the low-credit level, at about one day of credit left, at zero and within the negative grace limit. Only an admin can pause the phone line.',
    'Only admins can record a top-up.',
    'Viewer accounts are read-only.',
    'Credit is topped up by an admin. Charges, top-ups and alert settings are available to the owner or manager.',
    'Adds a top-up entry to the credit ledger. Entries cannot be edited or deleted.',
    'By day',
    'Per-call charges',
    'Show calls',
    'Hide calls',
    'Call record unavailable',
    'Call details unavailable',
    'No charges in the last 30 days.',
    'Charges appear here after a completed call is processed. Unconnected outbound callbacks are not charged.',
    'Charges appear after a completed call is processed. Charge = billed minutes × the client rate in force on the call date. Unconnected outbound callbacks are not charged; uncharged calls are not listed.',
    'Latest 50 top-ups, newest first. GST is recorded on each entry and invoiced outside the dashboard; it is not added to the credit balance.',
    'No top-ups yet.',
    'Record the first top-up after the client pays.',
    'An admin can record the first top-up after the client pays.',
    'Showing the latest 50 top-ups.',
    'Adjustments &amp; refunds',
    'Entries already included in the balance. They are not created from this screen.',
    'Alert settings',
    'These settings are managed in Settings. Alerts repeat while credit is low, at about one day of credit left, at zero and within the negative grace limit.',
    'Low-credit level',
    'No low-credit level set',
    'Negative grace',
    'Alert email',
    'Not set — email alerts are not sent until an address is set',
    'Daily summary',
    'On — time not set',
    'On — daily at',
    'Alert WhatsApp',
    'Not available yet.',
    'Email alerts use the HTTPS email sender (Resend). The dashboard records job status and whether the provider accepted a message; it does not confirm inbox delivery or verify the sender from the browser.',
    'The daily summary email sends only when enabled at the client’s chosen time.',
    'Edit alert settings in Settings',
    'Credit guard',
    'Credit guard last run:',
    'No run recorded yet.',
    'Credit guard runs every 5 minutes and raises low-credit, one-day-credit and zero/grace alerts; calls are never stopped automatically.',
    'wallet-guard',
  ]) {
    assert.ok(text.includes(phrase), `credit page copy must include: ${phrase}`);
  }

  assert.ok(page.includes('/settings#settings-notifications'));
  assert.ok(!page.includes('href="/agent"'));
  assert.ok(page.includes("mode === 'admin'"));
  assert.ok(page.includes("mode === 'manager'"));
  assert.ok(page.includes("mode === 'viewer'"));
  assert.ok(page.includes("mode === 'agent'"));
  assert.ok(page.includes('MODE_ROLE_LABELS'));
  assert.ok(page.includes("admin: 'Admin'"));
  assert.ok(page.includes("manager: 'Manager'"));
  assert.ok(page.includes("agent: 'Branch staff'"));
  assert.ok(page.includes("viewer: 'Viewer · read-only'"));
  assert.ok(!/[\u{1F300}-\u{1FAFF}]/u.test(page), 'no emoji in credit page');
  assert.ok(!/(^|[^A-Za-z])Wallet\b/.test(page), 'no standalone Wallet in user copy');
});

test('credit page implements care level 3 top-up dialog, states, accessibility and Realtime gating', () => {
  const page = read(CREDIT_PATH);
  const text = compact(page);

  // Loading, error, offline, no-permission, stale, partial states.
  for (const phrase of [
    'Loading Credit…',
    'We couldn’t load this. Check your connection and try again.',
    'Connection lost. Showing the last loaded data. Changes are turned off.',
    'You don’t have permission to view this page. Ask an owner, manager, or admin for access.',
    'Updated ',
    'formatRelativeTime(lastLoadedAt, Date.now())',
    'title={formatDateTime(lastLoadedAt)}',
    'Retry',
    'Refresh',
    'sectionErrors.',
    'Top-up recorded. New credit balance',
  ]) {
    assert.ok(page.includes(phrase) || text.includes(phrase), `state copy must include ${phrase}`);
  }
  assert.ok(page.includes('className="p8-skeleton p8-skeleton-hero"'));
  assert.ok(page.includes('className="p8-skeleton p8-skeleton-card"'));
  assert.ok(page.includes('role="status"'));
  assert.ok(page.includes('aria-live="polite"'));
  assert.ok(page.includes('role="alert"'));
  assert.ok(text.includes('<p className="p8-big-number p8-numeric"'));
  assert.ok(page.includes('Loading Credit…'));
  assert.ok(!page.includes('₹0'), 'no hardcoded fake zero');

  // Accessible meter with text equivalent.
  assert.ok(page.includes('role="meter"'));
  assert.ok(page.includes('aria-valuemin={0}'));
  assert.ok(page.includes('aria-valuemax={meterMax}'));
  assert.ok(page.includes('aria-valuenow={meterNow}'));
  assert.ok(page.includes('aria-valuetext={meterText}'));
  assert.ok(page.includes('Low-credit level ${formatRupees(threshold)}'));
  assert.ok(page.includes('Balance is below zero.'));

  // Dialog care level 3.
  for (const needle of [
    '<dialog',
    'className="p8-dialog"',
    'aria-labelledby="credit-topup-title"',
    'onCancel={handleDialogCancel}',
    'onKeyDown={handleDialogKeyDown}',
    "event.key === 'Escape'",
    "event.key !== 'Tab'",
    'dialog.showModal',
    'openerRef',
    'Record a top-up',
    'Amount (INR)',
    'GST (INR)',
    'Reference',
    'Note (optional)',
    'min="0"',
    'step="0.01"',
    'maxLength={120}',
    'maxLength={500}',
    'aria-invalid',
    'aria-describedby',
    'Enter any amount greater than 0, up to 9,999,999.',
    '18% GST is calculated automatically from the amount.',
    'Optional — receipt number, UTR or invoice reference.',
    'Math.round(numeric * 0.18 * 100) / 100',
    'validateTopupForm({ ...form, reference: fallbackReference })',
    "'UPI top-up'",
    'buildWalletTopupBody(validatedValue, idempotencyKeyRef.current)',
    'generateIdempotencyKey()',
    'buildTopupConsequence(validatedValue, summaryView.balance)',
    'HOLD_TO_CONFIRM_MS',
    'Hold to record top-up',
    'Confirm and record',
    'Recording…',
    'p8-hold-fill',
    'onPointerDown={handleHoldStart}',
    'onPointerUp={clearHold}',
    'onPointerLeave={clearHold}',
    'onPointerCancel={clearHold}',
    'onKeyDown={handleHoldKeyDown}',
    'setKeyboardStep(true)',
    'keyboardStep ?',
    'idempotencyKeyRef',
    'savingRef.current',
    'mapWalletError',
    'TOAST_MS',
    'Changes are turned off while offline.',
  ]) {
    assert.ok(page.includes(needle), `care level 3 dialog must include ${needle}`);
  }
  assert.ok(!page.includes('Undo'), 'top-up toast has no Undo');
  assert.ok(!page.includes('p8-btn-danger-solid'), 'no destructive action is added');

  // Tables: headers scope col, data-label phone cards.
  assert.ok((page.match(/<th scope="col">/g) || []).length >= 12);
  assert.ok((page.match(/data-label="/g) || []).length >= 12);
  assert.ok(page.includes('data-primary="true"'));
  assert.ok(page.includes('p8-table p8-table--cards'));

  // Toggle and expand controls.
  assert.ok(page.includes('role="group"'));
  assert.ok(page.includes('aria-pressed={chargesView === \'day\'}'));
  assert.ok(page.includes('aria-pressed={chargesView === \'per_call\'}'));
  assert.ok(page.includes('aria-expanded={open}'));
  assert.ok(page.includes('aria-controls={controlsId}'));

  // Status chips use icon + text + tint.
  assert.ok(page.includes('function StatusIcon'));
  assert.ok(page.includes('<StatusIcon ok={jobRun.ok === true} />'));
  assert.ok(page.includes('className="p8-chip-icon"'));

  // Realtime only wallet_entries for ledger roles; new items pill and polite announcement.
  assert.ok(page.includes("useLiveRefresh(client, ['wallet_entries'], load)"));
  assert.match(page, /\{canLedger \? <LedgerLiveRefresh client=\{client\} load=\{handleLiveRefresh\} \/> : null\}/);
  assert.ok(!page.includes('.channel('));
  assert.ok(!page.includes('postgres_changes'));
  assert.ok(page.includes('New items'));
  assert.ok(page.includes('setLiveMessage'));
  assert.ok(page.includes('Credit activity updated.'));

  // Every role in the contract exists.
  for (const role of ADMIN_AGENT_MANAGER_VIEWER) {
    assert.ok(page.includes(role), `credit page covers role ${role}`);
  }
});

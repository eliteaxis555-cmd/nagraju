// Zero-dependency tests for the Phase 6 layout navigation extension and the
// Catalog editor screen (UI-07, KNOW-01).
// Run with: node --test tests/phase6-catalog-ui.test.mjs
//
// Only pure browser helpers (no React/Next/supabase-js) and static source
// assertions are used. Synthetic values only; no network, database, env-file
// reads or installed packages are required.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

// ---------------------------------------------------------------------------
// Task 1 - additive Phase 6 navigation in layout.jsx
// ---------------------------------------------------------------------------

test('layout keeps the Phase 5 shell and adds Phase 6 nav with manager-only Publish and Settings', () => {
  const source = read('src/app/layout.jsx');
  assert.ok(source.includes("'use client'"));
  assert.match(
    source,
    /import\s*\{\s*DashboardSessionProvider\s*,\s*useDashboardSession\s*\}\s*from\s*['"]\.\.\/lib\/session-context\.jsx['"]/,
  );
  assert.match(
    source,
    /import\s*\{\s*isManagerOrAdmin\s*\}\s*from\s*['"]\.\.\/lib\/admin-capabilities\.mjs['"]/,
  );
  assert.match(source, /import\s*['"]\.\/globals\.css['"]/);
  assert.ok(source.includes('DashboardSessionProvider'));
  assert.ok(source.includes('useDashboardSession'));

  for (const [href, label] of [
    ['/', 'Today'],
    ['/calls', 'Calls'],
    ['/contacts', 'Contacts'],
    ['/tickets', 'Tickets'],
    ['/catalog', 'Catalog'],
    ['/branches', 'Branches'],
    ['/staff-hours', 'Staff & hours'],
    ['/agent', 'Agent'],
    ['/publish', 'Publish'],
    ['/settings', 'Settings'],
  ]) {
    assert.ok(source.includes(`href: '${href}'`), `layout should define href ${href}`);
    assert.ok(source.includes(`label: '${label}'`), `layout should define label ${label}`);
    assert.ok(
      source.includes(`{ href: '${href}', label: '${label}' }`),
      `layout nav item ${href} should keep its label ${label}`,
    );
  }

  const baseBlock = source.match(/const NAV_ITEMS = \[([\s\S]*?)\];/);
  assert.ok(baseBlock, 'NAV_ITEMS array should exist');
  for (const href of ['/', '/calls', '/contacts', '/tickets', '/catalog', '/branches', '/staff-hours', '/agent']) {
    assert.ok(baseBlock[1].includes(`href: '${href}'`), `base NAV_ITEMS should include ${href}`);
  }
  assert.ok(!baseBlock[1].includes("'/publish'"), 'Publish must not be in base NAV_ITEMS');
  assert.ok(!baseBlock[1].includes("'/settings'"), 'Settings must not be in base NAV_ITEMS');
  assert.ok(!baseBlock[1].includes('MANAGER_NAV_ITEMS'), 'base NAV_ITEMS must not include manager items');

  const managerBlock = source.match(/const MANAGER_NAV_ITEMS = \[([\s\S]*?)\];/);
  assert.ok(managerBlock, 'MANAGER_NAV_ITEMS array should exist');
  assert.ok(managerBlock[1].includes("{ href: '/publish', label: 'Publish' }"));
  assert.ok(managerBlock[1].includes("{ href: '/settings', label: 'Settings' }"));

  assert.match(
    source,
    /const navItems = isManagerOrAdmin\(role\)\s*\?\s*\[\.\.\.NAV_ITEMS,\s*\.\.\.MANAGER_NAV_ITEMS\]\s*:\s*NAV_ITEMS;/,
    'Publish/Settings must be appended only when isManagerOrAdmin(role) is true',
  );
  assert.match(
    source,
    /const pageTitle = navItems\.find\(\(item\) => isActivePath\(currentPath, item\.href\)\)\?\.label \|\| 'Operations';/,
  );

  assert.ok(source.includes("{navItems.map((item) => {"), 'sidebar nav should render role-aware navItems');
  assert.ok(source.includes("const MOBILE_NAV_HREFS = ['/', '/calls', '/contacts', '/tickets'];"));
  assert.ok(
    source.includes('const mobileNavItems = navItems.filter((item) => MOBILE_NAV_HREFS.includes(item.href));'),
  );
  assert.ok(source.includes('{mobileNavItems.map((item) => {'), 'mobile bottom bar should keep the four core routes');

  for (const iconKey of [
    'catalog: (',
    'branches: (',
    "'staff & hours': (",
    'agent: (',
    'publish: (',
    'settings: (',
  ]) {
    assert.ok(source.includes(iconKey), `ICON_PATHS should define ${iconKey}`);
  }
  assert.ok(source.includes('{ICON_PATHS[name] || ICON_PATHS.today}'));
  assert.ok(!source.includes('<img'), 'icons must stay inline SVG, not images');
});

test('layout preserves Phase 5 shell labels, active state, role badge, IST note, sign out and session gate', () => {
  const source = read('src/app/layout.jsx');
  for (const needle of [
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
    'aria-current={active ? \'page\' : undefined}',
    "role === 'viewer' ? 'Viewer · read-only' : role",
    'usePathname',
    'useRouter',
    'if (onLoginRoute) {',
    'const handleSignOut = async () => {',
    'await signOut();',
    "router.replace('/login');",
  ]) {
    assert.ok(source.includes(needle), `layout should preserve ${needle}`);
  }
  assert.match(source, /role="status"[\s\S]{0,80}aria-live="polite"|aria-live="polite"[\s\S]{0,80}role="status"/);
  assert.ok(source.includes('function isActivePath('));
  assert.ok(source.includes('currentPath === href || currentPath.startsWith(`${href}/`)'));
  assert.ok(source.includes('onClick={() => setMenuOpen(false)}'));
  assert.ok(source.includes('onClick={() => setMenuOpen(true)}'));
  assert.ok(source.includes('aria-controls="primary-navigation"'));
  assert.ok(source.includes('aria-expanded={menuOpen}'));
  assert.ok(source.includes("window.addEventListener('keydown', closeOnEscape)"));
  assert.ok(source.includes("window.removeEventListener('keydown', closeOnEscape)"));
});

test('layout keeps all React hooks above early returns and stays static-export and secret safe', () => {
  const source = read('src/app/layout.jsx');
  const firstReturnIndex = source.indexOf('if (onLoginRoute) {');
  assert.ok(firstReturnIndex > 0, 'onLoginRoute early return should exist');
  for (const hookCall of ['useState(', 'useRef(', 'useEffect(']) {
    const matches = [...source.matchAll(new RegExp(hookCall.replace('(', '\\('), 'g'))];
    assert.ok(matches.length >= 1, `layout should call ${hookCall}`);
    for (const match of matches) {
      assert.ok(
        match.index < firstReturnIndex,
        `${hookCall} must be called above the first conditional return`,
      );
    }
  }
  const afterFirstReturn = source.slice(firstReturnIndex);
  assert.ok(!/use(State|Ref|Effect|Callback|Memo)\(/.test(afterFirstReturn), 'no hooks after conditional returns');

  assert.ok(!source.includes('@supabase'), 'layout must not reference supabase directly');
  assert.ok(!source.includes('process.env'), 'layout must not read env');
  assert.ok(!source.includes('console.'), 'layout must not log');
  assert.ok(!source.includes('localStorage'), 'layout must not use localStorage');
  assert.ok(!source.includes('sessionStorage'), 'layout must not use sessionStorage');
  assert.ok(!source.includes('dangerouslySetInnerHTML'), 'layout must not inject HTML');
  assert.ok(!source.includes('next/image'), 'layout must not use next/image');
  assert.ok(!source.includes("'use server'"), 'layout must not use Server Actions');
  assert.ok(!/\bcookies\s*\(/.test(source), 'layout must not call cookies()');
  assert.ok(!source.includes('signInWithPassword'));
  assert.ok(!source.includes('createDashboardClient'));
  assert.ok(!source.includes('getBrowserConfig'));
  assert.ok(!source.includes('.auth.'));
  assert.ok(!/service_role/i.test(source));
  assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(source));
  assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(source));
  assert.ok(!/Bearer [A-Za-z0-9._~-]{10,}/.test(source));
});

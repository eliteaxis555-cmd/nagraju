// Zero-dependency tests for the Phase 6 layout navigation extension and the
// Catalog editor screen (UI-07, KNOW-01).
// Run with: node --test tests/phase6-catalog-ui.test.mjs
//
// Only pure browser helpers (no React/Next/supabase-js) and static source
// assertions are used. Synthetic values only; no network, database, env-file
// reads or installed packages are required.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  CATALOG_CATEGORIES,
  catalogChangeFields,
  outOfDateBanner,
  parseCatalogCsv,
  validateCatalogForm,
} from '../src/lib/editors.mjs';
import { canManage, isManagerOrAdmin } from '../src/lib/admin-capabilities.mjs';
import { formatCurrencyINR } from '../src/lib/calls.mjs';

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

  assert.ok(
    source.includes('{sidebarGroups.map((group) => {') &&
      source.includes('const allNavItems = [...navItems, ...extraItems];'),
    'sidebar nav should render role-aware grouped navItems',
  );
  assert.ok(source.includes("const MOBILE_NAV_HREFS = ['/', '/calls', '/tickets', '/followups'];"));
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

// ---------------------------------------------------------------------------
// Task 2 - pure catalog helpers used by the Catalog screen
// ---------------------------------------------------------------------------

test('CATALOG_CATEGORIES and admin-capabilities role gates match the Catalog screen contract', () => {
  assert.deepEqual([...CATALOG_CATEGORIES], [
    'wires',
    'switches',
    'lighting',
    'sanitary_plumbing',
    'fans_appliances',
    'jaguar',
    'other',
  ]);
  for (const role of ['admin', 'manager']) {
    assert.equal(canManage(role, 'manageCatalog'), true);
    assert.equal(isManagerOrAdmin(role), true);
  }
  for (const role of ['agent', 'viewer', undefined, null, 'superuser', 'Admin']) {
    assert.equal(canManage(role, 'manageCatalog'), false);
    assert.equal(isManagerOrAdmin(role), false);
  }
});

test('parseCatalogCsv parses preview rows, defaults needs_confirmation true and reports row errors', () => {
  const csv =
    'category,brand,series,price,price_unit,price_approx,pack_sizes,recommended,on_request,notes,needs_confirmation\n' +
    'wires,Polycab,Etira,1250,per coil,false,90 m;180 m,true,false,FR wire,';
  const result = parseCatalogCsv(csv);
  assert.equal(result.ok, true);
  assert.equal(result.rows.length, 1);
  assert.deepEqual(result.rows[0], {
    category: 'wires',
    brand: 'Polycab',
    series: 'Etira',
    price: 1250,
    price_unit: 'per coil',
    price_approx: false,
    pack_sizes: ['90 m', '180 m'],
    recommended: true,
    on_request: false,
    notes: 'FR wire',
    needs_confirmation: true,
    active: true,
  });

  const quoted = parseCatalogCsv(
    'category,brand,notes,needs_confirmation\nswitches,Anchor,"Modular, white",false\n',
  );
  assert.equal(quoted.ok, true);
  assert.equal(quoted.rows[0].notes, 'Modular, white');
  assert.equal(quoted.rows[0].needs_confirmation, false);

  const bad = parseCatalogCsv('category,brand\nnot_a_category,Polycab\nwires,\n');
  assert.equal(bad.ok, false);
  assert.ok(Array.isArray(bad.errors));
  assert.ok(bad.errors.some((entry) => entry.row === 2 && /Invalid category/.test(entry.error)));
  assert.ok(bad.errors.some((entry) => entry.row === 3 && /Brand is required/.test(entry.error)));

  const empty = parseCatalogCsv('');
  assert.equal(empty.ok, false);
  assert.ok(empty.errors.length > 0);
});

test('validateCatalogForm validates the page form for create and edit and rejects invalid input', () => {
  const created = validateCatalogForm(
    {
      category: 'wires',
      brand: 'Polycab',
      series: '',
      price: '1250',
      price_unit: 'per coil',
      price_approx: false,
      pack_sizes: '90 m, 180 m',
      recommended: true,
      on_request: false,
      notes: ' ',
      needs_confirmation: true,
      active: true,
    },
    { isCreate: true },
  );
  assert.equal(created.ok, true);
  assert.equal(created.value.category, 'wires');
  assert.equal(created.value.price, 1250);
  assert.deepEqual(created.value.pack_sizes, ['90 m', '180 m']);
  assert.equal(created.value.series, null);
  assert.equal(created.value.notes, null);
  assert.equal(created.value.needs_confirmation, true);
  assert.equal(created.value.active, true);

  const edited = validateCatalogForm({ price: '', notes: 'Updated' }, { isCreate: false });
  assert.equal(edited.ok, true);
  assert.deepEqual(edited.value, { price: null, notes: 'Updated' });

  const missing = validateCatalogForm({ category: '', brand: '' }, { isCreate: true });
  assert.equal(missing.ok, false);
  assert.ok(typeof missing.error === 'string' && missing.error.length > 0);

  const badPrice = validateCatalogForm(
    { category: 'wires', brand: 'Polycab', price: 'not-a-number' },
    { isCreate: true },
  );
  assert.equal(badPrice.ok, false);
  assert.ok(/Price/.test(badPrice.error));

  const unknown = validateCatalogForm(
    { category: 'wires', brand: 'Polycab', updated_by: 'actor' },
    { isCreate: true },
  );
  assert.equal(unknown.ok, false);
  assert.equal(validateCatalogForm({}, { isCreate: false }).ok, false);
});

test('outOfDateBanner, catalogChangeFields and formatCurrencyINR back the Catalog screen rules', () => {
  assert.deepEqual(outOfDateBanner(5, 4), {
    outOfDate: true,
    message: 'Agent knowledge is out of date',
  });
  assert.deepEqual(outOfDateBanner(4, 4), { outOfDate: false, message: '' });
  assert.deepEqual(outOfDateBanner(4, 5), { outOfDate: false, message: '' });
  assert.deepEqual(outOfDateBanner(5, null), {
    outOfDate: true,
    message: 'Agent knowledge is out of date',
  });
  assert.deepEqual(outOfDateBanner(null, null), {
    outOfDate: true,
    message: 'Agent knowledge is out of date',
  });

  assert.deepEqual(
    catalogChangeFields(
      { brand: 'Polycab', price: 100, price_unit: null, series: null },
      { brand: 'Polycab', price: 120, price_unit: 'per coil', series: null },
    ),
    ['price', 'price_unit'],
  );
  assert.deepEqual(catalogChangeFields(null, { brand: 'Polycab', active: true }), [
    'active',
    'brand',
  ]);

  assert.ok(formatCurrencyINR(1250).includes('₹'));
  assert.ok(formatCurrencyINR(1250).includes('1,250'));
  assert.ok(formatCurrencyINR(99.5).includes('₹99.5'));
  assert.equal(formatCurrencyINR(null), '—');
  assert.equal(formatCurrencyINR(''), '—');
});

// ---------------------------------------------------------------------------
// Task 2 - Catalog page static contract
// ---------------------------------------------------------------------------

test('Catalog page reads catalog_items, settings and manager-only catalog_changes/profiles under RLS', () => {
  assert.ok(existsSync(path.join(root, 'src/app/catalog/page.jsx')));
  const source = read('src/app/catalog/page.jsx');
  assert.ok(source.includes("'use client'"));
  assert.ok(source.includes('useDashboardSession'));
  assert.ok(source.includes('useCallback'));
  assert.ok(source.includes('useEffect'));
  assert.ok(source.includes('useRef'));
  assert.ok(source.includes('useState'));
  assert.ok(source.includes("import Link from 'next/link'"));
  assert.ok(source.includes("from '../../lib/session-context.jsx'"));
  assert.match(
    source,
    /import\s*\{\s*canManage\s*\}\s*from\s*['"]\.\.\/\.\.\/lib\/admin-capabilities\.mjs['"]/,
  );
  assert.ok(source.includes("canManage(profile?.role, 'manageCatalog')"));
  assert.ok(source.includes("const canEditCatalog = canManage(profile?.role, 'manageCatalog');"));

  assert.ok(source.includes("from('catalog_items')"));
  assert.ok(source.includes('.select(CATALOG_COLUMNS)'));
  const columnsMatch = source.match(/const CATALOG_COLUMNS = '([^']+)';/);
  assert.ok(columnsMatch, 'CATALOG_COLUMNS allowlist should exist');
  const columns = columnsMatch[1].split(',').map((value) => value.trim());
  assert.deepEqual([...columns].sort(), [
    'id',
    'category',
    'brand',
    'series',
    'price',
    'price_unit',
    'price_approx',
    'pack_sizes',
    'recommended',
    'on_request',
    'notes',
    'needs_confirmation',
    'active',
    'updated_at',
  ].sort());
  for (const column of [
    'id',
    'category',
    'brand',
    'series',
    'price',
    'price_unit',
    'price_approx',
    'pack_sizes',
    'recommended',
    'on_request',
    'notes',
    'needs_confirmation',
    'active',
    'updated_at',
  ]) {
    assert.ok(columns.includes(column), `catalog select should include ${column}`);
  }
  assert.match(
    source,
    /\.from\('settings'\)\s*\.select\('catalog_version, published_catalog_version'\)\s*\.eq\('id', 1\)\s*\.maybeSingle\(\)/,
  );

  assert.match(
    source,
    /canManage\(profile\?\.role, 'manageCatalog'\)\s*\?\s*client\s*\.from\('catalog_changes'\)\s*\.select\(CATALOG_CHANGE_COLUMNS\)\s*\.order\('created_at', \{ ascending: false \}\)\s*\.limit\(50\)/,
  );
  const changeColumns = source
    .match(/const CATALOG_CHANGE_COLUMNS = '([^']+)';/)[1]
    .split(',')
    .map((value) => value.trim());
  assert.deepEqual([...changeColumns].sort(), [
    'after',
    'before',
    'changed_by',
    'created_at',
    'id',
    'item_id',
  ]);
  assert.match(
    source,
    /canManage\(profile\?\.role, 'manageCatalog'\)\s*\?\s*client\s*\.from\('profiles'\)\s*\.select\('id, full_name'\)/,
  );
  assert.equal((source.match(/\.from\('catalog_changes'\)/g) || []).length, 1);
  assert.equal((source.match(/\.from\('profiles'\)/g) || []).length, 1);
  assert.equal(
    (source.match(/Promise\.resolve\(\{ data: \[\], error: null \}\)/g) || []).length,
    2,
  );
  assert.ok(!source.includes('Suspense'));
  assert.ok(!source.includes('useSearchParams'));
  assert.ok(!source.includes('searchParams'));
});

test('Catalog page renders out-of-date banner, rows, badges, IST timestamps and loading/error/empty states', () => {
  const source = read('src/app/catalog/page.jsx');
  assert.ok(source.includes('outOfDateBanner('));
  assert.ok(source.includes('settings ? settings.catalog_version : null'));
  assert.ok(source.includes('settings ? settings.published_catalog_version : null'));
  assert.ok(source.includes('notice-warn'));
  assert.ok(source.includes('banner.outOfDate'));
  assert.ok(source.includes('banner.message'));
  assert.ok(source.includes('Agent knowledge is out of date'));
  assert.ok(source.includes('Ask your service provider to update the AI receptionist.'));
  assert.ok(!source.includes('href="/publish"'));
  assert.match(
    source,
    /canEditCatalog \? \(\s*<div className="row">\s*<span className="muted small">\s*Ask your service provider to update the AI receptionist\./,
  );

  assert.match(
    source,
    /import\s*\{\s*formatCurrencyINR\s*\}\s*from\s*['"]\.\.\/\.\.\/lib\/calls\.mjs['"]/,
  );
  assert.ok(source.includes('formatCurrencyINR(item.price)'));
  assert.ok(source.includes('formatCurrencyINR(row.price)'));
  assert.match(
    source,
    /import\s*\{[\s\S]*?CATALOG_CATEGORIES[\s\S]*?catalogChangeFields[\s\S]*?outOfDateBanner[\s\S]*?parseCatalogCsv[\s\S]*?validateCatalogForm[\s\S]*?\}\s*from\s*['"]\.\.\/\.\.\/lib\/editors\.mjs['"]/,
  );
  assert.ok(source.includes("from '../../lib/ist.mjs'"));
  assert.ok(source.includes('formatIst(item.updated_at)'));
  assert.ok(source.includes('formatIst(change.created_at)'));
  assert.ok(source.includes('Times shown in IST'));

  for (const needle of [
    '<h1>Product catalog</h1>',
    'className="table-wrap"',
    'scope="col"',
    'Category',
    'Brand',
    'Series',
    'Price (INR)',
    'Price unit',
    'Approximate',
    'item.price_approx',
    'item.pack_sizes',
    'item.price_unit',
    'item.recommended',
    'item.on_request',
    'item.notes',
    'Recommended',
    'On request',
    'item.needs_confirmation ?',
    '<span className="pill pill-warm">Needs confirmation</span>',
    '<span className="pill pill-resolved">Confirmed</span>',
    'item.active ?',
    'Active',
    'Inactive',
    'Loading catalog…',
    'role="status"',
    'aria-live="polite"',
    'role="alert"',
    'Retry',
    'onClick={() => load()}',
    'Could not load catalog. Try again.',
    'No catalog items yet.',
    'Read-only access.',
  ]) {
    assert.ok(source.includes(needle), `Catalog page should include ${needle}`);
  }
  assert.ok(!source.includes('error.message'));
  assert.ok(!source.includes('setLoading(true)') || source.includes('if (initial)'));
});

test('Catalog edit/add form is admin-manager only, validates client-side and invokes catalog-update with item_id/item', () => {
  const source = read('src/app/catalog/page.jsx');
  assert.match(
    source,
    /\{canEditCatalog \? \(\s*<section\s+id="catalog-edit-form"/,
    'edit form must render only when canEditCatalog is true',
  );
  assert.ok(source.includes('{canEditCatalog ? ('));
  assert.ok(source.includes("editingId ? 'Edit catalog item' : 'Add catalog item'"));
  assert.ok(source.includes('handleStartEdit'));
  assert.ok(source.includes('formFromCatalogItem'));
  assert.ok(source.includes('handleFormFieldChange'));
  assert.ok(source.includes('const check = validateCatalogForm(form, { isCreate });'));
  assert.ok(source.includes('const isCreate = editingId === null;'));
  assert.ok(source.includes('if (!check.ok) {'));
  assert.ok(source.includes('setFormError(check.error);'));
  assert.ok(source.includes('disabled={saving}'));
  assert.ok(source.includes("setNotice('Catalog item saved.')"));
  assert.ok(source.includes("from '../../lib/edge-client.mjs'"));
  assert.ok(source.includes('invokeDashboardFunction'));
  assert.match(
    source,
    /invokeDashboardFunction\(client, 'catalog-update', \{\s*item_id: editingId,\s*item: check\.value,?\s*\}\)/,
  );

  for (const field of [
    'id="catalog-category"',
    'name="category"',
    'CATALOG_CATEGORIES.map',
    'id="catalog-brand"',
    'name="brand"',
    'id="catalog-series"',
    'name="series"',
    'id="catalog-price"',
    'name="price"',
    'id="catalog-price-unit"',
    'name="price_unit"',
    'id="catalog-price-approx"',
    'name="price_approx"',
    'id="catalog-pack-sizes"',
    'name="pack_sizes"',
    'id="catalog-notes"',
    'name="notes"',
    'id="catalog-recommended"',
    'name="recommended"',
    'id="catalog-on-request"',
    'name="on_request"',
    'id="catalog-needs-confirmation"',
    'name="needs_confirmation"',
    'id="catalog-active"',
    'name="active"',
    'htmlFor="catalog-category"',
    'htmlFor="catalog-brand"',
    'htmlFor="catalog-notes"',
  ]) {
    assert.ok(source.includes(field), `form should include ${field}`);
  }
  for (const label of [
    'Category',
    'Brand',
    'Series',
    'Price (INR)',
    'Price unit',
    'Pack sizes (coil lengths)',
    'Notes',
    'Price is approximate',
    'Recommended',
    'On request',
    'Needs confirmation',
    'Active',
  ]) {
    assert.ok(source.includes(label), `form should include label ${label}`);
  }
  assert.ok(source.includes('type="checkbox"'));
  assert.ok(source.includes('<select'));
  assert.ok(source.includes('<textarea'));
  assert.ok(source.includes('<form'));
  assert.ok(source.includes('type="submit"'));
  for (const safeCode of ['forbidden', 'item_not_found', 'invalid_payload', 'network_error']) {
    assert.ok(source.includes(safeCode), `error mapping should include ${safeCode}`);
  }
  assert.ok(source.includes('catalogSaveErrorMessage'));
  assert.ok(source.includes('Could not save the catalog item. Try again.'));

  assert.match(source, /\{canEditCatalog \? <th scope="col">Actions<\/th> : null\}/);
  assert.match(source, /\{canEditCatalog \? \(\s*<td>\s*<button/);
  assert.ok(!source.includes("role === 'agent'"));
});

test('Catalog bulk import previews CSV, invokes catalog-import with rows, shows counts and safe errors', () => {
  const source = read('src/app/catalog/page.jsx');
  assert.ok(source.includes('Validate preview'));
  assert.ok(source.includes('Import'));
  assert.equal((source.match(/parseCatalogCsv\(csvText\)/g) || []).length, 2);
  assert.ok(source.includes('setCsvPreview(parsed);'));
  assert.ok(source.includes('csvPreview.rows.length'));
  assert.ok(source.includes('csvPreview.errors.map'));
  assert.ok(source.includes('Row {entry.row}: {entry.error}'));
  assert.ok(source.includes('CSV has errors. Fix these rows and validate again.'));
  assert.ok(
    source.includes(
      'category,brand,series,price,price_unit,price_approx,pack_sizes,recommended,on_request,notes,needs_confirmation',
    ),
  );
  assert.ok(source.includes('CSV_HEADER'));
  assert.match(
    source,
    /invokeDashboardFunction\(client, 'catalog-import', \{ rows: parsed\.rows \}\)/,
  );
  assert.ok(source.includes('if (!parsed.ok) return;'));
  assert.ok(source.includes('disabled={importing}'));
  assert.ok(source.includes('Importing…'));
  assert.ok(source.includes('importResult.inserted'));
  assert.ok(source.includes('importResult.updated'));
  assert.ok(source.includes('importResult.unchanged'));
  assert.ok(source.includes('inserted,'));
  assert.ok(source.includes('updated,'));
  assert.ok(source.includes('unchanged.'));
  assert.ok(source.includes('default to needs_confirmation true unless the CSV'));
  assert.ok(source.includes('invalid_import'));
  assert.ok(source.includes('catalogImportErrorMessage'));
  assert.ok(source.includes('Could not import catalog rows. Try again.'));
  assert.ok(source.includes('payload_too_large'));
  assert.ok(source.includes('The CSV is too large to import.'));
  assert.ok(source.includes('pack_sizes is semicolon-separated in CSV'));
  assert.ok(source.includes('the edit form uses commas'));
  assert.ok(source.includes('Comma-separated, for example 90 m, 180 m.'));
});

test('Catalog change history and manager-only sections are gated and show item, fields, actor and IST', () => {
  const source = read('src/app/catalog/page.jsx');
  assert.match(
    source,
    /\{canEditCatalog \? \(\s*<section className="card stack" aria-labelledby="catalog-import-heading">/,
  );
  assert.match(
    source,
    /\{canEditCatalog \? \(\s*<section className="card stack" aria-labelledby="catalog-history-heading">/,
  );
  assert.ok(source.includes('Bulk import'));
  assert.ok(source.includes('Change history'));
  assert.ok(source.includes('Latest 50 catalog changes.'));
  assert.ok(source.includes('catalogChangeFields(change.before, change.after)'));
  assert.ok(source.includes("changedFields.join(', ')"));
  assert.ok(source.includes('changeItemLabel(change)'));
  assert.ok(source.includes("profileNameMap[change.changed_by] || '—'"));
  assert.ok(source.includes('formatIst(change.created_at)'));
  assert.ok(source.includes('No catalog changes recorded yet.'));
  assert.ok(source.includes('scope="col">Item'));
  assert.ok(source.includes('scope="col">Changed fields'));
  assert.ok(source.includes('scope="col">Changed by'));
  assert.ok(source.includes('scope="col">Time (IST)'));
  assert.ok(!source.includes('phone'));
  assert.ok(!source.includes('transcript'));
});

test('Catalog page key links, direct-write ban, static-export hygiene and zero new dependencies hold', () => {
  const layout = read('src/app/layout.jsx');
  const source = read('src/app/catalog/page.jsx');
  assert.ok(layout.includes('admin-capabilities'));
  for (const needle of [
    'admin-capabilities.mjs',
    'formatCurrencyINR',
    'validateCatalogForm',
    'parseCatalogCsv',
    'catalogChangeFields',
    'outOfDateBanner',
    'catalog-update',
    'catalog-import',
    'catalog_changes',
    'catalog_items',
    'settings',
  ]) {
    assert.ok(source.includes(needle), `Catalog page should reference ${needle}`);
  }

  for (const writeCall of ['.insert(', '.update(', '.delete(', '.upsert(', '.rpc(']) {
    assert.ok(!source.includes(writeCall), `page must not call ${writeCall}`);
  }
  assert.ok(!source.includes('@supabase/supabase-js'));
  assert.ok(!source.includes('process.env'));
  assert.ok(!source.includes('NEXT_PUBLIC_'));
  assert.ok(!source.includes('console.'));
  assert.ok(!source.includes('localStorage'));
  assert.ok(!source.includes('sessionStorage'));
  assert.ok(!source.includes('dangerouslySetInnerHTML'));
  assert.ok(!source.includes('next/image'));
  assert.ok(!source.includes("'use server'"));
  assert.ok(!/\bcookies\s*\(/.test(source));
  assert.ok(!/\bfetch\s*\(/.test(source));
  assert.ok(!source.includes('window.'));
  assert.ok(!source.includes('toLocaleString('));
  assert.ok(!source.includes('toLocaleDateString('));
  assert.ok(!source.includes('Intl.NumberFormat'));
  assert.ok(!source.includes('Intl.DateTimeFormat'));
  assert.ok(!source.includes('useSearchParams'));
  assert.ok(!source.includes('Suspense'));
  assert.ok(!source.includes('postgres_changes'));
  assert.ok(!source.includes('.channel('));
  assert.ok(!/service_role/i.test(source));
  assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(source));
  assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(source));
  assert.ok(!/Bearer [A-Za-z0-9._~-]{10,}/.test(source));
  assert.ok(!source.includes('Sarvam'));
  assert.ok(!source.includes('sarvam'));
  assert.equal((source.match(/invokeDashboardFunction\(/g) || []).length, 2);
  assert.equal((source.match(/invokeDashboardFunction\(client,/g) || []).length, 2);
  assert.ok((source.match(/\{canEditCatalog \? \(/g) || []).length >= 4);

  const pkg = JSON.parse(read('package.json'));
  assert.deepEqual(pkg.dependencies, {
    '@supabase/supabase-js': '2.120.1',
    next: '16.5.3',
    react: '19.3.1',
    'react-dom': '19.3.1',
  });
  assert.equal(pkg.devDependencies, undefined);
});

// Zero-dependency static UI/contract tests for Phase 8 Plan 08-09 (/reports).
// Run with: node --test tests/phase8-reports-ui.test.mjs
// Only Node builtins plus static source reads; no network, database, env-file
// reads or installed packages are required.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  REPORT_CHART_CARDS,
  REPORT_SUPPLEMENTARY_CARDS,
  REPORT_RANGE_PRESETS,
  DEFAULT_REPORT_RANGE,
} from '../src/lib/reports.mjs';
import { JOB_DEFINITIONS } from '../src/lib/safety-net.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');
const exists = (rel) => existsSync(path.join(root, rel));
const compact = (source) => source.replace(/&amp;/g, '&').replace(/\s+/g, ' ');

const REPORTS_PATH = 'src/app/reports/page.jsx';
const REPORTS_HELPERS = 'src/lib/reports.mjs';
const SAFETY_HELPERS = 'src/lib/safety-net.mjs';
const CSS_PATH = 'src/styles/phase8.css';
const GLOBALS_PATH = 'src/app/globals.css';
const LAYOUT_PATH = 'src/app/layout.jsx';
const NEXT_CONFIG_PATH = 'next.config.mjs';
const PACKAGE_PATH = 'package.json';

const REPORT_IDS = [
  'report-when',
  'report-intents',
  'report-ending',
  'report-brands',
  'report-estimates',
  'report-visits',
  'report-unanswered',
  'report-cost',
  'report-limit',
];

const QUESTIONS = [
  'When do people call?',
  'What do callers want?',
  'How are calls ending?',
  'Which brands and series do callers ask about?',
  'How many estimate requests, in and outside Vizag?',
  'Where do buyers plan to visit?',
  'What could the agent not answer?',
  'What does the line cost?',
  'Are we near the call limit?',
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
  'window.',
  'document.',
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
  'useLiveRefresh',
  '.channel(',
  'postgres_changes',
  'toLocaleString',
  'Intl.',
  '/billing',
  'Billing',
  'option1-prototype',
];

test('reports page exists as a static-export-safe client route with strict hygiene', () => {
  assert.ok(exists(REPORTS_PATH), 'reports page must exist');
  assert.ok(exists(REPORTS_HELPERS), 'reports helper must exist');
  assert.ok(exists(SAFETY_HELPERS), 'safety-net helper must exist');
  const page = read(REPORTS_PATH);
  assert.ok(page.startsWith("'use client';"), 'reports page must be a client component');

  for (const needle of [
    "import Link from 'next/link';",
    "from '../../lib/session-context.jsx'",
    "from '../../lib/edge-client.mjs'",
    "from '../../lib/format.mjs'",
    "from '../../lib/reports.mjs'",
    "from '../../lib/safety-net.mjs'",
    'useDashboardSession',
    'invokeDashboardFunction',
    'reportAccessFor',
    'canViewReportSection',
    'buildReportRequestBodies',
    'resolveReportRange',
    'REPORT_CHART_CARDS',
    'REPORT_SUPPLEMENTARY_CARDS',
    'REPORT_RANGE_PRESETS',
    'DEFAULT_REPORT_RANGE',
    'REPORT_RANGE_PRESETS',
    'capacityStatus',
    'formatAht',
    'buildCsv',
    'exportCsv',
    'validateLostCallFile',
    'buildLostCallImportBody',
    'lostCallImportResultCopy',
    'buildManualExportBody',
    'canEditPriceList',
    'mapLostCallError',
    'mapBackupError',
    'mismatchReasonLabel',
    'outcomeGroupFor',
    'OUTCOME_GROUP_LABELS',
    'humanizeEnum',
    'canViewSafetyNet',
    'canManageSafetyActions',
    'canViewRawJobId',
    'isSystemTermVisible',
    'jobLabel',
    'jobGateState',
    'summariseJobHealth',
    'archiveSummary',
    'maintenanceSummary',
    'exportSummary',
    'JOB_DEFINITIONS',
    'formatRupees',
    'formatDateTime',
    'formatRelativeTime',
    'formatShare',
  ]) {
    assert.ok(page.includes(needle), `reports page must include ${needle}`);
  }

  for (const forbidden of FORBIDDEN_BROWSER_TOKENS) {
    assert.ok(!page.includes(forbidden), `reports page must not include ${forbidden}`);
  }
  assert.ok(!/option1-prototype/.test(page));
  assert.ok(!/https?:\/\//.test(page), 'no external URLs in reports page');
  assert.ok(!/#[0-9a-fA-F]{6}\b/.test(page), 'no 6-digit raw hex in reports page');
  assert.ok(!/#[0-9a-fA-F]{3}\b/.test(page), 'no 3-digit raw hex in reports page');
  assert.ok(!/\bsk_[A-Za-z0-9]{10,}/.test(page));
  assert.ok(!/\bwhsec_[A-Za-z0-9]{10,}/.test(page));
  assert.ok(!/Bearer [A-Za-z0-9._~-]{10,}/.test(page));
  assert.ok(!/[\u{1F300}-\u{1FAFF}]/u.test(page), 'no emoji in reports page');
  assert.ok(!/\bdata:text\/html\b/.test(page));

  // All static className literals use p8-* tokens only.
  for (const match of page.matchAll(/className="([^"]+)"/g)) {
    for (const token of match[1].split(/\s+/).filter(Boolean)) {
      assert.ok(token.startsWith('p8-'), `className token ${token} must be p8-*`);
    }
  }
  for (const literal of [
    "'p8-chip p8-chip-success'",
    "'p8-chip p8-chip-danger'",
    "'p8-chip p8-chip-warning'",
    "'p8-chip p8-chip-info'",
    "'p8-chip p8-chip-neutral'",
    "'p8-chip p8-chip-closed'",
  ]) {
    assert.ok(page.includes(literal), `chip class literal ${literal}`);
  }

  for (const rel of [REPORTS_PATH, REPORTS_HELPERS, SAFETY_HELPERS, CSS_PATH]) {
    const source = read(rel);
    assert.ok(!source.includes('option1-prototype'), `${rel} must not import prototype`);
  }
});

test('package pins, next config, globals.css, layout links and stylesheet additions stay intact', () => {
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

  const nextConfig = read(NEXT_CONFIG_PATH);
  assert.match(nextConfig, /output:\s*'export'/);
  assert.match(nextConfig, /trailingSlash:\s*true/);
  assert.match(nextConfig, /images:\s*\{\s*unoptimized:\s*true\s*\}/);
  assert.ok(!/\brewrites\s*:/.test(nextConfig));
  assert.ok(!/\bredirects\s*:/.test(nextConfig));
  assert.ok(!/\bheaders\s*:/.test(nextConfig));

  const globals = read(GLOBALS_PATH);
  assert.ok(globals.includes('--bg'));
  assert.ok(globals.includes('.app-shell'));
  assert.ok(!globals.includes('--p8-'));
  assert.ok(!globals.includes('#F7F6F3'));
  assert.ok(!globals.includes('phase8'));

  const layout = read(LAYOUT_PATH);
  assert.ok(layout.includes("import '../styles/phase8.css';"));
  for (const item of [
    "{ href: '/reports', label: 'Reports' }",
    "{ href: '/credit', label: 'Credit' }",
    'reports: (',
    'credit: (',
    'viewBox="0 0 24 24"',
    'fill="none"',
    'stroke="currentColor"',
  ]) {
    assert.ok(layout.includes(item), `layout must preserve ${item}`);
  }
  assert.ok(!layout.includes('option1-prototype'));

  const css = read(CSS_PATH);
  for (const selector of [
    '.p8-range-row',
    '.p8-date-custom',
    '.p8-section-nav-group',
    '.p8-chart-col',
    '.p8-hbar-row',
    '.p8-hbar-track',
    '.p8-stack-seg',
    '.p8-chart-svg',
    '.p8-job-raw',
    '.p8-file-row',
  ]) {
    assert.ok(css.includes(selector), `stylesheet must define ${selector}`);
  }
  const rootBlock = css.match(/:root\s*\{([\s\S]*?)\n\}/);
  assert.ok(rootBlock, ':root token block must exist');
  const withoutRoot = css.replace(rootBlock[0], '');
  assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(withoutRoot), 'no raw hex outside the token block');
  assert.ok(!/gradient/i.test(css), 'no gradients');
  assert.ok(!/\bpie\b/i.test(css), 'no pie charts');
  assert.ok(!/\bdonut\b/i.test(css), 'no donut charts');
  assert.ok(!/url\(/.test(css), 'no url() assets');
  assert.ok(!/@import/.test(css), 'no CSS imports');
  assert.ok(css.includes('@media (prefers-reduced-motion: reduce)'));
  const teluguBlock = css.match(/:lang\(te\)\s*\{([^}]*)\}/);
  assert.ok(teluguBlock);
  assert.ok(teluguBlock[1].includes('line-height: 1.7;'));
  assert.ok(teluguBlock[1].includes('font-size: calc(1em + 1px);'));
  assert.ok(teluguBlock[1].includes('font-weight: 400;'));
  assert.ok(teluguBlock[1].includes('text-transform: none;'));
  assert.ok(teluguBlock[1].includes('letter-spacing: normal;'));
});

test('header, skip link, footer timezone once, role gating and page-level states', () => {
  const page = read(REPORTS_PATH);
  const text = compact(page);

  assert.ok(page.includes('<h1 className="p8-page-title">Reports</h1>'));
  assert.ok(
    text.includes(
      'What callers ask, how calls end, what the line costs, and how the phone line is running.',
    ),
  );
  assert.ok(page.includes('className="p8-skip-link"'));
  assert.ok(page.includes('href="#main-content"'));
  assert.ok(page.includes('Skip to main content'));
  assert.ok(page.includes('<main id="main-content" className="p8-page">'));
  assert.equal((page.match(/All times shown in IST\./g) || []).length, 1);
  assert.ok(!page.includes('Times shown in IST'), 'header must not repeat timezone wording');
  assert.ok(page.includes('If it keeps happening, contact your administrator or support.'));
  assert.ok(!page.includes('/billing'));

  for (const phrase of [
    'You don’t have permission to view this page. Ask an owner, manager, or admin for access.',
    'Connection lost. Showing the last loaded data. Changes are turned off.',
    'Viewer accounts are read-only.',
    'Loading Reports…',
    'Loading job status…',
    'Couldn’t load job status. Try again.',
    'We couldn’t load this. Check your connection and try again.',
    'Export downloaded.',
    'Retry',
    'Refresh',
    'Updated ',
  ]) {
    assert.ok(text.includes(phrase) || page.includes(phrase), `state copy missing: ${phrase}`);
  }
  assert.ok(page.includes('formatRelativeTime('));
  assert.ok(page.includes('title={formatDateTime('));
  assert.ok(page.includes('cardErrorCopy'));
  assert.ok(page.includes("Couldn’t load ${base} Try again."));
  assert.ok(page.includes('role="status"'));
  assert.ok(page.includes('aria-live="polite"'));
  assert.ok(page.includes('role="alert"'));
  assert.ok(page.includes('className="p8-skeleton p8-skeleton-card"'));
  assert.ok(page.includes('className="p8-toast"'));

  // Role helpers and gating precede table reads and function invokes.
  for (const line of [
    'const access = reportAccessFor(role);',
    'const hasAccess = access.full || access.limited;',
    'const safetyEnabled = hasAccess && canViewSafetyNet(role);',
    'const safetyActionsEnabled = hasAccess && canManageSafetyActions(role);',
    'const canRawJobId = canViewRawJobId(role);',
    'const canPriceList = canEditPriceList(role);',
    'const canSeeOutsideList = hasAccess && role !== \'viewer\';',
  ]) {
    assert.ok(page.includes(line), `role gating line missing: ${line}`);
  }
  const accessIndex = page.indexOf('const access = reportAccessFor(role);');
  const firstFromIndex = page.indexOf(".from('");
  const firstInvokeIndex = page.indexOf('invokeDashboardFunction(');
  assert.ok(accessIndex >= 0 && firstFromIndex > accessIndex, 'role gate must precede reads');
  assert.ok(accessIndex >= 0 && firstInvokeIndex > accessIndex, 'role gate must precede invokes');
  assert.ok(page.includes("if (status !== 'active')"));
  assert.ok(page.includes('if (!hasAccess)'));
  assert.ok(page.includes('role === \'viewer\''));
  assert.ok(page.includes("admin: 'Admin'"));
  assert.ok(page.includes("manager: 'Manager'"));
  assert.ok(page.includes("agent: 'Branch staff'"));
  assert.ok(page.includes("viewer: 'Viewer · read-only'"));
});

test('date range chips, Custom inputs/Apply, validation and helper line are exact', () => {
  const page = read(REPORTS_PATH);
  const text = compact(page);

  assert.deepEqual(REPORT_RANGE_PRESETS, ['Today', '7 days', '30 days', 'Custom']);
  assert.equal(DEFAULT_REPORT_RANGE, '7 days');
  for (const label of ['Today', '7 days', '30 days', 'Custom']) {
    assert.ok(page.includes(`'${label}'`), `chip label literal ${label}`);
  }
  assert.ok(page.includes('role="group"'));
  assert.ok(page.includes('aria-pressed={rangePreset === presetLabel}'));
  assert.ok(page.includes('resolveReportRange('));
  assert.ok(page.includes("preset: DEFAULT_REPORT_RANGE, now: new Date()"));
  assert.ok(page.includes('aria-pressed'));
  assert.ok(page.includes('htmlFor="report-date-from"'));
  assert.ok(page.includes('htmlFor="report-date-to"'));
  assert.ok(page.includes('id="report-date-from"'));
  assert.ok(page.includes('id="report-date-to"'));
  assert.ok(page.includes('type="date"'));
  assert.ok(page.includes('className="p8-btn p8-btn-primary"'));
  assert.ok(text.includes('Apply'));
  assert.ok(page.includes("rangePreset === 'Custom'"));
  assert.ok(page.includes('handleApplyCustom'));
  assert.ok(page.includes('Choose a valid date range with From on or before To.'));
  assert.ok(page.includes('setRangeError(RANGE_ERROR_COPY)'));
  assert.ok(
    text.includes(
      'Calls are counted by start time in the selected IST date range. Each card loads independently; a failed card never shows zeros as data.',
    ),
  );
  assert.ok(page.includes('Date range (IST calendar days)'));
  // Applying an invalid custom range never mutates appliedRange (no report call).
  assert.ok(page.includes('if (!resolved.ok) {\n      setRangeError(RANGE_ERROR_COPY);\n      return;\n    }'));
});

test('all nine section 12 cards appear in exact order with questions, ids, toggles and exports', () => {
  const page = read(REPORTS_PATH);
  assert.equal(REPORT_CHART_CARDS.length, 9);
  let previousIndex = -1;
  for (let index = 0; index < REPORT_IDS.length; index += 1) {
    const id = REPORT_IDS[index];
    const question = QUESTIONS[index];
    const indexInPage = page.indexOf(`id="${id}"`);
    assert.ok(indexInPage > previousIndex, `${id} must appear in order`);
    previousIndex = indexInPage;
    assert.ok(page.includes(question), `exact question missing: ${question}`);
    assert.ok(page.includes(`id="${id}"`), `card id missing: ${id}`);
    assert.ok(page.includes(`aria-labelledby="${id}-title"`), `aria-labelledby missing: ${id}`);
  }
  assert.equal(REPORT_CHART_CARDS.map((c) => c.id).join(','), REPORT_IDS.join(','));
  assert.equal(REPORT_CHART_CARDS.map((c) => c.question).join('|'), QUESTIONS.join('|'));

  // Common card structure, toggles, table-first cards and every card Export.
  assert.ok(page.includes('function ViewToggle('));
  assert.ok(page.includes('role="group"'));
  assert.ok(page.includes('aria-pressed={value === optionValue}'));
  assert.ok(page.includes('function ExportButton('));
  assert.ok(page.includes('aria-label={`Export ${question} as CSV`}'));
  assert.ok(page.includes('disabled={disabled}'));
  assert.ok(page.includes('onClick={onExport}'));
  for (const label of [
    'Chart',
    'Table',
    'With bars',
    'Plain table',
    'Numbers',
  ]) {
    assert.ok(page.includes(label), `toggle label ${label}`);
  }
  assert.ok((page.match(/<ExportButton/g) || []).length >= 13);
  assert.ok(page.includes('exportCsv('));
  assert.ok(page.includes('buildCsv('));
  assert.ok(page.includes('handleExport'));
  assert.ok(page.includes('Export downloaded.'));

  // Charts are plain CSS/SVG bars/lines; no pie/donut/gradient and no legend hunting.
  for (const symbol of [
    'VerticalBarChart',
    'HorizontalBarChart',
    'StackedDayChart',
    'SingleLineChart',
    'CapacityLineChart',
  ]) {
    assert.ok(page.includes(symbol), `chart component ${symbol}`);
  }
  assert.ok(page.includes('role="img"'));
  assert.ok(page.includes('aria-label={ariaLabel}'));
  assert.ok(page.includes('className="p8-chart-bar"'));
  assert.ok(page.includes('className="p8-chart-line"'));
  assert.ok(page.includes('p8-chart-svg'));
  assert.ok(page.includes('height: `${height}%`'));
  assert.ok(page.includes('width: `${width}%`'));
  assert.ok(!/\bpie\b/i.test(page));
  assert.ok(!/\bdonut\b/i.test(page));
  assert.ok(!/gradient/i.test(page));

  // Tables use th scope col and phone card conversion attributes.
  assert.ok((page.match(/<th scope="col">/g) || []).length >= 30);
  assert.ok((page.match(/data-label=/g) || []).length >= 50);
  assert.ok(page.includes('p8-table p8-table--cards'));
});

test('card content, exact copy, capability gates and report function contracts', () => {
  const page = read(REPORTS_PATH);
  const text = compact(page);

  // Card 1: hour and weekday, busiest callout, total and CSV Kind.
  for (const phrase of [
    'Inbound calls started in the selected IST date range; hours and weekdays are IST. \'By day\' means weekday.',
    'Busiest hour:',
    'Total calls ',
    'No calls in this range.',
    'Choose a wider date range or change the date chips.',
    "label: 'Kind'",
    'exportRowsWhen',
    "kind: 'hour'",
    "kind: 'weekday'",
  ]) {
    assert.ok(text.includes(phrase) || page.includes(phrase), `card 1 copy missing: ${phrase}`);
  }
  assert.ok(page.includes("formatHourRange(busiest.hour)"));
  assert.ok(page.includes('Hour (IST)'));
  assert.ok(page.includes('Weekday (IST)'));

  // Card 2: horizontal bars, sorted descending, all enum rows, share.
  for (const phrase of [
    'One primary intent per call, from the extracted answer. Not recorded means no stored intent.',
    'Calls by intent, sorted by count',
    'formatShare(row.count, intentTotal)',
    'INTENT_ORDER',
    'exportRowsIntents',
    'display: `${row.count} · ${formatShare(row.count, intentTotal)}`',
  ]) {
    assert.ok(text.includes(phrase) || page.includes(phrase), `card 2 copy missing: ${phrase}`);
  }

  // Card 3: stacked outcome groups per day, full outcome table, CSV View column.
  for (const phrase of [
    'Each call is counted once: Handled by AI, Request, Handed over to a person, or Cut off.',
    'Handled by AI includes info given, callback requested, visit planned and other',
    'Calls by outcome group per day',
    "view: 'day'",
    "view: 'outcome'",
    "{ key: 'view', label: 'View' }",
    'Handed over to a person',
    'Cut off',
  ]) {
    assert.ok(text.includes(phrase) || page.includes(phrase), `card 3 copy missing: ${phrase}`);
  }
  assert.ok(page.includes('outcomeGroupFor(outcome)'));

  // Card 4: table with in-row bars, top 20 note, Open calls fallback links.
  for (const phrase of [
    'Which brands and series do callers ask about?',
    'Brand and series from extracted call answers, highest count first. Opening a row shows the matching calls. Series is not a current Calls filter.',
    'Showing top 20 of {brandRows.length} brands and series.',
    'No brand or series was extracted in this range.',
    '/calls?brand=',
    '/calls?product_category=',
    'Open calls',
    'p8-hbar-track',
  ]) {
    assert.ok(text.includes(phrase) || page.includes(phrase), `card 4 copy missing: ${phrase}`);
  }

  // Card 5: numbers, location table, staff-only outside list, viewer hidden.
  for (const phrase of [
    'How many estimate requests, in and outside Vizag?',
    'Calls with house-construction intent or an estimate wanted. Outside-Vizag and unsure sites are collected and flagged, never refused.',
    'Inside Vizag',
    'Outside Vizag',
    'Unsure or unknown',
    'Not recorded',
    'No estimate requests in this range.',
    'outside_estimates',
    'Open call',
    "viewFor('report-estimates') === 'table' && canSeeOutsideList",
    'exportRowsEstimates(productsData, canSeeOutsideList)',
  ]) {
    assert.ok(text.includes(phrase) || page.includes(phrase), `card 5 copy missing: ${phrase}`);
  }

  // Card 6: branch bars, visit date honesty, table share.
  for (const phrase of [
    'Where do buyers plan to visit?',
    'Calls marked as a planned visit in the selected date range. Visit date is not stored separately, so planned visits are counted from calls in the selected range and this is not filtered to future dates.',
    'No planned visits in this range.',
    'WEEKDAY_LABELS',
    "humanizeEnum(raw, 'visit')",
    'Planned visits',
  ]) {
    assert.ok(text.includes(phrase) || page.includes(phrase), `card 6 copy missing: ${phrase}`);
  }

  // Card 7: table-first unanswered with Telugu lang, relative+exact last seen, cap note, Add to price list gate.
  for (const phrase of [
    'What could the agent not answer?',
    'Questions the agent could not answer, grouped by wording, to improve the price list and what the agent knows. No phone numbers are shown.',
    'Showing 50 of {unansweredTotal} groups.',
    'No unanswered questions in this range.',
    'Open latest call',
    'Add to the price list',
    "href=\"/catalog\"",
    "lang={isTeluguText(row.question) ? 'te' : undefined}",
    'title={formatDateTime(row.last_seen)}',
    'formatRelativeTime(row.last_seen, Date.now())',
    '{canPriceList ? (',
    'latest_call_id',
  ]) {
    assert.ok(text.includes(phrase) || page.includes(phrase), `card 7 copy missing: ${phrase}`);
  }

  // Card 8: hidden for agent, daily spend line, average cost, credit forecast, client-rate only, Open Credit.
  for (const phrase of [
    'What does the line cost?',
    'Client-rate charges only: billed minutes × the client rate in force on the call date; unconnected outbound calls are not charged. Past calls keep their stored charge. Provider cost and margin are not stored or shown.',
    'Average cost per call',
    'Credit forecast',
    'No usage history yet',
    'Days of credit left is estimated from recent average daily charges.',
    'No charges in this range.',
    'Open Credit',
    'href="/credit"',
    'SingleLineChart',
    'Daily spend (₹)',
    'Average cost per call (₹)',
    '{access.cost ? (',
  ]) {
    assert.ok(text.includes(phrase) || page.includes(phrase), `card 8 copy missing: ${phrase}`);
  }

  // Card 9: capacity gating, known/unknown limit, 70% warning, tables, scenarios and formula.
  for (const phrase of [
    'Are we near the call limit?',
    'Estimated peak simultaneous inbound calls from overlapping start and end times, compared with 70% of the plan limit. Weekly peaks cover the last 8 weeks ending on the selected To date.',
    'The call limit is not configured, so peak calls cannot be compared with the plan limit.',
    'Peak calls are at or above 70% of the plan limit (',
    '. Confirm the Sarvam limit before launch; callers above the limit are rejected and the missed-call check follows up.',
    'Purchased limit',
    '70% threshold',
    'Week (IST)',
    'Peak concurrent',
    'Peak time',
    'Share of limit',
    'Status',
    'Peak simultaneous calls',
    '{access.capacity ? (',
    'capacityStatus(capacityPeakConcurrent, capacityLimitValue)',
    '50 calls/day',
    '150 calls/day',
    '300 calls/day',
    '3 min — planning assumption',
    'Not yet supplied by the client',
    'Not calculated',
    'Estimated average simultaneous callers',
    'Measured peak calls are the authoritative check against the plan limit. A 4-concurrent PAYG plan rejects the 5th simultaneous caller; the missed-call check follows up.',
  ]) {
    assert.ok(text.includes(phrase) || page.includes(phrase), `card 9 copy missing: ${phrase}`);
  }
  assert.ok(page.includes("), 'table'") || page.includes("capacityLimitValue === null"));
  assert.ok(page.includes('CapacityLineChart'));
  assert.ok(page.includes("key === 'capacity' && access.capacity"));
  assert.ok(page.includes("if (key === 'capacity' && !access.capacity) return;"));
  assert.ok(page.includes("if (access.capacity) keys.push('capacity');"));

  // Exact report function invokes and bodies.
  for (const name of [
    "'report-volume'",
    "'report-intents'",
    "'report-products'",
    "'report-outcomes'",
    "'report-unanswered'",
    "'report-capacity'",
    "'wallet-summary'",
  ]) {
    assert.ok(page.includes(name), `invoke name ${name} missing`);
  }
  for (const literal of [
    "invokeDashboardFunction(client, 'report-volume', bodies['report-volume'])",
    "invokeDashboardFunction(client, 'report-intents', bodies['report-intents'])",
    "invokeDashboardFunction(client, 'report-products', bodies['report-products'])",
    "invokeDashboardFunction(client, 'report-outcomes', bodies['report-outcomes'])",
    "invokeDashboardFunction(client, 'report-unanswered', bodies['report-unanswered'])",
    "invokeDashboardFunction(client, 'report-capacity', bodies['report-capacity'])",
    "invokeDashboardFunction(client, 'wallet-summary', {})",
    "invokeDashboardFunction(client, 'lost-call-import', body)",
    "invokeDashboardFunction(client, 'backup-export', body)",
  ]) {
    assert.ok(
      compact(page).includes(literal),
      `exact invoke call missing: ${literal}`,
    );
  }
  assert.ok(page.includes('buildReportRequestBodies(from, to)'));
  assert.ok(page.includes("if (key === 'wallet' && !access.cost) return;"));
  assert.ok(page.includes("if (access.cost) keys.push('wallet');"));
  assert.ok(!page.includes('setInterval('), 'no polling/auto retry');
  assert.ok(!page.includes('/export-calls'));
});

test('supplementary caller detail cards cover quotes, AHT, sentiment and repeat callers', () => {
  const page = read(REPORTS_PATH);
  const text = compact(page);
  assert.equal(REPORT_SUPPLEMENTARY_CARDS.length, 4);
  for (const id of ['report-quotes', 'report-aht', 'report-sentiment', 'report-repeat']) {
    assert.ok(page.includes(`id="${id}"`), `supplementary id ${id} missing`);
  }
  for (const phrase of [
    'More caller detail',
    'Quoted prices',
    'What did the agent quote, and did it match the price list?',
    'Calls with a price enquiry or quoted items. A missing or differing price flags the call for review. Staff review it on the call page; the dashboard never auto-corrects.',
    'Price enquiries',
    'Calls with quoted items',
    'Quoted-price mismatches',
    'Mismatch list unavailable — open flagged calls',
    'View flagged calls',
    'No quoted-price mismatches in this range.',
    'What was quoted',
    'Price list version on call',
    'Review reason',
    'Open call',
    'Average handling time (AHT)',
    'Average handling time = mean duration of connected calls in the range, excluding abandoned and spam outcomes.',
    'Calls included',
    'Total talk time',
    'No connected calls with a duration in this range.',
    'formatAht(',
    'Caller sentiment from the extracted call. Not recorded means no stored sentiment.',
    'View negative calls',
    'href="/calls?sentiment=negative"',
    'Repeat callers',
    'Calls from repeat callers',
    'Share of callers',
    'Callers with two or more inbound calls in the selected range. Withheld or anonymous numbers are excluded because each is a one-off anonymous caller. No phone numbers are shown on this report.',
    'No repeat callers in this range.',
    'p8-clip-2',
    'mismatchReasonLabel(row.reason)',
    'Quoted amount not in the price list',
    'Quoted item unconfirmed or has no unit',
    'Quoted price needs review',
  ]) {
    assert.ok(text.includes(phrase) || page.includes(phrase), `supplementary copy missing: ${phrase}`);
  }
  assert.ok(page.includes("lang={isTeluguText(row.quoted_items) ? 'te' : undefined}"));
  assert.ok(page.includes('mismatchDiscrepancy'));
  assert.ok(page.includes("id=\"report-quotes\""));
});

test('safety net and exports zone is admin/manager only, reads allowlisted columns and renders all 13 jobs honestly', () => {
  const page = read(REPORTS_PATH);
  const text = compact(page);

  assert.equal(JOB_DEFINITIONS.length, 13);
  assert.ok(page.includes('{safetyEnabled ? ('));
  assert.ok(page.includes('id="safety-net"'));
  assert.ok(page.includes('Safety net & exports'));
  assert.ok(page.includes('id="safety-jobs"'));
  assert.ok(page.includes('id="safety-lost-call"'));
  assert.ok(page.includes('id="safety-archive"'));
  assert.ok(page.includes('id="safety-retention"'));
  assert.ok(page.includes('id="safety-export"'));
  assert.ok(page.includes('Refresh job status'));
  assert.ok(page.includes('Loading job status…'));
  assert.ok(page.includes('Couldn’t load job status. Try again.'));
  assert.ok(page.includes('onClick={() => loadSafetyNet()}'));
  assert.ok(page.includes('if (!client || status !== \'active\' || !safetyEnabled) return;'));
  assert.ok(
    page.includes(
      'if (status === \'active\' && client && safetyEnabled && !safetyLoadedOnce)',
    ),
  );
  assert.ok(page.includes('jobHealth.rows.map'));
  assert.ok(page.includes('jobHealth.notices.map'));
  assert.ok(page.includes('summariseJobHealth({'));
  assert.ok(page.includes('Provider configuration is incomplete; no calls were checked.'));
  assert.ok(page.includes('No run recorded'));
  assert.ok(page.includes('Detail not available.'));
  assert.ok(page.includes('No job runs recorded yet.'));
  assert.ok(page.includes('Scheduled jobs will appear here after their first run; a missing run is never shown as success.'));
  assert.ok(text.includes("'Waiting for work' is not a failure."));
  assert.ok(page.includes('HONESTY_JOB_STATUS'));
  assert.ok(page.includes('canRawJobId && isSystemTermVisible(role, row.job)'));
  assert.ok(page.includes('p8-job-raw'));
  assert.ok(page.includes("row.gate === 'sla' && !row.gateOpen"));
  assert.ok(page.includes("row.gate === 'digest'"));
  assert.ok(page.includes('/settings#settings-sla'));
  assert.ok(page.includes('/settings#settings-notifications'));
  assert.ok(page.includes('/settings#settings-audio'));

  // Exact allowlisted columns and restricted column absence.
  assert.ok(page.includes("const JOB_RUN_COLUMNS = 'id, job, started_at, ok, detail';"));
  assert.ok(
    page.includes(
      "const SAFETY_SETTINGS_COLUMNS =\n  'audio_mode, audio_archive_cap_mb, digest_enabled, digest_time, alert_email, sla_hours';",
    ) ||
      compact(page).includes(
        "const SAFETY_SETTINGS_COLUMNS = 'audio_mode, audio_archive_cap_mb, digest_enabled, digest_time, alert_email, sla_hours';",
      ),
  );
  assert.equal((page.match(/\.from\('job_runs'\)/g) || []).length, 1);
  assert.equal((page.match(/\.from\('settings'\)/g) || []).length, 1);
  assert.ok(page.includes(".from('job_runs')\n          .select(JOB_RUN_COLUMNS)\n          .eq('job', def.id)\n          .order('started_at', { ascending: false })\n          .limit(5)") ||
    compact(page).includes(".from('job_runs') .select(JOB_RUN_COLUMNS) .eq('job', def.id) .order('started_at', { ascending: false }) .limit(5)"));
  assert.ok(page.includes(".from('settings')\n        .select(SAFETY_SETTINGS_COLUMNS)\n        .eq('id', 1)\n        .maybeSingle()") ||
    compact(page).includes(".from('settings') .select(SAFETY_SETTINGS_COLUMNS) .eq('id', 1) .maybeSingle()"));

  for (const forbidden of [
    ".from('calls')",
    ".from('contacts')",
    ".from('followups')",
    ".from('transfers')",
    ".from('transcripts')",
    ".from('notifications')",
    'transfer_number',
    'transfer_start',
    'transfer_end',
    'transfer_days',
    'large_order_rule_confirmed',
    'provider_cost',
    'provider_margin',
    'select(\'*\'',
  ]) {
    assert.ok(!page.includes(forbidden), `reports page must not include ${forbidden}`);
  }
  for (const match of page.matchAll(/\.select\(\s*'([^']*)'\s*\)/g)) {
    assert.ok(!match[1].includes('*'), 'no wildcard select column list');
  }
  assert.ok(!page.includes('useLiveRefresh'));
});

test('lost-call fallback upload, audio, retention and weekly/manual backup cards meet care level 2 and honesty copy', () => {
  const page = read(REPORTS_PATH);
  const text = compact(page);

  // Lost-call card.
  for (const phrase of [
    'Missed-call check & weekly upload fallback',
    "Primary path: the hourly missed-call check reads Vobiz call records for the phone line's number and turns unmatched inbound records into missed-call callbacks. The weekly upload below is a fallback only, for use if provider records are not accessible by API.",
    'Unmatched inbound records become missed-call callbacks; matched rows are skipped. No calls are overwritten.',
    'Weekly call report (CSV)',
    'Fallback only. CSV up to 5 MB. The file is read in the browser only to send it to the server for matching; it is not stored in browser storage and its rows are never displayed on screen.',
    'id="lost-call-file"',
    'accept=".csv,text/csv"',
    'Upload lost-call report',
    'Upload this call report?',
    'Unmatched inbound records become missed-call callbacks; matched and duplicate rows are skipped.',
    'Upload report',
    'Cancel',
    'Uploading…',
    'p8-spinner',
    'validateLostCallFile(uploadFile)',
    'fileText = await uploadFile.text()',
    'buildLostCallImportBody(csvText)',
    'lostCallImportResultCopy(result.data)',
    "fileInputRef.current.value = ''",
    'Lost-call report processed.',
  ]) {
    assert.ok(text.includes(phrase) || page.includes(phrase), `lost-call copy missing: ${phrase}`);
  }
  assert.ok(page.includes("invokeDashboardFunction(client, 'lost-call-import', body)"));
  assert.equal((page.match(/'lost-call-import'/g) || []).length >= 1, true);
  assert.ok(page.includes('mapLostCallError(code)'));
  assert.ok(!page.includes('FileReader'));
  assert.ok(!page.includes('preview'));

  // Audio archive card.
  for (const phrase of [
    'Audio archive & eviction',
    'On demand (default)',
    'Flagged calls only',
    'All calls',
    'On demand (default) — nothing is archived. Playback streams from Sarvam when staff press Play.',
    'Flagged calls only — complaints, negative sentiment, urgent and starred calls are archived within the cap.',
    'All calls — not suitable for the free plan. Storing every call can fill the 1 GB storage tier quickly.',
    'Archive stays under the cap (',
    'MB); the oldest unstarred archived audio is evicted first.',
    'Audio archive job is idle in on-demand mode.',
    'No audio-archive run recorded yet.',
    'Archived count',
    'Archive bytes',
    'Cap usage',
    'Evicted count',
    'Pending count',
    'Audio mode and cap are edited in Settings',
    '/settings#settings-audio',
  ]) {
    assert.ok(text.includes(phrase) || page.includes(phrase), `audio copy missing: ${phrase}`);
  }
  assert.ok(page.includes('archiveSummary('));

  // Retention & storage card.
  for (const phrase of [
    'Retention & storage',
    'Raw incoming call payloads older than 7 days and old job records are deleted daily at 03:00 IST. Database and file storage alert at 80% of the free-plan limits (500 MB database, 1 GB file storage). The free plan has no automatic backups; weekly backup is the safeguard.',
    'Storage is at or above 80% of the free-plan limit. Cleanup alerts have been raised; check the runbook.',
    'Raw payloads purged (last run)',
    'Job records purged (last run)',
    'Database usage',
    'File storage usage',
    'Detail not available yet.',
    'No daily-cleanup run recorded yet.',
    'Oldest transcripts are trimmed under a client-chosen retention period when the database nears its limit.',
    'Transcript retention period: Not configured — no transcripts are trimmed until a period is chosen.',
    'Transcripts trimmed (last run):',
    '% of 500 MB',
    '% of 1 GB',
  ]) {
    assert.ok(text.includes(phrase) || page.includes(phrase), `retention copy missing: ${phrase}`);
  }
  assert.ok(page.includes('maintenanceSummary('));
  assert.ok(page.includes('maintenanceInfo.warning80'));
  assert.ok(page.includes('maintenanceInfo.transcript_trimmed > 0'));

  // Weekly & manual backup card.
  for (const phrase of [
    'Weekly backup & manual backup',
    'Weekly backup runs Sunday 02:00 IST with callers, calls (without transcripts), requests, callbacks and credit. It keeps 4 copies and sends one copy to the developer outside the project.',
    'Copies kept',
    'Storage copy',
    'Off-project email copy',
    'No weekly backup run recorded yet.',
    'Manual backup is available before major changes. It creates a new backup copy and requests an off-project email copy to the developer. The dashboard cannot confirm inbox delivery.',
    'Create manual backup',
    'Create a backup copy now?',
    'Creates a new backup copy and requests an off-project email to the developer. This cannot be undone.',
    'Create backup',
    'Creating backup…',
    'Still creating backup… you can refresh job status later; the backup may finish on the server.',
    'buildManualExportBody()',
    'Manual backup created at',
    'Storage copy:',
    'Off-project email copy:',
    'mapBackupError(code)',
    '10000',
    'showToast',
    'TOAST_MS',
  ]) {
    assert.ok(text.includes(phrase) || page.includes(phrase), `backup copy missing: ${phrase}`);
  }
  assert.ok(
    !page.includes('email_not_configured'),
    'dead email_not_configured response branch removed from reports page',
  );
  assert.ok(page.includes('exportSummary('));
  assert.ok(page.includes('exportInfo.emailWarning'));
  assert.ok(page.includes('TOAST_MS = 6000'));
  assert.ok(page.includes("if (backupSlowTimerRef.current !== null)"));
  assert.ok(page.includes("invokeDashboardFunction(client, 'backup-export', body)"));
  assert.ok(page.includes('await loadSafetyNet()'));
  assert.ok(!page.includes('p8-btn-danger-solid'), 'no destructive action is added');
});

test('honesty rules 1-13, vocabulary and client-rate-only copy are present', () => {
  const page = read(REPORTS_PATH);
  const text = compact(page);
  for (const phrase of [
    // 1 credit never auto-stops
    'Calls are never stopped automatically when credit runs out. Alerts repeat below the low-credit level, at about one day of credit left, at zero and within the negative grace limit. Only an admin can pause the phone line.',
    // 2 client rate only
    'Only the client rate is stored. Provider cost and margin are not stored in the database and are never shown here.',
    'Client-rate charges only: billed minutes × the client rate in force on the call date; unconnected outbound calls are not charged. Past calls keep their stored charge. Provider cost and margin are not stored or shown.',
    // 3 GST
    'GST is recorded on the top-up entry and invoiced outside the dashboard; it is not added to the credit balance.',
    // 4 email sender
    'Email alerts use the HTTPS email sender (Resend). The dashboard records job status and whether the provider accepted a message; it does not confirm inbox delivery or verify the sender from the browser.',
    'Alert WhatsApp: Not available yet.',
    // 5 daily summary gate
    'The daily summary email sends only when enabled at the client\'s chosen time.',
    // 6 external monitor
    'A paused or unreachable project cannot run jobs or alert on itself. An external uptime monitor checks the health endpoint; this dashboard cannot confirm it is set up.',
    // 7 archive all / eviction / on demand
    'All calls — not suitable for the free plan. Storing every call can fill the 1 GB storage tier quickly.',
    'the oldest unstarred archived audio is evicted first.',
    'On demand (default) — nothing is archived. Playback streams from Sarvam when staff press Play.',
    // 8 lost-call fallback
    "Primary path: the hourly missed-call check reads Vobiz call records for the phone line's number and turns unmatched inbound records into missed-call callbacks. The weekly upload below is a fallback only, for use if provider records are not accessible by API.",
    // 9 capacity
    "Scenarios use the plan's planning assumptions of 3-minute average calls until the client supplies real daily volume and the busiest hour. Formula: peak-hour calls × average minutes ÷ 60 = average simultaneous callers. Plan example: 30 calls in a peak hour × 3 min ÷ 60 = 1.5 average → plan for at least 5 lines.",
    'The call limit is not configured, so peak calls cannot be compared with the plan limit.',
    // 10 weekly backup
    'Weekly backup runs Sunday 02:00 IST with callers, calls (without transcripts), requests, callbacks and credit. It keeps 4 copies and sends one copy to the developer outside the project.',
    // 11 job status
    'Scheduled jobs run in UTC; schedules below are shown in IST. Missed or failed runs are alerted on; the table never fakes a successful run.',
    // 12 report definitions / limits
    'Average handling time = mean duration of connected calls in the range, excluding abandoned and spam outcomes.',
    'the dashboard never auto-corrects.',
    'No phone numbers are shown.',
    'Withheld or anonymous numbers are excluded because each is a one-off anonymous caller. No phone numbers are shown on this report.',
    'Visit date is not stored separately, so planned visits are counted from calls in the selected range',
    // 13 credit forecasts / usage
    'Days of credit left is estimated from recent average daily charges.',
    'No usage history yet',
  ]) {
    assert.ok(text.includes(phrase) || page.includes(phrase), `honesty copy missing: ${phrase}`);
  }
});

test('care-level 2 dialogs, accessibility, Telugu, toast and hygiene constraints hold', () => {
  const page = read(REPORTS_PATH);
  const text = compact(page);

  for (const needle of [
    '<dialog',
    'className="p8-dialog"',
    'aria-labelledby="upload-report-title"',
    'aria-labelledby="backup-confirm-title"',
    'onCancel={handleUploadCancelEvent}',
    'onCancel={handleBackupCancelEvent}',
    'onKeyDown={(event) =>',
    'function handleDialogKeyDown',
    "event.key === 'Escape'",
    "event.key !== 'Tab'",
    'dialog.showModal',
    'uploadOpenerRef',
    'backupOpenerRef',
    'hadUploadOpenRef',
    'hadBackupOpenRef',
    'querySelectorAll(',
    'Upload report',
    'Create backup',
    'Cancel',
    'disabled={uploading || !online}',
    'disabled={backupSaving || !online}',
    'role="status"',
    'role="alert"',
    'aria-live="polite"',
    'aria-pressed',
    'aria-describedby',
    'aria-label={`Export ${question} as CSV`}',
    'tabIndex={0}',
    'lang={isTeluguText(',
    "'te'",
    'p8-toast',
    'role="status" aria-live="polite"',
  ]) {
    assert.ok(page.includes(needle) || text.includes(needle), `accessibility/care missing: ${needle}`);
  }
  assert.ok(!page.includes('Undo'), 'no undo toast is offered');
  assert.ok(!page.includes('window.confirm'));
  assert.ok(!page.includes('dangerouslySetInnerHTML'));
  assert.ok(!page.includes('console.'));
  assert.ok(!page.includes('localStorage'));
  assert.ok(!page.includes('sessionStorage'));
  assert.ok(!page.includes('process.env'));
  assert.ok(!page.includes('error.message'));
  assert.ok(!page.includes('@supabase/supabase-js'));
  assert.ok(!page.includes('next/image'));
  assert.ok(!page.includes('fetch('));
  for (const writeCall of ['.insert(', '.update(', '.delete(', '.upsert(', '.rpc(']) {
    assert.ok(!page.includes(writeCall), `page must not call ${writeCall}`);
  }
  // Offline disables upload and manual backup with exact banner copy.
  assert.ok(page.includes('disabled={!online || uploading || !uploadFile}'));
  assert.ok(page.includes('disabled={!online || backupSaving}'));
  assert.ok(text.includes('Changes are turned off while offline.'));
  // Telugu comment marker and dynamic lang attribute.
  assert.ok(page.includes('lang="te"') || page.includes("lang={isTeluguText"));
  // Phone numbers are never displayed; no phone formatting helpers in page.
  assert.ok(!page.includes('phone_e164'));
  assert.ok(!page.includes('formatPhone'));
  // Reports never uses Realtime.
  assert.ok(!page.includes('useLiveRefresh'));
  assert.ok(!page.includes('.channel('));
  assert.ok(!page.includes('postgres_changes'));
});

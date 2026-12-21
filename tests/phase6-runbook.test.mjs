// Zero-dependency static coverage, privacy, honesty and synthetic-fixture tests
// for the Phase 6 runbook (Plan 06-14). Reads committed local files from disk
// only; no network, database, environment-file reads or installed packages.
// Run with: node --test tests/phase6-runbook.test.mjs
//
// The results-table checks are state-agnostic by default so the same test stays
// green for the authored all-Pending state and later post-checkpoint mixed
// states. Task 1's authoring verify uses EXPECT_PENDING_ROWS=1 to additionally
// assert every W6 row is Pending with an empty result cell.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const RUNBOOK_PATH = 'docs/runbook-phase6.md';
const TEST_PATH = 'tests/phase6-runbook.test.mjs';
const FIXTURE_PATH = 'supabase/tests/phase6_browser_fixture.sql';
const CLEANUP_PATH = 'supabase/tests/phase6_browser_cleanup.sql';

const runbook = read(RUNBOOK_PATH);
const fixture = read(FIXTURE_PATH);
const cleanup = read(CLEANUP_PATH);

const ENV_LOCAL = '.env' + '.local';
const CRON_SCHEDULE = 'cron.' + 'schedule';
const PLACEHOLDER_RE = new RegExp('\\b' + 'TB' + 'D' + '\\b');
const SECRET_PATTERNS = [
  new RegExp('sk_' + '[A-Za-z0-9]{10,}'),
  new RegExp('whsec_' + '[A-Za-z0-9]{10,}'),
  new RegExp('Bearer ' + '[A-Za-z0-9._-]{10,}'),
];

const EDGE_FUNCTIONS = [
  'knowledge-publish',
  'deployment-sync',
  'deployment-pause',
  'deployment-resume',
  'deployment-release',
  'agent-modes',
  'settings-update',
  'users-admin',
  'staff-update',
  'hours-update',
  'branches-update',
  'catalog-update',
  'catalog-import',
];

const FIXTURE_IDS = {
  branch: '00000000-0000-4000-8000-000000000601',
  catalog: [
    '00000000-0000-4000-8000-000000000602',
    '00000000-0000-4000-8000-000000000603',
    '00000000-0000-4000-8000-000000000604',
    '00000000-0000-4000-8000-000000000605',
  ],
  staff: [
    '00000000-0000-4000-8000-000000000611',
    '00000000-0000-4000-8000-000000000612',
  ],
};

const PHONE_ALLOWED_RE = /^\+9190000000\d{2}$/;

function stripSqlComments(sql) {
  return sql
    .split(/\r?\n/)
    .map((line) => line.replace(/--.*$/, ''))
    .join('\n');
}

function parseResultRows(content) {
  const rows = [];
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('|')) continue;
    const cells = trimmed
      .split('|')
      .slice(1, -1)
      .map((cell) => cell.trim());
    if (cells.length === 0) continue;
    if (cells.every((cell) => /^:?-{3,}:?$/.test(cell))) continue;
    if (!/^W6-\d{2}$/.test(cells[0])) continue;
    rows.push({ id: cells[0], cells });
  }
  return rows;
}

// State-agnostic validation of the recorded results rows:
// 4 cells per row; status in Pending|pass|fail|BLOCKED; pass/fail require a
// non-empty reported observation; Pending requires an empty result cell;
// BLOCKED may be empty or carry a reason.
function validateResultRows(rows) {
  const errors = [];
  for (const { id, cells } of rows) {
    if (cells.length !== 4) {
      errors.push(`${id}: expected 4 cells, got ${cells.length}`);
      continue;
    }
    const item = cells[1];
    const result = cells[2];
    const status = cells[3];
    if (!item) errors.push(`${id}: empty item`);
    if (!['Pending', 'pass', 'fail', 'BLOCKED'].includes(status)) {
      errors.push(`${id}: status must be Pending/pass/fail/BLOCKED, got "${status}"`);
    }
    if ((status === 'pass' || status === 'fail') && (result === '' || /^not reported$/i.test(result))) {
      errors.push(`${id}: ${status} row requires a non-empty reported result`);
    }
    if (status === 'Pending' && result !== '') {
      errors.push(`${id}: Pending row must have an empty reported result cell`);
    }
  }
  return errors;
}

const allowedEnvMentionRe = new RegExp(
  'never read `' +
    ENV_LOCAL.replace(/\./g, '\\.') +
    '` for any step in this runbook|no `' +
    ENV_LOCAL.replace(/\./g, '\\.') +
    '` read',
  'gi',
);

// ---------------------------------------------------------------------------
// Runbook banners, scope, deferrals, secrets/synthetic rules and Step 0-2
// ---------------------------------------------------------------------------

test('1. runbook has title, who-does-what/secrets/scope banners, routes, functions, deferrals and flagged/procedural notes', () => {
  for (const phrase of [
    'Phase 6 Runbook - Editors, Knowledge Publish & Guarded Release',
    'Vercel Hobby',
    'AR-2/OPS-06',
    'host-neutral',
    'trailingSlash',
    'no rewrites',
    'no server functions',
    'zero new packages',
    'wbuqyyyucicobxygadfq',
    'ap-south-1',
    'non-production',
    'phase6-*@example.test',
    '+9190000000xx',
    'Synthetic ...',
    'SUPABASE_URL',
    'SUPABASE_SERVICE_ROLE_KEY',
    'SARVAM_API_KEY',
    'TOOL_SECRET',
    'CRON_SECRET',
    'webhook signing secret',
    'publishable/anon-equivalent',
    'only the two public build env names',
    'no other `NEXT_PUBLIC_*` env name exists',
    'No new packages are added',
    'no pg_cron schedules are created here',
    'no unattended Sarvam authoring API',
    'operator-managed procedural gate',
    'never set true by any Phase 6 RPC or UI path',
    'default false',
    'Frozen 006 originally granted authenticated managers/admins UPDATE on the settings row (and its columns) via PostgREST', '015_security_hardening.sql', 'revokes authenticated INSERT/UPDATE/DELETE on settings',
    'no Phase 6 column-level guard trigger is added',
    'safe default remains pause -> update -> resume',
    'Phase 7 owns follow-ups, automatic callbacks, transfers and real outbound dialling',
    'Phase 8 owns all pg_cron jobs, billing, reports, alerts, notification delivery and audio archive',
    'AI-Inbound--c6b96606-9b6e',
    'baseline `app_version 3`',
    'user-directed Nagaraj prompt',
    'no AI/recording disclosure',
    'unconfirmed branch/phone/price specifics',
    'generated hook-off instructions',
    'explicit user/client acceptance',
    'confirmed-only agent knowledge',
    'stay Pending/BLOCKED',
    'never deletes `public.settings`, `public.profiles` or `auth` rows',
  ]) {
    assert.ok(runbook.includes(phrase), `runbook must include: ${phrase}`);
  }

  for (const route of ['/catalog', '/branches', '/staff-hours', '/publish', '/agent', '/settings', '/login', '/calls', '/contacts', '/tickets', '/call?id=<uuid>']) {
    assert.ok(runbook.includes(route), `runbook must name route ${route}`);
  }
  for (const fn of EDGE_FUNCTIONS) {
    assert.ok(runbook.includes(fn), `runbook must name Edge Function ${fn}`);
  }

  assert.match(runbook, /who does what/i, 'who-does-what banner present');
  assert.match(runbook, /secrets and privacy/i, 'secrets and privacy banner present');
  assert.match(runbook, /scope and boundaries/i, 'scope and boundaries banner present');
  assert.match(runbook, /never paste, commit or log secret values/i, 'secret-value rule stated');
  assert.match(runbook, /names secrets only/i, 'names-only rule stated');
  assert.match(
    runbook,
    new RegExp('never read `' + ENV_LOCAL.replace(/\./g, '\\.') + '`', 'i'),
    'never-read env-file rule stated',
  );
  assert.match(runbook, /client-owned PRODUCTION[\s\S]{0,100}ap-south-1/i, 'production Mumbai rule');
  assert.match(runbook, /flagged Phase 2 staging-agent precondition/i, 'flagged staging-agent precondition heading/wording');
  assert.doesNotMatch(runbook, /never\s+(?:deletes?|touches?|removes?)\s+(?:any\s+)?(?:fixture\s+)?audit/i, 'runbook must not claim cleanup never deletes audit rows');
});

test('2. runbook Steps 0-2 cover prerequisites, 014 before verification, 13 JWT-off deploys, handler auth and CORS notes', () => {
  const i014 = runbook.indexOf('014_editors_knowledge_release.sql');
  const iVerify = runbook.indexOf('phase6_verification.sql');
  assert.ok(i014 !== -1, 'runbook must name 014_editors_knowledge_release.sql');
  assert.ok(iVerify !== -1, 'runbook must name phase6_verification.sql');
  assert.ok(i014 < iVerify, '014_editors_knowledge_release.sql must appear before phase6_verification.sql');

  for (const phrase of [
    'Success. No rows returned',
    'NOT A MIGRATION',
    'rollback',
    'PASS notices',
    'zero leftover rows',
    '001-013',
    'Migration **014 is new**',
    '22.18+',
    '24+',
    'v26.15.0',
    'type stripping',
    'START_HOOK_MODE',
    'TICKET_TOOL_MODE',
    'must be aligned',
    'phase5-admin@example.test',
    'phase5-manager@example.test',
    'phase5-agent@example.test',
    'phase5-viewer@example.test',
    'sarvam_org_id',
    'sarvam_workspace_id',
    'deployment_id',
    'seeded NULL',
    'active_version_patch_verified',
    'SARVAM_API_KEY` **server-side only** through the shared Sarvam deployment module',
    'admin-only',
    'server-side',
    'Auth admin API',
    'publishable `apikey`',
    'invokeDashboardFunction',
    'access-control-allow-origin: *',
    'access-control-allow-methods: POST, OPTIONS',
    'access-control-allow-headers: authorization, apikey, content-type',
    'preflight/CORS',
    'separately from 401/403',
    '405/auth',
    '204',
    '--no-verify-jwt',
    'Verify JWT',
    'Authorization: Bearer',
    'getUser',
    'active `profiles` row and allowed role',
    'https://<project-ref>.supabase.co/functions/v1/',
    'no scheduled job',
  ]) {
    assert.ok(runbook.includes(phrase), `runbook must include: ${phrase}`);
  }
  for (const fn of EDGE_FUNCTIONS) {
    assert.ok(
      runbook.includes(`supabase functions deploy ${fn} --no-verify-jwt`),
      `runbook must show deploy command for ${fn} with --no-verify-jwt`,
    );
  }
  assert.match(runbook, /handler-side `Authorization: Bearer` verification via Supabase Auth `getUser`/i, 'handler-side bearer verification explained');
  assert.match(runbook, /Every Phase 6 handler answers `OPTIONS` with \*\*204\*\* CORS headers/i, 'OPTIONS 204 CORS handler rule explained');
});

test('3. runbook Step 3 covers zero new packages, four pins, local build/sweep, env rule and honest BLOCKED handling', () => {
  for (const phrase of [
    '3A',
    '3B',
    '3C',
    'package legitimacy',
    'STACK.md',
    '`[ASSUMED]` packages and require human approval',
    '`next` **16.5.3**',
    '`react` **19.3.1**',
    '`react-dom` **19.3.1**',
    '`@supabase/supabase-js` **2.120.1**',
    'no devDependencies',
    'npm install --no-audit --no-fund',
    'npm run build',
    'out/',
    'out/catalog/index.html',
    'out/branches/index.html',
    'out/staff-hours/index.html',
    'out/publish/index.html',
    'out/agent/index.html',
    'out/settings/index.html',
    'NEXT_PUBLIC_SUPABASE_URL=https://<test-project-ref>.supabase.co',
    'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<publishable-key-from-dashboard>',
    'never the service-role key',
    'fresh `npm run build`',
    'fix-forward',
    'owning Phase 6 UI files',
    'Server Actions',
    'bundle secret sweep',
    'service_role',
    'SUPABASE_SERVICE_ROLE_KEY',
    'SARVAM_API_KEY',
    'sk_',
    'whsec_',
    'TOOL_SECRET',
    'CRON_SECRET',
    'zero matches',
    'only the two allowed',
    'test-project ref',
    'src/lib/browser-config.mjs',
    'BLOCKED',
    'do not fabricate results',
    'no hosted credentials',
    'Hosted static deploy',
  ]) {
    assert.ok(runbook.includes(phrase), `runbook must include: ${phrase}`);
  }
  assert.match(runbook, /env is read solely in `src\/lib\/browser-config\.mjs` as the sole env reader/i, 'sole env reader rule');
  assert.match(runbook, /registry\/network is unavailable[\s\S]{0,240}BLOCKED/i, 'registry failure recorded BLOCKED');
});

test('4. runbook Step 4 covers synthetic users, fixture rows, ordered cleanup, expected residuals and targeted cleanup', () => {
  for (const phrase of [
    'phase5-admin@example.test',
    'phase5-manager@example.test',
    'phase5-agent@example.test',
    'phase5-viewer@example.test',
    'phase6-*@example.test',
    'phase6_browser_fixture.sql',
    'phase6_browser_cleanup.sql',
    'then reload the fixture.',
    'single transaction',
    'test-project only',
    'synthetic only',
    'phase6_fixture',
    'Synthetic Phase 6 Branch',
    '+919000000061',
    'SyntheticBrand',
    'SyntheticSeries',
    'SyntheticNoUnit',
    'SyntheticWire',
    'SyntheticUnconfirmed',
    'Synthetic coil note',
    'Synthetic wire note',
    'Synthetic Phase 6 Holiday',
    '2099-12-31',
    'Synthetic Phase6 Staff One',
    'Synthetic Phase6 Staff Two',
    '+919000000062',
    '+919000000063',
    'business_hours',
    'never run this cleanup on production',
    'Fixture source rows first',
    'After those source deletes',
    '014/009 entity conventions',
    'does not decrement `catalog_version`',
    'knowledge_publications',
    'agents`/`agent_versions',
    'deactivate only',
    'Expected walkthrough residuals',
    'Optional targeted cleanup keyed to recorded ids',
    'never deletes `public.settings`, `public.profiles` or `auth` rows',
    'does not mutate `settings`, `auth`, `profiles`',
  ]) {
    assert.ok(runbook.includes(phrase), `runbook must include: ${phrase}`);
  }
  assert.match(runbook, /synthetic password[\s\S]{0,60}never committed/i, 'synthetic password never committed');
  assert.match(runbook, /Vercel Hobby[\s\S]{0,120}AR-2\/OPS-06/i, 'AR-2/OPS-06 host rule');
});

// ---------------------------------------------------------------------------
// Step 5 results matrix + state-agnostic parser
// ---------------------------------------------------------------------------

test('5. Step 5 has all 33 W6 rows once each with 4 cells and state-agnostic statuses; authoring env gate checks all Pending', () => {
  const header = '| ID | Item | Reported result | Status |';
  assert.ok(runbook.includes(header), 'results table header present');

  for (let i = 1; i <= 33; i += 1) {
    const id = `W6-${String(i).padStart(2, '0')}`;
    const matches = runbook.match(new RegExp(`\\b${id}\\b`, 'g')) || [];
    assert.equal(matches.length, 1, `${id} must appear exactly once in the runbook, found ${matches.length}`);
  }

  const rows = parseResultRows(runbook);
  assert.equal(rows.length, 33, `expected 33 W6 result rows, got ${rows.length}`);
  const ids = rows.map((row) => row.id);
  assert.deepEqual(ids, Array.from({ length: 33 }, (_, i) => `W6-${String(i + 1).padStart(2, '0')}`), 'W6 rows appear in order');

  const errors = validateResultRows(rows);
  assert.deepEqual(errors, [], `results table validation errors: ${errors.join('; ')}`);

  if (process.env.EXPECT_PENDING_ROWS === '1') {
    for (const row of rows) {
      assert.equal(row.cells[3], 'Pending', `${row.id} must be Pending in authored state`);
      assert.equal(row.cells[2], '', `${row.id} must have an empty reported result in authored state`);
    }
  }
});

test('6. results-table validator is state-agnostic and rejects malformed/mixed Pending rows', () => {
  const valid = [
    { id: 'W6-01', cells: ['W6-01', 'Item one', '', 'Pending'] },
    { id: 'W6-02', cells: ['W6-02', 'Item two', 'Observed pass detail', 'pass'] },
    { id: 'W6-03', cells: ['W6-03', 'Item three', 'Observed failure detail', 'fail'] },
    { id: 'W6-04', cells: ['W6-04', 'Item four', '', 'BLOCKED'] },
    { id: 'W6-05', cells: ['W6-05', 'Item five', 'Blocked: prerequisite missing', 'BLOCKED'] },
  ];
  assert.deepEqual(validateResultRows(valid), [], 'mixed valid states accepted');

  const invalidCases = [
    { id: 'W6-01', cells: ['W6-01', 'Item', '', 'Done'] },
    { id: 'W6-02', cells: ['W6-02', 'Item', 'observed', 'Pending'] },
    { id: 'W6-03', cells: ['W6-03', 'Item', '', 'pass'] },
    { id: 'W6-04', cells: ['W6-04', 'Item', 'not reported', 'fail'] },
    { id: 'W6-05', cells: ['W6-05', 'Item'] },
  ];
  for (const row of invalidCases) {
    const errors = validateResultRows([row]);
    assert.ok(errors.length > 0, `invalid row must be rejected: ${JSON.stringify(row.cells)}`);
  }
});

// ---------------------------------------------------------------------------
// Steps 6-8: manual Sarvam honesty, read-only SQL, results rules / DPDP
// ---------------------------------------------------------------------------

test('7. Steps 6-8 cover manual Sarvam/release honesty, read-only SELECT queries, results rules and DPDP external checklist', () => {
  for (const phrase of [
    'Sarvam agent-authoring API',
    'Sarvam UI paste',
    'Sarvam MCP session',
    'human OAuth',
    'reported integer',
    'quiet hour',
    'confirmation checkbox',
    'current call count',
    'pause → update',
    'Phase 2 Vobiz',
    'BLOCKED/Pending',
    'Never fabricate an `app_version` or provider status',
    'active_version_patch_verified = true',
    'recorded Phase 2 staging evidence',
    'operator SQL',
    'operator-managed procedural gate',
    'never set true by any Phase 6 RPC or UI path',
    'PostgREST',
    'out of Phase 6 scope',
    'safe default pause → update → resume',
  ]) {
    assert.ok(runbook.includes(phrase), `runbook must include: ${phrase}`);
  }

  const iStep7 = runbook.indexOf('## Step 7');
  const iStep8 = runbook.indexOf('## Step 8');
  assert.ok(iStep7 !== -1, 'Step 7 heading exists');
  assert.ok(iStep8 > iStep7, 'Step 8 follows Step 7');
  const step7 = runbook.slice(iStep7, iStep8);
  assert.doesNotMatch(
    step7,
    /\b(?:insert\s+into|delete\s+from|update\s+public\.|alter\s+table|drop\s+table)\b/i,
    'Step 7 read-only queries contain SELECT only',
  );
  assert.match(step7, /\bselect\b/i, 'Step 7 read-only queries use SELECT');
  for (const phrase of [
    'catalog_changes',
    'audit_log',
    'knowledge_publish',
    'agent_version_recorded',
    'knowledge_staging_tested',
    'settings_update',
    'agent_modes_update',
    'user_create',
    'user_update',
    'staff_update',
    "deployment_%",
    'knowledge_publications',
    'agents',
    'agent_versions',
    'active_version_patch_verified',
    'deployment_status',
    'catalog_version',
    'published_catalog_version',
    'No secret-value scan',
  ]) {
    assert.ok(step7.includes(phrase), `Step 7 read-only section must include: ${phrase}`);
  }

  const step8 = runbook.slice(iStep8);
  for (const phrase of [
    'Recording rules (honesty)',
    'Allowed Status values are only `Pending`, `pass`, `fail` or `BLOCKED`',
    'Every row is authored `Pending` with an empty Reported result cell',
    'Unreported items stay `Pending`/`OPEN`',
    'reported failures stay `fail`',
    'Never write `pass` without a reported observation',
    '`Pending` rows keep the Reported result cell empty',
    '`BLOCKED` may carry a short reason',
    'phase6_browser_cleanup.sql',
    'cleanup deletes only fixture-keyed `audit_log`/`catalog_changes` rows after the fixture source deletes',
    'never deletes `public.settings`, `public.profiles` or `auth` rows',
    'DPDP external checklist',
    'provider-side recordings',
    'Sarvam workspace',
    'retention',
    'flagged-audio archive',
    'export/off-project backup copies',
    'never claimed done without confirmation',
    'do not claim provider-side deletion',
    'reported confirmation',
    'Pending/BLOCKED',
    'Phase 7 owns follow-ups, automatic callbacks, transfers and real outbound dialling',
    'Phase 8 owns all pg_cron jobs, billing, reports, alerts, notification delivery and audio archive',
  ]) {
    assert.ok(runbook.includes(phrase), `Step 8 must include: ${phrase}`);
  }
});

// ---------------------------------------------------------------------------
// Privacy / hygiene scans
// ---------------------------------------------------------------------------

test('8. runbook, fixture, cleanup and test contain no secret-shaped literals, placeholders, cron schedule or env-file reads', () => {
  const files = [
    [RUNBOOK_PATH, runbook],
    [FIXTURE_PATH, fixture],
    [CLEANUP_PATH, cleanup],
    [TEST_PATH, read(TEST_PATH)],
  ];
  for (const [rel, content] of files) {
    for (const pattern of SECRET_PATTERNS) {
      assert.doesNotMatch(
        content,
        pattern,
        `${rel} must not contain a secret-shaped literal matching ${pattern}`,
      );
    }
    assert.doesNotMatch(content, PLACEHOLDER_RE, `${rel} must not contain an unfinished placeholder`);
    assert.ok(!content.includes(CRON_SCHEDULE), `${rel} must not contain ${CRON_SCHEDULE}`);
  }

  const strippedRunbook = runbook.replace(allowedEnvMentionRe, '');
  assert.ok(!strippedRunbook.includes(ENV_LOCAL), 'runbook may mention the env file only in the never-read/no-read rules');
  assert.match(runbook, allowedEnvMentionRe, 'runbook states the never-read env-file rule');

  for (const [rel, content] of [
    [FIXTURE_PATH, fixture],
    [CLEANUP_PATH, cleanup],
    [TEST_PATH, read(TEST_PATH)],
  ]) {
    assert.ok(!content.includes(ENV_LOCAL), `${rel} must not mention ${ENV_LOCAL}`);
  }
});

// ---------------------------------------------------------------------------
// Fixture / cleanup SQL static checks
// ---------------------------------------------------------------------------

test('9. fixture SQL is a synthetic non-migration with fixed markers and no settings/auth/profiles mutation', () => {
  const fixtureSql = stripSqlComments(fixture);
  assert.match(fixture, /NOT A MIGRATION/i, 'fixture must say NOT A MIGRATION');
  assert.match(fixture, /test[- ]project only/i, 'fixture must be test-project only');
  assert.match(fixture, /synthetic[- ]only/i, 'fixture must be synthetic only');

  const beginMatches = fixtureSql.match(/^\s*begin;\s*$/gim) || [];
  const commitMatches = fixtureSql.match(/^\s*commit;\s*$/gim) || [];
  assert.equal(beginMatches.length, 1, 'fixture opens exactly one transaction');
  assert.equal(commitMatches.length, 1, 'fixture commits exactly one transaction');

  const branchInserts = fixtureSql.match(/insert\s+into\s+public\.branches[\s\S]*?;/gi) || [];
  assert.equal(branchInserts.length, 1, 'fixture must insert one branch');
  const branch = branchInserts[0];
  for (const phrase of [
    FIXTURE_IDS.branch,
    'phase6_fixture',
    'Synthetic Phase 6 Branch',
    '+919000000061',
    'needs_confirmation',
    'on conflict do nothing',
  ]) {
    assert.ok(branch.includes(phrase), `branch insert must include ${phrase}`);
  }
  assert.ok(branch.includes('false'), 'branch insert sets needs_confirmation false');

  const catalogInserts = fixtureSql.match(/insert\s+into\s+public\.catalog_items[\s\S]*?;/gi) || [];
  assert.equal(catalogInserts.length, 4, 'fixture must insert four catalog items');
  for (const id of FIXTURE_IDS.catalog) {
    const row = catalogInserts.find((stmt) => stmt.includes(id));
    assert.ok(row, `catalog insert for ${id} exists`);
    assert.ok(row.includes('on conflict (id) do nothing'), `catalog insert ${id} uses on conflict (id) do nothing`);
  }
  const c602 = catalogInserts.find((stmt) => stmt.includes(FIXTURE_IDS.catalog[0]));
  for (const phrase of ['SyntheticBrand', 'SyntheticSeries', '123.45', 'per piece', "'Synthetic coil note'"]) {
    assert.ok(c602.includes(phrase), `catalog 0602 must include ${phrase}`);
  }
  assert.match(c602, /true,\s*null,\s*false,\s*false,\s*'Synthetic coil note',\s*false,\s*true/i, 'catalog 0602 price_approx true, confirmed, active');
  const c603 = catalogInserts.find((stmt) => stmt.includes(FIXTURE_IDS.catalog[1]));
  for (const phrase of ['SyntheticBrand', 'SyntheticNoUnit', '50', 'null', 'false', 'true']) {
    assert.ok(c603.includes(phrase), `catalog 0603 must include ${phrase}`);
  }
  const c604 = catalogInserts.find((stmt) => stmt.includes(FIXTURE_IDS.catalog[2]));
  for (const phrase of ['wires', 'SyntheticWire', "'Synthetic wire note'", 'true']) {
    assert.ok(c604.includes(phrase), `catalog 0604 must include ${phrase}`);
  }
  assert.match(c604, /array\['90',\s*'180'\]/, 'catalog 0604 wire pack sizes 90/180');
  const c605 = catalogInserts.find((stmt) => stmt.includes(FIXTURE_IDS.catalog[3]));
  for (const phrase of ['SyntheticUnconfirmed', 'Pending', '99', 'per piece', 'true']) {
    assert.ok(c605.includes(phrase), `catalog 0605 must include ${phrase}`);
  }

  const hoursInserts = fixtureSql.match(/insert\s+into\s+public\.business_hours[\s\S]*?;/gi) || [];
  assert.equal(hoursInserts.length, 1, 'fixture must insert one business_hours statement');
  const hours = hoursInserts[0];
  const dayRows = hours.match(/\(\s*([0-6])\s*,\s*'09:00'\s*,\s*'18:00'\s*,\s*(true|false)\s*\)/gi) || [];
  assert.equal(dayRows.length, 7, 'fixture seeds all seven days 0..6');
  assert.match(hours, /\(\s*0\s*,\s*'09:00'\s*,\s*'18:00'\s*,\s*true\s*\)/i, 'day 0 is closed');
  assert.ok(hours.includes('on conflict (day_of_week) do nothing'), 'business_hours uses on conflict (day_of_week) do nothing');

  const holidayInserts = fixtureSql.match(/insert\s+into\s+public\.holidays[\s\S]*?;/gi) || [];
  assert.equal(holidayInserts.length, 1, 'fixture must insert one holiday');
  assert.ok(holidayInserts[0].includes("'2099-12-31'"));
  assert.ok(holidayInserts[0].includes("'Synthetic Phase 6 Holiday'"));
  assert.ok(holidayInserts[0].includes('on conflict do nothing'));

  const staffInserts = fixtureSql.match(/insert\s+into\s+public\.staff_directory[\s\S]*?;/gi) || [];
  assert.equal(staffInserts.length, 2, 'fixture must insert two staff members');
  const s611 = staffInserts.find((stmt) => stmt.includes(FIXTURE_IDS.staff[0]));
  const s612 = staffInserts.find((stmt) => stmt.includes(FIXTURE_IDS.staff[1]));
  assert.ok(s611 && s612, 'both fixed staff ids present');
  for (const phrase of ['Synthetic Phase6 Staff One', 'Counter', '+919000000062', 'array[1, 2, 3, 4, 5, 6]', "'09:00'", "'18:00'", 'on conflict do nothing']) {
    assert.ok(s611.includes(phrase), `staff 0611 must include ${phrase}`);
  }
  for (const phrase of ['Synthetic Phase6 Staff Two', 'Counter', '+919000000063', 'array[1, 2, 3, 4, 5, 6]', "'09:00'", "'18:00'", 'on conflict do nothing']) {
    assert.ok(s612.includes(phrase), `staff 0612 must include ${phrase}`);
  }

  const phones = fixture.match(/\+\d+/g) || [];
  assert.ok(phones.length >= 3, 'fixture names synthetic phones');
  for (const phone of phones) {
    assert.match(phone, PHONE_ALLOWED_RE, `fixture phone must match +9190000000xx synthetic pattern, got ${phone}`);
  }
  for (const phone of ['+919000000061', '+919000000062', '+919000000063']) {
    assert.ok(fixture.includes(phone), `fixture uses synthetic phone ${phone}`);
  }

  assert.doesNotMatch(fixtureSql, /\binsert\s+into\s+(?:auth\.|public\.(?:settings|profiles))\b/i, 'fixture must not insert settings/auth/profiles');
  assert.doesNotMatch(fixtureSql, /\b(?:update\s+public\.|delete\s+from\s+public\.)\b/i, 'fixture must not update or delete rows');
  assert.doesNotMatch(fixtureSql, /\bdelete\s+from\b/i, 'fixture contains no deletes');

  const migrations = readdirSync(path.join(root, 'supabase/migrations'));
  for (const name of migrations) {
    assert.ok(!name.includes('phase6_browser'), `fixture/cleanup must not live under supabase/migrations (found ${name})`);
  }
});

test('10. cleanup SQL is marker-scoped, ordered source-then-audit/catalog, WHERE on every delete, no settings/profiles/auth deletes and documents residuals', () => {
  const cleanupSql = stripSqlComments(cleanup);
  assert.match(cleanup, /NOT A MIGRATION/i, 'cleanup must say NOT A MIGRATION');
  assert.match(cleanup, /test[- ]project only/i, 'cleanup must be test-project only');
  assert.match(cleanup, /synthetic[- ]only/i, 'cleanup must be synthetic only');

  const beginMatches = cleanupSql.match(/^\s*begin;\s*$/gim) || [];
  const commitMatches = cleanupSql.match(/^\s*commit;\s*$/gim) || [];
  assert.equal(beginMatches.length, 1, 'cleanup opens exactly one transaction');
  assert.equal(commitMatches.length, 1, 'cleanup commits exactly one transaction');

  for (const table of [
    'staff_directory',
    'business_hours',
    'holidays',
    'branches',
    'catalog_items',
    'audit_log',
    'catalog_changes',
  ]) {
    assert.match(cleanupSql, new RegExp(`delete\\s+from\\s+public\\.${table}\\b`, 'i'), `cleanup must delete from ${table}`);
  }

  const deletes = cleanupSql.match(/delete\s+from\s+[\s\S]*?;/gi) || [];
  assert.equal(deletes.length, 7, `cleanup should have exactly 7 delete statements, got ${deletes.length}`);
  for (const stmt of deletes) {
    assert.match(stmt, /\bwhere\b/i, 'every cleanup delete must have a WHERE clause');
    assert.doesNotMatch(stmt, /\bdelete\s+from\s+(?:auth\.|public\.(?:settings|profiles))\b/i, 'cleanup must not delete auth/settings/profiles rows');
  }
  assert.doesNotMatch(cleanupSql, /\bdelete\s+from\s+(?:auth\.|public\.(?:settings|profiles))\b/i, 'cleanup must never delete auth/settings/profiles rows');

  // Ordering: all fixture source deletes first, then audit_log, then catalog_changes.
  const sourceDeleteIndexes = [
    cleanupSql.search(/delete\s+from\s+public\.staff_directory\b/i),
    cleanupSql.search(/delete\s+from\s+public\.business_hours\b/i),
    cleanupSql.search(/delete\s+from\s+public\.holidays\b/i),
    cleanupSql.search(/delete\s+from\s+public\.branches\b/i),
    cleanupSql.search(/delete\s+from\s+public\.catalog_items\b/i),
  ];
  for (const idx of sourceDeleteIndexes) assert.ok(idx >= 0, 'fixture source delete exists');
  const iAuditDelete = cleanupSql.search(/delete\s+from\s+public\.audit_log\b/i);
  const iCatalogChangesDelete = cleanupSql.search(/delete\s+from\s+public\.catalog_changes\b/i);
  assert.ok(iAuditDelete > Math.max(...sourceDeleteIndexes), 'audit_log delete runs AFTER all fixture source deletes');
  assert.ok(iCatalogChangesDelete > Math.max(...sourceDeleteIndexes), 'catalog_changes delete runs AFTER all fixture source deletes');

  // Exact 014/009 entity conventions keyed to fixture markers.
  for (const phrase of [
    "entity = 'branches' and entity_id = '00000000-0000-4000-8000-000000000601'",
    "entity = 'business_hours' and entity_id in ('0', '1', '2', '3', '4', '5', '6')",
    "entity = 'holidays' and entity_id = '2099-12-31'",
    "before->>'brand' like 'Synthetic%'",
    "after->>'brand' like 'Synthetic%'",
    "'phase6_fixture'",
    "day_of_week between 0 and 6",
    "'Synthetic Phase6%'",
    "'Synthetic Phase 6%'",
    "'Synthetic%'",
  ]) {
    assert.ok(cleanupSql.includes(phrase) || cleanupSql.includes(phrase.replace(/\s+/g, ' ')), `cleanup must include marker/predicate: ${phrase}`);
  }
  for (const id of [FIXTURE_IDS.branch, ...FIXTURE_IDS.catalog, ...FIXTURE_IDS.staff]) {
    assert.ok(cleanupSql.includes(id), `cleanup must key on fixed id ${id}`);
  }
  for (const phone of ['+919000000062', '+919000000063']) {
    assert.ok(cleanup.includes(phone), `cleanup must name synthetic phone ${phone}`);
  }
  const phones = cleanup.match(/\+\d+/g) || [];
  assert.ok(phones.length >= 2, 'cleanup names synthetic phones');
  for (const phone of phones) {
    assert.match(phone, PHONE_ALLOWED_RE, `cleanup phone must match +9190000000xx synthetic pattern, got ${phone}`);
  }

  // Documentation of expected residuals, optional targeted cleanup and business-hours warning.
  for (const phrase of [
    'Expected walkthrough residuals',
    'settings.catalog_version',
    'knowledge_publications',
    'agents/agent_versions',
    'deactivate only',
    'does not decrement catalog_version',
    'Optional targeted cleanup SQL keyed to recorded ids',
    'recorded-publication-id',
    'recorded-app-id',
    'knowledge_publish',
    'agent_version_recorded',
    'knowledge_staging_tested',
    "'knowledge_publications'",
    'NEVER run this cleanup on production',
    'never deletes public.settings, public.profiles or auth',
  ]) {
    assert.ok(cleanup.includes(phrase), `cleanup header must document: ${phrase}`);
  }
  assert.doesNotMatch(cleanup, /never\s+deletes?[^\n]{0,80}audit/i, 'cleanup must not claim it never deletes audit rows');
});

test('11. flagged staging-agent prompt precondition, procedural-only active_version_patch_verified and OPTIONS/CORS separation are explicitly documented', () => {
  const precondSection = runbook.slice(
    runbook.indexOf('Flagged Phase 2 staging-agent precondition'),
    runbook.indexOf('Carried dependencies and deferrals'),
  );
  assert.ok(precondSection.length > 0, 'flagged precondition scope block exists');
  for (const phrase of [
    'AI-Inbound--c6b96606-9b6e',
    'user-directed Nagaraj prompt',
    'no AI/recording disclosure',
    'unconfirmed branch/phone/price specifics',
    'generated hook-off instructions',
    'explicit user/client acceptance',
    'confirmed-only agent knowledge',
    'stay Pending/BLOCKED',
  ]) {
    assert.ok(precondSection.includes(phrase), `flagged precondition block must include: ${phrase}`);
  }

  const proceduralSection = runbook.slice(
    runbook.indexOf('Known limitation (active PATCH)'),
    runbook.indexOf('Manual-assisted apply, no unattended API'),
  );
  assert.ok(proceduralSection.length > 0, 'procedural active-PATCH limitation block exists');
  for (const phrase of [
    'active_version_patch_verified',
    'default false',
    'operator-managed procedural gate', 'never set true by any Phase 6 RPC or UI path',
    'Frozen 006 originally granted authenticated managers/admins UPDATE on the settings row', '015_security_hardening.sql',
    'via PostgREST',
    'no Phase 6 column-level guard trigger is added',
    'safe default remains pause -> update -> resume',
  ]) {
    assert.ok(proceduralSection.includes(phrase), `procedural block must include: ${phrase}`);
  }

  const corsIndex = runbook.indexOf('CORS/preflight requirement and observation rule');
  assert.ok(corsIndex !== -1, 'CORS/preflight observation rule block exists');
  const corsSection = runbook.slice(corsIndex, corsIndex + 1200);
  for (const phrase of [
    'Every Phase 6 handler answers `OPTIONS` with **204** CORS headers',
    'access-control-allow-origin: *',
    'access-control-allow-methods: POST, OPTIONS',
    'access-control-allow-headers: authorization, apikey, content-type',
    'preflight/CORS behaviour separately from 401/403 auth failures',
    'before',
    '405/auth',
  ]) {
    assert.ok(corsSection.includes(phrase), `CORS block must include: ${phrase}`);
  }
});
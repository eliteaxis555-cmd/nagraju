// Zero-dependency static coverage, privacy, honesty, fixture/cleanup and
// results-matrix tests for the Phase 8 runbook (Plan 08-10).
// Reads committed local files from disk only; no network, database,
// environment-file reads or installed packages.
// Run with: node --test tests/phase8-runbook.test.mjs
//
// The results-table checks are state-agnostic by default so the same test stays
// green for the authored all-Pending state and later post-checkpoint mixed
// states. Task 1's authoring verify uses EXPECT_PENDING_ROWS=1 to additionally
// assert every W8 row is Pending with an empty result cell.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const RUNBOOK_PATH = 'docs/runbook-phase8.md';
const TEST_PATH = 'tests/phase8-runbook.test.mjs';
const FIXTURE_PATH = 'supabase/tests/phase8_browser_fixture.sql';
const CLEANUP_PATH = 'supabase/tests/phase8_browser_cleanup.sql';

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

const PHASE8_REQUIREMENTS = [
  'JOB-02', 'JOB-03', 'JOB-04', 'JOB-05', 'JOB-06', 'JOB-07', 'JOB-08',
  'JOB-09', 'JOB-10', 'PIPE-12', 'PIPE-13', 'PIPE-14', 'PIPE-15', 'WALLET-01',
  'WALLET-03', 'WALLET-04', 'UI-11', 'UI-12', 'PRIV-03', 'PRIV-06', 'OPS-03',
  'TICKET-04',
];

const MIGRATIONS = [
  '017_phase8_wallet_billing.sql',
  '018_phase8_jobs_alerts.sql',
  '019_phase8_reports.sql',
  '020_phase8_pipeline_jobs.sql',
  '021_phase8_guard_jobs.sql',
  '022_phase8_retention_archive.sql',
  '023_phase8_digest_backup.sql',
];

const VERIFICATION_SQL = [
  'phase8_wallet_verification.sql',
  'phase8_jobs_verification.sql',
  'phase8_reports_verification.sql',
  'phase8_pipeline_verification.sql',
  'phase8_guards_verification.sql',
  'phase8_retention_verification.sql',
  'phase8_backup_verification.sql',
];

const EDGE_FUNCTIONS = [
  'wallet-summary',
  'wallet-topup',
  'report-volume',
  'report-intents',
  'report-products',
  'report-outcomes',
  'report-unanswered',
  'report-capacity',
  'reconcile',
  'lost-call-check',
  'lost-call-import',
  'wallet-guard',
  'ticket-sla',
  'capacity-watch',
  'daily-maintenance',
  'audio-archive',
  'daily-digest',
  'weekly-export',
  'backup-export',
  'health',
  'heartbeat',
];

const EXISTING_ENTRIES = ['keep-warm', 'dispatch-due', 'retry-events'];

const FIXTURE_IDS = {
  contacts: [
    '00000000-0000-4000-8000-000000000801',
    '00000000-0000-4000-8000-000000000802',
    '00000000-0000-4000-8000-000000000803',
    '00000000-0000-4000-8000-000000000804',
  ],
  tickets: [
    '00000000-0000-4000-8000-000000000831',
    '00000000-0000-4000-8000-000000000832',
    '00000000-0000-4000-8000-000000000833',
    '00000000-0000-4000-8000-000000000834',
  ],
  calls: [
    '00000000-0000-4000-8000-000000000821',
    '00000000-0000-4000-8000-000000000822',
    '00000000-0000-4000-8000-000000000823',
    '00000000-0000-4000-8000-000000000824',
    '00000000-0000-4000-8000-000000000825',
    '00000000-0000-4000-8000-000000000826',
    '00000000-0000-4000-8000-000000000827',
    '00000000-0000-4000-8000-000000000828',
  ],
  followup: '00000000-0000-4000-8000-000000000811',
  phones: ['+919000000081', '+919000000082', '+919000000083', '+919000000084'],
  walletEntries: ['800841', '800842', '800843', '800844', '800845', '800846'],
};

const PHONE_ALLOWED_RE = /^\+9190000000\d{2}$/;
const UUID_8XX_RE = /00000000-0000-4000-8000-0000000008[0-9a-f]{2}/i;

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
    if (!/^W8-\d{2}$/.test(cells[0])) continue;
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

const migrations = readdirSync(path.join(root, 'supabase/migrations'));
const packageJson = JSON.parse(read('package.json'));

// ---------------------------------------------------------------------------
// Runbook banners, scope, deferrals, secrets/synthetic rules and Step 0-2
// ---------------------------------------------------------------------------

test('1. runbook has title, who-does-what/secrets/scope banners, routes, functions, Vault/setting names and accepted deviations', () => {
  for (const phrase of [
    'Phase 8 Runbook - Safety-Net Jobs, Wallet & Billing, Reports & Alerts',
    'Who does what:',
    'Secrets and privacy',
    'Scope and boundaries',
    'agent writes and commits',
    'migrations `017_phase8_wallet_billing.sql` through `023_phase8_digest_backup.sql`',
    'seven rolled-back verification SQL files',
    'non-production test project `wbuqyyyucicobxygadfq`',
    'encrypted Vault secret',
    'non-secret DB settings',
    'deploys all 21 new Phase 8 Edge Functions',
    'JWT verification disabled',
    'confirms Edge secret **names**',
    'non-secret observations only',
    'names secrets only',
    'Never paste, commit or log secret values',
    'SUPABASE_SERVICE_ROLE_KEY',
    'SARVAM_API_KEY',
    'TOOL_SECRET',
    'CRON_SECRET',
    'webhook signing secret',
    'SARVAM_WEBHOOK_SIGNING_SECRET',
    'RESEND_API_KEY',
    'RESEND_FROM_EMAIL',
    'DEVELOPER_BACKUP_EMAIL',
    'VOBIZ_AUTH_ID',
    'VOBIZ_AUTH_TOKEN',
    'passwords or access tokens',
    'real caller or staff phone numbers, names, transcripts, emails, OTP/card data',
    'synthetic test data: `+9190000000xx`',
    'Synthetic ...',
    '`phase8-*@example.test`',
    'only the two public build env names',
    'no other `NEXT_PUBLIC_*` env name exists',
    '`src/lib/browser-config.mjs` remains the sole env reader',
    'non-production test project',
    'PRODUCTION Supabase project MUST be created in Mumbai **`ap-south-1`** later',
    're-run there',
    'migrations **`017_phase8_wallet_billing.sql`** through **`023_phase8_digest_backup.sql`**',
    'frozen 001-016',
    '21 new Edge functions',
    '`keep-warm`, `dispatch-due` and `retry-events` Edge entries remain **unchanged**',
    'routes **`/credit`** (Credit) and **`/reports`** (Reports) with additive navigation entries only',
    'PDF shell redesign is **out of scope**',
    'prototype',
    'no `/billing` route',
    'Zero new packages are added',
    'four Phase 5 pins',
    'Tailwind, shadcn/ui, TanStack Table/Query/Virtual, react-hook-form, zod, Recharts, Lucide',
    '**not installed**',
    '`CRON_SECRET` is stored encrypted in Supabase Vault under secret name **`phase8_cron_secret`** and mirrored in Edge secret **`CRON_SECRET`**',
    'decrypted only at runtime by the `SECURITY DEFINER` dispatch helper for the `x-cron-secret` header',
    '**never in `cron.job` commands, migrations, tables, repo, logs or plaintext database secret settings**',
    '**`phase8_functions_base_url`**',
    '**`vobiz_cdr_enabled`**',
    'operator-set placeholder values only',
    '**Dual-store rotation:**',
    'The dispatcher **no-ops** when the Vault secret or `phase8_functions_base_url` is blank',
    'external monitor, Resend domain/sender verification, Vobiz CDR access and Sarvam analytics/recordings are **real provider results and operator facts, never fabricated**',
    'Phase 2 Vobiz/telephony and Phase 4 Sarvam console blockers remain tracked',
    'Vercel Hobby is the user-accepted licence-risk deviation **AR-2/OPS-06**',
    'host-neutral',
    'trailingSlash: true',
    'no rewrites',
    'no server functions',
    'no Vercel-specific code',
    'Sarvam stays **PAYG 4-concurrent accepted**',
    'WhatsApp is **not available**',
    'no provider cost or margin stored in the client database',
    'no notification inbox',
    'no destructive UI actions',
  ]) {
    assert.ok(runbook.includes(phrase), `runbook must include: ${phrase}`);
  }

  for (const route of ['/credit', '/reports', '/login', '/calls', '/call?id=<uuid>', '/contacts', '/tickets', '/followups', '/catalog', '/branches', '/staff-hours', '/publish', '/agent', '/settings']) {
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
    new RegExp('never read `' + ENV_LOCAL.replace(/\./g, '\\.') + '` for any step in this runbook', 'i'),
    'never-read env-file rule stated',
  );
  assert.match(runbook, /client-owned PRODUCTION[\s\S]{0,160}ap-south-1/i, 'production Mumbai rule');
  assert.doesNotMatch(runbook, /never\s+(?:deletes?|touches?|removes?)\s+(?:any\s+)?(?:fixture\s+)?audit/i, 'runbook must not claim cleanup never deletes audit rows');
});

test('2. runbook Steps 0-2 cover prerequisites, 017-023 paste order, seven verification SQLs, cron expectations, 21 JWT-off deploys, Vault/settings and auth/CORS rules', () => {
  const iStep1 = runbook.indexOf('## Step 1');
  const iStep2 = runbook.indexOf('## Step 2');
  assert.ok(iStep1 !== -1 && iStep2 > iStep1, 'Step 1 section exists before Step 2');
  const step1 = runbook.slice(iStep1, iStep2);
  const migrationIndexes = MIGRATIONS.map((file) => step1.indexOf(file));
  migrationIndexes.forEach((idx, i) => assert.ok(idx >= 0, `runbook Step 1 must name migration ${MIGRATIONS[i]}`));
  for (let i = 1; i < migrationIndexes.length; i += 1) {
    assert.ok(migrationIndexes[i - 1] < migrationIndexes[i], `migration paste order must place ${MIGRATIONS[i - 1]} before ${MIGRATIONS[i]}`);
  }
  const verificationIndexes = VERIFICATION_SQL.map((file) => step1.indexOf(file));
  verificationIndexes.forEach((idx, i) => {
    assert.ok(idx >= 0, `runbook Step 1 must name verification SQL ${VERIFICATION_SQL[i]}`);
    assert.ok(idx > migrationIndexes[migrationIndexes.length - 1], 'verification SQLs follow the migration paste order');
  });

  for (const file of VERIFICATION_SQL) {
    assert.ok(runbook.includes(file), `runbook must name verification SQL ${file}`);
  }

  for (const phrase of [
    'Success. No rows returned',
    'NOT A MIGRATION',
    'rollback',
    'PASS notices',
    'zero leftover rows',
    '001-016',
    'frozen 001-016',
    'Node **22.18+ / 24+ / 26**',
    'v26.15.0',
    'type stripping',
    'phase5-admin@example.test',
    'phase5-manager@example.test',
    'phase5-agent@example.test',
    'phase5-viewer@example.test',
    '`digest_enabled` **false**',
    '`digest_time` **null**',
    '`alert_email` **null**',
    '`alert_whatsapp` **null**',
    '`low_balance_amount` **null**',
    '`negative_grace` **null**',
    '`audio_mode` **`on_demand`**',
    '`audio_archive_cap_mb` **600**',
    '`purchased_concurrency_limit` **null**',
    '`transcript_retention_days` **null**',
    '`sla_hours` **null**',
    '`transfer_enabled` **false**',
    '`callback_auto_enabled` **false**',
    '`purchased_concurrency_limit` after confirming the Sarvam plan concurrency limit',
    '`transcript_retention_days` only if the client chooses',
    'expected 12 static `cron.job` rows',
    '`phase8-daily-digest` row is **absent while `digest_enabled` is false / `digest_time` is null**',
    '30 21 * * *',
    '21:30 UTC',
    '03:00 IST',
    '30 20 * * 6',
    'Sat 20:30 UTC',
    'Sunday 02:00 IST',
    'no secret value in `cron.job` commands',
    'commands omitted',
    'Vault UI',
    'vault.create_secret',
    'never record or print it',
    '`app.phase8_functions_base_url`',
    '`app.vobiz_cdr_enabled`',
    'public.phase8_runtime_config',
    '`phase8_functions_base_url`',
    '`vobiz_cdr_enabled`',
    'Dual-store rotation',
    'no-ops',
    '--no-verify-jwt',
    'Verify JWT',
    'handler-side `Authorization: Bearer` verification via Supabase Auth `getUser`',
    'active `profiles` row and role',
    '403',
    'constant time',
    'no Supabase JWT',
    'invokeDashboardFunction',
    'publishable `apikey`',
    'OPTIONS-aware misconfigured guard',
    '204',
    'access-control-allow-origin: *',
    'access-control-allow-methods: POST, OPTIONS',
    'access-control-allow-headers: authorization, apikey, content-type',
    'before any 405/auth check',
    '500 server_misconfigured',
    '405 Allow POST',
    'JSON-only constant misconfigured guard without `OPTIONS` handling',
    'OPTIONS 204 CORS preflight separately from cron JSON guard',
    'Resend is called over HTTPS',
    'SMTP ports 25/587',
    'provider_accepted',
    'not_configured',
    'not proof of inbox delivery',
    'https://<project-ref>.supabase.co/functions/v1/<function-name>',
  ]) {
    assert.ok(runbook.includes(phrase), `runbook must include: ${phrase}`);
  }

  for (const fn of EDGE_FUNCTIONS) {
    assert.ok(
      runbook.includes(`supabase functions deploy ${fn} --no-verify-jwt`),
      `runbook must show deploy command for ${fn} with --no-verify-jwt`,
    );
  }
  for (const fn of EXISTING_ENTRIES) {
    assert.ok(runbook.includes(fn), `runbook must name existing entry ${fn}`);
  }
  assert.match(runbook, /existing `keep-warm`, `dispatch-due` and `retry-events` Edge entries remain \*\*unchanged\*\*/i, 'existing three entries unchanged rule');
  assert.match(runbook, /deploy log|Deploy all 21 new functions with Supabase JWT verification disabled/i, '21 deploy count rule');
  assert.match(runbook, /insert into public\.phase8_runtime_config \(key, value\)/i, 'non-secret runtime config table write rule');
  assert.match(runbook, /values \('phase8_functions_base_url', 'https:\/\/wbuqyyyucicobxygadfq\.supabase\.co'\)/i, 'runtime config base URL origin row rule');
  assert.match(runbook, /values \('vobiz_cdr_enabled', 'off'\)/i, 'vobiz runtime config placeholder row rule');
  assert.doesNotMatch(runbook, /^\s*alter database postgres set app\./im, 'runbook must not instruct ALTER DATABASE app.* on hosted Supabase');
  assert.match(runbook, /permission denied 42501/i, 'runbook documents hosted ALTER DATABASE permission failure');
});

test('3. runbook Step 3 covers zero new packages, four pins, local build/sweep, env rule, forbidden literals and honest BLOCKED handling', () => {
  for (const phrase of [
    '3A',
    '3B',
    '3C',
    'zero new packages',
    'four pinned packages',
    '`next` **16.5.3**',
    '`react` **19.3.1**',
    '`react-dom` **19.3.1**',
    '`@supabase/supabase-js` **2.120.1**',
    'no devDependencies',
    '`[ASSUMED]` packages and require human approval',
    'npm install --no-audit --no-fund',
    'npm run build',
    'out/credit/index.html',
    'out/reports/index.html',
    'out/followups/index.html',
    'NEXT_PUBLIC_SUPABASE_URL=https://<test-project-ref>.supabase.co',
    'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<publishable-key-from-dashboard>',
    'never the service-role key',
    'fresh `npm run build`',
    'fix-forward',
    'owning Phase 8 files',
    'Server Actions',
    'cookies()',
    'rewrites',
    'no Vercel-specific code',
    'bundle secret sweep',
    'service_role',
    'SUPABASE_SERVICE_ROLE_KEY',
    'SARVAM_API_KEY',
    'sk_',
    'whsec_',
    'TOOL_SECRET',
    'CRON_SECRET',
    'RESEND_API_KEY',
    'VOBIZ_AUTH_TOKEN',
    'zero matches',
    'only the two allowed',
    'test-project ref',
    'src/lib/browser-config.mjs',
    'sole env reader',
    'BLOCKED',
    'do not fabricate results',
    'npm registry/network is unavailable',
    'Hosted static deploy',
    'Vercel Hobby',
    'AR-2/OPS-06',
    'host-neutral',
  ]) {
    assert.ok(runbook.includes(phrase), `runbook must include: ${phrase}`);
  }
  assert.match(runbook, /env is read solely in `src\/lib\/browser-config\.mjs` as the sole env reader/i, 'sole env reader rule');
  assert.match(runbook, /registry\/network is unavailable[\s\S]{0,240}BLOCKED/i, 'registry failure recorded BLOCKED');

  assert.deepEqual(
    Object.keys(packageJson.dependencies || {}).sort(),
    ['@supabase/supabase-js', 'next', 'react', 'react-dom'],
    'package.json must keep exactly four pinned dependencies',
  );
  assert.equal(packageJson.dependencies.next, '16.5.3');
  assert.equal(packageJson.dependencies.react, '19.3.1');
  assert.equal(packageJson.dependencies['react-dom'], '19.3.1');
  assert.equal(packageJson.dependencies['@supabase/supabase-js'], '2.120.1');
  assert.equal(packageJson.devDependencies, undefined, 'package.json must have no devDependencies');
});

test('4. runbook Step 4 covers fixture rows, pinned cleanup order, safe settings reset, residuals and targeted cleanup', () => {
  for (const phrase of [
    'phase8_browser_fixture.sql',
    'phase8_browser_cleanup.sql',
    'single transaction',
    'test-project only',
    'synthetic only',
    'on conflict (id) do nothing',
    'does not mutate `settings`, `auth` or `profiles`',
    'does not directly insert `notifications` or `job_runs`',
    'phase8_ticket_alert_trigger',
    'ticket_estimate_request`/`ticket_complaint`',
    'Fixture missed-call source rows:',
    'phase8-browser-%',
    'phase8_missed_call_sources` rows from a walkthrough synthetic CSV upload',
    'recorded-source-key',
    'Synthetic Phase8 Caller',
    'Synthetic Phase8 Do Not Call',
    'Synthetic Phase8 Product Enquirer',
    'Synthetic Phase8 Outside Vizag',
    '+919000000081',
    '+919000000082',
    '+919000000083',
    '+919000000084',
    '8000001',
    '2020-01-01',
    '800841',
    '800846',
    'PHASE8-BROWSER-SYNTHETIC',
    'never UUID wallet ids',
    'Synthetic Phase8 Unlisted Demo switch Rs 7777',
    'quoted_mismatch',
    'Synthetic Phase8 Telugu question',
    'Synthetic Phase 8 missed call follow-up',
    'Synthetic Phase 8 missed call task',
    'synthetic rate 10/min increment 60',
    'update public.settings set digest_enabled = false, digest_time = null, alert_email = null, alert_whatsapp = null, low_balance_amount = null, negative_grace = null, audio_mode = \'on_demand\', purchased_concurrency_limit = null, transcript_retention_days = null, transfer_enabled = false, callback_auto_enabled = false where id = 1;',
    'never deletes `public.settings`, `public.profiles` or `auth` rows',
    'Expected walkthrough residuals',
    'settings audit rows',
    'fixture audit rows are removed',
    'job_runs` / `job_dispatches` / notifications',
    'Storage backup objects',
    'Vault secret `phase8_cron_secret` and `cron.job` rows remain',
    'Optional targeted cleanup',
    'recorded-wallet-entry-id',
    'recorded-followup-id',
    'recorded-call-id',
    'Keep gates off by default',
  ]) {
    assert.ok(runbook.includes(phrase), `runbook must include: ${phrase}`);
  }

  const order = [
    '**Fixture notifications:**',
    '**Fixture wallet_entries:**',
    '**Fixture missed-call source rows:**',
    '**Fixture follow-ups:**',
    '**Fixture ticket_events:**',
    '**Fixture calls:**',
    '**Fixture tickets:**',
    '**Fixture contact_notes:**',
    '**Fixture contacts:**',
    '**Fixture rate:**',
    '**Fixture-keyed audit rows AFTER the source deletes:**',
    '**Safe settings reset',
  ];
  const indexes = order.map((marker) => runbook.indexOf(marker));
  indexes.forEach((idx, i) => assert.ok(idx >= 0, `cleanup order marker exists: ${order[i]}`));
  for (let i = 1; i < indexes.length; i += 1) {
    assert.ok(indexes[i - 1] < indexes[i], `cleanup order must place ${order[i - 1]} before ${order[i]}`);
  }
});

// ---------------------------------------------------------------------------
// Step 5 results matrix + state-agnostic parser
// ---------------------------------------------------------------------------

test('5. Step 5 has all 37 W8 rows once each with 4 cells, requirement/criteria coverage, state-agnostic statuses and authoring env gate', () => {
  const header = '| ID | Item | Reported result | Status |';
  assert.ok(runbook.includes(header), 'results table header present');

  for (let i = 1; i <= 37; i += 1) {
    const id = `W8-${String(i).padStart(2, '0')}`;
    const matches = runbook.match(new RegExp(`\\b${id}\\b`, 'g')) || [];
    assert.equal(matches.length, 1, `${id} must appear exactly once in the runbook, found ${matches.length}`);
  }

  const rows = parseResultRows(runbook);
  assert.equal(rows.length, 37, `expected 37 W8 result rows, got ${rows.length}`);
  const ids = rows.map((row) => row.id);
  assert.deepEqual(ids, Array.from({ length: 37 }, (_, i) => `W8-${String(i + 1).padStart(2, '0')}`), 'W8 rows appear in order');

  const errors = validateResultRows(rows);
  assert.deepEqual(errors, [], `results table validation errors: ${errors.join('; ')}`);

  if (process.env.EXPECT_PENDING_ROWS === '1') {
    for (const row of rows) {
      assert.equal(row.cells[3], 'Pending', `${row.id} must be Pending in authored state`);
      assert.equal(row.cells[2], '', `${row.id} must have an empty reported result in authored state`);
    }
  }

  const iStep5 = runbook.indexOf('## Step 5');
  const iStep6 = runbook.indexOf('## Step 6');
  assert.ok(iStep5 !== -1 && iStep6 > iStep5, 'Step 5 matrix section exists before Step 6');
  const matrix = runbook.slice(iStep5, iStep6);
  for (const req of PHASE8_REQUIREMENTS) {
    assert.ok(matrix.includes(req), `Step 5 matrix section must cover requirement ${req}`);
    assert.ok(runbook.includes(req), `runbook must cover requirement ${req}`);
  }
  for (const phrase of [
    'failed webhook event reprocessed up to 5 times then alerts',
    '15-minute reconcile backfills missing Sarvam interactions/failed deliveries',
    'hourly lost-call check correlates Vobiz CDR into missed-call follow-ups with weekly upload fallback',
    'pg_cron SQL guard -> pg_net POST with runtime x-cron-secret and explicit timeout -> Edge Function -> `job_runs` from `net._http_response` pattern',
    'UTC/IST correct',
    'missed/failed runs alerted',
    'external uptime monitor watches health endpoint because a paused project cannot alert on itself',
    'staff record wallet top-ups with reference and GST',
    'balance, days of credit left, per-call charges and top-up history',
    'alerts fire low/one-day/zero/grace',
    'inbound is never hard-stopped',
    'unconnected outbound calls are never charged',
    'no provider cost or margin is stored',
    'peak concurrency against 70% of the purchased limit',
    'cost per call',
    'daily maintenance purges raw payloads older than 7 days and old job logs',
    'alerts at 80% of database/storage',
    'flagged-only audio archive stays under cap evicting oldest unstarred first',
    'weekly export keeps 4 off-project copies',
    'daily digest sends only when enabled at the client-set time',
    'ticket/capacity/wallet guard jobs alert only within configured gates',
    '001-016 frozen',
    'seven phase8 verification SQL files',
    '12 static schedules',
    'dual-store rotation',
    'existing keep-warm, dispatch-due, retry-events entries unchanged',
    'four pins',
    'bundle sweep',
    'Static host redeploy',
    'safe settings reset',
    '1.5 s hold-to-confirm',
    'GST recorded on top-up',
    'negative_grace',
    'manager read-only',
    '360px',
    'nine report cards',
    'agent gets cards 1-7',
    'quoted_amount_not_published',
    '70% of purchased limit',
    'sla_hours',
    'x-cron-secret',
    'external uptime monitor',
    'retry-events',
    'wallet-guard',
    'ticket-sla',
    'capacity-watch',
    'daily-maintenance',
    'audio-archive',
    'daily-digest',
    'weekly-export',
    'Manual backup',
    'reconcile',
    'lost-call-check',
    'lost-call-import',
    'Resend/email honesty',
    'Safety net zone',
    'CSV formula guard',
    'visit next-7-days residual',
  ]) {
    assert.ok(matrix.includes(phrase), `Step 5 matrix must include: ${phrase}`);
  }
});

test('6. results-table validator is state-agnostic and rejects malformed/mixed Pending rows', () => {
  const valid = [
    { id: 'W8-01', cells: ['W8-01', 'Item one', '', 'Pending'] },
    { id: 'W8-02', cells: ['W8-02', 'Item two', 'Observed pass detail', 'pass'] },
    { id: 'W8-03', cells: ['W8-03', 'Item three', 'Observed failure detail', 'fail'] },
    { id: 'W8-04', cells: ['W8-04', 'Item four', '', 'BLOCKED'] },
    { id: 'W8-05', cells: ['W8-05', 'Item five', 'Blocked: prerequisite missing', 'BLOCKED'] },
  ];
  assert.deepEqual(validateResultRows(valid), [], 'mixed valid states accepted');

  const invalidCases = [
    { id: 'W8-01', cells: ['W8-01', 'Item', '', 'Done'] },
    { id: 'W8-02', cells: ['W8-02', 'Item', 'observed', 'Pending'] },
    { id: 'W8-03', cells: ['W8-03', 'Item', '', 'pass'] },
    { id: 'W8-04', cells: ['W8-04', 'Item', 'not reported', 'fail'] },
    { id: 'W8-05', cells: ['W8-05', 'Item'] },
  ];
  for (const row of invalidCases) {
    const errors = validateResultRows([row]);
    assert.ok(errors.length > 0, `invalid row must be rejected: ${JSON.stringify(row.cells)}`);
  }
});

// ---------------------------------------------------------------------------
// Steps 6-8: real provider honesty, read-only SQL, results rules
// ---------------------------------------------------------------------------

test('7. Steps 6-8 cover real provider honesty, read-only SELECT queries and results rules', () => {
  for (const phrase of [
    'Step 6 - Real provider checks and honesty procedure',
    'never fabricate provider, call, cron, email, archive, monitor or browser results',
    'Pending/BLOCKED',
    'keep gates off by default',
    'Sarvam staging analytics/recordings access',
    'Vobiz CDR API access or explicit fallback-only decision',
    'Resend verified sender/domain and operator-approved synthetic test recipients',
    'the dashboard cannot verify sender/domain or inbox delivery',
    'provider accepted is not inbox delivery',
    'External uptime monitor',
    'the dashboard cannot confirm external monitor setup',
    'a paused project cannot alert on itself',
    'Real recording/audio access and Phase 4 Sarvam console',
    'fallback upload remains fallback only',
    'reconcile backfill/delivery retry',
    'lost-call correlated missed-call followups',
    'audio archive copy/eviction',
    'daily digest',
    'weekly/manual backup',
    'no WhatsApp',
    'Phase 2 Vobiz/telephony',
    'Phase 4 Sarvam console',
    'gates stay off by default',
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
    /\b(?:insert\s+into|delete\s+from|update\s+public\.|alter\s+table|drop\s+table|truncate)\b/i,
    'Step 7 read-only queries contain SELECT only',
  );
  assert.match(step7, /\bselect\b/i, 'Step 7 read-only queries use SELECT');
  for (const phrase of [
    'cron.job',
    'jobname, schedule, active',
    'commands omitted',
    'never select Vault decrypted secret values',
    'vault.decrypted_secrets',
    'provider_configured',
    'delivery_status',
    'job_dispatches',
    'net._http_response',
    'status only',
    'storage.buckets',
    'storage.objects',
    'metadata',
    'no export contents',
    'alert_email_configured',
    'no PII',
    'synthetic ids',
    'phase8_cron_secret',
  ]) {
    assert.ok(step7.includes(phrase), `Step 7 read-only section must include: ${phrase}`);
  }
  assert.match(step7, /never print secret values or real PII/i, 'Step 7 PII/secret rule');

  const step8 = runbook.slice(iStep8);
  for (const phrase of [
    'Recording rules (honesty)',
    'Allowed Status values are only `Pending`, `pass`, `fail` or `BLOCKED`',
    'Every row is authored `Pending` with an empty Reported result cell',
    'Unreported items stay `Pending`',
    'reported failures stay `fail`',
    'Never write `pass` without a reported observation',
    '`Pending` rows keep the Reported result cell empty',
    '`BLOCKED` may carry a short reason',
    'state-agnostic by default',
    'EXPECT_PENDING_ROWS=1',
    'never fabricate a provider, email, cron, call or archive result',
    'Never record secret values',
    `never read \`${ENV_LOCAL}\` for any step in this runbook`,
    'Phase 2 Vobiz/telephony',
    'Phase 4 Sarvam console',
    'Phase 6 hosted/manual blockers',
    'AR-2/OPS-06',
    'PAYG 4-concurrent accepted',
    'WhatsApp is not available',
    'no provider cost or margin is stored',
    'no notification inbox',
    'no destructive UI actions',
    'no `/billing` route exists',
    'PDF shell migration is out of scope',
    'prototype is untouched',
    'Phase 9 owns go-live/acceptance',
    'cleanup residuals',
    'settings audit rows',
    'job_dispatches',
    'optional Storage backup objects',
    'Vault secret `phase8_cron_secret`',
    'DPDP',
    'do-not-call is honoured',
  ]) {
    assert.ok(step8.includes(phrase), `Step 8 must include: ${phrase}`);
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
  assert.ok(!strippedRunbook.includes(ENV_LOCAL), 'runbook may mention the env file only in the never-read rules');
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

test('9. fixture SQL is a synthetic non-migration with fixed markers/order, numeric wallet ids and no settings/auth/profiles/notifications/job_runs fabrication', () => {
  const fixtureSql = stripSqlComments(fixture);
  assert.match(fixture, /NOT A MIGRATION/i, 'fixture must say NOT A MIGRATION');
  assert.match(fixture, /test[- ]project only/i, 'fixture must be test-project only');
  assert.match(fixture, /synthetic[- ]only/i, 'fixture must be synthetic only');

  const beginMatches = fixtureSql.match(/^\s*begin;\s*$/gim) || [];
  const commitMatches = fixtureSql.match(/^\s*commit;\s*$/gim) || [];
  assert.equal(beginMatches.length, 1, 'fixture opens exactly one transaction');
  assert.equal(commitMatches.length, 1, 'fixture commits exactly one transaction');

  // Pinned FK-safe insert order: rates -> contacts -> tickets -> calls -> followups -> wallet_entries.
  const insertOrder = [
    'public.rates',
    'public.contacts',
    'public.tickets',
    'public.calls',
    'public.followups',
    'public.wallet_entries',
  ];
  let lastIndex = -1;
  for (const table of insertOrder) {
    const idx = fixtureSql.search(new RegExp(`insert\\s+into\\s+${table.replace('.', '\\.')}\\b`, 'i'));
    assert.ok(idx >= 0, `fixture inserts into ${table}`);
    assert.ok(idx > lastIndex, `fixture insert order must place ${table} after the prior table`);
    lastIndex = idx;
  }
  const insertTables = [...fixtureSql.matchAll(/insert\s+into\s+([a-z_.]+)/gi)].map((m) => m[1].toLowerCase());
  const uniqueInsertTables = [...new Set(insertTables)].sort();
  assert.deepEqual(
    uniqueInsertTables,
    ['public.calls', 'public.contacts', 'public.followups', 'public.rates', 'public.tickets', 'public.wallet_entries'],
    'fixture inserts only the six fixture tables',
  );

  const countInserts = (table) => (fixtureSql.match(new RegExp(`insert\\s+into\\s+${table.replace('.', '\\.')}\\b`, 'gi')) || []).length;
  assert.equal(countInserts('public.rates'), 1, 'fixture inserts one rate');
  assert.equal(countInserts('public.contacts'), 4, 'fixture inserts four contacts');
  assert.equal(countInserts('public.tickets'), 4, 'fixture inserts four tickets');
  assert.equal(countInserts('public.calls'), 8, 'fixture inserts eight calls');
  assert.equal(countInserts('public.followups'), 1, 'fixture inserts one followup');
  assert.equal(countInserts('public.wallet_entries'), 6, 'fixture inserts six wallet entries');

  const inserts = fixtureSql.match(/insert\s+into\s+public\.[a-z_]+[\s\S]*?;/gi) || [];
  assert.equal(inserts.length, 24, 'fixture has 24 insert statements');
  for (const stmt of inserts) {
    assert.ok(stmt.includes('on conflict (id) do nothing'), 'every fixture insert uses on conflict (id) do nothing');
  }

  for (const id of [...FIXTURE_IDS.contacts, ...FIXTURE_IDS.tickets, ...FIXTURE_IDS.calls, FIXTURE_IDS.followup]) {
    assert.ok(fixtureSql.includes(id), `fixture must use fixed synthetic id ${id}`);
  }

  const rateInsert = inserts.find((stmt) => /insert\s+into\s+public\.rates/i.test(stmt));
  for (const phrase of ['8000001', "'2020-01-01'", '10', '60']) {
    assert.ok(rateInsert.includes(phrase), `rate insert must include ${phrase}`);
  }

  const contactInserts = inserts.filter((stmt) => /insert\s+into\s+public\.contacts/i.test(stmt));
  assert.equal(contactInserts.length, 4);
  const contactCases = [
    [FIXTURE_IDS.contacts[0], '+919000000081', 'Synthetic Phase8 Caller', 'false'],
    [FIXTURE_IDS.contacts[1], '+919000000082', 'Synthetic Phase8 Do Not Call', 'true'],
    [FIXTURE_IDS.contacts[2], '+919000000083', 'Synthetic Phase8 Product Enquirer', 'false'],
    [FIXTURE_IDS.contacts[3], '+919000000084', 'Synthetic Phase8 Outside Vizag', 'false'],
  ];
  for (const [id, phone, name, dnc] of contactCases) {
    const stmt = contactInserts.find((s) => s.includes(id));
    assert.ok(stmt, `contact insert for ${id} exists`);
    for (const phrase of [id, phone, name, dnc]) {
      assert.ok(stmt.includes(phrase), `contact ${id} must include ${phrase}`);
    }
  }
  assert.match(contactInserts.find((s) => s.includes(FIXTURE_IDS.contacts[1])), /true\s*\)\s*on conflict/i, 'contact 0802 sets do_not_call true');
  assert.equal((fixtureSql.match(/'Synthetic Phase8 Do Not Call',\s*true/i) || []).length, 1, 'exactly one contact is do_not_call true');

  const ticketInserts = inserts.filter((stmt) => /insert\s+into\s+public\.tickets/i.test(stmt));
  assert.equal(ticketInserts.length, 4);
  const ticketCases = [
    [FIXTURE_IDS.tickets[0], 'estimate_request', 'Synthetic Phase 8 estimate request inside Vizag', '"site_in_vizag":"yes"'],
    [FIXTURE_IDS.tickets[1], 'estimate_request', 'Synthetic Phase 8 estimate request outside Vizag', '"site_in_vizag":"no"'],
    [FIXTURE_IDS.tickets[2], 'complaint', 'Synthetic Phase 8 complaint', 'Synthetic Phase 8 complaint detail'],
    [FIXTURE_IDS.tickets[3], 'product_followup', 'Synthetic Phase 8 product follow-up', '"product_category":"switches"'],
  ];
  for (const [id, type, summary, detail] of ticketCases) {
    const stmt = ticketInserts.find((s) => s.includes(id));
    assert.ok(stmt, `ticket insert for ${id} exists`);
    for (const phrase of [id, `'${type}'`, `'${summary}'`, detail]) {
      assert.ok(stmt.includes(phrase), `ticket ${id} must include ${phrase}`);
    }
  }

  const callInserts = inserts.filter((stmt) => /insert\s+into\s+public\.calls/i.test(stmt));
  assert.equal(callInserts.length, 8);
  const callCases = [
    [FIXTURE_IDS.calls[0], 'synthetic-phase8-branch-1', /120,\s*2,\s*20/, ["'branch_info'", "'info_given'", "'positive'", "'wires'", "'Polycab'", "'Etira'", "'Synthetic Phase 8 branch information call'"]],
    [FIXTURE_IDS.calls[1], 'synthetic-phase8-product-1', /60,\s*1,\s*10/, ["'product_enquiry'", "'ticket_created'", "'neutral'", "'switches'", "'Legrand'", "'Mylinc'"]],
    [FIXTURE_IDS.calls[2], 'synthetic-phase8-price-1', /180,\s*3,\s*30/, ["'price_enquiry'", "'info_given'", "'positive'", "'Anchor'", "'Roma Urban'"]],
    [FIXTURE_IDS.calls[3], 'synthetic-phase8-estimate-inside-1', /45,\s*1,\s*10/, ["'house_construction'", "'ticket_created'", "'neutral'", "'yes'", 'Synthetic Phase8 Vizag Site', 'Synthetic Phase 8 house wiring estimate inside Vizag']],
    [FIXTURE_IDS.calls[4], 'synthetic-phase8-estimate-outside-1', /240,\s*4,\s*40/, ["'house_construction'", "'ticket_created'", "'negative'", "'no'", 'Synthetic Phase8 Outside Vizag Site', 'Synthetic Phase 8 house construction estimate outside Vizag']],
    [FIXTURE_IDS.calls[5], 'synthetic-phase8-visit-1', /150,\s*3,\s*30/, ["'purchase_visit'", "'visit_planned'", "'lighting'", "'Tomorrow 11:00'", 'Synthetic Phase 8 planned visit call']],
    [FIXTURE_IDS.calls[6], 'synthetic-phase8-quote-mismatch-1', /90,\s*2,\s*20/, ["'price_enquiry'", "'Synthetic Phase8 Unlisted'", "'Demo'", "'Synthetic Phase8 Unlisted Demo switch Rs 7777'", "array['quoted_mismatch']", "'flagged'", "'Synthetic Phase 8 quoted mismatch call'"]],
    [FIXTURE_IDS.calls[7], 'synthetic-phase8-unanswered-te-1', /30,\s*1,\s*10/, ["'other'", "'abandoned'", "'te-IN'", 'Synthetic Phase8 Telugu question', 'వైర్ ధర ఎంత', "'Synthetic Phase 8 unanswered Telugu question call'"]],
  ];
  for (const [id, interactionId, durationRe, phrases] of callCases) {
    const stmt = callInserts.find((s) => s.includes(id));
    assert.ok(stmt, `call insert for ${id} exists`);
    assert.ok(stmt.includes(interactionId), `call ${id} must include interaction id ${interactionId}`);
    assert.match(stmt, durationRe, `call ${id} duration/billed/charge must match synthetic rate`);
    for (const phrase of phrases) {
      assert.ok(stmt.includes(phrase), `call ${id} must include ${phrase}`);
    }
  }
  for (const stmt of callInserts) {
    assert.match(stmt, /now\(\) - interval '/i, 'calls use recent started_at relative to now');
  }
  const visitTrue = callInserts.filter((s) => /planned visit call',\s*true,/i.test(s));
  assert.equal(visitTrue.length, 1, 'exactly one fixture call has visit_planned true');
  assert.ok(visitTrue[0].includes(FIXTURE_IDS.calls[5]), 'call 0826 is the planned visit');
  const mismatchCalls = callInserts.filter((s) => s.includes("array['quoted_mismatch']"));
  assert.equal(mismatchCalls.length, 1, 'exactly one fixture call carries quoted_mismatch review flag');
  assert.ok(mismatchCalls[0].includes(FIXTURE_IDS.calls[6]), 'call 0827 is the quoted mismatch call');
  assert.match(mismatchCalls[0], /review_flags[\s\S]*array\['quoted_mismatch'\][\s\S]*'flagged'/i, 'call 0827 sets review_flags quoted_mismatch and review_state flagged');
  assert.ok(!fixtureSql.includes('insert into public.catalog_items'), 'fixture must not mutate catalog rows for the quoted mismatch');

  const followupInsert = inserts.find((stmt) => /insert\s+into\s+public\.followups/i.test(stmt));
  for (const phrase of [
    FIXTURE_IDS.followup,
    "'missed_call'",
    "'scheduled'",
    "'manual'",
    FIXTURE_IDS.contacts[0],
    FIXTURE_IDS.calls[7],
    '+919000000081',
    "'Synthetic Phase 8 missed call follow-up'",
    "'Synthetic Phase 8 missed call task'",
  ]) {
    assert.ok(followupInsert.includes(phrase), `followup insert must include ${phrase}`);
  }

  const walletInserts = inserts.filter((stmt) => /insert\s+into\s+public\.wallet_entries/i.test(stmt));
  assert.equal(walletInserts.length, 6);
  const walletCases = [
    [FIXTURE_IDS.walletEntries[0], 'topup', '5000.00', '900.00', null],
    [FIXTURE_IDS.walletEntries[1], 'usage', '-20.00', '0', FIXTURE_IDS.calls[0]],
    [FIXTURE_IDS.walletEntries[2], 'usage', '-10.00', '0', FIXTURE_IDS.calls[1]],
    [FIXTURE_IDS.walletEntries[3], 'usage', '-30.00', '0', FIXTURE_IDS.calls[2]],
    [FIXTURE_IDS.walletEntries[4], 'adjustment', '50.00', '0', null],
    [FIXTURE_IDS.walletEntries[5], 'refund', '-5.00', '0', null],
  ];
  for (const [id, kind, amount, gst, callId] of walletCases) {
    const stmt = walletInserts.find((s) => new RegExp(`values \\(\\s*${id}\\b`).test(s));
    assert.ok(stmt, `wallet insert with numeric id ${id} exists`);
    for (const phrase of [id, `'${kind}'`, amount, gst, 'PHASE8-BROWSER-SYNTHETIC', 'Synthetic Phase 8']) {
      assert.ok(stmt.includes(phrase), `wallet entry ${id} must include ${phrase}`);
    }
    if (callId) assert.ok(stmt.includes(callId), `wallet usage ${id} must link fixture call ${callId}`);
  }
  assert.doesNotMatch(fixtureSql, /00000000-0000-4000-8000-00000000084[1-6]/, 'wallet_entries ids must never be UUIDs');

  // Synthetic phones only.
  const phones = fixture.match(/\+\d+/g) || [];
  assert.ok(phones.length >= 4, 'fixture names synthetic phones');
  for (const phone of phones) {
    assert.match(phone, PHONE_ALLOWED_RE, `fixture phone must match +9190000000xx synthetic pattern, got ${phone}`);
  }
  for (const phone of FIXTURE_IDS.phones) {
    assert.ok(fixture.includes(phone), `fixture uses synthetic phone ${phone}`);
  }

  // No settings/auth/profiles mutation, no notifications/job_runs fabrication, no updates/deletes.
  assert.doesNotMatch(fixtureSql, /\binsert\s+into\s+(?:auth\.|public\.(?:settings|profiles|notifications|job_runs))\b/i, 'fixture must not insert settings/auth/profiles/notifications/job_runs');
  assert.doesNotMatch(fixtureSql, /\b(?:update\s+public\.|delete\s+from\s+public\.)\b/i, 'fixture must not update or delete rows');
  assert.doesNotMatch(fixtureSql, /\bdelete\s+from\b/i, 'fixture contains no deletes');
  assert.ok(!/Bearer\s+[A-Za-z0-9._-]{10,}/i.test(fixture), 'no bearer literal');
  assert.match(fixture, /phase8_ticket_alert_trigger/, 'fixture documents the ticket-alert trigger side effect');
  assert.match(fixture, /expected side effect/i, 'fixture documents trigger-generated notifications as expected side effect');
  assert.match(cleanup, /phase8_missed_call_sources/, 'cleanup documents source-row cleanup/residual');
  assert.match(fixture, /Reload rule/i, 'fixture documents reload rule');

  for (const name of migrations) {
    assert.ok(!name.includes('phase8_browser'), `fixture/cleanup must not live under supabase/migrations (found ${name})`);
  }
});

test('10. cleanup SQL is marker-scoped, ordered, WHERE on every delete, safe reset, no settings/profiles/auth deletes and residuals documented', () => {
  const cleanupSql = stripSqlComments(cleanup);
  assert.match(cleanup, /NOT A MIGRATION/i, 'cleanup must say NOT A MIGRATION');
  assert.match(cleanup, /test[- ]project only/i, 'cleanup must be test-project only');
  assert.match(cleanup, /synthetic[- ]only/i, 'cleanup must be synthetic only');

  const beginMatches = cleanupSql.match(/^\s*begin;\s*$/gim) || [];
  const commitMatches = cleanupSql.match(/^\s*commit;\s*$/gim) || [];
  assert.equal(beginMatches.length, 1, 'cleanup opens exactly one transaction');
  assert.equal(commitMatches.length, 1, 'cleanup commits exactly one transaction');

  for (const table of [
    'notifications',
    'wallet_entries',
    'phase8_missed_call_sources',
    'followups',
    'ticket_events',
    'calls',
    'tickets',
    'contact_notes',
    'contacts',
    'rates',
    'audit_log',
  ]) {
    assert.match(cleanupSql, new RegExp(`delete\\s+from\\s+public\\.${table}\\b`, 'i'), `cleanup must delete from ${table}`);
  }

  const deletes = cleanupSql.match(/delete\s+from\s+[\s\S]*?;/gi) || [];
  assert.equal(deletes.length, 11, `cleanup should have exactly 11 delete statements, got ${deletes.length}`);
  for (const stmt of deletes) {
    assert.match(stmt, /\bwhere\b/i, 'every cleanup delete must have a WHERE clause');
    assert.doesNotMatch(stmt, /\bdelete\s+from\s+(?:auth\.|public\.(?:settings|profiles))\b/i, 'cleanup must not delete auth/settings/profiles rows');
  }
  assert.doesNotMatch(cleanupSql, /\bdelete\s+from\s+(?:auth\.|public\.(?:settings|profiles))\b/i, 'cleanup must never delete auth/settings/profiles rows');
  assert.doesNotMatch(cleanupSql, /\bdelete\s+from\s+public\.settings\b/i, 'cleanup must never delete settings rows');
  assert.doesNotMatch(cleanupSql, /\bdelete\s+from\s+(?:auth\.|public\.profiles)\b/i, 'cleanup must never delete profiles/auth rows');
  assert.doesNotMatch(cleanupSql, /00000000-0000-4000-8000-00000000084[1-6]/, 'cleanup wallet ids must be numeric, never UUIDs');

  // Ordering: notifications -> wallet_entries -> phase8_missed_call_sources ->
  // followups -> ticket_events -> calls -> tickets -> contact_notes ->
  // contacts -> rates -> audit_log.
  const orderTables = [
    'notifications',
    'wallet_entries',
    'phase8_missed_call_sources',
    'followups',
    'ticket_events',
    'calls',
    'tickets',
    'contact_notes',
    'contacts',
    'rates',
    'audit_log',
  ];
  const deleteIndexes = orderTables.map((table) => cleanupSql.search(new RegExp(`delete\\s+from\\s+public\\.${table}\\b`, 'i')));
  for (let i = 0; i < deleteIndexes.length; i += 1) {
    assert.ok(deleteIndexes[i] >= 0, `delete for ${orderTables[i]} exists`);
    if (i > 0) {
      assert.ok(deleteIndexes[i - 1] < deleteIndexes[i], `cleanup order must place ${orderTables[i - 1]} before ${orderTables[i]}`);
    }
  }

  // Settings safety update: exactly one update, exact listed fields on id 1, after deletes.
  const updates = cleanupSql.match(/update\s+public\.settings[\s\S]*?;/gi) || [];
  assert.equal(updates.length, 1, 'cleanup runs exactly one settings safety update');
  const updateStmt = updates[0];
  assert.match(
    updateStmt,
    /update\s+public\.settings\s+set\s+digest_enabled\s*=\s*false,\s*digest_time\s*=\s*null,\s*alert_email\s*=\s*null,\s*alert_whatsapp\s*=\s*null,\s*low_balance_amount\s*=\s*null,\s*negative_grace\s*=\s*null,\s*audio_mode\s*=\s*'on_demand',\s*purchased_concurrency_limit\s*=\s*null,\s*transcript_retention_days\s*=\s*null,\s*transfer_enabled\s*=\s*false,\s*callback_auto_enabled\s*=\s*false\s+where\s+id\s*=\s*1\s*;/i,
    'cleanup resets exactly the listed Phase 8 gate fields on id = 1',
  );
  assert.doesNotMatch(updateStmt, /sla_hours|audio_archive_cap_mb|large_order_rule_confirmed|transfer_number|callback_start|callback_end|callback_days/i, 'settings reset must not clear unrelated fields');
  const iUpdate = cleanupSql.search(/update\s+public\.settings\b/i);
  assert.ok(iUpdate > deleteIndexes[deleteIndexes.length - 1], 'settings safety reset runs AFTER fixture audit deletes');

  // Exact markers keyed to fixture rows.
  for (const phrase of [
    "ref_id in (",
    "dedupe_key like 'phase8_fixture_%'",
    "body like 'Synthetic Phase 8%'",
    'id in (800841, 800842, 800843, 800844, 800845, 800846)',
    "reference = 'PHASE8-BROWSER-SYNTHETIC'",
    "note like 'Synthetic Phase 8%'",
    `id = '${FIXTURE_IDS.followup}'`,
    'source_call_id in (',
    'contact_id in (',
    'ticket_id in (',
    'call_id in (',
    'interaction_id like \'synthetic-phase8-%\'',
    'summary like \'Synthetic Phase 8%\'',
    'phone_e164 in (\'+919000000081\', \'+919000000082\', \'+919000000083\', \'+919000000084\')',
    "name like 'Synthetic Phase8%'",
    'where id = 8000001',
    "entity in ('call', 'followup', 'contact', 'ticket')",
    'entity_id in (',
    "source_key like 'phase8-browser-%'",
    "source_key like 'synthetic-phase8-%'",
    "source_key like 'phase8-fixture-%'",
  ]) {
    assert.ok(cleanupSql.includes(phrase), `cleanup must include marker/predicate: ${phrase}`);
  }
  for (const id of [...FIXTURE_IDS.contacts, ...FIXTURE_IDS.tickets, ...FIXTURE_IDS.calls, FIXTURE_IDS.followup]) {
    assert.ok(cleanupSql.includes(id), `cleanup must key on fixed id ${id}`);
  }
  for (const table of ['notifications', 'followups', 'ticket_events', 'calls', 'tickets', 'contact_notes', 'contacts', 'phase8_missed_call_sources']) {
    const stmt = deletes.find((s) => new RegExp(`delete\\s+from\\s+public\\.${table}\\b`, 'i').test(s));
    assert.ok(stmt, `delete statement for ${table} exists`);
    assert.ok(stmt.includes('where'), `delete statement for ${table} has WHERE`);
  }
  const auditDelete = deletes.find((stmt) => /delete\s+from\s+public\.audit_log/i.test(stmt));
  assert.ok(auditDelete, 'audit delete exists');
  assert.ok(!auditDelete.includes('settings'), 'audit delete must never predicate on settings audit content');
  assert.ok(!/\baction\s*=/i.test(auditDelete), 'audit delete must not predicate on audit actions');
  for (const id of [...FIXTURE_IDS.contacts, ...FIXTURE_IDS.tickets, ...FIXTURE_IDS.calls, FIXTURE_IDS.followup]) {
    assert.ok(auditDelete.includes(id), `audit delete must include fixture id ${id}`);
  }

  for (const phone of FIXTURE_IDS.phones) {
    assert.ok(cleanup.includes(phone), `cleanup must name synthetic phone ${phone}`);
  }
  const phones = cleanup.match(/\+\d+/g) || [];
  assert.ok(phones.length >= 4, 'cleanup names synthetic phones');
  for (const phone of phones) {
    assert.match(phone, PHONE_ALLOWED_RE, `cleanup phone must match +9190000000xx synthetic pattern, got ${phone}`);
  }

  // Documentation of expected residuals, optional targeted cleanup and safety notes.
  for (const phrase of [
    'Expected walkthrough residuals',
    'settings audit rows created during the walkthrough remain',
    'fixture audit rows are deleted',
    'job_runs / job_dispatches / notifications for non-fixture',
    'Storage backup objects',
    'Vault secret phase8_cron_secret and cron.job rows remain',
    'Optional targeted cleanup SQL',
    'recorded-wallet-entry-id',
    'recorded-source-key',
    'recorded-followup-id',
    'recorded-call-id',
    'phase8_missed_call_sources rows from a walkthrough synthetic CSV upload',
    'Trigger side effect note',
    'safe on re-run',
    'NEVER deletes public.settings, public.profiles or auth rows',
    'never modifies profiles/auth rows',
  ]) {
    assert.ok(cleanup.includes(phrase), `cleanup header must document: ${phrase}`);
  }
  assert.doesNotMatch(
    cleanup,
    /never\s+(?:deletes?|touches?|removes?)\s+(?:any\s+)?(?:fixture\s+)?audit/i,
    'cleanup must not claim it never deletes audit rows',
  );
});

test('11. requirement coverage, zero new dependencies and Vault/setting placeholder-only constraints are pinned', () => {
  for (const req of PHASE8_REQUIREMENTS) {
    assert.ok(runbook.includes(req), `runbook must cover requirement ${req}`);
  }
  assert.deepEqual(
    Object.keys(packageJson.dependencies || {}).sort(),
    ['@supabase/supabase-js', 'next', 'react', 'react-dom'],
    'no new dependencies are added',
  );
  assert.equal(packageJson.devDependencies, undefined, 'no devDependencies are added');

  assert.match(runbook, /phase8_cron_secret[\s\S]{0,240}never in `cron\.job` commands/i, 'Vault secret never in cron commands rule');
  assert.match(runbook, /Vault secret[\s\S]{0,240}Edge secret `CRON_SECRET`/i, 'Vault + Edge dual store rule');
  assert.match(runbook, /app\.phase8_functions_base_url[\s\S]{0,160}app\.vobiz_cdr_enabled/i, 'non-secret DB setting placeholder names');
  assert.match(runbook, /test-project only|non-production test project/i, 'test project only rule');
  assert.match(runbook, /no `vault\.decrypted_secrets` selection|never select Vault decrypted secret values/i, 'never select decrypted Vault secret values');
});

// Zero-dependency static coverage, privacy, honesty and synthetic-fixture tests
// for the Phase 7 runbook (Plan 07-07). Reads committed local files from disk
// only; no network, database, environment-file reads or installed packages.
// Run with: node --test tests/phase7-runbook.test.mjs
//
// The results-table checks are state-agnostic by default so the same test stays
// green for the authored all-Pending state and later post-checkpoint mixed
// states. Task 1's authoring verify uses EXPECT_PENDING_ROWS=1 to additionally
// assert every W7 row is Pending with an empty result cell.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const RUNBOOK_PATH = 'docs/runbook-phase7.md';
const TEST_PATH = 'tests/phase7-runbook.test.mjs';
const FIXTURE_PATH = 'supabase/tests/phase7_browser_fixture.sql';
const CLEANUP_PATH = 'supabase/tests/phase7_browser_cleanup.sql';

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
  'followups-create',
  'followups-update',
  'followups-call',
  'transfer-settings-update',
  'dispatch-due',
  'transfer-sync',
];

const FIXTURE_IDS = {
  contacts: [
    '00000000-0000-4000-8000-000000000701',
    '00000000-0000-4000-8000-000000000702',
    '00000000-0000-4000-8000-000000000703',
  ],
  ticket: '00000000-0000-4000-8000-000000000731',
  calls: [
    '00000000-0000-4000-8000-000000000721',
    '00000000-0000-4000-8000-000000000722',
    '00000000-0000-4000-8000-000000000723',
  ],
  followups: [
    '00000000-0000-4000-8000-000000000711',
    '00000000-0000-4000-8000-000000000712',
    '00000000-0000-4000-8000-000000000713',
    '00000000-0000-4000-8000-000000000714',
    '00000000-0000-4000-8000-000000000715',
    '00000000-0000-4000-8000-000000000716',
  ],
  notificationRef: '00000000-0000-4000-8000-000000000716',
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
    if (!/^W7-\d{2}$/.test(cells[0])) continue;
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

test('1. runbook has title, who-does-what/secrets/scope banners, routes, functions, deferrals and accepted deviations', () => {
  for (const phrase of [
    'Phase 7 Runbook - Follow-ups, Callbacks & Transfers',
    'Vercel Hobby',
    'AR-2/OPS-06',
    'host-neutral',
    'trailingSlash',
    'no rewrites',
    'no server functions',
    'zero new packages',
    'No new packages are added',
    'PAYG accepted',
    'wbuqyyyucicobxygadfq',
    'ap-south-1',
    'non-production',
    'phase5-*@example.test',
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
    'Phase 7 creates no pg_cron schedule',
    'no `job_runs` rows',
    'Phase 8 owns scheduling, `retry-events`, `reconcile`, `lost-call-check`, wallet/billing, reports, notification delivery and audio archive',
    'No unattended Sarvam agent-authoring API exists; publish-to-agent remains manual-assisted.',
    'Phase 6 `knowledge-publish` additively renders transfer hours/number only when settings are complete and otherwise emits `TRANSFER_OFF`',
    'Phase 2 Vobiz',
    'Phase 4 Sarvam console',
    'Phase 6 hosted/manual blockers',
    'Automatic callbacks and transfers stay OFF by default',
    'never leave a gate on after a controlled test',
  ]) {
    assert.ok(runbook.includes(phrase), `runbook must include: ${phrase}`);
  }

  for (const route of ['/followups', '/login', '/calls', '/contacts', '/tickets', '/call?id=<uuid>', '/catalog', '/branches', '/staff-hours', '/publish', '/agent', '/settings']) {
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
  assert.match(runbook, /client-owned PRODUCTION[\s\S]{0,120}ap-south-1/i, 'production Mumbai rule');
  assert.match(runbook, /Flagged Phase 2 staging-agent precondition/i, 'flagged staging-agent precondition heading/wording');
  assert.doesNotMatch(runbook, /never\s+(?:deletes?|touches?|removes?)\s+(?:any\s+)?(?:fixture\s+)?audit/i, 'runbook must not claim cleanup never deletes audit rows');
});

test('2. runbook Steps 0-2 cover prerequisites, 016 before verification, six JWT-off deploys, handler auth, CORS guard and operator recipes', () => {
  const i016 = runbook.indexOf('016_followups_callbacks_transfers.sql');
  const iVerify = runbook.indexOf('phase7_verification.sql');
  assert.ok(i016 !== -1, 'runbook must name 016_followups_callbacks_transfers.sql');
  assert.ok(iVerify !== -1, 'runbook must name phase7_verification.sql');
  assert.ok(i016 < iVerify, '016_followups_callbacks_transfers.sql must appear before phase7_verification.sql');

  for (const phrase of [
    'Success. No rows returned',
    'NOT A MIGRATION',
    'rollback',
    'PASS notices',
    'zero leftover rows',
    '001-015',
    'Migration **016 is new**',
    'paste order 16',
    'after 014/015',
    '015_security_hardening.sql',
    '22.18+',
    '24+',
    'v26.15.0',
    'type stripping',
    'phase5-admin@example.test',
    'phase5-manager@example.test',
    'phase5-agent@example.test',
    'phase5-viewer@example.test',
    'callback_auto_enabled',
    'transfer_enabled',
    'transfer_number',
    'transfer_start',
    'transfer_end',
    'transfer_days',
    'large_order_rule_confirmed',
    'authenticated column SELECT excludes',
    'v_transfer_settings_admin',
    '--no-verify-jwt',
    'Verify JWT',
    'handler-side `Authorization: Bearer` verification via Supabase Auth `getUser`',
    'active `profiles` row and role',
    '403 `forbidden`',
    'constant time',
    'no Supabase JWT',
    'invokeDashboardFunction',
    'publishable `apikey`',
    'OPTIONS-aware misconfigured guard',
    'access-control-allow-origin: *',
    'access-control-allow-methods: POST, OPTIONS',
    'access-control-allow-headers: authorization, apikey, content-type',
    '204',
    'before** any 405/auth check',
    '500 JSON `server_misconfigured`',
    'JSON-only 500 `server_misconfigured` guard without `OPTIONS`',
    'preflight/CORS behaviour separately from 401/403 auth failures',
    'blank `SARVAM_API_KEY`',
    'provider_not_configured',
    'x-cron-secret',
    'no pg_cron schedule',
    'https://<project-ref>.supabase.co/functions/v1/',
    'POST https://<test-project-ref>.supabase.co/functions/v1/transfer-sync',
    'apikey: <publishable key>',
    'Authorization: Bearer <user access token>',
    'JSON body `{}`',
    '{days: 1..7}',
    'POST https://<test-project-ref>.supabase.co/functions/v1/dispatch-due',
    'x-cron-secret: <CRON_SECRET value from operator secret store - never paste into chat or repo>',
    'observed response counts/status only',
    'never request header values',
    'gate_open',
    'dialed',
    'reason: "auto_disabled"',
    'no `provider_configured` field',
    'provider_configured` false',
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
  assert.match(runbook, /The five browser-facing Phase 7 entries[\s\S]{0,120}use an OPTIONS-aware misconfigured guard/i, 'OPTIONS-aware browser guard rule explained');
  assert.match(runbook, /never enable either gate for live use without the Step 6 prerequisites/i, 'gate enable honesty rule stated');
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
    'out/followups/index.html',
    'out/catalog/index.html',
    'out/settings/index.html',
    'NEXT_PUBLIC_SUPABASE_URL=https://<test-project-ref>.supabase.co',
    'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<publishable-key-from-dashboard>',
    'never the service-role key',
    'fresh `npm run build`',
    'fix-forward',
    'owning Phase 7 files',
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

test('4. runbook Step 4 covers fixture rows, pinned cleanup order, expected residuals, targeted cleanup and gates off', () => {
  for (const phrase of [
    'phase7_browser_fixture.sql',
    'phase7_browser_cleanup.sql',
    'then reload the fixture.',
    'single transaction',
    'test-project only',
    'synthetic only',
    'NOT A MIGRATION',
    'does not mutate `settings`, `auth`, `profiles`',
    'Synthetic Phase7 Caller',
    'Synthetic Phase7 Do Not Call',
    'Synthetic Phase7 Needs Time',
    '+919000000071',
    '+919000000072',
    '+919000000073',
    'Synthetic Phase 7 callback ticket',
    'synthetic-phase7-inbound-1',
    'synthetic-phase7-transfer-1',
    'synthetic-phase7-rering-1',
    'Today 10:30',
    'No particular time',
    'Synthetic Phase 7 message follow-up',
    'abandoned call under 10 seconds',
    'Synthetic Phase 7 manual follow-up',
    'Synthetic Phase 7 missed callback',
    'Synthetic Phase 7 missed notice',
    'one_open_callback',
    'one_followup_per_call_kind',
    'Fixture notification',
    'Fixture calls',
    'Fixture follow-ups',
    'Fixture ticket_events',
    'Fixture tickets',
    'Fixture contact_notes',
    'Fixture contacts',
    'Fixture-keyed audit rows AFTER the source deletes',
    'Force safety gates off without deleting the settings row',
    'never deletes `public.settings`, `public.profiles` or `auth` rows',
    'transfer_settings_update',
    'Expected walkthrough residuals',
    'Optional targeted cleanup keyed to recorded ids',
    'recorded-followup-id',
    'recorded-call-id',
    'Keep automatic callbacks and transfers OFF during the walkthrough',
  ]) {
    assert.ok(runbook.includes(phrase), `runbook must include: ${phrase}`);
  }

  const order = [
    '**Fixture notification:**',
    '**Fixture calls:**',
    '**Fixture follow-ups:**',
    '**Fixture ticket_events:**',
    '**Fixture tickets:**',
    '**Fixture contact_notes:**',
    '**Fixture contacts:**',
    '**Fixture-keyed audit rows AFTER the source deletes:**',
    '**Force safety gates off without deleting the settings row:**',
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

test('5. Step 5 has all 36 W7 rows once each with 4 cells and state-agnostic statuses; authoring env gate checks all Pending', () => {
  const header = '| ID | Item | Reported result | Status |';
  assert.ok(runbook.includes(header), 'results table header present');

  for (let i = 1; i <= 36; i += 1) {
    const id = `W7-${String(i).padStart(2, '0')}`;
    const matches = runbook.match(new RegExp(`\\b${id}\\b`, 'g')) || [];
    assert.equal(matches.length, 1, `${id} must appear exactly once in the runbook, found ${matches.length}`);
  }

  const rows = parseResultRows(runbook);
  assert.equal(rows.length, 36, `expected 36 W7 result rows, got ${rows.length}`);
  const ids = rows.map((row) => row.id);
  assert.deepEqual(ids, Array.from({ length: 36 }, (_, i) => `W7-${String(i + 1).padStart(2, '0')}`), 'W7 rows appear in order');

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
  for (const phrase of [
    'all five Phase 7 success criteria and nine requirements',
    'FOLLOW-01',
    'FOLLOW-02',
    'FOLLOW-04',
    'FOLLOW-05',
    'FOLLOW-06',
    'FOLLOW-07',
    'FOLLOW-08',
    'FOLLOW-09',
    'UI-06',
    'Success. No rows returned',
    'phase7_verification',
    '--no-verify-jwt',
    'OPTIONS-aware misconfigured guard 204 CORS',
    'cron-only JSON 500 guard without OPTIONS',
    'zero new dependencies',
    'out/',
    '/followups/index.html',
    'bundle secret sweep',
    'Today callbacks-due/missed',
    'Today AND `/followups`',
    'Today and `/followups`',
    'auto-off gate notice',
    'requested_due_at',
    'overdue',
    'one_open_callback',
    'supersedes older open callback',
    'OPTIONS preflight 204 CORS headers observed separately from direct API 401/403',
    'v_transfer_settings_admin',
    'transfer_number',
    'gate_open false/dialed 0',
    'Record result',
    'Connected/Not connected',
    'result_outcome',
    'callback_missed',
    'transfer-sync',
    'dispatch-due',
    'hook-full rota',
    'ring-out/voicemail counts failed',
    'do_not_call',
    'contact-erase',
    'business-number caller ID',
    'same-agent inbound+outbound dialling with call_type callback',
    'BLOCKED',
    'never fabricated',
    'AR-2/OPS-06',
    'PAYG accepted',
    'no confirmed-only agent knowledge',
  ]) {
    assert.ok(matrix.includes(phrase), `Step 5 matrix must include: ${phrase}`);
  }
});

test('6. results-table validator is state-agnostic and rejects malformed/mixed Pending rows', () => {
  const valid = [
    { id: 'W7-01', cells: ['W7-01', 'Item one', '', 'Pending'] },
    { id: 'W7-02', cells: ['W7-02', 'Item two', 'Observed pass detail', 'pass'] },
    { id: 'W7-03', cells: ['W7-03', 'Item three', 'Observed failure detail', 'fail'] },
    { id: 'W7-04', cells: ['W7-04', 'Item four', '', 'BLOCKED'] },
    { id: 'W7-05', cells: ['W7-05', 'Item five', 'Blocked: prerequisite missing', 'BLOCKED'] },
  ];
  assert.deepEqual(validateResultRows(valid), [], 'mixed valid states accepted');

  const invalidCases = [
    { id: 'W7-01', cells: ['W7-01', 'Item', '', 'Done'] },
    { id: 'W7-02', cells: ['W7-02', 'Item', 'observed', 'Pending'] },
    { id: 'W7-03', cells: ['W7-03', 'Item', '', 'pass'] },
    { id: 'W7-04', cells: ['W7-04', 'Item', 'not reported', 'fail'] },
    { id: 'W7-05', cells: ['W7-05', 'Item'] },
  ];
  for (const row of invalidCases) {
    const errors = validateResultRows([row]);
    assert.ok(errors.length > 0, `invalid row must be rejected: ${JSON.stringify(row.cells)}`);
  }
});

// ---------------------------------------------------------------------------
// Steps 6-8: real-phone honesty, read-only SQL, results rules
// ---------------------------------------------------------------------------

test('7. Steps 6-8 cover real-phone callback/transfer honesty, staff-driven results, read-only SELECT queries and results rules', () => {
  for (const phrase of [
    'Step 6 - Real-phone test callback and transfer procedure (honesty rules)',
    'business-number caller ID',
    'same-agent',
    'call_type',
    'caller_name',
    'previous_summary',
    'callback_time_text',
    'ticket reason',
    'CLI/India outbound constraints',
    'ring-out/voicemail counts as failed',
    'forwarded_calls',
    'client callback policy',
    'transfer destination number',
    'transfer hours/days',
    'large_order_rule_confirmed',
    'Phase 2 Vobiz',
    'testing/live deployment',
    'Phase 4 Sarvam console',
    'Record result',
    'Connected',
    'Not connected',
    'result_outcome',
    'Staff-driven result capture (no unattended result callback claimed)',
    'last_callback_outcome',
    'callback_result',
    'unattended retry-to-missed applies only to provider dispatch errors',
    'no automatic outbound result callback',
    'BLOCKED/Pending',
    'Never create pg_cron schedules or `job_runs` rows',
    'only after the real-phone test callback verifies outbound caller ID and same-agent dialling',
    'Leave both gates off after the test',
    'never fabricate a dial, attempt, answered result, `app_version` or provider response',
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
    'result_outcome',
    'auto_prepared_at',
    'last_attempt_id',
    'last_attempt_at',
    'last_error_code',
    'transfer_answered',
    'transfer_source',
    'transfer_status',
    'human_override',
    'last_callback_outcome',
    'last_callback_outcome_at',
    'callback_result',
    'callback_missed',
    'audit_log',
    'followup_create',
    'followup_snooze',
    'followup_set_time',
    'followup_reassign',
    'followup_close',
    'followup_call_now',
    'transfer_settings_update',
    'transfer_enrichment',
    'v_transfer_settings_admin',
    'transfer_number',
    'transfer_start',
    'transfer_end',
    'transfer_days',
    'large_order_rule_confirmed',
    'cron.job',
    'privilege error',
    'zero rows',
    'before/after',
    'no PII',
    'note text never stored',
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
    'phase7_browser_cleanup.sql',
    'never deletes `public.settings`, `public.profiles` or `auth` rows',
    'transfer_enabled',
    'callback_auto_enabled',
    'Phase 2 Vobiz',
    'Phase 4 Sarvam console',
    'Phase 6 hosted static redeploy',
    'flagged Phase 2 staging-agent prompt precondition',
    'Phase 8 owns all pg_cron scheduling, `retry-events`, `reconcile`, `lost-call-check`, wallet/billing, reports, notification delivery and audio archive',
    'Phase 7 creates no pg_cron schedules',
    'Vercel Hobby AR-2/OPS-06',
    'PAYG accepted',
    'Mumbai `ap-south-1`',
    'provider-side DPDP actions',
    'never claimed done without reported confirmation',
    'do-not-call',
    'callback hours',
    'contact-erase compatibility',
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

test('9. fixture SQL is a synthetic non-migration with fixed markers/order/uniqueness guards and no settings/auth/profiles mutation', () => {
  const fixtureSql = stripSqlComments(fixture);
  assert.match(fixture, /NOT A MIGRATION/i, 'fixture must say NOT A MIGRATION');
  assert.match(fixture, /test[- ]project only/i, 'fixture must be test-project only');
  assert.match(fixture, /synthetic[- ]only/i, 'fixture must be synthetic only');

  const beginMatches = fixtureSql.match(/^\s*begin;\s*$/gim) || [];
  const commitMatches = fixtureSql.match(/^\s*commit;\s*$/gim) || [];
  assert.equal(beginMatches.length, 1, 'fixture opens exactly one transaction');
  assert.equal(commitMatches.length, 1, 'fixture commits exactly one transaction');

  // Pinned FK-safe insert order: contacts -> ticket -> calls -> followups -> notification.
  const insertOrder = [
    'public.contacts',
    'public.tickets',
    'public.calls',
    'public.followups',
    'public.notifications',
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
    ['public.calls', 'public.contacts', 'public.followups', 'public.notifications', 'public.tickets'],
    'fixture inserts only the five fixture tables',
  );

  const countInserts = (table) => (fixtureSql.match(new RegExp(`insert\\s+into\\s+${table.replace('.', '\\.')}\\b`, 'gi')) || []).length;
  assert.equal(countInserts('public.contacts'), 3, 'fixture inserts three contacts');
  assert.equal(countInserts('public.tickets'), 1, 'fixture inserts one ticket');
  assert.equal(countInserts('public.calls'), 3, 'fixture inserts three calls');
  assert.equal(countInserts('public.followups'), 6, 'fixture inserts six followups');
  assert.equal(countInserts('public.notifications'), 1, 'fixture inserts one notification');

  for (const table of ['public.contacts', 'public.tickets', 'public.calls', 'public.followups']) {
    const stmts = fixtureSql.match(new RegExp(`insert\\s+into\\s+${table.replace('.', '\\.')}[\\s\\S]*?;`, 'gi')) || [];
    for (const stmt of stmts) {
      assert.ok(stmt.includes('on conflict (id) do nothing'), `${table} inserts use on conflict (id) do nothing`);
    }
  }
  const notificationInsert = fixtureSql.match(/insert\s+into\s+public\.notifications[\s\S]*?;/i);
  assert.ok(notificationInsert, 'notification insert exists');
  assert.ok(notificationInsert[0].includes('where not exists'), 'notification insert is idempotent with where not exists');

  for (const id of [...FIXTURE_IDS.contacts, FIXTURE_IDS.ticket, ...FIXTURE_IDS.calls, ...FIXTURE_IDS.followups, FIXTURE_IDS.notificationRef]) {
    assert.ok(fixture.includes(id), `fixture must use fixed synthetic id ${id}`);
  }

  const contactInserts = fixtureSql.match(/insert\s+into\s+public\.contacts[\s\S]*?;/gi) || [];
  assert.equal(contactInserts.length, 3);
  const c701 = contactInserts.find((stmt) => stmt.includes(FIXTURE_IDS.contacts[0]));
  const c702 = contactInserts.find((stmt) => stmt.includes(FIXTURE_IDS.contacts[1]));
  const c703 = contactInserts.find((stmt) => stmt.includes(FIXTURE_IDS.contacts[2]));
  assert.ok(c701 && c702 && c703, 'all three fixed contact ids present');
  for (const phrase of ['+919000000071', 'Synthetic Phase7 Caller']) {
    assert.ok(c701.includes(phrase), `contact 0701 must include ${phrase}`);
  }
  for (const phrase of ['+919000000072', 'Synthetic Phase7 Do Not Call', 'true']) {
    assert.ok(c702.includes(phrase), `contact 0702 must include ${phrase}`);
  }
  for (const phrase of ['+919000000073', 'Synthetic Phase7 Needs Time']) {
    assert.ok(c703.includes(phrase), `contact 0703 must include ${phrase}`);
  }
  assert.match(c702, /true/i, 'contact 0702 sets do_not_call true');

  const ticketInsert = fixtureSql.match(/insert\s+into\s+public\.tickets[\s\S]*?;/i)[0];
  for (const phrase of [
    FIXTURE_IDS.ticket,
    FIXTURE_IDS.contacts[0],
    "'callback'",
    "'open'",
    "'Synthetic Phase 7 callback ticket'",
    "'manual'",
  ]) {
    assert.ok(ticketInsert.includes(phrase), `ticket insert must include ${phrase}`);
  }

  const callInserts = fixtureSql.match(/insert\s+into\s+public\.calls[\s\S]*?;/gi) || [];
  assert.equal(callInserts.length, 3);
  const call721 = callInserts.find((stmt) => stmt.includes(FIXTURE_IDS.calls[0]));
  const call722 = callInserts.find((stmt) => stmt.includes(FIXTURE_IDS.calls[1]));
  const call723 = callInserts.find((stmt) => stmt.includes(FIXTURE_IDS.calls[2]));
  assert.ok(call721 && call722 && call723, 'all three fixed call ids present');
  for (const phrase of ['synthetic-phase7-inbound-1', '+919000000071', FIXTURE_IDS.contacts[0], "interval '3 hours'", "interval '2 hours 55 minutes'"]) {
    assert.ok(call721.includes(phrase), `call 0721 must include ${phrase}`);
  }
  for (const phrase of ['synthetic-phase7-transfer-1', 'transferred, transfer_answered', 'true', 'null', "interval '2 hours'", "interval '1 hour 55 minutes'"]) {
    assert.ok(call722.includes(phrase), `call 0722 must include ${phrase}`);
  }
  assert.match(call722, /transferred,\s*transfer_answered,\s*started_at,\s*ended_at[\s\S]*true,\s*null/i, 'call 0722 is transferred true with transfer_answered null');
  for (const phrase of ['synthetic-phase7-rering-1', "+919000000071", FIXTURE_IDS.contacts[0], "interval '90 minutes'", "interval '85 minutes'"]) {
    assert.ok(call723.includes(phrase), `call 0723 must include ${phrase}`);
  }

  const followupInserts = fixtureSql.match(/insert\s+into\s+public\.followups[\s\S]*?;/gi) || [];
  assert.equal(followupInserts.length, 6);
  const f = FIXTURE_IDS.followups;
  const fu = f.map((id) => followupInserts.find((stmt) => stmt.includes(id)));
  fu.forEach((stmt, i) => assert.ok(stmt, `followup insert for ${f[i]} exists`));
  for (const phrase of [f[0], "'callback'", "'scheduled'", "'manual'", FIXTURE_IDS.contacts[0], FIXTURE_IDS.calls[0], FIXTURE_IDS.ticket, '+919000000071', "'Today 10:30'", "interval '10 minutes'", 'needs_review']) {
    assert.ok(fu[0].includes(phrase), `followup 0711 must include ${phrase}`);
  }
  for (const phrase of [f[1], "'callback'", "'scheduled'", FIXTURE_IDS.contacts[2], '+919000000073', "'No particular time'", 'true', 'null']) {
    assert.ok(fu[1].includes(phrase), `followup 0712 must include ${phrase}`);
  }
  for (const phrase of [f[2], "'message'", "'scheduled'", FIXTURE_IDS.contacts[0], "'Synthetic Phase 7 message follow-up'"]) {
    assert.ok(fu[2].includes(phrase), `followup 0713 must include ${phrase}`);
  }
  for (const phrase of [f[3], "'missed_call'", "'scheduled'", FIXTURE_IDS.contacts[0], FIXTURE_IDS.calls[0], "'abandoned call under 10 seconds'"]) {
    assert.ok(fu[3].includes(phrase), `followup 0714 must include ${phrase}`);
  }
  for (const phrase of [f[4], "'manual'", "'scheduled'", FIXTURE_IDS.contacts[0], "'Synthetic Phase 7 manual follow-up'"]) {
    assert.ok(fu[4].includes(phrase), `followup 0715 must include ${phrase}`);
  }
  for (const phrase of [f[5], "'callback'", "'missed'", FIXTURE_IDS.contacts[2], "'Synthetic Phase 7 missed callback'", '3']) {
    assert.ok(fu[5].includes(phrase), `followup 0716 must include ${phrase}`);
  }

  for (const phrase of [
    "'callback_missed'",
    FIXTURE_IDS.notificationRef,
    "'Synthetic Phase 7 missed notice'",
    'true',
  ]) {
    assert.ok(notificationInsert[0].includes(phrase), `notification insert must include ${phrase}`);
  }

  // Synthetic phones only.
  const phones = fixture.match(/\+\d+/g) || [];
  assert.ok(phones.length >= 3, 'fixture names synthetic phones');
  for (const phone of phones) {
    assert.match(phone, PHONE_ALLOWED_RE, `fixture phone must match +9190000000xx synthetic pattern, got ${phone}`);
  }
  for (const phone of ['+919000000071', '+919000000072', '+919000000073']) {
    assert.ok(fixture.includes(phone), `fixture uses synthetic phone ${phone}`);
  }

  // Uniqueness guard documentation pins.
  for (const phrase of ['one_open_callback', 'one_followup_per_call_kind']) {
    assert.ok(fixture.includes(phrase), `fixture notes must mention ${phrase}`);
  }

  // No settings/auth/profiles mutation and no deletes.
  assert.doesNotMatch(fixtureSql, /\binsert\s+into\s+(?:auth\.|public\.(?:settings|profiles))\b/i, 'fixture must not insert settings/auth/profiles');
  assert.doesNotMatch(fixtureSql, /\b(?:update\s+public\.|delete\s+from\s+public\.)\b/i, 'fixture must not update or delete rows');
  assert.doesNotMatch(fixtureSql, /\bdelete\s+from\b/i, 'fixture contains no deletes');

  for (const name of migrations) {
    assert.ok(!name.includes('phase7_browser'), `fixture/cleanup must not live under supabase/migrations (found ${name})`);
  }
});

test('10. cleanup SQL is marker-scoped, ordered notification-to-audit, WHERE on every delete, no settings/profiles/auth deletes and forces flags false', () => {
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
    'calls',
    'followups',
    'ticket_events',
    'tickets',
    'contact_notes',
    'contacts',
    'audit_log',
  ]) {
    assert.match(cleanupSql, new RegExp(`delete\\s+from\\s+public\\.${table}\\b`, 'i'), `cleanup must delete from ${table}`);
  }

  const deletes = cleanupSql.match(/delete\s+from\s+[\s\S]*?;/gi) || [];
  assert.equal(deletes.length, 8, `cleanup should have exactly 8 delete statements, got ${deletes.length}`);
  for (const stmt of deletes) {
    assert.match(stmt, /\bwhere\b/i, 'every cleanup delete must have a WHERE clause');
    assert.doesNotMatch(stmt, /\bdelete\s+from\s+(?:auth\.|public\.(?:settings|profiles))\b/i, 'cleanup must not delete auth/settings/profiles rows');
  }
  assert.doesNotMatch(cleanupSql, /\bdelete\s+from\s+(?:auth\.|public\.(?:settings|profiles))\b/i, 'cleanup must never delete auth/settings/profiles rows');
  assert.doesNotMatch(cleanupSql, /\bdelete\s+from\s+public\.settings\b/i, 'cleanup must never delete settings rows');

  // Settings safety update: exactly one update, forces only two flags false on id 1.
  const updates = cleanupSql.match(/update\s+public\.settings[\s\S]*?;/gi) || [];
  assert.equal(updates.length, 1, 'cleanup runs exactly one settings safety update');
  const updateStmt = updates[0];
  assert.match(
    updateStmt,
    /update\s+public\.settings\s+set\s+transfer_enabled\s*=\s*false,\s*callback_auto_enabled\s*=\s*false\s+where\s+id\s*=\s*1\s*;/i,
    'cleanup forces only transfer_enabled/callback_auto_enabled false where id = 1',
  );
  assert.doesNotMatch(updateStmt, /transfer_number|transfer_start|transfer_end|transfer_days|large_order_rule_confirmed|callback_start|callback_end|callback_days|callback_max/i, 'settings safety update must not clear transfer rules/callback rules/other fields');

  // Ordering: notification -> calls -> followups -> ticket_events -> tickets ->
  // contact_notes -> contacts -> audit rows -> settings safety update.
  const orderTables = [
    'notifications',
    'calls',
    'followups',
    'ticket_events',
    'tickets',
    'contact_notes',
    'contacts',
    'audit_log',
  ];
  const deleteIndexes = orderTables.map((table) => cleanupSql.search(new RegExp(`delete\\s+from\\s+public\\.${table}\\b`, 'i')));
  for (let i = 0; i < deleteIndexes.length; i += 1) {
    assert.ok(deleteIndexes[i] >= 0, `delete for ${orderTables[i]} exists`);
    if (i > 0) {
      assert.ok(deleteIndexes[i - 1] < deleteIndexes[i], `cleanup order must place ${orderTables[i - 1]} before ${orderTables[i]}`);
    }
  }
  const iUpdate = cleanupSql.search(/update\s+public\.settings\b/i);
  assert.ok(iUpdate > deleteIndexes[deleteIndexes.length - 1], 'settings safety update runs AFTER fixture audit deletes');

  // Exact markers keyed to fixture rows.
  for (const phrase of [
    "kind = 'callback_missed'",
    `ref_id = '${FIXTURE_IDS.notificationRef}'`,
    "body = 'Synthetic Phase 7 missed notice'",
    `source_call_id = '${FIXTURE_IDS.calls[0]}'`,
    `contact_id in (`,
    `ticket_id = '${FIXTURE_IDS.ticket}'`,
    `id = '${FIXTURE_IDS.ticket}'`,
    "summary like 'Synthetic Phase 7%'",
    "interaction_id like 'synthetic-phase7-%'",
    "name like 'Synthetic Phase7%'",
    "entity = 'followup'",
    "entity = 'call'",
    `'${FIXTURE_IDS.followups[0]}'`,
    `'${FIXTURE_IDS.followups[5]}'`,
    `'${FIXTURE_IDS.calls[0]}'`,
    `'${FIXTURE_IDS.calls[2]}'`,
    `'${FIXTURE_IDS.contacts[0]}'`,
    `'${FIXTURE_IDS.contacts[2]}'`,
  ]) {
    assert.ok(cleanupSql.includes(phrase), `cleanup must include marker/predicate: ${phrase}`);
  }
  for (const id of [...FIXTURE_IDS.contacts, FIXTURE_IDS.ticket, ...FIXTURE_IDS.calls, ...FIXTURE_IDS.followups]) {
    assert.ok(cleanupSql.includes(id), `cleanup must key on fixed id ${id}`);
  }
  for (const phone of ['+919000000071', '+919000000072', '+919000000073']) {
    assert.ok(cleanup.includes(phone), `cleanup must name synthetic phone ${phone}`);
  }
  const phones = cleanup.match(/\+\d+/g) || [];
  assert.ok(phones.length >= 3, 'cleanup names synthetic phones');
  for (const phone of phones) {
    assert.match(phone, PHONE_ALLOWED_RE, `cleanup phone must match +9190000000xx synthetic pattern, got ${phone}`);
  }

  // Audit delete never predicates on settings audit content and stays fixture-keyed.
  const auditDelete = deletes.find((stmt) => /delete\s+from\s+public\.audit_log/i.test(stmt));
  assert.ok(auditDelete, 'audit delete exists');
  assert.ok(!auditDelete.includes('settings'), 'audit delete must never predicate on settings audit content');
  assert.ok(!/\baction\s*=/i.test(auditDelete), 'audit delete must not predicate on audit actions');
  assert.match(auditDelete, /entity = 'followup'/i, 'audit delete keys fixture followup entities');
  assert.match(auditDelete, /entity = 'call'/i, 'audit delete keys fixture call entities');

  // Documentation of expected residuals, optional targeted cleanup and safety notes.
  for (const phrase of [
    'Expected walkthrough residuals',
    'settings callback/transfer fields may remain',
    'transfer_enabled and\n--     callback_auto_enabled are forced false',
    'settings audit rows',
    'fixture followup/call audit rows are deleted',
    'Optional targeted cleanup SQL keyed to recorded ids',
    'recorded-followup-id',
    'recorded-call-id',
    'never deletes public.settings, public.profiles or auth',
    'Safe on re-run',
    'NEVER deletes settings audit rows',
    'settings audit rows created during the walkthrough stay as a documented residual',
  ]) {
    assert.ok(cleanup.includes(phrase), `cleanup header must document: ${phrase}`);
  }
  assert.doesNotMatch(
    cleanup,
    /never\s+(?:deletes?|touches?|removes?)\s+(?:any\s+)?(?:fixture\s+)?audit/i,
    'cleanup must not claim it never deletes audit rows',
  );
});

test('11. flagged staging-agent precondition, OPTIONS/CORS separation and gate/default honesty are explicitly documented', () => {
  const precondStart = runbook.indexOf('Flagged Phase 2 staging-agent precondition');
  const precondEnd = runbook.indexOf('Carried dependencies and deferrals');
  assert.ok(precondStart !== -1 && precondEnd > precondStart, 'flagged precondition scope block exists');
  const precondSection = runbook.slice(precondStart, precondEnd);
  for (const phrase of [
    'AI-Inbound--c6b96606-9b6e',
    'baseline `app_version 3`',
    'user-directed Nagaraj prompt',
    'no AI/recording disclosure',
    'unconfirmed branch/phone/price specifics',
    'generated hook-off instructions',
    'explicit user/client acceptance',
    'confirmed-only agent knowledge',
    'stay Pending/BLOCKED',
    'flagged Phase 2 staging-agent prompt deviations remain tracked',
  ]) {
    assert.ok(precondSection.includes(phrase), `flagged precondition block must include: ${phrase}`);
  }

  const corsIndex = runbook.indexOf('CORS/preflight requirement and observation rule');
  assert.ok(corsIndex !== -1, 'CORS/preflight observation rule block exists');
  const recipesIndex = runbook.indexOf('**Operator invocation recipes');
  assert.ok(recipesIndex > corsIndex, 'operator invocation recipes follow CORS block');
  const corsSection = runbook.slice(corsIndex, recipesIndex);
  for (const phrase of [
    'The five browser-facing Phase 7 entries',
    'OPTIONS-aware misconfigured guard',
    '204',
    'access-control-allow-origin: *',
    'access-control-allow-methods: POST, OPTIONS',
    'access-control-allow-headers: authorization, apikey, content-type',
    'before** any 405/auth check',
    '500 JSON `server_misconfigured`',
    'JSON-only 500 `server_misconfigured` guard without `OPTIONS`',
    'dispatch-due',
    'x-cron-secret',
    'preflight/CORS behaviour separately from 401/403 auth failures',
  ]) {
    assert.ok(corsSection.includes(phrase), `CORS block must include: ${phrase}`);
  }

  assert.match(
    runbook,
    /Phase 7 creates \*\*no pg_cron schedule\*\* and no `job_runs` rows/,
    'no pg_cron schedule/job_runs rule stated',
  );
  assert.match(
    runbook,
    /automatic callbacks and transfers stay OFF by default[\s\S]{0,240}callback_auto_enabled[\s\S]{0,120}transfer_enabled/i,
    'default-off gate rule states both settings fields',
  );
});

// Zero-dependency static coverage, privacy/hygiene, honesty and results-matrix
// tests for the Phase 9 runbook (Plan 09-04).
// Reads committed/local files from disk only; no network, database,
// environment-file reads or installed packages.
// Run with: node --test tests/phase9-runbook.test.mjs
//
// The results-table checks are state-agnostic by default so the same test stays
// green for the authored all-Pending state and later post-checkpoint mixed
// states. Task 1's authoring verification uses EXPECT_PENDING_ROWS=1 to
// additionally assert every W9 row is Pending with an empty result cell.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(process.cwd());
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const RUNBOOK_PATH = 'docs/runbook-phase9.md';
const TEST_PATH = 'tests/phase9-runbook.test.mjs';
const runbook = read(RUNBOOK_PATH);
const testSource = read(TEST_PATH);

const ENV_LOCAL = '.env' + '.local';
const CRON_SCHEDULE = 'cron.' + 'schedule';
const PLACEHOLDER_RE = new RegExp('\\b' + 'TB' + 'D' + '\\b');
const SECRET_PATTERNS = [
  new RegExp('sk_' + '[A-Za-z0-9]{10,}'),
  new RegExp('whsec_' + '[A-Za-z0-9]{10,}'),
  new RegExp('Bearer ' + '[A-Za-z0-9._-]{10,}'),
];

const SYNTHETIC_PHONE_PREFIX = '+' + '91' + '90000000';
const SYNTHETIC_PHONE_PLACEHOLDER = SYNTHETIC_PHONE_PREFIX + 'xx';
const PHONE_ALLOWED_RE = new RegExp('^\\' + SYNTHETIC_PHONE_PREFIX + '\\d{2}$');

const PHASE9_REQUIREMENTS = ['OPS-04', 'OPS-08', 'SEC-04', 'SEC-05', 'API-01'];

const EDGE_FUNCTION_COUNT = 52;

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
    if (!/^W9-\d{2}$/.test(cells[0])) continue;
    rows.push({ id: cells[0], cells });
  }
  return rows;
}

// State-agnostic validation of the recorded results rows:
// 4 cells per row; status in Pending|pass|fail|BLOCKED; pass/fail require a
// non-empty reported observation; Pending requires an empty result cell;
// BLOCKED may be empty or carry a short reason.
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
  'never read `' + ENV_LOCAL.replace(/\./g, '\\.') + '` for any step in this runbook',
  'gi',
);

const migrations = readdirSync(path.join(root, 'supabase/migrations'));
const packageJson = JSON.parse(read('package.json'));

function requireStep(n) {
  const start = runbook.indexOf(`## Step ${n}`);
  assert.ok(start !== -1, `Step ${n} heading exists`);
  const next = runbook.indexOf(`## Step ${n + 1}`);
  return next > start ? runbook.slice(start, next) : runbook.slice(start);
}

// ---------------------------------------------------------------------------
// Banners, scope, constraints and Step 0-2
// ---------------------------------------------------------------------------

test('1. runbook has title, who-does-what/secrets/privacy/scope banners, required artifacts, secrets names, synthetic data, test/production separation and deviations', () => {
  for (const phrase of [
    'Phase 9 Runbook - Hardening, Launch Acceptance & Go-Live',
    'Who does what:',
    'Secrets and privacy',
    'Scope and boundaries',
    'agent writes and commits',
    'scripts/phase9-api-surface-audit.mjs',
    'scripts/phase9-dpdp-check.mjs',
    'docs/phase9-api-surface.md',
    '024_phase9_audit_hardening.sql',
    'phase9_audit_coverage_verification.sql',
    'phase9_dpdp_verification.sql',
    'tests/phase9-api-surface.test.mjs',
    'tests/phase9-audit-coverage.test.mjs',
    'tests/phase9-dpdp-contract.test.mjs',
    'tests/phase9-runbook.test.mjs',
    'never connects to Supabase, Sarvam, Vobiz, Resend or hosting',
    'non-secret observations only',
    'names secrets only',
    'Never paste, commit or log secret values',
    'SUPABASE_URL',
    'SUPABASE_SERVICE_ROLE_KEY',
    'SARVAM_API_KEY',
    'TOOL_SECRET',
    'CRON_SECRET',
    'SARVAM_WEBHOOK_SIGNING_SECRET',
    'RESEND_API_KEY',
    'RESEND_FROM_EMAIL',
    'DEVELOPER_BACKUP_EMAIL',
    'VOBIZ_AUTH_ID',
    'VOBIZ_AUTH_TOKEN',
    'Vault secret name `phase8_cron_secret`',
    'passwords, access tokens',
    'real caller or staff phone numbers, names, transcripts, emails, OTP/card data',
    'Synthetic ...',
    'phase5-*@example.test',
    'phase6-*@example.test',
    'phase7-*@example.test',
    'phase8-*@example.test',
    'non-production test project **`wbuqyyyucicobxygadfq`**',
    'production Mumbai `ap-south-1`',
    're-run there',
    'NOT migrations',
    'no new Edge Functions',
    '52 active functions = 31 existing + 21 Phase 8',
    '--no-verify-jwt',
    'four pins',
    'zero devDependencies',
    'Zero new packages',
    'Migrations 001-023 remain frozen',
    'No UI redesign, PDF shell migration or prototype changes',
    'remains under separate user review',
    'AR-2/OPS-06',
    'OPS-07',
    'Sarvam PAYG 4 concurrent',
    'Nagaraj',
    'app_version 3',
    'lacks AI/recording disclosure',
    'unconfirmed specifics',
    'Phase 2 Vobiz/telephony',
    'Phase 4 Sarvam console',
    'Phase 6 manual/provider blockers',
    'No VPS',
    'Pending/BLOCKED',
    'never fabricated',
    'generated hook-off instructions',
    'This is an AI assistant, and this call may be recorded.',
  ]) {
    assert.ok(runbook.includes(phrase), `runbook must include: ${phrase}`);
  }

  assert.ok(
    runbook.includes(`synthetic test data: \`${SYNTHETIC_PHONE_PLACEHOLDER}\``),
    'runbook must name the synthetic phone placeholder',
  );
  assert.ok(
    runbook.includes(`Never read \`${ENV_LOCAL}\` for any step in this runbook`),
    'runbook states the never-read env-file rule',
  );
  assert.match(runbook, /never read `[^`]+` for any step in this runbook/i, 'env-file rule phrase present');
  assert.match(runbook, /never fabricated/i, 'never-fabricated honesty rule stated');
  assert.match(runbook, /UI[^.]*under separate user review/i, 'UI remains under separate user review');
  for (const req of PHASE9_REQUIREMENTS) {
    assert.ok(runbook.includes(req), `runbook must cover requirement ${req}`);
  }
});

test('2. Steps 0-2 cover ownership matrix, prerequisites, migration 024 after frozen 023, both verification SQLs, local checks, 52 functions, secrets and build/bundle/static host', () => {
  const headings = Array.from({ length: 10 }, (_, i) => `## Step ${i}`);
  const indexes = headings.map((heading) => runbook.indexOf(heading));
  indexes.forEach((idx, i) => assert.ok(idx !== -1, `heading exists: ${headings[i]}`));
  for (let i = 1; i < indexes.length; i += 1) {
    assert.ok(indexes[i - 1] < indexes[i], `${headings[i - 1]} appears before ${headings[i]}`);
  }

  const step0 = requireStep(0);
  for (const phrase of [
    'Prerequisites checklist and launch ownership matrix',
    'Launch ownership matrix',
    'client business sign-off owner',
    'developer on-call owner',
    'telephony/forwarding owner',
    'Sarvam console/agent publisher owner',
    'rollback decision owner',
    'Migrations 001-023 are already applied and frozen',
    'paste order 24 after',
    'Phase 7 is complete',
    'Phase 8 08-10 results',
    'section-21',
    'Node **22.18+ / 24+ / 26**',
    'Accepted deviations and flagged baseline recorded',
    'AR-2/OPS-06',
    'OPS-07',
    'Nagaraj',
    'app_version 3',
    'Phase 2 Vobiz/telephony',
    'Phase 4 Sarvam console',
    'Phase 6 manual/hosted/provider',
    'Test project vs production separation',
    'wbuqyyyucicobxygadfq',
    'ap-south-1',
  ]) {
    assert.ok(step0.includes(phrase), `Step 0 must include: ${phrase}`);
  }

  const step1 = requireStep(1);
  const i024 = step1.indexOf('024_phase9_audit_hardening.sql');
  const i023 = step1.indexOf('023_phase8_digest_backup.sql');
  assert.ok(i023 >= 0 && i024 > i023, 'Step 1 places migration 024 after 023');
  for (const phrase of [
    'Paste order is **24**',
    'after frozen `023_phase8_digest_backup.sql`',
    '001-023 stay unchanged/frozen',
    'Success. No rows returned',
    're-runnable',
    'no new tables',
    'no new pg_cron schedules',
    'phase9_audit_coverage_verification.sql',
    'phase9_dpdp_verification.sql',
    'NOT A MIGRATION',
    'rollback',
    'PASS notices',
    'zero leftover rows',
    'node scripts/phase9-api-surface-audit.mjs --json',
    'node scripts/phase9-dpdp-check.mjs --json',
    'node --test tests/phase9-api-surface.test.mjs tests/phase9-audit-coverage.test.mjs tests/phase9-dpdp-contract.test.mjs',
    'node --test tests/phase9-runbook.test.mjs',
    'node --test tests/*.test.mjs',
    'hosted_walkthrough: \'pending_checkpoint\'',
    'launch_disclosure_gate: \'BLOCKED_PENDING_HOSTED_BASELINE_VERIFICATION\'',
    'skipped_unverified',
    'counts.total: 52',
    '11 groups',
    'zero leftovers',
  ]) {
    assert.ok(step1.includes(phrase), `Step 1 must include: ${phrase}`);
  }

  const step2 = requireStep(2);
  for (const phrase of [
    '52 active Edge Functions = 31 existing + 21 Phase 8',
    'no new Phase 9 Edge Functions',
    'Edge secret **names only**',
    'phase8_cron_secret',
    'NEXT_PUBLIC_SUPABASE_URL',
    'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
    'never the service-role key',
    'node_modules',
    'npm run build',
    'npm install --no-audit --no-fund',
    'out/credit/index.html',
    'out/reports/index.html',
    'out/followups/index.html',
    'Bundle secret sweep notes',
    'service_role',
    'sk_',
    'whsec_',
    'NEXT_PUBLIC_*',
    'Vercel Hobby',
    'AR-2/OPS-06',
    'host-neutral',
    'no rewrites',
    'no server functions',
    'BLOCKED',
    'do not fabricate results',
    'existing routes',
  ]) {
    assert.ok(step2.includes(phrase), `Step 2 must include: ${phrase}`);
  }
});

// ---------------------------------------------------------------------------
// Steps 3-7: audit, DPDP, acceptance, API and go-live
// ---------------------------------------------------------------------------

test('3. Step 3 SEC-04 audit drill covers all required actions and read-only audit queries', () => {
  const step3 = requireStep(3);
  for (const phrase of [
    'SEC-04',
    'lead-score-override',
    'score_override',
    'wallet-topup',
    'wallet_topup',
    'wallet_entry',
    'usage',
    'adjustment',
    'refund',
    'no reference/note/idempotency text',
    'settings-update',
    'settings_update',
    'agent-modes',
    'agent_modes_update',
    'transfer-settings-update',
    'transfer_settings_update',
    'deployment_',
    'backup-export',
    'backup_export',
    'not_configured',
    'provider_accepted',
    'contact-erase',
    'contact_erase',
    'catalog_changes',
    'branch_insert',
    'branch_update',
    'branch_delete',
    'read-only SELECT',
    'action, entity, entity_id, created_at',
    'group by action, entity',
    'Confirm audit rows are append-only',
  ]) {
    assert.ok(step3.includes(phrase), `Step 3 must include: ${phrase}`);
  }
  assert.match(step3, /\bselect\b/i, 'Step 3 has read-only SELECT queries');
  assert.doesNotMatch(
    step3,
    /\b(?:insert\s+into|delete\s+from|update\s+public\.|alter\s+table|drop\s+table|truncate)\b/i,
    'Step 3 queries are read-only (no DDL/DML statements)',
  );
});

test('4. Step 4 SEC-05 DPDP walkthrough covers disclosure, flagged baseline NO-GO, DNC, callback gates, erasure/provider honesty, card/OTP/password and masking', () => {
  const step4 = requireStep(4);
  for (const phrase of [
    'SEC-05',
    'This is an AI assistant, and this call may be recorded.',
    'v1-hook-off',
    'generated hook-off instructions',
    'staging config greeting default',
    'hosted baseline must actually play the AI+recording notice',
    'no AI disclosure and no recording disclosure',
    'Nagaraj',
    'app_version 3',
    'NO-GO',
    'committed, released and verified on a real call',
    'Do-not-call honoured',
    'do_not_call',
    'last_error_code=\'do_not_call\'',
    'open outbound follow-ups are cancelled',
    'Callback hours/days/wallet/no-open-call gating',
    'positive wallet',
    'open call',
    'Erasure on request',
    'Contact erased',
    'contact_erase',
    'provider-side deletion',
    'external **Pending/BLOCKED**',
    'never ask for card numbers, OTPs or passwords',
    'mask card-like digit runs and OTP-like numbers',
    'inbound-payload.ts',
    'Live walkthrough is attempted only after the production Mumbai',
    'BLOCKED/Pending',
  ]) {
    assert.ok(step4.includes(phrase), `Step 4 must include: ${phrase}`);
  }
});

test('5. Step 5 OPS-08 scripted acceptance matrix covers all 15 scenario keywords and live repeat before forwarding', () => {
  const step5 = requireStep(5);
  for (const phrase of [
    'OPS-08',
    'staging first',
    'then repeat on **live**',
    'Address/branch details',
    'Switch prices',
    'Wires',
    'Unknown items',
    'House construction',
    'Purchase/visit',
    'Callbacks',
    'Complaint/transfer',
    'Price change/publish/release and rollback',
    'Failure drills',
    'wrong tool secret',
    'slow provider/timeout',
    'provider down/unavailable',
    'hook timings',
    'Duplicate/out-of-order/bad-signature fixture webhooks',
    'scripts/webhook-fixture.ts',
    'inbound-webhook-fixtures.json',
    'placeholder/non-secret values only',
    'Capacity',
    'PAYG 4 concurrent accepted',
    '5th caller',
    'Reconcile/lost-call',
    'Sarvam analytics',
    'Vobiz CDR',
    'Billing reconciliation',
    '50-call batch',
    'rounding',
    'low/one-day-left/zero/negative-grace wallet alerts',
    'RLS/roles/Realtime/audit read matrix',
    'Realtime subscriptions receive only allowed rows',
    'Live repeat before forwarding',
    'new Vobiz number',
    'Pending/BLOCKED',
    'never invent a result',
    'synthetic cleanup/residuals',
  ]) {
    assert.ok(step5.includes(phrase), `Step 5 must include: ${phrase}`);
  }
});

test('6. Step 6 API-01 auth, idempotency and bundle verification procedure covers hosted probes and statuses', () => {
  const step6 = requireStep(6);
  for (const phrase of [
    'API-01',
    'docs/phase9-api-surface.md',
    'node scripts/phase9-api-surface-audit.mjs --json',
    'node --test tests/phase9-api-surface.test.mjs',
    '52 functions across 11 groups',
    '36 dashboard / 13 cron / 1 tool / 1 webhook / 1 public',
    'unauthenticated request to a browser function returns **401**',
    'wrong/inactive role returns **403**',
    'allowed active role returns **200**',
    'x-cron-secret',
    '401',
    '200',
    '405 Allow POST',
    'x-tool-secret',
    'calm failure behaviour',
    'Sarvam-Signature',
    'Sarvam-Timestamp',
    'Public health',
    'GET/HEAD returns **200**',
    'OPTIONS preflight',
    '204',
    'separately',
    'double-invocation probes',
    'duplicate webhook delivery',
    'duplicate live tool create-ticket request',
    'wallet top-up same idempotency key',
    'create follow-up supersede',
    'reconcile repeated',
    'Bundle secret sweep',
    'out/',
    'without printing file contents or secret values',
    'record status only',
  ]) {
    assert.ok(step6.includes(phrase), `Step 6 must include: ${phrase}`);
  }
});

test('7. Step 7 OPS-04 go-live covers hard gates, forwarding, first-day watch, rollback path and NO-GO', () => {
  const step7 = requireStep(7);
  for (const phrase of [
    'OPS-04',
    'NO-GO',
    '**Production Supabase project** created in Mumbai **`ap-south-1`**',
    'migrations **001-024** applied and verified there',
    'Vobiz telephony',
    'KYC completed',
    'call queuing OFF',
    'Sarvam plan and agent baseline',
    'plan accepted with OPS-07 PAYG 4-concurrent deviation recorded',
    'generated hook-off instructions with AI/recording disclosure',
    'flagged Nagaraj `app_version 3` baseline is cleared',
    'scripted staging acceptance matrix',
    'API/auth/idempotency/bundle checks',
    'SEC-04 audit drill and SEC-05 DPDP walkthrough',
    'client section-21 answers supplied OR related feature verifiably off/null',
    'AR-2/OPS-06 and OPS-07 recorded',
    'developer on-call owner assigned',
    'rollback decision owner assigned',
    'Quiet-hour forwarding steps',
    'forward the **client\'s existing number** to the new Vobiz number',
    'MNP porting is support-led and is **not** a launch dependency',
    'test call through the **existing number**',
    'records the observed agent/catalog versions',
    'first-week fallback',
    'First-day watch checklist',
    'Today, Calls, Tickets, Follow-ups, Credit, Reports',
    'provider consoles',
    'Escalation criteria',
    'Rollback path',
    'Unforward/restore old line',
    'deployment-pause',
    'guarded release/rollback',
    'deployment-release',
    'confirm a test call continues on the old line',
    'First-week review',
    'Retire the old line only after client business sign-off',
    'never copy production data into docs, chat or commits',
    'report only non-secret observations',
  ]) {
    assert.ok(step7.includes(phrase), `Step 7 must include: ${phrase}`);
  }
});

// ---------------------------------------------------------------------------
// Step 8 read-only queries + Step 9 results matrix and parser
// ---------------------------------------------------------------------------

test('8. Step 8 read-only verification queries are SELECT-only and exclude secret/PII/raw payload columns', () => {
  const step8 = requireStep(8);
  for (const phrase of [
    'SELECT-only',
    'Audit log counts and safe metadata only',
    'no before/after payload dumps',
    'action, entity, entity_id, created_at',
    'Wallet balance/entry counts only',
    'Follow-up status counts',
    'Call versions and counts',
    'Job runs, notifications and report aggregate counts',
    'Settings gates/limits safe values',
    'never print alert email/WhatsApp values',
    'Vault secret **name** only',
    'never select Vault decrypted secret values',
    'vault.decrypted_secrets',
    'never select or print secret values, raw payloads, transcripts, Vault secrets, service keys or phone numbers',
    'Never copy production data into docs, chat or commits',
  ]) {
    assert.ok(step8.includes(phrase), `Step 8 must include: ${phrase}`);
  }
  assert.match(step8, /\bselect\b/i, 'Step 8 queries use SELECT');
  assert.doesNotMatch(
    step8,
    /\b(?:insert\s+into|delete\s+from|update\s+public\.|alter\s+table|drop\s+table|truncate)\b/i,
    'Step 8 queries contain SELECT only',
  );
});

test('9. Step 9 has 44 W9 rows once each with 4 cells, rules, requirements/criteria coverage, state-agnostic validation and EXPECT_PENDING_ROWS authoring gate', () => {
  const header = '| ID | Item | Reported result | Status |';
  assert.ok(runbook.includes(header), 'results table header present');

  for (let i = 1; i <= 44; i += 1) {
    const id = `W9-${String(i).padStart(2, '0')}`;
    const matches = runbook.match(new RegExp(`\\b${id}\\b`, 'g')) || [];
    assert.equal(matches.length, 1, `${id} must appear exactly once in the runbook, found ${matches.length}`);
  }

  const rows = parseResultRows(runbook);
  assert.equal(rows.length, 44, `expected 44 W9 result rows, got ${rows.length}`);
  const ids = rows.map((row) => row.id);
  assert.deepEqual(ids, Array.from({ length: 44 }, (_, i) => `W9-${String(i + 1).padStart(2, '0')}`), 'W9 rows appear in order');
  const allMentionedIds = [...new Set(runbook.match(/W9-\d{2}/g) || [])].sort();
  assert.deepEqual(
    allMentionedIds,
    Array.from({ length: 44 }, (_, i) => `W9-${String(i + 1).padStart(2, '0')}`),
    'only W9-01..W9-44 IDs appear and no extra W9 IDs exist',
  );

  const errors = validateResultRows(rows);
  assert.deepEqual(errors, [], `results table validation errors: ${errors.join('; ')}`);

  if (process.env.EXPECT_PENDING_ROWS === '1') {
    for (const row of rows) {
      assert.equal(row.cells[3], 'Pending', `${row.id} must be Pending in authored state`);
      assert.equal(row.cells[2], '', `${row.id} must have an empty reported result in authored state`);
    }
  }

  const step9 = requireStep(9);
  for (const req of PHASE9_REQUIREMENTS) {
    assert.ok(step9.includes(req), `Step 9 matrix section must cover requirement ${req}`);
    assert.ok(runbook.includes(req), `runbook must cover requirement ${req}`);
  }
  for (const phrase of [
    'Recording rules (honesty)',
    'It has **44 rows**',
    'Allowed Status values are only `Pending`, `pass`, `fail` or `BLOCKED`',
    'Every row is authored `Pending` with an empty Reported result cell',
    'Unreported items stay `Pending`',
    'reported failures stay `fail`',
    'Never write `pass` without a reported observation',
    '`Pending` rows keep the Reported result cell empty',
    '`BLOCKED` may carry a short reason',
    'state-agnostic by default',
    'EXPECT_PENDING_ROWS=1',
    'never fabricate a provider, email, cron, real-call, browser, audit or DPDP result',
    'Provider prerequisites are never invented',
    'unreported provider/phone/hosted/real-call rows stay `Pending`/`BLOCKED`',
    'All five Phase 9 success criteria are covered',
    'full scripted matrix on staging then live',
    'existing number forwarded',
    'first day watched',
    'old line fallback for first week',
    'every API group exists with documented auth, idempotency and bundle sweep clean',
    'audit log shows score overrides/wallet entries/settings changes/releases/exports/erasures',
    'DPDP walkthrough passes',
    'missing prerequisites honestly Pending/BLOCKED',
    'accepted deviations/flagged baseline recorded',
  ]) {
    assert.ok(step9.includes(phrase), `Step 9 must include: ${phrase}`);
  }

  const rowsText = rows.map((row) => row.cells[1]).join(' | ');
  for (const topic of [
    'Prerequisites',
    'migration 024',
    'Local verification',
    'Local build/bundle sweep/static host',
    'API surface audit',
    'Hosted auth/OPTIONS probes',
    'Idempotency probes',
    'Secret/PII hygiene',
    'score override',
    'wallet entries',
    'settings changes',
    'deployment release/rollback',
    'exports',
    'erasure',
    'price/branch changes',
    'audit coverage',
    'recording/AI disclosure',
    'flagged Nagaraj',
    'do-not-call',
    'callback hours',
    'DPDP erasure on request',
    'provider-side deletion',
    'never card/OTP/password',
    'transcript masking',
    'full DPDP walkthrough',
    'address/branch details',
    'switch prices',
    'wires',
    'Unknown items',
    'House construction',
    'Purchase/visit',
    'Callbacks',
    'Complaint/transfer',
    'Price change/publish/release and rollback',
    'failure drills',
    'duplicate, out-of-order',
    'bad/expired-signature',
    'capacity',
    'reconcile/lost-call',
    'billing reconciliation',
    '50-call batch',
    'RLS/roles/Realtime/audit read matrix',
    'live repeat',
    'new Vobiz number before forwarding',
    'live path/timing/versions',
    'quiet-hour release/rollback',
    'existing number forwarded',
    'test call via existing number',
    'first-week fallback',
    'first-day watch',
    'first-week old-line fallback',
    'pause/rollback',
    'launch go/no-go checklist',
    'client sign-off',
    'Results integrity/privacy/cleanup/residuals',
    'Pending/BLOCKED',
  ]) {
    assert.ok(rowsText.includes(topic), `W9 row topics must cover: ${topic}`);
  }
});

test('10. results-table validator is state-agnostic and rejects malformed/mixed Pending rows', () => {
  const valid = [
    { id: 'W9-01', cells: ['W9-01', 'Item one', '', 'Pending'] },
    { id: 'W9-02', cells: ['W9-02', 'Item two', 'Observed pass detail', 'pass'] },
    { id: 'W9-03', cells: ['W9-03', 'Item three', 'Observed failure detail', 'fail'] },
    { id: 'W9-04', cells: ['W9-04', 'Item four', '', 'BLOCKED'] },
    { id: 'W9-05', cells: ['W9-05', 'Item five', 'Blocked: prerequisite missing', 'BLOCKED'] },
  ];
  assert.deepEqual(validateResultRows(valid), [], 'mixed valid states accepted');

  const invalidCases = [
    { id: 'W9-01', cells: ['W9-01', 'Item', '', 'Done'] },
    { id: 'W9-02', cells: ['W9-02', 'Item', 'observed', 'Pending'] },
    { id: 'W9-03', cells: ['W9-03', 'Item', '', 'pass'] },
    { id: 'W9-04', cells: ['W9-04', 'Item', 'not reported', 'fail'] },
    { id: 'W9-05', cells: ['W9-05', 'Item'] },
  ];
  for (const row of invalidCases) {
    const errors = validateResultRows([row]);
    assert.ok(errors.length > 0, `invalid row must be rejected: ${JSON.stringify(row.cells)}`);
  }
});

// ---------------------------------------------------------------------------
// Privacy / hygiene / scope scans
// ---------------------------------------------------------------------------

test('11. runbook and test contain no secret-shaped literals, placeholders, cron schedule literal or env-file read, synthetic phones only and honest results wording', () => {
  const files = [
    [RUNBOOK_PATH, runbook],
    [TEST_PATH, testSource],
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
    assert.ok(!content.includes(CRON_SCHEDULE), `${rel} must not contain the literal ${CRON_SCHEDULE}`);
  }

  const strippedRunbook = runbook.replace(allowedEnvMentionRe, '');
  assert.ok(!strippedRunbook.includes(ENV_LOCAL), 'runbook may mention the env file only in the never-read rule');
  assert.match(runbook, allowedEnvMentionRe, 'runbook states the never-read env-file rule');
  assert.ok(!testSource.includes(ENV_LOCAL), `test must not mention ${ENV_LOCAL}`);

  const withoutPlaceholder = runbook.split(SYNTHETIC_PHONE_PLACEHOLDER).join('');
  const phones = withoutPlaceholder.match(/\+\d+/g) || [];
  for (const phone of phones) {
    assert.match(phone, PHONE_ALLOWED_RE, `runbook phone token must be synthetic only, got ${phone}`);
  }
  assert.ok(runbook.includes(SYNTHETIC_PHONE_PLACEHOLDER), 'runbook names the synthetic phone pattern');

  // Test source imports Node built-ins only (no external packages, network or env-file reads).
  const imports = [...testSource.matchAll(/from\s+'([^']+)'/g)].map((match) => match[1]);
  assert.deepEqual(
    [...new Set(imports)].sort(),
    ['node:assert/strict', 'node:fs', 'node:path', 'node:test'],
    'test imports only the allowed Node built-ins',
  );
  assert.ok(!/\brequire\s*\(/.test(testSource), 'test must not use require');
  assert.ok(!/\bfetch\s*\(/.test(testSource), 'test must not call fetch');
  assert.ok(!/process\.env\.(?!EXPECT_PENDING_ROWS)/.test(testSource), 'test reads no env except EXPECT_PENDING_ROWS');

  // Honesty wording and no fabricated provider/phone result claims or YAML-style pass claims.
  for (const phrase of [
    'Unreported items stay `Pending`',
    'reported failures stay `fail`',
    'BLOCKED',
    'never fabricate',
  ]) {
    assert.ok(runbook.includes(phrase), `runbook honesty wording present: ${phrase}`);
  }
  assert.match(runbook, /never fabricate[^.]*provider[^.]*result/i, 'never-fabricate provider result rule');
  assert.doesNotMatch(
    runbook,
    /^\s*(?:provider|phone|hosted|email|cron|audit|real[ _-]?call)\s*[:=]\s*pass\b/im,
    'runbook must not contain fabricated provider/phone/hosted pass claims',
  );
  assert.doesNotMatch(runbook, /^\s*status\s*:\s*pass\b/im, 'runbook must not contain YAML-style pass claims');
  assert.doesNotMatch(
    runbook,
    /^\s*[A-Za-z0-9_-]*(?:provider|phone|hosted|email|cron|audit|real_call)[A-Za-z0-9_-]*\s*:\s*(?:pass|passed|true)\b/im,
    'runbook must not contain YAML-style provider/phone/hosted pass claims',
  );
});

test('12. scope constraints are pinned: 52 Edge functions (31+21) with no new deploy, zero new packages/four pins, frozen migrations 001-023 plus only 024, verification SQLs outside migrations and UI under separate review', () => {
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
  assert.deepEqual(
    Object.keys(packageJson).sort(),
    ['dependencies', 'name', 'private', 'scripts', 'version'],
    'package.json adds no extra top-level keys',
  );

  const functionDirs = readdirSync(path.join(root, 'supabase/functions'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name !== '_shared')
    .map((entry) => entry.name);
  assert.equal(functionDirs.length, EDGE_FUNCTION_COUNT, 'repo keeps exactly 52 Edge function directories');
  assert.ok(!functionDirs.some((name) => name.startsWith('phase9-')), 'no Phase 9 Edge function directory exists');
  assert.ok(runbook.includes('52 active functions = 31 existing + 21 Phase 8'), 'runbook pins 52 = 31 + 21');
  assert.ok(runbook.includes('no new Phase 9 Edge Functions'), 'runbook states no new Phase 9 functions');
  assert.ok(!/supabase functions deploy phase9-/i.test(runbook), 'runbook deploys no new Phase 9 function');

  assert.ok(migrations.includes('024_phase9_audit_hardening.sql'), 'migration 024 exists');
  assert.ok(!migrations.some((name) => /^025_/.test(name)), 'no migration after 024 exists');
  assert.ok(!migrations.includes('phase9_audit_coverage_verification.sql'), 'audit verification SQL is not a migration');
  assert.ok(!migrations.includes('phase9_dpdp_verification.sql'), 'DPDP verification SQL is not a migration');

  for (const phrase of [
    'No UI redesign, PDF shell migration or prototype changes',
    'remains under separate user review',
    'Zero new packages',
    'four pins',
    'zero devDependencies',
    'Migrations 001-023 remain frozen',
    'No VPS',
    'AR-2/OPS-06',
    'OPS-07',
    'PAYG 4 concurrent',
    'flagged Phase 2 Nagaraj',
    'Phase 2 Vobiz/telephony',
    'Phase 4 Sarvam console',
    'Phase 6 manual/provider blockers',
  ]) {
    assert.ok(runbook.includes(phrase), `scope constraint present: ${phrase}`);
  }
});

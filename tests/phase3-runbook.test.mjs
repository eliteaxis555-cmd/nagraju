// Zero-dependency static coverage and privacy tests for the Phase 3 runbook
// and Task 1-3 artifacts (Plan 03-04: PIPE-01, PIPE-02, PIPE-11, T-3-19..23).
// Reads committed files from disk only; no network, database or env reads.
// Run with: node --test tests/phase3-runbook.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const RUNBOOK_PATH = 'docs/runbook-phase3.md';
const FIXTURE_PATH = 'supabase/staging/fixtures/webhook-fixtures/inbound-webhook-fixtures.json';
const CLI_PATH = 'scripts/webhook-fixture.ts';
const NEW_TESTS = [
  'tests/phase3-fixtures.test.mjs',
  'tests/phase3-fixture-cli.test.mjs',
  'tests/phase3-runbook.test.mjs',
];

const runbook = read(RUNBOOK_PATH);
const fixtures = JSON.parse(read(FIXTURE_PATH));
const fixtureIds = fixtures.map((fx) => fx.id);

const ENV_LOCAL = '.env' + '.local';
const CRON_SCHEDULE = 'cron.' + 'schedule';
const PLACEHOLDER_RE = new RegExp('\\b' + 'TB' + 'D' + '\\b');
const SECRET_PATTERNS = [
  /sk_[A-Za-z0-9]{10,}/,
  /whsec_[A-Za-z0-9]{10,}/,
  /Bearer [A-Za-z0-9._-]{10,}/,
];

function tableRows(section) {
  const rows = [];
  for (const line of section.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('|')) continue;
    const cells = trimmed
      .split('|')
      .slice(1, -1)
      .map((cell) => cell.trim());
    if (cells.length === 0) continue;
    if (cells.every((cell) => /^-+$/.test(cell.replace(/:/g, '')))) continue;
    if (cells[0] === 'Step') continue;
    rows.push(cells);
  }
  return rows;
}

// ---------------------------------------------------------------------------
// Runbook required sequence and commands
// ---------------------------------------------------------------------------

test('1. runbook states paste order 010 then 011, verification SQL, deploy commands and secret names', () => {
  const i010 = runbook.indexOf('010_pipeline_schema_additions.sql');
  const i011 = runbook.indexOf('011_apply_inbound_result.sql');
  assert.ok(i010 !== -1, 'runbook must name 010_pipeline_schema_additions.sql');
  assert.ok(i011 !== -1, 'runbook must name 011_apply_inbound_result.sql');
  assert.ok(i010 < i011, '010 must appear before 011 in the paste order');

  for (const phrase of [
    'phase3_verification.sql',
    'Success. No rows returned',
    '--no-verify-jwt',
    'supabase functions deploy webhook-sarvam --no-verify-jwt',
    'supabase functions deploy retry-events --no-verify-jwt',
    'webhook-sarvam',
    'retry-events',
    'SARVAM_WEBHOOK_SIGNING_SECRET',
    'CRON_SECRET',
    'SUPABASE_SERVICE_ROLE_KEY',
    'SUPABASE_URL',
    'x-cron-secret',
    'webhook_id',
    'ai-inbound--31666032-3218',
    '001-009',
    'non-production',
    'ap-south-1',
    'wbuqyyyucicobxygadfq',
    '<project-ref>',
  ]) {
    assert.ok(runbook.includes(phrase), `runbook must include: ${phrase}`);
  }
  assert.match(runbook, /inline[^\n]*unsigned|unsigned[^\n]*inline/i, 'inline URLs are unsigned');
  assert.match(runbook, /Verify JWT/i, 'Dashboard Verify JWT off is explained');
  assert.match(runbook, /rollback/i, 'rolled-back verification SQL is explained');
});

test('2. runbook lists the fixture CLI command for every fixture id plus duplicate and negative checks', () => {
  assert.ok(runbook.includes('node scripts/webhook-fixture.ts --fixture='));
  for (const id of fixtureIds) {
    assert.ok(runbook.includes(id), `runbook must list fixture id ${id}`);
    assert.ok(
      runbook.includes(`node scripts/webhook-fixture.ts --fixture=${id} --url=`),
      `runbook must show the CLI command for ${id}`,
    );
  }
  for (const phrase of [
    '--tamper',
    '--expired',
    '--no-signature',
    '--dry-run',
    '--timestamp=',
    'duplicate',
    'duplicate:true',
    '401',
    '500',
    'raw_save_failed',
    'bad_signature',
    'expired',
    'missing_signature',
    'quoted_mismatch',
    'synthetic_test_only: true',
    '+9190000000xx',
  ]) {
    assert.ok(runbook.includes(phrase), `runbook must include: ${phrase}`);
  }
  assert.match(runbook, /no new `webhook_events` row/i, '401 checks assert no new webhook_events row');
  assert.match(runbook, /apply failures still return HTTP \*\*`200`\*\*/i, 'apply failure returns 200');
  assert.match(runbook, /masked card digits/i, 'transcript masking check is described');
});

test('3. runbook explains the optional rate row, read-only verification queries and expected fixture outcomes', () => {
  assert.ok(runbook.includes('insert into public.rates'));
  assert.ok(runbook.includes('client_rate_per_min'));
  assert.ok(runbook.includes("values ('2026-01-01', 5.00, 60)"));
  assert.match(runbook, /select\s+/i, 'read-only select queries are included');
  for (const phrase of [
    '20261218/synthetic-%',
    "+9190000000%",
    'jsonb_array_length(score_history)',
    'public.tickets',
    'public.followups',
    'public.wallet_entries',
    'information_schema.columns',
    'v_calls_masked',
    'v_contacts_masked',
    'review_flags',
    'score_history',
    'quoted_mismatch',
    'sla_hours',
    'missed_call_task',
    'do_not_call',
    'withheld',
    'abandoned',
    'spam',
    'billed_minutes',
    '10.00',
    '-10.00',
  ]) {
    assert.ok(runbook.includes(phrase), `runbook must include: ${phrase}`);
  }
  assert.match(runbook, /estimate_request[^\n]*high/i, 'estimate ticket high');
  assert.match(runbook, /complaint[^\n]*urgent/i, 'complaint ticket urgent');
  assert.match(runbook, /callback[^\n]*normal/i, 'callback ticket normal');
  assert.match(runbook, /product_followup[^\n]*normal/i, 'product_followup ticket normal');
  assert.match(runbook, /2 billed minutes|billed_minutes` 2/i, 'wallet check expects 2 billed minutes');
});

test('4. runbook covers retry-events curl, Phase 4/8 boundaries and the pending results table', () => {
  for (const phrase of [
    'curl -i -X POST',
    'curl -X POST',
    'x-cron-secret',
    '"ok":true,"scanned"',
    '"exhausted"',
    'tries < 5',
    'Phase 8',
    'Phase 4',
    'PIPE-12/13/14',
    'PIPE-15',
    'job_runs',
    'reconcile',
    'lost-call-check',
    'ticket_id',
    'ticket_number',
    'tool_requests.response',
    'forwarded_calls',
    'calls.transfer_answered',
    'Pending',
    'OPEN',
    'never paste',
  ]) {
    assert.ok(runbook.includes(phrase), `runbook must include: ${phrase}`);
  }
  assert.match(runbook, /no scheduled jobs/i, 'runbook states it creates no scheduled jobs');

  const step8Start = runbook.indexOf('## Step 8');
  assert.ok(step8Start !== -1, 'Step 8 section must exist');
  const step8 = runbook.slice(step8Start);
  const rows = tableRows(step8);
  assert.ok(rows.length >= 12, `Step 8 table should have the results rows, got ${rows.length}`);
  const statuses = new Set();
  for (const cells of rows) {
    assert.equal(cells.length, 4, `Step 8 row must have 4 columns: ${cells.join(' | ')}`);
    const status = cells[3];
    statuses.add(status);
    assert.ok(
      ['Pending', 'OPEN', 'pass', 'fail'].includes(status),
      `Step 8 status must be Pending/OPEN/pass/fail, got "${status}"`,
    );
    if (status === 'pass' || status === 'fail') {
      assert.ok(
        cells[2] !== '' && !/^not reported$/i.test(cells[2]),
        'a pass/fail row must carry a reported observation, not "not reported"',
      );
    }
  }
  assert.ok(statuses.has('Pending') || statuses.has('OPEN') || statuses.has('pass'));
  // Key hosted verification items have rows in the Step 8 table.
  for (const label of [
    '010 applied',
    '011 applied',
    'Verification SQL PASS',
    'webhook-sarvam',
    'retry-events',
    'Edge secret names',
    'Duplicate',
    '--tamper',
    '--expired',
    '--no-signature',
    'wallet charge',
    'retry-events',
  ]) {
    assert.ok(step8.includes(label), `Step 8 table must include an item for: ${label}`);
  }
  for (const id of fixtureIds) {
    assert.ok(step8.includes(id), `Step 8 table must include a fixture send row for ${id}`);
  }
});

// ---------------------------------------------------------------------------
// Privacy, secret-literal, placeholder and scope-guard scans
// ---------------------------------------------------------------------------

test('5. runbook, fixtures, CLI and new tests contain no secret-shaped literals, placeholders, env-file reads or cron job instructions', () => {
  const files = [RUNBOOK_PATH, FIXTURE_PATH, CLI_PATH, ...NEW_TESTS];
  for (const rel of files) {
    const content = read(rel);
    for (const pattern of SECRET_PATTERNS) {
      assert.doesNotMatch(
        content,
        pattern,
        `${rel} must not contain a secret-shaped literal matching ${pattern}`,
      );
    }
    assert.doesNotMatch(content, PLACEHOLDER_RE, `${rel} must not contain an unfinished placeholder`);
    assert.ok(!content.includes(ENV_LOCAL), `${rel} must not mention ${ENV_LOCAL}`);
    assert.ok(!content.includes(CRON_SCHEDULE), `${rel} must not contain ${CRON_SCHEDULE}`);
  }
  assert.ok(!runbook.includes(CRON_SCHEDULE), 'runbook must not create scheduled jobs in Phase 3');
  assert.match(runbook, /never paste secret values/i, 'secret-value rule is stated');
  assert.match(runbook, /non-production/i, 'test-project-only rule is stated');
});

// Zero-dependency static coverage, privacy and honesty tests for the Phase 4
// runbook (Plan 04-04: LIVE-01, LIVE-03, LIVE-05, LIVE-06, CALLER-04, JOB-01,
// OPS-05, T-4-15..T-4-19). Reads committed/local files from disk only; no
// network, database or environment reads.
// Run with: node --test tests/phase4-runbook.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const RUNBOOK_PATH = 'docs/runbook-phase4.md';
const TEST_PATH = 'tests/phase4-runbook.test.mjs';
const FIXTURE_PATH = 'supabase/staging/fixtures/live-probe-fixtures.json';
const VERSIONS_PATH = 'supabase/agent/phase4/versions.json';
const TOOL_CONFIG_PATH = 'supabase/agent/phase4/tool-config.json';
const HOOK_CONFIG_PATH = 'supabase/agent/phase4/hook-config.json';
const EXPECTED_LAUNCH_PATH = 'supabase/agent/phase4/expected-launch-config.json';
const EXPECTED_PROBE_PATH = 'supabase/agent/phase4/expected-hook-probe-config.json';

const runbook = read(RUNBOOK_PATH);
const fixtures = JSON.parse(read(FIXTURE_PATH));
const fixtureIds = fixtures.map((fx) => fx.id);
const versions = JSON.parse(read(VERSIONS_PATH));

const ENV_LOCAL = '.env' + '.local';
const CRON_SCHEDULE = 'cron.' + 'schedule';
const PLACEHOLDER_RE = new RegExp('\\b' + 'TB' + 'D' + '\\b');
const SECRET_PATTERNS = [
  new RegExp('sk_' + '[A-Za-z0-9]{10,}'),
  new RegExp('whsec_' + '[A-Za-z0-9]{10,}'),
  new RegExp('Bearer ' + '[A-Za-z0-9._-]{10,}'),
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
    if (cells[0] === 'Step' || cells[0] === 'Call ID') continue;
    rows.push(cells);
  }
  return rows;
}

function validateVersionSlot(slot) {
  if (slot === null || typeof slot !== 'object') return false;
  if (slot.status === 'pending-commit') {
    return slot.sarvam_app_version === null && slot.committed_at === null;
  }
  if (slot.status === 'committed') {
    return (
      Number.isInteger(slot.sarvam_app_version) &&
      slot.sarvam_app_version > 0 &&
      typeof slot.committed_at === 'string' &&
      slot.committed_at.trim().length > 0
    );
  }
  return false;
}

// ---------------------------------------------------------------------------
// Runbook required sequence, commands, names and scope
// ---------------------------------------------------------------------------

test('1. runbook names 012 before verification SQL, JWT-off deploys, routes, env/header names and safe placeholders', () => {
  const i012 = runbook.indexOf('012_live_call.sql');
  const iVerify = runbook.indexOf('phase4_verification.sql');
  assert.ok(i012 !== -1, 'runbook must name 012_live_call.sql');
  assert.ok(iVerify !== -1, 'runbook must name phase4_verification.sql');
  assert.ok(i012 < iVerify, '012_live_call.sql must appear before phase4_verification.sql');

  for (const phrase of [
    'Success. No rows returned',
    '--no-verify-jwt',
    'supabase functions deploy live-call --no-verify-jwt',
    'supabase functions deploy keep-warm --no-verify-jwt',
    'live-call',
    'keep-warm',
    '/tool-create-ticket',
    '/caller-context',
    '/warm',
    'TOOL_SECRET',
    'CRON_SECRET',
    'SUPABASE_SERVICE_ROLE_KEY',
    'SUPABASE_URL',
    'TICKET_TOOL_MODE',
    'START_HOOK_MODE',
    'x-tool-secret',
    'x-cron-secret',
    '001-011',
    'webhook_id',
    'ai-inbound--31666032-3218',
    '<project-ref>',
    'wbuqyyyucicobxygadfq',
    'real project ref',
    'non-production',
    'ap-south-1',
    'Verify JWT',
    'rollback',
    'exact 26 output variables',
    'output-variables.json',
    'no on-end hook',
  ]) {
    assert.ok(runbook.includes(phrase), `runbook must include: ${phrase}`);
  }
  assert.match(runbook, /Only `create_ticket` is the live mid-call tool/i, 'create_ticket is the only live tool');
  assert.match(runbook, /no branch\/price lookup tool, no callback tool, no on-end hook and no live transfer/i, 'scope guard lists forbidden live behaviour');
  assert.match(runbook, /no scheduled jobs/i, 'runbook states it creates no scheduled jobs');
  assert.match(runbook, /replace `<project-ref>`|real project ref/i, 'placeholder replacement rule is stated');
});

test('2. runbook covers all eight probe scenarios, dry-run, fixture commands, expected statuses and lite/fallback drills', () => {
  for (const phrase of [
    'node scripts/live-probe.ts',
    '--base-url=',
    '--dry-run',
    '--scenario=ticket_create',
    'ticket_duplicate',
    'ticket_wrong_secret',
    '--scenario=ticket_lite',
    'ticket_lite',
    'hook_lite',
    'hook_full',
    'warm',
    'keep_warm',
    '--fixture=',
    'duplicate',
    'same_ticket',
    'T-xxxx',
    'I have noted your request.',
    '401',
    '200',
    'live_ok',
    'live_status',
    'latency_ms',
    'ticket_number',
    'exit 0',
    '2500 ms',
    '3000 ms',
    'TOOL_SECRET',
    'CRON_SECRET',
  ]) {
    assert.ok(runbook.includes(phrase), `runbook must include: ${phrase}`);
  }
  for (const id of fixtureIds) {
    assert.ok(runbook.includes(id), `runbook must list fixture id ${id}`);
    assert.ok(
      runbook.includes(`--fixture=${id}`),
      `runbook must show a probe command using --fixture=${id}`,
    );
    assert.ok(
      runbook.includes(`node scripts/live-probe.ts`) &&
        runbook.includes('live-probe-fixtures.json'),
      'runbook references the live-probe CLI and fixture file',
    );
  }
  assert.match(runbook, /TICKET_TOOL_MODE=lite/, 'ticket lite mode drill sets TICKET_TOOL_MODE=lite');
  assert.match(runbook, /START_HOOK_MODE=lite/, 'hook lite mode drill sets START_HOOK_MODE=lite');
  assert.match(runbook, /START_HOOK_MODE=full/, 'hook full mode drill sets START_HOOK_MODE=full');
  assert.match(runbook, /restore `TICKET_TOOL_MODE=on`/i, 'ticket mode restore is documented');
  assert.match(runbook, /restore `START_HOOK_MODE=off`/i, 'hook mode restore is documented');
  assert.match(runbook, /no DB read|no database read/i, 'hook lite reads no DB');
  assert.match(runbook, /no ticket_number/i, 'ticket lite has no ticket number');
});

test('3. runbook covers the LIVE-03 audit CLI, profiles, snapshot schema keywords/aliases and expected verdict', () => {
  for (const phrase of [
    'live-config-audit.ts',
    '--profile=launch_hook_off',
    '--profile=hook_probe',
    '--config=',
    'custom_tools',
    'built_in_tools',
    'start_hook',
    'on_start_config',
    'on_end_hook',
    'on_end_config',
    'transfer',
    'call_transfer_config',
    'output_variables',
    'agent_id',
    'app_version',
    'tools',
    'api_tools',
    'builtin_tools',
    'on_end',
    'tool_name',
    'max_wait_ms',
    'if_it_fails',
    'save_reply_into_variable',
    'header_name',
    'attached',
    'timing',
    'variables',
    'launch_hook_off',
    'hook_probe',
    'ok:true',
    'violations:[]',
    'OUTPUT_VARIABLE_NAMES',
    'expected-launch-config.json',
    'expected-hook-probe-config.json',
    'never commit',
  ]) {
    assert.ok(runbook.includes(phrase), `runbook must include: ${phrase}`);
  }
  assert.match(runbook, /canonical keys take precedence over aliases/i, 'alias precedence is documented');
  assert.match(runbook, /never commit the actual exported config/i, 'exported configs are never committed');
  assert.match(runbook, /record only the audit verdict/i, 'only the audit verdict is recorded');
});

test('4. runbook covers Sarvam MCP/console tool+hook config, Nagaraj prompt retention, deviations and reported app_versions', () => {
  for (const phrase of [
    'tool-config.json',
    'hook-config.json',
    'versions.json',
    'AI-Inbound--c6b96606-9b6e',
    'Nagaraj',
    'no AI disclosure',
    'no recording disclosure',
    'sign-off',
    'approval',
    'S12',
    'S10/PU-06',
    'UNVERIFIED',
    'max_wait_ms',
    '3000 ms',
    'x-tool-secret',
    'TOOL_SECRET',
    'ticket_number',
    'exact 26 output variables',
    'output-variables.json',
    'launch-ticket-tool-hook-off',
    'probe-ticket-tool-hook-on',
    'committed_at',
    'reported integer',
    'prompt_instruction',
  ]) {
    assert.ok(runbook.includes(phrase), `runbook must include: ${phrase}`);
  }
  assert.match(runbook, /Nagaraj prompt unchanged/i, 'Nagaraj prompt retention is stated');
  assert.match(runbook, /do not silently rewrite or revert/i, 'prompt is not silently rewritten');
  assert.match(runbook, /baseline[\s\S]{0,60}app_version[\s\S]{0,8}3/i, 'baseline app_version 3 is mentioned');
  assert.match(runbook, /app_version[\s\S]{0,40}only from the report|only from the report[\s\S]{0,80}app_version/i, 'app_version recorded only from report');
  assert.match(runbook, /never record an `app_version` that was not reported/i, 'unreported app_version stays null');
  assert.match(runbook, /launch stays this hook-off version/i, 'launch remains hook-off');
});

test('5. runbook has the P4-01..P4-10 timed-call matrix, boundaries, hook-off provider block and Phase 8 keep-warm carry-over', () => {
  const step6Start = runbook.indexOf('## Step 6');
  assert.ok(step6Start !== -1, 'Step 6 section must exist');
  const step8Start = runbook.indexOf('## Step 8');
  assert.ok(step8Start > step6Start, 'Step 8 follows Step 6');
  const step6 = runbook.slice(step6Start, step8Start);
  const rows = tableRows(step6);
  for (let i = 1; i <= 10; i += 1) {
    const id = `P4-${String(i).padStart(2, '0')}`;
    assert.ok(step6.includes(id), `Step 6 must include ${id}`);
    assert.ok(
      rows.some((cells) => cells[0] === id && cells.length === 4),
      `Step 6 table must have a 4-column row for ${id}`,
    );
  }
  for (const phrase of [
    'Phase 5',
    'Phase 6',
    'Phase 7',
    'Phase 8',
    'JOB-10',
    'not dropped',
    '8,600',
    'phone provider',
    'contact-block UI',
    'is_blocked',
    'blocked',
    'more than 10',
    '>10',
    'Vobiz',
    'BLOCKED',
    'Pending',
    'never invent',
    'synthetic',
    '+9190000000',
    'v_review_block_suggestions',
    'Phase 3',
    'webhook-sarvam',
    'stored phone',
    'viewers get zero rows',
    'calls` RLS',
  ]) {
    assert.ok(runbook.includes(phrase), `runbook must include: ${phrase}`);
  }
  assert.match(runbook, /every-5-minute pg_cron schedule[\s\S]{0,120}Phase 8 JOB-10[\s\S]{0,40}not dropped/i, 'keep-warm schedule carried to Phase 8 JOB-10');
  assert.match(runbook, /blocking is done[^\n]*at the phone provider when supported/i, 'hook-off blocking at phone provider');
  assert.match(runbook, /contact-block UI[\s\S]{0,30}Phase 5|Phase 5[\s\S]{0,60}contact-block UI/i, 'contact-block UI is Phase 5');
  assert.match(runbook, /no schedule is created here/i, 'no schedule created in Phase 4');
  assert.match(runbook, /enable the hook-on version only after the timed/i, 'hook-on only after timed calls and sign-off');

  // CR-04-07 wording: keep-warm body names ok:true; P4-08 does not imply VIP
  // is emitted; Step 6 intro names both telephony and Step 5 version blockers.
  assert.match(
    runbook,
    /`200`[^\n]*`ok:true`, `live_ok`, `live_status` and `latency_ms`/,
    'keep-warm field list includes ok:true',
  );
  const p408Row = rows.find((cells) => cells[0] === 'P4-08');
  assert.ok(p408Row, 'Step 6 must have a P4-08 row');
  assert.ok(!/blocked\/VIP/i.test(p408Row[2]), 'P4-08 must not imply VIP is emitted');
  assert.match(p408Row[2], /VIP stays in the contact bundle only and is never emitted/i);
  assert.match(p408Row[2], /nine variables only/i);
  assert.match(
    step6,
    /Phase 2 Vobiz staging number and staging deployment[\s\S]{0,400}Step 5[\s\S]{0,300}hook-probe version/i,
    'Step 6 intro lists both the Vobiz and Step 5 version blockers',
  );
});

test('6. runbook Step 8 results table has valid statuses, honest pending handling and all required result labels', () => {
  const step8Start = runbook.indexOf('## Step 8');
  assert.ok(step8Start !== -1, 'Step 8 section must exist');
  const step8 = runbook.slice(step8Start);
  const rows = tableRows(step8);
  assert.ok(rows.length >= 30, `Step 8 table should carry the full results rows, got ${rows.length}`);

  for (const cells of rows) {
    assert.equal(cells.length, 4, `Step 8 row must have 4 columns: ${cells.join(' | ')}`);
    const status = cells[3];
    assert.ok(
      ['Pending', 'pass', 'fail', 'BLOCKED'].includes(status),
      `Step 8 status must be Pending/pass/fail/BLOCKED, got "${status}"`,
    );
    if (status === 'pass' || status === 'fail') {
      assert.ok(
        cells[2] !== '' && !/^not reported$/i.test(cells[2]),
        'a pass/fail row must carry a reported observation, not an empty or "not reported" cell',
      );
    }
    if (status === 'Pending' || status === 'BLOCKED') {
      assert.ok(
        !/^pass\b|^fail\b|ok:true|HTTP 200/i.test(cells[2]),
        `a Pending/BLOCKED row must not carry a fabricated pass/fail result cell: ${cells.join(' | ')}`,
      );
    }
  }

  for (const label of [
    '012 applied',
    'phase4_verification.sql PASS',
    '`live-call` deployed with JWT verification disabled',
    '`keep-warm` deployed with JWT verification disabled',
    'Edge secret names confirmed',
    'Mode env defaults confirmed',
    '`ticket_create` probe HTTP 200 with ticket number',
    '`ticket_duplicate` probe both 200 same ticket',
    '`ticket_wrong_secret` probe HTTP 401',
    '`ticket_lite` scenario probe exit 0',
    '`hook_lite` probe HTTP 200 empty nine keys',
    '`hook_full` probe HTTP 200 nine keys',
    '`warm` probe HTTP 200 no auth',
    '`keep_warm` probe 401 without header',
    'LIVE-03 audit launch snapshot',
    'LIVE-03 audit hook probe snapshot',
    'Launch agent version committed',
    'Hook probe agent version committed',
    'P4-01',
    'P4-02',
    'P4-03',
    'P4-04',
    'P4-05',
    'P4-06',
    'P4-07',
    'P4-08',
    'P4-09',
    'P4-10',
    'Read-only verification queries match expectations',
    'Confirmation no secret values were pasted',
  ]) {
    assert.ok(step8.includes(label), `Step 8 table must include an item for: ${label}`);
  }

  assert.match(runbook, /Every row starts \*\*`Pending`\*\*/i, 'rows authored Pending');
  assert.match(runbook, /unreported items stay[\s\S]{0,20}Pending[\s\S]{0,20}OPEN/i, 'unreported rows stay Pending/OPEN');
  assert.match(runbook, /reported failure stays `fail`/i, 'reported failures stay fail');
  assert.match(runbook, /real-phone P4 rows may remain \*\*`BLOCKED`\*\*/i, 'real-phone rows may remain BLOCKED');
  assert.match(runbook, /Never write `pass` without a reported observation/i, 'no pass without reported observation');
  assert.match(runbook, /only `Pending`, `pass`, `fail` or `BLOCKED` is allowed in the Status column/i, 'status vocabulary rule');

  // CR-04-07: P4-01..P4-09 BLOCKED observations name both prerequisites, and
  // P4-07..P4-09 specifically note the hook-probe version.
  for (let i = 1; i <= 9; i += 1) {
    const id = `P4-${String(i).padStart(2, '0')}`;
    const row = rows.find((cells) => cells[1].startsWith(id));
    assert.ok(row, `Step 8 must have a ${id} row`);
    assert.equal(row[3], 'BLOCKED', `${id} status stays BLOCKED`);
    assert.match(row[2], /Phase 2 Vobiz staging number\/deployment missing/i, `${id} names the Vobiz blocker`);
    assert.match(row[2], /Step 5[\s\S]*(uncommitted|config)/i, `${id} names the Step 5 version/config blocker`);
    if (i >= 7) {
      assert.match(row[2], /hook-probe agent version\/hook config uncommitted/i, `${id} names the hook-probe version requirement`);
    }
  }
});

test('7. versions.json has exactly two valid phase 4 slots, launch is hook-off, and mixed/invalid states are rejected', () => {
  assert.ok(versions !== null && typeof versions === 'object', 'versions.json parses as an object');
  assert.ok(Array.isArray(versions.versions), 'versions array exists');
  assert.equal(versions.versions.length, 2, 'exactly two Phase 4 version slots');
  assert.equal(versions.no_on_end_hook, true, 'no on-end hook flag stays true');
  assert.equal(versions.sarvam_app_id, 'AI-Inbound--c6b96606-9b6e', 'agent id matches staging agent');
  assert.equal(versions.baseline_hosted_version?.app_version, 3, 'baseline app_version 3 recorded');

  const ids = versions.versions.map((slot) => slot.id).sort();
  assert.deepEqual(ids, ['launch-ticket-tool-hook-off', 'probe-ticket-tool-hook-on']);
  const launchSlot = versions.versions.find((slot) => slot.id === versions.launch_version);
  assert.ok(launchSlot, 'launch_version points at a slot');
  assert.equal(launchSlot.is_launch, true, 'launch slot is marked is_launch');
  assert.equal(launchSlot.hook_mode, 'off', 'launch slot is hook-off');
  assert.equal(launchSlot.hook_attached, false, 'launch slot has hook unattached');
  const probeSlot = versions.versions.find((slot) => slot.id === 'probe-ticket-tool-hook-on');
  assert.equal(probeSlot.is_launch, false, 'probe slot is not launch');
  assert.equal(probeSlot.hook_attached, true, 'probe slot has hook attached');

  for (const slot of versions.versions) {
    assert.ok(
      validateVersionSlot(slot),
      `slot ${slot.id} must be cleanly pending or cleanly committed, got ${JSON.stringify(slot)}`,
    );
  }

  // The validator rejects mixed / invalid states.
  assert.equal(
    validateVersionSlot({ status: 'pending-commit', sarvam_app_version: 5, committed_at: null }),
    false,
    'pending with a numeric version is rejected',
  );
  assert.equal(
    validateVersionSlot({ status: 'pending-commit', sarvam_app_version: null, committed_at: '2026-12-19' }),
    false,
    'pending with committed_at is rejected',
  );
  assert.equal(
    validateVersionSlot({ status: 'committed', sarvam_app_version: null, committed_at: '2026-12-19' }),
    false,
    'committed with null version is rejected',
  );
  assert.equal(
    validateVersionSlot({ status: 'committed', sarvam_app_version: '5', committed_at: '2026-12-19' }),
    false,
    'committed with a string version is rejected',
  );
  assert.equal(
    validateVersionSlot({ status: 'committed', sarvam_app_version: 5, committed_at: '' }),
    false,
    'committed with blank committed_at is rejected',
  );
  assert.equal(
    validateVersionSlot({ status: 'committed', sarvam_app_version: 5, committed_at: '2026-12-19' }),
    true,
    'clean committed state is accepted',
  );
  assert.equal(
    validateVersionSlot({ status: 'pending-commit', sarvam_app_version: null, committed_at: null }),
    true,
    'clean pending state is accepted',
  );
});

// ---------------------------------------------------------------------------
// Privacy, secret-literal, placeholder and scope-guard scans
// ---------------------------------------------------------------------------

test('8. runbook and Phase 4 package files contain no secret-shaped literals, unfinished placeholders, env-file reads or cron job instructions', () => {
  const files = [
    RUNBOOK_PATH,
    TEST_PATH,
    VERSIONS_PATH,
    TOOL_CONFIG_PATH,
    HOOK_CONFIG_PATH,
    EXPECTED_LAUNCH_PATH,
    EXPECTED_PROBE_PATH,
    FIXTURE_PATH,
  ];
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

  assert.ok(!runbook.includes(CRON_SCHEDULE), 'runbook must not create scheduled jobs in Phase 4');
  assert.ok(!runbook.includes('pg_net'), 'runbook must not schedule pg_net job creation in Phase 4');
  assert.ok(!runbook.includes('net.http_post'), 'runbook must not emit net.http_post job instructions');
  assert.match(runbook, /never paste secret values/i, 'secret-value rule is stated');
  assert.match(runbook, /names secrets only/i, 'names-only rule is stated');
  assert.match(runbook, /non-production/i, 'test-project-only rule is stated');
  assert.match(runbook, /real caller phone numbers|caller phone numbers/i, 'no real caller numbers in reports');
  assert.match(runbook, /no secret values were pasted/i, 'secret confirmation row exists');
  assert.ok(runbook.includes('+9190000000xx'), 'synthetic +9190000000xx convention is stated');
  assert.ok(runbook.includes('<project-ref>'), 'project-ref placeholder is documented');
  assert.ok(runbook.includes('wbuqyyyucicobxygadfq'), 'test project ref is named');
});

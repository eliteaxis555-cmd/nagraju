// Zero-dependency static coverage, privacy, honesty and synthetic-fixture tests
// for the Phase 5 runbook (Plan 05-09). Reads committed local files from disk
// only; no network, database, environment-file reads or installed packages.
// Run with: node --test tests/phase5-runbook.test.mjs
//
// The results-table checks are state-agnostic by default so the same test stays
// green for the authored all-Pending state and later post-checkpoint mixed
// states. Task 1's authoring verify uses EXPECT_PENDING_ROWS=1 to additionally
// assert every W5 row is Pending with an empty result cell.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const RUNBOOK_PATH = 'docs/runbook-phase5.md';
const TEST_PATH = 'tests/phase5-runbook.test.mjs';
const FIXTURE_PATH = 'supabase/tests/phase5_browser_fixture.sql';
const CLEANUP_PATH = 'supabase/tests/phase5_browser_cleanup.sql';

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

const FIXTURE_IDS = {
  contact: '00000000-0000-4000-8000-000000000501',
  calls: [
    '00000000-0000-4000-8000-000000000502',
    '00000000-0000-4000-8000-000000000503',
    '00000000-0000-4000-8000-000000000504',
  ],
  tickets: [
    '00000000-0000-4000-8000-000000000511',
    '00000000-0000-4000-8000-000000000512',
    '00000000-0000-4000-8000-000000000513',
    '00000000-0000-4000-8000-000000000514',
    '00000000-0000-4000-8000-000000000515',
  ],
  followups: [
    '00000000-0000-4000-8000-000000000521',
    '00000000-0000-4000-8000-000000000522',
  ],
};

const PHONE_ALLOWED_RE = /^\+9190000000\d{2}$/;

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
    if (!/^W5-\d{2}$/.test(cells[0])) continue;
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

// ---------------------------------------------------------------------------
// Runbook banners, scope, deferrals, secrets/synthetic rules and Step 0-2
// ---------------------------------------------------------------------------

test('1. runbook has title, who-does-what/secrets/scope banners, routes, functions and deferrals', () => {
  for (const phrase of [
    'Phase 5 Runbook',
    'Dashboard Reads: Today, Calls, Contacts & Tickets',
    'Vercel Hobby',
    'AR-2/OPS-06',
    'host-neutral',
    'trailingSlash',
    'no rewrites',
    'NEXT_PUBLIC_SUPABASE_URL',
    'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
    'browser-config.mjs',
    'sole env reader',
    '013_dashboard_operations.sql',
    'contacts-update',
    'contact-block',
    'contact-notes',
    'lead-score-override',
    'contact-erase',
    'call-review',
    'tickets-update',
    'recording-stream',
    '/login',
    '/calls',
    '/call?id=',
    '/contacts',
    '/contacts?id=',
    '/tickets',
    'Follow-ups',
    'UI-06',
    'Phase 7',
    'Catalog',
    'Branches',
    'UI-07..UI-10',
    'UI-13',
    'Phase 6',
    'Billing',
    'Reports',
    'UI-11, UI-12',
    'Phase 8',
    'contacts search',
    'merge',
    'assignment/reassign',
    'notification email',
    'audio archive',
    'pg_cron',
    'weekly export',
    'wbuqyyyucicobxygadfq',
    'ap-south-1',
    'non-production',
    'phase5-*@example.test',
    '+9190000000xx',
    'Synthetic ...',
    'SUPABASE_SERVICE_ROLE_KEY',
    'SARVAM_API_KEY',
    'TOOL_SECRET',
    'CRON_SECRET',
    'webhook signing secret',
    'publishable/anon-equivalent',
    'Phase 2 Vobiz',
    'does not block',
    'provider-side DPDP',
    'external checklist',
  ]) {
    assert.ok(runbook.includes(phrase), `runbook must include: ${phrase}`);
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
  assert.match(runbook, /only the two public build env names/i, 'only two public env names rule');
  assert.match(runbook, /no other `NEXT_PUBLIC_\*` env name exists/i, 'no other NEXT_PUBLIC names');
  assert.match(runbook, /no server functions/i, 'no server functions stated');
  assert.match(runbook, /client-owned PRODUCTION[\s\S]{0,80}ap-south-1/i, 'production Mumbai rule');
});

test('2. runbook Steps 0-2 cover prerequisites, recording checks, 013 before verification, eight JWT-off deploys, auth and CORS notes', () => {
  const i013 = runbook.indexOf('013_dashboard_operations.sql');
  const iVerify = runbook.indexOf('phase5_verification.sql');
  assert.ok(i013 !== -1, 'runbook must name 013_dashboard_operations.sql');
  assert.ok(iVerify !== -1, 'runbook must name phase5_verification.sql');
  assert.ok(i013 < iVerify, '013_dashboard_operations.sql must appear before phase5_verification.sql');

  for (const phrase of [
    'Success. No rows returned',
    'not a migration',
    'rollback',
    'PASS notices',
    'zero rows',
    '001-012',
    '22.18',
    '24+',
    '26',
    'v26.15.0',
    'type stripping',
    'SUPABASE_URL',
    'SUPABASE_SERVICE_ROLE_KEY',
    'SARVAM_API_KEY',
    'SELECT sarvam_org_id, sarvam_workspace_id FROM public.settings WHERE id = 1;',
    'SELECT id, sarvam_app_id FROM public.agents;',
    'sarvam_org_id',
    'sarvam_workspace_id',
    'sarvam_app_id',
    '008 seed',
    'no `agents` rows',
    'agent_id',
    'recording_unavailable',
    'No recording is available for this call.',
    'Pending/BLOCKED',
    'signed URLs',
    'OFF',
    '--no-verify-jwt',
    'Verify JWT',
    'Authorization: Bearer',
    'getUser',
    'require_dashboard_actor',
    'viewer',
    '403',
    '401',
    'invokeDashboardFunction',
    'apikey',
    'https://<project-ref>.supabase.co/functions/v1/',
    'recording-stream?call_id=<uuid>',
    'preflight/CORS',
    'separately from 401/403',
    'no new secrets',
    '<project-ref>',
    'real project ref',
    'no scheduled job',
  ]) {
    assert.ok(runbook.includes(phrase), `runbook must include: ${phrase}`);
  }
  for (const fn of [
    'contacts-update',
    'contact-block',
    'contact-notes',
    'lead-score-override',
    'contact-erase',
    'call-review',
    'tickets-update',
    'recording-stream',
  ]) {
    assert.ok(
      runbook.includes(`supabase functions deploy ${fn} --no-verify-jwt`),
      `runbook must show deploy command for ${fn} with --no-verify-jwt`,
    );
  }
  assert.match(runbook, /handler-side `Authorization: Bearer` verification via Supabase Auth `getUser`/i, 'handler-side bearer verification explained');
  assert.match(runbook, /active `profiles` row and allowed role/i, 'active profile/role check explained');
  assert.match(runbook, /SARVAM_API_KEY` server-side only/i, 'SARVAM_API_KEY server-side only');
  assert.match(runbook, /nothing stored/i, 'audio streamed with nothing stored');
  assert.match(runbook, /no devDependencies/i, 'no devDependencies rule');
});

test('3. runbook Step 3 covers split package-approval/local-build/bundle-sweep gate, pins, env rule and honest BLOCKED handling', () => {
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
    'out/login/index.html',
    'out/calls/index.html',
    'out/contacts/index.html',
    'out/tickets/index.html',
    'NEXT_PUBLIC_SUPABASE_URL=https://<test-project-ref>.supabase.co',
    'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<publishable-key-from-dashboard>',
    'never the service-role key',
    'fix-forward',
    'owning Phase 5 frontend files',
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
    'browser-config.mjs',
    'BLOCKED',
    'do not fabricate results',
    'fresh `npm run build`',
  ]) {
    assert.ok(runbook.includes(phrase), `runbook must include: ${phrase}`);
  }
  assert.match(runbook, /no hosted credentials/i, 'local build uses no hosted credentials');
  assert.match(runbook, /env is read solely in `src\/lib\/browser-config\.mjs`/i, 'sole env reader rule');
  assert.match(runbook, /registry\/network is unavailable[\s\S]{0,220}BLOCKED/i, 'registry failure recorded BLOCKED');
  assert.match(runbook, /do not fabricate results/i, 'no fabricated results');
});

test('4. runbook Steps 4-6 cover synthetic users/profiles, static host deep links, fixture/cleanup, direction, wallet reference and deactivation SQL', () => {
  for (const email of [
    'phase5-admin@example.test',
    'phase5-manager@example.test',
    'phase5-agent@example.test',
    'phase5-viewer@example.test',
  ]) {
    assert.ok(runbook.includes(email), `runbook must name synthetic user ${email}`);
  }
  for (const name of [
    'Phase5 Admin User',
    'Phase5 Manager User',
    'Phase5 Agent User',
    'Phase5 Viewer User',
  ]) {
    assert.ok(runbook.includes(name), `runbook must name synthetic profile ${name}`);
  }
  for (const phrase of [
    'admin',
    'manager',
    'agent',
    'viewer',
    'synthetic passwords',
    'never committed',
    'auth.users',
    'public.profiles',
    'on conflict (id) do update',
    'active = true',
    'Vercel Hobby',
    'AR-2/OPS-06',
    'another static host',
    'redirect to `/login`',
    '/call?id=<uuid>',
    'phase5_browser_fixture.sql',
    'phase5_browser_cleanup.sql',
    'NOT A MIGRATION',
    'single transaction',
    'then reload the fixture',
    "direction = 'inbound'",
    'PHASE5-BROWSER-SYNTHETIC',
    'wallet topup and usage rows carry',
    'nulls `wallet_entries.call_id`',
    'phase5-fixture',
    'score 85 / hot',
    'customer_name',
    'site_place',
    'site_in_vizag',
    'requirements_text',
    'estimate_required',
    'tomorrow morning',
    'missed_call',
    "update public.tickets set assigned_to = (select id from public.profiles where full_name = 'Phase5 Agent User') where id = '00000000-0000-4000-8000-000000000513';",
    "update public.profiles set active = false where full_name = 'Phase5 Agent User';",
    "update public.profiles set active = true where full_name = 'Phase5 Agent User';",
    'FK-safe order',
    'never deletes `auth`',
  ]) {
    assert.ok(runbook.includes(phrase), `runbook must include: ${phrase}`);
  }
  assert.match(runbook, /synthetic only/i, 'fixture synthetic-only rule');
  assert.match(runbook, /no self-signup/i, 'login has no self-signup');
});

// ---------------------------------------------------------------------------
// Step 7 results matrix + Step 8 rules/DPDP external checklist
// ---------------------------------------------------------------------------

test('5. Step 7 has all 26 W5 rows once each with 4 cells and state-agnostic statuses; authoring env gate checks all Pending', () => {
  const header = '| ID | Item | Reported result | Status |';
  assert.ok(runbook.includes(header), 'results table header present');

  for (let i = 1; i <= 26; i += 1) {
    const id = `W5-${String(i).padStart(2, '0')}`;
    const matches = runbook.match(new RegExp(`\\b${id}\\b`, 'g')) || [];
    assert.equal(matches.length, 1, `${id} must appear exactly once in the runbook, found ${matches.length}`);
  }

  const rows = parseResultRows(runbook);
  assert.equal(rows.length, 26, `expected 26 W5 result rows, got ${rows.length}`);
  const ids = rows.map((row) => row.id);
  assert.deepEqual(ids, Array.from({ length: 26 }, (_, i) => `W5-${String(i + 1).padStart(2, '0')}`), 'W5 rows appear in order');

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
  const validAllPending = [
    { id: 'W5-01', cells: ['W5-01', 'Item one', '', 'Pending'] },
    { id: 'W5-02', cells: ['W5-02', 'Item two', 'Observed pass detail', 'pass'] },
    { id: 'W5-03', cells: ['W5-03', 'Item three', 'Observed failure detail', 'fail'] },
    { id: 'W5-04', cells: ['W5-04', 'Item four', '', 'BLOCKED'] },
    { id: 'W5-05', cells: ['W5-05', 'Item five', 'Blocked: prerequisite missing', 'BLOCKED'] },
  ];
  assert.deepEqual(validateResultRows(validAllPending), [], 'mixed valid states accepted');

  const invalidCases = [
    { id: 'W5-01', cells: ['W5-01', 'Item', '', 'Done'] },
    { id: 'W5-02', cells: ['W5-02', 'Item', 'observed', 'Pending'] },
    { id: 'W5-03', cells: ['W5-03', 'Item', '', 'pass'] },
    { id: 'W5-04', cells: ['W5-04', 'Item', 'not reported', 'fail'] },
    { id: 'W5-05', cells: ['W5-05', 'Item'] },
  ];
  for (const row of invalidCases) {
    const errors = validateResultRows([row]);
    assert.ok(errors.length > 0, `invalid row must be rejected: ${JSON.stringify(row.cells)}`);
  }
});

test('7. Step 7 read-only verification queries and Step 2/3/7 have required read-only terms; Step 8 has honesty rules and DPDP external checklist', () => {
  const iReadOnly = runbook.indexOf('### Read-only verification queries');
  const iStep8 = runbook.indexOf('## Step 8');
  assert.ok(iReadOnly !== -1, 'read-only verification queries subsection exists');
  assert.ok(iStep8 > iReadOnly, 'Step 8 follows the read-only verification queries');
  const readOnly = runbook.slice(iReadOnly, iStep8);
  assert.doesNotMatch(readOnly, /\b(?:insert\s+into|delete\s+from|update\s+public\.|alter\s+table|drop\s+table)\b/i, 'read-only queries contain SELECT only');
  assert.match(readOnly, /\bselect\b/i, 'read-only queries use SELECT');

  for (const phrase of [
    'audit_log',
    'ticket_events',
    'notifications',
    'v_wallet',
    'contact_update',
    'contact_block',
    'score_override',
    'contact_erase',
    'ticket_update',
    'call_outcome_override',
    'call_transfer_answered',
    'call_star',
    'assignee_deactivated',
    'sla_hours',
    'low_balance_amount',
    'SELECT sarvam_org_id, sarvam_workspace_id FROM public.settings WHERE id = 1;',
    'SELECT id, sarvam_app_id FROM public.agents;',
    'No secret-value scan',
  ]) {
    assert.ok(runbook.includes(phrase), `runbook must include: ${phrase}`);
  }

  for (const phrase of [
    'Recording rules',
    'Allowed Status values are only `Pending`, `pass`, `fail` or `BLOCKED`',
    'Task 3 may fill only',
    'final hosted checkpoint may fill only',
    'Unreported items stay `Pending`/`OPEN`',
    'reported failures stay `fail`',
    'Never write `pass` without a reported observation',
    'Pending` rows keep the Reported result cell empty',
    'BLOCKED` may carry a short reason',
    'phase5_browser_cleanup.sql',
    'DPDP external checklist',
    'provider-side recordings',
    'Sarvam workspace',
    'retention',
    'future flagged-audio archive',
    'export/off-project backup copies',
    'never claimed done without confirmation',
    'do not claim provider-side deletion',
    'reported confirmation',
    'Pending/BLOCKED',
    'contact_erase',
    'nulls `ticket_events` bodies',
    'nothing is stored by the dashboard',
  ]) {
    assert.ok(runbook.includes(phrase), `runbook must include: ${phrase}`);
  }
  assert.match(runbook, /Every row is authored `Pending` with an empty Reported result cell/i, 'rows authored Pending rule');
});

// ---------------------------------------------------------------------------
// Privacy / hygiene scans
// ---------------------------------------------------------------------------

test('8. runbook, fixture, cleanup and test contain no secret-shaped literals, unfinished placeholders, cron schedule or env-file reads', () => {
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

  const allowedEnvPhraseRe = new RegExp('never read `' + ENV_LOCAL.replace(/\./g, '\\.') + '`', 'gi');
  const strippedRunbook = runbook.replace(allowedEnvPhraseRe, '');
  assert.ok(!strippedRunbook.includes(ENV_LOCAL), 'runbook may mention the env file only in the never-read rule');
  assert.match(runbook, allowedEnvPhraseRe, 'runbook states the never-read env-file rule');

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

test('9. fixture SQL is a synthetic non-migration with fixed markers, inbound calls, wallet reference and required rows', () => {
  assert.match(fixture, /NOT A MIGRATION/i, 'fixture must say NOT A MIGRATION');
  assert.match(fixture, /test[- ]project only/i, 'fixture must be test-project only');
  assert.match(fixture, /synthetic[- ]only/i, 'fixture must be synthetic only');
  assert.match(fixture, /^\s*begin;/im, 'fixture opens a transaction');
  assert.match(fixture, /^\s*commit;/im, 'fixture commits its transaction');

  assert.ok(fixture.includes('Synthetic'), 'fixture uses Synthetic names');
  assert.ok(fixture.includes('phase5-fixture'), 'fixture tag phase5-fixture present');
  assert.ok(fixture.includes('synthetic-phase5-browser-'), 'fixture interaction prefix present');
  assert.ok(fixture.includes('PHASE5-BROWSER-SYNTHETIC'), 'fixture wallet reference present');
  assert.ok(fixture.includes('"total":85'), 'fixture worked score 85 breakdown present');
  assert.ok(fixture.includes('"band":"hot"'), 'fixture worked hot band present');
  assert.ok(fixture.includes('score_history'), 'fixture score history present');

  for (const id of [
    FIXTURE_IDS.contact,
    ...FIXTURE_IDS.calls,
    ...FIXTURE_IDS.tickets,
    ...FIXTURE_IDS.followups,
  ]) {
    assert.ok(fixture.includes(id), `fixture must include fixed id ${id}`);
  }

  for (const key of ['customer_name', 'site_place', 'site_in_vizag', 'requirements_text', 'estimate_required']) {
    assert.ok(fixture.includes(key), `fixture estimate details must include ${key}`);
  }
  assert.ok(fixture.includes("'transferred'"), 'fixture includes transferred call outcome');
  assert.ok(fixture.includes("'abandoned'"), 'fixture includes abandoned call outcome');
  assert.ok(fixture.includes('transfer_answered'), 'fixture explicitly sets transfer_answered');
  assert.ok(fixture.includes("'Saturday 11am'"), 'fixture planned visit time present');
  assert.ok(fixture.includes('contact_notes'), 'fixture inserts a contact note');
  assert.ok(fixture.includes('insert into public.webhook_events'), 'fixture inserts webhook_events row');
  assert.ok(fixture.includes('{"synthetic_test_only":true}'), 'fixture webhook payload is synthetic-only');
  assert.ok(fixture.includes('insert into public.tool_requests'), 'fixture inserts tool_requests row');
  assert.ok(fixture.includes("'create_ticket'"), 'fixture tool request tool is create_ticket');
  assert.ok(fixture.includes("'synthetic-phase5-fixture-digest'"), 'fixture tool request digest marker present');

  const callInserts = fixture.match(/insert into public\.calls[\s\S]*?;/gi) || [];
  assert.equal(callInserts.length, 3, 'fixture must insert three calls');
  for (const call of callInserts) {
    assert.ok(/\bdirection\b/i.test(call), 'every fixture call insert names direction');
    assert.ok(call.includes("'inbound'"), "every fixture call sets direction 'inbound'");
  }

  const ticketInserts = fixture.match(/insert into public\.tickets[\s\S]*?;/gi) || [];
  assert.equal(ticketInserts.length, 5, 'fixture must insert five tickets');
  assert.ok(fixture.includes("'estimate_request'"), 'fixture has estimate_request tickets');
  assert.ok(fixture.includes("'complaint'"), 'fixture has complaint ticket');
  assert.ok(fixture.includes("'product_followup'"), 'fixture has product_followup ticket');
  assert.ok(fixture.includes("'in_progress'"), 'fixture has in_progress ticket');
  assert.ok(fixture.includes("'won'"), 'fixture has closed estimate outcome won');
  assert.ok(fixture.includes("'Synthetic resolution note for won estimate'"), 'fixture has resolution note');

  const followupInserts = fixture.match(/insert into public\.followups[\s\S]*?;/gi) || [];
  assert.equal(followupInserts.length, 2, 'fixture must insert two follow-ups');
  assert.ok(fixture.includes("'callback'"), 'fixture has callback follow-up');
  assert.ok(fixture.includes("'missed_call'"), 'fixture has missed_call follow-up');
  assert.ok(fixture.includes("'tomorrow morning'"), 'fixture callback requested text present');

  const walletInserts = fixture.match(/insert into public\.wallet_entries[\s\S]*?;/gi) || [];
  assert.equal(walletInserts.length, 2, 'fixture must insert two wallet entries');
  for (const wallet of walletInserts) {
    assert.ok(wallet.includes('PHASE5-BROWSER-SYNTHETIC'), 'both wallet rows carry PHASE5-BROWSER-SYNTHETIC');
  }
  assert.ok(walletInserts.some((w) => w.includes("'topup'") && w.includes('500.00')), 'topup row present');
  assert.ok(
    walletInserts.some((w) => w.includes("'usage'") && w.includes('-10.00') && w.includes(FIXTURE_IDS.calls[0])),
    'usage row is linked to the fixture call and carries the reference',
  );

  const phones = fixture.match(/\+\d+/g) || [];
  assert.ok(phones.length >= 1, 'fixture names at least one synthetic phone');
  for (const phone of phones) {
    assert.match(phone, PHONE_ALLOWED_RE, `fixture phone must match +9190000000xx synthetic pattern, got ${phone}`);
  }
  assert.ok(fixture.includes('+919000000041'), 'fixture uses synthetic phone +919000000041');

  assert.doesNotMatch(fixture, /\binsert\s+into\s+(?:auth\.|public\.(?:settings|profiles))\b/i, 'fixture must not insert settings/auth/profiles');
  assert.doesNotMatch(fixture, /\b(?:update\s+public\.|delete\s+from\s+public\.)/i, 'fixture must not update or delete rows');
});

test('10. cleanup SQL is marker-scoped, FK-safe, has WHERE on every delete and never touches settings/auth/profiles', () => {
  assert.match(cleanup, /NOT A MIGRATION/i, 'cleanup must say NOT A MIGRATION');
  assert.match(cleanup, /test[- ]project only/i, 'cleanup must be test-project only');
  assert.match(cleanup, /synthetic[- ]only/i, 'cleanup must be synthetic only');
  assert.match(cleanup, /^\s*begin;/im, 'cleanup opens a transaction');
  assert.match(cleanup, /^\s*commit;/im, 'cleanup commits its transaction');

  for (const phrase of [
    'PHASE5-BROWSER-SYNTHETIC',
    'interaction_id like',
    '+919000000041',
    'ref_id',
    'call_id',
    'contact_id',
    'entity_id',
    'FK-safe order',
  ]) {
    assert.ok(cleanup.includes(phrase), `cleanup must include: ${phrase}`);
  }
  for (const id of [
    FIXTURE_IDS.contact,
    ...FIXTURE_IDS.calls,
    ...FIXTURE_IDS.tickets,
    ...FIXTURE_IDS.followups,
  ]) {
    assert.ok(cleanup.includes(id), `cleanup must key on fixed id ${id}`);
  }

  for (const table of [
    'notifications',
    'ticket_events',
    'wallet_entries',
    'webhook_events',
    'tool_requests',
    'contact_notes',
    'calls',
    'followups',
    'tickets',
    'contacts',
    'audit_log',
  ]) {
    assert.match(cleanup, new RegExp(`delete from public\\.${table}\\b`, 'i'), `cleanup must delete from ${table}`);
  }

  const deletes = cleanup.match(/delete\s+from\s+[\s\S]*?;/gi) || [];
  assert.ok(deletes.length >= 11, `cleanup should have at least 11 delete statements, got ${deletes.length}`);
  for (const stmt of deletes) {
    assert.match(stmt, /\bwhere\b/i, 'every cleanup delete must have a WHERE clause');
    assert.doesNotMatch(stmt, /\bdelete\s+from\s+(?:auth\.|public\.(?:settings|profiles))\b/i, 'cleanup must not delete auth/settings/profiles rows');
  }
  assert.doesNotMatch(cleanup, /\bdelete\s+from\s+(?:auth\.|public\.(?:settings|profiles))\b/i, 'cleanup must not delete auth/settings/profiles');
  assert.match(
    cleanup,
    /delete from public\.wallet_entries[\s\S]*?where[\s\S]*?reference = 'PHASE5-BROWSER-SYNTHETIC'/i,
    'cleanup wallet delete matches fixture reference',
  );

  const phones = cleanup.match(/\+\d+/g) || [];
  assert.ok(phones.length >= 1, 'cleanup names the synthetic phone');
  for (const phone of phones) {
    assert.match(phone, PHONE_ALLOWED_RE, `cleanup phone must match +9190000000x synthetic pattern, got ${phone}`);
  }
  assert.ok(cleanup.includes('+919000000041'), 'cleanup uses synthetic phone +919000000041');

  const migrations = readdirSync(path.join(root, 'supabase/migrations'));
  for (const name of migrations) {
    assert.ok(!name.includes('phase5_browser'), `fixture/cleanup must not live under supabase/migrations (found ${name})`);
  }
});

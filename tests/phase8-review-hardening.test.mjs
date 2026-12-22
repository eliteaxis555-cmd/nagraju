// Zero-dependency regression tests for Phase 8 code-review hardening.
// Reads committed local files only; no network, database, credentials or
// env-file reads. Synthetic assertions only.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  readJsonBody,
  readRequestTextWithCap,
} from '../supabase/functions/_shared/dashboard-auth.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const PHASE8_MIGRATIONS = [
  '017_phase8_wallet_billing.sql',
  '018_phase8_jobs_alerts.sql',
  '019_phase8_reports.sql',
  '020_phase8_pipeline_jobs.sql',
  '021_phase8_guard_jobs.sql',
  '022_phase8_retention_archive.sql',
  '023_phase8_digest_backup.sql',
];

function stripSqlComments(sql) {
  return sql.replace(/--.*$/gm, '');
}

test('CR-01: no PL/pgSQL function declares the same local variable twice (017-023)', () => {
  const files = readdirSync(path.join(root, 'supabase/migrations')).filter((name) =>
    /^\d{3}_.*\.sql$/.test(name),
  );
  for (const name of PHASE8_MIGRATIONS) {
    assert.ok(files.includes(name), `migration ${name} must exist`);
  }
  for (const name of PHASE8_MIGRATIONS) {
    const sql = stripSqlComments(read(`supabase/migrations/${name}`));
    const fnRe = /create or replace function[\s\S]*?as \$\$([\s\S]*?)\$\$;/gi;
    let match;
    while ((match = fnRe.exec(sql)) !== null) {
      const body = match[1];
      const declMatch = /^\s*declare\b([\s\S]*?)\bbegin\b/im.exec(body);
      if (!declMatch) continue;
      const seen = new Set();
      const duplicates = new Set();
      for (const line of declMatch[1].split(/\r?\n/)) {
        const trimmed = line.trim();
        if (trimmed.length === 0) continue;
        const idMatch = /^([a-zA-Z_][a-zA-Z0-9_]*)\s+/.exec(trimmed);
        if (!idMatch) continue;
        const varName = idMatch[1];
        if (seen.has(varName)) duplicates.add(varName);
        seen.add(varName);
      }
      assert.deepEqual(
        [...duplicates],
        [],
        `${name} has duplicate PL/pgSQL local declaration(s): ${[...duplicates].join(', ')}`,
      );
    }
  }
  const m018 = read('supabase/migrations/018_phase8_jobs_alerts.sql');
  const syncBlock = m018.slice(
    m018.indexOf('create or replace function public.phase8_sync_job_dispatches()'),
    m018.indexOf('revoke all on function public.phase8_sync_job_dispatches()'),
  );
  assert.equal(
    (syncBlock.match(/^\s*v_content\s+text\s*;/gm) || []).length,
    1,
    'phase8_sync_job_dispatches declares v_content exactly once',
  );
});

test('HI-01: 017 restricts wallet_entries ledger reads to admin/manager/viewer and verifies RLS', () => {
  const m017 = stripSqlComments(read('supabase/migrations/017_phase8_wallet_billing.sql'));
  const verification = read('supabase/tests/phase8_wallet_verification.sql');

  assert.match(
    m017,
    /drop policy if exists wallet_entries_select_active on public\.wallet_entries;/i,
    'old all-active policy is dropped',
  );
  assert.match(
    m017,
    /create policy wallet_entries_select_ledger_roles on public\.wallet_entries[\s\S]{0,220}public\.is_active_user\(\)[\s\S]{0,120}public\.current_profile_role\(\) in \('admin', 'manager', 'viewer'\)/i,
    'new policy allows active admin/manager/viewer only',
  );
  const policyBlock = m017.slice(
    m017.indexOf('create policy wallet_entries_select_ledger_roles'),
    m017.indexOf('create or replace view public.v_wallet'),
  );
  assert.ok(!policyBlock.includes("'agent'"), 'agent role is excluded from the ledger policy');
  assert.match(
    m017,
    /create or replace view public\.v_wallet\s+with \(security_invoker = false\)\s+as\s+select coalesce\(sum\(w\.amount\), 0\) as balance\s+from public\.wallet_entries w\s+where public\.is_active_user\(\);/i,
    'aggregate balance view remains readable by active roles via is_active_user()',
  );
  assert.ok(!/create\s+policy[^;]*wallet_entries[^;]*for\s+(insert|update|delete|all)/i.test(m017));

  for (const marker of [
    'wallet_entries_select_ledger_roles',
    'wallet_entries_select_active',
    "p.polcmd in ('a', 'w', 'd')",
    'security_invoker',
    'agent ledger denied',
    'is_active_user()',
  ]) {
    assert.ok(verification.includes(marker), `verification SQL must prove HI-01 marker ${marker}`);
  }
  assert.ok(
    verification.includes("v_policy not ilike '%agent%'"),
    'verification asserts agent is excluded from the ledger policy',
  );
});

test('HI-02: capacity peak counts null-ended ongoing calls through the window end', () => {
  const m019 = stripSqlComments(read('supabase/migrations/019_phase8_reports.sql'));
  const m021 = stripSqlComments(read('supabase/migrations/021_phase8_guard_jobs.sql'));
  const verification = read('supabase/tests/phase8_guards_verification.sql');

  const peakFn = m019.slice(
    m019.indexOf('create or replace function public.phase8_capacity_peak('),
    m019.indexOf('revoke all on function public.phase8_capacity_peak('),
  );
  assert.ok(peakFn.includes('else p_to'), 'null-ended/null-duration rows end at p_to');
  assert.ok(
    peakFn.includes('when coalesce(c.duration_sec, 0) > 0'),
    'positive-duration rows use started_at + duration_sec',
  );
  assert.ok(
    peakFn.includes('make_interval(secs => c.duration_sec::double precision)'),
    'duration_sec converted to interval safely',
  );
  assert.ok(!peakFn.includes('coalesce(c.ended_at, c.started_at + make_interval'), 'old zero-length collapse removed');
  assert.ok(
    /apply_inbound_result[\s\S]{0,120}after the call/i.test(
      read('supabase/migrations/019_phase8_reports.sql'),
    ),
    '019 header documents the live-concurrency limitation honestly',
  );
  assert.ok(
    /truly live in-progress calls are not visible/i.test(
      read('supabase/migrations/021_phase8_guard_jobs.sql'),
    ),
    '021 header documents the live-concurrency limitation honestly',
  );
  assert.ok(!m021.includes('coalesce(ended_at, started_at + duration_sec)'), 'old 021 wording removed');
  for (const marker of [
    'ongoing null-ended',
    '2030-06-15T11:58:00.000Z',
    'null, null',
    'null, 0',
  ]) {
    assert.ok(verification.includes(marker), `guard verification must cover ${marker}`);
  }
  const runbook = read('docs/runbook-phase8.md');
  assert.ok(runbook.includes('Capacity measurement limitation (honest)'));
  assert.ok(runbook.includes('genuinely in-progress live calls are not present'));
});

test('HI-03: audio eviction uses an explicit evicted state that is never re-selected', () => {
  const m022 = stripSqlComments(
    read('supabase/migrations/022_phase8_retention_archive.sql'),
  );
  const m023 = read('supabase/migrations/023_phase8_digest_backup.sql');
  const verification = read('supabase/tests/phase8_retention_verification.sql');
  const page = read('src/app/reports/page.jsx');

  assert.ok(m022.includes('add column if not exists audio_evicted_at timestamptz'));
  const clear = m022.slice(
    m022.indexOf('create or replace function public.phase8_audio_archive_clear('),
    m022.indexOf('revoke all on function public.phase8_audio_archive_clear('),
  );
  assert.ok(clear.includes("audio_state = 'evicted'"));
  assert.ok(clear.includes('audio_evicted_at = pg_catalog.now()'));
  assert.ok(!clear.includes("audio_state = 'remote'"));
  assert.ok(clear.includes("c.audio_state = 'archived'"));
  const pending = m022.slice(
    m022.indexOf('create or replace function public.phase8_audio_archive_pending('),
    m022.indexOf('revoke all on function public.phase8_audio_archive_pending('),
  );
  assert.ok(pending.includes("c.audio_state in ('remote', 'archive_pending')"));
  assert.ok(!pending.includes("'evicted'"));
  const mark = m022.slice(
    m022.indexOf('create or replace function public.phase8_audio_archive_mark('),
    m022.indexOf('revoke all on function public.phase8_audio_archive_mark('),
  );
  assert.ok(mark.includes("c.audio_state in ('remote', 'archive_pending')"));
  assert.ok(m023.includes('c.audio_evicted_at'));
  for (const marker of [
    "v_state = 'evicted'",
    'v_evicted_at is not null',
    'evicted call is excluded from pending selection',
  ]) {
    assert.ok(verification.includes(marker), `verification must cover ${marker}`);
  }
  assert.ok(page.includes('Evicted calls are marked evicted and are not re-archived'));
});

test('MD-01/LW-01: lost-call ingest skips blocked contacts and matches inbound calls once', () => {
  const m020 = stripSqlComments(read('supabase/migrations/020_phase8_pipeline_jobs.sql'));
  const verification = read('supabase/tests/phase8_pipeline_verification.sql');
  assert.ok(m020.includes('coalesce(c.blocked, false)'));
  assert.ok(m020.includes('v_contact_do_not_call is true or v_contact_blocked is true'));
  assert.ok(m020.includes("c.direction = 'inbound'"));
  assert.ok(m020.includes('matched.matched_call_id = c.id'));
  assert.ok(m020.includes('matched_call_id uuid references public.calls (id) on delete set null'));
  for (const marker of [
    "s.source_key = 'phase8-verify-source-blocked'",
    'blocked contact created no followup',
    'outbound call at same phone/time did not suppress missed-call followup',
    'first source key consumes inbound call',
    'second source key in same batch does not reuse consumed call',
  ]) {
    assert.ok(verification.includes(marker), `verification covers ${marker}`);
  }
});

test('MD-04: cron timeouts, batch bounds and overlap guard match handler worst cases', () => {
  const m018 = read('supabase/migrations/018_phase8_jobs_alerts.sql');
  const rules = read('supabase/functions/_shared/audio-archive-rules.ts');
  const archiveHandler = read('supabase/functions/_shared/audio-archive-handler.ts');
  const reconcileHandler = read('supabase/functions/_shared/reconcile-handler.ts');
  const runbook = read('docs/runbook-phase8.md');

  assert.ok(rules.includes('MAX_PENDING_PER_RUN = 3'));
  assert.ok(rules.includes('3 recordings x 15s provider timeout = 45s worst case'));
  assert.ok(archiveHandler.includes('processes at most 3 pending candidates per run'));
  assert.ok(reconcileHandler.includes('MAX_APPLY_PER_RUN = 100'));
  assert.ok(reconcileHandler.includes('applyAttempts >= MAX_APPLY_PER_RUN'));
  assert.ok(m018.includes("'/functions/v1/audio-archive', 60000"));
  assert.ok(m018.includes("'/functions/v1/reconcile', 90000"));
  assert.ok(m018.includes("'/functions/v1/weekly-export', 90000"));
  assert.ok(m018.includes("'/functions/v1/daily-maintenance', 90000"));
  assert.ok(m018.includes('least(greatest(coalesce(p_timeout_ms, 5000), 1000), 120000)'));
  assert.ok(m018.includes('d.synced_at is null'));
  assert.ok(runbook.includes('base origin + `/functions/v1/<function-name>`'));
});

test('LW-04: reports page and helper have no dead email_not_configured branch', () => {
  const page = read('src/app/reports/page.jsx');
  const reports = read('src/lib/reports.mjs');
  const handler = read('supabase/functions/_shared/backup-export-handler.ts');
  assert.ok(!page.includes('email_not_configured'));
  assert.ok(!reports.includes('email_not_configured'));
  assert.ok(!page.includes("code === 'email_not_configured'"));
  assert.ok(handler.includes('email_copy'));
  assert.ok(page.includes('buildManualBackupResult(result.data)'));
});

test('IN-02: runbook and migration 018 document transient pg_net header exposure', () => {
  const runbook = read('docs/runbook-phase8.md');
  const m018 = read('supabase/migrations/018_phase8_jobs_alerts.sql');
  assert.ok(runbook.includes('pg_net queues outbound requests internally'));
  assert.ok(runbook.includes('transiently visible to pg_net queue internals'));
  assert.ok(runbook.includes('never widen pg_net'));
  assert.ok(m018.includes('pg_net queues'));
  assert.ok(m018.includes('transiently visible to pg_net queue internals'));
  assert.ok(m018.includes('never grant them to anon/authenticated'));
});

test('LW-06: request body caps stream and cancel oversized chunked bodies before buffering', async () => {
  const authSource = read('supabase/functions/_shared/dashboard-auth.ts');
  const lostSource = read('supabase/functions/_shared/lost-call-handler.ts');
  assert.ok(authSource.includes('export async function readRequestTextWithCap'));
  assert.ok(authSource.includes('getReader()'));
  assert.ok(authSource.includes('reader.cancel()'));
  assert.ok(lostSource.includes('readRequestTextWithCap(request, maxBytes)'));
  assert.ok(!lostSource.includes('await request.text()'));

  let cancelled = false;
  let readCalls = 0;
  const chunk = new Uint8Array(70000).fill(97);
  const fakeOversized = {
    headers: new Headers({ 'content-type': 'application/json' }),
    body: {
      getReader() {
        return {
          async read() {
            readCalls += 1;
            return { done: false, value: chunk };
          },
          async cancel() {
            cancelled = true;
          },
        };
      },
    },
    async text() {
      throw new Error('must not buffer full body');
    },
  };
  const result = await readJsonBody(fakeOversized);
  assert.equal(result.ok, false);
  assert.equal(result.response.status, 413);
  assert.deepEqual(await result.response.json(), {
    ok: false,
    error: 'payload_too_large',
  });
  assert.equal(cancelled, true);
  assert.equal(readCalls, 1);

  const smallCap = await readRequestTextWithCap(
    {
      headers: new Headers(),
      body: {
        getReader() {
          let sent = false;
          return {
            async read() {
              if (sent) return { done: true, value: undefined };
              sent = true;
              return { done: false, value: new TextEncoder().encode('{"a":1}') };
            },
            async cancel() {},
          };
        },
      },
    },
    16,
  );
  assert.deepEqual(smallCap, { ok: true, raw: '{"a":1}' });
});

test('LW-03: backup list failure reports unknown copies and upload paths use millisecond precision', () => {
  const core = read('supabase/functions/_shared/backup-export-core.ts');
  const handler = read('supabase/functions/_shared/backup-export-handler.ts');
  assert.ok(core.includes('copies_kept: number | null'));
  assert.ok(core.includes('copiesKept = null'));
  assert.ok(core.includes('pad3(d.getUTCMilliseconds())'));
  assert.ok(core.includes('list failure is reported as unknown copy count'));
  assert.ok(handler.includes('copies_kept: number | null'));
  assert.ok(handler.includes('if (raw.copies_kept === null)'));
});

test('MD-05: fresh heartbeat baseline avoids false missed alerts and digest time seconds normalize', () => {
  const m018 = stripSqlComments(read('supabase/migrations/018_phase8_jobs_alerts.sql'));
  const verification = read('supabase/tests/phase8_jobs_verification.sql');
  assert.ok(m018.includes('phase8_jobs_baseline_at timestamptz'));
  assert.ok(m018.includes('phase8_digest_baseline_at timestamptz'));
  const claim = m018.slice(
    m018.indexOf('create or replace function public.phase8_claim_job_alerts('),
    m018.indexOf('revoke all on function public.phase8_claim_job_alerts('),
  );
  assert.ok(claim.includes('v_baseline := least(coalesce(v_baseline, v_now), v_now)'));
  assert.ok(claim.includes('v_now > v_baseline + v_threshold'));
  assert.ok(claim.includes('v_deadline > v_digest_baseline and v_now >= v_deadline'));
  assert.ok(claim.includes('pg_catalog.make_time('));
  assert.ok(verification.includes('digest_time 08:00:30 normalized to 08:00'));
  assert.ok(verification.includes('fresh heartbeat baseline emits zero false job_missed alerts before threshold'));
});

test('MD-03: digest not_configured is surfaced from safe detail and never shown OK', () => {
  const m018 = stripSqlComments(read('supabase/migrations/018_phase8_jobs_alerts.sql'));
  const detail = m018.slice(
    m018.indexOf('create or replace function public.phase8_safe_job_detail('),
    m018.indexOf('revoke all on function public.phase8_safe_job_detail('),
  );
  assert.ok(detail.includes("p_body ? 'delivery_status'"));
  assert.ok(detail.includes("in (\n       'provider_accepted', 'not_configured', 'failed'\n     )") || detail.includes("'provider_accepted', 'not_configured', 'failed'"));
  assert.ok(detail.includes("p_body ? 'sent'"));
  assert.ok(detail.includes("'sent', (p_body ->> 'sent')::boolean"));
  const safety = read('src/lib/safety-net.mjs');
  assert.ok(safety.includes("delivery_status ===\n          'not_configured'") || safety.includes("delivery_status") && safety.includes("'not_configured'"));
  assert.ok(safety.includes("status = 'Not configured'"));
  assert.ok(safety.includes('Email delivery not configured; no email was sent.'));
  assert.ok(safety.includes("detailKeys: Object.freeze(['delivery_status', 'sent'])"));
});

test('CR-02: runbook base URL uses runtime config origin-only and dispatch normalizes /functions/v1', () => {
  const runbook = read('docs/runbook-phase8.md');
  const m018 = read('supabase/migrations/018_phase8_jobs_alerts.sql');

  assert.match(
    runbook,
    /values \('phase8_functions_base_url', 'https:\/\/wbuqyyyucicobxygadfq\.supabase\.co'\)/,
    'runbook sets phase8_functions_base_url runtime config to the test project origin only',
  );
  assert.doesNotMatch(
    runbook,
    /'phase8_functions_base_url',\s*'[^']*\/functions\/v1'/,
    'runbook must not set the base URL with /functions/v1',
  );
  assert.match(runbook, /insert into public\.phase8_runtime_config \(key, value\)/i);
  assert.ok(
    runbook.includes('origin') &&
      runbook.includes('the dispatcher appends `/functions/v1/<job>`'),
    'runbook explains origin + appended path',
  );
  assert.ok(
    runbook.includes('https://<project-ref>.supabase.co/functions/v1/<function-name>'),
    'runbook keeps the full function URL example',
  );
  assert.ok(runbook.includes('public.phase8_runtime_config'));
  assert.ok(runbook.includes('permission denied 42501'));
  assert.ok(runbook.includes("set_config('app.phase8_functions_base_url'"));
  assert.doesNotMatch(runbook, /^\s*alter database postgres set app\./im);

  assert.match(
    m018,
    /create table if not exists public\.phase8_runtime_config \(\s*key text primary key,\s*value text not null\s*\);/i,
    'migration 018 creates durable runtime config table',
  );
  assert.match(
    m018,
    /alter table public\.phase8_runtime_config enable row level security;/i,
  );
  assert.match(
    m018,
    /revoke all on table public\.phase8_runtime_config from public, anon, authenticated;/i,
  );
  assert.ok(
    !/create\s+policy[^;]*phase8_runtime_config/i.test(m018),
    'runtime config has no public/anon/authenticated RLS policy',
  );

  const dispatch = m018.slice(
    m018.indexOf('create or replace function public.phase8_dispatch_job('),
    m018.indexOf('revoke all on function public.phase8_dispatch_job('),
  );
  assert.ok(dispatch.includes('from public.phase8_runtime_config rc'));
  assert.ok(dispatch.includes("rc.key = 'phase8_functions_base_url'"));
  assert.ok(dispatch.includes("current_setting('app.phase8_functions_base_url', true)"));
  assert.ok(dispatch.includes("v_base like '%/functions/v1'"));
  assert.ok(dispatch.includes("pg_catalog.rtrim(v_base, '/')"));
  assert.ok(dispatch.includes('v_url := v_base || v_path;'));
  assert.ok(!dispatch.includes("rtrim(v_base, '/') || v_path"));
  assert.ok(
    dispatch.includes("v_base !~* '^https?://'"),
    'dispatch rejects a non-http base URL instead of posting a bad URL',
  );
});

function makeCleanupClient({
  callRows = [],
  callsError = null,
  backupRows = [],
  listError = null,
  removeError = null,
} = {}) {
  const calls = { queries: [], lists: [], removes: [] };
  const audioBucket = {
    async remove(names) {
      calls.removes.push({ bucket: 'phase8-call-audio', names });
      return { data: names, error: removeError };
    },
  };
  const backupBucket = {
    async list(prefix, options) {
      calls.lists.push({ bucket: 'phase8-weekly-backups', prefix, options });
      return { data: backupRows, error: listError };
    },
    async remove(names) {
      calls.removes.push({ bucket: 'phase8-weekly-backups', names });
      return { data: names, error: removeError };
    },
  };
  const client = {
    from(table) {
      calls.queries.push(table);
      if (table !== 'calls') throw new Error('unexpected table');
      return {
        select(columns) {
          calls.queries.push(columns);
          return {
            async eq(column, value) {
              calls.queries.push([column, value]);
              return { data: callRows, error: callsError };
            },
          };
        },
      };
    },
    storage: {
      from(bucketName) {
        if (bucketName === 'phase8-call-audio') return audioBucket;
        if (bucketName === 'phase8-weekly-backups') return backupBucket;
        throw new Error('unexpected bucket');
      },
    },
  };
  return { client, calls };
}

function makeCleanupBase(overrides = {}) {
  const calls = [];
  const store = {
    async updateContact() {
      throw new Error('not used');
    },
    async eraseContact(actor, contactId, reason) {
      calls.push({ actor, contactId, reason });
      if (overrides.error) return { ok: false, error: overrides.error };
      return {
        ok: true,
        data: {
          ok: true,
          erased: true,
          counts: { contact_deleted: 1, calls_deleted: 2 },
          audio: 'remote_not_stored',
        },
      };
    },
  };
  return { store, calls };
}

const CONTACT_ERASE_ID = '00000000-0000-4000-8000-000000000510';
const ARCHIVED_CALL_ID = '00000000-0000-4000-8000-000000000821';

test('CR-03: contact erasure deletes archived WAVs and stored backup copies and reports honest audio status', async () => {
  const { createContactEraseCleanupStore } = await import(
    '../supabase/functions/_shared/contact-erase-cleanup.ts'
  );
  const { client, calls } = makeCleanupClient({
    callRows: [
      {
        id: ARCHIVED_CALL_ID,
        audio_path: `calls/${ARCHIVED_CALL_ID}.wav`,
        audio_state: 'archived',
        phone_e164: '+919000000081',
      },
      { id: '00000000-0000-4000-8000-000000000822', audio_path: null, audio_state: 'remote' },
    ],
    backupRows: [
      { name: '2026-12-21T04-10-00-000Z.json', created_at: '2026-12-21T04:10:00.000Z' },
      { name: 'folder/' },
    ],
  });
  const { store, calls: baseCalls } = makeCleanupBase();
  const wrapped = createContactEraseCleanupStore(client, store);
  const result = await wrapped.eraseContact('actor-1', CONTACT_ERASE_ID, 'Synthetic erase');
  assert.equal(result.ok, true);
  assert.equal(result.data.audio, 'archived_deleted');
  assert.equal(result.data.audio_archive_objects_deleted, 1);
  assert.equal(result.data.backups, 'deleted');
  assert.equal(result.data.backup_copies_deleted, 1);
  assert.equal(result.data.emailed_backups, 'not_retractable');
  assert.deepEqual(result.data.counts, { contact_deleted: 1, calls_deleted: 2 });
  assert.equal(baseCalls.length, 1);
  assert.deepEqual(calls.queries, [
    'calls',
    'id, audio_path, audio_state',
    ['contact_id', CONTACT_ERASE_ID],
  ]);
  assert.equal(calls.lists.length, 1);
  assert.equal(calls.lists[0].bucket, 'phase8-weekly-backups');
  assert.equal(calls.lists[0].prefix, 'backups');
  assert.deepEqual(calls.removes, [
    { bucket: 'phase8-call-audio', names: [`calls/${ARCHIVED_CALL_ID}.wav`] },
    {
      bucket: 'phase8-weekly-backups',
      names: ['backups/2026-12-21T04-10-00-000Z.json'],
    },
  ]);
  const serialised = JSON.stringify(result);
  assert.ok(!serialised.includes('calls/'));
  assert.ok(!serialised.includes('+919000000081'));
  assert.ok(!serialised.includes('backups/'));
});

test('CR-03: erasure stays pass-through on RPC failure and reports cleanup failures honestly', async () => {
  const { createContactEraseCleanupStore } = await import(
    '../supabase/functions/_shared/contact-erase-cleanup.ts'
  );

  // RPC failure: no storage mutation.
  {
    const { client, calls } = makeCleanupClient({
      callRows: [{ id: ARCHIVED_CALL_ID, audio_path: 'calls/a.wav', audio_state: 'archived' }],
      backupRows: [{ name: 'backup.json' }],
    });
    const { store } = makeCleanupBase({ error: 'contact_not_found' });
    const wrapped = createContactEraseCleanupStore(client, store);
    const result = await wrapped.eraseContact('actor-1', CONTACT_ERASE_ID, 'Synthetic erase');
    assert.deepEqual(result, { ok: false, error: 'contact_not_found' });
    assert.equal(calls.removes.length, 0);
  }

  // No archived audio and no backups: remote_not_stored / none.
  {
    const { client, calls } = makeCleanupClient({
      callRows: [{ id: 'call-1', audio_path: null, audio_state: 'remote' }],
      backupRows: [],
    });
    const { store } = makeCleanupBase();
    const wrapped = createContactEraseCleanupStore(client, store);
    const result = await wrapped.eraseContact('actor-1', CONTACT_ERASE_ID, 'Synthetic erase');
    assert.equal(result.data.audio, 'remote_not_stored');
    assert.equal(result.data.audio_archive_objects_deleted, 0);
    assert.equal(result.data.backups, 'none');
    assert.equal(result.data.backup_copies_deleted, 0);
    assert.equal(calls.removes.length, 0);
  }

  // Storage removal failure is reported, not thrown, and DB erase still succeeds.
  {
    const { client } = makeCleanupClient({
      callRows: [{ id: ARCHIVED_CALL_ID, audio_path: 'calls/a.wav', audio_state: 'archived' }],
      backupRows: [{ name: 'backup.json' }],
      removeError: { message: 'raw storage detail' },
    });
    const { store } = makeCleanupBase();
    const wrapped = createContactEraseCleanupStore(client, store);
    const result = await wrapped.eraseContact('actor-1', CONTACT_ERASE_ID, 'Synthetic erase');
    assert.equal(result.ok, true);
    assert.equal(result.data.audio, 'archive_delete_failed');
    assert.equal(result.data.backups, 'delete_failed');
    assert.equal(result.data.audio_archive_objects_deleted, 0);
    assert.equal(result.data.backup_copies_deleted, 0);
    assert.ok(!JSON.stringify(result).includes('raw storage detail'));
  }

  // Backup list failure: reported as list_failed, audio still cleans up.
  {
    const { client } = makeCleanupClient({
      callRows: [{ id: ARCHIVED_CALL_ID, audio_path: 'calls/a.wav', audio_state: 'archived' }],
      listError: { message: 'raw list detail' },
    });
    const { store } = makeCleanupBase();
    const wrapped = createContactEraseCleanupStore(client, store);
    const result = await wrapped.eraseContact('actor-1', CONTACT_ERASE_ID, 'Synthetic erase');
    assert.equal(result.data.audio, 'archived_deleted');
    assert.equal(result.data.backups, 'list_failed');
    assert.ok(!JSON.stringify(result).includes('raw list detail'));
  }

  // Calls query failure: audio status is unknown, never remote_not_stored.
  {
    const { client } = makeCleanupClient({
      callsError: { message: 'raw query detail' },
      backupRows: [],
    });
    const { store } = makeCleanupBase();
    const wrapped = createContactEraseCleanupStore(client, store);
    const result = await wrapped.eraseContact('actor-1', CONTACT_ERASE_ID, 'Synthetic erase');
    assert.equal(result.data.audio, 'archive_status_unknown');
  }
});


// Zero-dependency tests for Phase 8 Plan 02: migration 018 job lattice,
// shared cron auth, Resend HTTPS sender, notification outbox, heartbeat/health
// handlers and stores, rolled-back verification SQL and entry stability
// (JOB-02, JOB-10, PIPE-12, TICKET-04).
// Run with: node --test tests/phase8-jobs-framework.test.mjs
//
// No database, network, credentials or env-file reads. Static contract tests
// read the SQL/TS files; runtime tests use fake fetch/store/client/clock and
// Web Request/Response only. Synthetic fixture values only.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  CRON_SECRET_HEADER,
  createJobCronHandler,
  cronMisconfiguredResponse,
  guardCronRequest,
} from '../supabase/functions/_shared/job-cron-auth.ts';
import {
  RESEND_API_URL,
  RESEND_DEFAULT_TIMEOUT_MS,
  createResendEmailSender,
} from '../supabase/functions/_shared/resend-email.ts';
import {
  NOTIFICATION_SUBJECT_LABELS,
  clampOutboxBatchLimit,
  drainNotificationOutbox,
  notificationSubjectForKind,
} from '../supabase/functions/_shared/notification-outbox.ts';
import {
  createHealthHandler,
  createHeartbeatHandler,
} from '../supabase/functions/_shared/heartbeat-handler.ts';
import { createSupabaseHeartbeatStore } from '../supabase/functions/_shared/heartbeat-store-supabase.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const MIGRATION_PATH = 'supabase/migrations/018_phase8_jobs_alerts.sql';
const VERIFICATION_PATH = 'supabase/tests/phase8_jobs_verification.sql';
const migration = read(MIGRATION_PATH);
const verification = read(VERIFICATION_PATH);
const stripSqlComments = (sql) => sql.replace(/--.*$/gm, '');
const cleaned = stripSqlComments(migration);
const verificationCleaned = stripSqlComments(verification);

const SHARED_FILES = [
  'supabase/functions/_shared/job-cron-auth.ts',
  'supabase/functions/_shared/resend-email.ts',
  'supabase/functions/_shared/notification-outbox.ts',
  'supabase/functions/_shared/heartbeat-handler.ts',
  'supabase/functions/_shared/heartbeat-store-supabase.ts',
];
const ENTRY_FILES = [
  'supabase/functions/health/index.ts',
  'supabase/functions/heartbeat/index.ts',
];
const ALL_NEW_FILES = [MIGRATION_PATH, VERIFICATION_PATH, ...SHARED_FILES, ...ENTRY_FILES];
const FORBIDDEN_SECRET_LITERAL_PATTERNS = [
  /sk_[A-Za-z0-9]{10,}/,
  /whsec_[A-Za-z0-9]{10,}/,
  /Bearer\s+[A-Za-z0-9._-]{10,}/,
];

function fnBlock(name, sql = migration) {
  const marker = `create or replace function public.${name}(`;
  const idx = sql.indexOf(marker);
  assert.ok(idx >= 0, `function ${name} must be declared in migration 018`);
  const tail = sql.slice(idx);
  const endIdx = tail.indexOf('\n$$;');
  return endIdx === -1 ? tail : tail.slice(0, endIdx + 4);
}

function envReads(src) {
  return [...src.matchAll(/Deno\.env\.get\('([^']+)'\)/g)].map((m) => m[1]);
}

function makeRequest({ method = 'POST', headers = {}, body, url } = {}) {
  const init = { method, headers: { ...headers } };
  if (body !== undefined) {
    init.body = typeof body === 'string' ? body : JSON.stringify(body);
  }
  return new Request(url || 'https://project.test/functions/v1/test', init);
}

async function readJson(response) {
  const text = await response.text();
  let body = null;
  try {
    body = JSON.parse(text);
  } catch {
    body = null;
  }
  return { text, body };
}

async function captureLogs(fn) {
  const lines = [];
  const original = {
    log: console.log,
    warn: console.warn,
    error: console.error,
    debug: console.debug,
  };
  const sink = (...args) => {
    lines.push(args.map((arg) => (typeof arg === 'string' ? arg : String(arg))).join(' '));
  };
  console.log = sink;
  console.warn = sink;
  console.error = sink;
  console.debug = sink;
  try {
    const value = await fn();
    return { value, lines };
  } finally {
    console.log = original.log;
    console.warn = original.warn;
    console.error = original.error;
    console.debug = original.debug;
  }
}

function assertNoSecretsOrPii(text, extras = []) {
  for (const forbidden of [
    '+919000000081',
    'Synthetic Caller',
    'synthetic_resend_key_value',
    'synthetic-cron-secret-value',
    'raw-provider-text',
    'raw-db-text',
    ...extras,
  ]) {
    assert.ok(!text.includes(forbidden), `text must not leak ${forbidden}`);
  }
}

// ---------------------------------------------------------------------------
// 1. Migration 018 static contract
// ---------------------------------------------------------------------------

test('1. migration 018 is new, after frozen 001-017, re-runnable and header-complete', () => {
  assert.ok(existsSync(path.join(root, MIGRATION_PATH)));
  const files = readdirSync(path.join(root, 'supabase/migrations'));
  for (let i = 1; i <= 17; i++) {
    const prefix = String(i).padStart(3, '0');
    assert.ok(
      files.some((name) => name.startsWith(prefix + '_')),
      `frozen migration ${prefix} must exist`,
    );
  }
  for (let i = 1; i <= 17; i++) {
    const prefix = String(i).padStart(3, '0');
    const name = files.find((entry) => entry.startsWith(prefix + '_'));
    const sql = read(`supabase/migrations/${name}`);
    for (const token of [
      'phase8_job_guard',
      'phase8_dispatch_job',
      'phase8_cron_secret',
      'phase8_claim_job_alerts',
      'phase8_claim_notifications',
    ]) {
      assert.ok(!sql.includes(token), `frozen migration ${name} must not contain ${token}`);
    }
  }
  assert.ok(files.includes('018_phase8_jobs_alerts.sql'));
  assert.ok(!files.includes('phase8_jobs_verification.sql'));

  const header = migration
    .slice(0, migration.indexOf('alter table public.notifications'))
    .replace(/--\s?/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  assert.match(header, /Phase 8/i);
  assert.match(header, /paste order:\s*18/i);
  assert.match(header, /after\s+017_phase8_wallet_billing\.sql/i);
  assert.match(header, /frozen 001-017/i);
  assert.match(header, /no earlier migration is edited/i);
  assert.match(header, /re-runnable/i);
  assert.match(header, /Expected result:\s*"Success\. No rows returned"/i);
  assert.match(header, /no provider cost or margin/i);
  for (const req of ['JOB-02', 'JOB-10', 'PIPE-12', 'TICKET-04']) {
    assert.ok(header.includes(req), `header maps ${req}`);
  }
  assert.match(header, /Secret handling/i);
  assert.match(header, /Vault/i);
  assert.match(header, /no authenticated write grants/i);
  for (const [file, content] of [
    [MIGRATION_PATH, migration],
    [VERIFICATION_PATH, verification],
    ...SHARED_FILES.map((f) => [f, read(f)]),
    ...ENTRY_FILES.map((f) => [f, read(f)]),
  ]) {
    for (const pattern of FORBIDDEN_SECRET_LITERAL_PATTERNS) {
      assert.ok(!pattern.test(content), `${file} must not contain a secret literal`);
    }
    assert.ok(!content.includes('.env.local'), `${file} must not reference .env.local`);
  }
});

test('2. migration 018 adds notifications/job_runs/webhook_events/job_dispatches schema and grants', () => {
  assert.match(
    cleaned,
    /alter table public\.notifications\s+add column if not exists delivery_status text not null default 'pending';/i,
  );
  assert.match(cleaned, /alter table public\.notifications\s+add column if not exists dedupe_key text;/i);
  assert.match(
    cleaned,
    /alter table public\.notifications\s+add column if not exists updated_at timestamptz not null default now\(\);/i,
  );
  for (const value of ['pending', 'sending', 'provider_accepted', 'not_configured', 'failed']) {
    assert.ok(cleaned.includes(`'${value}'`), `delivery_status check includes ${value}`);
  }
  assert.match(
    cleaned,
    /update public\.notifications\s+set delivery_status = 'provider_accepted'\s+where sent is true\s+and delivery_status = 'pending';/i,
  );
  assert.match(
    cleaned,
    /create unique index if not exists notifications_dedupe_key_unique\s+on public\.notifications \(dedupe_key\)\s+where dedupe_key is not null;/i,
  );
  assert.match(cleaned, /alter table public\.job_runs add column if not exists alerted_at timestamptz;/i);
  assert.match(
    cleaned,
    /create index if not exists job_runs_job_started_idx\s+on public\.job_runs \(job, started_at desc\);/i,
  );
  assert.match(
    cleaned,
    /alter table public\.webhook_events\s+add column if not exists exhausted_alerted_at timestamptz;/i,
  );
  assert.ok(
    cleaned.includes('create table if not exists public.phase8_runtime_config'),
    'runtime config table exists',
  );
  assert.ok(
    /alter table public\.phase8_runtime_config enable row level security;/i.test(cleaned),
    'runtime config RLS enabled',
  );
  assert.ok(
    /revoke all on table public\.phase8_runtime_config from public, anon, authenticated;/i.test(cleaned),
    'runtime config privileges revoked from PostgREST roles',
  );
  assert.ok(
    !/create\s+policy[^;]*phase8_runtime_config/i.test(cleaned),
    'runtime config has no public/anon/authenticated policy',
  );

  const tableBlock = cleaned.slice(
    cleaned.indexOf('create table if not exists public.job_dispatches'),
    cleaned.indexOf('alter table public.job_dispatches enable row level security'),
  );
  for (const col of [
    'id bigserial primary key',
    'request_id bigint unique',
    'job text not null',
    'path text not null',
    'timeout_ms int not null',
    'dispatched_at timestamptz not null default pg_catalog.now()',
    'synced_at timestamptz',
    'response_status int',
    'ok boolean',
    'detail jsonb',
  ]) {
    assert.ok(tableBlock.includes(col), `job_dispatches has ${col}`);
  }
  assert.ok(!/cost|margin/i.test(tableBlock));
  assert.match(
    cleaned,
    /alter table public\.job_dispatches enable row level security;/i,
  );
  assert.match(
    cleaned,
    /revoke all on table public\.job_dispatches from public, anon, authenticated;/i,
  );
  assert.ok(!/create\s+policy[^;]*job_dispatches/i.test(cleaned));
  assert.ok(!/grant[^;]*on table public\.job_dispatches[^;]*to (anon|authenticated|public)/i.test(cleaned));
  assert.ok(!/alter table public\.(notifications|job_runs|job_dispatches|webhook_events)[^;]*(cost|margin)/i.test(cleaned));
  assert.ok(!/grant\s+execute\s+on\s+function\s+public\.phase8_[^;]*to\s+(anon|authenticated|public)/i.test(cleaned));
});

test('3. all 14 new functions are SECURITY DEFINER pinned search_path with correct execute grants', () => {
  const nonTrigger = [
    ['phase8_job_guard', 'text'],
    ['phase8_ist_time_to_cron_expr', 'time without time zone'],
    ['phase8_safe_job_detail', 'jsonb'],
    ['phase8_cron_secret', ''],
    ['phase8_dispatch_job', 'text, text, integer'],
    ['phase8_sync_job_dispatches', ''],
    ['phase8_claim_job_alerts', 'timestamp with time zone'],
    ['phase8_heartbeat_cycle', 'timestamp with time zone'],
    ['phase8_claim_notifications', 'integer'],
    ['phase8_finish_notification', 'bigint, text, boolean'],
    ['phase8_health_ping', ''],
  ];
  const triggers = [
    'phase8_sync_digest_schedule',
    'phase8_ticket_alert_trigger',
    'phase8_webhook_exhausted_trigger',
  ];
  for (const [name] of [...nonTrigger, ...triggers.map((n) => [n, ''])]) {
    const block = fnBlock(name);
    assert.match(block, /security definer/i, `${name} declarative security definer`);
    assert.match(block, /set search_path = ''/i, `${name} pinned search_path = ''`);
    const sigMatch = block.match(/create or replace function public\.[a-z0-9_]+\(([^)]*)\)/i);
    assert.ok(sigMatch, `${name} signature present`);
  }
  for (const [name, params] of nonTrigger) {
    const sig = `${name}(${params})`;
    assert.ok(
      new RegExp(`revoke all on function public\\.${name}\\([^)]*\\) from public, anon, authenticated;`, 'i').test(cleaned),
      `${name} execute revoked from public/anon/authenticated`,
    );
    assert.ok(
      new RegExp(`grant execute on function public\\.${name}\\([^)]*\\) to service_role;`, 'i').test(cleaned),
      `${name} granted to service_role`,
    );
    assert.ok(sig.length > 0);
  }
  for (const name of triggers) {
    assert.match(
      cleaned,
      new RegExp(`revoke all on function public\\.${name}\\(\\) from public, anon, authenticated(?:, service_role)?;`, 'i'),
    );
    assert.ok(
      !new RegExp(`grant execute on function public\\.${name}\\(\\)`, 'i').test(cleaned),
      `${name} trigger function must not be granted execute`,
    );
  }
  assert.equal((cleaned.match(/revoke all on function public\.phase8_/g) ?? []).length, 14);
  assert.equal((cleaned.match(/grant execute on function public\.phase8_/g) ?? []).length, 11);
  assert.ok(!/security invoker/i.test(cleaned));
});

test('4. phase8_job_guard SQL covers exact job conditions and safe detail allowlist/enums', () => {
  const guard = fnBlock('phase8_job_guard');
  for (const job of [
    'keep-warm', 'dispatch-due', 'retry-events', 'reconcile',
    'lost-call-check', 'ticket-sla', 'wallet-guard', 'capacity-watch',
    'audio-archive', 'daily-maintenance', 'weekly-export', 'daily-digest',
    'heartbeat',
  ]) {
    assert.ok(guard.includes(`'${job}'`), `guard covers ${job}`);
  }
  assert.ok(guard.includes('public.callback_auto_gate_open()'));
  assert.ok(guard.includes('public.webhook_events'));
  assert.ok(guard.includes("state = 'failed'"));
  assert.ok(guard.includes('tries') && guard.includes('< 5'));
  assert.ok(guard.includes("state = 'received'"));
  assert.ok(guard.includes("interval '120 seconds'"));
  assert.ok(guard.includes("public.phase8_runtime_config rc"));
  assert.ok(guard.includes("rc.key = 'vobiz_cdr_enabled'"));
  assert.ok(guard.includes("current_setting('app.vobiz_cdr_enabled', true)"));
  assert.ok(guard.includes("'on'") && guard.includes("'true'") && guard.includes("'1'"));
  assert.ok(guard.includes('jsonb_typeof(s.sla_hours)') && guard.includes('jsonb_each'));
  assert.ok(guard.includes("t.status in ('open', 'in_progress', 'waiting_customer')"));
  assert.ok(guard.includes("interval '60 minutes'"));
  assert.ok(guard.includes("s.audio_mode in ('flagged_only', 'all')"));
  assert.ok(guard.includes("c.audio_state = 'archive_pending'"));
  assert.ok(guard.includes('c.starred_for_archive is true'));
  assert.ok(guard.includes('s.digest_enabled is true') && guard.includes('s.digest_time is not null'));
  assert.match(guard, /return false;\s*end;\s*\$\$;/i);

  const ist = fnBlock('phase8_ist_time_to_cron_expr');
  assert.ok(ist.includes('extract(hour from p_time)'));
  assert.ok(ist.includes('extract(minute from p_time)'));
  assert.ok(ist.includes('- 330') && ist.includes('1440'));
  assert.ok(ist.includes("' * * *'"));

  const detail = fnBlock('phase8_safe_job_detail');
  for (const key of [
    'retried', 'exhausted', 'backfilled', 'deliveries_retried',
    'missed_created', 'raw_payloads_purged', 'job_logs_purged',
    'db_percent', 'storage_percent', 'transcript_trimmed',
    'transcript_retention_days', 'archived_count', 'archive_bytes',
    'cap_mb', 'evicted_count', 'pending_count', 'copies_kept',
    'storage_copy', 'email_copy', 'delivery_status', 'sent', 'trigger', 'provider_configured',
  ]) {
    assert.ok(detail.includes(`'${key}'`), `safe detail allowlists ${key}`);
  }
  assert.ok(detail.includes("p_body ? 'processed'"));
  assert.ok(detail.includes("jsonb_build_object('retried', v_num)"));
  assert.ok(detail.includes("in ('created', 'failed')"));
  assert.ok(detail.includes("in ('accepted', 'not_configured', 'failed')"));
  assert.ok(detail.includes("in ('provider_accepted', 'not_configured', 'failed')") || detail.includes("'provider_accepted', 'not_configured', 'failed'"));
  assert.ok(detail.includes("p_body ? 'sent'"));
  assert.ok(detail.includes("'sent', (p_body ->> 'sent')::boolean"));
  assert.ok(detail.includes("in ('weekly', 'manual')"));
  assert.ok(detail.includes("jsonb_typeof(p_body -> 'provider_configured') = 'boolean'"));
  assert.ok(!detail.includes('phone'));
  assert.ok(!detail.includes('recipient'));
  assert.ok(!detail.includes('secret'));
});

test('5. all 12 static cron.schedule upserts plus dynamic digest trigger are exact and secret-free', () => {
  const staticMatches = [
    ...cleaned.matchAll(
      /select cron\.schedule\(\s*'(phase8-[a-z-]+)',\s*'([^']+)',\s*\$\$select public\.phase8_dispatch_job\('([^']+)', '([^']+)', (\d+)\)\$\$\s*\);/g,
    ),
  ];
  assert.equal(staticMatches.length, 12, 'exactly 12 static schedules');
  const expected = [
    ['phase8-keep-warm', '*/5 * * * *', 'keep-warm', '/functions/v1/keep-warm', 5000],
    ['phase8-dispatch-due', '* * * * *', 'dispatch-due', '/functions/v1/dispatch-due', 10000],
    ['phase8-retry-events', '*/5 * * * *', 'retry-events', '/functions/v1/retry-events', 10000],
    ['phase8-reconcile', '*/15 * * * *', 'reconcile', '/functions/v1/reconcile', 90000],
    ['phase8-lost-call-check', '0 * * * *', 'lost-call-check', '/functions/v1/lost-call-check', 30000],
    ['phase8-ticket-sla', '*/5 * * * *', 'ticket-sla', '/functions/v1/ticket-sla', 5000],
    ['phase8-wallet-guard', '*/5 * * * *', 'wallet-guard', '/functions/v1/wallet-guard', 5000],
    ['phase8-capacity-watch', '*/15 * * * *', 'capacity-watch', '/functions/v1/capacity-watch', 5000],
    ['phase8-audio-archive', '*/5 * * * *', 'audio-archive', '/functions/v1/audio-archive', 60000],
    ['phase8-daily-maintenance', '30 21 * * *', 'daily-maintenance', '/functions/v1/daily-maintenance', 90000],
    ['phase8-weekly-export', '30 20 * * 6', 'weekly-export', '/functions/v1/weekly-export', 90000],
    ['phase8-heartbeat', '0 * * * *', 'heartbeat', '/functions/v1/heartbeat', 10000],
  ];
  const parsed = staticMatches.map((m) => [m[1], m[2], m[3], m[4], Number(m[5])]);
  assert.deepEqual(parsed, expected);
  assert.ok(!staticMatches.some((m) => m[1] === 'phase8-daily-digest'));
  for (const match of staticMatches) {
    const timeout = Number(match[5]);
    assert.ok(timeout >= 5000 && timeout <= 120000, 'explicit timeout 5-120s under the 150s wall clock');
    assert.ok(match[4] === `/functions/v1/${match[3]}`);
  }
  assert.equal((cleaned.match(/cron\.schedule\s*\(/g) ?? []).length, 13);

  const digestFn = fnBlock('phase8_sync_digest_schedule');
  assert.ok(digestFn.includes("cron.schedule(\n        'phase8-daily-digest'") || digestFn.includes("'phase8-daily-digest'"));
  assert.ok(digestFn.includes("public.phase8_ist_time_to_cron_expr(new.digest_time)"));
  assert.ok(digestFn.includes("public.phase8_dispatch_job('daily-digest', '/functions/v1/daily-digest', 20000)"));
  assert.ok(digestFn.includes('cron.unschedule(v_job_id)'));
  assert.ok(digestFn.includes("from cron.job j") || digestFn.includes('from cron.job'));
  assert.ok(digestFn.includes('if v_job_id is not null then'));
  assert.match(
    cleaned,
    /create trigger phase8_sync_digest_schedule_trigger\s+after update of digest_enabled, digest_time on public\.settings/i,
  );
  for (const command of [
    ...staticMatches.map((m) => m[0]),
    digestFn,
  ]) {
    assert.ok(!/bearer|authorization|current_setting/i.test(command));
  }
  assert.ok(!/cron\.schedule\([^)]*'[^']*secret/i.test(cleaned));
  for (const command of staticMatches.map((m) => m[0])) {
    assert.ok(!/secret/i.test(command), 'static cron command contains no secret literal');
  }
});

test('6. Vault helper, dispatch clamp/order, sync mapping, triggers, claims and health SQL contracts', () => {
  const vault = fnBlock('phase8_cron_secret');
  assert.ok(vault.includes('vault.decrypted_secrets.decrypted_secret'));
  assert.ok(vault.includes("using 'phase8_cron_secret'"));
  assert.ok(vault.includes('order by vault.decrypted_secrets.created_at desc'));
  assert.ok(vault.includes('exception when others'));
  assert.ok(vault.includes('return null'));
  assert.ok(!vault.includes('current_setting'));
  assert.ok(!vault.includes('raise notice'));
  assert.ok(!vault.includes('raise exception'));
  assert.ok(!cleaned.includes("current_setting('app.phase8_cron_secret'"));
  assert.ok(!cleaned.includes("set_config('app.phase8_cron_secret'"));
  assert.ok(!cleaned.includes("current_setting('app.cron_secret'"));

  const dispatch = fnBlock('phase8_dispatch_job');
  assert.ok(dispatch.includes("current_setting('app.phase8_functions_base_url', true)"));
  assert.ok(dispatch.includes('from public.phase8_runtime_config rc'));
  assert.ok(dispatch.includes("rc.key = 'phase8_functions_base_url'"));
  assert.ok(dispatch.includes('public.phase8_cron_secret()'));
  assert.ok(dispatch.includes('least(greatest(coalesce(p_timeout_ms, 5000), 1000), 120000)'));
  assert.ok(dispatch.includes('if v_secret is null or v_base is null then'));
  assert.ok(dispatch.includes('return null;'));
  assert.ok(dispatch.includes("v_base like '%/functions/v1'"), 'normalizes trailing /functions/v1');
  assert.ok(dispatch.includes("length(v_base) - 13"), 'strips the 13-char /functions/v1 suffix');
  assert.ok(dispatch.includes("v_base !~* '^https?://'"), 'rejects non-http base');
  assert.ok(dispatch.includes('from public.job_dispatches d'));
  assert.ok(dispatch.includes('d.synced_at is null'), 'overlap guard checks unsynced prior dispatch');
  const idxSync = dispatch.indexOf('public.phase8_sync_job_dispatches()');
  const idxGuard = dispatch.indexOf('public.phase8_job_guard(v_job)');
  const idxOverlap = dispatch.indexOf('d.synced_at is null');
  const idxPost = dispatch.indexOf('net.http_post(');
  assert.ok(idxSync > 0 && idxGuard > idxSync && idxOverlap > idxGuard && idxPost > idxOverlap, 'sync before guard before overlap before http_post');
  assert.ok(dispatch.includes("'x-cron-secret', v_secret"));
  assert.ok(dispatch.includes("'Content-Type', 'application/json'"));
  assert.ok(dispatch.includes("'{}'::jsonb"));
  assert.ok(dispatch.includes("timeout_milliseconds") || dispatch.includes('v_timeout'));
  assert.ok(dispatch.includes('insert into public.job_dispatches'));
  assert.ok(dispatch.includes('return v_request_id;'));
  assert.ok(!dispatch.includes("'phase8_cron_secret'"));
  assert.ok(!/raise (notice|warning|log)/i.test(dispatch));

  const sync = fnBlock('phase8_sync_job_dispatches');
  assert.ok(sync.includes('net._http_response'));
  assert.ok(sync.includes('where r.id = v_d.request_id'));
  assert.ok(sync.includes('v_status between 200 and 299'));
  assert.ok(sync.includes("-> 'ok'") && sync.includes('is false'));
  assert.ok(sync.includes('public.phase8_safe_job_detail(v_parsed)'));
  assert.ok(sync.includes("interval '60 seconds'"));
  assert.ok(sync.includes('v_r.timed_out') || sync.includes('v_timed_out is true'));
  assert.ok(sync.includes('insert into public.job_runs (job, started_at, ok, detail)'));
  assert.ok(sync.includes('v_d.dispatched_at'));
  assert.ok(sync.includes('synced_at = v_now'));
  for (const key of ["'ok'", "'synced'", "'ok_count'", "'failed_count'"]) {
    assert.ok(sync.includes(key), `sync returns count key ${key}`);
  }
  assert.ok(!sync.includes('phone') && !sync.includes('transcript'));

  const ticketTrigger = fnBlock('phase8_ticket_alert_trigger');
  assert.ok(ticketTrigger.includes("new.type = 'estimate_request'"));
  assert.ok(ticketTrigger.includes("new.type = 'complaint'"));
  assert.ok(ticketTrigger.includes("'ticket_estimate_request'"));
  assert.ok(ticketTrigger.includes("'ticket_complaint'"));
  assert.ok(ticketTrigger.includes("'ticket_new:' || new.id::text"));
  assert.ok(ticketTrigger.includes('new.number'));
  assert.ok(!ticketTrigger.includes('new.summary'));
  assert.ok(!ticketTrigger.includes('new.details'));
  assert.ok(!ticketTrigger.includes('contact'));
  assert.match(cleaned, /create trigger phase8_ticket_alert_trigger\s+after insert on public\.tickets/i);

  const webhookTrigger = fnBlock('phase8_webhook_exhausted_trigger');
  assert.ok(webhookTrigger.includes("new.state = 'failed'"));
  assert.ok(webhookTrigger.includes('coalesce(new.tries, 0) >= 5'));
  assert.ok(webhookTrigger.includes('new.exhausted_alerted_at is null'));
  assert.ok(webhookTrigger.includes('set exhausted_alerted_at'));
  assert.ok(webhookTrigger.includes("'retry_exhausted'"));
  assert.ok(webhookTrigger.includes("'retry_exhausted:' || new.id::text"));
  assert.ok(webhookTrigger.includes('A failed call result exhausted 5 retries'));
  assert.match(
    cleaned,
    /create trigger phase8_webhook_exhausted_trigger\s+after update of state, tries on public\.webhook_events/i,
  );
  assert.match(cleaned, /with exhausted as \(\s*update public\.webhook_events w\s+set exhausted_alerted_at/i);
  assert.match(cleaned, /from exhausted e\s+on conflict \(dedupe_key\) where dedupe_key is not null do nothing/i);

  const claim = fnBlock('phase8_claim_job_alerts');
  for (const label of [
    'Keep-warm check', 'Due callback calling', 'Retry failed call results',
    'Call sync', 'Missed-call check', 'Due-time check', 'Credit guard',
    'Call limit watch', 'Daily summary email', 'Audio archive', 'Daily cleanup',
    'Weekly backup', 'Heartbeat',
  ]) {
    assert.ok(claim.includes(`'${label}'`), `plain job label ${label}`);
  }
  for (const threshold of [900, 2700, 900, 2700, 7200, 93600, 691200]) {
    assert.ok(claim.includes(String(threshold)), `always threshold ${threshold}`);
  }
  for (const threshold of [120, 600, 7200, 600, 600]) {
    assert.ok(claim.includes(String(threshold)), `conditional threshold ${threshold}`);
  }
  assert.ok(claim.includes("'Asia/Kolkata'"));
  assert.ok(claim.includes("'YYYYMMDDHH24'"));
  assert.ok(claim.includes('v_baseline := least(coalesce(v_baseline, v_now), v_now)'));
  assert.ok(claim.includes("s.phase8_jobs_baseline_at, s.phase8_digest_baseline_at"));
  assert.ok(claim.includes('v_now > v_baseline + v_threshold'));
  assert.ok(claim.includes('v_deadline > v_digest_baseline and v_now >= v_deadline'));
  assert.ok(claim.includes('v_now > v_digest_baseline + interval \'26 hours\''));
  assert.ok(claim.includes('pg_catalog.make_time('));
  assert.ok(claim.includes('extract(minute from v_digest_time)::int,'));
  assert.ok(verification.includes('digest_time 08:00:30 normalized to 08:00'));
  assert.ok(cleaned.includes('phase8_jobs_baseline_at timestamptz'));
  assert.ok(cleaned.includes('phase8_digest_baseline_at timestamptz'));
  assert.ok(fnBlock('phase8_sync_digest_schedule').includes('set phase8_digest_baseline_at = pg_catalog.now()'));
  assert.ok(verification.includes('fresh bootstrap baseline emitted false alerts'));
  assert.ok(verification.includes('fresh heartbeat baseline emits zero false job_missed alerts before threshold'));
  assert.ok(claim.includes("'job_failed'"));
  assert.ok(claim.includes("'job_missed:' || v_job || ':' || v_hour_key"));
  assert.ok(claim.includes("'Scheduled job failed: ' || v_label"));
  assert.ok(claim.includes("'Scheduled job has not run recently: ' || v_label"));
  assert.ok(claim.includes("interval '26 hours'"));
  assert.ok(claim.includes("interval '2 hours'"));
  assert.ok(claim.includes('v_scheduled_today'));
  for (const key of ["'ok'", "'synced'", "'failed_alerts'", "'missed_alerts'", "'alerts_created'"]) {
    assert.ok(claim.includes(key), `claim returns ${key}`);
  }
  assert.ok(!claim.includes('phone_e164') && !claim.includes('caller_name') && !claim.includes('transcript'));

  const heartbeat = fnBlock('phase8_heartbeat_cycle');
  assert.ok(heartbeat.includes('public.phase8_claim_job_alerts('));
  assert.ok(heartbeat.includes('public.phase8_health_ping()'));
  for (const key of ["'ok'", "'synced'", "'failed_alerts'", "'missed_alerts'", "'alerts_created'", "'health_ok'"]) {
    assert.ok(heartbeat.includes(key), `heartbeat cycle returns ${key}`);
  }

  const health = fnBlock('phase8_health_ping');
  assert.ok(health.includes('perform 1'));
  assert.ok(health.includes('public.settings'));
  assert.ok(health.includes('return true;'));

  const claimNotif = fnBlock('phase8_claim_notifications');
  assert.ok(claimNotif.includes("delivery_status = 'pending'"));
  assert.ok(claimNotif.includes("interval '10 minutes'"));
  assert.ok(claimNotif.includes('least(greatest(coalesce(p_limit, 50), 1), 50)'));
  assert.ok(claimNotif.includes('for update skip locked'));
  assert.ok(claimNotif.includes('returns table ('));
  assert.ok(claimNotif.includes('id bigint'));
  assert.ok(claimNotif.includes('kind text'));
  assert.ok(claimNotif.includes('ref_id text'));
  assert.ok(claimNotif.includes('body text'));
  assert.ok(!claimNotif.includes('phone') && !claimNotif.includes('sent'));

  const finish = fnBlock('phase8_finish_notification');
  assert.ok(finish.includes("in ('provider_accepted', 'not_configured', 'failed')"));
  assert.ok(finish.includes('delivery_status = p_status'));
  assert.ok(finish.includes('sent = p_sent'));
  assert.ok(finish.includes('updated_at = pg_catalog.now()'));
  assert.ok(finish.includes("delivery_status = 'sending'"));
});

test('7. verification SQL is rollback-only, NOT A MIGRATION, synthetic and covers all proofs', () => {
  assert.ok(existsSync(path.join(root, VERIFICATION_PATH)));
  assert.match(verification, /NOT A MIGRATION/i);
  assert.ok(!/^\s*commit\s*;/im.test(verificationCleaned));
  assert.match(verificationCleaned, /^\s*begin;\s*do \$\$/i);
  assert.match(verificationCleaned, /rollback;\s*$/i);
  const withoutBlocks = verificationCleaned.replace(/do \$\$[\s\S]*?\$\$;/g, ' ').trim();
  assert.equal(withoutBlocks.replace(/\s+/g, ' '), 'begin; rollback;');
  assert.equal((verificationCleaned.match(/do \$\$/g) ?? []).length, (verificationCleaned.match(/\$\$;/g) ?? []).length);
  assert.ok(!/delete\s+from\s+public\.(settings|profiles)\b/i.test(verificationCleaned));
  assert.ok(!/truncate[^;]*public\.(settings|profiles)/i.test(verificationCleaned));

  for (const token of [
    'phase8_job_guard', 'phase8_ist_time_to_cron_expr', 'phase8_safe_job_detail',
    'phase8_cron_secret', 'phase8_dispatch_job', 'phase8_sync_job_dispatches',
    'phase8_claim_job_alerts', 'phase8_heartbeat_cycle', 'phase8_health_ping',
    'phase8_claim_notifications', 'phase8_finish_notification',
    'ticket_estimate_request', 'ticket_complaint', 'retry_exhausted',
    'job_failed', 'job_missed', 'cron.job', '30 21 * * *', '30 20 * * 6',
    '2026-12-21T04:10:00+00', 'Vault secret', 'PASS', 'phase8_runtime_config',
  ]) {
    assert.ok(verification.includes(token), `verification SQL covers ${token}`);
  }
  assert.ok(verification.includes("'03:00'::time"));
  assert.ok(verification.includes("'00:00'::time"));
  assert.ok(verification.includes("'08:00'::time"));
  assert.ok(verification.includes('"processed":3'));
  assert.ok(verification.includes("provider_configured"));
  assert.ok(verification.includes('public.phase8_claim_notifications'));
  const phones = [...verificationCleaned.matchAll(/\+91\d+/g)].map((m) => m[0]);
  for (const phone of phones) {
    assert.match(phone, /^\+9190000000\d\d$/, 'only synthetic phone numbers');
  }
  for (const pattern of FORBIDDEN_SECRET_LITERAL_PATTERNS) {
    assert.ok(!pattern.test(verification), 'verification has no secret literal');
  }
});

// ---------------------------------------------------------------------------
// 8. Shared module purity and entry static contracts
// ---------------------------------------------------------------------------

test('8. shared modules stay pure erasable TS with no env/console/network and store only allowlisted access', () => {
  for (const rel of SHARED_FILES) {
    const src = read(rel);
    for (const forbidden of ['enum ', 'namespace ', 'node:', 'Deno.env', 'process.env', 'console.']) {
      assert.ok(!src.includes(forbidden), `${rel} must not contain ${forbidden}`);
    }
    assert.ok(!/\bfetch\s*\(/.test(src), `${rel} must not call raw fetch(`);
    assert.ok(!src.includes('.env.local'), `${rel} must not reference .env.local`);
  }
  const authSrc = read('supabase/functions/_shared/job-cron-auth.ts');
  assert.ok(authSrc.includes("from './webhook-processor.ts'"));
  assert.ok(authSrc.includes('constantTimeEqualString'));
  assert.ok(!authSrc.includes('.from(') && !authSrc.includes('.rpc('));
  assert.ok(!/Bearer|authorization/i.test(authSrc.replace(/\/\*[\s\S]*?\*\//g, '')));

  const resendSrc = read('supabase/functions/_shared/resend-email.ts');
  assert.ok(resendSrc.includes('https://api.resend.com/emails'));
  assert.ok(resendSrc.includes('RESEND_DEFAULT_TIMEOUT_MS = 15000'));
  assert.ok(resendSrc.includes('AbortController'));
  assert.ok(resendSrc.includes('attachments'));
  assert.ok(!/smtp:\/\/|nodemailer|sendmail/i.test(resendSrc));
  assert.ok(!resendSrc.includes('.from(') && !resendSrc.includes('.rpc('));

  const outboxSrc = read('supabase/functions/_shared/notification-outbox.ts');
  for (const label of [
    "'Scheduled job alert'", "'Call result retry alert'", "'Request alert'",
    "'Credit alert'", "'Storage alert'", "'Daily summary'", "'Callback alert'",
    "'Dashboard alert'",
  ]) {
    assert.ok(outboxSrc.includes(label), `outbox has fixed label ${label}`);
  }
  assert.ok(outboxSrc.includes('claimPendingNotifications'));
  assert.ok(outboxSrc.includes('getAlertEmail'));
  assert.ok(outboxSrc.includes('finishNotification'));
  assert.ok(!outboxSrc.includes('.from(') && !outboxSrc.includes('.rpc('));

  const handlerSrc = read('supabase/functions/_shared/heartbeat-handler.ts');
  assert.ok(handlerSrc.includes('createHeartbeatHandler'));
  assert.ok(handlerSrc.includes('createHealthHandler'));
  assert.ok(handlerSrc.includes('phase8_health_ping'));
  assert.ok(handlerSrc.includes('outbox_sent'));
  assert.ok(handlerSrc.includes('outbox_not_configured'));
  assert.ok(handlerSrc.includes('outbox_failed'));
  assert.ok(!handlerSrc.includes('.from(') && !handlerSrc.includes('.insert(') && !handlerSrc.includes('.update('));
  assert.ok(!handlerSrc.includes('.delete(') && !handlerSrc.includes('.upsert('));

  const storeSrc = read('supabase/functions/_shared/heartbeat-store-supabase.ts');
  assert.ok(storeSrc.includes("client.rpc('phase8_heartbeat_cycle'"));
  assert.ok(storeSrc.includes("client.rpc('phase8_claim_notifications'"));
  assert.ok(storeSrc.includes("client.rpc('phase8_finish_notification'"));
  assert.ok(storeSrc.includes(".from('settings')"));
  assert.ok(storeSrc.includes(".select('alert_email')"));
  assert.ok(storeSrc.includes(".eq('id', 1)"));
  assert.ok(!storeSrc.includes(".select('*')"));
  assert.ok(!storeSrc.includes('.insert(') && !storeSrc.includes('.update(') && !storeSrc.includes('.delete(') && !storeSrc.includes('.upsert('));
  assert.equal((storeSrc.match(/\.from\(/g) ?? []).length, 1);
});

test('9. health and heartbeat entries read exact env names, pin supabase-js and keep safe guards', () => {
  const healthSrc = read('supabase/functions/health/index.ts');
  assert.deepEqual(envReads(healthSrc), ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY']);
  assert.ok(healthSrc.includes("npm:@supabase/supabase-js@2.120.1"));
  assert.ok(healthSrc.includes('createClient'));
  assert.ok(healthSrc.includes('createHealthHandler'));
  assert.ok(healthSrc.includes('Deno.serve'));
  assert.ok(healthSrc.includes('server_misconfigured'));
  assert.ok(healthSrc.includes('JWT verification disabled'));
  assert.ok(!healthSrc.includes('requireAuth'));
  for (const forbidden of [
    'console.', 'process.env', 'fetch(', '.from(', '.rpc(', '.insert(',
    '.update(', '.delete(', '.upsert(', '.env.local', 'verifyJwt', 'getUser',
  ]) {
    assert.ok(!healthSrc.includes(forbidden), `health entry must not contain ${forbidden}`);
  }

  const heartbeatSrc = read('supabase/functions/heartbeat/index.ts');
  const envs = envReads(heartbeatSrc).sort();
  assert.deepEqual(envs, [
    'CRON_SECRET',
    'RESEND_API_KEY',
    'RESEND_FROM_EMAIL',
    'SUPABASE_SERVICE_ROLE_KEY',
    'SUPABASE_URL',
  ]);
  assert.ok(heartbeatSrc.includes("npm:@supabase/supabase-js@2.120.1"));
  assert.ok(heartbeatSrc.includes('createSupabaseHeartbeatStore'));
  assert.ok(heartbeatSrc.includes('createResendEmailSender'));
  assert.ok(heartbeatSrc.includes('createHeartbeatHandler'));
  assert.ok(heartbeatSrc.includes('Deno.serve'));
  assert.ok(heartbeatSrc.includes('server_misconfigured'));
  assert.ok(heartbeatSrc.includes('--no-verify-jwt'));
  for (const forbidden of [
    'console.', 'process.env', 'fetch(', '.from(', '.rpc(', '.insert(',
    '.update(', '.delete(', '.upsert(', '.env.local', 'verifyJwt', 'getUser',
  ]) {
    assert.ok(!heartbeatSrc.includes(forbidden), `heartbeat entry must not contain ${forbidden}`);
  }
});

test('10. existing Phase 3/4/7 entries remain unchanged in env reads and forbidden patterns', () => {
  const keepWarm = read('supabase/functions/keep-warm/index.ts');
  assert.deepEqual(envReads(keepWarm), ['SUPABASE_URL', 'CRON_SECRET']);
  const retry = read('supabase/functions/retry-events/index.ts');
  assert.deepEqual(envReads(retry), ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'CRON_SECRET']);
  const dispatchDue = read('supabase/functions/dispatch-due/index.ts');
  assert.deepEqual(envReads(dispatchDue), [
    'SUPABASE_URL',
    'SUPABASE_SERVICE_ROLE_KEY',
    'CRON_SECRET',
    'SARVAM_API_KEY',
  ]);
  for (const [name, src] of [
    ['keep-warm', keepWarm],
    ['retry-events', retry],
    ['dispatch-due', dispatchDue],
  ]) {
    for (const forbidden of [
      'RESEND_API_KEY', 'RESEND_FROM_EMAIL', 'createResendEmailSender',
      'createHeartbeatHandler', 'phase8_dispatch_job', 'phase8_heartbeat_cycle',
      'cron.schedule(', 'net.http_post',
    ]) {
      assert.ok(!src.includes(forbidden), `${name} must retain no Phase 8 additions (${forbidden})`);
    }
  }
});

test('11. no new dependencies and package pins stay the frozen four', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.deepEqual(pkg.dependencies, {
    '@supabase/supabase-js': '2.120.1',
    next: '16.5.3',
    react: '19.3.1',
    'react-dom': '19.3.1',
  });
  assert.ok(!('devDependencies' in pkg));
  assert.equal(Object.keys(pkg.dependencies).length, 4);
});

// ---------------------------------------------------------------------------
// 12. job-cron-auth runtime tests
// ---------------------------------------------------------------------------

const CRON_SECRET = 'synthetic-cron-secret-value';
const WRONG_SECRET = 'synthetic-wrong-cron-secret';

test('12. job-cron-auth enforces 500 misconfigured, 405 non-POST/OPTIONS, 401 wrong secret and delegates valid POST', async () => {
  for (const badSecret of ['', '   ', null, undefined]) {
    let calls = 0;
    const handler = createJobCronHandler({
      cronSecret: badSecret,
      handler: async () => {
        calls += 1;
        return new Response('{}', { status: 200 });
      },
    });
    for (const method of ['POST', 'GET', 'OPTIONS']) {
      const res = await handler(makeRequest({ method, headers: { [CRON_SECRET_HEADER]: CRON_SECRET } }));
      const { body } = await readJson(res);
      assert.equal(res.status, 500);
      assert.deepEqual(body, { ok: false, error: 'server_misconfigured' });
    }
    assert.equal(calls, 0);
  }

  let validCalls = 0;
  const handler = createJobCronHandler({
    cronSecret: CRON_SECRET,
    handler: async (request) => {
      validCalls += 1;
      return new Response(JSON.stringify({ ok: true, method: request.method }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    },
  });

  for (const method of ['GET', 'PUT', 'DELETE', 'PATCH', 'HEAD', 'OPTIONS']) {
    for (const headers of [{ [CRON_SECRET_HEADER]: CRON_SECRET }, { [CRON_SECRET_HEADER]: WRONG_SECRET }, {}]) {
      const res = await handler(makeRequest({ method, headers }));
      const { text, body } = await readJson(res);
      assert.equal(res.status, 405, `${method} returns 405`);
      assert.equal(res.headers.get('allow'), 'POST');
      assert.equal(res.headers.get('access-control-allow-origin'), null);
      assert.deepEqual(body, { ok: false, error: 'method_not_allowed' });
      assert.ok(!text.includes(CRON_SECRET));
    }
  }
  assert.equal(validCalls, 0);

  for (const headers of [
    {},
    { [CRON_SECRET_HEADER]: WRONG_SECRET },
    { [CRON_SECRET_HEADER]: '' },
    { authorization: `Bearer ${CRON_SECRET}` },
    { [CRON_SECRET_HEADER]: CRON_SECRET + 'x' },
  ]) {
    const res = await handler(makeRequest({ method: 'POST', headers }));
    const { body, text } = await readJson(res);
    assert.equal(res.status, 401);
    assert.deepEqual(body, { ok: false, error: 'unauthorized' });
    assert.ok(!text.includes(CRON_SECRET));
  }
  assert.equal(validCalls, 0);

  const res = await handler(makeRequest({ method: 'POST', headers: { [CRON_SECRET_HEADER]: CRON_SECRET }, body: { ignored: true } }));
  const { body } = await readJson(res);
  assert.equal(res.status, 200);
  assert.deepEqual(body, { ok: true, method: 'POST' });
  assert.equal(validCalls, 1);

  const thrower = createJobCronHandler({
    cronSecret: CRON_SECRET,
    handler: async () => {
      throw new Error(`boom ${CRON_SECRET} +919000000081`);
    },
  });
  const failRes = await thrower(makeRequest({ method: 'POST', headers: { [CRON_SECRET_HEADER]: CRON_SECRET } }));
  const failBody = await readJson(failRes);
  assert.equal(failRes.status, 500);
  assert.deepEqual(failBody.body, { ok: false, error: 'internal_error' });
  assert.ok(!failBody.text.includes(CRON_SECRET));
  assert.ok(!failBody.text.includes('919000000081'));

  const guardOk = guardCronRequest(
    makeRequest({ method: 'POST', headers: { [CRON_SECRET_HEADER]: CRON_SECRET } }),
    CRON_SECRET,
  );
  assert.deepEqual(guardOk, { ok: true });
  const misconfigured = await readJson(cronMisconfiguredResponse());
  assert.equal(misconfigured.body.error, 'server_misconfigured');

  const { lines } = await captureLogs(async () => {
    await handler(makeRequest({ method: 'POST', headers: { [CRON_SECRET_HEADER]: CRON_SECRET } }));
    await handler(makeRequest({ method: 'GET', headers: { [CRON_SECRET_HEADER]: CRON_SECRET } }));
  });
  assert.equal(lines.length, 0);
});

// ---------------------------------------------------------------------------
// 13. resend-email runtime tests
// ---------------------------------------------------------------------------

function makeFakeResendFetch(impl = async () => ({ status: 200, json: async () => ({ id: 'provider-id-1' }) })) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    return impl(url, init);
  };
  return { calls, fetchImpl };
}

test('13. resend sender is not_configured with zero fetch, accepts 2xx JSON id and returns fixed failures without leaks', async () => {
  assert.equal(RESEND_DEFAULT_TIMEOUT_MS, 15000);
  assert.equal(RESEND_API_URL, 'https://api.resend.com/emails');

  for (const deps of [
    { apiKey: '', fromEmail: 'sender@example.test' },
    { apiKey: 'synthetic_resend_key_value', fromEmail: '' },
    { apiKey: '   ', fromEmail: '   ' },
  ]) {
    const { calls, fetchImpl } = makeFakeResendFetch();
    const sender = createResendEmailSender({ ...deps, fetchImpl });
    assert.equal(sender.available, false);
    const res = await sender.send({ to: 'alerts@example.test', subject: 'Subject', text: 'Body' });
    assert.deepEqual(res, { ok: true, status: 'not_configured' });
    assert.equal(calls.length, 0);
  }

  const { calls, fetchImpl } = makeFakeResendFetch(async () => ({
    status: 200,
    json: async () => ({ id: 'provider-id-1', ignored: 'synthetic raw body' }),
  }));
  const sender = createResendEmailSender({
    apiKey: 'synthetic_resend_key_value',
    fromEmail: 'sender@example.test',
    fetchImpl,
  });
  assert.equal(sender.available, true);
  const ok = await sender.send({
    to: 'alerts@example.test',
    subject: 'Subject',
    text: 'Body text',
  });
  assert.deepEqual(ok, { ok: true, status: 'provider_accepted', provider_id: 'provider-id-1' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.resend.com/emails');
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.headers['Content-Type'], 'application/json');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer ' + 'synthetic_resend_key_value');
  const payload = JSON.parse(calls[0].init.body);
  assert.deepEqual(payload, {
    from: 'sender@example.test',
    to: 'alerts@example.test',
    subject: 'Subject',
    text: 'Body text',
  });
  assert.ok(!calls[0].init.body.includes('synthetic_resend_key_value'));

  const attachRes = await sender.send({
    to: 'alerts@example.test',
    subject: 'Backup',
    text: 'Body',
    attachments: [{ filename: 'backup.json', content: 'e30=', ignored: 'x' }],
  });
  assert.equal(attachRes.status, 'provider_accepted');
  const attachPayload = JSON.parse(calls[1].init.body);
  assert.deepEqual(attachPayload.attachments, [{ filename: 'backup.json', content: 'e30=' }]);

  const malformedAttach = await sender.send({
    to: 'alerts@example.test',
    subject: 'Backup',
    text: 'Body',
    attachments: [{ filename: '', content: 'e30=' }],
  });
  assert.deepEqual(malformedAttach, { ok: false, status: 'failed' });
  assert.equal(calls.length, 2);

  const noId = createResendEmailSender({
    apiKey: 'synthetic_resend_key_value',
    fromEmail: 'sender@example.test',
    fetchImpl: makeFakeResendFetch(async () => ({ status: 202, json: async () => ({}) })).fetchImpl,
  });
  assert.deepEqual(await noId.send({ to: 'a@example.test', subject: 'S', text: 'T' }), {
    ok: true,
    status: 'provider_accepted',
    provider_id: null,
  });

  const failCases = [
    async () => ({ status: 500, json: async () => ({ message: 'raw-provider-text' }) }),
    async () => ({ status: 200, json: async () => { throw new Error('bad json raw-provider-text'); } }),
    async () => ({ status: 200, json: async () => ['not-object'] }),
    async () => {
      throw new Error('network synthetic_resend_key_value raw-provider-text');
    },
    async () => ({ status: 'oops', json: async () => ({}) }),
  ];
  for (const impl of failCases) {
    const fake = makeFakeResendFetch(impl);
    const failing = createResendEmailSender({
      apiKey: 'synthetic_resend_key_value',
      fromEmail: 'sender@example.test',
      fetchImpl: fake.fetchImpl,
    });
    const result = await failing.send({
      to: 'alerts@example.test',
      subject: 'S',
      text: 'T',
    });
    assert.deepEqual(result, { ok: false, status: 'failed' });
    assert.ok(!JSON.stringify(result).includes('raw-provider-text'));
    assert.ok(!JSON.stringify(result).includes('synthetic_resend_key_value'));
    assert.ok(!JSON.stringify(result).includes('alerts@example.test'));
  }

  const blankTo = await sender.send({ to: '   ', subject: 'S', text: 'T' });
  assert.deepEqual(blankTo, { ok: false, status: 'failed' });
  assert.equal(calls.length, 2);

  let capturedSignal = null;
  const hanging = createResendEmailSender({
    apiKey: 'synthetic_resend_key_value',
    fromEmail: 'sender@example.test',
    timeoutMs: 25,
    fetchImpl: (_url, init) => {
      capturedSignal = init.signal;
      return new Promise(() => {});
    },
  });
  const started = Date.now();
  const timedOut = await hanging.send({ to: 'a@example.test', subject: 'S', text: 'T' });
  const elapsed = Date.now() - started;
  assert.deepEqual(timedOut, { ok: false, status: 'failed' });
  assert.ok(elapsed < 1000);
  assert.ok(capturedSignal instanceof AbortSignal && capturedSignal.aborted === true);

  const { lines } = await captureLogs(async () => {
    await sender.send({ to: 'alerts@example.test', subject: 'S', text: 'T' });
    await hanging.send({ to: 'a@example.test', subject: 'S', text: 'T' });
  });
  assert.equal(lines.length, 0);
});

// ---------------------------------------------------------------------------
// 14. notification-outbox runtime tests
// ---------------------------------------------------------------------------

function makeOutboxStore(overrides = {}) {
  const calls = [];
  const defaults = {
    claimPendingNotifications: async () => ({ ok: true, rows: [] }),
    getAlertEmail: async () => ({ ok: true, email: 'alerts@example.test' }),
    finishNotification: async () => ({ ok: true }),
  };
  const store = {
    calls,
    async claimPendingNotifications(limit) {
      calls.push({ method: 'claimPendingNotifications', limit });
      const fn = overrides.claimPendingNotifications || defaults.claimPendingNotifications;
      return typeof fn === 'function' ? fn(limit) : fn;
    },
    async getAlertEmail() {
      calls.push({ method: 'getAlertEmail' });
      const fn = overrides.getAlertEmail || defaults.getAlertEmail;
      return typeof fn === 'function' ? fn() : fn;
    },
    async finishNotification(id, status, sent) {
      calls.push({ method: 'finishNotification', id, status, sent });
      const fn = overrides.finishNotification || defaults.finishNotification;
      return typeof fn === 'function' ? fn(id, status, sent) : fn;
    },
  };
  return store;
}

function makeSender(overrides = {}) {
  const calls = [];
  const sender = {
    calls,
    available: overrides.available === undefined ? true : overrides.available,
    async send(input) {
      calls.push(input);
      if (overrides.throws) throw new Error('provider boom synthetic_resend_key_value alerts@example.test');
      if (typeof overrides.send === 'function') return overrides.send(input);
      if (overrides.send !== undefined) return overrides.send;
      return { ok: true, status: 'provider_accepted', provider_id: 'provider-id-1' };
    },
  };
  return sender;
}

test('14. notification outbox marks not_configured with zero provider calls and sends fixed subject labels', async () => {
  const rows = [
    { id: 1, kind: 'job_failed', ref_id: 'r1', body: 'Job body' },
    { id: 2, kind: 'retry_exhausted', ref_id: 'r2', body: 'Retry body' },
    { id: 3, kind: 'ticket_estimate_request', ref_id: 't3', body: 'Request body' },
    { id: 4, kind: 'wallet_alert', ref_id: 'w4', body: 'Credit body' },
    { id: 5, kind: 'storage_alert', ref_id: 's5', body: 'Storage body' },
    { id: 6, kind: 'daily_digest', ref_id: 'd6', body: 'Digest body' },
    { id: 7, kind: 'callback_missed', ref_id: 'c7', body: 'Callback body' },
    { id: 8, kind: 'mystery_kind', ref_id: 'u8', body: 'Generic body' },
  ];

  for (const emailResult of [{ ok: true, email: '' }, { ok: true, email: '   ' }, { ok: true, email: null }]) {
    const store = makeOutboxStore({
      claimPendingNotifications: async () => ({ ok: true, rows }),
      getAlertEmail: async () => emailResult,
    });
    const sender = makeSender();
    const counts = await drainNotificationOutbox({ store, emailSender: sender });
    assert.deepEqual(counts, { sent: 0, not_configured: 8, failed: 0 });
    assert.equal(sender.calls.length, 0);
    const finishes = store.calls.filter((c) => c.method === 'finishNotification');
    assert.equal(finishes.length, 8);
    assert.ok(finishes.every((f) => f.status === 'not_configured' && f.sent === false));
  }

  for (const sender of [makeSender({ available: false }), null]) {
    const store = makeOutboxStore({
      claimPendingNotifications: async () => ({ ok: true, rows: [rows[0]] }),
    });
    const counts = await drainNotificationOutbox({ store, emailSender: sender });
    assert.deepEqual(counts, { sent: 0, not_configured: 1, failed: 0 });
    if (sender) assert.equal(sender.calls.length, 0);
  }

  const store = makeOutboxStore({
    claimPendingNotifications: async () => ({ ok: true, rows }),
  });
  const sender = makeSender();
  const counts = await drainNotificationOutbox({ store, emailSender: sender });
  assert.deepEqual(counts, { sent: 8, not_configured: 0, failed: 0 });
  assert.equal(sender.calls.length, 8);
  assert.deepEqual(
    sender.calls.map((c) => c.subject),
    [
      NOTIFICATION_SUBJECT_LABELS.job,
      NOTIFICATION_SUBJECT_LABELS.retry,
      NOTIFICATION_SUBJECT_LABELS.request,
      NOTIFICATION_SUBJECT_LABELS.credit,
      NOTIFICATION_SUBJECT_LABELS.storage,
      NOTIFICATION_SUBJECT_LABELS.digest,
      NOTIFICATION_SUBJECT_LABELS.callback,
      NOTIFICATION_SUBJECT_LABELS.generic,
    ],
  );
  assert.deepEqual(sender.calls[0], {
    to: 'alerts@example.test',
    subject: 'Scheduled job alert',
    text: 'Job body',
  });
  const finishes = store.calls.filter((c) => c.method === 'finishNotification');
  assert.ok(finishes.every((f) => f.status === 'provider_accepted' && f.sent === true));

  assert.equal(notificationSubjectForKind('capacity_alert'), 'Scheduled job alert');
  assert.equal(notificationSubjectForKind('ticket_due_near'), 'Request alert');
  assert.equal(notificationSubjectForKind('ticket_due_past'), 'Request alert');
  assert.equal(notificationSubjectForKind('assignee_deactivated'), 'Request alert');
  assert.equal(notificationSubjectForKind(null), 'Dashboard alert');
});

test('15. notification outbox isolates per-row errors, handles provider outcomes, clamps limit and returns counts only', async () => {
  const rows = [
    { id: 10, kind: 'job_failed', ref_id: 'a', body: 'Body A', extra_pii: '+919000000081' },
    { id: 11, kind: 'job_failed', ref_id: 'b', body: 'Body B' },
    { id: 12, kind: 'job_failed', ref_id: 'c', body: 'Body C' },
    { id: 13, kind: 'job_failed', ref_id: 'd', body: 'Body D' },
  ];
  let sendIndex = 0;
  const sender = makeSender({
    send: async () => {
      sendIndex += 1;
      if (sendIndex === 1) throw new Error('provider boom +919000000081 synthetic_resend_key_value');
      if (sendIndex === 2) return { ok: false, status: 'failed' };
      if (sendIndex === 3) return { ok: true, status: 'not_configured' };
      return { ok: true, status: 'provider_accepted', provider_id: 'id' };
    },
  });
  const finishCalls = [];
  const store = makeOutboxStore({
    claimPendingNotifications: async () => ({ ok: true, rows }),
    getAlertEmail: async () => ({ ok: true, email: 'alerts@example.test' }),
    finishNotification: async (id, status, sent) => {
      finishCalls.push({ id, status, sent });
      if (id === 11) throw new Error('finish failed raw-db-text');
      return { ok: true };
    },
  });
  const { value: counts, lines } = await captureLogs(() =>
    drainNotificationOutbox({ store, emailSender: sender }),
  );
  assert.deepEqual(counts, { sent: 1, not_configured: 1, failed: 2 });
  assert.deepEqual(finishCalls, [
    { id: 10, status: 'failed', sent: false },
    { id: 11, status: 'failed', sent: false },
    { id: 12, status: 'not_configured', sent: false },
    { id: 13, status: 'provider_accepted', sent: true },
  ]);
  assert.equal(lines.length, 0);
  assert.deepEqual(Object.keys(counts).sort(), ['failed', 'not_configured', 'sent']);
  for (const call of sender.calls) {
    assert.deepEqual(Object.keys(call).sort(), ['subject', 'text', 'to']);
    assert.ok(!JSON.stringify(call).includes('extra_pii'));
  }

  // claim/getAlertEmail errors and throws never throw from drain.
  assert.deepEqual(
    await drainNotificationOutbox({
      store: makeOutboxStore({
        claimPendingNotifications: async () => {
          throw new Error('claim fail raw-db-text');
        },
      }),
      emailSender: sender,
    }),
    { sent: 0, not_configured: 0, failed: 0 },
  );
  assert.deepEqual(
    await drainNotificationOutbox({
      store: makeOutboxStore({ claimPendingNotifications: async () => ({ ok: false }) }),
      emailSender: sender,
    }),
    { sent: 0, not_configured: 0, failed: 0 },
  );
  const getEmailError = makeOutboxStore({
    claimPendingNotifications: async () => ({ ok: true, rows: [rows[0]] }),
    getAlertEmail: async () => {
      throw new Error('settings raw-db-text');
    },
  });
  assert.deepEqual(
    await drainNotificationOutbox({ store: getEmailError, emailSender: makeSender() }),
    { sent: 0, not_configured: 0, failed: 1 },
  );
  assert.equal(
    getEmailError.calls.filter((c) => c.method === 'finishNotification').length,
    0,
    'transient alert email read failure leaves row sending for stale reset',
  );

  const getEmailFailedResult = makeOutboxStore({
    claimPendingNotifications: async () => ({ ok: true, rows: [rows[0]] }),
    getAlertEmail: async () => ({ ok: false, error: 'store_error' }),
  });
  assert.deepEqual(
    await drainNotificationOutbox({ store: getEmailFailedResult, emailSender: makeSender() }),
    { sent: 0, not_configured: 0, failed: 1 },
  );
  assert.equal(
    getEmailFailedResult.calls.filter((c) => c.method === 'finishNotification').length,
    0,
  );

  const getEmailMalformed = makeOutboxStore({
    claimPendingNotifications: async () => ({ ok: true, rows: [rows[0]] }),
    getAlertEmail: async () => null,
  });
  assert.deepEqual(
    await drainNotificationOutbox({ store: getEmailMalformed, emailSender: makeSender() }),
    { sent: 0, not_configured: 0, failed: 1 },
  );

  // A successful settings row with an explicit null/blank email is genuinely
  // not_configured and is finalized as such.
  for (const blank of [{ ok: true, email: null }, { ok: true, email: '  ' }]) {
    const blankStore = makeOutboxStore({
      claimPendingNotifications: async () => ({ ok: true, rows: [rows[0]] }),
      getAlertEmail: async () => blank,
    });
    assert.deepEqual(
      await drainNotificationOutbox({ store: blankStore, emailSender: makeSender() }),
      { sent: 0, not_configured: 1, failed: 0 },
    );
    const finishes = blankStore.calls.filter((c) => c.method === 'finishNotification');
    assert.equal(finishes.length, 1);
    assert.equal(finishes[0].status, 'not_configured');
  }

  // Malformed rows ignored; batch limit clamps 1..50.
  const limitStore = makeOutboxStore({
    claimPendingNotifications: async () => ({
      ok: true,
      rows: [{ id: 'bad' }, null, { id: 1, kind: 'x', body: 'b' }],
    }),
  });
  for (const [input, expected] of [[0, 1], [-5, 1], [1, 1], [7, 7], [1000, 50], [null, 50], [undefined, 50]]) {
    limitStore.calls.length = 0;
    await drainNotificationOutbox({ store: limitStore, emailSender: makeSender(), batchLimit: input });
    assert.equal(limitStore.calls[0].limit, expected);
  }
  assert.equal(clampOutboxBatchLimit(0), 1);
  assert.equal(clampOutboxBatchLimit(999), 50);
});

// ---------------------------------------------------------------------------
// 16. heartbeat store runtime tests
// ---------------------------------------------------------------------------

function makeSupabaseClient(overrides = {}) {
  const calls = [];
  const client = {
    calls,
    async rpc(name, params) {
      calls.push({ op: 'rpc', name, params });
      if (overrides.rpc) return overrides.rpc(name, params);
      return { data: { ok: true }, error: null };
    },
    from(table) {
      calls.push({ op: 'from', table });
      if (overrides.from) return overrides.from(table);
      return {
        select(columns) {
          calls.push({ op: 'select', columns });
          return {
            eq(column, value) {
              calls.push({ op: 'eq', column, value });
              return {
                maybeSingle: async () => {
                  calls.push({ op: 'maybeSingle' });
                  return overrides.single !== undefined
                    ? overrides.single
                    : { data: { alert_email: 'alerts@example.test' }, error: null };
                },
              };
            },
          };
        },
      };
    },
  };
  return client;
}

test('16. heartbeat store wraps RPCs safely, allowlists alert_email and drops extra fields', async () => {
  const client = makeSupabaseClient({
    rpc: async (name) => {
      if (name === 'phase8_heartbeat_cycle') {
        return {
          data: {
            ok: true,
            alerts_created: 3,
            synced: 2,
            failed_alerts: 1,
            missed_alerts: 1,
            health_ok: true,
            phone_e164: '+919000000081',
          },
          error: null,
        };
      }
      if (name === 'phase8_claim_notifications') {
        return {
          data: [
            { id: 5, kind: 'job_failed', ref_id: 'r5', body: 'B5', phone_e164: '+919000000081' },
            { id: 'bad', kind: 'x', ref_id: null, body: 'bad' },
            { id: 6, kind: '', ref_id: 7, body: null },
          ],
          error: null,
        };
      }
      if (name === 'phase8_finish_notification') {
        return { data: true, error: null };
      }
      return { data: null, error: null };
    },
  });
  const store = createSupabaseHeartbeatStore(client);

  const cycle = await store.heartbeatCycle('2026-12-21T06:00:00.000Z');
  assert.deepEqual(cycle, {
    ok: true,
    alerts_created: 3,
    synced: 2,
    failed_alerts: 1,
    missed_alerts: 1,
    health_ok: true,
  });
  assert.equal(client.calls[0].op, 'rpc');
  assert.equal(client.calls[0].name, 'phase8_heartbeat_cycle');
  assert.deepEqual(client.calls[0].params, { p_now: '2026-12-21T06:00:00.000Z' });

  const claim = await store.claimPendingNotifications(999);
  assert.deepEqual(claim, {
    ok: true,
    rows: [
      { id: 5, kind: 'job_failed', ref_id: 'r5', body: 'B5' },
      { id: 6, kind: 'unknown', ref_id: '7', body: '' },
    ],
  });
  const claimCall = client.calls.find((c) => c.name === 'phase8_claim_notifications');
  assert.deepEqual(claimCall.params, { p_limit: 50 });
  assert.ok(!JSON.stringify(claim).includes('919000000081'));

  const email = await store.getAlertEmail();
  assert.equal(email.ok, true);
  assert.equal(email.email, 'alerts@example.test');
  const selectCall = client.calls.find((c) => c.op === 'select');
  assert.equal(selectCall.columns, 'alert_email');
  const eqCall = client.calls.find((c) => c.op === 'eq');
  assert.equal(eqCall.column, 'id');
  assert.equal(eqCall.value, 1);

  const finished = await store.finishNotification(5, 'provider_accepted', true);
  assert.deepEqual(finished, { ok: true, changed: true });
  const finishCall = client.calls.find((c) => c.name === 'phase8_finish_notification');
  assert.deepEqual(finishCall.params, {
    p_id: 5,
    p_status: 'provider_accepted',
    p_sent: true,
  });

  // Invalid inputs and error paths are fixed-safe.
  assert.deepEqual(await store.heartbeatCycle('  '), { ok: false, error: 'invalid_payload' });
  assert.deepEqual(
    await store.finishNotification(0, 'provider_accepted', true),
    { ok: false, error: 'invalid_payload' },
  );
  assert.deepEqual(
    await store.finishNotification(5, 'sending', true),
    { ok: false, error: 'invalid_payload' },
  );
  assert.deepEqual(
    await store.finishNotification(5, 'failed', 'yes'),
    { ok: false, error: 'invalid_payload' },
  );
  const rpcErrorClient = makeSupabaseClient({
    rpc: async () => ({ data: null, error: { message: 'raw-db-text +919000000081' } }),
  });
  const errorStore = createSupabaseHeartbeatStore(rpcErrorClient);
  const errCycle = await errorStore.heartbeatCycle('2026-12-21T06:00:00.000Z');
  assert.deepEqual(errCycle, { ok: false, error: 'store_error' });
  assert.ok(!JSON.stringify(errCycle).includes('raw-db-text'));
  assert.deepEqual(
    await errorStore.claimPendingNotifications(10),
    { ok: false, error: 'store_error' },
  );
  assert.deepEqual(
    await errorStore.finishNotification(5, 'failed', false),
    { ok: false, error: 'store_error' },
  );
  const throwClient = makeSupabaseClient({
    rpc: async () => {
      throw new Error('throw raw-db-text');
    },
  });
  const throwStore = createSupabaseHeartbeatStore(throwClient);
  assert.deepEqual(
    await throwStore.heartbeatCycle('2026-12-21T06:00:00.000Z'),
    { ok: false, error: 'store_error' },
  );

  const nullEmailClient = makeSupabaseClient({ single: { data: null, error: null } });
  assert.deepEqual(await createSupabaseHeartbeatStore(nullEmailClient).getAlertEmail(), {
    ok: true,
    email: null,
  });
  const blankEmailClient = makeSupabaseClient({ single: { data: { alert_email: '   ' }, error: null } });
  assert.deepEqual(await createSupabaseHeartbeatStore(blankEmailClient).getAlertEmail(), {
    ok: true,
    email: null,
  });
  const emailErrorClient = makeSupabaseClient({
    single: { data: null, error: { message: 'raw-db-text' } },
  });
  assert.deepEqual(await createSupabaseHeartbeatStore(emailErrorClient).getAlertEmail(), {
    ok: false,
    error: 'store_error',
  });
});

// ---------------------------------------------------------------------------
// 17. heartbeat and health handler runtime tests
// ---------------------------------------------------------------------------

function makeHeartbeatStore(overrides = {}) {
  const calls = [];
  const state = {
    rows: overrides.rows || [],
    alertEmail: overrides.alertEmail !== undefined ? overrides.alertEmail : 'alerts@example.test',
  };
  const store = {
    calls,
    async heartbeatCycle(nowIso) {
      calls.push({ method: 'heartbeatCycle', nowIso });
      if (overrides.cycleThrows) throw new Error('cycle boom raw-db-text +919000000081');
      if (overrides.cycle !== undefined) {
        return typeof overrides.cycle === 'function' ? overrides.cycle(nowIso) : overrides.cycle;
      }
      return {
        ok: true,
        alerts_created: 2,
        synced: 1,
        failed_alerts: 1,
        missed_alerts: 0,
        health_ok: overrides.health_ok !== undefined ? overrides.health_ok : true,
      };
    },
    async claimPendingNotifications(limit) {
      calls.push({ method: 'claimPendingNotifications', limit });
      if (overrides.claimThrows) throw new Error('claim boom raw-db-text');
      return { ok: true, rows: state.rows };
    },
    async getAlertEmail() {
      calls.push({ method: 'getAlertEmail' });
      return { ok: true, email: state.alertEmail };
    },
    async finishNotification(id, status, sent) {
      calls.push({ method: 'finishNotification', id, status, sent });
      return { ok: true };
    },
  };
  return store;
}

test('17. heartbeat handler enforces cron auth, drains outbox and returns exact counts with safe errors', async () => {
  const store = makeHeartbeatStore({
    rows: [{ id: 1, kind: 'job_failed', ref_id: 'r1', body: 'Alert body' }],
  });
  const sender = makeSender();
  const nowIso = '2026-12-21T06:00:00.000Z';
  const handler = createHeartbeatHandler({
    cronSecret: CRON_SECRET,
    store,
    emailSender: sender,
    now: () => nowIso,
  });

  const res = await handler(
    makeRequest({ method: 'POST', headers: { [CRON_SECRET_HEADER]: CRON_SECRET } }),
  );
  const { body, text } = await readJson(res);
  assert.equal(res.status, 200);
  assert.deepEqual(body, {
    ok: true,
    alerts_created: 2,
    outbox_sent: 1,
    outbox_not_configured: 0,
    outbox_failed: 0,
    synced: 1,
    failed_alerts: 1,
    missed_alerts: 0,
  });
  assert.deepEqual(Object.keys(body).sort(), [
    'alerts_created', 'failed_alerts', 'missed_alerts', 'ok',
    'outbox_failed', 'outbox_not_configured', 'outbox_sent', 'synced',
  ]);
  assert.equal(store.calls[0].method, 'heartbeatCycle');
  assert.equal(store.calls[0].nowIso, nowIso);
  assert.ok(!text.includes(CRON_SECRET));
  assertNoSecretsOrPii(text);
  assert.equal(sender.calls.length, 1);
  assert.deepEqual(sender.calls[0].to, 'alerts@example.test');
  assert.equal(sender.calls[0].subject, 'Scheduled job alert');

  // Auth and method guards before any store call.
  let freshStore = makeHeartbeatStore();
  let h = createHeartbeatHandler({ cronSecret: CRON_SECRET, store: freshStore, emailSender: makeSender() });
  for (const method of ['GET', 'PUT', 'DELETE', 'PATCH', 'HEAD', 'OPTIONS']) {
    const r = await h(makeRequest({ method, headers: { [CRON_SECRET_HEADER]: CRON_SECRET } }));
    const { body: b } = await readJson(r);
    assert.equal(r.status, 405);
    assert.equal(r.headers.get('allow'), 'POST');
    assert.equal(r.headers.get('access-control-allow-origin'), null);
    assert.deepEqual(b, { ok: false, error: 'method_not_allowed' });
  }
  for (const headers of [{}, { [CRON_SECRET_HEADER]: WRONG_SECRET }]) {
    const r = await h(makeRequest({ method: 'POST', headers }));
    const { body: b } = await readJson(r);
    assert.equal(r.status, 401);
    assert.deepEqual(b, { ok: false, error: 'unauthorized' });
  }
  assert.equal(freshStore.calls.length, 0);

  h = createHeartbeatHandler({ cronSecret: '', store: freshStore, emailSender: makeSender() });
  for (const method of ['POST', 'GET', 'OPTIONS']) {
    const r = await h(makeRequest({ method }));
    const { body: b } = await readJson(r);
    assert.equal(r.status, 500);
    assert.deepEqual(b, { ok: false, error: 'server_misconfigured' });
  }
  assert.equal(freshStore.calls.length, 0);

  // Store failure cases map to fixed safe responses.
  for (const overrides of [
    { cycle: { ok: false, error: 'raw-db-text +919000000081' } },
    { cycle: { ok: true, alerts_created: 1, synced: 0, failed_alerts: 0, missed_alerts: 0, health_ok: true }, health_ok: true, claimThrows: false },
    { cycleThrows: true },
  ]) {
    const failingStore = makeHeartbeatStore(overrides);
    const failingHandler = createHeartbeatHandler({
      cronSecret: CRON_SECRET,
      store: failingStore,
      emailSender: makeSender(),
    });
    const r = await failingHandler(
      makeRequest({ method: 'POST', headers: { [CRON_SECRET_HEADER]: CRON_SECRET } }),
    );
    const { body: b, text: t } = await readJson(r);
    if (overrides.cycle && overrides.cycle.ok === true && overrides.cycle.health_ok === true) {
      assert.equal(r.status, 200);
      assert.equal(b.ok, true);
      assert.equal(b.outbox_sent, 0);
      assert.equal(b.alerts_created, 1);
    } else {
      assert.equal(r.status, 500);
      assert.deepEqual(b, { ok: false, error: 'internal_error' });
    }
    assert.ok(!t.includes('raw-db-text'));
    assertNoSecretsOrPii(t);
  }

  const unhealthy = createHeartbeatHandler({
    cronSecret: CRON_SECRET,
    store: makeHeartbeatStore({ health_ok: false }),
    emailSender: makeSender(),
  });
  const unhealthyRes = await unhealthy(
    makeRequest({ method: 'POST', headers: { [CRON_SECRET_HEADER]: CRON_SECRET } }),
  );
  assert.equal(unhealthyRes.status, 502);
  assert.deepEqual((await readJson(unhealthyRes)).body, { ok: false, error: 'health_unhealthy' });

  // Outbox sender failure counts outbox_failed without leaking.
  const failingSender = makeSender({ throws: true });
  const outboxFailStore = makeHeartbeatStore({
    rows: [{ id: 1, kind: 'job_failed', ref_id: 'r1', body: 'Alert body' }],
  });
  const outboxFailHandler = createHeartbeatHandler({
    cronSecret: CRON_SECRET,
    store: outboxFailStore,
    emailSender: failingSender,
  });
  const failRes = await outboxFailHandler(
    makeRequest({ method: 'POST', headers: { [CRON_SECRET_HEADER]: CRON_SECRET } }),
  );
  const failBody = await readJson(failRes);
  assert.equal(failRes.status, 200);
  assert.equal(failBody.body.ok, true);
  assert.equal(failBody.body.outbox_failed, 1);
  assertNoSecretsOrPii(failBody.text);
});

test('18. health handler is public GET/HEAD only, 405 others, 500 misconfigured, 503 unhealthy without leaks', async () => {
  for (const client of [null, undefined, {}, { rpc: 'not-a-function' }]) {
    const handler = createHealthHandler({ client });
    for (const method of ['GET', 'HEAD', 'POST', 'OPTIONS']) {
      const res = await handler(makeRequest({ method }));
      const { body, text } = await readJson(res);
      assert.equal(res.status, 500);
      assert.deepEqual(body, { ok: false, error: 'server_misconfigured' });
      assert.equal(res.headers.get('content-type'), 'application/json');
      assert.equal(res.headers.get('cache-control'), 'no-store');
      assert.ok(!text.includes('raw-db-text'));
    }
  }

  let rpcCalls = 0;
  let rpcResult = { data: true, error: null };
  let rpcThrows = false;
  const client = {
    rpc(name, params) {
      rpcCalls += 1;
      assert.equal(name, 'phase8_health_ping');
      assert.equal(params, undefined);
      if (rpcThrows) throw new Error('db boom +919000000081 raw-db-text');
      return rpcResult;
    },
  };
  const handler = createHealthHandler({ client });

  for (const method of ['GET', 'HEAD']) {
    rpcResult = { data: true, error: null };
    const res = await handler(makeRequest({ method }));
    const { body } = await readJson(res);
    assert.equal(res.status, 200);
    assert.deepEqual(body, { ok: true, status: 'healthy' });
    assert.deepEqual(Object.keys(body).sort(), ['ok', 'status']);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.equal(res.headers.get('content-type'), 'application/json');
  }
  assert.equal(rpcCalls, 2);

  for (const method of ['POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS']) {
    const before = rpcCalls;
    const res = await handler(makeRequest({ method }));
    const { body } = await readJson(res);
    assert.equal(res.status, 405);
    assert.equal(res.headers.get('allow'), 'GET, HEAD');
    assert.equal(res.headers.get('access-control-allow-origin'), null);
    assert.deepEqual(body, { ok: false, error: 'method_not_allowed' });
    assert.equal(rpcCalls, before);
  }

  for (const result of [
    { data: false, error: null },
    { data: true, error: { message: 'raw-db-text +919000000081' } },
    { data: 'true', error: null },
    { ok: false },
  ]) {
    rpcResult = result;
    const res = await handler(makeRequest({ method: 'GET' }));
    const { body, text } = await readJson(res);
    assert.equal(res.status, 503);
    assert.deepEqual(body, { ok: false, status: 'unhealthy' });
    assert.ok(!text.includes('raw-db-text'));
    assertNoSecretsOrPii(text);
  }

  rpcThrows = true;
  const thrown = await handler(makeRequest({ method: 'GET' }));
  const thrownJson = await readJson(thrown);
  assert.equal(thrown.status, 503);
  assert.deepEqual(thrownJson.body, { ok: false, status: 'unhealthy' });
  assertNoSecretsOrPii(thrownJson.text);
  rpcThrows = false;

  const directTrue = createHealthHandler({ client: { rpc: () => true } });
  assert.equal((await directTrue(makeRequest({ method: 'GET' }))).status, 200);

  const { lines } = await captureLogs(async () => {
    const h = createHealthHandler({ client: { rpc: () => { throw new Error('raw-db-text'); } } });
    await h(makeRequest({ method: 'GET' }));
    await h(makeRequest({ method: 'OPTIONS' }));
    await handler(makeRequest({ method: 'GET' }));
  });
  assert.equal(lines.length, 0);
});

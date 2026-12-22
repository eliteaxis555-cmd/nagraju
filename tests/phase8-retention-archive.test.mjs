// Zero-dependency tests for Phase 8 Plan 06: migration 022 retention/archive,
// shared daily-maintenance and audio-archive handlers/stores/port, two
// cron-only Edge entries and rolled-back verification SQL
// (JOB-03, JOB-08, PRIV-03, PRIV-06, T-8-31..T-8-35).
// Run with: node --test tests/phase8-retention-archive.test.mjs
//
// No database, network, credentials or env-file reads. Static contract tests
// read SQL/TS files; runtime tests use fake stores/ports/clients/clock, Web
// Request/Response/Headers only and synthetic fixture values.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  AUDIO_ARCHIVE_BUCKET,
  AUDIO_ARCHIVE_RESPONSE_KEYS,
  AUDIO_MODES,
  MAX_PENDING_PER_RUN,
  MAX_RECORDING_BYTES,
  PENDING_FETCH_LIMIT,
  archiveObjectPath,
  buildAudioArchiveError,
  buildAudioArchiveResponse,
  buildOnDemandResponse,
  exceedsRecordingCap,
  hasAllowlistedKeys,
  normaliseAudioArchiveState,
  normaliseChangedResult,
  normaliseEvictResult,
  normalisePendingResult,
} from '../supabase/functions/_shared/audio-archive-rules.ts';
import { createAudioArchiveHandler } from '../supabase/functions/_shared/audio-archive-handler.ts';
import { createDailyMaintenanceHandler } from '../supabase/functions/_shared/retention-handlers.ts';
import { createSupabaseRetentionStore } from '../supabase/functions/_shared/retention-store-supabase.ts';
import { createSupabaseAudioArchiveStore } from '../supabase/functions/_shared/audio-archive-store-supabase.ts';
import {
  DEFAULT_RECORDING_TIMEOUT_MS,
  createSarvamRecordingBytesPort,
} from '../supabase/functions/_shared/sarvam-recording-bytes.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const MIGRATION_PATH = 'supabase/migrations/022_phase8_retention_archive.sql';
const VERIFICATION_PATH = 'supabase/tests/phase8_retention_verification.sql';
const RULES_PATH = 'supabase/functions/_shared/audio-archive-rules.ts';
const HANDLER_PATH = 'supabase/functions/_shared/audio-archive-handler.ts';
const STORE_PATH = 'supabase/functions/_shared/audio-archive-store-supabase.ts';
const RETENTION_HANDLER_PATH = 'supabase/functions/_shared/retention-handlers.ts';
const RETENTION_STORE_PATH = 'supabase/functions/_shared/retention-store-supabase.ts';
const PORT_PATH = 'supabase/functions/_shared/sarvam-recording-bytes.ts';
const ENTRY_FILES = {
  'daily-maintenance': 'supabase/functions/daily-maintenance/index.ts',
  'audio-archive': 'supabase/functions/audio-archive/index.ts',
};

const NEW_FILES = [
  MIGRATION_PATH,
  VERIFICATION_PATH,
  RULES_PATH,
  HANDLER_PATH,
  STORE_PATH,
  RETENTION_HANDLER_PATH,
  RETENTION_STORE_PATH,
  PORT_PATH,
  ...Object.values(ENTRY_FILES),
];

const migration = read(MIGRATION_PATH);
const verification = read(VERIFICATION_PATH);
const rulesSource = read(RULES_PATH);
const handlerSource = read(HANDLER_PATH);
const storeSource = read(STORE_PATH);
const retentionHandlerSource = read(RETENTION_HANDLER_PATH);
const retentionStoreSource = read(RETENTION_STORE_PATH);
const portSource = read(PORT_PATH);

const stripSqlComments = (sql) => sql.replace(/--.*$/gm, '');
const cleanedMigration = stripSqlComments(migration);
const cleanedVerification = stripSqlComments(verification);

const FORBIDDEN_SECRET_PATTERNS = [
  /sk_[A-Za-z0-9]{10,}/,
  /whsec_[A-Za-z0-9]{10,}/,
  /Bearer\s+[A-Za-z0-9._-]{10,}/,
];

const CRON_SECRET = 'synthetic-cron-secret-p8-06';
const API_KEY = 'synthetic-sarvam-key-p8-06';
const RAW_DB = 'raw-db-error-text-Synthetic-P8-06';
const RAW_PROVIDER = 'raw-provider-error-text-Synthetic-P8-06';
const PHONE = '+919000000861';
const INTERACTION_ID = '20261221/synthetic-interaction-p8-06';
const FIXED_NOW_ISO = '2026-12-21T04:00:00.000Z';

function fnBlock(sql, name) {
  const marker = `create or replace function public.${name}(`;
  const idx = sql.indexOf(marker);
  assert.ok(idx >= 0, `function ${name} must be declared`);
  const tail = sql.slice(idx);
  const endIdx = tail.indexOf('\n$$;');
  return endIdx === -1 ? tail : tail.slice(0, endIdx + 4);
}

function envReads(src) {
  return [...src.matchAll(/Deno\.env\.get\('([^']+)'\)/g)].map((m) => m[1]);
}

function makeRequest({ method = 'POST', headers = {}, body, url } = {}) {
  const init = { method, headers: { ...headers } };
  if (method !== 'GET' && method !== 'HEAD' && body !== undefined) {
    init.body = typeof body === 'string' ? body : JSON.stringify(body);
  }
  return new Request(url || 'https://project.test/functions/v1/retention-test', init);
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

function assertNoLeak(text, extras = []) {
  for (const forbidden of [CRON_SECRET, API_KEY, RAW_DB, RAW_PROVIDER, PHONE, ...extras]) {
    assert.ok(!text.includes(forbidden), `text must not leak ${forbidden}`);
  }
}

// ---------------------------------------------------------------------------
// 1. Migration 022 header, frozen migrations, no forbidden constructs
// ---------------------------------------------------------------------------

test('1. migration 022 is new, after frozen 001-021, re-runnable and header-complete', () => {
  assert.ok(existsSync(path.join(root, MIGRATION_PATH)));
  const files = readdirSync(path.join(root, 'supabase/migrations'));
  const newTokens = [
    'phase8_daily_maintenance',
    'phase8_audio_archive_state',
    'phase8_audio_archive_pending',
    'phase8_audio_archive_evict_candidates',
    'phase8_audio_archive_clear',
    'phase8_audio_archive_mark',
    'calls_audio_archive_idx',
    'audio_archived_bytes',
    'phase8-call-audio',
    'phase8-weekly-backups',
  ];
  for (let i = 1; i <= 21; i++) {
    const prefix = String(i).padStart(3, '0');
    const name = files.find((entry) => entry.startsWith(prefix + '_'));
    assert.ok(name, `frozen migration ${prefix} must exist`);
    const sql = read(`supabase/migrations/${name}`);
    for (const token of newTokens) {
      assert.ok(
        !sql.includes(token),
        `frozen migration ${name} must not contain 022 object ${token}`,
      );
    }
  }
  assert.ok(files.includes('022_phase8_retention_archive.sql'));
  assert.ok(!files.includes('phase8_retention_verification.sql'));

  const header = migration
    .slice(0, migration.indexOf('alter table public.settings'))
    .replace(/--\s?/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  assert.match(header, /Phase 8/i);
  assert.match(header, /paste order:\s*22/i);
  assert.match(header, /after\s+021_phase8_guard_jobs\.sql/i);
  assert.match(header, /frozen 001-021/i);
  assert.match(header, /no earlier migration is edited/i);
  assert.match(header, /re-runnable/i);
  assert.match(migration, /Expected result:\s*"Success\. No rows returned"/i);
  assert.match(header, /no new pg_cron schedules/i);
  assert.match(header, /provider cost or margin/i);
  assert.match(header, /no secret literals/i);
  for (const req of ['JOB-03', 'JOB-08', 'PRIV-03', 'PRIV-06']) {
    assert.ok(header.includes(req), `022 header maps requirement ${req}`);
  }

  for (const forbidden of [
    /\bcron\.schedule\b/i,
    /\bcron\.unschedule\b/i,
    /\bcreate\s+extension\b/i,
    /\balter\s+publication\b/i,
    /\bdrop\s+table\b/i,
    /\btruncate\b/i,
    /provider_cost/i,
    /provider_margin/i,
    /\bcreate\s+policy\b/i,
  ]) {
    assert.ok(!forbidden.test(cleanedMigration), `022 must not match ${forbidden}`);
  }
  assert.ok(
    !/grant\s+execute[^;]*\bto\s+(public|anon|authenticated)\b/i.test(cleanedMigration),
    'no execute grant reaches public/anon/authenticated',
  );

  for (const file of NEW_FILES) {
    const content = read(file);
    for (const pattern of FORBIDDEN_SECRET_PATTERNS) {
      assert.ok(!pattern.test(content), `${file} must not contain a secret literal`);
    }
    assert.ok(!content.includes('.env.local'), `${file} must not reference .env.local`);
  }
});

// ---------------------------------------------------------------------------
// 2. Migration 022 schema, buckets, function security and grants
// ---------------------------------------------------------------------------

test('2. migration 022 adds columns/index/private buckets and pinned SECURITY DEFINER service_role-only functions', () => {
  assert.match(
    cleanedMigration,
    /alter table public\.settings\s+add column if not exists transcript_retention_days int;/i,
  );
  assert.match(
    cleanedMigration,
    /alter table public\.calls\s+add column if not exists audio_archived_bytes bigint;/i,
  );
  assert.match(
    cleanedMigration,
    /alter table public\.calls\s+add column if not exists audio_archived_at timestamptz;/i,
  );
  assert.match(
    cleanedMigration,
    /alter table public\.calls\s+add column if not exists audio_evicted_at timestamptz;/i,
  );
  assert.match(
    cleanedMigration,
    /create index if not exists calls_audio_archive_idx\s+on public\.calls \(audio_state, starred_for_archive, started_at\);/i,
  );

  assert.ok(cleanedMigration.includes("to_regclass('storage.buckets')"));
  assert.ok(cleanedMigration.includes('insert into storage.buckets (id, name, public)'));
  assert.match(
    cleanedMigration,
    /'phase8-call-audio',\s*'phase8-call-audio',\s*false/,
  );
  assert.match(
    cleanedMigration,
    /'phase8-weekly-backups',\s*'phase8-weekly-backups',\s*false/,
  );
  assert.match(cleanedMigration, /on conflict \(id\) do nothing/i);

  const signatures = [
    ['phase8_daily_maintenance', 'public.phase8_daily_maintenance(timestamp with time zone)'],
    ['phase8_audio_archive_state', 'public.phase8_audio_archive_state()'],
    ['phase8_audio_archive_pending', 'public.phase8_audio_archive_pending(integer)'],
    [
      'phase8_audio_archive_evict_candidates',
      'public.phase8_audio_archive_evict_candidates(bigint, uuid)',
    ],
    ['phase8_audio_archive_clear', 'public.phase8_audio_archive_clear(uuid)'],
    ['phase8_audio_archive_mark', 'public.phase8_audio_archive_mark(uuid, text, bigint)'],
    ['phase8_db_percent', 'public.phase8_db_percent()'],
    ['phase8_storage_percent', 'public.phase8_storage_percent()'],
  ];

  for (const [name, signature] of signatures) {
    const block = fnBlock(cleanedMigration, name);
    assert.match(block, /language plpgsql/i, `${name} is plpgsql`);
    assert.match(block, /security definer/i, `${name} is SECURITY DEFINER`);
    assert.match(block, /set search_path = ''/i, `${name} pins empty search_path`);

    const escapedSig = signature.replace(/[()]/g, '\\$&');
    assert.match(
      cleanedMigration,
      new RegExp(
        `revoke all on function ${escapedSig} from public, anon, authenticated;`,
        'i',
      ),
      `${name} revokes public/anon/authenticated`,
    );
    assert.match(
      cleanedMigration,
      new RegExp(`grant execute on function ${escapedSig} to service_role;`, 'i'),
      `${name} grants service_role execute only`,
    );
  }

  for (const forbidden of [
    /delete\s+from\s+public\.calls/i,
    /delete\s+from\s+public\.settings/i,
    /delete\s+from\s+public\.profiles/i,
    /delete\s+from\s+public\.wallet_entries/i,
    /delete\s+from\s+auth\./i,
    /update\s+public\.settings/i,
    /insert\s+into\s+public\.settings/i,
    /update\s+public\.wallet_entries/i,
    /insert\s+into\s+public\.wallet_entries/i,
  ]) {
    assert.ok(!forbidden.test(cleanedMigration), `022 must not mutate protected data (${forbidden})`);
  }
  assert.ok(!/provider_cost|provider_margin/i.test(cleanedMigration));
});

// ---------------------------------------------------------------------------
// 3. Daily maintenance SQL static logic
// ---------------------------------------------------------------------------

test('3. phase8_daily_maintenance implements 7/30/90-day purges, guarded cron purge, 80% alert and transcript guardrail', () => {
  const block = fnBlock(cleanedMigration, 'phase8_daily_maintenance');

  assert.ok(block.includes("w.received_at < v_now - interval '7 days'"));
  assert.ok(block.includes("w.payload is distinct from '{}'::jsonb"));
  assert.ok(block.includes("set payload = '{}'::jsonb"));
  assert.ok(block.includes("t.created_at < v_now - interval '7 days'"));
  assert.ok(block.includes('set request = null'));
  assert.ok(block.includes('response = null'));
  assert.ok(block.includes('t.request is not null or t.response is not null'));
  assert.ok(block.includes('v_raw_purged := v_webhook_purged + v_tool_purged'));

  assert.ok(block.includes("d.dispatched_at < v_now - interval '7 days'"));
  assert.ok(block.includes("r.started_at < v_now - interval '30 days'"));
  assert.ok(block.includes("n.created_at < v_now - interval '90 days'"));
  assert.ok(block.includes("n.delivery_status is distinct from 'sending'"));

  assert.ok(block.includes("to_regclass('cron.job_run_details')"));
  assert.ok(block.includes("execute 'delete from cron.job_run_details where end_time < $1'"));
  assert.ok(block.includes('using v_now - interval \'7 days\''));
  assert.ok(block.includes('when insufficient_privilege or undefined_table then'));
  assert.ok(block.includes('v_cron_deleted := 0'));
  assert.ok(block.includes('get diagnostics v_cron_deleted = row_count'));
  assert.ok(block.includes('+ v_cron_deleted'));

  assert.ok(block.includes('coalesce(public.phase8_db_percent(), 0)'));
  assert.ok(block.includes('coalesce(public.phase8_storage_percent(), 0)'));
  assert.ok(block.includes('v_db_percent >= 80'));
  assert.ok(block.includes('v_storage_percent >= 80'));
  assert.ok(block.includes("'storage_alert'"));
  assert.ok(block.includes("'daily-maintenance'"));
  assert.ok(block.includes('Database or file storage reached 80 percent of the free-plan limit'));
  assert.ok(block.includes("'storage_alert:' || v_ist_date"));
  assert.ok(block.includes('to_char('));
  assert.ok(block.includes("v_now at time zone 'Asia/Kolkata'"));
  assert.ok(block.includes("'YYYYMMDD'"));
  assert.ok(block.includes('on conflict (dedupe_key) where dedupe_key is not null do nothing'));
  assert.ok(block.includes('get diagnostics v_alerts = row_count'));
  assert.ok(block.includes("'alerts_created', v_alerts"));

  assert.ok(block.includes('s.transcript_retention_days'));
  assert.ok(block.includes('v_retention is not null'));
  assert.ok(block.includes('v_retention > 0'));
  assert.ok(block.includes('and v_db_percent >= 80'));
  assert.ok(block.includes('limit 500'));
  assert.ok(block.includes('c.transcript is not null'));
  assert.ok(block.includes('c.started_at < v_now'));
  assert.ok(block.includes('make_interval(days => v_retention)'));
  assert.ok(block.includes('set transcript = null'));
  assert.ok(block.includes('get diagnostics v_trimmed = row_count'));
  assert.ok(block.includes("'transcript_retention_days', v_retention"));

  for (const key of [
    'raw_payloads_purged',
    'job_logs_purged',
    'db_percent',
    'storage_percent',
    'transcript_trimmed',
    'transcript_retention_days',
    'alerts_created',
  ]) {
    assert.ok(block.includes(`'${key}'`), `daily maintenance returns ${key}`);
  }
  assert.ok(!block.includes('audio_state'));
  assert.ok(!block.includes('audio_path'));
  assert.ok(!block.includes('audio_archived'));
  assert.ok(!/delete\s+from\s+public\.calls/i.test(block));

  const dbBlock = fnBlock(cleanedMigration, 'phase8_db_percent');
  assert.ok(dbBlock.includes('pg_catalog.pg_database_size'));
  assert.ok(dbBlock.includes('pg_catalog.current_database()'));
  assert.ok(dbBlock.includes('500::numeric * 1024 * 1024'));
  assert.ok(dbBlock.includes('* 100'));
  assert.ok(dbBlock.includes('pg_catalog.round('));

  const storageBlock = fnBlock(cleanedMigration, 'phase8_storage_percent');
  assert.ok(storageBlock.includes("pg_catalog.to_regclass('storage.objects')"));
  assert.ok(storageBlock.includes('from storage.objects o'));
  assert.ok(storageBlock.includes("(o.metadata ->> 'size')"));
  assert.ok(storageBlock.includes('1024::numeric * 1024 * 1024'));
  assert.ok(storageBlock.includes('v_bytes := 0'));
  assert.ok(storageBlock.includes('exception when others then'));
});

// ---------------------------------------------------------------------------
// 4. Audio archive SQL static logic
// ---------------------------------------------------------------------------

test('4. audio archive RPCs implement mode criteria, agent join, oldest eviction and safe mark/clear', () => {
  const stateBlock = fnBlock(cleanedMigration, 'phase8_audio_archive_state');
  assert.ok(stateBlock.includes("'on_demand'"));
  assert.ok(stateBlock.includes("'flagged_only'"));
  assert.ok(stateBlock.includes("'all'"));
  assert.ok(stateBlock.includes('coalesce(s.audio_archive_cap_mb, 600)'));
  assert.ok(stateBlock.includes('greatest('));
  assert.ok(stateBlock.includes('1024 * 1024'));
  assert.ok(stateBlock.includes('sum(coalesce(c.audio_archived_bytes, 0))'));
  assert.ok(stateBlock.includes("where c.audio_state = 'archived'"));
  assert.ok(stateBlock.includes('join public.agents a on a.id = c.agent_id'));
  assert.ok(stateBlock.includes('btrim(a.sarvam_app_id)'));
  assert.ok(stateBlock.includes("'cap_bytes', v_cap_bytes"));
  assert.ok(stateBlock.includes("'archive_bytes', v_archive_bytes"));
  assert.ok(stateBlock.includes("'archived_count', v_archived_count"));
  assert.ok(stateBlock.includes("'pending_count', v_pending_count"));

  const pendingBlock = fnBlock(cleanedMigration, 'phase8_audio_archive_pending');
  assert.ok(pendingBlock.includes('least(greatest(coalesce(p_limit, 50), 1), 50)'));
  assert.ok(pendingBlock.includes('join public.agents a on a.id = c.agent_id'));
  assert.ok(pendingBlock.includes('c.interaction_id is not null'));
  assert.ok(pendingBlock.includes('btrim(c.interaction_id) <>'));
  assert.ok(pendingBlock.includes('c.ended_at is not null'));
  assert.ok(pendingBlock.includes('a.sarvam_app_id is not null'));
  assert.ok(pendingBlock.includes('btrim(a.sarvam_app_id) <>'));
  assert.ok(pendingBlock.includes("c.audio_state in ('remote', 'archive_pending')"));
  assert.ok(pendingBlock.includes("v_audio_mode = 'flagged_only'"));
  assert.ok(pendingBlock.includes("c.audio_state = 'archive_pending'"));
  assert.ok(pendingBlock.includes('c.starred_for_archive is true'));
  assert.ok(pendingBlock.includes("v_audio_mode = 'all'"));
  assert.ok(pendingBlock.includes('order by c.started_at asc, c.id asc'));
  assert.ok(pendingBlock.includes("'app_id', q.app_id"));
  assert.ok(pendingBlock.includes('btrim(a.sarvam_app_id) as app_id'));

  const evictBlock = fnBlock(cleanedMigration, 'phase8_audio_archive_evict_candidates');
  assert.ok(evictBlock.includes('if v_need <= 0 then'));
  assert.ok(evictBlock.includes("c.audio_state = 'archived'"));
  assert.ok(evictBlock.includes('c.starred_for_archive is not true'));
  assert.ok(evictBlock.includes('c.audio_path is not null'));
  assert.ok(evictBlock.includes('p_protect_call_id is null or c.id <> p_protect_call_id'));
  assert.ok(evictBlock.includes('order by c.started_at asc, c.id asc'));
  assert.ok(evictBlock.includes('v_total := v_total + v_row.bytes'));
  assert.ok(evictBlock.includes('exit when v_total >= v_need'));
  assert.ok(evictBlock.includes("'candidates', v_rows"));
  assert.ok(evictBlock.includes("'total_bytes', v_total"));

  const clearBlock = fnBlock(cleanedMigration, 'phase8_audio_archive_clear');
  assert.ok(clearBlock.includes("audio_state = 'evicted'"));
  assert.ok(clearBlock.includes('audio_path = null'));
  assert.ok(clearBlock.includes('audio_archived_bytes = null'));
  assert.ok(clearBlock.includes('audio_archived_at = null'));
  assert.ok(clearBlock.includes('audio_evicted_at = pg_catalog.now()'));
  assert.ok(clearBlock.includes("c.audio_state = 'archived'"));
  assert.ok(clearBlock.includes('v_changed > 0'));
  assert.ok(clearBlock.includes("'changed'"));
  assert.ok(!clearBlock.includes("audio_state = 'remote'"), 'evicted call must not become remote pending again');
  assert.ok(!pendingBlock.includes("'evicted'"), 'pending selection never selects evicted state');

  const markBlock = fnBlock(cleanedMigration, 'phase8_audio_archive_mark');
  assert.ok(markBlock.includes("btrim(p_path) = ''"));
  assert.ok(markBlock.includes('p_bytes is null'));
  assert.ok(markBlock.includes('p_bytes <= 0'));
  assert.ok(markBlock.includes("raise exception 'invalid_payload'"));
  assert.ok(markBlock.includes("c.audio_state in ('remote', 'archive_pending')"));
  assert.ok(markBlock.includes("audio_state = 'archived'"));
  assert.ok(markBlock.includes('audio_path = p_path'));
  assert.ok(markBlock.includes('audio_archived_bytes = p_bytes'));
  assert.ok(markBlock.includes('audio_archived_at = pg_catalog.now()'));
  assert.ok(markBlock.includes('v_changed > 0'));

  for (const name of [
    'phase8_audio_archive_state',
    'phase8_audio_archive_pending',
    'phase8_audio_archive_evict_candidates',
    'phase8_audio_archive_clear',
    'phase8_audio_archive_mark',
  ]) {
    const block = fnBlock(cleanedMigration, name);
    assert.ok(!block.includes('delete from'), `${name} never deletes rows`);
    assert.ok(!block.includes('provider_cost'));
    assert.ok(!block.includes('provider_margin'));
    assert.ok(!/update\s+public\.settings/i.test(block));
    assert.ok(!/public\.wallet_entries/i.test(block));
  }
});

// ---------------------------------------------------------------------------
// 5. Rolled-back verification SQL static contract
// ---------------------------------------------------------------------------

test('5. phase8_retention_verification.sql is rollback-only, synthetic and covers every retention/archive contract', () => {
  assert.match(verification, /NOT A MIGRATION/i);
  assert.match(verification, /BEGIN \.\.\. ROLLBACK/i);
  assert.match(verification, /AFTER pasting 022_phase8_retention_archive\.sql/i);
  const trimmed = cleanedVerification.trim();
  assert.equal((trimmed.match(/\bbegin\s*;/gi) || []).length, 1, 'single begin');
  assert.equal((trimmed.match(/\brollback\s*;/gi) || []).length, 1, 'single rollback');
  assert.ok(!/\bcommit\s*;/i.test(trimmed), 'no commit statement');
  assert.ok(/\brollback\s*;\s*$/.test(trimmed), 'ends with rollback');
  assert.ok((verification.match(/do \$\$/g) || []).length >= 9, 'many DO blocks');

  for (const token of [
    'public.phase8_daily_maintenance',
    'public.phase8_audio_archive_state()',
    'public.phase8_audio_archive_pending',
    'public.phase8_audio_archive_evict_candidates',
    'public.phase8_audio_archive_clear',
    'public.phase8_audio_archive_mark',
    'transcript_retention_days',
    'audio_archived_bytes',
    'audio_archived_at',
    'audio_evicted_at',
    "v_state = 'evicted'",
    'v_evicted_at is not null',
    'evicted call is excluded from pending selection',
    'calls_audio_archive_idx',
    'phase8-call-audio',
    'phase8-weekly-backups',
    'storage_alert',
    'storage_alert:20261221',
    'storage_alert:20261222',
    'Database or file storage reached 80 percent of the free-plan limit',
    "interval '7 days'",
    "interval '30 days'",
    "interval '90 days'",
    '500::numeric * 1024 * 1024',
    '1024::numeric * 1024 * 1024',
    'cron.job_run_details',
    "to_regclass('cron.job_run_details')",
    'job_logs_purged',
    'v_cron_deleted',
    'transcript_trimmed',
    'synthetic-app-86',
    '00000000-0000-4000-8000-0000000086',
  ]) {
    assert.ok(verification.includes(token), `verification covers ${token}`);
  }
  assert.ok(cleanedVerification.includes("not (v_res ? 'provider_cost')"));
  assert.ok(cleanedVerification.includes("not (v_res ? 'provider_margin')"));
  assert.ok(!/\+91[0-9]{7,}/.test(cleanedVerification), 'no real phone numbers');
  for (const pattern of FORBIDDEN_SECRET_PATTERNS) {
    assert.ok(!pattern.test(verification), 'no secret literal in verification');
  }
});

// ---------------------------------------------------------------------------
// Runtime fakes: daily maintenance
// ---------------------------------------------------------------------------

const DAILY_RESULT = {
  ok: true,
  raw_payloads_purged: 5,
  job_logs_purged: 7,
  db_percent: 42.5,
  storage_percent: 12.3,
  transcript_trimmed: 2,
  transcript_retention_days: 30,
  alerts_created: 0,
  extra_secret: RAW_DB,
  phone: PHONE,
};

const DAILY_EXPECTED = {
  ok: true,
  raw_payloads_purged: 5,
  job_logs_purged: 7,
  db_percent: 42.5,
  storage_percent: 12.3,
  transcript_trimmed: 2,
  transcript_retention_days: 30,
  alerts_created: 0,
};

function makeClock(value = FIXED_NOW_ISO) {
  return () => new Date(value);
}

function makeDailyStore(options = {}) {
  const calls = [];
  return {
    calls,
    async dailyMaintenance(nowIso) {
      calls.push({ method: 'dailyMaintenance', args: [nowIso] });
      if (options.throws) throw new Error(`store boom ${RAW_DB} ${PHONE} ${CRON_SECRET}`);
      if (options.result !== undefined) return options.result;
      return { ...DAILY_RESULT };
    },
  };
}

function createDailyBundle(options = {}) {
  const store = makeDailyStore(options);
  const handler = createDailyMaintenanceHandler({
    auth: { cronSecret: options.cronSecret !== undefined ? options.cronSecret : CRON_SECRET },
    store: options.store !== undefined ? options.store : store,
    now: options.now !== undefined ? options.now : makeClock(),
  });
  return { handler, store };
}

const authHeaders = (secret = CRON_SECRET) => ({ 'x-cron-secret': secret });

// ---------------------------------------------------------------------------
// 6. Daily maintenance handler auth, response allowlist and safe errors
// ---------------------------------------------------------------------------

test('6. daily-maintenance handler enforces cron auth before any store call and returns allowlisted keys', async () => {
  const { handler, store } = createDailyBundle();

  for (const method of ['GET', 'OPTIONS', 'PUT', 'PATCH', 'DELETE']) {
    const res = await handler(makeRequest({ method, headers: authHeaders() }));
    const { text, body } = await readJson(res);
    assert.equal(res.status, 405, `${method} is 405`);
    assert.equal(res.headers.get('allow'), 'POST', `${method} Allow POST`);
    assert.equal(body?.error, 'method_not_allowed');
    assert.ok(!res.headers.get('access-control-allow-origin'), 'no CORS header');
    assert.ok(!text.includes(CRON_SECRET));
    assert.equal(store.calls.length, 0, `${method} never calls store`);
  }

  {
    const res = await handler(makeRequest({ method: 'POST' }));
    const { body } = await readJson(res);
    assert.equal(res.status, 401);
    assert.deepEqual(body, { ok: false, error: 'unauthorized' });
    assert.equal(store.calls.length, 0);
  }
  for (const wrong of [`${CRON_SECRET}-wrong`, CRON_SECRET.slice(0, -1), CRON_SECRET.toUpperCase(), '']) {
    const res = await handler(makeRequest({ method: 'POST', headers: authHeaders(wrong) }));
    const { body } = await readJson(res);
    assert.equal(res.status, 401);
    assert.deepEqual(body, { ok: false, error: 'unauthorized' });
    assert.equal(store.calls.length, 0);
  }
  {
    const blank = createDailyBundle({ cronSecret: '   ' });
    const res = await blank.handler(makeRequest({ method: 'POST', headers: authHeaders() }));
    const { body } = await readJson(res);
    assert.equal(res.status, 500);
    assert.deepEqual(body, { ok: false, error: 'server_misconfigured' });
    assert.equal(blank.store.calls.length, 0);
  }

  const { value: response, lines } = await captureLogs(() =>
    handler(makeRequest({ method: 'POST', headers: authHeaders(), body: { ignored: true } })),
  );
  const { text, body } = await readJson(response);
  assert.equal(response.status, 200);
  assert.deepEqual(body, DAILY_EXPECTED);
  assert.deepEqual(Object.keys(body).sort(), Object.keys(DAILY_EXPECTED).sort());
  assert.ok(hasAllowlistedKeys(body, [
    'ok',
    'raw_payloads_purged',
    'job_logs_purged',
    'db_percent',
    'storage_percent',
    'transcript_trimmed',
    'transcript_retention_days',
    'alerts_created',
  ]));
  assertNoLeak(text);
  assert.ok(!response.headers.get('access-control-allow-origin'));
  assert.match(response.headers.get('content-type') || '', /application\/json/);
  assert.equal(store.calls.length, 1);
  assert.equal(store.calls[0].method, 'dailyMaintenance');
  assert.deepEqual(store.calls[0].args, [FIXED_NOW_ISO]);
  assert.equal(lines.length, 0, 'nothing logged');
});

test('7. daily-maintenance handler accepts null retention, clock forms and maps malformed/store failures safely', async () => {
  const nullRetention = createDailyBundle({
    result: { ...DAILY_RESULT, transcript_retention_days: null },
  });
  let response = await nullRetention.handler(makeRequest({ headers: authHeaders() }));
  let parsed = await readJson(response);
  assert.equal(response.status, 200);
  assert.equal(parsed.body.transcript_retention_days, null);
  assert.deepEqual(parsed.body, { ...DAILY_EXPECTED, transcript_retention_days: null });

  for (const now of [
    () => new Date(FIXED_NOW_ISO),
    () => FIXED_NOW_ISO,
    () => Date.parse(FIXED_NOW_ISO),
  ]) {
    const bundle = createDailyBundle({ now });
    response = await bundle.handler(makeRequest({ headers: authHeaders() }));
    assert.equal(response.status, 200);
    assert.deepEqual(bundle.store.calls[0].args, [FIXED_NOW_ISO]);
  }

  const invalidClock = createDailyBundle({ now: () => 'not-a-date' });
  response = await invalidClock.handler(makeRequest({ headers: authHeaders() }));
  parsed = await readJson(response);
  assert.equal(response.status, 500);
  assert.deepEqual(parsed.body, { ok: false, error: 'internal_error' });
  assert.equal(invalidClock.store.calls.length, 0);

  const badStores = [
    { name: 'missing method', options: { store: {} } },
    { name: 'throws', options: { throws: true } },
    { name: 'null', options: { result: null } },
    { name: 'array', options: { result: [] } },
    { name: 'string', options: { result: 'boom' } },
    { name: 'not ok', options: { result: { ...DAILY_EXPECTED, ok: false } } },
    { name: 'ok false', options: { result: { ok: false, error: 'store_error' } } },
    { name: 'missing key', options: { result: { ...DAILY_EXPECTED, alerts_created: undefined } } },
    { name: 'negative count', options: { result: { ...DAILY_EXPECTED, job_logs_purged: -1 } } },
    { name: 'bad percent', options: { result: { ...DAILY_EXPECTED, db_percent: 'high' } } },
    { name: 'bad retention', options: { result: { ...DAILY_EXPECTED, transcript_retention_days: '30' } } },
  ];
  for (const c of badStores) {
    const bundle = createDailyBundle(c.options);
    const { value: resValue, lines } = await captureLogs(() =>
      bundle.handler(makeRequest({ headers: authHeaders() })),
    );
    const { text, body } = await readJson(resValue);
    assert.equal(resValue.status, 500, `${c.name} is 500`);
    assert.deepEqual(body, { ok: false, error: 'internal_error' }, c.name);
    assertNoLeak(text);
    assert.ok(!text.includes('store_error'));
    assert.ok(!text.includes('raw'));
    assert.equal(lines.length, 0, `${c.name} logs nothing`);
  }
});

// ---------------------------------------------------------------------------
// 8. Retention store adapter
// ---------------------------------------------------------------------------

function makeRetentionClient(options = {}) {
  const calls = [];
  return {
    calls,
    async rpc(name, params) {
      calls.push({ name, params });
      if (options.throws) throw new Error(`rpc boom ${RAW_DB} ${PHONE} ${CRON_SECRET}`);
      if (options.result !== undefined) return options.result;
      return { data: { ...DAILY_RESULT }, error: null };
    },
  };
}

test('8. retention store wraps phase8_daily_maintenance with p_now and safe shaped results', async () => {
  const client = makeRetentionClient();
  const store = createSupabaseRetentionStore(client);
  const result = await store.dailyMaintenance(`  ${FIXED_NOW_ISO}  `);
  assert.deepEqual(result, DAILY_EXPECTED);
  assert.deepEqual(Object.keys(result).sort(), Object.keys(DAILY_EXPECTED).sort());
  assert.equal(client.calls.length, 1);
  assert.deepEqual(client.calls[0], {
    name: 'phase8_daily_maintenance',
    params: { p_now: FIXED_NOW_ISO },
  });

  const nullRetentionClient = makeRetentionClient({
    result: { data: { ...DAILY_RESULT, transcript_retention_days: null }, error: null },
  });
  const nullRetention = await createSupabaseRetentionStore(nullRetentionClient).dailyMaintenance(
    FIXED_NOW_ISO,
  );
  assert.equal(nullRetention.transcript_retention_days, null);

  const plain = makeRetentionClient();
  const plainStore = createSupabaseRetentionStore(plain);
  for (const bad of ['', '   ', null, undefined, 42]) {
    const resValue = await plainStore.dailyMaintenance(bad);
    assert.deepEqual(resValue, { ok: false, error: 'invalid_payload' });
  }
  assert.equal(plain.calls.length, 0);

  const errorCases = [
    { name: 'rpc error', options: { result: { data: null, error: { message: RAW_DB } } } },
    { name: 'throws', options: { throws: true } },
    { name: 'null result', options: { result: null } },
    { name: 'not object data', options: { result: { data: 'text', error: null } } },
    { name: 'data ok false', options: { result: { data: { ok: false, error: RAW_DB }, error: null } } },
    { name: 'missing key', options: { result: { data: { ok: true, raw_payloads_purged: 1 }, error: null } } },
    { name: 'bad percent', options: { result: { data: { ...DAILY_RESULT, db_percent: '42' }, error: null } } },
    { name: 'bad retention float', options: { result: { data: { ...DAILY_RESULT, transcript_retention_days: 30.5 }, error: null } } },
  ];
  for (const c of errorCases) {
    const local = createSupabaseRetentionStore(makeRetentionClient(c.options));
    const resValue = await local.dailyMaintenance(FIXED_NOW_ISO);
    assert.deepEqual(resValue, { ok: false, error: 'store_error' }, c.name);
    assert.ok(!JSON.stringify(resValue).includes(RAW_DB));
  }
});

// ---------------------------------------------------------------------------
// Runtime fakes: audio archive
// ---------------------------------------------------------------------------

function makeAudioStore(options = {}) {
  const calls = [];
  const pendingRows = Array.isArray(options.pending) ? options.pending : [];
  const state = {
    ok: true,
    audio_mode: 'flagged_only',
    cap_mb: 1,
    cap_bytes: 1000,
    archive_bytes: 0,
    archived_count: 0,
    pending_count: pendingRows.length,
    ...(options.state || {}),
  };
  const archivedBytesByCall = options.archivedBytesByCall || {};

  const store = {
    calls,
    state,
    async getState() {
      calls.push({ method: 'getState' });
      if (options.getStateThrows) throw new Error(`state boom ${RAW_DB} ${PHONE} ${CRON_SECRET}`);
      if (typeof options.getState === 'function') {
        const value = options.getState(state, calls);
        return value !== undefined ? value : { ...state };
      }
      if (options.stateResult !== undefined) return options.stateResult;
      return { ...state };
    },
    async getProviderConfig() {
      calls.push({ method: 'getProviderConfig' });
      if (options.providerConfigThrows) throw new Error(`config boom ${RAW_DB} ${PHONE}`);
      if (options.providerConfig !== undefined) return options.providerConfig;
      return {
        ok: true,
        configured: true,
        org_id: 'synthetic-org',
        workspace_id: 'synthetic-ws',
      };
    },
    async getPending(limit) {
      calls.push({ method: 'getPending', args: [limit] });
      if (options.pendingThrows) throw new Error(`pending boom ${RAW_DB} ${PHONE}`);
      if (options.pendingResult !== undefined) return options.pendingResult;
      return { ok: true, pending: pendingRows.map((row) => ({ ...row })) };
    },
    async getEvictCandidates(needBytes, protectCallId) {
      calls.push({ method: 'getEvictCandidates', args: [needBytes, protectCallId] });
      if (options.evictThrows) throw new Error(`evict boom ${RAW_DB} ${PHONE}`);
      if (typeof options.evictCandidates === 'function') {
        return options.evictCandidates(needBytes, protectCallId, state);
      }
      if (options.evictResult !== undefined) return options.evictResult;
      return { ok: true, candidates: [], total_bytes: 0 };
    },
    async clearArchived(callId) {
      calls.push({ method: 'clearArchived', args: [callId] });
      if (options.clearThrows) throw new Error(`clear boom ${RAW_DB} ${PHONE}`);
      if (typeof options.clearArchived === 'function') {
        return options.clearArchived(callId, state);
      }
      if (options.clearFail) return { ok: false, error: 'store_error' };
      const bytes = archivedBytesByCall[callId] || 0;
      state.archive_bytes = Math.max(0, state.archive_bytes - bytes);
      state.archived_count = Math.max(0, state.archived_count - 1);
      return { ok: true, changed: options.clearChanged !== undefined ? options.clearChanged : true };
    },
    async markArchived(callId, objectPath, bytes) {
      calls.push({ method: 'markArchived', args: [callId, objectPath, bytes] });
      if (options.markThrows) throw new Error(`mark boom ${RAW_DB} ${PHONE}`);
      if (typeof options.markArchived === 'function') {
        return options.markArchived(callId, objectPath, bytes, state);
      }
      if (options.markFail) return { ok: false, error: 'store_error' };
      if (options.markChanged === false) return { ok: true, changed: false };
      state.archive_bytes += bytes;
      state.archived_count += 1;
      state.pending_count = Math.max(0, state.pending_count - 1);
      return { ok: true, changed: true };
    },
    async uploadAudio(objectPath, bytes) {
      calls.push({ method: 'uploadAudio', args: [objectPath, bytes] });
      if (options.uploadThrows) throw new Error(`upload boom ${RAW_DB} ${PHONE}`);
      if (options.uploadFail) return { ok: false, error: 'storage_error' };
      if (typeof options.uploadAudio === 'function') {
        return options.uploadAudio(objectPath, bytes, state);
      }
      return { ok: true };
    },
    async removeAudio(paths) {
      calls.push({ method: 'removeAudio', args: [paths] });
      if (options.removeThrows) throw new Error(`remove boom ${RAW_DB} ${PHONE}`);
      if (options.removeFail) return { ok: false, error: 'storage_error' };
      if (typeof options.removeAudio === 'function') {
        return options.removeAudio(paths, state);
      }
      return { ok: true };
    },
  };
  return store;
}

function makeRecordingPort(options = {}) {
  const calls = [];
  const port = {
    available: options.available !== undefined ? options.available : true,
    async fetchRecording(args) {
      calls.push({ args: { ...args } });
      if (options.fetchThrows) {
        throw new Error(`provider boom ${RAW_PROVIDER} ${PHONE} ${API_KEY}`);
      }
      if (typeof options.fetchRecording === 'function') {
        return options.fetchRecording(args, calls.length - 1);
      }
      if (Array.isArray(options.results)) {
        const next = options.results[calls.length - 1];
        if (next !== undefined) return next;
      }
      if (options.result !== undefined) return options.result;
      return { ok: true, bytes: new Uint8Array([1, 2, 3]), content_type: 'audio/wav' };
    },
  };
  return { port, calls };
}

function pendingRow(overrides = {}) {
  return {
    call_id: '00000000-0000-4000-8000-0000000086c1',
    interaction_id: 'synthetic-interaction-86-1',
    started_at: '2026-12-10T04:00:00.000Z',
    starred_for_archive: false,
    audio_state: 'archive_pending',
    app_id: 'synthetic-app',
    ...overrides,
  };
}

function createAudioBundleFull(storeOptions = {}, portOptions = {}) {
  const store = storeOptions.customStore !== undefined ? storeOptions.customStore : makeAudioStore(storeOptions);
  const recording = portOptions.missing
    ? { port: undefined, calls: [] }
    : makeRecordingPort(portOptions);
  const handler = createAudioArchiveHandler({
    auth: {
      cronSecret:
        storeOptions.cronSecret !== undefined ? storeOptions.cronSecret : CRON_SECRET,
    },
    store,
    recordingPort: recording.port,
    now: makeClock(),
  });
  return { handler, store, port: recording.port, portCalls: recording.calls };
}

const storeMethods = (store) => store.calls.map((c) => c.method);

// ---------------------------------------------------------------------------
// 9. Audio archive handler auth and on_demand idle
// ---------------------------------------------------------------------------

test('9. audio-archive handler enforces cron auth and returns zero idle on on_demand with no provider/storage calls', async () => {
  const base = createAudioBundleFull(
    { state: { audio_mode: 'on_demand', cap_bytes: 629145600, cap_mb: 600, archive_bytes: 42 } },
    { available: false },
  );

  for (const method of ['GET', 'OPTIONS', 'PUT', 'PATCH', 'DELETE']) {
    const resValue = await base.handler(makeRequest({ method, headers: authHeaders() }));
    const { body } = await readJson(resValue);
    assert.equal(resValue.status, 405, `${method} is 405`);
    assert.equal(resValue.headers.get('allow'), 'POST');
    assert.equal(body?.error, 'method_not_allowed');
    assert.ok(!resValue.headers.get('access-control-allow-origin'));
    assert.equal(base.store.calls.length, 0);
  }
  {
    const resValue = await base.handler(makeRequest({ method: 'POST' }));
    let parsed = await readJson(resValue);
    assert.equal(resValue.status, 401);
    assert.deepEqual(parsed.body, { ok: false, error: 'unauthorized' });
    assert.equal(base.store.calls.length, 0);
  }
  for (const wrong of [`${CRON_SECRET}-wrong`, CRON_SECRET.slice(0, -1), '']) {
    const resValue = await base.handler(
      makeRequest({ method: 'POST', headers: authHeaders(wrong) }),
    );
    const parsed = await readJson(resValue);
    assert.equal(resValue.status, 401);
    assert.deepEqual(parsed.body, { ok: false, error: 'unauthorized' });
    assert.equal(base.store.calls.length, 0);
  }
  {
    const blank = createAudioBundleFull({ cronSecret: '   ' });
    const resValue = await blank.handler(makeRequest({ headers: authHeaders() }));
    const parsed = await readJson(resValue);
    assert.equal(resValue.status, 500);
    assert.deepEqual(parsed.body, { ok: false, error: 'server_misconfigured' });
    assert.equal(blank.store.calls.length, 0);
  }

  const { value: response, lines } = await captureLogs(() =>
    base.handler(makeRequest({ headers: authHeaders() })),
  );
  const { text, body } = await readJson(response);
  assert.equal(response.status, 200);
  assert.deepEqual(body, {
    ok: true,
    archived_count: 0,
    archive_bytes: 42,
    cap_mb: 600,
    evicted_count: 0,
    pending_count: 0,
  });
  assert.deepEqual(Object.keys(body).sort(), [...AUDIO_ARCHIVE_RESPONSE_KEYS].sort());
  assertNoLeak(text);
  assert.equal(lines.length, 0);
  assert.deepEqual(storeMethods(base.store), ['getState']);
  assert.equal(base.portCalls.length, 0);
  assert.ok(!base.store.calls.some((c) => c.method === 'getProviderConfig'));
  assert.ok(!base.store.calls.some((c) => c.method === 'getPending'));
});

// ---------------------------------------------------------------------------
// 10. Missing/blank provider config or API key -> 502 provider_not_configured
// ---------------------------------------------------------------------------

test('10. audio-archive flagged/all with blank org/workspace or unavailable API key returns 502 provider_not_configured with zero work', async () => {
  const cases = [
    {
      name: 'configured false',
      store: { providerConfig: { ok: true, configured: false, org_id: null, workspace_id: null } },
      port: {},
    },
    {
      name: 'blank org setting',
      store: { providerConfig: { ok: true, configured: true, org_id: '   ', workspace_id: 'ws' } },
      port: {},
    },
    {
      name: 'blank workspace setting',
      store: { providerConfig: { ok: true, configured: true, org_id: 'org', workspace_id: '  ' } },
      port: {},
    },
    {
      name: 'missing port',
      store: {},
      port: { missing: true },
    },
    {
      name: 'unavailable API key',
      store: {},
      port: { available: false },
    },
  ];
  for (const c of cases) {
    const bundle = createAudioBundleFull(
      { pending: [pendingRow()], ...c.store },
      c.port,
    );
    const { value: response, lines } = await captureLogs(() =>
      bundle.handler(makeRequest({ headers: authHeaders() })),
    );
    const { text, body } = await readJson(response);
    assert.equal(response.status, 502, `${c.name} is 502`);
    assert.deepEqual(body, { ok: false, error: 'provider_not_configured' }, c.name);
    assertNoLeak(text);
    assert.equal(lines.length, 0);
    assert.equal(bundle.portCalls.length, 0, `${c.name} zero provider calls`);
    assert.ok(!storeMethods(bundle.store).includes('getPending'), `${c.name} no pending read`);
    for (const blocked of [
      'getEvictCandidates',
      'removeAudio',
      'clearArchived',
      'uploadAudio',
      'markArchived',
    ]) {
      assert.ok(
        !storeMethods(bundle.store).includes(blocked),
        `${c.name} no ${blocked} call`,
      );
    }
  }
});

// ---------------------------------------------------------------------------
// 11. No pending rows returns zeros honestly
// ---------------------------------------------------------------------------

test('11. audio-archive with no pending returns zeros honestly and no provider/storage calls', async () => {
  const bundle = createAudioBundleFull(
    {
      state: {
        audio_mode: 'flagged_only',
        cap_mb: 5,
        cap_bytes: 5000,
        archive_bytes: 123,
        pending_count: 0,
      },
      pending: [],
    },
    {},
  );
  const { value: response, lines } = await captureLogs(() =>
    bundle.handler(makeRequest({ headers: authHeaders() })),
  );
  const { text, body } = await readJson(response);
  assert.equal(response.status, 200);
  assert.deepEqual(body, {
    ok: true,
    archived_count: 0,
    archive_bytes: 123,
    cap_mb: 5,
    evicted_count: 0,
    pending_count: 0,
  });
  assertNoLeak(text);
  assert.equal(lines.length, 0);
  assert.deepEqual(storeMethods(bundle.store), ['getState', 'getProviderConfig', 'getPending']);
  assert.deepEqual(bundle.store.calls[2].args, [PENDING_FETCH_LIMIT]);
  assert.equal(bundle.portCalls.length, 0);
});

// ---------------------------------------------------------------------------
// 12. Blank app_id stays pending with zero fetch/evict/upload
// ---------------------------------------------------------------------------

test('12. pending row with blank app_id stays pending with zero fetch/evict/upload', async () => {
  const bundle = createAudioBundleFull(
    {
      pending: [
        pendingRow({ call_id: '00000000-0000-4000-8000-0000000086c3', app_id: '   ' }),
      ],
      state: { pending_count: 1 },
    },
    {},
  );
  const response = await bundle.handler(makeRequest({ headers: authHeaders() }));
  const { body } = await readJson(response);
  assert.equal(response.status, 200);
  assert.deepEqual(body, {
    ok: true,
    archived_count: 0,
    archive_bytes: 0,
    cap_mb: 1,
    evicted_count: 0,
    pending_count: 1,
  });
  assert.equal(bundle.portCalls.length, 0);
  for (const blocked of [
    'getEvictCandidates',
    'removeAudio',
    'clearArchived',
    'uploadAudio',
    'markArchived',
  ]) {
    assert.ok(!storeMethods(bundle.store).includes(blocked), `no ${blocked}`);
  }

  // Blank first row is skipped; the next valid row is processed.
  const mixed = createAudioBundleFull(
    {
      pending: [
        pendingRow({ call_id: '00000000-0000-4000-8000-0000000086c3', app_id: '' }),
        pendingRow({
          call_id: '00000000-0000-4000-8000-0000000086c4',
          interaction_id: 'synthetic-interaction-86-4',
          app_id: 'valid-app',
        }),
      ],
      state: { cap_bytes: 1000, archive_bytes: 0, pending_count: 2 },
    },
    { result: { ok: true, bytes: new Uint8Array(20), content_type: 'audio/wav' } },
  );
  const mixedRes = await mixed.handler(makeRequest({ headers: authHeaders() }));
  const mixedBody = (await readJson(mixedRes)).body;
  assert.equal(mixedRes.status, 200);
  assert.equal(mixedBody.archived_count, 1);
  assert.equal(mixed.portCalls.length, 1);
  assert.equal(mixed.portCalls[0].args.appId, 'valid-app');
  const markCalls = mixed.store.calls.filter((c) => c.method === 'markArchived');
  assert.equal(markCalls.length, 1);
  assert.equal(markCalls[0].args[0], '00000000-0000-4000-8000-0000000086c4');
});

// ---------------------------------------------------------------------------
// 13. Happy path: download -> evict oldest -> clear -> upload -> mark
// ---------------------------------------------------------------------------

test('13. audio-archive happy path evicts oldest unstarred before upload and marks archived with exact count keys', async () => {
  const bytes = new Uint8Array(300).fill(7);
  const oldCallId = '00000000-0000-4000-8000-0000000086d0';
  const newCallId = '00000000-0000-4000-8000-0000000086d1';
  const bundle = createAudioBundleFull(
    {
      state: {
        audio_mode: 'flagged_only',
        cap_mb: 1,
        cap_bytes: 1000,
        archive_bytes: 900,
        archived_count: 1,
        pending_count: 1,
      },
      pending: [
        pendingRow({
          call_id: newCallId,
          interaction_id: 'synthetic-interaction-86-d1',
          app_id: 'synthetic-app',
        }),
      ],
      archivedBytesByCall: { [oldCallId]: 200 },
      evictCandidates: () => ({
        ok: true,
        candidates: [
          {
            call_id: oldCallId,
            audio_path: 'calls/old.wav',
            audio_archived_bytes: 200,
            started_at: '2026-12-01T04:00:00.000Z',
          },
        ],
        total_bytes: 200,
      }),
    },
    { result: { ok: true, bytes, content_type: 'audio/wav' } },
  );

  const { value: response, lines } = await captureLogs(() =>
    bundle.handler(makeRequest({ headers: authHeaders() })),
  );
  const { text, body } = await readJson(response);
  assert.equal(response.status, 200);
  assert.deepEqual(Object.keys(body).sort(), [...AUDIO_ARCHIVE_RESPONSE_KEYS].sort());
  assert.deepEqual(body, {
    ok: true,
    archived_count: 1,
    archive_bytes: 1000,
    cap_mb: 1,
    evicted_count: 1,
    pending_count: 0,
  });
  assertNoLeak(text, [INTERACTION_ID]);
  assert.ok(!text.includes('synthetic-interaction-86-d1'));
  assert.equal(lines.length, 0);

  assert.deepEqual(storeMethods(bundle.store), [
    'getState',
    'getProviderConfig',
    'getPending',
    'getEvictCandidates',
    'removeAudio',
    'clearArchived',
    'uploadAudio',
    'markArchived',
    'getState',
  ]);
  const evictCall = bundle.store.calls.find((c) => c.method === 'getEvictCandidates');
  assert.deepEqual(evictCall.args, [200, newCallId], 'need = 900 + 300 - 1000 = 200');
  const removeCall = bundle.store.calls.find((c) => c.method === 'removeAudio');
  assert.deepEqual(removeCall.args, [['calls/old.wav']]);
  const clearCall = bundle.store.calls.find((c) => c.method === 'clearArchived');
  assert.deepEqual(clearCall.args, [oldCallId]);
  const uploadCall = bundle.store.calls.find((c) => c.method === 'uploadAudio');
  assert.equal(uploadCall.args[0], `calls/${newCallId}.wav`);
  assert.strictEqual(uploadCall.args[1], bytes);
  const markCall = bundle.store.calls.find((c) => c.method === 'markArchived');
  assert.deepEqual(markCall.args, [newCallId, `calls/${newCallId}.wav`, 300]);

  assert.equal(bundle.portCalls.length, 1);
  assert.deepEqual(bundle.portCalls[0].args, {
    orgId: 'synthetic-org',
    workspaceId: 'synthetic-ws',
    appId: 'synthetic-app',
    interactionId: 'synthetic-interaction-86-d1',
  });
});

test('13b. audio-archive never evicts the protected new call even if the store lists it', async () => {
  const newCallId = '00000000-0000-4000-8000-0000000086d2';
  const bundle = createAudioBundleFull(
    {
      state: { cap_bytes: 1000, archive_bytes: 900, pending_count: 1 },
      pending: [pendingRow({ call_id: newCallId })],
      evictCandidates: () => ({
        ok: true,
        candidates: [
          {
            call_id: newCallId,
            audio_path: 'calls/self.wav',
            audio_archived_bytes: 500,
            started_at: '2026-12-01T04:00:00.000Z',
          },
        ],
      }),
    },
    { result: { ok: true, bytes: new Uint8Array(300), content_type: 'audio/wav' } },
  );
  const response = await bundle.handler(makeRequest({ headers: authHeaders() }));
  const { body } = await readJson(response);
  assert.equal(response.status, 200);
  assert.equal(body.archived_count, 0);
  assert.equal(body.evicted_count, 0);
  assert.ok(!storeMethods(bundle.store).includes('removeAudio'));
  assert.ok(!storeMethods(bundle.store).includes('clearArchived'));
  assert.ok(!storeMethods(bundle.store).includes('uploadAudio'));
  assert.ok(!storeMethods(bundle.store).includes('markArchived'));
});

// ---------------------------------------------------------------------------
// 14. Cap held by starred calls stops archive without evict/upload
// ---------------------------------------------------------------------------

test('14. cap filled by starred calls stops without evicting, uploading or archiving new call', async () => {
  const bundle = createAudioBundleFull(
    {
      state: { cap_bytes: 1000, archive_bytes: 900, archived_count: 2, pending_count: 1 },
      pending: [pendingRow()],
      evictCandidates: () => ({
        ok: true,
        candidates: [
          {
            call_id: '00000000-0000-4000-8000-0000000086d3',
            audio_path: 'calls/old-small.wav',
            audio_archived_bytes: 100,
            started_at: '2026-12-01T04:00:00.000Z',
          },
        ],
        total_bytes: 100,
      }),
    },
    { result: { ok: true, bytes: new Uint8Array(300), content_type: 'audio/wav' } },
  );
  const response = await bundle.handler(makeRequest({ headers: authHeaders() }));
  const { body } = await readJson(response);
  assert.equal(response.status, 200);
  assert.deepEqual(body, {
    ok: true,
    archived_count: 0,
    archive_bytes: 900,
    cap_mb: 1,
    evicted_count: 0,
    pending_count: 1,
  });
  const evictCall = bundle.store.calls.find((c) => c.method === 'getEvictCandidates');
  assert.deepEqual(evictCall.args, [200, '00000000-0000-4000-8000-0000000086c1']);
  for (const blocked of ['removeAudio', 'clearArchived', 'uploadAudio', 'markArchived']) {
    assert.ok(!storeMethods(bundle.store).includes(blocked), `no ${blocked}`);
  }
  assert.equal(bundle.portCalls.length, 1);
});

// ---------------------------------------------------------------------------
// 15. too_large continues, and at most 10 pending per run
// ---------------------------------------------------------------------------

test('15. too_large recording stays pending and processing continues; at most 10 candidates processed per run', async () => {
  const c1 = '00000000-0000-4000-8000-0000000086d4';
  const c2 = '00000000-0000-4000-8000-0000000086d5';
  const bundle = createAudioBundleFull(
    {
      state: { cap_bytes: 1000, archive_bytes: 0, pending_count: 2 },
      pending: [
        pendingRow({
          call_id: c1,
          interaction_id: 'synthetic-interaction-86-d4',
          app_id: 'app-1',
        }),
        pendingRow({
          call_id: c2,
          interaction_id: 'synthetic-interaction-86-d5',
          app_id: 'app-2',
        }),
      ],
    },
    {
      fetchRecording: (args) => {
        if (args.interactionId === 'synthetic-interaction-86-d4') {
          return { ok: false, error: 'too_large' };
        }
        return { ok: true, bytes: new Uint8Array(50), content_type: 'audio/wav' };
      },
    },
  );
  const response = await bundle.handler(makeRequest({ headers: authHeaders() }));
  const { body } = await readJson(response);
  assert.equal(response.status, 200);
  assert.equal(body.archived_count, 1);
  assert.equal(body.evicted_count, 0);
  assert.equal(bundle.portCalls.length, 2);
  const evictCalls = bundle.store.calls.filter((c) => c.method === 'getEvictCandidates');
  assert.equal(evictCalls.length, 1);
  assert.deepEqual(evictCalls[0].args, [0, c2]);
  const markCalls = bundle.store.calls.filter((c) => c.method === 'markArchived');
  assert.equal(markCalls.length, 1);
  assert.equal(markCalls[0].args[0], c2);

  const rows = [];
  for (let i = 0; i < 12; i += 1) {
    rows.push(
      pendingRow({
        call_id: `00000000-0000-4000-8000-0000000087${String(i).padStart(2, '0')}`,
        interaction_id: `synthetic-interaction-86-batch-${i}`,
        app_id: 'app-batch',
      }),
    );
  }
  const batch = createAudioBundleFull(
    { state: { cap_bytes: 100000, archive_bytes: 0, pending_count: 12 }, pending: rows },
    { result: { ok: true, bytes: new Uint8Array(10), content_type: 'audio/wav' } },
  );
  const batchResponse = await batch.handler(makeRequest({ headers: authHeaders() }));
  const batchBody = (await readJson(batchResponse)).body;
  assert.equal(batchResponse.status, 200);
  assert.equal(batch.portCalls.length, MAX_PENDING_PER_RUN);
  assert.equal(batch.store.calls.filter((c) => c.method === 'markArchived').length, 10);
  assert.equal(batchBody.archived_count, 10);
  assert.equal(batchBody.pending_count, 2);
});

// ---------------------------------------------------------------------------
// 16. Provider errors -> safe 502 without fabricated counts
// ---------------------------------------------------------------------------

test('16. recording provider_error returns safe 502 without counts after prior marks; provider_not_configured maps to 502', async () => {
  const c1 = '00000000-0000-4000-8000-0000000086d6';
  const c2 = '00000000-0000-4000-8000-0000000086d7';
  const bundle = createAudioBundleFull(
    {
      state: { cap_bytes: 1000, archive_bytes: 0, pending_count: 2 },
      pending: [
        pendingRow({
          call_id: c1,
          interaction_id: 'synthetic-interaction-86-d6',
          app_id: 'app-1',
        }),
        pendingRow({
          call_id: c2,
          interaction_id: 'synthetic-interaction-86-d7',
          app_id: 'app-2',
        }),
      ],
    },
    {
      results: [
        { ok: true, bytes: new Uint8Array(10), content_type: 'audio/wav' },
        { ok: false, error: 'provider_error', raw: RAW_PROVIDER, phone: PHONE },
      ],
    },
  );
  const { value: response, lines } = await captureLogs(() =>
    bundle.handler(makeRequest({ headers: authHeaders() })),
  );
  const { text, body } = await readJson(response);
  assert.equal(response.status, 502);
  assert.deepEqual(body, { ok: false, error: 'provider_error' });
  assert.ok(!('archived_count' in body));
  assertNoLeak(text);
  assert.equal(lines.length, 0);
  const markCalls = bundle.store.calls.filter((c) => c.method === 'markArchived');
  assert.equal(markCalls.length, 1);
  assert.equal(markCalls[0].args[0], c1);

  const notConfigured = createAudioBundleFull(
    { pending: [pendingRow()] },
    { result: { ok: false, error: 'provider_not_configured' } },
  );
  const ncRes = await notConfigured.handler(makeRequest({ headers: authHeaders() }));
  const ncBody = (await readJson(ncRes)).body;
  assert.equal(ncRes.status, 502);
  assert.deepEqual(ncBody, { ok: false, error: 'provider_not_configured' });
});

// ---------------------------------------------------------------------------
// 17. Storage errors -> safe 502 without mark/clear inconsistency
// ---------------------------------------------------------------------------

test('17. storage remove/upload failures return safe 502 storage_error without mark or clear inconsistency', async () => {
  const oldCallId = '00000000-0000-4000-8000-0000000086d8';
  const newCallId = '00000000-0000-4000-8000-0000000086d9';
  const removeFail = createAudioBundleFull(
    {
      state: { cap_bytes: 1000, archive_bytes: 900, pending_count: 1 },
      pending: [pendingRow({ call_id: newCallId })],
      evictCandidates: () => ({
        ok: true,
        candidates: [
          {
            call_id: oldCallId,
            audio_path: 'calls/old.wav',
            audio_archived_bytes: 200,
            started_at: '2026-12-01T04:00:00.000Z',
          },
        ],
        total_bytes: 200,
      }),
      removeFail: true,
    },
    { result: { ok: true, bytes: new Uint8Array(300), content_type: 'audio/wav' } },
  );
  const { value: r1, lines: l1 } = await captureLogs(() =>
    removeFail.handler(makeRequest({ headers: authHeaders() })),
  );
  const p1 = await readJson(r1);
  assert.equal(r1.status, 502);
  assert.deepEqual(p1.body, { ok: false, error: 'storage_error' });
  assertNoLeak(p1.text);
  assert.equal(l1.length, 0);
  for (const blocked of ['clearArchived', 'uploadAudio', 'markArchived']) {
    assert.ok(!storeMethods(removeFail.store).includes(blocked), `remove fail: no ${blocked}`);
  }

  const uploadFail = createAudioBundleFull(
    {
      state: { cap_bytes: 1000, archive_bytes: 0, pending_count: 1 },
      pending: [pendingRow({ call_id: newCallId })],
      uploadFail: true,
    },
    { result: { ok: true, bytes: new Uint8Array(300), content_type: 'audio/wav' } },
  );
  const { value: r2, lines: l2 } = await captureLogs(() =>
    uploadFail.handler(makeRequest({ headers: authHeaders() })),
  );
  const p2 = await readJson(r2);
  assert.equal(r2.status, 502);
  assert.deepEqual(p2.body, { ok: false, error: 'storage_error' });
  assertNoLeak(p2.text);
  assert.equal(l2.length, 0);
  assert.ok(storeMethods(uploadFail.store).includes('uploadAudio'));
  assert.ok(!storeMethods(uploadFail.store).includes('markArchived'));
  assert.ok(!storeMethods(uploadFail.store).includes('clearArchived'));
});

// ---------------------------------------------------------------------------
// 18. Unexpected store errors -> safe 500 internal_error
// ---------------------------------------------------------------------------

test('18. unexpected store errors and malformed results map to fixed safe 500 internal_error', async () => {
  const cases = [
    { name: 'state throws', options: { getStateThrows: true } },
    { name: 'state malformed', options: { stateResult: { ok: true, audio_mode: 'bogus' } } },
    { name: 'config throws', options: { providerConfigThrows: true } },
    { name: 'config ok false', options: { providerConfig: { ok: false, error: 'store_error' } } },
    { name: 'pending throws', options: { pendingThrows: true } },
    { name: 'pending malformed', options: { pendingResult: { ok: true, pending: [{ bad: 1 }] } } },
    {
      name: 'evict throws',
      options: {
        pending: [pendingRow()],
        evictThrows: true,
      },
    },
    {
      name: 'upload throws',
      options: {
        pending: [pendingRow()],
        uploadThrows: true,
      },
    },
    {
      name: 'mark throws',
      options: {
        pending: [pendingRow()],
        markThrows: true,
      },
    },
    {
      name: 'clear store error',
      options: {
        state: { cap_bytes: 50, archive_bytes: 40, pending_count: 1 },
        pending: [pendingRow()],
        evictCandidates: () => ({
          ok: true,
          candidates: [
            {
              call_id: '00000000-0000-4000-8000-0000000086da',
              audio_path: 'calls/old.wav',
              audio_archived_bytes: 30,
              started_at: '2026-12-01T04:00:00.000Z',
            },
          ],
          total_bytes: 30,
        }),
        clearFail: true,
      },
    },
  ];
  for (const c of cases) {
    const bundle = createAudioBundleFull(
      { ...c.options },
      {
        result:
          c.name === 'evict throws'
            ? { ok: true, bytes: new Uint8Array(30), content_type: 'audio/wav' }
            : { ok: true, bytes: new Uint8Array(5), content_type: 'audio/wav' },
      },
    );
    // Ensure a need for eviction cases.
    if (c.name === 'evict throws') {
      bundle.store.calls.length = 0;
    }
    const { value: response, lines } = await captureLogs(() =>
      bundle.handler(makeRequest({ headers: authHeaders() })),
    );
    const { text, body } = await readJson(response);
    assert.equal(response.status, 500, `${c.name} is 500`);
    assert.deepEqual(body, { ok: false, error: 'internal_error' }, c.name);
    assertNoLeak(text);
    assert.equal(lines.length, 0);
  }
});

// ---------------------------------------------------------------------------
// 19. Recording bytes port
// ---------------------------------------------------------------------------

function makeChunkStream(chunks) {
  const state = { reads: 0, cancels: 0 };
  const body = {
    getReader() {
      return {
        async read() {
          if (state.reads >= chunks.length) return { done: true, value: undefined };
          const value = chunks[state.reads];
          state.reads += 1;
          return { done: false, value };
        },
        async cancel() {
          state.cancels += 1;
        },
      };
    },
  };
  return { state, body };
}

function makeStreamResponse(responseBody, contentType = 'audio/wav', status = 200) {
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: new Headers(contentType === null ? {} : { 'content-type': contentType }),
    body: responseBody,
    async text() {
      return typeof responseBody === 'string' ? responseBody : '';
    },
  };
}

test('19. recording port uses exact path/encoded interaction id, 15s default timeout, and never logs the API key', async () => {
  assert.equal(DEFAULT_RECORDING_TIMEOUT_MS, 15000);
  const fetchCalls = [];
  const stream = makeChunkStream([new Uint8Array([1, 2]), new Uint8Array([3, 4, 5])]);
  const fetchImpl = async (url, init) => {
    fetchCalls.push({ url, init });
    return makeStreamResponse(stream.body, 'audio/wav');
  };
  const port = createSarvamRecordingBytesPort({ apiKey: API_KEY, fetchImpl });
  assert.equal(port.available, true);
  const result = await port.fetchRecording({
    orgId: 'org one',
    workspaceId: 'ws/two',
    appId: 'app#3',
    interactionId: '20261221/abc x',
  });
  assert.deepEqual(result, {
    ok: true,
    bytes: new Uint8Array([1, 2, 3, 4, 5]),
    content_type: 'audio/wav',
  });
  assert.equal(fetchCalls.length, 1);
  assert.equal(
    fetchCalls[0].url,
    'https://apps.sarvam.ai/api/analytics/v1/org%20one/ws%2Ftwo/app%233/recordings/20261221%2Fabc%20x',
  );
  assert.equal(fetchCalls[0].init.method, 'GET');
  assert.equal(fetchCalls[0].init.headers['X-API-Key'], API_KEY);
  assert.ok(fetchCalls[0].init.signal instanceof AbortSignal);

  // Blank key or any blank path id returns provider_not_configured with zero fetch.
  const blankCases = [
    { deps: { apiKey: '' }, args: { orgId: 'org', workspaceId: 'ws', appId: 'app', interactionId: 'i' } },
    { deps: { apiKey: '   ' }, args: { orgId: 'org', workspaceId: 'ws', appId: 'app', interactionId: 'i' } },
    { deps: { apiKey: API_KEY }, args: { orgId: '  ', workspaceId: 'ws', appId: 'app', interactionId: 'i' } },
    { deps: { apiKey: API_KEY }, args: { orgId: 'org', workspaceId: '', appId: 'app', interactionId: 'i' } },
    { deps: { apiKey: API_KEY }, args: { orgId: 'org', workspaceId: 'ws', appId: ' ', interactionId: 'i' } },
    { deps: { apiKey: API_KEY }, args: { orgId: 'org', workspaceId: 'ws', appId: 'app', interactionId: '' } },
  ];
  for (const c of blankCases) {
    const localFetchCalls = [];
    const localPort = createSarvamRecordingBytesPort({
      ...c.deps,
      fetchImpl: async (...args) => {
        localFetchCalls.push(args);
        return makeStreamResponse(makeChunkStream([]).body);
      },
    });
    assert.equal(localPort.available, c.deps.apiKey.trim().length > 0);
    const resValue = await localPort.fetchRecording(c.args);
    assert.deepEqual(resValue, { ok: false, error: 'provider_not_configured' });
    assert.equal(localFetchCalls.length, 0, 'blank config makes zero fetch');
  }

  // Timeout aborts and returns fixed provider_error; key is not logged.
  const timeoutFetch = async (url, init) =>
    new Promise((_, reject) => {
      init.signal.addEventListener('abort', () => reject(new Error('aborted')));
    });
  const timeoutPort = createSarvamRecordingBytesPort({
    apiKey: API_KEY,
    fetchImpl: timeoutFetch,
    timeoutMs: 25,
  });
  const { value: timeoutResult, lines: timeoutLines } = await captureLogs(() =>
    timeoutPort.fetchRecording({
      orgId: 'org',
      workspaceId: 'ws',
      appId: 'app',
      interactionId: '20261221/timeout-id',
    }),
  );
  assert.deepEqual(timeoutResult, { ok: false, error: 'provider_error' });
  const timeoutLogs = timeoutLines.join('\n');
  assert.ok(!timeoutLogs.includes(API_KEY), 'API key never logged');
  assert.ok(!timeoutLogs.includes(PHONE));

  // Upstream failure returns fixed provider_error without raw body text.
  const errorFetch = async () => ({
    status: 404,
    headers: new Headers(),
    body: { cancel: async () => {} },
    async text() {
      return `${RAW_PROVIDER} ${PHONE}`;
    },
  });
  const errorPort = createSarvamRecordingBytesPort({ apiKey: API_KEY, fetchImpl: errorFetch });
  const { value: errorResult, lines: errorLines } = await captureLogs(() =>
    errorPort.fetchRecording({
      orgId: 'org',
      workspaceId: 'ws',
      appId: 'app',
      interactionId: '20261221/error-id',
    }),
  );
  assert.deepEqual(errorResult, { ok: false, error: 'provider_error' });
  const errorLogs = errorLines.join('\n');
  assert.ok(!errorLogs.includes(API_KEY));
  assert.ok(!errorLogs.includes(RAW_PROVIDER));
  assert.ok(!JSON.stringify(errorResult).includes('20261221/error-id'));
});

test('20. recording port enforces the hard 25 MiB cap and aborts/cancels the stream', async () => {
  assert.equal(MAX_RECORDING_BYTES, 25 * 1024 * 1024);
  const chunk = new Uint8Array(1024 * 1024);
  const chunks = [];
  for (let i = 0; i < 30; i += 1) chunks.push(chunk);
  const stream = makeChunkStream(chunks);
  const fetchImpl = async () => makeStreamResponse(stream.body, 'audio/wav');
  const port = createSarvamRecordingBytesPort({ apiKey: API_KEY, fetchImpl });
  const { value, lines } = await captureLogs(() =>
    port.fetchRecording({
      orgId: 'org',
      workspaceId: 'ws',
      appId: 'app',
      interactionId: '20261221/huge-id',
    }),
  );
  assert.deepEqual(value, { ok: false, error: 'too_large' });
  assert.ok(stream.state.cancels >= 1, 'stream reader cancelled on too_large');
  assert.ok(stream.state.reads <= 27, 'buffering stopped at the cap');
  assert.equal(lines.length, 0);
});

// ---------------------------------------------------------------------------
// 21. Rules and Supabase audio archive store adapter
// ---------------------------------------------------------------------------

test('21. audio archive rules validate shapes and build exact allowlisted responses', () => {
  assert.deepEqual([...AUDIO_MODES].sort(), ['all', 'flagged_only', 'on_demand']);
  assert.equal(AUDIO_ARCHIVE_BUCKET, 'phase8-call-audio');
  assert.equal(MAX_PENDING_PER_RUN, 10);
  assert.equal(PENDING_FETCH_LIMIT, 50);
  assert.equal(archiveObjectPath(' 123 '), 'calls/123.wav');
  assert.equal(archiveObjectPath(''), 'calls/.wav');
  assert.equal(exceedsRecordingCap(new Uint8Array(MAX_RECORDING_BYTES)), false);
  assert.equal(exceedsRecordingCap({ length: MAX_RECORDING_BYTES + 1 }), true);
  assert.equal(exceedsRecordingCap({ length: 10 }), false);

  const state = normaliseAudioArchiveState({
    ok: true,
    audio_mode: 'flagged_only',
    cap_mb: 600,
    cap_bytes: 629145600,
    archive_bytes: 50,
    archived_count: 1,
    pending_count: 2,
    extra: 'drop',
  });
  assert.deepEqual(state, {
    ok: true,
    audio_mode: 'flagged_only',
    cap_mb: 600,
    cap_bytes: 629145600,
    archive_bytes: 50,
    archived_count: 1,
    pending_count: 2,
  });
  assert.equal(normaliseAudioArchiveState({ ok: true, audio_mode: 'bogus' }), null);
  assert.equal(normaliseAudioArchiveState({ ok: false }), null);
  assert.equal(normaliseAudioArchiveState(null), null);

  assert.deepEqual(buildOnDemandResponse(state), {
    ok: true,
    archived_count: 0,
    archive_bytes: 50,
    cap_mb: 600,
    evicted_count: 0,
    pending_count: 0,
  });
  assert.deepEqual(buildAudioArchiveResponse({}), {
    ok: true,
    archived_count: 0,
    archive_bytes: 0,
    cap_mb: 1,
    evicted_count: 0,
    pending_count: 0,
  });
  assert.deepEqual(buildAudioArchiveError('storage_error'), {
    ok: false,
    error: 'storage_error',
  });
  assert.equal(hasAllowlistedKeys(buildAudioArchiveResponse({}), AUDIO_ARCHIVE_RESPONSE_KEYS), true);
  assert.equal(hasAllowlistedKeys({ ok: true, extra: 1 }, AUDIO_ARCHIVE_RESPONSE_KEYS), false);

  const pending = normalisePendingResult({
    ok: true,
    pending: [
      {
        call_id: ' c1 ',
        interaction_id: ' i1 ',
        started_at: null,
        starred_for_archive: false,
        audio_state: 'remote',
        app_id: '   ',
      },
    ],
  });
  assert.deepEqual(pending, {
    ok: true,
    pending: [
      {
        call_id: 'c1',
        interaction_id: 'i1',
        started_at: null,
        starred_for_archive: false,
        audio_state: 'remote',
        app_id: '',
      },
    ],
  });
  assert.equal(normalisePendingResult({ ok: true, pending: [{ call_id: 'c1' }] }), null);

  const evict = normaliseEvictResult({
    ok: true,
    candidates: [
      {
        call_id: 'c1',
        audio_path: ' calls/a.wav ',
        audio_archived_bytes: 200,
        started_at: null,
      },
      {
        call_id: 'c2',
        audio_path: 'calls/b.wav',
        audio_archived_bytes: 100,
        started_at: null,
      },
    ],
    total_bytes: 999999,
  });
  assert.deepEqual(evict, {
    ok: true,
    candidates: [
      {
        call_id: 'c1',
        audio_path: 'calls/a.wav',
        audio_archived_bytes: 200,
        started_at: null,
      },
      {
        call_id: 'c2',
        audio_path: 'calls/b.wav',
        audio_archived_bytes: 100,
        started_at: null,
      },
    ],
    total_bytes: 300,
  });
  assert.equal(normaliseEvictResult({ ok: true, candidates: [{ call_id: 'c1' }] }), null);
  assert.deepEqual(normaliseChangedResult({ ok: true, changed: true }), {
    ok: true,
    changed: true,
  });
  assert.equal(normaliseChangedResult({ ok: true, changed: 'yes' }), null);
});

const AUDIO_RPC_DATA = {
  phase8_audio_archive_state: {
    ok: true,
    audio_mode: 'flagged_only',
    cap_mb: 600,
    cap_bytes: 629145600,
    archive_bytes: 1200,
    archived_count: 3,
    pending_count: 4,
    extra: PHONE,
  },
  phase8_audio_archive_pending: {
    ok: true,
    pending: [
      {
        call_id: '00000000-0000-4000-8000-0000000086c1',
        interaction_id: 'interaction-1',
        started_at: '2026-12-10T04:00:00+00:00',
        starred_for_archive: false,
        audio_state: 'archive_pending',
        app_id: 'app-1',
      },
    ],
    extra: RAW_DB,
  },
  phase8_audio_archive_evict_candidates: {
    ok: true,
    candidates: [
      {
        call_id: '00000000-0000-4000-8000-0000000086e1',
        audio_path: 'calls/e1.wav',
        audio_archived_bytes: 100,
        started_at: '2026-12-01T04:00:00+00:00',
      },
    ],
    total_bytes: 100,
  },
  phase8_audio_archive_clear: { ok: true, changed: true },
  phase8_audio_archive_mark: { ok: true, changed: true },
};

function makeArchiveClient(options = {}) {
  const calls = { rpc: [], settings: [], storage: [] };
  const client = {
    async rpc(name, params) {
      calls.rpc.push({ name, params });
      if (options.rpcThrows) throw new Error(`rpc boom ${RAW_DB} ${PHONE}`);
      if (options.rpcResult !== undefined) return options.rpcResult;
      return { data: { ...AUDIO_RPC_DATA[name] }, error: null };
    },
    from(table) {
      calls.settings.push({ table });
      return {
        select(columns) {
          calls.settings.push({ select: columns });
          return {
            eq(column, value) {
              calls.settings.push({ eq: [column, value] });
              return {
                async maybeSingle() {
                  if (options.settingsThrows) throw new Error(`settings boom ${RAW_DB}`);
                  if (options.settingsResult !== undefined) return options.settingsResult;
                  return {
                    data: { sarvam_org_id: 'org-1', sarvam_workspace_id: 'ws-1' },
                    error: null,
                  };
                },
              };
            },
          };
        },
      };
    },
    storage: {
      from(bucket) {
        calls.storage.push({ bucket });
        return {
          async upload(path, body, opts) {
            calls.storage.push({ op: 'upload', path, body, opts });
            if (options.uploadThrows) throw new Error(`upload boom ${RAW_DB}`);
            if (options.uploadResult !== undefined) return options.uploadResult;
            return { data: { path }, error: null };
          },
          async remove(paths) {
            calls.storage.push({ op: 'remove', paths });
            if (options.removeThrows) throw new Error(`remove boom ${RAW_DB}`);
            if (options.removeResult !== undefined) return options.removeResult;
            return { data: [], error: null };
          },
        };
      },
    },
  };
  return { client, calls };
}

test('22. audio archive store wraps migration 022 RPCs, settings read and private bucket storage with safe errors', async () => {
  const { client, calls } = makeArchiveClient();
  const store = createSupabaseAudioArchiveStore(client);

  const state = await store.getState();
  assert.deepEqual(state, {
    ok: true,
    audio_mode: 'flagged_only',
    cap_mb: 600,
    cap_bytes: 629145600,
    archive_bytes: 1200,
    archived_count: 3,
    pending_count: 4,
  });
  assert.deepEqual(calls.rpc[0], { name: 'phase8_audio_archive_state', params: undefined });

  const pending = await store.getPending(999);
  assert.equal(pending.ok, true);
  assert.equal(pending.pending.length, 1);
  assert.deepEqual(calls.rpc[1], {
    name: 'phase8_audio_archive_pending',
    params: { p_limit: 50 },
  });
  await store.getPending(0);
  assert.deepEqual(calls.rpc[2], {
    name: 'phase8_audio_archive_pending',
    params: { p_limit: 1 },
  });
  await store.getPending();
  assert.deepEqual(calls.rpc[3], {
    name: 'phase8_audio_archive_pending',
    params: { p_limit: 50 },
  });

  const config = await store.getProviderConfig();
  assert.deepEqual(config, {
    ok: true,
    configured: true,
    org_id: 'org-1',
    workspace_id: 'ws-1',
  });
  assert.deepEqual(calls.settings[0], { table: 'settings' });
  assert.deepEqual(calls.settings[1], { select: 'sarvam_org_id, sarvam_workspace_id' });
  assert.deepEqual(calls.settings[2], { eq: ['id', 1] });

  const evict = await store.getEvictCandidates(150.9, ' 00000000-0000-4000-8000-0000000086c1 ');
  assert.deepEqual(evict, {
    ok: true,
    candidates: [
      {
        call_id: '00000000-0000-4000-8000-0000000086e1',
        audio_path: 'calls/e1.wav',
        audio_archived_bytes: 100,
        started_at: '2026-12-01T04:00:00+00:00',
      },
    ],
    total_bytes: 100,
  });
  assert.deepEqual(calls.rpc[4], {
    name: 'phase8_audio_archive_evict_candidates',
    params: {
      p_need_bytes: 150,
      p_protect_call_id: '00000000-0000-4000-8000-0000000086c1',
    },
  });

  const cleared = await store.clearArchived(' 00000000-0000-4000-8000-0000000086e1 ');
  assert.deepEqual(cleared, { ok: true, changed: true });
  assert.deepEqual(calls.rpc[5], {
    name: 'phase8_audio_archive_clear',
    params: { p_call_id: '00000000-0000-4000-8000-0000000086e1' },
  });

  const marked = await store.markArchived(
    ' 00000000-0000-4000-8000-0000000086c1 ',
    ' calls/x.wav ',
    123.9,
  );
  assert.deepEqual(marked, { ok: true, changed: true });
  assert.deepEqual(calls.rpc[6], {
    name: 'phase8_audio_archive_mark',
    params: {
      p_call_id: '00000000-0000-4000-8000-0000000086c1',
      p_path: 'calls/x.wav',
      p_bytes: 123,
    },
  });

  const bytes = new Uint8Array([1, 2, 3]);
  const uploaded = await store.uploadAudio('calls/x.wav', bytes);
  assert.deepEqual(uploaded, { ok: true });
  assert.deepEqual(calls.storage[0], { bucket: AUDIO_ARCHIVE_BUCKET });
  assert.deepEqual(calls.storage[1], {
    op: 'upload',
    path: 'calls/x.wav',
    body: bytes,
    opts: { contentType: 'audio/wav', upsert: true },
  });

  const removed = await store.removeAudio(['calls/a.wav', 'calls/b.wav']);
  assert.deepEqual(removed, { ok: true });
  assert.deepEqual(calls.storage[2], { bucket: AUDIO_ARCHIVE_BUCKET });
  assert.deepEqual(calls.storage[3], {
    op: 'remove',
    paths: ['calls/a.wav', 'calls/b.wav'],
  });

  // Missing or blank settings map to configured:false.
  const blankClient = makeArchiveClient({
    settingsResult: { data: { sarvam_org_id: '  ', sarvam_workspace_id: null }, error: null },
  });
  const blankConfig = await createSupabaseAudioArchiveStore(blankClient.client).getProviderConfig();
  assert.deepEqual(blankConfig, {
    ok: true,
    configured: false,
    org_id: null,
    workspace_id: null,
  });
  const missingRowClient = makeArchiveClient({ settingsResult: { data: null, error: null } });
  const missingConfig = await createSupabaseAudioArchiveStore(
    missingRowClient.client,
  ).getProviderConfig();
  assert.equal(missingConfig.ok, true);
  assert.equal(missingConfig.configured, false);

  // Invalid payloads make no RPC call.
  const invalidClient = makeArchiveClient();
  const invalidStore = createSupabaseAudioArchiveStore(invalidClient.client);
  assert.deepEqual(await invalidStore.getEvictCandidates(-1, 'x'), {
    ok: false,
    error: 'invalid_payload',
  });
  assert.deepEqual(await invalidStore.getEvictCandidates(10, '  '), {
    ok: false,
    error: 'invalid_payload',
  });
  assert.deepEqual(await invalidStore.clearArchived('  '), {
    ok: false,
    error: 'invalid_payload',
  });
  assert.deepEqual(await invalidStore.markArchived('x', '  ', 10), {
    ok: false,
    error: 'invalid_payload',
  });
  assert.deepEqual(await invalidStore.markArchived('x', 'p', 0), {
    ok: false,
    error: 'invalid_payload',
  });
  assert.deepEqual(await invalidStore.uploadAudio('p', new Uint8Array()), {
    ok: false,
    error: 'invalid_payload',
  });
  assert.deepEqual(await invalidStore.removeAudio(['']), {
    ok: false,
    error: 'invalid_payload',
  });
  assert.equal(invalidClient.calls.rpc.length, 0);
  assert.equal(invalidClient.calls.storage.length, 0);

  // Error mapping is fixed safe codes with no raw text.
  const rpcErrorCases = [
    { rpcThrows: true },
    { rpcResult: { data: null, error: { message: RAW_DB } } },
    { rpcResult: null },
    { rpcResult: { data: { ok: true, audio_mode: 'bogus' }, error: null } },
  ];
  for (const options of rpcErrorCases) {
    const local = createSupabaseAudioArchiveStore(makeArchiveClient(options).client);
    const stateRes = await local.getState();
    assert.deepEqual(stateRes, { ok: false, error: 'store_error' });
    assert.ok(!JSON.stringify(stateRes).includes(RAW_DB));
  }
  const settingsFail = createSupabaseAudioArchiveStore(
    makeArchiveClient({ settingsResult: { data: null, error: { message: RAW_DB } } }).client,
  );
  assert.deepEqual(await settingsFail.getProviderConfig(), {
    ok: false,
    error: 'store_error',
  });
  const settingsThrows = createSupabaseAudioArchiveStore(
    makeArchiveClient({ settingsThrows: true }).client,
  );
  assert.deepEqual(await settingsThrows.getProviderConfig(), {
    ok: false,
    error: 'store_error',
  });
  const uploadFail = createSupabaseAudioArchiveStore(
    makeArchiveClient({ uploadResult: { data: null, error: { message: RAW_DB } } }).client,
  );
  assert.deepEqual(await uploadFail.uploadAudio('calls/x.wav', new Uint8Array([1])), {
    ok: false,
    error: 'storage_error',
  });
  const removeThrows = createSupabaseAudioArchiveStore(
    makeArchiveClient({ removeThrows: true }).client,
  );
  assert.deepEqual(await removeThrows.removeAudio(['calls/x.wav']), {
    ok: false,
    error: 'storage_error',
  });
});

// ---------------------------------------------------------------------------
// 23. Edge entries static contract
// ---------------------------------------------------------------------------

test('23. cron-only entries read exactly allowed env names, pin supabase-js and guard misconfiguration', () => {
  const expectedEnv = {
    'daily-maintenance': ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'CRON_SECRET'],
    'audio-archive': ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'CRON_SECRET', 'SARVAM_API_KEY'],
  };
  const requirements = {
    'daily-maintenance': ['JOB-03', 'PRIV-06'],
    'audio-archive': ['JOB-08', 'PRIV-03'],
  };

  for (const [name, file] of Object.entries(ENTRY_FILES)) {
    const source = read(file);
    assert.ok(source.includes(`Route: POST /functions/v1/${name}`), `${name} route header`);
    assert.match(source, /Phase 8/i, `${name} names Phase 8`);
    assert.match(source, /Cron-only/i, `${name} documents cron-only auth`);
    assert.ok(source.includes('x-cron-secret'), `${name} names x-cron-secret`);
    assert.ok(source.includes('--no-verify-jwt'), `${name} documents JWT verification off`);
    for (const req of requirements[name]) {
      assert.ok(source.includes(req), `${name} maps requirement ${req}`);
    }
    assert.deepEqual(envReads(source), expectedEnv[name], `${name} reads exact env names`);
    assert.ok(source.includes('npm:@supabase/supabase-js@2.120.1'), `${name} pins supabase-js`);
    assert.ok(source.includes('createClient(supabaseUrl, serviceRoleKey'), `${name} creates service client`);
    assert.ok(source.includes('persistSession: false'), `${name} disables persisted session`);
    assert.ok(source.includes('autoRefreshToken: false'), `${name} disables token refresh`);
    assert.ok(source.includes('Deno.serve'), `${name} serves via Deno.serve`);
    assert.ok(source.includes('server_misconfigured'), `${name} has misconfigured guard`);
    assert.ok(source.includes('status: 500'), `${name} misconfigured is 500`);
    assert.ok(source.includes('misconfiguredResponse'), `${name} wraps misconfigured response`);
    assert.ok(source.includes('auth: { cronSecret }'), `${name} passes cron secret via auth`);
    assert.ok(source.includes('now: () => new Date().toISOString()'), `${name} wires clock`);

    for (const forbidden of [
      'console.',
      'fetch(',
      'process.env',
      '.from(',
      '.rpc(',
      '.insert(',
      '.update(',
      '.delete(',
      '.upsert(',
      'Resend',
      'resend',
      'access-control',
      'OPTIONS',
      'status: 204',
      'provider_cost',
      'provider_margin',
    ]) {
      assert.ok(!source.includes(forbidden), `${name} must not contain ${forbidden}`);
    }
    for (const pattern of FORBIDDEN_SECRET_PATTERNS) {
      assert.ok(!pattern.test(source), `${name} has no secret literal`);
    }
  }

  const daily = read(ENTRY_FILES['daily-maintenance']);
  assert.ok(daily.includes('createSupabaseRetentionStore(client)'));
  assert.ok(daily.includes('createDailyMaintenanceHandler'));

  const audio = read(ENTRY_FILES['audio-archive']);
  assert.ok(audio.includes('createSupabaseAudioArchiveStore(client)'));
  assert.ok(audio.includes('createSarvamRecordingBytesPort'));
  assert.ok(audio.includes('createAudioArchiveHandler'));
  assert.ok(audio.includes('SARVAM_API_KEY (optional'));
  assert.match(audio, /apiKey:\s*typeof sarvamApiKey === 'string' \? sarvamApiKey : ''/);
  // Optional SARVAM_API_KEY must not gate the misconfigured guard.
  const guardBlock = audio.slice(audio.indexOf('if ('), audio.indexOf('} else {'));
  assert.ok(!guardBlock.includes('sarvamApiKey'), 'missing SARVAM_API_KEY is allowed');
});

// ---------------------------------------------------------------------------
// 24. Shared module purity and zero dependencies
// ---------------------------------------------------------------------------

test('24. shared retention/archive modules are pure erasable TS with injected ports only', () => {
  assert.ok(retentionHandlerSource.includes("from './job-cron-auth.ts'"));
  assert.ok(retentionHandlerSource.includes('guardCronRequest(request, cronSecret)'));
  assert.ok(retentionHandlerSource.includes('createDailyMaintenanceHandler'));
  assert.ok(retentionStoreSource.includes("'phase8_daily_maintenance'"));
  assert.ok(retentionStoreSource.includes('{ p_now:'));
  assert.ok(retentionStoreSource.includes('client.rpc('));
  assert.ok(!retentionHandlerSource.includes('.headers.get('));

  assert.ok(handlerSource.includes("from './job-cron-auth.ts'"));
  assert.ok(handlerSource.includes('guardCronRequest(request, cronSecret)'));
  assert.ok(handlerSource.includes('createAudioArchiveHandler'));
  assert.ok(handlerSource.includes('MAX_PENDING_PER_RUN'));
  assert.ok(handlerSource.includes('MAX_RECORDING_BYTES'));
  assert.ok(storeSource.includes("'phase8_audio_archive_state'"));
  assert.ok(storeSource.includes("'phase8_audio_archive_pending'"));
  assert.ok(storeSource.includes("'phase8_audio_archive_evict_candidates'"));
  assert.ok(storeSource.includes("'phase8_audio_archive_clear'"));
  assert.ok(storeSource.includes("'phase8_audio_archive_mark'"));
  assert.ok(storeSource.includes("from('settings')"));
  assert.ok(storeSource.includes("select('sarvam_org_id, sarvam_workspace_id')"));
  assert.ok(storeSource.includes("eq('id', 1)"));
  assert.ok(storeSource.includes("contentType: 'audio/wav'"));
  assert.ok(storeSource.includes('upsert: true'));
  assert.ok(storeSource.includes('AUDIO_ARCHIVE_BUCKET'));
  assert.ok(!storeSource.includes('phase8-weekly-backups'));

  assert.ok(portSource.includes('sarvamStreamRequest'));
  assert.ok(portSource.includes('buildInteractionPath'));
  assert.ok(portSource.includes("from './audio-archive-rules.ts'"));
  assert.ok(portSource.includes('DEFAULT_RECORDING_TIMEOUT_MS = 15000'));
  assert.ok(portSource.includes('/api/analytics/v1/'));
  assert.ok(portSource.includes('/recordings/'));
  assert.ok(!portSource.includes('console.'));

  assert.ok(rulesSource.includes('MAX_RECORDING_BYTES = 25 * 1024 * 1024'));
  assert.ok(rulesSource.includes('createAudioArchiveHandler') === false);

  for (const [file, source] of [
    [RULES_PATH, rulesSource],
    [HANDLER_PATH, handlerSource],
    [PORT_PATH, portSource],
    [RETENTION_HANDLER_PATH, retentionHandlerSource],
  ]) {
    for (const forbidden of [
      'console.',
      'process.env',
      'Deno.',
      'fetch(',
      'npm:',
      "from 'node:",
      'require(',
      'http://',
      'https://',
      '.from(',
      '.rpc(',
      '.insert(',
      '.update(',
      '.delete(',
      '.upsert(',
      'provider_cost',
      'provider_margin',
    ]) {
      assert.ok(!source.includes(forbidden), `${file} must not contain ${forbidden}`);
    }
    assert.ok(!/\benum\s|\bnamespace\s/.test(source), `${file} uses erasable TS only`);
    for (const pattern of FORBIDDEN_SECRET_PATTERNS) {
      assert.ok(!pattern.test(source), `${file} has no secret literal`);
    }
  }

  for (const [file, source] of [
    [STORE_PATH, storeSource],
    [RETENTION_STORE_PATH, retentionStoreSource],
  ]) {
    for (const forbidden of [
      'console.',
      'process.env',
      'Deno.',
      'fetch(',
      'npm:',
      "from 'node:",
      'require(',
      'http://',
      'https://',
      '.insert(',
      '.update(',
      '.delete(',
      '.upsert(',
      'provider_cost',
      'provider_margin',
    ]) {
      assert.ok(!source.includes(forbidden), `${file} must not contain ${forbidden}`);
    }
    assert.ok(!/\benum\s|\bnamespace\s/.test(source), `${file} uses erasable TS only`);
    for (const pattern of FORBIDDEN_SECRET_PATTERNS) {
      assert.ok(!pattern.test(source), `${file} has no secret literal`);
    }
  }

  assert.ok(!handlerSource.includes('.rpc('), 'handler does not call rpc directly');
  assert.ok(!retentionHandlerSource.includes('.rpc('), 'retention handler does not call rpc directly');
  assert.ok(!storeSource.includes('.from(\'calls\')'), 'audio store never reads calls directly');
  assert.ok(!retentionStoreSource.includes('.from('), 'retention store only wraps RPC');
});

test('25. zero new dependencies: package.json keeps the four pinned dependencies', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.deepEqual(Object.keys(pkg.dependencies || {}).sort(), [
    '@supabase/supabase-js',
    'next',
    'react',
    'react-dom',
  ]);
  assert.equal(pkg.dependencies['@supabase/supabase-js'], '2.120.1');
  assert.equal(pkg.dependencies.next, '16.5.3');
  assert.equal(pkg.dependencies.react, '19.3.1');
  assert.equal(pkg.dependencies['react-dom'], '19.3.1');
  assert.equal(pkg.devDependencies, undefined);
});

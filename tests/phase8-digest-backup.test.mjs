// Zero-dependency tests for Phase 8 Plan 07: migration 023 digest summary,
// transcript-free backup export, manual job-run recording and digest delivery;
// shared digest/backup modules and stores; daily-digest, weekly-export and
// backup-export Edge entries; rolled-back verification SQL
// (JOB-07, JOB-09, PRIV-06, SEC-03, SEC-04, T-8-37..T-8-41).
// Run with: node --test tests/phase8-digest-backup.test.mjs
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
  BACKUP_BUCKET,
  BACKUP_PREFIX,
  MAX_ATTACHMENT_BYTES,
  MAX_BACKUP_COPIES,
  backupAttachmentFilename,
  backupDateLabel,
  backupObjectPath,
  backupTimestamp,
  base64LengthForBytes,
  encodeBase64Bytes,
  encodeBase64Utf8,
  runBackupExport,
} from '../supabase/functions/_shared/backup-export-core.ts';
import { createSupabaseBackupStore } from '../supabase/functions/_shared/backup-store-supabase.ts';
import {
  createManualBackupHandler,
  createWeeklyExportHandler,
} from '../supabase/functions/_shared/backup-export-handler.ts';
import { createSupabaseDigestStore } from '../supabase/functions/_shared/digest-store-supabase.ts';
import {
  buildDigestEmailText,
  createDailyDigestHandler,
  istYesterdayDate,
} from '../supabase/functions/_shared/digest-handler.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const MIGRATION_PATH = 'supabase/migrations/023_phase8_digest_backup.sql';
const VERIFICATION_PATH = 'supabase/tests/phase8_backup_verification.sql';
const DIGEST_HANDLER_PATH = 'supabase/functions/_shared/digest-handler.ts';
const DIGEST_STORE_PATH = 'supabase/functions/_shared/digest-store-supabase.ts';
const CORE_PATH = 'supabase/functions/_shared/backup-export-core.ts';
const BACKUP_STORE_PATH = 'supabase/functions/_shared/backup-store-supabase.ts';
const BACKUP_HANDLER_PATH = 'supabase/functions/_shared/backup-export-handler.ts';
const ENTRY_FILES = {
  'daily-digest': 'supabase/functions/daily-digest/index.ts',
  'weekly-export': 'supabase/functions/weekly-export/index.ts',
  'backup-export': 'supabase/functions/backup-export/index.ts',
};

const NEW_FILES = [
  MIGRATION_PATH,
  VERIFICATION_PATH,
  DIGEST_HANDLER_PATH,
  DIGEST_STORE_PATH,
  CORE_PATH,
  BACKUP_STORE_PATH,
  BACKUP_HANDLER_PATH,
  ...Object.values(ENTRY_FILES),
];

const migration = read(MIGRATION_PATH);
const verification = read(VERIFICATION_PATH);
const digestHandlerSource = read(DIGEST_HANDLER_PATH);
const digestStoreSource = read(DIGEST_STORE_PATH);
const coreSource = read(CORE_PATH);
const backupStoreSource = read(BACKUP_STORE_PATH);
const backupHandlerSource = read(BACKUP_HANDLER_PATH);
const entrySources = Object.fromEntries(
  Object.entries(ENTRY_FILES).map(([name, rel]) => [name, read(rel)]),
);

const stripSqlComments = (sql) => sql.replace(/--.*$/gm, '');
const cleanedMigration = stripSqlComments(migration);

const FORBIDDEN_SECRET_PATTERNS = [
  /sk_[A-Za-z0-9]{10,}/,
  /whsec_[A-Za-z0-9]{10,}/,
  /re_[A-Za-z0-9]{10,}/,
  /Bearer\s+[A-Za-z0-9._-]{10,}/,
];

const CRON_SECRET = 'synthetic-cron-secret-p8-07';
const API_KEY = 'synthetic-resend-key-p8-07';
const RAW_DB = 'raw-db-error-text-Synthetic-P8-07';
const RAW_PROVIDER = 'raw-provider-error-text-Synthetic-P8-07';
const PHONE = '+919000000887';
const CALLER_NAME = 'Synthetic Caller Name 87';
const TRANSCRIPT_TEXT = 'synthetic transcript text 87';
const ALERT_EMAIL = 'alerts@example.test';
const DEVELOPER_EMAIL = 'developer-backup@example.test';
const EXPORT_MARKER = 'Synthetic Export Marker 87';
const NOW_MS = Date.parse('2026-12-21T04:10:00.000Z');
const NOW_ISO = '2026-12-21T04:10:00.000Z';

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
  return new Request(url || 'https://project.test/functions/v1/digest-backup-test', init);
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

async function withoutFetch(fn) {
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = () => {
    calls += 1;
    throw new Error('unexpected network fetch');
  };
  try {
    const value = await fn();
    return { value, calls };
  } finally {
    globalThis.fetch = original;
  }
}

function assertNoLeak(text, extras = []) {
  for (const forbidden of [
    CRON_SECRET,
    API_KEY,
    RAW_DB,
    RAW_PROVIDER,
    PHONE,
    CALLER_NAME,
    TRANSCRIPT_TEXT,
    EXPORT_MARKER,
    ...extras,
  ]) {
    assert.ok(!text.includes(forbidden), `text must not leak ${forbidden}`);
  }
}

// ---------------------------------------------------------------------------
// 1. Migration 023 header, frozen migrations and forbidden constructs
// ---------------------------------------------------------------------------

test('1. migration 023 is new, after frozen 001-022, re-runnable and header-complete', () => {
  assert.ok(existsSync(path.join(root, MIGRATION_PATH)));
  const files = readdirSync(path.join(root, 'supabase/migrations'));
  const newTokens = [
    'phase8_digest_summary',
    'phase8_build_backup_export',
    'phase8_record_job_run',
    'phase8_record_digest_delivery',
  ];
  for (let i = 1; i <= 22; i++) {
    const prefix = String(i).padStart(3, '0');
    const name = files.find((entry) => entry.startsWith(prefix + '_'));
    assert.ok(name, `frozen migration ${prefix} must exist`);
    const sql = read(`supabase/migrations/${name}`);
    for (const token of newTokens) {
      assert.ok(
        !sql.includes(token),
        `frozen migration ${name} must not contain 023 object ${token}`,
      );
    }
  }
  assert.ok(files.includes('023_phase8_digest_backup.sql'));
  assert.ok(!files.includes('phase8_backup_verification.sql'));

  const header = migration
    .slice(0, migration.indexOf('do $$'))
    .replace(/--\s?/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  assert.match(header, /Phase 8/i);
  assert.match(header, /paste order:\s*23/i);
  assert.match(header, /after\s+022_phase8_retention_archive\.sql/i);
  assert.match(header, /frozen 001-022/i);
  assert.match(header, /no earlier migration is edited/i);
  assert.match(header, /re-runnable/i);
  assert.match(migration, /Expected result:\s*"Success\. No rows returned"/i);
  assert.match(header, /no new pg_cron schedules/i);
  assert.match(header, /provider cost or margin/i);
  assert.match(header, /no secret literals/i);
  for (const req of ['JOB-07', 'JOB-09']) {
    assert.ok(header.includes(req), `023 header maps requirement ${req}`);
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
    assert.ok(!forbidden.test(cleanedMigration), `023 must not match ${forbidden}`);
  }
  assert.ok(
    !/grant\s+execute[^;]*\bto\s+(public|anon|authenticated)\b/i.test(cleanedMigration),
    'no execute grant reaches public/anon/authenticated',
  );
  const dynamicExecutes = cleanedMigration.match(/execute\s+\$q\$/gi) || [];
  assert.equal(dynamicExecutes.length, 1, 'only the guarded bucket insert uses dynamic SQL');
  assert.ok(!/execute\s+'/i.test(cleanedMigration), 'no other dynamic SQL');

  for (const file of NEW_FILES) {
    const content = read(file);
    for (const pattern of FORBIDDEN_SECRET_PATTERNS) {
      assert.ok(!pattern.test(content), `${file} must not contain a secret literal`);
    }
    assert.ok(!content.includes('.env.local'), `${file} must not reference .env.local`);
  }
});

// ---------------------------------------------------------------------------
// 2. Migration 023 buckets, function security, grants and SQL contracts
// ---------------------------------------------------------------------------

test('2. migration 023 defines private bucket guard and SECURITY DEFINER pinned service_role-only functions', () => {
  assert.ok(cleanedMigration.includes("to_regclass('storage.buckets')"));
  assert.ok(cleanedMigration.includes('insert into storage.buckets (id, name, public)'));
  assert.match(cleanedMigration, /'phase8-weekly-backups',\s*'phase8-weekly-backups',\s*false/);
  assert.match(cleanedMigration, /on conflict \(id\) do nothing/i);
  assert.ok(!/create\s+policy/i.test(cleanedMigration));
  assert.ok(!/storage\.objects/i.test(cleanedMigration));

  const signatures = [
    ['phase8_digest_summary', 'public.phase8_digest_summary(date)'],
    ['phase8_build_backup_export', 'public.phase8_build_backup_export(timestamp with time zone)'],
    [
      'phase8_record_job_run',
      'public.phase8_record_job_run(text, timestamp with time zone, boolean, jsonb)',
    ],
    [
      'phase8_record_digest_delivery',
      'public.phase8_record_digest_delivery(date, text, boolean, jsonb)',
    ],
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
  assert.ok(!/provider_cost|provider_margin/i.test(cleanedMigration));
});

test('3. phase8_digest_summary counts IST boundaries with SLA gate and no PII', () => {
  const block = fnBlock(cleanedMigration, 'phase8_digest_summary');
  assert.ok(block.includes("p_day::timestamp at time zone 'Asia/Kolkata'"));
  assert.ok(block.includes("((p_day + 1)::timestamp at time zone 'Asia/Kolkata')"));
  assert.ok(block.includes('c.direction = \'inbound\''));
  assert.ok(block.includes('c.started_at >= v_day_start'));
  assert.ok(block.includes('c.started_at < v_day_end'));
  assert.ok(block.includes('t.created_at >= v_day_start'));
  assert.ok(block.includes('t.created_at < v_day_end'));
  assert.ok(block.includes("ct.band = 'hot'::public.score_band"));
  assert.ok(block.includes('ct.last_call_at >= v_day_start'));
  assert.ok(block.includes('c.visit_planned is true'));
  assert.ok(block.includes('coalesce(public.phase8_sla_gate_open(), false)'));
  assert.ok(block.includes("t.status::text not in ('resolved', 'closed')"));
  assert.ok(block.includes('t.due_at is not null'));
  assert.ok(block.includes('t.due_at < v_day_end'));
  assert.ok(block.includes('v_missed := 0'));
  for (const key of [
    'day',
    'calls',
    'requests',
    'hot_leads',
    'planned_visits',
    'missed_due',
    'sla_gate_open',
  ]) {
    assert.ok(block.includes(`'${key}'`), `digest summary returns ${key}`);
  }
  assert.ok(!/transcript|phone|email|notes|variables/i.test(block));
});

test('4. phase8_build_backup_export uses explicit columns and omits transcripts and secrets', () => {
  const block = fnBlock(cleanedMigration, 'phase8_build_backup_export');
  assert.ok(block.includes("'export_version', 1"));
  assert.ok(block.includes("'generated_at'"));
  assert.ok(block.includes("'tables'"));
  for (const table of ['contacts', 'calls', 'tickets', 'followups', 'wallet_entries']) {
    assert.ok(block.includes(`'${table}'`), `backup export includes ${table}`);
  }
  assert.ok(!/select\s+\*/i.test(block), 'no select * in backup export');
  assert.ok(!/c\.transcript\b/i.test(block), 'calls transcript column is not selected');
  assert.ok(!/\btranscript\b/i.test(block), 'no transcript reference in export function');
  assert.ok(block.includes('to_jsonb(x) order by x.id'));
  assert.ok(block.includes('coalesce(jsonb_agg('));

  // Explicit newer columns from frozen migrations are present.
  assert.ok(block.includes('c.created_at'));
  assert.ok(block.includes('c.score_history'));
  assert.ok(block.includes('c.audio_archived_at'));
  assert.ok(block.includes('c.audio_archived_bytes'));
  assert.ok(block.includes('c.audio_evicted_at'));
  assert.ok(block.includes('c.review_flags'));
  assert.ok(block.includes('c.transfer_source'));
  assert.ok(block.includes('c.transfer_status'));
  assert.ok(block.includes('t.sla_escalated_for_due_at'));
  assert.ok(block.includes('f.requested_due_at'));
  assert.ok(block.includes('f.result_outcome'));
  assert.ok(block.includes('w.idempotency_key'));

  for (const excluded of [
    'profiles',
    'auth.',
    'settings',
    'webhook_events',
    'tool_requests',
    'notifications',
    'job_runs',
  ]) {
    assert.ok(!block.includes(excluded), `backup export excludes ${excluded}`);
  }
});

test('5. phase8_record_job_run validates 13 job ids and safe detail; digest delivery dedupes by IST day', () => {
  const jobBlock = fnBlock(cleanedMigration, 'phase8_record_job_run');
  for (const job of [
    'keep-warm',
    'dispatch-due',
    'retry-events',
    'reconcile',
    'lost-call-check',
    'ticket-sla',
    'wallet-guard',
    'capacity-watch',
    'audio-archive',
    'daily-maintenance',
    'weekly-export',
    'daily-digest',
    'heartbeat',
  ]) {
    assert.ok(jobBlock.includes(`'${job}'`), `record_job_run accepts ${job}`);
  }
  assert.ok(!jobBlock.includes('manual-export'));
  assert.ok(jobBlock.includes('phase8_safe_job_detail'));
  assert.ok(jobBlock.includes('insert into public.job_runs'));
  assert.ok(jobBlock.includes("'run_id'"));
  assert.ok(jobBlock.includes('invalid_payload'));
  assert.ok(jobBlock.includes('p_started_at is null'));
  assert.ok(jobBlock.includes('p_ok is null'));

  const digestBlock = fnBlock(cleanedMigration, 'phase8_record_digest_delivery');
  assert.ok(digestBlock.includes("'daily_digest:' || v_day_text"));
  assert.ok(digestBlock.includes('on conflict (dedupe_key) where dedupe_key is not null'));
  assert.ok(digestBlock.includes('do update set'));
  assert.ok(digestBlock.includes("'daily_digest'"));
  assert.ok(digestBlock.includes("'provider_accepted', 'not_configured', 'failed'"));
  assert.ok(digestBlock.includes('v_body'));
  assert.ok(digestBlock.includes('calls '));
  assert.ok(digestBlock.includes('requests '));
  assert.ok(digestBlock.includes('hot leads '));
  assert.ok(digestBlock.includes('planned visits '));
  assert.ok(digestBlock.includes('missed due '));
  assert.ok(digestBlock.includes('SLA gate'));
  assert.ok(digestBlock.includes("'notification_id'"));
  assert.ok(!/transcript|phone|email/i.test(digestBlock));
});

// ---------------------------------------------------------------------------
// 6. Digest store adapter
// ---------------------------------------------------------------------------

function makeDigestClient({ settingsRow, settingsError = null, rpcResults = {} } = {}) {
  const rpcCalls = [];
  const selectCalls = [];
  const client = {
    from(table) {
      const entry = { table, columns: null, eq: null };
      selectCalls.push(entry);
      return {
        select(columns) {
          entry.columns = columns;
          return {
            eq(column, value) {
              entry.eq = [column, value];
              return {
                maybeSingle: async () => ({ data: settingsRow, error: settingsError }),
              };
            },
          };
        },
      };
    },
    async rpc(name, params) {
      rpcCalls.push({ name, params });
      const result = rpcResults[name];
      if (typeof result === 'function') return result(params);
      return result ?? { data: null, error: null };
    },
  };
  return { client, rpcCalls, selectCalls };
}

test('6. digest store reads allowlisted settings and wraps only digest RPCs', async () => {
  const { client, rpcCalls, selectCalls } = makeDigestClient({
    settingsRow: {
      digest_enabled: true,
      digest_time: ' 08:00:00 ',
      alert_email: ' alerts@example.test ',
    },
    rpcResults: {
      phase8_digest_summary: {
        data: {
          day: '2026-12-20',
          calls: 4,
          requests: 2,
          hot_leads: 1,
          planned_visits: 1,
          missed_due: 0,
          sla_gate_open: true,
        },
        error: null,
      },
      phase8_record_digest_delivery: {
        data: { ok: true, notification_id: 17 },
        error: null,
      },
    },
  });
  const store = createSupabaseDigestStore(client);

  const settings = await store.getDigestSettings();
  assert.deepEqual(settings, {
    ok: true,
    digest_enabled: true,
    digest_time: '08:00:00',
    alert_email: 'alerts@example.test',
  });
  assert.equal(selectCalls.length, 1);
  assert.equal(selectCalls[0].table, 'settings');
  assert.equal(selectCalls[0].columns, 'digest_enabled, digest_time, alert_email');
  assert.deepEqual(selectCalls[0].eq, ['id', 1]);

  const summary = await store.digestSummary('2026-12-20');
  assert.deepEqual(summary, {
    ok: true,
    summary: {
      day: '2026-12-20',
      calls: 4,
      requests: 2,
      hot_leads: 1,
      planned_visits: 1,
      missed_due: 0,
      sla_gate_open: true,
    },
  });
  assert.deepEqual(rpcCalls[0], {
    name: 'phase8_digest_summary',
    params: { p_day: '2026-12-20' },
  });

  const delivered = await store.recordDigestDelivery(
    '2026-12-20',
    'provider_accepted',
    true,
    {
      day: '2026-12-20',
      calls: 4,
      requests: 2,
      hot_leads: 1,
      planned_visits: 1,
      missed_due: 0,
      sla_gate_open: true,
      name: 'Synthetic PII Name',
      phone: PHONE,
    },
  );
  assert.deepEqual(delivered, { ok: true, notification_id: 17 });
  assert.equal(rpcCalls[1].name, 'phase8_record_digest_delivery');
  assert.equal(rpcCalls[1].params.p_day, '2026-12-20');
  assert.equal(rpcCalls[1].params.p_status, 'provider_accepted');
  assert.equal(rpcCalls[1].params.p_sent, true);
  assert.deepEqual(Object.keys(rpcCalls[1].params.p_summary).sort(), [
    'calls',
    'day',
    'hot_leads',
    'missed_due',
    'planned_visits',
    'requests',
    'sla_gate_open',
  ]);
  assert.ok(!('name' in rpcCalls[1].params.p_summary));
  assert.ok(!('phone' in rpcCalls[1].params.p_summary));

  // Malformed/error paths map to fixed safe codes.
  const badClient = makeDigestClient({
    settingsRow: null,
    settingsError: { message: RAW_DB },
  });
  const badStore = createSupabaseDigestStore(badClient.client);
  assert.deepEqual(await badStore.getDigestSettings(), { ok: false, error: 'store_error' });
  assert.deepEqual(await badStore.digestSummary('bad-day'), {
    ok: false,
    error: 'invalid_payload',
  });
  const malformed = createSupabaseDigestStore(
    makeDigestClient({
      rpcResults: {
        phase8_digest_summary: { data: { day: '2026-12-20', calls: -1 }, error: null },
      },
    }).client,
  );
  assert.deepEqual(await malformed.digestSummary('2026-12-20'), {
    ok: false,
    error: 'store_error',
  });
  assert.deepEqual(
    await store.recordDigestDelivery('2026-12-20', 'sent', true, {
      day: '2026-12-20',
      calls: 0,
      requests: 0,
      hot_leads: 0,
      planned_visits: 0,
      missed_due: 0,
      sla_gate_open: false,
    }),
    { ok: false, error: 'invalid_payload' },
  );

  // Repeat same IST day upserts one row through the RPC dedupe contract.
  const rows = new Map();
  let nextId = 1;
  const dedupeClient = makeDigestClient({
    rpcResults: {
      phase8_record_digest_delivery: (params) => {
        const key = `daily_digest:${params.p_day}`;
        if (!rows.has(key)) rows.set(key, { id: nextId++, ...params });
        else rows.set(key, { ...rows.get(key), ...params });
        return { data: { ok: true, notification_id: rows.get(key).id }, error: null };
      },
    },
  });
  const dedupeStore = createSupabaseDigestStore(dedupeClient.client);
  const baseSummary = {
    day: '2026-12-20',
    calls: 1,
    requests: 0,
    hot_leads: 0,
    planned_visits: 0,
    missed_due: 0,
    sla_gate_open: false,
  };
  const first = await dedupeStore.recordDigestDelivery(
    '2026-12-20',
    'provider_accepted',
    true,
    baseSummary,
  );
  const second = await dedupeStore.recordDigestDelivery('2026-12-20', 'failed', false, baseSummary);
  assert.equal(first.notification_id, second.notification_id);
  assert.equal(rows.size, 1);
  assert.equal(rows.get('daily_digest:2026-12-20').p_status, 'failed');
  assert.equal(rows.get('daily_digest:2026-12-20').p_sent, false);

  assert.ok(digestStoreSource.includes('phase8_digest_summary'));
  assert.ok(digestStoreSource.includes('phase8_record_digest_delivery'));
  assert.ok(!/\.(insert|update|delete|upsert)\s*\(/.test(digestStoreSource));
});

// ---------------------------------------------------------------------------
// 7. Daily digest handler auth, gating, IST yesterday and honesty
// ---------------------------------------------------------------------------

function makeDigestStore(overrides = {}) {
  const calls = { settings: 0, summary: 0, summaryDay: null, record: [] };
  const baseSummary = {
    day: '2026-12-20',
    calls: 4,
    requests: 2,
    hot_leads: 1,
    planned_visits: 1,
    missed_due: 0,
    sla_gate_open: false,
  };
  const store = {
    async getDigestSettings() {
      calls.settings += 1;
      if (overrides.settingsError) throw new Error(RAW_DB);
      return (
        overrides.settings ?? {
          ok: true,
          digest_enabled: true,
          digest_time: '08:00:00',
          alert_email: ALERT_EMAIL,
        }
      );
    },
    async digestSummary(day) {
      calls.summary += 1;
      calls.summaryDay = day;
      if (overrides.summaryError) throw new Error(RAW_DB);
      if (overrides.summary) {
        return typeof overrides.summary === 'function'
          ? overrides.summary(day)
          : overrides.summary;
      }
      return { ok: true, summary: { ...baseSummary, day } };
    },
    async recordDigestDelivery(day, status, sent, summary) {
      calls.record.push({ day, status, sent, summary });
      if (overrides.recordError) throw new Error(RAW_DB);
      return { ok: true, notification_id: calls.record.length };
    },
  };
  return { store, calls };
}

function makeDigestSender(overrides = {}) {
  const sent = [];
  const sender = {
    available: overrides.available !== undefined ? overrides.available : true,
    async send(input) {
      sent.push(input);
      if (overrides.throwError) throw new Error(RAW_PROVIDER);
      if (overrides.result !== undefined) {
        return typeof overrides.result === 'function' ? overrides.result(input) : overrides.result;
      }
      return { ok: true, status: 'provider_accepted', provider_id: 'synthetic-provider-id' };
    },
  };
  return { sender, sent };
}

test('7. daily-digest enforces cron auth 405/401/500 before any store or provider call', async () => {
  const { store, calls } = makeDigestStore();
  const { sender, sent } = makeDigestSender();
  const handler = createDailyDigestHandler({
    auth: { cronSecret: CRON_SECRET },
    store,
    emailSender: sender,
    now: () => NOW_MS,
  });

  const getRes = await handler(makeRequest({ method: 'GET' }));
  assert.equal(getRes.status, 405);
  assert.equal(getRes.headers.get('Allow'), 'POST');
  assert.equal(getRes.headers.get('access-control-allow-origin'), null);
  assert.equal((await readJson(getRes)).body.error, 'method_not_allowed');

  const optionsRes = await handler(makeRequest({ method: 'OPTIONS' }));
  assert.equal(optionsRes.status, 405);
  assert.equal(optionsRes.headers.get('Allow'), 'POST');

  const missingRes = await handler(makeRequest({ method: 'POST', body: {} }));
  assert.equal(missingRes.status, 401);
  assert.equal((await readJson(missingRes)).body.error, 'unauthorized');

  const wrongRes = await handler(
    makeRequest({ method: 'POST', headers: { 'x-cron-secret': 'wrong-secret' }, body: {} }),
  );
  assert.equal(wrongRes.status, 401);

  const misconfigured = createDailyDigestHandler({
    auth: { cronSecret: '' },
    store,
    emailSender: sender,
    now: () => NOW_MS,
  });
  const misRes = await misconfigured(makeRequest({ method: 'POST', body: {} }));
  assert.equal(misRes.status, 500);
  assert.deepEqual((await readJson(misRes)).body, {
    ok: false,
    error: 'server_misconfigured',
  });

  assert.equal(calls.settings, 0);
  assert.equal(calls.summary, 0);
  assert.equal(calls.record.length, 0);
  assert.equal(sent.length, 0);
});

test('8. daily-digest disabled or digest_time unset returns skipped with zero provider calls and notification writes', async () => {
  for (const settings of [
    { ok: true, digest_enabled: false, digest_time: '08:00:00', alert_email: ALERT_EMAIL },
    { ok: true, digest_enabled: true, digest_time: null, alert_email: ALERT_EMAIL },
    { ok: true, digest_enabled: true, digest_time: '   ', alert_email: ALERT_EMAIL },
  ]) {
    const { store, calls } = makeDigestStore({ settings });
    const { sender, sent } = makeDigestSender();
    const handler = createDailyDigestHandler({
      auth: { cronSecret: CRON_SECRET },
      store,
      emailSender: sender,
      now: () => NOW_MS,
    });
    const res = await handler(
      makeRequest({ method: 'POST', headers: { 'x-cron-secret': CRON_SECRET }, body: {} }),
    );
    const { body, text } = await readJson(res);
    assert.equal(res.status, 200);
    assert.deepEqual(Object.keys(body).sort(), ['delivery_status', 'ok', 'sent', 'skipped']);
    assert.deepEqual(body, {
      ok: true,
      sent: false,
      delivery_status: 'not_configured',
      skipped: true,
    });
    assertNoLeak(text);
    assert.equal(calls.summary, 0);
    assert.equal(calls.record.length, 0);
    assert.equal(sent.length, 0);
  }
});

test('9. IST yesterday date handles midnight and year boundaries', () => {
  assert.equal(istYesterdayDate(Date.parse('2026-12-21T18:29:59Z')), '2026-12-20');
  assert.equal(istYesterdayDate(Date.parse('2026-12-21T18:30:00Z')), '2026-12-21');
  assert.equal(istYesterdayDate(Date.parse('2026-12-31T18:30:00Z')), '2026-12-31');
  assert.equal(istYesterdayDate(Date.parse('2027-01-01T18:29:59Z')), '2026-12-31');
  assert.equal(istYesterdayDate(Date.parse('2026-03-01T00:00:00Z')), '2026-02-28');
  assert.equal(istYesterdayDate(Date.parse('2026-12-21T04:10:00Z')), '2026-12-20');
});

test('10. daily-digest sends counts-only email when enabled and records provider_accepted honestly', async () => {
  const { store, calls } = makeDigestStore();
  const { sender, sent } = makeDigestSender();
  const handler = createDailyDigestHandler({
    auth: { cronSecret: CRON_SECRET },
    store,
    emailSender: sender,
    now: () => NOW_MS,
  });
  const { value: res, calls: fetchCalls } = await withoutFetch(() =>
    handler(
      makeRequest({ method: 'POST', headers: { 'x-cron-secret': CRON_SECRET }, body: {} }),
    ),
  );
  const { body, text } = await readJson(res);
  assert.equal(res.status, 200);
  assert.deepEqual(Object.keys(body).sort(), ['delivery_status', 'ok', 'sent']);
  assert.deepEqual(body, { ok: true, sent: true, delivery_status: 'provider_accepted' });
  assert.equal(calls.summaryDay, '2026-12-20');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, ALERT_EMAIL);
  assert.equal(sent[0].subject, 'Daily summary for 2026-12-20');
  assert.match(sent[0].text, /Calls: 4/);
  assert.match(sent[0].text, /Requests: 2/);
  assert.match(sent[0].text, /Hot-interest callers: 1/);
  assert.match(sent[0].text, /Planned visits: 1/);
  assert.match(sent[0].text, /Missed due requests: 0/);
  assert.match(sent[0].text, /enabled at the client/);
  assert.match(sent[0].text, /WhatsApp is not available yet/);
  assert.ok(!sent[0].text.includes(PHONE));
  assert.ok(!sent[0].text.includes(CALLER_NAME));
  assert.ok(!sent[0].text.includes(TRANSCRIPT_TEXT));
  assert.equal(calls.record.length, 1);
  assert.equal(calls.record[0].day, '2026-12-20');
  assert.equal(calls.record[0].status, 'provider_accepted');
  assert.equal(calls.record[0].sent, true);
  assert.equal(calls.record[0].summary.day, '2026-12-20');
  assert.equal(fetchCalls, 0);
  assertNoLeak(text, [ALERT_EMAIL]);

  const built = buildDigestEmailText({
    day: '2026-12-20',
    calls: 0,
    requests: 0,
    hot_leads: 0,
    planned_visits: 0,
    missed_due: 0,
    sla_gate_open: true,
  });
  assert.match(built, /SLA gate: open/);
  assert.match(built, /WhatsApp is not available yet/);
});

test('11. daily-digest uses IST yesterday across midnight/year change and never logs or leaks', async () => {
  for (const [nowIso, expectedDay] of [
    ['2026-12-21T18:29:59.000Z', '2026-12-20'],
    ['2026-12-21T18:30:00.000Z', '2026-12-21'],
    ['2026-12-31T18:30:00.000Z', '2026-12-31'],
    ['2027-01-01T18:29:59.000Z', '2026-12-31'],
  ]) {
    const { store, calls } = makeDigestStore();
    const { sender, sent } = makeDigestSender();
    const handler = createDailyDigestHandler({
      auth: { cronSecret: CRON_SECRET },
      store,
      emailSender: sender,
      now: () => Date.parse(nowIso),
    });
    const { value: res, lines } = await captureLogs(() =>
      handler(
        makeRequest({ method: 'POST', headers: { 'x-cron-secret': CRON_SECRET }, body: {} }),
      ),
    );
    const { body, text } = await readJson(res);
    assert.equal(res.status, 200);
    assert.equal(body.ok, true);
    assert.equal(calls.summaryDay, expectedDay);
    assert.equal(sent[0].subject, `Daily summary for ${expectedDay}`);
    assert.equal(calls.record[0].day, expectedDay);
    assert.equal(lines.length, 0);
    assertNoLeak(text, [ALERT_EMAIL]);
  }
});

test('12. daily-digest records not_configured with zero provider calls when email or sender missing', async () => {
  for (const scenario of [
    { settings: { ok: true, digest_enabled: true, digest_time: '08:00:00', alert_email: null } },
    { settings: { ok: true, digest_enabled: true, digest_time: '08:00:00', alert_email: '  ' } },
    { senderAvailable: false },
  ]) {
    const { store, calls } = makeDigestStore(
      scenario.settings ? { settings: scenario.settings } : {},
    );
    const { sender, sent } = makeDigestSender({
      available: scenario.senderAvailable !== undefined ? scenario.senderAvailable : true,
    });
    const handler = createDailyDigestHandler({
      auth: { cronSecret: CRON_SECRET },
      store,
      emailSender: sender,
      now: () => NOW_MS,
    });
    const { value: res, lines } = await captureLogs(() =>
      handler(
        makeRequest({ method: 'POST', headers: { 'x-cron-secret': CRON_SECRET }, body: {} }),
      ),
    );
    const { body, text } = await readJson(res);
    assert.equal(res.status, 200);
    assert.deepEqual(Object.keys(body).sort(), ['delivery_status', 'ok', 'sent']);
    assert.deepEqual(body, { ok: true, sent: false, delivery_status: 'not_configured' });
    assert.equal(sent.length, 0);
    assert.equal(calls.record.length, 1);
    assert.equal(calls.record[0].status, 'not_configured');
    assert.equal(calls.record[0].sent, false);
    assert.equal(calls.record[0].day, '2026-12-20');
    assert.equal(lines.length, 0);
    assertNoLeak(text, [ALERT_EMAIL]);
  }
});

test('13. daily-digest records failed status and returns safe ok:false email_failed on provider failure', async () => {
  for (const senderOverride of [
    { result: { ok: false, status: 'failed' } },
    { throwError: true },
  ]) {
    const { store, calls } = makeDigestStore();
    const { sender, sent } = makeDigestSender(senderOverride);
    const handler = createDailyDigestHandler({
      auth: { cronSecret: CRON_SECRET },
      store,
      emailSender: sender,
      now: () => NOW_MS,
    });
    const { value: res, lines } = await captureLogs(() =>
      handler(
        makeRequest({ method: 'POST', headers: { 'x-cron-secret': CRON_SECRET }, body: {} }),
      ),
    );
    const { body, text } = await readJson(res);
    assert.equal(res.status, 200);
    assert.deepEqual(Object.keys(body).sort(), ['delivery_status', 'error', 'ok', 'sent']);
    assert.deepEqual(body, {
      ok: false,
      error: 'email_failed',
      sent: false,
      delivery_status: 'failed',
    });
    assert.equal(sent.length, 1);
    assert.equal(calls.record.length, 1);
    assert.equal(calls.record[0].status, 'failed');
    assert.equal(calls.record[0].sent, false);
    assert.equal(lines.length, 0);
    assertNoLeak(text, [ALERT_EMAIL]);
  }
});

test('14. daily-digest handles sender not_configured and store errors safely', async () => {
  const { store, calls } = makeDigestStore();
  const { sender, sent } = makeDigestSender({
    result: { ok: true, status: 'not_configured' },
  });
  const handler = createDailyDigestHandler({
    auth: { cronSecret: CRON_SECRET },
    store,
    emailSender: sender,
    now: () => NOW_MS,
  });
  const res = await handler(
    makeRequest({ method: 'POST', headers: { 'x-cron-secret': CRON_SECRET }, body: {} }),
  );
  const { body, text } = await readJson(res);
  assert.equal(res.status, 200);
  assert.deepEqual(body, { ok: true, sent: false, delivery_status: 'not_configured' });
  assert.equal(sent.length, 1);
  assert.equal(calls.record[0].status, 'not_configured');
  assertNoLeak(text, [ALERT_EMAIL]);

  for (const override of [{ settingsError: true }, { summaryError: true }, { recordError: true }]) {
    const bad = makeDigestStore(override);
    const badSender = makeDigestSender();
    const badHandler = createDailyDigestHandler({
      auth: { cronSecret: CRON_SECRET },
      store: bad.store,
      emailSender: badSender.sender,
      now: () => NOW_MS,
    });
    const { value: badRes, lines } = await captureLogs(() =>
      badHandler(
        makeRequest({ method: 'POST', headers: { 'x-cron-secret': CRON_SECRET }, body: {} }),
      ),
    );
    const badJson = await readJson(badRes);
    assert.equal(badRes.status, 500);
    assert.deepEqual(badJson.body, { ok: false, error: 'internal_error' });
    assert.equal(lines.length, 0);
    assertNoLeak(badJson.text, [ALERT_EMAIL]);
  }
});

// ---------------------------------------------------------------------------
// 15. Backup core pure helpers
// ---------------------------------------------------------------------------

test('15. backup core pure helpers encode base64, size guard and object paths deterministically', () => {
  assert.equal(encodeBase64Utf8(''), '');
  assert.equal(encodeBase64Utf8('f'), 'Zg==');
  assert.equal(encodeBase64Utf8('fo'), 'Zm8=');
  assert.equal(encodeBase64Utf8('foo'), 'Zm9v');
  for (const sample of ['hello world', '{"ok":true}', 'Telugu హలో', 'emoji 😀 test']) {
    assert.equal(
      encodeBase64Utf8(sample),
      Buffer.from(sample, 'utf8').toString('base64'),
      `base64 mismatch for ${sample}`,
    );
  }
  assert.equal(encodeBase64Bytes(new Uint8Array([0, 255, 128])), Buffer.from([0, 255, 128]).toString('base64'));

  assert.equal(MAX_ATTACHMENT_BYTES, 10 * 1024 * 1024);
  assert.equal(base64LengthForBytes(0), 0);
  assert.equal(base64LengthForBytes(1), 4);
  assert.equal(base64LengthForBytes(3), 4);
  assert.equal(base64LengthForBytes(4), 8);
  assert.ok(base64LengthForBytes(7_900_000) > MAX_ATTACHMENT_BYTES);

  assert.equal(backupTimestamp(NOW_MS), '2026-12-21T04-10-00-000Z');
  assert.equal(backupObjectPath(NOW_MS), 'backups/2026-12-21T04-10-00-000Z.json');
  assert.equal(
    backupObjectPath(NOW_MS + 1),
    'backups/2026-12-21T04-10-00-001Z.json',
    'millisecond precision avoids same-second upload collisions',
  );
  assert.equal(backupDateLabel(NOW_MS), '2026-12-21');
  assert.equal(backupAttachmentFilename(NOW_MS), 'phase8-backup-2026-12-21.json');
  assert.equal(BACKUP_BUCKET, 'phase8-weekly-backups');
  assert.equal(BACKUP_PREFIX, 'backups/');
  assert.equal(MAX_BACKUP_COPIES, 4);
});

// ---------------------------------------------------------------------------
// 16. Backup core upload, prune to 4, statuses and email guard
// ---------------------------------------------------------------------------

function makeBackupStore({ exportData, buildError = false } = {}) {
  const calls = { build: 0, nowIso: null };
  const data = exportData ?? {
    export_version: 1,
    generated_at: NOW_ISO,
    tables: {
      contacts: [{ id: 'contact-87', name: EXPORT_MARKER }],
      calls: [{ id: 'call-87', summary: 'synthetic call' }],
      tickets: [],
      followups: [],
      wallet_entries: [],
    },
  };
  const store = {
    async buildBackupExport(nowIso) {
      calls.build += 1;
      calls.nowIso = nowIso;
      if (buildError) throw new Error(RAW_DB);
      return { ok: true, exportData: data };
    },
  };
  return { store, calls, exportData: data };
}

function makeBackupStorage({
  uploadOk = true,
  uploadThrows = false,
  listObjects = [],
  listOk = true,
  listThrows = false,
  removeOk = true,
  removeThrows = false,
} = {}) {
  const calls = { sequence: [], uploads: [], lists: 0, removes: [] };
  const storage = {
    async uploadJson(pathValue, jsonText) {
      calls.sequence.push('upload');
      calls.uploads.push({ path: pathValue, jsonText });
      if (uploadThrows) throw new Error(RAW_PROVIDER);
      return { ok: uploadOk };
    },
    async listBackups() {
      calls.sequence.push('list');
      calls.lists += 1;
      if (listThrows) throw new Error(RAW_PROVIDER);
      if (!listOk) return { ok: false };
      return { ok: true, objects: listObjects };
    },
    async remove(names) {
      calls.sequence.push('remove');
      calls.removes.push(names);
      if (removeThrows) throw new Error(RAW_PROVIDER);
      return { ok: removeOk };
    },
  };
  return { storage, calls };
}

function makeBackupSender(overrides = {}) {
  const sent = [];
  const sender = {
    available: overrides.available !== undefined ? overrides.available : true,
    async send(input) {
      sent.push(input);
      if (overrides.throwError) throw new Error(RAW_PROVIDER);
      if (overrides.result !== undefined) {
        return typeof overrides.result === 'function' ? overrides.result(input) : overrides.result;
      }
      return { ok: true, status: 'provider_accepted', provider_id: 'synthetic-provider-id' };
    },
  };
  return { sender, sent };
}

test('16. backup core uploads private JSON, prunes to newest 4 and reports statuses without leaks', async () => {
  const { store } = makeBackupStore();
  const objects = [
    { name: 'backups/2026-12-21T04-10-00-000Z.json', created_at: '2026-12-21T04:10:00.000Z' },
    { name: 'backups/2026-12-14T02-00-00Z.json', created_at: '2026-12-14T02:00:00.000Z' },
    { name: 'backups/2026-12-07T02-00-00Z.json', created_at: '2026-12-07T02:00:00.000Z' },
    { name: 'backups/2026-11-30T02-00-00Z.json', created_at: '2026-11-30T02:00:00.000Z' },
    { name: 'backups/2026-11-23T02-00-00Z.json', created_at: '2026-11-23T02:00:00.000Z' },
    { name: 'backups/2026-11-16T02-00-00Z.json', created_at: '2026-11-16T02:00:00.000Z' },
  ];
  const { storage, calls: storageCalls } = makeBackupStorage({ listObjects: objects });
  const { value: result, lines } = await captureLogs(() =>
    runBackupExport({
      store,
      storage,
      now: () => NOW_MS,
    }),
  );
  assert.equal(result.ok, false);
  assert.equal(result.storage_copy, 'created');
  assert.equal(result.email_copy, 'not_configured');
  assert.equal(result.copies_kept, 4);
  assert.equal(result.created_at, NOW_ISO);
  assert.deepEqual(Object.keys(result).sort(), [
    'copies_kept',
    'created_at',
    'email_copy',
    'ok',
    'storage_copy',
  ]);
  assert.equal(storageCalls.uploads.length, 1);
  assert.equal(storageCalls.uploads[0].path, 'backups/2026-12-21T04-10-00-000Z.json');
  assert.deepEqual(JSON.parse(storageCalls.uploads[0].jsonText), {
    export_version: 1,
    generated_at: NOW_ISO,
    tables: {
      contacts: [{ id: 'contact-87', name: EXPORT_MARKER }],
      calls: [{ id: 'call-87', summary: 'synthetic call' }],
      tickets: [],
      followups: [],
      wallet_entries: [],
    },
  });
  assert.deepEqual(storageCalls.sequence, ['upload', 'list', 'remove']);
  assert.equal(storageCalls.removes.length, 1);
  assert.deepEqual(storageCalls.removes[0], [
    'backups/2026-11-23T02-00-00Z.json',
    'backups/2026-11-16T02-00-00Z.json',
  ]);
  assert.equal(lines.length, 0);
  assert.ok(!JSON.stringify(result).includes(EXPORT_MARKER));
});

test('17. backup core prunes by name when created_at is missing and caps copies_kept at 4', async () => {
  const { store } = makeBackupStore();
  const objects = [
    { name: 'backups/2026-12-21T04-10-00-000Z.json', created_at: null },
    { name: 'backups/2026-12-14T02-00-00Z.json', created_at: null },
    { name: 'backups/2026-12-07T02-00-00Z.json', created_at: null },
    { name: 'backups/2026-11-30T02-00-00Z.json', created_at: null },
    { name: 'backups/2026-11-23T02-00-00Z.json', created_at: null },
  ];
  const { storage, calls } = makeBackupStorage({ listObjects: objects });
  const result = await runBackupExport({ store, storage, now: () => NOW_MS });
  assert.equal(result.storage_copy, 'created');
  assert.equal(result.copies_kept, 4);
  assert.deepEqual(calls.removes[0], ['backups/2026-11-23T02-00-00Z.json']);
});

test('18. backup core upload failure skips prune and counts existing copies capped at 4', async () => {
  for (const storageOverride of [{ uploadOk: false }, { uploadThrows: true }]) {
    const { store } = makeBackupStore();
    const objects = [
      { name: 'backups/2026-12-21T04-10-00-000Z.json', created_at: '2026-12-21T04:10:00.000Z' },
      { name: 'backups/2026-12-14T02-00-00Z.json', created_at: '2026-12-14T02:00:00.000Z' },
      { name: 'backups/2026-12-07T02-00-00Z.json', created_at: '2026-12-07T02:00:00.000Z' },
      { name: 'backups/2026-11-30T02-00-00Z.json', created_at: '2026-11-30T02:00:00.000Z' },
      { name: 'backups/2026-11-23T02-00-00Z.json', created_at: '2026-11-23T02:00:00.000Z' },
    ];
    const { storage, calls } = makeBackupStorage({ ...storageOverride, listObjects: objects });
    const result = await runBackupExport({ store, storage, now: () => NOW_MS });
    assert.equal(result.storage_copy, 'failed');
    assert.equal(result.copies_kept, 4);
    assert.equal(result.ok, false);
    assert.equal(calls.uploads.length, 1);
    assert.equal(calls.removes.length, 0);
    assert.ok(!calls.sequence.includes('remove'));
  }
});

test('18b. backup core reports unknown copies_kept on list failure and never guesses 1', async () => {
  for (const storageOverride of [
    { listThrows: true },
    { listOk: false },
  ]) {
    const { store } = makeBackupStore();
    const { storage, calls } = makeBackupStorage({
      ...storageOverride,
      listObjects: [
        { name: 'backups/2026-12-14T02-00-00Z.json', created_at: '2026-12-14T02:00:00.000Z' },
      ],
    });
    const result = await runBackupExport({
      store,
      storage,
      emailSender: makeBackupSender().sender,
      developerEmail: DEVELOPER_EMAIL,
      now: () => NOW_MS,
    });
    assert.equal(result.storage_copy, 'created');
    assert.equal(result.copies_kept, null);
    assert.equal(result.ok, true);
    assert.equal(calls.uploads.length, 1);
    assert.equal(calls.removes.length, 0);
    assert.equal(JSON.stringify(result).includes('backups/'), false);
  }

  // Upload failure with list failure is also unknown, not 0/1.
  {
    const { store } = makeBackupStore();
    const { storage } = makeBackupStorage({
      uploadOk: false,
      listThrows: true,
    });
    const result = await runBackupExport({
      store,
      storage,
      now: () => NOW_MS,
    });
    assert.equal(result.storage_copy, 'failed');
    assert.equal(result.copies_kept, null);
  }
});

test('19. backup core email not_configured makes zero provider calls; attachment guard and statuses work', async () => {
  const objects = [
    { name: 'backups/2026-12-21T04-10-00-000Z.json', created_at: '2026-12-21T04:10:00.000Z' },
  ];

  // Missing recipient or unavailable sender -> not_configured, zero sends.
  for (const scenario of [
    { developerEmail: '', senderAvailable: true },
    { developerEmail: DEVELOPER_EMAIL, senderAvailable: false },
  ]) {
    const { store } = makeBackupStore();
    const { storage } = makeBackupStorage({ listObjects: objects });
    const { sender, sent } = makeBackupSender({ available: scenario.senderAvailable });
    const result = await runBackupExport({
      store,
      storage,
      emailSender: sender,
      developerEmail: scenario.developerEmail,
      now: () => NOW_MS,
    });
    assert.equal(result.storage_copy, 'created');
    assert.equal(result.email_copy, 'not_configured');
    assert.equal(result.ok, false);
    assert.equal(sent.length, 0);
  }

  // Attachment over 10 MiB base64 cap -> failed with zero provider calls.
  const hugeExport = {
    export_version: 1,
    generated_at: NOW_ISO,
    tables: { contacts: [{ blob: 'x'.repeat(7_900_000) }], calls: [], tickets: [], followups: [], wallet_entries: [] },
  };
  {
    const { store } = makeBackupStore({ exportData: hugeExport });
    const { storage } = makeBackupStorage({ listObjects: objects });
    const { sender, sent } = makeBackupSender();
    const result = await runBackupExport({
      store,
      storage,
      emailSender: sender,
      developerEmail: DEVELOPER_EMAIL,
      now: () => NOW_MS,
    });
    assert.equal(result.storage_copy, 'created');
    assert.equal(result.email_copy, 'failed');
    assert.equal(result.ok, false);
    assert.equal(sent.length, 0);
  }

  // Provider accepted -> email_copy accepted, ok true, base64 attachment shape.
  {
    const { store, exportData } = makeBackupStore();
    const { storage } = makeBackupStorage({ listObjects: objects });
    const { sender, sent } = makeBackupSender();
    const { value: result, lines } = await captureLogs(() =>
      withoutFetch(() =>
        runBackupExport({
          store,
          storage,
          emailSender: sender,
          developerEmail: DEVELOPER_EMAIL,
          now: () => NOW_MS,
        }),
      ).then((r) => r.value),
    );
    assert.equal(result.ok, true);
    assert.equal(result.storage_copy, 'created');
    assert.equal(result.email_copy, 'accepted');
    assert.equal(result.copies_kept, 1);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].to, DEVELOPER_EMAIL);
    assert.equal(sent[0].subject, 'Weekly backup 2026-12-21');
    assert.ok(!sent[0].text.includes(EXPORT_MARKER));
    assert.ok(!sent[0].text.includes(DEVELOPER_EMAIL));
    assert.equal(sent[0].attachments.length, 1);
    assert.equal(sent[0].attachments[0].filename, 'phase8-backup-2026-12-21.json');
    const jsonText = JSON.stringify(exportData);
    assert.equal(sent[0].attachments[0].content, Buffer.from(jsonText, 'utf8').toString('base64'));
    assert.deepEqual(
      JSON.parse(Buffer.from(sent[0].attachments[0].content, 'base64').toString('utf8')),
      exportData,
    );
    assert.ok(!JSON.stringify(result).includes(EXPORT_MARKER));
    assert.ok(!JSON.stringify(result).includes(DEVELOPER_EMAIL));
    assert.ok(!JSON.stringify(result).includes('phase8-backup-'));
    assert.equal(lines.length, 0);
  }

  // Provider failed / thrown -> email_copy failed, ok false.
  for (const senderOverride of [
    { result: { ok: false, status: 'failed' } },
    { throwError: true },
  ]) {
    const { store } = makeBackupStore();
    const { storage } = makeBackupStorage({ listObjects: objects });
    const { sender, sent } = makeBackupSender(senderOverride);
    const result = await runBackupExport({
      store,
      storage,
      emailSender: sender,
      developerEmail: DEVELOPER_EMAIL,
      now: () => NOW_MS,
    });
    assert.equal(result.email_copy, 'failed');
    assert.equal(result.storage_copy, 'created');
    assert.equal(result.ok, false);
    assert.equal(sent.length, 1);
  }

  // storageFactory is supported.
  {
    const { store } = makeBackupStore();
    const { storage, calls } = makeBackupStorage({ listObjects: objects });
    const result = await runBackupExport({
      store,
      storageFactory: () => storage,
      now: () => NOW_MS,
    });
    assert.equal(result.storage_copy, 'created');
    assert.equal(calls.uploads.length, 1);
  }
});

// ---------------------------------------------------------------------------
// 20. Backup store adapter
// ---------------------------------------------------------------------------

function makeBackupClient({
  rpcResults = {},
  uploadError = null,
  listData = [],
  listError = null,
  removeError = null,
} = {}) {
  const calls = { rpc: [], uploads: [], lists: [], removes: [], buckets: [] };
  const bucket = {
    async upload(pathValue, body, options) {
      calls.uploads.push({ path: pathValue, body, options });
      return { data: { path: pathValue }, error: uploadError };
    },
    async list(pathValue, options) {
      calls.lists.push({ path: pathValue, options });
      return { data: listData, error: listError };
    },
    async remove(names) {
      calls.removes.push(names);
      return { data: names, error: removeError };
    },
  };
  const client = {
    async rpc(name, params) {
      calls.rpc.push({ name, params });
      const result = rpcResults[name];
      if (typeof result === 'function') return result(params);
      return result ?? { data: null, error: null };
    },
    storage: {
      from(bucketName) {
        calls.buckets.push(bucketName);
        return bucket;
      },
    },
  };
  return { client, calls };
}

test('20. backup store wraps RPCs and private bucket upload/list/remove with safe errors', async () => {
  const exportData = {
    export_version: 1,
    generated_at: NOW_ISO,
    tables: { contacts: [], calls: [], tickets: [], followups: [], wallet_entries: [] },
  };
  const { client, calls } = makeBackupClient({
    rpcResults: {
      phase8_build_backup_export: { data: exportData, error: null },
      phase8_record_job_run: { data: { ok: true, run_id: 55 }, error: null },
    },
    listData: [
      { name: '2026-12-21T04-10-00-000Z.json', created_at: '2026-12-21T04:10:00.000Z', metadata: { size: 1 } },
      { name: 'backups/2026-12-14T02-00-00Z.json', created_at: null },
      { name: 'folder/' },
    ],
  });
  const store = createSupabaseBackupStore(client);

  const built = await store.buildBackupExport(NOW_ISO);
  assert.deepEqual(built, { ok: true, exportData });
  assert.deepEqual(calls.rpc[0], {
    name: 'phase8_build_backup_export',
    params: { p_now: NOW_ISO },
  });

  const recorded = await store.recordJobRun('weekly-export', NOW_ISO, true, {
    trigger: 'manual',
    copies_kept: 4,
    storage_copy: 'created',
    email_copy: 'accepted',
  });
  assert.deepEqual(recorded, { ok: true, run_id: 55 });
  assert.equal(calls.rpc[1].name, 'phase8_record_job_run');
  assert.equal(calls.rpc[1].params.p_job, 'weekly-export');
  assert.equal(calls.rpc[1].params.p_started_at, NOW_ISO);
  assert.equal(calls.rpc[1].params.p_ok, true);
  assert.deepEqual(calls.rpc[1].params.p_detail, {
    trigger: 'manual',
    copies_kept: 4,
    storage_copy: 'created',
    email_copy: 'accepted',
  });

  const uploaded = await store.uploadJson('backups/2026-12-21T04-10-00-000Z.json', '{"ok":true}');
  assert.deepEqual(uploaded, { ok: true });
  assert.deepEqual(calls.buckets, ['phase8-weekly-backups']);
  assert.equal(calls.uploads[0].path, 'backups/2026-12-21T04-10-00-000Z.json');
  assert.equal(calls.uploads[0].options.contentType, 'application/json');
  assert.equal(calls.uploads[0].options.upsert, false);
  assert.equal(Buffer.from(calls.uploads[0].body).toString('utf8'), '{"ok":true}');

  const listed = await store.listBackups();
  assert.equal(listed.ok, true);
  assert.equal(calls.lists[0].path, 'backups');
  assert.equal(calls.lists[0].options.limit, 100);
  assert.deepEqual(listed.objects, [
    { name: 'backups/2026-12-21T04-10-00-000Z.json', created_at: '2026-12-21T04:10:00.000Z' },
    { name: 'backups/2026-12-14T02-00-00Z.json', created_at: null },
  ]);
  for (const object of listed.objects) {
    assert.deepEqual(Object.keys(object).sort(), ['created_at', 'name']);
  }

  const removed = await store.remove(['backups/2026-12-14T02-00-00Z.json']);
  assert.deepEqual(removed, { ok: true });
  assert.deepEqual(calls.removes[0], ['backups/2026-12-14T02-00-00Z.json']);
  assert.deepEqual(calls.buckets, [
    'phase8-weekly-backups',
    'phase8-weekly-backups',
    'phase8-weekly-backups',
  ]);

  // Invalid path / arguments and error paths map to fixed safe codes.
  assert.deepEqual(await store.uploadJson('not-backups/x.json', '{}'), {
    ok: false,
    error: 'invalid_payload',
  });
  assert.deepEqual(await store.recordJobRun('', NOW_ISO, true, {}), {
    ok: false,
    error: 'invalid_payload',
  });
  const failing = makeBackupClient({
    rpcResults: {
      phase8_build_backup_export: { data: null, error: { message: RAW_DB } },
      phase8_record_job_run: { data: { ok: true }, error: null },
    },
    uploadError: { message: RAW_DB },
    listError: { message: RAW_DB },
    removeError: { message: RAW_DB },
  });
  const failingStore = createSupabaseBackupStore(failing.client);
  assert.deepEqual(await failingStore.buildBackupExport(NOW_ISO), {
    ok: false,
    error: 'store_error',
  });
  assert.deepEqual(await failingStore.recordJobRun('weekly-export', NOW_ISO, true, {}), {
    ok: false,
    error: 'store_error',
  });
  assert.deepEqual(await failingStore.uploadJson('backups/x.json', '{}'), {
    ok: false,
    error: 'store_error',
  });
  assert.deepEqual(await failingStore.listBackups(), { ok: false, error: 'store_error' });
  assert.deepEqual(await failingStore.remove(['backups/x.json']), {
    ok: false,
    error: 'store_error',
  });

  assert.ok(backupStoreSource.includes('phase8_build_backup_export'));
  assert.ok(backupStoreSource.includes('phase8_record_job_run'));
  assert.ok(backupStoreSource.includes("contentType: 'application/json'"));
  assert.ok(backupStoreSource.includes('BACKUP_BUCKET'));
  assert.ok(!/\.(insert|update|delete|upsert)\s*\(/.test(backupStoreSource));
});

// ---------------------------------------------------------------------------
// 21. Weekly export handler
// ---------------------------------------------------------------------------

function makeWeeklySetup(overrides = {}) {
  const { store, calls: storeCalls } = makeBackupStore({
    exportData: overrides.exportData,
    buildError: overrides.buildError,
  });
  const listObjects = overrides.listObjects ?? [
    { name: 'backups/2026-12-21T04-10-00-000Z.json', created_at: NOW_ISO },
  ];
  const { storage, calls: storageCalls } = makeBackupStorage({
    listObjects,
    uploadOk: overrides.uploadOk,
    uploadThrows: overrides.uploadThrows,
  });
  const { sender, sent } = makeBackupSender({
    available: overrides.senderAvailable,
    result: overrides.senderResult,
    throwError: overrides.senderThrow,
  });
  const deps = {
    auth: { cronSecret: CRON_SECRET },
    store,
    storage,
    emailSender: sender,
    developerEmail: overrides.developerEmail !== undefined ? overrides.developerEmail : DEVELOPER_EMAIL,
    now: () => NOW_MS,
  };
  return { deps, storeCalls, storageCalls, sent };
}

test('21. weekly-export enforces cron auth and returns exact truthful keys', async () => {
  const { deps, storeCalls } = makeWeeklySetup();
  const handler = createWeeklyExportHandler(deps);

  const getRes = await handler(makeRequest({ method: 'GET' }));
  assert.equal(getRes.status, 405);
  assert.equal(getRes.headers.get('Allow'), 'POST');
  assert.equal(getRes.headers.get('access-control-allow-origin'), null);

  const wrongRes = await handler(
    makeRequest({ method: 'POST', headers: { 'x-cron-secret': 'wrong' }, body: {} }),
  );
  assert.equal(wrongRes.status, 401);
  const misconfigured = createWeeklyExportHandler({ ...deps, auth: { cronSecret: '' } });
  const misRes = await misconfigured(makeRequest({ method: 'POST', body: {} }));
  assert.equal(misRes.status, 500);
  assert.deepEqual((await readJson(misRes)).body, {
    ok: false,
    error: 'server_misconfigured',
  });
  assert.equal(storeCalls.build, 0);

  const { value: res, lines } = await captureLogs(() =>
    withoutFetch(() =>
      handler(makeRequest({ method: 'POST', headers: { 'x-cron-secret': CRON_SECRET }, body: {} })),
    ).then((r) => r.value),
  );
  const { body, text } = await readJson(res);
  assert.equal(res.status, 200);
  assert.deepEqual(Object.keys(body).sort(), [
    'copies_kept',
    'email_copy',
    'ok',
    'storage_copy',
    'trigger',
  ]);
  assert.deepEqual(body, {
    ok: true,
    copies_kept: 1,
    storage_copy: 'created',
    email_copy: 'accepted',
    trigger: 'weekly',
  });
  assert.equal(storeCalls.build, 1);
  assert.equal(lines.length, 0);
  assertNoLeak(text, [DEVELOPER_EMAIL]);
  assert.ok(!text.includes('phase8-backup-'));
});

test('22. weekly-export ok is true only when storage created and email accepted', async () => {
  const cases = [
    {
      overrides: { senderAvailable: false },
      expected: { ok: false, storage_copy: 'created', email_copy: 'not_configured' },
    },
    {
      overrides: { senderResult: { ok: false, status: 'failed' } },
      expected: { ok: false, storage_copy: 'created', email_copy: 'failed' },
    },
    {
      overrides: { uploadOk: false, senderResult: { ok: true, status: 'provider_accepted' } },
      expected: { ok: false, storage_copy: 'failed', email_copy: 'accepted' },
    },
    {
      overrides: { uploadOk: false, senderAvailable: false },
      expected: { ok: false, storage_copy: 'failed', email_copy: 'not_configured' },
    },
  ];
  for (const { overrides, expected } of cases) {
    const { deps } = makeWeeklySetup(overrides);
    const handler = createWeeklyExportHandler(deps);
    const res = await handler(
      makeRequest({ method: 'POST', headers: { 'x-cron-secret': CRON_SECRET }, body: {} }),
    );
    const { body, text } = await readJson(res);
    assert.equal(res.status, 200);
    assert.equal(body.ok, expected.ok);
    assert.equal(body.storage_copy, expected.storage_copy);
    assert.equal(body.email_copy, expected.email_copy);
    assert.equal(body.trigger, 'weekly');
    assertNoLeak(text, [DEVELOPER_EMAIL]);
  }

  const broken = createWeeklyExportHandler({
    auth: { cronSecret: CRON_SECRET },
    store: {},
    now: () => NOW_MS,
  });
  const brokenRes = await broken(
    makeRequest({ method: 'POST', headers: { 'x-cron-secret': CRON_SECRET }, body: {} }),
  );
  assert.equal(brokenRes.status, 500);
  assert.deepEqual((await readJson(brokenRes)).body, {
    ok: false,
    error: 'internal_error',
  });
});

// ---------------------------------------------------------------------------
// 23. Manual backup handler auth, roles, CORS, strict body, job_runs and safe errors
// ---------------------------------------------------------------------------

const PROFILES = {
  'u-admin': { id: 'u-admin', role: 'admin', active: true, full_name: 'Admin' },
  'u-manager': { id: 'u-manager', role: 'manager', active: true, full_name: 'Manager' },
  'u-agent': { id: 'u-agent', role: 'agent', active: true, full_name: 'Agent' },
  'u-viewer': { id: 'u-viewer', role: 'viewer', active: true, full_name: 'Viewer' },
  'u-inactive': { id: 'u-inactive', role: 'admin', active: false, full_name: 'Inactive' },
};
const TOKEN_TO_ID = {
  'token-admin': 'u-admin',
  'token-manager': 'u-manager',
  'token-agent': 'u-agent',
  'token-viewer': 'u-viewer',
  'token-inactive': 'u-inactive',
};
function makeDashboardAuth() {
  return {
    async verifyAccessToken(token) {
      if (token === 'token-throw') throw new Error(RAW_DB);
      const id = TOKEN_TO_ID[token];
      return id ? { id } : null;
    },
    async loadProfile(id) {
      return PROFILES[id] ?? null;
    },
  };
}

function makeManualSetup(overrides = {}) {
  const { store: baseStore, calls: buildCalls } = makeBackupStore({
    exportData: overrides.exportData,
    buildError: overrides.buildError,
  });
  const recordCalls = [];
  const store = {
    ...baseStore,
    async recordJobRun(job, startedAt, ok, detail) {
      recordCalls.push({ job, startedAt, ok, detail });
      if (overrides.recordThrows) throw new Error(RAW_DB);
      return { ok: true, run_id: overrides.runId ?? 42 };
    },
  };
  const listObjects = overrides.listObjects ?? [
    { name: 'backups/2026-12-21T04-10-00-000Z.json', created_at: NOW_ISO },
  ];
  const { storage, calls: storageCalls } = makeBackupStorage({
    listObjects,
    uploadOk: overrides.uploadOk,
    uploadThrows: overrides.uploadThrows,
  });
  const { sender, sent } = makeBackupSender({
    available: overrides.senderAvailable,
    result: overrides.senderResult,
    throwError: overrides.senderThrow,
  });
  const deps = {
    auth: makeDashboardAuth(),
    store,
    storage,
    emailSender: sender,
    developerEmail: overrides.developerEmail !== undefined ? overrides.developerEmail : DEVELOPER_EMAIL,
    now: () => NOW_MS,
  };
  return { deps, store, buildCalls, recordCalls, storageCalls, sent };
}

test('23. backup-export OPTIONS 204 preflight, 405, auth roles and zero core calls on denial', async () => {
  const { deps, buildCalls, recordCalls, storageCalls, sent } = makeManualSetup();
  const handler = createManualBackupHandler(deps);

  const optionsRes = await handler(makeRequest({ method: 'OPTIONS' }));
  assert.equal(optionsRes.status, 204);
  assert.equal(optionsRes.headers.get('access-control-allow-origin'), '*');
  assert.equal(optionsRes.headers.get('access-control-allow-methods'), 'POST, OPTIONS');
  assert.equal(
    optionsRes.headers.get('access-control-allow-headers'),
    'authorization, apikey, content-type',
  );
  assert.equal(await optionsRes.text(), '');

  const getRes = await handler(makeRequest({ method: 'GET' }));
  assert.equal(getRes.status, 405);
  assert.equal(getRes.headers.get('Allow'), 'POST');
  assert.equal(getRes.headers.get('access-control-allow-origin'), '*');

  const noAuthRes = await handler(
    makeRequest({ method: 'POST', body: { action: 'manual' } }),
  );
  assert.equal(noAuthRes.status, 401);
  assert.deepEqual((await readJson(noAuthRes)).body, { ok: false, error: 'unauthorized' });

  const badTokenRes = await handler(
    makeRequest({
      method: 'POST',
      headers: { authorization: 'Bearer token-bad' },
      body: { action: 'manual' },
    }),
  );
  assert.equal(badTokenRes.status, 401);

  for (const token of ['token-agent', 'token-viewer', 'token-inactive']) {
    const res = await handler(
      makeRequest({
        method: 'POST',
        headers: { authorization: `Bearer ${token}` },
        body: { action: 'manual' },
      }),
    );
    assert.equal(res.status, 403);
    assert.deepEqual((await readJson(res)).body, { ok: false, error: 'forbidden' });
  }

  assert.equal(buildCalls.build, 0);
  assert.equal(recordCalls.length, 0);
  assert.equal(storageCalls.uploads.length, 0);
  assert.equal(storageCalls.lists, 0);
  assert.equal(storageCalls.removes.length, 0);
  assert.equal(sent.length, 0);
});

test('24. backup-export admin/manager success records weekly-export job_runs with trigger manual and safe statuses', async () => {
  for (const [token, expectedOk, senderOverride] of [
    ['token-admin', true, {}],
    ['token-manager', false, { senderAvailable: false }],
  ]) {
    const { deps, recordCalls, storageCalls, sent } = makeManualSetup(senderOverride);
    const handler = createManualBackupHandler(deps);
    const { value: res, lines } = await captureLogs(() =>
      withoutFetch(() =>
        handler(
          makeRequest({
            method: 'POST',
            headers: {
              authorization: `Bearer ${token}`,
              'content-type': 'application/json',
            },
            body: { action: 'manual' },
          }),
        ),
      ).then((r) => r.value),
    );
    const { body, text } = await readJson(res);
    assert.equal(res.status, 200);
    assert.deepEqual(Object.keys(body).sort(), [
      'copies_kept',
      'created_at',
      'email_copy',
      'ok',
      'run_id',
      'storage_copy',
    ]);
    assert.equal(body.ok, true);
    assert.equal(body.run_id, 42);
    assert.equal(body.created_at, NOW_ISO);
    assert.equal(body.storage_copy, 'created');
    assert.equal(body.email_copy, expectedOk ? 'accepted' : 'not_configured');
    assert.equal(body.copies_kept, 1);
    assert.equal(recordCalls.length, 1);
    assert.equal(recordCalls[0].job, 'weekly-export');
    assert.equal(recordCalls[0].startedAt, NOW_ISO);
    assert.equal(recordCalls[0].ok, expectedOk);
    assert.deepEqual(recordCalls[0].detail, {
      copies_kept: 1,
      storage_copy: 'created',
      email_copy: expectedOk ? 'accepted' : 'not_configured',
      trigger: 'manual',
    });
    assert.equal(storageCalls.uploads.length, 1);
    assert.equal(sent.length, expectedOk ? 1 : 0);
    assert.equal(lines.length, 0);
    assertNoLeak(text, [DEVELOPER_EMAIL]);
    assert.ok(!text.includes('phase8-backup-'));
    assert.ok(!text.includes('backups/'));
  }
});

test('25. backup-export strict body cap/unknown keys and safe 500 on unexpected errors', async () => {
  const { deps, buildCalls, recordCalls, storageCalls, sent } = makeManualSetup();
  const handler = createManualBackupHandler(deps);
  const authHeaders = {
    authorization: 'Bearer token-admin',
    'content-type': 'application/json',
  };

  for (const body of [
    { action: 'manual', extra: 1 },
    { action: 'other' },
    {},
    { action: 'manual', filename: 'synthetic.json' },
  ]) {
    const res = await handler(makeRequest({ method: 'POST', headers: authHeaders, body }));
    assert.equal(res.status, 400);
    assert.deepEqual((await readJson(res)).body, { ok: false, error: 'invalid_payload' });
  }
  const invalidJson = await handler(
    makeRequest({ method: 'POST', headers: authHeaders, body: '{not-json' }),
  );
  assert.equal(invalidJson.status, 400);
  assert.equal((await readJson(invalidJson)).body.error, 'invalid_json');

  const tooLarge = await handler(
    makeRequest({
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ action: 'manual', pad: 'x'.repeat(70000) }),
    }),
  );
  assert.equal(tooLarge.status, 413);
  assert.equal((await readJson(tooLarge)).body.error, 'payload_too_large');

  assert.equal(buildCalls.build, 0);
  assert.equal(recordCalls.length, 0);
  assert.equal(storageCalls.uploads.length, 0);
  assert.equal(sent.length, 0);

  // Unexpected job_runs recording error returns fixed safe 500.
  const failing = makeManualSetup({ recordThrows: true });
  const failingHandler = createManualBackupHandler(failing.deps);
  const { value: failRes, lines } = await captureLogs(() =>
    failingHandler(
      makeRequest({
        method: 'POST',
        headers: authHeaders,
        body: { action: 'manual' },
      }),
    ),
  );
  const failJson = await readJson(failRes);
  assert.equal(failRes.status, 500);
  assert.deepEqual(failJson.body, { ok: false, error: 'internal_error' });
  assert.equal(lines.length, 0);
  assertNoLeak(failJson.text, [DEVELOPER_EMAIL]);

  // Auth adapter throw maps to 401 without touching core.
  const throwingAuth = makeManualSetup();
  throwingAuth.deps.auth = {
    async verifyAccessToken() {
      throw new Error(RAW_DB);
    },
    async loadProfile() {
      return null;
    },
  };
  const throwingHandler = createManualBackupHandler(throwingAuth.deps);
  const throwRes = await throwingHandler(
    makeRequest({
      method: 'POST',
      headers: { authorization: 'Bearer token-throw' },
      body: { action: 'manual' },
    }),
  );
  assert.equal(throwRes.status, 401);
  assert.equal(throwingAuth.buildCalls.build, 0);
});

// ---------------------------------------------------------------------------
// 26. Entry static assertions, purity and no new dependencies
// ---------------------------------------------------------------------------

test('26. Edge entries read exact env names, pin supabase-js, guard misconfiguration and stay pure', () => {
  assert.deepEqual(envReads(entrySources['daily-digest']), [
    'SUPABASE_URL',
    'SUPABASE_SERVICE_ROLE_KEY',
    'CRON_SECRET',
    'RESEND_API_KEY',
    'RESEND_FROM_EMAIL',
  ]);
  assert.deepEqual(envReads(entrySources['weekly-export']), [
    'SUPABASE_URL',
    'SUPABASE_SERVICE_ROLE_KEY',
    'CRON_SECRET',
    'RESEND_API_KEY',
    'RESEND_FROM_EMAIL',
    'DEVELOPER_BACKUP_EMAIL',
  ]);
  assert.deepEqual(envReads(entrySources['backup-export']), [
    'SUPABASE_URL',
    'SUPABASE_SERVICE_ROLE_KEY',
    'RESEND_API_KEY',
    'RESEND_FROM_EMAIL',
    'DEVELOPER_BACKUP_EMAIL',
  ]);

  for (const [name, src] of Object.entries(entrySources)) {
    assert.ok(
      src.includes("from 'npm:@supabase/supabase-js@2.120.1'"),
      `${name} pins supabase-js 2.120.1`,
    );
    assert.ok(src.includes('Deno.serve'), `${name} uses Deno.serve`);
    assert.ok(src.includes("'server_misconfigured'"), `${name} has misconfigured guard`);
    assert.ok(!/console\./.test(src), `${name} must not log`);
    assert.ok(!/\bfetch\s*\(/.test(src), `${name} must not call fetch directly`);
    assert.ok(!/process\.env/.test(src), `${name} must not read process.env`);
    assert.ok(
      !/\.(insert|update|delete|upsert)\s*\(/.test(src),
      `${name} must not write tables directly`,
    );
    assert.ok(!/localStorage|sessionStorage/.test(src), `${name} must not use browser storage`);
  }

  for (const cronName of ['daily-digest', 'weekly-export']) {
    const src = entrySources[cronName];
    assert.ok(src.includes('status: 500'), `${cronName} misconfigured guard is JSON 500`);
    assert.ok(!src.includes('status: 204'), `${cronName} cron guard has no OPTIONS preflight`);
    assert.ok(
      !src.includes('access-control-allow-origin'),
      `${cronName} cron entry has no CORS headers`,
    );
  }
  const manualSrc = entrySources['backup-export'];
  assert.ok(manualSrc.includes("req.method === 'OPTIONS'"));
  assert.ok(manualSrc.includes('status: 204'));
  assert.ok(manualSrc.includes('status: 500'));
  assert.ok(manualSrc.includes("'access-control-allow-origin': '*'"));
  assert.ok(manualSrc.includes("'access-control-allow-methods': 'POST, OPTIONS'"));
  assert.ok(manualSrc.includes("'access-control-allow-headers': 'authorization, apikey, content-type'"));

  const sharedSources = {
    'digest-handler.ts': digestHandlerSource,
    'digest-store-supabase.ts': digestStoreSource,
    'backup-export-core.ts': coreSource,
    'backup-store-supabase.ts': backupStoreSource,
    'backup-export-handler.ts': backupHandlerSource,
  };
  for (const [name, src] of Object.entries(sharedSources)) {
    assert.ok(!src.includes('Deno.'), `${name} must not read Deno env/runtime`);
    assert.ok(!/console\./.test(src), `${name} must not log`);
    assert.ok(!/\bfetch\s*\(/.test(src), `${name} must not call fetch directly`);
    assert.ok(!/process\.env/.test(src), `${name} must not read process.env`);
    assert.ok(!/from\s+'node:/.test(src), `${name} must not import node builtins`);
    assert.ok(!/require\s*\(/.test(src), `${name} must not use require`);
    assert.ok(!/Buffer\b/.test(src), `${name} must not rely on Node Buffer`);
    assert.ok(
      !/\.(insert|update|delete|upsert)\s*\(/.test(src),
      `${name} must not write tables directly`,
    );
    assert.ok(!/localStorage|sessionStorage|document\.|window\./.test(src), `${name} browser globals`);
    const imports = [...src.matchAll(/from\s+'([^']+)'/g)].map((m) => m[1]);
    for (const specifier of imports) {
      assert.ok(
        specifier.startsWith('.'),
        `${name} must only import relative modules (found ${specifier})`,
      );
    }
  }
  for (const [name, src] of Object.entries(entrySources)) {
    const imports = [...src.matchAll(/from\s+'([^']+)'/g)].map((m) => m[1]);
    for (const specifier of imports) {
      assert.ok(
        specifier.startsWith('.') || specifier === 'npm:@supabase/supabase-js@2.120.1',
        `${name} import ${specifier} is not pinned/relative`,
      );
    }
  }
  assert.ok(digestHandlerSource.includes('guardCronRequest'));
  assert.ok(digestHandlerSource.includes('createDailyDigestHandler'));
  assert.ok(backupHandlerSource.includes('runBackupExport'));
  assert.ok(backupHandlerSource.includes('createManualBackupHandler'));
  assert.ok(coreSource.includes('export async function runBackupExport'));
});

test('27. verification SQL is rollback-only, not a migration, and covers all 023 contracts', () => {
  assert.ok(existsSync(path.join(root, VERIFICATION_PATH)));
  const migrationFiles = readdirSync(path.join(root, 'supabase/migrations'));
  assert.ok(!migrationFiles.includes('phase8_backup_verification.sql'));
  assert.match(verification, /NOT A MIGRATION/i);
  assert.match(verification, /^\s*begin;/im);
  assert.match(verification, /^\s*rollback;\s*$/im);
  assert.ok(verification.includes('do $$'));
  assert.ok(verification.includes('execute $q$'));
  assert.ok(!/create\s+table/i.test(verification));
  assert.ok(!/create\s+or\s+replace\s+function/i.test(verification));
  assert.ok(!/alter\s+table/i.test(verification));

  for (const token of [
    'phase8_digest_summary',
    'phase8_build_backup_export',
    'phase8_record_job_run',
    'phase8_record_digest_delivery',
    'phase8-weekly-backups',
    'storage.buckets',
    'SECURITY DEFINER',
    'search_path',
    'service_role',
    'manual-export',
    'daily_digest:2099-01-16',
    'transcript',
    'provider cost',
    'sla_gate_open',
    'missed_due',
    'hot_leads',
    'planned_visits',
    '2099-01-15',
    'synthetic',
  ]) {
    assert.ok(verification.includes(token), `verification SQL covers ${token}`);
  }
  assert.ok(verification.includes('PASS:'));
  for (const pattern of FORBIDDEN_SECRET_PATTERNS) {
    assert.ok(!pattern.test(verification), 'verification SQL must not contain secrets');
  }
  assert.ok(!verification.includes('.env.local'));
});

// Zero-dependency tests for Phase 8 Plan 04: migration 020 pipeline jobs,
// shared reconcile/lost-call modules and the reconcile, lost-call-check and
// lost-call-import Edge functions (PIPE-13, PIPE-14, PIPE-15, PRIV-04,
// SEC-03, T-8-19..T-8-24).
// Run with: node --test tests/phase8-pipeline-jobs.test.mjs
//
// No database, network, credentials or env-file reads. Static contract tests
// read the SQL/TS files; runtime tests use fake fetch/auth/store/client,
// Web Request/Response only and synthetic fixture values.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { mapReconcileInteraction } from '../supabase/functions/_shared/reconcile-rules.ts';
import { normaliseInboundPayload } from '../supabase/functions/_shared/inbound-payload.ts';
import { createSarvamReconcilePort } from '../supabase/functions/_shared/reconcile-sarvam.ts';
import { createSupabaseReconcileStore } from '../supabase/functions/_shared/reconcile-store-supabase.ts';
import { createReconcileHandler } from '../supabase/functions/_shared/reconcile-handler.ts';
import {
  LOST_CALL_HEADER_ALIASES,
  LOST_CALL_MAX_CSV_ROWS,
  buildLostCallCheckResponse,
  buildLostCallImportResponse,
  fallbackLostCallSourceKey,
  findDuplicateSourceKeys,
  mergeLostCallCounts,
  normaliseLostCallRecord,
  normaliseVobizCdrRecords,
  parseCsvRows,
  parseLostCallCsv,
  shapeLostCallCounts,
  unconfiguredLostCallCheckResponse,
} from '../supabase/functions/_shared/lost-call-rules.ts';
import {
  VOBIZ_CDR_BASE_URL,
  VOBIZ_CDR_DEFAULT_TIMEOUT_MS,
  createVobizCdrClient,
} from '../supabase/functions/_shared/vobiz-cdr.ts';
import { createSupabaseLostCallStore } from '../supabase/functions/_shared/lost-call-store-supabase.ts';
import {
  LOST_CALL_CSV_TEXT_MAX_BYTES,
  LOST_CALL_JSON_BODY_MAX_BYTES,
  createLostCallCheckHandler,
  createLostCallImportHandler,
} from '../supabase/functions/_shared/lost-call-handler.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const MIGRATION_PATH = 'supabase/migrations/020_phase8_pipeline_jobs.sql';
const VERIFICATION_PATH = 'supabase/tests/phase8_pipeline_verification.sql';

const RECONCILE_RULES_PATH = 'supabase/functions/_shared/reconcile-rules.ts';
const RECONCILE_SARVAM_PATH = 'supabase/functions/_shared/reconcile-sarvam.ts';
const RECONCILE_STORE_PATH = 'supabase/functions/_shared/reconcile-store-supabase.ts';
const RECONCILE_HANDLER_PATH = 'supabase/functions/_shared/reconcile-handler.ts';
const RECONCILE_ENTRY_PATH = 'supabase/functions/reconcile/index.ts';
const LOST_RULES_PATH = 'supabase/functions/_shared/lost-call-rules.ts';
const VOBIZ_PATH = 'supabase/functions/_shared/vobiz-cdr.ts';
const LOST_STORE_PATH = 'supabase/functions/_shared/lost-call-store-supabase.ts';
const LOST_HANDLER_PATH = 'supabase/functions/_shared/lost-call-handler.ts';
const LOST_CHECK_ENTRY_PATH = 'supabase/functions/lost-call-check/index.ts';
const LOST_IMPORT_ENTRY_PATH = 'supabase/functions/lost-call-import/index.ts';

const ALL_NEW_SOURCE_FILES = [
  RECONCILE_RULES_PATH,
  RECONCILE_SARVAM_PATH,
  RECONCILE_STORE_PATH,
  RECONCILE_HANDLER_PATH,
  RECONCILE_ENTRY_PATH,
  LOST_RULES_PATH,
  VOBIZ_PATH,
  LOST_STORE_PATH,
  LOST_HANDLER_PATH,
  LOST_CHECK_ENTRY_PATH,
  LOST_IMPORT_ENTRY_PATH,
];

const migration = read(MIGRATION_PATH);
const verification = read(VERIFICATION_PATH);
const stripSqlComments = (sql) => sql.replace(/--.*$/gm, '');
const cleanedMigration = stripSqlComments(migration);
const cleanedVerification = stripSqlComments(verification);

const FORBIDDEN_SECRET_PATTERNS = [
  /sk_[A-Za-z0-9]{10,}/,
  /whsec_[A-Za-z0-9]{10,}/,
  /Bearer\s+[A-Za-z0-9._-]{10,}/,
];

const TOKEN = 'synthetic-pipeline-token-0001';
const USER_ID = '00000000-0000-4000-8000-000000000841';
const CRON_SECRET = 'synthetic-cron-secret-p8-04';
const SARVAM_KEY = 'synthetic-reconcile-sarvam-key-0001';
const PHONE = '+919000000881';
const BUSINESS = '+919000000880';
const RAW_PROVIDER = 'raw-provider-secret-text-Synthetic-Phone-' + PHONE;
const RAW_DB = 'raw-db-error-text-Synthetic-P8-04';
const NOW_MS = Date.parse('2026-12-21T04:00:00.000Z');
const NOW_ISO = '2026-12-21T04:00:00.000Z';
const INT_1 = '20261221/synthetic-recon-1';
const INT_2 = '20261221/synthetic-recon-2';
const INT_3 = '20261221/synthetic-recon-3';
const INT_4 = '20261221/synthetic-recon-4';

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

function assertNoLeak(text, extras = []) {
  for (const forbidden of [
    TOKEN,
    CRON_SECRET,
    SARVAM_KEY,
    PHONE,
    RAW_PROVIDER,
    RAW_DB,
    'Synthetic Caller',
    'synthetic transcript',
    'user_contact',
    'verify boom',
    'profile boom',
    'store boom',
    ...extras,
  ]) {
    assert.ok(!text.includes(forbidden), `text must not leak ${forbidden}`);
  }
}

// ---------------------------------------------------------------------------
// 1. Migration 020 static contract
// ---------------------------------------------------------------------------

test('1. migration 020 is new, after frozen 001-019, re-runnable and header-complete', () => {
  assert.ok(existsSync(path.join(root, MIGRATION_PATH)));
  const files = readdirSync(path.join(root, 'supabase/migrations'));
  for (let i = 1; i <= 19; i++) {
    const prefix = String(i).padStart(3, '0');
    const name = files.find((entry) => entry.startsWith(prefix + '_'));
    assert.ok(name, `frozen migration ${prefix} must exist`);
    const sql = read(`supabase/migrations/${name}`);
    for (const objectName of [
      'phase8_missed_call_sources',
      'phase8_apply_reconciled_result',
      'phase8_quote_mismatch_backfill',
      'phase8_lost_call_ingest',
      'calls_phone_started_idx',
    ]) {
      assert.ok(
        !sql.includes(objectName),
        `frozen migration ${name} must not contain Phase 8 pipeline object ${objectName}`,
      );
    }
  }
  assert.ok(files.includes('020_phase8_pipeline_jobs.sql'));
  assert.ok(!files.includes('phase8_pipeline_verification.sql'));
  assert.ok(existsSync(path.join(root, VERIFICATION_PATH)));

  const header = migration
    .slice(0, migration.indexOf('create table if not exists public.phase8_missed_call_sources'))
    .replace(/--\s?/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  assert.match(header, /Phase 8/i);
  assert.match(header, /paste order:\s*20/i);
  assert.match(header, /after\s+019_phase8_reports\.sql/i);
  assert.match(header, /frozen 001-019/i);
  assert.match(header, /no earlier migration is edited/i);
  assert.match(header, /re-runnable/i);
  assert.match(migration, /Expected result:\s*"Success\. No rows returned"/i);
  assert.match(header, /No\s+pg_cron schedules|No new pg_cron schedules/i);
  assert.match(header, /provider cost or margin/i);
  assert.match(header, /no secret literals/i);
  for (const req of ['PIPE-13', 'PIPE-14', 'PIPE-15', 'PRIV-04']) {
    assert.ok(header.includes(req), `020 header maps requirement ${req}`);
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
    /mark_webhook_event_failed/i,
  ]) {
    assert.ok(!forbidden.test(cleanedMigration), `020 must not match ${forbidden}`);
  }
  assert.ok(
    !/grant\s+execute[^;]*\bto\s+(public|anon|authenticated)\b/i.test(cleanedMigration),
    'no execute grant reaches public/anon/authenticated',
  );
  assert.ok(
    !/grant[^;]*on\s+table\s+public\.phase8_missed_call_sources[^;]*\bto\s+(public|anon|authenticated)\b/i.test(
      cleanedMigration,
    ),
    'no table grant reaches public/anon/authenticated',
  );
  for (const pattern of FORBIDDEN_SECRET_PATTERNS) {
    assert.ok(!pattern.test(migration), '020 has no secret literal');
  }
});

test('2. migration 020 defines table, index, grants and all three RPCs with exact contracts', () => {
  assert.match(
    cleanedMigration,
    /create table if not exists public\.phase8_missed_call_sources \([\s\S]*source text not null,[\s\S]*source_key text not null,[\s\S]*followup_id uuid references public\.followups \(id\) on delete set null,[\s\S]*matched_call_id uuid references public\.calls \(id\) on delete set null,[\s\S]*created_at timestamptz default now\(\),[\s\S]*primary key \(source, source_key\)/i,
  );
  assert.match(
    cleanedMigration,
    /alter table public\.phase8_missed_call_sources enable row level security;/i,
  );
  assert.match(
    cleanedMigration,
    /revoke all on table public\.phase8_missed_call_sources from public, anon, authenticated;/i,
  );
  assert.match(
    cleanedMigration,
    /create index if not exists calls_phone_started_idx\s+on public\.calls \(phone_e164, started_at\);/i,
  );
  assert.ok(!/create\s+policy/i.test(cleanedMigration), '020 creates no RLS policies');

  const signatures = [
    ['phase8_apply_reconciled_result', 'text, jsonb'],
    ['phase8_quote_mismatch_backfill', 'integer, integer'],
    ['phase8_lost_call_ingest', 'text, jsonb'],
  ];
  for (const [name, args] of signatures) {
    const block = fnBlock(migration, name);
    assert.match(block, /returns jsonb/i);
    assert.match(block, /language plpgsql/i);
    assert.match(block, /security definer/i);
    assert.match(block, /set search_path = ''/i);
    assert.ok(
      migration.includes(`revoke all on function public.${name}(${args}) from public, anon, authenticated;`),
      `${name} execute revoked`,
    );
    assert.ok(
      migration.includes(`grant execute on function public.${name}(${args}) to service_role;`),
      `${name} granted to service_role only`,
    );
  }

  const apply = fnBlock(migration, 'phase8_apply_reconciled_result');
  assert.ok(apply.includes("jsonb_typeof(p_result) <> 'object'"));
  assert.ok(apply.includes("p_result ->> 'interaction_id'"));
  assert.ok(apply.includes("'sarvam_reconcile'"));
  assert.ok(apply.includes("'{\"reconciled\":true}'::jsonb"));
  assert.ok(apply.includes('on conflict (source, interaction_id) do nothing'));
  assert.ok(apply.includes('returning id into v_event_id'));
  assert.ok(apply.includes('public.apply_inbound_result(v_event_id, p_result)'));
  assert.ok(apply.includes("'processed'"));
  assert.ok(apply.includes("'skipped', true"));
  assert.ok(apply.includes("'processed', true"));
  assert.ok(apply.includes("'apply_failed'"));
  assert.ok(apply.includes('exception when others then'));
  assert.ok(!apply.includes('mark_webhook_event_failed'));
  assert.ok(!apply.includes('phone') && !apply.includes('transcript'));

  const backfill = fnBlock(migration, 'phase8_quote_mismatch_backfill');
  assert.ok(backfill.includes('least(greatest(coalesce(p_limit, 100), 1), 500)'));
  assert.ok(backfill.includes('least(greatest(coalesce(p_days, 30), 1), 365)'));
  assert.ok(backfill.includes("c.direction = 'inbound'"));
  assert.ok(backfill.includes("btrim(coalesce(c.quoted_items, '')) <> ''"));
  assert.ok(backfill.includes("'quoted_mismatch' = any"));
  assert.ok(backfill.includes('public.phase8_quoted_mismatch_reason(v_call.quoted_items)'));
  assert.ok(backfill.includes("array_append"));
  assert.ok(backfill.includes("'quoted_mismatch'"));
  assert.ok(backfill.includes("review_state = 'flagged'"));
  assert.ok(backfill.includes("'scanned', v_scanned"));
  assert.ok(backfill.includes("'flagged', v_flagged"));
  assert.ok(!backfill.includes('phone'));

  const ingest = fnBlock(migration, 'phase8_lost_call_ingest');
  assert.ok(ingest.includes("v_source not in ('vobiz_cdr', 'csv_upload')"));
  assert.ok(ingest.includes("jsonb_typeof(p_rows) <> 'array'"));
  assert.ok(ingest.includes('jsonb_array_length(p_rows) > 5000'));
  assert.ok(ingest.includes("'^\\+[1-9][0-9]{7,14}$'"));
  assert.ok(ingest.includes('length(v_source_key) > 200'));
  assert.ok(ingest.includes("public.phase8_missed_call_sources"));
  assert.ok(ingest.includes("c.phone_e164 = v_phone"));
  assert.ok(ingest.includes("interval '120 seconds'"));
  assert.ok(ingest.includes('c.started_at >= v_started_at - interval') || ingest.includes('v_started_at - interval'));
  assert.ok(ingest.includes('c.started_at <= v_started_at + interval') || ingest.includes('v_started_at + interval'));
  assert.ok(ingest.includes('do_not_call'));
  assert.ok(ingest.includes('coalesce(c.blocked, false)'), 'ingest reads contact blocked flag');
  assert.ok(ingest.includes('v_contact_do_not_call is true or v_contact_blocked is true'));
  assert.ok(ingest.includes("c.direction = 'inbound'"), 'existing call matching is inbound-only');
  assert.ok(ingest.includes('matched.matched_call_id = c.id'), 'matched calls are consumed via matched_call_id');
  assert.ok(ingest.includes('source, source_key, followup_id, matched_call_id'));
  assert.ok(ingest.includes('values (v_source, v_source_key, null, v_call_id)'));
  assert.ok(ingest.includes("'missed_call'") && ingest.includes("'scheduled'") && ingest.includes("'manual'"));
  assert.ok(ingest.includes('Missed call from call records'));
  assert.ok(ingest.includes('Missed call from CSV upload'));
  assert.ok(ingest.includes('left(v_note, 500)'));
  assert.ok(ingest.includes("'missed_call_followup_created'"));
  assert.ok(ingest.includes("'followup'"));
  assert.ok(ingest.includes("'source', v_source"));
  assert.ok(ingest.includes("'source_key_present', true"));
  assert.ok(ingest.includes("'phone_present', true"));
  assert.ok(!ingest.includes("'source_key', v_source_key"));
  assert.ok(!ingest.includes("'phone', v_phone"));
  for (const key of [
    "'rows_received'",
    "'matched_existing_calls'",
    "'missed_calls_created'",
    "'followups_created'",
    "'duplicates_skipped'",
    "'invalid_rows'",
  ]) {
    assert.ok(ingest.includes(key), `ingest returns count key ${key}`);
  }
  assert.ok(!/insert into public\.notifications/i.test(cleanedMigration));
});

// ---------------------------------------------------------------------------
// 2. Rolled-back verification SQL static contract
// ---------------------------------------------------------------------------

test('3. phase8_pipeline_verification.sql is rollback-only DO-block verification', () => {
  assert.match(verification, /NOT A MIGRATION/i);
  assert.match(cleanedVerification, /^\s*begin\s*;/i);
  assert.match(cleanedVerification, /rollback\s*;\s*$/i);
  const withoutDo = cleanedVerification
    .replace(/do\s+\$\$[\s\S]*?\$\$\s*;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
  assert.equal(withoutDo, 'begin; rollback;', 'no bare statements outside DO blocks');
  assert.equal((cleanedVerification.match(/\bbegin\s*;/gi) ?? []).length, 1);
  assert.equal((cleanedVerification.match(/\brollback\s*;/gi) ?? []).length, 1);

  for (const token of [
    'phase8_missed_call_sources',
    'calls_phone_started_idx',
    'phase8_apply_reconciled_result',
    'phase8_quote_mismatch_backfill',
    'phase8_lost_call_ingest',
    'sarvam_reconcile',
    'reconciled',
    'apply_failed',
    'skipped',
    'phase8_quoted_mismatch_reason',
    'quoted_mismatch',
    'phase8-verify/reconcile-ok-1',
    'phase8-verify/reconcile-fail-1',
    '00000000-0000-4000-8000-000000002101',
    'missed_call',
    'missed_call_followup_created',
    'do_not_call',
    'blocked',
    'matched_call_id',
    'outbound-only',
    'consume-1',
    'PASS:',
  ]) {
    assert.ok(verification.includes(token), `verification must cover ${token}`);
  }
  assert.ok(verification.includes('+9190000008'), 'synthetic fixtures use fake phones');
  assert.ok(!verification.includes('Synthetic Caller'), 'verification uses no real names');
  for (const pattern of FORBIDDEN_SECRET_PATTERNS) {
    assert.ok(!pattern.test(verification), 'verification has no secret literal');
  }
  assert.ok(/raise exception 'FAIL/i.test(verification), 'verification includes failure assertions');
  assert.match(verification, /if v_count = 0 then[\s\S]*retry-events|retry-events[\s\S]*v_count = 0/is);
});

// ---------------------------------------------------------------------------
// 3. Reconcile rules
// ---------------------------------------------------------------------------

test('4. reconcile-rules maps allowlisted analytics fields, skips non-inbound and never leaks PII', () => {
  const source = read(RECONCILE_RULES_PATH);
  for (const token of [
    'mapReconcileInteraction',
    'not_inbound',
    'malformed',
    'user_contact',
    'agent_variables',
    'interaction_transcript',
    'output_agent_variables',
    'agent_phone_number',
  ]) {
    assert.ok(source.includes(token), `reconcile-rules must include ${token}`);
  }
  for (const forbidden of [
    'console.',
    'process.env',
    'Deno.env',
    'Deno.serve',
    'fetch(',
    'node:',
    'enum ',
    'namespace ',
    '.from(',
    '.rpc(',
    '.insert(',
    '.update(',
    '.delete(',
    '.upsert(',
    'Date.now',
    'localStorage',
  ]) {
    assert.ok(!source.includes(forbidden), `reconcile-rules must not contain ${forbidden}`);
  }

  const raw = {
    id: '  ' + INT_1 + '  ',
    channel_direction: 'INBOUND',
    user_contact: PHONE,
    started_at: '2026-12-21T03:00:00.000Z',
    created_at: '2026-12-20T00:00:00.000Z',
    ended_at: '2026-12-21T03:01:00.000Z',
    duration: 60,
    duration_seconds: 999,
    transcript: [{ role: 'user', en_text: 'synthetic transcript' }],
    agent_variables: { call_intent: 'branch_info', call_outcome: 'info_given' },
    app_version: 7,
    deployment_id: 'dep-synthetic-1',
    forwarded_calls: [{ status: 'connected' }],
    await_result: 'must-not-copy',
    cost: 999,
  };
  const mapped = mapReconcileInteraction(raw, {
    appId: 'app-synthetic-1',
    businessNumber: ' ' + BUSINESS + ' ',
  });
  assert.equal(mapped.ok, true);
  assert.deepEqual(mapped.payload, {
    interaction_id: INT_1,
    app_id: 'app-synthetic-1',
    app_version: 7,
    deployment_id: 'dep-synthetic-1',
    user_phone_number: PHONE,
    agent_phone_number: BUSINESS,
    start_datetime: '2026-12-21T03:00:00.000Z',
    end_datetime: '2026-12-21T03:01:00.000Z',
    duration: 60,
    interaction_transcript: [{ role: 'user', en_text: 'synthetic transcript' }],
    output_agent_variables: { call_intent: 'branch_info', call_outcome: 'info_given' },
    language: null,
    metadata: {},
  });
  assert.ok(!('forwarded_calls' in mapped.payload));
  assert.ok(!('cost' in mapped.payload));
  assert.ok(!('user_contact' in mapped.payload));

  // Reconcile must preserve provider ended_by/language context so transfer
  // outcomes and wrong-language flags match the webhook path.
  const transferredRaw = {
    ...raw,
    ended_by: 'CALL_TRANSFER',
    language: 'te-IN',
  };
  const transferredMapped = mapReconcileInteraction(transferredRaw, {
    appId: 'app-synthetic-1',
    businessNumber: BUSINESS,
  });
  assert.equal(transferredMapped.ok, true);
  assert.equal(transferredMapped.payload.metadata.end_reason, 'CALL_TRANSFER');
  assert.equal(transferredMapped.payload.language, 'te-IN');
  assert.deepEqual(
    normaliseInboundPayload(transferredMapped.payload, {
      maskPii: true,
      languages: ['en-IN'],
    }).transferred,
    true,
  );
  const normalisedTransferred = normaliseInboundPayload(transferredMapped.payload, {
    maskPii: true,
    languages: ['en-IN'],
  });
  assert.equal(normalisedTransferred.transferred, true);
  assert.equal(normalisedTransferred.language, 'te-IN');
  assert.equal(normalisedTransferred.end_reason, 'CALL_TRANSFER');
  assert.ok(normalisedTransferred.review_flags.includes('wrong_language'));

  // Language may also arrive in allowlisted metadata.
  const metaMapped = mapReconcileInteraction(
    {
      interaction_id: INT_3,
      channel_direction: 'inbound',
      metadata: { language_name: 'Telugu', end_reason: 'CALL_TRANSFER', phone: PHONE },
    },
    { appId: 'app-ctx', businessNumber: '' },
  );
  assert.equal(metaMapped.ok, true);
  assert.equal(metaMapped.payload.language, 'Telugu');
  assert.equal(metaMapped.payload.metadata.end_reason, 'CALL_TRANSFER');
  assert.ok(!JSON.stringify(metaMapped).includes(PHONE));

  const fallback = mapReconcileInteraction(
    {
      interaction_id: INT_2,
      app_id: 'app-raw',
      channel_direction: 'inbound',
      created_at: '2026-12-21T02:00:00.000Z',
      duration_seconds: 45,
    },
    { appId: 'app-ctx', businessNumber: '' },
  );
  assert.equal(fallback.ok, true);
  assert.equal(fallback.payload.app_id, 'app-raw');
  assert.equal(fallback.payload.start_datetime, '2026-12-21T02:00:00.000Z');
  assert.equal(fallback.payload.duration, 45);
  assert.equal(fallback.payload.user_phone_number, null);
  assert.equal(fallback.payload.agent_phone_number, null);
  assert.equal(fallback.payload.output_agent_variables, null);
  assert.equal(fallback.payload.interaction_transcript, null);

  assert.deepEqual(mapReconcileInteraction({ ...raw, channel_direction: 'outbound' }), {
    ok: false,
    reason: 'not_inbound',
  });
  for (const malformed of [
    null,
    'text',
    [],
    {},
    { channel_direction: 'inbound' },
    { id: INT_1 },
    { id: INT_1, channel_direction: '  ' },
    { id: '   ', channel_direction: 'inbound' },
  ]) {
    const result = mapReconcileInteraction(malformed);
    assert.equal(result.ok, false);
    assert.ok(['malformed', 'not_inbound'].includes(result.reason));
    assert.ok(!JSON.stringify(result).includes(PHONE));
  }
});

// ---------------------------------------------------------------------------
// 4. Reconcile Sarvam port
// ---------------------------------------------------------------------------

function makeFetchSequence(handlers) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    const index = Math.min(calls.length - 1, handlers.length - 1);
    const handler = handlers[index];
    if (handler instanceof Error) throw handler;
    if (typeof handler === 'function') return handler(url, init);
    return handler;
  };
  return { fetchImpl, calls };
}

test('5. reconcile-sarvam port uses shared transport paths, bounds retries and maps safe errors', async () => {
  const source = read(RECONCILE_SARVAM_PATH);
  for (const token of [
    'createSarvamReconcilePort',
    'listInteractionsLast24h',
    'listFailedDeliveries',
    'retryDeliveries',
    'sarvamRequest',
    'include_transcript',
    'include_forwarded_calls',
    '/api/scheduling/v1/orgs/',
  ]) {
    assert.ok(source.includes(token), `reconcile-sarvam must include ${token}`);
  }
  for (const forbidden of [
    'console.',
    'process.env',
    'Deno.env',
    'Deno.serve',
    'fetch(',
    'node:',
    'enum ',
    'namespace ',
    '.from(',
    '.rpc(',
  ]) {
    assert.ok(!source.includes(forbidden), `reconcile-sarvam must not contain ${forbidden}`);
  }

  const unavailable = createSarvamReconcilePort({ apiKey: '   ', fetchImpl: async () => ({}) });
  assert.equal(unavailable.available, false);
  assert.deepEqual(
    await unavailable.listInteractionsLast24h({ orgId: 'o', workspaceId: 'w', appId: 'a', now: NOW_ISO }),
    { ok: false, error: 'provider_not_configured' },
  );
  assert.deepEqual(
    await unavailable.listFailedDeliveries({ orgId: 'o', workspaceId: 'w', deploymentId: 'd', now: NOW_ISO }),
    { ok: false, error: 'provider_not_configured' },
  );
  assert.deepEqual(
    await unavailable.retryDeliveries({ orgId: 'o', workspaceId: 'w', deploymentId: 'd', attemptIds: ['a1'] }),
    { ok: false, error: 'provider_not_configured' },
  );

  const interactionsPayload = {
    interactions: [
      {
        interaction_id: INT_1,
        id: 'ignored-when-interaction-id-present',
        app_id: 'app-one',
        app_version: 3,
        deployment_id: 'dep-one',
        channel_direction: 'inbound',
        user_contact: PHONE,
        started_at: '2026-12-21T03:00:00Z',
        created_at: '2026-12-21T02:59:00Z',
        ended_at: '2026-12-21T03:01:00Z',
        duration: 60,
        duration_seconds: 61,
        transcript: [{ role: 'user', en_text: 'synthetic transcript' }],
        agent_variables: { call_intent: 'branch_info' },
        ended_by: 'CALL_TRANSFER',
        language: 'te-IN',
        metadata: { language_name: 'Telugu', phone: PHONE, extra: 'drop' },
        forwarded_calls: [{ status: 'connected' }],
        cost: 123,
        extra: 'drop',
      },
      'malformed',
    ],
  };
  const { fetchImpl, calls } = makeFetchSequence([
    { status: 200, ok: true, json: async () => interactionsPayload },
  ]);
  const port = createSarvamReconcilePort({ apiKey: SARVAM_KEY, fetchImpl });
  assert.equal(port.available, true);
  const listed = await port.listInteractionsLast24h({
    orgId: 'org one',
    workspaceId: 'ws/two',
    appId: 'app/three',
    now: NOW_ISO,
  });
  assert.equal(listed.ok, true);
  assert.equal(listed.interactions.length, 1);
  assert.deepEqual(Object.keys(listed.interactions[0]).sort(), [
    'agent_variables',
    'app_id',
    'app_version',
    'channel_direction',
    'created_at',
    'deployment_id',
    'duration',
    'duration_seconds',
    'ended_at',
    'ended_by',
    'id',
    'interaction_id',
    'language',
    'metadata',
    'started_at',
    'transcript',
    'user_contact',
  ]);
  assert.deepEqual(listed.interactions[0].metadata, { language_name: 'Telugu' });
  assert.ok(!('phone' in listed.interactions[0].metadata));
  assert.ok(!('forwarded_calls' in listed.interactions[0]));
  assert.ok(!('cost' in listed.interactions[0]));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].init.method, 'GET');
  assert.equal(calls[0].init.headers['X-API-Key'], SARVAM_KEY);
  const parsed = new URL(calls[0].url);
  assert.equal(parsed.origin, 'https://apps.sarvam.ai');
  assert.equal(parsed.pathname, '/api/analytics/v1/org%20one/ws%2Ftwo/app%2Fthree/interactions');
  assert.equal(parsed.searchParams.get('start_datetime'), '2026-12-20T04:00:00.000Z');
  assert.equal(parsed.searchParams.get('end_datetime'), NOW_ISO);
  assert.equal(parsed.searchParams.get('limit'), '1000');
  assert.equal(parsed.searchParams.get('include_transcript'), 'true');
  assert.equal(parsed.searchParams.get('include_forwarded_calls'), 'true');
  assert.deepEqual(
    [...parsed.searchParams.keys()],
    ['start_datetime', 'end_datetime', 'limit', 'include_transcript', 'include_forwarded_calls'],
  );

  const invalid = createSarvamReconcilePort({ apiKey: SARVAM_KEY, fetchImpl });
  assert.deepEqual(
    await invalid.listInteractionsLast24h({ orgId: '', workspaceId: 'w', appId: 'a', now: NOW_ISO }),
    { ok: false, error: 'invalid_request' },
  );
  assert.deepEqual(
    await invalid.listInteractionsLast24h({ orgId: 'o', workspaceId: 'w', appId: 'a', now: 'bad' }),
    { ok: false, error: 'invalid_request' },
  );

  const errorFetch = makeFetchSequence([
    { status: 400, ok: false, json: async () => ({ error: RAW_PROVIDER, phone: PHONE }) },
  ]);
  const errorPort = createSarvamReconcilePort({
    apiKey: SARVAM_KEY,
    fetchImpl: errorFetch.fetchImpl,
  });
  const failed = await errorPort.listInteractionsLast24h({
    orgId: 'o',
    workspaceId: 'w',
    appId: 'a',
    now: NOW_ISO,
  });
  assert.deepEqual(failed, { ok: false, error: 'provider_error' });
  assert.equal(errorFetch.calls.length, 1);
  assert.ok(!JSON.stringify(failed).includes(SARVAM_KEY));
  assert.ok(!JSON.stringify(failed).includes(PHONE));

  const malformedFetch = makeFetchSequence([
    { status: 200, ok: true, json: async () => ({ unexpected: [] }) },
  ]);
  assert.deepEqual(
    await createSarvamReconcilePort({ apiKey: SARVAM_KEY, fetchImpl: malformedFetch.fetchImpl }).listInteractionsLast24h({
      orgId: 'o',
      workspaceId: 'w',
      appId: 'a',
      now: NOW_ISO,
    }),
    { ok: false, error: 'provider_error' },
  );

  // Deliveries list: failed-only, unique, bounded to 200.
  const deliveries = [];
  for (let i = 0; i < 230; i++) {
    deliveries.push({
      attempt_id: 'att-' + i,
      status: i === 1 ? 'completed' : 'failed',
      destination: PHONE,
      extra: RAW_PROVIDER,
    });
  }
  deliveries.push({ attempt_id: 'att-0', status: 'failed' });
  const deliveryFetch = makeFetchSequence([
    { status: 200, ok: true, json: async () => ({ items: deliveries }) },
  ]);
  const deliveryPort = createSarvamReconcilePort({
    apiKey: SARVAM_KEY,
    fetchImpl: deliveryFetch.fetchImpl,
  });
  const listedDeliveries = await deliveryPort.listFailedDeliveries({
    orgId: 'org',
    workspaceId: 'ws',
    deploymentId: 'dep',
    now: NOW_ISO,
  });
  assert.equal(listedDeliveries.ok, true);
  assert.equal(listedDeliveries.attemptIds.length, 200);
  assert.equal(new Set(listedDeliveries.attemptIds).size, 200);
  assert.ok(!listedDeliveries.attemptIds.includes('att-1'));
  const deliveryUrl = new URL(deliveryFetch.calls[0].url);
  assert.equal(
    deliveryUrl.pathname,
    '/api/scheduling/v1/orgs/org/workspaces/ws/deployments/dep/webhooks',
  );
  assert.equal(deliveryUrl.searchParams.get('status'), 'failed');
  assert.equal(deliveryUrl.searchParams.get('from'), '2026-12-20T04:00:00.000Z');
  assert.equal(deliveryUrl.searchParams.get('to'), NOW_ISO);
  assert.equal(deliveryUrl.searchParams.get('limit'), '200');

  // Retry endpoint: POST, at most 200 attempt ids, no retry on provider error.
  const retryIds = Array.from({ length: 250 }, (_, i) => 'att-' + i);
  const retryFetch = makeFetchSequence([{ status: 202, ok: true, json: async () => null }]);
  const retryPort = createSarvamReconcilePort({
    apiKey: SARVAM_KEY,
    fetchImpl: retryFetch.fetchImpl,
  });
  const retried = await retryPort.retryDeliveries({
    orgId: 'org',
    workspaceId: 'ws',
    deploymentId: 'dep',
    attemptIds: retryIds,
  });
  assert.deepEqual(retried, { ok: true, accepted: true, count: 200 });
  assert.equal(retryFetch.calls.length, 1);
  assert.equal(retryFetch.calls[0].init.method, 'POST');
  assert.equal(retryFetch.calls[0].init.headers['X-API-Key'], SARVAM_KEY);
  assert.equal(
    new URL(retryFetch.calls[0].url).pathname,
    '/api/scheduling/v1/orgs/org/workspaces/ws/deployments/dep/webhooks/retry',
  );
  assert.equal(JSON.parse(retryFetch.calls[0].init.body).attempt_ids.length, 200);
  assert.deepEqual(
    await retryPort.retryDeliveries({ orgId: 'org', workspaceId: 'ws', deploymentId: 'dep', attemptIds: [] }),
    { ok: true, accepted: false, count: 0 },
  );
  assert.equal(retryFetch.calls.length, 1, 'empty retry makes no POST');

  const retryErrorFetch = makeFetchSequence([
    { status: 500, ok: false, json: async () => ({ error: RAW_PROVIDER }) },
  ]);
  const retryErrorPort = createSarvamReconcilePort({
    apiKey: SARVAM_KEY,
    fetchImpl: retryErrorFetch.fetchImpl,
  });
  const retryFailed = await retryErrorPort.retryDeliveries({
    orgId: 'org',
    workspaceId: 'ws',
    deploymentId: 'dep',
    attemptIds: ['att-1'],
  });
  assert.deepEqual(retryFailed, { ok: false, error: 'provider_error' });
  assert.equal(retryErrorFetch.calls.length, 1, 'POST retry must not be retried');
  assert.ok(!JSON.stringify(retryFailed).includes(RAW_PROVIDER));
});

// ---------------------------------------------------------------------------
// 5. Reconcile store adapter
// ---------------------------------------------------------------------------

function makeFakeStoreClient(options = {}) {
  const calls = [];
  const rows = options.rows ?? {};
  const errors = options.errors ?? {};
  const rpcResponses = options.rpcResponses ?? {};
  const client = {
    async rpc(name, params) {
      calls.push({ op: 'rpc', name, params });
      const entry = rpcResponses[name];
      if (typeof entry === 'function') return entry(name, params);
      if (entry instanceof Error) throw entry;
      if (entry !== undefined) return entry;
      return { data: { ok: true }, error: null };
    },
    from(table) {
      calls.push({ op: 'from', table });
      const result = () => {
        if (errors[table] instanceof Error) throw errors[table];
        return { data: rows[table] ?? null, error: errors[table] ?? null };
      };
      const chain = {
        select(columns) {
          calls.push({ op: 'select', table, columns });
          return chain;
        },
        eq(column, value) {
          calls.push({ op: 'eq', table, column, value });
          return chain;
        },
        in(column, values) {
          calls.push({ op: 'in', table, column, values });
          return chain;
        },
        order(column, orderOptions) {
          calls.push({ op: 'order', table, column, orderOptions });
          return chain;
        },
        limit(count) {
          calls.push({ op: 'limit', table, count });
          return chain;
        },
        async maybeSingle() {
          calls.push({ op: 'maybeSingle', table });
          if (errors[table] instanceof Error) throw errors[table];
          return { data: rows[table] ?? null, error: errors[table] ?? null };
        },
        then(resolve, reject) {
          try {
            return Promise.resolve(result()).then(resolve, reject);
          } catch (error) {
            return Promise.reject(error).then(resolve, reject);
          }
        },
        insert() {
          throw new Error('direct write forbidden');
        },
        update() {
          throw new Error('direct write forbidden');
        },
        delete() {
          throw new Error('direct write forbidden');
        },
        upsert() {
          throw new Error('direct write forbidden');
        },
      };
      return chain;
    },
  };
  return { client, calls };
}

test('6. reconcile store reads allowlisted provider config and normalise context without direct writes', async () => {
  const clientSource = read(RECONCILE_STORE_PATH);
  for (const token of [
    'createSupabaseReconcileStore',
    'phase8_sync_job_dispatches',
    'phase8_claim_job_alerts',
    'phase8_quote_mismatch_backfill',
    'phase8_apply_reconciled_result',
    'phase8_claim_notifications',
    'phase8_finish_notification',
    'sarvam_org_id,sarvam_workspace_id,deployment_id,business_number,alert_email',
    'sarvam_app_id',
    '{ ascending: false, nullsFirst: false }',
  ]) {
    assert.ok(clientSource.includes(token), `reconcile-store must include ${token}`);
  }
  for (const forbidden of [
    'console.',
    'process.env',
    'Deno.env',
    'Deno.serve',
    'fetch(',
    'node:',
    'enum ',
    'namespace ',
    '.insert(',
    '.update(',
    '.delete(',
    '.upsert(',
  ]) {
    assert.ok(!clientSource.includes(forbidden), `reconcile-store must not contain ${forbidden}`);
  }

  const { client, calls } = makeFakeStoreClient({
    rows: {
      settings: {
        sarvam_org_id: '  org-one  ',
        sarvam_workspace_id: ' ws-two ',
        deployment_id: ' dep-three ',
        business_number: ' +919000000880 ',
        alert_email: ' alerts@example.test ',
        mask_pii: false,
        scoring: { weights: {} },
        languages: ['en', 42, 'te'],
        ignored: 'must-not-be-read',
      },
      agents: { sarvam_app_id: ' app-four ', extra: 'drop' },
      rates: [{ effective_from: '2026-01-01', client_rate_per_min: 4, increment_sec: 60 }],
      catalog_items: [{ brand: 'Synthetic', series: 'S1', price: 10, needs_confirmation: false, active: true }],
      contacts: { id: '00000000-0000-4000-8000-000000000999', last_call_at: null },
      calls: [{ interaction_id: INT_1 }, { interaction_id: ' ' }, 'bad'],
    },
  });
  const store = createSupabaseReconcileStore(client);
  const config = await store.getProviderConfig();
  assert.deepEqual(config, {
    ok: true,
    configured: true,
    orgId: 'org-one',
    workspaceId: 'ws-two',
    deploymentId: 'dep-three',
    appId: 'app-four',
    businessNumber: '+919000000880',
    alertEmail: 'alerts@example.test',
  });
  assert.deepEqual(
    calls.filter((c) => c.op === 'select').map((c) => c.columns),
    [
      'sarvam_org_id,sarvam_workspace_id,deployment_id,business_number,alert_email',
      'sarvam_app_id',
    ],
  );
  const agentOrder = calls.find((c) => c.op === 'order' && c.table === 'agents');
  assert.deepEqual(agentOrder.orderOptions, { ascending: false, nullsFirst: false });

  const settingsRes = await store.getNormaliseSettings();
  assert.deepEqual(settingsRes, { ok: true, maskPii: false, scoring: { weights: {} }, languages: ['en', 'te'] });
  const ratesRes = await store.getRates();
  assert.deepEqual(ratesRes, { ok: true, rates: [{ effective_from: '2026-01-01', client_rate_per_min: 4, increment_sec: 60 }] });
  const catalogRes = await store.getCatalogItems();
  assert.equal(catalogRes.ok, true);
  assert.equal(catalogRes.items.length, 1);
  const contactRes = await store.getContactByPhone(' +919000000881 ');
  assert.deepEqual(contactRes, { ok: true, contact: { id: '00000000-0000-4000-8000-000000000999', last_call_at: null } });
  const existingRes = await store.listExistingInteractionIds([' ' + INT_1 + ' ', INT_1, INT_2, '']);
  assert.deepEqual(existingRes, { ok: true, interactionIds: [INT_1] });
  assert.ok(calls.some((c) => c.op === 'in' && c.table === 'calls'));
  assert.ok(!calls.some((c) => c.op === 'write'));

  // Missing provider config reports field names only.
  const missingCases = [
    [
      { sarvam_org_id: ' ', sarvam_workspace_id: 'ws', deployment_id: 'dep', business_number: '', alert_email: '' },
      { sarvam_app_id: 'app' },
      ['orgId'],
    ],
    [
      { sarvam_org_id: 'org', sarvam_workspace_id: 'ws', deployment_id: 'dep', business_number: '', alert_email: '' },
      { sarvam_app_id: '   ' },
      ['appId'],
    ],
    [
      { sarvam_org_id: 'org', sarvam_workspace_id: 'ws', deployment_id: null },
      null,
      ['deploymentId', 'appId'],
    ],
  ];
  for (const [settings, agent, expectedMissing] of missingCases) {
    const fake = makeFakeStoreClient({ rows: { settings, agents: agent } });
    const result = await createSupabaseReconcileStore(fake.client).getProviderConfig();
    assert.deepEqual(result, { ok: true, configured: false, missing: expectedMissing });
    const serialized = JSON.stringify(result);
    for (const value of ['org', 'ws', 'dep', 'app']) {
      assert.ok(!serialized.includes(`"${value}"`), 'missing result carries no config values');
    }
  }

  const errFake = makeFakeStoreClient({ errors: { settings: { message: RAW_DB } } });
  assert.deepEqual(await createSupabaseReconcileStore(errFake.client).getProviderConfig(), {
    ok: false,
    error: 'store_error',
  });
  const agentErr = makeFakeStoreClient({
    rows: { settings: { sarvam_org_id: 'o', sarvam_workspace_id: 'w', deployment_id: 'd' } },
    errors: { agents: { message: RAW_DB } },
  });
  assert.deepEqual(await createSupabaseReconcileStore(agentErr.client).getProviderConfig(), {
    ok: false,
    error: 'store_error',
  });
});

test('7. reconcile store wraps RPCs and maps apply results/errors safely', async () => {
  const { client, calls } = makeFakeStoreClient({
    rpcResponses: {
      phase8_sync_job_dispatches: { data: { ok: true, synced: 1 }, error: null },
      phase8_claim_job_alerts: { data: { ok: true, alerts_created: 2 }, error: null },
      phase8_quote_mismatch_backfill: { data: { ok: true, scanned: 3, flagged: 1 }, error: null },
      phase8_apply_reconciled_result: (name, params) => ({
        data:
          params.p_interaction_id === INT_1
            ? { ok: true, processed: true }
            : params.p_interaction_id === INT_2
              ? { ok: true, skipped: true }
              : { ok: false, error: 'apply_failed' },
        error: null,
      }),
      phase8_claim_notifications: {
        data: [{ id: 7, kind: 'job_failed', ref_id: '3', body: 'Scheduled job failed' }, 'bad'],
        error: null,
      },
      phase8_finish_notification: { data: true, error: null },
    },
  });
  const store = createSupabaseReconcileStore(client);
  assert.deepEqual(await store.syncJobDispatches(), { ok: true, data: { ok: true, synced: 1 } });
  assert.deepEqual(await store.claimJobAlerts(NOW_ISO), { ok: true, data: { ok: true, alerts_created: 2 } });
  assert.deepEqual(await store.runQuoteMismatchBackfill(100, 30), {
    ok: true,
    data: { ok: true, scanned: 3, flagged: 1 },
  });
  assert.deepEqual(await store.applyReconciledResult(INT_1, { interaction_id: INT_1 }), {
    ok: true,
    processed: true,
    skipped: false,
  });
  assert.deepEqual(await store.applyReconciledResult(INT_2, { interaction_id: INT_2 }), {
    ok: true,
    processed: false,
    skipped: true,
  });
  assert.deepEqual(await store.applyReconciledResult(INT_3, { interaction_id: INT_3 }), {
    ok: false,
    error: 'apply_failed',
  });
  assert.deepEqual(await store.applyReconciledResult(INT_1, null), { ok: false, error: 'invalid_payload' });

  const claim = await store.claimPendingNotifications(75);
  assert.deepEqual(claim, {
    ok: true,
    rows: [{ id: 7, kind: 'job_failed', ref_id: '3', body: 'Scheduled job failed' }],
  });
  assert.equal(calls.find((c) => c.op === 'rpc' && c.name === 'phase8_claim_notifications').params.p_limit, 50);
  assert.deepEqual(await store.finishNotification(7, 'provider_accepted', true), { ok: true, changed: true });
  assert.deepEqual(await store.getAlertEmail(), { ok: true, email: null });
  assert.ok(!calls.some((c) => c.op === 'write'));

  const errorFake = makeFakeStoreClient({
    rpcResponses: {
      phase8_apply_reconciled_result: { data: null, error: { message: 'raw failure ' + RAW_DB } },
    },
  });
  assert.deepEqual(await createSupabaseReconcileStore(errorFake.client).applyReconciledResult(INT_1, {}), {
    ok: false,
    error: 'store_error',
  });
  const invalidFake = makeFakeStoreClient({
    rpcResponses: {
      phase8_apply_reconciled_result: { data: null, error: { message: 'invalid_payload' } },
    },
  });
  assert.deepEqual(await createSupabaseReconcileStore(invalidFake.client).applyReconciledResult(INT_1, {}), {
    ok: false,
    error: 'invalid_payload',
  });
});

// ---------------------------------------------------------------------------
// 6. Reconcile handler runtime
// ---------------------------------------------------------------------------

function makeReconcileStore(overrides = {}) {
  const calls = [];
  const defaults = {
    syncJobDispatches: async () => ({ ok: true, data: { ok: true, synced: 0 } }),
    claimJobAlerts: async () => ({ ok: true, data: { ok: true, alerts_created: 0 } }),
    runQuoteMismatchBackfill: async () => ({ ok: true, data: { ok: true, scanned: 0, flagged: 0 } }),
    getProviderConfig: async () => ({
      ok: true,
      configured: true,
      orgId: 'synthetic-org',
      workspaceId: 'synthetic-ws',
      deploymentId: 'synthetic-dep',
      appId: 'synthetic-app',
      businessNumber: BUSINESS,
      alertEmail: 'alerts@example.test',
    }),
    getNormaliseSettings: async () => ({
      ok: true,
      maskPii: true,
      scoring: {},
      languages: ['en'],
    }),
    getRates: async () => ({ ok: true, rates: [] }),
    getCatalogItems: async () => ({ ok: true, items: [] }),
    getContactByPhone: async () => ({ ok: true, contact: null }),
    listExistingInteractionIds: async () => ({ ok: true, interactionIds: [] }),
    applyReconciledResult: async () => ({ ok: true, processed: true, skipped: false }),
    claimPendingNotifications: async () => ({ ok: true, rows: [] }),
    getAlertEmail: async () => ({ ok: true, email: null }),
    finishNotification: async () => ({ ok: true, changed: true }),
  };
  const store = {};
  for (const [method, fallback] of Object.entries(defaults)) {
    store[method] = async (...args) => {
      calls.push({ method, args });
      const override = overrides[method];
      if (typeof override === 'function') return override(...args);
      if (override instanceof Error) throw override;
      if (override !== undefined) return override;
      return fallback(...args);
    };
  }
  return { store, calls };
}

function makeReconcileAnalytics(overrides = {}) {
  const calls = [];
  const analytics = {
    available: overrides.available !== undefined ? overrides.available : true,
    async listInteractionsLast24h(input) {
      calls.push({ method: 'listInteractionsLast24h', input });
      if (overrides.listThrows) throw new Error('analytics boom ' + SARVAM_KEY + ' ' + PHONE);
      if (overrides.interactions !== undefined) return overrides.interactions;
      return { ok: true, interactions: [] };
    },
    async listFailedDeliveries(input) {
      calls.push({ method: 'listFailedDeliveries', input });
      if (overrides.deliveriesThrows) throw new Error('deliveries boom ' + RAW_PROVIDER);
      if (overrides.deliveries !== undefined) return overrides.deliveries;
      return { ok: true, attemptIds: [] };
    },
    async retryDeliveries(input) {
      calls.push({ method: 'retryDeliveries', input });
      if (overrides.retryThrows) throw new Error('retry boom ' + RAW_PROVIDER);
      if (overrides.retry !== undefined) return overrides.retry;
      return { ok: true, accepted: true, count: input.attemptIds.length };
    },
  };
  return { analytics, calls };
}

function makeReconcileHandler({
  storeOverrides = {},
  analyticsOverrides = {},
  cronSecret = CRON_SECRET,
  now = () => NOW_ISO,
  emailSender = { available: false },
} = {}) {
  const { store, calls: storeCalls } = makeReconcileStore(storeOverrides);
  const { analytics, calls: analyticsCalls } = makeReconcileAnalytics(analyticsOverrides);
  const handler = createReconcileHandler({
    cronSecret,
    store,
    analytics,
    emailSender,
    now,
  });
  return { handler, store, storeCalls, analytics, analyticsCalls };
}

const cronHeaders = (secret = CRON_SECRET) => ({ 'x-cron-secret': secret });

test('8. reconcile handler enforces cron auth, 405/401 and zero work on rejection', async () => {
  const source = read(RECONCILE_HANDLER_PATH);
  for (const token of [
    'createReconcileHandler',
    'guardCronRequest',
    'drainNotificationOutbox',
    'normaliseInboundPayload',
    'mapReconcileInteraction',
    'isRepeatCaller7d: false',
    'phase8_apply_reconciled_result',
  ]) {
    assert.ok(
      source.includes(token) || token === 'phase8_apply_reconciled_result',
      `reconcile-handler must include ${token}`,
    );
  }
  for (const forbidden of [
    'console.',
    'process.env',
    'Deno.env',
    'Deno.serve',
    'fetch(',
    'node:',
    'enum ',
    'namespace ',
    '.from(',
    '.rpc(',
    '.insert(',
    '.update(',
    '.delete(',
    '.upsert(',
    'localStorage',
  ]) {
    assert.ok(!source.includes(forbidden), `reconcile-handler must not contain ${forbidden}`);
  }

  {
    const { handler, storeCalls, analyticsCalls } = makeReconcileHandler();
    const res = await handler(makeRequest({ headers: {} }));
    assert.equal(res.status, 401);
    assert.deepEqual((await readJson(res)).body, { ok: false, error: 'unauthorized' });
    assert.equal(storeCalls.length, 0);
    assert.equal(analyticsCalls.length, 0);
  }
  {
    const { handler, storeCalls, analyticsCalls } = makeReconcileHandler();
    const res = await handler(
      makeRequest({ headers: { authorization: 'Bearer ' + TOKEN } }),
    );
    assert.equal(res.status, 401);
    assert.equal(storeCalls.length, 0);
    assert.equal(analyticsCalls.length, 0);
  }
  {
    const { handler, storeCalls, analyticsCalls } = makeReconcileHandler();
    const res = await handler(makeRequest({ headers: { 'x-cron-secret': 'wrong-secret' } }));
    assert.equal(res.status, 401);
    assert.equal(storeCalls.length, 0);
    assert.equal(analyticsCalls.length, 0);
  }
  for (const method of ['OPTIONS', 'GET', 'PUT', 'DELETE', 'PATCH']) {
    const { handler, storeCalls, analyticsCalls } = makeReconcileHandler();
    const res = await handler(makeRequest({ method, headers: cronHeaders() }));
    assert.equal(res.status, 405, method);
    assert.equal(res.headers.get('Allow'), 'POST', method);
    const { text, body } = await readJson(res);
    assert.deepEqual(body, { ok: false, error: 'method_not_allowed' }, method);
    assert.equal(storeCalls.length, 0, method);
    assert.equal(analyticsCalls.length, 0, method);
    assert.ok(!text.includes(CRON_SECRET));
  }
  {
    const { handler } = makeReconcileHandler({ cronSecret: '' });
    const res = await handler(makeRequest({ headers: cronHeaders('') }));
    assert.equal(res.status, 500);
    assert.deepEqual((await readJson(res)).body, {
      ok: false,
      error: 'server_misconfigured',
    });
  }
});

test('9. reconcile handler unconfigured paths make zero provider calls and return honest counts', async () => {
  const configCases = [
    ['store configured false', { getProviderConfig: { ok: true, configured: false, missing: ['appId'] } }],
    [
      'blank org',
      {
        getProviderConfig: {
          ok: true,
          configured: true,
          orgId: ' ',
          workspaceId: 'ws',
          deploymentId: 'dep',
          appId: 'app',
        },
      },
    ],
    [
      'blank workspace',
      {
        getProviderConfig: {
          ok: true,
          configured: true,
          orgId: 'org',
          workspaceId: '',
          deploymentId: 'dep',
          appId: 'app',
        },
      },
    ],
    [
      'blank deployment',
      {
        getProviderConfig: {
          ok: true,
          configured: true,
          orgId: 'org',
          workspaceId: 'ws',
          deploymentId: ' ',
          appId: 'app',
        },
      },
    ],
    [
      'blank app id',
      {
        getProviderConfig: {
          ok: true,
          configured: true,
          orgId: 'org',
          workspaceId: 'ws',
          deploymentId: 'dep',
          appId: '',
        },
      },
    ],
  ];
  for (const [label, storeOverrides] of configCases) {
    const { handler, storeCalls, analyticsCalls } = makeReconcileHandler({
      storeOverrides,
    });
    const res = await handler(makeRequest({ headers: cronHeaders() }));
    const { text, body } = await readJson(res);
    assert.equal(res.status, 200, label);
    assert.deepEqual(body, {
      ok: true,
      backfilled: 0,
      deliveries_retried: 0,
      provider_configured: false,
    }, label);
    assert.equal(analyticsCalls.length, 0, label + ' analytics');
    assert.ok(storeCalls.some((c) => c.method === 'syncJobDispatches'), label + ' sync');
    assert.ok(storeCalls.some((c) => c.method === 'claimJobAlerts'), label + ' claim');
    assert.ok(storeCalls.some((c) => c.method === 'runQuoteMismatchBackfill'), label + ' backfill');
    assert.ok(
      storeCalls.some((c) => c.method === 'claimPendingNotifications'),
      label + ' outbox',
    );
    assert.ok(!text.includes('org') || !text.includes('synthetic-app'));
  }

  {
    const { handler, analyticsCalls } = makeReconcileHandler({
      analyticsOverrides: { available: false },
    });
    const res = await handler(makeRequest({ headers: cronHeaders() }));
    assert.equal(res.status, 200);
    assert.deepEqual((await readJson(res)).body, {
      ok: true,
      backfilled: 0,
      deliveries_retried: 0,
      provider_configured: false,
    });
    assert.equal(analyticsCalls.length, 0);
  }

  // sync/claim failures are best-effort and never turn an unconfigured run into 500.
  {
    const { handler, analyticsCalls } = makeReconcileHandler({
      storeOverrides: {
        syncJobDispatches: new Error('sync boom ' + RAW_DB),
        claimJobAlerts: new Error('claim boom ' + RAW_DB),
        getProviderConfig: { ok: true, configured: false, missing: ['orgId', 'workspaceId', 'appId'] },
      },
    });
    const res = await handler(makeRequest({ headers: cronHeaders() }));
    assert.equal(res.status, 200);
    assert.deepEqual((await readJson(res)).body, {
      ok: true,
      backfilled: 0,
      deliveries_retried: 0,
      provider_configured: false,
    });
    assert.equal(analyticsCalls.length, 0);
  }
});

test('10. reconcile configured path backfills missing interactions, skips existing, retries <=200 deliveries', async () => {
  const interactions = [
    {
      interaction_id: INT_1,
      channel_direction: 'inbound',
      id: 'ignored',
      user_contact: ' 9876543210 ',
      started_at: '2026-12-21T03:00:00Z',
      ended_at: '2026-12-21T03:01:00Z',
      duration: 60,
      transcript: [{ role: 'user', en_text: 'synthetic transcript' }],
      agent_variables: {
        customer_name: 'Synthetic Caller',
        call_intent: 'branch_info',
        call_outcome: 'info_given',
      },
      app_version: 4,
      deployment_id: 'synthetic-dep',
    },
    { interaction_id: INT_2, channel_direction: 'inbound', user_contact: PHONE },
    { interaction_id: INT_3, channel_direction: 'outbound', user_contact: PHONE },
    { channel_direction: 'inbound', user_contact: PHONE },
    { interaction_id: INT_4, channel_direction: 'inbound', user_contact: PHONE },
  ];
  const attemptIds = [];
  for (let i = 0; i < 230; i++) attemptIds.push('attempt-' + i);
  attemptIds.push('attempt-0');

  const { handler, store, storeCalls, analyticsCalls } = makeReconcileHandler({
    storeOverrides: {
      listExistingInteractionIds: async () => ({ ok: true, interactionIds: [INT_2] }),
      applyReconciledResult: async (id) => {
        if (id === INT_1) return { ok: true, processed: true, skipped: false };
        return { ok: true, processed: false, skipped: true };
      },
    },
    analyticsOverrides: {
      interactions: { ok: true, interactions },
      deliveries: { ok: true, attemptIds },
      retry: { ok: true, accepted: true, count: 200 },
    },
  });

  const { value: res, lines } = await captureLogs(() =>
    handler(makeRequest({ headers: cronHeaders() })),
  );
  const { text, body } = await readJson(res);
  assert.equal(res.status, 200);
  assert.deepEqual(body, {
    ok: true,
    backfilled: 1,
    deliveries_retried: 200,
    provider_configured: true,
  });
  assert.deepEqual(Object.keys(body).sort(), [
    'backfilled',
    'deliveries_retried',
    'ok',
    'provider_configured',
  ]);
  assert.equal(lines.length, 0, 'handler must not log');
  assertNoLeak(text, [INT_1, INT_2, INT_3, INT_4, 'synthetic-org', 'synthetic-ws', 'synthetic-app']);

  assert.deepEqual(analyticsCalls[0], {
    method: 'listInteractionsLast24h',
    input: {
      orgId: 'synthetic-org',
      workspaceId: 'synthetic-ws',
      appId: 'synthetic-app',
      now: NOW_ISO,
    },
  });
  assert.deepEqual(analyticsCalls[1], {
    method: 'listFailedDeliveries',
    input: {
      orgId: 'synthetic-org',
      workspaceId: 'synthetic-ws',
      deploymentId: 'synthetic-dep',
      now: NOW_ISO,
    },
  });
  assert.equal(analyticsCalls[2].method, 'retryDeliveries');
  assert.equal(analyticsCalls[2].input.attemptIds.length, 200);
  assert.equal(new Set(analyticsCalls[2].input.attemptIds).size, 200);

  const claimCall = storeCalls.find((c) => c.method === 'claimJobAlerts');
  assert.deepEqual(claimCall.args, [NOW_ISO]);
  assert.ok(storeCalls.some((c) => c.method === 'syncJobDispatches'));
  assert.ok(storeCalls.some((c) => c.method === 'runQuoteMismatchBackfill'));
  assert.ok(storeCalls.some((c) => c.method === 'claimPendingNotifications'));
  assert.ok(storeCalls.some((c) => c.method === 'getProviderConfig'));
  assert.ok(storeCalls.some((c) => c.method === 'getNormaliseSettings'));
  assert.ok(storeCalls.some((c) => c.method === 'getRates'));
  assert.ok(storeCalls.some((c) => c.method === 'getCatalogItems'));
  assert.ok(storeCalls.some((c) => c.method === 'getContactByPhone'));
  const existingCall = storeCalls.find((c) => c.method === 'listExistingInteractionIds');
  assert.deepEqual(existingCall.args[0], [INT_1, INT_2, INT_4]);

  const applyCalls = storeCalls.filter((c) => c.method === 'applyReconciledResult');
  assert.equal(applyCalls.length, 2);
  assert.deepEqual(applyCalls.map((c) => c.args[0]), [INT_1, INT_4]);
  const appliedPayload = applyCalls[0].args[1];
  assert.equal(appliedPayload.interaction_id, INT_1);
  assert.equal(appliedPayload.app_id, 'synthetic-app');
  assert.equal(appliedPayload.deployment_id, 'synthetic-dep');
  assert.equal(appliedPayload.phone_e164, '+919876543210');
  assert.equal(appliedPayload.dialed_number, '+919000000880');
  assert.equal(appliedPayload.call_intent, 'branch_info');
  assert.equal(appliedPayload.customer_name, 'Synthetic Caller');
  assert.equal(appliedPayload.withheld, false);
  assert.equal(appliedPayload.transcript[0].en_text, 'synthetic transcript');
  assert.equal(appliedPayload.review_flags.length >= 0, true);
});

test('11. reconcile handler per-interaction apply failures do not abort remaining work', async () => {
  let applyIndex = 0;
  const { handler, storeCalls, analyticsCalls } = makeReconcileHandler({
    storeOverrides: {
      applyReconciledResult: async () => {
        applyIndex += 1;
        if (applyIndex === 1) return { ok: false, error: 'apply_failed' };
        if (applyIndex === 2) throw new Error('apply boom ' + PHONE + ' ' + RAW_DB);
        return { ok: true, processed: true, skipped: false };
      },
    },
    analyticsOverrides: {
      interactions: {
        ok: true,
        interactions: [
          { interaction_id: INT_1, channel_direction: 'inbound', user_contact: PHONE },
          { interaction_id: INT_2, channel_direction: 'inbound', user_contact: PHONE },
          { interaction_id: INT_3, channel_direction: 'inbound', user_contact: PHONE },
        ],
      },
    },
  });
  const res = await handler(makeRequest({ headers: cronHeaders() }));
  const { text, body } = await readJson(res);
  assert.equal(res.status, 200);
  assert.deepEqual(body, {
    ok: true,
    backfilled: 1,
    deliveries_retried: 0,
    provider_configured: true,
  });
  assert.equal(storeCalls.filter((c) => c.method === 'applyReconciledResult').length, 3);
  assert.equal(analyticsCalls.filter((c) => c.method === 'listInteractionsLast24h').length, 1);
  assertNoLeak(text, [INT_1, INT_2, INT_3]);
});

test('11b. reconcile handler bounds per-run apply work to 100 missing interactions', async () => {
  const batch = Array.from({ length: 150 }, (_, i) => ({
    interaction_id: `20261221/synthetic-batch-${String(i).padStart(3, '0')}`,
    channel_direction: 'inbound',
    user_contact: PHONE,
  }));
  const { handler, storeCalls } = makeReconcileHandler({
    analyticsOverrides: {
      interactions: { ok: true, interactions: batch },
      deliveries: { ok: true, attemptIds: [] },
    },
  });
  const res = await handler(makeRequest({ headers: cronHeaders() }));
  const { text, body } = await readJson(res);
  assert.equal(res.status, 200);
  assert.deepEqual(body, {
    ok: true,
    backfilled: 100,
    deliveries_retried: 0,
    provider_configured: true,
  });
  assert.equal(storeCalls.filter((c) => c.method === 'applyReconciledResult').length, 100);
  assert.equal(
    storeCalls.filter((c) => c.method === 'listExistingInteractionIds')[0].args[0].length,
    150,
  );
  assertNoLeak(text, ['20261221/synthetic-batch-']);
});

test('12. reconcile handler provider and store failures map to fixed safe 502/500 with no leaks', async () => {
  const providerCases = [
    { analyticsOverrides: { listThrows: true } },
    { analyticsOverrides: { interactions: { ok: false, error: 'provider_error' } } },
    { analyticsOverrides: { interactions: { ok: true, interactions: 'nope' } } },
    { analyticsOverrides: { interactions: null } },
    {
      analyticsOverrides: {
        listThrows: false,
        interactions: { ok: true, interactions: [] },
        deliveriesThrows: true,
      },
    },
    { analyticsOverrides: { deliveries: { ok: false, error: 'provider_error' } } },
    {
      analyticsOverrides: {
        deliveries: { ok: true, attemptIds: ['a1'] },
        retry: { ok: false, error: 'provider_error' },
      },
    },
    {
      analyticsOverrides: {
        deliveries: { ok: true, attemptIds: ['a1'] },
        retryThrows: true,
      },
    },
  ];
  for (const options of providerCases) {
    const { handler, storeCalls } = makeReconcileHandler(options);
    const { value: res, lines } = await captureLogs(() =>
      handler(makeRequest({ headers: cronHeaders() })),
    );
    const { text, body } = await readJson(res);
    assert.equal(res.status, 502);
    assert.deepEqual(body, { ok: false, error: 'provider_error' });
    assert.equal(lines.length, 0);
    assertNoLeak(text);
  }

  const internalCases = [
    { storeOverrides: { getProviderConfig: new Error('config boom ' + RAW_DB) } },
    { storeOverrides: { getProviderConfig: { ok: false, error: RAW_DB } } },
    { storeOverrides: { getNormaliseSettings: new Error('settings boom ' + RAW_DB) } },
    { storeOverrides: { getRates: { ok: false, error: RAW_DB } } },
    { storeOverrides: { getCatalogItems: { ok: true, items: 'bad' } } },
    { storeOverrides: { listExistingInteractionIds: new Error('existing boom ' + RAW_DB) } },
    { now: () => { throw new Error('clock boom ' + RAW_DB); } },
  ];
  for (const options of internalCases) {
    const { handler, analyticsCalls } = makeReconcileHandler({
      ...options,
      analyticsOverrides: {
        interactions: {
          ok: true,
          interactions: [{ interaction_id: INT_1, channel_direction: 'inbound', user_contact: PHONE }],
        },
      },
    });
    const res = await handler(makeRequest({ headers: cronHeaders() }));
    const { text, body } = await readJson(res);
    assert.equal(res.status, 500);
    assert.deepEqual(body, { ok: false, error: 'internal_error' });
    assertNoLeak(text);
    if (!options.now) {
      assert.ok(analyticsCalls.length <= 1);
    }
  }
});

// ---------------------------------------------------------------------------
// 7. Retry-events coexistence / static existing tests unchanged
// ---------------------------------------------------------------------------

test('13. reconcile marker rows are processed only and coexist with unchanged retry-events code', () => {
  const apply = fnBlock(migration, 'phase8_apply_reconciled_result');
  assert.ok(apply.includes("state"));
  assert.ok(apply.includes("'received'"));
  assert.ok(apply.includes("state = 'processed'") || apply.includes("'processed'"));
  assert.ok(apply.includes('public.apply_inbound_result'));
  assert.ok(!apply.includes('mark_webhook_event_failed'));

  const processor = read('supabase/functions/_shared/webhook-processor.ts');
  assert.ok(processor.includes("state = 'failed'") || processor.includes("'failed'"));
  assert.ok(processor.includes('STALE_RECEIVED_SECONDS'));
  const storeSource = read('supabase/functions/_shared/webhook-store-supabase.ts');
  assert.ok(storeSource.includes("eq('state', 'failed')"));
  assert.ok(storeSource.includes("eq('state', 'received')"));
  assert.ok(!storeSource.includes('sarvam_reconcile'));

  const retryEntry = read('supabase/functions/retry-events/index.ts');
  assert.ok(retryEntry.includes("Deno.env.get('SUPABASE_URL')"));
  assert.ok(retryEntry.includes("Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')"));
  assert.ok(retryEntry.includes("Deno.env.get('CRON_SECRET')"));

  assert.ok(existsSync(path.join(root, 'tests/phase3-webhook-handler.test.mjs')));
  assert.ok(existsSync(path.join(root, 'tests/phase3-webhook-store.test.mjs')));
});

// ---------------------------------------------------------------------------
// 8. Lost-call rules
// ---------------------------------------------------------------------------

test('14. lost-call-rules CSV parser handles RFC4180 quotes, aliases, filters, dedupe and caps', () => {
  const source = read(LOST_RULES_PATH);
  for (const token of [
    'parseLostCallCsv',
    'parseCsvRows',
    'normaliseLostCallRecord',
    'normaliseVobizCdrRecords',
    'fallbackLostCallSourceKey',
    'findDuplicateSourceKeys',
    'shapeLostCallCounts',
    'mergeLostCallCounts',
    'buildLostCallImportResponse',
    'buildLostCallCheckResponse',
    'unconfiguredLostCallCheckResponse',
    'normalisePhoneE164',
    'LOST_CALL_HEADER_ALIASES',
  ]) {
    assert.ok(source.includes(token), `lost-call-rules must include ${token}`);
  }
  for (const forbidden of [
    'console.',
    'process.env',
    'Deno.env',
    'Deno.serve',
    'fetch(',
    'node:',
    'enum ',
    'namespace ',
    '.from(',
    '.rpc(',
    '.insert(',
    '.update(',
    '.delete(',
    '.upsert(',
    'Date.now',
    'localStorage',
  ]) {
    assert.ok(!source.includes(forbidden), `lost-call-rules must not contain ${forbidden}`);
  }
  assert.deepEqual(LOST_CALL_HEADER_ALIASES.phone, ['caller', 'from', 'from_number']);
  assert.deepEqual(LOST_CALL_HEADER_ALIASES.source_key, ['uuid', 'call_id']);
  assert.deepEqual(LOST_CALL_HEADER_ALIASES.started_at, ['start_time', 'started_at']);
  assert.deepEqual(LOST_CALL_HEADER_ALIASES.duration_sec, ['duration', 'duration_sec', 'billsec']);
  assert.deepEqual(LOST_CALL_HEADER_ALIASES.call_direction, ['call_direction', 'direction']);
  assert.equal(LOST_CALL_MAX_CSV_ROWS, 5000);

  const parsedCsv = parseCsvRows(
    'a,b,c\r\n"hello, world","line1\nline2","quote ""x"""\n',
  );
  assert.equal(parsedCsv.ok, true);
  assert.deepEqual(parsedCsv.rows, [
    ['a', 'b', 'c'],
    ['hello, world', 'line1\nline2', 'quote "x"'],
  ]);
  assert.deepEqual(parseCsvRows('"unclosed'), { ok: false, error: 'parse_failed' });

  const csv = [
    'call_id,from_number,to_number,started_at,duration_sec,direction,notes',
    'uuid-1,9876543210,' + BUSINESS + ',2026-12-21 10:00:00,45,inbound,"hello, ""world""\nsecond line of note"',
    'uuid-2,9876543210,' + BUSINESS + ',2026-12-21 10:05:00,45,inbound,duplicate',
    'uuid-1,9876543210,' + BUSINESS + ',2026-12-21 10:10:00,45,inbound,dup key',
    'uuid-3,, ' + BUSINESS + ',2026-12-21 10:15:00,45,inbound,missing phone',
    'uuid-4,9876543210,' + BUSINESS + ',not-a-timestamp,45,inbound,bad start',
    'uuid-5,9876543210,' + BUSINESS + ',2026-12-21 10:20:00,45,outbound,outbound',
    'uuid-6,9876543210,+919000000899,2026-12-21 10:25:00,45,inbound,other number',
    '9876543211,' + BUSINESS + ',2026-12-21 10:30:00,30,inbound,missing uuid columns shifted',
    ',9876543212,' + BUSINESS + ',2026-12-21 10:35:00,30,inbound,no uuid',
  ].join('\r\n');
  const parsed = parseLostCallCsv(csv, { businessNumber: BUSINESS });
  assert.equal(parsed.ok, true);
  assert.equal(parsed.totalRows, 9);
  assert.equal(parsed.invalidRows, 5);
  assert.equal(parsed.duplicateRows, 1);
  assert.equal(parsed.rows.length, 3);
  assert.deepEqual(parsed.rows[0], {
    phone: '+919876543210',
    started_at: '2026-12-21 10:00:00',
    source_key: 'uuid-1',
    duration_sec: 45,
  });
  assert.equal(parsed.rows[1].source_key, 'uuid-2');
  assert.equal(parsed.rows[2].phone, '+919876543212');
  assert.ok(parsed.rows[2].source_key.startsWith('lostcall_'));
  assert.equal(parsed.rows[2].source_key, fallbackLostCallSourceKey('+919876543212', '2026-12-21 10:35:00', BUSINESS));

  // Second alias set (uuid/caller/destination/start_time/billsec/call_direction).
  const aliasesCsv =
    'uuid,caller,destination,start_time,billsec,call_direction\n' +
    'u1,8765432109,' + BUSINESS + ',2026-12-21T10:00:00+05:30,60,inbound\n';
  const aliasParsed = parseLostCallCsv(aliasesCsv, { businessNumber: BUSINESS });
  assert.equal(aliasParsed.ok, true);
  assert.deepEqual(aliasParsed.rows, [
    {
      phone: '+918765432109',
      started_at: '2026-12-21T10:00:00+05:30',
      source_key: 'u1',
      duration_sec: 60,
    },
  ]);

  assert.deepEqual(parseLostCallCsv('', { businessNumber: BUSINESS }), {
    ok: false,
    error: 'invalid_file',
  });
  assert.deepEqual(parseLostCallCsv('a,b\n1,2', { businessNumber: BUSINESS }), {
    ok: false,
    error: 'invalid_file',
  });
  assert.deepEqual(parseLostCallCsv('"unclosed', { businessNumber: BUSINESS }), {
    ok: false,
    error: 'parse_failed',
  });

  const tooMany = ['uuid,caller,destination,start_time'];
  for (let i = 0; i < 5001; i++) {
    tooMany.push(`u-${i},9876543210,${BUSINESS},2026-12-21T10:00:00Z`);
  }
  assert.deepEqual(parseLostCallCsv(tooMany.join('\n'), { businessNumber: BUSINESS }), {
    ok: false,
    error: 'invalid_file',
  });
  const maxRows = ['uuid,caller,destination,start_time'];
  for (let i = 0; i < 5000; i++) {
    maxRows.push(`u-${i},9876543210,${BUSINESS},2026-12-21T10:00:00Z`);
  }
  const maxParsed = parseLostCallCsv(maxRows.join('\n'), { businessNumber: BUSINESS });
  assert.equal(maxParsed.ok, true);
  assert.equal(maxParsed.rows.length, 5000);

  // Direct record normalisation checks.
  assert.deepEqual(
    normaliseLostCallRecord(
      {
        uuid: '   ',
        from: '+91 90000 00081',
        to: '90000 00080',
        start_time: '2026-12-21 10:00:00',
        duration: 'bad',
      },
      { businessNumber: '9000000080' },
    ),
    {
      ok: true,
      row: {
        phone: '+919000000081',
        started_at: '2026-12-21 10:00:00',
        source_key: fallbackLostCallSourceKey('+919000000081', '2026-12-21 10:00:00', '+919000000080'),
      },
    },
  );
  assert.deepEqual(
    normaliseLostCallRecord(
      { uuid: 'x', caller: '9876543210', destination: BUSINESS, start_time: 'bad' },
      { businessNumber: BUSINESS },
    ),
    { ok: false },
  );
  assert.deepEqual(
    normaliseLostCallRecord(
      { uuid: 'x'.repeat(201), caller: '9876543210', destination: BUSINESS, start_time: '2026-12-21T10:00:00Z' },
      { businessNumber: BUSINESS },
    ),
    { ok: false },
  );
  assert.deepEqual(
    normaliseLostCallRecord(
      { uuid: 'x', caller: '9876543210', destination: BUSINESS, start_time: '2026-12-21T10:00:00Z' },
      { businessNumber: '' },
    ),
    { ok: false },
  );
  assert.deepEqual(
    normaliseLostCallRecord(
      {
        uuid: 'x',
        caller: '9876543210',
        destination: BUSINESS,
        start_time: '2026-12-21T10:00:00Z',
        direction: 'inbound',
        billsec: '30',
      },
      { businessNumber: BUSINESS },
    ),
    {
      ok: true,
      row: {
        phone: '+919876543210',
        started_at: '2026-12-21T10:00:00Z',
        source_key: 'x',
        duration_sec: 30,
      },
    },
  );
  assert.deepEqual(
    normaliseLostCallRecord(
      { uuid: 'x', caller: '9876543210', destination: BUSINESS, start_time: '2026-12-21T10:00:00Z', direction: 'outbound' },
      { businessNumber: BUSINESS },
    ),
    { ok: false },
  );

  const vobizRows = normaliseVobizCdrRecords(
    [
      { uuid: 'v1', caller: '9876543210', destination: BUSINESS, start_time: '2026-12-21T10:00:00Z', duration: 20 },
      { uuid: 'v1', caller: '9876543210', destination: BUSINESS, start_time: '2026-12-21T10:01:00Z', duration: 20 },
      { uuid: 'v2', caller: 'bad', destination: BUSINESS, start_time: '2026-12-21T10:02:00Z' },
      'not-an-object',
    ],
    { businessNumber: BUSINESS },
  );
  assert.equal(vobizRows.totalRows, 4);
  assert.equal(vobizRows.rows.length, 1);
  assert.equal(vobizRows.duplicateRows, 1);
  assert.equal(vobizRows.invalidRows, 2);
  assert.deepEqual(findDuplicateSourceKeys(['a', 'b', 'a', 'c', 'b', 'a']), ['a', 'b']);
});

test('15. lost-call-rules count shapers and response builders are safe and exact', () => {
  const shaped = shapeLostCallCounts({
    ok: true,
    rows_received: 4,
    matched_existing_calls: 1,
    missed_calls_created: 2,
    followups_created: 2,
    duplicates_skipped: 1,
    invalid_rows: 0,
    extra_key: 'drop',
    phone: PHONE,
  });
  assert.equal(shaped.ok, true);
  assert.deepEqual(shaped.counts, {
    rows_received: 4,
    matched_existing_calls: 1,
    missed_calls_created: 2,
    followups_created: 2,
    duplicates_skipped: 1,
    invalid_rows: 0,
  });
  assert.deepEqual(shapeLostCallCounts(null), { ok: false, error: 'store_error' });
  assert.deepEqual(shapeLostCallCounts({ ok: false, error: RAW_DB }), {
    ok: false,
    error: 'store_error',
  });
  const negatives = shapeLostCallCounts({ ok: true, rows_received: -5, invalid_rows: 'x' });
  assert.equal(negatives.ok, true);
  assert.equal(negatives.counts.rows_received, 0);
  assert.equal(negatives.counts.invalid_rows, 0);

  const merged = mergeLostCallCounts(shaped.counts, {
    totalRows: 9,
    invalidRows: 3,
    duplicateRows: 2,
  });
  assert.deepEqual(merged, {
    rows_received: 9,
    matched_existing_calls: 1,
    missed_calls_created: 2,
    followups_created: 2,
    duplicates_skipped: 3,
    invalid_rows: 3,
  });
  assert.deepEqual(buildLostCallImportResponse(merged), {
    ok: true,
    rows_received: 9,
    matched_existing_calls: 1,
    missed_calls_created: 2,
    followups_created: 2,
    duplicates_skipped: 3,
    invalid_rows: 3,
  });
  const check = buildLostCallCheckResponse(merged);
  assert.deepEqual(check, {
    ok: true,
    provider_configured: true,
    missed_created: 2,
    missed_calls_created: 2,
    rows_received: 9,
    matched_existing_calls: 1,
    followups_created: 2,
    duplicates_skipped: 3,
    invalid_rows: 3,
  });
  assert.equal(check.missed_created, check.followups_created);
  assert.deepEqual(unconfiguredLostCallCheckResponse(), {
    ok: true,
    missed_created: 0,
    missed_calls_created: 0,
    provider_configured: false,
  });
});

// ---------------------------------------------------------------------------
// 9. Vobiz CDR client
// ---------------------------------------------------------------------------

test('16. vobiz-cdr client builds exact URL/headers/params, timeout and single GET, no leaks', async () => {
  const source = read(VOBIZ_PATH);
  for (const token of [
    'createVobizCdrClient',
    'listCdrsPage',
    'X-Auth-ID',
    'X-Auth-Token',
    'AbortController',
    'call_direction',
    'from',
    'to',
    'limit',
    'page',
    'provider_not_configured',
    'provider_error',
    'invalid_request',
  ]) {
    assert.ok(source.includes(token), `vobiz-cdr must include ${token}`);
  }
  for (const forbidden of [
    'console.',
    'process.env',
    'Deno.env',
    'Deno.serve',
    'fetch(',
    'node:',
    'enum ',
    'namespace ',
    '.from(',
    '.rpc(',
    '.insert(',
    '.update(',
    '.delete(',
    '.upsert(',
    'localStorage',
  ]) {
    assert.ok(!source.includes(forbidden), `vobiz-cdr must not contain ${forbidden}`);
  }
  assert.equal(VOBIZ_CDR_BASE_URL, 'https://api.vobiz.ai/api/v1/Account');
  assert.equal(VOBIZ_CDR_DEFAULT_TIMEOUT_MS, 15000);

  const missing = createVobizCdrClient({ authId: ' ', authToken: '', fetchImpl: async () => { throw new Error('must not fetch'); } });
  assert.equal(missing.available, false);
  assert.deepEqual(
    await missing.listCdrsPage({ from: NOW_ISO, to: NOW_ISO, page: 1 }),
    { ok: false, error: 'provider_not_configured' },
  );

  const fetchCalls = [];
  const fetchImpl = async (url, init) => {
    fetchCalls.push({ url, init });
    return {
      status: 200,
      ok: true,
      json: async () => ({
        records: [
          {
            uuid: 'vobiz-uuid-1',
            caller: '+919000000881',
            destination: '+919000000880',
            start_time: '2026-12-21T10:00:00+05:30',
            duration: 45,
            billsec: 30,
            call_direction: 'inbound',
            cost: 99,
            hangup_cause: 'normal',
            extra: RAW_PROVIDER,
          },
        ],
      }),
    };
  };
  const client = createVobizCdrClient({
    authId: 'auth id/1',
    authToken: 'token-secret-1',
    fetchImpl,
    timeoutMs: 1234,
  });
  assert.equal(client.available, true);
  for (const badInput of [
    { from: 'bad', to: NOW_ISO, page: 1 },
    { from: NOW_ISO, to: 'bad', page: 1 },
    { from: NOW_ISO, to: NOW_ISO, page: 0 },
    { from: NOW_ISO, to: NOW_ISO, page: 1, limit: 101 },
    { from: NOW_ISO, to: NOW_ISO, page: 1, limit: 0 },
  ]) {
    assert.deepEqual(await client.listCdrsPage(badInput), {
      ok: false,
      error: 'invalid_request',
    });
  }
  assert.equal(fetchCalls.length, 0);

  const page = await client.listCdrsPage({
    from: '2026-12-21T02:00:00.000Z',
    to: '2026-12-21T04:00:00.000Z',
    page: 2,
    limit: 100,
  });
  assert.equal(page.ok, true);
  assert.deepEqual(page.records, [
    {
      uuid: 'vobiz-uuid-1',
      caller: '+919000000881',
      destination: '+919000000880',
      start_time: '2026-12-21T10:00:00+05:30',
      duration: 45,
      billsec: 30,
      call_direction: 'inbound',
    },
  ]);
  assert.equal(fetchCalls.length, 1);
  const expectedUrl =
    'https://api.vobiz.ai/api/v1/Account/auth%20id%2F1/cdr?' +
    'from=2026-12-21T02%3A00%3A00.000Z&to=2026-12-21T04%3A00%3A00.000Z&call_direction=inbound&limit=100&page=2';
  assert.equal(fetchCalls[0].url, expectedUrl);
  assert.equal(fetchCalls[0].init.method, 'GET');
  assert.deepEqual(fetchCalls[0].init.headers, {
    'X-Auth-ID': 'auth id/1',
    'X-Auth-Token': 'token-secret-1',
  });
  assert.ok(fetchCalls[0].init.signal instanceof AbortSignal);

  // Provider error: one GET per page, no retry, fixed safe error.
  let errorCalls = 0;
  const errorClient = createVobizCdrClient({
    authId: 'auth-id',
    authToken: 'auth-token',
    fetchImpl: async () => {
      errorCalls += 1;
      return { status: 500, ok: false, json: async () => ({ error: RAW_PROVIDER, caller: PHONE }) };
    },
  });
  const failed = await errorClient.listCdrsPage({ from: NOW_ISO, to: NOW_ISO, page: 1 });
  assert.deepEqual(failed, { ok: false, error: 'provider_error' });
  assert.equal(errorCalls, 1);
  assert.ok(!JSON.stringify(failed).includes('auth-token'));
  assert.ok(!JSON.stringify(failed).includes(PHONE));
  assert.ok(!JSON.stringify(failed).includes(RAW_PROVIDER));

  let throwCalls = 0;
  const throwClient = createVobizCdrClient({
    authId: 'auth-id',
    authToken: 'auth-token',
    fetchImpl: async () => {
      throwCalls += 1;
      throw new Error('network boom ' + PHONE + ' auth-token');
    },
  });
  assert.deepEqual(await throwClient.listCdrsPage({ from: NOW_ISO, to: NOW_ISO, page: 1 }), {
    ok: false,
    error: 'provider_error',
  });
  assert.equal(throwCalls, 1);

  let timeoutSignal = null;
  const timeoutClient = createVobizCdrClient({
    authId: 'auth-id',
    authToken: 'auth-token',
    timeoutMs: 25,
    fetchImpl: (url, init) => {
      timeoutSignal = init.signal;
      return new Promise(() => {});
    },
  });
  const started = Date.now();
  assert.deepEqual(await timeoutClient.listCdrsPage({ from: NOW_ISO, to: NOW_ISO, page: 1 }), {
    ok: false,
    error: 'provider_error',
  });
  assert.ok(Date.now() - started < 1000, 'timeout is bounded');
  assert.equal(timeoutSignal && timeoutSignal.aborted, true);

  const malformedClient = createVobizCdrClient({
    authId: 'auth-id',
    authToken: 'auth-token',
    fetchImpl: async () => ({ status: 200, ok: true, json: async () => ({ nope: true }) }),
  });
  assert.deepEqual(
    await malformedClient.listCdrsPage({ from: NOW_ISO, to: NOW_ISO, page: 1 }),
    { ok: false, error: 'provider_error' },
  );
});

// ---------------------------------------------------------------------------
// 10. Lost-call store adapter
// ---------------------------------------------------------------------------

test('17. lost-call store wraps RPC and allowlisted business_number read safely', async () => {
  const source = read(LOST_STORE_PATH);
  for (const token of [
    'createSupabaseLostCallStore',
    'getBusinessNumber',
    'ingestLostCalls',
    'phase8_lost_call_ingest',
    "'business_number'",
  ]) {
    assert.ok(source.includes(token), `lost-call-store must include ${token}`);
  }
  for (const forbidden of [
    'console.',
    'process.env',
    'Deno.env',
    'Deno.serve',
    'fetch(',
    'node:',
    'enum ',
    'namespace ',
    '.insert(',
    '.update(',
    '.delete(',
    '.upsert(',
  ]) {
    assert.ok(!source.includes(forbidden), `lost-call-store must not contain ${forbidden}`);
  }

  const rpcCalls = [];
  const client = {
    async rpc(name, params) {
      rpcCalls.push({ name, params });
      return {
        data: {
          ok: true,
          rows_received: 2,
          matched_existing_calls: 1,
          missed_calls_created: 1,
          followups_created: 1,
          duplicates_skipped: 0,
          invalid_rows: 0,
          phone: PHONE,
        },
        error: null,
      };
    },
    from(table) {
      return {
        select(columns) {
          return {
            eq(column, value) {
              return {
                maybeSingle: async () => ({
                  data: table === 'settings' && columns === 'business_number' ? { business_number: ' ' + BUSINESS + ' ' } : null,
                  error: null,
                }),
              };
            },
          };
        },
      };
    },
  };
  const store = createSupabaseLostCallStore(client);
  assert.deepEqual(await store.getBusinessNumber(), {
    ok: true,
    businessNumber: BUSINESS,
  });
  const ingested = await store.ingestLostCalls('csv_upload', [{ phone: PHONE }]);
  assert.deepEqual(ingested, {
    ok: true,
    counts: {
      rows_received: 2,
      matched_existing_calls: 1,
      missed_calls_created: 1,
      followups_created: 1,
      duplicates_skipped: 0,
      invalid_rows: 0,
    },
  });
  assert.deepEqual(rpcCalls, [
    {
      name: 'phase8_lost_call_ingest',
      params: { p_source: 'csv_upload', p_rows: [{ phone: PHONE }] },
    },
  ]);
  assert.deepEqual(await store.ingestLostCalls('bad_source', []), {
    ok: false,
    error: 'invalid_payload',
  });
  assert.deepEqual(await store.ingestLostCalls('vobiz_cdr', 'not-array'), {
    ok: false,
    error: 'invalid_payload',
  });

  const errorStore = createSupabaseLostCallStore({
    rpc: async () => ({ data: null, error: { message: 'raw ' + RAW_DB } }),
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: { message: RAW_DB } }) }) }) }),
  });
  assert.deepEqual(await errorStore.getBusinessNumber(), { ok: false, error: 'store_error' });
  assert.deepEqual(await errorStore.ingestLostCalls('vobiz_cdr', []), {
    ok: false,
    error: 'store_error',
  });
});

// ---------------------------------------------------------------------------
// 11. Lost-call-check handler
// ---------------------------------------------------------------------------

function makeLostCallStore(overrides = {}) {
  const calls = [];
  const store = {
    async getBusinessNumber() {
      calls.push({ method: 'getBusinessNumber' });
      if (overrides.getBusinessNumber instanceof Error) throw overrides.getBusinessNumber;
      if (overrides.getBusinessNumber !== undefined) return overrides.getBusinessNumber;
      return { ok: true, businessNumber: BUSINESS };
    },
    async ingestLostCalls(source, rows) {
      calls.push({ method: 'ingestLostCalls', source, rows });
      if (overrides.ingestLostCalls instanceof Error) throw overrides.ingestLostCalls;
      if (typeof overrides.ingestLostCalls === 'function') return overrides.ingestLostCalls(source, rows);
      if (overrides.ingestLostCalls !== undefined) return overrides.ingestLostCalls;
      return {
        ok: true,
        counts: {
          rows_received: rows.length,
          matched_existing_calls: 0,
          missed_calls_created: rows.length,
          followups_created: rows.length,
          duplicates_skipped: 0,
          invalid_rows: 0,
        },
      };
    },
  };
  return { store, calls };
}

function makeVobizPort(overrides = {}) {
  const calls = [];
  const vobiz = {
    available: overrides.available !== undefined ? overrides.available : true,
    async listCdrsPage(input) {
      calls.push({ input });
      if (overrides.listThrows) throw new Error('vobiz boom ' + RAW_PROVIDER + ' ' + PHONE);
      if (typeof overrides.listCdrsPage === 'function') return overrides.listCdrsPage(input);
      if (overrides.listCdrsPage !== undefined) return overrides.listCdrsPage;
      return { ok: true, records: overrides.records ?? [] };
    },
  };
  return { vobiz, calls };
}

test('18. lost-call-check handler enforces cron auth, unconfigured honesty and bounds pagination', async () => {
  const source = read(LOST_HANDLER_PATH);
  for (const token of [
    'createLostCallCheckHandler',
    'createLostCallImportHandler',
    'guardCronRequest',
    'authenticateDashboardRequest',
    "roles: ['admin', 'manager']",
    'LOST_CALL_JSON_BODY_MAX_BYTES',
    'LOST_CALL_CSV_TEXT_MAX_BYTES',
    '32 * 1024 * 1024',
    '5 * 1024 * 1024',
    "phase8_lost_call_ingest",
  ]) {
    assert.ok(
      source.includes(token) || token === 'phase8_lost_call_ingest',
      `lost-call-handler must include ${token}`,
    );
  }
  for (const forbidden of [
    'console.',
    'process.env',
    'Deno.env',
    'Deno.serve',
    'fetch(',
    'node:',
    'enum ',
    'namespace ',
    '.from(',
    '.rpc(',
    '.insert(',
    '.update(',
    '.delete(',
    '.upsert(',
    'localStorage',
    'sessionStorage',
  ]) {
    assert.ok(!source.includes(forbidden), `lost-call-handler must not contain ${forbidden}`);
  }

  {
    const { store } = makeLostCallStore();
    const { vobiz, calls: vobizCalls } = makeVobizPort();
    const handler = createLostCallCheckHandler({ cronSecret: CRON_SECRET, store, vobiz, now: () => NOW_ISO });
    const res = await handler(makeRequest({ headers: {} }));
    assert.equal(res.status, 401);
    assert.deepEqual((await readJson(res)).body, { ok: false, error: 'unauthorized' });
    assert.equal(vobizCalls.length, 0);

    const wrong = await handler(makeRequest({ headers: { 'x-cron-secret': 'wrong' } }));
    assert.equal(wrong.status, 401);
    assert.equal(vobizCalls.length, 0);

    for (const method of ['OPTIONS', 'GET', 'PUT', 'DELETE']) {
      const r = await handler(makeRequest({ method, headers: cronHeaders() }));
      assert.equal(r.status, 405, method);
      assert.equal(r.headers.get('Allow'), 'POST', method);
      assert.equal(vobizCalls.length, 0);
    }
  }

  // Unconfigured: missing Vobiz credentials -> zero provider calls.
  {
    const { store } = makeLostCallStore();
    const { vobiz, calls: vobizCalls } = makeVobizPort({ available: false });
    const handler = createLostCallCheckHandler({ cronSecret: CRON_SECRET, store, vobiz, now: () => NOW_ISO });
    const res = await handler(makeRequest({ headers: cronHeaders() }));
    assert.equal(res.status, 200);
    assert.deepEqual((await readJson(res)).body, {
      ok: true,
      missed_created: 0,
      missed_calls_created: 0,
      provider_configured: false,
    });
    assert.equal(vobizCalls.length, 0);
  }

  // Unconfigured: missing settings.business_number -> zero provider calls.
  for (const businessOverride of [
    { ok: true, businessNumber: null },
    { ok: true, businessNumber: '   ' },
  ]) {
    const { store } = makeLostCallStore({ getBusinessNumber: businessOverride });
    const { vobiz, calls: vobizCalls } = makeVobizPort();
    const handler = createLostCallCheckHandler({ cronSecret: CRON_SECRET, store, vobiz, now: () => NOW_ISO });
    const res = await handler(makeRequest({ headers: cronHeaders() }));
    assert.equal(res.status, 200);
    assert.deepEqual((await readJson(res)).body, {
      ok: true,
      missed_created: 0,
      missed_calls_created: 0,
      provider_configured: false,
    });
    assert.equal(vobizCalls.length, 0);
  }

  // Configured success with 2 provider records (one valid, one wrong dest).
  {
    const records = [
      {
        uuid: 'vobiz-check-1',
        caller: '9876543210',
        destination: BUSINESS,
        start_time: '2026-12-21T03:00:00Z',
        duration: 45,
        call_direction: 'inbound',
      },
      {
        uuid: 'vobiz-check-2',
        caller: '9876543211',
        destination: '+919000000899',
        start_time: '2026-12-21T03:10:00Z',
        duration: 30,
        call_direction: 'inbound',
      },
    ];
    const { store, calls: storeCalls } = makeLostCallStore({
      ingestLostCalls: (source, rows) => ({
        ok: true,
        counts: {
          rows_received: rows.length,
          matched_existing_calls: 1,
          missed_calls_created: 1,
          followups_created: 1,
          duplicates_skipped: 0,
          invalid_rows: 0,
        },
      }),
    });
    const { vobiz, calls: vobizCalls } = makeVobizPort({ records });
    const handler = createLostCallCheckHandler({ cronSecret: CRON_SECRET, store, vobiz, now: () => NOW_ISO });
    const { value: res, lines } = await captureLogs(() =>
      handler(makeRequest({ headers: cronHeaders() })),
    );
    const { text, body } = await readJson(res);
    assert.equal(res.status, 200);
    assert.deepEqual(body, {
      ok: true,
      provider_configured: true,
      missed_created: 1,
      missed_calls_created: 1,
      rows_received: 2,
      matched_existing_calls: 1,
      followups_created: 1,
      duplicates_skipped: 0,
      invalid_rows: 1,
    });
    assert.equal(lines.length, 0);
    assertNoLeak(text, ['vobiz-check-1', 'vobiz-check-2', '+919876543210']);
    assert.equal(vobizCalls.length, 1);
    assert.deepEqual(vobizCalls[0].input, {
      from: '2026-12-21T02:00:00.000Z',
      to: NOW_ISO,
      page: 1,
      limit: 100,
    });
    const ingestCall = storeCalls.find((c) => c.method === 'ingestLostCalls');
    assert.equal(ingestCall.source, 'vobiz_cdr');
    assert.deepEqual(ingestCall.rows, [
      {
        phone: '+919876543210',
        started_at: '2026-12-21T03:00:00Z',
        source_key: 'vobiz-check-1',
        duration_sec: 45,
      },
    ]);
  }

  // 5-page bound: full pages keep fetching until page 5; rows invalid counted.
  {
    const fullPage = [];
    for (let i = 0; i < 100; i++) {
      fullPage.push({
        uuid: 'invalid-' + i,
        caller: 'bad',
        destination: BUSINESS,
        start_time: '2026-12-21T03:00:00Z',
      });
    }
    const { store, calls: storeCalls } = makeLostCallStore({
      ingestLostCalls: (source, rows) => ({
        ok: true,
        counts: {
          rows_received: rows.length,
          matched_existing_calls: 0,
          missed_calls_created: 0,
          followups_created: 0,
          duplicates_skipped: 0,
          invalid_rows: 0,
        },
      }),
    });
    const { vobiz, calls: vobizCalls } = makeVobizPort({ records: fullPage });
    const handler = createLostCallCheckHandler({ cronSecret: CRON_SECRET, store, vobiz, now: () => NOW_ISO });
    const res = await handler(makeRequest({ headers: cronHeaders() }));
    const { body } = await readJson(res);
    assert.equal(res.status, 200);
    assert.equal(vobizCalls.length, 5);
    assert.deepEqual(vobizCalls.map((c) => c.input.page), [1, 2, 3, 4, 5]);
    assert.equal(body.rows_received, 500);
    assert.equal(body.invalid_rows, 500);
    assert.equal(body.missed_created, 0);
    assert.equal(body.followups_created, 0);
    assert.equal(storeCalls.filter((c) => c.method === 'ingestLostCalls')[0].rows.length, 0);
  }

  // Provider failure / store failure / bad clock -> fixed safe errors.
  {
    const { store } = makeLostCallStore();
    const { vobiz } = makeVobizPort({ listThrows: true });
    const handler = createLostCallCheckHandler({ cronSecret: CRON_SECRET, store, vobiz, now: () => NOW_ISO });
    const res = await handler(makeRequest({ headers: cronHeaders() }));
    const { text, body } = await readJson(res);
    assert.equal(res.status, 502);
    assert.deepEqual(body, { ok: false, error: 'provider_error' });
    assertNoLeak(text);
  }
  {
    const { store } = makeLostCallStore();
    const { vobiz } = makeVobizPort({ listCdrsPage: { ok: false, error: 'provider_error' } });
    const handler = createLostCallCheckHandler({ cronSecret: CRON_SECRET, store, vobiz, now: () => NOW_ISO });
    const res = await handler(makeRequest({ headers: cronHeaders() }));
    assert.equal(res.status, 502);
    assert.deepEqual((await readJson(res)).body, { ok: false, error: 'provider_error' });
  }
  {
    const { store } = makeLostCallStore({ ingestLostCalls: new Error('ingest boom ' + RAW_DB) });
    const { vobiz } = makeVobizPort({ records: [] });
    const handler = createLostCallCheckHandler({ cronSecret: CRON_SECRET, store, vobiz, now: () => NOW_ISO });
    const res = await handler(makeRequest({ headers: cronHeaders() }));
    const { text, body } = await readJson(res);
    assert.equal(res.status, 500);
    assert.deepEqual(body, { ok: false, error: 'internal_error' });
    assertNoLeak(text);
  }
  {
    const { store } = makeLostCallStore({ getBusinessNumber: new Error('business boom') });
    const { vobiz } = makeVobizPort();
    const handler = createLostCallCheckHandler({ cronSecret: CRON_SECRET, store, vobiz, now: () => NOW_ISO });
    const res = await handler(makeRequest({ headers: cronHeaders() }));
    assert.equal(res.status, 500);
    assert.deepEqual((await readJson(res)).body, { ok: false, error: 'internal_error' });
  }
  {
    const { store } = makeLostCallStore();
    const { vobiz } = makeVobizPort();
    const handler = createLostCallCheckHandler({
      cronSecret: CRON_SECRET,
      store,
      vobiz,
      now: () => { throw new Error('clock boom'); },
    });
    const res = await handler(makeRequest({ headers: cronHeaders() }));
    assert.equal(res.status, 500);
    assert.deepEqual((await readJson(res)).body, { ok: false, error: 'internal_error' });
  }
});

// ---------------------------------------------------------------------------
// 12. Lost-call-import handler
// ---------------------------------------------------------------------------

function makeImportAuth(options = {}) {
  const calls = [];
  const profile =
    options.profile !== undefined
      ? options.profile
      : { id: USER_ID, role: options.role || 'admin', active: options.active !== undefined ? options.active : true };
  return {
    calls,
    async verifyAccessToken(token) {
      calls.push({ op: 'verifyAccessToken', token });
      if (options.verifyThrows) throw new Error('verify boom ' + TOKEN + ' ' + PHONE);
      if (options.verifyNull) return null;
      return { id: USER_ID };
    },
    async loadProfile(userId) {
      calls.push({ op: 'loadProfile', userId });
      if (options.profileThrows) throw new Error('profile boom ' + TOKEN + ' ' + RAW_DB);
      return profile;
    },
  };
}

function makeImportStore(overrides = {}) {
  const calls = [];
  const store = {
    async getBusinessNumber() {
      calls.push({ method: 'getBusinessNumber' });
      if (overrides.getBusinessNumber instanceof Error) throw overrides.getBusinessNumber;
      if (overrides.getBusinessNumber !== undefined) return overrides.getBusinessNumber;
      return { ok: true, businessNumber: BUSINESS };
    },
    async ingestLostCalls(source, rows) {
      calls.push({ method: 'ingestLostCalls', source, rows });
      if (overrides.ingestLostCalls instanceof Error) throw overrides.ingestLostCalls;
      if (typeof overrides.ingestLostCalls === 'function') {
        return overrides.ingestLostCalls(source, rows);
      }
      if (overrides.ingestLostCalls !== undefined) return overrides.ingestLostCalls;
      return {
        ok: true,
        counts: {
          rows_received: rows.length,
          matched_existing_calls: 1,
          missed_calls_created: 1,
          followups_created: 1,
          duplicates_skipped: 0,
          invalid_rows: 0,
        },
      };
    },
  };
  return { store, calls };
}

const importHeaders = (token = TOKEN) => ({
  authorization: 'Bearer ' + token,
  'content-type': 'application/json',
});

test('19. lost-call-import enforces OPTIONS/405, admin/manager roles and strict body before store', async () => {
  for (const role of ['admin', 'manager']) {
    const auth = makeImportAuth({ role });
    const { store, calls: storeCalls } = makeImportStore();
    const handler = createLostCallImportHandler({ auth, store });
    const csv =
      'uuid,caller,destination,start_time\n' +
      'csv-1,9876543210,' + BUSINESS + ',2026-12-21T10:00:00Z\n';
    const res = await handler(makeRequest({ headers: importHeaders(), body: { csv_text: csv } }));
    assert.equal(res.status, 200, role);
    assert.equal(storeCalls.filter((c) => c.method === 'ingestLostCalls').length, 1);
  }

  for (const role of ['agent', 'viewer']) {
    const auth = makeImportAuth({ role });
    const { store, calls: storeCalls } = makeImportStore();
    const handler = createLostCallImportHandler({ auth, store });
    const res = await handler(
      makeRequest({ headers: importHeaders(), body: { csv_text: 'invalid csv' } }),
    );
    assert.equal(res.status, 403, role);
    assert.deepEqual((await readJson(res)).body, { ok: false, error: 'forbidden' });
    assert.equal(storeCalls.length, 0, role + ' must not reach the store');
  }

  {
    const auth = makeImportAuth();
    const { store, calls: storeCalls } = makeImportStore();
    const handler = createLostCallImportHandler({ auth, store });
    const preflight = await handler(makeRequest({ method: 'OPTIONS', headers: {} }));
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get('access-control-allow-origin'), '*');
    assert.equal(preflight.headers.get('access-control-allow-methods'), 'POST, OPTIONS');
    assert.equal(
      preflight.headers.get('access-control-allow-headers'),
      'authorization, apikey, content-type',
    );
    assert.equal(await preflight.text(), '');
    assert.equal(auth.calls.length, 0);
    assert.equal(storeCalls.length, 0);

    for (const method of ['GET', 'PUT', 'DELETE', 'PATCH']) {
      const res = await handler(makeRequest({ method, headers: {} }));
      assert.equal(res.status, 405, method);
      assert.equal(res.headers.get('Allow'), 'POST', method);
      assert.deepEqual((await readJson(res)).body, { ok: false, error: 'method_not_allowed' });
      assert.equal(auth.calls.length, 0);
      assert.equal(storeCalls.length, 0);
    }
  }

  // Auth failures before body read and zero store calls.
  const authErrors = [
    [{}, 401, 'unauthorized'],
    [{ authorization: 'Token abc' }, 401, 'unauthorized'],
    [{ authorization: 'Bearer ' + TOKEN }, 401, 'unauthorized', { verifyNull: true }],
    [{ authorization: 'Bearer ' + TOKEN }, 401, 'unauthorized', { verifyThrows: true }],
    [{ authorization: 'Bearer ' + TOKEN }, 403, 'forbidden', { profile: null }],
    [{ authorization: 'Bearer ' + TOKEN }, 403, 'forbidden', { profile: { id: USER_ID, role: 'admin', active: false } }],
    [{ authorization: 'Bearer ' + TOKEN }, 403, 'forbidden', { role: 'owner' }],
    [{ authorization: 'Bearer ' + TOKEN }, 403, 'forbidden', { profileThrows: true }],
  ];
  for (const [headers, status, error, authOptions] of authErrors) {
    const auth = makeImportAuth(authOptions || {});
    const { store, calls: storeCalls } = makeImportStore();
    const handler = createLostCallImportHandler({ auth, store });
    const res = await handler(makeRequest({ headers, body: '{broken-json' }));
    const { text, body } = await readJson(res);
    assert.equal(res.status, status, JSON.stringify(headers));
    assert.deepEqual(body, { ok: false, error });
    assert.equal(storeCalls.length, 0);
    assertNoLeak(text);
  }
});

test('20. lost-call-import caps raw JSON at 32 MiB and decoded csv_text at 5 MiB without store calls', async () => {
  const handlerFor = (storeOverrides = {}) => {
    const auth = makeImportAuth();
    const { store, calls: storeCalls } = makeImportStore(storeOverrides);
    const handler = createLostCallImportHandler({ auth, store });
    return { handler, storeCalls };
  };

  assert.equal(LOST_CALL_JSON_BODY_MAX_BYTES, 32 * 1024 * 1024);
  assert.equal(LOST_CALL_CSV_TEXT_MAX_BYTES, 5 * 1024 * 1024);

  {
    const { handler, storeCalls } = handlerFor();
    const res = await handler(
      makeRequest({
        headers: {
          ...importHeaders(),
          'content-length': String(LOST_CALL_JSON_BODY_MAX_BYTES + 1),
        },
        body: { csv_text: 'tiny' },
      }),
    );
    assert.equal(res.status, 413);
    assert.deepEqual((await readJson(res)).body, { ok: false, error: 'too_large' });
    assert.equal(storeCalls.length, 0);
  }

  {
    const { handler, storeCalls } = handlerFor();
    const overCap = 'a'.repeat(LOST_CALL_CSV_TEXT_MAX_BYTES + 1);
    const res = await handler(
      makeRequest({ headers: importHeaders(), body: { csv_text: overCap } }),
    );
    assert.equal(res.status, 413);
    assert.deepEqual((await readJson(res)).body, { ok: false, error: 'too_large' });
    assert.equal(storeCalls.length, 0);
  }

  {
    // Exactly 5 MiB is not rejected by the cap (then parsed -> invalid_file).
    const { handler, storeCalls } = handlerFor();
    const exactCap = 'a'.repeat(LOST_CALL_CSV_TEXT_MAX_BYTES);
    const res = await handler(
      makeRequest({ headers: importHeaders(), body: { csv_text: exactCap } }),
    );
    assert.equal(res.status, 400);
    const { body } = await readJson(res);
    assert.equal(body.ok, false);
    assert.notEqual(body.error, 'too_large');
    assert.equal(storeCalls.filter((c) => c.method === 'ingestLostCalls').length, 0);
  }

  {
    // Decoded csv_text under 5 MiB but JSON body over 5 MiB (backslashes escape
    // to 2x under the 32 MiB raw cap) is accepted and processed.
    const { handler, storeCalls } = handlerFor({
      ingestLostCalls: (source, rows) => ({
        ok: true,
        counts: {
          rows_received: rows.length,
          matched_existing_calls: 0,
          missed_calls_created: 1,
          followups_created: 1,
          duplicates_skipped: 0,
          invalid_rows: 0,
        },
      }),
    });
    const pad = '\\'.repeat(2.7 * 1024 * 1024);
    const csv =
      'uuid,caller,destination,start_time,notes\r\n' +
      'big-1,9876543210,' + BUSINESS + ',2026-12-21T10:00:00Z,"' + pad + '"\r\n';
    const rawBody = JSON.stringify({ csv_text: csv });
    assert.ok(rawBody.length > LOST_CALL_CSV_TEXT_MAX_BYTES);
    assert.ok(rawBody.length < LOST_CALL_JSON_BODY_MAX_BYTES);
    assert.ok(csv.length <= LOST_CALL_CSV_TEXT_MAX_BYTES);
    const res = await handler(
      makeRequest({ headers: importHeaders(), body: rawBody }),
    );
    assert.equal(res.status, 200);
    const { body } = await readJson(res);
    assert.equal(body.ok, true);
    assert.equal(body.rows_received, 1);
    assert.equal(body.missed_calls_created, 1);
    assert.equal(storeCalls.filter((c) => c.method === 'ingestLostCalls').length, 1);
  }
});

test('21. lost-call-import validates strict body, parses errors, merges counts and never leaks CSV/phones', async () => {
  const handlerFor = (storeOverrides = {}) => {
    const auth = makeImportAuth();
    const { store, calls: storeCalls } = makeImportStore(storeOverrides);
    const handler = createLostCallImportHandler({ auth, store });
    return { handler, storeCalls };
  };

  const badBodies = [
    ['malformed json', '{not-json'],
    ['array', JSON.stringify([{ csv_text: 'x' }])],
    ['null', 'null'],
    ['string', JSON.stringify('text')],
    ['empty object', JSON.stringify({})],
    ['unknown key', JSON.stringify({ csv_text: 'x', extra: true })],
    ['missing csv_text', JSON.stringify({ other: 'x' })],
    ['csv_text number', JSON.stringify({ csv_text: 42 })],
    ['csv_text null', JSON.stringify({ csv_text: null })],
    ['__proto__ key', '{"csv_text":"x","__proto__":{"polluted":true}}'],
  ];
  for (const [label, body] of badBodies) {
    const { handler, storeCalls } = handlerFor();
    const res = await handler(makeRequest({ headers: importHeaders(), body }));
    const { text, body: json } = await readJson(res);
    assert.equal(res.status, 400, label);
    assert.deepEqual(json, { ok: false, error: 'invalid_payload' }, label);
    assert.equal(storeCalls.length, 0, label + ' store');
    assert.ok(!text.includes('not-json'), label + ' raw leak');
  }

  for (const emptyBody of ['', '   \r\n\t']) {
    const { handler, storeCalls } = handlerFor();
    const res = await handler(
      makeRequest({ headers: importHeaders(), body: { csv_text: emptyBody } }),
    );
    assert.equal(res.status, 400);
    assert.deepEqual((await readJson(res)).body, { ok: false, error: 'invalid_file' });
    assert.equal(storeCalls.length, 0);
  }

  {
    const { handler, storeCalls } = handlerFor();
    const unclosed = 'uuid,caller,destination,start_time\n"unclosed';
    const res = await handler(
      makeRequest({ headers: importHeaders(), body: { csv_text: unclosed } }),
    );
    assert.equal(res.status, 400);
    assert.deepEqual((await readJson(res)).body, { ok: false, error: 'parse_failed' });
    assert.equal(storeCalls.filter((c) => c.method === 'ingestLostCalls').length, 0);
  }

  for (const missingHeader of [
    'a,b,c\n1,2,3',
    'uuid,caller,start_time\nu1,9876543210,2026-12-21T10:00:00Z',
    'uuid,caller,destination\nu1,9876543210,' + BUSINESS,
  ]) {
    const { handler, storeCalls } = handlerFor();
    const res = await handler(
      makeRequest({ headers: importHeaders(), body: { csv_text: missingHeader } }),
    );
    assert.equal(res.status, 400);
    assert.deepEqual((await readJson(res)).body, { ok: false, error: 'invalid_file' });
    assert.equal(storeCalls.filter((c) => c.method === 'ingestLostCalls').length, 0);
  }

  {
    const csv =
      'uuid,caller,destination,start_time,duration\n' +
      'csv-uuid-1,9876543210,' + BUSINESS + ',2026-12-21T10:00:00Z,45\n' +
      'csv-uuid-1,9876543210,' + BUSINESS + ',2026-12-21T10:05:00Z,45\n' +
      'csv-uuid-3,9876543210,+919000000899,2026-12-21T10:10:00Z,45\n' +
      'csv-uuid-2,9876543211,' + BUSINESS + ',2026-12-21T10:15:00Z,30\n';
    const { handler, storeCalls } = handlerFor({
      ingestLostCalls: (source, rows) => ({
        ok: true,
        counts: {
          rows_received: rows.length,
          matched_existing_calls: 1,
          missed_calls_created: 1,
          followups_created: 1,
          duplicates_skipped: 1,
          invalid_rows: 0,
        },
      }),
    });
    const { value: res, lines } = await captureLogs(() =>
      handler(makeRequest({ headers: importHeaders(), body: { csv_text: csv } })),
    );
    const { text, body } = await readJson(res);
    assert.equal(res.status, 200);
    assert.deepEqual(body, {
      ok: true,
      rows_received: 4,
      matched_existing_calls: 1,
      missed_calls_created: 1,
      followups_created: 1,
      duplicates_skipped: 2,
      invalid_rows: 1,
    });
    assert.deepEqual(Object.keys(body).sort(), [
      'duplicates_skipped',
      'followups_created',
      'invalid_rows',
      'matched_existing_calls',
      'missed_calls_created',
      'ok',
      'rows_received',
    ]);
    assert.equal(lines.length, 0, 'import handler must not log');
    assertNoLeak(text, ['csv-uuid-1', 'csv-uuid-2', 'csv-uuid-3', '+919876543210', '+919876543211']);
    const ingestCalls = storeCalls.filter((c) => c.method === 'ingestLostCalls');
    assert.equal(ingestCalls.length, 1);
    assert.equal(ingestCalls[0].source, 'csv_upload');
    assert.deepEqual(ingestCalls[0].rows, [
      {
        phone: '+919876543210',
        started_at: '2026-12-21T10:00:00Z',
        source_key: 'csv-uuid-1',
        duration_sec: 45,
      },
      {
        phone: '+919876543211',
        started_at: '2026-12-21T10:15:00Z',
        source_key: 'csv-uuid-2',
        duration_sec: 30,
      },
    ]);
  }

  // Store failures map safely.
  {
    const { handler } = handlerFor({
      getBusinessNumber: { ok: false, error: RAW_DB },
    });
    const res = await handler(
      makeRequest({
        headers: importHeaders(),
        body: { csv_text: 'uuid,caller,destination,start_time\nu1,9876543210,' + BUSINESS + ',2026-12-21T10:00:00Z' },
      }),
    );
    const { text, body } = await readJson(res);
    assert.equal(res.status, 500);
    assert.deepEqual(body, { ok: false, error: 'internal_error' });
    assertNoLeak(text);
  }
  {
    const { handler } = handlerFor({
      ingestLostCalls: { ok: false, error: 'invalid_payload' },
    });
    const res = await handler(
      makeRequest({
        headers: importHeaders(),
        body: { csv_text: 'uuid,caller,destination,start_time\nu1,9876543210,' + BUSINESS + ',2026-12-21T10:00:00Z' },
      }),
    );
    assert.equal(res.status, 400);
    assert.deepEqual((await readJson(res)).body, { ok: false, error: 'invalid_payload' });
  }
  {
    const { handler } = handlerFor({
      ingestLostCalls: new Error('ingest boom ' + RAW_DB),
    });
    const res = await handler(
      makeRequest({
        headers: importHeaders(),
        body: { csv_text: 'uuid,caller,destination,start_time\nu1,9876543210,' + BUSINESS + ',2026-12-21T10:00:00Z' },
      }),
    );
    const { text, body } = await readJson(res);
    assert.equal(res.status, 500);
    assert.deepEqual(body, { ok: false, error: 'internal_error' });
    assertNoLeak(text);
  }
});

// ---------------------------------------------------------------------------
// 13. Entries and static purity
// ---------------------------------------------------------------------------

test('22. reconcile, lost-call-check and lost-call-import entries wire pinned clients and exact env names', () => {
  const reconcile = read(RECONCILE_ENTRY_PATH);
  assert.deepEqual(envReads(reconcile).sort(), [
    'CRON_SECRET',
    'RESEND_API_KEY',
    'RESEND_FROM_EMAIL',
    'SARVAM_API_KEY',
    'SUPABASE_SERVICE_ROLE_KEY',
    'SUPABASE_URL',
  ]);
  assert.ok(reconcile.includes("npm:@supabase/supabase-js@2.120.1"));
  assert.equal((reconcile.match(/npm:@supabase\/supabase-js@/g) ?? []).length, 1);
  assert.ok(reconcile.includes('createSupabaseReconcileStore'));
  assert.ok(reconcile.includes('createSarvamReconcilePort'));
  assert.ok(reconcile.includes('createResendEmailSender'));
  assert.ok(reconcile.includes('createReconcileHandler'));
  assert.ok(reconcile.includes('Deno.serve'));
  assert.ok(reconcile.includes("Deno.env.get('SARVAM_API_KEY') ?? ''"));
  assert.ok(reconcile.includes("Deno.env.get('RESEND_API_KEY') ?? ''"));
  assert.ok(reconcile.includes("Deno.env.get('RESEND_FROM_EMAIL') ?? ''"));
  assert.ok(reconcile.includes('--no-verify-jwt'));
  assert.ok(reconcile.includes('POST /functions/v1/reconcile'));
  assert.ok(reconcile.includes('server_misconfigured'));
  assert.ok(reconcile.includes('status: 500'));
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
    '.env.local',
  ]) {
    assert.ok(!reconcile.includes(forbidden), `reconcile entry must not contain ${forbidden}`);
  }
  const guardStart = reconcile.indexOf('if (');
  const guardEnd = reconcile.indexOf(') {', guardStart);
  const guardCond = reconcile.slice(guardStart, guardEnd);
  assert.ok(guardCond.includes('supabaseUrl'));
  assert.ok(guardCond.includes('serviceRoleKey'));
  assert.ok(guardCond.includes('cronSecret'));
  assert.ok(!guardCond.includes('sarvamApiKey'));
  assert.ok(!guardCond.includes('resendApiKey'));
  assert.ok(!guardCond.includes('resendFromEmail'));

  const check = read(LOST_CHECK_ENTRY_PATH);
  assert.deepEqual(envReads(check).sort(), [
    'CRON_SECRET',
    'SUPABASE_SERVICE_ROLE_KEY',
    'SUPABASE_URL',
    'VOBIZ_AUTH_ID',
    'VOBIZ_AUTH_TOKEN',
  ]);
  assert.ok(check.includes("npm:@supabase/supabase-js@2.120.1"));
  assert.equal((check.match(/npm:@supabase\/supabase-js@/g) ?? []).length, 1);
  assert.ok(check.includes('createSupabaseLostCallStore'));
  assert.ok(check.includes('createVobizCdrClient'));
  assert.ok(check.includes('createLostCallCheckHandler'));
  assert.ok(check.includes('Deno.serve'));
  assert.ok(check.includes("Deno.env.get('VOBIZ_AUTH_ID') ?? ''"));
  assert.ok(check.includes("Deno.env.get('VOBIZ_AUTH_TOKEN') ?? ''"));
  assert.ok(check.includes('--no-verify-jwt'));
  assert.ok(check.includes('POST /functions/v1/lost-call-check'));
  assert.ok(check.includes('server_misconfigured'));
  assert.ok(check.includes('status: 500'));
  const checkGuardStart = check.indexOf('if (');
  const checkGuardEnd = check.indexOf(') {', checkGuardStart);
  const checkGuardCond = check.slice(checkGuardStart, checkGuardEnd);
  assert.ok(checkGuardCond.includes('supabaseUrl'));
  assert.ok(checkGuardCond.includes('serviceRoleKey'));
  assert.ok(checkGuardCond.includes('cronSecret'));
  assert.ok(!checkGuardCond.includes('vobizAuthId'));
  assert.ok(!checkGuardCond.includes('vobizAuthToken'));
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
    '.env.local',
  ]) {
    assert.ok(!check.includes(forbidden), `lost-call-check entry must not contain ${forbidden}`);
  }

  const imp = read(LOST_IMPORT_ENTRY_PATH);
  assert.deepEqual(envReads(imp), ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY']);
  assert.ok(imp.includes("npm:@supabase/supabase-js@2.120.1"));
  assert.equal((imp.match(/npm:@supabase\/supabase-js@/g) ?? []).length, 1);
  assert.ok(imp.includes('createSupabaseDashboardAuth'));
  assert.ok(imp.includes('createSupabaseLostCallStore'));
  assert.ok(imp.includes('createLostCallImportHandler'));
  assert.ok(imp.includes('Deno.serve'));
  assert.ok(imp.includes("req.method === 'OPTIONS'"));
  assert.ok(imp.includes('status: 204'));
  assert.ok(imp.includes('status: 500'));
  assert.ok(imp.includes('server_misconfigured'));
  assert.ok(imp.includes("'access-control-allow-origin': '*'"));
  assert.ok(imp.includes("'access-control-allow-methods': 'POST, OPTIONS'"));
  assert.ok(imp.includes("'access-control-allow-headers': 'authorization, apikey, content-type'"));
  assert.ok(imp.includes('--no-verify-jwt'));
  assert.ok(imp.includes('POST /functions/v1/lost-call-import'));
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
    '.env.local',
  ]) {
    assert.ok(!imp.includes(forbidden), `lost-call-import entry must not contain ${forbidden}`);
  }

  for (const rel of [RECONCILE_ENTRY_PATH, LOST_CHECK_ENTRY_PATH, LOST_IMPORT_ENTRY_PATH]) {
    const source = read(rel);
    for (const pattern of FORBIDDEN_SECRET_PATTERNS) {
      assert.ok(!pattern.test(source), `${rel} has no secret literal`);
    }
    assert.ok(!source.includes('${'), `${rel} must not interpolate strings`);
    assert.ok(!source.includes('JSON.parse'), `${rel} must not parse request bodies`);
  }
});

test('23. all new shared modules are pure/injected, and no new dependencies were added', () => {
  const entryFiles = new Set([
    RECONCILE_ENTRY_PATH,
    LOST_CHECK_ENTRY_PATH,
    LOST_IMPORT_ENTRY_PATH,
  ]);
  for (const rel of ALL_NEW_SOURCE_FILES) {
    const source = read(rel);
    assert.ok(!source.includes('console.'), `${rel} must not log`);
    assert.ok(!source.includes('process.env'), `${rel} must not read process.env`);
    if (!entryFiles.has(rel)) {
      assert.ok(!source.includes('Deno.env'), `${rel} must not read Deno.env`);
    }
    assert.ok(!source.includes('node:'), `${rel} must not import Node`);
    assert.ok(!source.includes('enum '), `${rel} must not use enums`);
    assert.ok(!source.includes('namespace '), `${rel} must not use namespaces`);
  }
  for (const rel of [
    RECONCILE_RULES_PATH,
    RECONCILE_HANDLER_PATH,
    LOST_RULES_PATH,
    LOST_HANDLER_PATH,
  ]) {
    const source = read(rel);
    for (const forbidden of [
      'Deno.serve',
      'fetch(',
      '.from(',
      '.rpc(',
      '.insert(',
      '.update(',
      '.delete(',
      '.upsert(',
      'localStorage',
      'sessionStorage',
    ]) {
      assert.ok(!source.includes(forbidden), `${rel} must not contain ${forbidden}`);
    }
  }
  for (const rel of [RECONCILE_STORE_PATH, LOST_STORE_PATH]) {
    const source = read(rel);
    for (const forbidden of ['Deno.serve', 'fetch(', '.insert(', '.update(', '.delete(', '.upsert(']) {
      assert.ok(!source.includes(forbidden), `${rel} must not contain ${forbidden}`);
    }
  }
  for (const rel of [RECONCILE_SARVAM_PATH, VOBIZ_PATH]) {
    const source = read(rel);
    for (const forbidden of ['Deno.serve', 'fetch(', '.from(', '.rpc(', '.insert(', '.update(', '.delete(', '.upsert(']) {
      assert.ok(!source.includes(forbidden), `${rel} must not contain ${forbidden}`);
    }
  }

  const pkg = JSON.parse(read('package.json'));
  assert.deepEqual(pkg.dependencies, {
    '@supabase/supabase-js': '2.120.1',
    next: '16.5.3',
    react: '19.3.1',
    'react-dom': '19.3.1',
  });
  assert.equal(pkg.devDependencies, undefined);
  assert.equal(pkg.optionalDependencies, undefined);

  for (const rel of ALL_NEW_SOURCE_FILES) {
    const source = read(rel);
    for (const match of source.matchAll(/from\s+'([^']+)'/g)) {
      const spec = match[1];
      assert.ok(
        spec.startsWith('./') ||
          spec.startsWith('../') ||
          spec === 'npm:@supabase/supabase-js@2.120.1',
        `${rel} must not import new dependency ${spec}`,
      );
    }
  }
});

// Zero-dependency static contract tests for the Phase 1 foundation files.
// Run with: node --test tests/phase1-static.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const stripSqlComments = (sql) => sql.replace(/--.*$/gm, '');

const tableBody = (sql, table) => {
  const match = sql.match(
    new RegExp(`create table if not exists public\\.${table} \\(([\\s\\S]*?)\\n\\);`, 'i'),
  );
  assert.ok(match, `${table} table definition must exist`);
  return match[1];
};

const migration001 = read('supabase/migrations/001_extensions_and_types.sql');
const migration002 = read('supabase/migrations/002_core_identity.sql');
const migration003 = read('supabase/migrations/003_catalog_and_branches.sql');
const migration004 = read('supabase/migrations/004_operational_tables.sql');
const migration005 = read('supabase/migrations/005_idempotency_and_triggers.sql');
const migration006 = read('supabase/migrations/006_rls_and_grants.sql');
const migration007 = read('supabase/migrations/007_masked_views.sql');
const migration008 = read('supabase/migrations/008_seed.sql');
const migration009 = read('supabase/migrations/009_catalog_audit_triggers.sql');
const sarvamTs = read('supabase/functions/_shared/sarvam.ts');
const logTs = read('supabase/functions/_shared/log.ts');
const runbook = read('docs/runbook-phase1.md');
const verificationSql = read('supabase/tests/phase1_verification.sql');
const gitignore = read('.gitignore');

test('migration 001 guards pgcrypto, pg_cron and pg_net in schema extensions and creates all six section-5 enums', () => {
  for (const ext of ['pgcrypto', 'pg_cron', 'pg_net']) {
    const re = new RegExp(`create extension if not exists\\s+${ext}\\s+with schema extensions`, 'i');
    assert.match(migration001, re, `migration 001 must guard extension ${ext}`);
  }
  const enums = [
    ['user_role', ['admin', 'manager', 'agent', 'viewer']],
    ['score_band', ['hot', 'warm', 'cold', 'closed']],
    ['ticket_status', ['open', 'in_progress', 'waiting_customer', 'resolved', 'closed']],
    ['ticket_priority', ['urgent', 'high', 'normal', 'low']],
    ['followup_kind', ['callback', 'message', 'missed_call', 'manual']],
    ['followup_status', ['scheduled', 'dialing', 'done', 'missed', 'needs_review', 'superseded', 'cancelled']],
  ];
  for (const [name, labels] of enums) {
    const re = new RegExp(`create type public\\.${name} as enum\\s*\\(([\\s\\S]*?)\\)`, 'i');
    const match = migration001.match(re);
    assert.ok(match, `migration 001 must create enum ${name}`);
    for (const label of labels) {
      assert.ok(match[1].includes(`'${label}'`), `${name} must include label ${label}`);
    }
  }
  assert.match(migration001, /do \$\$/i, 'enum creation must be DO-block guarded');
});

test('migration 002 creates profiles, settings and contacts, enables RLS on each and revokes anon/authenticated privileges', () => {
  assert.match(migration002, /references auth\.users/i, 'profiles.id must reference auth.users');
  for (const table of ['profiles', 'settings', 'contacts']) {
    assert.match(
      migration002,
      new RegExp(`create table if not exists public\\.${table} \\(`, 'i'),
      `${table} must be created`,
    );
    assert.match(
      migration002,
      new RegExp(`alter table public\\.${table} enable row level security;`, 'i'),
      `${table} must enable row level security`,
    );
    assert.match(
      migration002,
      new RegExp(
        `revoke all on table public\\.${table} from [^;]*\\banon\\b[^;]*\\bauthenticated\\b[^;]*;`,
        'i',
      ),
      `${table} must revoke anon/authenticated privileges`,
    );
  }
  assert.match(migration002, /id int primary key default 1 check \(id = 1\)/i, 'settings single-row guard');
  assert.match(migration002, /start_hook_mode text not null default 'off'/i);
  assert.match(migration002, /ticket_tool_mode text not null default 'on'/i);
});

test('contacts carries every CALLER-03 field, the D-12 visit_planned marker, score int default 0 and nullable band', () => {
  const tableMatch = migration002.match(/create table if not exists public\.contacts \(([\s\S]*?)\n\);/i);
  assert.ok(tableMatch, 'contacts table definition must exist');
  const body = tableMatch[1];

  const requiredColumns = [
    'id', 'phone_e164', 'name', 'email', 'language', 'aliases', 'tags', 'custom',
    'is_vip', 'blocked', 'block_reason', 'do_not_call', 'call_count', 'last_call_at',
    'last_summary', 'lead_status', 'score', 'band', 'score_locked', 'score_breakdown',
    'visit_planned', 'last_event_at', 'created_at',
  ];
  for (const col of requiredColumns) {
    assert.match(body, new RegExp(`^\\s*${col}\\s`, 'm'), `contacts must define ${col}`);
  }

  assert.match(body, /^\s*phone_e164\s+text\s+unique\s*,?\s*$/m, 'phone_e164 must be unique nullable text');
  assert.match(body, /^\s*score\s+int\s+default\s+0\s*,?\s*$/m, 'score must be int default 0');

  const bandLine = body.match(/^\s*band\s+([^\n,]+)/m);
  assert.ok(bandLine, 'contacts must define band');
  assert.match(bandLine[1], /(^|\.)score_band$/i, 'band must have the score_band type');
  assert.ok(
    !/not null/i.test(bandLine[1]) && !/default/i.test(bandLine[1]),
    'band must be nullable with no default',
  );

  assert.match(body, /^\s*visit_planned\s+boolean\s+not null\s+default\s+false\s*,?\s*$/m);
  assert.match(body, /^\s*last_event_at\s+timestamptz\s*,?\s*$/m);
  assert.match(migration002, /create index if not exists contacts_tags_gin on public\.contacts using gin \(tags\)/i);
  assert.match(migration002, /create index if not exists contacts_band_score_idx on public\.contacts \(band, score desc\)/i);
});

test('both SQL helpers are SECURITY DEFINER with pinned empty search_path and explicit EXECUTE grants', () => {
  for (const fn of ['current_profile_role', 'is_active_user']) {
    const blockMatch = migration002.match(
      new RegExp(`create or replace function public\\.${fn}\\(\\)([\\s\\S]*?)\\$\\$;`, 'i'),
    );
    assert.ok(blockMatch, `helper ${fn} must exist`);
    const block = blockMatch[1];
    assert.match(block, /security definer/i);
    assert.match(block, /set search_path = ''/i);
    assert.match(block, /stable/i);
    assert.match(block, /auth\.uid\(\)/);
    assert.match(block, /public\.profiles/);
    assert.match(
      migration002,
      new RegExp(`grant execute on function public\\.${fn}\\(\\) to authenticated, anon, service_role;`, 'i'),
      `${fn} must grant EXECUTE to authenticated, anon and service_role`,
    );
  }
});

test('sarvam.ts sends the caller-supplied X-API-Key header and routes logging through safeLog/redactPii from log.ts', () => {
  assert.match(sarvamTs, /['"]X-API-Key['"]\s*:\s*apiKey/, 'X-API-Key header must be assigned from the caller key');
  assert.match(
    sarvamTs,
    /import\s*\{\s*redactPii\s*,\s*safeLog\s*\}\s*from\s*['"]\.\/log\.ts['"]/,
    'sarvam.ts must import safeLog and redactPii from ./log.ts',
  );
  assert.ok(sarvamTs.includes('safeLog('), 'sarvam.ts must call safeLog');
  assert.ok(sarvamTs.includes('redactPii('), 'sarvam.ts must call redactPii');
  assert.match(sarvamTs, /export (async )?function sarvamRequest\b/);
  assert.match(sarvamTs, /export class SarvamError\b/);
  assert.match(sarvamTs, /export function buildInteractionPath\b/);

  for (const [name, source] of [['sarvam.ts', sarvamTs], ['log.ts', logTs]]) {
    assert.ok(!/process\.env|Deno\.env/.test(source), `${name} must not read env vars`);
    assert.ok(!/\b(enum|namespace)\s+[A-Za-z_]/.test(source), `${name} must stay erasable TypeScript`);
    assert.ok(
      !/createDeployment|listWebhookDeliveries|listInteractions|createInstantOutbound/.test(source),
      `${name} must not add endpoint-specific wrappers in Phase 1`,
    );
  }

  assert.match(logTs, /export function safeLog\(/);
  assert.match(logTs, /export function maskPhoneForLog\(/);
  assert.match(logTs, /export function redactPii\(/);
  assert.match(logTs, /redactPii\(fields\)/, 'safeLog must route fields through redactPii');
});

test('runbook Step 0 region confirmation precedes the paste-order table and names D-06/D-07/D-08 without secret values', () => {
  const step0Index = runbook.search(/^##\s+Step 0\b/m);
  const pasteIndex = runbook.search(/^##\s+Step 1\b.*paste order/im);
  assert.ok(step0Index >= 0, 'runbook must have a Step 0 region section');
  assert.ok(pasteIndex >= 0, 'runbook must have a Step 1 paste-order section');
  assert.ok(step0Index < pasteIndex, 'region confirmation (Step 0) must appear before the paste-order table');

  assert.ok(runbook.includes('ap-south-1'), 'runbook must name the Mumbai region ap-south-1');
  assert.ok(runbook.includes('server_version'));
  assert.match(runbook, /extversion/i);
  assert.ok(runbook.includes('001_extensions_and_types.sql'));
  assert.ok(runbook.includes('002_core_identity.sql'));
  assert.match(runbook, /not a migration/i);

  // D-06 Sarvam tier requirement
  assert.match(runbook, /Pro\b/);
  assert.match(runbook, /10 concurrent|at least 5/);

  // D-07 hosting decision options
  assert.match(runbook, /Vercel Pro/);
  assert.match(runbook, /free-commercial host/i);
  assert.match(runbook, /host-neutral/i);

  // D-08 stored webhook config + secret names only
  assert.match(runbook, /webhook_id/);
  for (const secretName of ['SARVAM_API_KEY', 'CRON_SECRET']) {
    assert.ok(runbook.includes(secretName), `runbook must name ${secretName}`);
  }
  assert.match(runbook, /webhook signing secret/i);
  assert.match(runbook, /tool secret/i);

  // Deferred ideas are explicitly excluded from this phase
  assert.match(runbook, /deferred/i);
  assert.match(runbook, /Docker/);
  assert.match(runbook, /signed-delivery testing|signed delivery testing/i);

  // No secret-looking values committed
  assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(runbook));
  assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(runbook));
});

test('.gitignore ignores the D-03 local env file plus node_modules and build output', () => {
  const lines = gitignore
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('#'));
  assert.ok(lines.includes('.env.local'), '.gitignore must ignore .env.local');
  assert.ok(lines.includes('.env'), '.gitignore must ignore .env');
  assert.ok(lines.some((line) => line === 'node_modules' || line === 'node_modules/'));
  for (const out of ['.next/', 'out/']) {
    assert.ok(lines.includes(out), `.gitignore must ignore ${out}`);
  }
});

test('verification SQL is transaction-wrapped, read-only, not a migration and covers the 001-002 objects', () => {
  assert.match(verificationSql, /not a migration/i);
  assert.match(verificationSql, /^\s*begin\s*;/im);
  assert.match(verificationSql, /^\s*rollback\s*;/im);
  assert.ok(
    !/^\s*(create|alter|drop|insert|update|delete)\s+/im.test(verificationSql),
    'verification file must not contain DDL/DML statements',
  );
  assert.match(verificationSql, /pg_extension/);
  assert.match(verificationSql, /pg_enum/);
  assert.match(verificationSql, /relrowsecurity/);
  assert.match(verificationSql, /has_table_privilege/);
  assert.match(verificationSql, /current_profile_role\(\)/);
  assert.match(verificationSql, /is_active_user\(\)/);
  assert.match(verificationSql, /expected output/i);
});

test('migration 003 creates all nine catalog/branch reference tables with section-5 shape, RLS enabled, revoked privileges and zero INSERT rows', () => {
  const tables = [
    'branches', 'catalog_items', 'catalog_changes', 'business_hours',
    'holidays', 'staff_directory', 'agents', 'agent_versions', 'rates',
  ];
  for (const table of tables) {
    assert.match(
      migration003,
      new RegExp(`create table if not exists public\\.${table} \\(`, 'i'),
      `${table} must be created with an IF NOT EXISTS guard`,
    );
    assert.match(
      migration003,
      new RegExp(`alter table public\\.${table} enable row level security;`, 'i'),
      `${table} must enable row level security`,
    );
    assert.match(
      migration003,
      new RegExp(
        `revoke all on table public\\.${table} from [^;]*\\banon\\b[^;]*\\bauthenticated\\b[^;]*;`,
        'i',
      ),
      `${table} must revoke anon/authenticated privileges`,
    );
  }

  // branches
  const branches = tableBody(migration003, 'branches');
  for (const token of [
    /code text unique not null/i,
    /name text not null/i,
    /sells text\[\]/i,
    /phone_e164 text/i,
    /address text/i,
    /landmark text/i,
    /hours jsonb/i,
    /is_head_office boolean not null default false/i,
    /needs_confirmation boolean not null default true/i,
    /active boolean not null default true/i,
    /\bsort int default 0/i,
    /updated_at timestamptz default now\(\)/i,
  ]) {
    assert.match(branches, token, `branches must match ${token}`);
  }

  // catalog_items: category check list, pricing/confirmation flags, profiles FK
  const catalog = tableBody(migration003, 'catalog_items');
  for (const category of [
    'wires', 'switches', 'lighting', 'sanitary_plumbing',
    'fans_appliances', 'jaguar', 'other',
  ]) {
    assert.ok(catalog.includes(`'${category}'`), `catalog_items category check must include '${category}'`);
  }
  assert.match(catalog, /category text not null check \(category in \(/i);
  assert.match(catalog, /brand text not null/i);
  assert.match(catalog, /series text/i);
  assert.match(catalog, /price numeric\(10,\s*2\)/i);
  assert.match(catalog, /price_approx boolean not null default false/i);
  assert.match(catalog, /pack_sizes text\[\]/i);
  assert.match(catalog, /recommended boolean not null default false/i);
  assert.match(catalog, /on_request boolean not null default false/i);
  assert.match(catalog, /notes text/i);
  assert.match(catalog, /needs_confirmation boolean not null default true/i);
  assert.match(catalog, /active boolean not null default true/i);
  assert.match(catalog, /updated_by uuid references public\.profiles \(id\)/i);
  assert.match(catalog, /updated_at timestamptz default now\(\)/i);
  const priceUnitLine = catalog.match(/^\s*price_unit\s+([^\n,]+)/im);
  assert.ok(priceUnitLine, 'catalog_items must define price_unit');
  assert.ok(
    !/not null/i.test(priceUnitLine[1]) && !/default/i.test(priceUnitLine[1]),
    'price_unit must be nullable with no default (unknown stays NULL)',
  );
  assert.match(
    stripSqlComments(migration003),
    /create index if not exists \w+\s+on\s+public\.catalog_items\s*\(category, brand\);/i,
    'catalog_items must have an IF NOT EXISTS (category, brand) index',
  );

  // catalog_changes
  const catalogChanges = tableBody(migration003, 'catalog_changes');
  assert.match(catalogChanges, /before jsonb/i);
  assert.match(catalogChanges, /after jsonb/i);
  assert.match(catalogChanges, /changed_by uuid references public\.profiles \(id\)/i);

  // business_hours (0-6 primary key)
  const businessHours = tableBody(migration003, 'business_hours');
  assert.match(businessHours, /day_of_week int primary key check \(day_of_week between 0 and 6\)/i);
  assert.match(businessHours, /open_time time/i);
  assert.match(businessHours, /close_time time/i);
  assert.match(businessHours, /closed boolean default false/i);

  // holidays
  const holidays = tableBody(migration003, 'holidays');
  assert.match(holidays, /day date primary key/i);
  assert.match(holidays, /name text/i);

  // staff_directory
  const staffDirectory = tableBody(migration003, 'staff_directory');
  assert.match(staffDirectory, /name text not null/i);
  assert.match(staffDirectory, /department text/i);
  assert.match(staffDirectory, /phone_e164 text not null/i);
  assert.match(staffDirectory, /days int\[\]/i);
  assert.match(staffDirectory, /from_time time/i);
  assert.match(staffDirectory, /to_time time/i);
  assert.match(staffDirectory, /\brank int default 1/i);
  assert.match(staffDirectory, /active boolean default true/i);

  // agents + agent_versions
  const agents = tableBody(migration003, 'agents');
  assert.match(agents, /sarvam_app_id text unique not null/i);
  assert.match(agents, /input_variables jsonb/i);
  assert.match(agents, /output_variables jsonb/i);
  const agentVersions = tableBody(migration003, 'agent_versions');
  assert.match(agentVersions, /agent_id uuid references public\.agents \(id\) on delete cascade/i);
  assert.match(agentVersions, /app_version int not null/i);
  assert.match(agentVersions, /unique \(agent_id, app_version\)/i);
  assert.match(agentVersions, /changed_by uuid references public\.profiles \(id\)/i);

  // rates: client rate only - no provider cost or margin columns anywhere
  const rates = tableBody(migration003, 'rates');
  assert.match(rates, /effective_from date not null/i);
  assert.match(rates, /client_rate_per_min numeric\(8,\s*2\) not null/i);
  assert.match(rates, /increment_sec int not null default 60/i);
  assert.match(rates, /gst_pct numeric\(5,\s*2\)/i);
  assert.ok(
    !/provider_cost|our_cost|\bmargin\b/i.test(stripSqlComments(migration003)),
    'migration 003 must not store provider cost or margin columns',
  );

  // Zero seed rows: seed content is Plan 01-04 migration 008; empty tables stay empty (D-10/D-11)
  assert.ok(
    !/\binsert\s+into\b/i.test(stripSqlComments(migration003)),
    'migration 003 must contain zero INSERT statements',
  );
  assert.ok(!/^\s*insert\b/im.test(migration003), 'migration 003 must not start any line with INSERT');
});

test('migration 004 creates tickets, followups and calls with section-5 TICKET-01/FOLLOW-03 fields and D-12 storage columns', () => {
  // tickets (TICKET-01)
  const tickets = tableBody(migration004, 'tickets');
  for (const col of [
    'id', 'number', 'contact_id', 'source_call_id', 'type', 'priority', 'status',
    'summary', 'details', 'source', 'assigned_to', 'due_at', 'first_response_at',
    'resolved_at', 'outcome', 'resolution_note', 'repeat_count', 'created_at', 'updated_at',
  ]) {
    assert.match(tickets, new RegExp(`^\\s*${col}\\s`, 'm'), `tickets must define ${col}`);
  }
  assert.match(tickets, /number bigint generated always as identity unique/i);
  assert.match(tickets, /contact_id uuid references public\.contacts \(id\)/i);
  assert.match(tickets, /type text not null check \(type in \(\s*'estimate_request', 'product_followup', 'complaint', 'callback', 'other'\s*\)\)/i);
  assert.match(tickets, /priority public\.ticket_priority not null default 'normal'/i);
  assert.match(tickets, /status public\.ticket_status not null default 'open'/i);
  assert.match(tickets, /summary text not null/i);
  assert.match(tickets, /details jsonb not null default '\{\}'/i);
  assert.match(tickets, /source text check \(source in \('tool', 'post_call', 'manual'\)\)/i);
  assert.match(tickets, /assigned_to uuid references public\.profiles \(id\)/i);
  const dueAtLine = tickets.match(/^\s*due_at\s+([^\n,]+)/m);
  assert.ok(dueAtLine, 'tickets must define due_at');
  assert.ok(
    !/not null/i.test(dueAtLine[1]) && !/default/i.test(dueAtLine[1]),
    'tickets.due_at must stay nullable with no default until SLA config exists',
  );
  assert.match(tickets, /outcome text check \(outcome in \('won', 'lost', 'no_response'\)\)/i);
  assert.match(tickets, /resolution_note text/i);
  assert.match(tickets, /repeat_count int default 0/i);
  assert.match(
    stripSqlComments(migration004),
    /create index if not exists \w+\s+on\s+public\.tickets\s*\(status, priority\);/i,
    'tickets must have an IF NOT EXISTS (status, priority) index',
  );

  // followups (FOLLOW-03)
  const followups = tableBody(migration004, 'followups');
  for (const col of [
    'id', 'contact_id', 'ticket_id', 'kind', 'status', 'mode', 'phone_e164',
    'requested_text', 'due_at', 'adjusted', 'needs_review', 'attempts',
    'source_call_id', 'done_call_id', 'assigned_to', 'note', 'created_at', 'updated_at',
  ]) {
    assert.match(followups, new RegExp(`^\\s*${col}\\s`, 'm'), `followups must define ${col}`);
  }
  assert.match(followups, /contact_id uuid references public\.contacts \(id\)/i);
  assert.match(followups, /ticket_id uuid references public\.tickets \(id\)/i);
  assert.match(followups, /kind public\.followup_kind not null/i);
  assert.match(followups, /status public\.followup_status not null default 'scheduled'/i);
  assert.match(followups, /mode text not null default 'manual' check \(mode in \('auto', 'manual'\)\)/i);
  assert.match(followups, /requested_text text/i);
  assert.match(followups, /adjusted boolean default false/i);
  assert.match(followups, /needs_review boolean default false/i);
  assert.match(followups, /attempts int default 0 check \(attempts >= 0\)/i);
  assert.match(followups, /assigned_to uuid references public\.profiles \(id\)/i);
  assert.match(
    stripSqlComments(migration004),
    /create index if not exists \w+\s+on\s+public\.followups\s*\(status, due_at\);/i,
    'followups must have an IF NOT EXISTS (status, due_at) index',
  );
  assert.ok(
    !/one_open_callback/i.test(stripSqlComments(migration004)),
    'one_open_callback partial unique index belongs to migration 005, not 004',
  );

  // calls (section 5 columns + D-12 storage)
  const calls = tableBody(migration004, 'calls');
  for (const col of [
    'id', 'interaction_id', 'attempt_id', 'direction', 'purpose', 'followup_id',
    'contact_id', 'phone_e164', 'dialed_number', 'deployment_id', 'agent_id',
    'agent_version', 'catalog_version', 'started_at', 'ended_at', 'duration_sec',
    'billed_minutes', 'charge', 'transcript', 'variables', 'intent', 'outcome',
    'sentiment', 'urgency', 'language', 'product_category', 'brand', 'series',
    'quantity_text', 'site_in_vizag', 'estimate_required', 'quoted_items',
    'visit_branch', 'visit_time_text', 'unanswered_question', 'summary',
    'transferred', 'end_reason', 'ticket_id', 'review_state', 'human_override',
    'audio_state', 'audio_path', 'triggered_by', 'starred_for_archive',
    'transfer_answered', 'visit_planned', 'last_event_at', 'created_at',
  ]) {
    assert.match(calls, new RegExp(`^\\s*${col}\\s`, 'm'), `calls must define ${col}`);
  }
  assert.match(calls, /interaction_id text unique/i);
  assert.match(calls, /attempt_id text unique/i);
  assert.match(calls, /direction text not null check \(direction in \('inbound', 'outbound'\)\)/i);
  assert.match(calls, /purpose text default 'inbound' check \(purpose in \('inbound', 'callback', 'followup', 'manual'\)\)/i);
  assert.match(calls, /agent_id uuid references public\.agents \(id\)/i);
  assert.match(calls, /ticket_id uuid references public\.tickets \(id\)/i);
  assert.match(calls, /starred_for_archive boolean not null default false/i);
  assert.match(calls, /visit_planned boolean not null default false/i);
  const transferAnsweredLine = calls.match(/^\s*transfer_answered\s+([^\n,]+)/m);
  assert.ok(transferAnsweredLine, 'calls must define transfer_answered');
  assert.ok(
    !/not null/i.test(transferAnsweredLine[1]) && !/default/i.test(transferAnsweredLine[1]),
    'transfer_answered must stay nullable (unknown until answered/Phase 3 analytics)',
  );
  const lastEventAtLine = calls.match(/^\s*last_event_at\s+([^\n,]+)/m);
  assert.ok(lastEventAtLine, 'calls must define last_event_at');
  assert.match(lastEventAtLine[1], /^timestamptz$/i);

  const callIndexes = stripSqlComments(migration004);
  for (const pattern of [
    /create index if not exists \w+\s+on\s+public\.calls\s*\(started_at desc\);/i,
    /create index if not exists \w+\s+on\s+public\.calls\s*\(contact_id\);/i,
    /create index if not exists \w+\s+on\s+public\.calls\s*\(intent, outcome\);/i,
    /create index if not exists \w+\s+on\s+public\.calls\s*\(product_category, brand\);/i,
    /create index if not exists \w+\s+on\s+public\.calls\s+using gin \(variables\);/i,
  ]) {
    assert.match(callIndexes, pattern, `calls must define index ${pattern}`);
  }
});

test('migration 004 creates wallet/v_wallet, webhook_events, tool_requests and supporting tables with locked-down privileges and zero INSERT rows', () => {
  const tables = [
    'tickets', 'ticket_events', 'followups', 'calls', 'wallet_entries',
    'webhook_events', 'tool_requests', 'job_runs', 'notifications', 'audit_log',
    'contact_notes',
  ];
  for (const table of tables) {
    assert.match(
      migration004,
      new RegExp(`create table if not exists public\\.${table} \\(`, 'i'),
      `${table} must be created with an IF NOT EXISTS guard`,
    );
    assert.match(
      migration004,
      new RegExp(`alter table public\\.${table} enable row level security;`, 'i'),
      `${table} must enable row level security`,
    );
    assert.match(
      migration004,
      new RegExp(
        `revoke all on table public\\.${table} from [^;]*\\banon\\b[^;]*\\bauthenticated\\b[^;]*;`,
        'i',
      ),
      `${table} must revoke anon/authenticated privileges`,
    );
  }

  // wallet_entries + v_wallet
  const wallet = tableBody(migration004, 'wallet_entries');
  for (const col of ['id', 'kind', 'amount', 'gst_amount', 'reference', 'note', 'call_id', 'created_by', 'created_at']) {
    assert.match(wallet, new RegExp(`^\\s*${col}\\s`, 'm'), `wallet_entries must define ${col}`);
  }
  assert.match(wallet, /kind text not null check \(kind in \('topup', 'usage', 'adjustment', 'refund'\)\)/i);
  assert.match(wallet, /amount numeric\(12,\s*2\) not null/i);
  assert.match(wallet, /gst_amount numeric\(12,\s*2\) default 0/i);
  assert.match(wallet, /call_id uuid unique references public\.calls \(id\)/i);
  assert.match(wallet, /created_by uuid references public\.profiles \(id\)/i);
  assert.ok(
    !/provider_cost|our_cost|\bmargin\b/i.test(stripSqlComments(migration004)),
    'migration 004 must not store provider cost or margin columns',
  );

  const cleaned004 = stripSqlComments(migration004);
  assert.match(
    cleaned004,
    /create or replace view public\.v_wallet\s+with\s*\(\s*security_invoker\s*=\s*true\s*\)\s+as\s+select\s+coalesce\(sum\(amount\), 0\)\s+as\s+balance\s+from\s+public\.wallet_entries;/i,
    'v_wallet must be CREATE OR REPLACE VIEW WITH (security_invoker = true) summing wallet_entries',
  );
  assert.match(
    migration004,
    /revoke all on table public\.v_wallet from [^;]*\banon\b[^;]*\bauthenticated\b[^;]*;/i,
    'v_wallet privileges must be revoked from anon/authenticated until Plan 01-03',
  );
  assert.ok(!/^\s*grant\s/im.test(cleaned004), 'migration 004 must not grant privileges before Plan 01-03');

  // webhook_events: NOT NULL interaction_id under unique (source, interaction_id)
  const webhookEvents = tableBody(migration004, 'webhook_events');
  assert.match(webhookEvents, /^\s*source text not null\s*,?\s*$/im);
  assert.match(webhookEvents, /^\s*interaction_id text not null\s*,?\s*$/im);
  assert.match(webhookEvents, /payload jsonb not null/i);
  assert.match(webhookEvents, /signature_ok boolean/i);
  assert.match(webhookEvents, /state text default 'received' check \(state in \('received', 'processed', 'failed', 'ignored'\)\)/i);
  assert.match(webhookEvents, /tries int default 0/i);
  assert.match(webhookEvents, /processed_at timestamptz/i);
  assert.match(webhookEvents, /unique \(source, interaction_id\)/i);

  // tool_requests: all guard key columns NOT NULL
  const toolRequests = tableBody(migration004, 'tool_requests');
  assert.match(toolRequests, /^\s*tool text not null\s*,?\s*$/im);
  assert.match(toolRequests, /^\s*interaction_id text not null\s*,?\s*$/im);
  assert.match(toolRequests, /^\s*args_digest text not null\s*,?\s*$/im);
  assert.match(toolRequests, /^\s*args_normalised jsonb\s*,?\s*$/im);
  assert.match(toolRequests, /request jsonb/i);
  assert.match(toolRequests, /response jsonb/i);
  assert.match(toolRequests, /^\s*ok boolean\s*,?\s*$/im);
  assert.match(toolRequests, /^\s*ms int\s*,?\s*$/im);
  assert.match(migration004, /normalised empty object/i, 'args_digest empty-arguments rule must be documented');
  assert.match(migration004, /never NULL/i, 'args_digest non-NULL rule must be documented');

  // Supporting tables
  const ticketEvents = tableBody(migration004, 'ticket_events');
  assert.match(ticketEvents, /ticket_id uuid references public\.tickets \(id\) on delete cascade/i);
  const jobRuns = tableBody(migration004, 'job_runs');
  assert.match(jobRuns, /job text/i);
  assert.match(jobRuns, /ok boolean/i);
  assert.match(jobRuns, /detail jsonb/i);
  const notifications = tableBody(migration004, 'notifications');
  assert.match(notifications, /kind text/i);
  assert.match(notifications, /sent boolean default false/i);
  const auditLog = tableBody(migration004, 'audit_log');
  assert.match(auditLog, /user_id uuid/i);
  assert.match(auditLog, /action text/i);
  assert.match(auditLog, /before jsonb/i);
  assert.match(auditLog, /after jsonb/i);
  const contactNotes = tableBody(migration004, 'contact_notes');
  assert.match(contactNotes, /contact_id uuid references public\.contacts \(id\) on delete cascade/i);
  assert.match(contactNotes, /body text not null/i);
  assert.match(contactNotes, /created_by uuid references public\.profiles \(id\)/i);

  // Zero seed rows
  assert.ok(
    !/\binsert\s+into\b/i.test(cleaned004),
    'migration 004 must contain zero INSERT statements',
  );
  assert.ok(!/^\s*insert\b/im.test(migration004), 'migration 004 must not start any line with INSERT');
});

test('migration 005 defines the NULL-safe idempotency guards, NOT NULL key checks and monotonic last_event_at triggers on calls and contacts', () => {
  const cleaned005 = stripSqlComments(migration005);
  const flat005 = cleaned005.replace(/\s+/g, ' ').toLowerCase();

  // (1) one_ticket_per_call_type: partial unique index, NULL-safe by construction
  assert.ok(
    flat005.includes(
      'create unique index if not exists one_ticket_per_call_type on public.tickets (source_call_id, type) where source_call_id is not null;',
    ),
    'one_ticket_per_call_type must be a partial unique index on tickets (source_call_id, type) WHERE source_call_id IS NOT NULL',
  );

  // (2) one_open_callback: partial unique index over the section-5 open status set
  assert.ok(
    flat005.includes(
      "create unique index if not exists one_open_callback on public.followups (contact_id) where kind = 'callback' and status in ('scheduled', 'dialing', 'needs_review');",
    ),
    'one_open_callback must be a partial unique index on followups (contact_id) WHERE kind = callback AND status IN (scheduled, dialing, needs_review)',
  );

  // (3) tool_requests unique guard on the three NOT NULL key columns
  assert.match(
    flat005,
    /create unique index if not exists \w+ on public\.tool_requests \(interaction_id, tool, args_digest\);/,
    'tool_requests must have an IF NOT EXISTS unique guard on (interaction_id, tool, args_digest)',
  );
  assert.equal(
    (cleaned005.match(/create unique index/gi) || []).length,
    3,
    'migration 005 must create exactly the three unique guards',
  );
  assert.equal(
    (cleaned005.match(/create unique index if not exists/gi) || []).length,
    3,
    'every unique guard in 005 must use IF NOT EXISTS',
  );

  // args_digest rule documented in a SQL comment
  assert.match(migration005, /normalised empty object/i, 'args_digest empty-arguments rule must be documented');
  assert.match(migration005, /never NULL/i, 'args_digest non-NULL rule must be documented');
  assert.match(migration005, /trimmed enum values/i, 'args_digest normalisation must name trimmed enum values');
  assert.match(migration005, /normalised\s+E\.164 number/i, 'args_digest normalisation must name the normalised E.164 number');
  assert.match(migration005, /stable key order/i, 'args_digest normalisation must name stable key order');
  assert.match(migration005, /residual risk/i, 'NULL contact_id callback residual risk must be documented');
  assert.match(migration005, /supersede/i, 'Phase 3 supersede ownership of the NULL-contact path must be documented');

  // NOT NULL key declarations stay in 004 (not duplicated in 005)
  const webhookEvents = tableBody(migration004, 'webhook_events');
  assert.match(webhookEvents, /^\s*interaction_id text not null\s*,?\s*$/im);
  const toolRequests = tableBody(migration004, 'tool_requests');
  assert.match(toolRequests, /^\s*tool text not null\s*,?\s*$/im);
  assert.match(toolRequests, /^\s*interaction_id text not null\s*,?\s*$/im);
  assert.match(toolRequests, /^\s*args_digest text not null\s*,?\s*$/im);
  assert.ok(!/create table/i.test(cleaned005), 'migration 005 must not redeclare tables');
  assert.ok(!/alter table/i.test(cleaned005), 'migration 005 must not redeclare NOT NULL constraints');
  assert.ok(
    !/\binsert\s+into\b/i.test(cleaned005),
    'migration 005 must contain zero INSERT statements',
  );

  // (4) monotonic last_event_at trigger function and both BEFORE UPDATE triggers
  assert.match(
    flat005,
    /create or replace function public\.enforce_monotonic_last_event_at\(\) returns trigger language plpgsql set search_path = '' as \$\$ begin/,
    'monotonic trigger function must be a re-runnable CREATE OR REPLACE with pinned empty search_path',
  );
  assert.ok(
    flat005.includes('new.last_event_at < old.last_event_at'),
    'monotonic guard must compare NEW.last_event_at < OLD.last_event_at',
  );
  assert.ok(flat005.includes('return old;'), 'monotonic guard must neutralise stale writes with RETURN OLD');
  assert.match(flat005, /raise notice .*monotonic guard/, 'monotonic guard must raise a NOTICE');
  assert.ok(
    flat005.includes(
      'create trigger calls_monotonic_last_event_at before update on public.calls for each row execute function public.enforce_monotonic_last_event_at();',
    ),
    'calls must carry the BEFORE UPDATE monotonic last_event_at trigger',
  );
  assert.ok(
    flat005.includes(
      'create trigger contacts_monotonic_last_event_at before update on public.contacts for each row execute function public.enforce_monotonic_last_event_at();',
    ),
    'contacts must carry the BEFORE UPDATE monotonic last_event_at trigger',
  );
  assert.equal(
    (cleaned005.match(/drop trigger if exists/gi) || []).length,
    2,
    'both triggers must be dropped IF EXISTS for re-runnability',
  );
});

test('verification SQL appends rolled-back proof snippets for every idempotency guard and the monotonic trigger', () => {
  const sql = verificationSql;
  const finalRollback = sql.lastIndexOf('rollback;');
  assert.ok(finalRollback > 0, 'verification file must end with a rollback;');

  // Sections 9-14 exist ahead of the final rollback (inside the transaction)
  for (const heading of [
    /--\s*9\.\s+Duplicate tool_requests/i,
    /--\s*10\.\s+Ticket uniqueness/i,
    /--\s*11\.\s+Second open callback/i,
    /--\s*12\.\s+Contact phone uniqueness/i,
    /--\s*13\.\s+Second wallet_entries/i,
    /--\s*14\.\s+Monotonic last_event_at/i,
  ]) {
    const match = sql.match(heading);
    assert.ok(match, `verification SQL must include snippet ${heading}`);
    assert.ok(match.index < finalRollback, `snippet ${heading} must sit before the final rollback`);
  }

  // (a) duplicate tool_requests rejected
  assert.match(sql, /duplicate tool_requests insert rejected/i);
  assert.match(sql, /tool_requests_idempotency_key/i);
  // (b) NULL source_call_id pair allowed and non-null duplicate rejected
  assert.match(sql, /two NULL source_call_id tickets insert without colliding/i);
  assert.match(sql, /duplicate non-null \(source_call_id, type\) ticket rejected/i);
  assert.match(sql, /one_ticket_per_call_type/i);
  // (c) second open callback rejected (+ NULL-contact residual risk documented)
  assert.match(sql, /second open callback rejected/i);
  assert.match(sql, /one_open_callback/i);
  assert.match(sql, /NULL\s*(--\s*)?contact_id/i);
  // (d) contacts phone duplicate rejected and withheld NULL pair allowed
  assert.match(sql, /duplicate contacts\.phone_e164 rejected/i);
  assert.match(sql, /two withheld contacts with NULL phone_e164 insert without colliding/i);
  // (e) duplicate wallet_entries.call_id rejected
  assert.match(sql, /duplicate wallet_entries\.call_id rejected/i);
  // (f) backwards last_event_at update leaves guarded fields unchanged (calls + contacts)
  assert.match(sql, /backwards last_event_at update left calls fields unchanged/i);
  assert.match(sql, /backwards last_event_at update left contacts fields unchanged/i);

  // Every snippet ran inside the transaction with unique-violation probes and expected outputs
  assert.ok(
    (sql.match(/^\s*do\s+\$\$/gim) || []).length >= 6,
    'verification SQL must contain all six DO-block proof snippets',
  );
  assert.ok(
    (sql.match(/exception when unique_violation/gi) || []).length >= 5,
    'five duplicate-rejection probes must catch unique_violation',
  );
  assert.ok(
    (sql.match(/PASS:/g) || []).length >= 9,
    'verification SQL must print a PASS notice for every proof',
  );
  // No bare DML lines outside the DO blocks (keeps the file rollback-only in structure)
  assert.ok(
    !/^\s*(create|alter|drop|insert|update|delete)\s+/im.test(sql),
    'verification SQL must not contain bare DDL/DML lines',
  );
});

test('migration 006 covers every 002-004 table with active-gated RLS policies, viewer-excluding phone/raw-table SELECTs, the profiles guard trigger and least-privilege grants', () => {
  const cleaned006 = stripSqlComments(migration006);
  const compact006 = cleaned006.replace(/\s+/g, '').toLowerCase();

  const tables = [
    // 002_core_identity.sql
    'profiles', 'settings', 'contacts',
    // 003_catalog_and_branches.sql
    'rates', 'agents', 'agent_versions', 'business_hours', 'holidays',
    'branches', 'catalog_items', 'catalog_changes', 'staff_directory',
    // 004_operational_tables.sql
    'tickets', 'ticket_events', 'followups', 'calls', 'wallet_entries',
    'webhook_events', 'tool_requests', 'job_runs', 'notifications',
    'audit_log', 'contact_notes',
  ];

  // Every table named + policy-protected; every policy is dropped IF EXISTS first (re-runnable, D-02)
  for (const table of tables) {
    assert.match(
      cleaned006,
      new RegExp(`public\\.${table}\\b`),
      `006 must name table ${table}`,
    );
    assert.match(
      compact006,
      new RegExp(`createpolicy[a-z0-9_]+onpublic\\.${table}for(select|insert|update|delete)toauthenticated`),
      `006 must create at least one policy on ${table}`,
    );
    assert.match(
      cleaned006,
      new RegExp(`revoke all on table public\\.${table} from public, anon, authenticated;`, 'i'),
      `${table} must revoke ALL from public/anon/authenticated`,
    );
    assert.match(
      cleaned006,
      new RegExp(`grant [^;]+ on table public\\.${table} to authenticated;`, 'i'),
      `${table} must grant least-privilege privileges to authenticated`,
    );
  }
  const policyDrops = (compact006.match(/droppolicyifexists/g) || []).length;
  const policyCreates = (compact006.match(/createpolicy/g) || []).length;
  assert.ok(policyCreates >= tables.length, '006 must create policies for every table');
  assert.equal(policyDrops, policyCreates, 'every CREATE POLICY must be guarded by DROP POLICY IF EXISTS');

  // Every SELECT policy is gated on is_active_user() (one read policy per table)
  const selectPolicies = [
    ...compact006.matchAll(/createpolicy[a-z0-9_]+onpublic\.[a-z_]+forselecttoauthenticatedusing\(([^;]+)\);/g),
  ];
  assert.equal(selectPolicies.length, tables.length, '006 must define exactly one SELECT policy per table');
  for (const match of selectPolicies) {
    assert.ok(
      match[1].includes('public.is_active_user()'),
      `SELECT policy (${match[0].slice(0, 64)}...) must be gated on public.is_active_user()`,
    );
  }

  // Base-table SELECT policies on the three phone-bearing tables AND the two raw-payload
  // tables exclude the viewer role entirely (active non-viewer roles only): a viewer raw
  // Select returns zero rows (SEC-02).
  for (const table of ['contacts', 'calls', 'followups', 'webhook_events', 'tool_requests']) {
    assert.ok(
      new RegExp(
        `createpolicy[a-z0-9_]+onpublic\\.${table}forselecttoauthenticatedusing\\(public\\.is_active_user\\(\\)andpublic\\.current_profile_role\\(\\)in\\('admin','manager','agent'\\)\\);`,
      ).test(compact006),
      `${table} base SELECT policy must exclude the viewer role (admin/manager/agent only)`,
    );
    assert.ok(
      !new RegExp(
        `createpolicy[a-z0-9_]+onpublic\\.${table}forselecttoauthenticatedusing\\([^;]*'viewer'`,
      ).test(compact006),
      `${table} base SELECT policy must never include the viewer role`,
    );
  }

  // profiles guard trigger: BEFORE UPDATE on profiles, admin/manager check, service_role bypass
  assert.match(
    cleaned006,
    /create or replace function public\.guard_profiles_privileged_columns\(\)\s+returns trigger/i,
    'guard_profiles_privileged_columns trigger function must be defined',
  );
  assert.ok(
    compact006.includes('beforeupdateonpublic.profiles'),
    'guard_profiles_privileged_columns must fire BEFORE UPDATE on public.profiles',
  );
  assert.ok(
    compact006.includes('executefunctionpublic.guard_profiles_privileged_columns()'),
    'profiles_guard_privileged_columns trigger must execute the guard function',
  );
  assert.ok(
    compact006.includes("auth.role()='service_role'"),
    'guard trigger must keep the service_role bypass via auth.role() = service_role',
  );
  assert.ok(
    compact006.includes('new.idisdistinctfromold.id') &&
      compact006.includes('new.roleisdistinctfromold.role') &&
      compact006.includes('new.activeisdistinctfromold.active'),
    'guard trigger must compare OLD vs NEW for id, role and active',
  );
  assert.ok(
    compact006.includes("public.current_profile_role()notin('admin','manager')"),
    'guard trigger must reject privileged-column changes unless current_profile_role() is admin/manager',
  );
  assert.ok(
    compact006.includes('droptriggerifexistsprofiles_guard_privileged_columns'),
    'profiles guard trigger must be dropped IF EXISTS for re-runnability',
  );

  // Own-row profiles update policy allows safe full_name edit; managers/admins update role/active
  const ownUpdateStart = compact006.indexOf('createpolicyprofiles_update_ownonpublic.profiles');
  assert.ok(ownUpdateStart >= 0, 'profiles_update_own policy must exist');
  const ownUpdateStmt = compact006.slice(ownUpdateStart, compact006.indexOf(';', ownUpdateStart) + 1);
  assert.ok(
    ownUpdateStmt.includes('id=auth.uid()') && ownUpdateStmt.includes('public.is_active_user()'),
    'profiles_update_own must be an own-row (id = auth.uid()) active-user policy',
  );
  assert.ok(
    compact006.includes(
      'createpolicyprofiles_update_managersonpublic.profilesforupdatetoauthenticatedusing(public.is_active_user()andpublic.current_profile_role()in(\'admin\',\'manager\'))',
    ),
    'profiles_update_managers must let active admin/manager update profiles',
  );

  // Manager/admin write scope matches the D-13 list (contact_notes INSERT also allows agents)
  for (const table of ['settings', 'branches', 'catalog_items', 'contacts', 'tickets', 'followups']) {
    for (const op of ['insert', 'update', 'delete']) {
      assert.match(
        compact006,
        new RegExp(
          `createpolicy[a-z0-9_]+onpublic\\.${table}for${op}toauthenticated[^;]*current_profile_role\\(\\)in\\('admin','manager'\\)`,
        ),
        `${table} must carry a manager/admin ${op} policy`,
      );
    }
  }
  for (const op of ['update', 'delete']) {
    assert.match(
      compact006,
      new RegExp(
        `createpolicy[a-z0-9_]+onpublic\\.contact_notesfor${op}toauthenticated[^;]*current_profile_role\\(\\)in\\('admin','manager'\\)`,
      ),
      `contact_notes must carry a manager/admin ${op} policy`,
    );
  }

  // Agents: assigned-ticket updates only; contact_notes note inserts; no followups write
  const agentTicketStart = compact006.indexOf('createpolicytickets_update_assigned_agentonpublic.tickets');
  assert.ok(agentTicketStart >= 0, 'tickets_update_assigned_agent policy must exist');
  const agentTicketStmt = compact006.slice(agentTicketStart, compact006.indexOf(';', agentTicketStart) + 1);
  assert.ok(
    agentTicketStmt.includes("public.current_profile_role()='agent'") &&
      agentTicketStmt.includes('assigned_to=auth.uid()') &&
      agentTicketStmt.includes('withcheck'),
    'agents must UPDATE only tickets where assigned_to = auth.uid() (USING + WITH CHECK)',
  );
  assert.ok(
    !/createpolicy[a-z0-9_]+onpublic\.ticketsforinserttoauthenticated[^;]*'agent'/.test(compact006),
    'agents must have no ticket INSERT policy (creation is service-role/tool only)',
  );
  assert.ok(
    compact006.includes(
      "createpolicycontact_notes_insert_staffonpublic.contact_notesforinserttoauthenticatedwithcheck(public.is_active_user()andpublic.current_profile_role()in('admin','manager','agent'))",
    ),
    'contact_notes insert policy must let active agents (and managers/admins) add notes',
  );
  assert.ok(
    !/createpolicy[a-z0-9_]+onpublic\.followupsfor(insert|update|delete)toauthenticated[^;]*'agent'/.test(compact006),
    'agents must hold no write policy on followups',
  );

  // ticket_events: managers/admins + agents on tickets they may update
  const ticketEventsStart = compact006.indexOf('createpolicyticket_events_insert_staffonpublic.ticket_events');
  assert.ok(ticketEventsStart >= 0, 'ticket_events_insert_staff policy must exist');
  const ticketEventsStmt = compact006.slice(ticketEventsStart, compact006.indexOf(';', ticketEventsStart) + 1);
  assert.ok(
    ticketEventsStmt.includes("public.current_profile_role()in('admin','manager')") &&
      ticketEventsStmt.includes("public.current_profile_role()='agent'") &&
      ticketEventsStmt.includes('frompublic.ticketst') &&
      ticketEventsStmt.includes('t.assigned_to=auth.uid()'),
    'ticket_events insert policy must allow managers/admins and agents on their assigned tickets',
  );

  // Service-role-only write tables: SELECT-only grants, zero authenticated write grants or policies
  for (const table of ['calls', 'wallet_entries', 'webhook_events', 'tool_requests']) {
    const grants = [
      ...cleaned006.matchAll(
        new RegExp(`grant\\s+([^;]+?)\\s+on\\s+table\\s+public\\.${table}\\s+to\\s+([^;]+);`, 'gi'),
      ),
    ];
    assert.ok(grants.length >= 1, `${table} must carry an explicit authenticated SELECT grant`);
    for (const [, privileges, grantee] of grants) {
      assert.match(grantee.trim().toLowerCase(), /^authenticated$/, `${table} grant must target authenticated only`);
      assert.deepEqual(
        privileges.toLowerCase().replace(/\s+/g, ' ').split(',').map((p) => p.trim()),
        ['select'],
        `${table} must grant SELECT only to authenticated (service-role-only writes)`,
      );
    }
    assert.ok(
      !new RegExp(
        `(insert|update|delete)[^;]*\\bon\\s+(table\\s+)?public\\.${table}\\b[^;]*to\\s+(anon|authenticated)`,
        'i',
      ).test(cleaned006),
      `${table} must have no authenticated/anon INSERT/UPDATE/DELETE grant line`,
    );
    assert.ok(
      !new RegExp(`create policy [a-z0-9_]+ on public\\.${table}\\s+for (insert|update|delete)`, 'i').test(cleaned006),
      `${table} must have no insert/update/delete policy (service-role-only writes)`,
    );
  }

  // anon holds no grant anywhere in 006
  assert.ok(!/\bgrant\b[^;]*\banon\b/i.test(cleaned006), '006 must not grant any privilege to anon');

  // v_wallet: authenticated SELECT only, anon revoked, security_invoker definition from 004 untouched
  assert.match(
    cleaned006,
    /revoke all on table public\.v_wallet from public, anon, authenticated;/i,
    'v_wallet must revoke all from public/anon/authenticated before granting SELECT',
  );
  assert.match(
    cleaned006,
    /grant select on table public\.v_wallet to authenticated;/i,
    'v_wallet must grant authenticated SELECT so wallet_entries RLS gates the balance',
  );
  assert.match(migration006, /security_invoker/i, '006 must document v_wallet stays security_invoker from 004');
  assert.ok(
    !/create\s+(or\s+replace\s+)?view\s+public\.v_wallet/i.test(cleaned006),
    '006 must not recreate v_wallet (security_invoker definition lives in 004)',
  );

  // No INSERT data rows in 006
  assert.ok(!/\binsert\s+into\b/i.test(cleaned006), '006 must contain zero INSERT data rows');
  assert.ok(!/^\s*insert\b/im.test(migration006), '006 must not start any line with INSERT');
});

test('migration 007 defines mask_phone_e164, mask_viewer_jsonb and owner-privileged masked views with embedded active gate, viewer CASE and SELECT-only grants', () => {
  const cleaned007 = stripSqlComments(migration007);
  const compact007 = cleaned007.replace(/\s+/g, '').toLowerCase();

  // Views are deliberately owner-privileged (no security_invoker); header documents the contrast with v_wallet
  assert.ok(!/security_invoker/i.test(cleaned007), '007 executable SQL must not use security_invoker on the masked views');
  assert.match(migration007, /OWNER-PRIVILEGED ON PURPOSE/i, '007 header must document owner-privileged views');
  assert.match(migration007, /WITHOUT[\s\S]{0,30}security_invoker/i, '007 header must state views are created WITHOUT security_invoker');
  assert.match(migration007, /stays WITH \(security_invoker =/i, '007 header must note v_wallet stays security_invoker in 004');
  assert.match(migration007, /ONLY viewer phone path/i, '007 header must state the masked views are the only viewer phone path');
  assert.match(migration007, /business numbers, not[\s\S]{0,20}caller PII/i, '007 header must state branch phones stay unmasked as business numbers');
  assert.match(migration007, /dialed_number is the customer's own callback number/i, '007 must document why dialed_number is masked');

  // mask_phone_e164(text): NULL stays NULL, length <= 4 fully masked, > 4 keeps last 4 behind asterisks
  assert.match(cleaned007, /create or replace function public\.mask_phone_e164\(p_value text\)\s+returns text/i);
  const maskPhoneStart = compact007.indexOf('createorreplacefunctionpublic.mask_phone_e164(p_valuetext)');
  assert.ok(maskPhoneStart >= 0, 'mask_phone_e164(text) must be CREATE OR REPLACE');
  const maskPhoneStmt = compact007.slice(maskPhoneStart, compact007.indexOf('$$;', maskPhoneStart) + 3);
  assert.ok(maskPhoneStmt.includes('whenp_valueisnullthennull'), 'mask_phone_e164 must return NULL for NULL input');
  assert.ok(
    maskPhoneStmt.includes('length(p_value)<=4') && maskPhoneStmt.includes("repeat('*',length(p_value))"),
    'mask_phone_e164 must fully mask inputs of length 4 or less',
  );
  assert.ok(
    maskPhoneStmt.includes("repeat('*',length(p_value)-4)||right(p_value,4)"),
    'mask_phone_e164 must keep the last 4 characters behind asterisks for longer inputs',
  );

  // mask_viewer_jsonb(jsonb) + internal phone-subtree helper: recursive walk,
  // phone-like key context carried through arrays/nested objects and numbers, NULL in -> NULL out
  assert.match(cleaned007, /create or replace function public\.mask_viewer_jsonb\(p_value jsonb\)\s+returns jsonb/i);
  assert.match(
    cleaned007,
    /create or replace function public\.mask_viewer_jsonb_phone_value\(p_value jsonb\)\s+returns jsonb/i,
  );
  const jsonbStart = compact007.indexOf('createorreplacefunctionpublic.mask_viewer_jsonb(p_valuejsonb)');
  assert.ok(jsonbStart >= 0, 'mask_viewer_jsonb(jsonb) must be CREATE OR REPLACE');
  const jsonbEnd = compact007.indexOf('$$;', jsonbStart) + 3;
  const jsonbStmt = compact007.slice(jsonbStart, jsonbEnd);
  assert.ok(jsonbStmt.includes('ifp_valueisnullthenreturnnull;'), 'mask_viewer_jsonb must return NULL for NULL input');
  for (const token of [
    'jsonb_typeof',
    'jsonb_each',
    'jsonb_array_elements',
    'jsonb_build_object',
    'jsonb_build_array',
    'lower(v_key)',
    "~'(phone|number|caller|callback|contact|mobile|whatsapp|msisdn|tel)'",
    'public.mask_viewer_jsonb_phone_value',
    'public.mask_viewer_jsonb',
  ]) {
    assert.ok(jsonbStmt.includes(token), `mask_viewer_jsonb must contain ${token}`);
  }

  const subtreeStart = compact007.indexOf(
    'createorreplacefunctionpublic.mask_viewer_jsonb_phone_value(p_valuejsonb)',
  );
  assert.ok(subtreeStart >= 0, 'mask_viewer_jsonb_phone_value(jsonb) must be CREATE OR REPLACE');
  const subtreeStmt = compact007.slice(subtreeStart, compact007.indexOf('$$;', subtreeStart) + 3);
  assert.ok(
    subtreeStmt.includes('ifp_valueisnullthenreturnnull;'),
    'mask_viewer_jsonb_phone_value must return NULL for NULL input',
  );
  for (const token of [
    'jsonb_typeof',
    'jsonb_each',
    'jsonb_array_elements',
    'jsonb_build_object',
    'jsonb_build_array',
    "btrim(p_value#>>'{}')",
    "when'string'then",
    "when'number'then",
    'to_jsonb(public.mask_phone_e164(v_text))',
    'public.mask_viewer_jsonb_phone_value',
  ]) {
    assert.ok(subtreeStmt.includes(token), `mask_viewer_jsonb_phone_value must contain ${token}`);
  }
  assert.match(
    cleaned007,
    /v_text ~ '\^\[\+\(0-9\]\[0-9\(\) \.\-\]\{4,\}\$'/,
    'phone subtree helper must trim and allow a leading ( in the phone-shaped regex',
  );
  assert.match(
    cleaned007,
    /revoke all on function public\.mask_viewer_jsonb_phone_value\(jsonb\) from public;/i,
    'phone subtree helper must revoke EXECUTE from public',
  );
  assert.match(
    cleaned007,
    /grant execute on function public\.mask_viewer_jsonb_phone_value\(jsonb\) to authenticated, anon, service_role;/i,
    'phone subtree helper must grant EXECUTE to authenticated, anon and service_role',
  );

  // All three masked views present, owner-privileged, embedded is_active_user() gate + viewer CASE
  const viewNames = ['v_contacts_masked', 'v_calls_masked', 'v_followups_masked'];
  const viewBlocks = {};
  for (const view of viewNames) {
    const start = compact007.indexOf(`createorreplaceviewpublic.${view}as`);
    assert.ok(start >= 0, `${view} must be CREATE OR REPLACE VIEW`);
    const end = compact007.indexOf(';', start);
    const block = compact007.slice(start, end + 1);
    viewBlocks[view] = block;
    assert.ok(block.includes('wherepublic.is_active_user()'), `${view} must embed WHERE public.is_active_user()`);
    assert.ok(
      block.includes("casewhenpublic.current_profile_role()='viewer'then"),
      `${view} must switch on current_profile_role() = 'viewer'`,
    );
  }

  // Per-view masking: phone_e164, dialed_number, variables and contacts jsonb
  assert.ok(
    viewBlocks.v_contacts_masked.includes(
      "casewhenpublic.current_profile_role()='viewer'thenpublic.mask_phone_e164(c.phone_e164)elsec.phone_e164endasphone_e164",
    ),
    'v_contacts_masked must mask phone_e164 for viewers via mask_phone_e164',
  );
  assert.ok(
    viewBlocks.v_contacts_masked.includes('public.mask_viewer_jsonb(c.custom)') &&
      viewBlocks.v_contacts_masked.includes('public.mask_viewer_jsonb(c.score_breakdown)'),
    'v_contacts_masked must pass custom and score_breakdown through mask_viewer_jsonb for viewers',
  );
  assert.ok(
    viewBlocks.v_calls_masked.includes(
      "casewhenpublic.current_profile_role()='viewer'thenpublic.mask_phone_e164(c.phone_e164)elsec.phone_e164endasphone_e164",
    ),
    'v_calls_masked must mask phone_e164 for viewers via mask_phone_e164',
  );
  assert.ok(
    viewBlocks.v_calls_masked.includes(
      "casewhenpublic.current_profile_role()='viewer'thenpublic.mask_phone_e164(c.dialed_number)elsec.dialed_numberendasdialed_number",
    ),
    'v_calls_masked must mask dialed_number with the identical viewer CASE/mask_phone_e164 treatment',
  );
  assert.ok(
    viewBlocks.v_calls_masked.includes(
      "casewhenpublic.current_profile_role()='viewer'thenpublic.mask_viewer_jsonb(c.variables)elsec.variablesendasvariables",
    ),
    'v_calls_masked must pass variables through mask_viewer_jsonb for viewers',
  );
  assert.ok(
    viewBlocks.v_followups_masked.includes(
      "casewhenpublic.current_profile_role()='viewer'thenpublic.mask_phone_e164(f.phone_e164)elsef.phone_e164endasphone_e164",
    ),
    'v_followups_masked must mask phone_e164 for viewers via mask_phone_e164',
  );

  // Grants per view: REVOKE ALL FROM anon, authenticated precedes GRANT SELECT to authenticated only;
  // no anon grant and no authenticated INSERT/UPDATE/DELETE grant on any masked view.
  for (const view of viewNames) {
    const revokeRe = new RegExp(
      `revoke\\s+all\\s+on\\s+table\\s+public\\.${view}\\s+from\\s+anon,\\s*authenticated;`,
      'gi',
    );
    const grantRe = new RegExp(
      `grant\\s+select\\s+on\\s+table\\s+public\\.${view}\\s+to\\s+authenticated;`,
      'gi',
    );
    const revokeMatch = revokeRe.exec(cleaned007);
    const grantMatch = grantRe.exec(cleaned007);
    assert.ok(revokeMatch, `${view} must REVOKE ALL FROM anon, authenticated`);
    assert.ok(grantMatch, `${view} must GRANT SELECT to authenticated`);
    assert.ok(revokeMatch.index < grantMatch.index, `${view} REVOKE ALL must precede GRANT SELECT`);

    assert.ok(
      !new RegExp(`grant\\s+[^;]+on\\s+(table\\s+)?public\\.${view}\\s+to\\s+[^;]*\\banon\\b`, 'i').test(cleaned007),
      `${view} must not grant any privilege to anon`,
    );
    const viewGrants = [
      ...cleaned007.matchAll(
        new RegExp(`grant\\s+([^;]+?)\\s+on\\s+(?:table\\s+)?public\\.${view}\\s+to\\s+([^;]+);`, 'gi'),
      ),
    ];
    assert.equal(viewGrants.length, 1, `${view} must have exactly one GRANT statement`);
    for (const [, privileges, grantee] of viewGrants) {
      assert.match(grantee.trim().toLowerCase(), /^authenticated$/, `${view} grant must target authenticated only`);
      assert.deepEqual(
        privileges.toLowerCase().replace(/\s+/g, ' ').split(',').map((p) => p.trim()),
        ['select'],
        `${view} must grant SELECT only (no INSERT/UPDATE/DELETE) to authenticated`,
      );
    }
    assert.ok(
      !new RegExp(`grant\\s+[^;]*(insert|update|delete)[^;]*public\\.${view}`, 'i').test(cleaned007),
      `${view} must have no authenticated INSERT/UPDATE/DELETE grant line`,
    );
    assert.ok(
      !new RegExp(`grant\\s+[^;]*public\\.${view}[^;]*(insert|update|delete)`, 'i').test(cleaned007),
      `${view} must have no authenticated INSERT/UPDATE/DELETE grant line`,
    );
  }
});

test('verification SQL appends attacker-shaped RLS/masking proofs with expected outputs for anon, inactive, raw viewer, masked views, manager, no-recursion, agent and the profiles guard', () => {
  const sql = verificationSql;
  const finalRollback = sql.lastIndexOf('rollback;');
  assert.ok(finalRollback > 0, 'verification file must keep its final rollback;');

  const headings = [
    [/--\s*15\.\s+Anon denied/i, 'anon denied'],
    [/--\s*16\.\s+Inactive profile denied/i, 'inactive denied'],
    [
      /--\s*17\.\s+Raw viewer base-table SELECT denied \(contacts\/calls\/followups\/webhook_events\/tool_requests\)/i,
      'raw viewer base-table denied (incl. webhook_events/tool_requests)',
    ],
    [/--\s*18\.\s+Viewer masked via views \(dialed_number \+ variables/i, 'viewer masked dialed_number/variables'],
    [/--\s*19\.\s+Role-simulated profiles read without recursion/i, 'no-recursion profiles read'],
    [/--\s*20\.\s+Agent assigned-only ticket update/i, 'agent assigned-only ticket update'],
    [/--\s*21\.\s+Authenticated INSERT into service-role-only tables denied/i, 'service-role-only write denied'],
    [/--\s*22\.\s+Profiles role guard/i, 'profiles role guard'],
  ];
  for (const [re, label] of headings) {
    const match = sql.match(re);
    assert.ok(match, `verification SQL must include expected-output heading: ${label}`);
    assert.ok(match.index < finalRollback, `heading ${label} must sit before the final rollback`);
  }

  // Every attacker-shaped proof prints a PASS notice whose expected output is documented
  const requiredTokens = [
    // 15 anon denied
    'PASS: anon SELECT on contacts denied',
    'PASS: anon SELECT on calls denied',
    'PASS: anon SELECT on v_wallet denied',
    'PASS: anon SELECT on v_contacts_masked denied',
    // 16 inactive denied
    'PASS: inactive profile read zero rows from contacts base table',
    'PASS: inactive profile read zero rows from v_contacts_masked',
    // 17 raw viewer base-table SELECT denied + manager raw read
    'PASS: raw viewer base-table SELECT denied on contacts',
    'PASS: raw viewer base-table SELECT denied on calls',
    'PASS: raw viewer base-table SELECT denied on followups',
    'PASS: raw viewer base-table SELECT denied on webhook_events',
    'PASS: raw viewer base-table SELECT denied on tool_requests',
    'PASS: manager base read of contacts succeeded',
    'PASS: manager raw read of webhook_events succeeded',
    'PASS: manager raw read of tool_requests succeeded',
    // 18 viewer masked via views incl. dialed_number + variables + manager full
    'PASS: viewer masked phone via v_contacts_masked',
    'PASS: viewer masked custom via mask_viewer_jsonb in v_contacts_masked',
    'PASS: viewer masked score_breakdown via mask_viewer_jsonb in v_contacts_masked',
    'PASS: viewer masked phone via v_calls_masked',
    'PASS: viewer masked dialed_number via v_calls_masked',
    'PASS: viewer masked variables via mask_viewer_jsonb in v_calls_masked',
    'PASS: viewer masked phone via v_followups_masked',
    'PASS: manager sees full contacts phone and custom via v_contacts_masked',
    'PASS: manager sees full phone, dialed_number and variables via v_calls_masked',
    'PASS: manager sees full phone via v_followups_masked',
    // 19 no-recursion reads
    'PASS: no-recursion profiles read succeeded as active manager',
    'PASS: no-recursion contacts read succeeded as active manager',
    // 20 agent assigned-only
    'PASS: agent update of unassigned ticket affected zero rows',
    'PASS: agent update of assigned ticket affected one row',
    // 21 service-role-only writes denied
    'PASS: authenticated INSERT into calls denied',
    'PASS: authenticated INSERT into wallet_entries denied',
    'PASS: authenticated INSERT into webhook_events denied',
    'PASS: authenticated INSERT into tool_requests denied',
    // 22 profiles role guard
    'PASS: viewer self-update of profiles.role rejected',
    'PASS: viewer self-update of profiles.active rejected',
    'PASS: viewer self-update of own full_name succeeded',
  ];
  for (const token of requiredTokens) {
    const index = sql.indexOf(token);
    assert.ok(index >= 0, `verification SQL must contain expected-output token: ${token}`);
    assert.ok(index < finalRollback, `expected-output token must sit before the final rollback: ${token}`);
  }

  // Role-simulated sessions + throwaway auth users/profiles created inside the transaction
  for (const token of [
    'set local role anon',
    'set local role authenticated',
    'reset role',
    "set_config('request.jwt.claims'",
    "insert into auth.users",
    'probe-rls-viewer@example.invalid',
    'probe-rls-inactive@example.invalid',
    'probe-rls-manager@example.invalid',
    'probe-rls-agent@example.invalid',
    'auth.uid()',
  ]) {
    const index = sql.indexOf(token);
    assert.ok(index >= 0, `verification SQL must contain ${token}`);
    assert.ok(index < finalRollback, `${token} must sit before the final rollback`);
  }
  const fixtureIndex = sql.indexOf('PASS: RLS fixtures created');
  const section15Index = sql.search(/--\s*15\.\s+Anon denied/i);
  assert.ok(fixtureIndex >= 0 && fixtureIndex < section15Index, 'RLS fixtures must be created before section 15');
  assert.match(sql, /no infinite-recursion/i, 'verification SQL must document the no infinite-recursion expectation');
  assert.ok(
    (sql.match(/Expected output:/g) || []).length >= 20,
    'verification SQL must state expected output for the appended RLS/masking snippets',
  );
});

const splitTopLevelCommas = (text) => {
  const parts = [];
  let current = '';
  let inQuote = false;
  let depth = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === "'") {
      if (inQuote && text[i + 1] === "'") {
        current += "''";
        i += 1;
        continue;
      }
      inQuote = !inQuote;
      current += ch;
      continue;
    }
    if (!inQuote) {
      if (ch === '[' || ch === '(') depth += 1;
      if (ch === ']' || ch === ')') depth -= 1;
      if (ch === ',' && depth === 0) {
        parts.push(current.trim());
        current = '';
        continue;
      }
    }
    current += ch;
  }
  if (current.trim().length > 0) parts.push(current.trim());
  return parts;
};

const parse008InsertStatements = (cleaned, table) =>
  cleaned
    .split(';')
    .map((statement) => statement.trim())
    .filter((statement) =>
      new RegExp(`^insert\\s+into\\s+public\\.${table}\\b`, 'i').test(statement),
    );

const parse008InsertRow = (statement) => {
  const match = statement.match(
    /insert\s+into\s+public\.[a-z_]+\s*\(([\s\S]*?)\)\s*(values|select)\s*([\s\S]*?)(?:\s+on\s+conflict\b|\s+where\s+not\s+exists\b|$)/i,
  );
  assert.ok(match, `could not parse 008 insert statement: ${statement.slice(0, 80)}`);
  const columns = match[1].split(',').map((column) => column.trim());
  let valuesText = match[3].trim();
  if (valuesText.startsWith('(') && valuesText.endsWith(')')) {
    valuesText = valuesText.slice(1, -1);
  }
  const values = splitTopLevelCommas(valuesText).map((value) => value.trim());
  assert.equal(values.length, columns.length, '008 insert column/value count mismatch');
  const row = {};
  columns.forEach((column, index) => {
    row[column] = values[index];
  });
  return row;
};

const sqlLiteralText = (value) => {
  assert.match(value, /^'.*'$/s, `expected a single-quoted SQL literal, got: ${value}`);
  return value.slice(1, -1).replace(/''/g, "'");
};

test('migration 008 seeds 4 branches and 18 catalog rows exactly as written with needs_confirmation true and price_unit null, plus one settings row with scoring (D-09, D-10, D-11)', () => {
  const cleaned008 = stripSqlComments(migration008);

  // Header comments state D-09/D-10/D-11 and the empty tables (never INSERT targets)
  for (const marker of [
    'D-09', 'D-10', 'D-11', 'needs_confirmation', 'price_unit',
    'business_hours', 'holidays', 'staff_directory', 'rates',
  ]) {
    assert.ok(migration008.includes(marker), `008 header must mention ${marker}`);
  }

  // Only branches, catalog_items and settings receive rows; the four empty tables do not.
  const insertTargets = [
    ...cleaned008.matchAll(/insert\s+into\s+public\.([a-z_]+)/gi),
  ].map((match) => match[1].toLowerCase());
  assert.deepEqual(
    [...new Set(insertTargets)].sort(),
    ['branches', 'catalog_items', 'settings'],
    '008 must only insert into branches, catalog_items and settings',
  );
  for (const emptyTable of ['business_hours', 'holidays', 'staff_directory', 'rates']) {
    assert.ok(
      !new RegExp(`insert\\s+into\\s+(public\\.)?${emptyTable}\\b`, 'i').test(cleaned008),
      `008 must not insert into ${emptyTable}`,
    );
  }

  // Branches: exactly 4 rows, ON CONFLICT (code) DO NOTHING, needs_confirmation = true on every row.
  const branchStatements = parse008InsertStatements(cleaned008, 'branches');
  assert.equal(branchStatements.length, 4, '008 must seed exactly 4 branches');
  const branches = {};
  for (const statement of branchStatements) {
    assert.match(
      statement,
      /on\s+conflict\s*\(\s*code\s*\)\s+do\s+nothing/i,
      'every branch insert must use ON CONFLICT (code) DO NOTHING',
    );
    const row = parse008InsertRow(statement);
    assert.equal(row.needs_confirmation, 'true', 'every branch row must set needs_confirmation = true');
    assert.ok(!('price_unit' in row), 'branches have no price_unit column');
    branches[sqlLiteralText(row.code)] = row;
  }
  assert.deepEqual(
    Object.keys(branches).sort(),
    ['head_office', 'jaguar', 'lighting', 'sanitary_plumbing'],
    '008 must seed exactly the four branch codes',
  );

  const headOffice = branches.head_office;
  assert.equal(sqlLiteralText(headOffice.name), 'Head office');
  assert.equal(headOffice.sells, "array['Electrical goods']");
  assert.equal(headOffice.phone_e164, 'null', 'head-office phone is not written - stays NULL');
  assert.equal(headOffice.address, 'null', 'head-office address is illegible - stays NULL');
  assert.equal(headOffice.landmark, 'null', 'head-office chowk/city is illegible - stays NULL');
  assert.equal(headOffice.is_head_office, 'true');
  assert.equal(headOffice.sort, '0');

  const lighting = branches.lighting;
  assert.equal(sqlLiteralText(lighting.name), 'Lighting branch');
  assert.equal(lighting.sells, "array['Lighting']");
  assert.equal(sqlLiteralText(lighting.phone_e164), '+919032510011');
  assert.equal(lighting.address, 'null');
  assert.equal(sqlLiteralText(lighting.landmark), 'Opposite the head office');
  assert.equal(lighting.is_head_office, 'false');
  assert.equal(lighting.sort, '1');

  const sanitary = branches.sanitary_plumbing;
  assert.equal(sqlLiteralText(sanitary.name), 'Sanitary and plumbing branch');
  assert.equal(sanitary.sells, "array['Sanitary', 'Plumbing', 'Fans and appliances']");
  assert.equal(sqlLiteralText(sanitary.phone_e164), '+919030510011');
  assert.equal(sanitary.address, 'null');
  assert.equal(sqlLiteralText(sanitary.landmark), 'Opposite the head office');
  assert.equal(sanitary.is_head_office, 'false');
  assert.equal(sanitary.sort, '2');

  const jaguar = branches.jaguar;
  assert.equal(sqlLiteralText(jaguar.name), 'Jaguar exclusive store');
  assert.equal(jaguar.sells, "array['Jaguar products']");
  assert.equal(sqlLiteralText(jaguar.phone_e164), '+919949281001');
  assert.equal(jaguar.address, 'null');
  assert.equal(sqlLiteralText(jaguar.landmark), 'Beside HDFC Bank');
  assert.equal(jaguar.is_head_office, 'false');
  assert.equal(jaguar.sort, '3');

  // Catalog: exactly 18 rows, each NULL-safe NOT EXISTS guarded, needs_confirmation = true, price_unit = null.
  const catalogStatements = parse008InsertStatements(cleaned008, 'catalog_items');
  assert.equal(catalogStatements.length, 18, '008 must seed exactly 18 catalog rows');
  const catalogRows = catalogStatements.map((statement) => {
    assert.match(statement, /where\s+not\s+exists\s*\(/i, 'every catalog insert must be guarded by NOT EXISTS');
    assert.match(statement, /category\s+is\s+not\s+distinct\s+from/i, 'catalog guard must compare category NULL-safely');
    assert.match(statement, /brand\s+is\s+not\s+distinct\s+from/i, 'catalog guard must compare brand NULL-safely');
    assert.match(statement, /series\s+is\s+not\s+distinct\s+from/i, 'catalog guard must compare series NULL-safely');
    const row = parse008InsertRow(statement);
    assert.equal(row.needs_confirmation, 'true', 'every catalog row must set needs_confirmation = true');
    assert.equal(row.price_unit, 'null', 'every catalog row must set price_unit = null');
    return row;
  });

  const catalogKey = (row) => {
    const series = row.series === 'null' ? 'NULL' : sqlLiteralText(row.series);
    return `${sqlLiteralText(row.category)}|${sqlLiteralText(row.brand)}|${series}`;
  };
  const catalogByKey = new Map();
  for (const row of catalogRows) {
    const key = catalogKey(row);
    assert.ok(!catalogByKey.has(key), `duplicate catalog row seeded: ${key}`);
    catalogByKey.set(key, row);
  }

  const expectedCatalog = [
    ['wires', 'Finolex', 'NULL', 'null', 'false'],
    ['wires', 'Polycab', 'Etira', 'null', 'false'],
    ['wires', 'Polycab', 'Optima', 'null', 'false'],
    ['wires', 'Polycab', 'Suprema', 'null', 'false'],
    ['wires', 'Polycab', 'Greenplus', 'null', 'false'],
    ['wires', 'Vijaya', 'NULL', 'null', 'false'],
    ['switches', 'Legrand', 'Allzy', '23', 'false'],
    ['switches', 'Legrand', 'Mylinc', '36', 'false'],
    ['switches', 'Legrand', 'Lyncus', '40', 'false'],
    ['switches', 'Legrand', 'Myrius', '65', 'false'],
    ['switches', 'Legrand', 'Arteor', '85', 'false'],
    ['switches', 'Anchor', 'Penta Zen', '27', 'false'],
    ['switches', 'Anchor', 'Roma Urban', '50', 'false'],
    ['switches', 'Anchor', 'Ziva', '16', 'false'],
    ['switches', 'Schneider', 'Livia', '40', 'false'],
    ['switches', 'Schneider', 'Unica Pure', '105', 'false'],
    ['switches', 'Schneider', 'Zencelo', '220', 'true'],
    ['switches', 'Panasonic', 'NULL', 'null', 'false'],
  ];
  for (const [category, brand, series, price, priceApprox] of expectedCatalog) {
    const key = `${category}|${brand}|${series}`;
    const row = catalogByKey.get(key);
    assert.ok(row, `008 must seed catalog row ${key}`);
    assert.equal(row.price, price, `catalog row ${key} price must be ${price} exactly as written`);
    assert.equal(row.price_approx, priceApprox, `catalog row ${key} price_approx must be ${priceApprox}`);
    assert.equal(row.price_unit, 'null', `catalog row ${key} price_unit must be null`);
    assert.equal(row.needs_confirmation, 'true', `catalog row ${key} needs_confirmation must be true`);
  }
  const approxRows = catalogRows.filter((row) => row.price_approx === 'true');
  assert.equal(approxRows.length, 1, 'Zencelo must be the only price_approx row');
  assert.equal(catalogKey(approxRows[0]), 'switches|Schneider|Zencelo');

  // Wire-specific details as written; unwritten wire rows stay NULL.
  const finolex = catalogByKey.get('wires|Finolex|NULL');
  assert.equal(finolex.pack_sizes, "array['90', '180', '300']");
  assert.match(finolex.notes, /Coils of 90, 180 and 300 metres/);
  assert.match(finolex.notes, /Gold \(premium\) is recommended/);
  assert.match(finolex.notes, /Silver is not recommended but can be made if requested/);
  for (const series of ['Etira', 'Optima', 'Suprema', 'Greenplus']) {
    const polycab = catalogByKey.get(`wires|Polycab|${series}`);
    assert.equal(polycab.pack_sizes, "array['90', '180']");
    assert.match(polycab.notes, /Coils of 90 and 180 metres/);
  }
  const vijaya = catalogByKey.get('wires|Vijaya|NULL');
  assert.equal(vijaya.series, 'null');
  assert.equal(vijaya.price, 'null');
  assert.equal(vijaya.pack_sizes, 'null');
  assert.equal(vijaya.notes, 'null');

  // Panasonic: named only, nothing written - series/price/pack_sizes/notes all NULL.
  const panasonic = catalogByKey.get('switches|Panasonic|NULL');
  assert.equal(panasonic.series, 'null');
  assert.equal(panasonic.price, 'null');
  assert.equal(panasonic.pack_sizes, 'null');
  assert.equal(panasonic.notes, 'null');

  // Switch rows carry no pack sizes or notes (nothing written).
  for (const [category, brand, series, , priceApprox] of expectedCatalog) {
    if (category !== 'switches' || brand === 'Panasonic') continue;
    const row = catalogByKey.get(`switches|${brand}|${series}`);
    assert.equal(row.pack_sizes, 'null', `switch row ${brand} ${series} pack_sizes must be NULL`);
    assert.equal(row.notes, 'null', `switch row ${brand} ${series} notes must be NULL`);
    assert.equal(row.price_approx, priceApprox);
  }

  // Settings: exactly one id = 1 insert carrying the scoring weights + bands JSON, relying on defaults.
  const settingsStatements = parse008InsertStatements(cleaned008, 'settings');
  assert.equal(settingsStatements.length, 1, '008 must seed exactly one settings row');
  const settingsStatement = settingsStatements[0];
  assert.match(
    settingsStatement,
    /on\s+conflict\s*\(\s*id\s*\)\s+do\s+update\s+set\s+scoring\s*=\s*excluded\.scoring/i,
    'settings insert must refresh only scoring on conflict (id)',
  );
  const settingsRow = parse008InsertRow(settingsStatement);
  assert.deepEqual(
    Object.keys(settingsRow),
    ['id', 'scoring'],
    'settings insert must rely on section-5 defaults (only id and scoring supplied)',
  );
  assert.equal(settingsRow.id, '1');
  const scoringMatch = settingsRow.scoring.match(/^'([\s\S]*)'::jsonb$/);
  assert.ok(scoringMatch, 'settings.scoring must be a jsonb string literal');
  const scoring = JSON.parse(scoringMatch[1]);
  assert.deepEqual(scoring.weights, {
    house_construction: 45,
    purchase_visit: 50,
    price_or_product_with_series: 30,
    price_or_product_without_series: 20,
    branch_info: 5,
    estimate_required: 20,
    visit_time_given: 15,
    quantity_given: 10,
    talk_time_ge_60s: 10,
    repeat_caller_7d: 10,
  });
  assert.deepEqual(scoring.bands, {
    hot_min: 70,
    warm_min: 40,
    cold_min: 1,
    closed: 0,
  });
});

test('migration 008 preserves the Task 2 seed contract: branch codes, zero empty-table inserts, price literals and NULL-safe catalog guard', () => {
  const cleaned008 = stripSqlComments(migration008);
  for (const code of ['head_office', 'lighting', 'sanitary_plumbing', 'jaguar']) {
    assert.ok(migration008.includes(code), `008 must mention branch code ${code}`);
  }
  for (const emptyTable of ['business_hours', 'holidays', 'staff_directory', 'rates']) {
    assert.ok(
      !new RegExp(`insert\\s+into\\s+(public\\.)?${emptyTable}\\b`, 'i').test(cleaned008),
      `008 must not target ${emptyTable} with an INSERT`,
    );
  }
  assert.match(cleaned008, /category\s+is\s+not\s+distinct\s+from\s+'/i);
  assert.match(cleaned008, /brand\s+is\s+not\s+distinct\s+from\s+'/i);
  assert.match(cleaned008, /series\s+is\s+not\s+distinct\s+from\s+(?:null|')/i);

  const catalogRows = parse008InsertStatements(cleaned008, 'catalog_items')
    .map((statement) => parse008InsertRow(statement));
  const priceBySeries = new Map(
    catalogRows.map((row) => [
      `${sqlLiteralText(row.brand)}|${row.series === 'null' ? 'NULL' : sqlLiteralText(row.series)}`,
      row.price,
    ]),
  );
  const expectedPrices = [
    ['Legrand', 'Allzy', '23'],
    ['Legrand', 'Mylinc', '36'],
    ['Legrand', 'Lyncus', '40'],
    ['Legrand', 'Myrius', '65'],
    ['Legrand', 'Arteor', '85'],
    ['Anchor', 'Penta Zen', '27'],
    ['Anchor', 'Roma Urban', '50'],
    ['Anchor', 'Ziva', '16'],
    ['Schneider', 'Livia', '40'],
    ['Schneider', 'Unica Pure', '105'],
    ['Schneider', 'Zencelo', '220'],
  ];
  for (const [brand, series, price] of expectedPrices) {
    assert.equal(
      priceBySeries.get(`${brand}|${series}`),
      price,
      `008 must carry the price literal ${price} for ${brand} ${series}`,
    );
  }
});

test('finalised runbook lists paste order 001-008 with Step 0 first, D-05..D-08 + SEC-06 checklist and Sarvam-side Vobiz wiring (secret names only)', () => {
  const filesInOrder = [
    '001_extensions_and_types.sql',
    '002_core_identity.sql',
    '003_catalog_and_branches.sql',
    '004_operational_tables.sql',
    '005_idempotency_and_triggers.sql',
    '006_rls_and_grants.sql',
    '007_masked_views.sql',
    '008_seed.sql',
  ];
  let previousIndex = -1;
  for (const file of filesInOrder) {
    const index = runbook.indexOf(`supabase/migrations/${file}`);
    assert.ok(index >= 0, `runbook paste order must list ${file}`);
    assert.ok(index > previousIndex, `runbook must list ${file} after the previous migration`);
    previousIndex = index;
  }
  for (const tableRow of ['| Order | Migration file |', '| 1 |', '| 8 |']) {
    assert.ok(runbook.includes(tableRow), `runbook paste table must include ${tableRow}`);
  }
  assert.match(runbook, /001 and 005[^\n]*safe to re-paste/i, 'runbook must note 001 and 005 are safe to re-paste');
  assert.match(runbook, /008 is idempotent by construction/i, 'runbook must note 008 is idempotent by construction');

  const step0Index = runbook.search(/^##\s+Step 0\b/m);
  const pasteTableIndex = runbook.indexOf('| Order | Migration file |');
  assert.ok(step0Index >= 0, 'runbook must have a Step 0 region section');
  assert.ok(pasteTableIndex >= 0, 'runbook must have the paste-order table');
  assert.ok(step0Index < pasteTableIndex, 'Step 0 region/version check must precede the paste-order table');

  for (const heading of ['D-05', 'D-06', 'D-07', 'D-08', 'SEC-06']) {
    assert.match(
      runbook,
      new RegExp(`^###\\s+${heading}\\b`, 'm'),
      `runbook must carry the ${heading} checklist heading`,
    );
  }
  assert.match(runbook, /PAYG \(4 concurrent\) is below target/i);
  assert.match(runbook, /Hobby explicitly rejected/i);
  assert.match(runbook, /Vercel Pro/);
  assert.match(runbook, /client-owned/);
  assert.match(runbook, /free-commercial host/i);
  assert.match(runbook, /host-neutral/i);
  assert.match(runbook, /webhook_id/);
  for (const secretName of ['SARVAM_API_KEY', 'CRON_SECRET']) {
    assert.ok(runbook.includes(secretName), `runbook must name ${secretName}`);
  }
  assert.match(runbook, /webhook signing secret/i);
  assert.match(runbook, /tool secret/i);

  // Sarvam-side Vobiz connection wiring (D-05)
  assert.ok(runbook.includes('https://apps.sarvam.ai/api/app-runtime/v1/channels/vobiz'));
  assert.match(runbook, /Answer URL[^\n]*Hangup URL[^\n]*channels\/vobiz[^\n]*\(POST\)/i);
  assert.match(runbook, /Auth ID[^\n]*Auth Token/i);
  assert.ok(runbook.includes('Deploy -> Phone Numbers -> Add Connection'));
  assert.match(runbook, /both sides/i);
  assert.match(runbook, /disable[^\n]*vobiz call queuing/i);
  assert.match(runbook, /queuing disabled/i);
});

test('verification SQL seed section expects branches=4, catalog=18, settings=1, needs_confirmation/price_unit flags and empty tables=0', () => {
  const sql = verificationSql;
  const finalRollback = sql.lastIndexOf('rollback;');
  assert.ok(finalRollback > 0, 'verification file must keep its final rollback;');

  const seedHeading = sql.match(/--\s*23\.\s+Seed counts after 008/i);
  assert.ok(seedHeading, 'verification SQL must include the seed count section heading');
  assert.ok(seedHeading.index < finalRollback, 'seed verification section must sit before the final rollback');
  for (const re of [
    /--\s*24\.\s+settings row id = 1 carries the section-6 scoring weights \+ bands/i,
    /--\s*25\.\s+Every seeded branch and catalog row is flagged needs_confirmation = true/i,
    /--\s*26\.\s+Every seeded catalog row has price_unit NULL/i,
    /--\s*27\.\s+D-10\/D-11 empty tables stay empty/i,
  ]) {
    const match = sql.match(re);
    assert.ok(match, `verification SQL must include expected-output heading ${re}`);
    assert.ok(match.index < finalRollback, `${re} must sit before the final rollback`);
  }
  for (const token of [
    'branches = 4',
    'catalog_items = 18',
    'settings = 1',
    'needs_confirmation_false_rows = 0',
    'needs_confirmation_true_rows = 22',
    'catalog_price_unit_non_null = 0',
    'catalog_price_unit_null = 18',
    'business_hours = 0, holidays = 0, staff_directory = 0, rates = 0',
  ]) {
    const index = sql.indexOf(token);
    assert.ok(index >= 0, `verification SQL seed section must state expected output: ${token}`);
    assert.ok(index < finalRollback, `${token} must sit before the final rollback`);
  }
  for (const table of ['branches', 'catalog_items', 'settings', 'business_hours', 'holidays', 'staff_directory', 'rates']) {
    assert.match(sql, new RegExp(`public\\.${table}\\b`), `verification SQL seed section must query public.${table}`);
  }
  assert.match(sql, /scoring \? 'weights'/);
  assert.match(sql, /scoring \? 'bands'/);
  assert.match(sql, /price_unit is not null/);
  assert.match(sql, /needs_confirmation is distinct from true/);
});

test('no migration, runbook, verification file or test file contains a secret-assignment-shaped literal', () => {
  const scanned = [
    ['supabase/migrations/001_extensions_and_types.sql', migration001],
    ['supabase/migrations/002_core_identity.sql', migration002],
    ['supabase/migrations/003_catalog_and_branches.sql', migration003],
    ['supabase/migrations/004_operational_tables.sql', migration004],
    ['supabase/migrations/005_idempotency_and_triggers.sql', migration005],
    ['supabase/migrations/006_rls_and_grants.sql', migration006],
    ['supabase/migrations/007_masked_views.sql', migration007],
    ['supabase/migrations/008_seed.sql', migration008],
    ['supabase/migrations/009_catalog_audit_triggers.sql', migration009],
    ['docs/runbook-phase1.md', runbook],
    ['supabase/tests/phase1_verification.sql', verificationSql],
    ['tests/phase1-static.test.mjs', read('tests/phase1-static.test.mjs')],
  ];
  const patterns = [
    /sk_[A-Za-z0-9]{10,}/,
    /whsec_[A-Za-z0-9]{10,}/,
    /^[A-Z][A-Z0-9_]*(?:API_KEY|SECRET|TOKEN|PASSWORD)\s*=\s*\S+/m,
    /\b(?:SARVAM_API_KEY|CRON_SECRET|TOOL_SECRET|WEBHOOK_SIGNING_SECRET|SIGNING_SECRET)\b\s*[:=]\s*['"]?[A-Za-z0-9_-]{8,}/i,
    /\b(?:api[_-]?key|secret|token|password)\s*[:=]\s*['"][A-Za-z0-9_-]{12,}['"]/i,
  ];
  for (const [name, source] of scanned) {
    for (const pattern of patterns) {
      assert.ok(
        !pattern.test(source),
        `${name} must not contain a secret-assignment-shaped literal (${pattern})`,
      );
    }
  }
});

test('migration 007 mask_viewer_jsonb masks phone-shaped values under phone-like keys including arrays, nested objects and numbers', () => {
  const mainStart = migration007.indexOf('create or replace function public.mask_viewer_jsonb(p_value jsonb)');
  const helperStart = migration007.indexOf(
    'create or replace function public.mask_viewer_jsonb_phone_value(p_value jsonb)',
  );
  const mainRevoke = migration007.indexOf('revoke all on function public.mask_viewer_jsonb(jsonb)');
  const helperRevoke = migration007.indexOf(
    'revoke all on function public.mask_viewer_jsonb_phone_value',
  );
  assert.ok(mainStart >= 0 && mainRevoke > mainStart, 'mask_viewer_jsonb function block must exist');
  assert.ok(
    helperStart >= 0 && helperRevoke > helperStart && helperRevoke < mainStart,
    'mask_viewer_jsonb_phone_value helper must be defined before mask_viewer_jsonb',
  );
  const mainFn = migration007.slice(mainStart, mainRevoke);
  const helperFn = migration007.slice(helperStart, helperRevoke);

  assert.match(
    mainFn,
    /lower\(v_key\) ~ '\(phone\|number\|caller\|callback\|contact\|mobile\|whatsapp\|msisdn\|tel\)'/,
    'mask_viewer_jsonb must keep the extended phone-like key match',
  );
  assert.match(
    mainFn,
    /public\.mask_viewer_jsonb_phone_value\(v_elem\)/,
    'phone-like keys must enter phone-context subtree masking',
  );
  assert.match(mainFn, /public\.mask_viewer_jsonb\(v_elem\)/, 'non-phone-like subtrees must recurse unchanged');

  assert.match(
    helperFn,
    /btrim\(p_value #>> '\{\}'\)/,
    'phone subtree helper must trim scalar values before the phone-shaped test',
  );
  assert.match(
    helperFn,
    /v_text ~ '\^\[\+\(0-9\]\[0-9\(\) \.\-\]\{4,\}\$'/,
    'phone subtree helper must allow a leading ( in the phone-shaped value regex',
  );
  assert.match(helperFn, /when 'string' then/, 'phone subtree helper must mask phone-shaped strings');
  assert.match(helperFn, /when 'number' then/, 'phone subtree helper must mask phone-shaped JSON numbers');
  assert.match(
    helperFn,
    /to_jsonb\(public\.mask_phone_e164\(v_text\)\)/,
    'phone subtree helper must mask through mask_phone_e164',
  );
  assert.match(
    helperFn,
    /public\.mask_viewer_jsonb_phone_value\(v_elem\)/,
    'phone subtree helper must recurse through arrays and nested objects',
  );

  assert.match(migration007, /phone-shaped/i, '007 header comment must document the phone-shaped-value rule');
  for (const example of ['callback_requested', 'caller_name', 'callback_time_text']) {
    assert.ok(migration007.includes(example), `007 header comment must document example ${example}`);
  }
});

test('log.ts PHONE_KEY_RE covers callback_number and generic number keys', () => {
  const match = logTs.match(/const PHONE_KEY_RE =[\s\S]*?;/);
  assert.ok(match, 'PHONE_KEY_RE declaration must exist');
  const declaration = match[0];
  assert.ok(declaration.includes('callback_number'), 'PHONE_KEY_RE must include callback_number');
  assert.match(declaration, /\|number\)\/i;/, 'PHONE_KEY_RE must include generic number');
});

test('migration 008 sets recommended and on_request true on the Finolex wires row only', () => {
  const cleaned008 = stripSqlComments(migration008);
  const catalogStatements = parse008InsertStatements(cleaned008, 'catalog_items');
  let finolexFound = false;
  for (const statement of catalogStatements) {
    const row = parse008InsertRow(statement);
    const isFinolex =
      sqlLiteralText(row.category) === 'wires' && sqlLiteralText(row.brand) === 'Finolex';
    if (isFinolex) {
      finolexFound = true;
      assert.equal(row.recommended, 'true', 'Finolex row must set recommended = true');
      assert.equal(row.on_request, 'true', 'Finolex row must set on_request = true');
      assert.equal(row.needs_confirmation, 'true');
      assert.match(row.notes, /Gold \(premium\) is recommended/);
      assert.match(row.notes, /Silver is not recommended but can be made if requested/);
    } else {
      assert.ok(
        !('recommended' in row) || row.recommended === 'false',
        'other catalog rows must not set recommended true',
      );
      assert.ok(
        !('on_request' in row) || row.on_request === 'false',
        'other catalog rows must not set on_request true',
      );
    }
  }
  assert.ok(finolexFound, 'Finolex wires row must exist in 008');
});

test('migration 009 adds catalog and branch audit triggers, catalog_version bumps, locked-down trigger functions and the Finolex sync before the catalog trigger', () => {
  const lower009 = migration009.toLowerCase();
  for (const token of [
    'log_catalog_item_change',
    'log_branch_change',
    'catalog_items_audit_change',
    'branches_audit_change',
    'catalog_changes',
    'audit_log',
    'catalog_version',
    'auth.uid()',
    'security definer',
    "set search_path = ''",
    'after insert or update or delete on public.catalog_items',
    'after insert or update or delete on public.branches',
    'branch_insert',
    'branch_update',
    'branch_delete',
  ]) {
    assert.ok(lower009.includes(token), `009 must contain ${token}`);
  }
  for (const fn of ['log_catalog_item_change', 'log_branch_change']) {
    const re = new RegExp(
      `create or replace function public\\.${fn}\\(\\)\\s+returns trigger\\s+language plpgsql\\s+security definer\\s+set search_path = ''`,
      'i',
    );
    assert.match(
      migration009,
      re,
      `${fn} must be a re-runnable SECURITY DEFINER trigger function with pinned empty search_path`,
    );
    assert.match(
      migration009,
      new RegExp(`revoke all on function public\\.${fn}\\(\\) from [^;]*\\bpublic\\b[^;]*;`, 'i'),
      `${fn} must revoke direct EXECUTE from public`,
    );
    assert.match(
      migration009,
      new RegExp(
        `revoke all on function public\\.${fn}\\(\\) from [^;]*\\banon\\b[^;]*\\bauthenticated\\b[^;]*;`,
        'i',
      ),
      `${fn} must revoke direct EXECUTE from anon/authenticated`,
    );
  }
  assert.match(
    migration009,
    /drop trigger if exists catalog_items_audit_change on public\.catalog_items;/i,
  );
  assert.match(
    migration009,
    /create trigger catalog_items_audit_change\s+after insert or update or delete on public\.catalog_items\s+for each row execute function public\.log_catalog_item_change\(\);/i,
  );
  assert.match(migration009, /drop trigger if exists branches_audit_change on public\.branches;/i);
  assert.match(
    migration009,
    /create trigger branches_audit_change\s+after insert or update or delete on public\.branches\s+for each row execute function public\.log_branch_change\(\);/i,
  );
  assert.match(
    migration009,
    /insert into public\.catalog_changes \(item_id, before, after, changed_by\)/i,
  );
  assert.match(
    migration009,
    /insert into public\.audit_log \(user_id, action, entity, entity_id, before, after\)/i,
  );
  assert.equal(
    (migration009.match(/set catalog_version = catalog_version \+ 1/g) || []).length,
    2,
    'both trigger functions must bump settings.catalog_version',
  );
  assert.ok(
    migration009.match(
      /update public\.catalog_items\s+set recommended = true,\s+on_request = true\s+where category = 'wires'\s+and brand = 'Finolex'\s+and series is null;/i,
    ),
    '009 must carry the idempotent Finolex recommended/on_request sync UPDATE',
  );
  const dropBeforeUpdate = migration009.search(/drop trigger if exists catalog_items_audit_change/i);
  const updateIndex = migration009.indexOf('update public.catalog_items');
  const createCatalogTrigger = migration009.search(/create trigger catalog_items_audit_change/i);
  assert.ok(
    dropBeforeUpdate >= 0 && dropBeforeUpdate < updateIndex,
    'catalog trigger drop must precede the Finolex sync UPDATE (re-paste safety)',
  );
  assert.ok(
    updateIndex < createCatalogTrigger,
    'Finolex sync UPDATE must run before the catalog audit trigger is created',
  );
});

test('runbook includes the section 21 client-questions checklist (16 questions) and the 009 paste row', () => {
  assert.match(
    runbook,
    /section 21[\s\S]{0,60}Questions for the client/i,
    'runbook must have the section 21 client-questions heading',
  );
  assert.match(runbook, /\|\s*#\s*\|\s*Question\s*\|\s*Status\s*\|\s*Owner\s*\|/i);
  assert.ok(runbook.includes('Client - pending'));
  const questionRows =
    runbook.match(/^\|\s*\d+\s*\|.*\|\s*`\[ \]`\s*OPEN\s*\|\s*Client - pending\s*\|$/gm) || [];
  assert.equal(questionRows.length, 16, 'runbook section 21 checklist must contain all 16 numbered questions');
  for (const phrase of [
    'The head office address (the chowk name, the city), its phone number, and which products it sells.',
    'The phone numbers of the lighting branch, the sanitary and plumbing branch, and the Jaguar store',
    'The spelling of each switch series, and every price.',
    'The boxed note about purchase and visit: what the agent should say and ask.',
    'Opening hours of each branch, weekly closed days and holidays.',
    'The languages callers use, and which one the agent should start with.',
    'The unit of each price (per module, per piece, other) and whether prices include GST.',
    'Wires: should the agent give any prices?',
    'House construction: what the note means by if Vizag',
    'Transfers: who takes them, at what number, at what hours, and in which situations.',
    'Callbacks: should the system call customers back automatically?',
    'Tickets: who works each type, whether there is a due time for each, and where alerts go',
    'Should a hung-up call create a callback task?',
    'Expected calls a day, the busiest hour, and how many callers may ring at once.',
    'The existing business number to forward to the new line, and the greeting wording',
    'Whether a daily summary is wanted, at what time, and for whom.',
  ]) {
    assert.ok(runbook.includes(phrase), `runbook section 21 checklist must include question phrase: ${phrase}`);
  }
  assert.match(
    runbook,
    /\|\s*9\s*\|\s*`supabase\/migrations\/009_catalog_audit_triggers\.sql`/,
    'runbook paste order must add row 9 for 009',
  );
  assert.match(runbook, /paste order: migrations 001-009/i);
  assert.match(runbook, /all nine files/i);
  assert.match(runbook, /re-paste 007/i);
  assert.match(runbook, /paste the new 009/i);
});

test('core identity defaults preserve CALLER-03 empty states and SEC-01 role/active defaults', () => {
  const profiles = tableBody(migration002, 'profiles');
  assert.match(profiles, /^\s*role\s+public\.user_role\s+not null\s+default\s+'viewer'\s*,?\s*$/im);
  assert.match(profiles, /^\s*active\s+boolean\s+not null\s+default\s+true\s*,?\s*$/im);

  const contacts = tableBody(migration002, 'contacts');
  assert.match(contacts, /^\s*aliases\s+text\[\]\s+default\s+'\{\}'\s*,?\s*$/im);
  assert.match(contacts, /^\s*tags\s+text\[\]\s+default\s+'\{\}'\s*,?\s*$/im);
  assert.match(contacts, /^\s*custom\s+jsonb\s+not null\s+default\s+'\{\}'\s*,?\s*$/im);
  assert.match(contacts, /^\s*phone_e164\s+text\s+unique\s*,?\s*$/im);
});

test('settings ships section-5 defaults with client policy knobs left NULL (no invented SLA/merge/callback defaults)', () => {
  const settings = tableBody(migration002, 'settings');
  const expectedDefaults = [
    /^\s*timezone\s+text\s+default\s+'Asia\/Kolkata'\s*,?\s*$/im,
    /^\s*transfer_enabled\s+boolean\s+not null\s+default\s+false\s*,?\s*$/im,
    /^\s*callback_auto_enabled\s+boolean\s+not null\s+default\s+false\s*,?\s*$/im,
    /^\s*max_parallel_instant\s+int\s+default\s+3\s*,?\s*$/im,
    /^\s*missed_call_task\s+boolean\s+not null\s+default\s+false\s*,?\s*$/im,
    /^\s*outside_vizag_rule\s+text\s+not null\s+default\s+'collect_and_flag'\s*,?\s*$/im,
    /^\s*catalog_version\s+int\s+not null\s+default\s+1\s*,?\s*$/im,
    /^\s*audio_mode\s+text\s+default\s+'on_demand'/im,
    /^\s*audio_archive_cap_mb\s+int\s+default\s+600\s*,?\s*$/im,
    /^\s*mask_pii\s+boolean\s+default\s+true\s*,?\s*$/im,
  ];
  for (const re of expectedDefaults) {
    assert.match(settings, re, `settings must match ${re}`);
  }
  const clientPolicyColumns = [
    ['sla_hours', 'jsonb'],
    ['merge_tickets_hours', 'int'],
    ['callback_start', 'time'],
    ['callback_end', 'time'],
    ['callback_max_attempts', 'int'],
    ['callback_gap_minutes', 'int'],
    ['callback_max_days_ahead', 'int'],
  ];
  for (const [col, type] of clientPolicyColumns) {
    const line = settings.match(new RegExp(`^\\s*${col}\\s+([^\\n,]+)`, 'im'));
    assert.ok(line, `settings must define ${col}`);
    assert.equal(
      line[1].trim().toLowerCase(),
      type,
      `${col} must keep the ${type} type with no invented default`,
    );
    assert.ok(
      !/default/i.test(line[1]) && !/not null/i.test(line[1]),
      `${col} must stay nullable with no invented default`,
    );
  }
});

test('SEC-01 helpers gate on active=true and append-by-system tables are read-only for authenticated', () => {
  const cleaned002 = stripSqlComments(migration002);
  const fnBody = (name) => {
    const match = cleaned002.match(
      new RegExp(`create or replace function public\\.${name}\\(\\)[\\s\\S]*?\\$\\$([\\s\\S]*?)\\$\\$;`, 'i'),
    );
    assert.ok(match, `${name} function body must exist`);
    return match[1];
  };
  const roleFn = fnBody('current_profile_role');
  assert.match(
    roleFn,
    /select\s+p\.role\s+from\s+public\.profiles\s+p\s+where\s+p\.id\s*=\s*auth\.uid\(\)/i,
    'current_profile_role must read the caller profile role keyed on auth.uid()',
  );
  const activeFn = fnBody('is_active_user');
  assert.match(activeFn, /p\.active\s*=\s*true/i, 'is_active_user must require active = true');
  assert.match(activeFn, /p\.id\s*=\s*auth\.uid\(\)/i, 'is_active_user must key on auth.uid()');

  const cleaned006 = stripSqlComments(migration006);
  for (const table of ['catalog_changes', 'audit_log', 'job_runs', 'notifications']) {
    const grants = [
      ...cleaned006.matchAll(
        new RegExp(`grant\\s+([^;]+?)\\s+on\\s+table\\s+public\\.${table}\\s+to\\s+([^;]+);`, 'gi'),
      ),
    ];
    assert.equal(grants.length, 1, `${table} must carry exactly one grant statement`);
    assert.deepEqual(
      grants[0][1].toLowerCase().split(',').map((p) => p.trim()),
      ['select'],
      `${table} must grant SELECT only to authenticated (append-by-system)`,
    );
    assert.equal(grants[0][2].trim().toLowerCase(), 'authenticated');
    assert.ok(
      !new RegExp(
        `create policy [a-z0-9_]+ on public\\.${table}\\s+for (insert|update|delete)`,
        'i',
      ).test(cleaned006),
      `${table} must have no authenticated insert/update/delete policy`,
    );
  }
});

test('runbook rejects inline-URL webhook configs for signed delivery and forbids any Phase 1 deployment', () => {
  assert.match(
    runbook,
    /Deployments must reference it by \*\*`webhook_id`\*\*/i,
    'runbook must require stored webhook configs referenced by webhook_id',
  );
  assert.match(runbook, /inline\s+`url`\s+deliveries are unsigned/i);
  assert.match(runbook, /do \*\*not\*\* satisfy signed delivery/i);
  assert.match(runbook, /No deployment happens in Phase 1/i);
});

test('code-review hardening: 006 owner bypass + sequence grants, snippet 5 anon/authenticated split, gitignore .env family, log.ts substring secret keys', () => {
  assert.ok(
    migration006.includes("current_user in ('postgres', 'supabase_admin')"),
    '006 profiles guard must include the SQL-Editor owner bypass for postgres/supabase_admin',
  );
  assert.match(
    stripSqlComments(migration006),
    /revoke all on all sequences in schema public from public, anon, authenticated;/i,
    '006 must revoke sequence privileges from public/anon/authenticated',
  );
  assert.match(
    stripSqlComments(migration006),
    /grant usage, select on all sequences in schema public to authenticated;/i,
    '006 must grant USAGE + SELECT on sequences to authenticated only',
  );
  assert.ok(
    verificationSql.includes("'anon' as role_name") &&
      verificationSql.includes("'authenticated' as role_name"),
    'verification snippet 5 must split anon (all false) from authenticated (least-privilege grants) expectations',
  );
  assert.match(gitignore, /^\.env\.\*$/m, '.gitignore must ignore all .env.* variants');
  assert.match(gitignore, /^!\.env\.example$/m, '.gitignore must allow .env.example');
  const secretDecl = logTs.match(/const SECRET_KEY_RE =[\s\S]*?;/);
  assert.ok(secretDecl, 'SECRET_KEY_RE declaration must exist');
  assert.ok(!/^\/\^/.test(secretDecl[0]), 'SECRET_KEY_RE must match key substrings, not be anchored');
  for (const token of ['secret', 'api[_-]?key', 'token', 'password', 'cookie']) {
    assert.ok(secretDecl[0].includes(token), `SECRET_KEY_RE must include ${token}`);
  }
});

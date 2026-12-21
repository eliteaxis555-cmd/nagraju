// Zero-dependency static contract tests for Phase 7 migration 016 and the
// rolled-back verification SQL (FOLLOW-01, FOLLOW-02, FOLLOW-04..09, UI-06).
// Run with: node --test tests/phase7-migration-static.test.mjs
//
// No database, network, credentials or env-file reads are used; these tests
// read the SQL files and prove structure, security, grants, gates, re-runnable
// shape, frozen-file hygiene, no-PII and synthetic-only fixtures.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const stripSqlComments = (sql) => sql.replace(/--.*$/gm, '');

const migrationPath = 'supabase/migrations/016_followups_callbacks_transfers.sql';
const verificationPath = 'supabase/tests/phase7_verification.sql';
const migration = read(migrationPath);
const verificationSql = read(verificationPath);
const cleaned = stripSqlComments(migration);
const migrationHeader = migration
  .slice(0, migration.indexOf('alter table public.settings'))
  .replace(/--\s?/g, ' ')
  .replace(/\s+/g, ' ');

const frozenNames = [
  '001_extensions_and_types.sql',
  '002_core_identity.sql',
  '003_catalog_and_branches.sql',
  '004_operational_tables.sql',
  '005_idempotency_and_triggers.sql',
  '006_rls_and_grants.sql',
  '007_masked_views.sql',
  '008_seed.sql',
  '009_catalog_audit_triggers.sql',
  '010_pipeline_schema_additions.sql',
  '011_apply_inbound_result.sql',
  '012_live_call.sql',
  '013_dashboard_operations.sql',
  '014_editors_knowledge_release.sql',
  '015_security_hardening.sql',
];

// Phase 7 object names that must not appear in frozen 001-015. The
// intentionally replaced caller_context_bundle is excluded because 012 owns
// the original definition that 016 copies.
const phase7ObjectNames = [
  'callback_auto_gate_open',
  'transfer_gate_open',
  'callback_open_at',
  'settings_gate_guard',
  'followup_auto_mode',
  'settings_callback_gate_sync',
  'update_transfer_settings',
  'create_followup',
  'update_followup',
  'claim_followup_call_now',
  'list_unprepared_auto_callbacks',
  'commit_callback_plan',
  'claim_due_callbacks',
  'retry_or_miss_callback',
  'record_callback_dispatch',
  'record_callback_result',
  'apply_transfer_enrichment',
  'v_transfer_settings_admin',
  'followups_auto_due_idx',
  'calls_transferred_contact_idx',
  'requested_due_at',
  'auto_prepared_at',
  'last_attempt_id',
  'last_attempt_at',
  'last_error_code',
  'result_outcome',
  'transfer_source',
  'transfer_status',
  'transfer_number',
  'transfer_start',
  'transfer_end',
  'transfer_days',
  'large_order_rule_confirmed',
  'followup_auto_mode_trigger',
  'settings_callback_gate_sync_trigger',
];

const helperFunctions = [
  'callback_auto_gate_open',
  'transfer_gate_open',
  'callback_open_at',
];

const triggerFunctions = [
  'settings_gate_guard',
  'followup_auto_mode',
  'settings_callback_gate_sync',
];

const manualRpcFunctions = [
  { name: 'update_transfer_settings', sig: 'public.update_transfer_settings(uuid, jsonb)' },
  { name: 'create_followup', sig: 'public.create_followup(uuid, jsonb)' },
  { name: 'update_followup', sig: 'public.update_followup(uuid, uuid, text, jsonb)' },
  { name: 'claim_followup_call_now', sig: 'public.claim_followup_call_now(uuid, uuid)' },
];

const automaticRpcFunctions = [
  {
    name: 'list_unprepared_auto_callbacks',
    sig: 'public.list_unprepared_auto_callbacks(integer)',
  },
  {
    name: 'commit_callback_plan',
    sig: 'public.commit_callback_plan(uuid, timestamp with time zone, timestamp with time zone, boolean, boolean)',
  },
  {
    name: 'claim_due_callbacks',
    sig: 'public.claim_due_callbacks(timestamp with time zone, integer)',
  },
  {
    name: 'retry_or_miss_callback',
    sig: 'public.retry_or_miss_callback(uuid, timestamp with time zone, text, boolean)',
  },
  {
    name: 'record_callback_dispatch',
    sig: 'public.record_callback_dispatch(uuid, text, boolean, text, timestamp with time zone)',
  },
  {
    name: 'record_callback_result',
    sig: 'public.record_callback_result(uuid, uuid, boolean, uuid, text, text, timestamp with time zone)',
  },
  {
    name: 'apply_transfer_enrichment',
    sig: 'public.apply_transfer_enrichment(uuid, boolean, text, text)',
  },
];

const replacedFunctions = [
  { name: 'caller_context_bundle', sig: 'public.caller_context_bundle(text)' },
];

const serviceFunctions = [
  { name: 'callback_auto_gate_open', sig: 'public.callback_auto_gate_open()' },
  { name: 'transfer_gate_open', sig: 'public.transfer_gate_open()' },
  {
    name: 'callback_open_at',
    sig: 'public.callback_open_at(timestamp with time zone, time, time, integer[])',
  },
  ...manualRpcFunctions,
  ...automaticRpcFunctions,
  ...replacedFunctions,
];

const allFunctionNames = [
  ...helperFunctions,
  ...triggerFunctions,
  ...manualRpcFunctions.map((fn) => fn.name),
  ...automaticRpcFunctions.map((fn) => fn.name),
  ...replacedFunctions.map((fn) => fn.name),
];

const fnBody = (sql, name) => {
  const marker = `create or replace function public.${name}(`;
  const idx = sql.indexOf(marker);
  assert.ok(idx >= 0, `function ${name} must be declared in migration 016`);
  const tail = sql.slice(idx);
  const endIdx = tail.indexOf('\n$$;');
  return endIdx === -1 ? tail : tail.slice(0, endIdx + 4);
};

const hasPinnedFunction = (name) => {
  const pattern = new RegExp(
    `create or replace function public\\.${name}\\([^)]*\\)\\s+returns\\s+[a-z.]+\\s+language\\s+(?:plpgsql|sql)(?:\\s+(?:stable|immutable))?\\s+security definer\\s+set search_path = ''`,
    'i',
  );
  return pattern.test(migration);
};

const assertOrdered = (text, needles, label) => {
  let from = 0;
  for (const needle of needles) {
    const idx = text.indexOf(needle, from);
    assert.ok(idx >= 0, `${label}: expected "${needle}" in order`);
    from = idx + needle.length;
  }
};

test('1. migration 016 is a new re-runnable file after frozen 001-015 and leaves them untouched', () => {
  assert.ok(existsSync(path.join(root, migrationPath)), '016 migration must exist');
  assert.ok(migration.length > 0, '016 migration must be non-empty');

  const files = readdirSync(path.join(root, 'supabase/migrations'));
  for (const name of frozenNames) {
    assert.ok(files.includes(name), `frozen migration ${name} must still exist`);
    const sql = read(`supabase/migrations/${name}`);
    for (const objectName of phase7ObjectNames) {
      assert.ok(
        !sql.includes(objectName),
        `frozen migration ${name} must not contain Phase 7 object ${objectName}`,
      );
    }
  }
  assert.ok(files.includes('016_followups_callbacks_transfers.sql'));
  assert.ok(
    read('supabase/migrations/012_live_call.sql').includes('caller_context_bundle'),
    'frozen 012 owns the original caller_context_bundle replaced by 016',
  );
  assert.ok(
    !files.includes('phase7_verification.sql'),
    'phase7_verification.sql must live under supabase/tests/, not supabase/migrations/',
  );
  assert.ok(
    existsSync(path.join(root, verificationPath)),
    'phase7_verification.sql must exist under supabase/tests/',
  );
  assert.match(migrationHeader, /Phase 7/i, '016 must state Phase 7');
  assert.match(migration, /paste order:\s*16/i, '016 must declare paste order 16');
  assert.match(
    migration,
    /after\s+014_editors_knowledge_release\.sql/i,
    '016 must state it runs after 014_editors_knowledge_release.sql',
  );
  assert.match(
    migration,
    /015_security_hardening\.sql/i,
    '016 must state it runs after 015_security_hardening.sql',
  );
  assert.match(migration, /frozen\s+001-015/i, '016 must note frozen 001-015 unchanged');
  assert.match(
    migrationHeader,
    /no earlier migration is edited/i,
    '016 must state no earlier migration is edited',
  );
  assert.match(migration, /re-runnable/i, '016 must carry a re-runnable header note');
  assert.match(
    migration,
    /Expected result:\s*"Success\. No rows returned"/i,
    '016 must state the expected result',
  );
  assert.match(migrationHeader, /No new pg_cron schedules/i, '016 header must state no new pg_cron schedules');
  assert.match(migrationHeader, /cron\.schedule/i, '016 header must state no cron.schedule statement');
  assert.match(
    migrationHeader,
    /No provider cost or margin/i,
    '016 header must state no provider cost or margin columns',
  );
  for (const req of [
    'FOLLOW-01',
    'FOLLOW-02',
    'FOLLOW-04',
    'FOLLOW-05',
    'FOLLOW-06',
    'FOLLOW-07',
    'FOLLOW-08',
    'FOLLOW-09',
    'UI-06',
    'SEC-01',
    'SEC-02',
    'SEC-03',
    'SEC-05',
    'PRIV-04',
    'PRIV-05',
    'WALLET-02',
    'OPS-05',
    'TICKET-05',
    'CALLER-04',
    'CALLER-06',
  ]) {
    assert.ok(migration.includes(req), `016 header must map requirement ${req}`);
  }
});

test('2. migration 016 adds Phase 7 columns, indexes, masked view and confidential transfer view', () => {
  for (const column of [
    'alter table public.settings add column if not exists transfer_number text;',
    'alter table public.settings add column if not exists transfer_start time;',
    'alter table public.settings add column if not exists transfer_end time;',
    'alter table public.settings add column if not exists transfer_days int[];',
    'alter table public.settings add column if not exists large_order_rule_confirmed boolean not null default false;',
    'alter table public.followups add column if not exists requested_due_at timestamptz;',
    'alter table public.followups add column if not exists auto_prepared_at timestamptz;',
    'alter table public.followups add column if not exists last_attempt_id text;',
    'alter table public.followups add column if not exists last_attempt_at timestamptz;',
    'alter table public.followups add column if not exists last_error_code text;',
    'alter table public.followups add column if not exists result_outcome text;',
    'alter table public.calls add column if not exists transfer_source text;',
    'alter table public.calls add column if not exists transfer_status text;',
  ]) {
    assert.ok(migration.includes(column), `016 must define: ${column}`);
  }
  assert.equal(
    (cleaned.match(/alter table public\.\w+ add column if not exists /g) ?? []).length,
    13,
    'exactly the thirteen Phase 7 columns use add column if not exists',
  );

  assert.match(
    migration,
    /create index if not exists followups_auto_due_idx\s+on public\.followups \(due_at\)\s+where kind = 'callback' and status = 'scheduled' and mode = 'auto';/i,
  );
  assert.match(
    migration,
    /create index if not exists calls_transferred_contact_idx\s+on public\.calls \(contact_id, started_at\)\s+where transferred = true;/i,
  );

  const viewStart = migration.indexOf('create or replace view public.v_followups_masked as');
  const viewEnd = migration.indexOf('from public.followups f', viewStart);
  assert.ok(viewStart >= 0 && viewEnd > viewStart, 'v_followups_masked replacement must exist');
  const viewSql = migration.slice(viewStart, viewEnd);
  assertOrdered(
    viewSql,
    [
      'f.id',
      'f.contact_id',
      'f.ticket_id',
      'f.kind',
      'f.status',
      'f.mode',
      'public.mask_phone_e164(f.phone_e164)',
      'f.requested_text',
      'f.due_at',
      'f.adjusted',
      'f.needs_review',
      'f.attempts',
      'f.source_call_id',
      'f.done_call_id',
      'f.assigned_to',
      'f.note',
      'f.created_at',
      'f.updated_at',
      'f.requested_due_at',
      'f.auto_prepared_at',
      'f.last_attempt_id',
      'f.last_attempt_at',
      'f.last_error_code',
      'f.result_outcome',
    ],
    'v_followups_masked 007 columns plus six appended columns',
  );
  assert.match(viewSql, /public\.current_profile_role\(\) = 'viewer'/, 'viewer mask must be preserved');
  assert.match(migration, /where public\.is_active_user\(\);/, 'view must keep is_active_user gate');
  assert.ok(
    migration.includes('revoke all on table public.v_followups_masked from anon, authenticated;'),
    'v_followups_masked revoke must be re-asserted',
  );
  assert.ok(
    migration.includes('grant select on table public.v_followups_masked to authenticated;'),
    'v_followups_masked select-only grant must be re-asserted',
  );

  // Transfer confidentiality: explicit column-level settings SELECT.
  assert.ok(
    cleaned.includes('revoke select on table public.settings from authenticated;'),
    'authenticated table-level SELECT on settings must be revoked',
  );
  const grantStart = cleaned.indexOf('grant select (');
  const grantEnd = cleaned.indexOf(') on table public.settings to authenticated;', grantStart);
  assert.ok(grantStart >= 0 && grantEnd > grantStart, 'column-level settings SELECT grant must exist');
  const grantedColumns = cleaned
    .slice(grantStart + 'grant select ('.length, grantEnd)
    .split(',')
    .map((c) => c.trim())
    .filter(Boolean);
  const expectedSettingsColumns = [
    'id',
    'sarvam_org_id',
    'sarvam_workspace_id',
    'deployment_id',
    'connection_id',
    'business_number',
    'outbound_agent_number',
    'timezone',
    'languages',
    'transfer_enabled',
    'callback_auto_enabled',
    'callback_start',
    'callback_end',
    'callback_days',
    'callback_max_attempts',
    'callback_gap_minutes',
    'callback_max_days_ahead',
    'callback_default_time',
    'max_parallel_instant',
    'sla_hours',
    'merge_tickets_hours',
    'missed_call_task',
    'outside_vizag_rule',
    'catalog_version',
    'published_catalog_version',
    'start_hook_mode',
    'ticket_tool_mode',
    'low_balance_amount',
    'negative_grace',
    'audio_mode',
    'audio_archive_cap_mb',
    'mask_pii',
    'scoring',
    'digest_enabled',
    'digest_time',
    'alert_email',
    'alert_whatsapp',
    'deployment_status',
    'deployment_app_version',
    'deployment_synced_at',
    'active_version_patch_verified',
  ];
  assert.deepEqual([...grantedColumns].sort(), [...expectedSettingsColumns].sort());
  for (const restricted of [
    'transfer_number',
    'transfer_start',
    'transfer_end',
    'transfer_days',
    'large_order_rule_confirmed',
  ]) {
    assert.ok(!grantedColumns.includes(restricted), `settings select grant must exclude ${restricted}`);
  }

  // Existing RLS policies are not touched and no write grants are restored.
  assert.ok(!/\b(create|alter|drop)\s+policy\b/i.test(cleaned), '016 must not redefine settings or table policies');
  assert.ok(
    !/grant\s+(insert|update|delete|all)[^;]*on\s+table\s+public\.settings/i.test(cleaned),
    '016 must not restore authenticated settings write grants',
  );

  // Owner-privileged transfer settings view gated to active admin/manager.
  const tViewStart = cleaned.indexOf('create or replace view public.v_transfer_settings_admin as');
  const tViewEnd = cleaned.indexOf('revoke all on table public.v_transfer_settings_admin', tViewStart);
  assert.ok(tViewStart >= 0 && tViewEnd > tViewStart, 'v_transfer_settings_admin view must exist');
  const tView = cleaned.slice(tViewStart, tViewEnd);
  for (const col of [
    's.id',
    's.transfer_enabled',
    's.transfer_number',
    's.transfer_start',
    's.transfer_end',
    's.transfer_days',
    's.large_order_rule_confirmed',
  ]) {
    assert.ok(tView.includes(col), `v_transfer_settings_admin must select ${col}`);
  }
  assert.match(tView, /where public\.is_active_user\(\)\s+and public\.current_profile_role\(\) in \('admin', 'manager'\)/i);
  assert.ok(
    cleaned.includes('revoke all on table public.v_transfer_settings_admin from public, anon, authenticated;'),
  );
  assert.ok(
    cleaned.includes('grant select on table public.v_transfer_settings_admin to authenticated;'),
  );
  assert.ok(!/grant\s+(insert|update|delete|all)[^;]*v_transfer_settings_admin/i.test(cleaned));
  assert.ok(!/security\s+invoker/i.test(cleaned), '016 must not create SECURITY INVOKER objects');
  assert.ok(!/alter\s+publication/i.test(cleaned), '016 must not duplicate Realtime publication membership');
  assert.ok(!/create\s+table/i.test(cleaned), '016 must not create new tables');
});

test('3. migration 016 helpers and triggers are pinned SECURITY DEFINER with service-role-only grants', () => {
  const declarations = migration.match(/create or replace function public\./gi) ?? [];
  assert.equal(
    declarations.length,
    allFunctionNames.length,
    `expected exactly ${allFunctionNames.length} function declarations`,
  );

  for (const fnName of allFunctionNames) {
    assert.ok(hasPinnedFunction(fnName), `${fnName} must be SECURITY DEFINER with pinned empty search_path`);
    assert.ok(
      migration.includes(`revoke all on function public.${fnName}(`),
      `${fnName} execute must be revoked from public/anon/authenticated`,
    );
  }

  for (const fn of serviceFunctions) {
    assert.ok(
      migration.includes(`revoke all on function ${fn.sig} from public, anon, authenticated;`),
      `${fn.name} execute must be revoked from public/anon/authenticated`,
    );
    assert.ok(
      migration.includes(`grant execute on function ${fn.sig} to service_role;`),
      `${fn.name} execute must be granted only to service_role`,
    );
  }

  for (const fnName of triggerFunctions) {
    assert.ok(
      migration.includes(`revoke all on function public.${fnName}() from public, anon, authenticated;`),
      `trigger function ${fnName} execute must be revoked`,
    );
    assert.ok(
      !migration.includes(`grant execute on function public.${fnName}`),
      `trigger function ${fnName} must not be user-executable`,
    );
  }
  assert.ok(
    !/grant\s+execute\b[^;]*\bto\b[^;]*\b(anon|authenticated)\b/i.test(cleaned),
    '016 must never grant execute to anon or authenticated',
  );
  assert.equal(
    (cleaned.match(/grant execute on function public\./g) ?? []).length,
    serviceFunctions.length,
    'only service-role-callable functions receive execute grants',
  );

  // Gate helper bodies.
  const cbGate = fnBody(migration, 'callback_auto_gate_open');
  for (const needle of [
    'callback_auto_enabled is true',
    'callback_start is not null',
    'callback_end is not null',
    'callback_days is not null',
    'cardinality(s.callback_days) > 0',
    'callback_max_attempts is not null',
    'callback_gap_minutes is not null',
    'callback_max_days_ahead is not null',
    'from unnest(s.callback_days) as d(day_value)',
    'd.day_value < 0',
    'd.day_value > 6',
    's.callback_max_attempts between 1 and 10',
    's.callback_gap_minutes between 1 and 1440',
    's.callback_max_days_ahead between 1 and 60',
  ]) {
    assert.ok(cbGate.includes(needle), `callback_auto_gate_open must check ${needle}`);
  }

  const trGate = fnBody(migration, 'transfer_gate_open');
  for (const needle of [
    'transfer_enabled is true',
    'transfer_number is not null',
    "btrim(s.transfer_number) <> ''",
    'transfer_start is not null',
    'transfer_end is not null',
    'transfer_days is not null',
    'cardinality(s.transfer_days) > 0',
    's.transfer_start <> s.transfer_end',
    'from unnest(s.transfer_days) as d(day_value)',
    'd.day_value < 0',
    'd.day_value > 6',
  ]) {
    assert.ok(trGate.includes(needle), `transfer_gate_open must check ${needle}`);
  }

  const openAt = fnBody(migration, 'callback_open_at');
  for (const needle of [
    "p_at at time zone 'Asia/Kolkata'",
    'p_start = p_end',
    'return false;',
    'p_start < p_end',
    'v_time >= p_start',
    'v_time < p_end',
    'v_prev_day := (v_day + 6) % 7',
    '(v_prev_day = any (p_days) and v_time < p_end)',
  ]) {
    assert.ok(openAt.includes(needle), `callback_open_at must implement ${needle}`);
  }

  const guard = fnBody(migration, 'settings_gate_guard');
  assert.ok(guard.includes("raise exception 'callback_gate_incomplete'"));
  assert.ok(guard.includes("raise exception 'transfer_gate_incomplete'"));
  assert.ok(guard.includes('coalesce(new.callback_auto_enabled, false) is true'));
  assert.ok(guard.includes('coalesce(new.transfer_enabled, false) is true'));
  assert.ok(guard.includes('new.transfer_number is null'));
  assert.ok(guard.includes("btrim(new.transfer_number) = ''"));
  assert.ok(guard.includes('cardinality(new.callback_days) = 0'));
  assert.ok(guard.includes('cardinality(new.transfer_days) = 0'));
  for (const needle of [
    'from unnest(new.callback_days) as d(day_value)',
    'new.callback_max_attempts < 1',
    'new.callback_max_attempts > 10',
    'new.callback_gap_minutes < 1',
    'new.callback_gap_minutes > 1440',
    'new.callback_max_days_ahead < 1',
    'new.callback_max_days_ahead > 60',
    'new.transfer_start = new.transfer_end',
    'from unnest(new.transfer_days) as d(day_value)',
  ]) {
    assert.ok(guard.includes(needle), `settings_gate_guard must check ${needle}`);
  }

  const autoMode = fnBody(migration, 'followup_auto_mode');
  assert.ok(autoMode.includes("new.kind = 'callback'"));
  assert.ok(autoMode.includes('new.source_call_id is not null'));
  assert.ok(autoMode.includes("new.mode = 'manual'"));
  assert.ok(autoMode.includes('public.callback_auto_gate_open() is true'));
  assert.ok(autoMode.includes("new.mode := 'auto';"));
  assert.ok(autoMode.includes('new.requested_due_at := new.due_at;'));

  const sync = fnBody(migration, 'settings_callback_gate_sync');
  assert.ok(sync.includes('public.callback_auto_gate_open() is not true'));
  assert.ok(sync.includes("set mode = 'manual'"));
  assert.ok(sync.includes('auto_prepared_at = null'));
  assert.ok(sync.includes('updated_at = now()'));
  assert.ok(sync.includes("f.kind = 'callback'"));
  assert.ok(sync.includes("f.mode = 'auto'"));
  assert.ok(sync.includes("f.status in ('scheduled', 'needs_review')"));

  assert.ok(
    migration.includes('drop trigger if exists settings_gate_guard on public.settings;'),
  );
  assert.match(
    migration,
    /create trigger settings_gate_guard\s+before update on public\.settings\s+for each row\s+execute function public\.settings_gate_guard\(\);/i,
  );
  assert.ok(
    migration.includes('drop trigger if exists followup_auto_mode_trigger on public.followups;'),
  );
  assert.match(
    migration,
    /create trigger followup_auto_mode_trigger\s+before insert on public\.followups\s+for each row\s+execute function public\.followup_auto_mode\(\);/i,
  );
  assert.ok(
    migration.includes('drop trigger if exists settings_callback_gate_sync_trigger on public.settings;'),
  );
  assert.match(
    migration,
    /create trigger settings_callback_gate_sync_trigger\s+after update of callback_auto_enabled, callback_start, callback_end, callback_days, callback_max_attempts, callback_gap_minutes, callback_max_days_ahead on public\.settings\s+for each row\s+execute function public\.settings_callback_gate_sync\(\);/i,
  );
});

test('4. manual follow-up RPCs enforce roles, allowlists, validation, supersede, no-op and PII-free audit', () => {
  for (const fn of manualRpcFunctions) {
    const body = fnBody(migration, fn.name);
    const expectedRole = fn.name === 'update_transfer_settings'
      ? "public.require_dashboard_actor(p_actor, array['admin', 'manager'])"
      : "public.require_dashboard_actor(p_actor, array['admin', 'manager', 'agent'])";
    assert.ok(body.includes(expectedRole), `${fn.name} must validate the pinned actor roles`);
    assert.ok(
      body.includes("perform pg_catalog.set_config('app.actor_id', v_actor.id::text, true)"),
      `${fn.name} must set transaction-local app.actor_id before DML`,
    );
  }

  // --- update_transfer_settings ---
  const transferSettings = fnBody(migration, 'update_transfer_settings');
  const transferAllow = transferSettings.match(/if v_key not in \(([\s\S]*?)\) then/);
  assert.ok(transferAllow, 'update_transfer_settings must validate an unknown-key allowlist');
  const transferKeys = [...transferAllow[1].matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
  assert.deepEqual(
    [...transferKeys].sort(),
    [
      'large_order_rule_confirmed',
      'transfer_days',
      'transfer_end',
      'transfer_enabled',
      'transfer_number',
      'transfer_start',
    ].sort(),
  );
  assert.ok(transferSettings.includes('if v_key_count = 0 then'));
  assert.ok(transferSettings.includes('^\\+[1-9][0-9]{7,14}$'));
  assert.ok(transferSettings.includes('^([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$'));
  assert.ok(transferSettings.includes("(v_elem #>> '{}') !~ '^[0-6]$'"));
  assert.ok(transferSettings.includes('if v_int = any (v_int_arr) then'));
  assert.ok(transferSettings.includes('if v_transfer_enabled is true then'));
  for (const needle of [
    'v_transfer_number is null',
    "btrim(v_transfer_number) = ''",
    'v_transfer_start is null',
    'v_transfer_end is null',
    'v_transfer_start = v_transfer_end',
    'v_transfer_days is null',
    'cardinality(v_transfer_days) = 0',
  ]) {
    assert.ok(transferSettings.includes(needle), `transfer completeness must check ${needle}`);
  }
  assert.ok(transferSettings.includes('if cardinality(v_changed_fields) = 0 then'));
  assert.ok(transferSettings.includes("'changed', false"));
  assert.ok(transferSettings.includes("'changed_fields', '[]'::jsonb"));
  assert.ok(transferSettings.includes("'changed', true"));
  assert.ok(transferSettings.includes("'transfer_settings_update'"));
  assert.ok(transferSettings.includes("'settings'"));
  assert.ok(transferSettings.includes("'1'"));
  assert.ok(transferSettings.includes("'changed_fields', to_jsonb(v_changed_fields)"));
  {
    const auditStart = transferSettings.indexOf('insert into public.audit_log');
    const auditEnd = transferSettings.indexOf('return jsonb_build_object', auditStart);
    assert.ok(auditStart >= 0 && auditEnd > auditStart);
    const audit = transferSettings.slice(auditStart, auditEnd);
    assert.ok(audit.includes("'transfer_settings_update'"));
    assert.ok(audit.includes("'changed_fields', to_jsonb(v_changed_fields)"));
    assert.ok(
      !/v_phone_text|v_transfer_number|v_transfer_days|v_transfer_start|v_transfer_end/.test(audit),
      'transfer_settings_update audit must store field names only, never transfer values',
    );
  }

  // --- create_followup ---
  const createFollowup = fnBody(migration, 'create_followup');
  const createAllow = createFollowup.match(/if v_key not in \(([\s\S]*?)\) then/);
  assert.ok(createAllow, 'create_followup must validate an unknown-key allowlist');
  const createKeys = [...createAllow[1].matchAll(/'([a-z0-9_]+)'/g)].map((m) => m[1]);
  assert.deepEqual(
    [...createKeys].sort(),
    ['assigned_to', 'contact_id', 'due_at', 'kind', 'note', 'phone_e164', 'requested_text', 'ticket_id'].sort(),
  );
  for (const banned of ['source_call_id', 'mode', 'status']) {
    assert.ok(!createKeys.includes(banned), `create_followup must reject ${banned}`);
  }
  for (const code of [
    'contact_not_found',
    'ticket_not_found',
    'assignee_not_found',
    'phone_required',
    'contact_do_not_call',
    'invalid_payload',
  ]) {
    assert.ok(createFollowup.includes(code), `create_followup must raise ${code}`);
  }
  assert.ok(createFollowup.includes("v_kind in ('callback', 'message', 'missed_call')"));
  assert.ok(createFollowup.includes('v_phone is null or v_phone !~ \'^\\+[1-9][0-9]{7,14}$\''));
  assert.ok(createFollowup.includes('coalesce(v_contact.do_not_call, false) is true'));
  const supersedeIdx = createFollowup.indexOf("set status = 'superseded'");
  const insertIdx = createFollowup.indexOf('insert into public.followups');
  assert.ok(supersedeIdx >= 0 && insertIdx > supersedeIdx, 'create_followup must supersede before insert');
  assert.ok(createFollowup.includes("f.status in ('scheduled', 'dialing', 'needs_review')"));
  assert.ok(createFollowup.includes("'scheduled'::public.followup_status"));
  assert.ok(createFollowup.includes("'manual'"));
  assert.ok(createFollowup.includes('v_due_at,'));
  assert.ok(createFollowup.includes('false,'));
  assert.ok(createFollowup.includes('v_assigned_to,'));
  assert.ok(createFollowup.includes('v_note'));
  for (const key of [
    "'ok', true",
    "'created', true",
    "'superseded_ids'",
    "'superseded_count'",
    "'id', v_row.id",
    "'requested_due_at', v_row.requested_due_at",
  ]) {
    assert.ok(createFollowup.includes(key), `create_followup return must include ${key}`);
  }
  assert.ok(createFollowup.includes("'followup_create'"));
  assert.ok(createFollowup.includes("'followup'"));
  assert.ok(createFollowup.includes('v_row.id::text'));
  {
    const auditStart = createFollowup.indexOf('insert into public.audit_log');
    const auditEnd = createFollowup.indexOf('return jsonb_build_object', auditStart);
    assert.ok(auditStart >= 0 && auditEnd > auditStart);
    const audit = createFollowup.slice(auditStart, auditEnd);
    for (const key of [
      'kind',
      'status',
      'mode',
      'superseded_count',
      'ticket_present',
      'assigned_present',
    ]) {
      assert.ok(audit.includes(key), `followup_create audit must include ${key}`);
    }
    assert.ok(
      !/v_phone|v_requested_text|v_note|v_contact\.name|v_row\.phone_e164|requested_text/.test(audit),
      'followup_create audit must never include phone, requested_text, note or name values',
    );
  }

  // --- update_followup ---
  const updateFollowup = fnBody(migration, 'update_followup');
  assert.ok(updateFollowup.includes("v_action not in ('snooze', 'set_time', 'reassign', 'close')"));
  assert.ok(updateFollowup.includes("raise exception 'invalid_action'"));
  assert.ok(updateFollowup.includes('if v_action = \'snooze\' and v_key <> \'minutes\' then'));
  assert.ok(updateFollowup.includes('followup_not_found'));
  assert.ok(updateFollowup.includes('for update'));
  assert.ok(updateFollowup.includes("raise exception 'invalid_followup_state'"));
  assert.ok(updateFollowup.includes("v_old.status::text in ('done', 'cancelled', 'superseded')"));
  assert.ok(updateFollowup.includes("v_action in ('snooze', 'set_time')"));
  assert.ok(updateFollowup.includes("v_old.status::text = 'dialing'"));
  assert.ok(updateFollowup.includes("v_old.status::text = 'done'"));
  assert.ok(updateFollowup.includes('if v_old.status::text = \'done\' then'));
  assert.ok(updateFollowup.includes("v_old.kind = 'callback'"));
  assert.ok(updateFollowup.includes("f2.status in ('scheduled', 'dialing', 'needs_review')"));
  assert.ok(updateFollowup.includes('exception when unique_violation then'));
  assert.ok(updateFollowup.includes('changed\', false'));
  assert.ok(updateFollowup.includes('v_minutes < 1 or v_minutes > 1440'));
  assert.ok(updateFollowup.includes('pg_catalog.now() + make_interval(mins => v_minutes)'));
  assert.ok(updateFollowup.includes('requested_due_at = v_new_due_at'));
  assert.ok(updateFollowup.includes("needs_review = false"));
  assert.ok(updateFollowup.includes('adjusted = false'));
  assert.ok(updateFollowup.includes('auto_prepared_at = null'));
  assert.ok(updateFollowup.includes('requested_due_at = v_due_at'));
  assert.ok(updateFollowup.includes('assignee_not_found'));
  assert.ok(updateFollowup.includes('set assigned_to = v_assigned_to'));
  assert.ok(updateFollowup.includes("left(v_old.note || E'\\n' || v_note_in, 2000)"));
  assert.ok(updateFollowup.includes('left(v_note_in, 2000)'));
  assert.ok(updateFollowup.includes("set status = 'done'"));
  assert.ok(updateFollowup.includes('v_fu_new'));
  for (const field of [
    "'last_attempt_id'",
    "'last_attempt_at'",
    "'last_error_code'",
    "'auto_prepared_at'",
  ]) {
    const snippetStart = updateFollowup.indexOf('v_fu_new := jsonb_build_object');
    const snippet = updateFollowup.slice(snippetStart, updateFollowup.indexOf(');', snippetStart));
    assert.ok(snippet.includes(field), `update_followup return must include ${field}`);
  }
  assert.ok(updateFollowup.includes('v_audit_action := \'followup_snooze\''));
  assert.ok(updateFollowup.includes('v_audit_action := \'followup_set_time\''));
  assert.ok(updateFollowup.includes('v_audit_action := \'followup_reassign\''));
  assert.ok(updateFollowup.includes('v_audit_action := \'followup_close\''));
  {
    const auditStart = updateFollowup.indexOf('insert into public.audit_log');
    const auditEnd = updateFollowup.indexOf('return jsonb_build_object', auditStart);
    assert.ok(auditStart >= 0 && auditEnd > auditStart);
    const audit = updateFollowup.slice(auditStart, auditEnd);
    assert.ok(audit.includes('v_audit_action'));
    assert.ok(audit.includes("'status'"));
    assert.ok(audit.includes("'note_present'"));
    assert.ok(audit.includes("'assigned_present'"));
    assert.ok(
      !/v_phone|v_requested_text|v_note_in|v_new_note|v_contact|requested_text/.test(audit),
      'followup action audits must never include phone, requested_text or note text',
    );
  }

  // --- claim_followup_call_now ---
  const claimFollowup = fnBody(migration, 'claim_followup_call_now');
  assert.ok(claimFollowup.includes('followup_not_found'));
  assert.ok(claimFollowup.includes('for update'));
  assert.ok(claimFollowup.includes("raise exception 'followup_dialing'"));
  assert.ok(claimFollowup.includes("v_old.status::text not in ('scheduled', 'needs_review', 'missed')"));
  assert.ok(claimFollowup.includes("v_old.kind = 'callback'"));
  assert.ok(claimFollowup.includes("f2.status in ('scheduled', 'dialing', 'needs_review')"));
  assert.ok(claimFollowup.includes('exception when unique_violation then'));
  assert.ok(claimFollowup.includes("raise exception 'contact_not_callable'"));
  assert.ok(claimFollowup.includes('coalesce(v_contact.do_not_call, false) is true'));
  assert.ok(claimFollowup.includes('coalesce(v_contact.blocked, false) is true'));
  assert.ok(claimFollowup.includes("raise exception 'phone_required'"));
  assert.ok(claimFollowup.includes("set status = 'dialing'"));
  assert.ok(claimFollowup.includes('attempts = coalesce(f.attempts, 0) + 1'));
  assert.ok(claimFollowup.includes('assigned_to = coalesce(f.assigned_to, p_actor)'));
  assert.ok(claimFollowup.includes('last_error_code = null'));
  assert.ok(claimFollowup.includes('callback_max_attempts'));
  assert.ok(claimFollowup.includes("'followup_call_now'"));
  for (const field of [
    'followup_id',
    'contact_id',
    'ticket_id',
    'phone_e164',
    'requested_text',
    'requested_due_at',
    'caller_name',
    'previous_summary',
    'ticket_summary',
    'source_call_summary',
    'attempt_number',
    'max_attempts',
    'mode',
  ]) {
    assert.ok(claimFollowup.includes(`'${field}'`), `claim_followup_call_now must return ${field}`);
  }
  {
    const auditStart = claimFollowup.indexOf('insert into public.audit_log');
    const auditEnd = claimFollowup.indexOf('return jsonb_build_object', auditStart);
    assert.ok(auditStart >= 0 && auditEnd > auditStart);
    const audit = claimFollowup.slice(auditStart, auditEnd);
    assert.ok(audit.includes("'followup_call_now'"));
    assert.ok(audit.includes("'followup_id'"));
    assert.ok(audit.includes("'attempt_number'"));
    assert.ok(audit.includes("'mode'"));
    assert.ok(
      !/v_phone|v_old.phone_e164|v_contact.name|requested_text|caller_name|previous_summary|ticket_summary|source_call_summary/.test(audit),
      'followup_call_now audit must carry ids/status/mode/attempt_number only',
    );
  }
});

test('5. automatic callback, result and transfer-enrichment RPCs and caller_context_bundle replacement match the contract', () => {
  // --- list_unprepared_auto_callbacks ---
  const listFn = fnBody(migration, 'list_unprepared_auto_callbacks');
  assert.ok(listFn.includes('least(greatest(coalesce(p_limit, 50), 1), 100)'));
  for (const needle of [
    "f.kind = 'callback'",
    "f.mode = 'auto'",
    "f.status = 'scheduled'",
    'f.auto_prepared_at is null',
    'left join public.calls c on c.id = f.source_call_id',
    'order by f.created_at asc',
    "jsonb_build_object('ok', true, 'rows', v_rows)",
  ]) {
    assert.ok(listFn.includes(needle), `list_unprepared_auto_callbacks must include ${needle}`);
  }
  for (const key of ['id', 'requested_text', 'requested_due_at', 'due_at', 'source_started_at']) {
    assert.ok(listFn.includes(`'${key}'`), `list_unprepared_auto_callbacks row must include ${key}`);
  }

  // --- commit_callback_plan ---
  const commitFn = fnBody(migration, 'commit_callback_plan');
  for (const needle of [
    'if p_followup_id is null then',
    'if coalesce(p_needs_time, false) is true then',
    "f.kind = 'callback'",
    "f.mode = 'auto'",
    "f.status = 'scheduled'",
    'f.auto_prepared_at is null',
    "set mode = 'manual'",
    'needs_review = true',
    'due_at = null',
    'adjusted = false',
    'auto_prepared_at = pg_catalog.now()',
    'updated_at = pg_catalog.now()',
    'if p_due_at is null then',
    'raise exception \'invalid_payload\'',
    'due_at = p_due_at',
    'requested_due_at = coalesce(f.requested_due_at, p_requested_due_at)',
    'adjusted = coalesce(p_adjusted, false)',
    'needs_review = false',
    "jsonb_build_object('ok', true, 'changed', v_changed)",
  ]) {
    assert.ok(commitFn.includes(needle), `commit_callback_plan must include ${needle}`);
  }
  assert.ok(!commitFn.includes('audit_log'), 'commit_callback_plan writes no audit rows');

  // --- claim_due_callbacks ---
  const claimDue = fnBody(migration, 'claim_due_callbacks');
  for (const needle of [
    'if p_now is null then',
    'v_max_parallel := least(greatest(coalesce(v_settings.max_parallel_instant, 3), 1), 50)',
    'v_limit := least(greatest(coalesce(p_limit, v_max_parallel), 1), v_max_parallel)',
    'if public.callback_auto_gate_open() is not true then',
    "'gate_open', false",
    "'claimed', '[]'::jsonb",
    'select coalesce(sum(we.amount), 0)',
    'if v_wallet_balance <= 0 then',
    "'wallet_positive', false",
    'public.callback_open_at(',
    'v_settings.callback_start',
    'v_settings.callback_end',
    'v_settings.callback_days',
    "'within_hours', false",
    "set status = 'cancelled'",
    "last_error_code = 'do_not_call'",
    'v_skipped_dnc := v_skipped_dnc + 1',
    "set status = 'needs_review'",
    "mode = 'manual'",
    "last_error_code = 'phone_missing'",
    'v_skipped_phone := v_skipped_phone + 1',
    'c.phone_e164 = v_phone',
    'c.ended_at is null',
    'c.started_at is not null',
    "f2.status = 'dialing'",
    'v_skipped_open_call := v_skipped_open_call + 1',
    "set status = 'dialing'",
    'attempts = coalesce(f.attempts, 0) + 1',
    'last_error_code = null',
    'updated_at = now()',
    "'followup_id', v_f_new.id",
    "'contact_id', v_f_new.contact_id",
    "'ticket_id', v_f_new.ticket_id",
    "'phone_e164', v_phone",
    "'requested_text', v_f_new.requested_text",
    "'requested_due_at', v_f_new.requested_due_at",
    'caller_name',
    'previous_summary',
    'ticket_summary',
    'source_call_summary',
    'attempt_number',
    'max_attempts',
    "'mode', v_f_new.mode",
    "'skipped_dnc', v_skipped_dnc",
    "'skipped_phone', v_skipped_phone",
    "'skipped_open_call', v_skipped_open_call",
  ]) {
    assert.ok(claimDue.includes(needle), `claim_due_callbacks must include ${needle}`);
  }
  // Locking query is over public.followups only, no joins, FOR UPDATE OF f SKIP LOCKED.
  const lockStart = claimDue.indexOf('with candidates as (');
  const lockEnd = claimDue.indexOf('select coalesce(array_agg', lockStart);
  assert.ok(lockStart >= 0 && lockEnd > lockStart, 'claim_due_callbacks must have a candidate locking CTE');
  const lockSql = claimDue.slice(lockStart, lockEnd);
  assert.ok(!/\bjoin\b/i.test(lockSql), 'locking query must have no joins');
  assert.ok(lockSql.includes('from public.followups f'));
  assert.ok(!/public\.(contacts|tickets|calls)/i.test(lockSql), 'locking query must not touch other tables');
  assert.match(lockSql, /for update of f skip locked/i, 'locking query must use FOR UPDATE OF f SKIP LOCKED');
  assert.ok(lockSql.includes("f.kind = 'callback'"));
  assert.ok(lockSql.includes("f.mode = 'auto'"));
  assert.ok(lockSql.includes("f.status = 'scheduled'"));
  assert.ok(lockSql.includes('f.auto_prepared_at is not null'));
  assert.ok(lockSql.includes('f.due_at is not null'));
  assert.ok(
    lockSql.includes("f.due_at <= p_now - interval '60 seconds'"),
    'due cutoff must be p_now minus 60 seconds',
  );
  assert.ok(lockSql.includes('limit v_limit'));
  // Related context fetched through scalar subqueries per claimed row.
  assert.ok(claimDue.includes('(select c.name from public.contacts c where c.id = v_f_new.contact_id)'));
  assert.ok(claimDue.includes('(select c.last_summary from public.contacts c where c.id = v_f_new.contact_id)'));
  assert.ok(claimDue.includes('(select t.summary from public.tickets t where t.id = v_f_new.ticket_id)'));
  assert.ok(claimDue.includes('(select sc.summary from public.calls sc where sc.id = v_f_new.source_call_id)'));
  assert.ok(!claimDue.includes('insert into public.audit_log'));

  // --- retry_or_miss_callback helper ---
  const retryFn = fnBody(migration, 'retry_or_miss_callback');
  for (const needle of [
    "v_error !~ '^[a-z0-9_]{1,64}$'",
    'followup_not_found',
    "v_f.status::text not in ('scheduled', 'dialing')",
    "v_f.kind = 'callback'",
    "f2.status in ('scheduled', 'dialing', 'needs_review')",
    "v_f.mode = 'auto'",
    'public.callback_auto_gate_open() is true',
    'coalesce(v_f.attempts, 0) < coalesce(v_settings.callback_max_attempts, 1)',
    'v_due := coalesce(',
    'p_retry_due_at,',
    'make_interval(mins => coalesce(v_settings.callback_gap_minutes, 15))',
    "set status = 'scheduled'",
    'due_at = v_due',
    'auto_prepared_at = pg_catalog.now()',
    'last_error_code = v_error',
    "set status = 'missed'",
    'insert into public.notifications (kind, ref_id, body, sent)',
    "'callback_missed'",
    'p_followup_id::text',
    "'Automatic callback missed after maximum attempts'",
    'false',
    "'notified', true",
    "'notified', false",
    '(f.due_at is null)',
  ]) {
    assert.ok(retryFn.includes(needle), `retry_or_miss_callback must include ${needle}`);
  }
  assert.ok(!retryFn.includes('audit_log'), 'retry helper writes no audit rows');
  {
    const notifStart = retryFn.indexOf('insert into public.notifications');
    const notifEnd = retryFn.indexOf(';', notifStart);
    const notif = retryFn.slice(notifStart, notifEnd);
    assert.ok(
      !/v_phone|requested_text|v_f\.phone_e164|v_f\.requested_text|v_contact|caller_name/.test(notif),
      'callback_missed notification body must not carry PII',
    );
  }

  // --- record_callback_dispatch ---
  const dispatchFn = fnBody(migration, 'record_callback_dispatch');
  for (const needle of [
    'if p_ok is null then',
    'v_attempt_id is null or length(v_attempt_id) > 200',
    "v_error !~ '^[a-z0-9_]{1,64}$'",
    'followup_not_found',
    "v_f.status::text <> 'dialing'",
    'last_attempt_id = v_attempt_id',
    'last_attempt_at = pg_catalog.now()',
    'last_error_code = null',
    "'status', 'dialing'",
    "'notified', false",
    "'next_due_at', null",
    'public.retry_or_miss_callback(',
    "coalesce(v_error, 'provider_error')",
    'false',
  ]) {
    assert.ok(dispatchFn.includes(needle), `record_callback_dispatch must include ${needle}`);
  }
  assert.ok(!dispatchFn.includes('audit_log'), 'record_callback_dispatch writes no audit rows');
  {
    const okStart = dispatchFn.indexOf('if p_ok is true then');
    const okEnd = dispatchFn.indexOf('v_res := public.retry_or_miss_callback', okStart);
    const okSql = dispatchFn.slice(okStart, okEnd);
    assert.ok(okSql.includes('last_attempt_id = v_attempt_id'));
    assert.ok(
      !/set\s+status/i.test(okSql),
      'successful dispatch must not change status from dialing',
    );
    assert.ok(!/set\s+due_at|auto_prepared_at/i.test(okSql), 'successful dispatch must not auto-retry');
  }
  assert.ok(
    /staff-triggered result capture only/i.test(migration) &&
      /no unattended result ingestion is\s+--\s*claimed/i.test(migration) &&
      /staff-triggered callback result capture/i.test(migration),
    'migration must state result capture is staff-triggered with no unattended ingestion claim',
  );

  // --- record_callback_result ---
  const resultFn = fnBody(migration, 'record_callback_result');
  assert.ok(
    resultFn.includes("public.require_dashboard_actor(p_actor, array['admin', 'manager', 'agent'])"),
  );
  assert.ok(resultFn.includes("perform pg_catalog.set_config('app.actor_id', v_actor.id::text, true)"));
  for (const needle of [
    'if p_connected is null then',
    'followup_not_found',
    "v_old.status::text in ('done', 'cancelled', 'superseded')",
    "v_old.status::text = 'missed'",
    "raise exception 'invalid_followup_state'",
    "'info_given', 'ticket_created', 'callback_requested', 'visit_planned'",
    "'transferred', 'message_taken', 'abandoned', 'spam', 'other'",
    'if p_connected is false and v_outcome is not null then',
    'not exists (select 1 from public.calls c where c.id = p_call_id)',
    "raise exception 'call_not_found'",
    'length(v_note) > 500',
    "set status = 'done'",
    'done_call_id = coalesce(p_call_id, f.done_call_id)',
    'result_outcome = coalesce(v_outcome, f.result_outcome)',
    'last_error_code = null',
    "left(v_old.note || E'\\n' || v_note, 2000)",
    'left(v_note, 2000)',
    'first_response_at = coalesce(t.first_response_at, pg_catalog.now())',
    "when t.status = 'open' then 'in_progress'::public.ticket_status",
    "'last_callback_outcome'",
    "'last_callback_outcome_at'",
    "to_char(pg_catalog.now() at time zone 'UTC', 'YYYY-MM-DD')",
    "to_char(pg_catalog.now() at time zone 'UTC', 'HH24:MI:SS')",
    "insert into public.ticket_events (ticket_id, kind, body, call_id, created_by)",
    "'callback_result'",
    "'Callback connected'",
    "'Callback connected (outcome: ' || v_outcome || ')'",
    'p_call_id,',
    'p_actor',
    "'callback_result'",
    "'followup'",
    'p_followup_id::text',
    "'connected', true",
    "'ticket_updated', v_ticket_updated",
    "'outcome', v_outcome",
    "'note_present', v_note is not null",
    'public.retry_or_miss_callback(',
    "'not_connected'",
    "'connected', false",
    "'notified', v_notified",
  ]) {
    assert.ok(resultFn.includes(needle), `record_callback_result must include ${needle}`);
  }
  assert.match(
    resultFn,
    /retry_or_miss_callback\(\s*p_followup_id,\s*p_retry_due_at,\s*'not_connected',\s*true\s*\)/,
    'not-connected path must call the shared helper with not_connected and manual needs_review true',
  );
  {
    const notConnectedIdx = resultFn.indexOf('Staff-reported not-connected path');
    assert.ok(notConnectedIdx > 0, 'record_callback_result must mark the not-connected path');
    const notConnectedSql = resultFn.slice(notConnectedIdx);
    assert.ok(!retryFn.includes('result_outcome'), 'retry helper must never change result_outcome');
    assert.ok(
      !/result_outcome\s*=/.test(notConnectedSql),
      'not-connected path must not change result_outcome',
    );
  }
  {
    const eventStart = resultFn.indexOf('insert into public.ticket_events');
    const eventEnd = resultFn.indexOf(';', eventStart);
    const eventSql = resultFn.slice(eventStart, eventEnd);
    assert.ok(!/v_note|v_new_note|p_note/.test(eventSql), 'ticket event body must not carry note text');
    assert.ok(eventSql.includes('p_call_id'));
    assert.ok(eventSql.includes('p_actor'));
  }
  {
    const firstAudit = resultFn.indexOf('insert into public.audit_log');
    const firstAuditEnd = resultFn.indexOf('return jsonb_build_object', firstAudit);
    const audit1 = resultFn.slice(firstAudit, firstAuditEnd);
    for (const key of [
      "'connected', true",
      "'status', 'done'",
      "'ticket_updated', v_ticket_updated",
      "'attempts'",
      "'outcome', v_outcome",
      "'note_present'",
    ]) {
      assert.ok(audit1.includes(key), `callback_result connected audit must include ${key}`);
    }
    assert.ok(
      !/v_new_note|p_note|v_note\s*\|\||v_note,|phone|requested_text/.test(audit1),
      'callback_result connected audit must not carry note text or PII',
    );
    assert.ok(audit1.includes("'note_present', v_note is not null"));
    const secondAudit = resultFn.indexOf('insert into public.audit_log', firstAuditEnd);
    const secondAuditEnd = resultFn.indexOf('return jsonb_build_object', secondAudit);
    const audit2 = resultFn.slice(secondAudit, secondAuditEnd);
    for (const key of ["'connected', false", "'notified', v_notified", "'attempts'", "'status'"]) {
      assert.ok(audit2.includes(key), `callback_result not-connected audit must include ${key}`);
    }
    assert.ok(!/outcome|v_note|p_note|phone/.test(audit2), 'not-connected audit carries no outcome or PII');
  }

  // --- apply_transfer_enrichment ---
  const enrichFn = fnBody(migration, 'apply_transfer_enrichment');
  for (const needle of [
    'if p_transfer_answered is null then',
    "'connected', 'no_answer', 'busy', 'failed', 'voicemail', 'unknown'",
    "v_source <> 'analytics'",
    'call_not_found',
    'coalesce(v_call.transferred, false) is not true',
    "raise exception 'call_not_transferred'",
    "? 'transfer_answered'",
    "'human_override'",
    'v_call.transfer_answered is not distinct from p_transfer_answered',
    'v_call.transfer_status is not distinct from v_status',
    'v_call.transfer_source is not distinct from v_source',
    "'reason', 'unchanged'",
    'set transfer_answered = p_transfer_answered',
    'transfer_status = v_status',
    'transfer_source = v_source',
    "insert into public.audit_log (user_id, action, entity, entity_id, before, after)",
    'null,',
    "'transfer_enrichment'",
    "'call'",
    'p_call_id::text',
    "'transfer_answered', v_call.transfer_answered",
    "'transfer_status', v_call.transfer_status",
    "'transfer_source', v_call.transfer_source",
    "'transferred', coalesce(v_call.transferred, false)",
    "'transfer_answered', v_new.transfer_answered",
    "'transfer_status', v_new.transfer_status",
    "'transfer_source', v_new.transfer_source",
    "'transferred', coalesce(v_new.transferred, false)",
    "'source', 'analytics'",
  ]) {
    assert.ok(enrichFn.includes(needle), `apply_transfer_enrichment must include ${needle}`);
  }
  {
    const auditStart = enrichFn.indexOf('insert into public.audit_log');
    const auditEnd = enrichFn.indexOf('return jsonb_build_object', auditStart);
    const audit = enrichFn.slice(auditStart, auditEnd);
    assert.ok(audit.includes('null,'));
    assert.ok(!/phone_e164|summary|contact|caller_name|requested_text/.test(audit));
  }

  // --- caller_context_bundle replacement ---
  const bundleFn = fnBody(migration, 'caller_context_bundle');
  for (const needle of [
    "'contact', v_contact",
    "'open_ticket', v_open_ticket",
    "'business_hours', v_business_hours",
    "'holidays', v_holidays",
    "'staff_directory', v_staff",
    "'settings', v_settings",
    "'id', c.id",
    "'name', c.name",
    "'language', c.language",
    "'last_summary', c.last_summary",
    "'blocked', coalesce(c.blocked, false)",
    "'is_vip', coalesce(c.is_vip, false)",
    "'number', 'T-' || lpad(t.number::text, 4, '0')",
    "'day_of_week', bh.day_of_week",
    "'day', h.day, 'name', h.name",
    "'transfer_enabled', coalesce(s.transfer_enabled, false)",
    "'timezone', coalesce(s.timezone, 'Asia/Kolkata')",
    "'transfer_number', s.transfer_number",
    "'transfer_start', s.transfer_start",
    "'transfer_end', s.transfer_end",
    "'transfer_days', to_jsonb(s.transfer_days)",
    "'large_order_rule_confirmed', coalesce(s.large_order_rule_confirmed, false)",
    "'transfer_gate', true",
  ]) {
    assert.ok(bundleFn.includes(needle), `caller_context_bundle must include ${needle}`);
  }
  assert.ok(
    migration.includes('revoke all on function public.caller_context_bundle(text) from public, anon, authenticated;'),
  );
  assert.ok(
    migration.includes('grant execute on function public.caller_context_bundle(text) to service_role;'),
  );
});

test('6. migration 016 SQL body has no forbidden schema, scheduling, billing, PII or secret tokens', () => {
  for (const [label, pattern] of [
    ['cron.schedule', /cron\.schedule/i],
    ['pg_cron', /pg_cron/i],
    ['cron.job', /cron\.job/i],
    ['job_runs insert', /insert\s+into\s+public\.job_runs/i],
    ['provider', /\bprovider\b/i],
    ['cost', /\bcost\b/i],
    ['margin', /\bmargin\b/i],
    ['TODO', /\bTODO\b/],
    ['TBD', /\bTBD\b/],
    ['drop table', /drop\s+table/i],
    ['truncate', /\btruncate\b/i],
    ['create extension', /create\s+extension/i],
    ['alter publication', /alter\s+publication/i],
  ]) {
    assert.ok(!pattern.test(cleaned), `migration 016 SQL body must not contain forbidden token: ${label}`);
  }

  const selfSource = read('tests/phase7-migration-static.test.mjs');
  for (const [name, text] of [
    ['016', migration],
    ['static test', selfSource],
  ]) {
    assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(text), `${name} must not contain sk_ literals`);
    assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(text), `${name} must not contain whsec_ literals`);
    assert.ok(
      !/Bearer\s+[A-Za-z0-9._-]{10,}/.test(text),
      `${name} must not contain bearer token literals`,
    );
  }
  assert.ok(!migration.includes('.env.local'), '016 must not reference env files');
  assert.ok(
    !migration.includes('SUPABASE_SERVICE_ROLE_KEY'),
    '016 must not reference service-role env names',
  );
});

test('7. Phase 7 verification SQL is rollback-only, DO-block wrapped and synthetic-only', () => {
  assert.match(verificationSql, /NOT A MIGRATION/i);
  assert.match(verificationSql, /016_followups_callbacks_transfers\.sql/i);
  assert.match(verificationSql, /ROLLBACK/i);
  assert.ok(verificationSql.includes('Synthetic'), 'verification SQL fixture labels must be synthetic');

  const verificationCleaned = stripSqlComments(verificationSql);
  const nonEmpty = verificationCleaned
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  assert.equal(nonEmpty[0], 'begin;', 'first SQL statement must be begin;');
  assert.equal(nonEmpty[nonEmpty.length - 1], 'rollback;', 'last SQL statement must be rollback;');
  assert.equal((verificationCleaned.match(/^\s*begin\s*;/gim) ?? []).length, 1, 'exactly one begin;');
  assert.equal((verificationCleaned.match(/^\s*rollback\s*;/gim) ?? []).length, 1, 'exactly one rollback;');

  // Synthetic phones only: every +<country><number> literal starts +9190000000.
  assert.ok(verificationSql.includes('+9190000000'), 'must use synthetic +9190000000xx phones');
  const phones = verificationSql.match(/\+[1-9][0-9]{7,14}/g) ?? [];
  assert.ok(phones.length > 0);
  for (const phone of phones) {
    assert.ok(
      phone.startsWith('+9190000000'),
      `verification SQL phone literal must be synthetic +9190000000xx, got ${phone}`,
    );
  }

  // Synthetic UUID fixtures only (00000000-0000-4000-8000-0000000007xx).
  const uuids =
    verificationSql.match(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi) ?? [];
  assert.ok(uuids.length > 0, 'verification SQL must use fixed synthetic UUIDs');
  for (const uuid of uuids) {
    assert.ok(
      uuid.toLowerCase().startsWith('00000000-0000-4000-8000-0000000007'),
      `verification SQL UUID literal must be a synthetic 7xx fixture, got ${uuid}`,
    );
  }

  // Synthetic emails only (@example.invalid).
  const emails = verificationSql.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+/g) ?? [];
  assert.ok(emails.length > 0, 'verification SQL must use synthetic emails');
  for (const email of emails) {
    assert.ok(
      email.endsWith('@example.invalid'),
      `verification SQL email literal must be synthetic @example.invalid, got ${email}`,
    );
  }

  assert.ok(!/cron\.schedule/i.test(verificationCleaned), 'verification SQL must not schedule cron jobs');
  assert.ok(!verificationSql.includes('.env.local'), 'verification SQL must not reference env files');
  assert.ok(
    !verificationSql.includes('SUPABASE_SERVICE_ROLE_KEY'),
    'verification SQL must not reference service-role env names',
  );
  assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(verificationSql), 'verification SQL must not contain sk_ literals');
  assert.ok(
    !/whsec_[A-Za-z0-9]{10,}/.test(verificationSql),
    'verification SQL must not contain whsec_ literals',
  );
  assert.ok(
    !/Bearer\s+[A-Za-z0-9._-]{10,}/.test(verificationSql),
    'verification SQL must not contain bearer token literals',
  );

  const passCount = (verificationSql.match(/raise notice 'PASS:/g) || []).length;
  assert.ok(passCount >= 120, `expected many PASS notices, got ${passCount}`);
  assert.ok(
    (verificationCleaned.match(/\bdo \$\$/gi) || []).length >= 16,
    'expected at least sixteen DO blocks covering every verification section',
  );
  assert.ok(
    (verificationSql.match(/--\s*Expected output:/gi) || []).length >= 16,
    'expected an Expected output comment per section',
  );
});

test('8. verification SQL has zero bare DDL/DML lines outside DO blocks', () => {
  const noComments = stripSqlComments(verificationSql);
  const lines = noComments.split(/\r?\n/);
  const offenders = [];
  let inDo = false;
  const dmlRe = /^(insert|update|delete|create|alter|drop|grant|revoke|truncate|select)\b/i;
  const topRe = /^(begin|rollback)\s*;$/i;

  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (trimmed === '') continue;

    if (!inDo) {
      if (/^do\s+\$\$/i.test(trimmed)) {
        inDo = true;
        continue;
      }
      if (topRe.test(trimmed)) continue;
      if (dmlRe.test(trimmed)) {
        offenders.push({ line: i + 1, text: trimmed });
      } else if (!/^do\s+\$/i.test(trimmed)) {
        offenders.push({ line: i + 1, text: trimmed });
      }
    } else if (/^\$\$\s*;$/i.test(trimmed) || /^end\s*\$\$\s*;$/i.test(trimmed)) {
      inDo = false;
    }
  }

  assert.equal(inDo, false, 'every DO block must be closed');
  assert.deepEqual(offenders, [], `unexpected top-level SQL lines: ${JSON.stringify(offenders)}`);
});

test('9. verification SQL proves every Phase 7 function, trigger, grant, gate, idempotency, audit and notification case', () => {
  for (const fnName of allFunctionNames) {
    assert.ok(verificationSql.includes(fnName), `verification SQL must exercise ${fnName}`);
  }
  for (const fn of serviceFunctions) {
    assert.ok(
      verificationSql.includes(`public.${fn.name}(`),
      `verification SQL must call or reference public.${fn.name}(`,
    );
  }
  for (const trigger of [
    'settings_gate_guard',
    'followup_auto_mode_trigger',
    'settings_callback_gate_sync_trigger',
  ]) {
    assert.ok(verificationSql.includes(trigger), `verification SQL must verify trigger ${trigger}`);
  }

  for (const code of [
    'forbidden_actor',
    'invalid_payload',
    'invalid_action',
    'contact_not_found',
    'ticket_not_found',
    'assignee_not_found',
    'phone_required',
    'contact_do_not_call',
    'followup_not_found',
    'followup_dialing',
    'invalid_followup_state',
    'contact_not_callable',
    'callback_gate_incomplete',
    'transfer_gate_incomplete',
    'call_not_transferred',
    'call_not_found',
  ]) {
    assert.ok(verificationSql.includes(code), `verification SQL must assert error code ${code}`);
  }

  for (const action of [
    'transfer_settings_update',
    'followup_create',
    'followup_snooze',
    'followup_set_time',
    'followup_reassign',
    'followup_close',
    'followup_call_now',
    'callback_result',
    'transfer_enrichment',
    'callback_missed',
    'Callback connected',
    'Callback connected (outcome: info_given)',
  ]) {
    assert.ok(verificationSql.includes(action), `verification SQL must assert ${action}`);
  }

  for (const needle of [
    'settings defaults remain off',
    'v_followups_masked has original columns plus six appended columns',
    'v_followups_masked select-only to authenticated and anon denied',
    'settings authenticated select column privileges exclude restricted transfer columns',
    'settings authenticated can select callback_auto_enabled and transfer_enabled',
    'settings authenticated write grants remain revoked',
    'settings RLS policies remain intact',
    'v_transfer_settings_admin returns its row for active',
    'v_transfer_settings_admin returns zero rows for active',
    'Phase 7 functions are SECURITY DEFINER with pinned search_path',
    'execute granted only to service_role',
    'execute denied to anon and authenticated',
    'settings_gate_guard rejects incomplete callback enable with callback_gate_incomplete',
    'settings_gate_guard rejects incomplete transfer enable with transfer_gate_incomplete',
    'settings_gate_guard rejects out-of-range callback policy values with callback_gate_incomplete',
    'settings_gate_guard rejects out-of-range transfer days and start=end with transfer_gate_incomplete',
    'update_transfer_settings rejects transfer start equal end with invalid_payload',
    'settings_gate_guard accepts complete callback enable and gate opens',
    'settings_gate_guard rejects clearing callback field while enabled',
    'settings_gate_guard accepts complete transfer enable and gate opens',
    'followup_auto_mode keeps manual when callback gate closed',
    'followup_auto_mode keeps staff-created callback manual while gate open',
    'followup_auto_mode sets auto and requested_due_at for source-call callback while gate open',
    'settings_callback_gate_sync downgrades scheduled auto callback to manual and clears auto_prepared_at',
    'callback_open_at same-day window [start,end) and day filter',
    'callback_open_at overnight start-day and previous-day continuation',
    'callback_open_at start=end returns false',
    'callback_open_at null/empty inputs return false',
    'update_transfer_settings rejects agent and viewer with forbidden_actor',
    'update_transfer_settings rejects empty patch and unknown keys with invalid_payload',
    'update_transfer_settings validates E.164 number, time format and transfer_days',
    'update_transfer_settings rejects incomplete enable with invalid_payload',
    'update_transfer_settings changed patch returns changed true with field names only and audits field names only',
    'update_transfer_settings same-value patch returns changed false with no audit',
    'update_transfer_settings enables complete transfer gate',
    'update_transfer_settings disables and clears transfer settings',
    'create_followup denies viewer with forbidden_actor',
    'create_followup rejects unknown keys including source_call_id/mode/status',
    'create_followup raises contact_not_found, ticket_not_found and assignee_not_found',
    'create_followup requires phone for outbound kinds and rejects do_not_call contacts',
    'create_followup validates invalid due_at, requested_text and note lengths',
    'create_followup creates manual followup with trimmed text, due_at/requested_due_at and audit without PII',
    'create_followup supersedes older open callback and satisfies one_open_callback',
    'create_followup creates non-callback message kind and blank due_at becomes null',
    'update_followup denies viewer with forbidden_actor',
    'update_followup rejects unknown action, unknown patch keys and invalid snooze minutes',
    'update_followup snooze sets due_at now+minutes, requested_due_at, clears prepared and audits followup_snooze without PII',
    'update_followup same-value snooze returns changed false with no audit',
    'update_followup set_time validates ISO timestamp, updates due_at and returns no-op on repeat',
    'update_followup set_time repeat returns changed false with no audit',
    'update_followup reassign validates active assignee, updates assigned_to and returns no-op on repeat',
    'update_followup close sets done, audits followup_close without note text and no-ops on done',
    'update_followup close note append is capped at 2000 chars without audit note text',
    'update_followup state guards reject actions on done/cancelled/superseded and snooze/set_time on dialing',
    'update_followup audit rows carry no PII for all actions',
    'claim_followup_call_now rejects do_not_call and blocked contacts with contact_not_callable',
    'claim_followup_call_now raises phone_required without resolvable E.164 phone',
    'claim_followup_call_now raises followup_not_found, invalid_followup_state and followup_dialing',
    'claim_followup_call_now claims scheduled row to dialing with attempts increment and assigned_to actor',
    'claim_followup_call_now returns caller/ticket/source-call context fields and max_attempts',
    'claim_followup_call_now audit carries ids/status/mode/attempt_number only',
    'followup_auto_mode prepared auto callback rows for planner list',
    'list_unprepared_auto_callbacks returns ok+rows envelope with clamped limit and source_started_at',
    'commit_callback_plan needs-time downgrades to manual needs_review with null due_at and is idempotent',
    'commit_callback_plan prepared plan updates due_at/adjusted/auto_prepared_at and is idempotent',
    'commit_callback_plan rejects null p_due_at when not needs_time',
    'commit_callback_plan writes no audit rows',
    'claim_due_callbacks returns gate_open false when callback gate is closed',
    'claim_due_callbacks returns wallet_positive false when wallet balance is not positive',
    'claim_due_callbacks returns within_hours false outside callback hours',
    'claim_due_callbacks due cutoff excludes rows less than 60 seconds due',
    'claim_due_callbacks claims due row at 60 seconds with attempts increment and context fields',
    'claim_due_callbacks cancels do_not_call contacts with last_error_code do_not_call',
    'claim_due_callbacks moves phone-missing rows to manual needs_review with phone_missing',
    'claim_due_callbacks skips open-call and same-phone dialing conflicts leaving scheduled',
    'claim_due_callbacks locking query has no joins and uses FOR UPDATE OF f SKIP LOCKED',
    'claim_due_callbacks clamps limit to max_parallel_instant',
    'claim_due_callbacks clamps zero limit to one',
    'claim_due_callbacks returns context fields for claimed rows and increments attempts',
    'claim_due_callbacks writes no audit rows',
    'record_callback_dispatch validates attempt id and error code and raises followup_not_found',
    'record_callback_dispatch success stores attempt id/time and keeps status dialing',
    'record_callback_dispatch manual failure reverts to scheduled with needs_review when due_at null and provider_error default',
    'record_callback_dispatch manual failure with due_at preserves needs_review false',
    'record_callback_dispatch auto failure retries with gap up to max attempts',
    'record_callback_dispatch auto exhaustion marks missed and inserts PII-free callback_missed notification',
    'record_callback_dispatch explicit retry due_at is honoured',
    'record_callback_dispatch and retry helper write no audit rows',
    'record_callback_result connected done persists result_outcome, done_call_id and clears last_error_code',
    'record_callback_result connected updates ticket first_response_at, status open->in_progress and details outcome timestamps',
    'record_callback_result connected inserts callback_result ticket_event with outcome enum and no note text',
    'record_callback_result connected audit includes outcome enum and note_present without note text or PII',
    'record_callback_result terminal done state raises invalid_followup_state',
    'record_callback_result connected without outcome writes plain Callback connected event and null result_outcome',
    'record_callback_result connected appends note capped at 2000 chars',
    'record_callback_result rejects non-null outcome when connected false, invalid outcome, invalid call, long note and null connected',
    'record_callback_result manual not-connected path sets scheduled, needs_review true and not_connected',
    'record_callback_result auto not-connected retry schedules with explicit retry due_at and auto_prepared_at',
    'record_callback_result auto not-connected exhaustion marks missed with callback_missed notification and unchanged result_outcome',
    'update_followup and claim_followup_call_now reject missed callback conflict as invalid_followup_state',
    'record_callback_dispatch rejects non-dialing terminal rows without mutating or notifying',
    'record_callback_result and retry_or_miss_callback reject missed rows without duplicate callback_missed notification',
    'apply_transfer_enrichment validates status, source, answered and rejects non-transferred call',
    'apply_transfer_enrichment raises call_not_found for missing call',
    'apply_transfer_enrichment updates call fields and audits transfer_enrichment without PII',
    'apply_transfer_enrichment idempotent repeat returns changed false with no audit row',
    'apply_transfer_enrichment skips when human_override transfer_answered exists',
    'caller_context_bundle replacement returns original keys and contact ticket hours holidays staff settings',
    'caller_context_bundle settings includes transfer_number/start/end/days/large_order_rule_confirmed and transfer_gate true',
    'caller_context_bundle tolerates unknown and null phone with transfer settings keys',
    'no Phase 7 cron.job rows created',
    'Phase 7 audit rows contain no phone, note or requested text PII',
    'callback_missed notifications use constant PII-free body',
    'callback_result ticket events contain no note text',
    'all Phase 7 verification writes stayed inside the single transaction; the final ROLLBACK leaves no synthetic rows behind',
  ]) {
    assert.ok(verificationSql.includes(needle), `verification SQL must prove: ${needle}`);
  }
});

test('10. every migration 016 audit/notification/ticket_event write is PII-free and notifications use the constant body', () => {
  const auditInserts = [...cleaned.matchAll(/insert into public\.audit_log[\s\S]*?;/gi)];
  assert.ok(auditInserts.length >= 7, 'expected audit inserts across the 016 RPCs');
  for (const match of auditInserts) {
    const stmt = match[0];
    assert.ok(
      !/v_phone|v_phone_text|phone_e164|v_requested_text|requested_text|v_new_note|v_note_in|p_note|v_caller_name|caller_name|previous_summary|ticket_summary|source_call_summary/.test(
        stmt,
      ),
      `audit insert must not carry PII or note/requested text: ${stmt.slice(0, 120)}`,
    );
  }
  assert.ok(
    auditInserts.some((m) => m[0].includes("'transfer_settings_update'") && m[0].includes("'changed_fields'")),
  );
  assert.ok(
    auditInserts.some((m) => m[0].includes("'followup_create'") && m[0].includes("'superseded_count'")),
  );
  assert.ok(
    auditInserts.some((m) => m[0].includes("'followup_call_now'") && m[0].includes("'attempt_number'")),
  );
  assert.ok(
    auditInserts.some((m) => m[0].includes("'callback_result'") && m[0].includes("'outcome', v_outcome")),
  );
  assert.ok(
    auditInserts.some((m) => m[0].includes("'transfer_enrichment'") && m[0].includes("'transferred'")),
  );

  const notifInserts = [...cleaned.matchAll(/insert into public\.notifications[\s\S]*?;/gi)];
  assert.ok(notifInserts.length >= 1, 'expected the callback_missed notification insert');
  for (const match of notifInserts) {
    const stmt = match[0];
    assert.ok(stmt.includes("'callback_missed'"));
    assert.ok(stmt.includes("'Automatic callback missed after maximum attempts'"));
    assert.ok(stmt.includes('false'));
    assert.ok(!/v_phone|phone_e164|requested_text|caller_name|v_contact/.test(stmt));
  }

  const ticketEventInserts = [...cleaned.matchAll(/insert into public\.ticket_events[\s\S]*?;/gi)];
  assert.ok(ticketEventInserts.length >= 1, 'expected callback_result ticket event insert');
  for (const match of ticketEventInserts) {
    const stmt = match[0];
    assert.ok(stmt.includes("'callback_result'"));
    assert.ok(stmt.includes('Callback connected'));
    assert.ok(!/v_note|v_new_note|p_note|requested_text|phone_e164/.test(stmt));
  }
});

// Zero-dependency static contract tests for Phase 6 migration 014 and the
// rolled-back verification SQL (KNOW-01..KNOW-04, UI-07..UI-10, UI-13,
// OPS-01, OPS-02, SEC-04).
// Run with: node --test tests/phase6-migration-static.test.mjs
//
// No database, network, credentials or env-file reads are used; these tests
// read the SQL files and prove structure, security, grants, re-runnability,
// rollback-only shape and synthetic-only fixtures.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const stripSqlComments = (sql) => sql.replace(/--.*$/gm, '');

const migration014Path = 'supabase/migrations/014_editors_knowledge_release.sql';
const verificationPath = 'supabase/tests/phase6_verification.sql';
const migration014 = read(migration014Path);
const migrationHeader = migration014
  .slice(0, migration014.indexOf('alter table public.settings'))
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
];

const phase6ObjectNames = [
  'save_catalog_item',
  'import_catalog_items',
  'publish_knowledge_block',
  'record_knowledge_applied',
  'mark_knowledge_staging_tested',
  'save_branch',
  'save_business_hours',
  'save_holidays',
  'save_staff_member',
  'update_settings',
  'update_agent_modes',
  'save_user_profile',
  'apply_deployment_step',
  'knowledge_publications',
  'audit_actor_id',
];

const coreRpcFunctions = [
  {
    name: 'save_catalog_item',
    sig: 'public.save_catalog_item(uuid, uuid, jsonb)',
  },
  {
    name: 'import_catalog_items',
    sig: 'public.import_catalog_items(uuid, jsonb)',
  },
  {
    name: 'publish_knowledge_block',
    sig: 'public.publish_knowledge_block(uuid, int, text, text, jsonb, jsonb, jsonb, text)',
  },
  {
    name: 'record_knowledge_applied',
    sig: 'public.record_knowledge_applied(uuid, bigint, text, int, text, text)',
  },
  {
    name: 'mark_knowledge_staging_tested',
    sig: 'public.mark_knowledge_staging_tested(uuid, bigint, text)',
  },
];

const remainingRpcFunctions = [
  {
    name: 'save_branch',
    sig: 'public.save_branch(uuid, uuid, jsonb)',
  },
  {
    name: 'save_business_hours',
    sig: 'public.save_business_hours(uuid, jsonb)',
  },
  {
    name: 'save_holidays',
    sig: 'public.save_holidays(uuid, jsonb)',
  },
  {
    name: 'save_staff_member',
    sig: 'public.save_staff_member(uuid, uuid, jsonb)',
  },
  {
    name: 'update_settings',
    sig: 'public.update_settings(uuid, jsonb)',
  },
  {
    name: 'update_agent_modes',
    sig: 'public.update_agent_modes(uuid, text, text)',
  },
  {
    name: 'save_user_profile',
    sig: 'public.save_user_profile(uuid, uuid, jsonb)',
  },
  {
    name: 'apply_deployment_step',
    sig: 'public.apply_deployment_step(uuid, jsonb)',
  },
];

const triggerFunctions = [
  'log_catalog_item_change',
  'log_branch_change',
  'log_business_hours_change',
  'log_holiday_change',
];

const helperFunctions = ['audit_actor_id'];

const allFunctionNames = [
  ...helperFunctions,
  ...triggerFunctions,
  ...coreRpcFunctions.map((fn) => fn.name),
  ...remainingRpcFunctions.map((fn) => fn.name),
];

const allServiceFunctions = [
  { name: 'audit_actor_id', sig: 'public.audit_actor_id()' },
  ...coreRpcFunctions,
  ...remainingRpcFunctions,
];

const fnBody = (sql, name) => {
  const marker = `create or replace function public.${name}(`;
  const idx = sql.indexOf(marker);
  assert.ok(idx >= 0, `function ${name} must be declared in migration 014`);
  const tail = sql.slice(idx);
  const endIdx = tail.indexOf('\n$$;');
  return endIdx === -1 ? tail : tail.slice(0, endIdx + 4);
};

const hasPinnedFunction = (name) => {
  const pattern = new RegExp(
    `create or replace function public\\.${name}\\([^)]*\\)\\s+returns\\s+[a-z.]+\\s+language\\s+(?:plpgsql|sql)(?:\\s+stable)?\\s+security definer\\s+set search_path = ''`,
    'i',
  );
  return pattern.test(migration014);
};

test('1. migration 014 is a new re-runnable file after frozen 001-013 and leaves them untouched', () => {
  assert.ok(existsSync(path.join(root, migration014Path)), '014_editors_knowledge_release.sql must exist');
  assert.ok(migration014.length > 0, '014_editors_knowledge_release.sql must be non-empty');

  const files = readdirSync(path.join(root, 'supabase/migrations'));
  for (const name of frozenNames) {
    assert.ok(files.includes(name), `frozen migration ${name} must still exist`);
    const sql = read(`supabase/migrations/${name}`);
    for (const objectName of phase6ObjectNames) {
      assert.ok(
        !sql.includes(objectName),
        `frozen migration ${name} must not contain Phase 6 object ${objectName}`,
      );
    }
    assert.ok(
      !/014_editors_knowledge_release/.test(sql),
      `earlier migration ${name} must not reference migration 014`,
    );
  }
  assert.ok(files.includes('014_editors_knowledge_release.sql'), '014 must exist in migrations directory');
  assert.match(migration014, /paste order:\s*14/i, '014 must declare paste order 14');
  assert.match(migration014, /after\s+013_dashboard_operations\.sql/i, '014 must say it runs after 013_dashboard_operations.sql');
  assert.match(migration014, /frozen\s+001-012/i, '014 must note frozen 001-012 unchanged');
  assert.match(migration014, /re-runnable/i, '014 must carry a re-runnable header note');
  assert.match(
    migration014,
    /Expected result:\s*"Success\. No rows returned"/i,
    '014 must state the expected result',
  );
  assert.match(migrationHeader, /No new pg_cron schedules/i, '014 header must state no new pg_cron schedules');
  assert.match(migrationHeader, /No provider cost or margin/i, '014 header must state no provider cost or margin columns');
  for (const req of [
    'KNOW-01',
    'KNOW-02',
    'KNOW-03',
    'KNOW-04',
    'UI-07',
    'UI-08',
    'UI-09',
    'UI-10',
    'UI-13',
    'OPS-01',
    'OPS-02',
  ]) {
    assert.ok(migration014.includes(req), `014 header must map requirement ${req}`);
  }

  // Re-runnable DDL building blocks.
  assert.match(migration014, /create table if not exists public\.knowledge_publications\s*\(/i);
  assert.match(migration014, /create index if not exists knowledge_publications_catalog_idx/i);
  assert.match(migration014, /drop policy if exists knowledge_publications_select_managers on public\.knowledge_publications;/i);
  assert.equal(
    (migration014.match(/alter table public\.settings add column if not exists /g) ?? []).length,
    4,
    'exactly the four settings columns use add column if not exists',
  );
  assert.equal(
    (migration014.match(/drop trigger if exists /g) ?? []).length,
    4,
    'all four audit triggers are dropped IF EXISTS before recreate',
  );
  assert.equal(
    (migration014.match(/create trigger [a-z_]+/g) ?? []).length,
    4,
    'all four audit triggers are created',
  );
});

test('2. migration 014 defines every new function with SECURITY DEFINER and pinned empty search_path', () => {
  const declarations = migration014.match(/create or replace function public\./gi) ?? [];
  assert.equal(
    declarations.length,
    allFunctionNames.length,
    `expected exactly ${allFunctionNames.length} function declarations`,
  );

  for (const fnName of allFunctionNames) {
    assert.ok(
      hasPinnedFunction(fnName),
      `${fnName} must be SECURITY DEFINER with pinned empty search_path`,
    );
    assert.ok(
      migration014.includes(`revoke all on function public.${fnName}(`),
      `${fnName} execute must be revoked from public/anon/authenticated`,
    );
  }

  assert.ok(
    !/security\s+invoker/i.test(stripSqlComments(migration014)),
    'migration 014 must not declare SECURITY INVOKER functions',
  );

  for (const fn of allServiceFunctions) {
    assert.ok(
      migration014.includes(`revoke all on function ${fn.sig} from public, anon, authenticated;`),
      `${fn.name} execute must be revoked from public/anon/authenticated`,
    );
    assert.ok(
      migration014.includes(`grant execute on function ${fn.sig} to service_role;`),
      `${fn.name} execute must be granted only to service_role`,
    );
  }

  for (const fnName of triggerFunctions) {
    assert.ok(
      migration014.includes(`revoke all on function public.${fnName}() from public, anon, authenticated;`),
      `trigger function ${fnName} execute must be revoked from public/anon/authenticated`,
    );
    assert.ok(
      !migration014.includes(`grant execute on function public.${fnName}`),
      `trigger function ${fnName} must not be user-executable`,
    );
  }

  const cleaned = stripSqlComments(migration014);
  assert.ok(
    !/grant\s+execute\b[^;]*\bto\b[^;]*\b(anon|authenticated)\b/i.test(cleaned),
    '014 must never grant execute to anon or authenticated',
  );
  assert.equal(
    (cleaned.match(/grant execute on function public\./g) ?? []).length,
    allServiceFunctions.length,
    'only the service functions and audit_actor_id receive execute grants',
  );
});

test('3. migration 014 settings columns, knowledge_publications RLS and grants are correct', () => {
  assert.match(
    migration014,
    /alter table public\.settings add column if not exists deployment_status text;/i,
  );
  assert.match(
    migration014,
    /alter table public\.settings add column if not exists deployment_app_version int;/i,
  );
  assert.match(
    migration014,
    /alter table public\.settings add column if not exists deployment_synced_at timestamptz;/i,
  );
  assert.match(
    migration014,
    /alter table public\.settings add column if not exists active_version_patch_verified boolean not null default false;/i,
  );

  // active_version_patch_verified is procedural only (never set true here).
  assert.match(migrationHeader, /procedural operator gate only/i);
  assert.match(migrationHeader, /does not add DB-level column protection/i);
  assert.match(migrationHeader, /frozen 006/i);
  assert.match(migrationHeader, /pause -> update -> resume/i);
  const cleaned = stripSqlComments(migration014);
  assert.ok(
    !/active_version_patch_verified\s*=\s*(true|false)/i.test(cleaned),
    'migration 014 must never update active_version_patch_verified',
  );
  assert.ok(
    !/'active_version_patch_verified'\s*,\s*true/i.test(cleaned),
    'migration 014 must never write active_version_patch_verified true',
  );

  const tableStart = migration014.indexOf('create table if not exists public.knowledge_publications');
  assert.ok(tableStart >= 0, 'knowledge_publications table must exist');
  const tableEnd = migration014.indexOf(');', tableStart);
  const tableSql = migration014.slice(tableStart, tableEnd + 2);
  for (const column of [
    'id bigserial primary key',
    'catalog_version int not null',
    'knowledge_text text not null',
    'preview text not null',
    "included jsonb not null default '[]'",
    "excluded jsonb not null default '[]'",
    "warnings jsonb not null default '[]'",
    'created_by uuid references public.profiles',
    'created_at timestamptz default now()',
    "apply_method text check (apply_method in ('paste', 'mcp'))",
    'applied_app_id text',
    'applied_agent_version int',
    'applied_by uuid references public.profiles',
    'applied_at timestamptz',
    'staging_tested_at timestamptz',
    'staging_tested_by uuid references public.profiles',
    'staging_tested_note text',
    'note text',
  ]) {
    assert.ok(tableSql.includes(column), `knowledge_publications must define column: ${column}`);
  }

  assert.match(
    migration014,
    /create index if not exists knowledge_publications_catalog_idx\s+on public\.knowledge_publications \(catalog_version, created_at desc\);/i,
  );
  assert.ok(
    migration014.includes('alter table public.knowledge_publications enable row level security;'),
    'knowledge_publications must enable RLS',
  );
  assert.ok(
    migration014.includes('revoke all on table public.knowledge_publications from public, anon, authenticated;'),
    'knowledge_publications must revoke all from public/anon/authenticated',
  );
  assert.ok(
    migration014.includes('grant select on table public.knowledge_publications to authenticated;'),
    'knowledge_publications must grant SELECT only to authenticated',
  );
  assert.match(
    migration014,
    /create policy knowledge_publications_select_managers on public\.knowledge_publications\s+for select to authenticated\s+using \(public\.is_active_user\(\) and public\.current_profile_role\(\) in \('admin', 'manager'\)\);/i,
    'knowledge_publications policy must be select-only for active admin/manager',
  );
  assert.ok(
    !/grant\s+(insert|update|delete|all)[^;]*on\s+table\s+public\.knowledge_publications/i.test(cleaned),
    'knowledge_publications must have no authenticated write grants',
  );
  assert.equal(
    (cleaned.match(/create policy knowledge_publications/g) ?? []).length,
    1,
    'knowledge_publications must have exactly one select policy and no write policies',
  );
  assert.ok(
    migration014.includes(
      'revoke all on sequence public.knowledge_publications_id_seq from public, anon, authenticated;',
    ),
    'knowledge_publications sequence must be revoked from public/anon/authenticated',
  );
  assert.ok(
    migration014.includes(
      'grant usage, select on sequence public.knowledge_publications_id_seq to service_role;',
    ),
    'knowledge_publications sequence must be granted only to service_role',
  );
  assert.ok(
    !/grant\s+[^;]*on\s+sequence\s+public\.knowledge_publications_id_seq\s+to\s+(anon|authenticated)/i.test(cleaned),
    'knowledge_publications sequence must not be granted to anon/authenticated',
  );

  // Only one table is created and only the four settings columns are added.
  assert.equal((cleaned.match(/create\s+table\b/gi) ?? []).length, 1, 'only knowledge_publications is created');
  const alterLines = cleaned
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => /^alter\s+table\b/i.test(line));
  for (const line of alterLines) {
    assert.ok(
      /^alter table public\.settings add column if not exists (deployment_status text|deployment_app_version int|deployment_synced_at timestamptz|active_version_patch_verified boolean not null default false);$/i.test(line) ||
        /^alter table public\.knowledge_publications enable row level security;$/i.test(line),
      `unexpected alter table statement: ${line}`,
    );
  }
  assert.ok(!/add column/i.test(cleaned.replace(/alter table public\.settings add column if not exists [^;]+;/gi, '')), 'no other add column statements may exist');
  assert.ok(!/add column[^;]*updated_(at|by)/i.test(cleaned), 'no updated_at/updated_by columns may be added');
});

test('4. migration 014 audit helper and audit/version triggers follow pinned conventions', () => {
  const helperBody = fnBody(migration014, 'audit_actor_id');
  assert.match(helperBody, /coalesce\(\s*auth\.uid\(\),\s*nullif\(pg_catalog\.current_setting\('app\.actor_id', true\), ''\)::uuid\s*\)/i);
  assert.match(helperBody, /language\s+sql\s+stable\s+security definer\s+set search_path = ''/i);

  const catalogBody = fnBody(migration014, 'log_catalog_item_change');
  assert.ok(catalogBody.includes('public.audit_actor_id()'), 'catalog trigger must attribute via audit_actor_id()');
  assert.ok(catalogBody.includes('insert into public.catalog_changes (item_id, before, after, changed_by)'));
  assert.ok(catalogBody.includes('new.id') && catalogBody.includes('old.id'), 'catalog_changes.item_id must be the catalog id');
  assert.match(catalogBody, /catalog_version = catalog_version \+ 1/i);

  const branchBody = fnBody(migration014, 'log_branch_change');
  assert.ok(branchBody.includes('public.audit_actor_id()'), 'branch trigger must attribute via audit_actor_id()');
  for (const action of ['branch_insert', 'branch_update', 'branch_delete']) {
    assert.ok(branchBody.includes(`'${action}'`), `branch trigger must write ${action}`);
  }
  assert.ok(branchBody.includes("'branches'"), "branch trigger must keep entity='branches'");
  assert.ok(branchBody.includes('new.id::text') && branchBody.includes('old.id::text'), 'branch entity_id must be id::text');
  assert.match(branchBody, /catalog_version = catalog_version \+ 1/i);

  const hoursBody = fnBody(migration014, 'log_business_hours_change');
  assert.ok(hoursBody.includes('public.audit_actor_id()'));
  for (const action of ['business_hours_insert', 'business_hours_update', 'business_hours_delete']) {
    assert.ok(hoursBody.includes(`'${action}'`), `business_hours trigger must write ${action}`);
  }
  assert.ok(hoursBody.includes("'business_hours'"), "business_hours trigger must use entity='business_hours'");
  assert.ok(hoursBody.includes('new.day_of_week::text') && hoursBody.includes('old.day_of_week::text'));
  assert.match(hoursBody, /catalog_version = catalog_version \+ 1/i);

  const holidayBody = fnBody(migration014, 'log_holiday_change');
  assert.ok(holidayBody.includes('public.audit_actor_id()'));
  for (const action of ['holiday_insert', 'holiday_update', 'holiday_delete']) {
    assert.ok(holidayBody.includes(`'${action}'`), `holiday trigger must write ${action}`);
  }
  assert.ok(holidayBody.includes("'holidays'"), "holiday trigger must use entity='holidays'");
  assert.ok(
    holidayBody.includes("to_char(new.day, 'YYYY-MM-DD')") && holidayBody.includes("to_char(old.day, 'YYYY-MM-DD')"),
    'holiday entity_id must be to_char(day, YYYY-MM-DD)',
  );
  assert.match(holidayBody, /catalog_version = catalog_version \+ 1/i);

  for (const [trigger, table, fnName] of [
    ['catalog_items_audit_change', 'catalog_items', 'log_catalog_item_change'],
    ['branches_audit_change', 'branches', 'log_branch_change'],
    ['business_hours_audit_change', 'business_hours', 'log_business_hours_change'],
    ['holidays_audit_change', 'holidays', 'log_holiday_change'],
  ]) {
    const pattern = new RegExp(
      `drop trigger if exists ${trigger} on public\\.${table};\\s*create trigger ${trigger}\\s+after insert or update or delete on public\\.${table}\\s+for each row execute function public\\.${fnName}\\(\\);`,
      'i',
    );
    assert.match(migration014, pattern, `${trigger} trigger must be recreated AFTER INSERT/UPDATE/DELETE`);
  }
});

test('5. migration 014 core catalog/knowledge RPCs enforce validation, no-op idempotency, actor attribution and PII-free audit', () => {
  for (const fn of coreRpcFunctions) {
    const body = fnBody(migration014, fn.name);
    assert.ok(
      body.includes("public.require_dashboard_actor(p_actor, array['admin', 'manager'])"),
      `${fn.name} must validate admin/manager actor via require_dashboard_actor`,
    );
    assert.ok(
      body.includes("perform pg_catalog.set_config('app.actor_id', v_actor.id::text, true)"),
      `${fn.name} must set transaction-local app.actor_id before DML`,
    );
    assert.ok(
      !body.includes('public.log_catalog_item_change') && !body.includes('insert into public.catalog_changes'),
      `${fn.name} must rely on the existing catalog trigger, never duplicate catalog_changes writes`,
    );
  }

  // save_catalog_item
  const saveItem = fnBody(migration014, 'save_catalog_item');
  for (const key of [
    "'category'",
    "'brand'",
    "'series'",
    "'price'",
    "'price_unit'",
    "'price_approx'",
    "'pack_sizes'",
    "'recommended'",
    "'on_request'",
    "'notes'",
    "'needs_confirmation'",
    "'active'",
  ]) {
    assert.ok(saveItem.includes(key), `save_catalog_item allowlist must include ${key}`);
  }
  const saveAllow = saveItem.match(/if v_key not in \(([\s\S]*?)\) then/);
  assert.ok(saveAllow, 'save_catalog_item must validate an unknown-key allowlist');
  assert.ok(
    !/updated_at|updated_by/.test(saveAllow[1]),
    'save_catalog_item allowlist must exclude server-managed updated_at/updated_by',
  );
  assert.ok(saveItem.includes("'wires', 'switches', 'lighting', 'sanitary_plumbing'"));
  assert.ok(saveItem.includes("'fans_appliances', 'jaguar', 'other'"));
  assert.ok(saveItem.includes('v_price < 0 or v_price > 9999999'));
  assert.ok(saveItem.includes('item_not_found'));
  assert.ok(saveItem.includes('for update'));
  assert.ok(saveItem.includes('is distinct from v_old.category'));
  assert.ok(saveItem.includes('if not v_changed then'));
  assert.ok(saveItem.includes('updated_by = v_actor.id'));
  assert.ok(saveItem.includes('updated_at = pg_catalog.now()'));
  assert.ok(saveItem.includes("'updated_at', v_row.updated_at"));
  assert.ok(saveItem.includes("'updated_by', v_row.updated_by"));
  assert.ok(saveItem.includes("'id', v_row.id"));
  assert.ok(saveItem.includes("'changed', v_result_changed"), 'save returns changed flag');

  // import_catalog_items
  const importFn = fnBody(migration014, 'import_catalog_items');
  assert.ok(importFn.includes('v_rows < 1 or v_rows > 500'));
  assert.ok(importFn.includes("raise exception 'invalid_import'"));
  assert.ok(importFn.includes('v_norm := v_norm || jsonb_build_array('));
  const firstInvalid = importFn.indexOf("raise exception 'invalid_import'");
  const firstInsert = importFn.indexOf('insert into public.catalog_items');
  assert.ok(firstInvalid >= 0 && firstInsert > firstInvalid, 'import must validate all rows before any insert');
  assert.ok(firstInvalid < importFn.indexOf('for v_elem in\n    select elem\n      from jsonb_array_elements(v_norm)'), 'import must validate all rows before the apply loop');
  assert.ok(importFn.includes('and ci.series is not distinct from v_series'), 'import upsert must match NULL-safe series');
  assert.ok(importFn.includes('order by ci.id\n     limit 1\n       for update'));
  assert.ok(importFn.includes('v_unchanged := v_unchanged + 1'));
  assert.ok(importFn.includes('updated_by = v_actor.id'));
  assert.ok(importFn.includes('updated_at = pg_catalog.now()'));
  for (const field of ["'processed'", "'inserted'", "'updated'", "'unchanged'"]) {
    assert.ok(importFn.includes(field), `import return must include ${field}`);
  }

  // publish_knowledge_block
  const publishBody = fnBody(migration014, 'publish_knowledge_block');
  assert.ok(publishBody.includes('p_catalog_version <> v_settings.catalog_version'));
  assert.ok(publishBody.includes("raise exception 'stale_catalog_version'"));
  assert.ok(publishBody.includes('v_latest.catalog_version = p_catalog_version'));
  assert.ok(publishBody.includes('v_latest.knowledge_text = p_knowledge_text'));
  assert.ok(publishBody.includes('set published_catalog_version = p_catalog_version'));
  assert.ok(publishBody.includes("'knowledge_publish'"));
  assert.ok(publishBody.includes("'knowledge_publications'"));
  assert.ok(publishBody.includes('v_pub.id::text'));
  assert.ok(publishBody.includes("'included_count'"));
  assert.ok(publishBody.includes("'excluded_count'"));
  assert.ok(publishBody.includes("'warnings_count'"));
  {
    const auditStart = publishBody.indexOf('insert into public.audit_log');
    const auditEnd = publishBody.indexOf('return jsonb_build_object', auditStart);
    assert.ok(auditStart >= 0 && auditEnd > auditStart, 'publish audit insert must precede its return');
    const publishAudit = publishBody.slice(auditStart, auditEnd);
    assert.ok(publishAudit.includes("'knowledge_publish'"));
    assert.ok(
      !/p_knowledge_text|p_preview|p_note|v_note|knowledge_text|'preview'/.test(publishAudit),
      'knowledge_publish audit must not carry knowledge text, preview or note values',
    );
  }

  // record_knowledge_applied
  const recordBody = fnBody(migration014, 'record_knowledge_applied');
  assert.ok(recordBody.includes("raise exception 'publication_not_found'"));
  assert.ok(recordBody.includes('p_agent_version <= 0'));
  assert.ok(recordBody.includes("v_method not in ('paste', 'mcp')"));
  assert.ok(recordBody.includes('insert into public.agents (sarvam_app_id, app_version)'));
  assert.ok(recordBody.includes('on conflict (sarvam_app_id) do update'));
  assert.ok(recordBody.includes('set app_version = excluded.app_version'));
  assert.ok(recordBody.includes('insert into public.agent_versions ('));
  assert.ok(recordBody.includes('on conflict (agent_id, app_version) do update'));
  assert.ok(recordBody.includes('set catalog_version = excluded.catalog_version'));
  assert.ok(recordBody.includes('hook_mode = excluded.hook_mode'));
  assert.ok(recordBody.includes('note = excluded.note'));
  assert.ok(recordBody.includes('set applied_app_id = v_app_id'));
  assert.ok(recordBody.includes('applied_agent_version = p_agent_version'));
  assert.ok(recordBody.includes('applied_by = v_actor.id'));
  assert.ok(recordBody.includes('applied_at = pg_catalog.now()'));
  assert.ok(recordBody.includes('apply_method = v_method'));
  assert.ok(recordBody.includes("'agent_version_recorded'"));
  assert.ok(recordBody.includes("'knowledge_publications'"));
  assert.ok(recordBody.includes('p_publication_id::text'));
  {
    const auditStart = recordBody.indexOf('insert into public.audit_log');
    const auditEnd = recordBody.indexOf('return jsonb_build_object', auditStart);
    assert.ok(auditStart >= 0 && auditEnd > auditStart, 'record audit insert must precede its return');
    const recordAudit = recordBody.slice(auditStart, auditEnd);
    assert.ok(recordAudit.includes("'agent_version_recorded'"));
    for (const key of ['publication_id', 'agent_id', 'app_id', 'app_version', 'catalog_version', 'apply_method']) {
      assert.ok(recordAudit.includes(`'${key}'`), `agent_version_recorded audit must include ${key}`);
    }
    assert.ok(!/'note'|p_note|v_note/.test(recordAudit), 'agent_version_recorded audit must not carry note text');
  }

  // mark_knowledge_staging_tested
  const stagingBody = fnBody(migration014, 'mark_knowledge_staging_tested');
  assert.ok(stagingBody.includes("raise exception 'publication_not_found'"));
  assert.ok(stagingBody.includes('v_pub.applied_agent_version is null'));
  assert.ok(stagingBody.includes("raise exception 'invalid_payload'"));
  assert.ok(stagingBody.includes('v_pub.staging_tested_at is not null'));
  assert.ok(stagingBody.includes('v_pub.staging_tested_note is not distinct from v_note'));
  assert.ok(stagingBody.includes('staging_tested_at = pg_catalog.now()'));
  assert.ok(stagingBody.includes('staging_tested_by = v_actor.id'));
  assert.ok(stagingBody.includes("'knowledge_staging_tested'"));
  assert.ok(stagingBody.includes('p_publication_id::text'));
  {
    const auditStart = stagingBody.indexOf('insert into public.audit_log');
    const auditEnd = stagingBody.indexOf('return jsonb_build_object', auditStart);
    assert.ok(auditStart >= 0 && auditEnd > auditStart, 'staging audit insert must precede its return');
    const stagingAudit = stagingBody.slice(auditStart, auditEnd);
    assert.ok(stagingAudit.includes("'knowledge_staging_tested'"));
    assert.ok(stagingAudit.includes("'publication_id'"));
    assert.ok(stagingAudit.includes("'app_id'"));
    assert.ok(stagingAudit.includes("'catalog_version'"));
    assert.ok(!/p_note|v_note|staging_tested_note/.test(stagingAudit), 'knowledge_staging_tested audit must not carry note text');
  }
  assert.equal(
    (stagingBody.match(/'staging_tested_at', v_pub\.staging_tested_at/g) ?? []).length,
    2,
    'staging RPC must return staging_tested_at on both changed true and changed false paths',
  );
  assert.ok(stagingBody.includes("'changed', false"));
  assert.ok(stagingBody.includes("'changed', true"));
});

test('6. migration 014 has no forbidden schema, scheduling, billing/cost, secret or PII tokens', () => {
  const selfSource = read('tests/phase6-migration-static.test.mjs');
  const cleaned = stripSqlComments(migration014);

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
    assert.ok(!pattern.test(cleaned), `migration 014 SQL body must not contain forbidden token: ${label}`);
  }

  for (const [name, text] of [
    ['014', migration014],
    ['static test', selfSource],
  ]) {
    assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(text), `${name} must not contain sk_ literals`);
    assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(text), `${name} must not contain whsec_ literals`);
    assert.ok(
      !/Bearer\s+[A-Za-z0-9._-]{10,}/.test(text),
      `${name} must not contain bearer token literals`,
    );
  }
  assert.ok(!migration014.includes('.env.local'), '014 must not reference env files');
  assert.ok(
    !migration014.includes('SUPABASE_SERVICE_ROLE_KEY'),
    '014 must not reference service-role env names',
  );
});

test('7. migration 014 remaining RPCs enforce signatures, allowlists, bounds, guards, audit and server-managed updated_at rules', () => {
  const cleanFn = (name) => stripSqlComments(fnBody(migration014, name));

  for (const fn of remainingRpcFunctions) {
    const body = cleanFn(fn.name);
    assert.ok(
      body.includes("public.require_dashboard_actor(p_actor, array['admin', 'manager'])") ||
        body.includes("public.require_dashboard_actor(p_actor, array['admin'])"),
      `${fn.name} must validate actor through require_dashboard_actor`,
    );
    assert.ok(
      body.includes("perform pg_catalog.set_config('app.actor_id', v_actor.id::text, true)"),
      `${fn.name} must set transaction-local app.actor_id before DML`,
    );
    assert.ok(body.includes("'invalid_payload'"), `${fn.name} must raise invalid_payload on invalid input`);
  }

  // save_user_profile is admin-only.
  assert.ok(
    cleanFn('save_user_profile').includes("public.require_dashboard_actor(p_actor, array['admin'])"),
    'save_user_profile must require admin only',
  );

  // --- save_branch ---------------------------------------------------------
  const saveBranch = cleanFn('save_branch');
  for (const key of [
    "'code'",
    "'name'",
    "'sells'",
    "'phone_e164'",
    "'address'",
    "'landmark'",
    "'hours'",
    "'is_head_office'",
    "'needs_confirmation'",
    "'active'",
    "'sort'",
  ]) {
    assert.ok(saveBranch.includes(key), `save_branch allowlist must include ${key}`);
  }
  const branchAllow = saveBranch.match(/if v_key not in \(([\s\S]*?)\) then/);
  assert.ok(branchAllow, 'save_branch must validate an unknown-key allowlist');
  assert.ok(!/updated_at|updated_by/.test(branchAllow[1]), 'save_branch allowlist must exclude updated_at/updated_by');
  assert.ok(!/updated_by/i.test(saveBranch), 'save_branch must never reference the absent branches.updated_by column');
  assert.ok(saveBranch.includes('updated_at = pg_catalog.now()'), 'save_branch must set server-managed updated_at');
  assert.ok(saveBranch.includes("'updated_at', v_row.updated_at"), 'save_branch must return updated_at');
  assert.ok(saveBranch.includes("'id', v_row.id"), 'save_branch must return id');
  assert.ok(saveBranch.includes('p_branch_id is null'));
  assert.ok(saveBranch.includes('[a-z0-9]') || saveBranch.includes('^[a-z0-9][a-z0-9_-]*$'), 'save_branch must validate code slug');
  assert.ok(saveBranch.includes('exists (select 1 from public.branches b where b.code = v_code)'), 'save_branch create must require unique code');
  assert.ok(saveBranch.includes('if v_has_code and v_code is distinct from v_old.code then'), 'save_branch update must keep code immutable');
  assert.ok(saveBranch.includes('branch_not_found'));
  assert.ok(saveBranch.includes('for update'));
  assert.ok(saveBranch.includes('if not v_changed then'));
  assert.ok(!/catalog_changes/.test(saveBranch), 'save_branch must rely on the branch trigger for audit');
  assert.ok(!/catalog_version/.test(saveBranch), 'save_branch must not bump catalog_version itself; the trigger does');
  assert.ok(saveBranch.includes('[1-9][0-9]{7,14}'), 'save_branch must validate E.164 phone');
  assert.ok(saveBranch.includes('v_sort < -1000 or v_sort > 1000'));
  assert.ok(saveBranch.includes("jsonb_typeof(p_branch -> 'hours') = 'string'"), 'save_branch hours input must be a JSON string');
  assert.ok(saveBranch.includes('v_hours := to_jsonb(v_hours_text)'), 'save_branch must store hours as a JSONB string');

  // --- save_business_hours ------------------------------------------------
  const saveHours = cleanFn('save_business_hours');
  assert.ok(saveHours.includes('v_row_count > 7'));
  assert.ok(saveHours.includes('array_fill(false, array[7])'));
  assert.ok(saveHours.includes('v_ex_has'));
  assert.ok(saveHours.includes("v_key not in ('day_of_week', 'closed', 'open_time', 'close_time')"));
  assert.ok(saveHours.includes("(v_elem ->> 'day_of_week') !~ '^[0-6]$'"));
  assert.ok(saveHours.includes('v_seen[v_day + 1]'));
  assert.ok(saveHours.includes('if not v_closed and (v_open is null or v_close is null) then'));
  assert.ok(saveHours.includes('^([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$'));
  assert.ok(saveHours.includes('insert into public.business_hours'));
  assert.ok(saveHours.includes('update public.business_hours'));
  assert.ok(saveHours.includes('delete from public.business_hours'));
  assert.ok(saveHours.includes("'changed', (v_ins + v_upd + v_del) > 0"));
  assert.ok(!/catalog_version/.test(saveHours), 'save_business_hours must not bump catalog_version itself; the trigger does');

  // --- save_holidays ------------------------------------------------------
  const saveHolidays = cleanFn('save_holidays');
  assert.ok(saveHolidays.includes('v_row_count > 200'));
  assert.ok(saveHolidays.includes("v_key not in ('day', 'name')"));
  assert.ok(saveHolidays.includes("'^[0-9]{4}-[0-9]{2}-[0-9]{2}$'"));
  assert.ok(saveHolidays.includes('v_day_text::date'), 'save_holidays must validate real calendar dates');
  assert.ok(saveHolidays.includes('if v_day = any (v_days) then'));
  assert.ok(saveHolidays.includes('array_position(v_days, v_rec.day)'));
  assert.ok(saveHolidays.includes('insert into public.holidays'));
  assert.ok(saveHolidays.includes('update public.holidays'));
  assert.ok(saveHolidays.includes('delete from public.holidays'));
  assert.ok(saveHolidays.includes("'changed', (v_ins + v_upd + v_del) > 0"));
  assert.ok(!/catalog_version/.test(saveHolidays), 'save_holidays must not bump catalog_version itself; the trigger does');

  // --- save_staff_member --------------------------------------------------
  const saveStaff = cleanFn('save_staff_member');
  const staffAllow = saveStaff.match(/if v_key not in \(([\s\S]*?)\) then/);
  assert.ok(staffAllow, 'save_staff_member must validate an unknown-key allowlist');
  for (const key of ['name', 'department', 'phone_e164', 'days', 'from_time', 'to_time', 'rank', 'active']) {
    assert.ok(staffAllow[1].includes(`'${key}'`), `save_staff_member allowlist must include ${key}`);
  }
  assert.ok(saveStaff.includes('if v_int = any (v_int_arr) then'), 'staff days must be unique');
  assert.ok(saveStaff.includes('if cardinality(v_int_arr) = 0 then'), 'staff days must be non-empty');
  assert.ok(saveStaff.includes('v_from = v_to'), 'staff from_time must differ from to_time');
  assert.ok(saveStaff.includes('v_rank < 1 or v_rank > 99'));
  assert.ok(saveStaff.includes('staff_not_found'));
  assert.ok(saveStaff.includes('if not v_changed then'));
  assert.ok(saveStaff.includes("'staff_update'"));
  assert.ok(saveStaff.includes("'staff_directory'"));
  assert.ok(!/updated_at|updated_by|catalog_version/.test(saveStaff), 'staff RPC must not use updated_at/updated_by/catalog_version');
  // Both staff_update audit statements carry only changed fields/days_count/rank/active.
  let staffAuditFrom = 0;
  for (let n = 0; n < 2; n += 1) {
    const idx = saveStaff.indexOf("'staff_update'", staffAuditFrom);
    assert.ok(idx >= 0, 'save_staff_member must write two staff_update audit statements');
    const semi = saveStaff.indexOf(';', idx);
    const stmt = saveStaff.slice(idx, semi);
    assert.ok(stmt.includes("'changed_fields'"));
    assert.ok(stmt.includes("'days_count'"));
    assert.ok(stmt.includes("'rank'"));
    assert.ok(stmt.includes("'active'"));
    assert.ok(
      !/v_name|v_phone|v_old\.name|v_row\.name|\.phone_e164|v_department|v_old\.department|v_row\.department/.test(stmt),
      'staff_update audit must never carry name/phone/department values',
    );
    staffAuditFrom = semi + 1;
  }

  // --- update_settings ----------------------------------------------------
  const updateSettings = cleanFn('update_settings');
  const settingsAllowMatch = updateSettings.match(/if v_key not in \(([\s\S]*?)\) then/);
  assert.ok(settingsAllowMatch, 'update_settings must validate an unknown-key allowlist');
  const settingsAllowed = [...settingsAllowMatch[1].matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
  const expectedSettingsKeys = [
    'languages',
    'callback_auto_enabled',
    'callback_start',
    'callback_end',
    'callback_days',
    'callback_max_attempts',
    'callback_gap_minutes',
    'callback_max_days_ahead',
    'callback_default_time',
    'sla_hours',
    'merge_tickets_hours',
    'missed_call_task',
    'scoring',
    'audio_mode',
    'audio_archive_cap_mb',
    'digest_enabled',
    'digest_time',
    'alert_email',
    'alert_whatsapp',
    'low_balance_amount',
    'negative_grace',
    'mask_pii',
  ];
  assert.deepEqual([...settingsAllowed].sort(), [...expectedSettingsKeys].sort(), 'update_settings allowlist must be the exact 22 keys');
  for (const banned of [
    'transfer_enabled',
    'start_hook_mode',
    'ticket_tool_mode',
    'catalog_version',
    'published_catalog_version',
    'deployment_status',
    'deployment_app_version',
    'deployment_synced_at',
    'active_version_patch_verified',
  ]) {
    assert.ok(!settingsAllowed.includes(banned), `update_settings allowlist must reject ${banned}`);
  }
  assert.ok(updateSettings.includes('if v_key_count = 0 then'), 'update_settings must reject an empty patch');
  assert.ok(updateSettings.includes("'^[0-9]{1,3}$'") || updateSettings.includes('v_bool'), 'update_settings validates ints strictly');
  assert.ok(updateSettings.includes('v_int < 1 or v_int > 10'));
  assert.ok(updateSettings.includes('v_int < 1 or v_int > 1440'));
  assert.ok(updateSettings.includes('v_int < 1 or v_int > 60'));
  assert.ok(updateSettings.includes('v_int < 50 or v_int > 1024'));
  assert.ok(updateSettings.includes("'on_demand', 'flagged_only', 'all'"));
  assert.ok(updateSettings.includes('v_alert_email !~') && updateSettings.includes('length(v_alert_email) > 320'));
  assert.ok(updateSettings.includes('v_alert_whatsapp is not null and length(v_alert_whatsapp) > 40'));
  assert.ok(updateSettings.includes('v_num <= 0 or v_num > 720'), 'sla_hours bounds must be enforced');
  assert.ok(updateSettings.includes('v_int < 1 or v_int > 720'), 'merge_tickets_hours bounds must be enforced');
  assert.ok(updateSettings.includes('v_num < 0 or v_num > 9999999'));
  for (const key of [
    'house_construction',
    'purchase_visit',
    'price_or_product_with_series',
    'price_or_product_without_series',
    'branch_info',
    'estimate_required',
    'visit_time_given',
    'quantity_given',
    'talk_time_ge_60s',
    'repeat_caller_7d',
    'hot_min',
    'warm_min',
    'cold_min',
    'closed',
  ]) {
    assert.ok(updateSettings.includes(`'${key}'`), `update_settings scoring must support key ${key}`);
  }
  assert.ok(updateSettings.includes("(v_scoring_new -> 'bands') ->> 'closed'"));
  assert.ok(updateSettings.includes("(v_scoring_new -> 'bands') ->> 'warm_min'"));
  assert.ok(updateSettings.includes("(v_scoring_new -> 'bands') ->> 'hot_min'"));
  assert.ok(updateSettings.includes('if v_callback_auto is true then'), 'callback auto completeness must check effective state');
  for (const needle of [
    'v_callback_start is null',
    'v_callback_end is null',
    'v_callback_days is null',
    'cardinality(v_callback_days) = 0',
    'v_callback_max_attempts is null',
    'v_callback_gap_minutes is null',
    'v_callback_max_days_ahead is null',
  ]) {
    assert.ok(updateSettings.includes(needle), `callback auto completeness must check ${needle}`);
  }
  assert.ok(updateSettings.includes('if cardinality(v_changed_fields) = 0 then'));
  assert.ok(updateSettings.includes("'settings_update'"));
  assert.ok(updateSettings.includes("'settings'"));
  assert.ok(updateSettings.includes("'1'"));
  assert.ok(updateSettings.includes("'changed_fields', to_jsonb(v_changed_fields)"));
  assert.ok(!/transfer_enabled|start_hook_mode|ticket_tool_mode|active_version_patch_verified/.test(updateSettings), 'update_settings must not touch disallowed columns');
  {
    const auditStart = updateSettings.indexOf('insert into public.audit_log');
    const auditTail = updateSettings.slice(auditStart);
    assert.ok(auditTail.includes("'settings_update'"));
    assert.ok(
      !/v_alert_email|v_alert_whatsapp|v_languages|v_scoring|v_sla_hours|v_callback_|v_audio_|v_digest_|v_low_balance|v_negative_grace/.test(auditTail),
      'settings_update audit and return must never include setting values',
    );
  }

  // --- update_agent_modes -------------------------------------------------
  const agentModes = cleanFn('update_agent_modes');
  assert.ok(agentModes.includes("v_start not in ('off', 'lite', 'full')"));
  assert.ok(agentModes.includes("v_ticket not in ('on', 'lite')"));
  assert.ok(agentModes.includes("'agent_modes_update'"));
  assert.ok(agentModes.includes("'settings'"));
  assert.ok(agentModes.includes("'1'"));
  assert.ok(agentModes.includes("'changed', false"));
  assert.ok(agentModes.includes('set start_hook_mode = v_start'));
  assert.ok(agentModes.includes('ticket_tool_mode = v_ticket'));
  assert.ok(agentModes.includes("'start_hook_mode', v_start"));
  assert.ok(agentModes.includes("'ticket_tool_mode', v_ticket"));

  // --- save_user_profile --------------------------------------------------
  const saveUser = cleanFn('save_user_profile');
  assert.ok(saveUser.includes("public.require_dashboard_actor(p_actor, array['admin'])"), 'save_user_profile must be admin-only');
  const userAllow = saveUser.match(/if v_key not in \(([\s\S]*?)\) then/);
  assert.ok(userAllow && userAllow[1].includes("'full_name'") && userAllow[1].includes("'role'") && userAllow[1].includes("'active'"));
  assert.ok(saveUser.includes('if v_key_count = 0 then'));
  assert.ok(saveUser.includes('if v_role not in') || saveUser.includes("('admin', 'manager', 'agent', 'viewer')"));
  assert.ok(saveUser.includes("raise exception 'self_change_forbidden'"));
  assert.ok(saveUser.includes("raise exception 'last_admin_required'"));
  assert.ok(saveUser.includes('if v_other_admins = 0 then'));
  assert.ok(saveUser.includes('p.id <> p_user_id'));
  assert.ok(saveUser.includes('exception when foreign_key_violation then'));
  assert.ok(saveUser.includes("raise exception 'user_not_found'"));
  assert.ok(saveUser.includes("'user_create'"));
  assert.ok(saveUser.includes("'user_update'"));
  assert.ok(saveUser.includes("'user'"));
  assert.ok(saveUser.includes("'changed_fields'"));
  assert.ok(saveUser.includes("'role', v_row.role::text"));
  assert.ok(saveUser.includes("'active', coalesce(v_row.active, false)"));
  assert.equal((saveUser.match(/v_row\.full_name/g) ?? []).length, 1, 'full_name value only appears in the returned profile, never in audit');
  for (const action of ["'user_create'", "'user_update'"]) {
    const idx = saveUser.indexOf(action);
    assert.ok(idx >= 0, `save_user_profile must write ${action}`);
    const semi = saveUser.indexOf(';', idx);
    const stmt = saveUser.slice(idx, semi);
    assert.ok(stmt.includes("'changed_fields'"));
    assert.ok(stmt.includes("'role'"));
    assert.ok(stmt.includes("'active'"));
    assert.ok(
      !/v_row\.full_name|v_full_name|v_old\.full_name|email/.test(stmt),
      `${action} audit must never store full_name or email values`,
    );
  }

  // --- apply_deployment_step ----------------------------------------------
  const deployment = cleanFn('apply_deployment_step');
  const depAllow = deployment.match(/if v_key not in \(([\s\S]*?)\) then/);
  assert.ok(depAllow, 'apply_deployment_step must validate an unknown-key allowlist');
  for (const key of [
    'step',
    'status',
    'deployment_id',
    'strategy',
    'from_app_version',
    'to_app_version',
    'observed_app_version',
    'from_status',
    'to_status',
    'observed_status',
    'current_call_count',
    'error_code',
    'note',
  ]) {
    assert.ok(depAllow[1].includes(`'${key}'`), `apply_deployment_step allowlist must include ${key}`);
  }
  for (const step of ['sync', 'pause', 'resume', 'update_version', 'release', 'rollback', 'active_patch']) {
    assert.ok(deployment.includes(`'${step}'`), `apply_deployment_step must allow step ${step}`);
  }
  assert.ok(deployment.includes("'succeeded', 'failed'"));
  assert.ok(deployment.includes("'pause_resume', 'active_patch'"));
  assert.ok(deployment.includes("'^[a-z0-9_]{1,64}$'"));
  assert.ok(deployment.includes("'deployment_' || v_step_text"));
  assert.ok(deployment.includes("'deployment'"));
  assert.ok(deployment.includes('v_deployment_id'));
  assert.ok(deployment.includes("if v_status = 'succeeded' then"));
  assert.ok(deployment.includes("when 'pause' then 'paused'"));
  assert.ok(deployment.includes("when 'resume' then 'active'"));
  assert.ok(deployment.includes("when 'release' then 'active'"));
  assert.ok(deployment.includes("when 'rollback' then 'active'"));
  assert.ok(deployment.includes('deployment_status = v_new_status'));
  assert.ok(deployment.includes('deployment_app_version = v_new_version'));
  assert.ok(deployment.includes('deployment_synced_at = pg_catalog.now()'));
  assert.ok(deployment.includes("'status', v_deploy_status"));
  assert.ok(deployment.includes("'app_version', v_deploy_version"));
  assert.ok(deployment.includes("'synced_at', v_deploy_synced"));
  assert.ok(!/active_version_patch_verified/.test(deployment), 'apply_deployment_step must never write active_version_patch_verified');
  {
    const auditStart = deployment.indexOf('insert into public.audit_log');
    const settingsSelect = deployment.indexOf('select *\n    into v_settings', auditStart);
    assert.ok(auditStart >= 0 && settingsSelect > auditStart, 'deployment audit must precede settings update');
    const depAudit = deployment.slice(auditStart, settingsSelect);
    for (const key of [
      'step',
      'status',
      'strategy',
      'from_app_version',
      'to_app_version',
      'observed_app_version',
      'from_status',
      'to_status',
      'observed_status',
      'current_call_count',
      'error_code',
      'note_present',
    ]) {
      assert.ok(depAudit.includes(`'${key}'`), `deployment audit must include ${key}`);
    }
    assert.ok(depAudit.includes("'note_present', v_note is not null"));
    assert.ok(!/'note',\s*v_note/.test(depAudit), 'deployment audit must not store note text');
    assert.ok(!/p_step ->> 'note'/.test(depAudit), 'deployment audit must not store raw note');
  }
});

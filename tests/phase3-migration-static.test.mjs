// Zero-dependency static contract tests for the Phase 3 pipeline migrations
// (010_pipeline_schema_additions.sql, 011_apply_inbound_result.sql), the
// rolled-back verification SQL and the frozen Phase 1 migrations.
// Run with: node --test tests/phase3-migration-static.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const stripSqlComments = (sql) => sql.replace(/--.*$/gm, '');
const flatten = (sql) => sql.replace(/\s+/g, ' ').trim();

const frozenMigrations = [
  '001_extensions_and_types.sql',
  '002_core_identity.sql',
  '003_catalog_and_branches.sql',
  '004_operational_tables.sql',
  '005_idempotency_and_triggers.sql',
  '006_rls_and_grants.sql',
  '007_masked_views.sql',
  '008_seed.sql',
  '009_catalog_audit_triggers.sql',
].map((name) => ({ name, sql: read(`supabase/migrations/${name}`) }));

const migration010 = read('supabase/migrations/010_pipeline_schema_additions.sql');

test('migration 010 is a new re-runnable migration and leaves frozen migrations 001-009 untouched', () => {
  assert.ok(migration010.length > 0, '010_pipeline_schema_additions.sql must exist and be non-empty');
  assert.match(migration010, /Re-runnable/i, '010 must carry a re-runnable header note');
  assert.match(migration010, /Expected result:\s*"Success\. No rows returned"/i, '010 must state the expected result');

  for (const { name, sql } of frozenMigrations) {
    assert.ok(
      !/apply_inbound_result|score_history|review_flags/.test(sql),
      `frozen migration ${name} must not contain Phase 3 objects (001-009 stay untouched)`,
    );
  }

  const cleaned010 = stripSqlComments(migration010);
  assert.ok(
    !/^\s*(drop table|truncate|delete from)\s+/im.test(cleaned010),
    'migration 010 must not contain destructive top-level DDL/DML',
  );
  assert.ok(!/create table/i.test(cleaned010), 'migration 010 must not create tables (001-009 are frozen)');
});

test('migration 010 adds score_history and review_flags guarded columns and review/follow-up indexes', () => {
  const cleaned010 = stripSqlComments(migration010);
  const flat010 = flatten(cleaned010).toLowerCase();

  assert.match(
    cleaned010,
    /alter table public\.contacts add column if not exists score_history jsonb not null default '\[\]'::jsonb;/i,
    'contacts.score_history must be added with ADD COLUMN IF NOT EXISTS',
  );
  assert.match(
    cleaned010,
    /alter table public\.calls add column if not exists review_flags text\[\] not null default '\{\}';/i,
    'calls.review_flags must be added with ADD COLUMN IF NOT EXISTS',
  );

  assert.ok(
    flat010.includes(
      'create unique index if not exists one_followup_per_call_kind on public.followups (source_call_id, kind) where source_call_id is not null;',
    ),
    'one_followup_per_call_kind must be a partial unique index on followups (source_call_id, kind) WHERE source_call_id IS NOT NULL',
  );
  assert.ok(
    flat010.includes(
      'create index if not exists calls_review_flags_gin on public.calls using gin (review_flags);',
    ),
    'calls_review_flags_gin must be a GIN index on calls.review_flags',
  );
  assert.ok(
    flat010.includes(
      'create index if not exists calls_review_state_idx on public.calls (review_state);',
    ),
    'calls_review_state_idx must index calls.review_state',
  );
});

test('migration 010 re-creates both masked views with only appended columns and Phase 1 masking/grants preserved', () => {
  const cleaned010 = stripSqlComments(migration010);

  assert.match(cleaned010, /create or replace view public\.v_contacts_masked as/i);
  assert.match(cleaned010, /create or replace view public\.v_calls_masked as/i);
  assert.ok(
    !/security_invoker/i.test(cleaned010),
    '010 must keep the owner-privileged view design (no security_invoker clause)',
  );

  const contactsMatch = cleaned010.match(
    /create or replace view public\.v_contacts_masked as([\s\S]*?where public\.is_active_user\(\);)/i,
  );
  assert.ok(contactsMatch, 'v_contacts_masked definition must exist');
  const contactsView = contactsMatch[1];
  for (const needle of [
    'public.is_active_user()',
    "public.current_profile_role() = 'viewer'",
    'public.mask_phone_e164(c.phone_e164)',
    'public.mask_viewer_jsonb(c.custom)',
    'public.mask_viewer_jsonb(c.score_breakdown)',
    'public.mask_viewer_jsonb(c.score_history)',
  ]) {
    assert.ok(contactsView.includes(needle), `v_contacts_masked must preserve ${needle}`);
  }
  assert.ok(
    contactsView.indexOf('c.created_at') < contactsView.indexOf('score_history'),
    'score_history must be appended after created_at in v_contacts_masked',
  );
  assert.match(
    contactsView,
    /score_history\s+from public\.contacts c\s+where public\.is_active_user\(\);\s*$/i,
    'score_history must be the final column of v_contacts_masked',
  );

  const callsMatch = cleaned010.match(
    /create or replace view public\.v_calls_masked as([\s\S]*?where public\.is_active_user\(\);)/i,
  );
  assert.ok(callsMatch, 'v_calls_masked definition must exist');
  const callsView = callsMatch[1];
  for (const needle of [
    'public.is_active_user()',
    "public.current_profile_role() = 'viewer'",
    'public.mask_phone_e164(c.phone_e164)',
    'public.mask_phone_e164(c.dialed_number)',
    'public.mask_viewer_jsonb(c.variables)',
  ]) {
    assert.ok(callsView.includes(needle), `v_calls_masked must preserve ${needle}`);
  }
  assert.ok(
    callsView.indexOf('c.created_at') < callsView.indexOf('c.review_flags'),
    'review_flags must be appended after created_at in v_calls_masked',
  );
  assert.match(
    callsView,
    /c\.created_at,\s+c\.review_flags\s+from public\.calls c\s+where public\.is_active_user\(\);\s*$/i,
    'review_flags must be the final column of v_calls_masked',
  );

  // Grants re-asserted exactly as 006/007: revoke anon+authenticated first,
  // then grant SELECT to authenticated only.
  assert.match(
    cleaned010,
    /revoke all on table public\.v_contacts_masked from anon, authenticated;\s*grant select on table public\.v_contacts_masked to authenticated;/i,
  );
  assert.match(
    cleaned010,
    /revoke all on table public\.v_calls_masked from anon, authenticated;\s*grant select on table public\.v_calls_masked to authenticated;/i,
  );
  assert.ok(
    !/grant\s+(insert|update|delete|all)\b[^;]*\bon\s+table\s+public\.v_(contacts|calls)_masked/i.test(cleaned010),
    'masked views must grant SELECT only (no write privileges)',
  );
  assert.ok(
    !/grant\s+[^;]*\bon\s+table\s+public\.v_(contacts|calls)_masked\s+to\s+anon/i.test(cleaned010),
    'anon must hold no privilege on the re-created masked views',
  );
});

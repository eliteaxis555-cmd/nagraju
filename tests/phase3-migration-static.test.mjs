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
const migration011 = read('supabase/migrations/011_apply_inbound_result.sql');
const verificationSql = read('supabase/tests/phase3_verification.sql');

const functionBlock = (sql, name) => {
  const match = sql.match(new RegExp(`create or replace function public\\.${name}\\([\\s\\S]*?\\$\\$;`, 'i'));
  assert.ok(match, `function ${name} must exist`);
  return match[0];
};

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

test('migration 011 defines the service-role-only SECURITY DEFINER apply_inbound_result and helpers with pinned search_path', () => {
  assert.ok(migration011.length > 0, '011_apply_inbound_result.sql must exist and be non-empty');
  assert.match(migration011, /Re-runnable/i, '011 must carry a re-runnable header note');
  assert.match(migration011, /Expected result:\s*"Success\. No rows returned"/i, '011 must state the expected result');

  assert.match(
    migration011,
    /create or replace function public\.apply_inbound_result\(p_event_id bigint, p_result jsonb\)\s+returns jsonb\s+language plpgsql\s+security definer\s+set search_path = ''/i,
    'apply_inbound_result must be a SECURITY DEFINER plpgsql function with pinned empty search_path',
  );
  assert.match(
    migration011,
    /create or replace function public\.mark_webhook_event_failed\(p_event_id bigint, p_error text\)\s+returns integer\s+language plpgsql\s+security definer\s+set search_path = ''/i,
    'mark_webhook_event_failed must be SECURITY DEFINER plpgsql with pinned empty search_path',
  );
  assert.match(
    migration011,
    /create or replace function public\.mark_webhook_event_ignored\(p_event_id bigint, p_reason text\)\s+returns void\s+language plpgsql\s+security definer\s+set search_path = ''/i,
    'mark_webhook_event_ignored must be SECURITY DEFINER plpgsql with pinned empty search_path',
  );

  for (const [name, signature] of [
    ['apply_inbound_result', 'apply_inbound_result(bigint, jsonb)'],
    ['mark_webhook_event_failed', 'mark_webhook_event_failed(bigint, text)'],
    ['mark_webhook_event_ignored', 'mark_webhook_event_ignored(bigint, text)'],
  ]) {
    assert.ok(
      migration011.includes(
        `revoke all on function public.${signature} from public, anon, authenticated;`,
      ),
      `${name} must revoke execute from public/anon/authenticated`,
    );
    assert.ok(
      migration011.includes(
        `grant execute on function public.${signature} to service_role;`,
      ),
      `${name} must grant execute only to service_role`,
    );
  }

  const cleaned011 = stripSqlComments(migration011);
  assert.ok(
    !/grant\s+execute\b[^;]*\bto\b[^;]*\b(anon|authenticated)\b/i.test(cleaned011),
    '011 must never grant execute to anon or authenticated',
  );
  assert.ok(!/reset role|set role/i.test(cleaned011), '011 must not contain reset role / set role');
  assert.ok(
    !/\b(cost|margin|provider)\b/i.test(migration011),
    '011 must not mention cost, margin or provider anywhere (client rate only)',
  );
  assert.ok(
    !/\b(transfer_answered|human_override|starred_for_archive|audio_path|triggered_by|followup_id)\b/i.test(cleaned011),
    'call upsert must never touch transfer_answered, human_override, starred_for_archive, audio_path, triggered_by or followup_id',
  );
  assert.ok(
    !/^\s*(truncate|delete from public\.contacts)\b/im.test(cleaned011),
    '011 must not contain truncate or delete-from-contacts statements',
  );

  // Top-level statements outside the function bodies: only revoke/grant lines.
  const outsideBodies = cleaned011.replace(/create or replace function[\s\S]*?\$\$;/gi, '');
  for (const line of outsideBodies.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
    assert.match(
      line,
      /^(revoke all on function public\.(apply_inbound_result|mark_webhook_event_failed|mark_webhook_event_ignored)\([^)]+\) from public, anon, authenticated;|grant execute on function public\.(apply_inbound_result|mark_webhook_event_failed|mark_webhook_event_ignored)\([^)]+\) to service_role;)$/,
      `top-level statement outside function bodies must be an allowed revoke/grant line, got: ${line}`,
    );
  }
  assert.ok(
    !/^\s*(insert|update|create table)\b/im.test(outsideBodies),
    '011 must not contain top-level insert/update/create table statements',
  );

  // Every pipeline step and guard identifier must be present.
  for (const needle of [
    'webhook_event_not_found',
    'interaction_id_mismatch',
    'already_processed',
    'for update',
    'on conflict (interaction_id) do nothing',
    'on conflict (phone_e164) do nothing',
    'lower(btrim(',
    'do_not_call',
    "status = 'superseded'",
    "kind = 'missed_call'",
    'missed_call_task',
    'tool_requests',
    "response->>'ticket_id'",
    'one_ticket_per_call_type',
    'not exists (select 1 from public.tickets where source_call_id',
    'merge_tickets_hours',
    'repeat_call',
    'repeat_count',
    'reopened',
    'resolved_at = null',
    'sla_hours',
    "interval '1 hour'",
    'due_at',
    'wallet_entries',
    'call_id = v_call_id',
    "'usage'",
    'gst_amount',
    'score_locked',
    'score_history',
    'stale',
    'score_breakdown',
    'review_flags',
    'raw_out_of_enum',
    'archive_pending',
    "audio_mode = 'flagged_only'",
    "state = 'processed'",
    'processed_at = now()',
  ]) {
    assert.ok(migration011.includes(needle), `011 must contain the pipeline identifier: ${needle}`);
  }

  const applyBlock = functionBlock(migration011, 'apply_inbound_result');
  const flatApply = flatten(stripSqlComments(applyBlock)).toLowerCase();
  assert.ok(
    flatApply.includes(
      "insert into public.wallet_entries (kind, amount, gst_amount, reference, note, call_id, created_by) values ('usage', -1 * v_final_charge, 0, null, 'per-call charge', v_call_id, null);",
    ),
    'wallet usage insert must store the negative charge with gst_amount 0 and call_id = v_call_id',
  );
  assert.ok(
    flatApply.includes(
      "coalesce(v_priority, 'normal'::public.ticket_priority), 'open', v_summary, v_details, 'post_call', v_due_at",
    ),
    'post_call ticket creation must use the computed due_at (NULL unless sla_hours configures the priority)',
  );
  assert.ok(
    applyBlock.includes('insert into public.contacts (phone_e164, name)') &&
      applyBlock.includes('returning * into v_contact'),
    'withheld callers must insert a new anonymous contact per call',
  );
  assert.ok(
    applyBlock.includes('v_phone := nullif(btrim(coalesce(p_result->>\'phone_e164\',\'\')),\'\');') &&
      applyBlock.indexOf("v_phone := nullif") < applyBlock.indexOf("v_withheld := coalesce"),
    'v_phone must be assigned before v_withheld in the initialisation block',
  );
  assert.ok(
    applyBlock.indexOf("v_do_not_call := coalesce") < applyBlock.indexOf('-- (3) Contact counters') &&
      applyBlock.indexOf("v_visit_planned := coalesce") < applyBlock.indexOf('-- (3) Contact counters'),
    'v_do_not_call and v_visit_planned must be initialised before steps (3)/(6)/(7)/(8) consume them',
  );

  const failedBlock = functionBlock(migration011, 'mark_webhook_event_failed');
  assert.ok(failedBlock.includes("set state = 'failed'"), 'failed helper must set state failed');
  assert.ok(failedBlock.includes("'apply_failed'"), 'failed helper must default empty error text to apply_failed');
  assert.ok(failedBlock.includes('500'), 'failed helper must truncate error to 500 chars');
  assert.ok(failedBlock.includes('coalesce(tries, 0) + 1'), 'failed helper must increment tries');
  assert.ok(failedBlock.includes('returning tries into v_tries'), 'failed helper must return new tries');
  assert.ok(failedBlock.includes('v_tries int;'), 'failed helper must declare v_tries');

  const ignoredBlock = functionBlock(migration011, 'mark_webhook_event_ignored');
  assert.ok(ignoredBlock.includes("set state = 'ignored'"), 'ignored helper must set state ignored');
  assert.ok(ignoredBlock.includes('200'), 'ignored helper must truncate reason to 200 chars');
  assert.ok(ignoredBlock.includes('processed_at = now()'), 'ignored helper must set processed_at');
});

test('phase3 verification SQL is a single BEGIN...ROLLBACK non-migration with expected-output PASS proofs for all 13 sections', () => {
  assert.match(verificationSql, /not a migration/i, 'verification SQL must state it is NOT A MIGRATION');
  const sqlNoComments = stripSqlComments(verificationSql);
  const nonEmpty = sqlNoComments.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  assert.equal(nonEmpty[0], 'begin;', 'first SQL statement must be begin;');
  assert.equal(nonEmpty[nonEmpty.length - 1], 'rollback;', 'last SQL statement must be rollback;');
  assert.equal((sqlNoComments.match(/^\s*begin\s*;/gim) || []).length, 1, 'exactly one begin;');
  assert.equal((sqlNoComments.match(/^\s*rollback\s*;/gim) || []).length, 1, 'exactly one rollback;');
  assert.ok(
    !/^\s*(create|alter|drop|insert|update|delete)\s+/im.test(verificationSql),
    'verification SQL must not contain bare DDL/DML lines at line start (dynamic EXECUTE inside DO blocks only)',
  );
  assert.ok(
    !/^\s*(create|alter|drop|insert|update|delete)\s+/im.test(sqlNoComments),
    'verification SQL must not contain bare DDL/DML lines after comment stripping',
  );

  const expectedCount = (verificationSql.match(/--\s*Expected output:/gi) || []).length;
  assert.ok(expectedCount >= 13, `verification SQL must have an Expected output comment per section (got ${expectedCount})`);
  const passCount = (verificationSql.match(/raise notice 'PASS:/g) || []).length;
  assert.ok(passCount >= 40, `verification SQL must print PASS notices for every proof (got ${passCount})`);
  assert.ok(
    (verificationSql.match(/\bdo \$\$/gi) || []).length >= 13,
    'verification SQL must wrap synthetic writes and assertions in DO blocks',
  );
  for (let i = 1; i <= 13; i += 1) {
    assert.ok(
      new RegExp(`^-- ${i}\\. `, 'm').test(verificationSql),
      `verification SQL must contain section heading -- ${i}.`,
    );
  }

  for (const needle of [
    'apply_inbound_result',
    'score_history',
    'review_flags',
    'already_processed',
    'one_followup_per_call_kind',
    'archive_pending',
    'repeat_call',
    'reopen',
    'missed_call',
    'superseded',
    'do_not_call',
    'stale',
    'locked',
    'raw_out_of_enum',
    'has_function_privilege',
    'Expected output',
    'mark_webhook_event_failed',
    'mark_webhook_event_ignored',
  ]) {
    assert.ok(verificationSql.includes(needle), `verification SQL must prove ${needle}`);
  }
});

test('phase3 SQL and tests contain no secret-shaped literals', () => {
  const selfSource = read('tests/phase3-migration-static.test.mjs');
  const files = [
    ['010', migration010],
    ['011', migration011],
    ['verification SQL', verificationSql],
    ['static test', selfSource],
  ];
  for (const [name, text] of files) {
    assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(text), `${name} must not contain sk_ secret-shaped literals`);
    assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(text), `${name} must not contain whsec_ secret-shaped literals`);
    assert.ok(!/Bearer\s+[A-Za-z0-9._-]{10,}/.test(text), `${name} must not contain long bearer token literals`);
  }
});

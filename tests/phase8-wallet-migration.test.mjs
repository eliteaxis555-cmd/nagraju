// Zero-dependency static contract tests for Phase 8 migration 017 and the
// rolled-back wallet verification SQL (WALLET-01, WALLET-03, WALLET-04,
// UI-11, SEC-03, SEC-04, PRIV-04).
// Run with: node --test tests/phase8-wallet-migration.test.mjs
//
// No database, network, credentials or env-file reads are used; these tests
// read the SQL files and prove frozen-migration hygiene, re-runnable shape,
// SECURITY DEFINER/grant hardening, idempotency, audit allowlists, no provider
// cost/margin fields, no secret literals and synthetic rollback-only fixtures.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const stripSqlComments = (sql) => sql.replace(/--.*$/gm, '');
const migrationPath = 'supabase/migrations/017_phase8_wallet_billing.sql';
const verificationPath = 'supabase/tests/phase8_wallet_verification.sql';
const migration = read(migrationPath);
const verificationSql = read(verificationPath);
const cleaned = stripSqlComments(migration);
const verificationCleaned = stripSqlComments(verificationSql);
const migrationHeader = migration
  .slice(0, migration.indexOf('alter table public.wallet_entries'))
  .replace(/--\s?/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();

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
  '016_followups_callbacks_transfers.sql',
];

const phase8ObjectNames = [
  'wallet_summary',
  'wallet_topup',
  'idempotency_key',
  'wallet_entries_idempotency_key_unique',
  'wallet_entries_kind_created_idx',
];

function fnBody(sql, name) {
  const marker = `create or replace function public.${name}(`;
  const idx = sql.indexOf(marker);
  assert.ok(idx >= 0, `function ${name} must be declared in migration 017`);
  const tail = sql.slice(idx);
  const endIdx = tail.indexOf('\n$$;');
  return endIdx === -1 ? tail : tail.slice(0, endIdx + 4);
}

function hasPinnedFunction(name, paramsPattern) {
  const pattern = new RegExp(
    `create or replace function public\\.${name}\\(${paramsPattern}\\)\\s+returns\\s+jsonb\\s+language\\s+plpgsql(?:\\s+(?:stable|volatile|immutable))?\\s+security definer\\s+set search_path = ''`,
    'i',
  );
  return pattern.test(migration);
}

test('1. migration 017 is a new re-runnable file after frozen 001-016 and leaves them untouched', () => {
  assert.ok(existsSync(path.join(root, migrationPath)), '017 migration must exist');
  assert.ok(migration.length > 0);

  const files = readdirSync(path.join(root, 'supabase/migrations'));
  for (const name of frozenNames) {
    assert.ok(files.includes(name), `frozen migration ${name} must still exist`);
    const sql = read(`supabase/migrations/${name}`);
    for (const objectName of phase8ObjectNames) {
      const pattern = new RegExp(`\\b${objectName}\\b`);
      assert.ok(
        !pattern.test(sql),
        `frozen migration ${name} must not contain Phase 8 object ${objectName}`,
      );
    }
  }
  assert.ok(files.includes('017_phase8_wallet_billing.sql'));
  assert.ok(
    !files.includes('phase8_wallet_verification.sql'),
    'phase8_wallet_verification.sql must live under supabase/tests/, not supabase/migrations/',
  );
  assert.ok(
    existsSync(path.join(root, verificationPath)),
    'phase8_wallet_verification.sql must exist under supabase/tests/',
  );

  assert.match(migrationHeader, /Phase 8/i, '017 must state Phase 8');
  assert.match(migration, /paste order:\s*17/i, '017 must declare paste order 17');
  assert.match(
    migration,
    /after\s+016_followups_callbacks_transfers\.sql/i,
    '017 must state it runs after 016_followups_callbacks_transfers.sql',
  );
  assert.match(migrationHeader, /frozen 001-016/i, '017 must note frozen 001-016 unchanged');
  assert.match(
    migrationHeader,
    /no earlier migration is edited/i,
    '017 must state no earlier migration is edited',
  );
  assert.match(migration, /re-runnable/i, '017 must carry a re-runnable header note');
  assert.match(
    migration,
    /Expected result:\s*"Success\. No rows returned"/i,
    '017 must state the expected result',
  );
  assert.match(
    migrationHeader,
    /No new pg_cron schedules/i,
    '017 header must state no new pg_cron schedules',
  );
  assert.match(migrationHeader, /cron\.schedule/i, '017 header must state no cron.schedule statement');
  assert.match(
    migrationHeader,
    /No provider cost or margin/i,
    '017 header must state no provider cost or margin columns',
  );
  for (const req of ['WALLET-01', 'WALLET-03', 'WALLET-04', 'UI-11', 'SEC-03', 'SEC-04', 'PRIV-04']) {
    assert.ok(migration.includes(req), `017 header must map requirement ${req}`);
  }
});

test('2. migration 017 adds idempotency_key and both wallet ledger indexes', () => {
  assert.ok(
    cleaned.includes('alter table public.wallet_entries add column if not exists idempotency_key text;'),
  );
  assert.match(
    cleaned,
    /create unique index if not exists wallet_entries_idempotency_key_unique\s+on public\.wallet_entries \(idempotency_key\)\s+where idempotency_key is not null;/i,
  );
  assert.match(
    cleaned,
    /create index if not exists wallet_entries_kind_created_idx\s+on public\.wallet_entries \(kind, created_at desc\);/i,
  );
  assert.equal(
    (cleaned.match(/alter table public\.wallet_entries add column if not exists /g) ?? []).length,
    1,
    '017 adds exactly one wallet_entries column',
  );
  assert.ok(!/create\s+table/i.test(cleaned), '017 must not create new tables');
  assert.ok(!/drop\s+table/i.test(cleaned), '017 must not drop tables');
  assert.ok(!/truncate/i.test(cleaned), '017 must not truncate');
  assert.ok(!/create\s+extension/i.test(cleaned), '017 must not create extensions');
  assert.ok(!/alter\s+publication/i.test(cleaned), '017 must not alter Realtime publications');
  assert.ok(
    !/create\s+(or\s+replace\s+)?policy/i.test(cleaned) ||
      /create policy wallet_entries_select_ledger_roles on public\.wallet_entries/i.test(cleaned),
    '017 only creates the restrictive wallet_entries ledger policy',
  );
  assert.match(
    cleaned,
    /drop policy if exists wallet_entries_select_active on public\.wallet_entries;/i,
    '017 replaces the 006 wallet_entries policy',
  );
  assert.match(
    cleaned,
    /create policy wallet_entries_select_ledger_roles on public\.wallet_entries\s+for select to authenticated\s+using \(\s*public\.is_active_user\(\)\s+and public\.current_profile_role\(\) in \('admin', 'manager', 'viewer'\)\s*\);/i,
    '017 restricts wallet_entries SELECT to active admin/manager/viewer',
  );
  assert.match(
    cleaned,
    /create or replace view public\.v_wallet\s+with \(security_invoker = false\)\s+as\s+select coalesce\(sum\(w\.amount\), 0\) as balance\s+from public\.wallet_entries w\s+where public\.is_active_user\(\);/i,
    '017 keeps aggregate v_wallet readable by active roles via is_active_user()',
  );
  assert.ok(!/create\s+policy[^;]*\bwallet_entries\b[^;]*\bfor\s+(insert|update|delete|all)\b/i.test(cleaned));
  assert.ok(!/alter\s+table\s+public\.\w+\s+enable\s+row\s+level/i.test(cleaned));
  assert.ok(!/trigger/i.test(cleaned), '017 must not create triggers');
});

test('3. both wallet functions are SECURITY DEFINER with pinned empty search_path and service-role-only grants', () => {
  const declarations = migration.match(/create or replace function public\./gi) ?? [];
  assert.equal(declarations.length, 2, 'expected exactly two function declarations');
  assert.ok(hasPinnedFunction('wallet_summary', 'p_now timestamptz'));
  assert.ok(hasPinnedFunction('wallet_topup', 'p_actor uuid, p_payload jsonb'));

  assert.ok(
    migration.includes('revoke all on function public.wallet_summary(timestamptz) from public, anon, authenticated;'),
  );
  assert.ok(
    migration.includes('grant execute on function public.wallet_summary(timestamptz) to service_role;'),
  );
  assert.ok(
    migration.includes('revoke all on function public.wallet_topup(uuid, jsonb) from public, anon, authenticated;'),
  );
  assert.ok(
    migration.includes('grant execute on function public.wallet_topup(uuid, jsonb) to service_role;'),
  );
  assert.equal(
    (cleaned.match(/grant execute on function public\./g) ?? []).length,
    2,
    'only the two service-role functions receive execute grants',
  );
  assert.ok(
    !/grant\s+execute\b[^;]*\bto\b[^;]*\b(anon|authenticated|public)\b/i.test(cleaned),
    '017 must never grant execute to anon, authenticated or public',
  );
  assert.ok(
    !/grant\s+(insert|update|delete|all)[^;]*\bon\s+table\b/i.test(cleaned),
    '017 must not grant table writes',
  );
  assert.ok(
    !/revoke\s+all\s+on\s+table\b/i.test(cleaned.replace(/revoke all on table public\.v_wallet from public, anon, authenticated;/i, '')),
    '017 only revokes table privileges on the aggregate v_wallet view',
  );
  assert.ok(
    !/\bsecurity\s+invoker\s*=\s*true\b/i.test(cleaned),
    '017 must not create SECURITY INVOKER objects',
  );
  assert.ok(
    /revoke all on table public\.v_wallet from public, anon, authenticated;/i.test(cleaned) &&
      /grant select on table public\.v_wallet to authenticated;/i.test(cleaned),
    '017 reasserts v_wallet select-only authenticated grant',
  );
});

test('4. wallet_summary computes client-rate-only balance, 7-day IST average, days left and alert levels', () => {
  const body = fnBody(migration, 'wallet_summary');
  for (const needle of [
    "at time zone 'Asia/Kolkata'",
    'v_today',
    'v_window_start',
    'v_window_end',
    'public.wallet_entries',
    'public.rates',
    'public.settings',
    'coalesce(sum(w.amount), 0)',
    'v_rate.client_rate_per_min',
    'v_rate.increment_sec',
    'v_rate.effective_from',
    'rate_in_force',
    "kind = 'usage'",
    'abs(w.amount)',
    'window_days',
    'average_daily_usage',
    'days_of_credit_left',
    'low_balance_amount',
    'negative_grace',
    'reached_grace_limit',
    'low_credit_level',
    "'low'",
    "'one_day'",
    "'zero'",
    "'grace'",
    "'unset'",
    "'ok'",
    "'INR'",
  ]) {
    assert.ok(body.includes(needle), `wallet_summary must include ${needle}`);
  }
  assert.match(body, /v_balance <= 0/i);
  assert.match(body, /v_balance <= \(-1 \* v_grace\)/i);
  assert.match(body, /v_days <= 1/i);
  assert.ok(body.includes('7.0'), 'wallet_summary divides the usage window by seven days');
  for (const forbidden of ['insert into', 'update public', 'delete from', 'provider', 'cost', 'margin', 'cron', 'execute ']) {
    assert.ok(!body.toLowerCase().includes(forbidden), `wallet_summary must not contain ${forbidden}`);
  }
  // All table references inside the function are schema-qualified.
  assert.ok(!/(?<!public\.)\bwallet_entries\b/.test(body.replace(/public\.wallet_entries/g, '')), 'wallet_entries must be schema-qualified');
  assert.ok(!/(?<!public\.)\brates\b/.test(body.replace(/public\.rates/g, '')), 'rates must be schema-qualified');
  assert.ok(!/(?<!public\.)\bsettings\b/.test(body.replace(/public\.settings/g, '')), 'settings must be schema-qualified');
});

test('5. wallet_topup is admin-only, strictly validated, idempotent, append-only and audits without PII', () => {
  const body = fnBody(migration, 'wallet_topup');
  for (const needle of [
    "public.require_dashboard_actor(p_actor, array['admin'])",
    "'amount'",
    "'gst_amount'",
    "'reference'",
    "'note'",
    "'idempotency_key'",
    "invalid_payload",
    "invalid_amount",
    "invalid_reference",
    "'NaN'::numeric",
    "'Infinity'::numeric",
    "'-Infinity'::numeric",
    '9999999',
    'round(v_raw_amount, 2)',
    'round(v_raw_gst, 2)',
    'char_length(v_reference) < 1',
    'char_length(v_reference) > 120',
    'char_length(v_note) > 500',
    'char_length(v_idempotency_key) < 8',
    'char_length(v_idempotency_key) > 100',
    "^[A-Za-z0-9._:-]+$",
    'when unique_violation then',
    'insert into public.wallet_entries',
    "'topup'",
    'null,',
    'v_actor.id',
    'idempotency_key',
    'select round(coalesce(sum(w.amount), 0), 2)',
    'insert into public.audit_log',
    "'wallet_topup'",
    "'wallet_entry'",
    'v_entry_id::text',
    "'reference_present'",
    "'has_note'",
    "'idempotency_key_present'",
    "'balance_after'",
    "'recorded_at'",
    "'entry_id'",
    'balance_after',
  ]) {
    assert.ok(body.includes(needle), `wallet_topup must include ${needle}`);
  }

  assert.ok(!/update\s+public\.wallet_entries/i.test(body), 'wallet_topup must not update ledger rows');
  assert.ok(!/delete\s+from\s+public\.wallet_entries/i.test(body), 'wallet_topup must not delete ledger rows');
  assert.ok(!/execute\s+/i.test(body), 'wallet_topup uses no dynamic SQL');
  for (const forbidden of ['provider', 'cost', 'margin', 'cron', 'create table', 'drop ']) {
    assert.ok(!body.toLowerCase().includes(forbidden), `wallet_topup must not contain ${forbidden}`);
  }

  // The audit after payload never carries reference or note text.
  const auditIdx = body.indexOf('insert into public.audit_log');
  assert.ok(auditIdx >= 0);
  const auditBlock = body.slice(auditIdx, body.indexOf('return jsonb_build_object', auditIdx));
  assert.ok(!/v_reference/.test(auditBlock), 'audit payload must not include reference text');
  assert.ok(!/'reference'\s*,\s*v_reference/.test(auditBlock), 'audit payload must not store reference text');
  assert.ok(!/'note'\s*,\s*v_note/.test(auditBlock), 'audit payload must not store note text');
  assert.ok(!/'reference'\s*,/.test(auditBlock), 'audit payload must not have data reference field');
  assert.ok(!/'note'\s*,/.test(auditBlock), 'audit payload must not have data note field');
  assert.ok(auditBlock.includes("'has_note', v_note is not null"));
});

test('6. migration 017 SQL body has no forbidden schema, scheduling, provider, secret or env tokens', () => {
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
    assert.ok(!pattern.test(cleaned), `migration 017 SQL body must not contain forbidden token: ${label}`);
  }

  for (const [name, text] of [
    ['017', migration],
    ['static test', read('tests/phase8-wallet-migration.test.mjs')],
  ]) {
    assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(text), `${name} must not contain sk_ literals`);
    assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(text), `${name} must not contain whsec_ literals`);
    assert.ok(!/Bearer\s+[A-Za-z0-9._-]{10,}/.test(text), `${name} must not contain bearer token literals`);
  }
  assert.ok(!migration.includes('.env.local'), '017 must not reference env files');
  assert.ok(
    !migration.includes('SUPABASE_SERVICE_ROLE_KEY'),
    '017 must not reference service-role env names',
  );
});

test('7. verification SQL is rollback-only, DO-block wrapped and synthetic-only', () => {
  assert.match(verificationSql, /NOT A MIGRATION/i);
  assert.match(verificationSql, /017_phase8_wallet_billing\.sql/i);
  assert.match(verificationSql, /ROLLBACK/i);
  assert.ok(verificationSql.includes('Synthetic'), 'verification SQL fixture labels must be synthetic');
  assert.ok(verificationSql.includes('Synthetic REF-001'), 'verification SQL uses synthetic references');
  assert.ok(verificationSql.includes('Synthetic top-up note'), 'verification SQL uses synthetic notes');

  const nonEmpty = verificationCleaned
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  assert.equal(nonEmpty[0], 'begin;', 'first SQL statement must be begin;');
  assert.equal(nonEmpty[nonEmpty.length - 1], 'rollback;', 'last SQL statement must be rollback;');
  assert.equal((verificationCleaned.match(/^\s*begin\s*;/gim) ?? []).length, 1, 'exactly one begin;');
  assert.equal((verificationCleaned.match(/^\s*rollback\s*;/gim) ?? []).length, 1, 'exactly one rollback;');
  assert.ok(!/^\s*commit\s*;/im.test(verificationCleaned), 'verification SQL must never commit');

  assert.ok(verificationSql.includes('+9190000000'), 'must use synthetic +9190000000xx phones');
  const phones = verificationSql.match(/\+[1-9][0-9]{7,14}/g) ?? [];
  assert.ok(phones.length > 0);
  for (const phone of phones) {
    assert.ok(
      phone.startsWith('+9190000000'),
      `verification SQL phone literal must be synthetic +9190000000xx, got ${phone}`,
    );
  }

  const uuids =
    verificationSql.match(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi) ?? [];
  assert.ok(uuids.length > 0, 'verification SQL must use fixed synthetic UUIDs');
  for (const uuid of uuids) {
    assert.ok(
      uuid.toLowerCase().startsWith('00000000-0000-4000-8000-0000000008'),
      `verification SQL UUID literal must be a synthetic 8xx fixture, got ${uuid}`,
    );
  }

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
  assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(verificationSql), 'verification SQL must not contain whsec_ literals');
  assert.ok(
    !/Bearer\s+[A-Za-z0-9._-]{10,}/.test(verificationSql),
    'verification SQL must not contain bearer token literals',
  );

  const passCount = (verificationSql.match(/raise notice 'PASS:/g) || []).length;
  assert.ok(passCount >= 25, `expected many PASS notices, got ${passCount}`);
  assert.ok(
    (verificationCleaned.match(/\bdo \$\$/gi) || []).length >= 10,
    'expected at least ten DO blocks covering every verification section',
  );
  assert.ok(
    (verificationSql.match(/--\s*Expected output:/gi) || []).length >= 10,
    'expected an Expected output comment per section',
  );
});

test('8. verification SQL has zero bare DDL/DML lines outside DO blocks', () => {
  const lines = verificationCleaned.split(/\r?\n/);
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

test('9. verification SQL proves wallet functions, grants, indexes, alert levels, validation, idempotency, audit and PII rules', () => {
  for (const needle of [
    'public.wallet_summary(',
    'public.wallet_topup(',
    'wallet_entries_idempotency_key_unique',
    'wallet_entries_kind_created_idx',
    'idempotency_key',
    'has_function_privilege',
    'service_role',
    'anon',
    'authenticated',
    'SECURITY DEFINER',
    'search_path',
    'invalid_amount',
    'invalid_reference',
    'invalid_payload',
    'forbidden_actor',
    'duplicate idempotency_key returns the existing entry with one ledger row',
    'wallet_summary',
    'wallet_topup',
    "'wallet_topup'",
    'wallet_entries',
    'topup',
    'call_id',
    'created_by',
    'reference_present',
    'has_note',
    'idempotency_key_present',
    'balance_after',
    'idem-p8-0001',
    'low_credit_level',
    'negative_grace',
    'reached_grace_limit',
    'average_daily_usage',
    'days_of_credit_left',
    "'low'",
    "'one_day'",
    "'zero'",
    "'grace'",
    "'unset'",
    "'ok'",
    'duplicate idempotency_key',
    'negative balance',
    'provider cost or margin columns',
    'audit rows contain no reference, note, phone or email PII',
  ]) {
    assert.ok(verificationSql.includes(needle), `verification SQL must prove: ${needle}`);
  }
  assert.ok(
    verificationSql.includes('null::jsonb'),
    'verification SQL must test non-object/null wallet_topup payload rejection',
  );
  assert.ok(
    verificationSql.includes("when others then"),
    'verification SQL must catch expected SQL exceptions',
  );
  assert.ok(
    verificationSql.includes('PASS: all Phase 8 wallet verification writes stayed inside the single transaction; the final ROLLBACK leaves no synthetic rows behind'),
  );
});

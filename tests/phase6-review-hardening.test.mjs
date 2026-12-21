// Zero-dependency static contract tests for the Phase 6 post-review security
// hardening migration 015_security_hardening.sql, its rolled-back verification
// SQL and the 06-R-10 cleanup SQL staff audit deletion.
// Run with: node --test tests/phase6-review-hardening.test.mjs
//
// No database, network, credentials or env-file reads are used; these tests
// only read SQL files from disk and prove structure, revoked write grants,
// preserved SELECT, rollback-only verification shape, frozen-migration
// ordering and marker-scoped cleanup.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const stripSqlComments = (sql) => sql.replace(/--.*$/gm, '');

const MIGRATION_015 = 'supabase/migrations/015_security_hardening.sql';
const VERIFICATION = 'supabase/tests/phase6_review_hardening.sql';
const CLEANUP = 'supabase/tests/phase6_browser_cleanup.sql';
const VERIFICATION_015 = 'supabase/tests/phase6_verification.sql';

const HARDENED_TABLES = [
  'profiles',
  'settings',
  'catalog_items',
  'branches',
  'business_hours',
  'holidays',
  'staff_directory',
  'agents',
  'agent_versions',
];

const FROZEN_NAMES = [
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
];

const migration015Raw = read(MIGRATION_015);
const migration015 = stripSqlComments(migration015Raw);
const verificationRaw = read(VERIFICATION);
const verification = stripSqlComments(verificationRaw);
const cleanupRaw = read(CLEANUP);
const cleanupSql = stripSqlComments(cleanupRaw);

// Same shape as the Phase 6 migration-static test: no top-level SQL lines
// other than begin; / do $$ ... $$; / rollback;.
function findTopLevelSqlLines(sql) {
  const lines = stripSqlComments(sql).split(/\r?\n/);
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
  return { offenders, unclosedDoBlock: inDo };
}

test('1. migration 015 exists with hardening header, exact nine revokes and no restoring writes/DDL/scheduling', () => {
  assert.ok(existsSync(path.join(root, MIGRATION_015)), '015_security_hardening.sql must exist');
  assert.ok(migration015Raw.length > 0, '015_security_hardening.sql must be non-empty');

  // Header contract.
  assert.match(migration015Raw, /Phase 6/i, 'header must mention Phase 6');
  assert.match(migration015Raw, /security hardening/i, 'header must describe security hardening');
  assert.match(migration015Raw, /06-R-01/, 'header must reference finding 06-R-01');
  assert.match(migration015Raw, /06-R-05/, 'header must reference finding 06-R-05');
  assert.match(migration015Raw, /Paste order:\s*15/i, 'header must declare paste order 15');
  assert.match(migration015Raw, /014_editors_knowledge_release\.sql/i, 'header must state it runs after 014');
  assert.match(
    migration015Raw,
    /Expected result:\s*"Success\. No rows returned"/i,
    'header must state the expected result',
  );
  assert.match(migration015Raw, /re-runnable/i, 'header must note re-runnability');
  assert.match(migration015Raw, /idempotent/i, 'header must note idempotent revokes');
  assert.match(migration015Raw, /frozen 006/i, 'header must explain the frozen 006 exposure');
  assert.match(migration015Raw, /service[- ]role/i, 'header must explain service-role write ownership');
  assert.match(migration015Raw, /SECURITY DEFINER/i, 'header must explain SECURITY DEFINER RPC writes');
  assert.match(migration015Raw, /001-014/, 'header must note migrations 001-014 stay untouched');
  assert.match(
    migration015Raw,
    /no new tables, functions, triggers/i,
    'header must state no new tables/functions/triggers',
  );
  assert.match(migration015Raw, /phase 7 migration \(016\)|migration \(016\)/i, 'header must defer settings column grants to 016');
  assert.match(migration015Raw, /does not do that|not do that/i, 'header must say settings table SELECT is unchanged here');

  // Exact nine revoke statements; write privileges removed from all three roles.
  for (const table of HARDENED_TABLES) {
    const statement = `revoke insert, update, delete on table public.${table} from public, anon, authenticated;`;
    assert.ok(
      migration015.includes(statement),
      `migration 015 must include exact revoke for public.${table}`,
    );
  }
  const revokeStatements = migration015.match(/^\s*revoke\b[^;]*;/gim) ?? [];
  assert.equal(revokeStatements.length, 9, `expected exactly 9 revoke statements, got ${revokeStatements.length}`);
  assert.equal(
    (migration015.match(/^\s*grant\b/gim) ?? []).length,
    0,
    'migration 015 must contain no GRANT statements at all',
  );
  assert.ok(
    !/\bgrant\b[^;]*\b(insert|update|delete)\b/i.test(migration015Raw),
    'migration 015 must not contain a grant restoring insert/update/delete',
  );

  // No schema/scheduling/DML mutations in migration 015.
  for (const [label, pattern] of [
    ['create table', /\bcreate\s+table\b/i],
    ['alter table', /\balter\s+table\b/i],
    ['drop', /\bdrop\b/i],
    ['truncate', /\btruncate\b/i],
    ['create function', /\bcreate\s+(or\s+replace\s+)?function\b/i],
    ['create trigger', /\bcreate\s+trigger\b/i],
    ['create policy', /\bcreate\s+policy\b/i],
    ['insert', /\binsert\s+into\b/i],
    ['update public.', /\bupdate\s+public\./i],
    ['delete from', /\bdelete\s+from\b/i],
    ['cron.schedule', /cron\.schedule/i],
    ['cron.job', /cron\.job/i],
    ['TODO', /\bTODO\b/],
    ['TBD', /\bTBD\b/],
  ]) {
    assert.ok(!pattern.test(migration015), `migration 015 body must not contain forbidden token: ${label}`);
  }
  for (const [label, pattern] of [
    ['create table', /\bcreate\s+table\b/i],
    ['alter table', /\balter\s+table\b/i],
    ['drop', /\bdrop\b/i],
    ['cron.schedule', /cron\.schedule/i],
  ]) {
    assert.ok(!pattern.test(migration015Raw), `migration 015 file must not contain forbidden token: ${label}`);
  }

  // No secret-shaped literals, env reads or PII.
  assert.ok(!migration015Raw.includes('.env.local'), '015 must not reference env files');
  assert.ok(!migration015Raw.includes('SUPABASE_SERVICE_ROLE_KEY'), '015 must not reference service-role env names');
  assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(migration015Raw), '015 must not contain sk_ literals');
  assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(migration015Raw), '015 must not contain whsec_ literals');
  assert.ok(!/Bearer\s+[A-Za-z0-9._-]{10,}/.test(migration015Raw), '015 must not contain bearer token literals');
  assert.ok(!/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.test(migration015Raw), '015 must not contain email PII');
  assert.ok(!/\+[1-9][0-9]{7,14}/.test(migration015Raw), '015 must not contain phone PII');
});

test('2. verification SQL is rollback-only, DO-block wrapped, checks all nine tables/privileges and prints PASS notices', () => {
  assert.match(verificationRaw, /NOT A MIGRATION/i, 'verification SQL must say NOT A MIGRATION');
  assert.match(verificationRaw, /015_security_hardening\.sql/i, 'verification SQL must name migration 015');
  assert.match(verificationRaw, /06-R-01/, 'verification SQL must reference 06-R-01');
  assert.match(verificationRaw, /06-R-05/, 'verification SQL must reference 06-R-05');

  const nonEmpty = verification.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  assert.equal(nonEmpty[0], 'begin;', 'first SQL statement must be begin;');
  assert.equal(nonEmpty[nonEmpty.length - 1], 'rollback;', 'last SQL statement must be rollback;');
  assert.equal((verification.match(/^\s*begin\s*;/gim) ?? []).length, 1, 'exactly one begin;');
  assert.equal((verification.match(/^\s*rollback\s*;/gim) ?? []).length, 1, 'exactly one rollback;');
  assert.ok((verification.match(/^\s*do\s+\$\$/gim) ?? []).length >= 4, 'verification must use DO blocks');
  assert.ok(!/^\s*commit\s*;/gim.test(verification), 'verification SQL must never commit');

  const { offenders, unclosedDoBlock } = findTopLevelSqlLines(verificationRaw);
  assert.equal(unclosedDoBlock, false, 'every DO block must be closed with end $$;');
  assert.deepEqual(offenders, [], `unexpected top-level SQL lines: ${JSON.stringify(offenders)}`);

  assert.ok((verification.match(/has_table_privilege\(/g) ?? []).length >= 8, 'must use has_table_privilege assertions');
  for (const table of HARDENED_TABLES) {
    assert.ok(
      verification.includes(`'${table}'`),
      `verification must check hardened table ${table}`,
    );
  }
  for (const privilege of ['INSERT', 'UPDATE', 'DELETE', 'SELECT']) {
    assert.ok(
      verification.includes(`'${privilege}'`),
      `verification must assert privilege ${privilege}`,
    );
  }
  assert.ok(
    verification.includes("has_table_privilege('authenticated', 'public.profiles', 'UPDATE')"),
    'verification must assert profiles direct UPDATE denied for authenticated',
  );
  assert.ok(
    verification.includes("has_table_privilege('anon', 'public.' || v_table, 'SELECT')"),
    'verification must assert anon denied across the hardened tables',
  );
  assert.ok(
    verification.includes("has_table_privilege('authenticated', 'public.' || v_table, 'SELECT')"),
    'verification must assert authenticated SELECT preserved',
  );

  // Existing guard trigger/function and knowledge_publications boundary checks.
  assert.ok(
    verification.includes("to_regprocedure('public.guard_profiles_privileged_columns()')"),
    'verification must assert the guard function still exists',
  );
  assert.ok(
    verification.includes('profiles_guard_privileged_columns'),
    'verification must assert the profiles guard trigger still exists',
  );
  assert.ok(
    verification.includes("has_table_privilege('authenticated', 'public.knowledge_publications', 'INSERT')"),
    'verification must assert knowledge_publications has no authenticated write grant',
  );
  assert.ok(
    verification.includes("'knowledge_publications:knowledge_publications_select_managers'"),
    'verification must assert the knowledge_publications select policy still exists',
  );

  // PASS notice labels.
  const passNotices = verificationRaw.match(/raise notice 'PASS:/g) ?? [];
  assert.ok(passNotices.length >= 8, `expected clear PASS notices, got ${passNotices.length}`);
  for (const label of [
    'PASS: profiles direct INSERT/UPDATE/DELETE denied for authenticated (06-R-01 closed)',
    'PASS: settings/catalog_items/branches/business_hours/holidays/staff_directory/agents/agent_versions direct INSERT/UPDATE/DELETE denied for authenticated (06-R-05 closed)',
    'profiles SELECT preserved for authenticated',
    'settings SELECT preserved for authenticated',
    'anon SELECT/INSERT/UPDATE/DELETE denied on all nine hardening tables',
    'profiles guard function and profiles_guard_privileged_columns trigger still exist',
    'all 006/014 RLS policies still exist',
    'knowledge_publications remains SELECT-only for authenticated and denied to anon',
  ]) {
    assert.ok(verificationRaw.includes(label), `verification PASS notice must include: ${label}`);
  }

  // Read-only verification must not run DDL/DML, cron scheduling or leak PII.
  for (const [label, pattern] of [
    ['insert into', /\binsert\s+into\b/i],
    ['update public.', /\bupdate\s+public\./i],
    ['delete from', /\bdelete\s+from\b/i],
    ['create ', /\bcreate\s+(table|function|trigger|policy|extension)\b/i],
    ['alter table', /\balter\s+table\b/i],
    ['drop', /\bdrop\b/i],
    ['grant', /\bgrant\b/i],
    ['revoke', /\brevoke\b/i],
    ['truncate', /\btruncate\b/i],
    ['cron.schedule', /cron\.schedule/i],
    ['TODO', /\bTODO\b/],
    ['TBD', /\bTBD\b/],
  ]) {
    assert.ok(!pattern.test(verification), `verification SQL must not contain: ${label}`);
  }
  assert.ok(!verificationRaw.includes('.env.local'), 'verification SQL must not reference env files');
  assert.ok(!verificationRaw.includes('SUPABASE_SERVICE_ROLE_KEY'), 'verification SQL must not reference service-role env names');
  assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(verificationRaw), 'verification SQL must not contain sk_ literals');
  assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(verificationRaw), 'verification SQL must not contain whsec_ literals');
  assert.ok(!/Bearer\s+[A-Za-z0-9._-]{10,}/.test(verificationRaw), 'verification SQL must not contain bearer token literals');
  assert.ok(!/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.test(verificationRaw), 'verification SQL must not contain email PII');
  assert.ok(!/\+[1-9][0-9]{7,14}/.test(verificationRaw), 'verification SQL must not contain phone PII');
  // Synthetic UUIDs are not needed by this read-only check.
  assert.ok(
    !/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i.test(verificationRaw),
    'verification SQL should not need UUID fixture literals',
  );
});

test('3. frozen migrations 001-014 exist in order and do not reference or mutate migration 015', () => {
  const migrationFiles = readdirSync(path.join(root, 'supabase/migrations')).filter((name) =>
    /^\d{3}_.*\.sql$/i.test(name),
  );
  const sorted = [...migrationFiles].sort();

  let previousIndex = -1;
  for (const name of FROZEN_NAMES) {
    assert.ok(sorted.includes(name), `frozen migration ${name} must still exist`);
    const index = sorted.indexOf(name);
    assert.ok(index > previousIndex, `frozen migration ${name} must be in ascending order`);
    previousIndex = index;

    const sql = read(`supabase/migrations/${name}`);
    assert.ok(sql.length > 0, `${name} must be non-empty`);
    assert.ok(
      !sql.includes('015_security_hardening'),
      `frozen migration ${name} must not reference 015_security_hardening`,
    );
    assert.ok(
      !sql.includes('revoke insert, update, delete on table public.profiles from public, anon, authenticated;'),
      `frozen migration ${name} must not contain the 015 profiles revoke`,
    );
  }

  assert.ok(
    sorted.includes('015_security_hardening.sql'),
    '015_security_hardening.sql must exist in supabase/migrations',
  );
  const index014 = sorted.indexOf('014_editors_knowledge_release.sql');
  const index015 = sorted.indexOf('015_security_hardening.sql');
  assert.ok(index015 > index014, '015_security_hardening.sql must sort after 014_editors_knowledge_release.sql');
  assert.ok(
    sorted.indexOf('015_security_hardening.sql') === sorted.indexOf('015_security_hardening.sql'),
    '015_security_hardening.sql must be present once',
  );
  assert.equal(
    migrationFiles.filter((name) => name === '015_security_hardening.sql').length,
    1,
    'exactly one 015_security_hardening.sql file exists',
  );
  assert.ok(
    existsSync(path.join(root, VERIFICATION_015)),
    'existing phase6_verification.sql must remain present',
  );
});

test('4. cleanup SQL removes fixture-keyed staff_update audit rows, marker-scoped, without touching settings/profiles/auth', () => {
  const staffIdA = '00000000-0000-4000-8000-000000000611';
  const staffIdB = '00000000-0000-4000-8000-000000000612';

  const auditDeleteMatches = cleanupSql.match(/delete\s+from\s+public\.audit_log[\s\S]*?;/gi) ?? [];
  assert.equal(auditDeleteMatches.length, 1, 'cleanup must contain exactly one audit_log delete statement');
  const auditDelete = auditDeleteMatches[0];

  assert.ok(auditDelete.includes("entity = 'staff_directory'"), 'audit_log delete must be scoped to staff_directory entity');
  assert.ok(
    auditDelete.includes(`entity_id in ('${staffIdA}', '${staffIdB}')`),
    'audit_log delete must be scoped to the two fixture staff ids',
  );
  assert.ok(
    /entity\s*=\s*'staff_directory'\s+and\s+entity_id\s+in\s*\('00000000-0000-4000-8000-000000000611',\s*'00000000-0000-4000-8000-000000000612'\)/i.test(
      auditDelete,
    ),
    'staff audit cleanup predicate must be entity + fixture-id conjunction',
  );
  assert.ok(/\bwhere\b/i.test(auditDelete), 'audit_log delete must have a WHERE clause');

  // Still an audit-only DELETE: no settings/profiles/auth deletes anywhere.
  const allDeletes = cleanupSql.match(/delete\s+from\s+[\s\S]*?;/gi) ?? [];
  assert.equal(allDeletes.length, 7, `expected 7 cleanup delete statements, got ${allDeletes.length}`);
  assert.doesNotMatch(
    cleanupSql,
    /\bdelete\s+from\s+(?:auth\.|public\.(?:settings|profiles))\b/i,
    'cleanup must never delete settings/profiles/auth rows',
  );
  assert.doesNotMatch(
    cleanupSql,
    /\b(?:update\s+public\.|insert\s+into)\b/i,
    'cleanup must not update or insert rows',
  );

  // Comment hygiene: documents fixture-keyed staff_update cleanup.
  assert.match(cleanupRaw, /staff_update/i, 'cleanup comments must note staff_update audit cleanup');
  assert.match(cleanupRaw, /fixture-keyed/i, 'cleanup comments must note fixture-keyed staff audit rows');
  for (const id of [staffIdA, staffIdB]) {
    assert.ok(cleanupRaw.includes(id), `cleanup comments/predicate must name fixture staff id ${id}`);
  }
});

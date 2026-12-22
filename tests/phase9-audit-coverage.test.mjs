// Zero-dependency static tests for Phase 9 Plan 02 SEC-04 audit coverage:
// migration 024 PII-free wallet-entry and backup-export audit triggers,
// rolled-back synthetic verification SQL, and the SEC-04 producer map across
// existing migrations and Edge Function routes.
// Run with: node --test tests/phase9-audit-coverage.test.mjs
//
// No database, network, credentials or env-file reads. Static contract tests
// read local SQL/TS files only; fixture values are synthetic.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const stripSqlComments = (sql) => sql.replace(/--.*$/gm, '');

const MIGRATION_PATH = 'supabase/migrations/024_phase9_audit_hardening.sql';
const VERIFICATION_PATH = 'supabase/tests/phase9_audit_coverage_verification.sql';
const PLAN_PATH = '.planning/phases/09-hardening-launch-acceptance-go-live/09-02-PLAN.md';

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
  '017_phase8_wallet_billing.sql',
  '018_phase8_jobs_alerts.sql',
  '019_phase8_reports.sql',
  '020_phase8_pipeline_jobs.sql',
  '021_phase8_guard_jobs.sql',
  '022_phase8_retention_archive.sql',
  '023_phase8_digest_backup.sql',
];

const phase9ObjectNames = [
  'phase9_audit_wallet_entry',
  'phase9_audit_backup_export',
  'phase9_wallet_entry_audit',
  'phase9_backup_export_audit',
];

const WALLET_ALLOWLIST = [
  'amount',
  'call_id_present',
  'gst_amount',
  'has_note',
  'idempotency_key_present',
  'kind',
  'reference_present',
];

const EXPORT_ALLOWLIST = [
  'copies_kept',
  'email_copy',
  'job',
  'ok',
  'storage_copy',
  'trigger',
];

const SECRET_LITERAL_PATTERNS = [
  /sk_[A-Za-z0-9]{10,}/,
  /whsec_[A-Za-z0-9]{10,}/,
  /re_[A-Za-z0-9]{10,}/,
  /Bearer\s+[A-Za-z0-9._-]{10,}/,
];

const migration = existsSync(path.join(root, MIGRATION_PATH)) ? read(MIGRATION_PATH) : '';
const cleanedMigration = stripSqlComments(migration);

function fnBlock(sql, name) {
  const marker = `create or replace function public.${name}(`;
  const idx = sql.indexOf(marker);
  assert.ok(idx >= 0, `function ${name} must be declared`);
  const tail = sql.slice(idx);
  const endIdx = tail.indexOf('\n$$;');
  return endIdx === -1 ? tail : tail.slice(0, endIdx + 4);
}

function hasPinnedTriggerFunction(name) {
  const pattern = new RegExp(
    `create or replace function public\\.${name}\\(\\)\\s+returns\\s+trigger\\s+language\\s+plpgsql\\s+security definer\\s+set search_path = ''`,
    'i',
  );
  return pattern.test(migration);
}

function extractJsonbBuild(body) {
  const marker = 'jsonb_build_object(';
  const idx = body.indexOf(marker);
  assert.ok(idx >= 0, 'jsonb_build_object(...) expected in function body');
  const open = idx + marker.length - 1;
  let depth = 0;
  let inStr = false;
  let end = -1;
  for (let i = open; i < body.length; i += 1) {
    const ch = body[i];
    if (inStr) {
      if (ch === "'") {
        if (body[i + 1] === "'") i += 1;
        else inStr = false;
      }
      continue;
    }
    if (ch === "'") {
      inStr = true;
      continue;
    }
    if (ch === '(') depth += 1;
    else if (ch === ')') {
      depth -= 1;
      if (depth === 0) {
        end = i;
        break;
      }
    }
  }
  assert.ok(end > open, 'jsonb_build_object must close');

  const inner = body.slice(open + 1, end);
  const parts = [];
  let cur = '';
  depth = 0;
  inStr = false;
  for (let i = 0; i < inner.length; i += 1) {
    const ch = inner[i];
    if (inStr) {
      cur += ch;
      if (ch === "'") {
        if (inner[i + 1] === "'") {
          cur += inner[i + 1];
          i += 1;
        } else {
          inStr = false;
        }
      }
      continue;
    }
    if (ch === "'") {
      inStr = true;
      cur += ch;
      continue;
    }
    if (ch === '(') {
      depth += 1;
      cur += ch;
      continue;
    }
    if (ch === ')') {
      depth -= 1;
      cur += ch;
      continue;
    }
    if (ch === ',' && depth === 0) {
      parts.push(cur.trim());
      cur = '';
      continue;
    }
    cur += ch;
  }
  if (cur.trim().length > 0) parts.push(cur.trim());

  assert.equal(parts.length % 2, 0, 'jsonb_build_object must hold key/value pairs');
  const keys = [];
  for (let i = 0; i < parts.length; i += 2) {
    const match = parts[i].match(/^'([a-z_]+)'$/);
    assert.ok(match, `jsonb_build_object key must be a bare quoted identifier, got ${parts[i]}`);
    keys.push(match[1]);
  }
  return { inner, keys: keys.sort() };
}

function assertOrdered(text, needles, label) {
  let from = 0;
  for (const needle of needles) {
    const idx = text.indexOf(needle, from);
    assert.ok(idx >= 0, `${label}: expected "${needle}" in order`);
    from = idx + needle.length;
  }
}

test('1. migration 024 is a new re-runnable file after frozen 001-023 and leaves them untouched', () => {
  assert.ok(existsSync(path.join(root, MIGRATION_PATH)), '024 migration must exist');
  assert.ok(migration.length > 0, '024 migration must be non-empty');

  const files = readdirSync(path.join(root, 'supabase/migrations'));
  for (const name of frozenNames) {
    assert.ok(files.includes(name), `frozen migration ${name} must still exist`);
    const sql = read(`supabase/migrations/${name}`);
    for (const objectName of phase9ObjectNames) {
      assert.ok(
        !sql.includes(objectName),
        `frozen migration ${name} must not contain Phase 9 object ${objectName}`,
      );
    }
  }
  assert.ok(
    files.includes('023_phase8_digest_backup.sql'),
    'frozen 023 must exist before 024',
  );
  assert.ok(
    files.includes('024_phase9_audit_hardening.sql'),
    '024 must be the Phase 9 hardening migration',
  );
  const numbered = files.filter((name) => /^\d{3}_/.test(name)).sort();
  assert.equal(numbered[numbered.length - 1], '024_phase9_audit_hardening.sql');
  assert.equal(numbered[numbered.length - 2], '023_phase8_digest_backup.sql');

  assert.match(migration, /Phase 9 - Hardening, Launch Acceptance & Go-Live/i);
  assert.match(migration, /Paste order:\s*24/i);
  assert.match(migration, /after\s+023_phase8_digest_backup\.sql/i);
  assert.match(migration, /SEC-04/);
  assert.match(migration, /frozen 001-023/i);
  assert.match(migration, /Success\. No rows returned/i);
  assert.match(migration, /re-runnable/i);
  assert.match(migration, /no new tables or columns/i);
  assert.match(migration, /no new pg_cron schedules/i);
  assert.match(migration, /no secret literals/i);
  assert.match(migration, /no provider cost or margin/i);
  assert.match(migration, /no RLS policy changes/i);

  for (const pattern of SECRET_LITERAL_PATTERNS) {
    assert.ok(!pattern.test(migration), `024 must not contain secret-shaped literal ${pattern}`);
  }
  assert.ok(!migration.includes('.env.local'), '024 must not reference env files');
  assert.ok(
    !migration.includes('SUPABASE_SERVICE_ROLE_KEY'),
    '024 must not reference service-role env names',
  );
  assert.ok(!/\bcron\.schedule\b/i.test(cleanedMigration), '024 must not schedule cron jobs');

  assert.ok(
    !/create\s+table/i.test(cleanedMigration),
    '024 must not create tables',
  );
  assert.ok(
    !/alter\s+table/i.test(cleanedMigration),
    '024 must not alter tables',
  );
  assert.ok(
    !/add\s+column/i.test(cleanedMigration),
    '024 must not add columns',
  );
  assert.ok(
    !/create\s+policy|drop\s+policy|alter\s+policy/i.test(cleanedMigration),
    '024 must not change RLS policies',
  );
  assert.ok(!/\bgrant\b/i.test(cleanedMigration), '024 must not add grants');
  assert.ok(!/\bcron\./i.test(cleanedMigration), '024 must not touch cron');
  assert.ok(
    !/provider_cost|provider_margin|margin_amount|cost_per_call|provider_price/i.test(cleanedMigration),
    '024 must not add provider cost or margin fields',
  );
  assert.ok(
    !/update\s+public\.audit_log|delete\s+from\s+public\.audit_log/i.test(cleanedMigration),
    '024 must not update or delete audit_log rows',
  );

  assertOrdered(
    cleanedMigration,
    [
      'create or replace function public.phase9_audit_wallet_entry()',
      'drop trigger if exists phase9_wallet_entry_audit on public.wallet_entries;',
      'create trigger phase9_wallet_entry_audit',
      'create or replace function public.phase9_audit_backup_export()',
      'drop trigger if exists phase9_backup_export_audit on public.job_runs;',
      'create trigger phase9_backup_export_audit',
    ],
    're-runnable function/trigger declarations',
  );
});

test('2. migration 024 pins both SECURITY DEFINER trigger functions and revokes execute from public/anon/authenticated', () => {
  assert.ok(
    hasPinnedTriggerFunction('phase9_audit_wallet_entry'),
    'phase9_audit_wallet_entry must be SECURITY DEFINER plpgsql with pinned empty search_path',
  );
  assert.ok(
    hasPinnedTriggerFunction('phase9_audit_backup_export'),
    'phase9_audit_backup_export must be SECURITY DEFINER plpgsql with pinned empty search_path',
  );

  for (const fnName of ['phase9_audit_wallet_entry', 'phase9_audit_backup_export']) {
    assert.ok(
      cleanedMigration.includes(
        `revoke all on function public.${fnName}() from public, anon, authenticated;`,
      ),
      `${fnName} execute must be revoked from public, anon and authenticated`,
    );
    assert.ok(
      !new RegExp(`grant\\s+execute\\s+on\\s+function\\s+public\\.${fnName}`, 'i').test(
        cleanedMigration,
      ),
      `${fnName} must not receive a callable execute grant`,
    );
  }

  const walletBody = fnBlock(migration, 'phase9_audit_wallet_entry');
  const backupBody = fnBlock(migration, 'phase9_audit_backup_export');

  for (const [label, body] of [
    ['wallet', walletBody],
    ['backup', backupBody],
  ]) {
    assert.ok(
      body.includes('insert into public.audit_log'),
      `${label} trigger must insert into schema-qualified public.audit_log`,
    );
    assert.ok(
      !/insert\s+into\s+audit_log\b/i.test(body),
      `${label} trigger must not use an unqualified audit_log reference`,
    );
  }
  assert.ok(walletBody.includes('public.wallet_entries') || migration.includes('public.wallet_entries'));
  assert.ok(backupBody.includes('public.phase8_safe_job_detail(new.detail)'));
  assert.ok(backupBody.includes('new.id::text'));
});

test('3. migration 024 trigger timing, WHEN clause and strict PII-free allowlists are exact', () => {
  const walletTrigger = /create trigger phase9_wallet_entry_audit[\s\S]*?;/i.exec(
    cleanedMigration,
  );
  assert.ok(walletTrigger, 'phase9_wallet_entry_audit trigger must exist');
  assert.match(
    walletTrigger[0],
    /after insert on public\.wallet_entries\s+for each row\s+execute function public\.phase9_audit_wallet_entry\(\)/i,
  );

  const backupTrigger = /create trigger phase9_backup_export_audit[\s\S]*?;/i.exec(
    cleanedMigration,
  );
  assert.ok(backupTrigger, 'phase9_backup_export_audit trigger must exist');
  assert.match(
    backupTrigger[0],
    /after insert on public\.job_runs\s+for each row\s+when \(new\.job = 'weekly-export'\)\s+execute function public\.phase9_audit_backup_export\(\)/i,
  );

  const walletBody = fnBlock(migration, 'phase9_audit_wallet_entry');
  const walletBuild = extractJsonbBuild(walletBody);
  assert.deepEqual(walletBuild.keys, WALLET_ALLOWLIST);
  assert.ok(walletBody.includes("'kind', new.kind"));
  assert.ok(walletBody.includes("'amount', new.amount"));
  assert.ok(walletBody.includes("'gst_amount', new.gst_amount"));
  assert.ok(walletBody.includes("'call_id_present', (new.call_id is not null)"));
  assert.ok(walletBody.includes("'reference_present', (new.reference is not null)"));
  assert.ok(walletBody.includes("'has_note', (new.note is not null)"));
  assert.ok(walletBody.includes("'idempotency_key_present', (new.idempotency_key is not null)"));
  assert.ok(walletBody.includes("'wallet_entry'"));
  for (const forbidden of [
    'new.transcript',
    'new.contact_phone',
    'new.user_contact',
    'new.email',
    'new.export_payload',
    'new.reference,',
    'new.note,',
    'new.idempotency_key,',
  ]) {
    assert.ok(!walletBuild.inner.includes(forbidden), `wallet audit payload must not include ${forbidden}`);
  }
  assert.ok(!/update\s+public\.wallet_entries|delete\s+from\s+public\.wallet_entries/i.test(walletBody));
  assert.ok(!walletBody.includes("where new.kind"), 'wallet trigger must cover every inserted kind');

  const backupBody = fnBlock(migration, 'phase9_audit_backup_export');
  const backupBuild = extractJsonbBuild(backupBody);
  assert.deepEqual(backupBuild.keys, EXPORT_ALLOWLIST);
  assert.ok(backupBody.includes("'backup_export'"));
  assert.ok(backupBody.includes("'job_run'"));
  assert.ok(backupBody.includes('coalesce(public.phase8_safe_job_detail(new.detail),'), 'backup trigger must filter detail through phase8_safe_job_detail');
  assert.ok(backupBody.includes("'job', new.job"));
  assert.ok(backupBody.includes("'ok', new.ok"));
  for (const key of ['trigger', 'storage_copy', 'email_copy', 'copies_kept']) {
    assert.ok(
      backupBuild.inner.includes(`'${key}', v_safe -> '${key}'`),
      `backup audit payload must take ${key} from safe detail only`,
    );
  }
  assert.ok(
    !backupBuild.inner.includes('new.detail'),
    'backup audit payload must never store raw new.detail',
  );
  for (const forbidden of [
    'transcript',
    'contact_phone',
    'user_contact',
    'export_payload',
    'storage_path',
    'signed_url',
    'email_recipient',
    'api_key',
    'secret',
  ]) {
    assert.ok(
      !backupBuild.inner.toLowerCase().includes(forbidden),
      `backup audit payload must not include ${forbidden}`,
    );
  }
  assert.ok(!/update\s+public\.audit_log|delete\s+from\s+public\.audit_log/i.test(cleanedMigration));
});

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
const verificationSql = existsSync(path.join(root, VERIFICATION_PATH))
  ? read(VERIFICATION_PATH)
  : '';
const verificationCleaned = stripSqlComments(verificationSql);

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

function auditInsertBlocks(sql) {
  const blocks = [];
  const marker = 'insert into public.audit_log';
  let from = 0;
  for (;;) {
    const idx = sql.indexOf(marker, from);
    if (idx === -1) break;
    const end = sql.indexOf(';', idx);
    assert.ok(end > idx, 'audit insert statement must terminate with ;');
    blocks.push(sql.slice(idx, end + 1));
    from = end + 1;
  }
  return blocks;
}

function listFilesRecursive(relDir, extension) {
  const out = [];
  const walk = (rel) => {
    for (const entry of readdirSync(path.join(root, rel), { withFileTypes: true })) {
      const child = `${rel}/${entry.name}`;
      if (entry.isDirectory()) walk(child);
      else if (entry.name.endsWith(extension)) out.push(child);
    }
  };
  walk(relDir);
  return out;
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
      'create or replace function public.phase9_audit_backup_export()',
      'drop trigger if exists phase9_wallet_entry_audit on public.wallet_entries;',
      'create trigger phase9_wallet_entry_audit',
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

test('4. Phase 9 audit verification SQL is NOT A MIGRATION, rollback-only and synthetic-only', () => {
  assert.ok(existsSync(path.join(root, VERIFICATION_PATH)), 'verification SQL must exist');
  assert.ok(verificationSql.length > 0, 'verification SQL must be non-empty');
  assert.ok(
    !existsSync(path.join(root, 'supabase/migrations/phase9_audit_coverage_verification.sql')),
    'verification SQL must live under supabase/tests/, not supabase/migrations/',
  );

  assert.match(verificationSql, /NOT A MIGRATION/i);
  assert.match(verificationSql, /Test-project-only/i);
  assert.match(verificationSql, /synthetic-only/i);
  assert.match(verificationSql, /001-024/i);
  assert.match(verificationSql, /SEC-04/);
  assert.match(verificationSql, /ROLLBACK/i);
  assert.ok(verificationSql.includes('Synthetic'), 'verification fixtures must be labelled synthetic');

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
  assert.ok(phones.length > 0, 'verification SQL must use synthetic phones');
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
      uuid.toLowerCase().startsWith('00000000-0000-4000-8000-0000000009'),
      `verification SQL UUID literal must be a synthetic 9xx fixture, got ${uuid}`,
    );
  }

  const emails = verificationSql.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+/g) ?? [];
  for (const email of emails) {
    assert.ok(
      email.endsWith('@example.invalid'),
      `verification SQL email literal must be synthetic @example.invalid, got ${email}`,
    );
  }

  assert.ok(!/\bcron\.schedule\b/i.test(verificationCleaned), 'verification SQL must not schedule cron jobs');
  assert.ok(!verificationSql.includes('.env.local'), 'verification SQL must not reference env files');
  assert.ok(
    !verificationSql.includes('SUPABASE_SERVICE_ROLE_KEY'),
    'verification SQL must not reference service-role env names',
  );
  for (const pattern of SECRET_LITERAL_PATTERNS) {
    assert.ok(
      !pattern.test(verificationSql),
      `verification SQL must not contain secret-shaped literal ${pattern}`,
    );
  }
  assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(verificationSql), 'verification SQL must not contain sk_ literals');
  assert.ok(
    !/whsec_[A-Za-z0-9]{10,}/.test(verificationSql),
    'verification SQL must not contain whsec_ literals',
  );
  assert.ok(
    !/Bearer\s+[A-Za-z0-9._-]{10,}/.test(verificationSql),
    'verification SQL must not contain bearer token literals',
  );

  const passCount = (verificationSql.match(/raise notice 'PASS:/gi) || []).length;
  assert.ok(passCount >= 20, `expected many PASS notices, got ${passCount}`);
  assert.ok(
    (verificationCleaned.match(/\bdo \$\$/gi) || []).length >= 5,
    'expected at least five DO blocks covering every verification section',
  );
  assert.ok(
    (verificationSql.match(/--\s*Expected output:/gi) || []).length >= 5,
    'expected an Expected output comment per section',
  );
});

test('5. Phase 9 audit verification SQL has zero bare DDL/DML outside DO blocks and proves every required case', () => {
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

  for (const needle of [
    'phase9_audit_wallet_entry',
    'phase9_audit_backup_export',
    'phase9_wallet_entry_audit',
    'phase9_backup_export_audit',
    'SECURITY DEFINER',
    'search_path',
    'has_function_privilege',
    'aclexplode',
    'anon',
    'authenticated',
    'public.audit_log',
    'public.phase8_safe_job_detail(new.detail)',
    "phase9_audit_backup_export filters detail through schema-qualified public.phase8_safe_job_detail",
    "'topup'",
    "'usage'",
    "'adjustment'",
    "'refund'",
    'PHASE9-AUDIT-SYNTHETIC',
    'Synthetic Phase 9 audit',
    'phase9-synthetic-key-0001',
    'phase9-synthetic-call-901',
    '00000000-0000-4000-8000-000000000901',
    '900841',
    '900846',
    '9000901',
    '9000904',
    'wallet_entry',
    'backup_export',
    'job_run',
    '"trigger":"manual"',
    '"trigger":"weekly"',
    'ticket-sla',
    'call_id_present',
    'reference_present',
    'has_note',
    'idempotency_key_present',
    'copies_kept',
    'storage_copy',
    'email_copy',
    'transcript',
    'contact_phone',
    'export_payload',
    'has_table_privilege',
    'pg_policies',
    'relrowsecurity',
    'audit_log_select_managers',
    'cron.job',
    'provider cost or margin',
    "raise notice 'PASS:",
  ]) {
    assert.ok(verificationSql.includes(needle), `verification SQL must prove: ${needle}`);
  }
  assert.ok(
    !/\bTODO\b|\bFIXME\b/i.test(verificationSql),
    'verification SQL must not leave TODO/FIXME placeholders',
  );
});

test('6. SEC-04 producer map: score overrides, wallet entries and erasures have concrete audited producers', () => {
  const m013 = read('supabase/migrations/013_dashboard_operations.sql');
  const m011 = read('supabase/migrations/011_apply_inbound_result.sql');
  const m017 = read('supabase/migrations/017_phase8_wallet_billing.sql');

  const overrideBody = fnBlock(m013, 'override_lead_score');
  assert.ok(overrideBody.includes('insert into public.audit_log'));
  assert.ok(overrideBody.includes("'score_override'"));
  assert.ok(overrideBody.includes("'reason', v_reason"));
  assert.ok(overrideBody.includes("'action', v_action"));

  const leadEntry = read('supabase/functions/lead-score-override/index.ts');
  assert.ok(leadEntry.includes('createLeadScoreOverrideHandler'));
  const contactsHandlers = read('supabase/functions/_shared/contacts-handlers.ts');
  assert.ok(contactsHandlers.includes('createLeadScoreOverrideHandler'));
  assert.ok(contactsHandlers.includes('overrideLeadScore('));
  const dashboardStore = read('supabase/functions/_shared/dashboard-store-supabase.ts');
  assert.ok(dashboardStore.includes("'override_lead_score'"));

  const eraseBody = fnBlock(m013, 'erase_contact');
  assert.ok(eraseBody.includes('insert into public.audit_log'));
  assert.ok(eraseBody.includes("'contact_erase'"));
  assert.ok(eraseBody.includes("'reason', v_reason"));
  assert.ok(eraseBody.includes("'counts'"));
  const contactEraseEntry = read('supabase/functions/contact-erase/index.ts');
  assert.ok(contactEraseEntry.includes('createContactEraseHandler'));
  assert.ok(contactsHandlers.includes('createContactEraseHandler'));
  assert.ok(contactsHandlers.includes('eraseContact('));
  assert.ok(dashboardStore.includes("'erase_contact'"));

  const topupBody = fnBlock(m017, 'wallet_topup');
  assert.ok(topupBody.includes('insert into public.audit_log'));
  assert.ok(topupBody.includes("'wallet_topup'"));
  assert.ok(topupBody.includes("'reference_present'"));
  assert.ok(topupBody.includes("'has_note'"));
  assert.ok(topupBody.includes("'idempotency_key_present'"));
  const walletTopupEntry = read('supabase/functions/wallet-topup/index.ts');
  assert.ok(walletTopupEntry.includes('createWalletTopupHandler'));
  const walletStore = read('supabase/functions/_shared/wallet-store-supabase.ts');
  assert.ok(walletStore.includes("rpc('wallet_topup'"));

  assert.ok(m011.includes('insert into public.wallet_entries'));
  assert.ok(m011.includes("values ('usage'"));
  const walletTriggerBody = fnBlock(migration, 'phase9_audit_wallet_entry');
  assert.ok(walletTriggerBody.includes('insert into public.audit_log'));
  assert.ok(walletTriggerBody.includes("'wallet_entry'"));
  assert.ok(!/where\s+new\.kind|if\s+new\.kind/i.test(walletTriggerBody));
});

test('7. SEC-04 producer map: settings changes and deployment releases have concrete audited producers', () => {
  const m014 = read('supabase/migrations/014_editors_knowledge_release.sql');
  const m016 = read('supabase/migrations/016_followups_callbacks_transfers.sql');

  const settingsBody = fnBlock(m014, 'update_settings');
  assert.ok(settingsBody.includes('insert into public.audit_log'));
  assert.ok(settingsBody.includes("'settings_update'"));
  assert.ok(settingsBody.includes("'changed_fields'"));

  const modesBody = fnBlock(m014, 'update_agent_modes');
  assert.ok(modesBody.includes('insert into public.audit_log'));
  assert.ok(modesBody.includes("'agent_modes_update'"));
  assert.ok(modesBody.includes("'start_hook_mode'"));
  assert.ok(modesBody.includes("'ticket_tool_mode'"));

  const transferBody = fnBlock(m016, 'update_transfer_settings');
  assert.ok(transferBody.includes('insert into public.audit_log'));
  assert.ok(transferBody.includes("'transfer_settings_update'"));
  assert.ok(transferBody.includes("'changed_fields'"));

  const settingsHandlers = read('supabase/functions/_shared/settings-handlers.ts');
  assert.ok(settingsHandlers.includes('createSettingsUpdateHandler'));
  assert.ok(settingsHandlers.includes('createAgentModesHandler'));
  const adminStore = read('supabase/functions/_shared/admin-store-supabase.ts');
  assert.ok(adminStore.includes("'update_settings'"));
  assert.ok(adminStore.includes("'update_agent_modes'"));
  const transferHandlers = read('supabase/functions/_shared/transfer-handlers.ts');
  assert.ok(transferHandlers.includes('createTransferSettingsUpdateHandler'));
  const transferStore = read('supabase/functions/_shared/transfer-store-supabase.ts');
  assert.ok(transferStore.includes("'update_transfer_settings'"));

  const deployBody = fnBlock(m014, 'apply_deployment_step');
  assert.ok(deployBody.includes('insert into public.audit_log'));
  assert.ok(deployBody.includes("'deployment_' || v_step_text"));
  assert.ok(deployBody.includes("'deployment'"));
  for (const step of [
    'sync',
    'pause',
    'resume',
    'update_version',
    'release',
    'rollback',
    'active_patch',
  ]) {
    assert.ok(deployBody.includes(`'${step}'`), `apply_deployment_step must accept step ${step}`);
  }
  assert.ok(adminStore.includes("'apply_deployment_step'"));
  const deploymentHandlers = read('supabase/functions/_shared/deployment-handlers.ts');
  assert.ok(deploymentHandlers.includes('applyDeploymentStep'));

  const deploymentEntries = [
    ['supabase/functions/deployment-release/index.ts', 'createDeploymentReleaseHandler'],
    ['supabase/functions/deployment-pause/index.ts', 'createDeploymentPauseHandler'],
    ['supabase/functions/deployment-resume/index.ts', 'createDeploymentResumeHandler'],
    ['supabase/functions/deployment-sync/index.ts', 'createDeploymentSyncHandler'],
  ];
  for (const [rel, handlerName] of deploymentEntries) {
    const src = read(rel);
    assert.ok(src.includes('createSupabaseAdminStore'), `${rel} must use the admin store`);
    assert.ok(src.includes(handlerName), `${rel} must route to ${handlerName}`);
  }
});

test('8. SEC-04 producer map: exports and price/branch changes have concrete audited producers', () => {
  const m023 = read('supabase/migrations/023_phase8_digest_backup.sql');
  const m018 = read('supabase/migrations/018_phase8_jobs_alerts.sql');
  const m009 = read('supabase/migrations/009_catalog_audit_triggers.sql');
  const m014 = read('supabase/migrations/014_editors_knowledge_release.sql');

  const recordBody = fnBlock(m023, 'phase8_record_job_run');
  assert.ok(recordBody.includes('insert into public.job_runs'));
  assert.ok(recordBody.includes('phase8_safe_job_detail'));
  assert.ok(recordBody.includes("'weekly-export'"));

  const syncBody = fnBlock(m018, 'phase8_sync_job_dispatches');
  assert.ok(syncBody.includes('net._http_response'));
  assert.ok(syncBody.includes('insert into public.job_runs'));
  assert.ok(syncBody.includes('phase8_safe_job_detail'));

  const backupHandler = read('supabase/functions/_shared/backup-export-handler.ts');
  const weeklyStart = backupHandler.indexOf('export function createWeeklyExportHandler');
  const manualStart = backupHandler.indexOf('export function createManualBackupHandler');
  assert.ok(weeklyStart >= 0, 'weekly-export handler must exist');
  assert.ok(manualStart > weeklyStart, 'manual backup-export handler must exist after weekly handler');
  const weeklySegment = backupHandler.slice(weeklyStart, manualStart);
  const manualSegment = backupHandler.slice(manualStart);
  assert.ok(manualSegment.includes("'weekly-export'"));
  assert.ok(manualSegment.includes("trigger: 'manual'"));
  assert.ok(manualSegment.includes('recordJobRun'));
  assert.ok(weeklySegment.includes("trigger: 'weekly'"));
  assert.ok(weeklySegment.includes('copies_kept'));
  assert.ok(weeklySegment.includes('storage_copy'));
  assert.ok(weeklySegment.includes('email_copy'));
  assert.ok(!weeklySegment.includes('recordJobRun'), 'cron weekly-export must not write job_runs itself');

  const backupStore = read('supabase/functions/_shared/backup-store-supabase.ts');
  assert.ok(backupStore.includes('recordJobRun'));
  assert.ok(backupStore.includes('phase8_record_job_run'));
  const backupEntry = read('supabase/functions/backup-export/index.ts');
  assert.ok(backupEntry.includes('createManualBackupHandler'));
  assert.ok(backupEntry.includes('createSupabaseBackupStore'));
  const weeklyEntry = read('supabase/functions/weekly-export/index.ts');
  assert.ok(weeklyEntry.includes('createWeeklyExportHandler'));
  assert.ok(!weeklyEntry.includes('recordJobRun'));

  const exportTrigger = /create trigger phase9_backup_export_audit[\s\S]*?;/i.exec(
    cleanedMigration,
  );
  assert.ok(exportTrigger, 'export audit trigger must exist');
  assert.match(exportTrigger[0], /when \(new\.job = 'weekly-export'\)/i);
  const backupBody = fnBlock(migration, 'phase9_audit_backup_export');
  assert.ok(backupBody.includes("'backup_export'"));
  assert.ok(backupBody.includes("'job_run'"));

  const cat009 = fnBlock(m009, 'log_catalog_item_change');
  assert.ok(cat009.includes('insert into public.catalog_changes'));
  const branch009 = fnBlock(m009, 'log_branch_change');
  assert.ok(branch009.includes('insert into public.audit_log'));
  for (const action of ['branch_insert', 'branch_update', 'branch_delete']) {
    assert.ok(branch009.includes(`'${action}'`));
  }
  const cat014 = fnBlock(m014, 'log_catalog_item_change');
  assert.ok(cat014.includes('insert into public.catalog_changes'));
  const branch014 = fnBlock(m014, 'log_branch_change');
  assert.ok(branch014.includes('insert into public.audit_log'));
  for (const action of ['branch_insert', 'branch_update', 'branch_delete']) {
    assert.ok(branch014.includes(`'${action}'`));
  }
  for (const sql of [m009, m014]) {
    assert.ok(sql.includes('catalog_items_audit_change'));
    assert.ok(sql.includes('branches_audit_change'));
    assert.match(sql, /after insert or update or delete on public\.catalog_items/i);
    assert.match(sql, /after insert or update or delete on public\.branches/i);
  }
});

test('9. audit payloads stay PII-free, audit_log has no update/delete path, plan scope and package pins hold', () => {
  const m013 = read('supabase/migrations/013_dashboard_operations.sql');
  const m014 = read('supabase/migrations/014_editors_knowledge_release.sql');
  const m016 = read('supabase/migrations/016_followups_callbacks_transfers.sql');
  const m017 = read('supabase/migrations/017_phase8_wallet_billing.sql');

  const auditedFunctions = [
    ['override_lead_score', fnBlock(m013, 'override_lead_score')],
    ['erase_contact', fnBlock(m013, 'erase_contact')],
    ['update_settings', fnBlock(m014, 'update_settings')],
    ['update_agent_modes', fnBlock(m014, 'update_agent_modes')],
    ['apply_deployment_step', fnBlock(m014, 'apply_deployment_step')],
    ['update_transfer_settings', fnBlock(m016, 'update_transfer_settings')],
    ['wallet_topup', fnBlock(m017, 'wallet_topup')],
    ['phase9_audit_wallet_entry', fnBlock(migration, 'phase9_audit_wallet_entry')],
    ['phase9_audit_backup_export', fnBlock(migration, 'phase9_audit_backup_export')],
  ];

  for (const [label, body] of auditedFunctions) {
    const blocks = auditInsertBlocks(body);
    assert.ok(blocks.length >= 1, `${label} must insert public.audit_log rows`);
    for (const block of blocks) {
      for (const forbidden of [
        'phone_e164',
        'transcript',
        'user_contact',
        'contact_phone',
        'new.email',
        'raw_payload',
        'export_payload',
      ]) {
        assert.ok(
          !block.toLowerCase().includes(forbidden.toLowerCase()),
          `${label} audit insert must not include ${forbidden}`,
        );
      }
    }
  }

  const topupBlock = auditInsertBlocks(fnBlock(m017, 'wallet_topup'))[0];
  assert.ok(!topupBlock.includes('v_reference'));
  assert.ok(!topupBlock.includes('v_idempotency_key'));

  const migrationFiles = readdirSync(path.join(root, 'supabase/migrations')).filter((name) =>
    name.endsWith('.sql'),
  );
  for (const name of migrationFiles) {
    const sql = stripSqlComments(read(`supabase/migrations/${name}`));
    assert.ok(
      !/\b(?:update|delete\s+from)\s+public\.audit_log\b/i.test(sql),
      `${name} must not update or delete public.audit_log rows`,
    );
  }

  const functionFiles = listFilesRecursive('supabase/functions', '.ts');
  assert.ok(functionFiles.length > 0, 'function sources must exist');
  for (const rel of functionFiles) {
    const src = read(rel)
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '');
    assert.ok(
      !/\b(?:update|delete\s+from)\s+public\.audit_log\b/i.test(src),
      `${rel} must not update or delete public.audit_log rows`,
    );
  }

  assert.ok(verificationSql.includes('wallet_entry'));
  assert.ok(verificationSql.includes('backup_export'));
  assert.ok(verificationSql.includes("raise notice 'PASS:"));

  const plan = read(PLAN_PATH);
  const listedMatch = plan.match(/files_modified:\s*\n((?:\s*-\s+.*\n)+)/);
  assert.ok(listedMatch, 'plan must declare files_modified');
  const listed = listedMatch[1]
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.startsWith('- '))
    .map((line) => line.slice(2).trim());
  assert.deepEqual(listed, [
    'supabase/migrations/024_phase9_audit_hardening.sql',
    'supabase/tests/phase9_audit_coverage_verification.sql',
    'tests/phase9-audit-coverage.test.mjs',
  ]);
  assert.match(plan, /No existing migration, source, Phase 8 file or UI is modified/i);

  const pkg = JSON.parse(read('package.json'));
  const pins = Object.entries(pkg.dependencies).sort(([a], [b]) => a.localeCompare(b));
  assert.deepEqual(
    pins,
    [
      ['@supabase/supabase-js', '2.120.1'],
      ['next', '16.5.3'],
      ['react', '19.3.1'],
      ['react-dom', '19.3.1'],
    ].sort(([a], [b]) => a.localeCompare(b)),
  );
  assert.ok(
    !pkg.devDependencies || Object.keys(pkg.devDependencies).length === 0,
    'package.json must have zero devDependencies',
  );
});

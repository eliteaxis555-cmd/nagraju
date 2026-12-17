// Zero-dependency static contract tests for the Phase 1 foundation files.
// Run with: node --test tests/phase1-static.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const migration001 = read('supabase/migrations/001_extensions_and_types.sql');
const migration002 = read('supabase/migrations/002_core_identity.sql');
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

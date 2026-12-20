// Zero-dependency static contract tests for Phase 4 migration 012 and the
// rolled-back verification SQL (LIVE-02, LIVE-04, CALLER-04, TICKET-02/03/
// 06/07/09, SEC-01, SEC-03, PRIV-04).
// Run with: node --test tests/phase4-migration-static.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const stripSqlComments = (sql) => sql.replace(/--.*$/gm, '');
const flatten = (sql) => sql.replace(/\s+/g, ' ').trim();

const migration011Path = 'supabase/migrations/011_apply_inbound_result.sql';
const migration012Path = 'supabase/migrations/012_live_call.sql';
const verificationPath = 'supabase/tests/phase4_verification.sql';
const migration011 = read(migration011Path);
const migration012 = read(migration012Path);
const verificationSql = read(verificationPath);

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
];

test('1. migration 012 is a new file after frozen 001-011 with no Phase 4 objects leaking into frozen files', () => {
  assert.ok(existsSync(path.join(root, migration012Path)), '012_live_call.sql must exist');
  assert.ok(migration012.length > 0, '012_live_call.sql must be non-empty');
  assert.ok(existsSync(path.join(root, verificationPath)), 'phase4_verification.sql must exist');

  const files = readdirSync(path.join(root, 'supabase/migrations'));
  for (const name of frozenNames) {
    assert.ok(files.includes(name), `frozen migration ${name} must still exist`);
    const sql = read(`supabase/migrations/${name}`);
    assert.ok(
      !/apply_ticket_tool|caller_context_bundle|v_review_block_suggestions/.test(sql),
      `frozen migration ${name} must not contain Phase 4 objects`,
    );
  }
  assert.ok(files.includes('012_live_call.sql'));
  assert.match(migration012, /Re-runnable/i, '012 must carry a re-runnable header note');
  assert.match(
    migration012,
    /Expected result:\s*"Success\. No rows returned"/i,
    '012 must state the expected result',
  );
});

test('2. migration 012 defines SECURITY DEFINER pinned functions, atomic ticket logic, bundle, view and indexes', () => {
  assert.match(
    migration012,
    /create or replace function public\.apply_ticket_tool\(p_tool text, p_interaction_id text, p_args jsonb, p_args_digest text\)\s+returns jsonb\s+language plpgsql\s+security definer\s+set search_path = ''/i,
    'apply_ticket_tool must be SECURITY DEFINER plpgsql with pinned empty search_path',
  );
  assert.match(
    migration012,
    /create or replace function public\.caller_context_bundle\(p_phone_e164 text\)\s+returns jsonb\s+language plpgsql\s+security definer\s+set search_path = ''/i,
    'caller_context_bundle must be SECURITY DEFINER plpgsql with pinned empty search_path',
  );
  assert.match(migration012, /create or replace view public\.v_review_block_suggestions\s+with \(security_invoker = true\)/i);
  assert.match(migration012, /security_invoker = true/i);

  for (const needle of [
    'pg_advisory_xact_lock',
    'hashtextextended',
    'unsupported_tool',
    'on conflict (interaction_id, tool, args_digest)',
    "jsonb_build_object('duplicate', true)",
    "'estimate_request', 'product_followup', 'complaint', 'callback', 'other'",
    "'Follow-up requested ('",
    "'repeat_call'",
    "'reopen'",
    "'created'",
    "source_call_id",
    "'tool'",
    "lpad(v_ticket_num::text, 4, '0')",
    "'ticket_number'",
    "'ticket_id'",
    "'reply'",
    "'ok'",
    'sla_hours',
    'merge_tickets_hours',
    'make_interval(hours =>',
    "interval '1 hour'",
    'repeat_count',
    'contact_id',
    'business_hours',
    'holidays',
    'staff_directory',
    'transfer_enabled',
    'Asia/Kolkata',
    'open_ticket',
    "'settings'",
    'pg_advisory_xact_lock',
    'at time zone \'Asia/Kolkata\'',
    "direction = 'inbound'",
    'phone_e164 is not null',
    'having count(*) > 10',
    'create index if not exists calls_phone_day_idx',
    'create index if not exists tickets_contact_open_idx',
  ]) {
    assert.ok(
      migration012.includes(needle),
      `012 must contain the required definition: ${needle}`,
    );
  }
});

test('3. migration 012 grants, security, no scheduling and no forbidden tokens/secrets', () => {
  assert.ok(
    migration012.includes(
      'revoke all on function public.apply_ticket_tool(text, text, jsonb, text) from public, anon, authenticated;',
    ),
    'apply_ticket_tool execute must be revoked from public/anon/authenticated',
  );
  assert.ok(
    migration012.includes(
      'grant execute on function public.apply_ticket_tool(text, text, jsonb, text) to service_role;',
    ),
    'apply_ticket_tool execute must be granted only to service_role',
  );
  assert.ok(
    migration012.includes(
      'revoke all on function public.caller_context_bundle(text) from public, anon, authenticated;',
    ),
    'caller_context_bundle execute must be revoked from public/anon/authenticated',
  );
  assert.ok(
    migration012.includes(
      'grant execute on function public.caller_context_bundle(text) to service_role;',
    ),
    'caller_context_bundle execute must be granted only to service_role',
  );
  assert.ok(
    migration012.includes(
      'revoke all on table public.v_review_block_suggestions from public, anon, authenticated;',
    ),
    'review view must be revoked from public/anon/authenticated first',
  );
  assert.ok(
    migration012.includes(
      'grant select on table public.v_review_block_suggestions to authenticated;',
    ),
    'review view must grant SELECT only to authenticated',
  );

  const cleaned = stripSqlComments(migration012);
  assert.ok(
    !/grant\s+execute\b[^;]*\bto\b[^;]*\b(anon|authenticated)\b/i.test(cleaned),
    '012 must never grant execute to anon or authenticated',
  );
  assert.ok(
    !/grant\s+(insert|update|delete|all)\b[^;]*\bon\s+table\s+public\.v_review_block_suggestions/i.test(
      cleaned,
    ),
    'review view must grant SELECT only (no write privileges)',
  );
  assert.ok(
    !/grant\s+[^;]*\bon\s+table\s+public\.v_review_block_suggestions\s+to\s+anon/i.test(cleaned),
    'anon must hold no privilege on the review view',
  );
  assert.ok(
    !/^\s*(drop table|truncate)\b/im.test(cleaned),
    '012 must not contain destructive DDL',
  );

  for (const [label, pattern] of [
    ['cron.schedule', /cron\.schedule/i],
    ['pg_cron', /pg_cron/i],
    ['alter table public.calls', /alter\s+table\s+public\.calls/i],
    ['drop table', /drop\s+table/i],
    ['provider', /\bprovider\b/i],
    ['cost', /\bcost\b/i],
    ['margin', /\bmargin\b/i],
    ['TODO', /\bTODO\b/],
    ['TBD', /\bTBD\b/],
  ]) {
    assert.ok(!pattern.test(migration012), `012 must not contain forbidden token: ${label}`);
  }
});

test('4. migration 012 and static test contain no secret-shaped literals', () => {
  const selfSource = read('tests/phase4-migration-static.test.mjs');
  for (const [name, text] of [
    ['012', migration012],
    ['verification SQL', verificationSql],
    ['static test', selfSource],
  ]) {
    assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(text), `${name} must not contain sk_ literals`);
    assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(text), `${name} must not contain whsec_ literals`);
    assert.ok(
      !/Bearer\s+[A-Za-z0-9._-]{10,}/.test(text),
      `${name} must not contain bearer token literals`,
    );
  }
});

test('5. verification SQL is rollback-only, synthetic-only and asserts the Phase 4 proofs', () => {
  assert.match(verificationSql, /NOT A MIGRATION/i);
  const cleaned = stripSqlComments(verificationSql);
  const nonEmpty = cleaned.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  assert.equal(nonEmpty[0], 'begin;', 'first SQL statement must be begin;');
  assert.equal(nonEmpty[nonEmpty.length - 1], 'rollback;', 'last SQL statement must be rollback;');
  assert.equal((cleaned.match(/^\s*begin\s*;/gim) || []).length, 1, 'exactly one begin;');
  assert.equal((cleaned.match(/^\s*rollback\s*;/gim) || []).length, 1, 'exactly one rollback;');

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

  const passCount = (verificationSql.match(/raise notice 'PASS:/g) || []).length;
  assert.ok(passCount >= 40, `expected many PASS notices, got ${passCount}`);
  assert.ok((verificationSql.match(/\bdo \$\$/gi) || []).length >= 9, 'expected nine DO blocks');
  assert.ok(
    (verificationSql.match(/--\s*Expected output:/gi) || []).length >= 9,
    'expected an Expected output comment per section',
  );

  for (const needle of [
    'apply_ticket_tool',
    'caller_context_bundle',
    'v_review_block_suggestions',
    'security_invoker',
    'has_function_privilege',
    'tool_requests_idempotency_key',
    'calls_phone_day_idx',
    'tickets_contact_open_idx',
    'unsupported_tool',
    'invalid_interaction_id',
    'invalid_args_digest',
    'duplicate',
    'withheld',
    'sla_hours',
    'merge_tickets_hours',
    'repeat_call',
    'reopen',
    'repeat_count',
    'business_hours',
    'holidays',
    'staff_directory',
    '2026-12-18',
    'Asia/Kolkata',
    'Expected output',
  ]) {
    assert.ok(verificationSql.includes(needle), `verification SQL must prove ${needle}`);
  }
});

test('6. verification SQL has zero bare DDL/DML lines outside DO blocks', () => {
  const noComments = stripSqlComments(verificationSql);
  const lines = noComments.split(/\r?\n/);
  const offenders = [];
  let inDo = false;
  const dmlRe = /^(insert|update|delete|create|alter|drop|grant|revoke|truncate)\b/i;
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
      } else if (trimmed !== '$$;' && trimmed !== '$$') {
        // Only DO block openers and begin/rollback are allowed at top level.
        if (!/^do\s+\$/i.test(trimmed)) {
          offenders.push({ line: i + 1, text: trimmed });
        }
      }
    } else if (/^\$\$\s*;$/i.test(trimmed) || /^end\s*\$\$\s*;$/i.test(trimmed)) {
      inDo = false;
    }
  }

  assert.equal(inDo, false, 'every DO block must be closed');
  assert.deepEqual(offenders, [], `unexpected top-level SQL lines: ${JSON.stringify(offenders)}`);
});

test('7. 011/012 merge/reopen serialise per contact+type with row locks, current-row priority rank and trimmed idempotency keys', () => {
  const sql011 = stripSqlComments(migration011);
  const sql012 = stripSqlComments(migration012);

  // CR-04-03: 012 validates, locks, looks up and stores the canonical trimmed
  // idempotency keys; the unreachable raw-NULL checks are gone.
  assert.ok(!/p_interaction_id\s+is\s+null/i.test(sql012), 'unreachable p_interaction_id NULL check must be removed');
  assert.ok(!/p_args_digest\s+is\s+null/i.test(sql012), 'unreachable p_args_digest NULL check must be removed');
  assert.match(
    sql012,
    /hashtextextended\(\s*coalesce\(p_tool, ''\)\s*\|\|\s*':' \|\| v_interaction_id \|\| ':' \|\| v_digest,/i,
    'idempotency advisory lock must use trimmed v_interaction_id and v_digest',
  );
  assert.match(
    sql012,
    /where tr\.interaction_id = v_interaction_id[\s\S]*?and tr\.args_digest = v_digest/i,
    'replay lookup must use trimmed v_interaction_id and v_digest',
  );
  assert.match(
    sql012,
    /values\s*\(\s*p_tool, v_interaction_id, v_args, v_response,\s*v_args, v_digest, true, null\s*\)/i,
    'tool_requests insert must store trimmed interaction_id and args_digest',
  );
  assert.ok(
    !/where tr\.interaction_id = p_interaction_id|and tr\.args_digest = p_args_digest/i.test(sql012),
    'replay lookup must not use raw untrimmed keys',
  );

  // CR-04-02: contact+type advisory lock plus FOR UPDATE row locks in both
  // 012 (live tool) and 011 (post-call apply), and no stale v_existing_rank.
  for (const [name, sql] of [
    ['011', sql011],
    ['012', sql012],
  ]) {
    assert.match(
      sql,
      /pg_advisory_xact_lock\(\s*hashtextextended\('ticket:'\s*\|\|\s*v_contact_id::text\s*\|\|\s*':' \|\|\s*v_ticket_type, 0\)\s*\)/i,
      `${name} must take the per contact+type advisory lock before merge/reopen`,
    );
    assert.ok(
      (sql.match(/limit 1\s+for update/gi) || []).length >= 2,
      `${name} merge and reopen selects must both use FOR UPDATE`,
    );
    assert.ok(!/v_existing_rank/.test(sql), `${name} must not use stale v_existing_rank`);
    assert.match(
      sql,
      /when (?:v_priority is not null and )?v_priority_rank > case t\.priority\s+when 'urgent' then 4 when 'high' then 3 when 'normal' then 2 when 'low' then 1 else 0\s+end then v_priority/i,
      `${name} priority raise must compare against the current row priority`,
    );
  }
  assert.match(
    sql012,
    /priority = case\s+when v_priority_rank > case t\.priority/i,
    '012 UPDATE must compute priority against t.priority, not a pre-read snapshot',
  );
  assert.match(
    sql011,
    /priority = case\s+when v_priority is not null and v_priority_rank > case t\.priority/i,
    '011 UPDATE must compute priority against t.priority, not a pre-read snapshot',
  );

  // Verification SQL proofs for whitespace idempotency and priority monotonicity.
  assert.match(verificationSql, /' 20261218\/synthetic-phase4-ws '/, 'verification SQL must prove whitespace-padded interaction_id');
  assert.match(verificationSql, /' phase4-digest-ws '/, 'verification SQL must prove whitespace-padded args_digest');
  assert.match(verificationSql, /leaves priority urgent \(monotonic\)/i, 'verification SQL must prove priority monotonicity');
});

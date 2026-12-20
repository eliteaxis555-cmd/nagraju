// Zero-dependency static contract tests for Phase 5 migration 013 and the
// rolled-back verification SQL (UI-01, UI-14, CALLER-06, PRIV-05, TICKET-05,
// TICKET-08, SEC-01, SEC-04).
// Run with: node --test tests/phase5-migration-static.test.mjs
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

const migration013Path = 'supabase/migrations/013_dashboard_operations.sql';
const verificationPath = 'supabase/tests/phase5_verification.sql';
const migration013 = read(migration013Path);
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
  '012_live_call.sql',
];

const phase5Objects = [
  'require_dashboard_actor',
  'set_contact_block',
  'add_contact_note',
  'override_lead_score',
  'erase_contact',
  'review_call',
  'update_ticket',
  'return_deactivated_assignee_tickets',
  'profiles_return_deactivated_tickets',
];

const serviceFunctions = [
  { name: 'require_dashboard_actor', sig: 'public.require_dashboard_actor(uuid, text[])' },
  { name: 'update_contact', sig: 'public.update_contact(uuid, uuid, jsonb)' },
  { name: 'set_contact_block', sig: 'public.set_contact_block(uuid, uuid, boolean, text)' },
  { name: 'add_contact_note', sig: 'public.add_contact_note(uuid, uuid, text)' },
  { name: 'override_lead_score', sig: 'public.override_lead_score(uuid, uuid, text, text)' },
  { name: 'erase_contact', sig: 'public.erase_contact(uuid, uuid, text)' },
  { name: 'review_call', sig: 'public.review_call(uuid, uuid, text, text, boolean, text)' },
  { name: 'update_ticket', sig: 'public.update_ticket(uuid, uuid, jsonb)' },
];

const allFunctionNames = [
  ...serviceFunctions.map((fn) => fn.name),
  'return_deactivated_assignee_tickets',
];

const knownErrorCodes = [
  'forbidden_actor',
  'contact_not_found',
  'call_not_found',
  'ticket_not_found',
  'invalid_payload',
  'invalid_action',
  'invalid_reason',
  'invalid_note',
  'invalid_outcome',
  'invalid_status',
  'invalid_ticket_transition',
  'invalid_ticket_close',
  'call_not_transferred',
];

const auditActions = [
  'contact_update',
  'contact_block',
  'contact_unblock',
  'contact_note_added',
  'score_override',
  'contact_erase',
  'call_outcome_override',
  'call_transfer_answered',
  'call_star',
  'ticket_update',
  'assignee_deactivated',
];

test('1. migration 013 is a new re-runnable file after frozen 001-012 and leaves them untouched', () => {
  assert.ok(existsSync(path.join(root, migration013Path)), '013_dashboard_operations.sql must exist');
  assert.ok(migration013.length > 0, '013_dashboard_operations.sql must be non-empty');
  assert.ok(existsSync(path.join(root, verificationPath)), 'phase5_verification.sql must exist');

  const files = readdirSync(path.join(root, 'supabase/migrations'));
  for (const name of frozenNames) {
    assert.ok(files.includes(name), `frozen migration ${name} must still exist`);
    const sql = read(`supabase/migrations/${name}`);
    for (const objectName of phase5Objects) {
      assert.ok(
        !sql.includes(objectName),
        `frozen migration ${name} must not contain Phase 5 object ${objectName}`,
      );
    }
    assert.ok(
      !/013_dashboard_operations/.test(sql),
      `frozen migration ${name} must not reference migration 013`,
    );
  }
  assert.ok(files.includes('013_dashboard_operations.sql'), '013 must exist in migrations directory');
  assert.match(migration013, /paste order:\s*13/i, '013 must declare paste order 13');
  assert.match(migration013, /after\s+012_live_call\.sql/i, '013 must say it runs after 012_live_call.sql');
  assert.match(migration013, /frozen\s+001-012\s+unchanged/i, '013 must note frozen 001-012 unchanged');
  assert.match(migration013, /re-runnable/i, '013 must carry a re-runnable header note');
  assert.match(
    migration013,
    /Expected result:\s*"Success\. No rows returned"/i,
    '013 must state the expected result',
  );
});

test('2. migration 013 defines nine SECURITY DEFINER functions with pinned empty search_path', () => {
  const declarations = migration013.match(/create or replace function public\./gi) ?? [];
  assert.equal(declarations.length, 9, 'expected exactly nine function declarations');

  for (const fnName of allFunctionNames) {
    const pattern = new RegExp(
      `create or replace function public\\.${fnName}\\([^)]*\\)\\s+returns\\s+[a-z.]+\\s+language plpgsql\\s+security definer\\s+set search_path = ''`,
      'i',
    );
    assert.match(
      migration013,
      pattern,
      `${fnName} must be SECURITY DEFINER plpgsql with pinned empty search_path`,
    );
  }

  assert.ok(
    !/security\s+invoker/i.test(stripSqlComments(migration013)),
    'migration 013 must not declare SECURITY INVOKER functions',
  );
  assert.equal(
    (migration013.match(/revoke all on function public\./g) ?? []).length,
    9,
    'all nine functions must revoke execute from public/anon/authenticated',
  );
});

test('3. migration 013 grants execute only to service_role for the eight dashboard functions and keeps the trigger private', () => {
  for (const fn of serviceFunctions) {
    assert.ok(
      migration013.includes(
        `revoke all on function ${fn.sig} from public, anon, authenticated;`,
      ),
      `${fn.name} execute must be revoked from public/anon/authenticated`,
    );
    assert.ok(
      migration013.includes(
        `grant execute on function ${fn.sig} to service_role;`,
      ),
      `${fn.name} execute must be granted only to service_role`,
    );
  }

  assert.ok(
    migration013.includes(
      'revoke all on function public.return_deactivated_assignee_tickets() from public, anon, authenticated;',
    ),
    'trigger function execute must be revoked from public/anon/authenticated',
  );
  assert.ok(
    !migration013.includes('grant execute on function public.return_deactivated_assignee_tickets'),
    'trigger function must not be user-executable',
  );

  const cleaned = stripSqlComments(migration013);
  assert.ok(
    !/grant\s+execute\b[^;]*\bto\b[^;]*\b(anon|authenticated)\b/i.test(cleaned),
    '013 must never grant execute to anon or authenticated',
  );
  assert.equal(
    (cleaned.match(/grant execute on function public\./g) ?? []).length,
    8,
    'only the eight dashboard service functions receive execute grants',
  );
});

test('4. migration 013 has no forbidden schema, scheduling, billing, secret or PII tokens', () => {
  const selfSource = read('tests/phase5-migration-static.test.mjs');
  const cleaned = stripSqlComments(migration013);

  for (const [label, pattern] of [
    ['create table', /create\s+table/i],
    ['alter table', /alter\s+table/i],
    ['add column', /add\s+column/i],
    ['drop table', /drop\s+table/i],
    ['truncate', /\btruncate\b/i],
    ['cron.schedule', /cron\.schedule/i],
    ['pg_cron', /pg_cron/i],
    ['cron.job', /cron\.job/i],
    ['provider', /\bprovider\b/i],
    ['cost', /\bcost\b/i],
    ['margin', /\bmargin\b/i],
    ['TODO', /\bTODO\b/],
    ['TBD', /\bTBD\b/],
    ['replica identity full', /replica\s+identity\s+full/i],
  ]) {
    assert.ok(!pattern.test(migration013), `migration 013 must not contain forbidden token: ${label}`);
  }
  assert.ok(
    !/cron\.schedule/i.test(cleaned) && !/alter\s+table/i.test(cleaned),
    'migration SQL body must not schedule jobs or alter tables',
  );

  for (const [name, text] of [
    ['013', migration013],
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
  for (const [name, text] of [
    ['013', migration013],
    ['verification SQL', verificationSql],
  ]) {
    assert.ok(!text.includes('.env.local'), `${name} must not reference env files`);
    assert.ok(
      !text.includes('SUPABASE_SERVICE_ROLE_KEY'),
      `${name} must not reference service-role env names`,
    );
  }
});

test('5. migration 013 implements the publication DO block, deactivation trigger and required semantics', () => {
  const cleaned = stripSqlComments(migration013);

  assert.ok(migration013.includes('pg_catalog.pg_publication'), 'publication DO block must check pg_publication');
  assert.ok(
    migration013.includes('pg_catalog.pg_publication_tables'),
    'publication DO block must check pg_publication_tables',
  );
  assert.match(
    migration013,
    /foreach v_table in array array\['calls', 'tickets', 'followups', 'wallet_entries'\] loop/i,
    'publication DO block must add calls, tickets, followups and wallet_entries only',
  );
  assert.ok(
    migration013.includes('alter publication supabase_realtime add table public.%I'),
    'publication DO block must add missing tables idempotently',
  );
  assert.ok(
    migration013.includes(
      'create publication supabase_realtime for table public.calls, public.tickets, public.followups, public.wallet_entries',
    ),
    'publication DO block must create supabase_realtime only when absent',
  );
  assert.ok(/if exists\s*\(/i.test(migration013), 'publication block must guard the exists branch');
  assert.ok(/if not exists\s*\(/i.test(migration013), 'publication block must guard each table add');
  assert.ok(
    !/replica\s+identity\s+full/i.test(migration013) && !/relreplident/i.test(cleaned),
    'migration must not set FULL replica identity',
  );

  assert.ok(
    migration013.includes('drop trigger if exists profiles_return_deactivated_tickets on public.profiles;'),
    'trigger must be dropped IF EXISTS before recreate',
  );
  assert.match(
    migration013,
    /create trigger profiles_return_deactivated_tickets\s+after update of active on public\.profiles\s+for each row\s+when \(old\.active is true and new\.active is false\)\s+execute function public\.return_deactivated_assignee_tickets\(\);/i,
    'deactivation trigger must be AFTER UPDATE OF active FOR EACH ROW WHEN old active true/new false',
  );

  for (const needle of [
    'forbidden_actor',
    'invalid_payload',
    'invalid_action',
    'invalid_reason',
    'invalid_note',
    'invalid_outcome',
    'invalid_status',
    'invalid_ticket_transition',
    'invalid_ticket_close',
    'call_not_transferred',
    'contact_not_found',
    'call_not_found',
    'ticket_not_found',
    "'info_given'",
    "'ticket_created'",
    "'callback_requested'",
    "'visit_planned'",
    "'transferred'",
    "'message_taken'",
    "'abandoned'",
    "'spam'",
    "'other'",
    "'won', 'lost', 'no_response'",
    "'remote_not_stored'",
    "'Contact erased'",
    'human_override',
    'first_response_at',
    'resolved_at',
    'wallet_entries',
    'webhook_events',
    'tool_requests',
    'ticket_events',
    'notifications',
    'supabase_realtime',
    'update of active',
  ]) {
    assert.ok(
      migration013.includes(needle),
      `migration 013 must contain required definition: ${needle}`,
    );
  }

  for (const action of auditActions) {
    assert.ok(
      migration013.includes(`'${action}'`),
      `migration 013 must use audit/event action ${action}`,
    );
  }

  assert.match(migration013, /forward[- ]skip|forward skipping/i, 'transition comment must document forward-skip contract');
  assert.match(migration013, /no backward/i, 'transition comment must document no backward transitions');
  assert.ok(
    /open.*in_progress.*waiting_customer.*resolved/i.test(migration013),
    'ticket status labels must appear in acceptance/flow order',
  );

  // PII-free audit: erase nulls/clears ticket summary to the fixed placeholder
  // and detaches wallet call_id instead of deleting the ledger row.
  assert.ok(cleaned.includes("summary = 'Contact erased'"), 'erase must anonymise ticket summary');
  assert.ok(cleaned.includes("details = '{}'::jsonb"), 'erase must clear ticket details');
  assert.ok(cleaned.includes('set call_id = null'), 'erase must detach wallet_entries.call_id');
  assert.ok(/delete from public\.contacts c/i.test(cleaned), 'erase must delete the contact row');
  assert.ok(/delete from public\.calls c/i.test(cleaned), 'erase must delete calls');
  assert.ok(/delete from public\.contact_notes cn/i.test(cleaned), 'erase must delete contact notes');
  assert.ok(/delete from public\.followups f/i.test(cleaned), 'erase must delete followups');
  assert.match(
    cleaned,
    /p_patch \? 'outcome' or p_patch \? 'resolution_note'[\s\S]{0,180}v_new_status <> 'closed' or v_old\.type <> 'estimate_request'/i,
    'update_ticket must reject outcome/resolution_note outside closed estimate tickets',
  );
  assert.ok(
    /te\.ticket_id = any \(v_ticket_ids\)\s+or te\.call_id = any \(v_call_ids\)/i.test(cleaned),
    'erase must clear ticket_events body/call_id for linked tickets and calls',
  );
  const triggerStart = cleaned.search(
    /create or replace function public\.return_deactivated_assignee_tickets\(\)/i,
  );
  const triggerEnd = cleaned.search(/drop trigger if exists profiles_return_deactivated_tickets/i);
  assert.ok(
    triggerStart >= 0 && triggerEnd > triggerStart,
    'deactivation trigger function body must exist before the drop trigger statement',
  );
  const triggerBody = cleaned.slice(triggerStart, triggerEnd);
  assert.match(
    triggerBody,
    /for v_ticket in\s+select t\.id, t\.number\s+from public\.tickets t\s+where t\.assigned_to = new\.id\s+and t\.status <> 'closed'/i,
    'deactivation trigger must select non-closed tickets assigned to the deactivated profile',
  );
  assert.match(
    triggerBody,
    /update public\.tickets t\s+set assigned_to = null,\s*updated_at = now\(\)\s+where t\.id = v_ticket\.id;/i,
    'deactivation trigger must clear assigned_to for each returned ticket',
  );
  assert.ok(
    !/v_device|v_contact/i.test(triggerBody),
    'deactivation trigger assertion must be scoped to its own function body',
  );
});

test('6. verification SQL is rollback-only, synthetic-only and DO-block wrapped', () => {
  assert.match(verificationSql, /NOT A MIGRATION/i);
  assert.match(verificationSql, /13_dashboard_operations\.sql/i);
  assert.match(verificationSql, /rollback/i);

  const cleaned = stripSqlComments(verificationSql);
  const nonEmpty = cleaned.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  assert.equal(nonEmpty[0], 'begin;', 'first SQL statement must be begin;');
  assert.equal(nonEmpty[nonEmpty.length - 1], 'rollback;', 'last SQL statement must be rollback;');
  assert.equal((cleaned.match(/^\s*begin\s*;/gim) || []).length, 1, 'exactly one begin;');
  assert.equal((cleaned.match(/^\s*rollback\s*;/gim) || []).length, 1, 'exactly one rollback;');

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
  assert.ok(passCount >= 80, `expected many PASS notices, got ${passCount}`);
  assert.ok(
    (verificationSql.match(/\bdo \$\$/gi) || []).length >= 11,
    'expected eleven DO blocks',
  );
  assert.ok(
    (verificationSql.match(/--\s*Expected output:/gi) || []).length >= 10,
    'expected an Expected output comment per section',
  );
});

test('7. verification SQL has zero bare DDL/DML lines outside DO blocks', () => {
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

test('8. verification SQL proves every function, trigger, publication, error, audit action, erase/review/ticket/deactivation invariant', () => {
  for (const fnName of allFunctionNames) {
    assert.ok(verificationSql.includes(fnName), `verification SQL must exercise ${fnName}`);
  }
  for (const code of knownErrorCodes) {
    assert.ok(verificationSql.includes(code), `verification SQL must assert ${code}`);
  }
  for (const action of auditActions) {
    assert.ok(verificationSql.includes(action), `verification SQL must assert audit action ${action}`);
  }

  for (const needle of [
    'NOT A MIGRATION',
    'supabase_realtime',
    'pg_publication_tables',
    'relreplident',
    'has_function_privilege',
    'prosecdef',
    'search_path',
    'profiles_return_deactivated_tickets',
    'profiles_return_deactivated_tickets trigger exists',
    'supabase_realtime publication includes',
    'existing RLS policy',
    'remote_not_stored',
    'Contact erased',
    'update_ticket open -> in_progress',
    'deactivation trigger returns',
    'contact_erase audit records',
    'erase_contact preserves the wallet ledger sum',
    'erase_contact nulls ticket_events body and call_id',
    'erase_contact deletes raw webhook_events rows for the erased interaction',
    'erase_contact deletes tool_requests rows for the erased interaction',
    'review_call correct_outcome updates outcome',
    'review_call correct_outcome to transferred sets derived transferred true',
    'review_call correct_outcome with CALL_TRANSFER end_reason keeps transferred true',
    'review_call correct_outcome away from transferred clears transferred and transfer_answered',
    'review_call rejects transfer_answered on a non-transferred call with call_not_transferred',
    'review_call transfer_answered true updates call',
    'call_star audit records star transition',
    'update_ticket rejects open -> closed with invalid_ticket_transition',
    'update_ticket rejects backward transition resolved -> in_progress',
    'update_ticket rejects closed -> open with invalid_ticket_transition',
    'forward-skip transition open -> resolved accepted',
    'forward-skip transition in_progress -> resolved accepted',
    'estimate_request close without outcome/resolution_note raises invalid_ticket_close',
    'estimate_request close with lost outcome accepted',
    'estimate_request close with no_response outcome accepted',
    'update_ticket rejects outcome on an open estimate ticket with invalid_ticket_close',
    'update_ticket rejects resolution_note on an open estimate ticket with invalid_ticket_close',
    'update_ticket rejects outcome on an open complaint ticket with invalid_ticket_close',
    'update_ticket rejects resolution_note on an open complaint ticket with invalid_ticket_close',
    'update_ticket rejects outcome/resolution_note on a non-estimate close with invalid_ticket_close',
    'non-estimate ticket close without outcome is allowed',
    'agent can update a ticket assigned to themselves',
    'agent cannot update an unassigned ticket',
    'viewer cannot update tickets',
    'assignee_deactivated',
    'no assignee_deactivated notification is marked sent',
    'ticket_update audit rows contain no summary/details/note body or phone text',
    'contact_update audit before/after carry no name/email/alias/phone text',
    'contact_note_added audit stores body length only',
    'score_override audit records lock action',
    'Synthetic',
    'Expected output',
    'rollback;',
    'begin;',
  ]) {
    assert.ok(verificationSql.includes(needle), `verification SQL must prove: ${needle}`);
  }
});

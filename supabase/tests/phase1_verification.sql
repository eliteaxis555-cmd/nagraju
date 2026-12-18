-- ============================================================================
-- Phase 1 verification snippets - migrations 001-009 scope
--
-- NOT A MIGRATION. Run this file manually in Supabase Dashboard -> SQL Editor
-- AFTER pasting all nine migrations 001-009 in the runbook order. Never add it
-- to the migration paste order. All nine migrations are guarded and
-- re-runnable; sections 1-27 below cover the 001-009 objects (extensions,
-- enums, tables, helpers, idempotency guards, monotonic trigger, RLS/grants,
-- masked views, profiles guard and seed rows).
--
-- Everything runs inside one BEGIN ... ROLLBACK transaction; the final
-- ROLLBACK discards the transaction so the run leaves no data behind. Probe
-- rows and throwaway auth users/profiles created inside the transaction are
-- rolled back too. Each snippet is preceded by its expected output.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Extensions present in schema `extensions`
-- Expected output: 3 rows (pg_net, pg_cron, pgcrypto), schema_name = 'extensions'
-- ----------------------------------------------------------------------------
select e.extname, e.extversion, n.nspname as schema_name
from pg_extension e
join pg_namespace n on n.oid = e.extnamespace
where e.extname in ('pgcrypto', 'pg_cron', 'pg_net')
order by e.extname;

-- ----------------------------------------------------------------------------
-- 2. Six section-5 enum types present in schema `public`
-- Expected output: 6 rows: followup_kind, followup_status, score_band,
-- ticket_priority, ticket_status, user_role
-- ----------------------------------------------------------------------------
select t.typname, array_agg(en.enumlabel order by en.enumsortorder) as labels
from pg_type t
join pg_namespace n on n.oid = t.typnamespace
join pg_enum en on en.enumtypid = t.oid
where n.nspname = 'public'
  and t.typname in (
    'user_role', 'score_band', 'ticket_status',
    'ticket_priority', 'followup_kind', 'followup_status'
  )
group by t.typname
order by t.typname;

-- ----------------------------------------------------------------------------
-- 3. Core tables present in schema `public`
-- Expected output: 3 rows: contacts, profiles, settings
-- ----------------------------------------------------------------------------
select table_name
from information_schema.tables
where table_schema = 'public'
  and table_name in ('profiles', 'settings', 'contacts')
order by table_name;

-- ----------------------------------------------------------------------------
-- 4. Row level security enabled on all three core tables
-- Expected output: 3 rows (contacts, profiles, settings), relrowsecurity = true
-- ----------------------------------------------------------------------------
select c.relname, c.relrowsecurity
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relname in ('profiles', 'settings', 'contacts')
order by c.relname;

-- ----------------------------------------------------------------------------
-- 5. anon has no privileges on the three core tables, and authenticated holds
-- only the post-006 least-privilege grants (D-13)
-- Expected output: two 3-row result sets -
--   Result set 1 (anon): 3 rows (contacts, profiles, settings), every can_*
--     column = false (can_select = false, can_insert = false,
--     can_update = false, can_delete = false)
--   Result set 2 (authenticated): 3 rows -
--     profiles: can_select = true, can_insert = false, can_update = true,
--       can_delete = false (SELECT + UPDATE only)
--     settings: can_select = true, can_insert = true, can_update = true,
--       can_delete = true
--     contacts: can_select = true, can_insert = true, can_update = true,
--       can_delete = true
-- ----------------------------------------------------------------------------
select t.table_name,
       'anon' as role_name,
       has_table_privilege('anon', 'public.' || t.table_name, 'SELECT') as can_select,
       has_table_privilege('anon', 'public.' || t.table_name, 'INSERT') as can_insert,
       has_table_privilege('anon', 'public.' || t.table_name, 'UPDATE') as can_update,
       has_table_privilege('anon', 'public.' || t.table_name, 'DELETE') as can_delete
from unnest(array['profiles', 'settings', 'contacts']) as t(table_name)
order by t.table_name;

select t.table_name,
       'authenticated' as role_name,
       has_table_privilege('authenticated', 'public.' || t.table_name, 'SELECT') as can_select,
       has_table_privilege('authenticated', 'public.' || t.table_name, 'INSERT') as can_insert,
       has_table_privilege('authenticated', 'public.' || t.table_name, 'UPDATE') as can_update,
       has_table_privilege('authenticated', 'public.' || t.table_name, 'DELETE') as can_delete
from unnest(array['profiles', 'settings', 'contacts']) as t(table_name)
order by t.table_name;

-- ----------------------------------------------------------------------------
-- 6. contacts carries CALLER-03 shape plus D-12 visit_planned/last_event_at
-- Expected output: 23 rows (one per listed column); score column_default = '0';
-- band is nullable; visit_planned is NOT NULL with default false
-- ----------------------------------------------------------------------------
select column_name, data_type, is_nullable, column_default
from information_schema.columns
where table_schema = 'public'
  and table_name = 'contacts'
  and column_name in (
    'id', 'phone_e164', 'name', 'email', 'language', 'aliases', 'tags',
    'custom', 'is_vip', 'blocked', 'block_reason', 'do_not_call', 'call_count',
    'last_call_at', 'last_summary', 'lead_status', 'score', 'band',
    'score_locked', 'score_breakdown', 'visit_planned', 'last_event_at',
    'created_at'
  )
order by ordinal_position;

-- ----------------------------------------------------------------------------
-- 7. Helpers are SECURITY DEFINER with a pinned empty search_path
-- Expected output: 2 rows (current_profile_role, is_active_user),
-- prosecdef = true, proconfig shows the pinned search_path setting
-- ----------------------------------------------------------------------------
select p.proname, p.prosecdef, p.proconfig
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in ('current_profile_role', 'is_active_user')
order by p.proname;

-- ----------------------------------------------------------------------------
-- 8. Helper smoke: no-profile caller (SQL Editor / auth.uid() IS NULL)
-- Expected output: one row: role = NULL, active = false; no error raised,
-- proving the SECURITY DEFINER helpers evaluate without recursive RLS.
-- (The role-simulated profiles/contacts read proving no recursive-RLS error
-- lands with the 006 policies in Plan 01-03.)
-- ----------------------------------------------------------------------------
select public.current_profile_role() as role, public.is_active_user() as active;

-- ----------------------------------------------------------------------------
-- 9. Duplicate tool_requests insert rejected by the unique guard (D-12, TICKET-10)
-- Expected output: NOTICE:  PASS: duplicate tool_requests insert rejected
-- (SQLSTATE 23505 / unique_violation naming tool_requests_idempotency_key),
-- proving tool_requests (interaction_id, tool, args_digest) is enforced
-- in-database. DML runs through dynamic EXECUTE inside DO blocks so the whole
-- file stays rollback-only with no bare DML lines.
-- ----------------------------------------------------------------------------
do $$
begin
  execute 'insert into public.tool_requests (tool, interaction_id, args_digest) '
       || 'values (''probe_tool'', ''probe-interaction-1'', ''probe-digest-1'')';
  begin
    execute 'insert into public.tool_requests (tool, interaction_id, args_digest) '
         || 'values (''probe_tool'', ''probe-interaction-1'', ''probe-digest-1'')';
    raise exception 'FAIL: duplicate tool_requests insert unexpectedly succeeded';
  exception when unique_violation then
    raise notice 'PASS: duplicate tool_requests insert rejected (SQLSTATE % / %; %)',
      sqlstate, 'unique_violation', sqlerrm;
  end;
end
$$;

-- ----------------------------------------------------------------------------
-- 10. Ticket uniqueness: NULL source_call_id pair allowed, duplicate non-null
-- (source_call_id, type) rejected by one_ticket_per_call_type (TICKET-10)
-- Expected output: two NOTICEs -
--   PASS: two NULL source_call_id tickets insert without colliding
--   PASS: duplicate non-null (source_call_id, type) ticket rejected (... one_ticket_per_call_type)
-- (a throwaway call row is created inside the transaction and rolled back).
-- ----------------------------------------------------------------------------
do $$
declare
  probe_call_id uuid := gen_random_uuid();
begin
  execute 'insert into public.calls (id, direction, interaction_id) '
       || 'values ($1, ''inbound'', ''probe-call-ticket-1'')'
    using probe_call_id;

  execute 'insert into public.tickets (type, summary, source) '
       || 'values (''product_followup'', ''probe null-source ticket A'', ''tool'')';
  execute 'insert into public.tickets (type, summary, source) '
       || 'values (''product_followup'', ''probe null-source ticket B'', ''post_call'')';
  raise notice 'PASS: two NULL source_call_id tickets insert without colliding';

  execute 'insert into public.tickets (source_call_id, type, summary, source) '
       || 'values ($1, ''product_followup'', ''probe linked ticket 1'', ''tool'')'
    using probe_call_id;
  begin
    execute 'insert into public.tickets (source_call_id, type, summary, source) '
         || 'values ($1, ''product_followup'', ''probe linked ticket 2'', ''post_call'')'
      using probe_call_id;
    raise exception 'FAIL: duplicate non-null (source_call_id, type) ticket unexpectedly succeeded';
  exception when unique_violation then
    raise notice 'PASS: duplicate non-null (source_call_id, type) ticket rejected (%) - one_ticket_per_call_type',
      sqlerrm;
  end;
end
$$;

-- ----------------------------------------------------------------------------
-- 11. Second open callback follow-up rejected by one_open_callback (FOLLOW-03)
-- Expected output: NOTICE:  PASS: second open callback rejected (... one_open_callback)
-- Residual risk (documented, per plan): a callback follow-up with NULL
-- contact_id (withheld caller who left a callback number) is not constrained
-- by this partial index because NULLs are distinct; Phase 3 supersede logic
-- owns the NULL-contact path.
-- ----------------------------------------------------------------------------
do $$
declare
  probe_contact_id uuid := gen_random_uuid();
begin
  execute 'insert into public.contacts (id, phone_e164, name) '
       || 'values ($1, ''+919999900011'', ''Probe Callback'')'
    using probe_contact_id;
  execute 'insert into public.followups (contact_id, kind, status, mode, requested_text) '
       || 'values ($1, ''callback'', ''scheduled'', ''manual'', ''call me back at 5pm'')'
    using probe_contact_id;
  begin
    execute 'insert into public.followups (contact_id, kind, status, mode, requested_text) '
         || 'values ($1, ''callback'', ''scheduled'', ''manual'', ''second callback request'')'
      using probe_contact_id;
    raise exception 'FAIL: second open callback follow-up unexpectedly succeeded';
  exception when unique_violation then
    raise notice 'PASS: second open callback rejected (%) - one_open_callback', sqlerrm;
  end;
end
$$;

-- ----------------------------------------------------------------------------
-- 12. Contact phone uniqueness: duplicate phone rejected, withheld NULL pair
-- allowed (CALLER-03)
-- Expected output: two NOTICEs -
--   PASS: duplicate contacts.phone_e164 rejected (... contacts_phone_e164_key)
--   PASS: two withheld contacts with NULL phone_e164 insert without colliding
-- ----------------------------------------------------------------------------
do $$
begin
  execute 'insert into public.contacts (phone_e164, name) '
       || 'values (''+919999900012'', ''Probe Phone First'')';
  begin
    execute 'insert into public.contacts (phone_e164, name) '
         || 'values (''+919999900012'', ''Probe Phone Duplicate'')';
    raise exception 'FAIL: duplicate contacts.phone_e164 unexpectedly succeeded';
  exception when unique_violation then
    raise notice 'PASS: duplicate contacts.phone_e164 rejected (%)', sqlerrm;
  end;

  execute 'insert into public.contacts (phone_e164, name) '
       || 'values (null, ''Probe Withheld A'')';
  execute 'insert into public.contacts (phone_e164, name) '
       || 'values (null, ''Probe Withheld B'')';
  raise notice 'PASS: two withheld contacts with NULL phone_e164 insert without colliding';
end
$$;

-- ----------------------------------------------------------------------------
-- 13. Second wallet_entries row with the same call_id rejected by the unique
-- call_id foreign key (TICKET-10 replay-safe wallet)
-- Expected output: NOTICE:  PASS: duplicate wallet_entries.call_id rejected
-- (... wallet_entries_call_id_key)
-- ----------------------------------------------------------------------------
do $$
declare
  probe_call_id uuid := gen_random_uuid();
begin
  execute 'insert into public.calls (id, direction, interaction_id) '
       || 'values ($1, ''inbound'', ''probe-call-wallet-1'')'
    using probe_call_id;
  execute 'insert into public.wallet_entries (kind, amount, call_id) '
       || 'values (''usage'', -1.00, $1)'
    using probe_call_id;
  begin
    execute 'insert into public.wallet_entries (kind, amount, call_id) '
         || 'values (''usage'', -1.00, $1)'
      using probe_call_id;
    raise exception 'FAIL: second wallet entry for the same call_id unexpectedly succeeded';
  exception when unique_violation then
    raise notice 'PASS: duplicate wallet_entries.call_id rejected (%)', sqlerrm;
  end;
end
$$;

-- ----------------------------------------------------------------------------
-- 14. Monotonic last_event_at guard on calls and contacts: a backwards
-- (earlier) last_event_at update leaves the guarded fields unchanged (D-12)
-- Expected output: NOTICEs -
--   monotonic guard: ignoring stale last_event_at ... on calls (row kept unchanged)
--   PASS: backwards last_event_at update left calls fields unchanged
--   monotonic guard: ignoring stale last_event_at ... on contacts (row kept unchanged)
--   PASS: backwards last_event_at update left contacts fields unchanged
-- ----------------------------------------------------------------------------
do $$
declare
  probe_call_id uuid := gen_random_uuid();
  kept_summary text;
  kept_last_event_at timestamptz;
  kept_contact_name text;
begin
  execute 'insert into public.calls (id, direction, interaction_id, summary, last_event_at) '
       || 'values ($1, ''inbound'', ''probe-call-monotonic-1'', ''newer summary'', '
       || 'timestamptz ''2026-12-17 10:00:00+00'')'
    using probe_call_id;

  execute 'update public.calls set summary = ''stale overwrite'', '
       || 'last_event_at = timestamptz ''2026-12-17 09:00:00+00'' '
       || 'where id = $1'
    using probe_call_id;

  select summary, last_event_at
    into kept_summary, kept_last_event_at
    from public.calls
   where id = probe_call_id;
  if kept_summary = 'newer summary'
     and kept_last_event_at = timestamptz '2026-12-17 10:00:00+00' then
    raise notice 'PASS: backwards last_event_at update left calls fields unchanged';
  else
    raise exception 'FAIL: stale calls update moved fields backwards (summary=%, last_event_at=%)',
      kept_summary, kept_last_event_at;
  end if;

  execute 'insert into public.contacts (phone_e164, name, last_event_at) '
       || 'values (''+919999900014'', ''Newer Contact Name'', '
       || 'timestamptz ''2026-12-17 10:00:00+00'')';

  execute 'update public.contacts set name = ''Stale Contact Overwrite'', '
       || 'last_event_at = timestamptz ''2026-12-17 09:00:00+00'' '
       || 'where phone_e164 = ''+919999900014''';

  select name
    into kept_contact_name
    from public.contacts
   where phone_e164 = '+919999900014';
  if kept_contact_name = 'Newer Contact Name' then
    raise notice 'PASS: backwards last_event_at update left contacts fields unchanged';
  else
    raise exception 'FAIL: stale contacts update moved fields backwards (%)', kept_contact_name;
  end if;
end
$$;

-- ============================================================================
-- RLS / MASKING ATTACKER-SHAPED PROOFS (Plan 01-03; SEC-01, SEC-02, D-13)
--
-- Sections 15-22 run inside the same BEGIN ... ROLLBACK transaction as
-- sections 1-14. The fixture block below creates throwaway auth users and
-- profiles (active viewer, inactive, manager, agent) plus a contact, call,
-- follow-up, two tickets, a webhook_events row and a tool_requests row; all of
-- it is discarded by the final ROLLBACK so the run leaves no residue (D-03).
--
-- Role simulation: RESET ROLE -> SELECT set_config('request.jwt.claims', ...,
-- true) -> SET LOCAL ROLE authenticated (or anon) -> DO block -> RESET ROLE.
-- The set_config SELECT lines are setup only (each returns one row); every
-- assertion prints a PASS notice or raises FAIL. The real SQL Editor session
-- bypasses RLS only while the fixtures are created.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- RLS fixture setup (inside the transaction; discarded by the final ROLLBACK)
-- Expected output: NOTICE:  PASS: RLS fixtures created (profiles viewer,
-- inactive, manager, agent + contact/call/followup/tickets/webhook/tool rows)
-- ----------------------------------------------------------------------------
do $$
begin
  execute $q$insert into auth.users (id, email) values ('00000000-0000-4000-8000-000000000101', 'probe-rls-viewer@example.invalid')$q$;
  execute $q$insert into auth.users (id, email) values ('00000000-0000-4000-8000-000000000102', 'probe-rls-inactive@example.invalid')$q$;
  execute $q$insert into auth.users (id, email) values ('00000000-0000-4000-8000-000000000103', 'probe-rls-manager@example.invalid')$q$;
  execute $q$insert into auth.users (id, email) values ('00000000-0000-4000-8000-000000000104', 'probe-rls-agent@example.invalid')$q$;

  execute $q$insert into public.profiles (id, full_name, role, active) values ('00000000-0000-4000-8000-000000000101', 'RLS Probe Viewer', 'viewer', true)$q$;
  execute $q$insert into public.profiles (id, full_name, role, active) values ('00000000-0000-4000-8000-000000000102', 'RLS Probe Inactive', 'viewer', false)$q$;
  execute $q$insert into public.profiles (id, full_name, role, active) values ('00000000-0000-4000-8000-000000000103', 'RLS Probe Manager', 'manager', true)$q$;
  execute $q$insert into public.profiles (id, full_name, role, active) values ('00000000-0000-4000-8000-000000000104', 'RLS Probe Agent', 'agent', true)$q$;

  execute $q$insert into public.contacts (id, phone_e164, name, custom, score_breakdown) values ('00000000-0000-4000-8000-000000000201', '+919876543210', 'RLS Probe Contact', '{"phone":"+919876543210","note":"keep","phones":["+919876543210"],"callback_number":9876543210,"alternate_phone":"(040) 2755 1234","callback_requested":"yes","caller_name":"Ravi"}'::jsonb, '{"callback_number":"+919876543210","points":45}'::jsonb)$q$;
  execute $q$insert into public.calls (id, direction, interaction_id, contact_id, phone_e164, dialed_number, variables) values ('00000000-0000-4000-8000-000000000202', 'outbound', 'probe-rls-call-1', '00000000-0000-4000-8000-000000000201', '+919876543210', '+919800001234', '{"callback_number":"+919876543210","phone":"+919800001234","note":"keep-me","nested":{"mobile":"+919876543210","count":3}}'::jsonb)$q$;
  execute $q$insert into public.followups (id, contact_id, kind, status, mode, phone_e164) values ('00000000-0000-4000-8000-000000000203', '00000000-0000-4000-8000-000000000201', 'manual', 'scheduled', 'manual', '+919876543210')$q$;

  execute $q$insert into public.tickets (id, type, summary, source, assigned_to) values ('00000000-0000-4000-8000-000000000204', 'other', 'RLS probe assigned ticket', 'manual', '00000000-0000-4000-8000-000000000104')$q$;
  execute $q$insert into public.tickets (id, type, summary, source, assigned_to) values ('00000000-0000-4000-8000-000000000205', 'other', 'RLS probe unassigned ticket', 'manual', null)$q$;

  execute $q$insert into public.webhook_events (source, interaction_id, payload) values ('probe-rls', 'probe-rls-webhook-1', '{"phone":"+919876543210","transcript":"probe"}'::jsonb)$q$;
  execute $q$insert into public.tool_requests (tool, interaction_id, args_digest, request, response) values ('probe_tool', 'probe-rls-tool-1', 'probe-rls-digest-1', '{"callback_number":"+919876543210"}'::jsonb, '{"ok":true}'::jsonb)$q$;

  raise notice 'PASS: RLS fixtures created (profiles viewer, inactive, manager, agent + contact/call/followup/tickets/webhook/tool rows)';
end
$$;

-- ----------------------------------------------------------------------------
-- 15. Anon denied: SELECT on contacts, calls, v_wallet and masked views
-- requires privileges anon does not hold
-- Expected output: NOTICEs -
--   PASS: anon SELECT on contacts denied (permission denied ...)
--   PASS: anon SELECT on calls denied (permission denied ...)
--   PASS: anon SELECT on v_wallet denied (permission denied ...)
--   PASS: anon SELECT on v_contacts_masked denied (permission denied ...)
-- ----------------------------------------------------------------------------
reset role;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
do $$
begin
  begin
    perform count(*) from public.contacts;
    raise exception 'FAIL: anon SELECT on contacts unexpectedly succeeded';
  exception when insufficient_privilege then
    raise notice 'PASS: anon SELECT on contacts denied (%)', sqlerrm;
  end;
  begin
    perform count(*) from public.calls;
    raise exception 'FAIL: anon SELECT on calls unexpectedly succeeded';
  exception when insufficient_privilege then
    raise notice 'PASS: anon SELECT on calls denied (%)', sqlerrm;
  end;
  begin
    perform count(*) from public.v_wallet;
    raise exception 'FAIL: anon SELECT on v_wallet unexpectedly succeeded';
  exception when insufficient_privilege then
    raise notice 'PASS: anon SELECT on v_wallet denied (%)', sqlerrm;
  end;
  begin
    perform count(*) from public.v_contacts_masked;
    raise exception 'FAIL: anon SELECT on v_contacts_masked unexpectedly succeeded';
  exception when insufficient_privilege then
    raise notice 'PASS: anon SELECT on v_contacts_masked denied (%)', sqlerrm;
  end;
end
$$;
reset role;
select set_config('request.jwt.claims', '', true);

-- ----------------------------------------------------------------------------
-- 16. Inactive profile denied: rolled-back inactive profile reads zero rows
-- from the contacts base table and from v_contacts_masked (no grace window)
-- Expected output: NOTICEs -
--   PASS: inactive profile read zero rows from contacts base table
--   PASS: inactive profile read zero rows from v_contacts_masked
-- ----------------------------------------------------------------------------
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000102","role":"authenticated"}', true);
set local role authenticated;
do $$
declare
  v_count bigint;
begin
  select count(*) into v_count from public.contacts;
  if v_count = 0 then
    raise notice 'PASS: inactive profile read zero rows from contacts base table';
  else
    raise exception 'FAIL: inactive profile read % contacts rows', v_count;
  end if;

  select count(*) into v_count from public.v_contacts_masked;
  if v_count = 0 then
    raise notice 'PASS: inactive profile read zero rows from v_contacts_masked';
  else
    raise exception 'FAIL: inactive profile read % v_contacts_masked rows', v_count;
  end if;
end
$$;
reset role;
select set_config('request.jwt.claims', '', true);

-- ----------------------------------------------------------------------------
-- 17. Raw viewer base-table SELECT denied (contacts/calls/followups/webhook_events/tool_requests):
-- zero rows each, while a manager reads the raw payload tables
-- Expected output: viewer session NOTICEs -
--   contacts: 0 rows; calls: 0 rows; followups: 0 rows;
--   webhook_events: 0 rows; tool_requests: 0 rows
--   PASS: raw viewer base-table SELECT denied on contacts (0 rows)
--   PASS: raw viewer base-table SELECT denied on calls (0 rows)
--   PASS: raw viewer base-table SELECT denied on followups (0 rows)
--   PASS: raw viewer base-table SELECT denied on webhook_events (0 rows)
--   PASS: raw viewer base-table SELECT denied on tool_requests (0 rows)
-- manager session NOTICEs -
--   PASS: manager base read of contacts succeeded
--   PASS: manager raw read of webhook_events succeeded
--   PASS: manager raw read of tool_requests succeeded
-- ----------------------------------------------------------------------------
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000101","role":"authenticated"}', true);
set local role authenticated;
do $$
declare
  v_rows bigint;
begin
  select count(*) into v_rows from (select phone_e164 from public.contacts) q;
  if v_rows = 0 then
    raise notice 'PASS: raw viewer base-table SELECT denied on contacts (0 rows)';
  else
    raise exception 'FAIL: raw viewer received % contacts phone_e164 rows', v_rows;
  end if;

  select count(*) into v_rows from (select phone_e164 from public.calls) q;
  if v_rows = 0 then
    raise notice 'PASS: raw viewer base-table SELECT denied on calls (0 rows)';
  else
    raise exception 'FAIL: raw viewer received % calls phone_e164 rows', v_rows;
  end if;

  select count(*) into v_rows from (select phone_e164 from public.followups) q;
  if v_rows = 0 then
    raise notice 'PASS: raw viewer base-table SELECT denied on followups (0 rows)';
  else
    raise exception 'FAIL: raw viewer received % followups phone_e164 rows', v_rows;
  end if;

  select count(*) into v_rows from (select payload from public.webhook_events) q;
  if v_rows = 0 then
    raise notice 'PASS: raw viewer base-table SELECT denied on webhook_events (0 rows)';
  else
    raise exception 'FAIL: raw viewer received % webhook_events payload rows', v_rows;
  end if;

  select count(*) into v_rows from (select request, response from public.tool_requests) q;
  if v_rows = 0 then
    raise notice 'PASS: raw viewer base-table SELECT denied on tool_requests (0 rows)';
  else
    raise exception 'FAIL: raw viewer received % tool_requests request rows', v_rows;
  end if;
end
$$;
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000103","role":"authenticated"}', true);
set local role authenticated;
do $$
declare
  v_contacts bigint;
  v_webhooks bigint;
  v_tools bigint;
begin
  select count(*) into v_contacts from public.contacts;
  if v_contacts > 0 then
    raise notice 'PASS: manager base read of contacts succeeded';
  else
    raise exception 'FAIL: manager read zero contacts rows';
  end if;

  select count(*) into v_webhooks from public.webhook_events;
  if v_webhooks > 0 then
    raise notice 'PASS: manager raw read of webhook_events succeeded';
  else
    raise exception 'FAIL: manager read zero webhook_events rows';
  end if;

  select count(*) into v_tools from public.tool_requests;
  if v_tools > 0 then
    raise notice 'PASS: manager raw read of tool_requests succeeded';
  else
    raise exception 'FAIL: manager read zero tool_requests rows';
  end if;
end
$$;
reset role;
select set_config('request.jwt.claims', '', true);

-- ----------------------------------------------------------------------------
-- 18. Viewer masked via views (dialed_number + variables via mask_viewer_jsonb)
-- and manager full via views: '+919876543210' -> 9 asterisks + 3210,
-- '+919800001234' -> 9 asterisks + 1234; numeric phone 9876543210 ->
-- 6 asterisks + 3210; '(040) 2755 1234' -> 11 asterisks + 1234. Phone-like
-- jsonb keys mask strings, arrays, nested values and numbers; non-phone-like
-- keys and non-phone-shaped text (callback_requested = 'yes',
-- caller_name = 'Ravi') pass through unchanged.
-- Expected output: viewer session NOTICEs -
--   PASS: viewer masked phone via v_contacts_masked
--   PASS: viewer masked custom via mask_viewer_jsonb in v_contacts_masked
--   PASS: viewer JSON masking covers phone arrays, numeric phones and leading-( values while non-phone fields pass through
--   PASS: viewer masked score_breakdown via mask_viewer_jsonb in v_contacts_masked
--   PASS: viewer masked phone via v_calls_masked
--   PASS: viewer masked dialed_number via v_calls_masked
--   PASS: viewer masked variables via mask_viewer_jsonb in v_calls_masked
--   PASS: viewer masked phone via v_followups_masked
-- manager session NOTICEs -
--   PASS: manager sees full contacts phone and custom via v_contacts_masked
--   PASS: manager sees full phone, dialed_number and variables via v_calls_masked
--   PASS: manager sees full phone via v_followups_masked
-- ----------------------------------------------------------------------------
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000101","role":"authenticated"}', true);
set local role authenticated;
do $$
declare
  v_phone text;
  v_dialed text;
  v_custom jsonb;
  v_breakdown jsonb;
  v_variables jsonb;
begin
  select phone_e164, custom, score_breakdown
    into v_phone, v_custom, v_breakdown
    from public.v_contacts_masked
   where id = '00000000-0000-4000-8000-000000000201';
  if v_phone = (repeat('*', 9) || '3210') then
    raise notice 'PASS: viewer masked phone via v_contacts_masked';
  else
    raise exception 'FAIL: viewer phone via v_contacts_masked was %', v_phone;
  end if;
  if (v_custom ->> 'phone') = (repeat('*', 9) || '3210')
     and (v_custom ->> 'note') = 'keep'
     and (v_custom -> 'phones' ->> 0) = (repeat('*', 9) || '3210')
     and (v_custom ->> 'callback_number') = (repeat('*', 6) || '3210')
     and (v_custom ->> 'alternate_phone') = (repeat('*', 11) || '1234')
     and (v_custom ->> 'callback_requested') = 'yes'
     and (v_custom ->> 'caller_name') = 'Ravi' then
    raise notice 'PASS: viewer masked custom via mask_viewer_jsonb in v_contacts_masked';
    raise notice 'PASS: viewer JSON masking covers phone arrays, numeric phones and leading-( values while non-phone fields pass through';
  else
    raise exception 'FAIL: viewer custom masking mismatch: %', v_custom;
  end if;
  if (v_breakdown ->> 'callback_number') = (repeat('*', 9) || '3210')
     and (v_breakdown ->> 'points') = '45' then
    raise notice 'PASS: viewer masked score_breakdown via mask_viewer_jsonb in v_contacts_masked';
  else
    raise exception 'FAIL: viewer score_breakdown masking mismatch: %', v_breakdown;
  end if;

  select phone_e164, dialed_number, variables
    into v_phone, v_dialed, v_variables
    from public.v_calls_masked
   where id = '00000000-0000-4000-8000-000000000202';
  if v_phone = (repeat('*', 9) || '3210') then
    raise notice 'PASS: viewer masked phone via v_calls_masked';
  else
    raise exception 'FAIL: viewer phone via v_calls_masked was %', v_phone;
  end if;
  if v_dialed = (repeat('*', 9) || '1234') then
    raise notice 'PASS: viewer masked dialed_number via v_calls_masked';
  else
    raise exception 'FAIL: viewer dialed_number via v_calls_masked was %', v_dialed;
  end if;
  if (v_variables ->> 'callback_number') = (repeat('*', 9) || '3210')
     and (v_variables ->> 'phone') = (repeat('*', 9) || '1234')
     and (v_variables ->> 'note') = 'keep-me'
     and (v_variables -> 'nested' ->> 'mobile') = (repeat('*', 9) || '3210')
     and (v_variables -> 'nested' ->> 'count') = '3' then
    raise notice 'PASS: viewer masked variables via mask_viewer_jsonb in v_calls_masked';
  else
    raise exception 'FAIL: viewer variables masking mismatch: %', v_variables;
  end if;

  select phone_e164
    into v_phone
    from public.v_followups_masked
   where id = '00000000-0000-4000-8000-000000000203';
  if v_phone = (repeat('*', 9) || '3210') then
    raise notice 'PASS: viewer masked phone via v_followups_masked';
  else
    raise exception 'FAIL: viewer phone via v_followups_masked was %', v_phone;
  end if;
end
$$;
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000103","role":"authenticated"}', true);
set local role authenticated;
do $$
declare
  v_phone text;
  v_dialed text;
  v_custom jsonb;
  v_variables jsonb;
begin
  select phone_e164, custom
    into v_phone, v_custom
    from public.v_contacts_masked
   where id = '00000000-0000-4000-8000-000000000201';
  if v_phone = '+919876543210'
     and (v_custom ->> 'phone') = '+919876543210'
     and (v_custom -> 'phones' ->> 0) = '+919876543210'
     and (v_custom ->> 'callback_number') = '9876543210'
     and (v_custom ->> 'alternate_phone') = '(040) 2755 1234' then
    raise notice 'PASS: manager sees full contacts phone and custom via v_contacts_masked';
  else
    raise exception 'FAIL: manager contacts view mismatch: phone %, custom %', v_phone, v_custom;
  end if;

  select phone_e164, dialed_number, variables
    into v_phone, v_dialed, v_variables
    from public.v_calls_masked
   where id = '00000000-0000-4000-8000-000000000202';
  if v_phone = '+919876543210'
     and v_dialed = '+919800001234'
     and (v_variables ->> 'callback_number') = '+919876543210'
     and (v_variables -> 'nested' ->> 'mobile') = '+919876543210' then
    raise notice 'PASS: manager sees full phone, dialed_number and variables via v_calls_masked';
  else
    raise exception 'FAIL: manager calls view mismatch: phone %, dialed %, variables %',
      v_phone, v_dialed, v_variables;
  end if;

  select phone_e164
    into v_phone
    from public.v_followups_masked
   where id = '00000000-0000-4000-8000-000000000203';
  if v_phone = '+919876543210' then
    raise notice 'PASS: manager sees full phone via v_followups_masked';
  else
    raise exception 'FAIL: manager followups view mismatch: phone %', v_phone;
  end if;
end
$$;
reset role;
select set_config('request.jwt.claims', '', true);

-- ----------------------------------------------------------------------------
-- 19. Role-simulated profiles read without recursion (no infinite-recursion
-- error from SECURITY DEFINER helpers evaluating inside policies)
-- Expected output: NOTICEs (and no "infinite recursion detected in policy"
-- error) -
--   PASS: no-recursion profiles read succeeded as active manager (own row = 1)
--   PASS: no-recursion contacts read succeeded as active manager
-- ----------------------------------------------------------------------------
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000103","role":"authenticated"}', true);
set local role authenticated;
do $$
declare
  v_own bigint;
  v_all bigint;
  v_contacts bigint;
begin
  select count(*) into v_own from public.profiles where id = auth.uid();
  select count(*) into v_all from public.profiles;
  if v_own = 1 and v_all >= 1 then
    raise notice 'PASS: no-recursion profiles read succeeded as active manager (own row = 1)';
  else
    raise exception 'FAIL: profiles read mismatch (own=%, all=%)', v_own, v_all;
  end if;

  select count(*) into v_contacts from public.contacts;
  if v_contacts > 0 then
    raise notice 'PASS: no-recursion contacts read succeeded as active manager';
  else
    raise exception 'FAIL: active manager read zero contacts rows';
  end if;
end
$$;
reset role;
select set_config('request.jwt.claims', '', true);

-- ----------------------------------------------------------------------------
-- 20. Agent assigned-only ticket update: an unassigned ticket update affects
-- zero rows; the assigned ticket updates normally
-- Expected output: NOTICEs -
--   PASS: agent update of unassigned ticket affected zero rows
--   PASS: agent update of assigned ticket affected one row
-- ----------------------------------------------------------------------------
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000104","role":"authenticated"}', true);
set local role authenticated;
do $$
declare
  v_rows bigint;
begin
  execute $q$update public.tickets set status = 'in_progress' where id = '00000000-0000-4000-8000-000000000205'$q$;
  get diagnostics v_rows = row_count;
  if v_rows = 0 then
    raise notice 'PASS: agent update of unassigned ticket affected zero rows';
  else
    raise exception 'FAIL: agent update of unassigned ticket affected % rows', v_rows;
  end if;

  execute $q$update public.tickets set status = 'in_progress' where id = '00000000-0000-4000-8000-000000000204'$q$;
  get diagnostics v_rows = row_count;
  if v_rows = 1 then
    raise notice 'PASS: agent update of assigned ticket affected one row';
  else
    raise exception 'FAIL: agent update of assigned ticket affected % rows', v_rows;
  end if;
end
$$;
reset role;
select set_config('request.jwt.claims', '', true);

-- ----------------------------------------------------------------------------
-- 21. Authenticated INSERT into service-role-only tables denied (calls/
-- wallet_entries/webhook_events/tool_requests): fails with a permission error
-- even with a valid manager JWT
-- Expected output: NOTICEs -
--   PASS: authenticated INSERT into calls denied (permission denied ...)
--   PASS: authenticated INSERT into wallet_entries denied (permission denied ...)
--   PASS: authenticated INSERT into webhook_events denied (permission denied ...)
--   PASS: authenticated INSERT into tool_requests denied (permission denied ...)
-- ----------------------------------------------------------------------------
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000103","role":"authenticated"}', true);
set local role authenticated;
do $$
begin
  begin
    execute $q$insert into public.calls (direction) values ('inbound')$q$;
    raise exception 'FAIL: authenticated INSERT into calls unexpectedly succeeded';
  exception when insufficient_privilege then
    raise notice 'PASS: authenticated INSERT into calls denied (%)', sqlerrm;
  end;
  begin
    execute $q$insert into public.wallet_entries (kind, amount) values ('topup', 1.00)$q$;
    raise exception 'FAIL: authenticated INSERT into wallet_entries unexpectedly succeeded';
  exception when insufficient_privilege then
    raise notice 'PASS: authenticated INSERT into wallet_entries denied (%)', sqlerrm;
  end;
  begin
    execute $q$insert into public.webhook_events (source, interaction_id, payload) values ('probe-rls', 'probe-rls-denied-write', '{}'::jsonb)$q$;
    raise exception 'FAIL: authenticated INSERT into webhook_events unexpectedly succeeded';
  exception when insufficient_privilege then
    raise notice 'PASS: authenticated INSERT into webhook_events denied (%)', sqlerrm;
  end;
  begin
    execute $q$insert into public.tool_requests (tool, interaction_id, args_digest) values ('probe_tool', 'probe-rls-denied-write', 'probe-rls-denied-digest')$q$;
    raise exception 'FAIL: authenticated INSERT into tool_requests unexpectedly succeeded';
  exception when insufficient_privilege then
    raise notice 'PASS: authenticated INSERT into tool_requests denied (%)', sqlerrm;
  end;
end
$$;
reset role;
select set_config('request.jwt.claims', '', true);

-- ----------------------------------------------------------------------------
-- 22. Profiles role guard: viewer self-update of role/active rejected while
-- own full_name update succeeds
-- Expected output: NOTICEs -
--   PASS: viewer self-update of profiles.role rejected (guard_profiles_privileged_columns: profiles privileged columns ...)
--   PASS: viewer self-update of profiles.active rejected (guard_profiles_privileged_columns: profiles privileged columns ...)
--   PASS: viewer self-update of own full_name succeeded
--   PASS: viewer own full_name persisted in profile row
-- ----------------------------------------------------------------------------
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000101","role":"authenticated"}', true);
set local role authenticated;
do $$
declare
  v_rows bigint;
  v_name text;
begin
  begin
    execute $q$update public.profiles set role = 'admin' where id = '00000000-0000-4000-8000-000000000101'$q$;
    raise exception 'FAIL: viewer self-update of profiles.role unexpectedly succeeded';
  exception when insufficient_privilege then
    raise notice 'PASS: viewer self-update of profiles.role rejected (guard_profiles_privileged_columns: %)', sqlerrm;
  end;
  begin
    execute $q$update public.profiles set active = false where id = '00000000-0000-4000-8000-000000000101'$q$;
    raise exception 'FAIL: viewer self-update of profiles.active unexpectedly succeeded';
  exception when insufficient_privilege then
    raise notice 'PASS: viewer self-update of profiles.active rejected (guard_profiles_privileged_columns: %)', sqlerrm;
  end;

  execute $q$update public.profiles set full_name = 'RLS Probe Viewer Renamed' where id = '00000000-0000-4000-8000-000000000101'$q$;
  get diagnostics v_rows = row_count;
  if v_rows = 1 then
    raise notice 'PASS: viewer self-update of own full_name succeeded';
  else
    raise exception 'FAIL: viewer own full_name update affected % rows', v_rows;
  end if;

  select full_name into v_name from public.profiles where id = '00000000-0000-4000-8000-000000000101';
  if v_name = 'RLS Probe Viewer Renamed' then
    raise notice 'PASS: viewer own full_name persisted in profile row';
  else
    raise exception 'FAIL: viewer own full_name remained %', v_name;
  end if;
end
$$;
reset role;
select set_config('request.jwt.claims', '', true);

-- ============================================================================
-- SEED VERIFICATION (Plan 01-04; D-03, D-09, D-10, D-11)
--
-- Sections 23-27 run inside the same BEGIN ... ROLLBACK transaction as
-- sections 1-22. Read-only SELECTs; each snippet is preceded by its expected
-- output. Seed rows come from 008_seed.sql, run last in the paste order.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 23. Seed counts after 008: branches = 4, catalog_items = 18, settings = 1
-- Expected output: one single-row result per query -
--   branches = 4
--   catalog_items = 18
--   settings = 1
-- ----------------------------------------------------------------------------
select count(*) as branches from public.branches;
select count(*) as catalog_items from public.catalog_items;
select count(*) as settings from public.settings;

-- ----------------------------------------------------------------------------
-- 24. settings row id = 1 carries the section-6 scoring weights + bands
-- Expected output: 1 row with id = 1, has_weights = true, has_bands = true,
--   house_construction = 45, purchase_visit = 50,
--   price_or_product_with_series = 30,
--   price_or_product_without_series = 20, branch_info = 5,
--   estimate_required = 20, visit_time_given = 15, quantity_given = 10,
--   talk_time_ge_60s = 10, repeat_caller_7d = 10;
--   hot_min = 70, warm_min = 40, cold_min = 1, closed = 0
-- ----------------------------------------------------------------------------
select
  id,
  scoring ? 'weights' as has_weights,
  scoring ? 'bands' as has_bands,
  (scoring -> 'weights' ->> 'house_construction')::int as house_construction,
  (scoring -> 'weights' ->> 'purchase_visit')::int as purchase_visit,
  (scoring -> 'weights' ->> 'price_or_product_with_series')::int as price_or_product_with_series,
  (scoring -> 'weights' ->> 'price_or_product_without_series')::int as price_or_product_without_series,
  (scoring -> 'weights' ->> 'branch_info')::int as branch_info,
  (scoring -> 'weights' ->> 'estimate_required')::int as estimate_required,
  (scoring -> 'weights' ->> 'visit_time_given')::int as visit_time_given,
  (scoring -> 'weights' ->> 'quantity_given')::int as quantity_given,
  (scoring -> 'weights' ->> 'talk_time_ge_60s')::int as talk_time_ge_60s,
  (scoring -> 'weights' ->> 'repeat_caller_7d')::int as repeat_caller_7d,
  (scoring -> 'bands' ->> 'hot_min')::int as hot_min,
  (scoring -> 'bands' ->> 'warm_min')::int as warm_min,
  (scoring -> 'bands' ->> 'cold_min')::int as cold_min,
  (scoring -> 'bands' ->> 'closed')::int as closed
from public.settings
where id = 1;

-- ----------------------------------------------------------------------------
-- 25. Every seeded branch and catalog row is flagged needs_confirmation = true
-- Expected output:
--   needs_confirmation_false_rows = 0
--   needs_confirmation_true_rows = 22 (4 branches + 18 catalog rows)
-- ----------------------------------------------------------------------------
select count(*) as needs_confirmation_false_rows
from (
  select needs_confirmation from public.branches
  union all
  select needs_confirmation from public.catalog_items
) as seeded
where needs_confirmation is distinct from true;

select count(*) as needs_confirmation_true_rows
from (
  select needs_confirmation from public.branches
  union all
  select needs_confirmation from public.catalog_items
) as seeded
where needs_confirmation is true;

-- ----------------------------------------------------------------------------
-- 26. Every seeded catalog row has price_unit NULL (branches have no
-- price_unit column per section 5); zero catalog rows have a non-null unit
-- Expected output: 1 row -
--   catalog_price_unit_non_null = 0
--   catalog_price_unit_null = 18
-- Second query: 1 row, table_name = catalog_items only (proving branches has
-- no price_unit column)
-- ----------------------------------------------------------------------------
select
  count(*) filter (where price_unit is not null) as catalog_price_unit_non_null,
  count(*) filter (where price_unit is null) as catalog_price_unit_null
from public.catalog_items;

select table_name
from information_schema.columns
where table_schema = 'public'
  and column_name = 'price_unit'
  and table_name in ('branches', 'catalog_items')
order by table_name;

-- ----------------------------------------------------------------------------
-- 27. D-10/D-11 empty tables stay empty: business_hours = 0, holidays = 0,
-- staff_directory = 0, rates = 0 (wallet zero until the client rate is agreed)
-- Expected output: 4 rows -
--   business_hours = 0, holidays = 0, staff_directory = 0, rates = 0
-- ----------------------------------------------------------------------------
select 'business_hours' as seed_group, count(*) as row_count from public.business_hours
union all
select 'holidays', count(*) from public.holidays
union all
select 'staff_directory', count(*) from public.staff_directory
union all
select 'rates', count(*) from public.rates
order by seed_group;

rollback;

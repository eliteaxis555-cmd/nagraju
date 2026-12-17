-- ============================================================================
-- Phase 1 verification snippets - core 001-002 objects only
--
-- NOT A MIGRATION. Run this file manually in Supabase Dashboard -> SQL Editor
-- AFTER pasting migrations 001 and 002 in the runbook order. Never add it to
-- the migration paste order.
--
-- Everything runs inside BEGIN ... ROLLBACK; it is read-only and changes no
-- data. Each snippet is preceded by its expected output. Later plans append
-- their sections below (the role-simulated profiles/contacts read proving no
-- recursive-RLS error lands with the 006 policies in Plan 01-03).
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
-- 5. anon/authenticated privileges revoked on all three core tables (D-13)
-- Expected output: 6 rows (2 roles x 3 tables), every can_* column = false
-- ----------------------------------------------------------------------------
select t.table_name,
       r.role_name,
       has_table_privilege(r.role_name::name, 'public.' || t.table_name, 'SELECT') as can_select,
       has_table_privilege(r.role_name::name, 'public.' || t.table_name, 'INSERT') as can_insert,
       has_table_privilege(r.role_name::name, 'public.' || t.table_name, 'UPDATE') as can_update,
       has_table_privilege(r.role_name::name, 'public.' || t.table_name, 'DELETE') as can_delete
from unnest(array['profiles', 'settings', 'contacts']) as t(table_name)
cross join unnest(array['anon', 'authenticated']) as r(role_name)
order by t.table_name, r.role_name;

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

rollback;

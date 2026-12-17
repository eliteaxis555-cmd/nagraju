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

rollback;

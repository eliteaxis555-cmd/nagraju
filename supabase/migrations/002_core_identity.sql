-- ============================================================================
-- 002_core_identity.sql
-- Phase 1 - Day-0 Setup, Secure Schema & Seed Foundation
-- Paste order: 2 (run after 001_extensions_and_types.sql)
--
-- Creates the core identity tables from plan section 5:
--   profiles  - staff profile + role (admin/manager/agent/viewer) + active flag
--   settings  - single-row guard (id = 1) with every section-5 default
--   contacts  - every CALLER-03 field, plus D-12 visit_planned marker and
--               last_event_at for the Plan 01-02 monotonic-upsert guard
-- Adds the section-5 contacts indexes, the SECURITY DEFINER helpers
-- current_profile_role()/is_active_user() with pinned empty search_path,
-- enables RLS on all three tables and revokes anon/authenticated privileges
-- (D-13) - enable-RLS-with-no-policy is the safe intermediate state; Plan
-- 01-03 adds policies and least-privilege grants.
--
-- Re-runnable: tables/indexes use IF NOT EXISTS, functions use CREATE OR
-- REPLACE, RLS/REVOKE/GRANT statements are idempotent.
--
-- Expected result: "Success. No rows returned" on a fresh project. Re-running
-- the file also succeeds (NOTICEs only).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- profiles
-- ----------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text,
  role public.user_role not null default 'viewer',
  active boolean not null default true,
  created_at timestamptz default now()
);

-- ----------------------------------------------------------------------------
-- settings (single row: id = 1)
-- ----------------------------------------------------------------------------
create table if not exists public.settings (
  id int primary key default 1 check (id = 1),
  sarvam_org_id text,
  sarvam_workspace_id text,
  deployment_id text,
  connection_id text,
  business_number text,
  outbound_agent_number text,
  timezone text default 'Asia/Kolkata',
  languages text[],
  transfer_enabled boolean not null default false,
  callback_auto_enabled boolean not null default false,
  callback_start time,
  callback_end time,
  callback_days int[],
  callback_max_attempts int,
  callback_gap_minutes int,
  callback_max_days_ahead int,
  callback_default_time time,
  max_parallel_instant int default 3,
  sla_hours jsonb,
  merge_tickets_hours int,
  missed_call_task boolean not null default false,
  outside_vizag_rule text not null default 'collect_and_flag',
  catalog_version int not null default 1,
  published_catalog_version int,
  start_hook_mode text not null default 'off'
    check (start_hook_mode in ('off', 'lite', 'full')),
  ticket_tool_mode text not null default 'on'
    check (ticket_tool_mode in ('on', 'lite')),
  low_balance_amount numeric(12, 2),
  negative_grace numeric(12, 2),
  audio_mode text default 'on_demand'
    check (audio_mode in ('on_demand', 'flagged_only', 'all')),
  audio_archive_cap_mb int default 600,
  mask_pii boolean default true,
  scoring jsonb not null default '{}',
  digest_enabled boolean not null default false,
  digest_time time,
  alert_email text,
  alert_whatsapp text
);

-- ----------------------------------------------------------------------------
-- contacts (CALLER-03 + D-12 visit marker / monotonic-upsert guard)
-- phone_e164 is a unique nullable text: NULLs are distinct, withheld numbers
-- land as anonymous contacts in Phase 3. score keeps the section-5 default 0
-- while band stays NULL until Phase 3 scoring writes both.
-- ----------------------------------------------------------------------------
create table if not exists public.contacts (
  id uuid primary key default gen_random_uuid(),
  phone_e164 text unique,
  name text,
  email text,
  language text,
  aliases text[] default '{}',
  tags text[] default '{}',
  custom jsonb not null default '{}',
  is_vip boolean default false,
  blocked boolean default false,
  block_reason text,
  do_not_call boolean default false,
  call_count int default 0,
  last_call_at timestamptz,
  last_summary text,
  lead_status text,
  score int default 0,
  band public.score_band,
  score_locked boolean default false,
  score_breakdown jsonb,
  visit_planned boolean not null default false,
  last_event_at timestamptz,
  created_at timestamptz default now()
);

create index if not exists contacts_tags_gin on public.contacts using gin (tags);
create index if not exists contacts_band_score_idx on public.contacts (band, score desc);

-- ----------------------------------------------------------------------------
-- Role / active-user helpers
-- SECURITY DEFINER with a pinned empty search_path and fully-qualified
-- references (public.profiles, auth.uid()) so a profiles-reading helper
-- invoked from a profiles RLS policy cannot trigger recursive RLS and cannot
-- be redirected via search_path. Both return only NULL/false for a caller
-- with no active profile.
-- ----------------------------------------------------------------------------
create or replace function public.current_profile_role()
returns public.user_role
language sql
stable
security definer
set search_path = ''
as $$
  select p.role
  from public.profiles p
  where p.id = auth.uid()
  limit 1;
$$;

create or replace function public.is_active_user()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.active = true
  );
$$;

revoke all on function public.current_profile_role() from public;
revoke all on function public.is_active_user() from public;
grant execute on function public.current_profile_role() to authenticated, anon, service_role;
grant execute on function public.is_active_user() to authenticated, anon, service_role;

-- ----------------------------------------------------------------------------
-- RLS enabled on all three tables; anon/authenticated privileges revoked until
-- Plan 01-03 adds policies and least-privilege grants (D-13).
-- ----------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.settings enable row level security;
alter table public.contacts enable row level security;

revoke all on table public.profiles from public, anon, authenticated;
revoke all on table public.settings from public, anon, authenticated;
revoke all on table public.contacts from public, anon, authenticated;

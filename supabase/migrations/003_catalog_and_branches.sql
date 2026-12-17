-- ============================================================================
-- 003_catalog_and_branches.sql
-- Phase 1 - Day-0 Setup, Secure Schema & Seed Foundation
-- Paste order: 3 (run after 002_core_identity.sql)
--
-- Creates the section-5 catalog, branch and reference tables (D-09/D-10/D-11
-- groundwork):
--   branches, catalog_items, catalog_changes, business_hours, holidays,
--   staff_directory, agents, agent_versions, rates
-- plus the (category, brand) index on catalog_items.
--
-- No seed rows live here: branch/catalog/settings content is migration 008
-- (Plan 01-04, D-09). business_hours, holidays, staff_directory and rates
-- deliberately stay empty until the client answers (D-10, D-11). No provider
-- cost or margin column exists anywhere - rates holds the client rate only.
--
-- Re-runnable: every table and index uses IF NOT EXISTS (D-02); RLS enable
-- and revokes are idempotent. Row level security is enabled on all nine
-- tables and public/anon/authenticated privileges are revoked as the safe
-- intermediate state until Plan 01-03 adds policies and least-privilege
-- grants (D-13).
--
-- Expected result: "Success. No rows returned" on a fresh project. Re-running
-- the file also succeeds (NOTICEs only).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- rates (empty until the client rate is agreed - D-11)
-- ----------------------------------------------------------------------------
create table if not exists public.rates (
  id bigserial primary key,
  effective_from date not null,
  client_rate_per_min numeric(8,2) not null,
  increment_sec int not null default 60,
  gst_pct numeric(5,2)
);

-- ----------------------------------------------------------------------------
-- agents + agent_versions
-- ----------------------------------------------------------------------------
create table if not exists public.agents (
  id uuid primary key default gen_random_uuid(),
  sarvam_app_id text unique not null,
  name text,
  app_version int,
  input_variables jsonb,
  output_variables jsonb
);

create table if not exists public.agent_versions (
  id bigserial primary key,
  agent_id uuid references public.agents (id) on delete cascade,
  app_version int not null,
  catalog_version int,
  hook_mode text,
  note text,
  changed_by uuid references public.profiles (id),
  created_at timestamptz default now(),
  unique (agent_id, app_version)
);

-- ----------------------------------------------------------------------------
-- business_hours (0 = Sunday; no rows until the client gives hours - D-10)
-- ----------------------------------------------------------------------------
create table if not exists public.business_hours (
  day_of_week int primary key check (day_of_week between 0 and 6),
  open_time time,
  close_time time,
  closed boolean default false
);

-- ----------------------------------------------------------------------------
-- holidays (empty until the client gives holidays - D-10)
-- ----------------------------------------------------------------------------
create table if not exists public.holidays (
  day date primary key,
  name text
);

-- ----------------------------------------------------------------------------
-- branches
-- ----------------------------------------------------------------------------
create table if not exists public.branches (
  id uuid primary key default gen_random_uuid(),
  code text unique not null,
  name text not null,
  sells text[],
  phone_e164 text,
  address text,
  landmark text,
  hours jsonb,
  is_head_office boolean not null default false,
  needs_confirmation boolean not null default true,
  active boolean not null default true,
  sort int default 0,
  updated_at timestamptz default now()
);

-- ----------------------------------------------------------------------------
-- catalog_items
-- price_unit stays nullable with no default: a price is quoted only when the
-- unit is set and the row is confirmed (D-09).
-- ----------------------------------------------------------------------------
create table if not exists public.catalog_items (
  id uuid primary key default gen_random_uuid(),
  category text not null check (category in (
    'wires', 'switches', 'lighting', 'sanitary_plumbing',
    'fans_appliances', 'jaguar', 'other'
  )),
  brand text not null,
  series text,
  price numeric(10,2),
  price_unit text,
  price_approx boolean not null default false,
  pack_sizes text[],
  recommended boolean not null default false,
  on_request boolean not null default false,
  notes text,
  needs_confirmation boolean not null default true,
  active boolean not null default true,
  updated_by uuid references public.profiles (id),
  updated_at timestamptz default now()
);

create index if not exists catalog_items_category_brand_idx
  on public.catalog_items (category, brand);

-- ----------------------------------------------------------------------------
-- catalog_changes
-- ----------------------------------------------------------------------------
create table if not exists public.catalog_changes (
  id bigserial primary key,
  item_id uuid,
  before jsonb,
  after jsonb,
  changed_by uuid references public.profiles (id),
  created_at timestamptz default now()
);

-- ----------------------------------------------------------------------------
-- staff_directory (empty until the client gives the rota - D-10)
-- ----------------------------------------------------------------------------
create table if not exists public.staff_directory (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  department text,
  phone_e164 text not null,
  days int[],
  from_time time,
  to_time time,
  rank int default 1,
  active boolean default true
);

-- ----------------------------------------------------------------------------
-- RLS enabled on all nine tables; public/anon/authenticated privileges
-- revoked until Plan 01-03 adds policies and least-privilege grants (D-13).
-- ----------------------------------------------------------------------------
alter table public.rates enable row level security;
alter table public.agents enable row level security;
alter table public.agent_versions enable row level security;
alter table public.business_hours enable row level security;
alter table public.holidays enable row level security;
alter table public.branches enable row level security;
alter table public.catalog_items enable row level security;
alter table public.catalog_changes enable row level security;
alter table public.staff_directory enable row level security;

revoke all on table public.rates from public, anon, authenticated;
revoke all on table public.agents from public, anon, authenticated;
revoke all on table public.agent_versions from public, anon, authenticated;
revoke all on table public.business_hours from public, anon, authenticated;
revoke all on table public.holidays from public, anon, authenticated;
revoke all on table public.branches from public, anon, authenticated;
revoke all on table public.catalog_items from public, anon, authenticated;
revoke all on table public.catalog_changes from public, anon, authenticated;
revoke all on table public.staff_directory from public, anon, authenticated;

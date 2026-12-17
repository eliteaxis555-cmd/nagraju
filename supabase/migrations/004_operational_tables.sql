-- ============================================================================
-- 004_operational_tables.sql
-- Phase 1 - Day-0 Setup, Secure Schema & Seed Foundation
-- Paste order: 4 (run after 003_catalog_and_branches.sql)
--
-- Creates the section-5 operational tables plus the D-12 hardening columns
-- and guards:
--   tickets (TICKET-01 fields, identity number shown later as T-0001)
--   ticket_events
--   followups (FOLLOW-03 fields; one_open_callback index lands in 005)
--   calls (every section-5 column plus D-12 starred_for_archive,
--          transfer_answered, visit_planned and last_event_at)
--   wallet_entries + view v_wallet (client rate only - no provider cost or
--          margin is stored anywhere in this schema)
--   webhook_events (interaction_id NOT NULL under unique (source,
--          interaction_id) so no NULL can defeat the guard)
--   tool_requests (tool and interaction_id NOT NULL, args_normalised and
--          args_digest NOT NULL; the unique guard on (interaction_id, tool,
--          args_digest) lands in 005)
--   job_runs, notifications, audit_log, contact_notes
--
-- v_wallet is created WITH (security_invoker = true) (PG15+ syntax, recorded
-- for the Plan 01-04 server_version check) so the view is gated by
-- wallet_entries RLS and the Plan 01-03 is_active_user() policy rather than
-- the view owner's privileges.
--
-- args_digest is ALWAYS computed by the writer (never NULL), including for
-- empty arguments: store the digest of the normalised empty object - the one
-- shared normaliser in the Phase 4 tool route defines the digest (trimmed
-- enum values, normalised E.164 number, stable key order). A delivery or
-- tool call without interaction_id / tool / args_digest is a malformed-input
-- error path rejected by NOT NULL, never a "no key, insert freely" case.
--
-- No seed rows here (seed content is Plan 01-04 migration 008; rates,
-- business_hours, holidays and staff_directory stay empty per D-10/D-11).
--
-- Re-runnable: every table uses IF NOT EXISTS and the view uses CREATE OR
-- REPLACE VIEW (D-02); RLS enable and revokes are idempotent. RLS is enabled
-- on every table and public/anon/authenticated privileges are revoked,
-- including on v_wallet, until Plan 01-03 adds policies and grants (D-13).
--
-- Expected result: "Success. No rows returned" on a fresh project. Re-running
-- the file also succeeds (NOTICEs only).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- tickets (TICKET-01)
-- number is the identity source of the UI-rendered T-0001 form; due_at stays
-- NULL until SLA settings exist (Phase 3); details defaults to empty JSON.
-- ----------------------------------------------------------------------------
create table if not exists public.tickets (
  id uuid primary key default gen_random_uuid(),
  number bigint generated always as identity unique,
  contact_id uuid references public.contacts (id),
  source_call_id uuid,
  type text not null check (type in (
    'estimate_request', 'product_followup', 'complaint', 'callback', 'other'
  )),
  priority public.ticket_priority not null default 'normal',
  status public.ticket_status not null default 'open',
  summary text not null,
  details jsonb not null default '{}',
  source text check (source in ('tool', 'post_call', 'manual')),
  assigned_to uuid references public.profiles (id),
  due_at timestamptz,
  first_response_at timestamptz,
  resolved_at timestamptz,
  outcome text check (outcome in ('won', 'lost', 'no_response')),
  resolution_note text,
  repeat_count int default 0,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create index if not exists tickets_status_priority_idx
  on public.tickets (status, priority);

-- ----------------------------------------------------------------------------
-- ticket_events
-- ----------------------------------------------------------------------------
create table if not exists public.ticket_events (
  id bigserial primary key,
  ticket_id uuid references public.tickets (id) on delete cascade,
  kind text,
  body text,
  call_id uuid,
  created_by uuid,
  created_at timestamptz default now()
);

-- ----------------------------------------------------------------------------
-- followups (FOLLOW-03)
-- requested_text preserves the caller's words verbatim; attempts can never
-- go negative; the one_open_callback partial unique index is created in 005.
-- ----------------------------------------------------------------------------
create table if not exists public.followups (
  id uuid primary key default gen_random_uuid(),
  contact_id uuid references public.contacts (id),
  ticket_id uuid references public.tickets (id),
  kind public.followup_kind not null,
  status public.followup_status not null default 'scheduled',
  mode text not null default 'manual' check (mode in ('auto', 'manual')),
  phone_e164 text,
  requested_text text,
  due_at timestamptz,
  adjusted boolean default false,
  needs_review boolean default false,
  attempts int default 0 check (attempts >= 0),
  source_call_id uuid,
  done_call_id uuid,
  assigned_to uuid references public.profiles (id),
  note text,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create index if not exists followups_status_due_at_idx
  on public.followups (status, due_at);

-- ----------------------------------------------------------------------------
-- calls (section 5 extracted-answer columns + D-12 explicit storage)
-- D-12: starred_for_archive default false; transfer_answered stays nullable
-- because the answer is unknown until the staff button or Phase 3 analytics
-- enrichment says so; visit_planned default false; last_event_at feeds the
-- 005 monotonic trigger so late/out-of-order updates cannot move fields
-- backwards.
-- ----------------------------------------------------------------------------
create table if not exists public.calls (
  id uuid primary key default gen_random_uuid(),
  interaction_id text unique,
  attempt_id text unique,
  direction text not null check (direction in ('inbound', 'outbound')),
  purpose text default 'inbound' check (purpose in ('inbound', 'callback', 'followup', 'manual')),
  followup_id uuid references public.followups (id),
  contact_id uuid references public.contacts (id),
  phone_e164 text,
  dialed_number text,
  deployment_id text,
  agent_id uuid references public.agents (id),
  agent_version int,
  catalog_version int,
  started_at timestamptz,
  ended_at timestamptz,
  duration_sec numeric(8,2),
  billed_minutes int,
  charge numeric(10,2),
  transcript jsonb,
  variables jsonb,
  intent text,
  outcome text,
  sentiment text,
  urgency text,
  language text,
  product_category text,
  brand text,
  series text,
  quantity_text text,
  site_in_vizag text,
  estimate_required text,
  quoted_items text,
  visit_branch text,
  visit_time_text text,
  unanswered_question text,
  summary text,
  transferred boolean default false,
  end_reason text,
  ticket_id uuid references public.tickets (id),
  review_state text default 'none',
  human_override jsonb,
  audio_state text default 'remote',
  audio_path text,
  triggered_by uuid references public.profiles (id),
  starred_for_archive boolean not null default false,
  transfer_answered boolean,
  visit_planned boolean not null default false,
  last_event_at timestamptz,
  created_at timestamptz default now()
);

create index if not exists calls_started_at_idx on public.calls (started_at desc);
create index if not exists calls_contact_id_idx on public.calls (contact_id);
create index if not exists calls_intent_outcome_idx on public.calls (intent, outcome);
create index if not exists calls_product_category_brand_idx on public.calls (product_category, brand);
create index if not exists calls_variables_gin on public.calls using gin (variables);

-- ----------------------------------------------------------------------------
-- wallet_entries + v_wallet
-- wallet holds the client rate only; hidden provider cost/margin is never
-- stored. call_id is a UNIQUE foreign key so a replayed webhook cannot
-- charge the same call twice (TICKET-10). v_wallet sums the ledger and is
-- security_invoker so wallet_entries RLS gates it.
-- ----------------------------------------------------------------------------
create table if not exists public.wallet_entries (
  id bigserial primary key,
  kind text not null check (kind in ('topup', 'usage', 'adjustment', 'refund')),
  amount numeric(12,2) not null,
  gst_amount numeric(12,2) default 0,
  reference text,
  note text,
  call_id uuid unique references public.calls (id),
  created_by uuid references public.profiles (id),
  created_at timestamptz default now()
);

create or replace view public.v_wallet
  with (security_invoker = true)
  as
  select coalesce(sum(amount), 0) as balance
  from public.wallet_entries;

-- ----------------------------------------------------------------------------
-- webhook_events
-- interaction_id is NOT NULL so the unique (source, interaction_id) guard
-- cannot be defeated by a NULL key. A delivery without interaction_id is a
-- malformed-delivery error path for Phase 3, never a silent save.
-- ----------------------------------------------------------------------------
create table if not exists public.webhook_events (
  id bigserial primary key,
  source text not null,
  interaction_id text not null,
  payload jsonb not null,
  signature_ok boolean,
  state text default 'received' check (state in ('received', 'processed', 'failed', 'ignored')),
  error text,
  tries int default 0,
  received_at timestamptz default now(),
  processed_at timestamptz,
  unique (source, interaction_id)
);

-- ----------------------------------------------------------------------------
-- tool_requests (audit and idempotency for live tools)
-- tool, interaction_id and args_digest are all NOT NULL; args_digest is
-- always computed by the writer (digest of the normalised empty object for
-- empty arguments, never NULL). The unique guard on
-- (interaction_id, tool, args_digest) is created in 005.
-- ----------------------------------------------------------------------------
create table if not exists public.tool_requests (
  id bigserial primary key,
  tool text not null,
  interaction_id text not null,
  request jsonb,
  response jsonb,
  args_normalised jsonb,
  args_digest text not null,
  ok boolean,
  ms int,
  created_at timestamptz default now()
);

-- ----------------------------------------------------------------------------
-- job_runs, notifications, audit_log, contact_notes
-- ----------------------------------------------------------------------------
create table if not exists public.job_runs (
  id bigserial primary key,
  job text,
  started_at timestamptz default now(),
  ok boolean,
  detail jsonb
);

create table if not exists public.notifications (
  id bigserial primary key,
  kind text,
  ref_id text,
  body text,
  sent boolean default false,
  created_at timestamptz default now()
);

create table if not exists public.audit_log (
  id bigserial primary key,
  user_id uuid,
  action text,
  entity text,
  entity_id text,
  before jsonb,
  after jsonb,
  created_at timestamptz default now()
);

create table if not exists public.contact_notes (
  id bigserial primary key,
  contact_id uuid references public.contacts (id) on delete cascade,
  call_id uuid,
  ticket_id uuid,
  body text not null,
  created_by uuid references public.profiles (id),
  created_at timestamptz default now()
);

-- ----------------------------------------------------------------------------
-- RLS enabled on all eleven tables; public/anon/authenticated privileges
-- revoked on every table and on v_wallet until Plan 01-03 adds policies and
-- least-privilege grants (D-13) - including the authenticated SELECT grant
-- on v_wallet.
-- ----------------------------------------------------------------------------
alter table public.tickets enable row level security;
alter table public.ticket_events enable row level security;
alter table public.followups enable row level security;
alter table public.calls enable row level security;
alter table public.wallet_entries enable row level security;
alter table public.webhook_events enable row level security;
alter table public.tool_requests enable row level security;
alter table public.job_runs enable row level security;
alter table public.notifications enable row level security;
alter table public.audit_log enable row level security;
alter table public.contact_notes enable row level security;

revoke all on table public.tickets from public, anon, authenticated;
revoke all on table public.ticket_events from public, anon, authenticated;
revoke all on table public.followups from public, anon, authenticated;
revoke all on table public.calls from public, anon, authenticated;
revoke all on table public.wallet_entries from public, anon, authenticated;
revoke all on table public.v_wallet from public, anon, authenticated;
revoke all on table public.webhook_events from public, anon, authenticated;
revoke all on table public.tool_requests from public, anon, authenticated;
revoke all on table public.job_runs from public, anon, authenticated;
revoke all on table public.notifications from public, anon, authenticated;
revoke all on table public.audit_log from public, anon, authenticated;
revoke all on table public.contact_notes from public, anon, authenticated;

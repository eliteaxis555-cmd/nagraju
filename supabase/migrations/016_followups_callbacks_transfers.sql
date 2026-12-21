-- ============================================================================
-- 016_followups_callbacks_transfers.sql
-- Phase 7 - Follow-ups, Callbacks & Transfers
-- Paste order: 16 (run after 014_editors_knowledge_release.sql and
-- 015_security_hardening.sql; frozen 001-015 are unchanged - no earlier
-- migration is edited)
--
-- NEW migration after Phase 6's 014 and review hardening 015. Defines the
-- Phase 7 database contract consumed by the follow-up, callback, transfer and
-- settings Edge handlers and UI screens (FOLLOW-01, FOLLOW-02, FOLLOW-04,
-- FOLLOW-05, FOLLOW-06, FOLLOW-07, FOLLOW-08, FOLLOW-09, UI-06, SEC-01,
-- SEC-02, SEC-03, SEC-05, PRIV-04, PRIV-05, WALLET-02, OPS-05, TICKET-05,
-- CALLER-04, CALLER-06):
--
--   1. Additive schema for Phase 7 (add column if not exists):
--        settings:  transfer_number text, transfer_start time,
--                   transfer_end time, transfer_days int[],
--                   large_order_rule_confirmed boolean not null default false
--        followups: requested_due_at timestamptz, auto_prepared_at timestamptz,
--                   last_attempt_id text, last_attempt_at timestamptz,
--                   last_error_code text, result_outcome text
--        calls:     transfer_source text, transfer_status text
--      Indexes: followups_auto_due_idx and calls_transferred_contact_idx.
--      Both features stay OFF by default: transfer_enabled false (002),
--      callback_auto_enabled false (002), new transfer columns null,
--      large_order_rule_confirmed false.
--
--   2. public.v_followups_masked is re-created copying the 007 column list and
--      order verbatim and appending the six new followups columns
--      (requested_due_at, auto_prepared_at, last_attempt_id, last_attempt_at,
--      last_error_code, result_outcome). It keeps the owner-privileged 007
--      design, viewer phone masking and WHERE public.is_active_user(), then
--      re-asserts the select-only authenticated grant. The existing Realtime
--      publication membership for followups from 013 is not duplicated and no
--      ALTER PUBLICATION runs here.
--
--   3. Transfer confidentiality: existing settings RLS policies are preserved
--      untouched. The authenticated table-level SELECT privilege on
--      public.settings is replaced with an explicit column-level SELECT grant
--      covering every 002/014 settings column plus transfer_enabled and
--      EXCLUDING the restricted transfer columns transfer_number,
--      transfer_start, transfer_end, transfer_days and
--      large_order_rule_confirmed. The authenticated INSERT/UPDATE/DELETE
--      grants on settings were already revoked by 015 security hardening and
--      are NOT restored here. An owner-privileged view
--      public.v_transfer_settings_admin exposes those restricted columns only
--      to active admin/manager profiles; it is revoked from public/anon/
--      authenticated and SELECT is granted only to authenticated. Service role
--      keeps its server-side table access.
--
--   4. Gate helpers and triggers (all re-runnable, SECURITY DEFINER, pinned
--      search_path = '', revoked from public/anon/authenticated):
--        callback_auto_gate_open() returns boolean
--        transfer_gate_open() returns boolean
--        callback_open_at(p_at, p_start, p_end, p_days) returns boolean
--        settings_gate_guard() BEFORE UPDATE ON settings
--        followup_auto_mode() BEFORE INSERT ON followups
--        settings_callback_gate_sync() AFTER UPDATE OF callback_* ON settings
--      Trigger names: settings_gate_guard, followup_auto_mode_trigger,
--      settings_callback_gate_sync_trigger.
--
--   5. Manual follow-up RPCs (SECURITY DEFINER, pinned search_path = '',
--      service_role-only execute, actor validated through
--      require_dashboard_actor and transaction-local app.actor_id):
--        update_transfer_settings(p_actor, p_patch)         admin/manager only
--        create_followup(p_actor, p_followup)               admin/manager/agent
--        update_followup(p_actor, p_followup_id, p_action, p_patch)
--                                                           admin/manager/agent
--        claim_followup_call_now(p_actor, p_followup_id)    admin/manager/agent
--
--   6. Automatic callback, callback result and transfer-enrichment RPCs
--      (SECURITY DEFINER, pinned search_path = '', service_role-only execute;
--      staff-triggered result capture only - no unattended result ingestion is
--      claimed; unattended retry happens only on provider dispatch errors):
--        list_unprepared_auto_callbacks(p_limit)
--        commit_callback_plan(p_followup_id, p_due_at, p_requested_due_at,
--                             p_adjusted, p_needs_time)
--        claim_due_callbacks(p_now, p_limit)
--        retry_or_miss_callback(p_followup_id, p_retry_due_at, p_error_code,
--                               p_manual_needs_review)
--        record_callback_dispatch(p_followup_id, p_attempt_id, p_ok,
--                                 p_error_code, p_retry_due_at)
--        record_callback_result(p_actor, p_followup_id, p_connected, p_call_id,
--                               p_outcome, p_note, p_retry_due_at)
--        apply_transfer_enrichment(p_call_id, p_transfer_answered,
--                                  p_transfer_status, p_source)
--      plus the replacement public.caller_context_bundle(p_phone_e164) copying
--      the 012 body verbatim and extending only its settings jsonb with
--      transfer_number, transfer_start, transfer_end, transfer_days,
--      large_order_rule_confirmed and transfer_gate (true).
--
-- Audit rows, notifications and ticket_events carry ids, field names, enums,
-- booleans, counts and timestamps only - never caller names, phone numbers,
-- requested_text, note text, emails or secrets. No provider cost or margin
-- columns are added. No new pg_cron schedules are created and no cron.schedule
-- statement appears here (Phase 8 owns scheduled jobs). No new tables are
-- created (only the two views) and no data rows are seeded.
--
-- Security: every function and trigger function in this file is SECURITY
-- DEFINER with pinned search_path = '' and schema-qualified references; every
-- new/replaced function has EXECUTE revoked from public, anon and
-- authenticated. Service-role-callable helpers and RPCs are granted ONLY to
-- service_role; trigger functions are not user-executable. Defaults keep
-- automatic callbacks and transfers off until the client supplies the
-- destination/hours and callback policy.
--
-- Re-runnable: ADD COLUMN IF NOT EXISTS, CREATE INDEX IF NOT EXISTS,
-- CREATE OR REPLACE VIEW/FUNCTION, DROP TRIGGER IF EXISTS / CREATE TRIGGER and
-- REVOKE/GRANT are idempotent.
--
-- Expected result: "Success. No rows returned" on a fresh project. Re-running
-- the file also succeeds (NOTICEs only).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Step 1: additive columns and indexes
-- ----------------------------------------------------------------------------
alter table public.settings add column if not exists transfer_number text;
alter table public.settings add column if not exists transfer_start time;
alter table public.settings add column if not exists transfer_end time;
alter table public.settings add column if not exists transfer_days int[];
alter table public.settings add column if not exists large_order_rule_confirmed boolean not null default false;

alter table public.followups add column if not exists requested_due_at timestamptz;
alter table public.followups add column if not exists auto_prepared_at timestamptz;
alter table public.followups add column if not exists last_attempt_id text;
alter table public.followups add column if not exists last_attempt_at timestamptz;
alter table public.followups add column if not exists last_error_code text;
alter table public.followups add column if not exists result_outcome text;

alter table public.calls add column if not exists transfer_source text;
alter table public.calls add column if not exists transfer_status text;

create index if not exists followups_auto_due_idx
  on public.followups (due_at)
  where kind = 'callback' and status = 'scheduled' and mode = 'auto';

create index if not exists calls_transferred_contact_idx
  on public.calls (contact_id, started_at)
  where transferred = true;

-- ----------------------------------------------------------------------------
-- v_followups_masked - exact 007 definition copied verbatim with the six new
-- followups columns appended at the end (requested_due_at, auto_prepared_at,
-- last_attempt_id, last_attempt_at, last_error_code, result_outcome).
-- Owner-privileged (Phase 1 design preserved: no security_invoker), embeds
-- WHERE public.is_active_user() and keeps the viewer CASE phone mask.
-- ----------------------------------------------------------------------------
create or replace view public.v_followups_masked as
select
  f.id,
  f.contact_id,
  f.ticket_id,
  f.kind,
  f.status,
  f.mode,
  case when public.current_profile_role() = 'viewer'
       then public.mask_phone_e164(f.phone_e164)
       else f.phone_e164 end as phone_e164,
  f.requested_text,
  f.due_at,
  f.adjusted,
  f.needs_review,
  f.attempts,
  f.source_call_id,
  f.done_call_id,
  f.assigned_to,
  f.note,
  f.created_at,
  f.updated_at,
  f.requested_due_at,
  f.auto_prepared_at,
  f.last_attempt_id,
  f.last_attempt_at,
  f.last_error_code,
  f.result_outcome
from public.followups f
where public.is_active_user();

revoke all on table public.v_followups_masked from anon, authenticated;
grant select on table public.v_followups_masked to authenticated;

-- ----------------------------------------------------------------------------
-- Transfer confidentiality enforcement.
-- Existing settings RLS policies from 006 are left exactly as they are.
-- 015 already revoked INSERT/UPDATE/DELETE on settings from public, anon and
-- authenticated; this file only replaces the authenticated table-level SELECT
-- privilege with an explicit column-level SELECT list that omits the
-- restricted transfer columns.
-- ----------------------------------------------------------------------------
revoke select on table public.settings from authenticated;

grant select (
  id,
  sarvam_org_id,
  sarvam_workspace_id,
  deployment_id,
  connection_id,
  business_number,
  outbound_agent_number,
  timezone,
  languages,
  transfer_enabled,
  callback_auto_enabled,
  callback_start,
  callback_end,
  callback_days,
  callback_max_attempts,
  callback_gap_minutes,
  callback_max_days_ahead,
  callback_default_time,
  max_parallel_instant,
  sla_hours,
  merge_tickets_hours,
  missed_call_task,
  outside_vizag_rule,
  catalog_version,
  published_catalog_version,
  start_hook_mode,
  ticket_tool_mode,
  low_balance_amount,
  negative_grace,
  audio_mode,
  audio_archive_cap_mb,
  mask_pii,
  scoring,
  digest_enabled,
  digest_time,
  alert_email,
  alert_whatsapp,
  deployment_status,
  deployment_app_version,
  deployment_synced_at,
  active_version_patch_verified
) on table public.settings to authenticated;

-- Owner-privileged view exposing the restricted transfer columns only to
-- active admin/manager profiles. No security_invoker: the explicit role
-- filter in the view WHERE clause is the read gate. SELECT only to
-- authenticated; public, anon and write privileges revoked.
create or replace view public.v_transfer_settings_admin as
select
  s.id,
  s.transfer_enabled,
  s.transfer_number,
  s.transfer_start,
  s.transfer_end,
  s.transfer_days,
  s.large_order_rule_confirmed
from public.settings s
where public.is_active_user()
  and public.current_profile_role() in ('admin', 'manager');

revoke all on table public.v_transfer_settings_admin from public, anon, authenticated;
grant select on table public.v_transfer_settings_admin to authenticated;

-- ----------------------------------------------------------------------------
-- Step 2: gate helpers and triggers
-- ----------------------------------------------------------------------------

-- callback_auto_gate_open(): true only when automatic callbacks are enabled
-- and every callback policy field is present and within the shared bounds
-- (attempts 1..10, gap 1..1440, max days ahead 1..60, days 0..6; never invents
-- defaults).
create or replace function public.callback_auto_gate_open()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.settings s
    where s.id = 1
      and s.callback_auto_enabled is true
      and s.callback_start is not null
      and s.callback_end is not null
      and s.callback_days is not null
      and cardinality(s.callback_days) > 0
      and not exists (
        select 1
          from unnest(s.callback_days) as d(day_value)
         where d.day_value is null
            or d.day_value < 0
            or d.day_value > 6
      )
      and s.callback_max_attempts is not null
      and s.callback_max_attempts between 1 and 10
      and s.callback_gap_minutes is not null
      and s.callback_gap_minutes between 1 and 1440
      and s.callback_max_days_ahead is not null
      and s.callback_max_days_ahead between 1 and 60
  );
$$;

revoke all on function public.callback_auto_gate_open() from public, anon, authenticated;
grant execute on function public.callback_auto_gate_open() to service_role;

-- transfer_gate_open(): true only when transfers are enabled with a trimmed
-- non-empty destination number, valid non-equal start/end times and at least
-- one day (all days 0..6).
create or replace function public.transfer_gate_open()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.settings s
    where s.id = 1
      and s.transfer_enabled is true
      and s.transfer_number is not null
      and btrim(s.transfer_number) <> ''
      and s.transfer_start is not null
      and s.transfer_end is not null
      and s.transfer_start <> s.transfer_end
      and s.transfer_days is not null
      and cardinality(s.transfer_days) > 0
      and not exists (
        select 1
          from unnest(s.transfer_days) as d(day_value)
         where d.day_value is null
            or d.day_value < 0
            or d.day_value > 6
      )
  );
$$;

revoke all on function public.transfer_gate_open() from public, anon, authenticated;
grant execute on function public.transfer_gate_open() to service_role;

-- callback_open_at(): IST (Asia/Kolkata fixed +05:30) day-of-week (0 Sunday)
-- and time window check. Same-day window is [start, end). Overnight window
-- (start > end) covers the start day from start to 24:00 and the previous
-- day's continuation before end. start = end is always false.
create or replace function public.callback_open_at(
  p_at timestamptz,
  p_start time,
  p_end time,
  p_days int[]
)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_local timestamp;
  v_time time;
  v_day int;
  v_prev_day int;
begin
  if p_at is null
     or p_start is null
     or p_end is null
     or p_days is null
     or cardinality(p_days) = 0 then
    return false;
  end if;

  if p_start = p_end then
    return false;
  end if;

  v_local := p_at at time zone 'Asia/Kolkata';
  v_time := v_local::time;
  v_day := extract(dow from v_local)::int;
  v_prev_day := (v_day + 6) % 7;

  if p_start < p_end then
    return v_day = any (p_days)
       and v_time >= p_start
       and v_time < p_end;
  end if;

  -- Overnight window: start-day evening/night plus previous-day continuation.
  return (v_day = any (p_days) and v_time >= p_start)
      or (v_prev_day = any (p_days) and v_time < p_end);
end;
$$;

revoke all on function public.callback_open_at(timestamp with time zone, time, time, integer[]) from public, anon, authenticated;
grant execute on function public.callback_open_at(timestamp with time zone, time, time, integer[]) to service_role;

-- settings_gate_guard(): defense-in-depth against direct PostgREST settings
-- edits; rejects incomplete callback/transfer enables.
create or replace function public.settings_gate_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(new.callback_auto_enabled, false) is true then
    if new.callback_start is null
       or new.callback_end is null
       or new.callback_days is null
       or cardinality(new.callback_days) = 0
       or exists (
         select 1
           from unnest(new.callback_days) as d(day_value)
          where d.day_value is null
             or d.day_value < 0
             or d.day_value > 6
       )
       or new.callback_max_attempts is null
       or new.callback_max_attempts < 1
       or new.callback_max_attempts > 10
       or new.callback_gap_minutes is null
       or new.callback_gap_minutes < 1
       or new.callback_gap_minutes > 1440
       or new.callback_max_days_ahead is null
       or new.callback_max_days_ahead < 1
       or new.callback_max_days_ahead > 60 then
      raise exception 'callback_gate_incomplete';
    end if;
  end if;

  if coalesce(new.transfer_enabled, false) is true then
    if new.transfer_number is null
       or btrim(new.transfer_number) = ''
       or new.transfer_start is null
       or new.transfer_end is null
       or new.transfer_start = new.transfer_end
       or new.transfer_days is null
       or cardinality(new.transfer_days) = 0
       or exists (
         select 1
           from unnest(new.transfer_days) as d(day_value)
          where d.day_value is null
             or d.day_value < 0
             or d.day_value > 6
       ) then
      raise exception 'transfer_gate_incomplete';
    end if;
  end if;

  return new;
end;
$$;

revoke all on function public.settings_gate_guard() from public, anon, authenticated;

drop trigger if exists settings_gate_guard on public.settings;
create trigger settings_gate_guard
  before update on public.settings
  for each row
  execute function public.settings_gate_guard();

-- followup_auto_mode(): pipeline-created callbacks (source_call_id present)
-- become automatic only when the callback gate is complete; staff-created /
-- source_call_id-null rows and gate-closed inserts stay manual.
create or replace function public.followup_auto_mode()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.kind = 'callback'
     and new.source_call_id is not null
     and new.mode = 'manual'
     and public.callback_auto_gate_open() is true then
    new.mode := 'auto';
    new.requested_due_at := new.due_at;
  end if;
  return new;
end;
$$;

revoke all on function public.followup_auto_mode() from public, anon, authenticated;

drop trigger if exists followup_auto_mode_trigger on public.followups;
create trigger followup_auto_mode_trigger
  before insert on public.followups
  for each row
  execute function public.followup_auto_mode();

-- settings_callback_gate_sync(): whenever the effective callback gate is not
-- open after a callback-policy update, non-dialing automatic callback rows
-- become manual tasks and their prepared marker is cleared.
create or replace function public.settings_callback_gate_sync()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public.callback_auto_gate_open() is not true then
    update public.followups f
       set mode = 'manual',
           auto_prepared_at = null,
           updated_at = now()
     where f.kind = 'callback'
       and f.mode = 'auto'
       and f.status in ('scheduled', 'needs_review');
  end if;
  return new;
end;
$$;

revoke all on function public.settings_callback_gate_sync() from public, anon, authenticated;

drop trigger if exists settings_callback_gate_sync_trigger on public.settings;
create trigger settings_callback_gate_sync_trigger
  after update of callback_auto_enabled, callback_start, callback_end, callback_days, callback_max_attempts, callback_gap_minutes, callback_max_days_ahead on public.settings
  for each row
  execute function public.settings_callback_gate_sync();

-- ----------------------------------------------------------------------------
-- Step 3: manual follow-up RPCs
-- ----------------------------------------------------------------------------

-- update_transfer_settings(p_actor uuid, p_patch jsonb) -> jsonb
-- Admin/manager transfer settings (FOLLOW-09, UI-06). Strict 5-key
-- allowlist; rejects empty patches and unknown keys (including callback_*
-- and start_hook_mode). Enabling requires the effective transfer gate to be
-- complete. Same-value patch is a no-op with no DML/audit. Audit stores
-- changed field NAMES only (never number/days values).
create or replace function public.update_transfer_settings(p_actor uuid, p_patch jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor public.profiles%rowtype;
  v_old public.settings%rowtype;
  v_key text;
  v_key_count int := 0;
  v_elem jsonb;
  v_int int;
  v_int_arr int[];
  v_bool boolean;
  v_time_text text;
  v_time time;
  v_phone_text text;
  v_changed_fields text[] := '{}'::text[];
  v_transfer_enabled boolean;
  v_transfer_number text;
  v_transfer_start time;
  v_transfer_end time;
  v_transfer_days int[];
  v_large_order boolean;
begin
  v_actor := public.require_dashboard_actor(p_actor, array['admin', 'manager']);
  perform pg_catalog.set_config('app.actor_id', v_actor.id::text, true);

  if p_patch is null or jsonb_typeof(p_patch) <> 'object' then
    raise exception 'invalid_payload';
  end if;

  for v_key in
    select k
      from jsonb_object_keys(p_patch) as t(k)
  loop
    v_key_count := v_key_count + 1;
    if v_key not in (
      'transfer_enabled', 'transfer_number', 'transfer_start',
      'transfer_end', 'transfer_days', 'large_order_rule_confirmed'
    ) then
      raise exception 'invalid_payload';
    end if;
  end loop;

  if v_key_count = 0 then
    raise exception 'invalid_payload';
  end if;

  select *
    into v_old
    from public.settings s
   where s.id = 1
     for update;

  if not found then
    raise exception 'invalid_payload';
  end if;

  v_transfer_enabled := coalesce(v_old.transfer_enabled, false);
  v_transfer_number := v_old.transfer_number;
  v_transfer_start := v_old.transfer_start;
  v_transfer_end := v_old.transfer_end;
  v_transfer_days := v_old.transfer_days;
  v_large_order := coalesce(v_old.large_order_rule_confirmed, false);

  if p_patch ? 'transfer_enabled' then
    if jsonb_typeof(p_patch -> 'transfer_enabled') <> 'boolean' then
      raise exception 'invalid_payload';
    end if;
    v_bool := (p_patch ->> 'transfer_enabled')::boolean;
    if v_bool is distinct from v_old.transfer_enabled then
      v_changed_fields := array_append(v_changed_fields, 'transfer_enabled');
    end if;
    v_transfer_enabled := v_bool;
  end if;

  if p_patch ? 'transfer_number' then
    if jsonb_typeof(p_patch -> 'transfer_number') = 'null' then
      v_phone_text := null;
    elsif jsonb_typeof(p_patch -> 'transfer_number') = 'string' then
      v_phone_text := nullif(btrim(p_patch ->> 'transfer_number'), '');
      if v_phone_text is null
         or v_phone_text !~ '^\+[1-9][0-9]{7,14}$' then
        raise exception 'invalid_payload';
      end if;
    else
      raise exception 'invalid_payload';
    end if;
    if v_phone_text is distinct from v_old.transfer_number then
      v_changed_fields := array_append(v_changed_fields, 'transfer_number');
    end if;
    v_transfer_number := v_phone_text;
  end if;

  if p_patch ? 'transfer_start' then
    v_time := null;
    if jsonb_typeof(p_patch -> 'transfer_start') = 'null' then
      v_time := null;
    elsif jsonb_typeof(p_patch -> 'transfer_start') = 'string' then
      v_time_text := btrim(p_patch ->> 'transfer_start');
      if v_time_text !~ '^([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$' then
        raise exception 'invalid_payload';
      end if;
      v_time := v_time_text::time;
    else
      raise exception 'invalid_payload';
    end if;
    if v_time is distinct from v_old.transfer_start then
      v_changed_fields := array_append(v_changed_fields, 'transfer_start');
    end if;
    v_transfer_start := v_time;
  end if;

  if p_patch ? 'transfer_end' then
    v_time := null;
    if jsonb_typeof(p_patch -> 'transfer_end') = 'null' then
      v_time := null;
    elsif jsonb_typeof(p_patch -> 'transfer_end') = 'string' then
      v_time_text := btrim(p_patch ->> 'transfer_end');
      if v_time_text !~ '^([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$' then
        raise exception 'invalid_payload';
      end if;
      v_time := v_time_text::time;
    else
      raise exception 'invalid_payload';
    end if;
    if v_time is distinct from v_old.transfer_end then
      v_changed_fields := array_append(v_changed_fields, 'transfer_end');
    end if;
    v_transfer_end := v_time;
  end if;

  if p_patch ? 'transfer_days' then
    if jsonb_typeof(p_patch -> 'transfer_days') = 'null' then
      v_int_arr := null;
    elsif jsonb_typeof(p_patch -> 'transfer_days') = 'array' then
      v_int_arr := '{}'::int[];
      for v_elem in
        select elem
          from jsonb_array_elements(p_patch -> 'transfer_days') as t(elem)
      loop
        if jsonb_typeof(v_elem) <> 'number'
           or (v_elem #>> '{}') !~ '^[0-6]$' then
          raise exception 'invalid_payload';
        end if;
        v_int := (v_elem #>> '{}')::int;
        if v_int = any (v_int_arr) then
          raise exception 'invalid_payload';
        end if;
        v_int_arr := array_append(v_int_arr, v_int);
      end loop;
      select coalesce(array_agg(x order by x), '{}'::int[])
        into v_int_arr
        from unnest(v_int_arr) x;
    else
      raise exception 'invalid_payload';
    end if;
    if v_int_arr is distinct from v_old.transfer_days then
      v_changed_fields := array_append(v_changed_fields, 'transfer_days');
    end if;
    v_transfer_days := v_int_arr;
  end if;

  if p_patch ? 'large_order_rule_confirmed' then
    if jsonb_typeof(p_patch -> 'large_order_rule_confirmed') <> 'boolean' then
      raise exception 'invalid_payload';
    end if;
    v_bool := (p_patch ->> 'large_order_rule_confirmed')::boolean;
    if v_bool is distinct from v_old.large_order_rule_confirmed then
      v_changed_fields := array_append(v_changed_fields, 'large_order_rule_confirmed');
    end if;
    v_large_order := v_bool;
  end if;

  -- Enabling transfers requires a complete effective gate (start must differ
  -- from end so the window is never empty).
  if v_transfer_enabled is true then
    if v_transfer_number is null
       or btrim(v_transfer_number) = ''
       or v_transfer_start is null
       or v_transfer_end is null
       or v_transfer_start = v_transfer_end
       or v_transfer_days is null
       or cardinality(v_transfer_days) = 0 then
      raise exception 'invalid_payload';
    end if;
  end if;

  if cardinality(v_changed_fields) = 0 then
    return jsonb_build_object(
      'ok', true,
      'changed', false,
      'changed_fields', '[]'::jsonb
    );
  end if;

  update public.settings s
     set transfer_enabled = v_transfer_enabled,
         transfer_number = v_transfer_number,
         transfer_start = v_transfer_start,
         transfer_end = v_transfer_end,
         transfer_days = v_transfer_days,
         large_order_rule_confirmed = v_large_order
   where s.id = 1;

  insert into public.audit_log (user_id, action, entity, entity_id, before, after)
  values (
    p_actor,
    'transfer_settings_update',
    'settings',
    '1',
    null,
    jsonb_build_object('changed_fields', to_jsonb(v_changed_fields))
  );

  return jsonb_build_object(
    'ok', true,
    'changed', true,
    'changed_fields', to_jsonb(v_changed_fields)
  );
end;
$$;

revoke all on function public.update_transfer_settings(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.update_transfer_settings(uuid, jsonb) to service_role;

-- create_followup(p_actor uuid, p_followup jsonb) -> jsonb
-- Admin/manager/agent manual follow-up creation (FOLLOW-01, FOLLOW-02,
-- FOLLOW-05, UI-06). Strict 8-key allowlist; rejects source_call_id/mode/
-- status and other unknown keys. Outbound kinds (callback, message,
-- missed_call) require a resolved E.164 phone and refuse do_not_call
-- contacts. A callback FIRST supersedes that contact's older open callbacks
-- (satisfying one_open_callback before insert), then inserts a manual row.
-- Audit stores kind/status/mode/counts/booleans only.
create or replace function public.create_followup(p_actor uuid, p_followup jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor public.profiles%rowtype;
  v_key text;
  v_kind text;
  v_contact_id uuid;
  v_contact public.contacts%rowtype;
  v_ticket_id uuid;
  v_phone text;
  v_phone_text text;
  v_requested_text text;
  v_due_text text;
  v_due_at timestamptz;
  v_assigned_to uuid;
  v_assigned_text text;
  v_note text;
  v_superseded_ids uuid[] := '{}'::uuid[];
  v_superseded_count int := 0;
  v_row public.followups%rowtype;
  v_uuid_re constant text := '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
  v_iso_ts_re constant text := '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2}(\.[0-9]{1,6})?)?(Z|[+-][0-9]{2}:[0-9]{2})$';
begin
  v_actor := public.require_dashboard_actor(p_actor, array['admin', 'manager', 'agent']);
  perform pg_catalog.set_config('app.actor_id', v_actor.id::text, true);

  if p_followup is null or jsonb_typeof(p_followup) <> 'object' then
    raise exception 'invalid_payload';
  end if;

  for v_key in
    select k
      from jsonb_object_keys(p_followup) as t(k)
  loop
    if v_key not in (
      'kind', 'contact_id', 'ticket_id', 'phone_e164', 'requested_text',
      'due_at', 'assigned_to', 'note'
    ) then
      raise exception 'invalid_payload';
    end if;
  end loop;

  if not (p_followup ? 'kind')
     or jsonb_typeof(p_followup -> 'kind') <> 'string' then
    raise exception 'invalid_payload';
  end if;
  v_kind := lower(btrim(p_followup ->> 'kind'));
  if v_kind not in ('callback', 'message', 'missed_call', 'manual') then
    raise exception 'invalid_payload';
  end if;

  if not (p_followup ? 'contact_id')
     or jsonb_typeof(p_followup -> 'contact_id') <> 'string'
     or (p_followup ->> 'contact_id') !~ v_uuid_re then
    raise exception 'invalid_payload';
  end if;
  v_contact_id := (p_followup ->> 'contact_id')::uuid;

  select *
    into v_contact
    from public.contacts c
   where c.id = v_contact_id
     for update;
  if not found then
    raise exception 'contact_not_found' using errcode = 'P0002';
  end if;

  v_ticket_id := null;
  if p_followup ? 'ticket_id'
     and jsonb_typeof(p_followup -> 'ticket_id') <> 'null' then
    if jsonb_typeof(p_followup -> 'ticket_id') <> 'string'
       or (p_followup ->> 'ticket_id') !~ v_uuid_re then
      raise exception 'invalid_payload';
    end if;
    v_ticket_id := (p_followup ->> 'ticket_id')::uuid;
    if not exists (select 1 from public.tickets t where t.id = v_ticket_id) then
      raise exception 'ticket_not_found' using errcode = 'P0002';
    end if;
  end if;

  v_phone_text := null;
  if p_followup ? 'phone_e164'
     and jsonb_typeof(p_followup -> 'phone_e164') <> 'null' then
    if jsonb_typeof(p_followup -> 'phone_e164') <> 'string' then
      raise exception 'invalid_payload';
    end if;
    v_phone_text := nullif(btrim(p_followup ->> 'phone_e164'), '');
    if v_phone_text is null
       or v_phone_text !~ '^\+[1-9][0-9]{7,14}$' then
      raise exception 'invalid_payload';
    end if;
  end if;
  v_phone := coalesce(v_phone_text, v_contact.phone_e164);

  v_requested_text := null;
  if p_followup ? 'requested_text'
     and jsonb_typeof(p_followup -> 'requested_text') <> 'null' then
    if jsonb_typeof(p_followup -> 'requested_text') <> 'string' then
      raise exception 'invalid_payload';
    end if;
    v_requested_text := nullif(btrim(p_followup ->> 'requested_text'), '');
    if v_requested_text is not null and length(v_requested_text) > 500 then
      raise exception 'invalid_payload';
    end if;
  end if;

  v_due_at := null;
  if p_followup ? 'due_at'
     and jsonb_typeof(p_followup -> 'due_at') <> 'null' then
    if jsonb_typeof(p_followup -> 'due_at') <> 'string' then
      raise exception 'invalid_payload';
    end if;
    v_due_text := btrim(p_followup ->> 'due_at');
    if v_due_text <> '' then
      if v_due_text !~ v_iso_ts_re then
        raise exception 'invalid_payload';
      end if;
      begin
        v_due_at := v_due_text::timestamptz;
      exception when others then
        raise exception 'invalid_payload';
      end;
    end if;
  end if;

  v_assigned_to := null;
  if p_followup ? 'assigned_to'
     and jsonb_typeof(p_followup -> 'assigned_to') <> 'null' then
    if jsonb_typeof(p_followup -> 'assigned_to') <> 'string'
       or (p_followup ->> 'assigned_to') !~ v_uuid_re then
      raise exception 'invalid_payload';
    end if;
    v_assigned_text := p_followup ->> 'assigned_to';
    v_assigned_to := v_assigned_text::uuid;
    if not exists (
      select 1
        from public.profiles p
       where p.id = v_assigned_to
         and p.active = true
    ) then
      raise exception 'assignee_not_found' using errcode = 'P0002';
    end if;
  end if;

  v_note := null;
  if p_followup ? 'note'
     and jsonb_typeof(p_followup -> 'note') <> 'null' then
    if jsonb_typeof(p_followup -> 'note') <> 'string' then
      raise exception 'invalid_payload';
    end if;
    v_note := nullif(btrim(p_followup ->> 'note'), '');
    if v_note is not null and length(v_note) > 1000 then
      raise exception 'invalid_payload';
    end if;
  end if;

  -- Outbound kinds require a resolvable E.164 phone and respect do_not_call.
  if v_kind in ('callback', 'message', 'missed_call') then
    if v_phone is null or v_phone !~ '^\+[1-9][0-9]{7,14}$' then
      raise exception 'phone_required';
    end if;
    if coalesce(v_contact.do_not_call, false) is true then
      raise exception 'contact_do_not_call';
    end if;
  end if;

  -- Kind callback: supersede older open callbacks FIRST so one_open_callback
  -- is satisfied before the insert.
  if v_kind = 'callback' then
    with superseded as (
      update public.followups f
         set status = 'superseded',
             updated_at = now()
       where f.contact_id = v_contact_id
         and f.kind = 'callback'
         and f.status in ('scheduled', 'dialing', 'needs_review')
       returning f.id
    )
    select coalesce(array_agg(s.id order by s.id), '{}'::uuid[])
      into v_superseded_ids
      from superseded s;
    v_superseded_count := coalesce(cardinality(v_superseded_ids), 0);
  end if;

  insert into public.followups (
    contact_id, ticket_id, kind, status, mode, phone_e164,
    requested_text, due_at, requested_due_at, adjusted, needs_review,
    attempts, source_call_id, assigned_to, note
  )
  values (
    v_contact_id,
    v_ticket_id,
    v_kind::public.followup_kind,
    'scheduled'::public.followup_status,
    'manual',
    v_phone,
    v_requested_text,
    v_due_at,
    v_due_at,
    false,
    false,
    0,
    null,
    v_assigned_to,
    v_note
  )
  returning * into v_row;

  insert into public.audit_log (user_id, action, entity, entity_id, before, after)
  values (
    p_actor,
    'followup_create',
    'followup',
    v_row.id::text,
    null,
    jsonb_build_object(
      'kind', v_row.kind::text,
      'status', v_row.status::text,
      'mode', v_row.mode,
      'superseded_count', v_superseded_count,
      'ticket_present', v_ticket_id is not null,
      'assigned_present', v_assigned_to is not null
    )
  );

  return jsonb_build_object(
    'ok', true,
    'created', true,
    'followup', jsonb_build_object(
      'id', v_row.id,
      'contact_id', v_row.contact_id,
      'ticket_id', v_row.ticket_id,
      'kind', v_row.kind::text,
      'status', v_row.status::text,
      'mode', v_row.mode,
      'phone_e164', v_row.phone_e164,
      'requested_text', v_row.requested_text,
      'due_at', v_row.due_at,
      'requested_due_at', v_row.requested_due_at,
      'adjusted', coalesce(v_row.adjusted, false),
      'needs_review', coalesce(v_row.needs_review, false),
      'attempts', coalesce(v_row.attempts, 0),
      'assigned_to', v_row.assigned_to,
      'note', v_row.note,
      'created_at', v_row.created_at,
      'updated_at', v_row.updated_at
    ),
    'superseded_ids', to_jsonb(v_superseded_ids),
    'superseded_count', v_superseded_count
  );
end;
$$;

revoke all on function public.create_followup(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.create_followup(uuid, jsonb) to service_role;

-- update_followup(p_actor uuid, p_followup_id uuid, p_action text,
--                 p_patch jsonb) -> jsonb
-- Admin/manager/agent follow-up actions (FOLLOW-02, FOLLOW-05, UI-06):
--   snooze   - exact patch {minutes} int 1..1440
--   set_time - exact patch {due_at} valid ISO timestamptz string non-null
--   reassign - exact patch {assigned_to} uuid or null (active profile)
--   close    - patch subset {note} (null or trimmed <=500), appends note to
--              existing note with newline and caps at 2000 chars
-- State guards, no-op changed=false paths with no audit, and PII-free audit
-- rows (never requested_text, phone or note text).
create or replace function public.update_followup(
  p_actor uuid,
  p_followup_id uuid,
  p_action text,
  p_patch jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor public.profiles%rowtype;
  v_old public.followups%rowtype;
  v_new public.followups%rowtype;
  v_action text;
  v_key text;
  v_uuid_re constant text := '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
  v_iso_ts_re constant text := '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2}(\.[0-9]{1,6})?)?(Z|[+-][0-9]{2}:[0-9]{2})$';
  v_minutes int;
  v_text text;
  v_time_text text;
  v_due_at timestamptz;
  v_new_due_at timestamptz;
  v_assigned_to uuid;
  v_assigned_text text;
  v_note_in text;
  v_new_note text;
  v_changed boolean := false;
  v_audit_action text;
  v_fu_old jsonb;
  v_fu_new jsonb;
begin
  v_actor := public.require_dashboard_actor(p_actor, array['admin', 'manager', 'agent']);
  perform pg_catalog.set_config('app.actor_id', v_actor.id::text, true);

  if p_followup_id is null then
    raise exception 'invalid_payload';
  end if;

  v_action := lower(btrim(coalesce(p_action, '')));
  if v_action not in ('snooze', 'set_time', 'reassign', 'close') then
    raise exception 'invalid_action';
  end if;

  if p_patch is null or jsonb_typeof(p_patch) <> 'object' then
    raise exception 'invalid_payload';
  end if;

  for v_key in
    select k
      from jsonb_object_keys(p_patch) as t(k)
  loop
    if v_action = 'snooze' and v_key <> 'minutes' then
      raise exception 'invalid_payload';
    elsif v_action = 'set_time' and v_key <> 'due_at' then
      raise exception 'invalid_payload';
    elsif v_action = 'reassign' and v_key <> 'assigned_to' then
      raise exception 'invalid_payload';
    elsif v_action = 'close' and v_key <> 'note' then
      raise exception 'invalid_payload';
    end if;
  end loop;

  if v_action = 'snooze' then
    if not (p_patch ? 'minutes')
       or jsonb_typeof(p_patch -> 'minutes') <> 'number'
       or (p_patch ->> 'minutes') !~ '^[0-9]{1,4}$' then
      raise exception 'invalid_payload';
    end if;
    v_minutes := (p_patch ->> 'minutes')::int;
    if v_minutes < 1 or v_minutes > 1440 then
      raise exception 'invalid_payload';
    end if;
  elsif v_action = 'set_time' then
    if not (p_patch ? 'due_at')
       or jsonb_typeof(p_patch -> 'due_at') <> 'string' then
      raise exception 'invalid_payload';
    end if;
    v_time_text := btrim(p_patch ->> 'due_at');
    if v_time_text = '' or v_time_text !~ v_iso_ts_re then
      raise exception 'invalid_payload';
    end if;
    begin
      v_due_at := v_time_text::timestamptz;
    exception when others then
      raise exception 'invalid_payload';
    end;
    if v_due_at is null then
      raise exception 'invalid_payload';
    end if;
  elsif v_action = 'reassign' then
    if not (p_patch ? 'assigned_to') then
      raise exception 'invalid_payload';
    end if;
    if jsonb_typeof(p_patch -> 'assigned_to') = 'null' then
      v_assigned_to := null;
    elsif jsonb_typeof(p_patch -> 'assigned_to') = 'string'
          and (p_patch ->> 'assigned_to') ~ v_uuid_re then
      v_assigned_text := p_patch ->> 'assigned_to';
      v_assigned_to := v_assigned_text::uuid;
      if not exists (
        select 1
          from public.profiles p
         where p.id = v_assigned_to
           and p.active = true
      ) then
        raise exception 'assignee_not_found' using errcode = 'P0002';
      end if;
    else
      raise exception 'invalid_payload';
    end if;
  else
    -- close: note optional (null or trimmed at most 500 chars)
    v_note_in := null;
    if p_patch ? 'note' and jsonb_typeof(p_patch -> 'note') <> 'null' then
      if jsonb_typeof(p_patch -> 'note') <> 'string' then
        raise exception 'invalid_payload';
      end if;
      v_note_in := nullif(btrim(p_patch ->> 'note'), '');
      if v_note_in is not null and length(v_note_in) > 500 then
        raise exception 'invalid_payload';
      end if;
    end if;
  end if;

  select *
    into v_old
    from public.followups f
   where f.id = p_followup_id
     for update;

  if not found then
    raise exception 'followup_not_found' using errcode = 'P0002';
  end if;

  v_fu_old := jsonb_build_object(
    'id', v_old.id,
    'contact_id', v_old.contact_id,
    'ticket_id', v_old.ticket_id,
    'kind', v_old.kind::text,
    'status', v_old.status::text,
    'mode', v_old.mode,
    'phone_e164', v_old.phone_e164,
    'requested_text', v_old.requested_text,
    'due_at', v_old.due_at,
    'requested_due_at', v_old.requested_due_at,
    'adjusted', coalesce(v_old.adjusted, false),
    'needs_review', coalesce(v_old.needs_review, false),
    'attempts', coalesce(v_old.attempts, 0),
    'assigned_to', v_old.assigned_to,
    'note', v_old.note,
    'created_at', v_old.created_at,
    'updated_at', v_old.updated_at,
    'last_attempt_id', v_old.last_attempt_id,
    'last_attempt_at', v_old.last_attempt_at,
    'last_error_code', v_old.last_error_code,
    'auto_prepared_at', v_old.auto_prepared_at
  );

  -- State guards.
  if v_action = 'close' then
    if v_old.status::text = 'done' then
      return jsonb_build_object(
        'ok', true,
        'changed', false,
        'action', v_action,
        'followup', v_fu_old
      );
    end if;
    if v_old.status::text in ('cancelled', 'superseded') then
      raise exception 'invalid_followup_state';
    end if;
  else
    if v_old.status::text in ('done', 'cancelled', 'superseded') then
      raise exception 'invalid_followup_state';
    end if;
    if v_action in ('snooze', 'set_time')
       and v_old.status::text = 'dialing' then
      raise exception 'invalid_followup_state';
    end if;
  end if;

  -- CR-01: reactivating a callback to scheduled must not collide with the
  -- contact's existing open callback (one_open_callback partial unique index).
  if v_action in ('snooze', 'set_time')
     and v_old.kind = 'callback'
     and exists (
       select 1
         from public.followups f2
        where f2.id <> p_followup_id
          and f2.contact_id = v_old.contact_id
          and f2.kind = 'callback'
          and f2.status in ('scheduled', 'dialing', 'needs_review')
     ) then
    raise exception 'invalid_followup_state';
  end if;

  if v_action = 'snooze' then
    v_new_due_at := pg_catalog.now() + make_interval(mins => v_minutes);
    if v_old.status::text = 'scheduled'
       and v_old.due_at is not distinct from v_new_due_at
       and v_old.requested_due_at is not distinct from v_new_due_at
       and coalesce(v_old.needs_review, false) = false
       and coalesce(v_old.adjusted, false) = false
       and v_old.auto_prepared_at is null then
      return jsonb_build_object(
        'ok', true,
        'changed', false,
        'action', v_action,
        'followup', v_fu_old
      );
    end if;
    begin
      update public.followups f
         set due_at = v_new_due_at,
             status = 'scheduled',
             needs_review = false,
             adjusted = false,
             requested_due_at = v_new_due_at,
             auto_prepared_at = null,
             updated_at = pg_catalog.now()
       where f.id = p_followup_id
      returning * into v_new;
    exception when unique_violation then
      raise exception 'invalid_followup_state';
    end;
    v_audit_action := 'followup_snooze';
  elsif v_action = 'set_time' then
    if v_old.status::text = 'scheduled'
       and v_old.due_at is not distinct from v_due_at
       and v_old.requested_due_at is not distinct from v_due_at
       and coalesce(v_old.needs_review, false) = false
       and coalesce(v_old.adjusted, false) = false
       and v_old.auto_prepared_at is null then
      return jsonb_build_object(
        'ok', true,
        'changed', false,
        'action', v_action,
        'followup', v_fu_old
      );
    end if;
    begin
      update public.followups f
         set due_at = v_due_at,
             status = 'scheduled',
             needs_review = false,
             adjusted = false,
             requested_due_at = v_due_at,
             auto_prepared_at = null,
             updated_at = pg_catalog.now()
       where f.id = p_followup_id
      returning * into v_new;
    exception when unique_violation then
      raise exception 'invalid_followup_state';
    end;
    v_audit_action := 'followup_set_time';
  elsif v_action = 'reassign' then
    if v_old.assigned_to is not distinct from v_assigned_to then
      return jsonb_build_object(
        'ok', true,
        'changed', false,
        'action', v_action,
        'followup', v_fu_old
      );
    end if;
    update public.followups f
       set assigned_to = v_assigned_to
     where f.id = p_followup_id
    returning * into v_new;
    v_audit_action := 'followup_reassign';
  else
    -- close
    if v_note_in is not null then
      if v_old.note is not null and v_old.note <> '' then
        v_new_note := left(v_old.note || E'\n' || v_note_in, 2000);
      else
        v_new_note := left(v_note_in, 2000);
      end if;
    else
      v_new_note := v_old.note;
    end if;
    update public.followups f
       set status = 'done',
           note = v_new_note,
           updated_at = pg_catalog.now()
     where f.id = p_followup_id
    returning * into v_new;
    v_audit_action := 'followup_close';
  end if;

  v_changed := true;

  v_fu_new := jsonb_build_object(
    'id', v_new.id,
    'contact_id', v_new.contact_id,
    'ticket_id', v_new.ticket_id,
    'kind', v_new.kind::text,
    'status', v_new.status::text,
    'mode', v_new.mode,
    'phone_e164', v_new.phone_e164,
    'requested_text', v_new.requested_text,
    'due_at', v_new.due_at,
    'requested_due_at', v_new.requested_due_at,
    'adjusted', coalesce(v_new.adjusted, false),
    'needs_review', coalesce(v_new.needs_review, false),
    'attempts', coalesce(v_new.attempts, 0),
    'assigned_to', v_new.assigned_to,
    'note', v_new.note,
    'created_at', v_new.created_at,
    'updated_at', v_new.updated_at,
    'last_attempt_id', v_new.last_attempt_id,
    'last_attempt_at', v_new.last_attempt_at,
    'last_error_code', v_new.last_error_code,
    'auto_prepared_at', v_new.auto_prepared_at
  );

  insert into public.audit_log (user_id, action, entity, entity_id, before, after)
  values (
    p_actor,
    v_audit_action,
    'followup',
    p_followup_id::text,
    jsonb_build_object(
      'status', v_old.status::text,
      'mode', v_old.mode,
      'attempts', coalesce(v_old.attempts, 0),
      'needs_review', coalesce(v_old.needs_review, false),
      'adjusted', coalesce(v_old.adjusted, false),
      'assigned_present', v_old.assigned_to is not null,
      'note_present', v_old.note is not null
    ),
    jsonb_build_object(
      'action', v_action,
      'status', v_new.status::text,
      'mode', v_new.mode,
      'attempts', coalesce(v_new.attempts, 0),
      'needs_review', coalesce(v_new.needs_review, false),
      'adjusted', coalesce(v_new.adjusted, false),
      'assigned_present', v_new.assigned_to is not null,
      'note_present', v_new.note is not null,
      'minutes', case when v_action = 'snooze' then v_minutes else null end,
      'due_at', case when v_action in ('snooze', 'set_time') then v_new.due_at else null end
    )
  );

  return jsonb_build_object(
    'ok', true,
    'changed', v_changed,
    'action', v_action,
    'followup', v_fu_new
  );
end;
$$;

revoke all on function public.update_followup(uuid, uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.update_followup(uuid, uuid, text, jsonb) to service_role;

-- claim_followup_call_now(p_actor uuid, p_followup_id uuid) -> jsonb
-- Admin/manager/agent manual call-now claim (FOLLOW-04, UI-06). Only open
-- workable statuses (scheduled, needs_review, missed) can be claimed; DNC or
-- blocked contacts are refused and an E.164 phone is required. Returns the
-- dialling context fields read from contact/ticket/source call/settings.
create or replace function public.claim_followup_call_now(p_actor uuid, p_followup_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor public.profiles%rowtype;
  v_old public.followups%rowtype;
  v_new public.followups%rowtype;
  v_contact public.contacts%rowtype;
  v_phone text;
  v_attempt_number int;
  v_max_attempts int;
  v_caller_name text;
  v_previous_summary text;
  v_ticket_summary text;
  v_source_call_summary text;
begin
  v_actor := public.require_dashboard_actor(p_actor, array['admin', 'manager', 'agent']);
  perform pg_catalog.set_config('app.actor_id', v_actor.id::text, true);

  if p_followup_id is null then
    raise exception 'invalid_payload';
  end if;

  select *
    into v_old
    from public.followups f
   where f.id = p_followup_id
     for update;
  if not found then
    raise exception 'followup_not_found' using errcode = 'P0002';
  end if;

  if v_old.contact_id is not null then
    select *
      into v_contact
      from public.contacts c
     where c.id = v_old.contact_id
       for update;
    if not found then
      raise exception 'followup_not_found' using errcode = 'P0002';
    end if;
  end if;

  if v_old.status::text = 'dialing' then
    raise exception 'followup_dialing';
  end if;
  if v_old.status::text not in ('scheduled', 'needs_review', 'missed') then
    raise exception 'invalid_followup_state';
  end if;

  -- CR-01: claiming a missed callback into dialing must not collide with the
  -- contact's existing open callback (one_open_callback partial unique index).
  if v_old.kind = 'callback'
     and exists (
       select 1
         from public.followups f2
        where f2.id <> p_followup_id
          and f2.contact_id = v_old.contact_id
          and f2.kind = 'callback'
          and f2.status in ('scheduled', 'dialing', 'needs_review')
     ) then
    raise exception 'invalid_followup_state';
  end if;

  if coalesce(v_contact.do_not_call, false) is true
     or coalesce(v_contact.blocked, false) is true then
    raise exception 'contact_not_callable';
  end if;

  v_phone := coalesce(
    nullif(btrim(v_old.phone_e164), ''),
    nullif(btrim(v_contact.phone_e164), '')
  );
  if v_phone is null or v_phone !~ '^\+[1-9][0-9]{7,14}$' then
    raise exception 'phone_required';
  end if;

  begin
    update public.followups f
       set status = 'dialing',
           attempts = coalesce(f.attempts, 0) + 1,
           updated_at = pg_catalog.now(),
           assigned_to = coalesce(f.assigned_to, p_actor),
           last_error_code = null
     where f.id = p_followup_id
    returning * into v_new;
  exception when unique_violation then
    raise exception 'invalid_followup_state';
  end;

  v_attempt_number := coalesce(v_new.attempts, 0);

  select s.callback_max_attempts
    into v_max_attempts
    from public.settings s
   where s.id = 1;

  v_caller_name := v_contact.name;
  v_previous_summary := v_contact.last_summary;

  select t.summary
    into v_ticket_summary
    from public.tickets t
   where t.id = v_new.ticket_id;

  select sc.summary
    into v_source_call_summary
    from public.calls sc
   where sc.id = v_new.source_call_id;

  insert into public.audit_log (user_id, action, entity, entity_id, before, after)
  values (
    p_actor,
    'followup_call_now',
    'followup',
    p_followup_id::text,
    jsonb_build_object(
      'status', v_old.status::text,
      'mode', v_old.mode,
      'attempts', coalesce(v_old.attempts, 0)
    ),
    jsonb_build_object(
      'followup_id', v_new.id,
      'status', v_new.status::text,
      'mode', v_new.mode,
      'attempt_number', v_attempt_number
    )
  );

  return jsonb_build_object(
    'ok', true,
    'changed', true,
    'followup_id', v_new.id,
    'contact_id', v_new.contact_id,
    'ticket_id', v_new.ticket_id,
    'phone_e164', v_phone,
    'requested_text', v_new.requested_text,
    'requested_due_at', v_new.requested_due_at,
    'caller_name', v_caller_name,
    'previous_summary', v_previous_summary,
    'ticket_summary', v_ticket_summary,
    'source_call_summary', v_source_call_summary,
    'attempt_number', v_attempt_number,
    'max_attempts', v_max_attempts,
    'mode', v_new.mode
  );
end;
$$;

revoke all on function public.claim_followup_call_now(uuid, uuid) from public, anon, authenticated;
grant execute on function public.claim_followup_call_now(uuid, uuid) to service_role;

-- ----------------------------------------------------------------------------
-- Step 4: automatic callback, result and transfer-enrichment RPCs
-- ----------------------------------------------------------------------------

-- list_unprepared_auto_callbacks(p_limit int) -> jsonb
-- Internal service-role-only helper consumed by the callback planner
-- (Plan 07-05 expects data.ok and data.rows). Lists unprepared automatic
-- callbacks (mode auto, status scheduled, auto_prepared_at IS NULL) joined to
-- their source call. The limit is clamped 1..100.
create or replace function public.list_unprepared_auto_callbacks(p_limit int)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limit int;
  v_rows jsonb;
begin
  v_limit := least(greatest(coalesce(p_limit, 50), 1), 100);

  select coalesce(
           jsonb_agg(
             jsonb_build_object(
               'id', x.id,
               'requested_text', x.requested_text,
               'requested_due_at', x.requested_due_at,
               'due_at', x.due_at,
               'source_started_at', x.source_started_at
             )
             order by x.created_at asc, x.id asc
           ),
           '[]'::jsonb
         )
    into v_rows
    from (
      select f.id, f.requested_text, f.requested_due_at, f.due_at,
             c.started_at as source_started_at, f.created_at
        from public.followups f
        left join public.calls c on c.id = f.source_call_id
       where f.kind = 'callback'
         and f.mode = 'auto'
         and f.status = 'scheduled'
         and f.auto_prepared_at is null
       order by f.created_at asc, f.id asc
       limit v_limit
    ) x;

  return jsonb_build_object('ok', true, 'rows', v_rows);
end;
$$;

revoke all on function public.list_unprepared_auto_callbacks(integer) from public, anon, authenticated;
grant execute on function public.list_unprepared_auto_callbacks(integer) to service_role;

-- commit_callback_plan(p_followup_id, p_due_at, p_requested_due_at, p_adjusted,
--                      p_needs_time) -> jsonb
-- Internal service-role-only planner commit. Conditionally updates only rows
-- still scheduled / mode auto / auto_prepared_at IS NULL (idempotent when a
-- concurrent change already prepared or downgraded the row). p_needs_time
-- true downgrades to manual needs_review with null due_at; otherwise p_due_at
-- is required and sets the prepared plan. No audit rows are written.
create or replace function public.commit_callback_plan(
  p_followup_id uuid,
  p_due_at timestamptz,
  p_requested_due_at timestamptz,
  p_adjusted boolean,
  p_needs_time boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rows int := 0;
  v_changed boolean := false;
begin
  if p_followup_id is null then
    raise exception 'invalid_payload';
  end if;

  if coalesce(p_needs_time, false) is true then
    update public.followups f
       set mode = 'manual',
           needs_review = true,
           due_at = null,
           adjusted = false,
           auto_prepared_at = pg_catalog.now(),
           updated_at = pg_catalog.now()
     where f.id = p_followup_id
       and f.kind = 'callback'
       and f.mode = 'auto'
       and f.status = 'scheduled'
       and f.auto_prepared_at is null;
    get diagnostics v_rows = row_count;
    v_changed := v_rows > 0;
  else
    if p_due_at is null then
      raise exception 'invalid_payload';
    end if;
    update public.followups f
       set due_at = p_due_at,
           requested_due_at = coalesce(f.requested_due_at, p_requested_due_at),
           adjusted = coalesce(p_adjusted, false),
           needs_review = false,
           auto_prepared_at = pg_catalog.now(),
           updated_at = pg_catalog.now()
     where f.id = p_followup_id
       and f.kind = 'callback'
       and f.mode = 'auto'
       and f.status = 'scheduled'
       and f.auto_prepared_at is null;
    get diagnostics v_rows = row_count;
    v_changed := v_rows > 0;
  end if;

  return jsonb_build_object('ok', true, 'changed', v_changed);
end;
$$;

revoke all on function public.commit_callback_plan(uuid, timestamp with time zone, timestamp with time zone, boolean, boolean) from public, anon, authenticated;
grant execute on function public.commit_callback_plan(uuid, timestamp with time zone, timestamp with time zone, boolean, boolean) to service_role;

-- claim_due_callbacks(p_now timestamptz, p_limit int) -> jsonb
-- Internal service-role-only dispatcher claim (WALLET-02 connected-only
-- charging; unconnected outbound calls are never charged). Re-checks the
-- callback gate, wallet balance > 0 and callback_open_at hours. Candidate
-- locking query touches public.followups f only with FOR UPDATE OF f SKIP
-- LOCKED and no joins; contact/ticket/source-call context is fetched through
-- scalar subqueries per claimed row after locking. DNC/blocked contacts are
-- cancelled, missing phones become manual needs_review, open-call/dialing
-- conflicts are skipped while staying scheduled.
create or replace function public.claim_due_callbacks(p_now timestamptz, p_limit int)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_settings public.settings%rowtype;
  v_max_parallel int;
  v_limit int;
  v_wallet_balance numeric;
  v_candidate_ids uuid[] := '{}'::uuid[];
  v_candidate_id uuid;
  v_f public.followups%rowtype;
  v_f_new public.followups%rowtype;
  v_dnc boolean;
  v_blocked boolean;
  v_contact_phone text;
  v_phone text;
  v_attempt_number int;
  v_item jsonb;
  v_claimed jsonb := '[]'::jsonb;
  v_skipped_dnc int := 0;
  v_skipped_phone int := 0;
  v_skipped_open_call int := 0;
begin
  if p_now is null then
    raise exception 'invalid_payload';
  end if;

  select *
    into v_settings
    from public.settings s
   where s.id = 1;

  v_max_parallel := least(greatest(coalesce(v_settings.max_parallel_instant, 3), 1), 50);
  v_limit := least(greatest(coalesce(p_limit, v_max_parallel), 1), v_max_parallel);

  if public.callback_auto_gate_open() is not true then
    return jsonb_build_object(
      'ok', true,
      'gate_open', false,
      'claimed', '[]'::jsonb
    );
  end if;

  select coalesce(sum(we.amount), 0)
    into v_wallet_balance
    from public.wallet_entries we;

  if v_wallet_balance <= 0 then
    return jsonb_build_object(
      'ok', true,
      'gate_open', true,
      'wallet_positive', false,
      'claimed', '[]'::jsonb
    );
  end if;

  if public.callback_open_at(
       p_now,
       v_settings.callback_start,
       v_settings.callback_end,
       v_settings.callback_days
     ) is not true then
    return jsonb_build_object(
      'ok', true,
      'gate_open', true,
      'within_hours', false,
      'claimed', '[]'::jsonb
    );
  end if;

  with candidates as (
    select f.id, f.due_at
      from public.followups f
     where f.kind = 'callback'
       and f.mode = 'auto'
       and f.status = 'scheduled'
       and f.auto_prepared_at is not null
       and f.due_at is not null
       and f.due_at <= p_now - interval '60 seconds'
     order by f.due_at asc, f.id asc
     limit v_limit
     for update of f skip locked
  )
  select coalesce(array_agg(c.id order by c.due_at asc, c.id asc), '{}'::uuid[])
    into v_candidate_ids
    from candidates c;

  foreach v_candidate_id in array v_candidate_ids loop
    select *
      into v_f
      from public.followups f
     where f.id = v_candidate_id
       for update;
    if not found then
      continue;
    end if;

    v_dnc := false;
    v_blocked := false;
    v_contact_phone := null;
    if v_f.contact_id is not null then
      select coalesce(c.do_not_call, false), coalesce(c.blocked, false), c.phone_e164
        into v_dnc, v_blocked, v_contact_phone
        from public.contacts c
       where c.id = v_f.contact_id;
    end if;

    if v_dnc is true or v_blocked is true then
      update public.followups f
         set status = 'cancelled',
             last_error_code = 'do_not_call',
             updated_at = now()
       where f.id = v_f.id;
      v_skipped_dnc := v_skipped_dnc + 1;
      continue;
    end if;

    v_phone := coalesce(
      nullif(btrim(v_f.phone_e164), ''),
      nullif(btrim(v_contact_phone), '')
    );
    if v_phone is null or v_phone !~ '^\+[1-9][0-9]{7,14}$' then
      update public.followups f
         set status = 'needs_review',
             mode = 'manual',
             last_error_code = 'phone_missing',
             updated_at = now()
       where f.id = v_f.id;
      v_skipped_phone := v_skipped_phone + 1;
      continue;
    end if;

    if exists (
         select 1
           from public.calls c
          where c.phone_e164 = v_phone
            and c.ended_at is null
            and c.started_at is not null
       )
       or exists (
         select 1
           from public.followups f2
          where f2.id <> v_f.id
            and f2.phone_e164 = v_phone
            and f2.status = 'dialing'
       ) then
      v_skipped_open_call := v_skipped_open_call + 1;
      continue;
    end if;

    update public.followups f
       set status = 'dialing',
           attempts = coalesce(f.attempts, 0) + 1,
           last_error_code = null,
           updated_at = now()
     where f.id = v_f.id
    returning * into v_f_new;

    v_attempt_number := coalesce(v_f_new.attempts, 0);

    select jsonb_build_object(
      'followup_id', v_f_new.id,
      'contact_id', v_f_new.contact_id,
      'ticket_id', v_f_new.ticket_id,
      'phone_e164', v_phone,
      'requested_text', v_f_new.requested_text,
      'requested_due_at', v_f_new.requested_due_at,
      'caller_name', (select c.name from public.contacts c where c.id = v_f_new.contact_id),
      'previous_summary', (select c.last_summary from public.contacts c where c.id = v_f_new.contact_id),
      'ticket_summary', (select t.summary from public.tickets t where t.id = v_f_new.ticket_id),
      'source_call_summary', (select sc.summary from public.calls sc where sc.id = v_f_new.source_call_id),
      'attempt_number', v_attempt_number,
      'max_attempts', v_settings.callback_max_attempts,
      'mode', v_f_new.mode
    )
      into v_item;

    v_claimed := v_claimed || jsonb_build_array(v_item);
  end loop;

  return jsonb_build_object(
    'ok', true,
    'gate_open', true,
    'wallet_positive', true,
    'within_hours', true,
    'claimed', v_claimed,
    'skipped_dnc', v_skipped_dnc,
    'skipped_phone', v_skipped_phone,
    'skipped_open_call', v_skipped_open_call
  );
end;
$$;

revoke all on function public.claim_due_callbacks(timestamp with time zone, integer) from public, anon, authenticated;
grant execute on function public.claim_due_callbacks(timestamp with time zone, integer) to service_role;

-- retry_or_miss_callback(p_followup_id, p_retry_due_at, p_error_code,
--                        p_manual_needs_review) -> jsonb
-- Shared internal retry/missed helper used by record_callback_dispatch and
-- record_callback_result so both agree on max attempts, gap, gate and the
-- constant PII-free callback_missed notification. SECURITY DEFINER, pinned
-- empty search_path, revoked from public/anon/authenticated, granted only to
-- service_role.
create or replace function public.retry_or_miss_callback(
  p_followup_id uuid,
  p_retry_due_at timestamptz,
  p_error_code text,
  p_manual_needs_review boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_f public.followups%rowtype;
  v_settings public.settings%rowtype;
  v_error text;
  v_due timestamptz;
begin
  if p_followup_id is null then
    raise exception 'invalid_payload';
  end if;

  v_error := nullif(btrim(coalesce(p_error_code, '')), '');
  if v_error is null or v_error !~ '^[a-z0-9_]{1,64}$' then
    raise exception 'invalid_payload';
  end if;

  select *
    into v_f
    from public.followups f
   where f.id = p_followup_id
     for update;
  if not found then
    raise exception 'followup_not_found' using errcode = 'P0002';
  end if;

  -- CR-02: only an open scheduled/dialing callback may be retried or marked
  -- missed; terminal/closed/missed rows must never be resurrected.
  if v_f.status::text not in ('scheduled', 'dialing') then
    raise exception 'invalid_followup_state';
  end if;

  -- CR-01: transitioning a callback back to scheduled must not collide with
  -- another open callback for the same contact.
  if v_f.kind = 'callback'
     and exists (
       select 1
         from public.followups f2
        where f2.id <> p_followup_id
          and f2.contact_id = v_f.contact_id
          and f2.kind = 'callback'
          and f2.status in ('scheduled', 'dialing', 'needs_review')
     ) then
    raise exception 'invalid_followup_state';
  end if;

  select *
    into v_settings
    from public.settings s
   where s.id = 1;

  if v_f.mode = 'auto'
     and public.callback_auto_gate_open() is true
     and coalesce(v_f.attempts, 0) < coalesce(v_settings.callback_max_attempts, 1) then
    v_due := coalesce(
      p_retry_due_at,
      pg_catalog.now() + make_interval(mins => coalesce(v_settings.callback_gap_minutes, 15))
    );
    update public.followups f
       set status = 'scheduled',
           due_at = v_due,
           auto_prepared_at = pg_catalog.now(),
           last_error_code = v_error,
           updated_at = pg_catalog.now()
     where f.id = p_followup_id;
    return jsonb_build_object(
      'status', 'scheduled',
      'notified', false,
      'next_due_at', v_due
    );
  elsif v_f.mode = 'auto' then
    update public.followups f
       set status = 'missed',
           last_error_code = v_error,
           updated_at = pg_catalog.now()
     where f.id = p_followup_id;
    insert into public.notifications (kind, ref_id, body, sent)
    values (
      'callback_missed',
      p_followup_id::text,
      'Automatic callback missed after maximum attempts',
      false
    );
    return jsonb_build_object(
      'status', 'missed',
      'notified', true,
      'next_due_at', null
    );
  else
    update public.followups f
       set status = 'scheduled',
           needs_review = case
             when coalesce(p_manual_needs_review, false) is true then true
             else (f.due_at is null)
           end,
           last_error_code = v_error,
           updated_at = pg_catalog.now()
     where f.id = p_followup_id;
    return jsonb_build_object(
      'status', 'scheduled',
      'notified', false,
      'next_due_at', null
    );
  end if;
end;
$$;

revoke all on function public.retry_or_miss_callback(uuid, timestamp with time zone, text, boolean) from public, anon, authenticated;
grant execute on function public.retry_or_miss_callback(uuid, timestamp with time zone, text, boolean) to service_role;

-- record_callback_dispatch(p_followup_id, p_attempt_id, p_ok, p_error_code,
--                          p_retry_due_at) -> jsonb
-- Internal service-role-only provider dispatch result path. Success stores
-- the attempt id/time and keeps status dialing (successful outbound dispatch
-- never auto-retries or auto-marks missed; result capture is staff-driven via
-- record_callback_result). Provider dispatch failure is the only unattended
-- retry path: auto rows retry up to max attempts then become missed with a
-- constant PII-free notification; manual rows return to scheduled.
create or replace function public.record_callback_dispatch(
  p_followup_id uuid,
  p_attempt_id text,
  p_ok boolean,
  p_error_code text,
  p_retry_due_at timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_f public.followups%rowtype;
  v_attempt_id text;
  v_error text;
  v_res jsonb;
  v_status text;
  v_notified boolean;
  v_next_due timestamptz;
begin
  if p_followup_id is null then
    raise exception 'invalid_payload';
  end if;
  if p_ok is null then
    raise exception 'invalid_payload';
  end if;

  v_attempt_id := nullif(btrim(coalesce(p_attempt_id, '')), '');
  if p_ok is true then
    if v_attempt_id is null or length(v_attempt_id) > 200 then
      raise exception 'invalid_payload';
    end if;
  elsif v_attempt_id is not null and length(v_attempt_id) > 200 then
    raise exception 'invalid_payload';
  end if;

  v_error := nullif(btrim(coalesce(p_error_code, '')), '');
  if v_error is not null and v_error !~ '^[a-z0-9_]{1,64}$' then
    raise exception 'invalid_payload';
  end if;

  select *
    into v_f
    from public.followups f
   where f.id = p_followup_id
     for update;
  if not found then
    raise exception 'followup_not_found' using errcode = 'P0002';
  end if;

  -- CR-02: dispatch results apply only to a row currently dialing; terminal or
  -- closed rows are left untouched.
  if v_f.status::text <> 'dialing' then
    raise exception 'invalid_followup_state';
  end if;

  if p_ok is true then
    update public.followups f
       set last_attempt_id = v_attempt_id,
           last_attempt_at = pg_catalog.now(),
           last_error_code = null,
           updated_at = pg_catalog.now()
     where f.id = p_followup_id;
    return jsonb_build_object(
      'ok', true,
      'changed', true,
      'status', 'dialing',
      'notified', false,
      'next_due_at', null
    );
  end if;

  v_res := public.retry_or_miss_callback(
    p_followup_id,
    p_retry_due_at,
    coalesce(v_error, 'provider_error'),
    false
  );
  v_status := v_res->>'status';
  v_notified := coalesce((v_res->>'notified')::boolean, false);
  if v_res ? 'next_due_at' and jsonb_typeof(v_res -> 'next_due_at') <> 'null' then
    v_next_due := (v_res ->> 'next_due_at')::timestamptz;
  else
    v_next_due := null;
  end if;

  return jsonb_build_object(
    'ok', true,
    'changed', true,
    'status', v_status,
    'notified', v_notified,
    'next_due_at', v_next_due
  );
end;
$$;

revoke all on function public.record_callback_dispatch(uuid, text, boolean, text, timestamp with time zone) from public, anon, authenticated;
grant execute on function public.record_callback_dispatch(uuid, text, boolean, text, timestamp with time zone) to service_role;

-- record_callback_result(p_actor, p_followup_id, p_connected, p_call_id,
--                        p_outcome, p_note, p_retry_due_at) -> jsonb
-- Staff-triggered callback result capture (FOLLOW-06, FOLLOW-07, TICKET-05).
-- No unattended outbound result ingestion is claimed: staff call this after a
-- dialled callback. Connected true marks the follow-up done, persists the
-- allowlisted result_outcome, updates a linked ticket (first_response_at,
-- open -> in_progress, details last_callback_outcome/_at), inserts a constant
-- callback_result ticket_event (outcome enum or plain connected - never note
-- text) and audits ids/enums/booleans only. Connected false applies the same
-- retry/missed/manual logic as dispatch with error code not_connected.
create or replace function public.record_callback_result(
  p_actor uuid,
  p_followup_id uuid,
  p_connected boolean,
  p_call_id uuid,
  p_outcome text,
  p_note text,
  p_retry_due_at timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor public.profiles%rowtype;
  v_old public.followups%rowtype;
  v_new public.followups%rowtype;
  v_outcome text;
  v_note text;
  v_new_note text;
  v_ticket_updated boolean := false;
  v_ticket_rows int := 0;
  v_result_outcome text;
  v_res jsonb;
  v_notified boolean;
  v_next_due timestamptz;
begin
  v_actor := public.require_dashboard_actor(p_actor, array['admin', 'manager', 'agent']);
  perform pg_catalog.set_config('app.actor_id', v_actor.id::text, true);

  if p_connected is null then
    raise exception 'invalid_payload';
  end if;
  if p_followup_id is null then
    raise exception 'invalid_payload';
  end if;

  select *
    into v_old
    from public.followups f
   where f.id = p_followup_id
     for update;
  if not found then
    raise exception 'followup_not_found' using errcode = 'P0002';
  end if;

  if v_old.status::text in ('done', 'cancelled', 'superseded') then
    raise exception 'invalid_followup_state';
  end if;

  -- CR-02: a missed callback is not retried through result capture; rejecting
  -- it avoids resurrecting the row or duplicating callback_missed notices.
  if v_old.status::text = 'missed' then
    raise exception 'invalid_followup_state';
  end if;

  v_outcome := null;
  if p_outcome is not null then
    v_outcome := lower(btrim(p_outcome));
    if v_outcome not in (
      'info_given', 'ticket_created', 'callback_requested', 'visit_planned',
      'transferred', 'message_taken', 'abandoned', 'spam', 'other'
    ) then
      raise exception 'invalid_payload';
    end if;
  end if;

  if p_connected is false and v_outcome is not null then
    raise exception 'invalid_payload';
  end if;

  if p_call_id is not null then
    if not exists (select 1 from public.calls c where c.id = p_call_id) then
      raise exception 'call_not_found' using errcode = 'P0002';
    end if;
  end if;

  v_note := null;
  if p_note is not null then
    v_note := nullif(btrim(p_note), '');
    if v_note is not null and length(v_note) > 500 then
      raise exception 'invalid_payload';
    end if;
  end if;

  if p_connected is true then
    if v_note is not null then
      if v_old.note is not null and v_old.note <> '' then
        v_new_note := left(v_old.note || E'\n' || v_note, 2000);
      else
        v_new_note := left(v_note, 2000);
      end if;
    else
      v_new_note := v_old.note;
    end if;

    update public.followups f
       set status = 'done',
           done_call_id = coalesce(p_call_id, f.done_call_id),
           result_outcome = coalesce(v_outcome, f.result_outcome),
           last_error_code = null,
           note = v_new_note,
           updated_at = pg_catalog.now()
     where f.id = p_followup_id
    returning * into v_new;

    v_result_outcome := v_new.result_outcome;

    if v_old.ticket_id is not null then
      update public.tickets t
         set first_response_at = coalesce(t.first_response_at, pg_catalog.now()),
             status = case
               when t.status = 'open' then 'in_progress'::public.ticket_status
               else t.status
             end,
             details = case
               when v_outcome is not null then
                 coalesce(t.details, '{}'::jsonb) || jsonb_build_object(
                   'last_callback_outcome', v_outcome,
                   'last_callback_outcome_at',
                   to_char(pg_catalog.now() at time zone 'UTC', 'YYYY-MM-DD')
                     || 'T'
                     || to_char(pg_catalog.now() at time zone 'UTC', 'HH24:MI:SS')
                     || 'Z'
                 )
               else t.details
             end,
             updated_at = pg_catalog.now()
       where t.id = v_old.ticket_id;
      get diagnostics v_ticket_rows = row_count;
      if v_ticket_rows > 0 then
        v_ticket_updated := true;
        insert into public.ticket_events (ticket_id, kind, body, call_id, created_by)
        values (
          v_old.ticket_id,
          'callback_result',
          case
            when v_outcome is null then 'Callback connected'
            else 'Callback connected (outcome: ' || v_outcome || ')'
          end,
          p_call_id,
          p_actor
        );
      end if;
    end if;

    insert into public.audit_log (user_id, action, entity, entity_id, before, after)
    values (
      p_actor,
      'callback_result',
      'followup',
      p_followup_id::text,
      jsonb_build_object(
        'status', v_old.status::text,
        'attempts', coalesce(v_old.attempts, 0)
      ),
      jsonb_build_object(
        'connected', true,
        'status', 'done',
        'ticket_updated', v_ticket_updated,
        'attempts', coalesce(v_new.attempts, 0),
        'outcome', v_outcome,
        'note_present', v_note is not null
      )
    );

    return jsonb_build_object(
      'ok', true,
      'changed', true,
      'status', 'done',
      'ticket_updated', v_ticket_updated,
      'ticket_id', v_old.ticket_id,
      'result_outcome', v_result_outcome,
      'notified', false,
      'next_due_at', null
    );
  end if;

  -- Staff-reported not-connected path applies the same retry/missed logic.
  v_res := public.retry_or_miss_callback(
    p_followup_id,
    p_retry_due_at,
    'not_connected',
    true
  );
  v_notified := coalesce((v_res->>'notified')::boolean, false);
  if v_res ? 'next_due_at' and jsonb_typeof(v_res -> 'next_due_at') <> 'null' then
    v_next_due := (v_res ->> 'next_due_at')::timestamptz;
  else
    v_next_due := null;
  end if;

  select *
    into v_new
    from public.followups f
   where f.id = p_followup_id;

  insert into public.audit_log (user_id, action, entity, entity_id, before, after)
  values (
    p_actor,
    'callback_result',
    'followup',
    p_followup_id::text,
    jsonb_build_object(
      'status', v_old.status::text,
      'attempts', coalesce(v_old.attempts, 0)
    ),
    jsonb_build_object(
      'connected', false,
      'status', v_new.status::text,
      'notified', v_notified,
      'attempts', coalesce(v_new.attempts, 0)
    )
  );

  return jsonb_build_object(
    'ok', true,
    'changed', true,
    'status', v_new.status::text,
    'ticket_updated', false,
    'ticket_id', v_new.ticket_id,
    'result_outcome', v_new.result_outcome,
    'notified', v_notified,
    'next_due_at', v_next_due
  );
end;
$$;

revoke all on function public.record_callback_result(uuid, uuid, boolean, uuid, text, text, timestamp with time zone) from public, anon, authenticated;
grant execute on function public.record_callback_result(uuid, uuid, boolean, uuid, text, text, timestamp with time zone) to service_role;

-- apply_transfer_enrichment(p_call_id, p_transfer_answered, p_transfer_status,
--                           p_source) -> jsonb
-- Internal service-role-only transfer truth enrichment (CALLER-06, S20).
-- Staff human_override transfer_answered always wins (skip with reason
-- human_override); re-applying identical values is an idempotent no-op; only
-- source analytics and allowlisted forwarded-call statuses are accepted.
-- Audit records transfer booleans/status/source only - no PII.
create or replace function public.apply_transfer_enrichment(
  p_call_id uuid,
  p_transfer_answered boolean,
  p_transfer_status text,
  p_source text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_call public.calls%rowtype;
  v_new public.calls%rowtype;
  v_status text;
  v_source text;
begin
  if p_transfer_answered is null then
    raise exception 'invalid_payload';
  end if;

  v_status := lower(btrim(coalesce(p_transfer_status, '')));
  if v_status not in ('connected', 'no_answer', 'busy', 'failed', 'voicemail', 'unknown') then
    raise exception 'invalid_payload';
  end if;

  v_source := lower(btrim(coalesce(p_source, '')));
  if v_source <> 'analytics' then
    raise exception 'invalid_payload';
  end if;

  select *
    into v_call
    from public.calls c
   where c.id = p_call_id
     for update;
  if not found then
    raise exception 'call_not_found' using errcode = 'P0002';
  end if;

  if coalesce(v_call.transferred, false) is not true then
    raise exception 'call_not_transferred';
  end if;

  if jsonb_typeof(coalesce(v_call.human_override, '{}'::jsonb)) = 'object'
     and (coalesce(v_call.human_override, '{}'::jsonb) ? 'transfer_answered') then
    return jsonb_build_object(
      'ok', true,
      'changed', false,
      'reason', 'human_override',
      'transfer_answered', v_call.transfer_answered
    );
  end if;

  if v_call.transfer_answered is not distinct from p_transfer_answered
     and v_call.transfer_status is not distinct from v_status
     and v_call.transfer_source is not distinct from v_source then
    return jsonb_build_object(
      'ok', true,
      'changed', false,
      'reason', 'unchanged',
      'transfer_answered', v_call.transfer_answered
    );
  end if;

  update public.calls c
     set transfer_answered = p_transfer_answered,
         transfer_status = v_status,
         transfer_source = v_source
   where c.id = p_call_id
  returning * into v_new;

  insert into public.audit_log (user_id, action, entity, entity_id, before, after)
  values (
    null,
    'transfer_enrichment',
    'call',
    p_call_id::text,
    jsonb_build_object(
      'transfer_answered', v_call.transfer_answered,
      'transfer_status', v_call.transfer_status,
      'transfer_source', v_call.transfer_source,
      'transferred', coalesce(v_call.transferred, false)
    ),
    jsonb_build_object(
      'transfer_answered', v_new.transfer_answered,
      'transfer_status', v_new.transfer_status,
      'transfer_source', v_new.transfer_source,
      'transferred', coalesce(v_new.transferred, false)
    )
  );

  return jsonb_build_object(
    'ok', true,
    'changed', true,
    'transfer_answered', v_new.transfer_answered,
    'transfer_status', v_new.transfer_status,
    'source', 'analytics'
  );
end;
$$;

revoke all on function public.apply_transfer_enrichment(uuid, boolean, text, text) from public, anon, authenticated;
grant execute on function public.apply_transfer_enrichment(uuid, boolean, text, text) to service_role;

-- ----------------------------------------------------------------------------
-- caller_context_bundle(p_phone_e164 text) -> jsonb
-- Replacement of the 012 definition: body copied verbatim and only the
-- settings jsonb extended with transfer_number, transfer_start, transfer_end,
-- transfer_days, large_order_rule_confirmed and the transfer_gate true
-- marker so the hook-full rota path can gate on configured destination/hours.
-- SECURITY DEFINER, pinned empty search_path, service_role only.
-- ----------------------------------------------------------------------------
create or replace function public.caller_context_bundle(p_phone_e164 text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_phone text;
  v_contact_id uuid;
  v_contact jsonb;
  v_open_ticket jsonb;
  v_business_hours jsonb;
  v_holidays jsonb;
  v_staff jsonb;
  v_settings jsonb;
begin
  v_phone := nullif(btrim(coalesce(p_phone_e164, '')), '');
  v_contact := null;
  v_open_ticket := null;
  v_contact_id := null;

  if v_phone is not null then
    select c.id,
           jsonb_build_object(
             'id', c.id,
             'name', c.name,
             'language', c.language,
             'last_summary', c.last_summary,
             'blocked', coalesce(c.blocked, false),
             'is_vip', coalesce(c.is_vip, false)
           )
      into v_contact_id, v_contact
      from public.contacts c
     where c.phone_e164 = v_phone
     limit 1;

    if v_contact_id is not null then
      select jsonb_build_object(
               'id', t.id,
               'number', 'T-' || lpad(t.number::text, 4, '0'),
               'type', t.type,
               'status', t.status,
               'summary', t.summary,
               'updated_at', t.updated_at
             )
        into v_open_ticket
        from public.tickets t
       where t.contact_id = v_contact_id
         and t.status in ('open', 'in_progress', 'waiting_customer')
       order by coalesce(t.updated_at, t.created_at) desc
       limit 1;
    end if;
  end if;

  select coalesce(
           jsonb_agg(
             jsonb_build_object(
               'day_of_week', bh.day_of_week,
               'open_time', bh.open_time,
               'close_time', bh.close_time,
               'closed', coalesce(bh.closed, false)
             )
             order by bh.day_of_week
           ),
           '[]'::jsonb
         )
    into v_business_hours
    from public.business_hours bh;

  select coalesce(
           jsonb_agg(
             jsonb_build_object('day', h.day, 'name', h.name)
             order by h.day
           ),
           '[]'::jsonb
         )
    into v_holidays
    from public.holidays h;

  select coalesce(
           jsonb_agg(
             jsonb_build_object(
               'name', sd.name,
               'phone_e164', sd.phone_e164,
               'days', sd.days,
               'from_time', sd.from_time,
               'to_time', sd.to_time,
               'rank', sd.rank,
               'active', coalesce(sd.active, true)
             )
             order by sd.rank nulls last, sd.name
           ),
           '[]'::jsonb
         )
    into v_staff
    from public.staff_directory sd
   where coalesce(sd.active, true) = true;

  select jsonb_build_object(
           'transfer_enabled', coalesce(s.transfer_enabled, false),
           'timezone', coalesce(s.timezone, 'Asia/Kolkata'),
           'transfer_number', s.transfer_number,
           'transfer_start', s.transfer_start,
           'transfer_end', s.transfer_end,
           'transfer_days', to_jsonb(s.transfer_days),
           'large_order_rule_confirmed', coalesce(s.large_order_rule_confirmed, false),
           'transfer_gate', true
         )
    into v_settings
    from public.settings s
   where s.id = 1;

  if v_settings is null then
    v_settings := jsonb_build_object(
      'transfer_enabled', false,
      'timezone', 'Asia/Kolkata',
      'transfer_number', null,
      'transfer_start', null,
      'transfer_end', null,
      'transfer_days', null,
      'large_order_rule_confirmed', false,
      'transfer_gate', true
    );
  end if;

  return jsonb_build_object(
    'contact', v_contact,
    'open_ticket', v_open_ticket,
    'business_hours', v_business_hours,
    'holidays', v_holidays,
    'staff_directory', v_staff,
    'settings', v_settings
  );
end;
$$;

revoke all on function public.caller_context_bundle(text) from public, anon, authenticated;
grant execute on function public.caller_context_bundle(text) to service_role;

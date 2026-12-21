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
-- and every callback policy field is present (never invents defaults).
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
      and s.callback_max_attempts is not null
      and s.callback_gap_minutes is not null
      and s.callback_max_days_ahead is not null
  );
$$;

revoke all on function public.callback_auto_gate_open() from public, anon, authenticated;
grant execute on function public.callback_auto_gate_open() to service_role;

-- transfer_gate_open(): true only when transfers are enabled with a trimmed
-- non-empty destination number, start/end times and at least one day.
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
      and s.transfer_days is not null
      and cardinality(s.transfer_days) > 0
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
       or new.callback_max_attempts is null
       or new.callback_gap_minutes is null
       or new.callback_max_days_ahead is null then
      raise exception 'callback_gate_incomplete';
    end if;
  end if;

  if coalesce(new.transfer_enabled, false) is true then
    if new.transfer_number is null
       or btrim(new.transfer_number) = ''
       or new.transfer_start is null
       or new.transfer_end is null
       or new.transfer_days is null
       or cardinality(new.transfer_days) = 0 then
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

  -- Enabling transfers requires a complete effective gate.
  if v_transfer_enabled is true then
    if v_transfer_number is null
       or btrim(v_transfer_number) = ''
       or v_transfer_start is null
       or v_transfer_end is null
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

  update public.followups f
     set status = 'dialing',
         attempts = coalesce(f.attempts, 0) + 1,
         updated_at = pg_catalog.now(),
         assigned_to = coalesce(f.assigned_to, p_actor),
         last_error_code = null
   where f.id = p_followup_id
  returning * into v_new;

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

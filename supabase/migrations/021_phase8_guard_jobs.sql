-- ============================================================================
-- 021_phase8_guard_jobs.sql
-- Phase 8 - Safety-Net Jobs, Wallet & Billing, Reports & Alerts
-- Paste order: 21 (run after 020_phase8_pipeline_jobs.sql; frozen 001-020 are
-- unchanged - no earlier migration is edited)
--
-- NEW migration after Plan 08-04's 020. Defines the database contract for
-- the three Phase 8 guard jobs and their cron-only Edge entries
-- (JOB-04, JOB-05, JOB-06, WALLET-03, TICKET-04, OPS-03):
--
--   1. Additive escalation marker column (re-runnable):
--        tickets.sla_escalated_for_due_at timestamptz null
--      Records the due_at value for which a past-due SLA escalation was
--      already applied, so repeated cycles for the same due_at never escalate
--      twice or duplicate events.
--
--   2. public.phase8_sla_gate_open() -> boolean (SECURITY DEFINER, pinned
--      search_path = '', service_role-only execute):
--      true only when settings.sla_hours (id = 1) is a jsonb object with at
--      least one entry whose value text matches a positive numeric pattern
--      (^[0-9]+(\.[0-9]+)?$ and numeric > 0), using the same numeric
--      semantics as the migration 011 due-time calculation. Null, empty,
--      non-object, zero, negative and non-numeric values return false.
--
--   3. public.phase8_wallet_guard_cycle(p_now timestamptz) -> jsonb
--      (SECURITY DEFINER, pinned search_path = '', service_role-only execute):
--      calls public.wallet_summary(p_now) and reads alert_state.level.
--      * ok and unset levels insert zero notifications and return
--        { ok, level, alerts_created: 0 };
--      * low, one_day, zero and grace levels insert at most one pending
--        wallet_alert notification (ref_id = level) with a constant PII-free
--        body per level, sent false, delivery_status pending and dedupe_key
--        wallet_guard:<level>:<floor(extract(epoch from p_now) / 21600)>,
--        on conflict (dedupe_key) do nothing, returning alerts_created 0 or 1;
--      * repeats in later 6-hour UTC buckets raise a new alert while the
--        condition persists; a level change has its own key and alerts
--        immediately.
--      It never updates settings or wallet rows, never pauses anything and
--      never blocks wallet writes or inbound calls. No provider cost or
--      margin field is read or returned.
--
--   4. public.phase8_ticket_sla_cycle(p_now timestamptz) -> jsonb
--      (SECURITY DEFINER, pinned search_path = '', service_role-only execute):
--      * when phase8_sla_gate_open() is false returns
--        { ok, gate_open: false, near: 0, past: 0, alerts_created: 0,
--          escalated: 0 } with zero DML;
--      * when open, considers tickets with status open/in_progress/
--        waiting_customer and due_at not null. Near tickets have due_at >
--        p_now and due_at <= p_now + 60 minutes; past tickets have due_at <=
--        p_now. For each near ticket inserts one pending ticket_due_near
--        notification with body "Request T-0042 is due soon" (request number
--        only) and dedupe_key ticket_due_near:<ticket id>:<due_at epoch
--        seconds>; for each past ticket inserts one pending ticket_due_past
--        notification with body "Request T-0042 is past its due time" and
--        dedupe_key ticket_due_past:<ticket id>:<due_at epoch seconds>, both
--        on conflict (dedupe_key) do nothing and both sent false;
--      * for each past ticket whose sla_escalated_for_due_at is distinct from
--        due_at raises priority one level (low -> normal, normal -> high,
--        high -> urgent, urgent stays urgent), sets sla_escalated_for_due_at
--        to due_at and updated_at to p_now, inserts one ticket_events row
--        kind sla_escalated with constant body "Request escalated after due
--        time", created_by null and created_at p_now, and increments
--        escalated. Repeated runs for the same due_at neither escalate nor
--        duplicate alerts.
--      * returns { ok, gate_open, near, past, alerts_created, escalated }.
--      New estimate-request/complaint always-alerts remain owned by the
--      migration 018 trigger and outbox drain, not this function.
--
--   5. public.phase8_capacity_watch_cycle(p_now timestamptz) -> jsonb
--      (SECURITY DEFINER, pinned search_path = '', service_role-only execute):
--      reads settings.purchased_concurrency_limit (id = 1). When null or not
--      positive returns { ok, configured: false, peak: 0, limit: null,
--        status: unconfigured, alerts_created: 0 } with zero notifications
--      and never invents a limit. Otherwise measures peak simultaneous
--      inbound calls over [p_now - 15 minutes, p_now] using the shared
--      public.phase8_capacity_peak helper (positive-length intervals: ended_at
--      when set, else started_at + duration_sec when duration_sec > 0, else
--      p_to for ongoing null-ended rows; candidate instants = window start
--      plus inbound call starts inside the window, earliest instant on ties).
--      Limitation: public.calls is written by apply_inbound_result after a
--      call ends, so truly live in-progress calls are not visible until then;
--      null-ended ongoing rows are counted through p_now, not silently
--      ignored. Status is at_limit when peak >= limit, near when
--      peak >= 0.7 * limit, else within. For near or at_limit only, inserts
--      one pending capacity_alert notification with ref_id = status, a
--      constant body naming peak and limit only, sent false, delivery_status
--      pending and dedupe_key capacity_alert:<status>:<floor(extract(epoch
--      from p_now) / 900)>, on conflict (dedupe_key) do nothing. Returns
--      { ok, configured: true, peak, limit, status, alerts_created }.
--
-- Security: every function here is SECURITY DEFINER with pinned
-- search_path = '' and schema-qualified references. EXECUTE is revoked from
-- public, anon and authenticated and granted ONLY to service_role. No
-- authenticated grants, RLS policy changes, views, new tables, triggers,
-- Realtime publication changes or pg_cron schedules are created here. No new
-- pg_cron schedules are created and no cron schedule statement appears in
-- this file. No provider cost or margin
-- column/field exists anywhere. No secret literals appear here and no phone
-- numbers, transcripts, names or note text are written to notifications,
-- ticket_events or returned by the functions.
--
-- Re-runnable: ADD COLUMN IF NOT EXISTS, CREATE OR REPLACE FUNCTION and
-- REVOKE/GRANT statements are idempotent. PG15-17 compatible.
--
-- Expected result: "Success. No rows returned" on a fresh project. Re-running
-- the file also succeeds (NOTICEs only).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Step 1: additive SLA escalation marker column (idempotent)
-- ----------------------------------------------------------------------------
alter table public.tickets
  add column if not exists sla_escalated_for_due_at timestamptz;

-- ----------------------------------------------------------------------------
-- Step 2: public.phase8_sla_gate_open() -> boolean
-- True only when settings.sla_hours has a positive numeric entry.
-- ----------------------------------------------------------------------------
create or replace function public.phase8_sla_gate_open()
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_sla jsonb;
  v_entry record;
  v_text text;
begin
  select s.sla_hours
    into v_sla
    from public.settings s
   where s.id = 1;

  if v_sla is null or jsonb_typeof(v_sla) <> 'object' then
    return false;
  end if;

  for v_entry in
    select (e.value #>> '{}') as value_text
      from jsonb_each(v_sla) as e(key, value)
  loop
    v_text := v_entry.value_text;
    if v_text is not null
       and v_text ~ '^[0-9]+(\.[0-9]+)?$'
       and v_text::numeric > 0 then
      return true;
    end if;
  end loop;

  return false;
end;
$$;

revoke all on function public.phase8_sla_gate_open() from public, anon, authenticated;
grant execute on function public.phase8_sla_gate_open() to service_role;

-- ----------------------------------------------------------------------------
-- Step 3: public.phase8_wallet_guard_cycle(p_now timestamptz) -> jsonb
-- Low/one-day/zero/grace credit alerts with 6-hour UTC bucket repeat dedupe.
-- Never mutates settings or wallet rows and never stops calls.
-- ----------------------------------------------------------------------------
create or replace function public.phase8_wallet_guard_cycle(p_now timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := coalesce(p_now, pg_catalog.now());
  v_summary jsonb;
  v_level text;
  v_body text;
  v_bucket bigint;
  v_inserted int := 0;
begin
  v_summary := public.wallet_summary(v_now);

  if v_summary is null or jsonb_typeof(v_summary) <> 'object' then
    return jsonb_build_object('ok', true, 'level', 'unset', 'alerts_created', 0);
  end if;

  v_level := coalesce(v_summary -> 'alert_state' ->> 'level', 'ok');

  if v_level in ('low', 'one_day', 'zero', 'grace') then
    v_body := case v_level
      when 'low' then 'Credit balance is low'
      when 'one_day' then 'About one day of credit left'
      when 'zero' then 'Credit balance is at or below zero; calls continue'
      when 'grace' then 'Credit balance reached the negative grace limit; calls continue'
    end;

    v_bucket := pg_catalog.floor(extract(epoch from v_now) / 21600)::bigint;

    insert into public.notifications (
      kind, ref_id, body, sent, dedupe_key, delivery_status
    )
    values (
      'wallet_alert',
      v_level,
      v_body,
      false,
      'wallet_guard:' || v_level || ':' || v_bucket::text,
      'pending'
    )
    on conflict (dedupe_key) where dedupe_key is not null do nothing;

    get diagnostics v_inserted = row_count;
    return jsonb_build_object(
      'ok', true,
      'level', v_level,
      'alerts_created', v_inserted
    );
  end if;

  return jsonb_build_object(
    'ok', true,
    'level', v_level,
    'alerts_created', 0
  );
end;
$$;

revoke all on function public.phase8_wallet_guard_cycle(timestamp with time zone) from public, anon, authenticated;
grant execute on function public.phase8_wallet_guard_cycle(timestamp with time zone) to service_role;

-- ----------------------------------------------------------------------------
-- Step 4: public.phase8_ticket_sla_cycle(p_now timestamptz) -> jsonb
-- Gate-off no-op; near (<= 60 min) and past-due alerts plus once-per-due_at
-- one-level priority escalation with constant PII-free ticket_events row.
-- ----------------------------------------------------------------------------
create or replace function public.phase8_ticket_sla_cycle(p_now timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := coalesce(p_now, pg_catalog.now());
  v_gate boolean := false;
  v_near int := 0;
  v_past int := 0;
  v_alerts int := 0;
  v_escalated int := 0;
  v_ticket record;
  v_label text;
  v_due_key text;
  v_inserted int := 0;
  v_updated int := 0;
  v_new_priority public.ticket_priority;
begin
  v_gate := coalesce(public.phase8_sla_gate_open(), false);
  if v_gate is not true then
    return jsonb_build_object(
      'ok', true,
      'gate_open', false,
      'near', 0,
      'past', 0,
      'alerts_created', 0,
      'escalated', 0
    );
  end if;

  for v_ticket in
    select t.id, t.number, t.priority, t.due_at, t.sla_escalated_for_due_at
      from public.tickets t
     where t.status in ('open', 'in_progress', 'waiting_customer')
       and t.due_at is not null
       and t.due_at <= v_now + interval '60 minutes'
     order by t.due_at asc, t.number asc
     for update skip locked
  loop
    v_label := 'T-' || pg_catalog.lpad(v_ticket.number::text, 4, '0');
    v_due_key := pg_catalog.floor(extract(epoch from v_ticket.due_at))::bigint::text;

    if v_ticket.due_at <= v_now then
      v_past := v_past + 1;

      insert into public.notifications (
        kind, ref_id, body, sent, dedupe_key, delivery_status
      )
      values (
        'ticket_due_past',
        v_ticket.id::text,
        'Request ' || v_label || ' is past its due time',
        false,
        'ticket_due_past:' || v_ticket.id::text || ':' || v_due_key,
        'pending'
      )
      on conflict (dedupe_key) where dedupe_key is not null do nothing;
      get diagnostics v_inserted = row_count;
      v_alerts := v_alerts + v_inserted;

      if v_ticket.sla_escalated_for_due_at is distinct from v_ticket.due_at then
        v_new_priority := case v_ticket.priority::text
          when 'low' then 'normal'::public.ticket_priority
          when 'normal' then 'high'::public.ticket_priority
          when 'high' then 'urgent'::public.ticket_priority
          else 'urgent'::public.ticket_priority
        end;

        update public.tickets t
           set priority = v_new_priority,
               sla_escalated_for_due_at = v_ticket.due_at,
               updated_at = v_now
         where t.id = v_ticket.id
           and t.sla_escalated_for_due_at is distinct from v_ticket.due_at;
        get diagnostics v_updated = row_count;

        if v_updated > 0 then
          insert into public.ticket_events (
            ticket_id, kind, body, call_id, created_by, created_at
          )
          values (
            v_ticket.id,
            'sla_escalated',
            'Request escalated after due time',
            null,
            null,
            v_now
          );
          v_escalated := v_escalated + 1;
        end if;
      end if;
    else
      v_near := v_near + 1;

      insert into public.notifications (
        kind, ref_id, body, sent, dedupe_key, delivery_status
      )
      values (
        'ticket_due_near',
        v_ticket.id::text,
        'Request ' || v_label || ' is due soon',
        false,
        'ticket_due_near:' || v_ticket.id::text || ':' || v_due_key,
        'pending'
      )
      on conflict (dedupe_key) where dedupe_key is not null do nothing;
      get diagnostics v_inserted = row_count;
      v_alerts := v_alerts + v_inserted;
    end if;
  end loop;

  return jsonb_build_object(
    'ok', true,
    'gate_open', true,
    'near', v_near,
    'past', v_past,
    'alerts_created', v_alerts,
    'escalated', v_escalated
  );
end;
$$;

revoke all on function public.phase8_ticket_sla_cycle(timestamp with time zone) from public, anon, authenticated;
grant execute on function public.phase8_ticket_sla_cycle(timestamp with time zone) to service_role;

-- ----------------------------------------------------------------------------
-- Step 5: public.phase8_capacity_watch_cycle(p_now timestamptz) -> jsonb
-- 15-minute inbound peak concurrency against 70% of the configured purchased
-- limit; unconfigured with zero alerts when the limit is null/nonpositive.
-- ----------------------------------------------------------------------------
create or replace function public.phase8_capacity_watch_cycle(p_now timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := coalesce(p_now, pg_catalog.now());
  v_limit int;
  v_window_start timestamptz;
  v_peak jsonb;
  v_peak_count int := 0;
  v_status text;
  v_bucket bigint;
  v_inserted int := 0;
begin
  select s.purchased_concurrency_limit
    into v_limit
    from public.settings s
   where s.id = 1;

  if v_limit is null or v_limit <= 0 then
    return jsonb_build_object(
      'ok', true,
      'configured', false,
      'peak', 0,
      'limit', null,
      'status', 'unconfigured',
      'alerts_created', 0
    );
  end if;

  v_window_start := v_now - interval '15 minutes';
  v_peak := public.phase8_capacity_peak(v_window_start, v_now);

  if v_peak is not null
     and jsonb_typeof(v_peak) = 'object'
     and (v_peak ->> 'peak_concurrent') is not null then
    v_peak_count := (v_peak ->> 'peak_concurrent')::int;
  else
    v_peak_count := 0;
  end if;

  if v_peak_count >= v_limit then
    v_status := 'at_limit';
  elsif v_peak_count >= (v_limit * 0.7) then
    v_status := 'near';
  else
    v_status := 'within';
  end if;

  if v_status in ('near', 'at_limit') then
    v_bucket := pg_catalog.floor(extract(epoch from v_now) / 900)::bigint;

    insert into public.notifications (
      kind, ref_id, body, sent, dedupe_key, delivery_status
    )
    values (
      'capacity_alert',
      v_status,
      'Peak concurrent calls ' || v_peak_count::text
        || ' against call limit ' || v_limit::text,
      false,
      'capacity_alert:' || v_status || ':' || v_bucket::text,
      'pending'
    )
    on conflict (dedupe_key) where dedupe_key is not null do nothing;
    get diagnostics v_inserted = row_count;
  end if;

  return jsonb_build_object(
    'ok', true,
    'configured', true,
    'peak', v_peak_count,
    'limit', v_limit,
    'status', v_status,
    'alerts_created', v_inserted
  );
end;
$$;

revoke all on function public.phase8_capacity_watch_cycle(timestamp with time zone) from public, anon, authenticated;
grant execute on function public.phase8_capacity_watch_cycle(timestamp with time zone) to service_role;

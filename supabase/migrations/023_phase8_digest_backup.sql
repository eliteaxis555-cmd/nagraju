-- ============================================================================
-- 023_phase8_digest_backup.sql
-- Phase 8 - Safety-Net Jobs, Wallet & Billing, Reports & Alerts
-- Paste order: 23 (run after 022_phase8_retention_archive.sql; frozen 001-022
-- are unchanged - no earlier migration is edited)
--
-- NEW migration after Plan 08-06's 022. Defines the daily digest summary,
-- deterministic backup export without call transcripts, manual job-run
-- recording and digest delivery bookkeeping contract (JOB-07, JOB-09,
-- PRIV-06, SEC-03, SEC-04, T-8-37..T-8-41):
--
--   1. Private Storage bucket (only when storage.buckets exists, idempotent
--      insert on conflict do nothing, public false, no storage policies):
--        phase8-weekly-backups - service-role-only weekly/manual backup
--          copies (also provisioned by 022; ensured here for safety).
--
--   2. public.phase8_digest_summary(p_day date) -> jsonb
--      (SECURITY DEFINER, pinned search_path = '', service_role-only):
--        Treats p_day as an IST (Asia/Kolkata) calendar day and returns
--        counts only for that day plus day text:
--          { day, calls, requests, hot_leads, planned_visits, missed_due,
--            sla_gate_open }
--        calls = inbound calls with started_at in the IST day;
--        requests = tickets created in the day;
--        hot_leads = contacts with band 'hot' and last_call_at in the day;
--        planned_visits = calls with visit_planned true in the day;
--        missed_due = non-closed tickets with due_at before the end of that
--          IST day when phase8_sla_gate_open() is true, else 0;
--        sla_gate_open = public.phase8_sla_gate_open().
--      No names, phone numbers, transcripts, emails, notes or variables are
--      returned.
--
--   3. public.phase8_build_backup_export(p_now timestamptz) -> jsonb
--      (SECURITY DEFINER, pinned search_path = '', service_role-only):
--        Returns a deterministic JSON object:
--          { export_version: 1, generated_at,
--            tables: { contacts, calls, tickets, followups,
--                      wallet_entries } }
--        Explicit column lists only: contacts all columns including
--        created_at; calls every public.calls column EXCEPT transcript
--        (no transcript key or value anywhere); tickets, followups and
--        wallet_entries all columns. Rows are ordered deterministically by
--        id. Profiles, auth users, settings, webhook_events, tool_requests,
--        notifications, job_runs, agent config and secrets are excluded.
--
--   4. public.phase8_record_job_run(p_job text, p_started_at timestamptz,
--      p_ok boolean, p_detail jsonb) -> jsonb
--      (SECURITY DEFINER, pinned search_path = '', service_role-only):
--        Validates p_job is exactly one of the 13 known job ids (manual
--        backup uses 'weekly-export' with detail trigger 'manual'; there is
--        no separate manual-export job id), validates p_started_at not null
--        and p_ok boolean, filters p_detail through
--        public.phase8_safe_job_detail, inserts a job_runs row and returns
--        { ok: true, run_id }. No raw/PII detail is stored.
--
--   5. public.phase8_record_digest_delivery(p_day date, p_status text,
--      p_sent boolean, p_summary jsonb) -> jsonb
--      (SECURITY DEFINER, pinned search_path = '', service_role-only):
--        Validates p_day not null, p_status in provider_accepted /
--        not_configured / failed, p_sent boolean and p_summary jsonb object.
--        Builds a constant PII-free body text from allowlisted summary
--        counts and p_day only, upserts one notification row per IST day
--        with kind daily_digest, ref_id p_day::text, dedupe_key
--        'daily_digest:' || p_day::text, sent and delivery_status, and
--        returns { ok: true, notification_id }. Repeat invocations update
--        the same row rather than creating duplicates.
--
-- Security: every function here is SECURITY DEFINER with pinned
-- search_path = '' and schema-qualified references. EXECUTE is revoked from
-- public, anon and authenticated and granted ONLY to service_role. No new
-- pg_cron schedules are created and no cron schedule statement appears in
-- this file. No provider cost or margin column/field exists anywhere in this
-- file. No secret literals appear here and no phone numbers, transcripts,
-- names or other PII are returned or written to notifications.
-- PG15-17 compatible.
--
-- Re-runnable: guarded bucket insert with ON CONFLICT DO NOTHING, CREATE OR
-- REPLACE FUNCTION and idempotent REVOKE/GRANT statements are safe to re-run.
--
-- Expected result: "Success. No rows returned" on a fresh project. Re-running
-- the file also succeeds (NOTICEs only).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Step 1: private Storage bucket (only when the storage schema exists;
-- public false, no storage policies added so access stays service-role only)
-- ----------------------------------------------------------------------------
do $$
begin
  if pg_catalog.to_regclass('storage.buckets') is not null then
    execute $q$
      insert into storage.buckets (id, name, public)
      values ('phase8-weekly-backups', 'phase8-weekly-backups', false)
      on conflict (id) do nothing
    $q$;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- Step 2: public.phase8_digest_summary(p_day date) -> jsonb
-- IST calendar-day counts only; no PII keys or values.
-- ----------------------------------------------------------------------------
create or replace function public.phase8_digest_summary(p_day date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_day_start timestamptz;
  v_day_end timestamptz;
  v_calls int := 0;
  v_requests int := 0;
  v_hot int := 0;
  v_planned int := 0;
  v_missed int := 0;
  v_gate boolean := false;
begin
  if p_day is null then
    raise exception 'invalid_payload' using errcode = '22023';
  end if;

  v_day_start := (p_day::timestamp at time zone 'Asia/Kolkata');
  v_day_end := ((p_day + 1)::timestamp at time zone 'Asia/Kolkata');
  v_gate := coalesce(public.phase8_sla_gate_open(), false);

  select count(*)::int
    into v_calls
    from public.calls c
   where c.direction = 'inbound'
     and c.started_at >= v_day_start
     and c.started_at < v_day_end;

  select count(*)::int
    into v_requests
    from public.tickets t
   where t.created_at >= v_day_start
     and t.created_at < v_day_end;

  select count(*)::int
    into v_hot
    from public.contacts ct
   where ct.band = 'hot'::public.score_band
     and ct.last_call_at >= v_day_start
     and ct.last_call_at < v_day_end;

  select count(*)::int
    into v_planned
    from public.calls c
   where c.visit_planned is true
     and c.started_at >= v_day_start
     and c.started_at < v_day_end;

  if v_gate then
    select count(*)::int
      into v_missed
      from public.tickets t
     where t.status::text not in ('resolved', 'closed')
       and t.due_at is not null
       and t.due_at < v_day_end;
  else
    v_missed := 0;
  end if;

  return jsonb_build_object(
    'day', pg_catalog.to_char(p_day, 'YYYY-MM-DD'),
    'calls', v_calls,
    'requests', v_requests,
    'hot_leads', v_hot,
    'planned_visits', v_planned,
    'missed_due', v_missed,
    'sla_gate_open', v_gate
  );
end;
$$;

revoke all on function public.phase8_digest_summary(date) from public, anon, authenticated;
grant execute on function public.phase8_digest_summary(date) to service_role;

-- ----------------------------------------------------------------------------
-- Step 3: public.phase8_build_backup_export(p_now timestamptz) -> jsonb
-- Deterministic export of explicit columns only; calls omit transcript.
-- ----------------------------------------------------------------------------
create or replace function public.phase8_build_backup_export(p_now timestamptz)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := coalesce(p_now, pg_catalog.now());
  v_generated_at text;
  v_contacts jsonb;
  v_calls jsonb;
  v_tickets jsonb;
  v_followups jsonb;
  v_wallet_entries jsonb;
begin
  v_generated_at := pg_catalog.to_char(
    v_now at time zone 'UTC',
    'YYYY-MM-DD"T"HH24:MI:SS"Z"'
  );

  v_contacts := (
    select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]'::jsonb)
    from (
      select
        c.id,
        c.phone_e164,
        c.name,
        c.email,
        c.language,
        c.aliases,
        c.tags,
        c.custom,
        c.is_vip,
        c.blocked,
        c.block_reason,
        c.do_not_call,
        c.call_count,
        c.last_call_at,
        c.last_summary,
        c.lead_status,
        c.score,
        c.band,
        c.score_locked,
        c.score_breakdown,
        c.visit_planned,
        c.last_event_at,
        c.created_at,
        c.score_history
      from public.contacts c
    ) x
  );

  v_calls := (
    select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]'::jsonb)
    from (
      select
        c.id,
        c.interaction_id,
        c.attempt_id,
        c.direction,
        c.purpose,
        c.followup_id,
        c.contact_id,
        c.phone_e164,
        c.dialed_number,
        c.deployment_id,
        c.agent_id,
        c.agent_version,
        c.catalog_version,
        c.started_at,
        c.ended_at,
        c.duration_sec,
        c.billed_minutes,
        c.charge,
        c.variables,
        c.intent,
        c.outcome,
        c.sentiment,
        c.urgency,
        c.language,
        c.product_category,
        c.brand,
        c.series,
        c.quantity_text,
        c.site_in_vizag,
        c.estimate_required,
        c.quoted_items,
        c.visit_branch,
        c.visit_time_text,
        c.unanswered_question,
        c.summary,
        c.transferred,
        c.end_reason,
        c.ticket_id,
        c.review_state,
        c.human_override,
        c.audio_state,
        c.audio_path,
        c.triggered_by,
        c.starred_for_archive,
        c.transfer_answered,
        c.visit_planned,
        c.last_event_at,
        c.created_at,
        c.review_flags,
        c.transfer_source,
        c.transfer_status,
        c.audio_archived_bytes,
        c.audio_archived_at,
        c.audio_evicted_at
      from public.calls c
    ) x
  );

  v_tickets := (
    select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]'::jsonb)
    from (
      select
        t.id,
        t.number,
        t.contact_id,
        t.source_call_id,
        t.type,
        t.priority,
        t.status,
        t.summary,
        t.details,
        t.source,
        t.assigned_to,
        t.due_at,
        t.first_response_at,
        t.resolved_at,
        t.outcome,
        t.resolution_note,
        t.repeat_count,
        t.created_at,
        t.updated_at,
        t.sla_escalated_for_due_at
      from public.tickets t
    ) x
  );

  v_followups := (
    select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]'::jsonb)
    from (
      select
        f.id,
        f.contact_id,
        f.ticket_id,
        f.kind,
        f.status,
        f.mode,
        f.phone_e164,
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
    ) x
  );

  v_wallet_entries := (
    select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]'::jsonb)
    from (
      select
        w.id,
        w.kind,
        w.amount,
        w.gst_amount,
        w.reference,
        w.note,
        w.call_id,
        w.created_by,
        w.created_at,
        w.idempotency_key
      from public.wallet_entries w
    ) x
  );

  return jsonb_build_object(
    'export_version', 1,
    'generated_at', v_generated_at,
    'tables', jsonb_build_object(
      'contacts', v_contacts,
      'calls', v_calls,
      'tickets', v_tickets,
      'followups', v_followups,
      'wallet_entries', v_wallet_entries
    )
  );
end;
$$;

revoke all on function public.phase8_build_backup_export(timestamp with time zone) from public, anon, authenticated;
grant execute on function public.phase8_build_backup_export(timestamp with time zone) to service_role;

-- ----------------------------------------------------------------------------
-- Step 4: public.phase8_record_job_run(...) -> jsonb
-- Validates the 13 known job ids and stores only allowlisted detail.
-- ----------------------------------------------------------------------------
create or replace function public.phase8_record_job_run(
  p_job text,
  p_started_at timestamptz,
  p_ok boolean,
  p_detail jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_job text := lower(btrim(coalesce(p_job, '')));
  v_detail jsonb;
  v_run_id bigint;
begin
  if v_job not in (
    'keep-warm', 'dispatch-due', 'retry-events', 'reconcile',
    'lost-call-check', 'ticket-sla', 'wallet-guard', 'capacity-watch',
    'audio-archive', 'daily-maintenance', 'weekly-export', 'daily-digest',
    'heartbeat'
  ) then
    raise exception 'invalid_payload' using errcode = '22023';
  end if;

  if p_started_at is null then
    raise exception 'invalid_payload' using errcode = '22023';
  end if;

  if p_ok is null then
    raise exception 'invalid_payload' using errcode = '22023';
  end if;

  v_detail := public.phase8_safe_job_detail(coalesce(p_detail, '{}'::jsonb));

  insert into public.job_runs (job, started_at, ok, detail)
  values (v_job, p_started_at, p_ok, v_detail)
  returning id into v_run_id;

  return jsonb_build_object('ok', true, 'run_id', v_run_id);
end;
$$;

revoke all on function public.phase8_record_job_run(text, timestamp with time zone, boolean, jsonb) from public, anon, authenticated;
grant execute on function public.phase8_record_job_run(text, timestamp with time zone, boolean, jsonb) to service_role;

-- ----------------------------------------------------------------------------
-- Step 5: public.phase8_record_digest_delivery(...) -> jsonb
-- One deduped daily_digest notification row per IST day; PII-free body.
-- ----------------------------------------------------------------------------
create or replace function public.phase8_record_digest_delivery(
  p_day date,
  p_status text,
  p_sent boolean,
  p_summary jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_day_text text;
  v_calls bigint := 0;
  v_requests bigint := 0;
  v_hot bigint := 0;
  v_planned bigint := 0;
  v_missed bigint := 0;
  v_gate boolean := false;
  v_body text;
  v_id bigint;
begin
  if p_day is null then
    raise exception 'invalid_payload' using errcode = '22023';
  end if;

  if p_status is null
     or p_status not in ('provider_accepted', 'not_configured', 'failed') then
    raise exception 'invalid_payload' using errcode = '22023';
  end if;

  if p_sent is null then
    raise exception 'invalid_payload' using errcode = '22023';
  end if;

  if p_summary is null or jsonb_typeof(p_summary) <> 'object' then
    raise exception 'invalid_payload' using errcode = '22023';
  end if;

  if jsonb_typeof(p_summary -> 'calls') = 'number'
     and (p_summary ->> 'calls') ~ '^[0-9]+$' then
    v_calls := (p_summary ->> 'calls')::bigint;
  end if;
  if jsonb_typeof(p_summary -> 'requests') = 'number'
     and (p_summary ->> 'requests') ~ '^[0-9]+$' then
    v_requests := (p_summary ->> 'requests')::bigint;
  end if;
  if jsonb_typeof(p_summary -> 'hot_leads') = 'number'
     and (p_summary ->> 'hot_leads') ~ '^[0-9]+$' then
    v_hot := (p_summary ->> 'hot_leads')::bigint;
  end if;
  if jsonb_typeof(p_summary -> 'planned_visits') = 'number'
     and (p_summary ->> 'planned_visits') ~ '^[0-9]+$' then
    v_planned := (p_summary ->> 'planned_visits')::bigint;
  end if;
  if jsonb_typeof(p_summary -> 'missed_due') = 'number'
     and (p_summary ->> 'missed_due') ~ '^[0-9]+$' then
    v_missed := (p_summary ->> 'missed_due')::bigint;
  end if;
  if jsonb_typeof(p_summary -> 'sla_gate_open') = 'boolean' then
    v_gate := (p_summary ->> 'sla_gate_open')::boolean;
  end if;

  v_day_text := pg_catalog.to_char(p_day, 'YYYY-MM-DD');
  v_body := 'Daily summary for ' || v_day_text
    || ': calls ' || v_calls::text
    || ', requests ' || v_requests::text
    || ', hot leads ' || v_hot::text
    || ', planned visits ' || v_planned::text
    || ', missed due ' || v_missed::text
    || ', SLA gate ' || case when v_gate then 'open' else 'closed' end
    || '.';

  insert into public.notifications (
    kind, ref_id, body, sent, delivery_status, dedupe_key
  )
  values (
    'daily_digest',
    v_day_text,
    v_body,
    p_sent,
    p_status,
    'daily_digest:' || v_day_text
  )
  on conflict (dedupe_key) where dedupe_key is not null
  do update set
    body = excluded.body,
    sent = excluded.sent,
    delivery_status = excluded.delivery_status,
    updated_at = pg_catalog.now()
  returning id into v_id;

  return jsonb_build_object('ok', true, 'notification_id', v_id);
end;
$$;

revoke all on function public.phase8_record_digest_delivery(date, text, boolean, jsonb) from public, anon, authenticated;
grant execute on function public.phase8_record_digest_delivery(date, text, boolean, jsonb) to service_role;

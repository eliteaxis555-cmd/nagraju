-- ============================================================================
-- 020_phase8_pipeline_jobs.sql
-- Phase 8 - Safety-Net Jobs, Wallet & Billing, Reports & Alerts
-- Paste order: 20 (run after 019_phase8_reports.sql; frozen 001-019 are
-- unchanged - no earlier migration is edited)
--
-- NEW migration after Plan 08-03's 019. Defines the pipeline safety-net
-- database contract consumed by the reconcile, lost-call-check and
-- lost-call-import Edge Functions (PIPE-13, PIPE-14, PIPE-15, PRIV-04,
-- SEC-03, OPS-05):
--
--   1. Internal table and index (re-runnable):
--        public.phase8_missed_call_sources
--          (source text not null, source_key text not null,
--           followup_id uuid references public.followups (id) on delete set
--           null, matched_call_id uuid references public.calls (id) on
--           delete set null, created_at timestamptz default now(),
--           primary key (source, source_key))
--        RLS enabled and all privileges revoked from public, anon and
--        authenticated (no policies; service_role-only access). No sequence
--        is created (natural composite primary key).
--        calls_phone_started_idx on public.calls (phone_e164, started_at)
--        for the +-120 second missed-call correlation lookup.
--
--   2. public.phase8_apply_reconciled_result(p_interaction_id text,
--      p_result jsonb) -> jsonb (SECURITY DEFINER, pinned search_path = '',
--      service_role-only execute). Validates a nonblank interaction id and
--      that p_result is a jsonb object whose interaction_id equals
--      p_interaction_id (else invalid_payload). In one subtransaction block:
--      inserts a minimal non-PII marker webhook_events row with source
--      'sarvam_reconcile', payload {"reconciled":true}, signature_ok true and
--      state 'received' on conflict (source, interaction_id) do nothing
--      returning id; when no row was inserted it reads the existing marker and
--      returns {ok:true, skipped:true} only when that marker is state
--      'processed' (otherwise {ok:false, error:'apply_failed'}); otherwise it
--      calls public.apply_inbound_result(event_id, p_result) and returns
--      {ok:true, processed:true}. Any raised exception is caught inside the
--      block and returns {ok:false, error:'apply_failed'} with the marker
--      insert rolled back, so no failed or stale 'sarvam_reconcile' row is
--      committed (mark_webhook_event_failed is never called). Committed marker
--      rows are state 'processed' only and therefore never match the
--      retry-events failed or stale-received candidates.
--
--   3. public.phase8_quote_mismatch_backfill(p_limit int default 100,
--      p_days int default 30) -> jsonb (SECURITY DEFINER, pinned search_path
--      = '', service_role-only execute). Clamps limit 1..500 and days 1..365,
--      selects recent inbound calls with nonblank quoted_items not already
--      carrying the quoted_mismatch review flag, computes
--      public.phase8_quoted_mismatch_reason(quoted_items) from migration 019
--      and appends 'quoted_mismatch' / sets review_state 'flagged' when a
--      reason exists without touching already-flagged rows; returns counts
--      {ok:true, scanned, flagged}.
--
--   4. public.phase8_lost_call_ingest(p_source text, p_rows jsonb) -> jsonb
--      (SECURITY DEFINER, pinned search_path = '', service_role-only
--      execute). Accepts source 'vobiz_cdr' or 'csv_upload' and a jsonb array
--      of at most 5000 rows {phone, started_at, source_key, duration_sec?}
--      (else invalid_payload). Per row (each row guarded): validates E.164
--      phone, parseable started_at and trimmed nonblank source_key up to 200
--      chars, counting invalid_rows; skips existing (source, source_key) as
--      duplicates_skipped; matches an existing inbound call only (direction =
--      'inbound', exact call phone_e164, started_at within +-120 seconds and
--      not already matched by another source row via matched_call_id),
--      records a source row with followup_id null and matched_call_id set,
--      increments matched_existing_calls and never touches calls; otherwise
--      resolves or creates the contact by phone_e164, honours contact
--      blocked OR do_not_call by recording the source row with followup_id
--      null and creating no followup or created counts; otherwise
--      inserts a followup kind 'missed_call', status 'scheduled', mode
--      'manual', contact_id, ticket_id null, phone_e164, requested_text null,
--      due_at null, needs_review false, attempts 0, source_call_id null and a
--      constant non-PII note (capped 500 chars), records the source row with
--      followup_id, appends one audit_log row action
--      'missed_call_followup_created' entity 'followup' with only source and
--      booleans (source_key_present, phone_present - never phone, source_key
--      or names) and increments missed_calls_created and followups_created.
--      Returns exact counts {ok:true, rows_received, matched_existing_calls,
--      missed_calls_created, followups_created, duplicates_skipped,
--      invalid_rows}.
--
-- Security: every table is RLS-enabled with privileges revoked from public,
-- anon and authenticated. Every function is SECURITY DEFINER with pinned
-- search_path = '' and schema-qualified references; EXECUTE is revoked from
-- public, anon and authenticated and granted ONLY to service_role. No
-- authenticated grants, policy changes, views, triggers, Realtime publication
-- changes or pg_cron schedules are created here. No new pg_cron schedules are
-- created and no cron.schedule statement appears in this file. No provider
-- cost or margin column or field exists anywhere, no secret literals appear
-- here and no phone numbers, transcripts, raw CSV text or names are written to
-- audit_log/notifications or returned by the functions.
--
-- Re-runnable: CREATE TABLE IF NOT EXISTS, CREATE INDEX IF NOT EXISTS,
-- CREATE OR REPLACE FUNCTION and REVOKE/GRANT statements are idempotent.
-- PG15-17 compatible.
--
-- Expected result: "Success. No rows returned" on a fresh project. Re-running
-- the file also succeeds (NOTICEs only).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Step 1: internal missed-call source table and correlation index
-- ----------------------------------------------------------------------------
create table if not exists public.phase8_missed_call_sources (
  source text not null,
  source_key text not null,
  followup_id uuid references public.followups (id) on delete set null,
  matched_call_id uuid references public.calls (id) on delete set null,
  created_at timestamptz default now(),
  primary key (source, source_key)
);

alter table public.phase8_missed_call_sources enable row level security;

revoke all on table public.phase8_missed_call_sources from public, anon, authenticated;

create index if not exists calls_phone_started_idx
  on public.calls (phone_e164, started_at);

-- ----------------------------------------------------------------------------
-- Step 2: public.phase8_apply_reconciled_result(p_interaction_id, p_result)
-- Reconciled result marker + apply_inbound_result in one subtransaction.
-- ----------------------------------------------------------------------------
create or replace function public.phase8_apply_reconciled_result(
  p_interaction_id text,
  p_result jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_interaction_id text := btrim(coalesce(p_interaction_id, ''));
  v_result_interaction_id text;
  v_event_id bigint := null;
  v_event_state text;
begin
  if v_interaction_id = ''
     or p_result is null
     or jsonb_typeof(p_result) <> 'object' then
    raise exception 'invalid_payload' using errcode = '22023';
  end if;

  v_result_interaction_id := p_result ->> 'interaction_id';
  if v_result_interaction_id is null
     or v_result_interaction_id = ''
     or btrim(v_result_interaction_id) <> v_result_interaction_id
     or v_result_interaction_id <> v_interaction_id then
    raise exception 'invalid_payload' using errcode = '22023';
  end if;

  begin
    insert into public.webhook_events (
      source, interaction_id, payload, signature_ok, state
    )
    values (
      'sarvam_reconcile',
      v_interaction_id,
      '{"reconciled":true}'::jsonb,
      true,
      'received'
    )
    on conflict (source, interaction_id) do nothing
    returning id into v_event_id;

    if v_event_id is null then
      select we.id, we.state
        into v_event_id, v_event_state
        from public.webhook_events we
       where we.source = 'sarvam_reconcile'
         and we.interaction_id = v_interaction_id
       limit 1;

      if v_event_id is null then
        return jsonb_build_object('ok', false, 'error', 'apply_failed');
      end if;
      if v_event_state = 'processed' then
        return jsonb_build_object('ok', true, 'skipped', true);
      end if;
      return jsonb_build_object('ok', false, 'error', 'apply_failed');
    end if;

    perform public.apply_inbound_result(v_event_id, p_result);
    return jsonb_build_object('ok', true, 'processed', true);
  exception when others then
    return jsonb_build_object('ok', false, 'error', 'apply_failed');
  end;
end;
$$;

revoke all on function public.phase8_apply_reconciled_result(text, jsonb) from public, anon, authenticated;
grant execute on function public.phase8_apply_reconciled_result(text, jsonb) to service_role;

-- ----------------------------------------------------------------------------
-- Step 3: public.phase8_quote_mismatch_backfill(p_limit, p_days)
-- Deterministic quote-safety backfill using phase8_quoted_mismatch_reason.
-- ----------------------------------------------------------------------------
create or replace function public.phase8_quote_mismatch_backfill(
  p_limit int default 100,
  p_days int default 30
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limit int := least(greatest(coalesce(p_limit, 100), 1), 500);
  v_days int := least(greatest(coalesce(p_days, 30), 1), 365);
  v_call record;
  v_reason text;
  v_scanned int := 0;
  v_flagged int := 0;
  v_updated int := 0;
begin
  for v_call in
    select c.id, c.quoted_items
      from public.calls c
     where c.direction = 'inbound'
       and c.started_at is not null
       and c.started_at >= now() - make_interval(days => v_days)
       and btrim(coalesce(c.quoted_items, '')) <> ''
       and not ('quoted_mismatch' = any (coalesce(c.review_flags, '{}'::text[])))
     order by c.started_at desc, c.id desc
     limit v_limit
     for update skip locked
  loop
    v_scanned := v_scanned + 1;
    v_reason := public.phase8_quoted_mismatch_reason(v_call.quoted_items);
    if v_reason is not null then
      update public.calls c
         set review_flags = array_append(
               coalesce(c.review_flags, '{}'::text[]),
               'quoted_mismatch'
             ),
             review_state = 'flagged'
       where c.id = v_call.id
         and not ('quoted_mismatch' = any (coalesce(c.review_flags, '{}'::text[])));
      get diagnostics v_updated = row_count;
      if v_updated > 0 then
        v_flagged := v_flagged + 1;
      end if;
    end if;
  end loop;

  return jsonb_build_object(
    'ok', true,
    'scanned', v_scanned,
    'flagged', v_flagged
  );
end;
$$;

revoke all on function public.phase8_quote_mismatch_backfill(integer, integer) from public, anon, authenticated;
grant execute on function public.phase8_quote_mismatch_backfill(integer, integer) to service_role;

-- ----------------------------------------------------------------------------
-- Step 4: public.phase8_lost_call_ingest(p_source, p_rows)
-- Idempotent missed-call correlation / follow-up creation (Vobiz CDR + CSV).
-- ----------------------------------------------------------------------------
create or replace function public.phase8_lost_call_ingest(
  p_source text,
  p_rows jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_source text := btrim(coalesce(p_source, ''));
  v_rows_received int := 0;
  v_matched int := 0;
  v_missed int := 0;
  v_followups int := 0;
  v_duplicates int := 0;
  v_invalid int := 0;
  v_row jsonb;
  v_index int;
  v_phone text;
  v_started_raw text;
  v_started_at timestamptz;
  v_source_key text;
  v_note text;
  v_call_id uuid;
  v_contact_id uuid;
  v_contact_do_not_call boolean := false;
  v_contact_blocked boolean := false;
  v_followup_id uuid;
  v_inserted int := 0;
begin
  if v_source not in ('vobiz_cdr', 'csv_upload') then
    raise exception 'invalid_payload' using errcode = '22023';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'invalid_payload' using errcode = '22023';
  end if;
  if jsonb_array_length(p_rows) > 5000 then
    raise exception 'invalid_payload' using errcode = '22023';
  end if;

  v_rows_received := jsonb_array_length(p_rows);
  v_note := case
    when v_source = 'vobiz_cdr' then 'Missed call from call records'
    else 'Missed call from CSV upload'
  end;

  for v_index in 0 .. (v_rows_received - 1) loop
    v_row := p_rows -> v_index;
    begin
      if v_row is null or jsonb_typeof(v_row) <> 'object' then
        v_invalid := v_invalid + 1;
        continue;
      end if;

      v_phone := btrim(coalesce(v_row ->> 'phone', ''));
      v_started_raw := btrim(coalesce(v_row ->> 'started_at', ''));
      v_source_key := btrim(coalesce(v_row ->> 'source_key', ''));

      if v_phone = ''
         or v_phone !~ '^\+[1-9][0-9]{7,14}$'
         or v_started_raw = ''
         or v_source_key = ''
         or length(v_source_key) > 200 then
        v_invalid := v_invalid + 1;
        continue;
      end if;

      begin
        v_started_at := v_started_raw::timestamptz;
      exception when others then
        v_invalid := v_invalid + 1;
        continue;
      end;

      if v_started_at is null then
        v_invalid := v_invalid + 1;
        continue;
      end if;

      if exists (
        select 1
          from public.phase8_missed_call_sources s
         where s.source = v_source
           and s.source_key = v_source_key
      ) then
        v_duplicates := v_duplicates + 1;
        continue;
      end if;

      select c.id
        into v_call_id
        from public.calls c
       where c.direction = 'inbound'
         and c.phone_e164 = v_phone
         and c.started_at is not null
         and c.started_at >= v_started_at - interval '120 seconds'
         and c.started_at <= v_started_at + interval '120 seconds'
         and not exists (
           select 1
             from public.phase8_missed_call_sources matched
            where matched.matched_call_id = c.id
         )
       order by c.started_at asc, c.id asc
       limit 1;

      if v_call_id is not null then
        insert into public.phase8_missed_call_sources (
          source, source_key, followup_id, matched_call_id
        )
        values (v_source, v_source_key, null, v_call_id)
        on conflict (source, source_key) do nothing;
        get diagnostics v_inserted = row_count;
        if v_inserted = 0 then
          v_duplicates := v_duplicates + 1;
        else
          v_matched := v_matched + 1;
        end if;
        continue;
      end if;

      v_contact_id := null;
      v_contact_do_not_call := false;
      v_contact_blocked := false;
      select c.id, coalesce(c.do_not_call, false), coalesce(c.blocked, false)
        into v_contact_id, v_contact_do_not_call, v_contact_blocked
        from public.contacts c
       where c.phone_e164 = v_phone
       limit 1;

      if v_contact_id is null then
        insert into public.contacts (phone_e164)
        values (v_phone)
        on conflict (phone_e164) do nothing;
        select c.id, coalesce(c.do_not_call, false), coalesce(c.blocked, false)
          into v_contact_id, v_contact_do_not_call, v_contact_blocked
          from public.contacts c
         where c.phone_e164 = v_phone
         limit 1;
      end if;

      if v_contact_id is null then
        v_invalid := v_invalid + 1;
        continue;
      end if;

      if v_contact_do_not_call is true or v_contact_blocked is true then
        insert into public.phase8_missed_call_sources (
          source, source_key, followup_id, matched_call_id
        )
        values (v_source, v_source_key, null, null)
        on conflict (source, source_key) do nothing;
        get diagnostics v_inserted = row_count;
        if v_inserted = 0 then
          v_duplicates := v_duplicates + 1;
        end if;
        continue;
      end if;

      insert into public.followups (
        contact_id,
        ticket_id,
        kind,
        status,
        mode,
        phone_e164,
        requested_text,
        due_at,
        needs_review,
        attempts,
        source_call_id,
        note
      )
      values (
        v_contact_id,
        null,
        'missed_call',
        'scheduled',
        'manual',
        v_phone,
        null,
        null,
        false,
        0,
        null,
        left(v_note, 500)
      )
      returning id into v_followup_id;

      insert into public.phase8_missed_call_sources (
        source, source_key, followup_id, matched_call_id
      )
      values (v_source, v_source_key, v_followup_id, null)
      on conflict (source, source_key) do nothing;
      get diagnostics v_inserted = row_count;
      if v_inserted = 0 then
        raise exception 'duplicate_source_key' using errcode = '23505';
      end if;

      insert into public.audit_log (user_id, action, entity, entity_id, before, after)
      values (
        null,
        'missed_call_followup_created',
        'followup',
        v_followup_id::text,
        null,
        jsonb_build_object(
          'source', v_source,
          'source_key_present', true,
          'phone_present', true
        )
      );

      v_missed := v_missed + 1;
      v_followups := v_followups + 1;
    exception when others then
      v_invalid := v_invalid + 1;
    end;
  end loop;

  return jsonb_build_object(
    'ok', true,
    'rows_received', v_rows_received,
    'matched_existing_calls', v_matched,
    'missed_calls_created', v_missed,
    'followups_created', v_followups,
    'duplicates_skipped', v_duplicates,
    'invalid_rows', v_invalid
  );
end;
$$;

revoke all on function public.phase8_lost_call_ingest(text, jsonb) from public, anon, authenticated;
grant execute on function public.phase8_lost_call_ingest(text, jsonb) to service_role;

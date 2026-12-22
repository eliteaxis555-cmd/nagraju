-- ============================================================================
-- 022_phase8_retention_archive.sql
-- Phase 8 - Safety-Net Jobs, Wallet & Billing, Reports & Alerts
-- Paste order: 22 (run after 021_phase8_guard_jobs.sql; frozen 001-021 are
-- unchanged - no earlier migration is edited)
--
-- NEW migration after Plan 08-05's 021. Defines the free-plan protection,
-- privacy guardrail and audio archive contract (JOB-03, JOB-08, PRIV-03,
-- PRIV-06, T-8-31..T-8-35):
--
--   1. Additive schema (re-runnable):
--        settings.transcript_retention_days int null
--        calls.audio_archived_bytes bigint null
--        calls.audio_archived_at timestamptz null
--        calls.audio_evicted_at timestamptz null
--        calls_audio_archive_idx on public.calls (audio_state,
--          starred_for_archive, started_at)
--      Idempotent private Storage buckets (only when storage.buckets exists,
--      public false, no bucket policies for authenticated):
--        phase8-call-audio       - service-role-only archived call WAVs
--        phase8-weekly-backups   - service-role-only weekly backup copies
--          (bucket provisioned here; used by Plan 08-07)
--
--   2. Percentage helpers (SECURITY DEFINER, pinned search_path = '',
--      service_role-only execute):
--        phase8_db_percent() -> numeric
--          pg_database_size(current_database()) / 500 MB * 100 rounded to
--          one decimal.
--        phase8_storage_percent() -> numeric
--          sum of storage.objects metadata size / 1 GB * 100 rounded to one
--          decimal; safe fallback 0 when storage.objects is unavailable.
--
--   3. public.phase8_daily_maintenance(p_now timestamptz) -> jsonb
--      (SECURITY DEFINER, pinned search_path = '', service_role-only):
--        * raw payload purge: webhook_events older than 7 days have payload
--          replaced with '{}'::jsonb (rows and idempotency metadata kept);
--          tool_requests older than 7 days have request/response set null
--          only when either was not null; raw_payloads_purged is the sum of
--          cleared rows;
--        * job log purge: delete job_dispatches dispatched_at older than 7
--          days, job_runs started_at older than 30 days, notifications
--          created_at older than 90 days excluding delivery_status sending,
--          and (only when to_regclass('cron.job_run_details') is not null,
--          via dynamic EXECUTE with insufficient_privilege/undefined_table
--          caught to zero) cron.job_run_details end_time older than 7 days;
--          job_logs_purged is the sum of all deleted rows including the
--          guarded cron.job_run_details deletion count;
--        * 80 percent storage alert: when db_percent >= 80 or
--          storage_percent >= 80 insert one pending storage_alert
--          notification (ref_id daily-maintenance, constant PII-free body
--          "Database or file storage reached 80 percent of the free-plan
--          limit", dedupe key storage_alert:<IST YYYYMMDD>) on conflict do
--          nothing; alerts_created is 0 or 1;
--        * transcript guardrail: reads settings.transcript_retention_days;
--          only when it is not null and > 0 AND db_percent >= 80 trim up to
--          500 oldest calls with non-null transcript whose started_at is
--          older than p_now minus transcript_retention_days days by setting
--          transcript = null (never audio columns, never call rows);
--          transcript_trimmed otherwise 0; transcript_retention_days null
--          when unset;
--        * returns { ok, raw_payloads_purged, job_logs_purged, db_percent,
--          storage_percent, transcript_trimmed, transcript_retention_days,
--          alerts_created }.
--      Never deletes settings, profiles, auth, calls or wallet rows.
--
--   4. Audio archive RPCs (SECURITY DEFINER, pinned search_path = '',
--      service_role-only):
--        phase8_audio_archive_state() -> jsonb
--          { ok, audio_mode, cap_mb, cap_bytes, archive_bytes,
--            archived_count, pending_count }
--          cap_mb = greatest(coalesce(audio_archive_cap_mb, 600), 1),
--          cap_bytes = cap_mb * 1024 * 1024, archive_bytes = sum of
--          audio_archived_bytes over audio_state archived.
--        phase8_audio_archive_pending(p_limit int) -> jsonb
--          { ok, pending: [{ call_id, interaction_id, started_at,
--            starred_for_archive, audio_state, app_id }] }
--          limit clamped 1..50; ordered started_at asc then id; only calls
--          with non-null interaction_id, non-null ended_at, joined
--          agents.sarvam_app_id non-blank via calls.agent_id, audio_state in
--          remote/archive_pending (never archived/archiving/evicted) and mode
--          criteria: on_demand never, flagged_only archive_pending or
--          starred_for_archive, all remote/archive_pending. app_id is the
--          trimmed agents.sarvam_app_id.
--        phase8_audio_archive_evict_candidates(p_need_bytes bigint,
--          p_protect_call_id uuid) -> jsonb
--          { ok, candidates: [{ call_id, audio_path,
--            audio_archived_bytes, started_at }], total_bytes }
--          archived, unstarred, non-null audio_path calls ordered oldest
--          started_at first then id, excluding p_protect_call_id,
--          accumulating bytes until >= p_need_bytes or rows end; empty when
--          p_need_bytes <= 0.
--        phase8_audio_archive_clear(p_call_id uuid) -> jsonb
--          { ok, changed }; archived call becomes audio_state evicted with
--          audio_path/audio_archived_bytes/audio_archived_at null and
--          audio_evicted_at now(), so evicted calls are never re-selected by
--          pending in all mode and cannot loop archive -> evict -> archive.
--        phase8_audio_archive_mark(p_call_id uuid, p_path text,
--          p_bytes bigint) -> jsonb
--          { ok, changed }; rejects blank path, non-positive bytes or null
--          argument with invalid_payload; updates only existing calls in
--          audio_state remote or archive_pending to archived with path,
--          bytes and audio_archived_at = now(). Missing/ineligible calls
--          return changed false and are not modified.
--      No function deletes calls, wallets or settings, and no provider cost
--      or margin column/field exists anywhere in this file.
--
-- Security: every function here is SECURITY DEFINER with pinned
-- search_path = '' and schema-qualified references. EXECUTE is revoked from
-- public, anon and authenticated and granted ONLY to service_role. No new
-- pg_cron schedules are created and no cron schedule statement appears in
-- this file. No secret literals appear here and no phone numbers,
-- transcripts, names or other PII are written to notifications or returned.
-- PG15-17 compatible.
--
-- Re-runnable: ADD COLUMN IF NOT EXISTS, CREATE INDEX IF NOT EXISTS,
-- guarded bucket inserts with ON CONFLICT DO NOTHING, CREATE OR REPLACE
-- FUNCTION and REVOKE/GRANT statements are idempotent.
--
-- Expected result: "Success. No rows returned" on a fresh project. Re-running
-- the file also succeeds (NOTICEs only).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Step 1: additive columns and archive lookup index (idempotent)
-- ----------------------------------------------------------------------------
alter table public.settings
  add column if not exists transcript_retention_days int;

alter table public.calls
  add column if not exists audio_archived_bytes bigint;

alter table public.calls
  add column if not exists audio_archived_at timestamptz;

alter table public.calls
  add column if not exists audio_evicted_at timestamptz;

create index if not exists calls_audio_archive_idx
  on public.calls (audio_state, starred_for_archive, started_at);

-- ----------------------------------------------------------------------------
-- Step 1b: private Storage buckets (only when the storage schema exists;
-- public false, no storage policies added so access stays service-role only)
-- ----------------------------------------------------------------------------
do $$
begin
  if pg_catalog.to_regclass('storage.buckets') is not null then
    execute $q$
      insert into storage.buckets (id, name, public)
      values
        ('phase8-call-audio', 'phase8-call-audio', false),
        ('phase8-weekly-backups', 'phase8-weekly-backups', false)
      on conflict (id) do nothing
    $q$;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- Step 2: free-plan usage percentage helpers
-- ----------------------------------------------------------------------------

-- phase8_db_percent() -> numeric
-- pg_database_size / 500 MB * 100 rounded to 1 decimal.
create or replace function public.phase8_db_percent()
returns numeric
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_bytes bigint;
  v_percent numeric;
begin
  v_bytes := pg_catalog.pg_database_size(pg_catalog.current_database());
  if v_bytes is null or v_bytes < 0 then
    v_bytes := 0;
  end if;

  v_percent := pg_catalog.round(
    (v_bytes::numeric / (500::numeric * 1024 * 1024)) * 100,
    1
  );
  return coalesce(v_percent, 0);
end;
$$;

revoke all on function public.phase8_db_percent() from public, anon, authenticated;
grant execute on function public.phase8_db_percent() to service_role;

-- phase8_storage_percent() -> numeric
-- storage.objects metadata size sum / 1 GB * 100 rounded to 1 decimal;
-- safe fallback 0 when the storage table is unavailable or unreadable.
create or replace function public.phase8_storage_percent()
returns numeric
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_bytes bigint := 0;
  v_percent numeric := 0;
begin
  begin
    if pg_catalog.to_regclass('storage.objects') is null then
      return 0;
    end if;

    execute $q$
      select coalesce(
               sum(
                 case
                   when (o.metadata ->> 'size') ~ '^[0-9]+$'
                     then (o.metadata ->> 'size')::bigint
                   else 0
                 end
               ),
               0
             )::bigint
        from storage.objects o
    $q$
      into v_bytes;
  exception when others then
    v_bytes := 0;
  end;

  if v_bytes is null or v_bytes < 0 then
    v_bytes := 0;
  end if;

  v_percent := pg_catalog.round(
    (v_bytes::numeric / (1024::numeric * 1024 * 1024)) * 100,
    1
  );
  return coalesce(v_percent, 0);
end;
$$;

revoke all on function public.phase8_storage_percent() from public, anon, authenticated;
grant execute on function public.phase8_storage_percent() to service_role;

-- ----------------------------------------------------------------------------
-- Step 3: public.phase8_daily_maintenance(p_now timestamptz) -> jsonb
-- 7-day raw payload clear, 7/30/90-day log purge plus guarded 7-day
-- cron.job_run_details purge, 80% storage alert and transcript guardrail.
-- ----------------------------------------------------------------------------
create or replace function public.phase8_daily_maintenance(p_now timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := coalesce(p_now, pg_catalog.now());
  v_webhook_purged int := 0;
  v_tool_purged int := 0;
  v_dispatches_deleted int := 0;
  v_runs_deleted int := 0;
  v_notifications_deleted int := 0;
  v_cron_deleted int := 0;
  v_raw_purged int := 0;
  v_job_logs int := 0;
  v_db_percent numeric := 0;
  v_storage_percent numeric := 0;
  v_retention int;
  v_trimmed int := 0;
  v_alerts int := 0;
  v_ist_date text;
begin
  -- Raw payloads older than 7 days: clear bodies, keep rows/metadata.
  update public.webhook_events w
     set payload = '{}'::jsonb
   where w.received_at < v_now - interval '7 days'
     and w.payload is distinct from '{}'::jsonb;
  get diagnostics v_webhook_purged = row_count;

  update public.tool_requests t
     set request = null,
         response = null
   where t.created_at < v_now - interval '7 days'
     and (t.request is not null or t.response is not null);
  get diagnostics v_tool_purged = row_count;

  v_raw_purged := v_webhook_purged + v_tool_purged;

  -- Old job log and alert rows.
  delete from public.job_dispatches d
   where d.dispatched_at < v_now - interval '7 days';
  get diagnostics v_dispatches_deleted = row_count;

  delete from public.job_runs r
   where r.started_at < v_now - interval '30 days';
  get diagnostics v_runs_deleted = row_count;

  delete from public.notifications n
   where n.created_at < v_now - interval '90 days'
     and n.delivery_status is distinct from 'sending';
  get diagnostics v_notifications_deleted = row_count;

  -- Guarded pg_cron log purge: safe zero when table absent or unreadable.
  if pg_catalog.to_regclass('cron.job_run_details') is not null then
    begin
      execute 'delete from cron.job_run_details where end_time < $1'
        using v_now - interval '7 days';
      get diagnostics v_cron_deleted = row_count;
    exception
      when insufficient_privilege or undefined_table then
        v_cron_deleted := 0;
    end;
  end if;

  v_job_logs := v_dispatches_deleted
              + v_runs_deleted
              + v_notifications_deleted
              + v_cron_deleted;

  v_db_percent := coalesce(public.phase8_db_percent(), 0);
  v_storage_percent := coalesce(public.phase8_storage_percent(), 0);

  if v_db_percent >= 80 or v_storage_percent >= 80 then
    v_ist_date := pg_catalog.to_char(
      v_now at time zone 'Asia/Kolkata',
      'YYYYMMDD'
    );

    insert into public.notifications (
      kind, ref_id, body, sent, dedupe_key, delivery_status
    )
    values (
      'storage_alert',
      'daily-maintenance',
      'Database or file storage reached 80 percent of the free-plan limit',
      false,
      'storage_alert:' || v_ist_date,
      'pending'
    )
    on conflict (dedupe_key) where dedupe_key is not null do nothing;
    get diagnostics v_alerts = row_count;
  end if;

  select s.transcript_retention_days
    into v_retention
    from public.settings s
   where s.id = 1;

  if v_retention is not null
     and v_retention > 0
     and v_db_percent >= 80 then
    with target as (
      select c.id
        from public.calls c
       where c.transcript is not null
         and c.started_at is not null
         and c.started_at < v_now
             - pg_catalog.make_interval(days => v_retention)
       order by c.started_at asc, c.id asc
       limit 500
    )
    update public.calls c
       set transcript = null
      from target t
     where c.id = t.id;
    get diagnostics v_trimmed = row_count;
  end if;

  return jsonb_build_object(
    'ok', true,
    'raw_payloads_purged', v_raw_purged,
    'job_logs_purged', v_job_logs,
    'db_percent', v_db_percent,
    'storage_percent', v_storage_percent,
    'transcript_trimmed', v_trimmed,
    'transcript_retention_days', v_retention,
    'alerts_created', v_alerts
  );
end;
$$;

revoke all on function public.phase8_daily_maintenance(timestamp with time zone) from public, anon, authenticated;
grant execute on function public.phase8_daily_maintenance(timestamp with time zone) to service_role;

-- ----------------------------------------------------------------------------
-- Step 4: audio archive state/pending/eviction/clear/mark RPCs
-- ----------------------------------------------------------------------------

-- phase8_audio_archive_state() -> jsonb
create or replace function public.phase8_audio_archive_state()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_audio_mode text := 'on_demand';
  v_cap_mb int := 600;
  v_cap_bytes bigint := 0;
  v_archive_bytes bigint := 0;
  v_archived_count int := 0;
  v_pending_count int := 0;
begin
  select coalesce(s.audio_mode, 'on_demand'),
         greatest(coalesce(s.audio_archive_cap_mb, 600), 1)
    into v_audio_mode, v_cap_mb
    from public.settings s
   where s.id = 1;

  if v_audio_mode is null
     or v_audio_mode not in ('on_demand', 'flagged_only', 'all') then
    v_audio_mode := 'on_demand';
  end if;
  v_cap_mb := greatest(coalesce(v_cap_mb, 600), 1);
  v_cap_bytes := v_cap_mb::bigint * 1024 * 1024;

  select coalesce(sum(coalesce(c.audio_archived_bytes, 0)), 0)::bigint,
         count(*)::int
    into v_archive_bytes, v_archived_count
    from public.calls c
   where c.audio_state = 'archived';

  if v_audio_mode = 'on_demand' then
    v_pending_count := 0;
  else
    select count(*)::int
      into v_pending_count
      from public.calls c
      join public.agents a on a.id = c.agent_id
     where c.interaction_id is not null
       and btrim(c.interaction_id) <> ''
       and c.ended_at is not null
       and a.sarvam_app_id is not null
       and btrim(a.sarvam_app_id) <> ''
       and c.audio_state in ('remote', 'archive_pending')
       and (
         v_audio_mode = 'all'
         or (
           v_audio_mode = 'flagged_only'
           and (
             c.audio_state = 'archive_pending'
             or c.starred_for_archive is true
           )
         )
       );
  end if;

  return jsonb_build_object(
    'ok', true,
    'audio_mode', v_audio_mode,
    'cap_mb', v_cap_mb,
    'cap_bytes', v_cap_bytes,
    'archive_bytes', v_archive_bytes,
    'archived_count', v_archived_count,
    'pending_count', v_pending_count
  );
end;
$$;

revoke all on function public.phase8_audio_archive_state() from public, anon, authenticated;
grant execute on function public.phase8_audio_archive_state() to service_role;

-- phase8_audio_archive_pending(p_limit int) -> jsonb
create or replace function public.phase8_audio_archive_pending(p_limit int)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limit int := least(greatest(coalesce(p_limit, 50), 1), 50);
  v_audio_mode text := 'on_demand';
  v_rows jsonb := '[]'::jsonb;
begin
  select coalesce(s.audio_mode, 'on_demand')
    into v_audio_mode
    from public.settings s
   where s.id = 1;

  if v_audio_mode is null
     or v_audio_mode not in ('on_demand', 'flagged_only', 'all') then
    v_audio_mode := 'on_demand';
  end if;

  if v_audio_mode = 'on_demand' then
    return jsonb_build_object('ok', true, 'pending', '[]'::jsonb);
  end if;

  select coalesce(
           jsonb_agg(
             jsonb_build_object(
               'call_id', q.id,
               'interaction_id', q.interaction_id,
               'started_at', q.started_at,
               'starred_for_archive', q.starred_for_archive,
               'audio_state', q.audio_state,
               'app_id', q.app_id
             )
             order by q.started_at asc, q.id asc
           ),
           '[]'::jsonb
         )
    into v_rows
    from (
      select c.id,
             c.interaction_id,
             c.started_at,
             c.starred_for_archive,
             c.audio_state,
             btrim(a.sarvam_app_id) as app_id
        from public.calls c
        join public.agents a on a.id = c.agent_id
       where c.interaction_id is not null
         and btrim(c.interaction_id) <> ''
         and c.ended_at is not null
         and a.sarvam_app_id is not null
         and btrim(a.sarvam_app_id) <> ''
         and c.audio_state in ('remote', 'archive_pending')
         and (
           v_audio_mode = 'all'
           or (
             v_audio_mode = 'flagged_only'
             and (
               c.audio_state = 'archive_pending'
               or c.starred_for_archive is true
             )
           )
         )
       order by c.started_at asc, c.id asc
       limit v_limit
    ) q;

  return jsonb_build_object('ok', true, 'pending', coalesce(v_rows, '[]'::jsonb));
end;
$$;

revoke all on function public.phase8_audio_archive_pending(integer) from public, anon, authenticated;
grant execute on function public.phase8_audio_archive_pending(integer) to service_role;

-- phase8_audio_archive_evict_candidates(p_need_bytes bigint,
--   p_protect_call_id uuid) -> jsonb
create or replace function public.phase8_audio_archive_evict_candidates(
  p_need_bytes bigint,
  p_protect_call_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_need bigint := coalesce(p_need_bytes, 0);
  v_total bigint := 0;
  v_rows jsonb := '[]'::jsonb;
  v_row record;
begin
  if v_need <= 0 then
    return jsonb_build_object(
      'ok', true,
      'candidates', '[]'::jsonb,
      'total_bytes', 0
    );
  end if;

  for v_row in
    select c.id,
           c.audio_path,
           coalesce(c.audio_archived_bytes, 0)::bigint as bytes,
           c.started_at
      from public.calls c
     where c.audio_state = 'archived'
       and c.starred_for_archive is not true
       and c.audio_path is not null
       and btrim(c.audio_path) <> ''
       and (p_protect_call_id is null or c.id <> p_protect_call_id)
     order by c.started_at asc, c.id asc
  loop
    v_rows := v_rows || jsonb_build_array(
      jsonb_build_object(
        'call_id', v_row.id,
        'audio_path', v_row.audio_path,
        'audio_archived_bytes', v_row.bytes,
        'started_at', v_row.started_at
      )
    );
    v_total := v_total + v_row.bytes;
    exit when v_total >= v_need;
  end loop;

  return jsonb_build_object(
    'ok', true,
    'candidates', v_rows,
    'total_bytes', v_total
  );
end;
$$;

revoke all on function public.phase8_audio_archive_evict_candidates(bigint, uuid) from public, anon, authenticated;
grant execute on function public.phase8_audio_archive_evict_candidates(bigint, uuid) to service_role;

-- phase8_audio_archive_clear(p_call_id uuid) -> jsonb
create or replace function public.phase8_audio_archive_clear(p_call_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_changed int := 0;
begin
  if p_call_id is null then
    return jsonb_build_object('ok', true, 'changed', false);
  end if;

  update public.calls c
     set audio_state = 'evicted',
         audio_path = null,
         audio_archived_bytes = null,
         audio_archived_at = null,
         audio_evicted_at = pg_catalog.now()
   where c.id = p_call_id
     and c.audio_state = 'archived';
  get diagnostics v_changed = row_count;

  return jsonb_build_object('ok', true, 'changed', v_changed > 0);
end;
$$;

revoke all on function public.phase8_audio_archive_clear(uuid) from public, anon, authenticated;
grant execute on function public.phase8_audio_archive_clear(uuid) to service_role;

-- phase8_audio_archive_mark(p_call_id uuid, p_path text, p_bytes bigint) -> jsonb
create or replace function public.phase8_audio_archive_mark(
  p_call_id uuid,
  p_path text,
  p_bytes bigint
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_changed int := 0;
begin
  if p_call_id is null
     or p_path is null
     or btrim(p_path) = ''
     or p_bytes is null
     or p_bytes <= 0 then
    raise exception 'invalid_payload' using errcode = '22023';
  end if;

  update public.calls c
     set audio_state = 'archived',
         audio_path = p_path,
         audio_archived_bytes = p_bytes,
         audio_archived_at = pg_catalog.now()
   where c.id = p_call_id
     and c.audio_state in ('remote', 'archive_pending');
  get diagnostics v_changed = row_count;

  return jsonb_build_object('ok', true, 'changed', v_changed > 0);
end;
$$;

revoke all on function public.phase8_audio_archive_mark(uuid, text, bigint) from public, anon, authenticated;
grant execute on function public.phase8_audio_archive_mark(uuid, text, bigint) to service_role;

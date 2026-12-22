-- ============================================================================
-- Phase 8 retention and archive verification snippets - migration 022 scope
-- (JOB-03, JOB-08, PRIV-03, PRIV-06, T-8-31..T-8-35)
--
-- NOT A MIGRATION. Run this file manually in Supabase Dashboard -> SQL Editor
-- AFTER pasting 022_phase8_retention_archive.sql. Never add it to the paste
-- order.
--
-- Everything runs inside one BEGIN ... ROLLBACK transaction; the final
-- ROLLBACK discards the transaction so the run leaves no synthetic rows
-- behind. All fixture values are synthetic (fixed synthetic UUIDs
-- 00000000-0000-4000-8000-0000000086xx, synthetic summaries/timestamps and
-- synthetic identifiers). Every insert/update/delete and assertion runs
-- inside DO blocks (dynamic EXECUTE for fixture writes) so the file contains
-- no bare DDL/DML lines outside DO blocks and stays rollback-only.
--
-- Coverage: 022 columns, index, private Storage buckets and SECURITY DEFINER
-- pinned search_path service_role-only functions; database/storage percent
-- formulas with fallback; raw payload purge at the 7-day boundary keeping
-- webhook rows/idempotency metadata and nulling old tool request/response;
-- job_dispatches 7-day, job_runs 30-day and notifications 90-day (excluding
-- sending) purges plus guarded 7-day cron.job_run_details purge with its
-- deletion count included in job_logs_purged and safe zero when the table is
-- absent/unwritable; 80 percent storage_alert dedupe per IST day; transcript
-- trimming only when transcript_retention_days is positive AND db_percent is
-- at least 80, trimming only oldest over-retention calls with transcript
-- nulled and audio untouched, zero when unset or below 80; audio archive
-- state cap default/clamp and archive byte sum; pending criteria for
-- on_demand/flagged_only/all with agent sarvam_app_id join and app_id
-- trimming; eviction candidates oldest-first excluding starred/protected
-- calls and accumulating to need bytes; clear archived to remote nulls; mark
-- validation of path/bytes/state and archived timestamp; no settings/wallet/
-- call deletion and no provider cost or margin fields.
--
-- Expected output: PASS notices for every proof and a final rollback with no
-- synthetic rows left behind.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Catalog, bucket, function security and no-cron checks
-- ----------------------------------------------------------------------------
do $$
declare
  v_count int;
  v_sig text;
  v_def text;
begin
  select count(*)::int into v_count
    from information_schema.columns
   where table_schema = 'public'
     and table_name = 'settings'
     and column_name = 'transcript_retention_days'
     and data_type = 'integer'
     and is_nullable = 'YES';
  if v_count = 1 then
    raise notice 'PASS: settings.transcript_retention_days integer nullable column exists';
  else
    raise exception 'FAIL: settings.transcript_retention_days column missing or wrong (%)', v_count;
  end if;

  select count(*)::int into v_count
    from information_schema.columns
   where table_schema = 'public'
     and table_name = 'calls'
     and column_name = 'audio_archived_bytes'
     and data_type = 'bigint'
     and is_nullable = 'YES';
  if v_count = 1 then
    raise notice 'PASS: calls.audio_archived_bytes bigint nullable column exists';
  else
    raise exception 'FAIL: calls.audio_archived_bytes column missing or wrong (%)', v_count;
  end if;

  select count(*)::int into v_count
    from information_schema.columns
   where table_schema = 'public'
     and table_name = 'calls'
     and column_name = 'audio_archived_at'
     and data_type = 'timestamp with time zone'
     and is_nullable = 'YES';
  if v_count = 1 then
    raise notice 'PASS: calls.audio_archived_at timestamptz nullable column exists';
  else
    raise exception 'FAIL: calls.audio_archived_at column missing or wrong (%)', v_count;
  end if;

  select count(*)::int into v_count
    from information_schema.columns
   where table_schema = 'public'
     and table_name = 'calls'
     and column_name = 'audio_evicted_at'
     and data_type = 'timestamp with time zone'
     and is_nullable = 'YES';
  if v_count = 1 then
    raise notice 'PASS: calls.audio_evicted_at timestamptz nullable column exists';
  else
    raise exception 'FAIL: calls.audio_evicted_at column missing or wrong (%)', v_count;
  end if;

  select count(*)::int into v_count
    from pg_catalog.pg_indexes i
   where i.schemaname = 'public'
     and i.tablename = 'calls'
     and i.indexname = 'calls_audio_archive_idx'
     and i.indexdef ilike '%(audio_state, starred_for_archive, started_at)%';
  if v_count = 1 then
    raise notice 'PASS: calls_audio_archive_idx covers (audio_state, starred_for_archive, started_at)';
  else
    raise exception 'FAIL: calls_audio_archive_idx missing or wrong columns (%)', v_count;
  end if;

  if pg_catalog.to_regclass('storage.buckets') is null then
    raise notice 'PASS: private storage bucket check skipped (storage.buckets unavailable)';
  else
    execute $q$
      select count(*) from storage.buckets
       where id in ('phase8-call-audio', 'phase8-weekly-backups')
         and name in ('phase8-call-audio', 'phase8-weekly-backups')
         and public = false
    $q$ into v_count;
    if v_count = 2 then
      raise notice 'PASS: phase8-call-audio and phase8-weekly-backups private buckets exist';
    else
      raise exception 'FAIL: private Phase 8 storage buckets missing or public (%)', v_count;
    end if;
  end if;

  foreach v_sig in array array[
    'public.phase8_daily_maintenance(timestamp with time zone)',
    'public.phase8_audio_archive_state()',
    'public.phase8_audio_archive_pending(integer)',
    'public.phase8_audio_archive_evict_candidates(bigint, uuid)',
    'public.phase8_audio_archive_clear(uuid)',
    'public.phase8_audio_archive_mark(uuid, text, bigint)',
    'public.phase8_db_percent()',
    'public.phase8_storage_percent()'
  ] loop
    select count(*)::int into v_count
      from pg_catalog.pg_proc p
     where p.oid = to_regprocedure(v_sig)
       and p.prosecdef = true
       and exists (
         select 1
           from unnest(coalesce(p.proconfig, '{}'::text[])) as cfg(x)
          where cfg.x ilike 'search_path=%'
       );
    if v_count = 1 then
      raise notice 'PASS: % is SECURITY DEFINER with pinned search_path', v_sig;
    else
      raise exception 'FAIL: % definition/security wrong (%)', v_sig, v_count;
    end if;

    if has_function_privilege('service_role', v_sig, 'execute')
       and not has_function_privilege('anon', v_sig, 'execute')
       and not has_function_privilege('authenticated', v_sig, 'execute') then
      raise notice 'PASS: % execute granted only to service_role', v_sig;
    else
      raise exception 'FAIL: % execute privileges wrong', v_sig;
    end if;
  end loop;

  if pg_catalog.to_regclass('cron.job') is null then
    raise notice 'PASS: no 022 pg_cron schedule rows (cron.job unavailable)';
  else
    execute $q$select count(*) from cron.job
      where command ilike '%phase8_daily_maintenance%'
         or command ilike '%phase8_audio_archive_%'$q$
      into v_count;
    if v_count = 0 then
      raise notice 'PASS: no cron.job rows call 022 retention/archive functions';
    else
      raise exception 'FAIL: unexpected 022 cron.job rows (%)', v_count;
    end if;
  end if;

  select pg_catalog.pg_get_functiondef(
           'public.phase8_daily_maintenance(timestamp with time zone)'::regprocedure
         ) into v_def;
  if v_def ilike '%to_regclass(''cron.job_run_details'')%'
     and v_def ilike '%insufficient_privilege%'
     and v_def ilike '%undefined_table%' then
    raise notice 'PASS: daily maintenance guards cron.job_run_details existence and privilege';
  else
    raise exception 'FAIL: cron.job_run_details guard missing from daily maintenance';
  end if;

  select count(*)::int into v_count
    from information_schema.columns
   where table_schema = 'public'
     and table_name = 'calls'
     and (column_name ilike '%provider%' or column_name ilike '%margin%');
  if v_count = 0 then
    raise notice 'PASS: no provider cost or margin columns added to calls';
  else
    raise exception 'FAIL: provider cost or margin column found on calls (%)', v_count;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 2. Isolate synthetic fixtures (all rolled back at the end)
-- ----------------------------------------------------------------------------
do $$
begin
  execute $q$insert into public.settings (id, scoring) values (1, '{}'::jsonb)
    on conflict (id) do nothing$q$;
  execute $q$update public.settings
    set transcript_retention_days = null,
        audio_mode = 'on_demand',
        audio_archive_cap_mb = 600,
        sarvam_org_id = 'synthetic-org-86',
        sarvam_workspace_id = 'synthetic-ws-86'
    where id = 1$q$;
  execute $q$delete from public.notifications$q$;
  execute $q$delete from public.job_dispatches$q$;
  execute $q$delete from public.job_runs$q$;
  execute $q$delete from public.webhook_events$q$;
  execute $q$delete from public.tool_requests$q$;
  execute $q$delete from public.wallet_entries$q$;
  execute $q$delete from public.calls$q$;
  execute $q$insert into public.agents (id, sarvam_app_id, name)
    values ('00000000-0000-4000-8000-000000008600',
            '  synthetic-app-86  ', 'Synthetic Agent 86')
    on conflict (id) do update set sarvam_app_id = excluded.sarvam_app_id$q$;
  execute $q$insert into public.agents (id, sarvam_app_id, name)
    values ('00000000-0000-4000-8000-000000008601',
            '   ', 'Synthetic Blank Agent 86')
    on conflict (id) do update set sarvam_app_id = excluded.sarvam_app_id$q$;
  raise notice 'PASS: synthetic fixture isolation applied inside rollback transaction';
end
$$;

-- ----------------------------------------------------------------------------
-- 3. Percent formulas with fallback and 7-day raw payload purge boundary
-- ----------------------------------------------------------------------------
do $$
declare
  v_now timestamptz := '2026-12-21T04:00:00Z'::timestamptz;
  v_db numeric;
  v_db_expected numeric;
  v_storage numeric;
  v_storage_expected numeric;
  v_res jsonb;
  v_payload text;
  v_request jsonb;
  v_response jsonb;
  v_count int;
begin
  v_db := public.phase8_db_percent();
  execute $q$select round(
      (pg_catalog.pg_database_size(pg_catalog.current_database())::numeric
       / (500::numeric * 1024 * 1024)) * 100, 1)$q$
    into v_db_expected;
  if v_db is not distinct from coalesce(v_db_expected, 0) then
    raise notice 'PASS: phase8_db_percent matches pg_database_size / 500 MB rounded 1 decimal';
  else
    raise exception 'FAIL: phase8_db_percent % expected %', v_db, v_db_expected;
  end if;

  v_storage := public.phase8_storage_percent();
  if pg_catalog.to_regclass('storage.objects') is null then
    if v_storage = 0 then
      raise notice 'PASS: phase8_storage_percent safe fallback 0 when storage.objects unavailable';
    else
      raise exception 'FAIL: phase8_storage_percent fallback wrong (%)', v_storage;
    end if;
  else
    execute $q$select coalesce(round(
        (coalesce(sum(
          case when (o.metadata ->> 'size') ~ '^[0-9]+$'
               then (o.metadata ->> 'size')::bigint else 0 end
        ), 0)::numeric / (1024::numeric * 1024 * 1024)) * 100, 1), 0)
      from storage.objects o$q$
      into v_storage_expected;
    if v_storage is not distinct from coalesce(v_storage_expected, 0) then
      raise notice 'PASS: phase8_storage_percent matches storage.objects metadata size / 1 GB';
    else
      raise exception 'FAIL: phase8_storage_percent % expected %', v_storage, v_storage_expected;
    end if;
  end if;

  execute $q$delete from public.notifications$q$;
  execute $q$delete from public.job_dispatches$q$;
  execute $q$delete from public.job_runs$q$;
  execute $q$delete from public.webhook_events$q$;
  execute $q$delete from public.tool_requests$q$;
  execute $q$delete from public.calls$q$;

  execute $q$insert into public.webhook_events
      (source, interaction_id, payload, state, received_at)
    values
      ('synthetic', 'sythevent-old-86', '{"p":"synthetic-raw-old"}'::jsonb,
       'processed', $1 - interval '8 days'),
      ('synthetic', 'sythevent-boundary-86', '{"p":"synthetic-raw-boundary"}'::jsonb,
       'processed', $1 - interval '7 days'),
      ('synthetic', 'sythevent-recent-86', '{"p":"synthetic-raw-recent"}'::jsonb,
       'processed', $1 - interval '6 days')$q$
    using v_now;

  execute $q$insert into public.tool_requests
      (tool, interaction_id, request, response, args_normalised, args_digest, ok, ms, created_at)
    values
      ('create_ticket', 'syttool-old-86', '{"request":"synthetic-old"}'::jsonb,
       '{"response":"synthetic-old"}'::jsonb, '{"k":1}'::jsonb, 'digest-old-86',
       true, 10, $1 - interval '8 days'),
      ('create_ticket', 'syttool-boundary-86', '{"request":"synthetic-boundary"}'::jsonb,
       '{"response":"synthetic-boundary"}'::jsonb, '{"k":2}'::jsonb, 'digest-boundary-86',
       true, 10, $1 - interval '7 days'),
      ('create_ticket', 'syttool-recent-86', '{"request":"synthetic-recent"}'::jsonb,
       '{"response":"synthetic-recent"}'::jsonb, '{"k":3}'::jsonb, 'digest-recent-86',
       true, 10, $1 - interval '6 days')$q$
    using v_now;

  v_res := public.phase8_daily_maintenance(v_now);
  if (v_res ->> 'raw_payloads_purged')::int = 2 then
    raise notice 'PASS: raw_payloads_purged counts only cleared old webhook and tool rows';
  else
    raise exception 'FAIL: raw_payloads_purged wrong (%)', v_res;
  end if;

  execute $q$select payload::text from public.webhook_events
    where interaction_id = 'sythevent-old-86'$q$ into v_payload;
  select count(*)::int into v_count from public.webhook_events
   where interaction_id = 'sythevent-old-86';
  if v_count = 1 and v_payload = '{}' then
    raise notice 'PASS: old webhook_events row kept with payload cleared to {}';
  else
    raise exception 'FAIL: old webhook_events clear wrong (count %, payload %)', v_count, v_payload;
  end if;

  execute $q$select payload::text from public.webhook_events
    where interaction_id = 'sythevent-boundary-86'$q$ into v_payload;
  if v_payload = '{"p": "synthetic-raw-boundary"}' or v_payload like '%synthetic-raw-boundary%' then
    raise notice 'PASS: webhook_events exactly 7 days old keeps payload';
  else
    raise exception 'FAIL: boundary webhook payload changed (%)', v_payload;
  end if;

  execute $q$select payload::text from public.webhook_events
    where interaction_id = 'sythevent-recent-86'$q$ into v_payload;
  if v_payload like '%synthetic-raw-recent%' then
    raise notice 'PASS: recent webhook_events row keeps payload';
  else
    raise exception 'FAIL: recent webhook payload changed (%)', v_payload;
  end if;

  execute $q$select request, response from public.tool_requests
    where interaction_id = 'syttool-old-86'$q$ into v_request, v_response;
  select count(*)::int into v_count from public.tool_requests
   where interaction_id = 'syttool-old-86' and args_digest = 'digest-old-86';
  if v_count = 1 and v_request is null and v_response is null then
    raise notice 'PASS: old tool_requests row kept with request/response nulled and metadata kept';
  else
    raise exception 'FAIL: old tool_request clear wrong (count %, req %, res %)',
      v_count, v_request, v_response;
  end if;

  execute $q$select count(*) from public.tool_requests
    where interaction_id in ('syttool-boundary-86', 'syttool-recent-86')
      and request is not null and response is not null$q$ into v_count;
  if v_count = 2 then
    raise notice 'PASS: boundary and recent tool_requests keep request/response';
  else
    raise exception 'FAIL: boundary/recent tool_requests changed (%)', v_count;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 4. Job log purge boundaries 7/30/90 days and guarded cron.job_run_details
--    purge count included in job_logs_purged
-- ----------------------------------------------------------------------------
do $$
declare
  v_now timestamptz := '2026-12-21T04:00:00Z'::timestamptz;
  v_res jsonb;
  v_count int;
  v_cron_before int := 0;
  v_cron_after int := 0;
  v_cron_deleted int := 0;
  v_cron_inserted boolean := false;
  v_def text;
begin
  execute $q$delete from public.notifications$q$;
  execute $q$delete from public.job_dispatches$q$;
  execute $q$delete from public.job_runs$q$;

  execute $q$insert into public.job_dispatches (job, path, timeout_ms, dispatched_at)
    values
      ('daily-maintenance', '/functions/v1/daily-maintenance', 30000, $1 - interval '8 days'),
      ('daily-maintenance', '/functions/v1/daily-maintenance', 30000, $1 - interval '7 days'),
      ('daily-maintenance', '/functions/v1/daily-maintenance', 30000, $1 - interval '1 day')$q$
    using v_now;

  execute $q$insert into public.job_runs (job, started_at, ok, detail)
    values
      ('synthetic-old-run', $1 - interval '31 days', true, '{}'::jsonb),
      ('synthetic-boundary-run', $1 - interval '30 days', true, '{}'::jsonb),
      ('synthetic-recent-run', $1 - interval '1 day', true, '{}'::jsonb)$q$
    using v_now;

  execute $q$insert into public.notifications
      (kind, ref_id, body, sent, created_at, delivery_status)
    values
      ('synthetic_old_accepted', '1', 'Synthetic accepted alert', false,
       $1 - interval '90 days' - interval '1 second', 'provider_accepted'),
      ('synthetic_old_sending', '2', 'Synthetic sending alert', false,
       $1 - interval '95 days', 'sending'),
      ('synthetic_old_failed', '3', 'Synthetic failed alert', false,
       $1 - interval '95 days', 'failed'),
      ('synthetic_recent', '4', 'Synthetic recent alert', false,
       $1 - interval '10 days', 'provider_accepted')$q$
    using v_now;

  if pg_catalog.to_regclass('cron.job_run_details') is not null then
    begin
      execute $q$
        insert into cron.job_run_details
          (jobid, runid, job_pid, database, username, command, status,
           return_message, start_time, end_time)
        values
          (-860001, -860001, -860001, 'synthetic', 'synthetic', 'select 1',
           'succeeded', 'synthetic', $1 - interval '8 days', $1 - interval '8 days'),
          (-860002, -860002, -860002, 'synthetic', 'synthetic', 'select 1',
           'succeeded', 'synthetic', $1 - interval '1 day', $1 - interval '1 day')
      $q$ using v_now;
      v_cron_inserted := true;
    exception when others then
      v_cron_inserted := false;
    end;

    execute $q$select count(*) from cron.job_run_details
      where end_time < $1 - interval '7 days'$q$
      into v_cron_before using v_now;
  end if;

  v_res := public.phase8_daily_maintenance(v_now);

  if pg_catalog.to_regclass('cron.job_run_details') is not null then
    execute $q$select count(*) from cron.job_run_details
      where end_time < $1 - interval '7 days'$q$
      into v_cron_after using v_now;
  end if;
  v_cron_deleted := v_cron_before - v_cron_after;

  if (v_res ->> 'job_logs_purged')::int = 4 + v_cron_deleted then
    raise notice 'PASS: job_logs_purged = 7/30/90-day deletes plus guarded cron deletion count %',
      v_cron_deleted;
  else
    raise exception 'FAIL: job_logs_purged % expected 4 + %', v_res, v_cron_deleted;
  end if;

  if v_cron_inserted then
    if v_cron_deleted >= 1 then
      raise notice 'PASS: synthetic cron.job_run_details old row deleted and counted';
    else
      raise exception 'FAIL: synthetic old cron.job_run_details row not deleted';
    end if;
    execute $q$select count(*) from cron.job_run_details
      where runid in (-860002) and end_time >= $1 - interval '7 days'$q$
      into v_count using v_now;
    if v_count = 1 then
      raise notice 'PASS: recent cron.job_run_details row kept';
    else
      raise exception 'FAIL: recent cron.job_run_details row missing (%)', v_count;
    end if;
    execute $q$select count(*) from cron.job_run_details
      where runid = -860001$q$ into v_count;
    if v_count = 0 then
      raise notice 'PASS: old synthetic cron.job_run_details row deleted';
    else
      raise exception 'FAIL: old synthetic cron.job_run_details row remains (%)', v_count;
    end if;
  else
    select pg_catalog.pg_get_functiondef(
             'public.phase8_daily_maintenance(timestamp with time zone)'::regprocedure
           ) into v_def;
    if v_def ilike '%to_regclass(''cron.job_run_details'')%'
       and v_def ilike '%insufficient_privilege%'
       and v_def ilike '%undefined_table%'
       and v_def ilike '%get diagnostics v_cron_deleted = row_count%' then
      raise notice 'PASS: cron.job_run_details unavailable/unwritable; guarded purge and safe zero assertion passed statically';
    else
      raise exception 'FAIL: cron.job_run_details guarded static assertion failed';
    end if;
  end if;

  execute $q$select count(*) from public.job_dispatches
    where dispatched_at < $1 - interval '7 days'$q$ into v_count using v_now;
  if v_count = 0 then
    raise notice 'PASS: old job_dispatches row deleted';
  else
    raise exception 'FAIL: old job_dispatches row remains (%)', v_count;
  end if;
  execute $q$select count(*) from public.job_dispatches
    where dispatched_at = $1 - interval '7 days'$q$ into v_count using v_now;
  if v_count = 1 then
    raise notice 'PASS: job_dispatches exactly 7 days old kept';
  else
    raise exception 'FAIL: boundary job_dispatches row missing (%)', v_count;
  end if;

  execute $q$select count(*) from public.job_runs
    where job = 'synthetic-old-run'$q$ into v_count;
  if v_count = 0 then
    raise notice 'PASS: job_runs older than 30 days deleted';
  else
    raise exception 'FAIL: old job_runs row remains (%)', v_count;
  end if;
  execute $q$select count(*) from public.job_runs
    where job in ('synthetic-boundary-run', 'synthetic-recent-run')$q$ into v_count;
  if v_count = 2 then
    raise notice 'PASS: job_runs at 30 days boundary and recent kept';
  else
    raise exception 'FAIL: boundary/recent job_runs missing (%)', v_count;
  end if;

  execute $q$select count(*) from public.notifications
    where kind in ('synthetic_old_accepted', 'synthetic_old_failed')$q$ into v_count;
  if v_count = 0 then
    raise notice 'PASS: notifications older than 90 days not sending deleted';
  else
    raise exception 'FAIL: old notifications remain (%)', v_count;
  end if;
  execute $q$select count(*) from public.notifications
    where kind = 'synthetic_old_sending'$q$ into v_count;
  if v_count = 1 then
    raise notice 'PASS: old notification with delivery_status sending kept';
  else
    raise exception 'FAIL: old sending notification missing (%)', v_count;
  end if;
  execute $q$select count(*) from public.notifications
    where kind = 'synthetic_recent'$q$ into v_count;
  if v_count = 1 then
    raise notice 'PASS: recent notification kept';
  else
    raise exception 'FAIL: recent notification missing (%)', v_count;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 5. 80 percent storage alert and per-IST-day dedupe
-- ----------------------------------------------------------------------------
do $$
declare
  v_res jsonb;
  v_count int;
  v_body text;
  v_row public.notifications%rowtype;
begin
  execute $q$delete from public.notifications$q$;
  execute $q$update public.settings
    set transcript_retention_days = null
    where id = 1$q$;

  execute $q$create or replace function public.phase8_db_percent()
    returns numeric language sql as 'select 90::numeric'$q$;
  execute $q$create or replace function public.phase8_storage_percent()
    returns numeric language sql as 'select 10::numeric'$q$;

  v_res := public.phase8_daily_maintenance('2026-12-21T04:00:00Z'::timestamptz);
  if (v_res ->> 'alerts_created')::int = 1
     and (v_res ->> 'db_percent')::numeric = 90
     and (v_res ->> 'storage_percent')::numeric = 10 then
    raise notice 'PASS: db_percent >= 80 creates one storage_alert';
  else
    raise exception 'FAIL: 80 percent alert wrong (%)', v_res;
  end if;

  execute $q$select * from public.notifications
    where kind = 'storage_alert'$q$ into v_row;
  if v_row.id is not null
     and v_row.ref_id = 'daily-maintenance'
     and v_row.body = 'Database or file storage reached 80 percent of the free-plan limit'
     and v_row.sent is false
     and v_row.delivery_status = 'pending'
     and v_row.dedupe_key = 'storage_alert:20261221' then
    raise notice 'PASS: storage_alert row is PII-free, pending and keyed by IST date 20261221';
  else
    raise exception 'FAIL: storage_alert row wrong (%)', row_to_json(v_row);
  end if;
  if v_row.body !~ '[0-9]{10,}' and v_row.body !~ '@' then
    raise notice 'PASS: storage_alert body carries no phone/email-shaped PII';
  else
    raise exception 'FAIL: storage_alert body contains PII-shaped text';
  end if;

  v_res := public.phase8_daily_maintenance('2026-12-21T10:00:00Z'::timestamptz);
  if (v_res ->> 'alerts_created')::int = 0 then
    raise notice 'PASS: same IST day repeat storage_alert deduped';
  else
    raise exception 'FAIL: same IST day alert repeated (%)', v_res;
  end if;
  execute $q$select count(*) from public.notifications
    where kind = 'storage_alert'$q$ into v_count;
  if v_count = 1 then
    raise notice 'PASS: one storage_alert row after same-day repeat';
  else
    raise exception 'FAIL: storage_alert duplicate count %', v_count;
  end if;

  v_res := public.phase8_daily_maintenance('2026-12-21T18:30:00Z'::timestamptz);
  if (v_res ->> 'alerts_created')::int = 1 then
    raise notice 'PASS: next IST day (00:00 IST) creates a new storage_alert';
  else
    raise exception 'FAIL: next IST day alert not created (%)', v_res;
  end if;
  execute $q$select count(*) from public.notifications
    where kind = 'storage_alert' and dedupe_key = 'storage_alert:20261222'$q$ into v_count;
  if v_count = 1 then
    raise notice 'PASS: next IST day key storage_alert:20261222 present';
  else
    raise exception 'FAIL: next IST day storage_alert key missing (%)', v_count;
  end if;

  execute $q$create or replace function public.phase8_db_percent()
    returns numeric language sql as 'select 10::numeric'$q$;
  execute $q$create or replace function public.phase8_storage_percent()
    returns numeric language sql as 'select 80::numeric'$q$;
  v_res := public.phase8_daily_maintenance('2026-12-23T04:00:00Z'::timestamptz);
  if (v_res ->> 'alerts_created')::int = 1 then
    raise notice 'PASS: storage_percent exactly 80 creates storage_alert';
  else
    raise exception 'FAIL: storage_percent 80 alert missing (%)', v_res;
  end if;

  execute $q$create or replace function public.phase8_storage_percent()
    returns numeric language sql as 'select 79.9::numeric'$q$;
  v_res := public.phase8_daily_maintenance('2026-12-24T04:00:00Z'::timestamptz);
  if (v_res ->> 'alerts_created')::int = 0 then
    raise notice 'PASS: storage_percent 79.9 creates no storage_alert';
  else
    raise exception 'FAIL: below-threshold storage alert created (%)', v_res;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 6. Transcript retention guardrail (configured period AND db >= 80%)
-- ----------------------------------------------------------------------------
do $$
declare
  v_now timestamptz := '2026-12-21T04:00:00Z'::timestamptz;
  v_res jsonb;
  v_count int;
  v_transcript jsonb;
  v_state text;
  v_path text;
  v_bytes bigint;
  v_starred boolean;
begin
  execute $q$delete from public.notifications$q$;
  execute $q$delete from public.calls$q$;
  execute $q$insert into public.calls
      (id, interaction_id, direction, started_at, ended_at, transcript,
       audio_state, audio_path, audio_archived_bytes, starred_for_archive)
    values
      ('00000000-0000-4000-8000-0000000086a1', 'synthetic-tr-old1-86', 'inbound',
       $1 - interval '60 days', $1 - interval '60 days',
       '["synthetic old transcript one"]'::jsonb,
       'archived', 'calls/synthetic-old1.wav', 111, true),
      ('00000000-0000-4000-8000-0000000086a2', 'synthetic-tr-old2-86', 'inbound',
       $1 - interval '45 days', $1 - interval '45 days',
       '["synthetic old transcript two"]'::jsonb,
       'remote', null, null, false),
      ('00000000-0000-4000-8000-0000000086a3', 'synthetic-tr-old3-86', 'inbound',
       $1 - interval '40 days', $1 - interval '40 days',
       null, 'remote', null, null, false),
      ('00000000-0000-4000-8000-0000000086a4', 'synthetic-tr-recent-86', 'inbound',
       $1 - interval '5 days', $1 - interval '5 days',
       '["synthetic recent transcript"]'::jsonb,
       'remote', null, null, false)$q$
    using v_now;

  execute $q$update public.settings
    set transcript_retention_days = 30
    where id = 1$q$;
  execute $q$create or replace function public.phase8_db_percent()
    returns numeric language sql as 'select 90::numeric'$q$;
  execute $q$create or replace function public.phase8_storage_percent()
    returns numeric language sql as 'select 10::numeric'$q$;

  v_res := public.phase8_daily_maintenance(v_now);
  if (v_res ->> 'transcript_trimmed')::int = 2
     and (v_res ->> 'transcript_retention_days')::int = 30 then
    raise notice 'PASS: configured retention with db >= 80 trims two old transcripts';
  else
    raise exception 'FAIL: transcript trim wrong (%)', v_res;
  end if;

  execute $q$select transcript from public.calls
    where id = '00000000-0000-4000-8000-0000000086a1'$q$ into v_transcript;
  execute $q$select audio_state, audio_path, audio_archived_bytes, starred_for_archive
    from public.calls
    where id = '00000000-0000-4000-8000-0000000086a1'$q$
    into v_state, v_path, v_bytes, v_starred;
  if v_transcript is null
     and v_state = 'archived'
     and v_path = 'calls/synthetic-old1.wav'
     and v_bytes = 111
     and v_starred is true then
    raise notice 'PASS: trimmed call keeps audio state/path/bytes/star and clears transcript only';
  else
    raise exception 'FAIL: trimmed call audio/transcript state wrong (%, %, %, %, %)',
      v_transcript, v_state, v_path, v_bytes, v_starred;
  end if;

  execute $q$select transcript from public.calls
    where id = '00000000-0000-4000-8000-0000000086a4'$q$ into v_transcript;
  if v_transcript is not null then
    raise notice 'PASS: recent call transcript kept when under retention period';
  else
    raise exception 'FAIL: recent transcript was trimmed';
  end if;
  execute $q$select count(*) from public.calls$q$ into v_count;
  if v_count = 4 then
    raise notice 'PASS: transcript trimming never deletes call rows';
  else
    raise exception 'FAIL: call row count changed by trimming (%)', v_count;
  end if;

  -- Below 80% db percent (even with storage >= 80) trims zero.
  execute $q$update public.calls
    set transcript = '["synthetic old again"]'::jsonb
    where id in ('00000000-0000-4000-8000-0000000086a1',
                 '00000000-0000-4000-8000-0000000086a2')$q$;
  execute $q$create or replace function public.phase8_db_percent()
    returns numeric language sql as 'select 40::numeric'$q$;
  execute $q$create or replace function public.phase8_storage_percent()
    returns numeric language sql as 'select 95::numeric'$q$;
  v_res := public.phase8_daily_maintenance(v_now);
  if (v_res ->> 'transcript_trimmed')::int = 0 then
    raise notice 'PASS: configured retention with db < 80 trims zero even when storage >= 80';
  else
    raise exception 'FAIL: trimmed below 80 db percent (%)', v_res;
  end if;
  execute $q$select count(*) from public.calls
    where id in ('00000000-0000-4000-8000-0000000086a1',
                 '00000000-0000-4000-8000-0000000086a2')
      and transcript is not null$q$ into v_count;
  if v_count = 2 then
    raise notice 'PASS: transcripts remain when db < 80';
  else
    raise exception 'FAIL: transcript cleared below 80 db percent (%)', v_count;
  end if;

  -- Unset retention trims zero even at db >= 80.
  execute $q$update public.settings set transcript_retention_days = null where id = 1$q$;
  execute $q$create or replace function public.phase8_db_percent()
    returns numeric language sql as 'select 90::numeric'$q$;
  v_res := public.phase8_daily_maintenance(v_now);
  if (v_res ->> 'transcript_trimmed')::int = 0
     and (v_res ->> 'transcript_retention_days') is null then
    raise notice 'PASS: unset transcript retention returns null and trims zero';
  else
    raise exception 'FAIL: unset retention result wrong (%)', v_res;
  end if;
  execute $q$select count(*) from public.calls
    where id in ('00000000-0000-4000-8000-0000000086a1',
                 '00000000-0000-4000-8000-0000000086a2')
      and transcript is not null$q$ into v_count;
  if v_count = 2 then
    raise notice 'PASS: transcripts remain when retention unset';
  else
    raise exception 'FAIL: transcript cleared with unset retention (%)', v_count;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 7. Audio archive state: cap default/clamp, archive byte sum, mode values
-- ----------------------------------------------------------------------------
do $$
declare
  v_res jsonb;
  v_row public.settings%rowtype;
begin
  execute $q$delete from public.calls$q$;
  execute $q$update public.settings
    set audio_mode = 'on_demand', audio_archive_cap_mb = null
    where id = 1$q$;
  execute $q$insert into public.calls
      (id, interaction_id, direction, started_at, ended_at, audio_state,
       audio_path, audio_archived_bytes, audio_archived_at)
    values
      ('00000000-0000-4000-8000-0000000086b1', 'synthetic-arch-86-1', 'inbound',
       '2026-12-10T04:00:00Z', '2026-12-10T04:05:00Z', 'archived',
       'calls/a1.wav', 1000, '2026-12-10T05:00:00Z'),
      ('00000000-0000-4000-8000-0000000086b2', 'synthetic-arch-86-2', 'inbound',
       '2026-12-11T04:00:00Z', '2026-12-11T04:05:00Z', 'archived',
       'calls/a2.wav', 500, '2026-12-11T05:00:00Z')$q$;

  v_res := public.phase8_audio_archive_state();
  if (v_res ->> 'audio_mode') = 'on_demand'
     and (v_res ->> 'cap_mb')::int = 600
     and (v_res ->> 'cap_bytes')::bigint = 629145600
     and (v_res ->> 'archive_bytes')::bigint = 1500
     and (v_res ->> 'archived_count')::int = 2
     and (v_res ->> 'pending_count')::int = 0 then
    raise notice 'PASS: audio archive state default cap 600 MB, byte sum and counts';
  else
    raise exception 'FAIL: audio archive state default wrong (%)', v_res;
  end if;

  execute $q$update public.settings set audio_archive_cap_mb = 0 where id = 1$q$;
  v_res := public.phase8_audio_archive_state();
  if (v_res ->> 'cap_mb')::int = 1 and (v_res ->> 'cap_bytes')::bigint = 1048576 then
    raise notice 'PASS: audio archive cap_mb clamped to at least 1';
  else
    raise exception 'FAIL: audio archive cap clamp wrong (%)', v_res;
  end if;

  execute $q$update public.settings
    set audio_mode = 'all', audio_archive_cap_mb = 50
    where id = 1$q$;
  v_res := public.phase8_audio_archive_state();
  if (v_res ->> 'audio_mode') = 'all'
     and (v_res ->> 'cap_mb')::int = 50
     and (v_res ->> 'cap_bytes')::bigint = 52428800 then
    raise notice 'PASS: audio archive state reports all mode and 50 MB cap bytes';
  else
    raise exception 'FAIL: audio archive state all mode wrong (%)', v_res;
  end if;

  if not (v_res ? 'provider_cost') and not (v_res ? 'provider_margin') then
    raise notice 'PASS: audio archive state has no provider cost/margin fields';
  else
    raise exception 'FAIL: provider cost/margin field in audio archive state';
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 8. Pending criteria per audio mode, agent sarvam_app_id join, ordering
-- ----------------------------------------------------------------------------
do $$
declare
  v_pending jsonb;
  v_count int;
  v_first_id uuid;
  v_first_app text;
  v_second_id uuid;
begin
  execute $q$delete from public.calls$q$;
  execute $q$update public.settings
    set audio_mode = 'on_demand', audio_archive_cap_mb = 600,
        sarvam_org_id = 'synthetic-org-86',
        sarvam_workspace_id = 'synthetic-ws-86'
    where id = 1$q$;

  execute $q$insert into public.calls
      (id, interaction_id, direction, agent_id, started_at, ended_at,
       audio_state, starred_for_archive)
    values
      ('00000000-0000-4000-8000-0000000086c1', 'synthetic-p-86-1', 'inbound',
       '00000000-0000-4000-8000-000000008600',
       '2026-12-11T04:00:00Z', '2026-12-11T04:05:00Z', 'remote', true),
      ('00000000-0000-4000-8000-0000000086c2', 'synthetic-p-86-2', 'inbound',
       '00000000-0000-4000-8000-000000008600',
       '2026-12-10T04:00:00Z', '2026-12-10T04:05:00Z', 'archive_pending', false),
      ('00000000-0000-4000-8000-0000000086c3', 'synthetic-p-86-3', 'inbound',
       '00000000-0000-4000-8000-000000008600',
       '2026-12-12T04:00:00Z', '2026-12-12T04:05:00Z', 'remote', false),
      ('00000000-0000-4000-8000-0000000086c4', 'synthetic-p-86-4', 'inbound',
       null,
       '2026-12-13T04:00:00Z', '2026-12-13T04:05:00Z', 'remote', true),
      ('00000000-0000-4000-8000-0000000086c5', 'synthetic-p-86-5', 'inbound',
       '00000000-0000-4000-8000-000000008601',
       '2026-12-14T04:00:00Z', '2026-12-14T04:05:00Z', 'remote', true),
      ('00000000-0000-4000-8000-0000000086c6', null, 'inbound',
       '00000000-0000-4000-8000-000000008600',
       '2026-12-15T04:00:00Z', '2026-12-15T04:05:00Z', 'archive_pending', false),
      ('00000000-0000-4000-8000-0000000086c7', 'synthetic-p-86-7', 'inbound',
       '00000000-0000-4000-8000-000000008600',
       '2026-12-16T04:00:00Z', null, 'archive_pending', false),
      ('00000000-0000-4000-8000-0000000086c8', 'synthetic-p-86-8', 'inbound',
       '00000000-0000-4000-8000-000000008600',
       '2026-12-17T04:00:00Z', '2026-12-17T04:05:00Z', 'archived', true),
      ('00000000-0000-4000-8000-0000000086c9', 'synthetic-p-86-9', 'inbound',
       '00000000-0000-4000-8000-000000008600',
       '2026-12-18T04:00:00Z', '2026-12-18T04:05:00Z', 'archiving', true)$q$;

  v_pending := public.phase8_audio_archive_pending(10);
  if jsonb_array_length(v_pending -> 'pending') = 0 then
    raise notice 'PASS: on_demand mode returns zero pending calls';
  else
    raise exception 'FAIL: on_demand pending not empty (%)', v_pending;
  end if;

  execute $q$update public.settings set audio_mode = 'flagged_only' where id = 1$q$;
  v_pending := public.phase8_audio_archive_pending(10);
  if jsonb_array_length(v_pending -> 'pending') = 2 then
    raise notice 'PASS: flagged_only returns archive_pending and starred remote calls only';
  else
    raise exception 'FAIL: flagged_only pending count wrong (%)', v_pending;
  end if;

  v_second_id := (v_pending -> 'pending' -> 0 ->> 'call_id')::uuid;
  v_first_id := (v_pending -> 'pending' -> 1 ->> 'call_id')::uuid;
  v_first_app := (v_pending -> 'pending' -> 0 ->> 'app_id');
  if v_second_id = '00000000-0000-4000-8000-0000000086c2'::uuid
     and v_first_id = '00000000-0000-4000-8000-0000000086c1'::uuid
     and v_first_app = 'synthetic-app-86' then
    raise notice 'PASS: pending ordered started_at asc and app_id trimmed from agents.sarvam_app_id';
  else
    raise exception 'FAIL: pending order/app_id wrong (%)', v_pending;
  end if;

  v_pending := public.phase8_audio_archive_pending(0);
  if jsonb_array_length(v_pending -> 'pending') = 1 then
    raise notice 'PASS: pending limit 0 clamps to 1';
  else
    raise exception 'FAIL: pending limit clamp wrong (%)', v_pending;
  end if;

  execute $q$update public.settings set audio_mode = 'all' where id = 1$q$;
  v_pending := public.phase8_audio_archive_pending(100);
  if jsonb_array_length(v_pending -> 'pending') = 3 then
    raise notice 'PASS: all mode includes remote/archive_pending but excludes archived/archiving';
  else
    raise exception 'FAIL: all mode pending count wrong (%)', v_pending;
  end if;
  if not (v_pending ? 'provider_cost') and not (v_pending ? 'provider_margin') then
    raise notice 'PASS: pending result has no provider cost/margin fields';
  else
    raise exception 'FAIL: provider cost/margin field in pending result';
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 9. Eviction candidates: oldest unstarred first, protect call, byte accumulation
-- ----------------------------------------------------------------------------
do $$
declare
  v_res jsonb;
begin
  execute $q$delete from public.calls$q$;
  execute $q$insert into public.calls
      (id, interaction_id, direction, started_at, audio_state, audio_path,
       audio_archived_bytes, starred_for_archive)
    values
      ('00000000-0000-4000-8000-0000000086e1', 'synthetic-ev-86-1', 'inbound',
       '2026-12-16T04:00:00Z', 'archived', 'calls/e1.wav', 100, false),
      ('00000000-0000-4000-8000-0000000086e2', 'synthetic-ev-86-2', 'inbound',
       '2026-12-15T04:00:00Z', 'archived', 'calls/e2.wav', 50, true),
      ('00000000-0000-4000-8000-0000000086e3', 'synthetic-ev-86-3', 'inbound',
       '2026-12-17T04:00:00Z', 'archived', 'calls/e3.wav', 200, false),
      ('00000000-0000-4000-8000-0000000086e4', 'synthetic-ev-86-4', 'inbound',
       '2026-12-18T04:00:00Z', 'archived', 'calls/e4.wav', 300, false),
      ('00000000-0000-4000-8000-0000000086e5', 'synthetic-ev-86-5', 'inbound',
       '2026-12-14T04:00:00Z', 'archived', 'calls/e5.wav', 70, false),
      ('00000000-0000-4000-8000-0000000086e6', 'synthetic-ev-86-6', 'inbound',
       '2026-12-13T04:00:00Z', 'archived', null, 40, false),
      ('00000000-0000-4000-8000-0000000086e7', 'synthetic-ev-86-7', 'inbound',
       '2026-12-12T04:00:00Z', 'archived', '   ', 25, false)$q$;

  v_res := public.phase8_audio_archive_evict_candidates(150, null);
  if (v_res ->> 'total_bytes')::bigint = 170
     and jsonb_array_length(v_res -> 'candidates') = 2
     and (v_res -> 'candidates' -> 0 ->> 'call_id') = '00000000-0000-4000-8000-0000000086e5'
     and (v_res -> 'candidates' -> 1 ->> 'call_id') = '00000000-0000-4000-8000-0000000086e1' then
    raise notice 'PASS: eviction picks oldest unstarred first and accumulates to need bytes';
  else
    raise exception 'FAIL: eviction candidate selection wrong (%)', v_res;
  end if;

  v_res := public.phase8_audio_archive_evict_candidates(100, '00000000-0000-4000-8000-0000000086e5'::uuid);
  if (v_res ->> 'total_bytes')::bigint = 100
     and jsonb_array_length(v_res -> 'candidates') = 1
     and (v_res -> 'candidates' -> 0 ->> 'call_id') = '00000000-0000-4000-8000-0000000086e1' then
    raise notice 'PASS: eviction excludes protected call and starred archived call';
  else
    raise exception 'FAIL: protected/starred eviction wrong (%)', v_res;
  end if;

  v_res := public.phase8_audio_archive_evict_candidates(0, null);
  if (v_res ->> 'total_bytes')::bigint = 0
     and jsonb_array_length(v_res -> 'candidates') = 0 then
    raise notice 'PASS: zero need bytes returns empty eviction list';
  else
    raise exception 'FAIL: zero need eviction not empty (%)', v_res;
  end if;

  v_res := public.phase8_audio_archive_evict_candidates(10000, null);
  if (v_res ->> 'total_bytes')::bigint = 670
     and jsonb_array_length(v_res -> 'candidates') = 4 then
    raise notice 'PASS: large need returns all unstarred archived calls with bytes summed';
  else
    raise exception 'FAIL: large need eviction wrong (%)', v_res;
  end if;
  if not (v_res ? 'provider_cost') and not (v_res ? 'provider_margin') then
    raise notice 'PASS: eviction result has no provider cost/margin fields';
  else
    raise exception 'FAIL: provider cost/margin field in eviction result';
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 10. Clear and mark behaviour, no settings/wallet/call deletions
-- ----------------------------------------------------------------------------
do $$
declare
  v_res jsonb;
  v_state text;
  v_path text;
  v_bytes bigint;
  v_archived_at timestamptz;
  v_evicted_at timestamptz;
  v_pending jsonb;
  v_transcript jsonb;
  v_starred boolean;
  v_settings_before text;
  v_settings_after text;
  v_wallet_before bigint;
  v_wallet_after bigint;
  v_calls_before int;
  v_calls_after int;
  v_count int;
begin
  execute $q$select row_to_json(s)::text from public.settings s where s.id = 1$q$
    into v_settings_before;
  execute $q$select count(*) from public.wallet_entries$q$ into v_wallet_before;
  execute $q$delete from public.calls$q$;
  execute $q$insert into public.calls
      (id, interaction_id, direction, started_at, ended_at, transcript,
       audio_state, audio_path, audio_archived_bytes, audio_archived_at,
       starred_for_archive)
    values
      ('00000000-0000-4000-8000-0000000086f1', 'synthetic-clr-86-1', 'inbound',
       '2026-12-10T04:00:00Z', '2026-12-10T04:05:00Z', '["keep transcript"]'::jsonb,
       'archived', 'calls/clear.wav', 123, '2026-12-10T05:00:00Z', true),
      ('00000000-0000-4000-8000-0000000086f2', 'synthetic-clr-86-2', 'inbound',
       '2026-12-11T04:00:00Z', '2026-12-11T04:05:00Z', null,
       'remote', null, null, null, false),
      ('00000000-0000-4000-8000-0000000086f3', 'synthetic-mk-86-3', 'inbound',
       '2026-12-12T04:00:00Z', '2026-12-12T04:05:00Z', '["mark keep"]'::jsonb,
       'remote', null, null, null, false),
      ('00000000-0000-4000-8000-0000000086f4', 'synthetic-mk-86-4', 'inbound',
       '2026-12-13T04:00:00Z', '2026-12-13T04:05:00Z', null,
       'archive_pending', null, null, null, true),
      ('00000000-0000-4000-8000-0000000086f5', 'synthetic-mk-86-5', 'inbound',
       '2026-12-14T04:00:00Z', '2026-12-14T04:05:00Z', null,
       'archived', 'calls/existing.wav', 500, '2026-12-14T05:00:00Z', false),
      ('00000000-0000-4000-8000-0000000086f6', 'synthetic-mk-86-6', 'inbound',
       '2026-12-15T04:00:00Z', '2026-12-15T04:05:00Z', null,
       'archiving', null, null, null, false)$q$;
  execute $q$select count(*) from public.calls$q$ into v_calls_before;

  v_res := public.phase8_audio_archive_clear('00000000-0000-4000-8000-0000000086f1'::uuid);
  if (v_res ->> 'ok')::boolean is true
     and (v_res ->> 'changed')::boolean is true then
    raise notice 'PASS: clear archived call returns ok and changed true';
  else
    raise exception 'FAIL: clear archived result wrong (%)', v_res;
  end if;
  execute $q$select audio_state, audio_path, audio_archived_bytes, audio_archived_at,
      audio_evicted_at, transcript, starred_for_archive
    from public.calls
    where id = '00000000-0000-4000-8000-0000000086f1'$q$
    into v_state, v_path, v_bytes, v_archived_at, v_evicted_at, v_transcript, v_starred;
  if v_state = 'evicted'
     and v_path is null
     and v_bytes is null
     and v_archived_at is null
     and v_evicted_at is not null
     and v_transcript is not null
     and v_starred is true then
    raise notice 'PASS: clear sets evicted and nulls archive fields, setting audio_evicted_at and keeping transcript/star';
  else
    raise exception 'FAIL: clear call fields wrong (%, %, %, %, %, %, %)',
      v_state, v_path, v_bytes, v_archived_at, v_evicted_at, v_transcript, v_starred;
  end if;

  v_pending := public.phase8_audio_archive_pending(50);
  if not exists (
    select 1
      from jsonb_array_elements(v_pending -> 'pending') as e(row)
     where e.row ->> 'call_id' = '00000000-0000-4000-8000-0000000086f1'
  ) then
    raise notice 'PASS: evicted call is excluded from pending selection in all mode';
  else
    raise exception 'FAIL: evicted call re-selected as pending (%)', v_pending;
  end if;

  v_res := public.phase8_audio_archive_clear('00000000-0000-4000-8000-0000000086f1'::uuid);
  if (v_res ->> 'ok')::boolean is true
     and (v_res ->> 'changed')::boolean is false then
    raise notice 'PASS: repeated clear returns changed false';
  else
    raise exception 'FAIL: repeated clear result wrong (%)', v_res;
  end if;
  v_res := public.phase8_audio_archive_clear('00000000-0000-4000-8000-0000000086f2'::uuid);
  if (v_res ->> 'changed')::boolean is false then
    raise notice 'PASS: clear remote call returns changed false';
  else
    raise exception 'FAIL: clear remote changed wrong (%)', v_res;
  end if;

  v_res := public.phase8_audio_archive_mark(
    '00000000-0000-4000-8000-0000000086f3'::uuid, 'calls/marked-3.wav', 500
  );
  if (v_res ->> 'ok')::boolean is true
     and (v_res ->> 'changed')::boolean is true then
    raise notice 'PASS: mark remote call archives with path/bytes';
  else
    raise exception 'FAIL: mark remote result wrong (%)', v_res;
  end if;
  execute $q$select audio_state, audio_path, audio_archived_bytes, audio_archived_at,
      transcript, starred_for_archive
    from public.calls
    where id = '00000000-0000-4000-8000-0000000086f3'$q$
    into v_state, v_path, v_bytes, v_archived_at, v_transcript, v_starred;
  if v_state = 'archived'
     and v_path = 'calls/marked-3.wav'
     and v_bytes = 500
     and v_archived_at is not null
     and v_transcript is not null
     and v_starred is false then
    raise notice 'PASS: mark sets archived/path/bytes/archived_at now and keeps transcript';
  else
    raise exception 'FAIL: marked call fields wrong (%, %, %, %, %, %)',
      v_state, v_path, v_bytes, v_archived_at, v_transcript, v_starred;
  end if;

  v_res := public.phase8_audio_archive_mark(
    '00000000-0000-4000-8000-0000000086f4'::uuid, 'calls/marked-4.wav', 250
  );
  if (v_res ->> 'changed')::boolean is true then
    raise notice 'PASS: mark archive_pending call archives';
  else
    raise exception 'FAIL: mark archive_pending result wrong (%)', v_res;
  end if;

  v_res := public.phase8_audio_archive_mark(
    '00000000-0000-4000-8000-0000000086f5'::uuid, 'calls/overwrite.wav', 999
  );
  execute $q$select audio_path, audio_archived_bytes from public.calls
    where id = '00000000-0000-4000-8000-0000000086f5'$q$ into v_path, v_bytes;
  if (v_res ->> 'ok')::boolean is true
     and (v_res ->> 'changed')::boolean is false
     and v_path = 'calls/existing.wav'
     and v_bytes = 500 then
    raise notice 'PASS: mark already archived call changes nothing and returns changed false';
  else
    raise exception 'FAIL: mark archived call mutated (%, %, %)', v_res, v_path, v_bytes;
  end if;

  v_res := public.phase8_audio_archive_mark(
    '00000000-0000-4000-8000-0000000086f6'::uuid, 'calls/archiving.wav', 10
  );
  if (v_res ->> 'changed')::boolean is false then
    raise notice 'PASS: mark archiving call returns changed false';
  else
    raise exception 'FAIL: mark archiving changed true (%)', v_res;
  end if;

  v_res := public.phase8_audio_archive_mark(
    '00000000-0000-4000-8000-000000008699'::uuid, 'calls/missing.wav', 10
  );
  if (v_res ->> 'ok')::boolean is true
     and (v_res ->> 'changed')::boolean is false then
    raise notice 'PASS: mark missing call returns changed false';
  else
    raise exception 'FAIL: mark missing call wrong (%)', v_res;
  end if;

  begin
    perform public.phase8_audio_archive_mark(
      '00000000-0000-4000-8000-0000000086f3'::uuid, '   ', 10
    );
    raise exception 'FAIL: mark accepted blank path';
  exception when sqlstate '22023' then
    raise notice 'PASS: mark rejects blank path';
  end;
  begin
    perform public.phase8_audio_archive_mark(
      '00000000-0000-4000-8000-0000000086f3'::uuid, 'calls/bad.wav', 0
    );
    raise exception 'FAIL: mark accepted zero bytes';
  exception when sqlstate '22023' then
    raise notice 'PASS: mark rejects non-positive bytes';
  end;
  begin
    perform public.phase8_audio_archive_mark(
      '00000000-0000-4000-8000-0000000086f3'::uuid, null, 10
    );
    raise exception 'FAIL: mark accepted null path';
  exception when sqlstate '22023' then
    raise notice 'PASS: mark rejects null path';
  end;

  if not (v_res ? 'provider_cost') and not (v_res ? 'provider_margin') then
    raise notice 'PASS: mark/clear results have no provider cost/margin fields';
  else
    raise exception 'FAIL: provider cost/margin field in mark/clear result';
  end if;

  execute $q$select count(*) from public.calls$q$ into v_calls_after;
  execute $q$select row_to_json(s)::text from public.settings s where s.id = 1$q$
    into v_settings_after;
  execute $q$select count(*) from public.wallet_entries$q$ into v_wallet_after;
  if v_calls_after = v_calls_before
     and v_settings_after = v_settings_before
     and v_wallet_after = v_wallet_before then
    raise notice 'PASS: audio archive operations never delete calls or mutate settings/wallet';
  else
    raise exception 'FAIL: calls/settings/wallet changed (calls %->%, wallet %->%)',
      v_calls_before, v_calls_after, v_wallet_before, v_wallet_after;
  end if;
end
$$;

rollback;

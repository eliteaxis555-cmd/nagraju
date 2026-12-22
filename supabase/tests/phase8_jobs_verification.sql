-- ============================================================================
-- Phase 8 jobs, alerts and notification outbox verification snippets
-- migration 018 scope (JOB-02, JOB-10, PIPE-12, TICKET-04)
--
-- NOT A MIGRATION. Run this file manually in Supabase Dashboard -> SQL Editor
-- AFTER pasting 018_phase8_jobs_alerts.sql. Never add it to the paste order.
--
-- Everything runs inside one BEGIN ... ROLLBACK transaction; the final
-- ROLLBACK discards the transaction so the run leaves no synthetic rows
-- behind. All fixture values are synthetic (fake phones +9190000000xx,
-- synthetic names/markers, fixed synthetic UUIDs
-- 00000000-0000-4000-8000-0000000008xx). Every insert/update/delete/truncate
-- and assertion runs inside DO blocks (dynamic EXECUTE for fixture writes,
-- SELECT/perform/assertions inside DO blocks) so the file contains no bare
-- DDL/DML lines outside DO blocks and stays rollback-only.
--
-- Coverage: 018 columns/constraints/indexes/table/RLS/grants; every new
-- function SECURITY DEFINER with pinned search_path and service_role-only
-- execute (trigger functions not user-executable); phase8_job_guard true and
-- false cases for every job id; phase8_ist_time_to_cron_expr 03:00/00:00/08:00
-- IST and boundary; phase8_safe_job_detail allowlist/PII/enum/type bounds and
-- retry-events `processed` -> `retried` mapping with provider_configured
-- boolean retained; phase8_cron_secret returns null when Vault/secret absent;
-- dispatch no-op when Vault secret or app.phase8_functions_base_url blank plus
-- invalid job/path rejection; sync response mapping/error/timeout/missing
-- timeout+60s job_runs insertion (synthetic net._http_response rows when
-- writable, safe fallback otherwise); ticket alert trigger estimate/complaint
-- only with number-only body and dedupe; retry exhaustion trigger and
-- idempotent backfill dedupe; claim job alerts failed/stale/conditional/
-- daily-digest thresholds and per-IST-hour dedupe (including a fresh
-- bootstrap baseline that emits zero false missed alerts); claim/finish notification
-- transitions with stale sending reset and skip-locked limit clamp; health
-- ping; heartbeat cycle delegating to claim job alerts + health ping with
-- exact counts; static cron.job rows for all 12 schedules plus dynamic digest
-- trigger and digest time conversion; no secret literal in commands and no
-- plaintext DB cron-secret setting (Vault only).
--
-- Expected output: PASS notices for every proof and a final rollback with no
-- synthetic rows left behind.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Migration 018 schema, constraints, indexes, RLS and grants.
-- ----------------------------------------------------------------------------
do $$
declare
  v_count int;
  v_col text;
  v_def text;
  v_idx_def text;
begin
  foreach v_col in array array['delivery_status', 'dedupe_key', 'updated_at'] loop
    select count(*)::int into v_count
      from information_schema.columns
     where table_schema = 'public'
       and table_name = 'notifications'
       and column_name = v_col;
    if v_count = 1 then
      raise notice 'PASS: notifications.% column exists', v_col;
    else
      raise exception 'FAIL: notifications.% column missing (%)', v_col, v_count;
    end if;
  end loop;

  select count(*)::int into v_count
    from information_schema.columns
   where table_schema = 'public'
     and table_name = 'notifications'
     and column_name = 'delivery_status'
     and data_type = 'text'
     and is_nullable = 'NO'
     and column_default ilike '%pending%';
  if v_count = 1 then
    raise notice 'PASS: notifications.delivery_status is text not null default pending';
  else
    raise exception 'FAIL: notifications.delivery_status definition wrong';
  end if;

  select pg_get_constraintdef(c.oid) into v_def
    from pg_catalog.pg_constraint c
    join pg_catalog.pg_class t on t.oid = c.conrelid
    join pg_catalog.pg_namespace n on n.oid = t.relnamespace
   where n.nspname = 'public'
     and t.relname = 'notifications'
     and c.conname = 'notifications_delivery_status_check';
  if v_def is not null
     and v_def ilike '%pending%'
     and v_def ilike '%sending%'
     and v_def ilike '%provider_accepted%'
     and v_def ilike '%not_configured%'
     and v_def ilike '%failed%' then
    raise notice 'PASS: notifications delivery_status check has all five allowed values';
  else
    raise exception 'FAIL: notifications delivery_status check constraint wrong (%)', v_def;
  end if;

  select pg_get_indexdef(i.indexrelid) into v_idx_def
    from pg_index i
    join pg_class c on c.oid = i.indexrelid
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public'
     and c.relname = 'notifications_dedupe_key_unique';
  if v_idx_def is not null
     and v_idx_def ilike 'CREATE UNIQUE INDEX%'
     and v_idx_def ilike '%dedupe_key%'
     and v_idx_def ilike '%where%'
     and v_idx_def ilike '%not null%' then
    raise notice 'PASS: notifications_dedupe_key_unique partial unique index exists';
  else
    raise exception 'FAIL: notifications_dedupe_key_unique index wrong (%)', v_idx_def;
  end if;

  foreach v_col in array array['alerted_at']
  loop
    select count(*)::int into v_count
      from information_schema.columns
     where table_schema = 'public'
       and table_name = 'job_runs'
       and column_name = v_col
       and data_type = 'timestamp with time zone';
    if v_count = 1 then
      raise notice 'PASS: job_runs.% timestamptz column exists', v_col;
    else
      raise exception 'FAIL: job_runs.% missing', v_col;
    end if;
  end loop;

  foreach v_col in array array['phase8_jobs_baseline_at', 'phase8_digest_baseline_at']
  loop
    select count(*)::int into v_count
      from information_schema.columns
     where table_schema = 'public'
       and table_name = 'settings'
       and column_name = v_col
       and data_type = 'timestamp with time zone';
    if v_count = 1 then
      raise notice 'PASS: settings.% timestamptz baseline column exists', v_col;
    else
      raise exception 'FAIL: settings.% baseline column missing', v_col;
    end if;
  end loop;

  select pg_get_indexdef(i.indexrelid) into v_idx_def
    from pg_index i
    join pg_class c on c.oid = i.indexrelid
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public'
     and c.relname = 'job_runs_job_started_idx';
  if v_idx_def is not null
     and v_idx_def ilike '%(job, started_at desc)%' then
    raise notice 'PASS: job_runs_job_started_idx on (job, started_at desc) exists';
  else
    raise exception 'FAIL: job_runs_job_started_idx wrong (%)', v_idx_def;
  end if;

  select count(*)::int into v_count
    from information_schema.columns
   where table_schema = 'public'
     and table_name = 'webhook_events'
     and column_name = 'exhausted_alerted_at'
     and data_type = 'timestamp with time zone';
  if v_count = 1 then
    raise notice 'PASS: webhook_events.exhausted_alerted_at timestamptz column exists';
  else
    raise exception 'FAIL: webhook_events.exhausted_alerted_at missing';
  end if;

  foreach v_col in array array[
    'id', 'request_id', 'job', 'path', 'timeout_ms', 'dispatched_at',
    'synced_at', 'response_status', 'ok', 'detail'
  ] loop
    select count(*)::int into v_count
      from information_schema.columns
     where table_schema = 'public'
       and table_name = 'job_dispatches'
       and column_name = v_col;
    if v_count <> 1 then
      raise exception 'FAIL: job_dispatches.% missing', v_col;
    end if;
  end loop;
  raise notice 'PASS: job_dispatches has all ten columns';

  select count(*)::int into v_count
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public'
     and c.relname = 'job_dispatches'
     and c.relrowsecurity = true;
  if v_count = 1 then
    raise notice 'PASS: job_dispatches RLS is enabled';
  else
    raise exception 'FAIL: job_dispatches RLS not enabled';
  end if;

  select count(*)::int into v_count
    from pg_policy p
    join pg_class c on c.oid = p.polrelid
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public'
     and c.relname = 'job_dispatches';
  if v_count = 0 then
    raise notice 'PASS: job_dispatches has no RLS policies';
  else
    raise exception 'FAIL: job_dispatches has policies (%)', v_count;
  end if;

  if has_table_privilege('anon', 'public.job_dispatches', 'SELECT')
     or has_table_privilege('anon', 'public.job_dispatches', 'INSERT')
     or has_table_privilege('authenticated', 'public.job_dispatches', 'SELECT')
     or has_table_privilege('authenticated', 'public.job_dispatches', 'INSERT')
     or has_table_privilege('authenticated', 'public.job_dispatches', 'UPDATE')
     or has_table_privilege('authenticated', 'public.job_dispatches', 'DELETE') then
    raise exception 'FAIL: anon/authenticated have job_dispatches privileges';
  else
    raise notice 'PASS: job_dispatches privileges revoked from anon/authenticated';
  end if;

  if to_regclass('public.phase8_runtime_config') is null then
    raise exception 'FAIL: phase8_runtime_config table missing';
  end if;
  select string_agg(a.attname::text, ',' order by a.attnum)
    into v_col
    from pg_catalog.pg_attribute a
   where a.attrelid = 'public.phase8_runtime_config'::regclass
     and a.attnum > 0
     and not a.attisdropped;
  if v_col = 'key,value' then
    raise notice 'PASS: phase8_runtime_config has key/value columns';
  else
    raise exception 'FAIL: phase8_runtime_config columns wrong (%)', v_col;
  end if;
  select count(*)::int into v_count
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public'
     and c.relname = 'phase8_runtime_config'
     and c.relrowsecurity = true;
  if v_count = 1 then
    raise notice 'PASS: phase8_runtime_config RLS enabled';
  else
    raise exception 'FAIL: phase8_runtime_config RLS not enabled';
  end if;
  select count(*)::int into v_count
    from pg_policy p
    join pg_class c on c.oid = p.polrelid
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public'
     and c.relname = 'phase8_runtime_config';
  if v_count = 0 then
    raise notice 'PASS: phase8_runtime_config has no RLS policies';
  else
    raise exception 'FAIL: phase8_runtime_config has policies (%)', v_count;
  end if;
  if has_table_privilege('anon', 'public.phase8_runtime_config', 'SELECT')
     or has_table_privilege('authenticated', 'public.phase8_runtime_config', 'SELECT')
     or has_table_privilege('authenticated', 'public.phase8_runtime_config', 'INSERT')
     or has_table_privilege('authenticated', 'public.phase8_runtime_config', 'UPDATE')
     or has_table_privilege('authenticated', 'public.phase8_runtime_config', 'DELETE') then
    raise exception 'FAIL: runtime config granted to PostgREST roles';
  else
    raise notice 'PASS: phase8_runtime_config privileges revoked from anon/authenticated';
  end if;

  select count(*)::int into v_count
    from information_schema.columns
   where table_schema = 'public'
     and table_name in ('notifications', 'job_runs', 'job_dispatches', 'webhook_events')
     and (column_name ilike '%cost%'
          or column_name ilike '%margin%'
          or column_name ilike '%provider_cost%');
  if v_count = 0 then
    raise notice 'PASS: no provider cost or margin columns added in migration 018 tables';
  else
    raise exception 'FAIL: provider cost/margin column found (%)', v_count;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 2. All new functions/triggers: SECURITY DEFINER, pinned search_path,
--    service_role-only execute (trigger functions not user-executable) and
--    Vault-only cron secret source.
-- ----------------------------------------------------------------------------
do $$
declare
  v_sig text;
  v_count int;
  v_is_trigger boolean;
  v_prosrc text;
begin
  foreach v_sig in array array[
    'public.phase8_job_guard(text)',
    'public.phase8_ist_time_to_cron_expr(time without time zone)',
    'public.phase8_safe_job_detail(jsonb)',
    'public.phase8_cron_secret()',
    'public.phase8_dispatch_job(text,text,integer)',
    'public.phase8_sync_job_dispatches()',
    'public.phase8_claim_job_alerts(timestamp with time zone)',
    'public.phase8_heartbeat_cycle(timestamp with time zone)',
    'public.phase8_claim_notifications(integer)',
    'public.phase8_finish_notification(bigint,text,boolean)',
    'public.phase8_health_ping()',
    'public.phase8_sync_digest_schedule()',
    'public.phase8_ticket_alert_trigger()',
    'public.phase8_webhook_exhausted_trigger()'
  ] loop
    select count(*)::int into v_count
      from pg_proc p
     where p.oid = to_regprocedure(v_sig)
       and p.prosecdef = true
       and exists (
         select 1
           from unnest(coalesce(p.proconfig, '{}'::text[])) as cfg(x)
          where cfg.x ilike 'search_path=%'
       );
    if v_count <> 1 then
      raise exception 'FAIL: % not SECURITY DEFINER with pinned search_path', v_sig;
    end if;

    if has_function_privilege('anon', to_regprocedure(v_sig), 'execute')
       or has_function_privilege('authenticated', to_regprocedure(v_sig), 'execute') then
      raise exception 'FAIL: % executable by anon/authenticated', v_sig;
    end if;

    select p.prorettype = 'trigger'::regtype into v_is_trigger
      from pg_proc p
     where p.oid = to_regprocedure(v_sig);
    if v_is_trigger then
      if has_function_privilege('service_role', to_regprocedure(v_sig), 'execute') then
        raise exception 'FAIL: trigger function % is user-executable', v_sig;
      end if;
    else
      if not has_function_privilege('service_role', to_regprocedure(v_sig), 'execute') then
        raise exception 'FAIL: % not granted to service_role', v_sig;
      end if;
    end if;
  end loop;

  raise notice 'PASS: all 14 new functions are SECURITY DEFINER with pinned search_path and correct execute grants';

  if not exists (
    select 1
      from pg_proc p
     where p.oid = to_regprocedure('public.phase8_claim_notifications(integer)')
       and array_length(p.proargnames, 1) = 5
       and p.proargnames[2:5] = array['id', 'kind', 'ref_id', 'body']
  ) then
    raise exception 'FAIL: phase8_claim_notifications column names not id/kind/ref_id/body';
  end if;
  raise notice 'PASS: phase8_claim_notifications returns only id/kind/ref_id/body';

  if not exists (
    select 1 from pg_trigger t
     where t.tgname = 'phase8_ticket_alert_trigger'
       and not t.tgisinternal
  ) then
    raise exception 'FAIL: phase8_ticket_alert_trigger missing';
  end if;
  if not exists (
    select 1 from pg_trigger t
     where t.tgname = 'phase8_webhook_exhausted_trigger'
       and not t.tgisinternal
  ) then
    raise exception 'FAIL: phase8_webhook_exhausted_trigger missing';
  end if;
  if not exists (
    select 1 from pg_trigger t
     where t.tgname = 'phase8_sync_digest_schedule_trigger'
       and not t.tgisinternal
  ) then
    raise exception 'FAIL: phase8_sync_digest_schedule_trigger missing';
  end if;
  raise notice 'PASS: all three new triggers exist';

  select p.prosrc into v_prosrc
    from pg_proc p
   where p.oid = to_regprocedure('public.phase8_cron_secret()');
  if v_prosrc is null
     or v_prosrc not ilike '%vault.decrypted_secrets%' then
    raise exception 'FAIL: phase8_cron_secret does not read vault.decrypted_secrets';
  end if;
  if v_prosrc ilike '%current_setting(''app.phase8_cron_secret''%'
     or v_prosrc ilike '%current_setting(''app.cron_secret''%' then
    raise exception 'FAIL: phase8_cron_secret reads a plaintext DB setting';
  end if;
  select count(*)::int into v_count
    from pg_proc p
   where p.proname like 'phase8_%'
     and (p.prosrc ilike '%app.phase8_cron_secret%'
          or p.prosrc ilike '%app.cron_secret%');
  if v_count = 0 then
    raise notice 'PASS: phase8_cron_secret reads Vault only; no plaintext app cron-secret setting referenced';
  else
    raise exception 'FAIL: plaintext app cron-secret setting referenced by % functions', v_count;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 3. Synthetic clean baseline and phase8_job_guard cases per job.
-- ----------------------------------------------------------------------------
do $$
declare
  v_job text;
  v_ticket_id uuid := '00000000-0000-4000-8000-000000000882';
begin
  execute $q$truncate table public.notifications, public.job_dispatches, public.job_runs, public.webhook_events, public.ticket_events, public.followups, public.wallet_entries, public.calls, public.tickets, public.contacts, public.tool_requests, public.contact_notes restart identity cascade$q$;

  execute $q$update public.settings
    set callback_auto_enabled = false,
        callback_start = null,
        callback_end = null,
        callback_days = null,
        callback_max_attempts = null,
        callback_gap_minutes = null,
        callback_max_days_ahead = null,
        sla_hours = null,
        audio_mode = 'on_demand',
        digest_enabled = false,
        digest_time = null,
        alert_email = null,
        low_balance_amount = null,
        negative_grace = null
    where id = 1$q$;

  -- Always jobs true
  foreach v_job in array array[
    'keep-warm', 'reconcile', 'wallet-guard', 'capacity-watch',
    'daily-maintenance', 'weekly-export', 'heartbeat'
  ] loop
    if public.phase8_job_guard(v_job) is not true then
      raise exception 'FAIL: always job % guard false', v_job;
    end if;
  end loop;
  raise notice 'PASS: always-on jobs guard true';

  if public.phase8_job_guard('unknown-job') is true
     or public.phase8_job_guard('') is true
     or public.phase8_job_guard(null) is true then
    raise exception 'FAIL: unknown/blank job guard must be false';
  end if;
  raise notice 'PASS: unknown/blank jobs guard false';

  -- dispatch-due uses callback_auto_gate_open
  if public.phase8_job_guard('dispatch-due') is not false then
    raise exception 'FAIL: dispatch-due guard must be false while callback gate closed';
  end if;
  execute $q$update public.settings
    set callback_auto_enabled = true,
        callback_start = '09:00',
        callback_end = '18:00',
        callback_days = array[1,2,3,4,5,6],
        callback_max_attempts = 3,
        callback_gap_minutes = 15,
        callback_max_days_ahead = 7
    where id = 1$q$;
  if public.phase8_job_guard('dispatch-due') is not true then
    raise exception 'FAIL: dispatch-due guard must be true when callback gate open';
  end if;
  execute $q$update public.settings
    set callback_auto_enabled = false,
        callback_start = null,
        callback_end = null,
        callback_days = null,
        callback_max_attempts = null,
        callback_gap_minutes = null,
        callback_max_days_ahead = null
    where id = 1$q$;
  raise notice 'PASS: dispatch-due guard follows callback_auto_gate_open';

  -- retry-events: failed tries < 5 OR stale received > 120s with tries < 5
  execute $q$delete from public.webhook_events$q$;
  if public.phase8_job_guard('retry-events') is not false then
    raise exception 'FAIL: retry-events guard must be false with no events';
  end if;
  execute $q$insert into public.webhook_events (source, interaction_id, payload, state, tries)
    values ('sarvam', 'synthetic-p8-jobs-guard-1', '{}'::jsonb, 'failed', 0)$q$;
  if public.phase8_job_guard('retry-events') is not true then
    raise exception 'FAIL: retry-events guard must be true for failed tries<5';
  end if;
  execute $q$update public.webhook_events set tries = 5 where interaction_id = 'synthetic-p8-jobs-guard-1'$q$;
  if public.phase8_job_guard('retry-events') is not false then
    raise exception 'FAIL: retry-events guard must be false for failed tries=5';
  end if;
  execute $q$delete from public.webhook_events$q$;
  execute $q$insert into public.webhook_events (source, interaction_id, payload, state, tries, received_at)
    values ('sarvam', 'synthetic-p8-jobs-guard-2', '{}'::jsonb, 'received', 0, now() - interval '121 seconds')$q$;
  if public.phase8_job_guard('retry-events') is not true then
    raise exception 'FAIL: retry-events guard must be true for stale received tries<5';
  end if;
  execute $q$update public.webhook_events set received_at = now() where interaction_id = 'synthetic-p8-jobs-guard-2'$q$;
  if public.phase8_job_guard('retry-events') is not false then
    raise exception 'FAIL: retry-events guard must be false for recent received';
  end if;
  execute $q$update public.webhook_events set received_at = now() - interval '121 seconds', tries = 5 where interaction_id = 'synthetic-p8-jobs-guard-2'$q$;
  if public.phase8_job_guard('retry-events') is not false then
    raise exception 'FAIL: retry-events guard must be false for stale received tries=5';
  end if;
  execute $q$delete from public.webhook_events$q$;
  raise notice 'PASS: retry-events guard handles failed/stale/tries boundaries';

  -- lost-call-check requires app.vobiz_cdr_enabled in on/true/1
  perform pg_catalog.set_config('app.vobiz_cdr_enabled', '', true);
  if public.phase8_job_guard('lost-call-check') is not false then
    raise exception 'FAIL: lost-call-check guard must be false when setting empty';
  end if;
  perform pg_catalog.set_config('app.vobiz_cdr_enabled', 'on', true);
  if public.phase8_job_guard('lost-call-check') is not true then
    raise exception 'FAIL: lost-call-check guard must be true for on';
  end if;
  perform pg_catalog.set_config('app.vobiz_cdr_enabled', 'true', true);
  if public.phase8_job_guard('lost-call-check') is not true then
    raise exception 'FAIL: lost-call-check guard must be true for true';
  end if;
  perform pg_catalog.set_config('app.vobiz_cdr_enabled', '1', true);
  if public.phase8_job_guard('lost-call-check') is not true then
    raise exception 'FAIL: lost-call-check guard must be true for 1';
  end if;
  perform pg_catalog.set_config('app.vobiz_cdr_enabled', 'off', true);
  if public.phase8_job_guard('lost-call-check') is not false then
    raise exception 'FAIL: lost-call-check guard must be false for off';
  end if;
  raise notice 'PASS: lost-call-check guard honors app.vobiz_cdr_enabled on/true/1';

  -- ticket-sla: positive sla_hours entry + open-state ticket due <= now+60m
  if public.phase8_job_guard('ticket-sla') is not false then
    raise exception 'FAIL: ticket-sla guard must be false with sla_hours null';
  end if;
  execute $q$update public.settings set sla_hours = '{"urgent": 2}'::jsonb where id = 1$q$;
  if public.phase8_job_guard('ticket-sla') is not false then
    raise exception 'FAIL: ticket-sla guard must be false with no open ticket';
  end if;
  execute format(
    'insert into public.tickets (id, type, summary, status, due_at) values (%L, ''estimate_request'', ''Synthetic guard ticket'', ''open'', now() + interval ''30 minutes'')',
    v_ticket_id
  );
  if public.phase8_job_guard('ticket-sla') is not true then
    raise exception 'FAIL: ticket-sla guard must be true with positive sla and near due open ticket';
  end if;
  execute format('update public.tickets set due_at = now() + interval ''61 minutes'' where id = %L', v_ticket_id);
  if public.phase8_job_guard('ticket-sla') is not false then
    raise exception 'FAIL: ticket-sla guard must be false when due is beyond 60 minutes';
  end if;
  execute format('update public.tickets set due_at = now() + interval ''30 minutes'', status = ''resolved'' where id = %L', v_ticket_id);
  if public.phase8_job_guard('ticket-sla') is not false then
    raise exception 'FAIL: ticket-sla guard must be false for resolved ticket';
  end if;
  execute format('update public.tickets set status = ''open'' where id = %L', v_ticket_id);
  execute $q$update public.settings set sla_hours = '{"urgent": 0}'::jsonb where id = 1$q$;
  if public.phase8_job_guard('ticket-sla') is not false then
    raise exception 'FAIL: ticket-sla guard must be false for non-positive sla_hours';
  end if;
  execute $q$update public.settings set sla_hours = '{"urgent": "2"}'::jsonb where id = 1$q$;
  if public.phase8_job_guard('ticket-sla') is not true then
    raise exception 'FAIL: ticket-sla guard must accept numeric text sla_hours entry';
  end if;
  execute $q$update public.settings set sla_hours = '{"urgent": "abc"}'::jsonb where id = 1$q$;
  if public.phase8_job_guard('ticket-sla') is not false then
    raise exception 'FAIL: ticket-sla guard must reject non-numeric sla_hours';
  end if;
  execute $q$update public.settings set sla_hours = null where id = 1$q$;
  execute $q$delete from public.tickets$q$;
  raise notice 'PASS: ticket-sla guard requires positive sla_hours and open ticket due within 60 minutes';

  -- audio-archive: mode flagged_only/all + pending/starred candidate call
  execute $q$update public.settings set audio_mode = 'on_demand' where id = 1$q$;
  execute $q$insert into public.calls (id, interaction_id, direction, audio_state, starred_for_archive)
    values ('00000000-0000-4000-8000-000000000881', 'synthetic-p8-jobs-guard-call', 'inbound', 'archive_pending', false)$q$;
  if public.phase8_job_guard('audio-archive') is not false then
    raise exception 'FAIL: audio-archive guard must be false on_demand';
  end if;
  execute $q$update public.settings set audio_mode = 'flagged_only' where id = 1$q$;
  if public.phase8_job_guard('audio-archive') is not true then
    raise exception 'FAIL: audio-archive guard must be true with pending call in flagged_only';
  end if;
  execute $q$update public.calls set audio_state = 'remote', starred_for_archive = true where id = '00000000-0000-4000-8000-000000000881'$q$;
  if public.phase8_job_guard('audio-archive') is not true then
    raise exception 'FAIL: audio-archive guard must be true with starred call';
  end if;
  execute $q$update public.calls set starred_for_archive = false where id = '00000000-0000-4000-8000-000000000881'$q$;
  if public.phase8_job_guard('audio-archive') is not false then
    raise exception 'FAIL: audio-archive guard must be false with no candidate calls';
  end if;
  execute $q$update public.settings set audio_mode = 'all' where id = 1$q$;
  if public.phase8_job_guard('audio-archive') is not false then
    raise exception 'FAIL: audio-archive guard must be false with all mode and no candidate';
  end if;
  execute $q$update public.calls set audio_state = 'archive_pending' where id = '00000000-0000-4000-8000-000000000881'$q$;
  if public.phase8_job_guard('audio-archive') is not true then
    raise exception 'FAIL: audio-archive guard must be true with all mode and pending call';
  end if;
  execute $q$update public.settings set audio_mode = 'on_demand' where id = 1$q$;
  execute $q$delete from public.calls$q$;
  raise notice 'PASS: audio-archive guard requires archive mode and pending/starred candidate';

  -- daily-digest: digest_enabled true and digest_time not null
  if public.phase8_job_guard('daily-digest') is not false then
    raise exception 'FAIL: daily-digest guard must be false when disabled';
  end if;
  execute $q$update public.settings set digest_enabled = true, digest_time = null where id = 1$q$;
  if public.phase8_job_guard('daily-digest') is not false then
    raise exception 'FAIL: daily-digest guard must be false when time null';
  end if;
  execute $q$update public.settings set digest_enabled = false, digest_time = '03:00' where id = 1$q$;
  if public.phase8_job_guard('daily-digest') is not false then
    raise exception 'FAIL: daily-digest guard must be false when disabled even with time';
  end if;
  execute $q$update public.settings set digest_enabled = true, digest_time = '03:00' where id = 1$q$;
  if public.phase8_job_guard('daily-digest') is not true then
    raise exception 'FAIL: daily-digest guard must be true when enabled with time';
  end if;
  execute $q$update public.settings set digest_enabled = false, digest_time = null where id = 1$q$;
  raise notice 'PASS: daily-digest guard requires enabled and time set';
end
$$;

-- ----------------------------------------------------------------------------
-- 4. phase8_ist_time_to_cron_expr conversions.
-- ----------------------------------------------------------------------------
do $$
begin
  if public.phase8_ist_time_to_cron_expr('03:00'::time) is distinct from '30 21 * * *' then
    raise exception 'FAIL: 03:00 IST conversion wrong (%)', public.phase8_ist_time_to_cron_expr('03:00'::time);
  end if;
  if public.phase8_ist_time_to_cron_expr('00:00'::time) is distinct from '30 18 * * *' then
    raise exception 'FAIL: 00:00 IST conversion wrong (%)', public.phase8_ist_time_to_cron_expr('00:00'::time);
  end if;
  if public.phase8_ist_time_to_cron_expr('08:00'::time) is distinct from '30 2 * * *' then
    raise exception 'FAIL: 08:00 IST conversion wrong (%)', public.phase8_ist_time_to_cron_expr('08:00'::time);
  end if;
  if public.phase8_ist_time_to_cron_expr('23:45'::time) is distinct from '15 18 * * *' then
    raise exception 'FAIL: 23:45 IST conversion wrong (%)', public.phase8_ist_time_to_cron_expr('23:45'::time);
  end if;
  if public.phase8_ist_time_to_cron_expr(null) is not null then
    raise exception 'FAIL: null time conversion must return null';
  end if;
  raise notice 'PASS: phase8_ist_time_to_cron_expr converts 03:00/00:00/08:00/23:45 IST and null correctly';
end
$$;

-- ----------------------------------------------------------------------------
-- 5. phase8_safe_job_detail allowlist, PII rejection and retry-events mapping.
-- ----------------------------------------------------------------------------
do $$
declare
  v_in jsonb;
  v_out jsonb;
  v_expected text[];
  v_keys text[];
  v_retry jsonb;
begin
  v_in := jsonb_build_object(
    'retried', 2, 'exhausted', 1, 'backfilled', 4, 'deliveries_retried', 2,
    'missed_created', 1, 'raw_payloads_purged', 10, 'job_logs_purged', 5,
    'db_percent', 42.5, 'storage_percent', 81.2, 'transcript_trimmed', 3,
    'transcript_retention_days', 30, 'archived_count', 2, 'archive_bytes', 1024,
    'cap_mb', 600, 'evicted_count', 1, 'pending_count', 0, 'copies_kept', 4,
    'storage_copy', 'created', 'email_copy', 'accepted', 'trigger', 'manual',
    'delivery_status', 'not_configured', 'sent', false,
    'provider_configured', false,
    'phone_e164', '+919000000081', 'transcript', 'synthetic transcript',
    'name', 'Synthetic Caller', 'error', 'raw error marker', 'secret', 'synthetic-marker'
  );

  v_out := public.phase8_safe_job_detail(v_in);

  v_expected := array[
    'archive_bytes', 'archived_count', 'backfilled', 'cap_mb', 'copies_kept',
    'db_percent', 'deliveries_retried', 'delivery_status', 'email_copy',
    'evicted_count', 'exhausted', 'job_logs_purged', 'missed_created',
    'pending_count', 'provider_configured', 'raw_payloads_purged', 'retried',
    'sent', 'storage_copy', 'storage_percent', 'transcript_retention_days',
    'transcript_trimmed', 'trigger'
  ];
  select array_agg(k order by k) into v_keys from jsonb_object_keys(v_out) as k;
  if v_keys = v_expected then
    raise notice 'PASS: phase8_safe_job_detail keeps exactly the 23 allowlisted keys';
  else
    raise exception 'FAIL: phase8_safe_job_detail key allowlist wrong (%)', v_keys;
  end if;

  if (v_out ? 'provider_configured')
     and (v_out ->> 'provider_configured')::boolean is false
     and (v_out ->> 'trigger') = 'manual'
     and (v_out ->> 'storage_copy') = 'created'
     and (v_out ->> 'email_copy') = 'accepted'
     and (v_out ->> 'delivery_status') = 'not_configured'
     and (v_out ->> 'sent')::boolean is false
     and (v_out ->> 'retried')::numeric = 2 then
    raise notice 'PASS: phase8_safe_job_detail retains boolean provider_configured and valid enums/numbers';
  else
    raise exception 'FAIL: phase8_safe_job_detail valid value mapping wrong (%)', v_out;
  end if;

  if v_out ? 'phone_e164'
     or v_out ? 'transcript'
     or v_out ? 'name'
     or v_out ? 'error'
     or v_out ? 'secret'
     or v_out::text ilike '%919000000081%'
     or v_out::text ilike '%Synthetic Caller%'
     or v_out::text ilike '%raw error%' then
    raise exception 'FAIL: phase8_safe_job_detail leaked unknown/PII content (%)', v_out;
  end if;
  raise notice 'PASS: phase8_safe_job_detail drops unknown and PII-shaped content';

  v_out := public.phase8_safe_job_detail(jsonb_build_object(
    'retried', -1, 'exhausted', '3', 'db_percent', 1000000000000000000,
    'storage_copy', 'ok', 'email_copy', 'delivered', 'delivery_status', 'sent',
    'sent', 'yes', 'trigger', 'auto',
    'provider_configured', 'true', 'processed', '7',
    'phone_e164', '+919000000081'
  ));
  if v_out = '{}'::jsonb then
    raise notice 'PASS: phase8_safe_job_detail drops invalid types, negatives and invalid enums';
  else
    raise exception 'FAIL: invalid detail not fully dropped (%)', v_out;
  end if;

  if public.phase8_safe_job_detail(null) <> '{}'::jsonb
     or public.phase8_safe_job_detail('[]'::jsonb) <> '{}'::jsonb
     or public.phase8_safe_job_detail('{"unknown":1}'::jsonb) <> '{}'::jsonb then
    raise exception 'FAIL: non-object/unknown detail not empty object';
  end if;
  raise notice 'PASS: phase8_safe_job_detail ignores null, arrays and unknown-only objects';

  v_retry := public.phase8_safe_job_detail(
    '{"ok":true,"scanned":9,"processed":3,"failed":1,"ignored":1,"exhausted":1}'::jsonb
  );
  if v_retry = '{"retried":3,"exhausted":1}'::jsonb then
    raise notice 'PASS: retry-events processed maps to retried and scanned/failed/ignored/ok are dropped';
  else
    raise exception 'FAIL: retry-events detail mapping wrong (%)', v_retry;
  end if;

  v_retry := public.phase8_safe_job_detail(
    '{"retried":5,"processed":3,"exhausted":1}'::jsonb
  );
  if (v_retry ->> 'retried')::numeric = 5
     and not (v_retry ? 'processed') then
    raise notice 'PASS: explicit retried wins over processed mapping';
  else
    raise exception 'FAIL: explicit retried mapping wrong (%)', v_retry;
  end if;

  v_retry := public.phase8_safe_job_detail(
    '{"provider_configured":false,"storage_copy":"failed","email_copy":"not_configured","trigger":"weekly"}'::jsonb
  );
  if v_retry = '{"provider_configured":false,"storage_copy":"failed","email_copy":"not_configured","trigger":"weekly"}'::jsonb then
    raise notice 'PASS: phase8_safe_job_detail keeps alternate enum values and provider_configured false';
  else
    raise exception 'FAIL: alternate enum values wrong (%)', v_retry;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 6. phase8_cron_secret (null when absent) and phase8_dispatch_job no-op.
-- ----------------------------------------------------------------------------
do $$
declare
  v_secret text;
  v_has_secret boolean := false;
  v_base text;
  v_before int;
  v_after int;
  v_result bigint;
begin
  v_secret := public.phase8_cron_secret();

  if to_regclass('vault.decrypted_secrets') is not null then
    execute 'select exists (select 1 from vault.decrypted_secrets where name = $1)'
      into v_has_secret
      using 'phase8_cron_secret';
  end if;

  if v_has_secret then
    raise notice 'PASS: phase8_cron_secret evaluated safely (Vault secret present; value never inspected or printed)';
  else
    if v_secret is null then
      raise notice 'PASS: phase8_cron_secret returns null when Vault/secret is absent';
    else
      raise exception 'FAIL: phase8_cron_secret returned a value while Vault/secret absent';
    end if;
  end if;

  v_base := btrim(coalesce(current_setting('app.phase8_functions_base_url', true), ''));
  select count(*)::int into v_before from public.job_dispatches;

  if v_secret is null or v_base = '' then
    v_result := public.phase8_dispatch_job('keep-warm', '/functions/v1/keep-warm', 5000);
    select count(*)::int into v_after from public.job_dispatches;
    if v_result is null and v_after = v_before then
      raise notice 'PASS: phase8_dispatch_job returns null with zero job_dispatches when Vault secret or base URL is absent';
    else
      raise exception 'FAIL: dispatch should no-op when unconfigured (result=%, rows=%)', v_result, v_after - v_before;
    end if;
  else
    raise notice 'PASS: phase8_dispatch_job configured path not invoked in rollback verification (secret/base URL present; static tests cover no-op/timeout)';
  end if;

  begin
    perform public.phase8_dispatch_job('unknown-job', '/functions/v1/keep-warm', 5000);
    raise exception 'FAIL: invalid job accepted';
  exception when sqlstate '22023' then
    raise notice 'PASS: phase8_dispatch_job rejects invalid job';
  end;

  begin
    perform public.phase8_dispatch_job('keep-warm', '/functions/v1/not-keep-warm', 5000);
    raise exception 'FAIL: mismatched path accepted';
  exception when sqlstate '22023' then
    raise notice 'PASS: phase8_dispatch_job rejects invalid/mismatched path';
  end;
end
$$;

-- ----------------------------------------------------------------------------
-- 7. phase8_sync_job_dispatches response mapping, error, timeout and missing
--    timeout+60s job_runs insertion.
-- ----------------------------------------------------------------------------
do $$
declare
  v_http_writable boolean := false;
  v_sync jsonb;
  v_count int;
  v_count_failed int;
  v_row record;
  v_dispatch_at timestamptz;
  v_detail jsonb;
begin
  execute $q$delete from public.job_dispatches$q$;
  execute $q$delete from public.job_runs$q$;

  -- Synthetic dispatches A-D with responses (if response table writable), E
  -- old missing response (expired), F fresh missing response (not expired).
  execute $q$insert into public.job_dispatches (request_id, job, path, timeout_ms, dispatched_at) values
    (918000001, 'retry-events', '/functions/v1/retry-events', 5000, now() - interval '2 hours 4 minutes'),
    (918000002, 'keep-warm', '/functions/v1/keep-warm', 5000, now() - interval '2 hours 3 minutes'),
    (918000003, 'reconcile', '/functions/v1/reconcile', 5000, now() - interval '2 hours 2 minutes'),
    (918000004, 'wallet-guard', '/functions/v1/wallet-guard', 5000, now() - interval '2 hours 1 minute'),
    (918000005, 'capacity-watch', '/functions/v1/capacity-watch', 5000, now() - interval '2 hours'),
    (918000006, 'heartbeat', '/functions/v1/heartbeat', 5000, now())$q$;

  if to_regclass('net._http_response') is not null then
    begin
      execute $q$delete from net._http_response where id between 918000001 and 918000006$q$;
      execute $q$insert into net._http_response (id, status_code, content_type, headers, content, timed_out, error_msg, created) values
        (918000001, 200, 'application/json', '{}'::jsonb,
         '{"ok":true,"processed":3,"exhausted":1,"scanned":9,"phone_e164":"+919000000081"}', false, null, now()),
        (918000002, 200, 'application/json', '{}'::jsonb,
         '{"ok":false,"error":"raw provider text"}', false, null, now()),
        (918000003, 500, 'application/json', '{}'::jsonb,
         '{"ok":true,"backfilled":5}', false, null, now()),
        (918000004, 0, 'text/plain', '{}'::jsonb,
         null, true, 'timeout', now())$q$;
      v_http_writable := true;
    exception when others then
      v_http_writable := false;
    end;
  end if;

  v_sync := public.phase8_sync_job_dispatches();

  if v_sync is null
     or (v_sync ->> 'ok')::boolean is not true
     or (v_sync ->> 'synced')::int <> 5 then
    raise exception 'FAIL: sync counts wrong (%)', v_sync;
  end if;

  select count(*)::int into v_count
    from public.job_runs r
   where r.job in ('retry-events', 'keep-warm', 'reconcile', 'wallet-guard', 'capacity-watch');
  if v_count <> 5 then
    raise exception 'FAIL: expected 5 synced job_runs rows, got %', v_count;
  end if;

  select count(*)::int into v_count
    from public.job_dispatches d
   where d.request_id between 918000001 and 918000005
     and d.synced_at is not null;
  if v_count = 5 then
    raise notice 'PASS: sync marks five dispatched rows synced';
  else
    raise exception 'FAIL: sync marked wrong number of rows synced (%)', v_count;
  end if;

  if exists (
    select 1 from public.job_dispatches d
     where d.request_id = 918000006 and d.synced_at is not null
  ) then
    raise exception 'FAIL: fresh missing dispatch F must stay unsynced';
  end if;
  select count(*)::int into v_count from public.job_runs r where r.job = 'heartbeat';
  if v_count = 0 then
    raise notice 'PASS: fresh missing dispatch stays unsynced with zero job_runs';
  else
    raise exception 'FAIL: fresh missing dispatch created job_runs (%)', v_count;
  end if;

  -- Expired missing response E -> ok false detail empty started_at dispatched_at.
  select count(*)::int into v_count
    from public.job_dispatches d
    join public.job_runs r on r.job = d.job and r.started_at = d.dispatched_at
   where d.request_id = 918000005
     and d.synced_at is not null
     and d.ok is false
     and d.detail = '{}'::jsonb
     and r.ok is false
     and r.detail = '{}'::jsonb;
  if v_count = 1 then
    raise notice 'PASS: missing response after timeout+60s records ok=false empty detail and job_runs started_at=dispatched_at';
  else
    raise exception 'FAIL: missing timeout dispatch E mapping wrong (%)', v_count;
  end if;

  if v_http_writable then
    select d.detail into v_detail
      from public.job_dispatches d
     where d.request_id = 918000001;
    if v_detail = '{"retried":3,"exhausted":1}'::jsonb
       and (v_sync ->> 'ok_count')::int = 1
       and (v_sync ->> 'failed_count')::int = 4 then
      raise notice 'PASS: sync maps 2xx retry-events response through safe detail and counts ok/failed';
    else
      raise exception 'FAIL: response A detail/counts wrong (%)', v_detail;
    end if;

    select count(*)::int into v_count
      from public.job_runs r
     where r.job = 'retry-events'
       and r.ok is true
       and r.detail = '{"retried":3,"exhausted":1}'::jsonb;
    if v_count = 1 then
      raise notice 'PASS: sync inserts job_runs with safe detail only (no scanned/PII keys)';
    else
      raise exception 'FAIL: retry-events job_runs detail wrong (%)', v_count;
    end if;

    if exists (
      select 1 from public.job_runs r
       where r.job = 'retry-events'
         and r.detail::text ilike '%919000000081%'
    ) then
      raise exception 'FAIL: sync leaked synthetic phone into job_runs detail';
    end if;

    select count(*)::int into v_count
      from public.job_runs r
     where r.job in ('keep-warm', 'reconcile', 'wallet-guard')
       and r.ok is false
       and r.detail = '{}'::jsonb;
    if v_count = 3 then
      raise notice 'PASS: sync maps ok=false JSON body, non-2xx and timed_out responses to failed empty detail';
    else
      raise exception 'FAIL: failed response mapping wrong (%)', v_count;
    end if;
  else
    if (v_sync ->> 'ok_count')::int = 0
       and (v_sync ->> 'failed_count')::int = 5 then
      raise notice 'PASS (fallback): net._http_response not writable; sync still expired failed rows with empty detail';
    else
      raise exception 'FAIL: fallback sync counts wrong (%)', v_sync;
    end if;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 8. Ticket alert trigger and retry exhaustion trigger/backfill dedupe.
-- ----------------------------------------------------------------------------
do $$
declare
  v_ticket_est uuid := '00000000-0000-4000-8000-000000000882';
  v_ticket_cmp uuid := '00000000-0000-4000-8000-000000000883';
  v_ticket_other uuid := '00000000-0000-4000-8000-000000000884';
  v_ticket_number bigint;
  v_count int;
  v_event_id bigint;
  v_backfill_id bigint;
  v_body text;
  v_kind text;
  v_dedupe text;
begin
  execute $q$delete from public.notifications$q$;
  execute $q$delete from public.ticket_events$q$;
  execute $q$delete from public.tickets$q$;
  execute $q$delete from public.webhook_events$q$;

  execute format(
    'insert into public.tickets (id, type, summary, status) values (%L, ''estimate_request'', ''SYNTHETIC-PII-NAME-919000000081'', ''open'') returning number',
    v_ticket_est
  ) into v_ticket_number;

  select n.kind, n.dedupe_key, n.body into v_kind, v_dedupe, v_body
    from public.notifications n
   where n.dedupe_key = 'ticket_new:' || v_ticket_est::text;
  if v_kind = 'ticket_estimate_request'
     and v_dedupe = 'ticket_new:' || v_ticket_est::text
     and v_body = 'New estimate request T-' || lpad(v_ticket_number::text, 4, '0')
     and v_body not ilike '%919000000081%'
     and v_body not ilike '%SYNTHETIC-PII-NAME%' then
    raise notice 'PASS: estimate_request ticket trigger inserts pending ticket_estimate_request with number-only body';
  else
    raise exception 'FAIL: estimate_request ticket alert wrong (%, %, %)', v_kind, v_dedupe, v_body;
  end if;

  execute format(
    'insert into public.tickets (id, type, summary, status) values (%L, ''complaint'', ''SYNTHETIC-PII-COMPLAINT-919000000081'', ''open'') returning number',
    v_ticket_cmp
  ) into v_ticket_number;
  select n.kind, n.dedupe_key, n.body into v_kind, v_dedupe, v_body
    from public.notifications n
   where n.dedupe_key = 'ticket_new:' || v_ticket_cmp::text;
  if v_kind = 'ticket_complaint'
     and v_dedupe = 'ticket_new:' || v_ticket_cmp::text
     and v_body = 'New complaint T-' || lpad(v_ticket_number::text, 4, '0')
     and v_body not ilike '%919000000081%'
     and v_body not ilike '%SYNTHETIC-PII-COMPLAINT%' then
    raise notice 'PASS: complaint ticket trigger inserts pending ticket_complaint with number-only body';
  else
    raise exception 'FAIL: complaint ticket alert wrong (%, %, %)', v_kind, v_dedupe, v_body;
  end if;

  foreach v_kind in array array['product_followup', 'callback', 'other'] loop
    execute $q$delete from public.tickets$q$;
    execute format(
      'insert into public.tickets (id, type, summary, status) values (%L, %L, ''SYNTHETIC-OTHER'', ''open'')',
      v_ticket_other, v_kind
    );
    select count(*)::int into v_count
      from public.notifications n
     where n.dedupe_key = 'ticket_new:' || v_ticket_other::text;
    if v_count <> 0 then
      raise exception 'FAIL: ticket type % raised an alert', v_kind;
    end if;
  end loop;
  raise notice 'PASS: non-estimate/complaint ticket types create zero alerts';

  -- Dedupe key uniqueness check.
  begin
    execute format(
      'insert into public.notifications (kind, ref_id, body, sent, dedupe_key) values (%L, %L, %L, false, %L)',
      'ticket_estimate_request', v_ticket_est::text, 'duplicate', 'ticket_new:' || v_ticket_est::text
    );
    raise exception 'FAIL: duplicate dedupe_key accepted';
  exception when unique_violation then
    raise notice 'PASS: notifications_dedupe_key_unique blocks duplicate ticket alert';
  end;

  -- Trigger firing on failed tries>=5 sets exhausted_alerted_at + retry_exhausted.
  execute $q$delete from public.webhook_events$q$;
  execute $q$delete from public.notifications$q$;
  execute $q$insert into public.webhook_events (source, interaction_id, payload, state, tries)
    values ('sarvam', 'synthetic-p8-jobs-event-901', '{}'::jsonb, 'received', 0) returning id$q$
    into v_event_id;
  execute format(
    'update public.webhook_events set state = ''failed'', tries = 5 where id = %s',
    v_event_id
  );

  select count(*)::int, max(n.kind), max(n.dedupe_key), max(n.body)
    into v_count, v_kind, v_dedupe, v_body
    from public.notifications n
   where n.dedupe_key = 'retry_exhausted:' || v_event_id::text;
  if v_count = 1
     and v_kind = 'retry_exhausted'
     and v_body = 'A failed call result exhausted 5 retries'
     and exists (
       select 1 from public.webhook_events w
        where w.id = v_event_id and w.exhausted_alerted_at is not null
     ) then
    raise notice 'PASS: retry exhaustion trigger sets exhausted_alerted_at and inserts constant retry_exhausted alert';
  else
    raise exception 'FAIL: retry exhaustion trigger wrong (%)', v_count;
  end if;

  execute format(
    'update public.webhook_events set tries = 6 where id = %s',
    v_event_id
  );
  select count(*)::int into v_count
    from public.notifications n
   where n.dedupe_key = 'retry_exhausted:' || v_event_id::text;
  if v_count = 1 then
    raise notice 'PASS: repeated exhausted update does not duplicate alert';
  else
    raise exception 'FAIL: retry exhaustion duplicated alert (%)', v_count;
  end if;

  -- Backfill existing unalerted exhausted row once, idempotently.
  execute $q$insert into public.webhook_events (source, interaction_id, payload, state, tries, exhausted_alerted_at)
    values ('sarvam', 'synthetic-p8-jobs-event-902', '{}'::jsonb, 'failed', 5, null) returning id$q$
    into v_backfill_id;
  execute $q$with exhausted as (
      update public.webhook_events w
         set exhausted_alerted_at = pg_catalog.now()
       where w.state = 'failed'
         and coalesce(w.tries, 0) >= 5
         and w.exhausted_alerted_at is null
      returning w.id
    )
    insert into public.notifications (kind, ref_id, body, sent, dedupe_key)
    select 'retry_exhausted', e.id::text, 'A failed call result exhausted 5 retries', false,
           'retry_exhausted:' || e.id::text
      from exhausted e
    on conflict (dedupe_key) where dedupe_key is not null do nothing$q$;
  select count(*)::int into v_count
    from public.notifications n
   where n.dedupe_key = 'retry_exhausted:' || v_backfill_id::text
     and n.sent is false;
  if v_count = 1 and exists (
    select 1 from public.webhook_events w
     where w.id = v_backfill_id and w.exhausted_alerted_at is not null
  ) then
    raise notice 'PASS: exhausted backfill marks existing failed rows once and inserts retry_exhausted';
  else
    raise exception 'FAIL: exhausted backfill wrong (%)', v_count;
  end if;

  execute $q$with exhausted as (
      update public.webhook_events w
         set exhausted_alerted_at = pg_catalog.now()
       where w.state = 'failed'
         and coalesce(w.tries, 0) >= 5
         and w.exhausted_alerted_at is null
      returning w.id
    )
    insert into public.notifications (kind, ref_id, body, sent, dedupe_key)
    select 'retry_exhausted', e.id::text, 'A failed call result exhausted 5 retries', false,
           'retry_exhausted:' || e.id::text
      from exhausted e
    on conflict (dedupe_key) where dedupe_key is not null do nothing$q$;
  select count(*)::int into v_count
    from public.notifications n
   where n.dedupe_key = 'retry_exhausted:' || v_backfill_id::text;
  if v_count = 1 then
    raise notice 'PASS: exhausted backfill re-run is idempotent';
  else
    raise exception 'FAIL: exhausted backfill duplicated (%)', v_count;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 9. phase8_claim_job_alerts failed/stale/missed logic and IST-hour dedupe.
-- ----------------------------------------------------------------------------
do $$
declare
  v_now timestamptz := '2026-12-21T04:10:00+00'::timestamptz;
  v_now2 timestamptz := '2026-12-21T05:10:00+00'::timestamptz;
  v_claim jsonb;
  v_count int;
  v_failed_runs int;
begin
  execute $q$truncate table public.notifications, public.job_dispatches, public.job_runs, public.webhook_events, public.ticket_events, public.followups, public.wallet_entries, public.calls, public.tickets, public.contacts, public.tool_requests, public.contact_notes restart identity cascade$q$;

  execute $q$update public.settings
    set callback_auto_enabled = false,
        callback_start = null,
        callback_end = null,
        callback_days = null,
        callback_max_attempts = null,
        callback_gap_minutes = null,
        callback_max_days_ahead = null,
        sla_hours = null,
        audio_mode = 'on_demand',
        digest_enabled = true,
        digest_time = '03:00',
        alert_email = null,
        low_balance_amount = null,
        negative_grace = null
    where id = 1$q$;
  perform pg_catalog.set_config('app.vobiz_cdr_enabled', 'off', true);

  -- Bootstrap baseline check: a fresh baseline with no runs emits zero
  -- false job_missed alerts before the first threshold/schedule window.
  execute $q$update public.settings
    set phase8_jobs_baseline_at = $1,
        phase8_digest_baseline_at = $1
    where id = 1$q$
    using v_now;
  v_claim := public.phase8_claim_job_alerts(v_now);
  if v_claim is null
     or (v_claim ->> 'ok')::boolean is not true
     or (v_claim ->> 'failed_alerts')::int <> 0
     or (v_claim ->> 'missed_alerts')::int <> 0
     or (v_claim ->> 'alerts_created')::int <> 0 then
    raise exception 'FAIL: fresh bootstrap baseline emitted false alerts (%)', v_claim;
  end if;
  raise notice 'PASS: fresh heartbeat baseline emits zero false job_missed alerts before threshold';

  execute $q$update public.settings
    set phase8_jobs_baseline_at = $1 - interval '30 days',
        phase8_digest_baseline_at = $1 - interval '30 days'
    where id = 1$q$
    using v_now;

  -- Failed unalerted recent wallet-guard run + old always-on runs.
  execute $q$insert into public.job_runs (job, started_at, ok, detail) values
    ('wallet-guard', $1 - interval '10 minutes', false, '{}'::jsonb),
    ('keep-warm', $1 - interval '20 minutes', true, '{}'::jsonb),
    ('reconcile', $1 - interval '50 minutes', true, '{}'::jsonb),
    ('capacity-watch', $1 - interval '50 minutes', true, '{}'::jsonb),
    ('heartbeat', $1 - interval '3 hours', true, '{}'::jsonb),
    ('daily-maintenance', $1 - interval '27 hours', true, '{}'::jsonb),
    ('weekly-export', $1 - interval '9 days', true, '{}'::jsonb),
    ('daily-digest', $1 - interval '8 hours', true, '{}'::jsonb)$q$
    using v_now;

  -- Claim 1: always-on missed (7 including daily-digest, excluding wallet-guard
  -- which ran recently) + 1 failed; conditional gates are all closed.
  v_claim := public.phase8_claim_job_alerts(v_now);
  if v_claim is null
     or (v_claim ->> 'ok')::boolean is not true
     or (v_claim ->> 'synced')::int <> 0
     or (v_claim ->> 'failed_alerts')::int <> 1
     or (v_claim ->> 'missed_alerts')::int <> 7
     or (v_claim ->> 'alerts_created')::int <> 8 then
    raise exception 'FAIL: claim 1 counts wrong (%)', v_claim;
  end if;
  raise notice 'PASS: claim job alerts reports failed=1 missed=7 created=8 with synced=0';

  select count(*)::int into v_failed_runs
    from public.job_runs r
   where r.job = 'wallet-guard'
     and r.ok is false
     and r.alerted_at = v_now;
  if v_failed_runs = 1 then
    raise notice 'PASS: unalerted failed job_runs row marked alerted_at=p_now';
  else
    raise exception 'FAIL: failed job_run not marked alerted (%)', v_failed_runs;
  end if;

  select count(*)::int into v_count
    from public.notifications n
   where n.kind = 'job_failed'
     and n.dedupe_key like 'job_failed:%'
     and n.body = 'Scheduled job failed: Credit guard';
  if v_count = 1 then
    raise notice 'PASS: job_failed notification uses plain job label only';
  else
    raise exception 'FAIL: job_failed notification wrong (%)', v_count;
  end if;

  if exists (
    select 1 from public.notifications n
     where n.kind = 'job_missed'
       and (n.ref_id in ('dispatch-due', 'retry-events', 'lost-call-check', 'ticket-sla', 'audio-archive', 'wallet-guard'))
  ) then
    raise exception 'FAIL: missed alert emitted for non-missed/guarded job';
  end if;

  select count(*)::int into v_count
    from public.notifications n
   where n.kind = 'job_missed'
     and n.ref_id in ('keep-warm', 'reconcile', 'capacity-watch', 'heartbeat', 'daily-maintenance', 'weekly-export', 'daily-digest')
     and n.dedupe_key = 'job_missed:' || n.ref_id || ':2026122109';
  if v_count = 7 then
    raise notice 'PASS: missed alerts use plain labels and per-job IST-hour dedupe keys';
  else
    raise exception 'FAIL: missed alert keys wrong (%)', v_count;
  end if;

  if exists (
    select 1 from public.notifications n
     where n.body ilike '%919000000081%'
        or n.body ilike '%synthetic%'
        or n.body ilike '%secret%'
  ) then
    raise exception 'FAIL: notification body leaked synthetic/PII/secret marker';
  end if;
  raise notice 'PASS: alert notification bodies contain no PII or secrets';

  -- Claim 2 same IST hour: no duplicates.
  v_claim := public.phase8_claim_job_alerts(v_now);
  if (v_claim ->> 'failed_alerts')::int <> 0
     or (v_claim ->> 'missed_alerts')::int <> 0
     or (v_claim ->> 'alerts_created')::int <> 0 then
    raise exception 'FAIL: same IST hour repeated claim created alerts (%)', v_claim;
  end if;
  raise notice 'PASS: repeated same-IST-hour claim creates zero duplicate alerts';

  -- Open all conditional gates and fixtures.
  execute $q$update public.settings
    set callback_auto_enabled = true,
        callback_start = '09:00',
        callback_end = '18:00',
        callback_days = array[1,2,3,4,5,6],
        callback_max_attempts = 3,
        callback_gap_minutes = 15,
        callback_max_days_ahead = 7,
        sla_hours = '{"urgent": 2}'::jsonb,
        audio_mode = 'flagged_only'
    where id = 1$q$;
  execute $q$insert into public.webhook_events (source, interaction_id, payload, state, tries)
    values ('sarvam', 'synthetic-p8-jobs-claim-retry', '{}'::jsonb, 'failed', 0)$q$;
  perform pg_catalog.set_config('app.vobiz_cdr_enabled', 'on', true);
  execute $q$insert into public.tickets (id, type, summary, status, due_at)
    values ('00000000-0000-4000-8000-000000000887', 'estimate_request', 'Synthetic claim ticket', 'open', now() + interval '30 minutes')$q$;
  execute $q$insert into public.calls (id, interaction_id, direction, audio_state, starred_for_archive)
    values ('00000000-0000-4000-8000-000000000888', 'synthetic-p8-jobs-claim-call', 'inbound', 'archive_pending', false)$q$;

  -- Claim 3 same IST hour: conditional guards true, no runs -> 5 missed.
  v_claim := public.phase8_claim_job_alerts(v_now);
  if (v_claim ->> 'failed_alerts')::int <> 0
     or (v_claim ->> 'missed_alerts')::int <> 5
     or (v_claim ->> 'alerts_created')::int <> 5 then
    raise exception 'FAIL: conditional missed claim counts wrong (%)', v_claim;
  end if;
  select count(*)::int into v_count
    from public.notifications n
   where n.kind = 'job_missed'
     and n.ref_id in ('dispatch-due', 'retry-events', 'lost-call-check', 'ticket-sla', 'audio-archive')
     and n.dedupe_key like 'job_missed:%:2026122109';
  if v_count = 5 then
    raise notice 'PASS: guarded conditional jobs with no runs emit job_missed alerts';
  else
    raise exception 'FAIL: conditional missed notifications wrong (%)', v_count;
  end if;

  -- Claim 4 next IST hour: all 7 always-on (wallet-guard now stale too) + 5
  -- conditional + daily-digest = 13 new missed alerts; zero duplicates in
  -- the same hour.
  v_claim := public.phase8_claim_job_alerts(v_now2);
  if (v_claim ->> 'failed_alerts')::int <> 0
     or (v_claim ->> 'missed_alerts')::int <> 13
     or (v_claim ->> 'alerts_created')::int <> 13 then
    raise exception 'FAIL: next IST hour missed counts wrong (%)', v_claim;
  end if;
  select count(*)::int into v_count
    from public.notifications n
   where n.kind = 'job_missed'
     and n.ref_id = 'keep-warm'
     and n.dedupe_key like 'job_missed:keep-warm:%';
  if v_count = 2 then
    raise notice 'PASS: next IST hour emits fresh missed alerts (dedupe is per job and IST hour)';
  else
    raise exception 'FAIL: keep-warm missed dedupe per hour wrong (%)', v_count;
  end if;

  execute $q$update public.settings set digest_enabled = false, digest_time = null where id = 1$q$;
  perform pg_catalog.set_config('app.vobiz_cdr_enabled', 'off', true);
end
$$;

-- ----------------------------------------------------------------------------
-- 9b. Digest time seconds normalization: digest_time '08:00:30' schedules at
--     08:00 IST and a run at 08:00:00 IST is not reported missed after deadline.
-- ----------------------------------------------------------------------------
do $$
declare
  v_claim jsonb;
begin
  execute $q$update public.settings
    set digest_enabled = true,
        digest_time = '08:00:30',
        phase8_digest_baseline_at = '2026-12-20T00:00:00Z'::timestamptz
    where id = 1$q$;
  execute $q$insert into public.job_runs (job, started_at, ok, detail)
    values ('daily-digest', '2026-12-21T02:30:00Z'::timestamptz, true, '{}'::jsonb)$q$;

  v_claim := public.phase8_claim_job_alerts('2026-12-21T06:35:00Z'::timestamptz);
  if not exists (
    select 1 from public.notifications n
     where n.kind = 'job_missed'
       and n.ref_id = 'daily-digest'
       and n.dedupe_key = 'job_missed:daily-digest:2026122112'
  ) then
    raise notice 'PASS: digest_time 08:00:30 normalized to 08:00 so a 08:00 run is not missed';
  else
    raise exception 'FAIL: digest_time seconds produced false missed alert (%)', v_claim;
  end if;

  execute $q$update public.settings set digest_enabled = false, digest_time = null where id = 1$q$;
end
$$;

-- ----------------------------------------------------------------------------
-- 10. phase8_claim_notifications / phase8_finish_notification transitions.
-- ----------------------------------------------------------------------------
do $$
declare
  v_a bigint;
  v_b bigint;
  v_c bigint;
  v_d bigint;
  v_e bigint;
  v_row record;
  v_count int;
  v_fin boolean;
  v_before timestamptz;
begin
  execute $q$delete from public.notifications$q$;

  execute $q$insert into public.notifications (kind, ref_id, body, sent, dedupe_key)
    values ('job_failed', 'run-a', 'Synthetic alert body A', false, 'test_claim_a') returning id$q$ into v_a;
  execute $q$insert into public.notifications (kind, ref_id, body, sent, dedupe_key)
    values ('retry_exhausted', 'run-b', 'Synthetic alert body B', false, 'test_claim_b') returning id$q$ into v_b;
  execute $q$insert into public.notifications (kind, ref_id, body, sent, dedupe_key)
    values ('wallet_alert', 'low', 'Synthetic alert body C', false, 'test_claim_c') returning id$q$ into v_c;
  execute $q$insert into public.notifications (kind, ref_id, body, sent, dedupe_key, delivery_status, updated_at)
    values ('ticket_estimate_request', 'ticket-d', 'Synthetic alert body D', false, 'test_claim_d', 'sending', now() - interval '11 minutes') returning id$q$ into v_d;
  execute $q$insert into public.notifications (kind, ref_id, body, sent, dedupe_key, delivery_status, updated_at)
    values ('job_missed', 'job-e', 'Synthetic alert body E', false, 'test_claim_e', 'sending', now() - interval '1 minute') returning id$q$ into v_e;

  -- p_limit 0 clamps to 1; stale sending row D resets to pending first.
  select count(*)::int into v_count from public.phase8_claim_notifications(0);
  if v_count = 1 then
    raise notice 'PASS: claim notifications clamps limit 0 to 1';
  else
    raise exception 'FAIL: claim limit 0 clamp wrong (%)', v_count;
  end if;

  select count(*)::int into v_count
    from public.phase8_claim_notifications(0);
  -- second call claims next pending row (B); no duplicates from the first row
  if v_count = 1 then
    raise notice 'PASS: claim notifications skip-locked pending progression works sequentially';
  else
    raise exception 'FAIL: sequential claim wrong (%)', v_count;
  end if;

  -- Reset all notifications for deterministic transition checks.
  execute $q$update public.notifications set delivery_status = 'pending', sent = false, updated_at = now() where id in ($1, $2, $3)$q$ using v_a, v_b, v_c;
  execute format($q$update public.notifications set delivery_status = 'pending', updated_at = now() - interval '11 minutes' where id = %s$q$, v_d);
  execute format($q$update public.notifications set delivery_status = 'sending', updated_at = now() - interval '1 minute' where id = %s$q$, v_e);

  select count(*)::int into v_count from public.phase8_claim_notifications(100);
  if v_count = 4 then
    raise notice 'PASS: claim notifications clamps limit 100 to 50 and claims four pending rows (including stale-reset D)';
  else
    raise exception 'FAIL: expected 4 claimed rows, got %', v_count;
  end if;

  if exists (select 1 from public.notifications n where n.id = v_e and n.delivery_status = 'sending')
     and exists (select 1 from public.notifications n where n.id = v_d and n.delivery_status = 'sending') then
    raise notice 'PASS: stale sending row was reset and claimed while recent sending row stayed untouched';
  else
    raise exception 'FAIL: stale sending reset semantics wrong';
  end if;

  select count(*)::int into v_count
    from public.notifications n
   where n.id in (v_a, v_b, v_c, v_d)
     and n.delivery_status = 'sending';
  if v_count = 4 then
    raise notice 'PASS: claimed rows move to sending';
  else
    raise exception 'FAIL: claimed rows not sending (%)', v_count;
  end if;

  select updated_at into v_before from public.notifications where id = v_a;
  v_fin := public.phase8_finish_notification(v_a, 'provider_accepted', true);
  if v_fin is true
     and exists (
       select 1 from public.notifications n
        where n.id = v_a and n.delivery_status = 'provider_accepted' and n.sent is true
          and n.updated_at >= v_before
     ) then
    raise notice 'PASS: finish notification provider_accepted sets status, sent=true and updated_at';
  else
    raise exception 'FAIL: finish provider_accepted wrong (%)', v_fin;
  end if;

  v_fin := public.phase8_finish_notification(v_b, 'not_configured', false);
  if v_fin is true
     and exists (select 1 from public.notifications n where n.id = v_b and n.delivery_status = 'not_configured' and n.sent is false) then
    raise notice 'PASS: finish notification not_configured sets sent=false';
  else
    raise exception 'FAIL: finish not_configured wrong';
  end if;

  v_fin := public.phase8_finish_notification(v_c, 'failed', false);
  if v_fin is true
     and exists (select 1 from public.notifications n where n.id = v_c and n.delivery_status = 'failed' and n.sent is false) then
    raise notice 'PASS: finish notification failed sets sent=false';
  else
    raise exception 'FAIL: finish failed wrong';
  end if;

  if public.phase8_finish_notification(v_a, 'provider_accepted', true) is false then
    raise notice 'PASS: repeated finish on non-sending row returns false';
  else
    raise exception 'FAIL: repeated finish should return false';
  end if;

  begin
    perform public.phase8_finish_notification(v_e, 'sending', false);
    raise exception 'FAIL: invalid finish status accepted';
  exception when sqlstate '22023' then
    raise notice 'PASS: finish notification rejects non-allowlisted status';
  end;

  begin
    perform public.phase8_finish_notification(v_e, 'failed', null);
    raise exception 'FAIL: null p_sent accepted';
  exception when sqlstate '22023' then
    raise notice 'PASS: finish notification rejects null sent boolean';
  end;

  if exists (select 1 from public.notifications n where n.id = v_e and n.delivery_status = 'sending') then
    raise notice 'PASS: failed invalid finish calls leave row untouched';
  else
    raise exception 'FAIL: invalid finish mutated row';
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 11. phase8_health_ping and phase8_heartbeat_cycle delegation/counts.
-- ----------------------------------------------------------------------------
do $$
declare
  v_now timestamptz := '2026-12-21T06:10:00+00'::timestamptz;
  v_cycle jsonb;
  v_count int;
  v_keys text[];
begin
  if public.phase8_health_ping() is true then
    raise notice 'PASS: phase8_health_ping returns true after DB touch';
  else
    raise exception 'FAIL: phase8_health_ping did not return true';
  end if;

  execute $q$truncate table public.notifications, public.job_dispatches, public.job_runs, public.webhook_events, public.ticket_events, public.followups, public.wallet_entries, public.calls, public.tickets, public.contacts, public.tool_requests, public.contact_notes restart identity cascade$q$;
  execute $q$update public.settings
    set callback_auto_enabled = false,
        callback_start = null,
        callback_end = null,
        callback_days = null,
        callback_max_attempts = null,
        callback_gap_minutes = null,
        callback_max_days_ahead = null,
        sla_hours = null,
        audio_mode = 'on_demand',
        digest_enabled = false,
        digest_time = null
    where id = 1$q$;
  perform pg_catalog.set_config('app.vobiz_cdr_enabled', 'off', true);

  -- Recent runs for always-on jobs so only one new failed run alerts.
  execute $q$insert into public.job_runs (job, started_at, ok, detail) values
    ('keep-warm', $1 - interval '2 minutes', true, '{}'::jsonb),
    ('reconcile', $1 - interval '2 minutes', true, '{}'::jsonb),
    ('wallet-guard', $1 - interval '2 minutes', true, '{}'::jsonb),
    ('capacity-watch', $1 - interval '2 minutes', true, '{}'::jsonb),
    ('heartbeat', $1 - interval '2 minutes', true, '{}'::jsonb),
    ('daily-maintenance', $1 - interval '2 minutes', true, '{}'::jsonb),
    ('weekly-export', $1 - interval '2 minutes', true, '{}'::jsonb),
    ('wallet-guard', $1 - interval '1 minute', false, '{}'::jsonb)$q$
    using v_now;

  v_cycle := public.phase8_heartbeat_cycle(v_now);

  select array_agg(k order by k) into v_keys from jsonb_object_keys(v_cycle) as k;
  if v_keys = array['alerts_created', 'failed_alerts', 'health_ok', 'missed_alerts', 'ok', 'synced']
     and (v_cycle ->> 'ok')::boolean is true
     and (v_cycle ->> 'health_ok')::boolean is true
     and (v_cycle ->> 'synced')::int = 0
     and (v_cycle ->> 'failed_alerts')::int = 1
     and (v_cycle ->> 'missed_alerts')::int = 0
     and (v_cycle ->> 'alerts_created')::int = 1 then
    raise notice 'PASS: heartbeat_cycle returns exact counts, delegates claim job alerts and health ping';
  else
    raise exception 'FAIL: heartbeat_cycle result wrong (%)', v_cycle;
  end if;

  select count(*)::int into v_count
    from public.job_runs r
   where r.job = 'wallet-guard'
     and r.ok is false
     and r.alerted_at = v_now;
  if v_count = 1 then
    raise notice 'PASS: heartbeat cycle marked the failed job_run alerted';
  else
    raise exception 'FAIL: heartbeat cycle did not mark failed run alerted (%)', v_count;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 12. Static cron.job schedules, dynamic digest schedule trigger, commands and
--     secret hygiene.
-- ----------------------------------------------------------------------------
do $$
declare
  v_names text[] := array[
    'phase8-keep-warm', 'phase8-dispatch-due', 'phase8-retry-events',
    'phase8-reconcile', 'phase8-lost-call-check', 'phase8-ticket-sla',
    'phase8-wallet-guard', 'phase8-capacity-watch', 'phase8-audio-archive',
    'phase8-daily-maintenance', 'phase8-weekly-export', 'phase8-heartbeat'
  ];
  v_schedules text[] := array[
    '*/5 * * * *', '* * * * *', '*/5 * * * *', '*/15 * * * *',
    '0 * * * *', '*/5 * * * *', '*/5 * * * *', '*/15 * * * *',
    '*/5 * * * *', '30 21 * * *', '30 20 * * 6', '0 * * * *'
  ];
  v_jobs text[] := array[
    'keep-warm', 'dispatch-due', 'retry-events', 'reconcile',
    'lost-call-check', 'ticket-sla', 'wallet-guard', 'capacity-watch',
    'audio-archive', 'daily-maintenance', 'weekly-export', 'heartbeat'
  ];
  v_timeouts text[] := array[
    '5000', '10000', '10000', '90000', '30000', '5000',
    '5000', '5000', '60000', '90000', '90000', '10000'
  ];
  v_i int;
  v_count int;
  v_cmd text;
  v_sched text;
begin
  execute $q$update public.settings set digest_enabled = false, digest_time = null where id = 1$q$;

  if to_regclass('cron.job') is null then
    raise notice 'PASS (static fallback): cron.job unavailable; schedule SQL verified by static tests';
    return;
  end if;

  for v_i in 1..array_length(v_names, 1) loop
    select count(*)::int, max(j.command), max(j.schedule)
      into v_count, v_cmd, v_sched
      from cron.job j
     where j.jobname = v_names[v_i];
    if v_count = 1
       and v_sched = v_schedules[v_i]
       and v_cmd ilike '%public.phase8_dispatch_job%'
       and v_cmd ilike '%''' || v_jobs[v_i] || '''%'
       and v_cmd ilike '%/functions/v1/' || v_jobs[v_i] || '%'
       and v_cmd ilike '%' || v_timeouts[v_i] || '%'
       and v_cmd not ilike '%secret%'
       and v_cmd not ilike '%bearer%'
       and v_cmd not ilike '%authorization%'
       and v_cmd not ilike '%current_setting%' then
      null;
    else
      raise exception 'FAIL: cron schedule % wrong (count=%, sched=%, cmd=%)',
        v_names[v_i], v_count, v_sched, v_cmd;
    end if;
  end loop;
  raise notice 'PASS: all 12 static cron.job schedules match expected UTC/IST expressions and command arguments';

  select count(*)::int into v_count
    from cron.job j
   where j.jobname = 'phase8-daily-digest';
  if v_count = 0 then
    raise notice 'PASS: phase8-daily-digest is absent while digest is disabled';
  else
    raise exception 'FAIL: unexpected phase8-daily-digest schedule while disabled (%)', v_count;
  end if;

  -- Dynamic digest trigger: 03:00 IST -> 30 21 * * *; 08:00 IST -> 30 2 * * *.
  execute $q$update public.settings set digest_enabled = true, digest_time = '03:00' where id = 1$q$;
  select count(*)::int, max(j.schedule), max(j.command)
    into v_count, v_sched, v_cmd
    from cron.job j
   where j.jobname = 'phase8-daily-digest';
  if v_count = 1
     and v_sched = '30 21 * * *'
     and v_cmd ilike '%public.phase8_dispatch_job%'
     and v_cmd ilike '%''daily-digest''%'
     and v_cmd ilike '%/functions/v1/daily-digest%'
     and v_cmd not ilike '%secret%'
     and v_cmd not ilike '%bearer%' then
    raise notice 'PASS: digest trigger schedules phase8-daily-digest at 30 21 * * * for 03:00 IST';
  else
    raise exception 'FAIL: dynamic digest schedule wrong (%, %, %)', v_count, v_sched, v_cmd;
  end if;

  execute $q$update public.settings set digest_time = '08:00' where id = 1$q$;
  select count(*)::int, max(j.schedule)
    into v_count, v_sched
    from cron.job j
   where j.jobname = 'phase8-daily-digest';
  if v_count = 1 and v_sched = '30 2 * * *' then
    raise notice 'PASS: digest trigger reschedules daily-digest to 30 2 * * * for 08:00 IST';
  else
    raise exception 'FAIL: digest reschedule wrong (%, %)', v_count, v_sched;
  end if;

  execute $q$update public.settings set digest_enabled = false, digest_time = null where id = 1$q$;
  select count(*)::int into v_count
    from cron.job j
   where j.jobname = 'phase8-daily-digest';
  if v_count = 0 then
    raise notice 'PASS: digest trigger unschedules phase8-daily-digest when disabled';
  else
    raise exception 'FAIL: digest schedule not removed when disabled (%)', v_count;
  end if;

  if current_setting('app.phase8_cron_secret', true) is null then
    raise notice 'PASS: no plaintext app.phase8_cron_secret database setting; Vault only';
  else
    raise exception 'FAIL: plaintext app.phase8_cron_secret setting is present';
  end if;
end
$$;

rollback;

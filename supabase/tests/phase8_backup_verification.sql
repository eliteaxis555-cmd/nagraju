-- ============================================================================
-- Phase 8 digest and backup verification snippets - migration 023 scope
-- (JOB-07, JOB-09, PRIV-06, SEC-03, SEC-04, T-8-37..T-8-41)
--
-- NOT A MIGRATION. Run this file manually in Supabase Dashboard -> SQL Editor
-- AFTER pasting 023_phase8_digest_backup.sql. Never add it to the paste
-- order.
--
-- Everything runs inside one BEGIN ... ROLLBACK transaction; the final
-- ROLLBACK discards the transaction so the run leaves no synthetic rows
-- behind. All fixture values are synthetic (fixed synthetic UUIDs
-- 00000000-0000-4000-8000-0000000087xx, synthetic summaries/timestamps and
-- synthetic identifiers). Every insert/update/delete and assertion runs
-- inside DO blocks (dynamic EXECUTE for fixture writes) so the file contains
-- no bare DDL/DML lines outside DO blocks and stays rollback-only.
--
-- Coverage: 023 private weekly backup bucket and SECURITY DEFINER pinned
-- search_path service_role-only functions (no cron rows, no provider cost or
-- margin); phase8_digest_summary IST day boundaries for inbound calls,
-- tickets created, hot-band leads, planned visits and SLA-gated missed_due
-- with counts-only keys and no PII; phase8_build_backup_export exact table
-- keys, explicit columns, calls without transcript key/value, exclusions of
-- profiles/settings/auth/webhook payloads/tool requests/notifications/
-- job_runs, deterministic ordering and repeated-call equality;
-- phase8_record_job_run accepts exactly the 13 known job ids (no
-- manual-export id), rejects bad input and stores only allowlisted detail;
-- phase8_record_digest_delivery dedupes one notification per IST day via
-- dedupe_key daily_digest:<day>, upserts status/sent/PII-free counts body
-- and validates inputs.
--
-- Expected output: PASS notices for every proof and a final rollback with no
-- synthetic rows left behind.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Catalog, bucket, function security, no-cron and no-provider-cost checks
-- ----------------------------------------------------------------------------
do $$
declare
  v_count int;
  v_sig text;
  v_def text;
begin
  if pg_catalog.to_regclass('storage.buckets') is null then
    raise notice 'PASS: 023 private backup bucket check skipped (storage.buckets unavailable)';
  else
    execute $q$
      select count(*) from storage.buckets
       where id = 'phase8-weekly-backups'
         and name = 'phase8-weekly-backups'
         and public = false
    $q$ into v_count;
    if v_count = 1 then
      raise notice 'PASS: phase8-weekly-backups private bucket exists (public false)';
    else
      raise exception 'FAIL: phase8-weekly-backups private bucket missing or public (%)', v_count;
    end if;
  end if;

  foreach v_sig in array array[
    'public.phase8_digest_summary(date)',
    'public.phase8_build_backup_export(timestamp with time zone)',
    'public.phase8_record_job_run(text, timestamp with time zone, boolean, jsonb)',
    'public.phase8_record_digest_delivery(date, text, boolean, jsonb)'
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

    select pg_catalog.pg_get_functiondef(v_sig::regprocedure) into v_def;
    if v_def ilike '%provider_cost%' or v_def ilike '%provider_margin%' then
      raise exception 'FAIL: % references provider cost or margin', v_sig;
    end if;
  end loop;
  raise notice 'PASS: no 023 function references provider cost or margin';

  if pg_catalog.to_regclass('cron.job') is null then
    raise notice 'PASS: no 023 pg_cron schedule rows (cron.job unavailable)';
  else
    execute $q$select count(*) from cron.job
      where command ilike '%phase8_digest_summary%'
         or command ilike '%phase8_build_backup_export%'
         or command ilike '%phase8_record_digest_delivery%'
         or command ilike '%phase8_record_job_run%'$q$
      into v_count;
    if v_count = 0 then
      raise notice 'PASS: no cron.job rows call 023 digest/backup functions';
    else
      raise exception 'FAIL: unexpected 023 cron.job rows (%)', v_count;
    end if;
  end if;

  select count(*)::int into v_count
    from information_schema.columns
   where table_schema = 'public'
     and table_name in (
       'contacts', 'calls', 'tickets', 'followups', 'wallet_entries',
       'job_runs', 'notifications'
     )
     and (column_name ilike '%provider%' or column_name ilike '%margin%');
  if v_count = 0 then
    raise notice 'PASS: no provider cost or margin columns exist on exported/job tables';
  else
    raise exception 'FAIL: provider cost or margin column found (%)', v_count;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 2. Digest summary IST day boundaries and SLA gate behavior
-- ----------------------------------------------------------------------------
do $$
declare
  v_day date := '2099-01-15'::date;
  v_start timestamptz := '2099-01-14T18:30:00Z'::timestamptz;
  v_end timestamptz := '2099-01-15T18:30:00Z'::timestamptz;
  v_res jsonb;
  v_count int;
begin
  execute $q$insert into public.settings (id, scoring) values (1, '{}'::jsonb)
    on conflict (id) do nothing$q$;
  execute $q$update public.settings
    set sla_hours = '{"estimate_request": 4}'::jsonb
    where id = 1$q$;

  execute $q$delete from public.contacts
    where id in (
      '00000000-0000-4000-8000-000000008701',
      '00000000-0000-4000-8000-000000008702',
      '00000000-0000-4000-8000-000000008703'
    )$q$;
  execute $q$delete from public.calls
    where id in (
      '00000000-0000-4000-8000-000000008711',
      '00000000-0000-4000-8000-000000008712',
      '00000000-0000-4000-8000-000000008713',
      '00000000-0000-4000-8000-000000008714',
      '00000000-0000-4000-8000-000000008715'
    )$q$;
  execute $q$delete from public.tickets
    where id in (
      '00000000-0000-4000-8000-000000008721',
      '00000000-0000-4000-8000-000000008722',
      '00000000-0000-4000-8000-000000008723',
      '00000000-0000-4000-8000-000000008724',
      '00000000-0000-4000-8000-000000008725'
    )$q$;

  execute $q$insert into public.contacts
      (id, phone_e164, name, band, last_call_at, created_at)
    values
      ('00000000-0000-4000-8000-000000008701', '+9199999998701',
       'Synthetic Digest Hot', 'hot'::public.score_band, $1, $1),
      ('00000000-0000-4000-8000-000000008702', '+9199999998702',
       'Synthetic Digest Hot End', 'hot'::public.score_band, $2, $2),
      ('00000000-0000-4000-8000-000000008703', '+9199999998703',
       'Synthetic Digest Warm', 'warm'::public.score_band, $1, $1)$q$
    using v_start, v_end;

  execute $q$insert into public.calls
      (id, direction, started_at, visit_planned, transcript, summary)
    values
      ('00000000-0000-4000-8000-000000008711', 'inbound', $1, true,
       '{"text":"synthetic digest transcript marker 87"}'::jsonb, 'synthetic digest call start'),
      ('00000000-0000-4000-8000-000000008712', 'inbound', $2 - interval '1 second', false,
       null, 'synthetic digest call before end'),
      ('00000000-0000-4000-8000-000000008713', 'inbound', $2, false,
       null, 'synthetic digest call at end'),
      ('00000000-0000-4000-8000-000000008714', 'inbound', $1 - interval '1 second', true,
       null, 'synthetic digest call before start'),
      ('00000000-0000-4000-8000-000000008715', 'outbound', $1, true,
       null, 'synthetic digest outbound planned')$q$
    using v_start, v_end;

  execute $q$insert into public.tickets
      (id, contact_id, type, status, summary, created_at, due_at)
    values
      ('00000000-0000-4000-8000-000000008721', '00000000-0000-4000-8000-000000008701',
       'estimate_request', 'open', 'synthetic digest ticket open start', $1,
       $2 - interval '1 hour'),
      ('00000000-0000-4000-8000-000000008722', '00000000-0000-4000-8000-000000008701',
       'other', 'resolved', 'synthetic digest ticket resolved', $2 - interval '1 minute',
       $2 - interval '1 hour'),
      ('00000000-0000-4000-8000-000000008723', null,
       'other', 'closed', 'synthetic digest ticket closed', $2,
       $2 - interval '1 hour'),
      ('00000000-0000-4000-8000-000000008724', null,
       'other', 'in_progress', 'synthetic digest ticket due at end', $2 + interval '1 hour',
       $2),
      ('00000000-0000-4000-8000-000000008725', null,
       'other', 'waiting_customer', 'synthetic digest ticket due before end', $2 + interval '1 hour',
       $2 - interval '1 minute')$q$
    using v_start, v_end;

  v_res := public.phase8_digest_summary(v_day);
  if (v_res ->> 'day') = '2099-01-15'
     and (v_res ->> 'calls')::int = 2
     and (v_res ->> 'requests')::int = 2
     and (v_res ->> 'hot_leads')::int = 1
     and (v_res ->> 'planned_visits')::int = 2
     and (v_res ->> 'missed_due')::int = 2
     and (v_res ->> 'sla_gate_open')::boolean is true then
    raise notice 'PASS: digest summary counts IST day boundaries with SLA gate open';
  else
    raise exception 'FAIL: digest summary gate-open counts wrong (%)', v_res;
  end if;

  select count(*)::int into v_count
    from jsonb_object_keys(v_res) as k
   where k not in (
     'day', 'calls', 'requests', 'hot_leads', 'planned_visits',
     'missed_due', 'sla_gate_open'
   );
  if v_count = 0
     and (select count(*) from jsonb_object_keys(v_res)) = 7
     and not (v_res ? 'name')
     and not (v_res ? 'phone')
     and not (v_res ? 'phone_e164')
     and not (v_res ? 'transcript')
     and not (v_res ? 'email')
     and not (v_res ? 'notes')
     and position('Synthetic Digest' in v_res::text) = 0
     and position('+9199999998701' in v_res::text) = 0
     and position('synthetic digest transcript' in v_res::text) = 0 then
    raise notice 'PASS: digest summary returns counts-only keys with no PII';
  else
    raise exception 'FAIL: digest summary keys or PII wrong (%)', v_res;
  end if;

  execute $q$update public.settings set sla_hours = null where id = 1$q$;
  v_res := public.phase8_digest_summary(v_day);
  if (v_res ->> 'calls')::int = 2
     and (v_res ->> 'requests')::int = 2
     and (v_res ->> 'hot_leads')::int = 1
     and (v_res ->> 'planned_visits')::int = 2
     and (v_res ->> 'missed_due')::int = 0
     and (v_res ->> 'sla_gate_open')::boolean is false then
    raise notice 'PASS: digest summary missed_due zero and gate closed when sla_hours null';
  else
    raise exception 'FAIL: digest summary gate-closed counts wrong (%)', v_res;
  end if;

  execute $q$update public.settings set sla_hours = '{"estimate_request": 0}'::jsonb where id = 1$q$;
  v_res := public.phase8_digest_summary(v_day);
  if (v_res ->> 'missed_due')::int = 0
     and (v_res ->> 'sla_gate_open')::boolean is false then
    raise notice 'PASS: digest summary missed_due zero when SLA hours are non-positive';
  else
    raise exception 'FAIL: digest summary non-positive SLA gate wrong (%)', v_res;
  end if;

  begin
    perform public.phase8_digest_summary(null);
    raise exception 'FAIL: null digest day accepted';
  exception when others then
    if sqlerrm like '%invalid_payload%' then
      raise notice 'PASS: digest summary rejects null day';
    else
      raise;
    end if;
  end;

  execute $q$update public.settings set sla_hours = null where id = 1$q$;
end
$$;

-- ----------------------------------------------------------------------------
-- 3. Backup export projection, exclusions, transcript removal and determinism
-- ----------------------------------------------------------------------------
do $$
declare
  v_now timestamptz := '2099-01-15T00:00:00Z'::timestamptz;
  v_res jsonb;
  v_res2 jsonb;
  v_text text;
  v_keys text[];
  v_table text;
  v_count int;
  v_sorted text[];
  v_actual text[];
begin
  execute $q$delete from public.contacts
    where id = '00000000-0000-4000-8000-000000008731'$q$;
  execute $q$delete from public.calls
    where id = '00000000-0000-4000-8000-000000008732'$q$;
  execute $q$delete from public.tickets
    where id = '00000000-0000-4000-8000-000000008733'$q$;
  execute $q$delete from public.followups
    where id = '00000000-0000-4000-8000-000000008734'$q$;
  execute $q$delete from public.wallet_entries
    where reference = 'synthetic-backup-ref-87'$q$;
  execute $q$delete from public.notifications
    where body = 'synthetic notification marker 87'$q$;
  execute $q$delete from public.job_runs
    where detail ->> 'synthetic_marker' = 'synthetic job run marker 87'$q$;
  execute $q$delete from public.webhook_events
    where interaction_id = 'synthetic-backup-webhook-87'$q$;
  execute $q$delete from public.tool_requests
    where interaction_id = 'synthetic-backup-tool-87'$q$;

  execute $q$insert into public.contacts
      (id, phone_e164, name, email, band, created_at)
    values
      ('00000000-0000-4000-8000-000000008731', '+9199999998731',
       'Synthetic Backup Contact', 'synthetic-backup@example.test',
       'warm'::public.score_band, $1)$q$
    using v_now;
  execute $q$insert into public.calls
      (id, interaction_id, direction, started_at, visit_planned, transcript,
       variables, summary, created_at)
    values
      ('00000000-0000-4000-8000-000000008732', 'synthetic-backup-call-87',
       'inbound', $1, true,
       '{"text":"synthetic backup transcript marker 87"}'::jsonb,
       '{"marker":"synthetic backup variables 87"}'::jsonb,
       'synthetic backup call', $1)$q$
    using v_now;
  execute $q$insert into public.tickets
      (id, contact_id, type, status, summary, details, created_at, due_at)
    values
      ('00000000-0000-4000-8000-000000008733',
       '00000000-0000-4000-8000-000000008731', 'other', 'open',
       'synthetic backup ticket', '{"marker":"synthetic backup ticket details 87"}'::jsonb,
       $1, $1 + interval '1 day')$q$
    using v_now;
  execute $q$insert into public.followups
      (id, contact_id, ticket_id, kind, requested_text, created_at, requested_due_at)
    values
      ('00000000-0000-4000-8000-000000008734',
       '00000000-0000-4000-8000-000000008731',
       '00000000-0000-4000-8000-000000008733', 'manual',
       'synthetic backup followup', $1, $1 + interval '1 day')$q$
    using v_now;
  execute $q$insert into public.wallet_entries
      (kind, amount, gst_amount, reference, note, created_at, idempotency_key)
    values
      ('adjustment', 12.34, 0, 'synthetic-backup-ref-87',
       'synthetic backup wallet', $1, 'synthetic-backup-idem-87')$q$
    using v_now;
  execute $q$insert into public.notifications
      (kind, ref_id, body, sent, delivery_status)
    values
      ('daily_digest', 'synthetic-ref-87', 'synthetic notification marker 87',
       false, 'pending')$q$;
  execute $q$insert into public.job_runs (job, started_at, ok, detail)
    values
      ('weekly-export', $1, true,
       '{"synthetic_marker":"synthetic job run marker 87"}'::jsonb)$q$
    using v_now;
  execute $q$insert into public.webhook_events
      (source, interaction_id, payload, state)
    values
      ('synthetic', 'synthetic-backup-webhook-87',
       '{"marker":"synthetic webhook payload marker 87"}'::jsonb, 'processed')$q$;
  execute $q$insert into public.tool_requests
      (tool, interaction_id, request, response, args_normalised, args_digest, ok, ms)
    values
      ('create_ticket', 'synthetic-backup-tool-87',
       '{"marker":"synthetic tool request marker 87"}'::jsonb,
       '{"marker":"synthetic tool response marker 87"}'::jsonb,
       '{}'::jsonb, 'synthetic-backup-digest-87', true, 5)$q$;

  v_res := public.phase8_build_backup_export(v_now);
  v_text := v_res::text;

  if jsonb_typeof(v_res) = 'object'
     and (v_res ->> 'export_version')::int = 1
     and jsonb_typeof(v_res -> 'generated_at') = 'string'
     and jsonb_typeof(v_res -> 'tables') = 'object'
     and (v_res - 'export_version' - 'generated_at' - 'tables') = '{}'::jsonb
     and (select count(*) from jsonb_object_keys(v_res)) = 3 then
    raise notice 'PASS: backup export has export_version 1, generated_at and tables only';
  else
    raise exception 'FAIL: backup export top-level shape wrong (%)', v_res;
  end if;

  select array_agg(k order by k) into v_keys
    from jsonb_object_keys(v_res -> 'tables') as k;
  if v_keys = array['calls', 'contacts', 'followups', 'tickets', 'wallet_entries'] then
    raise notice 'PASS: backup export tables are exactly contacts/calls/tickets/followups/wallet_entries';
  else
    raise exception 'FAIL: backup export table keys wrong (%)', v_keys;
  end if;

  foreach v_table in array array[
    'contacts', 'calls', 'tickets', 'followups', 'wallet_entries'
  ] loop
    if jsonb_typeof(v_res -> 'tables' -> v_table) <> 'array' then
      raise exception 'FAIL: backup export table % is not an array', v_table;
    end if;
  end loop;

  select count(*)::int into v_count
    from jsonb_array_elements(v_res -> 'tables' -> 'contacts') e
   where e ->> 'id' = '00000000-0000-4000-8000-000000008731'
     and e ? 'created_at'
     and e ? 'phone_e164'
     and e ? 'name'
     and e ? 'band'
     and e ? 'score_history';
  if v_count = 1 then
    raise notice 'PASS: backup export contacts include explicit CALLER-03 columns and created_at';
  else
    raise exception 'FAIL: synthetic backup contact projection wrong (%)', v_count;
  end if;

  select count(*)::int into v_count
    from jsonb_array_elements(v_res -> 'tables' -> 'calls') e
   where e ->> 'id' = '00000000-0000-4000-8000-000000008732'
     and not (e ? 'transcript')
     and e ? 'variables'
     and e ? 'started_at'
     and e ? 'audio_archived_at'
     and e ? 'review_flags';
  if v_count = 1 then
    raise notice 'PASS: backup export calls include explicit columns and no transcript key';
  else
    raise exception 'FAIL: synthetic backup call projection wrong (%)', v_count;
  end if;

  select count(*)::int into v_count
    from jsonb_array_elements(v_res -> 'tables' -> 'calls') e
   where e ? 'transcript';
  if v_count = 0 and position('"transcript"' in v_text) = 0 then
    raise notice 'PASS: no calls object in backup export has a transcript key';
  else
    raise exception 'FAIL: backup export contains transcript key (%)', v_count;
  end if;
  if position('synthetic backup transcript marker 87' in v_text) = 0 then
    raise notice 'PASS: backup export contains no transcript value';
  else
    raise exception 'FAIL: backup export leaked synthetic transcript value';
  end if;

  select count(*)::int into v_count
    from jsonb_array_elements(v_res -> 'tables' -> 'tickets') e
   where e ->> 'id' = '00000000-0000-4000-8000-000000008733'
     and e ? 'sla_escalated_for_due_at'
     and e ? 'details';
  if v_count = 1 then
    raise notice 'PASS: backup export tickets include explicit columns';
  else
    raise exception 'FAIL: synthetic backup ticket projection wrong (%)', v_count;
  end if;

  select count(*)::int into v_count
    from jsonb_array_elements(v_res -> 'tables' -> 'followups') e
   where e ->> 'id' = '00000000-0000-4000-8000-000000008734'
     and e ? 'requested_due_at'
     and e ? 'result_outcome';
  if v_count = 1 then
    raise notice 'PASS: backup export followups include explicit columns';
  else
    raise exception 'FAIL: synthetic backup followup projection wrong (%)', v_count;
  end if;

  select count(*)::int into v_count
    from jsonb_array_elements(v_res -> 'tables' -> 'wallet_entries') e
   where e ->> 'reference' = 'synthetic-backup-ref-87'
     and e ? 'idempotency_key'
     and e ? 'gst_amount';
  if v_count = 1 then
    raise notice 'PASS: backup export wallet_entries include explicit columns';
  else
    raise exception 'FAIL: synthetic backup wallet projection wrong (%)', v_count;
  end if;

  if position('synthetic notification marker 87' in v_text) = 0
     and position('synthetic job run marker 87' in v_text) = 0
     and position('synthetic webhook payload marker 87' in v_text) = 0
     and position('synthetic tool request marker 87' in v_text) = 0
     and position('synthetic tool response marker 87' in v_text) = 0
     and not (v_res ? 'profiles')
     and not (v_res ? 'auth')
     and not (v_res ? 'settings')
     and not (v_res ? 'webhook_events')
     and not (v_res ? 'tool_requests')
     and not (v_res ? 'notifications')
     and not (v_res ? 'job_runs') then
    raise notice 'PASS: backup export excludes profiles/auth/settings/webhook payloads/tool requests/notifications/job_runs';
  else
    raise exception 'FAIL: backup export included excluded data or keys';
  end if;

  if position('provider_cost' in lower(v_text)) = 0
     and position('provider_margin' in lower(v_text)) = 0 then
    raise notice 'PASS: backup export contains no provider cost or margin fields';
  else
    raise exception 'FAIL: backup export contains provider cost or margin fields';
  end if;

  select array_agg(e ->> 'id' order by e ->> 'id') into v_sorted
    from jsonb_array_elements(v_res -> 'tables' -> 'calls') e;
  select array_agg(e ->> 'id' order by ord) into v_actual
    from jsonb_array_elements(v_res -> 'tables' -> 'calls')
      with ordinality as t(e, ord);
  if v_actual = v_sorted then
    raise notice 'PASS: backup export calls rows are deterministically ordered by id';
  else
    raise exception 'FAIL: backup export calls ordering not deterministic';
  end if;

  select array_agg(e ->> 'id' order by e ->> 'id') into v_sorted
    from jsonb_array_elements(v_res -> 'tables' -> 'contacts') e;
  select array_agg(e ->> 'id' order by ord) into v_actual
    from jsonb_array_elements(v_res -> 'tables' -> 'contacts')
      with ordinality as t(e, ord);
  if v_actual = v_sorted then
    raise notice 'PASS: backup export contacts rows are deterministically ordered by id';
  else
    raise exception 'FAIL: backup export contacts ordering not deterministic';
  end if;

  v_res2 := public.phase8_build_backup_export(v_now);
  if v_res = v_res2 then
    raise notice 'PASS: backup export is deterministic for the same p_now';
  else
    raise exception 'FAIL: backup export repeated call differs for same p_now';
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 4. Manual job-run recording: 13 known ids, safe detail and validation
-- ----------------------------------------------------------------------------
do $$
declare
  v_job text;
  v_res jsonb;
  v_run_id bigint;
  v_count int;
  v_detail jsonb;
  v_ok boolean;
  v_job_count int := 0;
begin
  execute $q$delete from public.job_runs
    where started_at = '2099-01-15T01:00:00Z'::timestamptz$q$;

  foreach v_job in array array[
    'keep-warm', 'dispatch-due', 'retry-events', 'reconcile',
    'lost-call-check', 'ticket-sla', 'wallet-guard', 'capacity-watch',
    'audio-archive', 'daily-maintenance', 'weekly-export', 'daily-digest',
    'heartbeat'
  ] loop
    v_res := public.phase8_record_job_run(
      v_job, '2099-01-15T01:00:00Z'::timestamptz, true, '{"trigger":"weekly"}'::jsonb
    );
    if jsonb_typeof(v_res) = 'object'
       and v_res ->> 'ok' = 'true'
       and v_res ? 'run_id'
       and (v_res ->> 'run_id')::bigint > 0 then
      v_job_count := v_job_count + 1;
    else
      raise exception 'FAIL: known job % rejected or bad response (%)', v_job, v_res;
    end if;
  end loop;
  if v_job_count = 13 then
    raise notice 'PASS: phase8_record_job_run accepts all 13 known job ids';
  else
    raise exception 'FAIL: known job count wrong (%)', v_job_count;
  end if;

  v_res := public.phase8_record_job_run(
    'weekly-export',
    '2099-01-15T01:00:00Z'::timestamptz,
    true,
    jsonb_build_object(
      'trigger', 'manual',
      'copies_kept', 4,
      'storage_copy', 'created',
      'email_copy', 'accepted',
      'name', 'Synthetic PII Name 87',
      'phone', '+919000000087',
      'raw_error', 'synthetic raw secret 87',
      'notes', 'synthetic notes 87'
    )
  );
  if v_res ->> 'ok' = 'true' then
    v_run_id := (v_res ->> 'run_id')::bigint;
    select r.detail, r.ok
      into v_detail, v_ok
      from public.job_runs r
     where r.id = v_run_id
       and r.job = 'weekly-export'
       and r.started_at = '2099-01-15T01:00:00Z'::timestamptz;
    if v_ok is true
       and v_detail = '{"trigger":"manual","copies_kept":4,"storage_copy":"created","email_copy":"accepted"}'::jsonb
       and not (v_detail ? 'name')
       and not (v_detail ? 'phone')
       and not (v_detail ? 'raw_error')
       and not (v_detail ? 'notes') then
      raise notice 'PASS: phase8_record_job_run inserts job_runs row with allowlisted detail only';
    else
      raise exception 'FAIL: job_runs detail not filtered (%)', v_detail;
    end if;
  else
    raise exception 'FAIL: manual weekly-export job run rejected (%)', v_res;
  end if;

  begin
    perform public.phase8_record_job_run(
      'manual-export', '2099-01-15T01:00:00Z'::timestamptz, true, '{}'::jsonb
    );
    raise exception 'FAIL: manual-export job id accepted';
  exception when others then
    if sqlerrm like '%invalid_payload%' then
      raise notice 'PASS: no separate manual-export job id exists (manual uses weekly-export)';
    else
      raise;
    end if;
  end;

  begin
    perform public.phase8_record_job_run(
      'unknown-job', '2099-01-15T01:00:00Z'::timestamptz, true, '{}'::jsonb
    );
    raise exception 'FAIL: unknown job id accepted';
  exception when others then
    if sqlerrm like '%invalid_payload%' then
      raise notice 'PASS: unknown job id rejected with invalid_payload';
    else
      raise;
    end if;
  end;

  begin
    perform public.phase8_record_job_run(
      'weekly-export', null, true, '{}'::jsonb
    );
    raise exception 'FAIL: null started_at accepted';
  exception when others then
    if sqlerrm like '%invalid_payload%' then
      raise notice 'PASS: null started_at rejected with invalid_payload';
    else
      raise;
    end if;
  end;

  begin
    perform public.phase8_record_job_run(
      'weekly-export', '2099-01-15T01:00:00Z'::timestamptz, null, '{}'::jsonb
    );
    raise exception 'FAIL: null ok flag accepted';
  exception when others then
    if sqlerrm like '%invalid_payload%' then
      raise notice 'PASS: null ok flag rejected with invalid_payload';
    else
      raise;
    end if;
  end;

  select count(*)::int into v_count
    from public.job_runs
   where started_at = '2099-01-15T01:00:00Z'::timestamptz;
  if v_count = 14 then
    raise notice 'PASS: only the 13 known jobs plus one filtered weekly-export run were recorded';
  else
    raise exception 'FAIL: job_runs row count wrong (%)', v_count;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 5. Digest delivery dedupe/upsert by IST day and PII-free body
-- ----------------------------------------------------------------------------
do $$
declare
  v_res jsonb;
  v_res2 jsonb;
  v_res3 jsonb;
  v_id bigint;
  v_id2 bigint;
  v_count int;
  v_kind text;
  v_ref text;
  v_body text;
  v_sent boolean;
  v_status text;
begin
  execute $q$delete from public.notifications
    where dedupe_key in ('daily_digest:2099-01-16', 'daily_digest:2099-01-17')$q$;

  v_res := public.phase8_record_digest_delivery(
    '2099-01-16'::date,
    'provider_accepted',
    true,
    jsonb_build_object(
      'day', '2099-01-16',
      'calls', 3,
      'requests', 1,
      'hot_leads', 2,
      'planned_visits', 1,
      'missed_due', 0,
      'sla_gate_open', true,
      'name', 'Synthetic Name 87',
      'phone', '+919000000087',
      'transcript', 'synthetic transcript text 87'
    )
  );
  if v_res ->> 'ok' = 'true' and v_res ? 'notification_id' then
    v_id := (v_res ->> 'notification_id')::bigint;
  else
    raise exception 'FAIL: digest delivery rejected (%)', v_res;
  end if;

  select n.kind, n.ref_id, n.body, n.sent, n.delivery_status
    into v_kind, v_ref, v_body, v_sent, v_status
    from public.notifications n
   where n.id = v_id;
  if v_kind = 'daily_digest'
     and v_ref = '2099-01-16'
     and v_sent is true
     and v_status = 'provider_accepted'
     and v_body like '%calls 3%'
     and v_body like '%requests 1%'
     and v_body like '%hot leads 2%'
     and v_body like '%planned visits 1%'
     and v_body like '%missed due 0%'
     and v_body like '%SLA gate open%'
     and position('Synthetic Name 87' in v_body) = 0
     and position('+919000000087' in v_body) = 0
     and position('synthetic transcript text 87' in v_body) = 0 then
    raise notice 'PASS: digest delivery inserts daily_digest notification with counts-only PII-free body';
  else
    raise exception 'FAIL: digest delivery notification wrong (%, %, %, %, %)', v_kind, v_ref, v_body, v_sent, v_status;
  end if;

  select count(*)::int into v_count
    from public.notifications n
   where n.dedupe_key = 'daily_digest:2099-01-16';
  if v_count = 1 then
    raise notice 'PASS: digest delivery dedupe key daily_digest:2099-01-16 is unique';
  else
    raise exception 'FAIL: digest delivery dedupe row count wrong (%)', v_count;
  end if;

  v_res2 := public.phase8_record_digest_delivery(
    '2099-01-16'::date,
    'failed',
    false,
    jsonb_build_object(
      'day', '2099-01-16',
      'calls', 5,
      'requests', 0,
      'hot_leads', 0,
      'planned_visits', 0,
      'missed_due', 2,
      'sla_gate_open', false
    )
  );
  v_id2 := (v_res2 ->> 'notification_id')::bigint;
  select count(*)::int into v_count
    from public.notifications n
   where n.dedupe_key = 'daily_digest:2099-01-16';
  select n.body, n.sent, n.delivery_status
    into v_body, v_sent, v_status
    from public.notifications n
   where n.dedupe_key = 'daily_digest:2099-01-16';
  if v_id2 = v_id
     and v_count = 1
     and v_sent is false
     and v_status = 'failed'
     and v_body like '%calls 5%'
     and v_body like '%missed due 2%'
     and v_body like '%SLA gate closed%'
     and position('calls 3' in v_body) = 0 then
    raise notice 'PASS: repeated digest delivery for same IST day updates the single row';
  else
    raise exception 'FAIL: digest delivery upsert wrong (%, %, %, %, %)', v_id2, v_count, v_body, v_sent, v_status;
  end if;

  v_res3 := public.phase8_record_digest_delivery(
    '2099-01-17'::date,
    'not_configured',
    false,
    jsonb_build_object(
      'day', '2099-01-17',
      'calls', 0,
      'requests', 0,
      'hot_leads', 0,
      'planned_visits', 0,
      'missed_due', 0,
      'sla_gate_open', false
    )
  );
  select count(*)::int into v_count
    from public.notifications n
   where n.dedupe_key in ('daily_digest:2099-01-16', 'daily_digest:2099-01-17');
  if v_res3 ->> 'ok' = 'true'
     and v_count = 2
     and exists (
       select 1 from public.notifications n
        where n.dedupe_key = 'daily_digest:2099-01-17'
          and n.delivery_status = 'not_configured'
          and n.sent is false
     ) then
    raise notice 'PASS: digest delivery keeps one row per IST day';
  else
    raise exception 'FAIL: digest delivery second day wrong (%, %)', v_res3, v_count;
  end if;

  begin
    perform public.phase8_record_digest_delivery(
      '2099-01-18'::date, 'sent', true, '{}'::jsonb
    );
    raise exception 'FAIL: invalid digest delivery status accepted';
  exception when others then
    if sqlerrm like '%invalid_payload%' then
      raise notice 'PASS: invalid digest delivery status rejected with invalid_payload';
    else
      raise;
    end if;
  end;

  begin
    perform public.phase8_record_digest_delivery(
      null, 'provider_accepted', true, '{}'::jsonb
    );
    raise exception 'FAIL: null digest delivery day accepted';
  exception when others then
    if sqlerrm like '%invalid_payload%' then
      raise notice 'PASS: null digest delivery day rejected with invalid_payload';
    else
      raise;
    end if;
  end;

  begin
    perform public.phase8_record_digest_delivery(
      '2099-01-18'::date, 'provider_accepted', true, '[]'::jsonb
    );
    raise exception 'FAIL: non-object digest summary accepted';
  exception when others then
    if sqlerrm like '%invalid_payload%' then
      raise notice 'PASS: non-object digest summary rejected with invalid_payload';
    else
      raise;
    end if;
  end;
end
$$;

rollback;

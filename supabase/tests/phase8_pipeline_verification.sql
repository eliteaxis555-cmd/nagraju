-- ============================================================================
-- Phase 8 pipeline jobs verification snippets - migration 020 scope
-- (PIPE-13, PIPE-14, PIPE-15, PRIV-04)
--
-- NOT A MIGRATION. Run this file manually in Supabase Dashboard -> SQL Editor
-- AFTER pasting 020_phase8_pipeline_jobs.sql. Never add it to the paste order.
--
-- Everything runs inside one BEGIN ... ROLLBACK transaction; the final
-- ROLLBACK discards the transaction so the run leaves no synthetic rows
-- behind. All fixture values are synthetic (fake phones +9190000008xx,
-- synthetic brands/names/summaries, fixed synthetic UUIDs
-- 00000000-0000-4000-8000-000000002xxx and synthetic interaction ids
-- phase8-verify/...). Every insert/update/assertion runs inside DO blocks
-- (dynamic EXECUTE for fixture writes) so the file contains no bare
-- DDL/DML lines outside DO blocks and stays rollback-only.
--
-- Coverage: 020 internal table phase8_missed_call_sources (columns, primary
-- key source/source_key, RLS enabled, privileges revoked from public/anon/
-- authenticated), calls_phone_started_idx on calls(phone_e164, started_at),
-- no provider cost/margin columns, no cron.job rows from 020, and all three
-- functions SECURITY DEFINER with pinned empty search_path and service_role-
-- only EXECUTE; phase8_apply_reconciled_result marker row payload
-- {"reconciled":true} with no PII, calls apply_inbound_result once, returns
-- {ok:true, processed:true}, repeat returns {ok:true, skipped:true} without a
-- second marker/call, apply failure rolls back the marker leaving zero
-- sarvam_reconcile rows and returns {ok:false, error:'apply_failed'};
-- committed marker rows are state processed only and never match retry-
-- events failed/stale candidate predicates; phase8_quote_mismatch_backfill
-- flags only calls where phase8_quoted_mismatch_reason is non-null, respects
-- the clamped limit (0 -> 1, 9999 -> 500), skips already-flagged rows and
-- outbound/blank calls; phase8_lost_call_ingest rejects bad source/non-array/
-- over-5000 rows with invalid_payload, counts invalid phone/start/source_key
-- rows, matches an existing call within +-120 seconds without overwriting
-- it, creates contacts and missed_call scheduled/manual followups with
-- source_call_id null and the constant note, records do_not_call OR blocked
-- source rows with no followup or created counts, matches inbound calls only
-- and consumes a matched call via matched_call_id so a second source key does
-- not reuse it, skips duplicate source keys on rerun
-- and within a batch, returns the exact count keys, and writes audit rows
-- containing only source and booleans with no phone/name/note and no
-- notifications PII.
--
-- Expected output: PASS notices for every proof and a final rollback with no
-- synthetic rows left behind.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Catalog and security checks before synthetic inserts
-- ----------------------------------------------------------------------------
do $$
declare
  v_count int;
  v_sig text;
  v_cols text[];
  v_keys text[];
begin
  if to_regclass('public.phase8_missed_call_sources') is not null then
    raise notice 'PASS: phase8_missed_call_sources exists';
  else
    raise exception 'FAIL: phase8_missed_call_sources missing';
  end if;

  select array_agg(a.attname::text order by a.attnum)
    into v_cols
    from pg_catalog.pg_attribute a
   where a.attrelid = 'public.phase8_missed_call_sources'::regclass
     and a.attnum > 0
     and not a.attisdropped;
  if v_cols = array['source', 'source_key', 'followup_id', 'matched_call_id', 'created_at'] then
    raise notice 'PASS: phase8_missed_call_sources has exact columns';
  else
    raise exception 'FAIL: phase8_missed_call_sources columns wrong (%)', v_cols;
  end if;

  select count(*)::int into v_count
    from pg_catalog.pg_index i
   where i.indrelid = 'public.phase8_missed_call_sources'::regclass
     and i.indisprimary
     and pg_catalog.pg_get_indexdef(i.indexrelid) ilike
       'CREATE UNIQUE INDEX % ON public.phase8_missed_call_sources USING btree (source, source_key)';
  if v_count = 1 then
    raise notice 'PASS: phase8_missed_call_sources primary key is (source, source_key)';
  else
    raise exception 'FAIL: phase8_missed_call_sources primary key wrong (%)', v_count;
  end if;

  select count(*)::int into v_count
    from pg_catalog.pg_class c
   where c.oid = 'public.phase8_missed_call_sources'::regclass
     and c.relrowsecurity = true;
  if v_count = 1 then
    raise notice 'PASS: phase8_missed_call_sources has RLS enabled';
  else
    raise exception 'FAIL: phase8_missed_call_sources RLS not enabled';
  end if;

  if not has_table_privilege('anon', 'public.phase8_missed_call_sources', 'SELECT')
     and not has_table_privilege('authenticated', 'public.phase8_missed_call_sources', 'SELECT')
     and not has_table_privilege('anon', 'public.phase8_missed_call_sources', 'INSERT')
     and not has_table_privilege('authenticated', 'public.phase8_missed_call_sources', 'INSERT') then
    raise notice 'PASS: phase8_missed_call_sources privileges revoked from public/anon/authenticated';
  else
    raise exception 'FAIL: phase8_missed_call_sources still granted to a PostgREST role';
  end if;

  select count(*)::int into v_count
    from pg_catalog.pg_indexes
   where schemaname = 'public'
     and tablename = 'calls'
     and indexname = 'calls_phone_started_idx'
     and indexdef ilike '%(phone_e164, started_at)%';
  if v_count = 1 then
    raise notice 'PASS: calls_phone_started_idx on calls(phone_e164, started_at) exists';
  else
    raise exception 'FAIL: calls_phone_started_idx missing or wrong columns';
  end if;

  foreach v_sig in array array[
    'public.phase8_apply_reconciled_result(text,jsonb)',
    'public.phase8_quote_mismatch_backfill(integer,integer)',
    'public.phase8_lost_call_ingest(text,jsonb)'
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

  select count(*)::int into v_count
    from information_schema.columns
   where table_schema = 'public'
     and table_name = 'phase8_missed_call_sources'
     and (column_name ilike '%provider%' or column_name ilike '%margin%' or column_name ilike '%cost%');
  if v_count = 0 then
    raise notice 'PASS: no provider cost or margin columns on phase8_missed_call_sources';
  else
    raise exception 'FAIL: provider cost or margin column found (%)', v_count;
  end if;

  if to_regclass('cron.job') is null then
    raise notice 'PASS: no pipeline cron.job rows created (cron.job unavailable)';
  else
    execute $q$select count(*) from cron.job where command ilike '%phase8_lost_call_ingest%' or command ilike '%phase8_apply_reconciled_result%' or command ilike '%phase8_quote_mismatch_backfill%'$q$
      into v_count;
    if v_count = 0 then
      raise notice 'PASS: no pipeline cron.job rows created by 020';
    else
      raise exception 'FAIL: unexpected pipeline cron.job rows (%)', v_count;
    end if;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 2. phase8_apply_reconciled_result: marker, apply, idempotency, rollback
-- ----------------------------------------------------------------------------
do $$
declare
  v_result jsonb;
  v_res jsonb;
  v_count int;
  v_marker public.webhook_events%rowtype;
begin
  execute $q$insert into public.settings (id, scoring) values (1, '{}'::jsonb) on conflict (id) do nothing$q$;

  v_result := jsonb_build_object(
    'interaction_id', 'phase8-verify/reconcile-ok-1',
    'app_id', 'synthetic-app-p8',
    'started_at', '2099-01-02T04:00:00Z',
    'ended_at', '2099-01-02T04:01:00Z',
    'duration_sec', 60,
    'phone_e164', '+919000000861',
    'withheld', false,
    'variables', '{}'::jsonb,
    'ticket_plan', jsonb_build_object('action', 'none'),
    'callback', jsonb_build_object('requested', false),
    'score_plan', jsonb_build_object('computed', false),
    'wallet_plan', '{}'::jsonb,
    'review_flags', '[]'::jsonb
  );

  v_res := public.phase8_apply_reconciled_result('phase8-verify/reconcile-ok-1', v_result);
  if v_res = jsonb_build_object('ok', true, 'processed', true) then
    raise notice 'PASS: phase8_apply_reconciled_result returns ok processed on first apply';
  else
    raise exception 'FAIL: first apply returned %', v_res;
  end if;

  select * into v_marker
    from public.webhook_events we
   where we.source = 'sarvam_reconcile'
     and we.interaction_id = 'phase8-verify/reconcile-ok-1';
  if v_marker.id is not null
     and v_marker.state = 'processed'
     and v_marker.signature_ok = true
     and v_marker.payload = jsonb_build_object('reconciled', true) then
    raise notice 'PASS: reconcile marker is processed with minimal non-PII payload';
  else
    raise exception 'FAIL: reconcile marker wrong (%, %, %)', v_marker.state, v_marker.signature_ok, v_marker.payload;
  end if;

  select count(*)::int into v_count
    from public.calls c
   where c.interaction_id = 'phase8-verify/reconcile-ok-1';
  if v_count = 1 then
    raise notice 'PASS: phase8_apply_reconciled_result called apply_inbound_result once';
  else
    raise exception 'FAIL: applied call count wrong (%)', v_count;
  end if;

  v_res := public.phase8_apply_reconciled_result('phase8-verify/reconcile-ok-1', v_result);
  if v_res = jsonb_build_object('ok', true, 'skipped', true) then
    raise notice 'PASS: repeat apply returns ok skipped';
  else
    raise exception 'FAIL: repeat apply returned %', v_res;
  end if;

  select count(*)::int into v_count
    from public.webhook_events we
   where we.source = 'sarvam_reconcile'
     and we.interaction_id = 'phase8-verify/reconcile-ok-1';
  if v_count = 1 then
    raise notice 'PASS: repeat apply created no duplicate marker';
  else
    raise exception 'FAIL: duplicate marker count %', v_count;
  end if;

  -- Failure path: invalid started_at raises inside apply_inbound_result; the
  -- marker insert must roll back so zero sarvam_reconcile rows remain.
  v_result := jsonb_build_object(
    'interaction_id', 'phase8-verify/reconcile-fail-1',
    'app_id', 'synthetic-app-p8',
    'started_at', 'not-a-timestamp',
    'phone_e164', '+919000000862',
    'withheld', false,
    'variables', '{}'::jsonb,
    'ticket_plan', jsonb_build_object('action', 'none'),
    'callback', jsonb_build_object('requested', false),
    'score_plan', jsonb_build_object('computed', false),
    'wallet_plan', '{}'::jsonb,
    'review_flags', '[]'::jsonb
  );
  v_res := public.phase8_apply_reconciled_result('phase8-verify/reconcile-fail-1', v_result);
  if v_res = jsonb_build_object('ok', false, 'error', 'apply_failed') then
    raise notice 'PASS: failed apply returns fixed apply_failed';
  else
    raise exception 'FAIL: failed apply returned %', v_res;
  end if;

  select count(*)::int into v_count
    from public.webhook_events we
   where we.source = 'sarvam_reconcile'
     and we.interaction_id = 'phase8-verify/reconcile-fail-1';
  if v_count = 0 then
    raise notice 'PASS: failed apply rolled back its marker insert (zero sarvam_reconcile rows)';
  else
    raise exception 'FAIL: failed apply left % marker rows', v_count;
  end if;

  -- Committed marker rows are processed only and never match the retry-events
  -- failed/stale-received candidate predicates.
  select count(*)::int into v_count
    from public.webhook_events we
   where we.source = 'sarvam_reconcile'
     and we.interaction_id = 'phase8-verify/reconcile-ok-1'
     and (
       we.state = 'failed'
       or (
         we.state = 'received'
         and we.received_at is not null
         and we.received_at < pg_catalog.now() - interval '120 seconds'
       )
       or coalesce(we.tries, 0) >= 5
       or we.state <> 'processed'
     );
  if v_count = 0 then
    raise notice 'PASS: committed reconcile markers are processed only and not retry-events candidates';
  else
    raise exception 'FAIL: reconcile marker would be a retry-events candidate (%)', v_count;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 3. phase8_quote_mismatch_backfill: reason helper, limit clamp, no re-flag
-- ----------------------------------------------------------------------------
do $$
declare
  v_res jsonb;
  v_flags text[];
  v_state text;
  v_count int;
begin
  execute $q$insert into public.catalog_items
    (category, brand, series, price, price_unit, needs_confirmation, active)
    values ('wires', 'SynthP8Brand', 'SynthP8Series', 123.45, 'per metre', false, true)$q$;

  execute $q$insert into public.calls
    (id, interaction_id, direction, purpose, phone_e164, started_at, duration_sec,
     intent, outcome, quoted_items, review_flags, review_state)
    values
    ('00000000-0000-4000-8000-000000002001', 'phase8-verify/quote-a1', 'inbound', 'inbound',
     '+919000000863', now() - interval '4 minutes', 60, 'price_enquiry', 'info_given',
     'SynthP8Brand ₹999.00', '{}'::text[], 'none'),
    ('00000000-0000-4000-8000-000000002002', 'phase8-verify/quote-a2', 'inbound', 'inbound',
     '+919000000863', now() - interval '3 minutes', 60, 'price_enquiry', 'info_given',
     'SynthP8Brand ₹999.00', '{}'::text[], 'none'),
    ('00000000-0000-4000-8000-000000002003', 'phase8-verify/quote-b', 'inbound', 'inbound',
     '+919000000863', now() - interval '5 minutes', 60, 'price_enquiry', 'info_given',
     'SynthP8Brand ₹123.45', '{}'::text[], 'none'),
    ('00000000-0000-4000-8000-000000002004', 'phase8-verify/quote-c', 'inbound', 'inbound',
     '+919000000863', now() - interval '1 minute', 60, 'price_enquiry', 'info_given',
     'SynthP8Brand ₹999.00', array['quoted_mismatch'], 'none'),
    ('00000000-0000-4000-8000-000000002005', 'phase8-verify/quote-d', 'outbound', 'callback',
     '+919000000863', now() - interval '1 minute', 60, 'price_enquiry', 'info_given',
     'SynthP8Brand ₹999.00', '{}'::text[], 'none'),
    ('00000000-0000-4000-8000-000000002006', 'phase8-verify/quote-e', 'inbound', 'inbound',
     '+919000000863', now() - interval '1 minute', 60, 'branch_info', 'info_given',
     '   ', '{}'::text[], 'none')$q$;

  -- Reason helper determinism: mismatch amount is flagged, published amount is null.
  if public.phase8_quoted_mismatch_reason('SynthP8Brand ₹999.00') = 'quoted_amount_not_published'
     and public.phase8_quoted_mismatch_reason('SynthP8Brand ₹123.45') is null then
    raise notice 'PASS: phase8_quoted_mismatch_reason recomputes deterministic mismatch reasons';
  else
    raise exception 'FAIL: phase8_quoted_mismatch_reason result wrong';
  end if;

  -- p_limit 0 clamps to 1: only the newest unflagged mismatch call (A2) is scanned.
  v_res := public.phase8_quote_mismatch_backfill(0, 30);
  if (v_res ->> 'ok')::boolean = true
     and (v_res ->> 'scanned')::int = 1
     and (v_res ->> 'flagged')::int = 1 then
    raise notice 'PASS: quote backfill clamps limit to 1 and flags the newest mismatch call';
  else
    raise exception 'FAIL: quote backfill limit clamp result %', v_res;
  end if;

  select c.review_flags, c.review_state
    into v_flags, v_state
    from public.calls c
   where c.interaction_id = 'phase8-verify/quote-a2';
  if v_flags = array['quoted_mismatch'] and v_state = 'flagged' then
    raise notice 'PASS: quote backfill appended quoted_mismatch and set flagged on A2';
  else
    raise exception 'FAIL: A2 flags/state wrong (% / %)', v_flags, v_state;
  end if;

  -- p_limit 9999 clamps to 500: scans A1 and matching-price B; only A1 flagged.
  v_res := public.phase8_quote_mismatch_backfill(9999, 30);
  if (v_res ->> 'ok')::boolean = true
     and (v_res ->> 'scanned')::int = 2
     and (v_res ->> 'flagged')::int = 1 then
    raise notice 'PASS: quote backfill flags only mismatch calls using the reason helper';
  else
    raise exception 'FAIL: quote backfill second run %', v_res;
  end if;

  select c.review_flags, c.review_state
    into v_flags, v_state
    from public.calls c
   where c.interaction_id = 'phase8-verify/quote-a1';
  if v_flags = array['quoted_mismatch'] and v_state = 'flagged' then
    raise notice 'PASS: quote backfill flagged A1';
  else
    raise exception 'FAIL: A1 flags/state wrong (% / %)', v_flags, v_state;
  end if;

  select c.review_flags, c.review_state
    into v_flags, v_state
    from public.calls c
   where c.interaction_id = 'phase8-verify/quote-b';
  if v_flags = '{}'::text[] and v_state = 'none' then
    raise notice 'PASS: quote backfill left matching-price call unflagged';
  else
    raise exception 'FAIL: quote B flags/state wrong (% / %)', v_flags, v_state;
  end if;

  -- Already-flagged C stays untouched (review_state stays none, one flag only).
  select c.review_flags, c.review_state
    into v_flags, v_state
    from public.calls c
   where c.interaction_id = 'phase8-verify/quote-c';
  if v_flags = array['quoted_mismatch'] and v_state = 'none' then
    raise notice 'PASS: quote backfill did not re-flag already-flagged C';
  else
    raise exception 'FAIL: already-flagged C was modified (% / %)', v_flags, v_state;
  end if;

  -- Outbound D is never scanned/modified.
  select count(*)::int into v_count
    from public.calls c
   where c.interaction_id = 'phase8-verify/quote-d'
     and c.review_state = 'none'
     and c.review_flags = '{}'::text[];
  if v_count = 1 then
    raise notice 'PASS: quote backfill ignored outbound call D';
  else
    raise exception 'FAIL: outbound call D was modified';
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 4. phase8_lost_call_ingest: validation, correlation, idempotency, DNC,
--    audit/notification hygiene
-- ----------------------------------------------------------------------------
do $$
declare
  v_rows jsonb;
  v_res jsonb;
  v_count int;
  v_followup public.followups%rowtype;
  v_contact_id uuid;
  v_keys text[];
  v_after_keys text[];
  v_audit_after jsonb;
  v_followup_id uuid;
  v_raised boolean;
begin
  execute $q$insert into public.calls
    (id, interaction_id, direction, purpose, phone_e164, started_at, duration_sec,
     intent, outcome, summary)
    values
    ('00000000-0000-4000-8000-000000002101', 'phase8-verify/call-match-1', 'inbound',
     'inbound', '+919000000871', '2099-06-01T10:00:00Z', 60, 'branch_info',
     'info_given', 'Synthetic original summary')$q$;

  execute $q$insert into public.contacts (id, phone_e164, do_not_call)
    values ('00000000-0000-4000-8000-000000002111', '+919000000874', true)$q$;

  -- Bad source rejected.
  v_raised := false;
  begin
    perform public.phase8_lost_call_ingest('bad_source', '[]'::jsonb);
  exception when others then
    if sqlerrm like '%invalid_payload%' then
      v_raised := true;
    else
      raise;
    end if;
  end;
  if v_raised then
    raise notice 'PASS: phase8_lost_call_ingest rejects bad source with invalid_payload';
  else
    raise exception 'FAIL: bad source accepted';
  end if;

  -- Non-array rejected.
  v_raised := false;
  begin
    perform public.phase8_lost_call_ingest('vobiz_cdr', '{}'::jsonb);
  exception when others then
    if sqlerrm like '%invalid_payload%' then
      v_raised := true;
    else
      raise;
    end if;
  end;
  if v_raised then
    raise notice 'PASS: phase8_lost_call_ingest rejects non-array rows with invalid_payload';
  else
    raise exception 'FAIL: non-array rows accepted';
  end if;

  -- More than 5000 rows rejected.
  v_raised := false;
  begin
    perform public.phase8_lost_call_ingest(
      'vobiz_cdr',
      (
        select jsonb_agg(
          jsonb_build_object(
            'phone', '+919000000871',
            'started_at', '2099-06-01T10:00:00Z',
            'source_key', 'too-many-' || n
          )
        )
          from generate_series(1, 5001) as n
      )
    );
  exception when others then
    if sqlerrm like '%invalid_payload%' then
      v_raised := true;
    else
      raise;
    end if;
  end;
  if v_raised then
    raise notice 'PASS: phase8_lost_call_ingest rejects more than 5000 rows with invalid_payload';
  else
    raise exception 'FAIL: 5001 rows accepted';
  end if;

  v_rows := jsonb_build_array(
    jsonb_build_object(
      'phone', '+919000000871',
      'started_at', '2099-06-01T10:02:00Z',
      'source_key', 'phase8-verify-source-match-edge'
    ),
    jsonb_build_object(
      'phone', '+919000000871',
      'started_at', '2099-06-01T10:02:01Z',
      'source_key', 'phase8-verify-source-outside'
    ),
    jsonb_build_object(
      'phone', '+919000000872',
      'started_at', '2099-06-01T11:00:00Z',
      'source_key', 'phase8-verify-source-new'
    ),
    jsonb_build_object(
      'phone', '12345',
      'started_at', '2099-06-01T11:00:00Z',
      'source_key', 'phase8-verify-source-bad-phone'
    ),
    jsonb_build_object(
      'phone', '+919000000873',
      'started_at', 'not-a-timestamp',
      'source_key', 'phase8-verify-source-bad-start'
    ),
    jsonb_build_object(
      'phone', '+919000000873',
      'started_at', '2099-06-01T11:00:00Z',
      'source_key', '   '
    ),
    jsonb_build_object(
      'phone', '+919000000873',
      'started_at', '2099-06-01T11:00:00Z',
      'source_key', repeat('k', 201)
    ),
    jsonb_build_object(
      'phone', '+919000000874',
      'started_at', '2099-06-01T12:00:00Z',
      'source_key', 'phase8-verify-source-dnc'
    ),
    jsonb_build_object(
      'phone', '+919000000872',
      'started_at', '2099-06-01T13:00:00Z',
      'source_key', 'phase8-verify-source-new'
    )
  );

  v_res := public.phase8_lost_call_ingest('vobiz_cdr', v_rows);
  if (v_res ->> 'ok')::boolean = true
     and (v_res ->> 'rows_received')::int = 9
     and (v_res ->> 'matched_existing_calls')::int = 1
     and (v_res ->> 'missed_calls_created')::int = 2
     and (v_res ->> 'followups_created')::int = 2
     and (v_res ->> 'duplicates_skipped')::int = 1
     and (v_res ->> 'invalid_rows')::int = 4 then
    raise notice 'PASS: phase8_lost_call_ingest returns exact first-run counts';
  else
    raise exception 'FAIL: first ingest counts wrong %', v_res;
  end if;

  select array_agg(k order by k)
    into v_keys
    from jsonb_object_keys(v_res) as k;
  if v_keys = array[
    'duplicates_skipped', 'followups_created', 'invalid_rows',
    'matched_existing_calls', 'missed_calls_created', 'ok', 'rows_received'
  ] then
    raise notice 'PASS: phase8_lost_call_ingest returns exact count keys only';
  else
    raise exception 'FAIL: ingest result keys wrong %', v_keys;
  end if;

  -- The matched existing call was not overwritten.
  select count(*)::int into v_count
    from public.calls c
   where c.id = '00000000-0000-4000-8000-000000002101'
     and c.summary = 'Synthetic original summary'
     and c.outcome = 'info_given';
  if v_count = 1 then
    raise notice 'PASS: matched existing call row was not overwritten';
  else
    raise exception 'FAIL: existing call row was modified';
  end if;

  -- New contact + missed_call followup fields.
  select c.id into v_contact_id
    from public.contacts c
   where c.phone_e164 = '+919000000872';
  if v_contact_id is null then
    raise exception 'FAIL: contact for +919000000872 was not created';
  end if;

  select * into v_followup
    from public.followups f
   where f.contact_id = v_contact_id
     and f.kind = 'missed_call';
  if v_followup.id is not null
     and v_followup.status = 'scheduled'
     and v_followup.mode = 'manual'
     and v_followup.ticket_id is null
     and v_followup.phone_e164 = '+919000000872'
     and v_followup.requested_text is null
     and v_followup.due_at is null
     and v_followup.needs_review = false
     and coalesce(v_followup.attempts, 0) = 0
     and v_followup.source_call_id is null
     and v_followup.note = 'Missed call from call records' then
    raise notice 'PASS: missed_call followup created with exact schema fields and constant note';
  else
    raise exception 'FAIL: missed_call followup fields wrong (%)', row_to_json(v_followup);
  end if;
  v_followup_id := v_followup.id;

  -- do_not_call contact: source row with null followup, no followup created.
  select count(*)::int into v_count
    from public.phase8_missed_call_sources s
   where s.source = 'vobiz_cdr'
     and s.source_key = 'phase8-verify-source-dnc'
     and s.followup_id is null;
  if v_count = 1 then
    raise notice 'PASS: do_not_call contact recorded source row with null followup_id';
  else
    raise exception 'FAIL: do_not_call source row wrong (%)', v_count;
  end if;

  select count(*)::int into v_count
    from public.followups f
   where f.phone_e164 = '+919000000874'
     and f.kind = 'missed_call';
  if v_count = 0 then
    raise notice 'PASS: do_not_call contact created no followup and did not inflate created counts';
  else
    raise exception 'FAIL: do_not_call contact received a followup (%)', v_count;
  end if;

  -- Re-run rows are skipped as duplicates, including the DNC source row.
  v_res := public.phase8_lost_call_ingest(
    'vobiz_cdr',
    jsonb_build_array(
      jsonb_build_object('phone', '+919000000871', 'started_at', '2099-06-01T10:02:00Z', 'source_key', 'phase8-verify-source-match-edge'),
      jsonb_build_object('phone', '+919000000871', 'started_at', '2099-06-01T10:02:01Z', 'source_key', 'phase8-verify-source-outside'),
      jsonb_build_object('phone', '+919000000872', 'started_at', '2099-06-01T11:00:00Z', 'source_key', 'phase8-verify-source-new'),
      jsonb_build_object('phone', '+919000000874', 'started_at', '2099-06-01T12:00:00Z', 'source_key', 'phase8-verify-source-dnc')
    )
  );
  if (v_res ->> 'rows_received')::int = 4
     and (v_res ->> 'matched_existing_calls')::int = 0
     and (v_res ->> 'missed_calls_created')::int = 0
     and (v_res ->> 'followups_created')::int = 0
     and (v_res ->> 'duplicates_skipped')::int = 4
     and (v_res ->> 'invalid_rows')::int = 0 then
    raise notice 'PASS: re-run duplicate source keys are skipped without new followups';
  else
    raise exception 'FAIL: rerun counts wrong %', v_res;
  end if;

  -- Audit rows carry only source and booleans - no phone, key or name.
  select count(*)::int into v_count
    from public.audit_log a
   where a.action = 'missed_call_followup_created'
     and a.entity = 'followup'
     and a.entity_id = v_followup_id::text;
  if v_count = 1 then
    raise notice 'PASS: missed_call_followup_created audit row written once';
  else
    raise exception 'FAIL: audit row count wrong (%)', v_count;
  end if;

  select a.after
    into v_audit_after
    from public.audit_log a
   where a.action = 'missed_call_followup_created'
     and a.entity_id = v_followup_id::text;
  select array_agg(k order by k)
    into v_after_keys
    from jsonb_object_keys(v_audit_after) as k;
  if v_after_keys = array['phone_present', 'source', 'source_key_present']
     and v_audit_after ->> 'source' = 'vobiz_cdr'
     and (v_audit_after ->> 'source_key_present')::boolean = true
     and (v_audit_after ->> 'phone_present')::boolean = true
     and v_audit_after::text not like '%+9190000008%'
     and v_audit_after::text not like '%phase8-verify-source%' then
    raise notice 'PASS: audit row carries only source and booleans with no PII';
  else
    raise exception 'FAIL: audit after payload wrong %', v_audit_after;
  end if;

  -- No notification rows contain synthetic phone numbers, source keys or names.
  select count(*)::int into v_count
    from public.notifications n
   where coalesce(n.body, '') ilike '%+9190000008%'
      or coalesce(n.body, '') ilike '%phase8-verify-source%'
      or coalesce(n.ref_id, '') ilike '%phase8-verify-source%';
  if v_count = 0 then
    raise notice 'PASS: no synthetic phone/source key PII in notifications';
  else
    raise exception 'FAIL: notification PII leak rows (%)', v_count;
  end if;

  -- Source rows for created followups point at the created followup.
  select count(*)::int into v_count
    from public.phase8_missed_call_sources s
   where s.source = 'vobiz_cdr'
     and s.source_key = 'phase8-verify-source-new'
     and s.followup_id = v_followup_id;
  if v_count = 1 then
    raise notice 'PASS: source row stores created followup_id';
  else
    raise exception 'FAIL: source row followup_id wrong';
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 4b. Lost-call ingest blocked contacts, inbound-only match and consumed call
--     linkage (MD-01, LW-01)
-- ----------------------------------------------------------------------------
do $$
declare
  v_rows jsonb;
  v_res jsonb;
  v_count int;
begin
  execute $q$insert into public.contacts (id, phone_e164, do_not_call, blocked)
    values ('00000000-0000-4000-8000-000000002191', '+919000000875', false, true)$q$;
  execute $q$insert into public.calls
      (id, interaction_id, direction, purpose, phone_e164, started_at, ended_at, duration_sec)
    values
      ('00000000-0000-4000-8000-000000002192', 'phase8-verify-outbound-2192', 'outbound',
       'callback', '+919000000876', '2099-06-02T10:00:00Z', '2099-06-02T10:02:00Z', 120),
      ('00000000-0000-4000-8000-000000002193', 'phase8-verify-inbound-2193', 'inbound',
       'inbound', '+919000000877', '2099-06-02T10:00:00Z', '2099-06-02T10:02:00Z', 120)$q$;

  -- Blocked contact (do_not_call false): no followup, source row recorded.
  v_res := public.phase8_lost_call_ingest(
    'csv_upload',
    jsonb_build_array(
      jsonb_build_object(
        'phone', '+919000000875',
        'started_at', '2099-06-02T09:00:00Z',
        'source_key', 'phase8-verify-source-blocked'
      ),
      -- Outbound-only call at same phone/time must not satisfy missed inbound matching.
      jsonb_build_object(
        'phone', '+919000000876',
        'started_at', '2099-06-02T10:00:30Z',
        'source_key', 'phase8-verify-source-outbound-only'
      ),
      -- Two source keys in one batch near one inbound call: only the first matches.
      jsonb_build_object(
        'phone', '+919000000877',
        'started_at', '2099-06-02T10:00:30Z',
        'source_key', 'phase8-verify-source-consume-1'
      ),
      jsonb_build_object(
        'phone', '+919000000877',
        'started_at', '2099-06-02T10:00:40Z',
        'source_key', 'phase8-verify-source-consume-2'
      )
    )
  );
  if (v_res ->> 'ok')::boolean = true
     and (v_res ->> 'rows_received')::int = 4
     and (v_res ->> 'matched_existing_calls')::int = 1
     and (v_res ->> 'missed_calls_created')::int = 2
     and (v_res ->> 'followups_created')::int = 2
     and (v_res ->> 'duplicates_skipped')::int = 0
     and (v_res ->> 'invalid_rows')::int = 0 then
    raise notice 'PASS: blocked/outbound/one-call matching counts exact';
  else
    raise exception 'FAIL: blocked/outbound consume counts wrong (%)', v_res;
  end if;

  select count(*)::int into v_count
    from public.phase8_missed_call_sources s
   where s.source = 'csv_upload'
     and s.source_key = 'phase8-verify-source-blocked'
     and s.followup_id is null;
  if v_count = 1 then
    raise notice 'PASS: blocked contact (do_not_call false) recorded source row with null followup_id';
  else
    raise exception 'FAIL: blocked contact source row wrong (%)', v_count;
  end if;

  select count(*)::int into v_count
    from public.followups f
   where f.phone_e164 = '+919000000875';
  if v_count = 0 then
    raise notice 'PASS: blocked contact created no followup';
  else
    raise exception 'FAIL: blocked contact received a followup (%)', v_count;
  end if;

  select count(*)::int into v_count
    from public.phase8_missed_call_sources s
   where s.source_key = 'phase8-verify-source-outbound-only'
     and s.matched_call_id is null
     and s.followup_id is not null;
  if v_count = 1 then
    raise notice 'PASS: outbound call at same phone/time did not suppress missed-call followup';
  else
    raise exception 'FAIL: outbound call suppression wrong (%)', v_count;
  end if;

  select count(*)::int into v_count
    from public.phase8_missed_call_sources s
   where s.source_key = 'phase8-verify-source-consume-1'
     and s.matched_call_id = '00000000-0000-4000-8000-000000002193'
     and s.followup_id is null;
  if v_count = 1 then
    raise notice 'PASS: first source key consumes inbound call via matched_call_id';
  else
    raise exception 'FAIL: consumed call linkage wrong (%)', v_count;
  end if;

  select count(*)::int into v_count
    from public.phase8_missed_call_sources s
   where s.source_key = 'phase8-verify-source-consume-2'
     and s.matched_call_id is null
     and s.followup_id is not null;
  if v_count = 1 then
    raise notice 'PASS: second source key in same batch does not reuse consumed call and creates followup';
  else
    raise exception 'FAIL: second source key consume behavior wrong (%)', v_count;
  end if;
end
$$;

rollback;

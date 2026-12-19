-- ============================================================================
-- Phase 3 verification snippets - migrations 010-011 scope
--
-- NOT A MIGRATION. Run this file manually in Supabase Dashboard -> SQL Editor
-- AFTER pasting 010_pipeline_schema_additions.sql then
-- 011_apply_inbound_result.sql in that order. Never add it to the migration
-- paste order.
--
-- Everything runs inside one BEGIN ... ROLLBACK transaction; the final
-- ROLLBACK discards the transaction so the run leaves no synthetic rows
-- behind. All fixture values are synthetic (fake numbers +9190000000xx,
-- synthetic names/transcripts/ids). Every insert/update/delete/call runs
-- through dynamic EXECUTE inside DO blocks (or perform/assignment inside DO
-- blocks) so the file contains no bare DDL/DML lines and stays rollback-only.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Schema additions, indexes, function security/grants and masked views
-- Expected output: PASS notices for contacts.score_history, calls.review_flags,
-- one_followup_per_call_kind, calls_review_flags_gin, calls_review_state_idx,
-- apply_inbound_result SECURITY DEFINER + pinned search_path + service_role-only
-- execute, both bookkeeping helpers (prosecdef/search_path/grants + rolled-back
-- state transitions + processed-state guard), and v_contacts_masked/v_calls_masked
-- new columns + SELECT-only authenticated grants with anon denied.
-- ----------------------------------------------------------------------------
do $$
declare
  v_count int;
  v_tries int;
  v_event_id bigint;
  v_event_id2 bigint;
  v_state text;
  v_error text;
  v_processed timestamptz;
  v_viewdef text;
  v_err text;
begin
  select count(*)::int into v_count
    from information_schema.columns
   where table_schema = 'public'
     and table_name = 'contacts'
     and column_name = 'score_history'
     and data_type = 'jsonb'
     and is_nullable = 'NO';
  if v_count = 1 then
    raise notice 'PASS: contacts.score_history jsonb not null exists';
  else
    raise exception 'FAIL: contacts.score_history missing or wrong type';
  end if;

  select count(*)::int into v_count
    from information_schema.columns
   where table_schema = 'public'
     and table_name = 'calls'
     and column_name = 'review_flags'
     and data_type = 'ARRAY'
     and udt_name = '_text'
     and is_nullable = 'NO';
  if v_count = 1 then
    raise notice 'PASS: calls.review_flags text[] not null exists';
  else
    raise exception 'FAIL: calls.review_flags missing or wrong type';
  end if;

  select count(*)::int into v_count
    from pg_indexes
   where schemaname = 'public'
     and tablename = 'followups'
     and indexname = 'one_followup_per_call_kind'
     and indexdef ilike '%unique%'
     and indexdef ilike '%source_call_id%'
     and indexdef ilike '%kind%'
     and indexdef ilike '%where%';
  if v_count = 1 then
    raise notice 'PASS: one_followup_per_call_kind partial unique index exists with predicate';
  else
    raise exception 'FAIL: one_followup_per_call_kind missing or not partial unique';
  end if;

  select count(*)::int into v_count
    from pg_indexes
   where schemaname = 'public'
     and tablename = 'calls'
     and indexname = 'calls_review_flags_gin'
     and indexdef ilike '%using gin%'
     and indexdef ilike '%review_flags%';
  if v_count = 1 then
    raise notice 'PASS: calls_review_flags_gin GIN index exists';
  else
    raise exception 'FAIL: calls_review_flags_gin missing';
  end if;

  select count(*)::int into v_count
    from pg_indexes
   where schemaname = 'public'
     and tablename = 'calls'
     and indexname = 'calls_review_state_idx'
     and indexdef ilike '%review_state%';
  if v_count = 1 then
    raise notice 'PASS: calls_review_state_idx index exists';
  else
    raise exception 'FAIL: calls_review_state_idx missing';
  end if;

  select count(*)::int into v_count
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.proname = 'apply_inbound_result'
     and p.prosecdef = true
     and exists (
       select 1
         from unnest(coalesce(p.proconfig, '{}'::text[])) as cfg(x)
        where x ilike 'search_path=%'
     );
  if v_count = 1 then
    raise notice 'PASS: apply_inbound_result is SECURITY DEFINER with pinned search_path';
  else
    raise exception 'FAIL: apply_inbound_result definition/security wrong (%)', v_count;
  end if;

  if has_function_privilege('service_role', 'public.apply_inbound_result(bigint, jsonb)', 'execute')
     and not has_function_privilege('anon', 'public.apply_inbound_result(bigint, jsonb)', 'execute')
     and not has_function_privilege('authenticated', 'public.apply_inbound_result(bigint, jsonb)', 'execute') then
    raise notice 'PASS: apply_inbound_result execute granted only to service_role';
  else
    raise exception 'FAIL: apply_inbound_result execute privileges wrong';
  end if;

  select count(*)::int into v_count
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.proname in ('mark_webhook_event_failed', 'mark_webhook_event_ignored')
     and p.prosecdef = true
     and exists (
       select 1
         from unnest(coalesce(p.proconfig, '{}'::text[])) as cfg(x)
        where x ilike 'search_path=%'
     );
  if v_count = 2 then
    raise notice 'PASS: webhook bookkeeping helpers are SECURITY DEFINER with pinned search_path';
  else
    raise exception 'FAIL: bookkeeping helper definitions wrong (%)', v_count;
  end if;

  if has_function_privilege('service_role', 'public.mark_webhook_event_failed(bigint, text)', 'execute')
     and not has_function_privilege('anon', 'public.mark_webhook_event_failed(bigint, text)', 'execute')
     and not has_function_privilege('authenticated', 'public.mark_webhook_event_failed(bigint, text)', 'execute')
     and has_function_privilege('service_role', 'public.mark_webhook_event_ignored(bigint, text)', 'execute')
     and not has_function_privilege('anon', 'public.mark_webhook_event_ignored(bigint, text)', 'execute')
     and not has_function_privilege('authenticated', 'public.mark_webhook_event_ignored(bigint, text)', 'execute') then
    raise notice 'PASS: bookkeeping helpers execute granted only to service_role';
  else
    raise exception 'FAIL: bookkeeping helper execute privileges wrong';
  end if;

  execute $q$insert into public.webhook_events (source, interaction_id, payload, state)
    values ('phase3-verify', '20261218/verify-helper-1', '{}'::jsonb, 'received') returning id$q$
    into v_event_id;
  v_tries := public.mark_webhook_event_failed(v_event_id, 'synthetic failure message');
  select state, error into v_state, v_error from public.webhook_events where id = v_event_id;
  if v_tries = 1 and v_state = 'failed' and v_error = 'synthetic failure message' then
    raise notice 'PASS: mark_webhook_event_failed sets state failed, error and increments tries';
  else
    raise exception 'FAIL: mark_webhook_event_failed result wrong (tries=%, state=%, error=%)',
      v_tries, v_state, v_error;
  end if;

  execute $q$insert into public.webhook_events (source, interaction_id, payload, state)
    values ('phase3-verify', '20261218/verify-helper-2', '{}'::jsonb, 'received') returning id$q$
    into v_event_id2;
  perform public.mark_webhook_event_ignored(v_event_id2, 'synthetic ignored deployment');
  select state, error, processed_at into v_state, v_error, v_processed
    from public.webhook_events where id = v_event_id2;
  if v_state = 'ignored' and v_error = 'synthetic ignored deployment' and v_processed is not null then
    raise notice 'PASS: mark_webhook_event_ignored sets state ignored, error and processed_at';
  else
    raise exception 'FAIL: mark_webhook_event_ignored result wrong (state=%, error=%, processed_at=%)',
      v_state, v_error, v_processed;
  end if;

  -- bookkeeping helpers must never flip a processed event to failed/ignored
  execute $q$insert into public.webhook_events (source, interaction_id, payload, state, tries)
    values ('phase3-verify', '20261218/verify-helper-processed', '{}'::jsonb, 'processed', 0)
    returning id$q$
    into v_event_id;
  v_err := null;
  begin
    perform public.mark_webhook_event_failed(v_event_id, 'synthetic late failure');
  exception when others then
    v_err := sqlerrm;
  end;
  if v_err is distinct from 'webhook_event_already_processed' then
    raise exception 'FAIL: mark_webhook_event_failed processed guard wrong (err=%)', v_err;
  end if;
  v_err := null;
  begin
    perform public.mark_webhook_event_ignored(v_event_id, 'synthetic late ignore');
  exception when others then
    v_err := sqlerrm;
  end;
  if v_err is distinct from 'webhook_event_already_processed' then
    raise exception 'FAIL: mark_webhook_event_ignored processed guard wrong (err=%)', v_err;
  end if;
  select state, error, tries into v_state, v_error, v_tries
    from public.webhook_events where id = v_event_id;
  if v_state = 'processed' and v_error is null and coalesce(v_tries, 0) = 0 then
    raise notice 'PASS: bookkeeping helpers cannot change a processed webhook event';
  else
    raise exception 'FAIL: processed webhook event changed (state=%, error=%, tries=%)',
      v_state, v_error, v_tries;
  end if;

  select count(*)::int into v_count
    from information_schema.columns
   where table_schema = 'public'
     and table_name = 'v_contacts_masked'
     and column_name = 'score_history';
  if v_count = 1 then
    raise notice 'PASS: v_contacts_masked exposes score_history';
  else
    raise exception 'FAIL: v_contacts_masked missing score_history';
  end if;

  select count(*)::int into v_count
    from information_schema.columns
   where table_schema = 'public'
     and table_name = 'v_calls_masked'
     and column_name = 'review_flags';
  if v_count = 1 then
    raise notice 'PASS: v_calls_masked exposes review_flags';
  else
    raise exception 'FAIL: v_calls_masked missing review_flags';
  end if;

  select pg_get_viewdef('public.v_contacts_masked'::regclass, true) into v_viewdef;
  if v_viewdef ilike '%mask_viewer_jsonb%' and v_viewdef ilike '%score_history%'
     and v_viewdef ilike '%is_active_user%' and v_viewdef ilike '%mask_phone_e164%' then
    raise notice 'PASS: v_contacts_masked keeps is_active_user gate and viewer masking including score_history';
  else
    raise exception 'FAIL: v_contacts_masked definition lost masking/gate';
  end if;

  select pg_get_viewdef('public.v_calls_masked'::regclass, true) into v_viewdef;
  if v_viewdef ilike '%mask_viewer_jsonb%' and v_viewdef ilike '%review_flags%'
     and v_viewdef ilike '%is_active_user%' and v_viewdef ilike '%mask_phone_e164%' then
    raise notice 'PASS: v_calls_masked keeps is_active_user gate and viewer masking including review_flags';
  else
    raise exception 'FAIL: v_calls_masked definition lost masking/gate';
  end if;

  if has_table_privilege('authenticated', 'public.v_contacts_masked', 'SELECT')
     and not has_table_privilege('authenticated', 'public.v_contacts_masked', 'INSERT')
     and not has_table_privilege('authenticated', 'public.v_contacts_masked', 'UPDATE')
     and not has_table_privilege('authenticated', 'public.v_contacts_masked', 'DELETE')
     and not has_table_privilege('anon', 'public.v_contacts_masked', 'SELECT')
     and has_table_privilege('authenticated', 'public.v_calls_masked', 'SELECT')
     and not has_table_privilege('authenticated', 'public.v_calls_masked', 'INSERT')
     and not has_table_privilege('authenticated', 'public.v_calls_masked', 'UPDATE')
     and not has_table_privilege('authenticated', 'public.v_calls_masked', 'DELETE')
     and not has_table_privilege('anon', 'public.v_calls_masked', 'SELECT') then
    raise notice 'PASS: masked views grant SELECT only to authenticated (anon denied)';
  else
    raise exception 'FAIL: masked view grants wrong';
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 2. Normal inbound apply (known caller, rate/agent/versions, score, wallet)
-- Expected output: NOTICEs -
--   PASS: normal apply summary ok/created/charged/score_applied/ticket none
--   PASS: normal apply created contact with name/call_count/score/score_history/last_event_at
--   PASS: normal apply stored call with transcript/variables/agent/catalog/charge/audio_state
--   PASS: normal apply wrote exactly one usage wallet row (-10.00, gst 0)
--   PASS: normal apply created no ticket for action none
--   PASS: normal apply created no followup when callback not requested
--   PASS: normal apply marked webhook event processed with processed_at
-- ----------------------------------------------------------------------------
do $$
declare
  v_event_id bigint;
  v_summary jsonb;
  v_result jsonb;
  v_variables jsonb;
  v_agent_id uuid;
  v_contact public.contacts%rowtype;
  v_call public.calls%rowtype;
  v_wallet public.wallet_entries%rowtype;
  v_count int;
  v_event_state text;
  v_processed timestamptz;
begin
  execute $q$update public.settings
      set sla_hours = null, merge_tickets_hours = null, missed_call_task = false,
          audio_mode = 'on_demand', published_catalog_version = 9
    where id = 1$q$;
  execute $q$insert into public.rates (effective_from, client_rate_per_min, increment_sec)
    values (date '2026-01-01', 5.00, 60)$q$;
  execute $q$insert into public.agents (sarvam_app_id, name)
    values ('synthetic-app-1', 'Synthetic Agent') returning id$q$ into v_agent_id;
  execute $q$insert into public.agent_versions (agent_id, app_version, catalog_version)
    values ($1, 3, 7)$q$ using v_agent_id;

  v_variables := jsonb_build_object(
    'call_intent', 'price_enquiry',
    'call_outcome', 'info_given',
    'product_category', 'switches',
    'brand', 'Legrand',
    'series', 'Allzy',
    'quantity_text', '20 modules',
    'customer_name', 'Synthetic Ravi',
    'site_place', '',
    'site_in_vizag', 'unknown',
    'estimate_required', 'not_asked',
    'requirements_text', '',
    'visit_branch', 'none',
    'visit_time_text', '',
    'quoted_items', 'Synthetic Legrand Allzy Rs 23 per module',
    'ticket_needed', 'no',
    'ticket_type', '',
    'ticket_summary', '',
    'unanswered_question', '',
    'sentiment', 'neutral',
    'urgency', 'normal',
    'callback_requested', 'no',
    'callback_time_text', '',
    'callback_datetime', '',
    'callback_number', '',
    'do_not_call', 'no',
    'call_summary', 'Synthetic price enquiry for switches'
  );

  v_result := jsonb_build_object(
    'interaction_id', '20261218/test-normal',
    'app_id', 'synthetic-app-1',
    'app_version', 3,
    'deployment_id', 'synthetic-deployment-1',
    'phone_e164', '+919000000001',
    'withheld', false,
    'dialed_number', '+919000000000',
    'customer_name', 'Synthetic Ravi',
    'started_at', '2026-12-18T04:00:00Z',
    'ended_at', '2026-12-18T04:01:01Z',
    'duration_sec', 61.2,
    'transcript', jsonb_build_array(
      jsonb_build_object('role', 'agent', 'en_text', 'Synthetic greeting from the agent'),
      jsonb_build_object('role', 'user', 'en_text', 'Synthetic price enquiry about switches')
    ),
    'variables', v_variables,
    'raw_out_of_enum', jsonb_build_array(),
    'empty_extraction', false,
    'call_intent', 'price_enquiry',
    'call_outcome', 'info_given',
    'sentiment', 'neutral',
    'urgency', 'normal',
    'language', 'en-IN',
    'product_category', 'switches',
    'brand', 'Legrand',
    'series', 'Allzy',
    'quantity_text', '20 modules',
    'site_in_vizag', 'unknown',
    'estimate_required', 'not_asked',
    'quoted_items', 'Synthetic Legrand Allzy Rs 23 per module',
    'visit_branch', null,
    'visit_time_text', null,
    'unanswered_question', null,
    'summary', 'Synthetic price enquiry for switches',
    'transferred', false,
    'end_reason', null,
    'visit_planned', false,
    'abandoned', false,
    'spam', false,
    'do_not_call', false,
    'ticket_plan', jsonb_build_object(
      'action', 'none', 'ticket_type', null, 'priority', null,
      'summary', '', 'reason', 'no_ticket_needed'
    ),
    'callback', jsonb_build_object(
      'requested', false, 'time_text', '', 'due_at', null, 'number_e164', null
    ),
    'score_plan', jsonb_build_object(
      'computed', true,
      'score', 25,
      'band', 'cold',
      'signals', jsonb_build_array(
        jsonb_build_object('name', 'estimate_required', 'points', 20),
        jsonb_build_object('name', 'branch_info', 'points', 5)
      ),
      'breakdown', jsonb_build_object(
        'weights', jsonb_build_object('estimate_required', 20, 'branch_info', 5),
        'signals', jsonb_build_array(
          jsonb_build_object('name', 'estimate_required', 'points', 20),
          jsonb_build_object('name', 'branch_info', 'points', 5)
        ),
        'total', 25,
        'score', 25,
        'band', 'cold',
        'forced_closed_reason', null
      ),
      'reason', null
    ),
    'wallet_plan', jsonb_build_object(
      'billable', true, 'billed_minutes', 2, 'charge', 10.00,
      'skip_reason', null, 'rate_effective_from', '2026-01-01'
    ),
    'review_flags', jsonb_build_array()
  );

  execute $q$insert into public.webhook_events (source, interaction_id, payload, state)
    values ('sarvam', '20261218/test-normal', $1::jsonb, 'received') returning id$q$
    into v_event_id using v_result;

  v_summary := public.apply_inbound_result(v_event_id, v_result);

  if coalesce((v_summary->>'ok')::boolean, false)
     and coalesce((v_summary->>'call_created')::boolean, false)
     and coalesce((v_summary->>'contact_created')::boolean, false)
     and coalesce((v_summary->>'charged')::boolean, false)
     and coalesce((v_summary->>'score_applied')::boolean, false)
     and v_summary->>'ticket_action' = 'none' then
    raise notice 'PASS: normal apply summary ok/created/charged/score_applied/ticket none';
  else
    raise exception 'FAIL: normal apply summary unexpected: %', v_summary;
  end if;

  select * into v_contact from public.contacts where phone_e164 = '+919000000001';
  if v_contact.id is not null
     and v_contact.name = 'Synthetic Ravi'
     and coalesce(v_contact.do_not_call, false) = false
     and v_contact.call_count = 1
     and v_contact.last_call_at = timestamptz '2026-12-18 04:00:00+00'
     and v_contact.last_summary = 'Synthetic price enquiry for switches'
     and v_contact.score = 25
     and v_contact.band = 'cold'
     and v_contact.score_breakdown->>'total' = '25'
     and jsonb_array_length(v_contact.score_history) = 1
     and v_contact.score_history->0->>'interaction_id' = '20261218/test-normal'
     and v_contact.last_event_at = timestamptz '2026-12-18 04:01:01+00' then
    raise notice 'PASS: normal apply created contact with name/call_count/score/score_history/last_event_at';
  else
    raise exception 'FAIL: normal contact shape unexpected: name=%, call_count=%, last_call_at=%, score=%, band=%, history=%',
      v_contact.name, v_contact.call_count, v_contact.last_call_at, v_contact.score,
      v_contact.band, v_contact.score_history;
  end if;

  select * into v_call from public.calls where interaction_id = '20261218/test-normal';
  if v_call.id is not null
     and v_call.phone_e164 = '+919000000001'
     and v_call.direction = 'inbound'
     and v_call.contact_id = v_contact.id
     and v_call.transcript = v_result->'transcript'
     and v_call.variables = v_variables
     and v_call.intent = 'price_enquiry'
     and v_call.outcome = 'info_given'
     and v_call.agent_id = v_agent_id
     and v_call.agent_version = 3
     and v_call.catalog_version = 7
     and v_call.billed_minutes = 2
     and v_call.charge = 10.00
     and v_call.audio_state = 'remote'
     and v_call.review_state = 'none'
     and v_call.review_flags = '{}'::text[]
     and v_call.last_event_at = timestamptz '2026-12-18 04:01:01+00' then
    raise notice 'PASS: normal apply stored call with transcript/variables/agent/catalog/charge/audio_state';
  else
    raise exception 'FAIL: normal call shape unexpected: phone=%, contact=%, vars=%, catalog=%, charge=%, audio=%, review=%',
      v_call.phone_e164, v_call.contact_id, v_call.variables, v_call.catalog_version,
      v_call.charge, v_call.audio_state, v_call.review_state;
  end if;

  select count(*)::int into v_count from public.wallet_entries w where w.call_id = v_call.id;
  select * into v_wallet from public.wallet_entries w where w.call_id = v_call.id limit 1;
  if v_count = 1 and v_wallet.kind = 'usage' and v_wallet.amount = -10.00
     and v_wallet.gst_amount = 0 and v_wallet.note = 'per-call charge'
     and v_wallet.reference is null then
    raise notice 'PASS: normal apply wrote exactly one usage wallet row (-10.00, gst 0)';
  else
    raise exception 'FAIL: wallet row unexpected (count=%, kind=%, amount=%, gst=%, note=%)',
      v_count, v_wallet.kind, v_wallet.amount, v_wallet.gst_amount, v_wallet.note;
  end if;

  select count(*)::int into v_count from public.tickets where source_call_id = v_call.id;
  if v_count = 0 then
    raise notice 'PASS: normal apply created no ticket for action none';
  else
    raise exception 'FAIL: unexpected ticket count % for normal call', v_count;
  end if;

  select count(*)::int into v_count from public.followups where source_call_id = v_call.id;
  if v_count = 0 then
    raise notice 'PASS: normal apply created no followup when callback not requested';
  else
    raise exception 'FAIL: unexpected followup count % for normal call', v_count;
  end if;

  select state, processed_at into v_event_state, v_processed
    from public.webhook_events where id = v_event_id;
  if v_event_state = 'processed' and v_processed is not null then
    raise notice 'PASS: normal apply marked webhook event processed with processed_at';
  else
    raise exception 'FAIL: event state unexpected (%, %)', v_event_state, v_processed;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 3. Replay of the same processed event is a no-op
-- Expected output: NOTICEs -
--   PASS: replay of processed event returns already_processed
--   PASS: replay kept one call row
--   PASS: replay kept one contact row
--   PASS: replay kept exactly one wallet entry for the call
--   PASS: replay kept call_count 1 and one score_history entry
--   PASS: replay kept event state processed
-- ----------------------------------------------------------------------------
do $$
declare
  v_event_id bigint;
  v_result jsonb;
  v_summary jsonb;
  v_count int;
  v_contact public.contacts%rowtype;
  v_event_state text;
begin
  select id, payload into v_event_id, v_result
    from public.webhook_events
   where source = 'sarvam' and interaction_id = '20261218/test-normal';

  v_summary := public.apply_inbound_result(v_event_id, v_result);

  if coalesce((v_summary->>'already_processed')::boolean, false)
     and v_summary->>'event_state' = 'processed' then
    raise notice 'PASS: replay of processed event returns already_processed';
  else
    raise exception 'FAIL: replay summary unexpected: %', v_summary;
  end if;

  select count(*)::int into v_count from public.calls where interaction_id = '20261218/test-normal';
  if v_count = 1 then
    raise notice 'PASS: replay kept one call row';
  else
    raise exception 'FAIL: replay changed call count to %', v_count;
  end if;

  select count(*)::int into v_count from public.contacts where phone_e164 = '+919000000001';
  if v_count = 1 then
    raise notice 'PASS: replay kept one contact row';
  else
    raise exception 'FAIL: replay changed contact count to %', v_count;
  end if;

  select count(*)::int into v_count
    from public.wallet_entries w
    join public.calls c on c.id = w.call_id
   where c.interaction_id = '20261218/test-normal';
  if v_count = 1 then
    raise notice 'PASS: replay kept exactly one wallet entry for the call';
  else
    raise exception 'FAIL: replay changed wallet entries to %', v_count;
  end if;

  select * into v_contact from public.contacts where phone_e164 = '+919000000001';
  if v_contact.call_count = 1 and jsonb_array_length(v_contact.score_history) = 1 then
    raise notice 'PASS: replay kept call_count 1 and one score_history entry';
  else
    raise exception 'FAIL: replay changed contact counters (call_count=%, history=%)',
      v_contact.call_count, jsonb_array_length(v_contact.score_history);
  end if;

  select state into v_event_state from public.webhook_events where id = v_event_id;
  if v_event_state = 'processed' then
    raise notice 'PASS: replay kept event state processed';
  else
    raise exception 'FAIL: replay changed event state to %', v_event_state;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 4. Out-of-order / late event: no backwards contact fields, exact call_count,
--    stale score history entry without top-level score change
-- Expected output: NOTICE from the 005 monotonic trigger
--   monotonic guard: ignoring stale last_event_at ... on contacts (row kept unchanged)
-- plus NOTICEs -
--   PASS: out-of-order event score skipped as stale_event
--   PASS: out-of-order older call row stored with its own summary and event time
--   PASS: stale event recomputed call_count=2 and left newer contact fields/name unchanged
--   PASS: newer call row unchanged after stale event
--   PASS: stale score appended history entry with stale=true without changing top-level score/band
-- ----------------------------------------------------------------------------
do $$
declare
  v_event_id bigint;
  v_result jsonb;
  v_summary jsonb;
  v_contact public.contacts%rowtype;
  v_older_call public.calls%rowtype;
  v_newer_call public.calls%rowtype;
begin
  v_result := jsonb_build_object(
    'interaction_id', '20261218/test-older',
    'phone_e164', '+919000000001',
    'withheld', false,
    'customer_name', 'Synthetic Ravi',
    'started_at', '2026-12-17T04:00:00Z',
    'ended_at', '2026-12-17T04:00:30Z',
    'duration_sec', 30,
    'transcript', jsonb_build_array(jsonb_build_object('role', 'user', 'en_text', 'Synthetic older call')),
    'variables', jsonb_build_object(
      'call_intent', 'product_enquiry', 'call_outcome', 'info_given',
      'call_summary', 'OLD summary'
    ),
    'empty_extraction', false,
    'call_intent', 'product_enquiry',
    'call_outcome', 'info_given',
    'sentiment', 'neutral',
    'urgency', 'low',
    'summary', 'OLD summary',
    'transferred', false,
    'visit_planned', false,
    'abandoned', false,
    'do_not_call', false,
    'ticket_plan', jsonb_build_object(
      'action', 'none', 'ticket_type', null, 'priority', null,
      'summary', '', 'reason', 'none'
    ),
    'callback', jsonb_build_object(
      'requested', false, 'time_text', '', 'due_at', null, 'number_e164', null
    ),
    'score_plan', jsonb_build_object(
      'computed', true,
      'score', 80,
      'band', 'hot',
      'signals', jsonb_build_array(
        jsonb_build_object('name', 'purchase_visit', 'points', 50),
        jsonb_build_object('name', 'estimate_required', 'points', 20),
        jsonb_build_object('name', 'quantity_given', 'points', 10)
      ),
      'breakdown', jsonb_build_object(
        'weights', jsonb_build_object('purchase_visit', 50, 'estimate_required', 20, 'quantity_given', 10),
        'signals', jsonb_build_array(
          jsonb_build_object('name', 'purchase_visit', 'points', 50),
          jsonb_build_object('name', 'estimate_required', 'points', 20),
          jsonb_build_object('name', 'quantity_given', 'points', 10)
        ),
        'total', 80,
        'score', 80,
        'band', 'hot',
        'forced_closed_reason', null
      ),
      'reason', null
    ),
    'wallet_plan', jsonb_build_object(
      'billable', true, 'billed_minutes', 1, 'charge', null,
      'skip_reason', 'no_rate', 'rate_effective_from', null
    ),
    'review_flags', jsonb_build_array()
  );

  execute $q$insert into public.webhook_events (source, interaction_id, payload, state)
    values ('sarvam', '20261218/test-older', $1::jsonb, 'received') returning id$q$
    into v_event_id using v_result;

  v_summary := public.apply_inbound_result(v_event_id, v_result);

  if coalesce((v_summary->>'score_applied')::boolean, false) = false
     and v_summary->>'score_skipped_reason' = 'stale_event' then
    raise notice 'PASS: out-of-order event score skipped as stale_event';
  else
    raise exception 'FAIL: out-of-order summary unexpected: %', v_summary;
  end if;

  select * into v_older_call from public.calls where interaction_id = '20261218/test-older';
  if v_older_call.id is not null
     and v_older_call.contact_id = (select id from public.contacts where phone_e164 = '+919000000001')
     and v_older_call.summary = 'OLD summary'
     and v_older_call.outcome = 'info_given'
     and v_older_call.last_event_at = timestamptz '2026-12-17 04:00:30+00' then
    raise notice 'PASS: out-of-order older call row stored with its own summary and event time';
  else
    raise exception 'FAIL: older call row unexpected (summary=%, event=%)',
      v_older_call.summary, v_older_call.last_event_at;
  end if;

  select * into v_contact from public.contacts where phone_e164 = '+919000000001';
  if v_contact.call_count = 2
     and v_contact.last_call_at = timestamptz '2026-12-18 04:00:00+00'
     and v_contact.last_summary = 'Synthetic price enquiry for switches'
     and v_contact.last_event_at = timestamptz '2026-12-18 04:01:01+00'
     and v_contact.name = 'Synthetic Ravi'
     and coalesce(array_length(v_contact.aliases, 1), 0) = 0 then
    raise notice 'PASS: stale event recomputed call_count=2 and left newer contact fields/name unchanged';
  else
    raise exception 'FAIL: contact after stale event unexpected (call_count=%, last_call_at=%, summary=%, event=%, aliases=%)',
      v_contact.call_count, v_contact.last_call_at, v_contact.last_summary,
      v_contact.last_event_at, v_contact.aliases;
  end if;

  select * into v_newer_call from public.calls where interaction_id = '20261218/test-normal';
  if v_newer_call.summary = 'Synthetic price enquiry for switches'
     and v_newer_call.outcome = 'info_given'
     and v_newer_call.billed_minutes = 2
     and v_newer_call.charge = 10.00
     and v_newer_call.last_event_at = timestamptz '2026-12-18 04:01:01+00' then
    raise notice 'PASS: newer call row unchanged after stale event';
  else
    raise exception 'FAIL: newer call row moved backwards (summary=%, event=%)',
      v_newer_call.summary, v_newer_call.last_event_at;
  end if;

  select * into v_contact from public.contacts where phone_e164 = '+919000000001';
  if v_contact.score = 25
     and v_contact.band = 'cold'
     and v_contact.score_breakdown->>'total' = '25'
     and jsonb_array_length(v_contact.score_history) = 2
     and exists (
       select 1
         from jsonb_array_elements(v_contact.score_history) as e(elem)
        where e.elem->>'interaction_id' = '20261218/test-older'
          and (e.elem->>'stale')::boolean = true
          and (e.elem->>'score')::int = 80
          and e.elem->>'band' = 'hot'
     ) then
    raise notice 'PASS: stale score appended history entry with stale=true without changing top-level score/band';
  else
    raise exception 'FAIL: stale score handling wrong (score=%, band=%, history=%)',
      v_contact.score, v_contact.band, v_contact.score_history;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 5. Withheld callers: one anonymous contact per call + callback number kept
-- Expected output: NOTICEs -
--   PASS: withheld calls created two distinct anonymous contacts with NULL phone
--   PASS: withheld anonymous contacts each have call_count 1
--   PASS: withheld callback followup stored callback number and requested time
--   PASS: first withheld call created no followup
--   PASS: withheld repeat apply from another source reused contact and linked ticket/followup
-- ----------------------------------------------------------------------------
do $$
declare
  v_event_id bigint;
  v_result jsonb;
  v_summary jsonb;
  v_call1 public.calls%rowtype;
  v_call2 public.calls%rowtype;
  v_followup public.followups%rowtype;
  v_ticket public.tickets%rowtype;
  v_count int;
  v_contact_before uuid;
  v_anon_before int;
  v_anon_after int;
begin
  v_result := jsonb_build_object(
    'interaction_id', '20261218/test-withheld-1',
    'phone_e164', null,
    'withheld', true,
    'customer_name', '',
    'started_at', '2026-12-18T04:30:00Z',
    'ended_at', '2026-12-18T04:30:20Z',
    'duration_sec', 20,
    'transcript', jsonb_build_array(jsonb_build_object('role', 'user', 'en_text', 'Synthetic withheld caller one')),
    'variables', jsonb_build_object('call_intent', 'other', 'call_outcome', 'info_given'),
    'empty_extraction', false,
    'call_intent', 'other',
    'call_outcome', 'info_given',
    'sentiment', 'neutral',
    'urgency', 'normal',
    'summary', 'Synthetic withheld call one',
    'transferred', false,
    'visit_planned', false,
    'abandoned', false,
    'do_not_call', false,
    'ticket_plan', jsonb_build_object(
      'action', 'none', 'ticket_type', null, 'priority', null,
      'summary', '', 'reason', 'none'
    ),
    'callback', jsonb_build_object(
      'requested', false, 'time_text', '', 'due_at', null, 'number_e164', null
    ),
    'score_plan', jsonb_build_object('computed', false, 'reason', 'not_computed'),
    'wallet_plan', jsonb_build_object(
      'billable', false, 'billed_minutes', 0, 'charge', null,
      'skip_reason', 'no_duration', 'rate_effective_from', null
    ),
    'review_flags', jsonb_build_array()
  );
  execute $q$insert into public.webhook_events (source, interaction_id, payload, state)
    values ('sarvam', '20261218/test-withheld-1', $1::jsonb, 'received') returning id$q$
    into v_event_id using v_result;
  v_summary := public.apply_inbound_result(v_event_id, v_result);

  v_result := jsonb_build_object(
    'interaction_id', '20261218/test-withheld-2',
    'phone_e164', null,
    'withheld', true,
    'customer_name', '',
    'started_at', '2026-12-18T04:35:00Z',
    'ended_at', '2026-12-18T04:35:20Z',
    'duration_sec', 20,
    'transcript', jsonb_build_array(jsonb_build_object('role', 'user', 'en_text', 'Synthetic withheld caller two')),
    'variables', jsonb_build_object(
      'call_intent', 'callback_request', 'call_outcome', 'callback_requested',
      'callback_requested', 'yes', 'callback_time_text', 'tomorrow 5pm',
      'callback_number', '+919000000009', 'call_summary', 'Synthetic withheld callback'
    ),
    'empty_extraction', false,
    'call_intent', 'callback_request',
    'call_outcome', 'callback_requested',
    'sentiment', 'neutral',
    'urgency', 'normal',
    'summary', 'Synthetic withheld callback',
    'transferred', false,
    'visit_planned', false,
    'abandoned', false,
    'do_not_call', false,
    'ticket_plan', jsonb_build_object(
      'action', 'none', 'ticket_type', null, 'priority', null,
      'summary', '', 'reason', 'none'
    ),
    'callback', jsonb_build_object(
      'requested', true, 'time_text', 'tomorrow 5pm',
      'due_at', '2026-12-20T11:30:00Z', 'number_e164', '+919000000009'
    ),
    'score_plan', jsonb_build_object('computed', false, 'reason', 'not_computed'),
    'wallet_plan', jsonb_build_object(
      'billable', false, 'billed_minutes', 0, 'charge', null,
      'skip_reason', 'no_duration', 'rate_effective_from', null
    ),
    'review_flags', jsonb_build_array()
  );
  execute $q$insert into public.webhook_events (source, interaction_id, payload, state)
    values ('sarvam', '20261218/test-withheld-2', $1::jsonb, 'received') returning id$q$
    into v_event_id using v_result;
  v_summary := public.apply_inbound_result(v_event_id, v_result);

  select * into v_call1 from public.calls where interaction_id = '20261218/test-withheld-1';
  select * into v_call2 from public.calls where interaction_id = '20261218/test-withheld-2';
  if v_call1.contact_id is not null
     and v_call2.contact_id is not null
     and v_call1.contact_id <> v_call2.contact_id
     and v_call1.phone_e164 is null
     and v_call2.phone_e164 is null then
    raise notice 'PASS: withheld calls created two distinct anonymous contacts with NULL phone';
  else
    raise exception 'FAIL: withheld contacts wrong (call1 contact=%, call2 contact=%, phones=%,%)',
      v_call1.contact_id, v_call2.contact_id, v_call1.phone_e164, v_call2.phone_e164;
  end if;

  select count(*)::int into v_count
    from public.contacts ct
   where ct.id in (v_call1.contact_id, v_call2.contact_id)
     and ct.phone_e164 is null
     and ct.call_count = 1;
  if v_count = 2 then
    raise notice 'PASS: withheld anonymous contacts each have call_count 1';
  else
    raise exception 'FAIL: withheld anonymous contact call_count wrong (%)', v_count;
  end if;

  select count(*)::int into v_count
    from public.followups f where f.source_call_id = v_call2.id;
  select * into v_followup from public.followups f where f.source_call_id = v_call2.id limit 1;
  if v_count = 1
     and v_followup.kind = 'callback'
     and v_followup.mode = 'manual'
     and v_followup.status = 'scheduled'
     and v_followup.phone_e164 = '+919000000009'
     and v_followup.requested_text = 'tomorrow 5pm'
     and v_followup.due_at = timestamptz '2026-12-20 11:30:00+00'
     and v_followup.ticket_id is null then
    raise notice 'PASS: withheld callback followup stored callback number and requested time';
  else
    raise exception 'FAIL: withheld callback followup wrong (count=%, kind=%, phone=%, due=%)',
      v_count, v_followup.kind, v_followup.phone_e164, v_followup.due_at;
  end if;

  select count(*)::int into v_count
    from public.followups f where f.source_call_id = v_call1.id;
  if v_count = 0 then
    raise notice 'PASS: first withheld call created no followup';
  else
    raise exception 'FAIL: first withheld call unexpectedly created % followups', v_count;
  end if;

  -- Repeat apply for the same withheld interaction_id from a different
  -- webhook_events source (e.g. reconcile) must reuse the call's contact, not
  -- create an orphan anonymous contact, and link ticket/followup to it.
  v_contact_before := v_call1.contact_id;
  select count(*)::int into v_anon_before
    from public.contacts c where c.phone_e164 is null;

  v_result := jsonb_build_object(
    'interaction_id', '20261218/test-withheld-1',
    'phone_e164', null,
    'withheld', true,
    'customer_name', '',
    'started_at', '2026-12-18T04:30:00Z',
    'ended_at', '2026-12-18T04:30:20Z',
    'duration_sec', 20,
    'transcript', jsonb_build_array(jsonb_build_object('role', 'user', 'en_text', 'Synthetic withheld caller one replay')),
    'variables', jsonb_build_object(
      'call_intent', 'callback_request', 'call_outcome', 'callback_requested',
      'callback_requested', 'yes', 'callback_time_text', 'tomorrow 5pm',
      'callback_number', '+919000000009', 'call_summary', 'Synthetic withheld replay'
    ),
    'empty_extraction', false,
    'call_intent', 'callback_request',
    'call_outcome', 'callback_requested',
    'sentiment', 'neutral',
    'urgency', 'normal',
    'summary', 'Synthetic withheld replay',
    'transferred', false,
    'visit_planned', false,
    'abandoned', false,
    'do_not_call', false,
    'ticket_plan', jsonb_build_object(
      'action', 'create', 'ticket_type', 'callback', 'priority', 'normal',
      'summary', 'Synthetic withheld replay ticket', 'reason', 'callback'
    ),
    'callback', jsonb_build_object(
      'requested', true, 'time_text', 'tomorrow 5pm',
      'due_at', '2026-12-20T11:30:00Z', 'number_e164', '+919000000009'
    ),
    'score_plan', jsonb_build_object('computed', false, 'reason', 'not_computed'),
    'wallet_plan', jsonb_build_object(
      'billable', false, 'billed_minutes', 0, 'charge', null,
      'skip_reason', 'no_duration', 'rate_effective_from', null
    ),
    'review_flags', jsonb_build_array()
  );
  execute $q$insert into public.webhook_events (source, interaction_id, payload, state)
    values ('phase3-verify-withheld-replay', '20261218/test-withheld-1', $1::jsonb, 'received') returning id$q$
    into v_event_id using v_result;
  v_summary := public.apply_inbound_result(v_event_id, v_result);

  select * into v_call1
    from public.calls where interaction_id = '20261218/test-withheld-1';
  select * into v_ticket
    from public.tickets where source_call_id = v_call1.id;
  select * into v_followup
    from public.followups where source_call_id = v_call1.id;
  select count(*)::int into v_anon_after
    from public.contacts c where c.phone_e164 is null;

  if v_call1.contact_id = v_contact_before
     and v_anon_after = v_anon_before
     and (v_summary->>'contact_id')::uuid = v_contact_before
     and coalesce((v_summary->>'contact_created')::boolean, true) = false
     and (select count(*)::int from public.calls where interaction_id = '20261218/test-withheld-1') = 1
     and (select call_count from public.contacts where id = v_contact_before) = 1
     and v_ticket.id is not null
     and v_ticket.contact_id = v_contact_before
     and v_ticket.source_call_id = v_call1.id
     and v_call1.ticket_id = v_ticket.id
     and v_followup.id is not null
     and v_followup.contact_id = v_contact_before
     and v_followup.ticket_id = v_ticket.id
     and v_followup.kind = 'callback'
     and v_followup.status = 'scheduled' then
    raise notice 'PASS: withheld repeat apply from another source reused contact and linked ticket/followup';
  else
    raise exception 'FAIL: withheld repeat apply wrong (call_contact=%, before=%, anon_before=%, anon_after=%, ticket_contact=%, followup_contact=%, summary=%)',
      v_call1.contact_id, v_contact_before, v_anon_before, v_anon_after,
      v_ticket.contact_id, v_followup.contact_id, v_summary;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 6. Alias rules: spoken name fills empty only, different name appended once,
--    case-variant deduped, blank leaves name/aliases unchanged
-- Expected output: NOTICEs -
--   PASS: first alias call created contact named Synthetic Ravi
--   PASS: second alias call appended Synthetic Ramesh without overwriting
--   PASS: case-variant spoken name did not duplicate the alias
--   PASS: blank spoken name left name and aliases unchanged
-- ----------------------------------------------------------------------------
do $$
declare
  v_event_id bigint;
  v_result jsonb;
  v_summary jsonb;
  v_contact public.contacts%rowtype;
begin
  v_result := jsonb_build_object(
    'interaction_id', '20261218/test-alias-1',
    'phone_e164', '+919000000006',
    'withheld', false,
    'customer_name', 'Synthetic Ravi',
    'started_at', '2026-12-18T05:00:00Z',
    'ended_at', '2026-12-18T05:00:20Z',
    'duration_sec', 20,
    'variables', jsonb_build_object('call_intent', 'other', 'call_outcome', 'info_given'),
    'call_intent', 'other',
    'call_outcome', 'info_given',
    'sentiment', 'neutral',
    'urgency', 'low',
    'summary', 'Synthetic alias call one',
    'ticket_plan', jsonb_build_object('action', 'none', 'ticket_type', null, 'priority', null, 'summary', '', 'reason', 'none'),
    'callback', jsonb_build_object('requested', false, 'time_text', '', 'due_at', null, 'number_e164', null),
    'score_plan', jsonb_build_object('computed', false, 'reason', 'not_computed'),
    'review_flags', jsonb_build_array()
  );
  execute $q$insert into public.webhook_events (source, interaction_id, payload, state)
    values ('sarvam', '20261218/test-alias-1', $1::jsonb, 'received') returning id$q$
    into v_event_id using v_result;
  v_summary := public.apply_inbound_result(v_event_id, v_result);
  select * into v_contact from public.contacts where phone_e164 = '+919000000006';
  if v_contact.name = 'Synthetic Ravi'
     and coalesce(array_length(v_contact.aliases, 1), 0) = 0 then
    raise notice 'PASS: first alias call created contact named Synthetic Ravi';
  else
    raise exception 'FAIL: first alias call wrong (name=%, aliases=%)', v_contact.name, v_contact.aliases;
  end if;

  v_result := jsonb_build_object(
    'interaction_id', '20261218/test-alias-2',
    'phone_e164', '+919000000006',
    'withheld', false,
    'customer_name', 'Synthetic Ramesh',
    'started_at', '2026-12-18T05:05:00Z',
    'ended_at', '2026-12-18T05:05:20Z',
    'duration_sec', 20,
    'variables', jsonb_build_object('call_intent', 'other', 'call_outcome', 'info_given'),
    'call_intent', 'other',
    'call_outcome', 'info_given',
    'sentiment', 'neutral',
    'urgency', 'low',
    'summary', 'Synthetic alias call two',
    'ticket_plan', jsonb_build_object('action', 'none', 'ticket_type', null, 'priority', null, 'summary', '', 'reason', 'none'),
    'callback', jsonb_build_object('requested', false, 'time_text', '', 'due_at', null, 'number_e164', null),
    'score_plan', jsonb_build_object('computed', false, 'reason', 'not_computed'),
    'review_flags', jsonb_build_array()
  );
  execute $q$insert into public.webhook_events (source, interaction_id, payload, state)
    values ('sarvam', '20261218/test-alias-2', $1::jsonb, 'received') returning id$q$
    into v_event_id using v_result;
  v_summary := public.apply_inbound_result(v_event_id, v_result);
  select * into v_contact from public.contacts where phone_e164 = '+919000000006';
  if v_contact.name = 'Synthetic Ravi'
     and array_length(v_contact.aliases, 1) = 1
     and v_contact.aliases[1] = 'Synthetic Ramesh' then
    raise notice 'PASS: second alias call appended Synthetic Ramesh without overwriting';
  else
    raise exception 'FAIL: alias append wrong (name=%, aliases=%)', v_contact.name, v_contact.aliases;
  end if;

  v_result := jsonb_build_object(
    'interaction_id', '20261218/test-alias-3',
    'phone_e164', '+919000000006',
    'withheld', false,
    'customer_name', 'synthetic ramesh',
    'started_at', '2026-12-18T05:10:00Z',
    'ended_at', '2026-12-18T05:10:20Z',
    'duration_sec', 20,
    'variables', jsonb_build_object('call_intent', 'other', 'call_outcome', 'info_given'),
    'call_intent', 'other',
    'call_outcome', 'info_given',
    'sentiment', 'neutral',
    'urgency', 'low',
    'summary', 'Synthetic alias call three',
    'ticket_plan', jsonb_build_object('action', 'none', 'ticket_type', null, 'priority', null, 'summary', '', 'reason', 'none'),
    'callback', jsonb_build_object('requested', false, 'time_text', '', 'due_at', null, 'number_e164', null),
    'score_plan', jsonb_build_object('computed', false, 'reason', 'not_computed'),
    'review_flags', jsonb_build_array()
  );
  execute $q$insert into public.webhook_events (source, interaction_id, payload, state)
    values ('sarvam', '20261218/test-alias-3', $1::jsonb, 'received') returning id$q$
    into v_event_id using v_result;
  v_summary := public.apply_inbound_result(v_event_id, v_result);
  select * into v_contact from public.contacts where phone_e164 = '+919000000006';
  if v_contact.name = 'Synthetic Ravi'
     and array_length(v_contact.aliases, 1) = 1
     and v_contact.aliases[1] = 'Synthetic Ramesh' then
    raise notice 'PASS: case-variant spoken name did not duplicate the alias';
  else
    raise exception 'FAIL: alias dedupe wrong (name=%, aliases=%)', v_contact.name, v_contact.aliases;
  end if;

  v_result := jsonb_build_object(
    'interaction_id', '20261218/test-alias-4',
    'phone_e164', '+919000000006',
    'withheld', false,
    'customer_name', '',
    'started_at', '2026-12-18T05:15:00Z',
    'ended_at', '2026-12-18T05:15:20Z',
    'duration_sec', 20,
    'variables', jsonb_build_object('call_intent', 'other', 'call_outcome', 'info_given'),
    'call_intent', 'other',
    'call_outcome', 'info_given',
    'sentiment', 'neutral',
    'urgency', 'low',
    'summary', 'Synthetic alias call four',
    'ticket_plan', jsonb_build_object('action', 'none', 'ticket_type', null, 'priority', null, 'summary', '', 'reason', 'none'),
    'callback', jsonb_build_object('requested', false, 'time_text', '', 'due_at', null, 'number_e164', null),
    'score_plan', jsonb_build_object('computed', false, 'reason', 'not_computed'),
    'review_flags', jsonb_build_array()
  );
  execute $q$insert into public.webhook_events (source, interaction_id, payload, state)
    values ('sarvam', '20261218/test-alias-4', $1::jsonb, 'received') returning id$q$
    into v_event_id using v_result;
  v_summary := public.apply_inbound_result(v_event_id, v_result);
  select * into v_contact from public.contacts where phone_e164 = '+919000000006';
  if v_contact.name = 'Synthetic Ravi'
     and array_length(v_contact.aliases, 1) = 1
     and v_contact.aliases[1] = 'Synthetic Ramesh'
     and v_contact.call_count = 4 then
    raise notice 'PASS: blank spoken name left name and aliases unchanged';
  else
    raise exception 'FAIL: blank-name call changed contact (name=%, aliases=%, call_count=%)',
      v_contact.name, v_contact.aliases, v_contact.call_count;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 7. Tool-created ticket link: links the tool ticket and creates no duplicate
-- Expected output: NOTICEs -
--   PASS: tool-created ticket linked with action tool_linked
--   PASS: tool ticket received source_call_id and contact_id; call.ticket_id linked
--   PASS: no post_call duplicate ticket and no extra ticket_event
-- ----------------------------------------------------------------------------
do $$
declare
  v_event_id bigint;
  v_result jsonb;
  v_summary jsonb;
  v_tool_ticket_id uuid;
  v_ticket_number bigint;
  v_response jsonb;
  v_call public.calls%rowtype;
  v_ticket public.tickets%rowtype;
  v_count int;
begin
  execute $q$insert into public.tickets (type, summary, source)
    values ('complaint', 'Synthetic tool complaint', 'tool') returning id$q$
    into v_tool_ticket_id;
  select number into v_ticket_number from public.tickets where id = v_tool_ticket_id;
  v_response := jsonb_build_object(
    'ticket_id', v_tool_ticket_id::text,
    'ticket_number', v_ticket_number
  );
  execute $q$insert into public.tool_requests (tool, interaction_id, args_digest, request, response, ok)
    values ('create_ticket', '20261218/test-tool-ticket', 'synthetic-digest-tool-1',
            '{}'::jsonb, $1::jsonb, true)$q$
    using v_response;

  v_result := jsonb_build_object(
    'interaction_id', '20261218/test-tool-ticket',
    'phone_e164', '+919000000007',
    'withheld', false,
    'customer_name', 'Synthetic Tool Caller',
    'started_at', '2026-12-18T05:30:00Z',
    'ended_at', '2026-12-18T05:30:40Z',
    'duration_sec', 40,
    'variables', jsonb_build_object(
      'call_intent', 'complaint', 'call_outcome', 'ticket_created',
      'call_summary', 'Synthetic complaint needing ticket'
    ),
    'call_intent', 'complaint',
    'call_outcome', 'ticket_created',
    'sentiment', 'negative',
    'urgency', 'high',
    'summary', 'Synthetic complaint needing ticket',
    'ticket_plan', jsonb_build_object(
      'action', 'create', 'ticket_type', 'complaint', 'priority', 'high',
      'summary', 'Synthetic complaint from call', 'reason', 'complaint'
    ),
    'callback', jsonb_build_object('requested', false, 'time_text', '', 'due_at', null, 'number_e164', null),
    'score_plan', jsonb_build_object('computed', false, 'reason', 'not_computed'),
    'review_flags', jsonb_build_array('negative_sentiment', 'high_urgency', 'complaint')
  );
  execute $q$insert into public.webhook_events (source, interaction_id, payload, state)
    values ('sarvam', '20261218/test-tool-ticket', $1::jsonb, 'received') returning id$q$
    into v_event_id using v_result;
  v_summary := public.apply_inbound_result(v_event_id, v_result);

  if v_summary->>'ticket_action' = 'tool_linked'
     and v_summary->>'ticket_id' = v_tool_ticket_id::text then
    raise notice 'PASS: tool-created ticket linked with action tool_linked';
  else
    raise exception 'FAIL: tool ticket summary wrong: %', v_summary;
  end if;

  select * into v_call from public.calls where interaction_id = '20261218/test-tool-ticket';
  select * into v_ticket from public.tickets where id = v_tool_ticket_id;
  if v_call.ticket_id = v_tool_ticket_id
     and v_ticket.source_call_id = v_call.id
     and v_ticket.contact_id = v_call.contact_id
     and v_ticket.source = 'tool'
     and v_ticket.type = 'complaint'
     and v_ticket.summary = 'Synthetic tool complaint'
     and v_ticket.due_at is null then
    raise notice 'PASS: tool ticket received source_call_id and contact_id; call.ticket_id linked';
  else
    raise exception 'FAIL: tool ticket link wrong (call.ticket=%, source_call=%, contact=%, summary=%)',
      v_call.ticket_id, v_ticket.source_call_id, v_ticket.contact_id, v_ticket.summary;
  end if;

  select count(*)::int into v_count from public.tickets where source_call_id = v_call.id;
  if v_count = 1
     and (select count(*)::int from public.tickets where source_call_id = v_call.id and source = 'post_call') = 0
     and (select count(*)::int from public.ticket_events where call_id = v_call.id) = 0 then
    raise notice 'PASS: no post_call duplicate ticket and no extra ticket_event';
  else
    raise exception 'FAIL: tool link created unexpected ticket/event rows (tickets=%)', v_count;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 8. Ticket create, priority, SLA due time, repeat merge and resolved reopen
-- Expected output: NOTICEs -
--   PASS: estimate ticket created post_call with high priority, NULL due_at and estimate details
--   PASS: created ticket_event linked to the call
--   PASS: sla_hours high=4 set due_at = event_time + 4 hours
--   PASS: complaint urgent due_at = event_time + 2 hours
--   PASS: repeat call merged into open ticket (no new ticket, repeat_count 1, higher priority high, repeat_call event)
--   PASS: resolved ticket reopened within merge window (status open, resolved_at/outcome NULL, repeat_count 1, reopen event)
--   PASS: merge_tickets_hours NULL created a new post_call ticket with NULL due_at for normal priority
-- ----------------------------------------------------------------------------
do $$
declare
  v_event_id bigint;
  v_result jsonb;
  v_summary jsonb;
  v_contact_id uuid;
  v_call1 public.calls%rowtype;
  v_call2 public.calls%rowtype;
  v_call3 public.calls%rowtype;
  v_call4 public.calls%rowtype;
  v_call5 public.calls%rowtype;
  v_call6 public.calls%rowtype;
  v_ticket public.tickets%rowtype;
  v_existing_open_id uuid;
  v_existing_resolved_id uuid;
  v_now_text text;
begin
  execute $q$update public.settings set sla_hours = null, merge_tickets_hours = null where id = 1$q$;

  -- (a) estimate request with sla_hours NULL -> high priority, due_at NULL
  v_result := jsonb_build_object(
    'interaction_id', '20261218/test-ticket-1',
    'phone_e164', '+919000000008',
    'withheld', false,
    'customer_name', 'Synthetic Estimate Caller',
    'started_at', '2026-12-18T06:00:00Z',
    'ended_at', '2026-12-18T06:00:40Z',
    'duration_sec', 40,
    'variables', jsonb_build_object(
      'call_intent', 'house_construction', 'call_outcome', 'ticket_created',
      'customer_name', 'Synthetic Estimate Caller',
      'site_place', 'Synthetic Vizag Colony',
      'site_in_vizag', 'yes',
      'estimate_required', 'yes',
      'requirements_text', 'Synthetic wiring requirements',
      'call_summary', 'Synthetic estimate summary'
    ),
    'call_intent', 'house_construction',
    'call_outcome', 'ticket_created',
    'sentiment', 'neutral',
    'urgency', 'normal',
    'site_in_vizag', 'yes',
    'estimate_required', 'yes',
    'product_category', 'wires',
    'summary', 'Synthetic estimate summary',
    'ticket_plan', jsonb_build_object(
      'action', 'create', 'ticket_type', 'estimate_request', 'priority', 'high',
      'summary', 'Synthetic estimate request', 'reason', 'estimate'
    ),
    'callback', jsonb_build_object('requested', false, 'time_text', '', 'due_at', null, 'number_e164', null),
    'score_plan', jsonb_build_object('computed', false, 'reason', 'not_computed'),
    'review_flags', jsonb_build_array()
  );
  execute $q$insert into public.webhook_events (source, interaction_id, payload, state)
    values ('sarvam', '20261218/test-ticket-1', $1::jsonb, 'received') returning id$q$
    into v_event_id using v_result;
  v_summary := public.apply_inbound_result(v_event_id, v_result);

  select * into v_call1 from public.calls where interaction_id = '20261218/test-ticket-1';
  select * into v_ticket from public.tickets where source_call_id = v_call1.id;
  if v_ticket.id is not null
     and v_ticket.type = 'estimate_request'
     and v_ticket.priority = 'high'
     and v_ticket.status = 'open'
     and v_ticket.source = 'post_call'
     and v_ticket.due_at is null
     and v_ticket.details->>'customer_name' = 'Synthetic Estimate Caller'
     and v_ticket.details->>'site_place' = 'Synthetic Vizag Colony'
     and v_ticket.details->>'site_in_vizag' = 'yes'
     and v_ticket.details->>'requirements_text' = 'Synthetic wiring requirements'
     and v_ticket.details->>'estimate_required' = 'yes'
     and v_call1.ticket_id = v_ticket.id then
    raise notice 'PASS: estimate ticket created post_call with high priority, NULL due_at and estimate details';
  else
    raise exception 'FAIL: estimate ticket wrong (id=%, type=%, priority=%, due=%, details=%)',
      v_ticket.id, v_ticket.type, v_ticket.priority, v_ticket.due_at, v_ticket.details;
  end if;

  if (select count(*)::int from public.ticket_events te
       where te.ticket_id = v_ticket.id and te.call_id = v_call1.id and te.kind = 'created') = 1 then
    raise notice 'PASS: created ticket_event linked to the call';
  else
    raise exception 'FAIL: created ticket_event missing for ticket % call %', v_ticket.id, v_call1.id;
  end if;

  v_contact_id := v_call1.contact_id;

  -- (b) sla_hours high=4 -> due_at = event_time + 4 hours
  execute $q$update public.settings set sla_hours = '{"high": 4, "urgent": 2}'::jsonb where id = 1$q$;

  v_result := jsonb_build_object(
    'interaction_id', '20261218/test-ticket-2',
    'phone_e164', '+919000000008',
    'withheld', false,
    'customer_name', 'Synthetic Estimate Caller',
    'started_at', '2026-12-18T06:10:00Z',
    'ended_at', '2026-12-18T06:10:40Z',
    'duration_sec', 40,
    'variables', jsonb_build_object(
      'call_intent', 'house_construction', 'call_outcome', 'ticket_created',
      'site_place', 'Synthetic Vizag Colony', 'site_in_vizag', 'yes',
      'estimate_required', 'yes', 'requirements_text', 'Synthetic wiring requirements two',
      'call_summary', 'Synthetic second estimate'
    ),
    'call_intent', 'house_construction',
    'call_outcome', 'ticket_created',
    'sentiment', 'neutral',
    'urgency', 'normal',
    'site_in_vizag', 'yes',
    'estimate_required', 'yes',
    'summary', 'Synthetic second estimate',
    'ticket_plan', jsonb_build_object(
      'action', 'create', 'ticket_type', 'estimate_request', 'priority', 'high',
      'summary', 'Synthetic second estimate request', 'reason', 'estimate'
    ),
    'callback', jsonb_build_object('requested', false, 'time_text', '', 'due_at', null, 'number_e164', null),
    'score_plan', jsonb_build_object('computed', false, 'reason', 'not_computed'),
    'review_flags', jsonb_build_array()
  );
  execute $q$insert into public.webhook_events (source, interaction_id, payload, state)
    values ('sarvam', '20261218/test-ticket-2', $1::jsonb, 'received') returning id$q$
    into v_event_id using v_result;
  v_summary := public.apply_inbound_result(v_event_id, v_result);

  select * into v_call2 from public.calls where interaction_id = '20261218/test-ticket-2';
  select * into v_ticket from public.tickets where source_call_id = v_call2.id;
  if v_ticket.id is not null
     and v_ticket.type = 'estimate_request'
     and v_ticket.priority = 'high'
     and v_ticket.due_at = timestamptz '2026-12-18 10:10:40+00' then
    raise notice 'PASS: sla_hours high=4 set due_at = event_time + 4 hours';
  else
    raise exception 'FAIL: high SLA due_at wrong (due=%, expected 2026-12-18 10:10:40+00)', v_ticket.due_at;
  end if;

  -- (c) complaint urgent with sla_hours urgent=2 -> due_at = event_time + 2 hours
  v_result := jsonb_build_object(
    'interaction_id', '20261218/test-ticket-3',
    'phone_e164', '+919000000008',
    'withheld', false,
    'customer_name', 'Synthetic Estimate Caller',
    'started_at', '2026-12-18T07:00:00Z',
    'ended_at', '2026-12-18T07:01:00Z',
    'duration_sec', 60,
    'variables', jsonb_build_object(
      'call_intent', 'complaint', 'call_outcome', 'ticket_created',
      'call_summary', 'Synthetic urgent complaint'
    ),
    'call_intent', 'complaint',
    'call_outcome', 'ticket_created',
    'sentiment', 'negative',
    'urgency', 'high',
    'summary', 'Synthetic urgent complaint',
    'ticket_plan', jsonb_build_object(
      'action', 'create', 'ticket_type', 'complaint', 'priority', 'urgent',
      'summary', 'Synthetic urgent complaint', 'reason', 'complaint'
    ),
    'callback', jsonb_build_object('requested', false, 'time_text', '', 'due_at', null, 'number_e164', null),
    'score_plan', jsonb_build_object('computed', false, 'reason', 'not_computed'),
    'review_flags', jsonb_build_array('complaint', 'high_urgency', 'negative_sentiment')
  );
  execute $q$insert into public.webhook_events (source, interaction_id, payload, state)
    values ('sarvam', '20261218/test-ticket-3', $1::jsonb, 'received') returning id$q$
    into v_event_id using v_result;
  v_summary := public.apply_inbound_result(v_event_id, v_result);

  select * into v_call3 from public.calls where interaction_id = '20261218/test-ticket-3';
  select * into v_ticket from public.tickets where source_call_id = v_call3.id;
  if v_ticket.id is not null
     and v_ticket.type = 'complaint'
     and v_ticket.priority = 'urgent'
     and v_ticket.due_at = timestamptz '2026-12-18 09:01:00+00' then
    raise notice 'PASS: complaint urgent due_at = event_time + 2 hours';
  else
    raise exception 'FAIL: urgent complaint due_at wrong (due=%, expected 2026-12-18 09:01:00+00)', v_ticket.due_at;
  end if;

  -- (d) merge window 24h: repeat same-type open ticket gets event + repeat_count
  execute $q$update public.settings set merge_tickets_hours = 24 where id = 1$q$;
  execute $q$insert into public.tickets (contact_id, type, priority, status, summary, source, updated_at)
    values ($1, 'product_followup', 'normal', 'open', 'Synthetic existing follow-up', 'manual', now())
    returning id$q$
    into v_existing_open_id using v_contact_id;
  v_now_text := to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"');

  v_result := jsonb_build_object(
    'interaction_id', '20261218/test-ticket-4',
    'phone_e164', '+919000000008',
    'withheld', false,
    'customer_name', 'Synthetic Estimate Caller',
    'started_at', v_now_text,
    'ended_at', v_now_text,
    'duration_sec', 30,
    'variables', jsonb_build_object(
      'call_intent', 'product_enquiry', 'call_outcome', 'ticket_created',
      'call_summary', 'Synthetic repeat request'
    ),
    'call_intent', 'product_enquiry',
    'call_outcome', 'ticket_created',
    'sentiment', 'neutral',
    'urgency', 'normal',
    'summary', 'Synthetic repeat request',
    'ticket_plan', jsonb_build_object(
      'action', 'create', 'ticket_type', 'product_followup', 'priority', 'high',
      'summary', 'Synthetic repeat request', 'reason', 'followup'
    ),
    'callback', jsonb_build_object('requested', false, 'time_text', '', 'due_at', null, 'number_e164', null),
    'score_plan', jsonb_build_object('computed', false, 'reason', 'not_computed'),
    'review_flags', jsonb_build_array()
  );
  execute $q$insert into public.webhook_events (source, interaction_id, payload, state)
    values ('sarvam', '20261218/test-ticket-4', $1::jsonb, 'received') returning id$q$
    into v_event_id using v_result;
  v_summary := public.apply_inbound_result(v_event_id, v_result);

  select * into v_call4 from public.calls where interaction_id = '20261218/test-ticket-4';
  select * into v_ticket from public.tickets where id = v_existing_open_id;
  if v_summary->>'ticket_action' = 'merged'
     and v_call4.ticket_id = v_existing_open_id
     and v_ticket.repeat_count = 1
     and v_ticket.priority = 'high'
     and v_ticket.status = 'open'
     and (select count(*)::int from public.tickets where source_call_id = v_call4.id) = 0
     and (select count(*)::int from public.tickets where contact_id = v_contact_id and type = 'product_followup') = 1
     and (select count(*)::int from public.ticket_events te
           where te.ticket_id = v_existing_open_id and te.call_id = v_call4.id
             and te.kind = 'repeat_call' and te.body = 'Synthetic repeat request') = 1 then
    raise notice 'PASS: repeat call merged into open ticket (no new ticket, repeat_count 1, higher priority high, repeat_call event)';
  else
    raise exception 'FAIL: merge result wrong (action=%, call.ticket=%, repeat_count=%, priority=%, events=%)',
      v_summary->>'ticket_action', v_call4.ticket_id, v_ticket.repeat_count, v_ticket.priority,
      (select count(*)::int from public.ticket_events
        where ticket_id = v_existing_open_id and call_id = v_call4.id);
  end if;

  -- (e) reopen a resolved same-type ticket inside the same window
  execute $q$insert into public.tickets (contact_id, type, priority, status, summary, source, resolved_at, outcome, updated_at)
    values ($1, 'callback', 'normal', 'resolved', 'Synthetic resolved callback', 'manual', now(), 'no_response', now())
    returning id$q$
    into v_existing_resolved_id using v_contact_id;

  v_result := jsonb_build_object(
    'interaction_id', '20261218/test-ticket-5',
    'phone_e164', '+919000000008',
    'withheld', false,
    'customer_name', 'Synthetic Estimate Caller',
    'started_at', v_now_text,
    'ended_at', v_now_text,
    'duration_sec', 30,
    'variables', jsonb_build_object(
      'call_intent', 'callback_request', 'call_outcome', 'callback_requested',
      'call_summary', 'Synthetic callback again'
    ),
    'call_intent', 'callback_request',
    'call_outcome', 'callback_requested',
    'sentiment', 'neutral',
    'urgency', 'normal',
    'summary', 'Synthetic callback again',
    'ticket_plan', jsonb_build_object(
      'action', 'create', 'ticket_type', 'callback', 'priority', 'urgent',
      'summary', 'Synthetic callback again', 'reason', 'callback'
    ),
    'callback', jsonb_build_object('requested', false, 'time_text', '', 'due_at', null, 'number_e164', null),
    'score_plan', jsonb_build_object('computed', false, 'reason', 'not_computed'),
    'review_flags', jsonb_build_array()
  );
  execute $q$insert into public.webhook_events (source, interaction_id, payload, state)
    values ('sarvam', '20261218/test-ticket-5', $1::jsonb, 'received') returning id$q$
    into v_event_id using v_result;
  v_summary := public.apply_inbound_result(v_event_id, v_result);

  select * into v_call5 from public.calls where interaction_id = '20261218/test-ticket-5';
  select * into v_ticket from public.tickets where id = v_existing_resolved_id;
  if v_summary->>'ticket_action' = 'reopened'
     and v_call5.ticket_id = v_existing_resolved_id
     and v_ticket.status = 'open'
     and v_ticket.resolved_at is null
     and v_ticket.outcome is null
     and v_ticket.repeat_count = 1
     and v_ticket.priority = 'urgent'
     and (select count(*)::int from public.tickets where source_call_id = v_call5.id) = 0
     and (select count(*)::int from public.ticket_events te
           where te.ticket_id = v_existing_resolved_id and te.call_id = v_call5.id and te.kind = 'reopen') = 1 then
    raise notice 'PASS: resolved ticket reopened within merge window (status open, resolved_at/outcome NULL, repeat_count 1, reopen event)';
  else
    raise exception 'FAIL: reopen result wrong (action=%, status=%, resolved_at=%, outcome=%, repeat_count=%, priority=%)',
      v_summary->>'ticket_action', v_ticket.status, v_ticket.resolved_at, v_ticket.outcome,
      v_ticket.repeat_count, v_ticket.priority;
  end if;

  -- (f) merge_tickets_hours NULL: comparable call creates a new ticket; normal
  -- priority has no sla_hours entry so due_at stays NULL
  execute $q$update public.settings set merge_tickets_hours = null where id = 1$q$;

  v_result := jsonb_build_object(
    'interaction_id', '20261218/test-ticket-6',
    'phone_e164', '+919000000008',
    'withheld', false,
    'customer_name', 'Synthetic Estimate Caller',
    'started_at', v_now_text,
    'ended_at', v_now_text,
    'duration_sec', 30,
    'variables', jsonb_build_object(
      'call_intent', 'product_enquiry', 'call_outcome', 'ticket_created',
      'call_summary', 'Synthetic separate ticket'
    ),
    'call_intent', 'product_enquiry',
    'call_outcome', 'ticket_created',
    'sentiment', 'neutral',
    'urgency', 'normal',
    'summary', 'Synthetic separate ticket',
    'ticket_plan', jsonb_build_object(
      'action', 'create', 'ticket_type', 'product_followup', 'priority', 'normal',
      'summary', 'Synthetic separate ticket', 'reason', 'followup'
    ),
    'callback', jsonb_build_object('requested', false, 'time_text', '', 'due_at', null, 'number_e164', null),
    'score_plan', jsonb_build_object('computed', false, 'reason', 'not_computed'),
    'review_flags', jsonb_build_array()
  );
  execute $q$insert into public.webhook_events (source, interaction_id, payload, state)
    values ('sarvam', '20261218/test-ticket-6', $1::jsonb, 'received') returning id$q$
    into v_event_id using v_result;
  v_summary := public.apply_inbound_result(v_event_id, v_result);

  select * into v_call6 from public.calls where interaction_id = '20261218/test-ticket-6';
  select * into v_ticket from public.tickets where source_call_id = v_call6.id;
  if v_ticket.id is not null
     and v_ticket.id <> v_existing_open_id
     and v_ticket.type = 'product_followup'
     and v_ticket.source = 'post_call'
     and v_ticket.priority = 'normal'
     and v_ticket.due_at is null
     and v_call6.ticket_id = v_ticket.id
     and (select count(*)::int from public.tickets where contact_id = v_contact_id and type = 'product_followup') = 2 then
    raise notice 'PASS: merge_tickets_hours NULL created a new post_call ticket with NULL due_at for normal priority';
  else
    raise exception 'FAIL: merge-null ticket wrong (id=%, type=%, source=%, priority=%, due=%)',
      v_ticket.id, v_ticket.type, v_ticket.source, v_ticket.priority, v_ticket.due_at;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 9. Callback follow-up, supersede and do-not-call cancellation
-- Expected output: NOTICEs -
--   PASS: callback created one manual scheduled followup linked to callback ticket
--   PASS: newer callback superseded older open callback (one open callback for contact)
--   PASS: late older callback event kept the newer open callback and inserted none
--   PASS: do_not_call flagged contact, cancelled open outbound followups and suppressed new callback
-- ----------------------------------------------------------------------------
do $$
declare
  v_event_id bigint;
  v_result jsonb;
  v_summary jsonb;
  v_contact public.contacts%rowtype;
  v_call1 public.calls%rowtype;
  v_call2 public.calls%rowtype;
  v_call3 public.calls%rowtype;
  v_call_late public.calls%rowtype;
  v_ticket public.tickets%rowtype;
  v_followup public.followups%rowtype;
begin
  execute $q$update public.settings
      set sla_hours = null, merge_tickets_hours = null, missed_call_task = false,
          audio_mode = 'on_demand'
    where id = 1$q$;

  -- call 1: callback requested with explicit due_at + callback number and a callback ticket
  v_result := jsonb_build_object(
    'interaction_id', '20261218/test-callback-1',
    'phone_e164', '+919000000019',
    'withheld', false,
    'customer_name', 'Synthetic Callback Caller',
    'started_at', '2026-12-18T09:00:00Z',
    'ended_at', '2026-12-18T09:00:30Z',
    'duration_sec', 30,
    'variables', jsonb_build_object(
      'call_intent', 'callback_request', 'call_outcome', 'callback_requested',
      'callback_requested', 'yes', 'callback_time_text', 'tomorrow 5pm',
      'callback_number', '+919000000029', 'call_summary', 'Synthetic callback call'
    ),
    'call_intent', 'callback_request',
    'call_outcome', 'callback_requested',
    'sentiment', 'neutral',
    'urgency', 'normal',
    'summary', 'Synthetic callback call',
    'ticket_plan', jsonb_build_object(
      'action', 'create', 'ticket_type', 'callback', 'priority', 'normal',
      'summary', 'Synthetic callback ticket', 'reason', 'callback'
    ),
    'callback', jsonb_build_object(
      'requested', true, 'time_text', 'tomorrow 5pm',
      'due_at', '2026-12-20T11:30:00Z', 'number_e164', '+919000000029'
    ),
    'score_plan', jsonb_build_object('computed', false, 'reason', 'not_computed'),
    'review_flags', jsonb_build_array()
  );
  execute $q$insert into public.webhook_events (source, interaction_id, payload, state)
    values ('sarvam', '20261218/test-callback-1', $1::jsonb, 'received') returning id$q$
    into v_event_id using v_result;
  v_summary := public.apply_inbound_result(v_event_id, v_result);

  select * into v_call1 from public.calls where interaction_id = '20261218/test-callback-1';
  select * into v_ticket from public.tickets where source_call_id = v_call1.id;
  select * into v_followup from public.followups where source_call_id = v_call1.id;
  if v_ticket.id is not null
     and v_ticket.type = 'callback'
     and v_ticket.priority = 'normal'
     and v_ticket.source = 'post_call'
     and v_followup.id is not null
     and v_followup.kind = 'callback'
     and v_followup.mode = 'manual'
     and v_followup.status = 'scheduled'
     and v_followup.requested_text = 'tomorrow 5pm'
     and v_followup.due_at = timestamptz '2026-12-20 11:30:00+00'
     and v_followup.phone_e164 = '+919000000029'
     and v_followup.ticket_id = v_ticket.id
     and v_followup.contact_id = v_call1.contact_id
     and v_followup.attempts = 0
     and (select count(*)::int from public.followups where source_call_id = v_call1.id) = 1 then
    raise notice 'PASS: callback created one manual scheduled followup linked to callback ticket';
  else
    raise exception 'FAIL: callback followup wrong (ticket=%, kind=%, mode=%, status=%, due=%, phone=%, requested=%)',
      v_ticket.id, v_followup.kind, v_followup.mode, v_followup.status,
      v_followup.due_at, v_followup.phone_e164, v_followup.requested_text;
  end if;

  -- call 2: newer callback supersedes the older open callback; phone falls back to caller
  v_result := jsonb_build_object(
    'interaction_id', '20261218/test-callback-2',
    'phone_e164', '+919000000019',
    'withheld', false,
    'customer_name', 'Synthetic Callback Caller',
    'started_at', '2026-12-18T09:10:00Z',
    'ended_at', '2026-12-18T09:10:30Z',
    'duration_sec', 30,
    'variables', jsonb_build_object(
      'call_intent', 'callback_request', 'call_outcome', 'callback_requested',
      'callback_requested', 'yes', 'callback_time_text', 'next week Monday',
      'call_summary', 'Synthetic callback call two'
    ),
    'call_intent', 'callback_request',
    'call_outcome', 'callback_requested',
    'sentiment', 'neutral',
    'urgency', 'normal',
    'summary', 'Synthetic callback call two',
    'ticket_plan', jsonb_build_object(
      'action', 'none', 'ticket_type', null, 'priority', null,
      'summary', '', 'reason', 'none'
    ),
    'callback', jsonb_build_object(
      'requested', true, 'time_text', 'next week Monday',
      'due_at', '2026-12-21T11:30:00Z', 'number_e164', null
    ),
    'score_plan', jsonb_build_object('computed', false, 'reason', 'not_computed'),
    'review_flags', jsonb_build_array()
  );
  execute $q$insert into public.webhook_events (source, interaction_id, payload, state)
    values ('sarvam', '20261218/test-callback-2', $1::jsonb, 'received') returning id$q$
    into v_event_id using v_result;
  v_summary := public.apply_inbound_result(v_event_id, v_result);

  select * into v_call2 from public.calls where interaction_id = '20261218/test-callback-2';
  select * into v_followup from public.followups where source_call_id = v_call2.id;
  if (select count(*)::int from public.followups where source_call_id = v_call1.id and status = 'superseded') = 1
     and v_followup.id is not null
     and v_followup.status = 'scheduled'
     and v_followup.requested_text = 'next week Monday'
     and v_followup.due_at = timestamptz '2026-12-21 11:30:00+00'
     and v_followup.phone_e164 = '+919000000019'
     and v_followup.ticket_id is null
     and (select count(*)::int from public.followups f
           where f.contact_id = v_call1.contact_id and f.kind = 'callback'
             and f.status in ('scheduled','dialing','needs_review')) = 1
     and (select count(*)::int from public.followups f
           where f.contact_id = v_call1.contact_id and f.kind = 'callback') = 2 then
    raise notice 'PASS: newer callback superseded older open callback (one open callback for contact)';
  else
    raise exception 'FAIL: callback supersede wrong (old_status_count=%, new_status=%, phone=%, open_count=%)',
      (select count(*)::int from public.followups where source_call_id = v_call1.id and status = 'superseded'),
      v_followup.status, v_followup.phone_e164,
      (select count(*)::int from public.followups f
        where f.contact_id = v_call1.contact_id and f.kind = 'callback'
          and f.status in ('scheduled','dialing','needs_review'));
  end if;

  -- late out-of-order older call (started 09:05, before call 2 at 09:10): it
  -- must not supersede call 2's newer open callback and must not insert its
  -- own callback while the newer open callback exists.
  v_result := jsonb_build_object(
    'interaction_id', '20261218/test-callback-late-older',
    'phone_e164', '+919000000019',
    'withheld', false,
    'customer_name', 'Synthetic Callback Caller',
    'started_at', '2026-12-18T09:05:00Z',
    'ended_at', '2026-12-18T09:05:30Z',
    'duration_sec', 30,
    'variables', jsonb_build_object(
      'call_intent', 'callback_request', 'call_outcome', 'callback_requested',
      'callback_requested', 'yes', 'callback_time_text', 'late older request',
      'call_summary', 'Synthetic late older callback call'
    ),
    'call_intent', 'callback_request',
    'call_outcome', 'callback_requested',
    'sentiment', 'neutral',
    'urgency', 'normal',
    'summary', 'Synthetic late older callback call',
    'ticket_plan', jsonb_build_object(
      'action', 'none', 'ticket_type', null, 'priority', null,
      'summary', '', 'reason', 'none'
    ),
    'callback', jsonb_build_object(
      'requested', true, 'time_text', 'late older request',
      'due_at', '2026-12-20T10:00:00Z', 'number_e164', null
    ),
    'score_plan', jsonb_build_object('computed', false, 'reason', 'not_computed'),
    'review_flags', jsonb_build_array()
  );
  execute $q$insert into public.webhook_events (source, interaction_id, payload, state)
    values ('sarvam', '20261218/test-callback-late-older', $1::jsonb, 'received') returning id$q$
    into v_event_id using v_result;
  v_summary := public.apply_inbound_result(v_event_id, v_result);

  select * into v_call_late
    from public.calls where interaction_id = '20261218/test-callback-late-older';
  select * into v_followup
    from public.followups where source_call_id = v_call2.id;
  if v_call_late.id is not null
     and v_call_late.contact_id = v_call1.contact_id
     and coalesce((v_summary->>'callback_created')::boolean, false) = false
     and v_followup.status = 'scheduled'
     and v_followup.requested_text = 'next week Monday'
     and (select count(*)::int from public.followups f where f.source_call_id = v_call_late.id) = 0
     and (select count(*)::int from public.followups f
           where f.contact_id = v_call1.contact_id and f.kind = 'callback'
             and f.status in ('scheduled','dialing','needs_review')) = 1 then
    raise notice 'PASS: late older callback event kept the newer open callback and inserted none';
  else
    raise exception 'FAIL: late older callback handling wrong (late_call=%, callback_created=%, call2_status=%, requested=%, open_count=%, late_followups=%)',
      v_call_late.id, v_summary->>'callback_created', v_followup.status,
      v_followup.requested_text,
      (select count(*)::int from public.followups f
        where f.contact_id = v_call1.contact_id and f.kind = 'callback'
          and f.status in ('scheduled','dialing','needs_review')),
      (select count(*)::int from public.followups f where f.source_call_id = v_call_late.id);
  end if;

  -- synthetic open message follow-up for the same contact
  execute $q$insert into public.followups (contact_id, kind, status, mode, phone_e164, requested_text, note)
    values ($1, 'message', 'scheduled', 'manual', '+919000000019', 'Synthetic message task', 'synthetic open message')$q$
    using v_call1.contact_id;

  -- call 3: do_not_call suppresses new callback and cancels open outbound follow-ups
  v_result := jsonb_build_object(
    'interaction_id', '20261218/test-callback-dnc',
    'phone_e164', '+919000000019',
    'withheld', false,
    'customer_name', 'Synthetic Callback Caller',
    'started_at', '2026-12-18T09:20:00Z',
    'ended_at', '2026-12-18T09:20:30Z',
    'duration_sec', 30,
    'variables', jsonb_build_object(
      'call_intent', 'other', 'call_outcome', 'info_given',
      'do_not_call', 'yes', 'callback_requested', 'yes',
      'callback_time_text', 'do not call me back', 'call_summary', 'Synthetic do not call'
    ),
    'call_intent', 'other',
    'call_outcome', 'info_given',
    'sentiment', 'neutral',
    'urgency', 'normal',
    'summary', 'Synthetic do not call',
    'do_not_call', true,
    'ticket_plan', jsonb_build_object(
      'action', 'none', 'ticket_type', null, 'priority', null,
      'summary', '', 'reason', 'none'
    ),
    'callback', jsonb_build_object(
      'requested', true, 'time_text', 'do not call me back',
      'due_at', null, 'number_e164', null
    ),
    'score_plan', jsonb_build_object('computed', false, 'reason', 'not_computed'),
    'review_flags', jsonb_build_array()
  );
  execute $q$insert into public.webhook_events (source, interaction_id, payload, state)
    values ('sarvam', '20261218/test-callback-dnc', $1::jsonb, 'received') returning id$q$
    into v_event_id using v_result;
  v_summary := public.apply_inbound_result(v_event_id, v_result);

  select * into v_call3 from public.calls where interaction_id = '20261218/test-callback-dnc';
  select * into v_contact from public.contacts where id = v_call1.contact_id;
  if coalesce(v_contact.do_not_call, false) = true
     and (select count(*)::int from public.followups where source_call_id = v_call3.id) = 0
     and (select count(*)::int from public.followups where source_call_id = v_call2.id and status = 'cancelled') = 1
     and (select count(*)::int from public.followups
           where contact_id = v_call1.contact_id and kind = 'message' and status = 'cancelled') = 1
     and (select count(*)::int from public.followups f
           where f.contact_id = v_call1.contact_id
             and f.kind in ('callback','message','missed_call')
             and f.status in ('scheduled','dialing','needs_review')) = 0 then
    raise notice 'PASS: do_not_call flagged contact, cancelled open outbound followups and suppressed new callback';
  else
    raise exception 'FAIL: do_not_call handling wrong (flag=%, new_followups=%, callback_cancelled=%, message_cancelled=%, open=%)',
      v_contact.do_not_call,
      (select count(*)::int from public.followups where source_call_id = v_call3.id),
      (select count(*)::int from public.followups where source_call_id = v_call2.id and status = 'cancelled'),
      (select count(*)::int from public.followups
        where contact_id = v_call1.contact_id and kind = 'message' and status = 'cancelled'),
      (select count(*)::int from public.followups f
        where f.contact_id = v_call1.contact_id
          and f.kind in ('callback','message','missed_call')
          and f.status in ('scheduled','dialing','needs_review'));
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 10. Abandoned calls + missed_call_task setting (and wallet still charged)
-- Expected output: NOTICEs -
--   PASS: abandoned call with missed_call_task false created no missed_call followup
--   PASS: abandoned call still charged 1 minute (5.00) when rate exists
--   PASS: abandoned call with missed_call_task true created one manual missed_call followup
--   PASS: abandoned withheld call created no missed_call followup (phone unknown)
-- ----------------------------------------------------------------------------
do $$
declare
  v_event_id bigint;
  v_result jsonb;
  v_summary jsonb;
  v_blank_vars jsonb;
  v_call1 public.calls%rowtype;
  v_call2 public.calls%rowtype;
  v_call3 public.calls%rowtype;
  v_contact public.contacts%rowtype;
  v_followup public.followups%rowtype;
begin
  execute $q$update public.settings
      set missed_call_task = false, sla_hours = null, merge_tickets_hours = null,
          audio_mode = 'on_demand'
    where id = 1$q$;

  v_blank_vars := jsonb_build_object(
    'call_intent', '', 'call_outcome', '', 'product_category', '', 'brand', '',
    'series', '', 'quantity_text', '', 'customer_name', '', 'site_place', '',
    'site_in_vizag', '', 'estimate_required', '', 'requirements_text', '',
    'visit_branch', '', 'visit_time_text', '', 'quoted_items', '',
    'ticket_needed', '', 'ticket_type', '', 'ticket_summary', '',
    'unanswered_question', '', 'sentiment', '', 'urgency', '',
    'callback_requested', '', 'callback_time_text', '', 'callback_datetime', '',
    'callback_number', '', 'do_not_call', '', 'call_summary', ''
  );

  -- call 1: known phone, missed_call_task false -> no missed_call follow-up
  v_result := jsonb_build_object(
    'interaction_id', '20261218/test-abandoned-1',
    'phone_e164', '+919000000011',
    'withheld', false,
    'customer_name', '',
    'started_at', '2026-12-18T10:00:00Z',
    'ended_at', '2026-12-18T10:00:05Z',
    'duration_sec', 5,
    'transcript', jsonb_build_array(),
    'variables', v_blank_vars,
    'empty_extraction', true,
    'call_intent', '',
    'call_outcome', 'abandoned',
    'sentiment', '',
    'urgency', '',
    'summary', '',
    'abandoned', true,
    'spam', false,
    'do_not_call', false,
    'ticket_plan', jsonb_build_object(
      'action', 'none', 'ticket_type', null, 'priority', null,
      'summary', '', 'reason', 'silent_or_abandoned'
    ),
    'callback', jsonb_build_object('requested', false, 'time_text', '', 'due_at', null, 'number_e164', null),
    'score_plan', jsonb_build_object(
      'computed', false, 'score', null, 'band', null,
      'signals', jsonb_build_array(), 'breakdown', null, 'reason', 'empty_extraction'
    ),
    'wallet_plan', jsonb_build_object(
      'billable', true, 'billed_minutes', 1, 'charge', 5.00,
      'skip_reason', null, 'rate_effective_from', '2026-01-01'
    ),
    'review_flags', jsonb_build_array('empty_extraction')
  );
  execute $q$insert into public.webhook_events (source, interaction_id, payload, state)
    values ('sarvam', '20261218/test-abandoned-1', $1::jsonb, 'received') returning id$q$
    into v_event_id using v_result;
  v_summary := public.apply_inbound_result(v_event_id, v_result);

  select * into v_call1 from public.calls where interaction_id = '20261218/test-abandoned-1';
  if v_call1.outcome = 'abandoned'
     and v_call1.phone_e164 = '+919000000011'
     and (select count(*)::int from public.followups where source_call_id = v_call1.id) = 0 then
    raise notice 'PASS: abandoned call with missed_call_task false created no missed_call followup';
  else
    raise exception 'FAIL: abandoned call 1 wrong (outcome=%, followups=%)',
      v_call1.outcome, (select count(*)::int from public.followups where source_call_id = v_call1.id);
  end if;

  if v_call1.billed_minutes = 1
     and v_call1.charge = 5.00
     and (select count(*)::int from public.wallet_entries where call_id = v_call1.id) = 1
     and (select amount from public.wallet_entries where call_id = v_call1.id) = -5.00
     and (select gst_amount from public.wallet_entries where call_id = v_call1.id) = 0 then
    raise notice 'PASS: abandoned call still charged 1 minute (5.00) when rate exists';
  else
    raise exception 'FAIL: abandoned call wallet wrong (billed=%, charge=%)',
      v_call1.billed_minutes, v_call1.charge;
  end if;

  -- call 2: missed_call_task true + known phone -> one manual missed_call follow-up
  execute $q$update public.settings set missed_call_task = true where id = 1$q$;

  v_result := jsonb_build_object(
    'interaction_id', '20261218/test-abandoned-2',
    'phone_e164', '+919000000012',
    'withheld', false,
    'customer_name', '',
    'started_at', '2026-12-18T10:10:00Z',
    'ended_at', '2026-12-18T10:10:05Z',
    'duration_sec', 5,
    'transcript', jsonb_build_array(),
    'variables', v_blank_vars,
    'empty_extraction', true,
    'call_intent', '',
    'call_outcome', 'abandoned',
    'sentiment', '',
    'urgency', '',
    'summary', '',
    'abandoned', true,
    'spam', false,
    'do_not_call', false,
    'ticket_plan', jsonb_build_object(
      'action', 'none', 'ticket_type', null, 'priority', null,
      'summary', '', 'reason', 'silent_or_abandoned'
    ),
    'callback', jsonb_build_object('requested', false, 'time_text', '', 'due_at', null, 'number_e164', null),
    'score_plan', jsonb_build_object(
      'computed', false, 'score', null, 'band', null,
      'signals', jsonb_build_array(), 'breakdown', null, 'reason', 'empty_extraction'
    ),
    'wallet_plan', jsonb_build_object(
      'billable', true, 'billed_minutes', 1, 'charge', 5.00,
      'skip_reason', null, 'rate_effective_from', '2026-01-01'
    ),
    'review_flags', jsonb_build_array('empty_extraction')
  );
  execute $q$insert into public.webhook_events (source, interaction_id, payload, state)
    values ('sarvam', '20261218/test-abandoned-2', $1::jsonb, 'received') returning id$q$
    into v_event_id using v_result;
  v_summary := public.apply_inbound_result(v_event_id, v_result);

  select * into v_call2 from public.calls where interaction_id = '20261218/test-abandoned-2';
  select * into v_followup from public.followups where source_call_id = v_call2.id;
  if v_followup.id is not null
     and v_followup.kind = 'missed_call'
     and v_followup.mode = 'manual'
     and v_followup.status = 'scheduled'
     and v_followup.phone_e164 = '+919000000012'
     and v_followup.contact_id = v_call2.contact_id
     and v_followup.requested_text is null
     and v_followup.attempts = 0
     and v_followup.note = 'abandoned call under 10 seconds'
     and (select count(*)::int from public.followups where source_call_id = v_call2.id) = 1 then
    raise notice 'PASS: abandoned call with missed_call_task true created one manual missed_call followup';
  else
    raise exception 'FAIL: missed_call followup wrong (id=%, kind=%, phone=%, note=%)',
      v_followup.id, v_followup.kind, v_followup.phone_e164, v_followup.note;
  end if;

  -- call 3: abandoned withheld number -> no missed_call follow-up
  v_result := jsonb_build_object(
    'interaction_id', '20261218/test-abandoned-withheld',
    'phone_e164', null,
    'withheld', true,
    'customer_name', '',
    'started_at', '2026-12-18T10:20:00Z',
    'ended_at', '2026-12-18T10:20:05Z',
    'duration_sec', 5,
    'transcript', jsonb_build_array(),
    'variables', v_blank_vars,
    'empty_extraction', true,
    'call_intent', '',
    'call_outcome', 'abandoned',
    'sentiment', '',
    'urgency', '',
    'summary', '',
    'abandoned', true,
    'spam', false,
    'do_not_call', false,
    'ticket_plan', jsonb_build_object(
      'action', 'none', 'ticket_type', null, 'priority', null,
      'summary', '', 'reason', 'silent_or_abandoned'
    ),
    'callback', jsonb_build_object('requested', false, 'time_text', '', 'due_at', null, 'number_e164', null),
    'score_plan', jsonb_build_object(
      'computed', false, 'score', null, 'band', null,
      'signals', jsonb_build_array(), 'breakdown', null, 'reason', 'empty_extraction'
    ),
    'wallet_plan', jsonb_build_object(
      'billable', true, 'billed_minutes', 1, 'charge', 5.00,
      'skip_reason', null, 'rate_effective_from', '2026-01-01'
    ),
    'review_flags', jsonb_build_array('empty_extraction')
  );
  execute $q$insert into public.webhook_events (source, interaction_id, payload, state)
    values ('sarvam', '20261218/test-abandoned-withheld', $1::jsonb, 'received') returning id$q$
    into v_event_id using v_result;
  v_summary := public.apply_inbound_result(v_event_id, v_result);

  select * into v_call3 from public.calls where interaction_id = '20261218/test-abandoned-withheld';
  select * into v_contact from public.contacts where id = v_call3.contact_id;
  if v_call3.outcome = 'abandoned'
     and v_contact.phone_e164 is null
     and (select count(*)::int from public.followups where source_call_id = v_call3.id) = 0 then
    raise notice 'PASS: abandoned withheld call created no missed_call followup (phone unknown)';
  else
    raise exception 'FAIL: abandoned withheld call wrong (outcome=%, phone=%, followups=%)',
      v_call3.outcome, v_contact.phone_e164,
      (select count(*)::int from public.followups where source_call_id = v_call3.id);
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 11. Scoring: empty extraction unchanged, spam closed, locked score skipped
-- Expected output: NOTICEs -
--   PASS: empty extraction left contact score/band/score_breakdown/score_history unchanged
--   PASS: spam call stored score 0 band closed with forced_closed_reason and history
--   PASS: locked score kept top-level score/band/breakdown and appended locked skipped history entry
-- ----------------------------------------------------------------------------
do $$
declare
  v_event_id bigint;
  v_result jsonb;
  v_summary jsonb;
  v_call1 public.calls%rowtype;
  v_contact public.contacts%rowtype;
  v_spam_contact_id uuid;
begin
  -- (a) non-abandoned call with empty extraction -> score unchanged
  v_result := jsonb_build_object(
    'interaction_id', '20261218/test-score-empty',
    'phone_e164', '+919000000021',
    'withheld', false,
    'customer_name', '',
    'started_at', '2026-12-18T11:00:00Z',
    'ended_at', '2026-12-18T11:00:30Z',
    'duration_sec', 30,
    'transcript', jsonb_build_array(),
    'variables', jsonb_build_object('call_intent', '', 'call_outcome', 'other', 'call_summary', ''),
    'empty_extraction', true,
    'call_intent', '',
    'call_outcome', 'other',
    'sentiment', '',
    'urgency', '',
    'summary', null,
    'abandoned', false,
    'do_not_call', false,
    'ticket_plan', jsonb_build_object('action', 'none', 'ticket_type', null, 'priority', null, 'summary', '', 'reason', 'none'),
    'callback', jsonb_build_object('requested', false, 'time_text', '', 'due_at', null, 'number_e164', null),
    'score_plan', jsonb_build_object(
      'computed', false, 'score', null, 'band', null,
      'signals', jsonb_build_array(), 'breakdown', null, 'reason', 'empty_extraction'
    ),
    'review_flags', jsonb_build_array('empty_extraction')
  );
  execute $q$insert into public.webhook_events (source, interaction_id, payload, state)
    values ('sarvam', '20261218/test-score-empty', $1::jsonb, 'received') returning id$q$
    into v_event_id using v_result;
  v_summary := public.apply_inbound_result(v_event_id, v_result);

  select * into v_call1 from public.calls where interaction_id = '20261218/test-score-empty';
  select * into v_contact from public.contacts where phone_e164 = '+919000000021';
  if v_contact.score = 0
     and v_contact.band is null
     and v_contact.score_breakdown is null
     and jsonb_array_length(v_contact.score_history) = 0
     and coalesce((v_summary->>'score_applied')::boolean, false) = false then
    raise notice 'PASS: empty extraction left contact score/band/score_breakdown/score_history unchanged';
  else
    raise exception 'FAIL: empty extraction changed score fields (score=%, band=%, breakdown=%, history=%)',
      v_contact.score, v_contact.band, v_contact.score_breakdown, v_contact.score_history;
  end if;

  -- (b) spam call -> score 0 band closed with forced_closed_reason spam
  v_result := jsonb_build_object(
    'interaction_id', '20261218/test-score-spam',
    'phone_e164', '+919000000022',
    'withheld', false,
    'customer_name', 'Synthetic Spam Caller',
    'started_at', '2026-12-18T11:10:00Z',
    'ended_at', '2026-12-18T11:10:15Z',
    'duration_sec', 15,
    'transcript', jsonb_build_array(jsonb_build_object('role', 'user', 'en_text', 'Synthetic spam call')),
    'variables', jsonb_build_object('call_intent', 'other', 'call_outcome', 'spam', 'call_summary', 'Synthetic spam call'),
    'empty_extraction', false,
    'call_intent', 'other',
    'call_outcome', 'spam',
    'sentiment', 'negative',
    'urgency', 'low',
    'summary', 'Synthetic spam call',
    'abandoned', false,
    'do_not_call', false,
    'ticket_plan', jsonb_build_object('action', 'none', 'ticket_type', null, 'priority', null, 'summary', '', 'reason', 'spam'),
    'callback', jsonb_build_object('requested', false, 'time_text', '', 'due_at', null, 'number_e164', null),
    'score_plan', jsonb_build_object(
      'computed', true,
      'score', 0,
      'band', 'closed',
      'signals', jsonb_build_array(),
      'breakdown', jsonb_build_object(
        'weights', jsonb_build_object(),
        'signals', jsonb_build_array(),
        'total', 0,
        'score', 0,
        'band', 'closed',
        'forced_closed_reason', 'spam'
      ),
      'reason', null
    ),
    'review_flags', jsonb_build_array('negative_sentiment')
  );
  execute $q$insert into public.webhook_events (source, interaction_id, payload, state)
    values ('sarvam', '20261218/test-score-spam', $1::jsonb, 'received') returning id$q$
    into v_event_id using v_result;
  v_summary := public.apply_inbound_result(v_event_id, v_result);

  select * into v_contact from public.contacts where phone_e164 = '+919000000022';
  if v_contact.score = 0
     and v_contact.band = 'closed'
     and v_contact.score_breakdown->>'forced_closed_reason' = 'spam'
     and jsonb_array_length(v_contact.score_history) = 1
     and v_contact.score_history->0->>'interaction_id' = '20261218/test-score-spam'
     and (v_contact.score_history->0->>'score')::int = 0
     and v_contact.score_history->0->>'band' = 'closed'
     and v_contact.score_history->0->>'forced_closed_reason' = 'spam' then
    raise notice 'PASS: spam call stored score 0 band closed with forced_closed_reason and history';
  else
    raise exception 'FAIL: spam score wrong (score=%, band=%, breakdown=%, history=%)',
      v_contact.score, v_contact.band, v_contact.score_breakdown, v_contact.score_history;
  end if;

  -- (c) locked score: top-level unchanged, locked/skipped history appended
  v_spam_contact_id := v_contact.id;
  execute $q$update public.contacts set score_locked = true where id = $1$q$ using v_spam_contact_id;

  v_result := jsonb_build_object(
    'interaction_id', '20261218/test-score-locked',
    'phone_e164', '+919000000022',
    'withheld', false,
    'customer_name', 'Synthetic Spam Caller',
    'started_at', '2026-12-18T11:20:00Z',
    'ended_at', '2026-12-18T11:20:45Z',
    'duration_sec', 45,
    'transcript', jsonb_build_array(jsonb_build_object('role', 'user', 'en_text', 'Synthetic visit request')),
    'variables', jsonb_build_object('call_intent', 'purchase_visit', 'call_outcome', 'visit_planned', 'call_summary', 'Synthetic visit request'),
    'empty_extraction', false,
    'call_intent', 'purchase_visit',
    'call_outcome', 'visit_planned',
    'sentiment', 'positive',
    'urgency', 'normal',
    'summary', 'Synthetic visit request',
    'abandoned', false,
    'do_not_call', false,
    'ticket_plan', jsonb_build_object('action', 'none', 'ticket_type', null, 'priority', null, 'summary', '', 'reason', 'none'),
    'callback', jsonb_build_object('requested', false, 'time_text', '', 'due_at', null, 'number_e164', null),
    'score_plan', jsonb_build_object(
      'computed', true,
      'score', 80,
      'band', 'hot',
      'signals', jsonb_build_array(
        jsonb_build_object('name', 'purchase_visit', 'points', 50),
        jsonb_build_object('name', 'estimate_required', 'points', 20),
        jsonb_build_object('name', 'quantity_given', 'points', 10)
      ),
      'breakdown', jsonb_build_object(
        'weights', jsonb_build_object('purchase_visit', 50, 'estimate_required', 20, 'quantity_given', 10),
        'signals', jsonb_build_array(
          jsonb_build_object('name', 'purchase_visit', 'points', 50),
          jsonb_build_object('name', 'estimate_required', 'points', 20),
          jsonb_build_object('name', 'quantity_given', 'points', 10)
        ),
        'total', 80,
        'score', 80,
        'band', 'hot',
        'forced_closed_reason', null
      ),
      'reason', null
    ),
    'review_flags', jsonb_build_array()
  );
  execute $q$insert into public.webhook_events (source, interaction_id, payload, state)
    values ('sarvam', '20261218/test-score-locked', $1::jsonb, 'received') returning id$q$
    into v_event_id using v_result;
  v_summary := public.apply_inbound_result(v_event_id, v_result);

  select * into v_contact from public.contacts where phone_e164 = '+919000000022';
  if v_contact.score = 0
     and v_contact.band = 'closed'
     and v_contact.score_breakdown->>'total' = '0'
     and v_contact.score_breakdown->>'forced_closed_reason' = 'spam'
     and jsonb_array_length(v_contact.score_history) = 2
     and exists (
       select 1
         from jsonb_array_elements(v_contact.score_history) as e(elem)
        where e.elem->>'interaction_id' = '20261218/test-score-locked'
          and (e.elem->>'locked')::boolean = true
          and (e.elem->>'skipped')::boolean = true
          and (e.elem->>'would_be_score')::int = 80
          and e.elem->>'would_be_band' = 'hot'
     )
     and coalesce((v_summary->>'score_locked')::boolean, false) = true
     and v_summary->>'score_skipped_reason' = 'score_locked'
     and coalesce((v_summary->>'score_applied')::boolean, false) = false then
    raise notice 'PASS: locked score kept top-level score/band/breakdown and appended locked skipped history entry';
  else
    raise exception 'FAIL: locked score wrong (score=%, band=%, history=%, summary=%)',
      v_contact.score, v_contact.band, v_contact.score_history, v_summary;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 12. Review flags, raw_out_of_enum and audio archive_pending modes
-- Expected output: NOTICEs -
--   PASS: review flags stored flagged with raw_out_of_enum preserved in call variables
--   PASS: flagged_only complaint call set audio_state archive_pending
--   PASS: flagged_only clean call kept audio_state remote
--   PASS: audio_mode all set audio_state archive_pending
--   PASS: replay of archived-pending event stayed archive_pending
--   PASS: existing archive_pending call kept archive_pending and flags on update
-- ----------------------------------------------------------------------------
do $$
declare
  v_event_id bigint;
  v_result jsonb;
  v_stored jsonb;
  v_replay jsonb;
  v_summary jsonb;
  v_call1 public.calls%rowtype;
  v_audio_state text;
  v_review_state text;
  v_review_flags text[];
begin
  execute $q$update public.settings
      set audio_mode = 'on_demand', sla_hours = null, merge_tickets_hours = null,
          missed_call_task = false
    where id = 1$q$;

  -- review flags + raw out of enum values
  v_result := jsonb_build_object(
    'interaction_id', '20261218/test-review-1',
    'phone_e164', '+919000000031',
    'withheld', false,
    'customer_name', 'Synthetic Flagged Caller',
    'started_at', '2026-12-18T12:00:00Z',
    'ended_at', '2026-12-18T12:00:30Z',
    'duration_sec', 30,
    'transcript', jsonb_build_array(jsonb_build_object('role', 'user', 'en_text', 'Synthetic flagged transcript')),
    'variables', jsonb_build_object(
      'call_intent', '', 'call_outcome', 'message_taken',
      'customer_name', 'Synthetic Flagged Caller',
      'call_summary', 'Synthetic flagged call'
    ),
    'raw_out_of_enum', jsonb_build_array(jsonb_build_object('name', 'call_intent', 'value', 'sales_call')),
    'empty_extraction', false,
    'call_intent', '',
    'call_outcome', 'message_taken',
    'sentiment', 'negative',
    'urgency', 'high',
    'quoted_items', 'Synthetic Rs 99 per piece',
    'summary', 'Synthetic flagged call',
    'transferred', false,
    'visit_planned', false,
    'abandoned', false,
    'do_not_call', false,
    'ticket_plan', jsonb_build_object(
      'action', 'none', 'ticket_type', null, 'priority', null,
      'summary', '', 'reason', 'none'
    ),
    'callback', jsonb_build_object('requested', false, 'time_text', '', 'due_at', null, 'number_e164', null),
    'score_plan', jsonb_build_object('computed', false, 'reason', 'not_computed'),
    'review_flags', jsonb_build_array('negative_sentiment', 'high_urgency', 'complaint', 'quoted_mismatch')
  );
  execute $q$insert into public.webhook_events (source, interaction_id, payload, state)
    values ('sarvam', '20261218/test-review-1', $1::jsonb, 'received') returning id$q$
    into v_event_id using v_result;
  v_summary := public.apply_inbound_result(v_event_id, v_result);

  select * into v_call1 from public.calls where interaction_id = '20261218/test-review-1';
  if v_call1.review_state = 'flagged'
     and v_call1.review_flags @> array['negative_sentiment','high_urgency','complaint','quoted_mismatch']::text[]
     and cardinality(v_call1.review_flags) = 4
     and jsonb_array_length(v_call1.variables->'raw_out_of_enum') = 1
     and v_call1.variables->'raw_out_of_enum'->0->>'name' = 'call_intent'
     and v_call1.variables->'raw_out_of_enum'->0->>'value' = 'sales_call'
     and v_call1.variables->>'customer_name' = 'Synthetic Flagged Caller' then
    raise notice 'PASS: review flags stored flagged with raw_out_of_enum preserved in call variables';
  else
    raise exception 'FAIL: review flags/raw out-of-enum wrong (state=%, flags=%, variables=%)',
      v_call1.review_state, v_call1.review_flags, v_call1.variables;
  end if;

  -- flagged_only mode: complaint call -> archive_pending
  execute $q$update public.settings set audio_mode = 'flagged_only' where id = 1$q$;

  v_result := jsonb_build_object(
    'interaction_id', '20261218/test-review-flagged',
    'phone_e164', '+919000000032',
    'withheld', false,
    'customer_name', 'Synthetic Audio Caller',
    'started_at', '2026-12-18T12:05:00Z',
    'ended_at', '2026-12-18T12:05:20Z',
    'duration_sec', 20,
    'variables', jsonb_build_object('call_intent', 'complaint', 'call_outcome', 'message_taken', 'call_summary', 'Synthetic flagged complaint'),
    'empty_extraction', false,
    'call_intent', 'complaint',
    'call_outcome', 'message_taken',
    'sentiment', 'neutral',
    'urgency', 'normal',
    'summary', 'Synthetic flagged complaint',
    'abandoned', false,
    'do_not_call', false,
    'ticket_plan', jsonb_build_object('action', 'none', 'ticket_type', null, 'priority', null, 'summary', '', 'reason', 'none'),
    'callback', jsonb_build_object('requested', false, 'time_text', '', 'due_at', null, 'number_e164', null),
    'score_plan', jsonb_build_object('computed', false, 'reason', 'not_computed'),
    'review_flags', jsonb_build_array('complaint')
  );
  execute $q$insert into public.webhook_events (source, interaction_id, payload, state)
    values ('sarvam', '20261218/test-review-flagged', $1::jsonb, 'received') returning id$q$
    into v_event_id using v_result;
  v_summary := public.apply_inbound_result(v_event_id, v_result);

  select audio_state, review_state, review_flags
    into v_audio_state, v_review_state, v_review_flags
    from public.calls where interaction_id = '20261218/test-review-flagged';
  if v_audio_state = 'archive_pending' and v_review_state = 'flagged'
     and v_review_flags @> array['complaint']::text[] then
    raise notice 'PASS: flagged_only complaint call set audio_state archive_pending';
  else
    raise exception 'FAIL: flagged_only complaint audio_state wrong (audio=%, review_state=%, flags=%)',
      v_audio_state, v_review_state, v_review_flags;
  end if;

  -- flagged_only mode: clean call -> remote
  v_result := jsonb_build_object(
    'interaction_id', '20261218/test-audio-clear',
    'phone_e164', '+919000000033',
    'withheld', false,
    'customer_name', 'Synthetic Audio Clear',
    'started_at', '2026-12-18T12:10:00Z',
    'ended_at', '2026-12-18T12:10:20Z',
    'duration_sec', 20,
    'variables', jsonb_build_object('call_intent', 'price_enquiry', 'call_outcome', 'info_given', 'call_summary', 'Synthetic clear call'),
    'empty_extraction', false,
    'call_intent', 'price_enquiry',
    'call_outcome', 'info_given',
    'sentiment', 'neutral',
    'urgency', 'low',
    'summary', 'Synthetic clear call',
    'abandoned', false,
    'do_not_call', false,
    'ticket_plan', jsonb_build_object('action', 'none', 'ticket_type', null, 'priority', null, 'summary', '', 'reason', 'none'),
    'callback', jsonb_build_object('requested', false, 'time_text', '', 'due_at', null, 'number_e164', null),
    'score_plan', jsonb_build_object('computed', false, 'reason', 'not_computed'),
    'review_flags', jsonb_build_array()
  );
  execute $q$insert into public.webhook_events (source, interaction_id, payload, state)
    values ('sarvam', '20261218/test-audio-clear', $1::jsonb, 'received') returning id$q$
    into v_event_id using v_result;
  v_summary := public.apply_inbound_result(v_event_id, v_result);

  select audio_state into v_audio_state
    from public.calls where interaction_id = '20261218/test-audio-clear';
  if v_audio_state = 'remote' then
    raise notice 'PASS: flagged_only clean call kept audio_state remote';
  else
    raise exception 'FAIL: flagged_only clean call audio_state was %', v_audio_state;
  end if;

  -- audio_mode all -> archive_pending for a clean call
  execute $q$update public.settings set audio_mode = 'all' where id = 1$q$;

  v_result := jsonb_build_object(
    'interaction_id', '20261218/test-audio-all',
    'phone_e164', '+919000000034',
    'withheld', false,
    'customer_name', 'Synthetic Audio All',
    'started_at', '2026-12-18T12:15:00Z',
    'ended_at', '2026-12-18T12:15:20Z',
    'duration_sec', 20,
    'variables', jsonb_build_object('call_intent', 'price_enquiry', 'call_outcome', 'info_given', 'call_summary', 'Synthetic archive all call'),
    'empty_extraction', false,
    'call_intent', 'price_enquiry',
    'call_outcome', 'info_given',
    'sentiment', 'neutral',
    'urgency', 'low',
    'summary', 'Synthetic archive all call',
    'abandoned', false,
    'do_not_call', false,
    'ticket_plan', jsonb_build_object('action', 'none', 'ticket_type', null, 'priority', null, 'summary', '', 'reason', 'none'),
    'callback', jsonb_build_object('requested', false, 'time_text', '', 'due_at', null, 'number_e164', null),
    'score_plan', jsonb_build_object('computed', false, 'reason', 'not_computed'),
    'review_flags', jsonb_build_array()
  );
  execute $q$insert into public.webhook_events (source, interaction_id, payload, state)
    values ('sarvam', '20261218/test-audio-all', $1::jsonb, 'received') returning id$q$
    into v_event_id using v_result;
  v_summary := public.apply_inbound_result(v_event_id, v_result);

  select audio_state into v_audio_state
    from public.calls where interaction_id = '20261218/test-audio-all';
  if v_audio_state = 'archive_pending' then
    raise notice 'PASS: audio_mode all set audio_state archive_pending';
  else
    raise exception 'FAIL: audio_mode all audio_state was %', v_audio_state;
  end if;

  -- replay the same processed event id: archive_pending stays
  select id, payload into v_event_id, v_stored
    from public.webhook_events
   where source = 'sarvam' and interaction_id = '20261218/test-review-flagged';
  v_summary := public.apply_inbound_result(v_event_id, v_stored);
  select audio_state into v_audio_state
    from public.calls where interaction_id = '20261218/test-review-flagged';
  if coalesce((v_summary->>'already_processed')::boolean, false)
     and v_audio_state = 'archive_pending' then
    raise notice 'PASS: replay of archived-pending event stayed archive_pending';
  else
    raise exception 'FAIL: replay of archived-pending event wrong (summary=%, audio=%)',
      v_summary, v_audio_state;
  end if;

  -- a second event for the same interaction under on_demand must not downgrade
  -- the existing archive_pending state or erase stored review flags
  execute $q$update public.settings set audio_mode = 'on_demand' where id = 1$q$;
  v_replay := v_stored || jsonb_build_object(
    'call_intent', 'price_enquiry',
    'sentiment', 'neutral',
    'urgency', 'low',
    'review_flags', jsonb_build_array()
  );
  execute $q$insert into public.webhook_events (source, interaction_id, payload, state)
    values ('phase3-verify-replay', '20261218/test-review-flagged', $1::jsonb, 'received') returning id$q$
    into v_event_id using v_replay;
  v_summary := public.apply_inbound_result(v_event_id, v_replay);
  select audio_state, review_state, review_flags
    into v_audio_state, v_review_state, v_review_flags
    from public.calls where interaction_id = '20261218/test-review-flagged';
  if v_audio_state = 'archive_pending'
     and v_review_state = 'flagged'
     and v_review_flags @> array['complaint']::text[]
     and v_summary->>'audio_state' = 'archive_pending' then
    raise notice 'PASS: existing archive_pending call kept archive_pending and flags on update';
  else
    raise exception 'FAIL: existing call downgraded on update (audio=%, review_state=%, flags=%, summary=%)',
      v_audio_state, v_review_state, v_review_flags, v_summary;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 13. Wallet rate change / past charge freeze and replay idempotency
-- Expected output: NOTICEs -
--   PASS: earlier IST-date rate charge stored once (billed 2, charge 10.00, wallet -10.00)
--   PASS: same event replay returned already_processed and kept one wallet row -10.00
--   PASS: second rate/charge attempt kept stored charge 10.00 and one wallet row -10.00
-- ----------------------------------------------------------------------------
do $$
declare
  v_event_id bigint;
  v_result jsonb;
  v_stored jsonb;
  v_replay jsonb;
  v_summary jsonb;
  v_call public.calls%rowtype;
  v_count int;
  v_amount numeric(12,2);
begin
  execute $q$update public.settings
      set audio_mode = 'on_demand', sla_hours = null, merge_tickets_hours = null,
          missed_call_task = false
    where id = 1$q$;
  execute $q$insert into public.rates (effective_from, client_rate_per_min, increment_sec)
    values (date '2026-06-01', 7.00, 60)$q$;

  v_result := jsonb_build_object(
    'interaction_id', '20261218/test-wallet-1',
    'phone_e164', '+919000000041',
    'withheld', false,
    'customer_name', 'Synthetic Wallet Caller',
    'started_at', '2026-03-10T05:00:00Z',
    'ended_at', '2026-03-10T05:01:01Z',
    'duration_sec', 61.2,
    'variables', jsonb_build_object(
      'call_intent', 'price_enquiry', 'call_outcome', 'info_given',
      'call_summary', 'Synthetic wallet call'
    ),
    'empty_extraction', false,
    'call_intent', 'price_enquiry',
    'call_outcome', 'info_given',
    'sentiment', 'neutral',
    'urgency', 'low',
    'summary', 'Synthetic wallet call',
    'transferred', false,
    'visit_planned', false,
    'abandoned', false,
    'do_not_call', false,
    'ticket_plan', jsonb_build_object(
      'action', 'none', 'ticket_type', null, 'priority', null,
      'summary', '', 'reason', 'none'
    ),
    'callback', jsonb_build_object('requested', false, 'time_text', '', 'due_at', null, 'number_e164', null),
    'score_plan', jsonb_build_object('computed', false, 'reason', 'not_computed'),
    'wallet_plan', jsonb_build_object(
      'billable', true, 'billed_minutes', 2, 'charge', 10.00,
      'skip_reason', null, 'rate_effective_from', '2026-01-01'
    ),
    'review_flags', jsonb_build_array()
  );
  execute $q$insert into public.webhook_events (source, interaction_id, payload, state)
    values ('sarvam', '20261218/test-wallet-1', $1::jsonb, 'received') returning id$q$
    into v_event_id using v_result;
  v_summary := public.apply_inbound_result(v_event_id, v_result);

  select * into v_call from public.calls where interaction_id = '20261218/test-wallet-1';
  select count(*)::int, min(w.amount) into v_count, v_amount
    from public.wallet_entries w where w.call_id = v_call.id;
  if v_call.billed_minutes = 2
     and v_call.charge = 10.00
     and v_count = 1
     and v_amount = -10.00
     and (select gst_amount from public.wallet_entries where call_id = v_call.id) = 0
     and coalesce((v_summary->>'charged')::boolean, false) then
    raise notice 'PASS: earlier IST-date rate charge stored once (billed 2, charge 10.00, wallet -10.00)';
  else
    raise exception 'FAIL: wallet rate call wrong (billed=%, charge=%, count=%, amount=%)',
      v_call.billed_minutes, v_call.charge, v_count, v_amount;
  end if;

  -- replay same event id -> already_processed, one wallet row unchanged
  select id, payload into v_event_id, v_stored
    from public.webhook_events
   where source = 'sarvam' and interaction_id = '20261218/test-wallet-1';
  v_summary := public.apply_inbound_result(v_event_id, v_stored);
  select count(*)::int, min(w.amount) into v_count, v_amount
    from public.wallet_entries w
    join public.calls c on c.id = w.call_id
   where c.interaction_id = '20261218/test-wallet-1';
  if coalesce((v_summary->>'already_processed')::boolean, false)
     and v_count = 1
     and v_amount = -10.00 then
    raise notice 'PASS: same event replay returned already_processed and kept one wallet row -10.00';
  else
    raise exception 'FAIL: wallet replay wrong (summary=%, count=%, amount=%)',
      v_summary, v_count, v_amount;
  end if;

  -- a later rate / higher charge attempt must not overwrite the stored charge
  v_replay := v_stored || jsonb_build_object(
    'wallet_plan', jsonb_build_object(
      'billable', true, 'billed_minutes', 2, 'charge', 14.00,
      'skip_reason', null, 'rate_effective_from', '2026-06-01'
    )
  );
  execute $q$insert into public.webhook_events (source, interaction_id, payload, state)
    values ('phase3-verify-replay', '20261218/test-wallet-1', $1::jsonb, 'received') returning id$q$
    into v_event_id using v_replay;
  v_summary := public.apply_inbound_result(v_event_id, v_replay);

  select * into v_call from public.calls where interaction_id = '20261218/test-wallet-1';
  select count(*)::int, min(w.amount) into v_count, v_amount
    from public.wallet_entries w where w.call_id = v_call.id;
  if v_call.billed_minutes = 2
     and v_call.charge = 10.00
     and v_count = 1
     and v_amount = -10.00
     and coalesce((v_summary->>'charged')::boolean, false)
     and (v_summary->>'charge')::numeric = 10.00 then
    raise notice 'PASS: second rate/charge attempt kept stored charge 10.00 and one wallet row -10.00';
  else
    raise exception 'FAIL: stored charge overwritten (billed=%, charge=%, count=%, amount=%, summary=%)',
      v_call.billed_minutes, v_call.charge, v_count, v_amount, v_summary;
  end if;
end
$$;

rollback;

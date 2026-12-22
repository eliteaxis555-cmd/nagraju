-- ============================================================================
-- Phase 8 reports verification snippets - migration 019 scope
-- (UI-12, PIPE-15, OPS-03)
--
-- NOT A MIGRATION. Run this file manually in Supabase Dashboard -> SQL Editor
-- AFTER pasting 019_phase8_reports.sql. Never add it to the paste order.
--
-- Everything runs inside one BEGIN ... ROLLBACK transaction; the final
-- ROLLBACK discards the transaction so the run leaves no synthetic rows
-- behind. All fixture values are synthetic (fake phones +9190000009xx,
-- synthetic names/places/questions, fixed synthetic UUIDs
-- 00000000-0000-4000-8000-00000000xxxx and 00000000-0000-4000-8000-0000000010xx).
-- Every insert/update/assertion runs inside DO blocks (dynamic EXECUTE for
-- fixture writes, SELECT/perform/assertions inside DO blocks) so the file
-- contains no bare DDL/DML lines outside DO blocks and stays rollback-only.
--
-- Coverage: 019 settings.purchased_concurrency_limit column (nullable int, no
-- authenticated grant), all six report functions plus
-- phase8_quoted_mismatch_reason and phase8_capacity_peak SECURITY DEFINER with
-- pinned empty search_path and service_role-only EXECUTE (anon/authenticated
-- denied), no provider cost/margin columns and no cron.job rows; invalid_range
-- for reversed ranges across every report and over-366-day ranges plus the
-- 366-day inclusive boundary; IST half-open boundaries including a call at
-- 00:00 IST and excluding the next-day 00:00 IST; report_volume totals, 24
-- zero-filled hours, 7 zero-filled weekdays, busiest earliest-hour tie and
-- null busiest on zero calls; report_intents all canonical enum rows plus
-- unspecified/unknown grouping; report_products brand ordering and top-50
-- cap, price enquiry/quoted/mismatch counts, both quoted mismatch reasons and
-- null, estimate inside/outside/unknown/not-recorded, outside_estimates
-- newest-first latest 50 with place/requirements/contact, visit grouping and
-- trimming; report_outcomes canonical outcome rows, per-IST-day groups
-- including zero filler days, AHT exclusions of abandoned/spam/zero duration
-- and null average, sentiment rows, repeat callers excluding null-phone
-- contacts, cost absolute usage amounts (inbound and outbound), unbilled
-- counts and zero-filled daily spend with null average on zero billed calls;
-- report_unanswered grouping/order/last_seen tie and latest fields; and
-- report_capacity daily peaks with overlapping intervals including a call
-- spanning IST midnight, peak null with no overlap, purchased limit null
-- returning limit/threshold null and unconfigured weekly statuses, limit 10
-- threshold 7 statuses within/near/at_limit, limit 4 threshold 2.8 boundary,
-- 8 ISO Monday-Sunday weeks oldest first ending with the week containing the
-- selected To date; and no phone/transcript/variables/provider-cost fields in
-- any report payload.
--
-- Expected output: PASS notices for every proof and a final rollback with no
-- synthetic rows left behind.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Catalog checks before synthetic inserts: settings column, function
--    security/grants, range validation, no provider cost/margin columns and
--    no Phase 8 cron.job rows created by 019.
-- ----------------------------------------------------------------------------
do $$
declare
  v_sig text;
  v_count int;
  v_name text;
  v_raised boolean;
begin
  select count(*)::int into v_count
    from information_schema.columns
   where table_schema = 'public'
     and table_name = 'settings'
     and column_name = 'purchased_concurrency_limit'
     and data_type = 'integer'
     and is_nullable = 'YES';
  if v_count = 1 then
    raise notice 'PASS: settings.purchased_concurrency_limit is nullable integer';
  else
    raise exception 'FAIL: settings.purchased_concurrency_limit column wrong (%)', v_count;
  end if;

  if not has_column_privilege('authenticated', 'public.settings', 'purchased_concurrency_limit', 'SELECT')
     and not has_column_privilege('anon', 'public.settings', 'purchased_concurrency_limit', 'SELECT') then
    raise notice 'PASS: no new authenticated/anon settings SELECT grant on purchased_concurrency_limit';
  else
    raise exception 'FAIL: purchased_concurrency_limit was granted to authenticated or anon';
  end if;

  foreach v_sig in array array[
    'public.report_volume(date,date)',
    'public.report_intents(date,date)',
    'public.report_products(date,date)',
    'public.report_outcomes(date,date)',
    'public.report_unanswered(date,date)',
    'public.report_capacity(date,date)',
    'public.phase8_quoted_mismatch_reason(text)',
    'public.phase8_capacity_peak(timestamp with time zone,timestamp with time zone)'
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

  -- Reversed and over-366-day ranges raise invalid_range for every report.
  foreach v_name in array array[
    'report_volume', 'report_intents', 'report_products',
    'report_outcomes', 'report_unanswered', 'report_capacity'
  ] loop
    v_raised := false;
    begin
      execute format('select public.%I(date %L, date %L)', v_name, '2099-03-12', '2099-03-10');
    exception when others then
      if sqlerrm like '%invalid_range%' then
        v_raised := true;
      else
        raise;
      end if;
    end;
    if v_raised then
      raise notice 'PASS: % rejects reversed range with invalid_range', v_name;
    else
      raise exception 'FAIL: % accepted reversed range', v_name;
    end if;

    v_raised := false;
    begin
      execute format('select public.%I(date %L, date %L)', v_name, '2099-01-01', '2100-01-02');
    exception when others then
      if sqlerrm like '%invalid_range%' then
        v_raised := true;
      else
        raise;
      end if;
    end;
    if v_raised then
      raise notice 'PASS: % rejects over-366-day range with invalid_range', v_name;
    else
      raise exception 'FAIL: % accepted over-366-day range', v_name;
    end if;

    v_raised := false;
    begin
      execute format('select public.%I(date %L, %L::date)', v_name, '2099-01-01', null);
    exception when others then
      if sqlerrm like '%invalid_range%' then
        v_raised := true;
      else
        raise;
      end if;
    end;
    if v_raised then
      raise notice 'PASS: % rejects null range endpoint with invalid_range', v_name;
    else
      raise exception 'FAIL: % accepted null range endpoint', v_name;
    end if;
  end loop;

  -- Inclusive 366-day range is accepted (Jan 1 to Dec 31 of a leap year).
  perform public.report_volume(date '2099-01-01', date '2100-01-01');
  raise notice 'PASS: 366-day inclusive range is accepted';

  select count(*)::int into v_count
    from information_schema.columns
   where table_schema = 'public'
     and table_name in ('calls', 'wallet_entries', 'settings', 'catalog_items')
     and (column_name ilike '%provider%' or column_name ilike '%margin%' or column_name ilike '%cost%');
  if v_count = 0 then
    raise notice 'PASS: no provider cost or margin columns exist in report source tables';
  else
    raise exception 'FAIL: provider cost or margin columns exist (%)', v_count;
  end if;

  if to_regclass('cron.job') is null then
    raise notice 'PASS: no report cron.job rows created (cron.job unavailable)';
  else
    execute $q$select count(*) from cron.job where command ilike '%report_volume%' or command ilike '%report_capacity%' or command ilike '%phase8_capacity_peak%'$q$
      into v_count;
    if v_count = 0 then
      raise notice 'PASS: no report cron.job rows created';
    else
      raise exception 'FAIL: unexpected report cron.job rows (%)', v_count;
    end if;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 2. Synthetic fixtures: catalog rows, contacts, calls in the main range
--    (2099-03-10..2099-03-12 IST), boundary calls, an outbound charged call,
--    usage rows, a spanning-midnight call, 51 Apr cap fixtures, June capacity
--    fixtures and two unanswered tie calls.
-- ----------------------------------------------------------------------------
do $$
begin
  execute $q$insert into public.settings (id, scoring) values (1, '{}'::jsonb) on conflict (id) do nothing$q$;
  execute $q$update public.settings set purchased_concurrency_limit = null where id = 1$q$;

  execute $q$insert into public.catalog_items (category, brand, series, price, price_unit, needs_confirmation, active)
    values
      ('switches', 'SynthEligibleBrand P8', 'SynthSeries A8', 4321.99, 'per piece', false, true),
      ('switches', 'SynthPendingBrand P8', 'SynthUnconf B8', 99.00, 'per piece', true, true),
      ('switches', 'SynthUnitlessBrand P8', 'SynthUnitless C8', 111.11, null, false, true)$q$;

  execute $q$insert into public.contacts (id, phone_e164, name) values
    ('00000000-0000-4000-8000-000000000901', '+919000000901', 'Synthetic P8 Report One'),
    ('00000000-0000-4000-8000-000000000902', '+919000000902', 'Synthetic P8 Report Two'),
    ('00000000-0000-4000-8000-000000000903', null, 'Synthetic P8 Anonymous'),
    ('00000000-0000-4000-8000-000000000904', '+919000000904', 'Synthetic P8 Report Four')$q$;

  -- Main range 2099-03-10..2099-03-12 IST (13 inbound calls).
  execute $q$insert into public.calls
    (id, interaction_id, direction, purpose, contact_id, started_at, duration_sec,
     intent, outcome, sentiment, unanswered_question, billed_minutes, charge, review_flags)
    values
    ('00000000-0000-4000-8000-000000001001', '20990310/synth-r-01', 'inbound', 'inbound',
     '00000000-0000-4000-8000-000000000901', timestamptz '2099-03-10 00:00:00+05:30', 60,
     'branch_info', 'info_given', 'positive', '  Synth question one?  ', 1, 4.00, '{}'::text[])$q$;

  execute $q$insert into public.calls
    (id, interaction_id, direction, purpose, contact_id, started_at, duration_sec,
     intent, outcome, sentiment, brand, series, product_category,
     unanswered_question, billed_minutes, charge, review_flags)
    values
    ('00000000-0000-4000-8000-000000001002', '20990310/synth-r-02', 'inbound', 'inbound',
     '00000000-0000-4000-8000-000000000901', timestamptz '2099-03-10 09:15:00+05:30', 120,
     'product_enquiry', 'ticket_created', 'neutral', 'SynthBrandP8', 'SynthSeriesP8', 'switches',
     'Synth question one?', 2, 8.00, '{}'::text[])$q$;

  execute $q$insert into public.calls
    (id, interaction_id, direction, purpose, contact_id, started_at, duration_sec,
     intent, outcome, sentiment, brand, series, product_category,
     quoted_items, catalog_version, unanswered_question, review_flags,
     billed_minutes, charge)
    values
    ('00000000-0000-4000-8000-000000001003', '20990310/synth-r-03', 'inbound', 'inbound',
     '00000000-0000-4000-8000-000000000902', timestamptz '2099-03-10 09:45:00+05:30', 180,
     'price_enquiry', 'transferred', 'negative', 'SynthBrandP8', 'SynthSeriesP8', 'switches',
     'SynthSeries A8 ₹4,321.99', 7, 'Synth question one?', array['quoted_mismatch'],
     3, 12.00)$q$;

  execute $q$insert into public.calls
    (id, interaction_id, direction, purpose, contact_id, started_at, duration_sec,
     intent, outcome, sentiment, site_in_vizag, estimate_required, variables,
     unanswered_question, review_flags)
    values
    ('00000000-0000-4000-8000-000000001004', '20990310/synth-r-04', 'inbound', 'inbound',
     '00000000-0000-4000-8000-000000000904', timestamptz '2099-03-10 14:15:00+05:30', 240,
     'house_construction', 'callback_requested', 'neutral', 'no', 'yes',
     '{"site_place":"Synth Place 9","requirements_text":"Synth Requirements 9"}'::jsonb,
     '   ', '{}'::text[])$q$;

  execute $q$insert into public.calls
    (id, interaction_id, direction, purpose, contact_id, started_at, duration_sec,
     intent, outcome, sentiment, quoted_items, catalog_version, review_flags)
    values
    ('00000000-0000-4000-8000-000000001005', '20990311/synth-r-05', 'inbound', 'inbound',
     '00000000-0000-4000-8000-000000000903', timestamptz '2099-03-11 11:00:00+05:30', 90,
     'unknown_p8', 'abandoned', 'negative', 'SynthSeries A8 ₹9,999.99', 7,
     array['quoted_mismatch'])$q$;

  execute $q$insert into public.calls
    (id, interaction_id, direction, purpose, contact_id, started_at, duration_sec,
     intent, outcome, sentiment, visit_branch, visit_time_text, visit_planned, review_flags)
    values
    ('00000000-0000-4000-8000-000000001006', '20990311/synth-r-06', 'inbound', 'inbound',
     '00000000-0000-4000-8000-000000000903', timestamptz '2099-03-11 12:00:00+05:30', 30,
     '', 'spam', 'unknown_p8', ' head_office ', 'tomorrow', true, '{}'::text[])$q$;

  execute $q$insert into public.calls
    (id, interaction_id, direction, purpose, contact_id, started_at, duration_sec,
     intent, outcome, sentiment, estimate_required, site_in_vizag, visit_planned,
     billed_minutes, charge)
    values
    ('00000000-0000-4000-8000-000000001007', '20990311/synth-r-07', 'inbound', 'inbound',
     '00000000-0000-4000-8000-000000000902', timestamptz '2099-03-11 12:30:00+05:30', 300,
     'purchase_visit', 'visit_planned', 'positive', 'yes', 'unknown', true, 5, 20.00)$q$;

  execute $q$insert into public.calls
    (id, interaction_id, direction, purpose, contact_id, started_at, duration_sec,
     intent, outcome, sentiment, estimate_required, site_in_vizag, quoted_items,
     catalog_version, unanswered_question, review_flags, billed_minutes, charge)
    values
    ('00000000-0000-4000-8000-000000001008', '20990312/synth-r-08', 'inbound', 'inbound',
     '00000000-0000-4000-8000-000000000904', timestamptz '2099-03-12 10:00:00+05:30', 150,
     'other', 'message_taken', null, 'yes', 'yes', 'SynthUnconf B8 ₹99.00',
     7, 'Synth question two?', array['quoted_mismatch'], 3, 12.00)$q$;

  execute $q$insert into public.calls
    (id, interaction_id, direction, purpose, contact_id, started_at, duration_sec,
     intent, outcome, sentiment, unanswered_question)
    values
    ('00000000-0000-4000-8000-000000001009', '20990312/synth-r-09', 'inbound', 'inbound',
     '00000000-0000-4000-8000-000000000902', timestamptz '2099-03-12 16:00:00+05:30', 120,
     'callback_request', 'other', 'positive', 'Synth question two?')$q$;

  execute $q$insert into public.calls
    (id, interaction_id, direction, purpose, started_at, ended_at, duration_sec,
     intent, outcome, estimate_required)
    values
    ('00000000-0000-4000-8000-000000001010', '20990312/synth-r-10', 'inbound', 'inbound',
     timestamptz '2099-03-12 17:00:00+05:30', timestamptz '2099-03-12 17:00:00+05:30', 0, 'house_construction', 'info_given', 'no')$q$;

  execute $q$insert into public.calls
    (id, interaction_id, direction, purpose, started_at, duration_sec, intent)
    values
    ('00000000-0000-4000-8000-000000001011', '20990312/synth-r-11', 'inbound', 'inbound',
     timestamptz '2099-03-12 18:00:00+05:30', 60, 'other')$q$;

  -- Call spanning IST midnight 2099-03-11 -> 2099-03-12.
  execute $q$insert into public.calls
    (id, interaction_id, direction, purpose, started_at, ended_at, duration_sec,
     intent, outcome, sentiment)
    values
    ('00000000-0000-4000-8000-000000001012', '20990311/synth-r-12', 'inbound', 'inbound',
     timestamptz '2099-03-11 23:50:00+05:30', timestamptz '2099-03-12 00:10:00+05:30', 1200,
     'branch_info', 'info_given', 'neutral')$q$;

  -- Overlaps call 1008 from 10:01 to 10:02:30 IST (peak 2).
  execute $q$insert into public.calls
    (id, interaction_id, direction, purpose, started_at, duration_sec,
     intent, outcome, sentiment)
    values
    ('00000000-0000-4000-8000-000000001013', '20990312/synth-r-13', 'inbound', 'inbound',
     timestamptz '2099-03-12 10:01:00+05:30', 300, 'other', 'info_given', 'neutral')$q$;

  -- Excluded boundary calls: next-day 00:00 IST and before-range 23:59 IST.
  execute $q$insert into public.calls
    (id, interaction_id, direction, purpose, started_at, duration_sec, intent, outcome)
    values
    ('00000000-0000-4000-8000-000000001014', '20990313/synth-r-14', 'inbound', 'inbound',
     timestamptz '2099-03-13 00:00:00+05:30', 60, 'branch_info', 'info_given')$q$;

  execute $q$insert into public.calls
    (id, interaction_id, direction, purpose, started_at, duration_sec, intent, outcome)
    values
    ('00000000-0000-4000-8000-000000001015', '20990309/synth-r-15', 'inbound', 'inbound',
     timestamptz '2099-03-09 23:59:00+05:30', 60, 'branch_info', 'info_given')$q$;

  -- Outbound charged call inside the main range (cost only, not inbound reports).
  execute $q$insert into public.calls
    (id, interaction_id, direction, purpose, started_at, duration_sec, billed_minutes, charge)
    values
    ('00000000-0000-4000-8000-000000001016', '20990310/synth-r-16', 'outbound', 'callback',
     timestamptz '2099-03-10 15:00:00+05:30', 60, 1, 4.00)$q$;

  -- Spanning-midnight call for the single-day 2099-03-21 peak test.
  execute $q$insert into public.calls
    (id, interaction_id, direction, purpose, started_at, ended_at, duration_sec, intent, outcome)
    values
    ('00000000-0000-4000-8000-000000001018', '20990320/synth-r-18', 'inbound', 'inbound',
     timestamptz '2099-03-20 23:50:00+05:30', timestamptz '2099-03-21 00:10:00+05:30', 1200,
     'branch_info', 'info_given')$q$;

  -- Unanswered tie calls in an isolated range 2099-08-01.
  execute $q$insert into public.calls
    (id, interaction_id, direction, purpose, started_at, duration_sec, intent, outcome, unanswered_question)
    values
    ('00000000-0000-4000-8000-000000001020', '20990801/synth-tie-a', 'inbound', 'inbound',
     timestamptz '2099-08-01 10:00:00+05:30', 60, 'other', 'info_given', 'Tie question A?'),
    ('00000000-0000-4000-8000-000000001021', '20990801/synth-tie-b', 'inbound', 'inbound',
     timestamptz '2099-08-01 11:00:00+05:30', 60, 'other', 'info_given', 'Tie question B?')$q$;

  -- Usage ledger rows for billed calls (inbound 1001,1002,1003,1007,1008 + outbound 1016).
  execute $q$insert into public.wallet_entries (kind, amount, gst_amount, call_id, note) values
    ('usage', -4.00, 0, '00000000-0000-4000-8000-000000001001', 'synthetic p8 report usage'),
    ('usage', -8.00, 0, '00000000-0000-4000-8000-000000001002', 'synthetic p8 report usage'),
    ('usage', -12.00, 0, '00000000-0000-4000-8000-000000001003', 'synthetic p8 report usage'),
    ('usage', -20.00, 0, '00000000-0000-4000-8000-000000001007', 'synthetic p8 report usage'),
    ('usage', -12.00, 0, '00000000-0000-4000-8000-000000001008', 'synthetic p8 report usage'),
    ('usage', -4.00, 0, '00000000-0000-4000-8000-000000001016', 'synthetic p8 report usage')$q$;

  -- 51 cap fixtures on 2099-04-01 (brands/mismatches/outside_estimates latest 50).
  execute $q$insert into public.calls
    (interaction_id, direction, purpose, started_at, duration_sec, intent, outcome,
     brand, series, product_category, estimate_required, site_in_vizag, variables,
     quoted_items, review_flags, catalog_version)
    select
      '20990401/cap-' || n,
      'inbound',
      'inbound',
      timestamptz '2099-04-01 10:00:00+05:30' + (n * interval '1 minute'),
      60,
      'house_construction',
      'info_given',
      'SynthCapBrand',
      'SynthCapSeries ' || lpad(n::text, 2, '0'),
      'wires',
      'yes',
      'no',
      jsonb_build_object('site_place', 'Synth Place ' || n, 'requirements_text', 'Synth Requirements ' || n),
      'SynthUnconf B8 ₹99.00',
      array['quoted_mismatch'],
      7
    from generate_series(1, 51) as g(n)$q$;

  -- Capacity concurrency fixtures: 10 overlapping on 2099-06-01, 8 on
  -- 2099-06-08 and 3 on 2099-06-15 (all same start/end per day).
  execute $q$insert into public.calls
    (interaction_id, direction, purpose, started_at, ended_at, duration_sec, intent, outcome)
    select
      '20990601/cap-' || n, 'inbound', 'inbound',
      timestamptz '2099-06-01 10:00:00+05:30', timestamptz '2099-06-01 10:10:00+05:30',
      600, 'branch_info', 'info_given'
    from generate_series(1, 10) as g(n)$q$;

  execute $q$insert into public.calls
    (interaction_id, direction, purpose, started_at, ended_at, duration_sec, intent, outcome)
    select
      '20990608/cap-' || n, 'inbound', 'inbound',
      timestamptz '2099-06-08 10:00:00+05:30', timestamptz '2099-06-08 10:10:00+05:30',
      600, 'branch_info', 'info_given'
    from generate_series(1, 8) as g(n)$q$;

  execute $q$insert into public.calls
    (interaction_id, direction, purpose, started_at, ended_at, duration_sec, intent, outcome)
    select
      '20990615/cap-' || n, 'inbound', 'inbound',
      timestamptz '2099-06-15 10:00:00+05:30', timestamptz '2099-06-15 10:10:00+05:30',
      600, 'branch_info', 'info_given'
    from generate_series(1, 3) as g(n)$q$;

  raise notice 'PASS: synthetic Phase 8 reports fixtures created';
end
$$;

-- ----------------------------------------------------------------------------
-- 3. report_volume: IST half-open boundaries, zero-filled hours/weekdays,
--    busiest tie (earliest hour) and zero-call range.
-- ----------------------------------------------------------------------------
do $$
declare
  v_vol jsonb;
  v_zero jsonb;
  v_sum int;
  v_len int;
  v_dow_tue int;
  v_hour int;
  v_count int;
  v_expect int;
begin
  v_vol := public.report_volume(date '2099-03-10', date '2099-03-12');

  if (v_vol ->> 'from') = '2099-03-10'
     and (v_vol ->> 'to') = '2099-03-12'
     and v_vol ? 'generated_at'
     and (v_vol ->> 'total_calls')::int = 13 then
    raise notice 'PASS: report_volume totals and range fields (13 inbound calls)';
  else
    raise exception 'FAIL: report_volume totals wrong (%)', v_vol;
  end if;

  select jsonb_array_length(v_vol -> 'by_hour') into v_len;
  select coalesce(sum((e ->> 'count')::int), 0) into v_sum
    from jsonb_array_elements(v_vol -> 'by_hour') as e;
  if v_len = 24 and v_sum = 13 then
    raise notice 'PASS: report_volume by_hour has 24 zero-filled IST hours summing to total';
  else
    raise exception 'FAIL: by_hour length/sum wrong (% / %)', v_len, v_sum;
  end if;

  -- Every hour 0..23 in order, zero when no calls.
  select count(*)::int into v_count
    from jsonb_array_elements(v_vol -> 'by_hour') with ordinality as t(e, ord)
   where (e ->> 'hour')::int = ord - 1;
  if v_count = 24 then
    raise notice 'PASS: report_volume by_hour rows are ordered 0..23';
  else
    raise exception 'FAIL: by_hour rows order wrong (%)', v_count;
  end if;

  select (e ->> 'count')::int into v_count
    from jsonb_array_elements(v_vol -> 'by_hour') as e
   where (e ->> 'hour')::int = 0;
  if v_count = 1 then
    raise notice 'PASS: IST midnight call (00:00 IST) is included in the range';
  else
    raise exception 'FAIL: hour 0 count wrong (%)', v_count;
  end if;

  select (e ->> 'count')::int into v_count
    from jsonb_array_elements(v_vol -> 'by_hour') as e
   where (e ->> 'hour')::int = 9;
  if v_count = 2 then
    raise notice 'PASS: hour 9 IST count is 2';
  else
    raise exception 'FAIL: hour 9 count wrong (%)', v_count;
  end if;

  -- Next-day 00:00 IST call 1014 is excluded from the main range and included
  -- in its own day; before-range 23:59 IST call 1015 is included in 03-09.
  if (public.report_volume(date '2099-03-09', date '2099-03-09') ->> 'total_calls')::int = 1
     and (public.report_volume(date '2099-03-13', date '2099-03-13') ->> 'total_calls')::int = 1 then
    raise notice 'PASS: IST half-open day boundaries include 00:00 IST and exclude next-day 00:00 IST';
  else
    raise exception 'FAIL: IST boundary inclusion/exclusion wrong';
  end if;

  select jsonb_array_length(v_vol -> 'by_weekday') into v_len;
  select coalesce(sum((e ->> 'count')::int), 0) into v_sum
    from jsonb_array_elements(v_vol -> 'by_weekday') as e;
  if v_len = 7 and v_sum = 13 then
    raise notice 'PASS: report_volume by_weekday has 7 zero-filled rows summing to total';
  else
    raise exception 'FAIL: by_weekday length/sum wrong (% / %)', v_len, v_sum;
  end if;

  v_dow_tue := extract(dow from (date '2099-03-10')::timestamp)::int;
  select (e ->> 'count')::int into v_count
    from jsonb_array_elements(v_vol -> 'by_weekday') as e
   where (e ->> 'weekday')::int = v_dow_tue;
  if v_count = 4 then
    raise notice 'PASS: by_weekday maps 2099-03-10 calls to the expected IST weekday (4 calls)';
  else
    raise exception 'FAIL: weekday count for 2099-03-10 wrong (%)', v_count;
  end if;

  if (v_vol -> 'busiest' ->> 'hour')::int = 9
     and (v_vol -> 'busiest' ->> 'count')::int = 2 then
    raise notice 'PASS: busiest hour chooses earliest hour on a tie (09 IST, 2 calls)';
  else
    raise exception 'FAIL: busiest tie wrong (%)', v_vol -> 'busiest';
  end if;

  v_zero := public.report_volume(date '2099-05-01', date '2099-05-02');
  select coalesce(sum((e ->> 'count')::int), 0) into v_sum
    from jsonb_array_elements(v_zero -> 'by_hour') as e;
  if (v_zero ->> 'total_calls')::int = 0
     and jsonb_typeof(v_zero -> 'busiest') = 'null'
     and jsonb_array_length(v_zero -> 'by_hour') = 24
     and jsonb_array_length(v_zero -> 'by_weekday') = 7
     and v_sum = 0 then
    raise notice 'PASS: report_volume zero calls returns zero rows and null busiest';
  else
    raise exception 'FAIL: report_volume zero-call payload wrong (%)', v_zero;
  end if;

  if position('+9190000009' in v_vol::text) = 0
     and position('phone_e164' in v_vol::text) = 0
     and position('transcript' in v_vol::text) = 0
     and position('provider_cost' in v_vol::text) = 0
     and position('provider_margin' in v_vol::text) = 0 then
    raise notice 'PASS: report_volume payload has no phone/transcript/provider-cost fields';
  else
    raise exception 'FAIL: report_volume payload leaked forbidden fields (%)', v_vol;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 4. report_intents: canonical enum rows, unspecified/unknown grouping.
-- ----------------------------------------------------------------------------
do $$
declare
  v_intents jsonb;
  v_names text[];
  v_counts jsonb;
  v_count int;
begin
  v_intents := public.report_intents(date '2099-03-10', date '2099-03-12');
  if (v_intents ->> 'total_calls')::int = 13 then
    raise notice 'PASS: report_intents total_calls is 13';
  else
    raise exception 'FAIL: report_intents total wrong (%)', v_intents;
  end if;

  select array_agg(e ->> 'intent' order by ord) into v_names
    from jsonb_array_elements(v_intents -> 'intents') with ordinality as t(e, ord);
  if v_names = array[
    'branch_info', 'product_enquiry', 'price_enquiry', 'house_construction',
    'purchase_visit', 'callback_request', 'complaint', 'other', 'unspecified'
  ] then
    raise notice 'PASS: report_intents returns all canonical intent rows plus unspecified in order';
  else
    raise exception 'FAIL: report_intents rows wrong (%)', v_names;
  end if;

  select jsonb_object_agg(e ->> 'intent', (e ->> 'count')::int) into v_counts
    from jsonb_array_elements(v_intents -> 'intents') as e;
  if (v_counts ->> 'branch_info')::int = 2
     and (v_counts ->> 'product_enquiry')::int = 1
     and (v_counts ->> 'price_enquiry')::int = 1
     and (v_counts ->> 'house_construction')::int = 2
     and (v_counts ->> 'purchase_visit')::int = 1
     and (v_counts ->> 'callback_request')::int = 1
     and (v_counts ->> 'complaint')::int = 0
     and (v_counts ->> 'other')::int = 3
     and (v_counts ->> 'unspecified')::int = 2 then
    raise notice 'PASS: report_intents counts canonical/unknown/blank grouping';
  else
    raise exception 'FAIL: report_intents counts wrong (%)', v_counts;
  end if;

  if position('+9190000009' in v_intents::text) = 0
     and position('provider_cost' in v_intents::text) = 0 then
    raise notice 'PASS: report_intents payload has no PII/provider-cost fields';
  else
    raise exception 'FAIL: report_intents payload leaked forbidden fields';
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 5. report_products: brands, quoted mismatch helper/list, estimates,
--    outside list, visits, and cap fixtures.
-- ----------------------------------------------------------------------------
do $$
declare
  v_products jsonb;
  v_apr jsonb;
  v_brands jsonb;
  v_mismatches jsonb;
  v_visit text;
  v_place text;
  v_count int;
begin
  if public.phase8_quoted_mismatch_reason('') is null
     and public.phase8_quoted_mismatch_reason('hello world no catalog mention') is null
     and public.phase8_quoted_mismatch_reason('SynthSeries A8 ₹4,321.99') is null
     and public.phase8_quoted_mismatch_reason('SynthSeries A8 4321.99') is null
     and public.phase8_quoted_mismatch_reason('SynthSeries A8 ₹9,999.99') = 'quoted_amount_not_published'
     and public.phase8_quoted_mismatch_reason('SynthUnconf B8 ₹99.00') = 'quoted_item_unconfirmed_or_unitless'
     and public.phase8_quoted_mismatch_reason('SynthUnitless C8 ₹111.11') = 'quoted_item_unconfirmed_or_unitless' then
    raise notice 'PASS: phase8_quoted_mismatch_reason returns both reason codes and null';
  else
    raise exception 'FAIL: phase8_quoted_mismatch_reason wrong';
  end if;

  v_products := public.report_products(date '2099-03-10', date '2099-03-12');

  v_brands := v_products -> 'brands';
  if jsonb_array_length(v_brands) = 1
     and (v_brands -> 0 ->> 'brand') = 'SynthBrandP8'
     and (v_brands -> 0 ->> 'series') = 'SynthSeriesP8'
     and (v_brands -> 0 ->> 'product_category') = 'switches'
     and (v_brands -> 0 ->> 'count')::int = 2 then
    raise notice 'PASS: report_products brands grouped and counted highest first';
  else
    raise exception 'FAIL: report_products brands wrong (%)', v_brands;
  end if;

  if (v_products -> 'price' ->> 'price_enquiries')::int = 1
     and (v_products -> 'price' ->> 'quoted_calls')::int = 3
     and (v_products -> 'price' ->> 'mismatch_count')::int = 3 then
    raise notice 'PASS: report_products price counts (enquiries 1, quoted 3, mismatches 3)';
  else
    raise exception 'FAIL: report_products price counts wrong (%)', v_products -> 'price';
  end if;

  v_mismatches := v_products -> 'mismatches';
  if jsonb_array_length(v_mismatches) = 3
     and (v_mismatches -> 0 ->> 'call_id') = '00000000-0000-4000-8000-000000001008'
     and (v_mismatches -> 0 ->> 'reason') = 'quoted_item_unconfirmed_or_unitless'
     and (v_mismatches -> 0 ->> 'catalog_version')::int = 7
     and (v_mismatches -> 1 ->> 'call_id') = '00000000-0000-4000-8000-000000001005'
     and (v_mismatches -> 1 ->> 'reason') = 'quoted_amount_not_published'
     and (v_mismatches -> 2 ->> 'call_id') = '00000000-0000-4000-8000-000000001003'
     and jsonb_typeof(v_mismatches -> 2 -> 'reason') = 'null' then
    raise notice 'PASS: report_products mismatches newest first with reason per call';
  else
    raise exception 'FAIL: report_products mismatches wrong (%)', v_mismatches;
  end if;

  if (v_products -> 'estimates' ->> 'inside_vizag')::int = 1
     and (v_products -> 'estimates' ->> 'outside_vizag')::int = 1
     and (v_products -> 'estimates' ->> 'unknown')::int = 1
     and (v_products -> 'estimates' ->> 'not_recorded')::int = 1 then
    raise notice 'PASS: report_products estimates counts all four categories';
  else
    raise exception 'FAIL: report_products estimates wrong (%)', v_products -> 'estimates';
  end if;

  if jsonb_array_length(v_products -> 'outside_estimates') = 1
     and (v_products -> 'outside_estimates' -> 0 ->> 'call_id') = '00000000-0000-4000-8000-000000001004'
     and (v_products -> 'outside_estimates' -> 0 ->> 'place') = 'Synth Place 9'
     and (v_products -> 'outside_estimates' -> 0 ->> 'requirements') = 'Synth Requirements 9'
     and (v_products -> 'outside_estimates' -> 0 ->> 'contact_id') = '00000000-0000-4000-8000-000000000904' then
    raise notice 'PASS: report_products outside_estimates lists outside-Vizag estimate with place/requirements/contact';
  else
    raise exception 'FAIL: report_products outside_estimates wrong (%)', v_products -> 'outside_estimates';
  end if;

  if jsonb_array_length(v_products -> 'visits') = 2
     and (v_products -> 'visits' -> 0 ->> 'visit_branch') = 'head_office'
     and (v_products -> 'visits' -> 0 ->> 'count')::int = 1
     and (v_products -> 'visits' -> 1 ->> 'visit_branch') = 'not_specified'
     and (v_products -> 'visits' -> 1 ->> 'count')::int = 1 then
    raise notice 'PASS: report_products visits trim branches and map blanks to not_specified';
  else
    raise exception 'FAIL: report_products visits wrong (%)', v_products -> 'visits';
  end if;

  -- 51-row cap range: top 50 brands, latest 50 mismatches/outside estimates.
  v_apr := public.report_products(date '2099-04-01', date '2099-04-01');
  if jsonb_array_length(v_apr -> 'brands') = 50
     and (v_apr -> 'brands' -> 0 ->> 'series') = 'SynthCapSeries 01'
     and (v_apr -> 'price' ->> 'quoted_calls')::int = 51
     and (v_apr -> 'price' ->> 'mismatch_count')::int = 51
     and (v_apr -> 'estimates' ->> 'outside_vizag')::int = 51 then
    raise notice 'PASS: report_products brand cap 50 and Apr counts (51 quoted/mismatch/outside)';
  else
    raise exception 'FAIL: report_products Apr counts/cap wrong (%)', v_apr -> 'brands';
  end if;

  if jsonb_array_length(v_apr -> 'mismatches') = 50
     and jsonb_array_length(v_apr -> 'outside_estimates') = 50
     and jsonb_array_length(v_apr -> 'brands') = 50
     and (v_apr -> 'outside_estimates' -> 0 ->> 'place') = 'Synth Place 51'
     and (v_apr -> 'outside_estimates' -> 49 ->> 'place') = 'Synth Place 2'
     and (v_apr -> 'mismatches' -> 0 ->> 'reason') = 'quoted_item_unconfirmed_or_unitless' then
    raise notice 'PASS: mismatches/outside_estimates/brands latest 50 newest first';
  else
    raise exception 'FAIL: report_products cap newest ordering wrong';
  end if;

  if position('+9190000009' in v_products::text) = 0
     and position('phone_e164' in v_products::text) = 0
     and position('transcript' in v_products::text) = 0
     and position('"variables"' in v_products::text) = 0
     and position('provider_cost' in v_products::text) = 0 then
    raise notice 'PASS: report_products payload has no phone/transcript/variables/provider-cost fields';
  else
    raise exception 'FAIL: report_products payload leaked forbidden fields';
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 6. report_outcomes: outcomes, daily groups, AHT, sentiment, repeat, cost
--    and zero-call range.
-- ----------------------------------------------------------------------------
do $$
declare
  v_out jsonb;
  v_zero jsonb;
  v_counts jsonb;
  v_day jsonb;
  v_daily jsonb;
  v_count int;
begin
  v_out := public.report_outcomes(date '2099-03-10', date '2099-03-12');

  select jsonb_object_agg(e ->> 'outcome', (e ->> 'count')::int) into v_counts
    from jsonb_array_elements(v_out -> 'outcomes') as e;
  if jsonb_array_length(v_out -> 'outcomes') = 10
     and (v_counts ->> 'info_given')::int = 4
     and (v_counts ->> 'ticket_created')::int = 1
     and (v_counts ->> 'callback_requested')::int = 1
     and (v_counts ->> 'visit_planned')::int = 1
     and (v_counts ->> 'transferred')::int = 1
     and (v_counts ->> 'message_taken')::int = 1
     and (v_counts ->> 'abandoned')::int = 1
     and (v_counts ->> 'spam')::int = 1
     and (v_counts ->> 'other')::int = 1
     and (v_counts ->> 'unspecified')::int = 1 then
    raise notice 'PASS: report_outcomes returns all canonical outcomes plus unspecified';
  else
    raise exception 'FAIL: report_outcomes outcomes wrong (%)', v_out -> 'outcomes';
  end if;

  if jsonb_array_length(v_out -> 'outcome_groups_by_day') = 3
     and (v_out -> 'outcome_groups_by_day' -> 0 ->> 'date') = '2099-03-10'
     and (v_out -> 'outcome_groups_by_day' -> 0 ->> 'handled_by_ai')::int = 2
     and (v_out -> 'outcome_groups_by_day' -> 0 ->> 'request')::int = 1
     and (v_out -> 'outcome_groups_by_day' -> 0 ->> 'handed_over')::int = 1
     and (v_out -> 'outcome_groups_by_day' -> 0 ->> 'cut_off')::int = 0
     and (v_out -> 'outcome_groups_by_day' -> 1 ->> 'date') = '2099-03-11'
     and (v_out -> 'outcome_groups_by_day' -> 1 ->> 'handled_by_ai')::int = 2
     and (v_out -> 'outcome_groups_by_day' -> 1 ->> 'request')::int = 0
     and (v_out -> 'outcome_groups_by_day' -> 1 ->> 'handed_over')::int = 0
     and (v_out -> 'outcome_groups_by_day' -> 1 ->> 'cut_off')::int = 2
     and (v_out -> 'outcome_groups_by_day' -> 2 ->> 'date') = '2099-03-12'
     and (v_out -> 'outcome_groups_by_day' -> 2 ->> 'handled_by_ai')::int = 4
     and (v_out -> 'outcome_groups_by_day' -> 2 ->> 'request')::int = 1
     and (v_out -> 'outcome_groups_by_day' -> 2 ->> 'handed_over')::int = 0
     and (v_out -> 'outcome_groups_by_day' -> 2 ->> 'cut_off')::int = 0 then
    raise notice 'PASS: report_outcomes per-day groups map all outcomes correctly';
  else
    raise exception 'FAIL: report_outcomes day groups wrong (%)', v_out -> 'outcome_groups_by_day';
  end if;

  if (v_out -> 'aht' ->> 'included_calls')::int = 9
     and (v_out -> 'aht' ->> 'total_duration_sec')::numeric = 2670
     and round((v_out -> 'aht' ->> 'average_sec')::numeric, 2) = 296.67 then
    raise notice 'PASS: report_outcomes AHT excludes abandoned/spam/null-outcome/zero-duration calls';
  else
    raise exception 'FAIL: report_outcomes AHT wrong (%)', v_out -> 'aht';
  end if;

  select jsonb_object_agg(e ->> 'sentiment', (e ->> 'count')::int) into v_counts
    from jsonb_array_elements(v_out -> 'sentiment') as e;
  if jsonb_array_length(v_out -> 'sentiment') = 4
     and (v_counts ->> 'positive')::int = 3
     and (v_counts ->> 'neutral')::int = 4
     and (v_counts ->> 'negative')::int = 2
     and (v_counts ->> 'unspecified')::int = 4 then
    raise notice 'PASS: report_outcomes sentiment rows include canonical and unspecified';
  else
    raise exception 'FAIL: report_outcomes sentiment wrong (%)', v_counts;
  end if;

  if (v_out -> 'repeat' ->> 'repeat_callers')::int = 3
     and (v_out -> 'repeat' ->> 'calls_from_repeat_callers')::int = 7
     and (v_out -> 'repeat' ->> 'total_callers')::int = 3 then
    raise notice 'PASS: report_outcomes repeat callers exclude null-phone contacts';
  else
    raise exception 'FAIL: report_outcomes repeat wrong (%)', v_out -> 'repeat';
  end if;

  v_daily := v_out -> 'cost' -> 'daily_spend';
  if (v_out -> 'cost' ->> 'avg_charge')::numeric = 10
     and (v_out -> 'cost' ->> 'total_charge')::numeric = 60
     and (v_out -> 'cost' ->> 'billed_calls')::int = 6
     and (v_out -> 'cost' ->> 'billed_minutes')::int = 15
     and (v_out -> 'cost' ->> 'unbilled_calls')::int = 8
     and jsonb_array_length(v_daily) = 3
     and (v_daily -> 0 ->> 'date') = '2099-03-10'
     and (v_daily -> 0 ->> 'amount')::numeric = 28
     and (v_daily -> 0 ->> 'billed_calls')::int = 4
     and (v_daily -> 0 ->> 'avg_charge')::numeric = 7
     and (v_daily -> 1 ->> 'date') = '2099-03-11'
     and (v_daily -> 1 ->> 'amount')::numeric = 20
     and (v_daily -> 1 ->> 'billed_calls')::int = 1
     and (v_daily -> 1 ->> 'avg_charge')::numeric = 20
     and (v_daily -> 2 ->> 'date') = '2099-03-12'
     and (v_daily -> 2 ->> 'amount')::numeric = 12
     and (v_daily -> 2 ->> 'billed_calls')::int = 1
     and (v_daily -> 2 ->> 'avg_charge')::numeric = 12 then
    raise notice 'PASS: report_outcomes cost uses absolute usage amounts for inbound and outbound calls';
  else
    raise exception 'FAIL: report_outcomes cost wrong (%)', v_out -> 'cost';
  end if;

  -- Zero-call range (two days) gives zero rows and null averages.
  v_zero := public.report_outcomes(date '2099-05-01', date '2099-05-02');
  if jsonb_array_length(v_zero -> 'outcome_groups_by_day') = 2
     and (v_zero -> 'outcome_groups_by_day' -> 0 ->> 'date') = '2099-05-01'
     and (v_zero -> 'outcome_groups_by_day' -> 0 ->> 'handled_by_ai')::int = 0
     and (v_zero -> 'aht' ->> 'included_calls')::int = 0
     and jsonb_typeof(v_zero -> 'aht' -> 'average_sec') = 'null'
     and (v_zero -> 'repeat' ->> 'total_callers')::int = 0
     and (v_zero -> 'cost' ->> 'billed_calls')::int = 0
     and (v_zero -> 'cost' ->> 'unbilled_calls')::int = 0
     and jsonb_typeof(v_zero -> 'cost' -> 'avg_charge') = 'null'
     and jsonb_array_length(v_zero -> 'cost' -> 'daily_spend') = 2
     and jsonb_typeof(v_zero -> 'cost' -> 'daily_spend' -> 0 -> 'avg_charge') = 'null'
     and (v_zero -> 'cost' -> 'daily_spend' -> 1 ->> 'amount')::numeric = 0 then
    raise notice 'PASS: report_outcomes zero range includes zero-filled day rows and null averages';
  else
    raise exception 'FAIL: report_outcomes zero range wrong (%)', v_zero;
  end if;

  if position('+9190000009' in v_out::text) = 0
     and position('phone_e164' in v_out::text) = 0
     and position('transcript' in v_out::text) = 0
     and position('provider_cost' in v_out::text) = 0
     and position('provider_margin' in v_out::text) = 0 then
    raise notice 'PASS: report_outcomes payload has no phone/transcript/provider-cost fields';
  else
    raise exception 'FAIL: report_outcomes payload leaked forbidden fields';
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 7. report_unanswered: grouping, latest fields, order/tie, zero range.
-- ----------------------------------------------------------------------------
do $$
declare
  v_unanswered jsonb;
  v_tie jsonb;
  v_zero jsonb;
begin
  v_unanswered := public.report_unanswered(date '2099-03-10', date '2099-03-12');
  if (v_unanswered ->> 'total')::int = 2
     and jsonb_array_length(v_unanswered -> 'groups') = 2
     and (v_unanswered -> 'groups' -> 0 ->> 'question') = 'Synth question one?'
     and (v_unanswered -> 'groups' -> 0 ->> 'count')::int = 3
     and (v_unanswered -> 'groups' -> 0 ->> 'latest_call_id') = '00000000-0000-4000-8000-000000001003'
     and (v_unanswered -> 'groups' -> 0 ->> 'latest_contact_id') = '00000000-0000-4000-8000-000000000902'
     and (v_unanswered -> 'groups' -> 0 ->> 'intent') = 'price_enquiry'
     and (v_unanswered -> 'groups' -> 0 ->> 'brand') = 'SynthBrandP8'
     and (v_unanswered -> 'groups' -> 0 ->> 'series') = 'SynthSeriesP8'
     and (v_unanswered -> 'groups' -> 0 ->> 'last_seen')::timestamptz = timestamptz '2099-03-10 09:45:00+05:30'
     and (v_unanswered -> 'groups' -> 1 ->> 'question') = 'Synth question two?'
     and (v_unanswered -> 'groups' -> 1 ->> 'count')::int = 2
     and (v_unanswered -> 'groups' -> 1 ->> 'latest_call_id') = '00000000-0000-4000-8000-000000001009'
     and (v_unanswered -> 'groups' -> 1 ->> 'latest_contact_id') = '00000000-0000-4000-8000-000000000902'
     and (v_unanswered -> 'groups' -> 1 ->> 'intent') = 'callback_request'
     and (v_unanswered -> 'groups' -> 1 ->> 'brand') = ''
     and (v_unanswered -> 'groups' -> 1 ->> 'series') = '' then
    raise notice 'PASS: report_unanswered groups trimmed questions and latest call fields';
  else
    raise exception 'FAIL: report_unanswered payload wrong (%)', v_unanswered;
  end if;

  v_tie := public.report_unanswered(date '2099-08-01', date '2099-08-01');
  if (v_tie ->> 'total')::int = 2
     and (v_tie -> 'groups' -> 0 ->> 'question') = 'Tie question B?'
     and (v_tie -> 'groups' -> 1 ->> 'question') = 'Tie question A?' then
    raise notice 'PASS: report_unanswered orders equal counts by latest last_seen first';
  else
    raise exception 'FAIL: report_unanswered tie order wrong (%)', v_tie;
  end if;

  v_zero := public.report_unanswered(date '2099-05-01', date '2099-05-02');
  if (v_zero ->> 'total')::int = 0
     and jsonb_array_length(v_zero -> 'groups') = 0 then
    raise notice 'PASS: report_unanswered zero range returns empty groups';
  else
    raise exception 'FAIL: report_unanswered zero range wrong (%)', v_zero;
  end if;

  if position('+9190000009' in v_unanswered::text) = 0
     and position('phone_e164' in v_unanswered::text) = 0
     and position('provider_cost' in v_unanswered::text) = 0 then
    raise notice 'PASS: report_unanswered payload has no phone/provider-cost fields';
  else
    raise exception 'FAIL: report_unanswered payload leaked forbidden fields';
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 8. report_capacity: limit null behavior, peak overlap, daily peaks
--    including a call spanning IST midnight, 70 percent threshold statuses,
--    limit 4 threshold 2.8 boundary, 8 Monday-Sunday weeks and zero range.
-- ----------------------------------------------------------------------------
do $$
declare
  v_cap jsonb;
  v_peak jsonb;
  v_weeks jsonb;
  v_week jsonb;
  v_i int;
  v_prev_start date;
begin
  execute $q$update public.settings set purchased_concurrency_limit = null where id = 1$q$;
  v_cap := public.report_capacity(date '2099-03-10', date '2099-03-12');
  v_peak := v_cap -> 'peak';

  if (v_peak ->> 'concurrent')::int = 2
     and (v_peak ->> 'hour')::int = 10
     and (v_peak ->> 'at')::timestamptz = timestamptz '2099-03-12 10:01:00+05:30' then
    raise notice 'PASS: report_capacity peak concurrent calls = 2 at 10:01 IST';
  else
    raise exception 'FAIL: report_capacity peak wrong (%)', v_peak;
  end if;

  if (v_cap ->> 'threshold_percent')::int = 70
     and jsonb_typeof(v_cap -> 'limit') = 'null'
     and jsonb_typeof(v_cap -> 'threshold_value') = 'null' then
    raise notice 'PASS: unpurchased limit returns limit null and threshold_value null with 70 percent';
  else
    raise exception 'FAIL: report_capacity null limit wrong (%)', v_cap;
  end if;

  if jsonb_array_length(v_cap -> 'daily_peaks') = 3
     and (v_cap -> 'daily_peaks' -> 0 ->> 'date') = '2099-03-10'
     and (v_cap -> 'daily_peaks' -> 0 ->> 'peak_concurrent')::int = 1
     and (v_cap -> 'daily_peaks' -> 1 ->> 'date') = '2099-03-11'
     and (v_cap -> 'daily_peaks' -> 1 ->> 'peak_concurrent')::int = 1
     and (v_cap -> 'daily_peaks' -> 2 ->> 'date') = '2099-03-12'
     and (v_cap -> 'daily_peaks' -> 2 ->> 'peak_concurrent')::int = 2 then
    raise notice 'PASS: report_capacity daily_peaks zero-filled per IST day with overlap on 03-12';
  else
    raise exception 'FAIL: report_capacity daily_peaks wrong (%)', v_cap -> 'daily_peaks';
  end if;

  v_weeks := v_cap -> 'weeks';
  if jsonb_array_length(v_weeks) = 8
     and (v_weeks -> 0 ->> 'week_start') = '2099-01-19'
     and (v_weeks -> 7 ->> 'week_start') = '2099-03-09'
     and (v_weeks -> 7 ->> 'week_end') = '2099-03-15'
     and (v_weeks -> 7 ->> 'peak_concurrent')::int = 2
     and (v_weeks -> 7 ->> 'peak_at')::timestamptz = timestamptz '2099-03-12 10:01:00+05:30'
     and (v_weeks -> 7 ->> 'peak_hour')::int = 10
     and (v_weeks -> 0 ->> 'peak_concurrent')::int = 0
     and jsonb_typeof(v_weeks -> 0 -> 'peak_at') = 'null'
     and jsonb_typeof(v_weeks -> 0 -> 'peak_hour') = 'null' then
    raise notice 'PASS: report_capacity weeks are 8 ISO Monday-Sunday weeks oldest first ending with the To week';
  else
    raise exception 'FAIL: report_capacity weeks wrong (%)', v_weeks;
  end if;

  -- Each week_end is week_start + 6 days and dates ascend.
  v_prev_start := null;
  for v_i in 0..7 loop
    v_week := v_weeks -> v_i;
    if (v_week ->> 'week_end')::date <> (v_week ->> 'week_start')::date + 6 then
      raise exception 'FAIL: week_end is not week_start + 6 days (%)', v_week;
    end if;
    if v_prev_start is not null and (v_week ->> 'week_start')::date <= v_prev_start then
      raise exception 'FAIL: weeks are not ascending (%)', v_week;
    end if;
    v_prev_start := (v_week ->> 'week_start')::date;
    if (v_week ->> 'status') <> 'unconfigured' then
      raise exception 'FAIL: week status should be unconfigured when limit null (%)', v_week;
    end if;
  end loop;
  raise notice 'PASS: report_capacity weeks ascend Monday-Sunday and are unconfigured when limit null';

  -- Limit 10 -> threshold 7; peak 2 => within.
  execute $q$update public.settings set purchased_concurrency_limit = 10 where id = 1$q$;
  v_cap := public.report_capacity(date '2099-03-10', date '2099-03-12');
  if (v_cap -> 'limit' ->> 'purchased')::int = 10
     and (v_cap ->> 'threshold_value')::numeric = 7
     and (v_cap -> 'weeks' -> 7 ->> 'status') = 'within'
     and (v_cap -> 'weeks' -> 0 ->> 'status') = 'within' then
    raise notice 'PASS: limit 10 gives threshold 7 and within status for peak 2';
  else
    raise exception 'FAIL: limit 10 threshold/status wrong (%)', v_cap;
  end if;

  -- Limit 4 -> threshold 2.8; peak 2 => within (just below boundary).
  execute $q$update public.settings set purchased_concurrency_limit = 4 where id = 1$q$;
  v_cap := public.report_capacity(date '2099-03-10', date '2099-03-12');
  if (v_cap -> 'limit' ->> 'purchased')::int = 4
     and (v_cap ->> 'threshold_value')::numeric = 2.8
     and (v_cap -> 'weeks' -> 7 ->> 'status') = 'within' then
    raise notice 'PASS: limit 4 gives threshold 2.8 boundary and within status for peak 2';
  else
    raise exception 'FAIL: limit 4 threshold boundary wrong (%)', v_cap;
  end if;

  -- Boundary from below: limit 4 threshold 2.8 with peak 3 => near.
  v_cap := public.report_capacity(date '2099-06-15', date '2099-06-15');
  if (v_cap -> 'peak' ->> 'concurrent')::int = 3
     and (v_cap -> 'weeks' -> 7 ->> 'status') = 'near' then
    raise notice 'PASS: peak 3 with limit 4 threshold 2.8 is near';
  else
    raise exception 'FAIL: limit 4 peak 3 status wrong (%)', v_cap;
  end if;

  -- Limit 10 with peak 8 => near (>= 7, < 10).
  execute $q$update public.settings set purchased_concurrency_limit = 10 where id = 1$q$;
  v_cap := public.report_capacity(date '2099-06-08', date '2099-06-08');
  if (v_cap -> 'peak' ->> 'concurrent')::int = 8
     and (v_cap -> 'weeks' -> 7 ->> 'status') = 'near' then
    raise notice 'PASS: limit 10 gives threshold 7 and near status for peak 8';
  else
    raise exception 'FAIL: limit 10 peak 8 near status wrong (%)', v_cap;
  end if;

  -- Limit 10 with peak 10 => at_limit (>= limit).
  v_cap := public.report_capacity(date '2099-06-01', date '2099-06-01');
  if (v_cap -> 'peak' ->> 'concurrent')::int = 10
     and (v_cap -> 'weeks' -> 7 ->> 'status') = 'at_limit' then
    raise notice 'PASS: limit 10 gives at_limit status for peak 10';
  else
    raise exception 'FAIL: limit 10 peak 10 at_limit status wrong (%)', v_cap;
  end if;

  -- Call spanning IST midnight is counted in the next day's peak at 00:00.
  v_cap := public.report_capacity(date '2099-03-21', date '2099-03-21');
  if (v_cap -> 'peak' ->> 'concurrent')::int = 1
     and (v_cap -> 'peak' ->> 'hour')::int = 0
     and (v_cap -> 'peak' ->> 'at')::timestamptz = timestamptz '2099-03-21 00:00:00+05:30'
     and (v_cap -> 'daily_peaks' -> 0 ->> 'peak_concurrent')::int = 1 then
    raise notice 'PASS: call spanning IST midnight counts in the next day peak';
  else
    raise exception 'FAIL: spanning-midnight peak wrong (%)', v_cap;
  end if;

  -- Zero-call range: peak null, daily zero rows, weeks still 8.
  v_cap := public.report_capacity(date '2099-05-01', date '2099-05-02');
  if jsonb_typeof(v_cap -> 'peak') = 'null'
     and jsonb_array_length(v_cap -> 'daily_peaks') = 2
     and (v_cap -> 'daily_peaks' -> 0 ->> 'peak_concurrent')::int = 0
     and (v_cap -> 'daily_peaks' -> 1 ->> 'peak_concurrent')::int = 0
     and jsonb_array_length(v_cap -> 'weeks') = 8 then
    raise notice 'PASS: report_capacity zero range returns peak null and zero daily peaks';
  else
    raise exception 'FAIL: report_capacity zero range wrong (%)', v_cap;
  end if;

  if position('+9190000009' in v_cap::text) = 0
     and position('phone_e164' in v_cap::text) = 0
     and position('provider_cost' in v_cap::text) = 0 then
    raise notice 'PASS: report_capacity payload has no phone/provider-cost fields';
  else
    raise exception 'FAIL: report_capacity payload leaked forbidden fields';
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 9. Final sweep: every report payload stays free of phone numbers,
--    transcripts, raw variables and provider cost/margin keys.
-- ----------------------------------------------------------------------------
do $$
declare
  v_payload jsonb;
begin
  v_payload := public.report_volume(date '2099-03-10', date '2099-03-12');
  if position('+9190000009' in v_payload::text) > 0
     or position('transcript' in v_payload::text) > 0
     or position('provider_cost' in v_payload::text) > 0
     or position('provider_margin' in v_payload::text) > 0 then
    raise exception 'FAIL: volume payload leaked forbidden data';
  end if;

  v_payload := public.report_intents(date '2099-03-10', date '2099-03-12');
  if position('+9190000009' in v_payload::text) > 0
     or position('transcript' in v_payload::text) > 0
     or position('provider_cost' in v_payload::text) > 0 then
    raise exception 'FAIL: intents payload leaked forbidden data';
  end if;

  v_payload := public.report_products(date '2099-03-10', date '2099-03-12');
  if position('+9190000009' in v_payload::text) > 0
     or position('transcript' in v_payload::text) > 0
     or position('"variables"' in v_payload::text) > 0
     or position('provider_cost' in v_payload::text) > 0 then
    raise exception 'FAIL: products payload leaked forbidden data';
  end if;

  v_payload := public.report_outcomes(date '2099-03-10', date '2099-03-12');
  if position('+9190000009' in v_payload::text) > 0
     or position('transcript' in v_payload::text) > 0
     or position('provider_cost' in v_payload::text) > 0
     or position('provider_margin' in v_payload::text) > 0 then
    raise exception 'FAIL: outcomes payload leaked forbidden data';
  end if;

  v_payload := public.report_unanswered(date '2099-03-10', date '2099-03-12');
  if position('+9190000009' in v_payload::text) > 0
     or position('provider_cost' in v_payload::text) > 0 then
    raise exception 'FAIL: unanswered payload leaked forbidden data';
  end if;

  v_payload := public.report_capacity(date '2099-03-10', date '2099-03-12');
  if position('+9190000009' in v_payload::text) > 0
     or position('provider_cost' in v_payload::text) > 0 then
    raise exception 'FAIL: capacity payload leaked forbidden data';
  end if;

  raise notice 'PASS: all Phase 8 report payloads exclude phone/transcript/variables/provider-cost/margin data';
end
$$;

rollback;

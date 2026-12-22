-- ============================================================================
-- 019_phase8_reports.sql
-- Phase 8 - Safety-Net Jobs, Wallet & Billing, Reports & Alerts
-- Paste order: 19 (run after 018_phase8_jobs_alerts.sql; frozen 001-018 are
-- unchanged - no earlier migration is edited)
--
-- NEW migration after Plan 08-02's 018. Defines the reports database contract
-- consumed by the six browser-facing report-* Edge Functions and the /reports
-- screen (UI-12, PIPE-15, OPS-03, PRIV-04):
--
--   1. Additive settings column (re-runnable):
--        settings.purchased_concurrency_limit int null default null
--      No new authenticated settings SELECT grant is needed (or added): the
--      report functions read the single settings row as SECURITY DEFINER.
--
--   2. SECURITY DEFINER report aggregate RPCs with pinned search_path = '',
--      schema-qualified references and EXECUTE granted ONLY to service_role
--      (revoked from public, anon and authenticated):
--        public.report_volume(p_from date, p_to date) -> jsonb
--        public.report_intents(p_from date, p_to date) -> jsonb
--        public.report_products(p_from date, p_to date) -> jsonb
--        public.report_outcomes(p_from date, p_to date) -> jsonb
--        public.report_unanswered(p_from date, p_to date) -> jsonb
--        public.report_capacity(p_from date, p_to date) -> jsonb
--      Every report validates p_from/p_to are present, p_from is on or before
--      p_to and the range covers at most 366 IST calendar days (including both
--      endpoints); anything else raises invalid_range. IST calendar days are
--      converted to UTC half-open boundaries with Asia/Kolkata:
--        [ (p_from::timestamp at time zone 'Asia/Kolkata'),
--          ((p_to + 1)::timestamp at time zone 'Asia/Kolkata') )
--      Inbound calls are counted by started_at in that half-open range (call
--      cost includes both inbound and outbound calls). Responses carry no
--      phone numbers, transcripts, variables, raw payloads or provider
--      cost/margin fields.
--
--   3. Quoted-price mismatch helper (PIPE-15):
--        public.phase8_quoted_mismatch_reason(p_quoted text) -> text
--      Deterministic and read-only over catalog_items public columns only.
--      An eligible row is needs_confirmation false, active not false, numeric
--      positive price and nonblank price_unit. Mention matching is a
--      case-insensitive trimmed brand/series substring check. Returns
--      quoted_item_unconfirmed_or_unitless when the quote mentions an
--      ineligible/unconfirmed/unitless catalog name not covered by an
--      eligible row, quoted_amount_not_published when an extracted currency
--      amount does not match an eligible catalog price to 2 decimals, and
--      null otherwise.
--
--   4. Capacity overlap helper (OPS-03):
--        public.phase8_capacity_peak(p_from timestamptz, p_to timestamptz)
--          -> jsonb { peak_concurrent, peak_at, peak_hour }
--      Internal service-role-only SECURITY DEFINER helper. Candidate instants
--      are the window start plus each overlapping inbound call start within
--      the window; a call counts at an instant when started_at <= instant and
--      its effective end > instant, only for positive-length intervals. The
--      effective end is ended_at when set, else started_at + duration_sec
--      when duration_sec > 0, else p_to for an ongoing row with ended_at null
--      (so null-ended live/unknown-end rows count through the window end and
--      never collapse to zero length). Limitation: the only call INSERT path
--      (migration 011 apply_inbound_result) writes a call row after the call
--      result is applied, so genuinely in-progress calls are not present in
--      public.calls until then; peak reads of completed/ongoing rows are
--      still bounded by the call data the schema records. Peak is the maximum
--      count with the earliest instant on ties; peak_hour is the IST hour of
--      peak_at. Null peak fields when no overlapping positive-length call
--      exists. report_capacity compares peaks with 70 percent of
--      settings.purchased_concurrency_limit (status within/near/at_limit) and
--      reports unconfigured when the limit is null, never inventing a limit.
--
-- Security: every function here is SECURITY DEFINER with pinned
-- search_path = '' and schema-qualified references. EXECUTE is revoked from
-- public, anon and authenticated and granted ONLY to service_role. No
-- authenticated write/read grants, RLS policy changes, views, tables,
-- triggers or pg_cron schedules are created here. No provider cost or margin
-- column or field exists anywhere, no secret literals appear here and no
-- phone numbers, transcripts or raw payloads are returned.
--
-- Re-runnable: ADD COLUMN IF NOT EXISTS, CREATE OR REPLACE FUNCTION and
-- REVOKE/GRANT statements are idempotent. PG15-17 compatible.
--
-- Expected result: "Success. No rows returned" on a fresh project. Re-running
-- the file also succeeds (NOTICEs only).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Step 1: nullable purchased concurrency limit setting (OPS-03)
-- ----------------------------------------------------------------------------
alter table public.settings add column if not exists purchased_concurrency_limit int;

-- ----------------------------------------------------------------------------
-- Step 2: quoted-price mismatch reason helper (PIPE-15)
-- Deterministic, read-only, uses only catalog_items public columns.
-- ----------------------------------------------------------------------------
create or replace function public.phase8_quoted_mismatch_reason(p_quoted text)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_quote text := btrim(coalesce(p_quoted, ''));
  v_quote_lower text;
  v_row record;
  v_name text;
  v_name_lower text;
  v_mentions_known boolean := false;
  v_unconfirmed boolean := false;
  v_raw text;
  v_cents bigint;
  v_amount_cents bigint[] := '{}'::bigint[];
  v_eligible_cents bigint[] := '{}'::bigint[];
  v_eligible_names text[] := '{}'::text[];
  v_all_names text[] := '{}'::text[];
  v_eligible boolean;
  v_brand text;
  v_series text;
  v_cents_value bigint;
begin
  if v_quote = '' then
    return null;
  end if;
  v_quote_lower := lower(v_quote);

  -- Collect all catalog names (brand + series, trimmed, nonblank) and the
  -- eligible price cents for rows that are confirmed, active, positive-priced
  -- and unit-bearing.
  for v_row in
    select c.brand, c.series, c.price, c.price_unit,
           c.needs_confirmation, c.active
      from public.catalog_items c
  loop
    v_brand := btrim(coalesce(v_row.brand, ''));
    v_series := btrim(coalesce(v_row.series, ''));

    v_eligible := (v_row.needs_confirmation = false)
      and (v_row.active is not false)
      and (v_row.price is not null and v_row.price > 0)
      and (v_row.price_unit is not null and btrim(v_row.price_unit) <> '');

    if v_brand <> '' then
      v_all_names := array_append(v_all_names, lower(v_brand));
      if v_eligible then
        v_eligible_names := array_append(v_eligible_names, lower(v_brand));
      end if;
    end if;
    if v_series <> '' then
      v_all_names := array_append(v_all_names, lower(v_series));
      if v_eligible then
        v_eligible_names := array_append(v_eligible_names, lower(v_series));
      end if;
    end if;

    if v_eligible then
      v_cents_value := round(v_row.price * 100)::bigint;
      if not (v_cents_value = any (v_eligible_cents)) then
        v_eligible_cents := array_append(v_eligible_cents, v_cents_value);
      end if;
    end if;
  end loop;

  -- Ineligible names mentioned in the quote that are not covered by any
  -- eligible name flag as unconfirmed/unitless.
  for v_row in
    select c.brand, c.series, c.price, c.price_unit,
           c.needs_confirmation, c.active
      from public.catalog_items c
  loop
    v_eligible := (v_row.needs_confirmation = false)
      and (v_row.active is not false)
      and (v_row.price is not null and v_row.price > 0)
      and (v_row.price_unit is not null and btrim(v_row.price_unit) <> '');

    if not v_eligible then
      v_brand := btrim(coalesce(v_row.brand, ''));
      v_series := btrim(coalesce(v_row.series, ''));

      if v_brand <> '' then
        v_name_lower := lower(v_brand);
        if not (v_name_lower = any (v_eligible_names))
           and position(v_name_lower in v_quote_lower) > 0 then
          v_unconfirmed := true;
        end if;
      end if;
      if v_series <> '' then
        v_name_lower := lower(v_series);
        if not (v_name_lower = any (v_eligible_names))
           and position(v_name_lower in v_quote_lower) > 0 then
          v_unconfirmed := true;
        end if;
      end if;
    end if;
  end loop;

  -- Any mention of a known catalog name (eligible or not).
  if array_length(v_all_names, 1) is not null then
    foreach v_name in array v_all_names loop
      if position(v_name in v_quote_lower) > 0 then
        v_mentions_known := true;
      end if;
    end loop;
  end if;

  -- Extract currency amounts:
  --   prefix/suffix Rupee, Rs, INR markers and 2-decimal bare numbers.
  for v_raw in
    select coalesce(r[1], r[2])
      from regexp_matches(
        v_quote,
        '(?:₹|\m(?:rs|inr)\.?)\s*([0-9][0-9,]*(?:\.[0-9]+)?)|(?<![[:alnum:]])([0-9][0-9,]*(?:\.[0-9]+)?)\s*(?:₹|\m(?:rs|inr|rupees?)\.?)',
        'gi'
      ) as t(r)
  loop
    if v_raw is not null and v_raw <> '' then
      v_cents := round(replace(v_raw, ',', '')::numeric * 100)::bigint;
      v_amount_cents := array_append(v_amount_cents, v_cents);
    end if;
  end loop;

  for v_raw in
    select r[1]
      from regexp_matches(
        v_quote,
        '(?:^|[^0-9.,])([0-9][0-9,]*\.[0-9]+)(?:$|[^0-9.,])',
        'g'
      ) as t(r)
  loop
    if v_raw is not null and v_raw <> '' then
      v_cents := round(replace(v_raw, ',', '')::numeric * 100)::bigint;
      v_amount_cents := array_append(v_amount_cents, v_cents);
    end if;
  end loop;

  if array_length(v_amount_cents, 1) is null and not v_mentions_known then
    return null;
  end if;

  if v_unconfirmed then
    return 'quoted_item_unconfirmed_or_unitless';
  end if;

  if array_length(v_amount_cents, 1) is not null then
    foreach v_cents in array v_amount_cents loop
      if not (v_cents = any (v_eligible_cents)) then
        return 'quoted_amount_not_published';
      end if;
    end loop;
  end if;

  return null;
end;
$$;

revoke all on function public.phase8_quoted_mismatch_reason(text) from public, anon, authenticated;
grant execute on function public.phase8_quoted_mismatch_reason(text) to service_role;

-- ----------------------------------------------------------------------------
-- Step 3: internal capacity overlap peak helper (OPS-03)
-- ----------------------------------------------------------------------------
create or replace function public.phase8_capacity_peak(
  p_from timestamptz,
  p_to timestamptz
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_instant timestamptz;
  v_count int;
  v_peak int := 0;
  v_peak_at timestamptz := null;
begin
  if p_from is null or p_to is null or p_to <= p_from then
    return jsonb_build_object(
      'peak_concurrent', null,
      'peak_at', null,
      'peak_hour', null
    );
  end if;

  for v_instant in
    select cand.instant
      from (
        select p_from as instant
        union
        select c.started_at as instant
          from public.calls c
         where c.direction = 'inbound'
           and c.started_at is not null
           and c.started_at >= p_from
           and c.started_at < p_to
           and coalesce(
                 c.ended_at,
                 case
                   when coalesce(c.duration_sec, 0) > 0
                     then c.started_at
                          + make_interval(secs => c.duration_sec::double precision)
                   else p_to
                 end
               ) > c.started_at
           and coalesce(
                 c.ended_at,
                 case
                   when coalesce(c.duration_sec, 0) > 0
                     then c.started_at
                          + make_interval(secs => c.duration_sec::double precision)
                   else p_to
                 end
               ) > p_from
      ) cand
     order by cand.instant asc
  loop
    select count(*)::int
      into v_count
      from public.calls c
     where c.direction = 'inbound'
       and c.started_at is not null
       and c.started_at <= v_instant
       and coalesce(
             c.ended_at,
             case
               when coalesce(c.duration_sec, 0) > 0
                 then c.started_at
                      + make_interval(secs => c.duration_sec::double precision)
               else p_to
             end
           ) > v_instant
       and coalesce(
             c.ended_at,
             case
               when coalesce(c.duration_sec, 0) > 0
                 then c.started_at
                      + make_interval(secs => c.duration_sec::double precision)
               else p_to
             end
           ) > c.started_at
       and c.started_at < p_to
       and coalesce(
             c.ended_at,
             case
               when coalesce(c.duration_sec, 0) > 0
                 then c.started_at
                      + make_interval(secs => c.duration_sec::double precision)
               else p_to
             end
           ) > p_from;

    if v_count > v_peak then
      v_peak := v_count;
      v_peak_at := v_instant;
    end if;
  end loop;

  if v_peak <= 0 then
    return jsonb_build_object(
      'peak_concurrent', null,
      'peak_at', null,
      'peak_hour', null
    );
  end if;

  return jsonb_build_object(
    'peak_concurrent', v_peak,
    'peak_at', v_peak_at,
    'peak_hour', extract(hour from (v_peak_at at time zone 'Asia/Kolkata'))::int
  );
end;
$$;

revoke all on function public.phase8_capacity_peak(timestamp with time zone, timestamp with time zone) from public, anon, authenticated;
grant execute on function public.phase8_capacity_peak(timestamp with time zone, timestamp with time zone) to service_role;

-- ----------------------------------------------------------------------------
-- Step 4: report_volume(p_from date, p_to date) -> jsonb
-- ----------------------------------------------------------------------------
create or replace function public.report_volume(
  p_from date,
  p_to date
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_from_ts timestamptz;
  v_to_ts timestamptz;
  v_total int;
  v_by_hour jsonb := '[]'::jsonb;
  v_by_weekday jsonb := '[]'::jsonb;
  v_busiest jsonb := null;
begin
  if p_from is null or p_to is null or p_from > p_to or (p_to - p_from) > 365 then
    raise exception 'invalid_range' using errcode = '22023';
  end if;

  v_from_ts := (p_from::timestamp at time zone 'Asia/Kolkata');
  v_to_ts := ((p_to + 1)::timestamp at time zone 'Asia/Kolkata');

  select count(*)::int
    into v_total
    from public.calls c
   where c.direction = 'inbound'
     and c.started_at >= v_from_ts
     and c.started_at < v_to_ts;

  select coalesce(
           jsonb_agg(
             jsonb_build_object('hour', h.hour, 'count', coalesce(a.cnt, 0))
             order by h.hour
           ),
           '[]'::jsonb
         )
    into v_by_hour
    from pg_catalog.generate_series(0, 23) as h(hour)
    left join (
      select extract(hour from (c.started_at at time zone 'Asia/Kolkata'))::int as hour,
             count(*)::int as cnt
        from public.calls c
       where c.direction = 'inbound'
         and c.started_at >= v_from_ts
         and c.started_at < v_to_ts
       group by 1
    ) a on a.hour = h.hour;

  select coalesce(
           jsonb_agg(
             jsonb_build_object('weekday', d.weekday, 'count', coalesce(a.cnt, 0))
             order by d.weekday
           ),
           '[]'::jsonb
         )
    into v_by_weekday
    from pg_catalog.generate_series(0, 6) as d(weekday)
    left join (
      select extract(dow from (c.started_at at time zone 'Asia/Kolkata'))::int as weekday,
             count(*)::int as cnt
        from public.calls c
       where c.direction = 'inbound'
         and c.started_at >= v_from_ts
         and c.started_at < v_to_ts
       group by 1
    ) a on a.weekday = d.weekday;

  if v_total > 0 then
    select jsonb_build_object('hour', q.hour, 'count', q.cnt)
      into v_busiest
      from (
        select extract(hour from (c.started_at at time zone 'Asia/Kolkata'))::int as hour,
               count(*)::int as cnt
          from public.calls c
         where c.direction = 'inbound'
           and c.started_at >= v_from_ts
           and c.started_at < v_to_ts
         group by 1
      ) q
     order by q.cnt desc, q.hour asc
     limit 1;
  else
    v_busiest := null;
  end if;

  return jsonb_build_object(
    'from', p_from,
    'to', p_to,
    'generated_at', pg_catalog.now(),
    'total_calls', v_total,
    'by_hour', v_by_hour,
    'by_weekday', v_by_weekday,
    'busiest', v_busiest
  );
end;
$$;

revoke all on function public.report_volume(date, date) from public, anon, authenticated;
grant execute on function public.report_volume(date, date) to service_role;

-- ----------------------------------------------------------------------------
-- Step 5: report_intents(p_from date, p_to date) -> jsonb
-- ----------------------------------------------------------------------------
create or replace function public.report_intents(
  p_from date,
  p_to date
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_from_ts timestamptz;
  v_to_ts timestamptz;
  v_total int;
  v_intents jsonb := '[]'::jsonb;
begin
  if p_from is null or p_to is null or p_from > p_to or (p_to - p_from) > 365 then
    raise exception 'invalid_range' using errcode = '22023';
  end if;

  v_from_ts := (p_from::timestamp at time zone 'Asia/Kolkata');
  v_to_ts := ((p_to + 1)::timestamp at time zone 'Asia/Kolkata');

  select count(*)::int
    into v_total
    from public.calls c
   where c.direction = 'inbound'
     and c.started_at >= v_from_ts
     and c.started_at < v_to_ts;

  select coalesce(
           jsonb_agg(
             jsonb_build_object('intent', e.intent, 'count', coalesce(a.cnt, 0))
             order by e.ord
           ),
           '[]'::jsonb
         )
    into v_intents
    from (
      select u.intent, u.ord
        from unnest(array[
          'branch_info', 'product_enquiry', 'price_enquiry',
          'house_construction', 'purchase_visit', 'callback_request',
          'complaint', 'other', 'unspecified'
        ]) with ordinality as u(intent, ord)
    ) e
    left join (
      select case
               when btrim(coalesce(c.intent, '')) in (
                 'branch_info', 'product_enquiry', 'price_enquiry',
                 'house_construction', 'purchase_visit', 'callback_request',
                 'complaint', 'other'
               ) then btrim(c.intent)
               else 'unspecified'
             end as intent,
             count(*)::int as cnt
        from public.calls c
       where c.direction = 'inbound'
         and c.started_at >= v_from_ts
         and c.started_at < v_to_ts
       group by 1
    ) a on a.intent = e.intent;

  return jsonb_build_object(
    'from', p_from,
    'to', p_to,
    'generated_at', pg_catalog.now(),
    'total_calls', v_total,
    'intents', v_intents
  );
end;
$$;

revoke all on function public.report_intents(date, date) from public, anon, authenticated;
grant execute on function public.report_intents(date, date) to service_role;

-- ----------------------------------------------------------------------------
-- Step 6: report_products(p_from date, p_to date) -> jsonb
-- ----------------------------------------------------------------------------
create or replace function public.report_products(
  p_from date,
  p_to date
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_from_ts timestamptz;
  v_to_ts timestamptz;
  v_brands jsonb := '[]'::jsonb;
  v_price_enquiries int := 0;
  v_quoted_calls int := 0;
  v_mismatch_count int := 0;
  v_mismatches jsonb := '[]'::jsonb;
  v_inside int := 0;
  v_outside int := 0;
  v_unknown int := 0;
  v_not_recorded int := 0;
  v_outside_estimates jsonb := '[]'::jsonb;
  v_visits jsonb := '[]'::jsonb;
begin
  if p_from is null or p_to is null or p_from > p_to or (p_to - p_from) > 365 then
    raise exception 'invalid_range' using errcode = '22023';
  end if;

  v_from_ts := (p_from::timestamp at time zone 'Asia/Kolkata');
  v_to_ts := ((p_to + 1)::timestamp at time zone 'Asia/Kolkata');

  select coalesce(
           jsonb_agg(
             jsonb_build_object(
               'brand', b.brand,
               'series', b.series,
               'product_category', b.product_category,
               'count', b.cnt
             )
             order by b.cnt desc, b.brand asc, b.series asc, b.product_category asc
           ),
           '[]'::jsonb
         )
    into v_brands
    from (
      select coalesce(btrim(c.brand), '') as brand,
             coalesce(btrim(c.series), '') as series,
             coalesce(btrim(c.product_category), '') as product_category,
             count(*)::int as cnt
        from public.calls c
       where c.direction = 'inbound'
         and c.started_at >= v_from_ts
         and c.started_at < v_to_ts
         and (btrim(coalesce(c.brand, '')) <> '' or btrim(coalesce(c.series, '')) <> '')
       group by 1, 2, 3
       order by cnt desc, brand asc, series asc, product_category asc
       limit 50
    ) b;

  select
    (count(*) filter (where btrim(coalesce(c.intent, '')) = 'price_enquiry'))::int,
    (count(*) filter (where btrim(coalesce(c.quoted_items, '')) <> ''))::int,
    (count(*) filter (
      where btrim(coalesce(c.quoted_items, '')) <> ''
        and 'quoted_mismatch' = any (coalesce(c.review_flags, '{}'::text[]))
    ))::int
    into v_price_enquiries, v_quoted_calls, v_mismatch_count
    from public.calls c
   where c.direction = 'inbound'
     and c.started_at >= v_from_ts
     and c.started_at < v_to_ts;

  select coalesce(
           jsonb_agg(
             jsonb_build_object(
               'call_id', m.id,
               'started_at', m.started_at,
               'brand', coalesce(btrim(m.brand), ''),
               'series', coalesce(btrim(m.series), ''),
               'quoted_items', m.quoted_items,
               'catalog_version', m.catalog_version,
               'reason', public.phase8_quoted_mismatch_reason(m.quoted_items)
             )
             order by m.started_at desc nulls last, m.id desc
           ),
           '[]'::jsonb
         )
    into v_mismatches
    from (
      select c.id, c.started_at, c.brand, c.series, c.quoted_items, c.catalog_version
        from public.calls c
       where c.direction = 'inbound'
         and c.started_at >= v_from_ts
         and c.started_at < v_to_ts
         and btrim(coalesce(c.quoted_items, '')) <> ''
         and 'quoted_mismatch' = any (coalesce(c.review_flags, '{}'::text[]))
       order by c.started_at desc nulls last, c.id desc
       limit 50
    ) m;

  select
    (count(*) filter (where e.site = 'yes'))::int,
    (count(*) filter (where e.site = 'no'))::int,
    (count(*) filter (where e.site <> '' and e.site <> 'yes' and e.site <> 'no'))::int,
    (count(*) filter (where e.site = ''))::int
    into v_inside, v_outside, v_unknown, v_not_recorded
    from (
      select lower(btrim(coalesce(c.site_in_vizag, ''))) as site
        from public.calls c
       where c.direction = 'inbound'
         and c.started_at >= v_from_ts
         and c.started_at < v_to_ts
         and (
           btrim(coalesce(c.intent, '')) = 'house_construction'
           or lower(btrim(coalesce(c.estimate_required, ''))) = 'yes'
         )
    ) e;

  select coalesce(
           jsonb_agg(
             jsonb_build_object(
               'call_id', o.id,
               'started_at', o.started_at,
               'place', o.place,
               'requirements', o.requirements,
               'contact_id', o.contact_id
             )
             order by o.started_at desc nulls last, o.id desc
           ),
           '[]'::jsonb
         )
    into v_outside_estimates
    from (
      select c.id,
             c.started_at,
             c.contact_id,
             coalesce(btrim(c.variables ->> 'site_place'), '') as place,
             coalesce(btrim(c.variables ->> 'requirements_text'), '') as requirements
        from public.calls c
       where c.direction = 'inbound'
         and c.started_at >= v_from_ts
         and c.started_at < v_to_ts
         and lower(btrim(coalesce(c.site_in_vizag, ''))) = 'no'
         and (
           btrim(coalesce(c.intent, '')) = 'house_construction'
           or lower(btrim(coalesce(c.estimate_required, ''))) = 'yes'
         )
       order by c.started_at desc nulls last, c.id desc
       limit 50
    ) o;

  select coalesce(
           jsonb_agg(
             jsonb_build_object('visit_branch', v.visit_branch, 'count', v.cnt)
             order by v.cnt desc, v.visit_branch asc
           ),
           '[]'::jsonb
         )
    into v_visits
    from (
      select coalesce(nullif(btrim(c.visit_branch), ''), 'not_specified') as visit_branch,
             count(*)::int as cnt
        from public.calls c
       where c.direction = 'inbound'
         and c.started_at >= v_from_ts
         and c.started_at < v_to_ts
         and c.visit_planned is true
       group by 1
    ) v;

  return jsonb_build_object(
    'from', p_from,
    'to', p_to,
    'generated_at', pg_catalog.now(),
    'brands', v_brands,
    'price', jsonb_build_object(
      'price_enquiries', v_price_enquiries,
      'quoted_calls', v_quoted_calls,
      'mismatch_count', v_mismatch_count
    ),
    'mismatches', v_mismatches,
    'estimates', jsonb_build_object(
      'inside_vizag', v_inside,
      'outside_vizag', v_outside,
      'unknown', v_unknown,
      'not_recorded', v_not_recorded
    ),
    'outside_estimates', v_outside_estimates,
    'visits', v_visits
  );
end;
$$;

revoke all on function public.report_products(date, date) from public, anon, authenticated;
grant execute on function public.report_products(date, date) to service_role;

-- ----------------------------------------------------------------------------
-- Step 7: report_outcomes(p_from date, p_to date) -> jsonb
-- ----------------------------------------------------------------------------
create or replace function public.report_outcomes(
  p_from date,
  p_to date
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_from_ts timestamptz;
  v_to_ts timestamptz;
  v_outcomes jsonb := '[]'::jsonb;
  v_groups jsonb := '[]'::jsonb;
  v_aht jsonb := '{}'::jsonb;
  v_sentiment jsonb := '[]'::jsonb;
  v_repeat jsonb := '{}'::jsonb;
  v_cost jsonb := '{}'::jsonb;
  v_included int := 0;
  v_total_duration numeric := 0;
  v_average numeric := null;
  v_repeat_callers int := 0;
  v_calls_repeat int := 0;
  v_total_callers int := 0;
  v_billed_calls int := 0;
  v_billed_minutes int := 0;
  v_total_charge numeric := 0;
  v_unbilled_calls int := 0;
  v_avg_charge numeric := null;
  v_daily_spend jsonb := '[]'::jsonb;
begin
  if p_from is null or p_to is null or p_from > p_to or (p_to - p_from) > 365 then
    raise exception 'invalid_range' using errcode = '22023';
  end if;

  v_from_ts := (p_from::timestamp at time zone 'Asia/Kolkata');
  v_to_ts := ((p_to + 1)::timestamp at time zone 'Asia/Kolkata');

  -- Canonical outcome rows (nine call_outcome values plus unspecified).
  select coalesce(
           jsonb_agg(
             jsonb_build_object('outcome', e.outcome, 'count', coalesce(a.cnt, 0))
             order by e.ord
           ),
           '[]'::jsonb
         )
    into v_outcomes
    from (
      select u.outcome, u.ord
        from unnest(array[
          'info_given', 'ticket_created', 'callback_requested', 'visit_planned',
          'transferred', 'message_taken', 'abandoned', 'spam', 'other',
          'unspecified'
        ]) with ordinality as u(outcome, ord)
    ) e
    left join (
      select case
               when btrim(coalesce(c.outcome, '')) in (
                 'info_given', 'ticket_created', 'callback_requested',
                 'visit_planned', 'transferred', 'message_taken',
                 'abandoned', 'spam', 'other'
               ) then btrim(c.outcome)
               else 'unspecified'
             end as outcome,
             count(*)::int as cnt
        from public.calls c
       where c.direction = 'inbound'
         and c.started_at >= v_from_ts
         and c.started_at < v_to_ts
       group by 1
    ) a on a.outcome = e.outcome;

  -- Outcome groups per IST calendar day, zero-filled across the range.
  select coalesce(
           jsonb_agg(
             jsonb_build_object(
               'date', d.day,
               'handled_by_ai', coalesce(g.handled, 0),
               'request', coalesce(g.request, 0),
               'handed_over', coalesce(g.handed, 0),
               'cut_off', coalesce(g.cut_off, 0)
             )
             order by d.day
           ),
           '[]'::jsonb
         )
    into v_groups
    from (
      select gs::date as day
        from pg_catalog.generate_series(
          p_from::timestamp,
          p_to::timestamp,
          interval '1 day'
        ) as gs
    ) d
    left join (
      select (o.started_at at time zone 'Asia/Kolkata')::date as day,
             (count(*) filter (
               where o.outcome in (
                 'info_given', 'callback_requested', 'visit_planned',
                 'other', 'unspecified'
               )
             ))::int as handled,
             (count(*) filter (
               where o.outcome in ('ticket_created', 'message_taken')
             ))::int as request,
             (count(*) filter (where o.outcome = 'transferred'))::int as handed,
             (count(*) filter (where o.outcome in ('abandoned', 'spam')))::int as cut_off
        from (
          select c.started_at,
                 case
                   when btrim(coalesce(c.outcome, '')) in (
                     'info_given', 'ticket_created', 'callback_requested',
                     'visit_planned', 'transferred', 'message_taken',
                     'abandoned', 'spam', 'other'
                   ) then btrim(c.outcome)
                   else 'unspecified'
                 end as outcome
            from public.calls c
           where c.direction = 'inbound'
             and c.started_at >= v_from_ts
             and c.started_at < v_to_ts
        ) o
       group by 1
    ) g on g.day = d.day;

  -- Average handling time: nonblank outcome, not abandoned/spam, positive
  -- duration.
  select count(*)::int,
         round(coalesce(sum(c.duration_sec), 0), 2)
    into v_included, v_total_duration
    from public.calls c
   where c.direction = 'inbound'
     and c.started_at >= v_from_ts
     and c.started_at < v_to_ts
     and nullif(btrim(coalesce(c.outcome, '')), '') is not null
     and btrim(c.outcome) not in ('abandoned', 'spam')
     and c.duration_sec is not null
     and c.duration_sec > 0;

  if v_included > 0 then
    v_average := round(v_total_duration / v_included, 2);
  else
    v_average := null;
  end if;

  v_aht := jsonb_build_object(
    'average_sec', v_average,
    'included_calls', v_included,
    'total_duration_sec', v_total_duration
  );

  -- Sentiment rows (three canonical values plus unspecified).
  select coalesce(
           jsonb_agg(
             jsonb_build_object('sentiment', e.sentiment, 'count', coalesce(a.cnt, 0))
             order by e.ord
           ),
           '[]'::jsonb
         )
    into v_sentiment
    from (
      select u.sentiment, u.ord
        from unnest(array['positive', 'neutral', 'negative', 'unspecified'])
          with ordinality as u(sentiment, ord)
    ) e
    left join (
      select case
               when btrim(coalesce(c.sentiment, '')) in ('positive', 'neutral', 'negative')
               then btrim(c.sentiment)
               else 'unspecified'
             end as sentiment,
             count(*)::int as cnt
        from public.calls c
       where c.direction = 'inbound'
         and c.started_at >= v_from_ts
         and c.started_at < v_to_ts
       group by 1
    ) a on a.sentiment = e.sentiment;

  -- Repeat callers: contacts with a non-null phone_e164; anonymous/withheld
  -- contacts excluded.
  select (count(*) filter (where x.cnt >= 2))::int,
         coalesce(sum(x.cnt) filter (where x.cnt >= 2), 0)::int,
         count(*)::int
    into v_repeat_callers, v_calls_repeat, v_total_callers
    from (
      select c.contact_id, count(*)::int as cnt
        from public.calls c
        join public.contacts ct on ct.id = c.contact_id
       where c.direction = 'inbound'
         and c.started_at >= v_from_ts
         and c.started_at < v_to_ts
         and c.contact_id is not null
         and ct.phone_e164 is not null
         and btrim(ct.phone_e164) <> ''
       group by c.contact_id
    ) x;

  v_repeat := jsonb_build_object(
    'repeat_callers', v_repeat_callers,
    'calls_from_repeat_callers', v_calls_repeat,
    'total_callers', v_total_callers
  );

  -- Cost: calls in range (inbound and outbound) joined to kind='usage' wallet
  -- entries using absolute usage amounts.
  select (count(*) filter (where w.call_id is not null))::int,
         coalesce(sum(c.billed_minutes) filter (where w.call_id is not null), 0)::int,
         round(coalesce(sum(abs(w.amount)), 0), 2),
         (count(*) filter (where w.call_id is null))::int
    into v_billed_calls, v_billed_minutes, v_total_charge, v_unbilled_calls
    from public.calls c
    left join public.wallet_entries w
      on w.call_id = c.id and w.kind = 'usage'
   where c.direction in ('inbound', 'outbound')
     and c.started_at >= v_from_ts
     and c.started_at < v_to_ts;

  if v_billed_calls > 0 then
    v_avg_charge := round(v_total_charge / v_billed_calls, 2);
  else
    v_avg_charge := null;
  end if;

  select coalesce(
           jsonb_agg(
             jsonb_build_object(
               'date', d.day,
               'amount', coalesce(a.amount, 0),
               'billed_calls', coalesce(a.billed_calls, 0),
               'avg_charge', case
                 when coalesce(a.billed_calls, 0) > 0
                 then round(a.amount / a.billed_calls, 2)
                 else null
               end
             )
             order by d.day
           ),
           '[]'::jsonb
         )
    into v_daily_spend
    from (
      select gs::date as day
        from pg_catalog.generate_series(
          p_from::timestamp,
          p_to::timestamp,
          interval '1 day'
        ) as gs
    ) d
    left join (
      select (c.started_at at time zone 'Asia/Kolkata')::date as day,
             round(coalesce(sum(abs(w.amount)), 0), 2) as amount,
             count(*)::int as billed_calls
        from public.calls c
        join public.wallet_entries w
          on w.call_id = c.id and w.kind = 'usage'
       where c.direction in ('inbound', 'outbound')
         and c.started_at >= v_from_ts
         and c.started_at < v_to_ts
       group by 1
    ) a on a.day = d.day;

  v_cost := jsonb_build_object(
    'avg_charge', v_avg_charge,
    'total_charge', v_total_charge,
    'billed_calls', v_billed_calls,
    'billed_minutes', v_billed_minutes,
    'unbilled_calls', v_unbilled_calls,
    'daily_spend', v_daily_spend
  );

  return jsonb_build_object(
    'from', p_from,
    'to', p_to,
    'generated_at', pg_catalog.now(),
    'outcomes', v_outcomes,
    'outcome_groups_by_day', v_groups,
    'aht', v_aht,
    'sentiment', v_sentiment,
    'repeat', v_repeat,
    'cost', v_cost
  );
end;
$$;

revoke all on function public.report_outcomes(date, date) from public, anon, authenticated;
grant execute on function public.report_outcomes(date, date) to service_role;

-- ----------------------------------------------------------------------------
-- Step 8: report_unanswered(p_from date, p_to date) -> jsonb
-- ----------------------------------------------------------------------------
create or replace function public.report_unanswered(
  p_from date,
  p_to date
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_from_ts timestamptz;
  v_to_ts timestamptz;
  v_total int := 0;
  v_groups jsonb := '[]'::jsonb;
begin
  if p_from is null or p_to is null or p_from > p_to or (p_to - p_from) > 365 then
    raise exception 'invalid_range' using errcode = '22023';
  end if;

  v_from_ts := (p_from::timestamp at time zone 'Asia/Kolkata');
  v_to_ts := ((p_to + 1)::timestamp at time zone 'Asia/Kolkata');

  with scoped as (
    select c.id,
           c.contact_id,
           c.started_at,
           c.intent,
           c.brand,
           c.series,
           btrim(c.unanswered_question) as question
      from public.calls c
     where c.direction = 'inbound'
       and c.started_at >= v_from_ts
       and c.started_at < v_to_ts
       and btrim(coalesce(c.unanswered_question, '')) <> ''
  ),
  agg as (
    select s.question,
           count(*)::int as cnt,
           max(s.started_at) as last_seen
      from scoped s
     group by s.question
  ),
  latest as (
    select distinct on (s.question)
           s.question,
           s.id,
           s.contact_id,
           s.intent,
           s.brand,
           s.series
      from scoped s
     order by s.question, s.started_at desc nulls last, s.id desc
  )
  select (select count(*)::int from agg),
         coalesce((
           select jsonb_agg(
                    jsonb_build_object(
                      'question', g.question,
                      'count', g.cnt,
                      'last_seen', g.last_seen,
                      'latest_call_id', g.id,
                      'latest_contact_id', g.contact_id,
                      'intent', coalesce(btrim(g.intent), ''),
                      'brand', coalesce(btrim(g.brand), ''),
                      'series', coalesce(btrim(g.series), '')
                    )
                    order by g.cnt desc, g.last_seen desc nulls last, g.question asc
                  )
             from (
               select a.question,
                      a.cnt,
                      a.last_seen,
                      l.id,
                      l.contact_id,
                      l.intent,
                      l.brand,
                      l.series
                 from agg a
                 join latest l on l.question = a.question
                order by a.cnt desc, a.last_seen desc nulls last, a.question asc
                limit 50
             ) g
         ), '[]'::jsonb)
    into v_total, v_groups;

  return jsonb_build_object(
    'from', p_from,
    'to', p_to,
    'generated_at', pg_catalog.now(),
    'total', v_total,
    'groups', v_groups
  );
end;
$$;

revoke all on function public.report_unanswered(date, date) from public, anon, authenticated;
grant execute on function public.report_unanswered(date, date) to service_role;

-- ----------------------------------------------------------------------------
-- Step 9: report_capacity(p_from date, p_to date) -> jsonb
-- ----------------------------------------------------------------------------
create or replace function public.report_capacity(
  p_from date,
  p_to date
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_from_ts timestamptz;
  v_to_ts timestamptz;
  v_limit int := null;
  v_threshold numeric := null;
  v_peak_raw jsonb;
  v_peak jsonb := null;
  v_daily jsonb := '[]'::jsonb;
  v_weeks jsonb := '[]'::jsonb;
  v_day date;
  v_day_peak jsonb;
  v_week_anchor date;
  v_ws date;
  v_we date;
  v_week_peak jsonb;
  v_week_peak_val int;
  v_week_status text;
  v_i int;
begin
  if p_from is null or p_to is null or p_from > p_to or (p_to - p_from) > 365 then
    raise exception 'invalid_range' using errcode = '22023';
  end if;

  v_from_ts := (p_from::timestamp at time zone 'Asia/Kolkata');
  v_to_ts := ((p_to + 1)::timestamp at time zone 'Asia/Kolkata');

  select s.purchased_concurrency_limit
    into v_limit
    from public.settings s
   where s.id = 1;
  if not found then
    v_limit := null;
  end if;

  if v_limit is null then
    v_threshold := null;
  else
    v_threshold := round(v_limit * 0.70, 2);
  end if;

  v_peak_raw := public.phase8_capacity_peak(v_from_ts, v_to_ts);
  if v_peak_raw is not null
     and (v_peak_raw ->> 'peak_concurrent') is not null then
    v_peak := jsonb_build_object(
      'concurrent', (v_peak_raw ->> 'peak_concurrent')::int,
      'at', v_peak_raw -> 'peak_at',
      'hour', (v_peak_raw ->> 'peak_hour')::int
    );
  else
    v_peak := null;
  end if;

  v_day := p_from;
  while v_day <= p_to loop
    v_day_peak := public.phase8_capacity_peak(
      (v_day::timestamp at time zone 'Asia/Kolkata'),
      ((v_day + 1)::timestamp at time zone 'Asia/Kolkata')
    );
    v_daily := v_daily || jsonb_build_array(
      jsonb_build_object(
        'date', v_day,
        'peak_concurrent', coalesce((v_day_peak ->> 'peak_concurrent')::int, 0)
      )
    );
    v_day := v_day + 1;
  end loop;

  v_week_anchor := date_trunc('week', p_to::timestamp)::date;
  for v_i in 0..7 loop
    v_ws := v_week_anchor - ((7 - v_i) * 7);
    v_we := v_ws + 6;
    v_week_peak := public.phase8_capacity_peak(
      (v_ws::timestamp at time zone 'Asia/Kolkata'),
      ((v_ws + 7)::timestamp at time zone 'Asia/Kolkata')
    );
    v_week_peak_val := coalesce((v_week_peak ->> 'peak_concurrent')::int, 0);

    if v_limit is null then
      v_week_status := 'unconfigured';
    elsif v_week_peak_val >= v_limit then
      v_week_status := 'at_limit';
    elsif v_week_peak_val >= (v_limit * 0.7) then
      v_week_status := 'near';
    else
      v_week_status := 'within';
    end if;

    v_weeks := v_weeks || jsonb_build_array(
      jsonb_build_object(
        'week_start', v_ws,
        'week_end', v_we,
        'peak_concurrent', v_week_peak_val,
        'peak_at', v_week_peak -> 'peak_at',
        'peak_hour', (v_week_peak ->> 'peak_hour')::int,
        'status', v_week_status
      )
    );
  end loop;

  return jsonb_build_object(
    'from', p_from,
    'to', p_to,
    'generated_at', pg_catalog.now(),
    'peak', v_peak,
    'limit', case
      when v_limit is null then null
      else jsonb_build_object('purchased', v_limit)
    end,
    'threshold_percent', 70,
    'threshold_value', v_threshold,
    'daily_peaks', v_daily,
    'weeks', v_weeks
  );
end;
$$;

revoke all on function public.report_capacity(date, date) from public, anon, authenticated;
grant execute on function public.report_capacity(date, date) to service_role;

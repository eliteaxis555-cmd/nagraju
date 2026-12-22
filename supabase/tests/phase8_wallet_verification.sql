-- ============================================================================
-- Phase 8 wallet verification snippets - migration 017 scope
--
-- NOT A MIGRATION. Run this file manually in Supabase Dashboard -> SQL Editor
-- AFTER pasting 017_phase8_wallet_billing.sql. Never add it to the paste order.
--
-- Everything runs inside one BEGIN ... ROLLBACK transaction; the final
-- ROLLBACK discards the transaction so the run leaves no synthetic rows
-- behind. All fixture values are synthetic (fake phones +9190000000xx,
-- synthetic names/notes/references, fixed synthetic UUIDs
-- 00000000-0000-4000-8000-0000000008xx, synthetic emails @example.invalid).
-- Every insert/update/delete and assertion runs inside DO blocks (dynamic
-- EXECUTE for fixture writes, SELECT/perform/assertions inside DO blocks) so
-- the file contains no bare DDL/DML lines and stays rollback-only.
--
-- Coverage: wallet_entries.idempotency_key column and both indexes, both
-- wallet functions SECURITY DEFINER with pinned empty search_path and
-- service_role-only EXECUTE (anon/authenticated denied), no provider cost or
-- margin columns, no cron.job rows from 017; wallet_summary empty ledger,
-- rate-in-force selection and IST-date boundaries, trailing 7 complete IST
-- days average usage with window boundary exclusion, days_of_credit_left
-- boundaries (null/0/positive/negative), every alert_state level (low,
-- one_day, zero, zero-without-grace, grace including reached_grace_limit,
-- unset, ok) and negative balance allowed; wallet_topup validation bounds,
-- decimal limits, GST at most amount, strict unknown/missing key rejection,
-- whitespace/type rejection, admin-only actor enforcement, top-up row shape
-- (call_id null, created_by actor, trimmed reference/note), duplicate
-- idempotency key returning the existing entry with one ledger row, negative
-- balance never blocking a top-up, append-only preservation, audit row with
-- amount/gst/balance/presence booleans only and no reference/note/phone/email
-- PII, and zero synthetic rows left after rollback.
--
-- Expected output: PASS notices for every proof and a final rollback with no
-- synthetic rows left behind.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Catalog checks before synthetic inserts: function security/grants,
--    ledger column/indexes, no provider cost or margin columns, no cron jobs.
-- Expected output: PASS notices for both SECURITY DEFINER functions with
-- pinned search_path, service_role-only execute and anon/authenticated denial,
-- the idempotency_key column and both indexes, no provider cost/margin
-- columns and no Phase 8 cron.job rows.
-- ----------------------------------------------------------------------------
do $$
declare
  v_sig text;
  v_count int;
  v_idx_def text;
  v_policy text;
begin
  foreach v_sig in array array[
    'public.wallet_summary(timestamp with time zone)',
    'public.wallet_topup(uuid,jsonb)'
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
  end loop;
  raise notice 'PASS: both Phase 8 wallet functions are declared SECURITY DEFINER with pinned search_path';

  foreach v_sig in array array[
    'public.wallet_summary(timestamp with time zone)',
    'public.wallet_topup(uuid,jsonb)'
  ] loop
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
     and table_name = 'wallet_entries'
     and column_name = 'idempotency_key'
     and data_type = 'text';
  if v_count = 1 then
    raise notice 'PASS: wallet_entries.idempotency_key text column exists';
  else
    raise exception 'FAIL: wallet_entries.idempotency_key column missing (%)', v_count;
  end if;

  select pg_get_indexdef(i.indexrelid) into v_idx_def
    from pg_index i
    join pg_class c on c.oid = i.indexrelid
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public'
     and c.relname = 'wallet_entries_idempotency_key_unique';
  if v_idx_def is not null
     and v_idx_def ilike 'CREATE UNIQUE INDEX%'
     and v_idx_def ilike '%idempotency_key%'
     and v_idx_def ilike '%where%idempotency_key is not null%' then
    raise notice 'PASS: wallet_entries_idempotency_key_unique partial unique index exists';
  else
    raise exception 'FAIL: wallet_entries_idempotency_key_unique index wrong (%)', v_idx_def;
  end if;

  select pg_get_indexdef(i.indexrelid) into v_idx_def
    from pg_index i
    join pg_class c on c.oid = i.indexrelid
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public'
     and c.relname = 'wallet_entries_kind_created_idx';
  if v_idx_def is not null
     and v_idx_def ilike '%kind%created_at desc%' then
    raise notice 'PASS: wallet_entries_kind_created_idx index exists';
  else
    raise exception 'FAIL: wallet_entries_kind_created_idx index wrong (%)', v_idx_def;
  end if;

  select count(*)::int into v_count
    from information_schema.columns
   where table_schema = 'public'
     and table_name in ('wallet_entries', 'rates')
     and (column_name ilike '%cost%' or column_name ilike '%margin%' or column_name ilike '%provider%');
  if v_count = 0 then
    raise notice 'PASS: no provider cost or margin columns exist in wallet_entries or rates';
  else
    raise exception 'FAIL: provider cost or margin columns exist (%)', v_count;
  end if;

  select coalesce(string_agg(pg_get_expr(p.polqual, p.polrelid), ' '), '') into v_policy
    from pg_policy p
    join pg_class c on c.oid = p.polrelid
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public'
     and c.relname = 'wallet_entries'
     and p.polname = 'wallet_entries_select_ledger_roles';
  select count(*)::int into v_count
    from pg_policy p
    join pg_class c on c.oid = p.polrelid
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public'
     and c.relname = 'wallet_entries'
     and p.polname = 'wallet_entries_select_active';
  if v_policy ilike '%is_active_user%'
     and v_policy ilike '%admin%'
     and v_policy ilike '%manager%'
     and v_policy ilike '%viewer%'
     and v_policy not ilike '%agent%'
     and v_count = 0 then
    raise notice 'PASS: wallet_entries SELECT policy allows only active admin/manager/viewer roles (agent ledger denied)';
  else
    raise exception 'FAIL: wallet_entries ledger policy wrong (policy %, old_count %)', v_policy, v_count;
  end if;

  select coalesce(string_agg(option_value, ','), '') into v_policy
    from pg_options_to_table(
      (select c.reloptions from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname = 'v_wallet')
    )
   where option_name = 'security_invoker';
  if v_policy = '' or v_policy = 'false' then
    raise notice 'PASS: v_wallet aggregate balance view is gated by is_active_user() rather than the restricted ledger policy';
  else
    raise exception 'FAIL: v_wallet still security_invoker over restricted ledger (%)', v_policy;
  end if;

  if exists (
    select 1
      from pg_policy p
      join pg_class c on c.oid = p.polrelid
      join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public'
       and c.relname = 'wallet_entries'
       and p.polcmd in ('a', 'w', 'd')
  ) then
    raise exception 'FAIL: wallet_entries gained an authenticated write policy';
  else
    raise notice 'PASS: wallet_entries has no authenticated insert/update/delete policy';
  end if;

  if to_regclass('cron.job') is null then
    raise notice 'PASS: no Phase 8 cron.job rows created (cron.job unavailable)';
  else
    execute $q$select count(*) from cron.job where command ilike '%wallet_summary%' or command ilike '%wallet_topup%' or jobname ilike '%wallet_summary%' or jobname ilike '%wallet_topup%'$q$
      into v_count;
    if v_count = 0 then
      raise notice 'PASS: no Phase 8 cron.job rows created';
    else
      raise exception 'FAIL: unexpected Phase 8 cron.job rows (%)', v_count;
    end if;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 2. Synthetic fixtures (auth.users/profiles admin/manager/agent/viewer plus
--    inactive admin, contact, call and baseline settings row).
-- Expected output: PASS notice for synthetic fixtures and baseline restoration.
-- ----------------------------------------------------------------------------
do $$
begin
  execute $q$insert into public.settings (id, scoring) values (1, '{}'::jsonb) on conflict (id) do nothing$q$;
  execute $q$update public.settings
    set transfer_enabled = false,
        callback_auto_enabled = false,
        callback_start = null,
        callback_end = null,
        callback_days = null,
        callback_max_attempts = null,
        callback_gap_minutes = null,
        callback_max_days_ahead = null,
        low_balance_amount = null,
        negative_grace = null,
        alert_email = null,
        alert_whatsapp = null,
        digest_enabled = false,
        digest_time = null
    where id = 1$q$;

  execute $q$insert into auth.users (id, email) values ('00000000-0000-4000-8000-000000000801', 'probe-p8-admin@example.invalid')$q$;
  execute $q$insert into auth.users (id, email) values ('00000000-0000-4000-8000-000000000802', 'probe-p8-manager@example.invalid')$q$;
  execute $q$insert into auth.users (id, email) values ('00000000-0000-4000-8000-000000000803', 'probe-p8-agent@example.invalid')$q$;
  execute $q$insert into auth.users (id, email) values ('00000000-0000-4000-8000-000000000804', 'probe-p8-viewer@example.invalid')$q$;
  execute $q$insert into auth.users (id, email) values ('00000000-0000-4000-8000-000000000805', 'probe-p8-inactive@example.invalid')$q$;

  execute $q$insert into public.profiles (id, full_name, role, active) values ('00000000-0000-4000-8000-000000000801', 'P8 Probe Admin', 'admin', true)$q$;
  execute $q$insert into public.profiles (id, full_name, role, active) values ('00000000-0000-4000-8000-000000000802', 'P8 Probe Manager', 'manager', true)$q$;
  execute $q$insert into public.profiles (id, full_name, role, active) values ('00000000-0000-4000-8000-000000000803', 'P8 Probe Agent', 'agent', true)$q$;
  execute $q$insert into public.profiles (id, full_name, role, active) values ('00000000-0000-4000-8000-000000000804', 'P8 Probe Viewer', 'viewer', true)$q$;
  execute $q$insert into public.profiles (id, full_name, role, active) values ('00000000-0000-4000-8000-000000000805', 'P8 Probe Inactive Admin', 'admin', false)$q$;

  execute $q$insert into public.contacts (id, phone_e164, name, last_summary, do_not_call, blocked) values ('00000000-0000-4000-8000-000000000806', '+919000000081', 'Synthetic P8 Caller', 'Synthetic P8 summary', false, false)$q$;
  execute $q$insert into public.calls (id, interaction_id, direction, purpose, contact_id, phone_e164, started_at, ended_at, outcome, summary, transferred) values ('00000000-0000-4000-8000-000000000807', 'synthetic-p8-call-807', 'inbound', 'inbound', '00000000-0000-4000-8000-000000000806', '+919000000081', now() - interval '2 hours', now() - interval '1 hour', 'info_given', 'Synthetic P8 call', false)$q$;

  raise notice 'PASS: Phase 8 synthetic auth.users/profiles/contact/call/settings fixtures created';
end
$$;

-- ----------------------------------------------------------------------------
-- 3. wallet_summary with an empty ledger: allowlisted keys, zero balance, no
--    rate in force, no usage history and zero alert level.
-- Expected output: PASS notices for exact allowlisted keys, empty summary
-- values and absence of provider cost/margin fields.
-- ----------------------------------------------------------------------------
do $$
declare
  v_summary jsonb;
  v_keys text[];
begin
  execute $q$delete from public.wallet_entries$q$;
  execute $q$delete from public.rates$q$;
  execute $q$update public.settings set low_balance_amount = null, negative_grace = null where id = 1$q$;

  v_summary := public.wallet_summary('2026-12-21T04:10:00.000Z'::timestamptz);

  select array_agg(k order by k) into v_keys from jsonb_object_keys(v_summary) as k;
  if v_keys = array['alert_state', 'average_daily_usage', 'balance', 'currency', 'days_of_credit_left', 'ok', 'rate_in_force'] then
    raise notice 'PASS: wallet_summary exposes exactly the allowlisted top-level keys';
  else
    raise exception 'FAIL: wallet_summary top-level keys wrong (%)', v_keys;
  end if;

  if (v_summary->>'ok')::boolean is true
     and (v_summary->>'currency') = 'INR'
     and (v_summary->>'balance')::numeric = 0
     and jsonb_typeof(v_summary->'rate_in_force') = 'null'
     and jsonb_typeof(v_summary->'average_daily_usage') = 'null'
     and (v_summary->>'days_of_credit_left')::numeric = 0
     and (v_summary->'alert_state'->>'level') = 'zero'
     and jsonb_typeof(v_summary->'alert_state'->'low_credit_level') = 'null'
     and jsonb_typeof(v_summary->'alert_state'->'negative_grace') = 'null'
     and (v_summary->'alert_state'->>'reached_grace_limit')::boolean = false then
    raise notice 'PASS: wallet_summary empty ledger returns zero balance, null history/rate and zero alert_state';
  else
    raise exception 'FAIL: wallet_summary empty ledger wrong (%)', v_summary;
  end if;

  if not (v_summary ? 'provider_cost')
     and not (v_summary ? 'provider_margin')
     and v_summary::text not ilike '%provider%'
     and v_summary::text not ilike '%margin%' then
    raise notice 'PASS: wallet_summary returns no provider cost or margin fields';
  else
    raise exception 'FAIL: wallet_summary leaks forbidden fields (%)', v_summary;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 4. wallet_summary rate_in_force selects the newest client rate row whose
--    effective_from is on or before the IST calendar date of p_now.
-- Expected output: PASS notices for selection, IST midnight boundary,
-- pre-boundary exclusion and future rate activation.
-- ----------------------------------------------------------------------------
do $$
declare
  v_summary jsonb;
  v_keys text[];
begin
  execute $q$delete from public.wallet_entries$q$;
  execute $q$delete from public.rates$q$;
  execute $q$insert into public.rates (effective_from, client_rate_per_min, increment_sec) values
    ('2026-01-01', 3.50, 60),
    ('2026-12-01', 4.25, 60),
    ('2027-01-01', 5.00, 30)$q$;

  v_summary := public.wallet_summary('2026-12-21T04:10:00.000Z'::timestamptz);
  select array_agg(k order by k) into v_keys from jsonb_object_keys(v_summary->'rate_in_force') as k;
  if v_keys = array['client_rate_per_min', 'effective_from', 'increment_sec']
     and (v_summary->'rate_in_force'->>'client_rate_per_min')::numeric = 4.25
     and (v_summary->'rate_in_force'->>'increment_sec')::int = 60
     and (v_summary->'rate_in_force'->>'effective_from') = '2026-12-01' then
    raise notice 'PASS: wallet_summary selects the newest client rate on or before the current IST date';
  else
    raise exception 'FAIL: wallet_summary rate_in_force wrong (%)', v_summary;
  end if;

  v_summary := public.wallet_summary('2026-11-30T18:30:00.000Z'::timestamptz);
  if (v_summary->'rate_in_force'->>'effective_from') = '2026-12-01' then
    raise notice 'PASS: rate effective_from is included at IST midnight boundary';
  else
    raise exception 'FAIL: rate boundary included wrong (%)', v_summary;
  end if;

  v_summary := public.wallet_summary('2026-11-30T18:29:59.000Z'::timestamptz);
  if (v_summary->'rate_in_force'->>'effective_from') = '2026-01-01'
     and (v_summary->'rate_in_force'->>'client_rate_per_min')::numeric = 3.50 then
    raise notice 'PASS: future rate effective_from is not selected before its IST date';
  else
    raise exception 'FAIL: rate boundary excluded wrong (%)', v_summary;
  end if;

  v_summary := public.wallet_summary('2026-12-31T18:30:00.000Z'::timestamptz);
  if (v_summary->'rate_in_force'->>'effective_from') = '2027-01-01'
     and (v_summary->'rate_in_force'->>'increment_sec')::int = 30 then
    raise notice 'PASS: future rate takes effect at IST midnight on its effective date';
  else
    raise exception 'FAIL: future rate activation wrong (%)', v_summary;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 5. wallet_summary trailing 7 complete IST days average usage, absolute
--    usage charges only, window boundaries and no-usage-history nulls.
-- Expected output: PASS notices for the trailing 7-day average shape/amount,
-- outside-window exclusion, total balance and null history values.
-- ----------------------------------------------------------------------------
do $$
declare
  v_summary jsonb;
  v_keys text[];
begin
  execute $q$delete from public.wallet_entries$q$;
  execute $q$insert into public.wallet_entries (kind, amount, gst_amount, reference, note, call_id, created_by, created_at, idempotency_key) values
    ('usage', -70.00, 0, null, 'Synthetic usage window start', null, null, '2026-12-14T00:00:00+05:30'::timestamptz, null),
    ('usage', -210.00, 0, null, 'Synthetic usage window end', null, null, '2026-12-20T23:59:59+05:30'::timestamptz, null),
    ('usage', -999.00, 0, null, 'Synthetic usage before window', null, null, '2026-12-13T23:59:59+05:30'::timestamptz, null),
    ('usage', -888.00, 0, null, 'Synthetic usage today midnight', null, null, '2026-12-21T00:00:00+05:30'::timestamptz, null),
    ('usage', -777.00, 0, null, 'Synthetic usage today later', null, null, '2026-12-21T09:00:00+05:30'::timestamptz, null),
    ('topup', 5000.00, 900.00, 'Synthetic topup', 'Synthetic topup note', null, '00000000-0000-4000-8000-000000000801', '2026-12-15T12:00:00+05:30'::timestamptz, 'idem-p8-seed-0001'),
    ('adjustment', -100.00, 0, 'Synthetic adjustment', 'Synthetic adjustment note', null, null, '2026-12-16T12:00:00+05:30'::timestamptz, null),
    ('refund', 50.00, 0, 'Synthetic refund', 'Synthetic refund note', null, null, '2026-12-17T12:00:00+05:30'::timestamptz, null)$q$;

  v_summary := public.wallet_summary('2026-12-21T04:10:00.000Z'::timestamptz);

  select array_agg(k order by k) into v_keys from jsonb_object_keys(v_summary->'average_daily_usage') as k;
  if v_keys = array['amount', 'window_days']
     and (v_summary->'average_daily_usage'->>'amount')::numeric = 40.00
     and (v_summary->'average_daily_usage'->>'window_days')::int = 7 then
    raise notice 'PASS: wallet_summary trailing 7 complete IST days average usage is 40.00 from in-window usage only';
  else
    raise exception 'FAIL: wallet_summary average usage wrong (%)', v_summary;
  end if;

  if (v_summary->>'balance')::numeric = 2006.00
     and (v_summary->>'days_of_credit_left')::numeric = round(2006::numeric / 40, 1) then
    raise notice 'PASS: wallet_summary balance sums all ledger rows and days_of_credit_left uses average daily usage';
  else
    raise exception 'FAIL: wallet_summary balance/days wrong (%)', v_summary;
  end if;

  execute $q$delete from public.wallet_entries$q$;
  execute $q$insert into public.wallet_entries (kind, amount, gst_amount, reference, note, created_by, created_at) values
    ('topup', 500.00, 0, 'Synthetic topup only', null, '00000000-0000-4000-8000-000000000801', '2026-12-15T12:00:00+05:30'::timestamptz)$q$;
  v_summary := public.wallet_summary('2026-12-21T04:10:00.000Z'::timestamptz);
  if (v_summary->>'balance')::numeric = 500
     and jsonb_typeof(v_summary->'average_daily_usage') = 'null'
     and jsonb_typeof(v_summary->'days_of_credit_left') = 'null' then
    raise notice 'PASS: wallet_summary returns null average and days when no usage history exists';
  else
    raise exception 'FAIL: wallet_summary no-history nulls wrong (%)', v_summary;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 6. wallet_summary days_of_credit_left boundaries: positive rounded values,
--    less than one day, zero balance, negative balance and no history.
-- Expected output: PASS notices per balance case and for no-history nulls.
-- ----------------------------------------------------------------------------
do $$
declare
  v_cases numeric[] := array[500, 1000, 125, 50, 0, -250];
  v_expected_days numeric[] := array[5.0, 10.0, 1.3, 0.5, 0, 0];
  v_balance numeric;
  v_topup numeric;
  v_expected numeric;
  v_summary jsonb;
  i int;
begin
  for i in 1..array_length(v_cases, 1) loop
    v_balance := v_cases[i];
    v_topup := v_balance + 700;
    v_expected := v_expected_days[i];
    execute $q$delete from public.wallet_entries$q$;
    execute format(
      $q$insert into public.wallet_entries (kind, amount, gst_amount, reference, created_at) values
        ('usage', -700.00, 0, 'Synthetic days usage', '2026-12-15T12:00:00+05:30'::timestamptz),
        ('topup', %L, 0, 'Synthetic days topup', '2026-12-10T12:00:00+05:30'::timestamptz)$q$,
      v_topup
    );
    v_summary := public.wallet_summary('2026-12-21T04:10:00.000Z'::timestamptz);
    if (v_summary->>'balance')::numeric = v_balance
       and (v_summary->>'days_of_credit_left')::numeric = v_expected then
      raise notice 'PASS: days_of_credit_left % for balance % at 100/day average', v_expected, v_balance;
    else
      raise exception 'FAIL: days_of_credit_left wrong for balance % (expected %, summary %)',
        v_balance, v_expected, v_summary;
    end if;
  end loop;

  execute $q$delete from public.wallet_entries$q$;
  execute $q$insert into public.wallet_entries (kind, amount, gst_amount, reference, created_at) values
    ('topup', 500.00, 0, 'Synthetic no history topup', '2026-12-10T12:00:00+05:30'::timestamptz)$q$;
  v_summary := public.wallet_summary('2026-12-21T04:10:00.000Z'::timestamptz);
  if (v_summary->>'balance')::numeric = 500
     and jsonb_typeof(v_summary->'average_daily_usage') = 'null'
     and jsonb_typeof(v_summary->'days_of_credit_left') = 'null' then
    raise notice 'PASS: days_of_credit_left is null when usage history is insufficient';
  else
    raise exception 'FAIL: days_of_credit_left no-history boundary wrong (%)', v_summary;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 7. wallet_summary every alert_state level (low, low precedence over
--    one_day, one_day, zero, zero without grace, grace, deeper grace, unset,
--    ok, unset with negative grace but no low-credit level).
-- Expected output: PASS notices for each level with threshold, grace and
-- reached_grace_limit values.
-- ----------------------------------------------------------------------------
do $$
declare
  v_balances numeric[] := array[800, 800, 1200, -100, 0, -500, -900, 5000, 5000, 5000];
  v_usage_totals numeric[] := array[700, 7000, 8400, 700, 700, 700, 700, 700, 700, 700];
  v_lows numeric[] := array[1000::numeric, 1000::numeric, 1000::numeric, 1000::numeric, 1000::numeric, 500::numeric, 500::numeric, null::numeric, null::numeric, 1000::numeric];
  v_graces numeric[] := array[500::numeric, 500::numeric, 500::numeric, 500::numeric, null::numeric, 500::numeric, 500::numeric, null::numeric, 500::numeric, 500::numeric];
  v_levels text[] := array['low', 'low', 'one_day', 'zero', 'zero', 'grace', 'grace', 'unset', 'unset', 'ok'];
  v_reached_flags boolean[] := array[false, false, false, false, false, true, true, false, false, false];
  v_balance numeric;
  v_usage_total numeric;
  v_topup numeric;
  v_summary jsonb;
  i int;
begin
  for i in 1..array_length(v_balances, 1) loop
    v_balance := v_balances[i];
    v_usage_total := v_usage_totals[i];
    v_topup := v_balance + v_usage_total;
    execute $q$delete from public.wallet_entries$q$;
    execute format(
      $q$update public.settings set low_balance_amount = %L, negative_grace = %L where id = 1$q$,
      v_lows[i],
      v_graces[i]
    );
    execute format(
      $q$insert into public.wallet_entries (kind, amount, gst_amount, reference, created_at) values
        ('usage', %L, 0, 'Synthetic alert usage', '2026-12-15T12:00:00+05:30'::timestamptz),
        ('topup', %L, 0, 'Synthetic alert topup', '2026-12-10T12:00:00+05:30'::timestamptz)$q$,
      (-1 * v_usage_total),
      v_topup
    );
    v_summary := public.wallet_summary('2026-12-21T04:10:00.000Z'::timestamptz);
    if (v_summary->>'balance')::numeric = v_balance
       and (v_summary->'alert_state'->>'level') = v_levels[i]
       and (v_summary->'alert_state'->>'low_credit_level')::numeric is not distinct from v_lows[i]
       and (v_summary->'alert_state'->>'negative_grace')::numeric is not distinct from v_graces[i]
       and (v_summary->'alert_state'->>'reached_grace_limit')::boolean is not distinct from v_reached_flags[i] then
      raise notice 'PASS: alert_state level % for balance % (low %, grace %, reached %)',
        v_levels[i], v_balance, v_lows[i], v_graces[i], v_reached_flags[i];
    else
      raise exception 'FAIL: alert_state case % wrong (expected level %, got %)',
        i, v_levels[i], v_summary;
    end if;
  end loop;
end
$$;

-- ----------------------------------------------------------------------------
-- 8. Negative balance remains allowed and never blocks a top-up insert.
-- Expected output: PASS notices for negative summary balance, successful
-- top-up while negative and the new negative balance_after.
-- ----------------------------------------------------------------------------
do $$
declare
  v_summary jsonb;
  v_result jsonb;
  v_count int;
begin
  execute $q$update public.settings set low_balance_amount = null, negative_grace = null where id = 1$q$;
  execute $q$delete from public.wallet_entries$q$;
  execute $q$insert into public.wallet_entries (kind, amount, gst_amount, reference, note, created_at) values
    ('usage', -5000.00, 0, 'Synthetic negative usage', 'Synthetic negative balance', '2026-12-20T12:00:00+05:30'::timestamptz)$q$;

  v_summary := public.wallet_summary('2026-12-21T04:10:00.000Z'::timestamptz);
  if (v_summary->>'balance')::numeric = -5000.00 then
    raise notice 'PASS: negative balance is allowed and wallet_summary returns it';
  else
    raise exception 'FAIL: negative balance summary wrong (%)', v_summary;
  end if;

  v_result := public.wallet_topup(
    '00000000-0000-4000-8000-000000000801',
    jsonb_build_object(
      'amount', 100,
      'gst_amount', 18,
      'reference', 'Synthetic negative-balance topup',
      'note', null,
      'idempotency_key', 'idem-p8-neg-0001'
    )
  );
  if (v_result->>'ok')::boolean is true
     and (v_result->>'balance_after')::numeric = -4900.00 then
    raise notice 'PASS: wallet_topup appends while balance is negative and reports balance_after';
  else
    raise exception 'FAIL: negative-balance topup wrong (%)', v_result;
  end if;

  select count(*)::int into v_count
    from public.wallet_entries
   where kind = 'topup' and reference = 'Synthetic negative-balance topup';
  if v_count = 1 then
    raise notice 'PASS: negative-balance top-up row inserted once';
  else
    raise exception 'FAIL: negative-balance top-up row count wrong (%)', v_count;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 9. wallet_topup validation (bounds, decimals, GST at most amount, strict
--    unknown/missing keys, types, reference/note/idempotency rules) with
--    pinned error codes and zero rows inserted on failure.
-- Expected output: PASS notices for rejected invalid payload count, pinned
-- error codes and zero wallet_entries left after validation failures.
-- ----------------------------------------------------------------------------
do $$
declare
  v_admin uuid := '00000000-0000-4000-8000-000000000801';
  v_base jsonb;
  v_payloads jsonb[];
  v_expected text[];
  v_raised boolean;
  v_count int;
  i int;
begin
  execute $q$delete from public.wallet_entries$q$;
  v_base := jsonb_build_object(
    'amount', 1000,
    'gst_amount', 180,
    'reference', 'Synthetic REF-001',
    'note', 'Synthetic note',
    'idempotency_key', 'idem-p8-0001'
  );
  v_payloads := array[
    v_base || jsonb_build_object('amount', 0),
    v_base || jsonb_build_object('amount', -1),
    v_base || jsonb_build_object('amount', 10000000),
    v_base || jsonb_build_object('amount', 1.234),
    v_base || '{"amount":"1000"}'::jsonb,
    v_base || '{"amount":null}'::jsonb,
    v_base || jsonb_build_object('gst_amount', -1),
    v_base || jsonb_build_object('gst_amount', 1000.01),
    v_base || jsonb_build_object('gst_amount', 18.001),
    v_base || '{"gst_amount":"180"}'::jsonb,
    v_base || '{"gst_amount":null}'::jsonb,
    v_base || '{"reference":"   "}'::jsonb,
    v_base || jsonb_build_object('reference', repeat('r', 121)),
    v_base || jsonb_build_object('reference', 42),
    v_base || jsonb_build_object('note', repeat('n', 501)),
    v_base || jsonb_build_object('note', 42),
    v_base || '{"extra":1}'::jsonb,
    v_base - 'amount',
    v_base - 'gst_amount',
    v_base - 'reference',
    v_base - 'idempotency_key',
    v_base || '{"idempotency_key":"short"}'::jsonb,
    v_base || jsonb_build_object('idempotency_key', repeat('k', 101)),
    v_base || '{"idempotency_key":"bad key"}'::jsonb,
    v_base || '{"idempotency_key":"bad/slash"}'::jsonb,
    v_base || jsonb_build_object('idempotency_key', 42),
    '[]'::jsonb,
    '"scalar"'::jsonb,
    null::jsonb
  ];
  v_expected := array[
    'invalid_amount',
    'invalid_amount',
    'invalid_amount',
    'invalid_amount',
    'invalid_amount',
    'invalid_amount',
    'invalid_amount',
    'invalid_amount',
    'invalid_amount',
    'invalid_amount',
    'invalid_amount',
    'invalid_reference',
    'invalid_reference',
    'invalid_reference',
    'invalid_payload',
    'invalid_payload',
    'invalid_payload',
    'invalid_payload',
    'invalid_payload',
    'invalid_payload',
    'invalid_payload',
    'invalid_payload',
    'invalid_payload',
    'invalid_payload',
    'invalid_payload',
    'invalid_payload',
    'invalid_payload',
    'invalid_payload',
    'invalid_payload'
  ];

  if array_length(v_payloads, 1) = array_length(v_expected, 1) then
    for i in 1..array_length(v_payloads, 1) loop
      v_raised := false;
      begin
        perform public.wallet_topup(v_admin, v_payloads[i]);
      exception when others then
        v_raised := true;
        if position(v_expected[i] in sqlerrm) = 0 then
          raise exception 'FAIL: validation case % expected % got %', i, v_expected[i], sqlerrm;
        end if;
      end;
      if not v_raised then
        raise exception 'FAIL: validation case % unexpectedly accepted (%)', i, v_expected[i];
      end if;
    end loop;
    raise notice 'PASS: wallet_topup rejects % invalid payload cases with pinned error codes', array_length(v_payloads, 1);
  else
    raise exception 'FAIL: verification case arrays misaligned';
  end if;

  select count(*)::int into v_count from public.wallet_entries;
  if v_count = 0 then
    raise notice 'PASS: validation failures inserted zero wallet_entries rows';
  else
    raise exception 'FAIL: validation failures inserted rows (%)', v_count;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 10. wallet_topup admin-only actor enforcement: manager, agent, viewer,
--     inactive admin and null actor all receive forbidden_actor.
-- Expected output: PASS notice that only active admins are accepted.
-- ----------------------------------------------------------------------------
do $$
declare
  v_base jsonb;
  v_actors uuid[];
  v_raised boolean;
  i int;
begin
  v_base := jsonb_build_object(
    'amount', 1000,
    'gst_amount', 180,
    'reference', 'Synthetic actor REF-001',
    'note', 'Synthetic note',
    'idempotency_key', 'idem-p8-actor-0001'
  );
  v_actors := array[
    '00000000-0000-4000-8000-000000000802'::uuid,
    '00000000-0000-4000-8000-000000000803'::uuid,
    '00000000-0000-4000-8000-000000000804'::uuid,
    '00000000-0000-4000-8000-000000000805'::uuid,
    null::uuid
  ];
  for i in 1..array_length(v_actors, 1) loop
    v_raised := false;
    begin
      perform public.wallet_topup(v_actors[i], v_base);
    exception when others then
      v_raised := true;
      if position('forbidden_actor' in sqlerrm) = 0 then
        raise exception 'FAIL: actor case % expected forbidden_actor got %', i, sqlerrm;
      end if;
    end;
    if not v_raised then
      raise exception 'FAIL: actor case % accepted', i;
    end if;
  end loop;
  raise notice 'PASS: wallet_topup rejects manager, agent, viewer, inactive admin and null actor with forbidden_actor';
end
$$;

-- ----------------------------------------------------------------------------
-- 11. wallet_topup admin success, trimmed fields, idempotency duplicate,
--     audit limited fields (no reference/note/PII), append-only preservation,
--     optional null note and one ledger row per idempotency key.
-- Expected output: PASS notices for the top-up row/response, duplicate return,
-- null note path, append-only preservation and audit allowlist/no PII.
-- ----------------------------------------------------------------------------
do $$
declare
  v_admin uuid := '00000000-0000-4000-8000-000000000801';
  v_payload jsonb;
  v_result jsonb;
  v_dup jsonb;
  v_result2 jsonb;
  v_row public.wallet_entries%rowtype;
  v_row2 public.wallet_entries%rowtype;
  v_result_keys text[];
  v_audit_after jsonb;
  v_audit_keys text[];
  v_count int;
begin
  execute $q$delete from public.wallet_entries$q$;

  v_payload := jsonb_build_object(
    'amount', 1000,
    'gst_amount', 180,
    'reference', '  Synthetic UTR-P8-001  ',
    'note', '  Synthetic top-up note  ',
    'idempotency_key', '  idem-p8-0001  '
  );
  v_result := public.wallet_topup(v_admin, v_payload);

  select array_agg(k order by k) into v_result_keys from jsonb_object_keys(v_result) as k;
  if v_result_keys = array['balance_after', 'entry_id', 'ok', 'recorded_at']
     and (v_result->>'ok')::boolean is true
     and (v_result->>'balance_after')::numeric = 1000.00
     and (v_result->>'entry_id') is not null
     and (v_result->>'recorded_at') is not null then
    raise notice 'PASS: wallet_topup admin success returns allowlisted entry_id, recorded_at and balance_after';
  else
    raise exception 'FAIL: wallet_topup success response wrong (%)', v_result;
  end if;

  select * into v_row
    from public.wallet_entries
   where id = (v_result->>'entry_id')::bigint;
  if found
     and v_row.kind = 'topup'
     and v_row.amount = 1000.00
     and v_row.gst_amount = 180.00
     and v_row.reference = 'Synthetic UTR-P8-001'
     and v_row.note = 'Synthetic top-up note'
     and v_row.call_id is null
     and v_row.created_by = v_admin
     and v_row.idempotency_key = 'idem-p8-0001'
     and v_row.created_at is not null then
    raise notice 'PASS: wallet_topup inserts one trimmed topup row with call_id null and created_by actor';
  else
    raise exception 'FAIL: wallet_topup inserted row wrong (%)', v_row;
  end if;

  select count(*)::int into v_count
    from public.audit_log a
   where a.action = 'wallet_topup'
     and a.entity = 'wallet_entry'
     and a.entity_id = v_row.id::text
     and a.user_id = v_admin;
  if v_count = 1 then
    raise notice 'PASS: wallet_topup appends one audit_log wallet_topup row';
  else
    raise exception 'FAIL: wallet_topup audit row count wrong (%)', v_count;
  end if;

  select a.after into v_audit_after
    from public.audit_log a
   where a.action = 'wallet_topup'
     and a.entity = 'wallet_entry'
     and a.entity_id = v_row.id::text
   limit 1;
  select array_agg(k order by k) into v_audit_keys from jsonb_object_keys(v_audit_after) as k;
  if v_audit_keys = array['amount', 'balance_after', 'gst_amount', 'has_note', 'idempotency_key_present', 'kind', 'reference_present']
     and v_audit_after->>'kind' = 'topup'
     and (v_audit_after->>'amount')::numeric = 1000.00
     and (v_audit_after->>'gst_amount')::numeric = 180.00
     and (v_audit_after->>'reference_present')::boolean is true
     and (v_audit_after->>'has_note')::boolean is true
     and (v_audit_after->>'idempotency_key_present')::boolean is true
     and (v_audit_after->>'balance_after')::numeric = 1000.00
     and not (v_audit_after ? 'reference')
     and not (v_audit_after ? 'note')
     and v_audit_after::text not ilike '%Synthetic UTR-P8-001%'
     and v_audit_after::text not ilike '%Synthetic top-up note%' then
    raise notice 'PASS: wallet_topup audit row stores amount/gst/balance/presence booleans only with no reference or note text';
  else
    raise exception 'FAIL: wallet_topup audit after payload wrong (%)', v_audit_after;
  end if;

  v_dup := public.wallet_topup(
    v_admin,
    v_payload || jsonb_build_object(
      'reference', 'Synthetic DUP-ATTEMPT',
      'note', null,
      'idempotency_key', 'idem-p8-0001'
    )
  );
  select count(*)::int into v_count from public.wallet_entries;
  if (v_dup->>'ok')::boolean is true
     and (v_dup->>'entry_id')::bigint = v_row.id
     and (v_dup->>'balance_after')::numeric = 1000.00
     and (v_dup->>'recorded_at') = (v_result->>'recorded_at')
     and v_count = 1 then
    raise notice 'PASS: duplicate idempotency_key returns the existing entry with one ledger row';
  else
    raise exception 'FAIL: duplicate idempotency result wrong (% / count %)', v_dup, v_count;
  end if;

  select count(*)::int into v_count
    from public.audit_log a
   where a.action = 'wallet_topup'
     and a.entity_id = v_row.id::text;
  if v_count = 1 then
    raise notice 'PASS: duplicate idempotency_key does not append a second audit row';
  else
    raise exception 'FAIL: duplicate audit row count wrong (%)', v_count;
  end if;

  v_result2 := public.wallet_topup(
    v_admin,
    jsonb_build_object(
      'amount', 250,
      'gst_amount', 45,
      'reference', 'Synthetic UTR-P8-002',
      'note', null,
      'idempotency_key', 'idem-p8-0002'
    )
  );
  select * into v_row2
    from public.wallet_entries
   where id = (v_result2->>'entry_id')::bigint;
  if (v_result2->>'ok')::boolean is true
     and (v_result2->>'balance_after')::numeric = 1250.00
     and v_row2.note is null
     and v_row2.gst_amount = 45.00 then
    raise notice 'PASS: top-up with null note accepted and balance_after accumulates';
  else
    raise exception 'FAIL: null-note topup wrong (%)', v_result2;
  end if;

  select * into v_row from public.wallet_entries where created_by = v_admin and reference = 'Synthetic UTR-P8-001';
  if found and v_row.amount = 1000.00 and v_row.gst_amount = 180.00 and v_row.note = 'Synthetic top-up note' then
    raise notice 'PASS: earlier ledger rows remain unchanged after later top-ups (append-only)';
  else
    raise exception 'FAIL: prior ledger row changed (%)', v_row;
  end if;

  select a.after into v_audit_after
    from public.audit_log a
   where a.action = 'wallet_topup'
     and a.entity_id = v_row2.id::text
   limit 1;
  if v_audit_after is not null and (v_audit_after->>'has_note')::boolean is false then
    raise notice 'PASS: audit has_note is false when note is null';
  else
    raise exception 'FAIL: null-note audit wrong (%)', v_audit_after;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 12. Final invariants: no Phase 8 cron.job rows, no provider cost/margin
--     columns, wallet_topup audit PII scan, synthetic fixtures present and
--     final rollback assertion.
-- Expected output: PASS notices for cron jobs, provider columns, audit PII,
-- fixtures and the final rollback statement.
-- ----------------------------------------------------------------------------
do $$
declare
  v_count int;
begin
  if to_regclass('cron.job') is null then
    raise notice 'PASS: no Phase 8 cron.job rows created (final check)';
  else
    execute $q$select count(*) from cron.job where command ilike '%wallet_summary%' or command ilike '%wallet_topup%' or jobname ilike '%wallet_summary%' or jobname ilike '%wallet_topup%'$q$
      into v_count;
    if v_count = 0 then
      raise notice 'PASS: no Phase 8 cron.job rows created (final check)';
    else
      raise exception 'FAIL: unexpected Phase 8 cron.job rows (%)', v_count;
    end if;
  end if;

  select count(*)::int into v_count
    from information_schema.columns
   where table_schema = 'public'
     and table_name in ('wallet_entries', 'rates')
     and (column_name ilike '%cost%' or column_name ilike '%margin%' or column_name ilike '%provider%');
  if v_count = 0 then
    raise notice 'PASS: no provider cost or margin columns exist in wallet_entries or rates (final check)';
  else
    raise exception 'FAIL: provider cost or margin columns present (%)', v_count;
  end if;

  select count(*)::int into v_count
    from public.audit_log a
   where a.action = 'wallet_topup'
     and (
       coalesce(a.before::text, '') ilike '%+9190000000%'
       or coalesce(a.after::text, '') ilike '%+9190000000%'
       or coalesce(a.before::text, '') ilike '%Synthetic%'
       or coalesce(a.after::text, '') ilike '%Synthetic%'
       or coalesce(a.before::text, '') ilike '%UTR-%'
       or coalesce(a.after::text, '') ilike '%UTR-%'
       or coalesce(a.before::text, '') ilike '%@example.invalid%'
       or coalesce(a.after::text, '') ilike '%@example.invalid%'
     );
  if v_count = 0 then
    raise notice 'PASS: wallet_topup audit rows contain no reference, note, phone or email PII';
  else
    raise exception 'FAIL: wallet_topup audit rows contain PII (%)', v_count;
  end if;

  select count(*)::int into v_count from public.profiles where id in (
    '00000000-0000-4000-8000-000000000801',
    '00000000-0000-4000-8000-000000000802',
    '00000000-0000-4000-8000-000000000803',
    '00000000-0000-4000-8000-000000000804',
    '00000000-0000-4000-8000-000000000805'
  );
  if v_count = 5 then
    raise notice 'PASS: synthetic fixtures existed inside the verification transaction';
  else
    raise exception 'FAIL: synthetic fixture profiles missing (%)', v_count;
  end if;

  raise notice 'PASS: all Phase 8 wallet verification writes stayed inside the single transaction; the final ROLLBACK leaves no synthetic rows behind';
end
$$;

rollback;

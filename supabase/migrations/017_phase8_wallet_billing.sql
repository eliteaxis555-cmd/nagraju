-- ============================================================================
-- 017_phase8_wallet_billing.sql
-- Phase 8 - Safety-Net Jobs, Wallet & Billing, Reports & Alerts
-- Paste order: 17 (run after 016_followups_callbacks_transfers.sql; frozen 001-016
-- are unchanged - no earlier migration is edited)
--
-- NEW migration after Phase 7's 016. Defines the prepaid wallet/billing
-- database contract consumed by the browser-facing wallet-summary and
-- wallet-topup Edge Functions and the /credit screen (WALLET-01, WALLET-03,
-- WALLET-04, UI-11, UI-14, SEC-01, SEC-02, SEC-03, SEC-04, PRIV-04):
--
--   1. Additive ledger schema (re-runnable):
--        wallet_entries.idempotency_key text
--        unique partial index wallet_entries_idempotency_key_unique on
--          (idempotency_key) where idempotency_key is not null
--        index wallet_entries_kind_created_idx on (kind, created_at desc)
--
--   2. public.wallet_summary(p_now timestamptz) -> jsonb (SECURITY DEFINER,
--      pinned search_path = '', service_role-only execute):
--      returns the exact allowlisted summary:
--        { ok, balance, currency, rate_in_force, days_of_credit_left,
--          average_daily_usage, alert_state }
--      * balance is round(sum(wallet_entries.amount), 2) across the whole
--        append-only ledger (negative balances are valid and never blocked);
--      * rate_in_force is the latest client-rate row whose effective_from is
--        on or before the IST calendar date of p_now (or null when absent);
--      * average_daily_usage is the trailing 7 complete IST calendar days
--        ending at IST midnight of the current day, using usage debits
--        (kind = 'usage', abs(amount)); null when no usage rows exist;
--      * days_of_credit_left is round(balance / average daily usage, 1),
--        0 when balance is zero or negative, and null when there is no
--        positive usage history to estimate from;
--      * alert_state.level is one of low, one_day, zero, grace, unset, ok
--        with precedence: zero/grace (balance <= 0; grace when a negative
--        grace limit is set and reached), low (low-credit level set and
--        balance at or below it), one_day (days_of_credit_left <= 1), unset
--        (low-credit level not set), else ok. It carries low_credit_level,
--        negative_grace and reached_grace_limit (threshold fields only).
--      Only client-rate data is read; no provider cost or margin never exists.
--
--   3. public.wallet_topup(p_actor uuid, p_payload jsonb) -> jsonb
--      (SECURITY DEFINER, pinned search_path = '', service_role-only execute):
--      * admin-only through public.require_dashboard_actor(p_actor,
--        array['admin']);
--      * strict allowlist of keys {amount, gst_amount, reference, note,
--        idempotency_key} (unknown/missing keys rejected as invalid_payload);
--      * amount finite > 0, <= 9999999, at most 2 decimals; gst_amount finite
--        >= 0, <= amount, at most 2 decimals (invalid_amount);
--      * reference trimmed 1..120 chars (invalid_reference); note null or
--        trimmed <= 500 chars; idempotency_key trimmed 8..100 chars matching
--        ^[A-Za-z0-9._:-]+$ (invalid_payload);
--      * duplicate idempotency_key returns the existing entry without
--        inserting; unique_violation races re-read the existing keyed row;
--      * inserts one append-only kind='topup' row with positive amount,
--        recorded gst_amount, reference, trimmed-or-null note, call_id null,
--        created_by actor id and idempotency_key. Existing rows are never
--        updated or deleted and no update/delete RPC exists;
--      * balance_after is round(sum(wallet_entries.amount), 2) after the
--        insert (never blocked when negative);
--      * appends an audit_log row with action = 'wallet_topup', entity =
--        'wallet_entry', entity_id = entry id text and an after payload with
--        kind, amount, gst_amount, reference_present, has_note,
--        idempotency_key_present and balance_after only - never reference or
--        note text and never provider cost or margin fields.
--
--  4. Ledger read restriction (HI-01, SEC-01/SEC-02):
--        Replace the 006 wallet_entries_select_active policy with
--        wallet_entries_select_ledger_roles so only active admin/manager/
--        viewer profiles can SELECT ledger rows; agents use wallet_summary.
--        Recreate the aggregate v_wallet as an owner-privileged view gated by
--        public.is_active_user() so the balance card stays available to every
--        active role without exposing ledger columns. No column or row data
--        is widened for anon/unauthenticated or write access.
--
-- Security: both functions are SECURITY DEFINER with pinned search_path = ''
-- and schema-qualified references; EXECUTE is revoked from public, anon and
-- authenticated and granted ONLY to service_role. No authenticated write
-- grants, RLS policy widening, table-level writes or view writes are added.
-- The only RLS change is the narrower wallet_entries SELECT policy above.
-- No new tables, triggers, sequences or Realtime publication changes.
--
-- No new pg_cron schedules are created and no cron.schedule statement appears
-- in this file (Phase 8 job scheduling lives in later plans).
-- No provider cost or margin column/field is added or returned anywhere.
-- No secret literals appear here (no API keys, signing secrets or bearer
-- tokens) and this file never references environment files.
--
-- Re-runnable: ADD COLUMN IF NOT EXISTS, CREATE INDEX IF NOT EXISTS,
-- CREATE OR REPLACE FUNCTION and REVOKE/GRANT statements are idempotent.
--
-- Expected result: "Success. No rows returned" on a fresh project. Re-running
-- the file also succeeds (NOTICEs only).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Step 1: additive ledger columns and indexes (idempotent)
-- ----------------------------------------------------------------------------
alter table public.wallet_entries add column if not exists idempotency_key text;

create unique index if not exists wallet_entries_idempotency_key_unique
  on public.wallet_entries (idempotency_key)
  where idempotency_key is not null;

create index if not exists wallet_entries_kind_created_idx
  on public.wallet_entries (kind, created_at desc);

-- ----------------------------------------------------------------------------
-- Step 2: public.wallet_summary(p_now timestamptz) -> jsonb
-- Client-rate-only prepaid credit summary for all active dashboard roles.
-- ----------------------------------------------------------------------------
create or replace function public.wallet_summary(p_now timestamptz)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := coalesce(p_now, now());
  v_today date;
  v_window_start timestamptz;
  v_window_end timestamptz;
  v_balance numeric(14, 2);
  v_rate public.rates%rowtype;
  v_rate_json jsonb := null;
  v_usage_total numeric(14, 2);
  v_usage_count int;
  v_average jsonb := null;
  v_average_amount numeric(14, 2);
  v_days numeric;
  v_low numeric(12, 2);
  v_grace numeric(12, 2);
  v_reached boolean := false;
  v_level text;
  v_alert jsonb;
begin
  v_today := (v_now at time zone 'Asia/Kolkata')::date;
  v_window_end := (v_today::timestamp at time zone 'Asia/Kolkata');
  v_window_start := ((v_today - 7)::timestamp at time zone 'Asia/Kolkata');

  select round(coalesce(sum(w.amount), 0), 2)
    into v_balance
    from public.wallet_entries w;

  select r.*
    into v_rate
    from public.rates r
   where r.effective_from <= v_today
   order by r.effective_from desc, r.id desc
   limit 1;

  if found then
    v_rate_json := jsonb_build_object(
      'client_rate_per_min', round(v_rate.client_rate_per_min, 2),
      'increment_sec', v_rate.increment_sec,
      'effective_from', v_rate.effective_from::text
    );
  end if;

  select coalesce(sum(abs(w.amount)), 0), count(*)
    into v_usage_total, v_usage_count
    from public.wallet_entries w
   where w.kind = 'usage'
     and w.created_at >= v_window_start
     and w.created_at < v_window_end;

  if v_usage_count > 0 then
    v_average_amount := round(v_usage_total / 7.0, 2);
    v_average := jsonb_build_object(
      'amount', v_average_amount,
      'window_days', 7
    );
  end if;

  if v_balance <= 0 then
    v_days := 0;
  elsif v_average_amount is not null and v_average_amount > 0 then
    v_days := round(v_balance / v_average_amount, 1);
  else
    v_days := null;
  end if;

  select s.low_balance_amount, s.negative_grace
    into v_low, v_grace
    from public.settings s
   where s.id = 1;

  v_reached := v_grace is not null and v_balance <= (-1 * v_grace);

  if v_balance <= 0 then
    if v_reached then
      v_level := 'grace';
    else
      v_level := 'zero';
    end if;
  elsif v_low is not null and v_balance <= v_low then
    v_level := 'low';
  elsif v_days is not null and v_days <= 1 then
    v_level := 'one_day';
  elsif v_low is null then
    v_level := 'unset';
  else
    v_level := 'ok';
  end if;

  v_alert := jsonb_build_object(
    'level', v_level,
    'low_credit_level', v_low,
    'negative_grace', v_grace,
    'reached_grace_limit', v_reached
  );

  return jsonb_build_object(
    'ok', true,
    'balance', v_balance,
    'currency', 'INR',
    'rate_in_force', v_rate_json,
    'days_of_credit_left', v_days,
    'average_daily_usage', v_average,
    'alert_state', v_alert
  );
end;
$$;

revoke all on function public.wallet_summary(timestamptz) from public, anon, authenticated;
grant execute on function public.wallet_summary(timestamptz) to service_role;

-- ----------------------------------------------------------------------------
-- Step 3: public.wallet_topup(p_actor uuid, p_payload jsonb) -> jsonb
-- Admin-only append-only top-up recording with idempotency and PII-free audit.
-- ----------------------------------------------------------------------------
create or replace function public.wallet_topup(p_actor uuid, p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor public.profiles%rowtype;
  v_key_name text;
  v_raw_amount numeric;
  v_raw_gst numeric;
  v_amount numeric(12, 2);
  v_gst numeric(12, 2);
  v_raw_reference text;
  v_reference text;
  v_raw_note text;
  v_note text;
  v_idempotency_key text;
  v_existing public.wallet_entries%rowtype;
  v_entry_id bigint;
  v_created_at timestamptz;
  v_balance_after numeric(14, 2);
begin
  v_actor := public.require_dashboard_actor(p_actor, array['admin']);

  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception 'invalid_payload' using errcode = '22023';
  end if;

  for v_key_name in select jsonb_object_keys(p_payload) loop
    if v_key_name not in ('amount', 'gst_amount', 'reference', 'note', 'idempotency_key') then
      raise exception 'invalid_payload' using errcode = '22023';
    end if;
  end loop;

  if not (p_payload ? 'amount')
     or not (p_payload ? 'gst_amount')
     or not (p_payload ? 'reference')
     or not (p_payload ? 'idempotency_key') then
    raise exception 'invalid_payload' using errcode = '22023';
  end if;

  if jsonb_typeof(p_payload->'amount') <> 'number'
     or jsonb_typeof(p_payload->'gst_amount') <> 'number' then
    raise exception 'invalid_amount' using errcode = '22023';
  end if;

  v_raw_amount := (p_payload->>'amount')::numeric;
  v_raw_gst := (p_payload->>'gst_amount')::numeric;

  if v_raw_amount is null
     or v_raw_amount = 'NaN'::numeric
     or v_raw_amount = 'Infinity'::numeric
     or v_raw_amount = '-Infinity'::numeric
     or v_raw_amount <= 0
     or v_raw_amount > 9999999
     or v_raw_amount <> round(v_raw_amount, 2) then
    raise exception 'invalid_amount' using errcode = '22023';
  end if;

  if v_raw_gst is null
     or v_raw_gst = 'NaN'::numeric
     or v_raw_gst = 'Infinity'::numeric
     or v_raw_gst = '-Infinity'::numeric
     or v_raw_gst < 0
     or v_raw_gst > v_raw_amount
     or v_raw_gst <> round(v_raw_gst, 2) then
    raise exception 'invalid_amount' using errcode = '22023';
  end if;

  if jsonb_typeof(p_payload->'reference') <> 'string' then
    raise exception 'invalid_reference' using errcode = '22023';
  end if;
  v_raw_reference := p_payload->>'reference';
  v_reference := btrim(v_raw_reference, E' \t\r\n');
  if char_length(v_reference) < 1 or char_length(v_reference) > 120 then
    raise exception 'invalid_reference' using errcode = '22023';
  end if;

  if (p_payload ? 'note') and jsonb_typeof(p_payload->'note') <> 'null' then
    if jsonb_typeof(p_payload->'note') <> 'string' then
      raise exception 'invalid_payload' using errcode = '22023';
    end if;
    v_raw_note := p_payload->>'note';
    v_note := btrim(v_raw_note, E' \t\r\n');
    if char_length(v_note) > 500 then
      raise exception 'invalid_payload' using errcode = '22023';
    end if;
    if char_length(v_note) = 0 then
      v_note := null;
    end if;
  else
    v_note := null;
  end if;

  if jsonb_typeof(p_payload->'idempotency_key') <> 'string' then
    raise exception 'invalid_payload' using errcode = '22023';
  end if;
  v_idempotency_key := btrim(p_payload->>'idempotency_key', E' \t\r\n');
  if char_length(v_idempotency_key) < 8
     or char_length(v_idempotency_key) > 100
     or v_idempotency_key !~ '^[A-Za-z0-9._:-]+$' then
    raise exception 'invalid_payload' using errcode = '22023';
  end if;

  v_amount := round(v_raw_amount, 2);
  v_gst := round(v_raw_gst, 2);

  select w.*
    into v_existing
    from public.wallet_entries w
   where w.idempotency_key = v_idempotency_key
   limit 1;

  if found then
    select round(coalesce(sum(w.amount), 0), 2)
      into v_balance_after
      from public.wallet_entries w;
    return jsonb_build_object(
      'ok', true,
      'entry_id', v_existing.id,
      'recorded_at', v_existing.created_at,
      'balance_after', v_balance_after
    );
  end if;

  begin
    insert into public.wallet_entries (
      kind,
      amount,
      gst_amount,
      reference,
      note,
      call_id,
      created_by,
      idempotency_key
    )
    values (
      'topup',
      v_amount,
      v_gst,
      v_reference,
      v_note,
      null,
      v_actor.id,
      v_idempotency_key
    )
    returning id, created_at into v_entry_id, v_created_at;
  exception when unique_violation then
    select w.*
      into v_existing
      from public.wallet_entries w
     where w.idempotency_key = v_idempotency_key
     limit 1;
    if not found then
      raise exception 'store_error' using errcode = '23505';
    end if;
    select round(coalesce(sum(w.amount), 0), 2)
      into v_balance_after
      from public.wallet_entries w;
    return jsonb_build_object(
      'ok', true,
      'entry_id', v_existing.id,
      'recorded_at', v_existing.created_at,
      'balance_after', v_balance_after
    );
  end;

  select round(coalesce(sum(w.amount), 0), 2)
    into v_balance_after
    from public.wallet_entries w;

  insert into public.audit_log (user_id, action, entity, entity_id, before, after)
  values (
    v_actor.id,
    'wallet_topup',
    'wallet_entry',
    v_entry_id::text,
    null,
    jsonb_build_object(
      'kind', 'topup',
      'amount', v_amount,
      'gst_amount', v_gst,
      'reference_present', true,
      'has_note', v_note is not null,
      'idempotency_key_present', true,
      'balance_after', v_balance_after
    )
  );

  return jsonb_build_object(
    'ok', true,
    'entry_id', v_entry_id,
    'recorded_at', v_created_at,
    'balance_after', v_balance_after
  );
end;
$$;

revoke all on function public.wallet_topup(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.wallet_topup(uuid, jsonb) to service_role;

-- ----------------------------------------------------------------------------
-- Step 4: restrict wallet_entries ledger reads to admin/manager/viewer roles
-- (HI-01, SEC-01/SEC-02). Agents use wallet_summary only; the aggregate
-- v_wallet balance view stays readable by every active role through an
-- is_active_user() gate so no ledger detail (reference, note, call, GST)
-- leaks. No authenticated write privilege is created or widened.
-- ----------------------------------------------------------------------------
drop policy if exists wallet_entries_select_active on public.wallet_entries;
drop policy if exists wallet_entries_select_ledger_roles on public.wallet_entries;
create policy wallet_entries_select_ledger_roles on public.wallet_entries
  for select to authenticated
  using (
    public.is_active_user()
    and public.current_profile_role() in ('admin', 'manager', 'viewer')
  );

create or replace view public.v_wallet
  with (security_invoker = false)
  as
  select coalesce(sum(w.amount), 0) as balance
  from public.wallet_entries w
  where public.is_active_user();

revoke all on table public.v_wallet from public, anon, authenticated;
grant select on table public.v_wallet to authenticated;

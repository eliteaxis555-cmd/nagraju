-- ============================================================================
-- Phase 8 guard jobs verification snippets - migration 021 scope
-- (JOB-04, JOB-05, JOB-06, WALLET-03, TICKET-04, OPS-03, T-8-25..T-8-29)
--
-- NOT A MIGRATION. Run this file manually in Supabase Dashboard -> SQL Editor
-- AFTER pasting 021_phase8_guard_jobs.sql. Never add it to the paste order.
--
-- Everything runs inside one BEGIN ... ROLLBACK transaction; the final
-- ROLLBACK discards the transaction so the run leaves no synthetic rows
-- behind. All fixture values are synthetic (fixed synthetic UUIDs
-- 00000000-0000-4000-8000-0000000085xx, synthetic summaries/dates and fixed
-- synthetic timestamps). Every insert/update/delete and assertion runs inside
-- DO blocks (dynamic EXECUTE for fixture writes) so the file contains no bare
-- DDL/DML lines outside DO blocks and stays rollback-only.
--
-- Coverage: tickets.sla_escalated_for_due_at timestamptz nullable column;
-- all four migration 021 functions SECURITY DEFINER with pinned empty
-- search_path and service_role-only EXECUTE (anon/authenticated denied); no
-- cron rows created for the guard cycle functions; phase8_sla_gate_open false
-- for SQL null, JSON null, empty, non-object, zero, negative, non-numeric and
-- JSON null values and true for positive numeric entries (numbers and numeric
-- strings); wallet guard ok/unset levels insert zero notifications, low,
-- one_day, zero and grace levels insert one pending wallet_alert with the
-- constant body, dedupe key with 6-hour bucket, sent false and delivery_status
-- pending, repeat in the same 6-hour bucket inserts zero, later 6-hour bucket
-- inserts one, a level change in the same bucket alerts immediately, negative
-- balance remains allowed and settings/wallet rows are never mutated; ticket
-- SLA gate closed returns zeros with zero DML, gate open near window is at
-- most 60 minutes with body using request number only, past due inserts
-- ticket_due_past and escalates one priority level once per due_at (low to
-- normal, normal to high, high to urgent, urgent unchanged), records constant
-- ticket_events sla_escalated with created_by null and no PII, repeated run
-- does not duplicate/escalate, changed due_at re-escalates once; capacity
-- watch null/nonpositive limit returns unconfigured with zero notifications,
-- limit 10 yields within/near/at_limit with peak 6/7/10 and limit 4 boundary
-- 2.8 yields within at peak 2 and near at peak 3, overlap spanning window
-- start counted once, same 15-minute bucket dedupes and next bucket alerts,
-- bodies name peak and limit only with no PII; no provider cost/margin fields.
--
-- Expected output: PASS notices for every proof and a final rollback with no
-- synthetic rows left behind.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Catalog and security checks before synthetic fixtures
-- ----------------------------------------------------------------------------
do $$
declare
  v_sig text;
  v_count int;
  v_col record;
begin
  select count(*)::int into v_count
    from information_schema.columns
   where table_schema = 'public'
     and table_name = 'tickets'
     and column_name = 'sla_escalated_for_due_at'
     and data_type = 'timestamp with time zone'
     and is_nullable = 'YES';
  if v_count = 1 then
    raise notice 'PASS: tickets.sla_escalated_for_due_at timestamptz nullable column exists';
  else
    raise exception 'FAIL: tickets.sla_escalated_for_due_at column missing or wrong (%)', v_count;
  end if;

  foreach v_sig in array array[
    'public.phase8_sla_gate_open()',
    'public.phase8_wallet_guard_cycle(timestamp with time zone)',
    'public.phase8_ticket_sla_cycle(timestamp with time zone)',
    'public.phase8_capacity_watch_cycle(timestamp with time zone)'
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

  if to_regclass('cron.job') is null then
    raise notice 'PASS: no guard cron.job rows created (cron.job unavailable)';
  else
    execute $q$select count(*) from cron.job
      where command ilike '%phase8_wallet_guard_cycle%'
         or command ilike '%phase8_ticket_sla_cycle%'
         or command ilike '%phase8_capacity_watch_cycle%'
         or command ilike '%phase8_sla_gate_open%'$q$
      into v_count;
    if v_count = 0 then
      raise notice 'PASS: no cron.job rows call the guard cycle functions';
    else
      raise exception 'FAIL: unexpected guard cron.job rows (%)', v_count;
    end if;
  end if;

  select count(*)::int into v_count
    from information_schema.columns
   where table_schema = 'public'
     and table_name = 'tickets'
     and (column_name ilike '%provider%' or column_name ilike '%margin%');
  if v_count = 0 then
    raise notice 'PASS: no provider cost or margin columns added to tickets';
  else
    raise exception 'FAIL: provider cost or margin column found on tickets (%)', v_count;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 2. Isolate synthetic fixtures (all rolled back at the end)
-- ----------------------------------------------------------------------------
do $$
begin
  execute $q$insert into public.settings (id, scoring) values (1, '{}'::jsonb) on conflict (id) do nothing$q$;
  execute $q$update public.settings
    set sla_hours = null,
        low_balance_amount = null,
        negative_grace = null,
        purchased_concurrency_limit = null
    where id = 1$q$;
  execute $q$delete from public.notifications$q$;
  execute $q$delete from public.wallet_entries$q$;
  execute $q$delete from public.calls$q$;
  execute $q$update public.tickets set status = 'closed'$q$;
  raise notice 'PASS: synthetic fixture isolation applied inside rollback transaction';
end
$$;

-- ----------------------------------------------------------------------------
-- 3. phase8_sla_gate_open: false for null/empty/nonpositive/non-numeric,
--    true for a positive numeric entry.
-- ----------------------------------------------------------------------------
do $$
declare
  v_jsons text[] := array[
    '{}',
    '[]',
    '{"high":0}',
    '{"high":-2}',
    '{"high":"soon"}',
    '{"high":null}',
    '{"normal":""}',
    '{"high":2.5}',
    '{"high":"2"}',
    '{"normal":4}'
  ];
  v_expected boolean[] := array[
    false, false, false, false, false, false, false, true, true, true
  ];
  v_gate boolean;
  i int;
begin
  execute $q$update public.settings set sla_hours = null where id = 1$q$;
  if public.phase8_sla_gate_open() is false then
    raise notice 'PASS: phase8_sla_gate_open false for SQL null sla_hours';
  else
    raise exception 'FAIL: phase8_sla_gate_open true for SQL null sla_hours';
  end if;

  for i in 1..array_length(v_jsons, 1) loop
    execute format(
      $q$update public.settings set sla_hours = %L::jsonb where id = 1$q$,
      v_jsons[i]
    );
    v_gate := public.phase8_sla_gate_open();
    if v_gate is not distinct from v_expected[i] then
      raise notice 'PASS: phase8_sla_gate_open % for %', v_gate, v_jsons[i];
    else
      raise exception 'FAIL: phase8_sla_gate_open % for % (expected %)',
        v_gate, v_jsons[i], v_expected[i];
    end if;
  end loop;
end
$$;

-- ----------------------------------------------------------------------------
-- 4a. Wallet guard ok/unset levels: zero alerts.
-- ----------------------------------------------------------------------------
do $$
declare
  v_res jsonb;
  v_count int;
begin
  execute $q$delete from public.notifications$q$;
  execute $q$delete from public.wallet_entries$q$;
  execute $q$update public.settings
    set low_balance_amount = null, negative_grace = null, sla_hours = null
    where id = 1$q$;
  execute $q$insert into public.wallet_entries (kind, amount, gst_amount, reference, created_at)
    values ('topup', 5000.00, 0, 'Synthetic guard topup', '2026-12-10T12:00:00+05:30'::timestamptz)$q$;

  v_res := public.phase8_wallet_guard_cycle('2026-12-21T04:00:00.000Z'::timestamptz);
  if (v_res->>'ok')::boolean is true
     and (v_res->>'level') = 'unset'
     and (v_res->>'alerts_created')::int = 0 then
    raise notice 'PASS: wallet guard unset level inserts zero alerts';
  else
    raise exception 'FAIL: wallet guard unset level wrong (%)', v_res;
  end if;

  execute $q$update public.settings
    set low_balance_amount = 1000, negative_grace = 500
    where id = 1$q$;
  v_res := public.phase8_wallet_guard_cycle('2026-12-21T04:00:00.000Z'::timestamptz);
  if (v_res->>'ok')::boolean is true
     and (v_res->>'level') = 'ok'
     and (v_res->>'alerts_created')::int = 0 then
    raise notice 'PASS: wallet guard ok level inserts zero alerts';
  else
    raise exception 'FAIL: wallet guard ok level wrong (%)', v_res;
  end if;

  execute $q$select count(*) from public.notifications$q$ into v_count;
  if v_count = 0 then
    raise notice 'PASS: wallet guard ok/unset create zero notifications';
  else
    raise exception 'FAIL: wallet guard ok/unset created notifications (%)', v_count;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 4b. Wallet guard low level, pending notification body/dedupe, same 6-hour
--     bucket repeat, later bucket alert, level change alerts immediately and
--     settings/ledger are never mutated.
-- ----------------------------------------------------------------------------
do $$
declare
  v_res jsonb;
  v_count int;
  v_row public.notifications%rowtype;
  v_bucket text;
  v_settings_before text;
  v_settings_after text;
  v_wallet_before numeric;
  v_wallet_after numeric;
begin
  execute $q$delete from public.notifications$q$;
  execute $q$delete from public.wallet_entries$q$;
  execute $q$update public.settings
    set low_balance_amount = 1000, negative_grace = 500
    where id = 1$q$;
  execute $q$insert into public.wallet_entries (kind, amount, gst_amount, reference, created_at)
    values ('topup', 800.00, 0, 'Synthetic low topup', '2026-12-10T12:00:00+05:30'::timestamptz)$q$;

  select row_to_json(s)::text into v_settings_before from public.settings s where s.id = 1;
  select round(coalesce(sum(w.amount), 0), 2) into v_wallet_before from public.wallet_entries w;

  v_bucket := floor(extract(epoch from '2026-12-21T04:00:00.000Z'::timestamptz) / 21600)::bigint::text;
  v_res := public.phase8_wallet_guard_cycle('2026-12-21T04:00:00.000Z'::timestamptz);
  if (v_res->>'ok')::boolean is true
     and (v_res->>'level') = 'low'
     and (v_res->>'alerts_created')::int = 1 then
    raise notice 'PASS: wallet guard low level inserts one alert';
  else
    raise exception 'FAIL: wallet guard low level wrong (%)', v_res;
  end if;

  select * into v_row
    from public.notifications n
   where n.kind = 'wallet_alert'
     and n.ref_id = 'low';
  if v_row.id is not null
     and v_row.body = 'Credit balance is low'
     and v_row.sent is false
     and v_row.delivery_status = 'pending'
     and v_row.dedupe_key = 'wallet_guard:low:' || v_bucket then
    raise notice 'PASS: wallet guard low alert pending with constant body and 6-hour dedupe key';
  else
    raise exception 'FAIL: wallet guard low alert row wrong (%)', row_to_json(v_row);
  end if;

  select row_to_json(s)::text into v_settings_after from public.settings s where s.id = 1;
  select round(coalesce(sum(w.amount), 0), 2) into v_wallet_after from public.wallet_entries w;
  if v_settings_after = v_settings_before
     and v_wallet_after = v_wallet_before
     and (select count(*) from public.wallet_entries) = 1 then
    raise notice 'PASS: wallet guard never mutates settings or wallet rows';
  else
    raise exception 'FAIL: wallet guard mutated settings/wallet';
  end if;

  v_res := public.phase8_wallet_guard_cycle('2026-12-21T04:00:00.000Z'::timestamptz);
  if (v_res->>'alerts_created')::int = 0 then
    raise notice 'PASS: wallet guard repeat in same 6-hour bucket inserts zero';
  else
    raise exception 'FAIL: wallet guard repeat same bucket wrong (%)', v_res;
  end if;

  v_res := public.phase8_wallet_guard_cycle('2026-12-21T05:59:59.000Z'::timestamptz);
  if (v_res->>'level') = 'low' and (v_res->>'alerts_created')::int = 0 then
    raise notice 'PASS: wallet guard late in same 6-hour bucket inserts zero';
  else
    raise exception 'FAIL: wallet guard same bucket boundary wrong (%)', v_res;
  end if;

  v_res := public.phase8_wallet_guard_cycle('2026-12-21T06:00:00.000Z'::timestamptz);
  if (v_res->>'level') = 'low' and (v_res->>'alerts_created')::int = 1 then
    raise notice 'PASS: wallet guard next 6-hour bucket repeats alert';
  else
    raise exception 'FAIL: wallet guard next bucket wrong (%)', v_res;
  end if;

  execute $q$select count(*) from public.notifications where kind = 'wallet_alert' and ref_id = 'low'$q$
    into v_count;
  if v_count = 2 then
    raise notice 'PASS: wallet guard low alerts count two after next bucket';
  else
    raise exception 'FAIL: wallet guard low alert count wrong (%)', v_count;
  end if;

  -- Level change in the same timestamp has its own key and alerts immediately.
  execute $q$delete from public.wallet_entries$q$;
  execute $q$insert into public.wallet_entries (kind, amount, gst_amount, reference, created_at) values
    ('usage', -100.00, 0, 'Synthetic zero usage', '2026-12-15T12:00:00+05:30'::timestamptz),
    ('topup', 100.00, 0, 'Synthetic zero topup', '2026-12-10T12:00:00+05:30'::timestamptz)$q$;
  v_bucket := floor(extract(epoch from '2026-12-21T06:00:00.000Z'::timestamptz) / 21600)::bigint::text;
  v_res := public.phase8_wallet_guard_cycle('2026-12-21T06:00:00.000Z'::timestamptz);
  if (v_res->>'level') = 'zero' and (v_res->>'alerts_created')::int = 1 then
    raise notice 'PASS: wallet guard level change has its own dedupe key and alerts immediately';
  else
    raise exception 'FAIL: wallet guard level change wrong (%)', v_res;
  end if;

  select * into v_row
    from public.notifications n
   where n.kind = 'wallet_alert'
     and n.ref_id = 'zero';
  if v_row.body = 'Credit balance is at or below zero; calls continue'
     and v_row.delivery_status = 'pending'
     and v_row.sent is false
     and v_row.dedupe_key = 'wallet_guard:zero:' || v_bucket then
    raise notice 'PASS: wallet guard zero alert body and dedupe key correct';
  else
    raise exception 'FAIL: wallet guard zero alert row wrong (%)', row_to_json(v_row);
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 4c. Wallet guard one_day level.
-- ----------------------------------------------------------------------------
do $$
declare
  v_res jsonb;
  v_row public.notifications%rowtype;
  v_bucket text;
begin
  execute $q$delete from public.notifications$q$;
  execute $q$delete from public.wallet_entries$q$;
  execute $q$update public.settings
    set low_balance_amount = 10, negative_grace = 50
    where id = 1$q$;
  execute $q$insert into public.wallet_entries (kind, amount, gst_amount, reference, created_at) values
    ('usage', -700.00, 0, 'Synthetic one_day usage', '2026-12-15T12:00:00+05:30'::timestamptz),
    ('topup', 750.00, 0, 'Synthetic one_day topup', '2026-12-10T12:00:00+05:30'::timestamptz)$q$;

  v_bucket := floor(extract(epoch from '2026-12-21T08:00:00.000Z'::timestamptz) / 21600)::bigint::text;
  v_res := public.phase8_wallet_guard_cycle('2026-12-21T08:00:00.000Z'::timestamptz);
  if (v_res->>'level') = 'one_day' and (v_res->>'alerts_created')::int = 1 then
    raise notice 'PASS: wallet guard one_day level inserts one alert';
  else
    raise exception 'FAIL: wallet guard one_day level wrong (%)', v_res;
  end if;

  select * into v_row
    from public.notifications n
   where n.kind = 'wallet_alert'
     and n.ref_id = 'one_day';
  if v_row.body = 'About one day of credit left'
     and v_row.delivery_status = 'pending'
     and v_row.sent is false
     and v_row.dedupe_key = 'wallet_guard:one_day:' || v_bucket then
    raise notice 'PASS: wallet guard one_day alert body and dedupe key correct';
  else
    raise exception 'FAIL: wallet guard one_day alert row wrong (%)', row_to_json(v_row);
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 4d. Wallet guard grace level, negative balance allowed and still no
--     settings/wallet mutation.
-- ----------------------------------------------------------------------------
do $$
declare
  v_res jsonb;
  v_row public.notifications%rowtype;
  v_summary jsonb;
  v_bucket text;
  v_balance numeric;
  v_count int;
begin
  execute $q$delete from public.notifications$q$;
  execute $q$delete from public.wallet_entries$q$;
  execute $q$update public.settings
    set low_balance_amount = 1000, negative_grace = 500
    where id = 1$q$;
  execute $q$insert into public.wallet_entries (kind, amount, gst_amount, reference, created_at) values
    ('usage', -600.00, 0, 'Synthetic grace usage', '2026-12-15T12:00:00+05:30'::timestamptz),
    ('topup', 100.00, 0, 'Synthetic grace topup', '2026-12-10T12:00:00+05:30'::timestamptz)$q$;

  v_bucket := floor(extract(epoch from '2026-12-21T10:00:00.000Z'::timestamptz) / 21600)::bigint::text;
  v_res := public.phase8_wallet_guard_cycle('2026-12-21T10:00:00.000Z'::timestamptz);
  if (v_res->>'level') = 'grace' and (v_res->>'alerts_created')::int = 1 then
    raise notice 'PASS: wallet guard grace level inserts one alert for negative balance';
  else
    raise exception 'FAIL: wallet guard grace level wrong (%)', v_res;
  end if;

  select * into v_row
    from public.notifications n
   where n.kind = 'wallet_alert'
     and n.ref_id = 'grace';
  if v_row.body = 'Credit balance reached the negative grace limit; calls continue'
     and v_row.delivery_status = 'pending'
     and v_row.sent is false
     and v_row.dedupe_key = 'wallet_guard:grace:' || v_bucket then
    raise notice 'PASS: wallet guard grace alert body and dedupe key correct';
  else
    raise exception 'FAIL: wallet guard grace alert row wrong (%)', row_to_json(v_row);
  end if;

  v_summary := public.wallet_summary('2026-12-21T10:00:00.000Z'::timestamptz);
  select round(coalesce(sum(w.amount), 0), 2), count(*)::int
    into v_balance, v_count
    from public.wallet_entries w;
  if (v_summary->>'balance')::numeric = -500
     and v_balance = -500
     and v_count = 2
     and (select low_balance_amount from public.settings where id = 1) = 1000
     and (select negative_grace from public.settings where id = 1) = 500 then
    raise notice 'PASS: negative balance remains allowed and guard leaves settings/wallet untouched';
  else
    raise exception 'FAIL: wallet guard grace mutation or balance wrong (%)', v_summary;
  end if;

  v_res := public.phase8_wallet_guard_cycle('2026-12-21T10:00:00.000Z'::timestamptz);
  if (v_res->>'alerts_created')::int = 0 then
    raise notice 'PASS: wallet guard grace repeat same bucket inserts zero';
  else
    raise exception 'FAIL: wallet guard grace repeat wrong (%)', v_res;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 5a. Ticket SLA gate closed: exact zero result with zero DML.
-- ----------------------------------------------------------------------------
do $$
declare
  v_res jsonb;
  v_t public.tickets%rowtype;
  v_notifications int;
  v_events int;
begin
  execute $q$delete from public.notifications$q$;
  execute $q$update public.settings set sla_hours = null where id = 1$q$;
  execute $q$insert into public.tickets
    (id, type, priority, status, summary, due_at, updated_at)
    values (
      '00000000-0000-4000-8000-000000008501',
      'product_followup',
      'normal',
      'open',
      'Synthetic gate closed request',
      '2026-12-21T03:50:00.000Z'::timestamptz,
      '2026-12-01T00:00:00.000Z'::timestamptz
    )$q$;

  v_res := public.phase8_ticket_sla_cycle('2026-12-21T04:00:00.000Z'::timestamptz);
  if (v_res->>'ok')::boolean is true
     and (v_res->>'gate_open')::boolean is false
     and (v_res->>'near')::int = 0
     and (v_res->>'past')::int = 0
     and (v_res->>'alerts_created')::int = 0
     and (v_res->>'escalated')::int = 0 then
    raise notice 'PASS: ticket SLA gate closed returns exact zero result';
  else
    raise exception 'FAIL: ticket SLA gate closed result wrong (%)', v_res;
  end if;

  select * into v_t from public.tickets where id = '00000000-0000-4000-8000-000000008501';
  select count(*)::int into v_notifications from public.notifications;
  select count(*)::int into v_events from public.ticket_events where ticket_id = v_t.id;
  if v_t.priority = 'normal'
     and v_t.sla_escalated_for_due_at is null
     and v_t.updated_at = '2026-12-01T00:00:00.000Z'::timestamptz
     and v_notifications = 0
     and v_events = 0 then
    raise notice 'PASS: ticket SLA gate closed performs zero DML';
  else
    raise exception 'FAIL: ticket SLA gate closed mutated data';
  end if;

  execute $q$update public.tickets set status = 'closed' where id = '00000000-0000-4000-8000-000000008501'$q$;
end
$$;

-- ----------------------------------------------------------------------------
-- 5b. Ticket SLA gate open: near window (<= 60 minutes), past alerts,
--     one-level escalation capped at urgent, constant PII-free ticket_events,
--     dedupe and once-per-due_at escalation on repeat runs.
-- ----------------------------------------------------------------------------
do $$
declare
  v_res jsonb;
  v_t public.tickets%rowtype;
  v_n public.tickets%rowtype;
  v_ev public.ticket_events%rowtype;
  v_notif public.notifications%rowtype;
  v_label text;
  v_count int;
  v_epoch text;
begin
  execute $q$delete from public.notifications$q$;
  execute $q$update public.settings set sla_hours = '{"normal":4}'::jsonb where id = 1$q$;

  execute $q$insert into public.tickets
    (id, type, priority, status, summary, due_at, updated_at)
    values
    ('00000000-0000-4000-8000-000000008502', 'product_followup', 'low', 'open',
     'Synthetic near exactly 60', '2026-12-21T05:00:00.000Z'::timestamptz,
     '2026-12-01T00:00:00.000Z'::timestamptz),
    ('00000000-0000-4000-8000-000000008503', 'product_followup', 'normal', 'open',
     'Synthetic later 61', '2026-12-21T05:01:00.000Z'::timestamptz,
     '2026-12-01T00:00:00.000Z'::timestamptz),
    ('00000000-0000-4000-8000-000000008504', 'product_followup', 'high', 'in_progress',
     'Synthetic near 30', '2026-12-21T04:30:00.000Z'::timestamptz,
     '2026-12-01T00:00:00.000Z'::timestamptz)$q$;

  v_res := public.phase8_ticket_sla_cycle('2026-12-21T04:00:00.000Z'::timestamptz);
  if (v_res->>'gate_open')::boolean is true
     and (v_res->>'near')::int = 2
     and (v_res->>'past')::int = 0
     and (v_res->>'alerts_created')::int = 2
     and (v_res->>'escalated')::int = 0 then
    raise notice 'PASS: ticket SLA near window includes exactly 60 minutes and excludes 61 minutes';
  else
    raise exception 'FAIL: ticket SLA near result wrong (%)', v_res;
  end if;

  select * into v_t from public.tickets where id = '00000000-0000-4000-8000-000000008502';
  v_label := 'T-' || lpad(v_t.number::text, 4, '0');
  v_epoch := floor(extract(epoch from v_t.due_at))::bigint::text;
  select * into v_notif
    from public.notifications n
   where n.kind = 'ticket_due_near'
     and n.ref_id = v_t.id::text;
  if v_notif.id is not null
     and v_notif.body = 'Request ' || v_label || ' is due soon'
     and v_notif.sent is false
     and v_notif.delivery_status = 'pending'
     and v_notif.dedupe_key = 'ticket_due_near:' || v_t.id::text || ':' || v_epoch then
    raise notice 'PASS: ticket SLA near alert body uses request number only and correct dedupe key';
  else
    raise exception 'FAIL: ticket SLA near alert row wrong (%)', row_to_json(v_notif);
  end if;

  select count(*)::int into v_count
    from public.notifications n
   where n.ref_id = '00000000-0000-4000-8000-000000008503';
  if v_count = 0 then
    raise notice 'PASS: ticket SLA later than 60 minutes creates no near alert';
  else
    raise exception 'FAIL: ticket SLA later ticket alerted (%)', v_count;
  end if;

  v_res := public.phase8_ticket_sla_cycle('2026-12-21T04:00:00.000Z'::timestamptz);
  if (v_res->>'near')::int = 2
     and (v_res->>'alerts_created')::int = 0
     and (v_res->>'escalated')::int = 0 then
    raise notice 'PASS: ticket SLA repeat near run duplicates nothing';
  else
    raise exception 'FAIL: ticket SLA repeat near result wrong (%)', v_res;
  end if;

  execute $q$insert into public.tickets
    (id, type, priority, status, summary, due_at, updated_at)
    values
    ('00000000-0000-4000-8000-000000008505', 'product_followup', 'low', 'open',
     'Synthetic past low', '2026-12-21T03:55:00.000Z'::timestamptz,
     '2026-12-01T00:00:00.000Z'::timestamptz),
    ('00000000-0000-4000-8000-000000008506', 'product_followup', 'normal', 'in_progress',
     'Synthetic past normal', '2026-12-21T03:55:00.000Z'::timestamptz,
     '2026-12-01T00:00:00.000Z'::timestamptz),
    ('00000000-0000-4000-8000-000000008507', 'product_followup', 'high', 'waiting_customer',
     'Synthetic past high', '2026-12-21T03:55:00.000Z'::timestamptz,
     '2026-12-01T00:00:00.000Z'::timestamptz),
    ('00000000-0000-4000-8000-000000008508', 'product_followup', 'urgent', 'open',
     'Synthetic past urgent', '2026-12-21T03:55:00.000Z'::timestamptz,
     '2026-12-01T00:00:00.000Z'::timestamptz)$q$;

  v_res := public.phase8_ticket_sla_cycle('2026-12-21T04:00:00.000Z'::timestamptz);
  if (v_res->>'gate_open')::boolean is true
     and (v_res->>'near')::int = 2
     and (v_res->>'past')::int = 4
     and (v_res->>'alerts_created')::int = 4
     and (v_res->>'escalated')::int = 4 then
    raise notice 'PASS: ticket SLA past tickets alert and escalate one level';
  else
    raise exception 'FAIL: ticket SLA past result wrong (%)', v_res;
  end if;

  if (select priority::text from public.tickets where id = '00000000-0000-4000-8000-000000008505') = 'normal'
     and (select priority::text from public.tickets where id = '00000000-0000-4000-8000-000000008506') = 'high'
     and (select priority::text from public.tickets where id = '00000000-0000-4000-8000-000000008507') = 'urgent'
     and (select priority::text from public.tickets where id = '00000000-0000-4000-8000-000000008508') = 'urgent' then
    raise notice 'PASS: ticket SLA priority mapping low->normal, normal->high, high->urgent, urgent stays urgent';
  else
    raise exception 'FAIL: ticket SLA priority mapping wrong';
  end if;

  select * into v_t from public.tickets where id = '00000000-0000-4000-8000-000000008506';
  if v_t.sla_escalated_for_due_at = v_t.due_at
     and v_t.updated_at = '2026-12-21T04:00:00.000Z'::timestamptz then
    raise notice 'PASS: ticket SLA sets escalation marker and updated_at';
  else
    raise exception 'FAIL: ticket SLA escalation marker/updated_at wrong (%)', row_to_json(v_t);
  end if;

  select * into v_ev
    from public.ticket_events te
   where te.ticket_id = '00000000-0000-4000-8000-000000008506'
     and te.kind = 'sla_escalated';
  if v_ev.id is not null
     and v_ev.body = 'Request escalated after due time'
     and v_ev.created_by is null
     and v_ev.created_at = '2026-12-21T04:00:00.000Z'::timestamptz
     and v_ev.body !~ '\+?[0-9]{10}' then
    raise notice 'PASS: ticket SLA ticket_events sla_escalated constant body with no PII';
  else
    raise exception 'FAIL: ticket SLA ticket_events row wrong (%)', row_to_json(v_ev);
  end if;

  v_label := 'T-' || lpad(v_t.number::text, 4, '0');
  v_epoch := floor(extract(epoch from v_t.due_at))::bigint::text;
  select * into v_notif
    from public.notifications n
   where n.kind = 'ticket_due_past'
     and n.ref_id = v_t.id::text;
  if v_notif.id is not null
     and v_notif.body = 'Request ' || v_label || ' is past its due time'
     and v_notif.sent is false
     and v_notif.delivery_status = 'pending'
     and v_notif.dedupe_key = 'ticket_due_past:' || v_t.id::text || ':' || v_epoch then
    raise notice 'PASS: ticket SLA past alert body uses request number only and correct dedupe key';
  else
    raise exception 'FAIL: ticket SLA past alert row wrong (%)', row_to_json(v_notif);
  end if;

  -- Repeat for the same due_at: no duplicates and no second escalation.
  v_res := public.phase8_ticket_sla_cycle('2026-12-21T04:00:00.000Z'::timestamptz);
  if (v_res->>'near')::int = 2
     and (v_res->>'past')::int = 4
     and (v_res->>'alerts_created')::int = 0
     and (v_res->>'escalated')::int = 0 then
    raise notice 'PASS: ticket SLA repeat run neither duplicates alerts nor escalates again';
  else
    raise exception 'FAIL: ticket SLA repeat run wrong (%)', v_res;
  end if;

  select count(*)::int into v_count
    from public.ticket_events te
   where te.kind = 'sla_escalated'
     and te.ticket_id in (
       '00000000-0000-4000-8000-000000008505',
       '00000000-0000-4000-8000-000000008506',
       '00000000-0000-4000-8000-000000008507',
       '00000000-0000-4000-8000-000000008508'
     );
  if v_count = 4
     and (select count(*) from public.notifications where kind = 'ticket_due_past') = 4
     and (select priority::text from public.tickets where id = '00000000-0000-4000-8000-000000008506') = 'high' then
    raise notice 'PASS: ticket SLA repeat leaves one escalation event and one past alert per ticket';
  else
    raise exception 'FAIL: ticket SLA repeat duplicated rows (%)', v_count;
  end if;

  -- Changed due_at is distinct from the marker, so it alerts/escalates once.
  execute $q$update public.tickets
    set due_at = '2026-12-21T03:59:00.000Z'::timestamptz
    where id = '00000000-0000-4000-8000-000000008505'$q$;
  v_res := public.phase8_ticket_sla_cycle('2026-12-21T04:00:00.000Z'::timestamptz);
  if (v_res->>'alerts_created')::int = 1
     and (v_res->>'escalated')::int = 1
     and (select priority::text from public.tickets where id = '00000000-0000-4000-8000-000000008505') = 'high' then
    raise notice 'PASS: ticket SLA changed due_at alerts and escalates once';
  else
    raise exception 'FAIL: ticket SLA changed due_at wrong (%)', v_res;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 6a. Capacity watch: null/nonpositive limit unconfigured, limit 10
--     within/near/at_limit, 15-minute bucket dedupe and next-bucket alert.
-- ----------------------------------------------------------------------------
do $$
declare
  v_res jsonb;
  v_count int;
  v_notif public.notifications%rowtype;
  v_bucket text;
  v_keys text[];
  i int;
begin
  execute $q$delete from public.notifications$q$;
  execute $q$delete from public.calls$q$;
  execute $q$update public.settings set purchased_concurrency_limit = null where id = 1$q$;

  v_res := public.phase8_capacity_watch_cycle('2030-06-15T12:05:00.000Z'::timestamptz);
  if (v_res->>'ok')::boolean is true
     and (v_res->>'configured')::boolean is false
     and (v_res->>'peak')::int = 0
     and jsonb_typeof(v_res->'limit') = 'null'
     and (v_res->>'status') = 'unconfigured'
     and (v_res->>'alerts_created')::int = 0 then
    raise notice 'PASS: capacity watch null limit returns unconfigured and zero alerts';
  else
    raise exception 'FAIL: capacity watch null limit wrong (%)', v_res;
  end if;

  execute $q$update public.settings set purchased_concurrency_limit = 0 where id = 1$q$;
  v_res := public.phase8_capacity_watch_cycle('2030-06-15T12:05:00.000Z'::timestamptz);
  if (v_res->>'configured')::boolean is false
     and jsonb_typeof(v_res->'limit') = 'null'
     and (v_res->>'status') = 'unconfigured'
     and (v_res->>'alerts_created')::int = 0 then
    raise notice 'PASS: capacity watch nonpositive limit returns unconfigured without inventing a limit';
  else
    raise exception 'FAIL: capacity watch nonpositive limit wrong (%)', v_res;
  end if;

  select count(*)::int into v_count
    from public.notifications
   where kind = 'capacity_alert';
  if v_count = 0 then
    raise notice 'PASS: capacity watch unconfigured inserts zero notifications';
  else
    raise exception 'FAIL: capacity watch unconfigured created notifications (%)', v_count;
  end if;

  execute $q$update public.settings set purchased_concurrency_limit = 10 where id = 1$q$;
  for i in 1..6 loop
    execute format(
      $q$insert into public.calls
        (id, direction, purpose, started_at, ended_at, duration_sec)
        values (%L, 'inbound', 'inbound',
                '2030-06-15T11:55:00.000Z'::timestamptz,
                '2030-06-15T12:03:00.000Z'::timestamptz, 480)$q$,
      '00000000-0000-4000-8000-0000000085' || lpad((19 + i)::text, 2, '0')
    );
  end loop;

  v_res := public.phase8_capacity_watch_cycle('2030-06-15T12:05:00.000Z'::timestamptz);
  if (v_res->>'configured')::boolean is true
     and (v_res->>'peak')::int = 6
     and (v_res->>'limit')::int = 10
     and (v_res->>'status') = 'within'
     and (v_res->>'alerts_created')::int = 0 then
    raise notice 'PASS: capacity watch limit 10 peak 6 is within';
  else
    raise exception 'FAIL: capacity watch within case wrong (%)', v_res;
  end if;

  execute $q$insert into public.calls
    (id, direction, purpose, started_at, ended_at, duration_sec)
    values ('00000000-0000-4000-8000-000000008526', 'inbound', 'inbound',
            '2030-06-15T11:55:00.000Z'::timestamptz,
            '2030-06-15T12:03:00.000Z'::timestamptz, 480)$q$;

  v_bucket := floor(extract(epoch from '2030-06-15T12:05:00.000Z'::timestamptz) / 900)::bigint::text;
  v_res := public.phase8_capacity_watch_cycle('2030-06-15T12:05:00.000Z'::timestamptz);
  if (v_res->>'peak')::int = 7
     and (v_res->>'status') = 'near'
     and (v_res->>'alerts_created')::int = 1 then
    raise notice 'PASS: capacity watch limit 10 peak 7 is near and alerts';
  else
    raise exception 'FAIL: capacity watch near case wrong (%)', v_res;
  end if;

  select * into v_notif
    from public.notifications n
   where n.kind = 'capacity_alert'
     and n.ref_id = 'near';
  if v_notif.id is not null
     and v_notif.body = 'Peak concurrent calls 7 against call limit 10'
     and v_notif.sent is false
     and v_notif.delivery_status = 'pending'
     and v_notif.dedupe_key = 'capacity_alert:near:' || v_bucket
     and v_notif.body !~ '\+?[0-9]{10}' then
    raise notice 'PASS: capacity alert body names peak and limit only with 15-minute dedupe key';
  else
    raise exception 'FAIL: capacity alert row wrong (%)', row_to_json(v_notif);
  end if;

  v_res := public.phase8_capacity_watch_cycle('2030-06-15T12:10:00.000Z'::timestamptz);
  if (v_res->>'peak')::int = 7
     and (v_res->>'status') = 'near'
     and (v_res->>'alerts_created')::int = 0 then
    raise notice 'PASS: capacity watch repeat in same 15-minute bucket inserts zero';
  else
    raise exception 'FAIL: capacity watch same bucket wrong (%)', v_res;
  end if;

  v_res := public.phase8_capacity_watch_cycle('2030-06-15T12:16:00.000Z'::timestamptz);
  if (v_res->>'peak')::int = 7
     and (v_res->>'status') = 'near'
     and (v_res->>'alerts_created')::int = 1 then
    raise notice 'PASS: capacity watch next 15-minute bucket alerts again';
  else
    raise exception 'FAIL: capacity watch next bucket wrong (%)', v_res;
  end if;

  select count(*)::int into v_count
    from public.notifications
   where kind = 'capacity_alert'
     and ref_id = 'near';
  if v_count = 2 then
    raise notice 'PASS: capacity watch near notifications count two across buckets';
  else
    raise exception 'FAIL: capacity watch near notification count wrong (%)', v_count;
  end if;

  for i in 1..3 loop
    execute format(
      $q$insert into public.calls
        (id, direction, purpose, started_at, ended_at, duration_sec)
        values (%L, 'inbound', 'inbound',
                '2030-06-15T11:58:00.000Z'::timestamptz,
                '2030-06-15T12:03:00.000Z'::timestamptz, 300)$q$,
      '00000000-0000-4000-8000-0000000085' || (26 + i)::text
    );
  end loop;

  v_res := public.phase8_capacity_watch_cycle('2030-06-15T12:16:00.000Z'::timestamptz);
  if (v_res->>'peak')::int = 10
     and (v_res->>'limit')::int = 10
     and (v_res->>'status') = 'at_limit'
     and (v_res->>'alerts_created')::int = 1 then
    raise notice 'PASS: capacity watch limit 10 peak 10 is at_limit';
  else
    raise exception 'FAIL: capacity watch at_limit case wrong (%)', v_res;
  end if;

  select * into v_notif
    from public.notifications n
   where n.kind = 'capacity_alert'
     and n.ref_id = 'at_limit';
  if v_notif.body = 'Peak concurrent calls 10 against call limit 10'
     and v_notif.delivery_status = 'pending'
     and v_notif.sent is false then
    raise notice 'PASS: capacity at_limit alert body and pending status correct';
  else
    raise exception 'FAIL: capacity at_limit alert row wrong (%)', row_to_json(v_notif);
  end if;

  select array_agg(k order by k) into v_keys from jsonb_object_keys(v_res) as k;
  if v_keys = array['alerts_created', 'configured', 'limit', 'ok', 'peak', 'status']
     and not (v_res ? 'provider_cost')
     and not (v_res ? 'provider_margin')
     and v_res::text not ilike '%provider%'
     and v_res::text not ilike '%margin%' then
    raise notice 'PASS: capacity watch result exposes only allowlisted keys and no provider cost/margin';
  else
    raise exception 'FAIL: capacity watch result keys/fields wrong (%)', v_res;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 6b. Capacity watch limit 4: 70% threshold is 2.8, peak 2 within, peak 3
--     near.
-- ----------------------------------------------------------------------------
do $$
declare
  v_res jsonb;
  v_count int;
  i int;
begin
  execute $q$delete from public.notifications$q$;
  execute $q$delete from public.calls$q$;
  execute $q$update public.settings set purchased_concurrency_limit = 4 where id = 1$q$;

  for i in 1..2 loop
    execute format(
      $q$insert into public.calls
        (id, direction, purpose, started_at, ended_at, duration_sec)
        values (%L, 'inbound', 'inbound',
                '2030-06-15T11:56:00.000Z'::timestamptz,
                '2030-06-15T12:00:00.000Z'::timestamptz, 240)$q$,
      '00000000-0000-4000-8000-0000000085' || (30 + i)::text
    );
  end loop;

  v_res := public.phase8_capacity_watch_cycle('2030-06-15T12:05:00.000Z'::timestamptz);
  if (v_res->>'peak')::int = 2
     and (v_res->>'limit')::int = 4
     and (v_res->>'status') = 'within'
     and (v_res->>'alerts_created')::int = 0 then
    raise notice 'PASS: capacity watch limit 4 peak 2 is within 2.8 threshold';
  else
    raise exception 'FAIL: capacity watch limit 4 peak 2 wrong (%)', v_res;
  end if;

  select count(*)::int into v_count
    from public.notifications
   where kind = 'capacity_alert';
  if v_count = 0 then
    raise notice 'PASS: capacity watch within case inserts zero notifications';
  else
    raise exception 'FAIL: capacity watch within created notifications (%)', v_count;
  end if;

  execute $q$insert into public.calls
    (id, direction, purpose, started_at, ended_at, duration_sec)
    values ('00000000-0000-4000-8000-000000008533', 'inbound', 'inbound',
            '2030-06-15T11:56:00.000Z'::timestamptz,
            '2030-06-15T12:00:00.000Z'::timestamptz, 240)$q$;
  v_res := public.phase8_capacity_watch_cycle('2030-06-15T12:05:00.000Z'::timestamptz);
  if (v_res->>'peak')::int = 3
     and (v_res->>'status') = 'near'
     and (v_res->>'alerts_created')::int = 1 then
    raise notice 'PASS: capacity watch limit 4 peak 3 is near';
  else
    raise exception 'FAIL: capacity watch limit 4 peak 3 wrong (%)', v_res;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 6c. Capacity watch overlap: call spanning window start counted once,
--     out-of-window call excluded.
-- ----------------------------------------------------------------------------
do $$
declare
  v_res jsonb;
  v_count int;
begin
  execute $q$delete from public.notifications$q$;
  execute $q$delete from public.calls$q$;
  execute $q$update public.settings set purchased_concurrency_limit = 4 where id = 1$q$;
  execute $q$insert into public.calls
    (id, direction, purpose, started_at, ended_at, duration_sec)
    values
    ('00000000-0000-4000-8000-000000008534', 'inbound', 'inbound',
     '2030-06-15T11:45:00.000Z'::timestamptz, '2030-06-15T11:52:00.000Z'::timestamptz, 420),
    ('00000000-0000-4000-8000-000000008535', 'inbound', 'inbound',
     '2030-06-15T11:50:00.000Z'::timestamptz, '2030-06-15T11:55:00.000Z'::timestamptz, 300),
    ('00000000-0000-4000-8000-000000008536', 'inbound', 'inbound',
     '2030-06-15T11:40:00.000Z'::timestamptz, '2030-06-15T11:45:00.000Z'::timestamptz, 300)$q$;

  v_res := public.phase8_capacity_watch_cycle('2030-06-15T12:05:00.000Z'::timestamptz);
  if (v_res->>'peak')::int = 2
     and (v_res->>'limit')::int = 4
     and (v_res->>'status') = 'within'
     and (v_res->>'alerts_created')::int = 0 then
    raise notice 'PASS: capacity watch counts boundary-spanning call once and excludes outside call';
  else
    raise exception 'FAIL: capacity watch boundary overlap wrong (%)', v_res;
  end if;

  select count(*)::int into v_count
    from public.notifications
   where kind = 'capacity_alert';
  if v_count = 0 then
    raise notice 'PASS: capacity watch boundary case inserts zero notifications';
  else
    raise exception 'FAIL: capacity watch boundary inserted notifications (%)', v_count;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 6d. Capacity watch ongoing rows: a null-ended call with null duration counts
--     through the watch instant (p_to) instead of collapsing to zero length.
-- ----------------------------------------------------------------------------
do $$
declare
  v_res jsonb;
begin
  execute $q$delete from public.notifications$q$;
  execute $q$delete from public.calls$q$;
  execute $q$update public.settings set purchased_concurrency_limit = 10 where id = 1$q$;

  execute $q$insert into public.calls
    (id, direction, purpose, started_at, ended_at, duration_sec)
    values
    ('00000000-0000-4000-8000-000000008547', 'inbound', 'inbound',
     '2030-06-15T11:58:00.000Z'::timestamptz, null, null),
    ('00000000-0000-4000-8000-000000008548', 'inbound', 'inbound',
     '2030-06-15T11:59:00.000Z'::timestamptz, null, 0)$q$;

  v_res := public.phase8_capacity_watch_cycle('2030-06-15T12:05:00.000Z'::timestamptz);
  if (v_res->>'configured')::boolean is true
     and (v_res->>'peak')::int = 2
     and (v_res->>'limit')::int = 10
     and (v_res->>'status') = 'within' then
    raise notice 'PASS: capacity watch counts ongoing null-ended/null-duration calls through the watch instant';
  else
    raise exception 'FAIL: capacity watch ongoing null-ended call wrong (%)', v_res;
  end if;
end
$$;

-- Final rollback discards every synthetic fixture and mutation above.
rollback;

-- 029_wallet_set_balance.sql
-- Admin-only "Set credits" action: appends one adjustment entry so the
-- wallet balance becomes the exact amount the admin entered. The ledger
-- stays append-only (no update/delete of wallet_entries) and the audit log
-- records only before/after balances and the delta.
--
-- Idempotent: safe to re-run.

create or replace function public.wallet_set_balance(p_actor uuid, p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor public.profiles%rowtype;
  v_key_name text;
  v_raw numeric;
  v_target numeric(12, 2);
  v_reference text;
  v_note text;
  v_idempotency_key text;
  v_existing public.wallet_entries%rowtype;
  v_balance numeric(14, 2);
  v_delta numeric(14, 2);
  v_entry_id bigint;
  v_created_at timestamptz;
begin
  v_actor := public.require_dashboard_actor(p_actor, array['admin']);

  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception 'invalid_payload' using errcode = '22023';
  end if;

  for v_key_name in select jsonb_object_keys(p_payload) loop
    if v_key_name not in ('balance', 'reference', 'note', 'idempotency_key') then
      raise exception 'invalid_payload' using errcode = '22023';
    end if;
  end loop;

  if not (p_payload ? 'balance')
     or jsonb_typeof(p_payload->'balance') <> 'number' then
    raise exception 'invalid_amount' using errcode = '22023';
  end if;

  v_raw := (p_payload->>'balance')::numeric;
  if v_raw is null
     or v_raw = 'NaN'::numeric
     or v_raw = 'Infinity'::numeric
     or v_raw = '-Infinity'::numeric
     or v_raw < 0
     or v_raw > 9999999
     or v_raw <> round(v_raw, 2) then
    raise exception 'invalid_amount' using errcode = '22023';
  end if;
  v_target := round(v_raw, 2);

  if jsonb_typeof(p_payload->'reference') <> 'string' then
    raise exception 'invalid_reference' using errcode = '22023';
  end if;
  v_reference := btrim(p_payload->>'reference', E' \t\r\n');
  if char_length(v_reference) < 1 or char_length(v_reference) > 120 then
    raise exception 'invalid_reference' using errcode = '22023';
  end if;

  if (p_payload ? 'note') and jsonb_typeof(p_payload->'note') <> 'null' then
    if jsonb_typeof(p_payload->'note') <> 'string' then
      raise exception 'invalid_payload' using errcode = '22023';
    end if;
    v_note := btrim(p_payload->>'note', E' \t\r\n');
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

  select w.*
    into v_existing
    from public.wallet_entries w
   where w.idempotency_key = v_idempotency_key
   limit 1;

  if found then
    select round(coalesce(sum(w.amount), 0), 2)
      into v_balance
      from public.wallet_entries w;
    return jsonb_build_object(
      'ok', true,
      'entry_id', v_existing.id,
      'recorded_at', v_existing.created_at,
      'previous_balance', null,
      'balance_after', v_balance,
      'changed', false
    );
  end if;

  select round(coalesce(sum(w.amount), 0), 2)
    into v_balance
    from public.wallet_entries w;

  v_delta := round(v_target - v_balance, 2);

  if v_delta = 0 then
    return jsonb_build_object(
      'ok', true,
      'entry_id', null,
      'recorded_at', now(),
      'previous_balance', v_balance,
      'balance_after', v_balance,
      'delta', 0,
      'changed', false
    );
  end if;

  begin
    insert into public.wallet_entries (
      kind, amount, gst_amount, reference, note, call_id, created_by, idempotency_key
    )
    values (
      'adjustment', v_delta, 0, v_reference, v_note, null, v_actor.id, v_idempotency_key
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
      into v_balance
      from public.wallet_entries w;
    return jsonb_build_object(
      'ok', true,
      'entry_id', v_existing.id,
      'recorded_at', v_existing.created_at,
      'previous_balance', null,
      'balance_after', v_balance,
      'changed', false
    );
  end;

  insert into public.audit_log (user_id, action, entity, entity_id, before, after)
  values (
    v_actor.id,
    'wallet_set_balance',
    'wallet_entry',
    v_entry_id::text,
    jsonb_build_object('balance', v_balance),
    jsonb_build_object(
      'balance_after', v_target,
      'delta', v_delta,
      'entry_id', v_entry_id
    )
  );

  return jsonb_build_object(
    'ok', true,
    'entry_id', v_entry_id,
    'recorded_at', v_created_at,
    'previous_balance', v_balance,
    'balance_after', v_target,
    'delta', v_delta,
    'changed', true
  );
end;
$$;

revoke all on function public.wallet_set_balance(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.wallet_set_balance(uuid, jsonb) to service_role;

-- ============================================================================
-- 025_wallet_requests_reset.sql
-- Client credit requests (manager pays via UPI QR, admin verifies) and
-- admin credit reset (adjustment entry bringing the wallet balance to zero).
-- Additive and re-runnable. Service-role-only writes via RPCs.
-- ============================================================================

create table if not exists public.topup_requests (
  id bigserial primary key,
  requested_by uuid not null references public.profiles (id) on delete restrict,
  amount numeric(12, 2) not null check (amount > 0 and amount <= 9999999),
  gst_amount numeric(12, 2) not null check (gst_amount >= 0 and gst_amount <= amount),
  total_amount numeric(12, 2) not null check (total_amount = amount + gst_amount),
  reference text not null check (char_length(btrim(reference)) between 1 and 120),
  note text check (note is null or char_length(note) <= 500),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  reviewed_by uuid references public.profiles (id),
  reviewed_at timestamptz,
  wallet_entry_id bigint references public.wallet_entries (id),
  created_at timestamptz not null default now()
);

create index if not exists topup_requests_status_created_idx
  on public.topup_requests (status, created_at desc);

alter table public.topup_requests enable row level security;

revoke all on table public.topup_requests from public, anon, authenticated;
grant select on table public.topup_requests to authenticated;

drop policy if exists topup_requests_select_roles on public.topup_requests;
create policy topup_requests_select_roles on public.topup_requests
  for select to authenticated
  using (
    public.is_active_user()
    and (
      public.current_profile_role() = 'admin'
      or (public.current_profile_role() = 'manager' and requested_by = auth.uid())
    )
  );

-- ----------------------------------------------------------------------------
-- wallet_topup_request_create(p_actor uuid, p_payload jsonb) -> jsonb
-- Admin or manager creates a pending top-up request. GST is always 18%,
-- rounded to 2 decimals. total_amount = amount + gst_amount.
-- ----------------------------------------------------------------------------
create or replace function public.wallet_topup_request_create(p_actor uuid, p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor public.profiles%rowtype;
  v_key_name text;
  v_amount numeric(12, 2);
  v_gst numeric(12, 2);
  v_total numeric(12, 2);
  v_reference text;
  v_note text;
  v_request_id bigint;
  v_created_at timestamptz;
begin
  v_actor := public.require_dashboard_actor(p_actor, array['admin', 'manager']);

  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception 'invalid_payload' using errcode = '22023';
  end if;

  for v_key_name in select jsonb_object_keys(p_payload) loop
    if v_key_name not in ('amount', 'reference', 'note') then
      raise exception 'invalid_payload' using errcode = '22023';
    end if;
  end loop;

  if not (p_payload ? 'amount') or jsonb_typeof(p_payload->'amount') <> 'number' then
    raise exception 'invalid_amount' using errcode = '22023';
  end if;
  v_amount := round((p_payload->>'amount')::numeric, 2);
  if v_amount is null or v_amount <= 0 or v_amount > 9999999
     or v_amount <> round(v_amount, 2) then
    raise exception 'invalid_amount' using errcode = '22023';
  end if;

  v_gst := round(v_amount * 0.18, 2);
  v_total := round(v_amount + v_gst, 2);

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

  insert into public.topup_requests (
    requested_by, amount, gst_amount, total_amount, reference, note, status
  )
  values (
    v_actor.id, v_amount, v_gst, v_total, v_reference, v_note, 'pending'
  )
  returning id, created_at into v_request_id, v_created_at;

  return jsonb_build_object(
    'ok', true,
    'request_id', v_request_id,
    'amount', v_amount,
    'gst_amount', v_gst,
    'total_amount', v_total,
    'status', 'pending',
    'created_at', v_created_at
  );
end;
$$;

revoke all on function public.wallet_topup_request_create(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.wallet_topup_request_create(uuid, jsonb) to service_role;

-- ----------------------------------------------------------------------------
-- wallet_topup_request_review(p_actor uuid, p_request_id bigint, p_action text)
-- Admin only. approve -> records the top-up entry once (idempotent by request
-- id) and marks approved; reject -> marks rejected. No ledger entry on reject.
-- ----------------------------------------------------------------------------
create or replace function public.wallet_topup_request_review(
  p_actor uuid,
  p_request_id bigint,
  p_action text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor public.profiles%rowtype;
  v_req public.topup_requests%rowtype;
  v_existing public.wallet_entries%rowtype;
  v_entry_id bigint;
  v_created_at timestamptz;
  v_balance_after numeric(14, 2);
  v_action text := btrim(coalesce(p_action, ''), E' \t\r\n');
  v_key text;
begin
  v_actor := public.require_dashboard_actor(p_actor, array['admin']);

  if p_request_id is null or p_request_id <= 0 then
    raise exception 'invalid_request' using errcode = '22023';
  end if;
  if v_action not in ('approve', 'reject') then
    raise exception 'invalid_action' using errcode = '22023';
  end if;

  select r.* into v_req
    from public.topup_requests r
   where r.id = p_request_id
   for update;
  if not found then
    raise exception 'request_not_found' using errcode = 'P0002';
  end if;
  if v_req.status <> 'pending' then
    raise exception 'request_already_reviewed' using errcode = '22023';
  end if;

  if v_action = 'reject' then
    update public.topup_requests
       set status = 'rejected',
           reviewed_by = v_actor.id,
           reviewed_at = now()
     where id = v_req.id;

    insert into public.audit_log (user_id, action, entity, entity_id, before, after)
    values (
      v_actor.id,
      'wallet_topup_request_rejected',
      'topup_request',
      v_req.id::text,
      jsonb_build_object('status', 'pending'),
      jsonb_build_object('status', 'rejected')
    );

    return jsonb_build_object('ok', true, 'request_id', v_req.id, 'status', 'rejected');
  end if;

  v_key := 'topupreq:' || v_req.id::text;
  select w.* into v_existing
    from public.wallet_entries w
   where w.idempotency_key = v_key
   limit 1;

  if found then
    v_entry_id := v_existing.id;
    v_created_at := v_existing.created_at;
  else
    insert into public.wallet_entries (
      kind, amount, gst_amount, reference, note, call_id, created_by, idempotency_key
    )
    values (
      'topup', v_req.amount, v_req.gst_amount, v_req.reference, v_req.note,
      null, v_actor.id, v_key
    )
    returning id, created_at into v_entry_id, v_created_at;
  end if;

  update public.topup_requests
     set status = 'approved',
         reviewed_by = v_actor.id,
         reviewed_at = now(),
         wallet_entry_id = v_entry_id
   where id = v_req.id;

  select round(coalesce(sum(w.amount), 0), 2)
    into v_balance_after
    from public.wallet_entries w;

  insert into public.audit_log (user_id, action, entity, entity_id, before, after)
  values (
    v_actor.id,
    'wallet_topup_request_approved',
    'topup_request',
    v_req.id::text,
    jsonb_build_object('status', 'pending'),
    jsonb_build_object(
      'status', 'approved',
      'amount', v_req.amount,
      'gst_amount', v_req.gst_amount,
      'wallet_entry_id', v_entry_id,
      'balance_after', v_balance_after
    )
  );

  return jsonb_build_object(
    'ok', true,
    'request_id', v_req.id,
    'status', 'approved',
    'entry_id', v_entry_id,
    'recorded_at', v_created_at,
    'balance_after', v_balance_after
  );
end;
$$;

revoke all on function public.wallet_topup_request_review(uuid, bigint, text) from public, anon, authenticated;
grant execute on function public.wallet_topup_request_review(uuid, bigint, text) to service_role;

-- ----------------------------------------------------------------------------
-- wallet_reset(p_actor uuid, p_payload jsonb) -> jsonb
-- Admin only. Appends one adjustment entry equal to -current balance so the
-- wallet balance becomes 0. Idempotent on idempotency_key.
-- ----------------------------------------------------------------------------
create or replace function public.wallet_reset(p_actor uuid, p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor public.profiles%rowtype;
  v_key_name text;
  v_reference text;
  v_note text;
  v_idempotency_key text;
  v_existing public.wallet_entries%rowtype;
  v_balance numeric(14, 2);
  v_entry_id bigint;
  v_created_at timestamptz;
begin
  v_actor := public.require_dashboard_actor(p_actor, array['admin']);

  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception 'invalid_payload' using errcode = '22023';
  end if;

  for v_key_name in select jsonb_object_keys(p_payload) loop
    if v_key_name not in ('reference', 'note', 'idempotency_key') then
      raise exception 'invalid_payload' using errcode = '22023';
    end if;
  end loop;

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
  if char_length(v_idempotency_key) < 8 or char_length(v_idempotency_key) > 100
     or v_idempotency_key !~ '^[A-Za-z0-9._:-]+$' then
    raise exception 'invalid_payload' using errcode = '22023';
  end if;

  select w.* into v_existing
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
      'reset', false
    );
  end if;

  select round(coalesce(sum(w.amount), 0), 2)
    into v_balance
    from public.wallet_entries w;

  if v_balance = 0 then
    return jsonb_build_object(
      'ok', true,
      'entry_id', null,
      'recorded_at', now(),
      'previous_balance', 0,
      'balance_after', 0,
      'reset', false
    );
  end if;

  insert into public.wallet_entries (
    kind, amount, gst_amount, reference, note, call_id, created_by, idempotency_key
  )
  values (
    'adjustment', -v_balance, 0, v_reference, v_note, null, v_actor.id, v_idempotency_key
  )
  returning id, created_at into v_entry_id, v_created_at;

  insert into public.audit_log (user_id, action, entity, entity_id, before, after)
  values (
    v_actor.id,
    'wallet_reset',
    'wallet_entry',
    v_entry_id::text,
    jsonb_build_object('balance', v_balance),
    jsonb_build_object('balance_after', 0, 'entry_id', v_entry_id)
  );

  return jsonb_build_object(
    'ok', true,
    'entry_id', v_entry_id,
    'recorded_at', v_created_at,
    'previous_balance', v_balance,
    'balance_after', 0,
    'reset', true
  );
end;
$$;

revoke all on function public.wallet_reset(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.wallet_reset(uuid, jsonb) to service_role;

-- ============================================================================
-- Phase 9 SEC-05 DPDP verification - local DB guard scope
--
-- NOT A MIGRATION. Test-project-only and synthetic-only. Run this file
-- manually in Supabase Dashboard -> SQL Editor on the TEST project AFTER
-- migrations 001-024 have been applied. Never add it to the migration paste
-- order.
--
-- Everything runs inside one BEGIN ... ROLLBACK transaction; the final
-- ROLLBACK discards the transaction so the run leaves zero synthetic rows
-- behind. All fixture values are synthetic: fake phones +9190000000xx,
-- synthetic names/summaries/notes, fixed synthetic UUIDs
-- 00000000-0000-4000-8000-0000000009xx, fixed synthetic bigint ids
-- 9000000000001..9000000000004 and synthetic emails @example.invalid.
-- Every fixture insert/update and every assertion runs inside DO blocks
-- (dynamic EXECUTE for fixture writes) so the file contains no bare DDL/DML
-- lines outside DO blocks and stays rollback-only. No real PII, no secrets
-- and no credentials are used or printed.
--
-- Coverage:
--   1. Synthetic auth.users/profiles/contacts/calls fixtures and baseline
--      settings reset.
--   2. Callback gate helpers/guards: callback_auto_gate_open() false by
--      default, callback_open_at same-day start-inclusive/end-exclusive
--      boundary, overnight window and day-of-week filter, start=end false,
--      incomplete enable rejected by settings_gate_guard and complete enable
--      accepted.
--   3. Do-not-call honoured: create_followup raises contact_do_not_call,
--      claim_followup_call_now rejects do_not_call and blocked contacts, and
--      claim_due_callbacks with the gate complete, wallet positive and
--      callback hours open cancels a due synthetic automatic callback for a
--      do_not_call contact with last_error_code do_not_call and claims zero;
--      gate closed, wallet non-positive or outside callback hours claims zero.
--   4. DPDP erase_contact: synthetic contact with calls, tickets,
--      ticket_events, contact notes, follow-ups, wallet top-up/usage linked
--      to a call, raw webhook_events and tool_requests plus unrelated keep
--      rows; asserts returned counts and audio remote_not_stored, contact/
--      calls/notes/follow-ups deleted, tickets anonymised, ticket_events
--      bodies/call_ids cleared, raw rows for erased interactions removed,
--      wallet rows preserved with call_id detached and ledger sum unchanged,
--      exactly one audit_log action contact_erase row with the frozen 013
--      payload (reason + counts only, no synthetic phone/name/note/transcript).
--   5. Final invariants: no erased synthetic rows remain, no PII in the
--      contact_erase audit payload, SQL scope covers DB guards while card/OTP
--      masking is covered by the static/pure privacy.ts tests, and the single
--      ROLLBACK leaves zero leftover synthetic rows.
--
-- Expected output: PASS notices for every proof and a final rollback with no
-- rows left behind.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Synthetic fixtures: auth.users/profiles (admin/manager/agent/viewer/
--    inactive admin), synthetic contacts and calls.
-- Expected output: PASS notice for fixtures created.
-- ----------------------------------------------------------------------------
do $$
begin
  perform pg_catalog.set_config('app.actor_id', '', true);

  execute $q$insert into auth.users (id, email) values ('00000000-0000-4000-8000-000000000901', 'probe-p9-admin@example.invalid')$q$;
  execute $q$insert into auth.users (id, email) values ('00000000-0000-4000-8000-000000000902', 'probe-p9-manager@example.invalid')$q$;
  execute $q$insert into auth.users (id, email) values ('00000000-0000-4000-8000-000000000903', 'probe-p9-agent@example.invalid')$q$;
  execute $q$insert into auth.users (id, email) values ('00000000-0000-4000-8000-000000000904', 'probe-p9-viewer@example.invalid')$q$;
  execute $q$insert into auth.users (id, email) values ('00000000-0000-4000-8000-000000000905', 'probe-p9-inactive@example.invalid')$q$;

  execute $q$insert into public.profiles (id, full_name, role, active) values ('00000000-0000-4000-8000-000000000901', 'P9 Probe Admin', 'admin', true)$q$;
  execute $q$insert into public.profiles (id, full_name, role, active) values ('00000000-0000-4000-8000-000000000902', 'P9 Probe Manager', 'manager', true)$q$;
  execute $q$insert into public.profiles (id, full_name, role, active) values ('00000000-0000-4000-8000-000000000903', 'P9 Probe Agent', 'agent', true)$q$;
  execute $q$insert into public.profiles (id, full_name, role, active) values ('00000000-0000-4000-8000-000000000904', 'P9 Probe Viewer', 'viewer', true)$q$;
  execute $q$insert into public.profiles (id, full_name, role, active) values ('00000000-0000-4000-8000-000000000905', 'P9 Probe Inactive Admin', 'admin', false)$q$;

  execute $q$insert into public.contacts (id, phone_e164, name, last_summary, do_not_call, blocked) values ('00000000-0000-4000-8000-000000000910', '+919000000091', 'Synthetic Phase9 Normal', 'Synthetic Phase9 normal summary', false, false)$q$;
  execute $q$insert into public.contacts (id, phone_e164, name, last_summary, do_not_call, blocked) values ('00000000-0000-4000-8000-000000000911', '+919000000092', 'Synthetic Phase9 Do Not Call', 'Synthetic Phase9 dnc summary', true, false)$q$;
  execute $q$insert into public.contacts (id, phone_e164, name, last_summary, do_not_call, blocked) values ('00000000-0000-4000-8000-000000000912', '+919000000093', 'Synthetic Phase9 Blocked', 'Synthetic Phase9 blocked summary', false, true)$q$;
  execute $q$insert into public.contacts (id, phone_e164, name, email, last_summary, do_not_call, blocked) values ('00000000-0000-4000-8000-000000000913', '+919000000094', 'Synthetic Phase9 Erase', 'phase9-erase@example.invalid', 'Synthetic Phase9 erase summary', false, false)$q$;
  execute $q$insert into public.contacts (id, phone_e164, name, last_summary, do_not_call, blocked) values ('00000000-0000-4000-8000-000000000914', '+919000000095', 'Synthetic Phase9 Callback', 'Synthetic Phase9 callback summary', false, false)$q$;
  execute $q$insert into public.contacts (id, phone_e164, name, last_summary, do_not_call, blocked) values ('00000000-0000-4000-8000-000000000915', '+919000000096', 'Synthetic Phase9 Hour Filter', 'Synthetic Phase9 hour summary', false, false)$q$;
  execute $q$insert into public.contacts (id, phone_e164, name, last_summary, do_not_call, blocked) values ('00000000-0000-4000-8000-000000000916', '+919000000097', 'Synthetic Phase9 Claim', 'Synthetic Phase9 claim summary', false, false)$q$;

  execute $q$insert into public.calls (id, interaction_id, direction, purpose, contact_id, phone_e164, started_at, ended_at, outcome, summary, transferred, audio_state) values ('00000000-0000-4000-8000-000000000930', 'synthetic-p9-erase-interaction-1', 'inbound', 'inbound', '00000000-0000-4000-8000-000000000913', '+919000000094', now() - interval '3 hours', now() - interval '2 hours', 'info_given', 'Synthetic Phase9 erase call summary', false, 'remote')$q$;
  execute $q$insert into public.calls (id, interaction_id, direction, purpose, contact_id, phone_e164, started_at, ended_at, outcome, summary, transferred) values ('00000000-0000-4000-8000-000000000931', 'synthetic-p9-keep-interaction-1', 'inbound', 'inbound', '00000000-0000-4000-8000-000000000910', '+919000000091', now() - interval '3 hours', now() - interval '2 hours', 'info_given', 'Synthetic Phase9 keep call summary', false)$q$;
  execute $q$insert into public.calls (id, interaction_id, direction, purpose, contact_id, phone_e164, started_at, ended_at, outcome, summary, transferred) values ('00000000-0000-4000-8000-000000000932', 'synthetic-p9-call-932', 'inbound', 'inbound', '00000000-0000-4000-8000-000000000914', '+919000000095', now() - interval '4 hours', now() - interval '3 hours', 'info_given', 'Synthetic Phase9 call 932', false)$q$;
  execute $q$insert into public.calls (id, interaction_id, direction, purpose, contact_id, phone_e164, started_at, ended_at, outcome, summary, transferred) values ('00000000-0000-4000-8000-000000000933', 'synthetic-p9-call-933', 'inbound', 'inbound', '00000000-0000-4000-8000-000000000916', '+919000000097', now() - interval '4 hours', now() - interval '3 hours', 'info_given', 'Synthetic Phase9 call 933', false)$q$;

  raise notice 'PASS: Phase 9 synthetic auth.users/profiles/contacts/calls fixtures created';
end
$$;

-- ----------------------------------------------------------------------------
-- 2. Callback gate helpers/guards: callback_auto_gate_open false by default,
--    callback_open_at boundaries, settings_gate_guard incomplete rejection
--    and complete acceptance.
-- Expected output: PASS notices for default-off gate, callback hours
-- boundaries (same-day/overnight/day filter/start=end), incomplete enable
-- rejection and complete enable acceptance.
-- ----------------------------------------------------------------------------
do $$
declare
  v_raised boolean;
  v_err text;
begin
  perform pg_catalog.set_config('app.actor_id', '', true);

  execute $q$insert into public.settings (id, scoring) values (1, '{}'::jsonb) on conflict (id) do nothing$q$;
  execute $q$update public.settings
    set callback_auto_enabled = false,
        callback_start = null,
        callback_end = null,
        callback_days = null,
        callback_max_attempts = null,
        callback_gap_minutes = null,
        callback_max_days_ahead = null,
        transfer_enabled = false
    where id = 1$q$;

  if public.callback_auto_gate_open() is false then
    raise notice 'PASS: callback_auto_gate_open() is false by default with callback fields cleared';
  else
    raise exception 'FAIL: callback_auto_gate_open() expected false by default';
  end if;

  -- Same-day window [09:00, 10:00) IST on Monday day 1.
  if public.callback_open_at('2026-12-21T03:30:00Z'::timestamptz, '09:00'::time, '10:00'::time, array[1])
     and public.callback_open_at('2026-12-21T04:00:00Z'::timestamptz, '09:00'::time, '10:00'::time, array[1])
     and not public.callback_open_at('2026-12-21T03:00:00Z'::timestamptz, '09:00'::time, '10:00'::time, array[1])
     and not public.callback_open_at('2026-12-21T04:30:00Z'::timestamptz, '09:00'::time, '10:00'::time, array[1])
     and not public.callback_open_at('2026-12-20T04:00:00Z'::timestamptz, '09:00'::time, '10:00'::time, array[1])
     and not public.callback_open_at('2026-12-22T04:00:00Z'::timestamptz, '09:00'::time, '10:00'::time, array[1]) then
    raise notice 'PASS: callback_open_at same-day [start,end) boundary and day-of-week filter';
  else
    raise exception 'FAIL: callback_open_at same-day boundary wrong';
  end if;

  -- Overnight window 22:00-02:00 day 1 (Monday).
  if public.callback_open_at('2026-12-21T17:00:00Z'::timestamptz, '22:00'::time, '02:00'::time, array[1])
     and public.callback_open_at('2026-12-21T20:00:00Z'::timestamptz, '22:00'::time, '02:00'::time, array[1])
     and not public.callback_open_at('2026-12-20T20:00:00Z'::timestamptz, '22:00'::time, '02:00'::time, array[1])
     and not public.callback_open_at('2026-12-21T21:30:00Z'::timestamptz, '22:00'::time, '02:00'::time, array[1]) then
    raise notice 'PASS: callback_open_at overnight start-day and previous-day continuation';
  else
    raise exception 'FAIL: callback_open_at overnight boundary wrong';
  end if;

  if not public.callback_open_at('2026-12-21T04:00:00Z'::timestamptz, '09:00'::time, '09:00'::time, array[1]) then
    raise notice 'PASS: callback_open_at start=end returns false';
  else
    raise exception 'FAIL: callback_open_at start=end must return false';
  end if;

  -- Incomplete callback enable is rejected by the settings gate guard.
  v_raised := false;
  v_err := null;
  begin
    execute $q$update public.settings set callback_auto_enabled = true where id = 1$q$;
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'callback_gate_incomplete' then
    raise notice 'PASS: settings_gate_guard rejects incomplete callback enable';
  else
    raise exception 'FAIL: incomplete callback enable expected callback_gate_incomplete (raised=%, err=%)', v_raised, v_err;
  end if;

  -- Out-of-bounds attempts is also rejected.
  v_raised := false;
  v_err := null;
  begin
    execute $q$update public.settings
      set callback_auto_enabled = true,
          callback_start = '09:00',
          callback_end = '10:00',
          callback_days = array[1],
          callback_max_attempts = 99,
          callback_gap_minutes = 15,
          callback_max_days_ahead = 7
      where id = 1$q$;
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'callback_gate_incomplete' then
    raise notice 'PASS: settings_gate_guard rejects out-of-bounds callback policy enable';
  else
    raise exception 'FAIL: out-of-bounds callback enable expected callback_gate_incomplete (raised=%, err=%)', v_raised, v_err;
  end if;

  -- Complete callback enable is accepted and opens the gate.
  execute $q$update public.settings
    set callback_auto_enabled = true,
        callback_start = '09:00',
        callback_end = '10:00',
        callback_days = array[1],
        callback_max_attempts = 2,
        callback_gap_minutes = 15,
        callback_max_days_ahead = 7
    where id = 1$q$;
  if public.callback_auto_gate_open() is true then
    raise notice 'PASS: settings_gate_guard accepts complete callback enable and gate opens';
  else
    raise exception 'FAIL: complete callback enable did not open gate';
  end if;

  -- Restore baseline gate off for the next blocks (disabling always allowed).
  execute $q$update public.settings
    set callback_auto_enabled = false,
        callback_start = null,
        callback_end = null,
        callback_days = null,
        callback_max_attempts = null,
        callback_gap_minutes = null,
        callback_max_days_ahead = null
    where id = 1$q$;
  if public.callback_auto_gate_open() is false then
    raise notice 'PASS: callback gate restored off after guard checks';
  else
    raise exception 'FAIL: callback gate not restored off';
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 3. Do-not-call honoured: create_followup raises contact_do_not_call and
--    claim_followup_call_now rejects do_not_call and blocked contacts.
-- Expected output: PASS notices for DNC create refusal and call-now refusal
-- for both do_not_call and blocked contacts without state changes.
-- ----------------------------------------------------------------------------
do $$
declare
  v_admin uuid := '00000000-0000-4000-8000-000000000901';
  v_raised boolean;
  v_err text;
  v_count int;
begin
  perform pg_catalog.set_config('app.actor_id', '', true);

  -- create_followup on a do_not_call contact must raise contact_do_not_call.
  v_raised := false;
  v_err := null;
  begin
    perform public.create_followup(
      v_admin,
      jsonb_build_object(
        'kind', 'callback',
        'contact_id', '00000000-0000-4000-8000-000000000911',
        'requested_text', 'Synthetic Phase9 dnc create attempt'
      )
    );
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'contact_do_not_call' then
    raise notice 'PASS: create_followup raises contact_do_not_call for a do_not_call contact';
  else
    raise exception 'FAIL: create_followup DNC expected contact_do_not_call (raised=%, err=%)', v_raised, v_err;
  end if;

  select count(*)::int into v_count
    from public.followups
   where contact_id = '00000000-0000-4000-8000-000000000911'
     and requested_text = 'Synthetic Phase9 dnc create attempt';
  if v_count = 0 then
    raise notice 'PASS: create_followup DNC refusal creates no follow-up row';
  else
    raise exception 'FAIL: DNC create inserted a follow-up row (%)', v_count;
  end if;

  -- Direct synthetic follow-ups for claim_followup_call_now role/DNC checks.
  execute $q$insert into public.followups (id, contact_id, kind, status, mode, phone_e164, requested_text, attempts) values ('00000000-0000-4000-8000-000000000960', '00000000-0000-4000-8000-000000000912', 'manual', 'scheduled', 'manual', '+919000000093', 'Synthetic Phase9 blocked claim', 0)$q$;
  execute $q$insert into public.followups (id, contact_id, kind, status, mode, phone_e164, requested_text, attempts) values ('00000000-0000-4000-8000-000000000961', '00000000-0000-4000-8000-000000000911', 'manual', 'scheduled', 'manual', '+919000000092', 'Synthetic Phase9 dnc claim', 0)$q$;

  v_raised := false;
  v_err := null;
  begin
    perform public.claim_followup_call_now(v_admin, '00000000-0000-4000-8000-000000000960');
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'contact_not_callable' then
    raise notice 'PASS: claim_followup_call_now rejects blocked contact';
  else
    raise exception 'FAIL: blocked claim expected contact_not_callable (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.claim_followup_call_now(v_admin, '00000000-0000-4000-8000-000000000961');
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'contact_not_callable' then
    raise notice 'PASS: claim_followup_call_now rejects do_not_call contact';
  else
    raise exception 'FAIL: do_not_call claim expected contact_not_callable (raised=%, err=%)', v_raised, v_err;
  end if;

  select count(*)::int into v_count
    from public.followups
   where id in (
       '00000000-0000-4000-8000-000000000960',
       '00000000-0000-4000-8000-000000000961'
     )
     and status = 'scheduled'
     and attempts = 0;
  if v_count = 2 then
    raise notice 'PASS: rejected claim_followup_call_now left blocked and do_not_call rows unchanged';
  else
    raise exception 'FAIL: rejected claim mutated rows (%)', v_count;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 4. claim_due_callbacks: gate closed/wallet non-positive/outside callback
--    hours return zero claims; within open hours a due synthetic automatic
--    callback for a do_not_call contact is cancelled with last_error_code
--    do_not_call and zero claimed; a normal due callback proves the gate path
--    can claim while DNC never dials.
-- Expected output: PASS notices for closed gate, non-positive wallet, outside
-- hours, DNC cancellation zero claimed and normal positive claim proof.
-- ----------------------------------------------------------------------------
do $$
declare
  v_p_now timestamptz := '2026-12-21T04:00:00Z'::timestamptz;
  v_p_now_out timestamptz := '2026-12-21T05:30:00Z'::timestamptz;
  v_res jsonb;
  v_count int;
  v_balance numeric;
begin
  perform pg_catalog.set_config('app.actor_id', '', true);

  -- Gate closed baseline returns zero claims.
  v_res := public.claim_due_callbacks(v_p_now, 10);
  if (v_res->>'ok')::boolean is true
     and (v_res->>'gate_open')::boolean is false
     and v_res->'claimed' = '[]'::jsonb then
    raise notice 'PASS: claim_due_callbacks returns zero claims when callback gate is closed';
  else
    raise exception 'FAIL: gate-closed claim response wrong (%)', v_res;
  end if;

  -- Complete gate enable.
  execute $q$update public.settings
    set callback_auto_enabled = true,
        callback_start = '09:00',
        callback_end = '10:00',
        callback_days = array[1],
        callback_max_attempts = 2,
        callback_gap_minutes = 15,
        callback_max_days_ahead = 7
    where id = 1$q$;
  if public.callback_auto_gate_open() is not true then
    raise exception 'FAIL: callback gate did not open for claim tests';
  end if;

  -- Force wallet non-positive inside the rolled-back transaction.
  select coalesce(sum(amount), 0) into v_balance from public.wallet_entries;
  if v_balance > 0 then
    execute format(
      $q$insert into public.wallet_entries (id, kind, amount, reference, note) values (9000000000003, 'adjustment', %L::numeric, 'phase9-synthetic-zero', 'Synthetic Phase9 zero balance')$q$,
      (-v_balance)::text
    );
  end if;
  select coalesce(sum(amount), 0) into v_balance from public.wallet_entries;
  if v_balance <= 0 then
    v_res := public.claim_due_callbacks(v_p_now, 10);
    if (v_res->>'ok')::boolean is true
       and (v_res->>'gate_open')::boolean is true
       and (v_res->>'wallet_positive')::boolean is false
       and v_res->'claimed' = '[]'::jsonb then
      raise notice 'PASS: claim_due_callbacks returns zero claims when wallet balance is non-positive';
    else
      raise exception 'FAIL: wallet non-positive response wrong (%)', v_res;
    end if;
  else
    raise exception 'FAIL: wallet not non-positive after zeroing (%)', v_balance;
  end if;

  execute $q$insert into public.wallet_entries (id, kind, amount, reference, note) values (9000000000004, 'topup', 1000, 'phase9-synthetic-topup-main', 'Synthetic Phase9 main topup')$q$;
  select coalesce(sum(amount), 0) into v_balance from public.wallet_entries;
  if v_balance > 0 then
    raise notice 'PASS: synthetic top-up makes wallet balance positive for callback claim tests';
  else
    raise exception 'FAIL: wallet not positive after top-up (%)', v_balance;
  end if;

  -- Outside callback hours: a due auto callback is not claimed.
  execute $q$insert into public.followups (
      id, contact_id, kind, status, mode, phone_e164, requested_text,
      due_at, requested_due_at, auto_prepared_at, source_call_id, attempts
    ) values (
      '00000000-0000-4000-8000-000000000971',
      '00000000-0000-4000-8000-000000000914',
      'callback', 'scheduled', 'auto', '+919000000095',
      'Synthetic Phase9 outside hours',
      '2026-12-21T03:55:00Z'::timestamptz,
      '2026-12-21T03:55:00Z'::timestamptz,
      now() - interval '1 minute',
      '00000000-0000-4000-8000-000000000932', 0
    )$q$;
  v_res := public.claim_due_callbacks(v_p_now_out, 10);
  select count(*)::int into v_count
    from public.followups
   where id = '00000000-0000-4000-8000-000000000971'
     and status = 'scheduled'
     and attempts = 0;
  if (v_res->>'ok')::boolean is true
     and (v_res->>'gate_open')::boolean is true
     and (v_res->>'within_hours')::boolean is false
     and v_res->'claimed' = '[]'::jsonb
     and v_count = 1 then
    raise notice 'PASS: claim_due_callbacks returns zero claims outside callback hours';
  else
    raise exception 'FAIL: outside-hours claim wrong (res=%, row=%)', v_res, v_count;
  end if;
  execute $q$update public.followups set status = 'cancelled' where id = '00000000-0000-4000-8000-000000000971'$q$;

  -- Do-not-call: within open hours the due auto callback is cancelled with
  -- last_error_code do_not_call and zero rows are claimed/dialed.
  execute $q$insert into public.followups (
      id, contact_id, kind, status, mode, phone_e164, requested_text,
      due_at, requested_due_at, auto_prepared_at, source_call_id, attempts
    ) values (
      '00000000-0000-4000-8000-000000000970',
      '00000000-0000-4000-8000-000000000911',
      'callback', 'scheduled', 'auto', '+919000000092',
      'Synthetic Phase9 dnc auto callback',
      '2026-12-21T03:55:00Z'::timestamptz,
      '2026-12-21T03:55:00Z'::timestamptz,
      now() - interval '1 minute',
      null, 0
    )$q$;
  v_res := public.claim_due_callbacks(v_p_now, 10);
  select count(*)::int into v_count
    from public.followups
   where id = '00000000-0000-4000-8000-000000000970'
     and status = 'cancelled'
     and last_error_code = 'do_not_call'
     and attempts = 0
     and updated_at is not null;
  if (v_res->>'ok')::boolean is true
     and (v_res->>'gate_open')::boolean is true
     and (v_res->>'wallet_positive')::boolean is true
     and (v_res->>'within_hours')::boolean is true
     and (v_res->>'skipped_dnc')::int >= 1
     and jsonb_array_length(v_res->'claimed') = 0
     and v_count = 1 then
    raise notice 'PASS: claim_due_callbacks cancels do_not_call auto callback with last_error_code do_not_call and claims zero';
  else
    raise exception 'FAIL: DNC auto callback cancellation wrong (res=%, row=%)', v_res, v_count;
  end if;

  -- Positive proof: a due auto callback for a callable contact is claimed,
  -- so the zero-claim DNC result is a DNC guard and not an inert gate.
  execute $q$insert into public.followups (
      id, contact_id, kind, status, mode, phone_e164, requested_text,
      due_at, requested_due_at, auto_prepared_at, source_call_id, attempts
    ) values (
      '00000000-0000-4000-8000-000000000973',
      '00000000-0000-4000-8000-000000000916',
      'callback', 'scheduled', 'auto', '+919000000097',
      'Synthetic Phase9 normal auto callback',
      '2026-12-21T03:55:00Z'::timestamptz,
      '2026-12-21T03:55:00Z'::timestamptz,
      now() - interval '1 minute',
      '00000000-0000-4000-8000-000000000933', 0
    )$q$;
  v_res := public.claim_due_callbacks(v_p_now, 10);
  select count(*)::int into v_count
    from public.followups
   where id = '00000000-0000-4000-8000-000000000973'
     and status = 'dialing'
     and attempts = 1;
  if jsonb_array_length(v_res->'claimed') = 1
     and (v_res->'claimed'->0->>'followup_id') = '00000000-0000-4000-8000-000000000973'
     and (v_res->'claimed'->0->>'phone_e164') = '+919000000097'
     and v_count = 1 then
    raise notice 'PASS: claim_due_callbacks claims a callable due auto callback when gate and hours are open';
  else
    raise exception 'FAIL: positive claim proof wrong (res=%, row=%)', v_res, v_count;
  end if;
  execute $q$update public.followups set status = 'cancelled' where id = '00000000-0000-4000-8000-000000000973'$q$;
end
$$;

-- ----------------------------------------------------------------------------
-- 5. DPDP erase_contact: full rolled-back synthetic fixture and assertions.
-- Expected output: PASS notices for forbidden_actor refusal, returned counts,
-- audio remote_not_stored, deleted contact/calls/notes/follow-ups, ticket
-- anonymisation, ticket_events clearing, wallet detach and ledger sum,
-- raw row removal with unrelated keep rows, audit payload (reason + counts
-- only, no PII) and contact_not_found on repeat.
-- ----------------------------------------------------------------------------
do $$
declare
  v_admin uuid := '00000000-0000-4000-8000-000000000901';
  v_agent uuid := '00000000-0000-4000-8000-000000000903';
  v_viewer uuid := '00000000-0000-4000-8000-000000000904';
  v_inactive uuid := '00000000-0000-4000-8000-000000000905';
  v_res jsonb;
  v_count int;
  v_ticket public.tickets%rowtype;
  v_wallet_before numeric;
  v_wallet_after numeric;
  v_raised boolean;
  v_err text;
begin
  perform pg_catalog.set_config('app.actor_id', '', true);

  -- Synthetic erase fixture rows linked to contact 913 and call 930.
  execute $q$insert into public.tickets (id, contact_id, source_call_id, type, priority, status, summary, details, resolution_note, source) values ('00000000-0000-4000-8000-000000000940', '00000000-0000-4000-8000-000000000913', '00000000-0000-4000-8000-000000000930', 'other', 'normal', 'open', 'Synthetic Phase9 erase ticket', '{"note":"Synthetic Phase9 detail"}'::jsonb, 'Synthetic Phase9 resolution', 'manual')$q$;
  execute $q$insert into public.ticket_events (id, ticket_id, kind, body, call_id, created_by) values (9000000000001, '00000000-0000-4000-8000-000000000940', 'created', 'Synthetic Phase9 event body', '00000000-0000-4000-8000-000000000930', null)$q$;
  execute $q$insert into public.contact_notes (id, contact_id, body, created_by) values (9000000000001, '00000000-0000-4000-8000-000000000913', 'Synthetic Phase9 note body', '00000000-0000-4000-8000-000000000901')$q$;
  execute $q$insert into public.followups (id, contact_id, kind, status, mode, phone_e164, requested_text, source_call_id, attempts) values ('00000000-0000-4000-8000-000000000950', '00000000-0000-4000-8000-000000000913', 'callback', 'scheduled', 'manual', '+919000000094', 'Synthetic Phase9 erase callback', '00000000-0000-4000-8000-000000000930', 0)$q$;
  execute $q$insert into public.wallet_entries (id, kind, amount, reference, note) values (9000000000001, 'topup', 100.00, 'phase9-synthetic-erase-topup', 'Synthetic Phase9 erase topup')$q$;
  execute $q$insert into public.wallet_entries (id, kind, amount, reference, note, call_id) values (9000000000002, 'usage', -12.50, 'phase9-synthetic-erase-usage', 'Synthetic Phase9 erase usage', '00000000-0000-4000-8000-000000000930')$q$;
  execute $q$insert into public.webhook_events (id, source, interaction_id, payload, state) values (9000000000001, 'sarvam', 'synthetic-p9-erase-interaction-1', '{"synthetic":true}'::jsonb, 'processed')$q$;
  execute $q$insert into public.webhook_events (id, source, interaction_id, payload, state) values (9000000000002, 'sarvam', 'synthetic-p9-keep-interaction-1', '{"synthetic":false}'::jsonb, 'processed')$q$;
  execute $q$insert into public.tool_requests (id, tool, interaction_id, request, response, args_normalised, args_digest, ok) values (9000000000001, 'create_ticket', 'synthetic-p9-erase-interaction-1', '{}'::jsonb, '{}'::jsonb, '{}'::jsonb, 'phase9-erase-digest-1', true)$q$;
  execute $q$insert into public.tool_requests (id, tool, interaction_id, request, response, args_normalised, args_digest, ok) values (9000000000002, 'create_ticket', 'synthetic-p9-keep-interaction-1', '{}'::jsonb, '{}'::jsonb, '{}'::jsonb, 'phase9-keep-digest-1', true)$q$;

  -- Role/inactive refusals before the real erase (no state change).
  v_raised := false;
  v_err := null;
  begin
    perform public.erase_contact('00000000-0000-4000-8000-000000000913'::uuid, v_agent, 'Synthetic Phase 9 agent erase');
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'forbidden_actor' then
    raise notice 'PASS: erase_contact rejects agent actor with forbidden_actor';
  else
    raise exception 'FAIL: agent erase expected forbidden_actor (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.erase_contact('00000000-0000-4000-8000-000000000913'::uuid, v_viewer, 'Synthetic Phase 9 viewer erase');
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'forbidden_actor' then
    raise notice 'PASS: erase_contact rejects viewer actor with forbidden_actor';
  else
    raise exception 'FAIL: viewer erase expected forbidden_actor (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.erase_contact('00000000-0000-4000-8000-000000000913'::uuid, v_inactive, 'Synthetic Phase 9 inactive erase');
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'forbidden_actor' then
    raise notice 'PASS: erase_contact rejects inactive admin actor with forbidden_actor';
  else
    raise exception 'FAIL: inactive admin erase expected forbidden_actor (raised=%, err=%)', v_raised, v_err;
  end if;

  select coalesce(sum(amount), 0) into v_wallet_before from public.wallet_entries;

  v_res := public.erase_contact(
    '00000000-0000-4000-8000-000000000913'::uuid,
    v_admin,
    'Synthetic Phase 9 audit erase'
  );

  if coalesce((v_res->>'ok')::boolean, false)
     and coalesce((v_res->>'erased')::boolean, false)
     and v_res->>'audio' = 'remote_not_stored'
     and v_res->'counts'->>'contact_deleted' = '1'
     and v_res->'counts'->>'calls_deleted' = '1'
     and v_res->'counts'->>'notes_deleted' = '1'
     and v_res->'counts'->>'tickets_anonymised' = '1'
     and v_res->'counts'->>'followups_deleted' = '1'
     and v_res->'counts'->>'raw_events_deleted' = '1'
     and v_res->'counts'->>'tool_requests_deleted' = '1'
     and v_res->'counts'->>'wallet_rows_detached' = '1' then
    raise notice 'PASS: erase_contact returns counts and audio remote_not_stored';
  else
    raise exception 'FAIL: erase_contact response wrong (%)', v_res;
  end if;

  select count(*)::int into v_count from public.contacts where id = '00000000-0000-4000-8000-000000000913';
  if v_count = 0 then
    raise notice 'PASS: erase_contact deletes contact row';
  else
    raise exception 'FAIL: erased contact row remains (%)', v_count;
  end if;

  select count(*)::int into v_count
    from public.calls
   where contact_id = '00000000-0000-4000-8000-000000000913'
      or id = '00000000-0000-4000-8000-000000000930'
      or interaction_id = 'synthetic-p9-erase-interaction-1';
  if v_count = 0 then
    raise notice 'PASS: erase_contact deletes linked calls';
  else
    raise exception 'FAIL: erased call rows remain (%)', v_count;
  end if;

  select count(*)::int into v_count
    from public.contact_notes
   where contact_id = '00000000-0000-4000-8000-000000000913';
  if v_count = 0 then
    raise notice 'PASS: erase_contact deletes contact notes';
  else
    raise exception 'FAIL: erased contact notes remain (%)', v_count;
  end if;

  select count(*)::int into v_count
    from public.followups
   where contact_id = '00000000-0000-4000-8000-000000000913'
      or id = '00000000-0000-4000-8000-000000000950';
  if v_count = 0 then
    raise notice 'PASS: erase_contact deletes contact follow-ups';
  else
    raise exception 'FAIL: erased follow-up rows remain (%)', v_count;
  end if;

  select * into v_ticket from public.tickets where id = '00000000-0000-4000-8000-000000000940';
  if v_ticket.id is not null
     and v_ticket.contact_id is null
     and v_ticket.source_call_id is null
     and v_ticket.summary = 'Contact erased'
     and v_ticket.details = '{}'::jsonb
     and v_ticket.resolution_note is null then
    raise notice 'PASS: erase_contact anonymises linked ticket (contact/source null, summary Contact erased, details {}, resolution_note null)';
  else
    raise exception 'FAIL: anonymised ticket contract wrong (%)', to_jsonb(v_ticket);
  end if;

  select count(*)::int into v_count
    from public.ticket_events
   where ticket_id = '00000000-0000-4000-8000-000000000940'
     and (body is not null or call_id is not null);
  if v_count = 0 then
    raise notice 'PASS: erase_contact clears ticket_events body and call_id while keeping anonymised events';
  else
    raise exception 'FAIL: ticket_events body/call_id not cleared (%)', v_count;
  end if;

  select count(*)::int into v_count
    from public.wallet_entries
   where id = 9000000000002
     and reference = 'phase9-synthetic-erase-usage'
     and call_id is null
     and amount = -12.50;
  if v_count = 1 and exists (
    select 1 from public.wallet_entries
     where id = 9000000000001
       and reference = 'phase9-synthetic-erase-topup'
       and amount = 100.00
  ) then
    raise notice 'PASS: erase_contact detaches wallet_entries.call_id and preserves wallet rows';
  else
    raise exception 'FAIL: wallet row detach wrong (%)', v_count;
  end if;

  select coalesce(sum(amount), 0) into v_wallet_after from public.wallet_entries;
  if v_wallet_after = v_wallet_before then
    raise notice 'PASS: erase_contact preserves the wallet ledger sum';
  else
    raise exception 'FAIL: wallet ledger sum changed (% -> %)', v_wallet_before, v_wallet_after;
  end if;

  select count(*)::int into v_count
    from public.webhook_events
   where interaction_id = 'synthetic-p9-erase-interaction-1';
  if v_count = 0 and exists (
    select 1 from public.webhook_events
     where interaction_id = 'synthetic-p9-keep-interaction-1'
  ) then
    raise notice 'PASS: erase_contact deletes raw webhook_events for erased interactions and keeps unrelated rows';
  else
    raise exception 'FAIL: webhook_events erase/keep wrong (%)', v_count;
  end if;

  select count(*)::int into v_count
    from public.tool_requests
   where interaction_id = 'synthetic-p9-erase-interaction-1';
  if v_count = 0 and exists (
    select 1 from public.tool_requests
     where interaction_id = 'synthetic-p9-keep-interaction-1'
  ) then
    raise notice 'PASS: erase_contact deletes tool_requests for erased interactions and keeps unrelated rows';
  else
    raise exception 'FAIL: tool_requests erase/keep wrong (%)', v_count;
  end if;

  select count(*)::int into v_count
    from public.audit_log a
   where a.action = 'contact_erase'
     and a.entity = 'contact'
     and a.entity_id = '00000000-0000-4000-8000-000000000913'
     and a.user_id = v_admin
     and a.before is null
     and a.after->>'reason' = 'Synthetic Phase 9 audit erase'
     and a.after->'counts' = v_res->'counts'
     and coalesce(a.before::text, '') = ''
     and coalesce(a.after::text, '') not ilike '%+919000000094%'
     and coalesce(a.after::text, '') not ilike '%Synthetic Phase9 Erase%'
     and coalesce(a.after::text, '') not ilike '%phase9-erase@example.invalid%'
     and coalesce(a.after::text, '') not ilike '%Synthetic Phase9 note body%'
     and coalesce(a.after::text, '') not ilike '%Synthetic Phase9 erase ticket%'
     and coalesce(a.after::text, '') not ilike '%Synthetic Phase9 erase call summary%'
     and coalesce(a.after::text, '') not ilike '%Synthetic Phase9 event body%';
  if v_count = 1 then
    raise notice 'PASS: contact_erase audit records reason and counts only with no PII in before/after';
  else
    raise exception 'FAIL: contact_erase audit payload wrong (%)', v_count;
  end if;

  select count(*)::int into v_count
    from public.audit_log
   where action = 'contact_erase'
     and entity_id = '00000000-0000-4000-8000-000000000913';
  if v_count = 1 then
    raise notice 'PASS: exactly one contact_erase audit row recorded';
  else
    raise exception 'FAIL: expected one contact_erase audit row (%)', v_count;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.erase_contact(
      '00000000-0000-4000-8000-000000000913'::uuid,
      v_admin,
      'Synthetic Phase 9 second erase'
    );
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'contact_not_found' then
    raise notice 'PASS: erase_contact second call raises contact_not_found';
  else
    raise exception 'FAIL: repeat erase expected contact_not_found (raised=%, err=%)', v_raised, v_err;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 6. Final invariants: erased synthetic rows absent, no PII in contact_erase
--    audit payload, SQL scope vs static masking test scope, and rollback.
-- Expected output: PASS notices for absent erased rows, no PII rows,
-- documented masking test scope and the final rollback leaving zero leftover
-- synthetic rows.
-- ----------------------------------------------------------------------------
do $$
declare
  v_count int;
begin
  perform pg_catalog.set_config('app.actor_id', '', true);

  select count(*)::int into v_count
    from public.contacts c
   where c.id = '00000000-0000-4000-8000-000000000913'
      or c.phone_e164 = '+919000000094';
  if v_count = 0 then
    raise notice 'PASS: erased synthetic contact rows absent (zero leftover erased rows)';
  else
    raise exception 'FAIL: erased contact row still present (%)', v_count;
  end if;

  select count(*)::int into v_count
    from public.calls c
   where c.interaction_id = 'synthetic-p9-erase-interaction-1';
  if v_count = 0 then
    raise notice 'PASS: erased synthetic call rows absent';
  else
    raise exception 'FAIL: erased call row still present (%)', v_count;
  end if;

  select count(*)::int into v_count
    from public.audit_log a
   where a.action = 'contact_erase'
     and a.entity_id = '00000000-0000-4000-8000-000000000913'
     and (
       coalesce(a.before::text, '') ilike '%+9190000000%'
       or coalesce(a.after::text, '') ilike '%+9190000000%'
       or coalesce(a.before::text, '') ilike '%@example.invalid%'
       or coalesce(a.after::text, '') ilike '%@example.invalid%'
       or coalesce(a.before::text, '') ilike '%Synthetic Phase9%'
       or coalesce(a.after::text, '') ilike '%Synthetic Phase9%'
     );
  if v_count = 0 then
    raise notice 'PASS: contact_erase audit rows contain no synthetic phone, name, email, note or transcript PII';
  else
    raise exception 'FAIL: contact_erase audit rows contain PII (%)', v_count;
  end if;

  -- No raw synthetic card or OTP digits were stored in the verification
  -- fixtures; card/OTP masking itself is proven by the zero-dependency
  -- privacy.ts tests / inbound-payload.ts wiring test, not by SQL here.
  select count(*)::int into v_count
    from public.audit_log a
   where a.entity_id = '00000000-0000-4000-8000-000000000913'
     and (
       coalesce(a.after::text, '') ~ '[0-9]{13,19}'
       or coalesce(a.after::text, '') ~ '(OTP|PIN|password|passcode|cvv|cvc)[^0-9]{0,10}[0-9]{4,}'
     );
  if v_count = 0 then
    raise notice 'PASS: SQL scope covers DB guards and audit PII-free contract; card/OTP masking is covered by static/pure privacy.ts tests';
  else
    raise exception 'FAIL: raw card/OTP-like digits found in audit payload (%)', v_count;
  end if;

  raise notice 'PASS: no secret or real PII rows remain; single transaction ended by final ROLLBACK leaves zero leftover synthetic rows';
end
$$;

-- ----------------------------------------------------------------------------
-- 7. Rollback. The single transaction is discarded here so no synthetic auth
--    users, profiles, contacts, calls, tickets, ticket_events, notes,
--    follow-ups, wallet rows, raw rows or audit rows remain after this script
--    finishes.
-- ----------------------------------------------------------------------------
rollback;

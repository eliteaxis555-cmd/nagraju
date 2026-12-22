-- 027_wallet_auto_pause.sql
-- Grace-buffer auto-pause for the inbound phone line.
--
-- Policy (client decision 2026-12-23):
--   - The wallet balance may go negative down to the negative grace limit
--     (-negative_grace). The grace buffer is Rs 20.
--   - When the balance reaches or falls below -negative_grace, the wallet-guard
--     cron pauses the Sarvam deployment so no new inbound calls are answered.
--   - When a top-up raises the balance above -negative_grace, the same job
--     resumes the deployment only if the pause was automatic
--     (wallet_auto_paused = true). A manual admin pause is never auto-resumed.
--   - Wallet entries stay append-only: a top-up of 100 on a -20 balance gives
--     a balance of 80 (balance is always the sum of wallet_entries.amount).
--
-- Idempotent: safe to re-run.

alter table public.settings
  add column if not exists wallet_auto_paused boolean not null default false;

-- Fill the client-selected defaults only where unset.
update public.settings
   set negative_grace = coalesce(negative_grace, 20),
       low_balance_amount = coalesce(low_balance_amount, 50)
 where id = 1;

-- ----------------------------------------------------------------------------
-- Update the wallet-guard alert wording: the grace level now pauses the line.
-- ----------------------------------------------------------------------------
create or replace function public.phase8_wallet_guard_cycle(p_now timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := coalesce(p_now, pg_catalog.now());
  v_summary jsonb;
  v_level text;
  v_body text;
  v_bucket bigint;
  v_inserted int := 0;
begin
  v_summary := public.wallet_summary(v_now);

  if v_summary is null or jsonb_typeof(v_summary) <> 'object' then
    return jsonb_build_object('ok', true, 'level', 'unset', 'alerts_created', 0);
  end if;

  v_level := coalesce(v_summary -> 'alert_state' ->> 'level', 'ok');

  if v_level in ('low', 'one_day', 'zero', 'grace') then
    v_body := case v_level
      when 'low' then 'Credit balance is low'
      when 'one_day' then 'About one day of credit left'
      when 'zero' then 'Credit balance is at or below zero; calls continue until the negative grace limit'
      when 'grace' then 'Credit balance reached the negative grace limit; incoming calls are paused until credits are added'
    end;

    v_bucket := pg_catalog.floor(extract(epoch from v_now) / 21600)::bigint;

    insert into public.notifications (
      kind, ref_id, body, sent, dedupe_key, delivery_status
    )
    values (
      'wallet_alert',
      v_level,
      v_body,
      false,
      'wallet_guard:' || v_level || ':' || v_bucket::text,
      'pending'
    )
    on conflict (dedupe_key) where dedupe_key is not null do nothing;

    get diagnostics v_inserted = row_count;
    return jsonb_build_object(
      'ok', true,
      'level', v_level,
      'alerts_created', v_inserted
    );
  end if;

  return jsonb_build_object(
    'ok', true,
    'level', v_level,
    'alerts_created', 0
  );
end;
$$;

revoke all on function public.phase8_wallet_guard_cycle(timestamp with time zone) from public, anon, authenticated;
grant execute on function public.phase8_wallet_guard_cycle(timestamp with time zone) to service_role;

-- ----------------------------------------------------------------------------
-- phase8_wallet_pause_decision(p_now) -> jsonb
-- Decides whether the wallet guard should pause, resume or clear the
-- automatic pause flag. Performs no writes and no provider calls.
-- ----------------------------------------------------------------------------
create or replace function public.phase8_wallet_pause_decision(p_now timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := coalesce(p_now, pg_catalog.now());
  v_balance numeric(14, 2);
  v_grace numeric(12, 2);
  v_threshold numeric(12, 2);
  v_status text;
  v_auto boolean;
  v_deployment text;
  v_org text;
  v_workspace text;
  v_action text := 'none';
begin
  select round(coalesce(sum(w.amount), 0), 2)
    into v_balance
    from public.wallet_entries w;

  select s.negative_grace,
         s.deployment_status,
         s.wallet_auto_paused,
         s.deployment_id,
         s.sarvam_org_id,
         s.sarvam_workspace_id
    into v_grace, v_status, v_auto, v_deployment, v_org, v_workspace
    from public.settings s
   where s.id = 1;

  if not found or coalesce(btrim(v_deployment), '') = '' then
    return jsonb_build_object('ok', true, 'action', 'none', 'balance', v_balance);
  end if;

  if v_grace is not null then
    v_threshold := -1 * abs(v_grace);
  end if;

  if v_grace is not null
     and v_balance <= v_threshold
     and coalesce(v_status, 'active') = 'active' then
    v_action := 'pause';
  elsif v_auto is true
        and (v_grace is null or v_balance > v_threshold) then
    if coalesce(v_status, 'active') = 'paused' then
      v_action := 'resume';
    else
      v_action := 'clear';
    end if;
  end if;

  return jsonb_build_object(
    'ok', true,
    'action', v_action,
    'balance', v_balance,
    'threshold', v_threshold,
    'negative_grace', v_grace,
    'deployment_id', v_deployment,
    'org', v_org,
    'workspace', v_workspace,
    'deployment_status', v_status,
    'auto_paused', v_auto
  );
end;
$$;

revoke all on function public.phase8_wallet_pause_decision(timestamp with time zone) from public, anon, authenticated;
grant execute on function public.phase8_wallet_pause_decision(timestamp with time zone) to service_role;

-- ----------------------------------------------------------------------------
-- phase8_wallet_pause_apply(p_now, p_action, p_ok, p_observed_status) -> jsonb
-- Records the outcome of a pause/resume provider call (or clears the
-- automatic pause flag). Only touches deployment_status, wallet_auto_paused
-- and deployment_synced_at; never wallet_entries.
-- ----------------------------------------------------------------------------
create or replace function public.phase8_wallet_pause_apply(
  p_now timestamptz,
  p_action text,
  p_ok boolean,
  p_observed_status text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := coalesce(p_now, pg_catalog.now());
  v_action text := lower(btrim(coalesce(p_action, '')));
  v_ok boolean := coalesce(p_ok, false);
  v_observed text := nullif(lower(btrim(coalesce(p_observed_status, ''))), '');
  v_status text;
  v_auto boolean;
  v_balance numeric(14, 2);
  v_grace numeric(12, 2);
  v_threshold numeric(12, 2);
  v_changed boolean := false;
  v_bucket bigint;
begin
  if v_action not in ('pause', 'resume', 'clear') then
    raise exception 'invalid_action' using errcode = '22023';
  end if;

  select round(coalesce(sum(w.amount), 0), 2)
    into v_balance
    from public.wallet_entries w;

  select s.deployment_status, s.wallet_auto_paused, s.negative_grace
    into v_status, v_auto, v_grace
    from public.settings s
   where s.id = 1
     for update;

  if not found then
    raise exception 'invalid_payload';
  end if;

  if v_grace is not null then
    v_threshold := -1 * abs(v_grace);
  end if;

  v_bucket := pg_catalog.floor(extract(epoch from v_now) / 3600)::bigint;

  if v_action = 'pause' then
    if v_ok then
      update public.settings s
         set deployment_status = coalesce(v_observed, 'paused'),
             wallet_auto_paused = true,
             deployment_synced_at = v_now
       where s.id = 1;
      v_changed := true;

      insert into public.notifications (kind, ref_id, body, sent, dedupe_key, delivery_status)
      values (
        'wallet_auto_pause',
        'paused',
        'Credit balance reached the negative grace limit; incoming calls are paused until credits are added.',
        false,
        'wallet_auto_pause:' || v_bucket::text,
        'pending'
      )
      on conflict (dedupe_key) where dedupe_key is not null do nothing;

      insert into public.audit_log (user_id, action, entity, entity_id, before, after)
      values (
        null,
        'wallet_auto_pause',
        'settings',
        '1',
        jsonb_build_object(
          'deployment_status', v_status,
          'auto_paused', v_auto,
          'balance', v_balance,
          'threshold', v_threshold
        ),
        jsonb_build_object(
          'deployment_status', coalesce(v_observed, 'paused'),
          'auto_paused', true,
          'balance', v_balance
        )
      );
    else
      insert into public.notifications (kind, ref_id, body, sent, dedupe_key, delivery_status)
      values (
        'wallet_auto_pause_failed',
        'failed',
        'Credit balance reached the negative grace limit but the phone line could not be paused automatically. Pause it manually.',
        false,
        'wallet_auto_pause_failed:' || v_bucket::text,
        'pending'
      )
      on conflict (dedupe_key) where dedupe_key is not null do nothing;
    end if;
  elsif v_action = 'resume' then
    if v_ok then
      update public.settings s
         set deployment_status = coalesce(v_observed, 'active'),
             wallet_auto_paused = false,
             deployment_synced_at = v_now
       where s.id = 1;
      v_changed := true;

      insert into public.notifications (kind, ref_id, body, sent, dedupe_key, delivery_status)
      values (
        'wallet_auto_resume',
        'active',
        'Credits added above the negative grace limit; incoming calls are resumed.',
        false,
        'wallet_auto_resume:' || v_bucket::text,
        'pending'
      )
      on conflict (dedupe_key) where dedupe_key is not null do nothing;

      insert into public.audit_log (user_id, action, entity, entity_id, before, after)
      values (
        null,
        'wallet_auto_resume',
        'settings',
        '1',
        jsonb_build_object(
          'deployment_status', v_status,
          'auto_paused', v_auto,
          'balance', v_balance,
          'threshold', v_threshold
        ),
        jsonb_build_object(
          'deployment_status', coalesce(v_observed, 'active'),
          'auto_paused', false,
          'balance', v_balance
        )
      );
    end if;
  elsif v_action = 'clear' then
    update public.settings s
       set wallet_auto_paused = false
     where s.id = 1
       and s.wallet_auto_paused = true;
    get diagnostics v_changed = row_count;
    v_changed := v_changed > 0;
  end if;

  return jsonb_build_object(
    'ok', true,
    'action', v_action,
    'applied', v_ok,
    'changed', v_changed
  );
end;
$$;

revoke all on function public.phase8_wallet_pause_apply(timestamp with time zone, text, boolean, text) from public, anon, authenticated;
grant execute on function public.phase8_wallet_pause_apply(timestamp with time zone, text, boolean, text) to service_role;

-- 028_wallet_auto_pause_job.sql
-- Registers the wallet-auto-pause cron job (every minute) in the Phase 8
-- dispatcher allowlist and schedules it. Paired with 027_wallet_auto_pause.sql
-- and the wallet-auto-pause Edge Function.
--
-- Idempotent: safe to re-run.

create or replace function public.phase8_job_guard(p_job text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_job text := lower(btrim(coalesce(p_job, '')));
  v_vobiz text;
  v_sla_positive boolean := false;
begin
  if v_job in (
    'keep-warm', 'reconcile', 'wallet-guard', 'wallet-auto-pause',
    'capacity-watch', 'daily-maintenance', 'weekly-export', 'heartbeat'
  ) then
    return true;
  end if;

  if v_job = 'dispatch-due' then
    return public.callback_auto_gate_open() is true;
  end if;

  if v_job = 'retry-events' then
    return exists (
      select 1
        from public.webhook_events w
       where coalesce(w.tries, 0) < 5
         and (
           w.state = 'failed'
           or (
             w.state = 'received'
             and w.received_at is not null
             and w.received_at < pg_catalog.now() - interval '120 seconds'
           )
         )
    );
  end if;

  if v_job = 'lost-call-check' then
    v_vobiz := null;
    select lower(btrim(coalesce(rc.value, '')))
      into v_vobiz
      from public.phase8_runtime_config rc
     where rc.key = 'vobiz_cdr_enabled';
    if v_vobiz is null or v_vobiz = '' then
      v_vobiz := lower(btrim(coalesce(
        pg_catalog.current_setting('app.vobiz_cdr_enabled', true), ''
      )));
    end if;
    return v_vobiz in ('on', 'true', '1');
  end if;

  if v_job = 'ticket-sla' then
    select exists (
      select 1
        from public.settings s
       where s.id = 1
         and jsonb_typeof(s.sla_hours) = 'object'
         and exists (
           select 1
             from jsonb_each(
               case when jsonb_typeof(s.sla_hours) = 'object'
                    then s.sla_hours else '{}'::jsonb end
             ) as e(k, v)
            where (e.v #>> '{}') ~ '^[0-9]+(\.[0-9]+)?$'
              and (e.v #>> '{}')::numeric > 0
         )
    ) into v_sla_positive;

    if v_sla_positive is not true then
      return false;
    end if;

    return exists (
      select 1
        from public.tickets t
       where t.status in ('open', 'in_progress', 'waiting_customer')
         and t.due_at is not null
         and t.due_at <= pg_catalog.now() + interval '60 minutes'
    );
  end if;

  if v_job = 'audio-archive' then
    return exists (
      select 1
        from public.settings s
       where s.id = 1
         and s.audio_mode in ('flagged_only', 'all')
    ) and exists (
      select 1
        from public.calls c
       where c.audio_state = 'archive_pending'
          or c.starred_for_archive is true
    );
  end if;

  if v_job = 'daily-digest' then
    return exists (
      select 1
        from public.settings s
       where s.id = 1
         and s.digest_enabled is true
         and s.digest_time is not null
    );
  end if;

  return false;
end;
$$;

revoke all on function public.phase8_job_guard(text) from public, anon, authenticated;
grant execute on function public.phase8_job_guard(text) to service_role;

create or replace function public.phase8_dispatch_job(
  p_job text,
  p_path text,
  p_timeout_ms int
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_job text := lower(btrim(coalesce(p_job, '')));
  v_path text := btrim(coalesce(p_path, ''));
  v_timeout int;
  v_secret text;
  v_base text;
  v_url text;
  v_headers jsonb;
  v_request_id bigint;
begin
  if v_job not in (
    'keep-warm', 'dispatch-due', 'retry-events', 'reconcile',
    'lost-call-check', 'ticket-sla', 'wallet-guard', 'wallet-auto-pause',
    'capacity-watch', 'audio-archive', 'daily-maintenance', 'weekly-export',
    'daily-digest', 'heartbeat'
  ) then
    raise exception 'invalid_job' using errcode = '22023';
  end if;

  if v_path !~ '^/functions/v1/[a-z0-9-]+$'
     or v_path <> '/functions/v1/' || v_job then
    raise exception 'invalid_path' using errcode = '22023';
  end if;

  v_timeout := least(greatest(coalesce(p_timeout_ms, 5000), 1000), 120000);

  v_secret := nullif(btrim(coalesce(public.phase8_cron_secret(), '')), '');
  v_base := null;
  select nullif(btrim(coalesce(rc.value, '')), '')
    into v_base
    from public.phase8_runtime_config rc
   where rc.key = 'phase8_functions_base_url';
  if v_base is null then
    v_base := nullif(btrim(coalesce(
      pg_catalog.current_setting('app.phase8_functions_base_url', true), ''
    )), '');
  end if;

  if v_secret is null or v_base is null then
    return null;
  end if;

  v_base := pg_catalog.rtrim(v_base, '/');
  if v_base like '%/functions/v1' then
    v_base := pg_catalog.left(v_base, length(v_base) - 13);
  end if;
  v_base := pg_catalog.rtrim(v_base, '/');
  if v_base = '' or v_base !~* '^https?://' then
    return null;
  end if;

  perform public.phase8_sync_job_dispatches();

  if public.phase8_job_guard(v_job) is not true then
    return null;
  end if;

  if exists (
    select 1
      from public.job_dispatches d
     where d.job = v_job
       and d.synced_at is null
  ) then
    return null;
  end if;

  v_url := v_base || v_path;
  v_headers := jsonb_build_object(
    'Content-Type', 'application/json',
    'x-cron-secret', v_secret
  );

  v_request_id := net.http_post(
    v_url,
    '{}'::jsonb,
    '{}'::jsonb,
    v_headers,
    v_timeout
  );

  if v_request_id is null then
    return null;
  end if;

  insert into public.job_dispatches (request_id, job, path, timeout_ms, dispatched_at)
  values (v_request_id, v_job, v_path, v_timeout, pg_catalog.now());

  return v_request_id;
end;
$$;

revoke all on function public.phase8_dispatch_job(text, text, integer) from public, anon, authenticated;
grant execute on function public.phase8_dispatch_job(text, text, integer) to service_role;

select cron.schedule(
  'phase8-wallet-auto-pause',
  '* * * * *',
  $$select public.phase8_dispatch_job('wallet-auto-pause', '/functions/v1/wallet-auto-pause', 5000)$$
);

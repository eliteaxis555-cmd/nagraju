-- ============================================================================
-- 018_phase8_jobs_alerts.sql
-- Phase 8 - Safety-Net Jobs, Wallet & Billing, Reports & Alerts
-- Paste order: 18 (run after 017_phase8_wallet_billing.sql; frozen 001-017 are
-- unchanged - no earlier migration is edited)
--
-- NEW migration after Plan 08-01's 017. Defines the Phase 8 job lattice and
-- notification/alert foundation (JOB-02, JOB-10, PIPE-12, TICKET-04, OPS-05,
-- PRIV-04, PRIV-06, SEC-01, SEC-03):
--
--   1. Additive schema (re-runnable):
--        notifications.delivery_status text not null default 'pending' with
--          check values pending/sending/provider_accepted/not_configured/failed
--        notifications.dedupe_key text +
--          notifications_dedupe_key_unique partial unique index where not null
--        notifications.updated_at timestamptz not null default now()
--        job_runs.alerted_at timestamptz +
--          job_runs_job_started_idx on (job, started_at desc)
--        webhook_events.exhausted_alerted_at timestamptz
--        settings.phase8_jobs_baseline_at timestamptz not null default now()
--          and settings.phase8_digest_baseline_at timestamptz null, so missed
--          detection never alerts on a fresh database before the first
--          threshold window after deployment/digest enablement has elapsed
--        public.phase8_runtime_config (key text primary key, value text not
--          null) with RLS enabled and all privileges revoked from public/anon/
--          authenticated (service_role read only; operator writes durable
--          non-secret config as postgres) - stores phase8_functions_base_url
--          and vobiz_cdr_enabled because hosted postgres cannot ALTER
--          DATABASE/ROLE SET app.* custom GUCs
--        job_dispatches (id bigserial, request_id bigint unique, job text,
--          path text, timeout_ms int, dispatched_at timestamptz, synced_at
--          timestamptz, response_status int, ok boolean, detail jsonb) with
--          RLS enabled and all privileges revoked from public/anon/authenticated
--      Existing sent = true notifications are backfilled to provider_accepted.
--
--   2. Job scheduling and dispatch contract:
--        phase8_job_guard(p_job) - always/work-exists guards for all 13 job ids
--        phase8_ist_time_to_cron_expr(p_time) - IST time to UTC cron expression
--        phase8_sync_digest_schedule() + trigger on settings update of
--          digest_enabled/digest_time (dynamic phase8-daily-digest only when
--          enabled with a time; unschedules when off or time null)
--        phase8_safe_job_detail(p_body) - strict detail allowlist with type and
--          enum bounds; maps retry-events `processed` to `retried`; keeps
--          digest delivery_status (provider_accepted/not_configured/failed)
--          and sent boolean; ignores unknown/PII-shaped keys
--        phase8_cron_secret() - reads newest vault.decrypted_secrets row named
--          phase8_cron_secret; returns null when Vault/secret is absent
--        phase8_dispatch_job(p_job, p_path, p_timeout_ms) - validates job/path,
--          no-ops when Vault secret or phase8_functions_base_url config is
--          blank, syncs first, skips when a prior dispatch for the job is still
--          unsynced (overlap guard), respects the guard, reads the base URL
--          from public.phase8_runtime_config (session app.* setting accepted
--          only as legacy fallback), normalizes a trailing /functions/v1 back
--          to the origin, clamps timeout
--          1000-120000 ms (under the 150s Edge wall clock), posts `{}` to
--          base origin + path via net.http_post with runtime x-cron-secret
--          (decrypted from Vault, never stored in cron commands/tables) and
--          records job_dispatches.request_id
--        phase8_sync_job_dispatches() - reads unsynced dispatches joined to
--          net._http_response by request id, maps ok/detail safely, marks
--          timed-out or missing-after-timeout-plus-60s rows failed, inserts one
--          job_runs row per synced dispatch (started_at = dispatched_at), marks
--          synced_at and returns counts only
--
--   3. All 13 pg_cron schedules: 12 named static cron.schedule upserts below
--      plus phase8-daily-digest created only dynamically by the settings
--      trigger when enabled at the client's chosen IST time. Every command
--      calls public.phase8_dispatch_job with job/path/explicit timeout only -
--      never a secret literal. UTC/IST: daily-maintenance 03:00 IST is
--      `30 21 * * *` (previous day UTC); weekly-export Sunday 02:00 IST is
--      Saturday `30 20 * * 6` UTC.
--
--   4. PII-free alert triggers and claim functions:
--        phase8_ticket_alert_trigger AFTER INSERT ON tickets - pending
--          ticket_estimate_request/ticket_complaint notification keyed
--          ticket_new:<ticket id>, body with request number only, never for
--          other ticket types
--        phase8_webhook_exhausted_trigger AFTER UPDATE OF state, tries ON
--          webhook_events - when failed and tries >= 5 and unalerted sets
--          exhausted_alerted_at and inserts retry_exhausted (dedupe key
--          retry_exhausted:<event id>, constant body); existing exhausted rows
--          are idempotently backfilled once
--        phase8_claim_job_alerts(p_now) - sync dispatches, mark failed job_runs
--          alerted_at + insert job_failed never-PII notifications, detect missed
--          always-on/conditional jobs (thresholds below) and insert job_missed
--          deduped per job and IST hour; returns counts
--        phase8_health_ping() - returns true after a DB touch
--        phase8_heartbeat_cycle(p_now) - calls claim job alerts + health ping
--          and returns combined counts
--        phase8_claim_notifications(p_limit) - resets stale sending > 10 min,
--          claims pending rows with skip locked, limit clamped 1..50, returns
--          only id/kind/ref_id/body
--        phase8_finish_notification(p_id, p_status, p_sent) - strict status
--          allowlist provider_accepted/not_configured/failed; updates
--          delivery_status, sent and updated_at for claimed sending rows
--
-- Security: every function/trigger function here is SECURITY DEFINER with
-- pinned search_path = '' and schema-qualified references. EXECUTE is revoked
-- from public, anon and authenticated for every new function. Service-role
-- callable functions are granted ONLY to service_role; trigger functions are
-- not user-executable and receive no execute grant. No authenticated write
-- grants, policy widening or existing table grants are added. job_dispatches
-- has RLS enabled and no policies with all privileges revoked from
-- public/anon/authenticated.
--
-- Secret handling: CRON_SECRET is stored encrypted in Supabase Vault under the
-- secret name phase8_cron_secret and is read only at runtime inside
-- phase8_cron_secret/phase8_dispatch_job. No secret value appears in this
-- file, in cron.job commands, in job_dispatches, or in a plaintext database
-- setting. Functions never return or log secret values. Note: pg_net queues
-- the outbound request internally before sending, so the runtime x-cron-secret
-- header is transiently visible to pg_net queue internals during the queue
-- window; keep pg_net queue/response objects restricted to the project
-- owner/service role and never grant them to anon/authenticated.
--
-- Notifications bodies carry plain job labels, request numbers, event ids or
-- constant text only - never phone numbers, caller names, transcripts, emails
-- or secrets. No provider cost or margin column or field is created anywhere.
--
-- Re-runnable: ADD COLUMN IF NOT EXISTS, CREATE INDEX IF NOT EXISTS, CREATE
-- TABLE IF NOT EXISTS, CREATE OR REPLACE FUNCTION, DROP TRIGGER IF EXISTS /
-- CREATE TRIGGER, named cron.schedule upserts and idempotent REVOKE/GRANT and
-- backfill statements are safe to re-run.
--
-- Expected result: "Success. No rows returned" on a fresh project. Re-running
-- the file also succeeds (NOTICEs only).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Step 1: additive columns, constraints and indexes (idempotent)
-- ----------------------------------------------------------------------------
alter table public.notifications
  add column if not exists delivery_status text not null default 'pending';
alter table public.notifications
  add column if not exists dedupe_key text;
alter table public.notifications
  add column if not exists updated_at timestamptz not null default now();

do $$
begin
  if not exists (
    select 1
      from pg_catalog.pg_constraint c
      join pg_catalog.pg_class t on t.oid = c.conrelid
      join pg_catalog.pg_namespace n on n.oid = t.relnamespace
     where n.nspname = 'public'
       and t.relname = 'notifications'
       and c.conname = 'notifications_delivery_status_check'
  ) then
    alter table public.notifications
      add constraint notifications_delivery_status_check
      check (delivery_status in (
        'pending', 'sending', 'provider_accepted', 'not_configured', 'failed'
      ));
  end if;
end
$$;

update public.notifications
   set delivery_status = 'provider_accepted'
 where sent is true
   and delivery_status = 'pending';

update public.notifications
   set updated_at = coalesce(updated_at, created_at, pg_catalog.now())
 where updated_at is null;

create unique index if not exists notifications_dedupe_key_unique
  on public.notifications (dedupe_key)
  where dedupe_key is not null;

alter table public.settings
  add column if not exists phase8_jobs_baseline_at timestamptz
  not null default pg_catalog.now();
alter table public.settings
  add column if not exists phase8_digest_baseline_at timestamptz;

alter table public.job_runs add column if not exists alerted_at timestamptz;

create index if not exists job_runs_job_started_idx
  on public.job_runs (job, started_at desc);

alter table public.webhook_events
  add column if not exists exhausted_alerted_at timestamptz;

-- Durable runtime config table for non-secret operator settings that hosted
-- postgres can write without ALTER DATABASE/ROLE SET privileges.
create table if not exists public.phase8_runtime_config (
  key text primary key,
  value text not null
);

alter table public.phase8_runtime_config enable row level security;

revoke all on table public.phase8_runtime_config from public, anon, authenticated;
grant select on table public.phase8_runtime_config to service_role;

-- Internal dispatch ledger: service-role-only; RLS enabled with no policies
-- and no privileges for public/anon/authenticated.
create table if not exists public.job_dispatches (
  id bigserial primary key,
  request_id bigint unique,
  job text not null,
  path text not null,
  timeout_ms int not null,
  dispatched_at timestamptz not null default pg_catalog.now(),
  synced_at timestamptz,
  response_status int,
  ok boolean,
  detail jsonb
);

alter table public.job_dispatches enable row level security;

revoke all on table public.job_dispatches from public, anon, authenticated;
revoke all on sequence public.job_dispatches_id_seq from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- Step 2: guard, time conversion and safe detail helpers
-- ----------------------------------------------------------------------------

-- phase8_job_guard(p_job text) -> boolean
-- Always-work and work-exists gates for the 13 scheduled jobs.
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
    'keep-warm', 'reconcile', 'wallet-guard', 'capacity-watch',
    'daily-maintenance', 'weekly-export', 'heartbeat'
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

-- phase8_ist_time_to_cron_expr(p_time time) -> text
-- IST is UTC+05:30: convert an IST wall-clock time to UTC minute/hour cron.
create or replace function public.phase8_ist_time_to_cron_expr(p_time time without time zone)
returns text
language plpgsql
immutable
security definer
set search_path = ''
as $$
declare
  v_total_min int;
  v_utc_min int;
  v_hour int;
  v_minute int;
begin
  if p_time is null then
    return null;
  end if;

  v_total_min := extract(hour from p_time)::int * 60
               + extract(minute from p_time)::int;
  v_utc_min := ((v_total_min - 330) % 1440 + 1440) % 1440;
  v_hour := v_utc_min / 60;
  v_minute := v_utc_min % 60;

  return v_minute::text || ' ' || v_hour::text || ' * * *';
end;
$$;

revoke all on function public.phase8_ist_time_to_cron_expr(time without time zone) from public, anon, authenticated;
grant execute on function public.phase8_ist_time_to_cron_expr(time without time zone) to service_role;

-- phase8_safe_job_detail(p_body jsonb) -> jsonb
-- Extract only allowlisted job detail keys with strict type/enum bounds.
create or replace function public.phase8_safe_job_detail(p_body jsonb)
returns jsonb
language plpgsql
immutable
security definer
set search_path = ''
as $$
declare
  v_key text;
  v_val jsonb;
  v_text text;
  v_num numeric;
  v_out jsonb := '{}'::jsonb;
  v_num_keys text[] := array[
    'retried', 'exhausted', 'backfilled', 'deliveries_retried',
    'missed_created', 'raw_payloads_purged', 'job_logs_purged',
    'db_percent', 'storage_percent', 'transcript_trimmed',
    'transcript_retention_days', 'archived_count', 'archive_bytes',
    'cap_mb', 'evicted_count', 'pending_count', 'copies_kept'
  ];
begin
  if p_body is null or jsonb_typeof(p_body) <> 'object' then
    return v_out;
  end if;

  foreach v_key in array v_num_keys loop
    if p_body ? v_key then
      v_val := p_body -> v_key;
      if jsonb_typeof(v_val) = 'number' then
        v_text := v_val #>> '{}';
        if v_text ~ '^[0-9]+(\.[0-9]+)?$' then
          v_num := v_text::numeric;
          if v_num >= 0 and v_num <= 1000000000000000 then
            v_out := v_out || jsonb_build_object(v_key, v_num);
          end if;
        end if;
      end if;
    end if;
  end loop;

  if not (v_out ? 'retried') and p_body ? 'processed' then
    v_val := p_body -> 'processed';
    if jsonb_typeof(v_val) = 'number' then
      v_text := v_val #>> '{}';
      if v_text ~ '^[0-9]+(\.[0-9]+)?$' then
        v_num := v_text::numeric;
        if v_num >= 0 and v_num <= 1000000000000000 then
          v_out := v_out || jsonb_build_object('retried', v_num);
        end if;
      end if;
    end if;
  end if;

  if p_body ? 'storage_copy'
     and jsonb_typeof(p_body -> 'storage_copy') = 'string'
     and (p_body ->> 'storage_copy') in ('created', 'failed') then
    v_out := v_out || jsonb_build_object('storage_copy', p_body ->> 'storage_copy');
  end if;

  if p_body ? 'email_copy'
     and jsonb_typeof(p_body -> 'email_copy') = 'string'
     and (p_body ->> 'email_copy') in ('accepted', 'not_configured', 'failed') then
    v_out := v_out || jsonb_build_object('email_copy', p_body ->> 'email_copy');
  end if;

  if p_body ? 'delivery_status'
     and jsonb_typeof(p_body -> 'delivery_status') = 'string'
     and (p_body ->> 'delivery_status') in (
       'provider_accepted', 'not_configured', 'failed'
     ) then
    v_out := v_out || jsonb_build_object(
      'delivery_status', p_body ->> 'delivery_status'
    );
  end if;

  if p_body ? 'sent'
     and jsonb_typeof(p_body -> 'sent') = 'boolean' then
    v_out := v_out || jsonb_build_object(
      'sent', (p_body ->> 'sent')::boolean
    );
  end if;

  if p_body ? 'trigger'
     and jsonb_typeof(p_body -> 'trigger') = 'string'
     and (p_body ->> 'trigger') in ('weekly', 'manual') then
    v_out := v_out || jsonb_build_object('trigger', p_body ->> 'trigger');
  end if;

  if p_body ? 'provider_configured'
     and jsonb_typeof(p_body -> 'provider_configured') = 'boolean' then
    v_out := v_out || jsonb_build_object(
      'provider_configured',
      (p_body ->> 'provider_configured')::boolean
    );
  end if;

  return v_out;
end;
$$;

revoke all on function public.phase8_safe_job_detail(jsonb) from public, anon, authenticated;
grant execute on function public.phase8_safe_job_detail(jsonb) to service_role;

-- ----------------------------------------------------------------------------
-- Step 3: Vault-backed cron secret and dispatch/sync framework
-- ----------------------------------------------------------------------------

-- phase8_cron_secret() -> text
-- Reads the newest Vault secret named phase8_cron_secret; null when absent.
create or replace function public.phase8_cron_secret()
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_secret text;
begin
  begin
    if pg_catalog.to_regclass('vault.decrypted_secrets') is null then
      return null;
    end if;

    execute 'select vault.decrypted_secrets.decrypted_secret from vault.decrypted_secrets where vault.decrypted_secrets.name = $1 order by vault.decrypted_secrets.created_at desc nulls last, vault.decrypted_secrets.id desc limit 1'
      into v_secret
      using 'phase8_cron_secret';

    return nullif(btrim(coalesce(v_secret, '')), '');
  exception when others then
    return null;
  end;
end;
$$;

revoke all on function public.phase8_cron_secret() from public, anon, authenticated;
grant execute on function public.phase8_cron_secret() to service_role;

-- phase8_sync_job_dispatches() -> jsonb
-- Syncs unsynced job_dispatches against net._http_response; counts only.
create or replace function public.phase8_sync_job_dispatches()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_d record;
  v_has_resp boolean;
  v_status int;
  v_content text;
  v_timed_out boolean;
  v_ok boolean;
  v_detail jsonb;
  v_parsed jsonb;
  v_now timestamptz := pg_catalog.now();
  v_synced int := 0;
  v_ok_count int := 0;
  v_failed_count int := 0;
begin
  for v_d in
    select d.id, d.request_id, d.job, d.timeout_ms, d.dispatched_at
      from public.job_dispatches d
     where d.synced_at is null
     order by d.id
     for update skip locked
  loop
    select r.status_code, r.content, r.timed_out
      into v_status, v_content, v_timed_out
      from net._http_response r
     where r.id = v_d.request_id
     limit 1;
    v_has_resp := found;

    if v_has_resp then
      v_detail := '{}'::jsonb;

      if v_timed_out is true then
        v_ok := false;
      else
        v_ok := coalesce(v_status between 200 and 299, false);
        if v_ok then
          v_parsed := null;
          if v_content is not null and length(v_content) > 0 then
            begin
              v_parsed := v_content::jsonb;
            exception when others then
              v_parsed := null;
            end;
          end if;

          if v_parsed is not null and jsonb_typeof(v_parsed) = 'object' then
            if jsonb_typeof(v_parsed -> 'ok') = 'boolean'
               and (v_parsed ->> 'ok')::boolean is false then
              v_ok := false;
            end if;
            v_detail := public.phase8_safe_job_detail(v_parsed);
          end if;
        end if;
      end if;

      update public.job_dispatches d
         set response_status = v_status,
             ok = v_ok,
             detail = v_detail,
             synced_at = v_now
       where d.id = v_d.id;
    else
      if v_now > v_d.dispatched_at
                 + (coalesce(v_d.timeout_ms, 0) * interval '1 millisecond')
                 + interval '60 seconds' then
        v_status := null;
        v_ok := false;
        v_detail := '{}'::jsonb;

        update public.job_dispatches d
           set response_status = null,
               ok = false,
               detail = '{}'::jsonb,
               synced_at = v_now
         where d.id = v_d.id;
      else
        continue;
      end if;
    end if;

    insert into public.job_runs (job, started_at, ok, detail)
    values (v_d.job, v_d.dispatched_at, v_ok, v_detail);

    v_synced := v_synced + 1;
    if v_ok then
      v_ok_count := v_ok_count + 1;
    else
      v_failed_count := v_failed_count + 1;
    end if;
  end loop;

  return jsonb_build_object(
    'ok', true,
    'synced', v_synced,
    'ok_count', v_ok_count,
    'failed_count', v_failed_count
  );
end;
$$;

revoke all on function public.phase8_sync_job_dispatches() from public, anon, authenticated;
grant execute on function public.phase8_sync_job_dispatches() to service_role;

-- phase8_dispatch_job(p_job text, p_path text, p_timeout_ms int) -> bigint
-- Dispatches one job via pg_net with runtime Vault x-cron-secret; no-ops when
-- the Vault secret or functions base URL is unconfigured.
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
    'lost-call-check', 'ticket-sla', 'wallet-guard', 'capacity-watch',
    'audio-archive', 'daily-maintenance', 'weekly-export', 'daily-digest',
    'heartbeat'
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

  -- Accept a base URL that mistakenly includes /functions/v1 and normalize to
  -- the origin so the path is never double-prefixed. Reject non-http bases.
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

  -- Overlap guard: do not launch a second run while an earlier dispatch of
  -- the same job has no synced response yet (bounded by timeout + 60s grace
  -- in phase8_sync_job_dispatches, both under the 150s Edge wall clock).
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

-- ----------------------------------------------------------------------------
-- Step 4: digest schedule sync trigger (dynamic daily-digest only)
-- ----------------------------------------------------------------------------
create or replace function public.phase8_sync_digest_schedule()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_expr text;
  v_job_id bigint;
begin
  v_job_id := null;

  if new.digest_enabled is true and new.digest_time is not null then
    v_expr := public.phase8_ist_time_to_cron_expr(new.digest_time);
    if v_expr is not null then
      perform cron.schedule(
        'phase8-daily-digest',
        v_expr,
        $cmd$select public.phase8_dispatch_job('daily-digest', '/functions/v1/daily-digest', 20000)$cmd$
      );
      -- Rebase the digest bootstrap baseline whenever enabled/time changes so
      -- missed detection waits for the first scheduled window.
      update public.settings s
         set phase8_digest_baseline_at = pg_catalog.now()
       where s.id = new.id;
      return new;
    end if;
  end if;

  select j.jobid
    into v_job_id
    from cron.job j
   where j.jobname = 'phase8-daily-digest'
   limit 1;

  if v_job_id is not null then
    perform cron.unschedule(v_job_id);
  end if;

  return new;
end;
$$;

revoke all on function public.phase8_sync_digest_schedule() from public, anon, authenticated, service_role;

drop trigger if exists phase8_sync_digest_schedule_trigger on public.settings;
create trigger phase8_sync_digest_schedule_trigger
  after update of digest_enabled, digest_time on public.settings
  for each row
  execute function public.phase8_sync_digest_schedule();

-- ----------------------------------------------------------------------------
-- Step 5: 12 static named pg_cron schedules (daily-digest is dynamic only)
-- ----------------------------------------------------------------------------
select cron.schedule(
  'phase8-keep-warm',
  '*/5 * * * *',
  $$select public.phase8_dispatch_job('keep-warm', '/functions/v1/keep-warm', 5000)$$
);

select cron.schedule(
  'phase8-dispatch-due',
  '* * * * *',
  $$select public.phase8_dispatch_job('dispatch-due', '/functions/v1/dispatch-due', 10000)$$
);

select cron.schedule(
  'phase8-retry-events',
  '*/5 * * * *',
  $$select public.phase8_dispatch_job('retry-events', '/functions/v1/retry-events', 10000)$$
);

select cron.schedule(
  'phase8-reconcile',
  '*/15 * * * *',
  $$select public.phase8_dispatch_job('reconcile', '/functions/v1/reconcile', 90000)$$
);

select cron.schedule(
  'phase8-lost-call-check',
  '0 * * * *',
  $$select public.phase8_dispatch_job('lost-call-check', '/functions/v1/lost-call-check', 30000)$$
);

select cron.schedule(
  'phase8-ticket-sla',
  '*/5 * * * *',
  $$select public.phase8_dispatch_job('ticket-sla', '/functions/v1/ticket-sla', 5000)$$
);

select cron.schedule(
  'phase8-wallet-guard',
  '*/5 * * * *',
  $$select public.phase8_dispatch_job('wallet-guard', '/functions/v1/wallet-guard', 5000)$$
);

select cron.schedule(
  'phase8-capacity-watch',
  '*/15 * * * *',
  $$select public.phase8_dispatch_job('capacity-watch', '/functions/v1/capacity-watch', 5000)$$
);

select cron.schedule(
  'phase8-audio-archive',
  '*/5 * * * *',
  $$select public.phase8_dispatch_job('audio-archive', '/functions/v1/audio-archive', 60000)$$
);

select cron.schedule(
  'phase8-daily-maintenance',
  '30 21 * * *',
  $$select public.phase8_dispatch_job('daily-maintenance', '/functions/v1/daily-maintenance', 90000)$$
);

select cron.schedule(
  'phase8-weekly-export',
  '30 20 * * 6',
  $$select public.phase8_dispatch_job('weekly-export', '/functions/v1/weekly-export', 90000)$$
);

select cron.schedule(
  'phase8-heartbeat',
  '0 * * * *',
  $$select public.phase8_dispatch_job('heartbeat', '/functions/v1/heartbeat', 10000)$$
);

-- ----------------------------------------------------------------------------
-- Step 6: PII-free alert triggers + idempotent exhausted-events backfill
-- ----------------------------------------------------------------------------
create or replace function public.phase8_ticket_alert_trigger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_kind text;
  v_body text;
begin
  if new.type = 'estimate_request' then
    v_kind := 'ticket_estimate_request';
    v_body := 'New estimate request T-' ||
              pg_catalog.lpad(new.number::text, 4, '0');
  elsif new.type = 'complaint' then
    v_kind := 'ticket_complaint';
    v_body := 'New complaint T-' ||
              pg_catalog.lpad(new.number::text, 4, '0');
  else
    return new;
  end if;

  insert into public.notifications (kind, ref_id, body, sent, dedupe_key)
  values (
    v_kind,
    new.id::text,
    v_body,
    false,
    'ticket_new:' || new.id::text
  )
  on conflict (dedupe_key) where dedupe_key is not null do nothing;

  return new;
end;
$$;

revoke all on function public.phase8_ticket_alert_trigger() from public, anon, authenticated, service_role;

drop trigger if exists phase8_ticket_alert_trigger on public.tickets;
create trigger phase8_ticket_alert_trigger
  after insert on public.tickets
  for each row
  execute function public.phase8_ticket_alert_trigger();

create or replace function public.phase8_webhook_exhausted_trigger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.state = 'failed'
     and coalesce(new.tries, 0) >= 5
     and new.exhausted_alerted_at is null then
    update public.webhook_events w
       set exhausted_alerted_at = pg_catalog.now()
     where w.id = new.id
       and w.exhausted_alerted_at is null;

    insert into public.notifications (kind, ref_id, body, sent, dedupe_key)
    values (
      'retry_exhausted',
      new.id::text,
      'A failed call result exhausted 5 retries',
      false,
      'retry_exhausted:' || new.id::text
    )
    on conflict (dedupe_key) where dedupe_key is not null do nothing;
  end if;

  return new;
end;
$$;

revoke all on function public.phase8_webhook_exhausted_trigger() from public, anon, authenticated, service_role;

drop trigger if exists phase8_webhook_exhausted_trigger on public.webhook_events;
create trigger phase8_webhook_exhausted_trigger
  after update of state, tries on public.webhook_events
  for each row
  execute function public.phase8_webhook_exhausted_trigger();

-- Idempotent backfill for already-exhausted rows once.
with exhausted as (
  update public.webhook_events w
     set exhausted_alerted_at = pg_catalog.now()
   where w.state = 'failed'
     and coalesce(w.tries, 0) >= 5
     and w.exhausted_alerted_at is null
  returning w.id
)
insert into public.notifications (kind, ref_id, body, sent, dedupe_key)
select
  'retry_exhausted',
  e.id::text,
  'A failed call result exhausted 5 retries',
  false,
  'retry_exhausted:' || e.id::text
from exhausted e
on conflict (dedupe_key) where dedupe_key is not null do nothing;

-- ----------------------------------------------------------------------------
-- Step 7: job alert claiming, health ping, heartbeat cycle and notification
-- outbox RPCs
-- ----------------------------------------------------------------------------

-- phase8_claim_job_alerts(p_now timestamptz) -> jsonb
-- Syncs dispatches, alerts unalerted failed runs, and detects missed jobs.
create or replace function public.phase8_claim_job_alerts(p_now timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := coalesce(p_now, pg_catalog.now());
  v_sync jsonb;
  v_synced int := 0;
  v_failed_alerts int := 0;
  v_missed_alerts int := 0;
  v_alerts_created int := 0;
  v_inserted int;
  v_run record;
  v_label text;
  v_job text;
  v_latest timestamptz;
  v_threshold interval;
  v_hour_key text;
  v_idx int;
  v_digest_enabled boolean;
  v_digest_time time without time zone;
  v_today_ist date;
  v_scheduled_today timestamptz;
  v_deadline timestamptz;
  v_missed boolean;
  v_baseline timestamptz;
  v_digest_baseline timestamptz;
  v_always_jobs text[] := array[
    'keep-warm', 'reconcile', 'wallet-guard', 'capacity-watch',
    'heartbeat', 'daily-maintenance', 'weekly-export'
  ];
  v_always_secs int[] := array[
    900, 2700, 900, 2700, 7200, 93600, 691200
  ];
  v_cond_jobs text[] := array[
    'dispatch-due', 'retry-events', 'lost-call-check', 'ticket-sla',
    'audio-archive'
  ];
  v_cond_secs int[] := array[120, 600, 7200, 600, 600];
begin
  v_sync := public.phase8_sync_job_dispatches();
  if v_sync is not null and jsonb_typeof(v_sync) = 'object' then
    v_synced := coalesce((v_sync ->> 'synced')::int, 0);
  end if;

  v_hour_key := to_char(
    (v_now at time zone 'Asia/Kolkata'),
    'YYYYMMDDHH24'
  );

  -- Bootstrap baselines: a job with no runs at all is only overdue after one
  -- full threshold (or digest schedule window) since deployment/enablement.
  select s.phase8_jobs_baseline_at, s.phase8_digest_baseline_at
    into v_baseline, v_digest_baseline
    from public.settings s
   where s.id = 1;
  v_baseline := least(coalesce(v_baseline, v_now), v_now);
  v_digest_baseline := coalesce(v_digest_baseline, v_baseline, v_now);

  -- Failed job runs (unalerted, ok=false) -> job_failed notifications.
  for v_run in
    select r.id, r.job
      from public.job_runs r
     where r.ok is false
       and r.alerted_at is null
       and (r.started_at is null or r.started_at <= v_now)
     order by r.id
     for update skip locked
  loop
    update public.job_runs r
       set alerted_at = v_now
     where r.id = v_run.id
       and r.alerted_at is null;

    v_label := case v_run.job
      when 'keep-warm' then 'Keep-warm check'
      when 'dispatch-due' then 'Due callback calling'
      when 'retry-events' then 'Retry failed call results'
      when 'reconcile' then 'Call sync'
      when 'lost-call-check' then 'Missed-call check'
      when 'ticket-sla' then 'Due-time check'
      when 'wallet-guard' then 'Credit guard'
      when 'capacity-watch' then 'Call limit watch'
      when 'daily-digest' then 'Daily summary email'
      when 'audio-archive' then 'Audio archive'
      when 'daily-maintenance' then 'Daily cleanup'
      when 'weekly-export' then 'Weekly backup'
      when 'heartbeat' then 'Heartbeat'
      else 'Scheduled job'
    end;

    insert into public.notifications (kind, ref_id, body, sent, dedupe_key)
    values (
      'job_failed',
      v_run.id::text,
      'Scheduled job failed: ' || v_label,
      false,
      'job_failed:' || v_run.id::text
    )
    on conflict (dedupe_key) where dedupe_key is not null do nothing;
    get diagnostics v_inserted = row_count;
    v_failed_alerts := v_failed_alerts + v_inserted;
    v_alerts_created := v_alerts_created + v_inserted;
  end loop;

  -- Always-on missed detection.
  for v_idx in 1..array_length(v_always_jobs, 1) loop
    v_job := v_always_jobs[v_idx];
    v_threshold := make_interval(secs => v_always_secs[v_idx]);

    select max(r.started_at)
      into v_latest
      from public.job_runs r
     where r.job = v_job
       and r.started_at is not null
       and r.started_at <= v_now;

    if v_latest is null then
      v_missed := v_now > v_baseline + v_threshold;
    else
      v_missed := v_latest < v_now - v_threshold;
    end if;

    if v_missed then
      v_label := case v_job
        when 'keep-warm' then 'Keep-warm check'
        when 'reconcile' then 'Call sync'
        when 'wallet-guard' then 'Credit guard'
        when 'capacity-watch' then 'Call limit watch'
        when 'heartbeat' then 'Heartbeat'
        when 'daily-maintenance' then 'Daily cleanup'
        when 'weekly-export' then 'Weekly backup'
        else 'Scheduled job'
      end;

      insert into public.notifications (kind, ref_id, body, sent, dedupe_key)
      values (
        'job_missed',
        v_job,
        'Scheduled job has not run recently: ' || v_label,
        false,
        'job_missed:' || v_job || ':' || v_hour_key
      )
      on conflict (dedupe_key) where dedupe_key is not null do nothing;
      get diagnostics v_inserted = row_count;
      v_missed_alerts := v_missed_alerts + v_inserted;
      v_alerts_created := v_alerts_created + v_inserted;
    end if;
  end loop;

  -- Conditional missed detection (only while the job guard has work).
  for v_idx in 1..array_length(v_cond_jobs, 1) loop
    v_job := v_cond_jobs[v_idx];
    if public.phase8_job_guard(v_job) is true then
      v_threshold := make_interval(secs => v_cond_secs[v_idx]);

      select max(r.started_at)
        into v_latest
        from public.job_runs r
       where r.job = v_job
         and r.started_at is not null
         and r.started_at <= v_now;

      if v_latest is null then
        v_missed := v_now > v_baseline + v_threshold;
      else
        v_missed := v_latest < v_now - v_threshold;
      end if;

      if v_missed then
        v_label := case v_job
          when 'dispatch-due' then 'Due callback calling'
          when 'retry-events' then 'Retry failed call results'
          when 'lost-call-check' then 'Missed-call check'
          when 'ticket-sla' then 'Due-time check'
          when 'audio-archive' then 'Audio archive'
          else 'Scheduled job'
        end;

        insert into public.notifications (kind, ref_id, body, sent, dedupe_key)
        values (
          'job_missed',
          v_job,
          'Scheduled job has not run recently: ' || v_label,
          false,
          'job_missed:' || v_job || ':' || v_hour_key
        )
        on conflict (dedupe_key) where dedupe_key is not null do nothing;
        get diagnostics v_inserted = row_count;
        v_missed_alerts := v_missed_alerts + v_inserted;
        v_alerts_created := v_alerts_created + v_inserted;
      end if;
    end if;
  end loop;

  -- Daily digest: 26 hours or 2 hours after today's IST scheduled time.
  select s.digest_enabled, s.digest_time
    into v_digest_enabled, v_digest_time
    from public.settings s
   where s.id = 1;

  if v_digest_enabled is true and v_digest_time is not null then
    -- Normalize configured digest_time to minute precision so HH:MM:SS values
    -- (accepted by update_settings) match the minute-level cron schedule and
    -- never look missed when the job runs at HH:MM:00.
    v_digest_time := pg_catalog.make_time(
      extract(hour from v_digest_time)::int,
      extract(minute from v_digest_time)::int,
      0
    );

    select max(r.started_at)
      into v_latest
      from public.job_runs r
     where r.job = 'daily-digest'
       and r.started_at is not null
       and r.started_at <= v_now;

    v_today_ist := (v_now at time zone 'Asia/Kolkata')::date;
    v_scheduled_today :=
      (v_today_ist::timestamp + v_digest_time) at time zone 'Asia/Kolkata';
    v_deadline := v_scheduled_today + interval '2 hours';

    if v_latest is null then
      v_missed := (v_deadline > v_digest_baseline and v_now >= v_deadline)
               or v_now > v_digest_baseline + interval '26 hours';
    else
      v_missed := v_latest < v_now - interval '26 hours'
               or (v_now >= v_deadline and v_latest < v_scheduled_today);
    end if;

    if v_missed then
      insert into public.notifications (kind, ref_id, body, sent, dedupe_key)
      values (
        'job_missed',
        'daily-digest',
        'Scheduled job has not run recently: Daily summary email',
        false,
        'job_missed:daily-digest:' || v_hour_key
      )
      on conflict (dedupe_key) where dedupe_key is not null do nothing;
      get diagnostics v_inserted = row_count;
      v_missed_alerts := v_missed_alerts + v_inserted;
      v_alerts_created := v_alerts_created + v_inserted;
    end if;
  end if;

  return jsonb_build_object(
    'ok', true,
    'synced', v_synced,
    'failed_alerts', v_failed_alerts,
    'missed_alerts', v_missed_alerts,
    'alerts_created', v_alerts_created
  );
end;
$$;

revoke all on function public.phase8_claim_job_alerts(timestamp with time zone) from public, anon, authenticated;
grant execute on function public.phase8_claim_job_alerts(timestamp with time zone) to service_role;

-- phase8_health_ping() -> boolean
create or replace function public.phase8_health_ping()
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform 1
    from public.settings s
   where s.id = 1;
  return true;
end;
$$;

revoke all on function public.phase8_health_ping() from public, anon, authenticated;
grant execute on function public.phase8_health_ping() to service_role;

-- phase8_heartbeat_cycle(p_now timestamptz) -> jsonb
create or replace function public.phase8_heartbeat_cycle(p_now timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_claim jsonb;
  v_health boolean := false;
begin
  v_claim := public.phase8_claim_job_alerts(coalesce(p_now, pg_catalog.now()));
  if v_claim is null or jsonb_typeof(v_claim) <> 'object' then
    v_claim := '{}'::jsonb;
  end if;

  v_health := coalesce(public.phase8_health_ping(), false);

  return jsonb_build_object(
    'ok', true,
    'synced', coalesce((v_claim ->> 'synced')::int, 0),
    'failed_alerts', coalesce((v_claim ->> 'failed_alerts')::int, 0),
    'missed_alerts', coalesce((v_claim ->> 'missed_alerts')::int, 0),
    'alerts_created', coalesce((v_claim ->> 'alerts_created')::int, 0),
    'health_ok', v_health
  );
end;
$$;

revoke all on function public.phase8_heartbeat_cycle(timestamp with time zone) from public, anon, authenticated;
grant execute on function public.phase8_heartbeat_cycle(timestamp with time zone) to service_role;

-- phase8_claim_notifications(p_limit int) -> table(id, kind, ref_id, body)
create or replace function public.phase8_claim_notifications(p_limit int)
returns table (
  id bigint,
  kind text,
  ref_id text,
  body text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limit int := least(greatest(coalesce(p_limit, 50), 1), 50);
begin
  update public.notifications n
     set delivery_status = 'pending',
         updated_at = pg_catalog.now()
   where n.delivery_status = 'sending'
     and coalesce(n.updated_at, n.created_at, '-infinity'::timestamptz)
         < pg_catalog.now() - interval '10 minutes';

  return query
  with claimed as (
    select n.id
      from public.notifications n
     where n.delivery_status = 'pending'
     order by n.id
     for update skip locked
     limit v_limit
  ),
  updated as (
    update public.notifications n
       set delivery_status = 'sending',
           updated_at = pg_catalog.now()
      from claimed c
     where n.id = c.id
    returning n.id, n.kind, n.ref_id, n.body
  )
  select u.id, u.kind, u.ref_id, u.body
    from updated u
   order by u.id;
end;
$$;

revoke all on function public.phase8_claim_notifications(integer) from public, anon, authenticated;
grant execute on function public.phase8_claim_notifications(integer) to service_role;

-- phase8_finish_notification(p_id bigint, p_status text, p_sent boolean) -> boolean
create or replace function public.phase8_finish_notification(
  p_id bigint,
  p_status text,
  p_sent boolean
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_id is null
     or p_status not in ('provider_accepted', 'not_configured', 'failed')
     or p_sent is null then
    raise exception 'invalid_payload' using errcode = '22023';
  end if;

  update public.notifications n
     set delivery_status = p_status,
         sent = p_sent,
         updated_at = pg_catalog.now()
   where n.id = p_id
     and n.delivery_status = 'sending';

  return found;
end;
$$;

revoke all on function public.phase8_finish_notification(bigint, text, boolean) from public, anon, authenticated;
grant execute on function public.phase8_finish_notification(bigint, text, boolean) to service_role;

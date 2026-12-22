-- ============================================================================
-- Phase 9 audit coverage verification snippets - migration 024 scope
-- (SEC-04)
--
-- NOT A MIGRATION. Test-project-only and synthetic-only. Run this file manually in Supabase
-- Dashboard -> SQL Editor AFTER migrations 001-024 are applied (017-023 in
-- particular). Never add it to the paste order.
--
-- Everything runs inside one BEGIN ... ROLLBACK transaction; the final
-- ROLLBACK discards the transaction so the run leaves no synthetic rows
-- behind. All fixture values are synthetic (fake phones +9190000000xx, fixed
-- synthetic UUIDs 00000000-0000-4000-8000-0000000009xx, explicit synthetic
-- bigint ids 900841..900846 and 9000901..9000904, synthetic labels). Every
-- fixture insert/update/delete and assertion runs inside DO blocks (dynamic
-- EXECUTE for fixture writes) so the file contains no bare DDL/DML lines
-- outside DO blocks and stays rollback-only.
--
-- Coverage: 024 trigger functions are SECURITY DEFINER plpgsql with pinned
-- empty search_path, execute revoked from public/anon/authenticated, AFTER
-- INSERT triggers on public.wallet_entries (all rows) and public.job_runs
-- (WHEN weekly-export), no new cron.job rows and no provider cost/margin
-- columns; synthetic wallet entries for topup, usage, adjustment and refund
-- each create exactly one wallet_entry audit row with the exact allowlist and
-- presence booleans and no reference/note/idempotency/PII values; the ledger
-- sum is unchanged; synthetic weekly-export job_runs (manual and weekly
-- details, ok true and failed ok=false) each create exactly one backup_export
-- audit row with only job/ok/trigger/storage_copy/email_copy/copies_kept
-- while unknown/PII/export-payload-like detail keys are stripped; a
-- non-export job (ticket-sla) creates no backup_export audit row; audit_log
-- stays append-only with the 006 read policy unchanged; zero synthetic rows
-- are left after rollback.
--
-- Expected output: PASS notices for every proof and a final rollback with no
-- synthetic rows left behind.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Catalog checks: 024 function security/revokes, trigger timing/WHEN,
--    no new cron.job rows and no provider cost/margin columns.
-- Expected output: PASS notices for both SECURITY DEFINER trigger functions
-- with pinned empty search_path, execution revoked from public/anon/
-- authenticated, schema-qualified audit inserts, both triggers enabled with
-- exact timing/WHEN clauses, zero 024 cron.job rows and zero provider
-- cost/margin columns.
-- ----------------------------------------------------------------------------
do $$
declare
  v_sig text;
  v_count int;
  v_def text;
  v_tgdef text;
begin
  foreach v_sig in array array[
    'public.phase9_audit_wallet_entry()',
    'public.phase9_audit_backup_export()'
  ] loop
    select count(*)::int into v_count
      from pg_catalog.pg_proc p
     where p.oid = pg_catalog.to_regprocedure(v_sig)
       and p.prosecdef = true
       and p.prolang = (
         select l.oid from pg_catalog.pg_language l where l.lanname = 'plpgsql'
       )
       and exists (
         select 1
           from unnest(coalesce(p.proconfig, '{}'::text[])) as cfg(x)
          where cfg.x ilike 'search_path=%'
            and replace(split_part(cfg.x, '=', 2), '"', '') = ''
       );
    if v_count = 1 then
      raise notice 'PASS: % is SECURITY DEFINER plpgsql with pinned empty search_path', v_sig;
    else
      raise exception 'FAIL: % definition/security wrong (%)', v_sig, v_count;
    end if;

    if not has_function_privilege('anon', v_sig, 'execute')
       and not has_function_privilege('authenticated', v_sig, 'execute') then
      raise notice 'PASS: % execute revoked from anon and authenticated', v_sig;
    else
      raise exception 'FAIL: % execute still granted to anon or authenticated', v_sig;
    end if;

    select count(*)::int into v_count
      from pg_catalog.pg_proc p
     where p.oid = pg_catalog.to_regprocedure(v_sig)
       and not exists (
         select 1
           from pg_catalog.aclexplode(
             coalesce(p.proacl, pg_catalog.acldefault('f', p.proowner))
           ) as a
          where a.grantee = 0
       );
    if v_count = 1 then
      raise notice 'PASS: % execute revoked from public', v_sig;
    else
      raise exception 'FAIL: % still grants execute to public', v_sig;
    end if;

    select pg_catalog.pg_get_functiondef(v_sig::regprocedure) into v_def;
    if v_def ilike '%insert into public.audit_log%' then
      raise notice 'PASS: % writes schema-qualified public.audit_log', v_sig;
    else
      raise exception 'FAIL: % does not write public.audit_log', v_sig;
    end if;
  end loop;

  select pg_catalog.pg_get_functiondef(
    'public.phase9_audit_backup_export()'::regprocedure
  ) into v_def;
  if v_def ilike '%public.phase8_safe_job_detail(new.detail)%' then
    raise notice 'PASS: phase9_audit_backup_export filters detail through schema-qualified public.phase8_safe_job_detail';
  else
    raise exception 'FAIL: phase9_audit_backup_export does not call public.phase8_safe_job_detail';
  end if;

  select count(*)::int into v_count
    from pg_catalog.pg_trigger t
    join pg_catalog.pg_class c on c.oid = t.tgrelid
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    join pg_catalog.pg_proc p on p.oid = t.tgfoid
   where n.nspname = 'public'
     and c.relname = 'wallet_entries'
     and t.tgname = 'phase9_wallet_entry_audit'
     and p.proname = 'phase9_audit_wallet_entry'
     and t.tgenabled = 'O'
     and t.tgtype = 5;
  if v_count = 1 then
    raise notice 'PASS: phase9_wallet_entry_audit is enabled AFTER INSERT FOR EACH ROW on public.wallet_entries';
  else
    raise exception 'FAIL: phase9_wallet_entry_audit trigger definition wrong (%)', v_count;
  end if;

  select pg_catalog.pg_get_triggerdef(t.oid) into v_tgdef
    from pg_catalog.pg_trigger t
    join pg_catalog.pg_class c on c.oid = t.tgrelid
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public'
     and c.relname = 'wallet_entries'
     and t.tgname = 'phase9_wallet_entry_audit';
  if v_tgdef ilike '%AFTER INSERT ON public.wallet_entries%'
     and v_tgdef ilike '%FOR EACH ROW%'
     and v_tgdef ilike '%EXECUTE FUNCTION public.phase9_audit_wallet_entry()%' then
    raise notice 'PASS: phase9_wallet_entry_audit trigger SQL timing and function are exact';
  else
    raise exception 'FAIL: phase9_wallet_entry_audit trigger SQL wrong (%)', v_tgdef;
  end if;

  select count(*)::int into v_count
    from pg_catalog.pg_trigger t
    join pg_catalog.pg_class c on c.oid = t.tgrelid
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    join pg_catalog.pg_proc p on p.oid = t.tgfoid
   where n.nspname = 'public'
     and c.relname = 'job_runs'
     and t.tgname = 'phase9_backup_export_audit'
     and p.proname = 'phase9_audit_backup_export'
     and t.tgenabled = 'O'
     and t.tgtype = 5
     and t.tgqual is not null;
  if v_count = 1 then
    raise notice 'PASS: phase9_backup_export_audit is enabled AFTER INSERT FOR EACH ROW with a WHEN condition on public.job_runs';
  else
    raise exception 'FAIL: phase9_backup_export_audit trigger definition wrong (%)', v_count;
  end if;

  select pg_catalog.pg_get_triggerdef(t.oid) into v_tgdef
    from pg_catalog.pg_trigger t
    join pg_catalog.pg_class c on c.oid = t.tgrelid
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public'
     and c.relname = 'job_runs'
     and t.tgname = 'phase9_backup_export_audit';
  if v_tgdef ilike '%AFTER INSERT ON public.job_runs%'
     and v_tgdef ilike '%FOR EACH ROW%'
     and v_tgdef ilike '%WHEN%'
     and v_tgdef ilike '%weekly-export%'
     and v_tgdef ilike '%EXECUTE FUNCTION public.phase9_audit_backup_export()%' then
    raise notice 'PASS: phase9_backup_export_audit trigger SQL timing, WHEN weekly-export and function are exact';
  else
    raise exception 'FAIL: phase9_backup_export_audit trigger SQL wrong (%)', v_tgdef;
  end if;

  if pg_catalog.to_regclass('cron.job') is null then
    raise notice 'PASS: no 024 pg_cron job rows (cron.job unavailable)';
  else
    execute $q$select count(*) from cron.job
       where command ilike '%phase9_audit_wallet_entry%'
          or command ilike '%phase9_audit_backup_export%'
          or command ilike '%024_phase9_audit_hardening%'$q$ into v_count;
    if v_count = 0 then
      raise notice 'PASS: no cron.job rows reference 024 audit triggers';
    else
      raise exception 'FAIL: unexpected 024 cron.job rows (%)', v_count;
    end if;
  end if;

  select count(*)::int into v_count
    from information_schema.columns
   where table_schema = 'public'
     and table_name in ('wallet_entries', 'job_runs', 'audit_log')
     and (
       column_name ilike '%provider%'
       or column_name ilike '%margin%'
       or column_name ilike '%cost%'
     );
  if v_count = 0 then
    raise notice 'PASS: no provider cost or margin columns exist on wallet_entries, job_runs or audit_log';
  else
    raise exception 'FAIL: provider cost or margin column found (%)', v_count;
  end if;

  select count(*)::int into v_count
    from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public'
     and c.relname in ('audit_log', 'wallet_entries', 'job_runs');
  if v_count = 3 then
    raise notice 'PASS: 024 relies on existing audit_log, wallet_entries and job_runs tables only';
  else
    raise exception 'FAIL: expected existing audit tables missing (%)', v_count;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 2. Wallet entry audit trigger coverage for all kinds.
-- Expected output: PASS notices for each synthetic wallet entry kind
-- (topup, usage, adjustment, refund), exact allowlisted audit payloads with
-- presence booleans, no reference/note/idempotency/phone/transcript/caller
-- values, and unchanged ledger sum.
-- ----------------------------------------------------------------------------
do $$
declare
  v_before numeric;
  v_after numeric;
  v_id bigint;
  v_wallet public.wallet_entries%rowtype;
  v_audit public.audit_log%rowtype;
  v_keys text[];
  v_count int;
begin
  execute $q$delete from public.audit_log
    where entity = 'wallet_entry'
      and entity_id in ('900841', '900842', '900843', '900844', '900845', '900846')$q$;
  execute $q$delete from public.wallet_entries
    where id in (900841, 900842, 900843, 900844, 900845, 900846)$q$;
  execute $q$delete from public.calls
    where id = '00000000-0000-4000-8000-000000000901'$q$;
  execute $q$insert into public.calls (id, interaction_id, direction, purpose)
    values (
      '00000000-0000-4000-8000-000000000901',
      'phase9-synthetic-call-901',
      'inbound',
      'inbound'
    )$q$;

  select coalesce(sum(amount), 0) into v_before from public.wallet_entries;

  execute $q$insert into public.wallet_entries
    (id, kind, amount, gst_amount, reference, note, call_id, created_by, idempotency_key)
    values
      (900841, 'topup', 500.00, 90.00, 'PHASE9-AUDIT-SYNTHETIC', 'Synthetic Phase 9 audit', null, null, 'phase9-synthetic-key-0001'),
      (900842, 'usage', -25.00, 0, null, null, '00000000-0000-4000-8000-000000000901', null, null),
      (900843, 'adjustment', 10.00, 0, null, 'Synthetic Phase 9 audit', null, null, null),
      (900844, 'refund', -5.00, 0, 'PHASE9-AUDIT-SYNTHETIC', null, null, null, null),
      (900845, 'usage', -1.50, 0, null, null, null, null, null),
      (900846, 'adjustment', 0.00, 0, null, null, null, null, null)$q$;

  select coalesce(sum(amount), 0) into v_after from public.wallet_entries;
  if v_after = v_before + 478.50 then
    raise notice 'PASS: wallet audit trigger leaves ledger sum unchanged (+478.50)';
  else
    raise exception 'FAIL: wallet ledger sum changed unexpectedly (before %, after %)', v_before, v_after;
  end if;

  select count(distinct kind)::int into v_count
    from public.wallet_entries
   where id in (900841, 900842, 900843, 900844, 900845, 900846);
  if v_count = 4 then
    raise notice 'PASS: wallet trigger covered topup, usage, adjustment and refund entries';
  else
    raise exception 'FAIL: wallet trigger kind coverage wrong (%)', v_count;
  end if;

  foreach v_id in array array[900841, 900842, 900843, 900844, 900845, 900846] loop
    select * into v_wallet
      from public.wallet_entries w
     where w.id = v_id;
    if not found then
      raise exception 'FAIL: synthetic wallet entry % missing', v_id;
    end if;

    select count(*)::int into v_count
      from public.audit_log a
     where a.action = 'wallet_entry'
       and a.entity = 'wallet_entry'
       and a.entity_id = v_id::text;
    if v_count <> 1 then
      raise exception 'FAIL: wallet_entry audit row count for % is %', v_id, v_count;
    end if;

    select * into v_audit
      from public.audit_log a
     where a.action = 'wallet_entry'
       and a.entity = 'wallet_entry'
       and a.entity_id = v_id::text
     limit 1;

    select array_agg(k order by k) into v_keys
      from jsonb_object_keys(v_audit.after) as k;

    if v_audit.user_id is not distinct from v_wallet.created_by
       and v_audit.before is null
       and v_audit.after is not null
       and v_keys = array[
         'amount', 'call_id_present', 'gst_amount', 'has_note',
         'idempotency_key_present', 'kind', 'reference_present'
       ]
       and (v_audit.after ->> 'kind') = v_wallet.kind
       and (v_audit.after ->> 'amount')::numeric = v_wallet.amount
       and (v_audit.after ->> 'gst_amount')::numeric = coalesce(v_wallet.gst_amount, 0)
       and (v_audit.after ->> 'call_id_present')::boolean = (v_wallet.call_id is not null)
       and (v_audit.after ->> 'reference_present')::boolean = (v_wallet.reference is not null)
       and (v_audit.after ->> 'has_note')::boolean = (v_wallet.note is not null)
       and (v_audit.after ->> 'idempotency_key_present')::boolean =
           (v_wallet.idempotency_key is not null)
       and not (v_audit.after ? 'reference')
       and not (v_audit.after ? 'note')
       and not (v_audit.after ? 'idempotency_key')
    then
      raise notice 'PASS: wallet_entry audit row % has exact allowlist and presence booleans', v_id;
    else
      raise exception 'FAIL: wallet_entry audit row % payload wrong (%)', v_id, v_audit;
    end if;
  end loop;

  select count(*)::int into v_count
    from public.audit_log a
   where a.action = 'wallet_entry'
     and a.entity_id in ('900841', '900842', '900843', '900844', '900845', '900846')
     and (
       coalesce(a.before::text, '') ilike '%PHASE9-AUDIT-SYNTHETIC%'
       or coalesce(a.after::text, '') ilike '%PHASE9-AUDIT-SYNTHETIC%'
       or coalesce(a.before::text, '') ilike '%Synthetic Phase 9 audit%'
       or coalesce(a.after::text, '') ilike '%Synthetic Phase 9 audit%'
       or coalesce(a.after::text, '') ilike '%phase9-synthetic-key-0001%'
       or coalesce(a.before::text, '') ilike '%+9190000000%'
       or coalesce(a.after::text, '') ilike '%+9190000000%'
       or coalesce(a.after::text, '') ilike '%transcript%'
       or coalesce(a.after::text, '') ilike '%Synthetic Caller%'
     );
  if v_count = 0 then
    raise notice 'PASS: wallet_entry audit rows contain no reference, note, idempotency key, phone, transcript or caller name';
  else
    raise exception 'FAIL: wallet_entry audit rows contain sensitive values (%)', v_count;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 3. Backup export audit trigger coverage for weekly-export runs.
-- Expected output: PASS notices for manual and weekly trigger details, exact
-- allowlisted after keys, stripped transcript/contact_phone/export_payload
-- keys, honest ok=false failed run, and no audit row for non-export job
-- ticket-sla.
-- ----------------------------------------------------------------------------
do $$
declare
  v_id bigint;
  v_run public.job_runs%rowtype;
  v_audit public.audit_log%rowtype;
  v_keys text[];
  v_count int;
begin
  execute $q$delete from public.audit_log
    where entity = 'job_run'
      and entity_id in ('9000901', '9000902', '9000903', '9000904')$q$;
  execute $q$delete from public.job_runs
    where id in (9000901, 9000902, 9000903, 9000904)$q$;

  execute $q$insert into public.job_runs (id, job, started_at, ok, detail) values
    (9000901, 'weekly-export', now(), true, '{"trigger":"manual","storage_copy":"created","email_copy":"accepted","copies_kept":4,"transcript":"Synthetic Phase 9 transcript","contact_phone":"+919000000001","export_payload":{"synthetic":true,"marker":"PHASE9-EXPORT-SYNTHETIC"}}'::jsonb),
    (9000902, 'weekly-export', now(), true, '{"trigger":"weekly","storage_copy":"created","email_copy":"not_configured","copies_kept":2,"transcript":"Synthetic Phase 9 transcript weekly","contact_phone":"+919000000002","export_payload":{"synthetic":true}}'::jsonb),
    (9000903, 'weekly-export', now(), false, '{"trigger":"manual","storage_copy":"failed","email_copy":"failed","copies_kept":0,"transcript":"Synthetic Phase 9 transcript failed","contact_phone":"+919000000001","export_payload":{"synthetic":true}}'::jsonb),
    (9000904, 'ticket-sla', now(), true, '{"trigger":"manual","copies_kept":4,"transcript":"Synthetic Phase 9 transcript non export","contact_phone":"+919000000001"}'::jsonb)$q$;

  foreach v_id in array array[9000901, 9000902, 9000903] loop
    select * into v_run
      from public.job_runs r
     where r.id = v_id;
    if not found then
      raise exception 'FAIL: synthetic job_runs row % missing', v_id;
    end if;

    select count(*)::int into v_count
      from public.audit_log a
     where a.action = 'backup_export'
       and a.entity = 'job_run'
       and a.entity_id = v_id::text;
    if v_count <> 1 then
      raise exception 'FAIL: backup_export audit row count for % is %', v_id, v_count;
    end if;

    select * into v_audit
      from public.audit_log a
     where a.action = 'backup_export'
       and a.entity = 'job_run'
       and a.entity_id = v_id::text
     limit 1;

    select array_agg(k order by k) into v_keys
      from jsonb_object_keys(v_audit.after) as k;

    if v_audit.user_id is null
       and v_audit.before is null
       and v_audit.after is not null
       and v_keys = array[
         'copies_kept', 'email_copy', 'job', 'ok', 'storage_copy', 'trigger'
       ]
       and (v_audit.after ->> 'job') = 'weekly-export'
       and (v_audit.after ->> 'ok')::boolean = v_run.ok
       and (v_audit.after ->> 'trigger') = (v_run.detail ->> 'trigger')
       and (v_audit.after ->> 'storage_copy') = (v_run.detail ->> 'storage_copy')
       and (v_audit.after ->> 'email_copy') = (v_run.detail ->> 'email_copy')
       and (v_audit.after ->> 'copies_kept')::numeric = (v_run.detail ->> 'copies_kept')::numeric
       and not (v_audit.after ? 'transcript')
       and not (v_audit.after ? 'contact_phone')
       and not (v_audit.after ? 'export_payload')
    then
      raise notice 'PASS: backup_export audit row % has exact allowlist for trigger % ok %', v_id, v_run.detail ->> 'trigger', v_run.ok;
    else
      raise exception 'FAIL: backup_export audit row % wrong (%)', v_id, v_audit;
    end if;
  end loop;

  if (
    select (a.after ->> 'ok')::boolean
      from public.audit_log a
     where a.action = 'backup_export'
       and a.entity = 'job_run'
       and a.entity_id = '9000903'
     limit 1
  ) is false then
    raise notice 'PASS: failed weekly-export run records ok=false honestly';
  else
    raise exception 'FAIL: failed weekly-export run audit did not record ok=false';
  end if;

  select count(*)::int into v_count
    from public.audit_log a
   where a.action = 'backup_export'
     and a.entity_id in ('9000901', '9000902', '9000903')
     and (
       a.after ? 'transcript'
       or a.after ? 'contact_phone'
       or a.after ? 'export_payload'
       or coalesce(a.after::text, '') ilike '%Synthetic Phase 9 transcript%'
       or coalesce(a.after::text, '') ilike '%+9190000000%'
       or coalesce(a.after::text, '') ilike '%PHASE9-EXPORT-SYNTHETIC%'
       or coalesce(a.after::text, '') ilike '%Synthetic%'
     );
  if v_count = 0 then
    raise notice 'PASS: backup_export audit rows strip transcript, contact_phone, export_payload and synthetic PII values';
  else
    raise exception 'FAIL: backup_export audit rows contain non-allowlisted values (%)', v_count;
  end if;

  select count(*)::int into v_count
    from public.job_runs r
   where r.id = 9000904
     and r.job = 'ticket-sla';
  if v_count = 1 then
    raise notice 'PASS: synthetic non-export job ticket-sla row exists';
  else
    raise exception 'FAIL: synthetic non-export job ticket-sla row missing';
  end if;

  select count(*)::int into v_count
    from public.audit_log a
   where a.action = 'backup_export'
     and a.entity = 'job_run'
     and a.entity_id = '9000904';
  if v_count = 0 then
    raise notice 'PASS: non-export job ticket-sla creates no backup_export audit row';
  else
    raise exception 'FAIL: non-export job ticket-sla created % backup_export rows', v_count;
  end if;

  select count(*)::int into v_count
    from public.audit_log a
   where a.action = 'backup_export'
     and a.entity_id in ('9000901', '9000902', '9000903', '9000904');
  if v_count = 3 then
    raise notice 'PASS: exactly three backup_export audit rows exist for synthetic weekly-export runs only';
  else
    raise exception 'FAIL: backup_export audit row total wrong (%)', v_count;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 4. audit_log remains append-only with unchanged 006 grants/RLS/policy.
-- Expected output: PASS notices for authenticated SELECT-only, anon denied,
-- RLS enabled, no write policies and audit_log_select_managers unchanged.
-- ----------------------------------------------------------------------------
do $$
declare
  v_count int;
begin
  if has_table_privilege('authenticated', 'public.audit_log', 'SELECT')
     and not has_table_privilege('authenticated', 'public.audit_log', 'INSERT')
     and not has_table_privilege('authenticated', 'public.audit_log', 'UPDATE')
     and not has_table_privilege('authenticated', 'public.audit_log', 'DELETE') then
    raise notice 'PASS: authenticated audit_log grant remains SELECT only (append-by-system)';
  else
    raise exception 'FAIL: authenticated audit_log grants changed';
  end if;

  if not has_table_privilege('anon', 'public.audit_log', 'SELECT')
     and not has_table_privilege('anon', 'public.audit_log', 'INSERT')
     and not has_table_privilege('anon', 'public.audit_log', 'UPDATE')
     and not has_table_privilege('anon', 'public.audit_log', 'DELETE') then
    raise notice 'PASS: anon holds no audit_log privileges';
  else
    raise exception 'FAIL: anon holds audit_log privileges';
  end if;

  select count(*)::int into v_count
    from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public'
     and c.relname = 'audit_log'
     and c.relrowsecurity = true;
  if v_count = 1 then
    raise notice 'PASS: audit_log RLS remains enabled';
  else
    raise exception 'FAIL: audit_log RLS disabled';
  end if;

  select count(*)::int into v_count
    from pg_catalog.pg_policies p
   where p.schemaname = 'public'
     and p.tablename = 'audit_log'
     and p.cmd <> 'SELECT';
  if v_count = 0 then
    raise notice 'PASS: audit_log has no INSERT/UPDATE/DELETE RLS policies';
  else
    raise exception 'FAIL: audit_log has write policy rows (%)', v_count;
  end if;

  select count(*)::int into v_count
    from pg_catalog.pg_policies p
   where p.schemaname = 'public'
     and p.tablename = 'audit_log'
     and p.policyname = 'audit_log_select_managers'
     and p.cmd = 'SELECT';
  if v_count = 1 then
    raise notice 'PASS: existing 006 audit_log_select_managers read policy unchanged';
  else
    raise exception 'FAIL: audit_log_select_managers policy missing or changed';
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 5. Final invariants and rollback declaration.
-- Expected output: PASS notices confirming synthetic fixtures/audit rows
-- existed inside the single transaction and the final ROLLBACK leaves no
-- synthetic rows behind.
-- ----------------------------------------------------------------------------
do $$
declare
  v_count int;
begin
  select count(*)::int into v_count
    from public.wallet_entries
   where id in (900841, 900842, 900843, 900844, 900845, 900846);
  if v_count = 6 then
    raise notice 'PASS: synthetic wallet fixtures existed inside the verification transaction';
  else
    raise exception 'FAIL: synthetic wallet fixtures missing (%)', v_count;
  end if;

  select count(*)::int into v_count
    from public.job_runs
   where id in (9000901, 9000902, 9000903, 9000904);
  if v_count = 4 then
    raise notice 'PASS: synthetic job_runs fixtures existed inside the verification transaction';
  else
    raise exception 'FAIL: synthetic job_runs fixtures missing (%)', v_count;
  end if;

  select count(*)::int into v_count
    from public.audit_log a
   where (
       a.action = 'wallet_entry'
       and a.entity = 'wallet_entry'
       and a.entity_id in ('900841', '900842', '900843', '900844', '900845', '900846')
     )
     or (
       a.action = 'backup_export'
       and a.entity = 'job_run'
       and a.entity_id in ('9000901', '9000902', '9000903')
     );
  if v_count = 9 then
    raise notice 'PASS: exactly nine synthetic audit rows existed inside the verification transaction';
  else
    raise exception 'FAIL: synthetic audit row count wrong (%)', v_count;
  end if;

  raise notice 'PASS: all Phase 9 audit verification writes stayed inside the single transaction; the final ROLLBACK leaves no synthetic rows behind';
end
$$;

rollback;

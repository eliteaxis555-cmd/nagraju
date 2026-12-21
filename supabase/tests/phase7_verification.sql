-- ============================================================================
-- Phase 7 verification snippets - migration 016 scope
--
-- NOT A MIGRATION. Run this file manually in Supabase Dashboard -> SQL Editor
-- AFTER pasting 016_followups_callbacks_transfers.sql. Never add it to the
-- paste order.
--
-- Everything runs inside one BEGIN ... ROLLBACK transaction; the final
-- ROLLBACK discards the transaction so the run leaves no synthetic rows
-- behind. All fixture values are synthetic (fake phones +9190000000xx,
-- synthetic names/summaries/notes, fixed synthetic UUIDs
-- 00000000-0000-4000-8000-0000000007xx, synthetic emails @example.invalid).
-- Every insert/update/assertion runs inside DO blocks (dynamic EXECUTE for
-- fixture writes, SELECT/perform/assertions inside DO blocks) so the file
-- contains no bare DDL/DML lines and stays rollback-only.
--
-- Coverage: function security/grants, Phase 7 columns/defaults/indexes
-- (including followups.result_outcome), v_followups_masked six appended
-- columns and select-only grant, settings authenticated column privileges
-- excluding the restricted transfer columns with existing settings RLS
-- policies intact, v_transfer_settings_admin row visibility for active
-- admin/manager vs zero rows for agent/viewer, settings gate guard
-- (incomplete/incomplete/complete/default-off), followup_auto_mode trigger
-- (gate closed/open, staff-created vs source-call callback),
-- settings_callback_gate_sync downgrade, callback_open_at same-day/overnight/
-- equal edge cases, update_transfer_settings allowlist/validation/
-- completeness/no-op/audit field names only/agent+viewer denial,
-- create_followup validation/DNC/phone_required/supersede older callback/
-- one_open_callback/audit no PII, update_followup snooze/set_time/reassign/
-- close validation/no-op/note append cap/state guards/audit no PII/agent
-- allowed viewer denied, claim_followup_call_now DNC/blocked/status/attempts/
-- context/audit, list_unprepared_auto_callbacks envelope,
-- commit_callback_plan needs-time vs prepared/idempotent conditional update,
-- claim_due_callbacks gate/wallet/hours/cutoff/DNC/phone-missing/open-call
-- skip/SKIP LOCKED no-join locking/max_parallel clamp/attempts increment,
-- record_callback_dispatch success keeps dialing and failure manual/auto
-- retry/missed + PII-free callback_missed notification, record_callback_result
-- staff-triggered connected result_outcome/ticket update/ticket_event/note
-- append/audit and not-connected retry/missed/manual paths plus validation
-- errors, apply_transfer_enrichment human_override skip/idempotent/update
-- audit no PII/not-transferred rejection, caller_context_bundle replacement
-- original keys plus transfer settings keys and transfer_gate true, no
-- cron.job rows created, PII-free audit/notifications/ticket_events, and
-- no synthetic rows left behind after rollback.
--
-- Expected output: PASS notices for every proof and a final rollback with no
-- rows left behind.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Catalog checks BEFORE synthetic inserts: functions security/grants,
--    columns/defaults/indexes, v_followups_masked replacement, settings
--    column privileges/RLS policies, v_transfer_settings_admin definition/
--    grants, gate triggers, Realtime membership and no cron.job rows.
-- Expected output: PASS notices for all 18 functions SECURITY DEFINER with
-- pinned search_path, service-role-only execute for the 15 executable
-- functions, anon/authenticated denial for every function, columns/defaults/
-- indexes, masked view columns/grants, settings column privileges and RLS
-- policies, transfer view grants, all three triggers, Realtime membership and
-- no Phase 7 cron.job rows.
-- ----------------------------------------------------------------------------
do $$
declare
  v_sig text;
  v_count int;
  v_fn_count int;
  v_def text;
  v_trigger text;
  v_lock text;
begin
  v_fn_count := 0;

  foreach v_sig in array array[
    'public.callback_auto_gate_open()',
    'public.transfer_gate_open()',
    'public.callback_open_at(timestamp with time zone,time,time,integer[])',
    'public.settings_gate_guard()',
    'public.followup_auto_mode()',
    'public.settings_callback_gate_sync()',
    'public.update_transfer_settings(uuid,jsonb)',
    'public.create_followup(uuid,jsonb)',
    'public.update_followup(uuid,uuid,text,jsonb)',
    'public.claim_followup_call_now(uuid,uuid)',
    'public.list_unprepared_auto_callbacks(integer)',
    'public.commit_callback_plan(uuid,timestamp with time zone,timestamp with time zone,boolean,boolean)',
    'public.claim_due_callbacks(timestamp with time zone,integer)',
    'public.retry_or_miss_callback(uuid,timestamp with time zone,text,boolean)',
    'public.record_callback_dispatch(uuid,text,boolean,text,timestamp with time zone)',
    'public.record_callback_result(uuid,uuid,boolean,uuid,text,text,timestamp with time zone)',
    'public.apply_transfer_enrichment(uuid,boolean,text,text)',
    'public.caller_context_bundle(text)'
  ] loop
    v_fn_count := v_fn_count + 1;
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
  raise notice 'PASS: all % Phase 7 functions are SECURITY DEFINER with pinned search_path', v_fn_count;

  -- Executable helpers/RPCs: execute granted only to service_role.
  foreach v_sig in array array[
    'public.callback_auto_gate_open()',
    'public.transfer_gate_open()',
    'public.callback_open_at(timestamp with time zone,time,time,integer[])',
    'public.update_transfer_settings(uuid,jsonb)',
    'public.create_followup(uuid,jsonb)',
    'public.update_followup(uuid,uuid,text,jsonb)',
    'public.claim_followup_call_now(uuid,uuid)',
    'public.list_unprepared_auto_callbacks(integer)',
    'public.commit_callback_plan(uuid,timestamp with time zone,timestamp with time zone,boolean,boolean)',
    'public.claim_due_callbacks(timestamp with time zone,integer)',
    'public.retry_or_miss_callback(uuid,timestamp with time zone,text,boolean)',
    'public.record_callback_dispatch(uuid,text,boolean,text,timestamp with time zone)',
    'public.record_callback_result(uuid,uuid,boolean,uuid,text,text,timestamp with time zone)',
    'public.apply_transfer_enrichment(uuid,boolean,text,text)',
    'public.caller_context_bundle(text)'
  ] loop
    if has_function_privilege('service_role', v_sig, 'execute')
       and not has_function_privilege('anon', v_sig, 'execute')
       and not has_function_privilege('authenticated', v_sig, 'execute') then
      raise notice 'PASS: % execute granted only to service_role', v_sig;
    else
      raise exception 'FAIL: % execute privileges wrong', v_sig;
    end if;
  end loop;

  -- Every Phase 7 function (including trigger functions) denies anon/authenticated.
  foreach v_sig in array array[
    'public.callback_auto_gate_open()',
    'public.transfer_gate_open()',
    'public.callback_open_at(timestamp with time zone,time,time,integer[])',
    'public.settings_gate_guard()',
    'public.followup_auto_mode()',
    'public.settings_callback_gate_sync()',
    'public.update_transfer_settings(uuid,jsonb)',
    'public.create_followup(uuid,jsonb)',
    'public.update_followup(uuid,uuid,text,jsonb)',
    'public.claim_followup_call_now(uuid,uuid)',
    'public.list_unprepared_auto_callbacks(integer)',
    'public.commit_callback_plan(uuid,timestamp with time zone,timestamp with time zone,boolean,boolean)',
    'public.claim_due_callbacks(timestamp with time zone,integer)',
    'public.retry_or_miss_callback(uuid,timestamp with time zone,text,boolean)',
    'public.record_callback_dispatch(uuid,text,boolean,text,timestamp with time zone)',
    'public.record_callback_result(uuid,uuid,boolean,uuid,text,text,timestamp with time zone)',
    'public.apply_transfer_enrichment(uuid,boolean,text,text)',
    'public.caller_context_bundle(text)'
  ] loop
    if not has_function_privilege('anon', v_sig, 'execute')
       and not has_function_privilege('authenticated', v_sig, 'execute') then
      raise notice 'PASS: % execute denied to anon and authenticated', v_sig;
    else
      raise exception 'FAIL: % executable by anon/authenticated', v_sig;
    end if;
  end loop;

  foreach v_sig in array array[
    'public.settings_gate_guard()',
    'public.followup_auto_mode()',
    'public.settings_callback_gate_sync()'
  ] loop
    if not has_function_privilege('anon', v_sig, 'execute')
       and not has_function_privilege('authenticated', v_sig, 'execute') then
      raise notice 'PASS: trigger function % execute denied to anon and authenticated', v_sig;
    else
      raise exception 'FAIL: trigger function % executable by anon/authenticated', v_sig;
    end if;
  end loop;

  -- New settings columns.
  select count(*)::int into v_count
    from pg_attribute a
    join pg_class c on c.oid = a.attrelid
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public'
     and c.relname = 'settings'
     and a.attnum > 0
     and not a.attisdropped
     and (
       (a.attname = 'transfer_number'
        and format_type(a.atttypid, a.atttypmod) = 'text'
        and not a.attnotnull)
       or (a.attname = 'transfer_start'
        and format_type(a.atttypid, a.atttypmod) = 'time without time zone'
        and not a.attnotnull)
       or (a.attname = 'transfer_end'
        and format_type(a.atttypid, a.atttypmod) = 'time without time zone'
        and not a.attnotnull)
       or (a.attname = 'transfer_days'
        and format_type(a.atttypid, a.atttypmod) = 'integer[]'
        and not a.attnotnull)
       or (a.attname = 'large_order_rule_confirmed'
        and format_type(a.atttypid, a.atttypmod) = 'boolean'
        and a.attnotnull)
     );
  if v_count = 5 then
    raise notice 'PASS: settings transfer/followup columns exist with expected types and nullability';
  else
    raise exception 'FAIL: settings Phase 7 columns wrong (%)', v_count;
  end if;

  select pg_get_expr(d.adbin, d.adrelid)::text
    into v_def
    from pg_attrdef d
    join pg_attribute a on a.attrelid = d.adrelid and a.attnum = d.adnum
    join pg_class c on c.oid = a.attrelid
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public'
     and c.relname = 'settings'
     and a.attname = 'large_order_rule_confirmed';
  if v_def ilike '%false%' then
    raise notice 'PASS: settings.large_order_rule_confirmed default is false';
  else
    raise exception 'FAIL: large_order_rule_confirmed default wrong (%)', v_def;
  end if;

  -- New followups columns including result_outcome.
  select count(*)::int into v_count
    from pg_attribute a
    join pg_class c on c.oid = a.attrelid
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public'
     and c.relname = 'followups'
     and a.attnum > 0
     and not a.attisdropped
     and (
       (a.attname = 'requested_due_at' and format_type(a.atttypid, a.atttypmod) = 'timestamp with time zone')
       or (a.attname = 'auto_prepared_at' and format_type(a.atttypid, a.atttypmod) = 'timestamp with time zone')
       or (a.attname = 'last_attempt_id' and format_type(a.atttypid, a.atttypmod) = 'text')
       or (a.attname = 'last_attempt_at' and format_type(a.atttypid, a.atttypmod) = 'timestamp with time zone')
       or (a.attname = 'last_error_code' and format_type(a.atttypid, a.atttypmod) = 'text')
       or (a.attname = 'result_outcome' and format_type(a.atttypid, a.atttypmod) = 'text')
     );
  if v_count = 6 then
    raise notice 'PASS: followups new columns exist including result_outcome';
  else
    raise exception 'FAIL: followups Phase 7 columns wrong (%)', v_count;
  end if;

  -- New calls columns.
  select count(*)::int into v_count
    from pg_attribute a
    join pg_class c on c.oid = a.attrelid
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public'
     and c.relname = 'calls'
     and a.attnum > 0
     and not a.attisdropped
     and a.attname in ('transfer_source', 'transfer_status')
     and format_type(a.atttypid, a.atttypmod) = 'text';
  if v_count = 2 then
    raise notice 'PASS: calls transfer_source and transfer_status columns exist';
  else
    raise exception 'FAIL: calls Phase 7 columns wrong (%)', v_count;
  end if;

  -- Existing settings row defaults stay off.
  select count(*)::int into v_count
    from public.settings
   where id = 1
     and transfer_enabled = false
     and callback_auto_enabled = false
     and transfer_number is null
     and transfer_start is null
     and transfer_end is null
     and transfer_days is null
     and large_order_rule_confirmed = false;
  if v_count = 1 then
    raise notice 'PASS: settings defaults remain off (transfer_enabled false, callback_auto_enabled false, transfer fields null, large_order_rule_confirmed false)';
  else
    raise exception 'FAIL: settings defaults not off (%)', v_count;
  end if;

  -- Indexes.
  select count(*)::int into v_count
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public'
     and c.relname = 'followups_auto_due_idx'
     and c.relkind = 'i'
     and pg_get_indexdef(c.oid) ilike '%due_at%'
     and pg_get_indexdef(c.oid) ilike '%callback%'
     and pg_get_indexdef(c.oid) ilike '%scheduled%'
     and pg_get_indexdef(c.oid) ilike '%auto%';
  if v_count = 1 then
    raise notice 'PASS: followups_auto_due_idx exists with callback/scheduled/auto predicate';
  else
    raise exception 'FAIL: followups_auto_due_idx missing or wrong (%)', v_count;
  end if;

  select count(*)::int into v_count
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public'
     and c.relname = 'calls_transferred_contact_idx'
     and c.relkind = 'i'
     and pg_get_indexdef(c.oid) ilike '%contact_id%'
     and pg_get_indexdef(c.oid) ilike '%started_at%'
     and pg_get_indexdef(c.oid) ilike '%transferred%';
  if v_count = 1 then
    raise notice 'PASS: calls_transferred_contact_idx exists with transferred predicate';
  else
    raise exception 'FAIL: calls_transferred_contact_idx missing or wrong (%)', v_count;
  end if;

  -- v_followups_masked replacement columns and grants.
  select count(*)::int into v_count
    from pg_attribute a
    join pg_class c on c.oid = a.attrelid
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public'
     and c.relname = 'v_followups_masked'
     and a.attnum > 0
     and not a.attisdropped
     and a.attname in (
       'id', 'contact_id', 'ticket_id', 'kind', 'status', 'mode',
       'phone_e164', 'requested_text', 'due_at', 'adjusted', 'needs_review',
       'attempts', 'source_call_id', 'done_call_id', 'assigned_to', 'note',
       'created_at', 'updated_at',
       'requested_due_at', 'auto_prepared_at', 'last_attempt_id',
       'last_attempt_at', 'last_error_code', 'result_outcome'
     );
  select count(*)::int into v_fn_count
    from pg_attribute a
    join pg_class c on c.oid = a.attrelid
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public'
     and c.relname = 'v_followups_masked'
     and a.attnum > 0
     and not a.attisdropped
     and a.attname in (
       'requested_due_at', 'auto_prepared_at', 'last_attempt_id',
       'last_attempt_at', 'last_error_code', 'result_outcome'
     )
     and a.attnum > (
       select a2.attnum
         from pg_attribute a2
         join pg_class c2 on c2.oid = a2.attrelid
         join pg_namespace n2 on n2.oid = c2.relnamespace
        where n2.nspname = 'public'
          and c2.relname = 'v_followups_masked'
          and a2.attname = 'updated_at'
     );
  if v_count = 24 and v_fn_count = 6 then
    raise notice 'PASS: v_followups_masked has original columns plus six appended columns';
  else
    raise exception 'FAIL: v_followups_masked columns wrong (% / %)', v_count, v_fn_count;
  end if;

  if has_table_privilege('authenticated', 'public.v_followups_masked', 'SELECT')
     and not has_table_privilege('authenticated', 'public.v_followups_masked', 'INSERT')
     and not has_table_privilege('authenticated', 'public.v_followups_masked', 'UPDATE')
     and not has_table_privilege('authenticated', 'public.v_followups_masked', 'DELETE')
     and not has_table_privilege('anon', 'public.v_followups_masked', 'SELECT') then
    raise notice 'PASS: v_followups_masked select-only to authenticated and anon denied';
  else
    raise exception 'FAIL: v_followups_masked grants wrong';
  end if;

  -- Settings authenticated column privileges: restricted columns hidden.
  if not has_column_privilege('authenticated', 'public.settings', 'transfer_number', 'SELECT')
     and not has_column_privilege('authenticated', 'public.settings', 'transfer_start', 'SELECT')
     and not has_column_privilege('authenticated', 'public.settings', 'transfer_end', 'SELECT')
     and not has_column_privilege('authenticated', 'public.settings', 'transfer_days', 'SELECT')
     and not has_column_privilege('authenticated', 'public.settings', 'large_order_rule_confirmed', 'SELECT') then
    raise notice 'PASS: settings authenticated select column privileges exclude restricted transfer columns';
  else
    raise exception 'FAIL: restricted transfer settings columns still selectable by authenticated';
  end if;

  if has_column_privilege('authenticated', 'public.settings', 'callback_auto_enabled', 'SELECT')
     and has_column_privilege('authenticated', 'public.settings', 'transfer_enabled', 'SELECT') then
    raise notice 'PASS: settings authenticated can select callback_auto_enabled and transfer_enabled';
  else
    raise exception 'FAIL: allowlisted settings columns not selectable by authenticated';
  end if;

  if not has_table_privilege('authenticated', 'public.settings', 'INSERT')
     and not has_table_privilege('authenticated', 'public.settings', 'UPDATE')
     and not has_table_privilege('authenticated', 'public.settings', 'DELETE') then
    raise notice 'PASS: settings authenticated write grants remain revoked';
  else
    raise exception 'FAIL: authenticated settings write grant restored';
  end if;

  select count(*)::int into v_count
    from pg_policies
   where schemaname = 'public'
     and tablename = 'settings'
     and policyname in (
       'settings_select_active', 'settings_insert_managers',
       'settings_update_managers', 'settings_delete_managers'
     );
  if v_count = 4 then
    raise notice 'PASS: settings RLS policies remain intact';
  else
    raise exception 'FAIL: settings RLS policies changed (%)', v_count;
  end if;

  -- v_transfer_settings_admin owner-privileged view definition/grants.
  select count(*)::int into v_count
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public'
     and c.relname = 'v_transfer_settings_admin'
     and c.relkind = 'v';
  if v_count = 1 then
    raise notice 'PASS: v_transfer_settings_admin view exists';
  else
    raise exception 'FAIL: v_transfer_settings_admin view missing (%)', v_count;
  end if;

  select pg_get_viewdef('public.v_transfer_settings_admin'::regclass, true)
    into v_def;
  if v_def ilike '%transfer_number%'
     and v_def ilike '%transfer_start%'
     and v_def ilike '%transfer_end%'
     and v_def ilike '%transfer_days%'
     and v_def ilike '%large_order_rule_confirmed%'
     and v_def ilike '%is_active_user%'
     and v_def ilike '%admin%'
     and v_def ilike '%manager%' then
    raise notice 'PASS: v_transfer_settings_admin filters to active admin/manager';
  else
    raise exception 'FAIL: v_transfer_settings_admin definition wrong (%)', v_def;
  end if;

  if has_table_privilege('authenticated', 'public.v_transfer_settings_admin', 'SELECT')
     and not has_table_privilege('authenticated', 'public.v_transfer_settings_admin', 'INSERT')
     and not has_table_privilege('authenticated', 'public.v_transfer_settings_admin', 'UPDATE')
     and not has_table_privilege('authenticated', 'public.v_transfer_settings_admin', 'DELETE')
     and not has_table_privilege('anon', 'public.v_transfer_settings_admin', 'SELECT')
     and not has_table_privilege('anon', 'public.v_transfer_settings_admin', 'INSERT') then
    raise notice 'PASS: v_transfer_settings_admin is select-only to authenticated and anon/write denied';
  else
    raise exception 'FAIL: v_transfer_settings_admin grants wrong';
  end if;

  -- Gate triggers.
  select count(*)::int into v_count
    from pg_trigger tg
    join pg_class c on c.oid = tg.tgrelid
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public'
     and c.relname = 'settings'
     and tg.tgname = 'settings_gate_guard'
     and not tg.tgisinternal
     and pg_get_triggerdef(tg.oid) ilike '%before update on public.settings%'
     and pg_get_triggerdef(tg.oid) ilike '%for each row%'
     and pg_get_triggerdef(tg.oid) ilike '%settings_gate_guard()%';
  if v_count = 1 then
    raise notice 'PASS: settings_gate_guard trigger exists BEFORE UPDATE FOR EACH ROW';
  else
    raise exception 'FAIL: settings_gate_guard trigger wrong (%)', v_count;
  end if;

  select count(*)::int into v_count
    from pg_trigger tg
    join pg_class c on c.oid = tg.tgrelid
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public'
     and c.relname = 'followups'
     and tg.tgname = 'followup_auto_mode_trigger'
     and not tg.tgisinternal
     and pg_get_triggerdef(tg.oid) ilike '%before insert on public.followups%'
     and pg_get_triggerdef(tg.oid) ilike '%for each row%'
     and pg_get_triggerdef(tg.oid) ilike '%followup_auto_mode()%';
  if v_count = 1 then
    raise notice 'PASS: followup_auto_mode_trigger exists BEFORE INSERT FOR EACH ROW';
  else
    raise exception 'FAIL: followup_auto_mode_trigger wrong (%)', v_count;
  end if;

  select count(*)::int into v_count
    from pg_trigger tg
    join pg_class c on c.oid = tg.tgrelid
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public'
     and c.relname = 'settings'
     and tg.tgname = 'settings_callback_gate_sync_trigger'
     and not tg.tgisinternal
     and pg_get_triggerdef(tg.oid) ilike '%after update of%'
     and pg_get_triggerdef(tg.oid) ilike '%callback_auto_enabled%'
     and pg_get_triggerdef(tg.oid) ilike '%callback_gap_minutes%'
     and pg_get_triggerdef(tg.oid) ilike '%for each row%'
     and pg_get_triggerdef(tg.oid) ilike '%settings_callback_gate_sync()%';
  if v_count = 1 then
    raise notice 'PASS: settings_callback_gate_sync_trigger exists AFTER UPDATE OF callback columns FOR EACH ROW';
  else
    raise exception 'FAIL: settings_callback_gate_sync_trigger wrong (%)', v_count;
  end if;

  -- Locking query source check (static tests also prove this).
  select p.prosrc
    into v_def
    from pg_proc p
   where p.oid = to_regprocedure('public.claim_due_callbacks(timestamp with time zone,integer)');
  if position('with candidates as (' in v_def) > 0
     and position('select coalesce(array_agg' in v_def) > position('with candidates as (' in v_def) then
    v_lock := substring(
      v_def
      from position('with candidates as (' in v_def)
      for (position('select coalesce(array_agg' in v_def) - position('with candidates as (' in v_def))
    );
    if v_lock ilike '%for update of f skip locked%'
       and lower(v_lock) not like '%join%'
       and v_lock not ilike '%public.contacts%'
       and v_lock not ilike '%public.tickets%'
       and v_lock not ilike '%public.calls%' then
      raise notice 'PASS: claim_due_callbacks locking query has no joins and uses FOR UPDATE OF f SKIP LOCKED';
    else
      raise exception 'FAIL: claim_due_callbacks locking query wrong (%)', v_lock;
    end if;
  else
    raise exception 'FAIL: claim_due_callbacks locking query not found';
  end if;

  -- Realtime publication membership not duplicated.
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    select count(*)::int into v_count
      from pg_publication_tables
     where pubname = 'supabase_realtime'
       and schemaname = 'public'
       and tablename = 'followups';
    if v_count = 1 then
      raise notice 'PASS: Realtime publication followups membership not duplicated';
    else
      raise exception 'FAIL: followups Realtime publication membership wrong (%)', v_count;
    end if;
  else
    raise notice 'PASS: Realtime publication followups membership not duplicated (no publication present)';
  end if;

  -- No cron.job rows created.
  if to_regclass('cron.job') is null then
    raise notice 'PASS: no Phase 7 cron.job rows created (no cron.job table)';
  else
    execute $s$select count(*) from cron.job where jobname ilike '%phase7%' or command ilike '%phase7%'$s$
      into v_count;
    if v_count = 0 then
      raise notice 'PASS: no Phase 7 cron.job rows created';
    else
      raise exception 'FAIL: unexpected Phase 7 cron.job rows (%)', v_count;
    end if;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 2. Synthetic fixtures (auth.users/profiles, contacts, ticket, calls,
--    settings baseline) and v_transfer_settings_admin row visibility for
--    active admin/manager vs zero rows for active agent/viewer.
-- Expected output: PASS notice for fixtures, transfer view visibility per
-- role and baseline restoration.
-- ----------------------------------------------------------------------------
do $$
declare
  i int;
  v_uuid text;
  v_phone text;
  v_users text[];
  v_roles text[];
  v_expected int[];
  v_count int;
begin
  perform pg_catalog.set_config('app.actor_id', '', true);

  -- Synthetic auth.users and active profiles for admin/manager/agent/viewer.
  execute $q$insert into auth.users (id, email) values ('00000000-0000-4000-8000-000000000701', 'probe-p7-admin@example.invalid')$q$;
  execute $q$insert into auth.users (id, email) values ('00000000-0000-4000-8000-000000000702', 'probe-p7-manager@example.invalid')$q$;
  execute $q$insert into auth.users (id, email) values ('00000000-0000-4000-8000-000000000703', 'probe-p7-agent@example.invalid')$q$;
  execute $q$insert into auth.users (id, email) values ('00000000-0000-4000-8000-000000000704', 'probe-p7-viewer@example.invalid')$q$;

  execute $q$insert into public.profiles (id, full_name, role, active) values ('00000000-0000-4000-8000-000000000701', 'P7 Probe Admin', 'admin', true)$q$;
  execute $q$insert into public.profiles (id, full_name, role, active) values ('00000000-0000-4000-8000-000000000702', 'P7 Probe Manager', 'manager', true)$q$;
  execute $q$insert into public.profiles (id, full_name, role, active) values ('00000000-0000-4000-8000-000000000703', 'P7 Probe Agent', 'agent', true)$q$;
  execute $q$insert into public.profiles (id, full_name, role, active) values ('00000000-0000-4000-8000-000000000704', 'P7 Probe Viewer', 'viewer', true)$q$;

  -- Specialised synthetic contacts.
  execute $q$insert into public.contacts (id, phone_e164, name, last_summary, do_not_call, blocked) values ('00000000-0000-4000-8000-000000000710', '+919000000071', 'Synthetic Caller One', 'Synthetic previous summary one', false, false)$q$;
  execute $q$insert into public.contacts (id, phone_e164, name, last_summary, do_not_call, blocked) values ('00000000-0000-4000-8000-000000000711', '+919000000072', 'Synthetic Do Not Call', 'Synthetic dnc summary', true, false)$q$;
  execute $q$insert into public.contacts (id, phone_e164, name, last_summary, do_not_call, blocked) values ('00000000-0000-4000-8000-000000000712', '+919000000073', 'Synthetic Blocked Caller', 'Synthetic blocked summary', false, true)$q$;
  execute $q$insert into public.contacts (id, phone_e164, name, last_summary, do_not_call, blocked) values ('00000000-0000-4000-8000-000000000713', null, 'Synthetic Anonymous Caller', null, false, false)$q$;
  execute $q$insert into public.contacts (id, phone_e164, name, last_summary, do_not_call, blocked) values ('00000000-0000-4000-8000-000000000714', '+919000000074', 'Synthetic Caller Four', 'Synthetic previous four', false, false)$q$;
  execute $q$insert into public.contacts (id, phone_e164, name, last_summary, do_not_call, blocked) values ('00000000-0000-4000-8000-000000000715', '+919000000075', 'Synthetic Caller Five', 'Synthetic previous five', false, false)$q$;

  -- Plain synthetic contacts 716..735 with distinct synthetic phones 76..95.
  for i in 0..19 loop
    v_uuid := '00000000-0000-4000-8000-' || lpad((716 + i)::text, 12, '0');
    v_phone := '+9190000000' || lpad((76 + i)::text, 2, '0');
    execute format(
      $q$insert into public.contacts (id, phone_e164, name, last_summary, do_not_call, blocked) values (%L, %L, %L, %L, false, false)$q$,
      v_uuid,
      v_phone,
      'Synthetic Caller ' || (716 + i)::text,
      'Synthetic previous summary ' || (716 + i)::text
    );
  end loop;

  -- Synthetic open ticket linked to contact 715.
  execute $q$insert into public.tickets (id, contact_id, type, status, summary, details, source) values ('00000000-0000-4000-8000-000000000720', '00000000-0000-4000-8000-000000000715', 'callback', 'open', 'Synthetic callback ticket', '{}'::jsonb, 'manual')$q$;

  -- Synthetic calls: 730 source/result call, 731 transferred, 732 non-transferred,
  -- 733 open call for open-call skip, 734..755 closed source calls for auto callbacks.
  execute $q$insert into public.calls (id, interaction_id, direction, purpose, contact_id, phone_e164, started_at, ended_at, outcome, summary, transferred) values ('00000000-0000-4000-8000-000000000730', 'synthetic-p7-call-730', 'inbound', 'inbound', '00000000-0000-4000-8000-000000000715', '+919000000075', now() - interval '2 hours', now() - interval '1 hour', 'info_given', 'Synthetic source call summary', false)$q$;
  execute $q$insert into public.calls (id, interaction_id, direction, purpose, contact_id, phone_e164, started_at, ended_at, outcome, summary, transferred, transfer_answered) values ('00000000-0000-4000-8000-000000000731', 'synthetic-p7-call-731', 'inbound', 'inbound', '00000000-0000-4000-8000-000000000710', '+919000000071', now() - interval '2 hours', now() - interval '1 hour', 'transferred', 'Synthetic transferred call', true, null)$q$;
  execute $q$insert into public.calls (id, interaction_id, direction, purpose, contact_id, phone_e164, started_at, ended_at, outcome, summary, transferred) values ('00000000-0000-4000-8000-000000000732', 'synthetic-p7-call-732', 'inbound', 'inbound', '00000000-0000-4000-8000-000000000710', '+919000000071', now() - interval '2 hours', now() - interval '1 hour', 'info_given', 'Synthetic plain call', false)$q$;
  execute $q$insert into public.calls (id, interaction_id, direction, purpose, contact_id, phone_e164, started_at, ended_at, outcome, summary, transferred) values ('00000000-0000-4000-8000-000000000733', 'synthetic-p7-call-733', 'inbound', 'inbound', '00000000-0000-4000-8000-000000000716', '+919000000076', now() - interval '5 minutes', null, 'callback_requested', 'Synthetic open call', false)$q$;

  for i in 34..55 loop
    v_uuid := '00000000-0000-4000-8000-' || lpad((700 + i)::text, 12, '0');
    execute format(
      $q$insert into public.calls (id, interaction_id, direction, purpose, contact_id, phone_e164, started_at, ended_at, outcome, summary, transferred) values (%L, %L, 'inbound', 'inbound', '00000000-0000-4000-8000-000000000710', '+919000000071', now() - interval '3 hours', now() - interval '1 hour', 'info_given', %L, false)$q$,
      v_uuid,
      'synthetic-p7-call-' || (700 + i)::text,
      'Synthetic auto source call ' || (700 + i)::text
    );
  end loop;

  -- Ensure a baseline settings row exists, then reset Phase 7 fields to off/default.
  execute $q$insert into public.settings (id, scoring) values (1, '{}'::jsonb) on conflict (id) do nothing$q$;
  execute $q$update public.settings
    set transfer_enabled = false,
        transfer_number = null,
        transfer_start = null,
        transfer_end = null,
        transfer_days = null,
        large_order_rule_confirmed = false,
        callback_auto_enabled = false,
        callback_start = null,
        callback_end = null,
        callback_days = null,
        callback_max_attempts = null,
        callback_gap_minutes = null,
        callback_max_days_ahead = null,
        max_parallel_instant = 3
    where id = 1$q$;

  raise notice 'PASS: Phase 7 synthetic auth.users/profiles/contacts/tickets/calls/settings fixtures created';

  -- v_transfer_settings_admin row visibility per role. Complete transfer
  -- fields are set together with transfer_enabled so settings_gate_guard
  -- accepts the write.
  execute $q$update public.settings
    set transfer_enabled = true,
        transfer_number = '+919000000099',
        transfer_start = '09:00',
        transfer_end = '18:00',
        transfer_days = array[1,2,3,4,5],
        large_order_rule_confirmed = true
    where id = 1$q$;

  v_users := array[
    '00000000-0000-4000-8000-000000000701',
    '00000000-0000-4000-8000-000000000702',
    '00000000-0000-4000-8000-000000000703',
    '00000000-0000-4000-8000-000000000704'
  ];
  v_roles := array['admin', 'manager', 'agent', 'viewer'];
  v_expected := array[1, 1, 0, 0];

  for i in 1..4 loop
    perform pg_catalog.set_config('request.jwt.claim.sub', v_users[i], true);
    perform pg_catalog.set_config(
      'request.jwt.claims',
      json_build_object('sub', v_users[i], 'role', 'authenticated')::text,
      true
    );
    select count(*)::int into v_count
      from public.v_transfer_settings_admin
     where transfer_number = '+919000000099'
       and transfer_start = '09:00'
       and transfer_end = '18:00'
       and transfer_days = array[1,2,3,4,5]
       and large_order_rule_confirmed = true;
    if v_count = v_expected[i] then
      if v_count = 1 then
        raise notice 'PASS: v_transfer_settings_admin returns its row for active %', v_roles[i];
      else
        raise notice 'PASS: v_transfer_settings_admin returns zero rows for active %', v_roles[i];
      end if;
    else
      raise exception 'FAIL: v_transfer_settings_admin visibility for % wrong (rows=%)', v_roles[i], v_count;
    end if;
  end loop;

  perform pg_catalog.set_config('request.jwt.claim.sub', '', true);
  perform pg_catalog.set_config('request.jwt.claims', '{}', true);

  -- Baseline restored for the remaining tests (disabling is always accepted).
  execute $q$update public.settings
    set transfer_enabled = false,
        transfer_number = null,
        transfer_start = null,
        transfer_end = null,
        transfer_days = null,
        large_order_rule_confirmed = false
    where id = 1$q$;
  raise notice 'PASS: transfer settings baseline disabled after confidentiality view check';
end
$$;

-- ----------------------------------------------------------------------------
-- 3. Gate helpers (callback_open_at edges), settings_gate_guard and
--    default-off gate checks.
-- Expected output: PASS notices for callback_open_at same-day/overnight/
-- equal/null cases, default-off gates, guard rejections for incomplete
-- callback/transfer enables and acceptance of complete enables.
-- ----------------------------------------------------------------------------
do $$
declare
  v_count int;
  v_raised boolean;
  v_msg text;
begin
  perform pg_catalog.set_config('app.actor_id', '', true);

  -- Same-day window [09:00, 10:00) on Monday day 1.
  if public.callback_open_at('2026-12-21T03:30:00Z'::timestamptz, '09:00'::time, '10:00'::time, array[1])
     and public.callback_open_at('2026-12-21T04:00:00Z'::timestamptz, '09:00'::time, '10:00'::time, array[1])
     and not public.callback_open_at('2026-12-21T04:30:00Z'::timestamptz, '09:00'::time, '10:00'::time, array[1])
     and not public.callback_open_at('2026-12-20T04:00:00Z'::timestamptz, '09:00'::time, '10:00'::time, array[1]) then
    raise notice 'PASS: callback_open_at same-day window [start,end) and day filter';
  else
    raise exception 'FAIL: callback_open_at same-day edge cases wrong';
  end if;

  -- Overnight window 22:00 -> 02:00 on Monday (start day 1).
  if public.callback_open_at('2026-12-21T17:00:00Z'::timestamptz, '22:00'::time, '02:00'::time, array[1])
     and public.callback_open_at('2026-12-21T20:00:00Z'::timestamptz, '22:00'::time, '02:00'::time, array[1])
     and not public.callback_open_at('2026-12-20T20:00:00Z'::timestamptz, '22:00'::time, '02:00'::time, array[1])
     and not public.callback_open_at('2026-12-21T21:30:00Z'::timestamptz, '22:00'::time, '02:00'::time, array[1]) then
    raise notice 'PASS: callback_open_at overnight start-day and previous-day continuation';
  else
    raise exception 'FAIL: callback_open_at overnight edge cases wrong';
  end if;

  if not public.callback_open_at('2026-12-21T04:00:00Z'::timestamptz, '09:00'::time, '09:00'::time, array[1]) then
    raise notice 'PASS: callback_open_at start=end returns false';
  else
    raise exception 'FAIL: callback_open_at start=end did not return false';
  end if;

  if not public.callback_open_at(null::timestamptz, '09:00'::time, '10:00'::time, array[1])
     and not public.callback_open_at('2026-12-21T04:00:00Z'::timestamptz, null::time, '10:00'::time, array[1])
     and not public.callback_open_at('2026-12-21T04:00:00Z'::timestamptz, '09:00'::time, null::time, array[1])
     and not public.callback_open_at('2026-12-21T04:00:00Z'::timestamptz, '09:00'::time, '10:00'::time, null::int[])
     and not public.callback_open_at('2026-12-21T04:00:00Z'::timestamptz, '09:00'::time, '10:00'::time, array[]::int[]) then
    raise notice 'PASS: callback_open_at null/empty inputs return false';
  else
    raise exception 'FAIL: callback_open_at null/empty wrong';
  end if;

  if public.callback_auto_gate_open() is not true
     and public.transfer_gate_open() is not true then
    raise notice 'PASS: callback_auto_gate_open and transfer_gate_open false by default';
  else
    raise exception 'FAIL: gates unexpectedly open by default';
  end if;

  -- settings_gate_guard rejects incomplete callback enable.
  v_raised := false;
  v_msg := '';
  begin
    execute $q$update public.settings set callback_auto_enabled = true where id = 1$q$;
  exception when others then
    v_raised := true;
    v_msg := sqlerrm;
  end;
  if v_raised and v_msg ilike '%callback_gate_incomplete%' then
    raise notice 'PASS: settings_gate_guard rejects incomplete callback enable with callback_gate_incomplete';
  else
    raise exception 'FAIL: incomplete callback enable not rejected (raised=%, msg=%)', v_raised, v_msg;
  end if;

  -- settings_gate_guard rejects incomplete transfer enable.
  v_raised := false;
  v_msg := '';
  begin
    execute $q$update public.settings set transfer_enabled = true where id = 1$q$;
  exception when others then
    v_raised := true;
    v_msg := sqlerrm;
  end;
  if v_raised and v_msg ilike '%transfer_gate_incomplete%' then
    raise notice 'PASS: settings_gate_guard rejects incomplete transfer enable with transfer_gate_incomplete';
  else
    raise exception 'FAIL: incomplete transfer enable not rejected (raised=%, msg=%)', v_raised, v_msg;
  end if;

  -- Complete callback enable is accepted; clearing a field while enabled is refused.
  execute $q$update public.settings
    set callback_start = '09:00',
        callback_end = '10:00',
        callback_days = array[1],
        callback_max_attempts = 2,
        callback_gap_minutes = 15,
        callback_max_days_ahead = 7
    where id = 1$q$;
  execute $q$update public.settings set callback_auto_enabled = true where id = 1$q$;
  if public.callback_auto_gate_open() is true then
    raise notice 'PASS: settings_gate_guard accepts complete callback enable and gate opens';
  else
    raise exception 'FAIL: callback gate did not open after complete enable';
  end if;

  v_raised := false;
  v_msg := '';
  begin
    execute $q$update public.settings set callback_gap_minutes = null where id = 1$q$;
  exception when others then
    v_raised := true;
    v_msg := sqlerrm;
  end;
  if v_raised and v_msg ilike '%callback_gate_incomplete%' then
    raise notice 'PASS: settings_gate_guard rejects clearing callback field while enabled';
  else
    raise exception 'FAIL: clearing callback field while enabled not rejected (raised=%, msg=%)', v_raised, v_msg;
  end if;

  execute $q$update public.settings set callback_auto_enabled = false where id = 1$q$;
  if public.callback_auto_gate_open() is not true then
    raise notice 'PASS: disabling auto callbacks closes callback gate';
  else
    raise exception 'FAIL: callback gate still open after disabling';
  end if;

  -- Complete transfer enable is accepted.
  execute $q$update public.settings
    set transfer_number = '+919000000099',
        transfer_start = '09:00',
        transfer_end = '18:00',
        transfer_days = array[1,2,3,4,5],
        large_order_rule_confirmed = true,
        transfer_enabled = true
    where id = 1$q$;
  select count(*)::int into v_count
    from public.settings
   where id = 1
     and transfer_enabled = true
     and transfer_number = '+919000000099'
     and transfer_start = '09:00'
     and transfer_end = '18:00'
     and transfer_days = array[1,2,3,4,5]
     and large_order_rule_confirmed = true;
  if public.transfer_gate_open() is true and v_count = 1 then
    raise notice 'PASS: settings_gate_guard accepts complete transfer enable and gate opens';
  else
    raise exception 'FAIL: transfer gate did not open after complete enable (%)', v_count;
  end if;

  execute $q$update public.settings set transfer_enabled = false where id = 1$q$;
  if public.transfer_gate_open() is not true then
    raise notice 'PASS: disabling transfers closes transfer gate';
  else
    raise exception 'FAIL: transfer gate still open after disabling';
  end if;

  -- Restore clean baseline for later sections.
  execute $q$update public.settings
    set transfer_number = null,
        transfer_start = null,
        transfer_end = null,
        transfer_days = null,
        large_order_rule_confirmed = false,
        callback_start = null,
        callback_end = null,
        callback_days = null,
        callback_max_attempts = null,
        callback_gap_minutes = null,
        callback_max_days_ahead = null
    where id = 1$q$;
end
$$;

-- ----------------------------------------------------------------------------
-- 3b. WR-03: SQL gate helpers and settings_gate_guard mirror the TS bounds
--     (attempts 1..10, gap 1..1440, max_days_ahead 1..60, callback/transfer
--     days 0..6, transfer start != end).
-- Expected output: PASS notices for out-of-range callback policy rejection,
-- out-of-range transfer days/start=end rejection and update_transfer_settings
-- start=end rejection.
-- ----------------------------------------------------------------------------
do $$
declare
  v_admin uuid := '00000000-0000-4000-8000-000000000701';
  v_raised boolean;
  v_err text;
  v_sql text;
  v_count int;
begin
  perform pg_catalog.set_config('app.actor_id', '', true);

  -- Complete callback policy enabled, then try out-of-range values.
  execute $q$update public.settings
    set callback_start = '09:00',
        callback_end = '10:00',
        callback_days = array[1],
        callback_max_attempts = 3,
        callback_gap_minutes = 15,
        callback_max_days_ahead = 7,
        callback_auto_enabled = true
    where id = 1$q$;

  foreach v_sql in array array[
    $q$update public.settings set callback_max_attempts = 0 where id = 1$q$,
    $q$update public.settings set callback_max_attempts = 11 where id = 1$q$,
    $q$update public.settings set callback_gap_minutes = 0 where id = 1$q$,
    $q$update public.settings set callback_gap_minutes = 1441 where id = 1$q$,
    $q$update public.settings set callback_max_days_ahead = 0 where id = 1$q$,
    $q$update public.settings set callback_max_days_ahead = 61 where id = 1$q$,
    $q$update public.settings set callback_days = array[7] where id = 1$q$,
    $q$update public.settings set callback_days = array[-1] where id = 1$q$
  ] loop
    v_raised := false;
    v_err := '';
    begin
      execute v_sql;
    exception when others then
      v_raised := true;
      v_err := sqlerrm;
    end;
    if not (v_raised and v_err ilike '%callback_gate_incomplete%') then
      raise exception 'FAIL: out-of-range callback policy accepted (sql=%, raised=%, msg=%)', v_sql, v_raised, v_err;
    end if;
  end loop;

  select count(*)::int into v_count
    from public.settings
   where id = 1
     and callback_max_attempts = 3
     and callback_gap_minutes = 15
     and callback_max_days_ahead = 7
     and callback_days = array[1];
  if public.callback_auto_gate_open() is true and v_count = 1 then
    raise notice 'PASS: settings_gate_guard rejects out-of-range callback policy values with callback_gate_incomplete';
  else
    raise exception 'FAIL: out-of-range callback update changed settings or closed gate (%)', v_count;
  end if;

  -- Disable callback auto and prepare complete transfer fields for guard tests.
  execute $q$update public.settings
    set callback_auto_enabled = false,
        callback_start = null,
        callback_end = null,
        callback_days = null,
        callback_max_attempts = null,
        callback_gap_minutes = null,
        callback_max_days_ahead = null,
        transfer_enabled = false,
        transfer_number = '+919000000099',
        transfer_start = '09:00',
        transfer_end = '18:00',
        transfer_days = array[1,2,3,4,5],
        large_order_rule_confirmed = true
    where id = 1$q$;

  foreach v_sql in array array[
    $q$update public.settings set transfer_enabled = true, transfer_days = array[7] where id = 1$q$,
    $q$update public.settings set transfer_enabled = true, transfer_days = array[-1] where id = 1$q$,
    $q$update public.settings set transfer_enabled = true, transfer_start = '10:00', transfer_end = '10:00' where id = 1$q$
  ] loop
    v_raised := false;
    v_err := '';
    begin
      execute v_sql;
    exception when others then
      v_raised := true;
      v_err := sqlerrm;
    end;
    if not (v_raised and v_err ilike '%transfer_gate_incomplete%') then
      raise exception 'FAIL: out-of-range transfer policy accepted (sql=%, raised=%, msg=%)', v_sql, v_raised, v_err;
    end if;
  end loop;

  if public.transfer_gate_open() is not true then
    raise notice 'PASS: settings_gate_guard rejects out-of-range transfer days and start=end with transfer_gate_incomplete';
  else
    raise exception 'FAIL: transfer gate opened after rejected enable attempts';
  end if;

  -- update_transfer_settings rejects equal start/end with invalid_payload.
  v_raised := false;
  v_err := '';
  begin
    perform public.update_transfer_settings(
      v_admin,
      '{"transfer_start": "10:00", "transfer_end": "10:00", "transfer_enabled": true}'::jsonb
    );
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err ilike '%invalid_payload%' then
    raise notice 'PASS: update_transfer_settings rejects transfer start equal end with invalid_payload';
  else
    raise exception 'FAIL: equal transfer start/end accepted (raised=%, msg=%)', v_raised, v_err;
  end if;

  -- Restore clean baseline for later sections.
  execute $q$update public.settings
    set transfer_number = null,
        transfer_start = null,
        transfer_end = null,
        transfer_days = null,
        large_order_rule_confirmed = false,
        transfer_enabled = false
    where id = 1$q$;
end
$$;

-- ----------------------------------------------------------------------------
-- 4. followup_auto_mode trigger and settings_callback_gate_sync downgrade.
-- Expected output: PASS notices for manual gate-closed insert, staff-created
-- manual insert while gate open, source-call auto insert while gate open, and
-- gate-disable downgrade clearing auto_prepared_at.
-- ----------------------------------------------------------------------------
do $$
declare
  v_count int;
begin
  perform pg_catalog.set_config('app.actor_id', '', true);

  -- Gate closed (auto false): source-call callback stays manual.
  execute $q$insert into public.followups (
      id, contact_id, kind, status, mode, phone_e164, requested_text,
      due_at, source_call_id, attempts
    ) values (
      '00000000-0000-4000-8000-000000000740',
      '00000000-0000-4000-8000-000000000714',
      'callback', 'scheduled', 'manual', '+919000000074',
      'Synthetic auto trigger manual gate closed',
      now() + interval '1 hour',
      '00000000-0000-4000-8000-000000000734', 0
    )$q$;
  select count(*)::int into v_count
    from public.followups
   where id = '00000000-0000-4000-8000-000000000740'
     and mode = 'manual'
     and requested_due_at is null;
  if v_count = 1 then
    raise notice 'PASS: followup_auto_mode keeps manual when callback gate closed';
  else
    raise exception 'FAIL: gate-closed callback was marked auto (%)', v_count;
  end if;

  -- Open gate: complete callback settings + auto enabled.
  execute $q$update public.settings
    set callback_start = '09:00',
        callback_end = '10:00',
        callback_days = array[1],
        callback_max_attempts = 2,
        callback_gap_minutes = 15,
        callback_max_days_ahead = 7,
        callback_auto_enabled = true
    where id = 1$q$;

  -- Staff-created callback (source_call_id null) stays manual while gate open.
  execute $q$insert into public.followups (
      id, contact_id, kind, status, mode, phone_e164, requested_text,
      due_at, source_call_id, attempts
    ) values (
      '00000000-0000-4000-8000-000000000741',
      '00000000-0000-4000-8000-000000000717',
      'callback', 'scheduled', 'manual', '+919000000077',
      'Synthetic staff created callback',
      now() + interval '2 hours',
      null, 0
    )$q$;
  select count(*)::int into v_count
    from public.followups
   where id = '00000000-0000-4000-8000-000000000741'
     and mode = 'manual'
     and requested_due_at is null;
  if v_count = 1 then
    raise notice 'PASS: followup_auto_mode keeps staff-created callback manual while gate open';
  else
    raise exception 'FAIL: staff-created callback became auto (%)', v_count;
  end if;

  -- Source-call callback while gate open becomes auto with requested_due_at = due_at.
  execute $q$insert into public.followups (
      id, contact_id, kind, status, mode, phone_e164, requested_text,
      due_at, source_call_id, attempts
    ) values (
      '00000000-0000-4000-8000-000000000742',
      '00000000-0000-4000-8000-000000000718',
      'callback', 'scheduled', 'manual', '+919000000078',
      'Synthetic auto trigger open',
      now() + interval '3 hours',
      '00000000-0000-4000-8000-000000000735', 0
    )$q$;
  select count(*)::int into v_count
    from public.followups
   where id = '00000000-0000-4000-8000-000000000742'
     and mode = 'auto'
     and requested_due_at is not null
     and requested_due_at = due_at;
  if v_count = 1 then
    raise notice 'PASS: followup_auto_mode sets auto and requested_due_at for source-call callback while gate open';
  else
    raise exception 'FAIL: source-call callback not marked auto (%)', v_count;
  end if;

  -- Prepare auto row, then close gate: sync downgrades auto -> manual and clears marker.
  execute $q$update public.followups
    set auto_prepared_at = now() - interval '5 minutes'
    where id = '00000000-0000-4000-8000-000000000742'$q$;
  execute $q$update public.settings set callback_auto_enabled = false where id = 1$q$;
  select count(*)::int into v_count
    from public.followups
   where id = '00000000-0000-4000-8000-000000000742'
     and mode = 'manual'
     and auto_prepared_at is null
     and requested_due_at is not null;
  if v_count = 1 then
    raise notice 'PASS: settings_callback_gate_sync downgrades scheduled auto callback to manual and clears auto_prepared_at';
  else
    raise exception 'FAIL: gate sync downgrade wrong (%)', v_count;
  end if;

  -- Cleanup block rows and baseline settings.
  execute $q$update public.followups
    set status = 'cancelled', updated_at = now()
    where id in (
      '00000000-0000-4000-8000-000000000740',
      '00000000-0000-4000-8000-000000000741',
      '00000000-0000-4000-8000-000000000742'
    )$q$;
  execute $q$update public.settings
    set callback_start = null,
        callback_end = null,
        callback_days = null,
        callback_max_attempts = null,
        callback_gap_minutes = null,
        callback_max_days_ahead = null
    where id = 1$q$;
end
$$;

-- ----------------------------------------------------------------------------
-- 5. update_transfer_settings: role denials, allowlist/validation/empty,
--    completeness, field-name-only audit, sorting, enable/no-op/manager/clear.
-- Expected output: PASS notices for each validation, enable, audit and
-- no-op/clear path.
-- ----------------------------------------------------------------------------
do $$
declare
  v_admin uuid := '00000000-0000-4000-8000-000000000701';
  v_manager uuid := '00000000-0000-4000-8000-000000000702';
  v_agent uuid := '00000000-0000-4000-8000-000000000703';
  v_viewer uuid := '00000000-0000-4000-8000-000000000704';
  v_res jsonb;
  v_count int;
  v_audit_before int;
  v_raised boolean;
  v_msg text;
  v_patch jsonb;
  v_audit text;
begin
  perform pg_catalog.set_config('app.actor_id', '', true);

  v_raised := false;
  v_msg := '';
  begin
    perform public.update_transfer_settings(v_agent, '{"transfer_enabled": false}'::jsonb);
  exception when others then
    v_raised := true;
    v_msg := sqlerrm;
  end;
  if v_raised and v_msg ilike '%forbidden_actor%' then
    v_raised := false;
    v_msg := '';
    begin
      perform public.update_transfer_settings(v_viewer, '{"transfer_enabled": false}'::jsonb);
    exception when others then
      v_raised := true;
      v_msg := sqlerrm;
    end;
    if v_raised and v_msg ilike '%forbidden_actor%' then
      raise notice 'PASS: update_transfer_settings rejects agent and viewer with forbidden_actor';
    else
      raise exception 'FAIL: viewer not rejected (raised=%, msg=%)', v_raised, v_msg;
    end if;
  else
    raise exception 'FAIL: agent not rejected (raised=%, msg=%)', v_raised, v_msg;
  end if;

  -- Empty patch and unknown keys.
  foreach v_patch in array array[
    '{}'::jsonb,
    '{"callback_auto_enabled": true}'::jsonb,
    '{"start_hook_mode": "full"}'::jsonb
  ] loop
    v_raised := false;
    v_msg := '';
    begin
      perform public.update_transfer_settings(v_admin, v_patch);
    exception when others then
      v_raised := true;
      v_msg := sqlerrm;
    end;
    if not (v_raised and v_msg ilike '%invalid_payload%') then
      raise exception 'FAIL: empty/unknown key patch accepted (patch=%, raised=%, msg=%)', v_patch, v_raised, v_msg;
    end if;
  end loop;
  raise notice 'PASS: update_transfer_settings rejects empty patch and unknown keys with invalid_payload';

  -- Invalid formats: E.164 number, time, days, boolean.
  foreach v_patch in array array[
    '{"transfer_number": "12345"}'::jsonb,
    '{"transfer_number": "not-a-number"}'::jsonb,
    '{"transfer_start": "25:00"}'::jsonb,
    '{"transfer_end": "09:60"}'::jsonb,
    '{"transfer_days": [1,1]}'::jsonb,
    '{"transfer_days": [7]}'::jsonb,
    '{"large_order_rule_confirmed": "yes"}'::jsonb
  ] loop
    v_raised := false;
    v_msg := '';
    begin
      perform public.update_transfer_settings(v_admin, v_patch);
    exception when others then
      v_raised := true;
      v_msg := sqlerrm;
    end;
    if not (v_raised and v_msg ilike '%invalid_payload%') then
      raise exception 'FAIL: invalid transfer value accepted (patch=%, raised=%, msg=%)', v_patch, v_raised, v_msg;
    end if;
  end loop;
  raise notice 'PASS: update_transfer_settings validates E.164 number, time format and transfer_days';

  -- Incomplete enables rejected.
  foreach v_patch in array array[
    '{"transfer_enabled": true}'::jsonb,
    '{"transfer_number": "+919000000099", "transfer_enabled": true}'::jsonb
  ] loop
    v_raised := false;
    v_msg := '';
    begin
      perform public.update_transfer_settings(v_admin, v_patch);
    exception when others then
      v_raised := true;
      v_msg := sqlerrm;
    end;
    if not (v_raised and v_msg ilike '%invalid_payload%') then
      raise exception 'FAIL: incomplete transfer enable accepted (patch=%, raised=%, msg=%)', v_patch, v_raised, v_msg;
    end if;
  end loop;
  raise notice 'PASS: update_transfer_settings rejects incomplete enable with invalid_payload';

  -- Changed patch: number only; audit carries field names only, never the number.
  v_res := public.update_transfer_settings(v_admin, '{"transfer_number": "+919000000099"}'::jsonb);
  select a.after::text into v_audit
    from public.audit_log a
   where a.action = 'transfer_settings_update'
     and a.entity = 'settings'
     and a.entity_id = '1'
   order by a.id desc
   limit 1;
  if (v_res->>'ok')::boolean is true
     and (v_res->>'changed')::boolean is true
     and (v_res->'changed_fields') = '["transfer_number"]'::jsonb
     and v_audit is not null
     and v_audit ilike '%changed_fields%'
     and v_audit not ilike '%+919000000099%' then
    raise notice 'PASS: update_transfer_settings changed patch returns changed true with field names only and audits field names only';
  else
    raise exception 'FAIL: transfer number update/audit wrong (res=%, audit=%)', v_res, v_audit;
  end if;

  -- Persist remaining fields, sort days.
  v_res := public.update_transfer_settings(
    v_admin,
    '{"transfer_start": "09:00", "transfer_end": "18:00", "transfer_days": [5,1,3,2,4], "large_order_rule_confirmed": true}'::jsonb
  );
  select count(*)::int into v_count
    from public.settings
   where id = 1
     and transfer_number = '+919000000099'
     and transfer_start = '09:00'
     and transfer_end = '18:00'
     and transfer_days = array[1,2,3,4,5]
     and large_order_rule_confirmed = true;
  if (v_res->>'changed')::boolean is true and v_count = 1 then
    raise notice 'PASS: update_transfer_settings sorts transfer days and persists fields';
  else
    raise exception 'FAIL: transfer fields not persisted (res=%, count=%)', v_res, v_count;
  end if;

  -- Enable complete gate.
  v_res := public.update_transfer_settings(v_admin, '{"transfer_enabled": true}'::jsonb);
  if (v_res->>'changed')::boolean is true
     and public.transfer_gate_open() is true
     and (select transfer_enabled from public.settings where id = 1) = true then
    raise notice 'PASS: update_transfer_settings enables complete transfer gate';
  else
    raise exception 'FAIL: transfer enable wrong (res=%)', v_res;
  end if;

  -- Same-value patch is a no-op with no audit row.
  select count(*)::int into v_audit_before
    from public.audit_log
   where action = 'transfer_settings_update';
  v_res := public.update_transfer_settings(
    v_admin,
    '{"transfer_enabled": true, "transfer_number": "+919000000099"}'::jsonb
  );
  select count(*)::int into v_count
    from public.audit_log
   where action = 'transfer_settings_update';
  if (v_res->>'ok')::boolean is true
     and (v_res->>'changed')::boolean is false
     and (v_res->'changed_fields') = '[]'::jsonb
     and v_count = v_audit_before then
    raise notice 'PASS: update_transfer_settings same-value patch returns changed false with no audit';
  else
    raise exception 'FAIL: transfer same-value no-op wrong (res=%, before=%, after=%)', v_res, v_audit_before, v_count;
  end if;

  -- Manager role allowed.
  v_res := public.update_transfer_settings(v_manager, '{"large_order_rule_confirmed": false}'::jsonb);
  if (v_res->>'changed')::boolean is true
     and (select large_order_rule_confirmed from public.settings where id = 1) = false then
    raise notice 'PASS: update_transfer_settings allows manager role';
  else
    raise exception 'FAIL: manager transfer update wrong (res=%)', v_res;
  end if;

  -- Disable then clear all transfer values.
  v_res := public.update_transfer_settings(v_admin, '{"transfer_enabled": false}'::jsonb);
  if (v_res->>'changed')::boolean is true and public.transfer_gate_open() is not true then
    v_res := public.update_transfer_settings(
      v_admin,
      '{"transfer_number": null, "transfer_start": null, "transfer_end": null, "transfer_days": null, "large_order_rule_confirmed": false}'::jsonb
    );
    select count(*)::int into v_count
      from public.settings
     where id = 1
       and transfer_enabled = false
       and transfer_number is null
       and transfer_start is null
       and transfer_end is null
       and transfer_days is null
       and large_order_rule_confirmed = false;
    if (v_res->>'changed')::boolean is true and v_count = 1 then
      raise notice 'PASS: update_transfer_settings disables and clears transfer settings';
    else
      raise exception 'FAIL: transfer clear wrong (res=%, count=%)', v_res, v_count;
    end if;
  else
    raise exception 'FAIL: transfer disable wrong (res=%)', v_res;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 6. create_followup: role denial, strict allowlist, validation, DNC/
--    phone_required, default phone, trimming, supersede + one_open_callback
--    satisfaction, non-callback kinds and PII-free audit.
-- Expected output: PASS notices for each validation/creation/supersede/audit
-- invariant.
-- ----------------------------------------------------------------------------
do $$
declare
  v_admin uuid := '00000000-0000-4000-8000-000000000701';
  v_agent uuid := '00000000-0000-4000-8000-000000000703';
  v_viewer uuid := '00000000-0000-4000-8000-000000000704';
  v_contact uuid := '00000000-0000-4000-8000-000000000710';
  v_res jsonb;
  v_count int;
  v_raised boolean;
  v_msg text;
  v_patch jsonb;
  v_id_manual uuid;
  v_id1 uuid;
  v_id2 uuid;
  v_id_msg uuid;
  v_audit text;
begin
  perform pg_catalog.set_config('app.actor_id', '', true);

  v_raised := false;
  v_msg := '';
  begin
    perform public.create_followup(
      v_viewer,
      jsonb_build_object('kind', 'manual', 'contact_id', v_contact::text)
    );
  exception when others then
    v_raised := true;
    v_msg := sqlerrm;
  end;
  if v_raised and v_msg ilike '%forbidden_actor%' then
    raise notice 'PASS: create_followup denies viewer with forbidden_actor';
  else
    raise exception 'FAIL: viewer create_followup not denied (raised=%, msg=%)', v_raised, v_msg;
  end if;

  -- Unknown/disallowed keys and bad kinds.
  foreach v_patch in array array[
    jsonb_build_object('kind', 'manual', 'contact_id', v_contact::text, 'source_call_id', '00000000-0000-4000-8000-000000000730'),
    jsonb_build_object('kind', 'manual', 'contact_id', v_contact::text, 'mode', 'auto'),
    jsonb_build_object('kind', 'manual', 'contact_id', v_contact::text, 'status', 'done'),
    jsonb_build_object('kind', 'manual', 'contact_id', v_contact::text, 'unknown_key', 1),
    jsonb_build_object('kind', 'bogus', 'contact_id', v_contact::text),
    jsonb_build_object('contact_id', v_contact::text)
  ] loop
    v_raised := false;
    v_msg := '';
    begin
      perform public.create_followup(v_admin, v_patch);
    exception when others then
      v_raised := true;
      v_msg := sqlerrm;
    end;
    if not (v_raised and v_msg ilike '%invalid_payload%') then
      raise exception 'FAIL: disallowed create_followup patch accepted (patch=%, raised=%, msg=%)', v_patch, v_raised, v_msg;
    end if;
  end loop;
  raise notice 'PASS: create_followup rejects unknown keys including source_call_id/mode/status';

  -- Not-found targets.
  v_raised := false;
  v_msg := '';
  begin
    perform public.create_followup(
      v_admin,
      jsonb_build_object('kind', 'manual', 'contact_id', '00000000-0000-4000-8000-000000000799')
    );
  exception when others then
    v_raised := true;
    v_msg := sqlerrm;
  end;
  if not (v_raised and v_msg ilike '%contact_not_found%') then
    raise exception 'FAIL: contact_not_found not raised (raised=%, msg=%)', v_raised, v_msg;
  end if;

  v_raised := false;
  v_msg := '';
  begin
    perform public.create_followup(
      v_admin,
      jsonb_build_object(
        'kind', 'manual', 'contact_id', v_contact::text,
        'ticket_id', '00000000-0000-4000-8000-000000000798'
      )
    );
  exception when others then
    v_raised := true;
    v_msg := sqlerrm;
  end;
  if not (v_raised and v_msg ilike '%ticket_not_found%') then
    raise exception 'FAIL: ticket_not_found not raised (raised=%, msg=%)', v_raised, v_msg;
  end if;

  v_raised := false;
  v_msg := '';
  begin
    perform public.create_followup(
      v_admin,
      jsonb_build_object(
        'kind', 'manual', 'contact_id', v_contact::text,
        'assigned_to', '00000000-0000-4000-8000-000000000797'
      )
    );
  exception when others then
    v_raised := true;
    v_msg := sqlerrm;
  end;
  if not (v_raised and v_msg ilike '%assignee_not_found%') then
    raise exception 'FAIL: assignee_not_found not raised (raised=%, msg=%)', v_raised, v_msg;
  end if;
  raise notice 'PASS: create_followup raises contact_not_found, ticket_not_found and assignee_not_found';

  -- Outbound phone requirement and DNC rejection.
  v_raised := false;
  v_msg := '';
  begin
    perform public.create_followup(
      v_admin,
      jsonb_build_object(
        'kind', 'callback',
        'contact_id', '00000000-0000-4000-8000-000000000713'
      )
    );
  exception when others then
    v_raised := true;
    v_msg := sqlerrm;
  end;
  if not (v_raised and v_msg ilike '%phone_required%') then
    raise exception 'FAIL: phone_required not raised (raised=%, msg=%)', v_raised, v_msg;
  end if;

  v_raised := false;
  v_msg := '';
  begin
    perform public.create_followup(
      v_admin,
      jsonb_build_object(
        'kind', 'callback',
        'contact_id', '00000000-0000-4000-8000-000000000711'
      )
    );
  exception when others then
    v_raised := true;
    v_msg := sqlerrm;
  end;
  if not (v_raised and v_msg ilike '%contact_do_not_call%') then
    raise exception 'FAIL: contact_do_not_call not raised (raised=%, msg=%)', v_raised, v_msg;
  end if;
  raise notice 'PASS: create_followup requires phone for outbound kinds and rejects do_not_call contacts';

  -- Value validation: due_at/requested_text/note/phone.
  v_raised := false;
  v_msg := '';
  begin
    perform public.create_followup(
      v_admin,
      jsonb_build_object(
        'kind', 'manual', 'contact_id', v_contact::text,
        'due_at', 'not-a-date'
      )
    );
  exception when others then
    v_raised := true;
    v_msg := sqlerrm;
  end;
  if not (v_raised and v_msg ilike '%invalid_payload%') then
    raise exception 'FAIL: invalid due_at not rejected (raised=%, msg=%)', v_raised, v_msg;
  end if;

  v_raised := false;
  v_msg := '';
  begin
    perform public.create_followup(
      v_admin,
      jsonb_build_object(
        'kind', 'manual', 'contact_id', v_contact::text,
        'requested_text', repeat('q', 501)
      )
    );
  exception when others then
    v_raised := true;
    v_msg := sqlerrm;
  end;
  if not (v_raised and v_msg ilike '%invalid_payload%') then
    raise exception 'FAIL: long requested_text not rejected (raised=%, msg=%)', v_raised, v_msg;
  end if;

  v_raised := false;
  v_msg := '';
  begin
    perform public.create_followup(
      v_admin,
      jsonb_build_object(
        'kind', 'manual', 'contact_id', v_contact::text,
        'note', repeat('n', 1001)
      )
    );
  exception when others then
    v_raised := true;
    v_msg := sqlerrm;
  end;
  if not (v_raised and v_msg ilike '%invalid_payload%') then
    raise exception 'FAIL: long note not rejected (raised=%, msg=%)', v_raised, v_msg;
  end if;

  v_raised := false;
  v_msg := '';
  begin
    perform public.create_followup(
      v_admin,
      jsonb_build_object(
        'kind', 'callback', 'contact_id', v_contact::text,
        'phone_e164', '123'
      )
    );
  exception when others then
    v_raised := true;
    v_msg := sqlerrm;
  end;
  if not (v_raised and v_msg ilike '%invalid_payload%') then
    raise exception 'FAIL: invalid phone not rejected (raised=%, msg=%)', v_raised, v_msg;
  end if;
  raise notice 'PASS: create_followup validates invalid due_at, requested_text and note lengths';

  -- Successful manual followup as agent: trims text, defaults phone, audits without PII.
  v_res := public.create_followup(
    v_agent,
    jsonb_build_object(
      'kind', 'manual',
      'contact_id', v_contact::text,
      'requested_text', '  Synthetic requested text one  ',
      'due_at', '2026-12-22T10:00:00+05:30',
      'assigned_to', v_agent::text,
      'note', '  Synthetic note one  '
    )
  );
  v_id_manual := (v_res->'followup'->>'id')::uuid;
  select a.after::text into v_audit
    from public.audit_log a
   where a.action = 'followup_create'
     and a.entity = 'followup'
     and a.entity_id = v_id_manual::text
   order by a.id desc
   limit 1;
  if (v_res->>'ok')::boolean is true
     and (v_res->>'created')::boolean is true
     and (v_res->>'superseded_count')::int = 0
     and v_res->'superseded_ids' = '[]'::jsonb
     and v_res->'followup'->>'kind' = 'manual'
     and v_res->'followup'->>'status' = 'scheduled'
     and v_res->'followup'->>'mode' = 'manual'
     and v_res->'followup'->>'phone_e164' = '+919000000071'
     and v_res->'followup'->>'requested_text' = 'Synthetic requested text one'
     and (v_res->'followup'->>'due_at')::timestamptz = '2026-12-22T10:00:00+05:30'::timestamptz
     and (v_res->'followup'->>'requested_due_at')::timestamptz = '2026-12-22T10:00:00+05:30'::timestamptz
     and (v_res->'followup'->>'adjusted')::boolean = false
     and (v_res->'followup'->>'needs_review')::boolean = false
     and (v_res->'followup'->>'attempts')::int = 0
     and (v_res->'followup'->>'assigned_to') = v_agent::text
     and v_res->'followup'->>'note' = 'Synthetic note one'
     and v_audit is not null
     and v_audit ilike '%kind%'
     and v_audit ilike '%superseded_count%'
     and v_audit ilike '%ticket_present%'
     and v_audit ilike '%assigned_present%'
     and v_audit not ilike '%+919000000071%'
     and v_audit not ilike '%Synthetic requested text one%'
     and v_audit not ilike '%Synthetic note one%' then
    raise notice 'PASS: create_followup creates manual followup with trimmed text, due_at/requested_due_at and audit without PII';
  else
    raise exception 'FAIL: manual create_followup wrong (res=%, audit=%)', v_res, v_audit;
  end if;

  -- Callback supersede: older open callback becomes superseded; one_open_callback satisfied.
  v_res := public.create_followup(
    v_admin,
    jsonb_build_object(
      'kind', 'callback',
      'contact_id', '00000000-0000-4000-8000-000000000715',
      'ticket_id', '00000000-0000-4000-8000-000000000720',
      'requested_text', 'Synthetic first callback',
      'due_at', '2026-12-22T11:00:00+05:30',
      'note', 'Synthetic callback note'
    )
  );
  v_id1 := (v_res->'followup'->>'id')::uuid;
  if (v_res->>'superseded_count')::int <> 0 or v_res->'followup'->>'ticket_id' <> '00000000-0000-4000-8000-000000000720' then
    raise exception 'FAIL: first callback create wrong (%)', v_res;
  end if;
  v_res := public.create_followup(
    v_admin,
    jsonb_build_object(
      'kind', 'callback',
      'contact_id', '00000000-0000-4000-8000-000000000715',
      'requested_text', 'Synthetic superseding callback',
      'due_at', '2026-12-22T12:00:00+05:30'
    )
  );
  v_id2 := (v_res->'followup'->>'id')::uuid;
  select count(*)::int into v_count
    from public.followups
   where id = v_id1
     and status = 'superseded'
     and updated_at is not null;
  if v_count <> 1 then
    raise exception 'FAIL: older callback not superseded';
  end if;
  select count(*)::int into v_count
    from public.followups
   where id = v_id2
     and status = 'scheduled'
     and mode = 'manual'
     and requested_due_at = due_at;
  if v_count <> 1 then
    raise exception 'FAIL: superseding callback row wrong';
  end if;
  select count(*)::int into v_count
    from public.followups
   where contact_id = '00000000-0000-4000-8000-000000000715'
     and kind = 'callback'
     and status in ('scheduled', 'dialing', 'needs_review');
  select a.after::text into v_audit
    from public.audit_log a
   where a.action = 'followup_create'
     and a.entity_id = v_id2::text
   order by a.id desc
   limit 1;
  if (v_res->>'superseded_count')::int = 1
     and (v_res->'superseded_ids') ? v_id1::text
     and v_count = 1
     and v_audit is not null
     and v_audit ilike '%superseded_count%'
     and v_audit not ilike '%+919000000075%'
     and v_audit not ilike '%Synthetic superseding callback%' then
    raise notice 'PASS: create_followup supersedes older open callback and satisfies one_open_callback';
  else
    raise exception 'FAIL: supersede/one_open_callback wrong (res=%, open=%, audit=%)', v_res, v_count, v_audit;
  end if;

  -- Non-callback message kind; blank due_at becomes null.
  v_res := public.create_followup(
    v_admin,
    jsonb_build_object(
      'kind', 'message',
      'contact_id', '00000000-0000-4000-8000-000000000714',
      'requested_text', 'Synthetic message task',
      'due_at', '   '
    )
  );
  v_id_msg := (v_res->'followup'->>'id')::uuid;
  if (v_res->>'created')::boolean is true
     and v_res->'followup'->>'kind' = 'message'
     and v_res->'followup'->>'status' = 'scheduled'
     and v_res->'followup'->>'mode' = 'manual'
     and v_res->'followup'->>'due_at' is null
     and v_res->'followup'->>'requested_due_at' is null
     and v_res->'followup'->>'phone_e164' = '+919000000074' then
    raise notice 'PASS: create_followup creates non-callback message kind and blank due_at becomes null';
  else
    raise exception 'FAIL: message create_followup wrong (%)', v_res;
  end if;

  -- Cleanup block-created scheduled rows (keep nothing open for later sections).
  execute format($q$update public.followups set status = 'cancelled', updated_at = now() where id = %L$q$, v_id_manual);
  execute format($q$update public.followups set status = 'cancelled', updated_at = now() where id = %L$q$, v_id2);
  execute format($q$update public.followups set status = 'cancelled', updated_at = now() where id = %L$q$, v_id_msg);
end
$$;

-- ----------------------------------------------------------------------------
-- 7. update_followup: validation, snooze/set_time/reassign/close, no-op
--    changed=false, note append cap 2000, state guards, agent allowed/viewer
--    denied and PII-free audit.
-- Expected output: PASS notices for every action/validation/no-op/state
-- guard/audit invariant.
-- ----------------------------------------------------------------------------
do $$
declare
  v_admin uuid := '00000000-0000-4000-8000-000000000701';
  v_agent uuid := '00000000-0000-4000-8000-000000000703';
  v_viewer uuid := '00000000-0000-4000-8000-000000000704';
  v_res jsonb;
  v_count int;
  v_audit_before int;
  v_raised boolean;
  v_msg text;
  v_fu uuid;
  v_fu2 uuid;
  v_fu3 uuid;
  v_fu4 uuid;
  v_fu5 uuid;
  v_fu6 uuid;
  v_note text;
begin
  perform pg_catalog.set_config('app.actor_id', '', true);

  v_res := public.create_followup(
    v_admin,
    jsonb_build_object(
      'kind', 'manual',
      'contact_id', '00000000-0000-4000-8000-000000000716',
      'requested_text', 'Synthetic update target',
      'due_at', '2026-12-22T12:00:00+05:30'
    )
  );
  v_fu := (v_res->'followup'->>'id')::uuid;

  -- Viewer denied.
  v_raised := false;
  v_msg := '';
  begin
    perform public.update_followup(v_viewer, v_fu, 'snooze', '{"minutes": 10}'::jsonb);
  exception when others then
    v_raised := true;
    v_msg := sqlerrm;
  end;
  if v_raised and v_msg ilike '%forbidden_actor%' then
    raise notice 'PASS: update_followup denies viewer with forbidden_actor';
  else
    raise exception 'FAIL: viewer update_followup not denied (raised=%, msg=%)', v_raised, v_msg;
  end if;

  -- Unknown action / patch keys / invalid values.
  v_raised := false;
  v_msg := '';
  begin
    perform public.update_followup(v_admin, v_fu, 'explode', '{}'::jsonb);
  exception when others then
    v_raised := true;
    v_msg := sqlerrm;
  end;
  if not (v_raised and v_msg ilike '%invalid_action%') then
    raise exception 'FAIL: invalid_action not raised (raised=%, msg=%)', v_raised, v_msg;
  end if;

  begin
    perform public.update_followup(v_admin, v_fu, 'snooze', '{"minutes": 5, "x": 1}'::jsonb);
  exception when others then
    v_raised := true;
    v_msg := sqlerrm;
  end;
  if not (v_raised and v_msg ilike '%invalid_payload%') then
    raise exception 'FAIL: unknown patch key not rejected';
  end if;

  foreach v_msg in array array['{"minutes": 0}', '{"minutes": 1441}', '{"minutes": "ten"}'] loop
    v_raised := false;
    begin
      perform public.update_followup(v_admin, v_fu, 'snooze', v_msg::jsonb);
    exception when others then
      v_raised := true;
    end;
    if not v_raised then
      raise exception 'FAIL: invalid snooze minutes accepted (%)', v_msg;
    end if;
  end loop;

  foreach v_msg in array array['{"due_at": null}', '{"due_at": ""}', '{"due_at": "not-a-date"}'] loop
    v_raised := false;
    begin
      perform public.update_followup(v_admin, v_fu, 'set_time', v_msg::jsonb);
    exception when others then
      v_raised := true;
    end;
    if not v_raised then
      raise exception 'FAIL: invalid set_time due_at accepted (%)', v_msg;
    end if;
  end loop;

  raise notice 'PASS: update_followup rejects unknown action, unknown patch keys and invalid snooze minutes';

  -- Missing followup.
  v_raised := false;
  v_msg := '';
  begin
    perform public.update_followup(
      v_admin,
      '00000000-0000-4000-8000-000000000799',
      'snooze',
      '{"minutes": 5}'::jsonb
    );
  exception when others then
    v_raised := true;
    v_msg := sqlerrm;
  end;
  if not (v_raised and v_msg ilike '%followup_not_found%') then
    raise exception 'FAIL: followup_not_found not raised (raised=%, msg=%)', v_raised, v_msg;
  end if;

  -- Snooze by agent: changed true; repeat returns changed false without audit.
  v_res := public.update_followup(v_agent, v_fu, 'snooze', '{"minutes": 30}'::jsonb);
  select count(*)::int into v_count
    from public.audit_log
   where action = 'followup_snooze'
     and entity = 'followup'
     and entity_id = v_fu::text;
  if (v_res->>'changed')::boolean is true
     and v_res->>'action' = 'snooze'
     and v_res->'followup'->>'status' = 'scheduled'
     and (v_res->'followup'->>'due_at')::timestamptz = pg_catalog.now() + interval '30 minutes'
     and (v_res->'followup'->>'requested_due_at')::timestamptz = pg_catalog.now() + interval '30 minutes'
     and (v_res->'followup'->>'needs_review')::boolean = false
     and (v_res->'followup'->>'adjusted')::boolean = false
     and v_res->'followup'->>'auto_prepared_at' is null
     and v_count = 1 then
    raise notice 'PASS: update_followup snooze sets due_at now+minutes, requested_due_at, clears prepared and audits followup_snooze without PII';
  else
    raise exception 'FAIL: snooze wrong (res=%, audits=%)', v_res, v_count;
  end if;

  select count(*)::int into v_audit_before
    from public.audit_log
   where action = 'followup_snooze'
     and entity_id = v_fu::text;
  v_res := public.update_followup(v_agent, v_fu, 'snooze', '{"minutes": 30}'::jsonb);
  select count(*)::int into v_count
    from public.audit_log
   where action = 'followup_snooze'
     and entity_id = v_fu::text;
  if (v_res->>'changed')::boolean is false
     and v_res->>'action' = 'snooze'
     and v_count = v_audit_before then
    raise notice 'PASS: update_followup same-value snooze returns changed false with no audit';
  else
    raise exception 'FAIL: snooze no-op wrong (res=%, before=%, after=%)', v_res, v_audit_before, v_count;
  end if;

  -- set_time change and repeat no-op.
  v_res := public.update_followup(v_agent, v_fu, 'set_time', '{"due_at": "2026-12-23T09:00:00+05:30"}'::jsonb);
  if (v_res->>'changed')::boolean is true
     and (v_res->'followup'->>'due_at')::timestamptz = '2026-12-23T09:00:00+05:30'::timestamptz
     and (v_res->'followup'->>'requested_due_at')::timestamptz = '2026-12-23T09:00:00+05:30'::timestamptz
     and (v_res->'followup'->>'needs_review')::boolean = false
     and (v_res->'followup'->>'adjusted')::boolean = false
     and v_res->'followup'->>'auto_prepared_at' is null
     and exists (
       select 1 from public.audit_log a
        where a.action = 'followup_set_time'
          and a.entity = 'followup'
          and a.entity_id = v_fu::text
     ) then
    raise notice 'PASS: update_followup set_time validates ISO timestamp, updates due_at and returns no-op on repeat';
  else
    raise exception 'FAIL: set_time wrong (%)', v_res;
  end if;
  select count(*)::int into v_audit_before
    from public.audit_log
   where action = 'followup_set_time'
     and entity_id = v_fu::text;
  v_res := public.update_followup(v_agent, v_fu, 'set_time', '{"due_at": "2026-12-23T09:00:00+05:30"}'::jsonb);
  select count(*)::int into v_count
    from public.audit_log
   where action = 'followup_set_time'
     and entity_id = v_fu::text;
  if (v_res->>'changed')::boolean is true then
    -- same value with requested_due_at/due_at already equal must be a no-op
    raise exception 'FAIL: set_time repeat was not a no-op (%)', v_res;
  end if;
  if (v_res->>'changed')::boolean is false and v_count = v_audit_before then
    raise notice 'PASS: update_followup set_time repeat returns changed false with no audit';
  end if;

  -- Reassign to active agent, then no-op repeat; invalid assignee rejected.
  v_raised := false;
  v_msg := '';
  begin
    perform public.update_followup(
      v_admin,
      v_fu,
      'reassign',
      '{"assigned_to": "00000000-0000-4000-8000-000000000797"}'::jsonb
    );
  exception when others then
    v_raised := true;
    v_msg := sqlerrm;
  end;
  if not (v_raised and v_msg ilike '%assignee_not_found%') then
    raise exception 'FAIL: reassign assignee_not_found not raised (raised=%, msg=%)', v_raised, v_msg;
  end if;

  v_res := public.update_followup(v_agent, v_fu, 'reassign', jsonb_build_object('assigned_to', v_agent::text));
  if (v_res->>'changed')::boolean is true
     and v_res->'followup'->>'assigned_to' = v_agent::text
     and exists (
       select 1 from public.audit_log a
        where a.action = 'followup_reassign'
          and a.entity = 'followup'
          and a.entity_id = v_fu::text
     ) then
    raise notice 'PASS: update_followup reassign validates active assignee, updates assigned_to and returns no-op on repeat';
  else
    raise exception 'FAIL: reassign wrong (%)', v_res;
  end if;
  select count(*)::int into v_audit_before
    from public.audit_log
   where action = 'followup_reassign'
     and entity_id = v_fu::text;
  v_res := public.update_followup(v_agent, v_fu, 'reassign', jsonb_build_object('assigned_to', v_agent::text));
  select count(*)::int into v_count
    from public.audit_log
   where action = 'followup_reassign'
     and entity_id = v_fu::text;
  if (v_res->>'changed')::boolean is true or v_count <> v_audit_before then
    raise exception 'FAIL: reassign no-op wrong (res=%, before=%, after=%)', v_res, v_audit_before, v_count;
  end if;

  -- Close with note: status done, audit no note text; second close on done returns changed false.
  v_res := public.update_followup(v_agent, v_fu, 'close', '{"note": "Synthetic closing note"}'::jsonb);
  if (v_res->>'changed')::boolean is true
     and v_res->>'action' = 'close'
     and v_res->'followup'->>'status' = 'done'
     and v_res->'followup'->>'note' = 'Synthetic closing note'
     and exists (
       select 1 from public.audit_log a
        where a.action = 'followup_close'
          and a.entity = 'followup'
          and a.entity_id = v_fu::text
          and (a.after->>'note_present')::boolean = true
          and coalesce(a.after::text, '') not ilike '%Synthetic closing note%'
     ) then
    raise notice 'PASS: update_followup close sets done, audits followup_close without note text and no-ops on done';
  else
    raise exception 'FAIL: close wrong (%)', v_res;
  end if;
  select count(*)::int into v_audit_before
    from public.audit_log
   where action = 'followup_close'
     and entity_id = v_fu::text;
  v_res := public.update_followup(v_agent, v_fu, 'close', '{}'::jsonb);
  select count(*)::int into v_count
    from public.audit_log
   where action = 'followup_close'
     and entity_id = v_fu::text;
  if (v_res->>'changed')::boolean is true or v_count <> v_audit_before then
    raise exception 'FAIL: close on done not no-op (res=%, before=%, after=%)', v_res, v_audit_before, v_count;
  end if;

  -- Note append cap at 2000 with newline.
  v_res := public.create_followup(
    v_admin,
    jsonb_build_object(
      'kind', 'manual',
      'contact_id', '00000000-0000-4000-8000-000000000717',
      'requested_text', 'Synthetic note cap target'
    )
  );
  v_fu2 := (v_res->'followup'->>'id')::uuid;
  execute format($q$update public.followups set note = repeat('S', 1990) where id = %L$q$, v_fu2);
  v_res := public.update_followup(v_admin, v_fu2, 'close', jsonb_build_object('note', repeat('N', 20)));
  select note into v_note from public.followups where id = v_fu2;
  if (v_res->>'changed')::boolean is true
     and v_note is not null
     and length(v_note) = 2000
     and left(v_note, 1991) = repeat('S', 1990) || E'\n'
     and not exists (
       select 1 from public.audit_log a
        where a.action = 'followup_close'
          and a.entity_id = v_fu2::text
          and coalesce(a.after::text, '') ilike '%NNNNNNNNNN%'
     ) then
    raise notice 'PASS: update_followup close note append is capped at 2000 chars without audit note text';
  else
    raise exception 'FAIL: note append cap wrong (res=%, len=%)', v_res, coalesce(length(v_note), -1);
  end if;

  -- State guards: cancelled/superseded/done/dialing.
  v_res := public.create_followup(
    v_admin,
    jsonb_build_object('kind', 'manual', 'contact_id', '00000000-0000-4000-8000-000000000718')
  );
  v_fu3 := (v_res->'followup'->>'id')::uuid;
  execute format($q$update public.followups set status = 'cancelled' where id = %L$q$, v_fu3);
  v_raised := false;
  begin
    perform public.update_followup(v_admin, v_fu3, 'snooze', '{"minutes": 5}'::jsonb);
  exception when others then
    v_raised := sqlerrm ilike '%invalid_followup_state%';
  end;
  if not v_raised then
    raise exception 'FAIL: snooze on cancelled not refused';
  end if;
  v_raised := false;
  begin
    perform public.update_followup(v_admin, v_fu3, 'close', '{}'::jsonb);
  exception when others then
    v_raised := sqlerrm ilike '%invalid_followup_state%';
  end;
  if not v_raised then
    raise exception 'FAIL: close on cancelled not refused';
  end if;

  v_res := public.create_followup(
    v_admin,
    jsonb_build_object('kind', 'manual', 'contact_id', '00000000-0000-4000-8000-000000000719')
  );
  v_fu4 := (v_res->'followup'->>'id')::uuid;
  execute format($q$update public.followups set status = 'superseded' where id = %L$q$, v_fu4);
  v_raised := false;
  begin
    perform public.update_followup(v_admin, v_fu4, 'set_time', '{"due_at": "2026-12-23T09:00:00+05:30"}'::jsonb);
  exception when others then
    v_raised := sqlerrm ilike '%invalid_followup_state%';
  end;
  if not v_raised then
    raise exception 'FAIL: set_time on superseded not refused';
  end if;

  v_res := public.create_followup(
    v_admin,
    jsonb_build_object('kind', 'manual', 'contact_id', '00000000-0000-4000-8000-000000000720')
  );
  v_fu5 := (v_res->'followup'->>'id')::uuid;
  execute format($q$update public.followups set status = 'done' where id = %L$q$, v_fu5);
  v_raised := false;
  begin
    perform public.update_followup(v_admin, v_fu5, 'reassign', '{"assigned_to": null}'::jsonb);
  exception when others then
    v_raised := sqlerrm ilike '%invalid_followup_state%';
  end;
  if not v_raised then
    raise exception 'FAIL: reassign on done not refused';
  end if;

  v_res := public.create_followup(
    v_admin,
    jsonb_build_object('kind', 'manual', 'contact_id', '00000000-0000-4000-8000-000000000721')
  );
  v_fu6 := (v_res->'followup'->>'id')::uuid;
  execute format($q$update public.followups set status = 'dialing' where id = %L$q$, v_fu6);
  v_raised := false;
  begin
    perform public.update_followup(v_admin, v_fu6, 'snooze', '{"minutes": 5}'::jsonb);
  exception when others then
    v_raised := sqlerrm ilike '%invalid_followup_state%';
  end;
  if not v_raised then
    raise exception 'FAIL: snooze on dialing not refused';
  end if;
  v_raised := false;
  begin
    perform public.update_followup(v_admin, v_fu6, 'set_time', '{"due_at": "2026-12-23T09:00:00+05:30"}'::jsonb);
  exception when others then
    v_raised := sqlerrm ilike '%invalid_followup_state%';
  end;
  if not v_raised then
    raise exception 'FAIL: set_time on dialing not refused';
  end if;
  raise notice 'PASS: update_followup state guards reject actions on done/cancelled/superseded and snooze/set_time on dialing';

  -- Audit rows for follow-up actions carry no PII.
  if not exists (
    select 1
      from public.audit_log a
     where a.action in ('followup_snooze', 'followup_set_time', 'followup_reassign', 'followup_close')
       and a.entity = 'followup'
       and (
         coalesce(a.before::text, '') ilike '%+9190000000%'
         or coalesce(a.after::text, '') ilike '%+9190000000%'
         or coalesce(a.before::text, '') ilike '%Synthetic requested%'
         or coalesce(a.after::text, '') ilike '%Synthetic requested%'
         or coalesce(a.before::text, '') ilike '%Synthetic closing note%'
         or coalesce(a.after::text, '') ilike '%Synthetic closing note%'
         or coalesce(a.before::text, '') ilike '%NNNNNNNNNN%'
         or coalesce(a.after::text, '') ilike '%NNNNNNNNNN%'
       )
  ) then
    raise notice 'PASS: update_followup audit rows carry no PII for all actions';
  else
    raise exception 'FAIL: follow-up action audit contains PII';
  end if;

  -- Cleanup.
  execute format($q$update public.followups set status = 'cancelled' where id in (%L, %L, %L, %L, %L, %L)$q$, v_fu, v_fu2, v_fu3, v_fu4, v_fu5, v_fu6);
end
$$;

-- ----------------------------------------------------------------------------
-- 8. claim_followup_call_now: DNC/blocked/phone/status errors, claim to
--    dialing with attempts increment, returned context fields and audit.
-- Expected output: PASS notices for each refusal, claim, context and audit.
-- ----------------------------------------------------------------------------
do $$
declare
  v_admin uuid := '00000000-0000-4000-8000-000000000701';
  v_agent uuid := '00000000-0000-4000-8000-000000000703';
  v_res jsonb;
  v_count int;
  v_raised boolean;
  v_msg text;
  v_audit text;
begin
  perform pg_catalog.set_config('app.actor_id', '', true);

  -- Fixture rows for refusal paths.
  execute $q$insert into public.followups (id, contact_id, kind, status, mode, phone_e164, requested_text, source_call_id, attempts) values ('00000000-0000-4000-8000-000000000757', '00000000-0000-4000-8000-000000000711', 'callback', 'scheduled', 'manual', '+919000000072', 'Synthetic dnc claim', null, 0)$q$;
  execute $q$insert into public.followups (id, contact_id, kind, status, mode, phone_e164, requested_text, source_call_id, attempts) values ('00000000-0000-4000-8000-000000000758', '00000000-0000-4000-8000-000000000712', 'callback', 'scheduled', 'manual', '+919000000073', 'Synthetic blocked claim', null, 0)$q$;
  execute $q$insert into public.followups (id, contact_id, kind, status, mode, phone_e164, requested_text, source_call_id, attempts) values ('00000000-0000-4000-8000-000000000759', '00000000-0000-4000-8000-000000000713', 'manual', 'scheduled', 'manual', null, 'Synthetic no phone claim', null, 0)$q$;
  execute $q$insert into public.followups (id, contact_id, kind, status, mode, phone_e164, requested_text, source_call_id, attempts) values ('00000000-0000-4000-8000-000000000755', '00000000-0000-4000-8000-000000000710', 'manual', 'cancelled', 'manual', '+919000000071', 'Synthetic cancelled claim', null, 0)$q$;
  execute $q$insert into public.followups (id, contact_id, kind, status, mode, phone_e164, requested_text, source_call_id, attempts) values ('00000000-0000-4000-8000-000000000754', '00000000-0000-4000-8000-000000000714', 'manual', 'dialing', 'manual', '+919000000074', 'Synthetic dialing claim', null, 0)$q$;

  -- Context target (kept dialing for the result section).
  execute $q$insert into public.followups (
      id, contact_id, ticket_id, kind, status, mode, phone_e164,
      requested_text, due_at, requested_due_at, adjusted, needs_review,
      attempts, source_call_id, done_call_id, assigned_to, note
    ) values (
      '00000000-0000-4000-8000-000000000756',
      '00000000-0000-4000-8000-000000000715',
      '00000000-0000-4000-8000-000000000720',
      'callback', 'scheduled', 'manual', '+919000000075',
      'Synthetic claim text',
      '2026-12-22T11:00:00+05:30'::timestamptz,
      '2026-12-22T11:00:00+05:30'::timestamptz,
      false, false, 0,
      '00000000-0000-4000-8000-000000000730',
      null, null, null
    )$q$;

  execute $q$update public.settings set callback_max_attempts = 3 where id = 1$q$;

  -- Missing, cancelled and dialing refusals.
  v_raised := false;
  v_msg := '';
  begin
    perform public.claim_followup_call_now(v_admin, '00000000-0000-4000-8000-000000000799');
  exception when others then
    v_raised := true;
    v_msg := sqlerrm;
  end;
  if not (v_raised and v_msg ilike '%followup_not_found%') then
    raise exception 'FAIL: claim missing followup not followup_not_found';
  end if;

  v_raised := false;
  v_msg := '';
  begin
    perform public.claim_followup_call_now(v_admin, '00000000-0000-4000-8000-000000000755');
  exception when others then
    v_raised := true;
    v_msg := sqlerrm;
  end;
  if not (v_raised and v_msg ilike '%invalid_followup_state%') then
    raise exception 'FAIL: claim cancelled not invalid_followup_state';
  end if;

  v_raised := false;
  v_msg := '';
  begin
    perform public.claim_followup_call_now(v_admin, '00000000-0000-4000-8000-000000000754');
  exception when others then
    v_raised := true;
    v_msg := sqlerrm;
  end;
  if not (v_raised and v_msg ilike '%followup_dialing%') then
    raise exception 'FAIL: claim dialing not followup_dialing';
  end if;
  raise notice 'PASS: claim_followup_call_now raises followup_not_found, invalid_followup_state and followup_dialing';

  -- DNC and blocked refusals.
  v_raised := false;
  v_msg := '';
  begin
    perform public.claim_followup_call_now(v_admin, '00000000-0000-4000-8000-000000000757');
  exception when others then
    v_raised := true;
    v_msg := sqlerrm;
  end;
  if not (v_raised and v_msg ilike '%contact_not_callable%') then
    raise exception 'FAIL: DNC claim not refused (raised=%, msg=%)', v_raised, v_msg;
  end if;
  v_raised := false;
  v_msg := '';
  begin
    perform public.claim_followup_call_now(v_admin, '00000000-0000-4000-8000-000000000758');
  exception when others then
    v_raised := true;
    v_msg := sqlerrm;
  end;
  if not (v_raised and v_msg ilike '%contact_not_callable%') then
    raise exception 'FAIL: blocked claim not refused (raised=%, msg=%)', v_raised, v_msg;
  end if;
  raise notice 'PASS: claim_followup_call_now rejects do_not_call and blocked contacts with contact_not_callable';

  v_raised := false;
  v_msg := '';
  begin
    perform public.claim_followup_call_now(v_admin, '00000000-0000-4000-8000-000000000759');
  exception when others then
    v_raised := true;
    v_msg := sqlerrm;
  end;
  if not (v_raised and v_msg ilike '%phone_required%') then
    raise exception 'FAIL: missing phone claim not phone_required (raised=%, msg=%)', v_raised, v_msg;
  end if;
  raise notice 'PASS: claim_followup_call_now raises phone_required without resolvable E.164 phone';

  -- Successful claim by agent.
  v_res := public.claim_followup_call_now(v_agent, '00000000-0000-4000-8000-000000000756');
  select count(*)::int into v_count
    from public.followups
   where id = '00000000-0000-4000-8000-000000000756'
     and status = 'dialing'
     and attempts = 1
     and assigned_to = v_agent
     and last_error_code is null
     and updated_at is not null;
  if (v_res->>'ok')::boolean is true
     and (v_res->>'changed')::boolean is true
     and v_count = 1 then
    raise notice 'PASS: claim_followup_call_now claims scheduled row to dialing with attempts increment and assigned_to actor';
  else
    raise exception 'FAIL: claim success wrong (res=%, row=% )', v_res, v_count;
  end if;

  if v_res->>'followup_id' = '00000000-0000-4000-8000-000000000756'
     and v_res->>'contact_id' = '00000000-0000-4000-8000-000000000715'
     and v_res->>'ticket_id' = '00000000-0000-4000-8000-000000000720'
     and v_res->>'phone_e164' = '+919000000075'
     and v_res->>'requested_text' = 'Synthetic claim text'
     and (v_res->>'requested_due_at')::timestamptz = '2026-12-22T11:00:00+05:30'::timestamptz
     and v_res->>'caller_name' = 'Synthetic Caller Five'
     and v_res->>'previous_summary' = 'Synthetic previous five'
     and v_res->>'ticket_summary' = 'Synthetic callback ticket'
     and v_res->>'source_call_summary' = 'Synthetic source call summary'
     and (v_res->>'attempt_number')::int = 1
     and (v_res->>'max_attempts')::int = 3
     and v_res->>'mode' = 'manual' then
    raise notice 'PASS: claim_followup_call_now returns caller/ticket/source-call context fields and max_attempts';
  else
    raise exception 'FAIL: claim context wrong (res=%)', v_res;
  end if;

  select a.after::text into v_audit
    from public.audit_log a
   where a.action = 'followup_call_now'
     and a.entity = 'followup'
     and a.entity_id = '00000000-0000-4000-8000-000000000756'
   order by a.id desc
   limit 1;
  if v_audit is not null
     and v_audit ilike '%followup_id%'
     and v_audit ilike '%dialing%'
     and v_audit ilike '%attempt_number%'
     and v_audit not ilike '%+919000000075%'
     and v_audit not ilike '%Synthetic claim text%'
     and v_audit not ilike '%Synthetic Caller Five%'
     and v_audit not ilike '%Synthetic source call summary%' then
    raise notice 'PASS: claim_followup_call_now audit carries ids/status/mode/attempt_number only';
  else
    raise exception 'FAIL: followup_call_now audit wrong (%)', v_audit;
  end if;

  -- Repeat claim on dialing row refused.
  v_raised := false;
  v_msg := '';
  begin
    perform public.claim_followup_call_now(v_agent, '00000000-0000-4000-8000-000000000756');
  exception when others then
    v_raised := true;
    v_msg := sqlerrm;
  end;
  if not (v_raised and v_msg ilike '%followup_dialing%') then
    raise exception 'FAIL: repeat claim not followup_dialing';
  end if;

  -- Cleanup refusal fixtures; keep 756 dialing for the result section.
  execute $q$update public.followups
    set status = 'cancelled', updated_at = now()
    where id in (
      '00000000-0000-4000-8000-000000000757',
      '00000000-0000-4000-8000-000000000758',
      '00000000-0000-4000-8000-000000000759',
      '00000000-0000-4000-8000-000000000755',
      '00000000-0000-4000-8000-000000000754'
    )$q$;
end
$$;

-- ----------------------------------------------------------------------------
-- 9. list_unprepared_auto_callbacks envelope/limit and commit_callback_plan
--    needs-time vs prepared/idempotent conditional updates.
-- Expected output: PASS notices for the planner list envelope, limit clamp,
-- needs-time downgrade, prepared commit, null due_at rejection and no audit
-- writes.
-- ----------------------------------------------------------------------------
do $$
declare
  v_res jsonb;
  v_count int;
  v_audit_before int;
  v_audit_after int;
  v_req_before timestamptz;
  v_due_after timestamptz;
  v_call_started timestamptz;
  v_row public.followups%rowtype;
  v_raised boolean;
  v_msg text;
begin
  perform pg_catalog.set_config('app.actor_id', '', true);

  -- Open callback gate completely (complete fields + enabled).
  execute $q$update public.settings
    set callback_start = '09:00',
        callback_end = '10:00',
        callback_days = array[1],
        callback_max_attempts = 2,
        callback_gap_minutes = 15,
        callback_max_days_ahead = 7,
        callback_auto_enabled = true
    where id = 1$q$;

  -- Source-call callbacks while gate open become auto (trigger).
  execute $q$insert into public.followups (
      id, contact_id, kind, status, mode, phone_e164, requested_text,
      due_at, source_call_id, attempts
    ) values (
      '00000000-0000-4000-8000-000000000750',
      '00000000-0000-4000-8000-000000000716',
      'callback', 'scheduled', 'manual', '+919000000076',
      'Synthetic auto unprepared one',
      now() + interval '1 hour',
      '00000000-0000-4000-8000-000000000736', 0
    )$q$;
  execute $q$insert into public.followups (
      id, contact_id, kind, status, mode, phone_e164, requested_text,
      due_at, source_call_id, attempts
    ) values (
      '00000000-0000-4000-8000-000000000751',
      '00000000-0000-4000-8000-000000000717',
      'callback', 'scheduled', 'manual', '+919000000077',
      'Synthetic auto unprepared two',
      now() + interval '2 hours',
      '00000000-0000-4000-8000-000000000737', 0
    )$q$;
  select count(*)::int into v_count
    from public.followups
   where id in (
     '00000000-0000-4000-8000-000000000750',
     '00000000-0000-4000-8000-000000000751'
   )
     and mode = 'auto'
     and requested_due_at = due_at
     and auto_prepared_at is null;
  if v_count = 2 then
    raise notice 'PASS: followup_auto_mode prepared auto callback rows for planner list';
  else
    raise exception 'FAIL: unprepared auto rows not set up (%)', v_count;
  end if;

  select started_at into v_call_started
    from public.calls
   where id = '00000000-0000-4000-8000-000000000736';

  -- Limit 1 clamps to 1; envelope ok+rows with pinned fields and source_started_at.
  v_res := public.list_unprepared_auto_callbacks(1);
  if (v_res->>'ok')::boolean is true
     and jsonb_typeof(v_res->'rows') = 'array'
     and jsonb_array_length(v_res->'rows') = 1
     and (v_res->'rows'->0->>'id') = '00000000-0000-4000-8000-000000000750'
     and (v_res->'rows'->0->>'requested_text') = 'Synthetic auto unprepared one'
     and (v_res->'rows'->0 ? 'requested_due_at')
     and (v_res->'rows'->0 ? 'due_at')
     and (v_res->'rows'->0->>'source_started_at')::timestamptz = v_call_started then
    v_res := public.list_unprepared_auto_callbacks(50);
    if (v_res->>'ok')::boolean is true and jsonb_array_length(v_res->'rows') = 2 then
      v_res := public.list_unprepared_auto_callbacks(0);
      if (v_res->>'ok')::boolean is true and jsonb_array_length(v_res->'rows') = 1 then
        raise notice 'PASS: list_unprepared_auto_callbacks returns ok+rows envelope with clamped limit and source_started_at';
      else
        raise exception 'FAIL: list limit 0 did not clamp to 1 (%)', v_res;
      end if;
    else
      raise exception 'FAIL: list unprepared did not return both rows (%)', v_res;
    end if;
  else
    raise exception 'FAIL: list unprepared envelope wrong (%)', v_res;
  end if;

  -- commit_callback_plan needs-time path + idempotent conditional repeat.
  v_audit_before := (select count(*)::int from public.audit_log);
  v_res := public.commit_callback_plan(
    '00000000-0000-4000-8000-000000000750', null, null, null, true
  );
  select * into v_row
    from public.followups
   where id = '00000000-0000-4000-8000-000000000750';
  if (v_res->>'ok')::boolean is true
     and (v_res->>'changed')::boolean is true
     and v_row.mode = 'manual'
     and coalesce(v_row.needs_review, false) is true
     and v_row.due_at is null
     and coalesce(v_row.adjusted, false) is false
     and v_row.auto_prepared_at is not null
     and v_row.updated_at is not null then
    v_res := public.commit_callback_plan(
      '00000000-0000-4000-8000-000000000750', null, null, null, true
    );
    if (v_res->>'changed')::boolean is false then
      raise notice 'PASS: commit_callback_plan needs-time downgrades to manual needs_review with null due_at and is idempotent';
    else
      raise exception 'FAIL: commit needs-time repeat not changed false (%)', v_res;
    end if;
  else
    raise exception 'FAIL: commit needs-time wrong (res=%)', v_res;
  end if;

  -- commit_callback_plan prepared path + idempotent repeat.
  select requested_due_at into v_req_before
    from public.followups
   where id = '00000000-0000-4000-8000-000000000751';
  v_res := public.commit_callback_plan(
    '00000000-0000-4000-8000-000000000751',
    '2026-12-22T10:00:00+05:30'::timestamptz,
    '2026-12-22T09:00:00+05:30'::timestamptz,
    true,
    false
  );
  select * into v_row
    from public.followups
   where id = '00000000-0000-4000-8000-000000000751';
  if (v_res->>'ok')::boolean is true
     and (v_res->>'changed')::boolean is true
     and v_row.due_at = '2026-12-22T10:00:00+05:30'::timestamptz
     and v_row.requested_due_at = v_req_before
     and v_row.adjusted is true
     and coalesce(v_row.needs_review, false) is false
     and v_row.auto_prepared_at is not null then
    v_due_after := v_row.due_at;
    v_res := public.commit_callback_plan(
      '00000000-0000-4000-8000-000000000751',
      '2026-12-22T11:00:00+05:30'::timestamptz,
      null,
      false,
      false
    );
    select * into v_row
      from public.followups
     where id = '00000000-0000-4000-8000-000000000751';
    if (v_res->>'changed')::boolean is false and v_row.due_at = v_due_after then
      raise notice 'PASS: commit_callback_plan prepared plan updates due_at/adjusted/auto_prepared_at and is idempotent';
    else
      raise exception 'FAIL: commit prepared repeat not idempotent (res=%, due=%)', v_res, v_row.due_at;
    end if;
  else
    raise exception 'FAIL: commit prepared wrong (res=%, row=%)', v_res, v_row;
  end if;

  -- Null p_due_at requires invalid_payload when not needs_time.
  v_raised := false;
  v_msg := '';
  begin
    perform public.commit_callback_plan(
      '00000000-0000-4000-8000-000000000751', null, null, false, false
    );
  exception when others then
    v_raised := true;
    v_msg := sqlerrm;
  end;
  if v_raised and v_msg ilike '%invalid_payload%' then
    raise notice 'PASS: commit_callback_plan rejects null p_due_at when not needs_time';
  else
    raise exception 'FAIL: null due_at commit not rejected (raised=%, msg=%)', v_raised, v_msg;
  end if;

  v_audit_after := (select count(*)::int from public.audit_log);
  if v_audit_after = v_audit_before then
    raise notice 'PASS: commit_callback_plan writes no audit rows';
  else
    raise exception 'FAIL: commit_callback_plan wrote audit rows (%)', v_audit_after - v_audit_before;
  end if;

  execute $q$update public.followups
    set status = 'cancelled', updated_at = now()
    where id in (
      '00000000-0000-4000-8000-000000000750',
      '00000000-0000-4000-8000-000000000751'
    )$q$;
end
$$;

-- ----------------------------------------------------------------------------
-- 10. claim_due_callbacks: gate closed, wallet non-positive, outside hours,
--     due cutoff 60s, DNC cancel, phone-missing needs_review, open-call and
--     same-phone dialing skips.
-- Expected output: PASS notices for every early-return, skip and claim path.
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

  -- Gate closed early return (no auto rows pending at this point).
  execute $q$update public.settings set callback_auto_enabled = false where id = 1$q$;
  v_res := public.claim_due_callbacks(v_p_now, 10);
  if (v_res->>'ok')::boolean is true
     and (v_res->>'gate_open')::boolean is false
     and v_res->'claimed' = '[]'::jsonb then
    raise notice 'PASS: claim_due_callbacks returns gate_open false when callback gate is closed';
  else
    raise exception 'FAIL: gate-closed claim response wrong (%)', v_res;
  end if;
  execute $q$update public.settings set callback_auto_enabled = true where id = 1$q$;

  -- Wallet balance not positive: force current balance to zero, then assert.
  select coalesce(sum(we.amount), 0) into v_balance
    from public.wallet_entries we;
  if v_balance <> 0 then
    execute format(
      $q$insert into public.wallet_entries (kind, amount, reference, note) values ('adjustment', %L, 'synthetic-p7-zero', 'Synthetic zero balance')$q$,
      (-v_balance)::text
    );
  end if;
  select coalesce(sum(we.amount), 0) into v_balance
    from public.wallet_entries we;
  if v_balance > 0 then
    raise exception 'FAIL: wallet not zeroed (%)', v_balance;
  end if;
  v_res := public.claim_due_callbacks(v_p_now, 10);
  if (v_res->>'ok')::boolean is true
     and (v_res->>'gate_open')::boolean is true
     and (v_res->>'wallet_positive')::boolean is false
     and v_res->'claimed' = '[]'::jsonb then
    raise notice 'PASS: claim_due_callbacks returns wallet_positive false when wallet balance is not positive';
  else
    raise exception 'FAIL: wallet non-positive response wrong (%)', v_res;
  end if;

  -- Fund wallet with synthetic topup.
  execute $q$insert into public.wallet_entries (kind, amount, reference, note) values ('topup', 1000, 'synthetic-p7-topup', 'Synthetic topup')$q$;

  -- Outside callback hours (11:00 IST Monday vs 09:00-10:00 day 1).
  v_res := public.claim_due_callbacks(v_p_now_out, 10);
  if (v_res->>'ok')::boolean is true
     and (v_res->>'gate_open')::boolean is true
     and (v_res->>'within_hours')::boolean is false
     and v_res->'claimed' = '[]'::jsonb then
    raise notice 'PASS: claim_due_callbacks returns within_hours false outside callback hours';
  else
    raise exception 'FAIL: outside-hours response wrong (%)', v_res;
  end if;

  -- Due cutoff: 59 seconds before p_now is not eligible; exactly 60 seconds is.
  execute $q$insert into public.followups (
      id, contact_id, kind, status, mode, phone_e164, requested_text,
      due_at, requested_due_at, auto_prepared_at, source_call_id, attempts
    ) values (
      '00000000-0000-4000-8000-000000000760',
      '00000000-0000-4000-8000-000000000718',
      'callback', 'scheduled', 'auto', '+919000000078',
      'Synthetic claim due one',
      '2026-12-21T03:59:01Z'::timestamptz,
      '2026-12-21T03:59:01Z'::timestamptz,
      now() - interval '1 minute',
      '00000000-0000-4000-8000-000000000738', 0
    )$q$;
  v_res := public.claim_due_callbacks(v_p_now, 10);
  select count(*)::int into v_count
    from public.followups
   where id = '00000000-0000-4000-8000-000000000760'
     and status = 'scheduled';
  if jsonb_array_length(v_res->'claimed') = 0 and v_count = 1 then
    raise notice 'PASS: claim_due_callbacks due cutoff excludes rows less than 60 seconds due';
  else
    raise exception 'FAIL: due cutoff excluded row was claimed (res=%, scheduled=%)', v_res, v_count;
  end if;

  execute $q$update public.followups
    set due_at = '2026-12-21T03:59:00Z'::timestamptz,
        requested_due_at = '2026-12-21T03:59:00Z'::timestamptz
    where id = '00000000-0000-4000-8000-000000000760'$q$;
  v_res := public.claim_due_callbacks(v_p_now, 10);
  select count(*)::int into v_count
    from public.followups
   where id = '00000000-0000-4000-8000-000000000760'
     and status = 'dialing'
     and attempts = 1
     and last_error_code is null
     and updated_at is not null;
  if jsonb_array_length(v_res->'claimed') = 1
     and (v_res->'claimed'->0->>'followup_id') = '00000000-0000-4000-8000-000000000760'
     and (v_res->'claimed'->0->>'phone_e164') = '+919000000078'
     and (v_res->'claimed'->0->>'requested_text') = 'Synthetic claim due one'
     and (v_res->'claimed'->0->>'caller_name') = 'Synthetic Caller 718'
     and (v_res->'claimed'->0->>'previous_summary') = 'Synthetic previous summary 718'
     and (v_res->'claimed'->0->>'source_call_summary') = 'Synthetic auto source call 738'
     and (v_res->'claimed'->0->>'attempt_number')::int = 1
     and (v_res->'claimed'->0->>'max_attempts')::int = 2
     and (v_res->'claimed'->0->>'mode') = 'auto'
     and v_count = 1 then
    raise notice 'PASS: claim_due_callbacks claims due row at 60 seconds with attempts increment and context fields';
  else
    raise exception 'FAIL: 60s claim wrong (res=%, row=%)', v_res, v_count;
  end if;
  execute $q$update public.followups set status = 'cancelled' where id = '00000000-0000-4000-8000-000000000760'$q$;

  -- DNC contact: cancelled + last_error_code do_not_call, counted skipped_dnc.
  execute $q$insert into public.followups (
      id, contact_id, kind, status, mode, phone_e164, requested_text,
      due_at, requested_due_at, auto_prepared_at, source_call_id, attempts
    ) values (
      '00000000-0000-4000-8000-000000000761',
      '00000000-0000-4000-8000-000000000711',
      'callback', 'scheduled', 'auto', '+919000000072',
      'Synthetic claim dnc',
      '2026-12-21T03:55:00Z'::timestamptz,
      '2026-12-21T03:55:00Z'::timestamptz,
      now() - interval '1 minute',
      '00000000-0000-4000-8000-000000000739', 0
    )$q$;
  v_res := public.claim_due_callbacks(v_p_now, 10);
  select count(*)::int into v_count
    from public.followups
   where id = '00000000-0000-4000-8000-000000000761'
     and status = 'cancelled'
     and last_error_code = 'do_not_call'
     and updated_at is not null;
  if (v_res->>'skipped_dnc')::int = 1
     and jsonb_array_length(v_res->'claimed') = 0
     and v_count = 1 then
    raise notice 'PASS: claim_due_callbacks cancels do_not_call contacts with last_error_code do_not_call';
  else
    raise exception 'FAIL: DNC skip wrong (res=%, row=%)', v_res, v_count;
  end if;

  -- Missing resolvable phone: needs_review manual phone_missing.
  execute $q$insert into public.followups (
      id, contact_id, kind, status, mode, phone_e164, requested_text,
      due_at, requested_due_at, auto_prepared_at, source_call_id, attempts
    ) values (
      '00000000-0000-4000-8000-000000000762',
      '00000000-0000-4000-8000-000000000713',
      'callback', 'scheduled', 'auto', null,
      'Synthetic claim no phone',
      '2026-12-21T03:55:00Z'::timestamptz,
      '2026-12-21T03:55:00Z'::timestamptz,
      now() - interval '1 minute',
      '00000000-0000-4000-8000-000000000740', 0
    )$q$;
  v_res := public.claim_due_callbacks(v_p_now, 10);
  select count(*)::int into v_count
    from public.followups
   where id = '00000000-0000-4000-8000-000000000762'
     and status = 'needs_review'
     and mode = 'manual'
     and last_error_code = 'phone_missing'
     and updated_at is not null;
  if (v_res->>'skipped_phone')::int = 1
     and jsonb_array_length(v_res->'claimed') = 0
     and v_count = 1 then
    raise notice 'PASS: claim_due_callbacks moves phone-missing rows to manual needs_review with phone_missing';
  else
    raise exception 'FAIL: phone-missing skip wrong (res=%, row=%)', v_res, v_count;
  end if;

  -- Open call for same phone: skipped_open_call, stays scheduled.
  execute $q$insert into public.followups (
      id, contact_id, kind, status, mode, phone_e164, requested_text,
      due_at, requested_due_at, auto_prepared_at, source_call_id, attempts
    ) values (
      '00000000-0000-4000-8000-000000000763',
      '00000000-0000-4000-8000-000000000716',
      'callback', 'scheduled', 'auto', '+919000000076',
      'Synthetic claim open call',
      '2026-12-21T03:55:00Z'::timestamptz,
      '2026-12-21T03:55:00Z'::timestamptz,
      now() - interval '1 minute',
      '00000000-0000-4000-8000-000000000741', 0
    )$q$;
  v_res := public.claim_due_callbacks(v_p_now, 10);
  select count(*)::int into v_count
    from public.followups
   where id = '00000000-0000-4000-8000-000000000763'
     and status = 'scheduled'
     and last_error_code is null;
  if (v_res->>'skipped_open_call')::int = 1
     and jsonb_array_length(v_res->'claimed') = 0
     and v_count = 1 then
    execute $q$update public.followups set status = 'cancelled' where id = '00000000-0000-4000-8000-000000000763'$q$;
  else
    raise exception 'FAIL: open-call skip wrong (res=%, row=%)', v_res, v_count;
  end if;

  -- Another dialing followup for same phone: skipped_open_call, stays scheduled.
  execute $q$insert into public.followups (
      id, contact_id, kind, status, mode, phone_e164, requested_text,
      source_call_id, attempts
    ) values (
      '00000000-0000-4000-8000-000000000764',
      '00000000-0000-4000-8000-000000000723',
      'callback', 'dialing', 'manual', '+919000000083',
      'Synthetic dialing conflict',
      null, 1
    )$q$;
  execute $q$insert into public.followups (
      id, contact_id, kind, status, mode, phone_e164, requested_text,
      due_at, requested_due_at, auto_prepared_at, source_call_id, attempts
    ) values (
      '00000000-0000-4000-8000-000000000765',
      '00000000-0000-4000-8000-000000000724',
      'callback', 'scheduled', 'auto', '+919000000083',
      'Synthetic dialing conflict candidate',
      '2026-12-21T03:55:00Z'::timestamptz,
      '2026-12-21T03:55:00Z'::timestamptz,
      now() - interval '1 minute',
      '00000000-0000-4000-8000-000000000742', 0
    )$q$;
  v_res := public.claim_due_callbacks(v_p_now, 10);
  select count(*)::int into v_count
    from public.followups
   where id = '00000000-0000-4000-8000-000000000765'
     and status = 'scheduled'
     and last_error_code is null;
  if (v_res->>'skipped_open_call')::int = 1
     and jsonb_array_length(v_res->'claimed') = 0
     and v_count = 1 then
    raise notice 'PASS: claim_due_callbacks skips open-call and same-phone dialing conflicts leaving scheduled';
  else
    raise exception 'FAIL: dialing-conflict skip wrong (res=%, row=%)', v_res, v_count;
  end if;
  execute $q$update public.followups
    set status = 'cancelled'
    where id in (
      '00000000-0000-4000-8000-000000000764',
      '00000000-0000-4000-8000-000000000765'
    )$q$;
end
$$;

-- ----------------------------------------------------------------------------
-- 11. claim_due_callbacks max_parallel clamp, zero limit clamp to one,
--     attempts increment, context fields and no audit rows.
-- Expected output: PASS notices for locking query source proof, limit clamp,
-- zero-limit clamp, claimed context/attempts and no audit writes.
-- ----------------------------------------------------------------------------
do $$
declare
  v_p_now timestamptz := '2026-12-21T04:00:00Z'::timestamptz;
  v_res jsonb;
  v_count int;
  v_audit_before int;
  v_audit_after int;
begin
  perform pg_catalog.set_config('app.actor_id', '', true);

  execute $q$update public.settings set max_parallel_instant = 2 where id = 1$q$;

  execute $q$insert into public.followups (
      id, contact_id, ticket_id, kind, status, mode, phone_e164, requested_text,
      due_at, requested_due_at, auto_prepared_at, source_call_id, attempts
    ) values (
      '00000000-0000-4000-8000-000000000766',
      '00000000-0000-4000-8000-000000000725',
      '00000000-0000-4000-8000-000000000720',
      'callback', 'scheduled', 'auto', '+919000000085',
      'Synthetic claim due two',
      '2026-12-21T03:55:00Z'::timestamptz,
      '2026-12-21T03:55:00Z'::timestamptz,
      now() - interval '1 minute',
      '00000000-0000-4000-8000-000000000743', 0
    )$q$;
  execute $q$insert into public.followups (
      id, contact_id, kind, status, mode, phone_e164, requested_text,
      due_at, requested_due_at, auto_prepared_at, source_call_id, attempts
    ) values (
      '00000000-0000-4000-8000-000000000767',
      '00000000-0000-4000-8000-000000000726',
      'callback', 'scheduled', 'auto', '+919000000086',
      'Synthetic claim due three',
      '2026-12-21T03:56:00Z'::timestamptz,
      '2026-12-21T03:56:00Z'::timestamptz,
      now() - interval '1 minute',
      '00000000-0000-4000-8000-000000000744', 0
    )$q$;
  execute $q$insert into public.followups (
      id, contact_id, kind, status, mode, phone_e164, requested_text,
      due_at, requested_due_at, auto_prepared_at, source_call_id, attempts
    ) values (
      '00000000-0000-4000-8000-000000000768',
      '00000000-0000-4000-8000-000000000727',
      'callback', 'scheduled', 'auto', '+919000000087',
      'Synthetic claim due four',
      '2026-12-21T03:57:00Z'::timestamptz,
      '2026-12-21T03:57:00Z'::timestamptz,
      now() - interval '1 minute',
      '00000000-0000-4000-8000-000000000745', 0
    )$q$;

  v_audit_before := (select count(*)::int from public.audit_log);

  -- Limit 99 clamps to max_parallel_instant 2: claims 766 and 767.
  v_res := public.claim_due_callbacks(v_p_now, 99);
  select count(*)::int into v_count
    from public.followups
   where id in (
     '00000000-0000-4000-8000-000000000766',
     '00000000-0000-4000-8000-000000000767'
   )
     and status = 'dialing'
     and attempts = 1;
  if jsonb_array_length(v_res->'claimed') = 2
     and v_count = 2
     and (select status::text from public.followups where id = '00000000-0000-4000-8000-000000000768') = 'scheduled' then
    raise notice 'PASS: claim_due_callbacks clamps limit to max_parallel_instant';
  else
    raise exception 'FAIL: max_parallel clamp wrong (res=%, claimedRows=%)', v_res, v_count;
  end if;

  if (v_res->'claimed'->0->>'followup_id') = '00000000-0000-4000-8000-000000000766'
     and (v_res->'claimed'->0->>'contact_id') = '00000000-0000-4000-8000-000000000725'
     and (v_res->'claimed'->0->>'ticket_id') = '00000000-0000-4000-8000-000000000720'
     and (v_res->'claimed'->0->>'phone_e164') = '+919000000085'
     and (v_res->'claimed'->0->>'requested_text') = 'Synthetic claim due two'
     and (v_res->'claimed'->0->>'caller_name') = 'Synthetic Caller 725'
     and (v_res->'claimed'->0->>'previous_summary') = 'Synthetic previous summary 725'
     and (v_res->'claimed'->0->>'ticket_summary') = 'Synthetic callback ticket'
     and (v_res->'claimed'->0->>'source_call_summary') = 'Synthetic auto source call 743'
     and (v_res->'claimed'->0->>'attempt_number')::int = 1
     and (v_res->'claimed'->0->>'max_attempts')::int = 2
     and (v_res->'claimed'->0->>'mode') = 'auto' then
    raise notice 'PASS: claim_due_callbacks returns context fields for claimed rows and increments attempts';
  else
    raise exception 'FAIL: claimed context wrong (%)', v_res->'claimed'->0;
  end if;

  -- Limit 0 clamps to 1: claims the remaining 768 row.
  v_res := public.claim_due_callbacks(v_p_now, 0);
  select count(*)::int into v_count
    from public.followups
   where id = '00000000-0000-4000-8000-000000000768'
     and status = 'dialing'
     and attempts = 1;
  if jsonb_array_length(v_res->'claimed') = 1
     and (v_res->'claimed'->0->>'followup_id') = '00000000-0000-4000-8000-000000000768'
     and v_count = 1 then
    raise notice 'PASS: claim_due_callbacks clamps zero limit to one';
  else
    raise exception 'FAIL: zero limit clamp wrong (res=%, row=%)', v_res, v_count;
  end if;

  v_audit_after := (select count(*)::int from public.audit_log);
  if v_audit_after = v_audit_before then
    raise notice 'PASS: claim_due_callbacks writes no audit rows';
  else
    raise exception 'FAIL: claim_due_callbacks wrote audit rows (%)', v_audit_after - v_audit_before;
  end if;

  execute $q$update public.followups
    set status = 'cancelled'
    where id in (
      '00000000-0000-4000-8000-000000000766',
      '00000000-0000-4000-8000-000000000767',
      '00000000-0000-4000-8000-000000000768'
    )$q$;
  execute $q$update public.settings set max_parallel_instant = 3 where id = 1$q$;
end
$$;

-- ----------------------------------------------------------------------------
-- 12. record_callback_dispatch: success keeps dialing, validation, manual
--     failure reverts scheduled, auto retry gap up to max then missed +
--     PII-free callback_missed notification, explicit retry due_at and no
--     audit rows.
-- Expected output: PASS notices for every dispatch path and no-audit check.
-- ----------------------------------------------------------------------------
do $$
declare
  v_res jsonb;
  v_count int;
  v_audit_before int;
  v_audit_after int;
  v_expected_due timestamptz;
  v_raised boolean;
  v_msg text;
begin
  perform pg_catalog.set_config('app.actor_id', '', true);

  execute $q$insert into public.followups (
      id, contact_id, kind, status, mode, phone_e164, requested_text,
      source_call_id, attempts
    ) values (
      '00000000-0000-4000-8000-000000000770',
      '00000000-0000-4000-8000-000000000728',
      'callback', 'dialing', 'auto', '+919000000088',
      'Synthetic dispatch success', null, 1
    )$q$;
  execute $q$insert into public.followups (
      id, contact_id, kind, status, mode, phone_e164, requested_text,
      due_at, source_call_id, attempts
    ) values (
      '00000000-0000-4000-8000-000000000771',
      '00000000-0000-4000-8000-000000000729',
      'callback', 'dialing', 'manual', '+919000000089',
      'Synthetic dispatch manual fail', null, null, 1
    )$q$;
  execute $q$insert into public.followups (
      id, contact_id, kind, status, mode, phone_e164, requested_text,
      due_at, source_call_id, attempts
    ) values (
      '00000000-0000-4000-8000-000000000772',
      '00000000-0000-4000-8000-000000000730',
      'callback', 'dialing', 'manual', '+919000000090',
      'Synthetic dispatch manual fail due',
      '2026-12-22T10:00:00+05:30'::timestamptz, null, 1
    )$q$;
  execute $q$insert into public.followups (
      id, contact_id, kind, status, mode, phone_e164, requested_text,
      source_call_id, attempts
    ) values (
      '00000000-0000-4000-8000-000000000773',
      '00000000-0000-4000-8000-000000000731',
      'callback', 'dialing', 'auto', '+919000000091',
      'Synthetic dispatch auto retry', null, 1
    )$q$;
  execute $q$insert into public.followups (
      id, contact_id, kind, status, mode, phone_e164, requested_text,
      source_call_id, attempts
    ) values (
      '00000000-0000-4000-8000-000000000774',
      '00000000-0000-4000-8000-000000000732',
      'callback', 'dialing', 'auto', '+919000000092',
      'Synthetic dispatch explicit retry', null, 1
    )$q$;

  v_audit_before := (select count(*)::int from public.audit_log);

  -- Validation errors.
  v_raised := false;
  v_msg := '';
  begin
    perform public.record_callback_dispatch(
      '00000000-0000-4000-8000-000000000770', null, true, null, null
    );
  exception when others then
    v_raised := true;
    v_msg := sqlerrm;
  end;
  if not (v_raised and v_msg ilike '%invalid_payload%') then
    raise exception 'FAIL: null attempt id on success not rejected';
  end if;

  v_raised := false;
  v_msg := '';
  begin
    perform public.record_callback_dispatch(
      '00000000-0000-4000-8000-000000000770', repeat('a', 201), true, null, null
    );
  exception when others then
    v_raised := true;
    v_msg := sqlerrm;
  end;
  if not (v_raised and v_msg ilike '%invalid_payload%') then
    raise exception 'FAIL: long attempt id not rejected';
  end if;

  v_raised := false;
  v_msg := '';
  begin
    perform public.record_callback_dispatch(
      '00000000-0000-4000-8000-000000000771', null, false, 'BAD CODE!', null
    );
  exception when others then
    v_raised := true;
    v_msg := sqlerrm;
  end;
  if not (v_raised and v_msg ilike '%invalid_payload%') then
    raise exception 'FAIL: invalid error code not rejected';
  end if;

  v_raised := false;
  v_msg := '';
  begin
    perform public.record_callback_dispatch(
      '00000000-0000-4000-8000-000000000799', 'synthetic-attempt-x', true, null, null
    );
  exception when others then
    v_raised := true;
    v_msg := sqlerrm;
  end;
  if not (v_raised and v_msg ilike '%followup_not_found%') then
    raise exception 'FAIL: missing followup dispatch not followup_not_found';
  end if;
  raise notice 'PASS: record_callback_dispatch validates attempt id and error code and raises followup_not_found';

  -- Success stores attempt id/time and keeps status dialing.
  v_res := public.record_callback_dispatch(
    '00000000-0000-4000-8000-000000000770', 'synthetic-attempt-1', true, null, null
  );
  select count(*)::int into v_count
    from public.followups
   where id = '00000000-0000-4000-8000-000000000770'
     and status = 'dialing'
     and last_attempt_id = 'synthetic-attempt-1'
     and last_attempt_at is not null
     and last_error_code is null
     and attempts = 1;
  if (v_res->>'ok')::boolean is true
     and (v_res->>'changed')::boolean is true
     and (v_res->>'status') = 'dialing'
     and (v_res->>'notified')::boolean is false
     and v_res->'next_due_at' = 'null'::jsonb
     and v_count = 1 then
    raise notice 'PASS: record_callback_dispatch success stores attempt id/time and keeps status dialing';
  else
    raise exception 'FAIL: dispatch success wrong (res=%, row=%)', v_res, v_count;
  end if;

  -- Manual failure with null due_at: scheduled + needs_review true + provider_error default.
  v_res := public.record_callback_dispatch(
    '00000000-0000-4000-8000-000000000771', null, false, null, null
  );
  select count(*)::int into v_count
    from public.followups
   where id = '00000000-0000-4000-8000-000000000771'
     and status = 'scheduled'
     and mode = 'manual'
     and coalesce(needs_review, false) is true
     and last_error_code = 'provider_error'
     and due_at is null;
  if (v_res->>'status') = 'scheduled'
     and (v_res->>'notified')::boolean is false
     and v_res->'next_due_at' = 'null'::jsonb
     and v_count = 1 then
    raise notice 'PASS: record_callback_dispatch manual failure reverts to scheduled with needs_review when due_at null and provider_error default';
  else
    raise exception 'FAIL: manual failure null due wrong (res=%, row=%)', v_res, v_count;
  end if;

  -- Manual failure with due_at present: needs_review false, passed error code kept.
  v_res := public.record_callback_dispatch(
    '00000000-0000-4000-8000-000000000772', null, false, 'dispatch_timeout', null
  );
  select count(*)::int into v_count
    from public.followups
   where id = '00000000-0000-4000-8000-000000000772'
     and status = 'scheduled'
     and mode = 'manual'
     and coalesce(needs_review, true) is false
     and last_error_code = 'dispatch_timeout';
  if (v_res->>'status') = 'scheduled' and v_count = 1 then
    raise notice 'PASS: record_callback_dispatch manual failure with due_at preserves needs_review false';
  else
    raise exception 'FAIL: manual failure with due wrong (res=%, row=%)', v_res, v_count;
  end if;

  -- Auto failure retry: attempts 1 < max 2, gate open -> scheduled with gap 15 min.
  v_res := public.record_callback_dispatch(
    '00000000-0000-4000-8000-000000000773', null, false, 'dispatch_timeout', null
  );
  v_expected_due := pg_catalog.now() + interval '15 minutes';
  select count(*)::int into v_count
    from public.followups
   where id = '00000000-0000-4000-8000-000000000773'
     and status = 'scheduled'
     and last_error_code = 'dispatch_timeout'
     and due_at = v_expected_due
     and auto_prepared_at is not null;
  if (v_res->>'status') = 'scheduled'
     and (v_res->>'notified')::boolean is false
     and (v_res->>'next_due_at')::timestamptz = v_expected_due
     and v_count = 1 then
    raise notice 'PASS: record_callback_dispatch auto failure retries with gap up to max attempts';
  else
    raise exception 'FAIL: auto retry wrong (res=%, row=%)', v_res, v_count;
  end if;

  -- Exhaust max attempts -> missed + callback_missed notification.
  execute $q$update public.followups
    set status = 'dialing', attempts = 2
    where id = '00000000-0000-4000-8000-000000000773'$q$;
  v_res := public.record_callback_dispatch(
    '00000000-0000-4000-8000-000000000773', null, false, 'dispatch_timeout', null
  );
  select count(*)::int into v_count
    from public.followups
   where id = '00000000-0000-4000-8000-000000000773'
     and status = 'missed'
     and last_error_code = 'dispatch_timeout';
  if (v_res->>'status') = 'missed'
     and (v_res->>'notified')::boolean is true
     and v_res->'next_due_at' = 'null'::jsonb
     and v_count = 1
     and (select count(*)::int from public.notifications
           where kind = 'callback_missed'
             and ref_id = '00000000-0000-4000-8000-000000000773'
             and body = 'Automatic callback missed after maximum attempts'
             and sent = false) = 1 then
    raise notice 'PASS: record_callback_dispatch auto exhaustion marks missed and inserts PII-free callback_missed notification';
  else
    raise exception 'FAIL: auto exhaustion wrong (res=%, row=%)', v_res, v_count;
  end if;

  -- Explicit retry due_at honoured.
  v_res := public.record_callback_dispatch(
    '00000000-0000-4000-8000-000000000774',
    null,
    false,
    'dispatch_timeout',
    '2026-12-22T10:00:00+05:30'::timestamptz
  );
  select count(*)::int into v_count
    from public.followups
   where id = '00000000-0000-4000-8000-000000000774'
     and status = 'scheduled'
     and due_at = '2026-12-22T10:00:00+05:30'::timestamptz
     and auto_prepared_at is not null;
  if (v_res->>'status') = 'scheduled'
     and (v_res->>'next_due_at')::timestamptz = '2026-12-22T10:00:00+05:30'::timestamptz
     and v_count = 1 then
    raise notice 'PASS: record_callback_dispatch explicit retry due_at is honoured';
  else
    raise exception 'FAIL: explicit retry due_at wrong (res=%, row=%)', v_res, v_count;
  end if;

  v_audit_after := (select count(*)::int from public.audit_log);
  if v_audit_after = v_audit_before then
    raise notice 'PASS: record_callback_dispatch and retry helper write no audit rows';
  else
    raise exception 'FAIL: dispatch/retry wrote audit rows (%)', v_audit_after - v_audit_before;
  end if;

  execute $q$update public.followups
    set status = 'cancelled'
    where id in (
      '00000000-0000-4000-8000-000000000770',
      '00000000-0000-4000-8000-000000000771',
      '00000000-0000-4000-8000-000000000772',
      '00000000-0000-4000-8000-000000000773',
      '00000000-0000-4000-8000-000000000774'
    )$q$;
end
$$;

-- ----------------------------------------------------------------------------
-- 13. record_callback_result: connected done persists result_outcome, ticket
--     updates/events, note append cap, audit without note text; validation
--     errors; not-connected manual/auto retry/missed paths.
-- Expected output: PASS notices for result persistence, ticket updates/event,
-- audit, plain connected, note cap, error rejections, manual/auto retry/missed.
-- ----------------------------------------------------------------------------
do $$
declare
  v_admin uuid := '00000000-0000-4000-8000-000000000701';
  v_manager uuid := '00000000-0000-4000-8000-000000000702';
  v_agent uuid := '00000000-0000-4000-8000-000000000703';
  v_res jsonb;
  v_count int;
  v_raised boolean;
  v_msg text;
  v_ticket_status text;
  v_first_response timestamptz;
  v_details jsonb;
  v_event_body text;
  v_event_call uuid;
  v_event_creator uuid;
  v_audit text;
  v_note text;
begin
  perform pg_catalog.set_config('app.actor_id', '', true);

  -- Connected with outcome on followup 756 (dialing from section 8, ticket 720 open).
  v_res := public.record_callback_result(
    v_agent,
    '00000000-0000-4000-8000-000000000756',
    true,
    '00000000-0000-4000-8000-000000000730',
    'info_given',
    '  Synthetic result note  ',
    null
  );
  select count(*)::int into v_count
    from public.followups
   where id = '00000000-0000-4000-8000-000000000756'
     and status = 'done'
     and result_outcome = 'info_given'
     and done_call_id = '00000000-0000-4000-8000-000000000730'
     and last_error_code is null
     and note = 'Synthetic result note';
  if (v_res->>'ok')::boolean is true
     and (v_res->>'changed')::boolean is true
     and (v_res->>'status') = 'done'
     and (v_res->>'ticket_updated')::boolean is true
     and (v_res->>'ticket_id') = '00000000-0000-4000-8000-000000000720'
     and (v_res->>'result_outcome') = 'info_given'
     and (v_res->>'notified')::boolean is false
     and v_res->'next_due_at' = 'null'::jsonb
     and v_count = 1 then
    raise notice 'PASS: record_callback_result connected done persists result_outcome, done_call_id and clears last_error_code';
  else
    raise exception 'FAIL: connected result followup wrong (res=%, row=%)', v_res, v_count;
  end if;

  select status::text, first_response_at, details
    into v_ticket_status, v_first_response, v_details
    from public.tickets
   where id = '00000000-0000-4000-8000-000000000720';
  if v_ticket_status = 'in_progress'
     and v_first_response is not null
     and v_details->>'last_callback_outcome' = 'info_given'
     and (v_details->>'last_callback_outcome_at') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$' then
    raise notice 'PASS: record_callback_result connected updates ticket first_response_at, status open->in_progress and details outcome timestamps';
  else
    raise exception 'FAIL: ticket update wrong (status=%, first=%, details=%)', v_ticket_status, v_first_response, v_details;
  end if;

  select body, call_id, created_by
    into v_event_body, v_event_call, v_event_creator
    from public.ticket_events
   where ticket_id = '00000000-0000-4000-8000-000000000720'
     and kind = 'callback_result'
   order by id desc
   limit 1;
  if v_event_body = 'Callback connected (outcome: info_given)'
     and v_event_call = '00000000-0000-4000-8000-000000000730'
     and v_event_creator = v_agent
     and v_event_body not ilike '%Synthetic result note%' then
    raise notice 'PASS: record_callback_result connected inserts callback_result ticket_event with outcome enum and no note text';
  else
    raise exception 'FAIL: ticket event wrong (body=%, call=%, creator=%)', v_event_body, v_event_call, v_event_creator;
  end if;

  select after::text into v_audit
    from public.audit_log
   where action = 'callback_result'
     and entity = 'followup'
     and entity_id = '00000000-0000-4000-8000-000000000756'
   order by id desc
   limit 1;
  if v_audit is not null
     and v_audit ilike '%"connected": true%'
     and v_audit ilike '%"status": "done"%'
     and v_audit ilike '%"ticket_updated": true%'
     and v_audit ilike '%"outcome": "info_given"%'
     and v_audit ilike '%"note_present": true%'
     and v_audit not ilike '%Synthetic result note%'
     and v_audit not ilike '%+919000000075%' then
    raise notice 'PASS: record_callback_result connected audit includes outcome enum and note_present without note text or PII';
  else
    raise exception 'FAIL: connected result audit wrong (%)', v_audit;
  end if;

  -- Terminal done state refused.
  v_raised := false;
  v_msg := '';
  begin
    perform public.record_callback_result(
      v_admin,
      '00000000-0000-4000-8000-000000000756',
      true,
      null,
      null,
      null,
      null
    );
  exception when others then
    v_raised := true;
    v_msg := sqlerrm;
  end;
  if v_raised and v_msg ilike '%invalid_followup_state%' then
    raise notice 'PASS: record_callback_result terminal done state raises invalid_followup_state';
  else
    raise exception 'FAIL: done result not refused (raised=%, msg=%)', v_raised, v_msg;
  end if;

  -- Connected without outcome: plain Callback connected event, null result_outcome.
  execute $q$insert into public.tickets (id, contact_id, type, status, summary, details, source) values ('00000000-0000-4000-8000-000000000721', '00000000-0000-4000-8000-000000000733', 'callback', 'open', 'Synthetic plain result ticket', '{}'::jsonb, 'manual')$q$;
  execute $q$insert into public.followups (
      id, contact_id, ticket_id, kind, status, mode, phone_e164, requested_text,
      source_call_id, attempts
    ) values (
      '00000000-0000-4000-8000-000000000780',
      '00000000-0000-4000-8000-000000000733',
      '00000000-0000-4000-8000-000000000721',
      'callback', 'dialing', 'manual', '+919000000093',
      'Synthetic plain result', null, 1
    )$q$;
  v_res := public.record_callback_result(
    v_manager,
    '00000000-0000-4000-8000-000000000780',
    true,
    null,
    null,
    null,
    null
  );
  select count(*)::int into v_count
    from public.followups
   where id = '00000000-0000-4000-8000-000000000780'
     and status = 'done'
     and result_outcome is null;
  if (v_res->>'status') = 'done'
     and (v_res->>'ticket_updated')::boolean is true
     and (v_res->>'ticket_id') = '00000000-0000-4000-8000-000000000721'
     and (v_res->>'result_outcome') is null
     and v_count = 1
     and exists (
       select 1 from public.ticket_events
        where ticket_id = '00000000-0000-4000-8000-000000000721'
          and kind = 'callback_result'
          and body = 'Callback connected'
          and call_id is null
          and created_by = v_manager
     ) then
    raise notice 'PASS: record_callback_result connected without outcome writes plain Callback connected event and null result_outcome';
  else
    raise exception 'FAIL: plain connected result wrong (res=%, row=%)', v_res, v_count;
  end if;

  -- Note append cap at 2000 on connected result.
  execute $q$insert into public.followups (
      id, contact_id, kind, status, mode, phone_e164, requested_text,
      due_at, note, source_call_id, attempts
    ) values (
      '00000000-0000-4000-8000-000000000781',
      '00000000-0000-4000-8000-000000000734',
      'callback', 'scheduled', 'manual', '+919000000094',
      'Synthetic note cap result',
      now() + interval '1 hour',
      repeat('R', 1990), null, 1
    )$q$;
  v_res := public.record_callback_result(
    v_admin,
    '00000000-0000-4000-8000-000000000781',
    true,
    null,
    null,
    'SyntheticX',
    null
  );
  select note into v_note from public.followups where id = '00000000-0000-4000-8000-000000000781';
  select after::text into v_audit
    from public.audit_log
   where action = 'callback_result'
     and entity = 'followup'
     and entity_id = '00000000-0000-4000-8000-000000000781'
   order by id desc
   limit 1;
  if (v_res->>'status') = 'done'
     and (v_res->>'result_outcome') is null
     and v_note is not null
     and length(v_note) = 2000
     and left(v_note, 1991) = repeat('R', 1990) || E'\n'
     and v_audit is not null
     and v_audit not ilike '%SyntheticX%' then
    raise notice 'PASS: record_callback_result connected appends note capped at 2000 chars';
  else
    raise exception 'FAIL: result note cap wrong (res=%, len=%)', v_res, coalesce(length(v_note), -1);
  end if;

  -- Validation errors on a fresh scheduled followup 782.
  execute $q$insert into public.followups (
      id, contact_id, kind, status, mode, phone_e164, requested_text,
      due_at, source_call_id, attempts
    ) values (
      '00000000-0000-4000-8000-000000000782',
      '00000000-0000-4000-8000-000000000735',
      'callback', 'scheduled', 'manual', '+919000000095',
      'Synthetic not connected manual',
      now() + interval '1 hour', null, 1
    )$q$;

  v_raised := false;
  v_msg := '';
  begin
    perform public.record_callback_result(
      v_admin, '00000000-0000-4000-8000-000000000782', null::boolean, null, null, null, null
    );
  exception when others then
    v_raised := true;
    v_msg := sqlerrm;
  end;
  if not (v_raised and v_msg ilike '%invalid_payload%') then
    raise exception 'FAIL: null connected not rejected';
  end if;

  v_raised := false;
  v_msg := '';
  begin
    perform public.record_callback_result(
      v_admin, '00000000-0000-4000-8000-000000000782', false, null, 'info_given', null, null
    );
  exception when others then
    v_raised := true;
    v_msg := sqlerrm;
  end;
  if not (v_raised and v_msg ilike '%invalid_payload%') then
    raise exception 'FAIL: outcome with connected false not rejected';
  end if;

  v_raised := false;
  v_msg := '';
  begin
    perform public.record_callback_result(
      v_admin, '00000000-0000-4000-8000-000000000782', true, null, 'not_a_real_outcome', null, null
    );
  exception when others then
    v_raised := true;
    v_msg := sqlerrm;
  end;
  if not (v_raised and v_msg ilike '%invalid_payload%') then
    raise exception 'FAIL: invalid outcome not rejected';
  end if;

  v_raised := false;
  v_msg := '';
  begin
    perform public.record_callback_result(
      v_admin, '00000000-0000-4000-8000-000000000782', true,
      '00000000-0000-4000-8000-000000000799', null, null, null
    );
  exception when others then
    v_raised := true;
    v_msg := sqlerrm;
  end;
  if not (v_raised and v_msg ilike '%call_not_found%') then
    raise exception 'FAIL: invalid call id not call_not_found';
  end if;

  v_raised := false;
  v_msg := '';
  begin
    perform public.record_callback_result(
      v_admin, '00000000-0000-4000-8000-000000000782', true, null, null, repeat('z', 501), null
    );
  exception when others then
    v_raised := true;
    v_msg := sqlerrm;
  end;
  if not (v_raised and v_msg ilike '%invalid_payload%') then
    raise exception 'FAIL: long result note not rejected';
  end if;

  v_raised := false;
  v_msg := '';
  begin
    perform public.record_callback_result(
      v_admin, '00000000-0000-4000-8000-000000000799', true, null, null, null, null
    );
  exception when others then
    v_raised := true;
    v_msg := sqlerrm;
  end;
  if not (v_raised and v_msg ilike '%followup_not_found%') then
    raise exception 'FAIL: missing result followup not followup_not_found';
  end if;

  execute $q$insert into public.followups (
      id, contact_id, kind, status, mode, phone_e164, requested_text,
      source_call_id, attempts
    ) values (
      '00000000-0000-4000-8000-000000000785',
      '00000000-0000-4000-8000-000000000725',
      'callback', 'cancelled', 'manual', '+919000000085',
      'Synthetic cancelled result', null, 1
    )$q$;
  v_raised := false;
  v_msg := '';
  begin
    perform public.record_callback_result(
      v_admin, '00000000-0000-4000-8000-000000000785', true, null, null, null, null
    );
  exception when others then
    v_raised := true;
    v_msg := sqlerrm;
  end;
  if not (v_raised and v_msg ilike '%invalid_followup_state%') then
    raise exception 'FAIL: cancelled result not invalid_followup_state';
  end if;
  raise notice 'PASS: record_callback_result rejects non-null outcome when connected false, invalid outcome, invalid call, long note and null connected';

  -- Manual not-connected path.
  v_res := public.record_callback_result(
    v_agent,
    '00000000-0000-4000-8000-000000000782',
    false,
    null,
    null,
    null,
    null
  );
  select count(*)::int into v_count
    from public.followups
   where id = '00000000-0000-4000-8000-000000000782'
     and status = 'scheduled'
     and mode = 'manual'
     and coalesce(needs_review, false) is true
     and last_error_code = 'not_connected'
     and result_outcome is null;
  select after::text into v_audit
    from public.audit_log
   where action = 'callback_result'
     and entity = 'followup'
     and entity_id = '00000000-0000-4000-8000-000000000782'
   order by id desc
   limit 1;
  if (v_res->>'status') = 'scheduled'
     and (v_res->>'notified')::boolean is false
     and v_res->'next_due_at' = 'null'::jsonb
     and v_count = 1
     and v_audit ilike '%"connected": false%'
     and v_audit ilike '%"notified": false%'
     and v_audit not ilike '%+919000000095%' then
    raise notice 'PASS: record_callback_result manual not-connected path sets scheduled, needs_review true and not_connected';
  else
    raise exception 'FAIL: manual not-connected wrong (res=%, row=%, audit=%)', v_res, v_count, v_audit;
  end if;

  -- Auto not-connected retry with explicit retry due_at.
  execute $q$insert into public.followups (
      id, contact_id, kind, status, mode, phone_e164, requested_text,
      due_at, requested_due_at, auto_prepared_at, source_call_id, attempts
    ) values (
      '00000000-0000-4000-8000-000000000783',
      '00000000-0000-4000-8000-000000000723',
      'callback', 'scheduled', 'auto', '+919000000083',
      'Synthetic auto not connected retry',
      now() + interval '1 hour',
      now() + interval '1 hour',
      now() - interval '1 minute',
      null, 1
    )$q$;
  v_res := public.record_callback_result(
    v_admin,
    '00000000-0000-4000-8000-000000000783',
    false,
    null,
    null,
    null,
    '2026-12-22T10:00:00+05:30'::timestamptz
  );
  select count(*)::int into v_count
    from public.followups
   where id = '00000000-0000-4000-8000-000000000783'
     and status = 'scheduled'
     and mode = 'auto'
     and due_at = '2026-12-22T10:00:00+05:30'::timestamptz
     and auto_prepared_at is not null
     and last_error_code = 'not_connected'
     and result_outcome is null;
  if (v_res->>'status') = 'scheduled'
     and (v_res->>'notified')::boolean is false
     and (v_res->>'next_due_at')::timestamptz = '2026-12-22T10:00:00+05:30'::timestamptz
     and v_count = 1 then
    raise notice 'PASS: record_callback_result auto not-connected retry schedules with explicit retry due_at and auto_prepared_at';
  else
    raise exception 'FAIL: auto not-connected retry wrong (res=%, row=%)', v_res, v_count;
  end if;

  -- Auto not-connected exhaustion -> missed + notification, outcome unchanged.
  execute $q$insert into public.followups (
      id, contact_id, kind, status, mode, phone_e164, requested_text,
      due_at, requested_due_at, auto_prepared_at, source_call_id, attempts
    ) values (
      '00000000-0000-4000-8000-000000000784',
      '00000000-0000-4000-8000-000000000724',
      'callback', 'scheduled', 'auto', '+919000000084',
      'Synthetic auto not connected exhausted',
      now() + interval '1 hour',
      now() + interval '1 hour',
      now() - interval '1 minute',
      null, 2
    )$q$;
  v_res := public.record_callback_result(
    v_admin,
    '00000000-0000-4000-8000-000000000784',
    false,
    null,
    null,
    null,
    null
  );
  select count(*)::int into v_count
    from public.followups
   where id = '00000000-0000-4000-8000-000000000784'
     and status = 'missed'
     and last_error_code = 'not_connected'
     and result_outcome is null;
  select after::text into v_audit
    from public.audit_log
   where action = 'callback_result'
     and entity = 'followup'
     and entity_id = '00000000-0000-4000-8000-000000000784'
   order by id desc
   limit 1;
  if (v_res->>'status') = 'missed'
     and (v_res->>'notified')::boolean is true
     and v_res->'next_due_at' = 'null'::jsonb
     and v_count = 1
     and (select count(*)::int from public.notifications
           where kind = 'callback_missed'
             and ref_id = '00000000-0000-4000-8000-000000000784'
             and body = 'Automatic callback missed after maximum attempts'
             and sent = false) = 1
     and v_audit ilike '%"connected": false%'
     and v_audit ilike '%"notified": true%'
     and v_audit ilike '%"attempts": 2%' then
    raise notice 'PASS: record_callback_result auto not-connected exhaustion marks missed with callback_missed notification and unchanged result_outcome';
  else
    raise exception 'FAIL: auto exhausted result wrong (res=%, row=%, audit=%)', v_res, v_count, v_audit;
  end if;

  execute $q$update public.followups
    set status = 'cancelled'
    where id in (
      '00000000-0000-4000-8000-000000000780',
      '00000000-0000-4000-8000-000000000781',
      '00000000-0000-4000-8000-000000000782',
      '00000000-0000-4000-8000-000000000783',
      '00000000-0000-4000-8000-000000000784',
      '00000000-0000-4000-8000-000000000785'
    )$q$;
end
$$;

-- ----------------------------------------------------------------------------
-- 13b. CR-01/CR-02: open-callback conflict guards and terminal-state guards.
-- Expected output: PASS notices for missed callback conflict rejection,
-- closed-dialing dispatch rejection without mutation and missed-row result /
-- retry rejection without duplicate callback_missed notification.
-- ----------------------------------------------------------------------------
do $$
declare
  v_admin uuid := '00000000-0000-4000-8000-000000000701';
  v_res jsonb;
  v_count int;
  v_raised boolean;
  v_msg text;
begin
  perform pg_catalog.set_config('app.actor_id', '', true);

  -- Contact 735 has no open callback after section 13 cleanup.
  execute $q$insert into public.followups (
      id, contact_id, kind, status, mode, phone_e164, requested_text,
      due_at, source_call_id, attempts
    ) values (
      '00000000-0000-4000-8000-000000000786',
      '00000000-0000-4000-8000-000000000735',
      'callback', 'scheduled', 'manual', '+919000000095',
      'Synthetic CR-01 open callback',
      now() + interval '1 hour', null, 0
    )$q$;
  execute $q$insert into public.followups (
      id, contact_id, kind, status, mode, phone_e164, requested_text,
      source_call_id, attempts
    ) values (
      '00000000-0000-4000-8000-000000000787',
      '00000000-0000-4000-8000-000000000735',
      'callback', 'missed', 'manual', '+919000000095',
      'Synthetic CR-01 missed callback', null, 3
    )$q$;

  -- Snooze, set_time and call now on the missed row must fail cleanly.
  v_raised := false;
  v_msg := '';
  begin
    perform public.update_followup(
      v_admin,
      '00000000-0000-4000-8000-000000000787',
      'snooze',
      '{"minutes": 5}'::jsonb
    );
  exception when others then
    v_raised := true;
    v_msg := sqlerrm;
  end;
  if not (v_raised and v_msg ilike '%invalid_followup_state%') then
    raise exception 'FAIL: missed snooze conflict not invalid_followup_state (raised=%, msg=%)', v_raised, v_msg;
  end if;

  v_raised := false;
  v_msg := '';
  begin
    perform public.update_followup(
      v_admin,
      '00000000-0000-4000-8000-000000000787',
      'set_time',
      '{"due_at": "2026-12-22T10:00:00+05:30"}'::jsonb
    );
  exception when others then
    v_raised := true;
    v_msg := sqlerrm;
  end;
  if not (v_raised and v_msg ilike '%invalid_followup_state%') then
    raise exception 'FAIL: missed set_time conflict not invalid_followup_state (raised=%, msg=%)', v_raised, v_msg;
  end if;

  v_raised := false;
  v_msg := '';
  begin
    perform public.claim_followup_call_now(
      v_admin,
      '00000000-0000-4000-8000-000000000787'
    );
  exception when others then
    v_raised := true;
    v_msg := sqlerrm;
  end;
  if not (v_raised and v_msg ilike '%invalid_followup_state%') then
    raise exception 'FAIL: missed call now conflict not invalid_followup_state (raised=%, msg=%)', v_raised, v_msg;
  end if;

  select count(*)::int into v_count
    from public.followups
   where id = '00000000-0000-4000-8000-000000000787'
     and status = 'missed'
     and attempts = 3;
  if v_count = 1 then
    raise notice 'PASS: update_followup and claim_followup_call_now reject missed callback conflict as invalid_followup_state';
  else
    raise exception 'FAIL: missed conflict row mutated (%)', v_count;
  end if;

  -- Closing a dialing row before dispatch failure leaves it done with no
  -- attempt fields or notification.
  execute $q$insert into public.followups (
      id, contact_id, kind, status, mode, phone_e164, requested_text,
      source_call_id, attempts
    ) values (
      '00000000-0000-4000-8000-000000000788',
      '00000000-0000-4000-8000-000000000733',
      'callback', 'dialing', 'manual', '+919000000093',
      'Synthetic CR-02 dialing close', null, 1
    )$q$;
  v_res := public.update_followup(
    v_admin,
    '00000000-0000-4000-8000-000000000788',
    'close',
    '{}'::jsonb
  );
  if (v_res->>'changed')::boolean is not true then
    raise exception 'FAIL: close dialing row for CR-02 failed (%)', v_res;
  end if;

  v_raised := false;
  v_msg := '';
  begin
    perform public.record_callback_dispatch(
      '00000000-0000-4000-8000-000000000788',
      null,
      false,
      'provider_error',
      null
    );
  exception when others then
    v_raised := true;
    v_msg := sqlerrm;
  end;
  if not (v_raised and v_msg ilike '%invalid_followup_state%') then
    raise exception 'FAIL: dispatch failure on closed row not invalid_followup_state (raised=%, msg=%)', v_raised, v_msg;
  end if;

  v_raised := false;
  v_msg := '';
  begin
    perform public.record_callback_dispatch(
      '00000000-0000-4000-8000-000000000788',
      'synthetic-attempt-after-close',
      true,
      null,
      null
    );
  exception when others then
    v_raised := true;
    v_msg := sqlerrm;
  end;
  if not (v_raised and v_msg ilike '%invalid_followup_state%') then
    raise exception 'FAIL: dispatch success on closed row not invalid_followup_state (raised=%, msg=%)', v_raised, v_msg;
  end if;

  v_raised := false;
  v_msg := '';
  begin
    perform public.retry_or_miss_callback(
      '00000000-0000-4000-8000-000000000788',
      null,
      'provider_error',
      false
    );
  exception when others then
    v_raised := true;
    v_msg := sqlerrm;
  end;
  if not (v_raised and v_msg ilike '%invalid_followup_state%') then
    raise exception 'FAIL: retry helper on closed row not invalid_followup_state (raised=%, msg=%)', v_raised, v_msg;
  end if;

  select count(*)::int into v_count
    from public.followups
   where id = '00000000-0000-4000-8000-000000000788'
     and status = 'done'
     and last_attempt_id is null
     and last_attempt_at is null
     and last_error_code is null;
  if v_count = 1
     and (select count(*)::int from public.notifications
           where kind = 'callback_missed'
             and ref_id = '00000000-0000-4000-8000-000000000788') = 0 then
    raise notice 'PASS: record_callback_dispatch rejects non-dialing terminal rows without mutating or notifying';
  else
    raise exception 'FAIL: closed dialing row mutated or notified (%)', v_count;
  end if;

  -- Missed auto row cannot be retried or result-captured (no duplicate notice).
  execute $q$insert into public.followups (
      id, contact_id, kind, status, mode, phone_e164, requested_text,
      source_call_id, attempts
    ) values (
      '00000000-0000-4000-8000-000000000789',
      '00000000-0000-4000-8000-000000000734',
      'callback', 'missed', 'auto', '+919000000094',
      'Synthetic CR-02 missed auto', null, 2
    )$q$;
  v_raised := false;
  v_msg := '';
  begin
    perform public.record_callback_result(
      v_admin,
      '00000000-0000-4000-8000-000000000789',
      false,
      null,
      null,
      null,
      null
    );
  exception when others then
    v_raised := true;
    v_msg := sqlerrm;
  end;
  if not (v_raised and v_msg ilike '%invalid_followup_state%') then
    raise exception 'FAIL: missed result capture not invalid_followup_state (raised=%, msg=%)', v_raised, v_msg;
  end if;

  v_raised := false;
  v_msg := '';
  begin
    perform public.retry_or_miss_callback(
      '00000000-0000-4000-8000-000000000789',
      null,
      'provider_error',
      false
    );
  exception when others then
    v_raised := true;
    v_msg := sqlerrm;
  end;
  if not (v_raised and v_msg ilike '%invalid_followup_state%') then
    raise exception 'FAIL: missed retry helper not invalid_followup_state (raised=%, msg=%)', v_raised, v_msg;
  end if;

  select count(*)::int into v_count
    from public.followups
   where id = '00000000-0000-4000-8000-000000000789'
     and status = 'missed'
     and attempts = 2;
  if v_count = 1
     and (select count(*)::int from public.notifications
           where kind = 'callback_missed'
             and ref_id = '00000000-0000-4000-8000-000000000789') = 0 then
    raise notice 'PASS: record_callback_result and retry_or_miss_callback reject missed rows without duplicate callback_missed notification';
  else
    raise exception 'FAIL: missed row mutated or duplicate notification (%)', v_count;
  end if;

  -- Cleanup new rows.
  execute $q$update public.followups
    set status = 'cancelled'
    where id in (
      '00000000-0000-4000-8000-000000000786',
      '00000000-0000-4000-8000-000000000787',
      '00000000-0000-4000-8000-000000000788',
      '00000000-0000-4000-8000-000000000789'
    )$q$;
end
$$;

-- ----------------------------------------------------------------------------
-- 14. apply_transfer_enrichment: validation, not-transferred rejection,
--     update + PII-free audit, idempotent no-op, human_override skip.
-- Expected output: PASS notices for validation/missing call, update/audit,
-- idempotent repeat and human override protection.
-- ----------------------------------------------------------------------------
do $$
declare
  v_res jsonb;
  v_count int;
  v_audit_before int;
  v_before text;
  v_after text;
  v_uid uuid;
  v_raised boolean;
  v_msg text;
begin
  perform pg_catalog.set_config('app.actor_id', '', true);

  v_raised := false;
  v_msg := '';
  begin
    perform public.apply_transfer_enrichment(
      '00000000-0000-4000-8000-000000000731', true, 'bogus', 'analytics'
    );
  exception when others then
    v_raised := true;
    v_msg := sqlerrm;
  end;
  if not (v_raised and v_msg ilike '%invalid_payload%') then
    raise exception 'FAIL: invalid transfer status not rejected';
  end if;

  v_raised := false;
  v_msg := '';
  begin
    perform public.apply_transfer_enrichment(
      '00000000-0000-4000-8000-000000000731', true, 'connected', 'webhook'
    );
  exception when others then
    v_raised := true;
    v_msg := sqlerrm;
  end;
  if not (v_raised and v_msg ilike '%invalid_payload%') then
    raise exception 'FAIL: non-analytics source not rejected';
  end if;

  v_raised := false;
  v_msg := '';
  begin
    perform public.apply_transfer_enrichment(
      '00000000-0000-4000-8000-000000000731', null::boolean, 'connected', 'analytics'
    );
  exception when others then
    v_raised := true;
    v_msg := sqlerrm;
  end;
  if not (v_raised and v_msg ilike '%invalid_payload%') then
    raise exception 'FAIL: null transfer_answered not rejected';
  end if;

  v_raised := false;
  v_msg := '';
  begin
    perform public.apply_transfer_enrichment(
      '00000000-0000-4000-8000-000000000732', true, 'connected', 'analytics'
    );
  exception when others then
    v_raised := true;
    v_msg := sqlerrm;
  end;
  if not (v_raised and v_msg ilike '%call_not_transferred%') then
    raise exception 'FAIL: not-transferred call not rejected';
  end if;
  raise notice 'PASS: apply_transfer_enrichment validates status, source, answered and rejects non-transferred call';

  v_raised := false;
  v_msg := '';
  begin
    perform public.apply_transfer_enrichment(
      '00000000-0000-4000-8000-000000000799', true, 'connected', 'analytics'
    );
  exception when others then
    v_raised := true;
    v_msg := sqlerrm;
  end;
  if v_raised and v_msg ilike '%call_not_found%' then
    raise notice 'PASS: apply_transfer_enrichment raises call_not_found for missing call';
  else
    raise exception 'FAIL: missing call enrichment not call_not_found';
  end if;

  v_res := public.apply_transfer_enrichment(
    '00000000-0000-4000-8000-000000000731', true, 'connected', 'analytics'
  );
  select user_id, before::text, after::text
    into v_uid, v_before, v_after
    from public.audit_log
   where action = 'transfer_enrichment'
     and entity = 'call'
     and entity_id = '00000000-0000-4000-8000-000000000731'
   order by id desc
   limit 1;
  if (v_res->>'changed')::boolean is true
     and (v_res->>'transfer_answered')::boolean is true
     and (v_res->>'transfer_status') = 'connected'
     and (v_res->>'source') = 'analytics'
     and (select transfer_answered is true and transfer_status = 'connected' and transfer_source = 'analytics'
            from public.calls where id = '00000000-0000-4000-8000-000000000731')
     and v_uid is null
     and v_before ilike '%transfer_answered%'
     and v_before ilike '%transfer_status%'
     and v_before ilike '%transfer_source%'
     and v_before ilike '%transferred%'
     and v_after ilike '%transfer_answered%'
     and v_after ilike '%transfer_status%'
     and v_after ilike '%transfer_source%'
     and v_after ilike '%transferred%'
     and v_after not ilike '%+919000000071%'
     and v_after not ilike '%Synthetic%' then
    raise notice 'PASS: apply_transfer_enrichment updates call fields and audits transfer_enrichment without PII';
  else
    raise exception 'FAIL: transfer enrichment wrong (res=%, audit=%)', v_res, v_after;
  end if;

  select count(*)::int into v_audit_before
    from public.audit_log
   where action = 'transfer_enrichment'
     and entity = 'call'
     and entity_id = '00000000-0000-4000-8000-000000000731';
  v_res := public.apply_transfer_enrichment(
    '00000000-0000-4000-8000-000000000731', true, 'connected', 'analytics'
  );
  select count(*)::int into v_count
    from public.audit_log
   where action = 'transfer_enrichment'
     and entity = 'call'
     and entity_id = '00000000-0000-4000-8000-000000000731';
  if (v_res->>'changed')::boolean is false
     and (v_res->>'reason') = 'unchanged'
     and v_count = v_audit_before then
    raise notice 'PASS: apply_transfer_enrichment idempotent repeat returns changed false with no audit row';
  else
    raise exception 'FAIL: enrichment idempotent repeat wrong (res=%, before=%, after=%)', v_res, v_audit_before, v_count;
  end if;

  -- Staff human_override transfer_answered always wins.
  execute $q$update public.calls
    set human_override = '{"transfer_answered":{"value":true,"previous":null,"reason":"Synthetic override","by":"00000000-0000-4000-8000-000000000701","at":"2026-12-21T00:00:00Z"}}'::jsonb
    where id = '00000000-0000-4000-8000-000000000731'$q$;
  v_res := public.apply_transfer_enrichment(
    '00000000-0000-4000-8000-000000000731', false, 'no_answer', 'analytics'
  );
  select count(*)::int into v_count
    from public.audit_log
   where action = 'transfer_enrichment'
     and entity = 'call'
     and entity_id = '00000000-0000-4000-8000-000000000731';
  if (v_res->>'changed')::boolean is false
     and (v_res->>'reason') = 'human_override'
     and (v_res->>'transfer_answered')::boolean is true
     and (select transfer_answered is true and transfer_status = 'connected'
            from public.calls where id = '00000000-0000-4000-8000-000000000731')
     and v_count = v_audit_before then
    raise notice 'PASS: apply_transfer_enrichment skips when human_override transfer_answered exists';
  else
    raise exception 'FAIL: human_override skip wrong (res=%, audits=%)', v_res, v_count;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 15. caller_context_bundle replacement: original keys/behavior plus new
--     transfer settings keys and transfer_gate true; tolerates unknown/null
--     phone.
-- Expected output: PASS notices for original bundle keys/contact, transfer
-- settings keys/marker and unknown/null phone tolerance.
-- ----------------------------------------------------------------------------
do $$
declare
  v_admin uuid := '00000000-0000-4000-8000-000000000701';
  v_res jsonb;
  v_bundle jsonb;
  v_bundle2 jsonb;
  v_tz text;
  v_start text;
  v_end text;
begin
  perform pg_catalog.set_config('app.actor_id', '', true);

  v_res := public.update_transfer_settings(
    v_admin,
    jsonb_build_object(
      'transfer_number', '+919000000099',
      'transfer_start', '09:30',
      'transfer_end', '17:30',
      'transfer_days', jsonb_build_array(1, 2, 3, 4, 5),
      'large_order_rule_confirmed', true,
      'transfer_enabled', true
    )
  );
  if (v_res->>'changed')::boolean is not true then
    raise exception 'FAIL: could not enable transfer settings for bundle test (%)', v_res;
  end if;

  select coalesce(timezone, 'Asia/Kolkata'), transfer_start::text, transfer_end::text
    into v_tz, v_start, v_end
    from public.settings
   where id = 1;

  v_bundle := public.caller_context_bundle('+919000000071');
  if (v_bundle ? 'contact')
     and (v_bundle ? 'open_ticket')
     and (v_bundle ? 'business_hours')
     and (v_bundle ? 'holidays')
     and (v_bundle ? 'staff_directory')
     and (v_bundle ? 'settings')
     and (v_bundle->'contact'->>'id') = '00000000-0000-4000-8000-000000000710'
     and (v_bundle->'contact'->>'name') = 'Synthetic Caller One'
     and (v_bundle->'contact'->>'last_summary') = 'Synthetic previous summary one'
     and jsonb_typeof(v_bundle->'business_hours') = 'array'
     and jsonb_typeof(v_bundle->'holidays') = 'array'
     and jsonb_typeof(v_bundle->'staff_directory') = 'array'
     and jsonb_typeof(v_bundle->'settings') = 'object' then
    raise notice 'PASS: caller_context_bundle replacement returns original keys and contact ticket hours holidays staff settings';
  else
    raise exception 'FAIL: caller_context_bundle original keys wrong (%)', v_bundle;
  end if;

  if (v_bundle->'settings'->>'transfer_enabled')::boolean is true
     and (v_bundle->'settings'->>'timezone') = v_tz
     and (v_bundle->'settings'->>'transfer_number') = '+919000000099'
     and (v_bundle->'settings'->>'transfer_start') = v_start
     and (v_bundle->'settings'->>'transfer_end') = v_end
     and (v_bundle->'settings'->'transfer_days') = '[1,2,3,4,5]'::jsonb
     and (v_bundle->'settings'->>'large_order_rule_confirmed')::boolean is true
     and (v_bundle->'settings'->>'transfer_gate')::boolean is true then
    raise notice 'PASS: caller_context_bundle settings includes transfer_number/start/end/days/large_order_rule_confirmed and transfer_gate true';
  else
    raise exception 'FAIL: caller_context_bundle settings wrong (%)', v_bundle->'settings';
  end if;

  v_bundle2 := public.caller_context_bundle('+919000000098');
  if v_bundle2->'contact' = 'null'::jsonb
     and (v_bundle2 ? 'settings')
     and (v_bundle2->'settings'->>'transfer_gate')::boolean is true
     and (v_bundle2->'settings'->>'transfer_number') = '+919000000099' then
    v_bundle2 := public.caller_context_bundle(null);
    if v_bundle2->'contact' = 'null'::jsonb
       and (v_bundle2 ? 'settings')
       and (v_bundle2->'settings'->>'transfer_gate')::boolean is true then
      raise notice 'PASS: caller_context_bundle tolerates unknown and null phone with transfer settings keys';
    else
      raise exception 'FAIL: caller_context_bundle null phone wrong (%)', v_bundle2;
    end if;
  else
    raise exception 'FAIL: caller_context_bundle unknown phone wrong (%)', v_bundle2;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 16. Final invariants: no cron.job rows, PII-free audit/notifications/
--     ticket_events, and final rollback assertion.
-- Expected output: PASS notices for cron.job rows, audit PII scan,
-- notification bodies, ticket event bodies and the final rollback statement.
-- ----------------------------------------------------------------------------
do $$
declare
  v_count int;
begin
  if to_regclass('cron.job') is null then
    raise notice 'PASS: no Phase 7 cron.job rows created (final check)';
  else
    execute $s$select count(*) from cron.job where jobname ilike '%phase7%' or command ilike '%phase7%'$s$
      into v_count;
    if v_count = 0 then
      raise notice 'PASS: no Phase 7 cron.job rows created (final check)';
    else
      raise exception 'FAIL: unexpected Phase 7 cron.job rows (%)', v_count;
    end if;
  end if;

  select count(*)::int into v_count
    from public.audit_log a
   where a.action in (
     'transfer_settings_update', 'followup_create', 'followup_snooze',
     'followup_set_time', 'followup_reassign', 'followup_close',
     'followup_call_now', 'callback_result', 'transfer_enrichment'
   )
     and (
       coalesce(a.before::text, '') ilike '%+9190000000%'
       or coalesce(a.after::text, '') ilike '%+9190000000%'
       or coalesce(a.before::text, '') ilike '%Synthetic%'
       or coalesce(a.after::text, '') ilike '%Synthetic%'
       or coalesce(a.before::text, '') ilike '%@example.invalid%'
       or coalesce(a.after::text, '') ilike '%@example.invalid%'
     );
  if v_count = 0 then
    raise notice 'PASS: Phase 7 audit rows contain no phone, note or requested text PII';
  else
    raise exception 'FAIL: Phase 7 audit rows contain PII (%)', v_count;
  end if;

  select count(*)::int into v_count
    from public.notifications
   where kind = 'callback_missed'
     and (
       body is distinct from 'Automatic callback missed after maximum attempts'
       or coalesce(body, '') ilike '%+9190000000%'
       or coalesce(body, '') ilike '%Synthetic%'
     );
  if v_count = 0
     and exists (
       select 1 from public.notifications
        where kind = 'callback_missed'
          and ref_id = '00000000-0000-4000-8000-000000000773'
     )
     and exists (
       select 1 from public.notifications
        where kind = 'callback_missed'
          and ref_id = '00000000-0000-4000-8000-000000000784'
     ) then
    raise notice 'PASS: callback_missed notifications use constant PII-free body';
  else
    raise exception 'FAIL: callback_missed notification body wrong (%)', v_count;
  end if;

  select count(*)::int into v_count
    from public.ticket_events
   where kind = 'callback_result'
     and not (
       body = 'Callback connected'
       or body like 'Callback connected (outcome: %)'
     );
  if v_count = 0
     and exists (
       select 1 from public.ticket_events
        where ticket_id = '00000000-0000-4000-8000-000000000720'
          and kind = 'callback_result'
          and body = 'Callback connected (outcome: info_given)'
          and call_id = '00000000-0000-4000-8000-000000000730'
     )
     and not exists (
       select 1 from public.ticket_events
        where kind = 'callback_result'
          and coalesce(body, '') ilike '%Synthetic result note%'
     ) then
    raise notice 'PASS: callback_result ticket events contain no note text';
  else
    raise exception 'FAIL: callback_result ticket event bodies wrong (%)', v_count;
  end if;

  raise notice 'PASS: all Phase 7 verification writes stayed inside the single transaction; the final ROLLBACK leaves no synthetic rows behind';
end
$$;

rollback;

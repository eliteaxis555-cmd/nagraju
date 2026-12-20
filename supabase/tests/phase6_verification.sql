-- ============================================================================
-- Phase 6 verification snippets - migration 014 scope
--
-- NOT A MIGRATION. Run this file manually in Supabase Dashboard -> SQL Editor
-- AFTER pasting 014_editors_knowledge_release.sql. Never add it to the paste
-- order.
--
-- Everything runs inside one BEGIN ... ROLLBACK transaction; the final
-- ROLLBACK discards the transaction so the run leaves no synthetic rows
-- behind. All fixture values are synthetic (fake phones +9190000000xx,
-- synthetic names/summaries, fixed synthetic UUIDs
-- 00000000-0000-4000-8000-0000000006xx, synthetic emails @example.invalid).
-- Every insert/update/assertion runs inside DO blocks (dynamic EXECUTE for
-- fixture writes, SELECT/assignments into locals inside DO blocks) so the
-- file contains no bare DDL/DML lines and stays rollback-only.
--
-- Coverage: function security/grants, knowledge_publications RLS/policy/
-- sequence, settings deployment/verification column defaults, existing
-- service-role-only writes unchanged, trigger presence and no cron.job rows;
-- catalog save validation/no-op/actor-triggered catalog_changes.changed_by/
-- catalog_version bump and server-managed updated_at/updated_by (preseeded
-- old updated_at); import valid/upsert/no-op/atomic reject/updated_by/
-- updated_at; branch save create/update/immutable code/validation/no-op/
-- trigger audit/version bump and updated_at (never updated_by);
-- business_hours + holidays diff/no-op/triggers audit/version; staff save
-- validation/no-op/partial update/audit without name/phone and no
-- catalog_version bump; update_settings allowlist/bounds/callback
-- completeness/scoring merge and band ordering/no-op/audit field names only/
-- no email or whatsapp values; update_agent_modes valid/invalid/no-op/audit;
-- publish_knowledge_block stale version/idempotent/published_catalog_version/
-- audit without text; record_knowledge_applied upserts agents+agent_versions+
-- publication/idempotent/audit; mark_knowledge_staging_tested requires
-- applied version/records/idempotent changed true+false shape; save_user_profile
-- admin-only/self-forbidden/last-admin/insert/update/audit; apply_deployment_step
-- allowlist/audit/state update/failed path; audit entity/entity_id conventions
-- (branches id text, business_hours day_of_week text, holidays YYYY-MM-DD,
-- knowledge_publications publication id text); agent/viewer/manager role
-- rejection on every RPC; no cron.job rows created; rolled back with no
-- synthetic rows left behind.
--
-- Expected output: PASS notices for every proof and a final rollback with no
-- rows left behind.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Function security/grants, knowledge_publications RLS/policy/sequence,
--    settings deployment/verification columns defaults, trigger presence,
--    unchanged service-role-only writes and no cron.job rows (checked BEFORE
--    synthetic inserts).
-- Expected output: PASS notices for all 18 functions SECURITY DEFINER with
-- pinned search_path, service_role-only execute for audit_actor_id and the
-- 13 RPCs, anon/authenticated denial for every function, knowledge_publications
-- RLS/single select-only policy/grants/sequence, settings column types +
-- default false + null deployment fields, all four audit triggers, unchanged
-- service-role-only writes and no Phase 6 cron.job rows.
-- ----------------------------------------------------------------------------
do $$
declare
  v_sig text;
  v_count int;
  v_fn_count int;
  v_table text;
  v_trigger text;
  v_def text;
begin
  v_fn_count := 0;

  foreach v_sig in array array[
    'public.audit_actor_id()',
    'public.log_catalog_item_change()',
    'public.log_branch_change()',
    'public.log_business_hours_change()',
    'public.log_holiday_change()',
    'public.save_catalog_item(uuid,uuid,jsonb)',
    'public.import_catalog_items(uuid,jsonb)',
    'public.publish_knowledge_block(uuid,integer,text,text,jsonb,jsonb,jsonb,text)',
    'public.record_knowledge_applied(uuid,bigint,text,integer,text,text)',
    'public.mark_knowledge_staging_tested(uuid,bigint,text)',
    'public.save_branch(uuid,uuid,jsonb)',
    'public.save_business_hours(uuid,jsonb)',
    'public.save_holidays(uuid,jsonb)',
    'public.save_staff_member(uuid,uuid,jsonb)',
    'public.update_settings(uuid,jsonb)',
    'public.update_agent_modes(uuid,text,text)',
    'public.save_user_profile(uuid,uuid,jsonb)',
    'public.apply_deployment_step(uuid,jsonb)'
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
  raise notice 'PASS: all % Phase 6 functions are SECURITY DEFINER with pinned search_path', v_fn_count;

  foreach v_sig in array array[
    'public.audit_actor_id()',
    'public.save_catalog_item(uuid,uuid,jsonb)',
    'public.import_catalog_items(uuid,jsonb)',
    'public.publish_knowledge_block(uuid,integer,text,text,jsonb,jsonb,jsonb,text)',
    'public.record_knowledge_applied(uuid,bigint,text,integer,text,text)',
    'public.mark_knowledge_staging_tested(uuid,bigint,text)',
    'public.save_branch(uuid,uuid,jsonb)',
    'public.save_business_hours(uuid,jsonb)',
    'public.save_holidays(uuid,jsonb)',
    'public.save_staff_member(uuid,uuid,jsonb)',
    'public.update_settings(uuid,jsonb)',
    'public.update_agent_modes(uuid,text,text)',
    'public.save_user_profile(uuid,uuid,jsonb)',
    'public.apply_deployment_step(uuid,jsonb)'
  ] loop
    if has_function_privilege('service_role', v_sig, 'execute')
       and not has_function_privilege('anon', v_sig, 'execute')
       and not has_function_privilege('authenticated', v_sig, 'execute') then
      raise notice 'PASS: % execute granted only to service_role', v_sig;
    else
      raise exception 'FAIL: % execute privileges wrong', v_sig;
    end if;
  end loop;

  foreach v_sig in array array[
    'public.audit_actor_id()',
    'public.log_catalog_item_change()',
    'public.log_branch_change()',
    'public.log_business_hours_change()',
    'public.log_holiday_change()',
    'public.save_catalog_item(uuid,uuid,jsonb)',
    'public.import_catalog_items(uuid,jsonb)',
    'public.publish_knowledge_block(uuid,integer,text,text,jsonb,jsonb,jsonb,text)',
    'public.record_knowledge_applied(uuid,bigint,text,integer,text,text)',
    'public.mark_knowledge_staging_tested(uuid,bigint,text)',
    'public.save_branch(uuid,uuid,jsonb)',
    'public.save_business_hours(uuid,jsonb)',
    'public.save_holidays(uuid,jsonb)',
    'public.save_staff_member(uuid,uuid,jsonb)',
    'public.update_settings(uuid,jsonb)',
    'public.update_agent_modes(uuid,text,text)',
    'public.save_user_profile(uuid,uuid,jsonb)',
    'public.apply_deployment_step(uuid,jsonb)'
  ] loop
    if not has_function_privilege('anon', v_sig, 'execute')
       and not has_function_privilege('authenticated', v_sig, 'execute') then
      raise notice 'PASS: % execute denied to anon and authenticated', v_sig;
    else
      raise exception 'FAIL: % executable by anon/authenticated', v_sig;
    end if;
  end loop;

  select count(*)::int into v_count
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public'
     and c.relname = 'knowledge_publications'
     and c.relrowsecurity = true;
  if v_count = 1 then
    raise notice 'PASS: knowledge_publications has RLS enabled';
  else
    raise exception 'FAIL: knowledge_publications RLS not enabled (%)', v_count;
  end if;

  select count(*)::int into v_count
    from pg_policies
   where schemaname = 'public'
     and tablename = 'knowledge_publications';
  if v_count = 1 then
    raise notice 'PASS: knowledge_publications has exactly one RLS policy (no write policies)';
  else
    raise exception 'FAIL: knowledge_publications policy count wrong (%)', v_count;
  end if;

  select count(*)::int into v_count
    from pg_policies
   where schemaname = 'public'
     and tablename = 'knowledge_publications'
     and policyname = 'knowledge_publications_select_managers'
     and cmd = 'SELECT'
     and 'authenticated' = any (roles::text[])
     and qual ilike '%is_active_user%'
     and qual ilike '%admin%'
     and qual ilike '%manager%';
  if v_count = 1 then
    raise notice 'PASS: knowledge_publications_select_managers is select-only for active admin/manager';
  else
    raise exception 'FAIL: knowledge_publications select policy wrong (%)', v_count;
  end if;

  if has_table_privilege('authenticated', 'public.knowledge_publications', 'SELECT')
     and not has_table_privilege('authenticated', 'public.knowledge_publications', 'INSERT')
     and not has_table_privilege('authenticated', 'public.knowledge_publications', 'UPDATE')
     and not has_table_privilege('authenticated', 'public.knowledge_publications', 'DELETE')
     and not has_table_privilege('anon', 'public.knowledge_publications', 'SELECT') then
    raise notice 'PASS: knowledge_publications grants are select-only to authenticated and anon denied';
  else
    raise exception 'FAIL: knowledge_publications table privileges wrong';
  end if;

  if not has_sequence_privilege('authenticated', 'public.knowledge_publications_id_seq', 'USAGE')
     and not has_sequence_privilege('authenticated', 'public.knowledge_publications_id_seq', 'SELECT')
     and not has_sequence_privilege('anon', 'public.knowledge_publications_id_seq', 'USAGE')
     and not has_sequence_privilege('anon', 'public.knowledge_publications_id_seq', 'SELECT')
     and has_sequence_privilege('service_role', 'public.knowledge_publications_id_seq', 'USAGE')
     and has_sequence_privilege('service_role', 'public.knowledge_publications_id_seq', 'SELECT') then
    raise notice 'PASS: knowledge_publications sequence revoked from authenticated/anon and granted to service_role';
  else
    raise exception 'FAIL: knowledge_publications sequence privileges wrong';
  end if;

  select count(*)::int into v_count
    from pg_attribute a
    join pg_class c on c.oid = a.attrelid
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public'
     and c.relname = 'settings'
     and a.attnum > 0
     and not a.attisdropped
     and (
       (a.attname = 'deployment_status'
        and format_type(a.atttypid, a.atttypmod) = 'text'
        and not a.attnotnull)
       or (a.attname = 'deployment_app_version'
        and format_type(a.atttypid, a.atttypmod) = 'integer'
        and not a.attnotnull)
       or (a.attname = 'deployment_synced_at'
        and format_type(a.atttypid, a.atttypmod) = 'timestamp with time zone'
        and not a.attnotnull)
       or (a.attname = 'active_version_patch_verified'
        and format_type(a.atttypid, a.atttypmod) = 'boolean'
        and a.attnotnull)
     );
  if v_count = 4 then
    raise notice 'PASS: settings deployment/verification columns exist with expected types and nullability';
  else
    raise exception 'FAIL: settings new columns wrong (%)', v_count;
  end if;

  select pg_get_expr(d.adbin, d.adrelid)::text
    into v_def
    from pg_attrdef d
    join pg_attribute a on a.attrelid = d.adrelid and a.attnum = d.adnum
    join pg_class c on c.oid = a.attrelid
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public'
     and c.relname = 'settings'
     and a.attname = 'active_version_patch_verified';
  if v_def ilike '%false%' then
    raise notice 'PASS: settings.active_version_patch_verified default is false';
  else
    raise exception 'FAIL: active_version_patch_verified default wrong (%)', v_def;
  end if;

  select count(*)::int into v_count
    from public.settings
   where id = 1
     and active_version_patch_verified = false
     and deployment_status is null
     and deployment_app_version is null
     and deployment_synced_at is null;
  if v_count = 1 then
    raise notice 'PASS: settings active_version_patch_verified false and deployment fields null';
  else
    raise exception 'FAIL: settings deployment column defaults wrong (%)', v_count;
  end if;

  foreach v_trigger in array array[
    'catalog_items_audit_change',
    'branches_audit_change',
    'business_hours_audit_change',
    'holidays_audit_change'
  ] loop
    select count(*)::int into v_count
      from pg_trigger tg
      join pg_class c on c.oid = tg.tgrelid
      join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public'
       and tg.tgname = v_trigger
       and not tg.tgisinternal
       and (tg.tgtype & 1) = 1
       and (tg.tgtype & 2) = 0
       and (tg.tgtype & 4) = 4
       and (tg.tgtype & 8) = 8
       and (tg.tgtype & 16) = 16
       and pg_get_triggerdef(tg.oid) ilike '%' || case v_trigger
             when 'catalog_items_audit_change' then 'log_catalog_item_change'
             when 'branches_audit_change' then 'log_branch_change'
             when 'business_hours_audit_change' then 'log_business_hours_change'
             else 'log_holiday_change'
           end || '%';
    if v_count = 1 then
      raise notice 'PASS: % audit trigger exists AFTER INSERT OR UPDATE OR DELETE FOR EACH ROW', v_trigger;
    else
      raise exception 'FAIL: % audit trigger missing or wrong (%)', v_trigger, v_count;
    end if;
  end loop;

  foreach v_table in array array['calls', 'wallet_entries', 'webhook_events', 'tool_requests'] loop
    if not has_table_privilege('authenticated', 'public.' || v_table, 'INSERT')
       and not has_table_privilege('authenticated', 'public.' || v_table, 'UPDATE')
       and not has_table_privilege('authenticated', 'public.' || v_table, 'DELETE')
       and not has_table_privilege('anon', 'public.' || v_table, 'SELECT') then
      raise notice 'PASS: public.% writes remain service-role-only and anon has no access', v_table;
    else
      raise exception 'FAIL: % grants changed', v_table;
    end if;
  end loop;

  if to_regclass('cron.job') is null then
    raise notice 'PASS: no cron.job table or Phase 6 schedule rows exist';
  else
    execute $s$select count(*) from cron.job where jobname ilike '%phase6%' or command ilike '%phase6%'$s$
      into v_count;
    if v_count = 0 then
      raise notice 'PASS: no Phase 6 cron.job rows created';
    else
      raise exception 'FAIL: unexpected Phase 6 cron.job rows (%)', v_count;
    end if;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 2. Synthetic auth.users/profiles fixtures and pre-seeded catalog/branch rows
--    with an OLD updated_at (now() - interval '1 hour'). The old values let
--    updated_at assertions prove the RPC wrote a newer value without ever
--    comparing two now()-stamped values inside this single transaction.
-- Expected output: PASS notice for fixtures.
-- ----------------------------------------------------------------------------
do $$
declare
  v_raised boolean;
begin
  perform pg_catalog.set_config('app.actor_id', '', true);

  execute $q$insert into auth.users (id, email) values ('00000000-0000-4000-8000-000000000601', 'probe-p6-admin@example.invalid')$q$;
  execute $q$insert into auth.users (id, email) values ('00000000-0000-4000-8000-000000000602', 'probe-p6-manager@example.invalid')$q$;
  execute $q$insert into auth.users (id, email) values ('00000000-0000-4000-8000-000000000603', 'probe-p6-agent@example.invalid')$q$;
  execute $q$insert into auth.users (id, email) values ('00000000-0000-4000-8000-000000000604', 'probe-p6-viewer@example.invalid')$q$;
  execute $q$insert into auth.users (id, email) values ('00000000-0000-4000-8000-000000000605', 'probe-p6-inactive@example.invalid')$q$;
  execute $q$insert into auth.users (id, email) values ('00000000-0000-4000-8000-000000000606', 'probe-p6-newuser@example.invalid')$q$;
  execute $q$insert into auth.users (id, email) values ('00000000-0000-4000-8000-000000000608', 'probe-p6-admin2@example.invalid')$q$;

  execute $q$insert into public.profiles (id, full_name, role, active) values ('00000000-0000-4000-8000-000000000601', 'P6 Probe Admin', 'admin', true)$q$;
  execute $q$insert into public.profiles (id, full_name, role, active) values ('00000000-0000-4000-8000-000000000602', 'P6 Probe Manager', 'manager', true)$q$;
  execute $q$insert into public.profiles (id, full_name, role, active) values ('00000000-0000-4000-8000-000000000603', 'P6 Probe Agent', 'agent', true)$q$;
  execute $q$insert into public.profiles (id, full_name, role, active) values ('00000000-0000-4000-8000-000000000604', 'P6 Probe Viewer', 'viewer', true)$q$;
  execute $q$insert into public.profiles (id, full_name, role, active) values ('00000000-0000-4000-8000-000000000605', 'P6 Probe Inactive Admin', 'admin', false)$q$;
  execute $q$insert into public.profiles (id, full_name, role, active) values ('00000000-0000-4000-8000-000000000608', 'P6 Probe Admin2', 'admin', true)$q$;

  execute $q$insert into public.catalog_items (
      id, category, brand, series, price, price_unit, price_approx, pack_sizes,
      recommended, on_request, notes, needs_confirmation, active, updated_by, updated_at
    ) values (
      '00000000-0000-4000-8000-000000000610', 'switches', 'SyntheticBrand',
      'SyntheticSeries', null, null, false, null, false, false, null, true, true,
      null, now() - interval '1 hour'
    )$q$;

  execute $q$insert into public.catalog_items (
      id, category, brand, series, price, price_unit, price_approx, pack_sizes,
      recommended, on_request, notes, needs_confirmation, active, updated_by, updated_at
    ) values (
      '00000000-0000-4000-8000-000000000611', 'wires', 'SyntheticWireBrand',
      'SyntheticSeriesW', null, null, false, array['90', '180'], false, false,
      null, true, true, null, now() - interval '1 hour'
    )$q$;

  execute $q$insert into public.branches (
      id, code, name, sells, phone_e164, address, landmark, hours,
      is_head_office, needs_confirmation, active, sort, updated_at
    ) values (
      '00000000-0000-4000-8000-000000000620', 'synthetic_p6_branch',
      'Synthetic Branch Original', array['Synthetic Goods'], null, null, null,
      null, false, true, true, 5, now() - interval '1 hour'
    )$q$;

  raise notice 'PASS: Phase 6 synthetic auth.users/profiles/catalog/branch fixtures created with old preseeded updated_at values';
end
$$;

-- ----------------------------------------------------------------------------
-- 3. save_catalog_item: insert/update validation, server-managed updated_by
--    and updated_at (greater than preseeded old updated_at), no-op repeat
--    keeping updated_at unchanged, actor-triggered catalog_changes.changed_by
--    and catalog_version bump, allowlisted return JSON.
-- Expected output: PASS notices for insert/update/no-op/validation/return and
-- actor-triggered catalog_changes/version bump.
-- ----------------------------------------------------------------------------
do $$
declare
  v_admin uuid := '00000000-0000-4000-8000-000000000601'::uuid;
  v_manager uuid := '00000000-0000-4000-8000-000000000602'::uuid;
  v_res jsonb;
  v_count int;
  v_version_before int;
  v_version_after int;
  v_old_ts timestamptz;
  v_new_ts timestamptz;
  v_cutoff timestamptz;
  v_new_item_id uuid;
  v_row public.catalog_items%rowtype;
  v_raised boolean;
  v_err text;
begin
  v_cutoff := now() - interval '1 hour';

  -- Insert new catalog item as admin.
  v_version_before := (select catalog_version from public.settings where id = 1);
  v_res := public.save_catalog_item(
    v_admin,
    null,
    jsonb_build_object(
      'category', 'switches',
      'brand', 'SyntheticInsertBrand',
      'series', 'SyntheticInsertSeries',
      'price', 12.5,
      'price_unit', ' per piece ',
      'price_approx', false,
      'pack_sizes', jsonb_build_array('10', '20', '10'),
      'recommended', true,
      'on_request', false,
      'notes', 'Synthetic notes text',
      'needs_confirmation', false,
      'active', true
    )
  );

  if coalesce((v_res->>'ok')::boolean, false)
     and coalesce((v_res->>'changed')::boolean, false)
     and (v_res->'item'->>'id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     and v_res->'item'->>'category' = 'switches'
     and v_res->'item'->>'brand' = 'SyntheticInsertBrand'
     and v_res->'item'->>'series' = 'SyntheticInsertSeries'
     and (v_res->'item'->>'price')::numeric = 12.5
     and v_res->'item'->>'price_unit' = 'per piece'
     and v_res->'item'->'pack_sizes' = '["10","20"]'::jsonb
     and (v_res->'item'->>'recommended')::boolean is true
     and (v_res->'item'->>'needs_confirmation')::boolean is false
     and v_res->'item'->>'updated_by' = v_admin::text
     and (v_res->'item'->>'updated_at')::timestamptz > v_cutoff then
    raise notice 'PASS: save_catalog_item insert trims/dedupes fields and sets updated_by=actor and updated_at > old cutoff';
  else
    raise exception 'FAIL: save_catalog_item insert result wrong (%)', v_res;
  end if;

  v_new_item_id := (v_res->'item'->>'id')::uuid;
  select * into v_row from public.catalog_items where id = v_new_item_id;
  if v_row.id = v_new_item_id
     and v_row.updated_by = v_admin
     and v_row.updated_at > v_cutoff
     and v_row.pack_sizes = array['10', '20'] then
    raise notice 'PASS: save_catalog_item insert persists updated_by=actor and updated_at and catalog trigger writes catalog_changes.changed_by=actor';
  else
    raise exception 'FAIL: save_catalog_item insert persistence wrong (%)', to_jsonb(v_row);
  end if;

  select count(*)::int into v_count
    from public.catalog_changes cc
   where cc.item_id = v_new_item_id
     and cc.changed_by = v_admin;
  if v_count = 1 then
    raise notice 'PASS: catalog_items_audit_change trigger writes catalog_changes with changed_by=actor and item_id=catalog id';
  else
    raise exception 'FAIL: catalog_changes insert attribution wrong (%)', v_count;
  end if;

  -- Update pre-seeded row 610 as manager; updated_at must beat the old value.
  v_old_ts := (select updated_at from public.catalog_items where id = '00000000-0000-4000-8000-000000000610');
  v_version_before := (select catalog_version from public.settings where id = 1);
  v_res := public.save_catalog_item(
    v_manager,
    '00000000-0000-4000-8000-000000000610'::uuid,
    jsonb_build_object('price', 25, 'price_unit', 'per piece', 'needs_confirmation', false)
  );
  if coalesce((v_res->>'ok')::boolean, false)
     and coalesce((v_res->>'changed')::boolean, false)
     and (v_res->'item'->>'price')::numeric = 25
     and v_res->'item'->>'price_unit' = 'per piece'
     and (v_res->'item'->>'needs_confirmation')::boolean is false
     and v_res->'item'->>'updated_by' = v_manager::text
     and (v_res->'item'->>'updated_at')::timestamptz > v_old_ts then
    raise notice 'PASS: save_catalog_item update sets updated_by=manager and updated_at greater than preseeded old updated_at';
  else
    raise exception 'FAIL: save_catalog_item update result wrong (%)', v_res;
  end if;

  v_version_after := (select catalog_version from public.settings where id = 1);
  select * into v_row from public.catalog_items where id = '00000000-0000-4000-8000-000000000610';
  select count(*)::int into v_count
    from public.catalog_changes cc
   where cc.item_id = '00000000-0000-4000-8000-000000000610'
     and cc.changed_by = v_manager;
  if v_version_after = v_version_before + 1
     and v_row.updated_by = v_manager
     and v_row.updated_at > v_old_ts
     and v_count = 1 then
    raise notice 'PASS: save_catalog_item update bumps catalog_version once and attributes catalog_changes.changed_by=actor';
  else
    raise exception 'FAIL: save_catalog_item update trigger/version wrong (version %->%, changes %, row %)',
      v_version_before, v_version_after, v_count, to_jsonb(v_row);
  end if;

  -- No-op repeat must return changed=false, keep updated_at unchanged and not bump version.
  v_new_ts := v_row.updated_at;
  v_version_before := (select catalog_version from public.settings where id = 1);
  v_res := public.save_catalog_item(
    v_manager,
    '00000000-0000-4000-8000-000000000610'::uuid,
    jsonb_build_object('price', 25, 'price_unit', 'per piece', 'needs_confirmation', false)
  );
  v_version_after := (select catalog_version from public.settings where id = 1);
  select * into v_row from public.catalog_items where id = '00000000-0000-4000-8000-000000000610';
  if coalesce((v_res->>'changed')::boolean, true) = false
     and (v_res->'item'->>'updated_at')::timestamptz = v_new_ts
     and v_row.updated_at = v_new_ts
     and v_row.updated_by = v_manager
     and v_version_after = v_version_before then
    raise notice 'PASS: save_catalog_item no-op repeat returns changed false, keeps updated_at unchanged and does not bump catalog_version';
  else
    raise exception 'FAIL: save_catalog_item no-op wrong (%)', v_res;
  end if;

  select count(*)::int into v_count
    from public.catalog_changes cc
   where cc.item_id = '00000000-0000-4000-8000-000000000610'
     and cc.changed_by = v_manager;
  if v_count = 1 then
    raise notice 'PASS: save_catalog_item no-op repeat writes no catalog_changes row';
  else
    raise exception 'FAIL: catalog_changes count after no-op wrong (%)', v_count;
  end if;

  -- Allowlisted return JSON key set (including id, updated_at, updated_by).
  v_res := public.save_catalog_item(
    v_manager,
    '00000000-0000-4000-8000-000000000610'::uuid,
    jsonb_build_object('price', 25)
  );
  select count(*)::int into v_count
    from jsonb_object_keys(v_res->'item') as k(key);
  if coalesce((v_res->>'changed')::boolean, true) = false
     and v_count = 15
     and (v_res->'item' ? 'id')
     and (v_res->'item' ? 'updated_at')
     and (v_res->'item' ? 'updated_by')
     and (v_res->'item' ? 'needs_confirmation')
     and (v_res->'item' ? 'active') then
    raise notice 'PASS: save_catalog_item returns allowlisted item JSON including id, updated_at and updated_by';
  else
    raise exception 'FAIL: save_catalog_item return key set wrong (%)', v_res;
  end if;

  -- Validation failures apply nothing.
  v_version_before := (select catalog_version from public.settings where id = 1);
  v_raised := false;
  v_err := null;
  begin
    perform public.save_catalog_item(v_admin, null, jsonb_build_object('category', 'bogus', 'brand', 'SyntheticBad'));
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_payload' then
    raise notice 'PASS: save_catalog_item rejects invalid category with invalid_payload';
  else
    raise exception 'FAIL: invalid category expected invalid_payload (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.save_catalog_item(v_admin, null, jsonb_build_object('category', 'switches', 'brand', 'SyntheticNoPrice', 'price', -1));
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_payload' then
    raise notice 'PASS: save_catalog_item rejects out-of-range price with invalid_payload';
  else
    raise exception 'FAIL: invalid price expected invalid_payload (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.save_catalog_item(v_admin, null, jsonb_build_object('category', 'switches', 'brand', 'SyntheticBadBool', 'recommended', 'yes'));
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_payload' then
    raise notice 'PASS: save_catalog_item rejects non-boolean flags with invalid_payload';
  else
    raise exception 'FAIL: non-boolean expected invalid_payload (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.save_catalog_item(v_admin, null, jsonb_build_object('category', 'switches', 'brand', 'SyntheticBadKey', 'updated_by', 'x'));
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_payload' then
    raise notice 'PASS: save_catalog_item rejects unknown/updated_by keys with invalid_payload';
  else
    raise exception 'FAIL: unknown key expected invalid_payload (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.save_catalog_item(v_admin, null, jsonb_build_array('not-an-object'));
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_payload' then
    raise notice 'PASS: save_catalog_item rejects non-object input with invalid_payload';
  else
    raise exception 'FAIL: non-object expected invalid_payload (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.save_catalog_item(v_admin, '00000000-0000-4000-8000-000000000699'::uuid, jsonb_build_object('price', 10));
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'item_not_found' then
    raise notice 'PASS: save_catalog_item unknown update id raises item_not_found';
  else
    raise exception 'FAIL: missing item expected item_not_found (raised=%, err=%)', v_raised, v_err;
  end if;

  v_version_after := (select catalog_version from public.settings where id = 1);
  if v_version_after = v_version_before then
    raise notice 'PASS: save_catalog_item rejected writes leave catalog_version unchanged';
  else
    raise exception 'FAIL: rejected save_catalog_item changed catalog_version (%->%)', v_version_before, v_version_after;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 4. import_catalog_items: valid upsert/insert with defaults, updated_by=actor
--    and updated_at greater than preseeded old updated_at, no-op repeat,
--    atomic invalid rejection (invalid_import) and bounds.
-- Expected output: PASS notices for upsert/defaults/updated_at/no-op/atomic
-- reject and validation.
-- ----------------------------------------------------------------------------
do $$
declare
  v_admin uuid := '00000000-0000-4000-8000-000000000601'::uuid;
  v_rows jsonb;
  v_res jsonb;
  v_count int;
  v_version_before int;
  v_version_after int;
  v_old_ts timestamptz;
  v_upd_ts timestamptz;
  v_ins_ts timestamptz;
  v_cutoff timestamptz;
  v_row public.catalog_items%rowtype;
  v_raised boolean;
  v_err text;
  v_many jsonb;
begin
  v_cutoff := now() - interval '1 hour';
  v_rows := jsonb_build_array(
    jsonb_build_object(
      'category', 'wires',
      'brand', 'SyntheticWireBrand',
      'series', 'SyntheticSeriesW',
      'price', 45,
      'price_unit', 'per coil',
      'price_approx', true,
      'pack_sizes', jsonb_build_array('90', '180'),
      'recommended', true,
      'on_request', false,
      'notes', 'Synthetic import note',
      'needs_confirmation', false,
      'active', true
    ),
    jsonb_build_object(
      'category', 'lighting',
      'brand', 'SyntheticImportBrand',
      'series', null,
      'price', null,
      'price_unit', null
    )
  );

  v_old_ts := (select updated_at from public.catalog_items where id = '00000000-0000-4000-8000-000000000611');
  v_version_before := (select catalog_version from public.settings where id = 1);
  v_res := public.import_catalog_items(v_admin, v_rows);
  v_version_after := (select catalog_version from public.settings where id = 1);

  if coalesce((v_res->>'ok')::boolean, false)
     and (v_res->>'processed')::int = 2
     and (v_res->>'inserted')::int = 1
     and (v_res->>'updated')::int = 1
     and (v_res->>'unchanged')::int = 0 then
    raise notice 'PASS: import_catalog_items returns processed=2 inserted=1 updated=1 unchanged=0';
  else
    raise exception 'FAIL: import_catalog_items counts wrong (%)', v_res;
  end if;

  select * into v_row from public.catalog_items where id = '00000000-0000-4000-8000-000000000611';
  v_upd_ts := v_row.updated_at;
  if v_row.price = 45
     and v_row.price_unit = 'per coil'
     and v_row.price_approx is true
     and v_row.notes = 'Synthetic import note'
     and v_row.needs_confirmation is false
     and v_row.recommended is true
     and v_row.updated_by = v_admin
     and v_row.updated_at > v_old_ts then
    raise notice 'PASS: import_catalog_items upsert updates existing row with updated_by=actor and updated_at greater than preseeded old updated_at';
  else
    raise exception 'FAIL: import upsert row wrong (%)', to_jsonb(v_row);
  end if;

  select * into v_row from public.catalog_items
   where category = 'lighting'
     and brand = 'SyntheticImportBrand'
     and series is null;
  v_ins_ts := v_row.updated_at;
  if v_row.id is not null
     and v_row.price is null
     and v_row.price_unit is null
     and v_row.price_approx is false
     and v_row.recommended is false
     and v_row.on_request is false
     and v_row.needs_confirmation is true
     and v_row.active is true
     and v_row.updated_by = v_admin
     and v_row.updated_at > v_cutoff then
    raise notice 'PASS: import_catalog_items inserts new row with defaults and updated_by=actor';
  else
    raise exception 'FAIL: import inserted row wrong (%)', to_jsonb(v_row);
  end if;

  if v_version_after = v_version_before + 2 then
    raise notice 'PASS: import_catalog_items bumps catalog_version once per inserted/updated row (2 rows)';
  else
    raise exception 'FAIL: import catalog_version bump wrong (%->%)', v_version_before, v_version_after;
  end if;

  -- Identical repeat: all unchanged, no DML, updated_at untouched, no version bump.
  v_version_before := (select catalog_version from public.settings where id = 1);
  v_res := public.import_catalog_items(v_admin, v_rows);
  v_version_after := (select catalog_version from public.settings where id = 1);
  if coalesce((v_res->>'processed')::int, -1) = 2
     and (v_res->>'inserted')::int = 0
     and (v_res->>'updated')::int = 0
     and (v_res->>'unchanged')::int = 2
     and v_version_after = v_version_before
     and (select updated_at from public.catalog_items where id = '00000000-0000-4000-8000-000000000611') = v_upd_ts
     and (select updated_at from public.catalog_items where category = 'lighting' and brand = 'SyntheticImportBrand' and series is null) = v_ins_ts then
    raise notice 'PASS: import_catalog_items identical repeat returns unchanged=2 with no DML, no updated_at change and no catalog_version bump';
  else
    raise exception 'FAIL: import no-op wrong (%)', v_res;
  end if;

  -- Atomic reject: first row valid, second invalid -> nothing applied.
  v_version_before := (select catalog_version from public.settings where id = 1);
  v_raised := false;
  v_err := null;
  begin
    perform public.import_catalog_items(
      v_admin,
      jsonb_build_array(
        jsonb_build_object('category', 'other', 'brand', 'SyntheticAtomicBrand'),
        jsonb_build_object('category', 'bogus', 'brand', 'SyntheticAtomicBad')
      )
    );
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  select count(*)::int into v_count from public.catalog_items where brand = 'SyntheticAtomicBrand';
  v_version_after := (select catalog_version from public.settings where id = 1);
  if v_raised and v_err = 'invalid_import' and v_count = 0 and v_version_after = v_version_before then
    raise notice 'PASS: import_catalog_items rejects invalid rows atomically (invalid_import, no writes, no catalog_version bump)';
  else
    raise exception 'FAIL: import atomic reject wrong (raised=%, err=%, rows=%, version %->%)',
      v_raised, v_err, v_count, v_version_before, v_version_after;
  end if;

  -- Shape/bounds validation errors.
  v_raised := false;
  v_err := null;
  begin
    perform public.import_catalog_items(v_admin, jsonb_build_object('category', 'other'));
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_import' then
    raise notice 'PASS: import_catalog_items rejects non-array input with invalid_import';
  else
    raise exception 'FAIL: import non-array expected invalid_import (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.import_catalog_items(v_admin, '[]'::jsonb);
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_import' then
    raise notice 'PASS: import_catalog_items rejects empty array with invalid_import';
  else
    raise exception 'FAIL: import empty expected invalid_import (raised=%, err=%)', v_raised, v_err;
  end if;

  v_many := (
    select jsonb_agg(jsonb_build_object('category', 'other', 'brand', 'SyntheticBulkBrand'))
      from generate_series(1, 501) as g
  );
  v_raised := false;
  v_err := null;
  begin
    perform public.import_catalog_items(v_admin, v_many);
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_import' then
    raise notice 'PASS: import_catalog_items rejects more than 500 rows with invalid_import';
  else
    raise exception 'FAIL: import >500 rows expected invalid_import (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.import_catalog_items(
      v_admin,
      jsonb_build_array(jsonb_build_object('category', 'other', 'brand', 'SyntheticMissingBrandCheck', 'extra', true))
    );
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_import' then
    raise notice 'PASS: import_catalog_items rejects unknown keys per row with invalid_import';
  else
    raise exception 'FAIL: import unknown key expected invalid_import (raised=%, err=%)', v_raised, v_err;
  end if;

  select count(*)::int into v_count
    from public.catalog_changes cc
   where cc.item_id = '00000000-0000-4000-8000-000000000611'
     and cc.changed_by = v_admin;
  if v_count >= 1 then
    raise notice 'PASS: import_catalog_items trigger rows attribute catalog_changes.changed_by=actor';
  else
    raise exception 'FAIL: import catalog_changes attribution wrong (%)', v_count;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 5. save_branch: update trims/normalises, stores hours as a JSONB string,
--    sets updated_at greater than preseeded old value (never references the
--    absent updated_by column), trigger audits branch_update/branch_insert with
--    entity='branches', entity_id=id::text and bumps catalog_version; create
--    unique code slug; immutable code; no-op; validation errors.
-- Expected output: PASS notices for update/insert/no-op/code immutability/
-- validation/audit and version bumps.
-- ----------------------------------------------------------------------------
do $$
declare
  v_admin uuid := '00000000-0000-4000-8000-000000000601'::uuid;
  v_res jsonb;
  v_count int;
  v_version_before int;
  v_version_after int;
  v_old_ts timestamptz;
  v_new_ts timestamptz;
  v_cutoff timestamptz;
  v_new_branch_id uuid;
  v_row public.branches%rowtype;
  v_raised boolean;
  v_err text;
begin
  v_cutoff := now() - interval '1 hour';

  -- Update pre-seeded branch 620.
  v_old_ts := (select updated_at from public.branches where id = '00000000-0000-4000-8000-000000000620');
  v_version_before := (select catalog_version from public.settings where id = 1);
  v_res := public.save_branch(
    v_admin,
    '00000000-0000-4000-8000-000000000620'::uuid,
    jsonb_build_object(
      'name', '  Synthetic Branch Updated  ',
      'sells', jsonb_build_array(' Synthetic A ', 'Synthetic A', '', 'Synthetic B'),
      'phone_e164', ' +919000000062 ',
      'address', 'Synthetic Address',
      'landmark', 'Synthetic Landmark',
      'hours', '  Mon-Sat 9-7  ',
      'is_head_office', false,
      'needs_confirmation', false,
      'active', true,
      'sort', 7
    )
  );
  v_version_after := (select catalog_version from public.settings where id = 1);
  select * into v_row from public.branches where id = '00000000-0000-4000-8000-000000000620';

  if coalesce((v_res->>'ok')::boolean, false)
     and coalesce((v_res->>'changed')::boolean, false)
     and v_res->'branch'->>'id' = '00000000-0000-4000-8000-000000000620'
     and v_res->'branch'->>'name' = 'Synthetic Branch Updated'
     and v_res->'branch'->'sells' = '["Synthetic A","Synthetic B"]'::jsonb
     and v_res->'branch'->>'phone_e164' = '+919000000062'
     and v_res->'branch'->>'hours' = 'Mon-Sat 9-7'
     and (v_res->'branch'->>'sort')::int = 7
     and (v_res->'branch'->>'updated_at')::timestamptz > v_old_ts then
    raise notice 'PASS: save_branch update trims/normalises fields, stores hours as JSONB string and sets updated_at > preseeded old updated_at';
  else
    raise exception 'FAIL: save_branch update result wrong (%)', v_res;
  end if;

  if v_row.updated_at > v_old_ts
     and v_row.hours = to_jsonb('Mon-Sat 9-7'::text)
     and v_row.sells = array['Synthetic A', 'Synthetic B']
     and v_version_after = v_version_before + 1 then
    raise notice 'PASS: save_branch update persists updated_at greater than preseeded old updated_at and bumps catalog_version once';
  else
    raise exception 'FAIL: save_branch update persistence wrong (version %->%, row %)',
      v_version_before, v_version_after, to_jsonb(v_row);
  end if;

  select count(*)::int into v_count
    from public.audit_log a
   where a.action = 'branch_update'
     and a.entity = 'branches'
     and a.entity_id = '00000000-0000-4000-8000-000000000620'
     and a.user_id = v_admin
     and a.before is not null
     and a.after is not null;
  if v_count = 1 then
    raise notice 'PASS: save_branch update trigger audits branch_update with entity branches, entity_id id::text and user_id=actor';
  else
    raise exception 'FAIL: branch_update audit wrong (%)', v_count;
  end if;

  -- No-op repeat: no UPDATE, no trigger audit, no version bump.
  v_new_ts := v_row.updated_at;
  v_version_before := (select catalog_version from public.settings where id = 1);
  v_res := public.save_branch(
    v_admin,
    '00000000-0000-4000-8000-000000000620'::uuid,
    jsonb_build_object(
      'name', '  Synthetic Branch Updated  ',
      'sells', jsonb_build_array(' Synthetic A ', 'Synthetic A', '', 'Synthetic B'),
      'phone_e164', ' +919000000062 ',
      'address', 'Synthetic Address',
      'landmark', 'Synthetic Landmark',
      'hours', '  Mon-Sat 9-7  ',
      'is_head_office', false,
      'needs_confirmation', false,
      'active', true,
      'sort', 7
    )
  );
  v_version_after := (select catalog_version from public.settings where id = 1);
  select count(*)::int into v_count
    from public.audit_log a
   where a.action = 'branch_update'
     and a.entity_id = '00000000-0000-4000-8000-000000000620'
     and a.user_id = v_admin;
  if coalesce((v_res->>'changed')::boolean, true) = false
     and (select updated_at from public.branches where id = '00000000-0000-4000-8000-000000000620') = v_new_ts
     and v_version_after = v_version_before
     and v_count = 1 then
    raise notice 'PASS: save_branch no-op repeat returns changed false with no trigger audit and no catalog_version bump';
  else
    raise exception 'FAIL: save_branch no-op wrong (%)', v_res;
  end if;

  -- Create a new branch with a unique slug.
  v_version_before := (select catalog_version from public.settings where id = 1);
  v_res := public.save_branch(
    v_admin,
    null,
    jsonb_build_object(
      'code', 'synthetic_p6_new',
      'name', 'Synthetic New Branch',
      'sells', jsonb_build_array('Synthetic Goods'),
      'sort', 9
    )
  );
  v_version_after := (select catalog_version from public.settings where id = 1);
  v_new_branch_id := (v_res->'branch'->>'id')::uuid;
  select count(*)::int into v_count
    from public.audit_log a
   where a.action = 'branch_insert'
     and a.entity = 'branches'
     and a.entity_id = v_new_branch_id::text
     and a.user_id = v_admin;
  if coalesce((v_res->>'changed')::boolean, false)
     and v_new_branch_id is not null
     and v_res->'branch'->>'code' = 'synthetic_p6_new'
     and (v_res->'branch'->>'updated_at')::timestamptz > v_cutoff
     and v_version_after = v_version_before + 1
     and v_count = 1 then
    raise notice 'PASS: save_branch create inserts unique code slug branch, audits branch_insert with entity branches and bumps catalog_version';
  else
    raise exception 'FAIL: save_branch create wrong (%)', v_res;
  end if;

  -- Validation and immutable code checks apply nothing.
  v_version_before := (select catalog_version from public.settings where id = 1);

  v_raised := false;
  v_err := null;
  begin
    perform public.save_branch(
      v_admin,
      '00000000-0000-4000-8000-000000000620'::uuid,
      jsonb_build_object('code', 'changed_code')
    );
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_payload' then
    raise notice 'PASS: save_branch rejects code changes on update with invalid_payload';
  else
    raise exception 'FAIL: immutable code expected invalid_payload (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.save_branch(v_admin, null, jsonb_build_object('code', 'synthetic_p6_new', 'name', 'Synthetic Duplicate'));
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_payload' then
    raise notice 'PASS: save_branch rejects duplicate code with invalid_payload';
  else
    raise exception 'FAIL: duplicate code expected invalid_payload (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.save_branch(v_admin, null, jsonb_build_object('code', 'Bad Code!', 'name', 'Synthetic Bad Code'));
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_payload' then
    raise notice 'PASS: save_branch rejects non-slug code with invalid_payload';
  else
    raise exception 'FAIL: bad slug expected invalid_payload (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.save_branch(v_admin, null, jsonb_build_object('code', 'synthetic_p6_bad1', 'name', 'Synthetic Bad Phone', 'phone_e164', 'not-a-phone'));
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_payload' then
    raise notice 'PASS: save_branch rejects invalid phone with invalid_payload';
  else
    raise exception 'FAIL: bad phone expected invalid_payload (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.save_branch(v_admin, null, jsonb_build_object('code', 'synthetic_p6_bad2', 'name', 'Synthetic Bad Sort', 'sort', 1001));
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_payload' then
    raise notice 'PASS: save_branch rejects sort out of range with invalid_payload';
  else
    raise exception 'FAIL: bad sort expected invalid_payload (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.save_branch(v_admin, null, jsonb_build_object('code', 'synthetic_p6_bad3', 'name', 'Synthetic Bad Hours', 'hours', jsonb_build_object('open', '09:00')));
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_payload' then
    raise notice 'PASS: save_branch rejects non-string hours object with invalid_payload';
  else
    raise exception 'FAIL: object hours expected invalid_payload (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.save_branch(v_admin, '00000000-0000-4000-8000-000000000699'::uuid, jsonb_build_object('name', 'Synthetic Missing Branch'));
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'branch_not_found' then
    raise notice 'PASS: save_branch unknown update id raises branch_not_found';
  else
    raise exception 'FAIL: missing branch expected branch_not_found (raised=%, err=%)', v_raised, v_err;
  end if;

  v_version_after := (select catalog_version from public.settings where id = 1);
  if v_version_after = v_version_before then
    raise notice 'PASS: save_branch rejected writes leave catalog_version unchanged';
  else
    raise exception 'FAIL: rejected save_branch changed catalog_version (%->%)', v_version_before, v_version_after;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 6. save_business_hours: empty array clears; insert/update/delete diff;
--    no-op changed=false with no DML/audit/version bump; triggers write
--    business_hours_insert|update|delete with entity='business_hours',
--    entity_id=day_of_week::text and bump catalog_version; validation.
-- Expected output: PASS notices for clear/insert/no-op/diff/validation/audit.
-- ----------------------------------------------------------------------------
do $$
declare
  v_admin uuid := '00000000-0000-4000-8000-000000000601'::uuid;
  v_res jsonb;
  v_count int;
  v_version_before int;
  v_version_after int;
  v_raised boolean;
  v_err text;
begin
  -- Clear any pre-existing rows (ignore first result), then prove empty->empty no-op.
  v_res := public.save_business_hours(v_admin, '[]'::jsonb);
  v_version_before := (select catalog_version from public.settings where id = 1);
  v_res := public.save_business_hours(v_admin, '[]'::jsonb);
  v_version_after := (select catalog_version from public.settings where id = 1);
  if coalesce((v_res->>'changed')::boolean, true) = false
     and v_version_after = v_version_before then
    raise notice 'PASS: save_business_hours empty array clears all rows and empty->empty returns changed false';
  else
    raise exception 'FAIL: save_business_hours empty clear wrong (%)', v_res;
  end if;

  v_version_before := (select catalog_version from public.settings where id = 1);
  v_res := public.save_business_hours(
    v_admin,
    jsonb_build_array(
      jsonb_build_object('day_of_week', 1, 'closed', false, 'open_time', '09:00', 'close_time', '18:00'),
      jsonb_build_object('day_of_week', 2, 'closed', true)
    )
  );
  v_version_after := (select catalog_version from public.settings where id = 1);

  if coalesce((v_res->>'changed')::boolean, false)
     and v_version_after = v_version_before + 2
     and (select count(*)::int from public.business_hours) = 2
     and (select open_time from public.business_hours where day_of_week = 1) = time '09:00'
     and (select close_time from public.business_hours where day_of_week = 1) = time '18:00'
     and (select closed from public.business_hours where day_of_week = 1) is false
     and (select closed from public.business_hours where day_of_week = 2) is true
     and (select open_time from public.business_hours where day_of_week = 2) is null then
    raise notice 'PASS: save_business_hours inserts changed days and bumps catalog_version once per row';
  else
    raise exception 'FAIL: save_business_hours insert wrong (version %->%, res %)', v_version_before, v_version_after, v_res;
  end if;

  select count(*)::int into v_count
    from public.audit_log a
   where a.action = 'business_hours_insert'
     and a.entity = 'business_hours'
     and a.entity_id = '1'
     and a.user_id = v_admin;
  if v_count = 1 then
    raise notice 'PASS: save_business_hours insert trigger audits business_hours_insert entity business_hours entity_id day_of_week::text';
  else
    raise exception 'FAIL: business_hours insert audit wrong (%)', v_count;
  end if;

  -- No-op repeat.
  v_version_before := (select catalog_version from public.settings where id = 1);
  v_res := public.save_business_hours(
    v_admin,
    jsonb_build_array(
      jsonb_build_object('day_of_week', 1, 'closed', false, 'open_time', '09:00', 'close_time', '18:00'),
      jsonb_build_object('day_of_week', 2, 'closed', true)
    )
  );
  v_version_after := (select catalog_version from public.settings where id = 1);
  select count(*)::int into v_count
    from public.audit_log a
   where a.action = 'business_hours_insert'
     and a.entity = 'business_hours'
     and a.entity_id = '1'
     and a.user_id = v_admin;
  if coalesce((v_res->>'changed')::boolean, true) = false
     and v_version_after = v_version_before
     and v_count = 1 then
    raise notice 'PASS: save_business_hours same-value repeat returns changed false with no DML, audit or catalog_version bump';
  else
    raise exception 'FAIL: save_business_hours no-op wrong (%)', v_res;
  end if;

  -- Diff: update day 1, delete day 2, insert day 3.
  v_version_before := (select catalog_version from public.settings where id = 1);
  v_res := public.save_business_hours(
    v_admin,
    jsonb_build_array(
      jsonb_build_object('day_of_week', 1, 'closed', true),
      jsonb_build_object('day_of_week', 3, 'closed', false, 'open_time', '10:00', 'close_time', '16:00')
    )
  );
  v_version_after := (select catalog_version from public.settings where id = 1);
  if coalesce((v_res->>'changed')::boolean, false)
     and v_version_after = v_version_before + 3
     and (select closed from public.business_hours where day_of_week = 1) is true
     and (select open_time from public.business_hours where day_of_week = 1) is null
     and (select count(*)::int from public.business_hours where day_of_week = 2) = 0
     and (select open_time from public.business_hours where day_of_week = 3) = time '10:00'
     and (select closed from public.business_hours where day_of_week = 3) is false then
    raise notice 'PASS: save_business_hours diff upserts changed, inserts new and deletes absent days with catalog_version bumps';
  else
    raise exception 'FAIL: save_business_hours diff wrong (version %->%, res %)', v_version_before, v_version_after, v_res;
  end if;

  select count(*)::int into v_count
    from public.audit_log a
   where a.action = 'business_hours_update'
     and a.entity = 'business_hours'
     and a.entity_id = '1'
     and a.user_id = v_admin;
  if v_count = 1 then
    raise notice 'PASS: save_business_hours update triggers business_hours_update audit entity_id day_of_week::text';
  else
    raise exception 'FAIL: business_hours update audit wrong (%)', v_count;
  end if;

  select count(*)::int into v_count
    from public.audit_log a
   where a.action = 'business_hours_delete'
     and a.entity = 'business_hours'
     and a.entity_id = '2'
     and a.user_id = v_admin;
  if v_count = 1 then
    raise notice 'PASS: save_business_hours delete triggers business_hours_delete audit entity_id day_of_week::text';
  else
    raise exception 'FAIL: business_hours delete audit wrong (%)', v_count;
  end if;

  select count(*)::int into v_count
    from public.audit_log a
   where a.action = 'business_hours_insert'
     and a.entity = 'business_hours'
     and a.entity_id = '3'
     and a.user_id = v_admin;
  if v_count = 1 then
    raise notice 'PASS: save_business_hours insert day 3 triggers business_hours_insert audit entity_id 3';
  else
    raise exception 'FAIL: business_hours insert day 3 audit wrong (%)', v_count;
  end if;

  -- Validation errors.
  v_version_before := (select catalog_version from public.settings where id = 1);

  v_raised := false;
  v_err := null;
  begin
    perform public.save_business_hours(
      v_admin,
      jsonb_build_array(
        jsonb_build_object('day_of_week', 4, 'closed', true),
        jsonb_build_object('day_of_week', 4, 'closed', true)
      )
    );
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_payload' then
    raise notice 'PASS: save_business_hours rejects duplicate days with invalid_payload';
  else
    raise exception 'FAIL: duplicate hours day expected invalid_payload (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.save_business_hours(
      v_admin,
      jsonb_build_array(jsonb_build_object('day_of_week', 4, 'closed', false, 'open_time', '09:00'))
    );
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_payload' then
    raise notice 'PASS: save_business_hours rejects closed=false missing times with invalid_payload';
  else
    raise exception 'FAIL: closed without times expected invalid_payload (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.save_business_hours(
      v_admin,
      jsonb_build_array(jsonb_build_object('day_of_week', 4, 'closed', false, 'open_time', '25:00', 'close_time', '18:00'))
    );
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_payload' then
    raise notice 'PASS: save_business_hours rejects invalid time with invalid_payload';
  else
    raise exception 'FAIL: invalid time expected invalid_payload (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.save_business_hours(
      v_admin,
      jsonb_build_array(jsonb_build_object('day_of_week', 4, 'closed', true, 'bogus', 1))
    );
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_payload' then
    raise notice 'PASS: save_business_hours rejects unknown keys with invalid_payload';
  else
    raise exception 'FAIL: hours unknown key expected invalid_payload (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.save_business_hours(v_admin, jsonb_build_object('day_of_week', 1));
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_payload' then
    raise notice 'PASS: save_business_hours rejects non-array input with invalid_payload';
  else
    raise exception 'FAIL: hours non-array expected invalid_payload (raised=%, err=%)', v_raised, v_err;
  end if;

  v_version_after := (select catalog_version from public.settings where id = 1);
  if v_version_after = v_version_before then
    raise notice 'PASS: save_business_hours rejected writes leave catalog_version unchanged';
  else
    raise exception 'FAIL: rejected save_business_hours changed catalog_version (%->%)', v_version_before, v_version_after;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 7. save_holidays: empty array clears; insert real dates; no-op; diff
--    update/insert/delete; triggers write holiday_insert|update|delete with
--    entity='holidays', entity_id=YYYY-MM-DD and bump catalog_version;
--    duplicate / invalid calendar dates / bad formats / overlong names rejected.
-- Expected output: PASS notices for clear/insert/no-op/diff/validation/audit.
-- ----------------------------------------------------------------------------
do $$
declare
  v_admin uuid := '00000000-0000-4000-8000-000000000601'::uuid;
  v_res jsonb;
  v_count int;
  v_version_before int;
  v_version_after int;
  v_raised boolean;
  v_err text;
begin
  v_res := public.save_holidays(v_admin, '[]'::jsonb);
  v_version_before := (select catalog_version from public.settings where id = 1);
  v_res := public.save_holidays(v_admin, '[]'::jsonb);
  v_version_after := (select catalog_version from public.settings where id = 1);
  if coalesce((v_res->>'changed')::boolean, true) = false
     and v_version_after = v_version_before then
    raise notice 'PASS: save_holidays empty array clears all rows and empty->empty returns changed false';
  else
    raise exception 'FAIL: save_holidays empty clear wrong (%)', v_res;
  end if;

  v_version_before := (select catalog_version from public.settings where id = 1);
  v_res := public.save_holidays(
    v_admin,
    jsonb_build_array(
      jsonb_build_object('day', '2026-01-26', 'name', 'Synthetic Holiday A'),
      jsonb_build_object('day', '2026-08-15', 'name', 'Synthetic Holiday B')
    )
  );
  v_version_after := (select catalog_version from public.settings where id = 1);
  if coalesce((v_res->>'changed')::boolean, false)
     and v_version_after = v_version_before + 2
     and (select count(*)::int from public.holidays) = 2
     and (select name from public.holidays where day = date '2026-01-26') = 'Synthetic Holiday A'
     and (select name from public.holidays where day = date '2026-08-15') = 'Synthetic Holiday B' then
    raise notice 'PASS: save_holidays inserts rows and bumps catalog_version once per row';
  else
    raise exception 'FAIL: save_holidays insert wrong (version %->%, res %)', v_version_before, v_version_after, v_res;
  end if;

  select count(*)::int into v_count
    from public.audit_log a
   where a.action = 'holiday_insert'
     and a.entity = 'holidays'
     and a.entity_id = '2026-01-26'
     and a.user_id = v_admin;
  if v_count = 1 then
    raise notice 'PASS: save_holidays insert trigger audits holiday_insert entity holidays entity_id YYYY-MM-DD';
  else
    raise exception 'FAIL: holiday insert audit wrong (%)', v_count;
  end if;

  -- No-op repeat.
  v_version_before := (select catalog_version from public.settings where id = 1);
  v_res := public.save_holidays(
    v_admin,
    jsonb_build_array(
      jsonb_build_object('day', '2026-01-26', 'name', 'Synthetic Holiday A'),
      jsonb_build_object('day', '2026-08-15', 'name', 'Synthetic Holiday B')
    )
  );
  v_version_after := (select catalog_version from public.settings where id = 1);
  select count(*)::int into v_count
    from public.audit_log a
   where a.action = 'holiday_insert'
     and a.entity = 'holidays'
     and a.entity_id = '2026-01-26'
     and a.user_id = v_admin;
  if coalesce((v_res->>'changed')::boolean, true) = false
     and v_version_after = v_version_before
     and v_count = 1 then
    raise notice 'PASS: save_holidays same-value repeat returns changed false with no DML, audit or catalog_version bump';
  else
    raise exception 'FAIL: save_holidays no-op wrong (%)', v_res;
  end if;

  -- Diff: rename first, delete second, insert new with null name.
  v_version_before := (select catalog_version from public.settings where id = 1);
  v_res := public.save_holidays(
    v_admin,
    jsonb_build_array(
      jsonb_build_object('day', '2026-01-26', 'name', 'Synthetic Holiday A Renamed'),
      jsonb_build_object('day', '2027-03-04', 'name', null)
    )
  );
  v_version_after := (select catalog_version from public.settings where id = 1);
  if coalesce((v_res->>'changed')::boolean, false)
     and v_version_after = v_version_before + 3
     and (select name from public.holidays where day = date '2026-01-26') = 'Synthetic Holiday A Renamed'
     and (select count(*)::int from public.holidays where day = date '2026-08-15') = 0
     and (select count(*)::int from public.holidays where day = date '2027-03-04' and name is null) = 1 then
    raise notice 'PASS: save_holidays diff upserts changed, inserts new and deletes absent days with catalog_version bumps';
  else
    raise exception 'FAIL: save_holidays diff wrong (version %->%, res %)', v_version_before, v_version_after, v_res;
  end if;

  select count(*)::int into v_count
    from public.audit_log a
   where a.action = 'holiday_update'
     and a.entity = 'holidays'
     and a.entity_id = '2026-01-26'
     and a.user_id = v_admin;
  if v_count = 1 then
    raise notice 'PASS: save_holidays update triggers holiday_update audit entity_id YYYY-MM-DD';
  else
    raise exception 'FAIL: holiday update audit wrong (%)', v_count;
  end if;

  select count(*)::int into v_count
    from public.audit_log a
   where a.action = 'holiday_delete'
     and a.entity = 'holidays'
     and a.entity_id = '2026-08-15'
     and a.user_id = v_admin;
  if v_count = 1 then
    raise notice 'PASS: save_holidays delete triggers holiday_delete audit entity_id YYYY-MM-DD';
  else
    raise exception 'FAIL: holiday delete audit wrong (%)', v_count;
  end if;

  select count(*)::int into v_count
    from public.audit_log a
   where a.action = 'holiday_insert'
     and a.entity = 'holidays'
     and a.entity_id = '2027-03-04'
     and a.user_id = v_admin;
  if v_count = 1 then
    raise notice 'PASS: save_holidays insert day 2027-03-04 triggers holiday_insert audit entity_id YYYY-MM-DD';
  else
    raise exception 'FAIL: holiday insert new day audit wrong (%)', v_count;
  end if;

  -- Validation errors.
  v_version_before := (select catalog_version from public.settings where id = 1);

  v_raised := false;
  v_err := null;
  begin
    perform public.save_holidays(
      v_admin,
      jsonb_build_array(
        jsonb_build_object('day', '2026-01-26', 'name', 'Synthetic Duplicate A'),
        jsonb_build_object('day', '2026-01-26', 'name', 'Synthetic Duplicate B')
      )
    );
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_payload' then
    raise notice 'PASS: save_holidays rejects duplicate days with invalid_payload';
  else
    raise exception 'FAIL: duplicate holiday expected invalid_payload (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.save_holidays(v_admin, jsonb_build_array(jsonb_build_object('day', '2026-02-30', 'name', 'Synthetic Invalid Date')));
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_payload' then
    raise notice 'PASS: save_holidays rejects unreal calendar date 2026-02-30 with invalid_payload';
  else
    raise exception 'FAIL: invalid calendar date expected invalid_payload (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.save_holidays(v_admin, jsonb_build_array(jsonb_build_object('day', '26-01-2026', 'name', 'Synthetic Bad Format')));
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_payload' then
    raise notice 'PASS: save_holidays rejects bad date format with invalid_payload';
  else
    raise exception 'FAIL: bad date format expected invalid_payload (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.save_holidays(
      v_admin,
      jsonb_build_array(jsonb_build_object('day', '2026-01-26', 'name', repeat('h', 121)))
    );
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_payload' then
    raise notice 'PASS: save_holidays rejects overlong name with invalid_payload';
  else
    raise exception 'FAIL: overlong holiday name expected invalid_payload (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.save_holidays(
      v_admin,
      jsonb_build_array(jsonb_build_object('day', '2026-01-26', 'name', 'Synthetic Unknown', 'bogus', 1))
    );
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_payload' then
    raise notice 'PASS: save_holidays rejects unknown keys with invalid_payload';
  else
    raise exception 'FAIL: holiday unknown key expected invalid_payload (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.save_holidays(v_admin, jsonb_build_object('day', '2026-01-26'));
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_payload' then
    raise notice 'PASS: save_holidays rejects non-array input with invalid_payload';
  else
    raise exception 'FAIL: holiday non-array expected invalid_payload (raised=%, err=%)', v_raised, v_err;
  end if;

  v_version_after := (select catalog_version from public.settings where id = 1);
  if v_version_after = v_version_before then
    raise notice 'PASS: save_holidays rejected writes leave catalog_version unchanged';
  else
    raise exception 'FAIL: rejected save_holidays changed catalog_version (%->%)', v_version_before, v_version_after;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 8. save_staff_member: insert validation/sorted unique days/audit without
--    name/phone and no catalog_version bump; no-op; partial active update by
--    manager; validation including staff_not_found.
-- Expected output: PASS notices for insert/no-op/partial update/audit and
-- validation.
-- ----------------------------------------------------------------------------
do $$
declare
  v_admin uuid := '00000000-0000-4000-8000-000000000601'::uuid;
  v_manager uuid := '00000000-0000-4000-8000-000000000602'::uuid;
  v_res jsonb;
  v_count int;
  v_version_before int;
  v_version_after int;
  v_staff_id uuid;
  v_row public.staff_directory%rowtype;
  v_raised boolean;
  v_err text;
begin
  v_version_before := (select catalog_version from public.settings where id = 1);
  v_res := public.save_staff_member(
    v_admin,
    null,
    jsonb_build_object(
      'name', 'Synthetic Staffer',
      'department', 'Synthetic Dept',
      'phone_e164', '+919000000071',
      'days', jsonb_build_array(3, 1, 2),
      'from_time', '09:00',
      'to_time', '18:00',
      'rank', 2,
      'active', true
    )
  );
  v_version_after := (select catalog_version from public.settings where id = 1);

  if coalesce((v_res->>'ok')::boolean, false)
     and coalesce((v_res->>'changed')::boolean, false)
     and (v_res->'staff'->>'id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     and v_res->'staff'->'days' = '[1,2,3]'::jsonb
     and (v_res->'staff'->>'rank')::int = 2
     and (v_res->'staff'->>'active')::boolean is true
     and v_version_after = v_version_before then
    raise notice 'PASS: save_staff_member insert stores sorted unique days/rank/active and does not bump catalog_version';
  else
    raise exception 'FAIL: save_staff_member insert wrong (version %->%, res %)', v_version_before, v_version_after, v_res;
  end if;

  v_staff_id := (v_res->'staff'->>'id')::uuid;
  select * into v_row from public.staff_directory where id = v_staff_id;
  if v_row.id = v_staff_id
     and v_row.name = 'Synthetic Staffer'
     and v_row.phone_e164 = '+919000000071'
     and v_row.days = array[1, 2, 3]
     and v_row.from_time = time '09:00'
     and v_row.to_time = time '18:00'
     and v_row.rank = 2
     and v_row.active is true then
    raise notice 'PASS: save_staff_member insert persists validated staff row';
  else
    raise exception 'FAIL: staff row persistence wrong (%)', to_jsonb(v_row);
  end if;

  select count(*)::int into v_count
    from public.audit_log a
   where a.action = 'staff_update'
     and a.entity = 'staff_directory'
     and a.entity_id = v_staff_id::text
     and a.user_id = v_admin
     and (a.after->>'days_count')::int = 3
     and (a.after->>'rank')::int = 2
     and coalesce((a.after->>'active')::boolean, false) = true
     and (a.after ? 'changed_fields')
     and a.before is null
     and coalesce(a.after::text, '') not ilike '%Synthetic Staffer%'
     and coalesce(a.after::text, '') not ilike '%Synthetic Dept%'
     and coalesce(a.after::text, '') not ilike '%+9190000000%';
  if v_count = 1 then
    raise notice 'PASS: save_staff_member insert audits staff_update field names/days_count/rank/active only without name or phone';
  else
    raise exception 'FAIL: staff insert audit wrong (%)', v_count;
  end if;

  -- No-op repeat.
  v_res := public.save_staff_member(
    v_admin,
    v_staff_id,
    jsonb_build_object(
      'name', 'Synthetic Staffer',
      'department', 'Synthetic Dept',
      'phone_e164', '+919000000071',
      'days', jsonb_build_array(1, 2, 3),
      'from_time', '09:00',
      'to_time', '18:00',
      'rank', 2,
      'active', true
    )
  );
  select count(*)::int into v_count
    from public.audit_log a
   where a.action = 'staff_update'
     and a.entity_id = v_staff_id::text;
  if coalesce((v_res->>'changed')::boolean, true) = false and v_count = 1 then
    raise notice 'PASS: save_staff_member no-op repeat returns changed false with no audit row';
  else
    raise exception 'FAIL: staff no-op wrong (%)', v_res;
  end if;

  -- Partial active update by manager.
  v_version_before := (select catalog_version from public.settings where id = 1);
  v_res := public.save_staff_member(v_manager, v_staff_id, jsonb_build_object('active', false));
  v_version_after := (select catalog_version from public.settings where id = 1);
  select * into v_row from public.staff_directory where id = v_staff_id;
  select count(*)::int into v_count
    from public.audit_log a
   where a.action = 'staff_update'
     and a.entity = 'staff_directory'
     and a.entity_id = v_staff_id::text
     and a.user_id = v_manager
     and coalesce((a.before->>'active')::boolean, false) = true
     and coalesce((a.after->>'active')::boolean, true) = false
     and a.after->'changed_fields' @> '["active"]'::jsonb
     and coalesce(a.after::text, '') not ilike '%Synthetic Staffer%'
     and coalesce(a.after::text, '') not ilike '%+9190000000%';
  if coalesce((v_res->>'changed')::boolean, false)
     and v_row.active is false
     and v_version_after = v_version_before
     and v_count = 1 then
    raise notice 'PASS: save_staff_member partial active update by manager audits before/after state without name/phone and does not bump catalog_version';
  else
    raise exception 'FAIL: staff partial update wrong (%)', v_res;
  end if;

  -- Validation errors.
  v_raised := false;
  v_err := null;
  begin
    perform public.save_staff_member(v_admin, null, jsonb_build_object('phone_e164', '+919000000072', 'days', jsonb_build_array(1), 'from_time', '09:00', 'to_time', '18:00'));
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_payload' then
    raise notice 'PASS: save_staff_member insert rejects missing name with invalid_payload';
  else
    raise exception 'FAIL: missing staff name expected invalid_payload (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.save_staff_member(v_admin, null, jsonb_build_object('name', 'Synthetic Bad Phone', 'phone_e164', 'not-a-phone', 'days', jsonb_build_array(1), 'from_time', '09:00', 'to_time', '18:00'));
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_payload' then
    raise notice 'PASS: save_staff_member rejects invalid phone with invalid_payload';
  else
    raise exception 'FAIL: invalid staff phone expected invalid_payload (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.save_staff_member(v_admin, null, jsonb_build_object('name', 'Synthetic Empty Days', 'phone_e164', '+919000000072', 'days', '[]'::jsonb, 'from_time', '09:00', 'to_time', '18:00'));
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_payload' then
    raise notice 'PASS: save_staff_member rejects empty days with invalid_payload';
  else
    raise exception 'FAIL: empty staff days expected invalid_payload (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.save_staff_member(v_admin, null, jsonb_build_object('name', 'Synthetic Dup Days', 'phone_e164', '+919000000072', 'days', jsonb_build_array(1, 1), 'from_time', '09:00', 'to_time', '18:00'));
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_payload' then
    raise notice 'PASS: save_staff_member rejects duplicate days with invalid_payload';
  else
    raise exception 'FAIL: duplicate staff days expected invalid_payload (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.save_staff_member(v_admin, null, jsonb_build_object('name', 'Synthetic Equal Times', 'phone_e164', '+919000000072', 'days', jsonb_build_array(1), 'from_time', '09:00', 'to_time', '09:00'));
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_payload' then
    raise notice 'PASS: save_staff_member rejects from_time == to_time with invalid_payload';
  else
    raise exception 'FAIL: equal times expected invalid_payload (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.save_staff_member(v_admin, v_staff_id, jsonb_build_object('from_time', '18:00'));
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_payload' then
    raise notice 'PASS: save_staff_member update rejects effective from_time == to_time with invalid_payload';
  else
    raise exception 'FAIL: update equal times expected invalid_payload (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.save_staff_member(v_admin, null, jsonb_build_object('name', 'Synthetic Bad Rank', 'phone_e164', '+919000000072', 'days', jsonb_build_array(1), 'from_time', '09:00', 'to_time', '18:00', 'rank', 0));
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_payload' then
    raise notice 'PASS: save_staff_member rejects rank out of range with invalid_payload';
  else
    raise exception 'FAIL: rank out of range expected invalid_payload (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.save_staff_member(v_admin, null, jsonb_build_object('bogus', 1));
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_payload' then
    raise notice 'PASS: save_staff_member rejects unknown key with invalid_payload';
  else
    raise exception 'FAIL: staff unknown key expected invalid_payload (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.save_staff_member(v_admin, '00000000-0000-4000-8000-000000000699'::uuid, jsonb_build_object('active', false));
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'staff_not_found' then
    raise notice 'PASS: save_staff_member unknown update id raises staff_not_found';
  else
    raise exception 'FAIL: missing staff expected staff_not_found (raised=%, err=%)', v_raised, v_err;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 9. update_settings: allowlist/disallowed keys/empty patch/bounds/callback
--    completeness/scoring merge and band ordering/no-op/audit field names only
--    with no email or whatsapp values.
-- Expected output: PASS notices for callback completeness, rejected patches,
-- languages dedupe + audit names only, no-op repeat, alert_email protection,
-- scoring merge/order/no-op, callback enable/disable and remaining fields.
-- ----------------------------------------------------------------------------
do $$
declare
  v_admin uuid := '00000000-0000-4000-8000-000000000601'::uuid;
  v_res jsonb;
  v_count int;
  v_raised boolean;
  v_err text;
  v_bad_patches jsonb;
  v_patch jsonb;
  v_bad_count int := 0;
  v_settings_before jsonb;
  v_audit_before int;
  v_audit_cnt int;
  v_old_w numeric;
  v_old_w2 numeric;
  v_new_w numeric;
  v_row public.settings%rowtype;
begin
  -- Make callback gating state deterministic before completeness tests.
  v_res := public.update_settings(
    v_admin,
    jsonb_build_object(
      'callback_auto_enabled', false,
      'callback_start', null::text,
      'callback_end', null::text,
      'callback_days', null::int[],
      'callback_max_attempts', null::int,
      'callback_gap_minutes', null::int,
      'callback_max_days_ahead', null::int,
      'callback_default_time', null::text
    )
  );

  v_raised := false;
  v_err := null;
  begin
    perform public.update_settings(v_admin, jsonb_build_object('callback_auto_enabled', true));
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_payload' then
    raise notice 'PASS: update_settings rejects enabling callback_auto_enabled without complete callback fields';
  else
    raise exception 'FAIL: incomplete callback_auto_enabled expected invalid_payload (raised=%, err=%)', v_raised, v_err;
  end if;

  -- Disallowed keys, empty patch, out-of-bound values and bad scoring shapes.
  v_bad_patches := jsonb_build_array(
    '{}'::jsonb,
    jsonb_build_object('transfer_enabled', true),
    jsonb_build_object('start_hook_mode', 'lite'),
    jsonb_build_object('ticket_tool_mode', 'lite'),
    jsonb_build_object('catalog_version', 99),
    jsonb_build_object('published_catalog_version', 99),
    jsonb_build_object('deployment_status', 'active'),
    jsonb_build_object('active_version_patch_verified', true),
    jsonb_build_object('unknown_key', 1),
    jsonb_build_object('callback_max_attempts', 0),
    jsonb_build_object('callback_max_attempts', 11),
    jsonb_build_object('callback_gap_minutes', 0),
    jsonb_build_object('callback_gap_minutes', 1441),
    jsonb_build_object('callback_max_days_ahead', 0),
    jsonb_build_object('callback_max_days_ahead', 61),
    jsonb_build_object('callback_days', jsonb_build_array(1, 1)),
    jsonb_build_object('callback_days', jsonb_build_array(7)),
    jsonb_build_object('callback_start', '25:00'),
    jsonb_build_object('audio_mode', 'bogus'),
    jsonb_build_object('audio_archive_cap_mb', 49),
    jsonb_build_object('audio_archive_cap_mb', 1025),
    jsonb_build_object('alert_email', 'not-an-email'),
    jsonb_build_object('alert_whatsapp', repeat('w', 41)),
    jsonb_build_object('languages', jsonb_build_array(repeat('l', 41))),
    jsonb_build_object('negative_grace', -1),
    jsonb_build_object('low_balance_amount', -1),
    jsonb_build_object('merge_tickets_hours', 0),
    jsonb_build_object('merge_tickets_hours', 721),
    jsonb_build_object('sla_hours', jsonb_build_object('extreme', 1)),
    jsonb_build_object('sla_hours', jsonb_build_object('high', 721)),
    jsonb_build_object('scoring', jsonb_build_object('weights', jsonb_build_object('unknown_weight', 25))),
    jsonb_build_object('scoring', jsonb_build_object('weights', jsonb_build_object('house_construction', -1))),
    jsonb_build_object('scoring', jsonb_build_object('weights', jsonb_build_object('house_construction', 101))),
    jsonb_build_object('scoring', jsonb_build_object('weights', jsonb_build_object('house_construction', '45'))),
    jsonb_build_object('scoring', jsonb_build_object('bands', jsonb_build_object('hot_min', 70, 'warm_min', 40, 'cold_min', 1, 'closed', 0, 'extra', 1))),
    jsonb_build_object('scoring', jsonb_build_object('bands', jsonb_build_object('hot_min', 10, 'warm_min', 40, 'cold_min', 1, 'closed', 0)))
  );

  v_settings_before := (select to_jsonb(s) from public.settings s where id = 1);
  select count(*)::int into v_audit_before from public.audit_log where action = 'settings_update';

  for v_patch in
    select elem
      from jsonb_array_elements(v_bad_patches) as t(elem)
  loop
    v_raised := false;
    v_err := null;
    begin
      perform public.update_settings(v_admin, v_patch);
    exception when others then
      v_raised := true;
      v_err := sqlerrm;
    end;
    if v_raised and v_err = 'invalid_payload' then
      v_bad_count := v_bad_count + 1;
    else
      raise exception 'FAIL: update_settings bad patch expected invalid_payload (patch=%, raised=%, err=%)',
        v_patch, v_raised, v_err;
    end if;
  end loop;

  if v_bad_count = 36 then
    raise notice 'PASS: update_settings rejects empty patch, disallowed keys and out-of-bound/bad scoring patches with invalid_payload (% cases)', v_bad_count;
  else
    raise exception 'FAIL: bad settings patch case count wrong (%)', v_bad_count;
  end if;

  if (select to_jsonb(s) from public.settings s where id = 1) = v_settings_before
     and (select count(*)::int from public.audit_log where action = 'settings_update') = v_audit_before then
    raise notice 'PASS: update_settings rejected patches write no settings change and no audit row';
  else
    raise exception 'FAIL: rejected update_settings patch mutated settings or wrote audit';
  end if;

  -- Languages: trim/dedupe, returned changed_fields names, audit field names only.
  v_res := public.update_settings(
    v_admin,
    jsonb_build_object('languages', jsonb_build_array(' Telugu ', 'Hindi', 'Telugu', ''))
  );
  select * into v_row from public.settings where id = 1;
  select count(*)::int into v_audit_cnt
    from public.audit_log a
   where a.action = 'settings_update'
     and a.entity = 'settings'
     and a.entity_id = '1'
     and a.after->'changed_fields' @> '["languages"]'::jsonb
     and coalesce(a.after::text, '') not ilike '%Telugu%'
     and coalesce(a.before::text, '') not ilike '%Telugu%';
  if coalesce((v_res->>'changed')::boolean, false)
     and v_res->'changed_fields' @> '["languages"]'::jsonb
     and v_row.languages = array['Telugu', 'Hindi']
     and v_audit_cnt = 1 then
    raise notice 'PASS: update_settings trims/dedupes languages, returns changed_fields names only and audits settings_update with changed field names only (no values)';
  else
    raise exception 'FAIL: update_settings languages wrong (res=%, row=%, audit=%)', v_res, to_jsonb(v_row), v_audit_cnt;
  end if;

  select count(*)::int into v_audit_before from public.audit_log where action = 'settings_update';
  v_res := public.update_settings(
    v_admin,
    jsonb_build_object('languages', jsonb_build_array(' Telugu ', 'Hindi', 'Telugu', ''))
  );
  if coalesce((v_res->>'changed')::boolean, true) = false
     and v_res->'changed_fields' = '[]'::jsonb
     and (select count(*)::int from public.audit_log where action = 'settings_update') = v_audit_before then
    raise notice 'PASS: update_settings same-value repeat returns changed false with no audit row';
  else
    raise exception 'FAIL: settings same-value repeat wrong (%)', v_res;
  end if;

  -- alert_email value must never appear in audit rows.
  v_res := public.update_settings(
    v_admin,
    jsonb_build_object('alert_email', 'synthetic-alerts@example.invalid')
  );
  select count(*)::int into v_audit_cnt
    from public.audit_log a
   where a.action = 'settings_update'
     and a.entity = 'settings'
     and a.entity_id = '1'
     and a.after->'changed_fields' @> '["alert_email"]'::jsonb
     and coalesce(a.after::text, '') not ilike '%synthetic-alerts%'
     and coalesce(a.before::text, '') not ilike '%synthetic-alerts%'
     and coalesce(a.after::text, '') not ilike '%example.invalid%'
     and coalesce(a.before::text, '') not ilike '%example.invalid%';
  if coalesce((v_res->>'changed')::boolean, false)
     and (select alert_email from public.settings where id = 1) = 'synthetic-alerts@example.invalid'
     and v_audit_cnt = 1 then
    raise notice 'PASS: settings_update audit never stores alert_email value';
  else
    raise exception 'FAIL: alert_email audit protection wrong (res=%, audit=%)', v_res, v_audit_cnt;
  end if;

  -- Scoring merge preserves other keys, enforces band ordering, no-op repeat.
  select (s.scoring -> 'weights' ->> 'house_construction')::numeric
    into v_old_w
    from public.settings s
   where s.id = 1;
  select (s.scoring -> 'weights' ->> 'purchase_visit')::numeric
    into v_old_w2
    from public.settings s
   where s.id = 1;
  v_new_w := case
    when v_old_w is null then 46
    when v_old_w < 100 then v_old_w + 1
    else v_old_w - 1
  end;

  v_res := public.update_settings(
    v_admin,
    jsonb_build_object(
      'scoring', jsonb_build_object('weights', jsonb_build_object('house_construction', v_new_w))
    )
  );
  select * into v_row from public.settings where id = 1;
  if coalesce((v_res->>'changed')::boolean, false)
     and (v_row.scoring -> 'weights' ->> 'house_construction')::numeric = v_new_w
     and (v_row.scoring -> 'weights' ->> 'purchase_visit')::numeric = v_old_w2
     and (v_row.scoring -> 'bands' ? 'hot_min') then
    raise notice 'PASS: update_settings scoring merge updates provided weight, preserves other weights and bands and validates ordering';
  else
    raise exception 'FAIL: scoring weight merge wrong (res=%, row=%)', v_res, to_jsonb(v_row);
  end if;

  select count(*)::int into v_audit_before from public.audit_log where action = 'settings_update';
  v_res := public.update_settings(
    v_admin,
    jsonb_build_object(
      'scoring', jsonb_build_object('weights', jsonb_build_object('house_construction', v_new_w))
    )
  );
  if coalesce((v_res->>'changed')::boolean, true) = false
     and (select count(*)::int from public.audit_log where action = 'settings_update') = v_audit_before then
    raise notice 'PASS: update_settings scoring same-value repeat returns changed false with no audit row';
  else
    raise exception 'FAIL: scoring repeat wrong (%)', v_res;
  end if;

  v_res := public.update_settings(
    v_admin,
    jsonb_build_object(
      'scoring', jsonb_build_object(
        'bands', jsonb_build_object('hot_min', 75, 'warm_min', 45, 'cold_min', 2, 'closed', 0)
      )
    )
  );
  select * into v_row from public.settings where id = 1;
  if coalesce((v_res->>'changed')::boolean, false)
     and (v_row.scoring -> 'bands' ->> 'hot_min')::numeric = 75
     and (v_row.scoring -> 'bands' ->> 'warm_min')::numeric = 45
     and (v_row.scoring -> 'bands' ->> 'cold_min')::numeric = 2
     and (v_row.scoring -> 'bands' ->> 'closed')::numeric = 0
     and (v_row.scoring -> 'weights' ->> 'house_construction')::numeric = v_new_w then
    raise notice 'PASS: update_settings scoring bands merge enforces ordering and preserves weights';
  else
    raise exception 'FAIL: scoring bands merge wrong (res=%, row=%)', v_res, to_jsonb(v_row);
  end if;

  -- Callback completeness: valid full patch, no-op repeat, disable.
  v_res := public.update_settings(
    v_admin,
    jsonb_build_object(
      'callback_start', '09:00',
      'callback_end', '18:00',
      'callback_days', jsonb_build_array(1, 2, 3, 4, 5, 6),
      'callback_max_attempts', 3,
      'callback_gap_minutes', 15,
      'callback_max_days_ahead', 7,
      'callback_auto_enabled', true
    )
  );
  select * into v_row from public.settings where id = 1;
  if coalesce((v_res->>'changed')::boolean, false)
     and v_row.callback_auto_enabled is true
     and v_row.callback_start = time '09:00'
     and v_row.callback_end = time '18:00'
     and v_row.callback_days = array[1, 2, 3, 4, 5, 6]
     and v_row.callback_max_attempts = 3
     and v_row.callback_gap_minutes = 15
     and v_row.callback_max_days_ahead = 7 then
    raise notice 'PASS: update_settings accepts complete callback_auto_enabled patch and persists gating fields';
  else
    raise exception 'FAIL: complete callback patch wrong (res=%, row=%)', v_res, to_jsonb(v_row);
  end if;

  v_res := public.update_settings(
    v_admin,
    jsonb_build_object(
      'callback_start', '09:00',
      'callback_end', '18:00',
      'callback_days', jsonb_build_array(1, 2, 3, 4, 5, 6),
      'callback_max_attempts', 3,
      'callback_gap_minutes', 15,
      'callback_max_days_ahead', 7,
      'callback_auto_enabled', true
    )
  );
  if coalesce((v_res->>'changed')::boolean, true) = false then
    raise notice 'PASS: update_settings complete callback patch repeat returns changed false';
  else
    raise exception 'FAIL: callback complete repeat wrong (%)', v_res;
  end if;

  v_res := public.update_settings(v_admin, jsonb_build_object('callback_auto_enabled', false));
  select * into v_row from public.settings where id = 1;
  if coalesce((v_res->>'changed')::boolean, false)
     and v_res->'changed_fields' = '["callback_auto_enabled"]'::jsonb
     and v_row.callback_auto_enabled is false then
    raise notice 'PASS: update_settings disabling callback_auto_enabled returns changed_fields [callback_auto_enabled]';
  else
    raise exception 'FAIL: callback disable wrong (res=%, row=%)', v_res, to_jsonb(v_row);
  end if;

  -- Remaining allowlisted fields with trimming/bounds.
  v_res := public.update_settings(
    v_admin,
    jsonb_build_object(
      'sla_hours', jsonb_build_object('urgent', 2, 'high', 4, 'normal', null::int),
      'merge_tickets_hours', 24,
      'missed_call_task', true,
      'audio_mode', 'flagged_only',
      'audio_archive_cap_mb', 700,
      'digest_enabled', true,
      'digest_time', '08:30',
      'alert_whatsapp', ' +919000000099 ',
      'low_balance_amount', 500,
      'negative_grace', 100,
      'mask_pii', false,
      'callback_default_time', '10:00'
    )
  );
  select * into v_row from public.settings where id = 1;
  select count(*)::int into v_audit_cnt
    from public.audit_log a
   where a.action = 'settings_update'
     and (
       coalesce(a.after::text, '') ilike '%+9190000000%'
       or coalesce(a.before::text, '') ilike '%+9190000000%'
       or coalesce(a.after::text, '') ilike '%example.invalid%'
       or coalesce(a.before::text, '') ilike '%example.invalid%'
     );
  if coalesce((v_res->>'changed')::boolean, false)
     and (v_row.sla_hours ->> 'urgent')::numeric = 2
     and (v_row.sla_hours ->> 'high')::numeric = 4
     and not (v_row.sla_hours ? 'normal')
     and v_row.merge_tickets_hours = 24
     and v_row.missed_call_task is true
     and v_row.audio_mode = 'flagged_only'
     and v_row.audio_archive_cap_mb = 700
     and v_row.digest_enabled is true
     and v_row.digest_time = time '08:30'
     and v_row.alert_whatsapp = '+919000000099'
     and v_row.low_balance_amount = 500
     and v_row.negative_grace = 100
     and v_row.mask_pii is false
     and v_row.callback_default_time = time '10:00'
     and v_audit_cnt = 0 then
    raise notice 'PASS: update_settings accepts remaining allowlisted fields with trimming/bounds and audit keeps field names only (no phone/email values)';
  else
    raise exception 'FAIL: remaining settings fields wrong (res=%, row=%, leaked audit=%)',
      v_res, to_jsonb(v_row), v_audit_cnt;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 10. update_agent_modes: invalid values rejected, valid update + modes-only
--     audit, same-value no-op with no audit, return modes.
-- Expected output: PASS notices for invalid/no-audit, valid update/audit and
-- no-op repeat.
-- ----------------------------------------------------------------------------
do $$
declare
  v_admin uuid := '00000000-0000-4000-8000-000000000601'::uuid;
  v_res jsonb;
  v_count int;
  v_raised boolean;
  v_err text;
  v_audit_before int;
  v_row public.settings%rowtype;
begin
  select count(*)::int into v_audit_before
    from public.audit_log
   where action = 'agent_modes_update';

  v_raised := false;
  v_err := null;
  begin
    perform public.update_agent_modes(v_admin, 'bogus', 'on');
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_payload' then
    raise notice 'PASS: update_agent_modes rejects invalid start_hook_mode with invalid_payload';
  else
    raise exception 'FAIL: invalid start mode expected invalid_payload (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.update_agent_modes(v_admin, 'off', 'off');
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_payload' then
    raise notice 'PASS: update_agent_modes rejects invalid ticket_tool_mode with invalid_payload';
  else
    raise exception 'FAIL: invalid ticket mode expected invalid_payload (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.update_agent_modes(v_admin, null, null);
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_payload' then
    raise notice 'PASS: update_agent_modes rejects null modes with invalid_payload';
  else
    raise exception 'FAIL: null modes expected invalid_payload (raised=%, err=%)', v_raised, v_err;
  end if;

  if (select count(*)::int from public.audit_log where action = 'agent_modes_update') = v_audit_before then
    raise notice 'PASS: update_agent_modes invalid values write no audit row';
  else
    raise exception 'FAIL: invalid update_agent_modes wrote audit';
  end if;

  v_res := public.update_agent_modes(v_admin, ' lite ', ' lite ');
  select * into v_row from public.settings where id = 1;
  select count(*)::int into v_count
    from public.audit_log a
   where a.action = 'agent_modes_update'
     and a.entity = 'settings'
     and a.entity_id = '1'
     and a.user_id = v_admin
     and a.after->>'start_hook_mode' = 'lite'
     and a.after->>'ticket_tool_mode' = 'lite'
     and (select count(*)::int from jsonb_object_keys(a.after) as k(key)) = 2
     and (select count(*)::int from jsonb_object_keys(a.before) as k(key)) = 2;
  if coalesce((v_res->>'ok')::boolean, false)
     and coalesce((v_res->>'changed')::boolean, false)
     and v_res->>'start_hook_mode' = 'lite'
     and v_res->>'ticket_tool_mode' = 'lite'
     and v_row.start_hook_mode = 'lite'
     and v_row.ticket_tool_mode = 'lite'
     and v_count = 1 then
    raise notice 'PASS: update_agent_modes updates settings, audits agent_modes_update modes only and returns modes';
  else
    raise exception 'FAIL: update_agent_modes valid call wrong (res=%, row=%, audit=%)', v_res, to_jsonb(v_row), v_count;
  end if;

  v_audit_before := (select count(*)::int from public.audit_log where action = 'agent_modes_update');
  v_res := public.update_agent_modes(v_admin, 'lite', 'lite');
  if coalesce((v_res->>'changed')::boolean, true) = false
     and (select count(*)::int from public.audit_log where action = 'agent_modes_update') = v_audit_before then
    raise notice 'PASS: update_agent_modes same-value repeat returns changed false with no audit row';
  else
    raise exception 'FAIL: update_agent_modes no-op wrong (%)', v_res;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 11. publish_knowledge_block: stale catalog_version rejected; validation;
--     insert publication + published_catalog_version update; audit
--     knowledge_publish with entity knowledge_publications, entity_id
--     publication id text and counts only (no knowledge text/preview/note);
--     idempotent repeat with changed false.
-- Expected output: PASS notices for stale/validation/insert/audit/idempotent.
-- ----------------------------------------------------------------------------
do $$
declare
  v_admin uuid := '00000000-0000-4000-8000-000000000601'::uuid;
  v_res jsonb;
  v_cat int;
  v_pub_id bigint;
  v_pub public.knowledge_publications%rowtype;
  v_count int;
  v_audit_before int;
  v_pub_before int;
  v_raised boolean;
  v_err text;
  v_text text := 'Synthetic knowledge block line one';
  v_preview text := 'Synthetic preview block one';
  v_note text := 'Synthetic publish note';
begin
  v_cat := (select catalog_version from public.settings where id = 1);

  v_raised := false;
  v_err := null;
  begin
    perform public.publish_knowledge_block(
      v_admin, v_cat + 1, v_text, v_preview,
      '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, null::text
    );
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'stale_catalog_version' then
    raise notice 'PASS: publish_knowledge_block rejects a stale catalog_version with stale_catalog_version';
  else
    raise exception 'FAIL: stale catalog version expected stale_catalog_version (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.publish_knowledge_block(
      v_admin, v_cat, '   ', v_preview,
      '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, null::text
    );
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_payload' then
    raise notice 'PASS: publish_knowledge_block rejects empty knowledge_text with invalid_payload';
  else
    raise exception 'FAIL: empty knowledge text expected invalid_payload (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.publish_knowledge_block(
      v_admin, v_cat, v_text, '   ',
      '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, null::text
    );
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_payload' then
    raise notice 'PASS: publish_knowledge_block rejects empty preview with invalid_payload';
  else
    raise exception 'FAIL: empty preview expected invalid_payload (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.publish_knowledge_block(
      v_admin, v_cat, v_text, v_preview,
      null::jsonb, '[]'::jsonb, '[]'::jsonb, null::text
    );
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_payload' then
    raise notice 'PASS: publish_knowledge_block requires included/excluded/warnings arrays';
  else
    raise exception 'FAIL: null included expected invalid_payload (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.publish_knowledge_block(
      v_admin, v_cat, v_text, v_preview,
      '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, repeat('n', 501)
    );
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_payload' then
    raise notice 'PASS: publish_knowledge_block rejects note longer than 500 chars with invalid_payload';
  else
    raise exception 'FAIL: overlong publish note expected invalid_payload (raised=%, err=%)', v_raised, v_err;
  end if;

  select count(*)::int into v_audit_before
    from public.audit_log
   where action = 'knowledge_publish';
  select count(*)::int into v_pub_before from public.knowledge_publications;

  v_res := public.publish_knowledge_block(
    v_admin,
    v_cat,
    v_text,
    v_preview,
    jsonb_build_array(jsonb_build_object('kind', 'branch', 'label', 'Synthetic Branch')),
    jsonb_build_array(jsonb_build_object('reason', 'needs_confirmation')),
    jsonb_build_array('Synthetic warning'),
    v_note
  );
  v_pub_id := (v_res->'publication'->>'id')::bigint;
  select * into v_pub from public.knowledge_publications where id = v_pub_id;

  if coalesce((v_res->>'ok')::boolean, false)
     and coalesce((v_res->>'changed')::boolean, false)
     and v_pub_id > 0
     and v_pub.catalog_version = v_cat
     and v_pub.knowledge_text = v_text
     and v_pub.preview = v_preview
     and jsonb_array_length(v_pub.included) = 1
     and jsonb_array_length(v_pub.excluded) = 1
     and jsonb_array_length(v_pub.warnings) = 1
     and v_pub.created_by = v_admin
     and v_pub.note = v_note
     and v_pub.apply_method is null
     and v_pub.applied_agent_version is null
     and (select published_catalog_version from public.settings where id = 1) = v_cat
     and (select count(*)::int from public.knowledge_publications) = v_pub_before + 1 then
    raise notice 'PASS: publish_knowledge_block inserts publication with text/preview/arrays/created_by and sets published_catalog_version';
  else
    raise exception 'FAIL: publish_knowledge_block insert wrong (res=%, pub=%)', v_res, to_jsonb(v_pub);
  end if;

  select count(*)::int into v_count
    from public.audit_log a
   where a.action = 'knowledge_publish'
     and a.entity = 'knowledge_publications'
     and a.entity_id = v_pub_id::text
     and a.user_id = v_admin
     and (a.after->>'publication_id')::bigint = v_pub_id
     and (a.after->>'catalog_version')::int = v_cat
     and (a.after->>'included_count')::int = 1
     and (a.after->>'excluded_count')::int = 1
     and (a.after->>'warnings_count')::int = 1
     and coalesce(a.before::text, '') not ilike '%Synthetic%'
     and coalesce(a.after::text, '') not ilike '%Synthetic knowledge block%'
     and coalesce(a.after::text, '') not ilike '%Synthetic preview block%'
     and coalesce(a.after::text, '') not ilike '%Synthetic publish note%';
  if v_count = 1
     and (select count(*)::int from public.audit_log where action = 'knowledge_publish') = v_audit_before + 1 then
    raise notice 'PASS: knowledge_publish audit uses entity knowledge_publications, entity_id publication id text and counts only (no text/preview/note)';
  else
    raise exception 'FAIL: knowledge_publish audit wrong (%)', v_count;
  end if;

  -- Idempotent repeat: even if published_catalog_version is cleared, the repeat
  -- sets it back with changed=false, no duplicate row and no new audit row.
  execute $q$update public.settings set published_catalog_version = null where id = 1$q$;
  v_audit_before := (select count(*)::int from public.audit_log where action = 'knowledge_publish');
  v_pub_before := (select count(*)::int from public.knowledge_publications);
  v_res := public.publish_knowledge_block(
    v_admin,
    v_cat,
    v_text,
    v_preview,
    jsonb_build_array(jsonb_build_object('kind', 'branch', 'label', 'Synthetic Branch')),
    jsonb_build_array(jsonb_build_object('reason', 'needs_confirmation')),
    jsonb_build_array('Synthetic warning'),
    v_note
  );
  if coalesce((v_res->>'changed')::boolean, true) = false
     and (v_res->'publication'->>'id')::bigint = v_pub_id
     and (select count(*)::int from public.knowledge_publications) = v_pub_before
     and (select count(*)::int from public.audit_log where action = 'knowledge_publish') = v_audit_before
     and (select published_catalog_version from public.settings where id = 1) = v_cat then
    raise notice 'PASS: publish_knowledge_block identical repeat returns changed false, ensures published_catalog_version, writes no duplicate row or audit';
  else
    raise exception 'FAIL: publish_knowledge_block idempotent repeat wrong (%)', v_res;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 12. record_knowledge_applied: upserts agents (app_version) and agent_versions
--     (catalog_version/hook_mode/note/changed_by), updates publication applied
--     fields, audits agent_version_recorded with entity knowledge_publications,
--     entity_id publication id text and ids/versions/method only; idempotent
--     repeat changed=false no audit preserves applied_at; validation errors.
-- Expected output: PASS notices for apply/audit/idempotent/errors.
-- ----------------------------------------------------------------------------
do $$
declare
  v_admin uuid := '00000000-0000-4000-8000-000000000601'::uuid;
  v_res jsonb;
  v_pub_id bigint;
  v_agent_id uuid;
  v_agent public.agents%rowtype;
  v_agentver public.agent_versions%rowtype;
  v_pub public.knowledge_publications%rowtype;
  v_count int;
  v_audit_before int;
  v_applied_at timestamptz;
  v_hook_mode text;
  v_raised boolean;
  v_err text;
begin
  select kp.id
    into v_pub_id
    from public.knowledge_publications kp
   where kp.knowledge_text = 'Synthetic knowledge block line one'
   order by kp.id desc
   limit 1;
  if v_pub_id is null then
    raise exception 'FAIL: expected published knowledge fixture missing';
  end if;
  select s.start_hook_mode into v_hook_mode from public.settings s where s.id = 1;

  v_res := public.record_knowledge_applied(
    v_admin, v_pub_id, 'AI-Inbound--synthetic-p6', 7, 'mcp', 'Synthetic applied note'
  );
  if coalesce((v_res->>'ok')::boolean, false)
     and coalesce((v_res->>'changed')::boolean, false)
     and (v_res->>'publication_id')::bigint = v_pub_id
     and (v_res->>'app_version')::int = 7
     and (v_res->>'agent_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise notice 'PASS: record_knowledge_applied returns changed true with publication_id, agent_id and app_version';
  else
    raise exception 'FAIL: record_knowledge_applied result wrong (%)', v_res;
  end if;

  v_agent_id := (v_res->>'agent_id')::uuid;
  select * into v_agent from public.agents ag where ag.id = v_agent_id;
  select * into v_agentver
    from public.agent_versions av
   where av.agent_id = v_agent_id
     and av.app_version = 7;
  select * into v_pub from public.knowledge_publications kp where kp.id = v_pub_id;

  if v_agent.id = v_agent_id
     and v_agent.sarvam_app_id = 'AI-Inbound--synthetic-p6'
     and v_agent.app_version = 7
     and v_agentver.id is not null
     and v_agentver.catalog_version = v_pub.catalog_version
     and v_agentver.hook_mode = v_hook_mode
     and v_agentver.note = 'Synthetic applied note'
     and v_agentver.changed_by = v_admin
     and v_pub.applied_app_id = 'AI-Inbound--synthetic-p6'
     and v_pub.applied_agent_version = 7
     and v_pub.applied_by = v_admin
     and v_pub.applied_at is not null
     and v_pub.apply_method = 'mcp'
     and v_pub.note = 'Synthetic applied note' then
    raise notice 'PASS: record_knowledge_applied upserts agents + agent_versions and updates publication applied fields';
  else
    raise exception 'FAIL: record_knowledge_applied persistence wrong (agent=%, version=%, pub=%)',
      to_jsonb(v_agent), to_jsonb(v_agentver), to_jsonb(v_pub);
  end if;

  select count(*)::int into v_count
    from public.audit_log a
   where a.action = 'agent_version_recorded'
     and a.entity = 'knowledge_publications'
     and a.entity_id = v_pub_id::text
     and a.user_id = v_admin
     and (a.after->>'publication_id')::bigint = v_pub_id
     and (a.after->>'agent_id')::uuid = v_agent_id
     and a.after->>'app_id' = 'AI-Inbound--synthetic-p6'
     and (a.after->>'app_version')::int = 7
     and (a.after->>'catalog_version')::int = v_pub.catalog_version
     and a.after->>'apply_method' = 'mcp'
     and jsonb_typeof(a.before) = 'null'
     and not (a.after ? 'note')
     and coalesce(a.after::text, '') not ilike '%Synthetic applied note%';
  if v_count = 1 then
    raise notice 'PASS: agent_version_recorded audit uses entity knowledge_publications, entity_id publication id text and ids/versions/method only';
  else
    raise exception 'FAIL: agent_version_recorded audit wrong (%)', v_count;
  end if;

  -- Identical repeat: changed false, no audit, applied_at preserved, single agent_version row.
  v_applied_at := v_pub.applied_at;
  v_audit_before := (select count(*)::int from public.audit_log where action = 'agent_version_recorded');
  v_res := public.record_knowledge_applied(
    v_admin, v_pub_id, 'AI-Inbound--synthetic-p6', 7, 'mcp', 'Synthetic applied note'
  );
  select * into v_pub from public.knowledge_publications kp where kp.id = v_pub_id;
  if coalesce((v_res->>'changed')::boolean, true) = false
     and (v_res->>'agent_id')::uuid = v_agent_id
     and (select count(*)::int from public.audit_log where action = 'agent_version_recorded') = v_audit_before
     and v_pub.applied_at = v_applied_at
     and (select app_version from public.agents where id = v_agent_id) = 7
     and (select count(*)::int from public.agent_versions where agent_id = v_agent_id and app_version = 7) = 1 then
    raise notice 'PASS: record_knowledge_applied identical repeat returns changed false with no audit row and preserves applied_at';
  else
    raise exception 'FAIL: record_knowledge_applied idempotent repeat wrong (%)', v_res;
  end if;

  -- Errors.
  v_raised := false;
  v_err := null;
  begin
    perform public.record_knowledge_applied(
      v_admin, 999999999::bigint, 'AI-Inbound--synthetic-p6', 7, 'mcp', null::text
    );
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'publication_not_found' then
    raise notice 'PASS: record_knowledge_applied unknown publication raises publication_not_found';
  else
    raise exception 'FAIL: missing publication expected publication_not_found (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.record_knowledge_applied(v_admin, v_pub_id, '   ', 7, 'mcp', null::text);
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_payload' then
    raise notice 'PASS: record_knowledge_applied rejects blank app_id with invalid_payload';
  else
    raise exception 'FAIL: blank app_id expected invalid_payload (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.record_knowledge_applied(v_admin, v_pub_id, 'AI-Inbound--synthetic-p6', 0, 'mcp', null::text);
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_payload' then
    raise notice 'PASS: record_knowledge_applied rejects non-positive agent_version with invalid_payload';
  else
    raise exception 'FAIL: zero agent_version expected invalid_payload (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.record_knowledge_applied(v_admin, v_pub_id, 'AI-Inbound--synthetic-p6', 7, 'email', null::text);
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_payload' then
    raise notice 'PASS: record_knowledge_applied rejects invalid apply_method with invalid_payload';
  else
    raise exception 'FAIL: invalid apply_method expected invalid_payload (raised=%, err=%)', v_raised, v_err;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 13. mark_knowledge_staging_tested: requires applied version; records
--     staging_tested_at/by/note; audit knowledge_staging_tested entity
--     knowledge_publications entity_id publication id text with
--     publication/app/catalog ids only; returns pinned changed true/false
--     shape; identical-note repeat changed=false preserves staging_tested_at and
--     writes no audit; note change records again; unknown publication error.
-- Expected output: PASS notices for requires-applied/record/audit/idempotent/
-- note-change/publication_not_found and exact shape.
-- ----------------------------------------------------------------------------
do $$
declare
  v_admin uuid := '00000000-0000-4000-8000-000000000601'::uuid;
  v_res jsonb;
  v_cat int;
  v_pub1_id bigint;
  v_pub2_id bigint;
  v_pub public.knowledge_publications%rowtype;
  v_count int;
  v_audit_before int;
  v_staging_ts timestamptz;
  v_raised boolean;
  v_err text;
begin
  v_cat := (select catalog_version from public.settings where id = 1);
  select kp.id
    into v_pub1_id
    from public.knowledge_publications kp
   where kp.knowledge_text = 'Synthetic knowledge block line one'
   order by kp.id desc
   limit 1;

  -- New publication with no applied version yet.
  v_res := public.publish_knowledge_block(
    v_admin, v_cat, 'Synthetic knowledge block two', 'Synthetic preview block two',
    '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, null::text
  );
  v_pub2_id := (v_res->'publication'->>'id')::bigint;
  if coalesce((v_res->>'changed')::boolean, false)
     and v_pub2_id is not null
     and v_pub2_id <> v_pub1_id then
    raise notice 'PASS: publish_knowledge_block creates a second publication for different knowledge text';
  else
    raise exception 'FAIL: second publication not created (%)', v_res;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.mark_knowledge_staging_tested(v_admin, v_pub2_id, 'Synthetic staging note');
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_payload' then
    raise notice 'PASS: mark_knowledge_staging_tested requires an applied agent version (invalid_payload)';
  else
    raise exception 'FAIL: staging without applied version expected invalid_payload (raised=%, err=%)', v_raised, v_err;
  end if;

  v_res := public.record_knowledge_applied(
    v_admin, v_pub2_id, 'AI-Inbound--synthetic-p6', 8, 'paste', 'Synthetic applied note two'
  );
  if coalesce((v_res->>'changed')::boolean, false) and (v_res->>'app_version')::int = 8 then
    raise notice 'PASS: record_knowledge_applied records second publication applied version 8 with paste method';
  else
    raise exception 'FAIL: second publication applied record wrong (%)', v_res;
  end if;

  select count(*)::int into v_audit_before
    from public.audit_log
   where action = 'knowledge_staging_tested';

  v_res := public.mark_knowledge_staging_tested(v_admin, v_pub2_id, 'Synthetic staging note');
  v_staging_ts := (v_res->>'staging_tested_at')::timestamptz;
  select * into v_pub from public.knowledge_publications kp where kp.id = v_pub2_id;
  select count(*)::int into v_count from jsonb_object_keys(v_res) as k(key);

  if coalesce((v_res->>'ok')::boolean, false)
     and coalesce((v_res->>'changed')::boolean, false)
     and (v_res->>'publication_id')::bigint = v_pub2_id
     and v_staging_ts is not null
     and v_count = 4
     and v_pub.staging_tested_at = v_staging_ts
     and v_pub.staging_tested_by = v_admin
     and v_pub.staging_tested_note = 'Synthetic staging note' then
    raise notice 'PASS: mark_knowledge_staging_tested records staging_tested_at/by/note and returns changed true shape {ok,changed,publication_id,staging_tested_at}';
  else
    raise exception 'FAIL: mark_knowledge_staging_tested record wrong (res=%, pub=%)', v_res, to_jsonb(v_pub);
  end if;

  select count(*)::int into v_count
    from public.audit_log a
   where a.action = 'knowledge_staging_tested'
     and a.entity = 'knowledge_publications'
     and a.entity_id = v_pub2_id::text
     and a.user_id = v_admin
     and (a.after->>'publication_id')::bigint = v_pub2_id
     and a.after->>'app_id' = 'AI-Inbound--synthetic-p6'
     and (a.after->>'catalog_version')::int = v_cat
     and (select count(*)::int from jsonb_object_keys(a.after) as k(key)) = 3
     and not (a.after ? 'note')
     and coalesce(a.after::text, '') not ilike '%Synthetic staging note%';
  if v_count = 1
     and (select count(*)::int from public.audit_log where action = 'knowledge_staging_tested') = v_audit_before + 1 then
    raise notice 'PASS: knowledge_staging_tested audit uses entity knowledge_publications, entity_id publication id text and publication/app/catalog ids only';
  else
    raise exception 'FAIL: knowledge_staging_tested audit wrong (%)', v_count;
  end if;

  -- Identical-note repeat: changed false, preserved staging_tested_at, no audit.
  v_audit_before := (select count(*)::int from public.audit_log where action = 'knowledge_staging_tested');
  v_res := public.mark_knowledge_staging_tested(v_admin, v_pub2_id, 'Synthetic staging note');
  select * into v_pub from public.knowledge_publications kp where kp.id = v_pub2_id;
  select count(*)::int into v_count from jsonb_object_keys(v_res) as k(key);
  if coalesce((v_res->>'ok')::boolean, false)
     and coalesce((v_res->>'changed')::boolean, true) = false
     and (v_res->>'publication_id')::bigint = v_pub2_id
     and (v_res->>'staging_tested_at')::timestamptz = v_staging_ts
     and v_count = 4
     and v_pub.staging_tested_at = v_staging_ts
     and v_pub.staging_tested_by = v_admin
     and (select count(*)::int from public.audit_log where action = 'knowledge_staging_tested') = v_audit_before then
    raise notice 'PASS: mark_knowledge_staging_tested identical-note repeat returns changed false, preserves staging_tested_at and writes no new audit row';
  else
    raise exception 'FAIL: mark_knowledge_staging_tested identical repeat wrong (%)', v_res;
  end if;

  -- Different note records again.
  v_res := public.mark_knowledge_staging_tested(v_admin, v_pub2_id, 'Synthetic staging note changed');
  select * into v_pub from public.knowledge_publications kp where kp.id = v_pub2_id;
  if coalesce((v_res->>'changed')::boolean, false)
     and v_pub.staging_tested_note = 'Synthetic staging note changed'
     and (select count(*)::int from public.audit_log where action = 'knowledge_staging_tested') = v_audit_before + 1 then
    raise notice 'PASS: mark_knowledge_staging_tested note change records again with changed true and a new audit row';
  else
    raise exception 'FAIL: mark_knowledge_staging_tested note change wrong (res=%, pub=%)', v_res, to_jsonb(v_pub);
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.mark_knowledge_staging_tested(v_admin, 999999999::bigint, 'Synthetic staging missing');
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'publication_not_found' then
    raise notice 'PASS: mark_knowledge_staging_tested unknown publication raises publication_not_found';
  else
    raise exception 'FAIL: missing staging publication expected publication_not_found (raised=%, err=%)', v_raised, v_err;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 14. save_user_profile: admin-only actors; insert missing profile for existing
--     auth user; update; audit user_create/user_update without full_name or
--     email; self_change_forbidden with another active admin present;
--     own full_name update allowed; last_admin_required when the target admin
--     is the last active admin; validation and unknown auth user mapping.
-- Expected output: PASS notices for admin-only/insert/update/no-op/self/
-- last-admin/validation/audit.
-- ----------------------------------------------------------------------------
do $$
declare
  v_admin uuid := '00000000-0000-4000-8000-000000000601'::uuid;
  v_manager uuid := '00000000-0000-4000-8000-000000000602'::uuid;
  v_agent uuid := '00000000-0000-4000-8000-000000000603'::uuid;
  v_viewer uuid := '00000000-0000-4000-8000-000000000604'::uuid;
  v_admin2 uuid := '00000000-0000-4000-8000-000000000608'::uuid;
  v_new_user uuid := '00000000-0000-4000-8000-000000000606'::uuid;
  v_missing uuid := '00000000-0000-4000-8000-000000000699'::uuid;
  v_actor uuid;
  v_res jsonb;
  v_count int;
  v_profile public.profiles%rowtype;
  v_raised boolean;
  v_err text;
begin
  -- Neutralise any pre-existing active admins except the synthetic pair so the
  -- last-admin assertions are deterministic on the test project.
  execute $q$update public.profiles set role = 'viewer' where role = 'admin' and active = true and id not in ('00000000-0000-4000-8000-000000000601', '00000000-0000-4000-8000-000000000608')$q$;

  for v_actor in
    select x from unnest(array[v_manager, v_agent, v_viewer]) as t(x)
  loop
    v_raised := false;
    v_err := null;
    begin
      execute $s$select public.save_user_profile($1, $2, jsonb_build_object('role', 'viewer'))$s$
        using v_actor, v_new_user;
    exception when others then
      v_raised := true;
      v_err := sqlerrm;
    end;
    if not (v_raised and v_err = 'forbidden_actor') then
      raise exception 'FAIL: save_user_profile non-admin actor expected forbidden_actor (raised=%, err=%)', v_raised, v_err;
    end if;
  end loop;
  raise notice 'PASS: save_user_profile rejects manager, agent and viewer actors with forbidden_actor (admin only)';

  -- Insert missing profile for existing auth user 606.
  v_res := public.save_user_profile(
    v_admin,
    v_new_user,
    jsonb_build_object('full_name', 'Synthetic New User', 'role', 'viewer', 'active', true)
  );
  select * into v_profile from public.profiles p where p.id = v_new_user;
  select count(*)::int into v_count
    from public.audit_log a
   where a.action = 'user_create'
     and a.entity = 'user'
     and a.entity_id = v_new_user::text
     and a.user_id = v_admin
     and a.after->'changed_fields' @> '["full_name"]'::jsonb
     and a.after->>'role' = 'viewer'
     and a.after->>'active' = 'true'
     and jsonb_typeof(a.before) = 'null'
     and coalesce(a.after::text, '') not ilike '%Synthetic New User%'
     and coalesce(a.after::text, '') not ilike '%example.invalid%';
  if coalesce((v_res->>'ok')::boolean, false)
     and coalesce((v_res->>'changed')::boolean, false)
     and v_res->'profile'->>'id' = v_new_user::text
     and v_profile.id = v_new_user
     and v_profile.full_name = 'Synthetic New User'
     and v_profile.role::text = 'viewer'
     and v_profile.active is true
     and v_profile.created_at is not null
     and v_count = 1 then
    raise notice 'PASS: save_user_profile inserts missing profile for existing auth user, audits user_create with changed field names/role/active only and never full_name/email';
  else
    raise exception 'FAIL: save_user_profile insert wrong (res=%, profile=%, audit=%)',
      v_res, to_jsonb(v_profile), v_count;
  end if;

  -- Update 606: audit user_update without full_name values; repeat is no-op.
  v_res := public.save_user_profile(
    v_admin,
    v_new_user,
    jsonb_build_object('full_name', 'Synthetic Renamed User', 'role', 'agent', 'active', true)
  );
  select * into v_profile from public.profiles p where p.id = v_new_user;
  select count(*)::int into v_count
    from public.audit_log a
   where a.action = 'user_update'
     and a.entity = 'user'
     and a.entity_id = v_new_user::text
     and a.user_id = v_admin
     and a.after->'changed_fields' @> '["full_name"]'::jsonb
     and a.after->>'role' = 'agent'
     and a.after->>'active' = 'true'
     and coalesce(a.before::text, '') not ilike '%Synthetic New User%'
     and coalesce(a.after::text, '') not ilike '%Synthetic Renamed User%'
     and coalesce(a.after::text, '') not ilike '%example.invalid%';
  if coalesce((v_res->>'changed')::boolean, false)
     and v_profile.full_name = 'Synthetic Renamed User'
     and v_profile.role::text = 'agent'
     and v_profile.active is true
     and v_count = 1 then
    raise notice 'PASS: save_user_profile update changes profile and audits user_update without full_name/email values';
  else
    raise exception 'FAIL: save_user_profile update wrong (res=%, profile=%, audit=%)',
      v_res, to_jsonb(v_profile), v_count;
  end if;

  v_res := public.save_user_profile(
    v_admin,
    v_new_user,
    jsonb_build_object('full_name', 'Synthetic Renamed User', 'role', 'agent', 'active', true)
  );
  if coalesce((v_res->>'changed')::boolean, true) = false
     and (select count(*)::int from public.audit_log where action = 'user_update' and entity_id = v_new_user::text) = 1 then
    raise notice 'PASS: save_user_profile identical repeat returns changed false with no audit row';
  else
    raise exception 'FAIL: save_user_profile repeat wrong (%)', v_res;
  end if;

  -- Self-change forbidden while another active admin (608) exists.
  v_raised := false;
  v_err := null;
  begin
    perform public.save_user_profile(v_admin, v_admin, jsonb_build_object('role', 'manager'));
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'self_change_forbidden' then
    raise notice 'PASS: save_user_profile rejects own role change with self_change_forbidden';
  else
    raise exception 'FAIL: self role change expected self_change_forbidden (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.save_user_profile(v_admin, v_admin, jsonb_build_object('active', false));
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'self_change_forbidden' then
    raise notice 'PASS: save_user_profile rejects own deactivation with self_change_forbidden';
  else
    raise exception 'FAIL: self deactivation expected self_change_forbidden (raised=%, err=%)', v_raised, v_err;
  end if;

  v_res := public.save_user_profile(v_admin, v_admin, jsonb_build_object('full_name', 'Synthetic Admin Self Renamed'));
  select * into v_profile from public.profiles p where p.id = v_admin;
  if coalesce((v_res->>'changed')::boolean, false)
     and v_profile.full_name = 'Synthetic Admin Self Renamed' then
    raise notice 'PASS: save_user_profile allows own full_name update while self role/active change stays refused';
  else
    raise exception 'FAIL: own full_name update wrong (%)', v_res;
  end if;

  -- Make 601 the sole active admin, then demoting/deactivating it is refused.
  execute $q$update public.profiles set role = 'agent' where id = '00000000-0000-4000-8000-000000000608'$q$;
  select count(*)::int into v_count
    from public.profiles p
   where p.role = 'admin' and p.active = true;
  if v_count <> 1 then
    raise exception 'FAIL: expected exactly one active admin fixture before last-admin test (%)', v_count;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.save_user_profile(v_admin, v_admin, jsonb_build_object('role', 'manager'));
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'last_admin_required' then
    raise notice 'PASS: save_user_profile rejects demoting the last active admin with last_admin_required';
  else
    raise exception 'FAIL: last admin demotion expected last_admin_required (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.save_user_profile(v_admin, v_admin, jsonb_build_object('active', false));
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'last_admin_required' then
    raise notice 'PASS: save_user_profile rejects deactivating the last active admin with last_admin_required';
  else
    raise exception 'FAIL: last admin deactivation expected last_admin_required (raised=%, err=%)', v_raised, v_err;
  end if;

  -- Validation and unknown auth user.
  v_raised := false;
  v_err := null;
  begin
    perform public.save_user_profile(v_admin, v_new_user, '{}'::jsonb);
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_payload' then
    raise notice 'PASS: save_user_profile rejects empty patch with invalid_payload';
  else
    raise exception 'FAIL: empty user patch expected invalid_payload (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.save_user_profile(v_admin, v_new_user, jsonb_build_object('email', 'synthetic@example.invalid'));
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_payload' then
    raise notice 'PASS: save_user_profile rejects unknown keys with invalid_payload';
  else
    raise exception 'FAIL: unknown user key expected invalid_payload (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.save_user_profile(v_admin, v_new_user, jsonb_build_object('role', 'owner'));
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_payload' then
    raise notice 'PASS: save_user_profile rejects invalid role with invalid_payload';
  else
    raise exception 'FAIL: invalid role expected invalid_payload (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.save_user_profile(v_admin, v_new_user, jsonb_build_object('full_name', repeat('n', 201)));
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_payload' then
    raise notice 'PASS: save_user_profile rejects full_name longer than 200 chars with invalid_payload';
  else
    raise exception 'FAIL: overlong full_name expected invalid_payload (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.save_user_profile(v_admin, v_missing, jsonb_build_object('full_name', 'Synthetic Missing', 'role', 'viewer'));
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'user_not_found' then
    raise notice 'PASS: save_user_profile unknown auth user maps FK failure to user_not_found';
  else
    raise exception 'FAIL: unknown auth user expected user_not_found (raised=%, err=%)', v_raised, v_err;
  end if;

  select count(*)::int into v_count from public.profiles where id = v_missing;
  if v_count = 0 then
    raise notice 'PASS: save_user_profile unknown auth user wrote no profile row';
  else
    raise exception 'FAIL: profile row created for unknown auth user (%)', v_count;
  end if;

  select count(*)::int into v_count
    from public.audit_log a
   where a.action in ('user_create', 'user_update')
     and (
       coalesce(a.before::text, '') ilike '%Synthetic New User%'
       or coalesce(a.after::text, '') ilike '%Synthetic New User%'
       or coalesce(a.before::text, '') ilike '%Synthetic Renamed User%'
       or coalesce(a.after::text, '') ilike '%Synthetic Renamed User%'
       or coalesce(a.before::text, '') ilike '%Synthetic Admin Self Renamed%'
       or coalesce(a.after::text, '') ilike '%Synthetic Admin Self Renamed%'
       or coalesce(a.after::text, '') ilike '%example.invalid%'
       or coalesce(a.before::text, '') ilike '%example.invalid%'
     );
  if v_count = 0 then
    raise notice 'PASS: user_create/user_update audit rows contain no full_name or email values';
  else
    raise exception 'FAIL: user audit leaked full_name/email values (%)', v_count;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 15. apply_deployment_step: strict allowlist/bounds validation, succeeded
--     sync/pause/resume/release audit + settings deployment state updates,
--     failed step path leaves settings unchanged, no PII/note text in audit,
--     active_version_patch_verified never set.
-- Expected output: PASS notices for invalid no-write/sync/pause/resume/failed
-- update_version/release and unchanged active_version_patch_verified.
-- ----------------------------------------------------------------------------
do $$
declare
  v_admin uuid := '00000000-0000-4000-8000-000000000601'::uuid;
  v_res jsonb;
  v_count int;
  v_bad_patches jsonb;
  v_patch jsonb;
  v_bad_count int := 0;
  v_settings_before jsonb;
  v_audit_before int;
  v_synced timestamptz;
  v_row public.settings%rowtype;
  v_raised boolean;
  v_err text;
begin
  v_bad_patches := jsonb_build_array(
    jsonb_build_object('step', 'bogus', 'status', 'succeeded', 'deployment_id', 'synthetic-deployment-1'),
    jsonb_build_object('step', 'sync', 'status', 'bogus', 'deployment_id', 'synthetic-deployment-1'),
    jsonb_build_object('step', 'sync', 'status', 'succeeded'),
    jsonb_build_object('step', 'sync', 'status', 'succeeded', 'deployment_id', repeat('d', 201)),
    jsonb_build_object('step', 'sync', 'status', 'succeeded', 'deployment_id', 'synthetic-deployment-1', 'strategy', 'bad'),
    jsonb_build_object('step', 'sync', 'status', 'succeeded', 'deployment_id', 'synthetic-deployment-1', 'from_app_version', 0),
    jsonb_build_object('step', 'sync', 'status', 'succeeded', 'deployment_id', 'synthetic-deployment-1', 'to_app_version', -1),
    jsonb_build_object('step', 'sync', 'status', 'succeeded', 'deployment_id', 'synthetic-deployment-1', 'observed_app_version', '3'),
    jsonb_build_object('step', 'sync', 'status', 'succeeded', 'deployment_id', 'synthetic-deployment-1', 'to_status', repeat('s', 41)),
    jsonb_build_object('step', 'sync', 'status', 'succeeded', 'deployment_id', 'synthetic-deployment-1', 'current_call_count', -1),
    jsonb_build_object('step', 'sync', 'status', 'succeeded', 'deployment_id', 'synthetic-deployment-1', 'current_call_count', 1.5),
    jsonb_build_object('step', 'sync', 'status', 'succeeded', 'deployment_id', 'synthetic-deployment-1', 'error_code', 'BAD CODE!'),
    jsonb_build_object('step', 'sync', 'status', 'succeeded', 'deployment_id', 'synthetic-deployment-1', 'error_code', repeat('a', 65)),
    jsonb_build_object('step', 'sync', 'status', 'succeeded', 'deployment_id', 'synthetic-deployment-1', 'note', repeat('n', 501)),
    jsonb_build_object('step', 'sync', 'status', 'succeeded', 'deployment_id', 'synthetic-deployment-1', 'unexpected', 1)
  );

  v_settings_before := (select to_jsonb(s) from public.settings s where id = 1);
  select count(*)::int into v_audit_before
    from public.audit_log
   where action like 'deployment\_%' escape '\';

  for v_patch in
    select elem
      from jsonb_array_elements(v_bad_patches) as t(elem)
  loop
    v_raised := false;
    v_err := null;
    begin
      perform public.apply_deployment_step(v_admin, v_patch);
    exception when others then
      v_raised := true;
      v_err := sqlerrm;
    end;
    if v_raised and v_err = 'invalid_payload' then
      v_bad_count := v_bad_count + 1;
    else
      raise exception 'FAIL: apply_deployment_step bad patch expected invalid_payload (patch=%, raised=%, err=%)',
        v_patch, v_raised, v_err;
    end if;
  end loop;

  if v_bad_count = 15 then
    raise notice 'PASS: apply_deployment_step rejects invalid step/status/keys/versions/statuses/count/error_code/note with invalid_payload and writes nothing';
  else
    raise exception 'FAIL: bad deployment patch case count wrong (%)', v_bad_count;
  end if;

  if (select to_jsonb(s) from public.settings s where id = 1) = v_settings_before
     and (select count(*)::int from public.audit_log where action like 'deployment\_%' escape '\') = v_audit_before then
    raise notice 'PASS: apply_deployment_step rejected patches write no settings change and no deployment audit row';
  else
    raise exception 'FAIL: rejected apply_deployment_step mutated settings or audit';
  end if;

  -- Succeeded sync with observed state/version/call count and note (note not stored).
  v_res := public.apply_deployment_step(
    v_admin,
    jsonb_build_object(
      'step', 'sync',
      'status', 'succeeded',
      'deployment_id', 'synthetic-deployment-1',
      'observed_status', 'active',
      'observed_app_version', 5,
      'to_app_version', 5,
      'current_call_count', 2,
      'note', 'Synthetic deployment note'
    )
  );
  select * into v_row from public.settings s where s.id = 1;
  select count(*)::int into v_count
    from public.audit_log a
   where a.action = 'deployment_sync'
     and a.entity = 'deployment'
     and a.entity_id = 'synthetic-deployment-1'
     and a.user_id = v_admin
     and a.after->>'step' = 'sync'
     and a.after->>'status' = 'succeeded'
     and a.after->>'observed_status' = 'active'
     and (a.after->>'observed_app_version')::int = 5
     and (a.after->>'to_app_version')::int = 5
     and (a.after->>'current_call_count')::int = 2
     and a.after->>'note_present' = 'true'
     and coalesce(a.after::text, '') not ilike '%Synthetic deployment note%'
     and coalesce(a.after::text, '') not ilike '%+9190000000%';
  if coalesce((v_res->>'ok')::boolean, false)
     and v_res->>'step' = 'sync'
     and v_res->>'status' = 'succeeded'
     and v_res->'deployment'->>'status' = 'active'
     and (v_res->'deployment'->>'app_version')::int = 5
     and jsonb_typeof(v_res->'deployment'->'synced_at') <> 'null'
     and v_row.deployment_status = 'active'
     and v_row.deployment_app_version = 5
     and v_row.deployment_synced_at is not null
     and v_row.active_version_patch_verified is false
     and v_count = 1 then
    raise notice 'PASS: apply_deployment_step succeeded sync inserts deployment_sync audit (no PII/note text), updates settings deployment status/version/synced_at and returns deployment shape';
  else
    raise exception 'FAIL: deployment sync wrong (res=%, row=%, audit=%)', v_res, to_jsonb(v_row), v_count;
  end if;

  -- Succeeded pause without observed status falls back to paused, keeps version 5.
  v_res := public.apply_deployment_step(
    v_admin,
    jsonb_build_object(
      'step', 'pause',
      'status', 'succeeded',
      'deployment_id', 'synthetic-deployment-1'
    )
  );
  select * into v_row from public.settings s where s.id = 1;
  if coalesce((v_res->>'ok')::boolean, false)
     and v_res->>'step' = 'pause'
     and v_res->'deployment'->>'status' = 'paused'
     and (v_res->'deployment'->>'app_version')::int = 5
     and v_row.deployment_status = 'paused'
     and v_row.deployment_app_version = 5
     and (select count(*)::int from public.audit_log where action = 'deployment_pause' and entity_id = 'synthetic-deployment-1') = 1 then
    raise notice 'PASS: apply_deployment_step succeeded pause falls back to paused status and keeps existing app_version';
  else
    raise exception 'FAIL: deployment pause wrong (res=%, row=%)', v_res, to_jsonb(v_row);
  end if;

  -- Succeeded resume with observed status/version.
  v_res := public.apply_deployment_step(
    v_admin,
    jsonb_build_object(
      'step', 'resume',
      'status', 'succeeded',
      'deployment_id', 'synthetic-deployment-1',
      'observed_status', 'active',
      'observed_app_version', 6,
      'current_call_count', 0
    )
  );
  select * into v_row from public.settings s where s.id = 1;
  if coalesce((v_res->>'ok')::boolean, false)
     and v_res->'deployment'->>'status' = 'active'
     and (v_res->'deployment'->>'app_version')::int = 6
     and v_row.deployment_status = 'active'
     and v_row.deployment_app_version = 6
     and (select count(*)::int from public.audit_log where action = 'deployment_resume' and entity_id = 'synthetic-deployment-1') = 1 then
    raise notice 'PASS: apply_deployment_step succeeded resume uses observed_status/observed_app_version and updates settings';
  else
    raise exception 'FAIL: deployment resume wrong (res=%, row=%)', v_res, to_jsonb(v_row);
  end if;

  -- Failed update_version: audit only; settings deployment state unchanged.
  v_synced := v_row.deployment_synced_at;
  v_res := public.apply_deployment_step(
    v_admin,
    jsonb_build_object(
      'step', 'update_version',
      'status', 'failed',
      'deployment_id', 'synthetic-deployment-1',
      'strategy', 'pause_resume',
      'from_app_version', 6,
      'to_app_version', 7,
      'error_code', 'update_failed',
      'current_call_count', 0
    )
  );
  select * into v_row from public.settings s where s.id = 1;
  select count(*)::int into v_count
    from public.audit_log a
   where a.action = 'deployment_update_version'
     and a.entity = 'deployment'
     and a.entity_id = 'synthetic-deployment-1'
     and a.user_id = v_admin
     and (a.before->>'from_app_version')::int = 6
     and a.after->>'step' = 'update_version'
     and a.after->>'status' = 'failed'
     and a.after->>'strategy' = 'pause_resume'
     and (a.after->>'to_app_version')::int = 7
     and a.after->>'error_code' = 'update_failed'
     and (a.after->>'current_call_count')::int = 0;
  if coalesce((v_res->>'ok')::boolean, false)
     and v_res->>'status' = 'failed'
     and v_res->'deployment'->>'status' = 'active'
     and (v_res->'deployment'->>'app_version')::int = 6
     and v_row.deployment_status = 'active'
     and v_row.deployment_app_version = 6
     and v_row.deployment_synced_at = v_synced
     and v_row.active_version_patch_verified is false
     and v_count = 1 then
    raise notice 'PASS: apply_deployment_step failed update_version writes deployment_update_version audit with error_code/strategy and leaves settings deployment state unchanged';
  else
    raise exception 'FAIL: deployment failed step wrong (res=%, row=%, audit=%)', v_res, to_jsonb(v_row), v_count;
  end if;

  -- Succeeded release using pause_resume strategy and to_app_version.
  v_res := public.apply_deployment_step(
    v_admin,
    jsonb_build_object(
      'step', 'release',
      'status', 'succeeded',
      'deployment_id', 'synthetic-deployment-1',
      'strategy', 'pause_resume',
      'from_app_version', 6,
      'to_app_version', 7,
      'current_call_count', 1,
      'note', 'Synthetic release note'
    )
  );
  select * into v_row from public.settings s where s.id = 1;
  select count(*)::int into v_count
    from public.audit_log a
   where a.action = 'deployment_release'
     and a.entity = 'deployment'
     and a.entity_id = 'synthetic-deployment-1'
     and a.user_id = v_admin
     and a.after->>'step' = 'release'
     and a.after->>'status' = 'succeeded'
     and a.after->>'strategy' = 'pause_resume'
     and (a.after->>'to_app_version')::int = 7
     and coalesce(a.after::text, '') not ilike '%Synthetic release note%';
  if coalesce((v_res->>'ok')::boolean, false)
     and v_res->'deployment'->>'status' = 'active'
     and (v_res->'deployment'->>'app_version')::int = 7
     and v_row.deployment_status = 'active'
     and v_row.deployment_app_version = 7
     and v_row.active_version_patch_verified is false
     and v_count = 1 then
    raise notice 'PASS: apply_deployment_step succeeded release uses strategy/to_app_version, sets active status/version and audit';
  else
    raise exception 'FAIL: deployment release wrong (res=%, row=%, audit=%)', v_res, to_jsonb(v_row), v_count;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 16. Role rejection: agent and viewer are denied with forbidden_actor on
--     every admin/manager RPC (all 13 RPCs, including save_user_profile);
--     manager is denied on admin-only save_user_profile; inactive admin denied.
-- Expected output: PASS notices for agent/viewer across 13 RPCs, manager on
-- save_user_profile and inactive admin.
-- ----------------------------------------------------------------------------
do $$
declare
  v_agent uuid := '00000000-0000-4000-8000-000000000603'::uuid;
  v_viewer uuid := '00000000-0000-4000-8000-000000000604'::uuid;
  v_manager uuid := '00000000-0000-4000-8000-000000000602'::uuid;
  v_inactive uuid := '00000000-0000-4000-8000-000000000605'::uuid;
  v_actor uuid;
  v_role_name text;
  v_call text;
  v_calls text[];
  v_raised boolean;
  v_err text;
begin
  v_calls := array[
    $s$select public.save_catalog_item($1, null::uuid, '{}'::jsonb)$s$,
    $s$select public.import_catalog_items($1, '[]'::jsonb)$s$,
    $s$select public.publish_knowledge_block($1, 1, 'Synthetic text', 'Synthetic preview', '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, null::text)$s$,
    $s$select public.record_knowledge_applied($1, 1::bigint, 'synthetic-app', 1, 'paste', null::text)$s$,
    $s$select public.mark_knowledge_staging_tested($1, 1::bigint, null::text)$s$,
    $s$select public.save_branch($1, null::uuid, '{}'::jsonb)$s$,
    $s$select public.save_business_hours($1, '[]'::jsonb)$s$,
    $s$select public.save_holidays($1, '[]'::jsonb)$s$,
    $s$select public.save_staff_member($1, null::uuid, '{}'::jsonb)$s$,
    $s$select public.update_settings($1, '{}'::jsonb)$s$,
    $s$select public.update_agent_modes($1, 'off', 'on')$s$,
    $s$select public.save_user_profile($1, $1, '{}'::jsonb)$s$,
    $s$select public.apply_deployment_step($1, '{}'::jsonb)$s$
  ];

  for v_actor in
    select x from unnest(array[v_agent, v_viewer]) as t(x)
  loop
    v_role_name := case when v_actor = v_agent then 'agent' else 'viewer' end;
    for v_call in
      select x from unnest(v_calls) as t(x)
    loop
      v_raised := false;
      v_err := null;
      begin
        execute v_call using v_actor;
      exception when others then
        v_raised := true;
        v_err := sqlerrm;
      end;
      if not (v_raised and v_err = 'forbidden_actor') then
        raise exception 'FAIL: % actor expected forbidden_actor for % (raised=%, err=%)',
          v_role_name, v_call, v_raised, v_err;
      end if;
    end loop;
    raise notice 'PASS: % actor rejected with forbidden_actor on every admin/manager RPC (%) including save_user_profile', v_role_name, cardinality(v_calls);
  end loop;

  v_raised := false;
  v_err := null;
  begin
    execute $s$select public.save_user_profile($1, $1, jsonb_build_object('role', 'viewer'))$s$
      using v_manager;
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'forbidden_actor' then
    raise notice 'PASS: save_user_profile rejects manager actor with forbidden_actor (admin only)';
  else
    raise exception 'FAIL: manager save_user_profile expected forbidden_actor (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    execute $s$select public.update_settings($1, '{}'::jsonb)$s$ using v_inactive;
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'forbidden_actor' then
    raise notice 'PASS: inactive admin actor rejected with forbidden_actor';
  else
    raise exception 'FAIL: inactive admin update_settings expected forbidden_actor (raised=%, err=%)', v_raised, v_err;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 17. Final audit entity/entity_id convention checks, active_version_patch_verified
--     stayed false, no cron.job rows, and final transaction rollback notice.
-- Expected output: PASS notices for each convention, procedural gate flag
-- untouched, no cron rows and rollback containment.
-- ----------------------------------------------------------------------------
do $$
declare
  v_count int;
begin
  select count(*)::int into v_count
    from public.audit_log a
   where a.entity = 'branches'
     and a.action = 'branch_update'
     and a.entity_id = '00000000-0000-4000-8000-000000000620';
  if v_count >= 1 then
    raise notice 'PASS: audit convention branches entity_id=id::text verified';
  else
    raise exception 'FAIL: branches audit entity convention missing (%)', v_count;
  end if;

  select count(*)::int into v_count
    from public.audit_log a
   where a.entity = 'business_hours'
     and a.action = 'business_hours_insert'
     and a.entity_id = '1';
  if v_count = 1 then
    raise notice 'PASS: audit convention business_hours entity_id=day_of_week::text verified';
  else
    raise exception 'FAIL: business_hours audit entity convention wrong (%)', v_count;
  end if;

  select count(*)::int into v_count
    from public.audit_log a
   where a.entity = 'holidays'
     and a.action = 'holiday_insert'
     and a.entity_id = '2026-01-26';
  if v_count = 1 then
    raise notice 'PASS: audit convention holidays entity_id=YYYY-MM-DD verified';
  else
    raise exception 'FAIL: holidays audit entity convention wrong (%)', v_count;
  end if;

  select count(*)::int into v_count
    from public.audit_log a
   where a.entity = 'knowledge_publications'
     and a.entity_id ~ '^[0-9]+$'
     and a.action in ('knowledge_publish', 'agent_version_recorded', 'knowledge_staging_tested');
  if v_count >= 1 then
    raise notice 'PASS: audit convention knowledge_publications entity_id=publication id text verified';
  else
    raise exception 'FAIL: knowledge_publications audit entity convention missing (%)', v_count;
  end if;

  select count(*)::int into v_count
    from public.settings s
   where s.id = 1
     and s.active_version_patch_verified = false;
  if v_count = 1 then
    raise notice 'PASS: settings.active_version_patch_verified remained false through every Phase 6 RPC (procedural operator gate only)';
  else
    raise exception 'FAIL: active_version_patch_verified was modified (%)', v_count;
  end if;

  if to_regclass('cron.job') is null then
    raise notice 'PASS: no Phase 6 cron.job rows created (table absent)';
  else
    execute $s$select count(*) from cron.job where jobname ilike '%phase6%' or command ilike '%phase6%'$s$
      into v_count;
    if v_count = 0 then
      raise notice 'PASS: no Phase 6 cron.job rows created';
    else
      raise exception 'FAIL: Phase 6 cron.job rows present (%)', v_count;
    end if;
  end if;

  raise notice 'PASS: all Phase 6 verification writes stayed inside the single transaction; the final ROLLBACK leaves no synthetic rows behind';
end
$$;

rollback;

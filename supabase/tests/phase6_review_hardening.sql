-- ============================================================================
-- phase6_review_hardening.sql
--
-- NOT A MIGRATION. Rolled-back verification for the Phase 6 post-review
-- security hardening migration 015_security_hardening.sql (findings 06-R-01
-- and 06-R-05). Paste/run in Supabase Dashboard -> SQL Editor (service-role
-- context) against the local or hosted test project AFTER applying 015.
--
-- Read-only assertions inside one transaction: every check uses catalog
-- privilege/trigger/policy lookups (has_table_privilege, to_regprocedure,
-- pg_trigger, pg_policies) and the final ROLLBACK leaves nothing behind.
-- No rows are inserted, updated or deleted; no synthetic fixtures or PII are
-- needed. Compatible with PostgreSQL 15-17.
--
-- Expected output: only "PASS: ..." NOTICEs and "Success. No rows returned"
-- (the final ROLLBACK returns no rows). Any failed invariant raises an
-- exception and aborts the script.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. authenticated: direct INSERT/UPDATE/DELETE denied on all nine tables
--    (06-R-01 profiles manager self-promote path; 06-R-05 editor tables).
-- ----------------------------------------------------------------------------
do $$
declare
  v_tables text[] := array[
    'profiles',
    'settings',
    'catalog_items',
    'branches',
    'business_hours',
    'holidays',
    'staff_directory',
    'agents',
    'agent_versions'
  ];
  v_table text;
begin
  -- profiles: dedicated label for the CRITICAL finding 06-R-01.
  if has_table_privilege('authenticated', 'public.profiles', 'INSERT')
     or has_table_privilege('authenticated', 'public.profiles', 'UPDATE')
     or has_table_privilege('authenticated', 'public.profiles', 'DELETE') then
    raise exception 'FAIL: authenticated still has direct write privilege on public.profiles';
  end if;
  raise notice 'PASS: profiles direct INSERT/UPDATE/DELETE denied for authenticated (06-R-01 closed)';

  -- The eight editor/release tables covered by 06-R-05.
  foreach v_table in array array[
    'settings',
    'catalog_items',
    'branches',
    'business_hours',
    'holidays',
    'staff_directory',
    'agents',
    'agent_versions'
  ] loop
    if has_table_privilege('authenticated', 'public.' || v_table, 'INSERT')
       or has_table_privilege('authenticated', 'public.' || v_table, 'UPDATE')
       or has_table_privilege('authenticated', 'public.' || v_table, 'DELETE') then
      raise exception 'FAIL: authenticated still has direct write privilege on public.%', v_table;
    end if;
  end loop;
  raise notice 'PASS: settings/catalog_items/branches/business_hours/holidays/staff_directory/agents/agent_versions direct INSERT/UPDATE/DELETE denied for authenticated (06-R-05 closed)';

  -- Explicit per-table coverage notice for the nine-table set.
  foreach v_table in array v_tables loop
    if has_table_privilege('authenticated', 'public.' || v_table, 'INSERT')
       or has_table_privilege('authenticated', 'public.' || v_table, 'UPDATE')
       or has_table_privilege('authenticated', 'public.' || v_table, 'DELETE') then
      raise exception 'FAIL: authenticated direct DML still allowed on public.%', v_table;
    end if;
  end loop;
  raise notice 'PASS: authenticated direct DML denied on all nine hardening tables';
end $$;

-- ----------------------------------------------------------------------------
-- 2. authenticated: SELECT privileges preserved on all nine tables (settings
--    table-level SELECT intentionally still as-is until Phase 7 migration 016).
-- ----------------------------------------------------------------------------
do $$
declare
  v_tables text[] := array[
    'profiles',
    'settings',
    'catalog_items',
    'branches',
    'business_hours',
    'holidays',
    'staff_directory',
    'agents',
    'agent_versions'
  ];
  v_table text;
begin
  foreach v_table in array v_tables loop
    if not has_table_privilege('authenticated', 'public.' || v_table, 'SELECT') then
      raise exception 'FAIL: authenticated SELECT privilege was lost on public.%', v_table;
    end if;
  end loop;
  raise notice 'PASS: profiles SELECT preserved for authenticated';
  raise notice 'PASS: settings SELECT preserved for authenticated (table-level SELECT unchanged until Phase 7 migration 016)';
  raise notice 'PASS: catalog_items/branches/business_hours/holidays/staff_directory/agents/agent_versions SELECT preserved for authenticated';
end $$;

-- ----------------------------------------------------------------------------
-- 3. anon: denied SELECT, INSERT, UPDATE and DELETE on all nine tables.
-- ----------------------------------------------------------------------------
do $$
declare
  v_tables text[] := array[
    'profiles',
    'settings',
    'catalog_items',
    'branches',
    'business_hours',
    'holidays',
    'staff_directory',
    'agents',
    'agent_versions'
  ];
  v_table text;
begin
  foreach v_table in array v_tables loop
    if has_table_privilege('anon', 'public.' || v_table, 'SELECT')
       or has_table_privilege('anon', 'public.' || v_table, 'INSERT')
       or has_table_privilege('anon', 'public.' || v_table, 'UPDATE')
       or has_table_privilege('anon', 'public.' || v_table, 'DELETE') then
      raise exception 'FAIL: anon has a privilege on public.%', v_table;
    end if;
  end loop;
  raise notice 'PASS: anon SELECT/INSERT/UPDATE/DELETE denied on all nine hardening tables';
end $$;

-- ----------------------------------------------------------------------------
-- 4. Existing RLS policies, guard function/trigger and knowledge_publications
--    read-only boundary from frozen 006/014 remain intact (015 only revokes).
-- ----------------------------------------------------------------------------
do $$
declare
  v_pair text;
  v_table text;
  v_policy text;
  v_policies text[] := array[
    'profiles:profiles_select_active',
    'profiles:profiles_update_own',
    'profiles:profiles_update_managers',
    'settings:settings_select_active',
    'settings:settings_insert_managers',
    'settings:settings_update_managers',
    'settings:settings_delete_managers',
    'catalog_items:catalog_items_select_active',
    'catalog_items:catalog_items_insert_managers',
    'catalog_items:catalog_items_update_managers',
    'catalog_items:catalog_items_delete_managers',
    'branches:branches_select_active',
    'branches:branches_insert_managers',
    'branches:branches_update_managers',
    'branches:branches_delete_managers',
    'business_hours:business_hours_select_active',
    'business_hours:business_hours_insert_managers',
    'business_hours:business_hours_update_managers',
    'business_hours:business_hours_delete_managers',
    'holidays:holidays_select_active',
    'holidays:holidays_insert_managers',
    'holidays:holidays_update_managers',
    'holidays:holidays_delete_managers',
    'staff_directory:staff_directory_select_active',
    'staff_directory:staff_directory_insert_managers',
    'staff_directory:staff_directory_update_managers',
    'staff_directory:staff_directory_delete_managers',
    'agents:agents_select_active',
    'agents:agents_insert_managers',
    'agents:agents_update_managers',
    'agents:agents_delete_managers',
    'agent_versions:agent_versions_select_active',
    'agent_versions:agent_versions_insert_managers',
    'agent_versions:agent_versions_update_managers',
    'agent_versions:agent_versions_delete_managers',
    'knowledge_publications:knowledge_publications_select_managers'
  ];
begin
  -- Guard function and trigger from frozen 006 still exist.
  if to_regprocedure('public.guard_profiles_privileged_columns()') is null then
    raise exception 'FAIL: public.guard_profiles_privileged_columns() is missing';
  end if;
  if not exists (
    select 1
      from pg_catalog.pg_trigger t
      join pg_catalog.pg_class c on c.oid = t.tgrelid
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public'
       and c.relname = 'profiles'
       and t.tgname = 'profiles_guard_privileged_columns'
       and not t.tgisinternal
  ) then
    raise exception 'FAIL: profiles_guard_privileged_columns trigger is missing';
  end if;
  raise notice 'PASS: profiles guard function and profiles_guard_privileged_columns trigger still exist';

  -- Every expected RLS policy from 006/014 still exists on its table.
  foreach v_pair in array v_policies loop
    v_table := split_part(v_pair, ':', 1);
    v_policy := split_part(v_pair, ':', 2);
    if not exists (
      select 1
        from pg_catalog.pg_policies p
       where p.schemaname = 'public'
         and p.tablename = v_table
         and p.policyname = v_policy
    ) then
      raise exception 'FAIL: RLS policy % is missing on public.%', v_policy, v_table;
    end if;
  end loop;
  raise notice 'PASS: all 006/014 RLS policies still exist on the nine hardening tables and knowledge_publications';

  -- knowledge_publications still has SELECT only for authenticated and no
  -- write privilege (granted only to service_role in 014).
  if not has_table_privilege('authenticated', 'public.knowledge_publications', 'SELECT')
     or has_table_privilege('authenticated', 'public.knowledge_publications', 'INSERT')
     or has_table_privilege('authenticated', 'public.knowledge_publications', 'UPDATE')
     or has_table_privilege('authenticated', 'public.knowledge_publications', 'DELETE') then
    raise exception 'FAIL: knowledge_publications privileges for authenticated are not SELECT-only';
  end if;
  if has_table_privilege('anon', 'public.knowledge_publications', 'SELECT')
     or has_table_privilege('anon', 'public.knowledge_publications', 'INSERT')
     or has_table_privilege('anon', 'public.knowledge_publications', 'UPDATE')
     or has_table_privilege('anon', 'public.knowledge_publications', 'DELETE') then
    raise exception 'FAIL: anon has a privilege on knowledge_publications';
  end if;
  raise notice 'PASS: knowledge_publications remains SELECT-only for authenticated and denied to anon';
end $$;

rollback;

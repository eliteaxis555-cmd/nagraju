-- ============================================================================
-- Phase 5 verification snippets - migration 013 scope
--
-- NOT A MIGRATION. Run this file manually in Supabase Dashboard -> SQL Editor
-- AFTER pasting 013_dashboard_operations.sql. Never add it to the paste order.
--
-- Everything runs inside one BEGIN ... ROLLBACK transaction; the final
-- ROLLBACK discards the transaction so the run leaves no synthetic rows
-- behind. All fixture values are synthetic (fake phones +9190000000xx,
-- synthetic names/summaries/interaction ids, fixed synthetic UUIDs
-- 00000000-0000-4000-8000-0000000005xx). Every insert/update/assertion runs
-- inside DO blocks (dynamic EXECUTE for fixture writes, SELECT/assignments
-- into locals inside DO blocks) so the file contains no bare DDL/DML lines
-- and stays rollback-only.
--
-- Coverage: function security/grants/publication membership/unchanged
-- service-role-only writes and RLS policies; require_dashboard_actor;
-- update_contact; set_contact_block; add_contact_note; override_lead_score;
-- erase_contact (counts, anonymisation, wallet ledger sum preservation, raw
-- row deletion); review_call (outcome override merge, transfer answered,
-- star); update_ticket (full chain, forward-skip contract, rejected backward
-- transitions, estimate close, note-only, idempotence, agent assignment
-- rules); deactivation trigger returning tickets and creating manager
-- notification rows; audit rows carry no PII.
--
-- Expected output: PASS notices for every proof and a final rollback with no
-- rows left behind.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Function security/grants, trigger presence, realtime publication
--    membership, and unchanged service-role-only writes/RLS policies (checked
--    BEFORE synthetic inserts).
-- Expected output: PASS notices for all nine functions SECURITY DEFINER +
-- pinned search_path, service_role-only execute for the eight dashboard
-- functions, non-user-executable trigger function, profiles deactivation
-- trigger, realtime publication membership for calls/tickets/followups/
-- wallet_entries without FULL replica identity, unchanged service-role-only
-- writes and existing contact/ticket/notifications/audit policies.
-- ----------------------------------------------------------------------------
do $$
declare
  v_sig text;
  v_count int;
  v_table text;
  v_policy text;
begin
  foreach v_sig in array array[
    'public.require_dashboard_actor(uuid,text[])',
    'public.update_contact(uuid,uuid,jsonb)',
    'public.set_contact_block(uuid,uuid,boolean,text)',
    'public.add_contact_note(uuid,uuid,text)',
    'public.override_lead_score(uuid,uuid,text,text)',
    'public.erase_contact(uuid,uuid,text)',
    'public.review_call(uuid,uuid,text,text,boolean,text)',
    'public.update_ticket(uuid,uuid,jsonb)',
    'public.return_deactivated_assignee_tickets()'
  ] loop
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

  foreach v_sig in array array[
    'public.require_dashboard_actor(uuid,text[])',
    'public.update_contact(uuid,uuid,jsonb)',
    'public.set_contact_block(uuid,uuid,boolean,text)',
    'public.add_contact_note(uuid,uuid,text)',
    'public.override_lead_score(uuid,uuid,text,text)',
    'public.erase_contact(uuid,uuid,text)',
    'public.review_call(uuid,uuid,text,text,boolean,text)',
    'public.update_ticket(uuid,uuid,jsonb)'
  ] loop
    if has_function_privilege('service_role', v_sig, 'execute')
       and not has_function_privilege('anon', v_sig, 'execute')
       and not has_function_privilege('authenticated', v_sig, 'execute') then
      raise notice 'PASS: % execute granted only to service_role', v_sig;
    else
      raise exception 'FAIL: % execute privileges wrong', v_sig;
    end if;
  end loop;

  if not has_function_privilege('anon', 'public.return_deactivated_assignee_tickets()', 'execute')
     and not has_function_privilege('authenticated', 'public.return_deactivated_assignee_tickets()', 'execute') then
    raise notice 'PASS: return_deactivated_assignee_tickets is not executable by anon/authenticated';
  else
    raise exception 'FAIL: trigger function execute privileges wrong';
  end if;

  select count(*)::int into v_count
    from pg_trigger tg
    join pg_class c on c.oid = tg.tgrelid
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public'
     and c.relname = 'profiles'
     and tg.tgname = 'profiles_return_deactivated_tickets'
     and not tg.tgisinternal
     and pg_get_triggerdef(tg.oid) ilike '%after update of active%'
     and pg_get_triggerdef(tg.oid) ilike '%for each row%'
     and pg_get_triggerdef(tg.oid) ilike '%when%'
     and pg_get_triggerdef(tg.oid) ilike '%return_deactivated_assignee_tickets%';
  if v_count = 1 then
    raise notice 'PASS: profiles_return_deactivated_tickets trigger exists AFTER UPDATE OF active FOR EACH ROW WHEN old active true/new false';
  else
    raise exception 'FAIL: profiles_return_deactivated_tickets trigger missing or wrong (%)', v_count;
  end if;

  foreach v_table in array array['calls', 'tickets', 'followups', 'wallet_entries'] loop
    select count(*)::int into v_count
      from pg_publication_tables
     where pubname = 'supabase_realtime'
       and schemaname = 'public'
       and tablename = v_table;
    if v_count = 1 then
      raise notice 'PASS: supabase_realtime publication includes public.%', v_table;
    else
      raise exception 'FAIL: realtime publication missing public.% (%)', v_table, v_count;
    end if;
  end loop;

  select count(*)::int into v_count
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public'
     and c.relname in ('calls', 'tickets', 'followups', 'wallet_entries')
     and c.relreplident <> 'f';
  if v_count = 4 then
    raise notice 'PASS: realtime tables do not use FULL replica identity (relreplident is not f)';
  else
    raise exception 'FAIL: relreplident check wrong (%)', v_count;
  end if;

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

  foreach v_policy in array array[
    'contacts_select_active_non_viewer',
    'contacts_insert_managers',
    'contacts_update_managers',
    'contacts_delete_managers',
    'tickets_select_active',
    'tickets_insert_managers',
    'tickets_update_managers',
    'tickets_update_assigned_agent',
    'calls_select_active_non_viewer',
    'notifications_select_managers',
    'audit_log_select_managers'
  ] loop
    select count(*)::int into v_count
      from pg_policies
     where schemaname = 'public'
       and policyname = v_policy;
    if v_count = 1 then
      raise notice 'PASS: existing RLS policy % unchanged', v_policy;
    else
      raise exception 'FAIL: existing RLS policy % missing (%)', v_policy, v_count;
    end if;
  end loop;

  if has_table_privilege('authenticated', 'public.contact_notes', 'SELECT')
     and has_table_privilege('authenticated', 'public.contact_notes', 'INSERT')
     and has_table_privilege('authenticated', 'public.ticket_events', 'SELECT')
     and has_table_privilege('authenticated', 'public.ticket_events', 'INSERT')
     and not has_table_privilege('authenticated', 'public.ticket_events', 'UPDATE')
     and not has_table_privilege('authenticated', 'public.ticket_events', 'DELETE') then
    raise notice 'PASS: contact_notes and ticket_events grants unchanged';
  else
    raise exception 'FAIL: contact_notes/ticket_events grants changed';
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 2. Synthetic auth.users/profiles fixtures and require_dashboard_actor roles.
-- Expected output: PASS notices for fixtures and actor checks: active admin/
-- manager/agent allowed per role list; viewer, agent on admin-only, inactive
-- profile, unknown actor, null actor and empty role list raise forbidden_actor.
-- ----------------------------------------------------------------------------
do $$
declare
  v_profile public.profiles%rowtype;
  v_raised boolean;
  v_err text;
begin
  execute $q$insert into auth.users (id, email) values ('00000000-0000-4000-8000-000000000501', 'probe-p5-admin@example.invalid')$q$;
  execute $q$insert into auth.users (id, email) values ('00000000-0000-4000-8000-000000000502', 'probe-p5-agent@example.invalid')$q$;
  execute $q$insert into auth.users (id, email) values ('00000000-0000-4000-8000-000000000503', 'probe-p5-viewer@example.invalid')$q$;
  execute $q$insert into auth.users (id, email) values ('00000000-0000-4000-8000-000000000504', 'probe-p5-manager@example.invalid')$q$;
  execute $q$insert into auth.users (id, email) values ('00000000-0000-4000-8000-000000000505', 'probe-p5-inactive@example.invalid')$q$;
  execute $q$insert into auth.users (id, email) values ('00000000-0000-4000-8000-000000000506', 'probe-p5-deact@example.invalid')$q$;

  execute $q$insert into public.profiles (id, full_name, role, active) values ('00000000-0000-4000-8000-000000000501', 'P5 Probe Admin', 'admin', true)$q$;
  execute $q$insert into public.profiles (id, full_name, role, active) values ('00000000-0000-4000-8000-000000000502', 'P5 Probe Agent', 'agent', true)$q$;
  execute $q$insert into public.profiles (id, full_name, role, active) values ('00000000-0000-4000-8000-000000000503', 'P5 Probe Viewer', 'viewer', true)$q$;
  execute $q$insert into public.profiles (id, full_name, role, active) values ('00000000-0000-4000-8000-000000000504', 'P5 Probe Manager', 'manager', true)$q$;
  execute $q$insert into public.profiles (id, full_name, role, active) values ('00000000-0000-4000-8000-000000000505', 'P5 Probe Inactive Admin', 'admin', false)$q$;
  execute $q$insert into public.profiles (id, full_name, role, active) values ('00000000-0000-4000-8000-000000000506', 'P5 Probe Deact Agent', 'agent', true)$q$;

  raise notice 'PASS: Phase 5 synthetic auth.users/profiles fixtures created (admin, manager, agent, viewer, inactive, deact agent)';

  v_profile := public.require_dashboard_actor('00000000-0000-4000-8000-000000000501'::uuid, array['admin', 'manager']);
  if v_profile.id = '00000000-0000-4000-8000-000000000501'::uuid and v_profile.role::text = 'admin' then
    raise notice 'PASS: require_dashboard_actor allows active admin for admin/manager roles';
  else
    raise exception 'FAIL: require_dashboard_actor admin result wrong';
  end if;

  v_profile := public.require_dashboard_actor('00000000-0000-4000-8000-000000000504'::uuid, array['admin', 'manager']);
  if v_profile.role::text = 'manager' then
    raise notice 'PASS: require_dashboard_actor allows active manager for admin/manager roles';
  else
    raise exception 'FAIL: require_dashboard_actor manager result wrong';
  end if;

  v_profile := public.require_dashboard_actor('00000000-0000-4000-8000-000000000502'::uuid, array['admin', 'manager', 'agent']);
  if v_profile.role::text = 'agent' then
    raise notice 'PASS: require_dashboard_actor allows active agent for admin/manager/agent roles';
  else
    raise exception 'FAIL: require_dashboard_actor agent result wrong';
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.require_dashboard_actor('00000000-0000-4000-8000-000000000503'::uuid, array['admin', 'manager']);
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'forbidden_actor' then
    raise notice 'PASS: require_dashboard_actor rejects viewer for admin/manager roles with forbidden_actor';
  else
    raise exception 'FAIL: viewer actor expected forbidden_actor (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.require_dashboard_actor('00000000-0000-4000-8000-000000000502'::uuid, array['admin', 'manager']);
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'forbidden_actor' then
    raise notice 'PASS: require_dashboard_actor rejects agent on admin-only role list with forbidden_actor';
  else
    raise exception 'FAIL: agent wrong-role expected forbidden_actor (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.require_dashboard_actor('00000000-0000-4000-8000-000000000505'::uuid, array['admin']);
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'forbidden_actor' then
    raise notice 'PASS: require_dashboard_actor rejects inactive profile with forbidden_actor';
  else
    raise exception 'FAIL: inactive actor expected forbidden_actor (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.require_dashboard_actor('00000000-0000-4000-8000-000000000599'::uuid, array['admin']);
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'forbidden_actor' then
    raise notice 'PASS: require_dashboard_actor rejects unknown actor with forbidden_actor';
  else
    raise exception 'FAIL: unknown actor expected forbidden_actor (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.require_dashboard_actor(null, array['admin']);
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'forbidden_actor' then
    raise notice 'PASS: require_dashboard_actor rejects null actor with forbidden_actor';
  else
    raise exception 'FAIL: null actor expected forbidden_actor (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.require_dashboard_actor('00000000-0000-4000-8000-000000000501'::uuid, array[]::text[]);
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'forbidden_actor' then
    raise notice 'PASS: require_dashboard_actor rejects empty role list with forbidden_actor';
  else
    raise exception 'FAIL: empty role list expected forbidden_actor (raised=%, err=%)', v_raised, v_err;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 3. update_contact: allowlist, trimming/dedupe, persistence, idempotence,
--    PII-free audit, error codes and role rejection.
-- Expected output: PASS notices for returned contact fields, persisted row,
-- changed=false idempotent repeat with a single contact_update audit row,
-- PII-free audit before/after, invalid_payload on unknown key/invalid email/
-- long name/non-object patch, forbidden_actor for agent/viewer, and
-- contact_not_found for an unknown contact.
-- ----------------------------------------------------------------------------
do $$
declare
  v_res jsonb;
  v_contact public.contacts%rowtype;
  v_count int;
  v_raised boolean;
  v_err text;
begin
  execute $q$insert into public.contacts (id, phone_e164, name, email, language, aliases, tags, is_vip)
    values ('00000000-0000-4000-8000-000000000510', '+919000000051', 'Synthetic Original Name', 'orig@example.invalid', 'te', array['SyntheticAlias'], array['synthetic-tag'], false)$q$;

  v_res := public.update_contact(
    '00000000-0000-4000-8000-000000000510'::uuid,
    '00000000-0000-4000-8000-000000000501'::uuid,
    jsonb_build_object(
      'name', '  Synthetic Updated Name  ',
      'email', ' Updated@Example.invalid ',
      'language', 'en',
      'aliases', jsonb_build_array(' Alias One ', 'Alias One', '', 'Alias Two'),
      'tags', jsonb_build_array(' vip ', 'vip', ''),
      'is_vip', true
    )
  );

  if coalesce((v_res->>'ok')::boolean, false)
     and coalesce((v_res->>'changed')::boolean, false)
     and v_res->'contact'->>'id' = '00000000-0000-4000-8000-000000000510'
     and v_res->'contact'->>'name' = 'Synthetic Updated Name'
     and v_res->'contact'->>'email' = 'Updated@Example.invalid'
     and v_res->'contact'->>'language' = 'en'
     and v_res->'contact'->'aliases' = '["Alias One","Alias Two"]'::jsonb
     and v_res->'contact'->'tags' = '["vip"]'::jsonb
     and (v_res->'contact'->>'is_vip')::boolean = true then
    raise notice 'PASS: update_contact trims values, dedupes/drops empties in aliases/tags and returns allowlisted contact fields';
  else
    raise exception 'FAIL: update_contact result wrong (%)', v_res;
  end if;

  select * into v_contact from public.contacts where id = '00000000-0000-4000-8000-000000000510';
  if v_contact.name = 'Synthetic Updated Name'
     and v_contact.email = 'Updated@Example.invalid'
     and v_contact.language = 'en'
     and v_contact.aliases = array['Alias One', 'Alias Two']
     and v_contact.tags = array['vip']
     and v_contact.is_vip is true then
    raise notice 'PASS: update_contact persists trimmed allowlisted fields on the contacts row';
  else
    raise exception 'FAIL: update_contact persistence wrong (%)', to_jsonb(v_contact);
  end if;

  v_res := public.update_contact(
    '00000000-0000-4000-8000-000000000510'::uuid,
    '00000000-0000-4000-8000-000000000501'::uuid,
    jsonb_build_object(
      'name', '  Synthetic Updated Name  ',
      'email', ' Updated@Example.invalid ',
      'language', 'en',
      'aliases', jsonb_build_array(' Alias One ', 'Alias One', '', 'Alias Two'),
      'tags', jsonb_build_array(' vip ', 'vip', ''),
      'is_vip', true
    )
  );
  if coalesce((v_res->>'ok')::boolean, false)
     and coalesce((v_res->>'changed')::boolean, true) = false then
    raise notice 'PASS: update_contact identical repeat returns changed false';
  else
    raise exception 'FAIL: update_contact idempotent repeat wrong (%)', v_res;
  end if;

  select count(*)::int into v_count
    from public.audit_log a
   where a.action = 'contact_update'
     and a.entity_id = '00000000-0000-4000-8000-000000000510';
  if v_count = 1 then
    raise notice 'PASS: update_contact identical repeat writes no second audit row';
  else
    raise exception 'FAIL: contact_update audit row count wrong (%)', v_count;
  end if;

  select count(*)::int into v_count
    from public.audit_log a
   where a.action = 'contact_update'
     and a.entity_id = '00000000-0000-4000-8000-000000000510'
     and coalesce(a.before::text, '') not ilike '%Synthetic%'
     and coalesce(a.after::text, '') not ilike '%Synthetic%'
     and coalesce(a.before::text, '') not ilike '%+9190000000%'
     and coalesce(a.after::text, '') not ilike '%+9190000000%'
     and coalesce(a.before::text, '') not ilike '%Alias One%'
     and coalesce(a.after::text, '') not ilike '%Alias One%'
     and coalesce(a.before::text, '') not ilike '%Updated@Example%'
     and coalesce(a.after::text, '') not ilike '%Updated@Example%';
  if v_count = 1 then
    raise notice 'PASS: contact_update audit before/after carry no name/email/alias/phone text';
  else
    raise exception 'FAIL: contact_update audit leaked PII or is missing (%)', v_count;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.update_contact(
      '00000000-0000-4000-8000-000000000510'::uuid,
      '00000000-0000-4000-8000-000000000501'::uuid,
      jsonb_build_object('do_not_call', true)
    );
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_payload' then
    raise notice 'PASS: update_contact rejects unknown key with invalid_payload';
  else
    raise exception 'FAIL: unknown update_contact key expected invalid_payload (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.update_contact(
      '00000000-0000-4000-8000-000000000510'::uuid,
      '00000000-0000-4000-8000-000000000501'::uuid,
      jsonb_build_object('email', 'not-an-email')
    );
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_payload' then
    raise notice 'PASS: update_contact rejects invalid email with invalid_payload';
  else
    raise exception 'FAIL: invalid email expected invalid_payload (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.update_contact(
      '00000000-0000-4000-8000-000000000510'::uuid,
      '00000000-0000-4000-8000-000000000501'::uuid,
      jsonb_build_object('name', repeat('x', 201))
    );
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_payload' then
    raise notice 'PASS: update_contact rejects name longer than 200 chars with invalid_payload';
  else
    raise exception 'FAIL: long name expected invalid_payload (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.update_contact(
      '00000000-0000-4000-8000-000000000510'::uuid,
      '00000000-0000-4000-8000-000000000501'::uuid,
      jsonb_build_array('not-an-object')
    );
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_payload' then
    raise notice 'PASS: update_contact rejects non-object patch with invalid_payload';
  else
    raise exception 'FAIL: non-object patch expected invalid_payload (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.update_contact(
      '00000000-0000-4000-8000-000000000510'::uuid,
      '00000000-0000-4000-8000-000000000502'::uuid,
      jsonb_build_object('name', 'Synthetic Agent Attempt')
    );
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'forbidden_actor' then
    raise notice 'PASS: update_contact rejects agent actor with forbidden_actor';
  else
    raise exception 'FAIL: agent update_contact expected forbidden_actor (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.update_contact(
      '00000000-0000-4000-8000-000000000510'::uuid,
      '00000000-0000-4000-8000-000000000503'::uuid,
      jsonb_build_object('name', 'Synthetic Viewer Attempt')
    );
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'forbidden_actor' then
    raise notice 'PASS: update_contact rejects viewer actor with forbidden_actor';
  else
    raise exception 'FAIL: viewer update_contact expected forbidden_actor (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.update_contact(
      '00000000-0000-4000-8000-000000000598'::uuid,
      '00000000-0000-4000-8000-000000000501'::uuid,
      jsonb_build_object('name', 'Synthetic Missing Contact')
    );
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'contact_not_found' then
    raise notice 'PASS: update_contact unknown contact raises contact_not_found';
  else
    raise exception 'FAIL: unknown contact expected contact_not_found (raised=%, err=%)', v_raised, v_err;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 4. set_contact_block: required trimmed reason, idempotence, unblock clears
--    reason, audit actions without reason text, role rejection.
-- Expected output: PASS notices for invalid_reason on blank/overlong reason,
-- persisted block with trimmed reason, single contact_block audit row,
-- changed=false repeat, unblock clearing reason with contact_unblock audit
-- row, changed=false unblock repeat, agent forbidden_actor and
-- contact_not_found.
-- ----------------------------------------------------------------------------
do $$
declare
  v_res jsonb;
  v_contact public.contacts%rowtype;
  v_count int;
  v_raised boolean;
  v_err text;
begin
  execute $q$insert into public.contacts (id, phone_e164, name)
    values ('00000000-0000-4000-8000-000000000511', '+919000000052', 'Synthetic Block Contact')$q$;

  v_raised := false;
  v_err := null;
  begin
    perform public.set_contact_block(
      '00000000-0000-4000-8000-000000000511'::uuid,
      '00000000-0000-4000-8000-000000000504'::uuid,
      true,
      '   '
    );
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_reason' then
    raise notice 'PASS: set_contact_block blocking with blank reason raises invalid_reason';
  else
    raise exception 'FAIL: blank block reason expected invalid_reason (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.set_contact_block(
      '00000000-0000-4000-8000-000000000511'::uuid,
      '00000000-0000-4000-8000-000000000504'::uuid,
      true,
      repeat('r', 501)
    );
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_reason' then
    raise notice 'PASS: set_contact_block blocking with overlong reason raises invalid_reason';
  else
    raise exception 'FAIL: overlong block reason expected invalid_reason (raised=%, err=%)', v_raised, v_err;
  end if;

  v_res := public.set_contact_block(
    '00000000-0000-4000-8000-000000000511'::uuid,
    '00000000-0000-4000-8000-000000000504'::uuid,
    true,
    '  Synthetic block reason  '
  );
  if coalesce((v_res->>'ok')::boolean, false)
     and coalesce((v_res->>'changed')::boolean, false)
     and (v_res->>'blocked')::boolean is true
     and v_res->>'block_reason' = 'Synthetic block reason' then
    raise notice 'PASS: set_contact_block blocks contact with trimmed reason and returns changed true';
  else
    raise exception 'FAIL: set_contact_block result wrong (%)', v_res;
  end if;

  select * into v_contact from public.contacts where id = '00000000-0000-4000-8000-000000000511';
  if v_contact.blocked is true and v_contact.block_reason = 'Synthetic block reason' then
    raise notice 'PASS: set_contact_block persists blocked true and trimmed block_reason';
  else
    raise exception 'FAIL: blocked contact persistence wrong (%)', to_jsonb(v_contact);
  end if;

  v_res := public.set_contact_block(
    '00000000-0000-4000-8000-000000000511'::uuid,
    '00000000-0000-4000-8000-000000000504'::uuid,
    true,
    '  Synthetic block reason  '
  );
  if coalesce((v_res->>'ok')::boolean, false)
     and coalesce((v_res->>'changed')::boolean, true) = false then
    raise notice 'PASS: set_contact_block repeated identical block returns changed false';
  else
    raise exception 'FAIL: set_contact_block idempotent repeat wrong (%)', v_res;
  end if;

  select count(*)::int into v_count
    from public.audit_log a
   where a.action = 'contact_block'
     and a.entity_id = '00000000-0000-4000-8000-000000000511';
  if v_count = 1 then
    raise notice 'PASS: set_contact_block repeat writes no second contact_block audit row';
  else
    raise exception 'FAIL: contact_block audit count wrong (%)', v_count;
  end if;

  select count(*)::int into v_count
    from public.audit_log a
   where a.action = 'contact_block'
     and a.entity_id = '00000000-0000-4000-8000-000000000511'
     and coalesce(a.after::text, '') not ilike '%Synthetic block reason%'
     and coalesce(a.before::text, '') not ilike '%Synthetic block reason%';
  if v_count = 1 then
    raise notice 'PASS: contact_block audit does not store reason text';
  else
    raise exception 'FAIL: contact_block audit leaked reason (%)', v_count;
  end if;

  v_res := public.set_contact_block(
    '00000000-0000-4000-8000-000000000511'::uuid,
    '00000000-0000-4000-8000-000000000504'::uuid,
    false,
    'Synthetic ignored unblock reason'
  );
  if coalesce((v_res->>'ok')::boolean, false)
     and coalesce((v_res->>'changed')::boolean, false)
     and (v_res->>'blocked')::boolean is false
     and v_res->'block_reason' = 'null'::jsonb then
    raise notice 'PASS: set_contact_block unblock clears block_reason and returns changed true';
  else
    raise exception 'FAIL: set_contact_block unblock result wrong (%)', v_res;
  end if;

  select * into v_contact from public.contacts where id = '00000000-0000-4000-8000-000000000511';
  if v_contact.blocked is false and v_contact.block_reason is null then
    raise notice 'PASS: set_contact_block unblock persists blocked false and block_reason null';
  else
    raise exception 'FAIL: unblocked contact persistence wrong (%)', to_jsonb(v_contact);
  end if;

  select count(*)::int into v_count
    from public.audit_log a
   where a.action = 'contact_unblock'
     and a.entity_id = '00000000-0000-4000-8000-000000000511';
  if v_count = 1 then
    raise notice 'PASS: set_contact_block unblock audits contact_unblock once';
  else
    raise exception 'FAIL: contact_unblock audit count wrong (%)', v_count;
  end if;

  v_res := public.set_contact_block(
    '00000000-0000-4000-8000-000000000511'::uuid,
    '00000000-0000-4000-8000-000000000504'::uuid,
    false,
    null
  );
  if coalesce((v_res->>'changed')::boolean, true) = false then
    raise notice 'PASS: set_contact_block repeated unblock returns changed false';
  else
    raise exception 'FAIL: repeated unblock wrong (%)', v_res;
  end if;
  select count(*)::int into v_count
    from public.audit_log a
   where a.action = 'contact_unblock'
     and a.entity_id = '00000000-0000-4000-8000-000000000511';
  if v_count = 1 then
    raise notice 'PASS: set_contact_block repeated unblock writes no second audit row';
  else
    raise exception 'FAIL: repeated unblock audit count wrong (%)', v_count;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.set_contact_block(
      '00000000-0000-4000-8000-000000000511'::uuid,
      '00000000-0000-4000-8000-000000000502'::uuid,
      true,
      'Synthetic agent block attempt'
    );
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'forbidden_actor' then
    raise notice 'PASS: set_contact_block rejects agent actor with forbidden_actor';
  else
    raise exception 'FAIL: agent set_contact_block expected forbidden_actor (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.set_contact_block(
      '00000000-0000-4000-8000-000000000598'::uuid,
      '00000000-0000-4000-8000-000000000504'::uuid,
      true,
      'Synthetic missing contact reason'
    );
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'contact_not_found' then
    raise notice 'PASS: set_contact_block unknown contact raises contact_not_found';
  else
    raise exception 'FAIL: set_contact_block unknown contact expected contact_not_found (raised=%, err=%)', v_raised, v_err;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 5. add_contact_note: agent allowed, trimming, length error, missing
--    contact, PII-free audit and viewer rejection.
-- Expected output: PASS notices for trimmed note returned/created with
-- created_by actor, contact_note_added audit with body length only,
-- invalid_note on blank/2001-char body, contact_not_found, and viewer
-- forbidden_actor.
-- ----------------------------------------------------------------------------
do $$
declare
  v_res jsonb;
  v_note public.contact_notes%rowtype;
  v_count int;
  v_raised boolean;
  v_err text;
begin
  execute $q$insert into public.contacts (id, phone_e164, name)
    values ('00000000-0000-4000-8000-000000000512', '+919000000053', 'Synthetic Note Contact')$q$;

  v_res := public.add_contact_note(
    '00000000-0000-4000-8000-000000000512'::uuid,
    '00000000-0000-4000-8000-000000000502'::uuid,
    '  Synthetic note body  '
  );
  if coalesce((v_res->>'ok')::boolean, false)
     and v_res->'note'->>'contact_id' = '00000000-0000-4000-8000-000000000512'
     and v_res->'note'->>'body' = 'Synthetic note body'
     and v_res->'note'->>'created_by' = '00000000-0000-4000-8000-000000000502'
     and v_res->'note'->>'id' ~ '^[0-9]+$' then
    raise notice 'PASS: add_contact_note lets active agent add a trimmed note and returns note fields';
  else
    raise exception 'FAIL: add_contact_note result wrong (%)', v_res;
  end if;

  select * into v_note
    from public.contact_notes cn
   where cn.contact_id = '00000000-0000-4000-8000-000000000512'::uuid
   order by cn.id desc
   limit 1;
  if v_note.id is not null
     and v_note.body = 'Synthetic note body'
     and v_note.created_by = '00000000-0000-4000-8000-000000000502'::uuid then
    raise notice 'PASS: add_contact_note creates contact_notes row with trimmed body and created_by actor';
  else
    raise exception 'FAIL: contact_notes row wrong (%)', to_jsonb(v_note);
  end if;

  select count(*)::int into v_count
    from public.audit_log a
   where a.action = 'contact_note_added'
     and a.entity_id = '00000000-0000-4000-8000-000000000512'
     and (a.after->>'body_length')::int = length('Synthetic note body')
     and coalesce(a.after::text, '') not ilike '%Synthetic note body%'
     and coalesce(a.after::text, '') not ilike '%Synthetic%';
  if v_count = 1 then
    raise notice 'PASS: contact_note_added audit stores body length only and no note body text';
  else
    raise exception 'FAIL: contact_note_added audit wrong or leaked body (%)', v_count;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.add_contact_note(
      '00000000-0000-4000-8000-000000000512'::uuid,
      '00000000-0000-4000-8000-000000000502'::uuid,
      '   '
    );
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_note' then
    raise notice 'PASS: add_contact_note rejects blank body with invalid_note';
  else
    raise exception 'FAIL: blank note expected invalid_note (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.add_contact_note(
      '00000000-0000-4000-8000-000000000512'::uuid,
      '00000000-0000-4000-8000-000000000502'::uuid,
      repeat('n', 2001)
    );
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_note' then
    raise notice 'PASS: add_contact_note rejects body longer than 2000 chars with invalid_note';
  else
    raise exception 'FAIL: 2001-char note expected invalid_note (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.add_contact_note(
      '00000000-0000-4000-8000-000000000598'::uuid,
      '00000000-0000-4000-8000-000000000502'::uuid,
      'Synthetic orphan note body'
    );
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'contact_not_found' then
    raise notice 'PASS: add_contact_note unknown contact raises contact_not_found';
  else
    raise exception 'FAIL: orphan note expected contact_not_found (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.add_contact_note(
      '00000000-0000-4000-8000-000000000512'::uuid,
      '00000000-0000-4000-8000-000000000503'::uuid,
      'Synthetic viewer note body'
    );
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'forbidden_actor' then
    raise notice 'PASS: add_contact_note rejects viewer actor with forbidden_actor';
  else
    raise exception 'FAIL: viewer add_contact_note expected forbidden_actor (raised=%, err=%)', v_raised, v_err;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 6. override_lead_score: required reason, lock/unlock preserves score/band,
--    audit records action/reason/state, idempotence and role rejection.
-- Expected output: PASS notices for invalid_reason on blank reason,
-- invalid_action on unknown action, agent forbidden_actor, lock/unlock
-- toggling score_locked while preserving score/band, score_override audit
-- count and contents, and changed=false repeat with no extra audit row.
-- ----------------------------------------------------------------------------
do $$
declare
  v_res jsonb;
  v_contact public.contacts%rowtype;
  v_count int;
  v_raised boolean;
  v_err text;
begin
  execute $q$insert into public.contacts (id, phone_e164, name, score, band, score_locked)
    values ('00000000-0000-4000-8000-000000000513', '+919000000054', 'Synthetic Score Contact', 77, 'hot', false)$q$;

  v_raised := false;
  v_err := null;
  begin
    perform public.override_lead_score(
      '00000000-0000-4000-8000-000000000513'::uuid,
      '00000000-0000-4000-8000-000000000504'::uuid,
      'lock',
      '   '
    );
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_reason' then
    raise notice 'PASS: override_lead_score lock with blank reason raises invalid_reason';
  else
    raise exception 'FAIL: blank score lock reason expected invalid_reason (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.override_lead_score(
      '00000000-0000-4000-8000-000000000513'::uuid,
      '00000000-0000-4000-8000-000000000504'::uuid,
      'freeze',
      'Synthetic score action reason'
    );
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_action' then
    raise notice 'PASS: override_lead_score rejects unknown action with invalid_action';
  else
    raise exception 'FAIL: invalid score action expected invalid_action (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.override_lead_score(
      '00000000-0000-4000-8000-000000000513'::uuid,
      '00000000-0000-4000-8000-000000000502'::uuid,
      'lock',
      'Synthetic agent score lock attempt'
    );
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'forbidden_actor' then
    raise notice 'PASS: override_lead_score rejects agent actor with forbidden_actor';
  else
    raise exception 'FAIL: agent override_lead_score expected forbidden_actor (raised=%, err=%)', v_raised, v_err;
  end if;

  v_res := public.override_lead_score(
    '00000000-0000-4000-8000-000000000513'::uuid,
    '00000000-0000-4000-8000-000000000504'::uuid,
    'lock',
    '  Synthetic score lock reason  '
  );
  if coalesce((v_res->>'ok')::boolean, false)
     and coalesce((v_res->>'changed')::boolean, false)
     and (v_res->>'score_locked')::boolean is true
     and (v_res->>'score')::int = 77
     and v_res->>'band' = 'hot' then
    raise notice 'PASS: override_lead_score lock sets score_locked true and preserves score/band';
  else
    raise exception 'FAIL: override_lead_score lock result wrong (%)', v_res;
  end if;

  select * into v_contact from public.contacts where id = '00000000-0000-4000-8000-000000000513';
  if v_contact.score_locked is true and v_contact.score = 77 and v_contact.band::text = 'hot' then
    raise notice 'PASS: override_lead_score lock persists score_locked and unchanged score/band';
  else
    raise exception 'FAIL: score lock persistence wrong (%)', to_jsonb(v_contact);
  end if;

  select count(*)::int into v_count
    from public.audit_log a
   where a.action = 'score_override'
     and a.entity_id = '00000000-0000-4000-8000-000000000513'
     and coalesce((a.before->>'score_locked')::boolean, true) = false
     and coalesce((a.after->>'score_locked')::boolean, false) = true
     and a.after->>'action' = 'lock'
     and a.after->>'reason' = 'Synthetic score lock reason';
  if v_count = 1 then
    raise notice 'PASS: score_override audit records lock action, reason and before/after score_locked';
  else
    raise exception 'FAIL: score_override lock audit wrong (%)', v_count;
  end if;

  v_res := public.override_lead_score(
    '00000000-0000-4000-8000-000000000513'::uuid,
    '00000000-0000-4000-8000-000000000504'::uuid,
    'lock',
    'Synthetic repeat lock reason'
  );
  if coalesce((v_res->>'ok')::boolean, false)
     and coalesce((v_res->>'changed')::boolean, true) = false
     and (v_res->>'score_locked')::boolean is true then
    raise notice 'PASS: override_lead_score repeated lock returns changed false';
  else
    raise exception 'FAIL: repeated score lock wrong (%)', v_res;
  end if;

  select count(*)::int into v_count
    from public.audit_log a
   where a.action = 'score_override'
     and a.entity_id = '00000000-0000-4000-8000-000000000513';
  if v_count = 1 then
    raise notice 'PASS: score_override repeated lock writes no duplicate audit row';
  else
    raise exception 'FAIL: score_override audit count after repeat wrong (%)', v_count;
  end if;

  v_res := public.override_lead_score(
    '00000000-0000-4000-8000-000000000513'::uuid,
    '00000000-0000-4000-8000-000000000504'::uuid,
    'unlock',
    'Synthetic score unlock reason'
  );
  if coalesce((v_res->>'changed')::boolean, false)
     and (v_res->>'score_locked')::boolean is false
     and (v_res->>'score')::int = 77 then
    raise notice 'PASS: override_lead_score unlock sets score_locked false and preserves score';
  else
    raise exception 'FAIL: override_lead_score unlock result wrong (%)', v_res;
  end if;

  select count(*)::int into v_count
    from public.audit_log a
   where a.action = 'score_override'
     and a.entity_id = '00000000-0000-4000-8000-000000000513'
     and a.after->>'action' = 'unlock'
     and coalesce((a.after->>'score_locked')::boolean, true) = false;
  if v_count = 1 then
    raise notice 'PASS: score_override unlock audit records unlock action and score_locked false';
  else
    raise exception 'FAIL: score_override unlock audit wrong (%)', v_count;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 7. erase_contact: full DPDP fixture (contact, call, note, follow-up,
--    estimate-linked ticket with events, wallet topup/usage, raw webhook/tool
--    rows plus an unrelated keep set) and every erasure assertion.
-- Expected output: PASS notices for invalid_reason on blank reason, returned
-- counts and audio remote_not_stored, deleted contact/call/notes/follow-up,
-- anonymised ticket fields and ticket_events body/call_id null, wallet usage
-- row kept with call_id null and ledger sum unchanged, raw rows for the
-- erased interaction deleted while unrelated rows stay, contact_erase audit
-- reason/counts, and contact_not_found/forbidden_actor on repeats/roles.
-- ----------------------------------------------------------------------------
do $$
declare
  v_res jsonb;
  v_count int;
  v_ticket public.tickets%rowtype;
  v_wallet_before numeric;
  v_wallet_after numeric;
  v_raised boolean;
  v_err text;
begin
  execute $q$insert into public.contacts (id, phone_e164, name, email)
    values ('00000000-0000-4000-8000-000000000514', '+919000000055', 'Synthetic Erase Contact', 'erase@example.invalid')$q$;

  execute $q$insert into public.calls (id, interaction_id, direction, contact_id, phone_e164, audio_state, outcome, summary)
    values ('00000000-0000-4000-8000-000000000521', 'synthetic-phase5-erase-interaction-1', 'inbound', '00000000-0000-4000-8000-000000000514', '+919000000055', 'remote', 'info_given', 'Synthetic erase call summary')$q$;

  execute $q$insert into public.tickets (id, contact_id, source_call_id, type, priority, status, summary, details, resolution_note)
    values ('00000000-0000-4000-8000-000000000546', '00000000-0000-4000-8000-000000000514', '00000000-0000-4000-8000-000000000521', 'other', 'normal', 'open', 'Synthetic erase ticket summary', '{"note":"Synthetic erase detail"}'::jsonb, 'Synthetic erase resolution')$q$;

  execute $q$insert into public.ticket_events (ticket_id, kind, body, call_id, created_by)
    values ('00000000-0000-4000-8000-000000000546', 'created', 'Synthetic erase event body', '00000000-0000-4000-8000-000000000521', null)$q$;

  execute $q$insert into public.contact_notes (contact_id, body, created_by)
    values ('00000000-0000-4000-8000-000000000514', 'Synthetic erase note body', '00000000-0000-4000-8000-000000000501')$q$;

  execute $q$insert into public.followups (id, contact_id, kind, status, mode, phone_e164, requested_text, source_call_id)
    values ('00000000-0000-4000-8000-000000000550', '00000000-0000-4000-8000-000000000514', 'callback', 'scheduled', 'manual', '+919000000055', 'Synthetic erase callback', '00000000-0000-4000-8000-000000000521')$q$;

  execute $q$insert into public.wallet_entries (kind, amount, reference, note)
    values ('topup', 100.00, 'phase5-synthetic-topup', 'Synthetic erase topup')$q$;
  execute $q$insert into public.wallet_entries (kind, amount, reference, note, call_id)
    values ('usage', -12.50, 'phase5-erase-usage', 'Synthetic erase usage', '00000000-0000-4000-8000-000000000521')$q$;

  execute $q$insert into public.webhook_events (source, interaction_id, payload, state)
    values ('sarvam', 'synthetic-phase5-erase-interaction-1', '{"synthetic":true}'::jsonb, 'processed')$q$;
  execute $q$insert into public.webhook_events (source, interaction_id, payload, state)
    values ('sarvam', 'synthetic-phase5-keep-interaction-1', '{"synthetic":true}'::jsonb, 'processed')$q$;

  execute $q$insert into public.tool_requests (tool, interaction_id, request, response, args_normalised, args_digest, ok)
    values ('create_ticket', 'synthetic-phase5-erase-interaction-1', '{}'::jsonb, '{}'::jsonb, '{}'::jsonb, 'phase5-erase-digest-1', true)$q$;
  execute $q$insert into public.tool_requests (tool, interaction_id, request, response, args_normalised, args_digest, ok)
    values ('create_ticket', 'synthetic-phase5-keep-interaction-1', '{}'::jsonb, '{}'::jsonb, '{}'::jsonb, 'phase5-keep-digest-1', true)$q$;

  select coalesce(sum(amount), 0) into v_wallet_before from public.wallet_entries;

  v_raised := false;
  v_err := null;
  begin
    perform public.erase_contact(
      '00000000-0000-4000-8000-000000000514'::uuid,
      '00000000-0000-4000-8000-000000000504'::uuid,
      '   '
    );
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_reason' then
    raise notice 'PASS: erase_contact with blank reason raises invalid_reason';
  else
    raise exception 'FAIL: blank erase reason expected invalid_reason (raised=%, err=%)', v_raised, v_err;
  end if;

  v_res := public.erase_contact(
    '00000000-0000-4000-8000-000000000514'::uuid,
    '00000000-0000-4000-8000-000000000504'::uuid,
    '  Synthetic DPDP erase reason  '
  );

  if coalesce((v_res->>'ok')::boolean, false)
     and coalesce((v_res->>'erased')::boolean, false)
     and v_res->>'audio' = 'remote_not_stored'
     and v_res->'counts'->>'contact_deleted' = '1'
     and (v_res->'counts'->>'calls_deleted')::int >= 1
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

  select count(*)::int into v_count from public.contacts where id = '00000000-0000-4000-8000-000000000514';
  if v_count = 0 then
    raise notice 'PASS: erase_contact deletes the contact row';
  else
    raise exception 'FAIL: contact row still present (%)', v_count;
  end if;

  select count(*)::int into v_count
    from public.calls
   where id = '00000000-0000-4000-8000-000000000521'
      or interaction_id = 'synthetic-phase5-erase-interaction-1';
  if v_count = 0 then
    raise notice 'PASS: erase_contact deletes linked calls';
  else
    raise exception 'FAIL: erased call still present (%)', v_count;
  end if;

  select count(*)::int into v_count
    from public.contact_notes
   where contact_id = '00000000-0000-4000-8000-000000000514';
  if v_count = 0 then
    raise notice 'PASS: erase_contact deletes contact notes';
  else
    raise exception 'FAIL: erased contact notes still present (%)', v_count;
  end if;

  select count(*)::int into v_count
    from public.followups
   where id = '00000000-0000-4000-8000-000000000550';
  if v_count = 0 then
    raise notice 'PASS: erase_contact deletes follow-ups for the contact';
  else
    raise exception 'FAIL: erased follow-up still present (%)', v_count;
  end if;

  select * into v_ticket from public.tickets where id = '00000000-0000-4000-8000-000000000546';
  if v_ticket.id is not null
     and v_ticket.contact_id is null
     and v_ticket.source_call_id is null
     and v_ticket.summary = 'Contact erased'
     and v_ticket.details = '{}'::jsonb
     and v_ticket.resolution_note is null then
    raise notice 'PASS: erase_contact anonymises the linked ticket (contact/source null, summary Contact erased, details {}, resolution_note null)';
  else
    raise exception 'FAIL: anonymised ticket wrong (%)', to_jsonb(v_ticket);
  end if;

  select count(*)::int into v_count
    from public.ticket_events
   where ticket_id = '00000000-0000-4000-8000-000000000546';
  if v_count >= 1 then
    raise notice 'PASS: erase_contact keeps anonymised ticket_events rows';
  else
    raise exception 'FAIL: ticket_events rows missing after erase (%)', v_count;
  end if;

  select count(*)::int into v_count
    from public.ticket_events
   where ticket_id = '00000000-0000-4000-8000-000000000546'
     and (body is not null or call_id is not null);
  if v_count = 0 then
    raise notice 'PASS: erase_contact nulls ticket_events body and call_id';
  else
    raise exception 'FAIL: ticket_events body/call_id not cleared (%)', v_count;
  end if;

  select count(*)::int into v_count
    from public.wallet_entries
   where reference = 'phase5-erase-usage'
     and call_id is null
     and amount = -12.50;
  if v_count = 1 then
    raise notice 'PASS: erase_contact detaches wallet_entries.call_id without deleting the usage row';
  else
    raise exception 'FAIL: wallet usage row detach wrong (%)', v_count;
  end if;

  select coalesce(sum(amount), 0) into v_wallet_after from public.wallet_entries;
  if v_wallet_after = v_wallet_before then
    raise notice 'PASS: erase_contact preserves the wallet ledger sum';
  else
    raise exception 'FAIL: wallet sum changed (% -> %)', v_wallet_before, v_wallet_after;
  end if;

  select count(*)::int into v_count
    from public.webhook_events
   where interaction_id = 'synthetic-phase5-erase-interaction-1';
  if v_count = 0 then
    raise notice 'PASS: erase_contact deletes raw webhook_events rows for the erased interaction';
  else
    raise exception 'FAIL: erased webhook_events rows remain (%)', v_count;
  end if;

  select count(*)::int into v_count
    from public.webhook_events
   where interaction_id = 'synthetic-phase5-keep-interaction-1';
  if v_count = 1 then
    raise notice 'PASS: erase_contact keeps unrelated webhook_events rows';
  else
    raise exception 'FAIL: unrelated webhook_events row missing (%)', v_count;
  end if;

  select count(*)::int into v_count
    from public.tool_requests
   where interaction_id = 'synthetic-phase5-erase-interaction-1';
  if v_count = 0 then
    raise notice 'PASS: erase_contact deletes tool_requests rows for the erased interaction';
  else
    raise exception 'FAIL: erased tool_requests rows remain (%)', v_count;
  end if;

  select count(*)::int into v_count
    from public.tool_requests
   where interaction_id = 'synthetic-phase5-keep-interaction-1';
  if v_count = 1 then
    raise notice 'PASS: erase_contact keeps unrelated tool_requests rows';
  else
    raise exception 'FAIL: unrelated tool_requests row missing (%)', v_count;
  end if;

  select count(*)::int into v_count
    from public.audit_log a
   where a.action = 'contact_erase'
     and a.entity_id = '00000000-0000-4000-8000-000000000514'
     and a.after->>'reason' = 'Synthetic DPDP erase reason'
     and (a.after->'counts'->>'contact_deleted')::int = 1
     and (a.after->'counts'->>'calls_deleted')::int >= 1
     and (a.after->'counts'->>'notes_deleted')::int = 1
     and (a.after->'counts'->>'tickets_anonymised')::int = 1
     and (a.after->'counts'->>'followups_deleted')::int = 1
     and (a.after->'counts'->>'raw_events_deleted')::int = 1
     and (a.after->'counts'->>'tool_requests_deleted')::int = 1
     and (a.after->'counts'->>'wallet_rows_detached')::int = 1;
  if v_count = 1 then
    raise notice 'PASS: contact_erase audit records reason and counts';
  else
    raise exception 'FAIL: contact_erase audit wrong (%)', v_count;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.erase_contact(
      '00000000-0000-4000-8000-000000000514'::uuid,
      '00000000-0000-4000-8000-000000000501'::uuid,
      'Synthetic second erase reason'
    );
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'contact_not_found' then
    raise notice 'PASS: erase_contact second call raises contact_not_found';
  else
    raise exception 'FAIL: second erase expected contact_not_found (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.erase_contact(
      '00000000-0000-4000-8000-000000000514'::uuid,
      '00000000-0000-4000-8000-000000000502'::uuid,
      'Synthetic agent erase reason'
    );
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
    perform public.erase_contact(
      '00000000-0000-4000-8000-000000000514'::uuid,
      '00000000-0000-4000-8000-000000000503'::uuid,
      'Synthetic viewer erase reason'
    );
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'forbidden_actor' then
    raise notice 'PASS: erase_contact rejects viewer actor with forbidden_actor';
  else
    raise exception 'FAIL: viewer erase expected forbidden_actor (raised=%, err=%)', v_raised, v_err;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 8. review_call: outcome correction + derived transferred recompute/clear
--    (to/from transferred, CALL_TRANSFER end_reason), transfer_answered
--    guard/persistence, star/unstar, idempotence, audit, validation and roles.
-- Expected output: PASS notices for valid/invalid outcome, merged
-- human_override fields (value/previous/reason/by/at), derived transferred
-- update and transfer_answered clearing, call_not_transferred guard,
-- call_outcome_override/call_transfer_answered/call_star audit rows and
-- idempotent repeats, transfer_answered null invalid_payload, viewer/inactive
-- forbidden_actor, call_not_found, invalid_reason over 500 chars and
-- invalid_action.
-- ----------------------------------------------------------------------------
do $$
declare
  v_res jsonb;
  v_call public.calls%rowtype;
  v_count int;
  v_raised boolean;
  v_err text;
begin
  execute $q$insert into public.calls (id, interaction_id, direction, phone_e164, outcome, transferred, starred_for_archive, summary)
    values ('00000000-0000-4000-8000-000000000520', 'synthetic-phase5-review-call-1', 'inbound', '+919000000056', 'info_given', true, false, 'Synthetic review call summary')$q$;
  execute $q$insert into public.calls (id, interaction_id, direction, phone_e164, outcome, transferred, end_reason, starred_for_archive, summary)
    values ('00000000-0000-4000-8000-000000000522', 'synthetic-phase5-review-call-2', 'inbound', '+919000000057', 'transferred', true, 'CALL_TRANSFER', false, 'Synthetic transferred review call')$q$;
  execute $q$insert into public.calls (id, interaction_id, direction, phone_e164, outcome, transferred, starred_for_archive, summary)
    values ('00000000-0000-4000-8000-000000000523', 'synthetic-phase5-review-call-3', 'inbound', '+919000000058', 'info_given', false, false, 'Synthetic to-transferred review call')$q$;
  execute $q$insert into public.calls (id, interaction_id, direction, phone_e164, outcome, transferred, transfer_answered, starred_for_archive, summary)
    values ('00000000-0000-4000-8000-000000000524', 'synthetic-phase5-review-call-4', 'inbound', '+919000000059', 'transferred', true, true, false, 'Synthetic away-from-transferred review call')$q$;

  v_raised := false;
  v_err := null;
  begin
    perform public.review_call(
      '00000000-0000-4000-8000-000000000520'::uuid,
      '00000000-0000-4000-8000-000000000502'::uuid,
      'correct_outcome',
      'not_an_outcome',
      null,
      null
    );
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_outcome' then
    raise notice 'PASS: review_call rejects an outcome outside the call_outcome allowlist with invalid_outcome';
  else
    raise exception 'FAIL: invalid outcome expected invalid_outcome (raised=%, err=%)', v_raised, v_err;
  end if;

  v_res := public.review_call(
    '00000000-0000-4000-8000-000000000520'::uuid,
    '00000000-0000-4000-8000-000000000502'::uuid,
    'correct_outcome',
    '  callback_requested  ',
    null,
    'Synthetic outcome reason'
  );
  if coalesce((v_res->>'ok')::boolean, false)
     and coalesce((v_res->>'changed')::boolean, false)
     and v_res->'call'->>'outcome' = 'callback_requested'
     and (v_res->'call'->>'transferred')::boolean is false
     and jsonb_typeof(v_res->'call'->'transfer_answered') = 'null'
     and v_res->'call'->'human_override'->'outcome'->>'value' = 'callback_requested'
     and v_res->'call'->'human_override'->'outcome'->>'previous' = 'info_given'
     and v_res->'call'->'human_override'->'outcome'->>'reason' = 'Synthetic outcome reason'
     and v_res->'call'->'human_override'->'outcome'->>'by' = '00000000-0000-4000-8000-000000000502'
     and (v_res->'call'->'human_override'->'outcome'->>'at') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$' then
    raise notice 'PASS: review_call correct_outcome updates outcome and merges human_override value/previous/reason/by/at';
  else
    raise exception 'FAIL: review_call correct_outcome result wrong (%)', v_res;
  end if;

  select * into v_call from public.calls where id = '00000000-0000-4000-8000-000000000520';
  if v_call.outcome = 'callback_requested'
     and v_call.transferred is false
     and v_call.human_override->'outcome'->>'value' = 'callback_requested' then
    raise notice 'PASS: review_call persists corrected outcome and human_override on calls row';
  else
    raise exception 'FAIL: corrected call persistence wrong (%)', to_jsonb(v_call);
  end if;

  select count(*)::int into v_count
    from public.audit_log a
   where a.action = 'call_outcome_override'
     and a.entity_id = '00000000-0000-4000-8000-000000000520'
     and a.before->>'outcome' = 'info_given'
     and a.after->>'outcome' = 'callback_requested'
     and a.after->>'reason' = 'Synthetic outcome reason'
     and coalesce(a.before::text, '') not ilike '%+9190000000%'
     and coalesce(a.after::text, '') not ilike '%+9190000000%';
  if v_count = 1 then
    raise notice 'PASS: call_outcome_override audit records before/after/outcome reason without phone numbers';
  else
    raise exception 'FAIL: call_outcome_override audit wrong (%)', v_count;
  end if;

  v_res := public.review_call(
    '00000000-0000-4000-8000-000000000520'::uuid,
    '00000000-0000-4000-8000-000000000502'::uuid,
    'correct_outcome',
    'callback_requested',
    null,
    'Synthetic outcome reason'
  );
  if coalesce((v_res->>'ok')::boolean, false)
     and coalesce((v_res->>'changed')::boolean, true) = false then
    raise notice 'PASS: review_call repeated correct_outcome returns changed false';
  else
    raise exception 'FAIL: repeated outcome change wrong (%)', v_res;
  end if;
  select count(*)::int into v_count
    from public.audit_log a
   where a.action = 'call_outcome_override'
     and a.entity_id = '00000000-0000-4000-8000-000000000520';
  if v_count = 1 then
    raise notice 'PASS: review_call outcome repeat writes no second audit row';
  else
    raise exception 'FAIL: outcome override audit count wrong (%)', v_count;
  end if;

  -- Correcting away from transferred while end_reason says CALL_TRANSFER keeps
  -- the derived transferred flag true (522 starts outcome=transferred, end_reason=CALL_TRANSFER).
  v_res := public.review_call(
    '00000000-0000-4000-8000-000000000522'::uuid,
    '00000000-0000-4000-8000-000000000502'::uuid,
    'correct_outcome',
    'callback_requested',
    null,
    'Synthetic call transfer end reason outcome'
  );
  if coalesce((v_res->>'changed')::boolean, false)
     and v_res->'call'->>'outcome' = 'callback_requested'
     and (v_res->'call'->>'transferred')::boolean is true
     and v_res->'call'->'human_override'->'outcome'->>'value' = 'callback_requested'
     and v_res->'call'->'human_override'->'outcome'->>'previous' = 'transferred' then
    raise notice 'PASS: review_call correct_outcome with CALL_TRANSFER end_reason keeps transferred true';
  else
    raise exception 'FAIL: correct_outcome with CALL_TRANSFER end_reason wrong (%)', v_res;
  end if;
  select * into v_call from public.calls where id = '00000000-0000-4000-8000-000000000522';
  if v_call.outcome = 'callback_requested' and v_call.transferred is true then
    raise notice 'PASS: review_call persists transferred true when end_reason is CALL_TRANSFER';
  else
    raise exception 'FAIL: CALL_TRANSFER persistence wrong (%)', to_jsonb(v_call);
  end if;

  -- Correcting an outcome to transferred sets derived transferred=true.
  v_res := public.review_call(
    '00000000-0000-4000-8000-000000000523'::uuid,
    '00000000-0000-4000-8000-000000000502'::uuid,
    'correct_outcome',
    'transferred',
    null,
    'Synthetic to transferred reason'
  );
  if coalesce((v_res->>'changed')::boolean, false)
     and v_res->'call'->>'outcome' = 'transferred'
     and (v_res->'call'->>'transferred')::boolean is true
     and jsonb_typeof(v_res->'call'->'transfer_answered') = 'null' then
    raise notice 'PASS: review_call correct_outcome to transferred sets derived transferred true';
  else
    raise exception 'FAIL: correct_outcome to transferred wrong (%)', v_res;
  end if;
  select * into v_call from public.calls where id = '00000000-0000-4000-8000-000000000523';
  if v_call.outcome = 'transferred' and v_call.transferred is true then
    raise notice 'PASS: review_call persists transferred true after correcting outcome to transferred';
  else
    raise exception 'FAIL: to-transferred persistence wrong (%)', to_jsonb(v_call);
  end if;

  -- Correcting away from transferred without CALL_TRANSFER clears transferred
  -- and normalises transfer_answered back to null.
  v_res := public.review_call(
    '00000000-0000-4000-8000-000000000524'::uuid,
    '00000000-0000-4000-8000-000000000502'::uuid,
    'correct_outcome',
    'callback_requested',
    null,
    'Synthetic away reason'
  );
  if coalesce((v_res->>'changed')::boolean, false)
     and v_res->'call'->>'outcome' = 'callback_requested'
     and (v_res->'call'->>'transferred')::boolean is false
     and jsonb_typeof(v_res->'call'->'transfer_answered') = 'null' then
    raise notice 'PASS: review_call correct_outcome away from transferred clears transferred and transfer_answered';
  else
    raise exception 'FAIL: correct_outcome away from transferred wrong (%)', v_res;
  end if;
  select * into v_call from public.calls where id = '00000000-0000-4000-8000-000000000524';
  if v_call.outcome = 'callback_requested'
     and v_call.transferred is false
     and v_call.transfer_answered is null then
    raise notice 'PASS: review_call persists cleared transferred and transfer_answered on calls row';
  else
    raise exception 'FAIL: away-from-transferred persistence wrong (%)', to_jsonb(v_call);
  end if;

  -- Non-transferred calls cannot set transfer_answered.
  v_raised := false;
  v_err := null;
  begin
    perform public.review_call(
      '00000000-0000-4000-8000-000000000524'::uuid,
      '00000000-0000-4000-8000-000000000502'::uuid,
      'transfer_answered',
      null,
      true,
      null
    );
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'call_not_transferred' then
    raise notice 'PASS: review_call rejects transfer_answered on a non-transferred call with call_not_transferred';
  else
    raise exception 'FAIL: non-transferred transfer_answered expected call_not_transferred (raised=%, err=%)', v_raised, v_err;
  end if;

  v_res := public.review_call(
    '00000000-0000-4000-8000-000000000522'::uuid,
    '00000000-0000-4000-8000-000000000502'::uuid,
    'transfer_answered',
    null,
    true,
    'Synthetic transfer reason'
  );
  if coalesce((v_res->>'changed')::boolean, false)
     and (v_res->'call'->>'transfer_answered')::boolean is true
     and (v_res->'call'->'human_override'->'transfer_answered'->>'value')::boolean is true
     and jsonb_typeof(v_res->'call'->'human_override'->'transfer_answered'->'previous') = 'null'
     and v_res->'call'->'human_override'->'transfer_answered'->>'reason' = 'Synthetic transfer reason'
     and (v_res->'call'->'human_override' ? 'outcome') then
    raise notice 'PASS: review_call transfer_answered true updates call, merges human_override and keeps outcome override';
  else
    raise exception 'FAIL: transfer_answered true result wrong (%)', v_res;
  end if;

  v_res := public.review_call(
    '00000000-0000-4000-8000-000000000522'::uuid,
    '00000000-0000-4000-8000-000000000502'::uuid,
    'transfer_answered',
    null,
    true,
    'Synthetic transfer reason'
  );
  if coalesce((v_res->>'changed')::boolean, true) = false then
    raise notice 'PASS: review_call repeated transfer_answered true returns changed false';
  else
    raise exception 'FAIL: repeated transfer_answered true wrong (%)', v_res;
  end if;
  select count(*)::int into v_count
    from public.audit_log a
   where a.action = 'call_transfer_answered'
     and a.entity_id = '00000000-0000-4000-8000-000000000522';
  if v_count = 1 then
    raise notice 'PASS: call_transfer_answered audit written once';
  else
    raise exception 'FAIL: call_transfer_answered audit count wrong (%)', v_count;
  end if;

  v_res := public.review_call(
    '00000000-0000-4000-8000-000000000522'::uuid,
    '00000000-0000-4000-8000-000000000502'::uuid,
    'transfer_answered',
    null,
    false,
    'Synthetic transfer retry reason'
  );
  if coalesce((v_res->>'changed')::boolean, false)
     and (v_res->'call'->>'transfer_answered')::boolean is false
     and (v_res->'call'->'human_override'->'transfer_answered'->>'value')::boolean is false
     and (v_res->'call'->'human_override'->'transfer_answered'->>'previous')::boolean is true then
    raise notice 'PASS: review_call transfer_answered false overrides true and records previous value';
  else
    raise exception 'FAIL: transfer_answered false result wrong (%)', v_res;
  end if;
  select count(*)::int into v_count
    from public.audit_log a
   where a.action = 'call_transfer_answered'
     and a.entity_id = '00000000-0000-4000-8000-000000000522'
     and a.after->>'transfer_answered' = 'false'
     and a.after->>'reason' = 'Synthetic transfer retry reason';
  if v_count = 1 then
    raise notice 'PASS: call_transfer_answered audit records false override and reason';
  else
    raise exception 'FAIL: second call_transfer_answered audit wrong (%)', v_count;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.review_call(
      '00000000-0000-4000-8000-000000000522'::uuid,
      '00000000-0000-4000-8000-000000000502'::uuid,
      'transfer_answered',
      null,
      null,
      null
    );
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_payload' then
    raise notice 'PASS: review_call transfer_answered with null boolean raises invalid_payload';
  else
    raise exception 'FAIL: null transfer_answered expected invalid_payload (raised=%, err=%)', v_raised, v_err;
  end if;

  v_res := public.review_call(
    '00000000-0000-4000-8000-000000000520'::uuid,
    '00000000-0000-4000-8000-000000000502'::uuid,
    'star',
    null,
    null,
    null
  );
  if coalesce((v_res->>'changed')::boolean, false)
     and (v_res->'call'->>'starred_for_archive')::boolean is true then
    raise notice 'PASS: review_call star sets starred_for_archive true';
  else
    raise exception 'FAIL: review_call star result wrong (%)', v_res;
  end if;

  v_res := public.review_call(
    '00000000-0000-4000-8000-000000000520'::uuid,
    '00000000-0000-4000-8000-000000000502'::uuid,
    'unstar',
    null,
    null,
    null
  );
  if coalesce((v_res->>'changed')::boolean, false)
     and (v_res->'call'->>'starred_for_archive')::boolean is false then
    raise notice 'PASS: review_call unstar sets starred_for_archive false';
  else
    raise exception 'FAIL: review_call unstar result wrong (%)', v_res;
  end if;

  v_res := public.review_call(
    '00000000-0000-4000-8000-000000000520'::uuid,
    '00000000-0000-4000-8000-000000000502'::uuid,
    'unstar',
    null,
    null,
    null
  );
  if coalesce((v_res->>'ok')::boolean, false)
     and coalesce((v_res->>'changed')::boolean, true) = false then
    raise notice 'PASS: review_call repeated unstar returns changed false';
  else
    raise exception 'FAIL: repeated unstar wrong (%)', v_res;
  end if;

  select count(*)::int into v_count
    from public.audit_log a
   where a.action = 'call_star'
     and a.entity_id = '00000000-0000-4000-8000-000000000520'
     and a.before->>'starred_for_archive' = 'false'
     and a.after->>'starred_for_archive' = 'true';
  if v_count = 1 then
    raise notice 'PASS: call_star audit records star transition from false to true';
  else
    raise exception 'FAIL: call_star star audit wrong (%)', v_count;
  end if;
  select count(*)::int into v_count
    from public.audit_log a
   where a.action = 'call_star'
     and a.entity_id = '00000000-0000-4000-8000-000000000520';
  if v_count = 2 then
    raise notice 'PASS: call_star audit count stays 2 after idempotent unstar repeat';
  else
    raise exception 'FAIL: call_star audit count wrong (%)', v_count;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.review_call(
      '00000000-0000-4000-8000-000000000520'::uuid,
      '00000000-0000-4000-8000-000000000503'::uuid,
      'star',
      null,
      null,
      null
    );
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'forbidden_actor' then
    raise notice 'PASS: review_call rejects viewer actor with forbidden_actor';
  else
    raise exception 'FAIL: viewer review_call expected forbidden_actor (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.review_call(
      '00000000-0000-4000-8000-000000000520'::uuid,
      '00000000-0000-4000-8000-000000000505'::uuid,
      'star',
      null,
      null,
      null
    );
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'forbidden_actor' then
    raise notice 'PASS: review_call rejects inactive actor with forbidden_actor';
  else
    raise exception 'FAIL: inactive review_call expected forbidden_actor (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.review_call(
      '00000000-0000-4000-8000-000000000598'::uuid,
      '00000000-0000-4000-8000-000000000501'::uuid,
      'star',
      null,
      null,
      null
    );
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'call_not_found' then
    raise notice 'PASS: review_call unknown call raises call_not_found';
  else
    raise exception 'FAIL: unknown call expected call_not_found (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.review_call(
      '00000000-0000-4000-8000-000000000520'::uuid,
      '00000000-0000-4000-8000-000000000502'::uuid,
      'star',
      null,
      null,
      repeat('r', 501)
    );
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_reason' then
    raise notice 'PASS: review_call reason longer than 500 chars raises invalid_reason';
  else
    raise exception 'FAIL: overlong review reason expected invalid_reason (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.review_call(
      '00000000-0000-4000-8000-000000000520'::uuid,
      '00000000-0000-4000-8000-000000000502'::uuid,
      'delete',
      null,
      null,
      null
    );
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_action' then
    raise notice 'PASS: review_call unknown action raises invalid_action';
  else
    raise exception 'FAIL: invalid review action expected invalid_action (raised=%, err=%)', v_raised, v_err;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 9a. update_ticket fixtures + full chain, estimate closing, forward-skip
--     contract and non-estimate close.
-- Expected output: PASS notices for open -> in_progress -> waiting_customer
-- -> resolved -> closed with events, first_response_at/resolved_at, updated_at
-- advance and audit rows; estimate close rejected without outcome+note;
-- won/lost/no_response closes accepted; non-estimate close allowed; forward
-- skips open -> resolved and in_progress -> resolved accepted.
-- ----------------------------------------------------------------------------
do $$
declare
  v_admin uuid := '00000000-0000-4000-8000-000000000501'::uuid;
  v_res jsonb;
  v_ticket public.tickets%rowtype;
  v_count int;
  v_count2 int;
  v_events_before int;
  v_audit_before int;
  v_first_response timestamptz;
  v_resolved timestamptz;
  v_updated timestamptz;
  v_raised boolean;
  v_err text;
begin
  execute $q$insert into public.tickets (id, type, priority, status, summary, details, source, updated_at)
    values ('00000000-0000-4000-8000-000000000530', 'estimate_request', 'high', 'open', 'Synthetic estimate chain ticket', '{"customer_name":"Synthetic Caller"}'::jsonb, 'manual', timestamptz '2026-01-01T00:00:00Z')$q$;
  execute $q$insert into public.tickets (id, type, priority, status, summary, source, updated_at)
    values ('00000000-0000-4000-8000-000000000531', 'other', 'normal', 'open', 'Synthetic transition ticket', 'manual', timestamptz '2026-01-01T00:00:00Z')$q$;
  execute $q$insert into public.tickets (id, type, priority, status, summary, source, resolved_at, updated_at)
    values ('00000000-0000-4000-8000-000000000532', 'estimate_request', 'high', 'resolved', 'Synthetic estimate lost ticket', 'manual', timestamptz '2026-01-01T00:00:00Z', timestamptz '2026-01-01T00:00:00Z')$q$;
  execute $q$insert into public.tickets (id, type, priority, status, summary, source, resolved_at, updated_at)
    values ('00000000-0000-4000-8000-000000000533', 'estimate_request', 'high', 'resolved', 'Synthetic estimate no_response ticket', 'manual', timestamptz '2026-01-01T00:00:00Z', timestamptz '2026-01-01T00:00:00Z')$q$;
  execute $q$insert into public.tickets (id, type, priority, status, summary, source, resolved_at, updated_at)
    values ('00000000-0000-4000-8000-000000000534', 'complaint', 'high', 'resolved', 'Synthetic complaint resolved ticket', 'manual', timestamptz '2026-01-01T00:00:00Z', timestamptz '2026-01-01T00:00:00Z')$q$;
  execute $q$insert into public.tickets (id, type, priority, status, summary, source, assigned_to, updated_at)
    values ('00000000-0000-4000-8000-000000000535', 'other', 'normal', 'open', 'Synthetic agent assigned ticket', 'manual', '00000000-0000-4000-8000-000000000502', timestamptz '2026-01-01T00:00:00Z')$q$;
  execute $q$insert into public.tickets (id, type, priority, status, summary, source, assigned_to, updated_at)
    values ('00000000-0000-4000-8000-000000000536', 'other', 'normal', 'open', 'Synthetic other assigned ticket', 'manual', '00000000-0000-4000-8000-000000000504', timestamptz '2026-01-01T00:00:00Z')$q$;
  execute $q$insert into public.tickets (id, type, priority, status, summary, source, updated_at)
    values ('00000000-0000-4000-8000-000000000537', 'other', 'normal', 'open', 'Synthetic unassigned ticket', 'manual', timestamptz '2026-01-01T00:00:00Z')$q$;
  execute $q$insert into public.tickets (id, type, priority, status, summary, source, updated_at)
    values ('00000000-0000-4000-8000-000000000538', 'other', 'normal', 'open', 'Synthetic forward skip open resolved ticket', 'manual', timestamptz '2026-01-01T00:00:00Z')$q$;
  execute $q$insert into public.tickets (id, type, priority, status, summary, source, updated_at)
    values ('00000000-0000-4000-8000-000000000539', 'other', 'normal', 'in_progress', 'Synthetic forward skip in progress resolved ticket', 'manual', timestamptz '2026-01-01T00:00:00Z')$q$;
  execute $q$insert into public.tickets (id, type, priority, status, summary, source, updated_at)
    values ('00000000-0000-4000-8000-000000000529', 'complaint', 'normal', 'open', 'Synthetic open complaint guard ticket', 'manual', timestamptz '2026-01-01T00:00:00Z')$q$;

  -- outcome/resolution_note are only accepted when closing (or already closed)
  -- an estimate_request; reject them on open tickets and non-estimate closes.
  v_raised := false;
  v_err := null;
  begin
    perform public.update_ticket('00000000-0000-4000-8000-000000000530'::uuid, v_admin, jsonb_build_object('outcome', 'won'));
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_ticket_close' then
    raise notice 'PASS: update_ticket rejects outcome on an open estimate ticket with invalid_ticket_close';
  else
    raise exception 'FAIL: open estimate outcome expected invalid_ticket_close (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.update_ticket('00000000-0000-4000-8000-000000000530'::uuid, v_admin, jsonb_build_object('resolution_note', 'Synthetic premature estimate note'));
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_ticket_close' then
    raise notice 'PASS: update_ticket rejects resolution_note on an open estimate ticket with invalid_ticket_close';
  else
    raise exception 'FAIL: open estimate note expected invalid_ticket_close (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.update_ticket('00000000-0000-4000-8000-000000000529'::uuid, v_admin, jsonb_build_object('outcome', 'won'));
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_ticket_close' then
    raise notice 'PASS: update_ticket rejects outcome on an open complaint ticket with invalid_ticket_close';
  else
    raise exception 'FAIL: open complaint outcome expected invalid_ticket_close (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.update_ticket('00000000-0000-4000-8000-000000000529'::uuid, v_admin, jsonb_build_object('resolution_note', 'Synthetic premature complaint note'));
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_ticket_close' then
    raise notice 'PASS: update_ticket rejects resolution_note on an open complaint ticket with invalid_ticket_close';
  else
    raise exception 'FAIL: open complaint note expected invalid_ticket_close (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.update_ticket(
      '00000000-0000-4000-8000-000000000534'::uuid,
      v_admin,
      jsonb_build_object('status', 'closed', 'outcome', 'won', 'resolution_note', 'Synthetic illegal non-estimate close')
    );
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_ticket_close' then
    raise notice 'PASS: update_ticket rejects outcome/resolution_note on a non-estimate close with invalid_ticket_close';
  else
    raise exception 'FAIL: non-estimate close with outcome expected invalid_ticket_close (raised=%, err=%)', v_raised, v_err;
  end if;

  -- 530 open -> in_progress
  v_res := public.update_ticket('00000000-0000-4000-8000-000000000530'::uuid, v_admin, jsonb_build_object('status', 'in_progress'));
  if coalesce((v_res->>'ok')::boolean, false)
     and coalesce((v_res->>'changed')::boolean, false)
     and v_res->'ticket'->>'status' = 'in_progress'
     and jsonb_typeof(v_res->'ticket'->'first_response_at') <> 'null'
     and jsonb_typeof(v_res->'ticket'->'resolved_at') = 'null'
     and (v_res->'ticket'->>'number_label') ~ '^T-[0-9]{4,}$' then
    raise notice 'PASS: update_ticket open -> in_progress sets first_response_at, leaves resolved_at null and returns T-number label';
  else
    raise exception 'FAIL: open -> in_progress wrong (%)', v_res;
  end if;

  v_first_response := (v_res->'ticket'->>'first_response_at')::timestamptz;
  v_updated := (v_res->'ticket'->>'updated_at')::timestamptz;
  if v_updated > timestamptz '2026-01-01T00:00:00Z' then
    raise notice 'PASS: update_ticket advances updated_at past the seeded timestamp';
  else
    raise exception 'FAIL: updated_at did not advance (%)', v_updated;
  end if;

  select count(*)::int into v_count
    from public.ticket_events te
   where te.ticket_id = '00000000-0000-4000-8000-000000000530'::uuid
     and te.kind = 'status_change'
     and te.body = 'open -> in_progress'
     and te.created_by = v_admin;
  if v_count = 1 then
    raise notice 'PASS: update_ticket status change inserts a status_change event with old -> new body';
  else
    raise exception 'FAIL: open -> in_progress event wrong (%)', v_count;
  end if;

  select count(*)::int into v_count
    from public.audit_log a
   where a.action = 'ticket_update'
     and a.entity_id = '00000000-0000-4000-8000-000000000530';
  if v_count = 1 then
    raise notice 'PASS: update_ticket writes one ticket_update audit row per change';
  else
    raise exception 'FAIL: ticket_update audit count wrong (%)', v_count;
  end if;

  -- 530 in_progress -> waiting_customer
  v_res := public.update_ticket('00000000-0000-4000-8000-000000000530'::uuid, v_admin, jsonb_build_object('status', 'waiting_customer'));
  select * into v_ticket from public.tickets where id = '00000000-0000-4000-8000-000000000530';
  if coalesce((v_res->>'changed')::boolean, false)
     and v_ticket.status::text = 'waiting_customer'
     and v_ticket.first_response_at = v_first_response then
    raise notice 'PASS: update_ticket in_progress -> waiting_customer updates status and keeps first_response_at';
  else
    raise exception 'FAIL: in_progress -> waiting_customer wrong (%)', to_jsonb(v_ticket);
  end if;
  select count(*)::int into v_count
    from public.ticket_events te
   where te.ticket_id = '00000000-0000-4000-8000-000000000530'::uuid
     and te.kind = 'status_change'
     and te.body = 'in_progress -> waiting_customer';
  if v_count = 1 then
    raise notice 'PASS: update_ticket in_progress -> waiting_customer event recorded';
  else
    raise exception 'FAIL: in_progress -> waiting_customer event wrong (%)', v_count;
  end if;

  -- 530 waiting_customer -> resolved
  v_res := public.update_ticket('00000000-0000-4000-8000-000000000530'::uuid, v_admin, jsonb_build_object('status', 'resolved'));
  if coalesce((v_res->>'changed')::boolean, false)
     and v_res->'ticket'->>'status' = 'resolved'
     and jsonb_typeof(v_res->'ticket'->'resolved_at') <> 'null'
     and (v_res->'ticket'->>'first_response_at')::timestamptz = v_first_response then
    raise notice 'PASS: update_ticket waiting_customer -> resolved sets resolved_at and keeps first_response_at';
  else
    raise exception 'FAIL: waiting_customer -> resolved wrong (%)', v_res;
  end if;
  v_resolved := (v_res->'ticket'->>'resolved_at')::timestamptz;
  select count(*)::int into v_count
    from public.ticket_events te
   where te.ticket_id = '00000000-0000-4000-8000-000000000530'::uuid
     and te.kind = 'status_change'
     and te.body = 'waiting_customer -> resolved';
  if v_count = 1 then
    raise notice 'PASS: update_ticket waiting_customer -> resolved event recorded';
  else
    raise exception 'FAIL: waiting_customer -> resolved event wrong (%)', v_count;
  end if;

  -- Estimate close validation: requires outcome + resolution_note
  select count(*)::int into v_events_before from public.ticket_events where ticket_id = '00000000-0000-4000-8000-000000000530'::uuid;
  select count(*)::int into v_audit_before from public.audit_log where action = 'ticket_update' and entity_id = '00000000-0000-4000-8000-000000000530';

  v_raised := false;
  v_err := null;
  begin
    perform public.update_ticket('00000000-0000-4000-8000-000000000530'::uuid, v_admin, jsonb_build_object('status', 'closed'));
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_ticket_close' then
    raise notice 'PASS: estimate_request close without outcome/resolution_note raises invalid_ticket_close';
  else
    raise exception 'FAIL: estimate close no outcome expected invalid_ticket_close (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.update_ticket('00000000-0000-4000-8000-000000000530'::uuid, v_admin, jsonb_build_object('status', 'closed', 'outcome', 'won'));
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_ticket_close' then
    raise notice 'PASS: estimate_request close with outcome only raises invalid_ticket_close';
  else
    raise exception 'FAIL: estimate close no note expected invalid_ticket_close (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.update_ticket('00000000-0000-4000-8000-000000000530'::uuid, v_admin, jsonb_build_object('status', 'closed', 'resolution_note', 'Synthetic rejected close note'));
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_ticket_close' then
    raise notice 'PASS: estimate_request close with resolution_note only raises invalid_ticket_close';
  else
    raise exception 'FAIL: estimate close no outcome expected invalid_ticket_close (raised=%, err=%)', v_raised, v_err;
  end if;

  select count(*)::int into v_count from public.ticket_events where ticket_id = '00000000-0000-4000-8000-000000000530'::uuid;
  select count(*)::int into v_count2 from public.audit_log where action = 'ticket_update' and entity_id = '00000000-0000-4000-8000-000000000530';
  if v_count = v_events_before and v_count2 = v_audit_before then
    raise notice 'PASS: rejected estimate closes write no event or audit row';
  else
    raise exception 'FAIL: rejected estimate close wrote rows (events % -> %, audit % -> %)', v_events_before, v_count, v_audit_before, v_count2;
  end if;
  select * into v_ticket from public.tickets where id = '00000000-0000-4000-8000-000000000530';
  if v_ticket.status::text = 'resolved' then
    raise notice 'PASS: rejected estimate closes leave ticket status unchanged (resolved)';
  else
    raise exception 'FAIL: ticket status changed after rejected close (%)', v_ticket.status;
  end if;

  -- 530 resolved -> closed with outcome won + resolution_note
  v_res := public.update_ticket(
    '00000000-0000-4000-8000-000000000530'::uuid,
    v_admin,
    jsonb_build_object('status', 'closed', 'outcome', 'won', 'resolution_note', '  Synthetic won resolution  ')
  );
  if coalesce((v_res->>'changed')::boolean, false)
     and v_res->'ticket'->>'status' = 'closed'
     and v_res->'ticket'->>'outcome' = 'won'
     and v_res->'ticket'->>'resolution_note' = 'Synthetic won resolution'
     and (v_res->'ticket'->>'first_response_at')::timestamptz = v_first_response
     and (v_res->'ticket'->>'resolved_at')::timestamptz = v_resolved then
    raise notice 'PASS: estimate_request resolved -> closed with won + resolution_note succeeds and preserves response timestamps';
  else
    raise exception 'FAIL: estimate close won wrong (%)', v_res;
  end if;
  select * into v_ticket from public.tickets where id = '00000000-0000-4000-8000-000000000530';
  if v_ticket.status::text = 'closed' and v_ticket.outcome = 'won' and v_ticket.resolution_note = 'Synthetic won resolution' then
    raise notice 'PASS: closed estimate ticket persists closed status, won outcome and trimmed resolution note';
  else
    raise exception 'FAIL: closed estimate persistence wrong (%)', to_jsonb(v_ticket);
  end if;
  select count(*)::int into v_count
    from public.ticket_events te
   where te.ticket_id = '00000000-0000-4000-8000-000000000530'::uuid
     and te.kind = 'status_change'
     and te.body = 'resolved -> closed';
  if v_count = 1 then
    raise notice 'PASS: update_ticket resolved -> closed event recorded';
  else
    raise exception 'FAIL: resolved -> closed event wrong (%)', v_count;
  end if;
  select count(*)::int into v_count
    from public.audit_log a
   where a.action = 'ticket_update'
     and a.entity_id = '00000000-0000-4000-8000-000000000530'
     and a.after->>'status' = 'closed'
     and a.after->>'outcome' = 'won'
     and coalesce((a.after->>'resolution_note_present')::boolean, false) = true;
  if v_count = 1 then
    raise notice 'PASS: ticket_update audit records closed/won/resolution_note_present';
  else
    raise exception 'FAIL: ticket_update close audit wrong (%)', v_count;
  end if;

  -- 532 estimate close lost
  v_res := public.update_ticket(
    '00000000-0000-4000-8000-000000000532'::uuid,
    v_admin,
    jsonb_build_object('status', 'closed', 'outcome', 'lost', 'resolution_note', 'Synthetic lost note')
  );
  if coalesce((v_res->>'changed')::boolean, false)
     and v_res->'ticket'->>'status' = 'closed'
     and v_res->'ticket'->>'outcome' = 'lost'
     and v_res->'ticket'->>'resolution_note' = 'Synthetic lost note' then
    raise notice 'PASS: estimate_request close with lost outcome accepted';
  else
    raise exception 'FAIL: estimate lose close wrong (%)', v_res;
  end if;

  -- 533 estimate close no_response
  v_res := public.update_ticket(
    '00000000-0000-4000-8000-000000000533'::uuid,
    v_admin,
    jsonb_build_object('status', 'closed', 'outcome', 'no_response', 'resolution_note', 'Synthetic no response note')
  );
  if coalesce((v_res->>'changed')::boolean, false)
     and v_res->'ticket'->>'status' = 'closed'
     and v_res->'ticket'->>'outcome' = 'no_response'
     and v_res->'ticket'->>'resolution_note' = 'Synthetic no response note' then
    raise notice 'PASS: estimate_request close with no_response outcome accepted';
  else
    raise exception 'FAIL: estimate no_response close wrong (%)', v_res;
  end if;

  -- 534 non-estimate close without outcome
  v_res := public.update_ticket('00000000-0000-4000-8000-000000000534'::uuid, v_admin, jsonb_build_object('status', 'closed'));
  if coalesce((v_res->>'changed')::boolean, false)
     and v_res->'ticket'->>'status' = 'closed'
     and jsonb_typeof(v_res->'ticket'->'outcome') = 'null' then
    raise notice 'PASS: non-estimate ticket close without outcome is allowed';
  else
    raise exception 'FAIL: non-estimate close wrong (%)', v_res;
  end if;

  -- Forward-skip: open -> resolved
  v_res := public.update_ticket('00000000-0000-4000-8000-000000000538'::uuid, v_admin, jsonb_build_object('status', 'resolved'));
  if coalesce((v_res->>'changed')::boolean, false)
     and v_res->'ticket'->>'status' = 'resolved'
     and jsonb_typeof(v_res->'ticket'->'first_response_at') <> 'null'
     and jsonb_typeof(v_res->'ticket'->'resolved_at') <> 'null' then
    raise notice 'PASS: forward-skip transition open -> resolved accepted with first_response_at and resolved_at set';
  else
    raise exception 'FAIL: open -> resolved forward skip wrong (%)', v_res;
  end if;
  select count(*)::int into v_count
    from public.ticket_events te
   where te.ticket_id = '00000000-0000-4000-8000-000000000538'::uuid
     and te.kind = 'status_change'
     and te.body = 'open -> resolved';
  if v_count = 1 then
    raise notice 'PASS: forward-skip open -> resolved event recorded';
  else
    raise exception 'FAIL: open -> resolved event wrong (%)', v_count;
  end if;

  -- Forward-skip: in_progress -> resolved
  v_res := public.update_ticket('00000000-0000-4000-8000-000000000539'::uuid, v_admin, jsonb_build_object('status', 'resolved'));
  if coalesce((v_res->>'changed')::boolean, false)
     and v_res->'ticket'->>'status' = 'resolved'
     and jsonb_typeof(v_res->'ticket'->'resolved_at') <> 'null' then
    raise notice 'PASS: forward-skip transition in_progress -> resolved accepted without waiting_customer';
  else
    raise exception 'FAIL: in_progress -> resolved forward skip wrong (%)', v_res;
  end if;
  select count(*)::int into v_count
    from public.ticket_events te
   where te.ticket_id = '00000000-0000-4000-8000-000000000539'::uuid
     and te.kind = 'status_change'
     and te.body = 'in_progress -> resolved';
  if v_count = 1 then
    raise notice 'PASS: forward-skip in_progress -> resolved event recorded';
  else
    raise exception 'FAIL: in_progress -> resolved event wrong (%)', v_count;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 9b. update_ticket transition rejections, same-status idempotence, note-only
--     updates, validation errors, agent assignment rules, manager any-ticket
--     access and PII-free audit.
-- Expected output: PASS notices for open->open changed=false with no
-- event/audit, rejected backward/invalid transitions (open->closed,
-- in_progress->open, waiting_customer->in_progress, resolved->in_progress,
-- resolved->open, closed->open/in_progress/resolved) with
-- invalid_ticket_transition, valid remaining chain moves, validation errors
-- (invalid_payload/invalid_status/invalid_outcome/invalid_note/ticket_not_found),
-- note-only event + audit, agent allowed only on assigned ticket, viewer/
-- inactive forbidden_actor, manager allowed on unassigned ticket, and no
-- Synthetic/phone text in ticket_update audit rows.
-- ----------------------------------------------------------------------------
do $$
declare
  v_admin uuid := '00000000-0000-4000-8000-000000000501'::uuid;
  v_agent uuid := '00000000-0000-4000-8000-000000000502'::uuid;
  v_viewer uuid := '00000000-0000-4000-8000-000000000503'::uuid;
  v_manager uuid := '00000000-0000-4000-8000-000000000504'::uuid;
  v_inactive uuid := '00000000-0000-4000-8000-000000000505'::uuid;
  v_res jsonb;
  v_ticket public.tickets%rowtype;
  v_count int;
  v_count2 int;
  v_before_events int;
  v_before_audit int;
  v_raised boolean;
  v_err text;
begin
  -- Same-status repeat on open ticket 531: changed false, no event/audit.
  select count(*)::int into v_before_events from public.ticket_events where ticket_id = '00000000-0000-4000-8000-000000000531'::uuid;
  select count(*)::int into v_before_audit from public.audit_log where action = 'ticket_update' and entity_id = '00000000-0000-4000-8000-000000000531';
  v_res := public.update_ticket('00000000-0000-4000-8000-000000000531'::uuid, v_admin, jsonb_build_object('status', 'open'));
  select count(*)::int into v_count from public.ticket_events where ticket_id = '00000000-0000-4000-8000-000000000531'::uuid;
  select count(*)::int into v_count2 from public.audit_log where action = 'ticket_update' and entity_id = '00000000-0000-4000-8000-000000000531';
  if coalesce((v_res->>'changed')::boolean, true) = false
     and v_count = v_before_events
     and v_count2 = v_before_audit then
    raise notice 'PASS: update_ticket open -> open with no note returns changed false and writes no ticket_events or audit';
  else
    raise exception 'FAIL: same-status idempotent update wrong (%)', v_res;
  end if;

  -- open -> closed is rejected (no jump over the chain).
  v_raised := false;
  v_err := null;
  begin
    perform public.update_ticket('00000000-0000-4000-8000-000000000531'::uuid, v_admin, jsonb_build_object('status', 'closed'));
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_ticket_transition' then
    raise notice 'PASS: update_ticket rejects open -> closed with invalid_ticket_transition';
  else
    raise exception 'FAIL: open -> closed expected invalid_ticket_transition (raised=%, err=%)', v_raised, v_err;
  end if;

  -- Valid chain moves on 531: open -> in_progress -> waiting_customer -> resolved -> closed.
  v_res := public.update_ticket('00000000-0000-4000-8000-000000000531'::uuid, v_admin, jsonb_build_object('status', 'in_progress'));
  if coalesce((v_res->>'changed')::boolean, false) and v_res->'ticket'->>'status' = 'in_progress' then
    raise notice 'PASS: update_ticket open -> in_progress accepted';
  else
    raise exception 'FAIL: 531 open -> in_progress wrong (%)', v_res;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.update_ticket('00000000-0000-4000-8000-000000000531'::uuid, v_admin, jsonb_build_object('status', 'open'));
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_ticket_transition' then
    raise notice 'PASS: update_ticket rejects backward transition in_progress -> open with invalid_ticket_transition';
  else
    raise exception 'FAIL: in_progress -> open expected invalid_ticket_transition (raised=%, err=%)', v_raised, v_err;
  end if;

  v_res := public.update_ticket('00000000-0000-4000-8000-000000000531'::uuid, v_admin, jsonb_build_object('status', 'waiting_customer'));
  if coalesce((v_res->>'changed')::boolean, false) and v_res->'ticket'->>'status' = 'waiting_customer' then
    raise notice 'PASS: update_ticket in_progress -> waiting_customer accepted';
  else
    raise exception 'FAIL: 531 in_progress -> waiting_customer wrong (%)', v_res;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.update_ticket('00000000-0000-4000-8000-000000000531'::uuid, v_admin, jsonb_build_object('status', 'in_progress'));
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_ticket_transition' then
    raise notice 'PASS: update_ticket rejects backward transition waiting_customer -> in_progress with invalid_ticket_transition';
  else
    raise exception 'FAIL: waiting_customer -> in_progress expected invalid_ticket_transition (raised=%, err=%)', v_raised, v_err;
  end if;

  v_res := public.update_ticket('00000000-0000-4000-8000-000000000531'::uuid, v_admin, jsonb_build_object('status', 'resolved'));
  if coalesce((v_res->>'changed')::boolean, false)
     and v_res->'ticket'->>'status' = 'resolved'
     and jsonb_typeof(v_res->'ticket'->'resolved_at') <> 'null' then
    raise notice 'PASS: update_ticket waiting_customer -> resolved accepted with resolved_at';
  else
    raise exception 'FAIL: 531 waiting_customer -> resolved wrong (%)', v_res;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.update_ticket('00000000-0000-4000-8000-000000000531'::uuid, v_admin, jsonb_build_object('status', 'in_progress'));
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_ticket_transition' then
    raise notice 'PASS: update_ticket rejects backward transition resolved -> in_progress with invalid_ticket_transition';
  else
    raise exception 'FAIL: resolved -> in_progress expected invalid_ticket_transition (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.update_ticket('00000000-0000-4000-8000-000000000531'::uuid, v_admin, jsonb_build_object('status', 'open'));
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_ticket_transition' then
    raise notice 'PASS: update_ticket rejects backward transition resolved -> open with invalid_ticket_transition';
  else
    raise exception 'FAIL: resolved -> open expected invalid_ticket_transition (raised=%, err=%)', v_raised, v_err;
  end if;

  v_res := public.update_ticket('00000000-0000-4000-8000-000000000531'::uuid, v_admin, jsonb_build_object('status', 'closed'));
  if coalesce((v_res->>'changed')::boolean, false) and v_res->'ticket'->>'status' = 'closed' then
    raise notice 'PASS: update_ticket resolved -> closed accepted for non-estimate ticket';
  else
    raise exception 'FAIL: 531 resolved -> closed wrong (%)', v_res;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.update_ticket('00000000-0000-4000-8000-000000000531'::uuid, v_admin, jsonb_build_object('status', 'open'));
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_ticket_transition' then
    raise notice 'PASS: update_ticket rejects closed -> open with invalid_ticket_transition';
  else
    raise exception 'FAIL: closed -> open expected invalid_ticket_transition (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.update_ticket('00000000-0000-4000-8000-000000000531'::uuid, v_admin, jsonb_build_object('status', 'in_progress'));
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_ticket_transition' then
    raise notice 'PASS: update_ticket rejects closed -> in_progress with invalid_ticket_transition';
  else
    raise exception 'FAIL: closed -> in_progress expected invalid_ticket_transition (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.update_ticket('00000000-0000-4000-8000-000000000531'::uuid, v_admin, jsonb_build_object('status', 'resolved'));
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_ticket_transition' then
    raise notice 'PASS: update_ticket rejects closed -> resolved with invalid_ticket_transition';
  else
    raise exception 'FAIL: closed -> resolved expected invalid_ticket_transition (raised=%, err=%)', v_raised, v_err;
  end if;

  select count(*)::int into v_count
    from public.ticket_events te
   where te.ticket_id = '00000000-0000-4000-8000-000000000531'::uuid
     and te.kind = 'status_change';
  if v_count = 4 then
    raise notice 'PASS: rejected transitions added no ticket_events rows (still four accepted status changes)';
  else
    raise exception 'FAIL: 531 status_change event count wrong (%)', v_count;
  end if;

  -- Validation errors (on closed 531; validation runs before any update).
  v_raised := false;
  v_err := null;
  begin
    perform public.update_ticket('00000000-0000-4000-8000-000000000531'::uuid, v_admin, jsonb_build_object('assigned_to', '00000000-0000-4000-8000-000000000502'));
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_payload' then
    raise notice 'PASS: update_ticket rejects unknown patch key assigned_to with invalid_payload';
  else
    raise exception 'FAIL: assigned_to key expected invalid_payload (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.update_ticket('00000000-0000-4000-8000-000000000531'::uuid, v_admin, jsonb_build_object('priority', 'urgent'));
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_payload' then
    raise notice 'PASS: update_ticket rejects unknown patch key priority with invalid_payload';
  else
    raise exception 'FAIL: priority key expected invalid_payload (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.update_ticket('00000000-0000-4000-8000-000000000531'::uuid, v_admin, jsonb_build_object('status', 'archived'));
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_status' then
    raise notice 'PASS: update_ticket rejects unknown status with invalid_status';
  else
    raise exception 'FAIL: unknown status expected invalid_status (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.update_ticket('00000000-0000-4000-8000-000000000531'::uuid, v_admin, jsonb_build_object('outcome', 'maybe'));
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_outcome' then
    raise notice 'PASS: update_ticket rejects invalid outcome with invalid_outcome';
  else
    raise exception 'FAIL: invalid ticket outcome expected invalid_outcome (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.update_ticket('00000000-0000-4000-8000-000000000531'::uuid, v_admin, jsonb_build_object('note', '   '));
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_note' then
    raise notice 'PASS: update_ticket rejects blank note with invalid_note';
  else
    raise exception 'FAIL: blank ticket note expected invalid_note (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.update_ticket('00000000-0000-4000-8000-000000000531'::uuid, v_admin, jsonb_build_object('note', repeat('n', 2001)));
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_note' then
    raise notice 'PASS: update_ticket rejects note longer than 2000 chars with invalid_note';
  else
    raise exception 'FAIL: 2001-char ticket note expected invalid_note (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.update_ticket('00000000-0000-4000-8000-000000000531'::uuid, v_admin, jsonb_build_object('resolution_note', repeat('n', 2001)));
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'invalid_payload' then
    raise notice 'PASS: update_ticket rejects resolution_note longer than 2000 chars with invalid_payload';
  else
    raise exception 'FAIL: overlong resolution_note expected invalid_payload (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.update_ticket('00000000-0000-4000-8000-000000000598'::uuid, v_admin, jsonb_build_object('note', 'Synthetic missing ticket note'));
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'ticket_not_found' then
    raise notice 'PASS: update_ticket unknown ticket raises ticket_not_found';
  else
    raise exception 'FAIL: unknown ticket expected ticket_not_found (raised=%, err=%)', v_raised, v_err;
  end if;

  -- Note-only update on 538 (resolved): adds a note event and audit row.
  v_res := public.update_ticket('00000000-0000-4000-8000-000000000538'::uuid, v_admin, jsonb_build_object('note', '  Synthetic ticket note  '));
  if coalesce((v_res->>'changed')::boolean, false)
     and v_res->'ticket'->>'status' = 'resolved' then
    raise notice 'PASS: note-only update_ticket returns changed true without changing status';
  else
    raise exception 'FAIL: note-only ticket update wrong (%)', v_res;
  end if;
  select count(*)::int into v_count
    from public.ticket_events te
   where te.ticket_id = '00000000-0000-4000-8000-000000000538'::uuid
     and te.kind = 'note'
     and te.body = 'Synthetic ticket note'
     and te.created_by = v_admin;
  if v_count = 1 then
    raise notice 'PASS: note-only update_ticket inserts a note event with trimmed body and actor';
  else
    raise exception 'FAIL: note-only ticket event wrong (%)', v_count;
  end if;
  select count(*)::int into v_count
    from public.audit_log a
   where a.action = 'ticket_update'
     and a.entity_id = '00000000-0000-4000-8000-000000000538'
     and coalesce((a.after->>'note_added')::boolean, false) = true
     and coalesce(a.before::text, '') not ilike '%Synthetic%'
     and coalesce(a.after::text, '') not ilike '%Synthetic%';
  if v_count = 1 then
    raise notice 'PASS: note-only ticket_update audit sets note_added true without note body text';
  else
    raise exception 'FAIL: note-only ticket audit wrong (%)', v_count;
  end if;

  -- Agent assigned-to-self allowed on 535.
  v_res := public.update_ticket('00000000-0000-4000-8000-000000000535'::uuid, v_agent, jsonb_build_object('status', 'in_progress'));
  select * into v_ticket from public.tickets where id = '00000000-0000-4000-8000-000000000535';
  if coalesce((v_res->>'changed')::boolean, false)
     and v_ticket.status::text = 'in_progress'
     and v_ticket.assigned_to = v_agent then
    raise notice 'PASS: agent can update a ticket assigned to themselves';
  else
    raise exception 'FAIL: assigned agent update wrong (%)', to_jsonb(v_ticket);
  end if;
  select count(*)::int into v_count
    from public.ticket_events te
   where te.ticket_id = '00000000-0000-4000-8000-000000000535'::uuid
     and te.kind = 'status_change'
     and te.body = 'open -> in_progress'
     and te.created_by = v_agent;
  if v_count = 1 then
    raise notice 'PASS: agent ticket update event records agent as created_by';
  else
    raise exception 'FAIL: agent ticket event wrong (%)', v_count;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.update_ticket('00000000-0000-4000-8000-000000000537'::uuid, v_agent, jsonb_build_object('status', 'in_progress'));
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'forbidden_actor' then
    raise notice 'PASS: agent cannot update an unassigned ticket (forbidden_actor)';
  else
    raise exception 'FAIL: agent unassigned ticket expected forbidden_actor (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.update_ticket('00000000-0000-4000-8000-000000000536'::uuid, v_agent, jsonb_build_object('status', 'in_progress'));
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'forbidden_actor' then
    raise notice 'PASS: agent cannot update a ticket assigned to another user (forbidden_actor)';
  else
    raise exception 'FAIL: agent other-assigned ticket expected forbidden_actor (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.update_ticket('00000000-0000-4000-8000-000000000535'::uuid, v_viewer, jsonb_build_object('status', 'waiting_customer'));
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'forbidden_actor' then
    raise notice 'PASS: viewer cannot update tickets (forbidden_actor)';
  else
    raise exception 'FAIL: viewer ticket update expected forbidden_actor (raised=%, err=%)', v_raised, v_err;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.update_ticket('00000000-0000-4000-8000-000000000535'::uuid, v_inactive, jsonb_build_object('status', 'waiting_customer'));
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'forbidden_actor' then
    raise notice 'PASS: inactive actor cannot update tickets (forbidden_actor)';
  else
    raise exception 'FAIL: inactive ticket update expected forbidden_actor (raised=%, err=%)', v_raised, v_err;
  end if;

  v_res := public.update_ticket('00000000-0000-4000-8000-000000000537'::uuid, v_manager, jsonb_build_object('status', 'in_progress'));
  if coalesce((v_res->>'changed')::boolean, false)
     and v_res->'ticket'->>'status' = 'in_progress' then
    raise notice 'PASS: manager can update any ticket including unassigned';
  else
    raise exception 'FAIL: manager unassigned ticket update wrong (%)', v_res;
  end if;

  -- PII-free ticket audit check.
  select count(*)::int into v_count
    from public.audit_log a
   where a.action = 'ticket_update';
  select count(*)::int into v_count2
    from public.audit_log a
   where a.action = 'ticket_update'
     and (
       coalesce(a.before::text, '') ilike '%Synthetic%'
       or coalesce(a.after::text, '') ilike '%Synthetic%'
       or coalesce(a.before::text, '') ilike '%+9190000000%'
       or coalesce(a.after::text, '') ilike '%+9190000000%'
     );
  if v_count >= 12 and v_count2 = 0 then
    raise notice 'PASS: ticket_update audit rows contain no summary/details/note body or phone text';
  else
    raise exception 'FAIL: ticket_update audit PII check wrong (total=%, leaks=%)', v_count, v_count2;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 10. Deactivated-assignee trigger: active=false on an assigned agent returns
--     every non-closed ticket (open, in_progress, waiting_customer, resolved)
--     to the unassigned queue with an assignee_deactivated event and an unsent
--     manager notification row; the closed ticket stays assigned; repeated
--     active=false writes no duplicates; no notification is marked sent;
--     the deactivated profile loses actor access immediately.
-- Expected output: PASS notices for fixtures, returned tickets with advanced
-- updated_at, closed ticket unchanged, one event + one notification per
-- returned ticket with T-number body, no duplicates on repeat,
-- no sent=true rows, and forbidden_actor for the deactivated actor.
-- ----------------------------------------------------------------------------
do $$
declare
  v_ticket record;
  v_count int;
  v_count2 int;
  v_label text;
  v_events_total int;
  v_notices_total int;
  v_raised boolean;
  v_err text;
begin
  execute $q$insert into public.tickets (id, type, priority, status, summary, source, assigned_to, updated_at)
    values ('00000000-0000-4000-8000-000000000540', 'other', 'normal', 'open', 'Synthetic deact open ticket', 'manual', '00000000-0000-4000-8000-000000000506', timestamptz '2026-01-01T00:00:00Z')$q$;
  execute $q$insert into public.tickets (id, type, priority, status, summary, source, assigned_to, updated_at)
    values ('00000000-0000-4000-8000-000000000541', 'other', 'normal', 'in_progress', 'Synthetic deact in_progress ticket', 'manual', '00000000-0000-4000-8000-000000000506', timestamptz '2026-01-01T00:00:00Z')$q$;
  execute $q$insert into public.tickets (id, type, priority, status, summary, source, assigned_to, updated_at)
    values ('00000000-0000-4000-8000-000000000542', 'other', 'normal', 'waiting_customer', 'Synthetic deact waiting_customer ticket', 'manual', '00000000-0000-4000-8000-000000000506', timestamptz '2026-01-01T00:00:00Z')$q$;
  execute $q$insert into public.tickets (id, type, priority, status, summary, source, assigned_to, resolved_at, updated_at)
    values ('00000000-0000-4000-8000-000000000543', 'other', 'normal', 'resolved', 'Synthetic deact resolved ticket', 'manual', '00000000-0000-4000-8000-000000000506', timestamptz '2026-01-01T00:00:00Z', timestamptz '2026-01-01T00:00:00Z')$q$;
  execute $q$insert into public.tickets (id, type, priority, status, summary, source, assigned_to, resolved_at, updated_at)
    values ('00000000-0000-4000-8000-000000000544', 'other', 'normal', 'closed', 'Synthetic deact closed ticket', 'manual', '00000000-0000-4000-8000-000000000506', timestamptz '2026-01-01T00:00:00Z', timestamptz '2026-01-01T00:00:00Z')$q$;

  select count(*)::int into v_count
    from public.tickets t
   where t.assigned_to = '00000000-0000-4000-8000-000000000506'::uuid
     and t.status <> 'closed';
  if v_count = 4 then
    raise notice 'PASS: deactivation fixtures created (four non-closed tickets + one closed ticket assigned to agent)';
  else
    raise exception 'FAIL: deactivation fixture count wrong (%)', v_count;
  end if;

  -- The SQL Editor owner (postgres) bypasses the profiles privileged-column
  -- guard; PostgREST API deactivation runs as an authenticated manager/service
  -- role. Either path fires this AFTER UPDATE OF active trigger.
  execute $q$update public.profiles set active = false where id = '00000000-0000-4000-8000-000000000506'$q$;

  select count(*)::int into v_count
    from public.tickets t
   where t.id in (
       '00000000-0000-4000-8000-000000000540'::uuid,
       '00000000-0000-4000-8000-000000000541'::uuid,
       '00000000-0000-4000-8000-000000000542'::uuid,
       '00000000-0000-4000-8000-000000000543'::uuid
     )
     and t.assigned_to is null
     and t.updated_at > timestamptz '2026-01-01T00:00:00Z';
  if v_count = 4 then
    raise notice 'PASS: deactivation trigger returns open/in_progress/waiting_customer/resolved tickets to unassigned with updated_at advanced';
  else
    raise exception 'FAIL: non-closed tickets not returned correctly (%)', v_count;
  end if;

  select count(*)::int into v_count
    from public.tickets t
   where t.id = '00000000-0000-4000-8000-000000000544'::uuid
     and t.assigned_to = '00000000-0000-4000-8000-000000000506'::uuid
     and t.updated_at = timestamptz '2026-01-01T00:00:00Z';
  if v_count = 1 then
    raise notice 'PASS: deactivation trigger leaves the closed ticket assigned and unchanged';
  else
    raise exception 'FAIL: closed ticket was modified by deactivation trigger (%)', v_count;
  end if;

  for v_ticket in
    select t.id, t.number
      from public.tickets t
     where t.id in (
         '00000000-0000-4000-8000-000000000540'::uuid,
         '00000000-0000-4000-8000-000000000541'::uuid,
         '00000000-0000-4000-8000-000000000542'::uuid,
         '00000000-0000-4000-8000-000000000543'::uuid
       )
     order by t.number
  loop
    v_label := 'T-' || lpad(v_ticket.number::text, 4, '0');
    select count(*)::int into v_count
      from public.ticket_events te
     where te.ticket_id = v_ticket.id
       and te.kind = 'assignee_deactivated'
       and te.body = 'Returned to the unassigned queue after assignee deactivation'
       and te.call_id is null
       and te.created_by is null;
    if v_count <> 1 then
      raise exception 'FAIL: deactivation ticket_event wrong for % (%)', v_label, v_count;
    end if;
    select count(*)::int into v_count
      from public.notifications n
     where n.kind = 'assignee_deactivated'
       and n.ref_id = v_ticket.id::text
       and n.sent is false
       and n.body = 'Ticket ' || v_label || ' returned to the unassigned queue (assignee deactivated)';
    if v_count <> 1 then
      raise exception 'FAIL: deactivation notification wrong for % (%)', v_label, v_count;
    end if;
  end loop;
  raise notice 'PASS: each returned ticket has one assignee_deactivated event and one unsent manager notification with T-number body';

  select count(*)::int into v_count
    from public.ticket_events te
   where te.ticket_id = '00000000-0000-4000-8000-000000000544'::uuid
     and te.kind = 'assignee_deactivated';
  select count(*)::int into v_count2
    from public.notifications n
   where n.kind = 'assignee_deactivated'
     and n.ref_id = '00000000-0000-4000-8000-000000000544';
  if v_count = 0 and v_count2 = 0 then
    raise notice 'PASS: closed ticket has no assignee_deactivated event or notification';
  else
    raise exception 'FAIL: closed ticket got deactivation rows (events=%, notifications=%)', v_count, v_count2;
  end if;

  select count(*)::int into v_events_total from public.ticket_events where kind = 'assignee_deactivated';
  select count(*)::int into v_notices_total from public.notifications where kind = 'assignee_deactivated';
  if v_events_total = 4 and v_notices_total = 4 then
    raise notice 'PASS: deactivation trigger created exactly four events and four notifications';
  else
    raise exception 'FAIL: deactivation totals wrong (events=%, notifications=%)', v_events_total, v_notices_total;
  end if;

  select count(*)::int into v_count
    from public.notifications n
   where n.kind = 'assignee_deactivated'
     and n.sent is true;
  if v_count = 0 then
    raise notice 'PASS: no assignee_deactivated notification is marked sent (delivery belongs to Phase 8)';
  else
    raise exception 'FAIL: notification marked sent unexpectedly (%)', v_count;
  end if;

  execute $q$update public.profiles set active = false where id = '00000000-0000-4000-8000-000000000506'$q$;
  select count(*)::int into v_count from public.ticket_events where kind = 'assignee_deactivated';
  select count(*)::int into v_count2 from public.notifications where kind = 'assignee_deactivated';
  if v_count = v_events_total and v_count2 = v_notices_total then
    raise notice 'PASS: repeated active=false update does not duplicate deactivation events or notifications';
  else
    raise exception 'FAIL: repeated deactivation duplicated rows (events=%, notifications=%)', v_count, v_count2;
  end if;

  v_raised := false;
  v_err := null;
  begin
    perform public.require_dashboard_actor('00000000-0000-4000-8000-000000000506'::uuid, array['agent']);
  exception when others then
    v_raised := true;
    v_err := sqlerrm;
  end;
  if v_raised and v_err = 'forbidden_actor' then
    raise notice 'PASS: deactivated profile loses dashboard actor access immediately (forbidden_actor)';
  else
    raise exception 'FAIL: deactivated actor expected forbidden_actor (raised=%, err=%)', v_raised, v_err;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 11. Rollback. The single transaction is discarded here so no synthetic auth
--     users, profiles, contacts, calls, tickets, wallet rows, raw rows or
--     audit rows remain after this script finishes.
-- ----------------------------------------------------------------------------
rollback;

-- ============================================================================
-- Phase 4 verification snippets - migration 012 scope
--
-- NOT A MIGRATION. Run this file manually in Supabase Dashboard -> SQL Editor
-- AFTER pasting 012_live_call.sql. Never add it to the migration paste order.
--
-- Everything runs inside one BEGIN ... ROLLBACK transaction; the final
-- ROLLBACK discards the transaction so the run leaves no synthetic rows
-- behind. All fixture values are synthetic (fake phones +9190000000xx,
-- synthetic names/summaries/ids, args digests phase4-digest-*). Every
-- insert/update/assertion runs inside DO blocks (dynamic EXECUTE for writes
-- and quoted selects, SELECT/assignments into locals inside DO blocks) so the
-- file contains no bare DDL/DML lines and stays rollback-only.
--
-- Expected output: PASS notices for every proof and a final rollback with no
-- rows left behind.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Function security/grants, view definition/grants, indexes, unchanged
--    service-role-only writes and seed defaults (checked BEFORE synthetic
--    inserts).
-- Expected output: PASS notices for apply_ticket_tool and
-- caller_context_bundle SECURITY DEFINER + pinned search_path + service_role
-- only execute, v_review_block_suggestions security_invoker + SELECT only to
-- authenticated (anon denied), indexes calls_phone_day_idx and
-- tickets_contact_open_idx, existing tool_requests_idempotency_key,
-- service-role-only tool_requests/calls grants, and launch defaults
-- (start_hook_mode off, ticket_tool_mode on, empty hours/holidays/staff/
-- rates).
-- ----------------------------------------------------------------------------
do $$
declare
  v_count int;
begin
  select count(*)::int into v_count
    from public.settings
   where id = 1
     and start_hook_mode = 'off'
     and ticket_tool_mode = 'on'
     and transfer_enabled = false;
  if v_count = 1 then
    raise notice 'PASS: settings defaults start_hook_mode off, ticket_tool_mode on, transfer_enabled false';
  else
    raise exception 'FAIL: settings launch defaults wrong (%)', v_count;
  end if;

  select count(*)::int into v_count from public.settings;
  if v_count = 1 then
    raise notice 'PASS: settings has exactly one row';
  else
    raise exception 'FAIL: settings row count wrong (%)', v_count;
  end if;

  select count(*)::int into v_count from public.business_hours;
  if v_count = 0 then
    raise notice 'PASS: business_hours empty at launch';
  else
    raise exception 'FAIL: business_hours not empty at launch (%)', v_count;
  end if;

  select count(*)::int into v_count from public.holidays;
  if v_count = 0 then
    raise notice 'PASS: holidays empty at launch';
  else
    raise exception 'FAIL: holidays not empty at launch (%)', v_count;
  end if;

  select count(*)::int into v_count from public.staff_directory;
  if v_count = 0 then
    raise notice 'PASS: staff_directory empty at launch';
  else
    raise exception 'FAIL: staff_directory not empty at launch (%)', v_count;
  end if;

  select count(*)::int into v_count from public.rates;
  if v_count = 0 then
    raise notice 'PASS: rates empty at launch';
  else
    raise exception 'FAIL: rates not empty at launch (%)', v_count;
  end if;

  select count(*)::int into v_count
    from pg_proc p
   where p.oid = to_regprocedure('public.apply_ticket_tool(text,text,jsonb,text)')
     and p.prosecdef = true
     and exists (
       select 1
         from unnest(coalesce(p.proconfig, '{}'::text[])) as cfg(x)
        where cfg.x ilike 'search_path=%'
     );
  if v_count = 1 then
    raise notice 'PASS: apply_ticket_tool is SECURITY DEFINER with pinned search_path';
  else
    raise exception 'FAIL: apply_ticket_tool definition/security wrong (%)', v_count;
  end if;

  select count(*)::int into v_count
    from pg_proc p
   where p.oid = to_regprocedure('public.caller_context_bundle(text)')
     and p.prosecdef = true
     and exists (
       select 1
         from unnest(coalesce(p.proconfig, '{}'::text[])) as cfg(x)
        where cfg.x ilike 'search_path=%'
     );
  if v_count = 1 then
    raise notice 'PASS: caller_context_bundle is SECURITY DEFINER with pinned search_path';
  else
    raise exception 'FAIL: caller_context_bundle definition/security wrong (%)', v_count;
  end if;

  if has_function_privilege('service_role', 'public.apply_ticket_tool(text,text,jsonb,text)', 'execute')
     and not has_function_privilege('anon', 'public.apply_ticket_tool(text,text,jsonb,text)', 'execute')
     and not has_function_privilege('authenticated', 'public.apply_ticket_tool(text,text,jsonb,text)', 'execute') then
    raise notice 'PASS: apply_ticket_tool execute granted only to service_role';
  else
    raise exception 'FAIL: apply_ticket_tool execute privileges wrong';
  end if;

  if has_function_privilege('service_role', 'public.caller_context_bundle(text)', 'execute')
     and not has_function_privilege('anon', 'public.caller_context_bundle(text)', 'execute')
     and not has_function_privilege('authenticated', 'public.caller_context_bundle(text)', 'execute') then
    raise notice 'PASS: caller_context_bundle execute granted only to service_role';
  else
    raise exception 'FAIL: caller_context_bundle execute privileges wrong';
  end if;

  select count(*)::int into v_count
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public'
     and c.relname = 'v_review_block_suggestions'
     and c.relkind = 'v'
     and exists (
       select 1
         from unnest(coalesce(c.reloptions, '{}'::text[])) as o(x)
        where o.x ilike 'security_invoker%true%'
     );
  if v_count = 1 then
    raise notice 'PASS: v_review_block_suggestions exists with security_invoker true';
  else
    raise exception 'FAIL: v_review_block_suggestions missing or not security_invoker (%)', v_count;
  end if;

  if has_table_privilege('authenticated', 'public.v_review_block_suggestions', 'SELECT')
     and not has_table_privilege('authenticated', 'public.v_review_block_suggestions', 'INSERT')
     and not has_table_privilege('authenticated', 'public.v_review_block_suggestions', 'UPDATE')
     and not has_table_privilege('authenticated', 'public.v_review_block_suggestions', 'DELETE')
     and not has_table_privilege('anon', 'public.v_review_block_suggestions', 'SELECT') then
    raise notice 'PASS: review view grants SELECT only to authenticated (anon denied)';
  else
    raise exception 'FAIL: review view grants wrong';
  end if;

  select count(*)::int into v_count
    from pg_indexes
   where schemaname = 'public'
     and tablename = 'calls'
     and indexname = 'calls_phone_day_idx'
     and indexdef ilike '%phone_e164%'
     and indexdef ilike '%started_at%';
  if v_count = 1 then
    raise notice 'PASS: calls_phone_day_idx index exists';
  else
    raise exception 'FAIL: calls_phone_day_idx missing';
  end if;

  select count(*)::int into v_count
    from pg_indexes
   where schemaname = 'public'
     and tablename = 'tickets'
     and indexname = 'tickets_contact_open_idx'
     and indexdef ilike '%contact_id%'
     and indexdef ilike '%type%'
     and indexdef ilike '%status%'
     and indexdef ilike '%where%';
  if v_count = 1 then
    raise notice 'PASS: tickets_contact_open_idx partial index exists';
  else
    raise exception 'FAIL: tickets_contact_open_idx missing or not partial';
  end if;

  select count(*)::int into v_count
    from pg_indexes
   where schemaname = 'public'
     and tablename = 'tool_requests'
     and indexname = 'tool_requests_idempotency_key'
     and indexdef ilike '%unique%'
     and indexdef ilike '%interaction_id%'
     and indexdef ilike '%tool%'
     and indexdef ilike '%args_digest%';
  if v_count = 1 then
    raise notice 'PASS: tool_requests_idempotency_key unique index still exists';
  else
    raise exception 'FAIL: tool_requests_idempotency_key missing';
  end if;

  if has_table_privilege('authenticated', 'public.tool_requests', 'SELECT')
     and not has_table_privilege('authenticated', 'public.tool_requests', 'INSERT')
     and not has_table_privilege('authenticated', 'public.tool_requests', 'UPDATE')
     and not has_table_privilege('authenticated', 'public.tool_requests', 'DELETE')
     and not has_table_privilege('anon', 'public.tool_requests', 'SELECT')
     and has_table_privilege('authenticated', 'public.calls', 'SELECT')
     and not has_table_privilege('authenticated', 'public.calls', 'INSERT')
     and not has_table_privilege('authenticated', 'public.calls', 'UPDATE')
     and not has_table_privilege('authenticated', 'public.calls', 'DELETE')
     and not has_table_privilege('anon', 'public.calls', 'SELECT') then
    raise notice 'PASS: tool_requests and calls writes remain service-role-only';
  else
    raise exception 'FAIL: tool_requests/calls grants changed';
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 2. apply_ticket_tool happy path: ticket, contact, event and tool_requests
-- Expected output: PASS notices for response shape, tool ticket row with
-- source tool and null source_call_id, contact link, single created event,
-- single tool_requests row and no calls row.
-- ----------------------------------------------------------------------------
do $$
declare
  v_res jsonb;
  v_args jsonb;
  v_ticket_id uuid;
  v_ticket_number text;
  v_ticket public.tickets%rowtype;
  v_contact_phone text;
  v_contact_name text;
  v_event_count int;
  v_event_total int;
  v_tr_count int;
  v_tr_total int;
  v_calls_count int;
begin
  v_args := jsonb_build_object(
    'caller_number', '+919000000001',
    'ticket_type', 'estimate_request',
    'priority', 'high',
    'summary', 'Synthetic estimate request',
    'call_intent', 'house_construction',
    'customer_name', 'Synthetic Caller',
    'site_place', 'Synthetic Vizag Layout',
    'site_in_vizag', 'yes',
    'estimate_required', 'yes',
    'requirements_text', 'Synthetic requirements'
  );

  v_res := public.apply_ticket_tool(
    'create_ticket',
    '20261218/synthetic-phase4-tool-1',
    v_args,
    'phase4-digest-1'
  );

  if coalesce((v_res->>'ok')::boolean, false) = true
     and coalesce((v_res->>'duplicate')::boolean, true) = false
     and (v_res->>'ticket_number') ~ '^T-[0-9]{4,}$'
     and (v_res->>'ticket_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     and v_res->>'reply' = v_res->>'ticket_number' then
    raise notice 'PASS: apply_ticket_tool returns ok, non-duplicate T-number, uuid ticket_id and matching reply';
  else
    raise exception 'FAIL: apply_ticket_tool response shape wrong (%)', v_res;
  end if;

  v_ticket_id := (v_res->>'ticket_id')::uuid;
  v_ticket_number := v_res->>'ticket_number';

  select * into v_ticket from public.tickets where id = v_ticket_id;
  if v_ticket.id is not null
     and v_ticket.source = 'tool'
     and v_ticket.source_call_id is null
     and v_ticket.type = 'estimate_request'
     and v_ticket.priority = 'high'
     and v_ticket.status = 'open'
     and v_ticket.summary = 'Synthetic estimate request'
     and v_ticket.due_at is null
     and v_ticket.details->>'call_intent' = 'house_construction'
     and v_ticket.details->>'customer_name' = 'Synthetic Caller'
     and v_ticket.details->>'site_place' = 'Synthetic Vizag Layout'
     and v_ticket.details->>'site_in_vizag' = 'yes'
     and v_ticket.details->>'estimate_required' = 'yes'
     and v_ticket.details->>'requirements_text' = 'Synthetic requirements' then
    raise notice 'PASS: tool ticket row has source tool, null source_call_id, validated type/priority, details and null due_at';
  else
    raise exception 'FAIL: tool ticket row wrong (%)', to_jsonb(v_ticket);
  end if;

  select c.phone_e164, c.name
    into v_contact_phone, v_contact_name
    from public.contacts c
   where c.id = v_ticket.contact_id;
  if v_ticket.contact_id is not null
     and v_contact_phone = '+919000000001'
     and v_contact_name = 'Synthetic Caller' then
    raise notice 'PASS: tool ticket linked to contact created from normalised caller phone';
  else
    raise exception 'FAIL: tool ticket contact wrong (phone=%, name=%)', v_contact_phone, v_contact_name;
  end if;

  select count(*)::int into v_event_count
    from public.ticket_events te
   where te.ticket_id = v_ticket_id
     and te.kind = 'created'
     and te.call_id is null
     and te.body = 'Synthetic estimate request';
  select count(*)::int into v_event_total
    from public.ticket_events te
   where te.ticket_id = v_ticket_id;
  if v_event_count = 1 and v_event_total = 1 then
    raise notice 'PASS: tool ticket has exactly one created ticket_event with null call_id';
  else
    raise exception 'FAIL: tool ticket event wrong (matched=%, total=%)', v_event_count, v_event_total;
  end if;

  select count(*)::int into v_tr_count
    from public.tool_requests tr
   where tr.interaction_id = '20261218/synthetic-phase4-tool-1'
     and tr.tool = 'create_ticket'
     and tr.args_digest = 'phase4-digest-1'
     and tr.ok = true
     and tr.response->>'ticket_id' = v_ticket_id::text
     and tr.response->>'ticket_number' = v_ticket_number
     and tr.args_normalised is not null;
  select count(*)::int into v_tr_total
    from public.tool_requests tr
   where tr.interaction_id = '20261218/synthetic-phase4-tool-1';
  if v_tr_count = 1 and v_tr_total = 1 then
    raise notice 'PASS: exactly one tool_requests row written with ticket_id link and args_normalised';
  else
    raise exception 'FAIL: tool_requests row wrong (matched=%, total=%)', v_tr_count, v_tr_total;
  end if;

  select count(*)::int into v_calls_count
    from public.calls c
   where c.interaction_id = '20261218/synthetic-phase4-tool-1';
  if v_calls_count = 0 then
    raise notice 'PASS: apply_ticket_tool creates no calls row';
  else
    raise exception 'FAIL: tool created a calls row (%)', v_calls_count;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 3. Duplicate call returns the stored response with duplicate true and
--    creates nothing new.
-- Expected output: PASS notices for same ticket_id/ticket_number/reply with
-- duplicate true and unchanged ticket/event/tool_requests counts.
-- ----------------------------------------------------------------------------
do $$
declare
  v_args jsonb;
  v_first jsonb;
  v_first_id uuid;
  v_first_number text;
  v_first_reply text;
  v_res jsonb;
  v_ticket_id uuid;
  v_ticket_count_before int;
  v_ticket_count_after int;
  v_event_count_before int;
  v_event_count_after int;
  v_tr_count_before int;
  v_tr_count_after int;
begin
  select tr.response into v_first
    from public.tool_requests tr
   where tr.interaction_id = '20261218/synthetic-phase4-tool-1'
     and tr.tool = 'create_ticket'
     and tr.args_digest = 'phase4-digest-1';
  v_first_id := (v_first->>'ticket_id')::uuid;
  v_first_number := v_first->>'ticket_number';
  v_first_reply := v_first->>'reply';

  select count(*)::int into v_ticket_count_before
    from public.tickets t
    join public.contacts c on c.id = t.contact_id
   where c.phone_e164 = '+919000000001';
  select count(*)::int into v_event_count_before
    from public.ticket_events te
   where te.ticket_id = v_first_id;
  select count(*)::int into v_tr_count_before
    from public.tool_requests tr
   where tr.interaction_id = '20261218/synthetic-phase4-tool-1'
     and tr.tool = 'create_ticket'
     and tr.args_digest = 'phase4-digest-1';

  v_args := jsonb_build_object(
    'caller_number', '+919000000001',
    'ticket_type', 'estimate_request',
    'priority', 'high',
    'summary', 'Synthetic estimate request',
    'call_intent', 'house_construction',
    'customer_name', 'Synthetic Caller',
    'site_place', 'Synthetic Vizag Layout',
    'site_in_vizag', 'yes',
    'estimate_required', 'yes',
    'requirements_text', 'Synthetic requirements'
  );

  v_res := public.apply_ticket_tool(
    'create_ticket',
    '20261218/synthetic-phase4-tool-1',
    v_args,
    'phase4-digest-1'
  );
  v_ticket_id := (v_res->>'ticket_id')::uuid;

  if coalesce((v_res->>'duplicate')::boolean, false) = true
     and v_ticket_id = v_first_id
     and v_res->>'ticket_number' = v_first_number
     and v_res->>'reply' = v_first_reply then
    raise notice 'PASS: duplicate tool call returns same ticket_id/ticket_number/reply with duplicate true';
  else
    raise exception 'FAIL: duplicate response wrong (%)', v_res;
  end if;

  select count(*)::int into v_ticket_count_after
    from public.tickets t
    join public.contacts c on c.id = t.contact_id
   where c.phone_e164 = '+919000000001';
  select count(*)::int into v_event_count_after
    from public.ticket_events te
   where te.ticket_id = v_first_id;
  select count(*)::int into v_tr_count_after
    from public.tool_requests tr
   where tr.interaction_id = '20261218/synthetic-phase4-tool-1'
     and tr.tool = 'create_ticket'
     and tr.args_digest = 'phase4-digest-1';

  if v_ticket_count_after = v_ticket_count_before
     and v_event_count_after = v_event_count_before
     and v_tr_count_after = v_tr_count_before then
    raise notice 'PASS: duplicate tool call creates no second ticket, event or tool_requests row';
  else
    raise exception 'FAIL: duplicate created rows (tickets %->%, events %->%, tool_requests %->%)',
      v_ticket_count_before, v_ticket_count_after,
      v_event_count_before, v_event_count_after,
      v_tr_count_before, v_tr_count_after;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 4. New interaction/digest creates a distinct ticket; unsupported tool,
--    blank interaction id, blank digest and invalid args raise.
-- Expected output: PASS notices for second distinct ticket, unsupported_tool,
-- invalid_interaction_id, invalid_args_digest, invalid_args and no
-- tool_requests row for rejected calls.
-- ----------------------------------------------------------------------------
do $$
declare
  v_args jsonb;
  v_first jsonb;
  v_first_id uuid;
  v_first_number text;
  v_res jsonb;
  v_second_id uuid;
  v_err text;
  v_count int;
begin
  select tr.response into v_first
    from public.tool_requests tr
   where tr.interaction_id = '20261218/synthetic-phase4-tool-1'
     and tr.tool = 'create_ticket'
     and tr.args_digest = 'phase4-digest-1';
  v_first_id := (v_first->>'ticket_id')::uuid;
  v_first_number := v_first->>'ticket_number';

  v_args := jsonb_build_object(
    'caller_number', '+919000000001',
    'ticket_type', 'estimate_request',
    'priority', 'high',
    'summary', 'Synthetic second estimate request',
    'call_intent', 'house_construction',
    'customer_name', 'Synthetic Caller'
  );
  v_res := public.apply_ticket_tool(
    'create_ticket',
    '20261218/synthetic-phase4-tool-2',
    v_args,
    'phase4-digest-2'
  );
  v_second_id := (v_res->>'ticket_id')::uuid;
  if coalesce((v_res->>'ok')::boolean, false) = true
     and v_second_id is not null
     and v_second_id <> v_first_id
     and v_res->>'ticket_number' <> v_first_number then
    raise notice 'PASS: new interaction/digest creates a distinct second tool ticket';
  else
    raise exception 'FAIL: new key did not create distinct ticket (%)', v_res;
  end if;

  v_err := null;
  begin
    perform public.apply_ticket_tool(
      'lookup_price',
      '20261218/synthetic-phase4-bad-tool',
      '{}'::jsonb,
      'phase4-digest-bad-tool'
    );
  exception when others then
    v_err := sqlerrm;
  end;
  if v_err = 'unsupported_tool' then
    raise notice 'PASS: unsupported tool name raises unsupported_tool';
  else
    raise exception 'FAIL: unsupported tool guard wrong (err=%)', v_err;
  end if;

  v_err := null;
  begin
    perform public.apply_ticket_tool(
      'create_ticket',
      '   ',
      '{}'::jsonb,
      'phase4-digest-blank-int'
    );
  exception when others then
    v_err := sqlerrm;
  end;
  if v_err = 'invalid_interaction_id' then
    raise notice 'PASS: blank interaction_id raises invalid_interaction_id';
  else
    raise exception 'FAIL: blank interaction_id guard wrong (err=%)', v_err;
  end if;

  v_err := null;
  begin
    perform public.apply_ticket_tool(
      'create_ticket',
      '20261218/synthetic-phase4-blank-digest',
      '{}'::jsonb,
      ''
    );
  exception when others then
    v_err := sqlerrm;
  end;
  if v_err = 'invalid_args_digest' then
    raise notice 'PASS: blank args_digest raises invalid_args_digest';
  else
    raise exception 'FAIL: blank args_digest guard wrong (err=%)', v_err;
  end if;

  v_err := null;
  begin
    perform public.apply_ticket_tool(
      'create_ticket',
      '20261218/synthetic-phase4-bad-args',
      '[]'::jsonb,
      'phase4-digest-bad-args'
    );
  exception when others then
    v_err := sqlerrm;
  end;
  if v_err = 'invalid_args' then
    raise notice 'PASS: non-object args raise invalid_args';
  else
    raise exception 'FAIL: invalid args guard wrong (err=%)', v_err;
  end if;

  select count(*)::int into v_count
    from public.tool_requests tr
   where tr.interaction_id in (
     '20261218/synthetic-phase4-bad-tool',
     '20261218/synthetic-phase4-blank-digest',
     '20261218/synthetic-phase4-bad-args'
   );
  if v_count = 0 then
    raise notice 'PASS: rejected tool calls wrote no tool_requests rows';
  else
    raise exception 'FAIL: rejected tool calls wrote rows (%)', v_count;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 5. Withheld/blank caller leaves contact_id NULL and creates no anonymous
--    contact row.
-- Expected output: PASS notices for withheld-args ticket with null contact_id
-- and no anonymous contact rows.
-- ----------------------------------------------------------------------------
do $$
declare
  v_res jsonb;
  v_ticket public.tickets%rowtype;
  v_ticket_id2 uuid;
  v_contact_id uuid;
  v_count int;
begin
  v_res := public.apply_ticket_tool(
    'create_ticket',
    '20261218/synthetic-phase4-withheld-1',
    jsonb_build_object(
      'ticket_type', 'callback',
      'summary', 'Synthetic withheld request'
    ),
    'phase4-digest-withheld-1'
  );
  if coalesce((v_res->>'ok')::boolean, false) = true then
    select * into v_ticket
      from public.tickets
     where id = (v_res->>'ticket_id')::uuid;
    if v_ticket.id is not null
       and v_ticket.contact_id is null
       and v_ticket.source = 'tool'
       and v_ticket.type = 'callback'
       and v_ticket.status = 'open' then
      raise notice 'PASS: withheld caller (no caller_number) creates ticket with null contact_id';
    else
      raise exception 'FAIL: withheld tool ticket wrong (%)', to_jsonb(v_ticket);
    end if;
  else
    raise exception 'FAIL: withheld tool call failed (%)', v_res;
  end if;

  v_res := public.apply_ticket_tool(
    'create_ticket',
    '20261218/synthetic-phase4-withheld-2',
    jsonb_build_object(
      'caller_number', '   ',
      'ticket_type', 'other',
      'summary', 'Synthetic blank caller request'
    ),
    'phase4-digest-withheld-2'
  );
  v_ticket_id2 := (v_res->>'ticket_id')::uuid;
  select t.contact_id into v_contact_id
    from public.tickets t
   where t.id = v_ticket_id2;
  if coalesce((v_res->>'ok')::boolean, false) = true
     and v_ticket_id2 is not null
     and v_contact_id is null then
    raise notice 'PASS: blank caller_number creates ticket with null contact_id';
  else
    raise exception 'FAIL: blank caller tool ticket wrong (%)', v_res;
  end if;

  select count(*)::int into v_count
    from public.contacts c
   where c.phone_e164 is null;
  if v_count = 0 then
    raise notice 'PASS: tool path created no anonymous contact rows';
  else
    raise exception 'FAIL: tool path created anonymous contacts (%)', v_count;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 6. SLA due time only when settings.sla_hours configures the priority.
-- Expected output: PASS notices for high-priority due_at near now + 4h and
-- normal-priority due_at null.
-- ----------------------------------------------------------------------------
do $$
declare
  v_res jsonb;
  v_ticket public.tickets%rowtype;
  v_diff numeric;
begin
  execute $q$update public.settings set sla_hours = '{"high": 4}'::jsonb where id = 1$q$;

  v_res := public.apply_ticket_tool(
    'create_ticket',
    '20261218/synthetic-phase4-sla-1',
    jsonb_build_object(
      'caller_number', '+919000000004',
      'ticket_type', 'complaint',
      'priority', 'high',
      'summary', 'Synthetic SLA high'
    ),
    'phase4-digest-sla-1'
  );
  select * into v_ticket
    from public.tickets
   where id = (v_res->>'ticket_id')::uuid;
  v_diff := abs(extract(epoch from (v_ticket.due_at - (now() + interval '4 hours'))));
  if v_ticket.id is not null and v_ticket.due_at is not null and v_diff < 300 then
    raise notice 'PASS: high-priority tool ticket due_at set near now + 4 hours from sla_hours';
  else
    raise exception 'FAIL: SLA due_at wrong for high priority (due_at=%, diff=%)', v_ticket.due_at, v_diff;
  end if;

  v_res := public.apply_ticket_tool(
    'create_ticket',
    '20261218/synthetic-phase4-sla-2',
    jsonb_build_object(
      'caller_number', '+919000000004',
      'ticket_type', 'callback',
      'priority', 'normal',
      'summary', 'Synthetic SLA normal'
    ),
    'phase4-digest-sla-2'
  );
  select * into v_ticket
    from public.tickets
   where id = (v_res->>'ticket_id')::uuid;
  if v_ticket.id is not null and v_ticket.due_at is null then
    raise notice 'PASS: normal-priority tool ticket due_at stays null when sla_hours has no normal entry';
  else
    raise exception 'FAIL: SLA due_at should be null for normal priority (due_at=%)', v_ticket.due_at;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 7. Merge, reopen and priority raise when merge_tickets_hours is set.
-- Expected output: PASS notices for repeat merge (repeat_count 1 + repeat_call
-- event, still one ticket), reopen (status open, resolved_at/outcome null,
-- repeat_count 2 + reopen event), priority raise to urgent, and repeat_call
-- dedupe on an identical event body.
-- ----------------------------------------------------------------------------
do $$
declare
  v_res jsonb;
  v_ticket_id1 uuid;
  v_ticket_number1 text;
  v_ticket_id_second uuid;
  v_ticket public.tickets%rowtype;
  v_contact_id uuid;
  v_ticket_count int;
  v_event_count int;
begin
  execute $q$update public.settings set merge_tickets_hours = 24 where id = 1$q$;

  v_res := public.apply_ticket_tool(
    'create_ticket',
    '20261218/synthetic-phase4-merge-1',
    jsonb_build_object(
      'caller_number', '+919000000002',
      'ticket_type', 'complaint',
      'priority', 'normal',
      'summary', 'Synthetic complaint one'
    ),
    'phase4-digest-merge-1'
  );
  v_ticket_id1 := (v_res->>'ticket_id')::uuid;
  v_ticket_number1 := v_res->>'ticket_number';

  select t.contact_id into v_contact_id
    from public.tickets t
   where t.id = v_ticket_id1;

  -- Second call same contact/type inside the window -> merge event, no new ticket.
  v_res := public.apply_ticket_tool(
    'create_ticket',
    '20261218/synthetic-phase4-merge-2',
    jsonb_build_object(
      'caller_number', '+919000000002',
      'ticket_type', 'complaint',
      'priority', 'normal',
      'summary', 'Synthetic complaint repeat'
    ),
    'phase4-digest-merge-2'
  );
  v_ticket_id_second := (v_res->>'ticket_id')::uuid;
  select * into v_ticket from public.tickets where id = v_ticket_id1;
  select count(*)::int into v_ticket_count
    from public.tickets t
   where t.contact_id = v_contact_id
     and t.type = 'complaint';
  select count(*)::int into v_event_count
    from public.ticket_events te
   where te.ticket_id = v_ticket_id1
     and te.kind = 'repeat_call'
     and te.call_id is null
     and te.body = 'Synthetic complaint repeat';
  if v_ticket_id_second = v_ticket_id1
     and v_res->>'ticket_number' = v_ticket_number1
     and coalesce(v_ticket.repeat_count, 0) = 1
     and v_ticket_count = 1
     and v_event_count = 1 then
    raise notice 'PASS: merge inside window reuses open ticket, increments repeat_count to 1 and adds one repeat_call event';
  else
    raise exception 'FAIL: merge behaviour wrong (id=%, repeat=%, tickets=%, events=%)',
      v_ticket_id_second, v_ticket.repeat_count, v_ticket_count, v_event_count;
  end if;

  -- Resolve the ticket, then a new call reopens it.
  execute $q$update public.tickets
      set status = 'resolved', resolved_at = now(), outcome = 'lost', updated_at = now()
    where id = $1$q$
    using v_ticket_id1;

  v_res := public.apply_ticket_tool(
    'create_ticket',
    '20261218/synthetic-phase4-merge-3',
    jsonb_build_object(
      'caller_number', '+919000000002',
      'ticket_type', 'complaint',
      'priority', 'normal',
      'summary', 'Synthetic complaint reopened'
    ),
    'phase4-digest-merge-3'
  );
  v_ticket_id_second := (v_res->>'ticket_id')::uuid;
  select * into v_ticket from public.tickets where id = v_ticket_id1;
  select count(*)::int into v_event_count
    from public.ticket_events te
   where te.ticket_id = v_ticket_id1
     and te.kind = 'reopen'
     and te.call_id is null
     and te.body = 'Synthetic complaint reopened';
  if v_ticket_id_second = v_ticket_id1
     and v_ticket.status = 'open'
     and v_ticket.resolved_at is null
     and v_ticket.outcome is null
     and coalesce(v_ticket.repeat_count, 0) = 2
     and v_event_count = 1 then
    raise notice 'PASS: resolved ticket inside window reopens with repeat_count 2 and one reopen event';
  else
    raise exception 'FAIL: reopen behaviour wrong (status=%, resolved_at=%, outcome=%, repeat=%, events=%)',
      v_ticket.status, v_ticket.resolved_at, v_ticket.outcome, v_ticket.repeat_count, v_event_count;
  end if;

  -- Priority raise: urgent on the existing normal open ticket.
  v_res := public.apply_ticket_tool(
    'create_ticket',
    '20261218/synthetic-phase4-merge-4',
    jsonb_build_object(
      'caller_number', '+919000000002',
      'ticket_type', 'complaint',
      'priority', 'urgent',
      'summary', 'Synthetic complaint urgent'
    ),
    'phase4-digest-merge-4'
  );
  v_ticket_id_second := (v_res->>'ticket_id')::uuid;
  select * into v_ticket from public.tickets where id = v_ticket_id1;
  if v_ticket_id_second = v_ticket_id1
     and v_ticket.priority = 'urgent'
     and coalesce(v_ticket.repeat_count, 0) = 3 then
    raise notice 'PASS: urgent repeat on normal open ticket raises priority to urgent and repeat_count to 3';
  else
    raise exception 'FAIL: priority raise wrong (priority=%, repeat=%)', v_ticket.priority, v_ticket.repeat_count;
  end if;

  -- Identical event body dedupe: same summary again increments repeat_count
  -- but does not add a second identical repeat_call event.
  v_res := public.apply_ticket_tool(
    'create_ticket',
    '20261218/synthetic-phase4-merge-5',
    jsonb_build_object(
      'caller_number', '+919000000002',
      'ticket_type', 'complaint',
      'priority', 'urgent',
      'summary', 'Synthetic complaint urgent'
    ),
    'phase4-digest-merge-5'
  );
  select * into v_ticket from public.tickets where id = v_ticket_id1;
  select count(*)::int into v_event_count
    from public.ticket_events te
   where te.ticket_id = v_ticket_id1
     and te.kind = 'repeat_call'
     and te.call_id is null
     and te.body = 'Synthetic complaint urgent';
  if coalesce(v_ticket.repeat_count, 0) = 4 and v_event_count = 1 then
    raise notice 'PASS: identical repeat_call body is deduped while repeat_count increments';
  else
    raise exception 'FAIL: repeat_call dedupe wrong (repeat=%, events=%)', v_ticket.repeat_count, v_event_count;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 8. caller_context_bundle allowlisted bundle for known, unknown and null
--    phone.
-- Expected output: PASS notices for bundle keys, contact fields, open ticket
-- fields, business_hours/holidays rows, active-only staff_directory,
-- settings, unknown phone null contact/ticket with context present, and null
-- phone tolerance.
-- ----------------------------------------------------------------------------
do $$
declare
  v_contact_id uuid;
  v_ticket_id uuid;
  v_ticket_num bigint;
  v_bundle jsonb;
  v_unknown jsonb;
  v_null jsonb;
  v_count int;
begin
  execute $q$insert into public.contacts
      (phone_e164, name, language, last_summary, blocked, is_vip)
    values ('+919000000009', 'Synthetic Known', 'Telugu', 'Synthetic last summary', true, true)
    returning id$q$
    into v_contact_id;

  execute $q$insert into public.tickets
      (contact_id, type, priority, status, summary, details, source, due_at)
    values ($1, 'callback', 'normal', 'open', 'Synthetic open ticket', '{}'::jsonb, 'tool', null)
    returning id, number$q$
    into v_ticket_id, v_ticket_num
    using v_contact_id;

  execute $q$insert into public.business_hours
      (day_of_week, open_time, close_time, closed)
    values (1, time '09:30', time '19:00', false)$q$;

  execute $q$insert into public.holidays (day, name)
    values (date '2026-01-26', 'Synthetic Holiday')$q$;

  execute $q$insert into public.staff_directory
      (name, phone_e164, days, from_time, to_time, rank, active)
    values ('Synthetic Staff Active', '+919000000011', array[1], time '09:00', time '18:00', 1, true)$q$;

  execute $q$insert into public.staff_directory
      (name, phone_e164, days, from_time, to_time, rank, active)
    values ('Synthetic Staff Inactive', '+919000000012', array[1], time '09:00', time '18:00', 2, false)$q$;

  v_bundle := public.caller_context_bundle('+919000000009');

  select count(*)::int into v_count from jsonb_object_keys(v_bundle) as k(key);
  if v_count = 6
     and (v_bundle ? 'contact')
     and (v_bundle ? 'open_ticket')
     and (v_bundle ? 'business_hours')
     and (v_bundle ? 'holidays')
     and (v_bundle ? 'staff_directory')
     and (v_bundle ? 'settings') then
    raise notice 'PASS: caller_context_bundle returns exactly the six allowlisted keys';
  else
    raise exception 'FAIL: bundle key set wrong (count=%)', v_count;
  end if;

  if v_bundle->'contact'->>'name' = 'Synthetic Known'
     and v_bundle->'contact'->>'language' = 'Telugu'
     and v_bundle->'contact'->>'last_summary' = 'Synthetic last summary'
     and coalesce((v_bundle->'contact'->>'blocked')::boolean, false) = true
     and coalesce((v_bundle->'contact'->>'is_vip')::boolean, false) = true
     and v_bundle->'contact'->>'id' = v_contact_id::text then
    raise notice 'PASS: bundle contact carries allowlisted fields including blocked and is_vip';
  else
    raise exception 'FAIL: bundle contact wrong (%)', v_bundle->'contact';
  end if;

  if v_bundle->'open_ticket'->>'id' = v_ticket_id::text
     and v_bundle->'open_ticket'->>'type' = 'callback'
     and v_bundle->'open_ticket'->>'status' = 'open'
     and v_bundle->'open_ticket'->>'summary' = 'Synthetic open ticket'
     and (v_bundle->'open_ticket'->>'number') ~ '^T-[0-9]{4,}$' then
    raise notice 'PASS: bundle open_ticket carries id, T-number, type, status and summary';
  else
    raise exception 'FAIL: bundle open_ticket wrong (%)', v_bundle->'open_ticket';
  end if;

  select count(*)::int into v_count
    from jsonb_array_elements(v_bundle->'business_hours') as e(j)
   where (j->>'day_of_week')::int = 1
     and coalesce((j->>'closed')::boolean, true) = false
     and (j->>'open_time') like '09:30%';
  if v_count = 1 then
    raise notice 'PASS: bundle business_hours includes the inserted row';
  else
    raise exception 'FAIL: bundle business_hours wrong (%)', v_bundle->'business_hours';
  end if;

  select count(*)::int into v_count
    from jsonb_array_elements(v_bundle->'holidays') as e(j)
   where j->>'day' = '2026-01-26'
     and j->>'name' = 'Synthetic Holiday';
  if v_count = 1 then
    raise notice 'PASS: bundle holidays includes the inserted holiday';
  else
    raise exception 'FAIL: bundle holidays wrong (%)', v_bundle->'holidays';
  end if;

  select count(*)::int into v_count
    from jsonb_array_elements(v_bundle->'staff_directory') as e(j);
  if v_count = 1 then
    raise notice 'PASS: bundle staff_directory includes only active staff';
  else
    raise exception 'FAIL: bundle staff_directory should contain one active row (%)', v_count;
  end if;

  select count(*)::int into v_count
    from jsonb_array_elements(v_bundle->'staff_directory') as e(j)
   where j->>'phone_e164' = '+919000000011'
     and j->>'name' = 'Synthetic Staff Active'
     and (j->'days') @> '[1]'::jsonb
     and (j->>'from_time') like '09:00%'
     and (j->>'to_time') like '18:00%'
     and (j->>'rank')::int = 1
     and coalesce((j->>'active')::boolean, false) = true;
  if v_count = 1 then
    raise notice 'PASS: bundle staff_directory row carries phone, days, times, rank and active';
  else
    raise exception 'FAIL: bundle staff_directory row fields wrong (%)', v_bundle->'staff_directory';
  end if;

  if coalesce((v_bundle->'settings'->>'transfer_enabled')::boolean, true) = false
     and v_bundle->'settings'->>'timezone' = 'Asia/Kolkata' then
    raise notice 'PASS: bundle settings carries transfer_enabled false and timezone Asia/Kolkata';
  else
    raise exception 'FAIL: bundle settings wrong (%)', v_bundle->'settings';
  end if;

  v_unknown := public.caller_context_bundle('+919000000099');
  if jsonb_typeof(v_unknown->'contact') = 'null'
     and jsonb_typeof(v_unknown->'open_ticket') = 'null'
     and jsonb_array_length(v_unknown->'business_hours') >= 1
     and jsonb_array_length(v_unknown->'holidays') >= 1
     and jsonb_array_length(v_unknown->'staff_directory') = 1
     and v_unknown->'settings'->>'timezone' = 'Asia/Kolkata' then
    raise notice 'PASS: unknown phone returns null contact/ticket with hours, holidays, staff and settings present';
  else
    raise exception 'FAIL: unknown phone bundle wrong (%)', v_unknown;
  end if;

  v_null := public.caller_context_bundle(null);
  if jsonb_typeof(v_null->'contact') = 'null'
     and jsonb_typeof(v_null->'open_ticket') = 'null'
     and jsonb_array_length(v_null->'business_hours') >= 1
     and jsonb_array_length(v_null->'staff_directory') = 1
     and v_null->'settings'->>'timezone' = 'Asia/Kolkata' then
    raise notice 'PASS: null phone returns null contact/ticket without exception and keeps context keys';
  else
    raise exception 'FAIL: null phone bundle wrong (%)', v_null;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 9. Canonical trimmed idempotency keys and priority monotonicity on merge.
-- Expected output: PASS notices for whitespace-padded interaction_id and
-- args_digest canonicalised to one key with one ticket and one tool_requests
-- row, and a lower-priority repeat on an urgent merged ticket leaving priority
-- urgent (monotonic; concurrent/stale rank cannot downgrade it).
-- ----------------------------------------------------------------------------
do $$
declare
  v_args jsonb;
  v_first jsonb;
  v_second jsonb;
  v_first_id uuid;
  v_ticket_count int;
  v_tr_count int;
  v_urgent public.tickets%rowtype;
  v_res jsonb;
  v_urgent_id uuid;
begin
  v_args := jsonb_build_object(
    'caller_number', '+919000000031',
    'ticket_type', 'callback',
    'priority', 'normal',
    'summary', 'Synthetic whitespace key proof'
  );
  v_first := public.apply_ticket_tool(
    'create_ticket',
    ' 20261218/synthetic-phase4-ws ',
    v_args,
    ' phase4-digest-ws '
  );
  v_first_id := (v_first->>'ticket_id')::uuid;
  v_second := public.apply_ticket_tool(
    'create_ticket',
    '20261218/synthetic-phase4-ws',
    v_args,
    'phase4-digest-ws'
  );
  if coalesce((v_first->>'duplicate')::boolean, true) = false
     and coalesce((v_second->>'duplicate')::boolean, false) = true
     and (v_second->>'ticket_id')::uuid = v_first_id then
    raise notice 'PASS: whitespace-padded interaction_id/args_digest replay as duplicate with same ticket';
  else
    raise exception 'FAIL: whitespace key replay wrong (first=%, second=%)', v_first, v_second;
  end if;

  select count(*)::int into v_tr_count
    from public.tool_requests tr
   where tr.interaction_id = '20261218/synthetic-phase4-ws'
     and tr.tool = 'create_ticket'
     and tr.args_digest = 'phase4-digest-ws';
  select count(*)::int into v_ticket_count
    from public.tickets t
    join public.contacts c on c.id = t.contact_id
   where c.phone_e164 = '+919000000031';
  if v_tr_count = 1 and v_ticket_count = 1 then
    raise notice 'PASS: whitespace key stores trimmed key with one tool_requests row and one ticket';
  else
    raise exception 'FAIL: whitespace key stored rows wrong (tr=%, tickets=%)', v_tr_count, v_ticket_count;
  end if;

  select t.* into v_urgent
    from public.tickets t
    join public.contacts c on c.id = t.contact_id
   where c.phone_e164 = '+919000000002'
     and t.type = 'complaint'
     and t.status = 'open'
   order by coalesce(t.updated_at, t.created_at) desc
   limit 1;
  v_urgent_id := v_urgent.id;
  if v_urgent_id is not null and v_urgent.priority = 'urgent' then
    v_res := public.apply_ticket_tool(
      'create_ticket',
      '20261218/synthetic-phase4-mono-high',
      jsonb_build_object(
        'caller_number', '+919000000002',
        'ticket_type', 'complaint',
        'priority', 'high',
        'summary', 'Synthetic complaint high after urgent'
      ),
      'phase4-digest-mono-high'
    );
    select * into v_urgent from public.tickets where id = v_urgent_id;
    if (v_res->>'ticket_id')::uuid = v_urgent_id
       and v_urgent.priority = 'urgent'
       and coalesce(v_urgent.repeat_count, 0) = 5 then
      raise notice 'PASS: lower-priority repeat on urgent merged ticket leaves priority urgent (monotonic)';
    else
      raise exception 'FAIL: priority monotonicity wrong (priority=%, repeat=%, res=%)',
        v_urgent.priority, v_urgent.repeat_count, v_res;
    end if;
  else
    raise exception 'FAIL: expected urgent open merged ticket from section 7 missing';
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 10. v_review_block_suggestions >10-per-IST-day boundary.
-- Expected output: PASS notices for 11-call phone suggested on 2026-12-18,
-- 10-call phone absent, split-day (10 + 1 across IST midnight) phone absent,
-- outbound-only phone absent and withheld (null phone) excluded.
-- ----------------------------------------------------------------------------
do $$
declare
  v_count int;
begin
  execute $q$insert into public.calls (interaction_id, direction, phone_e164, started_at)
    select '20261218/synthetic-phase4-rv-21-' || g::text, 'inbound', '+919000000021',
           timestamptz '2026-12-18T03:00:00Z' + (g * interval '1 minute')
      from generate_series(1, 11) as g$q$;

  execute $q$insert into public.calls (interaction_id, direction, phone_e164, started_at)
    select '20261218/synthetic-phase4-rv-22-' || g::text, 'inbound', '+919000000022',
           timestamptz '2026-12-18T03:00:00Z' + (g * interval '1 minute')
      from generate_series(1, 10) as g$q$;

  execute $q$insert into public.calls (interaction_id, direction, phone_e164, started_at)
    select '20261218/synthetic-phase4-rv-23a-' || g::text, 'inbound', '+919000000023',
           timestamptz '2026-12-18T18:29:00Z'
      from generate_series(1, 10) as g$q$;
  execute $q$insert into public.calls (interaction_id, direction, phone_e164, started_at)
    values ('20261218/synthetic-phase4-rv-23b-1', 'inbound', '+919000000023',
            timestamptz '2026-12-18T18:30:00Z')$q$;

  execute $q$insert into public.calls (interaction_id, direction, phone_e164, started_at)
    select '20261218/synthetic-phase4-rv-24-' || g::text, 'outbound', '+919000000024',
           timestamptz '2026-12-18T03:00:00Z' + (g * interval '1 minute')
      from generate_series(1, 11) as g$q$;

  execute $q$insert into public.calls (interaction_id, direction, phone_e164, started_at)
    select '20261218/synthetic-phase4-rv-null-' || g::text, 'inbound', null,
           timestamptz '2026-12-18T03:00:00Z' + (g * interval '1 minute')
      from generate_series(1, 11) as g$q$;

  execute $q$select count(*)::int from public.v_review_block_suggestions
    where phone_e164 = '+919000000021'
      and call_date::text = '2026-12-18'
      and call_count = 11$q$
    into v_count;
  if v_count = 1 then
    raise notice 'PASS: review view suggests 11-call caller on 2026-12-18 with call_count 11';
  else
    raise exception 'FAIL: 11-call caller not suggested (%)', v_count;
  end if;

  execute $q$select count(*)::int from public.v_review_block_suggestions
    where phone_e164 = '+919000000022'$q$
    into v_count;
  if v_count = 0 then
    raise notice 'PASS: 10-call caller is not suggested';
  else
    raise exception 'FAIL: 10-call caller wrongly suggested (%)', v_count;
  end if;

  execute $q$select count(*)::int from public.v_review_block_suggestions
    where phone_e164 = '+919000000023'$q$
    into v_count;
  if v_count = 0 then
    raise notice 'PASS: split-day caller (10 at 23:59 IST + 1 at 00:00 IST) is not suggested';
  else
    raise exception 'FAIL: split-day caller wrongly suggested (%)', v_count;
  end if;

  execute $q$select count(*)::int from public.v_review_block_suggestions
    where phone_e164 = '+919000000024'$q$
    into v_count;
  if v_count = 0 then
    raise notice 'PASS: outbound-only calls are excluded from the review view';
  else
    raise exception 'FAIL: outbound-only phone wrongly suggested (%)', v_count;
  end if;

  execute $q$select count(*)::int from public.v_review_block_suggestions
    where phone_e164 is null$q$
    into v_count;
  if v_count = 0 then
    raise notice 'PASS: withheld (null phone) calls are excluded from the review view';
  else
    raise exception 'FAIL: null-phone rows in review view (%)', v_count;
  end if;

  execute $q$select count(*)::int from public.v_review_block_suggestions
    where phone_e164 in ('+919000000021', '+919000000022', '+919000000023', '+919000000024')$q$
    into v_count;
  if v_count = 1 then
    raise notice 'PASS: exactly one synthetic row appears in the review view';
  else
    raise exception 'FAIL: synthetic review view rows wrong (%)', v_count;
  end if;
end
$$;

rollback;

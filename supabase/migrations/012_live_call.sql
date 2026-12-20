-- ============================================================================
-- 012_live_call.sql
-- Phase 4 - Live Ticket Tool, Hook Shell & Call-Path Safety
-- Paste order: 12 (run after 011_apply_inbound_result.sql)
--
-- NEW migration after frozen 001-011 (no earlier migration is edited).
-- Defines the Phase 4 database surface for the live call path:
--
--   1. public.apply_ticket_tool(p_tool text, p_interaction_id text,
--      p_args jsonb, p_args_digest text) returns jsonb
--      One atomic transaction for the only mid-call tool create_ticket
--      (LIVE-01, LIVE-02, LIVE-04, LIVE-06, OPS-05, TICKET-02, TICKET-03,
--      TICKET-06, TICKET-07, TICKET-09):
--        - rejects any tool name other than create_ticket;
--        - serialises same-key calls with pg_advisory_xact_lock over
--          hashtextextended(tool:interaction_id:args_digest);
--        - returns the stored tool_requests.response with duplicate=true when
--          the (interaction_id, tool, args_digest) key already exists, so a
--          repeated call creates no second ticket, event or audit row
--          (backed by the 005 unique index tool_requests_idempotency_key);
--        - resolves/creates the contact only from a valid E.164
--          caller_number in call context; a blank/withheld caller creates no
--          contact and leaves contact_id NULL (the post-call pipeline links
--          the anonymous contact later);
--        - creates a tickets row with source='tool', source_call_id NULL,
--          validated type/priority, summary and the 12 allowlisted details
--          fields, due_at only when settings.sla_hours configures the
--          priority, plus one 'created' ticket_events row;
--        - when settings.merge_tickets_hours is set and the contact is known:
--          same-type open ticket -> repeat_call event + repeat_count +1 and
--          priority only raised; else resolved same-type ticket inside the
--          window -> reopen (status open, resolved_at/outcome cleared,
--          repeat_count +1, reopen event); otherwise create new;
--        - writes exactly one tool_requests row (tool='create_ticket', ok=true,
--          args_normalised, args_digest, request, response) and returns the
--          response. The response shape (ok, ticket_id, ticket_number like
--          T-0001, reply) matches what Phase 3 apply_inbound_result reads from
--          tool_requests.response->>'ticket_id' to link a tool ticket later.
--        - never creates a calls row; source_call_id stays NULL until the
--          post-call pipeline links the ticket.
--
--   2. public.caller_context_bundle(p_phone_e164 text) returns jsonb
--      One JSONB bundle with allowlisted contact fields (or null), the latest
--      open/in_progress/waiting_customer ticket (or null), all business_hours,
--      all holidays, active staff_directory rows and settings
--      (transfer_enabled, timezone). Tolerates a NULL/blank/unknown phone.
--      Consumed by the start-hook route added in Plan 04-02.
--
--   3. public.v_review_block_suggestions
--      Review-only view suggesting a block for a caller with more than 10
--      inbound calls on one Asia/Kolkata calendar day (CALLER-04). Created
--      WITH (security_invoker = true) and SELECT granted only to
--      authenticated (anon revoked): a viewer matches zero rows through the
--      base calls RLS (calls_select_active_non_viewer excludes viewers).
--      The view returns the unmasked phone_e164 to authenticated
--      non-viewers; role-aware UI rendering in Phase 5 owns any masking and
--      no RLS policy is changed here.
--
--   4. Idempotent lookup indexes for the live path and review view:
--      calls_phone_day_idx and tickets_contact_open_idx (IF NOT EXISTS).
--
-- No scheduled job is created in Phase 4 (Phase 8 JOB-10 owns scheduling).
--
-- Security (T-4-05): both functions are SECURITY DEFINER with pinned
-- search_path = '' and schema-qualified references; EXECUTE is revoked from
-- public, anon and authenticated and granted only to service_role. The view
-- is security_invoker with SELECT only to authenticated. Existing
-- service-role-only write grants on tool_requests and calls are unchanged.
--
-- Re-runnable: CREATE OR REPLACE FUNCTION/VIEW, CREATE INDEX IF NOT EXISTS,
-- REVOKE/GRANT are idempotent.
--
-- Expected result: "Success. No rows returned" on a fresh project. Re-running
-- the file also succeeds (NOTICEs only).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- apply_ticket_tool(p_tool text, p_interaction_id text, p_args jsonb,
--                   p_args_digest text) -> jsonb
-- ----------------------------------------------------------------------------
create or replace function public.apply_ticket_tool(p_tool text, p_interaction_id text, p_args jsonb, p_args_digest text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_existing public.tool_requests%rowtype;
  v_settings public.settings%rowtype;
  v_interaction_id text;
  v_digest text;
  v_args jsonb;
  v_ticket_type text;
  v_priority_text text;
  v_priority public.ticket_priority;
  v_priority_rank int;
  v_summary text;
  v_details jsonb;
  v_phone text;
  v_contact public.contacts%rowtype;
  v_contact_id uuid;
  v_due_at timestamptz;
  v_merge_hours int;
  v_merge_ticket public.tickets%rowtype;
  v_reopen_ticket public.tickets%rowtype;
  v_ticket_id uuid;
  v_ticket_num bigint;
  v_ticket_number text;
  v_response jsonb;
begin
  -- Validate the tool name: create_ticket is the only mid-call tool.
  if p_tool is distinct from 'create_ticket' then
    raise exception 'unsupported_tool';
  end if;

  -- Canonicalise idempotency keys once; validation, lock, replay lookup and
  -- storage all use the trimmed values so ' x ' and 'x' are the same key.
  v_interaction_id := btrim(coalesce(p_interaction_id, ''));
  if v_interaction_id = '' then
    raise exception 'invalid_interaction_id';
  end if;

  v_digest := btrim(coalesce(p_args_digest, ''));
  if v_digest = '' then
    raise exception 'invalid_args_digest';
  end if;

  if p_args is null or jsonb_typeof(p_args) <> 'object' then
    raise exception 'invalid_args';
  end if;
  v_args := p_args;

  -- Serialise concurrent/replayed calls with the same idempotency key.
  perform pg_advisory_xact_lock(
    hashtextextended(
      coalesce(p_tool, '') || ':' || v_interaction_id || ':' || v_digest,
      0
    )
  );

  -- Idempotent replay: return the stored response with duplicate=true and
  -- create nothing new.
  select tr.*
    into v_existing
    from public.tool_requests tr
   where tr.interaction_id = v_interaction_id
     and tr.tool = p_tool
     and tr.args_digest = v_digest
   limit 1;

  if found then
    return coalesce(v_existing.response, '{}'::jsonb)
      || jsonb_build_object('duplicate', true);
  end if;

  select *
    into v_settings
    from public.settings
   where id = 1;

  if not found then
    raise exception 'settings_row_missing';
  end if;

  v_ticket_type := lower(btrim(coalesce(v_args->>'ticket_type', 'other')));
  if v_ticket_type not in ('estimate_request', 'product_followup', 'complaint', 'callback', 'other') then
    v_ticket_type := 'other';
  end if;

  v_priority_text := lower(btrim(coalesce(v_args->>'priority', 'normal')));
  if v_priority_text in ('urgent', 'high', 'normal', 'low') then
    v_priority := v_priority_text::public.ticket_priority;
  else
    v_priority := 'normal'::public.ticket_priority;
  end if;

  v_summary := left(
    coalesce(
      nullif(btrim(v_args->>'summary'), ''),
      'Follow-up requested (' || v_ticket_type || ')'
    ),
    1000
  );

  v_details := jsonb_strip_nulls(jsonb_build_object(
    'call_intent', nullif(btrim(coalesce(v_args->>'call_intent', '')), ''),
    'customer_name', nullif(btrim(coalesce(v_args->>'customer_name', '')), ''),
    'site_place', nullif(btrim(coalesce(v_args->>'site_place', '')), ''),
    'site_in_vizag', nullif(btrim(coalesce(v_args->>'site_in_vizag', '')), ''),
    'requirements_text', nullif(btrim(coalesce(v_args->>'requirements_text', '')), ''),
    'estimate_required', nullif(btrim(coalesce(v_args->>'estimate_required', '')), ''),
    'product_category', nullif(btrim(coalesce(v_args->>'product_category', '')), ''),
    'brand', nullif(btrim(coalesce(v_args->>'brand', '')), ''),
    'series', nullif(btrim(coalesce(v_args->>'series', '')), ''),
    'quantity_text', nullif(btrim(coalesce(v_args->>'quantity_text', '')), ''),
    'callback_time_text', nullif(btrim(coalesce(v_args->>'callback_time_text', '')), ''),
    'unanswered_question', nullif(btrim(coalesce(v_args->>'unanswered_question', '')), '')
  ));

  -- Caller identity comes only from the normalised call-context number.
  v_phone := nullif(btrim(coalesce(v_args->>'caller_number', '')), '');
  if v_phone is not null and v_phone !~ '^\+[1-9][0-9]{7,14}$' then
    v_phone := null;
  end if;

  v_contact_id := null;
  if v_phone is not null then
    select *
      into v_contact
      from public.contacts
     where phone_e164 = v_phone
       for update;

    if not found then
      insert into public.contacts (phone_e164, name)
      values (v_phone, nullif(btrim(coalesce(v_args->>'customer_name', '')), ''))
      on conflict (phone_e164) do nothing;

      select *
        into v_contact
        from public.contacts
       where phone_e164 = v_phone
         for update;
    end if;

    if v_contact.id is not null then
      v_contact_id := v_contact.id;
    end if;
  end if;

  -- Due time only when settings.sla_hours sets a positive value for the
  -- resolved priority.
  v_due_at := case
    when jsonb_typeof(v_settings.sla_hours) = 'object'
     and (v_settings.sla_hours ? v_priority::text)
     and (v_settings.sla_hours->>v_priority::text) ~ '^[0-9]+(\.[0-9]+)?$'
     and (v_settings.sla_hours->>v_priority::text)::numeric > 0
    then now() + ((v_settings.sla_hours->>v_priority::text)::numeric * interval '1 hour')
    else null
  end;

  v_ticket_id := null;
  v_ticket_num := null;
  v_merge_hours := v_settings.merge_tickets_hours;
  v_priority_rank := case v_priority when 'urgent' then 4 when 'high' then 3 when 'normal' then 2 when 'low' then 1 else 0 end;

  -- Merge/reopen only when merge_tickets_hours is set and the caller is known.
  -- Serialise per contact+type (in addition to the idempotency lock) so two
  -- different interactions, or a concurrent post-call apply, cannot both
  -- create repeat/reopen events or downgrade a raised priority; row locks make
  -- the event check and update atomic against writers that do not take this
  -- advisory lock.
  if v_contact_id is not null and v_merge_hours is not null and v_merge_hours > 0 then
    perform pg_advisory_xact_lock(
      hashtextextended('ticket:' || v_contact_id::text || ':' || v_ticket_type, 0)
    );

    select t.*
      into v_merge_ticket
      from public.tickets t
     where t.contact_id = v_contact_id
       and t.type = v_ticket_type
       and t.status in ('open', 'in_progress', 'waiting_customer')
       and coalesce(t.updated_at, t.created_at) >= now() - make_interval(hours => v_merge_hours)
     order by coalesce(t.updated_at, t.created_at) desc
     limit 1
     for update;

    if found then
      if not exists (
        select 1
          from public.ticket_events te
         where te.ticket_id = v_merge_ticket.id
           and te.kind = 'repeat_call'
           and te.body is not distinct from v_summary
           and te.call_id is null
      ) then
        insert into public.ticket_events (ticket_id, kind, body, call_id, created_by)
        values (v_merge_ticket.id, 'repeat_call', v_summary, null, null);
      end if;

      update public.tickets t
         set repeat_count = coalesce(t.repeat_count, 0) + 1,
             updated_at = now(),
             priority = case
               when v_priority_rank > case t.priority
                 when 'urgent' then 4 when 'high' then 3 when 'normal' then 2 when 'low' then 1 else 0
               end then v_priority
               else t.priority
             end
       where t.id = v_merge_ticket.id;

      v_ticket_id := v_merge_ticket.id;
      v_ticket_num := v_merge_ticket.number;
    else
      select t.*
        into v_reopen_ticket
        from public.tickets t
       where t.contact_id = v_contact_id
         and t.type = v_ticket_type
         and t.status = 'resolved'
         and coalesce(t.updated_at, t.resolved_at, t.created_at) >= now() - make_interval(hours => v_merge_hours)
       order by coalesce(t.updated_at, t.resolved_at, t.created_at) desc
       limit 1
       for update;

      if found then
        update public.tickets t
           set status = 'open',
               resolved_at = null,
               outcome = null,
               updated_at = now(),
               repeat_count = coalesce(t.repeat_count, 0) + 1,
               priority = case
                 when v_priority_rank > case t.priority
                   when 'urgent' then 4 when 'high' then 3 when 'normal' then 2 when 'low' then 1 else 0
                 end then v_priority
                 else t.priority
               end
         where t.id = v_reopen_ticket.id;

        if not exists (
          select 1
            from public.ticket_events te
           where te.ticket_id = v_reopen_ticket.id
             and te.kind = 'reopen'
             and te.body is not distinct from v_summary
             and te.call_id is null
        ) then
          insert into public.ticket_events (ticket_id, kind, body, call_id, created_by)
          values (v_reopen_ticket.id, 'reopen', v_summary, null, null);
        end if;

        v_ticket_id := v_reopen_ticket.id;
        v_ticket_num := v_reopen_ticket.number;
      end if;
    end if;
  end if;

  -- New ticket when neither merged nor reopened.
  if v_ticket_id is null then
    insert into public.tickets (
      contact_id, source_call_id, type, priority, status,
      summary, details, source, due_at
    )
    values (
      v_contact_id, null, v_ticket_type, v_priority, 'open',
      v_summary, v_details, 'tool', v_due_at
    )
    returning id, number into v_ticket_id, v_ticket_num;

    insert into public.ticket_events (ticket_id, kind, body, call_id, created_by)
    values (v_ticket_id, 'created', v_summary, null, null);
  end if;

  v_ticket_number := 'T-' || lpad(v_ticket_num::text, 4, '0');

  v_response := jsonb_build_object(
    'ok', true,
    'ticket_id', v_ticket_id,
    'ticket_number', v_ticket_number,
    'reply', v_ticket_number,
    'duplicate', false
  );

  -- Exactly one tool_requests row per idempotency key (005 unique index is
  -- the backstop behind the advisory lock).
  insert into public.tool_requests (
    tool, interaction_id, request, response,
    args_normalised, args_digest, ok, ms
  )
  values (
    p_tool, v_interaction_id, v_args, v_response,
    v_args, v_digest, true, null
  )
  on conflict (interaction_id, tool, args_digest) do nothing;

  return v_response;
end;
$$;

-- ----------------------------------------------------------------------------
-- caller_context_bundle(p_phone_e164 text) -> jsonb
-- One JSONB bundle for the start-hook full mode (Plan 04-02). Tolerates a
-- NULL, blank or unknown phone. Allowlisted contact fields only; staff rows
-- are filtered to active ones.
-- ----------------------------------------------------------------------------
create or replace function public.caller_context_bundle(p_phone_e164 text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_phone text;
  v_contact_id uuid;
  v_contact jsonb;
  v_open_ticket jsonb;
  v_business_hours jsonb;
  v_holidays jsonb;
  v_staff jsonb;
  v_settings jsonb;
begin
  v_phone := nullif(btrim(coalesce(p_phone_e164, '')), '');
  v_contact := null;
  v_open_ticket := null;
  v_contact_id := null;

  if v_phone is not null then
    select c.id,
           jsonb_build_object(
             'id', c.id,
             'name', c.name,
             'language', c.language,
             'last_summary', c.last_summary,
             'blocked', coalesce(c.blocked, false),
             'is_vip', coalesce(c.is_vip, false)
           )
      into v_contact_id, v_contact
      from public.contacts c
     where c.phone_e164 = v_phone
     limit 1;

    if v_contact_id is not null then
      select jsonb_build_object(
               'id', t.id,
               'number', 'T-' || lpad(t.number::text, 4, '0'),
               'type', t.type,
               'status', t.status,
               'summary', t.summary,
               'updated_at', t.updated_at
             )
        into v_open_ticket
        from public.tickets t
       where t.contact_id = v_contact_id
         and t.status in ('open', 'in_progress', 'waiting_customer')
       order by coalesce(t.updated_at, t.created_at) desc
       limit 1;
    end if;
  end if;

  select coalesce(
           jsonb_agg(
             jsonb_build_object(
               'day_of_week', bh.day_of_week,
               'open_time', bh.open_time,
               'close_time', bh.close_time,
               'closed', coalesce(bh.closed, false)
             )
             order by bh.day_of_week
           ),
           '[]'::jsonb
         )
    into v_business_hours
    from public.business_hours bh;

  select coalesce(
           jsonb_agg(
             jsonb_build_object('day', h.day, 'name', h.name)
             order by h.day
           ),
           '[]'::jsonb
         )
    into v_holidays
    from public.holidays h;

  select coalesce(
           jsonb_agg(
             jsonb_build_object(
               'name', sd.name,
               'phone_e164', sd.phone_e164,
               'days', sd.days,
               'from_time', sd.from_time,
               'to_time', sd.to_time,
               'rank', sd.rank,
               'active', coalesce(sd.active, true)
             )
             order by sd.rank nulls last, sd.name
           ),
           '[]'::jsonb
         )
    into v_staff
    from public.staff_directory sd
   where coalesce(sd.active, true) = true;

  select jsonb_build_object(
           'transfer_enabled', coalesce(s.transfer_enabled, false),
           'timezone', coalesce(s.timezone, 'Asia/Kolkata')
         )
    into v_settings
    from public.settings s
   where s.id = 1;

  if v_settings is null then
    v_settings := jsonb_build_object(
      'transfer_enabled', false,
      'timezone', 'Asia/Kolkata'
    );
  end if;

  return jsonb_build_object(
    'contact', v_contact,
    'open_ticket', v_open_ticket,
    'business_hours', v_business_hours,
    'holidays', v_holidays,
    'staff_directory', v_staff,
    'settings', v_settings
  );
end;
$$;

revoke all on function public.apply_ticket_tool(text, text, jsonb, text) from public, anon, authenticated;
grant execute on function public.apply_ticket_tool(text, text, jsonb, text) to service_role;

revoke all on function public.caller_context_bundle(text) from public, anon, authenticated;
grant execute on function public.caller_context_bundle(text) to service_role;

-- ----------------------------------------------------------------------------
-- Review-only block suggestion view (CALLER-04): inbound non-withheld calls
-- per caller per Asia/Kolkata calendar day with count > 10. security_invoker
-- so the base calls RLS gates rows (viewers get zero rows); SELECT only to
-- authenticated, anon revoked. Phase 5 owns role-aware UI masking.
-- ----------------------------------------------------------------------------
create or replace view public.v_review_block_suggestions
  with (security_invoker = true)
  as
  select
    c.phone_e164,
    ((c.started_at at time zone 'Asia/Kolkata')::date) as call_date,
    count(*)::int as call_count
  from public.calls c
  where c.direction = 'inbound'
    and c.phone_e164 is not null
    and c.started_at is not null
  group by c.phone_e164, ((c.started_at at time zone 'Asia/Kolkata')::date)
  having count(*) > 10;

revoke all on table public.v_review_block_suggestions from public, anon, authenticated;
grant select on table public.v_review_block_suggestions to authenticated;

-- ----------------------------------------------------------------------------
-- Idempotent lookup indexes for the live path and review view.
-- ----------------------------------------------------------------------------
create index if not exists calls_phone_day_idx
  on public.calls (phone_e164, started_at);

create index if not exists tickets_contact_open_idx
  on public.tickets (contact_id, type, status)
  where status in ('open', 'in_progress', 'waiting_customer');

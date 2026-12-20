-- ============================================================================
-- 013_dashboard_operations.sql
-- Phase 5 - Dashboard Reads: Today, Calls, Contacts & Tickets
-- Paste order: 13 (run after 012_live_call.sql; frozen 001-012 unchanged)
--
-- NEW migration after frozen 001-012 (no earlier migration is edited).
-- Defines the Phase 5 dashboard database surface as atomic SECURITY DEFINER
-- functions plus one deactivation trigger and Realtime publication membership:
--
--   1. public.require_dashboard_actor(p_actor uuid, p_roles text[])
--        returns public.profiles
--      Server-side actor validation: the caller must exist in profiles, be
--      active and hold one of the allowed roles. Raises forbidden_actor/42501
--      otherwise. Used by every Phase 5 write function (UI-01, UI-14,
--      T-5-07).
--
--   2. public.update_contact(p_contact_id uuid, p_actor uuid, p_patch jsonb)
--        returns jsonb
--      Admin/manager profile edit (UI-04): allowlisted keys name, email,
--      language, aliases, tags, is_vip. Never touches blocked/do_not_call,
--      score or notes. Idempotent: an unchanged repeat returns changed=false
--      and writes no audit row. Audit stores only field names/booleans/
--      counts/language, never name/email/alias/tag text (T-5-08).
--
--   3. public.set_contact_block(p_contact_id uuid, p_actor uuid,
--        p_blocked boolean, p_reason text) returns jsonb
--      Admin/manager block/unblock (UI-04). Blocking requires a trimmed
--      1-500 char reason; unblocking clears block_reason. Idempotent; audit
--      action contact_block/contact_unblock records only booleans and
--      reason_present (never reason text).
--
--   4. public.add_contact_note(p_contact_id uuid, p_actor uuid, p_body text)
--        returns jsonb
--      Admin/manager/agent note (UI-04). Body trimmed 1-2000 chars. Audit
--      contact_note_added stores only note id and body length (no body text).
--
--   5. public.override_lead_score(p_contact_id uuid, p_actor uuid,
--        p_action text, p_reason text) returns jsonb
--      Admin/manager score lock/unlock (CALLER-06, UI-04) with required
--      trimmed reason 1-500 chars. Preserves score/band, updates score_locked
--      only, runs idempotently and audits score_override with the reason,
--      actor and before/after score/band/locked state (T-5-09).
--
--   6. public.erase_contact(p_contact_id uuid, p_actor uuid, p_reason text)
--        returns jsonb
--      Admin/manager DPDP erasure (PRIV-05). Deletes the contact, their
--      calls, contact notes and follow-ups; deletes raw webhook_events and
--      tool_requests rows for erased interactions; anonymises linked tickets
--      (summary 'Contact erased', details {}, null contact/source/resolution
--      note) and ticket_events bodies/call ids; detaches wallet_entries.call_id
--      without changing any amount so the ledger sum is preserved. Audits
--      contact_erase with reason and counts only; returns counts and
--      audio 'remote_not_stored' (audio is streamed on demand; Sarvam-side
--      retention is an operator runbook checklist, not claimed here). Phase 8
--      owns email/digest delivery.
--
--   7. public.review_call(p_call_id uuid, p_actor uuid, p_action text,
--        p_outcome text, p_transfer_answered boolean, p_reason text)
--        returns jsonb
--      Admin/manager/agent call review (UI-03, CALLER-06): actions
--      correct_outcome (outcome allowlist equals the Phase 2 call_outcome
--      enum), transfer_answered (boolean required), star/unstar. Merges
--      overwritten values into calls.human_override as
--      {value, previous, reason, by, at} for outcome/transfer_answered;
--      idempotent repeats return changed=false with no second audit row;
--      audits call_outcome_override, call_transfer_answered and call_star.
--
--   8. public.update_ticket(p_ticket_id uuid, p_actor uuid, p_patch jsonb)
--        returns jsonb
--      Admin/manager may update any ticket; agent only when
--      assigned_to = p_actor (UI-05, TICKET-05, TICKET-08). Patch keys are
--      restricted to status, outcome, resolution_note and note. Status flow is
--      open -> in_progress -> waiting_customer -> resolved -> closed with only
--      these forward moves allowed:
--        open            -> in_progress, waiting_customer, resolved
--        in_progress     -> waiting_customer, resolved
--        waiting_customer-> resolved
--        resolved        -> closed
--        closed          -> (none)
--      Forward skipping along the chain (for example open -> resolved or
--      in_progress -> resolved without waiting_customer) is allowed and no
--      backward transition is permitted. This graph is the intentional
--      contract mirrored verbatim by 05-UI-SPEC.md and Plan 05-08 (and
--      src/lib/tickets.mjs). Closing an estimate_request requires outcome in
--      won|lost|no_response AND a non-empty resolution_note; non-estimate
--      tickets may close without outcome. first_response_at is set when
--      leaving open if null; resolved_at is set when entering resolved.
--      Inserts status_change/note ticket_events rows and audits ticket_update
--      with status/booleans only (never summary, details or note body).
--      Idempotent same-status or unchanged repeats write no event/audit.
--
--   9. public.return_deactivated_assignee_tickets() returns trigger
--      SECURITY DEFINER trigger function plus AFTER UPDATE OF active trigger
--      profiles_return_deactivated_tickets on public.profiles WHEN
--      (old.active IS TRUE AND new.active IS FALSE): every non-closed ticket
--      assigned to the deactivated user is returned to the unassigned queue
--      (assigned_to = null, updated_at = now()), receives a ticket_events row
--      kind 'assignee_deactivated' and creates a notifications row kind
--      'assignee_deactivated' with ref_id = ticket id::text, sent = false and
--      a ticket-number body. Manager delivery by email/digest is Phase 8
--      (TICKET-08, T-5-11).
--
--  10. Idempotent Realtime publication membership DO block: adds calls,
--      tickets, followups and wallet_entries to supabase_realtime only when
--      each is absent (creating the publication only when it does not exist).
--      Realtime Postgres Changes respects RLS; client subscribers receive
--      signal ids only. Table replica identity is left at its default so
--      DELETE payloads stay primary-key-only (UI-14, T-5-12).
--
-- No new tables or columns are created; no scheduled job is created (Phase 8
-- owns scheduled jobs and notification sending); no hidden price or billing
-- fields are stored. Existing table RLS policies and grants are unchanged:
-- calls/wallet_entries/webhook_events/tool_requests remain service-role-only
-- writes and manager/agent contact/ticket policies stay as created in 006.
--
-- Security (T-5-07): all nine functions are SECURITY DEFINER with pinned
-- search_path = '' and schema-qualified references. EXECUTE is revoked from
-- public, anon and authenticated for every function; the eight service
-- functions grant EXECUTE only to service_role and the trigger function is
-- not user-executable. Actor active/role checks happen inside the database
-- transaction via require_dashboard_actor, never from client-supplied role
-- claims.
--
-- Re-runnable: CREATE OR REPLACE FUNCTION, DROP TRIGGER IF EXISTS / CREATE
-- TRIGGER, the guarded publication DO block and REVOKE/GRANT are idempotent.
--
-- Expected result: "Success. No rows returned" on a fresh project. Re-running
-- the file also succeeds (NOTICEs only).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- require_dashboard_actor(p_actor uuid, p_roles text[]) -> public.profiles
-- Shared server-side actor validation for Phase 5 write functions.
-- ----------------------------------------------------------------------------
create or replace function public.require_dashboard_actor(p_actor uuid, p_roles text[])
returns public.profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_profile public.profiles%rowtype;
begin
  if p_actor is null or p_roles is null or cardinality(p_roles) = 0 then
    raise exception 'forbidden_actor' using errcode = '42501';
  end if;

  select p.*
    into v_profile
    from public.profiles p
   where p.id = p_actor;

  if not found or coalesce(v_profile.active, false) is not true then
    raise exception 'forbidden_actor' using errcode = '42501';
  end if;

  if coalesce(v_profile.role::text = any (p_roles), false) is not true then
    raise exception 'forbidden_actor' using errcode = '42501';
  end if;

  return v_profile;
end;
$$;

-- ----------------------------------------------------------------------------
-- update_contact(p_contact_id uuid, p_actor uuid, p_patch jsonb) -> jsonb
-- Admin/manager profile field edit (UI-04, T-5-08). Allowlisted keys only:
-- name, email, language, aliases, tags, is_vip. Never changes blocked,
-- do_not_call, score, notes or visit fields.
-- ----------------------------------------------------------------------------
create or replace function public.update_contact(p_contact_id uuid, p_actor uuid, p_patch jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old public.contacts%rowtype;
  v_new public.contacts%rowtype;
  v_key text;
  v_name text;
  v_email text;
  v_language text;
  v_aliases text[];
  v_tags text[];
  v_is_vip boolean;
  v_elem jsonb;
  v_item text;
  v_arr text[];
  v_changed boolean;
begin
  perform public.require_dashboard_actor(p_actor, array['admin', 'manager']);

  if p_contact_id is null then
    raise exception 'invalid_payload';
  end if;
  if p_patch is null or jsonb_typeof(p_patch) <> 'object' then
    raise exception 'invalid_payload';
  end if;

  for v_key in
    select k
      from jsonb_object_keys(p_patch) as t(k)
  loop
    if v_key not in ('name', 'email', 'language', 'aliases', 'tags', 'is_vip') then
      raise exception 'invalid_payload';
    end if;
  end loop;

  select c.*
    into v_old
    from public.contacts c
   where c.id = p_contact_id
     for update;

  if not found then
    raise exception 'contact_not_found' using errcode = 'P0002';
  end if;

  if p_patch ? 'name' then
    if jsonb_typeof(p_patch -> 'name') = 'null' then
      v_name := null;
    elsif jsonb_typeof(p_patch -> 'name') = 'string' then
      v_name := nullif(btrim(p_patch ->> 'name'), '');
      if v_name is not null and length(v_name) > 200 then
        raise exception 'invalid_payload';
      end if;
    else
      raise exception 'invalid_payload';
    end if;
  end if;

  if p_patch ? 'email' then
    if jsonb_typeof(p_patch -> 'email') = 'null' then
      v_email := null;
    elsif jsonb_typeof(p_patch -> 'email') = 'string' then
      v_email := nullif(btrim(p_patch ->> 'email'), '');
      if v_email is not null then
        if length(v_email) > 320 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
          raise exception 'invalid_payload';
        end if;
      end if;
    else
      raise exception 'invalid_payload';
    end if;
  end if;

  if p_patch ? 'language' then
    if jsonb_typeof(p_patch -> 'language') = 'null' then
      v_language := null;
    elsif jsonb_typeof(p_patch -> 'language') = 'string' then
      v_language := nullif(btrim(p_patch ->> 'language'), '');
      if v_language is not null and length(v_language) > 40 then
        raise exception 'invalid_payload';
      end if;
    else
      raise exception 'invalid_payload';
    end if;
  end if;

  foreach v_key in array array['aliases', 'tags'] loop
    if p_patch ? v_key then
      if jsonb_typeof(p_patch -> v_key) = 'null' then
        v_arr := '{}'::text[];
      elsif jsonb_typeof(p_patch -> v_key) <> 'array' then
        raise exception 'invalid_payload';
      else
        v_arr := '{}'::text[];
        for v_elem in
          select elem
            from jsonb_array_elements(p_patch -> v_key) as t(elem)
        loop
          if jsonb_typeof(v_elem) <> 'string' then
            raise exception 'invalid_payload';
          end if;
          v_item := btrim(v_elem #>> '{}');
          if v_item <> '' then
            if length(v_item) > 80 then
              raise exception 'invalid_payload';
            end if;
            if not (v_item = any (v_arr)) then
              v_arr := array_append(v_arr, v_item);
              if cardinality(v_arr) > 50 then
                raise exception 'invalid_payload';
              end if;
            end if;
          end if;
        end loop;
      end if;
      if v_key = 'aliases' then
        v_aliases := v_arr;
      else
        v_tags := v_arr;
      end if;
    end if;
  end loop;

  if p_patch ? 'is_vip' then
    if jsonb_typeof(p_patch -> 'is_vip') <> 'boolean' then
      raise exception 'invalid_payload';
    end if;
    v_is_vip := (p_patch ->> 'is_vip')::boolean;
  end if;

  v_changed :=
    (p_patch ? 'name' and v_name is distinct from v_old.name)
    or (p_patch ? 'email' and v_email is distinct from v_old.email)
    or (p_patch ? 'language' and v_language is distinct from v_old.language)
    or (p_patch ? 'aliases' and v_aliases is distinct from v_old.aliases)
    or (p_patch ? 'tags' and v_tags is distinct from v_old.tags)
    or (p_patch ? 'is_vip' and v_is_vip is distinct from v_old.is_vip);

  if not v_changed then
    return jsonb_build_object(
      'ok', true,
      'changed', false,
      'contact', jsonb_build_object(
        'id', v_old.id,
        'name', v_old.name,
        'email', v_old.email,
        'language', v_old.language,
        'aliases', to_jsonb(coalesce(v_old.aliases, '{}'::text[])),
        'tags', to_jsonb(coalesce(v_old.tags, '{}'::text[])),
        'is_vip', coalesce(v_old.is_vip, false)
      )
    );
  end if;

  update public.contacts c
     set name = case when p_patch ? 'name' then v_name else c.name end,
         email = case when p_patch ? 'email' then v_email else c.email end,
         language = case when p_patch ? 'language' then v_language else c.language end,
         aliases = case when p_patch ? 'aliases' then v_aliases else c.aliases end,
         tags = case when p_patch ? 'tags' then v_tags else c.tags end,
         is_vip = case when p_patch ? 'is_vip' then v_is_vip else c.is_vip end
   where c.id = p_contact_id
  returning * into v_new;

  insert into public.audit_log (user_id, action, entity, entity_id, before, after)
  values (
    p_actor,
    'contact_update',
    'contact',
    p_contact_id::text,
    jsonb_build_object(
      'has_name', v_old.name is not null,
      'has_email', v_old.email is not null,
      'language', v_old.language,
      'tag_count', coalesce(cardinality(v_old.tags), 0),
      'alias_count', coalesce(cardinality(v_old.aliases), 0),
      'is_vip', coalesce(v_old.is_vip, false)
    ),
    jsonb_build_object(
      'changed_fields', (
        select coalesce(jsonb_agg(k), '[]'::jsonb)
          from jsonb_object_keys(p_patch) as t(k)
      ),
      'has_name', v_new.name is not null,
      'has_email', v_new.email is not null,
      'language', v_new.language,
      'tag_count', coalesce(cardinality(v_new.tags), 0),
      'alias_count', coalesce(cardinality(v_new.aliases), 0),
      'is_vip', coalesce(v_new.is_vip, false)
    )
  );

  return jsonb_build_object(
    'ok', true,
    'changed', true,
    'contact', jsonb_build_object(
      'id', v_new.id,
      'name', v_new.name,
      'email', v_new.email,
      'language', v_new.language,
      'aliases', to_jsonb(coalesce(v_new.aliases, '{}'::text[])),
      'tags', to_jsonb(coalesce(v_new.tags, '{}'::text[])),
      'is_vip', coalesce(v_new.is_vip, false)
    )
  );
end;
$$;

-- ----------------------------------------------------------------------------
-- set_contact_block(p_contact_id uuid, p_actor uuid, p_blocked boolean,
--                   p_reason text) -> jsonb
-- Admin/manager block/unblock (UI-04, T-5-08). Blocking requires a trimmed
-- 1-500 char reason; unblocking clears block_reason. Idempotent; reason text
-- stays on the contact row, never in audit_log.
-- ----------------------------------------------------------------------------
create or replace function public.set_contact_block(p_contact_id uuid, p_actor uuid, p_blocked boolean, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old public.contacts%rowtype;
  v_reason text;
  v_new_reason text;
begin
  perform public.require_dashboard_actor(p_actor, array['admin', 'manager']);

  if p_contact_id is null or p_blocked is null then
    raise exception 'invalid_payload';
  end if;

  v_reason := nullif(btrim(coalesce(p_reason, '')), '');
  if p_blocked is true then
    if v_reason is null or length(v_reason) > 500 then
      raise exception 'invalid_reason';
    end if;
    v_new_reason := v_reason;
  else
    v_new_reason := null;
  end if;

  select c.*
    into v_old
    from public.contacts c
   where c.id = p_contact_id
     for update;

  if not found then
    raise exception 'contact_not_found' using errcode = 'P0002';
  end if;

  if coalesce(v_old.blocked, false) = p_blocked
     and v_old.block_reason is not distinct from v_new_reason then
    return jsonb_build_object(
      'ok', true,
      'changed', false,
      'blocked', coalesce(v_old.blocked, false),
      'block_reason', v_old.block_reason
    );
  end if;

  update public.contacts c
     set blocked = p_blocked,
         block_reason = v_new_reason
   where c.id = p_contact_id;

  insert into public.audit_log (user_id, action, entity, entity_id, before, after)
  values (
    p_actor,
    case when p_blocked then 'contact_block' else 'contact_unblock' end,
    'contact',
    p_contact_id::text,
    jsonb_build_object('blocked', coalesce(v_old.blocked, false)),
    jsonb_build_object('blocked', p_blocked, 'reason_present', v_new_reason is not null)
  );

  return jsonb_build_object(
    'ok', true,
    'changed', true,
    'blocked', p_blocked,
    'block_reason', v_new_reason
  );
end;
$$;

-- ----------------------------------------------------------------------------
-- add_contact_note(p_contact_id uuid, p_actor uuid, p_body text) -> jsonb
-- Admin/manager/agent note (UI-04). Trimmed body 1-2000 chars; audit stores
-- only note id and body length, never the body text.
-- ----------------------------------------------------------------------------
create or replace function public.add_contact_note(p_contact_id uuid, p_actor uuid, p_body text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_body text;
  v_note public.contact_notes%rowtype;
begin
  perform public.require_dashboard_actor(p_actor, array['admin', 'manager', 'agent']);

  if p_contact_id is null then
    raise exception 'invalid_payload';
  end if;

  v_body := btrim(coalesce(p_body, ''));
  if v_body = '' or length(v_body) > 2000 then
    raise exception 'invalid_note';
  end if;

  perform 1
     from public.contacts c
    where c.id = p_contact_id;

  if not found then
    raise exception 'contact_not_found' using errcode = 'P0002';
  end if;

  insert into public.contact_notes (contact_id, body, created_by)
  values (p_contact_id, v_body, p_actor)
  returning * into v_note;

  insert into public.audit_log (user_id, action, entity, entity_id, before, after)
  values (
    p_actor,
    'contact_note_added',
    'contact',
    p_contact_id::text,
    null,
    jsonb_build_object('note_id', v_note.id, 'body_length', length(v_body))
  );

  return jsonb_build_object(
    'ok', true,
    'note', jsonb_build_object(
      'id', v_note.id,
      'contact_id', v_note.contact_id,
      'body', v_note.body,
      'created_by', v_note.created_by,
      'created_at', v_note.created_at
    )
  );
end;
$$;

-- ----------------------------------------------------------------------------
-- override_lead_score(p_contact_id uuid, p_actor uuid, p_action text,
--                     p_reason text) -> jsonb
-- Admin/manager score lock/unlock (CALLER-06, UI-04). Required trimmed reason
-- 1-500 chars. Preserves score/band; idempotent; audits score_override with
-- actor, action, reason and before/after state.
-- ----------------------------------------------------------------------------
create or replace function public.override_lead_score(p_contact_id uuid, p_actor uuid, p_action text, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_action text;
  v_reason text;
  v_locked boolean;
  v_old public.contacts%rowtype;
  v_new public.contacts%rowtype;
begin
  perform public.require_dashboard_actor(p_actor, array['admin', 'manager']);

  if p_contact_id is null then
    raise exception 'invalid_payload';
  end if;

  v_action := lower(btrim(coalesce(p_action, '')));
  if v_action not in ('lock', 'unlock') then
    raise exception 'invalid_action';
  end if;

  v_reason := nullif(btrim(coalesce(p_reason, '')), '');
  if v_reason is null or length(v_reason) > 500 then
    raise exception 'invalid_reason';
  end if;

  select c.*
    into v_old
    from public.contacts c
   where c.id = p_contact_id
     for update;

  if not found then
    raise exception 'contact_not_found' using errcode = 'P0002';
  end if;

  v_locked := (v_action = 'lock');

  if coalesce(v_old.score_locked, false) = v_locked then
    return jsonb_build_object(
      'ok', true,
      'changed', false,
      'score', v_old.score,
      'band', v_old.band,
      'score_locked', coalesce(v_old.score_locked, false)
    );
  end if;

  update public.contacts c
     set score_locked = v_locked
   where c.id = p_contact_id
  returning * into v_new;

  insert into public.audit_log (user_id, action, entity, entity_id, before, after)
  values (
    p_actor,
    'score_override',
    'contact',
    p_contact_id::text,
    jsonb_build_object(
      'score_locked', coalesce(v_old.score_locked, false),
      'score', v_old.score,
      'band', v_old.band
    ),
    jsonb_build_object(
      'action', v_action,
      'score_locked', v_locked,
      'score', v_new.score,
      'band', v_new.band,
      'reason', v_reason
    )
  );

  return jsonb_build_object(
    'ok', true,
    'changed', true,
    'score', v_new.score,
    'band', v_new.band,
    'score_locked', v_locked
  );
end;
$$;

-- ----------------------------------------------------------------------------
-- erase_contact(p_contact_id uuid, p_actor uuid, p_reason text) -> jsonb
-- Admin/manager DPDP erasure (PRIV-05, T-5-08). Removes the contact, calls,
-- contact notes and follow-ups; removes raw webhook_events/tool_requests rows
-- for erased interactions; anonymises tickets and ticket_events; detaches
-- wallet_entries.call_id while preserving the ledger sum; audits
-- contact_erase with reason and counts only. Returns counts and audio state
-- remote_not_stored (audio is streamed on demand and nothing is stored by the
-- dashboard; Sarvam-side retention is handled by the operator runbook).
-- ----------------------------------------------------------------------------
create or replace function public.erase_contact(p_contact_id uuid, p_actor uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text;
  v_contact public.contacts%rowtype;
  v_call_ids uuid[];
  v_interaction_ids text[];
  v_ticket_ids uuid[];
  v_notes int;
  v_wallet int;
  v_tickets int;
  v_webhook int;
  v_tool int;
  v_calls int;
  v_followups int;
  v_contacts int;
begin
  perform public.require_dashboard_actor(p_actor, array['admin', 'manager']);

  if p_contact_id is null then
    raise exception 'invalid_payload';
  end if;

  v_reason := nullif(btrim(coalesce(p_reason, '')), '');
  if v_reason is null or length(v_reason) > 500 then
    raise exception 'invalid_reason';
  end if;

  select c.*
    into v_contact
    from public.contacts c
   where c.id = p_contact_id
     for update;

  if not found then
    raise exception 'contact_not_found' using errcode = 'P0002';
  end if;

  select coalesce(array_agg(c.id), '{}'::uuid[])
    into v_call_ids
    from public.calls c
   where c.contact_id = p_contact_id;

  select coalesce(array_agg(c.interaction_id), '{}'::text[])
    into v_interaction_ids
    from public.calls c
   where c.contact_id = p_contact_id
     and c.interaction_id is not null;

  select coalesce(array_agg(t.id), '{}'::uuid[])
    into v_ticket_ids
    from public.tickets t
   where t.contact_id = p_contact_id
      or t.source_call_id = any (v_call_ids);

  -- Detach wallet usage rows from erased calls without deleting rows or
  -- touching amounts, so the ledger sum is preserved.
  update public.wallet_entries we
     set call_id = null
   where we.call_id = any (v_call_ids);
  get diagnostics v_wallet = row_count;

  -- Contact notes carry the note body: delete them outright.
  delete from public.contact_notes cn
   where cn.contact_id = p_contact_id;
  get diagnostics v_notes = row_count;

  -- Tickets stay for staff history but become anonymous.
  update public.tickets t
     set contact_id = null,
         source_call_id = null,
         summary = 'Contact erased',
         details = '{}'::jsonb,
         resolution_note = null
   where t.id = any (v_ticket_ids);
  get diagnostics v_tickets = row_count;

  update public.ticket_events te
     set body = null,
         call_id = null
   where te.ticket_id = any (v_ticket_ids)
      or te.call_id = any (v_call_ids);

  -- Raw Sarvam/tool rows may contain phone numbers and transcripts.
  delete from public.webhook_events we
   where we.source = 'sarvam'
     and we.interaction_id = any (v_interaction_ids);
  get diagnostics v_webhook = row_count;

  delete from public.tool_requests tr
   where tr.interaction_id = any (v_interaction_ids);
  get diagnostics v_tool = row_count;

  -- Calls must go before follow-ups (calls.followup_id references follow-ups)
  -- and before the contact row.
  delete from public.calls c
   where c.contact_id = p_contact_id;
  get diagnostics v_calls = row_count;

  delete from public.followups f
   where f.contact_id = p_contact_id
      or f.source_call_id = any (v_call_ids)
      or f.done_call_id = any (v_call_ids);
  get diagnostics v_followups = row_count;

  delete from public.contacts c
   where c.id = p_contact_id;
  get diagnostics v_contacts = row_count;

  insert into public.audit_log (user_id, action, entity, entity_id, before, after)
  values (
    p_actor,
    'contact_erase',
    'contact',
    p_contact_id::text,
    null,
    jsonb_build_object(
      'reason', v_reason,
      'counts', jsonb_build_object(
        'contact_deleted', v_contacts,
        'calls_deleted', v_calls,
        'notes_deleted', v_notes,
        'tickets_anonymised', v_tickets,
        'followups_deleted', v_followups,
        'raw_events_deleted', v_webhook,
        'tool_requests_deleted', v_tool,
        'wallet_rows_detached', v_wallet
      )
    )
  );

  return jsonb_build_object(
    'ok', true,
    'erased', true,
    'counts', jsonb_build_object(
      'contact_deleted', v_contacts,
      'calls_deleted', v_calls,
      'notes_deleted', v_notes,
      'tickets_anonymised', v_tickets,
      'followups_deleted', v_followups,
      'raw_events_deleted', v_webhook,
      'tool_requests_deleted', v_tool,
      'wallet_rows_detached', v_wallet
    ),
    'audio', 'remote_not_stored'
  );
end;
$$;

-- ----------------------------------------------------------------------------
-- review_call(p_call_id uuid, p_actor uuid, p_action text, p_outcome text,
--             p_transfer_answered boolean, p_reason text) -> jsonb
-- Admin/manager/agent call review (UI-03, CALLER-06, T-5-09). Actions:
-- correct_outcome (Phase 2 call_outcome allowlist), transfer_answered
-- (boolean), star/unstar. Merges human_override keys with value/previous/
-- reason/by/at; idempotent repeats write no second audit row.
-- ----------------------------------------------------------------------------
create or replace function public.review_call(p_call_id uuid, p_actor uuid, p_action text, p_outcome text, p_transfer_answered boolean, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_action text;
  v_outcome text;
  v_transferred boolean;
  v_reason text;
  v_star boolean;
  v_now_text text;
  v_override jsonb;
  v_new_override jsonb;
  v_call public.calls%rowtype;
  v_new public.calls%rowtype;
begin
  perform public.require_dashboard_actor(p_actor, array['admin', 'manager', 'agent']);

  if p_call_id is null then
    raise exception 'invalid_payload';
  end if;

  v_action := lower(btrim(coalesce(p_action, '')));
  if v_action not in ('correct_outcome', 'transfer_answered', 'star', 'unstar') then
    raise exception 'invalid_action';
  end if;

  v_reason := nullif(btrim(coalesce(p_reason, '')), '');
  if v_reason is not null and length(v_reason) > 500 then
    raise exception 'invalid_reason';
  end if;

  select c.*
    into v_call
    from public.calls c
   where c.id = p_call_id
     for update;

  if not found then
    raise exception 'call_not_found' using errcode = 'P0002';
  end if;

  v_override := coalesce(v_call.human_override, '{}'::jsonb);
  v_now_text := to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"');

  if v_action = 'correct_outcome' then
    v_outcome := lower(btrim(coalesce(p_outcome, '')));
    if v_outcome not in (
      'info_given', 'ticket_created', 'callback_requested', 'visit_planned',
      'transferred', 'message_taken', 'abandoned', 'spam', 'other'
    ) then
      raise exception 'invalid_outcome';
    end if;

    v_transferred := (v_outcome = 'transferred')
      or lower(coalesce(v_call.end_reason, '')) = 'call_transfer';

    if v_call.outcome is not distinct from v_outcome
       and v_call.transferred is not distinct from v_transferred
       and (v_transferred or v_call.transfer_answered is null) then
      return jsonb_build_object(
        'ok', true,
        'changed', false,
        'call', jsonb_build_object(
          'id', v_call.id,
          'outcome', v_call.outcome,
          'transferred', v_call.transferred,
          'transfer_answered', v_call.transfer_answered,
          'starred_for_archive', v_call.starred_for_archive,
          'human_override', v_call.human_override
        )
      );
    end if;

    v_new_override := v_override || jsonb_build_object(
      'outcome', jsonb_build_object(
        'value', v_outcome,
        'previous', v_call.outcome,
        'reason', coalesce(v_reason, ''),
        'by', p_actor::text,
        'at', v_now_text
      )
    );

    update public.calls c
       set outcome = v_outcome,
           transferred = v_transferred,
           transfer_answered = case when v_transferred then c.transfer_answered else null end,
           human_override = v_new_override
     where c.id = p_call_id
    returning * into v_new;

    insert into public.audit_log (user_id, action, entity, entity_id, before, after)
    values (
      p_actor,
      'call_outcome_override',
      'call',
      p_call_id::text,
      jsonb_build_object('outcome', v_call.outcome),
      jsonb_build_object('outcome', v_outcome, 'reason', v_reason)
    );

    return jsonb_build_object(
      'ok', true,
      'changed', true,
      'call', jsonb_build_object(
        'id', v_new.id,
        'outcome', v_new.outcome,
        'transferred', v_new.transferred,
        'transfer_answered', v_new.transfer_answered,
        'starred_for_archive', v_new.starred_for_archive,
        'human_override', v_new.human_override
      )
    );
  elsif v_action = 'transfer_answered' then
    if p_transfer_answered is null then
      raise exception 'invalid_payload';
    end if;

    if v_call.transferred is not true then
      raise exception 'call_not_transferred';
    end if;

    if v_call.transfer_answered is not distinct from p_transfer_answered then
      return jsonb_build_object(
        'ok', true,
        'changed', false,
        'call', jsonb_build_object(
          'id', v_call.id,
          'outcome', v_call.outcome,
          'transferred', v_call.transferred,
          'transfer_answered', v_call.transfer_answered,
          'starred_for_archive', v_call.starred_for_archive,
          'human_override', v_call.human_override
        )
      );
    end if;

    v_new_override := v_override || jsonb_build_object(
      'transfer_answered', jsonb_build_object(
        'value', p_transfer_answered,
        'previous', v_call.transfer_answered,
        'reason', coalesce(v_reason, ''),
        'by', p_actor::text,
        'at', v_now_text
      )
    );

    update public.calls c
       set transfer_answered = p_transfer_answered,
           human_override = v_new_override
     where c.id = p_call_id
    returning * into v_new;

    insert into public.audit_log (user_id, action, entity, entity_id, before, after)
    values (
      p_actor,
      'call_transfer_answered',
      'call',
      p_call_id::text,
      jsonb_build_object('transfer_answered', v_call.transfer_answered),
      jsonb_build_object('transfer_answered', p_transfer_answered, 'reason', v_reason)
    );

    return jsonb_build_object(
      'ok', true,
      'changed', true,
      'call', jsonb_build_object(
        'id', v_new.id,
        'outcome', v_new.outcome,
        'transferred', v_new.transferred,
        'transfer_answered', v_new.transfer_answered,
        'starred_for_archive', v_new.starred_for_archive,
        'human_override', v_new.human_override
      )
    );
  else
    v_star := (v_action = 'star');

    if v_call.starred_for_archive is not distinct from v_star then
      return jsonb_build_object(
        'ok', true,
        'changed', false,
        'call', jsonb_build_object(
          'id', v_call.id,
          'outcome', v_call.outcome,
          'transferred', v_call.transferred,
          'transfer_answered', v_call.transfer_answered,
          'starred_for_archive', v_call.starred_for_archive,
          'human_override', v_call.human_override
        )
      );
    end if;

    update public.calls c
       set starred_for_archive = v_star
     where c.id = p_call_id
    returning * into v_new;

    insert into public.audit_log (user_id, action, entity, entity_id, before, after)
    values (
      p_actor,
      'call_star',
      'call',
      p_call_id::text,
      jsonb_build_object('starred_for_archive', v_call.starred_for_archive),
      jsonb_build_object('starred_for_archive', v_star, 'reason', v_reason)
    );

    return jsonb_build_object(
      'ok', true,
      'changed', true,
      'call', jsonb_build_object(
        'id', v_new.id,
        'outcome', v_new.outcome,
        'transferred', v_new.transferred,
        'transfer_answered', v_new.transfer_answered,
        'starred_for_archive', v_new.starred_for_archive,
        'human_override', v_new.human_override
      )
    );
  end if;
end;
$$;

-- ----------------------------------------------------------------------------
-- update_ticket(p_ticket_id uuid, p_actor uuid, p_patch jsonb) -> jsonb
-- Admin/manager any ticket; agent only when assigned_to = p_actor
-- (UI-05, TICKET-05, TICKET-08, T-5-09). Patch keys: status, outcome,
-- resolution_note, note.
--
-- Intentional transition graph (mirrored verbatim by 05-UI-SPEC.md and Plan
-- 05-08 / src/lib/tickets.mjs): forward skipping along the chain is allowed
-- and no backward transitions are permitted:
--   open             -> in_progress | waiting_customer | resolved
--   in_progress      -> waiting_customer | resolved
--   waiting_customer -> resolved
--   resolved         -> closed
--   closed           -> none
-- Closing an estimate_request requires outcome in won|lost|no_response AND
-- a non-empty resolution_note. outcome/resolution_note are rejected unless
-- the effective status is closed and the ticket is an estimate_request.
-- ----------------------------------------------------------------------------
create or replace function public.update_ticket(p_ticket_id uuid, p_actor uuid, p_patch jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor public.profiles%rowtype;
  v_old public.tickets%rowtype;
  v_new public.tickets%rowtype;
  v_key text;
  v_note text;
  v_outcome_text text;
  v_new_status text;
  v_new_outcome text;
  v_new_resolution_note text;
  v_first_response timestamptz;
  v_resolved timestamptz;
  v_status_changed boolean;
  v_closing_now boolean;
  v_meta_changed boolean;
  v_changed boolean;
begin
  v_actor := public.require_dashboard_actor(p_actor, array['admin', 'manager', 'agent']);

  if p_ticket_id is null then
    raise exception 'invalid_payload';
  end if;
  if p_patch is null or jsonb_typeof(p_patch) <> 'object' then
    raise exception 'invalid_payload';
  end if;

  for v_key in
    select k
      from jsonb_object_keys(p_patch) as t(k)
  loop
    if v_key not in ('status', 'outcome', 'resolution_note', 'note') then
      raise exception 'invalid_payload';
    end if;
  end loop;

  select t.*
    into v_old
    from public.tickets t
   where t.id = p_ticket_id
     for update;

  if not found then
    raise exception 'ticket_not_found' using errcode = 'P0002';
  end if;

  if v_actor.role::text = 'agent' and v_old.assigned_to is distinct from p_actor then
    raise exception 'forbidden_actor' using errcode = '42501';
  end if;

  v_new_status := v_old.status::text;
  v_new_outcome := v_old.outcome;
  v_new_resolution_note := v_old.resolution_note;
  v_first_response := v_old.first_response_at;
  v_resolved := v_old.resolved_at;
  v_note := null;
  v_status_changed := false;
  v_closing_now := false;
  v_meta_changed := false;

  if p_patch ? 'note' then
    if jsonb_typeof(p_patch -> 'note') <> 'string' then
      raise exception 'invalid_note';
    end if;
    v_note := btrim(p_patch ->> 'note');
    if v_note = '' or length(v_note) > 2000 then
      raise exception 'invalid_note';
    end if;
  end if;

  if p_patch ? 'outcome' then
    if jsonb_typeof(p_patch -> 'outcome') = 'null' then
      v_new_outcome := null;
    elsif jsonb_typeof(p_patch -> 'outcome') = 'string' then
      v_outcome_text := lower(btrim(p_patch ->> 'outcome'));
      if v_outcome_text = '' then
        v_new_outcome := null;
      elsif v_outcome_text in ('won', 'lost', 'no_response') then
        v_new_outcome := v_outcome_text;
      else
        raise exception 'invalid_outcome';
      end if;
    else
      raise exception 'invalid_outcome';
    end if;
  end if;

  if p_patch ? 'resolution_note' then
    if jsonb_typeof(p_patch -> 'resolution_note') = 'null' then
      v_new_resolution_note := null;
    elsif jsonb_typeof(p_patch -> 'resolution_note') = 'string' then
      v_new_resolution_note := nullif(btrim(p_patch ->> 'resolution_note'), '');
      if v_new_resolution_note is not null and length(v_new_resolution_note) > 2000 then
        raise exception 'invalid_payload';
      end if;
    else
      raise exception 'invalid_payload';
    end if;
  end if;

  if p_patch ? 'status' then
    if jsonb_typeof(p_patch -> 'status') <> 'string' then
      raise exception 'invalid_status';
    end if;
    v_new_status := lower(btrim(p_patch ->> 'status'));
    if v_new_status not in ('open', 'in_progress', 'waiting_customer', 'resolved', 'closed') then
      raise exception 'invalid_status';
    end if;

    if v_new_status <> v_old.status::text then
      -- Forward-skip transition graph (intentional contract mirrored by
      -- 05-UI-SPEC.md and Plan 05-08 / tickets.mjs): no backward moves, no
      -- open -> closed jump, closed is terminal.
      if not (
        (v_old.status::text = 'open' and v_new_status in ('in_progress', 'waiting_customer', 'resolved'))
        or (v_old.status::text = 'in_progress' and v_new_status in ('waiting_customer', 'resolved'))
        or (v_old.status::text = 'waiting_customer' and v_new_status = 'resolved')
        or (v_old.status::text = 'resolved' and v_new_status = 'closed')
      ) then
        raise exception 'invalid_ticket_transition' using errcode = 'P0001';
      end if;
      v_status_changed := true;
    end if;
  end if;

  if (p_patch ? 'outcome' or p_patch ? 'resolution_note')
     and (v_new_status <> 'closed' or v_old.type <> 'estimate_request') then
    raise exception 'invalid_ticket_close' using errcode = 'P0001';
  end if;

  if v_old.type = 'estimate_request' and v_new_status = 'closed' and v_old.status::text <> 'closed' then
    v_closing_now := true;
    if not (p_patch ? 'outcome')
       or v_new_outcome is null
       or v_new_outcome not in ('won', 'lost', 'no_response')
       or not (p_patch ? 'resolution_note')
       or v_new_resolution_note is null then
      raise exception 'invalid_ticket_close' using errcode = 'P0001';
    end if;
  end if;

  if v_new_outcome is distinct from v_old.outcome
     or v_new_resolution_note is distinct from v_old.resolution_note then
    v_meta_changed := true;
  end if;

  v_changed := v_status_changed or v_meta_changed or v_note is not null;

  if not v_changed then
    return jsonb_build_object(
      'ok', true,
      'changed', false,
      'ticket', jsonb_build_object(
        'id', v_old.id,
        'number_label', 'T-' || lpad(v_old.number::text, 4, '0'),
        'type', v_old.type,
        'priority', v_old.priority::text,
        'status', v_old.status::text,
        'summary', v_old.summary,
        'details', v_old.details,
        'assigned_to', v_old.assigned_to,
        'due_at', v_old.due_at,
        'first_response_at', v_old.first_response_at,
        'resolved_at', v_old.resolved_at,
        'outcome', v_old.outcome,
        'resolution_note', v_old.resolution_note,
        'repeat_count', v_old.repeat_count,
        'updated_at', v_old.updated_at
      )
    );
  end if;

  if v_status_changed then
    v_first_response := case
      when v_old.status::text = 'open' and v_old.first_response_at is null and v_new_status <> 'open'
      then now()
      else v_old.first_response_at
    end;
    v_resolved := case
      when v_new_status = 'resolved' and v_old.resolved_at is null
      then now()
      else v_old.resolved_at
    end;
  end if;

  update public.tickets t
     set status = v_new_status::public.ticket_status,
         outcome = v_new_outcome,
         resolution_note = v_new_resolution_note,
         first_response_at = v_first_response,
         resolved_at = v_resolved,
         updated_at = now()
   where t.id = p_ticket_id
  returning * into v_new;

  if v_status_changed then
    insert into public.ticket_events (ticket_id, kind, body, call_id, created_by)
    values (p_ticket_id, 'status_change', v_old.status::text || ' -> ' || v_new_status, null, p_actor);
  end if;

  if v_note is not null then
    insert into public.ticket_events (ticket_id, kind, body, call_id, created_by)
    values (p_ticket_id, 'note', v_note, null, p_actor);
  end if;

  insert into public.audit_log (user_id, action, entity, entity_id, before, after)
  values (
    p_actor,
    'ticket_update',
    'ticket',
    p_ticket_id::text,
    jsonb_build_object(
      'status', v_old.status::text,
      'assigned', v_old.assigned_to is not null,
      'outcome', v_old.outcome,
      'resolution_note_present', v_old.resolution_note is not null
    ),
    jsonb_build_object(
      'status', v_new.status::text,
      'outcome', v_new.outcome,
      'resolution_note_present', v_new.resolution_note is not null,
      'note_added', v_note is not null
    )
  );

  return jsonb_build_object(
    'ok', true,
    'changed', true,
    'ticket', jsonb_build_object(
      'id', v_new.id,
      'number_label', 'T-' || lpad(v_new.number::text, 4, '0'),
      'type', v_new.type,
      'priority', v_new.priority::text,
      'status', v_new.status::text,
      'summary', v_new.summary,
      'details', v_new.details,
      'assigned_to', v_new.assigned_to,
      'due_at', v_new.due_at,
      'first_response_at', v_new.first_response_at,
      'resolved_at', v_new.resolved_at,
      'outcome', v_new.outcome,
      'resolution_note', v_new.resolution_note,
      'repeat_count', v_new.repeat_count,
      'updated_at', v_new.updated_at
    )
  );
end;
$$;

-- ----------------------------------------------------------------------------
-- return_deactivated_assignee_tickets() -> trigger
-- Trigger function: when profiles.active changes true -> false, every
-- non-closed ticket assigned to that user returns to the unassigned queue
-- with an assignee_deactivated event row and a manager notification row
-- (TICKET-08, T-5-11). Delivery by email/digest is Phase 8.
-- ----------------------------------------------------------------------------
create or replace function public.return_deactivated_assignee_tickets()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ticket record;
begin
  if old.active is true and new.active is false then
    for v_ticket in
      select t.id, t.number
        from public.tickets t
       where t.assigned_to = new.id
         and t.status <> 'closed'
       order by t.number
    loop
      update public.tickets t
         set assigned_to = null,
             updated_at = now()
       where t.id = v_ticket.id;

      insert into public.ticket_events (ticket_id, kind, body, call_id, created_by)
      values (
        v_ticket.id,
        'assignee_deactivated',
        'Returned to the unassigned queue after assignee deactivation',
        null,
        null
      );

      insert into public.notifications (kind, ref_id, body, sent)
      values (
        'assignee_deactivated',
        v_ticket.id::text,
        'Ticket T-' || lpad(v_ticket.number::text, 4, '0')
          || ' returned to the unassigned queue (assignee deactivated)',
        false
      );
    end loop;
  end if;

  return new;
end;
$$;

drop trigger if exists profiles_return_deactivated_tickets on public.profiles;
create trigger profiles_return_deactivated_tickets
  after update of active on public.profiles
  for each row
  when (old.active is true and new.active is false)
  execute function public.return_deactivated_assignee_tickets();

-- ----------------------------------------------------------------------------
-- Realtime publication membership (UI-14, T-5-12)
-- Idempotent: create supabase_realtime only when absent; otherwise add each
-- missing table. Realtime Postgres Changes respects RLS so viewers only see
-- rows their role can read; client subscribers handle signal ids only.
-- Table replica identity is left at its default (DELETE payloads stay
-- primary-key-only); no full row image is published.
-- ----------------------------------------------------------------------------
do $$
declare
  v_table text;
begin
  if exists (
    select 1
      from pg_catalog.pg_publication
     where pubname = 'supabase_realtime'
  ) then
    foreach v_table in array array['calls', 'tickets', 'followups', 'wallet_entries'] loop
      if not exists (
        select 1
          from pg_catalog.pg_publication_tables
         where pubname = 'supabase_realtime'
           and schemaname = 'public'
           and tablename = v_table
      ) then
        execute format('alter publication supabase_realtime add table public.%I', v_table);
      end if;
    end loop;
  else
    execute 'create publication supabase_realtime for table public.calls, public.tickets, public.followups, public.wallet_entries';
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- Grants: service-role-only execute for the eight dashboard functions; the
-- trigger function is not user-executable. No table grants or policies change.
-- ----------------------------------------------------------------------------
revoke all on function public.require_dashboard_actor(uuid, text[]) from public, anon, authenticated;
revoke all on function public.update_contact(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.set_contact_block(uuid, uuid, boolean, text) from public, anon, authenticated;
revoke all on function public.add_contact_note(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.override_lead_score(uuid, uuid, text, text) from public, anon, authenticated;
revoke all on function public.erase_contact(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.review_call(uuid, uuid, text, text, boolean, text) from public, anon, authenticated;
revoke all on function public.update_ticket(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.return_deactivated_assignee_tickets() from public, anon, authenticated;

grant execute on function public.require_dashboard_actor(uuid, text[]) to service_role;
grant execute on function public.update_contact(uuid, uuid, jsonb) to service_role;
grant execute on function public.set_contact_block(uuid, uuid, boolean, text) to service_role;
grant execute on function public.add_contact_note(uuid, uuid, text) to service_role;
grant execute on function public.override_lead_score(uuid, uuid, text, text) to service_role;
grant execute on function public.erase_contact(uuid, uuid, text) to service_role;
grant execute on function public.review_call(uuid, uuid, text, text, boolean, text) to service_role;
grant execute on function public.update_ticket(uuid, uuid, jsonb) to service_role;

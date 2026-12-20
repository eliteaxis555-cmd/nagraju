-- ============================================================================
-- 011_apply_inbound_result.sql
-- Phase 3 - Atomic Post-Call Pipeline & Call Recording
-- Paste order: 11 (run after 010_pipeline_schema_additions.sql)
--
-- Purpose: one SECURITY DEFINER function, public.apply_inbound_result(
-- p_event_id bigint, p_result jsonb), that applies a normalised inbound-call
-- plan envelope in ONE transaction: caller resolution, call upsert, wallet
-- charge, ticket link/create/merge/reopen, manual callback, do-not-call,
-- abandoned missed-call follow-up, lead score, review flags, audio
-- archive_pending and event processed. Any raised exception rolls the whole
-- transaction back; replaying the same event id returns already_processed
-- without touching any row.
--
-- Step-to-requirement map:
--   (0) event guard (lock event row, interaction_id match, processed
--       short-circuit) - PIPE-02; webhook_events unique (source, interaction_id)
--   (1) caller resolution + name/alias rules - CALLER-01, CALLER-02, PIPE-02
--   (2) call upsert by interaction_id - PIPE-02, PIPE-03, PIPE-09, PIPE-10
--   (3) contact call_count/last_call_at/last_summary/flags - CALLER-01/02/05
--   (4) wallet charge once per call - WALLET-02
--   (5) ticket link/create/merge/reopen/priority/due - PIPE-05, TICKET-02,
--       TICKET-03, TICKET-06, TICKET-07, TICKET-09
--   (6) manual callback follow-up + supersede - PIPE-06
--   (7) do-not-call flag + cancel open outbound follow-ups - PIPE-08
--   (8) abandoned missed_call follow-up - PIPE-04
--   (9) lead score / history / lock / stale guard - PIPE-07, CALLER-05
--   (10) review flags stored on the call in step (2) - PIPE-09, PIPE-10
--   (11) audio archive_pending mode - PIPE-10
--   (12) mark webhook event processed + PII-free summary - PIPE-02
--
-- Phase 1 guards relied on: webhook_events unique (source, interaction_id);
-- contacts.phone_e164 unique; wallet_entries.call_id unique;
-- one_ticket_per_call_type; one_open_callback; one_followup_per_call_kind
-- (010); enforce_monotonic_last_event_at() on calls and contacts (005).
--
-- Security (T-3-07): SECURITY DEFINER with pinned empty search_path = '' and
-- schema-qualified references; EXECUTE revoked from public, anon and
-- authenticated and granted only to service_role. The returned summary is
-- ids/counts/flags only - never phone numbers, names, transcripts or payload
-- text.
--
-- Also defines two small service-role-only SECURITY DEFINER helpers used by
-- the Edge handlers for atomic failure bookkeeping without PII leaks:
--   public.mark_webhook_event_failed(p_event_id bigint, p_error text)
--   public.mark_webhook_event_ignored(p_event_id bigint, p_reason text)
-- Both only advance non-terminal rows (received/failed); a processed event is
-- never flipped back to failed/ignored (they raise a clear marker instead).
--
-- Re-runnable (D-02): CREATE OR REPLACE FUNCTION and REVOKE/GRANT are
-- idempotent.
--
-- Expected result: "Success. No rows returned" on a fresh project. Re-running
-- the file also succeeds (NOTICEs only).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- apply_inbound_result(p_event_id bigint, p_result jsonb) -> jsonb
-- ----------------------------------------------------------------------------
create or replace function public.apply_inbound_result(p_event_id bigint, p_result jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event_interaction text;
  v_event_state text;
  v_settings public.settings%rowtype;
  v_contact public.contacts%rowtype;
  v_interaction_id text;
  v_started_at timestamptz;
  v_ended_at timestamptz;
  v_event_time timestamptz;
  v_duration numeric;
  v_customer_name text;
  v_phone text;
  v_withheld boolean;
  v_do_not_call boolean;
  v_visit_planned boolean;
  v_abandoned boolean;
  v_call_id uuid;
  v_contact_id uuid;
  v_contact_created boolean;
  v_contact_existed boolean;
  v_is_new_call boolean;
  v_agent_id uuid;
  v_agent_version int;
  v_catalog_version int;
  v_ticket_id uuid;
  v_ticket_action text;
  v_tool_ticket_id uuid;
  v_new_ticket_id uuid;
  v_merge_ticket_id uuid;
  v_reopen_ticket_id uuid;
  v_ticket_type text;
  v_priority public.ticket_priority;
  v_summary text;
  v_details jsonb;
  v_due_at timestamptz;
  v_merge_ticket public.tickets%rowtype;
  v_reopen_ticket public.tickets%rowtype;
  v_merge_hours int;
  v_prev_last_event_at timestamptz;
  v_callback_created boolean;
  v_missed_call_created boolean;
  v_score_plan jsonb;
  v_locked boolean;
  v_history jsonb;
  v_score_applied boolean;
  v_score_stale boolean;
  v_skipped_reason text;
  v_billed int;
  v_charge numeric;
  v_final_charge numeric;
  v_charged boolean;
  v_priority_rank int;
  v_tool_ticket_exists boolean;
  v_tries int;
  v_new_flags text[];
  v_variables jsonb;
  v_transcript jsonb;
  v_archive_required boolean;
  v_audio_state text;
  v_call_contact_id uuid;
  v_existing_call_contact_id uuid;
  v_created_contact_id uuid;
  v_call_review_flags text[];
  v_ticket_event_inserted boolean;
  v_outcome text;
begin
  -- ==========================================================================
  -- Initialisation block (BEFORE any step runs): neutral defaults first,
  -- then parse every p_result input once. v_phone is assigned BEFORE
  -- v_withheld; v_do_not_call and v_visit_planned are assigned here before
  -- steps (3), (6), (7) and (8) consume them. No input is re-derived later.
  -- ==========================================================================
  v_call_id := null;
  v_contact_id := null;
  v_contact_created := false;
  v_contact_existed := false;
  v_is_new_call := false;
  v_agent_id := null;
  v_agent_version := null;
  v_catalog_version := null;
  v_ticket_id := null;
  v_ticket_action := 'none';
  v_tool_ticket_id := null;
  v_new_ticket_id := null;
  v_merge_ticket_id := null;
  v_reopen_ticket_id := null;
  v_ticket_type := null;
  v_priority := null;
  v_summary := null;
  v_details := null;
  v_due_at := null;
  v_merge_hours := null;
  v_prev_last_event_at := null;
  v_callback_created := false;
  v_missed_call_created := false;
  v_score_plan := coalesce(p_result->'score_plan', '{}'::jsonb);
  v_locked := false;
  v_history := '[]'::jsonb;
  v_score_applied := false;
  v_score_stale := false;
  v_skipped_reason := null;
  v_billed := null;
  v_charge := null;
  v_final_charge := null;
  v_charged := false;
  v_tries := null;
  v_new_flags := '{}'::text[];
  v_variables := '{}'::jsonb;
  v_transcript := null;
  v_archive_required := false;
  v_audio_state := null;
  v_call_contact_id := null;
  v_existing_call_contact_id := null;
  v_created_contact_id := null;
  v_call_review_flags := '{}'::text[];
  v_ticket_event_inserted := false;
  v_outcome := null;

  v_interaction_id := p_result->>'interaction_id';
  v_started_at := nullif(p_result->>'started_at','')::timestamptz;
  v_ended_at := nullif(p_result->>'ended_at','')::timestamptz;
  v_event_time := coalesce(v_ended_at, v_started_at, now());
  v_duration := nullif(p_result->>'duration_sec','')::numeric;
  v_customer_name := btrim(coalesce(p_result->>'customer_name',''));
  v_phone := nullif(btrim(coalesce(p_result->>'phone_e164','')),'');
  v_withheld := coalesce((p_result->>'withheld')::boolean, v_phone is null);
  v_do_not_call := coalesce((p_result->>'do_not_call')::boolean,false);
  v_visit_planned := coalesce((p_result->>'visit_planned')::boolean,false);
  if v_withheld then
    v_phone := null;
  end if;
  v_abandoned := coalesce((p_result->>'abandoned')::boolean, false);

  -- ==========================================================================
  -- (0) Event guard: lock the event row, validate interaction_id and
  -- short-circuit an already-processed event. webhook_events unique
  -- (source, interaction_id) from 004 is the outer replay backstop.
  -- ==========================================================================
  select we.interaction_id, we.state
    into v_event_interaction, v_event_state
    from public.webhook_events we
   where we.id = p_event_id
     for update;

  if not found then
    raise exception 'webhook_event_not_found';
  end if;

  if v_event_interaction is distinct from v_interaction_id then
    raise exception 'interaction_id_mismatch';
  end if;

  if v_event_state = 'processed' then
    return jsonb_build_object(
      'ok', true,
      'already_processed', true,
      'event_state', 'processed'
    );
  end if;

  select *
    into v_settings
    from public.settings
   where id = 1;

  if not found then
    raise exception 'settings_row_missing';
  end if;

  -- ==========================================================================
  -- (1) Caller resolution + name/alias rules (CALLER-01, CALLER-02).
  -- Withheld numbers get one NEW anonymous contact per call (never reused
  -- across calls); a repeat apply for an existing interaction_id reuses the
  -- existing call's contact. Known numbers resolve or insert by the unique
  -- phone_e164.
  -- ==========================================================================
  select c.contact_id
    into v_existing_call_contact_id
    from public.calls c
   where c.interaction_id = v_interaction_id
   limit 1;

  if v_withheld then
    if v_existing_call_contact_id is not null then
      select *
        into v_contact
        from public.contacts
       where id = v_existing_call_contact_id
         for update;
      if found then
        v_contact_id := v_contact.id;
        v_contact_created := false;
        v_contact_existed := true;
      end if;
    end if;
    if v_contact_id is null then
      insert into public.contacts (phone_e164, name)
      values (null, nullif(v_customer_name, ''))
      returning * into v_contact;
      v_contact_id := v_contact.id;
      v_created_contact_id := v_contact.id;
      v_contact_created := true;
      v_contact_existed := false;
    end if;
  else
    select *
      into v_contact
      from public.contacts
     where phone_e164 = v_phone
       for update;
    v_contact_existed := found;
    if not v_contact_existed then
      insert into public.contacts (phone_e164, name)
      values (v_phone, nullif(v_customer_name, ''))
      on conflict (phone_e164) do nothing;
      if found then
        v_contact_created := true;
      else
        v_contact_created := false;
      end if;
      select *
        into v_contact
        from public.contacts
       where phone_e164 = v_phone
         for update;
    else
      v_contact_created := false;
    end if;
    v_contact_id := v_contact.id;
  end if;

  if v_contact_id is null then
    raise exception 'contact_upsert_failed';
  end if;

  v_prev_last_event_at := v_contact.last_event_at;
  v_locked := coalesce(v_contact.score_locked, false);

  -- ==========================================================================
  -- (2) Call upsert by interaction_id (PIPE-02, PIPE-03, PIPE-09, PIPE-10).
  -- Lookup locals are assigned BEFORE the insert; review flags become a
  -- text[]; variables carry raw_out_of_enum when present; audio_state is the
  -- computed archive state for new rows. Existing rows UPDATE with COALESCE
  -- preservation, OR-monotonic transferred/visit_planned and a preserved
  -- audio_state once archived/archiving/archive_pending.
  -- ==========================================================================
  v_agent_id := (
    select a.id
      from public.agents a
     where a.sarvam_app_id = p_result->>'app_id'
     limit 1
  );
  v_agent_version := nullif(p_result->>'app_version','')::int;
  v_catalog_version := coalesce(
    (
      select av.catalog_version
        from public.agent_versions av
       where av.agent_id = v_agent_id
         and av.app_version = v_agent_version
       order by av.id desc
       limit 1
    ),
    v_settings.published_catalog_version
  );

  v_new_flags := array(
    select jsonb_array_elements_text(
      case
        when jsonb_typeof(coalesce(p_result->'review_flags', '[]'::jsonb)) = 'array'
        then coalesce(p_result->'review_flags', '[]'::jsonb)
        else '[]'::jsonb
      end
    )
  );

  v_variables := (
    case
      when jsonb_typeof(p_result->'variables') = 'object'
      then p_result->'variables'
      else '{}'::jsonb
    end
  ) || (
    case
      when jsonb_typeof(coalesce(p_result->'raw_out_of_enum', '[]'::jsonb)) = 'array'
       and jsonb_array_length(coalesce(p_result->'raw_out_of_enum', '[]'::jsonb)) > 0
      then jsonb_build_object('raw_out_of_enum', p_result->'raw_out_of_enum')
      else '{}'::jsonb
    end
  );

  v_transcript := case
    when p_result ? 'transcript' and jsonb_typeof(p_result->'transcript') <> 'null'
    then p_result->'transcript'
    else null
  end;

  v_archive_required := coalesce(
    (v_settings.audio_mode = 'all')
    or (
      v_settings.audio_mode = 'flagged_only'
      and (
        p_result->>'call_intent' = 'complaint'
        or p_result->>'sentiment' = 'negative'
        or p_result->>'urgency' = 'high'
      )
    ),
    false
  );

  v_outcome := coalesce(
    nullif(p_result->>'call_outcome',''),
    case when v_abandoned then 'abandoned' else null end
  );

  insert into public.calls (
    interaction_id, direction, purpose, contact_id, phone_e164,
    dialed_number, deployment_id, agent_id, agent_version, catalog_version,
    started_at, ended_at, duration_sec, transcript, variables,
    intent, outcome, sentiment, urgency, language,
    product_category, brand, series, quantity_text, site_in_vizag,
    estimate_required, quoted_items, visit_branch, visit_time_text,
    unanswered_question, summary, transferred, end_reason,
    visit_planned, review_flags, review_state, audio_state, last_event_at
  )
  values (
    v_interaction_id, 'inbound', 'inbound', v_contact_id, v_phone,
    nullif(p_result->>'dialed_number',''),
    nullif(p_result->>'deployment_id',''),
    v_agent_id, v_agent_version, v_catalog_version,
    v_started_at, v_ended_at, v_duration,
    v_transcript, v_variables,
    nullif(p_result->>'call_intent',''),
    v_outcome,
    nullif(p_result->>'sentiment',''),
    nullif(p_result->>'urgency',''),
    nullif(p_result->>'language',''),
    nullif(p_result->>'product_category',''),
    nullif(p_result->>'brand',''),
    nullif(p_result->>'series',''),
    nullif(p_result->>'quantity_text',''),
    nullif(p_result->>'site_in_vizag',''),
    nullif(p_result->>'estimate_required',''),
    nullif(p_result->>'quoted_items',''),
    nullif(p_result->>'visit_branch',''),
    nullif(p_result->>'visit_time_text',''),
    nullif(p_result->>'unanswered_question',''),
    nullif(p_result->>'summary',''),
    coalesce((p_result->>'transferred')::boolean, false),
    nullif(p_result->>'end_reason',''),
    coalesce((p_result->>'visit_planned')::boolean, false),
    v_new_flags,
    case when cardinality(v_new_flags) > 0 then 'flagged' else 'none' end,
    case when v_archive_required then 'archive_pending' else 'remote' end,
    v_event_time
  )
  on conflict (interaction_id) do nothing
  returning id into v_call_id;

  if v_call_id is not null then
    v_is_new_call := true;
  else
    v_is_new_call := false;
    update public.calls c
       set contact_id = coalesce(c.contact_id, v_contact_id),
           phone_e164 = coalesce(v_phone, c.phone_e164),
           dialed_number = coalesce(nullif(p_result->>'dialed_number',''), c.dialed_number),
           deployment_id = coalesce(nullif(p_result->>'deployment_id',''), c.deployment_id),
           agent_id = coalesce(v_agent_id, c.agent_id),
           agent_version = coalesce(v_agent_version, c.agent_version),
           catalog_version = coalesce(v_catalog_version, c.catalog_version),
           started_at = coalesce(v_started_at, c.started_at),
           ended_at = coalesce(v_ended_at, c.ended_at),
           duration_sec = coalesce(v_duration, c.duration_sec),
           transcript = coalesce(v_transcript, c.transcript),
           variables = coalesce(nullif(v_variables, '{}'::jsonb), c.variables),
           intent = coalesce(nullif(p_result->>'call_intent',''), c.intent),
           outcome = coalesce(v_outcome, c.outcome),
           sentiment = coalesce(nullif(p_result->>'sentiment',''), c.sentiment),
           urgency = coalesce(nullif(p_result->>'urgency',''), c.urgency),
           language = coalesce(nullif(p_result->>'language',''), c.language),
           product_category = coalesce(nullif(p_result->>'product_category',''), c.product_category),
           brand = coalesce(nullif(p_result->>'brand',''), c.brand),
           series = coalesce(nullif(p_result->>'series',''), c.series),
           quantity_text = coalesce(nullif(p_result->>'quantity_text',''), c.quantity_text),
           site_in_vizag = coalesce(nullif(p_result->>'site_in_vizag',''), c.site_in_vizag),
           estimate_required = coalesce(nullif(p_result->>'estimate_required',''), c.estimate_required),
           quoted_items = coalesce(nullif(p_result->>'quoted_items',''), c.quoted_items),
           visit_branch = coalesce(nullif(p_result->>'visit_branch',''), c.visit_branch),
           visit_time_text = coalesce(nullif(p_result->>'visit_time_text',''), c.visit_time_text),
           unanswered_question = coalesce(nullif(p_result->>'unanswered_question',''), c.unanswered_question),
           summary = coalesce(nullif(p_result->>'summary',''), c.summary),
           transferred = coalesce(c.transferred, false) or coalesce((p_result->>'transferred')::boolean, false),
           end_reason = coalesce(nullif(p_result->>'end_reason',''), c.end_reason),
           visit_planned = coalesce(c.visit_planned, false) or coalesce((p_result->>'visit_planned')::boolean, false),
           review_flags = case when cardinality(v_new_flags) > 0 then v_new_flags else c.review_flags end,
           review_state = case when cardinality(v_new_flags) > 0 then 'flagged' else coalesce(c.review_state, 'none') end,
           audio_state = case
             when c.audio_state in ('archived','archiving','archive_pending') then c.audio_state
             when v_archive_required then 'archive_pending'
             else coalesce(c.audio_state, 'remote')
           end,
           last_event_at = v_event_time
     where c.interaction_id = v_interaction_id
     returning c.id, c.contact_id into v_call_id, v_call_contact_id;

    if v_call_id is null then
      raise exception 'call_upsert_failed';
    end if;

    -- Follow the existing call's contact so later steps update the same row.
    v_contact_id := coalesce(v_call_contact_id, v_contact_id);

    -- If a new contact was created in this transaction but the existing call
    -- already belongs to another contact, remove the unused just-created row.
    if v_contact_created
       and v_created_contact_id is not null
       and v_created_contact_id is distinct from v_contact_id then
      delete
        from public.contacts
       where id = v_created_contact_id;
      v_contact_created := false;
    end if;
  end if;

  -- ==========================================================================
  -- (3) Contact counters and flags in TWO separate statements
  -- (CALLER-01, CALLER-02, CALLER-05). The first UPDATE always runs: it
  -- recomputes call_count as the exact count of the contact's call rows
  -- (including late/out-of-order calls) and ORs do_not_call/visit_planned.
  -- It does NOT write last_event_at, so NEW.last_event_at = OLD.last_event_at
  -- and the 005 monotonic trigger passes even for a stale event.
  -- ==========================================================================
  update public.contacts c
     set call_count = (
           select count(*)::int
             from public.calls ca
            where ca.contact_id = v_contact_id
         ),
         do_not_call = coalesce(c.do_not_call, false) or v_do_not_call,
         visit_planned = coalesce(c.visit_planned, false) or v_visit_planned
   where c.id = v_contact_id;

  -- The second UPDATE is the monotonic one: last_call_at (max), last_summary
  -- (non-empty new), name/alias rules and last_event_at = v_event_time. When
  -- v_event_time is older the 005 trigger returns OLD and neutralises the
  -- whole row, so an older event cannot move fields backwards or add aliases.
  update public.contacts c
     set last_call_at = case
           when v_started_at is not null
                and (c.last_call_at is null or v_started_at > c.last_call_at)
           then v_started_at
           else c.last_call_at
         end,
         last_summary = coalesce(nullif(p_result->>'summary',''), c.last_summary),
         name = case
           when v_customer_name <> '' and coalesce(btrim(c.name), '') = '' then v_customer_name
           else c.name
         end,
         aliases = case
           when v_customer_name <> ''
                and coalesce(btrim(c.name), '') <> ''
                and lower(btrim(c.name)) <> lower(v_customer_name)
                and not exists (
                  select 1
                    from unnest(coalesce(c.aliases, '{}'::text[])) as a(alias)
                   where lower(btrim(a.alias)) = lower(v_customer_name)
                )
           then coalesce(c.aliases, '{}'::text[]) || array[v_customer_name]
           else coalesce(c.aliases, '{}'::text[])
         end,
         last_event_at = v_event_time
   where c.id = v_contact_id;

  -- ==========================================================================
  -- (4) Wallet (WALLET-02): store the precomputed plan charge once per call.
  -- Never recompute or overwrite a stored charge (past calls keep their
  -- charge); the client rate only is stored; usage rows carry gst_amount 0
  -- (GST only on top-ups). wallet_entries.call_id unique is the backstop.
  -- ==========================================================================
  v_billed := nullif(p_result->'wallet_plan'->>'billed_minutes','')::int;
  v_charge := nullif(p_result->'wallet_plan'->>'charge','')::numeric;

  if v_charge is not null and v_charge > 0 and v_billed is not null and v_billed > 0 then
    update public.calls c
       set billed_minutes = coalesce(c.billed_minutes, v_billed),
           charge = coalesce(c.charge, round(v_charge, 2))
     where c.id = v_call_id;

    select c.charge
      into v_final_charge
      from public.calls c
     where c.id = v_call_id;

    if v_final_charge is not null and v_final_charge > 0
       and not exists (
         select 1 from public.wallet_entries w where w.call_id = v_call_id
       ) then
      insert into public.wallet_entries (kind, amount, gst_amount, reference, note, call_id, created_by)
      values ('usage', -1 * v_final_charge, 0, null, 'per-call charge', v_call_id, null);
    end if;
  end if;

  v_charged := exists (
    select 1 from public.wallet_entries w where w.call_id = v_call_id
  );

  -- ==========================================================================
  -- (5) Ticket step (PIPE-05, TICKET-02, TICKET-03, TICKET-06, TICKET-07,
  -- TICKET-09). Assign plan locals first; link a tool-created ticket found
  -- via tool_requests when present; otherwise create a post_call ticket from
  -- the plan, honouring merge/reopen only when merge_tickets_hours is set.
  -- ==========================================================================
  v_ticket_type := nullif(p_result->'ticket_plan'->>'ticket_type','');
  v_priority := nullif(p_result->'ticket_plan'->>'priority','')::public.ticket_priority;
  v_summary := coalesce(
    nullif(btrim(p_result->'ticket_plan'->>'summary'), ''),
    'Follow-up requested (' || coalesce(v_ticket_type, 'ticket') || ')'
  );
  v_details := jsonb_strip_nulls(jsonb_build_object(
    'call_intent', nullif(p_result->>'call_intent',''),
    'customer_name', nullif(v_customer_name,''),
    'site_place', nullif(p_result->'variables'->>'site_place',''),
    'site_in_vizag', nullif(p_result->>'site_in_vizag',''),
    'requirements_text', nullif(p_result->'variables'->>'requirements_text',''),
    'estimate_required', nullif(p_result->>'estimate_required',''),
    'product_category', nullif(p_result->>'product_category',''),
    'brand', nullif(p_result->>'brand',''),
    'series', nullif(p_result->>'series',''),
    'quantity_text', nullif(p_result->>'quantity_text',''),
    'callback_time_text', nullif(p_result->'callback'->>'time_text',''),
    'unanswered_question', nullif(p_result->>'unanswered_question','')
  ));
  v_due_at := case
    when v_priority is not null
     and jsonb_typeof(v_settings.sla_hours) = 'object'
     and (v_settings.sla_hours ? v_priority::text)
     and (v_settings.sla_hours->>v_priority::text) ~ '^[0-9]+(\.[0-9]+)?$'
     and (v_settings.sla_hours->>v_priority::text)::numeric > 0
    then v_event_time + ((v_settings.sla_hours->>v_priority::text)::numeric * interval '1 hour')
    else null
  end;

  select c.ticket_id
    into v_ticket_id
    from public.calls c
   where c.id = v_call_id;

  if v_ticket_id is null then
    select (q.ticket_id_text)::uuid
      into v_tool_ticket_id
      from (
        select tr.response->>'ticket_id' as ticket_id_text
          from public.tool_requests tr
         where tr.interaction_id = v_interaction_id
           and tr.tool = 'create_ticket'
           and tr.ok = true
           and tr.response ? 'ticket_id'
           and (tr.response->>'ticket_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
         order by tr.created_at asc
         limit 1
      ) q;

    v_tool_ticket_exists := false;
    if v_tool_ticket_id is not null then
      v_tool_ticket_exists := exists (
        select 1 from public.tickets t where t.id = v_tool_ticket_id
      );
    end if;

    if v_tool_ticket_exists then
      update public.tickets t
         set source_call_id = coalesce(t.source_call_id, v_call_id),
             contact_id = coalesce(t.contact_id, v_contact_id)
       where t.id = v_tool_ticket_id;
      v_ticket_id := v_tool_ticket_id;
      v_ticket_action := 'tool_linked';
    elsif p_result->'ticket_plan'->>'action' = 'create'
      and v_ticket_type in ('estimate_request','product_followup','complaint','callback','other') then
      v_merge_hours := v_settings.merge_tickets_hours;

      if v_merge_hours is not null and v_merge_hours > 0 then
        -- Serialise merges/reopens per contact+type with the live create_ticket
        -- tool (migration 012) so concurrent tool/post-call applies cannot
        -- duplicate events or downgrade a raised priority.
        perform pg_advisory_xact_lock(
          hashtextextended('ticket:' || v_contact_id::text || ':' || v_ticket_type, 0)
        );

        select t.*
          into v_merge_ticket
          from public.tickets t
         where t.contact_id = v_contact_id
           and t.type = v_ticket_type
           and t.status in ('open','in_progress','waiting_customer')
           and coalesce(t.updated_at, t.created_at) >= (
             coalesce(v_started_at, v_event_time) - make_interval(hours => v_merge_hours)
           )
         order by coalesce(t.updated_at, t.created_at) desc
         limit 1
         for update;

        if found then
          v_merge_ticket_id := v_merge_ticket.id;
          v_ticket_event_inserted := false;
          if not exists (
            select 1
              from public.ticket_events te
             where te.ticket_id = v_merge_ticket_id
               and te.call_id = v_call_id
               and te.kind = 'repeat_call'
          ) then
            insert into public.ticket_events (ticket_id, kind, body, call_id, created_by)
            values (v_merge_ticket_id, 'repeat_call', v_summary, v_call_id, null);
            v_ticket_event_inserted := true;
          end if;

          if v_ticket_event_inserted then
            v_priority_rank := case v_priority when 'urgent' then 4 when 'high' then 3 when 'normal' then 2 when 'low' then 1 else 0 end;
            update public.tickets t
               set repeat_count = coalesce(t.repeat_count, 0) + 1,
                   updated_at = now(),
                   priority = case
                     when v_priority is not null and v_priority_rank > case t.priority
                       when 'urgent' then 4 when 'high' then 3 when 'normal' then 2 when 'low' then 1 else 0
                     end then v_priority
                     else t.priority
                   end
             where t.id = v_merge_ticket_id;
          end if;

          v_ticket_id := v_merge_ticket_id;
          v_ticket_action := 'merged';
        else
          select t.*
            into v_reopen_ticket
            from public.tickets t
           where t.contact_id = v_contact_id
             and t.type = v_ticket_type
             and t.status = 'resolved'
             and coalesce(t.updated_at, t.resolved_at, t.created_at) >= (
               coalesce(v_started_at, v_event_time) - make_interval(hours => v_merge_hours)
             )
           order by coalesce(t.updated_at, t.resolved_at, t.created_at) desc
           limit 1
           for update;

          if found then
            v_reopen_ticket_id := v_reopen_ticket.id;
            v_priority_rank := case v_priority when 'urgent' then 4 when 'high' then 3 when 'normal' then 2 when 'low' then 1 else 0 end;
            update public.tickets t
               set status = 'open',
                   resolved_at = null,
                   outcome = null,
                   updated_at = now(),
                   repeat_count = coalesce(t.repeat_count, 0) + 1,
                   priority = case
                     when v_priority is not null and v_priority_rank > case t.priority
                       when 'urgent' then 4 when 'high' then 3 when 'normal' then 2 when 'low' then 1 else 0
                     end then v_priority
                     else t.priority
                   end
             where t.id = v_reopen_ticket_id;

            if not exists (
              select 1
                from public.ticket_events te
               where te.ticket_id = v_reopen_ticket_id
                 and te.call_id = v_call_id
                 and te.kind = 'reopen'
            ) then
              insert into public.ticket_events (ticket_id, kind, body, call_id, created_by)
              values (v_reopen_ticket_id, 'reopen', v_summary, v_call_id, null);
            end if;

            v_ticket_id := v_reopen_ticket_id;
            v_ticket_action := 'reopened';
          end if;
        end if;
      end if;

      if v_ticket_id is null then
        if not exists (select 1 from public.tickets where source_call_id = v_call_id and type = v_ticket_type) then
          insert into public.tickets (
            contact_id, source_call_id, type, priority, status,
            summary, details, source, due_at
          )
          values (
            v_contact_id, v_call_id, v_ticket_type,
            coalesce(v_priority, 'normal'::public.ticket_priority),
            'open', v_summary, v_details, 'post_call', v_due_at
          )
          returning id into v_new_ticket_id;

          insert into public.ticket_events (ticket_id, kind, body, call_id, created_by)
          values (v_new_ticket_id, 'created', v_summary, v_call_id, null);

          v_ticket_id := v_new_ticket_id;
          v_ticket_action := 'created';
        else
          select t.id
            into v_ticket_id
            from public.tickets t
           where t.source_call_id = v_call_id
             and t.type = v_ticket_type
           order by t.created_at asc
           limit 1;
          v_ticket_action := 'existing';
        end if;
      end if;
    end if;
  end if;

  if v_ticket_id is not null then
    update public.calls c
       set ticket_id = coalesce(c.ticket_id, v_ticket_id)
     where c.id = v_call_id;
  end if;

  -- ==========================================================================
  -- (6) Callback follow-up (PIPE-06): one manual callback per call with the
  -- verbatim requested_text and resolved due_at (nullable); only older open
  -- callbacks (source call started before this call) are superseded, and no
  -- row is inserted while a newer open callback exists. Suppressed when
  -- do_not_call.
  -- ==========================================================================
  if coalesce((p_result->'callback'->>'requested')::boolean, false) and not v_do_not_call then
    if not exists (
      select 1
        from public.followups f
       where f.source_call_id = v_call_id
         and f.kind = 'callback'
    ) then
      update public.followups f
         set status = 'superseded',
             updated_at = now()
       where f.contact_id = v_contact_id
         and f.kind = 'callback'
         and f.status in ('scheduled','dialing','needs_review')
         and f.source_call_id is distinct from v_call_id
         and coalesce(
               (
                 select ca.started_at
                   from public.calls ca
                  where ca.id = f.source_call_id
               ),
               f.created_at
             ) < coalesce(v_started_at, v_event_time);

      insert into public.followups (
        contact_id, ticket_id, kind, status, mode, phone_e164,
        requested_text, due_at, source_call_id, attempts
      )
      select
        v_contact_id, v_ticket_id, 'callback', 'scheduled', 'manual',
        coalesce(nullif(p_result->'callback'->>'number_e164',''), v_phone),
        nullif(btrim(p_result->'callback'->>'time_text'), ''),
        nullif(p_result->'callback'->>'due_at','')::timestamptz,
        v_call_id, 0
      where not exists (
        select 1
          from public.followups f
         where f.contact_id = v_contact_id
           and f.kind = 'callback'
           and f.status in ('scheduled','dialing','needs_review')
      );

      if found then
        v_callback_created := true;
      end if;
    end if;
  end if;

  -- ==========================================================================
  -- (7) Do-not-call (PIPE-08): v_do_not_call was parsed in the initialisation
  -- block; step (3) ORs it onto the contact. Cancel every open outbound
  -- follow-up for the contact (callback, message, missed_call).
  -- ==========================================================================
  if v_do_not_call then
    update public.followups f
       set status = 'cancelled',
           updated_at = now()
     where f.contact_id = v_contact_id
       and f.status in ('scheduled','dialing','needs_review')
       and f.kind in ('callback','message','missed_call');
  end if;

  -- ==========================================================================
  -- (8) Abandoned missed-call follow-up (PIPE-04): only when the plan marks
  -- the call abandoned, settings.missed_call_task is on, the phone is known
  -- and the contact is not do_not_call.
  -- ==========================================================================
  if v_abandoned
     and v_settings.missed_call_task = true
     and v_phone is not null
     and not v_do_not_call then
    if not exists (
      select 1
        from public.followups f
       where f.source_call_id = v_call_id
         and f.kind = 'missed_call'
    ) then
      insert into public.followups (
        contact_id, kind, status, mode, phone_e164,
        requested_text, source_call_id, attempts, note
      )
      values (
        v_contact_id, 'missed_call', 'scheduled', 'manual', v_phone,
        null, v_call_id, 0, 'abandoned call under 10 seconds'
      );
      v_missed_call_created := true;
    end if;
  end if;

  -- ==========================================================================
  -- (9) Lead score (PIPE-07, CALLER-05): apply the precomputed plan once per
  -- interaction_id. Empty extraction (computed false) changes nothing; a
  -- stale out-of-order event appends a stale:true history entry without
  -- changing top-level score/band; a locked score appends a locked/skipped
  -- history entry. None of these UPDATEs writes last_event_at so the 005
  -- trigger always passes.
  -- ==========================================================================
  if coalesce((v_score_plan->>'computed')::boolean, false) then
    select c.score_locked, c.score_history
      into v_locked, v_history
      from public.contacts c
     where c.id = v_contact_id;

    v_locked := coalesce(v_locked, false);
    v_history := coalesce(v_history, '[]'::jsonb);

    if not exists (
      select 1
        from jsonb_array_elements(
          case when jsonb_typeof(v_history) = 'array' then v_history else '[]'::jsonb end
        ) as e(elem)
       where e.elem->>'interaction_id' = v_interaction_id
    ) then
      v_score_stale := (v_prev_last_event_at is not null and v_event_time < v_prev_last_event_at);

      if v_score_stale then
        update public.contacts c
           set score_history = coalesce(c.score_history, '[]'::jsonb) || jsonb_build_array(
                 jsonb_build_object(
                   'at', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
                   'interaction_id', v_interaction_id,
                   'stale', true,
                   'score', (v_score_plan->>'score')::int,
                   'band', v_score_plan->>'band',
                   'signals', coalesce(v_score_plan->'signals', '[]'::jsonb)
                 )
               )
         where c.id = v_contact_id;
        v_skipped_reason := 'stale_event';
      elsif v_locked then
        update public.contacts c
           set score_history = coalesce(c.score_history, '[]'::jsonb) || jsonb_build_array(
                 jsonb_build_object(
                   'at', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
                   'interaction_id', v_interaction_id,
                   'locked', true,
                   'skipped', true,
                   'would_be_score', (v_score_plan->>'score')::int,
                   'would_be_band', v_score_plan->>'band'
                 )
               )
         where c.id = v_contact_id;
        v_skipped_reason := 'score_locked';
      else
        update public.contacts c
           set score = (v_score_plan->>'score')::int,
               band = nullif(v_score_plan->>'band','')::public.score_band,
               score_breakdown = v_score_plan->'breakdown',
               score_history = coalesce(c.score_history, '[]'::jsonb) || jsonb_build_array(
                 jsonb_build_object(
                   'at', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
                   'interaction_id', v_interaction_id,
                   'score', (v_score_plan->>'score')::int,
                   'band', v_score_plan->>'band',
                   'signals', coalesce(v_score_plan->'signals', '[]'::jsonb),
                   'forced_closed_reason', v_score_plan->'breakdown'->'forced_closed_reason'
                 )
               )
         where c.id = v_contact_id;
        v_score_applied := true;
      end if;
    end if;
  else
    v_skipped_reason := coalesce(v_score_plan->>'reason', 'not_computed');
  end if;

  -- ==========================================================================
  -- (10)/(11) Review flags and audio archive_pending are stored on the call
  -- in step (2); raw out-of-enum values are preserved in
  -- calls.variables.raw_out_of_enum there too.
  -- ==========================================================================

  -- ==========================================================================
  -- (12) Mark the event processed and return a PII-free summary (ids,
  -- counts and flags only - never phone numbers, names or transcript text).
  -- ==========================================================================
  update public.webhook_events we
     set state = 'processed',
         processed_at = now(),
         error = null,
         signature_ok = true
   where we.id = p_event_id;

  select c.audio_state, c.billed_minutes, c.charge, c.review_flags
    into v_audio_state, v_billed, v_final_charge, v_call_review_flags
    from public.calls c
   where c.id = v_call_id;

  return jsonb_build_object(
    'ok', true,
    'event_state', 'processed',
    'interaction_id', v_interaction_id,
    'call_id', v_call_id,
    'contact_id', v_contact_id,
    'contact_created', v_contact_created,
    'call_created', v_is_new_call,
    'ticket_id', v_ticket_id,
    'ticket_action', v_ticket_action,
    'callback_created', v_callback_created,
    'missed_call_created', v_missed_call_created,
    'do_not_call', v_do_not_call,
    'charged', v_charged,
    'billed_minutes', v_billed,
    'charge', v_final_charge,
    'score_applied', v_score_applied,
    'score_locked', v_locked,
    'score_skipped_reason', v_skipped_reason,
    'review_flags', to_jsonb(coalesce(v_call_review_flags, '{}'::text[])),
    'audio_state', v_audio_state
  );
end;
$$;

revoke all on function public.apply_inbound_result(bigint, jsonb) from public, anon, authenticated;
grant execute on function public.apply_inbound_result(bigint, jsonb) to service_role;

-- ----------------------------------------------------------------------------
-- mark_webhook_event_failed(p_event_id bigint, p_error text) -> integer
-- Atomic failure bookkeeping for the Edge handlers: state 'failed', error
-- truncated to 500 chars, tries increments by 1 and the new tries is
-- returned. Only non-terminal events (received/failed) are updated; a
-- processed/ignored event is never changed and raises a clear marker.
-- SECURITY DEFINER, pinned empty search_path, service_role only.
-- ----------------------------------------------------------------------------
create or replace function public.mark_webhook_event_failed(p_event_id bigint, p_error text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tries int;
begin
  update public.webhook_events
     set state = 'failed',
         error = left(coalesce(nullif(btrim(p_error), ''), 'apply_failed'), 500),
         tries = coalesce(tries, 0) + 1
   where id = p_event_id
     and state in ('received', 'failed')
  returning tries into v_tries;

  if not found then
    if exists (
      select 1 from public.webhook_events
       where id = p_event_id
         and state = 'processed'
    ) then
      raise exception 'webhook_event_already_processed';
    end if;
    if exists (select 1 from public.webhook_events where id = p_event_id) then
      raise exception 'webhook_event_not_processable';
    end if;
    raise exception 'webhook_event_not_found';
  end if;

  return v_tries;
end;
$$;

revoke all on function public.mark_webhook_event_failed(bigint, text) from public, anon, authenticated;
grant execute on function public.mark_webhook_event_failed(bigint, text) to service_role;

-- ----------------------------------------------------------------------------
-- mark_webhook_event_ignored(p_event_id bigint, p_reason text) -> void
-- Marks an event ignored (e.g. unknown deployment id) with a 200-char reason
-- and processed_at set. Only non-terminal events (received/failed) are
-- updated; a processed/ignored event is never changed and raises a clear
-- marker. SECURITY DEFINER, pinned empty search_path, service_role only.
-- ----------------------------------------------------------------------------
create or replace function public.mark_webhook_event_ignored(p_event_id bigint, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.webhook_events
     set state = 'ignored',
         error = left(coalesce(nullif(btrim(p_reason), ''), 'ignored'), 200),
         processed_at = now()
   where id = p_event_id
     and state in ('received', 'failed');

  if not found then
    if exists (
      select 1 from public.webhook_events
       where id = p_event_id
         and state = 'processed'
    ) then
      raise exception 'webhook_event_already_processed';
    end if;
    if exists (select 1 from public.webhook_events where id = p_event_id) then
      raise exception 'webhook_event_not_processable';
    end if;
    raise exception 'webhook_event_not_found';
  end if;
end;
$$;

revoke all on function public.mark_webhook_event_ignored(bigint, text) from public, anon, authenticated;
grant execute on function public.mark_webhook_event_ignored(bigint, text) to service_role;

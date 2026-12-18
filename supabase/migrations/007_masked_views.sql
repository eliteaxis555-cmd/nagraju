-- ============================================================================
-- 007_masked_views.sql
-- Phase 1 - Day-0 Setup, Secure Schema & Seed Foundation
-- Paste order: 7 (run after 006_rls_and_grants.sql)
--
-- Query-layer viewer masking (SEC-02, D-13). Builds on 006: a viewer holds NO
-- base-table SELECT policy on contacts, calls or followups (006's
-- *_select_active_non_viewer policies exclude the viewer role), so a direct
-- PostgREST SELECT by a viewer returns zero rows on those tables. These
-- masked views are therefore the ONLY viewer phone path, and every future
-- viewer-facing query must read them; the base tables remain the non-viewer
-- (admin/manager/agent) path. Masking is enforced here in SQL at the query
-- layer, never in React.
--
-- OWNER-PRIVILEGED ON PURPOSE: the three masked views are created WITHOUT
-- security_invoker (PostgreSQL's default owner-privileged view) because a
-- security_invoker view would inherit the viewer's base-table SELECT denial
-- and return zero rows to viewers. Each masked view instead embeds WHERE
-- public.is_active_user() (the SECURITY DEFINER helper from 002) to replicate
-- exactly the read gate the 006 base policies enforce for these tables, whose
-- base read policies grant all rows to active non-viewers with no narrower
-- assigned-row read restriction, so the embedded is_active_user() gate plus
-- the viewer CASE mask is equivalent to the base read policy for every role.
-- Inactive and signed-out callers match zero rows through every view,
-- including via these views.
--
-- v_wallet in 004 is the contrasting case and stays WITH (security_invoker =
-- true): wallet_entries RLS under the is_active_user() policy decides every
-- balance read.
--
-- Masking rules:
--   mask_phone_e164(text): NULL input stays NULL for every role. For inputs
--     longer than 4 characters, every character before the final 4 is
--     replaced by one asterisk and the last 4 are kept (e.g.
--     '+919876543210' -> '*********3210'). For inputs of length 4 or less the
--     value is fully masked with one asterisk per character ('1234' ->
--     '****', '' -> '').
--   v_calls_masked masks dialed_number with the identical viewer CASE /
--     mask_phone_e164 treatment as phone_e164: dialed_number is the dialled
--     destination number - on outbound callback calls that is the customer's
--     own callback number - so it is never a safe pass-through.
--   mask_viewer_jsonb(jsonb): NULL in gives NULL out; objects and arrays are
--     walked recursively at any depth. A phone-like object key (case-
--     insensitive substring match on any of: phone, number, caller, callback,
--     contact, mobile, whatsapp, msisdn, tel - e.g. callback_number) switches
--     its subtree into phone context: every string or numeric scalar inside
--     that subtree (array elements and nested-object values included) is
--     replaced by mask_phone_e164(value) when, after trimming, the value is
--     phone-shaped (starts with +, a digit or a leading (, and contains only
--     digits, +, parentheses, spaces, dots and hyphens, at least 5
--     characters). JSON numbers are masked through their text form.
--     Non-phone-shaped values under phone-like keys pass through unchanged,
--     so callback_requested = 'yes', caller_name = 'Ravi' and
--     callback_time_text = 'tomorrow 5pm' are never mangled for viewers. All
--     values under non-phone-like keys pass through unchanged. Applied for
--     viewers to calls.variables and to the contacts jsonb columns custom and
--     score_breakdown.
--
-- Branch phone numbers in branches/staff_directory are business numbers, not
-- caller PII, and stay unmasked.
--
-- Re-runnable: helpers use CREATE OR REPLACE FUNCTION, views use CREATE OR
-- REPLACE VIEW, and grants re-assert the same REVOKE before GRANT (D-02).
--
-- Grants per masked view, in this order: REVOKE ALL FROM anon, authenticated,
-- then GRANT SELECT to authenticated only. Supabase default privileges grant
-- ALL to both roles on newly created views and these owner-privileged views
-- bypass base RLS, so no authenticated INSERT/UPDATE/DELETE privilege may
-- remain on any masked view.
--
-- Expected result: "Success. No rows returned" on a fresh project. Re-running
-- the file also succeeds (NOTICEs only).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- mask_phone_e164(text)
--   NULL -> NULL
--   length > 4 -> (length - 4) asterisks followed by the final 4 characters
--   length <= 4 -> one asterisk per character (fully masked)
-- ----------------------------------------------------------------------------
create or replace function public.mask_phone_e164(p_value text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_value is null then null
    when length(p_value) <= 4 then repeat('*', length(p_value))
    else repeat('*', length(p_value) - 4) || right(p_value, 4)
  end;
$$;

revoke all on function public.mask_phone_e164(text) from public;
grant execute on function public.mask_phone_e164(text) to authenticated, anon, service_role;

-- ----------------------------------------------------------------------------
-- mask_viewer_jsonb_phone_value(jsonb)
--   Internal helper: walks an object/array subtree already known to sit under
--   a phone-like key and masks every string/number scalar that is
--   phone-shaped after trimming (leading +, digit or ( allowed; length >= 5).
--   Non-phone-shaped text (e.g. 'yes', 'Ravi', 'tomorrow 5pm') passes through
--   unchanged. JSON numbers are masked through their text form. NULL in ->
--   NULL out.
-- ----------------------------------------------------------------------------
create or replace function public.mask_viewer_jsonb_phone_value(p_value jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_result jsonb;
  v_key text;
  v_elem jsonb;
  v_text text;
begin
  if p_value is null then
    return null;
  end if;

  case jsonb_typeof(p_value)
    when 'object' then
      v_result := '{}'::jsonb;
      for v_key, v_elem in
        select key, value from jsonb_each(p_value)
      loop
        v_result := v_result || jsonb_build_object(
          v_key,
          public.mask_viewer_jsonb_phone_value(v_elem)
        );
      end loop;
      return v_result;
    when 'array' then
      v_result := '[]'::jsonb;
      for v_elem in
        select value from jsonb_array_elements(p_value)
      loop
        v_result := v_result || jsonb_build_array(
          public.mask_viewer_jsonb_phone_value(v_elem)
        );
      end loop;
      return v_result;
    when 'string' then
      v_text := btrim(p_value #>> '{}');
      if v_text ~ '^[+(0-9][0-9() .-]{4,}$' then
        return to_jsonb(public.mask_phone_e164(v_text));
      end if;
      return p_value;
    when 'number' then
      v_text := btrim(p_value #>> '{}');
      if v_text ~ '^[+(0-9][0-9() .-]{4,}$' then
        return to_jsonb(public.mask_phone_e164(v_text));
      end if;
      return p_value;
    else
      return p_value;
  end case;
end;
$$;

revoke all on function public.mask_viewer_jsonb_phone_value(jsonb) from public;
grant execute on function public.mask_viewer_jsonb_phone_value(jsonb) to authenticated, anon, service_role;

-- ----------------------------------------------------------------------------
-- mask_viewer_jsonb(jsonb)
--   Recursive walk of objects and arrays at any depth. A key matching
--   case-insensitively any of phone, number, caller, callback, contact,
--   mobile, whatsapp, msisdn, tel switches its entire value subtree into
--   phone context (mask_viewer_jsonb_phone_value), so arrays and nested
--   objects under phone-like keys are masked too and JSON-number phone
--   scalars are handled. Values under non-phone-like keys pass through
--   unchanged (ISO dates in timestamps remain untouched). NULL in -> NULL out.
-- ----------------------------------------------------------------------------
create or replace function public.mask_viewer_jsonb(p_value jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_result jsonb;
  v_key text;
  v_elem jsonb;
begin
  if p_value is null then
    return null;
  end if;

  case jsonb_typeof(p_value)
    when 'object' then
      v_result := '{}'::jsonb;
      for v_key, v_elem in
        select key, value from jsonb_each(p_value)
      loop
        if lower(v_key) ~ '(phone|number|caller|callback|contact|mobile|whatsapp|msisdn|tel)' then
          v_result := v_result || jsonb_build_object(
            v_key,
            public.mask_viewer_jsonb_phone_value(v_elem)
          );
        else
          v_result := v_result || jsonb_build_object(
            v_key,
            public.mask_viewer_jsonb(v_elem)
          );
        end if;
      end loop;
      return v_result;
    when 'array' then
      v_result := '[]'::jsonb;
      for v_elem in
        select value from jsonb_array_elements(p_value)
      loop
        v_result := v_result || jsonb_build_array(public.mask_viewer_jsonb(v_elem));
      end loop;
      return v_result;
    else
      return p_value;
  end case;
end;
$$;

revoke all on function public.mask_viewer_jsonb(jsonb) from public;
grant execute on function public.mask_viewer_jsonb(jsonb) to authenticated, anon, service_role;

-- ----------------------------------------------------------------------------
-- v_contacts_masked
-- Owner-privileged view (deliberately no security_invoker): embeds
-- WHERE public.is_active_user() and switches on current_profile_role().
-- Viewer: phone_e164 masked via mask_phone_e164; custom and score_breakdown
-- passed through mask_viewer_jsonb. Non-viewer (admin/manager/agent): full
-- values. Every CALLER-03 column plus D-12 visit_planned / last_event_at.
-- ----------------------------------------------------------------------------
create or replace view public.v_contacts_masked as
select
  c.id,
  case when public.current_profile_role() = 'viewer'
       then public.mask_phone_e164(c.phone_e164)
       else c.phone_e164 end as phone_e164,
  c.name,
  c.email,
  c.language,
  c.aliases,
  c.tags,
  case when public.current_profile_role() = 'viewer'
       then public.mask_viewer_jsonb(c.custom)
       else c.custom end as custom,
  c.is_vip,
  c.blocked,
  c.block_reason,
  c.do_not_call,
  c.call_count,
  c.last_call_at,
  c.last_summary,
  c.lead_status,
  c.score,
  c.band,
  c.score_locked,
  case when public.current_profile_role() = 'viewer'
       then public.mask_viewer_jsonb(c.score_breakdown)
       else c.score_breakdown end as score_breakdown,
  c.visit_planned,
  c.last_event_at,
  c.created_at
from public.contacts c
where public.is_active_user();

-- ----------------------------------------------------------------------------
-- v_calls_masked
-- Owner-privileged view (deliberately no security_invoker): embeds
-- WHERE public.is_active_user() and switches on current_profile_role().
-- Viewer: phone_e164 AND dialed_number masked via mask_phone_e164 (identical
-- treatment - dialed_number is the customer's own callback number on
-- outbound calls), and variables passed through mask_viewer_jsonb.
-- Non-viewer (admin/manager/agent): full values.
-- ----------------------------------------------------------------------------
create or replace view public.v_calls_masked as
select
  c.id,
  c.interaction_id,
  c.attempt_id,
  c.direction,
  c.purpose,
  c.followup_id,
  c.contact_id,
  case when public.current_profile_role() = 'viewer'
       then public.mask_phone_e164(c.phone_e164)
       else c.phone_e164 end as phone_e164,
  case when public.current_profile_role() = 'viewer'
       then public.mask_phone_e164(c.dialed_number)
       else c.dialed_number end as dialed_number,
  c.deployment_id,
  c.agent_id,
  c.agent_version,
  c.catalog_version,
  c.started_at,
  c.ended_at,
  c.duration_sec,
  c.billed_minutes,
  c.charge,
  c.transcript,
  case when public.current_profile_role() = 'viewer'
       then public.mask_viewer_jsonb(c.variables)
       else c.variables end as variables,
  c.intent,
  c.outcome,
  c.sentiment,
  c.urgency,
  c.language,
  c.product_category,
  c.brand,
  c.series,
  c.quantity_text,
  c.site_in_vizag,
  c.estimate_required,
  c.quoted_items,
  c.visit_branch,
  c.visit_time_text,
  c.unanswered_question,
  c.summary,
  c.transferred,
  c.end_reason,
  c.ticket_id,
  c.review_state,
  c.human_override,
  c.audio_state,
  c.audio_path,
  c.triggered_by,
  c.starred_for_archive,
  c.transfer_answered,
  c.visit_planned,
  c.last_event_at,
  c.created_at
from public.calls c
where public.is_active_user();

-- ----------------------------------------------------------------------------
-- v_followups_masked
-- Owner-privileged view (deliberately no security_invoker): embeds
-- WHERE public.is_active_user() and switches on current_profile_role().
-- Viewer: phone_e164 masked via mask_phone_e164; non-viewer: full value.
-- ----------------------------------------------------------------------------
create or replace view public.v_followups_masked as
select
  f.id,
  f.contact_id,
  f.ticket_id,
  f.kind,
  f.status,
  f.mode,
  case when public.current_profile_role() = 'viewer'
       then public.mask_phone_e164(f.phone_e164)
       else f.phone_e164 end as phone_e164,
  f.requested_text,
  f.due_at,
  f.adjusted,
  f.needs_review,
  f.attempts,
  f.source_call_id,
  f.done_call_id,
  f.assigned_to,
  f.note,
  f.created_at,
  f.updated_at
from public.followups f
where public.is_active_user();

-- ----------------------------------------------------------------------------
-- Grants: REVOKE ALL FROM anon, authenticated first, then GRANT SELECT to
-- authenticated only (no INSERT/UPDATE/DELETE privilege remains on any view).
-- ----------------------------------------------------------------------------
revoke all on table public.v_contacts_masked from anon, authenticated;
grant select on table public.v_contacts_masked to authenticated;

revoke all on table public.v_calls_masked from anon, authenticated;
grant select on table public.v_calls_masked to authenticated;

revoke all on table public.v_followups_masked from anon, authenticated;
grant select on table public.v_followups_masked to authenticated;

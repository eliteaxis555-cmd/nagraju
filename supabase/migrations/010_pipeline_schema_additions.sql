-- ============================================================================
-- 010_pipeline_schema_additions.sql
-- Phase 3 - Atomic Post-Call Pipeline & Call Recording
-- Paste order: 10 (run after 009_catalog_audit_triggers.sql)
--
-- Purpose: re-runnable schema additions required by apply_inbound_result
-- (migration 011) without editing the frozen Phase 1 migrations 001-009:
--   * contacts.score_history jsonb not null default '[]' - per-call score
--     history appended by apply_inbound_result (idempotent per interaction).
--   * calls.review_flags text[] not null default '{}' - deterministic review
--     flags computed by the post-call normaliser and stored on the call.
--   * one_followup_per_call_kind - partial unique idempotency backstop on
--     followups (source_call_id, kind) WHERE source_call_id IS NOT NULL so a
--     replayed call cannot create a second callback/missed_call row.
--   * calls_review_flags_gin and calls_review_state_idx - review-list lookup
--     indexes.
--   * v_contacts_masked / v_calls_masked - re-created owner-privileged views
--     copying the 007 definitions verbatim and appending ONLY the new columns
--     (score_history masked for viewers via mask_viewer_jsonb; review_flags
--     is not PII). Phase 1 masking and SELECT-only grants are re-asserted.
--
-- The new columns inherit existing table grants/RLS, so no new table or
-- column write privileges are granted beyond the Phase 1 least-privilege
-- grants (calls stays service-role-only writes; contacts keeps its
-- manager/admin write policy). No other table, policy, sequence or function
-- is modified and migrations 001-009 are untouched.
--
-- Re-runnable (D-02): ADD COLUMN IF NOT EXISTS, CREATE INDEX IF NOT EXISTS,
-- CREATE OR REPLACE VIEW and REVOKE-before-GRANT are idempotent.
--
-- Expected result: "Success. No rows returned" on a fresh project. Re-running
-- the file also succeeds (NOTICEs only).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. New storage columns (column-level IF NOT EXISTS is re-runnable and the
--    new columns inherit the existing table grants and RLS policies)
-- ----------------------------------------------------------------------------
alter table public.contacts add column if not exists score_history jsonb not null default '[]'::jsonb;
alter table public.calls add column if not exists review_flags text[] not null default '{}';

-- ----------------------------------------------------------------------------
-- 2. Idempotency backstop for per-call callback / missed_call follow-ups and
--    review-list lookup indexes
-- ----------------------------------------------------------------------------
create unique index if not exists one_followup_per_call_kind
  on public.followups (source_call_id, kind)
  where source_call_id is not null;

create index if not exists calls_review_flags_gin
  on public.calls using gin (review_flags);

create index if not exists calls_review_state_idx
  on public.calls (review_state);

-- ----------------------------------------------------------------------------
-- 3. v_contacts_masked - exact 007 definition copied verbatim with only the
--    new score_history column appended at the end. Owner-privileged (Phase 1
--    design preserved), embeds WHERE public.is_active_user() and masks
--    score_history for viewers through mask_viewer_jsonb. No existing column
--    expression is changed.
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
  c.created_at,
  case when public.current_profile_role() = 'viewer'
       then public.mask_viewer_jsonb(c.score_history)
       else c.score_history end as score_history
from public.contacts c
where public.is_active_user();

-- ----------------------------------------------------------------------------
-- 4. v_calls_masked - exact 007 definition copied verbatim with only the new
--    review_flags column appended at the end (review_flags holds flag names,
--    not PII, so no masking is needed). Owner-privileged (Phase 1 design
--    preserved), embeds WHERE public.is_active_user() and keeps every viewer
--    CASE mask unchanged (phone_e164, dialed_number, variables).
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
  c.created_at,
  c.review_flags
from public.calls c
where public.is_active_user();

-- ----------------------------------------------------------------------------
-- 5. Re-assert view grants exactly as 006/007: REVOKE ALL FROM anon,
--    authenticated first, then GRANT SELECT to authenticated only. No
--    INSERT/UPDATE/DELETE privilege remains on either view.
-- ----------------------------------------------------------------------------
revoke all on table public.v_contacts_masked from anon, authenticated;
grant select on table public.v_contacts_masked to authenticated;

revoke all on table public.v_calls_masked from anon, authenticated;
grant select on table public.v_calls_masked to authenticated;

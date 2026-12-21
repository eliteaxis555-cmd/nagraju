-- ============================================================================
-- 015_security_hardening.sql
-- Phase 6 post-review security hardening (findings 06-R-01 and 06-R-05).
-- Paste order: 15 (run after 014_editors_knowledge_release.sql).
--
-- Purpose:
--   Revoke direct INSERT, UPDATE and DELETE privileges from the PostgREST
--   roles (public, anon, authenticated) on the nine tables whose writes belong
--   to service-role Edge Functions and SECURITY DEFINER RPCs:
--     profiles, settings, catalog_items, branches, business_hours, holidays,
--     staff_directory, agents, agent_versions.
--
-- Why (frozen 006 exposure, closed here without editing 006):
--   * 06-R-01 (CRITICAL): frozen 006 policies/privileges allowed active
--     managers (and admins) to UPDATE public.profiles directly through
--     PostgREST. A manager could promote their own role to admin, demote or
--     deactivate admins, bypassing the Phase 6 admin-only users-admin Edge
--     function and save_user_profile RPC (self-change and last-admin guards).
--   * 06-R-05 (MEDIUM): frozen 006 policies/privileges allowed managers and
--     admins to directly INSERT/UPDATE/DELETE settings, catalog_items,
--     branches, business_hours, holidays, staff_directory, agents and
--     agent_versions, bypassing the RPC allowlists, validation, audit rows and
--     agent-version / publication invariants enforced by the Phase 6 RPCs.
--
-- How:
--   All writes to these nine tables already go through service-role Edge
--   Functions and SECURITY DEFINER RPCs (with execute granted only to
--   service_role). Revoking DML from public, anon and authenticated closes the
--   direct PostgREST table path while service_role keeps the platform default
--   privileges untouched. SELECT privileges (including any existing
--   column-level SELECT privileges on settings) and all RLS policies from
--   frozen 006 remain exactly as they are; no write privilege is handed back
--   anywhere in this file.
--
-- Scope and safety:
--   * Migrations 001-014 stay untouched (frozen). This file only revokes.
--   * No new tables, functions, triggers, sequences or cron schedules; no
--     pg_cron changes and no data changes.
--   * Idempotent and re-runnable: REVOKE statements are safe to execute again
--     with no effect.
--   * settings table-level SELECT stays as-is for now; a later Phase 7
--     migration (016) will replace table-level SELECT with restricted
--     column-level SELECT privileges. This file does not do that.
--
-- Expected result: "Success. No rows returned" on a fresh or already-hardened
-- project. Re-running the file also succeeds (NOTICEs only).
-- ============================================================================

-- profiles: close direct manager/admin UPDATE path (06-R-01) while preserving
-- the existing SELECT privilege and RLS policies from 006.
revoke insert, update, delete on table public.profiles from public, anon, authenticated;

-- settings: close direct write path bypassing update_settings /
-- update_agent_modes / apply_deployment_step allowlists and audits (06-R-05).
-- Table-level SELECT stays as-is until Phase 7 migration 016.
revoke insert, update, delete on table public.settings from public, anon, authenticated;

-- catalog_items: writes go only through save_catalog_item /
-- import_catalog_items (06-R-05); SELECT preserved.
revoke insert, update, delete on table public.catalog_items from public, anon, authenticated;

-- branches: writes go only through save_branch and its audit trigger
-- (06-R-05); SELECT preserved.
revoke insert, update, delete on table public.branches from public, anon, authenticated;

-- business_hours: writes go only through save_business_hours and its audit
-- trigger (06-R-05); SELECT preserved.
revoke insert, update, delete on table public.business_hours from public, anon, authenticated;

-- holidays: writes go only through save_holidays and its audit trigger
-- (06-R-05); SELECT preserved.
revoke insert, update, delete on table public.holidays from public, anon, authenticated;

-- staff_directory: writes go only through save_staff_member, which records
-- the staff_update audit row (06-R-05); SELECT preserved.
revoke insert, update, delete on table public.staff_directory from public, anon, authenticated;

-- agents: writes go only through record_knowledge_applied (06-R-05);
-- SELECT preserved.
revoke insert, update, delete on table public.agents from public, anon, authenticated;

-- agent_versions: writes go only through record_knowledge_applied, keeping the
-- version-recorded invariant and audit (06-R-05); SELECT preserved.
revoke insert, update, delete on table public.agent_versions from public, anon, authenticated;

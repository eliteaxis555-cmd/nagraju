---
phase: 01-day-0-setup-secure-schema-seed-foundation
plan: 03
subsystem: database-security
tags: [postgres, supabase, sql-migrations, rls, least-privilege-grants, row-level-security, masked-views, trigger, viewer-masking, node-test]

requires:
  - phase: 01-01
    provides: "001 extensions/enums, 002 profiles/settings/contacts plus SECURITY DEFINER current_profile_role()/is_active_user() helpers, verification SQL skeleton and static test harness"
  - phase: 01-02
    provides: "003-005 tables (23 tables total across 002-004), v_wallet security_invoker view, RLS enabled with privileges revoked pending policies, idempotency guards and verification sections 9-14"
provides:
  - "006_rls_and_grants.sql: RLS policies + least-privilege grants on all 23 tables from 002-004 (active-user read gate, viewer-excluding base SELECT on contacts/calls/followups and webhook_events/tool_requests, managers/admins write scope, agent assigned-ticket update + note inserts, service-role-only write tables with SELECT-only grants, guard_profiles_privileged_columns BEFORE UPDATE trigger with service_role bypass, v_wallet authenticated SELECT / anon revoked)"
  - "007_masked_views.sql: mask_phone_e164(text), recursive mask_viewer_jsonb(jsonb), owner-privileged v_contacts_masked / v_calls_masked / v_followups_masked embedding WHERE is_active_user() and viewer CASE (phone_e164, dialed_number and jsonb phone-like keys masked), REVOKE ALL FROM anon, authenticated then GRANT SELECT to authenticated only"
  - "supabase/tests/phase1_verification.sql sections 15-22: attacker-shaped rolled-back RLS/masking proofs (anon denied, inactive denied, raw viewer base-table zero rows incl. webhook_events/tool_requests, viewer masked via views incl. dialed_number/variables, manager full via views, no-recursion profiles read, agent assigned-only ticket update, service-role-only INSERT denied, profiles role guard) with expected outputs"
  - "tests/phase1-static.test.mjs: extended with 006, 007 and attacker-shaped verification-snippet static contract assertions (16 tests total: 13 prior + 3 new)"
affects: [01-04 seed + runbook + manual SQL Editor checkpoint, phases 3-8 Edge Functions (service-role writes, masked view reads), Phase 5 dashboard reads against masked view names]

actuals:
  tokens: 24965
  tasks: 3
  commits: 3
plan_head_before: acb838ec65237f97aa1a9d9b1560abb825ee3dcb
plan_head_after: f8eec711821ecbc5bceff4cf72115bf6dc39c743

tech-stack:
  added: []
  patterns:
    - "DROP POLICY IF EXISTS before every CREATE POLICY; DROP TRIGGER IF EXISTS before CREATE TRIGGER; CREATE OR REPLACE for helpers/views; REVOKE before GRANT (D-02 re-runnable migrations)"
    - "Every read policy gated on public.is_active_user(); viewer excluded at the base table on contacts/calls/followups and raw payload tables webhook_events/tool_requests"
    - "Owner-privileged masked views (deliberately no security_invoker) that embed WHERE is_active_user() and a current_profile_role() = 'viewer' CASE because viewers hold no base SELECT policy; v_wallet stays security_invoker as the contrast case"
    - "Least-privilege grants: revoke ALL from public/anon/authenticated, grant only the minimum to authenticated; service-role-only write tables receive SELECT-only grants and zero write policies"
    - "Privileged-column protection via BEFORE UPDATE trigger (guard_profiles_privileged_columns) instead of column grants, with auth.role() = 'service_role' bypass"
    - "Attacker-shaped verification snippets simulate roles with SET LOCAL ROLE authenticated/anon + set_config(request.jwt.claims) + throwaway rolled-back auth.users/profiles fixtures; dynamic EXECUTE keeps zero bare DML lines (preserves 01-01 static assertion)"

key-files:
  created:
    - supabase/migrations/006_rls_and_grants.sql
    - supabase/migrations/007_masked_views.sql
  modified:
    - tests/phase1-static.test.mjs
    - supabase/tests/phase1_verification.sql

key-decisions:
  - "Viewer denial is layered: 006 base-table SELECT policies exclude the viewer role on contacts, calls, followups and the raw Sarvam payload tables webhook_events/tool_requests (viewer raw reads return zero rows), while 007 masked views are owner-privileged, embed WHERE is_active_user(), switch on current_profile_role() and REVOKE ALL from anon/authenticated before GRANT SELECT to authenticated only - the views are the only viewer phone path, never React masking"
  - "profiles privileged columns (id, role, active) are guarded by the BEFORE UPDATE trigger guard_profiles_privileged_columns() because a plain own-row UPDATE policy plus table UPDATE grant cannot separate own-row writers from managers; service_role bypasses via auth.role() = 'service_role' so Edge Functions keep working, and own full_name updates remain allowed"
  - "calls, wallet_entries, webhook_events and tool_requests are service-role-only writes: SELECT-only grants and zero write policies/grants for authenticated and anon, so authenticated writes fail at the grant layer; v_wallet keeps its 004 security_invoker definition and receives authenticated SELECT with anon revoked"
  - "Masking definition fixed in SQL: mask_phone_e164 returns NULL for NULL, fully asterisk-masks inputs of length 4 or less, and keeps the last 4 characters behind per-character asterisks for longer inputs; dialed_number is masked identically to phone_e164 (it is the customer's own callback number on outbound calls); mask_viewer_jsonb walks objects/arrays recursively and masks string values under case-insensitive phone-like keys matching phone|number|caller|callback|contact|mobile; branch phones stay unmasked as business numbers"
  - "Verification snippets 15-22 create throwaway auth.users/profiles fixtures (viewer, inactive, manager, agent) plus contact/call/followup/ticket/webhook/tool rows inside the existing rolled-back transaction, simulate roles via RESET ROLE -> set_config(request.jwt.claims) -> SET LOCAL ROLE authenticated/anon, and use dynamic EXECUTE so the file keeps zero bare DDL/DML lines"
  - "Catalog_changes, audit_log, job_runs and notifications are append-by-system: managers/admins read only and hold no authenticated INSERT; contact_notes/ticket_events follow the D-13 append/agent rules without new tables or columns"

patterns-established:
  - "Migration headers document paste order, role matrix, service-role-only list, re-runnability and expected SQL Editor result"
  - "Every new policy is paired with DROP POLICY IF EXISTS and explicit REVOKE/GRANT least-privilege statements immediately readable in 006"
  - "Masked views duplicate the active-user read gate with WHERE public.is_active_user() and use CASE WHEN public.current_profile_role() = 'viewer' THEN mask(...) ELSE full END per sensitive column"
  - "Verification SQL appends numbered attacker-shaped sections before the single final rollback, each with expected-output comments and PASS notices"

requirements-completed: [SEC-01, SEC-02, SEC-03, SEC-06]

coverage:
  - id: D1
    description: "Migration 006 defines active-gated RLS policies and least-privilege grants for all 23 tables from 002-004, viewer-excluding base SELECT on contacts/calls/followups and webhook_events/tool_requests, the profiles guard trigger, service-role-only write table lockdown and v_wallet authenticated SELECT / anon revoke"
    requirement: "SEC-01"
    verification:
      - kind: unit
        ref: "tests/phase1-static.test.mjs#migration 006 covers every 002-004 table with active-gated RLS policies, viewer-excluding phone/raw-table SELECTs, the profiles guard trigger and least-privilege grants"
        status: pass
    human_judgment: false
  - id: D2
    description: "Migration 007 defines mask_phone_e164 and recursive mask_viewer_jsonb plus owner-privileged v_contacts_masked, v_calls_masked and v_followups_masked with embedded is_active_user() gate, viewer CASE masking (incl. dialed_number and phone-like jsonb keys) and REVOKE ALL FROM anon/authenticated before GRANT SELECT to authenticated only"
    requirement: "SEC-02"
    verification:
      - kind: unit
        ref: "tests/phase1-static.test.mjs#migration 007 defines mask_phone_e164, mask_viewer_jsonb and owner-privileged masked views with embedded active gate, viewer CASE and SELECT-only grants"
        status: pass
    human_judgment: false
  - id: D3
    description: "supabase/tests/phase1_verification.sql sections 15-22 append rolled-back attacker-shaped proofs with expected outputs for anon denied, inactive denied, raw viewer zero rows (incl. webhook_events/tool_requests), viewer masked via views (dialed_number/variables), manager full via views, no-recursion profiles read, agent assigned-only ticket update, service-role-only INSERT denied and the profiles role guard"
    requirement: "SEC-02"
    verification:
      - kind: unit
        ref: "tests/phase1-static.test.mjs#verification SQL appends attacker-shaped RLS/masking proofs with expected outputs for anon, inactive, raw viewer, masked views, manager, no-recursion, agent and the profiles guard"
        status: pass
    human_judgment: false
  - id: D4
    description: "Hosted Supabase SQL Editor apply of migrations 006-007 (after 001-005) and observed output of verification sections 15-22 at the Plan 01-04 manual checkpoint"
    verification: []
    human_judgment: true
    rationale: "No Supabase CLI, database connection or Docker is available in this environment (D-01); the user pastes 006-007 in order and records verification outputs at the Plan 01-04 checkpoint. Static tests prove the file contract and literal tokens, not hosted execution."

metrics:
  duration: 11 min
  completed: 2026-12-17
  status: complete
---

# Phase 01 Plan 03: RLS Policies, Least-Privilege Grants and Query-Layer Viewer Masking Views Summary

**Migrations 006-007 lock down all 23 tables with active-gated RLS and least-privilege grants, exclude viewers from phone-bearing and raw-payload base tables, add owner-privileged masked views with SQL-side phone/dialed_number/jsonb masking, and append attacker-shaped rolled-back verification proofs — 16 static tests passing.**

## Performance

- **Duration:** 11 min (11m 52s)
- **Started:** 2026-12-17T16:51:09Z
- **Completed:** 2026-12-17T17:03:01Z
- **Tasks:** 3 completed
- **Files modified:** 4 (2 created, 2 extended)

## Accomplishments

- Migration `006_rls_and_grants.sql`: policies on every table from migrations 002-004 (`profiles`, `settings`, `contacts`, `rates`, `agents`, `agent_versions`, `business_hours`, `holidays`, `branches`, `catalog_items`, `catalog_changes`, `staff_directory`, `tickets`, `ticket_events`, `followups`, `calls`, `wallet_entries`, `webhook_events`, `tool_requests`, `job_runs`, `notifications`, `audit_log`, `contact_notes`) with every read policy gated on `public.is_active_user()`. Base-table SELECT policies exclude the viewer role (`current_profile_role() in ('admin','manager','agent')`) on `contacts`, `calls`, `followups` and the raw Sarvam payload tables `webhook_events`/`tool_requests`, so a viewer direct PostgREST SELECT returns zero rows. Manager/admin write scope matches D-13; agents can only UPDATE tickets where `assigned_to = auth.uid()` (USING + WITH CHECK) and INSERT `contact_notes`/`ticket_events` on assigned tickets; agents hold no `followups` write policy. `guard_profiles_privileged_columns()` BEFORE UPDATE trigger rejects `id`/`role`/`active` changes by non-managers on any row (including their own) with a `service_role` bypass via `auth.role() = 'service_role'`. `calls`, `wallet_entries`, `webhook_events` and `tool_requests` receive SELECT-only authenticated grants and zero write policies/grants; `v_wallet` gets authenticated SELECT and anon revoke while keeping its 004 `security_invoker` definition. Every policy is preceded by `DROP POLICY IF EXISTS`; zero INSERT rows in the file.
- Migration `007_masked_views.sql`: `mask_phone_e164(text)` (NULL stays NULL; length ≤ 4 fully asterisk-masked; longer keeps last 4 behind per-character asterisks), recursive `mask_viewer_jsonb(jsonb)` (objects/arrays walked at any depth; string values under keys matching case-insensitively `phone|number|caller|callback|contact|mobile` masked; other values pass through), and owner-privileged `v_contacts_masked`, `v_calls_masked`, `v_followups_masked` (deliberately no `security_invoker` because viewers hold no base SELECT policy) each embedding `WHERE public.is_active_user()` and switching on `current_profile_role() = 'viewer'`. `v_calls_masked` masks `phone_e164` and `dialed_number` identically and passes `variables` through `mask_viewer_jsonb`; `v_contacts_masked` masks `phone_e164` and passes `custom`/`score_breakdown` through `mask_viewer_jsonb`. Each view does `REVOKE ALL FROM anon, authenticated` before `GRANT SELECT TO authenticated` only. Header documents the only-viewer-phone-path rule and that branch phones stay unmasked as business numbers.
- `supabase/tests/phase1_verification.sql`: appended sections 15-22 (fixture setup + anon denied, inactive denied, raw viewer base-table denied on contacts/calls/followups/webhook_events/tool_requests with manager raw read, viewer masked via views incl. dialed_number/variables + manager full via views, role-simulated profiles read without recursion, agent assigned-only ticket update, authenticated INSERT denied on the four service-role-only tables, and profiles role guard rejecting role/active self-update while own `full_name` succeeds). Fixtures create throwaway `auth.users` + `profiles` and data rows inside the existing `BEGIN ... ROLLBACK` transaction; roles are simulated via `RESET ROLE` → `set_config('request.jwt.claims', ..., true)` → `SET LOCAL ROLE authenticated/anon`; dynamic `EXECUTE` keeps zero bare DDL/DML lines.
- `tests/phase1-static.test.mjs`: extended from 13 to 16 tests (all 01-01/01-02 tests untouched and still passing) with literal-token assertions for every 002-004 table in 006, active-gated read policies, viewer exclusion on the five tables, the profiles guard trigger/role-check/service_role bypass, service-role-only table SELECT-only grants and zero write policies, v_wallet grant/revoke path, mask helpers and phone-like key rule, owner-privileged views with embedded gate/viewer CASE and dialed_number/variables masking, REVOKE-before-GRANT and no write grants on views, and the appended verification headings/expected-output tokens.

## Verification

- `node --test tests/phase1-static.test.mjs` — exit 0, **16 pass, 0 fail** (13 prior tests + 3 new tests for 006, 007 and attacker-shaped snippets).
- No database connection attempted (D-01); migrations 006-007 are pasted manually in Supabase SQL Editor after 005 at the Plan 01-04 checkpoint, and verification sections 15-22 are run manually then.
- Prefix-honesty note: the prefix `001`..`005` files were not altered; only the four plan-listed files changed.

## Task Commits

Each task was committed atomically:

1. **Task 1: RLS policies and least-privilege grants for every table (migration 006)** - `ed8757f` (feat)
2. **Task 2: Query-layer viewer masking views (migration 007)** - `2d90538` (feat)
3. **Task 3: Attacker-shaped verification snippets and static assertions** - `f8eec71` (feat)

**Plan metadata:** committed separately as `docs(01-03): complete RLS and masking views plan`.

## Files Created/Modified

- `supabase/migrations/006_rls_and_grants.sql` - RLS policies + least-privilege grants for all 23 tables from 002-004, profiles privileged-column guard trigger, service-role-only write lockdown, v_wallet SELECT/revoke
- `supabase/migrations/007_masked_views.sql` - mask_phone_e164, recursive mask_viewer_jsonb, owner-privileged v_contacts_masked/v_calls_masked/v_followups_masked, SELECT-only grants after REVOKE ALL
- `tests/phase1-static.test.mjs` - 3 new static contract tests (16 total) covering 006, 007 and the attacker-shaped verification snippets
- `supabase/tests/phase1_verification.sql` - sections 15-22 rolled-back attacker-shaped RLS/masking proofs with expected outputs and PASS notices

## Decisions Made

- Viewer denial is layered: 006 base-table SELECT policies exclude the viewer role on `contacts`, `calls`, `followups` and raw payload tables `webhook_events`/`tool_requests`; 007 masked views are owner-privileged with embedded `WHERE is_active_user()` + `current_profile_role()` CASE and are the only viewer phone path (never React masking).
- Profiles privileged columns (`id`, `role`, `active`) are enforced by `guard_profiles_privileged_columns()` BEFORE UPDATE trigger because a plain own-row UPDATE policy plus table UPDATE grant cannot separate own-row writers from managers; `service_role` bypass via `auth.role() = 'service_role'` keeps Edge Functions working, and own `full_name` updates remain allowed.
- `calls`, `wallet_entries`, `webhook_events` and `tool_requests` are service-role-only writes: SELECT-only grants and zero write policies/grants for authenticated and anon; `v_wallet` keeps its 004 `security_invoker` definition and gets authenticated SELECT with anon revoked.
- Masking definition fixed in SQL: `mask_phone_e164` returns NULL for NULL, fully asterisk-masks inputs of length 4 or less, and keeps the last 4 characters behind per-character asterisks for longer inputs; `dialed_number` is masked identically to `phone_e164` (customer callback number on outbound calls); `mask_viewer_jsonb` walks objects/arrays recursively and masks string values under case-insensitive phone-like keys matching `phone|number|caller|callback|contact|mobile`; branch phones stay unmasked as business numbers.
- Verification snippets 15-22 create throwaway `auth.users`/`profiles` fixtures (viewer, inactive, manager, agent) plus contact/call/followup/ticket/webhook/tool rows inside the existing rolled-back transaction, simulate roles via `RESET ROLE` → `set_config('request.jwt.claims', ...)` → `SET LOCAL ROLE authenticated/anon`, and use dynamic `EXECUTE` so the file keeps zero bare DDL/DML lines.
- `catalog_changes`, `audit_log`, `job_runs` and `notifications` are append-by-system: managers/admins read only and hold no authenticated INSERT; `contact_notes`/`ticket_events` follow the D-13 agent rules.

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered

None.

## Auth Gates

None - no vendor console, network, CLI or database access was required (D-01).

## User Setup Required

None beyond the Phase 1 runbook (`docs/runbook-phase1.md`, finalised in Plan 01-04): paste migration `006_rls_and_grants.sql` then `007_masked_views.sql` after `005_idempotency_and_triggers.sql` at the Plan 01-04 manual SQL Editor checkpoint, then run the verification file manually (sections 15-22 exercise the RLS/masking proofs; it is not a migration).

## Threat Flags

None beyond the plan's `<threat_model>` mitigations (T-1-08 elevation-of-privilege mitigations are implemented in 006: is_active_user() gate, per-role matrix, anon revoke + least-privilege grants, service-role-only write lockdown, profiles guard trigger, raw payload viewer exclusion. T-1-09 information-disclosure mitigations are implemented in 006/007: viewer-excluding base SELECT policies, owner-privileged gated masked views, dialed_number/variables masking, REVOKE-before-GRANT SELECT-only. T-1-10 inactive profiles match no policy including views; Realtime socket revocation remains deferred to Phase 5 as documented).

## Known Stubs

None.

## Next Phase Readiness

- Wave 4 (Plan 01-04) can build the seed migration 008 on the locked-down schema and finalise the runbook paste order 001-008 including migrations 006-007.
- Phases 3-8 Edge Functions can rely on service-role-only writes to `calls`, `wallet_entries`, `webhook_events` and `tool_requests`; Phase 5 dashboard reads must query `v_contacts_masked`, `v_calls_masked` and `v_followups_masked` for viewer-facing phone data and treat base tables as the non-viewer path.
- Hosted execution of 006-007 and the manual run of verification sections 15-22 have not been performed here (no DB access, D-01) and remain manual checkpoint items.

---
*Phase: 01-day-0-setup-secure-schema-seed-foundation*
*Completed: 2026-12-17*

## Self-Check: PASSED

- All created/extended plan files exist on disk (`supabase/migrations/006_rls_and_grants.sql`, `supabase/migrations/007_masked_views.sql`, `tests/phase1-static.test.mjs`, `supabase/tests/phase1_verification.sql`) and the SUMMARY exists at `.planning/phases/01-day-0-setup-secure-schema-seed-foundation/01-03-SUMMARY.md`.
- Task commits `ed8757f`, `2d90538`, `f8eec71` are reachable ancestors of HEAD; `git rev-list --count acb838ec65237f97aa1a9d9b1560abb825ee3dcb..f8eec711821ecbc5bceff4cf72115bf6dc39c743` = 3 (measured).
- `node --test tests/phase1-static.test.mjs` exits 0 (16 pass, 0 fail), including all 13 prior 01-01/01-02 tests.

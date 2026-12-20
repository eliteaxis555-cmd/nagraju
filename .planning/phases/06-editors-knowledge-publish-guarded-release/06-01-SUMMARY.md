---
phase: 06-editors-knowledge-publish-guarded-release
plan: 01
subsystem: database
tags: [postgres, migration-014, security-definer, rls, audit-triggers, knowledge-publications, verification-sql, zero-dep-tests]
status: complete

requires:
  - phase: 05-dashboard-reads-today-calls-contacts-tickets
    provides: require_dashboard_actor helper and Phase 5 migration 013 conventions
  - phase: 01-day-0-setup-secure-schema-seed-foundation
    provides: frozen migrations 001-012 tables (profiles/settings/catalog/branches/hours/holidays/staff/agents/audit_log) and 009 audit trigger shape
  - phase: 04-live-ticket-tool-hook-shell-call-path-safety
    provides: API/Edge Function context and settings start_hook_mode/ticket_tool_mode baseline
provides:
  - "supabase/migrations/014_editors_knowledge_release.sql: re-runnable Phase 6 schema (settings deployment/verification columns, knowledge_publications history table with manager/admin select-only RLS, actor-aware catalog/branch/hours/holiday audit triggers) and 13 SECURITY DEFINER service-role-only RPCs plus audit_actor_id helper"
  - "supabase/tests/phase6_verification.sql: single begin/rollback synthetic verification script covering every 014 function, trigger, policy, grant, idempotency, negative, updated_at and role-rejection path"
  - "tests/phase6-migration-static.test.mjs: zero-dependency static contract/hygiene/rollback-only/synthetic-only tests"
affects: [06-02, 06-03, 06-04, 06-05, 06-06, 06-07, 06-08, 06-14]

actuals:
  tokens: 87118
  tasks: 3
  commits: 4

tech-stack:
  added: []
  patterns:
    - "SECURITY DEFINER + pinned search_path = '' + schema-qualified references + require_dashboard_actor + transaction-local app.actor_id"
    - "Actor-aware audit triggers via audit_actor_id() = coalesce(auth.uid(), app.actor_id)"
    - "Idempotent no-op detection with IS DISTINCT FROM before DML/trigger/version bumps"
    - "Server-managed updated_at = pg_catalog.now() and updated_by = verified actor outside client allowlists"
    - "Rolled-back DO-block verification SQL with synthetic fixtures and preseeded old updated_at values"

key-files:
  created:
    - supabase/migrations/014_editors_knowledge_release.sql
    - supabase/tests/phase6_verification.sql
    - tests/phase6-migration-static.test.mjs
  modified: []

key-decisions:
  - "active_version_patch_verified is a procedural operator gate ONLY (default false; frozen 006 lets manager/admin settings PostgREST updates through); migration/verification never set it true and never imply DB enforcement; safe default stays pause -> update -> resume"
  - "save_user_profile evaluates the last-active-admin guard before the self-change guard so both last_admin_required and self_change_forbidden are independently reachable (self-change tested with a second active admin present)"
  - "Catalog/branch/import writes skip UPDATE/trigger/audit/version bumps on no-op via IS DISTINCT FROM over allowlisted business fields; updated_at/updated_by are outside the allowlist"
  - "save_branch sets updated_at only (frozen 003 branches has no updated_by column); other edited tables have no updated_at/updated_by columns and are not given one"
  - "publish_knowledge_block is idempotent on latest publication (same catalog_version + identical knowledge_text) and ensures settings.published_catalog_version is set with no duplicate row/audit"

patterns-established:
  - "Phase 6 RPC contract: strict JSONB key allowlists, exact error codes, service_role-only execute, PII-free audit payloads (field names/counts/ids/versions/statuses only)"
  - "Audit entity conventions: branches id::text, business_hours day_of_week::text, holidays YYYY-MM-DD, knowledge_publications publication id text"
  - "Verification SQL style: one begin/rollback transaction, 17 DO blocks with dynamic EXECUTE fixtures, synthetic +9190000000xx phones / 6xx UUIDs / @example.invalid emails, preseeded now() - interval '1 hour' updated_at values"

requirements-completed: [KNOW-01, KNOW-02, KNOW-03, KNOW-04, UI-07, UI-08, UI-09, UI-10, UI-13, OPS-01, OPS-02]

coverage:
  - id: D1
    description: "Migration 014 defines settings deployment columns, knowledge_publications with select-only manager/admin RLS, audit_actor_id helper and actor-aware catalog/branch/hours/holiday audit triggers"
    requirement: KNOW-01
    verification:
      - kind: unit
        ref: "node --test tests/phase6-migration-static.test.mjs#1-4"
        status: pass
    human_judgment: false
  - id: D2
    description: "Migration 014 defines the five core catalog/import/knowledge RPCs (save_catalog_item, import_catalog_items, publish_knowledge_block, record_knowledge_applied, mark_knowledge_staging_tested)"
    requirement: KNOW-02
    verification:
      - kind: unit
        ref: "node --test tests/phase6-migration-static.test.mjs#5"
        status: pass
    human_judgment: false
  - id: D3
    description: "Migration 014 defines the remaining eight RPCs (save_branch, save_business_hours, save_holidays, save_staff_member, update_settings, update_agent_modes, save_user_profile, apply_deployment_step)"
    requirement: OPS-02
    verification:
      - kind: unit
        ref: "node --test tests/phase6-migration-static.test.mjs#7"
        status: pass
    human_judgment: false
  - id: D4
    description: "supabase/tests/phase6_verification.sql is a single begin/rollback synthetic script covering every Phase 6 function/trigger/RLS/grant/idempotency/negative/updated_at/role-rejection path"
    requirement: KNOW-03
    verification:
      - kind: unit
        ref: "node --test tests/phase6-migration-static.test.mjs#8-10"
        status: pass
    human_judgment: true
    rationale: "Rolled-back verification SQL has not been executed against Postgres here (no hosted/network actions allowed); execution is the blocking hosted checkpoint in Plan 06-14."
  - id: D5
    description: "Hosted apply of migration 014 (expected Success. No rows returned) and execution of phase6_verification.sql (PASS notices, zero leftover rows)"
    requirement: OPS-01
    verification: []
    human_judgment: true
    rationale: "Deferred to Plan 06-14's blocking hosted checkpoint; no fabricated hosted results recorded."

duration: 28 min
completed: 2026-12-20
---

# Phase 6 Plan 01: Migration 014 editors/knowledge/release schema + verification SQL + static tests Summary

**Re-runnable migration 014 adds the complete Phase 6 database surface (settings deployment/verification columns, manager-only knowledge_publications history, actor-aware audit/version triggers, 13 service-role SECURITY DEFINER RPCs) plus a rolled-back synthetic verification script and zero-dependency static contract tests.**

## Performance

- **Duration:** 28 min (commits 21:25–21:53 +05:30)
- **Started:** 2026-12-20T15:55:21Z
- **Completed:** 2026-12-20T16:23:07Z
- **Tasks:** 3 completed
- **Files created:** 3

## Accomplishments

- `supabase/migrations/014_editors_knowledge_release.sql` (new, paste order 14) leaves frozen 001-012 and Phase 5's 013 untouched; no new pg_cron schedules, no provider cost/margin columns, no earlier migration edits.
- Settings adds only `deployment_status`, `deployment_app_version`, `deployment_synced_at`, and `active_version_patch_verified boolean not null default false` (procedural operator gate only; never set true in migration/verification).
- `knowledge_publications` created with index `knowledge_publications_catalog_idx`, RLS enabled, one select-only manager/admin policy, select-only authenticated grant/no write grants, and sequence revoked from public/anon/authenticated and granted to service_role.
- `audit_actor_id()` helper plus additive replacements of `log_catalog_item_change()`/`log_branch_change()` and new `log_business_hours_change()`/`log_holiday_change()` triggers; pinned entity conventions and pinned search_path; trigger functions revoked from public/anon/authenticated.
- 13 SECURITY DEFINER RPCs (all pinned `search_path = ''`, actor checked via `require_dashboard_actor`, transaction-local `app.actor_id`, service_role-only execute, strict allowlists, exact error codes, PII-free audit, no-op detection): `save_catalog_item`, `import_catalog_items`, `publish_knowledge_block`, `record_knowledge_applied`, `mark_knowledge_staging_tested`, `save_branch`, `save_business_hours`, `save_holidays`, `save_staff_member`, `update_settings`, `update_agent_modes`, `save_user_profile`, `apply_deployment_step`.
- Catalog/import/branch writes use server-managed `updated_at = pg_catalog.now()` and (catalog only) `updated_by = v_actor.id` outside client allowlists; `save_branch` never references the absent `updated_by` column; `staff_update`/`settings_update`/user audits never store name/phone/email/full_name values.
- `supabase/tests/phase6_verification.sql` is a single `begin; ... rollback;` script with 17 DO blocks (176 static PASS notices) using synthetic `+9190000000xx` phones, 6xx UUIDs, `@example.invalid` emails, preseeded `now() - interval '1 hour'` updated_at values, and no bare top-level DDL/DML.
- `tests/phase6-migration-static.test.mjs` passes 10/10 with zero dependencies and no `node_modules`.

## Task Commits

Each task was committed atomically with exact paths:

1. **Task 1: migration 014 schema, audit triggers, core catalog/knowledge RPCs + core static test** — `82d375d` (feat)
2. **Task 2: remaining branch/hours/holidays/staff/settings/modes/user/deployment RPCs + static extensions** — `2ef97fe` (feat)
3. **Task 3: rolled-back phase6 verification SQL + final static coverage** — `ac57e6e` (test)
4. **Task 3 pre-commit fix: import pack_sizes normalization uses array_agg instead of ARRAY(SELECT ...) subquery** — `b84d71f` (fix)

**Plan metadata:** `docs(06-01)` commit (SUMMARY only; orchestrator owns STATE/ROADMAP/REQUIREMENTS tracking).

## Files Created/Modified

- `supabase/migrations/014_editors_knowledge_release.sql` — Phase 6 schema, audit/version triggers, RLS/grants and 13 RPCs plus helper; re-runnable PG15–17-compatible DDL; `Success. No rows returned` expected.
- `supabase/tests/phase6_verification.sql` — NOT A MIGRATION rolled-back verification script for migration 014; 17 DO blocks, synthetic fixtures only; validates functions/grants/RLS/sequence/settings defaults/catalog/import/branch/hours/holidays/staff/settings/modes/publish/apply/staging/user/deployment-step/role rejection/no cron/entity conventions.
- `tests/phase6-migration-static.test.mjs` — 10 zero-dependency node:test cases proving migration/verification contracts, security/grants, allowlists/bounds, audit PII-free rules, rollback-only shape, synthetic-only fixtures and frozen 001-013 untouched.

## Decisions Made

- `active_version_patch_verified` is procedural-only (default false; frozen 006 grants authenticated managers/admins settings UPDATE via PostgREST). No DB-level protection or guard trigger added; safe pause → update → resume default kept; verification proves it stays false through every Phase 6 RPC.
- `save_user_profile` checks the last-active-admin guard before the self-change guard so both `last_admin_required` (sole active admin self-demote/deactivate) and `self_change_forbidden` (self role/active change while a second active admin exists) are independently testable.
- `publish_knowledge_block` idempotency keys on the latest publication having the same `catalog_version` and identical `knowledge_text`; repeat ensures `published_catalog_version` is set and returns changed=false with no duplicate row/audit.
- `import_catalog_items` validates every row (shape, types, bounds, pack_sizes types) before any DML into a normalized JSONB array, then applies NULL-safe (category, brand, series) upsert sequentially, skipping unchanged rows.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Replaced `array(select jsonb_array_elements_text(...))` with `array_agg` in import normalization**
- **Found during:** Task 3 static review of migration 014
- **Issue:** The normalized-row apply loop in `import_catalog_items` used an `ARRAY(SELECT ...)` assignment for `pack_sizes`, which was an avoidable PL/pgSQL parsing risk before hosted verification.
- **Fix:** Replaced with `select coalesce(array_agg(x order by ord), '{}'::text[]) into v_pack_sizes from jsonb_array_elements_text(...) with ordinality as t(x, ord)`.
- **Files modified:** `supabase/migrations/014_editors_knowledge_release.sql`
- **Verification:** `node --test tests/phase6-migration-static.test.mjs` remains green (10/10).
- **Committed in:** `b84d71f` (separate fix commit)

**2. [Rule 2 - Robustness] Made verification assertions robust to existing test-project state**
- **Found during:** Task 3 verification authoring
- **Issue:** Trigger-event text order in `pg_get_triggerdef` and pre-existing active admin rows could make verification brittle on the test project.
- **Fix:** Trigger existence verifies `tgtype` bits (row-level, not BEFORE, INSERT/DELETE/UPDATE) plus function name; `save_user_profile` block neutralizes non-synthetic active admins inside the rolled-back transaction; callback gating fields reset before completeness tests.
- **Files modified:** `supabase/tests/phase6_verification.sql`
- **Verification:** covered by static tests 8-10 (`tests/phase6-migration-static.test.mjs`).
- **Committed in:** `ac57e6e` (Task 3 commit)

---

**Total deviations:** 2 auto-fixed (1 bug, 1 verification robustness); no architectural changes.
**Impact on plan:** No scope creep; contracts from must_haves unchanged. Hosted runtime behaviour is still validated only at Plan 06-14's blocking checkpoint.

## Issues Encountered

None blocking. Hosted apply of migration 014 and execution of `supabase/tests/phase6_verification.sql` were intentionally NOT performed in this executor (no DB/network/hosted actions); expected hosted behaviour:
- `014_editors_knowledge_release.sql` paste → `Success. No rows returned` (re-run NOTICEs only on existing columns/triggers/objects).
- `phase6_verification.sql` → PASS notices for all sections then `ROLLBACK` with zero leftover synthetic rows.
- Any contract mismatch found at hosted verification will need a follow-up fix; the static surface currently matches Plan 06-01 must-haves exactly.

## User Setup Required

None — no external service configuration required by this plan. Hosted SQL apply/verification and Edge Function deploys are the Plan 06-14 blocking checkpoint.

## Next Phase Readiness

- Plans 06-02..06-08 can consume the stable RPC names/error codes/return shapes documented in migration 014 and the static tests.
- Frozen migrations 001-013 and all Phase 1-5 files were not modified.
- Pending: hosted apply/verification records in Plan 06-14 (not claimed here).

---
*Phase: 06-editors-knowledge-publish-guarded-release*
*Completed: 2026-12-20*

## Self-Check

- Created files exist: `supabase/migrations/014_editors_knowledge_release.sql`, `supabase/tests/phase6_verification.sql`, `tests/phase6-migration-static.test.mjs` — verified on disk.
- Task commits exist: `82d375d`, `2ef97fe`, `b84d71f`, `ac57e6e` — verified via `git log`.
- Verification command: `node --test tests/phase6-migration-static.test.mjs` → exit 0, tests 10 / pass 10 / fail 0, zero installed dependencies.
- 001-013 untouched and contain no Phase 6 object names (static test 1).

## Self-Check: PASSED

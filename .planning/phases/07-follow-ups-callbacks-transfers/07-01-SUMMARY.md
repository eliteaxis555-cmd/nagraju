---
phase: 07-follow-ups-callbacks-transfers
plan: 01
subsystem: database
tags: [postgres, supabase, migrations, rpc, security-definer, rls, followups, callbacks, transfers, verification]
requires:
  - phase: 06-editors-knowledge-publish-guarded-release
    provides: "migration 014 require_dashboard_actor/update_settings patterns and 015 security hardening revokes (frozen 001-015)"
provides:
  - "supabase/migrations/016_followups_callbacks_transfers.sql: Phase 7 schema columns/indexes, v_followups_masked extension, settings column confidentiality + v_transfer_settings_admin, gate helpers/triggers, manual and automatic callback RPCs, transfer enrichment, enriched caller_context_bundle"
  - "supabase/tests/phase7_verification.sql: rolled-back synthetic verification of 016 objects, gates, roles, retries, notifications, audit and confidentiality"
  - "tests/phase7-migration-static.test.mjs: zero-dependency static contract, frozen-file, rollback-only and PII/hygiene assertions"
affects: [07-02, 07-03, 07-04, 07-05, 07-06, 07-07]

# Actuals (#2632) — chars/4 over the three realized files; same scale as plan estimate 82000.
actuals:
  tokens: 78747
  tasks: 3
  commits: 3
plan_head_before: abb20792fbf116ffd3ff773fb4dbb5e76c0c473b
plan_head_after: f57a5b43984c52fefb874fce8c9a2e516d7b09f3

tech-stack:
  added: []
  patterns:
    - "Column-level settings SELECT allowlist with restricted transfer columns exposed only through owner-privileged active admin/manager view"
    - "SECURITY DEFINER gate helpers and BEFORE/AFTER triggers keeping automatic callbacks and transfers off by default"
    - "SECURITY DEFINER service-role-only RPCs validated through require_dashboard_actor and transaction-local app.actor_id"
    - "Shared internal retry/missed helper for provider dispatch failures with constant PII-free callback_missed notification"

key-files:
  created:
    - supabase/migrations/016_followups_callbacks_transfers.sql
    - supabase/tests/phase7_verification.sql
    - tests/phase7-migration-static.test.mjs
  modified: []

key-decisions:
  - "Migration 016 is a new paste-order 16 file after 014 and 015; migrations 001-015 were left untouched."
  - "016 replaces only authenticated table-level SELECT on settings with an explicit 41-column allowlist excluding transfer_number/start/end/days/large_order_rule_confirmed; 015 write revokes are preserved and no policies are redefined."
  - "v_transfer_settings_admin is owner-privileged with an explicit is_active_user + admin/manager filter and select-only authenticated grant; v_followups_masked copies 007 columns/order and appends the six new followups columns."
  - "All helper/RPC/trigger functions are SECURITY DEFINER with pinned search_path = ''; executable functions are service_role-only and trigger functions are revoked from public/anon/authenticated."
  - "Automatic callbacks require a complete callback gate, stay manual when closed, and are downgraded by settings_callback_gate_sync when the gate closes; transfers require complete destination/hours/days to enable."
  - "record_callback_dispatch success leaves status dialing (no unattended outbound result ingestion claimed); retry/missed logic is shared through retry_or_miss_callback for dispatch and staff-triggered record_callback_result."
  - "Verification runs only as one rolled-back synthetic transaction; hosted apply and execution remain the Plan 07-07 blocking checkpoint."

patterns-established:
  - "Confidential settings columns: revoke table SELECT, grant explicit column SELECT, expose restricted columns via role-gated owner view"
  - "Callback planner/dispatcher contract: list_unprepared_auto_callbacks -> commit_callback_plan -> claim_due_callbacks (no-join FOR UPDATE OF f SKIP LOCKED) -> record_callback_dispatch/record_callback_result"
  - "PII-free audit/notification/event payloads: ids, field names, enums, booleans, counts, timestamps and constant notification body only"

requirements-completed: [FOLLOW-01, FOLLOW-02, FOLLOW-04, FOLLOW-05, FOLLOW-06, FOLLOW-07, FOLLOW-08, FOLLOW-09]

coverage:
  - id: D1
    description: "Migration 016 schema, views, settings confidentiality, gate helpers/triggers and manual follow-up RPCs"
    requirement: FOLLOW-01
    verification:
      - kind: unit
        ref: "node --test tests/phase7-migration-static.test.mjs"
        status: pass
    human_judgment: true
    rationale: "Static contract tests prove migration source/structure locally; SQL runtime semantics and hosted apply are executed only at the Plan 07-07 blocking checkpoint."
  - id: D2
    description: "Migration 016 automatic callback planning/claim/dispatch/result/retry-missed RPCs, transfer enrichment and caller_context_bundle replacement"
    requirement: FOLLOW-06
    verification:
      - kind: unit
        ref: "node --test tests/phase7-migration-static.test.mjs"
        status: pass
    human_judgment: true
    rationale: "Static contract tests prove signatures/security/PII-free payloads locally; rolled-back SQL execution on Postgres remains for Plan 07-07."
  - id: D3
    description: "Rolled-back synthetic verification SQL covering every 016 object, gate, role rejection, retry/notification, audit and confidentiality path"
    requirement: FOLLOW-07
    verification:
      - kind: unit
        ref: "node --test tests/phase7-migration-static.test.mjs#7-9"
        status: pass
    human_judgment: true
    rationale: "Rollback-only/DO-block/synthetic/PASS coverage is statically proven; running phase7_verification.sql against Postgres is the Plan 07-07 checkpoint and is not claimed here."
  - id: D4
    description: "Zero-dependency static contract test suite for migration 016 and phase7_verification.sql"
    verification:
      - kind: unit
        ref: "node --test tests/phase7-migration-static.test.mjs"
        status: pass
    human_judgment: false

metrics:
  duration: 50min
  completed: 2026-12-21
  status: complete
---

# Phase 7 Plan 01: Follow-ups, Callbacks & Transfers Database Contract Summary

**Re-runnable migration 016 with Phase 7 follow-up/callback/transfer schema, gated SECURITY DEFINER RPCs, transfer confidentiality view, enriched caller_context_bundle, rolled-back verification SQL and zero-dependency static contract tests**

## Performance

- **Duration:** 50min
- **Started:** 2026-12-21T06:59:00+05:30
- **Completed:** 2026-12-21T07:49:00+05:30
- **Tasks:** 3
- **Files modified:** 3 created (migration, verification SQL, static test)

## Accomplishments

- Added `supabase/migrations/016_followups_callbacks_transfers.sql` (paste order 16, after 014 and 015, frozen 001-015 untouched) with transfer/followup/call columns, partial indexes, `v_followups_masked` extension, settings column-level SELECT confidentiality, owner-privileged `v_transfer_settings_admin`, gate helpers/triggers and all Phase 7 manual/automatic callback, result, retry/missed and transfer-enrichment RPCs plus the replacement `caller_context_bundle`.
- Enforced automatic callbacks and transfers off by default through complete-gate helpers, `settings_gate_guard`, `followup_auto_mode` and `settings_callback_gate_sync`; kept audit/notifications/ticket events PII-free and notifications constant-body.
- Authored `supabase/tests/phase7_verification.sql` as one `begin; ... rollback;` transaction with 16 DO blocks, synthetic `+9190000000xx` phones, 7xx UUID fixtures and PASS assertions covering every function, trigger, grant, gate, role rejection, no-op/idempotency, retry/missed notification, result outcome/ticket update, transfer confidentiality and PII-free audit path.
- Created `tests/phase7-migration-static.test.mjs` (10 tests, zero dependencies) proving frozen-file hygiene, re-runnable DDL, security definer/pinned search_path/service-role-only grants, allowlists/gates/triggers/RPC semantics, PII-free audit/notifications/events, rollback-only/DO-block/synthetic verification shape and coverage needles.

## Task Commits

Each task was committed atomically:

1. **Task 1: Tracer slice - schema, views, gates and manual follow-up RPCs** - `e0a4102` (feat)
2. **Task 2: Remaining automatic callback/result/enrichment RPCs and caller_context_bundle replacement** - `cc05d3c` (feat)
3. **Task 3: Rolled-back Phase 7 verification SQL and final static coverage** - `f57a5b4` (test)

**Plan metadata:** pending final metadata commit (this SUMMARY file)

## Files Created/Modified

- `supabase/migrations/016_followups_callbacks_transfers.sql` - Complete Phase 7 database contract: additive settings/followups/calls columns, indexes, masked view extension, transfer settings column confidentiality and gated view, gate helper/trigger surface, manual and automatic callback RPCs, shared retry/missed helper, transfer enrichment and enriched caller_context_bundle.
- `supabase/tests/phase7_verification.sql` - Single `begin; ... rollback;` DO-block verification script with synthetic fixtures and PASS assertions for all 016 objects, gates, roles, retry/missed paths, result/ticket updates, confidentiality and PII-free audit/notifications/ticket events.
- `tests/phase7-migration-static.test.mjs` - Zero-dependency `node:test` static contract suite (10 tests) for migration 016 and the verification SQL.

## Decisions Made

- Preserved frozen migrations 001-015 and Phase 6 conventions; no earlier migration edit.
- Narrowed authenticated settings SELECT to an explicit 41-column allowlist excluding the five restricted transfer columns and did not restore 015 write revokes; existing settings RLS policies were not redefined.
- Chose owner-privileged `v_transfer_settings_admin` with embedded active admin/manager filter and select-only authenticated grant; added restricted transfer keys and `transfer_gate: true` marker to `caller_context_bundle` while copying its 012 body verbatim.
- Centralised provider-dispatch retry/missed behaviour in one SECURITY DEFINER helper so `record_callback_dispatch` and staff-triggered `record_callback_result` agree on max attempts, gap, gate, `auto_prepared_at` and the constant `callback_missed` notification.
- Deferred hosted apply/execution of migration 016 and phase7_verification.sql to Plan 07-07's blocking checkpoint; no hosted execution result is claimed here.

## Deviations from Plan

None - plan contract executed as written. Minor in-progress implementation corrections made before their task commits:

- Removed a temporary placeholder helper reference in `update_followup` and replaced it with explicit allowlisted followup JSON before the Task 1 commit.
- Backed the `record_callback_result` plain-connected case with synthetic ticket 721 so the `Callback connected` ticket_event body is genuinely asserted; added a matching plain/zero-row PASS message split for `v_transfer_settings_admin` role visibility.
- Per execution instructions, `.planning/STATE.md`, `ROADMAP.md`, `REQUIREMENTS.md` and all Phase 6 files were not modified, and no GSD tracking commands were run.

## Issues Encountered

- SQL syntax/runtime behaviour could not be executed locally (no local PostgreSQL/psql); static contract tests, balanced dollar-quote/parenthesis checks and the rolled-back verification SQL (for Plan 07-07) provide coverage. Hosted apply remains pending the Plan 07-07 checkpoint.

## User Setup Required

None - no external service configuration required. Hosted apply of 016 and manual execution of `supabase/tests/phase7_verification.sql` are deliberately deferred to Plan 07-07's blocking checkpoint.

## Next Phase Readiness

- The complete Phase 7 database contract consumed by Plans 07-02..07-06 is in place and statically verified.
- Hosted apply/verification of 016 must be performed at Plan 07-07's blocking checkpoint; migration 016 has not been applied to any hosted project in this execution.

## Tests Run

- `node --test tests/phase7-migration-static.test.mjs` — 10 pass / 0 fail
- `node --test tests/phase6-migration-static.test.mjs tests/phase6-review-hardening.test.mjs tests/phase6-runbook.test.mjs` — 25 pass / 0 fail
- `node --test tests/*.test.mjs` — 925 pass / 0 fail

## Self-Check: PASSED

- `supabase/migrations/016_followups_callbacks_transfers.sql` exists and is committed (`cc05d3c`, tracer base `e0a4102`).
- `supabase/tests/phase7_verification.sql` exists and is committed (`f57a5b4`).
- `tests/phase7-migration-static.test.mjs` exists and is committed (`e0a4102`/`cc05d3c`/`f57a5b4`).
- Task commits verified as ancestors of HEAD; static tests pass.

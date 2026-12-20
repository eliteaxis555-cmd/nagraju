---
phase: 05-dashboard-reads-today-calls-contacts-tickets
plan: 02
subsystem: database-auth
tags: [postgres, supabase, rls, security-definer, realtime, typescript, edge-functions]

# Dependency graph
requires:
  - phase: 01-foundation
    provides: core schema/RLS/masked views, service-role-only calls/wallet/webhook/tool writes
  - phase: 03-atomic-pipeline
    provides: apply_inbound_result, call_outcome variables, scoring/score_history, details conventions
  - phase: 04-live-call
    provides: migration 012 SECURITY DEFINER style, live store adapter pattern, verification SQL style
provides:
  - Migration 013 dashboard operations RPCs (require_dashboard_actor, update_contact, set_contact_block, add_contact_note, override_lead_score, erase_contact, review_call, update_ticket)
  - Deactivated-assignee ticket-return trigger with assignee_deactivated events and unsent manager notification rows
  - Idempotent Realtime publication membership for calls, tickets, followups, wallet_entries
  - Rolled-back synthetic verification SQL and static migration contract tests
  - Shared dashboard-auth.ts helpers, Supabase auth adapter and seven-RPC dashboard store adapter
affects: [05-03, 05-04, 05-05, 05-06, 05-07, 05-08, 05-09]

# Actuals (#2632)
actuals:
  tokens: 58044
  tasks: 3
  commits: 3

# Tech tracking
tech-stack:
  added: []
  patterns:
    - SECURITY DEFINER RPCs with pinned search_path = '' and service-role-only EXECUTE
    - PII-free audit summaries and idempotent changed=false repeats
    - Pure injected-client Edge shared adapters (Node/Deno agnostic, Web APIs only)
    - Rollback-only DO-block verification SQL with synthetic +9190000000xx fixtures

key-files:
  created:
    - supabase/migrations/013_dashboard_operations.sql
    - supabase/tests/phase5_verification.sql
    - tests/phase5-migration-static.test.mjs
    - supabase/functions/_shared/dashboard-auth.ts
    - supabase/functions/_shared/dashboard-auth-supabase.ts
    - supabase/functions/_shared/dashboard-store-supabase.ts
    - tests/phase5-dashboard-auth.test.mjs
  modified: []

key-decisions:
  - "Ticket transition graph allows forward skipping along open -> in_progress -> waiting_customer -> resolved -> closed, rejects all backward moves and open -> closed, and treats closed as terminal; mirrored verbatim in 05-UI-SPEC, migration comments and verification SQL"
  - "Estimate close requires outcome won|lost|no_response plus non-empty resolution_note when transitioning into closed; note-only updates on an already-closed estimate ticket stay allowed"
  - "erase_contact nulls wallet_entries.call_id without deleting rows so the ledger sum is preserved, anonymises tickets/ticket_events, deletes raw webhook/tool rows for erased interactions and returns counts plus audio remote_not_stored"
  - "Deactivated-assignee trigger returns open/in_progress/waiting_customer/resolved tickets to unassigned, inserts one assignee_deactivated event and one unsent notifications row per ticket, and leaves closed tickets untouched"
  - "Verification SQL seeds past updated_at values because now() is constant inside one transaction, letting it prove updated_at advances on ticket updates and deactivation returns"
  - "dashboard-auth.ts exposes mapStoreFailure, ROLE_CAPABILITIES and hasDashboardCapability alongside the required helpers for Plans 05-03..05-05 consumers"

patterns-established:
  - "Dashboard write RPCs validate p_actor inside SQL via require_dashboard_actor, return {ok, changed, ...} JSON and write audit rows without PII text"
  - "Supabase adapters accept injected clients and map RPC errors to fixed allowlisted codes only"
  - "Static migration tests prove security, grants, re-runnability, publication guard and rollback-only verification structure without a database"

requirements-completed: [UI-01, UI-14, CALLER-06, PRIV-05, TICKET-05, TICKET-08]

coverage:
  - id: D1
    description: "Migration 013 atomic dashboard RPCs, deactivation trigger and Realtime publication membership, re-runnable after frozen 001-012"
    requirement: "TICKET-05"
    verification:
      - kind: unit
        ref: "node --test tests/phase5-migration-static.test.mjs"
        status: pass
      - kind: manual_procedural
        ref: "Plan 05-09: apply 013 then run supabase/tests/phase5_verification.sql in hosted SQL Editor (BEGIN...ROLLBACK)"
        status: unknown
    human_judgment: true
    rationale: "Hosted application of migration 013 and execution of the rolled-back verification SQL are deferred to the Plan 05-09 blocking checkpoint; local work is static contract proof only"
  - id: D2
    description: "Rolled-back synthetic verification SQL covering all nine functions, grants, trigger, publication and RLS invariants"
    requirement: "PRIV-05"
    verification:
      - kind: unit
        ref: "tests/phase5-migration-static.test.mjs#6-8"
        status: pass
      - kind: manual_procedural
        ref: "Run supabase/tests/phase5_verification.sql on hosted non-production project after migration 013"
        status: unknown
    human_judgment: true
    rationale: "Verification SQL is only executable against hosted Postgres; local static test proves structure and coverage needles"
  - id: D3
    description: "Shared dashboard auth/role/body/error helpers, Supabase auth adapter and seven-RPC store adapter"
    requirement: "UI-01"
    verification:
      - kind: unit
        ref: "tests/phase5-dashboard-auth.test.mjs#1-14"
        status: pass
    human_judgment: false
  - id: D4
    description: "UI-14 Realtime publication membership and shared handler auth/error contracts for Phase 5 Edge Functions"
    requirement: "UI-14"
    verification:
      - kind: unit
        ref: "tests/phase5-migration-static.test.mjs#5, tests/phase5-dashboard-auth.test.mjs#14"
        status: pass
    human_judgment: false

# Metrics
duration: 45min
completed: 2026-12-20
status: complete
---

# Phase 5 Plan 02: Dashboard Operations Migration, Verification SQL & Shared Auth/Store Summary

**Re-runnable migration 013 with nine SECURITY DEFINER dashboard RPC functions, a deactivated-assignee ticket-return trigger with manager notification rows, and idempotent Realtime publication, proven by rolled-back verification SQL/static contracts and pure auth/RPC store adapters**

## Performance

- **Duration:** 45min
- **Started:** 2026-12-20T17:20:00Z (approx)
- **Completed:** 2026-12-20T12:22:00Z
- **Tasks:** 3
- **Files modified:** 7 created

## Accomplishments
- `supabase/migrations/013_dashboard_operations.sql` defines `require_dashboard_actor`, `update_contact`, `set_contact_block`, `add_contact_note`, `override_lead_score`, `erase_contact`, `review_call`, `update_ticket` and trigger function `return_deactivated_assignee_tickets` with `security definer`, pinned `search_path = ''`, schema-qualified references and service-role-only execute; frozen 001-012 are untouched and no tables/columns/jobs/billing fields are added
- Forward-skip ticket transition graph (open -> in_progress|waiting_customer|resolved, in_progress -> waiting_customer|resolved, waiting_customer -> resolved, resolved -> closed, closed -> none; backward transitions and open -> closed rejected with `invalid_ticket_transition`), estimate closing requires won/lost/no_response plus resolution_note (`invalid_ticket_close`); agent updates restricted to assigned tickets
- DPDP `erase_contact` deletes contact/calls/notes/contact follow-ups, anonymises tickets and ticket_events, deletes raw webhook_events/tool_requests for erased interactions, detaches wallet_entries.call_id preserving the ledger sum, audits `contact_erase` with counts only, returns `audio: 'remote_not_stored'`
- Deactivation trigger moves non-closed assigned tickets to unassigned with `assignee_deactivated` events and unsent `notifications` rows (no email sending); Realtime publication DO block idempotently adds calls/tickets/followups/wallet_entries without FULL replica identity
- `supabase/tests/phase5_verification.sql` is a single BEGIN...ROLLBACK script with eleven DO blocks, synthetic `+9190000000xx` fixtures only, dynamic EXECUTE fixture writes and assertions covering grants/publication/trigger/RLS plus every function behaviour and PII-free audit invariant
- `tests/phase5-migration-static.test.mjs` statically proves frozen migrations, nine SECURITY DEFINER functions, grants, re-runnability, publication idempotence, forbidden tokens, rollback-only structure, synthetic-only phones and zero bare DDL/DML outside DO blocks
- `dashboard-auth.ts` enforces exact Bearer parsing, verifyAccessToken-before-loadProfile, active/valid/allowed role checks, 64 KiB plain-object body cap, 405 Allow headers and safe 401/403/404/400/500 error mapping; `dashboard-auth-supabase.ts` and `dashboard-store-supabase.ts` are pure injected-client adapters mapping exact RPC names/params and allowlisted errors
- `tests/phase5-dashboard-auth.test.mjs` exercises all helpers/adapters with fake clients and requests plus static source invariants; combined verify run passes 22/22 tests with zero dependencies

## Task Commits

Each task was committed atomically (exact paths only via `git commit --only`):

1. **Task 1: Migration 013 atomic dashboard write/erase/review/ticket functions, deactivation trigger and Realtime publication** - `847cc41` (feat)
2. **Task 2: Rolled-back Phase 5 verification SQL and migration static test** - `9d323ad` (test)
3. **Task 3: Shared dashboard auth helpers, Supabase auth adapter and RPC store adapter with tests** - `554ca35` (feat)

**Plan metadata:** `docs(05-02): complete dashboard operations migration auth plan` (this SUMMARY commit)

## Files Created/Modified
- `supabase/migrations/013_dashboard_operations.sql` - Re-runnable Phase 5 migration with nine SECURITY DEFINER functions, trigger and Realtime publication DO block
- `supabase/tests/phase5_verification.sql` - Rollback-only synthetic verification of security/grants/behaviour for migration 013
- `tests/phase5-migration-static.test.mjs` - Zero-dependency static contract tests for migration 013 and verification SQL
- `supabase/functions/_shared/dashboard-auth.ts` - Shared auth/role/body/error helpers and capability matrix
- `supabase/functions/_shared/dashboard-auth-supabase.ts` - Injected-client Supabase Auth token/profile adapter
- `supabase/functions/_shared/dashboard-store-supabase.ts` - Injected-client seven-RPC dashboard store adapter
- `tests/phase5-dashboard-auth.test.mjs` - Fake-client/request unit and static source tests for the three shared modules

## Decisions Made
- Kept the intentional forward-skip ticket transition graph mirrored by 05-UI-SPEC and Plan 05-08, with closed as terminal and no backward transitions; estimate-close validation runs on the transition into closed so note-only updates on already-closed estimate tickets remain possible.
- `erase_contact` detaches `wallet_entries.call_id` instead of deleting ledger rows so wallet sums remain unchanged; raw Sarvam webhook rows are deleted only for `source = 'sarvam'` interaction ids of erased calls.
- Verification SQL seeds past `updated_at` values (`2026-01-01T00:00:00Z`) to prove timestamp advancement because `now()` is constant within the single verification transaction.
- Added `mapStoreFailure`, `ROLE_CAPABILITIES` and `hasDashboardCapability` exports required by Plans 05-03..05-05, and `DashboardReviewCallInput` for the store adapter's `reviewCall` shape.

## Deviations from Plan

None - plan executed exactly as written. Verification SQL and migration 013 are locally proven by static tests only; hosted SQL execution remains the Plan 05-09 checkpoint as planned.

## Issues Encountered
- Parallel Plan 05-01 commits appeared in the shared working tree mid-run; each 05-02 task commit was staged and committed with `git commit --only` against only this plan's exact paths, leaving 05-01 files untouched.
- A test helper in `tests/phase5-dashboard-auth.test.mjs` initially passed a plain string instead of a `text()` function for the fake request; fixed inline before the Task 3 commit.

## User Setup Required
None - no external service configuration required in this plan. Hosted apply remains for Plan 05-09:
- Paste `supabase/migrations/013_dashboard_operations.sql` after `012_live_call.sql` (paste order 13); expected result "Success. No rows returned".
- Run `supabase/tests/phase5_verification.sql` manually in the SQL Editor as the project owner; it is one `begin; ... rollback;` transaction and must print only PASS notices (no rows committed).
- Later Phase 5 Edge Function entries import these shared modules and run with handler-side `Authorization: Bearer` verification via Supabase Auth `getUser` plus active profile/role checks; deploy with `--no-verify-jwt` and `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` Edge secrets only.

## Next Phase Readiness
- Plans 05-03 (contacts/call-review handlers), 05-04 (call-review/tickets handlers) and 05-05 (recording-stream) can import `dashboard-auth.ts`, `dashboard-auth-supabase.ts` and `dashboard-store-supabase.ts` contracts as written.
- Migration 013 and `phase5_verification.sql` are ready for the Plan 05-09 hosted apply/verification checkpoint; no hosted SQL results are fabricated here.
- STATE/ROADMAP/REQUIREMENTS tracking is intentionally left to the orchestrator.

## Self-Check: PASSED

- FOUND: supabase/migrations/013_dashboard_operations.sql
- FOUND: supabase/tests/phase5_verification.sql
- FOUND: tests/phase5-migration-static.test.mjs
- FOUND: supabase/functions/_shared/dashboard-auth.ts
- FOUND: supabase/functions/_shared/dashboard-auth-supabase.ts
- FOUND: supabase/functions/_shared/dashboard-store-supabase.ts
- FOUND: tests/phase5-dashboard-auth.test.mjs
- FOUND: 847cc41
- FOUND: 9d323ad
- FOUND: 554ca35
- `node --test tests/phase5-migration-static.test.mjs tests/phase5-dashboard-auth.test.mjs` -> 22 pass, 0 fail, 0 skipped

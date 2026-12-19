---
phase: 03-atomic-post-call-pipeline-call-recording
plan: 02
subsystem: database
tags: [postgres, plpgsql, supabase, migrations, security-definer, rls, masked-views, idempotency]
requires:
  - phase: 01-day-0-setup-secure-schema-seed-foundation
    provides: Frozen schema 001-009, monotonic last_event_at trigger, partial unique idempotency guards, RLS/grants, owner-privileged masked views, rolled-back verification conventions
provides:
  - "supabase/migrations/010_pipeline_schema_additions.sql - contacts.score_history, calls.review_flags, one_followup_per_call_kind partial unique index, review-list indexes, re-created v_contacts_masked/v_calls_masked with masking and SELECT-only grants preserved"
  - "supabase/migrations/011_apply_inbound_result.sql - SECURITY DEFINER apply_inbound_result(p_event_id bigint, p_result jsonb) plus service-role-only mark_webhook_event_failed/mark_webhook_event_ignored helpers"
  - "supabase/tests/phase3_verification.sql - 13-section rolled-back SQL Editor proofs with expected outputs and PASS notices"
  - "tests/phase3-migration-static.test.mjs - zero-dependency static contract tests (6 passing)"
affects: [phase-03-plan-03, phase-03-plan-04, phase-05, phase-08]

actuals:
  tokens: 44420
  tasks: 3
  commits: 3

tech-stack:
  added: []
  patterns:
    - "SECURITY DEFINER plpgsql with pinned search_path = '' and service_role-only EXECUTE; revoke from public, anon, authenticated before grant"
    - "Single-transaction post-call writer with processed-event short-circuit, monotonic last_event_at upserts, OR-only flags and always-run non-monotonic call_count recomputation"
    - "Re-runnable guarded migration style (ADD COLUMN IF NOT EXISTS / CREATE INDEX IF NOT EXISTS / CREATE OR REPLACE VIEW/FUNCTION / REVOKE-before-GRANT)"
    - "Rolled-back verification SQL: one BEGIN...ROLLBACK, all synthetic writes via dynamic EXECUTE inside DO blocks, expected-output comments and PASS notices"

key-files:
  created:
    - supabase/migrations/010_pipeline_schema_additions.sql
    - supabase/migrations/011_apply_inbound_result.sql
    - supabase/tests/phase3_verification.sql
    - tests/phase3-migration-static.test.mjs
  modified: []

key-decisions:
  - "Kept migrations 001-009 frozen; all Phase 3 schema/function work lives in new re-runnable migrations 010 and 011."
  - "Masked views are re-created by copying the exact 007 column list/order and viewer CASE masks, appending only score_history (viewer-masked via mask_viewer_jsonb) and review_flags, with owner-privileged design and authenticated SELECT-only grants re-asserted."
  - "Caller call_count is recomputed only in the always-run non-monotonic contacts UPDATE so a stale out-of-order event still yields the exact call-row count, while last_call_at/last_summary/name/aliases/last_event_at stay monotonic in the main UPDATE neutralised by the 005 trigger."
  - "Wallet stores only the precomputed plan charge once per call (negative usage row, gst_amount 0, no cost/margin fields); existing stored charges are never overwritten."
  - "Ticket step prefers linking a tool-created ticket found through tool_requests (create_ticket, ok=true, valid ticket_id) before creating a post_call ticket; due_at/merge/reopen activate only when settings.sla_hours / settings.merge_tickets_hours are configured."
  - "Event summary returns ids/counts/flags only (no phone, name, transcript or payload text); error helpers truncate error/reason to 500/200 chars."

requirements-completed: [PIPE-02, PIPE-03, PIPE-04, PIPE-05, PIPE-06, PIPE-07, PIPE-08, PIPE-09, PIPE-10, TICKET-02, TICKET-03, TICKET-06, TICKET-07, TICKET-09, CALLER-01, CALLER-02, CALLER-05, WALLET-02, PRIV-01]

coverage:
  - id: D1
    description: "Migration 010 adds guarded score_history/review_flags columns, one_followup_per_call_kind partial unique index, review indexes and re-created masked views with Phase 1 masking/grants preserved"
    requirement: "PRIV-01"
    verification:
      - kind: unit
        ref: "node --test tests/phase3-migration-static.test.mjs (migration 010 tests)"
        status: pass
    human_judgment: true
    rationale: "No local Postgres/DB access in this environment; runtime apply against hosted Postgres is verified by the rolled-back phase3_verification.sql in the Plan 03-04 hosted checkpoint."
  - id: D2
    description: "Migration 011 implements service-role-only SECURITY DEFINER apply_inbound_result transaction plus webhook failure/ignore bookkeeping helpers"
    requirement: "PIPE-02"
    verification:
      - kind: unit
        ref: "node --test tests/phase3-migration-static.test.mjs (migration 011 tests)"
        status: pass
    human_judgment: true
    rationale: "PL/pgSQL runtime behaviour and permissions must be proven on hosted Postgres via supabase/tests/phase3_verification.sql (Plan 03-04 checkpoint); static tests only prove source contracts."
  - id: D3
    description: "Rolled-back 13-section verification SQL with expected outputs/PASS notices and static completion of tests/phase3-migration-static.test.mjs"
    requirement: "PIPE-02"
    verification:
      - kind: unit
        ref: "node --test tests/phase3-migration-static.test.mjs (6 tests passing)"
        status: pass
    human_judgment: true
    rationale: "The verification SQL itself is designed to be pasted into the Supabase SQL Editor; execution is part of the Plan 03-04 hosted checkpoint."

duration: 27 min
completed: 2026-12-19
status: complete
---

# Phase 03 Plan 02: Atomic `apply_inbound_result` migrations Summary

**Re-runnable migrations 010/011 delivering the single-transaction post-call writer (caller/call/ticket/callback/do-not-call/missed-call/score/wallet/review/audio/event-processed) with Phase 1 guards, masked views and rolled-back verification proofs**

## Performance

- **Duration:** 27 min
- **Started:** 2026-12-19T11:20:03Z
- **Completed:** 2026-12-19T11:47:06Z
- **Tasks:** 3/3 completed
- **Files created:** 4

## Accomplishments

- `010_pipeline_schema_additions.sql`: guarded `contacts.score_history`, `calls.review_flags`, `one_followup_per_call_kind`, `calls_review_flags_gin`/`calls_review_state_idx`, and exact-copy re-creation of `v_contacts_masked`/`v_calls_masked` with only appended columns and Phase 1 owner-privileged masking + SELECT-only grants preserved.
- `011_apply_inbound_result.sql`: `apply_inbound_result(p_event_id bigint, p_result jsonb)` (SECURITY DEFINER, `set search_path = ''`, service-role-only execute) covering event guard/short-circuit, withheld-anonymous-per-call and known-caller resolution, alias rules, monotonic call/contact upserts, exact `call_count`, wallet-once charge, ticket tool-link/create/merge/reopen with priority/due rules, manual callback + supersede, do-not-call cancellation, abandoned `missed_call` follow-up, score/lock/stale/empty history, review flags + `raw_out_of_enum`, `archive_pending` mode, plus `mark_webhook_event_failed` and `mark_webhook_event_ignored`.
- `phase3_verification.sql`: 13-section rolled-back SQL Editor proof file (2436 lines, dynamic EXECUTE in DO blocks, 71 PASS notices, expected-output comments).
- `phase3-migration-static.test.mjs`: 6 zero-dependency static tests passing (`node --test tests/phase3-migration-static.test.mjs` exit 0).

## Task Commits

1. **Task 1: Migration 010 — pipeline storage additions, per-call follow-up guard and masked view updates** - `92d0356` (feat)
2. **Task 2: Migration 011 — atomic apply_inbound_result function** - `a384ebc` (feat)
3. **Task 3: Phase 3 rolled-back verification SQL and migration static test completion** - `e88fab3` (test)

**Plan metadata:** committed separately as `docs(03-02): complete apply_inbound_result migrations plan`

## Files Created/Modified

- `supabase/migrations/010_pipeline_schema_additions.sql` - new re-runnable schema additions and masked view re-creation
- `supabase/migrations/011_apply_inbound_result.sql` - new atomic post-call pipeline function and bookkeeping helpers
- `supabase/tests/phase3_verification.sql` - rolled-back verification proofs for all 13 sections
- `tests/phase3-migration-static.test.mjs` - static contract tests (created in Task 1, extended in Tasks 2 and 3)

## Verification

- `node --test tests/phase3-migration-static.test.mjs` → 6 tests, 6 pass, 0 fail.
- Static checks confirm migrations 001-009 untouched, 010/011 re-runnable/guarded, service-role-only execute grants, pinned empty `search_path`, no secret-shaped literals, no top-level DML in verification SQL, one BEGIN...ROLLBACK and 13 expected-output sections.
- Hosted Postgres execution of `phase3_verification.sql` is intentionally deferred to the Plan 03-04 apply checkpoint (no local DB/network access in this environment).

## Decisions Made

- Kept the exact 007 view column order/cases verbatim and appended only `score_history` / `review_flags`.
- Recompute `call_count` in the always-run non-monotonic contacts UPDATE; keep last_call_at/last_summary/name/aliases/last_event_at in the monotonic main UPDATE.
- Store only the precomputed wallet plan charge once per call; never overwrite a stored charge.
- Link tool-created tickets before post-call creation; due times and merge/reopen only when settings are configured.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Shared-index race included two pre-staged docs files in Task 2 commit**
- **Found during:** Task 2 commit verification
- **Issue:** The parallel 03-01 executor / another actor had staged `.planning/STATE.md` and `docs/runbook-phase2.md` in the shared repository index while Task 2 was being committed; commit `a384ebc` therefore also carried those two pre-existing staged documentation diffs alongside the intended 011 + static-test files. A concurrent 03-01 commit (`275dc42`) briefly sat on top of my commit and an attempted `git reset --soft HEAD~1` landed under it; I restored `275dc42` exactly before continuing.
- **Fix:** Left history intact rather than rebasing/rewriting the sibling's commit `275dc42` and its summary commit `ab49beb` (avoiding changing reported sibling hashes or losing the pre-staged documentation content). Task 3 and the SUMMARY commit were made with `git commit --only <paths>` to stage strictly this plan's files. No STATE/ROADMAP/REQUIREMENTS tracking commands were run by this executor.
- **Files modified:** `.planning/STATE.md`, `docs/runbook-phase2.md` (in `a384ebc` only; content was not authored by this executor)
- **Verification:** `git show --stat` inspected; all later commits contain only 03-02 files.
- **Committed in:** a384ebc

---

**Total deviations:** 1 auto-fixed (1 blocking/shared-repo race)
**Impact on plan:** No change to 010/011/verification/test content; only the Task 2 commit contains two unrelated pre-staged documentation lines that the orchestrator should be aware of.

## Known Stubs

None. The `p_result` envelope is fully consumed in SQL; hosted runtime proof is scheduled for Plan 03-04 (`phase3_verification.sql`) rather than stubbed.

## Issues Encountered

- No local Postgres/network access: SQL was validated by static inspection plus balanced/structural checks and the node static suite; the rolled-back verification SQL is ready for the Plan 03-04 Supabase SQL Editor checkpoint.
- Shared working tree/index concurrency with sibling 03-01 executor (documented under Deviations).

## Threat Flags

None beyond the plan's threat register (T-3-07…T-3-12 mitigations implemented: service-role-only SECURITY DEFINER functions with pinned search_path, replay/out-of-order guards, masked views preserved, no cost/margin fields, no PII in the returned summary).

## Next Phase Readiness

- Plan 03-03 can call `rpc('apply_inbound_result', { p_event_id, p_result })`, `mark_webhook_event_failed`, and `mark_webhook_event_ignored` with the exact envelope keys from Plan 03-01.
- Plan 03-04 must paste migration 010 then 011, then run `supabase/tests/phase3_verification.sql` in the SQL Editor (expect 71 PASS notices and a final ROLLBACK).

## Self-Check: PASSED

- Files exist: `supabase/migrations/010_pipeline_schema_additions.sql`, `supabase/migrations/011_apply_inbound_result.sql`, `supabase/tests/phase3_verification.sql`, `tests/phase3-migration-static.test.mjs`.
- Commits reachable from HEAD: `92d0356`, `a384ebc`, `e88fab3` (all `git merge-base --is-ancestor` checks exit 0).
- Static test suite: 6/6 passing (`node --test tests/phase3-migration-static.test.mjs`).

---
*Phase: 03-atomic-post-call-pipeline-call-recording*
*Completed: 2026-12-19*

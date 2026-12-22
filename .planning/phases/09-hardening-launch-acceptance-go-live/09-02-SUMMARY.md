---
phase: 09-hardening-launch-acceptance-go-live
plan: 02
subsystem: database
tags: [postgres, supabase, audit-log, triggers, security-definer, sql-verification, node-test]
status: complete

requires:
  - phase: 01-day-0-setup-secure-schema-seed-foundation
    provides: "004 audit_log/wallet_entries/job_runs schema; 006 audit_log append-only RLS/grants; 009 catalog/branch audit triggers"
  - phase: 05-dashboard-reads-today-calls-contacts-tickets
    provides: "013 override_lead_score score_override and erase_contact contact_erase audit producers"
  - phase: 06-editors-knowledge-publish-guarded-release
    provides: "014 settings_update, agent_modes_update and deployment_* audit producers; catalog/branch audit replacement"
  - phase: 07-follow-ups-callbacks-transfers
    provides: "016 transfer_settings_update audit producer; 011 wallet usage row writer"
  - phase: 08-safety-net-jobs-wallet-billing-reports-alerts
    provides: "017 wallet_topup audit and wallet_entries.idempotency_key; 018 phase8_safe_job_detail and phase8_sync_job_dispatches; 023 phase8_record_job_run and weekly/manual backup job_runs"
provides:
  - "024_phase9_audit_hardening.sql: PII-free wallet_entry and backup_export AFTER INSERT audit triggers after frozen 023"
  - "Rollback-only synthetic SQL verification of trigger security, timing, allowlists, kinds, manual/weekly exports, non-export exclusion and append-only audit_log"
  - "Zero-dependency static tests for migration 024, SQL hygiene and the complete SEC-04 audit producer map"
affects: [09-04]

actuals:
  tokens: 17247
  tasks: 3
  commits: 5
  plan_head_before: "e2f0bcb"
  plan_head_after: "a7a7e28"

tech-stack:
  added: []
  patterns:
    - "SECURITY DEFINER plpgsql trigger functions with pinned empty search_path, schema-qualified references and EXECUTE revoked from public/anon/authenticated (no RPC grant)"
    - "Strict jsonb_build_object allowlists derived from NEW columns plus presence booleans only, never raw note/reference/idempotency values"
    - "Backup export audit detail filtered only through public.phase8_safe_job_detail(new.detail) with trigger WHEN (new.job = 'weekly-export')"
    - "Single begin; ... rollback; synthetic verification file with DO-block dynamic EXECUTE writes and zero bare DDL/DML lines"
    - "Zero-dependency node:test static producer map asserting literal action/trigger strings in real migration and Edge source"

key-files:
  created:
    - supabase/migrations/024_phase9_audit_hardening.sql
    - supabase/tests/phase9_audit_coverage_verification.sql
    - tests/phase9-audit-coverage.test.mjs
  modified: []

key-decisions:
  - "Closes only the two SEC-04 gaps in one new migration 024 after frozen 023; 001-023 and Phase 8 handlers remain untouched"
  - "Wallet audit payload is exactly kind, amount, gst_amount, call_id_present, reference_present, has_note, idempotency_key_present; user_id carries NEW.created_by (null allowed for system usage rows)"
  - "Export audit payload is exactly job, ok, trigger, storage_copy, email_copy, copies_kept sourced from phase8_safe_job_detail; null-safe JSON nulls are acceptable and raw detail is never stored"
  - "Both trigger functions revoke execute from public, anon and authenticated and receive no service_role RPC grant because they are trigger-only"
  - "Verification SQL uses explicit synthetic bigint ids 900841..900846 and 9000901..9000904, synthetic UUID 00000000-0000-4000-8000-000000000901 and synthetic phones +919000000001/+919000000002 only"
  - "Existing SEC-04 producers are verified by static source assertions across 009/011/013/014/016/017/018/023 and their Edge entries rather than documentation claims"
  - "No STATE.md, ROADMAP.md, REQUIREMENTS.md, UI, package.json, migration 001-023 or Phase 8 file was modified by this plan"

patterns-established:
  - "No-PII audit triggers read presence booleans with IS NOT NULL and never copy note/reference/idempotency key text"
  - "Verification SQL asserts exact jsonb key arrays, boolean presence values, ledger sum invariance and trigger non-firing on non-export jobs"
  - "Static tests prove frozen migration hygiene, exact allowlists, append-only audit_log (no update/delete path) and package pins with zero new dependencies"

requirements-completed: [SEC-04]

coverage:
  - id: D1
    description: "Re-runnable Phase 9 migration 024 with SECURITY DEFINER pinned-search_path wallet_entry and backup_export audit triggers, exact PII-free allowlists, trigger WHEN weekly-export and no grant/RLS/table/column/cron/provider widening"
    requirement: "SEC-04"
    verification:
      - kind: unit
        ref: "node --test tests/phase9-audit-coverage.test.mjs#1-3 (9/9 targeted pass; full suite 1431/1431 pass)"
        status: pass
    human_judgment: false
  - id: D2
    description: "Rollback-only synthetic SQL verification for 024 functions/triggers/revokes, wallet kinds topup/usage/adjustment/refund allowlists, manual/weekly backup exports, failed ok=false run, ticket-sla non-audit exclusion and append-only audit_log"
    requirement: "SEC-04"
    verification:
      - kind: unit
        ref: "node --test tests/phase9-audit-coverage.test.mjs#4-5 (static hygiene, single begin/rollback, DO-block-only, synthetic-only checks pass)"
        status: pass
    human_judgment: false
  - id: D3
    description: "SEC-04 producer map across actual migrations and Edge functions: score overrides, wallet entries, settings changes, deployment releases, exports and erasures, plus price/branch audit triggers and no audit update/delete path"
    requirement: "SEC-04"
    verification:
      - kind: unit
        ref: "node --test tests/phase9-audit-coverage.test.mjs#6-9 (pass)"
        status: pass
    human_judgment: false
  - id: D4
    description: "Hosted paste/re-apply of migration 024 and rollback execution of phase9_audit_coverage_verification.sql against the test project (and later production Mumbai project)"
    requirement: "SEC-04"
    verification: []
    human_judgment: true
    rationale: "Requires hosted Supabase SQL Editor access and is scheduled at the Plan 09-04 blocking checkpoint; no hosted/provider action was performed in Plan 09-02."
---

# Phase 09 Plan 02: Audit Coverage Hardening Summary

**Single re-runnable migration 024 adding PII-free wallet-entry and backup-export audit triggers after frozen 023, with rolled-back synthetic verification SQL and a zero-dependency static SEC-04 producer map across existing migrations and Edge routes**

## Performance

- **Duration:** ~20 min (07:08Z base to 07:25Z summary)
- **Started:** 2026-12-22T07:08Z (base e2f0bcb)
- **Completed:** 2026-12-22T07:25Z
- **Tasks:** 3/3 completed
- **Files modified:** 3 created, 0 existing modified

## Accomplishments

- Added `supabase/migrations/024_phase9_audit_hardening.sql` with `phase9_audit_wallet_entry()` / `phase9_wallet_entry_audit` and `phase9_audit_backup_export()` / `phase9_backup_export_audit` trigger functions, SECURITY DEFINER plpgsql, pinned empty `search_path`, schema-qualified references, execute revoked from public/anon/authenticated, exact allowlists only, and no new tables/columns/RLS/grants/cron/provider-cost fields.
- Added `supabase/tests/phase9_audit_coverage_verification.sql` as NOT A MIGRATION, test-project-only, synthetic-only, single `begin; ... rollback;`, DO-block dynamic-EXECUTE-only SQL proving trigger security/timing, wallet entries for topup/usage/adjustment/refund, ledger sum unchanged, backup exports for manual/weekly/failed runs, ticket-sla non-audit exclusion, audit_log append-only grants/RLS and zero leftovers.
- Added `tests/phase9-audit-coverage.test.mjs` with 9 passing zero-dependency tests proving migration 024's contract, verification SQL hygiene and every SEC-04 producer (score overrides, wallet entries, settings changes, releases, exports, erasures, price/branch changes), no audit update/delete path, unchanged package pins and plan scope.

## Task Commits

Atomic task commits authored for this plan:

1. **Task 1: migration 024 wallet-entry and backup-export audit triggers with static contract test** - `ea1552a` (feat) — migration 024 and initial test were also swept into concurrent workspace commits `6726702` (feat(09)) and `fad68d1` (test(09)) by another agent running in the same working tree; content matches this plan.
2. **Task 2: Rolled-back synthetic audit coverage verification SQL** - `8b08b9f` (test)
3. **Task 3: SEC-04 producer coverage map and final suite** - `a7a7e28` (test)

**Plan metadata:** docs summary commit created after this file (docs(09-02)).

## Files Created/Modified

- `supabase/migrations/024_phase9_audit_hardening.sql` — Phase 9 SEC-04 hardening migration (paste order 24 after 023; two PII-free audit triggers).
- `supabase/tests/phase9_audit_coverage_verification.sql` — Rollback-only synthetic verification for migration 024.
- `tests/phase9-audit-coverage.test.mjs` — 9 zero-dependency static contract/hygiene/producer-map tests.
- `.planning/phases/09-hardening-launch-acceptance-go-live/09-02-SUMMARY.md` — this summary.

## Verification Results

- `node --test tests/phase9-audit-coverage.test.mjs` — **9 tests, 9 pass, 0 fail**.
- `node --test tests/*.test.mjs` — **1431 tests, 1431 pass, 0 fail** (0 cancelled, 0 skipped, 0 todo; duration ~78 s). The full-suite total includes concurrently added Phase 9 DPDP/API tests present at run time.
- No hosted Supabase, Sarvam, Vobiz, Vercel or provider action was performed.

## Decisions Made

- Migration 024 stays a single narrowly scoped SEC-04 migration after frozen 023; no earlier migration or Phase 8 handler is edited.
- Wallet trigger records `NEW.created_by` as `user_id` (null for system usage rows) and only allowlisted kind/amount/gst/presence fields.
- Export trigger filters detail only through `public.phase8_safe_job_detail(new.detail)` and fires only `WHEN (new.job = 'weekly-export')`, covering manual (trigger manual) and cron/synced weekly runs.
- Verification SQL uses explicit synthetic bigint ids and synthetic UUID/phone values so failures are attributable and rollback leaves zero rows.

## Deviations from Plan

None in implementation scope. One workspace/commit-process deviation:

- **Concurrent workspace commits swept plan files:** While this executor was writing the three allowed files in the shared main workspace, another Phase 9 executor committed concurrently and staged `supabase/migrations/024_phase9_audit_hardening.sql` and `tests/phase9-audit-coverage.test.mjs` inside commits `6726702` and `fad68d1` (which also contain the other plan's DPDP check script/verification SQL). Our own atomic commits (`ea1552a`, `8b08b9f`, `a7a7e28`) then completed/verified the same files. No other file was modified by this plan, and no untracked files were touched.
- Verification test needles were aligned to the actual synthetic JSON detail literal (`"trigger":"manual"` / `"trigger":"weekly"`) rather than single-quoted SQL tokens; UI/design-merge strings were not touched.

## Issues Encountered

- Concurrent Phase 9 agents are committing to the same `main` working tree, causing overlapping commit attribution; final content of all three plan files is correct and committed at `a7a7e28`.
- Hosted application of migration 024 and execution of `phase9_audit_coverage_verification.sql` remain for the Plan 09-04 blocking human checkpoint (no hosted action performed here).

## Next Phase Readiness

- Local SEC-04 hardening artifacts are complete and tests are green.
- Remaining: paste/apply migration 024 on the test project, run `phase9_audit_coverage_verification.sql` with rollback, and record observed audit rows in Plan 09-04 runbook W9 rows; then re-apply on the production Mumbai project before launch.

---
*Phase: 09-hardening-launch-acceptance-go-live*
*Completed: 2026-12-22*

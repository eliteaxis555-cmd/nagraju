---
phase: 08-safety-net-jobs-wallet-billing-reports-alerts
plan: 05
subsystem: database
tags: [postgres, plpgsql, supabase, edge-functions, cron, wallet, sla, capacity]
status: complete

requires:
  - phase: 08-safety-net-jobs-wallet-billing-reports-alerts
    provides: "08-01 migration 017 wallet_summary; 08-02 migration 018 job lattice/notifications/outbox; 08-03 migration 019 capacity peak helper; 08-04 migration 020 pipeline jobs"
provides:
  - "Migration 021: tickets.sla_escalated_for_due_at and phase8_sla_gate_open/phase8_wallet_guard_cycle/phase8_ticket_sla_cycle/phase8_capacity_watch_cycle SECURITY DEFINER service_role-only RPCs"
  - "Shared guard handler/store modules and cron-only wallet-guard, ticket-sla and capacity-watch Edge entries"
  - "Rolled-back phase8_guards_verification.sql and zero-dependency phase8-guard-jobs.test.mjs"
affects: [08-06, 08-07, 08-08, 08-09, 08-10]

actuals:
  tokens: 30193
  tasks: 3
  commits: 3

tech-stack:
  added: []
  patterns:
    - "Guard cycles are SECURITY DEFINER plpgsql RPCs with pinned empty search_path and service_role-only execute"
    - "Notifications are deduped via partial unique dedupe_key with ON CONFLICT DO NOTHING"
    - "Cron-only Edge entries delegate auth/allowlisting to shared handler modules and injected stores"

key-files:
  created:
    - supabase/migrations/021_phase8_guard_jobs.sql
    - supabase/functions/_shared/guard-jobs-handlers.ts
    - supabase/functions/_shared/guard-store-supabase.ts
    - supabase/functions/wallet-guard/index.ts
    - supabase/functions/ticket-sla/index.ts
    - supabase/functions/capacity-watch/index.ts
    - supabase/tests/phase8_guards_verification.sql
    - tests/phase8-guard-jobs.test.mjs
  modified: []

key-decisions:
  - "Reuse the migration 019 phase8_capacity_peak helper for the 15-minute inbound concurrency window instead of duplicating overlap SQL"
  - "Ticket SLA near window is due_at > p_now and <= p_now + 60 minutes; past is due_at <= p_now, both gated by phase8_sla_gate_open"
  - "Wallet guard and capacity dedupe keys use 6-hour (21600s) and 15-minute (900s) UTC epoch buckets with on-conflict do nothing"
  - "Handler responses expose exact allowlisted count/status keys and map store/RPC failures to constant internal_error"

requirements-completed: [JOB-04, JOB-05, JOB-06, WALLET-03, TICKET-04, OPS-03]

coverage:
  - id: D1
    description: "Migration 021 adds SLA escalation marker plus gate, wallet guard, ticket SLA and capacity watch RPCs"
    requirement: "JOB-04"
    verification:
      - kind: unit
        ref: "tests/phase8-guard-jobs.test.mjs#migration 021"
        status: pass
    human_judgment: false
  - id: D2
    description: "Three cron-only guard Edge entries share x-cron-secret auth, safe errors and allowlisted counts"
    requirement: "JOB-05"
    verification:
      - kind: unit
        ref: "tests/phase8-guard-jobs.test.mjs#guard handlers"
        status: pass
    human_judgment: false
  - id: D3
    description: "Rolled-back synthetic verification SQL and zero-dependency tests cover wallet/ticket/capacity guard contracts"
    requirement: "OPS-03"
    verification:
      - kind: unit
        ref: "node --test tests/phase8-guard-jobs.test.mjs"
        status: pass
    human_judgment: false
  - id: D4
    description: "Hosted migration 021 apply, verification SQL PASS notices and live guard endpoint samples"
    verification: []
    human_judgment: true
    rationale: "Requires the hosted Supabase project and deployment checks scheduled for the Plan 08-10 checkpoint"
---

# Phase 08 Plan 05: Guard Jobs Summary

**Wallet guard, ticket SLA near/past escalation and capacity watch implemented as migration 021 RPCs plus three cron-only Edge entries with rollback verification and zero-dependency tests**

## Performance

- **Duration:** 14 min
- **Started:** 2026-12-21T16:27:00Z
- **Completed:** 2026-12-21T16:41:00Z
- **Tasks:** 3
- **Files modified:** 8 (all new; zero existing files changed)

## Accomplishments
- Migration `021_phase8_guard_jobs.sql`: nullable `tickets.sla_escalated_for_due_at`, `phase8_sla_gate_open()` and SECURITY DEFINER pinned-search_path service_role-only `phase8_wallet_guard_cycle`, `phase8_ticket_sla_cycle` and `phase8_capacity_watch_cycle`.
- Wallet guard supports ok/unset no-op and low/one_day/zero/grace pending alerts with constant PII-free bodies and 6-hour bucket dedupe; never mutates settings/wallet or stops calls.
- Ticket SLA gate returns zero DML when `sla_hours` lacks a positive numeric entry; when open it alerts near (<=60 min) and past due, and escalates past tickets one level once per due_at with a constant `sla_escalated` ticket event.
- Capacity watch reads `settings.purchased_concurrency_limit`, returns unconfigured with zero alerts when null/nonpositive, otherwise compares 15-minute peak concurrency with 70% of the limit and emits 15-minute deduped `capacity_alert` notifications naming peak and limit only.
- Shared guard handler/store plus `wallet-guard`, `ticket-sla` and `capacity-watch` entries pin supabase-js 2.120.1, read exactly `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` and `CRON_SECRET`, enforce constant-time `x-cron-secret` POST-only auth, allowlist response keys and return safe 500 errors.
- Added rollback-only synthetic verification SQL and 16 zero-dependency tests; full suite `node --test tests/*.test.mjs` passes 1267/1267 and `npm run build` succeeds.

## Task Commits

1. **Task 1: Migration 021 guard RPCs** - `1d270c0` (feat)
2. **Task 2: Guard handlers/store and three cron entries** - `e7d46ce` (feat)
3. **Task 3: Verification SQL and zero-dependency tests** - `8021e7e` (test)

**Plan metadata:** summary file committed separately after execution

## Files Created

- `supabase/migrations/021_phase8_guard_jobs.sql` - SLA escalation marker, SLA gate helper and three guard cycle RPCs with service_role-only grants
- `supabase/functions/_shared/guard-jobs-handlers.ts` - Shared cron-only guard job factory with auth, clock ISO resolution, response allowlist and safe errors
- `supabase/functions/_shared/guard-store-supabase.ts` - Supabase service-role store wrapping the three guard RPCs with p_now and safe error codes
- `supabase/functions/wallet-guard/index.ts` - Cron-only credit guard entry
- `supabase/functions/ticket-sla/index.ts` - Cron-only ticket SLA entry
- `supabase/functions/capacity-watch/index.ts` - Cron-only call limit watch entry
- `supabase/tests/phase8_guards_verification.sql` - Rollback-only synthetic verification for gate, wallet levels/dedupe, ticket near/past/escalation and capacity thresholds/boundary
- `tests/phase8-guard-jobs.test.mjs` - Static migration/handler/store/entry tests plus runtime fake auth/store/clock tests

## Decisions Made
- Reused migration 019 `phase8_capacity_peak` helper for the 15-minute inbound overlap peak (same candidate-instant semantics, avoids duplicate overlap SQL).
- Store adapter reads no tables directly; only calls `phase8_wallet_guard_cycle`, `phase8_ticket_sla_cycle` and `phase8_capacity_watch_cycle` with `{ p_now }`.
- Ticket escalation marks `sla_escalated_for_due_at` to the due_at timestamp and writes `ticket_events` kind `sla_escalated` with constant body and null `created_by`.

## Deviations from Plan

None - plan executed exactly as written. Per orchestrator instruction, ROADMAP.md and STATE.md were not updated.

## Issues Encountered
None. Hosted migration 021 apply, hosted `phase8_guards_verification.sql` PASS output and live endpoint samples remain pending for the Plan 08-10 checkpoint.

## User Setup Required
None for this plan. Hosted apply and deployment verification are handled at Plan 08-10.

## Next Phase Readiness
- Guard job database contract, handlers and tests are complete and green; zero new dependencies and frozen migrations 001-020 untouched.
- Plan 08-10 can apply migration 021 and run `supabase/tests/phase8_guards_verification.sql` plus live guard endpoint checks after deployment.

---
*Phase: 08-safety-net-jobs-wallet-billing-reports-alerts*
*Completed: 2026-12-21*

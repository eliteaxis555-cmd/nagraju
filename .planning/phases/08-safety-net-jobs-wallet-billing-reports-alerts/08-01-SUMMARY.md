---
phase: 08-safety-net-jobs-wallet-billing-reports-alerts
plan: 01
subsystem: database
tags: [postgres, supabase, migration, security-definer, wallet, billing, edge-functions, credit-ui, node-test]
requires:
  - phase: 07-follow-ups-callbacks-transfers
    provides: "frozen migrations 001-016, require_dashboard_actor helper, settings column grants, dashboard-auth/edge handler conventions"
provides:
  - "supabase/migrations/017_phase8_wallet_billing.sql: idempotency_key column, partial unique/dedupe and kind/created indexes, service-role wallet_summary/wallet_topup RPCs"
  - "supabase/functions/_shared/wallet-rules.ts, wallet-handlers.ts, wallet-store-supabase.ts + wallet-summary/wallet-topup Edge entries"
  - "src/lib/format.mjs and src/lib/credit.mjs pure en-IN/credit helpers"
  - "src/app/credit/page.jsx: tracer admin wallet read + hold-to-confirm top-up path with role-safe views"
  - "supabase/tests/phase8_wallet_verification.sql and three zero-dependency test suites"
affects: [08-02, 08-03, 08-04, 08-05, 08-06, 08-07, 08-08, 08-09, 08-10]
actuals:
  tokens: 67567
  tasks: 3
  commits: 3
tech-stack:
  added: []
  patterns:
    - "SECURITY DEFINER wallet RPCs with pinned search_path = '' and service_role-only EXECUTE; client-rate-only ledger"
    - "Idempotent append-only top-ups keyed by partial unique idempotency_key with duplicate return and unique_violation recovery"
    - "Browser-facing Edge handlers: OPTIONS 204 preflight before 405, handler-side Bearer/role auth, 64 KiB body cap, strict allowlists"
    - "Pure dependency-free format/credit modules; static-export native dialog hold-to-confirm care level 3 with keyboard two-step and in-memory idempotency key"
key-files:
  created:
    - supabase/migrations/017_phase8_wallet_billing.sql
    - supabase/tests/phase8_wallet_verification.sql
    - supabase/functions/_shared/wallet-rules.ts
    - supabase/functions/_shared/wallet-handlers.ts
    - supabase/functions/_shared/wallet-store-supabase.ts
    - supabase/functions/wallet-summary/index.ts
    - supabase/functions/wallet-topup/index.ts
    - src/lib/format.mjs
    - src/lib/credit.mjs
    - src/app/credit/page.jsx
    - tests/phase8-wallet-edge.test.mjs
    - tests/phase8-wallet-helpers.test.mjs
    - tests/phase8-wallet-migration.test.mjs
  modified: []
key-decisions:
  - "Migration 017 is paste order 17 after 016; frozen migrations 001-016 remain untouched; no pg_cron schedules, no provider cost or margin fields exist."
  - "wallet_summary allows all four active roles and returns only the exact allowlisted summary shape; wallet_topup is admin-only in both handler and SQL."
  - "Top-up idempotency uses wallet_entries.idempotency_key with a partial unique index and duplicate return; ledger stays append-only (no update/delete path) and audit stores only amount/gst/balance/presence booleans."
  - "Trailing 7 complete IST-day average uses usage debits only; days_of_credit_left is 0 at/below zero balance, rounded to one decimal with positive history, null without history."
  - "/credit tracer gates every query by creditViewMode before calling wallet-summary; top-up uses 1500 ms hold with keyboard two-step Confirm and record, single invoke, no auto-retry and an in-memory idempotency key."
patterns-established:
  - "Wallet rules/shaping in pure shared TS module with injected auth/store/clock and Web-only globals for edge tests"
  - "Rollback-only synthetic Phase 8 verification SQL with dynamic EXECUTE fixture writes and zero bare DDL/DML outside DO blocks"
  - "Static-export page tests verify helper imports resolve and bindings exist before runtime tests"
requirements-completed: [WALLET-01, WALLET-04]
coverage:
  - id: D1
    description: "Migration 017 schema additions, idempotent ledger constraints, wallet_summary/wallet_topup SECURITY DEFINER RPCs and service-role-only grants"
    requirement: WALLET-01
    verification:
      - kind: unit
        ref: "node --test tests/phase8-wallet-migration.test.mjs"
        status: pass
    human_judgment: true
    rationale: "Static contracts pass locally; applying 017 and running phase8_wallet_verification.sql against Postgres is observed at the Plan 08-10 checkpoint."
  - id: D2
    description: "Browser-facing wallet-summary and wallet-topup handlers/store with role gating, strict validation, CORS, body caps and safe error mapping"
    requirement: WALLET-04
    verification:
      - kind: unit
        ref: "node --test tests/phase8-wallet-edge.test.mjs"
        status: pass
    human_judgment: true
    rationale: "Local fake-auth/store contract tests pass; hosted Edge deployment and authenticated endpoint calls are recorded at the Plan 08-10 checkpoint."
  - id: D3
    description: "Pure format/credit helpers and tracer /credit page with admin top-up and manager/viewer/agent role-safe views"
    requirement: WALLET-01
    verification:
      - kind: unit
        ref: "node --test tests/phase8-wallet-helpers.test.mjs tests/phase8-wallet-edge.test.mjs"
        status: pass
      - kind: other
        ref: "npm run build (static export includes /credit)"
        status: pass
    human_judgment: true
    rationale: "Helper/page static contracts and build pass locally; browser role walkthrough, keyboard/TalkBack and live behavior are verified at the Plan 08-10 checkpoint."
  - id: D4
    description: "Rolled-back synthetic phase8_wallet_verification.sql and zero-dependency static contract tests"
    verification:
      - kind: unit
        ref: "node --test tests/phase8-wallet-migration.test.mjs"
        status: pass
    human_judgment: true
    rationale: "Rollback-only shape and coverage are statically proven; SQL execution on the hosted test project remains pending the Plan 08-10 checkpoint."
metrics:
  duration: 30min
  completed: 2026-12-21
  status: complete
---

# Phase 8 Plan 01: Safety-Net Jobs, Wallet & Billing, Reports & Alerts Summary

**Prepaid wallet ledger migration 017, service-role wallet-summary/wallet-topup Edge handlers, pure format/credit helpers and the tracer /credit admin read-and-hold-to-confirm top-up path with role-safe views**

## Performance

- **Duration:** ~30 min
- **Completed:** 2026-12-21
- **Tasks:** 3/3
- **Files created:** 13 (no existing migration, page, config, planning or test file modified)

## Accomplishments

- Added re-runnable `017_phase8_wallet_billing.sql` (paste order 17 after 016; frozen 001-016 unchanged) with `wallet_entries.idempotency_key`, partial unique index, kind/created index, and service-role-only SECURITY DEFINER `wallet_summary`/`wallet_topup` RPCs. Summary returns the exact allowlisted client-rate-only shape with IST trailing 7-day usage average, days-left boundaries, alert states and no provider cost/margin fields; top-up is admin-only, strictly validated, trims fields, returns duplicates by idempotency key with one ledger row, recovers from unique races, keeps the ledger append-only and writes PII-free audit fields only.
- Added `wallet-rules.ts`, `wallet-handlers.ts`, `wallet-store-supabase.ts` and thin `wallet-summary`/`wallet-topup` Edge entries with pinned Supabase client import, two env reads, OPTIONS-aware misconfigured guard, 204 preflight before 405, handler-side Bearer auth and role allowlists (all active roles for summary, admin only for top-up), 64 KiB body cap, strict `{}`/top-up allowlists, response shaping without raw DB text/PII/provider fields, and safe 400/401/403/500 responses.
- Added dependency-free `src/lib/format.mjs` and `src/lib/credit.mjs` covering en-IN rupee formatting, IST date/relative/duration/request/share/count formats, role capabilities, top-up validation/body/idempotency/consequence/error mapping, alert-state role copy and days-left copy, IST day grouping and credit view-model filtering without input mutation.
- Added `src/app/credit/page.jsx` tracer route: skip link, `#main-content`, h1 Credit, subtitle, footer timezone once and support path; role-gated before any query with no-permission state; admin reads `wallet-summary` and records one top-up through native dialog validation, exact consequence sentence, 1500 ms hold-to-confirm plus keyboard `Confirm and record`, in-memory idempotency key, single `wallet-topup` invoke, no auto-retry, `Recording…` state, 6 s success toast without Undo and mapped safe errors; manager/viewer/agent see role-appropriate read-only/balance-only states with no admin form; realtime `wallet_entries` subscription only for ledger-capable roles.
- Added rollback-only synthetic `supabase/tests/phase8_wallet_verification.sql` (12 DO-block sections, begin/rollback, synthetic fixtures `8xx` UUIDs/`+9190000000xx` phones/`@example.invalid`) and three zero-dependency test files covering edge contracts, helper boundaries/purity and migration/verification static contracts.

## Task Commits

Each task was committed atomically:

1. **Task 1: Tracer — wallet billing migration, Edge handlers and first `/credit` path** — `bc14427` (feat)
2. **Task 2: Complete pure format/credit helper coverage and purity checks** — `acedc6e` (test)
3. **Task 3: Rolled-back wallet verification SQL and migration static tests** — `49659ae` (test)

_Note: Task 3 commit also includes a one-line header wording tweak in `017_phase8_wallet_billing.sql` keeping the frozen 001-016 note on one line for static contract matching; no SQL logic changed._

## Files Created/Modified

- `supabase/migrations/017_phase8_wallet_billing.sql` — Phase 8 wallet ledger columns/indexes and SECURITY DEFINER `wallet_summary`/`wallet_topup` RPCs (service-role-only).
- `supabase/tests/phase8_wallet_verification.sql` — Not a migration; single `begin; … rollback;` synthetic verification of columns/indexes, grants, summary states, validation, idempotency, negative balance, audit PII and no provider fields.
- `supabase/functions/_shared/wallet-rules.ts` — Pure validation, response shaping, error normalisation and role allowlist constants.
- `supabase/functions/_shared/wallet-handlers.ts` — Browser-facing summary/top-up HTTP handlers with auth, CORS, body cap, allowlists and safe errors.
- `supabase/functions/_shared/wallet-store-supabase.ts` — Injected-client adapter calling `wallet_summary` and `wallet_topup` RPCs once each, safe error mapping.
- `supabase/functions/wallet-summary/index.ts` — Thin Edge entry (JWT verification off, env reads `SUPABASE_URL`/`SUPABASE_SERVICE_ROLE_KEY`, OPTIONS-aware misconfigured guard).
- `supabase/functions/wallet-topup/index.ts` — Thin admin-only top-up Edge entry.
- `src/lib/format.mjs` — Pure en-IN currency, IST date/time, relative time, duration, request number, share and count helpers.
- `src/lib/credit.mjs` — Pure credit role/capability, form validation, body/idempotency/consequence/error, alert/days copy, IST grouping and view-model helpers.
- `src/app/credit/page.jsx` — Tracer `/credit` static client route with admin read/top-up flow, role states, states/accessibility classes and Realtime hook usage.
- `tests/phase8-wallet-edge.test.mjs` — 14 tests covering entries/handlers/rules/store/page static contracts and runtime pipelines.
- `tests/phase8-wallet-helpers.test.mjs` — 19 tests covering every format/credit helper boundary and static purity.
- `tests/phase8-wallet-migration.test.mjs` — 9 tests covering frozen migrations, migration 017 security/allowlists, verification rollback/synthetic shape and coverage.

## Decisions Made

- Top-up recording remains admin-only per WALLET-01; manager/viewer/agent never see or call the admin form/endpoint.
- `days_of_credit_left` is 0 at or below zero balance, one-decimal rounded with positive usage history, and null without usage history; summary and UI never invent rates or thresholds.
- Validation failures use pinned codes (`invalid_amount`, `invalid_reference`, `invalid_payload`, `forbidden_actor`) and UI maps them to safe copy without echoing raw codes or PII.
- Full Credit ledger/alert-settings/credit-guard UI expansion remains for Plan 08-08; navigation additions remain for the later shell/UI plan; no existing file was modified.

## Deviations from Plan

None functional. The only adjustment was the one-line `017_phase8_wallet_billing.sql` header wording move included in the Task 3 commit so static contract matching sees `frozen 001-016` on the header line; migration SQL logic is unchanged.

## Issues Encountered

- Hosted SQL apply, Edge deployment/invocation and browser role/keyboard walkthrough are intentionally not run here (no network/DB/Supabase commands allowed); they remain pending the Plan 08-10 blocking checkpoint.

## Test / Build Results

- `node --test tests/phase8-wallet-edge.test.mjs tests/phase8-wallet-helpers.test.mjs tests/phase8-wallet-migration.test.mjs` → 42 tests, 42 pass, 0 fail.
- `node --test tests/*.test.mjs` → 1191 tests, 1191 pass, 0 fail (existing Phase 1–7/8 tests remain green).
- `npm run build` → Next.js 16.5.3 static export compiled successfully; 16/16 static pages generated including `/credit`.

## Next Phase Readiness

- Plan 08-01 artifacts are ready for subsequent Phase 8 plans to build wallet ledger UI, jobs, reports and safety-net screens on top of migration 017 and the wallet Edge endpoints.
- ROADMAP.md and STATE.md were not updated by this executor (orchestrator owns tracking).
- Hosted verification/deployment remains pending Plan 08-10; no provider cost/margin columns or fields exist.

## Self-Check: PASSED

- Created files exist: all 13 files confirmed present via filesystem check.
- Commits exist: `bc14427`, `acedc6e`, `49659ae` confirmed in `git log` (3 commits over base `ea2d4b1`).

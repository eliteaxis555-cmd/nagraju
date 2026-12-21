---
phase: 08-safety-net-jobs-wallet-billing-reports-alerts
plan: 03
subsystem: database
tags: [postgres, supabase, migration, security-definer, ist, reports, edge-functions, node-test]
requires:
  - phase: 08-safety-net-jobs-wallet-billing-reports-alerts
    plan: 01
    provides: "migration 017 wallet billing and Phase 8 migration ordering"
  - phase: 08-safety-net-jobs-wallet-billing-reports-alerts
    plan: 02
    provides: "migration 018 job lattice and Edge handler conventions"
  - phase: 07-follow-ups-callbacks-transfers
    provides: "frozen migrations 001-016, settings grants and SECURITY DEFINER service_role convention"
provides:
  - "supabase/migrations/019_phase8_reports.sql: IST-aware aggregate report RPCs, quoted mismatch reason helper, capacity peak helper and nullable purchased concurrency limit"
  - "supabase/functions/_shared/report-rules.ts, report-handlers.ts, report-store-supabase.ts"
  - "supabase/functions/report-volume, report-intents, report-products, report-outcomes, report-unanswered, report-capacity entries"
  - "supabase/tests/phase8_reports_verification.sql and tests/phase8-reports-edge.test.mjs"
affects: [08-04, 08-05, 08-06, 08-07, 08-08, 08-09, 08-10]
actuals:
  tokens: 44531
  tasks: 3
  commits: 3
tech-stack:
  added: []
  patterns:
    - "IST calendar-day range validation with Asia/Kolkata half-open UTC boundaries and max 366 inclusive days"
    - "Service-role-only SECURITY DEFINER aggregate RPCs returning allowlisted JSON aggregates with no phone/transcript/variables/provider-cost fields"
    - "Handler-side role matrix: capacity admin/manager/viewer only (agent 403 zero store), outcomes agent cost key stripped, products viewer outside_estimates stripped"
    - "Strict {from, to} JSON body validation, 64 KiB cap, OPTIONS 204 CORS preflight before 405, safe error mapping"
    - "Pinned supabase-js 2.120.1 entries with exact SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY env reads and OPTIONS-aware constant misconfigured guard"
    - "Zero-dependency fake-auth/store/client tests and rollback-only DO-block verification SQL"
key-files:
  created:
    - supabase/migrations/019_phase8_reports.sql
    - supabase/functions/_shared/report-rules.ts
    - supabase/functions/_shared/report-handlers.ts
    - supabase/functions/_shared/report-store-supabase.ts
    - supabase/functions/report-volume/index.ts
    - supabase/functions/report-intents/index.ts
    - supabase/functions/report-products/index.ts
    - supabase/functions/report-outcomes/index.ts
    - supabase/functions/report-unanswered/index.ts
    - supabase/functions/report-capacity/index.ts
    - supabase/tests/phase8_reports_verification.sql
    - tests/phase8-reports-edge.test.mjs
  modified: []
key-decisions:
  - "Migration 019 is paste order 19 after 018_phase8_jobs_alerts.sql; frozen migrations 001-018, existing entries/tests, package.json, next.config.mjs and UI files are untouched."
  - "Range validation rejects p_from after p_to and spans over 366 inclusive IST days (p_to - p_from > 365) with invalid_range; IST days use Asia/Kolkata to UTC half-open boundaries."
  - "Quoted mismatch reason follows quote-check.ts semantics: eligible rows are needs_confirmation false, active not false, positive numeric price and nonblank price_unit; unconfirmed mention wins before amount mismatch."
  - "Capacity peak helper counts positive-length inbound intervals overlapping the window, evaluates window start plus in-window overlapping starts, and keeps the earliest instant on ties; limit null yields unconfigured statuses and null threshold."
  - "report_outcomes includes cost in SQL (inbound + outbound calls joined to kind='usage' wallet entries using abs amounts) and the handler strips the cost key entirely for agent."
  - "report_products returns outside_estimates from calls.variables site_place/requirements_text ordered newest first capped 50; the handler strips the list for viewer."
  - "purchased_concurrency_limit is added nullable with no new authenticated settings SELECT grant; report functions read it as definer."
patterns-established:
  - "Rolled-back synthetic verification SQL with all fixture writes inside DO blocks using dynamic EXECUTE"
  - "Shared pure report-rules module for body validation, role maps, error mapping and allowlisted role stripping"
  - "Zero-dependency handler tests using fake auth/store and Web Request/Response"
requirements-completed: [UI-12, PIPE-15, OPS-03]
coverage:
  - id: R1
    description: "Migration 019 report aggregation RPCs, quoted mismatch helper, capacity peak/70 percent logic and nullable purchased concurrency limit"
    requirement: UI-12
    verification:
      - kind: unit
        ref: "node --test tests/phase8-reports-edge.test.mjs"
        status: pass
    human_judgment: true
    rationale: "Static migration contracts and zero-dependency tests pass locally; hosted migration apply and phase8_reports_verification.sql PASS remain pending the Plan 08-10 checkpoint."
  - id: R2
    description: "Shared report rules/handlers/store and six role-checked report Edge entries"
    requirement: PIPE-15
    verification:
      - kind: unit
        ref: "node --test tests/phase8-reports-edge.test.mjs"
        status: pass
    human_judgment: true
    rationale: "Fake auth/store handler tests pass; deployed endpoint auth/role observations remain pending the Plan 08-10 checkpoint."
  - id: R3
    description: "Rolled-back verification SQL and zero-dependency report Edge tests including capacity threshold/8-week peaks and PII/secret scans"
    requirement: OPS-03
    verification:
      - kind: unit
        ref: "node --test tests/phase8-reports-edge.test.mjs"
        status: pass
      - kind: unit
        ref: "node --test tests/*.test.mjs"
        status: pass
    human_judgment: true
    rationale: "Hosted SQL verification PASS is not executed in this environment and stays pending the Plan 08-10 checkpoint."
metrics:
  duration: 25min
  completed: 2026-12-21
  status: complete
---

# Phase 8 Plan 03: Reports Backend Contract Summary

**Migration 019 IST-aware report aggregation RPCs, quoted mismatch reason/capacity helpers, shared rule-checked handlers/store and six report Edge entries**

## Performance

- **Duration:** ~25 min
- **Completed:** 2026-12-21
- **Tasks:** 3/3
- **Files created:** 12 (no existing migration, Edge entry, test, package/config or UI file modified)

## Accomplishments

- Added re-runnable `supabase/migrations/019_phase8_reports.sql` (paste order 19 after 018; frozen 001-018 unchanged) with nullable `settings.purchased_concurrency_limit int`, and eight service-role-only SECURITY DEFINER functions pinned to `search_path = ''`: `report_volume`, `report_intents`, `report_products`, `report_outcomes`, `report_unanswered`, `report_capacity`, `phase8_quoted_mismatch_reason(text)` and `phase8_capacity_peak(timestamptz, timestamptz)`.
- Implemented all six exact aggregate payloads: 24 zero-filled IST hours and 7 zero-filled IST weekdays with earliest-hour busiest tie/null on zero calls; canonical intent rows plus unspecified; brand top 50 and price/mismatch/estimate/outside-estimate/visit aggregates with quoted mismatch reasons; canonical outcome rows plus unspecified, per-IST-day outcome groups, AHT, sentiment, repeat callers excluding null-phone contacts, cost from inbound+outbound calls joined to usage ledger absolute amounts with zero-filled daily spend; grouped unanswered questions latest 50; and capacity peaks/70 percent threshold/8 ISO Monday-Sunday weeks with null-limit unconfigured behavior.
- Added shared `report-rules.ts` (strict exact `{from, to}` validation, 366-day inclusive limit, role maps, safe error mapping, allowlisted role stripping), `report-handlers.ts` (OPTIONS 204 CORS preflight, 405 Allow POST, auth/role check before body/store, 64 KiB cap, strict body validation, safe responses) and `report-store-supabase.ts` (injected client wrapping each `report_*` RPC once), plus six thin pinned `report-*` entries each reading exactly `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` with the OPTIONS-aware misconfigured guard.
- Enforced the role matrix handler-side: agent `report-capacity` returns 403 with zero store calls; agent `report-outcomes` response omits the `cost` key entirely; viewer `report-products` response omits `outside_estimates`; unknown/inactive profiles are denied before body/store; no tokens, bodies, phone numbers, transcripts, variables or raw DB text are echoed or logged.
- Added rolled-back synthetic `supabase/tests/phase8_reports_verification.sql` (single `begin`/`rollback`, all fixtures/assertions inside DO blocks with dynamic EXECUTE) covering security/grants, range errors, IST boundaries, every report definition and zero-row behavior, quoted mismatch reasons, AHT/repeat/cost, unanswered ordering/tie and capacity overlap/70 percent/8-week limits, plus zero-dependency `tests/phase8-reports-edge.test.mjs` (19 tests) and full suite/build verification.

## Task Commits

Each task was committed atomically on `main`:

1. **Task 1: Migration 019 — IST-aware report aggregate RPCs, quoted mismatch reason helper and capacity peaks** — `61d95db` (feat)
2. **Task 2: Shared report rules/handlers/store and six role-checked report Edge entries** — `ea190e0` (feat)
3. **Task 3: Rolled-back reports verification SQL and zero-dependency report edge tests** — `912354f` (test)

## Files Created

- `supabase/migrations/019_phase8_reports.sql` — Phase 8 reports schema column, report aggregation RPCs, quoted mismatch reason helper and capacity overlap peak helper.
- `supabase/functions/_shared/report-rules.ts` — pure date-range validation, role maps, error normalisation/mapping and allowlisted role stripping.
- `supabase/functions/_shared/report-handlers.ts` — `createReportHandler` fixed auth/body/store/response pipeline.
- `supabase/functions/_shared/report-store-supabase.ts` — injected-client RPC adapter for the six report functions.
- `supabase/functions/report-volume/index.ts`, `report-intents/index.ts`, `report-products/index.ts`, `report-outcomes/index.ts`, `report-unanswered/index.ts`, `report-capacity/index.ts` — thin pinned browser-facing report entries.
- `supabase/tests/phase8_reports_verification.sql` — NOT A MIGRATION rollback-only synthetic verification SQL.
- `tests/phase8-reports-edge.test.mjs` — 19 zero-dependency tests.

## Decisions Made

- Range validation treats both endpoints as inclusive: `p_to - p_from > 365` raises `invalid_range` (max 366 IST calendar days), matching the SQL and JS rules identically.
- `report_capacity` calls `phase8_capacity_peak` for the selected range, each IST date in range and each of the last 8 ISO Monday-Sunday weeks ending with the week containing `p_to`; unknown limit is never replaced with a default.
- `report_outcomes` returns `cost` in SQL for all roles and the Edge handler strips it for agent (defense in depth); `stripReportForRole` also returns `null` for agent capacity and for invalid report/data shapes.
- Cost uses `wallet_entries.kind = 'usage'` joined by `call_id` with `abs(amount)`, includes inbound and outbound calls in the IST range, and counts calls without a usage row as unbilled.
- Quoted mismatch helper mirrors `quote-check.ts`: eligible catalog rows only, case-insensitive trimmed brand/series substring mentions, unconfirmed/unitless mention takes precedence over amount mismatch, null when neither applies.

## Deviations from Plan

None functional. No existing migration, Edge entry/handler, test, `package.json`, `next.config.mjs`, CSS or UI file was modified; zero dependencies were added.

## Issues Encountered

- Hosted Postgres migration 019 apply, `phase8_reports_verification.sql` execution and deployed report endpoint observations are intentionally not claimed here; they remain for the Plan 08-10 blocking checkpoint.
- `supabase/tests/phase8_reports_verification.sql` was statically validated by tests but is not executed against Postgres in this environment (no local psql/Supabase CLI).

## Test / Build Results

- `node --test tests/phase8-reports-edge.test.mjs` → 19 tests, 19 pass, 0 fail.
- `node --test tests/phase8-reports-edge.test.mjs tests/phase8-jobs-framework.test.mjs tests/phase8-wallet-edge.test.mjs tests/phase8-wallet-migration.test.mjs` → 60 tests, 60 pass, 0 fail.
- `node --test tests/*.test.mjs` → 1228 tests, 1228 pass, 0 fail (all existing Phase 1-8 suites remain green).
- `npm run build` → succeeded (Next.js 16.5.3 static export, 16 static pages).

## Next Phase Readiness

- The six report Edge functions and migration 019 are ready for `/reports` UI wiring and deployment once the Plan 08-10 checkpoint applies migration 019 and observes hosted SQL/endpoint outcomes.
- ROADMAP.md and STATE.md were intentionally not updated by this executor (orchestrator owns tracking).

## Self-Check: PASSED

- Created files exist: all 12 files confirmed present via filesystem check.
- Commits exist: `61d95db`, `ea190e0`, `912354f` confirmed in `git log`.

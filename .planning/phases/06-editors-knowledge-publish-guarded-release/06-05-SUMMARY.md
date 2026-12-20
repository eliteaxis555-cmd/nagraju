---
phase: 06-editors-knowledge-publish-guarded-release
plan: 05
subsystem: api
tags: [typescript, deno, supabase, edge-functions, validation, cors, zero-dependency-tests]

# Dependency graph
requires:
  - phase: 05-dashboard-reads-today-calls-contacts-tickets
    provides: dashboard-auth.ts preflightResponse/authenticateDashboardRequest/readJsonBody/jsonResponse/methodNotAllowed, Supabase dashboard auth adapter and Phase 5 handler/test conventions
  - phase: 06-editors-knowledge-publish-guarded-release
    provides: Plan 06-01 migration 014 save_branch/save_business_hours/save_holidays/save_staff_member RPC contracts; Plan 06-02 editor-rules.ts validators/mapAdminStoreFailure and admin-store-supabase.ts RPC adapter
provides:
  - supabase/functions/_shared/org-handlers.ts — pure OrgStore port plus createBranchesUpdateHandler/createHoursUpdateHandler/createStaffUpdateHandler factories
  - supabase/functions/branches-update/index.ts — thin pinned Deno entry for POST /functions/v1/branches-update
  - supabase/functions/hours-update/index.ts — thin pinned Deno entry for POST /functions/v1/hours-update (hours + holidays action dispatch)
  - supabase/functions/staff-update/index.ts — thin pinned Deno entry for POST /functions/v1/staff-update
  - tests/phase6-org.test.mjs — 24 zero-dependency handler role/validation/store/error/leak tests plus static entry/purity assertions
affects: [06-10, 06-14]

# Actuals (#2632) — same estimateTokens scale (chars/4 over realized files)
actuals:
  tokens: 18872
  tasks: 2
  commits: 2

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Shared runPipeline resolves OPTIONS preflight with 204 CORS headers before non-POST 405, auth, body parsing and store calls"
    - "Exact top-level and nested key allowlists delegate validation/normalisation to editor-rules.ts; branch/staff null ids mean create and UUID ids mean update"
    - "Exactly one injected store call receives the verified profile.id actor and normalised values; success requires plain-object data with ok === true"
    - "Thin Deno entries pin npm:@supabase/supabase-js@2.120.1, read only SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY, guard with constant server_misconfigured and delegate to tested modules"

key-files:
  created:
    - supabase/functions/_shared/org-handlers.ts
    - supabase/functions/branches-update/index.ts
    - supabase/functions/hours-update/index.ts
    - supabase/functions/staff-update/index.ts
    - tests/phase6-org.test.mjs
  modified: []

key-decisions:
  - "All three handler factories share one pipeline beginning with `if (request && request.method === 'OPTIONS') return preflightResponse(['POST'])` before the non-POST 405 check so browser invokeDashboardFunction preflights get 204 CORS with zero auth/store calls"
  - "Branches body requires exact keys branch_id+branch; null branch_id validates as create (code+name required), UUID as update where any code key is rejected by validateBranchInput; same create/update split applies to staff_id+member"
  - "Hours body requires exact keys action+rows with action strictly 'hours' or 'holidays' (no trimming); hours rows use validateBusinessHoursInput, holiday rows use validateHolidaysInput, empty arrays clear"
  - "Success responses pass through only a plain-object store result whose data is a plain object with ok === true; failures map through mapAdminStoreFailure and malformed results/throws become fixed 500 invalid_response/internal_error without raw error or PII leakage"
  - "Each entry uses the constant server_misconfigured guard with CORS OPTIONS 204 and wires createSupabaseDashboardAuth(client) plus createSupabaseAdminStore(client) into its matching org-handlers factory; deploy with --no-verify-jwt is left to Plan 06-14"

patterns-established:
  - "Pure erasable TypeScript handler modules with injected auth/store ports, no Node/Deno/env/fetch/console/table/RPC access, proven by zero-dependency node:test suites"
  - "Thin Deno entries are checked by static tests for pinned import, exact env names, non-interpolated guard, CORS OPTIONS handling, no logging/secrets/inline logic and adapter wiring"

requirements-completed: [UI-08, UI-09, OPS-01, KNOW-01]

coverage:
  - id: D1
    description: "Branches, business-hours/holidays and staff role-checked HTTP handler factories with OPTIONS CORS preflight, strict validation, verified actor binding, allowlisted success responses and safe error mapping"
    requirement: "UI-08"
    verification:
      - kind: unit
        ref: "node --test tests/phase6-org.test.mjs (19 handler/purity tests pass, total 24/24)"
        status: pass
    human_judgment: false
  - id: D2
    description: "Three thin pinned Deno Edge entries for branches-update, hours-update and staff-update with constant misconfigured guard, CORS OPTIONS 204 and shared adapter wiring"
    requirement: "OPS-01"
    verification:
      - kind: unit
        ref: "node --test tests/phase6-org.test.mjs#20-24 static entry contracts pass"
        status: pass
    human_judgment: false
  - id: D3
    description: "Hosted Edge Function deployment and migration 014 RPC runtime behaviour"
    requirement: "KNOW-01"
    verification: []
    human_judgment: true
    rationale: "Local tests use fake auth/store and Request/Response only; deploying the three entries with --no-verify-jwt and hosted RPC checks are Plan 06-14 checkpoint steps (not run here)"

# Metrics
duration: ~13min
completed: 2026-12-20
status: complete
---

# Phase 6 Plan 05: Org backend — org-handlers plus thin Deno entries Summary

**Role-checked branches/hours-holidays/staff Edge handler factories with OPTIONS CORS preflight, strict shared validation and verified-actor store dispatch, plus three thin pinned Deno entries proven by 24 zero-dependency tests**

## Performance

- **Duration:** ~13 min
- **Started:** 2026-12-20T22:11:34Z
- **Completed:** 2026-12-20T22:24:27Z
- **Tasks:** 2/2
- **Files created:** 5
- **Tests:** 24 passing, 0 failing (`node --test tests/phase6-org.test.mjs`)

## Task Commits

Each task was committed atomically with exact paths only (`git add --` then `git commit --only`):

1. **Task 1: Org handler module — branches, hours/holidays and staff pipelines with tests** - `df55cf9` (feat)
2. **Task 2: Thin Deno entries for branches-update, hours-update and staff-update with static tests** - `0257de6` (feat)

**Plan metadata:** `docs(06-05): complete phase 6 org backend plan` (this SUMMARY)

## Files Created/Modified

- `supabase/functions/_shared/org-handlers.ts` — pure erasable TypeScript exporting `OrgStore`/`OrgStoreResult` and `createBranchesUpdateHandler`, `createHoursUpdateHandler`, `createStaffUpdateHandler`; shared pipeline handles OPTIONS 204 CORS preflight before non-POST 405, authenticates admin/manager via `authenticateDashboardRequest`, reads JSON via `readJsonBody`, enforces exact key allowlists and shared `editor-rules.ts` validators, calls injected store once with verified `profile.id`, maps errors with `mapAdminStoreFailure` and catches throws.
- `supabase/functions/branches-update/index.ts` — thin pinned Deno entry (`npm:@supabase/supabase-js@2.120.1`) reading only `SUPABASE_URL`/`SUPABASE_SERVICE_ROLE_KEY`, constant `server_misconfigured` guard with CORS OPTIONS 204, wiring `createSupabaseDashboardAuth` + `createSupabaseAdminStore` into `createBranchesUpdateHandler` (UI-08, KNOW-01).
- `supabase/functions/hours-update/index.ts` — same thin entry pattern for `createHoursUpdateHandler` dispatching `hours` to `saveBusinessHours` and `holidays` to `saveHolidays` (UI-09, OPS-01, KNOW-01).
- `supabase/functions/staff-update/index.ts` — same thin entry pattern for `createStaffUpdateHandler` wiring `saveStaffMember` (UI-09, OPS-01; no PII in comments or responses).
- `tests/phase6-org.test.mjs` — 24 `node:test` blocks with fake auth/store and Request/Response only: OPTIONS 204 CORS preflight with zero auth/store calls, 405/401/403 role matrix, malformed/oversize/unknown-key bodies, branches create/update/code-immutability boundaries, hours/holidays action validation and clear semantics, staff create/update/active toggle boundaries, one verified-actor store call with normalised values, store error mapping, invalid store response/throw safety, PII/token leak scans and static entry/handler purity assertions.

## Decisions Made

- `OPTIONS` resolves via `preflightResponse(['POST'])` before the non-POST 405 check, auth, body parsing and store access, matching Phase 5 `contacts-handlers.ts` and browser `invokeDashboardFunction` cross-origin headers; JSON responses keep `access-control-allow-origin: *` through shared `jsonResponse`/`methodNotAllowed`.
- `branch_id` and `staff_id` accept UUID or `null`; `null` sets validator `isCreate: true`, while updates pass `isCreate: false`, so branch code changes and create-only requirements are enforced by the shared `editor-rules.ts` validators without duplicate rules.
- Hours action is exact `'hours'` or `'holidays'` and rows must be arrays before dispatch; `validateBusinessHoursInput` (0..7 unique days, closed/time rules) and `validateHolidaysInput` (0..200 real unique dates) normalise rows, with empty arrays preserving clear-all semantics.
- Success only passes through plain-object store results whose `data` is a plain object with `ok === true`; failures use `mapAdminStoreFailure`, unknown/raw error text never echoed, and any throw becomes fixed 500 `internal_error`.
- Entries use the constant non-interpolated `server_misconfigured` guard with CORS headers and OPTIONS 204, read only the two Supabase env names, disable session persistence/auto-refresh, and contain no logging, fetch, direct table/RPC access, secret literals or inline parsing.

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered

- Parallel executors were committing on shared `main` during this plan; each task staged only its own exact paths with `git add -- ...` and committed via `git commit --only ...`. Own commits are `df55cf9` and `0257de6`; no other plans' files, migrations, or tracking docs were touched.

## User Setup Required

None for this local plan. Hosted deployment is deferred to Plan 06-14: deploy `branches-update`, `hours-update` and `staff-update` with `--no-verify-jwt`; required Edge secret names are only `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` (values already managed in the project runtime environment; never logged or echoed). No contract mismatches were observed: handler store method names match `admin-store-supabase.ts` and migration 014 RPC parameter/return shapes.

## Next Phase Readiness

- Plan 06-10 UI can invoke `branches-update` with `{branch_id, branch}`, `hours-update` with `{action:'hours'|'holidays', rows}`, and `staff-update` with `{staff_id, member}` through `invokeDashboardFunction`.
- Plan 06-14 runbook deploys the three Edge Functions (UNVALIDATABLE hosted step not performed here) and should verify routes/CORS/role behaviour against the hosted test project.

## Self-Check: PASSED

- Created files exist: `supabase/functions/_shared/org-handlers.ts`, `supabase/functions/branches-update/index.ts`, `supabase/functions/hours-update/index.ts`, `supabase/functions/staff-update/index.ts`, `tests/phase6-org.test.mjs`.
- Commits exist on branch: `df55cf9` (Task 1), `0257de6` (Task 2).
- Verification passed: `node --test tests/phase6-org.test.mjs` — 24 tests, 24 pass, 0 fail.

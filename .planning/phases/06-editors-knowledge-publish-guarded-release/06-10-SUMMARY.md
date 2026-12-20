---
phase: 06-editors-knowledge-publish-guarded-release
plan: 10
subsystem: ui
tags: [nextjs-static-export, harbour-ui, rls-reads, edge-functions, branches, business-hours, holidays, rota, ist, zero-dependency-tests]
requires:
  - phase: 06-editors-knowledge-publish-guarded-release
    provides: Plan 06-03 pure browser helpers (admin-capabilities, editors validators, hours/rota mirror) and Plan 06-05 org Edge handlers (branches-update, hours-update, staff-update)
  - phase: 05-dashboard-reads-today-calls-contacts-tickets
    provides: Frozen session context, edge-client, IST helpers, Phase 5 test style, static-export guardrails and Harbour design classes from globals.css/layout.jsx
provides:
  - Branches editor page at /branches with RLS reads, out-of-date banner, confirmation badges and admin/manager edit form via branches-update
  - Staff & hours page at /staff-hours with who-would-a-transfer-go-to-now panel plus business hours, holidays and rota editors via hours-update/staff-update
  - Zero-dependency static UI contract tests for both screens
affects: [06-14]
actuals:
  tokens: 20712
  tasks: 2
  commits: 3
  plan_head_before: 4ad091bad53dae8f5ebe64804dd1ed50816a1be1
  plan_head_after: 328b71693a301373beb149965b36a958e7dfdc4f
  note: "tokens = chars/4 over the three changed files (82,847 chars). commits is the measured ledger count before..plan_head_after (includes 1 concurrent parallel-executor commit 6f70fc8 on shared main); this plan owns 2 task commits: 95f0eb4 and 328b716, plus the docs summary commit."
tech-stack:
  added: []
  patterns:
    - "Phase 6 client pages are 'use client' static-export routes using existing Harbour classes/tokens and session-context without editing layout.jsx or globals.css"
    - "Reads use supabase-js under RLS with explicit allowlisted columns; every write invokes an Edge Function via invokeDashboardFunction with the exact org-handlers body shape"
    - "Admin/manager edit controls are conditionally omitted with canManage(role, capability); validators from editors.mjs run client-side before writes; server/RLS stay authoritative"
    - "Editor data reloads through RLS on load/retry and after successful writes; no realtime subscription for non-allowlisted editor tables"
    - "Client-side current-time reads for the who-now panel are captured in the load callback/effect (not inline during render) to satisfy the Next 16 client prerender guard"
key-files:
  created:
    - src/app/branches/page.jsx
    - src/app/staff-hours/page.jsx
    - tests/phase6-branches-hours-ui.test.mjs
  modified: []
key-decisions:
  - "Branches edit candidate uses only the plan-listed form fields (name, sells, phone_e164, address, landmark, hours, active, needs_confirmation, sort); code is displayed read-only and is_head_office is displayed but never mutated by the form, so branches-update sends {branch_id: branch.id, branch: check.value} without code"
  - "Branches settings versions drive outOfDateBanner identically to the catalog screen; the /publish link is rendered only when canManage(profile.role, 'publishKnowledge')"
  - "Business hours editor renders seven Sunday..Saturday rows; days absent from business_hours start with blank times and unchecked closed so no default hours are invented, and validation requires explicit times or Closed all day"
  - "Holidays dates are displayed/stored as YYYY-MM-DD text; staff deactivation uses the active checkbox only, with no hard delete control"
  - "The who-would-a-transfer-go-now panel calls whoIsOnRotaNow({businessHours, holidays, staffDirectory, settings:{transfer_enabled: settings?.transfer_enabled}}, nowMs) and renders all six reason texts; it is explicitly labelled a read-only preview (knowledge at publish; live only by hook-full start hook)"
  - "Staff-hours computes nowMs in the load callback (setNowMs(Date.now())) and only renders the panel once nowMs is set, avoiding inline Date.now() during render under Next 16"
  - "useLiveRefresh is not used on /branches or /staff-hours: 06-UI-SPEC says realtime is not required for Phase 6 editor data and Phase 5 LIVE_TABLES only allowlists calls/tickets/followups/wallet_entries; reloads happen via RLS on load, retry and after saves"
patterns-established:
  - "Static UI contract tests with zero dependencies assert RLS table/column selects, role-gated controls, exact invokeDashboardFunction payloads, validators, accessible states, IST formatting and hygiene/import allowlists"
  - "Shared-main parallel execution commits only exact plan paths with git commit --only and never touches layout/CSS/other plans' files"
requirements-completed: [UI-08, UI-09, OPS-01]
coverage:
  - id: D1
    description: "Branches editor (/branches): RLS reads of branches and settings versions, loading/empty/error/notice states, out-of-date banner with /publish link for admin/manager, branch cards with badges/details/hours text/IST timestamps, and admin/manager-only Edit form validated by validateBranchForm that invokes branches-update {branch_id, branch} without code mutation"
    requirement: UI-08
    verification:
      - kind: unit
        ref: "tests/phase6-branches-hours-ui.test.mjs#Branches page is a static client route reading allowlisted branches and settings versions under RLS"
        status: pass
      - kind: unit
        ref: "tests/phase6-branches-hours-ui.test.mjs#Branches page renders out-of-date banner, confirmation/active badges, branch details and IST timestamps"
        status: pass
      - kind: unit
        ref: "tests/phase6-branches-hours-ui.test.mjs#Branches edit form is admin/manager only, validates fields and sends branches-update without code mutation"
        status: pass
      - kind: unit
        ref: "tests/phase6-branches-hours-ui.test.mjs#Branches page stays write-free, safe-rendering and free of logging, storage, env and secrets"
        status: pass
    human_judgment: false
  - id: D2
    description: "Staff & hours (/staff-hours): RLS reads of business_hours, holidays, staff_directory and settings; who-would-a-transfer-go-to-now preview via whoIsOnRotaNow with business status, transfers enabled/off, target or honest reason, and publish/hook-full note; admin/manager-only seven-day business hours, holidays and rota editors validated by validateHoursForm/validateHolidaysForm/validateStaffForm and saved via hours-update/staff-update; loading/empty/error/notice states and IST formatting"
    requirement: UI-09
    verification:
      - kind: unit
        ref: "tests/phase6-branches-hours-ui.test.mjs#Staff & hours page is a static client route reading all four RLS tables with allowlisted columns"
        status: pass
      - kind: unit
        ref: "tests/phase6-branches-hours-ui.test.mjs#Staff & hours page renders the who-would-transfer-now panel with pure mirror, honest reasons and publish/hook-full note"
        status: pass
      - kind: unit
        ref: "tests/phase6-branches-hours-ui.test.mjs#Staff & hours page includes business hours, holidays and rota editors with validators and exact payloads"
        status: pass
      - kind: unit
        ref: "tests/phase6-branches-hours-ui.test.mjs#Staff & hours editing is admin/manager only and edit controls are omitted for agent/viewer"
        status: pass
      - kind: unit
        ref: "tests/phase6-branches-hours-ui.test.mjs#Staff & hours page stays write-free, safe-rendering and free of logging, storage, env, secrets and extra dependencies"
        status: pass
    human_judgment: false
duration: 7min
completed: 2026-12-20
status: complete
---

# Phase 6 Plan 10: Branches editor & Staff & hours screens Summary

**Static Next.js `/branches` and `/staff-hours` editor screens using Harbour UI, RLS reads, admin/manager-only validated forms written only through `branches-update`/`hours-update`/`staff-update`, a pure-mirror who-would-a-transfer-go-now preview with honest reasons, and 15 zero-dependency static/pure tests.**

## Performance

- **Duration:** ~7 min (17:21:56Z to 17:28:15Z)
- **Started:** 2026-12-20T17:21:56Z
- **Completed:** 2026-12-20T17:28:15Z
- **Tasks:** 2/2
- **Files modified:** 3 created (2 pages + 1 test file), 0 existing files modified

## Accomplishments

- Created `src/app/branches/page.jsx`: `'use client'` static route reading allowlisted `branches` columns and `settings(catalog_version, published_catalog_version)` under RLS; loading/empty/error/notice states; `outOfDateBanner` warning with `/publish` link for admin/manager; branch cards showing name, code, sells, phone, address, landmark, `branchHoursText` hours, head-office marker, sort, active/confirmed badges and `formatIst` updated timestamp; admin/manager-only Edit toggle and form validated by `validateBranchForm(candidate, { isCreate: false })` that calls `invokeDashboardFunction(client, 'branches-update', { branch_id: branch.id, branch: check.value })` once, disables while saving, maps safe errors and reloads via RLS.
- Created `src/app/staff-hours/page.jsx`: `'use client'` static route reading `business_hours`, `holidays`, `staff_directory` and `settings(transfer_enabled)` under RLS; `Who would a transfer go to now?` panel backed by `whoIsOnRotaNow`/`istPartsFromEpochMs`/`formatBusinessStatus`/`formatTimeRange` with explicit publish/hook-full note; admin/manager-only seven-day business-hours editor, holidays add/remove editor and rota add/edit editor validated by `validateHoursForm`/`validateHolidaysForm`/`validateStaffForm` and written only through exact `hours-update` `{action, rows}` and `staff-update` `{staff_id, member}` payloads; read-only lists for agent/viewer.
- Created `tests/phase6-branches-hours-ui.test.mjs` with 15 zero-dependency tests covering pure helpers, both pages' RLS columns, role gating, validators, exact Edge Function payloads, states/a11y, IST formatting, write-free/static-export/hygiene constraints and import allowlists.
- Preserved all checked Phase 5 UI tests: 106 passing, 0 failing.

## Task Commits

Each task was committed atomically with exact paths via `git commit --only`:

1. **Task 1: Branches editor page: RLS reads, badges, out-of-date banner and admin/manager edit form** - `95f0eb4` (feat)
2. **Task 2: Staff & hours page: who-would-transfer-now panel plus business hours, holidays and rota editors** - `328b716` (feat)

**Plan metadata:** `docs(06-10): complete phase 6 branches hours ui plan` (docs summary commit)

_Note: Task 1 committed the Branches page plus pure-helper/Branches tests (8 passing); Task 2 added the Staff & hours page and appended the Staff & hours tests (15 passing total)._

## Files Created/Modified

- `src/app/branches/page.jsx` - Branches editor screen with RLS reads, badges, out-of-date banner and admin/manager edit form via `branches-update`
- `src/app/staff-hours/page.jsx` - Business hours, holidays and rota editors plus `whoIsOnRotaNow` who-would-a-transfer-go-now preview panel
- `tests/phase6-branches-hours-ui.test.mjs` - Zero-dependency pure-helper and static UI contract tests for both screens (15 tests)

## Decisions Made

- Branch edit payload excludes `code` and `is_head_office`; code is read-only text and head-office stays unchanged via the RPC partial update behavior.
- Business-hours rows absent from the DB start blank with closed unchecked rather than inventing default times; validation prompts explicit times or `Closed all day`.
- Holidays use raw stored `YYYY-MM-DD` dates in both display and the `type="date"` editor; rota deactivation is the active checkbox only (no hard delete).
- The who-now panel is labelled as a read-only preview and states that hours enter the agent knowledge text at publish and live use is only by the start hook in `hook-full` mode.
- `useLiveRefresh` is deliberately not wired on these pages: 06-UI-SPEC says realtime is not required for Phase 6 editor data, and Phase 5 `LIVE_TABLES` only allowlists `calls`, `tickets`, `followups` and `wallet_entries`; data reloads via RLS on load, retry and after each save.
- The who-now `nowMs` timestamp is captured after load in the effect-driven callback (`setNowMs(Date.now())`) instead of inline during render, matching the Next 16 client-prerender clock guard (read guides under `node_modules/next/dist/docs/`: static-exports, use-client, blocking-prerender-current-time-client).

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Avoided inline `Date.now()` during render in `/staff-hours`**
- **Found during:** Task 2 (Staff & hours page)
- **Issue:** The plan wording says compute `now = Date.now()` at render, but the installed Next.js 16.5.3 client-component prerender guard (`blocking-prerender-current-time-client`) rejects inline current-time reads during render without Suspense.
- **Fix:** Capture `nowMs` with `setNowMs(Date.now())` inside the async load callback and render `WhoWouldTransferPanel` only once `nowMs` is set, passing `nowMs` to `whoIsOnRotaNow`/`istPartsFromEpochMs`/`formatIst`.
- **Files modified:** `src/app/staff-hours/page.jsx`
- **Verification:** Static assertions cover `setNowMs(Date.now())`, `whoIsOnRotaNow` and no inline render clock; Babel JSX parse succeeded.
- **Committed in:** `328b716` (Task 2 commit)

**2. [Plan interpretation] No `useLiveRefresh` Realtime subscription on editor pages**
- **Found during:** Tasks 1-2
- **Issue:** The orchestrator prompt mentioned Realtime via `useLiveRefresh`, but the plan and `06-UI-SPEC.md` state Realtime is not required for Phase 6 editor data and any `useLiveRefresh` use must stay within Phase 5 allowlisted tables (`calls`, `tickets`, `followups`, `wallet_entries`). `branches`, `business_hours`, `holidays` and `staff_directory` are not allowlisted in `src/lib/realtime.mjs`.
- **Fix:** Reload editor data through RLS on mount/retry and after successful writes; no subscription was added to non-allowlisted tables.
- **Files modified:** `src/app/branches/page.jsx`, `src/app/staff-hours/page.jsx`
- **Verification:** No direct Realtime/table-subscription code in either page; static tests assert load/retry/reload wiring and hygiene.
- **Committed in:** `95f0eb4`, `328b716`

---

**Total deviations:** 1 auto-fixed (Rule 3 blocking) + 1 plan interpretation note
**Impact on plan:** No scope creep; both preserve the UI-SPEC contracts and static-export guardrails.

## Issues Encountered

None blocking. The shared working tree had parallel executors committing on `main`; all commits used exact path staging and `git commit --only`, leaving other plans' files, `layout.jsx`, `globals.css`, `src/lib/**` and `supabase/**` untouched. Per executor instructions, no `npm install`, no `npm run build`, no hosted/Supabase/Sarvam/MCP/network calls and no credential/env-file reads were performed.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- `/branches` and `/staff-hours` are ready for Plan 06-14's blocking browser walkthrough across admin/manager/agent/viewer roles with fixture branch/hours/holiday/rota data.
- Payloads match `supabase/functions/_shared/org-handlers.ts` exact-key allowlists: `branches-update {branch_id, branch}`, `hours-update {action: 'hours'|'holidays', rows}`, `staff-update {staff_id, member}`; client validators from `src/lib/editors.mjs` mirror handler bounds, with server/RLS authoritative.
- Test runs: `node --test tests/phase6-branches-hours-ui.test.mjs` -> 15 passing / 0 failing; `node --test tests/phase5-scaffold.test.mjs tests/phase5-today.test.mjs tests/phase5-calls-ui.test.mjs tests/phase5-contacts-ui.test.mjs tests/phase5-tickets-ui.test.mjs` -> 106 passing / 0 failing.
- Build/browser checks were not run in this executor (prohibited); both pages parsed successfully with the local Babel JSX parser.

## Self-Check: PASSED

- All three created files exist: `src/app/branches/page.jsx`, `src/app/staff-hours/page.jsx`, `tests/phase6-branches-hours-ui.test.mjs`.
- Task commits `95f0eb4` and `328b716` are ancestors of HEAD; `node --test tests/phase6-branches-hours-ui.test.mjs` exits 0 with 15 tests passing.

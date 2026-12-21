---
phase: 08-safety-net-jobs-wallet-billing-reports-alerts
plan: 08
subsystem: ui
tags: [next-js, react, css, tokens, rls, wallet, credit, accessibility]
status: complete

requires:
  - phase: 07
    provides: "07-06 /followups Follow-ups additive nav; 07-07 closure in layout.jsx"
  - phase: 08-safety-net-jobs-wallet-billing-reports-alerts
    provides: "08-01 format/credit helpers and wallet Edge functions; 08-02 job lattice; 08-03 capacity helper; 08-05 wallet-guard job and migrations 017-021"

provides:
  - "Additive layout navigation for /reports Reports and /credit Credit with inline SVG icons and phase8.css import, preserving Phase 5/6/7 shell contracts"
  - "src/styles/phase8.css single PDF section 6 token/component stylesheet (colors, typography, spacing, radii, targets, focus, motion, Telugu, flat cards, responsive tables, charts)"
  - "Full /credit screen for admin/manager/viewer/agent/invalid roles (hero, honesty, charges by day/per-call, top-ups, adjustments/refunds, admin care level 3 Record a top-up, alert settings, credit guard, states, accessibility, Realtime)"
  - "Zero-dependency tests tests/phase8-credit-ui.test.mjs and tests/phase8-ui-helpers.test.mjs"

affects: [08-09, 08-10]

actuals:
  tokens: 36621
  tasks: 3
  commits: 3

tech-stack:
  added: []
  patterns:
    - "Phase 8 screens use only p8-* classes and --p8-* custom properties from src/styles/phase8.css; no raw hex or colours in JSX"
    - "Role modes derived before any query via creditViewMode/can* helpers; agent calls only wallet-summary with zero ledger/settings/job_runs queries"
    - "Allowlisted RLS reads with separate gated queries for usage/top-ups/adjustments, lazy call details on day expansion, profiles only for created_by, settings/job_runs only admin/manager"
    - "Care level 3 top-up dialog: consequence + new balance, 1500 ms hold with keyboard two-step, single invoke, in-memory idempotency key, no optimistic save or auto-retry"
    - "Realtime useLiveRefresh(client, ['wallet_entries'], load) rendered only for ledger roles (admin/manager/viewer)"

key-files:
  created:
    - src/styles/phase8.css
    - tests/phase8-credit-ui.test.mjs
    - tests/phase8-ui-helpers.test.mjs
    - .planning/phases/08-safety-net-jobs-wallet-billing-reports-alerts/08-08-SUMMARY.md
  modified:
    - src/app/layout.jsx
    - src/app/credit/page.jsx

key-decisions:
  - "Kept the single Phase 8 token layer in src/styles/phase8.css and imported it additively from layout.jsx without modifying globals.css"
  - "Lazy-loaded v_calls_masked details for expanded usage day call ids and loaded profiles only for referenced created_by ids"
  - "Used a conditional child component to call useLiveRefresh only for admin/manager/viewer while keeping source literal useLiveRefresh(client, ['wallet_entries'], load)"
  - "Represented credit guard status with inline SVG icon + text + tint chip; raw job id shown only to repo admin"

requirements-completed: [UI-11, WALLET-01, WALLET-03, WALLET-04]

coverage:
  - id: D1
    description: "Additive Reports/Credit nav links, inline icons and phase8.css import in layout.jsx preserving all earlier shell contracts"
    requirement: "UI-11"
    verification:
      - kind: unit
        ref: "tests/phase8-credit-ui.test.mjs#layout adds Reports and Credit after Agent with inline icons and imports phase8.css additively"
        status: pass
    human_judgment: false
  - id: D2
    description: "Single Phase 8 PDF token stylesheet with exact colours, typography, spacing, radii, targets, focus, motion, Telugu rules and responsive components"
    requirement: "UI-11"
    verification:
      - kind: unit
        ref: "tests/phase8-credit-ui.test.mjs#phase8.css declares exact PDF section 6 tokens and consumes them without raw hex elsewhere"
        status: pass
    human_judgment: false
  - id: D3
    description: "Complete /credit screen with role-gated views, allowlisted reads, charges by day/per-call, top-ups, admin care level 3 top-up dialog, alert settings and credit guard"
    requirement: "WALLET-01"
    verification:
      - kind: unit
        ref: "tests/phase8-credit-ui.test.mjs#credit page gates roles before queries, uses exact allowlists and exact invoke names"
        status: pass
      - kind: unit
        ref: "tests/phase8-credit-ui.test.mjs#credit page implements care level 3 top-up dialog, states, accessibility and Realtime gating"
        status: pass
    human_judgment: false
  - id: D4
    description: "Pure helper boundary tests for format.mjs and credit.mjs plus Credit UI static contract tests"
    requirement: "WALLET-04"
    verification:
      - kind: unit
        ref: "node --test tests/phase8-credit-ui.test.mjs tests/phase8-ui-helpers.test.mjs tests/phase8-wallet-helpers.test.mjs tests/phase5-scaffold.test.mjs tests/phase7-followups-ui.test.mjs"
        status: pass
    human_judgment: false
  - id: D5
    description: "Browser role walkthrough at 360/768/1280 px, keyboard/TalkBack, 200 percent zoom, offline and live Realtime behavior"
    verification: []
    human_judgment: true
    rationale: "Requires a signed-in browser session against the hosted Supabase project and the Plan 08-10 checkpoint"
---

# Phase 8 Plan 08: Credit Screen, Token Layer and Additive Nav Summary

**PDF-token /credit screen with role-gated balances, charges by day/per-call, top-ups, admin hold-to-confirm top-up dialog, alert settings/credit guard, additive Reports/Credit navigation and zero-dependency UI/helper tests**

## Performance

- **Duration:** ~20 min
- **Started:** 2026-12-21T16:40:00Z (approx.)
- **Completed:** 2026-12-21T16:59:00Z (approx.)
- **Tasks:** 3
- **Files modified:** 5 (2 modified, 3 created) + this summary

## Accomplishments
- Added `/reports` `Reports` and `/credit` `Credit` to base `NAV_ITEMS` after `/agent`, added inline 24×24 outline SVG icons (`reports:`, `credit:`) and imported `../styles/phase8.css` additively while preserving all Phase 5/6/7 shell behavior, nav labels, manager links, mobile nav, role badge, IST label, sign-out and session gate.
- Created `src/styles/phase8.css` as the single PDF section 6 token/component layer: exact colour tokens, typography scale, spacing, radii 6/8, targets 44/24, 2 px focus ring, 150–200 ms state motion with reduced-motion off, Telugu `:lang(te)` rules, flat 1 px-border cards, phone card table conversion and bar/line chart primitives (no gradients/pie/donut/external assets).
- Rewrote `src/app/credit/page.jsx` to the full UI-SPEC role matrix: admin full + primary `Record a top-up` care level 3 dialog; manager full read + alert settings/credit guard note; viewer full read-only overview without settings/job_runs/top-up; agent balance-only with only `wallet-summary`; invalid role no-permission with zero queries.
- Implemented allowlisted RLS reads (wallet_entries, lazy v_calls_masked, profiles for created_by, admin/manager-only settings and wallet-guard job_runs), charges by day ↔ per-call toggle, top-ups/adjustments, honesty copy #1/#2/#3/#4/#5, loading/empty/error/offline/no-permission/stale/partial/toast states, keyboard/focus-trap dialog, Realtime `wallet_entries` for ledger roles and manual refresh for agent.
- Added zero-dependency static and helper tests; full suite 1291 tests pass and `npm run build` static export succeeds.

## Task Commits

Each task was committed atomically:

1. **Task 1: Additive navigation, inline icons and single PDF token stylesheet** - `b11f31c` (feat)
2. **Task 2: Complete /credit page per UI-SPEC** - `921aaf3` (feat)
3. **Task 3: Static Credit UI and pure helper tests** - `e19592d` (test)

## Files Created/Modified
- `src/app/layout.jsx` - Additive Reports/Credit nav entries and inline icons plus phase8.css import
- `src/styles/phase8.css` - Single Phase 8 token/component stylesheet
- `src/app/credit/page.jsx` - Complete Credit screen (roles, reads, dialog, copy, states, accessibility, Realtime)
- `tests/phase8-credit-ui.test.mjs` - Static layout/token/role/copy/dialog/accessibility/Realtime assertions
- `tests/phase8-ui-helpers.test.mjs` - Pure format.mjs and credit.mjs boundary tests plus purity scan
- `.planning/phases/08-safety-net-jobs-wallet-billing-reports-alerts/08-08-SUMMARY.md` - This summary

## Decisions Made
- Kept the PDF visual layer isolated in `src/styles/phase8.css` and imported it additively from `layout.jsx`; `src/app/globals.css`, `next.config.mjs` and `package.json` were not modified.
- Loaded usage rows for the latest 30 IST days with `fetchAllRows`, top-ups latest 50 and adjustments/refunds latest 20 with direct capped queries; call details load on day expansion from `v_calls_masked`; profiles load only for `created_by` ids.
- Enabled Realtime only for admin/manager/viewer through a conditional `LedgerLiveRefresh` child component calling `useLiveRefresh(client, ['wallet_entries'], load)`; agent has no subscription.
- Showed the raw `wallet-guard` job id only to repo `admin`; managers see only plain labels and the status chip.

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered
- None. Parallel Plan 08-06 changes were left untouched; only this plan's five owned files were committed.

## Verification
- `node --test tests/phase8-credit-ui.test.mjs tests/phase8-ui-helpers.test.mjs tests/phase8-wallet-helpers.test.mjs tests/phase5-scaffold.test.mjs tests/phase7-followups-ui.test.mjs` — 96 pass, 0 fail.
- `node --test tests/*.test.mjs` — 1291 pass, 0 fail.
- `npm run build` — static export build succeeded (`/credit` prerendered; 16 routes).
- Hosted migration apply/deployment and browser role/accessibility/Realtime checks remain pending for the Plan 08-10 checkpoint.

## Self-Check: PASSED

- `src/app/credit/page.jsx` exists and matches committed hash
- `src/app/layout.jsx` exists and matches committed hash
- `src/styles/phase8.css` exists and matches committed hash
- `tests/phase8-credit-ui.test.mjs` exists and matches committed hash
- `tests/phase8-ui-helpers.test.mjs` exists and matches committed hash
- Task commits `b11f31c`, `921aaf3`, `e19592d` exist on `main`

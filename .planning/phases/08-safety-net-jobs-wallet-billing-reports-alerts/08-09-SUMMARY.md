---
phase: 08-safety-net-jobs-wallet-billing-reports-alerts
plan: 09
subsystem: ui
tags: [nextjs, reports, safety-net, csv, accessibility, static-export]
status: complete

requires:
  - phase: 08-safety-net-jobs-wallet-billing-reports-alerts
    provides: "08-02..08-08 report/capacity/archive backup backends, Phase 8 token stylesheet and Credit page patterns"
provides:
  - "Dependency-free src/lib/reports.mjs with role access, IST ranges, nine exact report card definitions, outcome/capacity/humanise helpers, formula-guarded CSV export, fallback upload and backup body helpers"
  - "Dependency-free src/lib/safety-net.mjs with 13 job definitions, honest gate/health statuses, staleness thresholds, provider-configured handling, safe detail allowlist and summary helpers"
  - "Complete /reports static client screen: nine PDF section 12 cards, supplementary quoted-price/AHT/sentiment/repeat cards, IST date chips/Custom Apply, per-card independent states/toggles/client CSV, role zero-query restrictions and admin/manager Safety net & exports zone"
  - "Expanded phase8-ui-helpers.test.mjs and zero-dependency tests/phase8-reports-ui.test.mjs"
affects: [08-10]

actuals:
  tokens: 95289
  tasks: 3
  commits: 3
  plan_head_before: "f5407b9"
  plan_head_after: "2ee9cf0"

tech-stack:
  added: []
  patterns:
    - "Dependency-free pure ESM helpers with injected environment for Blob/URL/document export and deterministic now"
    - "Client-side CSV with RFC 4180 escaping and formula-injection guard prefixing = + - @ after trim"
    - "Per-card independent loading/error/data states with literal role-gated Edge invokes and allowlisted reads"
    - "Honest job health from allowlisted detail keys with provider_configured false -> Not configured and stricter daily-digest staleness"
    - "Native dialog focus trap/Escape/focus-return and 6 s polite toasts; plain CSS/SVG bars and lines only"

key-files:
  created:
    - src/lib/reports.mjs
    - src/lib/safety-net.mjs
    - tests/phase8-reports-ui.test.mjs
  modified:
    - src/app/reports/page.jsx
    - src/styles/phase8.css
    - tests/phase8-ui-helpers.test.mjs

key-decisions:
  - "reports.mjs and safety-net.mjs have zero imports so they stay dependency-free; exportCsv accepts an injected Blob/URL/document env and revokes its object URL"
  - "OUTCOME_GROUP_MAP maps the nine call_outcome enum values plus unspecified to schema group keys, with OUTCOME_GROUP_LABELS for display; abandoned/spam map to cut_off"
  - "capacityStatus rounds the 70% threshold to 2 decimals (4 -> 2.8; 10 -> 7), treats peak >= limit as at_limit and peak >= threshold as near"
  - "CSV formula guard prefixes a single quote when the trimmed cell begins with = + - or @ (including negative numbers), then applies RFC 4180 quoting"
  - "summariseJobHealth marks zero rows as No run recorded / Waiting for work / Off (never OK), treats provider_configured false on reconcile/lost-call-check as Not configured before staleness and excludes it from allAlwaysOnOk, and applies the stricter daily-digest stale cutoff after today's scheduled IST time + 2 h"
  - "Audio archive on-demand uses status Off with gate label Idle — on demand (nothing archived); audio cap defaults to 600 MB per schema when settings omit it"
  - "Reports page gates every read/invoke through reportAccessFor; agent never fetches report-capacity or wallet-summary and never renders cards 8/9; viewer never renders/queries the safety-net zone; cost consumption is gated by access.cost"
  - "Duplicate report payloads share independent card states with per-card Retry; card 8 combines outcomes cost and wallet-summary forecast and card 9 hides chart/limit tables when limit.purchased is null while keeping static scenarios"
  - "Care level 2 upload/backup dialogs trap Tab, close on Escape/onCancel and return focus; manual backup shows an honest >10 s progress note; all toasts use 6000 ms"
  - "No layout.jsx, globals.css, package.json, next.config.mjs, Phase 5/6/7 tests, migrations or prototype files were modified; the pre-existing layout assertion failure from merged design branch f5407b9 was left untouched per scope"

requirements-completed: [UI-12, PIPE-14, PIPE-15, OPS-03, PRIV-03, PRIV-06, TICKET-04]

coverage:
  - id: D1
    description: "Pure reports.mjs and safety-net.mjs helpers: role matrix, IST ranges/leap/year/custom validation, exact nine cards, outcome mapping, capacity 70% status, CSV escaping/formula guard/revoke, upload/backup builders, 13 job gates/health/staleness/allowlist/summaries"
    requirement: "UI-12"
    verification:
      - kind: unit
        ref: "node --test tests/phase8-ui-helpers.test.mjs (40/40 pass)"
        status: pass
    human_judgment: false
  - id: D2
    description: "Static /reports UI contract: header/skip/footer timezone once, date chips/Custom Apply, nine exact cards in order with Chart/Table and Export, supplementary cards, role zero-query gates, safety-net zone care level 2 dialogs and honesty copy"
    requirement: "UI-12"
    verification:
      - kind: unit
        ref: "node --test tests/phase8-reports-ui.test.mjs (11/11 pass)"
        status: pass
    human_judgment: false
  - id: D3
    description: "No new dependencies; allowlisted job_runs/settings reads, exact Edge invokes/bodies, no direct writes/RPC, no Realtime on Reports; Phase 6/7 suites green alongside new tests"
    requirement: "TICKET-04"
    verification:
      - kind: unit
        ref: "node --test tests/phase8-reports-ui.test.mjs tests/phase8-ui-helpers.test.mjs tests/phase8-credit-ui.test.mjs tests/phase7-followups-ui.test.mjs tests/phase6-settings-ui.test.mjs (96/97 pass; only pre-existing layout test fails)"
        status: pass
      - kind: unit
        ref: "node --test tests/*.test.mjs (1377/1378 pass; same single pre-existing layout test fails)"
        status: pass
    human_judgment: false
  - id: D4
    description: "Browser role walkthrough at 360/768/1280 px, keyboard/TalkBack, 200% zoom, offline toggle and live hosted report/safety-net/upload/backup observations"
    requirement: "UI-12"
    verification: []
    human_judgment: true
    rationale: "Requires a real browser session and hosted Supabase/Edge configuration; scheduled for the Plan 08-10 checkpoint per the plan. Static build succeeds with placeholder NEXT_PUBLIC env values; no hosted calls were made."
---

# Phase 08 Plan 09: Reports and Safety-net Screen Summary

**Pure reports/safety-net helpers plus the complete static `/reports` screen with nine PDF section 12 cards, supplementary quoted-price/AHT/sentiment/repeat detail, IST date chips, client CSV export, and the admin/manager-only Safety net & exports zone**

## Performance

- **Duration:** ~55 min
- **Tasks:** 3
- **Files changed:** 6 (3 created, 3 modified; page placeholder replaced)
- **Commits:** 3 task commits

## Accomplishments

- Created dependency-free `src/lib/reports.mjs` exporting role access (`REPORT_ACCESS`, `reportAccessFor`, `canViewReportSection`, `canExportReport`, `canEditPriceList`), IST calendar-day ranges (`REPORT_RANGE_PRESETS`, `DEFAULT_REPORT_RANGE`, `resolveReportRange`, `validateReportDateRange`), exact `buildReportRequestBodies`, nine `REPORT_CHART_CARDS` and four `REPORT_SUPPLEMENTARY_CARDS`, exhaustive outcome grouping/labels/humanisation, `capacityStatus` (70% threshold; 10/4/null), `formatAht`, RFC 4180 `csvCell`/`buildCsv`, revoking `exportCsv` with injected env, lost-call file validation/body/copy, manual export body and safe error mapping.
- Created dependency-free `src/lib/safety-net.mjs` exporting all 13 `JOB_DEFINITIONS` with plain labels/schedules/gates/thresholds/detail keys, role visibility helpers, `jobGateState` (SLA, digest incl. alert_email, audio modes/cap), `summariseJobHealth` with honest zero-row/gate/conditional/stale/invalid-provider handling and notices, `safeJobDetailSummary` allowlist with `provider_configured` boolean, `archiveSummary`/`maintenanceSummary`/`exportSummary`, `jobLabel` and admin-only raw-id visibility.
- Replaced the design-branch `/reports` placeholder with the complete static client screen per `08-UI-SPEC`: exact nine question cards in order with ids, Chart/Table or card-specific toggles, per-card Export using pure client CSV, loading/empty/error/partial states and per-card Retry; date chips `Today`/`7 days`/`30 days`/`Custom` with Apply validation; supplementary Quoted prices/mismatch review list, AHT, Sentiment and Repeat callers cards; role modes enforced before all queries/invokes (agent cards 1–7 only, viewer full cards without safety net, invalid no-permission zero calls); admin/manager-only Safety net & exports zone with 13-job status, lost-call fallback upload, audio archive, retention/storage and weekly/manual backup cards, care level 2 dialogs with focus trap/Escape/return, 6 s toasts and mapped safe errors.
- Added reports-specific token-only additions to `src/styles/phase8.css` (no raw hex, gradients or external assets) and expanded `tests/phase8-ui-helpers.test.mjs` with exhaustive helper boundaries; added zero-dependency `tests/phase8-reports-ui.test.mjs` asserting every UI/role/query/copy/chart/accessibility/hygiene requirement.
- Verification: `node --test tests/phase8-ui-helpers.test.mjs` → 40/40 pass; `node --test tests/phase8-reports-ui.test.mjs` → 11/11 pass; targeted five-suite command → 97 tests, 96 pass, 1 fail (pre-existing layout assertion below); full suite `node --test tests/*.test.mjs` → 1378 tests, 1377 pass, 1 fail (same pre-existing failure). `npm run build` succeeds with placeholder `NEXT_PUBLIC_SUPABASE_URL`/`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` values and exports all 24 routes including `/reports`.

## Task Commits

1. **Task 1: Pure reports and safety-net helper modules** - `3b42262` (feat)
2. **Task 2: Complete /reports page and reports-specific CSS** - `671c106` (feat)
3. **Task 3: Static Reports UI tests** - `2ee9cf0` (test)

## Files Created

- `src/lib/reports.mjs`
- `src/lib/safety-net.mjs`
- `tests/phase8-reports-ui.test.mjs`

## Files Modified

- `src/app/reports/page.jsx` (replaced design placeholder with complete Phase 8 Reports screen)
- `src/styles/phase8.css` (reports-specific additive classes only; tokens unchanged)
- `tests/phase8-ui-helpers.test.mjs` (kept prior format/credit tests; added exhaustive reports/safety-net tests)

## Decisions Made

- Pure helper modules use zero imports; `exportCsv` uses an injectable `Blob`/`URL`/`document` environment (falling back to globals) and always revokes the object URL.
- Outcome groups map to schema keys (`handled_by_ai`, `request`, `handed_over`, `cut_off`) with `OUTCOME_GROUP_LABELS` for display; unknown/blank outcomes map to handled by AI.
- The CSV formula guard prefixes a single quote when the trimmed cell begins with `=`, `+`, `-` or `@` before RFC 4180 quoting; negative numeric cells are guarded.
- `summariseJobHealth` sorts valid rows by `started_at` desc, never returns OK for zero rows, treats gate-off as `Off`, conditional no-run as `Waiting for work`, and `provider_configured:false` on reconcile/lost-call-check as `Not configured` (excluded from `allAlwaysOnOk`). Daily summary staleness uses the 26 h threshold and the stricter 2 h allowance after today's IST scheduled time.
- Audio archive on-demand is `Off` with gate label `Idle — on demand (nothing archived)`; flagged/all with no run is `Waiting for work`; missing audio cap falls back to the schema default 600 MB.
- Reports gates all reads/invokes through `reportAccessFor`; agent never calls `report-capacity` or `wallet-summary`, card 8/9 are not rendered and cost fields are not consumed; viewer never sees or queries the safety-net zone; outside-Vizag detail list is hidden for viewer; `Add to the price list` is admin/manager only; raw job ids render only for repo admin.
- Care level 2 dialogs use native `<dialog>` with focus trapping, Escape/onCancel close and opener focus return; manual backup shows the honest >10 s progress note; success toasts use 6000 ms.

## Deviations from Plan

None of substance. A small UI scope refinement: the mismatch reason labels are also embedded in the page for static screen parity while the pure helper remains the canonical mapper, and the page footer uses `p8-card`/`p8-inline-list` report-specific styles added to `phase8.css` only. The layout/globals/package/config files were intentionally not changed.

## Issues Encountered

- **Pre-existing layout test failure:** before this plan, `tests/phase8-credit-ui.test.mjs` already had 1 failing assertion (`layout adds Reports and Credit after Agent ...` expecting `MOBILE_NAV_HREFS = ['/', '/calls', '/contacts', '/tickets']`) because merged design branch `f5407b9` changed `layout.jsx` (`MOBILE_NAV_HREFS` now includes `/followups` and `/credit` display label is `Billing`). Baseline full suite was 1344 tests / 1343 pass / 1 fail. This plan did not touch `layout.jsx` or the Phase 8-08 test per scope, so the same single failure remains: targeted 96/97 pass and full suite 1377/1378 pass. All new tests pass (helper 40/40, reports UI 11/11).
- **Build:** `npm run build` succeeds when `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` are supplied as harmless placeholders (`https://example.supabase.co` / placeholder key). Next reported an existing `.env.local` environment file; its values were not read or printed by this plan. Build produced all routes including `/reports` as static output.
- **Untestable locally / pending Plan 08-10:** real browser role walkthrough at 360/768/1280 px, keyboard/TalkBack, 200% zoom, offline toggle, live hosted `report-*`/`lost-call-import`/`backup-export` calls, real CSV upload/download, Resend/Storage/manual backup observation and external monitor setup remain pending at the Plan 08-10 checkpoint as recorded in the plan.

## User Setup Required

None for this plan. Hosted Supabase/Edge deployment and browser verification remain at Plan 08-10.

## Next Phase Readiness

- Reports and safety-net helpers, complete `/reports` screen, additive CSS and zero-dependency tests are committed and green in their own files.
- Plan 08-10 can run the pending browser walkthrough and hosted report/safety-net observations; the pre-existing layout test failure from merged design branch `f5407b9` should be resolved separately when the shell/design baseline is reconciled (it is outside this plan's allowed file scope).

## Self-Check: PASSED

- All created/modified plan files exist on disk: `src/lib/reports.mjs`, `src/lib/safety-net.mjs`, `src/app/reports/page.jsx`, `src/styles/phase8.css`, `tests/phase8-ui-helpers.test.mjs`, `tests/phase8-reports-ui.test.mjs`.
- Commits `3b42262`, `671c106`, `2ee9cf0` exist on `main` and contain the planned changes; helper tests pass 40/40 and reports UI tests pass 11/11; full suite passes 1377/1378 with only the pre-existing merged-layout assertion failing; static build succeeds.

---
*Phase: 08-safety-net-jobs-wallet-billing-reports-alerts*
*Completed: 2026-12-22*

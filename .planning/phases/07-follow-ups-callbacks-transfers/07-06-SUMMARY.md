---
phase: 07-follow-ups-callbacks-transfers
plan: 06
subsystem: ui
tags: [nextjs, react, static-export, followups, callbacks, transfers, testing]
requires:
  - phase: 06-editors-knowledge-publish-guarded-release
    provides: "Phase 6 layout nav links (/catalog, /branches, /staff-hours, /agent, manager-only /publish and /settings) and /settings route preserved additively"
  - phase: 07-follow-ups-callbacks-transfers
    provides: "Plan 07-04 followups-update/followups-call/transfer-settings-update Edge handlers and Plan 07-05 dispatch-due/transfer-sync behavior consumed via invokeDashboardFunction"
provides:
  - "src/lib/followups.mjs: dependency-free pure browser helpers for follow-up labels, role capabilities, callback gate/mode labels, IST set-time conversion, snooze/close/transfer validators, request body builders, safe error map, view-model builder and isOverdue"
  - "src/components/FollowupActions.jsx: shared role-gated client action controls (Call now, Snooze, Set time, Reassign, Close, callback+dialing Record callback result) with lazy allowlisted settings/profiles reads, staff-driven result copy and manual-default notice"
  - "src/app/page.jsx: additive Today integration rendering FollowupActions on follow-up items with onChanged={load} while preserving every Phase 5 read/select/order/loading/Realtime/hygiene contract"
  - "src/app/followups/page.jsx: /followups work screen with masked-view reads, honest gate notices, filters, KPI cards, list fields/links, shared actions, Realtime refresh and admin/manager gated-view transfer panel"
  - "src/app/layout.jsx: additive Follow-ups nav item/icon preserving all Phase 5/6 links, role gating and shell behavior"
  - "tests/phase7-ui-helpers.test.mjs and tests/phase7-followups-ui.test.mjs: zero-dependency helper and static UI/layout contract tests"
affects: [07-07]

# Actuals (#2632) — chars/4 over the seven realized files; same scale as plan estimate 76000.
actuals:
  tokens: 46187
  tasks: 3
  commits: 3
plan_head_before: d9b934966f0cf2c4c60962a883923eb934fd0f8a
plan_head_after: 6a641124970738d01d41f505adf4c13ec6fb9927

tech-stack:
  added: []
  patterns:
    - "Dependency-free pure ESM browser helper module for follow-up validators/body builders/view-model/error mapping testable with zero installed packages"
    - "Shared role-gated client FollowupActions component reused by Today and /followups; core five actions never gated on projected follow-up kind/status, Record result only on callback+dialing with outcome only when connected"
    - "Masked-view-only RLS reads with allowlisted columns; admin/manager-only owner-gated v_transfer_settings_admin read in a role-conditional query while base settings selects exclude restricted transfer columns"
    - "Static-export-compatible client screen using Harbour tokens/classes, useLiveRefresh(['followups']) plus manual Refresh, and inline role=alert/role=status feedback"

key-files:
  created:
    - src/lib/followups.mjs
    - src/components/FollowupActions.jsx
    - src/app/followups/page.jsx
    - tests/phase7-ui-helpers.test.mjs
    - tests/phase7-followups-ui.test.mjs
  modified:
    - src/app/page.jsx
    - src/app/layout.jsx

key-decisions:
  - "callbackGateStatus mirrors callbackAutoGateOpen bounds (attempts 1..10, gap 1..1440, horizon 1..60) and reports missing/invalid gate field names including callback_auto_enabled when automatic callbacks are off; effectiveModeLabel never shows Auto while the gate is closed."
  - "The five core FollowupActions controls depend only on canActOnFollowups(profile.role) and a valid UUID id so Today's Phase 5 projected item shape (kind:'followup', missed source:'missed_call', no status) works unchanged; Record result is shown only when followup.kind==='callback' && followup.status==='dialing'."
  - "Record callback result uses Connected/Not connected selection buttons followed by a Record result submission; outcome is only rendered/added to the body when connected is true and never sent for not connected."
  - "FollowupActions lazily reads only the seven allowlisted callback gate settings columns and active profile id/full_name/role/active when props are absent; /followups preloads settings and profiles and only admin/manager queries v_transfer_settings_admin."
  - "Transfer panel validates the full form with validateTransferSettingsForm against current gated-view values, wraps the patch via buildTransferSettingsBody and invokes transfer-settings-update exactly once from the page; callbacks rules remain a /settings link only."
  - "buildFollowupsViewModel stores counts over the filtered rows; open callbacks/messages/missed counts are open-only, overdue counts overdue open rows, no_time counts open rows without due time, auto_effective counts rows whose effective label is Auto."

patterns-established:
  - "Zero-dependency UI static tests assert exact masked-view allowlists, base-settings column exclusions, role-conditional gated-view reads, Harbour class reuse, copy honesty, exact Edge names/builders and forbidden-token hygiene."
  - "Today additive action wiring preserves all Phase 5 static contracts (v_followups_masked lightweight select, settings select string, loadedRef loading logic, useLiveRefresh four tables, no phone/contacts/sort tokens)."

requirements-completed: [UI-06, FOLLOW-02, FOLLOW-04, FOLLOW-05, FOLLOW-06]

coverage:
  - id: D1
    description: "Pure follow-up browser helpers, validators, body builders, safe error mapping and view-model with zero-dependency contract tests"
    requirement: UI-06
    verification:
      - kind: unit
        ref: "node --test tests/phase7-ui-helpers.test.mjs"
        status: pass
    human_judgment: false
  - id: D2
    description: "Shared FollowupActions component, additive Today follow-up action integration and additive Follow-ups nav in layout.jsx with static assertions"
    requirement: FOLLOW-05
    verification:
      - kind: unit
        ref: "node --test tests/phase7-followups-ui.test.mjs (plus phase5-scaffold, phase6-catalog-ui, phase6-settings-ui)"
        status: pass
    human_judgment: true
    rationale: "Static tests prove role gating, exact bodies, Phase 5/6 preservation and hygiene; rendered Today/Follow-ups action behavior and navigation visibility per role are verified at the Plan 07-07 browser checkpoint."
  - id: D3
    description: "/followups screen with masked-view reads, honest gate notices, filters/KPIs/list fields/links, shared actions and Realtime refresh"
    requirement: FOLLOW-04
    verification:
      - kind: unit
        ref: "node --test tests/phase7-followups-ui.test.mjs"
        status: pass
      - kind: unit
        ref: "npm run build (static route /followups generated)"
        status: pass
    human_judgment: true
    rationale: "Static and build checks prove route/code contracts; browser rendering, responsive layout, viewer masking walkthrough and hosted behavior remain scheduled at the Plan 07-07 blocking checkpoint."
  - id: D4
    description: "Admin/manager transfer gate panel using owner-gated v_transfer_settings_admin, strict validation and transfer-settings-update invoke"
    requirement: FOLLOW-02
    verification:
      - kind: unit
        ref: "node --test tests/phase7-followups-ui.test.mjs"
        status: pass
    human_judgment: true
    rationale: "Static tests prove role gating, gated-view-only restricted field reads, validation and exact invoke; real provider transfer results/hosted RPC behavior are verified at Plan 07-07 and never fabricated."
  - id: D5
    description: "Full zero-dependency regression suite remains green with unchanged package.json pins"
    requirement: FOLLOW-06
    verification:
      - kind: unit
        ref: "node --test tests/*.test.mjs (1134 tests)"
        status: pass
    human_judgment: false

metrics:
  duration: 28min
  completed: 2026-12-21
  status: complete
---

# Phase 07 Plan 06: Follow-ups Screen, Shared FollowupActions, Today Actions & Nav Summary

**Dependency-free follow-up browser helpers, shared role-gated FollowupActions used by Today and `/followups`, additive Today actions and Follow-ups nav, honest callback/transfer gate screen with gated-view transfer panel, and 21 static UI plus 20 helper zero-dependency tests**

## Performance

- **Duration:** 28min
- **Started:** 2026-12-21T03:10:12Z
- **Completed:** 2026-12-21T03:37:58Z
- **Tasks:** 3
- **Files modified:** 7 (5 created, 2 additively modified)

## Accomplishments

- Added `src/lib/followups.mjs` as a dependency-free pure ESM module exporting the follow-up constants/labels, `canActOnFollowups`/`canManageTransferSettings`/`isViewerReadOnly`, `callbackGateStatus` (server-mirrored completeness with missing field names and honest on/off labels), `effectiveModeLabel` (never Auto while gate closed), `followupModeNote`, `validateSnoozeMinutes`, fixed +05:30 `setTimeInputToIsoUtc` with calendar/roundtrip validation, `validateCloseNote`, `validateTransferSettingsForm`/`validateTransferEnableIntent`, `buildFollowupUpdateBody`, `buildFollowupCallBody` (outcome only with connected true), `buildTransferSettingsBody`, `mapFollowupActionError`, `buildFollowupsViewModel` (default open filters, due/overdue/no-time sorting, closed newest first, counts, contact/assignee labels, result_outcome, view-supplied phone passthrough) and `isOverdue`.
- Added `src/components/FollowupActions.jsx`: `'use client'` shared compact action controls gated by `canActOnFollowups(profile.role)` and valid follow-up id; five core actions available without kind/status gating (Today-compatible); Call now and Close confirmations; snooze/time/reassign/close/call-now/record-result bodies via pure builders; Record callback result only on callback+dialing with Connected/Not connected buttons and outcome select only when Connected; lazy allowlisted gate settings and active profiles reads when props absent; manual-default notice via `followupModeNote`; explicit staff-driven result copy; disables while saving with role=alert/status feedback and `onChanged` reload.
- Additively extended `src/app/page.jsx` to import/use `FollowupActions` on follow-up items, threading `client`, `profile` and `onChanged={load}` through TodayPage → TodaySection → TodayItem → FollowupItem while leaving every Phase 5 read/select/order/Loading/Retry/Realtime/hygiene contract intact.
- Additively extended `src/app/layout.jsx` with a `Follow-ups` (`/followups`) nav item after Tickets and an inline SVG `'follow-ups'` icon path, preserving all Phase 5/6 links, manager-only Publish/Settings, session gate, role badge, IST note, sign-out, mobile nav and drawer behavior.
- Added `src/app/followups/page.jsx`: static-export-compatible `'use client'` screen reading only allowlisted `v_followups_masked` (including `result_outcome`), `v_contacts_masked`, `profiles` and base `settings` columns (no restricted transfer columns); admin/manager-only `v_transfer_settings_admin` query; `fetchAllRows` paging; request-sequence guard and initial loading; `useLiveRefresh(client, ['followups'], load)` plus manual Refresh; `Times shown in IST`; role badge/viewer read-only hint; callback gate notice with missing field names, manual-default wording and open-window summary; role-gated `/settings` link; transfer status note; filters/KPI cards/queue cards with all specified fields and links; shared `FollowupActions` per row for acting roles; empty/loading/error/success states; and admin/manager transfer panel with all six gated-view fields, client validation, single `transfer-settings-update` invoke, disabled-while-saving, safe mapped errors and success status.
- Added `tests/phase7-ui-helpers.test.mjs` (20 tests) and `tests/phase7-followups-ui.test.mjs` (21 tests) covering every export boundary, gate matrix/missing fields/labels, effective mode/overdue/sorting/filter/count/view-model behavior, IST conversion rollover/invalid dates, transfer validation, exact request bodies, safe error mapping, purity scans, role gates, masked reads, base-settings exclusions, gated-view query, Harbour classes, copy honesty, Phase 5 Today preservation, layout nav preservation, package pins and forbidden tokens.

## Task Commits

Each task was committed atomically (exact paths only on the shared branch):

1. **Task 1: Pure follow-up browser helpers and contract tests** - `78a9963` (feat)
2. **Task 2: Shared FollowupActions, additive Today follow-up actions and Follow-ups nav** - `1d0121b` (feat)
3. **Task 3: Follow-ups screen page and static UI tests** - `6a64112` (feat)

**Plan metadata:** this SUMMARY file (docs commit; only 07-06 SUMMARY committed — no ROADMAP/STATE/REQUIREMENTS/tracking commands per execution instructions)

## Files Created/Modified

- `src/lib/followups.mjs` - Pure dependency-free follow-up browser helpers, validators, body builders, safe error map and view model.
- `src/components/FollowupActions.jsx` - Shared `'use client'` compact role-gated follow-up actions used by Today and `/followups`.
- `src/app/page.jsx` - Additive Today integration rendering `FollowupActions` on follow-up items with reload callback.
- `src/app/layout.jsx` - Additive Follow-ups nav link and inline SVG icon.
- `src/app/followups/page.jsx` - Full `/followups` work screen with masked reads, gate notices, filters/KPIs/list, shared actions, Realtime refresh and gated transfer panel.
- `tests/phase7-ui-helpers.test.mjs` - 20 zero-dependency helper contract tests.
- `tests/phase7-followups-ui.test.mjs` - 21 zero-dependency static UI/shared-component/Today/layout contract tests.

## Decisions Made

- `callbackGateStatus` uses the server scheduler gate bounds (attempts 1..10, gap 1..1440, horizon 1..60) and treats `callback_auto_enabled !== true` as a missing gate field so the UI can name every missing/invalid field honestly.
- `effectiveModeLabel` returns `Auto` only when raw mode is `auto` and the gate is open; closed-gate auto rows show `Manual (auto off)`.
- `FollowupActions` keeps the five core actions independent of `followup.kind`/`followup.status` because Today's Phase 5 projection is `kind: 'followup'` with no status; only Record callback result requires `callback` + `dialing`.
- Record callback result uses a two-step Connected/Not connected choice plus Record result submit so the outcome select is rendered and included only for Connected, while Not connected never sends an outcome.
- `/followups` computes both base gate settings (all roles, restricted columns excluded) and the admin/manager-only transfer panel row from `v_transfer_settings_admin`; the view query sits inside a `canManageTransferSettings(profile?.role)` ternary so agent/viewer traffic never queries it.
- `buildFollowupsViewModel` computes counts over the filtered rows with open-only callback/message/missed counts, open no-time count and effective-auto count; test expectations are documented in the helper test suite.
- Transfer panel save sends the full validated allowlisted patch via `buildTransferSettingsBody`, surfaces mapped `incomplete_transfer_gate`/`invalid_payload`/`forbidden` messages, disables while saving, and reloads via RLS; no provider-level verification is claimed.

## Deviations from Plan

None - plan executed exactly as written.

- Per execution guardrails, no Phase 1-6 source/test (other than the two listed additive Today/layout files), migration, backend shared module, docs, package.json, ROADMAP/STATE/REQUIREMENTS or tracking command was touched; only the seven listed files plus this SUMMARY were added/modified and committed. The concurrent `.planning/design/option1-prototype/` directory was left untouched. Build output (`out/`, `.next/`) is gitignored and was not committed.

## Issues Encountered

- None blocking. Node emits pre-existing `MODULE_TYPELESS_PACKAGE_JSON` warnings for `.ts` modules when running unrelated tests; informational only and `package.json` was not modified.
- No network, hosted Supabase/Sarvam/Vobiz calls, `.env.local` reads (Next build auto-loaded environments metadata only; no env values were read/printed by this plan), secrets or new dependencies were used.
- The concurrent untracked design/prototype and Phase 8 planning directories existed in the working tree throughout; exact-path staging/commits kept this plan's commits isolated.

## User Setup Required

None - no external service configuration or new dependency required. Browser rendering, role walkthrough, viewer masking, hosted Edge calls and real-phone transfer verification remain scheduled at the Plan 07-07 blocking checkpoint and are not claimed here.

## Next Phase Readiness

- Ready for Plan 07-07 deploy/browser verification: `/followups` route is generated by the static export build, nav includes Follow-ups for all active roles, and Today renders shared actions on follow-up items.
- All targeted tests pass zero-dependency; full `tests/*.test.mjs` suite reports 1134 passing, 0 failing; `npm run build` succeeds with `/followups` in the static route list.
- Unvalidatable live behavior (rendered browser UI/responsive/keyboard walkthrough, viewer masked phone display, hosted Edge function execution, real Sarvam/Vobiz callback/transfer results) is deferred honestly to Plan 07-07.

## Tests Run

- `node --test tests/phase7-ui-helpers.test.mjs` - 20 passed, 0 failed
- `node --test tests/phase7-followups-ui.test.mjs` - 21 passed, 0 failed
- `node --test tests/phase7-followups-ui.test.mjs tests/phase7-ui-helpers.test.mjs` - 41 passed, 0 failed
- `node --test tests/phase5-today.test.mjs tests/phase5-scaffold.test.mjs tests/phase6-catalog-ui.test.mjs tests/phase6-settings-ui.test.mjs` - 77 passed, 0 failed
- `node --test tests/*.test.mjs` - 1134 passed, 0 failed (44.0s, exit 0)
- `npm run build` - succeeded; static routes include `/followups` (15/15 static pages generated)

## Self-Check: PASSED

- Created/modified files verified present: `src/lib/followups.mjs`, `src/components/FollowupActions.jsx`, `src/app/page.jsx`, `src/app/layout.jsx`, `src/app/followups/page.jsx`, `tests/phase7-ui-helpers.test.mjs`, `tests/phase7-followups-ui.test.mjs`, and this SUMMARY.
- Task commits verified in ancestry: `78a9963`, `1d0121b`, `6a64112`.
- No tracked files outside this plan's list were modified.

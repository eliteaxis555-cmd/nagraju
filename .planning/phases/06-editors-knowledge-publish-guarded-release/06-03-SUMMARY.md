---
phase: 06-editors-knowledge-publish-guarded-release
plan: 03
subsystem: ui
tags: [pure-esm, helpers, csv, validation, ist, rota, release-guards, zero-dependency, parity]
requires:
  - phase: 05-dashboard-reads-today-calls-contacts-tickets
    provides: Frozen session.mjs CAPABILITIES, ist.mjs IST rules, Phase 5 page/test style
  - phase: 04-live-call
    provides: caller-context.ts business-status and rota-selection semantics mirrored for parity
  - phase: 02-knowledge-and-agent
    provides: knowledge-block.ts reason/flatten behaviour and agent-variables.ts 26 output variable names
provides:
  - Phase 6 role capability matrix separate from frozen Phase 5 session CAPABILITIES
  - Catalog CSV parser, catalog/branch/hours/holiday/staff/settings form validators, change fields and out-of-date banner
  - Pure IST business-status/rota-now mirror with whoIsOnRotaNow reason codes and target display
  - Knowledge publish out-of-date state, preview formatting, summary counts and request builders
  - Agent 26 output variable names, release/mode labels, rollback versions, release validation and request builders
affects: [06-09, 06-10, 06-11, 06-12, 06-13, 06-14]
actuals:
  tokens: 41467
  tasks: 2
  commits: 6
  plan_head_before: c5d1cf4287d586f18ec615cb34cab7d015d2c8ba
  plan_head_after: 7969bc26ae2ce78948f141dc257605e574e71ae8
  note: "commits is the measured ledger count (includes 4 concurrent parallel-executor commits on shared main); this plan owns 2 commits: 8a3028e and 7969bc2"
tech-stack:
  added: []
  patterns:
    - "Dependency-free pure .mjs browser helpers under src/lib (no imports, no env/network/storage/logging), server SQL/Edge remains authoritative"
    - "Hand-written CSV parser, constant mirrors and validators return {ok:true,value|patch} or {ok:false,error|errors}, inputs never mutated"
    - "Node 26 test-only TypeScript type-stripping parity imports against supabase/functions/_shared/*.ts"
key-files:
  created:
    - src/lib/admin-capabilities.mjs
    - src/lib/editors.mjs
    - src/lib/hours.mjs
    - src/lib/knowledge.mjs
    - src/lib/agent.mjs
    - tests/phase6-ui-helpers.test.mjs
  modified: []
key-decisions:
  - "Separate PHASE6_CAPABILITIES module keeps frozen Phase 5 session.mjs CAPABILITIES untouched"
  - "Form validators return {ok:true,value} or {ok:true,patch} for settings plus {ok:false,error,errors}; settings form state is a flat settings-column object with nested sla_hours and scoring.weights/bands strings"
  - "validateReleaseForm requires the seven exact keys with activePatchVerified and stagingTested present as booleans (fail-closed), defaults strategy to pause_resume and rejects unknown/missing fields"
  - "buildAgentModesBody returns null on invalid enum input so no invalid body is emitted (server handler re-validates)"
  - "whoIsOnRotaNow mirrors caller-context.ts transfer semantics (unknown hours still allow a covering rota) and formats target.phone for display from stored E.164"
  - "CSV pack_sizes split on semicolons only; data row errors use spreadsheet record numbers (header row=1, first data row=2)"
patterns-established:
  - "Pure browser helper modules with static hygiene scans in zero-dependency node:test files"
  - "Parity tests import shared TS modules directly under Node 26 type stripping"
requirements-completed: [UI-07, UI-08, UI-09, UI-10, UI-13, KNOW-01, KNOW-02, OPS-01]
coverage:
  - id: D1
    description: "Phase 6 capability matrix (manageCatalog, manageBranches, manageStaffHours, manageSettings, manageUsers, manageAgentModes, manageRelease, publishKnowledge, viewPublish, viewSettings) plus canManage/isManagerOrAdmin/isAdmin, separate from frozen session.mjs"
    requirement: UI-07
    verification:
      - kind: unit
        ref: "tests/phase6-ui-helpers.test.mjs#PHASE6_CAPABILITIES has the exact role matrix and helper predicates"
        status: pass
      - kind: unit
        ref: "tests/phase6-ui-helpers.test.mjs#session.mjs CAPABILITIES stays frozen and untouched by Phase 6 capabilities"
        status: pass
    human_judgment: false
  - id: D2
    description: "Editor helpers: catalog CSV parser (quotes/CRLF/blank lines/header map/row cap/error cap), catalog/branch/hours/holiday/staff validators, branchHoursText, catalogChangeFields, outOfDateBanner, settingsFormFromRow and per-section validateSettingsForm"
    requirement: UI-07
    verification:
      - kind: unit
        ref: "tests/phase6-ui-helpers.test.mjs#parseCatalogCsv handles quoted commas/newlines, CRLF, blank lines, headers case-insensitively and normalises rows"
        status: pass
      - kind: unit
        ref: "tests/phase6-ui-helpers.test.mjs#validateSettingsForm scoring section validates weights, bands, bounds, ordering and unknown keys"
        status: pass
      - kind: unit
        ref: "node --test tests/phase6-ui-helpers.test.mjs (38 tests pass)"
        status: pass
    human_judgment: false
  - id: D3
    description: "Knowledge publish helpers: outOfDateState, excluded/included formatting, summarisePublishResult, publish/record-applied/staging request builders, staging helpers and apply-method labels"
    requirement: KNOW-02
    verification:
      - kind: unit
        ref: "tests/phase6-ui-helpers.test.mjs#knowledge-publish request builders return exact action payloads without network calls"
        status: pass
      - kind: unit
        ref: "tests/phase6-ui-helpers.test.mjs#outOfDateState applies the fail-safe rule and returns parsed versions plus message"
        status: pass
    human_judgment: false
  - id: D4
    description: "Hours/rota parity mirror: istPartsFromEpochMs, computeBusinessStatus, selectRotaTransfer parity with caller-context.ts; whoIsOnRotaNow status/target/reason matrix; formatBusinessStatus and formatTimeRange"
    requirement: OPS-01
    verification:
      - kind: unit
        ref: "tests/phase6-ui-helpers.test.mjs#hours computeBusinessStatus matches caller-context.ts over open/closed/holiday/unknown/overnight cases"
        status: pass
      - kind: unit
        ref: "tests/phase6-ui-helpers.test.mjs#hours selectRotaTransfer matches caller-context.ts across gating, rota windows and tie-breaks"
        status: pass
      - kind: unit
        ref: "tests/phase6-ui-helpers.test.mjs#whoIsOnRotaNow reports status, transfers, target and reason codes without mutating input"
        status: pass
    human_judgment: false
  - id: D5
    description: "Agent helpers: 26 output variable names parity with agent-variables.ts, mode/status/call-count labels, versionsForRollback, validateReleaseForm guards and release/rollback/agent-modes body builders"
    requirement: OPS-01
    verification:
      - kind: unit
        ref: "tests/phase6-ui-helpers.test.mjs#AGENT_OUTPUT_VARIABLE_NAMES matches agent-variables.ts order exactly (26 names)"
        status: pass
      - kind: unit
        ref: "tests/phase6-ui-helpers.test.mjs#validateReleaseForm uses exact input keys, enforces guards and returns the pinned body shape"
        status: pass
      - kind: unit
        ref: "tests/phase6-ui-helpers.test.mjs#pure browser helpers contain no framework/node/env/network/log/storage/secret/direct-write tokens"
        status: pass
    human_judgment: false
duration: 32min
completed: 2026-12-20
status: complete
---

# Phase 6 Plan 3: Pure browser helpers — admin-capabilities, editors/CSV/forms, hours/rota parity, knowledge publish helpers, agent/release validation

**Dependency-free browser helper layer with capability matrix, hand-written CSV parser and form validators, caller-context-parity IST hours/rota-now mirror, knowledge publish builders and guarded-release validation, proven by 38 zero-dependency tests including TS parity imports and purity scans.**

## Performance

- **Duration:** ~32 min (approximate; file creation 15:43Z to completion 16:00Z)
- **Started:** 2026-12-20T15:28:00Z (approximate)
- **Completed:** 2026-12-20T16:00:00Z
- **Tasks:** 2/2
- **Files modified:** 6 created (5 helper modules + 1 test file), 0 existing files modified

## Accomplishments

- Created `src/lib/admin-capabilities.mjs` with the exact 10-capability Phase 6 role matrix and `canManage`/`isManagerOrAdmin`/`isAdmin`; `session.mjs` `CAPABILITIES` stays frozen and untouched.
- Created `src/lib/editors.mjs`: schema category/day/scoring/SLA constants, hand-written `parseCatalogCsv` (quoted fields/commas/newlines, CRLF/LF, blank lines, header mapping, required category+brand, semicolon-only pack sizes, boolean parsing, defaults, 500-row cap, 20-error cap, no throws), `validateCatalogForm`, `validateBranchForm`, `branchHoursText`, `validateHoursForm`, `validateHolidaysForm`, `validateStaffForm`, `catalogChangeFields`, `outOfDateBanner`, `settingsFormFromRow` and per-section `validateSettingsForm` for languages/callback/sla/merge/scoring/audio/notifications/pii.
- Created `src/lib/hours.mjs`: pure IST mirror of `caller-context.ts` (`istPartsFromEpochMs`, `computeBusinessStatus`, `selectRotaTransfer`) with parity tests over open/closed/holiday/unknown/overnight/tie-break/disabled/blocked cases, plus `whoIsOnRotaNow` reason codes/target display, `formatBusinessStatus` and `formatTimeRange`.
- Created `src/lib/knowledge.mjs`: `outOfDateState`, excluded-reason labels/formatting, included-entry formatting, `summarisePublishResult`, publish/record-applied/staging body builders, `isStagingTested`, `stagingReady`, `applyMethodLabel`.
- Created `src/lib/agent.mjs`: exact 26 `AGENT_OUTPUT_VARIABLE_NAMES` parity with `agent-variables.ts`, mode/status/call-count labels, `versionsForRollback`, `validateReleaseForm` with exact input keys and fail-closed guards, `buildReleaseBody`, `buildRollbackBody`, `buildAgentModesBody`.
- Created `tests/phase6-ui-helpers.test.mjs`: 38 tests using `node:test`/`assert/strict` and fs only, including direct imports of `caller-context.ts` and `agent-variables.ts`, non-mutation/deep-freeze checks, unknown-input safety and static purity scans of all five helper modules.

## Task Commits

Each task was committed atomically (exact paths only):

1. **Task 1: Pure capability, editor form/CSV and knowledge publish helpers with tests** - `8a3028e` (feat)
2. **Task 2: Pure IST hours/rota-now parity module and agent screen helpers with tests** - `7969bc2` (feat)

**Plan metadata:** committed with this SUMMARY (docs: complete plan).

_Note: Measurement ledger for this plan recorded base `c5d1cf4` and 6 commits through `7969bc2` because four concurrent commits from parallel Plans 06-01/06-02/UI work landed on shared `main` during execution; this plan owns exactly `8a3028e` and `7969bc2`._

## Files Created/Modified

- `src/lib/admin-capabilities.mjs` - Phase 6 capability matrix and role predicates (no imports)
- `src/lib/editors.mjs` - CSV parser, editor form validators, branch hours flatten, change fields, out-of-date banner, settings form helpers
- `src/lib/knowledge.mjs` - Out-of-date state, preview formatting/summary and knowledge-publish request builders
- `src/lib/hours.mjs` - IST business status and rota selection parity mirror plus `whoIsOnRotaNow`
- `src/lib/agent.mjs` - 26 output variable names, labels, rollback version helper, release validation and request builders
- `tests/phase6-ui-helpers.test.mjs` - Zero-dependency pure, parity and static hygiene tests (38 passing)

## Decisions Made

- `validateCatalogForm`/`validateBranchForm`/`validateHoursForm`/`validateHolidaysForm`/`validateStaffForm` return `{ok:true, value}` or `{ok:false, error, errors}`; `validateSettingsForm` returns the plan-pinned `{ok:true, patch}` or `{ok:false, error}`.
- `settingsFormFromRow` returns a flat settings-column form object (nullable values as `''`, times as `HH:MM`, `callback_days` sorted unique numbers, `sla_hours` as `{urgent,high,normal,low}` strings, `scoring` as `{weights,bands}` strings, `mask_pii` true only when row value is null/undefined).
- `validateBranchForm` rejects any `code` key on update (code immutable), accepts lowercase slug with `_`/`-` matching seeded codes like `head_office`.
- `validateReleaseForm` requires `action`, `targetVersion`, `confirm`, `activePatchVerified`, `stagingTested` present (booleans strict), optional `strategy` defaults `pause_resume`, optional `currentAppVersion` positive int or null/undefined; returns `{ok:true, value:{action,target_app_version,strategy,confirm:true}}` or `{ok:false, errors:[...]}`.
- `buildReleaseBody`/`buildRollbackBody` accept either raw form keys (`targetVersion`) or validated keys (`target_app_version`) and emit only `{action,target_app_version,strategy,confirm}`; `confirm` reflects `input.confirm === true`.
- `buildAgentModesBody` returns `{start_hook_mode, ticket_tool_mode}` for valid enums and `null` when invalid so no invalid payload is built.
- `whoIsOnRotaNow` mirrors `caller-context.ts`: transfer can be selected while business status is `unknown` if a covering rota exists; `unknown_hours` reason is returned when hours are unknown and no target is picked; `target.phone` is display-formatted from the normalised E.164.
- `outOfDateState` returns parsed numeric versions (or null) alongside `outOfDate` and the exact message; `outOfDateBanner` returns `{outOfDate, message}` using the identical fail-safe rule.
- Extra convenience exports beyond the required list: `SCORING_BAND_LABELS`, `SCORING_SEED_WEIGHTS`, `SCORING_SEED_BANDS`, `OUT_OF_DATE_MESSAGE` in editors; `APPLY_METHOD_LABELS`, `EXCLUDED_REASON_ORDER`/`EXCLUDED_REASONS` in knowledge.

## Deviations from Plan

None - plan executed exactly as written. All implementation-shape choices above are documented in Decisions Made; no auto-fixed bugs or scope changes were required.

## Issues Encountered

None. The working tree had concurrent modifications from parallel executors/UI tooling (including `AGENTS.md` re-written by `next dev` and staged `src/app/tickets/page.jsx`); commits used exactly the six plan paths via `git commit --only` and left all other files untouched.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- Plans 06-09..06-13 can import all Phase 6 helpers from `src/lib/{admin-capabilities,editors,hours,knowledge,agent}.mjs`.
- Downstream contract notes: UI callers must pass all seven `validateReleaseForm` keys (including boolean `activePatchVerified` and `stagingTested`); catalog/branch/hours/holiday/staff validators return the normalised payload under `value`; settings validators return the patch under `patch`; `buildAgentModesBody` returns `null` on invalid modes; `parseCatalogCsv` rows are ready for `catalog-import` `{rows}` with `pack_sizes` split on `;` only.
- `node --test tests/phase6-ui-helpers.test.mjs` exits 0 with 38 passing tests and zero installed dependencies.

## Self-Check: PASSED

- All six created files exist on disk; helper modules export the required APIs and `session.mjs` is unchanged.
- Task commits `8a3028e` and `7969bc2` are ancestors of HEAD.
- `node --test tests/phase6-ui-helpers.test.mjs` exits 0 with 38 tests passing and 0 failing.

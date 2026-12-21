---
phase: 07-follow-ups-callbacks-transfers
plan: 02
subsystem: follow-ups
tags: [typescript, pure-modules, callbacks, ist, validation, node-test, phase-7]
requires:
  - phase: 07-follow-ups-callbacks-transfers
    provides: Migration 016 callback gate/window helpers, follow-up/transfer RPC contracts, Phase 2 output variable allowlist and Phase 5 dashboard jsonResponse helper
provides:
  - supabase/functions/_shared/callback-scheduler.ts (pure callback gate, IST window, text parser, plan/retry and summary engine)
  - supabase/functions/_shared/followups-rules.ts (strict request validators and safe mapFollowupFailure response mapping for Phase 7 handlers)
affects: [07-04, 07-05, 07-06, 07-07]
actuals:
  tokens: 30226
  tasks: 2
  commits: 2
tech-stack:
  added: []
  patterns:
    - "Pure erasable TypeScript shared modules with injected now/call-start, fail-closed safe defaults and zero Node/Deno/env/network/logging imports"
    - "Zero-dependency node:test suites importing .ts modules directly under Node 26, including static purity scans and deep-frozen no-mutation assertions"
key-files:
  created:
    - supabase/functions/_shared/callback-scheduler.ts
    - supabase/functions/_shared/followups-rules.ts
    - tests/phase7-callback-scheduler.test.mjs
    - tests/phase7-followups-rules.test.mjs
  modified: []
key-decisions:
  - "callbackWindowFromSettings parses any positive integer policy fields while callbackAutoGateOpen enforces the complete 1..10/1..1440/1..60 ranges (never invents defaults); window checks mirror SQL callback_open_at [start,end), overnight continuation, start=end false"
  - "nextOpenSlotMs ceilings startMs to the next exact minute boundary (seconds/ms zeroed) and scans 14 days; in-window planAutoCallback requests with seconds round down to the minute and set adjusted only when rounding differs"
  - "planAutoCallback preserves the resolved requested epoch in requestedAtMs for requested_due_at, rebases below-lead/beyond-horizon requests to the lead slot marked adjusted, moves outside-hours to the next open slot, and fails closed to needsTime when no slot is inside the horizon"
  - "parseCallbackTimeText is the single deterministic parser (callback-time.ts stays untouched); vague words/unparsable text return unclear and empty returns empty, never inventing a time"
  - "followups-rules reuses OUTPUT_VARIABLE_ENUMS.call_outcome directly (never re-declared) and jsonResponse; unknown/malformed actions return invalid_action while malformed types/keys return invalid_payload; mapFollowupFailure maps exact allowlisted codes only and redacts everything else to 500 internal_error"
requirements-completed: [FOLLOW-04, FOLLOW-05, FOLLOW-06, FOLLOW-07, FOLLOW-08]
coverage:
  - id: D1
    description: Pure automatic callback decision engine with SQL-parity gate/window logic, IST text parser, lead/horizon/outside-hours adjustment, retry planner and deterministic summary
    requirement: FOLLOW-06
    verification:
      - kind: unit
        ref: "node --test tests/phase7-callback-scheduler.test.mjs (11/11 pass)"
        status: pass
    human_judgment: false
  - id: D2
    description: Strict Phase 7 server request validators for follow-ups, callback results, transfer settings/sync and safe fixed error-response mapping
    requirement: FOLLOW-05
    verification:
      - kind: unit
        ref: "node --test tests/phase7-followups-rules.test.mjs (12/12 pass)"
        status: pass
    human_judgment: false
  - id: D3
    description: Existing Phase 3 callback-time resolution remains unchanged and green; no Phase 1-6 source/migration/test files modified
    requirement: FOLLOW-04
    verification:
      - kind: unit
        ref: "node --test tests/phase3-inbound-payload.test.mjs (19/19 pass)"
        status: pass
    human_judgment: false
metrics:
  duration: 13min
  completed: 2026-12-21
  status: complete
---

# Phase 7 Plan 02: Callback Scheduler and Follow-ups Rules Summary

**Pure callback decision engine and strict follow-up/transfer validators with safe error mapping, proven by zero-dependency tests that mirror migration 016 gates and handler contracts**

## Performance

- **Duration:** 13 min
- **Started:** 2026-12-21T02:29:26Z
- **Completed:** 2026-12-21T02:42:33Z
- **Tasks:** 2 completed
- **Files modified:** 4 created (2 modules + 2 test files)

## Accomplishments

- Added `callback-scheduler.ts` with `CALLBACK_MIN_LEAD_MINUTES = 5`, `CALLBACK_DUE_GRACE_SECONDS = 60`, `CALLBACK_TIME_ZONE = 'Asia/Kolkata'`, `IST_OFFSET_MS`, `callbackWindowFromSettings`, `callbackAutoGateOpen`, `istPartsFromEpochMs`, `isWithinCallbackWindow`, `nextOpenSlotMs`, `parseCallbackTimeText`, `planAutoCallback`, `planAutoRetry` and `formatCallbackWindowSummary`.
- Mirrored SQL `callback_auto_gate_open()` completeness (missing/null/out-of-range field keeps auto callbacks off, never invents defaults) and `callback_open_at()` window semantics (same-day `[start,end)`, overnight continuation across midnight, `start === end` false, IST day-of-week checks).
- Implemented the bounded English parser (`today`/`tomorrow`/weekdays/bare clock/12-hour am-pm/24-hour HH:MM/`in N minutes`/`in N hours`) and conservative `unclear` handling for morning/afternoon/evening/tonight and garbage; `callback-time.ts` stays untouched with no duplicate parser.
- Implemented `planAutoCallback` in the required order: requested datetime then text then needs-a-time; 5-minute lead; `maxDaysAhead` horizon; below-lead/above-horizon rebasing to the lead slot marked adjusted with original `requestedAtMs` preserved; outside-hours moved to next open slot; in-window second rounding; no slot inside horizon returns `needsTime` rather than dialling outside policy.
- Added `followups-rules.ts` with exact constants/lists (`FOLLOWUP_KINDS`, `FOLLOWUP_STATUSES`, `FOLLOWUP_OPEN_STATUSES`, `FOLLOWUP_ACTIONS`, `FOLLOWUP_CALL_ACTIONS`, `TRANSFER_SETTINGS_KEYS`, `FOLLOWUP_CREATE_KEYS`, `FOLLOWUP_RESULT_KEYS`, `FOLLOWUP_CALL_OUTCOMES`, `UUID_RE`) and strict validators (`validateIsoTimestamp`, `validateFollowupId`, `validateFollowupCreateInput`, `validateFollowupUpdateInput`, `validateFollowupsCallInput`, `validateTransferSettingsPatch`, `validateTransferSyncInput`, `validateResultRetryDue`), reusing `OUTPUT_VARIABLE_ENUMS.call_outcome`.
- Implemented `mapFollowupFailure` with exact allowlisted code mapping (403 forbidden, 404 not-found, 409 state/conflict, 400 validation) and redacted 500 `internal_error` fallback that never echoes raw error text or PII.
- Created two zero-dependency test suites (23 tests total) covering gate/window parity fixtures, every validator boundary, `__proto__`/`constructor` rejection, deep-frozen no-mutation checks, error mapping/throw safety, static purity scans and outcome-allowlist import parity.

## Task Commits

Each task was committed atomically with exact paths only:

1. **Task 1: Pure callback scheduler module: gate, IST window, text parser, adjust and retry planning with tests** - `82e65d0` (feat)
2. **Task 2: Follow-up rules module: strict server validators and safe error mapping with tests** - `9aa96f3` (feat)

**Plan metadata:** summary commit recorded separately in the orchestrator log (docs: complete plan)

_Note: concurrent Plan 07-03 executor commits (`a3061c0`, `6e96563`, `63f8fa4`) were interleaved on the branch by the other executor; neither 07-02 commit contains or modifies 07-03 files._

## Files Created/Modified

- `supabase/functions/_shared/callback-scheduler.ts` - Pure Phase 7 callback gate, IST window, free-text parser, lead/horizon adjustment, retry planner, deterministic window summary; no imports, no clock/env/network/logging, safe defaults and no input mutation.
- `supabase/functions/_shared/followups-rules.ts` - Strict server validators/constants for Phase 7 create/update/call/transfer-settings/transfer-sync bodies and fixed safe `mapFollowupFailure` response mapping; imports only `jsonResponse` and `OUTPUT_VARIABLE_ENUMS`.
- `tests/phase7-callback-scheduler.test.mjs` - 11 zero-dependency tests covering exports, gate completeness parity table, settings/window parsing, IST parts, same-day/overnight window boundaries, next-open slot scanning/minute rounding, parser valid/unclear/empty/case cases, plan adjustment/horizon/overnight/needs-time cases, retry planning, summary formatting, malformed/frozen-input safety and scheduler static purity.
- `tests/phase7-followups-rules.test.mjs` - 12 zero-dependency tests covering constants and Phase 2 outcome parity, ISO/UUID/create/update/call/transfer-settings/transfer-sync validators and boundaries, prototype-pollution/unknown keys, close patch normalization, `call_now` exact keys, `outcome` rejected when `connected === false`, mapFollowupFailure statuses/bodies/throw safety, deep-frozen no-mutation, and static purity/reuse scans for both modules.

## Decisions Made

- **Gate parsing vs gate range enforcement:** `callbackWindowFromSettings` accepts any positive integer for `maxAttempts`/`gapMinutes`/`maxDaysAhead` and dedupes valid day integers; `callbackAutoGateOpen` enforces the complete ranges (1..10, 1..1440, 1..60) so incomplete or out-of-range policies fail closed.
- **Minute rounding semantics:** `nextOpenSlotMs` ceilings to the next minute boundary so it never returns a time before `startMs`; in-window `planAutoCallback` requests with seconds round down and mark `adjusted` only when the second rounding changes the value, per the plan contract.
- **No invented times:** `parseCallbackTimeText` requires an explicit date word/day with an explicit clock, a bare clock, or a bounded relative expression; vague words, missing clock, malformed dates/times and out-of-range counts return `unclear`.
- **Strict validator error split:** unknown action strings return `invalid_action` (matching the SQL `update_followup` error code and `mapFollowupFailure` 400 mapping); malformed types, missing required keys, unknown keys and bad patch values return `invalid_payload`.
- **Exact error allowlist:** `mapFollowupFailure` recognises only exact trimmed allowlisted code strings (or `Error.message` exact code) and maps everything else, including code-plus-text and throwing getters, to 500 `internal_error` without echoing input.

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered

- Concurrent Plan 07-03 executor activity committed to the same shared branch between our two task commits and during verification (`a3061c0`, `6e96563`, `63f8fa4`). Each 07-02 commit was staged and committed with `--only` on its exact two paths, and none of those files overlap; the final full-suite run included the concurrent 07-03 tests and passed 998/998.
- Windows PowerShell quoting of a multi-argument git commit message initially rejected the first commit invocation after staging; the files remained staged and the retry with explicit `-m` arguments succeeded (`82e65d0`). No repository state was reset or rewritten.

## Authentication Gates

None - no authentication, network, hosted database, Sarvam, Vobiz or external service calls were made or required.

## Known Stubs

None - both modules are complete pure contracts with no placeholder data, TODOs or unwired branches.

## User Setup Required

None - no external service configuration or dependency installation required (zero npm dependencies added).

## Next Phase Readiness

- Plan 07-04 handlers can consume `validateFollowupCreateInput`, `validateFollowupUpdateInput`, `validateFollowupsCallInput`, `validateTransferSettingsPatch`, `validateTransferSyncInput`, `validateResultRetryDue` and `mapFollowupFailure`; `callback-scheduler.ts` `planAutoRetry` is ready for handler retry computation.
- Plan 07-05 `dispatch-due` can consume `callbackAutoGateOpen`, `callbackWindowFromSettings`, `planAutoCallback` and `planAutoRetry` with the exact return shapes expected by the handler contract.
- Pending/BLOCKED until the Plan 07-07 blocking checkpoint: real provider dial timing, real-phone callback caller ID/same-agent dialling behaviour, hosted Supabase apply/verification, and live handler integration remain unvalidated here by design; no provider or hosted calls were attempted.
- `supabase/functions/_shared/callback-time.ts` and all Phase 1-6 files/migrations remain untouched; Phase 3 callback-time tests remain green.

## Self-Check: PASSED

- FOUND: supabase/functions/_shared/callback-scheduler.ts
- FOUND: tests/phase7-callback-scheduler.test.mjs
- FOUND: supabase/functions/_shared/followups-rules.ts
- FOUND: tests/phase7-followups-rules.test.mjs
- FOUND: 82e65d0 (feat(07-02) task 1 commit, ancestor of HEAD)
- FOUND: 9aa96f3 (feat(07-02) task 2 commit, ancestor of HEAD)
- TESTS: node --test tests/phase7-callback-scheduler.test.mjs -> 11 pass / 0 fail
- TESTS: node --test tests/phase7-followups-rules.test.mjs -> 12 pass / 0 fail
- TESTS: node --test tests/phase3-inbound-payload.test.mjs -> 19 pass / 0 fail
- TESTS: node --test tests/phase7-migration-static.test.mjs -> 10 pass / 0 fail
- TESTS: node --test tests/*.test.mjs -> 998 pass / 0 fail

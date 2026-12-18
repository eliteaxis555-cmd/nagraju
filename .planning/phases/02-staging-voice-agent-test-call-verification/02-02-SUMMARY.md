---
phase: 02-staging-voice-agent-test-call-verification
plan: 02
subsystem: voice-agent-contracts
tags: [sarvam, output-variables, ticket-rules, transfer-rules, fixtures, node-test, erasable-typescript]

requires:
  - phase: 01-day-0-setup-secure-schema-seed-foundation
    provides: calls table extracted-answer columns, shared erasable-TypeScript module style (sarvam.ts/log.ts), Phase 1 RLS/schema context
provides:
  - Single source of truth for the 26 output variables, enum labels, blank shape and validation/normalisation
  - AGENT-14 ticket decision table with TICKET-02 priority rules, precedence, merge-event handling and variables adapter for Phase 3/4
  - AGENT-15 transfer decision table with strict gates, mapped fallback ticket types and never-transfer question types
  - 21 synthetic scripted-scenario extraction fixtures with derived, machine-checked ticket/transfer expectations
  - Zero-dependency node --test coverage for all of the above
affects: [02-03, 03-atomic-post-call-pipeline, 04-live-ticket-tool, 06-knowledge-publish]

actuals:
  tokens: 30889
  tasks: 3
  commits: 3

tech-stack:
  added: []
  patterns:
    - "Pure erasable TypeScript modules in supabase/functions/_shared (no enums/namespaces, no Node imports, no env reads, no I/O) shared by Node tests and Deno Edge Functions"
    - "Fixture expectations derived from the decision modules rather than hand-written, with a synthetic_test_only marker on every fixture"
    - "Validator preserves out-of-enum raw values in outOfEnum entries {name, value}, normalises to '', and reports errors (PIPE-09 alignment)"

key-files:
  created:
    - supabase/functions/_shared/agent-variables.ts
    - supabase/functions/_shared/ticket-rules.ts
    - supabase/functions/_shared/transfer-rules.ts
    - supabase/staging/fixtures/extraction-fixtures.json
    - tests/phase2-agent-variables.test.mjs
    - tests/phase2-decision-rules.test.mjs
    - tests/phase2-extraction-fixtures.test.mjs
  modified: []

key-decisions:
  - "Empty enum values (and whitespace-only) are accepted as not-applicable; non-empty out-of-enum strings are kept raw in outOfEnum, normalised to '' and reported (never silently accepted)"
  - "decideTicket hard no-ticket overrides: silent_or_abandoned, wrong_number_spam_sales, price_listed_and_answered, visit_only; otherwise precedence complaint > estimate_request > product_followup > callback > none; explicit extracted ticket_needed=yes with a valid ticket_type is honoured as fallback"
  - "Merge case returns action 'merge_event', ticket_needed 'no', ticket_type/priority set to the would-be type and priority (existing_open_ticket_same_type AND merge_enabled)"
  - "ticketPriority implements TICKET-02: estimate_request high; complaint high raised to urgent when urgency high or sentiment negative; everything else normal (helper never returns low)"
  - "decideTransfer requires all gates open (transfers_enabled, non-empty destination_number, transfer_hours_known, within_transfer_hours, someone_available) plus large_order_rule_confirmed for large_contractor_order; never-transfer reasons (including other) return complete_without_transfer"
  - "All 21 fixtures keep transfer flags off/false (no invented destination, hours or large-order rule) and carry synthetic_test_only: true"
  - "empty_abandoned_call keeps all 26 variables blank exactly as blankVariables(); the consistency test treats blank ticket_needed as no-ticket rather than editing the all-blank fixture"
  - "house_construction_unsure uses site_place 'not sure yet' so every house-construction fixture still has collected customer_name, site_place and requirements_text while site_in_vizag stays unknown"

patterns-established:
  - "Output variable names/enums are defined once in OUTPUT_VARIABLE_SPECS/OUTPUT_VARIABLE_ENUMS and never re-declared downstream"
  - "Decision modules return deterministic objects with action/ticket_type/priority/reason so Phase 3/4 can call them directly"
  - "Staging fixtures are synthetic test data only and never imported by agent knowledge generation"

requirements-completed: [AGENT-09, AGENT-10, AGENT-11, AGENT-13, AGENT-14, AGENT-15]

coverage:
  - id: D1
    description: "26-variable output contract, enum definitions, blank shape and extraction validator preserving out-of-enum raw values"
    requirement: "AGENT-13"
    verification:
      - kind: unit
        ref: "node --test tests/phase2-agent-variables.test.mjs (7/7 pass)"
        status: pass
    human_judgment: false
  - id: D2
    description: "AGENT-14 ticket decision table (priority, precedence, merge) and AGENT-15 transfer decision table (gates, mapped fallback types, never-transfer rows)"
    requirement: "AGENT-14"
    verification:
      - kind: unit
        ref: "node --test tests/phase2-decision-rules.test.mjs (8/8 pass)"
        status: pass
    human_judgment: false
  - id: D3
    description: "21 scripted-scenario extraction fixtures covering address, switch prices, unknown items, wires, house construction, purchase/visit, callback, complaint, transfers-off, abusive/empty/spam and pending client data"
    requirement: "AGENT-09"
    verification:
      - kind: unit
        ref: "node --test tests/phase2-extraction-fixtures.test.mjs (11/11 pass)"
        status: pass
    human_judgment: false

# Metrics
duration: 11min
completed: 2026-12-18
status: complete
---

# Phase 2 Plan 02: Output Variables and Decision Rules Summary

**Single 26-variable output contract plus tested AGENT-14/15 ticket and transfer rule modules, proven against 21 synthetic scripted-scenario extraction fixtures**

## Performance

- **Duration:** 11 min
- **Started:** 2026-12-18T13:08:00Z
- **Completed:** 2026-12-18T13:19:05Z
- **Tasks:** 3
- **Files modified:** 7 created

## Accomplishments
- `OUTPUT_VARIABLE_SPECS`/`OUTPUT_VARIABLE_ENUMS` define the 26 plan-section-4 variables and exact enum labels once; `validateExtractedVariables` rejects missing keys, non-string fields, non-empty out-of-enum values and invalid callback datetime/number, preserving raw out-of-enum strings in `outOfEnum` (PIPE-09).
- `ticket-rules.ts` implements the full AGENT-14 table with deterministic precedence, TICKET-02 priority/raise rules, merge-event handling and `ticketDecisionFromVariables` for the Phase 3 post-call pipeline.
- `transfer-rules.ts` implements the AGENT-15 table with per-reason mapped fallback ticket types, strict all-gates transfer requirement, default-off flags and never-transfer guards for address/price/estimate/visit/branch/staff/other questions.
- 21 synthetic fixtures (`extraction-fixtures.json`) cover all required scenario ids; expected ticket/transfer decisions were derived with `decideTicket`/`decideTransfer` and are re-checked by tests.
- Combined verification: `node --test tests/phase2-agent-variables.test.mjs tests/phase2-decision-rules.test.mjs tests/phase2-extraction-fixtures.test.mjs` exits 0 with 26/26 passing tests, zero dependencies, no network/DB.

## Task Commits

Each task was committed atomically:

1. **Task 1: Output-variable contract and extraction validator (AGENT-13)** - `774321f` (feat)
2. **Task 2: Ticket and transfer decision-table modules (AGENT-14, AGENT-15)** - `b78d479` (feat)
3. **Task 3: Scripted-scenario extraction fixtures and consistency tests** - `3d7a330` (test)

**Plan metadata:** `docs(02-02): complete output variables and decision rules plan` (this SUMMARY commit)

## Files Created/Modified
- `supabase/functions/_shared/agent-variables.ts` - 26 output-variable names/specs/enums, `blankVariables`, `validateExtractedVariables`
- `supabase/functions/_shared/ticket-rules.ts` - `decideTicket`, `ticketPriority`, `ticketDecisionFromVariables`
- `supabase/functions/_shared/transfer-rules.ts` - `decideTransfer`
- `supabase/staging/fixtures/extraction-fixtures.json` - 21 synthetic scenario fixtures with derived expected decisions
- `tests/phase2-agent-variables.test.mjs` - 7 output-variable contract tests
- `tests/phase2-decision-rules.test.mjs` - 8 ticket/transfer decision-table tests
- `tests/phase2-extraction-fixtures.test.mjs` - 11 fixture validation/consistency/coverage tests

## Decisions Made
- Represent `outOfEnum` entries as `{ name, value }` pairs so Phase 3 can persist raw out-of-enum values and flag review.
- Treat `price_listed_and_answered` and `visit_only` as explicit no-ticket overrides; keep silent/abandoned and spam/wrong-number as unconditional no-ticket overrides.
- Merge decisions keep the would-be `ticket_type` and `priority` with `ticket_needed: 'no'` and `action: 'merge_event'` so callers know which open ticket to attach the event to.
- `ticketPriority` returns only `'urgent' | 'high' | 'normal'` (never invents `low`), exactly per plan action and TICKET-02.
- All fixtures use synthetic test values only (`synthetic_test_only: true`, synthetic names/numbers, no confirmed client facts) and keep transfer flags off/false.
- `empty_abandoned_call` remains all 26 blank variables; the fixture test treats blank `ticket_needed` as no-ticket for the consistency assertion.
- `house_construction_unsure` records `site_place: 'not sure yet'` so all four house-construction fixtures still populate customer_name, site_place and requirements_text while `site_in_vizag` is `unknown`.

## Deviations from Plan

None - plan executed exactly as written. (No auto-fixes, no blockers, no package installs, no files outside the plan's `files_modified` plus this SUMMARY.)

## Issues Encountered
- None. Tests were written and run per task; all passed on first run after a small self-correction to the invalid-date test list.

## Threat Mitigations Applied
- T-2-04: exact 26-name/enum contract; out-of-enum raw kept, normalised to empty and reported; invalid callback fields normalised to empty; tests cover every error path.
- T-2-05: rule tables implemented from plan section 4 with explicit precedence, priority and gate tests; forbidden question types never transfer; transfer defaults stay off/false.
- T-2-06: fixtures live under `supabase/staging/fixtures/`, are marked `synthetic_test_only: true`, and are not referenced by the agent knowledge generator.

## User Setup Required
None - no external service configuration required.

## Next Phase Readiness
- Plan 02-03 can import `OUTPUT_VARIABLE_SPECS`/`OUTPUT_VARIABLE_ENUMS` to generate the agent instruction package.
- Phases 3 and 4 can import `ticket-rules.ts`/`transfer-rules.ts` unchanged for the post-call fallback and live ticket tool.
- No blockers; all 26 tests green under zero-dependency `node --test`.

## Self-Check: PASSED

- Files verified present: all 7 plan artifacts plus this SUMMARY
- Commits verified reachable from HEAD: `774321f`, `b78d479`, `3d7a330`
- Tests verified: 26/26 passing via `node --test` (0 failing, 0 skipped)

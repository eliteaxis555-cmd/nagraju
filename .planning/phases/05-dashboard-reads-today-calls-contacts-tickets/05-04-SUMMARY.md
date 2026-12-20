---
phase: 05-dashboard-reads-today-calls-contacts-tickets
plan: 04
subsystem: edge-functions
tags: [typescript, deno, supabase-edge-functions, auth, rbac, validation, call-review, tickets]

# Dependency graph
requires:
  - phase: 05-dashboard-reads-today-calls-contacts-tickets (Plan 05-02)
    provides: dashboard-auth helpers, Supabase auth/store adapters, migration 013 review_call and update_ticket RPCs
  - phase: 02-staging-voice-agent-test-call-verification
    provides: Phase 2 call_outcome output-variable allowlist in agent-variables.ts
provides:
  - Pure createCallReviewHandler with admin/manager/agent role check, strict action-specific validation, shared call_outcome allowlist reuse, single store.reviewCall dispatch and safe error mapping
  - Pure createTicketsUpdateHandler with admin/manager/agent role check, strict ticket_id/patch validation (assignment/priority keys rejected as deferred), single store.updateTicket dispatch and safe error mapping
  - Thin pinned Deno entries supabase/functions/call-review and supabase/functions/tickets-update wired to dashboard auth/store adapters with a constant server_misconfigured guard
  - Zero-dependency handler and static entry tests in tests/phase5-call-review-tickets.test.mjs
affects: [05-06, 05-08, 05-09]

# Actuals (#2632)
actuals:
  tokens: 18261
  tasks: 2
  commits: 3

# Tech tracking
tech-stack:
  added: []
  patterns:
    - Pure injected auth/store handler factories with fixed safe JSON error codes and no logging
    - Shared call_outcome allowlist imported from agent-variables.ts (never re-declared)
    - Thin Deno entries (@supabase/supabase-js@2.120.1) with constant misconfigured guard and handler-side Bearer/active-profile auth
    - Static source assertions for handler purity and entry env/wiring hygiene

key-files:
  created:
    - supabase/functions/_shared/call-review-handler.ts
    - supabase/functions/_shared/tickets-handler.ts
    - supabase/functions/call-review/index.ts
    - supabase/functions/tickets-update/index.ts
    - tests/phase5-call-review-tickets.test.mjs
  modified: []

key-decisions:
  - "Call-review correct_outcome validates against OUTPUT_VARIABLE_ENUMS.call_outcome imported from agent-variables.ts so the Phase 2 enum list is never duplicated in the handler"
  - "Tickets-update validates only ticket_id plus non-empty patch keys status/outcome/resolution_note/note; assignment, priority and unknown keys are rejected 400 before the store because assignment/reassign UI is deferred out of Phase 5"
  - "Transition graphs and estimate-close rules stay authoritative in migration 013 SQL; the handler validates input shape only and maps store errors through mapStoreFailure"
  - "Both handlers run authenticateDashboardRequest with roles admin/manager/agent before reading the body or touching the store; viewer and inactive profiles get 403 and the actor is always the verified profile id"
  - "Success passes through only a plain-object RPC result with data.ok === true; bad shapes return 500 invalid_response, throws return 500 internal_error and no token/body/PII/raw error text is logged or echoed"
  - "Both entries mirror the live-call/webhook-sarvam thin template: pinned supabase-js, SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY env names only, constant non-interpolated misconfigured 500 guard, and comments documenting --no-verify-jwt plus handler-side Bearer getUser and active profile/role verification"

patterns-established:
  - "Phase 5 user-facing Edge handlers are pure erasable TypeScript factories receiving { auth, store } and returning a Request/Response handler"
  - "Strict top-level and nested key allowlists, anchored UUID checks and action-specific request normalisation precede a single store call"
  - "Static entry tests enforce env allowlists, pinned supabase-js, constant guards, cross-entry handler isolation and absence of inline logic/secrets/logs"

requirements-completed: [UI-03, UI-05, UI-14, CALLER-06, TICKET-05, TICKET-08]

coverage:
  - id: D1
    description: "Call-review handler and thin call-review Deno entry: correct outcome via shared Phase 2 allowlist, transfer answered yes/no, star/unstar, role checks and safe responses"
    requirement: "UI-03"
    verification:
      - kind: unit
        ref: "tests/phase5-call-review-tickets.test.mjs#1-12"
        status: pass
      - kind: unit
        ref: "tests/phase5-call-review-tickets.test.mjs#24-29"
        status: pass
    human_judgment: false
  - id: D2
    description: "Tickets-update handler and thin tickets-update Deno entry: validated status/outcome/resolution_note/note patches, assignment-key rejection, SQL-authoritative transitions/estimate close and forbidden_actor mapping"
    requirement: "TICKET-05"
    verification:
      - kind: unit
        ref: "tests/phase5-call-review-tickets.test.mjs#13-23"
        status: pass
      - kind: unit
        ref: "tests/phase5-call-review-tickets.test.mjs#24-29"
        status: pass
    human_judgment: false
  - id: D3
    description: "Handler-side auth/role enforcement and safe error/no-leak responses for both handlers"
    requirement: "UI-14"
    verification:
      - kind: unit
        ref: "tests/phase5-call-review-tickets.test.mjs#8, 10-12, 20-23"
        status: pass
    human_judgment: false

# Metrics
duration: 6min
completed: 2026-12-20
status: complete
---

# Phase 5 Plan 04: Call Review & Tickets Update Edge Functions Summary

**Role-checked call-review and tickets-update Edge handlers with shared call_outcome validation, strict patch/key allowlists, SQL-authoritative ticket rules and thin pinned Deno entries**

## Performance

- **Duration:** 6min
- **Started:** 2026-12-20T12:30:28Z
- **Completed:** 2026-12-20T12:35:59Z
- **Tasks:** 2
- **Files modified:** 5 created

## Accomplishments
- `supabase/functions/_shared/call-review-handler.ts` exports `CallReviewStore` and `createCallReviewHandler({ auth, store })`, pure erasable TypeScript (no Node/Deno/env/fetch/console/table/RPC access); pipeline enforces POST-only 405 `Allow: POST`, `authenticateDashboardRequest` with roles `['admin','manager','agent']` (viewer 403) before body/store, 64 KiB `readJsonBody`, strict body key subset `call_id, action, outcome, transfer_answered, reason`, anchored UUID `call_id`, trimmed action allowlist `correct_outcome | transfer_answered | star | unstar`, reason trimming with 500-char cap, action-specific rules (correct_outcome imports `OUTPUT_VARIABLE_ENUMS.call_outcome` from `agent-variables.ts` and rejects non-null transfer_answered; transfer_answered requires boolean and rejects non-null outcome; star/unstar reject both), exactly one `store.reviewCall(verifiedProfileId, call_id, input)` call and safe store failure/response mapping
- `supabase/functions/_shared/tickets-handler.ts` exports `TicketsStore` and `createTicketsUpdateHandler({ auth, store })` with the same method/auth/body/error pipeline; body allows only `ticket_id` (UUID) and a non-empty plain-object `patch` whose keys are limited to `status, outcome, resolution_note, note` (assignment, priority and unknown keys rejected 400 before the store); values normalise per contract (status allowlist, outcome won/lost/no_response or null, resolution_note trimmed/null/<=2000, note trimmed 1–2000); only provided keys pass to one `store.updateTicket(verifiedProfileId, ticketId, patchOut)`; `forbidden_actor` maps 403 `forbidden`, `invalid_ticket_transition`/`invalid_ticket_close`/other invalid codes map 400 with their code, `ticket_not_found` 404, unknown/throws 500 `internal_error`
- Both handlers return 200 with RPC JSON only when data is a plain object with `ok === true` (else 500 `invalid_response`), catch store throws to 500 `internal_error`, never trust actor/role from the body, and never log or return tokens, request bodies, caller data or raw store errors
- `supabase/functions/call-review/index.ts` and `supabase/functions/tickets-update/index.ts` are thin Deno entries pinned to `npm:@supabase/supabase-js@2.120.1`, reading only `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`, serving a constant non-interpolated `500 {"ok":false,"error":"server_misconfigured"}` guard when missing/blank, otherwise wiring `createSupabaseDashboardAuth(client)` + `createSupabaseDashboardStore(client)` into the exact handler factory and `Deno.serve((req) => handler(req))`; header comments document route, requirements, `--no-verify-jwt`, handler-side `Authorization: Bearer` verification via Supabase Auth `getUser` + active profile/role check and env names only
- `tests/phase5-call-review-tickets.test.mjs` runs 29 zero-dependency tests covering every allowed outcome value, normalisation/validation edge cases, unknown/actor/role keys, invalid UUIDs, 405/401/403/413/400 paths, viewer denial, agent/manager paths, store error mapping, bad result shapes, thrown/non-object results, no-leak/no-console checks, plus static purity assertions for both handlers and static entry assertions (pinned import, env allowlist, constant guard, thin wiring, required comments, forbidden inline logic/secrets/logs, cross-entry isolation)

## Task Commits

Each task was committed atomically (exact paths only via `git commit --only`):

1. **Task 1: Call-review and tickets-update handlers with role, strict validation, RPC dispatch and error mapping** - `524858b` (feat)
2. **Task 2: Thin Deno entries for call-review and tickets-update with static contract tests** - `fefc55b` (feat)
3. **Hygiene refactor: keep call-review handler comment free of outcome substrings and assert the stronger static check** - `c6bd140` (refactor)

**Plan metadata:** docs(05-04): complete call review and tickets edge plan (this SUMMARY commit)

## Files Created/Modified
- `supabase/functions/_shared/call-review-handler.ts` - Pure call-review handler factory with injected auth/store ports, strict validation, shared outcome allowlist and safe error mapping
- `supabase/functions/_shared/tickets-handler.ts` - Pure tickets-update handler factory with injected auth/store ports, strict patch validation, assignment-key rejection and safe error mapping
- `supabase/functions/call-review/index.ts` - Thin pinned Deno entry wiring dashboard auth/store adapters into `createCallReviewHandler`
- `supabase/functions/tickets-update/index.ts` - Thin pinned Deno entry wiring dashboard auth/store adapters into `createTicketsUpdateHandler`
- `tests/phase5-call-review-tickets.test.mjs` - Zero-dependency handler validation/role/store/error/no-leak tests and static handler/entry source assertions

## Decisions Made
- Outcome corrections rely on `OUTPUT_VARIABLE_ENUMS.call_outcome` from `agent-variables.ts` as the single Phase 2 allowlist; no outcome values are re-declared in the handler.
- Tickets handler input shape is strictly limited to `status`, `outcome`, `resolution_note`, `note`; assignment/reassign and priority keys are rejected 400 because assignment UI is deferred out of Phase 5, while transitions and estimate closing remain enforced authoritatively by migration 013 SQL.
- Store success is passed through only for a plain-object result with `ok === true` and plain-object `data.ok === true`; unknown failure codes/throws collapse to fixed 500 `internal_error` and never echo raw text.
- Entries reuse the existing `live-call`/`webhook-sarvam` thin template: pinned supabase-js, two env reads, constant misconfigured guard, no inline logic, documented `--no-verify-jwt` + handler-side Bearer verification.

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered
- Parallel Plans 05-03 and 05-05 committed to the shared `main` working tree between this plan's task commits; each 05-04 commit used `git commit --only` with only this plan's exact paths, leaving other plans' files untouched.
- Added one non-behavioral refactor commit (`c6bd140`) rephrasing a comment word so `call-review-handler.ts` contains no `call_outcome` substring at all, strengthening the static assertion to check bare literals.

## User Setup Required
None - no new external service configuration or secrets in this plan. Hosted deployment remains queued for the Plan 05-09 checkpoint:
- Deploy with JWT verification disabled: `supabase functions deploy call-review --no-verify-jwt` and `supabase functions deploy tickets-update --no-verify-jwt` (or disable Verify JWT for each function in the Supabase Dashboard).
- Edge secrets required: existing `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` only; no new secret names.
- Runtime dependency: migration 013 (`review_call`, `update_ticket` RPCs) applied; already applied on the non-production test project per orchestrator state.
- No deploy config files were added by this plan.

## Next Phase Readiness
- Plan 05-06 (Call page) can invoke `call-review` with Bearer user token bodies `{ call_id, action: 'correct_outcome', outcome, reason? }`, `{ call_id, action: 'transfer_answered', transfer_answered, reason? }` and `{ call_id, action: 'star' | 'unstar', reason? }`.
- Plan 05-08 (Tickets screen) can invoke `tickets-update` with `{ ticket_id, patch: { status?, outcome?, resolution_note?, note? } }`; estimate close needs status `closed` plus outcome and non-empty resolution_note (SQL-enforced), and agents can update only their assigned tickets (SQL-enforced `forbidden_actor` -> 403 `forbidden`).
- Plan 05-09 deploys both thin entries with `--no-verify-jwt`; no contract mismatches were discovered against migration 013 signatures, the shared adapters or the UI spec.
- STATE/ROADMAP/REQUIREMENTS tracking is intentionally left to the orchestrator.

## Self-Check: PASSED

- FOUND: supabase/functions/_shared/call-review-handler.ts
- FOUND: supabase/functions/_shared/tickets-handler.ts
- FOUND: supabase/functions/call-review/index.ts
- FOUND: supabase/functions/tickets-update/index.ts
- FOUND: tests/phase5-call-review-tickets.test.mjs
- FOUND: 524858b
- FOUND: fefc55b
- FOUND: c6bd140
- `node --test tests/phase5-call-review-tickets.test.mjs` -> 29 pass, 0 fail, 0 skipped

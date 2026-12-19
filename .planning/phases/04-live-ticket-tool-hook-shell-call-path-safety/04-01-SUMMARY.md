---
phase: 04-live-ticket-tool-hook-shell-call-path-safety
plan: 01
subsystem: edge-functions
tags: [supabase, postgres, plpgsql, edge-functions, deno, typescript, idempotency, live-call, security, privacy]
requires:
  - phase: 01-day-0-setup-secure-schema-seed-foundation
    provides: Settings/contacts/tickets/ticket_events/calls/tool_requests schema, ticket_requests_idempotency_key unique index, service-role-only write grants, RLS policies and masked views
  - phase: 03-atomic-post-call-pipeline-call-recording
    provides: Shared constantTimeEqualString/safeLog/redactPii, normalisePhoneE164, ticketPriority, apply_inbound_result ticket link via tool_requests.response->>'ticket_id', thin Deno entry conventions
provides:
  - "supabase/migrations/012_live_call.sql - re-runnable SECURITY DEFINER apply_ticket_tool and caller_context_bundle RPCs (service-role-only execute, pinned empty search_path), security_invoker v_review_block_suggestions view and idempotent lookup indexes"
  - "supabase/functions/_shared/tool-request.ts - pure create_ticket normaliser, stableStringify, SHA-256 args digest and exact reply/timeout constants"
  - "supabase/functions/_shared/live-tool-handler.ts - injected-store create_ticket HTTP handler with x-tool-secret constant-time auth, lite instant reply with zero store calls, 2.5 s timeout race, one-RPC on path and always-calm 200 fallback with no error key"
  - "supabase/functions/_shared/live-store-supabase.ts - injected-client adapter over apply_ticket_tool and caller_context_bundle RPCs with allowlisted results and redactPii-sanitised errors"
  - "supabase/functions/live-call/index.ts - thin live-call Deno Edge entry (pinned supabase-js 2.120.1, env names only, tool-create-ticket and auth-free constant warm routes, --no-verify-jwt deployment note)"
  - "supabase/tests/phase4_verification.sql - rolled-back synthetic verification for 012 functions, idempotency, merge/reopen/SLA, caller context bundle, review view and grants"
  - "tests/phase4-ticket-tool.test.mjs, tests/phase4-live-store.test.mjs, tests/phase4-live-entries.test.mjs, tests/phase4-migration-static.test.mjs - 34 zero-dependency tests"
affects: [phase-04-plan-02, phase-04-plan-03, phase-04-plan-04, phase-05, phase-08]

actuals:
  tokens: 33782
  tasks: 3
  commits: 3
  plan_head_before: 7be09ba1d53aa3ec3a74df160eade9862fea3203
  plan_head_after: 0be6ab5a9eb15c946fb32c4e6405b63348ca584f

tech-stack:
  added: []
  patterns:
    - "One atomic ticket-tool transaction: pg_advisory_xact_lock(hashtextextended(tool:interaction_id:args_digest)), stored-response replay with duplicate=true, unique (interaction_id, tool, args_digest) backstop"
    - "Pure erasable TypeScript tool contract: call-context caller identity via normalisePhoneE164, ticketPriority imported unchanged from ticket-rules.ts, stableStringify + Web Crypto SHA-256 digest excluding interaction_id"
    - "Injected-store live HTTP handler: x-tool-secret constant-time auth, lite mode zero store calls, Promise.race timeout 2500 ms inside Sarvam 3000 ms Max wait, always HTTP 200 calm fallback with no error key, PII-free safeLog fields"
    - "Thin Deno live-call entry: pinned npm:@supabase/supabase-js@2.120.1, Deno.env.get names only, constant misconfigured 500 guard, auth-free constant warm route, --no-verify-jwt with header auth"
    - "Rolled-back verification SQL: single BEGIN ... ROLLBACK with dynamic EXECUTE inside DO blocks, synthetic +9190000000xx data and PASS NOTICEs"

key-files:
  created:
    - supabase/migrations/012_live_call.sql
    - supabase/functions/_shared/tool-request.ts
    - supabase/functions/_shared/live-tool-handler.ts
    - supabase/functions/_shared/live-store-supabase.ts
    - supabase/functions/live-call/index.ts
    - supabase/tests/phase4_verification.sql
    - tests/phase4-ticket-tool.test.mjs
    - tests/phase4-live-store.test.mjs
    - tests/phase4-live-entries.test.mjs
    - tests/phase4-migration-static.test.mjs
  modified: []

key-decisions:
  - "create_ticket remains the only mid-call tool; migration 012 rejects any other tool name, and no branch/price lookup, callback tool, on-end hook or scheduling is added (Phase 8 owns job scheduling)."
  - "apply_ticket_tool resolves caller identity only from a valid E.164 caller_number in normalised call context; blank/withheld callers create no contact and leave contact_id NULL for the post-call pipeline to link."
  - "Idempotency combines an advisory xact lock on interaction_id/tool/args_digest with the 005 unique index and returns the stored response plus duplicate:true; a repeat creates no second ticket, ticket_event or tool_requests row."
  - "Ticket priority comes from the shared Phase 2 ticketPriority table (never returns low); urgency/sentiment are normalised into args and the digest covers stable normalised args excluding interaction_id."
  - "The handler never returns an error shape on a 200 tool response and never errors to the agent: malformed JSON/args, store failures/throws and timeout all return HTTP 200 calm fallback wording; lite mode answers immediately with zero store calls; 401/405/500 only cover auth/method/misconfiguration."
  - "caller_context_bundle returns exactly contact, open_ticket, business_hours, holidays, staff_directory (active only) and settings (transfer_enabled, timezone), tolerating NULL/blank/unknown phones."
  - "v_review_block_suggestions is security_invoker with SELECT only to authenticated (anon revoked); viewers receive zero rows through base calls RLS while authenticated non-viewers see unmasked phone_e164 and Phase 5 owns role-aware UI masking."
  - "The live-call entry is thin wiring over tested shared modules with exactly the env names SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, TOOL_SECRET and TICKET_TOOL_MODE; deployment uses --no-verify-jwt because Sarvam sends no Supabase JWT and auth is the x-tool-secret header."

patterns-established:
  - "Atomic tool RPC: advisory lock + stored response replay + single tool_requests audit row with response shape compatible with Phase 3 apply_inbound_result linking"
  - "Handler failure containment: outer try/catch, timeout race, calm 200 fallback with no error key, no PII/secrets in logs or responses"
  - "Thin Deno entry wiring: pinned supabase-js, env names only, constant 500 misconfigured guard, auth-free warm route, route suffix matching"

requirements-completed: [LIVE-01, LIVE-02, LIVE-04, LIVE-06, OPS-05]

coverage:
  - id: D1
    description: "Migration 012 apply_ticket_tool, caller_context_bundle and v_review_block_suggestions with service-role-only SECURITY DEFINER functions, pinned search_path, security_invoker view and idempotent indexes"
    requirement: "LIVE-02"
    verification:
      - kind: unit
        ref: "node --test tests/phase4-migration-static.test.mjs (6 tests passing)"
        status: pass
    human_judgment: true
    rationale: "The migration is statically verified and the rolled-back verification SQL is authored; applying 012 on hosted Supabase and running phase4_verification.sql remains the Plan 04-04 hosted checkpoint."
  - id: D2
    description: "Pure create_ticket normaliser/digest contract plus HTTP handler: secret-header auth, lite zero-DB reply, one-RPC on path, 2.5 s timeout race, always-calm 200 fallback with no error key, PII-free logs"
    requirement: "LIVE-01"
    verification:
      - kind: unit
        ref: "node --test tests/phase4-ticket-tool.test.mjs (17 tests passing)"
        status: pass
    human_judgment: false
  - id: D3
    description: "Supabase live store adapter over apply_ticket_tool/caller_context_bundle RPCs and thin live-call Deno entry with pinned supabase-js, env names only, tool-create-ticket and auth-free warm routes"
    requirement: "LIVE-04"
    verification:
      - kind: unit
        ref: "node --test tests/phase4-live-store.test.mjs tests/phase4-live-entries.test.mjs (11 tests passing)"
        status: pass
    human_judgment: false
  - id: D4
    description: "Rolled-back synthetic phase4_verification.sql covering 012 security/grants, create/duplicate/withheld/SLA/merge/reopen, caller context bundle and >10-per-IST-day review view"
    requirement: "OPS-05"
    verification:
      - kind: unit
        ref: "node --test tests/phase4-migration-static.test.mjs (verification SQL structure and bare-DDL scanner passing)"
        status: pass
    human_judgment: true
    rationale: "The verification script must be run manually in the Supabase SQL Editor after pasting 012 (Plan 04-04 hosted checkpoint); it has not been executed against hosted Postgres yet."

duration: 121min
completed: 2026-12-19
status: complete
---

# Phase 4 Plan 01: Live Ticket Tool Tracer Slice Summary

**Atomic idempotent `apply_ticket_tool` RPC, pure `create_ticket` normaliser/digest, secret-authenticated always-calm live handler, thin `live-call` entry and rolled-back Phase 4 verification SQL**

## Performance

- **Duration:** 121 min
- **Started:** 2026-12-19T08:34:41Z
- **Completed:** 2026-12-19T10:36:11Z
- **Tasks:** 3
- **Files modified:** 10 created (0 modified)

## Accomplishments

- Added re-runnable migration `012_live_call.sql` defining SECURITY DEFINER `apply_ticket_tool` (one atomic transaction, advisory lock on `interaction_id:tool:args_digest`, stored-response replay with `duplicate:true`, contact resolution only from a valid E.164 caller number, `source='tool'` ticket with null `source_call_id`, validated type/priority, 12 allowlisted detail fields, SLA-based `due_at`, merge/reopen when `merge_tickets_hours` is set, one `tool_requests` row with Phase 3-compatible `ticket_id`/`ticket_number`/`reply`), `caller_context_bundle` and `security_invoker` `v_review_block_suggestions`, plus idempotent lookup indexes and service-role-only/authenticated-read grants.
- Added pure `tool-request.ts` (no Node/env/I/O) exporting exact reply/timeout constants, `normaliseTicketArguments`, `stableStringify` and `computeArgsDigest`; it reuses Phase 2 `ticketPriority` and shared `normalisePhoneE164` and never reads spoken fields for caller identity.
- Added `live-tool-handler.ts` with constant-time `x-tool-secret` auth (via Phase 3 `constantTimeEqualString`), lite mode replying instantly with zero store calls, `on` mode making exactly one `store.applyTicketTool` call inside a 2500 ms `Promise.race` timeout, and an always HTTP 200 calm fallback with no `error` key on malformed input, store failure, throw or timeout.
- Added the injected-client `live-store-supabase.ts` adapter using only `apply_ticket_tool` and `caller_context_bundle` RPCs with allowlisted response fields and `redactPii`-sanitised errors, and the thin `live-call` Deno entry with pinned `npm:@supabase/supabase-js@2.120.1`, env names only, constant misconfigured 500 guard, `/tool-create-ticket`, and auth-free constant GET/HEAD `/warm`.
- Added rolled-back synthetic `phase4_verification.sql` (single `begin; ... rollback;`, dynamic EXECUTE inside DO blocks, `+9190000000xx` phones only) covering object security/grants, tool create/duplicate/new-key/rejected calls/withheld/SLA/merge/reopen/priority raise/event dedupe, `caller_context_bundle` known/unknown/null phones and the >10-per-IST-day review view boundary; added 34 zero-dependency tests across four test files (all passing; full suite 289/289 green).

## Task Commits

Each task was committed atomically:

1. **Task 1: Tracer slice — migration 012, pure create_ticket contract and handler** - `6e9f6e6` (feat)
2. **Task 2: Supabase live store adapter and thin live-call Deno entry with warm route** - `ecd3185` (feat)
3. **Task 3: Rolled-back Phase 4 verification SQL and migration static tests** - `0be6ab5` (test)

**Plan metadata:** `docs(04-01): complete live ticket tool plan` (committed after this SUMMARY)

_Note: Task 1 was `type="tracer"`; its automated verify was re-run and passed before expansion (end-of-phase interactive mode, automated-only verify — no checkpoint synthesized)._

## Files Created/Modified

- `supabase/migrations/012_live_call.sql` - New re-runnable migration 012: `apply_ticket_tool`, `caller_context_bundle`, `v_review_block_suggestions`, `calls_phone_day_idx`, `tickets_contact_open_idx`, function/view grants.
- `supabase/functions/_shared/tool-request.ts` - Pure create_ticket normaliser, `stableStringify`, SHA-256 args digest and exact constants.
- `supabase/functions/_shared/live-tool-handler.ts` - Injected-store `createTicketToolHandler` (auth, lite, timeout race, calm fallback, PII-free logging).
- `supabase/functions/_shared/live-store-supabase.ts` - Injected-client `createSupabaseLiveStore` adapter over the two 012 RPCs.
- `supabase/functions/live-call/index.ts` - Thin Deno Edge entry: tool route, auth-free warm route, 404 otherwise, constant misconfigured guard.
- `supabase/tests/phase4_verification.sql` - NOT-a-migration rolled-back synthetic verification script for 012.
- `tests/phase4-ticket-tool.test.mjs` - 17 tests for normaliser/digest/handler/auth/lite/fallback/timeout/no-PII/static purity.
- `tests/phase4-live-store.test.mjs` - 6 fake-client adapter tests and static source assertions.
- `tests/phase4-live-entries.test.mjs` - 5 static source assertions on the `live-call` entry.
- `tests/phase4-migration-static.test.mjs` - 6 static contract tests for 012 and the verification SQL.

## Decisions Made

- `create_ticket` remains the only mid-call tool; unsupported tool names raise `unsupported_tool`; no scheduling, alerting, reconcile or UI surface was added.
- Repeat calls on the same `(interaction_id, tool, args_digest)` return the stored response with `duplicate:true` and create nothing; the advisory lock serialises concurrent same-key calls with the 005 unique index as backstop.
- Withheld/blank callers create a tool ticket with `contact_id NULL` and no anonymous contact row; the post-call pipeline links the ticket later.
- Handler 200 tool responses never contain an `error` key or PII/secrets; lite mode performs zero store calls; the 2500 ms timeout sits inside Sarvam's 3000 ms Max wait.
- The review view stays `security_invoker` and exposes unmasked `phone_e164` to authenticated non-viewers only; Phase 5 owns role-aware UI masking and no RLS policy changed.
- The `live-call` entry uses exactly `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `TOOL_SECRET` and optional `TICKET_TOOL_MODE`; Plan 04-02 can add `START_HOOK_MODE` and `/caller-context` to the same entry without breaking the static tests.

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered

- Background orchestration committed Phase 3 docs/state commits (`f665de0`, `7be09ba`, `54e41d1`) on `main` between plan start and task commits. No source overlap occurred; task commits were staged file-by-file and `actuals.plan_head_before`/`plan_head_after` bound the three contiguous plan task commits (`7be09ba..0be6ab5`).
- During Task 1 test authoring, one fixture used the wrong Indian trunk-prefix form (`091...`); the fixture was corrected to the shared normaliser's supported `0` + 10-digit form (`09000000001`) and all tests passed before commit. No implementation change was needed.

## User Setup Required

None for local execution. Hosted apply for the Plan 04-04 checkpoint (NOT performed by this executor):

- Paste `supabase/migrations/012_live_call.sql` in the Supabase SQL Editor after 011, then run `supabase/tests/phase4_verification.sql` (rolled back; expect PASS notices) — also on the Mumbai production project when created.
- Deploy `supabase/functions/live-call` with JWT verification disabled (`--no-verify-jwt`) and set the Edge secrets `TOOL_SECRET` and optional `TICKET_TOOL_MODE` (`on` default / `lite`); existing `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are already required.
- Real Sarvam staging/live test calls (wrong secret, slow endpoint, endpoint down, duplicate call, tool + webhook both create a ticket) remain pending with the Phase 2 Vobiz number/deployment and are owned by Plan 04-04/checkpoint; no provider facts were fabricated.

## Threat Flags

None beyond the plan's `<threat_model>` (all T-4-01..T-4-05 mitigations implemented and tested: constant-time secret auth with zero-call 401s, advisory-lock + digest idempotency, PII-free 200 responses/logs, one-store-call timeout/lite zero-DB path, SECURITY DEFINER pinned functions and security_invoker view grants).

## Next Phase Readiness

- Ready for Plan 04-02: `caller_context_bundle` exists with the exact six-key bundle and active-only staff filter; the `live-call` entry is structured so `/caller-context` and `START_HOOK_MODE` can be added without changing existing env/tool/warm behaviour.
- Ready for Plan 04-04 hosted checkpoint: apply 012 and run `phase4_verification.sql`, deploy `live-call`, set `TOOL_SECRET`/`TICKET_TOOL_MODE`, then run the failure drills and duplicate tool+webhook test on real test calls.
- Local verification: `node --test tests/phase4-ticket-tool.test.mjs tests/phase4-live-store.test.mjs tests/phase4-live-entries.test.mjs tests/phase4-migration-static.test.mjs` = 34 pass; full `tests/*.test.mjs` suite = 289 pass.

---
*Phase: 04-live-ticket-tool-hook-shell-call-path-safety*
*Completed: 2026-12-19*

## Self-Check: PASSED

- All 10 created files exist on disk (verified with file existence checks).
- All 3 task commits (`6e9f6e6`, `ecd3185`, `0be6ab5`) are ancestors of HEAD.
- Local verification: Phase 4 tests 34/34 pass; full `tests/*.test.mjs` suite 289/289 pass.

---
phase: 04-live-ticket-tool-hook-shell-call-path-safety
plan: 02
subsystem: edge-functions
tags: [supabase, edge-functions, deno, typescript, start-hook, caller-context, keep-warm, review-list, privacy, security]
requires:
  - phase: 04-live-ticket-tool-hook-shell-call-path-safety
    plan: 01
    provides: Migration 012 caller_context_bundle RPC and v_review_block_suggestions view, LiveCallStore port, shared constantTimeEqualString/safeLog/redactPii/normalisePhoneE164/istDateFromTimestamp, thin live-call entry with tool-create-ticket and auth-free /warm routes
provides:
  - "supabase/functions/_shared/caller-context.ts - pure nine-variable evaluator: CALLER_CONTEXT_VARIABLE_NAMES, EMPTY_CALLER_CONTEXT, IST business status from hours/holidays, rank-ordered rota transfer gating, blocked/VIP/open-ticket/last-summary formatting"
  - "supabase/functions/_shared/live-hook-handler.ts - caller-context HTTP handler: x-tool-secret constant-time auth, off/lite zero-DB instant safe defaults without reading the body, full single-RPC call with HOOK_TIMEOUT_MS 3000 timeout and safe-default fallback, always HTTP 200 for authorized requests"
  - "supabase/functions/live-call/index.ts - adds /caller-context route and optional START_HOOK_MODE env (off default, lite, full) over the same store; tool route and auth-free constant /warm preserved"
  - "supabase/functions/_shared/keep-warm.ts and supabase/functions/keep-warm/index.ts - CRON_SECRET-authenticated keep-warm handler and thin Deno entry pinging live-call's auth-free /warm route with timeout and latency-only summary"
  - "supabase/functions/_shared/review-list.ts - CALLER-04 findFrequentCallers >10 inbound calls per caller per IST day helper matching v_review_block_suggestions"
  - "tests/phase4-caller-context.test.mjs, tests/phase4-keep-warm.test.mjs, tests/phase4-review-list.test.mjs - 45 zero-dependency tests"
affects: [phase-04-plan-03, phase-04-plan-04, phase-05, phase-08]

actuals:
  tokens: 23045
  tasks: 3
  commits: 4

tech-stack:
  added: []
  patterns:
    - "Pure erasable-TS caller-context evaluator: exact nine ordered variables, IST (UTC+05:30) business status conservative (empty hours -> unknown, holiday precedence, closed flag, overnight windows), rota transfer only when transfers enabled and not closed/holiday/blocked with active day/time row, lowest rank + name/phone tie-break"
    - "Hook handler failure containment: constant-time x-tool-secret auth before body/store work; off/lite return frozen nine-key safe defaults with zero store calls and no body read; full extracts call-context phone only, one store call inside injectable timeout race, safe-default 200 on every failure with no error key"
    - "Thin live-call entry route suffix dispatch with exact five env names (SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, TOOL_SECRET, TICKET_TOOL_MODE, START_HOOK_MODE) and shared store instance"
    - "Keep-warm single GET to fixed injected https live warm URL under AbortController + timeout race; response/logs carry only live_ok/live_status/latency_ms; scheduling left to Phase 8 JOB-10"
    - "Frequent-caller review helper reuses istDateFromTimestamp from wallet.ts; strictly >10 per caller per IST day; deterministic sorted fresh objects; 012 view parity asserted statically"

key-files:
  created:
    - supabase/functions/_shared/caller-context.ts
    - supabase/functions/_shared/live-hook-handler.ts
    - supabase/functions/_shared/keep-warm.ts
    - supabase/functions/_shared/review-list.ts
    - supabase/functions/keep-warm/index.ts
    - tests/phase4-caller-context.test.mjs
    - tests/phase4-keep-warm.test.mjs
    - tests/phase4-review-list.test.mjs
  modified:
    - supabase/functions/live-call/index.ts

key-decisions:
  - "START_HOOK_MODE is an optional Edge endpoint switch defaulting to off when absent/blank; invalid values return the constant 500 server_misconfigured guard. Launch stays hook-off and attaching the hook remains a committed agent-version change (LIVE-07)."
  - "off/lite hook modes return EMPTY_CALLER_CONTEXT (exactly the nine safe defaults) immediately after x-tool-secret auth with zero store calls and without reading the request body; full mode makes exactly one caller_context_bundle RPC inside a 3000 ms timeout race."
  - "Full-mode caller identity is read only from call-context fields user_phone_number, caller_number, user_identifier (first non-empty string, normalised via normalisePhoneE164); spoken/phone fields are never identity."
  - "business_status is conservative: empty business_hours always unknown (even with holidays); holiday dates win over open rows; missing today's IST day row or open/close times -> unknown; closed flag wins; overnight windows supported when close < open."
  - "transfer_available is yes with a normalised E.164 transfer_number only when settings.transfer_enabled is true, status is not closed/holiday, the contact is not blocked and an active staff_directory row covers the current IST day/time with from inclusive/to exclusive, lowest rank winning with deterministic name/phone tie-break."
  - "contact.is_vip is read from the bundle but never emitted as a variable; output objects always have exactly the nine documented keys in CALLER_CONTEXT_VARIABLE_NAMES order."
  - "formatOpenTicket accepts numeric ticket numbers and already-formatted T-#### strings from caller_context_bundle; summary whitespace is collapsed and truncated to 120 chars with no suffix when blank."
  - "Keep-warm entry derives <SUPABASE_URL>/functions/v1/live-call/warm from the two env names only and delegates to createKeepWarmHandler; it is deployed without a Supabase client import and with JWT verification disabled. pg_cron scheduling, job_runs and alerting are explicitly deferred to Phase 8 JOB-10."
  - "Review-list helper and the security_invoker view return the stored phone to authenticated non-viewers (viewers get zero rows through base calls RLS); Phase 5 role-aware rendering owns any UI masking and no RLS policy is changed."

patterns-established:
  - "Hook-variable safe-default fallback: every authorized request responds HTTP 200; errors/timeouts/malformed JSON/bad bundles return the frozen nine-key EMPTY_CALLER_CONTEXT with no error key"
  - "AbortController + timeout race in keep-warm so a hung live route cannot hang the cron caller; summary-only logging/response"
  - "Static source assertions as part of Node test suites: env-name allowlists, forbidden tokens, synthetic-only phone fixtures and secret-shape scans"

requirements-completed: [LIVE-05, LIVE-06, CALLER-04, JOB-01, OPS-05]

coverage:
  - id: D1
    description: "Pure caller-context evaluator and start-hook handler: nine variables, IST business status, rota transfer gating, blocked/VIP/open-ticket formatting, off/lite zero-DB paths, full single-RPC timeout fallback, and live-call /caller-context route with START_HOOK_MODE"
    requirement: "LIVE-05"
    verification:
      - kind: unit
        ref: "node --test tests/phase4-caller-context.test.mjs (20 tests passing)"
        status: pass
    human_judgment: false
  - id: D2
    description: "Keep-warm handler and thin keep-warm Deno entry authenticating with constant-time x-cron-secret, pinging the auth-free live /warm route once with timeout, and returning only live_ok/live_status/latency_ms"
    requirement: "JOB-01"
    verification:
      - kind: unit
        ref: "node --test tests/phase4-keep-warm.test.mjs (12 tests passing)"
        status: pass
    human_judgment: false
  - id: D3
    description: "Review-list helper findFrequentCallers flagging strictly >10 inbound calls per caller per Asia/Kolkata day using istDateFromTimestamp, matching v_review_block_suggestions and excluding outbound/withheld/invalid rows"
    requirement: "CALLER-04"
    verification:
      - kind: unit
        ref: "node --test tests/phase4-review-list.test.mjs (13 tests passing)"
        status: pass
    human_judgment: false

duration: 15min
completed: 2026-12-19
status: complete
---

# Phase 4 Plan 02: Hook Shell, Keep-Warm and Review-List Helper Summary

**Nine-variable caller-context hook shell (off/lite/full) with zero-DB lite defaults and one-round-trip full context, CRON_SECRET keep-warm endpoint pinging the auth-free live warm route, and a >10-calls-per-IST-day review-list helper matching the 012 view**

## Performance

- **Duration:** ~15 min
- **Started:** 2026-12-19T10:40:00Z
- **Completed:** 2026-12-19T10:55:00Z
- **Tasks:** 3
- **Files modified:** 9 (8 created, 1 modified)

## Accomplishments

- Pure `caller-context.ts` evaluator producing exactly the nine ordered hook variables with conservative IST business status, rank-ordered rota transfer selection, blocked/VIP/open-ticket/last-summary context, exact nine-key output, and no mutation.
- `live-hook-handler.ts` with constant-time `x-tool-secret` auth, instant `off`/`lite` safe defaults with zero store calls and no body read, and `full` mode making one `caller_context_bundle` RPC inside a 3000 ms timeout race with safe-default 200 fallback on any error.
- Extended `live-call/index.ts` (not rewritten) to route `/tool-create-ticket`, `/caller-context` and auth-free constant GET/HEAD `/warm`, adding only `START_HOOK_MODE` (default `off`) to the existing env-name set.
- `keep-warm.ts` handler and `keep-warm/index.ts` thin Deno entry: constant-time `x-cron-secret` auth, one GET to the injected auth-free live `/warm` URL under AbortController timeout, latency/live_ok summary only, no URL/secret leakage, no pg_cron schedule or Phase 8 job bookkeeping.
- `review-list.ts` `findFrequentCallers` strictly >10 inbound calls per caller per IST day reusing `istDateFromTimestamp`, deterministic sorted fresh rows, view parity asserted against migration 012 and `phase4_verification.sql`.

## Task Commits

Each task was committed atomically (exact paths only; plan 04-03 ran concurrently):

1. **Task 1: Caller-context evaluator, hook handler and live-call route** - `655ffce` (feat)
2. **Task 2: Keep-warm handler, thin cron entry and warm-route tests** - `d1c7e2e` (feat)
3. **Task 3: Review-list >10/day helper and view parity tests** - `9221a08` (feat)
4. **Test hygiene (Task 1 test comment)** - `058bffb` (test)

**Plan metadata:** `docs(04-02): complete hook shell keep-warm review-list plan` (this SUMMARY commit)

_Note: Task 3's static synthetic-phone scan matched a partial phone prefix in a Task 1 test comment; the comment was cleaned up in the small test-only commit `058bffb` before the Task 3 commit._

## Files Created/Modified

- `supabase/functions/_shared/caller-context.ts` - pure nine-variable evaluator, IST parts helper, `computeBusinessStatus`, `selectRotaTransfer`, `formatOpenTicket`, `buildCallerContextVariables`
- `supabase/functions/_shared/live-hook-handler.ts` - `HOOK_TIMEOUT_MS = 3000`, `createCallerContextHandler` with auth, off/lite zero-DB, full single store call + timeout fallback
- `supabase/functions/_shared/keep-warm.ts` - `KEEP_WARM_TIMEOUT_MS = 3000`, `createKeepWarmHandler` with constant-time cron auth, one GET, AbortController timeout, latency summary
- `supabase/functions/_shared/review-list.ts` - `REVIEW_BLOCK_THRESHOLD = 10`, `findFrequentCallers` reusing `istDateFromTimestamp`
- `supabase/functions/live-call/index.ts` - added `/caller-context` route, `START_HOOK_MODE` env switch and shared `store` wiring (existing tool and `/warm` routes preserved)
- `supabase/functions/keep-warm/index.ts` - thin Deno entry reading only `SUPABASE_URL` and `CRON_SECRET`, building the live `/warm` URL and delegating to the handler
- `tests/phase4-caller-context.test.mjs` - 20 tests: evaluator states/boundaries, rota gates, ticket formatting, exact nine keys/no `is_vip`, handler auth/modes/timeout/fallback/PII logs, static source assertions
- `tests/phase4-keep-warm.test.mjs` - 12 tests: handler auth/method/timeout/fetch semantics/leakage, entry env/forbidden-token assertions, live-call `/warm` branch static check
- `tests/phase4-review-list.test.mjs` - 13 tests: threshold boundary, IST midnight, multi-day, outbound/withheld/invalid filtering, deterministic sorting, 012 view parity, synthetic-PII/secret static scan

## Decisions Made

- `START_HOOK_MODE` defaults to `off` when absent/blank; only `off`/`lite`/`full` are valid, otherwise the entry serves the constant 500 misconfigured guard. Launch stays hook-off; attaching the hook is a committed agent-version change (LIVE-07).
- `off`/`lite` return `EMPTY_CALLER_CONTEXT` (nine safe defaults) after auth with zero store calls and no body read; `full` does exactly one `caller_context_bundle` RPC inside a 3000 ms timeout race and returns safe defaults with no error key on any failure.
- Caller identity in full mode comes only from call-context fields (`user_phone_number`, `caller_number`, `user_identifier`) normalised with `normalisePhoneE164`; spoken fields are ignored.
- Business status is conservative (empty hours -> unknown even with a holiday; holiday wins; missing today's IST row or times -> unknown; closed flag; overnight windows). Transfer is enabled only when `transfer_enabled === true`, status not closed/holiday, caller not blocked and an active rota row matches the IST day/time window; lowest rank wins with deterministic name/phone tie-break. `is_vip` is read but never emitted.
- Ticket formatting accepts both numeric numbers and already-formatted `T-####` strings from the 012 bundle; summary whitespace is collapsed and capped at 120 chars.
- Keep-warm entry pings `<SUPABASE_URL>/functions/v1/live-call/warm` derived from its two env names; no Supabase client import, no logging/fetch in the entry, and no scheduling/job_runs/alerting in Phase 4 (Phase 8 JOB-10).
- Review-list helper matches `v_review_block_suggestions` (>10 strictly, inbound non-null phone, IST day via `istDateFromTimestamp`); the view returns the stored phone to authenticated non-viewers (viewers get zero rows through base calls RLS) and Phase 5 role-aware rendering owns UI masking — no policy change.

## Deviations from Plan

None functional - plan executed as written. One test-only hygiene commit (`058bffb`) updated a fixture comment in `tests/phase4-caller-context.test.mjs` so the Task 3 synthetic-phone static scan does not match a partial prefix literal; no production code changed.

## Issues Encountered

- Initial evaluator tests assumed an overnight rota/hours row applies on the following calendar day; per the plan rule the row is matched against today's IST `day_of_week`, so Saturday with no row correctly yields `unknown`. Test fixtures were corrected (Friday 01:00/23:00 open, Friday 02:00 closed).
- `hookRequest` test helper default-parameter behavior treated an explicit `undefined` secret as the default valid secret; the missing-header case now uses `null`. No handler change needed.
- Plan 04-03 ran concurrently on `main`: only exact task paths were staged/committed via `git commit --only`, and no 04-03 files or migrations 001–012 were touched.

## User Setup Required

None - no external service configuration required for local tests. Orchestrator owns hosted redeploy steps:

- Redeploy `live-call` (with `--no-verify-jwt`); env names now include optional `START_HOOK_MODE` (default `off` when unset; existing `TOOL_SECRET` and `TICKET_TOOL_MODE` unchanged).
- Deploy new `keep-warm` function (JWT verification disabled); it reads only `SUPABASE_URL` and existing Edge secret `CRON_SECRET`. No pg_cron schedule is created in Phase 4.
- Plan 04-04 owns hosted mode-switch/keep-warm verification.

## Next Phase Readiness

- Hook shell, keep-warm endpoint and review-list helper are implemented and covered by 45 new local tests; existing 04-01 Phase 4 tests (34) and full local suite (356 tests) remain green, with zero npm dependencies.
- Provider-dependent items remain open/pending and were not fabricated: real Sarvam start-hook schema/timing (S10/PU-06), Vobiz number/deployment facts, and real-call observations remain for later hosted/staging verification.
- No pg_cron schedule, Phase 5 UI/editors/callbacks/transfers, or extra hook variables were introduced; no migrations were modified.

---

## Self-Check: PASSED

- All nine plan files exist on disk (verified with `Test-Path` / `FOUND` output).
- Task commits verified as ancestors of HEAD: `655ffce`, `d1c7e2e`, `058bffb`, `9221a08`.
- Verification commands exited 0: `node --test tests/phase4-caller-context.test.mjs tests/phase4-keep-warm.test.mjs tests/phase4-review-list.test.mjs` (45 pass), `node --test tests` (356 pass, 0 fail).

*Phase: 04-live-ticket-tool-hook-shell-call-path-safety*
*Completed: 2026-12-19*

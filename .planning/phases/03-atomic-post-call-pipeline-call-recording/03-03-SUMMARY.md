---
phase: 03-atomic-post-call-pipeline-call-recording
plan: 03
subsystem: edge-functions
tags: [supabase-edge-functions, deno, webhook, hmac, retry, grpc-rpc, privacy, idempotency, typescript]
requires:
  - phase: 03-atomic-post-call-pipeline-call-recording
    plan: 01
    provides: Shared Plan 03-01 modules (webhook-signature, phone, privacy, scoring, wallet, quote-check, callback-time, inbound-payload) and shared safe logging
  - phase: 03-atomic-post-call-pipeline-call-recording
    plan: 02
    provides: Migration 011 apply_inbound_result, mark_webhook_event_failed and mark_webhook_event_ignored RPCs with exact p_event_id/p_result/p_error/p_reason parameters
provides:
  - "supabase/functions/_shared/webhook-processor.ts - injected-store webhook and retry HTTP handlers (401 before DB, raw-save-first, duplicate 200, 500 only on raw-save failure, 200 + failed marking on apply failure, unknown-deployment ignore, CRON_SECRET constant-time retry reprocessor)"
  - "supabase/functions/_shared/webhook-store-supabase.ts - injected-client Supabase WebhookStore adapter (webhook_events insert with 23505 duplicate mapping, allowlisted context reads, apply/failed/ignored RPCs, merged retry candidate query)"
  - "supabase/functions/webhook-sarvam/index.ts - thin Deno Edge entry (pinned supabase-js 2.120.1, env names only, Deno.serve, no JWT check)"
  - "supabase/functions/retry-events/index.ts - thin Deno Edge entry (pinned supabase-js 2.120.1, env names only, Deno.serve, CRON_SECRET header auth, no Phase 8 scheduling)"
  - "tests/phase3-webhook-handler.test.mjs - 20 mocked-store handler tests"
  - "tests/phase3-webhook-store.test.mjs - 14 fake-client adapter tests"
  - "tests/phase3-edge-entries.test.mjs - 6 static source assertions"
affects: [phase-03-plan-04, phase-04, phase-08]

actuals:
  tokens: 22965
  tasks: 3
  commits: 3
  plan_head_before: b4f09fe5a89b61198c331d3bc0fe0bf64122bb53
  plan_head_after: 5b5c9b374a2b72c7566da5c9b049da17405ec2cd

tech-stack:
  added: []
  patterns:
    - "Injected-store HTTP processor core: Web-standard Request/Response only, no Node/Deno/env/network imports, reusable by retry-events now and Phase 8 reconcile later"
    - "Raw-save-first intake: verify HMAC signature over exact raw body bytes + 5-minute timestamp before any store call, insert webhook_events raw, 200 duplicate, 500 only on raw-save failure, 200 on apply failure with sanitised mark_webhook_event_failed"
    - "PII-safe failure/log contract: safeLog/redactPii with ids/states/counts only; error text through redactPii capped at 500 chars and defaulting to apply_failed"
    - "Supabase adapter as pure injected-client wrapper: only webhook_events direct insert plus the three service-role RPCs; allowlisted column reads; injectable now for stale-received cutoff"
    - "Thin Deno entries: pinned npm:@supabase/supabase-js@2.120.1 createClient, env names only, constant missing-config 500 guard, Deno.serve, webhook deployed --no-verify-jwt relying on HMAC"

key-files:
  created:
    - supabase/functions/_shared/webhook-processor.ts
    - supabase/functions/_shared/webhook-store-supabase.ts
    - supabase/functions/webhook-sarvam/index.ts
    - supabase/functions/retry-events/index.ts
    - tests/phase3-webhook-handler.test.mjs
    - tests/phase3-webhook-store.test.mjs
    - tests/phase3-edge-entries.test.mjs
  modified: []

key-decisions:
  - "Signature verification runs before JSON parsing, interaction-id extraction and any store call; the handler responds 401 with reason code only and never touches the database on bad/missing/expired/tampered signatures."
  - "Only raw-save failure (insert error/throw or non-finite id) returns 500; duplicate (source, interaction_id) returns 200 without apply; apply/RPC/context failures mark the event failed with a sanitised capped error and still return 200, matching Sarvam's undocumented auto-retry assumption."
  - "Unknown deployment (non-empty settings.deployment_id differing from a non-empty payload deployment_id) is marked ignored before contact/rates/catalog loads and returns 200; missing interaction_id or invalid JSON returns 400 with no database write."
  - "Retry handler authenticates with constant-time x-cron-secret compare, clamps the batch limit to 1-10, reprocesses sequentially, infers exhausted at stored tries 4 -> 5 and returns counts only; Phase 8 owns pg_cron scheduling, job_runs and alerting."
  - "Store adapter performs only one direct insert (webhook_events) and all pipeline writes through apply_inbound_result / mark_webhook_event_failed / mark_webhook_event_ignored; no logging and PII-sanitised error text."
  - "Both Deno entries are thin wiring around the tested handlers with a constant {ok:false,error:'server_misconfigured'} 500 guard when required env values are missing; no template interpolation of env values."

requirements-completed: [PIPE-01, PIPE-02, PIPE-03, PIPE-09, PIPE-11, TICKET-09, PRIV-01]

coverage:
  - id: D1
    description: "Injected-store webhook and retry HTTP processor core with 401-before-DB signature gate, raw-save-first/duplicate/500 semantics, normalisation context, failed marking, unknown-deployment ignore and CRON_SECRET retry reprocessing"
    requirement: "PIPE-01"
    verification:
      - kind: unit
        ref: "node --test tests/phase3-webhook-handler.test.mjs (20 tests passing)"
        status: pass
    human_judgment: false
  - id: D2
    description: "Supabase WebhookStore adapter over the injected client with webhook_events insert/23505 duplicate mapping, allowlisted reads, exact RPC parameter names and merged stale/failed retry candidate query"
    requirement: "PIPE-02"
    verification:
      - kind: unit
        ref: "node --test tests/phase3-webhook-store.test.mjs (14 tests passing)"
        status: pass
    human_judgment: false
  - id: D3
    description: "Thin Deno Edge entries webhook-sarvam and retry-events with pinned supabase-js 2.120.1, env names only, constant misconfigured guard, Deno.serve, no JWT check and no Phase 8 scheduling"
    requirement: "PIPE-11"
    verification:
      - kind: unit
        ref: "node --test tests/phase3-edge-entries.test.mjs (6 tests passing)"
        status: pass
    human_judgment: true
    rationale: "Static source assertions prove entry wiring/env names/no-secret-surface locally; actual Deno Edge deployment (--no-verify-jwt), Edge secret setup and a fixture signed delivery are part of the Plan 03-04 hosted checkpoint (no Deno runtime/network in this environment)."

duration: 24 min
completed: 2026-12-19
status: complete
---

# Phase 03 Plan 03: `webhook-sarvam` and `retry-events` Summary

**Signed Sarvam webhook intake and failure-recovery reprocessor: injected-store processor core (401 before DB, raw-save-first, 200 duplicate/apply-failure/ignore, 500 only raw-save), Supabase store adapter, thin Deno entries and 40 mocked/static tests passing**

## Performance

- **Duration:** 24 min
- **Started:** 2026-12-19T06:55:00Z
- **Completed:** 2026-12-19T07:19:10Z
- **Tasks:** 3/3 completed
- **Files created:** 7

## Accomplishments

- `supabase/functions/_shared/webhook-processor.ts`: exports `MAX_EVENT_TRIES = 5`, `RETRY_BATCH_LIMIT = 10`, `STALE_RECEIVED_SECONDS = 120`, `WEBHOOK_SOURCE = 'sarvam'`, the `WebhookStore` port, `constantTimeEqualString`, `sanitiseErrorText`, `processStoredEvent`, `createWebhookHandler` and `createRetryHandler`. Webhook flow verifies `Sarvam-Signature` over raw bytes + `Sarvam-Timestamp` before any store call (401 with reason code only), returns 400 on invalid JSON/non-object/missing `interaction_id`, inserts raw into `webhook_events` first (duplicate 200, raw-save failure 500 only), normalises with settings/contact/rates/confirmed catalog/repeat-caller context and calls `applyEvent`, marks failures with redacted capped error text while returning 200, and ignores unknown deployments with 200. Retry flow enforces `CRON_SECRET` constant-time header auth (missing env 500, bad header 401), clamps batches, reprocesses failed/stale-received events, counts `processed/failed/ignored/exhausted` only and leaves Phase 8 scheduling/alerting out.
- `supabase/functions/_shared/webhook-store-supabase.ts`: `createSupabaseWebhookStore(client, options?)` implements the port with the exact schema columns and migration 011 RPC parameter names (`p_event_id`, `p_result`, `p_error`, `p_reason`), maps unique violation `23505` to `{ duplicate: true }`, sanitises errors via `redactPii` (500-char cap; 200-char ignore reason), reads allowlisted settings/contact/rates/confirmed catalog columns, never writes pipeline tables directly, never logs, and merges failed plus stale-received candidates (injectable `now`) deduped and sorted by id then sliced to limit.
- `supabase/functions/webhook-sarvam/index.ts` and `supabase/functions/retry-events/index.ts`: thin Deno wiring using pinned `npm:@supabase/supabase-js@2.120.1`, `Deno.env.get` for the named Edge secrets only, a single constant `{ok:false,error:'server_misconfigured'}` 500 guard when required env values are absent, and `Deno.serve` delegating to the shared handlers. Webhook entry contains no JWT check and relies on the HMAC signature; retry entry contains no Phase 8 scheduling/job_runs/alerting tokens.
- Tests: `tests/phase3-webhook-handler.test.mjs` (20 tests), `tests/phase3-webhook-store.test.mjs` (14 tests) and `tests/phase3-edge-entries.test.mjs` (6 tests) run with `node --test` under zero dependencies with mocked/fake clients only — no network, DB or env file reads.

## Task Commits

1. **Task 1: Webhook and retry HTTP processor core with injected store** - `d5ec169` (feat)
2. **Task 2: Supabase store adapter for the webhook processor** - `52d1e85` (feat)
3. **Task 3: Deno Edge entries for webhook-sarvam and retry-events** - `5b5c9b3` (feat)

**Plan metadata:** committed separately as `docs(03-03): complete webhook and retry-events plan`

## Files Created/Modified

- `supabase/functions/_shared/webhook-processor.ts` - injected-store webhook and retry HTTP handlers, signature gate, failure semantics, normalisation context, sanitised failure text, constant-time compare
- `supabase/functions/_shared/webhook-store-supabase.ts` - injected-client Supabase `WebhookStore` adapter (raw insert + 3 RPCs + allowlisted reads + retry candidate query)
- `supabase/functions/webhook-sarvam/index.ts` - thin Deno entry for the public signed Sarvam webhook (`--no-verify-jwt` route)
- `supabase/functions/retry-events/index.ts` - thin Deno entry for the operator/cron retry reprocessor (`CRON_SECRET` header auth)
- `tests/phase3-webhook-handler.test.mjs` - mocked-store tests for all status paths, duplicate, sanitisation, masking, scoring context, unknown deployment, retry auth/batch/exhaustion/log hygiene/static source
- `tests/phase3-webhook-store.test.mjs` - fake-client tests for exact tables/columns/RPC args, 23505 mapping, sanitised errors, retry candidate queries/merge/cutoff and static source assertions
- `tests/phase3-edge-entries.test.mjs` - static assertions for both Deno entries (pinned import, env names, Deno.serve, no secrets/JWT/logs/direct reads, scope boundaries, constant guard)

## Verification

- `node --test tests/phase3-webhook-handler.test.mjs tests/phase3-webhook-store.test.mjs tests/phase3-edge-entries.test.mjs` → 40 tests, 40 pass, 0 fail.
- Per-task verifies: handler 20/20, store 14/14, entries 6/6.
- Proof points: 401 with zero store calls on missing/empty/malformed/wrong-secret/tampered-body/tampered-signature/expired/future/missing-timestamp signatures; 400 with zero store calls on invalid JSON/non-object/missing interaction_id; 405 on non-POST; 500 misconfigured when secrets are absent; duplicate returns `{ok:true,duplicate:true}` with only `insertRawEvent` called; raw-save error/throw returns 500 `raw_save_failed` with no apply; apply failure/throw and settings/contact/rates/catalog failures return 200 `failed` with sanitised ≤500-char error and no PII; unknown deployment calls `markEventIgnored(42,'unknown_deployment')` and never applies; retry handler rejects missing/wrong/empty headers and malformed lengths, clamps limits, counts processed/failed/ignored/exhausted, and logs parseable safeLog JSON with no phone/secret/transcript/interaction-id text.
- No local Deno runtime/network/DB: actual Edge deployment, secret provisioning and a signed fixture delivery are the Plan 03-04 hosted checkpoint.

## Decisions Made

- Signature gate is first (after secret-presence and method checks) and returns only `{ok:false,error:'unauthorized',reason}`; parsed body is never touched for unauthorised requests.
- Raw-save failure is the only post-configuration 500; apply failures and context-load failures mark the event failed and return 200, because Sarvam auto-retry is undocumented.
- Unknown deployment is ignored before contact/rates/catalog reads and marked via `mark_webhook_event_ignored`; `settings.deployment_id` empty/null means accept all deployments.
- Retry reprocessing derives exhaustion locally from `event.tries + 1 >= 5` and reports counts only; no scheduling, job_runs or alerting code in Phase 3.
- Store adapter uses injectable `now` for the 120-second stale-received cutoff and imports `MAX_EVENT_TRIES`/`STALE_RECEIVED_SECONDS` constants from the processor rather than duplicating literals.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing Critical] Wrapped normalisation and ignore marking in failure handling**
- **Found during:** Task 1 (processor core)
- **Issue:** Plan truth required any failure (context load, RPC error, thrown error) to mark the event failed and return 200, but the action text only wrapped settings/context/apply calls in try/catch; an unexpected throw from `normaliseInboundPayload` or `markEventIgnored` could escape.
- **Fix:** Added try/catch around `normaliseInboundPayload` returning `fail('normalise_failed')` and around `markEventIgnored` returning `fail('mark_ignored_failed')`, keeping the 200 + failed-marking contract intact.
- **Files modified:** `supabase/functions/_shared/webhook-processor.ts`
- **Verification:** Covered by handler tests 7 and 11 (all failure paths return 200 and mark/ignore correctly); full suite 40/40 passing.
- **Committed in:** `d5ec169` (Task 1 commit)

**2. [Rule 3 - Blocking] Store adapter imports retry constants from the processor**
- **Found during:** Task 2 (Supabase store adapter)
- **Issue:** The action named imports `redactPii` and the `WebhookStore` type only, while also requiring the retry query to use `MAX_EVENT_TRIES` and the 120-second `STALE_RECEIVED_SECONDS` cutoff; duplicating magic numbers would drift from the processor contract.
- **Fix:** Imported `MAX_EVENT_TRIES` and `STALE_RECEIVED_SECONDS` as values from `./webhook-processor.ts` alongside the `WebhookStore` type; no other module imports were added.
- **Files modified:** `supabase/functions/_shared/webhook-store-supabase.ts`
- **Verification:** Store tests 11/12 assert `.or('tries.is.null,tries.lt.5')` and the exact 120-second ISO cutoff from injected `now`; full suite 40/40 passing.
- **Committed in:** `52d1e85` (Task 2 commit)

---

**Total deviations:** 2 auto-fixed (1 missing critical, 1 blocking)
**Impact on plan:** Both are small correctness/consistency hardening changes; no scope creep and all plan failure semantics preserved.

## Known Stubs

None. pg_cron scheduling, job_runs rows and exhausted-event alerting are intentionally out of Phase 3 scope (Phase 8) rather than stubs; `retry-events` is a complete reprocessing handler.

## Issues Encountered

- No local Deno runtime, database or network access: the two Deno entries are validated by static source assertions and their shared handlers/stores by mocked/fake-client Node tests. Hosted deployment (`--no-verify-jwt`), Edge secret provisioning and live signed delivery are deferred to Plan 03-04.
- Task 1 test helper initially defaulted an omitted retry header to the valid secret (causing test 12 false failure); fixed by removing the default so the missing-header case is genuinely headerless. No production code affected.

## Threat Flags

None beyond the plan's threat register (T-3-13…T-3-18 mitigated: raw-body HMAC + 5-minute window and 401 before DB; safeLog/redactPii ids/counts only with PII-sanitised 500-char stored error; raw-save-first failure semantics; constant-time `x-cron-secret` auth with fail-closed misconfiguration; adapter limited to webhook_events insert + three service-role RPCs with allowlisted reads and no logging; Phase 8 scheduling excluded).

## Auth Gates

None during execution — all tests use synthetic test secrets and mocked clients; real Edge secret setup is a Plan 03-04 deployment checkpoint.

## Next Phase Readiness

- Plan 03-04 can deploy `webhook-sarvam` with JWT verification disabled, set Edge secrets (`SARVAM_WEBHOOK_SIGNING_SECRET`, `CRON_SECRET`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`) and run a signed fixture delivery plus a `retry-events` header-auth check against hosted Supabase.
- Plan 03-04 must also apply migrations 010/011 first (Plan 03-02) and record the stored webhook `webhook_id` config so deliveries are signed.
- Phase 4 tool convergence needs no Edge change here; Phase 8 can schedule `retry-events` and reuse `processStoredEvent` for reconcile backfills.

## Self-Check: PASSED

- Files exist: `supabase/functions/_shared/webhook-processor.ts`, `supabase/functions/_shared/webhook-store-supabase.ts`, `supabase/functions/webhook-sarvam/index.ts`, `supabase/functions/retry-events/index.ts`, `tests/phase3-webhook-handler.test.mjs`, `tests/phase3-webhook-store.test.mjs`, `tests/phase3-edge-entries.test.mjs`.
- Commits reachable from HEAD: `d5ec169`, `52d1e85`, `5b5c9b3`.
- Test suite: 40/40 passing (`node --test tests/phase3-webhook-handler.test.mjs tests/phase3-webhook-store.test.mjs tests/phase3-edge-entries.test.mjs`).

---
*Phase: 03-atomic-post-call-pipeline-call-recording*
*Completed: 2026-12-19*

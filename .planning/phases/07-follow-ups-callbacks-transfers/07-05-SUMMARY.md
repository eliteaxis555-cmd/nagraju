---
phase: 07-follow-ups-callbacks-transfers
plan: 05
subsystem: api
tags: [callbacks, dispatch-due, transfers, transfer-sync, knowledge-publish, supabase, deno, edge-functions, testing]
requires:
  - phase: 06-editors-knowledge-publish-guarded-release
    provides: "Plan 06-07 knowledge-publish handler/entry files for additive transfer config wiring"
  - phase: 07-follow-ups-callbacks-transfers
    provides: "Plans 07-01/07-02/07-03 migration 016 RPCs, callback scheduler/rules, outbound port/store, transfer analytics/store and caller-context gate"
provides:
  - "supabase/functions/_shared/callback-dispatch-handler.ts: CRON_SECRET-authenticated dispatch-due handler with gate check, planAutoCallback prepare/commit, provider honesty, skip-locked claim, injected outbound dial and dispatch result recording"
  - "supabase/functions/_shared/callback-dispatch-store-supabase.ts: injected-client allowlisted dispatch store over settings, outbound config delegation and migration 016 RPCs"
  - "supabase/functions/dispatch-due/index.ts: thin pinned cron-only Edge entry with optional SARVAM_API_KEY and no pg_cron scheduling"
  - "supabase/functions/_shared/transfer-sync-handler.ts: admin/manager role-checked analytics transfer enrichment sync handler preserving human_override/unchanged counts"
  - "supabase/functions/_shared/transfer-sync-store-supabase.ts: injected-client sync config/transferred calls reads and apply_transfer_enrichment RPC wrapper"
  - "supabase/functions/transfer-sync/index.ts: thin pinned browser-facing OPTIONS-aware transfer-sync Edge entry with optional SARVAM_API_KEY"
  - "supabase/functions/_shared/knowledge-publish-handler.ts + supabase/functions/knowledge-publish/index.ts: additive optional transferStore wiring that renders transfer ON only when complete and fails safe to TRANSFER_OFF"
  - "tests/phase7-dispatch-due.test.mjs, tests/phase7-transfer-sync.test.mjs, tests/phase7-knowledge-transfer.test.mjs: zero-dependency tests"
affects: [07-06, 07-07, 08]

# Actuals (#2632) — chars/4 over the eleven realized files; same scale as plan estimate 82000.
actuals:
  tokens: 51822
  tasks: 3
  commits: 3
plan_head_before: 77cee08e689751a193815f33d8b84e3803453d2e
plan_head_after: 638dabf7ef4cc77e5038b35dd2c2345994608c40

tech-stack:
  added: []
  patterns:
    - "Cron-only Edge entry: JSON-only constant misconfigured guard (no OPTIONS preflight), x-cron-secret constant-time compare with no JWT verification"
    - "Counts-only dispatch response shapes; gate-closed and provider-unconfigured paths make zero list/claim/dial calls"
    - "Injected-client Supabase adapters wrapping allowlisted reads and service-role 016 RPCs exactly once with fixed safe error codes"
    - "Browser-facing OPTIONS-aware constant misconfigured guard with CORS headers for admin/manager authenticated endpoints"
    - "Additive optional dependency wiring in Phase 6 handler: absent/failing transfer store preserves legacy null transfer and TRANSFER_OFF behavior"

key-files:
  created:
    - supabase/functions/_shared/callback-dispatch-handler.ts
    - supabase/functions/_shared/callback-dispatch-store-supabase.ts
    - supabase/functions/dispatch-due/index.ts
    - supabase/functions/_shared/transfer-sync-handler.ts
    - supabase/functions/_shared/transfer-sync-store-supabase.ts
    - supabase/functions/transfer-sync/index.ts
    - tests/phase7-dispatch-due.test.mjs
    - tests/phase7-transfer-sync.test.mjs
    - tests/phase7-knowledge-transfer.test.mjs
  modified:
    - supabase/functions/_shared/knowledge-publish-handler.ts
    - supabase/functions/knowledge-publish/index.ts

key-decisions:
  - "dispatch-due is a cron-only endpoint: missing/blank cronSecret returns constant 500 server_misconfigured for every method with no OPTIONS preflight; non-POST including OPTIONS returns 405 with Allow: POST; wrong/missing x-cron-secret returns 401 before any store/outbound call; no JSON body is required or parsed."
  - "dispatch-due gate-closed settings return 200 gate_open false with zero list/claim/outbound calls; gate-open prepares via listUnpreparedAutoCallbacks(50) and commitCallbackPlan exact UTC ISO payloads; provider unavailable/config unconfigured returns 200 provider_configured false with zero claim/dial after prepare; successful outbound records ok true/attempt id and leaves follow-up dialing for staff record_result; provider dispatch errors record ok false provider_error with planAutoRetry due when gap positive."
  - "Dispatch store reads only the eight allowlisted callback settings columns, delegates getOutboundConfig to createSupabaseOutboundConfigStore, normalizes claim skipped counts (dnc/phone/open_call) and maps known RPC errors/rpc_error/invalid_rpc_response/store_error without raw text."
  - "dispatch-due entry requires SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY and CRON_SECRET, tolerates blank/missing SARVAM_API_KEY as outbound unavailable, pins supabase-js 2.120.1, creates no pg_cron schedule and documents Phase 8 ownership."
  - "transfer-sync pipeline is OPTIONS 204 preflight -> 405 -> admin/manager authenticateDashboardRequest -> 64 KiB readJsonBody -> validateTransferSyncInput -> analytics.available check -> store.getSyncConfig -> transferred window read (now - days, now) -> analytics listInteractions(limit 1000) -> parseTransferEnrichment map -> applyTransferEnrichment; client/agent/viewer denied before body/store/analytics."
  - "transfer-sync store reads allowlisted settings/agents/calls columns, returns configured false with field names only, drops malformed rows (null interaction ids retained for skipped counting) and wraps apply_transfer_enrichment once with fixed safe error mapping."
  - "transfer-sync entry uses the Phase 5/6 OPTIONS-aware misconfigured guard (204 CORS for OPTIONS, constant 500 JSON with allow-origin otherwise), requires only Supabase env names, treats blank SARVAM_API_KEY as honest analytics unavailable and passes createSupabaseTransport adapters into the handler."
  - "knowledge-publish handler accepts optional transferStore, normalizes complete config to {enabled,number,hours}, passes it as dataset.transfer to buildKnowledgeBlock and fails safe to null on absent/error/throw/malformed result; entry additively passes createSupabaseTransferStore(client) with env reads unchanged at exactly two."

patterns-established:
  - "Cron/operator endpoints use constant-time x-cron-secret compare with fixed safe codes and counts-only responses; browser endpoints use OPTIONS-aware preflight plus handler-side role authentication"
  - "Provider ports are injected; unavailable/blank API key paths never fabricate dials or enrichment and return honest provider_not_configured responses"
  - "Zero-dependency tests with fake clients/ports/clock, synthetic `+9190000000xx` phones, fixed UUIDs, static purity scans and provider/error redaction assertions"

requirements-completed: [FOLLOW-01, FOLLOW-02, FOLLOW-06, FOLLOW-07, FOLLOW-08, FOLLOW-09]

coverage:
  - id: D1
    description: "CRON_SECRET-authenticated dispatch-due handler/store/entry with gate/prepare/claim/dial/record flow, provider honesty and counts-only responses"
    requirement: FOLLOW-07
    verification:
      - kind: unit
        ref: "node --test tests/phase7-dispatch-due.test.mjs"
        status: pass
    human_judgment: true
    rationale: "Zero-dependency tests cover auth/method/gate/plan/claim/dial/record/provider-unconfigured/error cases; real Sarvam outbound caller ID, same-agent dialling and real-phone timing remain Pending/BLOCKED at the Plan 07-07 checkpoint and are never fabricated."
  - id: D2
    description: "Transfer-sync handler/store/entry with OPTIONS preflight, admin/manager auth, strict body validation, provider/config honesty and forwarded_calls enrichment counts"
    requirement: FOLLOW-02
    verification:
      - kind: unit
        ref: "node --test tests/phase7-transfer-sync.test.mjs"
        status: pass
    human_judgment: true
    rationale: "Fake analytics tests prove forwarded_calls mapping and override/unchanged counting; real analytics responses remain Pending/BLOCKED at the Plan 07-07 checkpoint."
  - id: D3
    description: "Additive knowledge-publish optional transferStore wiring with complete-config ON rendering and fail-safe TRANSFER_OFF"
    requirement: FOLLOW-01
    verification:
      - kind: unit
        ref: "node --test tests/phase7-knowledge-transfer.test.mjs"
        status: pass
      - kind: unit
        ref: "node --test tests/phase6-knowledge.test.mjs"
        status: pass
    human_judgment: false
  - id: D4
    description: "Full regression suite including Phase 6 knowledge/migration tests and concurrent Plan 07-04 tests"
    verification:
      - kind: unit
        ref: "node --test tests/*.test.mjs (1093 tests)"
        status: pass
    human_judgment: false

metrics:
  duration: 20min
  completed: 2026-12-21
  status: complete
---

# Phase 07 Plan 05: Dispatch-Due, Transfer-Sync & Knowledge Transfer Wiring Summary

**CRON_SECRET dispatch-due gate/prepare/claim/dial handler, analytics transfer-sync enrichment handler and additive knowledge-publish transfer wiring that renders transfer hours only when the gate is complete, with zero-dependency tests**

## Performance

- **Duration:** 20min
- **Started:** 2026-12-21T02:47:00Z
- **Completed:** 2026-12-21T03:07:28Z
- **Tasks:** 3
- **Files modified:** 11 (9 created, 2 additively modified)

## Accomplishments

- Added `supabase/functions/_shared/callback-dispatch-handler.ts`: pure erasable handler reading settings, failing closed on incomplete/disabled auto gate with zero list/claim/dial calls, planning unprepared callbacks with `planAutoCallback` and committing exact UTC ISO payloads, verifying outbound availability/config before any claim/dial, claiming due callbacks with now ISO and `max_parallel_instant`, dialing through the injected outbound port with `buildCallbackAgentVariables`, recording dispatch success/failure honestly, computing retry due with `planAutoRetry` on provider dispatch failure and returning counts only.
- Added `supabase/functions/_shared/callback-dispatch-store-supabase.ts`: injected-client adapter selecting allowlisted callback settings columns, delegating outbound config reads, wrapping `list_unprepared_auto_callbacks`, `commit_callback_plan`, `claim_due_callbacks`, `record_callback_dispatch` once each with safe error mapping and no direct writes/logging.
- Added `supabase/functions/dispatch-due/index.ts`: thin pinned Deno entry with required Supabase/CRON_SECRET env, optional blank-allowed `SARVAM_API_KEY`, JSON-only constant misconfigured guard with no OPTIONS preflight, and documented Phase 8 pg_cron/job_runs ownership (no scheduling created).
- Added `supabase/functions/_shared/transfer-sync-handler.ts`: OPTIONS-aware admin/manager handler with role/body/day validation, analytics availability and sync config honesty (`409 provider_not_configured`), transferred-call window read, analytics `listInteractions(limit 1000)`, `parseTransferEnrichment` mapping and `applyTransferEnrichment` calls with matched/enriched/unchanged/human_override/skipped/failed counts only.
- Added `supabase/functions/_shared/transfer-sync-store-supabase.ts`: injected-client getSyncConfig (field-name-only missing), allowlisted calls window read and apply_transfer_enrichment RPC wrapper with fixed safe errors.
- Added `supabase/functions/transfer-sync/index.ts`: thin pinned browser-facing entry with OPTIONS-aware 204 CORS / 500 JSON constant misconfigured guard, two required Supabase env reads plus optional blank-allowed `SARVAM_API_KEY` and no new dependencies.
- Additively edited `supabase/functions/_shared/knowledge-publish-handler.ts` and `supabase/functions/knowledge-publish/index.ts`: optional `transferStore.getTransferConfig()` feeds `dataset.transfer` into `buildKnowledgeBlock` on preview/publish; legacy `transfer: null` and all Phase 6 response shapes/tests remain unchanged; entry wires `createSupabaseTransferStore(client)` without adding env reads.
- Added three zero-dependency test suites (`tests/phase7-dispatch-due.test.mjs`, `tests/phase7-transfer-sync.test.mjs`, `tests/phase7-knowledge-transfer.test.mjs`) covering handler/store/entry behavior, static purity, error redaction, provider honesty and no-PII responses.

## Task Commits

Each task was committed atomically (exact paths only on the shared branch):

1. **Task 1: Dispatch-due handler, dispatch store and thin cron-secret entry with tests** - `c75b280` (feat)
2. **Task 2: Transfer-sync analytics enrichment handler, store and thin entry with tests** - `e0c3624` (feat)
3. **Task 3: Additive knowledge-publish transfer config wiring with tests** - `638dabf` (feat)

**Plan metadata:** this SUMMARY file only (docs commit; no ROADMAP/STATE/REQUIREMENTS/tracking commands per execution instructions).

_Note: concurrent Plan 07-04 commits (`03c1ddc`, `22dc43f`, `ef32238`, `a747be2`, `77cee08`) interleaved before/around this plan's commits on the shared branch and are not part of this plan's commits._

## Files Created/Modified

- `supabase/functions/_shared/callback-dispatch-handler.ts` - Pure dispatch-due handler: auth, gate, prepare/commit, provider check, claim, outbound dial and dispatch recording.
- `supabase/functions/_shared/callback-dispatch-store-supabase.ts` - Injected-client dispatch settings read, outbound config delegation and 016 RPC wrappers.
- `supabase/functions/dispatch-due/index.ts` - Thin cron-only Edge entry with pinned client, JSON-only guard, optional SARVAM_API_KEY and documented Phase 8 scheduling handoff.
- `supabase/functions/_shared/transfer-sync-handler.ts` - Admin/manager transfer enrichment sync handler with OPTIONS preflight, validation and counts-only responses.
- `supabase/functions/_shared/transfer-sync-store-supabase.ts` - Injected-client sync config, transferred-calls-window read and apply_transfer_enrichment wrapper.
- `supabase/functions/transfer-sync/index.ts` - Thin browser-facing Edge entry with OPTIONS-aware guard and optional SARVAM_API_KEY.
- `supabase/functions/_shared/knowledge-publish-handler.ts` - Additive optional transferStore wiring for preview/publish transfer config; legacy behavior preserved.
- `supabase/functions/knowledge-publish/index.ts` - Additive createSupabaseTransferStore wiring; env reads, pinned import and guard unchanged.
- `tests/phase7-dispatch-due.test.mjs` - 22 zero-dependency dispatch handler/store/entry tests.
- `tests/phase7-transfer-sync.test.mjs` - 21 zero-dependency transfer-sync handler/store/entry tests.
- `tests/phase7-knowledge-transfer.test.mjs` - 10 zero-dependency knowledge-publish transfer wiring tests.

## Decisions Made

- **dispatch-due auth ordering:** cronSecret check precedes method check so a misconfigured endpoint always returns fixed 500 JSON; with a secret configured, non-POST including OPTIONS returns 405 Allow POST; wrong/missing header returns 401 before any store/outbound call. No body parsing is performed.
- **dispatch-due dial honesty:** outbound unavailable or outbound config unconfigured returns provider_configured false with zero claim/dial calls after prepare. Successful outbound records ok true and counts dialed even if the record call fails (separately record_failed); successful dispatch never triggers retry/missed or result ingestion. Provider dispatch failures compute retry due with planAutoRetry only when gap is positive and record ok false provider_error; record errors count record_failed without throwing.
- **Dispatch store mapping:** settings read returns only the eight callback columns; claim response normalizes skipped_* into a skipped counts object and clamps non-array claimed to []; known RPC error codes map by allowlist with unknown raw text becoming rpc_error, malformed RPC shape invalid_rpc_response and throws store_error.
- **transfer-sync honesty/order:** invalid body rejected before analytics availability; unavailable analytics or missing sync config returns 409 provider_not_configured with zero downstream calls; analytics failures return 502 provider_error; human_override takes precedence in counting, changed true counts enriched, unchanged counts otherwise; apply failures/throws count failed and the loop continues.
- **transfer-sync store:** missing config reports field names only; calls read selects only id/interaction_id where transferred true in [from, to] ordered started_at asc limit 500, dropping malformed rows while retaining null interaction ids; apply RPC maps only allowlisted error codes.
- **knowledge-publish additive behavior:** optional transferStore read happens only after dataset read succeeds; absent/error/throw/malformed result leaves transfer null and renders TRANSFER_OFF; dataset settings.transfer_enabled and transfer.enabled/number/hours still gate ON rendering inside buildKnowledgeBlock; entry keeps exactly two Deno.env reads.

## Deviations from Plan

None - plan executed exactly as written.

- No migration 016, Phase 1-6 source/test/doc (other than the two listed additive knowledge-publish files), UI, package.json, 07-04 file or tracking file was modified. `.planning/ROADMAP.md`, `.planning/STATE.md`, `.planning/REQUIREMENTS.md` were intentionally not modified and no GSD tracking commands were run per execution instructions; only this SUMMARY file was added under `.planning/`.

## Issues Encountered

- Node emits the pre-existing `MODULE_TYPELESS_PACKAGE_JSON` warning when importing `.ts` modules without `"type": "module"`; informational only and package.json was untouched.
- Concurrent Plan 07-04 commits interleaved on the shared branch during execution; exact-path staging/commits kept this plan's files isolated and the full suite (including the new 07-04 tests) passed.
- No network, hosted Supabase/Sarvam/Vobiz calls, `.env.local` reads, secrets or new dependencies were used.

## User Setup Required

None - no external service configuration or new dependency required. Real Sarvam outbound calling/caller ID/same-agent reuse, real analytics forwarded_calls responses and hosted knowledge publish with real transfer settings remain Pending/BLOCKED at the Plan 07-07 real-phone checkpoint and are not claimed here.

## Next Phase Readiness

- Ready for Plans 07-06 (UI consumers of callback/transfer/knowledge behaviors) and 07-07 (real-phone/blocking verification checkpoint). Phase 8 remains the owner of pg_cron schedules, job_runs and operational jobs; `dispatch-due` is a callable Edge endpoint only.
- All three new zero-dependency suites and existing Phase 6 knowledge/migration tests are green; full suite reports 1093 passing, 0 failing.
- Unvalidatable live-provider behavior: real Sarvam instant outbound dispatch, real-phone timing/caller ID/same-agent dialling, real analytics forwarded_calls transfer outcomes, hosted `apply_transfer_enrichment`/dispatch RPC execution and hosted knowledge publish with real transfer settings — all deferred honestly to Plan 07-07.

## Tests Run

- `node --test tests/phase7-dispatch-due.test.mjs` - 22 passed, 0 failed
- `node --test tests/phase7-transfer-sync.test.mjs` - 21 passed, 0 failed
- `node --test tests/phase7-knowledge-transfer.test.mjs` - 10 passed, 0 failed
- `node --test tests/phase7-dispatch-due.test.mjs tests/phase7-transfer-sync.test.mjs tests/phase7-knowledge-transfer.test.mjs tests/phase6-knowledge.test.mjs tests/phase6-migration-static.test.mjs` - 84 passed, 0 failed
- `node --test tests/*.test.mjs` - 1093 passed, 0 failed (30.6s)

## Self-Check: PASSED

- Created/modified files verified present: `supabase/functions/_shared/callback-dispatch-handler.ts`, `callback-dispatch-store-supabase.ts`, `transfer-sync-handler.ts`, `transfer-sync-store-supabase.ts`, `supabase/functions/dispatch-due/index.ts`, `supabase/functions/transfer-sync/index.ts`, `supabase/functions/_shared/knowledge-publish-handler.ts`, `supabase/functions/knowledge-publish/index.ts`, `tests/phase7-dispatch-due.test.mjs`, `tests/phase7-transfer-sync.test.mjs`, `tests/phase7-knowledge-transfer.test.mjs`.
- Commits verified in ancestry: `c75b280`, `e0c3624`, `638dabf`.
- Summary written at `.planning/phases/07-follow-ups-callbacks-transfers/07-05-SUMMARY.md`.

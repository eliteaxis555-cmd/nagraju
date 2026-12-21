---
phase: 07-follow-ups-callbacks-transfers
plan: 04
subsystem: api
tags: [supabase, deno, edge-functions, followups, callbacks, transfers, testing]
requires:
  - phase: 07-follow-ups-callbacks-transfers
    provides: "Plan 07-01 migration 016 RPC contracts (create_followup/update_followup/claim_followup_call_now/record_callback_dispatch/record_callback_result/update_transfer_settings), v_transfer_settings_admin view and transfer column select restrictions"
  - phase: 07-follow-ups-callbacks-transfers
    provides: "Plan 07-02 followups-rules validators/mapFollowupFailure and callback-scheduler planAutoRetry/callbackWindowFromSettings"
  - phase: 07-follow-ups-callbacks-transfers
    provides: "Plan 07-03 outbound-sarvam buildCallbackAgentVariables/createSarvamOutboundPort, outbound-store-supabase getOutboundConfig and transfer-store-supabase updateTransferSettings"
provides:
  - "supabase/functions/_shared/followups-handlers.ts: pure role-checked followups-create/update/call handlers with OPTIONS preflight, call-now provider/claim/dispatch sequencing and staff-triggered result recording"
  - "supabase/functions/_shared/followups-store-supabase.ts: injected-client adapter over the five 016 follow-up RPCs plus allowlisted callback settings read and outbound config delegation"
  - "supabase/functions/_shared/transfer-handlers.ts: pure admin/manager-only transfer-settings-update handler with strict {patch} validation and value-free response allowlist"
  - "supabase/functions/followups-create/index.ts, followups-update/index.ts, followups-call/index.ts, transfer-settings-update/index.ts: thin pinned Deno entries with OPTIONS-aware misconfigured guard and handler-side Bearer/role checks"
  - "tests/phase7-followups-edge.test.mjs and tests/phase7-transfer-settings.test.mjs: zero-dependency handler/store/entry tests"
affects: [07-05, 07-06, 07-07]

# Actuals (#2632) — chars/4 over the nine realized files; same scale as plan estimate 84000.
actuals:
  tokens: 40210
  tasks: 3
  commits: 3
plan_head_before: bb6908246b7a3299481adfde1f65e11f27dfd879
plan_head_after: ef32238c7d5f937d1acd01645cccd9c366343b15

tech-stack:
  added: []
  patterns:
    - "Browser-facing Edge handler pipeline: OPTIONS 204 CORS preflight before non-POST 405, handler-side Bearer + active profile + role allowlist, 64 KiB JSON body cap, strict validator, one actor-bound store call, fixed safe error mapping"
    - "Call-now honesty sequence: provider availability + outbound config read before claim, atomic claim RPC, single outbound.placeCallback, dispatch RPC success required before 200, failed dispatch best-effort recorded with planned retry due before 502"
    - "Staff-triggered record_result with allowlisted RPC response shape and retry_due_at computed via callback settings + planAutoRetry (or validated input/null fallback)"
    - "Value-free transfer-settings responses: only ok/changed/changed_fields with changed_fields filtered to the six allowlisted field names"
    - "Thin pinned Deno entries with OPTIONS-aware constant server_misconfigured guard; optional SARVAM_API_KEY only in followups-call"

key-files:
  created:
    - supabase/functions/_shared/followups-handlers.ts
    - supabase/functions/_shared/followups-store-supabase.ts
    - supabase/functions/_shared/transfer-handlers.ts
    - supabase/functions/followups-create/index.ts
    - supabase/functions/followups-update/index.ts
    - supabase/functions/followups-call/index.ts
    - supabase/functions/transfer-settings-update/index.ts
    - tests/phase7-followups-edge.test.mjs
    - tests/phase7-transfer-settings.test.mjs
  modified: []

key-decisions:
  - "Follow-up create/update responses are allowlisted to non-PII fields (id/contact_id/ticket_id/kind/status/mode/due/requested_due/adjusted/needs_review/attempts/assigned_to/created_at/updated_at) so phone, requested_text, note and last_attempt_id are never echoed to the browser."
  - "call_now checks outbound.available === true and getOutboundConfig() ok/configured before any claim, returns 409 provider_not_configured with zero claim/provider writes otherwise, and returns 200 only after recordCallbackDispatch ok; dispatch-record failure returns 500 mapped/internal_error without fabricated success."
  - "Provider failure records one best-effort failed dispatch with provider_error and a retry_due_at computed from store.getCallbackSettings() + callbackWindowFromSettings/planAutoRetry with the injected now (null when settings, now or planner unavailable), then returns 502 provider_error."
  - "record_result enforces connected/outcome through validateFollowupsCallInput; connected true passes retry_due_at null, connected false uses validated retry_due_at else computed settings+planAutoRetry (null on settings failure) and returns only the allowlisted RPC fields plus followup_id."
  - "Transfer handler rejects non-exact outer body shapes with 400 invalid_request and validator failures with 400 invalid_payload, allows admin/manager only, and filters changed_fields to the six transfer field names so no destination/hours/settings values are ever returned."
  - "followups-call treats a blank SARVAM_API_KEY as optional (record_result still works; call_now honestly returns 409 provider_not_configured via the unavailable outbound port); Supabase env missing/blank remains a hard OPTIONS-aware constant server_misconfigured guard in all four entries."
  - "Store adapter maps raw RPC errors only when they match known codes by exact/prefix/substring to fixed allowlisted codes; unknown text becomes rpc_error, non-object data invalid_rpc_response and throws store_error without echoing raw database text."

patterns-established:
  - "Zero-dependency handler tests use fake auth/store/outbound/clock adapters with Request/Response only, asserting call order, exact params, role matrices, OPTIONS/CORS, validation and no-leak scans."
  - "Static entry tests assert pinned supabase-js import, exact env read allowlist, OPTIONS-aware misconfigured guard source, constant non-interpolated body, thin wiring, no console/fetch/process.env/direct access/auth-call/secret literals/interpolation/Node imports."
  - "Store adapter tests fake supabase rpc/from chains to assert exact RPC names/params, select column strings, maybeSingle usage, error mapping and absence of direct writes."

requirements-completed: [FOLLOW-01, FOLLOW-02, FOLLOW-04, FOLLOW-05, FOLLOW-07, FOLLOW-08]

coverage:
  - id: D1
    description: "Role-checked followups-create/update/call HTTP handlers with call-now provider/claim/dispatch sequencing, record_result retry computation and allowlisted responses"
    requirement: FOLLOW-05
    verification:
      - kind: unit
        ref: "node --test tests/phase7-followups-edge.test.mjs"
        status: pass
    human_judgment: true
    rationale: "Fake auth/store/outbound/clock tests prove validation, role checks, actor binding, sequencing and no-PII responses; real Sarvam outbound provider responses, hosted migration 016 RPC execution and real-phone caller ID/same-agent dialling remain Pending/BLOCKED at the Plan 07-07 blocking checkpoint."
  - id: D2
    description: "Injected-client Supabase follow-up store adapter over the five 016 RPCs with allowlisted callback settings read and outbound config delegation"
    requirement: FOLLOW-07
    verification:
      - kind: unit
        ref: "node --test tests/phase7-followups-edge.test.mjs"
        status: pass
    human_judgment: false
  - id: D3
    description: "Admin/manager-only transfer-settings-update handler and thin entry with strict {patch} validation and value-free response allowlist"
    requirement: FOLLOW-01
    verification:
      - kind: unit
        ref: "node --test tests/phase7-transfer-settings.test.mjs"
        status: pass
    human_judgment: true
    rationale: "Handler/entry behavior is proven with fakes; hosted update_transfer_settings execution and real transfer behavior are verified by phase7_verification.sql and the Plan 07-07 checkpoint."
  - id: D4
    description: "Four thin pinned Deno entries with OPTIONS-aware misconfigured guards and static hygiene assertions"
    verification:
      - kind: unit
        ref: "node --test tests/phase7-followups-edge.test.mjs tests/phase7-transfer-settings.test.mjs"
        status: pass
    human_judgment: true
    rationale: "Deno runtime/Edge deploy behavior is not exercisable locally and is a Plan 07-07 checkpoint step; static tests assert the pinned imports, env allowlist, guards and wiring."
  - id: D5
    description: "Full zero-dependency regression suite remains green"
    verification:
      - kind: unit
        ref: "node --test tests/*.test.mjs (1062 tests)"
        status: pass
    human_judgment: false

metrics:
  duration: 16min
  completed: 2026-12-21
  status: complete
---

# Phase 7 Plan 04: Follow-up Handlers/Stores/Entries and Transfer Settings Summary

**Role-checked follow-up create/update/call handlers with call-now provider/claim/dispatch sequencing and staff result capture, transfer-settings admin/manager handler, injected-client Supabase store, four thin pinned Edge entries and zero-dependency tests**

## Performance

- **Duration:** 16min
- **Started:** 2026-12-21T02:43:00Z
- **Completed:** 2026-12-21T02:59:37Z
- **Tasks:** 3
- **Files modified:** 9 (9 created, 0 modified)

## Accomplishments

- Added `supabase/functions/_shared/followups-handlers.ts`: pure erasable TypeScript exporting `FollowupsStore`, `OutboundPort`, `createFollowupsCreateHandler`, `createFollowupsUpdateHandler` and `createFollowupsCallHandler`. All three run OPTIONS 204 preflight before non-POST 405, verify Bearer/active profile with roles admin/manager/agent, enforce the 64 KiB body cap and strict `followups-rules.ts` validators, call one store path with the verified `profile.id` actor, map store failures with `mapFollowupFailure`, and return fixed errors without PII/raw text.
- Implemented honest call-now sequencing: outbound availability and `getOutboundConfig()` ok/configured checks before any claim (409 `provider_not_configured` with zero claim/provider writes), `claimCallNow`, exact five-key `buildCallbackAgentVariables`, one `outbound.placeCallback`, success only after `recordCallbackDispatch(ok:true)` and a 200 response limited to `{ok,action,followup_id,status,dispatched}`. Provider failure computes retry due from callback settings + `planAutoRetry` (null fallback), makes one best-effort failed dispatch record and returns 502 `provider_error`; dispatch-record failure returns 500 without fabricated success.
- Implemented staff-triggered `record_result`: connected/outcome validation, connected true passes `retry_due_at: null`, connected false uses validated `retry_due_at` or settings+planner computed value (null on settings failure), and returns only allowlisted RPC fields (`ok/changed/status/ticket_updated/ticket_id/result_outcome/notified/next_due_at/followup_id`).
- Added `supabase/functions/_shared/followups-store-supabase.ts`: pure injected-client adapter wrapping exactly `create_followup`, `update_followup`, `claim_followup_call_now`, `record_callback_dispatch`, `record_callback_result` with exact params, strict plain-object `ok===true` data check, safe known-code error mapping, `getCallbackSettings()` selecting only the seven `callback_*` columns and `getOutboundConfig()` delegating to `createSupabaseOutboundConfigStore` with no direct writes/logging/env/Node access.
- Added `supabase/functions/_shared/transfer-handlers.ts`: OPTIONS preflight before 405, admin/manager-only roles, strict `{patch}` outer body and `validateTransferSettingsPatch`, one `updateTransferSettings(profile.id, patch)` call, `mapFollowupFailure` mapping, response only `{ok,changed,changed_fields}` with field names filtered to the six allowlisted keys (never transfer number/hours/settings values).
- Added four thin pinned Deno entries (`followups-create`, `followups-update`, `followups-call`, `transfer-settings-update`) with `npm:@supabase/supabase-js@2.120.1`, exact env allowlists (`SUPABASE_URL`/`SUPABASE_SERVICE_ROLE_KEY`; optional `SARVAM_API_KEY` only in `followups-call`), OPTIONS-aware constant `server_misconfigured` guard (204 CORS for OPTIONS, 500 JSON with allow-origin otherwise), handler wiring and `Deno.serve` delegation.
- Added `tests/phase7-followups-edge.test.mjs` (30 tests) and `tests/phase7-transfer-settings.test.mjs` (12 tests): OPTIONS/CORS/405/401/403 role matrices, malformed/oversized/unknown-key bodies, create/update/call validation and actor binding, full call-now provider/claim/dispatch/failure paths, record_result retry computation, store adapter RPC/select/error mapping, entry/static purity scans and no-leak assertions.

## Task Commits

Each task was committed atomically:

1. **Task 1: Follow-up handler module and Supabase store adapter with tests** - `03c1ddc` (feat)
2. **Task 2: Thin Deno entries for followups-create, followups-update and followups-call with static tests** - `22dc43f` (feat)
3. **Task 3: Transfer settings handler, entry transfer-settings-update and static tests** - `ef32238` (feat)

**Plan metadata:** this SUMMARY file (docs commit; only 07-04 SUMMARY committed — no ROADMAP/STATE/REQUIREMENTS/tracking commands per execution instructions)

## Files Created/Modified

- `supabase/functions/_shared/followups-handlers.ts` - Pure follow-up create/update/call handler factories with auth, validation, call-now provider/claim/dispatch orchestration and result capture.
- `supabase/functions/_shared/followups-store-supabase.ts` - Injected-client adapter over the five 016 follow-up RPCs plus allowlisted callback settings read and outbound config delegation.
- `supabase/functions/_shared/transfer-handlers.ts` - Pure admin/manager-only transfer-settings-update handler with value-free response allowlist.
- `supabase/functions/followups-create/index.ts` - Thin pinned followups-create entry with OPTIONS-aware misconfigured guard.
- `supabase/functions/followups-update/index.ts` - Thin pinned followups-update entry with OPTIONS-aware misconfigured guard.
- `supabase/functions/followups-call/index.ts` - Thin pinned followups-call entry with optional `SARVAM_API_KEY`, outbound port and `Date.now()` clock wiring.
- `supabase/functions/transfer-settings-update/index.ts` - Thin pinned transfer-settings-update entry wired to `createSupabaseTransferStore`.
- `tests/phase7-followups-edge.test.mjs` - 30 zero-dependency follow-up handler/store/entry tests.
- `tests/phase7-transfer-settings.test.mjs` - 12 zero-dependency transfer settings handler/entry tests.

## Decisions Made

- Follow-up create/update responses are allowlisted to non-PII fields so `phone_e164`, `requested_text`, `note`, `last_attempt_id` and `superseded_ids` are never echoed, even if a store returns them.
- `call_now` provider/config checks short-circuit before any claim or provider call; blank `SARVAM_API_KEY` yields an unavailable outbound port and honest 409 `provider_not_configured` while `record_result` still works.
- Retry due computation uses `callbackWindowFromSettings` + `planAutoRetry({nowMs, gapMinutes, window})` with an injectable `now`, returning null when settings/now/planner are unavailable; explicit validated `retry_due_at` is respected for connected false.
- Transfer `changed_fields` are filtered to the six allowlisted transfer field names and duplicates removed; `changed` is coerced to a boolean from `data.changed === true`.
- Follow-up store error mapping accepts known codes by exact/prefix/substring (so Postgres `raise exception` messages map cleanly) while unknown text becomes `rpc_error` and throws become `store_error`; handler-facing `mapFollowupFailure` remains exact-code only.

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered

- Node emits the pre-existing `MODULE_TYPELESS_PACKAGE_JSON` warning when importing `.ts` modules without `"type": "module"`; informational only and `package.json` was not touched.
- The concurrent Plan 07-05 executor's untracked files (`callback-dispatch-*`, `transfer-sync-*`, `dispatch-due`, `transfer-sync`, `tests/phase7-dispatch-due.test.mjs`) were present in the working tree during the full-suite run; exact-path staging/commits kept this plan's commits isolated and the full suite (including that file) passed.
- No network, hosted Supabase/Sarvam/Vobiz calls, `.env.local` reads, secrets or new dependencies were used.

## User Setup Required

None - no external service configuration or new dependency required. Real Sarvam outbound provider responses and hosted migration 016 RPC execution remain Pending/BLOCKED until the Plan 07-07 real-phone checkpoint and are not claimed here.

## Next Phase Readiness

- Ready for Plan 07-06 UI (`/followups` and `FollowupActions`) to call `followups-update`/`followups-call`/`transfer-settings-update` and for Plan 07-07 deploy/checkpoint wiring.
- All targeted tests pass zero-dependency; full `tests/*.test.mjs` suite reports 1062 passing, 0 failing.
- Unvalidatable live behavior: real Sarvam outbound call/caller ID/same-agent reuse, hosted `record_callback_dispatch`/`record_callback_result`/`update_transfer_settings` execution, real transfers/analytics - deferred to Plan 07-07.

## Tests Run

- `node --test tests/phase7-followups-edge.test.mjs` - 30 passed, 0 failed
- `node --test tests/phase7-transfer-settings.test.mjs` - 12 passed, 0 failed
- `node --test tests/phase7-followups-edge.test.mjs tests/phase7-transfer-settings.test.mjs` - 42 passed, 0 failed
- `node --test tests/*.test.mjs` (all test files) - 1062 passed, 0 failed (31.3s, exit 0)

## Self-Check: PASSED

- Created files verified present: all nine plan files (`followups-handlers.ts`, `followups-store-supabase.ts`, `transfer-handlers.ts`, four `index.ts` entries, and both `tests/phase7-*.test.mjs`) plus this SUMMARY.
- Task commits verified in ancestry: `03c1ddc`, `22dc43f`, `ef32238`.
- No tracked files outside this plan's list were modified.

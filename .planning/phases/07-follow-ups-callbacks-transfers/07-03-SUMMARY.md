---
phase: 07-follow-ups-callbacks-transfers
plan: 03
subsystem: api
tags: [sarvam, outbound, callbacks, transfers, supabase, deno, edge-functions, analytics, testing]
requires:
  - phase: 07-follow-ups-callbacks-transfers
    provides: "Plan 07-01 migration 016 transfer columns/stock RPCs/caller_context_bundle transfer_gate marker and rolled-back verification contract"
provides:
  - "supabase/functions/_shared/outbound-sarvam.ts: pure S8 instant-outbound path/body/callback-variables builders, response attempt_id parser and single-attempt POST port over shared sarvamRequest"
  - "supabase/functions/_shared/outbound-store-supabase.ts: injected-client allowlisted outbound/dunning config store with appVersion resolution and fail-closed missing field names"
  - "supabase/functions/_shared/transfer-gate.ts: pure transfer gate completeness, IST transfer window, deterministic hours formatter, TransferConfig builder and missing-field helper"
  - "supabase/functions/_shared/transfer-store-supabase.ts: server-side injected-client transfer settings read/update adapter over allowlisted settings columns and update_transfer_settings RPC"
  - "supabase/functions/_shared/transfer-analytics.ts: staging-probe-parity interactions path, allowlisted interaction/forwarded_calls parser, deterministic transfer enrichment and GET analytics port"
  - "supabase/functions/_shared/caller-context.ts: additive transfer_gate-marker strict hook-full transfer gating while preserving Phase 4 legacy behavior and nine-key output"
  - "tests/phase7-outbound-sarvam.test.mjs, tests/phase7-transfer-gate.test.mjs, tests/phase7-transfer-analytics.test.mjs, tests/phase7-caller-context-gate.test.mjs: zero-dependency tests"
affects: [07-04, 07-05, 07-06, 07-07]

# Actuals (#2632) — chars/4 over the ten realized files; same scale as plan estimate 78000.
actuals:
  tokens: 40259
  tasks: 3
  commits: 3
plan_head_before: 34dbe77ec3978a25814a9e9e9560a0cd7769d714
plan_head_after: 63f8fa4bcf166213b8febc3e0f9387b3e41557a6

tech-stack:
  added: []
  patterns:
    - "Single-attempt outbound POST port through shared sarvamRequest with no retry flag; missing/invalid attempt_id maps to provider_error"
    - "Off-by-default fail-closed transfer gate and TransferConfig ({enabled:false,number:'',hours:''} unless transfer_enabled true + complete destination/hours/days)"
    - "Marker-gated additive caller-context transfer enforcement keyed on settings.transfer_gate === true, preserving legacy bundles"
    - "Allowlisted analytics interactions/forwarded_calls summaries and deterministic connected-wins/failing-priority enrichment"
    - "Injected-client Supabase adapters selecting allowlisted columns only, mapping throws/known RPC codes to fixed safe codes without raw text"

key-files:
  created:
    - supabase/functions/_shared/outbound-sarvam.ts
    - supabase/functions/_shared/outbound-store-supabase.ts
    - supabase/functions/_shared/transfer-gate.ts
    - supabase/functions/_shared/transfer-store-supabase.ts
    - supabase/functions/_shared/transfer-analytics.ts
    - tests/phase7-outbound-sarvam.test.mjs
    - tests/phase7-transfer-gate.test.mjs
    - tests/phase7-transfer-analytics.test.mjs
    - tests/phase7-caller-context-gate.test.mjs
  modified:
    - supabase/functions/_shared/caller-context.ts

key-decisions:
  - "outboundsPath returns null and buildOutboundBody returns null on blank/invalid input; the port maps both to invalid_request with zero provider calls. The POST create deliberately omits any retry flag so the shared transport performs exactly one attempt."
  - "buildOutboundBody emits only app_config/user_config documented S8 keys, validates E.164 phones and string-only agent variables, and refuses any webhook_config or extra keys."
  - "buildCallbackAgentVariables emits exactly caller_name, previous_summary, callback_time_text, call_type='callback', ticket_reason with whitespace collapse/caps and ticket-summary-before-source-summary fallback."
  - "parseOutboundResponse reads only a trimmed non-empty string raw.attempt_id; missing/blank/non-string/other fields map to provider_error, never an invented id."
  - "Outbound config store reads only the allowlisted settings/agents columns, resolves appVersion from agents.app_version positive int else settings.deployment_app_version positive int, and reports missing provider field names only (no values/phones/ids)."
  - "transferGateOpen requires transfer_enabled === true plus trimmed number, valid start/end and non-empty unique integer days 0..6; valid start===end passes completeness but isWithinTransferWindow always returns false. formatTransferHours validates the gate first and returns '' when gate is not open/incomplete."
  - "formatTransferHours renders Every day for all seven days, Monday to Saturday for [1..6], contiguous runs of 3+ days as First to Last, remaining days as short labels in Sunday..Saturday order, always suffixed ' HH:MM to HH:MM IST' (overnight keeps start to end)."
  - "Transfer store is server-side Edge/service-role only: browser reads use the 016 gated view v_transfer_settings_admin; getTransferConfig returns store_error on missing/error/throw and updateTransferSettings calls client.rpc('update_transfer_settings', {p_actor,p_patch}) exactly once."
  - "interactionsPath mirrors scripts/staging-probe.ts validation, encoding and query param order exactly (throws on invalid); the analytics port catches validation errors into invalid_request with zero fetch, treats top-level non-list responses as provider_error, and returns only allowlisted summaries."
  - "parseTransferEnrichment treats connected as answer truth over any failing status; failing priority is failed > voicemail > no_answer > busy, voicemail/ring-out count as failed, unknown/malformed/missing forwarded_calls yield null."
  - "caller-context.ts only applies strict transferGateOpen + isWithinTransferWindow checks when settings.transfer_gate === true (the migration 016 marker); absent/false markers keep Phase 4 legacy fixtures and exact nine-key output unchanged."

patterns-established:
  - "Provider port contract: non-empty apiKey string => available true; unavailable/invalid input returns fixed codes with zero fetch; fixed provider_error on transport failure without key/PII/raw body leak"
  - "Shared temp-free tests with fake fetch/sleep/client, captured logs and static purity scans for forbidden env/node/network/log/secret tokens"
  - "Additive backward-compatible behavior changes gated by explicit bundle marker fields emitted by newer migrations"

requirements-completed: [FOLLOW-01, FOLLOW-02, FOLLOW-07, FOLLOW-09]

coverage:
  - id: D1
    description: "Sarvam S8 instant outbound path/body/variables builders and single-attempt port over shared sarvamRequest plus allowlisted outbound config store"
    requirement: FOLLOW-07
    verification:
      - kind: unit
        ref: "node --test tests/phase7-outbound-sarvam.test.mjs"
        status: pass
    human_judgment: true
    rationale: "Zero-dependency fake-fetch tests prove path/body/validation, no-retry and no-leak behavior; real Sarvam outbound caller ID and same-agent dialling remain Pending/BLOCKED at the Plan 07-07 real-phone checkpoint."
  - id: D2
    description: "Pure transfer gate completeness, IST transfer window, deterministic hours formatter, TransferConfig builder and injected-client transfer store with update_transfer_settings RPC"
    requirement: FOLLOW-01
    verification:
      - kind: unit
        ref: "node --test tests/phase7-transfer-gate.test.mjs"
        status: pass
    human_judgment: false
  - id: D3
    description: "Analytics interactions path parity, allowlisted parser, forwarded_calls deterministic enrichment and GET analytics port"
    requirement: FOLLOW-02
    verification:
      - kind: unit
        ref: "node --test tests/phase7-transfer-analytics.test.mjs"
        status: pass
    human_judgment: true
    rationale: "Fake-fetch tests prove path/parser/enrichment/transport behavior; real analytics forwarded_calls responses and real transfer answered/ring-out/voicemail behavior remain Pending/BLOCKED at the Plan 07-07 checkpoint."
  - id: D4
    description: "Additive marker-gated hook-full caller-context transfer gating with legacy Phase 4 compatibility preserved"
    requirement: FOLLOW-09
    verification:
      - kind: unit
        ref: "node --test tests/phase7-caller-context-gate.test.mjs"
        status: pass
      - kind: unit
        ref: "node --test tests/phase4-caller-context.test.mjs"
        status: pass
    human_judgment: false
  - id: D5
    description: "Four zero-dependency test suites and full-suite regression check"
    verification:
      - kind: unit
        ref: "node --test tests/*.test.mjs (998 tests)"
        status: pass
    human_judgment: false

metrics:
  duration: 13min
  completed: 2026-12-21
  status: complete
---

# Phase 7 Plan 03: Outbound Sarvam Transport/Store, Transfer Gate & Analytics Modules Summary

**Pure Sarvam instant-outbound payload builders and single-attempt port, fail-closed transfer gate/hours/store, allowlisted analytics forwarded-calls enrichment, and marker-gated hook-full rota transfer with zero-dependency tests**

## Performance

- **Duration:** 13min
- **Started:** 2026-12-21T02:29:27Z
- **Completed:** 2026-12-21T02:42:25Z
- **Tasks:** 3
- **Files modified:** 10 (9 created, 1 additively modified)

## Accomplishments

- Added `supabase/functions/_shared/outbound-sarvam.ts`: pure S8 path/body/callback-variable builders, `attempt_id` parser, and `createSarvamOutboundPort` using shared `sarvamRequest` POST without any retry flag (single attempt), E.164/string-variable validation, fixed safe errors, and no key/phone/name/summary leaks.
- Added `supabase/functions/_shared/outbound-store-supabase.ts`: injected-client `getOutboundConfig()` reading only allowlisted settings/agents columns, resolving app version from `agents.app_version` then `settings.deployment_app_version`, reporting missing provider field names only, and mapping errors/throws to `store_error`.
- Added `supabase/functions/_shared/transfer-gate.ts` and `supabase/functions/_shared/transfer-store-supabase.ts`: pure completeness gate, IST `[start,end)`/overnight window semantics, deterministic `formatTransferHours`, fail-closed `buildTransferConfig`, missing-field helper, and server-side store over allowlisted settings columns + single `update_transfer_settings` RPC with safe error mapping.
- Added `supabase/functions/_shared/transfer-analytics.ts`: staging-probe-parity `interactionsPath`, allowlisted `parseInteractionList` (drops all unlisted provider/PII fields), deterministic `parseTransferEnrichment` (connected wins; failed > voicemail > no_answer > busy; unknown/missing null), and GET `createSarvamAnalyticsPort` over shared transport.
- Additively edited `supabase/functions/_shared/caller-context.ts` to require `transferGateOpen` and `isWithinTransferWindow` only when settings carry `transfer_gate === true`; legacy Phase 4 bundles and exact nine-key output remain unchanged.
- Added four zero-dependency test files (`phase7-outbound-sarvam`, `phase7-transfer-gate`, `phase7-transfer-analytics`, `phase7-caller-context-gate`) covering payload validity, never-retry POST, error redaction, allowlists, gate/window/hours semantics, never-transfer decision matrix, store fake clients, marker/legacy behavior and static purity.

## Task Commits

Each task was committed atomically:

1. **Task 1: Sarvam instant outbound module and outbound config store adapter with tests** - `a3061c0` (feat)
2. **Task 2: Transfer gate module and transfer store adapter with tests** - `6e96563` (feat)
3. **Task 3: Analytics transfer enrichment module and additive hook-full caller-context transfer gating with tests** - `63f8fa4` (feat)

**Plan metadata:** pending/this SUMMARY file (docs commit; only SUMMARY committed — no ROADMAP/STATE/REQUIREMENTS/tracking commands per execution instructions)

_Note: concurrent Plan 07-02 commits (`82e65d0`, `9aa96f3`) interleaved on the shared branch and are not part of this plan's commits._

## Files Created/Modified

- `supabase/functions/_shared/outbound-sarvam.ts` - Pure S8 outbound path/body/callback-variable builders, attempt_id parser and single-attempt POST port over `sarvamRequest`.
- `supabase/functions/_shared/outbound-store-supabase.ts` - Injected-client `createSupabaseOutboundConfigStore` with allowlisted settings/agents selects and fail-closed missing names.
- `supabase/functions/_shared/transfer-gate.ts` - Pure transfer gate constants, time/day parsers, IST parts/window, deterministic hours formatter, TransferConfig builder and missing-field helper.
- `supabase/functions/_shared/transfer-store-supabase.ts` - Injected-client `createSupabaseTransferStore` get/update adapter for service-role Edge use only.
- `supabase/functions/_shared/transfer-analytics.ts` - Pure interactions path/parser/enrichment and GET analytics port over shared transport.
- `supabase/functions/_shared/caller-context.ts` - Additive import and `transfer_gate` marker branch in `selectRotaTransfer`; all existing exports/behavior preserved.
- `tests/phase7-outbound-sarvam.test.mjs` - 15 zero-dependency tests for outbound module/store.
- `tests/phase7-transfer-gate.test.mjs` - 17 zero-dependency tests for transfer gate/window/hours/store/never-transfer behavior.
- `tests/phase7-transfer-analytics.test.mjs` - 11 zero-dependency tests for path/parser/enrichment/port.
- `tests/phase7-caller-context-gate.test.mjs` - 7 zero-dependency tests for marker-gated and legacy caller-context transfer behavior.

## Decisions Made

- **Outbound fail-closed builders:** `outboundsPath` and `buildOutboundBody` return `null` for invalid/blank input; port maps to `invalid_request` with zero fetch. Port `available` requires a non-empty trimmed API key string; unavailable returns `provider_not_configured` zero fetch.
- **No blind outbound retry:** POST create uses `sarvamRequest` without any retry flag, so 429/5xx/timeout produce one fetch and `provider_error`; missing/blank attempt_id is `provider_error`, never fabricated.
- **Transfer hours formatting:** `formatTransferHours` validates `transferGateOpen` first (including `transfer_enabled === true`) and returns `''` for disabled/incomplete; contiguous day runs of 3+ render `First to Last`, all-days `Every day`, Mon-Sat `Monday to Saturday`, remaining short labels Sunday..Saturday, suffix `HH:MM to HH:MM IST`.
- **Store adapters:** outbound store reads settings id=1 then agents ordered `app_version desc nulls last limit 1`; transfer store reads only six settings columns and calls `update_transfer_settings` once; known codes (`forbidden_actor`, `invalid_payload`, `store_error`) mapped, unknown `rpc_error`, non-object `invalid_rpc_response`, throws `store_error`.
- **Analytics:** `interactionsPath` mirrors `scripts/staging-probe.ts` exactly and throws on invalid; port catches that to `invalid_request` zero fetch, treats non-list top-level responses as `provider_error`, and returns only `{interaction_id, forwarded_calls:[{status}]}`.
- **Caller-context compatibility:** strict gating only when `settings.transfer_gate === true`; absent/false markers preserve the exact Phase 4 rota path and nine-key output.

## Deviations from Plan

None - plan executed exactly as written.

- No migration, Phase 1-6 source/test/doc, UI, package.json or 07-02 file was modified. `.planning/ROADMAP.md`, `.planning/STATE.md`, `.planning/REQUIREMENTS.md` were deliberately not modified and no GSD tracking commands were run per execution instructions; only this SUMMARY file was added in `.planning/`.

## Issues Encountered

- Node emits the pre-existing `MODULE_TYPELESS_PACKAGE_JSON` warning when importing `.ts` modules without `"type": "module"`; it is informational and was not changed (package.json untouched).
- Plan 07-02 executor commits interleaved on the shared branch during execution; exact-path staging/commits kept this plan's files isolated and the full suite (including those concurrent files) passed.
- No network, hosted Supabase/Sarvam/Vobiz calls, `.env.local` reads, secrets or new dependencies were used.

## User Setup Required

None - no external service configuration or new dependency required. Real Sarvam outbound caller ID/same-agent dialling and real analytics `forwarded_calls` responses remain Pending/BLOCKED until the Plan 07-07 real-phone checkpoint and are not claimed here.

## Next Phase Readiness

- Ready for Plans 07-04 (followups-call `call_now` using `createSarvamOutboundPort`/`buildCallbackAgentVariables` and `createSupabaseTransferStore.updateTransferSettings`), 07-05 (dispatch-due outbound port, transfer-sync analytics port and knowledge-publish transfer store), and 07-06 (UI consumes gate semantics; browser transfer reads remain via the 016 gated view).
- All new and existing targeted tests pass zero-dependency; full `tests/*.test.mjs` suite reports 998 passing, 0 failing.
- Unvalidatable live-provider behavior: real Sarvam outbound call, business-number caller ID and same-agent reuse; real analytics forwarded_calls transfer outcomes; hosted `update_transfer_settings` execution — all deferred to Plan 07-07's real-phone/blocking checkpoint.

## Tests Run

- `node --test tests/phase7-outbound-sarvam.test.mjs` - 15 passed, 0 failed
- `node --test tests/phase7-transfer-gate.test.mjs` - 17 passed, 0 failed
- `node --test tests/phase7-transfer-analytics.test.mjs` - 11 passed, 0 failed
- `node --test tests/phase7-caller-context-gate.test.mjs` - 7 passed, 0 failed
- `node --test tests/phase4-caller-context.test.mjs` - 20 passed, 0 failed (legacy compatibility green)
- `node --test tests/phase2-decision-rules.test.mjs` - 8 passed, 0 failed
- `node --test tests/phase7-migration-static.test.mjs tests/phase6-deployment.test.mjs tests/phase2-decision-rules.test.mjs supabase/functions/_shared/sarvam.test.ts` - 83 passed, 0 failed
- `node --test tests/*.test.mjs` (all `tests/*.test.mjs` files) - 998 passed, 0 failed (35.3s)

## Self-Check: PASSED

- Created files verified present: `supabase/functions/_shared/outbound-sarvam.ts`, `outbound-store-supabase.ts`, `transfer-gate.ts`, `transfer-store-supabase.ts`, `transfer-analytics.ts`, `caller-context.ts`, and all four `tests/phase7-*.test.mjs` files.
- Commits verified in ancestry: `a3061c0`, `6e96563`, `63f8fa4`.
- Full summary written at `.planning/phases/07-follow-ups-callbacks-transfers/07-03-SUMMARY.md`.

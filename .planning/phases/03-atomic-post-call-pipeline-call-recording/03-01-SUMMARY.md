---
phase: 03-atomic-post-call-pipeline-call-recording
plan: 01
subsystem: backend
tags:
  - supabase-edge-functions
  - typescript
  - webhook-security
  - hmac-sha256
  - pii-masking
  - lead-scoring
  - wallet-billing
  - inbound-pipeline
requires:
  - phase: 02-agent-design-script-and-knowledge
    provides: Frozen output-variable contract (`validateExtractedVariables`, `OUTPUT_VARIABLE_NAMES`, `blankVariables`) and ticket decision table (`ticketDecisionFromVariables`, `ticketPriority`)
  - phase: 01-day-0-setup-secure-schema-seed-foundation
    provides: Shared transport/log helpers and Phase 1 schema conventions (`rates`, `settings.scoring`)
provides:
  - Sarvam raw-body HMAC-SHA256 signature + 300-second timestamp verifier (`webhook-signature.ts`)
  - Single E.164 / withheld caller identity normaliser (`phone.ts`)
  - PRIV-01 card-like and OTP/PIN transcript masking (`privacy.ts`)
  - CALLER-05 lead scoring with configured weights/bands and forced spam/do_not_call closure (`scoring.ts`)
  - WALLET-02 billed-minutes, IST call-date and client-rate charge arithmetic (`wallet.ts`)
  - PIPE-09 quoted-price mismatch check against confirmed catalog rows (`quote-check.ts`)
  - PIPE-01/PIPE-06 callback-time resolver to UTC due_at with verbatim requested text (`callback-time.ts`)
  - Deterministic `normaliseInboundPayload` plan envelope composing the Phase 2 contracts (`inbound-payload.ts`)
affects:
  - Phase 03 Plan 02 (SQL `apply_inbound_result` consumes the envelope)
  - Phase 03 Plan 03 (`webhook-sarvam`/`retry-events` handlers)
  - Phase 03 Plan 04 (fixture signing)
  - Phase 4 (live tool/hook routes reuse phone/scoring/wallet)
  - Phase 7/8 (callbacks, reports, billing reuse shared modules)

actuals:
  tokens: 29730
  tasks: 3
  commits: 3

tech-stack:
  added: []
  patterns:
    - Pure erasable TypeScript shared modules (no Node imports, env reads or I/O) runnable under Node v26 and Deno
    - Web Crypto global `crypto.subtle` HMAC-SHA256 with constant-time hex comparison
    - Test-only `node:test` zero-dependency suites

key-files:
  created:
    - supabase/functions/_shared/webhook-signature.ts
    - supabase/functions/_shared/phone.ts
    - supabase/functions/_shared/privacy.ts
    - supabase/functions/_shared/scoring.ts
    - supabase/functions/_shared/wallet.ts
    - supabase/functions/_shared/quote-check.ts
    - supabase/functions/_shared/callback-time.ts
    - supabase/functions/_shared/inbound-payload.ts
    - tests/phase3-webhook-security.test.mjs
    - tests/phase3-scoring-wallet.test.mjs
    - tests/phase3-inbound-payload.test.mjs
  modified: []

key-decisions:
  - "Signature verification computes HMAC-SHA256 over `${timestamp}.${rawBody}` with the full injected secret (prefix included), enforces a 300-second symmetric window, and returns only `{ok, reason}` codes."
  - "Caller identity comes solely from `user_phone_number`; invalid or withheld values become one anonymous contact per call rather than a shared unknown contact."
  - "Wallet charge is ceil(duration / increment) x client rate selected by IST call date (effective_from <= call date), with no provider cost/margin fields anywhere."
  - "Quote mismatch treats any quoted amount with no matching eligible row as `quoted_amount_not_published`; the required unconfirmed/unitless Zencelo case is detected before the amount reason so it returns `quoted_item_unconfirmed_or_unitless`."
  - "`normaliseInboundPayload` reuses Phase 2 contracts unchanged, keeps out-of-enum raw values in `raw_out_of_enum`, and re-exports `isRepeatCallerWithin7Days` for Plan 03-03."

patterns-established:
  - "Shared pipeline logic lives in `supabase/functions/_shared/` as pure, zero-dependency TypeScript modules with shared node:test files."
  - "Webhook signature verification happens over exact raw body text before JSON parsing; results carry reason codes only, never secrets or payload data."
  - "Plan envelope keys are deterministic and contain only plan inputs/flags, leaving multi-table idempotency to `apply_inbound_result`."

requirements-completed:
  - PIPE-01
  - PIPE-02
  - PIPE-06
  - PIPE-07
  - PIPE-09
  - CALLER-01
  - CALLER-02
  - CALLER-05
  - WALLET-02
  - PRIV-01

duration: 25min
completed: 2026-12-19
status: complete
---

# Phase 3 Plan 01: Shared Pure Modules Summary

**Pure zero-dependency contracts for webhook HMAC verification, E.164/withheld caller identity, PRIV-01 transcript masking, CALLER-05 scoring, WALLET-02 charging, quote-mismatch safety and the deterministic `normaliseInboundPayload` plan envelope**

## Performance

- **Duration:** ~25 min
- **Started:** 2026-12-19T11:04:00+05:30
- **Completed:** 2026-12-19T11:30:00+05:30
- **Tasks:** 3
- **Files modified:** 11 created

## Accomplishments

- Added Sarvam raw-body HMAC-SHA256 signature verification with `sha256=` parsing, numeric timestamp validation, 300-second window (past/future), constant-time compare, and reason-only results.
- Added Indian E.164/withheld phone identity normalisation and PRIV-01 card-like 13-19 digit + OTP/PIN/password masking over nested transcript JSON.
- Added section-6 lead scoring (85-hot worked example, bands, spam/do_not_call forced closed, empty extraction unchanged), WALLET-02 ceil/IST/rate-change arithmetic, quoted-price mismatch checks and callback-time resolution.
- Added `normaliseInboundPayload` returning the exact 45-key plan envelope, reusing Phase 2 `validateExtractedVariables`, `ticketDecisionFromVariables` and `ticketPriority` unchanged and re-exporting `isRepeatCallerWithin7Days`.
- Verified locally with zero dependencies: `node --test tests/phase3-webhook-security.test.mjs tests/phase3-scoring-wallet.test.mjs tests/phase3-inbound-payload.test.mjs` — 44 tests, 44 passing.

## Task Commits

Each task was committed atomically:

1. **Task 1: Webhook signature, caller-identity normaliser and PII transcript masking modules** — `1f1a047` (feat)
2. **Task 2: Lead scoring, wallet charge, quoted-price mismatch and callback-time modules** — `8ebc57a` (feat)
3. **Task 3: Inbound payload normaliser and plan-envelope builder** — `275dc42` (feat)

## Files Created/Modified

- `supabase/functions/_shared/webhook-signature.ts` — HMAC-SHA256 raw-body signature + 300 s timestamp verifier (reason codes only)
- `supabase/functions/_shared/phone.ts` — E.164 normaliser and withheld/unparseable classifier
- `supabase/functions/_shared/privacy.ts` — card-like and OTP/PIN/password transcript masking
- `supabase/functions/_shared/scoring.ts` — CALLER-05 score/band/signals/breakdown calculator
- `supabase/functions/_shared/wallet.ts` — billed minutes, IST call-date rate selection and call charge
- `supabase/functions/_shared/quote-check.ts` — quoted-items vs confirmed active unit-bearing catalog check
- `supabase/functions/_shared/callback-time.ts` — ISO +05:30 callback datetime to UTC due_at resolver
- `supabase/functions/_shared/inbound-payload.ts` — deterministic `normaliseInboundPayload` plan envelope
- `tests/phase3-webhook-security.test.mjs` — 11 tests
- `tests/phase3-scoring-wallet.test.mjs` — 14 tests
- `tests/phase3-inbound-payload.test.mjs` — 19 tests

## Decisions Made

- Signature verifier keeps all inputs injected (no env reads) and never logs or echoes secret/signature/body.
- Withheld/unparseable caller numbers always become `{phone_e164:null, withheld:true}`; no other payload field supplies identity.
- Scoring uses per-key fallback to the seeded `DEFAULT_SCORING` while allowing `settings.scoring` overrides; spam/do_not_call closure happens after signal summation and sets `forced_closed_reason`.
- Quote mismatch flags unconfirmed-only brand/series mentions ahead of amount mismatch so the required unitless/unconfirmed Zencelo case reports `quoted_item_unconfirmed_or_unitless`; matching eligible amounts still pass.
- Payload normaliser prefers `output_agent_variables` over `final_agent_variables`, treats missing/invalid metadata defensively, and never mutates its inputs (verified with deep-frozen inputs).

## Deviations from Plan

### Implementation Notes

1. **Quote-check reason precedence (Task 2)** — The plan's action text lists amount mismatch before unconfirmed/unitless mention, but its required `Schneider Zencelo ₹220` unconfirmed/unitless test expects `quoted_item_unconfirmed_or_unitless` even when no eligible row exists (where the amount would otherwise fail first). Implemented the unconfirmed-only mention check before the amount check. Eligible-item wrong amounts still return `quoted_amount_not_published`.
2. **`+91`-prefixed invalid Indian numbers (Task 1)** — `phone.ts` rejects any number carrying `+91` that fails the Indian mobile shape (e.g. `+91 5551234567` -> null) instead of letting it fall through to the generic `+` 10-15 digit rule, preventing invalid Indian mobiles from becoming contacts. Other country `+` numbers remain kept as-is.

**Total deviations:** 0 auto-fixed; 2 minor implementation choices documented above. No scope creep.

## Issues Encountered

None — test expectation arithmetic was corrected inline during task verification (duration/ended_at, IST rate date, purchase-visit bonus) before each task commit.

## User Setup Required

None — no external service configuration required. No secrets, env reads, network or database access used.

## Next Phase Readiness

- Plan 03-02 `apply_inbound_result` can consume the exact 45-key envelope (`interaction_id` through `review_flags`, including `ticket_plan`, `callback`, `quote_check`, `score_plan`, `wallet_plan`).
- Plan 03-03 `webhook-sarvam`/`retry-events` can import `verifySarvamSignature`, `normaliseInboundPayload`, `extractInteractionId` and `isRepeatCallerWithin7Days`.
- Plan 03-04 fixture signer can use `computeSarvamSignature` with raw body strings.
- No blockers.

## Verification

- `node --test tests/phase3-webhook-security.test.mjs tests/phase3-scoring-wallet.test.mjs tests/phase3-inbound-payload.test.mjs` — 44 tests, 44 pass, 0 fail, zero npm dependencies.
- Static source checks in the test files confirm no `node:` imports, env reads, I/O or forbidden wallet fields; inbound payload imports Phase 2 contracts unchanged and exposes the explicit re-export.

## Self-Check: PASSED

All 11 created files and the SUMMARY exist, and commits `1f1a047`, `8ebc57a` and `275dc42` are ancestors of HEAD.

---
phase: 03-atomic-post-call-pipeline-call-recording
review: 03-REVIEW.md
reviewed: 2026-12-19
disposition: all_fixed
findings_total: 12
findings_fixed: 12
findings_wont_fix: 0
findings_deferred: 0
---

# Phase 3 Code Review Disposition

**Review:** `.planning/phases/03-atomic-post-call-pipeline-call-recording/03-REVIEW.md`
**Date:** 2026-12-19
**Verdict:** `issues_found` (0 critical, 1 high, 5 medium, 4 low, 2 info)
**Disposition:** **ALL 12 findings fixed** via `gsd-code-fixer`, committed atomically (one commit per finding/group), then re-verified locally and on the non-production hosted test project.

| ID | Severity | Finding (short) | Fix commit | Resolution | Verified |
|---|---|---|---|---|---|
| CR-03-01 | High | Late/out-of-order older call supersedes newer open callback | `0cc99ae` | Callback supersede is age-aware (only callbacks from older source calls are superseded) and inserts only when no newer open callback exists; verification SQL proves late older event preserves newer callback. | Local tests + `phase3_verification.sql` HTTP 201 on hosted test project |
| CR-03-02 | Medium | CLI `--expired` 301 s margin vs inclusive 300 s server window accepted at 300 s under <1 s clock skew (confirmed live) | `346a2c0` | Exported `EXPIRED_TIMESTAMP_MARGIN_SEC = 330`; comments/tests/runbook aligned; server 300 s inclusive window unchanged per plan. | Hosted live `--expired` now HTTP 401 `expired`; no new `webhook_events` row |
| CR-03-03 | Medium | Bookkeeping helpers could flip `processed` webhook events | `eac324c` | `mark_webhook_event_failed` / `mark_webhook_event_ignored` update only `received`/`failed` rows and raise clear markers; verification SQL proves processed rows cannot change. | Local tests + hosted verification SQL HTTP 201 |
| CR-03-04 | Medium | Existing-call withheld repeat apply left orphan anonymous contact / inconsistent links | `de9cbac` | Existing call's contact is looked up/reused for withheld repeat applies; unused just-created contact removed; verification SQL proves one anonymous contact with consistent ticket/followup links. | Local tests + hosted verification SQL HTTP 201 |
| CR-03-05 | Medium | Store pre-filtered catalog to confirmed+active, making unconfirmed/inactive quote-mention branch unreachable | `8c36981` | Store loads all catalog rows for quote checking (retaining `getConfirmedCatalog` port name for compatibility); quote-check eligibility filter decides amounts; store + handler tests added for mention-only and priced quotes. | Local tests |
| CR-03-06 | Medium | PRIV-01 card masking missed dot/spaced-hyphen/double-space forms; OTP ceiling left 20+ digit runs raw | `53be789` | Card separators broadened within 13–19 digits; OTP masking upper bound removed preserving separators; regression tests added. | Local tests + hosted masked transcript check (no raw card/OTP digits) |
| CR-03-07 | Low | Retry exhaustion drifted from persisted tries; mark failure silently swallowed | `4a8d2fe` | Retry exhaustion derives from persisted tries returned by `markEventFailed`; marking failures log id-only; tests updated/added. | Local tests |
| CR-03-08 | Low | Leading-zero explicit `--timestamp` signed non-canonical string and failed server verification | `3c8f9ff` | Explicit fixture timestamps canonicalised before signing; CLI/build test added. | Local tests |
| CR-03-09 | Low | Numeric-string `duration` dropped (e.g., `"61"`) | `7808f7e` | Finite non-negative numeric-string durations parsed; invalid values rejected; normaliser tests added. | Local tests |
| CR-03-10 | Low | Unbounded pre-auth body read on public webhook | `421750c` | 1 MB request body cap enforced via Content-Length and capped stream read before signature/JSON parsing → 413 `payload_too_large`; handler test + runbook note added. | Local tests |
| CR-03-11 | Info | Runbook wording implied transcript string / score_history breakdown | `5a98d21` | Runbook clarifies `calls.transcript` is a jsonb array of turn objects (`role`, `en_text`, `indic_text`) with `jsonb_pretty` query wording, and `score_history` entries carry `signals` with separate `score_breakdown`. | Runbook static tests |
| CR-03-12 | Info | Dead/no-op code (`void options`/unused `now`, voided import, `v_call_contact_id` no-op) | `de1ceee` (SQL part in `de9cbac`) | Unused options/now wiring and voided import removed; `v_call_contact_id` aligned with CR-03-04 fix. | Local tests |

## Verification summary

- **Local tests:** all 10 Phase 3 test files → **116 pass, 0 fail**; Phase 2 + Phase 1 static regression set → **139 pass, 0 fail**; frozen migrations `001`–`009` unchanged.
- **Hosted test project (`wbuqyyyucicobxygadfq`, non-production):** updated `011_apply_inbound_result.sql` re-applied HTTP 201; `supabase/tests/phase3_verification.sql` re-run HTTP 201 with no exceptions; `webhook-sarvam` and `retry-events` redeployed (version 4, `verify_jwt: false`); live smoke signed fixture 200 processed, duplicate 200 duplicate:true, `--expired` 401 expired, tamper 401 bad_signature, no-signature 401 missing_signature; negative checks created no rows. Synthetic fixture rows + synthetic rate row cleaned back to seed baseline after the 03-04 checkpoint was recorded.
- **Plan 03-04 checkpoint:** `docs/runbook-phase3.md` Step 8 table 29/29 rows recorded `pass` (`9529422`); `03-04-SUMMARY.md` complete (`f665de0`).

**Open/won't-fix:** none. No findings deferred. Residual scope note: real Sarvam-delivered production calls remain gated by Phase 2's pending manual Vobiz number/deployment and will be tested once staging telephony exists; production Supabase project must be created in Mumbai `ap-south-1` later.

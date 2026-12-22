---
phase: 09-hardening-launch-acceptance-go-live
plan: 03
subsystem: security-privacy
tags: [dpdp, sec-05, privacy, masking, callback-hours, do-not-call, erasure, sql-verification, sql-hygiene]
requires:
  - 06-14
  - 07-07
  - 08-10
provides:
  - Local zero-dependency SEC-05 DPDP contract checker CLI with honest hosted-gate fields
  - Zero-dependency privacy masking, prompt/config disclosure, flagged-baseline and script purity tests
  - Rollback-only synthetic SQL verification for callback-hour gates, do-not-call and full contact erasure
affects:
  - 09-04 runbook/go-no-go hosted DPDP walkthrough (consumes checker honesty fields; hosted walkthrough remains blocked)
tech-stack:
  added: []
  patterns:
    - Zero-dependency Node ESM checker using node:fs, node:path, node:url only (no network/env/subprocess)
    - Native TypeScript stripping unit tests for supabase/functions/_shared/privacy.ts
    - Single BEGIN ... ROLLBACK SQL verification with DO blocks, dynamic EXECUTE fixture writes and fixed synthetic ids
key-files:
  created:
    - scripts/phase9-dpdp-check.mjs
    - supabase/tests/phase9_dpdp_verification.sql
    - tests/phase9-dpdp-contract.test.mjs
  modified: []
decisions:
  - Local DPDP checker reports fixed honesty fields (hosted_walkthrough pending_checkpoint; launch_disclosure_gate BLOCKED_PENDING_HOSTED_BASELINE_VERIFICATION) and never claims hosted compliance
  - Forbidden literals counted with word-bounded secret patterns so mask_phone_e164 is not a false positive
  - SQL verification records that card/OTP masking is proven by pure/static privacy.ts tests while SQL proves DB callback-hour, DNC and erasure guarantees
metrics:
  duration: 12 min
  completed: 2026-12-22
status: complete
actuals:
  tokens: 19518
  tasks: 3
  commits: 3
---

# Phase 9 Plan 03: Local SEC-05 DPDP Contract Summary

Zero-dependency local SEC-05 DPDP contract: an honest local checker CLI (prompt/template/config disclosure, never-request card/OTP/password rule, privacy masking exports, SQL DNC/callback-hours/erasure guards, flagged Phase 2 Nagaraj baseline), exhaustive pure masking/pipeline-wiring/script-purity tests, and rollback-only synthetic SQL verification of callback-hour gates, do-not-call and DPDP contact erasure. Hosted DPDP walkthrough remains explicitly pending the 09-04 blocking checkpoint; the flagged Nagaraj baseline is not cleared locally.

## What Shipped

- **`scripts/phase9-dpdp-check.mjs`** — zero-dependency ESM CLI (`--json`, optional `--root`) exporting `runDpdpCheck({root})`. Emits exact `{ok, local_contract_checks, hosted_walkthrough, launch_disclosure_gate, forbidden_literals_found}`. Checks all 10 local contract items; prints no file contents/secrets; exits 0 only when all local checks pass and `forbidden_literals_found` is 0; always reports `hosted_walkthrough: 'pending_checkpoint'` and `launch_disclosure_gate: 'BLOCKED_PENDING_HOSTED_BASELINE_VERIFICATION'`.
- **`tests/phase9-dpdp-contract.test.mjs`** — 15 zero-dependency tests covering CLI JSON/human contract, honesty fields, fail-closed missing/mutated file cases, script source purity, generated package/template/config/versions disclosure and launch mapping, flagged Nagaraj baseline documentation, card/OTP/transcript masking (native TS import of `privacy.ts`), `inbound-payload.ts` masking wiring, SQL rollback/DO-block/synthetic hygiene, PASS-marker coverage, and unchanged package pins.
- **`supabase/tests/phase9_dpdp_verification.sql`** — NOT A MIGRATION, test-project-only, synthetic-only single `begin; ... rollback;` verification with six DO blocks and dynamic EXECUTE fixture writes. Proves callback gate default-off, `callback_open_at` same-day/overnight/day/start=end boundaries, `settings_gate_guard` incomplete rejection and complete acceptance; `create_followup` `contact_do_not_call`, `claim_followup_call_now` DNC/blocked refusal, `claim_due_callbacks` zero claims when gate closed/wallet non-positive/outside hours and DNC cancellation with `last_error_code='do_not_call'` plus a callable positive-claim proof; full `erase_contact` deletion/anonymisation/ticket_events clearing/raw-row removal/wallet detach+ledger sum/one `contact_erase` audit row with reason+counts only and no PII; actor denials and zero-leftover rollback scope.

## Verification

- `node --test tests/phase9-dpdp-contract.test.mjs` → 15 tests, 15 pass, 0 fail.
- `node --test tests/*.test.mjs` → 1431 tests, 1431 pass, 0 fail, 0 skipped on final rerun (includes concurrent Phase 9 plans 09-01/09-02 test files present in the shared workspace; earlier run with fewer concurrent files was 1413/1413).
- `node scripts/phase9-dpdp-check.mjs --json` → exit 0, `ok: true`, all 10 local checks true, `hosted_walkthrough: 'pending_checkpoint'`, `launch_disclosure_gate: 'BLOCKED_PENDING_HOSTED_BASELINE_VERIFICATION'`, `forbidden_literals_found: 0`.

## Coverage of Must-Haves

- **Local checker truth**: all 10 named checks implemented; disclosure literal `This is an AI assistant, and this call may be recorded.` required in generated hook-off prompt and `staging-config.greeting_default`; template requires `{{GREETING}}`/`{{GREETING_RULE}}`; launch `v1-hook-off` maps to generated hook-off prompt; never-request + politely stop/do-not-repeat rule required; `privacy.ts` exports `maskCardLikeDigits`/`maskOtpLikeNumbers`/`maskTranscript`; 011 ORs `do_not_call` + cancels open outbound follow-ups; 016 DNC refusal/cancellation/claim checks + `callback_open_at` checks; 013 `erase_contact` deletes contacts/calls/notes/follow-ups and anonymises tickets with `Contact erased`; runbook records flagged Nagaraj baseline. Missing/mutated files fail closed (tested).
- **Masking tests**: card runs 13–19 digits with space/dot/hyphen grouping mask digits preserving separators; 12/20-digit and short runs unchanged; OTP-like keywords mask 4+ digits case-insensitively with prefix punctuation preserved; <4 digits and unrelated digits unchanged; nested transcript masking preserves keys/numbers/booleans/null, does not mutate input, disabled returns same reference; masked outputs contain no raw card/OTP digits.
- **Pipeline wiring**: `inbound-payload.ts` imports `maskTranscript` from `./privacy.ts` and applies `ctx.maskPii === true` into the normalised transcript that flows into the envelope.
- **SQL hygiene**: NOT A MIGRATION/test-project-only/synthetic-only header, single begin/rollback (first/last statements), zero bare DDL/DML outside DO blocks, synthetic `+9190000000xx` phones, fixed 9xx UUIDs, synthetic `@example.invalid` emails, synthetic bigint ids, no secret-shaped literals or `.env.local`, PASS markers for callback hours/DNC/erasure/anonymisation/wallet sum/audit/no PII/leftover, file outside `supabase/migrations`.
- **Constraints**: only the three allowed files created; zero packages added (package pins asserted unchanged); no UI/source/migration 001–023 edits; no `.env.local` read or hosted/provider/network action; no real PII; no STATE.md/ROADMAP.md update per assignment.

## Deviations from Plan

- **Concurrent workspace commit attribution**: another Phase 9 executor running in the same shared main workspace committed `scripts/phase9-dpdp-check.mjs` inside `6726702` (`feat(09): add audit hardening migration and DPDP check script`) and `supabase/tests/phase9_dpdp_verification.sql` inside `a16bbf0` (`test(09): add DPDP verification SQL`) while this plan was executing. The committed blob hashes match the local working files exactly (`67d0af1…` and `d25165d…`), and the plan's test file was committed separately as `c5341b4` (`test(09-03): add Phase 9 DPDP contract tests`). No history rewrite was attempted.
- **Forbidden-literal boundary**: initial literal scan flagged the substring `sk_phone_e164` inside migration 016's `mask_phone_e164`; fixed with word-bounded secret patterns (`\bsk_…`, `\bwhsec_…`) so real secret-shaped tokens still count while normal SQL identifiers do not.
- **Transient concurrent failure**: the first full-suite run hit a failure in the concurrently edited `tests/phase9-audit-coverage.test.mjs` (missing `'manual'` marker in the 09-02 verification SQL while that plan was mid-commit). After the concurrent plan committed `8b08b9f`, the full suite passed 1413/1413; no Phase 9-02 file was modified by this plan.

## Remaining Gate / Honesty

- Hosted DPDP compliance is **not** claimed: `launch_disclosure_gate` stays `BLOCKED_PENDING_HOSTED_BASELINE_VERIFICATION` and `hosted_walkthrough` stays `pending_checkpoint` because the flagged Phase 2 Nagaraj `app_version = 3` baseline still has no AI/recording disclosure and unconfirmed specifics. Plan 09-04 hosted prompt refresh/release and real staging/live call walkthrough plus go/no-go remain blocking. `supabase/tests/phase9_dpdp_verification.sql` has not been executed on the hosted test project here.

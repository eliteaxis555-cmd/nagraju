---
phase: 03-atomic-post-call-pipeline-call-recording
plan: 04
subsystem: operator-verification
tags:
  - supabase-edge-functions
  - webhook-fixtures
  - hmac-signing
  - operator-cli
  - runbook
  - hosted-checkpoint
  - typescript
  - node-test
requires:
  - phase: 03-atomic-post-call-pipeline-call-recording
    plan: 01
    provides: Shared modules (webhook-signature computeSarvamSignature/verifySarvamSignature, inbound-payload normaliseInboundPayload, scoring/wallet/quote/callback/privacy) used by the fixtures, CLI and tests
  - phase: 03-atomic-post-call-pipeline-call-recording
    plan: 02
    provides: Migrations 010/011 and rolled-back phase3_verification.sql verified at the hosted checkpoint
  - phase: 03-atomic-post-call-pipeline-call-recording
    plan: 03
    provides: webhook-sarvam/retry-events Edge entries and createWebhookHandler used by the mocked-store fixture tests and deployed/verified at the hosted checkpoint
provides:
  - "supabase/staging/fixtures/webhook-fixtures/inbound-webhook-fixtures.json - 15 synthetic-only Sarvam inbound webhook fixtures (section-3 payload fields, 26 output variables in output and final variables, synthetic +9190000000xx numbers, expected outcome/ticket/callback/flags/score/wallet blocks)"
  - "scripts/webhook-fixture.ts - zero-dependency Node native-TS operator CLI exporting buildSignedFixtureRequest, parseFixtureCliArgs, selectWebhookFixture and summariseDryRun; reuses shared computeSarvamSignature; secret read only from process.env.SARVAM_WEBHOOK_SIGNING_SECRET in guarded main; supports --dry-run/--tamper/--expired/--no-signature/--timestamp"
  - "docs/runbook-phase3.md - Phase 3 operator runbook (prerequisites, 010->011 paste order, rolled-back verification SQL, --no-verify-jwt deploy of webhook-sarvam + retry-events, Edge secret names, signed fixture commands for all 15 fixtures, duplicate/401/500 semantics, optional wallet rate, read-only queries, retry-events curl, Phase 4/8 boundaries, Step 8 results table with 29 reported pass rows)"
  - "tests/phase3-fixtures.test.mjs - fixture schema/privacy checks plus normaliser and mocked-store handler tests for every fixture (processed, duplicate, tamper/expired/missing signature 401, masking, scoring, wallet, no PII in responses/logs)"
  - "tests/phase3-fixture-cli.test.mjs - CLI arg parsing, fixture selection, signed header/body construction verified via verifySarvamSignature, tamper/expired/no-signature, dry-run privacy, static source and local spawn smoke checks"
  - "tests/phase3-runbook.test.mjs - static runbook coverage, paste order, fixture commands, secret/PII/placeholder/cron.schedule scans and Step 8 pass/fail observation checks"
affects: [phase-04, phase-08, phase-09]

actuals:
  tokens: 37723
  tasks: 4
  commits: 4

tech-stack:
  added: []
  patterns:
    - "Synthetic-only webhook fixtures: every fixture marked synthetic_test_only, +9190000000xx numbers, 20261218/synthetic-* interaction ids, all 26 output-variable keys in both output and final variables, expected block covering outcome/ticket/callback/visit/transfer/review flags/score/wallet"
    - "Fixture CLI reuses shared computeSarvamSignature (no duplicated HMAC); secret read only from process.env.SARVAM_WEBHOOK_SIGNING_SECRET inside guarded main; dry-run and live summaries exclude secret, signature value, headers and body content; fetch appears once inside main after the --dry-run early return"
    - "Runbook results table records only reported non-secret observations: rows start Pending, a pass/fail row must carry a reported observation, unreported items stay Pending/OPEN; no secret values or real PII recorded"
    - "Hosted verification uses the non-production test project wbuqyyyucicobxygadfq with --no-verify-jwt deployments, signed synthetic fixture sends, read-only SELECT checks and cleanup back to the seed baseline for Phase 4"

key-files:
  created:
    - supabase/staging/fixtures/webhook-fixtures/inbound-webhook-fixtures.json
    - scripts/webhook-fixture.ts
    - docs/runbook-phase3.md
    - tests/phase3-fixtures.test.mjs
    - tests/phase3-fixture-cli.test.mjs
    - tests/phase3-runbook.test.mjs
  modified: []

key-decisions:
  - "15 synthetic fixtures cover normal/basic branch info, confirmed-price price enquiry, house-construction estimate, urgent negative complaint, manual callback with date/time, planned visit, withheld callback number, empty abandoned call, spam, do-not-call, quoted-price mismatch, out-of-enum extraction, unknown-item product followup, transferred call and callback with unclear time; every raw uses the section-3 field set and both output/final variables carry all 26 keys."
  - "The fixture CLI signs raw JSON bytes with the shared computeSarvamSignature module; --tamper signs the original body then sends body + one trailing space, --expired signs a safe-margin past timestamp when no explicit --timestamp is supplied, and --no-signature omits the signature without requiring the secret."
  - "Runbook Step 8 records only orchestrator/user-reported non-secret observations; all 29 rows were reported pass after the hosted checkpoint and no secret values or real PII were written into the runbook, fixtures, tests or summary."
  - "Hosted checkpoint verification on the non-production test project confirmed migrations 010/011, rolled-back verification SQL, --no-verify-jwt deployments of webhook-sarvam and retry-events, all 15 fixture sends processed, duplicate 200 duplicate, tamper/expired/no-signature 401s, masking, optional wallet charge, read-only queries and retry-events 401/200 counts."
  - "After recording the hosted checks, synthetic fixture rows and the synthetic rate row were cleaned back to the seed baseline (events 0, synthetic_calls 0, synthetic_contacts 0, rates 0) and phase3_verification.sql passed HTTP 201 on the clean baseline, leaving the test project ready for Phase 4."

patterns-established:
  - "Reusable synthetic signed-fixture pattern and operator CLI conventions for later tool/hook failure drills (Phase 4) and runbook-driven hosted verification."
  - "Honest checkpoint results table: only reported observations are recorded as pass/fail; unreported rows remain Pending/OPEN, enforced by static tests."
  - "Zero-dependency node:test coverage for fixture schemas, CLI helpers/source safety and runbook static assertions alongside mocked-store handler tests."

requirements-completed: [PIPE-01, PIPE-02, PIPE-11]

coverage:
  - id: D1
    description: "Synthetic-only inbound webhook fixture JSON (15 fixtures) with section-3 payload fields, all 26 output-variable keys in output/final variables, synthetic numbers/ids and expected outcome/ticket/callback/flags/score/wallet blocks"
    requirement: "PIPE-01"
    verification:
      - kind: unit
        ref: "node --test tests/phase3-fixtures.test.mjs (fixture schema, privacy, normaliser expectations and mocked-store handler processed/duplicate/401 checks)"
        status: pass
    human_judgment: false
  - id: D2
    description: "Signed fixture operator CLI scripts/webhook-fixture.ts reusing shared computeSarvamSignature with --dry-run/--tamper/--expired/--no-signature/--timestamp, secret only from env in guarded main and no secret/signature/body output"
    requirement: "PIPE-02"
    verification:
      - kind: unit
        ref: "node --test tests/phase3-fixture-cli.test.mjs (helper signing/tamper/expired/no-signature, dry-run privacy, static source and local spawn smoke checks)"
        status: pass
    human_judgment: false
  - id: D3
    description: "Phase 3 operator runbook with prerequisites, 010->011 paste order, verification SQL, --no-verify-jwt deploy, Edge secret names, signed fixture commands, duplicate/401/500 semantics, optional wallet rate, read-only queries, retry-events curl, Phase 4/8 boundaries and honest Step 8 results table"
    requirement: "PIPE-11"
    verification:
      - kind: unit
        ref: "node --test tests/phase3-runbook.test.mjs (static coverage, privacy/secret scans and Step 8 pass/fail observation checks)"
        status: pass
      - kind: manual_procedural
        ref: "docs/runbook-phase3.md Step 8 results table (29/29 rows reported pass on non-production test project wbuqyyyucicobxygadfq)"
        status: pass
    human_judgment: true
    rationale: "The hosted test-project apply/deploy/fixture observations were executed and reported by the orchestrator (no Supabase credentials or network in the executor environment); local tests verify the runbook and fixtures statically and with mocked stores only."

duration: 60 min
completed: 2026-12-19
status: complete
---

# Phase 03 Plan 04: Synthetic Webhook Fixtures, Signed Fixture CLI & Operator Runbook Summary

**Synthetic Sarvam webhook fixture set (15 pipeline branches), zero-dependency HMAC-signing fixture CLI, Phase 3 operator runbook with 29 reported hosted-checkpoint rows, and local/static tests proving normalisation, masking, duplicate and 401/500 semantics**

## Performance

- **Duration:** ~60 min (Tasks 1-3 plus hosted checkpoint interval)
- **Started:** 2026-12-19T12:50:00+05:30
- **Completed:** 2026-12-19T14:05:00+05:30
- **Tasks:** 4/4 completed (Task 4 blocking hosted checkpoint resolved and recorded from reported observations)
- **Files created:** 6 (plus this SUMMARY)

## Accomplishments

- `supabase/staging/fixtures/webhook-fixtures/inbound-webhook-fixtures.json`: 15 synthetic-only fixtures (`synthetic_test_only: true`, `+9190000000xx` numbers, `20261218/synthetic-*` interaction ids) covering basic branch info, confirmed-price Legrand Allzy enquiry (with synthetic card-like/OTP digits for masking), house-construction estimate, urgent negative complaint, manual callback with time, planned visit, withheld callback number, empty abandoned call, spam, do-not-call, quoted-price mismatch, out-of-enum extraction, unknown-item product followup, transferred complaint and callback with unclear time. Every raw payload carries all 13 section-3 keys and both `output_agent_variables` and `final_agent_variables` carry all 26 output-variable keys; each fixture has an expected outcome/ticket/callback/visit/transfer/review-flags/score/wallet block.
- `scripts/webhook-fixture.ts`: Node v26 native-TS operator CLI exporting `parseFixtureCliArgs`, `selectWebhookFixture`, `buildSignedFixtureRequest` and `summariseDryRun`. It reuses shared `computeSarvamSignature` (no duplicated HMAC), reads `SARVAM_WEBHOOK_SIGNING_SECRET` only from `process.env` inside the guarded `main`, supports `--fixture`, `--url`, `--timestamp`, `--dry-run`, `--tamper`, `--expired` and `--no-signature`, strips URLs in dry-run summaries and never prints the secret, signature value, headers or request body. `fetch` appears once inside `main` after the dry-run early return.
- `docs/runbook-phase3.md`: operator sequence covering Step 0 prerequisites, Step 1 paste order (`010_pipeline_schema_additions.sql` then `011_apply_inbound_result.sql`) and rolled-back `phase3_verification.sql`, Step 2 `--no-verify-jwt` deployment of `webhook-sarvam` and `retry-events`, Step 3 signed synthetic fixture commands for all 15 fixtures plus duplicate and tamper/expired/no-signature checks, Step 4 optional synthetic rate/wallet verification, Step 5 read-only verification queries, Step 6 `retry-events` `x-cron-secret` curl, Step 7 Phase 4/8 contracts and Step 8 results table with all 29 rows reported `pass` (non-secret observations only).
- `tests/phase3-fixtures.test.mjs`, `tests/phase3-fixture-cli.test.mjs` and `tests/phase3-runbook.test.mjs`: zero-dependency local tests proving fixture schema/privacy, normalisation expectations, mocked-store handler processed/duplicate/tamper/expired/missing-signature 401 behaviour, masking/scoring/wallet values, CLI signing/tamper/expired/no-signature and dry-run privacy, static source safety and static runbook coverage/secret scans.
- Hosted checkpoint on the non-production test project `wbuqyyyucicobxygadfq` (reported by orchestrator): migrations 010/011 applied via Management API (HTTP 201; updated post-review 011 re-applied HTTP 201); `phase3_verification.sql` rolled back with no exceptions (HTTP 201; re-ran after cleanup and after updated 011); both Edge Functions deployed ACTIVE with `verify_jwt: false` (version 4 redeployed); Edge secret names confirmed present (values never printed); all 15 fixtures returned HTTP 200 `state:"processed"`; duplicate `basic_branch_info` returned `{ok:true,duplicate:true}` with no extra call/wallet/ticket/follow-up; `--tamper`, `--expired` and `--no-signature` each returned HTTP 401 (`bad_signature`/`expired`/`missing_signature`) with no new `webhook_events` row; stored transcript showed masked card/OTP digits with no raw digits; optional synthetic rate row gave `callback_requested_manual` `billed_minutes` 2, `charge` 10.00 and one `-10.00` usage row (`gst_amount` 0, duplicate re-send did not re-charge); read-only queries matched expectations (15 processed events, 15 synthetic calls, expected scores/bands, 7 tickets, 3 manual callbacks, 15 wallet usage rows, 2 masked view columns, masked transcript); `retry-events` curl returned 401 without header and 200 counts JSON `{ok:true,scanned:0,processed:0,failed:0,ignored:0,exhausted:0}` with `x-cron-secret`.

## Task Commits

Each task was committed atomically:

1. **Task 1: Synthetic inbound webhook fixtures and end-to-end normalisation/handler tests** — `5dce664` (feat)
2. **Task 2: Signed fixture operator CLI** — `880dde6` (feat)
3. **Task 3: Phase 3 operator runbook and static coverage tests** — `415926f` (docs)
4. **Task 4: Hosted checkpoint results recorded in runbook Step 8 table** — `9529422` (docs)

**Plan metadata:** committed separately as `docs(03-04): complete signed fixtures CLI runbook plan`

## Files Created/Modified

- `supabase/staging/fixtures/webhook-fixtures/inbound-webhook-fixtures.json` - 15 synthetic-only inbound webhook fixtures with section-3 payload fields, all 26 variables in output/final variables and expected blocks.
- `scripts/webhook-fixture.ts` - zero-dependency signed fixture operator CLI (`parseFixtureCliArgs`, `selectWebhookFixture`, `buildSignedFixtureRequest`, `summariseDryRun`, guarded `main`).
- `docs/runbook-phase3.md` - Phase 3 operator runbook Steps 0-8 with honest Step 8 results table (29 rows reported `pass` after the hosted checkpoint).
- `tests/phase3-fixtures.test.mjs` - fixture schema/privacy checks plus normaliser and mocked-store handler tests for all fixtures.
- `tests/phase3-fixture-cli.test.mjs` - CLI helper, signing/tamper/expired/no-signature, dry-run privacy, static source and local spawn smoke tests.
- `tests/phase3-runbook.test.mjs` - static runbook coverage, secret/placeholder/scope scans and Step 8 pass/fail observation checks.

## Verification

- Initial per-task runs: fixtures `6/6`, CLI `11/11`, runbook `5/5` passing (zero dependencies, no network/DB/env reads).
- Final full Phase 3 local suite (after post-review fixes): `node --test tests/phase3-webhook-security.test.mjs tests/phase3-scoring-wallet.test.mjs tests/phase3-inbound-payload.test.mjs tests/phase3-migration-static.test.mjs tests/phase3-webhook-handler.test.mjs tests/phase3-webhook-store.test.mjs tests/phase3-edge-entries.test.mjs tests/phase3-fixtures.test.mjs tests/phase3-fixture-cli.test.mjs tests/phase3-runbook.test.mjs` → **116 tests, 116 pass, 0 fail**.
- Phase 2 + Phase 1 static regression set → **139 tests, 139 pass, 0 fail**.
- Hosted checkpoint: all 29 Step 8 rows reported `pass` by the orchestrator from non-secret observations on `wbuqyyyucicobxygadfq` (details in Accomplishments and `docs/runbook-phase3.md` Step 8). `normal_price_enquiry_legrand_allzy` showed `quoted_mismatch` on the hosted run because the seed catalog is still all-unconfirmed, matching the documented expected default note; `basic_branch_info` is the clean path.
- No secret values, signature values, `CRON_SECRET`, signing secret, service-role key or real caller PII were recorded in the runbook, fixtures, CLI, tests or this summary.

## Decisions Made

- Kept the required 15 fixture ids and full 26-key variable objects in both output and final variables so fixture payloads exercise the real normaliser and handler without any real PII.
- CLI signing delegates to the shared `computeSarvamSignature` module; `--tamper` signs the original JSON bytes and sends one trailing space, while `--expired` only shifts the default timestamp when no explicit `--timestamp` is given.
- Recorded only reported non-secret observations in Step 8; every one of the 29 rows is now `pass`, and static tests enforce that pass/fail rows carry an observation rather than "not reported".
- Treated the hosted `quoted_mismatch` on `normal_price_enquiry_legrand_allzy` as the documented expected outcome on the default all-unconfirmed seed catalog.

## Deviations from Plan

### Auto-fixed Issues

None in Tasks 1-3 — fixtures, CLI, runbook and tests were implemented as planned.

### Checkpoint and post-review notes

**1. Stored Sarvam webhook config rotated during hosted checkpoint**
- **Found during:** Task 4 hosted checkpoint (signed fixture verification)
- **Issue:** The original stored webhook config's signing secret was not available locally, so signed fixture sends could not be produced for the original `webhook_id`.
- **Fix:** Rotated the stored Sarvam webhook config to `webhook_id = ai-inbound--31666032-3218` (same name and callback URL; old config deleted), stored the new signing secret in Supabase Edge secrets and a gitignored local env; docs/tests references were updated in commit `21d8f7f`.
- **Verification:** Signed fixture sends and duplicate/negative checks succeeded against the rotated config; Edge secret names confirmed without printing values.
- **Committed in:** `21d8f7f` (orchestrator/review docs update, not a Plan 03-04 task commit)

**2. Post-review fixes landed before final hosted re-verification**
- **Found during:** Code review after initial Task 1-3 commits and pause
- **Issue:** Review fixes (`0cc99ae`..`de1ceee`) addressed callback ordering, expired timestamp margin, webhook body cap, numeric-string duration, runbook schema wording, updated migration 011 + verification SQL and related tests.
- **Fix:** The fixes were applied on Phase 3 and the updated migration 011/Edge Function version 4 were re-verified at the hosted checkpoint; notably `--expired` now signs a 330 s old timestamp (`346a2c0`, CR-03-02) so it always falls outside the 300 s window.
- **Files modified:** Phase 3 code/migrations/SQL/docs/tests per review commits (not modified by this resume; no changes reverted).
- **Verification:** Final hosted checks reported HTTP 201 / 200 processed / 401 expected outcomes on the updated versions; full Phase 3 local suite 116/116 passing.
- **Committed in:** `0cc99ae`..`de1ceee`, `21d8f7f` (post-review commits; not Plan 03-04 task commits)

**3. Hosted synthetic rows cleaned back to seed baseline**
- **Found during:** Task 4 hosted checkpoint completion
- **Issue:** Hosted fixture sends and the optional synthetic rate row created synthetic test-project data that should not leak into Phase 4 work.
- **Fix:** Synthetic fixture rows and synthetic rate row were removed after recording verification results, returning the test project to the seed baseline (`events 0, synthetic_calls 0, synthetic_contacts 0, rates 0`); `phase3_verification.sql` passed HTTP 201 on the clean baseline.
- **Verification:** Reported clean-baseline verification SQL HTTP 201 and expected fixture counts recorded in Step 8 row 5.
- **Committed in:** Documented in runbook Step 8 (`9529422`); no code commit needed.

---

**Total deviations:** 0 auto-fixed implementation deviations; 3 checkpoint/orchestration notes (config rotation, post-review fixes, hosted cleanup).
**Impact on plan:** No scope creep or fabricated results; hosted outcomes are recorded honestly from reported non-secret observations.

## Known Stubs

None. pg_cron scheduling, `job_runs` rows, alerting on exhausted events, `reconcile` / `lost-call-check` and analytics transfer-answered enrichment are intentionally Phase 8 scope (not Phase 3 stubs); the live `create_ticket` tool is Phase 4 scope.

## Issues Encountered

- The initial pre-fix `--expired` attempt used a 301 s old timestamp and was accepted as exactly 300 s old due to sub-second clock skew; fixed with the 330 s safe margin in `346a2c0` (CR-03-02) and re-verified as HTTP 401 `expired` with no new `webhook_events` row.
- The hosted stored webhook config signing secret was unavailable locally, requiring the config rotation noted above (`ai-inbound--67d35c87-4d76` → `ai-inbound--31666032-3218`; same name/URL, old config deleted). New signing secret stored only in Edge secrets and gitignored local env; values never printed.
- The hosted seed catalog remains all-unconfirmed at the end of Phase 3, so `normal_price_enquiry_legrand_allzy` legitimately shows `quoted_mismatch` under the documented default note until a manager confirms a catalog row.
- No blockers remain; Phase 3 local tests and hosted checkpoint are green.

## Threat Flags

None beyond the plan's threat register (T-3-19..T-3-23 mitigated: guarded-main env secret read and no secret/signature/body output; synthetic-only fixtures with +9190000000xx numbers; honest Step 8 results table; `--no-verify-jwt` deployments relying on HMAC/`x-cron-secret` auth verified by tamper/expired/no-signature and retry curl 401 checks; shared HMAC module with tamper/expired tests). Static scans across runbook, fixtures, CLI and new tests found no secret-shaped literals, placeholders or `cron.schedule` instructions.

## Auth Gates

None remaining. The hosted checkpoint required Supabase/Sarvam console access and local secret handling; it was executed by the orchestrator on the non-production test project and reported non-secret results. The executor used no credentials, network or database access.

## Next Phase Readiness

- The non-production test project `wbuqyyyucicobxygadfq` is cleaned back to seed baseline (`events 0, synthetic_calls 0, synthetic_contacts 0, rates 0`) and verified with `phase3_verification.sql` HTTP 201 for Phase 4 work.
- Phase 4 `create_ticket` must write `tool_requests.response` containing `ticket_id` (uuid) and `ticket_number` so `apply_inbound_result` links tool-created tickets; Phase 4 can reuse the synthetic fixture/CLI/runbook patterns for tool failure drills.
- Phase 8 owns pg_cron scheduling of `retry-events`, `job_runs`, exhausted-event alerting, `reconcile` / `lost-call-check` and analytics `forwarded_calls.status` transfer-answered enrichment.
- Stored Sarvam webhook config now uses `webhook_id = ai-inbound--31666032-3218` (docs/tests updated) with the callback URL pointing to the test project's `webhook-sarvam` function.

## Self-Check: PASSED

- Files exist: `supabase/staging/fixtures/webhook-fixtures/inbound-webhook-fixtures.json`, `scripts/webhook-fixture.ts`, `docs/runbook-phase3.md`, `tests/phase3-fixtures.test.mjs`, `tests/phase3-fixture-cli.test.mjs`, `tests/phase3-runbook.test.mjs`, `.planning/phases/03-atomic-post-call-pipeline-call-recording/03-04-SUMMARY.md`.
- Commits reachable from HEAD: `5dce664`, `880dde6`, `415926f`, `9529422`.
- Local test suites: 116/116 Phase 3 passing; 139/139 Phase 2 + Phase 1 static regression passing.
- Runbook Step 8 table: 29/29 rows recorded `pass` from reported non-secret observations; no secret values or real PII present.

---
*Phase: 03-atomic-post-call-pipeline-call-recording*
*Completed: 2026-12-19*

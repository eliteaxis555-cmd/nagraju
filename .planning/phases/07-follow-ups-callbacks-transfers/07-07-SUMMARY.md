---
phase: 07-follow-ups-callbacks-transfers
plan: 07
subsystem: testing
tags: [runbook, fixture, cleanup, static-tests, hosted-checkpoint, followups, callbacks, transfers]
requires:
  - phase: 06-editors-knowledge-publish-guarded-release
    provides: "Phase 6 runbook/fixture/cleanup/runbook-test patterns, test project wbuqyyyucicobxygadfq, four-pin package.json and hosted/manual blocker tracking"
  - phase: 07-follow-ups-callbacks-transfers
    provides: "Plans 07-01..07-06: migration 016 + verification SQL, six Edge Functions, /followups UI, Today FollowupActions, additive nav and transfer wiring"
provides:
  - "docs/runbook-phase7.md: Steps 0-8 with secret/scope/flagged-precondition banners, six --no-verify-jwt deploys, non-secret transfer-sync/dispatch-due operator invocation recipes, build/sweep gate, synthetic fixture/cleanup instructions, W7-01..W7-36 state-agnostic matrix (30 pass / 6 honest BLOCKED), real-phone honesty procedure and read-only SQL"
  - "supabase/tests/phase7_browser_fixture.sql and phase7_browser_cleanup.sql: fixed-marker synthetic Phase 7 rows with unique-guard compliance and pinned FK-safe ordered cleanup preserving settings/profiles/auth"
  - "tests/phase7-runbook.test.mjs: zero-dependency state-agnostic static coverage, privacy/honesty scans, fixture/cleanup assertions and optional EXPECT_PENDING_ROWS=1 authoring gate"
affects: [08-safety-net-jobs-wallet-billing-reports-alerts]

# Actuals (#2632) - chars/4 over the four realized files; same scale as plan estimate 72000.
actuals:
  tokens: 32022
  tasks: 2
  commits: 2

tech-stack:
  added: []
  patterns:
    - "Phase 4/5/6 style operator runbook with who-does-what/secrets-privacy/scope/flagged-precondition banners, Steps 0-8 and a single state-agnostic W7 results table"
    - "Non-migration synthetic browser fixture/cleanup SQL with fixed 00000000-0000-4000-8000-0000000007xx UUIDs, pinned FK-safe order, WHERE-scoped idempotent statements and documented residuals"
    - "State-agnostic results parser with strict status/result rules and optional EXPECT_PENDING_ROWS=1 authoring gate; privacy/secret-pattern scans stay green before and after checkpoint updates"

key-files:
  created:
    - docs/runbook-phase7.md
    - supabase/tests/phase7_browser_fixture.sql
    - supabase/tests/phase7_browser_cleanup.sql
    - tests/phase7-runbook.test.mjs
  modified: []

key-decisions:
  - "All W7 rows authored Pending with empty Reported result cells; only checkpoint-reported non-secret observations updated rows (30 pass / 6 BLOCKED), with no fabricated provider, caller-ID, answered, email or phone result."
  - "Real automatic callback/transfer/test-callback/transfer-sync provider rows (W7-24, W7-31, W7-34, W7-35) stay BLOCKED while client callback policy, transfer destination/hours, Phase 2 Vobiz/staging deployment and verified analytics config are missing; both gates remain off."
  - "Hosted static redeploy W7-06 stays BLOCKED (nagraju.vercel.app still serves old Phase 5 origin/main commit; local static-server /followups deep link passed); W7-19 authenticated dispatch-due invocation stays BLOCKED because local CRON_SECRET was not available."
  - "Fixture notification uses an idempotent insert ... select ... where not exists guard (no fixed bigserial id) so reloads are safe; cleanup never deletes settings/profiles/auth rows, leaves settings audit rows as documented residual and forces only transfer_enabled/callback_auto_enabled false."
  - "Phase 7 creates no pg_cron schedules/job_runs and creates no new dependencies; Phase 8 owns scheduling, retry-events, reconcile, lost-call-check, wallet/billing, reports, notification delivery and audio archive."

patterns-established:
  - "Runbook results matrix validation stays state-agnostic by default so post-checkpoint pass/BLOCKED rows pass the same assertions as authored all-Pending rows."
  - "Synthetic fixture/cleanup never mutates settings gates on load and restores only the two safety flags off without deleting the settings row, preserving documented residuals."

requirements-completed: [FOLLOW-01, FOLLOW-02, FOLLOW-04, FOLLOW-05, FOLLOW-06, FOLLOW-07, FOLLOW-08, FOLLOW-09, UI-06]

coverage:
  - id: D1
    description: "Phase 7 operator runbook Steps 0-8, six JWT-off deploys, operator invocation recipes, build/sweep gate, real-phone honesty procedure, read-only SQL and W7-01..W7-36 matrix"
    requirement: UI-06
    verification:
      - kind: unit
        ref: "node --test tests/phase7-runbook.test.mjs (11/11 pass)"
        status: pass
    human_judgment: false
  - id: D2
    description: "Synthetic browser fixture/cleanup SQL with fixed markers, unique-guard compliance and ordered cleanup preserving settings/profiles/auth"
    requirement: FOLLOW-05
    verification:
      - kind: unit
        ref: "node --test tests/phase7-runbook.test.mjs (fixture/cleanup static assertions)"
        status: pass
    human_judgment: false
  - id: D3
    description: "Hosted migration 016/verification, six Edge Function deploys/guards, local build/bundle sweep, browser role/action walkthrough and hosted API/RLS checks recorded from checkpoint observations"
    requirement: FOLLOW-07
    verification:
      - kind: manual_procedural
        ref: "docs/runbook-phase7.md Step 5 W7-01..W7-36 (30 pass, 6 BLOCKED)"
        status: unknown
    human_judgment: true
    rationale: "Hosted/browser/real-phone observations depend on operator reports; W7-06, W7-19, W7-24, W7-31, W7-34, W7-35 remain honestly BLOCKED and require external prerequisites."
  - id: D4
    description: "State-agnostic runbook/fixture test suite green before and after checkpoint updates with zero new dependencies"
    requirement: FOLLOW-08
    verification:
      - kind: unit
        ref: "node --test tests/phase7-runbook.test.mjs; node --test tests/*.test.mjs (1145/1145 pass)"
        status: pass
    human_judgment: false

metrics:
  duration: 8h22m wall-clock across task 1 and checkpoint resume
  completed: 2026-12-21
  status: complete
---

# Phase 07 Plan 07: Phase 7 Runbook, Synthetic Fixture/Cleanup & Hosted/Browser Checkpoint Summary

**Phase 7 operator runbook, synthetic fixture/cleanup SQL and state-agnostic static tests delivered and hosted/browser checkpoint observations recorded honestly across 36 W7 rows (30 pass / 6 BLOCKED)**

## Performance

- **Duration:** 8h22m wall-clock across Task 1 authoring and the blocking checkpoint resume
- **Started:** 2026-12-21T09:24:00+05:30 (Task 1 commit)
- **Completed:** 2026-12-21T17:46:00+05:30 (checkpoint observations recorded)
- **Tasks:** 2/2 complete
- **Files modified:** 4 (three created, runbook updated with checkpoint results)

## Accomplishments
- Authored `docs/runbook-phase7.md` with who-does-what, secrets/privacy, scope and flagged Phase 2 staging-agent precondition banners; Steps 0-8; six `--no-verify-jwt` deploys; OPTIONS-aware browser guard vs dispatch-due JSON-only cron guard; non-secret `transfer-sync`/`dispatch-due` operator invocation recipes; zero-new-package build/bundle sweep gate; fixture/cleanup instructions; real-phone callback/transfer honesty procedure; read-only SQL; and the W7-01..W7-36 matrix.
- Authored synthetic non-migration `phase7_browser_fixture.sql` and `phase7_browser_cleanup.sql` with fixed `00000000-0000-4000-8000-0000000007xx` markers, contacts 0701/0702/0703, ticket 0731, calls 0721/0722/0723, followups 0711..0716, notification ref 0716, pinned insert/cleanup order, unique-guard compliance, documented residuals and settings/profiles/auth preservation.
- Authored zero-dependency `tests/phase7-runbook.test.mjs` (11 tests) covering banners/scope, Steps 0-8, privacy/secret scans, fixture/cleanup static rules, state-agnostic results validation and optional `EXPECT_PENDING_ROWS=1` authoring gate.
- Recorded hosted/browser checkpoint observations in the W7 matrix: `016_followups_callbacks_transfers.sql` applied via Management API HTTP 201 (empty result; 001-015 unchanged/frozen); `phase7_verification.sql` HTTP 201 success (rolled-back single transaction); six Phase 7 Edge Functions deployed ACTIVE v1 `verify_jwt:false`; unauthenticated POST returned 401 on all six; browser OPTIONS returned 204 CORS for the five browser-facing entries while dispatch-due OPTIONS returned 405 JSON-only; no pg_cron schedule created.
- Local build/export observed: `npm run build` produced 15 static pages including `/followups`, `out/` 89 files; bundle sweep found zero forbidden literals and zero boundary `sk_` matches (raw `sk_` 9 matched only allowlisted `mask_pii`); package.json remains four pins with zero devDependencies.
- Browser/API walkthrough observed: admin/manager/agent/viewer sign-in, Follow-ups nav all roles, Phase 5/6 nav intact, viewer read-only masked phone with zero action controls, agent no transfer panel/settings link, admin/manager transfer panel; auto-off gate notice/promises-no-time wording on `/followups` and Today; Call now honest "not configured - no call was placed" with row staying scheduled/attempts 0; snooze/set time (IST -> UTC)/reassign/close persisted with PII-free audits; Today and `/followups` shared actions/links; hosted API role checks (restricted settings select 403/42501 for all roles, allowed `transfer_enabled` 200, `v_transfer_settings_admin` 1 row admin/manager vs 0 agent/viewer, viewer followups-call 403, agent/viewer transfer-settings-update 403); transfer-settings-update incomplete enable 400 `invalid_payload`, valid save/reset 200 changed true; record_result connected outcome `info_given` persisted to `result_outcome`, linked ticket status/first_response_at/details `last_callback_outcome` and `callback_result` ticket event and `callback_result` audit with no note text.
- Fixture/cleanup observed: fixture loaded HTTP 201; cleanup ran HTTP 201 after walkthrough and again after Today re-check; fixture contacts/tickets/calls/followups/notification counts 0; 4 profiles preserved; settings `callback_auto_enabled`/`transfer_enabled` false, transfer fields null, `large_order_rule_confirmed` false; fixture-keyed audit rows 0; 2 settings audit rows (`transfer_settings_update` save/reset) remain as documented residual.
- Six rows remain honestly BLOCKED with no fabricated provider/email/phone result: W7-06 hosted static redeploy pending (hosted site still old Phase 5 commit; local static-server `/followups` deep link passed), W7-19 authenticated dispatch-due `x-cron-secret` invocation (local `CRON_SECRET` unavailable; unauth POST 401 + OPTIONS 405 observed, gate-off behavior covered by tests/SQL), W7-24 real automatic callback dial timing (Phase 2 Vobiz/staging + client policy missing), W7-31 real provider transfer-sync analytics enrichment (no verified analytics/deployment config), W7-34 real-phone test callback (client policy + Phase 2/4 prerequisites missing), W7-35 real live automatic callback/transfer (blocked on the real-phone prerequisites; gates left off).

## Task Commits

Each task was committed atomically:

1. **Task 1: Phase 7 operator runbook, synthetic browser fixture/cleanup SQL and state-agnostic runbook/fixture tests** - `5f9d2d1` (docs)
2. **Task 2: Record Phase 7 hosted/browser checkpoint observations in W7 results rows and complete runbook plan** - recorded in this SUMMARY's docs commit (`docs(07-07): record phase 7 hosted checkpoint observations and complete runbook plan`)

## Files Created/Modified
- `docs/runbook-phase7.md` - Phase 7 operator runbook Steps 0-8, banners, recipes, fixture/cleanup instructions, read-only SQL and W7-01..W7-36 matrix updated from Pending to 30 pass / 6 BLOCKED from reported non-secret observations
- `supabase/tests/phase7_browser_fixture.sql` - NOT A MIGRATION synthetic fixture rows in pinned order with fixed markers, unique-guard compliance and no settings/auth/profiles mutation
- `supabase/tests/phase7_browser_cleanup.sql` - NOT A MIGRATION ordered FK-safe cleanup by fixture markers, preserving settings/profiles/auth, forcing only the two gate flags false and documenting residuals
- `tests/phase7-runbook.test.mjs` - Zero-dependency static runbook/fixture/cleanup tests, privacy scans, state-agnostic results validator and optional `EXPECT_PENDING_ROWS=1` authoring gate

## Decisions Made
- Kept the runbook results table as the single recorded matrix; every row was authored `Pending` with an empty result, then updated only from reported non-secret checkpoint observations; unreported/provider-missing rows remain `BLOCKED`.
- Kept automatic callbacks and transfers off by default and left off after the controlled checks; no pg_cron schedule or `job_runs` were created (Phase 8 owns scheduling etc.).
- Kept `tests/phase7-runbook.test.mjs` state-agnostic (no test weakening after checkpoint updates); post-checkpoint test runs remained green.
- Used an idempotent `insert ... select ... where not exists` guard for the fixture `callback_missed` notification because `notifications` has no fixed synthetic UUID id; all other fixture inserts use fixed ids with `on conflict (id) do nothing`.

## Deviations from Plan

### Auto-fixed Issues

None - plan and checkpoint executed as specified aside from the documented implementation notes below.

### Recorded Deviations

**1. [Task 1 - Fixture idempotency] Notification row uses where-not-exists insert guard**
- **Found during:** Task 1 (fixture authoring)
- **Issue:** `notifications` has a generated bigserial id and no fixed synthetic UUID in the plan, so `on conflict (id) do nothing` had no key to target.
- **Fix:** Used `insert ... select ... where not exists (...)` scoped to `kind = 'callback_missed'`, `ref_id = '00000000-0000-4000-8000-000000000716'` and body `Synthetic Phase 7 missed notice`.
- **Files modified:** `supabase/tests/phase7_browser_fixture.sql`
- **Verification:** Fixture loaded HTTP 201 and cleanup left notification counts 0; static fixture tests pass.
- **Committed in:** `5f9d2d1`

**2. [Task 2 - Checkpoint evidence] W7-19 authenticated dispatch-due invocation not performed**
- **Found during:** Task 2 (hosted checkpoint observations)
- **Issue:** No local `CRON_SECRET` value was available to the orchestrator for the authenticated `x-cron-secret` header (secret never printed).
- **Fix:** Recorded W7-19 as `BLOCKED` with the observed unauthenticated POST 401 and OPTIONS 405/JSON-only guard results and noted local handler/SQL gate-off coverage; did not fabricate an authenticated invocation response.
- **Files modified:** `docs/runbook-phase7.md`
- **Verification:** `node --test tests/phase7-runbook.test.mjs` state-agnostic validation passes.
- **Committed in:** final docs commit for this SUMMARY

## Issues Encountered
- Hosted static redeploy (W7-06) remains blocked: `nagraju.vercel.app` still serves old origin/main Phase 5 commit `43d0734`; a push attempt returned HTTP 408, while local static-server direct refresh of `/followups` passed with 0 console errors.
- Real provider/phone checks (W7-24, W7-31, W7-34, W7-35) remain blocked on missing Phase 2 Vobiz/KYC/number/staging deployment, Phase 4 Sarvam console access, verified analytics/deployment config and client callback policy/transfer destination/hours/large-order confirmation; no provider/answered/phone result was fabricated.
- W7-19 authenticated `dispatch-due` invocation lacked a local `CRON_SECRET`; recorded BLOCKED honestly.

## User Setup Required

None additional - external prerequisites remain tracked in `docs/runbook-phase7.md` and `.planning/STATE.md` (Phase 2 Vobiz/staging, Phase 4 Sarvam console, client callback/transfer policy, hosted static redeploy, production Mumbai `ap-south-1` project later).

## Next Phase Readiness
- Phase 7 runbook, synthetic fixture/cleanup and static tests are complete; all local tests are green (`tests/phase7-runbook.test.mjs` 11/11; full suite 1145/1145).
- Honest blockers remain for hosted static redeploy and real provider/phone verification; automatic callbacks and transfers stay off until prerequisites and real-phone test callback pass.
- Phase 8 owns scheduling (`pg_cron`/`job_runs`), `retry-events`, `reconcile`, `lost-call-check`, wallet/billing, reports, notification delivery and audio archive.

## Self-Check: PASSED

- Files verified present: `docs/runbook-phase7.md`, `supabase/tests/phase7_browser_fixture.sql`, `supabase/tests/phase7_browser_cleanup.sql`, `tests/phase7-runbook.test.mjs`, `.planning/phases/07-follow-ups-callbacks-transfers/07-07-SUMMARY.md`.
- Commit verified: `5f9d2d1` is an ancestor of HEAD; W7 rows verified 30 pass / 6 BLOCKED / 0 Pending; no secret/PII values recorded; `node --test tests/phase7-runbook.test.mjs` 11/11 pass and `node --test tests/*.test.mjs` 1145/1145 pass.

---
*Phase: 07-follow-ups-callbacks-transfers*
*Completed: 2026-12-21*

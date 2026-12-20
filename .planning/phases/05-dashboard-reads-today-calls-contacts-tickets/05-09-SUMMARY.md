---
phase: 05-dashboard-reads-today-calls-contacts-tickets
plan: 09
subsystem: docs
tags: [runbook, synthetic-fixture, static-tests, next-static-export, npm-build, bundle-secret-sweep, hosted-walkthrough, dpdp]

# Dependency graph
requires:
  - phase: 05-dashboard-reads-today-calls-contacts-tickets (Plans 05-01..05-08)
    provides: static export scaffold, migration 013 + verification SQL, eight Edge Functions, dashboard screens and zero-dependency tests being documented and exercised
  - phase: 01-day-0-setup-secure-schema-seed-foundation
    provides: test project wbuqyyyucicobxygadfq, Mumbai production rule, accepted deviations AR-2/OPS-06 and OPS-07, secret names-only policy
provides:
  - docs/runbook-phase5.md Steps 0-8 with who-does-what/secrets/scope banners, recording prerequisite check, split package-approval/local-build/hosted gates, synthetic users/fixture/cleanup/deactivation SQL, read-only SELECT queries, W5-01..W5-26 recorded results table and DPDP external checklist
  - supabase/tests/phase5_browser_fixture.sql and phase5_browser_cleanup.sql (NOT A MIGRATION, synthetic-only, inbound calls, both wallet rows keyed by PHASE5-BROWSER-SYNTHETIC, FK-safe marker-scoped cleanup)
  - tests/phase5-runbook.test.mjs (10 zero-dependency static coverage/privacy/honesty/synthetic tests; state-agnostic results parser with optional EXPECT_PENDING_ROWS=1 authoring gate)
  - package-lock.json generated from the four exact approved pins (next 16.5.3, react 19.3.1, react-dom 19.3.1, @supabase/supabase-js 2.120.1; zero devDependencies)
  - Recorded hosted observations for W5-01..W5-26 (pass rows plus honest BLOCKED rows for hosted static deploy, real audio streaming and provider-side DPDP confirmation)
affects: [06-editors-knowledge-publish-guarded-release, 07-follow-ups-callbacks-transfers, 08-safety-net-jobs-wallet-billing-reports-alerts, 09-hardening-launch-acceptance-go-live]

# Actuals (#2632)
actuals:
  tokens: 34769
  tasks: 4
  commits: 3

# Tech tracking
tech-stack:
  added: []
  patterns:
    - Operator runbook with split gates: human package-legitimacy approval before local npm install/build, executor/orchestrator local build + bundle secret sweep, user/orchestrator hosted apply/deploy/browser checkpoint
    - Synthetic browser fixture/cleanup SQL with fixed UUIDs, explicit NOT A MIGRATION headers, inbound direction, reference-keyed wallet rows and FK-safe marker-scoped deletes safe after DPDP erase
    - State-agnostic static runbook test with 4-cell results parser, allowed statuses Pending/pass/fail/BLOCKED, report-only observations and optional EXPECT_PENDING_ROWS=1 authoring gate
    - Bundle secret sweep by forbidden literal names/patterns only, never printing values; source env reads confined to src/lib/browser-config.mjs

key-files:
  created:
    - docs/runbook-phase5.md
    - supabase/tests/phase5_browser_fixture.sql
    - supabase/tests/phase5_browser_cleanup.sql
    - tests/phase5-runbook.test.mjs
    - package-lock.json
  modified: []

key-decisions:
  - "The single results table lives in runbook Step 7 and records only observed/reported non-secret results; each W5 row appears once. Task 3 recorded only W5-08/W5-09 from observed local commands; Task 4 recorded hosted/manual rows from orchestrator observations while preserving W5-08/W5-09 exactly."
  - "Synthetic fixture calls set direction='inbound' explicitly and both wallet topup/usage rows carry reference='PHASE5-BROWSER-SYNTHETIC' so cleanup still matches the usage row after erase nulls call_id; cleanup is FK-safe, WHERE-keyed and never touches auth/settings/profiles."
  - "Package legitimacy was confirmed by the user for the four exact STACK pins before install (Task 2 blocking-human checkpoint, no commit); npm install added 31 packages and generated package-lock.json with no package.json change or fix-forward edits."
  - "Local Task 3 build used the test-project public URL plus a non-secret placeholder publishable key (no credentials read); the orchestrator later rebuilt out/ with the real publishable key for the local static-server walkthrough. W5-10 remains BLOCKED because no hosted static deploy occurred."
  - "Hosted results stay honest: W5-10 hosted static deploy, W5-15 real recording streaming and W5-19 provider-side DPDP confirmation are BLOCKED with observed partial/dashboard results recorded; provider deletion was not claimed; Phase 2 Vobiz and Phase 4 Sarvam console/version blockers remain outside Phase 5."

patterns-established:
  - "Runbook/results honesty: all rows authored Pending with empty result cells; fill only from observed local commands or reported non-secret checkpoint observations; unreported remain Pending/OPEN and failures stay fail without weakening tests"
  - "Synthetic-only fixture family in supabase/tests with NOT A MIGRATION headers, fixed 00000000-0000-4000-8000-0000000005xx ids and marker-scoped cleanup"
  - "Static tests assert secret-shaped literal absence, env-file read prohibition, synthetic phone pattern, results-table cell/status invariants and fixture/cleanup marker safety with zero npm dependencies"

requirements-completed: [UI-01, UI-02, UI-03, UI-04, UI-05, UI-14, PRIV-02, PRIV-05, CALLER-06, TICKET-05, TICKET-08]

coverage:
  - id: D1
    description: "Phase 5 operator runbook Steps 0-8, W5-01..W5-26 results table, DPDP external checklist, synthetic fixture/cleanup SQL and state-agnostic static coverage/privacy/honesty tests"
    requirement: "UI-14"
    verification:
      - kind: unit
        ref: "tests/phase5-runbook.test.mjs#1..10 (10 tests, 0 fail)"
        status: pass
      - kind: unit
        ref: "EXPECT_PENDING_ROWS=1 node --test tests/phase5-runbook.test.mjs -> 10 pass, 0 fail"
        status: pass
    human_judgment: false
  - id: D2
    description: "Pinned frontend install, Next.js static export build, bundle secret sweep and 13-file local test suite (W5-08/W5-09)"
    requirement: "UI-01"
    verification:
      - kind: manual_procedural
        ref: "npm install --no-audit --no-fund (exit 0, 31 packages) + npm run build (exit 0, out/ routes /, /login, /call, /calls, /contacts, /tickets) + bundle sweep over out/ (50 files, 0 forbidden matches)"
        status: pass
      - kind: unit
        ref: "node --test 13 files (12 Phase 5 + phase1-static) -> 248 pass, 0 fail"
        status: pass
    human_judgment: false
  - id: D3
    description: "Hosted migration 013/verification, eight Edge Function deploys, synthetic users/fixture/cleanup, role/deactivation/DPDP/Today/Calls/Call/Contacts/Tickets/Realtime/IST/RLS walkthrough observations (W5-01..W5-07, W5-11..W5-14, W5-16..W5-18, W5-20..W5-26)"
    requirement: "UI-05"
    verification:
      - kind: manual_procedural
        ref: "docs/runbook-phase5.md Step 7 results table hosted checkpoint observations (headless Chrome against local rebuilt static out/ + Management API/SQL checks)"
        status: pass
    human_judgment: true
    rationale: "Hosted and browser walkthrough outcomes were observed by the orchestrator/user at the blocking checkpoint; the executor recorded only reported non-secret observations and cannot re-run hosted actions."
  - id: D4
    description: "Remaining external items: hosted static-host deployment (W5-10), real Sarvam recording streaming after populating settings/agents prerequisites (W5-15) and provider-side Sarvam/archive/export DPDP deletion confirmation (W5-19)"
    requirement: "UI-03"
    verification: []
    human_judgment: true
    rationale: "Hosted static hosting credentials/target, recording prerequisite rows plus a real Sarvam recording, and provider-side deletion confirmation are outside the executor and remain honestly BLOCKED with observed partial results recorded."

# Metrics
duration: 42min
completed: 2026-12-20
status: complete
---

# Phase 5 Plan 09: Runbook, Synthetic Browser Fixture/Cleanup, Local Build Gate & Hosted Walkthrough Summary

**Phase 5 operator runbook, synthetic browser fixture/cleanup and state-agnostic static tests; package-approval-gated local Next static export and bundle sweep; honest hosted walkthrough recording with hosted deploy, real-audio and provider-side DPDP rows BLOCKED**

## Performance

- **Duration:** 42min
- **Started:** 2026-12-20T13:10:00Z
- **Completed:** 2026-12-20T13:52:00Z
- **Tasks:** 4
- **Files modified:** 5 plan files created (`docs/runbook-phase5.md`, `supabase/tests/phase5_browser_fixture.sql`, `supabase/tests/phase5_browser_cleanup.sql`, `tests/phase5-runbook.test.mjs`, `package-lock.json`) plus this SUMMARY

## Accomplishments
- `docs/runbook-phase5.md` now carries the complete Phase 5 sequence: title and who-does-what/secrets-and-privacy/scope-and-boundaries banners (names-only secrets, synthetic `+9190000000xx` / `phase5-*@example.test` rules, test project `wbuqyyyucicobxygadfq`, production Mumbai `ap-south-1` later, never read the local env file, publishable key only, explicit deferrals and AR-2/OPS-06 host-neutral `out/`), Steps 0-8 covering Node 22.18+/24+/26 wording, read-only recording prerequisite selects (`sarvam_org_id`/`sarvam_workspace_id`/`agents.sarvam_app_id`, 404 `recording_unavailable` explanation), migration `013_dashboard_operations.sql` before `phase5_verification.sql` (`Success. No rows returned`, rolled-back verification), eight `--no-verify-jwt` deploy commands with handler-side `Authorization: Bearer` verification via Supabase Auth `getUser` and active profile/role checks plus separate preflight/CORS observation, split package-legitimacy/local-build/sweep gate, four synthetic users/profiles, static deep-link smoke, fixture/cleanup/deactivation SQL and read-only SELECT queries, the W5-01..W5-26 results table, honesty rules and the DPDP external checklist.
- `supabase/tests/phase5_browser_fixture.sql` inserts the synthetic contact (worked score 85/hot breakdown and history), three calls explicitly `direction='inbound'` (negative flagged estimate call with transcript/unanswered question/visit planned/linked ticket/catalog_version 1; transferred call with `transfer_answered` null and visit planned; abandoned re-ring 10 minutes after the transfer call), five tickets (open high estimate_request with canonical details keys, urgent in_progress complaint, resolved product_followup, resolved high estimate_request close-test ticket, closed estimate_request outcome `won` + resolution note), contact note, callback and missed_call follow-ups, topup 500 + usage -10 wallet rows both carrying `reference='PHASE5-BROWSER-SYNTHETIC'`, and synthetic `webhook_events`/`tool_requests` rows. `phase5_browser_cleanup.sql` deletes only fixture-marked rows in FK-safe order with WHERE clauses, matching the wallet reference after any erase nulls `call_id`, and never touches auth/settings/profiles.
- `tests/phase5-runbook.test.mjs` adds 10 zero-dependency static tests covering runbook banners/scope/deferrals/Steps 0-8, fixture/cleanup markers and synthetic phones, secret-literal/env-file/cron/placeholder scans, the 4-cell results parser (`Pending`/`pass`/`fail`/`BLOCKED`, pass/fail non-empty result, Pending empty result, BLOCKED optional reason) with state-agnostic mixed-state validation and the optional `EXPECT_PENDING_ROWS=1` authoring gate; authoring verify passed 10/10 with all rows Pending.
- Task 2 package-legitimacy checkpoint was approved by the user for exactly `next` 16.5.3, `react` 19.3.1, `react-dom` 19.3.1 and `@supabase/supabase-js` 2.120.1 with zero devDependencies; Task 3 ran `npm install --no-audit --no-fund` (31 packages, exit 0, generated `package-lock.json`), `npm run build` (Next.js 16.5.3 static export, exit 0, `out/` route directories for `/`, `/login`, `/call`, `/calls`, `/contacts`, `/tickets`), the bundle secret sweep over `out/` (50 files, zero forbidden-literal matches, no disallowed `NEXT_PUBLIC_*` names, test-project ref present, sole source env reader `src/lib/browser-config.mjs`) and the 13-file suite (248/248 pass); no fix-forward edits were needed.
- Task 4 recorded the orchestrator's non-secret hosted checkpoint observations in the Step 7 results table while preserving W5-08/W5-09 exactly: W5-01..W5-07, W5-11..W5-14, W5-16..W5-18 and W5-20..W5-26 are `pass`; W5-10 (hosted static deploy not performed; local rebuilt `out/` served locally and deep links/redirects passed), W5-15 (prerequisites NULL/0 agents/`agent_id` NULL; admin 404 `recording_unavailable` + "No recording is available for this call." and viewer 403 recorded) and W5-19 (dashboard DPDP erase fully passed; provider-side confirmation external) are `BLOCKED` with partial observations recorded. Final 13-file local suite run after the update: **248 pass, 0 fail**.

## Task Commits

Each task was committed atomically (exact paths only via `git commit --only`):

1. **Task 1: Phase 5 operator runbook, synthetic browser fixture/cleanup SQL and state-agnostic static coverage/privacy/honesty tests** - `7f4588d` (docs)
2. **Task 2: Package legitimacy confirmation for the four exact pinned frontend packages (blocking-human checkpoint)** - no commit (approval recorded; no source/test/migration edits)
3. **Task 3: Local frontend install, static build, bundle secret sweep and compile/JSX/import fix-forward (no hosted credentials)** - `2f02e6a` (docs; includes generated `package-lock.json`, updates only W5-08/W5-09)
4. **Task 4: Hosted checkpoint results recording and completion** - this SUMMARY commit `docs(05-09): record phase 5 hosted observations and complete runbook plan` (docs)

## Files Created/Modified
- `docs/runbook-phase5.md` - Phase 5 operator runbook Steps 0-8, W5-01..W5-26 recorded results table (W5-08/W5-09 local build/sweep rows preserved; hosted/manual rows updated from checkpoint observations), read-only SQL and DPDP external checklist
- `supabase/tests/phase5_browser_fixture.sql` - Synthetic browser walkthrough fixture (NOT A MIGRATION; fixed synthetic UUIDs/phone/interaction ids; inbound calls; both wallet rows reference-keyed)
- `supabase/tests/phase5_browser_cleanup.sql` - Synthetic marker-scoped FK-safe cleanup safe after erase/re-run; no auth/settings/profiles deletes
- `tests/phase5-runbook.test.mjs` - 10 zero-dependency static coverage/privacy/honesty/fixture tests with state-agnostic results parser and optional `EXPECT_PENDING_ROWS=1` authoring gate
- `package-lock.json` - Generated npm lockfile for the four exact approved pins only

## Decisions Made
- The single recorded results table is the Step 7 matrix with columns `| ID | Item | Reported result | Status |`; each W5 ID appears once and Step 8 documents honesty rules and the DPDP external checklist. Task 3 updated only W5-08/W5-09 from its own observed local commands; Task 4 updated hosted/manual rows only from orchestrator observations and left W5-08/W5-09 byte-identical.
- Fixture design choices (explicit `direction='inbound'`, canonical estimate details keys, score 85/hot with history, both wallet rows carrying `PHASE5-BROWSER-SYNTHETIC`, fixed markers and FK-safe cleanup order) make the walkthrough complete without real PII and make cleanup safe both before and after DPDP erase.
- The committed runbook test stays state-agnostic by default (validating any mix of Pending/pass/fail/BLOCKED rows) with an optional `EXPECT_PENDING_ROWS=1` gate used only for Task 1's authoring verify; after the Task 4 updates the default run of the full 13-file suite passes 248/248.
- Hosted BLOCKED rows remain explicit rather than softened: W5-10 hosted static hosting not performed (no hosting credentials/target; local static server deep-link/redirect smoke recorded), W5-15 real recording playback blocked on NULL settings/0 agents/`agent_id` NULL and no real Sarvam recording, W5-19 provider-side Sarvam/archive/export DPDP confirmation external and not claimed done.
- No secret values, passwords, tokens or real PII were recorded anywhere; the local env file was never read (Task 3 used the test-project public URL plus a non-secret placeholder key; the orchestrator later rebuilt `out/` with the real publishable key for the local walkthrough, and that rebuild was observed with 0 forbidden secret-literal matches).

## Deviations from Plan

1. **Orchestrator backend fixes during hosted checkpoint (outside this plan's files, recorded as observations):** the first hosted `phase5_verification.sql` run surfaced a real `add_contact_note returning *` row-assignment bug fixed in `da2b9c5` and 013/verification were re-applied HTTP 201; the initial hosted OPTIONS preflight returned 405 with no CORS headers, fixed in `bf6986b` (tests added, redeployed) so OPTIONS now returns 204 with `access-control-allow-origin: *`. The executor did not modify backend files; W5-01/W5-02/W5-03/W5-06 record the observed outcomes.
2. **Hosted walkthrough used headless Chrome against the locally rebuilt `out/` static server:** the orchestrator had no Vercel/hosting credentials or chosen target during this checkpoint, so the browser walkthrough validated the real built static export via a local static server (including direct refresh and signed-out redirect checks); W5-10 remains honestly BLOCKED pending a hosted static deploy (Vercel Hobby AR-2/OPS-06 or alternative).
3. **Task 3 local build env:** Task 3 ran `npm run build` with the test-project public URL and a non-secret placeholder publishable key because the real publishable key was not supplied to the executor and the local env file was not read; the orchestrator later rebuilt `out/` with the real publishable key for the local walkthrough (observed 50 files, test-project ref present, publishable key present, 0 forbidden literal matches). W5-08's Task 3 observation is preserved unchanged; W5-10 records the rebuilt local artifact and the missing hosted deploy.
4. **Runbook layout:** the single W5 results table sits in Step 7 (matrix + results) with Step 8 holding the honesty rules, open items and DPDP external checklist, keeping every W5 ID unique in the document; this reconciles the plan's Step 7 matrix and Step 8 results-rules requirements with the test's "ids once each" rule.

**Total deviations:** 4 documentation/process deviations; no executor source/test/migration edits, no dependency changes and no scope creep.
**Impact on plan:** All task actions, must-haves, honesty rules and threat-model mitigations are met; the only unresolved rows are explicitly BLOCKED external items (hosted static deploy, real recording streaming, provider-side DPDP confirmation).

## Issues Encountered
- First hosted verification run exposed the `add_contact_note returning *` bug (fixed by orchestrator `da2b9c5` and re-applied; W5-01/W5-02 pass).
- Initial hosted browser OPTIONS preflight returned 405 without CORS headers (fixed by orchestrator `bf6986b` and redeployed; W5-06 records preflight/CORS separately from 401/403).
- Recording prerequisites remain absent on the seeded baseline (`settings.sarvam_org_id`/`sarvam_workspace_id` NULL, `public.agents` 0 rows, fixture calls `agent_id` NULL), so W5-15 real streaming stays BLOCKED; the 404 `recording_unavailable` + UI message and viewer 403 were observed and recorded.
- Hosted static hosting deployment was not performed (no credentials/target chosen), so W5-10 stays BLOCKED with the local rebuilt `out/` deep-link/redirect smoke recorded; provider-side DPDP confirmation (W5-19) remains external/BLOCKED and was not claimed done.
- Phase 2 Vobiz telephony/test calls and Phase 4 Sarvam console credential/version-commit/audit blockers remain pending and outside Phase 5; production Supabase project creation in Mumbai `ap-south-1` remains required later.

## User Setup Required
Not a new USER-SETUP doc. Remaining operator actions are tracked honestly in `docs/runbook-phase5.md` Step 7/8: deploy the rebuilt `out/` (real publishable key) to a static host (Vercel Hobby accepted AR-2/OPS-06 or alternative) for W5-10; populate recording prerequisites (`settings.sarvam_org_id`/`sarvam_workspace_id`, an `agents` row with `sarvam_app_id` linked to `calls.agent_id`, `SARVAM_API_KEY`, and a real Sarvam recording) for W5-15; obtain and record provider-side Sarvam/archive/export DPDP deletion confirmation for W5-19; and later create the production project in Mumbai `ap-south-1` and re-run the migrations/runbook there. No secret values or real PII are to be committed or pasted.

## Next Phase Readiness
- Phase 5 runbook, synthetic fixture/cleanup, state-agnostic static tests, local static build/sweep and hosted walkthrough observations are complete; final local suite is 13 files / 248 tests passing (0 fail).
- W5-10 hosted static deploy, W5-15 real recording streaming and W5-19 provider-side DPDP confirmation remain BLOCKED with observed partial/dashboard results recorded; Phase 2 Vobiz calls and Phase 4 Sarvam console/version-commit items remain pending outside Phase 5.
- Phase 6 can consume `docs/runbook-phase5.md`, the fixture/cleanup style and `tests/phase5-runbook.test.mjs` state-agnostic results-parser pattern; STATE/ROADMAP/REQUIREMENTS tracking was intentionally left to the orchestrator.

## Self-Check: PASSED

- FOUND: docs/runbook-phase5.md
- FOUND: supabase/tests/phase5_browser_fixture.sql
- FOUND: supabase/tests/phase5_browser_cleanup.sql
- FOUND: tests/phase5-runbook.test.mjs
- FOUND: package-lock.json
- FOUND: .planning/phases/05-dashboard-reads-today-calls-contacts-tickets/05-09-SUMMARY.md
- FOUND: 7f4588d
- FOUND: 2f02e6a
- `node --test tests/phase5-scaffold.test.mjs tests/phase5-today.test.mjs tests/phase5-migration-static.test.mjs tests/phase5-dashboard-auth.test.mjs tests/phase5-contacts.test.mjs tests/phase5-contacts-entries.test.mjs tests/phase5-call-review-tickets.test.mjs tests/phase5-recording-stream.test.mjs tests/phase5-calls-ui.test.mjs tests/phase5-contacts-ui.test.mjs tests/phase5-tickets-ui.test.mjs tests/phase5-runbook.test.mjs tests/phase1-static.test.mjs` -> 248 pass, 0 fail, 0 skipped (run after Task 4 runbook update)
- `$env:EXPECT_PENDING_ROWS='1'; node --test tests/phase5-runbook.test.mjs` (Task 1 authoring gate) -> 10 pass, 0 fail
- W5-08/W5-09 rows unchanged vs Task 3 commit `2f02e6a`; W5 rows contain only reported synthetic non-secret observations (no secret values/passwords/tokens/real PII)

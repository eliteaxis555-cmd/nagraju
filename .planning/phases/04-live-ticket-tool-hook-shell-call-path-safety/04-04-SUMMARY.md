---
phase: 04-live-ticket-tool-hook-shell-call-path-safety
plan: 04
subsystem: docs-runbook-checkpoint
tags: [runbook, live-call, hook, keep-warm, live-03, checkpoint, privacy, honesty, blocked, zero-deps]
requires:
  - phase: 01-day-0-setup-secure-schema-seed-foundation
    provides: Non-production test project ref wbuqyyyucicobxygadfq, secret-name-only discipline, TOOL_SECRET/CRON_SECRET names and stored webhook config webhook_id rotation
  - phase: 02-staging-voice-agent-test-call-verification
    provides: Staging agent AI-Inbound--c6b96606-9b6e baseline app_version 3 (Nagaraj prompt, exact 26 output variables, no tools/hooks) and flagged disclosure/unconfirmed-specifics deviations
  - phase: 03-atomic-post-call-pipeline-call-recording
    provides: Deployed webhook-sarvam post-call pipeline, idle Phase 3 runbook result-table conventions and Phase 8 scheduling deferral
  - phase: 04-live-ticket-tool-hook-shell-call-path-safety
    provides: Plans 04-01/04-02/04-03 migration 012, phase4_verification.sql, live-call/keep-warm handlers/entries, agent package, LIVE-03 audit module/CLI, live-probe CLI and synthetic fixtures
provides:
  - "docs/runbook-phase4.md - operator runbook Steps 0-8 with who-does-what/secret banners, scope boundaries (Phase 5/6/7/8 + JOB-10 carry-over, no scheduling), migration 012 + verification SQL, JWT-off deploy, probe/audit CLIs, snapshot schema/aliases, Sarvam MCP/console tool/hook steps, P4-01..P4-10 timed-call matrix, read-only queries and honestly recorded Step 8 results (18 pass, 13 BLOCKED)"
  - "tests/phase4-runbook.test.mjs - 8 zero-dependency static coverage/privacy/honesty tests for the Phase 4 runbook and versions.json pending/committed integrity"
  - "Hosted checkpoint record - reported observations recorded only from orchestrator report; unreported/blocked items stay honestly Pending/BLOCKED and versions.json slots remain pending-commit with null fields"
affects: [phase-04-verification, phase-05, phase-06, phase-08]

actuals:
  tokens: 14864
  tasks: 2
  commits: 2

tech-stack:
  added: []
  patterns:
    - "Honest runbook result table: allowed statuses Pending|pass|fail|BLOCKED; pass rows carry reported non-secret observations; BLOCKED rows state the concrete missing prerequisite/blocker and carry no fabricated result"
    - "Blocking hosted/MCP/real-call checkpoint with reported-only recording: versions.json slots stay pending-commit and null until a real integer app_version and committed_at are reported"
    - "Static runbook test enforces coverage, snapshot schema/aliases, ticket_lite, hook-off provider-block clause, Phase 8 JOB-10 carry-over, no cron.schedule/pg_net job instructions, secret/PII scans, and pending/committed version-slot integrity"
    - "Sarvam MCP credential allow-list boundary recorded as an operator console step (select x-tool-secret credential in Sarvam console) instead of fabricating hosted audit/commit results"

key-files:
  created:
    - docs/runbook-phase4.md
    - tests/phase4-runbook.test.mjs
    - .planning/phases/04-live-ticket-tool-hook-shell-call-path-safety/04-04-SUMMARY.md
  modified: []
  unchanged:
    - supabase/agent/phase4/versions.json

key-decisions:
  - "The commit-blocking checkpoint recorded only orchestrator-reported non-secret observations; 18 Step 8 rows are pass (prerequisites, 012 apply, verification SQL, live-call/keep-warm JWT-off deploys, secret/mode names, all eight probe scenarios, P4-10 keep-warm ping, read-only queries, no-secret confirmation) and 13 rows are BLOCKED."
  - "No new Phase 4 agent version was committed: Sarvam MCP refused attaching the stored credential to the non-allowlisted tool URL wbuqyyyucicobxygadfq.supabase.co, so LIVE-03 audit launch/hook-probe snapshots and launch/hook-probe agent version commits are BLOCKED pending user console credential selection, commit and hosted snapshot export/audit. versions.json stays pending-commit with null sarvam_app_version/committed_at."
  - "P4-01..P4-09 timed/failure/blocked real-phone rows are BLOCKED because the Phase 2 Vobiz staging number/deployment is missing; no real-call verdict was invented. P4-10 passed via operator probe (warm 200 no auth/no 401; keep-warm 200 live_ok:true live_status:200 latency_ms:1354; missing/wrong header 401; cron.job matches 0)."
  - "No pg_cron schedule, job_runs or alerting was created in Phase 4: the keep-warm endpoint/probe is delivered and the every-5-minute schedule + job_runs + missed-run alerting remains explicitly carried to Phase 8 JOB-10 (not dropped)."
  - "The Nagaraj prompt on hosted agent AI-Inbound--c6b96606-9b6e remains untouched at baseline app_version 3 (no overlay applied, no tool/hook version committed); the no-AI/no-recording-disclosure and unconfirmed-specifics deviations remain flagged for user/client sign-off, not resolved."
  - "Synthetic probe rows from the hosted smoke remain on the non-production test project (two tool tickets T-0045/T-0046 and one linked synthetic call) for Phase 5 testing; no real PII, secret values, raw config contents or transcripts were recorded."
  - "Stored Sarvam webhook config rotation to webhook_id ai-inbound--31666032-3218 (same name/URL; docs updated) is recorded; 001-012 remain frozen with 012 applied."

patterns-established:
  - "Reported-only checkpoint recording with explicit BLOCKED rows for provider/MCP/telephony blockers rather than fabricated pass results"
  - "Runbook static test tolerates post-checkpoint Pending|pass|fail|BLOCKED statuses while requiring non-empty reported results for pass/fail and forbidding fabricated pass text on Pending/BLOCKED rows"
  - "Pending-or-committed versions.json integrity: exactly two slots, launch hook-off, null fields until reported commit, mixed states rejected"

requirements-completed: [LIVE-01, LIVE-03, LIVE-05, LIVE-06, CALLER-04, JOB-01, OPS-05]

coverage:
  - id: D1
    description: "Phase 4 operator runbook covering Steps 0-8, probe/audit CLIs, snapshot schema/aliases, Sarvam MCP/console tool+hook steps, P4-01..P4-10 timed-call matrix, read-only queries and honest results table"
    requirement: "OPS-05"
    verification:
      - kind: unit
        ref: "node --test tests/phase4-runbook.test.mjs (8 tests passing)"
        status: pass
    human_judgment: true
    rationale: "Static runbook coverage passes; hosted LIVE-03 audit/agent commits and real-phone P4-01..P4-09 drills remain BLOCKED open manual items (no fabricated pass)."
  - id: D2
    description: "Static runbook test enforcing coverage, secret/PII hygiene, P4 row presence, snapshot schema keywords/aliases, hook-off provider-block clause, Phase 8 JOB-10 carry-over, no cron.schedule/pg_net job instructions and versions.json pending/committed integrity"
    requirement: "LIVE-03"
    verification:
      - kind: unit
        ref: "node --test tests/phase4-runbook.test.mjs (8 tests passing); all 11 Phase 4 test files (119 tests passing)"
        status: pass
    human_judgment: false
  - id: D3
    description: "Blocking hosted checkpoint recorded only reported non-secret observations: 18 pass rows (012 apply, verification SQL, JWT-off deploys, all eight probe scenarios, P4-10 keep-warm ping, read-only queries, no-secret confirmation) and 13 BLOCKED rows (LIVE-03 audits, launch/hook agent commits, P4-01..P4-09 real-phone matrix)"
    requirement: "JOB-01"
    verification:
      - kind: manual_procedural
        ref: "docs/runbook-phase4.md Step 8 (18 pass / 13 BLOCKED / 0 Pending); orchestrator reported hosted observations"
        status: unknown
    human_judgment: true
    rationale: "Hosted observations were reported by the orchestrator/owner; open items remain BLOCKED on Sarvam console credential selection and missing Phase 2 Vobiz telephony, so the plan is complete as far as the executor can verify locally with open manual items carried honestly."

duration: ~3h50m (incl. paused hosted checkpoint)
completed: 2026-12-19
status: complete
---

# Phase 04 Plan 04: Operator Runbook, Static Runbook Tests and Blocking Hosted Checkpoint Summary

**Phase 4 runbook and zero-dependency static coverage/privacy/honesty tests shipped, with the blocking hosted checkpoint honestly recorded: 18 pass rows, 13 BLOCKED rows (Sarvam MCP credential allow-list and missing Phase 2 Vobiz telephony) and versions.json slots still pending-commit.**

## Performance

- **Duration:** ~3h 50m (including the paused hosted checkpoint wait)
- **Started:** 2026-12-19T10:58Z (Task 1 authoring)
- **Completed:** 2026-12-19T14:45Z (checkpoint recording + summary)
- **Tasks:** 2/2 (Task 1 authored/committed; Task 2 blocking checkpoint executed with orchestrator-reported observations and open BLOCKED items recorded)
- **Files modified:** 2 created (`docs/runbook-phase4.md`, `tests/phase4-runbook.test.mjs`) plus this SUMMARY; `supabase/agent/phase4/versions.json` left unchanged

## Accomplishments

- Added `docs/runbook-phase4.md` with title, who-does-what and secrets/privacy banners, scope/boundary notes (Phase 5 review list/masking/contact-block UI, Phase 6 agent-modes/publish/release, Phase 7 callbacks/transfers, Phase 8 every pg_cron schedule including keep-warm every 5 minutes + `job_runs` + missed-run alerting carried to `JOB-10`, not dropped; no scheduled jobs created in Phase 4), prerequisites (001-011 frozen, 012 new, stored webhook config `webhook_id ai-inbound--31666032-3218`, Edge secret/mode names, staging agent `AI-Inbound--c6b96606-9b6e` baseline `app_version` 3 Nagaraj prompt/exact 26 outputs/no tools/hooks null with flagged no-AI/no-recording-disclosure and unconfirmed-specifics deviations retained for sign-off), Step 1 migration 012 + rolled-back `phase4_verification.sql`, Step 2 JWT-off deploy of `live-call` and `keep-warm` with routes/URLs/auth model, Step 3 all eight probe scenarios (`ticket_create`, `ticket_duplicate`, `ticket_wrong_secret`, `ticket_lite`, `hook_lite`, `hook_full`, `warm`, `keep_warm`) with `--dry-run`, fixture commands, expected statuses, lite/fallback drills and `<project-ref>` replacement rule, Step 4 LIVE-03 audit CLI profiles with documented snapshot schema/aliases and never-commit-raw-export rule, Step 5 Sarvam MCP/console tool/hook version steps keeping the Nagaraj prompt + exact 26 outputs and reporting integer `app_version` values, Step 6 P4-01..P4-10 timed/failure/blocked matrix with honest BLOCKED/Pending rule and hook-off provider-block clause, Step 7 read-only queries, and Step 8 Step/Item/Reported result/Status results table.
- Added `tests/phase4-runbook.test.mjs` (8 zero-dependency tests) statically enforcing required sequence/strings, fixture ids in probe commands, snapshot schema keywords/aliases, Nagaraj prompt retention/deviation flags, P4-01..P4-10 rows in Step 6 and Step 8, all Step 8 result labels, status vocabulary `Pending|pass|fail|BLOCKED`, non-empty reported results for pass/fail rows, no fabricated pass text on Pending/BLOCKED rows, `versions.json` exactly two slots with clean pending-or-committed integrity and mixed-state rejection, absence of `cron.schedule`/`pg_net` job instructions, no secret-shaped literals/`TBD`/env-file mentions, and synthetic/secret-name hygiene.
- Ran the Task 2 blocking hosted checkpoint: the orchestrator executed the hosted sequence on non-production test project `wbuqyyyucicobxygadfq` and staging agent `AI-Inbound--c6b96606-9b6e` and reported non-secret observations. Recorded only reported results in the Step 8 table: **18 pass**, **13 BLOCKED**, 0 unreported/Pending rows remaining among the authored 31:
  - Pass: prerequisites, 012 apply (Management API HTTP 201), `phase4_verification.sql` rolled-back PASS (HTTP 201, no exceptions, zero leftover rows), `live-call` JWT-off ACTIVE v2, `keep-warm` JWT-off ACTIVE v1, Edge secret names confirmed (names only), mode env defaults `TICKET_TOOL_MODE=on`/`START_HOOK_MODE=off`, all eight probe scenarios (ticket `T-0045`/`T-0046`, duplicate same ticket/`duplicate:true`, wrong-secret 401, ticket_lite mode/no ticket number, hook_lite empty nine keys, hook_full nine keys/enums, warm 200 no auth/no 401, keep_warm 401 without header/200 `live_ok:true` `live_status:200` `latency_ms:1354`), P4-10 keep-warm ping (no 401, `cron.job` matches 0), read-only verification queries, and no-secret-pasted confirmation.
  - BLOCKED: LIVE-03 audit launch snapshot and hook-probe snapshot (Sarvam MCP refused attaching the stored credential to the non-allowlisted tool URL; user must select the `x-tool-secret` credential in Sarvam console then commit/export snapshots/run audit), launch and hook-probe agent version commits (no new version committed; hosted agent remains baseline `app_version 3`; `versions.json` slots remain `pending-commit` with null fields; Nagaraj prompt untouched/no overlay applied/sign-off pending), and P4-01..P4-09 real-phone matrix (Phase 2 Vobiz staging number/deployment missing; no calls run; no fabricated verdicts).
- Ran the full 11-file Phase 4 test set after the checkpoint update: **119 pass / 0 fail**; full `node --test tests` suite also stayed green; zero npm dependencies and no network/DB/env-file reads by the executor.

## Task Commits

Each task was committed atomically (exact paths only):

1. **Task 1: Phase 4 operator runbook and static coverage/privacy tests** - `f44a4e6` (docs)
2. **Task 2: Record hosted checkpoint results and carry open manual items (runbook Step 8)** - `3016eb2` (docs)

**Plan metadata:** `docs(04-04): complete runbook and checkpoint plan with open manual items` (committed after this SUMMARY; no STATE/ROADMAP/REQUIREMENTS tracking changes made by this executor).

## Files Created/Modified

- `docs/runbook-phase4.md` - Phase 4 operator runbook Steps 0-8, probe/audit CLI commands, snapshot schema/aliases, Sarvam MCP/console tool+hook steps, P4-01..P4-10 matrix, read-only queries and Step 8 results table with 18 pass and 13 BLOCKED rows recorded only from reported observations.
- `tests/phase4-runbook.test.mjs` - 8 zero-dependency static coverage/privacy/honesty tests for the Phase 4 runbook and `versions.json` pending/committed integrity.
- `.planning/phases/04-live-ticket-tool-hook-shell-call-path-safety/04-04-SUMMARY.md` - This summary.
- `supabase/agent/phase4/versions.json` - **Unchanged** (both slots remain `status: "pending-commit"`, `sarvam_app_version: null`, `committed_at: null`) because no Phase 4 agent version was committed/reported.

## Decisions Made

- Recorded only orchestrator-reported non-secret observations in Step 8: 18 `pass` rows and 13 `BLOCKED` rows; no pass/fail was asserted without a reported observation.
- Left `versions.json` untouched (`pending-commit`/null fields) because Sarvam MCP refused tool credential attachment for the non-allowlisted `wbuqyyyucicobxygadfq.supabase.co` URL and no new launch or hook-probe agent version was committed; hosted agent stays at baseline `app_version 3`.
- Marked LIVE-03 launch and hook-probe audits BLOCKED on the same MCP credential allow-list boundary (user must select the `x-tool-secret` credential in the Sarvam console, configure/commit versions, export hosted snapshots and run the audit CLI).
- Marked P4-01..P4-09 BLOCKED on the missing Phase 2 Vobiz staging number/deployment; recorded P4-10 as pass via hosted operator probe (`warm` 200 no auth/no 401; `keep_warm` 200 `live_ok:true`/`live_status:200`/`latency_ms:1354`; missing/wrong header 401; `cron.job` matches 0).
- Kept the Nagaraj prompt untouched at baseline `app_version 3` on hosted (no overlay applied); the no-AI/no-recording-disclosure and unconfirmed-specifics deviations remain flagged for user/client sign-off, not resolved.
- Confirmed no pg_cron schedule, `job_runs` or alerting was created in Phase 4: the keep-warm endpoint/probe is delivered and the every-5-minute schedule + `job_runs` + missed-run alerting remains carried to Phase 8 JOB-10 (not dropped).
- Recorded the stored Sarvam webhook config rotation to `webhook_id ai-inbound--31666032-3218` (same name/URL; docs updated); no secret values recorded.

## Deviations from Plan

None in code or test scope. The blocking checkpoint honestly recorded 13 `BLOCKED` rows instead of passes because two outside prerequisites were unavailable: (1) Sarvam MCP would not attach the stored credential to the non-allowlisted tool URL, blocking LIVE-03 audit snapshots and launch/hook-probe agent version commits; (2) the Phase 2 Vobiz staging number/deployment is still missing, blocking P4-01..P4-09 real-phone drills. No fabricated results, secret values, real PII, raw config contents or app_version values were recorded.

## Issues Encountered

- **Sarvam MCP credential allow-list:** MCP refused attaching the stored credential to the `wbuqyyyucicobxygadfq.supabase.co` tool URL (not on the MCP server's deployment allow-list; neither user nor admin can add it), instructing creation of the tool without the secret and user selection of the credential in the Sarvam console. Result: LIVE-03 launch/hook-probe audits and launch/hook-probe agent commits remain **BLOCKED**.
- **Missing Phase 2 Vobiz telephony:** no staging Vobiz number/deployment, so P4-01..P4-09 timed/failure/blocked real-phone calls could not be made and remain **BLOCKED**; no result was invented.
- **Unreported/Pending rows:** after recording the report, 0 rows remain `Pending`; the 13 `BLOCKED` rows carry short reported blocker text and are carried as open manual items.

## User Setup Required

Hosted console/manual steps still open (not executed by the executor; no network/DB/MCP calls made):

1. **Sarvam console credential selection + agent commits:** select the `x-tool-secret` credential (value from `TOOL_SECRET`) on the `create_ticket` tool in the Sarvam console, then configure per `supabase/agent/phase4/tool-config.json` keeping the Nagaraj prompt unchanged + approved minimal tool-use overlay, exact 26 output variables, Max wait 3000 ms, calm failure sentence and `ticket_number` reply variable; commit the launch hook-off version and a separate hook-on probe version per `hook-config.json`; report each integer `app_version` and `committed_at` so the `versions.json` slots can be updated from report only.
2. **LIVE-03 hosted snapshot audit:** export non-secret hosted agent snapshots locally outside the repo and run `node scripts/live-config-audit.ts --config=<local snapshot path> --profile=launch_hook_off` and `--profile=hook_probe`; report only `ok`/`violations` verdicts.
3. **Phase 2 Vobiz staging number/deployment + real calls:** when telephony exists, execute P4-01..P4-09 timed/failure/blocked real calls (hook-on only after timed off/lite/full calls pass and user sign-off) and report per-row verdicts/timings only.
4. **Client/user sign-off:** explicit sign-off on the Nagaraj prompt's no-AI/no-recording-disclosure and unconfirmed-specifics deviations (and approval of the minimal tool-use overlay) before launch/publish.

## Next Phase Readiness

- Phase 4 runbook and static test are complete and committed; all 11 Phase 4 test files remain green (119 pass) with zero npm dependencies.
- Hosted verified on the non-production test project (`wbuqyyyucicobxygadfq`): migration 012 + rolled-back verification SQL, `live-call`/`keep-warm` JWT-off deploys, Edge secret/mode names, all eight synthetic probe scenarios, keep-warm ping (P4-10), read-only verification queries and no-secret confirmation.
- Open items carried honestly (not smoothed over): LIVE-03 hosted audits and launch/hook-probe agent commits **BLOCKED** on Sarvam console credential selection; P4-01..P4-09 real-phone matrix **BLOCKED** on missing Phase 2 Vobiz telephony; `versions.json` slots still `pending-commit` with null `sarvam_app_version`/`committed_at`; Nagaraj prompt deviations still need sign-off; no pg_cron schedule/job_runs/alerts exist (Phase 8 JOB-10 carry-over).
- Synthetic probe rows remain on the non-production test project (two tool tickets `T-0045`/`T-0046` and one linked synthetic call) for Phase 5 testing; stored webhook config remains `webhook_id ai-inbound--31666032-3218`.

---

*Phase: 04-live-ticket-tool-hook-shell-call-path-safety*
*Completed: 2026-12-19*

## Self-Check: PASSED

- Both task files exist on disk (`docs/runbook-phase4.md`, `tests/phase4-runbook.test.mjs`) plus this SUMMARY.
- Both plan task commits (`f44a4e6`, `3016eb2`) are ancestors of HEAD; only the exact task paths were committed (`versions.json` unchanged).
- Step 8 table check: 31 rows = 18 `pass`, 13 `BLOCKED`, 0 `Pending`; allowed statuses only.
- Local verification after the checkpoint update: `node --test tests/phase4-runbook.test.mjs` = 8 pass; all 11 Phase 4 test files = 119 pass; full `node --test tests` = 374 pass / 0 fail.

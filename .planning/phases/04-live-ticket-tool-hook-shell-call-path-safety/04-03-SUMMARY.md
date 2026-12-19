---
phase: 04-live-ticket-tool-hook-shell-call-path-safety
plan: 03
subsystem: agent-config
tags: [sarvam, agent-config, live-03, audit, cli, fixtures, live-probe, security, privacy, zero-deps]
requires:
  - phase: 01-day-0-setup-secure-schema-seed-foundation
    provides: Secret env names TOOL_SECRET/CRON_SECRET, non-production test project ref, synthetic +9190000000xx phone convention and secret-name-only discipline
  - phase: 02-staging-voice-agent-test-call-verification
    provides: Untouched Phase 2 staging package, Nagaraj prompt baseline (app_version 3, 25,207 chars), exact 26 output variables and two-slot version-ledger conventions
  - phase: 04-01-plan
    provides: Shared tool-request.ts constants (CALM_FAILURE_REPLY, LITE_TICKET_REPLY, TOOL_NAME), live-call routes tool-create-ticket/caller-context/warm and tool/hook response shapes
provides:
  - "supabase/agent/phase4/ - NEW Phase 4 package: tool-config.json, hook-config.json, two-slot pending versions ledger, expected-launch-config.json and expected-hook-probe-config.json (Phase 2 staging package untouched)"
  - "supabase/functions/_shared/agent-config-audit.ts - pure LIVE-03 auditAgentLiveConfig with alias support/canonical precedence, placeholder-aware https route rule, secret scan, exact 26-variable contract and hook profile rules"
  - "scripts/live-config-audit.ts - zero-dependency guarded operator CLI printing safe JSON verdicts and exiting 0/1"
  - "scripts/live-probe.ts - zero-dependency guarded operator probe CLI with 8 scenarios (including ticket_lite), dry-run and safe summaries"
  - "supabase/staging/fixtures/live-probe-fixtures.json - synthetic ticket_estimate, ticket_complaint and hook_probe request bodies"
  - "tests/phase4-agent-package.test.mjs, tests/phase4-config-audit.test.mjs, tests/phase4-live-probe.test.mjs - 32 zero-dependency tests"
affects: [phase-04-plan-04, phase-05, phase-06, phase-08]

actuals:
  tokens: 34954
  tasks: 3
  commits: 3

tech-stack:
  added: []
  patterns:
    - "Phase 4 agent package as a new supabase/agent/phase4/ directory with labelled expected_contract_not_hosted_observation snapshots and pending/null version slots until reported"
    - "Pure LIVE-03 config audit: hosted alias acceptance with own-property canonical precedence, placeholder-aware https URL rule (concrete host parsed with new URL only), recursive inline-secret key scan and safe violation codes"
    - "Guarded zero-dependency Node v26 native-TS operator CLIs: exported pure helpers, env/env-secret reads only inside guarded main, safe JSON summaries and dry-run before any network call"
    - "Synthetic-only live-probe fixtures (+9190000000xx, Synthetic names) and allowlisted response summarisation with redactPii defence in depth"

key-files:
  created:
    - supabase/agent/phase4/tool-config.json
    - supabase/agent/phase4/hook-config.json
    - supabase/agent/phase4/versions.json
    - supabase/agent/phase4/expected-launch-config.json
    - supabase/agent/phase4/expected-hook-probe-config.json
    - supabase/functions/_shared/agent-config-audit.ts
    - scripts/live-config-audit.ts
    - scripts/live-probe.ts
    - supabase/staging/fixtures/live-probe-fixtures.json
    - tests/phase4-agent-package.test.mjs
    - tests/phase4-config-audit.test.mjs
    - tests/phase4-live-probe.test.mjs
  modified: []

key-decisions:
  - "The Phase 4 package lives only under supabase/agent/phase4/; all Phase 2 staging files, migrations 001-012 and Plan 04-01/04-02 files remain untouched."
  - "versions.json records baseline hosted app_version 3 and the flagged Nagaraj prompt deviations honestly (no AI/recording disclosure, unconfirmed specifics, sign-off needed); both Phase 4 slots stay pending-commit with null sarvam_app_version/committed_at until reported, and tests accept only clean pending or committed states."
  - "create_ticket is the only custom API tool; expected snapshots carry exact 26 OUTPUT_VARIABLE_NAMES, locked built-ins (only end_interaction/handle_voicemail/change_output_language enabled), on_end_hook null, transfer null and no secret values; launch start_hook is null while probe carries the on_start nine-variable hook."
  - "auditAgentLiveConfig accepts faithful hosted aliases (tools/api_tools, builtin_tools, on_start_config, on_end_config/on_end, call_transfer_config, tool_name, output-variable object forms) with own-property canonical precedence, validates concrete *.supabase.co hosts with URL while validating the <project-ref>.supabase.co placeholder explicitly, and never echoes config values or secrets."
  - "live-probe.ts includes eight scenarios (ticket_create strict on-mode, ticket_lite mode lite + noted reply, duplicate, wrong-secret fixed literal, hook_full/hook_lite, warm, keep_warm); secrets come only from TOOL_SECRET/CRON_SECRET environment names in the guarded main, --dry-run never needs secrets or network and summaries expose only allowlisted booleans/patterns/names."

patterns-established:
  - "Expected-contract snapshot audit: package snapshots labelled not hosted observations; clone-and-mutate tests cover every LIVE-03 violation class and hosted alias form"
  - "Guarded operator CLI privacy: pure helpers before main, env reads and fetch only inside main, dry-run early return before fetch, safe allowlisted JSON output"
  - "Version slot state validation: pending (pending-commit + null version + null committed_at) XOR committed (committed + positive integer version + non-empty committed_at), mixed/placeholder states rejected"

requirements-completed: [LIVE-01, LIVE-03, CALLER-04, OPS-05]

coverage:
  - id: D1
    description: "Phase 4 agent config package (create_ticket-only tool config, on_start nine-variable hook shell, pending two-slot versions ledger, expected launch/hook-probe contract snapshots) leaving Phase 2 staging untouched"
    requirement: "LIVE-01"
    verification:
      - kind: unit
        ref: "node --test tests/phase4-agent-package.test.mjs (7 tests passing)"
        status: pass
    human_judgment: false
  - id: D2
    description: "Pure LIVE-03 auditAgentLiveConfig module and guarded live-config-audit CLI enforcing no branch/price/callback tools, locked built-ins, no on-end hook/transfer, exact 26 output variables, launch hook-off vs probe nine-variable hook and no inline secrets"
    requirement: "LIVE-03"
    verification:
      - kind: unit
        ref: "node --test tests/phase4-config-audit.test.mjs (15 tests passing)"
        status: pass
    human_judgment: false
  - id: D3
    description: "Guarded live-probe CLI (8 scenarios including ticket_lite) with dry-run, safe response summaries, synthetic fixtures and secret/PII hygiene"
    requirement: "OPS-05"
    verification:
      - kind: unit
        ref: "node --test tests/phase4-live-probe.test.mjs (10 tests passing)"
        status: pass
    human_judgment: false

duration: 24min
completed: 2026-12-19
status: complete
---

# Phase 04 Plan 03: Agent Config Package, LIVE-03 Audit and Live-Probe CLI Summary

**New Phase 4 agent package (create_ticket-only tool, on_start nine-variable hook shell, pending version ledger, labelled expected snapshots), pure LIVE-03 audit + safe CLI, and 8-scenario synthetic live-probe CLI with dry-run and privacy guards**

## Performance

- **Duration:** 24 min
- **Started:** 2026-12-19T10:31:00Z
- **Completed:** 2026-12-19T10:55:30Z
- **Tasks:** 3
- **Files modified:** 12 created (0 modified)

## Accomplishments

- Added the NEW `supabase/agent/phase4/` package without touching `supabase/agent/staging/**`: `tool-config.json` (create_ticket only, POST `tool-create-ticket` with `x-tool-secret`/`TOOL_SECRET` env name, no secret value, `max_wait_ms: 3000`, exact `CALM_FAILURE_REPLY` wording, `ticket_number` reply variable, call-context mapping and prompt instruction), `hook-config.json` (on_start `caller-context` shell, nine ordered variables, off/lite/full modes via `START_HOOK_MODE`, launch unattached / probe attached, `on_end_hook: null`, `transfer_config: null`, blocked-caller and UNVERIFIED S10/PU-06 notes), `versions.json` (baseline hosted app_version 3, flagged Nagaraj prompt deviations, two pending-commit slots with null app_version/committed_at, no on-end hook), and `expected-launch-config.json` / `expected-hook-probe-config.json` labelled `expected_contract_not_hosted_observation` with exact 26 `OUTPUT_VARIABLE_NAMES`, locked built-ins, one create_ticket tool and launch-null vs probe nine-variable start hook.
- Added pure erasable `supabase/functions/_shared/agent-config-audit.ts` exporting `auditAgentLiveConfig(config, profile)` with deterministic violations and a safe name-only summary: rejects extra/forbidden custom tools, missing/disabled/duplicate create_ticket, bad method/URL/auth/Max wait/failure wording/reply variable, any enabled built-in outside end_interaction/handle_voicemail/change_output_language, on-end hooks under any alias, live transfer, inline secret value keys anywhere, wrong output-variable contract and malformed/missing probe hook; accepts hosted aliases with canonical-key precedence and uses `new URL` only for concrete `*.supabase.co` hosts while validating the `<project-ref>.supabase.co` placeholder explicitly.
- Added the guarded zero-dependency `scripts/live-config-audit.ts` CLI (`parseAuditArgs`, no env reads, no network, prints only `{profile, ok, violations, summary}`, exits 0/1 with flag/path-only errors) and `tests/phase4-agent-package.test.mjs` + `tests/phase4-config-audit.test.mjs` covering package facts, exact nine/26 contracts, valid pending-or-committed version states, every LIVE-03 violation mutation, hosted aliases/canonical precedence, static purity and temp-file CLI smoke tests.
- Added `scripts/live-probe.ts` with exported `parseLiveProbeArgs`, `buildProbeRequests`, `summariseDryRun`, `summariseProbeResponse` and guarded main for all eight scenarios (`ticket_create`, `ticket_duplicate`, `ticket_wrong_secret`, `ticket_lite`, `hook_full`, `hook_lite`, `warm`, `keep_warm`), reading `TOOL_SECRET`/`CRON_SECRET` only inside main, requiring no secret/network on `--dry-run`, using a fixed wrong literal for the wrong-secret scenario, and emitting only allowlisted safe fields with `redactPii` defence in depth; added synthetic `supabase/staging/fixtures/live-probe-fixtures.json` (`ticket_estimate`, `ticket_complaint`, `hook_probe`) and `tests/phase4-live-probe.test.mjs`.
- Local verification: the three new test files = 32/32 pass; full `node --test tests` suite = 366/366 pass (including Plan 04-01 and the parallel Plan 04-02 tests, with Phase 2 staging package untouched).

## Task Commits

Each task was committed atomically:

1. **Task 1: Phase 4 agent config package: tool config, hook config, versions ledger and expected config snapshots** - `cec2be7` (feat)
2. **Task 2: LIVE-03 agent-config audit module, audit CLI and package/audit tests** - `c8f162b` (feat)
3. **Task 3: Live probe CLI and synthetic fixtures** - `795bedd` (feat)

**Plan metadata:** `docs(04-03): complete agent package audit probe plan` (committed after this SUMMARY; no STATE/ROADMAP/REQUIREMENTS tracking changes made by this executor).

## Files Created/Modified

- `supabase/agent/phase4/tool-config.json` - Single create_ticket API tool contract (URL, `x-tool-secret`/`TOOL_SECRET` env name, 3000 ms Max wait, calm failure sentence, ticket_number reply variable, call-context mapping, body field allowlist, prompt instruction).
- `supabase/agent/phase4/hook-config.json` - On-start nine-variable hook shell with off/lite/full modes, launch unattached / probe attached, `on_end_hook: null`, `transfer_config: null`, rules and UNVERIFIED S10/PU-06 schema note.
- `supabase/agent/phase4/versions.json` - Phase 4 version ledger: baseline hosted app_version 3, flagged Nagaraj prompt deviations, two pending slots (`launch-ticket-tool-hook-off`, `probe-ticket-tool-hook-on`) with null app_version/committed_at and no on-end hook.
- `supabase/agent/phase4/expected-launch-config.json` - Local expected-contract snapshot for launch (create_ticket only, hook off, on_end null, exact 26 output variables).
- `supabase/agent/phase4/expected-hook-probe-config.json` - Local expected-contract snapshot for the hook probe (create_ticket only, on_start nine-variable hook, on_end null, exact 26 output variables).
- `supabase/functions/_shared/agent-config-audit.ts` - Pure LIVE-03 `auditAgentLiveConfig` module with alias support, canonical precedence and safe summary.
- `scripts/live-config-audit.ts` - Guarded operator audit CLI (`parseAuditArgs` + safe JSON verdict, exit 0/1).
- `scripts/live-probe.ts` - Guarded live-probe CLI for eight tool/hook/warm/keep-warm scenarios with dry-run and safe summaries.
- `supabase/staging/fixtures/live-probe-fixtures.json` - Synthetic `ticket_estimate`, `ticket_complaint` and `hook_probe` request fixtures.
- `tests/phase4-agent-package.test.mjs` - 7 static/schema package tests including Phase 2 staging untouched proof.
- `tests/phase4-config-audit.test.mjs` - 15 audit pass/fail mutation, alias, precedence, static and CLI smoke tests.
- `tests/phase4-live-probe.test.mjs` - 10 fixture, parser, request-builder, dry-run/privacy, response-summary, static and CLI smoke tests.

## Decisions Made

- The Phase 4 agent package is a new `supabase/agent/phase4/` directory; no Phase 2 staging file, migration 001-012, Plan 04-01 file or Plan 04-02 file was modified.
- The Nagaraj prompt is kept unchanged per the user-directed decision; `versions.json` records the approved-minimal tool-use overlay policy and flags the no-AI/no-recording-disclosure and unconfirmed-specifics deviations for explicit sign-off before launch/publish.
- Hosted version fields stay honest: both Phase 4 slots remain `status: 'pending-commit'` with `sarvam_app_version: null` and `committed_at: null`; the package test accepts only clean pending or clean committed states.
- `auditAgentLiveConfig` enforces LIVE-03 in pure erasable TypeScript, treats canonical keys as authoritative even when null/empty, validates concrete supabase hosts with `new URL` and the `<project-ref>.supabase.co` placeholder with an explicit rule, and reports only safe violation codes/names.
- `live-probe.ts` treats `ticket_create` strictly (200 + mode on + ticket_number) and `ticket_lite` as 200 + mode lite + plain noted reply without a ticket number; secrets are read only from `TOOL_SECRET`/`CRON_SECRET` in guarded main, and `--dry-run` works without secrets or network.

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered

- Parallel Plan 04-02 commits (`655ffce`, `d1c7e2e`, `058bffb`, `9221a08`, `553358f`) landed on `main` between/after the 04-03 task commits. Staging used only the exact 04-03 paths; zero file overlap occurred and the full 366-test suite passed afterwards. `actuals.commits` counts the 3 own plan task commits.
- During Task 3 authoring, the static "no env read before the guarded main" assertion tripped on a docblock that named the environment variables in `process.env.X` form; the docblock was reworded to name `TOOL_SECRET`/`CRON_SECRET` only, and the Task 3 verify passed before commit. No implementation change was needed.

## User Setup Required

None for local execution. Hosted usage notes for the Plan 04-04 checkpoint (NOT run by this executor; no network/hosted/MCP calls made):

- Export the hosted agent configuration snapshot as JSON (non-secret) and run:
  `node scripts/live-config-audit.ts --config=<snapshot.json> --profile=launch_hook_off` (and `--profile=hook_probe` for the probe version once committed). Expected launch snapshot locals can be smoke-tested the same way. Never paste the snapshot's raw content into chat/docs/logs; the CLI prints only the safe verdict.
- Probe CLI examples (secrets only in the local shell environment as `TOOL_SECRET` / `CRON_SECRET`; never paste values):
  - `node scripts/live-probe.ts --scenario=warm --base-url=https://wbuqyyyucicobxygadfq.supabase.co/functions/v1 --dry-run`
  - `node scripts/live-probe.ts --scenario=ticket_create --base-url=https://wbuqyyyucicobxygadfq.supabase.co/functions/v1`
  - Scenarios: `ticket_create`, `ticket_duplicate`, `ticket_wrong_secret`, `ticket_lite`, `hook_full`, `hook_lite`, `warm`, `keep_warm` (all `--dry-run` safe without secrets).
- Hosted app_version values remain null/pending and must be filled only from reported Sarvam MCP/console commit results; timed hook off/lite/full real test calls, deployment/phone/Vobiz wiring and S10/S11/PU-06 schema/timing verification remain pending/BLOCKED until actually reported.

## Threat Flags

None beyond the plan's `<threat_model>` (T-4-11 secret/PII hygiene in probe CLI/fixtures/summaries, T-4-12 LIVE-03 audit rules, T-4-13 honest pending version ledger/expected snapshots, T-4-14 safe audit CLI output all implemented and tested; zero-dependency T-4-SC accepted).

## Known Stubs

None - version `sarvam_app_version: null` / `committed_at: null` and expected-snapshot `app_version: null` are intentional pending state per plan until the Plan 04-04 hosted checkpoint reports real values, not unimplemented code.

## Next Phase Readiness

- Ready for Plan 04-04 runbook/checkpoint: package paths (`supabase/agent/phase4/*.json`), `scripts/live-config-audit.ts` and `scripts/live-probe.ts` are in place for hosted verification once the operator exports a non-secret hosted snapshot and runs local probes.
- Hosted commit of the two Phase 4 agent versions (launch hook-off with approved tool overlay, hook probe) and timed hook off/lite/full calls remain pending user/orchestrator action; disclosure/unconfirmed-specifics deviations still need sign-off before launch/publish.
- Local verification: `node --test tests/phase4-agent-package.test.mjs tests/phase4-config-audit.test.mjs tests/phase4-live-probe.test.mjs` = 32 pass; full `node --test tests` suite = 366 pass.

---
*Phase: 04-live-ticket-tool-hook-shell-call-path-safety*
*Completed: 2026-12-19*

## Self-Check: PASSED

- All 12 created files exist on disk (verified with file existence checks).
- All 3 task commits (`cec2be7`, `c8f162b`, `795bedd`) are ancestors of HEAD.
- Local verification: three new Phase 4 test files 32/32 pass; full `tests` suite 366/366 pass.

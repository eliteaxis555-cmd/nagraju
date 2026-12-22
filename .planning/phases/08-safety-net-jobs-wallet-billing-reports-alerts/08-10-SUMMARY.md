---
phase: 08-safety-net-jobs-wallet-billing-reports-alerts
plan: 10
subsystem: docs
tags: [runbook, fixture, cleanup, verification, zero-dependency, node-test, checkpoint-pending]
status: in_progress
checkpoint_status: "Task 1 complete; Task 2 blocking human hosted/browser/provider checkpoint pending"

requires:
  - phase: 07-follow-ups-callbacks-transfers
    provides: "07-07 runbook/fixture conventions and frozen migrations 001-016"
  - phase: 08-safety-net-jobs-wallet-billing-reports-alerts
    provides: "08-01..08-09 migrations 017-023, seven verification SQLs, 21 Edge functions, helpers, /credit and /reports UI"
provides:
  - "docs/runbook-phase8.md (Steps 0-8, Vault/non-secret setting placeholders, W8-01..W8-37 all Pending)"
  - "supabase/tests/phase8_browser_fixture.sql synthetic fixed-marker fixture (NOT A MIGRATION)"
  - "supabase/tests/phase8_browser_cleanup.sql ordered FK-safe cleanup, safe settings reset and residuals"
  - "tests/phase8-runbook.test.mjs zero-dependency state-agnostic runbook/fixture tests with EXPECT_PENDING_ROWS gate"
affects: [09, checkpoint]

actuals:
  tokens: 35671
  tasks: 1
  commits: 2
  plan_head_before: "8a5b0f8"
  plan_head_after: "3ff74cb"

tech-stack:
  added: []
  patterns:
    - "Operator runbook with names-only secrets, Vault-encrypted phase8_cron_secret + mirrored Edge CRON_SECRET dual-store rotation, non-secret DB setting placeholders"
    - "Single-transaction synthetic fixture/cleanup SQL not under supabase/migrations, fixed UUID markers, numeric wallet_entries ids and ordered WHERE-scoped deletes"
    - "State-agnostic 4-cell W8 results matrix parser with optional EXPECT_PENDING_ROWS=1 authoring gate"

key-files:
  created:
    - docs/runbook-phase8.md
    - supabase/tests/phase8_browser_fixture.sql
    - supabase/tests/phase8_browser_cleanup.sql
    - tests/phase8-runbook.test.mjs
  modified: []

key-decisions:
  - "Task 1 authored W8-01..W8-37 all Pending with empty result; Task 2 blocking hosted/browser/provider checkpoint remains pending and was intentionally not executed"
  - "Cleanup resets only the listed Phase 8 gate fields on settings id=1 (digest_enabled false, digest_time null, alert_email null, alert_whatsapp null, low_balance_amount null, negative_grace null, audio_mode on_demand, purchased_concurrency_limit null, transcript_retention_days null, transfer_enabled false, callback_auto_enabled false) and never deletes settings/profiles/auth"
  - "Fixture uses explicit numeric bigserial wallet_entries ids 800841..800846 and fixed synthetic UUIDs 00000000-0000-4000-8000-0000000008xx with on conflict (id) do nothing"

requirements-completed: []

coverage:
  - id: D1
    description: "Phase 8 runbook Steps 0-8, 017-023 paste order, seven verification SQLs, 21 JWT-off deploy commands, Vault/non-secret setting placeholders, fixture/cleanup docs, W8-01..W8-37 all Pending and honesty/read-only rules"
    requirement: "JOB-10"
    verification:
      - kind: unit
        ref: "$env:EXPECT_PENDING_ROWS='1'; node --test tests/phase8-runbook.test.mjs (11/11 pass)"
        status: pass
      - kind: unit
        ref: "node --test tests/phase8-runbook.test.mjs (11/11 pass, state-agnostic)"
        status: pass
    human_judgment: false
  - id: D2
    description: "Synthetic browser fixture/cleanup SQL safety, fixed markers, numeric wallet ids, ordered WHERE-scoped deletes, safe settings reset and residuals"
    requirement: "PRIV-06"
    verification:
      - kind: unit
        ref: "tests/phase8-runbook.test.mjs#9 fixture SQL and #10 cleanup SQL"
        status: pass
    human_judgment: false
  - id: D3
    description: "Hosted apply/verification, Vault/Edge secret confirmation, 21 Edge deploys, local build/sweep, static host redeploy, fixture/cleanup run, real provider checks and W8 browser/role walkthrough"
    requirement: "WALLET-01"
    verification: []
    human_judgment: true
    rationale: "Requires hosted Supabase console/API access, credentials, a browser session and real provider access; deferred to the Task 2 blocking human checkpoint. W8-01..W8-37 remain Pending with empty results."
---

# Phase 08 Plan 10: Safety-Net Jobs, Wallet & Billing, Reports & Alerts Runbook Summary

**Task 1 complete: Phase 8 operator runbook, synthetic browser fixture/cleanup SQL and state-agnostic zero-dependency runbook/fixture tests; Task 2 blocking human hosted/browser/provider checkpoint remains pending with W8-01..W8-37 all Pending**

## Performance

- **Duration:** Task 1 authoring session (~20 min)
- **Tasks:** 1 of 2 complete (Task 2 blocking checkpoint pending)
- **Files created:** 4 (no migrations, source UI/Edge files, package.json or Phase 1-7 files modified)
- **Commits:** 2 task commits (`e20df4b`, `3ff74cb`)

## Accomplishments

- Created `docs/runbook-phase8.md` following Phase 4-7 runbook style: title, who-does-what, secrets/privacy and scope/boundaries banners; Steps 0-8 with migration paste order 017-023 (expected `Success. No rows returned`, frozen 001-016), seven rolled-back verification SQL files (NOT A MIGRATION, PASS notices, zero leftovers), expected 12 static `cron.job` rows/UTC-IST schedules and absent daily-digest while disabled, all 21 `--no-verify-jwt` deploy commands, existing `keep-warm`/`dispatch-due`/`retry-events` unchanged, Vault secret name `phase8_cron_secret` + mirrored Edge `CRON_SECRET` dual-store rotation with no secret value in repo/commands/plaintext DB settings, non-secret `app.phase8_functions_base_url`/`app.vobiz_cdr_enabled` placeholders, local build/bundle secret sweep gate, fixture/cleanup order and safe settings reset, real provider honesty procedure, read-only SELECT snippets and results rules.
- Authored W8-01..W8-37 matrix covering all 22 Phase 8 requirements and five success criteria; every row is `Pending` with an empty Reported result cell; no hosted/provider/browser result was fabricated and no secret or `.env.local` was read.
- Created `supabase/tests/phase8_browser_fixture.sql` (NOT A MIGRATION, single transaction, fixed synthetic UUIDs/rate 8000001/phones/contacts 0801-0804/tickets 0831-0834/calls 0821-0828/follow-up 0811/numeric wallet entries 800841-800846 with `PHASE8-BROWSER-SYNTHETIC`, synthetic unpublished quoted mismatch with `quoted_mismatch` flag, synthetic Telugu unanswered question, no settings/auth/profiles/notifications/job_runs mutation, `on conflict (id) do nothing`).
- Created `supabase/tests/phase8_browser_cleanup.sql` (NOT A MIGRATION, single transaction, 10 WHERE-scoped ordered deletes notifications -> wallet_entries -> followups -> ticket_events -> calls -> tickets -> contact_notes -> contacts -> rates -> fixture-keyed audit rows, safe settings reset on id=1 for the 11 listed fields, never deletes settings/profiles/auth, residuals and optional targeted cleanup documented).
- Created `tests/phase8-runbook.test.mjs` (zero-dependency node:test/assert/fs; state-agnostic 4-cell W8 parser; optional `EXPECT_PENDING_ROWS=1` all-Pending gate; static runbook/fixture/cleanup/privacy/requirements/package assertions).

## Task Commits

1. **Task 1: Runbook, synthetic browser fixture/cleanup SQL** - `e20df4b` (feat)
2. **Task 1: Phase 8 runbook and fixture tests** - `3ff74cb` (test)

**Plan docs summary commit:** committed after this file as `docs(08-10): add Phase 8 runbook/checkpoint summary noting Task 1 complete and blocking checkpoint pending`.

**Task 2 (blocking human checkpoint):** NOT executed; pending operator/orchestrator hosted/browser/provider observations.

## Files Created

- `docs/runbook-phase8.md`
- `supabase/tests/phase8_browser_fixture.sql`
- `supabase/tests/phase8_browser_cleanup.sql`
- `tests/phase8-runbook.test.mjs`

## Test Results

- Authoring gate: `$env:EXPECT_PENDING_ROWS='1'; node --test tests/phase8-runbook.test.mjs` -> **11 tests, 11 pass, 0 fail**.
- State-agnostic: `node --test tests/phase8-runbook.test.mjs` -> **11 tests, 11 pass, 0 fail**.
- Full suite: `node --test tests/*.test.mjs` -> **1389 tests, 1389 pass, 0 fail** (1378 baseline after commit `8a5b0f8` plus 11 new Phase 8 runbook tests).

## Decisions Made

- Kept Task 2 blocking human checkpoint untouched: W8-01..W8-37 remain `Pending` with empty Reported results; hosted Supabase/Sarvam/Vobiz/Resend/hosting calls, secret values and `.env.local` reads were not performed.
- Pinned cleanup settings reset to exactly the 11 listed Phase 8 gate fields and kept non-listed settings (`sla_hours`, `audio_archive_cap_mb`, etc.) untouched.
- Documented residuals explicitly: settings audit rows, walkthrough job_runs/job_dispatches/non-fixture notifications, optional Storage backup objects, Vault secret `phase8_cron_secret` and `cron.job` rows remain; fixture audit rows are deleted after source deletes.

## Deviations from Plan

None for Task 1. Task 2 is intentionally pending per the blocking human checkpoint scope; no code/migration/test/UI changes were made at the checkpoint and no results were fabricated.

## Open Items

- Task 2 blocking hosted/browser/provider checkpoint: apply migrations 017-023 and run seven verification SQLs on test project `wbuqyyyucicobxygadfq`, create Vault secret `phase8_cron_secret` + configure non-secret DB settings, deploy 21 Edge Functions with JWT verification disabled, local build/bundle sweep, static host redeploy, fixture load/cleanup, W8-01..W8-37 walkthrough and real provider checks only when prerequisites exist; update only W8 results rows from reported non-secret observations.
- Phase 2 Vobiz/telephony, Phase 4 Sarvam console, Phase 6 hosted/manual blockers remain tracked; production Mumbai `ap-south-1` re-run remains later.

## Self-Check: PASSED

- All created files exist on disk: `docs/runbook-phase8.md`, `supabase/tests/phase8_browser_fixture.sql`, `supabase/tests/phase8_browser_cleanup.sql`, `tests/phase8-runbook.test.mjs`.
- Task commits `e20df4b` and `3ff74cb` exist on `main`; authoring gate 11/11 and state-agnostic 11/11 pass; full suite 1389/1389 pass; W8 rows remain all Pending with empty results.

---
*Phase: 08-safety-net-jobs-wallet-billing-reports-alerts*
*Task 1 complete; Task 2 blocking checkpoint pending*

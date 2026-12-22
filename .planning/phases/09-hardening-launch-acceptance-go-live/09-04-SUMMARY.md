---
phase: 09-hardening-launch-acceptance-go-live
plan: 04
subsystem: docs
tags: [runbook, acceptance, w9-matrix, go-live, audit, dpdp, api-surface, zero-dependency, node-test, checkpoint-pending]
status: in_progress
checkpoint_status: "Authoring tasks complete (runbook + runbook test); Task 3 blocking human hosted/browser/provider/go-live checkpoint pending and not executed"

requires:
  - phase: 09-hardening-launch-acceptance-go-live
    provides: "09-01 API surface audit CLI/doc/tests, 09-02 migration 024 + audit verification SQL/tests, 09-03 DPDP checker + verification SQL/tests"
  - phase: 08-safety-net-jobs-wallet-billing-reports-alerts
    provides: "Phase 8 migrations 017-023, 21 Edge functions, runbook/test patterns and results rules"
provides:
  - "docs/runbook-phase9.md (Steps 0-9, ownership matrix, audit drill, DPDP walkthrough, OPS-08 scripted acceptance, API-01 probes, OPS-04 go-live/rollback, W9-01..W9-44 all Pending/empty)"
  - "tests/phase9-runbook.test.mjs zero-dependency state-agnostic W9 coverage/hygiene tests with EXPECT_PENDING_ROWS=1 authoring gate"
affects: [checkpoint, launch]

actuals:
  tokens: 21292
  tasks: 2
  commits: 2
  plan_head_before: "cd30e19"
  plan_head_after: "01cfee0"

tech-stack:
  added: []
  patterns:
    - "Operator runbook with who-does-what, secrets/privacy, scope/boundaries and placeholder banners; secret/env names only and synthetic-only test data"
    - "State-agnostic W9 4-cell results matrix parser with optional EXPECT_PENDING_ROWS=1 all-Pending authoring gate"
    - "Static hygiene scans for secret-shaped literals, non-synthetic phone tokens, env-file read instructions, placeholders, cron schedule literal and fabricated result claims"

key-files:
  created:
    - docs/runbook-phase9.md
    - tests/phase9-runbook.test.mjs
  modified: []

key-decisions:
  - "All 44 W9 rows authored Pending with empty Reported result cells; no provider/phone/hosted/browser/email/cron/audit result fabricated or claimed"
  - "Flagged Phase 2 Nagaraj app_version 3 baseline documented as NO-GO until prompt refresh/commit/release and real-call verification; accepted deviations AR-2/OPS-06 and OPS-07 PAYG 4 recorded honestly"
  - "Runbook Steps 0-9 reference migration 024 after frozen 023, both phase9 verification SQLs (NOT migrations), 52 functions = 31 existing + 21 Phase 8, two public build env names, read-only SQL and go/no-go hard gates"
  - "Test is state-agnostic by default so future honest checkpoint row updates keep it green; EXPECT_PENDING_ROWS=1 enforces authored all-Pending state"

requirements-completed: []

coverage:
  - id: D1
    description: "docs/runbook-phase9.md complete Phase 9 operator runbook Steps 0-9 with banner rules, ownership matrix, SEC-04 audit drill, SEC-05 DPDP walkthrough, OPS-08 staging/live scripted acceptance matrix, API-01 auth/idempotency/bundle probes, OPS-04 forwarding/watch/fallback/rollback and go/no-go checklist, read-only queries and W9-01..W9-44 all Pending"
    requirement: "OPS-08"
    verification:
      - kind: unit
        ref: "node -e shape check (phase9-runbook-shape-ok)"
        status: pass
      - kind: unit
        ref: "$env:EXPECT_PENDING_ROWS='1'; node --test tests/phase9-runbook.test.mjs (12/12 pass)"
        status: pass
    human_judgment: false
  - id: D2
    description: "tests/phase9-runbook.test.mjs zero-dependency state-agnostic coverage, W9 parser/validator, EXPECT_PENDING_ROWS authoring gate, privacy/hygiene/scope scans and no fabricated result claims"
    requirement: "API-01"
    verification:
      - kind: unit
        ref: "node --test tests/phase9-runbook.test.mjs (12/12 pass state-agnostic)"
        status: pass
      - kind: unit
        ref: "node --test tests/*.test.mjs (1461/1461 pass)"
        status: pass
    human_judgment: false
  - id: D3
    description: "Hosted/browser/real-phone/provider apply/verification and go-live observations for SEC-04 audit drill, SEC-05 DPDP walkthrough, OPS-08 staging then live acceptance, API-01 hosted probes and OPS-04 forwarding/watch/fallback"
    requirement: "OPS-04"
    verification: []
    human_judgment: true
    rationale: "Requires hosted Supabase SQL Editor/deploy access, browser/hosted static host, real phones/Vobiz/Sarvam/Resend consoles and client sign-off; deferred to the Plan 09-04 Task 3 blocking human checkpoint. W9-01..W9-44 remain Pending with empty results."
---

# Phase 09 Plan 04: Hardening, Launch Acceptance & Go-Live Runbook Summary

**Authoring tasks complete: Phase 9 operator runbook Steps 0-9 with W9-01..W9-44 all Pending and zero-dependency state-agnostic runbook tests; Task 3 blocking human hosted/browser/provider/go-live checkpoint remains pending and not executed.**

## What Shipped

- **`docs/runbook-phase9.md`** — complete operator runbook titled `Phase 9 Runbook - Hardening, Launch Acceptance & Go-Live` in the Phase 5-8 style:
  - **Banners:** who-does-what (agent/executor local only, user/orchestrator hosted/provider actions, non-secret observations only), secrets/privacy (all secret/env names only, Vault `phase8_cron_secret`, never `.env.local` read, synthetic-only data, test project `wbuqyyyucicobxygadfq` vs production Mumbai `ap-south-1`), scope/boundaries (Phase 9 files only, no new Edge Functions, 52 = 31 existing + 21 Phase 8, zero new packages/four pins/zero devDependencies, frozen 001-023 plus 024, no UI redesign/PDF shell/prototype, accepted deviations AR-2/OPS-06 and OPS-07 PAYG 4, flagged Nagaraj `app_version 3`, Phase 2/4/6 blockers, no VPS).
  - **Steps 0-9:** Step 0 prerequisites and five-role launch ownership matrix; Step 1 migration `024_phase9_audit_hardening.sql` after `023_phase8_digest_backup.sql`, both phase9 verification SQLs (NOT migrations, rollback, PASS notices, zero leftovers) and local hardening commands; Step 2 verify 52 functions `--no-verify-jwt`, secret names only, local build with two public env names, bundle sweep, static host redeploy/smoke; Step 3 SEC-04 audit drill (score override, wallet entries, settings changes, deployment release/rollback honesty, exports, erasure, catalog/branch triggers, read-only audit queries); Step 4 SEC-05 DPDP walkthrough (generated disclosure, hosted AI+recording notice, flagged Nagaraj NO-GO, DNC, callback gates, erasure/provider external honesty, never card/OTP/password, transcript masking); Step 5 OPS-08 staging then live scripted acceptance all 15 scenario keywords plus failure drills, fixture webhooks, capacity PAYG 4 + 5th caller, reconcile/lost-call, 50-call billing reconciliation, RLS/roles/Realtime/audit matrix and live repeat before forwarding; Step 6 API-01 auth/idempotency/bundle probes; Step 7 OPS-04 hard go/no-go gates, quiet-hour forwarding, first-day watch, escalation, rollback path and first-week review; Step 8 read-only SELECT verification queries; Step 9 results rules and W9-01..W9-44 all authored `Pending` with empty Reported result.
- **`tests/phase9-runbook.test.mjs`** — 12 zero-dependency `node:test` tests importing only `node:test`, `node:assert/strict`, `node:fs`, `node:path`: state-agnostic W9 4-cell parser/validator with `EXPECT_PENDING_ROWS=1` all-Pending authoring gate; Steps 0-9 and requirements `OPS-04`/`OPS-08`/`SEC-04`/`SEC-05`/`API-01` coverage; banner/scope/constraint assertions; privacy/hygiene scans rejecting secret-shaped literals, non-synthetic phone tokens, env-file read instructions, placeholders, `cron.schedule` literal and fabricated/YAML provider pass claims; 52-function directory count and no new deploy; package pin/no devDependencies checks; UI separate review/no redesign.

## Verification Results

- `$env:EXPECT_PENDING_ROWS='1'; node --test tests/phase9-runbook.test.mjs` → **12 tests, 12 pass, 0 fail** (all 44 W9 rows Pending with empty results).
- `node --test tests/phase9-runbook.test.mjs` (state-agnostic) → **12 tests, 12 pass, 0 fail**.
- `node --test tests/*.test.mjs` full suite → **1461 tests, 1461 pass, 0 fail, 0 skipped** (includes all Phase 9 and Phase 8 runbook tests and the new runbook test).
- Runbook shape check `node -e ...` → `phase9-runbook-shape-ok` (title, `| W9-01 |`..`| W9-44 |`, requirement/constraint markers).

## Deviations from Plan

- **Concurrent/shared main workspace only:** authored the two allowed files plus this summary; no source/UI/migration 001-023/Phase 8 files modified, no new packages, no `.env.local` read, no hosted/provider/network action.
- **Runbook row phrasing:** some W9 row topic labels were capitalized/aligned to the test's exact topic keywords (e.g. `House construction`, `Purchase/visit`, `Callbacks`, `Complaint/transfer`, `Price change/publish/release and rollback`, `Unknown items`) without changing meaning or requirements coverage. UI copy/redesign was not touched.

## Pending / Not Done (per assignment)

- **Task 3 blocking human checkpoint NOT executed:** hosted apply of migration 024 and both verification SQLs, 52-function deploy verification, local build/static-host redeploy, hosted API/auth/OPTIONS/idempotency probes, SEC-04 audit drill rows, SEC-05 DPDP staging/live walkthrough (including flagged Nagaraj prompt refresh/release decision), OPS-08 staging then live scripted acceptance, forwarding, first-day watch, first-week fallback/rollback and go/no-go sign-off remain pending for the user/orchestrator; all W9 rows stay `Pending` with empty results and no provider/phone/hosted result is claimed.
- No STATE.md or ROADMAP.md update was performed (explicitly excluded by assignment). Requirements are not marked complete until the blocking checkpoint and go/no-go evidence exist.

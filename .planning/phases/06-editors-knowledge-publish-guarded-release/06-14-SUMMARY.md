---
phase: 06-editors-knowledge-publish-guarded-release
plan: 14
subsystem: docs-tests-ops
tags: [runbook, fixture-sql, cleanup-sql, zero-dependency-tests, state-agnostic-parser, hosted-checkpoint, phase-6]

# Dependency graph
requires:
  - phase: 06-editors-knowledge-publish-guarded-release
    provides: Plans 06-01..06-13 migration 014, phase6_verification.sql, 13 Phase 6 Edge Functions, pure helpers, six Phase 6 UI routes and Harbour role-gated navigation
  - phase: 05-dashboard-reads-today-calls-contacts-tickets
    provides: Phase 5 runbook/fixture/cleanup/test style, four synthetic staff users/profiles, approved four package pins
provides:
  - "docs/runbook-phase6.md: complete Phase 6 operator sequence Steps 0-8, banners, 13 deploy commands, build/sweep gate, synthetic fixture/cleanup order/residuals, manual Sarvam paste/MCP/staging/release/rollback honesty, read-only SQL, W6 results table with 33 recorded rows (25 pass, 8 BLOCKED)"
  - "supabase/tests/phase6_browser_fixture.sql and supabase/tests/phase6_browser_cleanup.sql: synthetic NOT-A-MIGRATION fixture and ordered marker-scoped cleanup"
  - "tests/phase6-runbook.test.mjs: zero-dependency state-agnostic runbook/fixture/cleanup coverage with optional EXPECT_PENDING_ROWS=1 authoring gate"
affects: [phase-7, phase-8, phase-9]

# Actuals (#2632) - same estimateTokens scale (chars/4 over the four plan files, 106,336 chars)
actuals:
  tokens: 26584
  tasks: 2
  commits: 2

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Operator runbooks use secret/env names only, synthetic-only test data, non-production test project scoping and explicit Mumbai ap-south-1 production rules"
    - "NOT-A-MIGRATION fixture/cleanup SQL in supabase/tests with fixed synthetic UUID/phone markers, single transaction and WHERE-scoped ordered deletes"
    - "Zero-dependency node:test runbook coverage with state-agnostic results parser plus optional EXPECT_PENDING_ROWS=1 authoring gate"
    - "Hosted/manual observations recorded only from reported non-secret results; real-provider rows remain BLOCKED when prerequisites/preconditions are missing"

key-files:
  created:
    - docs/runbook-phase6.md
    - supabase/tests/phase6_browser_fixture.sql
    - supabase/tests/phase6_browser_cleanup.sql
    - tests/phase6-runbook.test.mjs
  modified: []

key-decisions:
  - "Runbook cleanup order is fixture source rows first, then fixture-keyed audit_log/catalog_changes rows using exact 014/009 entity conventions; cleanup never deletes settings/profiles/auth rows and never claims audit rows are untouched"
  - "W6 results rows were updated only from user/orchestrator-reported non-secret observations; every pass has a non-empty observation and every BLOCKED row carries a concrete reason"
  - "Real Sarvam apply/staging/release/rollback rows stay BLOCKED because Phase 2 Vobiz/staging deployment is missing and the flagged Nagaraj prompt precondition is unmet"
  - "Hosted static redeploy row stays BLOCKED pending the user's corrected Vercel env/redeploy; local static-server smoke is recorded only as local evidence"
  - "active_version_patch_verified stays false and procedural-only; no DB-enforced protection is claimed and no operator SQL was run"

patterns-established:
  - "Authoring and checkpoint phases split: static runbook/fixture/test authoring verified with EXPECT_PENDING_ROWS=1, then state-agnostic mixed-state validation after reported observations"
  - "Secret/PII honesty gates proven by static scans for secret-shaped literals, unfinished placeholders, cron schedule calls and env-file reads"

requirements-completed: [KNOW-01, KNOW-02, KNOW-03, KNOW-04, UI-07, UI-08, UI-09, UI-10, UI-13, OPS-01, OPS-02]

coverage:
  - id: D1
    description: "Phase 6 operator runbook with Steps 0-8, 13 deploy commands, build/sweep gate, fixture/cleanup/residuals, manual Sarvam honesty, read-only SQL and state-agnostic W6 results matrix"
    requirement: "OPS-02"
    verification:
      - kind: unit
        ref: "node --test tests/phase6-runbook.test.mjs (11/11 pass, state-agnostic default and EXPECT_PENDING_ROWS=1 authoring gate)"
        status: pass
    human_judgment: false
  - id: D2
    description: "Synthetic Phase 6 browser fixture and ordered marker-scoped cleanup SQL"
    requirement: "OPS-01"
    verification:
      - kind: unit
        ref: "node --test tests/phase6-runbook.test.mjs#9-10 (fixture/cleanup static assertions)"
        status: pass
    human_judgment: false
  - id: D3
    description: "Hosted migration 014/verification, 13 JWT-off Edge deploys, local build/bundle sweep, browser walkthrough and W6 results recording"
    requirement: "KNOW-04"
    verification:
      - kind: manual_procedural
        ref: "Hosted observations recorded in docs/runbook-phase6.md Step 5 W6-01..W6-33 (25 pass, 8 BLOCKED); post-update node --test tests/phase6-runbook.test.mjs 11/11 pass"
        status: pass
    human_judgment: true
    rationale: "Hosted Supabase/Edge/Vercel/Sarvam checks require operator credentials and were reported by the orchestrator; real-provider rows remain honestly blocked pending Phase 2 Vobiz/staging deployment and the flagged Nagaraj prompt precondition."

# Metrics
duration: multi-session (runbook authoring + hosted checkpoint)
completed: 2026-12-21
status: complete
---

# Phase 6 Plan 14: Phase 6 Runbook, Synthetic Fixture/Cleanup and Hosted Checkpoint Summary

**Phase 6 operator runbook with Steps 0-8, synthetic fixture/cleanup SQL, state-agnostic tests and a hosted checkpoint recorded honestly: 25 pass, 8 BLOCKED (hosted Vercel redeploy + real Sarvam/provider rows), zero fabricated results.**

## Performance

- **Duration:** multi-session (Task 1 runbook/fixture/test authoring; Task 2 blocking hosted/browser/Sarvam checkpoint and results update)
- **Completed:** 2026-12-21
- **Tasks:** 2 completed
- **Files modified:** 4 plan files (3 created + runbook updated with reported observations), plus this SUMMARY

## Accomplishments

- **Task 1 (commit `3f0c299`)** created `docs/runbook-phase6.md`, `supabase/tests/phase6_browser_fixture.sql`, `supabase/tests/phase6_browser_cleanup.sql` and `tests/phase6-runbook.test.mjs`.
  - Runbook covers title/who-does-what/secrets/privacy/scope banners; migration 001-013 frozen + 014 new; Node wording; secret/mode env names only; Phase 5 synthetic users reused; null Sarvam/deployment IDs; procedural-only `active_version_patch_verified`; flagged Nagaraj prompt precondition; Steps 0-8 with 13 `--no-verify-jwt` deploys, handler-side auth, OPTIONS 204 CORS observation separate from 401/403; zero new packages/four pins/build/sweep gate; fixture load/cleanup ordering/residuals; manual Sarvam paste/MCP/staging/release/rollback honesty; read-only SQL; results rules and DPDP external checklist.
  - Fixture is a NOT-A-MIGRATION single-transaction synthetic-only SQL file with fixed `...06xx` UUIDs, synthetic `+919000000061/62/63` phones, confirmed branch, confirmed/unit-less/wire/unconfirmed catalog rows, business_hours days 0..6, holiday `2099-12-31` and two staff rows; no settings/auth/profiles mutation. Cleanup is marker-scoped, WHERE on every delete, source deletes first then fixture-keyed audit_log/catalog_changes using exact 014/009 conventions; never deletes settings/profiles/auth rows; documents residuals and optional targeted cleanup by recorded publication/app ids.
  - Static test validates runbook/fixture/cleanup coverage, privacy/honesty scans and state-agnostic W6 parser; `EXPECT_PENDING_ROWS=1` authoring gate passed 11/11 (all W6 rows Pending/empty).
- **Task 2 (this documentation commit)** updated all 33 W6 results rows in `docs/runbook-phase6.md` from reported non-secret observations only: **25 pass, 8 BLOCKED, 0 fail, 0 Pending**.
  - Hosted observations: migration 014 applied HTTP 201; `phase6_verification.sql` reran HTTP 201 after earlier test-SQL fix `ad753e1`; all 13 Edge Functions ACTIVE `verify_jwt:false` v1; secret/mode names confirmed; unauthenticated POST 401 and OPTIONS 204 for all 13; local static build exit 0 generating 83 files including 6 new routes; bundle sweep clean (the `mask_pii` false-positive substring disclosed honestly); fixture loaded and cleanup ran twice HTTP 201 in documented order; post-cleanup fixture counts zero while settings versions advanced (catalog_version 58, published_catalog_version 16), 1 knowledge_publications residual, 4 synthetic profiles, deployment fields null and active_version_patch_verified false, no agents/agent_versions rows.
  - Browser walkthrough recorded: four role sign-ins/nav; catalog edit/CSV import/change history/out-of-date banner; branches edit/version bump; publish preview included 4/excluded 24 and publication/audit success; staff-hours/rota panel; agent screen status/variables/switches/active-PATCH hidden; settings eight sections, callback validation failure, admin-only users/manager denial; RLS/role 403s and CORS separation.
  - Honest BLOCKED rows: W6-05 hosted static redeploy pending corrected Vercel env/redeploy (local `out/` smoke passed); W6-16/17 manual Sarvam apply/record/staging blocked by flagged Nagaraj prompt precondition and missing Phase 2 staging deployment/Vobiz; W6-22/23/25/26/32 provider pause/resume/release/rollback/staging calls blocked on missing Phase 2 deployment/telephony; no provider success/version fabricated.
- Post-update verification: `node --test tests/phase6-runbook.test.mjs` → **11/11 pass**; all Phase 6 test files combined → **303 tests, 303 pass, 0 fail**; Phase 5 runbook test → **10/10 pass**.

## Hosted Observations (non-secret)

- Test project only: `wbuqyyyucicobxygadfq`; all commands/observations used names/indicator values only; no secret values, passwords/tokens, real PII or environment-file access.
- Migration 014 HTTP 201 (empty result); verification script HTTP 201 after the earlier verification test fix `ad753e1` (no migration change); no pg_cron schedules created.
- 13 Edge Functions deployed ACTIVE `verify_jwt:false` v1: `catalog-update`, `catalog-import`, `branches-update`, `hours-update`, `staff-update`, `settings-update`, `agent-modes`, `users-admin`, `knowledge-publish`, `deployment-sync`, `deployment-pause`, `deployment-resume`, `deployment-release`.
- Edge secret names confirmed only: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SARVAM_API_KEY`, existing `TOOL_SECRET`, `CRON_SECRET`, `SARVAM_WEBHOOK_SIGNING_SECRET`; mode env names `START_HOOK_MODE` and `TICKET_TOOL_MODE` present with operator-alignment note.
- Local build: four pins unchanged, zero devDependencies, `out/` 83 files including all six Phase 6 routes; sweep found no secret env values and only allowed `NEXT_PUBLIC_*` names; source env reads confined to `src/lib/browser-config.mjs`.
- Expected test-project residuals after cleanup: `catalog_version` 58 (cleanup does not decrement), `published_catalog_version` 16, one walkthrough `knowledge_publications` row, four synthetic profiles, deployment fields null and `active_version_patch_verified` false; no fixture rows remain and no agents/agent_versions rows created.
- BLOCKED rows remain: hosted Vercel redeploy (W6-05), manual Sarvam apply/staging (W6-16/17), and live provider pause/resume/release/rollback/staging (W6-22/23/25/26/32). Phase 2 Vobiz/telephony, the flagged staging-agent prompt decision and Phase 4 provider manual items remain outside Phase 6; production Mumbai `ap-south-1` project recreation still required before launch.

## Task Commits

1. **Task 1: Phase 6 operator runbook, synthetic browser fixture/cleanup SQL and state-agnostic tests** - `3f0c299` (docs)
2. **Task 2: Record reported hosted/browser/Sarvam non-secret observations in W6 matrix and complete runbook plan** - this documentation commit (`docs(06-14): record phase 6 hosted observations and complete runbook plan`)

**Plan metadata:** included in Task 2 documentation commit (runbook + SUMMARY only).

## Files Created/Modified

- `docs/runbook-phase6.md` — complete Phase 6 runbook Steps 0-8; W6 results matrix updated with reported observations (25 pass, 8 BLOCKED).
- `supabase/tests/phase6_browser_fixture.sql` — synthetic NOT-A-MIGRATION Phase 6 fixture.
- `supabase/tests/phase6_browser_cleanup.sql` — ordered marker-scoped NOT-A-MIGRATION cleanup with documented residuals and optional targeted cleanup.
- `tests/phase6-runbook.test.mjs` — zero-dependency static/state-agnostic runbook, fixture and cleanup tests plus optional `EXPECT_PENDING_ROWS=1` gate.
- `.planning/phases/06-editors-knowledge-publish-guarded-release/06-14-SUMMARY.md` — this summary.

## Decisions Made

- Only reported non-secret observations were filled into Step 5 W6 rows; pass/fail rows carry non-empty observations, Pending rows keep empty results (none remain), and BLOCKED rows carry concrete non-secret reasons.
- Real-provider and hosting outcomes were not inferred: Vercel hosted redeploy remains BLOCKED, and all real Sarvam apply/staging/release/rollback rows remain BLOCKED pending Phase 2 deployment/telephony and/or the flagged Nagaraj prompt precondition.
- `active_version_patch_verified` remained false; no operator SQL was run and the procedural-only (not DB-enforced) caveat is preserved.
- Results cells were kept single-line without pipe characters; cross-references to other W6 item IDs inside result prose were paraphrased to keep each W6 ID appearing exactly once.

## Deviations from Plan

None - plan executed as written. Task 1 authored all four files with the authoring gate green; Task 2 updated only the 33 W6 results rows from reported non-secret observations and made no code/migration/test/source changes.

## Issues Encountered

- Hosted static redeploy (W6-05) cannot be confirmed until the user applies the corrected Vercel publishable key/env and redeploys; local static-server deep links were verified but are recorded separately as local evidence.
- Real Sarvam staging/release path (W6-16/17/22/23/25/26/32) is blocked by missing Phase 2 Vobiz/staging deployment and the unmet flagged Nagaraj prompt precondition; no provider success or version was fabricated.
- Earlier verification test-SQL bugs (`ad753e1`) were fixed before this checkpoint; migration 014 itself was unchanged.

## Authentication Gates

None at this plan; hosted/credentialed work was performed by the user/orchestrator and reported as non-secret observations.

## User Setup Required

- Fix the Vercel publishable-key environment/rebuild and redeploy `out/` to confirm W6-05 hosted deep links.
- Before any real Sarvam apply/record/staging/release/rollback: resolve Phase 2 Vobiz staging deployment and either refresh the staging agent `AI-Inbound--c6b96606-9b6e` baseline `app_version 3` Nagaraj prompt to the generated hook-off instructions or record explicit user/client acceptance of the flagged deviations; keep `active_version_patch_verified` false unless Phase 2 evidence and operator SQL are recorded.

## Next Phase Readiness

- Phase 6 runbook, fixture/cleanup and static tests are complete and green (303/303 Phase 6 tests, 11/11 runbook tests state-agnostic, 10/10 Phase 5 runbook test).
- Phase 7/8 work remains deferred as documented; production Mumbai `ap-south-1` project recreation still required before live/confidential data.

---

*Phase: 06-editors-knowledge-publish-guarded-release*
*Completed: 2026-12-21*

## Self-Check: PASSED

- Created files exist: `docs/runbook-phase6.md`, `supabase/tests/phase6_browser_fixture.sql`, `supabase/tests/phase6_browser_cleanup.sql`, `tests/phase6-runbook.test.mjs`, and this SUMMARY are on disk.
- Task 1 commit `3f0c299` verified as ancestor of HEAD; Task 2 documentation commit records only `docs/runbook-phase6.md` and this SUMMARY.
- Verification: `node --test tests/phase6-runbook.test.mjs` -> 11 tests, 11 pass, 0 fail; all Phase 6 tests -> 303 pass, 0 fail; Phase 5 runbook test -> 10 pass, 0 fail.

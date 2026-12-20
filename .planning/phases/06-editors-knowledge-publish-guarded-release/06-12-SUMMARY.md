---
phase: 06-editors-knowledge-publish-guarded-release
plan: 12
subsystem: ui
tags: [nextjs, static-export, supabase, edge-functions, agent-deployment, guarded-release, zero-dependency-tests]

# Dependency graph
requires:
  - phase: 06-editors-knowledge-publish-guarded-release
    provides: Plan 06-03 pure helpers (agent/knowledge/admin-capabilities/ist) and Plan 06-07/06-08 knowledge-publish and deployment-sync/pause/resume/release Edge handlers
provides:
  - /agent static client screen (Harbour design) showing deployment status/version, knowledge versions, agents/versions, 26 output variables, LIVE-07 switches, sync/pause/resume controls, guarded release/rollback gates and manager deployment audit log
  - tests/phase6-agent-ui.test.mjs zero-dependency static contract suite (17 passing tests)
affects: [06-14 verification walkthrough, Phase 7/8 dashboard screens]

# Actuals (#2632)
actuals:
  tokens: 20779
  tasks: 2
  commits: 2
  plan_head_before: 1862f1b1bc8349f559249bb2fbd374cc10532d03
  plan_head_after: fb352ac

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Static 'use client' Next.js page with RLS reads via existing session client and writes only through invokeDashboardFunction"
    - "Capability-gated manager-only tables (knowledge_publications, audit_log) conditionally queried so agent/viewer never issue them"
    - "Release/rollback UI mirrors server guards with validateReleaseForm + buildReleaseBody/buildRollbackBody; server stays authoritative"
    - "Auto-sync-once mount guard via ref keyed to profile id; honest provider-error/not-configured notices"

key-files:
  created:
    - src/app/agent/page.jsx
    - tests/phase6-agent-ui.test.mjs
  modified: []

key-decisions:
  - "Kept settings Sarvam org/workspace/deployment IDs selected only to compute configured and never rendered raw; audit log displays allowlisted entity_id as required by Plan 06-12 Task 2"
  - "Auto deployment-sync runs once per manager profile on mount (ref guarded) and only explicit/manual success/error notices follow; unconfigured deployments show honest fallback values and disabled provider actions"
  - "stagingTested for release/rollback targets is derived only from publications.some(p => p.applied_agent_version === targetVersion && p.staging_tested_at != null); active_patch option is rendered only when settings.active_version_patch_verified === true with the procedural caveat visible"

patterns-established:
  - "Agent screen: Harbour .page/.page-head/.card/.detail-grid/.table-wrap/.notice/.pill/.checkbox-row classes reused without changing globals.css or layout.jsx"
  - "Safe fixed error-code maps with generic fallback; no raw provider error text, console logging, storage, env reads or direct table writes/RPCs"

requirements-completed: [UI-10, KNOW-04, OPS-02]

# Metrics
duration: 25min
completed: 2026-12-20
status: complete
---

# Phase 06 Plan 12: Agent Screen Summary

**Agent screen with honest deployment status/version, knowledge version state, 26 output variables, LIVE-07 switches, sync/pause/resume controls, guarded release/rollback gates and manager deployment audit log**

## Performance

- **Duration:** ~25 min
- **Started:** 2026-12-20
- **Completed:** 2026-12-20
- **Tasks:** 2
- **Files modified:** 2 created (0 existing files modified)

## Accomplishments
- Created `src/app/agent/page.jsx` as a static `'use client'` route readable by all active roles: reads allowlisted `settings`, `agents` and `agent_versions` columns under RLS; computes `configured` only from non-empty `sarvam_org_id`/`sarvam_workspace_id`/`deployment_id` strings and never renders those settings IDs raw.
- Deployment status card shows `Not configured` / `Unknown` / `Not synced` fallbacks when unconfigured and `deploymentStatusLabel(settings.deployment_status)` / version in use / IST last sync when configured, plus `currentCallCountLabel` explanation; managers get a ref-guarded one-time `deployment-sync` on mount and Sync/Pause/Resume controls with inline confirmation checkboxes, safe mapped errors and honest not-configured/provider-error notices.
- Knowledge versions card shows `catalog_version`, `published_catalog_version`, `outOfDateState` banner/link to `/publish` for admin/manager and manager latest publication applied/staging state via `isStagingTested`; Agent records card renders agents, recorded versions (IST, desc limit 50) and the 26 `AGENT_OUTPUT_VARIABLE_NAMES`; Switches card renders `START_HOOK_MODES`/`TICKET_TOOL_MODES` with `buildAgentModesBody` + `agent-modes` and LIVE-07 Edge-secret alignment helper text for admin/manager only.
- Guarded Release and Rollback cards use recorded `agent_versions` / `versionsForRollback(agentVersions, currentAppVersion)`, current call count with Refresh status (`deployment-sync`), `pause_resume` default and `active_patch` only when `settings.active_version_patch_verified === true` (explicit not-verified note otherwise), quiet-hour confirmation checkbox, exact `validateReleaseForm` inputs, exact `buildReleaseBody`/`buildRollbackBody` payloads to `deployment-release`, safe errors and success summaries with from/to versions and call count.
- Recent deployment log renders manager-only `audit_log` rows (`action like 'deployment_%'`, desc limit 30) pulling only allowlisted fields (step/status/entity_id/before/after/created IST) with honest empty state; all timestamps render via `formatIst`, every section has loading/error/empty states and accessible labels/roles.
- Added `tests/phase6-agent-ui.test.mjs` with 17 zero-dependency static/pure contract tests covering RLS reads and manager-only queries, configured/fallback display logic, role gating, switches payload, sync/pause/resume payloads/confirmations/auto-sync guard, active_patch gating, exact stagingTested derivation, release/rollback validation/builders, log columns/IST, allowed Edge functions only, and hygiene (no direct writes, RPC, console, storage, HTML injection, env, secrets, next-image or new deps).

## Task Commits

Each commit used exact-path `git commit --only` against only this plan's files:

1. **Task 1/2 implementation: Agent screen** - `a2a183e` (feat: add Agent screen with deployment status, switches and guarded release)
2. **Task 1/2 static contract tests** - `fb352ac` (test: add static contract tests for Agent screen)

**Plan metadata:** committed separately per orchestrator instruction (`docs(06-12): complete phase 6 agent ui plan`).

_Note: both plan tasks modify the same two files; implementation landed in one page file, so the two atomic commits split by page implementation (feat) and zero-dependency test suite (test) rather than four overlapping partial-file commits._

## Files Created/Modified
- `src/app/agent/page.jsx` - Agent screen: deployment status/version/knowledge versions/agents/versions/26 variables, switches, sync/pause/resume, guarded release/rollback, deployment log; Harbour classes with no CSS/layout changes.
- `tests/phase6-agent-ui.test.mjs` - Zero-dependency node:test static/pure contract suite (17 tests).

## Decisions Made
- Settings IDs (`sarvam_org_id`, `sarvam_workspace_id`, `deployment_id`) are selected only to compute `configured` and never rendered raw; the manager audit log renders allowlisted `entity_id` as required by Plan Task 2.
- Auto `deployment-sync` is invoked once per manager profile on mount (ref guard) so fresh provider status/current call count load without loops; manual Sync/Refresh buttons reuse the same handler. Auto provider errors surface a safe notice without inventing status; unconfigured status shows honest fallbacks and disables Pause/Resume/Release/Rollback.
- Release/rollback staging gate is derived only from recorded publications (`applied_agent_version === targetVersion && staging_tested_at != null`); `active_patch` renders only when `active_version_patch_verified === true` with the procedural operator-only caveat; server remains authoritative.

## Deviations from Plan

### Auto-fixed Issues
None - no blocking bugs or missing critical functionality required auto-fixes; implementation followed plan helpers/contracts.

### Process deviation
- Both plan tasks touch the same two files and were implemented together before committing; to preserve atomic exact-path commits requested for this parallel wave, commits were split as one `feat` commit for `src/app/agent/page.jsx` and one `test` commit for `tests/phase6-agent-ui.test.mjs` instead of two overlapping per-task file commits. No other files touched; no dependencies added.
- Build/browser walkthrough and real Sarvam sync/pause/resume/release/rollback were intentionally not run here (prohibited in this executor context; real provider checks remain Plan 06-14's blocking checkpoint).

**Total deviations:** 0 auto-fixed (process commit-splitting note only)
**Impact on plan:** None on code/content; all must-haves implemented and statically tested.

## Issues Encountered
- Concurrent executors landed unrelated commits on `main` while this plan ran (including a 06-09 tracking commit interleaved between this plan's two commits); all staging/commits used exact paths via `git commit --only`, so no other plan's files were staged or modified.
- `node --test tests/phase6-agent-ui.test.mjs`: 17/17 passing. Phase 5 UI regression suite (`phase5-scaffold`, `phase5-today`, `phase5-calls-ui`, `phase5-contacts-ui`, `phase5-tickets-ui`): 106/106 passing. JSX parsed successfully with the local Next SWC parser; no `npm install`/`next build` or network/hosted calls were run.

## User Setup Required
None - no external service configuration required by this plan.

## Next Phase Readiness
- `/agent` satisfies UI-10/KNOW-04/OPS-02 at code/static-test level; real provider sync/pause/resume/release/rollback and browser walkthrough remain for Plan 06-14's blocking checkpoint (expect honest not-configured/provider-error states while Phase 2 deployment/telephony is pending).
- No existing files modified, no dependencies added, no direct DB writes/provider calls/secrets; ready for verification.

## Self-Check: PASSED
- FOUND: src/app/agent/page.jsx
- FOUND: tests/phase6-agent-ui.test.mjs
- FOUND: commit a2a183e (page)
- FOUND: commit fb352ac (tests)

---
*Phase: 06-editors-knowledge-publish-guarded-release*
*Completed: 2026-12-20*

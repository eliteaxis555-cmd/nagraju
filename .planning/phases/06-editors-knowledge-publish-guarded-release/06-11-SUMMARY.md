---
phase: 06-editors-knowledge-publish-guarded-release
plan: 11
subsystem: ui
tags: [nextjs, react, supabase-rls, edge-functions, knowledge-publish, zero-dependency-tests]
status: complete

# Dependency graph
requires:
  - phase: 06-editors-knowledge-publish-guarded-release
    provides: Plan 06-03 pure browser knowledge/capability helpers (knowledge.mjs, admin-capabilities.mjs); Plan 06-07 role-checked knowledge-publish handler returning confirmed-only preview/publish/manual-apply/staging shapes; Plan 06-01 migration 014 knowledge_publications/agents columns and RLS; Plan 06-02 editor-rules validation
  - phase: 05-dashboard-reads-today-calls-contacts-tickets
    provides: static dashboard session context, edge-client invokeDashboardFunction, IST formatter, Harbour UI shell/CSS tokens and zero-dependency UI test style
provides:
  - src/app/publish/page.jsx — admin/manager-only static /publish client route with RLS loads, out-of-date banner, server-generated confirmed-only preview/exclusions/warnings, confirmation-gated versioned publish, copy + manual paste/MCP instructions, record applied version, mark staging tested and publication history
  - tests/phase6-publish-ui.test.mjs — 12 zero-dependency static UI contract assertions covering role gate, RLS reads/columns, preview/publish payloads, manual apply, staging gate, history states and hygiene
affects: [06-12, 06-14]

# Actuals (#2632) — same estimateTokens scale (chars/4 over realized files)
actuals:
  tokens: 17806
  tasks: 2
  commits: 3

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Admin/manager-only static client route gates in render, loader and effect before any Supabase read; non-admin/manager gets a plain notice with zero data/invoke calls"
    - "Server-generated confirmed-only knowledge block is displayed read-only from knowledge-publish preview/publish responses; no client block generation and no direct table writes"
    - "Manual-assisted apply is developer-reported via record_applied/mark_staging_tested builders; clipboard copy is try/catch with no logging; no Sarvam/MCP network calls"
    - "Phase 6 publish data reloads through RLS after actions; no Phase 5 Realtime table subscription is added (per 06-UI-SPEC)"
    - "Zero-dependency tests statically assert action payload builders, role gate ordering, safe error mapping and hygiene against the actual page source"

key-files:
  created:
    - src/app/publish/page.jsx
    - tests/phase6-publish-ui.test.mjs
  modified: []

key-decisions:
  - "Role gate uses canManage(profile?.role, 'publishKnowledge') from admin-capabilities.mjs in render, load() and the mount effect; agent/viewer see a plain not-authorised notice and make zero Supabase/invoke calls"
  - "Settings, agents (latest by app_version desc limit 1) and knowledge_publications (10 allowlisted columns ordered created_at desc/id desc limit 20) load under RLS with request-sequence guard; no knowledge_text/preview columns are read from history"
  - "Preview/publish display uses the server's data field names directly (catalog_version, knowledge_text, preview, included, excluded, warnings) and merges publish response fields; the client never builds the knowledge block"
  - "Record applied/mark staging tested target the latest loaded publication matched by publicationId, falling back to the newest history row or the publish result; buttons are gated by selectedPublication/stagingReady"
  - "Realtime is intentionally omitted for Phase 6 editor data per 06-UI-SPEC; reload after actions is via RLS queries only"
  - "Copy block uses navigator.clipboard.writeText inside try/catch with visible status/alert notices and never logs; applied version is validated as a positive integer before buildRecordAppliedBody"

patterns-established:
  - "Phase 6 admin screen: render role gate + guarded loader/effect + request sequence + loading/error/Retry states, Harbour cards/grids/tables/notices and formatIst timestamps"
  - "Edge action forms build bodies with pure knowledge.mjs helpers, map backend error codes through allowlisted message maps with hasOwnProperty fallback, and reload via RLS on success"
  - "Publication history renders truthfully from RLS columns using applyMethodLabel/isStagingTested/stagingReady and hasAppliedRecord with no fabricated versions"

requirements-completed: [KNOW-02, KNOW-03, UI-07]

coverage:
  - id: D1
    description: "Admin/manager-only /publish screen with RLS reads (settings, agents, manager-only knowledge_publications), out-of-date banner via outOfDateState, IST timestamps and loading/error/empty states"
    requirement: "UI-07"
    verification:
      - kind: unit
        ref: "node --test tests/phase6-publish-ui.test.mjs#publish page is a static client page restricted to admin and manager with zero data calls for other roles; ...loads settings, agents and manager-only publication history...; ...shows catalog versions, out-of-date banner via outOfDateState and formats every timestamp in IST"
        status: pass
    human_judgment: false
  - id: D2
    description: "Server-generated confirmed-only preview showing included/excluded rows with reason labels and details, warnings, summary counts and scrollable knowledge_text, plus confirmation-gated publish via buildPublishBody, stale-version handling and RLS refresh"
    requirement: "KNOW-02"
    verification:
      - kind: unit
        ref: "node --test tests/phase6-publish-ui.test.mjs#publish page invokes the preview action and renders server-generated included, excluded, warnings, counts and knowledge text; ...publish flow requires the confirmation checkbox, uses buildPublishBody, handles stale versions and refreshes RLS data"
        status: pass
    human_judgment: false
  - id: D3
    description: "Manual-assisted paste/MCP instructions with clipboard try/catch copy, validated record_applied form prefilled from agents app id, stagingReady-gated mark_staging_tested form and publication history with truthful apply/staging states"
    requirement: "KNOW-03"
    verification:
      - kind: unit
        ref: "node --test tests/phase6-publish-ui.test.mjs#manual-assisted apply explains no unattended Sarvam authoring API...; ...record applied version form validates input...; ...mark staging tested form is gated by stagingReady...; ...publication history table lists versions...; ...knowledge helpers...; ...write-free...hygiene"
        status: pass
    human_judgment: false
  - id: D4
    description: "Rendered browser walkthrough of /publish plus real manual paste/MCP apply, record applied version and staging-test recording against the hosted project"
    requirement: "KNOW-03"
    verification: []
    human_judgment: true
    rationale: "Local zero-dependency tests prove static UI contract only; rendered preview/publish flow and real manual paste/MCP/staging steps are verified in Plan 06-14's blocking checkpoint"

# Metrics
duration: ~15min
completed: 2026-12-20
---

# Phase 6 Plan 11: Publish Screen Summary

**Admin/manager `/publish` static route with RLS-loaded catalog/agent/history data, out-of-date banner, server-generated confirmed-only preview/exclusions/warnings, confirmation-gated publish, clipboard copy with manual paste/MCP instructions, validated record-applied and staging-tested forms, and truthful publication history — 12 zero-dependency static UI tests passing**

## Performance

- **Duration:** ~15 min
- **Started:** 2026-12-20T22:44:39Z
- **Completed:** 2026-12-20T22:59:46Z
- **Tasks:** 2/2
- **Files created:** 2
- **Tests:** 12 passing, 0 failing (`node --test tests/phase6-publish-ui.test.mjs`); Phase 5 regression suite 106 passing unchanged

## Accomplishments

- Added `src/app/publish/page.jsx` as a `'use client'` static route restricted to admin/manager via `canManage(profile?.role, 'publishKnowledge')`: render shows a plain not-authorised notice, and both `load()` and the mount effect re-check the role before any Supabase/invoke call; other roles make zero data calls.
- RLS loads: `settings` (`catalog_version, published_catalog_version` by id 1 maybeSingle), `agents` (`sarvam_app_id, app_version` latest by app_version desc limit 1), and `knowledge_publications` with 10 allowlisted columns (`id, catalog_version, created_at, apply_method, applied_app_id, applied_agent_version, applied_at, staging_tested_at, staging_tested_note, note`) ordered `created_at desc, id desc` limit 20, guarded by request-sequence ref and initial/loading/error Retry states; all timestamps render via `formatIst` and the page shows "Times shown in IST.".
- Header shows catalog/published versions from `outOfDateState(settings?.catalog_version, settings?.published_catalog_version)` and a `.notice-warn` out-of-date banner when they differ; latest agent app id/version is shown when recorded.
- Preview flow: `Load preview` invokes `invokeDashboardFunction(client, 'knowledge-publish', { action: 'preview' })` once, with loading status and safe mapped error (`role=alert`, forbidden/unauthorized/invalid_request/stale/generic). On success it stores the server result and displays count cards (`summarisePublishResult`: included total/branches/catalog, excluded, warnings), included entries via `formatIncludedEntry` (labels and missing fields), excluded entries via `formatExcludedReason` with label and optional detail, warnings list, server preview summary in a scrollable read-only `<pre>`, and the generated `knowledge_text` in a scrollable read-only `<pre className="mono">`. The block is never generated client-side.
- Publish flow: checkbox text "I have reviewed the preview and understand unconfirmed and unit-less rows are excluded" plus optional publication note; Publish is disabled until preview exists, checkbox is checked and not saving. Submit builds `buildPublishBody(previewResult.catalog_version, publishNote)` and invokes `knowledge-publish` with that body; success displays a `role=status` notice with Publication #id, catalog version and `formatIst(created_at)`, updates knowledge text/preview/included/excluded/warnings from the response, clears confirmation, and reloads settings/history via RLS (`await load()`) so the out-of-date banner clears. `stale_catalog_version` maps to a safe message asking to reload the preview; no direct table writes or Sarvam/network calls exist.
- Manual-assisted apply: explanatory card states "No unattended Sarvam authoring API is called." and that a developer copies the block, applies it via manual paste or a Sarvam MCP session, commits a new agent version and tests it on staging. `Copy block` uses `navigator.clipboard.writeText` inside try/catch with copied/error notices (`role=status`/`role=alert`) and no logging.
- Record applied version form: Sarvam app ID (prefilled from latest `agents.sarvam_app_id` when available, editable), Apply method select `paste`/`mcp`, Agent version positive integer input, optional note; validates required publication, app id, positive integer agent version and method before building `buildRecordAppliedBody({ publicationId, appId, applyMethod, agentVersion, note })` and invoking `knowledge-publish` (action `record_applied`). Success shows a `role=status` message, clears version/note and reloads history; errors map safely including `publication_not_found`, `invalid_request`, `app_id_required`, `forbidden` and generic fallback; no password inputs or logging.
- Mark staging tested form: optional note, submit blocked unless `stagingReady(selectedPublication)` and button disabled until then; builds `buildStagingTestedBody({ publicationId, note })` and invokes `knowledge-publish` (action `mark_staging_tested`); success shows recorded state using `formatIst(tested_at)` (including idempotent already-recorded messaging) and reloads history.
- Publication history table: ID, Catalog version, Created (IST), Apply method (`applyMethodLabel`), Applied app / version (`hasAppliedRecord`, app id and version or "Not recorded"), Staging tested (`isStagingTested` → IST + note, else `stagingReady` → "Not staging tested", else "Not applied"), Note; empty state "No publications yet.", loading/error/Retry states and `.table-wrap` scoping. No fabricated versions or statuses.
- Added `tests/phase6-publish-ui.test.mjs` with 12 zero-dependency `node:test` tests asserting role gate ordering, RLS reads/columns, out-of-date banner/IST, preview action/display, confirmation-gated publish/stale handling, manual copy try/catch, record applied validation/action/errors, stagingReady gate/action/IST, history states, helper usage with exactly four `invokeDashboardFunction` call sites, and hygiene (no direct writes, console, storage, HTML injection, env, secrets, new deps, `next/image`, fetch or Server Actions). JSX parsed successfully with the local Next-bundled Babel parser; no `npm run build` was run.

## Task Commits

Each task was committed atomically with exact paths only (`git commit --only`):

1. **Task 1: Publish page: role gate, RLS loads, out-of-date banner, confirmed-only preview display and confirmation-gated publish** - `dea1f5a` (feat)
2. **Task 2: Publish page: copy/manual paste-MCP instructions, record applied version, mark staging tested and publication history with tests** - `9f85b93` (feat)

**Plan metadata:** `docs(06-11): complete phase 6 publish ui plan` (this SUMMARY)

## Files Created/Modified

- `src/app/publish/page.jsx` — admin/manager-only static `/publish` client page; `canManage(..., 'publishKnowledge')` role gate, RLS reads with sequence guard, out-of-date banner, server-generated confirmed-only preview display, confirmation-gated publish via `buildPublishBody`, clipboard copy with manual paste/MCP instructions, `buildRecordAppliedBody`/`buildStagingTestedBody` forms, and RLS-backed publication history with `formatIst` and Harbour classes.
- `tests/phase6-publish-ui.test.mjs` — 12 zero-dependency static contract tests plus pure knowledge-helper sanity checks covering all plan assertions and hygiene rules.

## Decisions Made

- Role gate uses capability name `publishKnowledge` from `admin-capabilities.mjs` (matches 06-UI-SPEC capability matrix for viewing/publishing `/publish`).
- `agents` latest row is selected with `.order('app_version', { ascending: false, nullsFirst: false }).limit(1)` because the `agents` table has no timestamp columns; app id prefill only replaces an empty input so developer edits are preserved.
- Publication history reads only allowlisted columns and never selects `knowledge_text` or `preview` from history rows; generated text comes only from the preview/publish action responses.
- `selectedPublication` resolves from the tracked `publicationId` against loaded history first, then the newest history row or the publish result; after publish/record/staging actions `load()` refreshes RLS data so history rows and `stagingReady` update truthfully.
- Realtime subscription is intentionally omitted because 06-UI-SPEC states it is not required for Phase 6 editor data and reload through RLS after writes is the contract; Phase 5 `LIVE_TABLES` does not include settings/agents/knowledge_publications.
- Publish response `changed === true` shows "Knowledge published and recorded."; `changed === false` clearly states the latest publication already matches and no new record was created.

## Deviations from Plan

None - plan executed exactly as written. Only the two files listed in the plan were created; no existing files, CSS, layout, handlers, migration, tests or tracking docs were modified. Minor implementation choices within plan latitude are captured in Decisions Made.

## Issues Encountered

- Parallel executors (`06-09`, `06-10`, `06-12`, `06-13`) were committing to the shared repository during execution; every commit used exact-path staging plus `git commit --only` so only `src/app/publish/page.jsx`, `tests/phase6-publish-ui.test.mjs` and this SUMMARY were touched. Other commits appear between `dea1f5a` and `9f85b93` in shared history by design.
- No contract mismatches were found between the page and Plan 06-07's handler responses / migration 014 RPC payloads: preview consumes `catalog_version, knowledge_text, preview, included, excluded, warnings`; publish returns `changed, publication` plus block fields; record_applied expects `publication_id, app_id, agent_version, apply_method, note`; mark_staging_tested expects `publication_id, note` and returns `staging_tested_at`.
- Browser rendering and real manual paste/MCP/staging recording are intentionally not exercised here (no build/network/hosted actions per execution constraints); they are verified in Plan 06-14's blocking checkpoint.

## User Setup Required

None for local tests. Plan 06-14's checkpoint must deploy/verify `knowledge-publish` on the hosted project (already documented in Plan 06-07's summary) and perform the browser/manual paste/MCP/staging walkthrough; no new Edge secrets or dependencies are required by this UI.

## Next Phase Readiness

- `/publish` is ready for Plan 06-12's Agent screen link/navigation (Plan 06-12 owns layout nav) and Plan 06-14's browser walkthrough.
- Test count: `node --test tests/phase6-publish-ui.test.mjs` → 12 tests, 12 pass, 0 fail; Phase 5 suite (`phase5-scaffold`, `phase5-today`, `phase5-calls-ui`, `phase5-contacts-ui`, `phase5-tickets-ui`) → 106 tests, 106 pass, 0 fail.
- No blockers beyond the planned 06-14 hosted/browser verification.

---

*Phase: 06-editors-knowledge-publish-guarded-release*
*Completed: 2026-12-20*

## Self-Check: PASSED

- Files verified: `src/app/publish/page.jsx`, `tests/phase6-publish-ui.test.mjs` exist.
- Commits verified in history: `dea1f5a` and `9f85b93` are ancestors of HEAD.
- Tests verified: `node --test tests/phase6-publish-ui.test.mjs` → 12 tests, 12 pass, 0 fail; Phase 5 regression tests → 106 pass, 0 fail.

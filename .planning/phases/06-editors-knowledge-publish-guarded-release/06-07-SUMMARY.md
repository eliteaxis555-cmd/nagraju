---
phase: 06-editors-knowledge-publish-guarded-release
plan: 07
subsystem: api
tags: [typescript, supabase, edge-functions, knowledge-publish, zero-dependency-tests]
status: complete

# Dependency graph
requires:
  - phase: 05-dashboard-reads-today-calls-contacts-tickets
    provides: dashboard-auth.ts authenticateDashboardRequest/readJsonBody/methodNotAllowed/jsonResponse/preflightResponse and Phase 5 handler/entry/test style
  - phase: 02-knowledge-block
    provides: buildKnowledgeBlock confirmed-only generator (unmodified)
  - phase: 06-editors-knowledge-publish-guarded-release
    provides: Plan 06-01 migration 014 publish_knowledge_block/record_knowledge_applied/mark_knowledge_staging_tested contracts; Plan 06-02 editor-rules.ts validateKnowledgePublishRequest/isOutOfDate/mapAdminStoreFailure and admin-store-supabase.ts dataset/RPC/read helpers
provides:
  - supabase/functions/_shared/knowledge-publish-handler.ts — role-checked knowledge preview/publish/record_applied/mark_staging_tested HTTP handler using the confirmed-only generator
  - supabase/functions/knowledge-publish/index.ts — thin pinned Deno Edge entry wiring Supabase auth/store adapters to the handler
  - tests/phase6-knowledge.test.mjs — 21 zero-dependency tests covering preflight/CORS, roles, validation, generator inclusion/exclusion, real adapter binding, stale-version protection, manual apply/staging recording, error sanitization, static handler purity and static entry hygiene
affects: [06-11, 06-12, 06-14]

# Actuals (#2632) — same estimateTokens scale (chars/4 over realized files)
actuals:
  tokens: 21282
  tasks: 2
  commits: 3

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Pure erasable TypeScript handler with injected auth/store ports, Web globals only, no env/network/logging/table access"
    - "OPTIONS 204 CORS preflight before 405/auth/body/store; admin/manager role gate before body read"
    - "Handler consumes pinned {ok:true,dataset} from getKnowledgeDataset and delegates solely to buildKnowledgeBlock with transfer null"
    - "Store write success allowlists plain object ok===true data; failures map through mapAdminStoreFailure; throws become fixed 500 internal_error"
    - "Thin pinned Deno entry reads only SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY with constant CORS-aware server_misconfigured guard"

key-files:
  created:
    - supabase/functions/_shared/knowledge-publish-handler.ts
    - supabase/functions/knowledge-publish/index.ts
    - tests/phase6-knowledge.test.mjs
  modified: []

key-decisions:
  - "Validation failures return fixed 400 {ok:false,error:'invalid_request'} matching the Phase 5 contacts pipeline; unknown action/keys/fields and client actor/role fields are rejected before any store call"
  - "Preview response catalog_version is the generator's normalised result.catalog_version; published_catalog_version comes from settings and out_of_date uses isOutOfDate(settings.catalog_version, settings.published_catalog_version)"
  - "record_applied resolves an omitted/blank app_id once from getAgentAppId(), trims it and returns 400 app_id_required when absent; a supplied app_id skips the read"
  - "mark_staging_tested and record_applied return the RPC data object unchanged after verifying it is a plain object with ok === true"
  - "The handler never calls Sarvam/MCP/network; apply_method and agent_version are developer-reported request fields only"

patterns-established:
  - "Phase 6 write handlers: OPTIONS preflight 204 -> 405 -> admin/manager auth -> 64 KiB JSON body -> strict validator -> one verified-actor store call -> allowlisted ok:true data or mapped safe error"
  - "Knowledge publish keeps buildKnowledgeBlock as the only confirmed-only gate; transfer is always null in Phase 6 so TRANSFER_OFF warning is emitted"

requirements-completed: [KNOW-02, KNOW-03, UI-07]

coverage:
  - id: D1
    description: "Role-checked knowledge-publish handler: preflight CORS, confirmed-only preview, stale-protected versioned publish, manual apply record, staging mark, safe error mapping"
    requirement: "KNOW-02"
    verification:
      - kind: unit
        ref: "node --test tests/phase6-knowledge.test.mjs (1-18 pass; 18 tests, includes createSupabaseAdminStore binding test)"
        status: pass
    human_judgment: false
  - id: D2
    description: "Thin pinned Deno knowledge-publish entry with env allowlist, constant misconfigured guard, CORS preflight and static hygiene"
    requirement: "KNOW-03"
    verification:
      - kind: unit
        ref: "node --test tests/phase6-knowledge.test.mjs (19-21 pass; 21/21 total pass)"
        status: pass
    human_judgment: false
  - id: D3
    description: "Hosted deploy of knowledge-publish with --no-verify-jwt and end-to-end hosted publish/apply/staging flow"
    requirement: "KNOW-03"
    verification: []
    human_judgment: true
    rationale: "Local zero-dependency tests prove handler/entry behavior with synthetic fake clients only; Deno runtime deployment and hosted RPC flow are verified on the hosted test project in Plan 06-14's checkpoint"

# Metrics
duration: ~30min
completed: 2026-12-20
---

# Phase 6 Plan 07: Knowledge Publish Backend Summary

**Confirmed-only knowledge-publish Edge Function with role-checked preview/publish/manual-apply/staging actions, stale catalog-version protection, thin pinned Deno entry and 21 zero-dependency tests including real admin-store binding**

## Performance

- **Duration:** ~30 min
- **Started:** 2026-12-20
- **Completed:** 2026-12-20
- **Tasks:** 2/2
- **Files created:** 3
- **Tests:** 21 passing, 0 failing (`node --test tests/phase6-knowledge.test.mjs`)

## Accomplishments

- Added `knowledge-publish-handler.ts`: OPTIONS returns 204 CORS preflight via `preflightResponse(['POST'])` before 405/auth/body/store; non-POST returns 405 Allow POST; admin/manager only via `authenticateDashboardRequest` (agent/viewer 403 with zero store calls); 64 KiB `readJsonBody`; strict `validateKnowledgePublishRequest` dispatch for `preview`, `publish`, `record_applied` and `mark_staging_tested`.
- Preview loads `{ok:true, dataset:{branches,catalog_items,business_hours,holidays,settings}}` from `getKnowledgeDataset()` (never `data`), normalises missing fields, builds the generator dataset with `transfer:null`, and returns `buildKnowledgeBlock` output (included/excluded/warnings/knowledge_text/preview) with `out_of_date` via `isOutOfDate` and zero store writes.
- Publish rejects stale `catalog_version` with 409 `stale_catalog_version` before any write; successful publish calls `publishKnowledgeBlock` once with the verified actor profile id and exact generated block/text/preview/included/excluded/warnings/note payload and returns changed/publication plus the generated block fields.
- Record-applied resolves optional `app_id` via `getAgentAppId()` once, returns 400 `app_id_required` when absent, records only `paste|mcp` manual apply input and returns RPC data allowed only when plain object `ok===true`; mark-staging-tested returns the pinned `{ok:true, changed, publication_id, staging_tested_at}` RPC data unchanged for changed true and idempotent changed false.
- Error paths map through `mapAdminStoreFailure` with fixed safe bodies, invalid store results/writes become 500 `invalid_response`, and thrown errors become fixed 500 `internal_error` without echoing tokens, phones, notes, knowledge text or raw database errors.
- Added thin `knowledge-publish/index.ts` entry pinned to `npm:@supabase/supabase-js@2.120.1`, reading only `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`, with constant non-interpolated CORS-aware `server_misconfigured` guard and wiring `createSupabaseDashboardAuth(client)` + `createSupabaseAdminStore(client)` into `createKnowledgePublishHandler`.
- Added 21 zero-dependency tests: static handler purity, OPTIONS/405/401/403/role matrix, malformed/oversize/validation cases, full confirmed-only fixture inclusion/exclusion via real generator, dataset normalisation and `{data}` non-use, `isOutOfDate` matrix, real `createSupabaseAdminStore(fakeClient)` preview binding test, stale/success/idempotent publish, record-applied app-id resolution and failures, staging changed/false shapes, store error/throw/invalid-response sanitization, and static entry assertions.

## Task Commits

Each task was committed atomically with exact paths only (`git commit --only`):

1. **Task 1: Knowledge-publish handler: confirmed-only preview, versioned publish, manual apply record and staging mark with tests** - `176e45b` (feat)
2. **Task 2: Thin Deno entry for knowledge-publish with static assertions** - `b97e537` (feat)

**Plan metadata:** `docs(06-07): complete phase 6 knowledge publish backend plan` (this SUMMARY)

## Files Created/Modified

- `supabase/functions/_shared/knowledge-publish-handler.ts` — pure erasable TypeScript handler exporting `KnowledgePublishStore` and `createKnowledgePublishHandler({auth,store})`; pipeline OPTIONS/405/auth/body/validation/action dispatch; uses `buildKnowledgeBlock`, `isOutOfDate`, `mapAdminStoreFailure`, `validateKnowledgePublishRequest`; no Node/Deno/env/fetch/console/network/table access; actor always verified profile id.
- `supabase/functions/knowledge-publish/index.ts` — thin Deno entry pinned to supabase-js 2.120.1; env names `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` only; constant misconfigured guard with CORS+OPTIONS 204; `Deno.serve` delegating to the tested handler; comments document route, KNOW-02/KNOW-03/UI-07, `--no-verify-jwt` Bearer verification and manual-assisted paste/MCP path with no unattended authoring API.
- `tests/phase6-knowledge.test.mjs` — 21 zero-dependency `node:test` tests using synthetic fake auth/store/fake chainable client and Request/Response only; includes real `createSupabaseAdminStore` binding test and static handler/entry checks.

## Decisions Made

- Validation failure returns fixed 400 `{ok:false,error:'invalid_request'}` consistent with the Phase 5 contacts pipeline; validator itself reports `invalid_payload` but handler uses the Phase 5 body-error shape. No raw request content is echoed.
- Preview `catalog_version` uses the generator's normalised `result.catalog_version`; `published_catalog_version` is read from settings (or `null` when absent); `out_of_date` is computed only through `isOutOfDate(settings.catalog_version, settings.published_catalog_version)`.
- `record_applied` trims and resolves optional `app_id` from `getAgentAppId()` only when absent/blank; returns 400 `app_id_required` with zero write when neither supplies a non-empty string.
- `record_applied` and `mark_staging_tested` return the store/RPC data object unchanged after requiring a plain object with `ok===true`; publish merges the generated block fields into its response and converts `changed` strictly via `=== true`.
- The entry documents and calls no Sarvam authoring endpoint; manual paste/MCP apply is developer-reported through `record_applied` body fields only.

## Deviations from Plan

None - plan executed exactly as written. (Minor implementation choices within plan latitude: fixed `invalid_request` error code for validation failure and trimmed app_id resolution are noted in Decisions Made; no existing files modified, no dependencies added.)

## Issues Encountered

- Initial test fixture assertion expected `Confirmed only: yes` in the spoken knowledge text; that line belongs only to `preview`, so the test was corrected to assert it on the preview output (and the spoken text's confirmed-only sentence instead). Verification passes 21/21.
- Parallel executors were committing to the shared repository; all task commits used exact-path staging and `git commit --only` so only the three owned files and SUMMARY were touched.

## User Setup Required

None for local tests. Hosted deployment is deferred to Plan 06-14's checkpoint: deploy Edge Function `knowledge-publish` with `--no-verify-jwt` and ensure only the existing `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` secrets are used (no Sarvam key is read by this function).

## Next Phase Readiness

- Plan 06-11 `/publish` UI can invoke `knowledge-publish` with the four actions via `invokeDashboardFunction`: preview returns `{ok:true,catalog_version,published_catalog_version,out_of_date,confirmed_only:true,knowledge_text,preview,included,excluded,warnings}`; publish returns `{ok:true,changed,publication,knowledge_text,preview,included,excluded,warnings}` and maps stale catalog version to 409 `stale_catalog_version`; record_applied returns RPC `{ok:true,changed,publication_id,agent_id,app_version}`; mark_staging_tested returns `{ok:true,changed,publication_id,staging_tested_at}`.
- Plan 06-14 runbook should deploy `knowledge-publish` with `--no-verify-jwt`; no contract mismatches were found between `admin-store-supabase.ts`, migration 014 RPC parameter names and the handler's `{ok:true,dataset}` read shape.
- No blockers in this plan; hosted Deno/RPC flow remains the only unvalidated runtime step (Plan 06-14 checkpoint).

---

*Phase: 06-editors-knowledge-publish-guarded-release*
*Completed: 2026-12-20*

## Self-Check: PASSED

- Files verified: `supabase/functions/_shared/knowledge-publish-handler.ts`, `supabase/functions/knowledge-publish/index.ts`, `tests/phase6-knowledge.test.mjs` all exist.
- Commits verified in history: `176e45b` and `b97e537` are ancestors of HEAD.
- Tests verified: `node --test tests/phase6-knowledge.test.mjs` → 21 tests, 21 pass, 0 fail.

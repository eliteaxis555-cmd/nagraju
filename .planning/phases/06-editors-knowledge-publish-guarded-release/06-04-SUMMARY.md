---
phase: 06-editors-knowledge-publish-guarded-release
plan: 04
subsystem: api
tags: [supabase-edge-functions, catalog-editor, bulk-import, dashboard-auth, cors-preflight, zero-dep-tests, deno-entries]
status: complete

requires:
  - phase: 06-editors-knowledge-publish-guarded-release
    provides: "06-01 migration 014 save_catalog_item/import_catalog_items RPCs and 06-02 shared editor-rules validators/store error mapping plus admin-store-supabase adapter"
  - phase: 05-dashboard-reads-today-calls-contacts-tickets
    provides: "dashboard-auth.ts CORS preflight/json/auth/body helpers and Phase 5 thin Deno entry pattern"
provides:
  - "supabase/functions/_shared/catalog-handlers.ts: pure role-checked createCatalogUpdateHandler/createCatalogImportHandler factories with CatalogStore port"
  - "supabase/functions/catalog-update/index.ts and supabase/functions/catalog-import/index.ts: thin pinned Deno entries wired to shared auth/admin-store adapters"
  - "tests/phase6-catalog.test.mjs: zero-dependency handler role/validation/actor/error-mapping tests plus static entry and handler purity assertions"
affects: [06-09, 06-14]

actuals:
  tokens: 15408
  tasks: 2
  commits: 2

tech-stack:
  added: []
  patterns:
    - "Pure handler factories with injected DashboardAuthAdapter + CatalogStore; OPTIONS 204 CORS preflight before 405/auth/body/store"
    - "Strict body key allowlists ({item_id,item} / {rows}) delegating validation to editor-rules.ts and safe failures to mapAdminStoreFailure"
    - "Verified profile.id actor binding; store result returned only when plain object data.ok === true"
    - "Thin Deno entries with constant non-interpolated server_misconfigured guard that handles OPTIONS 204 and sets CORS headers"

key-files:
  created:
    - supabase/functions/_shared/catalog-handlers.ts
    - supabase/functions/catalog-update/index.ts
    - supabase/functions/catalog-import/index.ts
    - tests/phase6-catalog.test.mjs
  modified: []

key-decisions:
  - "catalog-update accepts only {item_id, item}; item_id null selects create validation (category+brand required via validateCatalogItemInput isCreate), a UUID selects partial-update validation; invalid save payloads return fixed 400 invalid_request"
  - "catalog-import accepts only {rows}; validateCatalogImportRows supplies 1..500 row limits, per-row errors and needs_confirmation/active/price_approx/recommended/on_request defaults; invalid imports return 400 {ok:false,error:'invalid_import',errors} with zero store calls"
  - "Unknown/malformed catalog-import body keys return fixed invalid_import errors [{row:0,error:'invalid_payload'}] without echoing request content"
  - "Both handlers authenticate admin/manager before body read/store; agent/viewer 403 and no client-supplied actor/role fields are accepted"
  - "Store failure codes map only through mapAdminStoreFailure (forbidden_actor->403, item_not_found->404, invalid_payload/invalid_import->400, stale_catalog_version->409, unknown->500 internal_error)"

patterns-established:
  - "Phase 6 catalog Edge contract: POST /functions/v1/catalog-update {item_id, item} and /catalog-import {rows} via invokeDashboardFunction with Bearer token + apikey"
  - "Success responses forward the RPC plain object only when ok === true; invalid shapes become 500 invalid_response and thrown errors become 500 internal_error"

requirements-completed: [UI-07, KNOW-01]

coverage:
  - id: D1
    description: "catalog-handlers.ts exports CatalogStore and role-checked createCatalogUpdateHandler/createCatalogImportHandler factories enforcing OPTIONS CORS preflight, 405/401/403 order, 64 KiB body cap, strict validation via editor-rules, verified actor binding, safe error mapping and allowlisted responses"
    requirement: UI-07
    verification:
      - kind: unit
        ref: "node --test tests/phase6-catalog.test.mjs#1-16"
        status: pass
    human_judgment: false
  - id: D2
    description: "Thin pinned catalog-update and catalog-import Deno entries read only SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY, serve a constant CORS+OPTIONS-aware server_misconfigured guard, and delegate all requests to their handler factories via shared auth/admin-store adapters"
    requirement: KNOW-01
    verification:
      - kind: unit
        ref: "node --test tests/phase6-catalog.test.mjs#17-22"
        status: pass
    human_judgment: false
  - id: D3
    description: "Hosted Edge deployment of catalog-update and catalog-import with --no-verify-jwt against the hosted Supabase project"
    verification: []
    human_judgment: true
    rationale: "Deferred to Plan 06-14's blocking hosted checkpoint; no hosted or network actions were run in this plan."

duration: 15 min
completed: 2026-12-20
---

# Phase 6 Plan 04: Catalog backend — handlers and thin Deno entries Summary

**Role-checked catalog save and atomic bulk-import handler factories plus thin pinned catalog-update/catalog-import Deno entries, proven by 22 zero-dependency tests covering CORS preflight, roles, validation, actor binding, error mapping and entry hygiene.**

## Performance

- **Duration:** ~15 min (commits 22:17 +05:30)
- **Started:** 2026-12-20 (session execution)
- **Completed:** 2026-12-20T16:47:31Z
- **Tasks:** 2 completed
- **Files created:** 4

## Accomplishments

- `supabase/functions/_shared/catalog-handlers.ts`: pure erasable TypeScript, no environment/network/logging/table access; exports `CatalogStore`, `createCatalogUpdateHandler` and `createCatalogImportHandler`. Both pipelines run `OPTIONS -> preflightResponse(['POST'])` (204 CORS with zero auth/store calls) before the non-POST 405, authenticate `['admin','manager']`, read JSON with the 64 KiB cap, enforce exact top-level keys, validate via `validateCatalogItemInput`/`validateCatalogImportRows`, make exactly one store call with `profile.id`, map failures via `mapAdminStoreFailure`, return store data only when a plain object with `ok === true`, and turn throws into fixed 500 `internal_error`.
- `supabase/functions/catalog-update/index.ts` and `supabase/functions/catalog-import/index.ts`: thin Deno entries pinned to `npm:@supabase/supabase-js@2.120.1`, reading only `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`, with the constant non-interpolated `server_misconfigured` guard handling `OPTIONS` 204 and CORS headers, wiring `createSupabaseDashboardAuth` and `createSupabaseAdminStore` into the matching handler factory via `Deno.serve`.
- `tests/phase6-catalog.test.mjs`: 22 passing tests; covers OPTIONS preflight headers and zero auth/store calls, 405/401/403 role matrix (admin/manager allowed, agent/viewer 403, inactive/unknown roles denied), body shape/size/JSON limits, save/import validation boundaries and normalisation with non-mutation, defaults and 500-row import cap, per-row error payloads, store error status mapping (403/404/400/409/500), invalid store result shapes, thrown store errors, no token/PII/raw error leaks, plus static handler purity and entry pinned/env/guard/wiring/hygiene assertions.

## Task Commits

1. **Task 1: Catalog handler module with tests** - `5496280` (feat)
2. **Task 2: Thin Deno entries with static tests** - `b7b5c8e` (feat)

**Plan metadata:** `docs(06-04): complete phase 6 catalog backend plan` (this commit)

## Files Created/Modified

- `supabase/functions/_shared/catalog-handlers.ts` - Catalog save/import handler factories, validation wiring, error mapping and response allowlisting
- `supabase/functions/catalog-update/index.ts` - Thin Deno entry for POST /functions/v1/catalog-update
- `supabase/functions/catalog-import/index.ts` - Thin Deno entry for POST /functions/v1/catalog-import
- `tests/phase6-catalog.test.mjs` - Zero-dependency handler behavior tests and static entry/handler assertions

## Decisions Made

- Save requests use exact body `{item_id, item}` where `item_id: null` means create (category + brand required) and a UUID means partial update; invalid save payloads return fixed 400 `invalid_request`.
- Import requests use exact body `{rows}` validated by `validateCatalogImportRows` (1..500 rows, per-row errors, defaults `needs_confirmation:true`, `active:true`, `price_approx:false`, `recommended:false`, `on_request:false`); failures return 400 `{ok:false,error:'invalid_import',errors}` with zero store calls.
- Unknown top-level import body keys return `invalid_import` with fixed `[{row:0,error:'invalid_payload'}]` errors without echoing request content.
- Actor is always the verified `profile.id`; store error mapping and validation are never duplicated outside `editor-rules.ts`.
- Misconfigured entry guard returns constant `server_misconfigured` with CORS headers on 500 and a 204 CORS response for `OPTIONS`, matching the Phase 5 pattern.

## Deviations from Plan

None - plan executed exactly as written.

## Hosted Deploy Notes for Orchestrator

- Deploy `supabase/functions/catalog-update` and `supabase/functions/catalog-import` only in Plan 06-14's blocking checkpoint using `--no-verify-jwt` (handler-side Bearer verification via Supabase Auth getUser + active profile/role check runs before any store call).
- Required Edge secret names only: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`.
- Contract alignment verified against committed migration 014 and 06-02 adapter: `saveCatalogItem(actor, itemId, item)` -> `save_catalog_item(p_actor, p_item_id, p_item)` and `importCatalogItems(actor, rows)` -> `import_catalog_items(p_actor, p_items)`; success passes the RPC JSON object (plain object with `ok === true`). No contract mismatches found.

## Issues Encountered

None.

## Self-Check: PASSED

- Files exist: `supabase/functions/_shared/catalog-handlers.ts`, `supabase/functions/catalog-update/index.ts`, `supabase/functions/catalog-import/index.ts`, `tests/phase6-catalog.test.mjs`.
- Commits present on HEAD: `5496280` (task 1), `b7b5c8e` (task 2).
- Verification: `node --test tests/phase6-catalog.test.mjs` -> 22 tests, 22 pass, 0 fail.

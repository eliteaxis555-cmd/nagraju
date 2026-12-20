---
phase: 06-editors-knowledge-publish-guarded-release
plan: 02
subsystem: api
tags: [typescript, supabase, validation, edge-functions, zero-dependency-tests]

# Dependency graph
requires:
  - phase: 05-dashboard-reads-today-calls-contacts-tickets
    provides: dashboard-auth.ts jsonResponse and Phase 5 adapter/test style conventions
  - phase: 06-editors-knowledge-publish-guarded-release
    provides: Plan 06-01 migration 014 RPC names/signatures, settings bounds, error codes and read tables (contract source; consumed, not modified)
provides:
  - supabase/functions/_shared/editor-rules.ts — Phase 6 constants, helpers, strict server validators, mapAdminStoreFailure and fail-safe isOutOfDate
  - supabase/functions/_shared/admin-store-supabase.ts — createSupabaseAdminStore(client) with 13 RPC wrappers and 6 allowlisted read helpers
  - tests/phase6-editor-rules.test.mjs — 15 zero-dependency validator/error-mapping/purity tests
  - tests/phase6-admin-store.test.mjs — 10 zero-dependency fake-client RPC/read/purity tests
affects: [06-04, 06-05, 06-06, 06-07, 06-08, 06-09, 06-10, 06-11, 06-12, 06-13]

# Actuals (#2632) — same estimateTokens scale (chars/4 over realized files)
actuals:
  tokens: 35216
  tasks: 2
  commits: 3

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Pure erasable TypeScript shared modules with zero Node/Deno/env/fetch/console imports and injected Supabase client"
    - "Strict allowlist validators returning {ok:true,value} or fixed error objects without mutating frozen inputs"
    - "Single runRpc helper mapping known error codes only, non-object responses to invalid_rpc_response and throws to store_error"
    - "Read helpers use allowlisted column selects with pinned result keys and never throw"

key-files:
  created:
    - supabase/functions/_shared/editor-rules.ts
    - supabase/functions/_shared/admin-store-supabase.ts
    - tests/phase6-editor-rules.test.mjs
    - tests/phase6-admin-store.test.mjs
  modified: []

key-decisions:
  - "validateCatalogImportRows returns both value and rows (same normalised array) so Plan 06-04's result.rows reference and Plan 06-02's {ok:true,value} contract both hold"
  - "mapAdminStoreFailure('forbidden_actor') returns 403 {ok:false,error:'forbidden'} mirroring Phase 5 mapStoreFailure; all other known codes echo the mapped code and unknown values become 500 internal_error"
  - "Settings scoring band ordering is checked over partial bands merged with DEFAULT_SCORING defaults (hot_min 70, warm_min 40, cold_min 1, closed 0)"
  - "Branch update rejects any code key (code immutable, validator has no existing row to compare); create requires slug 1..40 ([a-z0-9][a-z0-9_-]*) and name"
  - "Import rows add needs_confirmation=true, active=true, price_approx=false, recommended=false, on_request=false defaults when omitted; other validators keep only provided keys"
  - "Empty arrays for languages/sells/pack_sizes/sla_hours/callback_days normalise to null; hours/holidays empty arrays stay [] to preserve clear-all semantics"
  - "publish/record_applied/mark_staging_tested validated values always include note:null and record_applied includes app_id:null when omitted"

patterns-established:
  - "Every Phase 6 handler passes validated values and verified profile.id to createSupabaseAdminStore methods; store never receives client-supplied actor/role"

requirements-completed: [KNOW-01, KNOW-03, KNOW-04, OPS-01, OPS-02]

coverage:
  - id: D1
    description: "Pure editor-rules.ts constants, helpers, strict validators, safe error mapping and fail-safe isOutOfDate"
    requirement: "KNOW-01"
    verification:
      - kind: unit
        ref: "node --test tests/phase6-editor-rules.test.mjs (15/15 pass)"
        status: pass
    human_judgment: false
  - id: D2
    description: "Injected-client admin store adapter mapping all 13 Phase 6 RPCs and 6 allowlisted read helpers"
    requirement: "OPS-01"
    verification:
      - kind: unit
        ref: "node --test tests/phase6-admin-store.test.mjs (10/10 pass)"
        status: pass
    human_judgment: false
  - id: D3
    description: "SQL remains authoritative for stored data; hosted apply/verification deferred to Plan 06-14 checkpoint"
    requirement: "KNOW-03"
    verification: []
    human_judgment: true
    rationale: "Validators and adapters are proven with synthetic fake clients only; migration 014 application and live RPC behaviour are verified on the hosted test project in Plan 06-14"

# Metrics
duration: ~35min
completed: 2026-12-20
status: complete
---

# Phase 6 Plan 02: Shared server contracts — editor-rules + admin-store-supabase Summary

**Pure `editor-rules.ts` strict validators/error mapping and `admin-store-supabase.ts` RPC/allowlisted-read adapter, proven by 25 zero-dependency Node tests with frozen inputs and fake clients**

## Performance

- **Duration:** ~35 min
- **Started:** 2026-12-20T15:12:00Z (approx)
- **Completed:** 2026-12-20T15:55:00Z (approx)
- **Tasks:** 2/2
- **Files created:** 4
- **Tests:** 25 passing (15 editor-rules + 10 admin-store), 0 failing

## Task Commits

Each task was committed atomically with exact paths only (`git commit --only`):

1. **Task 1: Pure Phase 6 editor-rules module — constants, validators, error mapping + tests** - `985e481` (feat)
2. **Task 2: Supabase admin store adapter — 13 RPC wrappers + allowlisted read helpers + tests** - `7f153fa` (feat)

**Plan metadata:** `docs(06-02): complete phase 6 editor rules admin store plan` (this SUMMARY)

## Files Created/Modified

- `supabase/functions/_shared/editor-rules.ts` — exports `CATALOG_CATEGORIES`, `SETTINGS_ALLOWED_KEYS` (22 keys), `SCORING_WEIGHT_KEYS`, `SCORING_BAND_KEYS`, `SLA_PRIORITY_KEYS`, `START_HOOK_MODES`, `TICKET_TOOL_MODES`, `APPLY_METHODS`, `RELEASE_ACTIONS`, `RELEASE_STRATEGIES`, `DEPLOYMENT_STEP_ACTIONS`, `USER_ROLES`, `isPlainObject`, `isUuid`, `isValidEmail`, `isValidTime`, `normaliseStringArray`, `validateCatalogItemInput`, `validateCatalogImportRows`, `validateBranchInput`, `validateBusinessHoursInput`, `validateHolidaysInput`, `validateStaffInput`, `validateSettingsPatch`, `validateAgentModesInput`, `validateKnowledgePublishRequest`, `validateReleaseInput`, `validateUserProfilePatch`, `mapAdminStoreFailure`, `isOutOfDate`; imports only `jsonResponse` from `./dashboard-auth.ts`
- `supabase/functions/_shared/admin-store-supabase.ts` — exports `createSupabaseAdminStore(client)` with `saveCatalogItem`, `importCatalogItems`, `saveBranch`, `saveBusinessHours`, `saveHolidays`, `saveStaffMember`, `updateSettings`, `updateAgentModes`, `publishKnowledgeBlock`, `recordKnowledgeApplied`, `markKnowledgeStagingTested`, `applyDeploymentStep`, `saveUserProfile`, plus reads `getKnowledgeDataset`, `getReleaseSettings`, `getCurrentCallCount`, `getAgentVersion`, `hasStagingTest`, `getAgentAppId`
- `tests/phase6-editor-rules.test.mjs` — 15 `node:test` blocks covering constants/parity with `DEFAULT_SCORING`, helpers, every validator boundary + non-mutation (deep freeze), `isOutOfDate` matrix, `mapAdminStoreFailure` status/body map, and static purity
- `tests/phase6-admin-store.test.mjs` — 10 `node:test` blocks with hand-written fake RPC + chainable read clients covering exact RPC names/params, response allowlisting, all known error codes, thrown errors, query columns/filters (including 15-minute call-count `.or` window), pinned result shapes and static purity

## Decisions Made

- Validators reject unknown keys (including `__proto__`/`constructor`/`prototype`), strict types, trim strings and never mutate inputs; errors are fixed `'invalid_payload'` (or `'invalid_import'` with `{row,error}` entries, 1-based rows) with no PII.
- `validateCatalogImportRows` adds the five import defaults when omitted and returns the same array under both `value` and `rows`.
- `validateSettingsPatch` rejects `{}` and disallowed keys (`transfer_enabled`, `start_hook_mode`, `ticket_tool_mode`, `catalog_version`, deployment fields); enabling `callback_auto_enabled` requires all six gating fields in the same patch; scoring bands may be partial but are ordered against DEFAULT_SCORING defaults.
- `validateKnowledgePublishRequest` values: preview `{action:'preview'}`; publish `{action, catalog_version, note}`; record_applied `{action, publication_id, app_id, agent_version, apply_method, note}`; mark_staging_tested `{action, publication_id, note}` (omitted optional strings become null).
- `validateReleaseInput` returns `{action, target_app_version, strategy, confirm}` with `strategy` defaulting to `pause_resume`; `confirm` must be boolean (handler enforces true → `confirmation_required`).
- `mapAdminStoreFailure`: exact allowlisted code matching only; 403 `forbidden_actor` → body `error:'forbidden'`; 404 item/branch/staff/publication/user; 400 invalid_*/confirmation_required; 409 stale/last-admin/self-change/target/staging/deployment/active-patch/already-on; 502 provider_error; everything else 500 `internal_error` with no raw text.
- `admin-store-supabase.ts` maps RPC errors by exact/prefix/contains against 14 known codes else `rpc_error`; non-plain-object data → `invalid_rpc_response`; non-`ok:true` plain data → mapped `data.error` or `rpc_error`; throws → `store_error`. All read helpers return `{ok:false,error:'store_error'}` on any query error/throw and never throw.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Contract compatibility] `validateCatalogImportRows` returns both `value` and `rows`**
- **Found during:** Task 1 (reading downstream Plan 06-04 action)
- **Issue:** Plan 06-02 specifies `{ok:true, value}` for validators while Plan 06-04's action reads `result.rows` after `validateCatalogImportRows(rows)`.
- **Fix:** Success result returns the same normalised array under both `value` and `rows`; failure returns `{ok:false, error:'invalid_import', errors}`.
- **Files modified:** `supabase/functions/_shared/editor-rules.ts`, `tests/phase6-editor-rules.test.mjs`
- **Verification:** Test 4 asserts `result.value === result.rows` and the full normalised shape.
- **Committed in:** `985e481` (Task 1 commit)

**2. [Rule 1 - Consistency] `forbidden_actor` maps to body `{ok:false,error:'forbidden'}`**
- **Found during:** Task 1 (aligning with `dashboard-auth.ts` `mapStoreFailure`/`mapRpcErrorToResponse`)
- **Issue:** Plan lists status mappings but not whether the 403 body echoes `forbidden_actor` or the Phase 5 safe word `forbidden`.
- **Fix:** Matched existing Phase 5 behavior (`forbidden_actor` → 403 `{ok:false,error:'forbidden'}`); all other codes echo the known code.
- **Files modified:** `supabase/functions/_shared/editor-rules.ts`, `tests/phase6-editor-rules.test.mjs`
- **Verification:** Test 14 covers all 20 mapped codes and unknown inputs.
- **Committed in:** `985e481` (Task 1 commit)

**3. [Rule 3 - Observed contract check] Verified 014 publish/record/staging signatures while migration was being written in parallel**
- **Found during:** Task 2 verification
- **Issue:** Migration 014 appeared during execution (Plan 06-01 in parallel); needed to confirm RPC parameter names matched the adapter.
- **Fix:** Confirmed `save_catalog_item`, `import_catalog_items`, `publish_knowledge_block`, `record_knowledge_applied`, `mark_knowledge_staging_tested` signatures in the file match Plan 06-01/06-02; remaining RPCs follow the same Plan 06-01 signatures. No edits to 014.
- **Verification:** Grep of `create or replace function` signatures; no Phase 1-5 or 06-01 files modified.
- **Committed in:** n/a (read-only check)

---

**Total deviations:** 2 auto-fixed (1 missing critical compatibility, 1 consistency)
**Impact on plan:** Both are contract-compatibility fixes that keep downstream Plans 06-04..06-08 aligned; no scope creep, no existing files modified.

## Issues Encountered

- `git commit --only` requires new files be staged first; staged exact two paths per task (`git add -- <paths>` then `git commit --only <paths>`), so interleaved work from parallel plans (e.g. `8a3028e` Plan 06-03) never entered these commits.
- Node prints a `MODULE_TYPELESS_PACKAGE_JSON` warning when importing `.ts`; existing Phase tests have the same warning and it does not affect exit code/tests.

## User Setup Required

None - no external service configuration required for this plan (migration deploy/verification is Plan 06-14's checkpoint).

## Next Phase Readiness

Downstream handler plans (06-04..06-08) and UI helpers (06-03) can import these modules unchanged:

- **Validator result shapes:** every validator returns `{ok:true, value}` or `{ok:false, error}` (import failure adds `errors:[{row,error}]`; import success also aliases `rows`). Validators never mutate inputs (tests deep-freeze).
- **Validation conventions to mirror in handlers/UI:**
  - `validateCatalogItemInput(item,{isCreate})` — create requires `category` in the 7 categories + `brand`; update accepts partial payloads and rejects empty objects; pack_sizes/unit/notes caps enforced; booleans strict.
  - `validateBranchInput(branch,{isCreate})` — create requires unique-shape slug `code` (`^[a-z0-9][a-z0-9_-]{0,39}$`, underscores allowed for seeded codes) + `name`; update rejects any `code` key; phone E.164 `^\+[1-9][0-9]{7,14}$`; hours string ≤500.
  - `validateBusinessHoursInput(rows)` — 0..7 unique `day_of_week`; `closed` defaults false; open rows require both valid `HH:MM`/`HH:MM:SS` times; empty array stays `[]`.
  - `validateHolidaysInput(rows)` — 0..200 unique real dates `YYYY-MM-DD` with optional name ≤120; empty array stays `[]`.
  - `validateStaffInput(member,{isCreate})` — create requires name, E.164 phone, non-empty unique days 0..6, valid from/to times with `from !== to`; update partial; omitted `rank`/`active` are not invented (SQL defaults).
  - `validateSettingsPatch(patch)` — 22-key allowlist, empty object rejected; `languages`/`sells`/`pack_sizes`/`callback_days`/`sla_hours` empty arrays/objects → null; `callback_auto_enabled:true` requires `callback_start`, `callback_end`, non-empty `callback_days`, `callback_max_attempts`, `callback_gap_minutes`, `callback_max_days_ahead` in the same patch; scoring partial bands ordered with DEFAULT_SCORING defaults merged.
  - `validateKnowledgePublishRequest(body)` — preview `{action}` only; publish includes `note:string|null`; record_applied includes `app_id:string|null`, `note:string|null` (blank/omitted → null; handler resolves app_id via `getAgentAppId` when null); mark_staging_tested includes `note:string|null`.
  - `validateReleaseInput(body)` — value `{action, target_app_version, strategy, confirm}` (confirm boolean preserved; handler returns `confirmation_required` when not true).
  - `validateUserProfilePatch(patch)` — keys full_name/null-or-string≤200, role in `USER_ROLES`, active boolean, at least one key; blank full_name → null.
- **Store helper shapes (pinned):**
  - `getKnowledgeDataset()` → `{ok:true,dataset:{branches,catalog_items,business_hours,holidays,settings}}` (never `data`; arrays normalised `[]`, settings `{}`).
  - `getReleaseSettings()` → `{ok:true,settings}` (missing row → store_error).
  - `getCurrentCallCount(nowMs)` → `{ok:true,count}` (finite nowMs required; uses `started_at.gte.<nowMs-15m ISO>,ended_at.is.null` with `count:'exact', head:true`).
  - `getAgentVersion(appVersion)` → `{ok:true,version}` (row object or null; ordered `created_at desc`, limit 1).
  - `hasStagingTest(appVersion)` → `{ok:true,tested}` boolean (`applied_agent_version = appVersion` and `staging_tested_at is not null`).
  - `getAgentAppId()` → `{ok:true,app_id}` trimmed string or null.
- `getKnowledgeDataset` reads the national catalogue table via `from('catalog_items')` with allowlisted columns; no view/table writes exist in the adapter (static test asserts zero `.insert`/`.update`/`.delete`/`.upsert`, one `client.rpc(` occurrence, ten `.from(` selects).
- 06-01 migration 014 was still being written during execution; only its first RPCs were present, and their signatures match this adapter. If Plan 06-01's remaining signatures differ, reconcile in 06-01/06-04 rather than editing these files.

---

*Phase: 06-editors-knowledge-publish-guarded-release*
*Completed: 2026-12-20*

## Self-Check: PASSED

- Files verified: `supabase/functions/_shared/editor-rules.ts`, `supabase/functions/_shared/admin-store-supabase.ts`, `tests/phase6-editor-rules.test.mjs`, `tests/phase6-admin-store.test.mjs` all found.
- Commits verified in history: `985e481`, `7f153fa` (both ancestors of HEAD).
- Tests verified: `node --test tests/phase6-editor-rules.test.mjs tests/phase6-admin-store.test.mjs` → 25 tests, 25 pass, 0 fail.

---
phase: 06-editors-knowledge-publish-guarded-release
plan: 06
subsystem: api
tags:
  - edge-functions
  - supabase
  - auth-admin
  - settings
  - users-admin
  - security
  - zero-dep-tests
requires:
  - phase: 05-dashboard-operations
    provides: dashboard-auth helpers (preflightResponse, authenticateDashboardRequest, readJsonBody, jsonResponse, methodNotAllowed), Supabase auth adapter pattern, contacts handler/entry pattern and Phase 5 handler/entry tests
  - phase: 06-editors-knowledge-publish-guarded-release
    provides: Plan 06-01 migration 014 RPCs update_settings, update_agent_modes and save_user_profile; Plan 06-02 editor-rules validators/mapAdminStoreFailure and admin-store-supabase updateSettings/updateAgentModes/saveUserProfile wrappers
provides:
  - Pure role-checked settings-update and agent-modes HTTP handler factories (settings-handlers.ts)
  - Admin-only users-admin handler with password hygiene and server-side Auth admin adapter (users-handlers.ts, users-store-supabase.ts)
  - Thin pinned Deno entries settings-update, agent-modes and users-admin
  - Zero-dependency tests/phase6-settings.test.mjs (41 passing tests)
affects:
  - 06-12
  - 06-13
  - 06-14
  - phase-7
  - phase-8
actuals:
  tokens: 38742
  tasks: 3
  commits: 3
tech-stack:
  added: []
  patterns:
    - "Handler factories with injected auth/store ports; OPTIONS 204 preflightResponse(['POST']) before non-POST 405/auth; route role check before body/store"
    - "Admin-only users handler: usersStore.createAuthUser -> store.saveUserProfile -> best-effort usersStore.deleteAuthUser cleanup on profile failure/throw"
    - "Injected-client Supabase users adapter: auth.admin list/create/delete server-side only + allowlisted profiles select; deterministic join/sort/cap and sanitised error mapping"
    - "Thin Deno entries pinned to npm:@supabase/supabase-js@2.120.1, env names only, constant server_misconfigured guard with CORS/OPTIONS"
key-files:
  created:
    - supabase/functions/_shared/settings-handlers.ts
    - supabase/functions/_shared/users-handlers.ts
    - supabase/functions/_shared/users-store-supabase.ts
    - supabase/functions/settings-update/index.ts
    - supabase/functions/agent-modes/index.ts
    - supabase/functions/users-admin/index.ts
    - tests/phase6-settings.test.mjs
  modified: []
key-decisions:
  - "settings-update and agent-modes handlers mirror the Phase 5 contacts pipeline: preflightResponse(['POST']) 204 before non-POST 405, authenticateDashboardRequest with roles admin/manager, readJsonBody 64 KiB cap, strict body keys validated by editor-rules validators, one store call with the verified profile id actor, mapAdminStoreFailure on store errors and RPC data returned only when data.ok === true."
  - "users-admin is admin-only and supports exact actions list/create/update: list sanitises rows to id/email/full_name/role/active/created_at; create validates email/full_name/role/active/password (8..72) and sequences createAuthUser -> saveUserProfile({full_name,role,active}) -> best-effort deleteAuthUser cleanup on profile failure/throw; update validates UUID user_id and patch via validateUserProfilePatch and returns RPC data."
  - "users-store-supabase listUsers calls client.auth.admin.listUsers({page:1, perPage:200}) then a read-only profiles select of id,full_name,role,active,created_at, includes only auth users with a matching profile by id, sorts by lowercased email (null/absent treated as empty string) then id and caps at 200 rows; createAuthUser calls createUser({email, password, email_confirm:true}) and maps error text containing already/exists/duplicate (case-insensitive) to email_exists, everything else to auth_error."
  - "users-admin failure mapping special-cases email_exists -> 409 and auth_error -> 502 before delegating to mapAdminStoreFailure, so SQL codes (last_admin_required, self_change_forbidden, user_not_found, forbidden_actor, invalid_payload) map to fixed safe responses and raw DB/Auth text never leaks; passwords are passed only to createAuthUser and never returned, logged or stored in the profile patch."
  - "Three thin Deno entries pin npm:@supabase/supabase-js@2.120.1, read only SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY, serve a constant non-interpolated server_misconfigured guard with CORS/OPTIONS, and delegate to createSettingsUpdateHandler/createAgentModesHandler/createUsersAdminHandler wired with the shared Supabase auth/admin/users store adapters."
patterns-established:
  - "OPTIONS preflight CORS handled in every Phase 6 handler before 405/auth/store, with zero adapter calls"
  - "Admin-only users create rollback: profile save failure/throw triggers best-effort Auth admin deleteUser cleanup while returning the mapped safe profile error"
  - "Auth admin adapter error sanitisation maps duplicate/existing-email text only, returns no raw Auth error text, password, hash, metadata or phone"
  - "Static entry tests assert pinned supabase-js, env-name allowlist, constant guard, CORS/OPTIONS headers, thin wiring and absence of logs/fetch/direct table/auth calls/interpolation/secrets"
requirements-completed:
  - UI-13
  - UI-10
coverage:
  - id: D1
    description: "settings-update and agent-modes handler factories (OPTIONS preflight, admin/manager role gate, strict validation, actor binding, safe error mapping)"
    requirement: "UI-13"
    verification:
      - kind: unit
        ref: "tests/phase6-settings.test.mjs#1-12"
        status: pass
      - kind: unit
        ref: "node --test tests/phase6-settings.test.mjs (41 pass)"
        status: pass
    human_judgment: false
  - id: D2
    description: "admin-only users-admin handler with list/create/update actions, auth create -> profile save -> cleanup sequence, password hygiene, and injected-client Auth admin/profile list adapter"
    requirement: "UI-13"
    verification:
      - kind: unit
        ref: "tests/phase6-settings.test.mjs#13-35"
        status: pass
      - kind: unit
        ref: "node --test tests/phase6-settings.test.mjs (41 pass)"
        status: pass
    human_judgment: false
  - id: D3
    description: "thin pinned Deno Edge entries settings-update, agent-modes and users-admin with env-only reads, constant misconfigured guard and tested handler/adapter wiring"
    requirement: "UI-10"
    verification:
      - kind: unit
        ref: "tests/phase6-settings.test.mjs#36-41"
        status: pass
      - kind: unit
        ref: "node --test tests/phase6-settings.test.mjs (41 pass)"
        status: pass
    human_judgment: false
duration: 20 min
completed: 2026-12-20
status: complete
---

# Phase 6 Plan 06: Settings/users backend Summary

**Pure role-checked settings/agent-modes handlers, admin-only users-admin handler with server-side Supabase Auth admin adapter and password hygiene, thin pinned `settings-update`/`agent-modes`/`users-admin` Edge entries, and 41 zero-dependency tests.**

## Performance

- **Duration:** 20 min
- **Started:** 2026-12-20T16:42:00Z (approx; task 1 commit 16:48Z)
- **Completed:** 2026-12-20T17:03:00Z (plan metadata)
- **Tasks:** 3 completed
- **Files modified:** 7 created (0 modified)

## Accomplishments

- `settings-handlers.ts`: pure erasable TS factories `createSettingsUpdateHandler` and `createAgentModesHandler`; `OPTIONS` -> 204 `preflightResponse(['POST'])` before non-POST 405, `authenticateDashboardRequest` admin/manager only before body/store, 64 KiB `readJsonBody`, exact `{patch}` / `{start_hook_mode,ticket_tool_mode}` bodies validated by `validateSettingsPatch`/`validateAgentModesInput`, one store call with the verified profile id actor, `mapAdminStoreFailure` safe error mapping, RPC data-only success when `data.ok === true`, throw -> 500 `internal_error`, no logging/echoing.
- `users-store-supabase.ts`: pure injected-client adapter exporting `createSupabaseUsersStore(client)`; `listUsers()` combines `client.auth.admin.listUsers({page:1, perPage:200})` with a read-only `profiles.select('id,full_name,role,active,created_at')`, joins only auth users with a matching profile by id, sorts by lowercased email (null/absent as empty string) then id, caps at 200 and exposes only allowlisted fields; `createAuthUser({email,password})` calls `createUser({email, password, email_confirm:true})` and maps error text containing `already`/`exists`/`duplicate` case-insensitively to `email_exists` else `auth_error`; `deleteAuthUser(userId)` is best-effort; all throws are caught and sanitised with no logging of email/password/ids/raw text.
- `users-handlers.ts`: pure admin-only `createUsersAdminHandler({auth, store, usersStore})`; `OPTIONS` 204 preflight before 405/auth, roles `['admin']` only before body/store, strict `list`/`create`/`update` actions with exact key allowlists; create validates email/full_name/role/active/password (8..72), calls `createAuthUser` then `saveUserProfile(actor, createdId, {full_name, role, active})`, cleans up with `deleteAuthUser(createdId)` when profile save fails/throws and maps the safe profile error; response returns only `{id,email,full_name,role,active}` and never returns/logs/stores the password; update validates UUID `user_id` and `patch` via `validateUserProfilePatch` and returns RPC data; maps `email_exists` 409, `auth_error` 502, then `mapAdminStoreFailure` for `last_admin_required`/`self_change_forbidden` 409, `user_not_found` 404, `forbidden_actor` 403, `invalid_payload` 400, unknown 500.
- Thin Deno entries `settings-update/index.ts`, `agent-modes/index.ts`, `users-admin/index.ts`: pinned `npm:@supabase/supabase-js@2.120.1`, only `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` via `Deno.env.get`, constant non-interpolated `server_misconfigured` guard with CORS/OPTIONS, `createClient` with `persistSession:false`/`autoRefreshToken:false`, wired to the shared `createSupabaseDashboardAuth`, `createSupabaseAdminStore` and (users-admin) `createSupabaseUsersStore` + handler factories, delegated through `Deno.serve`; header comments document route, requirements (UI-13/UI-10/UI-13), `--no-verify-jwt` handler-side Bearer verification + active profile/role check before any RPC/Auth admin/database call, browser `invokeDashboardFunction` + publishable apikey contract, and users-admin server-side service-role Auth admin API note.
- `tests/phase6-settings.test.mjs`: 41 zero-dependency `node --test` tests using fake auth/store/usersStore/Supabase clients and Request/Response only; covers OPTIONS/CORS preflight with zero calls, 405/401/403 order, role matrices, body caps/malformed/unknown keys/validation boundaries, actor binding, success allowlisting, all error mappings/statuses/no-leak checks, create sequence + cleanup on profile failure/throw, SQL error mapping, adapter list join/order/cap/field allowlist/no phone/metadata/password, deterministic Auth error mapping, malformed/throw sanitisation, read-only runtime call audit, and static purity/entry assertions for all modules/entries.

## Task Commits

Each task was committed atomically (exact paths only; no other plans' files touched):

1. **Task 1: Settings-update and agent-modes handler module with tests** - `c5ebedd` (feat)
2. **Task 2: Users-admin handler and server-side Supabase Auth adapter with tests** - `cc31d5b` (feat)
3. **Task 3: Thin Deno entries for settings-update, agent-modes and users-admin with static tests** - `995f746` (feat)

**Plan metadata:** `docs(06-06): complete phase 6 settings users backend plan` (this SUMMARY.md commit)

## Files Created/Modified

- `supabase/functions/_shared/settings-handlers.ts` - pure `SettingsStore` interface plus `createSettingsUpdateHandler`/`createAgentModesHandler` factories with OPTIONS 204 CORS preflight, admin/manager role check, strict validation, one store call with verified actor, safe error/result mapping and no logging.
- `supabase/functions/_shared/users-handlers.ts` - pure `UsersStore`/`UsersAuthStore` interfaces plus admin-only `createUsersAdminHandler` supporting strict `list`/`create`/`update`, auth-create -> profile-save -> cleanup ordering, password hygiene and safe SQL/Auth error mapping.
- `supabase/functions/_shared/users-store-supabase.ts` - injected-client `createSupabaseUsersStore` adapter for server-side Auth admin list/create/delete and allowlisted read-only `profiles` select with deterministic join/order/cap and sanitised errors; no imports/env/console/fetch/direct writes.
- `supabase/functions/settings-update/index.ts` - thin Deno entry for `settings-update` wired to `createSettingsUpdateHandler`, `createSupabaseDashboardAuth` and `createSupabaseAdminStore`.
- `supabase/functions/agent-modes/index.ts` - thin Deno entry for `agent-modes` wired to `createAgentModesHandler`, `createSupabaseDashboardAuth` and `createSupabaseAdminStore`.
- `supabase/functions/users-admin/index.ts` - thin Deno entry for `users-admin` wired to `createUsersAdminHandler`, `createSupabaseDashboardAuth`, `createSupabaseAdminStore` and `createSupabaseUsersStore`.
- `tests/phase6-settings.test.mjs` - 41 zero-dependency `node --test` tests covering handlers, adapter, cleanup/error mapping/no-leak behavior, entry static hygiene/wiring and module purity scans; synthetic emails (`phase6-*@example.test`), values and password literals only.

## Decisions Made

- Followed the Phase 5 contacts handler pipeline exactly (OPTIONS preflight before 405/auth, auth before body, validation before store, one store call with verified `profile.id` actor, RPC data returned only when `data.ok === true`).
- `users-admin` refuses unknown actions and unknown keys consistently with `invalid_request` 400; `create` validates password length 8..72 and passes it only to `usersStore.createAuthUser` (never to `saveUserProfile`, response, audit or logs).
- On profile save failure/throw during user creation, the handler performs best-effort `deleteAuthUser(createdId)` cleanup, ignores cleanup failures (mapped original error still returned) and never masks or leaks raw text.
- `users-admin` failure mapping adds `email_exists` -> 409 and `auth_error` -> 502 ahead of `mapAdminStoreFailure`, which handles all other known profile SQL codes and defaults unknown text to 500 `internal_error`.
- `users-store-supabase.ts` list join follows the pinned rule: iterate the page-1 auth users (max 200 requested), include only those with a matching profile row by id (profiles not in the auth page are omitted; auth users without profile are skipped), sort by lowercased email (null/absent as `''`) then id and cap at 200; fields are explicitly constructed from allowlisted values only.
- Kept all three entries thin with constant `server_misconfigured` guard (OPTIONS 204 CORS / otherwise 500 CORS), no interpolation, no console/fetch/process.env/direct table/auth calls, only `SUPABASE_URL`/`SUPABASE_SERVICE_ROLE_KEY` reads.

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered

None - all three task verifications (`node --test tests/phase6-settings.test.mjs`, exit 0, 41 passing) passed and all acceptance criteria were met.

## Authentication Gates

None.

## User Setup Required

None - no external service configuration required for local execution. Hosted deployment of the three Edge Functions with `--no-verify-jwt` and real Supabase Auth admin API verification remain in Plan 06-14's checkpoint.

## Next Phase Readiness

- Ready for UI Plans 06-12 (`agent-modes` Agent screen switches) and 06-13 (`settings-update`/`users-admin` Settings screen) to invoke the entries via `invokeDashboardFunction` with the documented request/response shapes; UI error mapping can expect fixed codes (`invalid_request`, `forbidden`, `email_exists`, `auth_error`, `last_admin_required`, `self_change_forbidden`, `user_not_found`).
- Orchestrator/Plan 06-14 hosted deploy notes: deploy `settings-update`, `agent-modes`, `users-admin` with `--no-verify-jwt` (handler-side Bearer/role checks run before any RPC/Auth admin call); required Edge secret names only are `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` (values never logged/returned); `users-admin` requires the service-role client for server-side Supabase Auth admin API list/create/delete and uses the migration 014 `save_user_profile` RPC for profile writes (no direct table writes); no contract mismatches found. Hosted SQL runtime/Auth admin behaviour and Deno Edge deploy are verified only in Plan 06-14's checkpoint (not claimed here). Live-call endpoint mode secrets (`START_HOOK_MODE`/`TICKET_TOOL_MODE`) remain operator-aligned as documented on the Agent screen (not read by `agent-modes`).

## Self-Check

- Created files exist: all 7 files found on disk.
- Commits exist on HEAD: `c5ebedd`, `cc31d5b`, `995f746` verified as ancestors of HEAD.
- Verification: `node --test tests/phase6-settings.test.mjs` -> 41 tests, 41 pass, 0 fail.

## Self-Check: PASSED

---

*Phase: 06-editors-knowledge-publish-guarded-release*
*Completed: 2026-12-20*

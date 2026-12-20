---
phase: 05-dashboard-reads-today-calls-contacts-tickets
plan: 03
subsystem: edge-functions
tags: [typescript, deno, supabase, edge-functions, auth, validation, contacts, dpdp, score-lock]

# Dependency graph
requires:
  - phase: 05-dashboard-reads-today-calls-contacts-tickets
    provides: Plan 05-02 dashboard-auth.ts helpers (authenticateDashboardRequest, readJsonBody, jsonResponse, methodNotAllowed, mapStoreFailure), Supabase auth/store adapters and migration 013 contact/score/erase RPCs
provides:
  - Pure injected-dependency contacts-handlers.ts with five Node/Deno-agnostic handler factories (contacts-update, contact-block, contact-notes, lead-score-override, contact-erase)
  - Server-side role gating (admin/manager; agent only contact-notes; viewer never), strict 64 KiB plain-object validation, verified-profile actor binding and fixed safe error mapping
  - Five thin Deno Edge entries pinned to npm:@supabase/supabase-js@2.120.1 with env allowlist, constant misconfigured guard and documented --no-verify-jwt + handler-side Bearer/active-profile auth model
  - Zero-dependency handler and static entry tests (22 passing assertions)
affects: [05-07, 05-09]

# Actuals (#2632)
actuals:
  tokens: 18010
  tasks: 2
  commits: 2

# Tech tracking
tech-stack:
  added: []
  patterns:
    - Pure injected-store/auth handler factories using Web Request/Response only
    - Fixed pipeline order: method -> Bearer auth/role -> 64 KiB JSON body -> strict validation -> single store RPC -> mapped safe response
    - Thin Deno entries wiring pinned supabase-js client into shared auth/store adapters and a matching tests-covered handler
    - Static source assertions for env allowlist, constant misconfigured guard, pinned import and forbidden logs/secrets/direct table access

key-files:
  created:
    - supabase/functions/_shared/contacts-handlers.ts
    - supabase/functions/contacts-update/index.ts
    - supabase/functions/contact-block/index.ts
    - supabase/functions/contact-notes/index.ts
    - supabase/functions/lead-score-override/index.ts
    - supabase/functions/contact-erase/index.ts
    - tests/phase5-contacts.test.mjs
    - tests/phase5-contacts-entries.test.mjs
  modified: []

key-decisions:
  - "contacts-handlers.ts uses one shared pipeline helper so every handler enforces non-POST 405/Allow POST, authenticateDashboardRequest exact role lists, readJsonBody 64 KiB cap, strict validators and a single store call with the verified profile id as actor before any response"
  - "contacts-update normalises only provided patch keys in fixed name,email,language,aliases,tags,is_vip order; null clears scalar fields and arrays; aliases/tags trim, drop empties, dedupe preserving first-seen order and enforce max 50 entries/80 chars"
  - "lead-score-override action is trimmed then required to equal exactly lock or unlock (so LOCK/Lock are rejected), matching the plan's strict handler rule even though SQL lowercases; reasons are trimmed 1-500 chars for block, score override and erase"
  - "Each Entry reads only SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY via Deno.env.get, returns a constant non-interpolated 500 server_misconfigured when missing, and delegates all requests to its matching handler with handler-side Authorization Bearer verification through Supabase Auth getUser plus active profile/role checks"
  - "Hosted deployment of the five entries and live post-deploy contract checks remain the Plan 05-09 blocking checkpoint; no hosted results were fabricated"

patterns-established:
  - "Phase 5 write Edge Functions keep request handling in a pure shared handler module and Edge entries as thin env+adapter wiring"
  - "Known migration 013 error codes map through mapStoreFailure; unknown store errors, thrown exceptions and invalid store data return fixed 500 internal_error/invalid_response without echoing raw DB text, tokens or PII"

requirements-completed: [UI-04, PRIV-05, CALLER-06, UI-14]

coverage:
  - id: D1
    description: "Contacts handler module with role matrix, validation/normalisation, single store dispatch, store failure mapping and no-leak tests"
    requirement: "UI-04"
    verification:
      - kind: unit
        ref: "node --test tests/phase5-contacts.test.mjs"
        status: pass
    human_judgment: false
  - id: D2
    description: "Five thin Deno entries contacts-update, contact-block, contact-notes, lead-score-override and contact-erase statically verified for pinned supabase-js, env allowlist, constant guard and thin handler wiring"
    requirement: "UI-14"
    verification:
      - kind: unit
        ref: "node --test tests/phase5-contacts-entries.test.mjs"
        status: pass
    human_judgment: false
  - id: D3
    description: "Score lock/unlock and DPDP erase handlers require trimmed reasons and delegate to the atomic migration 013 RPCs that record audit rows and erase/anonymise data"
    requirement: "CALLER-06"
    verification:
      - kind: unit
        ref: "tests/phase5-contacts.test.mjs#14, tests/phase5-contacts.test.mjs#15"
        status: pass
    human_judgment: false
  - id: D4
    description: "Hosted deploy and post-deploy invocation of all five contacts Edge Functions with real active profiles, viewer/agent denials, score override audit and DPDP erase effects"
    requirement: "PRIV-05"
    verification:
      - kind: manual_procedural
        ref: "Plan 05-09 blocking checkpoint: deploy the five functions with --no-verify-jwt and exercise real role/erase/override contracts"
        status: unknown
    human_judgment: true
    rationale: "Hosted Edge Function deployment and live database-backed role/erase effects are deferred to the Plan 05-09 checkpoint; local work is handler/fake-adapter and static-source proof only"

# Metrics
duration: 6min
completed: 2026-12-20
status: complete
---

# Phase 5 Plan 03: Contacts Edge Functions Summary

**Five tested contacts-domain Edge Functions behind a pure role-gated handler module: strict validated profile edits, block/unblock with reason, notes, score lock/unlock with reason and DPDP erase wired to migration 013 RPCs via thin pinned-supabase-js Deno entries**

## Performance

- **Duration:** 6min
- **Started:** 2026-12-20T12:30:38Z
- **Completed:** 2026-12-20T12:36:45Z
- **Tasks:** 2
- **Files modified:** 8 created

## Accomplishments
- `supabase/functions/_shared/contacts-handlers.ts` is pure erasable TypeScript with no Node/Deno/env/fetch/console/direct DB access; it imports `DashboardAuthAdapter`, `authenticateDashboardRequest`, `readJsonBody`, `methodNotAllowed`, `jsonResponse` and `mapStoreFailure` from `./dashboard-auth.ts` and exports `createContactsUpdateHandler`, `createContactBlockHandler`, `createContactNoteHandler`, `createLeadScoreOverrideHandler` and `createContactEraseHandler`
- Every handler runs the fixed pipeline: non-POST -> 405 with `Allow: POST`; Bearer verification and exact role list (`admin`/`manager`, with `agent` allowed only on `contact-notes`; `viewer` denied all) before any body read or store call; 64 KiB plain-object JSON cap; strict top-level and patch key allowlists with 400 `invalid_request` on unknown keys/types; exactly one store call with the verified profile id as actor; known store errors mapped via `mapStoreFailure`; success only when RPC data is a plain object with `ok === true` (else 500 `invalid_response`); any throw maps to 500 `internal_error` without raw DB/token/PII echo
- `contacts-update` validates `contact_id` UUID and non-empty `patch` subset of `name|email|language|aliases|tags|is_vip`, trims/clears nulls, validates email shape/length, trims/dedupes/drops-empty arrays with 50-entry/80-char limits and passes only provided keys in fixed order; `contact-block` requires a trimmed 1-500 reason when blocking and passes `null` reason when unblocking; `contact-notes` accepts trimmed 1-2000 bodies; `lead-score-override` requires strict `lock`/`unlock` after trim and trimmed 1-500 reason; `contact-erase` requires trimmed 1-500 reason
- Five thin Deno entries (`contacts-update`, `contact-block`, `contact-notes`, `lead-score-override`, `contact-erase`) import pinned `npm:@supabase/supabase-js@2.120.1`, read only `SUPABASE_URL`/`SUPABASE_SERVICE_ROLE_KEY` via `Deno.env.get`, serve a constant non-interpolated 500 `server_misconfigured` guard when missing/blank, create the client with `persistSession: false`/`autoRefreshToken: false`, wire `createSupabaseDashboardAuth(client)` and `createSupabaseDashboardStore(client)` into their matching handler factory and `Deno.serve((req) => handler(req))`; comments document `--no-verify-jwt` and handler-side `Authorization: Bearer` verification via Supabase Auth `getUser` + active profile/role check
- `tests/phase5-contacts.test.mjs` covers valid dispatch, role matrix, method ordering, auth 401/403 zero-store even for malformed bodies, 400/413 body handling, unknown keys/invalid UUIDs, store failure/invalid response/throw mappings, every per-handler validation/normalisation rule and PII/token no-leak assertions; `tests/phase5-contacts-entries.test.mjs` covers all five entries statically; combined verify run passes 22/22 tests with zero dependencies

## Task Commits

Each task was committed atomically (exact paths only via `git commit --only`):

1. **Task 1: Contacts handler module: role, validation, normalisation, RPC dispatch and error mapping** - `f8e0fdf` (feat)
2. **Task 2: Five thin Deno entries for contacts-update, contact-block, contact-notes, lead-score-override and contact-erase** - `2806869` (feat)

**Plan metadata:** `docs(05-03): complete dashboard contacts edge plan` (this SUMMARY commit)

## Files Created/Modified
- `supabase/functions/_shared/contacts-handlers.ts` - Pure injected-auth/store contacts handlers with role, validation/normalisation, single store dispatch and safe response mapping
- `supabase/functions/contacts-update/index.ts` - Thin Deno entry for admin/manager contact profile/VIP edits
- `supabase/functions/contact-block/index.ts` - Thin Deno entry for admin/manager block/unblock with reason
- `supabase/functions/contact-notes/index.ts` - Thin Deno entry for admin/manager/agent note add
- `supabase/functions/lead-score-override/index.ts` - Thin Deno entry for admin/manager score lock/unlock with reason
- `supabase/functions/contact-erase/index.ts` - Thin Deno entry for admin/manager DPDP erase
- `tests/phase5-contacts.test.mjs` - Zero-dependency handler unit/static tests with fake auth/store adapters
- `tests/phase5-contacts-entries.test.mjs` - Static-source contract tests for all five thin entries

## Decisions Made
- Used one shared pipeline helper so method check, auth, body cap/parse, validation, store dispatch and error mapping stay identical across all five handlers.
- `contact-block` validates that an optional `reason` is `null` or string when present even for unblocking, but ignores its content/length when `blocked=false` and sends `null` to the store as specified.
- `lead-score-override` trims the action string and then requires exactly `lock` or `unlock` (`LOCK`/`Lock` rejected), keeping the handler stricter than the SQL `lower()` normalisation.
- Store success is passed through only for plain objects with `ok === true`; everything else returns `500 { ok: false, error: 'invalid_response' }`, and any thrown error or unknown store failure returns `500 { ok: false, error: 'internal_error' }`.

## Deviations from Plan

None - plan executed exactly as written. Hosted deployment and live database-backed checks of the five functions remain the Plan 05-09 blocking checkpoint as planned.

## Issues Encountered
- Parallel Plans 05-04 and 05-05 modified/created files in the shared working tree during execution; each task commit staged and committed only this plan's exact paths via `git commit --only`, leaving their files untouched.
- Two authoring typos in `tests/phase5-contacts.test.mjs` and `tests/phase5-contacts-entries.test.mjs` were fixed inline before the Task 1 commit / Task 2 verify run; final test run is green.

## User Setup Required
None required for local completion. Hosted deploy is queued for Plan 05-09:
- Deploy the five new Edge Functions with Supabase JWT verification disabled (`--no-verify-jwt`): `contacts-update`, `contact-block`, `contact-notes`, `lead-score-override`, `contact-erase`.
- Required Edge secret names are the existing `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` only (no new secret names); values are never logged/echoed.
- Handler-side auth expects the browser to send the user access token in `Authorization: Bearer` plus the publishable `apikey` from `invokeDashboardFunction`; migration 013 is already applied on the test project.

## Next Phase Readiness
- Plan 05-07 (Contacts UI) can invoke `contacts-update`, `contact-block`, `contact-notes`, `lead-score-override` and `contact-erase` with the exact payload keys validated here (`contact_id`, `patch`, `blocked`/`reason`, `body`, `action`/`reason`).
- Plan 05-09 runbook must add the five `--no-verify-jwt` deploy commands and hosted post-deploy checks; no contract mismatch was found between handler targets, `dashboard-store-supabase.ts` methods and migration 013 RPCs.
- STATE/ROADMAP/REQUIREMENTS tracking is intentionally left to the orchestrator.

## Self-Check: PASSED

- FOUND: supabase/functions/_shared/contacts-handlers.ts
- FOUND: supabase/functions/contacts-update/index.ts
- FOUND: supabase/functions/contact-block/index.ts
- FOUND: supabase/functions/contact-notes/index.ts
- FOUND: supabase/functions/lead-score-override/index.ts
- FOUND: supabase/functions/contact-erase/index.ts
- FOUND: tests/phase5-contacts.test.mjs
- FOUND: tests/phase5-contacts-entries.test.mjs
- FOUND: f8e0fdf
- FOUND: 2806869
- `node --test tests/phase5-contacts.test.mjs tests/phase5-contacts-entries.test.mjs` -> 22 pass, 0 fail, 0 skipped

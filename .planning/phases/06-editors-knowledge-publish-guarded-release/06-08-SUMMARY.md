---
phase: 06-editors-knowledge-publish-guarded-release
plan: 08
subsystem: api
tags: [typescript, supabase, edge-functions, sarvam, deployment-release, zero-dependency-tests]

# Dependency graph
requires:
  - phase: 06-editors-knowledge-publish-guarded-release
    provides: Plan 06-01 migration 014 apply_deployment_step contract/settings deployment columns; Plan 06-02 editor-rules validateReleaseInput/mapAdminStoreFailure and admin-store read/step helpers
  - phase: 02-staging-voice-agent-test-call-verification
    provides: scripts/staging-probe.ts deployment path/status path/body/summary helpers reused for parity
provides:
  - supabase/functions/_shared/deployment-sarvam.ts — pure deployment path/body/summary helpers and Sarvam deployment port over shared sarvamRequest
  - supabase/functions/_shared/deployment-handlers.ts — role-checked deployment sync/pause/resume and guarded release/rollback handlers with audited step logging
  - supabase/functions/deployment-sync/index.ts, deployment-pause/index.ts, deployment-resume/index.ts, deployment-release/index.ts — thin pinned Deno entries
  - tests/phase6-deployment.test.mjs — 38 zero-dependency parity/port/handler/entry tests
affects: [06-12, 06-14]

# Actuals (#2632) — same estimateTokens scale (chars/4 over realized files)
actuals:
  tokens: 37645
  tasks: 3
  commits: 3

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Pure erasable TypeScript deployment port wrapping sarvamRequest with injected apiKey/fetchImpl/sleep/timeoutMs and fixed provider_error failures"
    - "Deployment handlers with OPTIONS 204 CORS preflight before 405/auth/body, admin/manager role gate, 64 KiB plain-object body, validated release input and fixed store-error mapping"
    - "Guarded release safe default pause -> update -> resume with recovery resume attempt on update failure and procedural operator-only active_version_patch_verified gate"
    - "Every provider attempt logged through applyDeploymentStep with verified profile id, 13 allowlisted step keys, current call count and fixed error codes"
    - "Thin Deno entries pinned to supabase-js 2.120.1, env allowlist names only, constant server_misconfigured OPTIONS-aware guard and Deno.serve delegation"

key-files:
  created:
    - supabase/functions/_shared/deployment-sarvam.ts
    - supabase/functions/_shared/deployment-handlers.ts
    - supabase/functions/deployment-sync/index.ts
    - supabase/functions/deployment-pause/index.ts
    - supabase/functions/deployment-resume/index.ts
    - supabase/functions/deployment-release/index.ts
    - tests/phase6-deployment.test.mjs
  modified: []

key-decisions:
  - "Deployment port mirrors scripts/staging-probe.ts path/body/parse helpers and routes GET deployment, PATCH app_version (idempotent true) and PUT status pause/resume through shared sarvamRequest; every transport failure maps to fixed provider_error with no key/raw body/error leak"
  - "Handler pipeline answers OPTIONS with preflightResponse(['POST']) 204 CORS before the non-POST 405 check and enforces active admin/manager roles before body/store/Sarvam; sync/pause/resume accept only {}, release uses validateReleaseInput and confirm !== true returns 400 confirmation_required before store calls"
  - "Safe release default is pause -> update -> resume with verified actor/profile id, current call count from getCurrentCallCount(now()), staged version and staging test gates for release, rollback rejects the known current version, and strategy active_patch requires settings.active_version_patch_verified === true (operator-recorded procedural gate only, default false, not DB-enforced)"
  - "On update failure the handler always attempts recovery resume even if the failed update step audit write failed; failed audit writes return mapAdminStoreFailure responses and never proceed to success claims; action failure uses update_failed when recovery resume succeeds and update_and_resume_failed when both fail"
  - "Every provider call is logged via applyDeploymentStep (sync/pause/resume/update_version/action) with exact 13 allowlisted keys, strategy, from/to/observed values, current_call_count and allowlisted error codes; sync provider failure logs a failed sync step with error_code provider_error and leaves settings unchanged while returning 502"
  - "Unconfigured sync returns 200 {ok:true,configured:false,status:'not_configured', deployment honest settings values, current_call_count, versions, active_version_patch_verified, deployment_synced_at} with zero Sarvam calls; pause/resume/release return 409 deployment_not_configured"
  - "Provider summary values are re-allowlisted in handlers (only id/status/app_version/name) so extra provider fields, PII or secrets never reach responses or audit steps; invalid provider/port result shapes are treated as provider failures, not successes"

patterns-established:
  - "Phase 6 deployment handlers accept injected auth/store/sarvam/now dependencies and only use reader-pinned {ok:true,settings}|{ok:true,count}|{ok:true,version}|{ok:true,tested} shapes plus plain-object ok===true step results"
  - "Deployment Edge entries read only SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY and SARVAM_API_KEY names server-side; the guard never interpolates env values and OPTIONS still receives 204 CORS when misconfigured"

requirements-completed: [KNOW-04, OPS-02, UI-10]

coverage:
  - id: D1
    description: "Pure Sarvam deployment port helpers with staging-probe parity and safe transport error mapping"
    requirement: "KNOW-04"
    verification:
      - kind: unit
        ref: "node --test tests/phase6-deployment.test.mjs (38/38 pass; tests 1a-1i cover parity/port/error mapping)"
        status: pass
    human_judgment: false
  - id: D2
    description: "Role-checked sync/pause/resume handlers and guarded release/rollback handlers with step audit logging and guards"
    requirement: "OPS-02"
    verification:
      - kind: unit
        ref: "node --test tests/phase6-deployment.test.mjs (38/38 pass; tests 2a-2w cover preflight, auth, guards, recovery and logging)"
        status: pass
    human_judgment: false
  - id: D3
    description: "Four thin pinned Deno deployment entries with env allowlist, constant guard and static hygiene tests"
    requirement: "UI-10"
    verification:
      - kind: unit
        ref: "node --test tests/phase6-deployment.test.mjs (38/38 pass; tests 3a-3f cover entries)"
        status: pass
    human_judgment: false
  - id: D4
    description: "Hosted Edge deploy and real Sarvam deployment sync/pause/resume/release/rollback on a live staging deployment"
    verification: []
    human_judgment: true
    rationale: "No hosted deploy or live provider call was run in this plan. Plan 06-14 must deploy the four entries with --no-verify-jwt and perform the real release/rollback checkpoint, which remains blocked while Phase 2 staging deployment/telephony is unresolved."

# Metrics
duration: 20min
completed: 2026-12-20
status: complete
---

# Phase 6 Plan 08: Deployment & Guarded Release Backend Summary

**Pure Sarvam deployment port over shared sarvamRequest, role-checked sync/pause/resume and guarded release/rollback handlers with audited step logging, four thin pinned Deno entries and 38 zero-dependency tests**

## Performance

- **Duration:** 20min
- **Started:** 2026-12-20T16:45:52Z
- **Completed:** 2026-12-20T17:05:41Z
- **Tasks:** 3
- **Files created:** 7

## Accomplishments
- `deployment-sarvam.ts` mirrors verified Phase 2 path/body/summary helpers, enforces invalid_request before fetch, sends GET/PATCH/PUT through shared `sarvamRequest` with `idempotent: true` on PATCH and maps all failures to fixed `provider_error` with no key/body/error leakage.
- `deployment-handlers.ts` delivers sync, pause, resume and guarded release/rollback with OPTIONS 204 CORS preflight before 405/auth/body, admin/manager role gating, 64 KiB plain-object/empty-object body rules, confirm/staging/recorded-version/current-version/active-PATCH gates and safe default pause -> update -> resume including recovery resume on update failure.
- Every provider attempt is logged through `applyDeploymentStep` with the verified profile id, exact 13-key allowlisted step payload, strategy, from/to/observed values, current call count and allowlisted error codes; store failures map through `mapAdminStoreFailure` and provider failures return 502 `provider_error` without claiming success.
- Four thin Deno entries (`deployment-sync`, `deployment-pause`, `deployment-resume`, `deployment-release`) pin `npm:@supabase/supabase-js@2.120.1`, read only `SUPABASE_URL`/`SUPABASE_SERVICE_ROLE_KEY`/`SARVAM_API_KEY` names server-side, keep a constant non-interpolated OPTIONS-aware `server_misconfigured` guard and delegate to the tested handlers/store/port.
- `tests/phase6-deployment.test.mjs` runs 38 zero-dependency tests (parity, fake-fetch transport, fake auth/store/Sarvam/clock handler paths, static purity/entry contracts) with exit 0 and zero network/database/env-file access.

## Task Commits

Each task was committed atomically (exact owned paths only):

1. **Task 1: Pure Sarvam deployment port helpers over shared sarvamRequest with parity tests** - `cae7cc8` (feat)
2. **Task 2: Deployment handlers: sync, pause, resume and guarded release/rollback with step logging and tests** - `2dab4a2` (feat)
3. **Task 3: Thin Deno entries for deployment-sync, deployment-pause, deployment-resume and deployment-release with static tests** - `1a80a9d` (feat)

**Plan metadata:** `docs(06-08): complete phase 6 deployment release backend plan` (this SUMMARY commit)

## Files Created/Modified
- `supabase/functions/_shared/deployment-sarvam.ts` - pure deployment path/status path/body/summary helpers and `createSarvamDeploymentPort` over `sarvamRequest`
- `supabase/functions/_shared/deployment-handlers.ts` - `DeploymentStore`/`SarvamDeploymentPort` types and four handler factories with guards, recovery and audited steps
- `supabase/functions/deployment-sync/index.ts` - thin Deno entry for deployment sync
- `supabase/functions/deployment-pause/index.ts` - thin Deno entry for pause
- `supabase/functions/deployment-resume/index.ts` - thin Deno entry for resume
- `supabase/functions/deployment-release/index.ts` - thin Deno entry for guarded release/rollback
- `tests/phase6-deployment.test.mjs` - 38 zero-dependency tests covering parity/port/handlers/entries

## Decisions Made
See `key-decisions` frontmatter. Key points: safe default `pause_resume`; active PATCH refused unless `active_version_patch_verified === true` (operator procedural gate only, not DB-enforced); failed provider attempts logged with fixed error codes while never fabricating status/version; unconfigured sync returns honest settings values and call count with zero provider calls; provider summaries re-allowlisted before responses/audit logs.

## Deviations from Plan

None - plan executed exactly as written.

- Sync provider failure also logs a failed `sync` step with `error_code: 'provider_error'` before returning 502 so every provider attempt is audited (T-6-32); migration 014 `apply_deployment_step` leaves settings unchanged for failed steps, so "no state update" holds. All other steps follow the plan payloads/order exactly.

## Issues Encountered
- None. Tests emit expected `sarvamRequest` safeLog retry/error lines from injected fake-fetch transport tests (method/path/status/attempt only, no keys/PII); all 38 tests pass with zero dependencies and no network.

## User Setup Required / Hosted Deploy Notes
- No hosted/Supabase/Sarvam actions were performed by this plan.
- Plan 06-14 must deploy the four Edge Functions with JWT verification disabled: `supabase functions deploy deployment-sync --no-verify-jwt`, `deployment-pause --no-verify-jwt`, `deployment-resume --no-verify-jwt`, `deployment-release --no-verify-jwt`.
- Server-side Edge secret names required (names only, never log/commit values): `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SARVAM_API_KEY`. The browser never receives `SARVAM_API_KEY`; handlers verify the Bearer user token itself.
- Contract alignment: paths/methods/bodies match `scripts/staging-probe.ts` (GET deployment path, PATCH `{app_version}` with `idempotent: true`, PUT `{action}` on `.../status`); `apply_deployment_step` accepts the exact 13 step keys used; no contract mismatches found.
- Real Sarvam sync/pause/resume/release/rollback execution remains a blocking manual/hosted checkpoint because Phase 2's staging deployment/Vobiz telephony is unresolved. The default `active_version_patch_verified=false` keeps the safe pause -> update -> resume path and is a procedural operator gate only (frozen 006 allows manager/admin settings row updates via PostgREST; no DB-level column protection is claimed).

## Next Phase Readiness
- Plan 06-12 (Agent UI) can invoke `deployment-sync` with `{}`, `deployment-pause`/`deployment-resume` with `{}` and `deployment-release` with `{action,target_app_version,strategy,confirm:true}`; error codes/success shapes match the plan contract.
- Plan 06-14 must deploy the four entries and run the real live provider checkpoint; until then, live release/rollback is honestly NOT verified (no fabricated provider status/version/release results).

---
*Phase: 06-editors-knowledge-publish-guarded-release*
*Completed: 2026-12-20*

## Self-Check: PASSED

- All seven created files exist
- Commits `cae7cc8`, `2dab4a2`, `1a80a9d` are ancestors of HEAD
- `node --test tests/phase6-deployment.test.mjs` exits 0 with 38 passing tests

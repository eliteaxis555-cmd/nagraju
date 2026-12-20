---
phase: 05-dashboard-reads-today-calls-contacts-tickets
plan: 05
subsystem: edge-functions-audio-stream
tags: [supabase-edge-functions, typescript, sarvam, streaming, dashboard-auth, deno, tests]

# Dependency graph
requires:
  - phase: 01-foundation
    provides: shared Sarvam transport contract (origin guard, X-API-Key, 15 s timeout, safe retry, safeLog/redactPii, buildInteractionPath), settings sarvam_org_id/sarvam_workspace_id, agents.sarvam_app_id, calls schema
  - phase: 05-dashboard-reads-today-calls-contacts-tickets
    provides: Plan 05-02 shared dashboard-auth helpers/auth adapter contract; Plan 01-04 stored webhook/Sarvam facts
provides:
  - Additive generic non-buffering sarvamStreamRequest on _shared/sarvam.ts (same timeout/retry/origin/log rules)
  - Pure createRecordingStreamHandler role-checked on-demand recording stream (GET only, UUID call_id, encoded recordings path, stream pass-through, no store)
  - Read-only createSupabaseRecordingStore adapter (calls/agents/settings selects)
  - Thin pinned recording-stream Deno Edge entry (SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY/SARVAM_API_KEY names only, constant misconfigured guard)
  - Zero-dependency transport/store/handler/entry tests
affects: [05-06, 05-09]

# Actuals (#2632)
actuals:
  tokens: 18754
  tasks: 3
  commits: 3

# Tech tracking
tech-stack:
  added: []
  patterns:
    - Generic non-buffering streaming helper on the single shared Sarvam transport (returns upstream body by identity; drains error bodies)
    - Pure injected-dependency Edge handlers (auth adapter + read-only store adapter + injected fetch/timeout) with fixed safe error codes
    - Thin Deno entry with env-name allowlist, constant non-interpolated misconfigured guard and handler-side Bearer + active profile/role verification under --no-verify-jwt

key-files:
  created:
    - supabase/functions/_shared/recording-stream-handler.ts
    - supabase/functions/_shared/recording-store-supabase.ts
    - supabase/functions/recording-stream/index.ts
    - tests/phase5-recording-stream.test.mjs
  modified:
    - supabase/functions/_shared/sarvam.ts

key-decisions:
  - "sarvamStreamRequest is a 4-argument generic helper (method, path, apiKey, options) added additively to _shared/sarvam.ts; on 2xx it clears the attempt timer and returns {status, headers, body, contentType} with the upstream body by identity without reading it, while error bodies are drained/cancelled and non-2xx throws typed SarvamError carrying status/category/attempts only"
  - "Handler is GET-only (non-GET -> 405 Allow: GET per plan), validates call_id as UUID, authenticates via authenticateDashboardRequest with roles admin/manager/agent (viewer 403, unauthenticated 401) before any store/upstream call, and returns fixed codes: server_misconfigured 500, invalid_request 400, call_not_found/internal_error 404/500, recording_unavailable 404 when call/agent/settings prerequisites or upstream 404/body is absent, recording_upstream_failed 502 otherwise; nothing is buffered, stored or logged"
  - "recording-store-supabase.ts performs only three read-only selects (calls id/interaction_id/agent_id/audio_state by id; agents sarvam_app_id by call.agent_id when present; settings sarvam_org_id/sarvam_workspace_id for id=1) and normalises non-string/blank values to null with sanitised store_error/call_not_found codes"
  - "recording-stream entry reads only SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY and SARVAM_API_KEY, serves a constant non-interpolated 500 server_misconfigured body when any is blank, and wires the three shared factories into Deno.serve; comments document --no-verify-jwt + handler-side Bearer/active profile role checks, nothing stored, %2F-encoded interaction_id and Sarvam public signed URLs kept OFF"
  - "Seed defaults leave settings.sarvam_org_id/sarvam_workspace_id NULL and no agents rows, so hosted playback deliberately returns 404 recording_unavailable until those rows, the SARVAM_API_KEY Edge secret and a real Sarvam recording exist (Plan 05-09 keeps W5-15 Pending/BLOCKED for real streaming)"

patterns-established:
  - "Streaming responses pass the upstream ReadableStream straight into new Response(body, {status: 200, headers: {'content-type', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff'}}) with no arrayBuffer/text/blob/json buffering"
  - "All Sarvam API traffic still goes through the single shared _shared/sarvam.ts module (Phase 1 static contract preserved)"
  - "Handler/store tests inject fake auth, store and fetch/stream objects and assert no API key, interaction_id, URL or upstream error text appears in responses; handler source stays free of env/logging/fetch/table/storage tokens"

requirements-completed: [PRIV-02, UI-03, UI-14]

coverage:
  - id: D1
    description: "Additive generic non-buffering sarvamStreamRequest on _shared/sarvam.ts preserving Phase 1 static contract"
    requirement: "PRIV-02"
    verification:
      - kind: unit
        ref: "node --test tests/phase5-recording-stream.test.mjs tests/phase1-static.test.mjs"
        status: pass
    human_judgment: false
  - id: D2
    description: "Pure recording-stream handler and read-only Supabase recording store adapter with role/viewer gating, UUID validation, encoded recordings path, stream pass-through and safe error codes"
    requirement: "UI-03"
    verification:
      - kind: unit
        ref: "node --test tests/phase5-recording-stream.test.mjs tests/phase1-static.test.mjs"
        status: pass
    human_judgment: false
  - id: D3
    description: "Thin recording-stream Deno entry with three-name env allowlist, constant misconfigured 500 guard and documented --no-verify-jwt/Bearer/nothing-stored/signed-URLs-off model"
    requirement: "UI-14"
    verification:
      - kind: unit
        ref: "node --test tests/phase5-recording-stream.test.mjs"
        status: pass
    human_judgment: false
  - id: D4
    description: "Hosted deploy of recording-stream and real Sarvam recording playback (requires settings org/workspace, agents app id, SARVAM_API_KEY secret and a real recording)"
    verification:
      - kind: manual_procedural
        ref: "Plan 05-09 checkpoint: deploy recording-stream --no-verify-jwt, confirm edge secret names, observe Play button 404/no-recording vs real playback; W5-15"
        status: unknown
    human_judgment: true
    rationale: "Deployment, hosted prerequisites and real call recordings are deferred to the Plan 05-09 blocking checkpoint; local work is zero-dependency tests with fake clients/fetch/streams only and the seeded defaults deliberately return 404 recording_unavailable"

# Metrics
duration: 11min
completed: 2026-12-20
status: complete
---

# Phase 5 Plan 05: On-demand Recording Stream Edge Function & Shared Sarvam Streaming Helper Summary

**Generic non-buffering `sarvamStreamRequest`, role-checked GET-only `recording-stream` handler and read-only Supabase recording store streaming Sarvam WAV on demand with nothing stored, typed safe errors, viewer denial and a thin pinned Deno entry**

## Performance

- **Duration:** 11min
- **Started:** 2026-12-20T12:28:10Z
- **Completed:** 2026-12-20T12:39:25Z
- **Tasks:** 3
- **Files modified:** 5 (1 modified, 4 created)

## Accomplishments
- `supabase/functions/_shared/sarvam.ts` gains an additive `SarvamStreamResult` interface and 4-argument generic `sarvamStreamRequest(method, path, apiKey, options)` that reuses the same relative-path/origin guard (`https://apps.sarvam.ai`), caller-supplied `X-API-Key` on every attempt, 15 s default AbortController timeout, safe-method 3-attempt retry ceiling (POST/PATCH only with `idempotent: true`; timeouts/network throws never retried), 429 Retry-After/backoff and `safeLog`/`redactPii` logging (method/path/status/attempt counts only); on 2xx it returns the upstream body stream by identity without reading or buffering it, while error bodies are drained/cancelled and non-2xx throws typed `SarvamError` with status/category/attempts only. Existing Phase 1 exports/tests remain green.
- Pure `supabase/functions/_shared/recording-stream-handler.ts` exports `RecordingStore` and `createRecordingStreamHandler({ auth, store, sarvamApiKey, fetchImpl?, timeoutMs? })`: constant 500 `server_misconfigured` when the configured key is blank before any auth/store call; non-GET -> 405 `Allow: GET`; `authenticateDashboardRequest` with roles `['admin','manager','agent']` (viewer 403, unauthenticated 401) before any store/Sarvam call; UUID `call_id` validation -> 400 `invalid_request`; single `store.getCallForAudio(callId)` lookup (404 `call_not_found`, sanitised 500 `internal_error` for other failures/throws); missing/blank interaction_id/app_id/org/workspace -> 404 `recording_unavailable` with zero upstream call; exact path `/api/analytics/v1/<encodeURIComponent(org)>/<encodeURIComponent(ws)>/<encodeURIComponent(app_id)>/recordings/<buildInteractionPath(interaction_id)>` (slash encoded `%2F`); single `sarvamStreamRequest('GET', path, sarvamApiKey, { fetchImpl, timeoutMs })`; upstream 404 -> 404 `recording_unavailable` and other failures -> 502 `recording_upstream_failed`; null body -> 404; on 2xx returns `new Response(streamBody, { status: 200, headers: { 'content-type': contentType || 'audio/wav', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } })` passing the upstream stream through by identity with no arrayBuffer/text/blob/json buffering, no Storage/DB writes and no logging.
- Pure injected-client `supabase/functions/_shared/recording-store-supabase.ts` exports `createSupabaseRecordingStore(client)` with only read-only selects: `calls` (`id, interaction_id, agent_id, audio_state` by `id`), `agents` (`sarvam_app_id` by `call.agent_id` only when present) and `settings` (`sarvam_org_id, sarvam_workspace_id` for `id = 1`), normalising non-string/blank values to null and returning sanitised `call_not_found`/`store_error` codes with no logging/env/Node imports/writes.
- Thin `supabase/functions/recording-stream/index.ts` reads only `Deno.env.get('SUPABASE_URL')`, `Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')` and `Deno.env.get('SARVAM_API_KEY')`, serves a constant non-interpolated 500 `server_misconfigured` guard when any is missing/blank, otherwise creates the pinned `npm:@supabase/supabase-js@2.120.1` client with `persistSession: false`/`autoRefreshToken: false`, wires `createSupabaseDashboardAuth`, `createSupabaseRecordingStore` and `createRecordingStreamHandler` with `sarvamApiKey`, and calls `Deno.serve((req) => handler(req))`; header comments document route `GET /functions/v1/recording-stream?call_id=<uuid>`, `--no-verify-jwt` + handler-side Bearer/getUser/active profile/staff-role checks (viewer denied), nothing stored, URL-encoded `%2F` interaction_id, server-side `SARVAM_API_KEY` and Sarvam public signed URLs kept OFF.
- `tests/phase5-recording-stream.test.mjs` adds 35 zero-dependency tests covering the transport (no-buffer identity, content-type defaults, 503 retry/error drain, 404 no-retry, 429 Retry-After, POST/idempotent, network/timeout, path/key guards, no key in logs, static contract), the store adapter (exact selects/filters/normalisation, errors, static source invariants), the handler (staff roles streaming identity + headers, custom content-type, 401/403/405/400/500/404/502 cases, missing prerequisites, no secret/PII leakage, static source invariants) and entry statics (pinned import, env allowlist, forbidden tokens, constant guard, wiring, documented model). Final run: `node --test tests/phase5-recording-stream.test.mjs tests/phase1-static.test.mjs` -> 66 pass, 0 fail; existing `node --test supabase/functions/_shared/sarvam.test.ts` -> 26 pass.

## Task Commits

Each task was committed atomically on exact paths only via `git commit --only`:

1. **Task 1: Add non-buffering sarvamStreamRequest to shared Sarvam module and streaming tests** - `4e227db` (feat)
2. **Task 2: Recording stream handler and read-only Supabase recording store adapter** - `909ad72` (feat)
3. **Task 3: Thin recording-stream Deno entry, static contract tests and full Phase 5 audio test run** - `a066d63` (feat)

**Plan metadata:** `docs(05-05): complete recording stream plan` (this SUMMARY commit)

## Files Created/Modified
- `supabase/functions/_shared/sarvam.ts` - Additive `SarvamStreamResult` + generic non-buffering `sarvamStreamRequest` sharing origin/key/timeout/retry/log policy; existing exports untouched
- `supabase/functions/_shared/recording-stream-handler.ts` - Pure role-checked on-demand recording stream handler with encoded recordings path, stream pass-through, no-store/nosniff headers, safe error codes and zero logging/buffering/storage
- `supabase/functions/_shared/recording-store-supabase.ts` - Read-only injected-client store adapter selecting calls/agents/settings for the recording path with normalised values and sanitised errors
- `supabase/functions/recording-stream/index.ts` - Thin pinned Deno Edge entry with three-env allowlist, constant misconfigured 500 guard, shared factory wiring and documented security/streaming model
- `tests/phase5-recording-stream.test.mjs` - Zero-dependency transport, store, handler and entry static/behaviour tests with fake clients/auth/fetch/streams only

## Decisions Made
- Kept the streaming helper generic (no endpoint-specific wrapper names) and returned the upstream 2xx body by identity while clearing the attempt timer, so the handler can pass a `ReadableStream` straight into `Response` without buffering (Edge 256 MB / 150 s limits, PITFALLS 4/12). Error bodies are still drained/cancelled while the attempt timer is active and non-2xx throws `SarvamError` with status/category/attempts only.
- Handler order follows the plan: blank configured key -> constant 500 `server_misconfigured`; non-GET -> 405 `Allow: GET`; auth (active admin/manager/agent, viewer 403, unauthenticated 401); UUID `call_id`; single store lookup; prerequisite check (`interaction_id`, `app_id`, org, workspace) -> 404 `recording_unavailable` with zero upstream call; one `sarvamStreamRequest`; 200 stream or safe 404/502/500 JSON.
- Store adapter uses exactly the three read-only selects on `calls`/`agents`/`settings` (agents skipped when `call.agent_id` is null), normalises non-string/blank values to null and treats agents lookup errors as `app_id: null` while calls/settings errors become `store_error`.
- Entry comments/static tests record the deployment model: `--no-verify-jwt` with handler-side `Authorization: Bearer` verification via Supabase Auth `getUser` plus active profile/role check, nothing stored, `%2F`-encoded interaction_id, `SARVAM_API_KEY` server-side only and Sarvam public signed URLs kept OFF.
- Confirmed the provider contract matches research S7/S18: Sarvam analytics recording endpoint returns WAV via the recordings-by-interaction_id path with slash encoded; no contract mismatch found. With seed defaults (`sarvam_org_id`/`sarvam_workspace_id` NULL, no `agents` rows) and no `SARVAM_API_KEY` deployed yet, hosted playback deliberately returns 404 `recording_unavailable`; real streaming remains Plan 05-09 checkpoint work.

## Deviations from Plan

None - plan executed exactly as written. Hosted deployment and real-recording playback remain deferred to the Plan 05-09 checkpoint as planned; local verification covers only fake clients/auth/fetch/streams with zero network, database, credentials or env-file reads.

## Issues Encountered
- Parallel Plans 05-03 and 05-04 committed to the shared working tree mid-run; each 05-05 task commit staged/committed only this plan's exact paths via `git commit --only`, leaving their files untouched.
- No blockers. Note for the orchestrator: the handler returns 405 for non-GET methods including OPTIONS per the plan's GET-only contract; cross-origin browser preflight/CORS behaviour for the static dashboard's fetch with custom `Authorization`/`apikey` headers is deferred to the Plan 05-09 walkthrough (per 05-UI-SPEC), and a CORS/OPTIONS follow-up may be needed if Supabase's function gateway does not answer preflight itself.

## User Setup Required
None in this plan's local scope. Hosted deploy/verification for Plan 05-09:
- Deploy `recording-stream` with JWT verification disabled: `supabase functions deploy recording-stream --no-verify-jwt` (or turn **Verify JWT** off in the Dashboard).
- Confirm Edge secret **names** only (never values): platform `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`, plus `SARVAM_API_KEY` for the Sarvam analytics recordings API.
- Real audio prerequisite rows (currently NULL/absent in seed): `settings.sarvam_org_id`, `settings.sarvam_workspace_id`, a `calls.agent_id` linked to an `agents` row with `sarvam_app_id`, and a real Sarvam recording for the call; until then playback intentionally shows the no-recording message (404 `recording_unavailable`). Keep Sarvam workspace public signed URLs OFF.
- No new migration is required by this plan (frozen migrations 001-013 untouched).

## Next Phase Readiness
- Plan 05-06's call-page Play control can call `/functions/v1/recording-stream?call_id=<uuid>` with the user Bearer token + publishable `apikey`; it should map 404 to "No recording is available for this call.", 403 to the access message and other statuses to a retryable message, and play the response blob/stream via an object URL revoked on stop/unmount.
- Plan 05-09 hosted checkpoint should include deploying `recording-stream --no-verify-jwt`, confirming the `SARVAM_API_KEY` secret name, the prerequisite rows, the 404 no-recording state, and real Play playback (W5-15 stays Pending/BLOCKED for real streaming until a real Sarvam recording exists).
- `node --test tests/phase5-recording-stream.test.mjs tests/phase1-static.test.mjs` -> 66 pass, 0 fail (35 recording-stream + 31 Phase 1 static); `node --test supabase/functions/_shared/sarvam.test.ts` -> 26 pass.
- STATE/ROADMAP/REQUIREMENTS tracking is intentionally left to the orchestrator.

## Self-Check: PASSED

- FOUND: supabase/functions/_shared/sarvam.ts
- FOUND: supabase/functions/_shared/recording-stream-handler.ts
- FOUND: supabase/functions/_shared/recording-store-supabase.ts
- FOUND: supabase/functions/recording-stream/index.ts
- FOUND: tests/phase5-recording-stream.test.mjs
- FOUND: 4e227db (Task 1 commit)
- FOUND: 909ad72 (Task 2 commit)
- FOUND: a066d63 (Task 3 commit)
- `node --test tests/phase5-recording-stream.test.mjs tests/phase1-static.test.mjs` -> 66 pass, 0 fail, 0 skipped
- `node --test supabase/functions/_shared/sarvam.test.ts` -> 26 pass, 0 fail, 0 skipped

---
phase: 05-dashboard-reads-today-calls-contacts-tickets
plan: 06
subsystem: ui
tags: [next.js, react, supabase-js, rls, masked-views, ist, realtime, recording-stream, quoted-compare, zero-dependency-tests]

requires:
  - phase: 01-foundation
    provides: calls/tickets/catalog_items schema, masked views with SQL viewer masking, RLS policies and role checks
  - phase: 03-pipeline
    provides: calls pipeline fields (review_flags, human_override, catalog_version, quoted_items), quote-check.ts reference algorithm and load_pipeline_schema additions
  - phase: 05-dashboard-reads-today-calls-contacts-tickets
    provides: Plan 05-01 shared frontend helpers (ist/session/browser-config/edge-client/useLiveRefresh/session-context); Plan 05-04 call-review Edge Function; Plan 05-05 recording-stream GET Edge Function
provides:
  - Pure calls.mjs constants (matching Phase 2 enums), filter normalisation, lightweight v_calls_masked query spec with IST date bounds, extracted-answer/transcript/INR formatters and recording-stream request builder
  - Pure quoted-compare.mjs browser mirror of quote-check.ts proven in parity, relevant catalog row filtering and comparisonSummary with full-catalog status scope and independent stored review flag
  - Suspense-wrapped /calls list screen with labelled filters, lightweight RLS reads, 50-row pagination, IST display, honest states, links and Realtime refresh
  - Suspense-wrapped /call?id= page with on-demand role-gated audio streaming, masked transcript as text nodes, extracted answers, quoted-vs-published comparison with catalog version, linked ticket, cost and audited staff actions via call-review
  - Zero-dependency node:test suite covering pure module behaviour, quote-check parity and Calls/Call page static contracts
affects: [05-09]

actuals:
  tokens: 23807
  tasks: 3
  commits: 3

tech-stack:
  added: []
  patterns:
    - "Pure client helper layer: calls.mjs imports only ist.mjs; quoted-compare.mjs mirrors server quote-check.ts and parity is enforced by tests importing both modules (Node type stripping)"
    - "Lightweight list reads: fixed CALL_LIST_COLUMNS query spec excludes transcript/variables; transcript is loaded only on the Call page"
    - "SQL-enforced viewer masking on v_calls_masked; phone_e164 is rendered directly and never masked in React"
    - "On-demand audio: recording-stream GET with Bearer user token + publishable apikey headers via buildRecordingRequest; response blob becomes a transient object URL revoked on Stop/unmount; viewers get a disabled control and no fetch"
    - "Staff actions only through invokeDashboardFunction(client, 'call-review', ...) with server-validated outcome enum/transfer/star payloads and human_override display"
    - "Comparison status/reason computed over the full published catalog rows (same scope as server detectQuotedMismatch) while rows is only the filtered display list"
    - "Static-export routing: query-string detail views with useSearchParams wrapped in Suspense; zero new dependencies"

key-files:
  created:
    - src/lib/calls.mjs
    - src/lib/quoted-compare.mjs
    - src/app/calls/page.jsx
    - src/app/call/page.jsx
    - tests/phase5-calls-ui.test.mjs
  modified: []

key-decisions:
  - "CALL_INTENTS/CALL_OUTCOMES/CALL_PRODUCT_CATEGORIES/CALL_SITE_IN_VIZAG mirror OUTPUT_VARIABLE_ENUMS from _shared/agent-variables.ts and are asserted as sets in tests; list column order is frozen in CALL_LIST_COLUMNS and never includes transcript/variables."
  - "normaliseCallFilters accepts boolean and yes/no/1/0 filter strings, validates enum values and IST dates, caps strings at 100 chars and returns a fresh object without mutating input; buildCallListQuerySpec maps date to IST day bounds via istDayRangeUtc and uses fixed predicate ordering."
  - "formatTranscriptTurns prefers en_text, falls back to indic_text/text, puts differing indic_text in secondaryText, skips empty/non-object turns and defaults role to 'unknown'; the Call page renders React text nodes only."
  - "comparisonSummary computes status/reason/matchedSeries over the FULL catalogRows (parity with server detectQuotedMismatch) while rows comes only from relevantCatalogRows (case-insensitive brand/series/category match, original order, capped at 50, ineligible rows kept with flags); reviewFlagged is reported independently from call.review_flags so a stored flag disagreeing with computed status stays visible."
  - "buildRecordingRequest builds only the URL https://<base>/functions/v1/recording-stream?call_id=<encoded> and headers {apikey, Authorization: 'Bearer ' + token}; no token in the URL, no body, and invalid/blank inputs throw Error('invalid_request')."
  - "Calls list page reads v_calls_masked with buildCallListQuerySpec, applies predicates dynamically (eq/neq/ilike/gte/lt), orders started_at desc and calls .range(from, from + PAGE_SIZE) to fetch 51 rows; stale responses are guarded with a request sequence ref and Realtime refreshes through useLiveRefresh(['calls'])."
  - "Call page loads one v_calls_masked row (including transcript) by id plus linked tickets row and catalog_items publishable rows; linked ticket/catalog failures are non-fatal; Realtime refresh uses useLiveRefresh(['calls','tickets'])."
  - "Call page audio Play is gated by can(profile.role,'streamAudio') both in rendering and in playAudio; token is read via const { data } = await client.auth.getSession(); data?.session?.access_token and only passed to buildRecordingRequest; object URL revocation happens on Stop, on id change and in an unmount cleanup effect; 404/403/other errors map to the specified friendly messages."
  - "Staff actions are hidden for viewers (read-only message with no controls); outcome corrections use CALL_OUTCOMES plus optional trimmed reason (null when blank), transfer answered Yes/No buttons carry aria-pressed, star/unstar is a single toggle, all invoke call-review and reload on ok; human_override entries show value/previous/reason/by/at in IST."
  - "The recording-stream query parameter is exactly ?call_id=<uuid> per the plan contract (orchestrator clarification), not ?id=."

patterns-established:
  - "Zero-dependency static page contracts: tests assert labels, data-select paths, Suspense wrapping, role/aria states, recording request headers/GET/blob/object-URL revoke, call-review payload strings and absence of writes/console/storage/secrets/HTML injection."
  - "Comparators shared with server logic are mirrored in pure ESM with parity fixtures importing the erasable TypeScript source under node --test."

requirements-completed: [UI-03, PRIV-02, CALLER-06, UI-14]

coverage:
  - id: D1
    description: "Pure calls helpers (enum-matched constants, filter normalisation, lightweight query spec/predicates with IST bounds, extracted answers, transcript turns, INR, recording request builder) and quoted-compare comparator/relevant rows/summary with quote-check.ts parity"
    requirement: "CALLER-06"
    verification:
      - kind: unit
        ref: "tests/phase5-calls-ui.test.mjs#calls.mjs constants match the Phase 2 output-variable enums as sets; CALL_ANSWER_FIELDS is the ordered 16-label list and EMPTY_CALL_FILTERS is the empty shape; normaliseCallFilters trims, caps, validates enums/date, parses booleans and never mutates input; buildCallListQuerySpec builds frozen lightweight columns and ordered predicates with IST day bounds; formatExtractedAnswers returns all 16 ordered fields with trimmed values and em-dash placeholders; formatTranscriptTurns maps safe text fields, prefers en_text, falls back and skips empty/non-object turns; formatCurrencyINR formats en-IN INR values and returns an em dash for invalid input; buildRecordingRequest builds the GET stream URL with bearer and apikey headers only and rejects invalid input; detectQuotedMismatchLocal matches quote-check.ts byte-for-byte on all parity fixtures; relevantCatalogRows filters case-insensitively by brand/series/category, keeps order/flags and caps at 50; comparisonSummary handles no_quote/match/mismatch with full-catalog status scope and independent review flag; pure calls and quoted-compare modules stay dependency-free with no secrets, logging or HTML injection"
        status: pass
    human_judgment: false
  - id: D2
    description: "Suspense-wrapped Calls list screen with labelled required filters, Apply/Clear, lightweight v_calls_masked query, 50-row pagination, IST display, loading/empty/error+Retry states, call/contact links, invalid-query-free error handling and Realtime refresh"
    requirement: "UI-14"
    verification:
      - kind: unit
        ref: "tests/phase5-calls-ui.test.mjs#Calls list page renders labelled filters, lightweight RLS query, pagination, states, links and Realtime refresh"
        status: pass
      - kind: manual_procedural
        ref: "Plan 05-09 checkpoint: static-export build, browser render and deep-link smoke for /calls"
        status: unknown
    human_judgment: true
    rationale: "Actual Next static-export build/browser render and Realtime liveness are validated in Plan 05-09; this plan runs zero-dependency static/pure tests only."
  - id: D3
    description: "Suspense-wrapped Call page with masked meta/cost/catalog version/flags, role-gated on-demand recording-stream playback using transient object URLs revoked on stop/unmount, viewer disabled control, transcript text nodes, extracted answers, quoted-vs-published comparison with catalog version/caveat/badges, linked ticket and audited staff outcome/transfer/star actions via call-review with human_override display"
    requirement: "UI-03"
    verification:
      - kind: unit
        ref: "tests/phase5-calls-ui.test.mjs#Call page loads masked row/ticket/catalog, renders blocks and guards states accessibly"
        status: pass
      - kind: manual_procedural
        ref: "Plan 05-09 checkpoint: hosted build/browser walkthrough including real audio playback (404 no recording vs 403 viewer vs real WAV) and call-review UI actions"
        status: unknown
    human_judgment: true
    rationale: "Real browser playback requires a deployed recording-stream Edge Function, hosted prerequisites and a real Sarvam recording; hosted audio row remains Pending/BLOCKED in Plan 05-09 without one. Static/pure contracts are proven locally."
  - id: D4
    description: "Zero-dependency test suite green alongside existing Phase 5 scaffold tests without node_modules, install or build"
    verification:
      - kind: unit
        ref: "node --test tests/phase5-calls-ui.test.mjs (14 pass, 0 fail); node --test tests/phase5-scaffold.test.mjs tests/phase5-calls-ui.test.mjs (41 pass, 0 fail)"
        status: pass
    human_judgment: false

duration: ~23min
completed: 2026-12-20
status: complete
---

# Phase 5 Plan 06: Calls list and Call page — filters, on-demand audio, masked transcript/answers, quoted-vs-published comparison and staff actions Summary

**Pure calls/quote-parity helpers, Suspense-wrapped `/calls` list with all required filters and lightweight RLS pagination, and `/call?id=` page with role-gated on-demand `recording-stream` audio, masked transcript/answers, catalog-version quote comparison, linked ticket/cost and audited `call-review` actions**

## Performance

- **Duration:** ~23 min (approx. 18:39 → 19:02 IST, 2026-12-20)
- **Started:** 2026-12-20T12:39:00Z (estimated)
- **Completed:** 2026-12-20T13:02:07Z
- **Tasks:** 3 completed
- **Files modified:** 5 created, 0 pre-existing files modified

## Accomplishments

- Added pure `src/lib/calls.mjs`: enum arrays matching `OUTPUT_VARIABLE_ENUMS` as sets, 16 ordered `CALL_ANSWER_FIELDS`, frozen `EMPTY_CALL_FILTERS`, `normaliseCallFilters` (trim/cap/validate enum & IST date/boolean parsing/no mutation), `buildCallListQuerySpec` (frozen lightweight column list excluding `transcript`/`variables`, ordered PostgREST predicates, IST day bounds via `istDayRangeUtc`, 50-row `PAGE_SIZE`), `formatExtractedAnswers`, safe `formatTranscriptTurns`, `formatCurrencyINR` and `buildRecordingRequest` (`?call_id=<encoded>` with only `apikey` + `Authorization: Bearer ...` headers; invalid inputs throw `Error('invalid_request')`).
- Added pure `src/lib/quoted-compare.mjs` mirroring `supabase/functions/_shared/quote-check.ts` (`detectQuotedMismatchLocal`), plus `relevantCatalogRows` (case-insensitive brand/series/category OR match, original order, ineligible rows kept, capped at 50) and `comparisonSummary` (`no_quote`/`match`/`mismatch` computed over the FULL catalog for server-scope parity while `rows` is display-filtered, integer `callCatalogVersion`, independent `reviewFlagged`).
- Added `src/app/calls/page.jsx`: Suspense-wrapped `/calls` screen with labelled controls for intent, outcome, product category, brand, in Vizag, sentiment, language, date (IST), transferred and flagged plus Apply/Clear; reads `v_calls_masked` with `buildCallListQuerySpec` predicates, started_at desc ordering, and `.range(from, from + PAGE_SIZE)` fetching 51 rows to derive `hasMore`; Previous/Next pagination; IST `formatIst` timestamps; direct `phone_e164` display (SQL view masking only); table columns and links `/call?id=` and `/contacts?id=`; loading (`role="status"`), error (`role="alert"` + Retry) and empty states; stale-request guard; `useLiveRefresh(client, ['calls'], ...)`; no writes/console/storage/PII logging.
- Added `src/app/call/page.jsx`: Suspense-wrapped `/call?id=<uuid>` page loading one `v_calls_masked` row (including `transcript`) plus linked `tickets` row and `catalog_items` rows; loading/no-id/not-found/error+Retry states; IST header meta with caller (view-masked), contact link, started/ended, duration, direction, cost (`formatCurrencyINR` + billed minutes), catalog version, review flags and archive state; Recording block with staff-only Play/Stop (`buildRecordingRequest` GET with Bearer + apikey -> `.blob()` -> `URL.createObjectURL` in `<audio controls>`, revocation on Stop/unmount/id change, friendly 404/403/generic errors) and viewer disabled button + explanation with no fetch; Transcript as safe React text nodes in a scrollable region; 16-field extracted answers; quoted-vs-published two-panel comparison with Match/Mismatch/No quote, reasons, badges, current-catalog caveat and `quoted_mismatch flagged`; linked ticket `T-0001`; staff actions (hidden for viewers; `can(role,'reviewCalls')`) for outcome correction over `CALL_OUTCOMES` + optional reason, transfer answered Yes/No with `aria-pressed`, star/unstar toggle, all through `invokeDashboardFunction(client, 'call-review', ...)` with reload on success, safe inline errors and `human_override` entries shown with value/previous/reason/by/at in IST.
- Added `tests/phase5-calls-ui.test.mjs` (14 zero-dependency tests): pure calls helpers, quote-check parity across 11 fixtures including full-catalog-outside-filter mismatch cases, relevant rows and comparison summary, module dependency/hygiene checks, and static page contracts for filters/labels/pagination/links/states/Suspense/role gating/audio path/object-URL revoke/actions/no-writes/no-secrets/no-HTML-injection.
- Verification runs: `node --test tests/phase5-calls-ui.test.mjs` -> **14 pass, 0 fail**; `node --test tests/phase5-scaffold.test.mjs tests/phase5-calls-ui.test.mjs` -> **41 pass, 0 fail** (existing scaffold guardrails remain green with no `node_modules`).

## Task Commits

Each task was committed atomically on `main` with exact paths only via `git commit --only`:

1. **Task 1: Pure calls helpers and quoted-vs-published comparator with quote-check parity tests** - `a7983cb` (feat)
2. **Task 2: Calls list page with filters, pagination, states and realtime refresh** - `367bbdc` (feat)
3. **Task 3: Call page with on-demand audio, transcript, quoted comparison and staff actions** - `5ea0c1a` (feat)

**Plan metadata:** `docs(05-06): complete calls and call page ui plan` (this SUMMARY commit; orchestrator owns STATE/ROADMAP/REQUIREMENTS tracking and did not run those commands here)

## Files Created/Modified

- `src/lib/calls.mjs` - Call filter normalisation/predicates, extracted-answer/transcript/INR formatters and recording-stream request builder
- `src/lib/quoted-compare.mjs` - Pure quoted-vs-published comparison mirroring quote-check.ts, relevant catalog row filtering and comparison summary
- `src/app/calls/page.jsx` - Calls list screen with required filters, lightweight RLS query, 50-row pagination, states, links and Realtime refresh
- `src/app/call/page.jsx` - Call page with on-demand role-gated audio, masked transcript/answers, quoted comparison, linked ticket, cost and audited staff actions
- `tests/phase5-calls-ui.test.mjs` - Pure module tests, quote-check parity tests and Calls/Call page static contract tests

## Decisions Made

- **Frozen lightweight list columns:** `CALL_LIST_COLUMNS` is a fixed ordered list excluding `transcript`/`variables`; the Calls list builds `.select(spec.columnList)` and never loads transcript JSON; the Call page loads transcript only for the single selected row.
- **Quote comparison scope:** `comparisonSummary` runs `detectQuotedMismatchLocal` over the full `catalogRows` so status/reason match the Phase 3 server scope; `relevantCatalogRows` only filters displayed rows (capped 50, preserving ineligible rows/flags), and tests cover mismatch rows outside the filtered display list.
- **Independent stored flag:** `reviewFlagged` derives solely from `call.review_flags.includes('quoted_mismatch')` and is surfaced separately from the computed status, keeping a disagreement visible without hiding mismatch.
- **Recording request builder:** `?call_id=<encodeURIComponent(callId)>` with exact `{ apikey, Authorization: 'Bearer ' + token }` headers; trailing url slashes trimmed; blank/invalid inputs throw `Error('invalid_request')`; the page passes the user's session token via v2 `{ data } = await client.auth.getSession(); data?.session?.access_token` and never puts it in the URL or storage.
- **Audio lifecycle:** Staff playback clears any previous object URL, fetches with GET/headers only, creates one object URL from the response blob and revokes it on Stop, on `id` change and in an unmount cleanup effect; viewers see a disabled Play button plus the masked-number explanation and no fetch path is reachable.
- **Role gating mirrors backend:** `can(profile?.role, 'streamAudio')` and `can(profile?.role, 'reviewCalls')` gate UI controls only; `recording-stream` and `call-review` remain the enforcement points. Viewer controls are omitted entirely except the required disabled audio control.
- **Viewer masking is SQL-only:** Both screens read `v_calls_masked`; `phone_e164` renders directly with no React slicing/asterisk logic, and static tests forbid client masking helpers.
- **Calls list pagination/refetch:** Uses `.range(from, from + PAGE_SIZE)` to request 51 rows and derives `hasMore` from `fetched.length > PAGE_SIZE`; stale responses are discarded via a sequence ref; Realtime callbacks trigger a fresh RLS query rather than using payload rows.

## Deviations from Plan

None - plan executed exactly as written. All five plan-specified files were created; no Plan 05-01..05-05 files, migrations, Phase 1-4 source/tests, other Phase 5 plan files or tracking docs were modified. The orchestrator's clarification to keep the recording-stream query parameter `?call_id=<uuid>` was already the plan contract and is honored in both the builder and tests.

## Issues Encountered

- `node --test` emits a benign `MODULE_TYPELESS_PACKAGE_JSON` warning when the test imports the erasable TypeScript `_shared/quote-check.ts` / `agent-variables.ts` modules for parity; tests still load and pass with exit 0 (same existing pattern as Phase 2/3 tests) and no `package.json` type change was made.
- One initial test fixture used a bare number `"100"` with no currency marker, which the shared amount regex intentionally does not extract; the fixture was corrected to `"₹100"` so local/server parity and the expected mismatch assertion both hold.
- One initial static check searched for a plain substring `"import "` which matched a comment in `quoted-compare.mjs`; it now checks for an actual import statement pattern.

## User Setup Required

None - no external service configuration required in this plan. No hosted/Supabase/Sarvam/MCP/network actions, no `npm install`/`npm run build`, and no `.env.local`/credential reads were performed. Hosted deploy, static-export build and browser/audio walkthrough remain in Plan 05-09.

## Next Phase Readiness

- `/calls` and `/call?id=` routes now exist alongside the Today screen for Plan 05-09's static-export build, deep-link smoke and hosted browser walkthrough (admin/manager/agent vs viewer masking, Realtime liveness, and audio Play 404/403/real-WAV behaviour; real playback remains Pending/BLOCKED until recording-stream is deployed with prerequisites and a real Sarvam recording).
- Pure helper/parity contracts (`calls.mjs`, `quoted-compare.mjs`) are ready for any later Contacts/Tickets cross-links; no new dependencies, CSS or layout changes were introduced.
- Orchestrator note: task commits were made interleaved on `main` with parallel 05-07/05-08 executors; only the five 05-06 files plus this SUMMARY were staged/committed by this plan.

## Self-Check: PASSED

- All five created files exist on disk: `src/lib/calls.mjs`, `src/lib/quoted-compare.mjs`, `src/app/calls/page.jsx`, `src/app/call/page.jsx`, `tests/phase5-calls-ui.test.mjs`.
- All three task commits exist as ancestors of HEAD: `a7983cb`, `367bbdc`, `5ea0c1a`.
- `node --test tests/phase5-calls-ui.test.mjs` exits 0 with 14 passing, 0 failing, zero installed dependencies.
- `node --test tests/phase5-scaffold.test.mjs tests/phase5-calls-ui.test.mjs` exits 0 with 41 passing, 0 failing, confirming existing Phase 5 static guardrails stay green.

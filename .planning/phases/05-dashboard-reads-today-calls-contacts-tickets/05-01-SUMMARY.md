---
phase: 05-dashboard-reads-today-calls-contacts-tickets
plan: 01
subsystem: ui
tags: [next.js, react, supabase-js, static-export, rls, ist, realtime, zero-dependency-tests]

requires:
  - phase: 01 Day-0 Setup, Secure Schema & Seed Foundation
    provides: profiles/settings schema, role helpers (is_active_user/current_profile_role), RLS policies and masked views (migrations 002/004/006/007), wallet view
  - phase: 03 Atomic Post-Call Pipeline & Call Recording
    provides: calls.review_flags/visit_planned/transfer_answered/outcome columns, settings.sla_hours/low_balance_amount, masked views as read contract
  - phase: 04 Live Ticket Tool, Hook Shell & Call-Path Safety
    provides: stable Phase 1-4 backend contracts and test suite that this frontend consumes read-only
provides:
  - Host-neutral static Next.js export scaffold (package.json exact pins, next.config.mjs output export + trailingSlash) with no install/build performed yet
  - Dependency-free browser-config.mjs sole browser env reader (two NEXT_PUBLIC names only) re-exported by the single supabase-js browser client factory
  - Pure session.mjs (role capability matrix, sign-in, active-profile check, deferred-auth-event deactivation guard with full timer/listener/subscription cleanup) and dependency-free edge-client.mjs (v2 {data:{session}} token read, Bearer + publishable apikey, sanitised errors)
  - React client session provider, protected shell/nav/sign-out, login route, design tokens/utilities and full Today screen wired to RLS reads, ranked sections, states and single-channel Realtime refresh
  - Pure ist.mjs (deterministic Asia/Kolkata formatting and IST-day UTC ranges), today.mjs (ranked Today view model with conditional low-balance/SLA sections), realtime.mjs (id/status-only signals, debounced, stop-clean) and use-live-refresh.mjs hook cleanup
  - Zero-dependency Node tests (tests/phase5-scaffold.test.mjs, tests/phase5-today.test.mjs) that load with no node_modules
affects: [05-02, 05-03, 05-04, 05-05, 05-06, 05-07, 05-08, 05-09]

actuals:
  tokens: 35712
  tasks: 4
  commits: 4

tech-stack:
  added:
    - "package.json pins only (not installed here): next 16.5.3, react 19.3.1, react-dom 19.3.1, @supabase/supabase-js 2.120.1; zero devDependencies"
  patterns:
    - "Static-export client-only screens: output:'export', trailingSlash:true, pre-rendered routes plus query-string detail views, no Server Actions/cookies/rewrites/headers/ISR/next-image/middleware"
    - "Sole browser env reader in dependency-free browser-config.mjs; supabase-client.mjs only static supabase-js import; edge-client.mjs imports browser-config directly so zero-dep tests never load node_modules"
    - "supabase-js v2 session reads: { data } = await client.auth.getSession(); data?.session?.access_token"
    - "Deferred auth-event guard pattern: onAuthStateChange never calls checkSession synchronously; setTimeout(...,0) with injectable timers cleared in stop()"
    - "Pure view-model/helper layer (ist/today/realtime) testable under node --test with fake clients/timers and no network"
    - "SQL-enforced viewer masking: screens read v_calls_masked/v_followups_masked only; React never masks phone numbers"
    - "Single dashboard-live Realtime channel with four postgres_changes bindings emitting only {table,eventType,id}, debounced refetch via useLiveRefresh cleanup"
    - "Role capability matrix mirrors backend for UX only; real enforcement stays RLS + Edge handlers"

key-files:
  created:
    - package.json
    - next.config.mjs
    - src/lib/browser-config.mjs
    - src/lib/supabase-client.mjs
    - src/lib/session.mjs
    - src/lib/edge-client.mjs
    - src/lib/session-context.jsx
    - src/lib/ist.mjs
    - src/lib/today.mjs
    - src/lib/realtime.mjs
    - src/lib/use-live-refresh.mjs
    - src/app/layout.jsx
    - src/app/globals.css
    - src/app/login/page.jsx
    - src/app/page.jsx
    - tests/phase5-scaffold.test.mjs
    - tests/phase5-today.test.mjs
  modified: []

key-decisions:
  - "browser-config.mjs uses the typeof-process guard plus a try/catch around the two direct NEXT_PUBLIC literals so the module fails safe in non-browser importers while still letting Next inline the two literals at build time."
  - "isSlaConfigured and low_balance threshold/balance parsing tolerate finite numeric strings as well as numbers (PostgREST/jsonb numeric text parity with migration 011's sla_hours -> text numeric check); non-numeric strings, NaN/Infinity, arrays and non-priority keys stay rejected."
  - "missed_lost_calls applies the 7-day lookback to abandoned calls (started_at) and includes scheduled/needs_review missed_call follow-ups regardless of created_at age, matching the UI-SPEC wording and the Today query's unfiltered follow-up fetch."
  - "due_tickets section is present whenever sla_hours is configured (honest empty state when zero tickets are near/past due) and absent entirely when not configured; low_balance section is only present when the threshold is configured and balance <= threshold, while balance/lowBalanceThreshold are still returned for the header."
  - "Today request sequencing uses a useRef counter and a cleanup increment so stale/parallel responses never overwrite newer data; errors collapse to one generic role='alert' state with Retry."

patterns-established:
  - "Zero-dependency test isolation: tested pure modules import only relative .mjs modules; test files import only node:test/assert/fs/path/url plus those pure modules"
  - "Dynamic nav links and class variants stay in static source; all rendering is text nodes (no HTML injection)"
  - "IST-only timestamp rendering through formatIst/formatIstDate; no browser-local formatting"

requirements-completed: [UI-01, UI-02, UI-14]

coverage:
  - id: D1
    description: "Pinned static-export Next.js scaffold (package.json exact deps, next.config.mjs output export + trailingSlash, no unsupported flags)"
    requirement: UI-01
    verification:
      - kind: unit
        ref: "tests/phase5-scaffold.test.mjs#package.json pins exact STACK versions, scripts and has no devDependencies; next.config.mjs configures host-neutral static export without unsupported flags; pure modules imported by zero-dep tests have no framework imports; static-export guardrails hold"
        status: pass
    human_judgment: false
  - id: D2
    description: "Dependency-free browser-config sole env reader, role/session/deactivation guard and v2 token-aware Edge invoke helper"
    requirement: UI-01
    verification:
      - kind: unit
        ref: "tests/phase5-scaffold.test.mjs#browser-config/env allowlist + normaliseBrowserConfig + getBrowserConfig + ROLES/CAPABILITIES + loadOwnProfile + signInWithPassword + checkSession + createSessionGuard + signOut + invokeDashboardFunction"
        status: pass
    human_judgment: false
  - id: D3
    description: "React session provider, protected shell/login/tokens and RLS Today read path"
    requirement: UI-01
    verification:
      - kind: unit
        ref: "tests/phase5-scaffold.test.mjs#React shell files exist and supabase-client is the only static supabase-js import; session-context uses checkSession/createSessionGuard and signs out deactivated users; layout.jsx provides protected shell; globals.css defines tokens; login page assertions"
        status: pass
      - kind: manual_procedural
        ref: "Plan 05-09 local npm install/build/bundle sweep + hosted browser walkthrough (not run in 05-01)"
        status: unknown
    human_judgment: true
    rationale: "This plan intentionally did not run npm install/build or a browser; actual static-export build, env inlining, login/session/deactivation and deep-link behaviour are exercised in Plan 05-09."
  - id: D4
    description: "Pure IST formatters/day ranges, ranked Today view model with conditional low-balance/SLA sections, Realtime signal-only debounced subscription and useLiveRefresh cleanup hook"
    requirement: UI-02
    verification:
      - kind: unit
        ref: "tests/phase5-today.test.mjs#IST formatters; istDayRangeUtc; buildTodayViewModel sections/rules/sorts/low_balance/due_tickets/malformed input; createLiveSubscription channel/bindings/minimisation/debounce/stop; pure libs and use-live-refresh cleanup"
        status: pass
    human_judgment: false
  - id: D5
    description: "Full Today screen wired to tickets/v_calls_masked/v_followups_masked/v_wallet/settings under RLS, ranked section rendering, loading/error/Retry/empty states, IST display and Realtime refresh"
    requirement: UI-14
    verification:
      - kind: unit
        ref: "tests/phase5-scaffold.test.mjs#Today page reads masked views...; Today page builds view model once...; Today page renders loading, error/Retry, empty and low-balance/SLA conditional states accessibly; Today page and globals.css hygiene"
        status: pass
      - kind: manual_procedural
        ref: "Plan 05-09 local build + hosted browser walkthrough (Today ranking, Realtime liveness, viewer masking)"
        status: unknown
    human_judgment: true
    rationale: "Browser rendering, Realtime liveness with a live Supabase project and role-based masking are verified in Plan 05-09's build/hosted checkpoints; 05-01 only has zero-dependency static/pure tests."
  - id: D6
    description: "Zero-dependency test suite stays green alongside existing Phase 1-4 tests without creating node_modules"
    verification:
      - kind: unit
        ref: "node --test tests/phase5-scaffold.test.mjs tests/phase5-today.test.mjs (45 pass, 0 fail); existing phase test files full run 455 pass, 0 fail"
        status: pass
    human_judgment: false

duration: 10min
completed: 2026-12-20
status: complete
---

# Phase 5 Plan 01: Static-export scaffold, dependency-free client/session/edge helpers, login/session shell and Today screen Summary

Static Next.js export scaffold with dependency-free env/session/Edge helpers, deferred-auth deactivation guard, React login/session shell and a fully wired ranked Today screen using IST formatting and signal-only Realtime refresh.

## Performance

- **Duration:** 10 min (17:38:15 → 17:47:40 IST, 2026-12-20)
- **Started:** 2026-12-20T12:08:15Z
- **Completed:** 2026-12-20T12:17:40Z
- **Tasks:** 4 completed
- **Files modified:** 17 created, 0 pre-existing files modified

## Accomplishments

- Added exact pinned `package.json` (next 16.5.3, react 19.3.1, react-dom 19.3.1, @supabase/supabase-js 2.120.1, no devDependencies) and host-neutral static-export `next.config.mjs` (`output: 'export'`, `trailingSlash: true`, unoptimized images, no rewrites/redirects/headers/ISR). No package install or build was run.
- Added dependency-free `src/lib/browser-config.mjs` as the sole browser env reader (only `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, trimmed/validated http(s) URL, fail-safe `missing_config`), re-exported by `src/lib/supabase-client.mjs` (the only static `@supabase/supabase-js` import) and imported directly by `src/lib/edge-client.mjs` so zero-dep Node tests load without `node_modules`.
- Implemented `src/lib/session.mjs` with the exact `ROLES`/`CAPABILITIES` matrix, `signInWithPassword` (credential-safe), `loadOwnProfile` (own-row RLS, active/role/id fail-closed), `checkSession` (v2 `{data:{session}}`), `signOut`, and `createSessionGuard` with 30s interval/focus/visibility listeners, deferred `setTimeout(...,0)` auth-event re-check (no auth-lock deadlock), in-flight coalescing, deactivation sign-out/onDeactivated/channel cleanup and complete `stop()` cleanup.
- Implemented `src/lib/edge-client.mjs` (`invokeDashboardFunction`): name validation, v2 `data?.session?.access_token` read, zero-fetch 401 when absent, POST `/functions/v1/<name>` with `Authorization: Bearer <token>`, `apikey` publishable key and JSON content type, tolerant JSON parse, sanitised `invalid_function`/`missing_config`/`unauthorized`/`network_error`, never returning or logging tokens.
- Added React client shell: `session-context.jsx` provider (`checkSession`/`createSessionGuard`, config error, inactive handling, `removeAllChannels`, sign-in/sign-out), `layout.jsx` protected shell with role-gated nav (`Today`, `Calls`, `Contacts`, `Tickets`), role badge, `Times shown in IST`, Sign out and "Checking session…" gate, `login/page.jsx` labelled email/password form with inactive/error handling and no self-signup, and `globals.css` with all 05-UI-SPEC tokens/utility classes, focus outline and 820px responsive rules.
- Added pure `ist.mjs` (deterministic Asia/Kolkata formatting, invalid `—`, `istDayRangeUtc` with exclusive end and calendar validation), `today.mjs` (ranked 10-section view model: estimate requests, complaints/urgent, 14-day planned visits, due callbacks, 7-day flagged calls, missed/lost calls, possible failed transfers with 30-minute re-ring logic, unanswered questions, conditional low balance, conditional SLA near/past-due tickets), `realtime.mjs` (single `dashboard-live` channel, allowlisted four tables, payload minimised to `{table,eventType,id}`, injectable debounce, stop-once removeChannel) and `use-live-refresh.mjs` (subscribe on mount, stop on unmount).
- Replaced the minimal tracer `src/app/page.jsx` with the full Today screen: parallel RLS reads from `tickets`, `v_calls_masked` (no transcript/variables/phone), `v_followups_masked`, `v_wallet`, `settings`; stale-response sequence guard; single generic error + Retry; `buildTodayViewModel`; sections rendered directly in returned order with counts, descriptions, honest empty state, IST timestamps, links to `/call?id=`, `/contacts?id=`, `/tickets`, low-balance notice only when configured/breached, due/overdue badges only when SLA configured and `due_at` non-null, and Realtime refresh through `useLiveRefresh`.
- Added `tests/phase5-scaffold.test.mjs` (27 tests) and `tests/phase5-today.test.mjs` (18 tests) covering static guardrails, env allowlist, secret-literal scans, role matrix, session/deactivation guard deferred timers/cleanup, edge-client header/token/error contracts, IST boundaries, Today rules/sorts/conditionals/malformed input, Realtime minimisation/debounce/stop and hook cleanup. Combined run: **45 pass, 0 fail**.

## Task Commits

Each task was committed atomically on `main` with exact paths only:

1. **Task 1: Tracer slice — static-export scaffold + dependency-free browser config, session/role guard and Edge invoke contracts with tests** - `293c574` (feat)
2. **Task 2: React shell, browser supabase client, login route, protected nav and minimal RLS Today** - `80c5e1d` (feat)
3. **Task 3: Pure IST, Today ranking and Realtime signal modules with tests** - `78e8925` (feat)
4. **Task 4: Today screen wired to RLS reads, ranked sections, states and Realtime refresh** - `f52c56d` (feat)

**Plan metadata:** `docs(05-01): complete dashboard scaffold shell today plan` (this SUMMARY commit; orchestrator owns STATE/ROADMAP/REQUIREMENTS tracking and did not run those commands here)

## Files Created/Modified

- `package.json` - exact pinned frontend deps and `dev`/`build` scripts, no devDependencies
- `next.config.mjs` - host-neutral static export (`output: 'export'`, `trailingSlash: true`, unoptimized images)
- `src/lib/browser-config.mjs` - sole browser env reader/validator (`getBrowserConfig`, `normaliseBrowserConfig`)
- `src/lib/supabase-client.mjs` - only static `@supabase/supabase-js` import; `createDashboardClient`, re-exports `getBrowserConfig`
- `src/lib/session.mjs` - role matrix, sign-in/session/profile checks, deferred-auth-event deactivation guard
- `src/lib/edge-client.mjs` - dependency-free authenticated Edge Function invoke helper with sanitised errors
- `src/lib/session-context.jsx` - React client session provider/hook
- `src/lib/ist.mjs` - deterministic IST formatters and IST-day UTC range helper
- `src/lib/today.mjs` - pure Today ranked view-model builder
- `src/lib/realtime.mjs` - single-channel signal-only Realtime subscription factory
- `src/lib/use-live-refresh.mjs` - React hook wrapping createLiveSubscription with unmount cleanup
- `src/app/layout.jsx` - protected client shell/nav/role badge/IST label/sign out
- `src/app/globals.css` - 05-UI-SPEC tokens/utility classes, focus outline, responsive rules
- `src/app/login/page.jsx` - labelled email/password sign-in route, inactive handling, no self-signup
- `src/app/page.jsx` - full Today screen wired to RLS reads, ranked sections, states and Realtime refresh
- `tests/phase5-scaffold.test.mjs` - static scaffold/guardrail assertions plus pure browser-config/session/edge-client and shell/Today checks
- `tests/phase5-today.test.mjs` - pure IST/Today/Realtime tests plus hook static checks

## Decisions Made

- **browser-config safety + Next inlining:** `getBrowserConfig` uses the `typeof process` guard and a try/catch around the two direct `process.env.NEXT_PUBLIC_*` literals so it fails safe when `process` is absent, while the literals remain present for Next build-time inlining.
- **Numeric tolerance for SLA/threshold parsing:** `toFiniteNumber` accepts finite numeric strings as well as numbers (parity with migration 011's `sla_hours -> text` numeric regex and PostgREST numeric serialisation); non-numeric strings, NaN/Infinity, arrays and non-priority keys stay rejected.
- **Missed/lost call window:** the 7-day lookback applies to abandoned calls via `started_at`; `missed_call` follow-ups in `scheduled`/`needs_review` are included regardless of `created_at` age, matching UI-SPEC wording and the unfiltered follow-up fetch.
- **Conditional section presence:** `due_tickets` is present whenever `sla_hours` is configured (with honest empty state if zero matching tickets) and absent when not; `low_balance` is present only when configured and `balance <= threshold`, while `balance`/`lowBalanceThreshold` always return for the header display.
- **Stale-load guard:** Today uses a `useRef` request sequence plus cleanup increment so overlapping Realtime-triggered loads or unmount cannot overwrite newer state; errors collapse to a generic `role="alert"` message plus Retry.

## Deviations from Plan

None - plan executed as written. All plan-specified files were created; no existing Phase 1-4 source/tests, frozen migrations 001-012, or other Phase 5 plan files were modified.

## Issues Encountered

None. No `npm install`/`npm run build` was run (Plan 05-09 owns package approval, install, build and hosted checks), and no hosted/Supabase/Sarvam/network actions or `.env.local` reads were performed. The initial Task 3 test run had one test-fixture expectation error (`toISOString()` milliseconds); the test assertion was corrected without changing production code. Full test run at completion: **455 pass, 0 fail** across phase test files present on the branch at run time (Plan 05-01 combined: 45 pass, 0 fail). Parallel `05-02` files/commits were neither staged nor modified by this plan.

## User Setup Required

None - no external service configuration required in this plan. Browser env values (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`) are consumed solely through `browser-config.mjs`; install/build/hosted setup remains in Plan 05-09.

## Next Phase Readiness

- Shared frontend helpers (`ist.mjs`, `session.mjs`, `edge-client.mjs`, `realtime.mjs`, `use-live-refresh.mjs`, `browser-config.mjs`) and `globals.css` utility classes are ready for Plans 05-06..05-08 screens.
- `package.json` pins await Plan 05-09's blocking package-approval gate, local `npm install`/`next build` static-export check and hosted browser walkthrough; no node_modules, lockfile, `.next/` or `out/` were produced here.
- Note for orchestrator: `layout.jsx` nav links `/calls`, `/contacts`, `/tickets` are placeholders until the later Phase 5 UI plans add those routes; they do not affect zero-dependency tests.

## Self-Check: PASSED

- All 17 created files exist on disk (verified with path existence check).
- All 4 task commits exist as ancestors of HEAD: `293c574`, `80c5e1d`, `78e8925`, `f52c56d`.
- `node --test tests/phase5-scaffold.test.mjs tests/phase5-today.test.mjs` exits 0 with 45 passing, 0 failing, zero installed dependencies.
- Existing Phase 1-4 test suite remains green (455 pass, 0 fail across phase test files run).

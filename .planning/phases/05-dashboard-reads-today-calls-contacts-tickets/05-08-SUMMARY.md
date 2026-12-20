---
phase: 05-dashboard-reads-today-calls-contacts-tickets
plan: 08
subsystem: ui
tags: [react, next-static-export, supabase-js, rls, realtime, tickets, validation, zero-dependency-tests]

# Dependency graph
requires:
  - phase: 05-dashboard-reads-today-calls-contacts-tickets (Plan 05-01)
    provides: dashboard session/role context, IST helpers, Edge invoke client, Realtime refresh hook and UI tokens/utility classes
  - phase: 05-dashboard-reads-today-calls-contacts-tickets (Plan 05-04)
    provides: tickets-update Edge handler and migration 013 update_ticket/return_deactivated_assignee_tickets contract (transition graph, estimate close, notifications)
  - phase: 01-day-0-setup-secure-schema-seed-foundation
    provides: tickets/ticket_events/notifications/profiles tables, RLS policies and grants (004/006)
provides:
  - Pure src/lib/tickets.mjs helpers mirroring migration 013 exactly (status/type/priority/outcome constants, ALLOWED_TICKET_TRANSITIONS, allowedNextStatuses, nextStatusOptionsForTicket, validateTicketUpdate with estimate-close rules, ticketNumberLabel, groupTicketsByStatus, filterTicketsByType, estimateTicketDetails, statusLabel, typeLabel, priorityLabel)
  - /tickets client page with Board | List toggle (aria-pressed), type filter, estimate-ticket details, unassigned labels, due-only-when-set IST times, repeat counts and closed outcome/resolution note display
  - Manager/admin-only assignee_deactivated alert strip from notifications plus RLS reads of tickets/profiles with loading/error+Retry/empty states, request-seq guard and useLiveRefresh(['tickets']) refresh
  - Per-ticket TicketActions form hidden for viewer, agent-on-unassigned/other and closed tickets; allowed next statuses, estimate close outcome + required resolution note, optional note, validateTicketUpdate pre-check, single tickets-update invoke with allowlisted patch keys only, disabled-while-saving and mapped safe errors with role=status/role=alert notices
  - Zero-dependency tests in tests/phase5-tickets-ui.test.mjs (18 tests) covering helpers and static page contracts
affects: [05-09]

# Actuals (#2632)
actuals:
  tokens: 15049
  tasks: 3
  commits: 3

# Tech tracking
tech-stack:
  added: []
  patterns:
    - Pure ESM domain helpers mirroring SQL transition/close rules for pre-submit validation while keeping SQL authoritative
    - Client pages read Supabase tables under RLS via supabase-js and send writes only through invokeDashboardFunction('tickets-update', { ticket_id, patch })
    - Manager-only notification queries guarded in both the query branch and render via can(profile?.role, 'readManagerAlerts')
    - Static source-contract tests (zero dependencies, no React/Next import) asserting reads, role guards, allowlisted payload keys and forbidden patterns

key-files:
  created:
    - src/lib/tickets.mjs
    - src/app/tickets/page.jsx
    - tests/phase5-tickets-ui.test.mjs
  modified: []

key-decisions:
  - "src/lib/tickets.mjs mirrors migration 013 update_ticket exactly: open -> in_progress|waiting_customer|resolved, in_progress -> waiting_customer|resolved, waiting_customer -> resolved, resolved -> closed, closed -> none; forward skipping allowed, no backward moves; estimate_request close requires outcome won|lost|no_response plus non-empty trimmed resolution_note and the helper rejects outcome/resolution_note when not closing."
  - "Per-ticket controls are hidden whenever nextStatusOptionsForTicket returns empty (viewer, agent on unassigned/other ticket, closed tickets); agents see controls only for tickets where assigned_to === profile.id, and the patch builder never includes assigned_to, actor or priority."
  - "tickets-update is invoked once per submit with { ticket_id, patch } after validateTicketUpdate succeeds; success requires result.ok and shows role=status 'Ticket updated.' then reloads tickets through RLS, while known error codes map to fixed safe messages shown as role=alert; no direct table writes exist on the page."
  - "notifications are queried only when can(profile?.role, 'readManagerAlerts') with kind='assignee_deactivated' (limit 20), rendered read-only with body + IST time and no dismiss/acknowledge control; agents/viewers do not query the table and RLS remains enforcement."
  - "Board columns follow TICKET_STATUSES flow order with per-status counts and empty placeholders; cards and list rows share the same number/type/priority/status/summary/assignee-or-Unassigned/due-when-set/repeat/estimate-details/outcome/resolution data, with list estimate details rendered inside the Summary cell and due shown as em dash when null."
  - "Request sequencing guards stale loads (including unmount cleanup) and useLiveRefresh(client, ['tickets'], load) triggers debounced RLS refetch without reading Realtime row payloads; all displayed timestamps come from formatIst with a 'Times shown in IST.' note."

patterns-established:
  - "Pure SQL-mirror helper modules keep role/assignee gating and transition/estimate-close validation out of JSX and unit-testable without dependencies"
  - "Pages derive board columns/type filtering/estimate detail extraction from pure helpers instead of inline sorting or transition rules"
  - "Static UI tests pin role guards, query tables/limits, action payload allowlists, error mapping strings, accessible role=status/alert states and absence of direct writes/console/storage/secrets/assignment/search controls"

requirements-completed: [UI-05, TICKET-05, TICKET-08, UI-14]

coverage:
  - id: D1
    description: "Pure ticket helpers: transition map mirror, role/assignee next-status options, estimate-close validator, number/label helpers, board grouping/type filter and estimate detail extraction"
    requirement: "TICKET-05"
    verification:
      - kind: unit
        ref: "tests/phase5-tickets-ui.test.mjs#ticket constants and ALLOWED_TICKET_TRANSITIONS mirror migration 013 exactly"
        status: pass
      - kind: unit
        ref: "tests/phase5-tickets-ui.test.mjs#nextStatusOptionsForTicket encodes role and agent assignment rules"
        status: pass
      - kind: unit
        ref: "tests/phase5-tickets-ui.test.mjs#validateTicketUpdate enforces estimate-ticket close outcome and resolution note rules"
        status: pass
      - kind: unit
        ref: "tests/phase5-tickets-ui.test.mjs#groupTicketsByStatus returns five ordered columns sorted by priority desc then created_at asc then id"
        status: pass
    human_judgment: false
  - id: D2
    description: "Tickets read view: RLS tickets/profiles reads, manager-only assignee_deactivated alert strip, Board | List toggle with type filter, estimate details, unassigned labels, due-when-set IST times, loading/error+Retry/empty states and Realtime refresh"
    requirement: "UI-05"
    verification:
      - kind: unit
        ref: "tests/phase5-tickets-ui.test.mjs#Tickets page reads tickets, profiles and manager-only deactivation alerts under RLS"
        status: pass
      - kind: unit
        ref: "tests/phase5-tickets-ui.test.mjs#Tickets page renders board and list views, type filter, estimate details, manager alerts and states"
        status: pass
      - kind: unit
        ref: "tests/phase5-tickets-ui.test.mjs#Tickets read view stays write-free, read-only-safe and free of logging, storage, secrets, search and assignment controls"
        status: pass
    human_judgment: false
  - id: D3
    description: "Per-ticket transition, estimate-close and note actions: role/assignee gated options, validateTicketUpdate pre-check, single tickets-update invoke with allowlisted patch keys, disabled-while-saving, safe error mapping and status/alert notices in board and list"
    requirement: "UI-05"
    verification:
      - kind: unit
        ref: "tests/phase5-tickets-ui.test.mjs#Tickets actions wire helpers, build allowlisted patches and invoke tickets-update once per submit"
        status: pass
      - kind: unit
        ref: "tests/phase5-tickets-ui.test.mjs#Tickets actions map backend errors to safe messages and render status/alert notices"
        status: pass
      - kind: unit
        ref: "tests/phase5-tickets-ui.test.mjs#Tickets actions avoid direct writes, window dialogs, logging, storage, secrets and assignment/priority payloads"
        status: pass
    human_judgment: false
  - id: D4
    description: "Browser build/render of /tickets, live Supabase RLS reads and hosted deactivation-trigger manager alert walkthrough"
    requirement: "TICKET-08"
    verification: []
    human_judgment: true
    rationale: "Plan 05-08 prohibits npm install/build and hosted/network actions; static source/contract tests pass locally, and the actual static-export build, browser interaction walkthrough and hosted deactivation-trigger verification are explicitly deferred to the Plan 05-09 checkpoint."

# Metrics
duration: 15min
completed: 2026-12-20
status: complete
---

# Phase 5 Plan 08: Tickets Board/List, Transitions, Estimate Close & Manager Alerts UI Summary

**Pure migration-013-mirroring ticket helpers plus the `/tickets` Board/List screen with type filter, estimate details, manager deactivation alerts and role/assignee-gated `tickets-update` transition, estimate-close and note actions**

## Performance

- **Duration:** 15min
- **Started:** 2026-12-20T12:43:00Z
- **Completed:** 2026-12-20T12:58:00Z
- **Tasks:** 3
- **Files modified:** 3 created

## Accomplishments
- `src/lib/tickets.mjs` exports the exact constants and helpers: `TICKET_STATUSES`, `TICKET_TYPES`, `TICKET_PRIORITIES`, `ESTIMATE_OUTCOMES`, `ALLOWED_TICKET_TRANSITIONS` (open→in_progress/waiting_customer/resolved, in_progress→waiting_customer/resolved, waiting_customer→resolved, resolved→closed, closed→[]), `allowedNextStatuses` (fresh copy, invalid→[]), `nextStatusOptionsForTicket` (admin/manager any ticket, agent only when `assigned_to === profile.id`, viewer/invalid/closed→[]), `validateTicketUpdate` (allowlisted keys `status, outcome, resolution_note, note`; forward-skipping transitions; estimate close requires won/lost/no_response + trimmed resolution note; bounded note/resolution note; outcome/resolution rejected when not closing; no input mutation), `ticketNumberLabel` (`T-0001` or `T-—`), `groupTicketsByStatus` (flow order; priority desc then created_at asc then id), `filterTicketsByType` (copy for empty/all; exact match), `estimateTicketDetails` (canonical + fallback keys trimmed or `—`), `statusLabel`, `typeLabel` and optional `priorityLabel`.
- `src/app/tickets/page.jsx` reads `tickets` (full allowlisted column set incl. `details`, `assigned_to`, `outcome`, `resolution_note`, `repeat_count`, limit 500), `profiles` (`id, full_name, role, active`) and only for `can(profile?.role, 'readManagerAlerts')` the recent `notifications` rows with `kind='assignee_deactivated'` (limit 20); it shows loading `role=status`, error `role=alert` + Retry, empty `No tickets yet.` / `No tickets of this type.`, request-sequence guard, Realtime refresh via `useLiveRefresh(client, ['tickets'], load)` and 'Times shown in IST.'.
- Both views render `T-0001`, type label, priority pill, status pill, summary, assignee or `Unassigned`, due only when `due_at` is non-null (`Due {formatIst(...)}`), repeat count when >0, estimate details labelled Name/Place/In Vizag/Requirements/Estimate wanted and closed outcome/resolution note when present; the manager alert strip lists body + IST time with no dismiss/acknowledge control.
- `TicketActions` (rendered in board cards and list rows) is hidden when `nextStatusOptionsForTicket` is empty, offers only allowed next statuses, shows Outcome (won/lost/no_response) + required Resolution note when closing an estimate ticket, always allows optional Note, validates via `validateTicketUpdate` before any call, invokes `invokeDashboardFunction(client, 'tickets-update', { ticket_id, patch })` exactly once with allowlisted keys only, disables while saving, maps `forbidden`/`invalid_ticket_transition`/`invalid_ticket_close`/`ticket_not_found`/invalid codes to fixed safe messages, shows `role=status` success/`role=alert` errors and reloads tickets through RLS.
- `tests/phase5-tickets-ui.test.mjs` runs 18 zero-dependency tests (12 pure helper tests + 6 static page-contract tests) with synthetic fixtures only; no network, database, credentials or env-file reads.

## Task Commits

Each task was committed atomically (exact paths only via `git commit --only`):

1. **Task 1: Pure ticket helpers: status flow, role/assignee next-status options, estimate-close validation, grouping/filter and detail extractor** - `449c856` (feat)
2. **Task 2: Tickets page read view: board and list, type filter, estimate details, unassigned labels, manager alert strip and states** - `c2a8881` (feat)
3. **Task 3: Tickets per-ticket actions: status transitions, estimate close outcome+note and optional note via tickets-update** - `e159f82` (feat)

**Plan metadata:** docs(05-08): complete tickets board ui plan (this SUMMARY commit)

## Files Created/Modified
- `src/lib/tickets.mjs` - Pure ticket constants, migration-013-mirrored transition map, role/assignee next-status options, estimate-close/note/patch validator, number/label helpers, board grouping/type filter and estimate detail extractor
- `src/app/tickets/page.jsx` - `/tickets` client screen: Board | List toggle, type filter, estimate details, unassigned labels, manager `assignee_deactivated` alert strip, loading/error+Retry/empty states, Realtime refresh and per-ticket `TicketActions` wired to `tickets-update`
- `tests/phase5-tickets-ui.test.mjs` - Zero-dependency pure helper unit tests and static page contract/hygiene assertions

## Decisions Made
- Transition and estimate-close validation mirrors migration 013 SQL verbatim in `tickets.mjs`; the UI validates before calling `tickets-update` while the SQL function remains authoritative for transitions, estimate close, agent-assignment restriction and ticket_events/audit.
- `TicketActions` renders only when `nextStatusOptionsForTicket` returns options; patch construction is keyed solely to `status`, `outcome`, `resolution_note` and `note`, so viewer/agent-unassigned/closed states never expose controls and no `assigned_to`/actor/priority can be submitted.
- Manager alerts query and strip are both gated on `can(profile?.role, 'readManagerAlerts')`; alert rows are display-only (body + IST timestamp, no acknowledgement/dismiss or notification sending).
- List view keeps the same fields as board cards, shows estimate details inside the Summary cell and displays `—` for absent due/outcome cells while board cards render `Due {formatIst(due_at)}` only when `due_at` is non-null.
- Page-level notices use `.notice-ok` `role=status` and `.notice-error` `role=alert`; the action component clears the opposing page message when showing success or failure and reloads tickets through RLS on success.

## Deviations from Plan

1. **Minor import omission (Task 2/3):** the plan action listed importing `Link` from `next/link` and `allowedNextStatuses`; the page has no outbound link and consumes allowed transitions through `nextStatusOptionsForTicket`, so unused imports were omitted to keep source clean. No behavior change.
2. **Added optional helper + extra validation message (Task 1):** exported optional `priorityLabel` as allowed by the plan; non-text `resolution_note` input returns `Resolution note must be text.` (the plan specified no message for that branch; the length/estimate-close messages are exactly as specified).
3. **Styling composition:** notices use `className="notice notice-warn"`, `"notice notice-ok"`, `"notice notice-error"` combining the shared `.notice` base with the color classes already defined in `globals.css`; no CSS was modified.

**Total deviations:** 3 minor, no scope or behavior impact.
**Impact on plan:** All task actions, must-haves, prohibitions and threat-model mitigations are met; only the three plan-listed files were created.

## Issues Encountered
- Parallel Plans 05-06/05-07 and the 05-05 completion/other Phase 5 work committed to the shared `main` working tree between this plan's reading/commits; each 05-08 commit used `git add -- <exact paths>` (first new files) and `git commit --only <exact paths>`, leaving other plans' files untouched. HISTORY: `449c856` -> `c2a8881` -> `e159f82` remain ancestors of HEAD.
- No contract mismatches were discovered against migration 013's `update_ticket`/deactivation trigger/notifications shape, `tickets-handler.ts`/`tickets-update`, the Plan 05-01 libs (`session.mjs`, `edge-client.mjs`, `ist.mjs`, `use-live-refresh.mjs`, `session-context.jsx`) or the 05-UI-SPEC.

## User Setup Required
None - no new external service configuration, secrets, dependencies or build-config changes in this plan. Plan 05-09 still owns the deployment/browser checkpoint (static build verification, hosted RLS/Realtime checks and hosted deactivation-trigger manager-alert walkthrough). No hosted/Supabase/Sarvam/MCP/network actions, `npm install` or `npm run build` were run in this plan.

## Next Phase Readiness
- `/tickets` is implemented as a static client route using existing 05-01 layout/nav (`/tickets` placeholder link now resolves to the page) and existing globals.css utilities; Plan 05-09 can run the browser walkthrough for Board/List toggle, type filter, estimate details, viewer vs agent vs manager action visibility, estimate close outcome/note enforcement, note-only update, error mapping and manager alert strip after deactivation.
- Browser-level build/render and hosted deactivation-trigger verification remain intentionally unverified here (no fabricated hosted results); static source/contract tests and pure helper tests are green (`node --test tests/phase5-tickets-ui.test.mjs` -> 18 pass, 0 fail; `node --test tests/phase5-scaffold.test.mjs` -> 27 pass, 0 fail).
- STATE/ROADMAP/REQUIREMENTS tracking commands were intentionally not run by this executor (orchestrator owns tracking).

## Self-Check: PASSED

- FOUND: src/lib/tickets.mjs
- FOUND: src/app/tickets/page.jsx
- FOUND: tests/phase5-tickets-ui.test.mjs
- FOUND: 449c856
- FOUND: c2a8881
- FOUND: e159f82
- `node --test tests/phase5-tickets-ui.test.mjs` -> 18 pass, 0 fail, 0 skipped
- `node --test tests/phase5-scaffold.test.mjs` -> 27 pass, 0 fail, 0 skipped

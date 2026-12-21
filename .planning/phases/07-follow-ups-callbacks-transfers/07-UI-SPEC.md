# Phase 7 UI Specification Extension â€” Follow-ups, Callbacks & Transfers

**Scope:** Phase 7 extends the existing static Next.js dashboard with the Follow-ups work screen
(UI-06, FOLLOW-01/02/04/05/06) and admin/manager transfer gate controls. It extends the live
Harbour design baseline (`src/app/globals.css`, `src/app/layout.jsx`,
`.planning/design/ui-ux-redesign/UI-UX-REDESIGN-SPEC.md`) and the Phase 6 UI extension
(`.planning/phases/06-editors-knowledge-publish-guarded-release/06-UI-SPEC.md`) without
inventing a new theme, adding dependencies, or changing Phase 5/6 routes, tests or contracts.

**Fixed constraints (inherited from Phases 5/6)**
- Static Next.js export (`output: 'export'`, `trailingSlash: true`), pinned packages only
  (`next` 16.5.3, `react` 19.3.1, `react-dom` 19.3.1, `@supabase/supabase-js` 2.120.1), zero
  new dependencies/devDependencies, zero external fonts/CDNs. No Server Actions, no
  `cookies()`/`headers()`, no rewrites/redirects/headers config, no ISR, no `next/image`, no
  dynamic route params, no chart/editor libraries.
- Before writing or editing any Next.js file, read the relevant local guide under
  `node_modules/next/dist/docs/` (AGENTS.md: this is not the Next.js from training data) and
  heed deprecation notices. Do not add unsupported APIs.
- Every screen is a client component (`'use client'`). Reads use `supabase-js` under RLS.
  Follow-ups and contacts always read the `v_*_masked` views so viewers receive SQL-masked
  phone numbers and staff receive full values from the same query path; the browser never
  masks phone numbers itself. Names come from `v_contacts_masked` per row by `contact_id`.
- Every write goes through an Edge Function via `invokeDashboardFunction()`
  (`src/lib/edge-client.mjs`), which sends the user Bearer token + publishable `apikey`.
  Pages never call `.insert()`, `.update()`, `.delete()`, `.upsert()` or `.rpc()`.
- Only `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` exist in browser
  env; `src/lib/browser-config.mjs` remains the sole env reader. Service-role/Sarvam keys never
  appear in browser source, bundle or config.
- Times are stored UTC and rendered in IST via `src/lib/ist.mjs`; every screen shows
  "Times shown in IST". Never use browser timezone for labels. The only client-side IST
  conversion is the set-time form input (`YYYY-MM-DDTHH:MM` interpreted as IST, converted with
  a fixed +05:30 offset by a pure helper in `src/lib/followups.mjs`).
- Text-node rendering only; no HTML injection; no `console` logging of rows/tokens/secrets; no
  transcripts/audio/passwords in localStorage/sessionStorage.

## Route and navigation

| Route | Screen | Read data (RLS) | Writes (`invokeDashboardFunction`) | Roles |
|---|---|---|---|---|
| `/followups` | Follow-ups work screen + callback/transfer gate status + admin/manager transfer controls | `v_followups_masked` (allowlisted columns incl. `requested_due_at`, `auto_prepared_at`, `last_attempt_id`, `last_attempt_at`, `last_error_code`, `result_outcome`), `v_contacts_masked` (`id`, `name`, `phone_e164`), `profiles` (`id`, `full_name`, `role`, `active`), `settings` callback gate columns + `transfer_enabled` for all active roles (restricted transfer columns are not selectable from base settings), and admin/manager only `v_transfer_settings_admin` (`id`, `transfer_enabled`, `transfer_number`, `transfer_start`, `transfer_end`, `transfer_days`, `large_order_rule_confirmed`) | `followups-create` (not required by the screen UI), `followups-update` (`snooze`/`set_time`/`reassign`/`close`), `followups-call` (`call_now`/`record_result`) admin/manager/agent; `transfer-settings-update` admin/manager only | Read: all active (viewer masked phone, read-only). Actions: admin, manager, agent. Transfer settings: admin, manager via gated view + Edge only. Viewer/agent get zero rows from `v_transfer_settings_admin` and no permission on restricted base settings columns. |

**Navigation (`src/app/layout.jsx`, additive only):** add `Follow-ups` (`/followups`) after
`Tickets` to the always-visible items for all active roles, plus an icon entry keyed
`follow-ups` in `ICON_PATHS` (current `NavIcon` looks up `item.label.toLowerCase()`). Preserve
all Phase 5 links (`/`, `/calls`, `/contacts`, `/tickets`), the Phase 6 editor links added by
Plan 06-09 (`/catalog`, `/branches`, `/staff-hours`, `/agent`, admin/manager `/publish`,
`/settings`), the shell/session behavior, role badge, IST label and sign-out. Follow-ups could
be placed before Catalog or after Tickets; keep every existing entry intact.

**Today actions (FOLLOW-05 "from Today and Follow-ups"):** `src/app/page.jsx` is extended
additively to expose the same role-gated compact follow-up actions on its callbacks-due and
missed/lost follow-up items (actual Phase 5 `today.mjs` projection: `kind: 'followup'`, with
`source: 'missed_call'` on missed rows and no `status` field; each item has an `id`), using a
new shared client component `src/components/FollowupActions.jsx` that is also used by
`/followups`. Today keeps every existing Phase 5 behavior intact: the same reads (`tickets`,
`v_calls_masked`, `v_followups_masked` lightweight select, `v_wallet`, `settings` select
`sla_hours, low_balance_amount`), `buildTodayViewModel`, `fetchAllRows`, `useLiveRefresh` on
all four tables, sections/order/KPIs, loading/error/Retry/empty/low-balance/SLA states, and
no inline `.sort`/`.reverse`, no `phone` text, no `.from('contacts')`, no console/storage/env/
direct writes. Staff see Call now, snooze, set time, reassign and close on follow-up items
(Record result controls are conditional on callback + `status === 'dialing'`, which Today's
Phase 5 projection does not list) with the same validators, Edge payloads, manual-default
notice and role gating as `/followups`; viewers see no action controls. `FollowupActions`
never gates the five core actions on `followup.kind` or `followup.status` (only on
`canActOnFollowups(profile.role)` and a valid `followup.id`) so Today's projected item shape
works unchanged.
`FollowupActions` accepts optional preloaded gate `settings`/`profiles` (used by `/followups`)
and otherwise lazily reads only allowlisted callback-gate settings columns and active profiles
under RLS (used by Today). A Today callback/missed item action reloads Today via the existing
`load` callback.

**Deferred / not on this screen:** SMS/WhatsApp messaging, a notification inbox/email delivery
(Phase 8), billing/Reports (Phase 8), creating arbitrary new follow-ups from a form,
editing callback rules (remains on `/settings`; Phase 7 does not duplicate `settings-update`),
editing staff rota/hours (remains `/staff-hours`), automatic outbound-result ingestion
(Phase 7 result capture is staff-triggered; Phase 8 analytics/reconcile could later automate
but is not implemented or claimed here).

## Capability matrix (mirrors `src/lib/followups.mjs`; SQL + Edge handlers remain authoritative)

| Capability | admin | manager | agent | viewer |
|---|---|---|---|---|
| View Follow-ups screen, masked/full phone via view, gate status | yes | yes | yes | yes (masked phone, no action controls) |
| Call now, snooze, set time, reassign, close, record callback result | yes | yes | yes | no |
| View/edit transfer gate panel (`transfer-settings-update`) | yes | yes | no (read-only enabled/off status only) | no |
| Edit callback auto rules | use `/settings` (Phase 6) | use `/settings` | no | no |

Server roles: `followups-create`, `followups-update`, `followups-call` allow `admin`,
`manager`, `agent` (viewer 403); `transfer-settings-update` allows `admin`, `manager` only
(agent/viewer 403). RLS base writes on `followups` stay manager-only in 006; the Edge RPCs are
the actor-checked write path. UI hides controls from roles that cannot use them; never relies
on UI hiding for security.

## Screen contract (`/followups`)

### Header and gate notices
- `h1` "Follow-ups", subtitle "Callbacks, messages and missed calls. Work each follow-up or
  let automatic callbacks run only when the gate is complete." Show "Times shown in IST".
- **Automatic callbacks notice** (all active roles, `.notice` / `.notice-warn`):
  - Gate closed (auto off, or callback hours/days/attempts/gap/horizon incomplete): explicit
    notice "Automatic callbacks are off â€” every callback is a manual staff task. The agent
    promises no time and nobody is dialled automatically." Show which gate fields are missing
    by name only (e.g. `callback_start`, `callback_end`, `callback_days`,
    `callback_max_attempts`, `callback_gap_minutes`, `callback_max_days_ahead`).
  - Gate open: "Automatic callbacks are on â€” callbacks are dialled only inside the callback
    window, at least 5 minutes ahead and within the configured horizon; do-not-call, wallet
    and open-call checks still apply." Show configured window summary in IST when present.
  - Admin/manager see a link to `/settings` "Callback rules are managed in Settings"; for
    agent/viewer show plain text only, no link to a hidden route.
- **Transfers status**: all active roles see whether transfers are off/on (from
  `settings.transfer_enabled`); admin/manager also see the transfer controls panel below.
  Note: "Transfers need a destination number, transfer hours/days and someone available; with
  the start hook in full mode the rota picks the destination. Price, address, estimate and
  visit callers are never transferred."

### Filters and list
- Filter controls in a `.card`/`.toolbar`: Kind (`All`, `Callback`, `Message`, `Missed call`,
  `Manual`), Status (`Open` default, `All`, plus exact statuses `scheduled`, `dialing`,
  `done`, `missed`, `needs_review`, `superseded`, `cancelled`), Mode (`All`, `Manual`, `Auto`),
  and a "Refresh" button. Filters use pure helpers from `src/lib/followups.mjs`.
- Default view shows open follow-ups (`scheduled`, `dialing`, `needs_review`, `missed`) sorted
  by due time ascending with overdue first and no-time rows last, then newest first. KPI/stat
  cards (`.kpi-grid` / `.stat-card`) show counts: open callbacks, open messages, missed calls,
  overdue, needs a time, auto-gated-on count.
- Each row/card (`.queue-card` or `.table-wrap` table, responsive to cards on mobile) shows:
  - Kind label and status pill (text label always present, not color-only), e.g. `Scheduled`,
    `Dialing`, `Done`, `Missed`, `Needs review`, `Superseded`, `Cancelled`.
  - Mode: effective mode label from `effectiveModeLabel(row, settings)` â€” `Manual` when
    `mode !== 'auto'` or the automatic gate is closed, otherwise `Auto`. When a row is `auto`
    but the gate is currently closed, show `Manual (auto off)` so staff never believe an
    automatic call will happen.
  - Requested time: `due_at` formatted IST (with an "Overdue" pill when open and past due), or
    "No time set" when null. If `adjusted` is true show "Adjusted" pill plus original
    `requested_due_at` IST when present ("Requested for â€¦"). `requested_text` is always shown
    verbatim when present, labelled "Caller asked for" / "Requested".
  - Attempts (`attempts`), assignee full name or "Unassigned" (from `profiles`), note when
    present, contact link (`/contacts?id=<contact_id>`) with contact name and phone from
    `v_contacts_masked` (viewer sees masked value from the view; never re-mask in React), ticket
    link to `/tickets` when `ticket_id`, source call link `/call?id=<source_call_id>` when
    present, done call link `/call?id=<done_call_id>` when present.
  - Viewer rows show no action controls; a plain "Viewer read-only" hint appears in the header.
    Agent rows omit the admin/manager transfer controls panel; admin/manager rows include it.

### Row actions (admin/manager/agent only; viewer sees none)
Every action disables its controls while saving, shows inline `role="alert"` errors (safe mapped
messages, never raw error text/PII/phone) and `role="status"` success text, and reloads rows via
RLS after the Edge call completes. No action deletes rows; closing updates status and preserves
history.
- **Call now**: confirmation checkbox/prompt "Place an outbound callback call now?" then
  `invokeDashboardFunction(client, 'followups-call', { followup_id, action: 'call_now' })`.
  On `provider_not_configured` show honestly "Calling is not configured or the provider is not
  ready â€” no call was placed." On `contact_not_callable` show "This contact cannot be called
  (do-not-call/blocked)." On `followup_dialing` show "This follow-up is already dialing."
- **Snooze**: number input in minutes (1..1440, default quick options 15/30/60) validated by
  `validateSnoozeMinutes`; invokes `followups-update` with
  `{ followup_id, action: 'snooze', patch: { minutes } }`.
- **Set time**: `datetime-local` input labelled "Set time (IST)" converted by
  `setTimeInputToIsoUtc` (it returns `{ ok: true, iso }` or `{ ok: false, error:
  'invalid_time' }`; reject empty/invalid dates);
  invokes `followups-update` with `{ followup_id, action: 'set_time', patch: { due_at } }`.
- **Reassign**: select of active profiles from `profiles` (label full name or role; option
  "Unassigned"), invokes `followups-update` with
  `{ followup_id, action: 'reassign', patch: { assigned_to: idOrNull } }`.
- **Close**: optional note input (trimmed at most 500 chars, validated by
  `validateCloseNote`) + confirmation "Close as done?", invokes `followups-update` with
  `{ followup_id, action: 'close', patch: note ? { note } : {} }`.
- **Record callback result** (only on rows with `kind === 'callback'` and
  `status === 'dialing'`, so on `/followups`; Today's Phase 5 projection only lists
  `scheduled`/`needs_review` follow-ups and never `dialing`, so this control is not offered
  there): explicitly labelled
  "Record callback result" with "Connected" and "Not connected" buttons. Outcome select (call
  outcome values from `src/lib/calls.mjs` `CALL_OUTCOMES`) appears and is sent only when
  Connected is chosen; optional note input allowed. Invokes
  `invokeDashboardFunction(client, 'followups-call', { followup_id, action: 'record_result',
  connected, outcome?, note? })`. Connected marks the follow-up done, persists
  `result_outcome`, updates the linked ticket (first response, open to in_progress, ticket
  detail `last_callback_outcome` and a `callback_result` ticket event with the outcome enum;
  note text is never placed in events/audit), and refreshes; Not connected retries after the
  gap up to the configured maximum then marks missed with a staff notification. Copy states
  plainly: "Automatic retries happen only when the provider dispatch fails. Once a call is
  placed, staff record Connected or Not connected; there is no automatic outbound result
  callback." Errors map safely; no outcome is sent with Not connected.

### Admin/manager transfer controls panel
- Rendered only when `canManageTransferSettings(profile.role)` is true; reads the restricted
  transfer columns (`transfer_enabled`, `transfer_number`, `transfer_start`, `transfer_end`,
  `transfer_days`, `large_order_rule_confirmed`) ONLY for admin/manager from the owner-gated
  view `v_transfer_settings_admin` (base `settings` select for all roles excludes the five
  restricted columns; the data layer revokes base column SELECT from authenticated and the
  view returns zero rows for agent/viewer). Uses `validateTransferSettingsForm` client-side and invokes
  `invokeDashboardFunction(client, 'transfer-settings-update', { patch })` after the form
  validates; disables while saving; shows inline `role="alert"` errors and `role="status"`
  success; reloads settings via RLS.
- Fields: `transfer_enabled` checkbox (default off; note enabling requires destination number,
  transfer start/end times and at least one day â€” server re-validates); destination number
  (E.164, e.g. `+91â€¦`); transfer start/end time inputs (`HH:MM`, IST); transfer days Sun..Sat
  checkboxes (0..6); `large_order_rule_confirmed` checkbox (default false; gates large or
  contractor order transfers per the transfer table). Copy states: transfers stay off until the
  client supplies destination and hours; hook-off transfers use one fixed destination and the
  knowledge text states suggested hours at the next publish; hook-full uses the rota when
  someone is available; outside hours or no number the agent takes a message, creates a ticket
  and promises no time; price/address/estimate/visit callers are never transferred; changes
  apply to new calls/knowledge publish and are logged. A link to `/staff-hours` says the rota
  and "who would a transfer go to now" panel is managed there. Keep the form honest: never
  fabricate a verified provider transfer result.

### States, accessibility, responsive, Realtime
- Loading state `role="status"` `aria-live="polite"`; error state `role="alert"` with a Retry
  button; honest empty states per filter ("No follow-ups match these filters." / "Nothing
  waiting right now."); success notices `role="status"`. Never show fake rows or counts.
- Semantic headings (`h1` per page, `h2` per section), `<label htmlFor>` for every control,
  keyboard-reachable buttons, visible focus, tables use `<th scope>`, accessible names on
  confirmation controls, status text always paired with color.
- Responsive reuse of existing Harbour classes and tokens: `.page`, `.page-head`,
  `.page-head-row`, `.page-subtitle`, `.card`, `.card-head`, `.kpi-grid`, `.stat-card`,
  `.queue-card`, `.queue-item`, `.table-wrap`, `.notice`, `.notice-warn`, `.notice-error`,
  `.notice-ok`, `.pill`, `.btn`, `.btn-primary`, `.btn-secondary`, `.btn-ghost`, `.input`,
  `.select`, `.textarea`, `.field`, `.label`, `.row`, `.stack`, `.inline-actions`, `.muted`,
  `.small`, `.mono`, `.numeric`. No new theme, no external assets/fonts, no CSS framework.
- Realtime: `useLiveRefresh(client, ['followups'], load)` opens the existing single
  `dashboard-live` channel with the `followups` table only; callback receives signal ids only
  and triggers a debounced RLS refetch. Viewer traffic receives no base `followups` rows
  (006 RLS excludes viewers) so the page also offers a manual Refresh button; do not claim
  viewer live updates.
- No page imports `@supabase/supabase-js` directly; only existing client/session modules.
  Pure helpers live in `src/lib/followups.mjs` with no React/Node/Next/env imports so
  zero-dependency Node tests load them directly.

## Static test expectations (`tests/phase7-followups-ui.test.mjs`, `tests/phase7-ui-helpers.test.mjs`)
Zero-dependency `node:test`; assert pure helper behavior (gate status, filtering/sorting,
overdue/effective mode labels, IST set-time conversion, snooze/close validation, outcome only
with connected, transfer form validation, action body builders, safe error mapping); static
source assertions for layout nav preservation + Follow-ups link/icon, masked-view reads with
allowlisted columns, base settings select excluding restricted transfer columns and admin-only
`v_transfer_settings_admin` read, role gating for actions/transfer panel/viewer read-only, gate
notices, all action controls and exact Edge names/bodies, Record result outcome/not-connected
semantics and staff-driven result copy, confirmation/loading/error/success/empty states, IST
usage, Harbour class reuse, Realtime table allowlist, Today additive integration
(`FollowupActions` used on Today callback/missed items; existing Phase 5 Today reads/settings
select/sections/no phone/no `.from('contacts')`/no `.sort`/Realtime/paging/hygiene preserved)
and Phase 5/6 layout tests green, no direct write/RPC tokens, no
console/localStorage/sessionStorage/`dangerouslySetInnerHTML`/`process.env`/`next/image`,
no new dependencies, package.json still the four pins, no Next unsupported features. Browser
rendering, role walkthrough and hosted checks are recorded honestly at the final Phase 7
blocking checkpoint.

# Phase 5 UI Specification — Dashboard Reads (Today, Calls, Contacts, Tickets)

**Scope:** Phase 5 is the first dashboard UI phase (`**UI hint**: yes`). This spec is the
design contract consumed by Plans 05-01 and 05-06..05-08. It adds no scope beyond
UI-01, UI-02, UI-03, UI-04, UI-05, UI-14, PRIV-02, PRIV-05, CALLER-06, TICKET-05,
TICKET-08.

**Fixed constraints**
- Static Next.js export (`output: 'export'`, pinned `next@16.5.3`, `react@19.3.1`,
  `react-dom@19.3.1`, `@supabase/supabase-js@2.120.1`), host-neutral `out/` deployed on
  Vercel Hobby (accepted licence-risk deviation AR-2 / OPS-06) or any static host.
- No Server Actions (`'use server'`), no `cookies()`/`headers()` server reads, no
  `rewrites`/`redirects`/`headers` config, no ISR/revalidation, no default `next/image`
  loader (no `next/image` usage at all), no middleware auth, no chart library, no new UI
  dependencies beyond the four pinned packages.
- Every screen is a client component. Reads use `supabase-js` under RLS — contacts, calls
  and follow-ups always read the `v_*_masked` views so viewers receive SQL-masked phone
  numbers and staff roles receive full values from the same query path. The frontend never
  masks phone numbers itself and never relies on React for privacy.
- Every write goes through an Edge Function via `invokeDashboardFunction()` (Bearer user
  token, `apikey` publishable key); no page performs `.insert()`, `.update()`,
  `.delete()`, `.upsert()` or `.rpc()` on a table.
- Only `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` exist in
  browser build env. `SUPABASE_SERVICE_ROLE_KEY`, `SARVAM_API_KEY`, `TOOL_SECRET`,
  `CRON_SECRET` and the webhook signing secret never appear in browser source, the
  bundle or build config.
- All times are stored UTC and rendered in IST through `src/lib/ist.mjs` (`Asia/Kolkata`,
  explicit `IST` suffix, never the browser timezone). Labels say "Times shown in IST".
- Deep links use pre-rendered routes only; detail views use query strings so no dynamic
  route needs `generateStaticParams` and no host rewrite is required:
  `/login`, `/` (Today), `/calls`, `/call?id=<call_uuid>`, `/contacts` (recent list),
  `/contacts?id=<contact_uuid>`, `/tickets`. `trailingSlash: true` produces directory
  `index.html` files for any static host.

## Routes & screens (Phase 5 only)

| Route | Screen | Data | Phase 5 actions |
|---|---|---|---|
| `/login` | Email + password sign-in (Supabase Auth; no self-signup) | `auth.signInWithPassword`, own profile active check | Sign in, sign out |
| `/` | Today — first screen after sign-in | `tickets`, `v_calls_masked` (lightweight columns only), `v_followups_masked`, `v_wallet`, `settings(sla_hours, low_balance_amount)` | Read-only links; Realtime refresh |
| `/calls` | Calls list with filters + pagination | `v_calls_masked` list columns (no `transcript`, no `variables`), 50/page | Read; Realtime refresh; link to call/contact |
| `/call?id=` | Call page | `v_calls_masked` single row (incl. `transcript`), linked `tickets` row, `catalog_items` publishable rows | Play audio on demand, correct outcome, transfer answered yes/no, star/unstar |
| `/contacts` | Recent contacts entry list (`v_contacts_masked`, 25 latest by `last_call_at`) | `v_contacts_masked` | Read; link to profile |
| `/contacts?id=` | Contact profile, timeline, score and why | `v_contacts_masked`, `v_calls_masked`, `tickets`, `contact_notes`, `v_followups_masked`; managers may read `audit_log` for the latest score-lock reason | Edit name/email/language/aliases/tags/VIP (admin/manager), block/unblock with reason (admin/manager), add note (admin/manager/agent), lock/unlock score with reason (admin/manager), erase contact (admin/manager) |
| `/tickets` | Ticket board (status columns) + list toggle, type filter | `tickets`, `profiles(full_name)` for assignee labels, manager-only `notifications(kind='assignee_deactivated')` | Move status along the flow; close estimate ticket with won/lost/no_response + resolution note; add optional note |

**Deferred screens (explicitly out of Phase 5):** Follow-ups work screen and Call now /
snooze / set-time / reassign / close (UI-06 Phase 7); Catalog, Branches, Staff & hours,
Agent, Settings editors (UI-07..UI-10, UI-13 Phase 6); Billing and Reports (UI-11,
UI-12 Phase 8); advanced contacts search/filters, contacts merge UI, ticket assignment /
reassign controls, notification inbox/email delivery, audio archive controls (later
phases/Phase 8). `/tickets` displays assignee or "Unassigned" but offers no assign control.

## Visual tokens (`src/app/globals.css`)

No external fonts, CDNs or CSS frameworks. System font stack
`-apple-system, Segoe UI, Roboto, Noto Sans, sans-serif`; base 15px/1.5; monospace for
numbers/IDs (`ui-monospace, Consolas, monospace`).

| Token | Value | Use |
|---|---|---|
| `--bg` | `#f4f6f8` | Page background |
| `--surface` | `#ffffff` | Cards, tables, nav |
| `--text` | `#16202a` | Primary text (contrast ≥ 4.5:1) |
| `--muted` | `#5a6675` | Secondary text / labels |
| `--border` | `#d7dee6` | Dividers, inputs |
| `--primary` | `#1f5f8b` | Primary buttons, links, active nav |
| `--primary-ink` | `#ffffff` | Text on primary |
| `--danger` | `#b42318` | Erase/block/error |
| `--warn-bg` / `--warn-ink` | `#fff4d6` / `#7a4b00` | Low balance, near due, manager alerts |
| `--ok-bg` / `--ok-ink` | `#e3f4ec` / `#0f5a3d` | Resolved/won/match states |
| `--radius` | `8px` | Cards, buttons, inputs |
| `--space-1..6` | 4/8/12/16/24/32px | Spacing scale |

Utility class families defined once in `globals.css` and reused by all pages:
`.app-shell`, `.app-nav`, `.nav-link`, `.nav-link-active`, `.page`, `.page-head`,
`.card`, `.card-head`, `.stack`, `.row`, `.wrap`, `.grid-2`, `.grid-3`, `.muted`,
`.pill` + `.pill-hot|warm|cold|closed|open|in_progress|waiting_customer|resolved|closed|urgent|high|normal|low`,
`.btn`, `.btn-primary`, `.btn-danger`, `.btn-ghost`, `.input`, `.select`, `.textarea`,
`.label`, `.field`, `.table-wrap`, `.table`, `.notice`, `.notice-warn`, `.notice-error`,
`.notice-ok`, `.timeline`, `.timeline-item`, `.section-title`, `.count-badge`.

Responsive layout: max content width 1180px, 16px page padding; `.grid-2`/`.grid-3`
collapse to one column at `max-width: 820px`; tables sit in `.table-wrap` with
`overflow-x: auto`; nav wraps; buttons/inputs minimum 40px touch height.

## Role capability matrix (UI mirrors backend; backend + RLS are enforcement)

| Capability | admin | manager | agent | viewer |
|---|---|---|---|---|
| View Today, Calls, Call page, Contacts, Tickets | yes | yes | yes | yes (masked phone from views; no audio) |
| Add contact note | yes | yes | yes | no |
| Edit contact fields / VIP / tags / aliases | yes | yes | no | no |
| Block/unblock contact | yes | yes | no | no |
| Lock/unlock score with reason | yes | yes | no | no |
| Erase contact (DPDP) | yes | yes | no | no |
| Correct outcome / transfer answered / star archive | yes | yes | yes | no |
| Stream call audio (`recording-stream`) | yes | yes | yes | no (button disabled; explains masked-number policy) |
| Update ticket status (any ticket) | yes | yes | no | no |
| Update ticket assigned to self | yes | yes | yes | no |
| View manager deactivation alerts | yes | yes | no | no |

Deactivated profiles: session guard signs out on next 30 s check / focus /
visibility change / auth event, removes Realtime channels, redirects to `/login`;
data reads fail closed through RLS (`is_active_user()`); Edge writes return 403.
Viewer controls are omitted entirely, not merely disabled, except the audio control
which renders a disabled button plus one-line explanation.

## Screen contracts

### Today (`/`)
Sections rendered in this ranked order (pure `buildTodayViewModel` in
`src/lib/today.mjs`; every item links to its call/contact/ticket):
1. **Estimate requests waiting** — active `estimate_request` tickets, priority then oldest first.
2. **Complaints & urgent tickets** — active non-estimate tickets with `type='complaint'` or
   `priority in ('urgent','high')`.
3. **Planned visits** — calls with `visit_planned=true` in the last 14 days (`visit_branch`,
   `visit_time_text`, IST time).
4. **Callbacks due** — follow-ups `kind='callback'`, `status='scheduled'`, `due_at is null or
   due_at <= now`, due ascending (nulls last).
5. **Flagged calls (negative sentiment)** — last 7 days, `sentiment='negative'` or
   `review_flags` includes `negative_sentiment`.
6. **Missed & lost calls** — last 7 days `outcome='abandoned'` calls plus `kind='missed_call'`
   follow-ups (`scheduled`/`needs_review`).
7. **Possible failed transfers** — last 7 days `transferred=true` calls where
   `transfer_answered=false`, or `transfer_answered is null` and another inbound call for the
   same `contact_id` starts within 30 minutes after it; `transfer_answered=true` is excluded.
8. **Unanswered questions** — last 7 days calls with non-empty `unanswered_question`.
9. **Low balance** — only when `settings.low_balance_amount` is set and wallet `balance <=`
   threshold; otherwise the header still shows the balance without an alarm.
10. **Near / past-due tickets** — shown only when `settings.sla_hours` defines at least one
    positive numeric priority; items are active tickets with non-null `due_at <= now + 4h`
    (4h = near-due heuristic), earliest first. With `sla_hours` null the section is absent and
    no due badges render.

Every section shows its count, a one-line description and an honest empty state
("Nothing here right now."). Loading uses `role="status"` `aria-live="polite"` text; a query
failure shows one `.notice-error` with the message and a Retry button, never fake data.
Today never selects `transcript` or `variables` from calls and opens one Realtime channel
(`dashboard-live`) that refetches on `{table, eventType, id}` signals only.

### Calls list (`/calls`)
Filter controls: intent, outcome, product category, brand, in Vizag (`site_in_vizag`),
sentiment, language, date (IST calendar day), transferred (yes/no), flagged
(`review_state='flagged'`). Clear-filters button; filters map to PostgREST predicates
through pure `src/lib/calls.mjs` (date uses `istDayRangeUtc`). Table columns: started (IST),
caller (masked for viewer by the view), intent/outcome, product/brand/series, sentiment,
language, transferred/transfer answered, star, review flag badge, summary, links to Call
and Contact. 50 rows/page with Previous/Next (fetch 51 to detect next). Loading, empty
("No calls match these filters."), error + Retry. Realtime refreshes the current page.

### Call page (`/call?id=`)
Header: started/ended IST, duration, direction, caller (view-masked), contact link, cost
(`charge`, `billed_minutes`), `catalog_version` recorded on the call, review flags,
star toggle. Blocks:
- **Audio**: staff roles show Play/Stop; viewer sees disabled control + explanation.
  Play uses `buildRecordingRequest` (Bearer access token + publishable `apikey`, endpoint
  `/functions/v1/recording-stream?call_id=...`), receives the streamed WAV, plays from an
  object URL and revokes it on stop/unmount. Nothing is written to storage/localStorage.
  404 shows "No recording is available for this call."; 403 shows access message; other
  errors show retryable message. Never logs tokens/URLs/caller data to console.
- **Transcript**: stored masked transcript turns (`role`, `en_text`, optional `indic_text`)
  rendered as safe text nodes only (no `dangerouslySetInnerHTML`), scrollable region,
  empty state when absent.
- **Extracted answers**: ordered labelled list of intent, outcome, sentiment, urgency,
  language, product category, brand, series, quantity, in Vizag, estimate required,
  quoted items, visit branch/time, unanswered question, summary; `—` for empty.
- **Quoted vs published list**: two panels — quoted text (`quoted_items`) plus
  `catalog_version` label; current catalog matches (`brand`/`series`/category) with
  price, unit, approx, confirmed/active badges, using `quoted-compare.mjs` (parity with
  `_shared/quote-check.ts`) showing Match / Mismatch / No quote + reason; label states the
  comparison is against the current confirmed catalog and shows `quoted_mismatch` flag.
- **Linked ticket** (if `ticket_id`): number `T-0001`, type, priority, status, summary,
  link to `/tickets`; cost block separately. 
- **Staff actions** (hidden for viewer): correct outcome select (enum values) + optional
  reason → `call-review` `correct_outcome`; Transfer answered? Yes/No buttons for
  transferred calls → `call-review` `transfer_answered`; star/unstar → `call-review`.
  Show current `human_override` corrections (value, previous, reason, IST time) after
  success/refresh. Errors shown inline; buttons disabled while submitting.

### Contacts (`/contacts`, `/contacts?id=`)
Without `id`: recent contacts list (name or "Unnamed caller", masked/full phone from view,
band/score badge, VIP/block tags, last call IST, call count) linking to `?id=`.
With `id`: profile header (name, phone from view, language, email, tags, aliases, VIP,
blocked + reason, do-not-call, call count, last summary), timeline, score panel, notes,
actions.
- **Timeline**: pure `buildContactTimeline` merges calls, tickets, notes and follow-ups,
  newest first, each item labelled with kind/status and IST time, linking calls to
  `/call?id=` and tickets to `/tickets`.
- **Score panel**: score + band pill (hot/warm/cold/closed), locked badge when
  `score_locked`, why-breakdown from `score_breakdown.signals` (name + points, total,
  forced-closed reason), history count/latest entries from `score_history` (handles stale /
  locked entries); empty state "No score yet". Managers also see the latest
  `score_override` audit reason when present.
- **Notes**: list newest first (body text as text node, author id, IST time) + add-note
  form (admin/manager/agent).
- **Actions**: edit profile fields (name/email/language/aliases as one-per-line/comma
  helper, tags comma-separated, VIP checkbox) → `contacts-update`; block/unblock with
  required reason → `contact-block`; lock/unlock score with required reason →
  `lead-score-override`; Erase contact section (admin/manager) explains DPDP effect
  ("Deletes this contact, their calls, notes and any stored audio reference; anonymises
  linked tickets; logs the erasure. Audio is streamed on demand and not stored by the
  dashboard; provider-side recordings follow the runbook checklist."), requires a typed
  reason + confirmation, invokes `contact-erase`, then returns to `/contacts`.
- Viewer: read-only, no forms; agent: notes + read-only profile/score.

### Tickets (`/tickets`)
Type filter (All, estimate_request, product_followup, complaint, callback, other); view
toggle Board | List. Board columns in flow order `open → in_progress → waiting_customer →
resolved → closed`, each card showing `T-0001`, type, priority, status pill, summary,
assignee name or "Unassigned", due only when `due_at` non-null (IST), repeat count when >0;
estimate tickets show name, place, in-Vizag, requirements, estimate wanted from `details`.
List shows the same fields in a table. Manager/admin alert strip lists recent
`notifications` with `kind='assignee_deactivated'` (ticket number + message); agents/viewers
do not query it.
Actions (hidden for viewer; agents only on tickets where `assigned_to === profile.id`;
managers/admins any): status select limited to allowed next statuses from `tickets.mjs`
(mirrors SQL exactly: open→in_progress/waiting_customer/resolved, in_progress→waiting_customer/
resolved, waiting_customer→resolved, resolved→closed, closed→none; forward skipping along the
chain is allowed and no backward transitions are permitted); when the next status is
`closed` and `type='estimate_request'`, outcome select (won/lost/no_response) and required
resolution note; optional note for any update; submits `tickets-update` patch and refreshes on
Realtime signal.

## State, accessibility and hygiene checklist
- Every data screen has explicit loading, empty, error and success/notice states; errors use
  `role="alert"`, status uses `role="status"`/`aria-live="polite"`.
- Semantic headings (`h1` per page, `h2` per section), labelled form controls (`<label
  htmlFor>`), `aria-pressed` on toggles/star, keyboard-reachable buttons, visible focus
  outline (`:focus-visible` 2px `--primary`), ≥4.5:1 text contrast, tables use `<th scope>`.
- Realtime: one channel per tab (`dashboard-live`), four bindings (`calls`, `tickets`,
  `followups`, `wallet_entries`) on `/` and page-specific binds elsewhere; callback receives
  only `{table, eventType, id}` (never row payload fields); debounced refetch; channels
  removed on unmount and sign-out; rely on free-plan limits (200 connections, ≤100 msgs/s).
  Base RLS excludes viewers from `calls`/`followups` Realtime rows — viewers receive only
  `tickets`/`wallet_entries` events; exercise live-update liveness with an admin/manager/agent
  login in the walkthrough. Edge Function browser calls carry custom `Authorization`/`apikey`
  headers, so the walkthrough records observed preflight/CORS behaviour separately from
  401/403 auth failures.
- No `console.log` of rows/tokens/secrets; no transcript/audio in localStorage/
  sessionStorage; no `dangerouslySetInnerHTML`; no external network calls besides Supabase
  URL and the two Edge endpoints (recording-stream, dashboard functions).
- Bundle/env rule: `src/lib/browser-config.mjs` is the sole dependency-free browser env reader
  and reads only `NEXT_PUBLIC_SUPABASE_URL` + `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`;
  `src/lib/supabase-client.mjs` imports/re-exports `getBrowserConfig` and is the only module
  statically importing `@supabase/supabase-js`; `src/lib/edge-client.mjs` imports
  `browser-config.mjs` directly so zero-dependency Node tests load pure modules with no
  `node_modules`. No other `NEXT_PUBLIC_*` names exist.

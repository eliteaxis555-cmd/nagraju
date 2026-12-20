# AI Inbound Call Dashboard — UI/UX Redesign Specification

**Status:** Design direction and implementation contract  
**Scope:** Frontend presentation and interaction design only. Backend, RLS, Edge Functions, provider wiring, dependencies, and route/data contracts are unchanged.

## 1. Product critique: why the current UI reads as a toy

The current UI is a useful, carefully guarded first scaffold, but it looks like a collection of generic forms rather than a product built for staff handling real callers:

- The whole app is a wrapping horizontal header and a single centered column. Navigation, identity, timezone, and sign-out compete for the same visual attention; there is no stable workspace frame or clear location cue.
- Large text is rare, sections have almost identical weight, and Today exposes every queue section as the same white card. A high-risk estimate, a routine visit, and an empty category receive nearly identical emphasis.
- Cards, controls, tables, and status pills share one 8px radius and one border treatment. There is little contrast between interactive surfaces, read-only data, and urgent signals.
- Dense call data is rendered in a wide table with no visual prioritization. On a narrow viewport, horizontal scrolling is technically possible but does not help staff understand a row quickly.
- Form controls and forms in cards have weak grouping. There is little difference between field label, helper text, current value, and validation message.
- Contact and call detail pages are long stacks of equivalent cards; there is not enough compact summary information or a clear primary/secondary action hierarchy.
- Loading is mostly a line of text, empty states are generic, and success/error feedback does not have a shared visual grammar.
- The palette is serviceable but default-looking. There is no distinctive brand mark, restrained accent strategy, or consistent use of tabular numerals.

The underlying product contracts are strong—especially honest data states, masked-view reads, permission gates, IST handling, and safe writes. This redesign preserves those and upgrades the visual and interaction layer rather than changing data behavior.

## 2. Design vision and principles

**Direction: “Harbour” — calm, precise, dependable operations software for a busy electrical and plumbing retailer.** A cool, paper-like workspace, deep blue action color, compact high-clarity typography, restrained teal success states, and warm amber for items that need attention. Avoid gradients, oversized hero art, decorative charts, playful illustrations, and artificial “AI” glow.

1. **Make the next staff action obvious.** Today ranks the queue; urgent and waiting work has clear labels and useful context.
2. **Information first, decoration second.** Use typography, spacing, and small color cues—not colorful cards—to create hierarchy.
3. **Dense, not cramped.** Fit a useful amount of operational data on screen without shrinking text or targets.
4. **No invented certainty.** Show “Possible failed transfer,” “Unknown,” “Not configured,” and “Needs confirmation” as honest states. Never imply an unverified outcome or price is confirmed.
5. **Protect trust at the point of action.** Role and masked-number context is visible. Erase, publish, and release actions explain impact before confirmation.
6. **Keep the system quiet.** Realtime refresh should not make the page jump or replace active forms/audio; motion is subtle and optional.
7. **Portable by default.** Plain CSS, semantic HTML, inline SVG, static export, system fonts, no external requests, no new dependencies.

## 3. Design tokens

The CSS file keeps the original token names (`--bg`, `--surface`, etc.) as compatibility aliases. New `--color-*`, `--space-*`, and component tokens make later work explicit.

### Palette

| Token | Value | Use |
|---|---|---|
| Workspace / `--bg` | `#F3F6FA` | Cool neutral page canvas |
| Surface / `--surface` | `#FFFFFF` | Cards, menu, forms, table body |
| Raised surface | `#FAFBFD` | Nested panels and table headers |
| Primary text / `--text` | `#17243A` | Headings, body copy, values |
| Secondary text / `--muted` | `#536174` | Helper text, timestamps, labels |
| Subtle text | `#65758B` | Secondary labels on white; use only at ≥14px |
| Border / `--border` | `#D8E0EA` | Dividers, control outlines |
| Strong border | `#B9C6D6` | Focus-adjacent / selected boundaries |
| Brand / `--primary` | `#2457C5` | Primary action, links, selected navigation |
| Brand hover | `#1D49A8` | Hover / pressed action |
| Brand tint | `#EAF0FF` | Active nav, low-emphasis selection |
| Brand ink / `--primary-ink` | `#FFFFFF` | Text on brand controls |
| Danger / `--danger` | `#A92B27` | Destructive actions, errors |
| Danger tint | `#FCEDEC` | Error surfaces |
| Warning ink / `--warn-ink` | `#704600` | Warning text |
| Warning tint / `--warn-bg` | `#FFF4D6` | Low balance, due, caution |
| Success ink / `--ok-ink` | `#155C3B` | Resolved, confirmed, match |
| Success tint / `--ok-bg` | `#E8F5EE` | Success surfaces |
| Info ink | `#28518E` | Informational notices |
| Info tint | `#EAF2FB` | Neutral informational surfaces |
| Purple ink | `#5D4388` | Waiting-customer status |
| Purple tint | `#F2EDFA` | Waiting-customer background |

### Contrast evidence

Ratios use WCAG relative luminance, rounded to two decimals. The chosen values are intended to meet WCAG AA for normal text (4.5:1); border contrast is not represented as text contrast.

| Foreground / background | Ratio | Result |
|---|---:|---|
| `#17243A` / `#FFFFFF` | 15.56:1 | AAA |
| `#536174` / `#FFFFFF` | 6.31:1 | AA |
| `#65758B` / `#FFFFFF` | 4.70:1 | AA |
| `#FFFFFF` / `#2457C5` | 6.47:1 | AA |
| `#2457C5` / `#FFFFFF` | 6.47:1 | AA |
| `#A92B27` / `#FFFFFF` | 6.86:1 | AA |
| `#704600` / `#FFF4D6` | 7.47:1 | AAA |
| `#155C3B` / `#E8F5EE` | 7.13:1 | AAA |
| `#28518E` / `#EAF2FB` | 7.00:1 | AAA |
| `#5D4388` / `#F2EDFA` | 6.96:1 | AA |

Do not introduce a lighter text color on white, or lighter white-on-accent combinations, without recalculating. Color is never the sole status cue: pair it with a word, icon, or label.

### Typography

- System stack only: `-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Noto Sans", Arial, sans-serif`; no remote font or `@import`.
- Monospace/tabular figures: `ui-monospace, "SFMono-Regular", Consolas, monospace`; use for IDs, phone values, durations, prices, and timestamps.
- Base body: 14px / 1.5; default 400. 15px copy for explanatory prose. Dense table text 13px minimum.
- Scale: page title 28px/1.2 (mobile 24px); section title 17px/1.35; card title 15px/1.4; body 14px; small 12px only for badges/meta with strong contrast; eyebrow 11px uppercase with tracking and not used as the only label.
- Headings use 650–700 weight, body 400, label 600. Use `font-variant-numeric: tabular-nums` for numeric data.

### Spacing, density, shape, elevation

- 4px base rhythm. `--space-1..6`: 4, 8, 12, 16, 24, 32px; add 40, 48, 64px for page-level composition.
- Desktop content max-width 1440px; main gutters 32px at wide desktop, 24px at laptop, 16px at mobile. Dashboard cards use 20px internal padding; dense table rows 12px vertical; form sections 20–24px gaps.
- Sidebar 248px expanded / 76px compact (optional); topbar 68px. Main content fluid with min-width 0. No forced narrow viewport layout.
- Radius: 6px controls and small surfaces; 10px cards/panels; 12px dialogs; pill radius 999px. Avoid large rounded “toy” cards.
- Elevation: use border-first surfaces. `--shadow-1: 0 1px 2px rgb(23 36 58 / .06)`; `--shadow-2: 0 8px 24px rgb(23 36 58 / .10)` for menus/dialogs only. No shadows under every card.

### Interaction and state tokens

- Focus: 2px `#2457C5` with 2px offset; no removal of browser outline without an equivalent.
- Disabled: subdued background/border and opacity, cursor not-allowed, still readable; never communicate disabled by opacity alone.
- Error: danger text + danger-tint panel + `role="alert"`; fixed, actionable copy and retry when safe.
- Success: success-tint + explicit outcome text and `role="status"`.
- Warning: warning-tint + explicit explanation and next step; do not make warning look like failure.
- Motion: 120–180ms opacity/background/transform only. No layout-shifting transitions. Under `prefers-reduced-motion: reduce`, remove nonessential animation and smooth scrolling.
- Skeleton: restrained, non-flashing neutral blocks; retain `role="status"` / polite announcement outside visual skeleton.

## 4. App shell and navigation

### Desktop

Use a persistent left sidebar plus a topbar and a fluid main content area. A future `layout.jsx` can use:

```text
.app-shell
  .app-sidebar
    .brand-lockup (small inline mark + “Natraj / Operations” or approved business name)
    nav[aria-label="Primary"] .nav-links > .nav-link
    .sidebar-footer (role badge, signed-in name, sign out)
  .app-main
    header.app-topbar (mobile menu button, breadcrumb/current page, “Times shown in IST”, quick action)
    main.page
```

Keep the literal existing brand string “AI Inbound Call Dashboard” available in shell markup or accessible naming until static contract assertions are deliberately revised. Until the customer approves a retailer name/logo, use a small abstract “N” monogram plus “Inbound operations”; do not invent a retailer logo or claim a branch identity.

- Primary sections: Today, Calls, Contacts, Tickets, then Catalog, Branches, Staff & hours, Agent. Publish and Settings appear only for admin/manager. No nav link implies permission.
- Active link: pale blue fill, brand text, 3px leading accent, `aria-current="page"`; hover is neutral surface. Nested routes mark the parent active (`/call?id=`→Calls; `/contacts?id=`→Contacts).
- Header shows readable name and role badge; viewer badge says “Viewer · read-only.” Keep “Times shown in IST” persistently available.
- Quick actions: only actions already supported by the route (e.g. “Review calls”, “Open tickets”) or upcoming phase actions when actually implemented. No decorative “New call” or write affordance.
- Sign out stays a real button and retains existing handler; provide a minimum 40px target.

### Mobile (≤820px)

- Sidebar becomes a slide-in drawer behind a scrim, opened by a labelled button (`aria-expanded`, `aria-controls`); drawer closes on route selection, Escape, close button, or scrim click. Focus moves into drawer and returns to opener on close; lock background scroll if implementation can do so without global side effects.
- At 390px, default navigation may instead become a fixed four-item bottom bar for Today / Calls / Contacts / Tickets, with additional destinations accessible through the drawer. Do not duplicate full nav rows into a wrapping header.
- Topbar stays compact and wraps long names without clipping. Main content padding 16px, cards 16px.
- `layout.jsx` must stay static-export compatible and use existing Next navigation hooks/links; no middleware, rewrite, router dependency, or host-specific code.

## 5. Component system

Components are CSS contracts, not a component library requirement. Add semantic class names over the existing markup where useful, while keeping legacy classes functional.

### Buttons and controls

- `.btn`, `.btn-primary`, `.btn-secondary`, `.btn-ghost`, `.btn-danger`, `.btn-sm`, `.btn-icon`: 40px default minimum height (44px on mobile), clear hover/active/focus/disabled. Primary is reserved for the screen’s main action; destructive only for irreversible or safety-impacting operations.
- Inputs/selects/textareas: `.field`, `.label`, `.field-hint`, `.field-error`, `.input`, `.select`, `.textarea`; visible persistent labels, helper text associated with `aria-describedby`, errors associated with `aria-invalid="true"` and `role="alert"` as appropriate. Never use placeholder as the only label.
- Search/filter toolbar: use a card-like toolbar with labeled filters and Apply/Clear actions. Keep current filter values and page behavior; show applied-filter count/chips only when the screen can derive them without changing query behavior.
- Segmented tabs: `<div role="group">` with buttons and `aria-pressed` for Board/List; selected state uses tint + border, not just color.

### Status, identity, and summary

- `.pill` is compact, never a button unless given button semantics. Keep all existing status classes (`pill-hot`, `pill-warm`, `pill-cold`, `pill-closed`, `pill-open`, `pill-in_progress`, `pill-waiting_customer`, `pill-resolved`, `pill-urgent`, `pill-high`, `pill-normal`, `pill-low`); map colors semantically and preserve text labels.
- `.avatar` uses initials only, neutral surface; never add caller image/avatar network fetch. `.role-badge` for admin/manager/agent/viewer.
- KPI/stat cards: label + large tabular number + short context; optional semantic marker. Today can summarize callback due, estimate requests, urgent/complaints, missed/lost. Numbers link only when a corresponding route/filter already exists.
- Definition lists use `.detail-grid`, `.detail-row`, `.detail-label`, `.detail-value`; compact labels and prominent values.
- Notice banners: `.notice`, `.notice-warn`, `.notice-error`, `.notice-ok`, `.notice-info`; distinct leading icon via inline SVG or CSS marker, concise title/body/action.
- Timeline: preserve `.timeline` / `.timeline-item`, show kind icon/label, IST timestamp, linked title, short metadata.

### Tables, cards, and workflow patterns

- `.table-wrap` horizontal scrolling remains as fallback, with visible table focus/keyboard scrolling; sticky header on long lists, row hover, tabular figures, clear column alignment, and `scope="col"` headers retained.
- Calls on desktop: prioritize Started, Caller, Intent/outcome, Product, Sentiment/transfer, Summary, Links. Secondary details may visually group in cells, but do not delete filters, flags, charge, language, transfer answer, star, or contact/call links.
- At ≤760px, make an optional `.table-cards` conversion only if markup can retain real `<table>` semantics; otherwise use horizontal scrolling plus a compact row summary. Do not hide essential data columns without an equivalent accessible mobile detail path.
- Tickets board: status columns use a horizontally scrollable board on medium screens and stacked status groups on narrow screens. Cards prioritize T-number, type/priority/status, summary, assignee, due, then action form. Keep transition options exactly as currently supplied by helpers; no drag-and-drop implied.
- Forms use `.form-grid`, `.form-actions`, `.form-section`; narrow inputs to a readable max width, group related settings, and keep per-section Save controls visible.
- Modal/drawer: only for genuinely disruptive confirmation/edit flows; use native `<dialog>` if browser support/focus handling is validated, otherwise inline card expansion. Destructive confirm includes concise consequence + explicit checkbox/typed confirmation if the existing form requires it. Do not use `window.confirm`.
- Toasts are optional; inline notice with `role=status`/`role=alert` remains the robust default and must remain visible long enough to read. Never show raw backend or provider errors.
- Pagination retains Previous / Page / Next labels and disabled semantics.
- Loading: skeleton plus accessible “Loading …” status. Empty: explain what is empty and what staff can do next; never fabricate sample rows in live pages. Error: retry button where safe. Empty sections on Today stay honest, but visually quieter.

### Inline SVG icon set

Use small, consistent 16–20px inline SVG with `viewBox="0 0 24 24"`, `fill="none"`, 1.8px rounded strokes, `aria-hidden="true"`; icon-only controls must have an accessible name. Suggested local set: grid/home, phone, users, ticket, box/catalog, map-pin/branch, clock, bot/agent, publish/upload, settings/sliders, search, filter, chevron-left/right, external/open, arrow-up-right, alert, check-circle, info, pause, play, stop, refresh, plus, close, logout. No icon fonts or remote sprites.

## 6. Screen-by-screen redesign

### Login `/login`

- Full-height quiet canvas; a centered 420px panel with small brand mark, “Staff sign in,” short staff-only explanation, labeled email/password fields, primary full-width sign-in button.
- Keep error copy, `configError`, inactive-account message, autocomplete semantics, `disabled={submitting}`, and no self-signup. Add no “forgot password” or SSO action unless a supported flow exists.
- Low-emphasis footer: “Times shown in IST · Staff access only.” Do not expose infrastructure configuration in a decorative way; existing safe config error remains accessible.

### Today `/`

- Page title “Today”, compact date/context line, wallet balance at top-right or first row, and conditional low-balance banner with the exact threshold meaning and a route to the relevant screen only if one exists.
- KPI strip: estimate requests waiting, complaints & urgent, callbacks due, missed & lost. These are concise summaries, not a second source of counts; counts should be derived from `view.sections`.
- Main queue preserves the `view.sections` order without sorting in React. Use two-column work area at wide desktop: first two high-priority queues full width or prominent; following categories in a two-column grid; low balance and near/past-due tickets remain conditional. Each heading shows count and description; each item has a type marker, clear timestamp/status, and direct Call / Contact / Ticket action links as currently supported.
- Empty items use low-contrast “Nothing here right now.” with no false green celebration. Include all existing special context: branch/time for planned visits, auto/manual callback and “No time set,” missed/abandoned distinction, possible transfer reason, unanswered question, low-balance threshold, SLA-only due labels.
- Realtime updates refresh content without jump/unmount; a polite “Updated” indicator is an optional UI-only affordance, not a new polling call.

### Calls `/calls`

- Page header has title, count only if query provides it, IST note and viewer masking notice.
- Collapsible/filter toolbar uses two logical groups: “Call details” (intent/outcome/product/brand/site/language/date) and “Review” (sentiment/transferred/flagged), Apply and Clear. On mobile, one-column fields and sticky bottom Apply/Clear row only if it does not cover content.
- Table is dense but legible. Pin Started + Caller conceptually; distinguish flagged rows with a subtle leading border plus “Flagged” text. Display separate transfer outcome (“Transferred · Answered / Not answered / Unknown”), language and star in legible short labels. Price is INR; summary is clipped to two lines with full text still accessible.
- Keep `/call?id=` and `/contacts?id=` links, `formatIst`, all current filters, query keys, 50-row pagination, Realtime refresh, empty “No calls match these filters.”, loading/error/Retry.
- Viewer phones remain only those supplied by `v_calls_masked`; design never masks or reveals a phone in client code. Viewer gets clear “Phone numbers are masked for viewer accounts.”

### Call `/call?id=`

- Header: back-to-calls link, call datetime as title, and one compact status row: intent/outcome, sentiment, transfer state, duration, cost, catalog version. Caller number and contact link stay in Call details; don't turn the detail view into a giant metadata grid.
- Two-column desktop layout: primary column Recording + Transcript + Extracted answers; secondary column Quoted vs published + Linked ticket + Staff actions. Collapse in that order on mobile. Staff actions can be a lower section or sticky sidebar only if focus and reading order remain logical.
- Recording shows an on-demand explanation, Play/Stop controls, visible loading/cancel/error, native audio controls after retrieval, and no implication of stored audio. Viewer sees disabled Play and the current explanation.
- Transcript keeps safe text-node rendering, scrollable region with keyboard focus, readable caller/agent turns and bilingual secondary text. Never place transcript into HTML injection or browser storage.
- Extracted answers use definition-list rows; unknowns remain “—.” Quoted-vs-published panel shows a clear Match/Mismatch/No quote label, call’s historical `catalog_version`, current confirmed rows, unit and approximate marker. State explicitly: “Compared with the current confirmed catalog. No auto-correction is applied.”
- Ticket panel uses T-0001, state/priority badges, summary/resolution and ticket link. Staff action errors/success remain inline; corrections and transfer yes/no stay `aria-pressed`; star remains a button.

### Contacts list and profile `/contacts`, `/contacts?id=`

- List is a compact table/list with initials avatar, caller name, masked/full view-supplied phone, VIP/Blocked, score/band, last call IST, call count. No search/filter is suggested until it exists. Viewer masking note is prominent but calm.
- Profile header: initials, caller name, phone (view-supplied), VIP / Blocked / Do not call / score badges, last call; primary sections Profile, Timeline, Enquiry score, Notes. Use a two-column details/score summary on desktop and a single reading column on mobile.
- Score presents 0–100 as a numeric score and band, then “Why this score” breakdown and history; show forced closed / lock reason as explicit notices. Do not imply the score is a verified purchase propensity.
- Notes have visible Add note form for eligible roles. Viewer sees “Viewer accounts are read-only.” Agent sees allowed notes only; no edit controls.
- Admin/manager actions are visually separated under “Actions.” Edit profile; Block/unblock with reason; Lock/unlock score with reason; DPDP erase is a danger zone separated by top border and warning panel.
- Erase UX preserves the exact effect explanation, requires existing confirmation + reason. Before submit, clearly say “Do not include the caller’s name, number, email, or other personal data in the audit reason.” Never replace the existing deliberate checkbox with a one-click destructive action.

### Tickets `/tickets`

- Header includes title and one compact work summary if derivable. Filter by type, Board/List segmented control with `aria-pressed`; explanatory line about unassigned/deactivated assignee behavior.
- Manager alerts appear before the board with direct, human-readable warning copy, timestamp in IST, and no alerts section for other roles.
- Board columns maintain the exact status flow and helper order. Each card uses T-number, type/priority/status, summary, assignee, repeat count/due time, estimate details. Do not add drag/drop or assignment controls.
- Card actions are grouped and compact; status transition, estimate close outcome + required resolution note, optional note; show validation inline, disable while saving. Preserve role/action availability and allowed status choices from `tickets.mjs`.
- List remains a semantic table with `th scope="col"`, horizontal scroll and the same fields/actions. Mobile board stacks/scrolls by status; list does not silently omit estimate data or actions.

## 7. Phase 6 adoption contracts

Use the same shell, spacing, form vocabulary, semantic notices, page headers and tables. Do not alter `.planning/phases/06-*` plans.

### Catalog `/catalog`

- Header with version state and `Agent knowledge is out of date` notice when needed; manager/admin gets “Publish to agent” link.
- Table/card list groups Category, Brand / Series, INR price + unit, approximate, pack sizes, recommended/on-request, notes, confirmation and active status, updated IST.
- Edit/Add is a labeled form panel with category/brand/series/price/unit/approx/coil size/recommended/on-request/notes/confirmation/active. Confirmation state is explicit, never a green assumption.
- Bulk import is a separate advanced panel: CSV header guide, textarea, Validate preview, row errors table/list, rows count, then Import. State that imports default to Needs confirmation unless CSV sets false. Display inserted/updated/unchanged counts.
- Change history table shows changed item/fields/actor/IST. Only admins/managers query/show it.

### Branches `/branches`

- Branch cards with name, code, head-office marker, sells, business phone, address/landmark/hours, active/confirmation badges and updated IST.
- Edit panel is admin/manager-only; code remains read-only. Hours helper clarifies that stored hours enter agent knowledge at publish. No guessed hours or permanent delete.

### Staff & hours `/staff-hours`

- Lead with “Who would a transfer go to now?” operational preview card: business status, transfer enabled/off, current target (name/department/phone) or honest reason no target. Label as preview, not a guarantee of live call routing.
- Note exactly: “Hours enter the agent knowledge text at publish; live use is only by the start hook in hook-full mode.”
- Form sections: seven-day business hours; holidays; staff rota. Each has its own Save, validation/error/status, and read-only form omission for agent/viewer.

### Publish `/publish`

- Restrict data calls and route content to admin/manager. Display catalog and published versions, preview load action, summary counts, Included entries, Excluded entries with reason (Needs confirmation, inactive, price missing, unit missing, wire never priced), warnings, generated knowledge text in read-only scroll region.
- The generated block is server-produced. Preview is factual; no client-side reconstruction. Keep confirmation checkbox with exact meaning that unconfirmed/unit-less rows are excluded. Publish only after preview + checkbox.
- Manual-assist panel explicitly says the app does not call an unattended Sarvam authoring API: developer copies block, applies by paste or MCP, commits a new agent version, then tests staging. Copy errors are visible and never logged.
- Record applied version, Mark staging tested, publication history table. Show only real returned/recorded IDs and versions; no fabricated “published” state.

### Agent `/agent`

- Status summary: configured/not configured, deployed version/unknown, last sync IST/not synced, current call count and definition; catalog vs published version/out-of-date.
- Agent records, version history, 26 output variables (collapsible/compact), start-hook and ticket-tool modes. Explain endpoint secret alignment and “next call” timing.
- Pause/Resume require inline confirmation. Guarded Release and Rollback show fresh call count, target from recorded versions, staging-tested state, strategy `pause_resume` by default, active PATCH only when verified, and explicit quiet-hour/staging confirmation. On confirmation, text names target/current version and operation. Never promise zero impact to calls in progress.
- Deployment audit log is readable and honest.

### Settings `/settings`

- Admin/manager-only page organized into eight anchor-linked sections: Languages, Callback rules, Due times, Merging window, Scoring weights & bands, Audio, Notifications, PII masking. Each section is its own panel with helper text, save, status/error. Add a top section index on desktop; simple anchor list on mobile.
- Keep automatic callback default-off / Phase 7 note, no time promises; blank due times remain unset; audio “all” has clear free-plan storage warning; PII note says transcript masking does not mask audio.
- Users & roles is admin-only. Manager sees admin-only explanation and makes no users-admin call. Password is password input, never echoed, and gets cleared after submit. Self-demotion/deactivation restrictions explained.

## 8. Accessibility and privacy checklist

- Minimum contrast 4.5:1 for normal text; token evidence above. Do not use color alone for priority/status.
- 2px visible `:focus-visible` outline; clear hover, pressed, disabled states; preserve keyboard focus through drawer and modal/confirm behavior.
- 40px targets minimum, 44px preferred on mobile. Icon buttons have accessible labels.
- Semantic `<header>`, `<nav aria-label>`, `<main>`, one `<h1>`, ordered `<h2>/<h3>`. Native `<button>`, `<a>`, `<label>`, `<input>`, `<select>`, `<textarea>`.
- Keep `role="status" aria-live="polite"` on async loading/success and `role="alert"` on errors. Avoid announcing every Realtime row refresh.
- Tables retain `<th scope="col">`; ensure horizontal scroll is keyboard reachable and sticky headers do not obscure focus.
- `aria-current="page"`, `aria-pressed`, `aria-expanded`, `aria-controls`, `aria-describedby`, and `aria-invalid` remain accurate.
- Role gating is never a security boundary. Do not add hidden client-side masking or query unmasked base tables; use existing masked views and capability helpers.
- Never display audio controls to viewer except the required disabled audio button/explanation. No tokens, credentials, personal caller data in CSS/HTML artifacts or console.
- Keep transcript text safe as text nodes; no local/session storage for transcripts/audio/passwords; no provider/network assets.
- IST labels remain on every operational screen; use `formatIst` for stored timestamps, never browser timezone formatting.

## 9. UX microcopy / trust language

- Always: “Times shown in IST.”
- Viewer: “Viewer accounts are read-only.” and “Phone numbers are masked for viewer accounts.”; audio explanation continues to say it is available to staff roles.
- Confirmation: “Needs confirmation” / “Confirmed” only from `needs_confirmation`; “Unknown” when provider state is unavailable.
- Transfer: “Possible failed transfer” rather than “Failed transfer” until confirmed; retain underlying reason.
- Publish: “Only confirmed rows with a price and unit are included. Unconfirmed or incomplete rows are excluded.”
- Agent: “Not configured” / “Not synced” / “Unknown”; no invented status.
- Release: “This is a live deployment change. Confirm the target version, staging test, quiet hour, strategy, and current call count before continuing.”
- DPDP erasure: preserve the existing precise deletion/anonymization/provider-recording explanation. Add clear warning that audit reason must not contain PII.
- Error recovery: “Could not load [thing]. Try again.” / “Could not save the change. Try again.” with action; avoid raw exception/provider details.
- Low balance: state actual available balance and configured alert threshold. Never say calls will stop automatically.

## 10. Existing contracts and compatibility

- Keep all routes: `/login`, `/`, `/calls`, `/call?id=`, `/contacts`, `/contacts?id=`, `/tickets`, `/catalog`, `/branches`, `/staff-hours`, `/publish`, `/agent`, `/settings`. Detail views remain query-string routes; no dynamic segments.
- Keep `src/lib/session.mjs` role capability matrix frozen. Admin/manager/agent/viewer access rules and Phase 6 `canManage` behavior remain authoritative.
- Queries stay via supabase-js under RLS, masked calls/contacts/followups views remain the phone privacy boundary, and Realtime stays through existing `useLiveRefresh`; all writes remain via `invokeDashboardFunction`.
- Keep IST helper usage, audio on-demand flow, `aria-live` states, safe text nodes, exact confirmation and validator flows.
- Keep every existing globals.css token and class as compatibility layer: `.app-shell`, `.app-nav`, `.brand`, `.nav-links`, `.nav-link`, `.nav-link-active`, `.page`, `.page-head`, `.card`, `.card-head`, `.stack`, `.row`, `.wrap`, `.grid-2`, `.grid-3`, `.muted`, all listed `.pill-*`, `.btn*`, `.input`, `.select`, `.textarea`, `.label`, `.field`, `.table-wrap`, `.table`, `.notice*`, `.timeline*`, `.section-title`, `.count-badge`, `.today-list`, `.today-item`, `.clip-2`.
- Existing tests assert exact source strings and class selectors. Change only after auditing each test and update/add assertions intentionally. In particular keep shell brand text, nav href literals, “Signed in as”, “Times shown in IST”, “Sign out”, loading/error copy, table labels/ARIA, Today section model order, caller masking copy, DPDP explanation, and action labels unless a corresponding test update is justified.
- Pure `.mjs` helpers remain dependency-free, importable in Node without `node_modules`; CSS/preview artifacts do not import or alter them.

## 11. Implementation-ready markup suggestions

- Add classes rather than replacing contractual class strings: e.g. `className="card stat-card"` rather than changing `.card`; preserve `.page`, `.card`, `.btn`, etc.
- Add `data-*`/aria attributes only when needed; no test should infer backend authorization from CSS classes.
- Use inline SVG as decorative, `aria-hidden="true"`; pair icon-only button with `aria-label`.
- Use `min-width: 0` on grid/flex children; `overflow-wrap: anywhere` for summaries/long IDs; mobile horizontal scrolling inside table/board wrappers rather than body-level overflow.
- Avoid CSS selectors that depend on unsupported Next features or framework-specific markup. `globals-redesign.css` is the proposed complete drop-in replacement/extension, not yet installed.

## 12. Scope and open decisions

- Brand name/logo and exact retailer brand colors are not approved inputs. Default to the neutral blue system and abstract monogram; replace only after client confirms business naming/artwork.
- Whether mobile uses drawer + four-item bottom bar or drawer only is a product preference; default: drawer plus compact bottom bar for the four core routes.
- Dark mode is not included in the initial direction. Adding an untested automatic dark palette can create contrast and color semantics regressions; light-first is the safe default.
- Do not add a charting, icon, form, or CSS package. If a later owner believes one is material, make it a separate approval proposal and preserve the no-dependency baseline.

---
phase: 05-dashboard-reads-today-calls-contacts-tickets
reviewed: 2026-12-20T14:20:00Z
depth: deep
files_reviewed: 57
files_reviewed_list:
  - package.json
  - next.config.mjs
  - docs/runbook-phase5.md
  - src/lib/browser-config.mjs
  - src/lib/calls.mjs
  - src/lib/contacts.mjs
  - src/lib/edge-client.mjs
  - src/lib/ist.mjs
  - src/lib/quoted-compare.mjs
  - src/lib/realtime.mjs
  - src/lib/session-context.jsx
  - src/lib/session.mjs
  - src/lib/supabase-client.mjs
  - src/lib/tickets.mjs
  - src/lib/today.mjs
  - src/lib/use-live-refresh.mjs
  - src/app/call/page.jsx
  - src/app/calls/page.jsx
  - src/app/contacts/page.jsx
  - src/app/globals.css
  - src/app/layout.jsx
  - src/app/login/page.jsx
  - src/app/page.jsx
  - src/app/tickets/page.jsx
  - supabase/migrations/013_dashboard_operations.sql
  - supabase/functions/_shared/call-review-handler.ts
  - supabase/functions/_shared/contacts-handlers.ts
  - supabase/functions/_shared/dashboard-auth-supabase.ts
  - supabase/functions/_shared/dashboard-auth.ts
  - supabase/functions/_shared/dashboard-store-supabase.ts
  - supabase/functions/_shared/recording-store-supabase.ts
  - supabase/functions/_shared/recording-stream-handler.ts
  - supabase/functions/_shared/sarvam.ts
  - supabase/functions/_shared/tickets-handler.ts
  - supabase/functions/call-review/index.ts
  - supabase/functions/contact-block/index.ts
  - supabase/functions/contact-erase/index.ts
  - supabase/functions/contact-notes/index.ts
  - supabase/functions/contacts-update/index.ts
  - supabase/functions/lead-score-override/index.ts
  - supabase/functions/recording-stream/index.ts
  - supabase/functions/tickets-update/index.ts
  - supabase/tests/phase5_browser_cleanup.sql
  - supabase/tests/phase5_browser_fixture.sql
  - supabase/tests/phase5_verification.sql
  - tests/phase5-call-review-tickets.test.mjs
  - tests/phase5-calls-ui.test.mjs
  - tests/phase5-contacts.test.mjs
  - tests/phase5-contacts-entries.test.mjs
  - tests/phase5-contacts-ui.test.mjs
  - tests/phase5-dashboard-auth.test.mjs
  - tests/phase5-migration-static.test.mjs
  - tests/phase5-recording-stream.test.mjs
  - tests/phase5-runbook.test.mjs
  - tests/phase5-scaffold.test.mjs
  - tests/phase5-tickets-ui.test.mjs
  - tests/phase5-today.test.mjs
findings:
  critical: 0
  high: 0
  medium: 4
  low: 6
  info: 3
  total: 13
status: issues_found
---

# Phase 5: Code Review Report - Dashboard Reads: Today, Calls, Contacts & Tickets

**Verdict:** **issues_found** - the Phase 5 slice is a substantial, security-conscious implementation with a strong server-side boundary: migration `013` defines all nine functions as `SECURITY DEFINER` with pinned `search_path = ''`, service-role-only EXECUTE grants, and an actor active/role check inside each transaction; eight thin Edge entries authenticate every request with an exact Bearer token -> Supabase Auth `getUser` -> active-profile/allowlisted-role check before any body read/RPC; viewer/agent denials, 64 KiB JSON caps, fixed safe error mapping, no token/PII logging and CORS preflights are covered by non-vacuous tests. The static Next export respects `output: 'export'` constraints, reads only the two public env names via `browser-config.mjs`, never writes tables directly, and shows SQL-masked phone values from views. All 12 Phase 5 test files (248 tests) and the full local suite (593 tests) pass. However, there are **0 critical**, **0 high**, **4 medium**, **6 low** and **3 info** findings: Realtime-triggered full-page loading resets discard active ticket form state and interrupt/restart call audio; contact-scoped form and DPDP confirmation state persists across contact switches; outcome correction does not synchronize the derived `transferred` flag; hard row limits silently truncate Today/Tickets data at plan volumes; plus several lower-severity contract, lifecycle, test, and runbook precision issues.

**Note on fixed orchestrator items:** `da2b9c5`'s `add_contact_note ... returning * into v_note` fix is present in `013:495-497` and not re-reported. `bf6986b`'s CORS fix (OPTIONS 204 + `access-control-allow-origin: *` on JSON/streamed responses, OPTIONS before auth/key checks) is present in `dashboard-auth.ts`, the handlers and `recording-stream-handler.ts` and tested; the only remaining CORS gap is the separate entry-level misconfigured guard (CR-05-08).

**Note on hosted checkpoint / BLOCKED rows:** All hosted observations in `docs/runbook-phase5.md` Step 7 are **orchestrator-reported** and were **not re-executed** by this review. No `.env.local`, credentials, network, hosted database, npm install/build or Supabase/Sarvam/MCP action was used. The BLOCKED rows (W5-10 hosted static deploy, W5-15 real recording streaming, W5-19 provider-side DPDP confirmation) and the pre-existing Phase 2 Vobiz/Phase 4 Sarvam-console/version blockers, plus accepted PAYG OPS-07 / Vercel Hobby AR-2 / OPS-06 deviations, are treated as documented manual/environmental blockers, not code defects. Two observation-precision concerns (W5-07/W5-25 401-vs-403 and W5-13/W5-23 Realtime pass scope) are recorded as CR-05-10/CR-05-11 because they are mismatches between the reported results and the code/tests.

---

## Findings Summary

| ID | Severity | Category | File:Line | Issue | Impact | Suggested Fix | Requirement / Threat |
|---|---|---|---|---|---|---|---|
| CR-05-01 | **Medium** | Bug / UI state loss | `src/app/tickets/page.jsx:295,353,457` (+ `:60-63`), `src/app/call/page.jsx:69,162,277,442`, `src/app/contacts/page.jsx:103,208`, `src/app/calls/page.jsx:52,103`, `src/app/page.jsx:149,218` | Every Realtime/background reload sets `loading=true`, and render replaces the page with a loading message; Tickets `TicketActions` state and Call `<audio ... autoPlay>` are unmounted | A ticket Realtime event discards an in-progress status/outcome/resolution-note/note form; a call/ticket event or own star action stops playback and remounts audio with `autoPlay` (restart from start); pages flicker on every live event | Separate initial load from background refresh (`refreshing` state / keep data and forms mounted); do not early-return a loading page when data exists; keep Audio element mounted during refresh and preserve form state | UI-03, UI-05, UI-14 |
| CR-05-02 | **Medium** | Bug / safety (DPDP) | `src/app/contacts/page.jsx:43,57-72,181-188,196-206,227,325-340` | Per-contact form state (`eraseConfirm`, `eraseReason`, `blockReason`, `scoreReason`, `noteBody`, `notice`, `actionError`) is never reset when `contactId` changes; same-route navigation `/contacts?id=A -> /contacts -> /contacts?id=B` keeps the component mounted | After erasing/confirming contact A, contact B opens with the DPDP confirmation checkbox pre-checked and A's reason pre-filled; one click can erase B with a stale reason; stale notes/reasons/success notices leak between contacts | Reset all contact-scoped state (or key the detail view/form by `contactId`) on every `contactId` change and after erase navigation; clear `eraseConfirm`/`eraseReason`/`notice`/`actionError` | PRIV-05, UI-04 |
| CR-05-03 | **Medium** | Bug / data consistency | `supabase/migrations/013_dashboard_operations.sql:832-869,892-947`, `src/app/call/page.jsx:670-719`, `src/lib/today.mjs:240-285`, `supabase/functions/_shared/inbound-payload.ts:289-292` (test gap `supabase/tests/phase5_verification.sql:1378-1423`) | `review_call` `correct_outcome` changes only `outcome`/`human_override` and never recalculates derived `transferred`; `transfer_answered` accepts any call without checking `transferred` | Correcting an outcome to `transferred` leaves `transferred=false` ("Not a transferred call", no transfer-answered buttons, Today possible-failed-transfer miss); correcting away from `transferred` leaves it true/buttons visible; direct API can set `transfer_answered` on non-transferred calls | Update `transferred = (v_outcome='transferred') or lower(coalesce(v_call.end_reason,''))='call_transfer'` inside correct_outcome and clear/normalize `transfer_answered` when appropriate; guard `transfer_answered` on `transferred` (or document); extend verification SQL with correction to/from transferred | UI-03, PIPE-03, UI-02 |
| CR-05-04 | **Medium** | Bug / silent data omission | `src/app/page.jsx:152-173`, `src/app/tickets/page.jsx:298-304`, `src/app/call/page.jsx:102-108`, `src/lib/today.mjs:4-5,111-112` | Hard `.limit(1000)` on a 14-day calls query, `.limit(500)` active tickets/follow-ups/all-tickets, `.limit(500)` "full" catalog; no pagination or documented cap | At 150/300 calls/day the 14-day calls window is 2100/4200 and the 7-day window is 1050/2100, so older planned visits and flagged/missed/failed/unanswered calls silently vanish from Today; after 500 tickets, older open tickets disappear from the Tickets board/list; >500 catalog rows can create false quote mismatches | Page through results (range loops / server-side aggregate or windowed queries) or narrow per-section queries; at minimum never truncate active/open tickets (filter/order/paginate by status) and compare against the full catalog via paging; document any accepted hard cap | UI-02, UI-05, UI-03 |
| CR-05-05 | **Low** | Bug / form data loss | `src/app/contacts/page.jsx:196-206` (called from `:208-214,230-231`) | `editForm` reset effect depends on `contact?.aliases` / `contact?.tags` array references; PostgREST returns fresh arrays on every `load()`, so every background refresh re-runs the effect and overwrites all fields (name/email/language/aliases/tags/VIP) | Unsaved manager edits are silently wiped by any Realtime call/ticket/follow-up event (or an unrelated action's reload) | Depend on `contact?.id` and/or primitive joined values; only initialize when contact changes or when server values actually changed and the form is not dirty; explicitly reset after a successful save | UI-04 |
| CR-05-06 | **Low** | Bug / validation contract drift | `supabase/migrations/013_dashboard_operations.sql:1087-1115,1142-1158`, `supabase/functions/_shared/tickets-handler.ts:140-162`, `src/lib/tickets.mjs:200-211` | SQL and handler accept `outcome`/`resolution_note` on any ticket (including open tickets and non-estimate tickets); only closing an `estimate_request` is guarded | A direct API call by an assigned agent/manager can set `outcome='won'`/resolution text on an open estimate or a non-estimate ticket, contradicting `validateTicketUpdate`'s "only when closing" rule and hiding the value from the UI flow | Reject `outcome`/`resolution_note` unless transitioning to `closed` (or ticket already closed), and restrict outcome to estimate tickets or explicitly document/align UI; add negative verification SQL tests | TICKET-05, UI-05 |
| CR-05-07 | **Low** | Bug / audio lifecycle | `src/app/call/page.jsx:143-160,174-228,442` | `playAudio` has no AbortController/request sequence; unmount/id-change cleanup only revokes the currently stored URL, so an in-flight fetch can create/set a new object URL after unmount or after the call id changes; no cancel while loading | Leaked object URL/memory after navigating away during playback load; if the route query changes while a fetch is in flight, audio from the previous call can be attached/played on the new call; "Loading recording..." cannot be cancelled and can wait through multiple Sarvam attempts | Abort the fetch on unmount/id change, capture/check the call id or request sequence before `createObjectURL`/setState, revoke any URL on abort/unmount, reset audio state on id change; add a timeout/cancel path | PRIV-02, UI-03 |
| CR-05-08 | **Low** | Bug / CORS consistency | `supabase/functions/contacts-update/index.ts:32-40`, all seven other entries (e.g., `call-review:33-40`, `tickets-update:35-42`, `recording-stream:43-51`) | Entry-level `misconfiguredResponse()` returns 500 JSON with only `content-type` and answers every method, including OPTIONS; no `access-control-allow-origin`, no 204 preflight | If an Edge secret/env is missing, the browser cannot read `server_misconfigured` (opaque CORS/network error) and OPTIONS preflight gets 500 without CORS headers, despite the handler-level CORS fix | Add `access-control-allow-origin: *` to the constant misconfigured JSON response and return a 204 OPTIONS preflight with allow-methods/headers; keep the body constant/no env interpolation and update entry static tests | SEC-03, UI-14 |
| CR-05-09 | **Low** | Test quality / misleading assertion | `tests/phase5-migration-static.test.mjs:356-359` | Regex `/v_device\|v_contact\|set assigned_to = null/i` is labeled "deactivation trigger must clear assigned_to", but `v_contact` already exists in `erase_contact` (`013:633`), so the assertion passes even if the trigger never clears `assigned_to`; `v_device` is meaningless | False assurance in a static test (behaviour is separately covered by verification SQL section 10, but this assertion is vacuous) | Scope the assertion to the `return_deactivated_assignee_tickets()` function body (or require the exact `set assigned_to = null` statement inside the trigger) and remove the `v_contact`/`v_device` alternatives | TICKET-08 test honesty |
| CR-05-10 | **Low** | Runbook / verification mismatch | `docs/runbook-phase5.md:214,232`; `supabase/functions/_shared/dashboard-auth.ts:189-228`; `tests/phase5-dashboard-auth.test.mjs:125-167` | W5-07 item expects a deactivated user's write to return 403, but the reported result records 401 `unauthorized` for the "old token"; W5-25 repeats 401 | Code maps a valid token + inactive profile to 403 `forbidden` (401 only for missing/invalid/throw token verification); an observed 401 likely came from a cleared/revoked/absent token and does not exercise the profile-active check the row claims | Clarify what was sent in W5-07/W5-25 and re-observe with a still-valid session token after `profiles.active=false` to record the 403 path (or state explicitly that 401 was token revocation and cite the SQL inactive-actor proof separately) | UI-01, SEC-01 runbook honesty |
| CR-05-11 | **Info** | Runbook / verification precision | `docs/runbook-phase5.md:220,230` | W5-13 includes Calls-list Realtime update, and W5-23 expects live updates on Today/Calls/Tickets/Contact for call/ticket/follow-up/wallet events plus no channel accumulation; reported results describe only one ticket INSERT on the Tickets screen, relying on unit tests for the shared factory; no channel-count measurement is recorded, yet both rows are `pass` | Pass status overstates the live evidence for four tables/screens and channel cleanup; a screen-specific wiring or RLS/realtime issue would not be caught by these observations | Narrow the reported result/status (e.g., note single-table live probe + factory tests) or run one live insert per table/screen and record channel count before claiming full W5-23 pass | UI-14 runbook honesty |
| CR-05-12 | **Info** | Test privacy hygiene | `tests/phase5-today.test.mjs:638,650,659`, `tests/phase5-recording-stream.test.mjs:598,629,959,970` | Tests use phone-shaped literals outside the repo's `+9190000000xx` synthetic convention (`+919876543210`, `9876543210`) | Violates the documented synthetic-only phone rule in a DPDP-focused repo and could trip future PII/secret scans; not a runtime defect | Replace with `+9190000000xx` synthetic values or non-phone sentinel text (e.g., `PII-LEAK-SENTINEL`) in the leak assertions | PRIV-04, runbook privacy rule |
| CR-05-13 | **Info** | Privacy hardening | `supabase/migrations/013_dashboard_operations.sql:738-757` (specifically `:746`), `src/app/contacts/page.jsx:832-844` | `erase_contact` stores the operator-supplied free-text reason verbatim in `audit_log.after`; the UI label "Erasure reason" has no warning/validation against entering caller name/phone/email; verification SQL expects the reason to be stored | If staff type personal data into the reason, it remains in `audit_log` after the contact/calls are erased, undermining DPDP erasure intent; audit value of the reason may be intentional | Preserve an auditable reason while avoiding PII (e.g., sanitize phone-like runs/emails or store reason presence/length/allowlisted code); at minimum add explicit "do not enter caller PII" guidance in UI/runbook and consider a verification assertion for sanitized audit text | PRIV-05, DPDP |

---

## Detailed Findings and Evidence

### CR-05-01 - Realtime/background reloads use a blocking loading gate, unmounting active ticket forms and audio (Medium)

**Evidence (`src/app/tickets/page.jsx`, `src/app/call/page.jsx`, `src/app/contacts/page.jsx`, `src/app/calls/page.jsx`, `src/app/page.jsx`):**

- `TicketsPage.load` unconditionally calls `setLoading(true)` (`tickets/page.jsx:295`) and is wired as the Realtime refresh callback (`useLiveRefresh(client, ['tickets'], load)` at `:353`). The render switches the whole board/list to the loading paragraph at `:457`. `TicketActions` is a child component whose status/outcome/resolution-note/note form values are local `useState` (`:60-63`). Any ticket INSERT/UPDATE/DELETE — including another staff member's change — triggers `load()`, unmounts `TicketActions`, and discards a partially completed close form (e.g., a typed estimate resolution note and selected ended status).
- `CallView.load` sets `setLoading(true)` (`call/page.jsx:69`), the page subscribes with `useLiveRefresh(client, ['calls', 'tickets'], () => load())` (`:162`), and the render returns the loading page at `:277` before reaching `<audio controls autoPlay src={audioUrl} />` (`:442`). `load()` does not clear `audioUrl`; only id-change/unmount/stop clear it (`:143-172`). When the reload completes, the page remounts `<audio autoPlay>` with the same object URL, so playback stops and restarts from the beginning on any live call/ticket event (and on the page's own star/outcome/transfer actions, which `await load()` at `:239`).
- The same unconditional loading reset is present on `ContactsView` (`:103`, refresh `:208`), `CallsView` (`:52`, refresh `:103`) and `TodayPage` (`:149`, refresh `:218`), causing full-page flicker/unmounting during background Realtime refreshes.

**Impact:** Realtime refreshes are a core Phase 5 feature (UI-14), and the current pattern turns them into destructive full-page remounts. Staff can lose unsaved ticket-closing data without warning, and a viewer/agent listening to a recording has playback interrupted/restarted by unrelated call or ticket events.

**Fix direction:** Track initial load and refresh separately (`const [loadedOnce, setLoadedOnce]` or a `refreshing` flag) and keep the current render (including `TicketActions` and the `<audio>` element) mounted during background reloads. Only show the full-page loading state before the first data arrives (or on explicit user id changes); keep existing rows/data visible while refreshing. For `TicketActions`, preserve local dirty fields when the ticket prop refreshes for the same ticket id (or key only on `ticket.id` and avoid resetting fields on unrelated refreshes). For the call page, avoid unmounting audio during refresh so playback continues. Add a rendering/integration test for a Realtime refresh while a form has unsaved input and while audio is playing.

---

### CR-05-02 - Contact-scoped form, DPDP confirmation and notice state persist across contact switches (Medium)

**Evidence (`src/app/contacts/page.jsx`):**

- `contactId` is read from `useSearchParams` (`:43`). Per-contact state is declared once at component level: `noteBody` (`:57`), `notice` (`:59`), `actionError` (`:60`), `editForm` (`:61-68`), `blockReason` (`:69`), `scoreReason` (`:70`), `eraseReason` (`:71`), `eraseConfirm` (`:72`).
- The load effect runs on `contactId` changes (`:181-188`), but the only state-reset effect is the `editForm` initializer (`:196-206`), which resets only `editForm`. Nothing resets `eraseConfirm`, `eraseReason`, `blockReason`, `scoreReason`, `noteBody`, `notice`, or `actionError` from the previous contact.
- Erase submission reads the persistent values (`validateEraseForm({ confirm: eraseConfirm, reason: eraseReason })` at `:328`) and after success sets `notice` and calls `router.push('/contacts')` (`:226-228`). Navigating from `/contacts?id=A` to `/contacts` and then `/contacts?id=B` stays within the same `/contacts` page component in Next App Router, so the state survives.
- Concrete scenario: a manager opens contact A, types a DPDP reason and ticks "I confirm this erasure request", then returns to the list (or erases A and returns). They open contact B and the erase form renders with the confirmation checkbox already checked and A's reason pre-filled (`:832-857`). They can click "Erase contact" on B without re-confirming or entering B's reason. The stale `notice` ("Contact erased.") can also render on B's page. Block/score/note reason/body state likewise follows the manager to the next contact.

**Impact:** This is an irreversible DPDP data-deletion control; a stale confirmation/reason carries across contacts and undermines the explicit typed-reason + confirmation requirement in UI-04/PRIV-05. Stale block/score/note text could also be submitted to the wrong contact.

**Fix direction:** Reset all contact-scoped state whenever `contactId` changes (and when navigating back to the list), or render the detail subtree with `key={contactId}` so React remounts it and clears all form state. Explicitly set `eraseConfirm=false`, `eraseReason=''`, `blockReason=''`, `scoreReason=''`, `noteBody=''`, `notice=''`, `actionError=''` in an effect keyed on `contactId`; keep the edit-form reset separate (see CR-05-05). Add a rendering test covering A -> list -> B navigation showing a fresh unchecked erase confirmation and empty fields.

---

### CR-05-03 - `review_call` outcome correction leaves derived `transferred` state stale (Medium)

**Evidence:**

- Phase 3 derives `transferred` from `call_outcome === 'transferred'` OR `end_reason.toLowerCase() === 'call_transfer'` (`supabase/functions/_shared/inbound-payload.ts:289-292`), and `011_apply_inbound_result.sql:457` stores it OR-monotonically.
- Migration 013's `review_call` `correct_outcome` branch validates the outcome allowlist (`013:832-839`) and then updates only `outcome` and `human_override` (`:865-868`), never `transferred`. Its returned `call` object also omits `transferred` (`:881-890`). The `transfer_answered` branch (`:892-947`) accepts any boolean for any call without requiring `transferred = true`.
- The Call page renders the "Transfer answered?" Yes/No controls only when `call.transferred` is true (`src/app/call/page.jsx:670-719`), otherwise "Not a transferred call." (`:718`). Today's possible-failed-transfers logic skips any call whose `transferred !== true` (`src/lib/today.mjs:242`).
- Verification SQL section 8 creates call 520 with `transferred = true` and `outcome = 'info_given'` (`phase5_verification.sql:1378-1379`), then corrects the outcome to `callback_requested` (`:1403-1420`) without asserting `transferred`; it never tests correcting an outcome to or from `transferred`.

**Impact:** Staff correcting a misclassified call outcome to `transferred` see the call remain "Not a transferred call" with no way to record "Transfer answered", and Today's possible-failed-transfer check remains blind to it. Correcting a non-transferred call away from `transferred` (when `end_reason` is not `CALL_TRANSFER`) leaves `transferred=true` and transfer-answered controls visible, and Today can keep flagging a failed transfer. `transfer_answered` can also be set via direct API on a non-transferred call. This is a data-consistency defect in the UI-03/CALLER-06 outcome-correction path.

**Fix direction:** In `review_call`'s `correct_outcome` UPDATE, recompute `transferred` from the corrected outcome and stored `end_reason` (`(v_outcome = 'transferred') OR lower(coalesce(v_call.end_reason,'')) = 'call_transfer'`), and define what happens to `transfer_answered` when the call is no longer transferred (e.g., clear to null when recomputed false so stale answers do not persist). Include `transferred` in the returned call payload. Reject or explicitly define `transfer_answered` when `transferred` is not true. Extend `phase5_verification.sql` with tests for correction to `transferred` (sets flag, enables UI), correction away (with and without `CALL_TRANSFER` end_reason), and transfer-answered on a non-transferred call; update the frontend helper/tests accordingly.

---

### CR-05-04 - Hard `.limit()` queries silently omit Today priorities, open tickets and catalog rows at planned volumes (Medium)

**Evidence:**

- `TodayPage` computes a 14-day cutoff (`src/app/page.jsx:152-153`) and fetches calls with `.gte('started_at', cutoffIso).order('started_at', {ascending:false}).limit(1000)` (`:161-166`). `today.mjs` applies 14-day visit and 7-day call windows (`src/lib/today.mjs:4-5,111-112`). At the STACK sizing table's 150 / 300 calls/day, the 14-day window contains 2,100 / 4,200 calls and the 7-day window contains 1,050 / 2,100 calls; only the newest 1,000 are fetched, so older planned visits (even at 150/day) and older flagged, missed/lost, failed-transfer and unanswered-question calls disappear silently from Today.
- `TodayPage` also limits active tickets to 500 (`:160`) and callback/missed-call follow-ups to 500 (`:173`) with no pagination.
- `TicketsPage` fetches all tickets ordered by `created_at desc` with `.limit(500)` (`src/app/tickets/page.jsx:298-304`). After 500 tickets exist, older **open** tickets fall outside the query and disappear from both Board and List (the UI provides no pagination or "load more"), so staff cannot see or update them there even though they are still in the queue.
- `CallView` loads `catalog_items` with `.limit(500)` (`src/app/call/page.jsx:102-108`) and passes that array as the "full" catalog to `comparisonSummary` (`src/lib/quoted-compare.mjs:180-214`), which is documented as using the full catalog for match/mismatch decisions. Catalog rows beyond 500 can cause false `quoted_item_unconfirmed_or_unitless`/`quoted_amount_not_published` mismatches or hide matching rows.
- None of these caps are specified in `05-UI-SPEC.md`, the summaries, or the runbook; the existing tests use small fixtures so they do not catch truncation.

**Impact:** At the project's own capacity figures, Today can lose priority items silently, and the Tickets screen can permanently hide older open tickets after normal accumulation; quote comparison can become wrong as the catalog grows. This is a correctness/completeness defect, not merely query speed.

**Fix direction:** Replace truncating single fetches with paging/aggregation: page through all needed rows using `.range()` loops (or a bounded server-side RPC/view returning only needed sections/columns), and issue per-window queries for Today if row counts are a concern. For Tickets, prioritize active/open statuses or paginate the full ticket list rather than ordering all tickets desc with a hard cap. For quote comparison, page the catalog or perform the full-catalog comparison server-side. If a cap is an intentional accepted limitation for the free plan, document it in the UI/runbook and at minimum ensure open/active tickets are never truncated.

---

### CR-05-05 - Contact edit form is reset on every background refresh by array-reference dependencies (Low)

**Evidence (`src/app/contacts/page.jsx:196-206,208-214,230-231`):**

```
196  useEffect(() => {
197    if (!contact) return;
198    setEditForm({
199      name: contact.name || '',
...
202      aliases: Array.isArray(contact.aliases) ? contact.aliases.join('\n') : '',
203      tags: Array.isArray(contact.tags) ? contact.tags.join(', ') : '',
204      is_vip: contact.is_vip === true,
205    });
206  }, [contact?.id, contact?.aliases, contact?.tags]);
```

`load()` sets `contact` from a fresh PostgREST response on every call; `aliases` and `tags` are freshly parsed arrays each time (the schema defaults them to `[]`, so they are non-null), so React sees new reference identities and re-runs the effect on every refresh even when the values are unchanged. `useLiveRefresh` calls `load()` on any calls/tickets/follow-ups event (`:208-214`), and every contact action calls `await load()` (`:230-231`, also `:231`). A manager editing name/email/language/aliases/tags/VIP loses all unsaved form input whenever an unrelated Realtime event arrives, and saving any other action resets the edit form as a side effect.

**Impact:** Lost editing work during normal multi-staff dashboard use; contradicts the expected stability of a form while the user is typing.

**Fix direction:** Depend on `contact?.id` (plus an explicit reset after a successful contact update) or on primitive string keys (`(contact?.aliases ?? []).join('\n')`, `(contact?.tags ?? []).join(',')`, and primitive name/email/language/VIP values). Better, track whether the edit form is dirty and only synchronize server state when the contact id changes or the user has not modified the form. Add a unit/static test or rendering test proving an unchanged refresh does not reset edited fields.

---

### CR-05-06 - `update_ticket` API accepts outcome/resolution note outside the close workflow (Low)

**Evidence:**

- Migration 013 validates `outcome` and `resolution_note` values whenever present (`013:1087-1115`) and marks `v_meta_changed` for any change (`:1153-1156`), but the only close-state restriction is inside the `estimate_request` closing branch (`:1142-1151`). There is no guard that rejects these keys when `status` is not being set to `closed` (or the ticket is not already closed), and no restriction to `estimate_request` tickets.
- `tickets-handler.ts` allows `patch.outcome`/`patch.resolution_note` in any patch object (`:140-162`) and passes them through. By contrast, the pure UI validator explicitly rejects `outcome`/`resolution_note` unless the ticket is closing or already closed (`src/lib/tickets.mjs:200-211`: "Outcome and resolution note are set when closing a ticket.").
- Therefore a manager or assigned agent calling `tickets-update` directly with `{ ticket_id, patch: { outcome: 'won' } }` or `{ resolution_note: '...' }` on an open ticket succeeds, even though the UI/helper contract says this is invalid. Non-estimate tickets (complaint/callback/other) can also be given `won`/`lost`/`no_response` outcomes.

**Impact:** Validation-contract drift and inconsistent ticket data; a direct API call can set a resolution/outcome on an open or non-estimate ticket, and later UI/reporting logic assumes those fields are set only on close. Not a privilege escalation — the actor still passes the role check — but the backend should enforce the business rule rather than relying on the UI helper.

**Fix direction:** In `update_ticket` (and optionally `tickets-handler.ts` for a fast 400), reject `outcome`/`resolution_note` unless the effective status is `closed` (closing now or already closed), and restrict valid outcomes to `estimate_request` tickets or document explicitly that non-estimate outcomes are allowed and align the frontend helper/UI. Add negative verification SQL cases for outcome/note on an open estimate ticket, an open complaint ticket, and a non-estimate close with an outcome.

---

### CR-05-07 - Call audio fetch lacks abort/stale-response protection and can leak or mis-associate object URLs (Low)

**Evidence (`src/app/call/page.jsx:143-160,174-228,442`):**

- The unmount cleanup effect (`:143-150`) and id-change effect (`:152-160`) call `URL.revokeObjectURL(audioUrlRef.current)` only if a URL is already stored at that moment. `playAudio` (`:174-228`) awaits `fetch` (`:198-201`) and `response.blob()` (`:217`) with no `AbortController` or request-sequence check, then unconditionally creates and stores an object URL and calls `setAudioUrl(objectUrl)` (`:218-221`).
- If the user presses Play and immediately navigates away (or switches calls while the request is in flight), the cleanup sees an empty ref and cannot revoke the URL created after unmount; the object URL and blob are never released. If the `id` query parameter changes on the same mounted route while a fetch is in flight, the old call's blob can be attached to the new call page and autoPlayed (the id-change effect only clears URLs that existed before the late resolution).
- While loading, the button is disabled and there is no cancel path (`:431-439`); the server transport can retry Sarvam GET up to 3 attempts with a 15 s per-attempt timeout plus backoff, so a slow upstream can hold "Loading recording..." for tens of seconds with no abort from the page.

**Impact:** Browser memory/object-URL leakage on navigation during load; possible display of a previous call's recording on a new call id if query-only navigation occurs; poor cancellation/latency behavior. Server-side streaming itself is correctly pass-through and does not buffer or write (verified in `recording-stream-handler.ts`/tests).

**Fix direction:** Create an `AbortController` per play request and store it in a ref; abort it on unmount, on `id` change, and on a new Play/Stop. Check the current call id/request sequence after `fetch`/`blob` before calling `createObjectURL`/setState; revoke any URL created after an abort/cleanup. Reset `audioStatus`/`audioError` on id change and consider a timeout/cancel UI while loading. Add tests for unmount/id-change during an in-flight fetch.

---

### CR-05-08 - Misconfigured Edge entries still omit CORS headers and OPTIONS preflight (Low)

**Evidence (all eight entries; representative lines):**

- `contacts-update/index.ts:32-40` (and the same pattern in `contact-block:33-40`, `contact-notes:33-40`, `contact-erase:33-40`, `lead-score-override:33-40`, `call-review:33-40`, `tickets-update:35-42`, `recording-stream:43-51`) builds a constant `misconfiguredResponse()` with `headers: { 'content-type': 'application/json' }` only, and `Deno.serve(() => misconfiguredResponse())` answers every request including `OPTIONS`.
- The `bf6986b` CORS fix added `access-control-allow-origin: *` and `OPTIONS` 204 handling in the shared handlers (`dashboard-auth.ts:123-164`, `contacts-handlers.ts:324-326`, `call-review-handler.ts:98-100`, `tickets-handler.ts:97-99`, `recording-stream-handler.ts:77-79`) and tests cover those handler paths. However, if `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` or `SARVAM_API_KEY` is missing/blank at entry startup, the entry short-circuits to the misconfigured response before the handler, so a browser gets a 500 with no CORS header (opaque CORS/network error) and an `OPTIONS` preflight gets 500 rather than 204.
- Entry static tests only assert the constant guard body/status and that it does not interpolate env names; they do not assert CORS headers on the guard.

**Impact:** Operator/debugging visibility is reduced in a misconfigured deployment: the browser cannot read the `server_misconfigured` body and preflight fails, making it look like a network failure rather than a missing Edge secret. No secret/PII leakage and normal configured behavior is unaffected.

**Fix direction:** Add `'access-control-allow-origin': '*'` to the constant misconfigured JSON response (matching the no-credentials handler policy) and return a 204 response with `access-control-allow-methods`/`access-control-allow-headers` for `OPTIONS` in the guard (or route preflight through a tiny shared constant helper). Keep the body constant with no env interpolation; extend the entry static tests (or shared entry guard tests) to assert the CORS header and OPTIONS status.

---

### CR-05-09 - Static migration test's deactivation-trigger assertion is satisfied by an unrelated variable (Low)

**Evidence (`tests/phase5-migration-static.test.mjs:356-359`):**

```
assert.ok(
  /v_device|v_contact|set assigned_to = null/i.test(cleaned),
  'deactivation trigger must clear assigned_to',
);
```

`cleaned` is the comment-stripped full migration text. `v_contact` is declared in `erase_contact` (`supabase/migrations/013_dashboard_operations.sql:633`), so `/v_contact/i` matches even if `return_deactivated_assignee_tickets()` never contained `set assigned_to = null`. `v_device` matches nothing meaningful. The actual trigger behaviour is covered by `phase5_verification.sql` section 10, so this is a test-assurance defect rather than a production failure, but the assertion's message claims a condition it does not prove.

**Fix direction:** Extract/scope the assertion to the `create or replace function public.return_deactivated_assignee_tickets()` body (e.g., slice between that declaration and the next `drop trigger`/`create trigger` section) and assert the exact `set assigned_to = null` update (plus the `where t.id = v_ticket.id`/status filter) there. Remove the `v_contact`/`v_device` alternatives so a regression in the trigger fails the static test. Consider a mutation check in the test's own documentation or verify the trigger block exists before matching.

---

### CR-05-10 - Runbook W5-07/W5-25 report 401 for an inactive-profile write where the code expects 403 (Low)

**Evidence (`docs/runbook-phase5.md:214,232`, `supabase/functions/_shared/dashboard-auth.ts:189-228`, `tests/phase5-dashboard-auth.test.mjs:125-167`):**

- W5-07's Item states "write returns **403**" (`runbook-phase5.md:214`), but its Reported result says "an Edge write with the old token was denied (**401 unauthorized**)". W5-25 (`:232`) similarly reports "old-token Edge write returned **401 unauthorized**" for the deactivated profile.
- `authenticateDashboardRequest` returns **401** only when the Authorization header is missing/malformed or `verifyAccessToken` returns null/throws (`dashboard-auth.ts:190-209`). A still-valid token whose profile is inactive reaches `loadProfile`, sees `profile.active !== true`, and returns **403** `forbidden` (`:218-219`). Unit test 4 explicitly asserts an inactive profile maps to 403 (`tests/phase5-dashboard-auth.test.mjs:125-167`); `phase5_verification.sql` separately proves `require_dashboard_actor` rejects inactive actors with `forbidden_actor`.
- An observed 401 therefore indicates token verification failed — likely because the browser sign-out cleared/revoked the session before the request, or the request lacked the token — and does not demonstrate the active-profile 403 path. The row's Reported result and Item expectation are inconsistent.

**Impact:** Verification/honesty gap: the row's `pass` status claims the 403 write-denial path under deactivation, but the recorded observation is a token-auth failure. A future reader could think the active-profile check was exercised over HTTP when it was only covered by unit/SQL tests (which do cover it).

**Fix direction:** Clarify W5-07/W5-25 to state exactly what header/token was sent. Re-observe with a still-valid access token after setting `profiles.active=false` (before client sign-out) and record the 403 `forbidden`; if the intent was to verify session revocation, record the 401 separately as token verification failure and cite the SQL inactive-actor proof. No code change is required unless the active-profile check is unexpectedly failing in a live request.

---

### CR-05-11 - Runbook W5-13/W5-23 mark Realtime pass based on a single ticket insert (Info)

**Evidence (`docs/runbook-phase5.md:220,230`):**

- W5-13's Item includes "Realtime update" for the Calls list; its Reported result describes filters/empty state/clear/rows from `v_calls_masked`, then says the shared Realtime subscription factory/id-only payload/cleanup are covered by tests with "live liveness observed on Tickets during the walkthrough" (`:220`). It does not record a doorbell/live update observed on the Calls page itself.
- W5-23's Item expects live updates "with Today/Calls/Tickets/Contact screens open" for new synthetic call/ticket/follow-up/wallet entry, channels not accumulating, and viewer event behavior (`:230`). The Reported result says liveness was exercised while logged in as admin **on the Tickets screen** with one synthetic probe ticket insert, with the subscription factory and viewer base REST reads covered by tests. No channel-count measurement or live call/follow-up/wallet event observation is recorded, yet status is `pass`.
- The shared factory itself is unit-tested (single `dashboard-live` channel, four bindings, id-only payload, debounce, stop/removeChannel) and pages wire `useLiveRefresh` correctly; this is a verification-precision issue rather than a demonstrated code defect.

**Fix direction:** Narrow the Reported result/status for W5-13/W5-23 to what was actually observed (single ticket INSERT on Tickets plus unit tests), or perform and record one live insert per table/screen and a channel count before claiming the full W5-23 pass. If left as partial, use a partial/Pending note where the runbook's honesty rules require it rather than marking the full item `pass`.

---

### CR-05-12 - Unit tests contain non-synthetic phone-shaped literals (Info)

**Evidence:**

- `tests/phase5-today.test.mjs:638,650,659` uses `+919876543210` as a fabricated phone in Realtime payloads and leak assertions.
- `tests/phase5-recording-stream.test.mjs:598,629,959,970` uses `9876543210` inside simulated error messages and asserts it is not echoed.
- The runbook's Secrets and privacy banner (`docs/runbook-phase5.md:5`) and the repo convention require synthetic test data using `+9190000000xx` phone numbers and prohibit real caller phone numbers anywhere in the repo. The static privacy tests only scan verification/fixture/cleanup SQL and runbook files, not these unit test literals.

**Impact:** No runtime issue and these are placeholder-shaped strings rather than known personal data, but they violate the stated synthetic-only convention and could be flagged by future repository PII/secret scans or be mistaken for a real number in review.

**Fix direction:** Replace `+919876543210` and `9876543210` with allowed synthetic values such as `+9190000000xx` or a clearly non-phone sentinel (e.g., `PII-LEAK-SENTINEL-0042`) for the "not echoed" assertions. Extend the static privacy test to scan test files for `+91` phone-shaped literals outside `+9190000000xx` if desired.

---

### CR-05-13 - `erase_contact` stores operator-supplied reason text in `audit_log` with no PII guidance (Info)

**Evidence:**

- `erase_contact` inserts `audit_log.after` with `'reason', v_reason` (`supabase/migrations/013_dashboard_operations.sql:738-757`, specifically `:746`), and verification SQL expects the reason to be recorded. The reason is operator-entered free text, 1-500 chars.
- The Contacts UI labels the field "Erasure reason" and accepts any text up to 500 chars with no warning or validation (`src/app/contacts/page.jsx:832-844`). The runbook's DPDP checklist (`:327-329`) describes deleting personal data but does not instruct staff not to put caller PII into the reason.
- If a manager types a caller name/phone/email into the reason (a natural thing to do on a deletion request), that personal data remains in `audit_log.after` after the contact, calls, notes, follow-ups and raw events are deleted. The audit row itself is retained by design.

**Impact:** Potential DPDP erasure residue in the audit trail if operators include PII in free text. The audit purpose of recording an erasure and its reason is legitimate, so this is a hardening/documentation issue rather than a requirement violation; the current verification contract explicitly expects the reason.

**Fix direction:** Keep auditability but reduce residual PII risk: sanitize/redact phone-like digit runs/email patterns from the stored reason (or store only a reason code/length/presence when the contract permits), and/or add explicit "do not enter caller PII — use a reference code" guidance in the UI and runbook. If the stored reason remains raw by contract, document the operator rule and add a DPDP checklist item for audit-log reason review.

---

## Verified Strengths / Coverage Summary

**SQL migration 013 and verification SQL**
- All nine functions (`require_dashboard_actor`, `update_contact`, `set_contact_block`, `add_contact_note`, `override_lead_score`, `erase_contact`, `review_call`, `update_ticket`, `return_deactivated_assignee_tickets`) are `SECURITY DEFINER` plpgsql with `set search_path = ''`, schema-qualified objects and no user-controlled dynamic SQL (the only `execute format` uses a fixed four-table list). Execute is revoked from public/anon/authenticated; the eight service functions are granted only to `service_role`; the trigger function is not user-executable.
- Actor active/role checks run inside each write transaction via `require_dashboard_actor`; viewer/agent/inactive/unknown actors are rejected; `update_ticket` additionally enforces `assigned_to = p_actor` for agents. Row locks (`for update`) protect contact/call/ticket mutations.
- `update_contact` allowlists `name/email/language/aliases/tags/is_vip`, validates lengths/email/arrays, trims/dedupes, never touches blocked/score/notes and writes no PII text to audit (budget: field names/booleans/counts/language). `set_contact_block` requires a trimmed 1-500 reason, clears reason on unblock, and audits booleans; `add_contact_note` validates 1-2000 and audits note id/body length; `override_lead_score` requires lock/unlock + reason, preserves score/band, is idempotent and audits reason/state; `review_call` allowlists the Phase 2 outcome enum, validates transfer boolean, stars/unstars idempotently, merges `human_override` with value/previous/reason/by/UTC `at`, and audits each action once.
- `update_ticket` mirrors the forward-skip/no-backward graph exactly (`open -> in_progress|waiting_customer|resolved`, `in_progress -> waiting_customer|resolved`, `waiting_customer -> resolved`, `resolved -> closed`, `closed -> none`), requires `won|lost|no_response` + non-empty resolution note when closing an `estimate_request`, sets `first_response_at`/`resolved_at` appropriately, inserts `status_change`/`note` events and PII-free `ticket_update` audit rows, and is idempotent for same-status/unchanged repeats.
- `erase_contact` locks the contact, detaches `wallet_entries.call_id` without changing amounts, deletes contact notes and linked calls/follow-ups, anonymises linked tickets (`summary='Contact erased'`, `details='{}'`, null contact/source/resolution note), nulls `ticket_events.body/call_id`, deletes raw `webhook_events`/`tool_requests` for erased interactions, deletes the contact, and audits counts/reason + `audio='remote_not_stored'`; verification proves wallet ledger sum preservation and unrelated raw rows retained.
- `return_deactivated_assignee_tickets` is an `AFTER UPDATE OF active` trigger with `WHEN old.active IS TRUE AND NEW.active IS FALSE`, returns every non-closed ticket to unassigned with an event row and an unsent `assignee_deactivated` notification per ticket, leaves closed tickets unchanged, and does not duplicate on repeated active=false; `013` creates the Realtime publication membership idempotently for calls/tickets/followups/wallet_entries without setting replica identity FULL and leaves frozen 001-012 untouched (only `A supabase/migrations/013_dashboard_operations.sql` in `afbdc1d..HEAD`).
- `phase5_verification.sql` is one `begin; ... rollback;` transaction, synthetic-only (`+9190000000xx`), DO-block-wrapped with no bare DDL/DML, checks function security/grants/trigger/publication/RLS invariants, exercises all nine functions, errors, roles, audit actions, erase/wallet/raw-row preservation, review/ticket/deactivation invariants, and uses `>=80` PASS notices; frozen migrations remain untouched.

**Dashboard Edge shared modules and entries**
- `contacts-handlers.ts`, `call-review-handler.ts`, `tickets-handler.ts` and `recording-stream-handler.ts` follow the fixed pipeline: OPTIONS preflight 204 before auth/key checks, non-allowed method 405 with `Allow`, exact `Authorization: Bearer` verification via injected auth -> 401, active profile + valid allowlisted role -> 403, 64 KiB plain-object JSON body cap, strict key/type validation, one store call with the verified profile id as actor, fixed allowlisted error mapping, success only for plain object data with `ok === true`, and catch-all 500 `internal_error` without token/PII/raw error leakage. Viewer is denied all writes/audio; agents are allowed notes/call-review/assigned-ticket paths per the matrix.
- `dashboard-auth.ts` / `dashboard-auth-supabase.ts` / `dashboard-store-supabase.ts` use only injected clients, pinned `getUser(token)` and allowlisted profile columns, exact seven RPC names/parameter keys matching migration 013, safe error mapping, no env/Node/logging, and pass their purity/static tests.
- `recording-stream-handler.ts` / `recording-store-supabase.ts`: role checks happen before any lookup; UUID `call_id`; read-only calls/agents/settings selects; missing prerequisites return 404 `recording_unavailable` with zero upstream requests; recordings path encodes each segment and interaction id; 2xx body is passed through by identity with `no-store`/`nosniff`/CORS headers and no buffering or storage; upstream 404 maps to 404 and other failures to fixed 502; errors never include API key/interaction id/URL/upstream text.
- Additive `sarvam.ts` changes are append-only (+171 lines, existing `sarvam.test.ts` 26/26 passes), preserving origin/path/key/timeout/retry/log policy and returning the upstream 2xx stream by identity; all eight entries read only the two allowed platform env names (plus `SARVAM_API_KEY` for `recording-stream`), use the pinned `npm:@supabase/supabase-js@2.120.1`, constant non-interpolated misconfigured 500 bodies, and no console/fetch/table/JSON logic; handler-level CORS tests pass. The fixed `da2b9c5` `returning * into v_note` issue and `bf6986b` handler CORS issue were verified fixed and are not re-reported.

**Frontend / static export**
- `package.json` pins exactly the four approved dependencies with no devDependencies; `next.config.mjs` uses `output: 'export'` + `trailingSlash: true` with no rewrites/headers/ISR/server actions; `src/lib/browser-config.mjs` is the sole env reader and reads only `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`; `supabase-client.mjs` is the only static supabase-js importer; `edge-client.mjs` imports browser-config only, extracts `data?.session?.access_token` from the v2 `{data:{session}}` shape, sends Bearer + publishable `apikey`, validates function names, and returns fixed safe errors.
- Role capability matrix (`session.mjs` and `dashboard-auth.ts`) matches `05-UI-SPEC.md`; inactive/missing/unknown-role profiles fail closed; `createSessionGuard` defers auth-event rechecks via a 0 ms timer, coalesces in-flight checks, signs out/deactivates on inactive profile, removes Realtime channels, and cleans interval/listeners/subscription/timer in `stop()`.
- Pages read only `v_contacts_masked` / `v_calls_masked` / `v_followups_masked` / `v_wallet` and allowed RLS tables, never write tables or call RPC directly, never use `dangerouslySetInnerHTML`, `console.*`, localStorage/sessionStorage or `process.env` outside config, and mask phone only through views; `useSearchParams` pages are wrapped in `Suspense`. Today ranks all ten sections per the UI spec with honest empty states, low-balance/SLA conditionals and IST labels; Calls filters/pagination/query predicates are pure and tested; Call transcript/answers/quoted-vs-published parity/brand/series/catalog-version/linked-ticket/cost/override display match; contact timeline/score why/history/role-gated actions match; ticket board/list, estimate details, manager alert strip, role/agent-assignment gates and estimate-close validation match; Realtime factory opens one `dashboard-live` channel with four bindings, emits only `{table,eventType,id}`, debounces, and cleans up.
- `ist.mjs` uses `Asia/Kolkata` explicit IST formatting and correct UTC day-range boundaries; quoted-compare parity tests compare the browser mirror against `quote-check.ts`; fixture/cleanup SQL are synthetic-only, transaction-wrapped, marker-scoped, FK-safe and never touch auth/settings/profiles; fixture sets `direction='inbound'` and both wallet rows carry `PHASE5-BROWSER-SYNTHETIC`; runbook has names-only secret rules, synthetic patterns, no `.env.local` reads, no cron schedules, no `TODO/TBD`, exact deploy/commands/endpoints, honest BLOCKED W5-10/W5-15/W5-19 rows and DPDP external checklist.

**Tests and observed commands**
- All 12 Phase 5 test files (248 tests) pass, including non-vacuous handler role/auth/validation/fallback/no-leak tests, store adapter mapping tests, recording transport streaming/retry/no-buffer tests, migration static/security/rollback tests, pure Today/Calls/Contacts/Tickets/IST/Realtime tests, parity tests, entry thinness/static tests, and runbook/fixture/cleanup privacy/honesty tests. The full local suite (593 tests) passes with 0 failures.

---

## Test Run Summary

| Check | Command | Result |
|---|---|---|
| Node runtime | `node --version` | `v26.15.0` |
| Phase 5 12 test files + Phase 1 static | `node --test tests/phase5-scaffold.test.mjs tests/phase5-today.test.mjs tests/phase5-migration-static.test.mjs tests/phase5-dashboard-auth.test.mjs tests/phase5-contacts.test.mjs tests/phase5-contacts-entries.test.mjs tests/phase5-call-review-tickets.test.mjs tests/phase5-recording-stream.test.mjs tests/phase5-calls-ui.test.mjs tests/phase5-contacts-ui.test.mjs tests/phase5-tickets-ui.test.mjs tests/phase5-runbook.test.mjs tests/phase1-static.test.mjs` | **248 tests, 248 pass, 0 fail** (~4.2 s) |
| Full local suite | `node --test tests` | **593 tests, 593 pass, 0 fail** (~18.8 s) |
| Additive Sarvam transport tests | `node --test supabase/functions/_shared/sarvam.test.ts` | **26 tests, 26 pass, 0 fail** |
| Migration scope | `git diff --name-status afbdc1d..HEAD -- supabase/migrations` | Only `A supabase/migrations/013_dashboard_operations.sql`; 001-012 untouched |
| Additive shared change | `git diff --stat afbdc1d..HEAD -- supabase/functions/_shared/sarvam.ts` | +171 lines, append-only streaming helper; existing tests green |
| Working tree scope | `git status --short src supabase tests docs package.json next.config.mjs` | Clean (no source/test/doc modifications by review) |
| Static/read-only scans | `Select-String` over `src/` + tests/SQL/runbook for direct writes, `console.`, storage, `dangerouslySetInnerHTML`, env reads, secret-shaped literals, synthetic phone patterns | No direct frontend writes/console/storage/dangerous HTML; env reads only `browser-config.mjs`; test phone literals CR-05-12 noted; no secret values printed |
| Hosted checkpoint | Orchestrator-reported in `docs/runbook-phase5.md` Step 7; **not re-executed** | W5-10 hosted static deploy, W5-15 real recording streaming, W5-19 provider-side DPDP confirmation are BLOCKED with partial observations; no secret values recorded; local build/bundle sweep reported by Task 3 not re-run per read-only constraints |

---

## Accepted / Blocked Out-of-Scope Items (not counted as findings)

- **W5-10 hosted static deploy**: no hosting credentials/target chosen during checkpoint; the rebuilt `out/` was served locally with deep-link/redirect checks; AR-2/OPS-06 Vercel Hobby licence-risk choice remains user-accepted. Not counted as a code finding.
- **W5-15 real recording streaming**: seeded baseline has `settings.sarvam_org_id`/`sarvam_workspace_id` NULL, zero `agents` rows and NULL fixture `agent_id`; 404 `recording_unavailable` + UI message and viewer 403 were observed; real playback remains BLOCKED until prerequisites and a real Sarvam recording exist. Not counted as a code finding.
- **W5-19 provider-side DPDP confirmation**: dashboard erase passed on the synthetic fixture; provider-side Sarvam recording retention/archive/export confirmation is external and remains BLOCKED without reported confirmation. Not counted as a code finding.
- **Pre-existing manual/vendor blockers**: Phase 2 Vobiz telephony/test calls, Phase 4 Sarvam console credential/version-commit/audit and timed real-phone calls, production Supabase project creation in Mumbai `ap-south-1`, and accepted PAYG OPS-07 / Vercel Hobby AR-2 / OPS-06 deviations remain outside Phase 5 code review.
- **Fixed orchestrator items**: `da2b9c5` add_contact_note returning-row fix and `bf6986b` handler CORS preflight/allow-origin fix are verified present and covered by tests; only the remaining entry misconfigured guard is reported as CR-05-08.

---

*Review performed read-only against source, tests, fixtures, migration and static analysis only; no `.env.local`, credentials, network, hosted database, npm install/build or Supabase/Sarvam/MCP action was used. No source, test, migration, doc or other file was modified and nothing was committed beyond writing this `05-REVIEW.md`.*

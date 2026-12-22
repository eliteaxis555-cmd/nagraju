# Roadmap: AI Inbound Call Dashboard

## Overview

This roadmap delivers the fixed Sarvam + Vobiz + Supabase (free plan) + static Next.js design in dependency order: Day-0 vendor setup and a secure schema first, then a staging-proven voice agent, then the atomic post-call pipeline and the only mid-call ticket tool, then the staff dashboard screens that work the resulting queue, then editors and the guarded publish/release path, then follow-ups/callbacks/transfers, then the safety-net job lattice with wallet, reports and alerts, and finally hardening, launch acceptance and go-live with the client's number forwarded last. Features whose inputs the client has not yet supplied (start hook full, automatic callbacks, transfers, SLA due times, merge windows, digest, flagged audio archiving) are built in v1 but stay off/null at launch — gated-off is not unbuilt. Provider behaviours the docs leave unresolved (Sarvam/Vobiz unknowns) are settled by staging test calls in Phase 2, publish, outbound-callback and CDR-correlation verification in Phases 6–8, never guessed.

## Phases

**Phase Numbering:**
- Integer phases (1, 2, 3): Planned milestone work
- Decimal phases (2.1, 2.2): Urgent insertions (marked with INSERTED)

Decimal phases appear between their surrounding integers in numeric order.

- [x] **Phase 1: Day-0 Setup, Secure Schema & Seed Foundation** - Vendor wiring, stored webhook config, RLS-protected schema and unconfirmed seed data in place *(closed 2026-12-18 — local build/verification complete; manual/vendor confirmations and accepted deviations tracked in STATE.md / runbook)*
- [ ] **Phase 2: Staging Voice Agent & Test-Call Verification** - Real staging calls prove agent behaviour and settle Sarvam/Vobiz unknowns
- [x] **Phase 3: Atomic Post-Call Pipeline & Call Recording** - Every completed call recorded exactly once with caller, ticket fallback, score, charge and flags *(closed 2026-12-19 — 4/4 plans, verifier passed 5/5 criteria & 21/21 requirements, 116/116 Phase 3 tests, review 12/12 fixed, hosted checkpoint 29/29 pass on test project; production Mumbai project + real Sarvam calls pending manual/Phase 2 telephony)*
- [x] **Phase 4: Live Ticket Tool, Hook Shell & Call-Path Safety** - Mid-call ticket with calm fallback; hook off at launch, lite/full shells staged *(closed 2026-12-20 — 4/4 plans, verifier passed code/local + hosted-endpoint; review 7/7 fixed; 121/121 Phase 4 tests; hosted Step 8 18 pass / 13 BLOCKED manual items: Sarvam console credential selection + agent version commits/audits, Vobiz telephony + timed real calls; keep-warm schedule carried to Phase 8 JOB-10)*
- [x] **Phase 5: Dashboard Reads — Today, Calls, Contacts & Tickets** - Staff work the live queue: Today, call pages with audio, caller timelines, ticket board *(closed 2026-12-20 — 9/9 plans, verifier passed 5/5 criteria & 11/11 requirements, 0 code gaps; review 13/13 resolved; 258 Phase 5 tests + 603 full suite pass; hosted test project migration 013 re-applied/verified and 8 Edge functions deployed v4 ACTIVE; headless-Chrome walkthrough + post-fix regression pass; 3 honest BLOCKED manual rows: W5-15 real audio prereqs/recording, W5-19 provider-side DPDP confirmation, W5-23 partial cross-table Realtime probes; W5-10 hosted Vercel env key fix verified 2026-12-21 on Phase 5 pages and no longer blocked; Phase 2 Vobiz + Phase 4 Sarvam console/real-call blockers and production Mumbai project remain pending)*
- [x] **Phase 6: Editors, Knowledge Publish & Guarded Release** - Branch/catalog/hours editors, confirmed-only publish (manual paste/MCP), guarded release and rollback *(closed 2026-12-21 — 14/14 plans, verifier status passed with 5/5 criteria & 11/11 requirements at code/local, 0 code gaps; review 16 findings dispositioned (10 fixed, 6 accepted/documented, 0 open critical/high/medium); 312 Phase 6 tests + 915 full suite pass; migrations 014 + post-review 015_security_hardening applied and verification SQL passed HTTP 201; 13 Edge Functions ACTIVE verify_jwt:false; local build 14 static pages + bundle sweep clean; 8 honest BLOCKED rows: W6-05 hosted static Phase 6 redeploy (Vercel env key fixed, hosted serves old origin/main Phase 5 commit 43d0734 until local commits pushed/redeployed), W6-16/17 manual Sarvam paste/MCP/staging record, W6-22/23/25/26/32 real-provider pause/resume/release/rollback/version checks blocked on missing Phase 2 deployment/Vobiz + flagged Nagaraj prompt precondition)*
- [x] **Phase 7: Follow-ups, Callbacks & Transfers** - Manual callbacks by default; gated automatic callbacks and transfers after real-phone verification
- [ ] **Phase 8: Safety-Net Jobs, Wallet & Billing, Reports & Alerts** - Retry/reconcile/lost-call lattice, billing, reports, retention and free-plan protection
- [ ] **Phase 9: Hardening, Launch Acceptance & Go-Live** - Full scripted acceptance, then the client number forwarded with the old line as fallback

## Phase Details

### Phase 1: Day-0 Setup, Secure Schema & Seed Foundation
**Goal**: The client-owned Mumbai Supabase project, Sarvam Pro workspace, Vobiz staging wiring and commercial hosting decision are in place, and every table is protected by RLS with seeded unconfirmed data so no later work builds on an insecure or invented foundation.
**Mode:** mvp
**Depends on**: Nothing
**Requirements**: SEC-01, SEC-02, SEC-03, SEC-06, TICKET-01, TICKET-10, CALLER-03, AGENT-16, OPS-06, OPS-07, FOLLOW-03, PRIV-04
**Success Criteria** (what must be TRUE):
  1. A developer/admin can confirm in the vendor consoles that the Supabase project is in Mumbai `ap-south-1` with `server_version` and pg_cron/pg_net versions recorded, Sarvam is on a >=5-concurrent-call tier (Pro minimum), and the hosting target is commercial-licensed or the host-neutral export decision is recorded
  2. The stored Sarvam webhook config exists, its one-time signing secret is captured in Edge Function secrets, and secrets never appear in the browser bundle or git
  3. A signed-in active viewer querying contacts/calls sees phone numbers masked to the last 4 digits, an inactive user is denied access, and only the service role can write calls, wallet entries, webhook events and tool requests
  4. Seeded branch and catalog rows carry `needs_confirmation` flags, and database tests prove the ticket, contact, follow-up and tool-request constraints plus the NULL-safe idempotency unique guards reject duplicate inserts
  5. A smoke run of the shared Sarvam client module and logging setup shows no phone numbers or transcripts in logs
**Plans:** 4/4 plans executed

Plans:
**Wave 1**
- [x] 01-01-PLAN.md — Tracer slice: extensions/core identity migrations, shared Sarvam client + safe logging (AGENT-16, PRIV-04, CALLER-03, SEC-03)

**Wave 2** *(blocked on Wave 1 completion)*
- [x] 01-02-PLAN.md — Full section-5 schema plus D-12 idempotency guards and monotonic triggers (TICKET-01, TICKET-10, FOLLOW-03, CALLER-03)

**Wave 3** *(blocked on Wave 2 completion)*
- [x] 01-03-PLAN.md — RLS policies, least-privilege grants and query-layer viewer masking views (SEC-01, SEC-02, SEC-03, SEC-06)

**Wave 4** *(blocked on Wave 3 completion)*
- [x] 01-04-PLAN.md — Section-4 seed, final runbook/Day-0 checklist, [BLOCKING] manual SQL Editor apply (SEC-06, OPS-06, OPS-07, PRIV-04)

### Phase 2: Staging Voice Agent & Test-Call Verification
**Goal**: A caller ringing the staging number at any hour reaches the Sarvam agent in the client-named languages, hears only confirmed knowledge, and scripted staging test calls settle the provider unknowns (deployment-create shape, paused/outside-window/busy experience, active version switch, hook timing/schema, WAV size, `current_*` timezone, max call length) before live features rely on them.
**Mode:** mvp
**Depends on**: Phase 1
**Requirements**: AGENT-01, AGENT-02, AGENT-03, AGENT-04, AGENT-05, AGENT-06, AGENT-07, AGENT-08, AGENT-09, AGENT-10, AGENT-11, AGENT-12, AGENT-13, AGENT-14, AGENT-15, LIVE-07
**Success Criteria** (what must be TRUE):
  1. A caller to the staging number at any hour (including when the business is closed) is answered 24x7, hears the plain greeting with AI and recording disclosure and no hook dependency, and hears their name only if one was supplied
  2. A caller asking for branch/address details hears only published-block details read digit-by-digit (offered a repeat), is then always asked what product they need, and never hears unconfirmed details or opening hours that are not in the knowledge block
  3. A caller asking switch prices hears brand -> series -> price only from confirmed-unit published prices ("around" where approximate, unit stated, never totals); wires get no price with the Gold/Silver rule; any unlisted or unit-less item gets "the team will confirm" plus a product_followup intent, never a guess
  4. A house-construction caller — including outside Vizag or unsure — is collected place-first, never refused, and has estimate intent extracted; a buyer is invited to the right branch with branch and visit time recorded as a planned visit, not a ticket
  5. Scripted staging test calls on real phones pass per named language and are recorded for the unresolved provider behaviours; abusive/empty calls end quickly, no card/OTP/password is ever requested, all output variables are extracted, and two committed agent versions (hook-off launch version kept) exist
**Plans**: 3/4 plans executed
- [x] 02-01-PLAN.md
- [x] 02-02-PLAN.md
- [x] 02-03-PLAN.md
- [ ] 02-04-PLAN.md

### Phase 3: Atomic Post-Call Pipeline & Call Recording
**Goal**: Every completed call is recorded exactly once after it ends — caller, extracted answers, ticket fallback, manual callback task, lead score, wallet charge, privacy masking and review flags applied together in one transaction, or safely retried.
**Mode:** mvp
**Depends on**: Phase 2
**Requirements**: PIPE-01, PIPE-02, PIPE-03, PIPE-04, PIPE-05, PIPE-06, PIPE-07, PIPE-08, PIPE-09, PIPE-10, PIPE-11, TICKET-02, TICKET-03, TICKET-06, TICKET-07, TICKET-09, CALLER-01, CALLER-02, CALLER-05, WALLET-02, PRIV-01
**Success Criteria** (what must be TRUE):
  1. A valid signed webhook (stored `webhook_id`, timestamp within 5 minutes) finds or creates the caller by E.164 number (one anonymous contact per withheld call), applies alias-never-overwrite name rules, and upserts the call by `interaction_id` with transcript, variables, intent, outcome, quoted items, transferred flag, agent version and catalog version; duplicate or out-of-order replays change nothing twice and no field goes backwards
  2. A bad or expired signature is rejected with 401; when applying fails the raw payload is already saved, the endpoint still returns 200 and the event is marked failed for retry — only failure to save the raw payload returns 500
  3. The post-call fallback links the tool-created ticket or creates one per the decision table (estimate/complaint high, urgency/negative raising complaint priority, product/callback normal), sets a due time only when `sla_hours` is configured, and merges/reopens repeat-caller tickets inside the merge window instead of duplicating
  4. A callback request creates one manual follow-up, `do_not_call=yes` flags the contact and cancels open outbound follow-ups, and lead scoring stores score/band/breakdown/history (empty extraction leaves the score unchanged; spam/do-not-call scores 0 closed)
  5. The call is charged once (ceil billed minutes x rate in force for the call date), its transcript is saved with card-like digits masked, a sub-10-second empty call is marked abandoned, flagged/negative/urgent/empty/mismatched-quote calls land on the review list, and required audio is marked `archive_pending`
**Plans**: 4/4 plans executed
- [x] 03-01-PLAN.md
- [x] 03-02-PLAN.md
- [x] 03-03-PLAN.md
- [x] 03-04-PLAN.md

### Phase 4: Live Ticket Tool, Hook Shell & Call-Path Safety
**Goal**: During a live call the caller gets a ticket noted through the only mid-call tool without the conversation pausing or failing when the backend is slow or down, and the start hook exists off by default with lite/full shells ready to enable only after timed test calls.
**Mode:** mvp
**Depends on**: Phase 3
**Requirements**: LIVE-01, LIVE-02, LIVE-03, LIVE-04, LIVE-05, LIVE-06, CALLER-04, JOB-01, OPS-05
**Success Criteria** (what must be TRUE):
  1. A caller who asks for a callback, estimate or complaint hears a short holding line, then gets the created ticket number repeated back; repeating the same tool call returns the same answer and creates nothing twice
  2. When the tool endpoint is slow, down or the secret is wrong, the caller hears the calm "I have noted your request, the team will contact you" sentence, the conversation continues with no error ever returned to the agent, and the ticket is still created after the call from the extracted answers — the call does not depend on Supabase being up
  3. A staging configuration audit shows no other live behaviour exists: no mid-call branch/price lookup, no callback tool, no on-end hook
  4. The launch agent version runs with the start hook off; lite mode answers instantly with no database read, and full mode supplies caller identity, business status, rota transfer target and blocked/VIP/last-summary/open-ticket variables in one round trip, enabled only after timed off/lite/full test calls
  5. With hook full, a blocked caller is ended politely and still logged; numbers calling more than 10 times a day appear on the review list; and the keep-warm ping keeps the live route answering fast with no 401s
**Plans**: 4/4 plans executed
- [x] 04-01-PLAN.md
- [x] 04-02-PLAN.md
- [x] 04-03-PLAN.md
- [x] 04-04-PLAN.md

### Phase 5: Dashboard Reads — Today, Calls, Contacts & Tickets
**Goal**: Staff can sign in to the dashboard and work the queue from live data: Today priorities, every call with on-demand audio and quoted-vs-published comparison, caller timelines with score-and-why, and the ticket board.
**Mode:** mvp
**Depends on**: Phase 4
**Requirements**: UI-01, UI-02, UI-03, UI-04, UI-05, UI-14, PRIV-02, PRIV-05, CALLER-06, TICKET-05, TICKET-08
**Success Criteria** (what must be TRUE):
  1. Staff sign in by role and a deactivated user loses access immediately; the Today screen ranks estimate requests, complaints/urgent tickets, planned visits, due callbacks, flagged calls, missed/lost calls, possible failed transfers, unanswered questions and low balance, showing near/past-due tickets only when due times are set
  2. Staff can filter the calls list, and on a call page hear audio streamed on demand through the role-checked stream (nothing stored by default), read the masked transcript and extracted answers, compare quoted items against the published list and catalog version, correct the outcome, answer "Transfer answered? yes/no", and star a call for archive
  3. Staff can open a contact timeline of calls, tickets, notes and follow-ups, maintain VIP/block/tags/aliases/notes, see the enquiry score with its why-breakdown, and correct an outcome or lock a score with a reason that is recorded
  4. Staff can move tickets open -> in_progress -> waiting_customer -> resolved -> closed, close estimate tickets with won/lost/no_response plus a note, and see a deactivated assignee's tickets return to the unassigned queue with a manager alert
  5. Staff can erase a contact on request (contact, calls, notes and audio removed, tickets anonymised, erasure logged), and new calls, tickets, follow-ups and wallet entries appear live via Realtime with times displayed in IST and stored in UTC
**Plans**: 9/9 plans executed
- [x] 05-01-PLAN.md
- [x] 05-02-PLAN.md
- [x] 05-03-PLAN.md
- [x] 05-04-PLAN.md
- [x] 05-05-PLAN.md
- [x] 05-06-PLAN.md
- [x] 05-07-PLAN.md
- [x] 05-08-PLAN.md
- [x] 05-09-PLAN.md
**UI hint**: yes

### Phase 6: Editors, Knowledge Publish & Guarded Release
**Goal**: Managers can maintain branches, prices, rota and hours, and publish confirmed-only knowledge to the agent through the manual-assisted paste/MCP path (no unattended authoring API assumed), then release or roll back through a guarded, staging-tested flow with versions visible.
**Mode:** mvp
**Depends on**: Phase 5
**Requirements**: KNOW-01, KNOW-02, KNOW-03, KNOW-04, UI-07, UI-08, UI-09, UI-10, UI-13, OPS-01, OPS-02
**Success Criteria** (what must be TRUE):
  1. A manager/admin can edit brands, series, prices, units, approximate flags and coil notes in the catalog editor (with bulk import and change history) and branch name/sells/phone/address/landmark/hours in the branches editor, seeing `needs_confirmation` badges and the "agent knowledge is out of date" banner after edits; agents and viewers cannot edit
  2. Publishing shows a preview of exactly the confirmed rows included in the knowledge block — confirmed branches, priced series with unit/approximate flag, wire coils, entered hours — with unconfirmed and unit-less rows visibly excluded
  3. A developer applies the generated block by paste or MCP session, commits a new agent version, tests it on staging, then releases to live in a quiet hour through the guarded action (confirmation plus current call count, pause -> update -> resume with the active-PATCH path only if Phase 2 verified it); rollback to the earlier version works the same way, every step is logged, and each call records the versions it ran on
  4. The staff and hours screen manages rota, business hours and holidays, and shows who a transfer would go to right now; hours enter the knowledge text at publish and are used live only by hook-full
  5. The agent screen shows deployment status, version in use, published knowledge version, variables, the start-hook and ticket-tool switches, and Pause/Resume/Release controls, while the settings screen manages users/roles, languages, callback rules, due times, merge window, scoring weights, audio mode, notifications and PII masking
**Plans**: 14/14 plans executed
- [x] 06-01-PLAN.md
- [x] 06-02-PLAN.md
- [x] 06-03-PLAN.md
- [x] 06-04-PLAN.md
- [x] 06-05-PLAN.md
- [x] 06-06-PLAN.md
- [x] 06-07-PLAN.md
- [x] 06-08-PLAN.md
- [x] 06-09-PLAN.md
- [x] 06-10-PLAN.md
- [x] 06-11-PLAN.md
- [x] 06-12-PLAN.md
- [x] 06-13-PLAN.md
- [x] 06-14-PLAN.md
**UI hint**: yes

### Phase 7: Follow-ups, Callbacks & Transfers
**Goal**: Staff can work every callback, message and missed-call follow-up manually by default, while automatic callbacks and transfers stay built but off until the client supplies destination, hours and callback policy and a real-phone test callback verifies outbound caller ID and same-agent dialling.
**Mode:** mvp
**Depends on**: Phase 6
**Requirements**: FOLLOW-01, FOLLOW-02, FOLLOW-04, FOLLOW-05, FOLLOW-06, FOLLOW-07, FOLLOW-08, FOLLOW-09, UI-06
**Success Criteria** (what must be TRUE):
  1. Staff see callbacks, messages and missed calls on the follow-ups screen with requested time/text and mode, and can Call now, snooze, set a time, reassign or close each one; a newer callback request supersedes the caller's older open one
  2. With automatic callbacks off or callback hours/days unset, every callback is a manual staff task showing the caller's requested time, the agent promises no time, and nobody is dialled automatically
  3. When the gated settings are complete, a due callback is resolved (datetime, else parsed IST text, else a needs-a-time manual task), validated at least 5 minutes ahead and within the horizon, adjusted to the next open slot outside hours, claimed once, checked for do-not-call/hours/wallet/open-call, and dialled about 1-2 minutes after due; connected callbacks complete and update the ticket, failures retry to the maximum then land as missed with staff notified
  4. A transfer happens only when a destination number and transfer hours exist and someone is available (hook-full rota picking the destination when on); outside hours or with no number the agent takes a message, creates a ticket and promises no time, and price/address/estimate/visit callers are never transferred
  5. Transfer outcomes are recorded, a caller re-ringing within 30 minutes of a transfer is flagged as a possible failed transfer, and the answered/failed truth is enriched from analytics with the staff yes/no button as the override
**Plans**: 7/7 plans executed
- [x] 07-01-PLAN.md
- [x] 07-02-PLAN.md
- [x] 07-03-PLAN.md
- [x] 07-04-PLAN.md
- [x] 07-05-PLAN.md
- [x] 07-06-PLAN.md
- [x] 07-07-PLAN.md
**UI hint**: yes

### Phase 8: Safety-Net Jobs, Wallet & Billing, Reports & Alerts
**Goal**: No call, ticket, charge or alert is lost when a webhook or job fails: the scheduled safety-net lattice retries and reconciles, wallet and billing stay accurate under free-plan limits, reports answer what callers asked for, and alerts/digests arrive through verified email delivery.
**Mode:** mvp
**Depends on**: Phase 7
**Requirements**: JOB-02, JOB-03, JOB-04, JOB-05, JOB-06, JOB-07, JOB-08, JOB-09, JOB-10, PIPE-12, PIPE-13, PIPE-14, PIPE-15, WALLET-01, WALLET-03, WALLET-04, UI-11, UI-12, PRIV-03, PRIV-06, OPS-03, TICKET-04
**Success Criteria** (what must be TRUE):
  1. A failed webhook event is reprocessed up to 5 times then alerts, a 15-minute reconcile backfills any Sarvam interaction or failed delivery missing from the last 24 hours, and an hourly lost-call check correlates unmatched Vobiz CDR inbound records (number + time window) into missed-call follow-ups with the weekly upload screen kept as fallback
  2. Every scheduled job follows the same pattern — pg_cron SQL guard, then pg_net POST with `CRON_SECRET` and an explicit timeout to its Edge Function — writes a `job_runs` row, is correct in UTC/IST, and missed or failed runs are alerted; an external uptime monitor watches a health endpoint because a paused project cannot alert on itself
  3. Staff can record wallet top-ups with reference and GST on the billing screen, which shows balance, days of credit left, per-call charges and top-up history; alerts fire below the low-balance threshold, at about a day of credit and at zero (balance may go negative to the grace limit while alerts repeat), inbound is never hard-stopped, unconnected outbound calls are never charged, and no provider cost or margin is stored in the client database
  4. The reports screen answers calls by hour/day, intents, brands/series asked about, price enquiries and what was actually quoted (mismatches flag the call for review), estimate requests inside/outside Vizag, visits by branch, unanswered questions, outcomes, average handling time, sentiment, repeat callers, peak concurrency against 70% of the purchased limit, and cost per call
  5. Daily maintenance purges raw payloads older than 7 days and old job logs and alerts at 80% of database/storage; flagged-only audio archiving stays under its cap evicting oldest unstarred first; the weekly export keeps 4 off-project copies; the daily digest sends only when enabled at the client-set time; and ticket/capacity/wallet guard jobs alert only within their configured gates
**Plans**: 10 plans (9/10 complete; 08-10 Task 1 complete, Task 2 blocking human checkpoint pending)
- [x] 08-01-PLAN.md — Wallet billing migration 017, wallet-summary/wallet-topup Edge handlers, credit tracer and tests (complete; 42 Phase 8 tests, full suite 1191, build 16 static pages; hosted apply/deploy pending 08-10)
- [x] 08-02-PLAN.md — Job lattice migration 018, Vault cron auth, Resend HTTPS sender/outbox, health + heartbeat entries, verification SQL and framework tests (complete; 18 Phase 8 framework tests, full suite 1209, build 16 pages; hosted apply/deploy pending 08-10)
- [x] 08-03-PLAN.md — Report aggregation migration 019, shared report rules/handlers/store, six report Edge entries and 19 report tests (complete; 19 report tests, full suite 1228, build 16 pages; hosted apply/deploy pending 08-10)
- [x] 08-04-PLAN.md — Reconcile/lost-call pipeline migration 020, Sarvam analytics reconcile, Vobiz CDR lost-call check/import entries, verification SQL and 23 pipeline tests (complete; 23 pipeline tests, full suite 1251, build 16 pages; hosted apply/deploy pending 08-10)
- [x] 08-05-PLAN.md — Guard jobs migration 021, wallet-guard/ticket-sla/capacity-watch handlers and entries, verification SQL and 16 guard tests (complete; 16 guard tests, full suite 1267, build 16 pages; hosted apply/deploy pending 08-10)
- [x] 08-06-PLAN.md — Retention/audio-archive migration 022, daily-maintenance/audio-archive handlers and entries, verification SQL and retention tests (complete; 62/62 targeted, full suite 1317, build 16 pages; hosted apply/deploy pending 08-10)
- [x] 08-07-PLAN.md — Daily digest and weekly/manual backup migration 023, digest/backup handlers, stores and Edge entries, verification SQL and tests (complete; commits 5129926..07fc91f; hosted apply/deploy pending 08-10)
- [x] 08-08-PLAN.md — Reports/Credit nav, Phase 8 token stylesheet, full Credit screen roles/ledger/top-up/alerts and UI/helper tests (complete; 96/96 targeted, full suite 1291 at completion, build 16 pages; hosted browser walkthrough pending 08-10)
- [x] 08-09-PLAN.md — Pure reports/safety-net helpers, complete Reports screen and admin/manager Safety net & exports zone, static UI and helper tests (complete; commits 3b42262..12df421; 58/58 reports/helpers/credit tests, full suite 1389 after design merge and layout test fix 8a5b0f8, build 24 static pages; browser walkthrough pending 08-10)
- [ ] 08-10-PLAN.md - Task 1 complete (runbook, synthetic fixture/cleanup, phase8-runbook tests; commits e20df4b..87a8341); hosted setup portion of Task 2 completed via Supabase Management API (migrations 017-024 applied, all 7 Phase 8 verification SQLs pass after fixes, 21 Edge Functions deployed JWT-off / 52 total, Vault secret + runtime base URL set, 12 cron jobs active, health 200, live CORS/cron auth observed, fixture load/cleanup zero leftovers; W8-01..07/09/20 marked pass, W8-21/31/32/34 BLOCKED; browser role walkthrough and remaining provider rows Pending/human). Code review 20 findings: 19 fixed + disposition e2321f9; 08-10 remains in progress at human browser/provider checkpoint.
**UI hint**: yes

### Phase 9: Hardening, Launch Acceptance & Go-Live
**Goal**: The plan's scripted acceptance passes on staging and then live, every client data blocker is either confirmed or its feature is verifiably off, and the client's existing number is forwarded to the new line with the old line kept as the first week's fallback.
**Mode:** mvp
**Depends on**: Phase 8
**Requirements**: OPS-04, OPS-08, SEC-04, SEC-05, API-01
**Success Criteria** (what must be TRUE):
  1. A tester ringing real phones passes the full scripted matrix — address, switch prices, wires, unknown items, house construction, purchase/visit, callbacks, complaint/transfer, price change/publish/release and rollback, failure drills, duplicate/out-of-order fixture webhooks, capacity, reconcile/lost-call, billing reconciliation and RLS — on staging and then on live
  2. The client's existing number is forwarded to the new Vobiz number, the first day is watched closely, the old line remains as fallback for the first week, and the pause/rollback path is known to the on-call owner
  3. Every Edge Function group from the plan's API surface exists with its documented authentication, all endpoints are idempotent, and a bundle sweep proves no secret ships in the browser code
  4. The audit log shows score overrides, wallet entries, settings changes, releases, exports and erasures, and a DPDP walkthrough passes: recording notice played, do-not-call honoured, callback hours kept, personal data deletable on request, and no card/OTP/password ever requested
**Plans**: 4 plans (planned, not executed; plan-check PASS after revision; execution waits for Phase 8 completion)
- [x] 09-01-PLAN.md - API surface audit CLI (52 functions/11 groups/auth+idempotency evidence/bundle secret sweep), docs and fail-closed tests (complete; commits 0de36bc..54e236a; 18/18 tests; audit exit 0)
- [x] 09-02-PLAN.md - Migration 024 audit hardening (PII-free wallet-entry and backup-export audit triggers), rollback verification SQL and coverage tests (complete; commits 6726702..78a62dd; 9/9 tests; hosted 024 + verification applied HTTP 201 after unqualified trigger name fix cd30e19)
- [x] 09-03-PLAN.md - DPDP checker CLI, rollback DPDP verification SQL and contract tests (complete; commits c5341b4..9b1ac82; 15/15 tests; hosted phase9_dpdp_verification.sql HTTP 201)
- [ ] 09-04-PLAN.md - Task 1 complete (docs/runbook-phase9.md, tests/phase9-runbook.test.mjs, W9-01..W9-44 all Pending; commits 5133294..230048f; 12/12 tests; full suite 1461). Task 3 blocking human acceptance/go-live checkpoint pending (real phones/Vobiz/Sarvam/Resend/browser/client sign-off)

## Progress

**Execution Order:**
Phases execute in numeric order: 1 → 2 → 3 → 4 → 5 → 6 → 7 → 8 → 9

| Phase | Plans Complete | Status | Completed |
|-------|----------------|--------|-----------|
| 1. Day-0 Setup, Secure Schema & Seed Foundation | 4/4 | Complete (manual/vendor confirmations tracked open; OPS-06/OPS-07 accepted deviations) | 2026-12-18 |
| 2. Staging Voice Agent & Test-Call Verification | 3/4 | In Progress | - |
| 3. Atomic Post-Call Pipeline & Call Recording | 4/4 | Complete (verifier passed 5/5 criteria, 21/21 reqs; review 12/12 fixed; hosted 29/29 on test project; prod Mumbai + real calls pending manual) | 2026-12-19 |
| 4. Live Ticket Tool, Hook Shell & Call-Path Safety | 4/4 | Complete (verifier passed code/hosted-endpoint level; review 7/7 fixed; 13 BLOCKED manual items tracked: Sarvam console credential + version commits/audits, Vobiz real calls) | 2026-12-20 |
| 5. Dashboard Reads - Today, Calls, Contacts & Tickets | 9/9 | Complete (verifier passed 5/5 criteria, 11/11 reqs, 0 code gaps; review 13/13 resolved; 258 Phase 5 tests + 603 full suite; hosted 013 re-applied/verified + 8 functions deployed v4 ACTIVE; 3 BLOCKED manual rows remain: W5-15 real audio, W5-19 provider-side DPDP, W5-23 partial Realtime probes; W5-10 hosted Vercel env key fixed and verified 2026-12-21) | 2026-12-20 |
| 6. Editors, Knowledge Publish & Guarded Release | 14/14 | Complete (verifier status passed: 5/5 criteria & 11/11 reqs code/local, 0 code gaps; review 16 findings 10 fixed/6 accepted documented, 0 open critical/high/medium; 312 Phase 6 tests + 915 full suite; 014 + 015 security hardening applied/verified HTTP 201; 13 functions ACTIVE; local build 14 pages + bundle sweep clean; 8 honest BLOCKED manual/hosted/provider rows: W6-05 hosted Phase 6 redeploy pending local push, W6-16/17 Sarvam apply/staging, W6-22/23/25/26/32 live provider release/rollback/version checks) | 2026-12-21 |
| 7. Follow-ups, Callbacks & Transfers | 7/7 | Complete (verifier status passed: 5/5 criteria & 9/9 reqs code/local, 0 code gaps; review 9/9 fixed/dispositioned; 234 Phase 7 tests + 1149 full suite; build 15 pages + bundle sweep clean; 016 + verification SQL applied/re-applied HTTP 201; 6 Phase 7 functions ACTIVE; 6 honest BLOCKED manual/hosted/provider rows: W7-06 hosted redeploy, W7-19 authenticated dispatch-due, W7-24/W7-34/W7-35 real provider/phone, W7-31 provider transfer-sync) | 2026-12-21 |
| 8. Safety-Net Jobs, Wallet & Billing, Reports & Alerts | 9/10 | In Progress (08-01..08-09 complete; 08-10 Task 1 complete and hosted SQL/deploy/fixture verified via Management API; browser role walkthrough + provider checks pending at human checkpoint; code review 19/20 fixed + disposition; Quiet Intelligence 2.0 merged + Reports/Credit restyled) | - |
| 9. Hardening, Launch Acceptance & Go-Live | 3/4 | In Progress (09-01..09-03 complete and hosted migration 024 + verification SQL applied; 09-04 runbook/tests authored, blocking real-phone/browser/provider acceptance checkpoint pending) | - |

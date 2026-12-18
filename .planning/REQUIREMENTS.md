# Requirements: AI Inbound Call Dashboard

**Defined:** 2026-12-17
**Core Value:** Every inbound call is answered, correctly understood, and turned into either a right answer or a staff action — with nothing invented, nothing lost, and no server to babysit.
**Scope basis:** Technical Implementation Plan v2.0 (full plan as written) plus verification-research corrections dated 2026-12-17.
**Convention:** Requirements tagged `OFF-gated` ship built but disabled by default until the client supplies data or turns a switch on (settings default null/false/off). They are still v1 scope.

## v1 Requirements

### Agent Script & Knowledge (AGENT)

- [ ] **AGENT-01**: Agent answers the business number 24x7 via the Sarvam deployment scheduled 00:00-23:59 IST every day; shop hours never gate whether a call is answered.
- [ ] **AGENT-02**: Agent opens with the plain greeting that discloses AI + recording notice (client-confirmed wording; "Namaste, cheppandi" example) and works with no hook; uses the caller's name only if the hook supplied one.
- [ ] **AGENT-03**: Agent gives branch details (name, what it sells, phone, address, landmark, hours-if-entered) only from the generated knowledge block; reads phone numbers digit by digit and offers to repeat; omits anything unconfirmed.
- [ ] **AGENT-04**: After addressing branch/address information, the agent always asks what product the caller needs.
- [ ] **AGENT-05**: Agent speaks only the client-named languages and starts in the client-chosen one; the agent cannot go live until the languages are named and speech is tested in each.
- [ ] **AGENT-06**: For switches the agent follows brand -> series -> price using only prices in the published block with a confirmed unit; says "around" for approximate prices, states the unit, never adds totals, and treats unconfirmed-unit/unlisted prices as "team will confirm".
- [ ] **AGENT-07**: For wires the agent quotes no wire price: Finolex coils 90/180/300 m with Gold recommended and Silver "not recommended but can be arranged on request" (product_followup ticket); Polycab series Etira/Optima/Suprema/Greenplus with 90/180 m coils; Vijaya named only.
- [ ] **AGENT-08**: For any unlisted brand, series, size or price without a unit the agent never guesses: collects details, creates a product_followup ticket, and says the team will confirm.
- [ ] **AGENT-09**: House-construction flow: asks place first, then name, product requirements and whether a cost estimate is wanted; outside-Vizag or unsure sites still collect everything, flag `outside_vizag`/unknown, and are never refused.
- [ ] **AGENT-10**: Purchase/visit: when the caller wants to buy, the agent invites them to the right branch and records branch + time (`visit_branch`, `visit_time_text`); a planned visit is saved on the call/caller and shown as visit planned on Today, not as a ticket.
- [ ] **AGENT-11**: Agent never asks for card numbers, OTPs or passwords, and ends abusive or empty calls quickly.
- [ ] **AGENT-12**: Opening hours are never stated unless present in the knowledge block; when hours are unknown the agent gives the confirmed branch number; when closed with hours known it says so, takes details or a ticket, and does not transfer.
- [ ] **AGENT-13**: Agent extracts every output variable after each call with the specified enums/fields (`call_intent`, `call_outcome`, `product_category`, `brand`, `series`, `quantity_text`, `customer_name`, `site_place`, `site_in_vizag`, `estimate_required`, `requirements_text`, `visit_branch`, `visit_time_text`, `quoted_items`, `ticket_needed`, `ticket_type`, `ticket_summary`, `unanswered_question`, `sentiment`, `urgency`, `callback_requested`, `callback_time_text`, `callback_datetime`, `callback_number`, `do_not_call`, `call_summary`).
- [ ] **AGENT-14**: Ticket-creation decision table is enforced at both the live tool and the post-call fallback: address-only / answered price / estimate-not-wanted / visit-only / spam -> no ticket; unlisted-or-unconfirmed price/brand/size/person-confirm -> `product_followup` normal; house-construction + estimate wanted -> `estimate_request` high; callback request -> `callback` normal; complaint about past purchase/delivery/bill -> `complaint` high; silent/abandoned -> no ticket; repeat same issue within merge window -> event on open ticket.
- [ ] **AGENT-15**: Transfer decision table is enforced: caller asks for a person/owner/manager, complaint, billing/delivery/warranty, large/contractor order (client-confirm), or unable to answer after two tries -> transfer only if transfers are on and someone is available, otherwise message + ticket; branch-specific staff request and price/address/estimate/visit questions never transfer.
- [x] **AGENT-16**: All Sarvam API calls go through one module with a 15-second timeout, two retries with backoff on 5xx/429, and no blind retry of create calls.

### Tickets (TICKET)

- [x] **TICKET-01**: Tickets carry their own number (`T-0001`), type, priority, status, summary, details JSON, source (`tool`/`post_call`/`manual`), assignee, due time, first-response/resolved timestamps, outcome, resolution note and repeat count.
- [ ] **TICKET-02**: Priority rules: `estimate_request` and `complaint` are high; urgency high or negative sentiment on a complaint raises one level; everything else normal.
- [ ] **TICKET-03**: A due time is set only when `settings.sla_hours` is configured for that priority; otherwise there is no due time and no overdue alert.
- [ ] **TICKET-04**: A new estimate request or complaint always raises an alert; near/past-due alerts fire only when due times are set.
- [ ] **TICKET-05**: Ticket status flow is `open` -> `in_progress` -> `waiting_customer` -> `resolved` -> `closed`; estimate tickets close with outcome `won`, `lost` or `no_response` plus resolution note.
- [ ] **TICKET-06**: When `merge_tickets_hours` is set, the same caller with an open ticket of the same type inside the window adds an event and raises `repeat_count` instead of creating a new ticket.
- [ ] **TICKET-07**: A resolved ticket reopens when the caller rings about it inside the merge window.
- [ ] **TICKET-08**: If an assignee is deactivated, their tickets return to the unassigned queue and a manager is alerted.
- [ ] **TICKET-09**: Ticket creation is convergent and idempotent: one ticket per (call, type) even when the live tool and the post-call pipeline both run; a tool-created ticket is linked; otherwise a ticket is created with source `post_call` when `ticket_needed=yes` or the outcome is `ticket_created`/`message_taken`.
- [x] **TICKET-10**: Schema idempotency guards are in place: partial unique index handling NULL `source_call_id`, a unique key on `tool_requests` (interaction, tool, normalised arguments) and race-safe ticket creation.

### Callers & Scoring (CALLER)

- [ ] **CALLER-01**: A caller contact is created on first contact keyed by E.164 number; a withheld number gets one anonymous contact per call; caller identity comes from the call context, never from what the caller says.
- [ ] **CALLER-02**: A spoken name fills the record only when none is known; a different spoken name is stored as an alias and never overwrites; shared numbers keep multiple aliases.
- [x] **CALLER-03**: Contact records hold phone, name, email, language, aliases, tags, custom JSON, VIP, blocked + reason, do-not-call, call count, last call time/summary, lead status, score, band, score lock and score breakdown.
- [ ] **CALLER-04**: Blocked callers are never helped: with hook full `is_blocked=yes` makes the agent end the call politely (still logged); with hook off, blocking is done at the phone provider when supported; review list suggests blocking numbers calling >10 times/day.
- [ ] **CALLER-05**: Enquiry score 0-100 is computed after every connected call from `settings.scoring` (section 6 weights seeded for the client to adjust); bands hot >=70, warm 40-69, cold 1-39, closed 0; spam/do_not_call scores 0 closed; breakdown and history are stored.
- [ ] **CALLER-06**: A person can correct a call's outcome or lock a score with a reason; both are audit-logged.

### Live Call Path & Switches (LIVE)

- [ ] **LIVE-01**: `create_ticket` is the only mid-call tool: the agent says a short line first; the tool has a short Max wait and a calm failure sentence ("I have noted your request, the team will contact you"); the returned ticket number is saved to a variable and repeated back; lite mode returns a plain noted reply.
- [ ] **LIVE-02**: `create_ticket` is idempotent on interaction id + tool + normalised arguments stored in `tool_requests`; a repeat call returns the same answer and creates nothing twice.
- [ ] **LIVE-03**: No other live behaviour exists: no mid-call branch/price lookup, no callback tool, no on-end hook, no live lookup for callbacks.
- [ ] **LIVE-04**: The live endpoint authenticates with a secret header, rejects anything else, uses one database round trip, answers safely within about 3 seconds on slow work, and never returns an error to the agent.
- [ ] **LIVE-05**: Start-of-call hook switch: `off` (default), `lite` (instant empty answer, reads no DB) and `full` (reads contact, business status from hours/holidays, rota transfer target, blocked/VIP/last summary/open ticket into caller_name, caller_known, language, previous_summary, open_ticket, business_status, transfer_available, transfer_number, is_blocked).
- [ ] **LIVE-06**: Ticket-tool lite mode: the endpoint answers instantly with a plain noted reply and the ticket is created after the call from extracted answers.
- [ ] **LIVE-07**: Two-level switch mechanics: lite modes change only our endpoint and apply on the next call; fully enabling/disabling a hook or tool is agent configuration that requires a committed agent version and a guarded release; two committed versions (with/without hook) are kept; launch is on the hook-off version.

### Call Result Pipeline (PIPE)

- [ ] **PIPE-01**: `webhook-sarvam` verifies the signature and timestamp (older than 5 minutes or bad signature -> 401), stores the raw payload in `webhook_events` with unique (source, interaction_id) so duplicates return 200 immediately, normalises the payload and resolves any callback time; webhook signing uses the stored webhook config (`webhook_id`), not an unsigned inline URL.
- [ ] **PIPE-02**: `apply_inbound_result` runs one transaction: finds or creates the contact (anonymous if withheld), applies name/alias rules, updates call_count/last_call_at/last_summary; upserts the call by interaction_id with times, duration, transcript, variables, intent, outcome, sentiment, urgency, language, product/brand/series, quoted items, visit fields, agent version and published catalog version; no field goes backwards on late or out-of-order events.
- [ ] **PIPE-03**: `transferred` is set when outcome is `transferred` or end reason is `CALL_TRANSFER`; "transfer answered" is stored from the call-page one-click flag.
- [ ] **PIPE-04**: A call under 10 seconds with no extracted answers is marked abandoned; a manual `missed_call` follow-up is created only when `missed_call_task` is on and the number is known.
- [ ] **PIPE-05**: Post-call ticket step links the tool-created ticket, or creates one from `ticket_needed`/outcome, and applies priority + repeat-caller merge rules.
- [ ] **PIPE-06**: Post-call callback step creates a manual callback follow-up when `callback_requested=yes` and none exists yet.
- [ ] **PIPE-07**: Post-call lead-scoring step computes score/band/history for new enquiries; empty extraction leaves the score unchanged.
- [ ] **PIPE-08**: `do_not_call=yes` flags the contact and cancels open outbound follow-ups.
- [ ] **PIPE-09**: Review-list flags are applied for negative sentiment, high urgency, complaint, empty extraction, quoted-price mismatch, and unclear/wrong-language transcript (stored raw, treated as empty where out of enum).
- [ ] **PIPE-10**: The audio step marks `archive_pending` when the audio mode requires archiving.
- [ ] **PIPE-11**: Failure semantics: any apply failure marks the event failed with its error while the function still returns 200 (raw payload already saved); only failure to save the raw payload returns 500.
- [ ] **PIPE-12**: `retry-events` reprocesses failed webhook events every 5 minutes, up to 5 tries, then alerts.
- [ ] **PIPE-13**: `reconcile` runs every 15 minutes, lists Sarvam interactions for the last 24 hours plus failed webhook deliveries, and backfills missing calls through `apply_inbound_result`.
- [ ] **PIPE-14**: `lost-call-check` runs hourly, compares Vobiz call records for the business number with our calls, and turns unmatched inbound records into `missed_call` follow-ups; a weekly report upload screen exists as fallback if records are not accessible by API.
- [ ] **PIPE-15**: Quoted-price safety net: each call's extracted `quoted_items` is compared with the published price list; a missing or differing price puts the call on the review list.

### Transfers, Callbacks & Follow-ups (FOLLOW)

- [ ] **FOLLOW-01**: Transfers stay off until the client supplies a destination number and transfer hours; with hook off the destination is one fixed agent setting and the knowledge text states allowed hours; outside hours or with no number the agent takes a message, creates a ticket and promises no time.
- [ ] **FOLLOW-02**: Transfer outcome is recorded; the call page has a one-click "Transfer answered? yes/no"; a caller who rings again within 30 minutes of a transfer is flagged as a possible failed transfer; ring-out or voicemail counts as failed.
- [x] **FOLLOW-03**: Follow-up records cover kinds callback/message/missed_call/manual with statuses scheduled/dialing/done/missed/needs_review/superseded/cancelled, mode auto/manual, requested text/time, attempts and note; one open callback per caller, a newer one supersedes the old.
- [ ] **FOLLOW-04**: Manual callbacks are the default: when auto is off or callback hours/days are unset every callback is a manual staff task showing the caller's requested time; the agent promises no time and nobody is dialled automatically.
- [ ] **FOLLOW-05**: Staff can Call now, snooze, set a time, reassign or close a follow-up from Today and Follow-ups.
- [ ] **FOLLOW-06**: Automatic callbacks (OFF-gated, needs callback_auto_enabled + hours/days/gap/max attempts/max-days-ahead): resolve time as callback_datetime, else parse callback_time_text relative to call start IST, else manual needs-a-time; require >=5 minutes ahead and within max days ahead; move outside-hours requests to the next open slot marked adjusted while keeping the requested time.
- [ ] **FOLLOW-07**: `dispatch-due` runs every minute when something is due, locks rows with skip-locked, takes at most `max_parallel_instant`, checks do-not-call / callback hours / positive wallet / no open call to the number, marks dialing and places an instant outbound call with caller_name, previous_summary, ticket reason, callback_time_text and call_type=callback about 1-2 minutes after due.
- [ ] **FOLLOW-08**: Callback result handling: connected -> done and the ticket updates from the outcome; not connected -> retry after the gap up to the maximum then missed + staff notified; a new callback request on the call creates a new follow-up.
- [ ] **FOLLOW-09**: When the start hook is in full mode and transfers are on with someone available, the hook picks the transfer destination from `staff_directory` (department, days, from/to, rank); otherwise the fixed number or message+ticket applies.

### Operations, Hours, Releases & Survivability (OPS)

- [ ] **OPS-01**: Business hours per day, per-branch hours and holidays are stored with no rows until the client provides them; they enter the knowledge text at publish and are used live only by hook-full.
- [ ] **OPS-02**: Release workflow: every new agent version (prompt, price publish, switch change) is tested on the staging deployment first, then released to live in a quiet hour via a guarded Release action (confirmation + current call count) that pauses, updates `app_version`, and resumes; rollback is the same with the earlier version; every step is logged and in-progress calls finish.
- [ ] **OPS-03**: Capacity uses the formula peak-hour calls x average minutes / 60 with the plan's scenario table until the client gives real volume; alert at 70% of the plan concurrency limit; weekly peak-concurrency report; confirm Sarvam's limit before launch.
- [ ] **OPS-04**: Go-live plan: forward the client's existing number to the new Vobiz number, watch the first day closely, and keep the old line as fallback for the first week.
- [ ] **OPS-05**: Callers do not depend on Supabase while talking: with hook off and the ticket tool's fallback wording the conversation continues even if the project is slow, paused or down, and the webhook/reconcile record everything once it is back.
- [ ] **OPS-06**: The static Next.js export is host-neutral; because Vercel Hobby is licensed for non-commercial use only, the dashboard is deployed on a commercial-licensed target (Vercel Pro or another free-commercial host) before the client number is forwarded.
- [ ] **OPS-07**: Concurrency sizing is met before launch: Sarvam PAYG's 4 concurrent calls is below the plan's minimum of 5 lines, so a plan allowing >=5 concurrent calls (Sarvam Pro or higher) is selected or volumes are confirmed lower.
- [ ] **OPS-08**: Launch acceptance: the plan's scripted test calls (address, switch prices, wires, unknown items, house construction, purchase/visit, callbacks, complaint/transfer, price change/publish/release, failure drills, fixture webhooks, capacity, release drill, reconcile/lost-call, billing, RLS, go-live) pass on staging and then live.

### Scheduled Jobs (JOB)

- [ ] **JOB-01**: `keep-warm` runs every 5 minutes and pings the live function so tools answer fast (within the free invocation budget).
- [ ] **JOB-02**: `heartbeat` runs hourly, touches the API and records a `job_runs` row; an external free uptime monitor pings a health endpoint because a paused project cannot alert on itself.
- [ ] **JOB-03**: `daily-maintenance` runs at 03:00 IST: deletes raw payloads older than 7 days and old job logs; alerts at 80% of database and file storage.
- [ ] **JOB-04**: `wallet-guard` runs every 5 minutes and raises low-balance and grace-limit alerts.
- [ ] **JOB-05**: `ticket-sla` runs every 5 minutes and, only when due times are set, alerts and escalates near/past-due tickets.
- [ ] **JOB-06**: `capacity-watch` runs every 15 minutes and compares measured concurrency against the plan limit.
- [ ] **JOB-07**: `daily-digest` runs at the client-set time only when enabled: yesterday's calls, tickets, hot leads and planned visits (and missed due times if set) by email (WhatsApp once a sender is confirmed).
- [ ] **JOB-08**: `audio-archive` runs every 5 minutes when audio is pending: copies chosen audio within `audio_archive_cap_mb` (default 600 MB) and evicts the oldest unstarred audio first.
- [ ] **JOB-09**: `weekly-export` runs Sunday 02:00 IST: backup export of contacts, calls (without transcripts), tickets, follow-ups and wallet; keeps 4 and sends a copy to the developer; a manual export is available before major changes.
- [ ] **JOB-10**: Every job is a pg_cron entry that runs a SQL check and then pg_net posts to its Edge Function with a `CRON_SECRET` header; UTC/IST conversion is correct (03:00 IST = 21:30 UTC the previous day); pg_net timeout is explicit and missed/failed runs are alerted on (`job_runs`, `net._http_response`).

### Recordings, Transcripts & Privacy (PRIV)

- [ ] **PRIV-01**: Transcripts are stored on the call; with `mask_pii` on (default) card-like digit runs and numbers after OTP/PIN-like words are masked before saving; audio is not masked.
- [ ] **PRIV-02**: Audio is on-demand by default: the play button calls `recording-stream`, which checks the role, fetches the WAV from Sarvam by URL-encoded interaction_id and streams it; nothing is stored.
- [ ] **PRIV-03**: Archive modes beyond on-demand: `flagged_only` (complaints, negative sentiment, urgent, starred) or `all`; the archive job stays under the cap; `all` is selectable but flagged unsuitable for the free plan.
- [x] **PRIV-04**: No phone numbers or transcripts appear in logs; analytics responses with full numbers are treated as personal data.
- [ ] **PRIV-05**: `contact-erase` removes a person's contact, calls, notes and audio on request and keeps tickets anonymised; the erasure is audit-logged.
- [ ] **PRIV-06**: Retention guardrails: raw webhook payloads are purged after 7 days; oldest transcripts are trimmed under a client-chosen retention period when the database nears its limit.

### Wallet & Billing (WALLET)

- [ ] **WALLET-01**: One prepaid ledger (`wallet_entries`) with kinds topup/usage/adjustment/refund; balance is the sum; admins record top-ups with a reference; GST is recorded on top-up entries and invoiced outside the dashboard.
- [ ] **WALLET-02**: Per-call charge = billed minutes (duration divided by the increment, rounded up) x the client rate in force for the call date; one usage row per call (unique call_id); unconnected outbound calls are not charged; a rate change applies from its `effective_from` and past calls keep their charge.
- [ ] **WALLET-03**: Inbound never hard-stops: alerts fire below `low_balance_amount`, at about one day of credit left, and at zero with balance allowed to go negative down to `negative_grace` while alerts repeat; nothing is switched off automatically and an admin decides whether to pause.
- [ ] **WALLET-04**: Billing shows balance, days of credit left, per-call charges, top-up history and alert settings; our provider cost and margin are never stored in the client database.

### Knowledge Publish & Deployment (KNOW)

- [ ] **KNOW-01**: Editing branches or prices raises `catalog_version` and shows the "agent knowledge is out of date" banner; each change is written to `catalog_changes`/`audit_log`.
- [ ] **KNOW-02**: Publish builds the knowledge block from confirmed rows only (with a preview): confirmed branches with sells/phone/address/landmark/hours-if-entered, confirmed series with brand/price/unit/approximate flag, wire coil lengths and notes, opening/transfer hours if given, and the rule for anything not in the block; unconfirmed rows are left out.
- [ ] **KNOW-03**: Applying the block to the agent uses the Sarvam authoring API/MCP if available, otherwise the developer pastes it; the version is committed, tested on staging, released to live, and the published + agent versions are recorded; every call stores the version it ran on.
- [ ] **KNOW-04**: Deployment functions read status/version (`deployment-sync`), pause, resume and release the deployment with the guarded sequence.

### Dashboard / Frontend (UI)

- [ ] **UI-01**: Users sign in to a static Next.js dashboard; roles are admin, manager, agent and viewer with an `active` flag that ends access immediately when deactivated.
- [ ] **UI-02**: Today (first screen) shows estimate requests waiting, complaints and urgent tickets, planned visits, callbacks due, flagged calls (negative sentiment), missed and lost calls, possible failed transfers, unanswered questions, low balance, and near/past-due tickets only when due times are set.
- [ ] **UI-03**: Calls list filters by intent, outcome, product category, brand, in-Vizag, sentiment, language, date, transferred and flagged; the Call page shows audio, transcript, extracted answers, quoted items + catalog version, linked ticket and cost, and offers correct-outcome, transfer-answered yes/no and star-for-archive.
- [ ] **UI-04**: Contacts screen shows a caller profile with a timeline of calls, tickets, notes and follow-ups, VIP/block/tags, enquiry score with its why-breakdown, notes and the erase entry point.
- [ ] **UI-05**: Tickets screen has a status board and list, filters by type, shows estimate-ticket details (name, place, in-Vizag, requirements, estimate wanted) and closes estimate tickets with won/lost/no_response.
- [ ] **UI-06**: Follow-ups screen lists callbacks, messages and missed calls with requested time and mode, plus Call now, snooze, set-a-time, reassign and close actions.
- [ ] **UI-07**: Catalog editor manages brands, series, prices, units, approximate flags, coil lengths, recommended/on-request notes, `needs_confirmation` badges, bulk import, change history, the out-of-date banner and the Publish button; editing is limited to managers and admins.
- [ ] **UI-08**: Branches editor manages each branch's name, sells, phone, address, landmark and hours with a needs-confirmation badge.
- [ ] **UI-09**: Staff and hours screen manages the rota, business hours, holidays, and shows who a transfer would go to now.
- [ ] **UI-10**: Agent screen shows deployment status, version in use, published knowledge version, variables, the start-hook and ticket-tool switches, Pause/Resume and the guarded Release button.
- [ ] **UI-11**: Billing screen shows balance, days of credit left, per-call charges, top-up history and alert settings.
- [ ] **UI-12**: Reports screen and report functions cover calls by hour/day, intents, brands/series asked about, price enquiries and what was quoted, estimate requests in/outside Vizag, visits planned by branch, unanswered questions, outcomes, average handling time, sentiment, repeat callers, peak concurrency and cost per call.
- [ ] **UI-13**: Settings screen manages users and roles, languages, callback rules, due times, merging window, scoring weights, audio mode, notifications and PII masking.
- [ ] **UI-14**: Dashboard reads use supabase-js under row security and every write goes through an Edge Function; Realtime subscriptions cover calls, tickets, follow-ups and wallet entries; times display in IST and store in UTC.

### Security, Compliance & Audit (SEC)

- [x] **SEC-01**: Row security is on for every table: signed-in active users read; managers/admins write contacts, tickets, follow-ups, branches, price list and settings; agents update assigned tickets and add notes; only the service role writes calls, wallet entries, webhook events and tool requests.
- [x] **SEC-02**: Viewers see phone numbers masked to the last 4 digits, enforced at the query layer.
- [x] **SEC-03**: Secrets (SARVAM_API_KEY, webhook signing secret, tool secret, CRON_SECRET) live in Edge Function secrets only, never in the browser or git; every function checks its auth (JWT + role for user functions, CRON_SECRET for cron, tool secret for live routes, signature for webhooks); all endpoints are idempotent.
- [ ] **SEC-04**: Audit log records score overrides, wallet entries, settings changes, releases, exports and erasures; price and branch changes are logged to `catalog_changes`/`audit_log`.
- [ ] **SEC-05**: India DPDP obligations are met: recording notice in the greeting, honour `do_not_call`, keep to callback hours, delete personal data on request, never request card/OTP/password.
- [x] **SEC-06**: The client-owned project trust boundary is mitigated: contract clause, a Sarvam workspace used only for this client, Sarvam usage alerts, and key rotation if the relationship ends.

### Edge Functions & API Surface (API)

- [ ] **API-01**: The Edge Function surface from section 14 exists across groups (Admin, Contacts, Tickets, Follow-ups, Calls, Live, Deployment, Wallet, Reports, Webhook, Cron) with the documented authentication model.

## v2 Requirements

Deferred to a future release. Tracked but not in the current roadmap.

### Later Platform Steps

- **V2-01**: Our own gateway project holds the Sarvam key (stronger trust boundary).
- **V2-02**: Separate numbers and deployments per department/branch for multi-destination transfers.
- **V2-03**: A live branch/price lookup tool behind its own switch for instant price changes during a call.
- **V2-04**: WhatsApp digest and alert delivery once a WhatsApp sender is confirmed.
- **V2-05**: Automated restore tooling from the weekly backup export.
- **V2-06**: Optional Sarvam platform features not used by v1 (knowledge base, voicemail detection, A-B experiments).

## Out of Scope

Explicitly excluded. Documented to prevent scope creep.

| Feature | Reason |
|---------|--------|
| VPS or any always-on server | All backend runs in Supabase Edge Functions + pg_cron/pg_net; a server adds cost and ops |
| Mid-call branch/price lookup tools | Every live call adds a pause; knowledge is baked into the agent instructions |
| Mid-call callback tool | Callbacks are captured as post-call extracted answers |
| On-end hook | The signed post-call webhook already delivers the result |
| Known-callers CSV upload | Goes stale; the start hook reads the database live when enabled |
| Multiple transfer destinations per agent | Sarvam allows one destination per agent; departments need separate deployments (v2) |
| Storing provider cost or margin in the client database | Commercial separation: wallet holds the client rate only |
| Instant price changes during a live call | Accepted trade for no live lookup; changes land at the next publish/release |
| Hard-stopping inbound at zero credit or auto-pausing the deployment | No caller is dropped for billing; only a human admin may pause |
| Inventing unconfirmed branch details, unit-less/unlisted prices, wire prices, totals, or unentered hours | Nothing invented: unconfirmed/unknown stays silent or is flagged for staff |
| Refusing house-construction callers outside Vizag | Collect everything, flag, staff decide |
| Automatic outbound dialling while auto-callbacks are off, hours unset, or the contact is do_not_call | Client policy unknown + DPDP; manual tasks only |
| Storing all call audio by default | WAV fills the free 1 GB storage tier; audio is on-demand, only chosen calls archived |
| Multi-tenant support / tenant column | One project per client is the deployment model |
| Depending on paid Supabase plan features | Agreed budget is the free plan; design survives pause and slowness |
| Answering in client languages not named or tested | Speech quality is unverified; setup blocker for go-live |
| Defaulting due times, merge windows or missed-call tasks | Unknowns stay null/off until the client sets them |
| Overwriting a known name with a spoken name, or trusting spoken identity | Shared numbers and mis-hearing are normal |
| Sarvam KB / voicemail detection / A-B experiments in v1 | No section 4-15 feature uses them |
| Our own gateway project in v1 | Plan defers it to a later step (V2-01) |

## Plan Corrections Applied (verification research, 2026-12-17)

These override or refine the original plan text; requirements above incorporate them.

1. **Signed webhooks** only work via a stored webhook config (`webhook_id`), not an inline URL. Capture the secret once at setup (PIPE-01, SEC-03).
2. **Sarvam does not document automatic webhook redelivery on 500**; the plan's raw-save-first + `retry-events` + reconcile + manual retry are the reliable path (PIPE-11..PIPE-13).
3. **Deployments can be updated while active** (current docs supersede pause-only). Keep the guarded pause/update/resume as the safe fallback and staging-test the caller experience; this also affects OPS-02.
4. **No public unattended agent-authoring API**; Publish-to-agent is developer-assisted paste or MCP (human OAuth) at launch (KNOW-03).
5. **Webhook payload has no end-reason/transfer field**; derive `transferred` from output variables and enrich from analytics (`forwarded_calls.status`) (PIPE-03, FOLLOW-02).
6. **Sarvam PAYG concurrency is 4** — the plan's >=5-line target needs Sarvam Pro (10 concurrent) or higher (OPS-07).
7. **Vercel Hobby is non-commercial** — deploy the static export on Vercel Pro or another free-commercial host; keep it host-neutral (OPS-06).
8. **Schema idempotency gaps** — add the `tool_requests` unique key, NULL-safe ticket uniqueness, monotonic upserts, and an explicit star/transfer-answered/visit-planned storage design (TICKET-10, PIPE-02, UI-03).
9. **Alert/digest delivery has no sender in the plan** — use a free HTTPS email sender such as Resend (SMTP is blocked in Edge Functions); WhatsApp sender stays v2 (JOB-04, JOB-07, V2-04).
10. **Vobiz CDR API/export is confirmed**; the upload screen stays as fallback (PIPE-14).
11. **Free-plan facts to encode**: 500 MB DB, 1 GB storage (50 MB upload cap), 5+5 GB egress, 500k invocations, 2 active projects, 1-day logs, 7-day pause, no backups, Mumbai `ap-south-1` (OPS-05, JOB-03, JOB-09, SEC-01).

## Traceability

Which phases cover which requirements. Updated during roadmap creation.

| Requirement | Phase | Status |
|-------------|-------|--------|
| AGENT-01 | Phase 2 | Pending |
| AGENT-02 | Phase 2 | Pending |
| AGENT-03 | Phase 2 | Pending |
| AGENT-04 | Phase 2 | Pending |
| AGENT-05 | Phase 2 | Pending |
| AGENT-06 | Phase 2 | Pending |
| AGENT-07 | Phase 2 | Pending |
| AGENT-08 | Phase 2 | Pending |
| AGENT-09 | Phase 2 | Pending |
| AGENT-10 | Phase 2 | Pending |
| AGENT-11 | Phase 2 | Pending |
| AGENT-12 | Phase 2 | Pending |
| AGENT-13 | Phase 2 | Pending |
| AGENT-14 | Phase 2 | Pending |
| AGENT-15 | Phase 2 | Pending |
| AGENT-16 | Phase 1 | Complete |
| TICKET-01 | Phase 1 | Complete |
| TICKET-02 | Phase 3 | Pending |
| TICKET-03 | Phase 3 | Pending |
| TICKET-04 | Phase 8 | Pending |
| TICKET-05 | Phase 5 | Pending |
| TICKET-06 | Phase 3 | Pending |
| TICKET-07 | Phase 3 | Pending |
| TICKET-08 | Phase 5 | Pending |
| TICKET-09 | Phase 3 | Pending |
| TICKET-10 | Phase 1 | Complete |
| CALLER-01 | Phase 3 | Pending |
| CALLER-02 | Phase 3 | Pending |
| CALLER-03 | Phase 1 | Complete |
| CALLER-04 | Phase 4 | Pending |
| CALLER-05 | Phase 3 | Pending |
| CALLER-06 | Phase 5 | Pending |
| LIVE-01 | Phase 4 | Pending |
| LIVE-02 | Phase 4 | Pending |
| LIVE-03 | Phase 4 | Pending |
| LIVE-04 | Phase 4 | Pending |
| LIVE-05 | Phase 4 | Pending |
| LIVE-06 | Phase 4 | Pending |
| LIVE-07 | Phase 2 | Pending |
| PIPE-01 | Phase 3 | Pending |
| PIPE-02 | Phase 3 | Pending |
| PIPE-03 | Phase 3 | Pending |
| PIPE-04 | Phase 3 | Pending |
| PIPE-05 | Phase 3 | Pending |
| PIPE-06 | Phase 3 | Pending |
| PIPE-07 | Phase 3 | Pending |
| PIPE-08 | Phase 3 | Pending |
| PIPE-09 | Phase 3 | Pending |
| PIPE-10 | Phase 3 | Pending |
| PIPE-11 | Phase 3 | Pending |
| PIPE-12 | Phase 8 | Pending |
| PIPE-13 | Phase 8 | Pending |
| PIPE-14 | Phase 8 | Pending |
| PIPE-15 | Phase 8 | Pending |
| FOLLOW-01 | Phase 7 | Pending |
| FOLLOW-02 | Phase 7 | Pending |
| FOLLOW-03 | Phase 1 | Complete |
| FOLLOW-04 | Phase 7 | Pending |
| FOLLOW-05 | Phase 7 | Pending |
| FOLLOW-06 | Phase 7 | Pending |
| FOLLOW-07 | Phase 7 | Pending |
| FOLLOW-08 | Phase 7 | Pending |
| FOLLOW-09 | Phase 7 | Pending |
| OPS-01 | Phase 6 | Pending |
| OPS-02 | Phase 6 | Pending |
| OPS-03 | Phase 8 | Pending |
| OPS-04 | Phase 9 | Pending |
| OPS-05 | Phase 4 | Pending |
| OPS-06 | Phase 1 | Pending |
| OPS-07 | Phase 1 | Pending |
| OPS-08 | Phase 9 | Pending |
| JOB-01 | Phase 4 | Pending |
| JOB-02 | Phase 8 | Pending |
| JOB-03 | Phase 8 | Pending |
| JOB-04 | Phase 8 | Pending |
| JOB-05 | Phase 8 | Pending |
| JOB-06 | Phase 8 | Pending |
| JOB-07 | Phase 8 | Pending |
| JOB-08 | Phase 8 | Pending |
| JOB-09 | Phase 8 | Pending |
| JOB-10 | Phase 8 | Pending |
| PRIV-01 | Phase 3 | Pending |
| PRIV-02 | Phase 5 | Pending |
| PRIV-03 | Phase 8 | Pending |
| PRIV-04 | Phase 1 | Complete |
| PRIV-05 | Phase 5 | Pending |
| PRIV-06 | Phase 8 | Pending |
| WALLET-01 | Phase 8 | Pending |
| WALLET-02 | Phase 3 | Pending |
| WALLET-03 | Phase 8 | Pending |
| WALLET-04 | Phase 8 | Pending |
| KNOW-01 | Phase 6 | Pending |
| KNOW-02 | Phase 6 | Pending |
| KNOW-03 | Phase 6 | Pending |
| KNOW-04 | Phase 6 | Pending |
| UI-01 | Phase 5 | Pending |
| UI-02 | Phase 5 | Pending |
| UI-03 | Phase 5 | Pending |
| UI-04 | Phase 5 | Pending |
| UI-05 | Phase 5 | Pending |
| UI-06 | Phase 7 | Pending |
| UI-07 | Phase 6 | Pending |
| UI-08 | Phase 6 | Pending |
| UI-09 | Phase 6 | Pending |
| UI-10 | Phase 6 | Pending |
| UI-11 | Phase 8 | Pending |
| UI-12 | Phase 8 | Pending |
| UI-13 | Phase 6 | Pending |
| UI-14 | Phase 5 | Pending |
| SEC-01 | Phase 1 | Complete |
| SEC-02 | Phase 1 | Complete |
| SEC-03 | Phase 1 | Complete |
| SEC-04 | Phase 9 | Pending |
| SEC-05 | Phase 9 | Pending |
| SEC-06 | Phase 1 | Complete |
| API-01 | Phase 9 | Pending |

**Coverage:**
- v1 requirements: 116 mapped / 116 total
- Unmapped: 0

---
*Requirements defined: 2026-12-17*
*Last updated: 2026-12-17 after roadmap creation (116/116 mapped, 0 unmapped)*

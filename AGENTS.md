<!-- GSD:project-start source:PROJECT.md -->

## Project

**AI Inbound Call Dashboard**

An inbound AI phone line plus staff dashboard for a Vizag electrical, lighting, sanitary and plumbing retailer with a head office and three branches. Sarvam runs the voice agent that answers the business number, quotes switches from the client's own price list, captures house-construction and cost-estimate enquiries, and invites buyers to a branch. A static Next.js dashboard backed by Supabase (client-owned, free plan) shows every call, caller, ticket and follow-up, holds the branch and price data, generates the agent's knowledge text, tracks a prepaid wallet, and reports what callers ask for.

Built from the client's handwritten call script and the "Technical Implementation Plan: AI Inbound Call Dashboard" v2.0 (17 December 2026).

**Core Value:** Every inbound call is answered, correctly understood, and turned into either a right answer or a staff action — with nothing invented, nothing lost, and no server to babysit.

### Constraints

- **Tech stack**: Sarvam (voice agent) + Vobiz (telephony) + Supabase (Postgres, Edge Functions, pg_cron, pg_net, Storage, Auth, Realtime) + static Next.js. No VPS.
- **Hosting**: Static Next.js export on Vercel. The plan originally specified Cloudflare Pages because Vercel's Hobby tier is licensed for non-commercial use only; the user chose Vercel, so keep the static export host-neutral and settle the plan tier at deploy time.
- **Budget**: Supabase free plan, as agreed with the client. The design must not require a paid tier.
- **Timeline**: Ten-day build plan (plan §19), with named risks: late client answers, illegible handwritten items, Vobiz KYC/activation, agent tuning on real calls, and unresolved Sarvam questions.
- **Latency**: The live call path must stay minimal — the only mid-call tool is `create_ticket`, and the start hook defaults to off, because every live API call adds a pause on the line.
- **Data residency**: Supabase project in the Mumbai region (to be verified as available).
- **Compliance**: India DPDP — honour `do_not_call`, keep to callback hours, delete personal data on request, no phone numbers or transcripts in logs, PII masked in stored transcripts.
- **Trust boundary**: The client owns the Supabase project and can in principle reach functions and secrets. Mitigate with contract terms, a client-only Sarvam workspace, usage alerts, and key rotation.

<!-- GSD:project-end -->

<!-- GSD:stack-start source:research/STACK.md -->

## Technology Stack

## Verdict in one paragraph

## Recommended Stack (verified versions, 2026-12-17)

### Core Technologies

| Technology | Version (verified 2026-12-17) | Purpose | Why / verification status |
|---|---|---|---|
| Sarvam Voice Agents (Samvaad) | API v1 (`/api/app-authoring/v1`, `/api/analytics/v1`, `/api/outbounds/v1`, `/api/scheduling/v1`); no client SDK version pinned — call REST directly from Edge Functions | Voice agent, deployments, analytics, instant outbound callbacks | CONFIRMED — see Sarvam §20 table below. Auth `X-API-Key` on every call |
| Vobiz | REST API `api.vobiz.ai/api/v1/Account/{auth_id}/…` (header auth `X-Auth-ID`/`X-Auth-Token`); Sarvam-side connection via Auth ID + Auth Token + Voice Application (Answer/Hangup URL `https://apps.sarvam.ai/api/app-runtime/v1/channels/vobiz`, POST) | Telephony: inbound number, outbound callbacks, transfers, CDRs | CONFIRMED — Sarvam Vobiz page + Vobiz CDR docs |
| Supabase Postgres | **17.x for new projects** (self-hosted default moved PG15→17 on 2026-06-17; hosted new projects default to 17; existing PG15 projects stay until upgraded). Verify per-project with `show server_version;` | Source of truth; `apply_inbound_result` transaction | CONFIRMED (direction) / MEDIUM (exact minor differs per project — check at project creation) |
| Supabase Edge Functions | Deno-based Edge Runtime (self-hosted runtime latest v1.82.0; upstream Deno latest v2.9.9 — **hosted runtime version is not published as a single number; pin via Supabase CLI, do not hand-roll Deno features beyond CLI defaults**). Free: **150s wall-clock, 2s CPU, 256 MB RAM, 150s idle timeout**, max 100 functions/project free | All backend logic: webhook, tools, cron targets, Sarvam module | CONFIRMED limits (official limits page); runtime version MEDIUM — "Deno 2.x" per CLI/edge-runtime, exact patch UNRESOLVED publicly |
| pg_cron | Upstream latest v1.6.8 (2026); Supabase-packaged version lag possible — verify `extversion` in `pg_extension` after enabling | Scheduled jobs (§11 of plan) | CONFIRMED available on hosted Supabase incl. free (official cron quickstart uses it with pg_net against Edge Functions; no plan gate documented). Exact packaged version: check on the client project |
| pg_net | Upstream latest **v0.20.5** (2026-07-09); docs note API "in beta", reconfiguration supported from v0.12.0+, ≤200 req/s, responses kept 6h, **no PATCH/PUT** | pg_cron → Edge Function HTTP dispatch | CONFIRMED (official pg_net docs). Packaged version on client project: verify via `pg_extension.extversion` |
| Supabase Auth + RLS | Included on free (50,000 MAU free; unlimited total users) | Staff login, roles admin/manager/agent/viewer enforced by RLS; Realtime Postgres Changes respect RLS | CONFIRMED — pricing table + Realtime RLS docs |
| Supabase Realtime | Free: **200 concurrent connections, 100 joins/s & 100 msgs/s (limits page) / 2M messages/month (pricing page), 256 KB broadcast payload, 1,024 KB Postgres-change payload cap** (fields >64 B dropped when cap hit) | Dashboard live updates on calls/tickets/follow-ups/wallet | CONFIRMED — note the two docs describe different metering (rate vs monthly); design to the stricter (100/s, 256 KB) |
| Supabase Storage | Free: **1 GB**, max file upload 50 MB free | Exports + small flagged-audio archive only | CONFIRMED |
| Next.js (static export) | **16.5.3** (npm `latest`, 2026-12-17; React 19.3.1 latest). `output: 'export'` → `out/`; unsupported: Server Actions, cookies(), rewrites/redirects/headers config, ISR, default `next/image` loader, dynamic routes without `generateStaticParams` | Dashboard SPA; all data via supabase-js client + Edge Functions | CONFIRMED — official static-exports guide (updated 2026-12-02) |
| `@supabase/supabase-js` | **2.120.1** (npm latest) | Browser + Edge Function client | CONFIRMED version exists; pin exact in lockfile at scaffold |
| `@supabase/ssr` | **0.12.7** (npm latest) — only if needed; a pure static export has no server session handling, plain supabase-js + Auth tokens is sufficient | (optional) | CONFIRMED version; recommendation: do not add for static export unless a concrete need appears |
| Supabase CLI | **3.7.0** (npm `supabase` latest; `v2.stable` 2.122.1 also published) | Migrations, function deploy, local stack (local: PG17.11, pg_cron 1.6.4, pg_net 0.20.4 reported) | CONFIRMED |
| Resend (email sender for weekly backup) | Free: **3,000 transactional emails/month, 100/day (UTC), 3 verified domains**, HTTPS API (essential: Edge Functions block SMTP ports 25/587) | Weekly off-project backup export delivery to developer | CONFIRMED — official Resend quotas page. Attachment-size limit not verified here; keep export compressed/split (see §5 below) |

### Supporting Libraries

| Library | Version | Purpose | When to Use |
|---|---|---|---|
| (none extra) | — | HTTP to Sarvam/Vobiz/Resend via native `fetch` in Deno/browser | Always — plan §14's single Sarvam module (15s timeout, 2 retries w/ backoff on 5xx/429, no blind create-retry) against native fetch |
| `sharp`/native multithreaded libs | — | **Avoid** | NOT supported in Edge Functions (docs list explicitly) — do not plan audio transcoding in Edge Functions |

## Installation

# Frontend (static export) — pin at scaffold time; versions verified 2026-12-17

# Backend tooling (dev only, not shipped to browser)

## 1. Supabase free plan — claim-by-claim verification

| Plan claim | Status | Verified fact (Dec 2026) | Confidence | Implication for implementation |
|---|---|---|---|---|
| 500 MB database | CONFIRMED | Free: "500 MB database size (Shared CPU • 500 MB RAM)" per project; limit of **2 active projects** | HIGH | 80% alert ≈400 MB as planned; raw-payload 7-day purge stands |
| 1 GB storage | CONFIRMED | Free: 1 GB file storage; **max file upload 50 MB** on free | HIGH | Archive cap + on-demand audio stands; single export files must stay <50 MB (zip/split weekly export) |
| 5 GB egress | CONFIRMED (incomplete) | Free: **5 GB egress + 5 GB cached egress** | HIGH | Plan understates by omitting cached egress — good news; still budget audio streaming against the 5 GB non-cached pool |
| 500,000 Edge Function invocations/mo | CONFIRMED | Free: "500,000 included" invocations; Pro 2M then $2/1M | HIGH | Sizing table (6k/22k/45k at 50/150/300 calls/day) fits with huge headroom; keep-warm 8,600/mo fine |
| 7-day inactivity pause | CONFIRMED (nuanced) | Paused after **low activity over a 7-day period** — not literally zero activity; Supabase emails ~1 week before pausing; "a few user requests to the database each day" typically suffices; paused projects restorable for **1 year** | HIGH | Plan's daily-calls + hourly heartbeat + external monitor is the right defence; a paused project cannot self-alert (monitor must be external) — plan already says this |
| No backups | CONFIRMED | Free: automatic backups "Not included" (Pro 7-day, Team 14-day daily backups; PITR paid add-on) | HIGH | Weekly off-project export is mandatory, not optional |
| Mumbai region | CONFIRMED | Specific regions list includes **South Asia (Mumbai) `ap-south-1`**; region is immutable after creation | HIGH | Create client project in `ap-south-1` at setup; cannot move later except by migration |
| Edge Functions: Deno runtime + wall-clock | CONFIRMED | Deno-based Edge Runtime; **Free wall-clock 150s** (Pro 400s), **2s CPU**, **256 MB**, **150s request idle timeout → 504**, bundle ≤20 MB CLI / 5 MB dashboard-deploy, **100 functions/project on free**, 100 secrets/project, SMTP ports 25/587 blocked | HIGH | All functions must be fast I/O-bound; recording-stream must stream, not buffer whole WAVs against 256 MB; plan's ~40 Edge Functions fit under 100 |
| pg_cron + pg_net on free | CONFIRMED | Official cron quickstart schedules Edge Function invocations via `net.http_post` + pg_cron; **no plan gate documented**; enable via Dashboard Extensions or `create extension … with schema extensions` | HIGH | §11 job design stands. Caveats: `cron.job_run_details` grows forever — schedule its cleanup (official docs warn); pg_net responses kept only 6h; pg_net has no PATCH/PUT (fine — all cron targets are POST) |
| Realtime on free | CONFIRMED | Free: 200 concurrent connections; limits page: 100 msgs/s, 100 joins/s, 100 channels/connection, 256 KB broadcast; pricing page: 2M messages/mo included | HIGH | Staff dashboard (handful of users) is far inside limits; keep payloads small (ids/status, fetch details via query) |
| Auth + RLS | CONFIRMED | Auth included free (no MAU charge until 50k); RLS everywhere is the documented pattern; **Realtime Postgres Changes only send rows the subscribing role could SELECT** | HIGH | Viewer masking must be done in RLS policies/views (Realtime inherits them) — do not rely on client-side masking alone |
| Postgres version (free) | CONFIRMED direction / MEDIUM exact | New hosted projects default to **PG17** (self-hosted default moved 15→17 on 2026-06-17); PG15 projects remain supported until EOL; free projects move to latest minor on restore-from-pause | MEDIUM | Write SQL compatible with PG15–17 (avoid PG17-only syntax if project lands on 15); run `show server_version;` at setup and record it |
| pg_cron / pg_net versions | CONFIRMED upstream / MEDIUM packaged | Upstream pg_cron v1.6.8, pg_net v0.20.5 (latest releases, 2026); Supabase-packaged builds lag upstream by an unknown amount | MEDIUM | After enabling, record `select extname, extversion from pg_extension;` in the project runbook; re-check after restores/upgrades |

## 2. Sarvam AI — §3 contract and §20 [VERIFY] items

| # | Plan claim / §20 item | Status | Verified fact | Confidence | Implementation must |
|---|---|---|---|---|---|
| S1 | Create deployment POST …/deployments, created active | CONFIRMED | POST `…/app-authoring/v1/orgs/{org}/workspaces/{ws}/deployments`; body `name, app_id, app_version, connection_configs[{connection_id, agent_phone_number*}], description?, inbound_config{start_time,end_time,allowed_days[],timezone=Asia/Kolkata}, webhook_config{url|webhook_id, metadata}`; response `status: active` "immediately begins accepting calls" | HIGH | *Docs inconsistency: types say `agent_phone_number`, examples say `phone_numbers[]`. **Verify against a real create call before writing the module** — accept either in staging test, pin the working shape |
| S2 | Update deployment PATCH, "only while paused" (plan §3/§7/§10) | **REFUTED** | PATCH allowed **active or paused**: "Allowed when the deployment is in `active` or `paused` status"; inbound guide: "You can edit a deployment while it is active or paused — update … agent version … without pausing first". Agent *identity* is locked (different agent ⇒ new deployment); `app_version` is updatable | HIGH | Release flow can drop the mandatory pause (safer for callers) — but what happens to **calls in progress during a version switch while active** is UNRESOLVED (see S9). Keep guarded release; test live |
| S3 | Pause/resume PUT …/status {action} | CONFIRMED | PUT `…/deployments/{id}/status` `{action: pause\|resume}`; pause stops **new** calls; inbound guide: "Calls already in progress finish normally" | HIGH | Matches plan §10. Caller experience **during pause / outside window / concurrency-full**: UNRESOLVED (S9) |
| S4 | Webhook deliveries list + retry ≤200/request; attempt_id = interaction_id for inbound | CONFIRMED | List: GET `…/scheduling/v1/orgs/{org}/workspaces/{ws}/deployments/{id}/webhooks` (status running/completed/failed, cursors, limit ≤250). Retry: POST `…/webhooks/retry` `{attempt_ids[]}` max 200, returns 202 async, running skipped. Inbound payload doc: interaction_id "also used as the attempt_id in delivery records and retry requests" | HIGH | Reconcile job (§8.7) can list failed deliveries + retry via API exactly as planned |
| S5 | **Signed deliveries** for inbound deployments (stored webhook config) [VERIFY] | **PARTLY REFUTED — conditional** | Signing exists **only when `webhook_config` references a stored webhook config by `webhook_id`**; inline `url` ⇒ **unsigned**. Signed: headers `Sarvam-Signature: sha256=<hex HMAC-SHA256 of "<ts>.<raw body>">` + `Sarvam-Timestamp` (unix s); docs: "Reject deliveries whose Sarvam-Timestamp is older than five minutes". Webhook config: max **5 per workspace**, ≤10 custom headers, HTTPS only, secret returned **once** at creation | HIGH | Plan §8.1 (signature + 5-min window, 401 on bad) is implementable **only if deployment uses `webhook_id`** — create the webhook config first, store signing secret immediately (irrecoverable), set `webhook_config:{webhook_id, metadata}`. Workspace limit of 5 configs is fine (1 needed). Signature compare must use raw body bytes, constant-time |
| S6 | Retry behaviour if our endpoint 500s [VERIFY] | UNRESOLVED (automatic) / CONFIRMED (manual) | No public doc states automatic retries with backoff for deployment webhooks; documented recovery is **manual/API retry** (`S4`) + delivery records. (The "retry with exponential backoff" guidance found is about *our* calls *to* Sarvam on 429/5xx, not Sarvam→us) | MEDIUM | Do NOT rely on Sarvam auto-retry: on raw-save failure return 500 (harmless), but guarantee recovery via reconcile job listing failed deliveries + retry API (§8.7) and analytics backfill. Ask Sarvam support to confirm auto-retry count |
| S7 | Analytics: interactions list (inbound incl.?), transcript, recording WAV by interaction_id, end reason, transfer visibility [VERIFY] | CONFIRMED | GET `…/analytics/v1/{org}/{ws}/{app_id}/interactions` (date range required, limit ≤1000, `include_transcript=true`, `include_forwarded_calls=true`/`forwarded_only`); item has `channel_direction: inbound\|outbound`, `ended_by` (USER_ENDS/AGENT_ENDS/VOICEMAIL/NO_END_REASON…), `failure_reason`, `audio_url`, `user_contact` (**full unmasked** — personal data), `agent_variables`, `deployment_id`, `app_version`. Transcript: GET `…/transcripts/{interaction_id}`. Recording: GET `…/recordings/{interaction_id}` → `audio/wav`, 404 if none; interaction_id `<YYYYMMDD>/<id>`, slash as-is or `%2F` (plan's URL-encode advice correct). Transfers: `forwarded_calls[]` with status connected/no_answer/busy/failed, destination, timing, `recording_url` (Vobiz legs) — **richer than plan assumed** | HIGH | Reconcile (§8.7) + recording-stream (§12) as planned. Use `include_forwarded_calls` to auto-mark transfer-answered instead of relying solely on staff button (keep button as correction path). Never log `user_contact` |
| S8 | Instant outbound call POST …/outbounds (callbacks) [VERIFY same agent inbound+outbound; caller sees business number] | CONFIRMED API / UNRESOLVED caller-ID | POST `…/outbounds/v1/orgs/{org}/workspaces/{ws}/outbounds` `{app_config:{app_id, app_version, connection_config{connection_id, agent_phone_number}, agent_variables?, app_overrides?}, user_config:{user_phone_number}, webhook_config?}` → `{attempt_id}`. `agent_phone_number` is the dialling identity ⇒ caller-ID = business number **if** that number is attached to the Vobiz connection/app (Vobiz-side) | HIGH (API) / MEDIUM (CLI) | Test callback is still required (§20 "a test callback") to prove CLI + same-agent reuse; agent variables (`caller_name, previous_summary, callback_time_text, call_type`) map to `agent_variables` |
| S9 | What caller hears when paused / outside window / all lines busy; version change without pause; in-progress calls on active update [VERIFY] | UNRESOLVED | Docs say only: outside window "aren't answered by the agent"; paused = "routing suspended"; concurrency overflow "a call that would go past a limit is rejected" (pricing). No described announcement/recording/busy behaviour | LOW (docs silent) | Three timed test calls (paused, outside-window with a narrow test schedule, concurrency-full on staging) before go-live; keep pause-windows short until known. Release-while-active (S2) makes this *less* risky if S2's live test shows in-flight calls unaffected |
| S10 | Start hook: format, timeout, receives caller number?; delays first words? [VERIFY] | PARTLY CONFIRMED | On-start is an **API tool with run-timing `on_start`** (fires before conversation, no LLM loop, cannot use response template): inputs "typically include caller phone number"; response fields map into agent variables/user info. Exact request/response JSON schema, hook timeout, and greeting-delay magnitude are **not in public docs** (hook page is conceptual) | MEDIUM | Plan's default **hook OFF** stands. If lite/full hook is ever enabled: timed test calls off/lite/full measuring time-to-first-audio (plan §20 method is correct); treat hook response schema as discover-by-test (log shape in staging only, no PII) |
| S11 | API tool config: custom headers, Max wait, failure wording [VERIFY] | CONFIRMED | API tool: method/URL/headers/body/query/path + auth types **none/bearer/api_key/basic** (credential via masked secret store, never plain in config); advanced: **Max wait** ("configurable up to 30s" — set short, plan's ~3s approach fits), **If it fails** (what agent says on timeout/error), **Save reply into variables**. Call-context vars: User Identifier (caller number; inbound-populated), Call Transcript, Interaction ID, Call Length. Sarvam egress IPs to allowlist if firewalled: `4.213.167.70`, `35.154.84.150` (Supabase functions need no allowlist) | HIGH | `create_ticket` auth via bearer/api_key secret header = CONFIRMED pattern; set Max wait ≈3s + calm "If it fails" sentence as plan §7 requires; never-error endpoint design stands |
| S12 | Agent authoring API (edit instructions, commit version) for automatic Publish-to-agent [VERIFY] | **UNRESOLVED as REST / CONFIRMED as MCP (human-driven)** | Public REST introduction lists only Deployments/Campaigns/Instant Outbound/Analytics/Tests/KB base URLs — **no public agents-config REST endpoints found**; "Deploy with Code" recipes are dashboard-generated (preview). The **MCP server** (`https://mcp.sarvam.ai/voice-agents`) *does* expose `configure_agent` (prompt/config, merges into draft) + commit-immutable-version + `create_http_tool` etc., but authenticates via **Sarvam SSO OAuth, token reuse 24h, no refresh token**, scoped to one org/workspace per login | HIGH (MCP facts) | **Automated publish from Supabase Edge Function is not currently viable** (no unattended credential; MCP is an operator tool). Launch path: knowledge-publish builds text + preview in dashboard; developer applies via MCP session or Sarvam UI paste (plan's fallback), records version. Revisit if Sarvam publishes agent-config REST. Do not build roadmap tasks assuming API publish |
| S13 | Deployment version change without pause / second deployment trick [VERIFY] | CONFIRMED (no pause needed) | Edit while active allowed (S2); different *agent* needs new deployment (agent locked) | HIGH | Guarded Release = PATCH `app_version` (+ verify status) with audit log; pause→update→resume remains a safe fallback if live test (S9) shows disruption |
| S14 | Agent has current date/time for hours logic [VERIFY] | CONFIRMED | Built-in read-only Sarvam variables on every agent: `current_date`, `current_time`, `current_datetime`, `current_day`, `start_datetime`, `language_name` — populated at call start, insertable via `@` | HIGH | Hours logic with hook OFF can use `current_datetime/day`; timezone of these vars undocumented (assume workspace/IST — verify in test call, e.g. compare vs IST wall clock) |
| S15 | Concurrency limit + inbound pricing incl. any inbound telephony charge [VERIFY] | **CONFIRMED — plan must pick a tier** | Per-minute agent rate (GST excl.): PAYG ₹3.50 (min none) **4 concurrent / 20 calls-min**; Pro ₹3.25 (₹9,999 min) **10/50**; Growth ₹3.15 (₹49,999) **30/150**; Business ₹3.00 (₹1,99,999) **200/800**; Enterprise custom ≥2 lakh min/mo. Agent minute = 60s pulse rounded up (45s=1, 61s=2 — matches plan wallet rounding). Telephony separate: BYO-telephony free from Sarvam (Vobiz bills directly); Sarvam-rented Vobiz ₹0.20/30s pulse; PSTN forwarding ₹0.40/30s; number rental ₹59/30d. Unanswered/busy/failed = **not charged**; voicemail-answered billed. Limits are org-wide; overflow call **rejected** | HIGH | Plan §2 example "plan for at least 5 lines" ⇒ **PAYG (4) is insufficient; Pro (10 concurrent) is the minimum viable tier** at that sizing, Growth if peak grows. Wallet client-rate must exceed (agent rate + Vobiz inbound per-min) — §13 warning stands, now quantifiable once client rate is known. `capacity-watch` alert threshold = 70% of *purchased* tier |
| S16 | Interactions list includes inbound + end reason; webhook shows transfer [VERIFY] | CONFIRMED | `channel_direction=inbound` filterable; `ended_by` includes transfer outcomes via Call Logs End Reason `CALL_TRANSFER`; analytics `forwarded_calls` detail (S7) supersedes webhook-only detection. Inbound webhook payload fields match plan §3 exactly (app_id/version, deployment_id, interaction_id, user/agent numbers E.164, duration, final/output variables, datetimes, transcript role/en_text/indic_text, metadata) | HIGH | As planned; prefer analytics forwarded_calls for transfer-answered truth |
| S17 | Default maximum call length [VERIFY] | CONFIRMED (configurable) | Conversation setting **Max call length ≤60 min** (raised 25→60 in Aug 2026 changelog); default value not stated in docs fetched; at limit agent wraps up + hangs up | MEDIUM | Set explicitly in agent config (e.g. 15–20 min for this use case — confirm with client expectations); do not rely on unstated default |
| S18 | Recording size, retention, browser-openable link [VERIFY] | CONFIRMED retention/link model; size PARTLY | Recordings: single stitched **dual-channel (stereo) WAV**, user=left/agent=right; telephony sample rate **11.025 kHz** (provider-followed, legacy rate). Retention: workspace Data policy (Owner-set); **until set, retained indefinitely**; ladder 0d/1d/15d/30d/45d/60d/90d/180d/365d/730d (0d not yet for Voice Agents); change is **not retroactive**. `audio_url` in interactions: requires sign-in by default; Owner can enable **public signed URLs** (anyone with link; **expire 14 days**, refreshable) | HIGH (retention/links) / MEDIUM (size) | Streaming via recording-stream Edge Function needs no signed-URL toggle (API key server-side) — recommended default; signed URLs only if direct linking is wanted (privacy cost). Set retention explicitly (recommend ≤90d window aligned to archive policy). **Size**: stereo 11.025 kHz ⇒ 8-bit μ-law ≈1.32 MB/min, 16-bit PCM ≈2.65 MB/min — plan's "1–2 MB/min" plausible at low end only; **measure one real WAV in staging** (bytes ÷ duration) and re-run §2 storage maths before enabling any `all` archive mode |
| S19 | Same agent for inbound deployment + instant outbound [VERIFY] | CONFIRMED (API shape) | Outbound takes explicit `app_id+app_version+connection_config` (S8) — nothing restricts reuse of the inbound agent; Vobiz connection serves both directions from one Sarvam connection | MEDIUM-HIGH | Still requires the §20 test callback (voice quality, variables, CLI) |
| S20 | Transfer: one destination/agent? fixed vs variable? detect answered? [VERIFY] | CONFIRMED (better than plan assumed) | **One destination type per agent** (phone E.164 or SIP URI); value **fixed or from an agent variable at runtime** (routing via variable CONFIRMED — hook/campaign column can supply it); supported end-to-end on **Vobiz + Plivo** (Exotel now "supported, needs extra applets" — plan's "not self-serve" is stale but moot, we use Vobiz); End Reason `CALL_TRANSFER`; analytics `forwarded_calls[].status` = connected/no_answer/busy/failed **answers the "did they pick up" question the plan thought unknowable**; destination ringing out = failed transfer (test with real phones) | HIGH | Keep plan's staff "transfer answered" button as override, but default truth from `forwarded_calls`. Variable-bound destination keeps the rota-routing option open without changing the "one destination" constraint |

## 3. Vobiz telephony — verification

| Plan claim / §20 item | Status | Verified fact | Confidence | Implementation must |
|---|---|---|---|---|
| Vobiz inbound + outbound with Sarvam (Auth ID/Token, voice application) | CONFIRMED | Sarvam side: Deploy → Phone Numbers → Add Connection (Vobiz Auth ID + Auth Token from Vobiz Voice → Voice Applications → Overview). Vobiz side: create Voice Application, Answer URL **and** Hangup URL both `https://apps.sarvam.ai/api/app-runtime/v1/channels/vobiz` (POST), attach numbers to the app; numbers must exist **both** sides. Same connection dials out (campaigns/instant) — no separate credentials. **Disable Vobiz call queuing** on the account or outbound calls connect late and mark failed (Sarvam docs warn; Vobiz support can disable) | HIGH | Setup checklist item; queueing-off verification at Day-0 setup |
| Call records API or export (lost-call-check) [VERIFY] | **CONFIRMED — API exists** | CDR API (header auth `X-Auth-ID`/`X-Auth-Token`): `GET /api/v1/Account/{auth_id}/cdr` (filters from/to numbers, dates, `call_direction=inbound\|outbound`, min_duration; pagination ≤100/page; summary block), `/cdr/{call_id}`, `/cdr/search`, `/cdr/recent`, **`/cdr/export` → CSV** (don't send `Accept: application/json`). CDR fields incl. uuid, caller/destination, duration/billsec/ring_time, answer/start/end times, hangup_cause/source, cost, region `ap-south-1`. A CDR is written **only after a call ends** (eventual — poll with lag tolerance) | HIGH | `lost-call-check` job (§8.8) uses CDR API — **the weekly-upload fallback screen is unnecessary**; match inbound CDRs (by number+time window; no interaction_id exists Vobiz-side — correlate on destination number + start time) against `calls` |
| Number forwarding / porting existing client number | PARTLY CONFIRMED | Forwarding client's existing number → new Vobiz number: standard carrier call-forwarding (client's current carrier; keep old line as fallback week 1 per plan §10) — no Vobiz feature needed. **Porting (MNP to Vobiz): "support may be available depending on region and compliance requirements — contact support"** (Vobiz FAQ) | MEDIUM | Go-live plan = forwarding (as plan §10 says); treat porting as a support-led, timeline-unconfirmed path — do not put it on the critical path |
| KYC before live numbers [VERIFY] | CONFIRMED | Organisations: GST number (+ authorised-signatory KYC for certain series); individuals: Aadhaar + PAN. Numbers provision instantly once KYC completes; **trial numbers cannot take inbound calls** (inbound needs active provisioned number). TRAI-compliant | HIGH | Day-0 blocker (plan §19/§21) is real: client GST/PAN/Aadhaar paperwork gates everything telephony |

## 4. Vercel hosting of static Next.js export

| Item | Status | Verified fact | Confidence | Implementation must |
|---|---|---|---|---|
| Next.js static export current | CONFIRMED | `output:'export'` + `next build` → `out/`; deployable on any static host; unsupported list in Core table above; SPA fallback rewrites must be host-configured | HIGH | Keep export host-neutral (plan decision): no Vercel-specific config in app code; version-pin Next 16.5.3 / React 19.3.1 at scaffold and re-check `latest` then |
| Vercel Hobby commercial terms [VERIFY] | **CONFIRMED RISKY — Hobby not usable for this client** | Vercel Terms: "**You shall only use the Services under a Hobby plan for your personal or non-commercial use**" (docs/fair-use echo this; accounts deemed commercial may be suspended). A paid-for client business dashboard is commercial use | HIGH | **Plan correction**: deploy tier decision cannot default to Hobby. Options within the fixed stack: **Vercel Pro — $20/mo platform fee (incl. 1 deploying seat + $20 usage credit), +$20/extra deploying seat** (client-owned Vercel team/account recommended, mirroring client-owned Supabase) — or keep the identical static export on a host whose free tier allows commercial use (plan's original Cloudflare Pages choice). Decide at deploy phase; cost is £0 in code either way because export is host-neutral |
| Static-export limits on Vercel | CONFIRMED (non-issue at this scale) | Hobby: 100 GB Fast Data Transfer, 100 deployments/day, 200 projects; Pro: 1 TB transfer incl., 6,000 deployments/day. A staff-only dashboard's assets are trivial against either | HIGH | No design impact; bandwidth for streamed WAVs is served by Edge Functions/Sarvam, not Vercel (dashboard pages never proxy audio) |

## 5. Recording size + free transactional email

| Item | Status | Verified fact | Confidence | Implementation must |
|---|---|---|---|---|
| WAV ~1–2 MB/min [VERIFY] | PARTLY CONFIRMED | Stereo/dual-channel, 11.025 kHz telephony rate (S18): **≈1.32 MB/min @8-bit μ-law … ≈2.65 MB/min @16-bit PCM**. Bit depth/format not published — exact MB/min UNRESOLVED until measured | MEDIUM | Measure real bytes/min on first staging calls; re-run §2 daily-storage maths; keep `all` archive mode off until measured. On-demand streaming unaffected |
| Free email sender for weekly backup [VERIFY] | CONFIRMED | **Resend free**: 3,000 transactional/mo, 100/day UTC cap, 3 domains, HTTPS API, 30-day data retention in Resend (recipient keeps the mail; that's the off-project copy). Alternatives exist (Brevo/SES free tiers) but unverified here — Resend is the verified pick. **Edge Functions block SMTP 25/587** ⇒ API-based sender is mandatory anyway | HIGH | Weekly-export job sends via Resend HTTPS API from an Edge Function (never SMTP, never from browser, API key in Edge secrets). Keep payload <50 MB (Supabase Storage upload cap is for Storage; mail attachments have their own caps — compress/split, and also store the export file in Storage so email is the off-project *copy*, not the only copy). PII in backup ⇒ send only to developer/client addresses on file; note Resend 30-day retention of mail content |

## Implications for Roadmap (stack-driven)

- **Phase 0/Day-0 setup is on the critical path and mostly vendor-paced**: Vobiz KYC → number → Sarvam connection (Auth ID/Token + voice app, queuing OFF) → Supabase project in Mumbai `ap-south-1` (PG version + `pg_extension` versions recorded) → Sarvam webhook config created (signing secret captured **once**) → Sarvam plan tier chosen (**Pro minimum** for ≥5 concurrent lines) → Vercel-Pro-vs-alternative hosting decision. None of this is code, all of it gates code testing.
- **Staging test-call scripts are verification tasks, not polish**: deployment-create body shape (`phone_numbers` vs `agent_phone_number` ambiguity, S1), webhook signature via `webhook_id`, active-version-switch behaviour (S2/S9/S13), paused/outside-window/busy caller experience (S9), hook timing (S10), outbound callback + CLI (S8/S19), WAV bytes/min (S18), transfer answered detection (S20). Budget a dedicated "Sarvam live-path verification" slice before pipeline features are built on assumptions.
- **Publish-to-agent must be scoped as manual-assisted at launch** (S12): dashboard builds + previews knowledge text and records versions; a developer applies via Sarvam MCP/UI. Do not promise fully automatic publish in roadmap wording.
- **No stack substitutions are needed anywhere** — every correction above is configuration/sequencing within the fixed stack.

## Plan corrections required

## Alternatives Considered

## What NOT to Use

| Avoid | Why | Use Instead |
|---|---|---|
| Inline-`url` webhook config | Deliveries unsigned — §8 signature step impossible | Stored webhook config + `webhook_id` (max 5/workspace) |
| SMTP from Edge Functions (ports 25/587) | Blocked by platform | HTTPS email API (Resend free) |
| `sharp`/multithreaded native libs in Edge Functions | Explicitly unsupported | Stream WAV bytes through; no transcoding server-side |
| Default `next/image` optimisation, Server Actions, `cookies()`, rewrites in Next config | Unsupported under `output:'export'` | Custom/no image loader; host-level SPA fallback; all writes via Edge Functions |
| Assuming Sarvam auto-retries webhooks | Undocumented; only manual/API retry confirmed | Reconcile job: list failed deliveries → retry API (≤200) → analytics backfill |
| Storing all WAVs / `audio_archive_mode=all` on free | 1 GB storage fills in ~1–2 days at 300 calls/day even at 1.3 MB/min | On-demand streaming default; flagged-only archive with cap + eviction (as planned) |

## Stack Patterns by Variant

- Use the Sarvam MCP server from a **developer workstation** (human OAuth, ≤24h token) with dashboard-generated knowledge text; record resulting `app_version`. Do not attempt unattended MCP/API publish from Edge Functions until Sarvam ships a credentialed agent-config REST API.
- Fall back to the plan's guarded pause → PATCH `app_version` → resume in the quietest hour, calls in progress finishing normally (CONFIRMED for pause).
- Forwarding (client carrier → Vobiz number, old line kept 1 week) is the launch path; MNP porting to Vobiz is support-led and timeline-unconfirmed — schedule it as a follow-up, never a launch dependency.

## Version Compatibility

| Package A | Compatible With | Notes |
|---|---|---|
| next@16.5.3 | react@19.3.1 | npm `latest` pair verified 2026-12-17; static-export guide updated 2026-12-02 targets current Next — re-check at scaffold |
| @supabase/supabase-js@2.120.1 | Supabase hosted (PG15–17), Edge Runtime | Pin exact; `next` dist-tag 3.0.0-next.x exists — do not adopt pre-release |
| supabase CLI 3.7.0 | Edge Functions (Deno 2.x runtime), PG17 local stack | CLI bundles its own Edge Runtime locally; hosted runtime patch level ≠ CLI version — accept CLI defaults, avoid bleeding-edge Deno APIs |
| pg_cron (upstream v1.6.8) + pg_net (upstream v0.20.5) | Postgres 15–17 | Packaged versions on the client project may lag upstream — record `extversion` at setup; pg_net reconfig needs ≥0.12.0 (satisfied by any plausible packaged build, still verify) |

## Sources

- Supabase pricing (free limits, regions link, Realtime/Auth/Storage/Edge tables): https://supabase.com/pricing — HIGH
- Supabase Edge Function limits (150s free wall-clock, 2s CPU, 256 MB, SMTP blocked, 100 functions free): https://supabase.com/docs/guides/functions/limits — HIGH
- Supabase regions (Mumbai `ap-south-1`): https://supabase.com/docs/guides/platform/regions — HIGH
- Supabase project pausing (7-day low-activity, 1-yr restore): https://supabase.com/docs/guides/platform/free-project-pausing — HIGH
- Supabase cron + pg_net (free availability, job_run_details growth): https://supabase.com/docs/guides/cron/quickstart , https://supabase.com/docs/guides/database/extensions/pg_net — HIGH
- Supabase Realtime limits + RLS: https://supabase.com/docs/guides/realtime/limits , https://supabase.com/docs/guides/realtime/postgres-changes — HIGH
- Supabase upgrading / PG17 default (2026-06-17), extension versions: https://supabase.com/docs/guides/platform/upgrading , https://supabase.com/changelog — MEDIUM-HIGH
- pg_net releases (v0.20.5), pg_cron upstream (v1.6.8), edge-runtime (v1.82.0), Deno (v2.9.9): github.com/supabase/pg_net/releases et al. — MEDIUM (packaged ≠ upstream)
- Sarvam deployments create/update/status: https://docs.sarvam.ai/api-reference/deployments/{create,update,update-status}.md — HIGH
- Sarvam inbound webhook payload + signing (webhook_id-only, 5-min rule): https://docs.sarvam.ai/voice-agents/api/deployments/webhooks/webhook-payload — HIGH
- Sarvam webhook configs (5/workspace, ≤10 headers, secret-once): https://docs.sarvam.ai/voice-agents/api/webhook-configs/overview — HIGH
- Sarvam webhook list/retry (≤200): https://docs.sarvam.ai/voice-agents/api/deployments/webhooks/{list,retry} — HIGH
- Sarvam analytics interactions/transcript/recording (WAV, forwarded_calls, audio_url): https://docs.sarvam.ai/api-reference/analytics/interactions.md , https://docs.sarvam.ai/voice-agents/api/analytics/recordings — HIGH
- Sarvam instant outbound: https://docs.sarvam.ai/api-reference/instant-outbound/create.md — HIGH
- Sarvam API tools/hooks (Max wait ≤30s, auth types, call-context vars): https://docs.sarvam.ai/voice-agents/build/tools/https-tool.md , https://docs.sarvam.ai/voice-agents/build/on-start-on-end-hooks — HIGH/MEDIUM (hook schema thin)
- Sarvam variables (current_date/time/datetime/day): https://docs.sarvam.ai/voice-agents/build/variables-personalization.md — HIGH
- Sarvam transfer (one destination, fixed-or-variable, Vobiz end-to-end, CALL_TRANSFER): https://docs.sarvam.ai/voice-agents/build/tools/call-transfer.md — HIGH
- Sarvam pricing/limits (₹/min by tier, concurrency 4/10/30/200, telephony pulses): https://docs.sarvam.ai/voice-agents/pricing — HIGH
- Sarvam max call length ≤60m: https://docs.sarvam.ai/voice-agents/build/conversation-settings — HIGH
- Sarvam data retention + signed recording URLs (indefinite default, 14-day links): https://docs.sarvam.ai/api/platform/data-retention , https://docs.sarvam.ai/voice-agents/monitor/call-recordings — HIGH
- Sarvam MCP (configure_agent/commit, 24h OAuth): https://docs.sarvam.ai/voice-agents/mcp.md ; API introduction (base URLs, no agents REST): https://docs.sarvam.ai/voice-agents/api/introduction.md — HIGH
- Sarvam Vobiz connection (voice app URLs, disable queuing): https://docs.sarvam.ai/voice-agents/deploy/telephony/vobiz — HIGH
- Vobiz CDR API (list/export CSV): https://vobiz.ai/docs/cdr — HIGH; FAQs/KYC/porting: https://vobiz.ai/faqs , https://vobiz.ai/docs/compliance/india/kyc — HIGH/MEDIUM
- Next.js static exports (unsupported features): https://nextjs.org/docs/app/guides/static-exports — HIGH
- Vercel Hobby terms/limits + Pro price: https://vercel.com/legal/terms , https://vercel.com/docs/plans/hobby , https://vercel.com/docs/plans/pro-plan — HIGH
- npm registry versions (next 16.5.3, react 19.3.1, supabase-js 2.120.1, ssr 0.12.7, CLI 3.7.0): queried 2026-12-17 — HIGH (point-in-time)
- Resend quotas (3,000/mo, 100/day free): https://resend.com/docs/knowledge-base/account-quotas-and-limits — HIGH

<!-- GSD:stack-end -->

<!-- GSD:conventions-start source:CONVENTIONS.md -->

## Conventions

Conventions not yet established. Will populate as patterns emerge during development.
<!-- GSD:conventions-end -->

<!-- GSD:architecture-start source:ARCHITECTURE.md -->

## Architecture

Architecture not yet mapped. Follow existing patterns found in the codebase.
<!-- GSD:architecture-end -->

<!-- GSD:skills-start source:skills/ -->

## Project Skills

No project skills found. Add skills to any of: `.claude/skills/`, `.agents/skills/`, `.cursor/skills/`, `.github/skills/`, or `.codex/skills/` with a `SKILL.md` index file.
<!-- GSD:skills-end -->

<!-- GSD:workflow-start source:GSD defaults -->

## GSD Workflow Enforcement

Before using Edit, Write, or other file-changing tools, start work through a GSD command so planning artifacts and execution context stay in sync.

Use these entry points:
- `/gsd-fast` for a trivial task inline, with no subagents and no PLAN.md
- `/gsd-quick` for small fixes, doc updates, and ad-hoc tasks
- `/gsd-debug` for investigation and bug fixing
- `/gsd-execute-phase` for planned phase work

Do not make direct repo edits outside a GSD workflow unless the user explicitly asks to bypass it.
<!-- GSD:workflow-end -->

<!-- GSD:profile-start -->

## Developer Profile

> Profile not yet configured. Run `/gsd-profile-user` to generate your developer profile.
> This section is managed by `generate-claude-profile` -- do not edit manually.
<!-- GSD:profile-end -->

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

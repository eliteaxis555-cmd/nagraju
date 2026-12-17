# Architecture Research

**Domain:** AI inbound call dashboard — Sarvam voice agent + Vobiz telephony, all backend in client-owned Supabase (free plan), static Next.js dashboard
**Researched:** 2026-12-17
**Confidence:** MEDIUM — architecture is fixed by the client plan (v2.0, 17 Dec 2026); verification against current Sarvam/Vobiz/Supabase docs finds most of §20's [VERIFY] items confirmable from official docs, four material contradictions with plan assumptions, and a short list that only a staging test call can settle (hook timing/schema, paused/busy caller experience, default max call length).

> Scope note: this file **validates** the plan's fixed architecture. It does not redesign it. Where current docs contradict a plan assumption, the contradiction and the plan's own stated fallback are recorded — the correction is an implementation detail within the plan, not a new architecture.

## Standard Architecture

### System Overview

```
                          PSTN (caller)
                               │
                               ▼
                    ┌──────────────────┐
                    │  Vobiz number    │  voice application:
                    │  (client acct)   │  Answer/Hangup URL →
                    └────────┬─────────┘  Sarvam channel endpoint
                             │ audio / SIP
                             ▼
                    ┌──────────────────┐     ┌─────────────────────────┐
                    │ Sarvam inbound   │────▶│ Sarvam agent (committed │
                    │ deployment       │     │ version): greeting,     │
                    │ 00:00–23:59 IST  │     │ knowledge text baked in,│
                    └────────┬─────────┘     │ output variables,       │
                             │               │ ONE live tool permitted │
              optional start │ hook (OFF      └───────────┬─────────────┘
              by default)    │                             │ create_ticket
                             ▼                             ▼ (mid-call, only live tool)
                    ┌──────────────────────────────────────────────┐
                    │ Supabase project (client-owned, Mumbai)      │
                    │  Edge Functions: tool-create-ticket,         │
                    │  caller-context (optional), webhook-sarvam   │
                    │  Postgres: contacts, calls, tickets,         │
                    │  followups, wallet_entries, webhook_events,  │
                    │  tool_requests, catalog, branches, settings  │
                    │  pg_cron + pg_net: 13 scheduled jobs         │
                    │  Storage: exports, archived audio (capped)   │
                    └──────────▲───────────────────▲───────────────┘
        signed post-call       │                   │ supabase-js reads
        webhook (interaction_  │                   │ under RLS + Auth JWT;
        id)                    │                   │ ALL writes via Edge
                               │                   │ Functions; Realtime
                    ┌──────────┴─────┐   ┌─────────┴───────────────┐
                    │ Static Next.js │   │ Sarvam instant outbound │◀── dispatch-due
                    │ on Vercel      │   │ API (callbacks out,     │    (pg_cron→pg_net)
                    │ (staff browser)│   │ same agent, call_type   │
                    └────────────────┘   │ as agent variable)      │
                                         └─────────────────────────┘
```

Direction is explicit: audio flows caller → Vobiz → Sarvam; **no audio ever touches Supabase**. Supabase sees only (a) optional start-hook / `create_ticket` HTTP calls from Sarvam mid-call, (b) the signed post-call webhook, (c) dashboard traffic from staff browsers, and (d) outbound jobs it initiates. If Supabase is slow/paused/down, calls still answer from the agent's committed version; only the ticket tool degrades to its calm fallback sentence (plan §2, §17).

### Component Responsibilities

| Component | Responsibility | Talks to |
|-----------|---------------|----------|
| Vobiz number + voice application | PSTN termination; routes answered calls to Sarvam's Vobiz channel endpoint; call records (CDR) for every inbound/outbound leg | Sarvam (audio), Supabase jobs (CDR pull) |
| Sarvam inbound deployment | Pins one committed agent version to the business number(s); 24×7 IST window; pause/resume; version update | Vobiz connection, agent runtime, webhook target |
| Sarvam agent (committed version) | Greeting, script, branch/price answers from baked-in knowledge text, transfer decision, `create_ticket` invocation, post-call output-variable extraction | Deployment, Supabase live routes (tool/hook), caller |
| `tool-create-ticket` (Edge Function) | Only mid-call write path besides optional hook. Verifies tool secret, idempotent on interaction_id+tool+args, returns ticket number or calm "noted" sentence | Postgres `tool_requests`, `tickets` |
| `caller-context` (Edge Function, optional) | Start hook (off/lite/full). Full mode: one indexed DB round trip → greeting/known-caller/hours/rota/blocked variables before agent speaks | Postgres contacts/hours/rota |
| `webhook-sarvam` (Edge Function) | Verifies HMAC signature + 5-min timestamp (stored-config deliveries only), saves raw payload first, then calls `apply_inbound_result` | Postgres `webhook_events`, then the Postgres function |
| `apply_inbound_result` (Postgres function) | One transaction: caller upsert, call upsert by `interaction_id`, wallet charge, ticket create/link/merge, callback follow-up, lead score, do-not-call, flags, notifications | All core tables |
| Postgres (schema §5) | Single source of truth: contacts, calls, tickets, followups, wallet ledger, branches, catalog, settings, agents/agent_versions, audit | Everything |
| pg_cron + pg_net jobs (§11) | 13 scheduled jobs; SQL guard-check first, then `net.http_post` to an Edge Function with secret header only when work exists | Edge Functions (job endpoints) |
| Dashboard API Edge Functions (§14) | All staff writes (JWT + role checked server-side); Sarvam calls centralised in one module (15 s timeout, 2 retries on 5xx/429, no blind create-retries) | Postgres, Sarvam APIs |
| Static Next.js dashboard (§15) | Reads via supabase-js under RLS; Realtime subscriptions on calls/tickets/followups/wallet; viewers see masked numbers | Supabase Auth, PostgREST, Realtime |
| Sarvam instant outbound API | Automatic callbacks when enabled (manual by default): any `app_id`+`app_version`+Vobiz connection, `agent_variables` incl. previous summary/ticket reason/`call_type=callback` | Vobiz connection → caller |

### Trust Boundaries and Secrets

| Boundary | Direction | Auth / secret | Notes |
|----------|-----------|---------------|-------|
| Caller → Vobiz → Sarvam | inbound audio | PSTN identity (`user_phone_number`, E.164) supplied by platform, never by caller speech | Caller identity for tickets comes from call context, never from what the caller says (plan §7) |
| Sarvam → live tool/hook | HTTPS from Sarvam | Tool secret header configured in Sarvam tool auth (static header or bearer/api_key via workspace secrets); anything else rejected | Sarvam docs: auth values entered via masked input, stored in workspace secrets, never in tool config |
| Sarvam → post-call webhook | HTTPS POST after call ends | **HMAC-SHA256 only when deployment references a stored webhook config** (`webhook_id`); inline `url` deliveries are **unsigned** | Signing secret returned **once** at config creation — capture it at setup (see Verification #1) |
| Staff browser → Supabase | supabase-js | Publishable key + user JWT; RLS on every table; role from `profiles` | Writes still go through Edge Functions which re-check JWT+role (defence in depth per §14/§15) |
| pg_cron → Edge job functions | `net.http_post` with headers | `CRON_SECRET` header (plan §11/§14); Supabase's documented pattern also sends the project `apikey` header | Cron job SQL lives in `cron.job` — visible to project owner; acceptable under the plan's stated trust boundary, but keep the secret rotatable |
| Supabase → Sarvam APIs | HTTPS, `X-API-Key` | `SARVAM_API_KEY` in Edge Function secrets | One client-only Sarvam workspace; usage alerts; rotate on relationship end (plan §16) |
| Supabase → Vobiz CDR | HTTPS, `X-Auth-ID`/`X-Auth-Token` | Vobiz credentials held in the Sarvam connection; Supabase job needs its own copy if pulling CDRs directly | Auth ID/Token also entered in Sarvam when creating the Vobiz connection |
| Project owner → everything | Dashboard/owner access | Supabase account owner can in principle reach functions and secrets | Plan §16 is explicit: RLS protects against mistakes, not the owner. Mitigations are contractual + client-only workspace + key rotation |

**Secret inventory (Edge Function secrets, never in browser/git):** `SARVAM_API_KEY`, webhook signing secret, tool secret header value, `CRON_SECRET`, service-role key (platform-managed), plus Vobiz Auth ID/Token if the lost-call job pulls CDRs from Supabase.

### Recommended Project Structure

Per plan §5/§14/§15, mapped to Supabase conventions (this is the plan's structure, not a proposal to change it):

```
supabase/
├── migrations/            # §5 schema: extensions (pgcrypto, pg_cron, pg_net),
│                          #   enums, tables, unique indexes, RLS policies,
│                          #   apply_inbound_result(), scoring, views (v_wallet)
├── functions/
│   ├── _shared/           # Sarvam client module (timeouts/retries), auth helpers
│   ├── webhook-sarvam/    # signed post-call pipeline entry (§8)
│   ├── tool-create-ticket/│  live routes: ticket tool (+ lite mode)
│   ├── caller-context/    # start hook (off by default; lite/full modes)
│   ├── knowledge-publish/ # builds knowledge block from confirmed rows (§7)
│   ├── agent-modes/       # start-hook / ticket-tool switches
│   ├── deployment-*/      # sync, pause, resume, release (guarded)
│   ├── users-admin/ settings-update/ staff-update/ hours-update/   # admin group
│   ├── branches-update/ catalog-update/ catalog-import/
│   ├── contacts-*/ tickets-*/ followups-*/ call-review/
│   ├── recording-stream/ export-calls/ wallet-*/ report-*/        # user-facing
│   └── jobs (cron-only)/  # keep-warm, dispatch-due, retry-events, reconcile,
│                          #   lost-call-check, ticket-sla, wallet-guard,
│                          #   capacity-watch, daily-digest, audio-archive,
│                          #   daily-maintenance, weekly-export, heartbeat
src/ (Next.js static export)
├── app/                   # Today, Calls, Call page, Contacts, Tickets,
│                          #   Follow-ups, Catalog, Branches, Staff & hours,
│                          #   Agent, Billing, Reports, Settings (§15)
└── lib/                   # supabase-js client (RLS reads, Realtime subs)
```

### Structure Rationale

- **One live function, several routes** (§14): the mid-call surface is deliberately tiny — one deployable, kept warm by the 5-minute keep-warm ping, so the pause on the line is one round trip.
- **Postgres function for multi-table writes** (§8): `apply_inbound_result` makes the post-call pipeline atomic and replay-safe; Edge Functions stay thin (verify, save raw, normalise, call).
- **~53 planned Edge Functions** (§14 count) against the free-plan ceiling of 100 functions/project — fits, but headroom is finite; group new endpoints under existing functions in later phases rather than minting new ones.

## Architectural Patterns

### Pattern 1: Baked-in knowledge, minimal live path

**What:** Branch/price/hours data is generated from Postgres into a text block inside the agent's committed instructions. No live lookup tools. The only mid-call tool is `create_ticket`; the start hook is off at launch.
**When:** Always in this design (plan §0 decision 3, §7). Price changes take effect at the next release, not instantly — accepted trade.
**Trade-offs:** Zero lookup latency and the agent works with Supabase down; cost is release latency on price changes and a stale-knowledge banner until Publish. Every call records the catalog version in force, and `quoted_items` are compared against the published list (mismatch → review list).

**Example (knowledge block shape, §4/§7):**
```
BRANCHES (confirmed only):
- Head office — electrical goods — phone …, landmark … — hours: …
PRICES (unit confirmed): Legrand Arteor ₹85 per module (approx: no) …
RULE: anything not in this block → "the team will confirm", create product_followup ticket.
```

### Pattern 2: Save-raw-first, then atomic apply (idempotent webhook pipeline)

**What:** `webhook-sarvam` verifies signature/timestamp → inserts raw payload into `webhook_events` (unique on `source, interaction_id`; duplicates return 200 immediately) → normalises → calls `apply_inbound_result` in one transaction → marks processed. On processing failure the raw row remains, function still answers 200, and `retry-events` (5 min, ×5, then alert) plus `reconcile` (15 min pull) recover. Only if the raw save itself fails does it answer 500.
**When:** Every inbound call result (§8). Unique indexes backstop every step: `calls.interaction_id` unique, `one_ticket_per_call_type`, `one_open_callback` (partial), `wallet_entries.call_id` unique, `tool_requests` keyed by interaction+tool+normalised args.
**Trade-offs:** At-least-once delivery becomes exactly-once effect. Cost: raw payloads must be purged at 7 days to protect the 500 MB free database (§2/§11).

### Pattern 3: Two-level switches (endpoint behaviour vs agent version)

**What:** Lite modes (hook-lite answers empty instantly; ticket-lite answers "noted" instantly and defers creation to post-call) change only Supabase endpoint behaviour — effective next call, no Sarvam change. Fully turning a hook/tool on or off changes the agent's configuration, which is versioned: it requires committing a different agent version and pointing the deployment at it (§7).
**When:** Lite = emergency brake during a live call problem. Full on/off = deliberate release on staging first.

### Pattern 4: Cron guard + pg_net dispatch

**What:** Each pg_cron entry runs a cheap SQL existence check (`EXISTS (due followup)`, `EXISTS (failed event)`, …) and only then `net.http_post`s to the job Edge Function with the secret header. pg_cron runs in UTC (03:00 IST = 21:30 UTC the day before).
**When:** All 13 jobs (§11). Keep-warm (5 min, always) and heartbeat (hourly, always) are exempt — they exist to prevent free-plan pausing and to prove liveness to the external monitor.

### Pattern 5: Guarded release with rollback

**What:** Publish builds the knowledge block from confirmed rows only (with preview) → apply to agent draft → commit version → test on staging number → release to live deployment (plan's flow: pause → update `app_version` → resume; rollback = same with earlier version; all steps logged, current call count shown). Different agent = new deployment (agent locked after creation).
**Note:** Current Sarvam docs now allow updating a deployment's version while **active** (see Verification #4) — the plan's pause step is conservative, not required. Verify on staging which behaviour the workspace exhibits before relying on either.

## Data Flow

### Request Flow — inbound call lifecycle

```
Caller dials business number
  → Vobiz voice app (Answer/Hangup URL = Sarvam Vobiz channel endpoint)
  → Sarvam inbound deployment (committed agent version)
      ├─ [optional, OFF by default] on-start hook → caller-context
      │     → input variables filled BEFORE agent speaks → greeting may use name
      ├─ Agent speaks from baked-in knowledge (no DB in path)
      ├─ [only when ticket table calls for one] create_ticket tool
      │     → tool-create-ticket (secret header + call-context vars:
      │        User Identifier, Interaction ID, transcript, call length)
      │     → idempotent insert; returns ticket number or calm fallback
      ├─ [optional] call_transfer (only if destination + transfer hours exist)
      └─ Call ends → output variables extracted by Sarvam
  → POST signed webhook → webhook-sarvam
      → verify HMAC + ≤5 min timestamp → raw save (unique interaction_id)
      → apply_inbound_result (ONE transaction):
          caller upsert · call upsert · wallet usage row ·
          ticket create/link/merge · callback follow-up ·
          lead score + breakdown · do-not-call · flags · notify
  → Dashboard: Realtime push; Today page updates; staff work tickets/follow-ups
```

### Callback flow (outbound)

```
Post-call extraction (callback_requested/time) → followups row (manual by default)
  → [auto mode only] time resolution in IST → validate/adjust to next open slot
  → dispatch-due (pg_cron, 1 min): SQL guard → pg_net → Edge Function
      locks due rows (SKIP LOCKED), ≤ max_parallel_instant, checks do-not-call,
      callback hours, wallet > 0, no open call to that number
  → Sarvam instant outbound POST (app_id/version, Vobiz connection,
      agent_variables: caller_name, previous_summary, ticket reason,
      callback_time_text, call_type=callback)
  → outcome webhook (connected / no_answer / busy / failed) → followup done/retry/missed
```

### Reconciliation flows (the safety net lattice)

1. **retry-events** (5 min): reprocess `webhook_events` in `failed` state, ≤5 tries.
2. **reconcile** (15 min): list Sarvam interactions (last 24 h) + failed webhook deliveries; backfill missing calls through the same `apply_inbound_result`; also the documented manual retry API (≤200 attempt_ids/request) exists for delivery-level redelivery.
3. **lost-call-check** (hourly): Vobiz CDRs for the business number vs `calls` — inbound CDR with no match = call never reached the agent → `missed_call` follow-up (only if enabled). Join key is caller/destination + time window (no shared ID is documented between Vobiz CDR `uuid`/`sip_call_id` and Sarvam `interaction_id`; Sarvam's `provider_identifier` may help — unverified, see Verification #9).

### State Management

```
Postgres (truth) ──RLS reads──▶ supabase-js cache ◀──Realtime (Postgres Changes)── Postgres
       ▲                              │
       │ service_role writes          │ user writes
Edge Functions (webhook, tools,     Edge Functions (dashboard API):
  jobs, Sarvam client)                JWT + role checked, audit_log written
```
Realtime Postgres Changes deliver rows only to clients whose RLS policies allow the read — the dashboard's Today/Calls views are consistent with what each role may query, with no extra channel plumbing.

### Key Data Flows

1. **Mid-call ticket:** agent → tool (context vars substituted by Sarvam) → one indexed insert → ticket number saved into agent variables → agent repeats number to caller. Tool failure → "If it fails" sentence; post-call pipeline creates the ticket from extracted answers anyway.
2. **Post-call record:** webhook → raw store → atomic apply → caller/call/wallet/ticket/score/flags/notification in one commit. Nothing is half-recorded.
3. **Knowledge publish:** dashboard edit → `catalog_version`++ + stale banner → Publish builds block (confirmed rows only) → agent draft → commit → staging test → deployment version update → `published_catalog_version` recorded; every call stores the version it ran on.
4. **Wallet:** top-up rows (+) and one usage row per connected call (−, `call_id` unique) → balance = sum (`v_wallet`). Inbound never hard-stops at zero; alerts repeat, admin decides on pause.
5. **Audio:** play button → `recording-stream` Edge Function (role-checked) → Sarvam Get-recording WAV streamed through; nothing stored unless archive mode copies flagged calls under the MB cap.

## Scaling Considerations

Sizing is scenario-based until the client supplies volume (plan §2): 50/150/300 calls/day at 3 min average → ~6k/22k/45k Edge invocations/month against the 500k free allowance; database ~12/40/80 MB/month against 500 MB with 7-day raw-payload purge and 80% alerts.

| Scale | Architecture Adjustments |
|-------|--------------------------|
| 50 calls/day | As designed. Keep-warm ≈8,600 invocations/month is the floor cost of staying unpaused |
| 150–300 calls/day | Still within free tiers per §2 table; watch egress (audio streaming) and DB growth; trim transcripts under client retention if near 400 MB |
| Peak concurrency (busiest hour × avg min ÷ 60; e.g. 30×3÷60 ≈ 1.5 → plan ≥5 lines) | Sarvam plan concurrency limit is per-workspace (UNRESOLVED value — Verification #13); `capacity-watch` alerts at 70% of the agreed limit; callers beyond the limit hear busy/nothing (exact experience UNRESOLVED) and surface via lost-call-check |

**First bottleneck:** free-plan storage/egress if audio were archived indiscriminately — already mitigated by on-demand streaming + capped flagged-only archive.
**Second bottleneck:** Edge Function count (≤100/project free) and the 150 s free wall-clock limit — job functions must stay short or fan out; Sarvam-client calls already carry 15 s timeout + bounded retries.

## Anti-Patterns

### Anti-Pattern 1: Live price/branch lookup tools mid-call

**What people do:** Add `get_price` / `get_branch` tools so prices are always current.
**Why it's wrong:** Every mid-call API call adds a pause on the line (Sarvam's own guidance); Supabase is client-owned free-tier and can be slow/paused — the call path must not depend on it. The plan explicitly rejects this (§0, PROJECT Out of Scope).
**Instead:** Bake confirmed data into the committed agent version; Publish on change; record catalog version per call.

### Anti-Pattern 2: Trusting caller-stated identity

**What people do:** Let the agent pass a caller-supplied name/number into `create_ticket`.
**Why it's wrong:** Spoofable; breaks audit and do-not-call.
**Instead:** Identity comes from Sarvam call context (User Identifier = caller number on inbound), substituted by the platform at request time.

### Anti-Pattern 3: Processing the webhook before saving it

**What people do:** Parse → apply → save, or return non-200 on processing errors hoping the provider retries.
**Why it's wrong:** Automatic redelivery on HTTP failure is **not documented** for Sarvam inbound webhooks (only a manual retry API) — see Verification #2. A failed apply would lose the call.
**Instead:** Raw-save first, answer 200, recover via retry-events + reconcile (plan §8 already does this; keep it).

### Anti-Pattern 4: Unsigned webhook endpoint from an inline URL

**What people do:** Configure the deployment with `webhook_config: {url}` (as in plan §3's body sketch) and assume deliveries are signed.
**Why it's wrong:** Sarvam signs **only** deliveries made through a stored webhook config referenced by `webhook_id`; inline-URL deliveries are unsigned (Verification #1).
**Instead:** Create the stored webhook config first, capture the signing secret once, reference it by ID.

### Anti-Pattern 5: Pausing the deployment to change anything

**What people do:** Pause → edit → resume for every version bump, per the plan's original §7/§10 flow.
**Why it's wrong (now):** Current docs allow editing an active deployment incl. `app_version`; pausing stops new calls from being answered, and what paused callers hear is undocumented (Verification #5). Unnecessary pauses are unanswered calls.
**Instead:** Verify the workspace's behaviour on staging; prefer the no-pause update the docs describe, keep pause/resume only as an explicit operator choice.

## Integration Points

### External Services

| Service | Integration Pattern | Notes |
|---------|---------------------|-------|
| Sarvam Voice Agents | `X-API-Key` header; org/workspace in paths; deployments, instant outbound, analytics, webhook delivery APIs | Agent locked per deployment; version pinned per deployment |
| Vobiz | Auth ID/Token connection in Sarvam; voice app Answer/Hangup → Sarvam channel; CDR API for lost-call check | Transfer supported end-to-end on Vobiz; queuing must be off for outbound (Vobiz support can disable) |
| Supabase | Postgres + Edge Functions + pg_cron/pg_net + Storage + Auth + Realtime, Mumbai (`ap-south-1`) | Free: 500 MB DB, 1 GB storage, 5 GB egress, 500k Edge invocations/mo, 100 functions, paused after 1 week inactivity, no automatic backups |
| Static host (Vercel per PROJECT.md) | Static Next.js export; supabase-js talks directly to Supabase | Plan originally said Cloudflare Pages (Vercel Hobby = non-commercial only [VERIFY terms] — settle tier at deploy; export stays host-neutral) |
| Email/WhatsApp alerts | Digest + notifications from job functions | Free email sender for weekly backup copy is UNRESOLVED in plan §11/§20 — confirm a sender at setup |

### Internal Boundaries

| Boundary | Communication | Notes |
|----------|---------------|-------|
| Edge webhook → Postgres | Single function call `apply_inbound_result(jsonb)` | Transaction boundary = the whole post-call apply; idempotency keys per table |
| Dashboard writes → Edge Functions | HTTPS + user JWT | Role re-checked server-side; audit_log for score overrides, wallet, settings, releases, exports, erasures |
| pg_cron → job Edge Functions | SQL guard → `net.http_post` (async, fires after commit) | Response readable in `net._http_response` for 6 h if debugging |
| Knowledge publish → Sarvam | No documented API (Verification #3) | Manual paste by developer is the plan's fallback; deployment version update IS documented |

## Integration Verification Status (§20 [VERIFY] items)

Checked 2026-12-17 against official docs. **CONFIRMED** = documented behaviour matches the plan's assumption. **REFUTED** = docs contradict the plan; plan fallback noted. **UNRESOLVED** = docs silent/thin; verify by staging test call as the plan prescribes.

| # | Item | Status | Evidence / resolution |
|---|------|--------|------------------------|
| 1 | Signed deliveries for inbound deployments; signature/timestamp mechanics | **CONFIRMED with condition** — signed **only** via stored webhook config (`webhook_id`); inline `url` = unsigned. HMAC-SHA256 over `"<timestamp>.<raw body>"`, headers `Sarvam-Signature: sha256=<hex>` + `Sarvam-Timestamp`; reject >5 min (docs explicitly recommend the plan's 5-min rule). Signing secret returned once at config creation; ≤10 custom headers; ≤5 configs/workspace. ⚠️ Plan §3's create-body sketch uses inline `url` — must switch to stored config. | https://docs.sarvam.ai/voice-agents/api/deployments/webhooks/webhook-payload.md ; https://docs.sarvam.ai/voice-agents/api/webhook-configs/overview.md |
| 2 | Whether Sarvam retries failed webhook deliveries (plan §8: "answer 500 so Sarvam retries") | **UNRESOLVED, leaning REFUTED** — docs describe delivery records (`running/completed/failed`) and a **manual** retry API (≤200 attempt_ids, for inbound the attempt_id = interaction_id). No automatic-retry behaviour is documented. Plan fallbacks already cover it: raw-save-first + 200, retry-events job, reconcile pull, + manual retry API available. Do not rely on 500-triggered redelivery. | https://docs.sarvam.ai/voice-agents/api/deployments/webhooks/retry.md ; https://docs.sarvam.ai/voice-agents/api/deployments/webhooks/list.md |
| 3 | Start hook: format, timeout, caller number, delays first words | **Partially CONFIRMED / format UNRESOLVED** — on-start lifecycle hook fires before conversation begins and maps response fields into agent variables "before the agent speaks" (delay by construction; magnitude needs the plan's timed test call off/lite/full). Caller number: input variables populate from telephony metadata, and tool call-context User Identifier is populated on inbound calls. Timeout: API-tool Max wait configurable up to 30 s. Exact on-start request/response JSON schema is thin in docs → capture with a staging test call. | https://docs.sarvam.ai/voice-agents/build/on-start-on-end-hooks.md ; https://docs.sarvam.ai/voice-agents/build/tools/https-tool.md ; https://docs.sarvam.ai/voice-agents/build/variables-personalization.md |
| 4 | API tool config: custom headers, Max wait, failure message, call context | **CONFIRMED** — static headers + body/params/path configurable; auth none/bearer/api_key/basic via masked workspace secrets; "Max wait (timeout)" up to 30 s; "If it fails" message on timeout/error; "Save reply into variables". Call-context vars: User Identifier (caller number, inbound), Call Transcript (so far), Interaction ID, Call Length — substituted live at request time via `@` picker. Mid-call hit = pause; agent should say something first (plan already scripts this). | https://docs.sarvam.ai/voice-agents/build/tools/https-tool.md |
| 5 | Agent authoring API / MCP to edit instructions & commit version automatically | **REFUTED as documented** — current public API reference lists deployments, campaigns, webhooks, analytics, boards, tests, BYOK — no agent-content CRUD/commit endpoints. The Sarvam MCP server exposes **model APIs only** (STT/TTS/LLM/Document AI…), no voice-agent authoring tools. → Plan fallback stands: developer pastes the generated block in the dashboard. (Unverified whether undocumented internal endpoints exist — ask Sarvam support; do not build on them.) | https://docs.sarvam.ai/voice-agents/api/llms.txt ; https://docs.sarvam.ai/api/developer-tools/mcp.md |
| 6 | Deployment version change without pause; what callers hear paused/outside window/busy | **Version-without-pause CONFIRMED (plan REFUTED)** — PATCH allowed in `active` or `paused`; inbounds guide: edit incl. version while active, in-progress calls finish; Dec 2026 changelog: "Edit Active Campaigns and Deployments Without Pausing". Caller experience when paused/outside window/all-lines-busy: **UNRESOLVED** — docs say paused stops routing and outside-window calls "aren't answered", with no tone/announcement described → test call in each state (plan §20 already prescribes this). | https://docs.sarvam.ai/voice-agents/api/deployments/update.md ; https://docs.sarvam.ai/voice-agents/deploy/inbounds.md |
| 7 | Agent has current date/time; default maximum call length | **Date/time CONFIRMED** — built-in read-only vars `current_date`, `current_time`, `current_datetime`, `current_day`, `start_datetime`, populated at call start. **Max length:** configurable, ends call at set minutes **up to 60**; the **default value is not documented → UNRESOLVED** (set explicitly in agent settings; plan §17 "maximum length applies" holds). | https://docs.sarvam.ai/voice-agents/build/variables-personalization.md ; https://docs.sarvam.ai/voice-agents/build/conversation-settings.md |
| 8 | Interactions analytics includes inbound + end reason; webhook shows transfer | **Inbound CONFIRMED; end-reason partial; webhook REFUTED** — attempts = "one outbound dial or one inbound connection"; interactions carry `channel_direction` inbound/outbound, `deployment_id`, `app_version`, transcript/recordings. Transfer: Call Logs show End Reason `CALL_TRANSFER` and transferred-leg status/recording; `forwarded_calls[].status ∈ connected/no_answer/busy/failed` — **answered-transfer detection is available via analytics** (better than the plan's manual yes/no). But the **inbound webhook payload schema has no end_reason/transfer field** → plan §8's "end reason is CALL_TRANSFER" trigger must instead use output var `call_outcome=transferred` + analytics enrichment in reconcile. API field naming (`end_reason` filter vs `ended_by` response) → confirm on test call. | https://docs.sarvam.ai/voice-agents/api/analytics/overview.md ; https://docs.sarvam.ai/voice-agents/api/analytics/interactions.md ; https://docs.sarvam.ai/voice-agents/build/tools/call-transfer.md ; https://docs.sarvam.ai/voice-agents/api/deployments/webhooks/webhook-payload.md |
| 9 | Transfer: one destination per agent, fixed or from variable; detect answered | **CONFIRMED** — one destination *type* per agent (phone E.164 or SIP URI), value static **or** bound to an agent variable resolved at runtime (on-start hook/campaign column) — exactly the plan's hook-on rota-pick design. Vobiz supported end-to-end, no extra setup. Answered detection via `forwarded_calls.status/filtered CALL_TRANSFER` in analytics (see #8); destination must answer or it looks failed — test with real phones. | https://docs.sarvam.ai/voice-agents/build/tools/call-transfer.md |
| 10 | Same agent for inbound deployment + instant outbound callbacks; caller ID outbound | **CONFIRMED at API level** — instant outbound POST takes any `app_id`+`app_version` + `connection_config{connection_id, agent_phone_number}`; no documented exclusion of inbound-deployed agents; deployments even carry `channel_direction: inbound_outbound`. `call_type` is **not** an API field — pass it as an agent variable (plan's intent works). Presented number = `agent_phone_number` (echoed in webhook `channel_info`); on Vobiz caller ID must be an owned number → test call to confirm what the customer sees, incl. any Indian outbound (140-series/DLT) constraints. | https://docs.sarvam.ai/voice-agents/api/instant-outbound/create.md ; https://docs.sarvam.ai/voice-agents/api/instant-outbound/webhook-payload.md ; https://www.vobiz.ai/docs/faq/from-number-not-owned |
| 11 | Vobiz call records API/export | **CONFIRMED** — `GET /api/v1/Account/{auth_id}/cdr` (filters: direction, numbers, dates; pagination+summary), `.../cdr/{call_id}`, `.../cdr/recent`, and `.../cdr/export` → CSV. Fields incl. caller/destination, start/answer/end, duration/billsec, hangup cause. Lost-call-check can poll the API; manual weekly upload fallback unnecessary. Join to Sarvam interactions by number+time (no shared call ID documented). | https://www.vobiz.ai/docs/cdr.md |
| 12 | Vobiz↔Sarvam inbound wiring | **CONFIRMED** — add Vobiz Auth ID/Token as Sarvam connection; Vobiz voice app Answer+Hangup URL both `https://apps.sarvam.ai/api/app-runtime/v1/channels/vobiz` (POST); numbers must exist on **both** sides; outbound uses same connection (disable Vobiz call queuing or late connects mark failed). | https://docs.sarvam.ai/voice-agents/deploy/telephony/vobiz.md |
| 13 | Sarvam concurrency limit + inbound pricing/telecom charges | **UNRESOLVED** — no numeric limit found in public docs (plan §2/§20: confirm with Sarvam plan/billing pages + invoices before launch; wallet math depends on it). | Plan §2/§20 (verify with Sarvam) |
| 14 | Recording: browser-openable link, retention, WAV size | **Mostly CONFIRMED** — interactions carry `audio_url`; Get-recording returns `audio/wav` by interaction_id (`/` accepted raw or `%2F`). Path format `<YYYYMMDD>/<id>` confirmed. Retention: workspace Owner-set policy (default **indefinite until set**; ladder 1d–24mo; changing policy is not retroactive) → plan §12 "archive important calls early" is right; set/check the policy at setup. Public signed URLs are opt-in, expire 14 days. WAV 1–2 MB/min still UNRESOLVED (measure on test calls). | https://docs.sarvam.ai/voice-agents/api/analytics/overview.md ; https://docs.sarvam.ai/api/platform/data-retention.md |
| 15 | Supabase free: pg_cron+pg_net → Edge pattern; Edge limits; Realtime RLS; Mumbai | **CONFIRMED** — official example: `cron.schedule` → `net.http_post` to Edge Function with headers (plan adds `CRON_SECRET` alongside the documented `apikey` header; cron precision = 1 min, ≤8 concurrent jobs recommended, each ≤10 min). Edge free limits: 100 functions/project, 150 s wall clock, 256 MB RAM. Free tier: 500k invocations/mo, 500 MB DB, 1 GB storage, 5 GB egress, paused after 1 week inactivity, no automatic backups. Realtime Postgres Changes respect table RLS. Mumbai = `ap-south-1` specific region (region immutable after creation). | https://supabase.com/docs/guides/database/extensions/pg_net ; https://supabase.com/docs/guides/cron ; https://supabase.com/docs/guides/functions/limits ; https://supabase.com/pricing ; https://supabase.com/docs/guides/realtime/authorization ; https://supabase.com/docs/guides/platform/regions |

## Suggested Build Order (dependency implications for roadmap phases)

Derived from plan §19 (10-day build) expressed as must-exist-before constraints. Each phase unlocks the next; nothing here adds scope.

| Order | Must exist first | Why (dependency) |
|-------|------------------|------------------|
| 0. Day-0 setup (client-owned blockers) | Vobiz account/KYC + number + voice app; Sarvam client-only workspace + Vobiz connection; Supabase Mumbai project; **stored webhook config with signing secret captured**; client §21 answers (hours, languages, price units, transfer dest, confirmed script items) | Every later test call needs both telephony sides wired; the signing secret is shown **once** — losing it forces config rotation; unconfirmed data must stay out of the knowledge block |
| 1. Schema + RLS + seed | §5 tables/indexes/policies, `apply_inbound_result` skeleton, branches/catalog loaded flagged `needs_confirmation` | Webhook, tool, dashboard, and jobs all write/read these tables; RLS-first avoids retrofit |
| 2. Agent v1 on staging | Variables/output vars, knowledge block from confirmed rows, ticket-tool config (secret, Max wait, If-it-fails, context vars), staging deployment + test number, scripted test calls | The committed agent version pins tool/hook configuration — dashboard polish must not precede a testable agent; also settles UNRESOLVED items #3/#6/#7/#8 empirically |
| 3. Post-call pipeline | `webhook-sarvam` + `apply_inbound_result` with fixture webhooks (normal/duplicate/bad-signature/abandoned/withheld) | Dashboard is empty without recorded calls; idempotency indexes from phase 1 make fixture replay safe |
| 4. Live path | `tool-create-ticket` (on + lite), optional `caller-context`, `agent-modes` switches | Depends on tool config pinned in phase 2 and `tool_requests` from phase 1; deliberately after pipeline so post-call creation is the proven fallback |
| 5. Dashboard reads | Login/roles, Calls list + call page (audio on demand), Contacts, Tickets board, Today | Reads need real data flowing (3) and RLS (1); Realtime subscriptions on the four live tables |
| 6. Editors + publish/release | Branches/Catalog editors, `knowledge-publish`, guarded `deployment-release` (+rollback) | Publish consumes editor output; release flow tested on staging deployment first (phase 2) before touching live |
| 7. Follow-ups + callbacks | Followup engine (manual first), `dispatch-due`, instant-outbound integration | Needs followups/wallet tables (1), outbound agent path verified by test callback (#10), and wallet-positive guard (3) |
| 8. Safety-net jobs + reports + wallet | reconcile, lost-call-check (Vobiz CDR), retry-events, capacity-watch, wallet-guard/alerts, reports, audio archive job, weekly export, heartbeat + external monitor | Each job presupposes its source table/pipeline; lost-call-check needs `calls` populated; capacity-watch needs the §13 limit answered |
| 9. Hardening + go-live | §18 test plan (failure drills, role/RLS matrix, 50-call billing reconciliation), number forwarding, old line kept 1 week | Forwarding is last: everything above is proven on staging/parallel number first |

Phase-ordering rationale for the roadmap: **data plane before glass** (phases 1–4) because the dashboard's entire value is showing recorded calls; **staging agent before live release tooling** (2 before 6) because a version pin is immutable once deployed; **manual callbacks before automatic** (7) because auto-dial depends on wallet, hours, and the same-agent outbound verification.

## Architectural Risks and Contradictions

| # | Risk / contradiction | Severity | Plan's stated fallback / resolution |
|---|----------------------|----------|-------------------------------------|
| R1 | **Signed-webhook assumption vs inline URL** (§3 sketch vs §8 step 1): inline-URL deliveries are unsigned — treating them as signed either rejects real calls (401) or, worse, accepts anything if verification is skipped | High | Use stored webhook config (`webhook_id`) from setup; capture signing secret once; fixture-test bad-signature path (§18.11) |
| R2 | **500→retry assumption** (§8 step 5): automatic redelivery undocumented; manual retry API is the documented mechanism | Medium | Already layered: raw-first save, retry-events job, reconcile pull; add delivery-list check (failed status → retry API) to reconcile |
| R3 | **Pause-before-update assumption** (§7/§10): superseded by docs (active deployments editable) — but workspace behaviour may lag docs | Medium | Keep guarded release flow, but verify on staging; prefer no-pause update once confirmed; paused-caller experience is UNRESOLVED — pause only in quiet hours either way |
| R4 | **No agent authoring API/MCP** for Publish (§7 step 2): automatic publish cannot be built on documented APIs | Medium | Plan fallback: developer pastes generated block; commit/test/release steps remain API-driven. Revisit if Sarvam ships authoring endpoints |
| R5 | **Webhook has no transfer/end-reason field** (§8 transferred flag): `CALL_TRANSFER` arrives via analytics/call logs, not the webhook | Medium | Derive `transferred` from output var `call_outcome`; enrich `transfer_answered` from analytics `forwarded_calls.status` during reconcile; manual yes/no stays as staff override |
| R6 | **Start-hook cost unknown**: delays first words by construction (before agent speaks); exact schema/timeout behaviour thin in docs | Medium | Hook **off by default**; lite/full modes exist; plan §18.10 times greeting off/lite/full on real calls before any full-mode launch |
| R7 | **Concurrency limit & inbound pricing unconfirmed** (§2/§13/§20): wallet rate viability and busy behaviour rest on unverified numbers | Medium | Confirm with Sarvam plan/billing pre-launch; capacity-watch at 70% of agreed limit; lost-call-check catches overflow calls as follow-ups |
| R8 | **Default max call length undocumented** (cap 60 min documented) | Low | Set explicitly in agent settings at build; test a long call (§18.12) |
| R9 | **Free-plan operational fragility**: 1-week inactivity pause, no backups, 500 MB DB, 100-function cap, 150 s Edge wall clock | Medium | Heartbeat + keep-warm + external uptime monitor; weekly export off-project; 7-day raw purge; 80% alerts; audio on-demand. All already in plan §2/§11 — treat as launch checklist, not enhancements |
| R10 | **Trust boundary**: client owns Supabase project (and can reach secrets); cron SQL holds `CRON_SECRET` | Accepted | Plan §16 mitigations: contract clause, client-only Sarvam workspace, usage alerts, key rotation; optional later gateway project |
| R11 | **`interaction_id` format drift**: docs show `<YYYYMMDD>/<id>` with slash; some examples show time-suffixed ids — treat as opaque string, URL-encode when path-building | Low | Confirmed both raw and `%2F` accepted by analytics; store verbatim, never parse |
| R12 | **Outbound caller ID / India calling rules** for automatic callbacks (owned-number rule confirmed; 140-series/DLT specifics not verified here) | Medium | Test callback before enabling auto mode (Verification #10); manual mode is the default until then |

## Sources

- Client plan: `.planning/reference/technical-plan-v2.txt` (Technical Implementation Plan v2.0, 17 Dec 2026) — §§1, 3, 5, 7, 8, 9, 11, 14, 15, 16, 20
- Sarvam docs (docs.sarvam.ai), accessed 2026-12-17: inbound webhook payload + signature verification; webhook configs overview; https-tool (API tool); on-start/on-end hooks; variables & personalization; conversation settings; call transfer; inbound deployments; deployment update API; webhook delivery list/retry APIs; analytics overview + interactions API; instant outbound create + webhook payload; campaign lifecycle; Vobiz telephony guide; data retention; MCP server page; voice-agents API index (llms.txt)
- Vobiz docs (www.vobiz.ai/docs): CDR API; caller-ID FAQ
- Supabase docs (supabase.com/docs + pricing): pg_net; Cron; Edge Functions limits; Realtime Authorization; Available regions; Pricing (free-tier numbers)
- Project context: `.planning/PROJECT.md`

---
*Architecture research for: AI Inbound Call Dashboard (fixed Sarvam + Vobiz + Supabase design)*
*Researched: 2026-12-17*

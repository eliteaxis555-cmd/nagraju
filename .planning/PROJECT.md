# AI Inbound Call Dashboard

## What This Is

An inbound AI phone line plus staff dashboard for a Vizag electrical, lighting, sanitary and plumbing retailer with a head office and three branches. Sarvam runs the voice agent that answers the business number, quotes switches from the client's own price list, captures house-construction and cost-estimate enquiries, and invites buyers to a branch. A static Next.js dashboard backed by Supabase (client-owned, free plan) shows every call, caller, ticket and follow-up, holds the branch and price data, generates the agent's knowledge text, tracks a prepaid wallet, and reports what callers ask for.

Built from the client's handwritten call script and the "Technical Implementation Plan: AI Inbound Call Dashboard" v2.0 (17 December 2026).

## Core Value

Every inbound call is answered, correctly understood, and turned into either a right answer or a staff action — with nothing invented, nothing lost, and no server to babysit.

## Business Context

- **Customer**: The retailer (head office + lighting, sanitary/plumbing, Jaguar branches). Staff work the dashboard; the owner pays.
- **Revenue model**: Client prepays a per-minute wallet at the client rate; our cost per minute is tracked outside the client's database.
- **Success metric**: Every call recorded with correct extracted answers; estimate requests and complaints surfaced same-day; zero calls lost to project downtime or a wrong spoken price.
- **Strategy notes**: `Technical Implementation Plan AI Inbound Call Dashboard (Sarvam + Supabase) (2).pdf` in the repo root is the authoritative spec.

## Requirements

### Validated

(None yet — ship to validate)

### Active

- [ ] Inbound calls answered by the Sarvam agent with a plain greeting, recording notice, and branch/price knowledge generated from the database
- [ ] Every completed call stored once by `interaction_id` with transcript, extracted variables, intent, outcome, quoted prices, and the catalog version in force
- [ ] `create_ticket` as the only mid-call tool, idempotent, with a calm fallback sentence on any failure
- [ ] Post-call webhook pipeline (signature + 5-minute window) that atomically applies caller, call, wallet charge, ticket, callback, lead score, flags and notifications
- [ ] Ticket rules per the plan's decision table: estimate_request/high, product_followup/normal, complaint/high, callback/normal, plus merge and reopen windows
- [ ] Lead scoring 0–100 with stored breakdown and human override
- [ ] Branch, catalog, staff rota, business hours and holidays editors with needs-confirmation badges and change history
- [ ] Knowledge-text builder and Publish-to-agent flow with a guarded pause → version update → resume release and rollback
- [ ] Today page: estimate requests, complaints/urgent, planned visits, due callbacks, flagged calls, missed/lost calls, possible failed transfers, unanswered questions, low balance
- [ ] Calls list and call page: audio on demand, transcript, extracted answers, quoted items vs published list, correct-outcome, transfer-answered
- [ ] Contacts with timeline, VIP/block/tags, aliases, score-and-why, and contact-erase
- [ ] Follow-ups: manual callbacks by default, optional automatic callbacks with hours/days/retry/attempt rules
- [ ] Call transfers only when a destination and transfer hours exist; otherwise message + ticket
- [ ] Wallet ledger, per-call charges at the client rate, low-balance alerts, never a hard stop
- [ ] Reports: volume, intents, products/brands asked, price enquiries and what was quoted, estimate requests in/outside Vizag, unanswered questions, outcomes, AHT, sentiment, repeat callers, peak concurrency, cost per call
- [ ] Scheduled jobs on pg_cron + pg_net: keep-warm, dispatch-due, retry-events, reconcile, lost-call-check, ticket-sla, wallet-guard, capacity-watch, daily-digest, audio-archive, daily-maintenance, weekly-export, heartbeat
- [ ] Free-plan protection: raw payload purge at 7 days, 80% storage alerts, weekly off-project backup export, external uptime monitor
- [ ] Role-based access (admin/manager/agent/viewer) with RLS everywhere and masked numbers for viewers

### Out of Scope

- VPS or any always-on server — the plan's central constraint; all backend logic lives in Supabase
- Storing our provider cost or margin in the client's database — commercial separation, enforced by design
- Instant price changes during a live call — the no-live-lookup trade-off; changes land at the next release
- Mid-call branch/price lookup tools — data is baked into the agent's knowledge text
- Mid-call callback tool — callbacks are extracted after the call
- Known-callers CSV upload — the start hook reads the database live when enabled
- Multiple transfer destinations per agent — Sarvam allows one; separate departments would need separate deployments
- Multi-tenant support — one project per client, no tenant column
- Paid Supabase plan features — nothing in the design may depend on them
- Automatic call answering outside the client's stated languages — blocked until the client names and tests them

## Context

- **Client script is handwritten and partly illegible.** Anything marked CONFIRM must be checked with the client before go-live; the agent speaks only confirmed values.
- **Deliberate unknown-handling.** Where the script is silent the system does not guess: hours unset → agent never states hours; no transfer destination → transfers off; price unit unconfirmed → price not quoted; site outside Vizag → collect and flag, never refuse.
- **Setup blockers owned by the client** (plan §21): branch phone numbers and exact addresses, series spellings, price units, opening hours/holidays, languages, transfer destination and hours, callback policy, expected volume, number forwarding, greeting wording, digest preference.
- **Sarvam contract** (plan §3): `X-API-Key`, `org_id`/`workspace_id` in paths, deployment create/update/pause, signed post-call webhook keyed by `interaction_id`, analytics with transcript and WAV recording, instant outbound calls for callbacks, transfer support end-to-end on Vobiz.
- **Free-plan realities** (plan §2): 500k Edge Function calls/month, 500 MB database, 1 GB storage, 5 GB egress, 7-day inactivity pause, no backups.
- **Sizing is scenario-based** (50/150/300 calls a day at 3 min average) until the client supplies real volume.

## Constraints

- **Tech stack**: Sarvam (voice agent) + Vobiz (telephony) + Supabase (Postgres, Edge Functions, pg_cron, pg_net, Storage, Auth, Realtime) + static Next.js. No VPS.
- **Hosting**: Static Next.js export on Vercel. The plan originally specified Cloudflare Pages because Vercel's Hobby tier is licensed for non-commercial use only; the user chose Vercel, so keep the static export host-neutral and settle the plan tier at deploy time.
- **Budget**: Supabase free plan, as agreed with the client. The design must not require a paid tier.
- **Timeline**: Ten-day build plan (plan §19), with named risks: late client answers, illegible handwritten items, Vobiz KYC/activation, agent tuning on real calls, and unresolved Sarvam questions.
- **Latency**: The live call path must stay minimal — the only mid-call tool is `create_ticket`, and the start hook defaults to off, because every live API call adds a pause on the line.
- **Data residency**: Supabase project in the Mumbai region (to be verified as available).
- **Compliance**: India DPDP — honour `do_not_call`, keep to callback hours, delete personal data on request, no phone numbers or transcripts in logs, PII masked in stored transcripts.
- **Trust boundary**: The client owns the Supabase project and can in principle reach functions and secrets. Mitigate with contract terms, a client-only Sarvam workspace, usage alerts, and key rotation.

## Key Decisions

| Decision | Rationale | Outcome |
|----------|-----------|---------|
| No VPS; all backend in Supabase Edge Functions, pg_cron and pg_net | The agreed free plan covers the load; a server would add cost and ops for no gain | — Pending |
| Supabase is the single source of truth for callers, calls, tickets, follow-ups, branches and prices | One owner of truth avoids drift between agent, dashboard and reports | — Pending |
| Only `create_ticket` is live mid-call; start hook off by default | Sarvam's own guidance: a mid-call API call means a pause. The greeting must stay instant | — Pending |
| Branch and price data baked into agent instructions as a generated knowledge block | Removes live lookups from the call path; costs only release latency on price changes | — Pending |
| Price changes take effect at the next release, not instantly | Accepted trade for the no-live-lookup design; `quoted_items` plus the published version record what was actually said | — Pending |
| Static Next.js export on Vercel (plan said Cloudflare Pages) | User's choice of host. Hobby tier's non-commercial licence is a known risk; keep the export host-neutral and pick the tier at deploy | ⚠️ Revisit |
| Two controlled switches: start hook (off/lite/full) and ticket tool (on/lite) | Lite modes change only our endpoint and apply immediately; full on/off needs a new agent version | — Pending |
| Wallet ledger in rupees at the client rate only | Provider cost and margin stay outside the client's database | — Pending |
| Inbound never hard-stops at zero credit | A caller must never be dropped because of billing; alerts repeat and an admin decides whether to pause | — Pending |
| Multi-table writes run inside one Postgres function | Atomic and safe to repeat — the webhook pipeline must be idempotent | — Pending |
| Audio streamed on demand; only chosen calls archived | WAV at 1–2 MB/min would fill the free 1 GB tier in a day or two | — Pending |
| Unknowns are null or off, never defaulted | The client's script is silent in many places; inventing values would put wrong words in the agent's mouth | — Pending |
| Supabase free plan | Agreed with the client; the design is built so a paused or slow project cannot hurt callers | — Pending |

## Evolution

This document evolves at phase transitions and milestone boundaries.

**After each phase transition** (via `/gsd-transition`):
1. Requirements invalidated? → Move to Out of Scope with reason
2. Requirements validated? → Move to Validated with phase reference
3. New requirements emerged? → Add to Active
4. Decisions to log? → Add to Key Decisions
5. "What This Is" still accurate? → Update if drifted

**After each milestone** (via `/gsd-complete-milestone`):
1. Full review of all sections
2. Core Value check — still the right priority?
3. Audit Out of Scope — reasons still valid?
4. Update Context with current state

---
*Last updated: 2026-12-17 after initialization*

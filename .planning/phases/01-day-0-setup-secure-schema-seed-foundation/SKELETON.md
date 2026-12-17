# Walking Skeleton — AI Inbound Call Dashboard

**Phase:** 1 — Day-0 Setup, Secure Schema & Seed Foundation
**Generated:** 2026-12-17

## Capability Proven End-to-End

A developer can apply the numbered SQL migrations in Supabase SQL Editor (per the runbook paste order) to create the RLS-protected foundation tables, helpers and unconfirmed seed rows in the client-owned Mumbai project, and can smoke-run the shared Sarvam client module locally with `node --test` with no phone numbers or transcripts in its logs.

## Architectural Decisions

| Decision | Choice | Rationale |
|---|---|---|
| Framework | Next.js 16.5.3 static export (`output: 'export'`), React 19.3.1 — scaffolded in Phase 5, not Phase 1 | Verified in STACK.md; host-neutral export; Server Actions / cookies() / ISR unsupported under static export |
| Data layer | Supabase Postgres 17.x for new projects (SQL written PG15–17 compatible), schema delivered as numbered files under `supabase/migrations/` pasted manually in Supabase Dashboard → SQL Editor (D-01, D-02) | Client-owned free-plan project in Mumbai `ap-south-1`; no Supabase CLI, DB password or local Docker in this environment (D-01) |
| Auth | Supabase Auth + `profiles` table (role admin/manager/agent/viewer + `active` flag); RLS on every table; viewer phone masking at the query layer (view/RPC), never client-only (D-13) | Realtime respects RLS; deactivation ends access immediately; masking must hold for direct PostgREST queries |
| Deployment target | Host-neutral static export on a commercial-licensed host; Vercel Pro vs free-commercial host decision recorded in Phase 1, deployment itself in a later phase (D-07, OPS-06) | Vercel Hobby is licensed for personal/non-commercial use only |
| Directory layout | `supabase/migrations/` (numbered SQL), `supabase/functions/_shared/` (shared Sarvam client + logger), `supabase/tests/` (manual verification snippets), `docs/runbook-phase1.md`, `tests/` (local Node static tests); future `src/` app lands in Phase 5 | Matches plan §5/§14 structure; `supabase/functions/` later gains webhook, live-route and job functions under the free 100-function cap |
| Voice / telephony | Sarvam Voice Agents REST (API v1, `X-API-Key`) via one shared module — 15 s timeout, 2 retries with backoff on 5xx/429, no blind create retry (D-14); Vobiz telephony, KYC-gated, queuing off | Latency on the live call path must stay minimal; Sarvam Pro (10 concurrent) minimum for the ≥5-line target (D-06, OPS-07) |
| Secrets | Edge Function secrets only: `SARVAM_API_KEY`, webhook signing secret, tool secret, `CRON_SECRET` (plan §16 names; D-08) | Never in the browser bundle or git; signed webhooks only via a stored webhook config referenced by `webhook_id` |

## Stack Touched in Phase 1

- [x] Database — real write path: numbered migrations (`001`–`008`) create extensions (pgcrypto, pg_cron, pg_net enabled via SQL, D-05), enums, all §5 tables plus D-12 idempotency hardening, RLS policies + least-privilege grants, masked views, and the §4 seed rows — applied by the user in Supabase SQL Editor and verified by the runbook queries (Plan 01-04 checkpoint, D-01..D-03) and by local Node static tests before paste
- [x] Shared backend module — `supabase/functions/_shared/sarvam.ts` + `log.ts` smoke-run proven by `node --test` (timeout, retry-on-5xx/429 for safe calls, no blind create retry, no phone numbers or transcripts in logs — AGENT-16, PRIV-04)
- [x] Vendor console wiring recorded — Sarvam tier ≥5 concurrent (Pro minimum, D-06), stored webhook config + one-time signing secret capture step (D-08), Vobiz KYC/number starter checklist, hosting decision (D-07) — all in `docs/runbook-phase1.md`
- [ ] Project scaffold (Next.js) — deferred, see below
- [ ] Routing — deferred, see below
- [ ] UI — deferred, see below
- [ ] Deployment — deferred, see below

## Out of Scope (Deferred to Later Slices)

Orchestrator ruling (binding): Phase 1's locked boundary (CONTEXT.md `<domain>`) is "no voice agent, no Edge Function business logic, no dashboard screens", and the UI gate returned `frontend: false`. The skeleton UI/routing/scaffold/deployment legs are therefore explicitly deferred rather than built here:

- Next.js app scaffold, routing and every dashboard screen — Phase 5 (dashboard reads)
- Deploying the static export — deploy-time hosting decision per D-07 (Vercel Pro or free-commercial host); no deployment in Phase 1
- Sarvam agent configuration, staging deployment and test calls — Phase 2
- Webhook function, `create_ticket` tool and all Edge Function business logic — Phases 3–4 (Phase 1 builds only the shared Sarvam client module and logging helper, D-14)
- Editors, knowledge publish and guarded release — Phase 6
- Automatic callbacks, transfers, safety-net jobs, wallet/billing beyond the empty `rates` table and zero balance — Phases 7–8

## Subsequent Slice Plan

Each later phase adds one vertical slice on top of this skeleton without altering its architectural decisions:

- Phase 2: Staging voice agent answers test calls on the staging number; provider unknowns settled by scripted calls
- Phase 3: Signed webhook → `apply_inbound_result` records every completed call exactly once
- Phase 4: `create_ticket` live tool with calm fallback; hook shell off by default
- Phase 5: Static Next.js dashboard scaffold + Today/Calls/Contacts/Tickets reads under RLS
- Phase 6: Editors, confirmed-only knowledge publish (manual paste/MCP), guarded release
- Phase 7: Follow-ups, manual callbacks by default, gated automatic callbacks and transfers
- Phase 8: Safety-net job lattice, wallet/billing, reports and alerts
- Phase 9: Hardening, scripted acceptance, then the client number forwarded last

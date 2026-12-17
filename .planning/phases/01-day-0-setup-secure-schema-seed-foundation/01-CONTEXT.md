# Phase 1: Day-0 Setup, Secure Schema & Seed Foundation - Context

**Gathered:** 2026-12-17
**Status:** Ready for planning

<domain>
## Phase Boundary

Day-0 vendor prerequisites (Supabase project in Mumbai `ap-south-1`, Sarvam plan tier ≥5 concurrent, Vobiz KYC starter checklist, commercial hosting decision recorded), the secure Postgres schema from plan §5 with RLS, the shared Sarvam API client module + safe logging, and the seed data from the handwritten script — every seeded branch/catalog row flagged `needs_confirmation`, no price unit, nothing invented. No voice agent, no Edge Function business logic, no dashboard screens in this phase.

Phase 1 requirements: SEC-01, SEC-02, SEC-03, SEC-06, TICKET-01, TICKET-10, CALLER-03, AGENT-16, OPS-06, OPS-07, FOLLOW-03, PRIV-04.

</domain>

<decisions>
## Implementation Decisions

### Schema delivery & handoff
- **D-01:** The agent writes numbered, ordered SQL files under `supabase/migrations/` (one concern per file where practical); the **user runs them manually in Supabase Dashboard → SQL Editor**, pasting each file in order. No Supabase CLI, no DB password shared with the agent, no local Docker stack (Docker daemon is not running here and `supabase` CLI is not installed). — **Reversibility:** reversible — a later switch to CLI-managed migrations only re-homes the same SQL.
- **D-02:** Each migration file is self-contained and re-runnable where possible (extensions/types/tables/policies guarded or ordered), and the phase delivers a short runbook listing: paste order, expected result, and verification queries with expected output, so the user can confirm success without the agent touching the database.
- **D-03:** Verification of RLS and constraints is delivered as runnable SQL test snippets (plus a documented expected result) in the runbook; if the user later provides a gitignored `.env.local` with the project URL and keys, the executor may additionally run read-only verification scripts. No keys are ever committed or printed.
- **D-04:** One existing hosted Supabase project is used for everything at this stage (staging + live share the project). First runbook step is to confirm the project's region is `ap-south-1` (immutable after creation — if it is not, recreate in Mumbai before any schema work) and record `server_version` and `pg_cron`/`pg_net` `extversion` in the runbook/project notes.

### Vendor setup status & scope
- **D-05:** At Phase 1 start the user already has a **Supabase project and a Sarvam account/workspace**. **Vobiz KYC/number and the Vercel hosting target are not yet set up** — they are a console checklist the user performs; the code/SQL artifacts are built in parallel and do not block on them. `pg_cron` and `pg_net` are enabled in the Supabase project via SQL (`create extension ... with schema extensions`) as part of the migration files.
- **D-06:** Sarvam plan tier: the user must select **Pro (10 concurrent) or higher** before launch (PAYG's 4 concurrent is below the plan's ≥5-line target) — Phase 1 records the requirement and the console check, not a code item. Sarvam pricing/concurrency was verified in research (`STACK.md` S15).
- **D-07:** Hosting: the user's choice is **Vercel**. Because Vercel Hobby is licensed for non-commercial use only, the Phase 1 deliverable is a recorded decision between **Vercel Pro** and a free-commercial host: the static export stays host-neutral either way. No deployment happens in Phase 1; settle before the client's number is forwarded (OPS-06).
- **D-08:** Signed webhooks require a **stored Sarvam webhook config referenced by `webhook_id`** (inline URL deliveries are unsigned). Phase 1 records the Day-0 step to create that config and capture the one-time signing secret into Edge Function secrets; the actual webhook function arrives in Phase 3. Secret names follow plan §16 (`SARVAM_API_KEY`, webhook signing secret, tool secret, `CRON_SECRET`).

### Seed data
- **D-09:** Seed rows come **only from the handwritten script as read in plan §4**: 4 branches (head office, lighting branch, sanitary & plumbing branch, Jaguar exclusive store) with what each sells and the locations/phone numbers "as read" (unclear values stay null where not written; phones that were read are stored as read but flagged), wire notes (Finolex coils 90/180/300 m Gold recommended / Silver on request; Polycab Etira/Optima/Suprema/Greenplus coils 90/180 m; Vijaya named only), and switch rows (Legrand Allzy/Mylinc/Lyncus/Myrius/Arteor; Anchor Penta Zen/Roma Urban/Ziva; Schneider Livia/Unica Pure/Zencelo; Panasonic named with nothing written) with ₹ prices **exactly as written**. Every seeded branch and catalog row carries `needs_confirmation = true`, `price_unit = null`, and no price is ever quoted until confirmed. Unwritten values (e.g. wires prices, Panasonic) are omitted/null — never invented.
- **D-10:** `business_hours`, `holidays`, `staff_directory` stay **empty** (no rows until the client answers §21). `settings` is seeded as one row with the §5 defaults: `timezone='Asia/Kolkata'`, `start_hook_mode='off'`, `ticket_tool_mode='on'`, `transfer_enabled=false`, `callback_auto_enabled=false`, `missed_call_task=false`, `outside_vizag_rule='collect_and_flag'`, `audio_mode='on_demand'`, `audio_archive_cap_mb=600`, `mask_pii=true`, `max_parallel_instant=3`, `catalog_version=1`, and client-specific values (`languages`, hours, SLA, merge window, low balance, alert contacts) left **null/empty**. `settings.scoring` is seeded with the §6 proposed weights (house_construction 45 / purchase_visit 50 / price or product enquiry with named series 30, without 20 / branch_info 5 / estimate_required yes +20 / visit_time_text +15 / quantity_text +10 / talk time ≥60 s +10 / repeat caller ≤7 days +10; bands hot ≥70, warm 40–69, cold 1–39, closed 0) so the client can adjust them.
- **D-11:** `rates` stays empty until the client rate is agreed; wallet shows zero balance.

### Schema hardening (research corrections carried in)
- **D-12:** Schema ships the plan §5 DDL **plus** the research-mandated idempotency guards: a unique key on `tool_requests` (interaction id + tool + normalised arguments/digest), NULL-safe ticket uniqueness (`one_ticket_per_call_type` partial index as drawn plus the post-call convergence path), monotonic upserts for late/out-of-order events, and explicit storage for star-for-archive, transfer-answered and visit-planned (visit fields on `calls`, visit marker on the contact). — **Reversibility:** costly — the constraints are referenced by the Phase 3 pipeline and the Phase 4 tool; changing them later needs a migration against live data.
- **D-13:** RLS per §5 + research: RLS enabled on every table; signed-in active users can read (viewers see phone numbers masked to last 4 digits enforced at the query layer, e.g. view/RPC — not in React); managers/admins write contacts, tickets, follow-ups, branches, catalog and settings; agents update assigned tickets and add notes; only the service role writes `calls`, `wallet_entries`, `webhook_events`, `tool_requests`. New tables ship with least-privilege grants (no broad anon/authenticated grants by default).
- **D-14:** The shared Sarvam API client module (single module, 15 s timeout, 2 retries with backoff on 5xx/429, no blind retry of create calls) and the logging helper (no phone numbers or transcripts in logs) live under `supabase/functions/_shared/` as TypeScript ready for Deno Edge Functions; a smoke run proves they load and log safely (AGENT-16, PRIV-04).

### the agent's Discretion
- SQL file granularity and naming, the exact shape of the masked-caller view(s)/RPC(s), the normalised-arguments digest representation in `tool_requests`, how the SQL verification snippets are organised, and the exact structure of the shared Sarvam client module (function names, error types) are the agent's call within the decisions above.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Project
- `.planning/PROJECT.md` — project context, constraints, key decisions (no VPS, Supabase single source of truth, unknowns null/off)
- `.planning/REQUIREMENTS.md` — v1 requirements; Phase 1 covers SEC-01, SEC-02, SEC-03, SEC-06, TICKET-01, TICKET-10, CALLER-03, AGENT-16, OPS-06, OPS-07, FOLLOW-03, PRIV-04; includes "Plan Corrections Applied"
- `.planning/ROADMAP.md` — Phase 1 goal, success criteria, dependencies
- `.planning/STATE.md` — accumulated decisions/blockers carried from research
- `.planning/config.json` — GSD config (yolo, standard granularity, adaptive model overrides)

### Source plan (authoritative)
- `.planning/reference/technical-plan-v2.txt` §5 — full DDL, starting data, access rules (RLS) (data model section)
- `.planning/reference/technical-plan-v2.txt` §4 — the client's handwritten script: places, products/prices as written, CONFIRM items
- `.planning/reference/technical-plan-v2.txt` §16 — security & compliance: secret names, RLS roles, DPDP
- `.planning/reference/technical-plan-v2.txt` §19 — Day 0 / Day 1 deliverables
- `.planning/reference/technical-plan-v2.txt` §20 — provider items to verify (Supabase region, pg_cron/pg_net, hosting terms, email sender)
- `.planning/reference/technical-plan-v2.txt` §21 — questions for the client (seed stays flagged until answered)

### Research outputs
- `.planning/research/SUMMARY.md` — consolidated findings, roadmap implications, gaps carried forward
- `.planning/research/STACK.md` — §1 Supabase free-plan verification and pinned versions (Next.js 16.5.3, React 19.3.1, supabase-js 2.120.1, CLI 3.7.0, PG17); §2 Sarvam S1–S20; §4 Vercel Hobby terms; "What NOT to Use"
- `.planning/research/ARCHITECTURE.md` — component boundaries, secrets inventory, data flow, idempotency keys, integration verification table
- `.planning/research/PITFALLS.md` — free-plan pause/quotas, pg_net false success, schema idempotency gaps, RLS theatre/service_role bypass, unconfirmed data discipline
- `.planning/research/FEATURES.md` — TS/DIF/ANT inventories, plan gaps G-01–G-20

### Project guide
- `AGENTS.md` — runtime project instructions (stack, conventions, workflow)

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- None — greenfield workspace. Only `.planning/`, `.opencode/`, `AGENTS.md` and the source PDF exist; no `src/`, `supabase/`, `package.json` or app code yet.

### Established Patterns
- Nothing established yet (CONVENTIONS.md / ARCHITECTURE.md in AGENTS.md not yet populated). First code in this repo will be the SQL migrations and the shared Edge Function module.
- Environment: Node v26.14.0, git 2.55.0-windows; Docker CLI present but daemon not running; `supabase` CLI not installed — this is why schema delivery is manual SQL paste (D-01).

### Integration Points
- Supabase project (existing, hosted, must be Mumbai `ap-south-1`) — SQL Editor is the entry point; `pg_cron` + `pg_net` extensions enabled there.
- Sarvam workspace (existing) — the shared client module targets `apps.sarvam.ai` REST endpoints with `X-API-Key`; secrets stay in Edge Function secrets, never in the repo.
- `.env.local` (if the user chooses to create it, gitignored) — only optional path for executor-run verification.

</code_context>

<specifics>
## Specific Ideas

- User wants to know clearly which steps are theirs (the vendor console / Supabase SQL Editor actions) versus what the agent writes, and asked to be told before any schema is "created" so they can run it themselves in Supabase.
- User asked: "are we gonna build all that 4 in phase 1 or not" — the Phase 1 plan should make the console checklist and the SQL files explicit, with the SQL files in paste order plus verification queries.
- User's model preference (already in config): planning on Muse Ember, coding/execution on DeepSeek V4.1 Flash.

</specifics>

<deferred>
## Deferred Ideas

- Local Supabase stack (Docker) and CLI-managed migrations — not now; revisit only if manual SQL pasting becomes tedious.
- Vercel deployment of the static export — later phase (Phase 5+); Phase 1 only records the hosting decision.
- Creating the Sarvam webhook config and testing signed delivery — config is a Day-0 checklist item here; the verifying function is Phase 3.

</deferred>

---

*Phase: 1-Day-0 Setup, Secure Schema & Seed Foundation*
*Context gathered: 2026-12-17*

---
gsd_state_version: "1.0"
current_phase: 06
current_phase_name: Editors, Knowledge Publish & Guarded Release
status: executing
stopped_at: "Phase 5 CLOSED 2026-12-20 (9/9 plans, verifier passed 5/5 criteria, 11/11 requirements, 0 code gaps; review 13/13 resolved; 258 Phase 5 tests + 603 full suite; hosted test project migration 013 re-applied/verified HTTP 201 + 8 Phase 5 Edge functions deployed v4 ACTIVE; headless-Chrome walkthrough + post-fix regression passed; 4 honest BLOCKED rows: W5-10 hosted Vercel deploy wrong publishable key pending env fix/redeploy, W5-15 real audio prerequisites/recording, W5-19 provider-side DPDP confirmation, W5-23 partial cross-table Realtime probes). Phase 6 14 plans + UI-SPEC committed (`c80447c`) after plan-check/recheck fixes; Wave 1 executing (`06-01` migration 014 + verification SQL, `06-02` editor-rules/admin-store, `06-03` pure browser helpers) + parallel UI/UX redesign design track on opencode-go/gpt-6-luna. Phase 2 code complete at manual telephony checkpoint."
last_updated: "2026-12-20T15:45:00.000Z"
last_activity: 2026-12-20
last_activity_desc: Phase 5 closed (verified; 4 manual rows blocked); Phase 6 Wave 1 + parallel UI/UX redesign design track executing
state_head: "c80447c"
progress:
  total_phases: 9
  completed_phases: 4
  total_plans: 25
  completed_plans: 24
  percent: 44
---

# Project State

## Project Reference

See: .planning/PROJECT.md (updated 2026-12-17)

**Core value:** Every inbound call is answered, correctly understood, and turned into either a right answer or a staff action — with nothing invented, nothing lost, and no server to babysit.
**Current focus:** Phase 06 — Editors, Knowledge Publish & Guarded Release

## Current Position

Phase: 06 (Editors, Knowledge Publish & Guarded Release) — WAVE 1 EXECUTING + PARALLEL UI/UX DESIGN TRACK
Plan: 14 plans (`06-01`..`06-14`) + `06-UI-SPEC.md` committed (`c80447c`) after plan-check/recheck fixes; waves 06-01/06-02/06-03 → 06-04/06-05/06-06/06-07/06-08 → 06-09/06-10/06-11/06-12/06-13 → 06-14. Wave 1 running in parallel (`06-01` migration 014 + phase6_verification + static tests; `06-02` editor-rules/admin-store; `06-03` pure browser helpers). Parallel UI/UX-only redesign design track running on `opencode-go/gpt-6-luna` in `.planning/design/ui-ux-redesign/` (user feedback: Phase 5 UI feels toy/below average; design spec/CSS/preview/implementation plan isolated, no backend changes).
Status: Phase 5 CLOSED 2026-12-20 (9/9 plans, verifier passed 5/5 criteria & 11/11 requirements, 0 code gaps; review 13/13 resolved; 258 Phase 5 tests + 603 full suite pass; hosted test project `wbuqyyyucicobxygadfq` migration 013 re-applied/verified HTTP 201 + 8 Phase 5 Edge functions deployed v4 ACTIVE `verify_jwt:false`; headless-Chrome walkthrough + post-fix regression passed; `05-VERIFICATION.md` / `05-REVIEW-DISPOSITION.md` committed; 4 honest BLOCKED manual rows: W5-10 hosted Vercel deploy on `nagraju.vercel.app` blocked on wrong Vercel publishable key (login 401/config failure; corrected key given to user, redeploy pending), W5-15 real audio prerequisites/real Sarvam recording, W5-19 provider-side Sarvam/archive/export DPDP confirmation, W5-23 partial cross-table Realtime probes). Phase 4 CLOSED 2026-12-20 (verifier passed code/local + hosted-endpoint level, 0 code gaps, review 7/7 fixed, 121/121 Phase 4 tests; hosted Step 8 18 pass / 13 BLOCKED manual items: Sarvam console credential selection + version commits/audits, Vobiz telephony + timed real calls; keep-warm schedule carried to Phase 8 JOB-10). Phase 3 CLOSED 2026-12-19 (verifier passed 5/5 criteria & 21/21 requirements, 116/116 tests, review 12/12 fixed, hosted 29/29 pass). Phase 2 code complete 3/4 plans at manual Vobiz/number/test-call checkpoint; Phase 1 closed.
Last activity: 2026-12-20 — Phase 5 closed (verifier passed); Phase 6 Wave 1 executing; UI/UX redesign track (gpt-6-luna) executing in parallel; test project `wbuqyyyucicobxygadfq` cleaned to baseline + preserved Phase 4 probe rows (2 tool tickets T-0045/T-0046, 2 tool_requests, 1 linked synthetic call) + 4 synthetic Phase 5 profiles/users (admin/manager/agent/viewer); fixture/cleanup SQL run, no fixture rows remain; stored webhook config `ai-inbound--31666032-3218`; Vercel env fix/redeploy pending user.
Phase 1 (Day-0 Setup, Secure Schema & Seed Foundation): CLOSED 2026-12-18 — 4/4 plans, 57/57 local tests green, code review 0 critical / 8 warnings fixed, security threats_open 0 (T-1-13 closed 2026-12-19: stored webhook config `ai-inbound--31666032-3218` + Edge secret `SARVAM_WEBHOOK_SIGNING_SECRET` stored). Open manual/vendor items (Vobiz wiring, usage alerts, §21 client answers, production Mumbai project) are tracked in docs/runbook-phase1.md Step 3 and 01-VERIFICATION.md; SQL migrations 001-009 are FROZEN (no further edits).

Progress: [████░░░░░░] 44%

## Performance Metrics

**Velocity:**
- Total plans completed: 0
- Average duration: -
- Total execution time: 0 hours

**By Phase:**

| Phase | Plans | Total | Avg/Plan |
|-------|-------|-------|----------|
| - | - | - | - |

**Recent Trend:**
- Last 5 plans: []
- Trend: -

*Updated after each plan completion*
**Per-Plan Metrics:**

| Plan | Duration | Tasks | Files |
|------|----------|-------|-------|
| Phase 01 P01 | 12 min | 3 tasks | 9 files |
| Phase 01 P02 | 6 min | 3 tasks | 5 files |
| Phase 01 P03 | 11 min | 3 tasks | 4 files |
| Phase 01 P04 | 23 | 3 tasks | 4 files |

## Accumulated Context

### Decisions

Decisions are logged in PROJECT.md Key Decisions table (fixed architecture: no VPS, Supabase single source of truth, only `create_ticket` live mid-call, branch/price data baked into the agent knowledge block, wallet in client-rate rupees only, inbound never hard-stops, multi-table writes in one Postgres function, audio on demand, unknowns null/off).
Recent research corrections affecting current work (.planning/research/SUMMARY.md, 2026-12-17):

- [Phase 1]: Sarvam minimum tier is Pro (10 concurrent) — PAYG's 4 concurrent is below the plan's >=5-line target; select tier at Day-0 setup (OPS-07)
- [Phase 1]: Deploy the static export on a commercial-licensed host (Vercel Pro or free-commercial host); Vercel Hobby is non-commercial only — keep the export host-neutral and settle before forwarding the client number (OPS-06)
- [Phase 1]: Signed webhooks work only via a stored webhook config referenced by `webhook_id` (inline URL deliveries are unsigned); capture the one-time signing secret into Edge secrets at Day 0 (PIPE-01, SEC-03)
- [Phase 6]: No public unattended agent-authoring API exists — Publish-to-agent is manual-assisted at launch (developer paste or Sarvam MCP session with human OAuth); do not schedule automated publish (KNOW-03)
- [Phase 6]: Deployments can be updated while active (pause-only assumption refuted) — prefer PATCH `app_version` only after Phase 2 staging test settles in-flight-call behaviour; keep guarded pause -> update -> resume as fallback (OPS-02)
- [Phase 3]: Webhook payload carries no transfer/end-reason field — derive `transferred` from `call_outcome=transferred` and enrich transfer-answered from analytics `forwarded_calls.status` in reconcile (PIPE-03, FOLLOW-02)
- [Phase 3]: Automatic webhook redelivery on 500 is undocumented — raw-save-first + return 200 on apply failure + `retry-events` + reconcile is the reliable path (PIPE-11..13)
- [Phase 1]: Schema idempotency hardening is mandatory: unique guard on `tool_requests (interaction_id, tool, normalised args)`, NULL-safe ticket uniqueness, monotonic upserts, explicit star/transfer-answered/visit-planned storage (TICKET-10, PIPE-02)
- [Phase 8]: Email alerts/digest use Resend's HTTPS API (SMTP is blocked in Edge Functions); any WhatsApp sender is unverified and stays v2 (JOB-07)
- [Phase 8]: Vobiz CDR API + CSV export are confirmed — `lost-call-check` polls the CDR API and correlates on number + time window (no shared ID with Sarvam); the weekly upload screen remains only as fallback (PIPE-14)
- [Phase 01]: Shared Sarvam transport treats non-POST methods as retry-safe; POST defaults to one attempt and requires explicit idempotent:true for the 3-attempt ceiling; timeouts and network throws are never retried
- [Phase 01]: 429 Retry-After (numeric seconds or HTTP-date) is honoured only when present and parseable and capped at the caller timeout budget; otherwise deterministic 250 ms then 500 ms exponential backoff applies
- [Phase 01]: log.ts redacts phone-like keys to last-4 mask, replaces transcript keys with [redacted], scrubs embedded phone-like digit runs, and redacts secret/header keys while leaving counts/ids/statuses intact
- [Phase 01]: Migration 002 helpers are SECURITY DEFINER with SET search_path = empty and fully-qualified references; RLS enabled on profiles/settings/contacts with public, anon and authenticated privileges revoked pending Plan 01-03
- [Phase 01]: Migrations 003-004 keep price_unit nullable, seed no rows and revoke public/anon/authenticated privileges on every new table (including v_wallet) until Plan 01-03; rates holds the client rate only
- [Phase 01]: webhook_events.interaction_id and tool_requests.tool/interaction_id/args_digest are NOT NULL in 004 so no NULL defeats the 005 composite guards; args_digest is always the digest of normalised arguments (normalised empty object for empty args, trimmed enum values, normalised E.164 number, stable key order)
- [Phase 01]: v_wallet is created WITH (security_invoker = true) over wallet_entries and stays the security-invoker contrast case; calls stores starred_for_archive, nullable transfer_answered, visit_planned and last_event_at explicitly (D-12)
- [Phase 01]: Monotonic guard is row-keep: enforce_monotonic_last_event_at() BEFORE UPDATE triggers on calls and contacts raise NOTICE and RETURN OLD when NEW.last_event_at < OLD.last_event_at
- [Phase 01]: Verification snippets 9-14 use DO blocks with dynamic EXECUTE and exception when unique_violation so duplicate probes stay in the rolled-back transaction while keeping zero bare DDL/DML lines
- [Phase 01]: Viewer denial is layered: 006 base SELECT policies exclude the viewer role on contacts/calls/followups and raw payload tables webhook_events/tool_requests; 007 owner-privileged masked views embed WHERE is_active_user() and a current_profile_role() CASE and are the only viewer phone path (never React masking)
- [Phase 01]: profiles privileged columns (id, role, active) are guarded by the guard_profiles_privileged_columns() BEFORE UPDATE trigger (own full_name update stays allowed; bypass for service_role and SQL-Editor owner roles postgres/supabase_admin); 006 also hardens sequence grants (revoke public/anon/authenticated; usage,select to authenticated)
- [Phase 01]: calls, wallet_entries, webhook_events and tool_requests are service-role-only writes: SELECT-only authenticated grants and zero write policies/grants; v_wallet keeps its 004 security_invoker definition and gets authenticated SELECT with anon revoked
- [Phase 01]: Masking rule: mask_phone_e164 maps NULL to NULL, fully asterisk-masks inputs of length 4 or less, and keeps the last 4 characters behind per-character asterisks for longer inputs; dialed_number is masked identically; mask_viewer_jsonb recursively masks strings under case-insensitive phone-like keys (phone|number|caller|callback|contact|mobile); branch phones stay unmasked as business numbers
- [Phase 01]: RLS verification snippets 15-22 create rolled-back auth.users/profiles fixtures and simulate roles via RESET ROLE + set_config(request.jwt.claims) + SET LOCAL ROLE authenticated/anon with dynamic EXECUTE keeping zero bare DML lines
- [Phase 01]: 008 seed: all 22 branch/catalog rows needs_confirmation = true, catalog price_unit = null, unwritten values NULL, Zencelo the only price_approx row; catalog re-paste guarded by NULL-safe IS NOT DISTINCT FROM NOT EXISTS on (category, brand, series), branches ON CONFLICT (code) DO NOTHING, settings ON CONFLICT (id) DO UPDATE scoring (D-09..D-11)
- [Phase 01]: Manual apply checkpoint resumed 2026-12-18 on user-reported paste+verify only: raw Step 0/verification outputs and console confirmations were not supplied and are recorded OPEN in runbook Step 3, never fabricated
- [Phase 01]: User declined Sarvam Pro ("no Pro nothing"); staying PAYG/normal (4 concurrent) — OPS-07 recorded as user-accepted limitation/deviation (NOT met; 5th simultaneous caller is rejected), no upgrade
- [Phase 01]: Hosting/OPS-06: user chose "Keep Vercel free, accept licence risk" (Vercel Hobby, non-commercial licence only) over Vercel Pro or a free-commercial host such as Cloudflare Pages free — recorded as user-accepted licence-risk deviation (AR-2), NOT compliant with the plan's commercial-licence boundary
- [Phase 01]: User confirmed re-paste of updated 006 + updated 007 and paste of new 009 in Supabase SQL Editor (2026-12-18); raw SQL outputs still not pasted — recorded as user-confirmed, SQL 001-009 FROZEN (no further migration edits)
- [Phase 01]: Code review: 0 critical / 8 warnings / 7 info; all 8 warnings + 5 info fixed (commits 7a88957, 0a53c37), IN-02 (009 proof snippet) and IN-07 (created_by binding) deferred with reasons in 01-REVIEW-DISPOSITION.md
- [Phase 01]: Verifier status gaps_found — 17/29 must-haves verified locally; all gaps are manual/console confirmations (raw SQL outputs, Sarvam stored webhook config + signing secret T-1-13, Vobiz wiring, usage alerts) or accepted deviations (OPS-06/OPS-07), not code defects; manual SQL/paste/console items tracked for later phases
- [Phase 02]: Phase 2 planned as 4 plans / 3 waves: 02-01 confirmed-only knowledge block generator + 02-02 output-variable/decision contracts run in parallel (wave 1); 02-03 staging agent package (config/instructions/two version slots, wave 2); 02-04 operator probe CLI + runbook + CS-01..17 test-call matrix + PU-01..12 provider ledger + blocking user checkpoints (wave 3)
- [Phase 01]: Hosted Supabase test project `wbuqyyyucicobxygadfq` ("nagaraj") verified directly via Supabase Management API 2026-12-18: Postgres 17.12; pgcrypto 1.3 / pg_cron 1.6.4 / pg_net 0.20.4; 23 tables all RLS-enabled; 66 policies; 4 views; 10 functions; 5 triggers; seed 4 branches / 18 catalog / 1 settings / 0 empty tables; updated 006 owner bypass + 3 guard indexes live; updated 007 helper live; 009 catalog+branch audit triggers live; full `phase1_verification.sql` executed top-to-bottom HTTP 201 with no errors
- [Phase 01 - region gap D-04]: Hosted project region is `ap-southeast-1` (Singapore), NOT Mumbai `ap-south-1`; immutable region. User states this is a test project with no confidential data — keep as non-production test project; the client-owned production project MUST be created in Mumbai `ap-south-1` and migrations 001-009 applied there before live/confidential data or launch
- [Phase 01]: Direct Supabase access configured locally via gitignored `.env.local` (SUPABASE_ACCESS_TOKEN + SUPABASE_PROJECT_REF + SARVAM_API_KEY `sk_samvaad_...`; never committed/printed). Both the Supabase token and Sarvam key were pasted in chat by user — rotate/revoke before handover and update `.env.local` with fresh values; SQL 001-009 remain FROZEN (hosted verified, no further edits)
- [Phase 01]: T-1-13 CLOSED 2026-12-19 — stored Sarvam webhook config `ai-inbound-call-dashboard` created via API (webhook_id `ai-inbound--31666032-3218`, HTTPS callback `https://wbuqyyyucicobxygadfq.supabase.co/functions/v1/webhook-sarvam`, org `01a28401-9609-7712-834c-5b2bf35424de` / workspace `01a28401-960c-7655-8743-d5e70449fc0a`); one-time signing secret stored directly into Supabase Edge Function secret `SARVAM_WEBHOOK_SIGNING_SECRET` (secret name verified present; value never printed/persisted in repo). `01-SECURITY.md` status verified, threats_open 0
- [Phase 01]: Webhook config rotated 2026-12-19 — old stored config `ai-inbound--67d35c87-4d76` replaced by new stored config `ai-inbound--31666032-3218` (same name `ai-inbound-call-dashboard` / same callback URL; old config deleted). Reason: old one-time signing secret was only in Supabase Edge secrets and Management API returns only secret hashes, so local fixture signing was impossible; new signing secret stored in Edge secret `SARVAM_WEBHOOK_SIGNING_SECRET` + gitignored local env (value never printed/committed), webhook id saved locally as `SARVAM_WEBHOOK_ID`. No staging deployment existed yet, so nothing referenced the old config; future staging deployment must use the new webhook_id.
- [Phase 02]: Hosted staging agent configured via Sarvam MCP (2026-12-19, existing workspace agents untouched): new agent `app_id AI-Inbound--c6b96606-9b6e` "AI Inbound Staging - Hook Off". Applied `agent-instructions-v1-hook-off.md` prompt + intro greeting + all 26 output variables from `output-variables.json` (update_post_interaction true, enums set, template user_name removed) + max_interaction_time_seconds 900; on_start_config/on_end_config null; call_transfer_config null; no custom/API tools (built-in core end_interaction/handle_voicemail/change_output_language enabled; query_knowledge_base + call_transfer disabled). **Committed `v1-hook-off` = app_version 1** (recorded in `supabase/agent/staging/versions.json`); MCP `configure_agent`/commit path verified working with human OAuth (PU-11 evidence). Languages left at template defaults pending client Q6 (initial Hindi; 11 supported: Hindi, Bengali, English, Gujarati, Kannada, Malayalam, Marathi, Odia, Punjabi, Tamil, Telugu). `v2-hook-on`, staging deployment (needs phone number), real test calls still pending
- [Phase 02]: User-directed change 2026-12-19 — staging agent `AI-Inbound--c6b96606-9b6e` updated via MCP to mirror existing "Nagaraj template" agent `Store-Inbou-7f107fc8-35b3` "Natraj Electricals Inbound Assistant" (existing agent untouched): exact 25,231-char prompt (Aparna persona; explicitly "never describes itself as an AI assistant"), **language_config Telugu start + supported [Telugu, Hindi, English]**, Nagaraj intro `Namaste, cheppandi. You have called Natraj Electricals. How can I help you?`, Nagaraj voice `01a0cf16-8d27-75e7-a4f8-f71f57f86443` pace 1.15, all 41 variables (superset of 26; adds caller_name/caller_known/language/previous_summary/open_ticket/business_status/transfer_available/transfer_number/is_blocked/ticket_number/products_requested/construction_type/caller_location/purchase_mode/whatsapp_status), create_ticket placeholder webhook tool (`https://example.com/api/tools/create-ticket`) created+enabled; on_start/on_end null; transfer null; max 900s. **Committed as app_version 2** (latest draft v3); prior generated-package commit app_version 1 remains history. FLAGGED user-directed deviations: **no AI disclosure + no recording disclosure in greeting/prompt** (conflicts with PDF/ROADMAP Phase 2 SC1), Nagaraj prompt contains unconfirmed branch/phone/price details vs confirmed-only-block rule, create_ticket placeholder enabled at Phase 2, Telugu/Hindi/English from template — need explicit user/client acceptance + revisit before launch/publish
- [Phase 02]: Plan-alignment correction 2026-12-19 — user clarified they meant only the **Nagaraj prompt**. Staging agent corrected via MCP: **26 output variables restored exactly from `output-variables.json`** (15 extra Nagaraj vars removed: caller_name, caller_known, language, previous_summary, open_ticket, business_status, transfer_available, transfer_number, is_blocked, ticket_number, products_requested, construction_type, caller_location, purchase_mode, whatsapp_status); **placeholder create_ticket tool deleted** (only built-in core tools remain: end_interaction/handle_voicemail/change_output_language enabled, query_knowledge_base/call_transfer disabled); prompt kept = Nagaraj prompt 25,207 chars (Aparna, no AI disclosure; create_ticket reference auto-cleaned), **language Telugu start + supported [Telugu, Hindi, English]**, Nagaraj intro + voice, hooks null, transfer null, max 900s. **Committed as app_version 3** (latest draft v4). Conflicts with plan variable/tool contract resolved; remaining flagged user-directed deviations: no AI/recording disclosure (conflicts PDF SC1) + Nagaraj prompt carries unconfirmed branch/phone/price specifics — need sign-off before launch/publish
- [Phase 05]: Phase 5 CLOSED 2026-12-20 — 9/9 plans, verifier passed 5/5 criteria & 11/11 requirements (0 code gaps), review 13/13 findings resolved (`045b8f2`..`5ee4e46`, disposition `94b578f`), 258 Phase 5 tests + 603 full suite + 26 sarvam tests pass; migration `013_dashboard_operations.sql` re-applied HTTP 201 + `phase5_verification.sql` HTTP 201 after review fixes; all 8 Phase 5 Edge Functions deployed v4 ACTIVE `verify_jwt:false` on test project (`contacts-update`, `contact-block`, `contact-notes`, `lead-score-override`, `contact-erase`, `call-review`, `tickets-update`, `recording-stream`) with `SARVAM_API_KEY` Edge secret set and CORS OPTIONS 204/allow-origin `*` fixed (`bf6986b`/`90fae60`); static `out/` rebuild 50 files, 0 forbidden secret literals; headless-Chrome walkthrough (4 roles login/signed-out redirects/Today/Calls/Call/Contacts/Tickets/actions/deactivation/Realtime/DPDP erase/cleanup) + post-fix regression passed. 4 manual/hosted rows remain honestly BLOCKED: W5-10 hosted Vercel deploy env key wrong (correct publishable key given; redeploy pending), W5-15 real audio prereqs/real recording, W5-19 provider-side DPDP confirmation, W5-23 partial cross-table Realtime probes (only ticket INSERT on Tickets + factory tests). Accepted deviations AR-2/OPS-06 Vercel Hobby and OPS-07 PAYG unchanged; production Mumbai `ap-south-1` project still required later.
- [Phase 06 / UIUX]: User feedback (2026-12-20) — Phase 5 UI is "toy/below average"; user wants dedicated UI/UX redesign using the best available design model (`gpt-astra` is NOT configured; using `opencode-go/gpt-6-luna` for UI/UX-only parallel track) without pausing Phase 6 backend work. Parallel design track writes only `.planning/design/ui-ux-redesign/` (`UI-UX-REDESIGN-SPEC.md`, `globals-redesign.css`, `preview.html`, `IMPLEMENTATION-PLAN.md`), zero new npm deps/external fonts/CDNs, preserves functional contracts/security/static export, then implementation rollout will apply the design system to live UI. Backend/security unchanged by UI pass.
- [Phase 06]: 14 plans `06-01`..`06-14` + `06-UI-SPEC.md` committed `c80447c` after plan-check NEEDS_REVISION (OPTIONS/CORS preflight blocker; isOutOfDate ownership; getKnowledgeDataset dataset shape; Nagaraj prompt precondition; cleanup residuals/audit ordering; save RPC updated_at/updated_by; procedural active_version_patch_verified) and recheck fixes (catalog import path `../../lib/calls.mjs`, stale->409, staging return shape, release-form keys, updated_at pre-seed verification). Wave 1 executing in parallel with UI/UX design track.

### Pending Todos

None yet.

### Blockers/Concerns

- [Phase 1] Client setup blockers (plan §21) gate go-live features, not builds: branch phones/addresses, series spellings, every price + unit, opening hours/holidays, languages + starting language (agent cannot go live until named and speech-tested), greeting wording, transfer destination/hours, callback policy, expected volume, number forwarding, digest preference — seed `needs_confirmation`, features stay off/null until answered
- [Phase 2] UNRESOLVED Sarvam/Vobiz behaviours need staging test calls, not docs: deployment-create body shape (`phone_numbers` vs `agent_phone_number`), paused/outside-window/concurrency-full caller experience, active version-switch in-flight calls, start-hook schema/timeout/greeting delay, WAV bytes-per-minute, `current_*` timezone, default max call length, per-language speech quality, MCP authoring capability (research files disagree; both agree no unattended publish)
- [Phase 7] Outbound callback/transfer verification pending a real test callback: outbound caller-ID presentation, same-agent inbound+outbound reuse, India outbound constraints, transfer ring-out behaviour — automatic callbacks stay gated until verified
- [Phase 8] Notification delivery design gap: no notify function/sender in plan §14 — design notify + Resend HTTPS email in planning, idempotent/after-commit sends; email delivery confirmation to verify
- [All] Free-plan realities encoded in design: 500 MB DB, 1 GB storage (50 MB upload cap), 5+5 GB egress, 500k Edge invocations/mo, 2 active projects/org, ~7-day inactivity pause, no backups, Mumbai `ap-south-1`; a paused project cannot alert on itself (external uptime monitor required)
- [Phase 1 - accepted/recorded] OPS-07: user-accepted deviation — Sarvam stays PAYG/normal (4 concurrent; 5th simultaneous caller rejected); no Pro upgrade (accepted by user via chat 2026-12-18)
- [Phase 1 - accepted/recorded] OPS-06: user-accepted licence-risk deviation — Vercel free/Hobby (non-commercial licence only) chosen by user over Vercel Pro/free-commercial host; accepted risk AR-2 in 01-SECURITY.md (accepted by user via chat 2026-12-18)
- [Phase 1 - tracked open, non-blocking for Phase 2] Hosted test-project outputs are directly verified via API (runbook Step 0/2/3 updated 2026-12-18); stored Sarvam webhook config + signing-secret capture are CLOSED 2026-12-19 (`webhook_id` `ai-inbound--31666032-3218`, Edge secret `SARVAM_WEBHOOK_SIGNING_SECRET` stored, T-1-13 closed, `threats_open: 0`). Remaining open: **production Supabase project must be created in Mumbai `ap-south-1`** (current test project is `ap-southeast-1` — immutable region; non-production only until recreated); Vobiz KYC/number + Sarvam-side connection wiring unconfirmed; SEC-06 usage alerts/contract owners unconfirmed; plan §21 client answers pending (runbook checklist)

## Deferred Items

| Category | Item | Status | Deferred At | Milestone |
|----------|------|--------|-------------|-----------|
| *(none)* | | | | |

## Session Continuity

Last session: 2026-12-18T18:00:00.000Z
Stopped at: Phase 1 closed (local build/reviews/tests complete; manual/console items tracked); Phase 2 plans drafted (plan-checker running)
Resume file: .planning/phases/02-staging-voice-agent-test-call-verification/

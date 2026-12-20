---
phase: 04-live-ticket-tool-hook-shell-call-path-safety
verified: 2026-12-20T09:31:51Z
status: passed
re_verification: false
score: "5/5 success criteria code-complete (all PARTIAL only on 13 blocked manual/hosted-agent/real-call items); 9/9 Phase 4 requirements implemented & verified at code/local + hosted-endpoint level; 0 code gaps"
success_criteria_total: 5
success_criteria_verified_at_code_level: 5
success_criteria_partial_external_blocked: 5
requirements_total: 9
requirements_implemented_verified: 9
requirements_fully_end_to_end_verified: 4
requirements_partial_external_blocked_or_deferred: 5
manual_blocked_items: 13
deferred_items: 1
commits:
  range: "a5d3e28..28b0854 (plans 04-01..04-04 + review fixes + docs; 04-01 task commits 6e9f6e6/ecd3185/0be6ab5 are ancestors of HEAD)"
  plan_commits_present: true
  frozen_migrations_001_010_unchanged: true
  migration_011_updated_by_review_fix_8408b1f: true
  phase2_agent_staging_unchanged: true
  no_phase5_implementation: true
review:
  report: 04-REVIEW.md
  disposition: 04-REVIEW-DISPOSITION.md
  findings_fixed: 7/7
  findings_open: 0
  fix_commits: "32ad68f, 8408b1f, d57271a, 52efc2a, 1e49270"
  hosted_reverification: "recorded orchestrator-reported: 011+012 re-applied HTTP 201; phase4_verification.sql HTTP 201 no exceptions incl. new section 9; live-call ACTIVE verify_jwt false v10; keep-warm v1; all 8 stricter probes exit 0; modes restored on/off"
hosted_checkpoint:
  project: wbuqyyyucicobxygadfq (non-production test project, ap-southeast-1)
  step8_table: "31 rows: 18 pass / 13 BLOCKED / 0 Pending (recorded non-secret observations; NOT re-executed by verifier)"
  migration_012: "recorded HTTP 201; updated 011+012 re-applied HTTP 201"
  verification_sql: "recorded HTTP 201 no exceptions (post-review run with in-transaction rollback cleanup prefix; section 9 proofs passed)"
  edge_functions: "live-call ACTIVE verify_jwt false version 10; keep-warm ACTIVE verify_jwt false version 1"
  probes: "recorded all 8 strict scenarios exit 0 (ticket_create T-0045 estimate/T-0046 complaint mode on; duplicate same ticket T-0045 duplicate/same_ticket true; wrong_secret 401; ticket_lite mode lite plain reply no ticket number; hook_lite nine keys empty_context_match true; hook_full nine keys safe enums; warm 200; keep_warm 200 live_ok true live_status 200 latency_ms 218)"
  synthetic_rows: "preserved on non-production test project: 2 tool tickets T-0045/T-0046, 2 tool_requests, 1 linked synthetic call after signed post-call webhook, zero duplicate post_call ticket"
  blocked: "13 manual/environmental rows: LIVE-03 launch/probe snapshot audits x2 + launch/probe agent version commits x2 (Sarvam MCP refused stored credential for non-allowlisted URL; console credential selection needed) + P4-01..P4-09 real-phone calls x9 (Phase 2 Vobiz staging number/deployment missing AND Step 5 versions/tool-hook config uncommitted)"
covered_files: [".planning/phases/04-live-ticket-tool-hook-shell-call-path-safety/04-01-PLAN.md", ".planning/phases/04-live-ticket-tool-hook-shell-call-path-safety/04-01-SUMMARY.md", ".planning/phases/04-live-ticket-tool-hook-shell-call-path-safety/04-02-PLAN.md", ".planning/phases/04-live-ticket-tool-hook-shell-call-path-safety/04-02-SUMMARY.md", ".planning/phases/04-live-ticket-tool-hook-shell-call-path-safety/04-03-PLAN.md", ".planning/phases/04-live-ticket-tool-hook-shell-call-path-safety/04-03-SUMMARY.md", ".planning/phases/04-live-ticket-tool-hook-shell-call-path-safety/04-04-PLAN.md", ".planning/phases/04-live-ticket-tool-hook-shell-call-path-safety/04-04-SUMMARY.md", ".planning/phases/04-live-ticket-tool-hook-shell-call-path-safety/04-REVIEW-DISPOSITION.md", ".planning/phases/04-live-ticket-tool-hook-shell-call-path-safety/04-REVIEW.md", "docs/runbook-phase4.md", "scripts/live-config-audit.ts", "scripts/live-probe.ts", "supabase/agent/phase4/expected-hook-probe-config.json", "supabase/agent/phase4/expected-launch-config.json", "supabase/agent/phase4/hook-config.json", "supabase/agent/phase4/tool-config.json", "supabase/agent/phase4/versions.json", "supabase/functions/_shared/agent-config-audit.ts", "supabase/functions/_shared/caller-context.ts", "supabase/functions/_shared/keep-warm.ts", "supabase/functions/_shared/live-hook-handler.ts", "supabase/functions/_shared/live-store-supabase.ts", "supabase/functions/_shared/live-tool-handler.ts", "supabase/functions/_shared/review-list.ts", "supabase/functions/_shared/tool-request.ts", "supabase/functions/keep-warm/index.ts", "supabase/functions/live-call/index.ts", "supabase/migrations/011_apply_inbound_result.sql", "supabase/migrations/012_live_call.sql", "supabase/staging/fixtures/live-probe-fixtures.json", "supabase/tests/phase4_verification.sql", "tests/phase4-agent-package.test.mjs", "tests/phase4-caller-context.test.mjs", "tests/phase4-config-audit.test.mjs", "tests/phase4-keep-warm.test.mjs", "tests/phase4-live-entries.test.mjs", "tests/phase4-live-probe.test.mjs", "tests/phase4-live-store.test.mjs", "tests/phase4-migration-static.test.mjs", "tests/phase4-review-list.test.mjs", "tests/phase4-runbook.test.mjs", "tests/phase4-ticket-tool.test.mjs"]
covered_digest: "v4:sha256:0934327c1354de47189f99eff126e60f6dbb475f596737ae4af043f90367c0a2"
behavior_unverified: 0
overrides_applied: 0
deferred:
  - truth: "keep-warm runs every 5 minutes (pg_cron schedule), writes job_runs and alerts on missed/failed runs (JOB-01 schedule portion)"
    addressed_in: "Phase 8"
    evidence: "Phase 8 requirements include JOB-10; Phase 8 success criterion 2: 'Every scheduled job follows the same pattern — pg_cron SQL guard, then pg_net POST with CRON_SECRET and an explicit timeout to its Edge Function, writes a job_runs row...'; runbook-phase4.md and keep-warm code explicitly carry scheduling to Phase 8 JOB-10 and create no schedule"
manual_blocked_items:
  - "LIVE-03 audit launch snapshot (launch_hook_off) — BLOCKED on Sarvam console x-tool-secret credential selection"
  - "LIVE-03 audit hook probe snapshot (hook_probe) — BLOCKED on Sarvam console credential selection + hook-probe version commit"
  - "Launch agent version commit (reported integer app_version; hook-off, Nagaraj prompt + minimal tool-use overlay) — BLOCKED; hosted agent remains baseline app_version 3; versions.json slot pending-commit/null"
  - "Hook probe agent version commit (on_start nine-variable hook) — BLOCKED; versions.json slot pending-commit/null"
  - "P4-01 ticket holding line and ticket number readback real call — BLOCKED (Phase 2 Vobiz staging number/deployment missing + Step 5 version/tool config uncommitted)"
  - "P4-02 repeated tool call / idempotency real call — BLOCKED (same prerequisites)"
  - "P4-03 ticket lite mode real call — BLOCKED (same prerequisites)"
  - "P4-04 wrong-secret failure drill real call — BLOCKED (same prerequisites)"
  - "P4-05 slow / endpoint-down failure drill real call — BLOCKED (same prerequisites)"
  - "P4-06 hook off launch greeting timing baseline real call — BLOCKED (same prerequisites)"
  - "P4-07 hook lite timed real call — BLOCKED (Vobiz missing + hook-probe version uncommitted)"
  - "P4-08 hook full timed real call — BLOCKED (Vobiz missing + hook-probe version uncommitted)"
  - "P4-09 blocked caller with hook full real call — BLOCKED (Vobiz missing + hook-probe version uncommitted)"
---

# Phase 4: Live Ticket Tool, Hook Shell & Call-Path Safety Verification Report

**Phase Goal:** During a live call the caller gets a ticket noted through the only mid-call tool without the conversation pausing or failing when the backend is slow or down, and the start hook exists off by default with lite/full shells ready to enable only after timed test calls.
**Verified:** 2026-12-20T09:31:51Z
**Status:** passed (implementation / plan deliverables verified; 13 manual/hosted-agent/real-phone checkpoint items remain BLOCKED and open)
**Re-verification:** No — initial verification

## Verdict

**PASSED — all in-scope Phase 4 code and plan deliverables are present, wired, data-flowing, and verified; there are zero implementation/code defect gaps.** All 4 plans' artifacts exist and are substantive: migration `012_live_call.sql` (plus the review-fixed `011_apply_inbound_result.sql`), pure `create_ticket` normaliser/digest, injected-store HTTP handlers with constant-time header auth, a 2500 ms timeout race inside Sarvam's 3000 ms Max wait and always-calm HTTP 200 fallback with no `error` key, the Supabase store adapter over exactly two service-role RPCs, the thin `live-call` and `keep-warm` Deno entries, the pure nine-variable `caller-context` evaluator and off/lite/full hook handler, the `review-list` helper, the LIVE-03 `agent-config-audit` module + CLI, the Phase 4 agent-config package, the 8-scenario `live-probe` CLI with synthetic fixtures, the rolled-back `phase4_verification.sql`, and `docs/runbook-phase4.md`.

**Local evidence re-run by this verifier:** all 11 Phase 4 test files pass **121/121**, the full `node --test tests` suite passes **376/376**, and the Phase 3 regression suite passes **116/116** (0 fail, 0 skipped). Both expected-contract snapshots pass the audit CLI locally (`ok:true`, `violations:[]`); probe dry-runs exit 0 with safe summaries.

**Hosted evidence is recorded, not re-executed (trust boundary):** the verifier did not read `.env.local`, use credentials, touch the network or hosted project, or re-run hosted steps. `docs/runbook-phase4.md` Step 8 records **18 pass / 13 BLOCKED / 0 Pending** non-secret observations on test project `wbuqyyyucicobxygadfq`; `04-REVIEW-DISPOSITION.md` plus the orchestrator report record post-review hosted re-verification (updated `011`+`012` HTTP 201, `phase4_verification.sql` HTTP 201 including new section 9, `live-call` v10 and `keep-warm` v1 ACTIVE with `verify_jwt:false`, all eight strict probe scenarios exit 0). Those recorded observations are consistent with the reviewed code.

**Honesty boundary on blocked items:** the **13 BLOCKED rows are manual/provider/telephony prerequisite items, not code defects** — (a) LIVE-03 hosted snapshot audits x2 and launch/hook-probe agent version commits x2 are blocked because Sarvam MCP refused to attach the stored credential to the non-allowlisted tool URL, so the user must select the `x-tool-secret` credential in the Sarvam console, configure/commit both versions, export non-secret snapshots and run the audit CLI; (b) P4-01..P4-09 real-phone calls x9 are blocked because the Phase 2 Vobiz staging number/deployment is missing AND the Step 5 versions/tool-hook config are uncommitted (P4-07..P4-09 also need the hook-probe version). The hosted agent remains at baseline committed `app_version 3` (Nagaraj prompt, no tools/hooks); `versions.json` slots deliberately stay `pending-commit` with `sarvam_app_version: null` / `committed_at: null`. **SC3 and SC4 hosted-agent/real-call portions are NOT claimed as verified.**

**Trust/scope notes:** frozen migrations `001`–`010` are unchanged (`git diff --name-only 54e41d1..HEAD -- 001..010` empty; last commits touching them are Phase 1/3). `011_apply_inbound_result.sql` received the approved review race/priority fix (`8408b1f`) and was recorded re-applied HTTP 201. Phase 2 `supabase/agent/staging/**` is untouched (last commit `1fe2a92`, working tree clean). No Phase 5+ implementation exists; the only Phase 5 path is the untracked `.planning/phases/05-*` planning directory being edited in parallel, which this verification left untouched. Zero npm dependencies (no `package.json`). Decision coverage gate: N/A — no `04-CONTEXT.md` decisions block exists.

---

## Goal Achievement — Success Criteria 1–5

| # | Criterion | Evidence / Artifacts / Tests / Recorded Hosted Results | Status |
|---|-----------|-----------------------------------------------------------|--------|
| 1 | Caller asking for callback/estimate/complaint hears short holding line, then created ticket number repeated back; repeating the same tool call returns same answer and creates nothing twice | `tool-config.json` carries prompt instruction "Say a short line first before calling create_ticket… Repeat back only the ticket number" and `save_reply_into_variable: "ticket_number"`; migration `012` `apply_ticket_tool` rejects non-`create_ticket` tools, serialises same-key calls with `pg_advisory_xact_lock(hashtextextended(tool:interaction_id:digest))`, replays stored `tool_requests.response` with `duplicate:true`, writes exactly one `tool_requests` row backed by 005 unique index; `tool-request.ts` normaliser + SHA-256 digest; `live-tool-handler.ts` returns `ticket_number`/`ticket_id`/`reply`/`duplicate`; `phase4_verification.sql` proves create, duplicate same id/ticket, no second ticket/event/tool_requests row, whitespace-key canonicalisation, merge/reopen/priority monotonicity; local tests `phase4-ticket-tool.test.mjs` (17), `phase4-live-store.test.mjs` (6), `phase4-migration-static.test.mjs` (7). **Recorded hosted:** `ticket_create` estimate T-0045 / complaint T-0046 (200, mode on); `ticket_duplicate` both 200 same ticket T-0045 `duplicate:true` `same_ticket:true`; duplicate-key query zero rows; signed post-call webhook linked the tool ticket with zero duplicate `post_call` ticket. **BLOCKED:** real-phone P4-01/P4-02 (Vobiz missing + launch agent version/tool config uncommitted), so the spoken holding line/readback itself was not observed on a call. | **PARTIAL** (backend/idempotency verified local + hosted endpoint; real-phone readback blocked) |
| 2 | Slow/down/wrong-secret endpoint → caller hears calm "I have noted your request, the team will contact you" sentence, conversation continues, no error ever returned to agent, ticket still created post-call from extracted answers; call does not depend on Supabase being up | `live-tool-handler.ts`: non-POST 405; missing/wrong `x-tool-secret` → 401 before any store/body work; malformed JSON, invalid args, store failure/throw, missing ticket fields and timeout (>`TOOL_TIMEOUT_MS = 2500` ms inside Sarvam 3000 ms Max wait) all return HTTP 200 `{ok:true, reply:CALM_FAILURE_REPLY, ticket_number:'', ticket_id:'', mode:'fallback'}` with **no `error` key**; outer catch never throws; `tool-config.json` `if_it_fails` equals `CALM_FAILURE_REPLY` exactly; Phase 3 post-call pipeline (verified 29/29 hosted, 116 tests) creates the ticket from extracted answers with raw-save-first -> 200 on apply failure; `tools/phase4-ticket-tool.test.mjs` tests 11, 13, 14, 15, 16 cover 401 zero store calls, 500 misconfig, lite zero-DB, all fallback cases including timeout and no-PII logs. **Recorded hosted:** `ticket_wrong_secret` 401 (fixed wrong literal, exit 0); `ticket_lite` 200 plain noted reply no ticket number; normal `ticket_create` 200 T-0045/T-0046; mode restored `on`/`off`. **BLOCKED:** real-phone P4-04/P4-05 failure drills (same prerequisites). | **PARTIAL** (handler/fallback + Phase 3 post-call verified local + hosted wrong-secret probe; real-phone P4-04/05 blocked) |
| 3 | Staging configuration audit shows no other live behaviour: no mid-call branch/price lookup, no callback tool, no on-end hook | `agent-config-audit.ts` `auditAgentLiveConfig` (profile `launch_hook_off` / `hook_probe`): exactly one enabled `create_ticket` custom tool (POST, placeholder-aware https `/functions/v1/live-call/tool-create-ticket`, `x-tool-secret` auth, Max wait 1–3000 ms, calm wording, `ticket_number` reply variable), rejects extra/forbidden/unknown/disabled tools, locks built-ins to `end_interaction`/`handle_voicemail`/`change_output_language` (rejects `query_knowledge_base`/`call_transfer`/unknown), rejects on-end hook under aliases `on_end_hook`/`on_end_config`/`on_end`, rejects live transfer, rejects inline secrets anywhere with metadata allowlist, enforces exact 26 output variables, launch start-hook null / probe complete nine-variable on_start hook; `scripts/live-config-audit.ts` prints safe verdict only; `supabase/agent/phase4/tool-config.json`, `hook-config.json`, `expected-launch-config.json`, `expected-hook-probe-config.json` (`snapshot_kind: expected_contract_not_hosted_observation`); tests `phase4-agent-package.test.mjs` (7), `phase4-config-audit.test.mjs` (15 mutation/alias/CLI tests). Live routes actually deployed in `live-call/index.ts` are only `tool-create-ticket`, `caller-context`, auth-free `warm`; store adapter calls only `apply_ticket_tool` and `caller_context_bundle`. Local CLI smoke on both expected snapshots: `ok:true`, `violations:[]`, exit 0. **BLOCKED:** hosted LIVE-03 audits of the actual launch/hook-probe hosted snapshots — hosted agent remains baseline `app_version 3` with no tool/hook configured; Sarvam MCP credential allow-list requires user console selection, then configure/commit versions and export snapshots. | **PARTIAL** (audit contract/CLI/expected snapshots verified local; hosted snapshots BLOCKED and staged hosted agent not yet configured with tool/hook) |
| 4 | Launch agent version runs with start hook off; lite mode answers instantly with no DB read; full mode supplies caller identity, business status, rota transfer target and blocked/VIP/last-summary/open-ticket variables in one round trip, enabled only after timed off/lite/full test calls | `caller-context.ts` pure nine-variable evaluator (`caller_name, caller_known, language, previous_summary, open_ticket, business_status, transfer_available, transfer_number, is_blocked`), conservative IST business status (empty hours -> unknown, holiday precedence, closed flag, overnight windows attributed to start day after review fix), rota transfer gated on `transfer_enabled`, not closed/holiday, not blocked, active day/time window (lowest rank, name/phone tie-break, overnight continuation), `is_vip` read but never emitted, `open_ticket` formatted T-number + 120-char summary, exactly nine keys; `live-hook-handler.ts`: constant-time auth, 401 before body/store, `off`/`lite` return `EMPTY_CALLER_CONTEXT` with zero store calls/no body read, `full` parses body defensively, extracts phone only from call-context fields (`user_phone_number`/`caller_number`/`user_identifier`), exactly one `caller_context_bundle` RPC within 3000 ms timeout race, safe-default 200 on any failure; `live-call/index.ts` reads `START_HOOK_MODE` default `off`; migration 012 `caller_context_bundle` returns six-key bundle (contact allowlisted incl. `blocked`/`is_vip`, latest open ticket, hours, holidays, active staff, settings). Tests `phase4-caller-context.test.mjs` (20), `phase4-keep-warm.test.mjs` (12), `phase4-migration-static.test.mjs`; `phase4_verification.sql` proves bundle known/unknown/null phone and empty launch hours/holidays/staff. **Recorded hosted:** `hook_lite` 200 exactly nine keys safe defaults `empty_context_match:true`; `hook_full` 200 nine keys safe enums + synthetic context (`caller_known:"yes"`, `open_ticket_present:true`, `caller_name_present:true`); hosted baseline agent `app_version 3` has `on_start_config null` (launch hook off) and Nagaraj prompt unchanged (no overlay applied). **BLOCKED:** launch and hook-probe agent version commits (versions.json pending/null), timed off/lite/full real calls P4-06..P4-08, and the "enabled only after timed test calls" gate. | **PARTIAL** (endpoint modes verified local + hosted probes; agent version commits, timed calls and hook-on enablement gate BLOCKED) |
| 5 | With hook full, blocked caller ended politely and still logged; numbers calling >10 times/day appear on review list; keep-warm ping keeps live route answering fast with no 401s | `caller-context.ts` emits `is_blocked:"yes"` when `contact.blocked === true`; `hook-config.json` rule "If is_blocked is yes, politely end the call; do not help further; the call is still logged by the post-call webhook"; hook-off provider-block boundary documented; `review-list.ts` `findFrequentCallers` strictly `>10` inbound non-null-phone calls per caller per Asia/Kolkata day reusing `istDateFromTimestamp`, deterministic sorting, exclusions (outbound/withheld/invalid/exact-10); migration 012 `v_review_block_suggestions` (`security_invoker=true`, SELECT only to authenticated, anon revoked, `count(*) > 10`, IST date) parity asserted; `phase4_verification.sql` proves 11 suggested / 10 not / split-day not / outbound+withheld excluded; tests `phase4-review-list.test.mjs` (13); **recorded hosted:** review view query for synthetic pattern returned 0 rows (single probe call, consistent with strict >10), settings defaults `start_hook_mode=off`, `ticket_tool_mode=on`, `transfer_enabled=false`. `keep-warm.ts` + `keep-warm/index.ts`: constant-time `x-cron-secret`, one GET to fixed https `<SUPABASE_URL>/functions/v1/live-call/warm` under AbortController timeout, response/logs only `ok`/`live_ok`/`live_status`/`latency_ms`, never throws; `live-call /warm` auth-free constant GET/HEAD 200 `{ok:true,warm:true}` no DB; tests `phase4-keep-warm.test.mjs` (12). **Recorded hosted:** `warm` 200 no auth/no 401; `keep_warm` 200 `live_ok:true`, `live_status:200`, `latency_ms:218` (post-review strict rerun; first run 1354), missing/wrong header 401; P4-10 passed; no cron job created (`cron.job` matches 0). **BLOCKED:** real-phone P4-09 blocked caller; agent versions uncommitted. **Deferred to Phase 8 JOB-10:** every-5-minute pg_cron schedule, `job_runs`, missed-run alerting. | **PARTIAL** (blocked-caller logic + review view/helper + keep-warm endpoint verified local + hosted probes; P4-09 real call blocked; schedule deferred Phase 8 JOB-10) |

**Score:** 5/5 success criteria code-complete and locally/hosted-endpoint verified; 5/5 remain PARTIAL only because of the 13 documented manual/hosted-agent/real-call blockers. 0 code gaps. 0 behavior-unverified code truths.

---

## Observable Truths (must-haves summary)

| # | Truth (deliverable) | Status | Evidence |
|---|---------------------|--------|----------|
| 1 | Migration 012 defines `apply_ticket_tool`, `caller_context_bundle`, `v_review_block_suggestions`, idempotency indexes, service-role-only SECURITY DEFINER pinned search_path, `security_invoker` view | ✓ VERIFIED | `012_live_call.sql` read in full; `phase4-migration-static.test.mjs` tests 1–7; recorded hosted apply HTTP 201; `phase4_verification.sql` PASS proofs (security/grants) |
| 2 | `tool-request.ts` pure normaliser/digest/constants reusing `ticketPriority`/`normalisePhoneE164` | ✓ VERIFIED | `tool-request.ts` read; tests 1–8; static purity test 17 |
| 3 | `live-tool-handler.ts` constant-time auth 401 before store, lite zero DB, one store call, 2500 ms timeout, calm 200 fallback no `error` key, PII-free logs | ✓ VERIFIED | Code read; tests 9–16; behavioral timeout and fallback assertions confirmed |
| 4 | `live-store-supabase.ts` two RPCs only, allowlisted result, `redactPii`-sanitised errors, no direct table/log/env | ✓ VERIFIED | Code read; `phase4-live-store.test.mjs` tests 1–6 |
| 5 | `live-call/index.ts` thin Deno entry: pinned `npm:@supabase/supabase-js@2.120.1`, five env names, constant 500 guard, three routes, warm auth-free/constant/no DB | ✓ VERIFIED | Code read; `phase4-live-entries.test.mjs` tests 1–5; `phase4-caller-context.test.mjs` test 20; hosted probes recorded |
| 6 | `caller-context.ts` nine ordered variables, conservative IST business status incl. overnight start-day rule, rota transfer gating/tie-break, open-ticket formatting, no `is_vip` emission | ✓ VERIFIED | Code read; `phase4-caller-context.test.mjs` tests 1–9 (incl. updated overnight assertions); review CR-04-01 fixed in `32ad68f` |
| 7 | `live-hook-handler.ts` constant-time auth, off/lite zero DB no body read, full single RPC + 3000 ms timeout + safe-default 200, PII-free logs | ✓ VERIFIED | Code read; tests 10–17; hosted hook_lite/hook_full probes recorded |
| 8 | `keep-warm.ts` + `keep-warm/index.ts`: `x-cron-secret` constant-time auth, one GET to fixed live warm URL with timeout, latency-only summary, two env names, no scheduling | ✓ VERIFIED | Code read; `phase4-keep-warm.test.mjs` tests 1–12; hosted keep_warm/warm probes recorded; scheduling explicitly deferred Phase 8 JOB-10 |
| 9 | `review-list.ts` `findFrequentCallers` >10 per caller per IST day, boundary/exclusions/determinism, view parity | ✓ VERIFIED | Code read; `phase4-review-list.test.mjs` tests 1–13; migration 012 view; verification SQL review proofs recorded HTTP 201 |
| 10 | `agent-config-audit.ts` + `live-config-audit.ts` LIVE-03 audit with aliases/canonical precedence, placeholder-aware https rule, broadened inline-secret scan, exact 26 variables, hook profiles | ✓ VERIFIED | Code read; `phase4-config-audit.test.mjs` tests 1–15; local CLI run on both expected snapshots `ok:true` exit 0 |
| 11 | Phase 4 agent package (`tool-config`, `hook-config`, `versions` pending/null, two expected snapshots) with Phase 2 staging untouched | ✓ VERIFIED | JSON files read; `phase4-agent-package.test.mjs` tests 1–7; `git status`/`git log` confirm `supabase/agent/staging/**` untouched |
| 12 | `live-probe.ts` 8 scenarios, 10 s timeout, strict expectations, credential/query rejection, dry-run no secrets/network, allowlisted summaries, synthetic fixtures | ✓ VERIFIED | Code read; `phase4-live-probe.test.mjs` 11 tests incl. 8b; local dry-runs exit 0 safe summaries; fixtures synthetic-only read |
| 13 | `phase4_verification.sql` rolled-back synthetic proofs incl. whitespace-key + priority monotonicity section 9, no bare DDL/DML | ✓ VERIFIED | File inspected (1221 lines, 60+ PASS notices); static tests 5–7; recorded hosted HTTP 201 no exceptions post-review |
| 14 | Runbook Steps 0–8, probe/audit/MCP commands, P4-01..P4-10 matrix, read-only queries, honest 18 pass / 13 BLOCKED results; versions pending/null | ✓ VERIFIED | `docs/runbook-phase4.md` read; table counts parsed = 31 rows / 18 pass / 13 BLOCKED / 0 Pending; `phase4-runbook.test.mjs` 8 tests; versions.json read |
| 15 | Review 7/7 fixed and re-verified | ✓ VERIFIED | Code reflects CR-04-01..07 fixes; `git log` fix commits `32ad68f`, `8408b1f`, `d57271a`, `52efc2a`, `1e49270`; tests 121 pass; hosted re-verification recorded |

---

## Requirements Coverage

| Requirement | Source Plan(s) | Description (phase-relevant) | Status | Evidence |
|-------------|----------------|------------------------------|--------|----------|
| LIVE-01 | 04-01, 04-03, 04-04 | `create_ticket` is the only mid-call tool; short line first; short Max wait + calm failure sentence; ticket number saved to variable and repeated; lite plain noted reply | **PARTIAL** | Contract/handler/migration/lite verified local + hosted endpoint probes (`ticket_create` T-0045/T-0046, `ticket_lite`); `tool-config.json` prompt overlay/Max wait 3000/calm wording/`ticket_number` reply var; audit enforces only `create_ticket`; blocked: committed agent version + real-phone holding line/readback P4-01/P4-03 (13 BLOCKED rows) |
| LIVE-02 | 04-01 | Idempotent on interaction id + tool + normalised args in `tool_requests`; repeat returns same answer, creates nothing twice | **VERIFIED** | `012` advisory lock + stored replay + `on conflict do nothing`; 005 unique index; whitespace-key canonicalisation; `phase4_verification.sql` duplicate/no-second-row proofs; `tests/phase4-ticket-tool.test.mjs` 8/10; recorded hosted `ticket_duplicate` both 200 same ticket T-0045 `duplicate:true` `same_ticket:true`, duplicate-key query zero rows (real-phone P4-02 blocked only for spoken repeat) |
| LIVE-03 | 04-03, 04-04 | No other live behaviour exists: no branch/price lookup, no callback tool, no on-end hook, no live lookup for callbacks | **PARTIAL** | Only live routes are tool/hook/warm; tool-config/hook-config/expected snapshots declare only `create_ticket`, `on_end_hook:null`, `transfer_config:null`; audit module enforces mutations + local audit `ok:true`; blocked: hosted launch/probe snapshot audits (Sarvam MCP credential allow-list; hosted agent not yet configured/committed with tool/hook) |
| LIVE-04 | 04-01 | Live endpoint authenticates with secret header, rejects anything else, one DB round trip, answers safely within ~3s on slow work, never returns an error to the agent | **VERIFIED** | Constant-time `x-tool-secret` 401 before store/body; 500 misconfig / 405 method only; one `apply_ticket_tool`/`caller_context_bundle` RPC; 2500 ms tool timeout inside 3000 ms Max wait; always HTTP 200 calm fallback with no `error` key; tests 11–17 + 10–17; recorded hosted wrong-secret 401 and normal 200 probes |
| LIVE-05 | 04-02, 04-04 | Start-of-call hook switch: `off` default, `lite` instant empty no DB read, `full` reads contact, business status from hours/holidays, rota transfer target, blocked/VIP/last summary/open ticket into the nine variables | **VERIFIED** | `caller-context.ts` + `live-hook-handler.ts` + `caller_context_bundle`; 20 caller-context tests; verification SQL bundle proofs; recorded hosted `hook_lite` exact empty nine keys and `hook_full` nine keys safe enums with synthetic contact/open ticket; VIP read in bundle never emitted; timed real calls are SC4 process gate blocked (P4-06..08) |
| LIVE-06 | 04-01, 04-02, 04-04 | Ticket-tool lite mode: endpoint answers instantly with plain noted reply and ticket created after call from extracted answers | **VERIFIED** | Handler `lite` returns `LITE_TICKET_REPLY` with zero store calls; recorded hosted `ticket_lite` 200 mode lite no ticket number; Phase 3 post-call pipeline verified (116 tests + hosted 29/29) creates post-call ticket; P4-03 real-phone blocked only |
| CALLER-04 | 04-02, 04-03, 04-04 | Blocked callers never helped: hook full `is_blocked=yes` ends politely and still logged; hook off blocks at phone provider; review list suggests numbers >10 times/day | **PARTIAL** | `is_blocked` emitted; `hook-config` rule polite end + post-call webhook logs; `review-list.ts` + view + verification SQL >10 boundary proofs + 13 tests; recorded hosted review view 0 rows consistent; blocked: P4-09 real-phone blocked-caller call; hook-off phone-provider block is manual provider action; UI is Phase 5 |
| JOB-01 | 04-02, 04-04 | `keep-warm` runs every 5 minutes and pings the live function so tools answer fast | **PARTIAL** | `keep-warm` handler + thin entry + auth-free `/warm` route verified local + hosted probe (`live_ok:true`, `live_status:200`, 218 ms, no 401; P4-10 pass); no schedule created: every-5-minute pg_cron + `job_runs` + missed-run alerting explicitly deferred to **Phase 8 JOB-10** (see deferred list) |
| OPS-05 | 04-01, 04-02, 04-04 | Callers do not depend on Supabase while talking: hook off + tool fallback wording continue conversation even if project slow/paused/down; webhook/reconcile record everything once back | **PARTIAL** | Hook off/lite zero DB; tool calm 200 fallback on timeout/error no `error` key; Phase 3 raw-save-first/retry-events verified; local tests + hosted wrong-secret 401/normal probes; blocked: real-phone P4-04/05 conversation-continues drill (Vobiz + uncommitted agent version); full reconcile lattice is Phase 8 |

**Requirements:** 9/9 implemented and verified at code/local + hosted-endpoint level; 4/9 (`LIVE-02`, `LIVE-04`, `LIVE-05`, `LIVE-06`) fully end-to-end verified; 5/9 (`LIVE-01`, `LIVE-03`, `CALLER-04`, `JOB-01`, `OPS-05`) PARTIAL only on the 13 blocked manual/hosted-agent/real-call items or the Phase 8 JOB-10 schedule deferral. **0 GAP.**

---

## Security & Compliance Gates

| Gate | Evidence | Status |
|------|----------|--------|
| Constant-time header auth before DB | `live-tool-handler.ts` and `live-hook-handler.ts` use `constantTimeEqualString` before body/store; `keep-warm.ts` uses `x-cron-secret`; missing/wrong returns 401 with zero store/fetch calls. Tests: `phase4-ticket-tool` 11, `phase4-caller-context` 11, `phase4-keep-warm` 4; recorded hosted wrong-secret 401 / keep-warm 401 without header | ✓ VERIFIED |
| No secrets or PII in logs/responses | Tool/hook/keep-warm logs carry only mode/outcome/tool/duplicate/keys-count/ms/latency; 200 tool/hook responses contain no phone, name, summary, transcript or secret; store errors sanitised through `redactPii` capped 500 chars; tests 16 (tool), 16 (hook), 9 (keep-warm); secret-shaped literal scan across Phase 4 implementation/docs/fixtures → no hits | ✓ VERIFIED |
| SECURITY DEFINER + pinned `search_path`, service-role-only execute | Both 012 functions `security definer set search_path = ''`; `revoke all ... from public, anon, authenticated; grant execute ... to service_role`; static tests 2–3; verification SQL privilege assertions (recorded PASS) | ✓ VERIFIED |
| View/RLS preservation | `v_review_block_suggestions` `security_invoker = true`, revoke from public/anon/authenticated then grant SELECT only to authenticated; no RLS policy changed; viewers get zero rows via base `calls` RLS; Phase 5 owns role-aware UI masking; verification SQL asserts view option/grants | ✓ VERIFIED |
| Thin pinned Deno entries | `live-call/index.ts` imports `npm:@supabase/supabase-js@2.120.1`; entries read env names only (`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `TOOL_SECRET`, `TICKET_TOOL_MODE`, `START_HOOK_MODE`; keep-warm only `SUPABASE_URL`, `CRON_SECRET`), constant 500 misconfigured guard, no logging/JWT checks/direct table access; static tests `phase4-live-entries` 1–5, `phase4-keep-warm` 11 | ✓ VERIFIED |
| Zero npm dependencies | No `package.json`; Node v26 native TS execution via built-in `node --test`; shared modules use Web globals/Web Crypto only; static purity tests (`phase4-ticket-tool` 17, `phase4-live-store` 6, `phase4-caller-context` 18, `phase4-review-list` 11, `phase4-config-audit` 11) | ✓ VERIFIED |
| Frozen migrations / Phase 2 staging untouched | `git diff --name-only 54e41d1..HEAD -- 001..010` empty; Phase 2 `supabase/agent/staging/**` no commits since `1fe2a92`, working tree clean; `phase4-agent-package` test 7 asserts Phase 2 package intact; `011` update is the approved review fix only | ✓ VERIFIED |
| Scope boundaries (no Phase 5+ implementation, no scheduling) | Diff since Phase 3 close lists only Phase 4 implementation/tests/docs/planning; no dashboard UI/editors/callbacks/transfers/reconcile/alerting; no `cron.schedule`/`pg_net` job in migration 012, entries, or runbook instructions (static tests forbid); `cron.job` matches 0 recorded | ✓ VERIFIED |
| Honest runbook / versions ledger | Step 8 table 18 pass / 13 BLOCKED / 0 Pending; pass rows carry reported non-secret observations; blocked rows carry blocker text only; `versions.json` both slots `pending-commit` + null `sarvam_app_version`/`committed_at`; expected snapshots labelled `expected_contract_not_hosted_observation`; `phase4-runbook` test 6–8 | ✓ VERIFIED |
| Review fixes applied and hosted re-verified | CR-04-01 overnight start-day (caller-context + tests); CR-04-02/03 per-contact+type advisory lock, `FOR UPDATE`, current-row priority rank, trimmed keys in 011/012 + static/verification proofs; CR-04-04 10 s probe timeout + strict expectations (test 8b); CR-04-05 credentialed URL rejected + dry-run placeholder (no env read); CR-04-06 broadened inline-secret scan; CR-04-07 runbook wording; commits `32ad68f`, `8408b1f`, `d57271a`, `52efc2a`, `1e49270`; recorded hosted reverify | ✓ VERIFIED |

---

## Data-Flow Trace (Level 4)

| Path | Data Source | Produces Real Data | Status |
|------|-------------|--------------------|--------|
| Sarvam tool call → `live-call /tool-create-ticket` → `createTicketToolHandler` → `createSupabaseLiveStore.applyTicketTool` → `apply_ticket_tool` RPC → `contacts`/`tickets`/`ticket_events`/`tool_requests` | `request.json()` → `normaliseTicketArguments` → SHA-256 digest → single RPC with service-role client; RPC persists atomic ticket + audit row and returns `ticket_id`/`ticket_number` | Yes (no static returns; failure/timeout paths return calm fallback, never fabricated ticket number); hosted probe recorded T-0045/T-0046 persisted and linked by webhook | ✓ FLOWING |
| Sarvam start hook → `live-call /caller-context` → `createCallerContextHandler` → `createSupabaseLiveStore.getCallerContextBundle` → `caller_context_bundle` RPC → contacts/tickets/business_hours/holidays/staff_directory/settings | Modes: off/lite return frozen `EMPTY_CALLER_CONTEXT` with zero store/body read; full calls one RPC with call-context phone only and maps bundle through `buildCallerContextVariables`; hosted `hook_full` probe reflected synthetic contact/open ticket with safe enums | Yes | ✓ FLOWING |
| `keep-warm` POST → `createKeepWarmHandler` → single GET live-call `/warm` (auth-free constant response) | Real outbound HTTP via injected/global fetch with AbortController timeout; returns `live_ok`/`live_status`/`latency_ms` only; hosted probe recorded `live_ok:true`, `live_status:200`, `latency_ms:218` | Yes | ✓ FLOWING |
| LIVE-03 audit CLI → `live-config-audit.ts` → `auditAgentLiveConfig` | Reads operator-supplied/expected snapshot file only in guarded main, prints safe `{profile, ok, violations, summary}`; local run on expected snapshots `ok:true` | Yes (expected contracts; hosted snapshots blocked) | ✓ FLOWING (local contracts) |
| `review-list.ts` `findFrequentCallers` / 012 `v_review_block_suggestions` | Pure helper over `calls` rows (real `istDateFromTimestamp`); view groups real `calls` by IST day >10 under base RLS; hosted read-only query returned 0 rows consistent with single probe call | Yes | ✓ FLOWING |

---

## Key Link Verification

| From | To | Via | Status |
|------|----|-----|--------|
| `live-tool-handler.ts` | `tool-request.ts` | imports `TOOL_NAME`, `CALM_FAILURE_REPLY`, `LITE_TICKET_REPLY`, `TOOL_TIMEOUT_MS`, `normaliseTicketArguments`, `computeArgsDigest` (no duplicated literals) | ✓ WIRED |
| `tool-request.ts` | `ticket-rules.ts`, `phone.ts` | imports `ticketPriority` unchanged and `normalisePhoneE164` | ✓ WIRED |
| `live-tool-handler.ts`, `live-hook-handler.ts`, `keep-warm.ts` | `webhook-processor.ts` | import `constantTimeEqualString` for constant-time auth | ✓ WIRED |
| `live-hook-handler.ts` | `caller-context.ts` | imports `buildCallerContextVariables`, `EMPTY_CALLER_CONTEXT` | ✓ WIRED |
| `live-store-supabase.ts` | `012_live_call.sql` | RPC params `p_tool`/`p_interaction_id`/`p_args`/`p_args_digest` and `p_phone_e164` match the 012 functions exactly | ✓ WIRED |
| `live-call/index.ts` | `live-tool-handler.ts`, `live-hook-handler.ts`, `live-store-supabase.ts` | thin wiring: one client, one store, two handlers, `/warm` constant route before handlers | ✓ WIRED |
| `keep-warm/index.ts` | `keep-warm.ts` | builds `<SUPABASE_URL>/functions/v1/live-call/warm` and delegates to `createKeepWarmHandler` | ✓ WIRED |
| `agent-config-audit.ts` | `tool-request.ts`, `agent-variables.ts` | imports `CALM_FAILURE_REPLY` and `OUTPUT_VARIABLE_NAMES` unchanged | ✓ WIRED |
| `scripts/live-probe.ts` | `live-probe-fixtures.json`, `tool-request.ts`, `caller-context.ts`, `log.ts` | loads fixtures in guarded main; imports reply constants/`EMPTY_CALLER_CONTEXT`/`redactPii` | ✓ WIRED |
| `scripts/live-config-audit.ts` | `agent-config-audit.ts` | imports `auditAgentLiveConfig`; guarded main reads file | ✓ WIRED |
| `docs/runbook-phase4.md` | `012_live_call.sql`, `phase4_verification.sql`, `scripts/live-probe.ts`, `scripts/live-config-audit.ts`, `tool-config.json`, `hook-config.json`, `versions.json` | steps reference exact paths, commands, fixture ids and profiles (static runbook tests) | ✓ WIRED |
| `review-list.ts` | `wallet.ts` | imports `istDateFromTimestamp` (no duplicated IST math) | ✓ WIRED |

---

## Behavioral Spot-Checks

| Behavior | Command | Result | Status |
|----------|---------|--------|--------|
| All 11 Phase 4 test files | `node --test tests/phase4-*.test.mjs` | **121 tests, 121 pass, 0 fail, 0 skipped** | ✓ PASS |
| Full local suite | `node --test tests` | **376 tests, 376 pass, 0 fail, 0 skipped** | ✓ PASS |
| Phase 3 regression | `node --test tests/phase3-*.test.mjs` | **116 tests, 116 pass, 0 fail, 0 skipped** | ✓ PASS |
| LIVE-03 audit CLI on expected launch snapshot | `node scripts/live-config-audit.ts --config=supabase/agent/phase4/expected-launch-config.json --profile=launch_hook_off` | `{"profile":"launch_hook_off","ok":true,"violations":[],"summary":{"custom_tools":["create_ticket"],"start_hook_attached":false,"on_end_hook_present":false,"builtin_enabled":["change_output_language","end_interaction","handle_voicemail"]}}`, exit 0 | ✓ PASS |
| LIVE-03 audit CLI on expected hook-probe snapshot | `node scripts/live-config-audit.ts --config=supabase/agent/phase4/expected-hook-probe-config.json --profile=hook_probe` | `{"profile":"hook_probe","ok":true,"violations":[],"summary":{"custom_tools":["create_ticket"],"start_hook_attached":true,"on_end_hook_present":false,"builtin_enabled":["change_output_language","end_interaction","handle_voicemail"]}}`, exit 0 | ✓ PASS |
| Probe CLI dry-run (`ticket_create`, `keep_warm`) | `node scripts/live-probe.ts --scenario=... --base-url=https://wbuqyyyucicobxygadfq.supabase.co/functions/v1 --dry-run` | exit 0; safe summary with URL/method/body_bytes/header names only, no secret values, no network | ✓ PASS |
| Frozen migrations 001–010 unchanged | `git diff --name-only 54e41d1..HEAD -- supabase/migrations/001..010` | empty | ✓ PASS |
| Phase 2 staging untouched | `git status --short supabase/agent/staging supabase/staging`; `git log --oneline -- supabase/agent/staging` | empty; last commit `1fe2a92` (Phase 2) | ✓ PASS |
| Debt-marker scan (case-sensitive) | `Select-String -Pattern '\b(TBD\|FIXME\|XXX\|TODO\|HACK)\b'` across all modified implementation/config/runbook files | 0 hits | ✓ PASS |
| Secret-shaped literal scan | regex `sk_…`/`whsec_…`/`Bearer …`/JWT across Phase 4 files | 0 hits | ✓ PASS |
| Runbook Step 8 status counts | parse markdown table rows | 31 rows: **18 pass / 13 BLOCKED / 0 Pending** | ✓ PASS |

No servers started, no hosted/network/DB access performed (by instruction); hosted results are recorded orchestrator-reported observations only.

---

## Probe Execution

| Probe | Command | Result | Status |
|-------|---------|--------|--------|
| Conventional shell probes `scripts/*/tests/probe-*.sh` | `find scripts -path '*/tests/probe-*.sh'` (none exist) | No shell probes declared or implied by Phase 4 plans | N/A |
| Operator live-probe CLI (`scripts/live-probe.ts`) | Local `--dry-run` smoke (run above) | exit 0 safe summaries | ✓ PASS (dry-run) |
| Hosted 8 probe scenarios | Recorded orchestrator-reported runs (not re-executed): ticket_create, ticket_duplicate, ticket_wrong_secret, ticket_lite, hook_lite, hook_full, warm, keep_warm | All exit 0 with expected results (T-0045/T-0046, duplicate true, 401, lite no ticket number, empty nine keys, nine keys safe enums, warm 200, keep_warm `live_ok:true`/`live_status:200`/`218 ms`) | ✓ PASS (recorded) |

---

## Test Quality Audit

| Test File | Linked Req | Active | Skipped | Circular | Assertion Level | Verdict |
|-----------|-----------|--------|---------|----------|-----------------|---------|
| `tests/phase4-ticket-tool.test.mjs` | LIVE-01, LIVE-02, LIVE-04, LIVE-06, OPS-05 | 17 | 0 | No | Value + Behavioral (mock store, timeout race, response shape, log capture) | PASS |
| `tests/phase4-live-store.test.mjs` | LIVE-01, LIVE-04, LIVE-05 | 6 | 0 | No | Value + Behavioral (fake client RPC params/sanitisation) | PASS |
| `tests/phase4-live-entries.test.mjs` | LIVE-01, LIVE-04, LIVE-05 | 5 | 0 | No | Static source contract + Behavioral (env/route/wiring assertions) | PASS |
| `tests/phase4-migration-static.test.mjs` | LIVE-02, LIVE-04, CALLER-04 | 7 | 0 | No | Value/static contract incl. review-fix regressions (SQL text asserts; behavioral proof delegated to recorded hosted verification SQL) | PASS |
| `tests/phase4-caller-context.test.mjs` | LIVE-05, LIVE-06, CALLER-04, OPS-05 | 20 | 0 | No | Value + Behavioral (evaluator boundaries, handler store-call counts, timeout, logs) | PASS |
| `tests/phase4-keep-warm.test.mjs` | JOB-01, OPS-05 | 12 | 0 | No | Value + Behavioral (fake fetch, timeout, leak scan) | PASS |
| `tests/phase4-review-list.test.mjs` | CALLER-04 | 13 | 0 | No | Value + Behavioral (threshold boundaries, IST day split, exclusions) | PASS |
| `tests/phase4-agent-package.test.mjs` | LIVE-01, LIVE-03 | 7 | 0 | No | Value/static contract (JSON schema, pending-state XOR, Phase 2 untouched) | PASS |
| `tests/phase4-config-audit.test.mjs` | LIVE-03 | 15 | 0 | No | Value + Mutation (every violation class, aliases, CLI smoke on temp files) | PASS |
| `tests/phase4-live-probe.test.mjs` | OPS-05, LIVE-01, LIVE-06 | 11 | 0 | No | Value + Behavioral (fixtures, builder, summaries, expectation gate, dry-run CLI) | PASS |
| `tests/phase4-runbook.test.mjs` | OPS-05, LIVE-03, JOB-01 | 8 | 0 | No | Value/static contract (coverage, honesty, statuses, version slots) | PASS |

**Disabled tests on requirements:** 0 → no BLOCKER. **Circular patterns detected:** 0 (no test writes fixtures from system under test; expected values are explicit literals or independent contract constants) → no BLOCKER. **Insufficient assertions:** 0 → no WARNING. Note: SQL migration behavior proofs rely on `phase4_verification.sql` being executed hosted (recorded HTTP 201 post-review with section 9 proofs); static tests alone do not execute SQL locally (no local Postgres), which is the documented Phase 4 test strategy and is covered by the recorded hosted run.

---

## Anti-Patterns Found

| File | Line | Pattern | Severity | Impact |
|------|------|---------|----------|--------|
| — | — | None blocking: no `TBD`/`FIXME`/`XXX`/`TODO`/`HACK` markers, no stub returns, no hollow props, no hardcoded empty data flowing to output, no secret-shaped literals, no PII in logs; "placeholder" hits are documented placeholder URL pattern (`<project-ref>`), dry-run placeholder literal and version-ledger note | ℹ️ Info | None |
| `docs/runbook-phase4.md` | 323 | Step 8 records `live-call` "latest deployed version 2"; post-review hosted re-verify (REVIEW-DISPOSITION + orchestrator facts) is **version 10**; Step 8 also records first-run `latency_ms:1354` while post-review strict rerun recorded `218` | ℹ️ Info | Documentation drift only; statuses unchanged 18 pass / 13 BLOCKED and hosted live is on the review-fixed v10. Not a code defect; runbook Step 8 deliberately left as the checkpoint record. |
| `supabase/migrations/012_live_call.sql` / `docs/runbook-phase4.md` | 6 / 22 | Wording still says "frozen 001-011 (no earlier migration is edited)"; 011 was updated by the approved review fix `8408b1f` and recorded re-applied HTTP 201 | ℹ️ Info | Documentation wording staleness only; `001`–`010` are untouched, `011` changes are review-approved and hosted re-applied. Not a code defect. |

---

## Findings: Genuine Gaps vs Manual Blocked Items vs Accepted Deviations

### Genuine code / requirement defect gaps

**None.** All in-scope Phase 4 code, migration, configs, CLIs, runbook and tests are implemented, wired, and passing (121 Phase 4 tests, 376 full suite, 116 Phase 3 regression). No stub, hollow data flow, missing artifact, or unwired key link was found.

### Manual / provider / telephony blocked items (13 BLOCKED rows — not code failures)

| # | Item | Blocker | Owner / next action | Note |
|---|------|---------|---------------------|------|
| 1 | LIVE-03 audit launch snapshot (`launch_hook_off`) | Sarvam MCP refused attaching stored credential to non-allowlisted tool URL `wbuqyyyucicobxygadfq.supabase.co` | User: select `x-tool-secret` credential in Sarvam console, commit launch version, export non-secret snapshot, run `node scripts/live-config-audit.ts --config=<snapshot> --profile=launch_hook_off` | Audit module/CLI verified locally on expected contract |
| 2 | LIVE-03 audit hook-probe snapshot (`hook_probe`) | Same MCP credential blocker + no hook-probe version committed | User: same steps with hook-probe version + `--profile=hook_probe` | — |
| 3 | Launch agent version committed (integer `app_version`, hook-off, Nagaraj prompt + approved tool-use overlay) | Same MCP credential blocker; no new version committed; hosted agent remains baseline `app_version 3`; `versions.json` slot stays `pending-commit`/null | User console/MCP after credential selection; report integer version + `committed_at` | Nagaraj prompt untouched on hosted; disclosure/unconfirmed-specifics sign-off still pending |
| 4 | Hook-probe agent version committed (on_start nine-variable hook) | Same MCP credential blocker | User console/MCP; report integer version + `committed_at` | Launch stays hook-off |
| 5–13 | P4-01..P4-09 real-phone timed/failure/blocked calls (9 rows) | Phase 2 Vobiz staging number/deployment missing **and** Step 5 launch/hook-probe versions + tool/hook config uncommitted (P4-07..P4-09 need hook-probe version) | User: once Vobiz number/deployment and Step 5 versions exist, run P4-01..P4-09 with synthetic/staging numbers and report timings/word observations only | P4-10 keep-warm operator probe already **pass** via hosted CLI/curl; no result fabricated |

Additional open manual prerequisites (outside the 13 table rows): production Supabase project must be created in Mumbai `ap-south-1` later (test project is `ap-southeast-1`, non-production); stored webhook config is rotated to `ai-inbound--31666032-3218`; user/client sign-off needed on Nagaraj prompt no-AI/no-recording-disclosure and unconfirmed-specifics deviations plus approval of minimal tool-use overlay before launch/publish.

### Deferred to later milestone phases (Step 9b)

| Item | Addressed In | Evidence |
|------|-------------|----------|
| keep-warm every-5-minute pg_cron schedule + `job_runs` bookkeeping + missed-run alerting (JOB-01 schedule portion) | Phase 8 (JOB-10) | Phase 8 requirements include JOB-10; Phase 8 success criterion 2 defines the pg_cron/pg_net/`job_runs`/alerting pattern; runbook Phase 4 and keep-warm code explicitly carry it forward and create no schedule |

### Accepted / recorded deviations (user-directed, tracked in STATE.md)

| Item | Status | Note |
|------|--------|------|
| Nagaraj prompt retains no AI disclosure and no recording disclosure; carries unconfirmed branch/phone/price specifics | Flagged for sign-off (user-directed Phase 2 deviation) | Recorded in `versions.json`, runbook prerequisites/Step 5, STATE.md; not resolved by Phase 4; needs explicit user/client acceptance before launch/publish |
| Sarvam tier stays PAYG (4 concurrent), Vercel Hobby licence risk | User-accepted Phase 1 deviations (OPS-07, OPS-06/AR-2) | Carried in STATE.md; not Phase 4 code scope |
| Synthetic hosted probe rows preserved on non-production test project (2 tool tickets T-0045/T-0046, 2 tool_requests, 1 linked synthetic call) | Intentional (for Phase 5 testing) | No real PII; non-production project only |
| 001–011 wording in 012/runbook / Step 8 deployed-version drift | Informational documentation drift | See Anti-Patterns table; no implementation change required for Phase 4 goal |

---

## Review Status

**`04-REVIEW.md`** (deep; 32 files; 0 critical, 0 high, 2 medium, 4 low, 1 info) → **`04-REVIEW-DISPOSITION.md`: all 7/7 findings fixed, 0 open, 0 deferred.**

- CR-04-01 (Medium) overnight hours/rota attributed to start day — fixed `32ad68f`; `caller-context.ts` `isOvernightContinuation`/`isOpenOnStartDay`, updated + expanded tests 4/6.
- CR-04-02 (Medium) concurrent merge/reopen race & stale priority rank — fixed `8408b1f`; per contact+type advisory lock, `FOR UPDATE` row locks, current-row priority rank in 011 and 012; verification SQL section 9 priority monotonicity proof; `phase4-migration-static.test.mjs` test 7.
- CR-04-03 (Low) trimmed idempotency key inconsistency — fixed `8408b1f`; canonical `v_interaction_id`/`v_digest` used for validation, lock, replay lookup, insert; unreachable NULL checks removed; verification SQL whitespace-key proofs; static test 7.
- CR-04-04 (Low) probe CLI timeout & strict expectations — fixed `d57271a`; 10 s AbortController timeout, sanitised errors, strict `scenarioExpectationMet`/`ticketDuplicateExpectationMet`; test 8b.
- CR-04-05 (Low) probe CLI credentialed URL & dry-run secret reads — fixed `d57271a`; reject userinfo/query/hash, dry-run fixed placeholders without reading env, safe display URL; tests.
- CR-04-06 (Low) inline-secret scan coverage — fixed `52efc2a`; broadened key regex + metadata allowlist + sensitive auth/headers containers; mutation tests.
- CR-04-07 (Info) runbook wording/blocker attribution — fixed `1e49270`; P4-08 VIP clarification, keep-warm `ok:true`, P4 rows cite both Vobiz and Step 5 uncommitted versions; statuses unchanged 18 pass / 13 BLOCKED.

**Post-fix verification (recorded hosted + re-run local):** local 121/121 Phase 4 + 376/376 full + 116/116 Phase 3; hosted updated `011`+`012` re-applied HTTP 201, updated `phase4_verification.sql` HTTP 201 no exceptions with rollback cleanup prefix preserving synthetic rows, `live-call` v10 ACTIVE `verify_jwt:false`, `keep-warm` v1, all 8 strict probes exit 0, modes restored `TICKET_TOOL_MODE=on` / `START_HOOK_MODE=off`.

---

## Verification Commands Run & Results

| Command | Result |
|---------|--------|
| `node --test tests/phase4-*.test.mjs` | **121 tests, 121 pass, 0 fail, 0 skipped** (11 files: 17+6+5+7+20+12+13+7+15+11+8) |
| `node --test tests` | **376 tests, 376 pass, 0 fail, 0 skipped** |
| `node --test tests/phase3-*.test.mjs` | **116 tests, 116 pass, 0 fail, 0 skipped** |
| `node scripts/live-config-audit.ts --config=supabase/agent/phase4/expected-launch-config.json --profile=launch_hook_off` | `ok:true`, `violations:[]`, exit 0 |
| `node scripts/live-config-audit.ts --config=supabase/agent/phase4/expected-hook-probe-config.json --profile=hook_probe` | `ok:true`, `violations:[]`, exit 0 |
| `node scripts/live-probe.ts --scenario=ticket_create --base-url=https://wbuqyyyucicobxygadfq.supabase.co/functions/v1 --dry-run` | exit 0; safe summary only (`body_bytes:435`, header names `content-type`,`x-tool-secret`) |
| `node scripts/live-probe.ts --scenario=keep_warm --base-url=https://wbuqyyyucicobxygadfq.supabase.co/functions/v1 --dry-run` | exit 0; safe summary only (header name `x-cron-secret`) |
| `git diff --name-only 54e41d1..HEAD -- supabase/migrations/001..010` | empty — frozen migrations 001–010 untouched |
| `git log --oneline -- supabase/migrations/011_apply_inbound_result.sql` | Phase 4 review fix `8408b1f` (approved race/priority fix) after Phase 3 commits |
| `git log --oneline -- supabase/agent/staging`; `git status --short supabase/agent/staging supabase/staging` | last commit `1fe2a92` (Phase 2); clean — Phase 2 staging package unchanged |
| `git log --oneline -30`; `git status --short` | Phase 4 plan/review/docs commits present; only untracked `.opencode/`, `.planning/phases/05-*`, `.planning/state.json`, PDF; no Phase 5+ implementation; no tracked uncommitted modifications |
| `Select-String` case-sensitive debt markers + secret-shaped literal scan across implementation/config/runbook | 0 hits |
| Runbook Step 8 table parse | 31 rows: **18 pass / 13 BLOCKED / 0 Pending** |
| `gsd-tools query verification.fingerprint` | `covered_files` (42) + `covered_digest` copied verbatim in frontmatter |
| `node --version` / dependency check | Node v26.15; no `package.json` (zero npm deps) |

**Recorded hosted checkpoint summary (NOT re-executed by verifier):** non-production test project `wbuqyyyucicobxygadfq` — migration `012` applied HTTP 201 and updated `011`+`012` re-applied HTTP 201; `phase4_verification.sql` HTTP 201 no exceptions (post-review run with in-transaction rollback cleanup prefix, new section 9 proofs passed); `live-call` deployed ACTIVE `verify_jwt:false` v10 and `keep-warm` ACTIVE `verify_jwt:false` v1; Edge secret names `TOOL_SECRET`/`CRON_SECRET`/`SARVAM_WEBHOOK_SIGNING_SECRET` present (values never printed); mode env defaults `TICKET_TOOL_MODE=on`/`START_HOOK_MODE=off` restored; all 8 strict probe scenarios exit 0 (T-0045/T-0046, duplicate true/same_ticket true, wrong_secret 401, ticket_lite plain reply no ticket number, hook_lite `empty_context_match:true`, hook_full nine safe enum keys, warm 200, keep_warm 200 `live_ok:true`/`live_status:200`/`latency_ms:218`); synthetic rows preserved (2 tool tickets, 2 tool_requests, 1 linked synthetic call, zero duplicate post-call ticket); Step 7 read-only queries matched expectations (review view 0 rows, six-key context bundle, settings defaults, cron 0). Hosted agent remains baseline `app_version 3`; `versions.json` slots stay `pending-commit`/null.

---

_Verified: 2026-12-20T09:31:51Z_
_Verifier: gsd-verifier (subagent, read-only local verification)_

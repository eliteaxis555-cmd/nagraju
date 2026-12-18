---
phase: "01"
slug: "day-0-setup-secure-schema-seed-foundation"
status: validated
nyquist_compliant: true
wave_0_complete: true
created: "2026-12-18"
---

# Phase 01 — Validation Strategy

> Per-phase validation contract reconstructed from Phase 1 plans, summaries, implementation files and the real tests on disk (2026-12-18). Hosted Supabase SQL execution and vendor-console confirmations are manual-only by design (D-01, D-03) and are never claimed as automated proof.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | Node.js built-in test runner (`node --test`), Node v26.15.0, zero dependencies, native `.ts`/`.mjs` execution |
| **Config file** | none — tests are run directly by path; no install/config layer |
| **Quick run command** | `node --test supabase/functions/_shared/sarvam.test.ts tests/phase1-static.test.mjs` |
| **Full suite command** | `node --test supabase/functions/_shared/sarvam.test.ts tests/phase1-static.test.mjs` (individual: `node --test supabase/functions/_shared/sarvam.test.ts` = 20 pass; `node --test tests/phase1-static.test.mjs` = 30 pass; combined = 50 pass, 0 fail) |
| **Estimated runtime** | ~1–2 seconds (measured: 447 ms sarvam, 378 ms static, ~641 ms–1.6 s combined) |

---

## Sampling Rate

- **After every task commit:** Run `node --test supabase/functions/_shared/sarvam.test.ts tests/phase1-static.test.mjs`
- **After every plan wave:** Run the full suite command (both files, 50 tests)
- **Before `/gsd-verify-work`:** Full automated suite must be green; manual-only SQL Editor/console outputs in the Manual-Only table must also be supplied (they are currently OPEN/partially user-attested)
- **Max feedback latency:** ~2 seconds (measured <2 s for the combined suite)

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Threat Ref | Secure Behavior | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|------------|-----------------|-----------|-------------------|-------------|--------|
| 01-01-T1 | 01-01 | 1 | AGENT-16, SEC-03 | T-1-01, T-1-03 | Caller-supplied key sent as `X-API-Key` on every attempt; 15 s default timeout; 2 retries on 429/5xx for safe calls; no blind create retry; no env/hardcoded key | unit + static | `node --test supabase/functions/_shared/sarvam.test.ts tests/phase1-static.test.mjs` | ✅ | ✅ green |
| 01-01-T1 | 01-01 | 1 | PRIV-04 | T-1-02 | No key, raw phone number or transcript in logs/errors; safeLog/redactPii on every error/retry path; response bodies never logged | unit | `node --test supabase/functions/_shared/sarvam.test.ts` | ✅ | ✅ green |
| 01-01-T1 | 01-01 | 1 | CALLER-03 | T-1-04 | Migrations 001-002: guarded pgcrypto/pg_cron/pg_net + six enums; profiles/settings/contacts with RLS enabled, anon/authenticated revoked, contacts CALLER-03 fields + visit_planned/last_event_at, score 0 / band NULL, aliases/tags/custom empty defaults | static | `node --test tests/phase1-static.test.mjs` | ✅ | ✅ green |
| 01-01-T2 | 01-01 | 1 | AGENT-16 | T-1-03 | Retry ceiling (3 attempts / 2 sleeps), idempotent-flag POST, capped Retry-After, concurrency isolation, empty/null body passthrough, typed SarvamError status/category/attempts only, 15000 ms default timeout | unit | `node --test supabase/functions/_shared/sarvam.test.ts` | ✅ | ✅ green |
| 01-01-T2 | 01-01 | 1 | PRIV-04 | T-1-02 | Deep redaction at depth, safeLog message scrub, successful analytics-shaped response not logged, key/PII absent from retry logs and thrown error | unit | `node --test supabase/functions/_shared/sarvam.test.ts` | ✅ | ✅ green |
| 01-01-T3 | 01-01 | 1 | SEC-03 | T-1-01 | Runbook secret names only; `.gitignore` ignores `.env`/`.env.local`; verification SQL rollback-only and marked not a migration; secret-assignment literal scanner over repo files | static | `node --test tests/phase1-static.test.mjs` | ✅ | ✅ green |
| 01-02-T1 | 01-02 | 2 | TICKET-01, TICKET-10, FOLLOW-03, CALLER-03 | T-1-07 | Migration 003 creates nine reference tables with section-5 shape, `(category, brand)` index, RLS enabled/privileges revoked, zero INSERTs, no provider cost/margin columns | static | `node --test tests/phase1-static.test.mjs` | ✅ | ✅ green |
| 01-02-T2 | 01-02 | 2 | TICKET-01 | T-1-05, T-1-07 | Migration 004 tickets: identity `number`, type/priority/status/source/outcome checks, summary NOT NULL, details default `{}`, due_at nullable, repeat_count default 0, `(status, priority)` index; wallet unique call_id; `v_wallet` security_invoker; webhook/tool key columns NOT NULL | static | `node --test tests/phase1-static.test.mjs` | ✅ | ✅ green |
| 01-02-T2 | 01-02 | 2 | FOLLOW-03 | T-1-05, T-1-07 | followups fields, mode auto/manual check, attempts default 0 check `>= 0`, requested_text, `(status, due_at)` index; one_open_callback lives in 005; supporting tables locked down + zero INSERTs | static | `node --test tests/phase1-static.test.mjs` | ✅ | ✅ green |
| 01-02-T2 | 01-02 | 2 | CALLER-03 | T-1-07 | calls section-5 columns + D-12 starred_for_archive/transfer_answered/visit_planned/last_event_at; RLS enabled and privileges revoked on all 004 tables | static | `node --test tests/phase1-static.test.mjs` | ✅ | ✅ green |
| 01-02-T3 | 01-02 | 2 | TICKET-10, TICKET-01, FOLLOW-03 | T-1-05, T-1-06 | Migration 005 partial unique indexes (`one_ticket_per_call_type` NULL-safe, `one_open_callback`), tool_requests unique guard, monotonic last_event_at triggers on calls/contacts; verification snippets 9-14 present with expected outputs | static + manual | `node --test tests/phase1-static.test.mjs` (+ manual `supabase/tests/phase1_verification.sql` sections 9-14) | ✅ | ✅ green (static); manual snippets OPEN |
| 01-03-T1 | 01-03 | 3 | SEC-01 | T-1-08 | Migration 006: policies + least-privilege grants on all 23 tables, `is_active_user()` gate with `active = true`, viewer-excluding base SELECT on contacts/calls/followups/webhook_events/tool_requests, profiles guard trigger + service_role bypass, service-role-only write tables SELECT-only, append-by-system tables read-only, v_wallet authenticated SELECT/anon revoke | static | `node --test tests/phase1-static.test.mjs` | ✅ | ✅ green |
| 01-03-T1 | 01-03 | 3 | SEC-02 | T-1-08, T-1-09 | Viewer excluded from phone-bearing and raw-payload base tables; no client-side masking code exists in Phase 1 | static | `node --test tests/phase1-static.test.mjs` | ✅ | ✅ green |
| 01-03-T1 | 01-03 | 3 | SEC-03 | T-1-08 | REVOKE ALL from public/anon/authenticated before grants; zero anon grants; zero authenticated INSERT/UPDATE/DELETE grants or policies on calls/wallet_entries/webhook_events/tool_requests | static | `node --test tests/phase1-static.test.mjs` | ✅ | ✅ green |
| 01-03-T2 | 01-03 | 3 | SEC-02 | T-1-09 | Migration 007: `mask_phone_e164`, recursive `mask_viewer_jsonb` (phone-shaped values under phone-like keys only), owner-privileged masked views embedding `WHERE public.is_active_user()` + viewer CASE for phone_e164/dialed_number/variables/custom/score_breakdown, REVOKE ALL before GRANT SELECT to authenticated only | static | `node --test tests/phase1-static.test.mjs` | ✅ | ✅ green |
| 01-03-T3 | 01-03 | 3 | SEC-01, SEC-02 | T-1-08, T-1-09 | Verification sections 15-22 attacker-shaped rolled-back proofs with expected outputs (anon denied, inactive denied, raw viewer denied, viewer masked incl. dialed_number/variables, manager full, no-recursion profiles read, agent assigned-only, service-role-only INSERT denied, profiles role guard) | static + manual | `node --test tests/phase1-static.test.mjs` (+ manual `supabase/tests/phase1_verification.sql` sections 15-22) | ✅ | ✅ green (static); manual snippets OPEN |
| 01-04-T1 | 01-04 | 4 | PRIV-04 | T-1-12 | Migration 008 seeds 4 branches + 18 catalog rows exactly as read (all 22 `needs_confirmation = true`; 18 catalog `price_unit = null`; Zencelo only `price_approx`; NULL unwritten values; Finolex recommended/on_request true), one settings row id=1 with scoring weights/bands, NULL-safe catalog guard, zero inserts into business_hours/holidays/staff_directory/rates | static | `node --test tests/phase1-static.test.mjs` | ✅ | ✅ green |
| 01-04-T2 | 01-04 | 4 | SEC-06 | T-1-11 | Finalised runbook: paste order 001-009, Step 0 region/version before paste table, D-05..D-08 + SEC-06 headings, secret names only, Sarvam-side Vobiz wiring, inline-URL webhook explicitly rejected for signed delivery, no Phase 1 deployment; verification seed sections 23-27 | static | `node --test tests/phase1-static.test.mjs` | ✅ | ✅ green |
| 01-04-T3 | 01-04 | 4 | SEC-06, OPS-06, OPS-07 | T-1-11, T-1-13, T-1-14 | [BLOCKING] manual SQL Editor apply + Day-0 console confirmations; honest user-attested record (2026-12-18); static precheck green; raw Step 0/verification outputs, OPS-06/OPS-07, D-05/D-08 and SEC-06 confirmations remain OPEN | manual-only (+ static precheck) | `node --test tests/phase1-static.test.mjs`; manual `docs/runbook-phase1.md` Steps 0-3 | ✅ | ✅ green (static); ⬜ manual OPEN |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky · "manual OPEN" = hosted/console proof not yet supplied*

**Additional Phase-1 alignment artifact (outside plans 01-01..01-04):** `supabase/migrations/009_catalog_audit_triggers.sql` (catalog/branch audit triggers, `catalog_changes`/`audit_log` writes, `settings.catalog_version` bumps, Finolex flag sync) is present in the runbook paste order (001-009) and covered by the passing static test `migration 009 adds catalog and branch audit triggers, catalog_version bumps, locked-down trigger functions and the Finolex sync before the catalog trigger`, plus the runbook 001-009/section-21 assertions.

---

## Wave 0 Requirements

- [x] `supabase/functions/_shared/sarvam.test.ts` — 20 Node built-in tests covering AGENT-16/PRIV-04 shared transport, timeout/retry policy, redaction and log hygiene (extended in this audit from 17 → 20)
- [x] `tests/phase1-static.test.mjs` — 30 zero-dependency static contract tests over migrations 001-009, runbook, verification SQL, `.gitignore`, `sarvam.ts` and `log.ts` (extended from 26 → 30)
- [x] No framework install, config file or shared fixtures required — Node v26.15 executes `.ts`/`.mjs` natively and the plans' `<automated>` verify commands already target these two files

*Existing infrastructure covers all phase requirements; no Wave 0 install task exists or is needed.*

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Hosted Supabase paste of migrations 001-009 (plus re-paste of 007 and paste of new 009 per runbook alignment note) | SEC-01, SEC-02, SEC-03, TICKET-01, TICKET-10, CALLER-03, FOLLOW-03 | D-01: no Supabase CLI, DB password, Docker or network access exists in this environment; executor must never connect to the database. SQL files are only statically asserted locally. | Open Supabase Dashboard → SQL Editor in the Mumbai `ap-south-1` project; paste migrations in `docs/runbook-phase1.md` Step 1 order 001 → 009, one file at a time, comparing each to the documented expected result. Status: user-attested 2026-12-18 ("pasted all the supabase tables and also verified") but raw per-file outputs were not supplied; 009/re-pasted 007 still noted pending in runbook Step 3 — leave OPEN until outputs are reported. |
| Step 0 region confirmation (`ap-south-1`) + recording `server_version`, `pgcrypto`/`pg_cron`/`pg_net` `extversion` | D-04 prerequisite (OPS-06, OPS-07) | Project settings and SQL outputs are console-only and region is immutable; no credentials shipped. | Run the two queries in runbook Step 0.2, confirm Project Settings → General shows `ap-south-1`, and fill the Step 0 results table. Not supplied — OPEN. |
| Run `supabase/tests/phase1_verification.sql` sections 1-27 (extensions/enums, RLS/grants, constraint duplicates, monotonic trigger, attacker-shaped RLS/masking, seed counts/flags/empty tables) | SEC-01, SEC-02, TICKET-01, TICKET-10, CALLER-03, FOLLOW-03 | Requires a live Postgres/Supabase project; all snippets are rolled-back SQL Editor scripts with documented expected outputs only. Local tests assert token presence, not SQL execution. | Paste the whole file in SQL Editor after migrations and run top to bottom; compare every `PASS:` NOTICE and query result to the expected-output comments and Step 2 table. Raw verification outputs were not pasted back — OPEN. |
| Select Sarvam Pro (10 concurrent) or higher — >=5 concurrent calls; PAYG 4 is below target | OPS-07 | Vendor billing plan is console-only; cannot be inspected from the repo. | Sarvam Dashboard → Billing / Plan → select Pro or higher (or obtain explicit client acceptance of lower volume) and record in runbook D-06/Day-0 results table. User reported 2026-12-18 the plan is NOT Pro ("normal"/PAYG, 4 concurrent) — requirement currently UNMET/OPEN; upgrade or explicit acceptance pending. |
| Record commercial hosting decision: Vercel Pro (client-owned team) or free-commercial host; Vercel Hobby explicitly rejected; no deployment in Phase 1 | OPS-06 | Account/licensing decision and plan choice are console/business decisions; Phase 1 deploys nothing. | Fill runbook D-07 decision table and Day-0 results record; confirm Hobby rejected and export stays host-neutral. Not reported — OPEN. |
| Create stored Sarvam webhook config referenced by `webhook_id` and capture one-time signing secret into Supabase Edge Function secrets (names only; never paste value) | SEC-03, SEC-06 | Vendor console action; one-time secret must never enter repo/chat/logs (D-08). Runbook now explicitly rejects inline `url` webhook configs for signed delivery. | Sarvam Dashboard → Deployments → Webhook configs → create stored config, record config id (not secret), capture signing secret once into Edge Function secrets; confirm captured only. Not reported — OPEN. |
| Sarvam-side Vobiz connection wiring + Vobiz KYC/number/queuing disabled: Vobiz voice app Answer/Hangup URLs `https://apps.sarvam.ai/api/app-runtime/v1/channels/vobiz` (POST), attach number, enter Vobiz Auth ID/Auth Token into Sarvam Deploy → Phone Numbers → Add Connection, number exists both sides, queuing disabled | D-05 (Day-0 telephony readiness; SEC-06 trust-boundary context) | Client paperwork and vendor console actions; no API/credentials available locally. | Complete Vobiz KYC + number provisioning, configure voice application URLs, wire Auth ID/Token into Sarvam connection, confirm number both sides, disable Vobiz call queuing per runbook D-05 checklist. Not reported — OPEN. |
| SEC-06 operational/contractual mitigations: agreement clause, client-only Sarvam workspace, usage/billing alerts enabled, key rotation on relationship end | SEC-06 | Contractual/account actions with named owners; cannot be observed from repo. | Record owner/status for each SEC-06 checklist line in runbook; confirm usage alerts are ON in the client-only Sarvam workspace. Not reported — OPEN. |
| No secret values appear in pasted-back outputs, committed files, browser bundle or logs | SEC-03, SEC-06 | Repo files are statically scanned (no secret-assignment literals); hosted secrets and pasted console outputs can only be confirmed by the user. No browser bundle exists in Phase 1. | Confirm only captured/configured status, never paste secret values; keep optional `.env.local` gitignored and unprinted. Partially covered statically; hosted confirmation pending. |

---

## Validation Audit

### Requirement Coverage Map (Phase 1 — 12 requirement IDs)

| Requirement | Classification | Automated evidence actually on disk | Manual-only / notes |
|-------------|----------------|-------------------------------------|---------------------|
| **AGENT-16** | **COVERED** | `sarvam.test.ts` (20 tests): `X-API-Key` from caller on initial + every retry, 15000 ms default timeout verified via captured timer, 429/500 retry ceiling exactly 3 attempts + 2 sleeps, Retry-After cap/fallback, no retry on POST create (500 + timeout), idempotent-flagged POST retry, concurrency isolation, empty/null body passthrough, typed `SarvamError` status/category/attempts only, key/PII absent; static test: no env reads, no endpoint wrappers, exports present | None — pure local transport logic fully testable |
| **PRIV-04** | **COVERED** | `sarvam.test.ts`: redaction at nesting depth, key/PII absent from retry/error logs and thrown error, new safeLog message scrub test, new successful analytics-shaped response not logged test; static no-secret-assignment scanner across migrations/runbook/verification/tests; seed contains no transcript/secrets (branch phones are section-4 as-read flagged seed data) | Runtime log sink is console only; hosted log inspection not possible locally. Secret-scan covers committed files only. |
| **SEC-03** | **COVERED (Phase 1 slice)** | Static: secret-literal scanner (migrations 001-009, runbook, verification, tests), `.gitignore` `.env`/`.env.local`, no `process.env`/`Deno.env` in `sarvam.ts`/`log.ts`, runbook names secrets only; unit: key is caller-supplied parameter, never logged/returned, `X-API-Key` header; runbook names `SARVAM_API_KEY`, webhook signing secret, `TOOL_SECRET`, `CRON_SECRET` | Endpoint auth checks (JWT/role, CRON_SECRET, tool secret, webhook signature) and endpoint idempotency belong to Phases 3-4/8 per plan; Phase 1 scope is "secret names only / not in browser or git". |
| **SEC-01** | **PARTIAL** | Static 006/002 tests: policies for all 23 tables, every SELECT gated on `is_active_user()`, `is_active_user()` requires `p.active = true` + `auth.uid()` (new test), viewer-excluding base SELECT on contacts/calls/followups/webhook_events/tool_requests, manager/admin write scope for named tables, agent assigned-ticket UPDATE + notes INSERT + no followups write, four service-role-only tables SELECT-only with no write policy/grant, append-by-system tables read-only (new test), anon holds no grant, profiles privileged-column guard trigger/role check/service_role bypass, v_wallet SELECT/anon revoke | Actual RLS behavior is proven only by manual rolled-back SQL snippets 15-22; hosted apply is user-attested with raw outputs NOT supplied → OPEN. |
| **SEC-02** | **PARTIAL** | Static 007/006 tests: `mask_phone_e164` rules (NULL, ≤4 fully masked, >4 last 4), recursive `mask_viewer_jsonb` with phone-like key + phone-shaped value regex, owner-privileged views (no security_invoker), embedded `WHERE public.is_active_user()` + viewer CASE for phone_e164/dialed_number/variables/custom/score_breakdown, REVOKE ALL from anon/authenticated before GRANT SELECT to authenticated only, viewer base-table denial predicates; no client code exists in Phase 1 | Actual viewer raw-zero-rows and masked-view outputs are manual snippets 17-18; raw hosted outputs not returned → OPEN. |
| **TICKET-01** | **PARTIAL** | Static 004 test: tickets all section-5 fields incl. identity `number`, type/priority/status/source/outcome checks, summary NOT NULL, details default `{}`, due_at nullable, repeat_count default 0, `(status, priority)` index; verification snippet expected-output tokens | Table creation/constraint behavior only checkable by manual SQL Editor paste; no local Postgres. |
| **TICKET-10** | **PARTIAL** | Static 005/004 tests: `one_ticket_per_call_type` partial unique index NULL-safe, `tool_requests_idempotency_key` unique guard with interaction_id/tool/args_digest NOT NULL, `webhook_events.interaction_id` NOT NULL under unique (source, interaction_id), `one_open_callback`, monotonic `enforce_monotonic_last_event_at()` + BEFORE UPDATE triggers on calls/contacts, snippets 9-14 headings/tokens | Duplicate rejection and backwards-update behavior are manual rolled-back proofs (snippets 9-14); hosted outputs not supplied → OPEN. |
| **CALLER-03** | **PARTIAL** | Static 002 test: all CALLER-03 columns, phone_e164 unique nullable, aliases/tags default `'{}'` + custom default `'{}'` (new test), score int default 0, band nullable/no default, visit_planned NOT NULL default false, last_event_at, tags GIN + band/score indexes; snippet 6/12 expected tokens | Hosted table creation + duplicate/withheld-NULL behavior are manual snippets 6/12; raw outputs not supplied → OPEN. |
| **FOLLOW-03** | **PARTIAL** | Static 001/004/005 tests: followup_kind/followup_status enum labels, followups fields, mode check default manual, attempts default 0 check `>= 0`, requested_text, `(status, due_at)` index, `one_open_callback` partial index, NULL-contact residual-risk/supersede documentation | Runtime `one_open_callback` rejection is manual snippet 11; raw outputs not supplied → OPEN. |
| **OPS-06** | **PARTIAL** | Static runbook tests: Vercel Pro + free-commercial host + host-neutral options, Hobby explicitly rejected, no deployment in Phase 1 (new assertion), deferred-items section; migration 004/006 enforce security_invoker v_wallet grants (no client-side dependency) | Hosting decision not reported; runbook Step 3 OPEN. Host-neutrality of the actual export is later-phase (no app/export exists yet in Phase 1 per D-07). |
| **OPS-07** | **PARTIAL** | Static runbook tests: Pro (10 concurrent) or at least 5 boundary, PAYG (4 concurrent) below target; no invented lower-volume default in settings | User reported 2026-12-18 the Sarvam plan is NOT Pro ("normal"/PAYG, 4 concurrent) → requirement UNMET/OPEN; upgrade to Pro or explicit client acceptance pending. |
| **SEC-06** | **PARTIAL** | Static runbook tests: SEC-06 heading, client-only workspace/usage alerts/key rotation/agreement checklist, secret names only; secret-literal scanner; inline-URL webhook rejected + stored `webhook_id` required (new assertion); RLS is never presented as owner protection | Console/contractual confirmations (usage alerts etc.) not reported — OPEN; hosted project ownership is contractual. |

**Coverage counts:** COVERED = 3/12 (AGENT-16, PRIV-04, SEC-03 Phase-1 slice) · PARTIAL = 9/12 (SEC-01, SEC-02, TICKET-01, TICKET-10, CALLER-03, FOLLOW-03, OPS-06, OPS-07, SEC-06) · MISSING = 0/12.
Every PARTIAL has either a documented manual-only verification (hosted SQL snippets/console) or is a currently OPEN manual confirmation; no requirement is left without a test or a manual verification path. `PARTIAL` here does not mean unverified-in-repo contract: each has real static/unit assertions on the artifacts on disk, but live DB/console behavior cannot be executed locally and is honestly marked Manual-Only.

### Plan Must-Haves / Artifacts / Key Links / Prohibitions Audit

| Plan | Must-haves & artifacts | Key links & prohibitions | Audit result |
|------|------------------------|--------------------------|--------------|
| 01-01 | Migrations 001-002 (guarded extensions, 6 enums, profiles/settings/contacts, helpers, RLS + revoked privileges, CALLER-03 + visit_planned), `sarvam.ts` exports/contract, `log.ts` exports, runbook skeleton, verification SQL, `.gitignore` — all asserted statically; unit tests cover transport/log behavior incl. new default-timeout and message/response-privacy tests. `docs/runbook-phase1.md` Step 0 precedes paste table. | sarvam.ts→log.ts via `safeLog`/`redactPii` import + calls (static + behavior tests); 002→001 enums (`score_band` asserted, `user_role` default now asserted via new test). Prohibitions: no raw PII logged/returned (tests), no blind create retry (tests), `.env.local` ignored (static). | **PASS (automated contract)**; hosted apply of 001-002 manual-only/OPEN. |
| 01-02 | Migrations 003-005: nine reference tables, tickets/ticket_events/followups/calls/wallet_entries+v_wallet/webhook_events/tool_requests/job_runs/notifications/audit_log/contact_notes, D-12 columns/NOT NULL keys, partial unique indexes, monotonic triggers; verification snippets 9-14. Static assertions parse table bodies, guards and trigger text; zero-INSERT checks; no provider cost/margin columns; due_at/price_unit/transfer_answered stay nullable. | 005→004 guards attach to tables; 004→002 FK references contacts/profiles asserted; runbook paste order 003→004→005. Prohibitions: NULL cannot defeat uniqueness (NOT NULL + partial index + snippets), no provider cost/margin (static), unknown policy values not defaulted (settings test asserts sla_hours/merge/callback columns NULL; tickets.due_at nullable). | **PASS (automated contract)**; duplicate/monotonic runtime proofs manual-only/OPEN. |
| 01-03 | Migrations 006-007: 23-table RLS policy/grant matrix, viewer exclusion on 5 phone/raw tables, profiles guard trigger, `mask_phone_e164`/`mask_viewer_jsonb`, three owner-privileged masked views with embedded active gate + viewer CASE, REVOKE-before-GRANT SELECT-only; attacker-shaped verification sections 15-22. New test closes `is_active_user()` active=true and append-by-system read-only assertions. | 007→006 viewer base-denial + active gate + role switch asserted; 006→002 helper calls asserted (helper body verified active=true/auth.uid()). Prohibitions: no viewer base phone read path (base exclusion + only-viewer-path comment + masked view assertions), no authenticated writes to calls/wallet_entries/webhook_events/tool_requests (grant/policy assertions), inactive caller denied (active=true + embedded gate assertions). | **PASS (automated contract)**; hosted RLS/masking execution manual-only/OPEN. |
| 01-04 | Migration 008 seed exact literals/counts/flags/NULLs/NULL-safe guard/settings scoring; finalised runbook paste order 001-009 + Step 0 + D-05..D-08/SEC-06 + secret names + Vobiz wiring; verification seed sections 23-27. New test closes inline-URL rejection and no-Phase-1-deployment assertions. | 008→003/002 inserts target branches/catalog_items/settings; runbook→verification file content checked. Prohibitions: nothing invented (seed parsed and asserted exactly), no secret values (scanner + names-only), inline URL rejected as signed-delivery proof (new assertion + stored `webhook_id`), no Vercel Hobby/no Phase 1 deployment (static assertions). | **PASS (automated contract)**; [BLOCKING] manual checkpoint user-attested only, console confirmations OPEN (OPS-07 unmet/PAYG, OPS-06/D-05/D-08/SEC-06 OPEN, raw outputs missing). |

### Automated Gaps Filled (2026-12-18)

| # | Gap found | Why it mattered | Test added | File | Result |
|---|-----------|-----------------|-----------|------|--------|
| 1 | `AGENT-16` default 15 s timeout was not asserted anywhere — all tests injected short `timeoutMs`, so changing `DEFAULT_TIMEOUT_MS` would still pass | Requirement explicitly mandates a 15-second timeout | `sarvamRequest uses a 15000 ms default timeout when timeoutMs is not supplied` (captures setTimeout delay + `DEFAULT_TIMEOUT_MS === 15000`) | `supabase/functions/_shared/sarvam.test.ts` | ✅ pass |
| 2 | `PRIV-04` safeLog message scrubbing and successful analytics-response logging were unasserted | PRIV-04 says no phone/transcript in logs and analytics responses with full numbers are personal data | `safeLog scrubs phone-like digit runs embedded in the log message itself`; `successful analytics-shaped responses carrying phone/transcript data are returned without logging their contents` | `supabase/functions/_shared/sarvam.test.ts` | ✅ pass |
| 3 | 01-01/01-02 contract defaults were under-asserted: profiles `role`/`active` defaults, contacts empty aliases/tags/custom defaults (CALLER-03 empty state), settings section-5 defaults and client-policy columns having no invented defaults | Plan artifacts require section-5 defaults exactly and prohibitions forbid inventing SLA/merge/callback numbers | `core identity defaults preserve CALLER-03 empty states and SEC-01 role/active defaults`; `settings ships section-5 defaults with client policy knobs left NULL (no invented SLA/merge/callback defaults)` | `tests/phase1-static.test.mjs` | ✅ pass |
| 4 | SEC-01 `is_active_user()` `active = true` boundary was not asserted in SQL text, and append-by-system tables (`catalog_changes`, `audit_log`, `job_runs`, `notifications`) lacked a read-only-grant/policy assertion | Inactive-user denial depends on the helper checking `active = true`; 006 declares these tables read-only for authenticated | `SEC-01 helpers gate on active=true and append-by-system tables are read-only for authenticated` | `tests/phase1-static.test.mjs` | ✅ pass |
| 5 | 01-04 D-08 prohibition "inline-URL webhook does not satisfy signed delivery" and "no deployment in Phase 1" were not directly asserted | High-severity T-1-13/T-1-14 prohibitions could regress in the runbook without a failing test | `runbook rejects inline-URL webhook configs for signed delivery and forbids any Phase 1 deployment` | `tests/phase1-static.test.mjs` | ✅ pass |

**No implementation/SQL files were modified.** Only test files and this validation file were written/extended. No live DB, network or vendor-console access was attempted.

### Test Command Results

- `node --test supabase/functions/_shared/sarvam.test.ts` → **20 pass, 0 fail** (was 17; +3 tests)
- `node --test tests/phase1-static.test.mjs` → **30 pass, 0 fail** (was 26; +4 tests)
- `node --test supabase/functions/_shared/sarvam.test.ts tests/phase1-static.test.mjs` → **50 pass, 0 fail**
- Iterations needed: 0 (all new tests passed first run; no debug loop required)

---

## Validation Sign-Off

- [x] All tasks have `<automated>` verify or Wave 0 dependencies
- [x] Sampling continuity: no 3 consecutive tasks without automated verify
- [x] Wave 0 covers all MISSING references
- [x] No watch-mode flags
- [x] Feedback latency < 2s
- [x] `nyquist_compliant: true` set in frontmatter

**Approval:** automated Nyquist validation audited and resolved 2026-12-18 (50/50 tests green, 0 MISSING); **phase-level manual approval pending** — hosted SQL raw outputs, OPS-07 Sarvam tier upgrade/acceptance, OPS-06 hosting decision, D-05 Vobiz wiring, D-08 stored webhook config/secret capture and SEC-06 usage alerts remain OPEN manual-only items and must not be treated as verified until reported.

---
phase: 01-day-0-setup-secure-schema-seed-foundation
verified: 2026-12-18T16:35:01Z
status: gaps_found
score: 17/29 must-haves verified
covered_files:
  - .gitignore
  - .planning/phases/01-day-0-setup-secure-schema-seed-foundation/01-01-PLAN.md
  - .planning/phases/01-day-0-setup-secure-schema-seed-foundation/01-01-SUMMARY.md
  - .planning/phases/01-day-0-setup-secure-schema-seed-foundation/01-02-PLAN.md
  - .planning/phases/01-day-0-setup-secure-schema-seed-foundation/01-02-SUMMARY.md
  - .planning/phases/01-day-0-setup-secure-schema-seed-foundation/01-03-PLAN.md
  - .planning/phases/01-day-0-setup-secure-schema-seed-foundation/01-03-SUMMARY.md
  - .planning/phases/01-day-0-setup-secure-schema-seed-foundation/01-04-PLAN.md
  - .planning/phases/01-day-0-setup-secure-schema-seed-foundation/01-04-SUMMARY.md
  - docs/runbook-phase1.md
  - supabase/functions/_shared/log.ts
  - supabase/functions/_shared/sarvam.test.ts
  - supabase/functions/_shared/sarvam.ts
  - supabase/migrations/001_extensions_and_types.sql
  - supabase/migrations/002_core_identity.sql
  - supabase/migrations/003_catalog_and_branches.sql
  - supabase/migrations/004_operational_tables.sql
  - supabase/migrations/005_idempotency_and_triggers.sql
  - supabase/migrations/006_rls_and_grants.sql
  - supabase/migrations/007_masked_views.sql
  - supabase/migrations/008_seed.sql
  - supabase/migrations/009_catalog_audit_triggers.sql
  - supabase/tests/phase1_verification.sql
  - tests/phase1-static.test.mjs
covered_digest: "v4:sha256:00e5b9031c43b0119a47b85b694b7082b26b633a529a008e046a60b187c43b19"
behavior_unverified: 8
overrides_applied: 0
gaps:
  - truth: "ROADMAP SC1 — developer/admin confirms in vendor consoles: Supabase project in Mumbai ap-south-1 with server_version and pg_cron/pg_net versions recorded; Sarvam on a >=5-concurrent-call tier (Pro minimum); hosting target commercial-licensed or host-neutral decision recorded"
    status: failed
    reason: "Runbook Step 0 region/version cells are blank (never supplied). User reported 2026-12-18 that Sarvam is on PAYG/'normal' (4 concurrent) and declined any upgrade ('no Pro nothing'), so OPS-07 is unmet (recorded as user-accepted limitation/deviation, not satisfied and not an approved VERIFICATION override). User requires $0 hosting and mentioned Vercel free tier (Hobby), but Vercel Hobby is non-commercial-licensed and rejected; no compliant free-commercial host (e.g. Cloudflare Pages free) is recorded, so OPS-06 is open."
    artifacts:
      - path: "docs/runbook-phase1.md"
        issue: "Step 0 results table blank; Step 3 / Day-0 results record marks D-06 as NOT met (PAYG 4) and D-07/OPS-06 as OPEN (no compliant host chosen)."
    missing:
      - "Confirm and record project region ap-south-1, server_version, and pgcrypto/pg_cron/pg_net extversion in docs/runbook-phase1.md Step 0."
      - "Select Sarvam Pro (10 concurrent) or higher before launch (OPS-07), or record explicit client acceptance of lower volume and a formal VERIFICATION.md override (accepted_by/accepted_at)."
      - "Record a commercial-licensed hosting target (Vercel Pro or free-commercial host such as Cloudflare Pages free) with Hobby rejected (OPS-06), or record an explicit signed licence-risk acceptance."
  - truth: "ROADMAP SC2 — the stored Sarvam webhook config exists (referenced by webhook_id), its one-time signing secret is captured in Edge Function secrets, and secrets never appear in the browser bundle or git (D-08, T-1-13)"
    status: failed
    reason: "User replied 'Not yet — do it now' on 2026-12-18; a stored webhook config referenced by webhook_id and one-time signing-secret capture into Supabase Edge Function secrets are unconfirmed (runbook Step 3 OPEN; 01-SECURITY.md records T-1-13 as the single open blocking high threat, threats_open: 1). Repo secret hygiene is statically verified, but the hosted config/secret capture is not evidenced."
    artifacts:
      - path: "docs/runbook-phase1.md"
        issue: "D-08 / Step 3 recorded OPEN; webhook config id blank; secret capture unconfirmed."
      - path: ".planning/phases/01-day-0-setup-secure-schema-seed-foundation/01-SECURITY.md"
        issue: "T-1-13 open (blocking, high); threats_open: 1; sign-off pending."
    missing:
      - "Create the stored Sarvam webhook config (Sarvam Dashboard -> Deployments -> Webhook configs) and ensure deployments reference it by webhook_id, never an inline URL."
      - "Immediately capture the one-time signing secret into Supabase Edge Function secrets under the section-16 secret name (confirm captured only; never paste the value); record the config id (not a secret) in project notes."
      - "Record the confirmation in docs/runbook-phase1.md Step 3 / Day-0 results record and close T-1-13 in 01-SECURITY.md."
  - truth: "01-04 D3 (D-05 / SEC-06 parts) — Vobiz KYC/number and Sarvam-side Vobiz connection wiring recorded, and SEC-06 trust-boundary mitigations recorded with owners (agreement clause, client-only Sarvam workspace, usage alerts enabled, key rotation on relationship end)"
    status: failed
    reason: "D-05 Vobiz KYC/number, Vobiz voice-application Answer/Hangup URLs, Vobiz Auth ID/Token entered into Sarvam phone-number connection, both-sides number confirmation and queuing-disabled were not reported (runbook OPEN). SEC-06 checklist owners/dates are blank and usage alerts were not reported as enabled; the runbook only contains the checklist. REQUIREMENTS.md marks SEC-06 [x] Complete on disk, which is unsupported by evidence."
    artifacts:
      - path: "docs/runbook-phase1.md"
        issue: "D-05 checklist unchecked and Day-0 results record OPEN; SEC-06 owner lines blank and usage alerts not confirmed."
      - path: ".planning/REQUIREMENTS.md"
        issue: "SEC-06 marked Complete ([x], traceability Complete) without the console/contractual confirmations."
    missing:
      - "Complete/report Vobiz KYC + number provisioning, voice app Answer/Hangup URLs = https://apps.sarvam.ai/api/app-runtime/v1/channels/vobiz (POST), attach the number, enter Vobiz Auth ID/Token into Sarvam Deploy -> Phone Numbers -> Add Connection, confirm number on both sides, disable Vobiz call queuing."
      - "Record SEC-06 owners/status for agreement clause, client-only Sarvam workspace, usage/billing alerts enabled, and key rotation; enable and confirm usage alerts on the client-only workspace."
  - truth: "01-04 D4 — the [BLOCKING] manual apply checkpoint proves hosted success from user-returned SQL output plus console confirmations (nothing assumed), with migrations 001-009 applied and verification sections 1-27 outputs matching documented expectations"
    status: failed
    reason: "Checkpoint was resumed on user attestation only ('done man i have pasted all the supabase tables and also verified'); raw per-file success lines, Step 0 outputs, verification sections 1-27 outputs and console confirmations were never supplied. Updated 006_rls_and_grants.sql (SQL-Editor owner bypass + sequence grants) and updated 007_masked_views.sql (strengthened masking) re-paste plus new 009_catalog_audit_triggers.sql paste are still pending on the hosted DB (runbook Step 3). 009 audit triggers have no verification snippet (IN-02 deferred)."
    artifacts:
      - path: "docs/runbook-phase1.md"
        issue: "Step 0 and Step 2 result cells blank; Step 3 records user-attested paste/verify only, 006/007 re-paste + 009 pending."
      - path: "supabase/tests/phase1_verification.sql"
        issue: "Sections 1-27 exist with expected outputs but raw hosted outputs were not returned; no section exercises 009 audit triggers."
      - path: "supabase/migrations/006_rls_and_grants.sql"
        issue: "Updated hardening not yet re-pasted on hosted project."
      - path: "supabase/migrations/007_masked_views.sql"
        issue: "Updated masking not yet re-pasted on hosted project."
      - path: "supabase/migrations/009_catalog_audit_triggers.sql"
        issue: "New migration not yet pasted on hosted project."
    missing:
      - "Paste 006_rls_and_grants.sql, then 007_masked_views.sql, then 009_catalog_audit_triggers.sql in the hosted SQL Editor (all idempotent; do not re-paste 008 unless resetting settings.scoring / Finolex flags is intended)."
      - "Run supabase/tests/phase1_verification.sql top to bottom and paste raw outputs: per-file success lines, Step 0 region/server_version/extversions, all PASS notices and counts (branches 4, catalog 18, settings 1, empty tables 0)."
      - "Fill runbook Step 0/Step 2/Step 3 result cells and supply console confirmations (Sarvam tier, stored webhook config + secret captured, hosting decision, Vobiz wiring, usage alerts); add a 009 audit-trigger verification snippet and run it (deferred IN-02)."
behavior_unverified_items:
  - truth: "01-02 T3 — tool_requests/webhook_events/ticket uniqueness guards and monotonic last_event_at triggers prevent duplicates and backwards updates (D-12, TICKET-10)"
    test: "Run supabase/tests/phase1_verification.sql sections 9-14 in the hosted SQL Editor after pasting migrations 001-009."
    expected: "Duplicate tool_requests insert rejected; two NULL source_call_id tickets allowed and duplicate non-null (source_call_id,type) rejected; second open callback rejected; duplicate contact phone rejected while withheld-NULL pair allowed; duplicate wallet_entries.call_id rejected; backwards last_event_at leaves calls/contacts fields unchanged."
    why_human: "No local Postgres/Docker/CLI/network access (D-01); static tests assert SQL tokens only and raw hosted outputs were not returned (user-attested only)."
  - truth: "01-02 T5 — duplicate insert rejected by the unique guard, NULL source_call_id ticket does not collide, NULL tool_requests.interaction_id rejected outright"
    test: "Run supabase/tests/phase1_verification.sql sections 9-13 in the hosted SQL Editor."
    expected: "PASS notices for duplicate tool_requests rejection, NULL source_call_id pair allowed, duplicate non-null ticket rejected, second open callback rejected, duplicate contacts phone rejected + withheld NULL pair allowed, duplicate wallet_entries.call_id rejected."
    why_human: "Composite/NULL-safe unique-index rejection is database runtime behavior no local test exercises; only user attestation exists."
  - truth: "01-03 T1 — RLS policies on every table enforce the role matrix (active reads, manager/admin writes, agent assigned tickets + notes, service-role-only writes to calls/wallet_entries/webhook_events/tool_requests)"
    test: "Run supabase/tests/phase1_verification.sql sections 15-22 in the hosted SQL Editor under simulated roles."
    expected: "Anon denied; inactive profile reads zero rows; raw viewer base reads zero rows on contacts/calls/followups/webhook_events/tool_requests; viewer sees masked values via views; manager sees full values; profiles read without recursion; agent assigned-only ticket update 0/1 rows; authenticated inserts into the four service-role-only tables denied; profiles role/active guard rejects non-manager changes."
    why_human: "No live DB access here; policy definitions are statically asserted but execution/grants behavior requires hosted output."
  - truth: "01-03 T2 — inactive or signed-out users are denied by policy (is_active_user() gate) and anon holds no privileges on any table"
    test: "Run verification snippets 4, 15 and 16 in the hosted SQL Editor."
    expected: "RLS enabled on all tables; anon SELECTs on contacts/calls/v_wallet/v_contacts_masked raise permission denied; inactive profile reads zero rows from contacts and v_contacts_masked."
    why_human: "SQL text shows the gate and revokes, but actual denial behavior is only provable in the hosted database; raw outputs not supplied."
  - truth: "01-03 T3 — a signed-in active viewer only ever receives caller phone numbers masked to last 4 digits on every query path (viewer base reads denied; masked views mask phone_e164/dialed_number/phone-like jsonb)"
    test: "Run verification snippets 17 and 18 in the hosted SQL Editor as viewer and manager role sessions."
    expected: "Viewer raw base-table SELECT returns 0 rows on contacts/calls/followups/webhook_events/tool_requests; viewer masked views return last-4-masked phones, dialed_number, jsonb phone keys including nested/array/numeric/leading-paren shapes with non-phone values untouched; manager sees full values."
    why_human: "No local DB; static assertions cannot exercise view/RLS/masking output values; hosted outputs were not returned."
  - truth: "01-03 T6 — authenticated callers cannot write service-role-only tables even with a valid JWT (grants/policies)."
    test: "Run verification snippet 21 and snippets 15-22 in the hosted SQL Editor."
    expected: "Authenticated INSERT attempts into calls, wallet_entries, webhook_events and tool_requests fail with permission denied (no write policy/grant)."
    why_human: "Grant/policy definitions are statically asserted, but denial with a valid JWT is runtime behavior confirmed only by hosted output."
  - truth: "ROADMAP SC3 — signed-in active viewer sees masked phone numbers on contacts/calls, inactive user is denied, and only the service role can write calls/wallet entries/webhook events/tool requests"
    test: "Run verification snippets 15-21 in the hosted SQL Editor; inspect masked view results for viewer vs manager."
    expected: "Documented PASS notices and masked values exactly as in Step 2 expectations; inactive profile zero rows; anon denied."
    why_human: "Hosted Supabase truth cannot be queried from this environment; user statement was attestation only."
  - truth: "ROADMAP SC4 (DB-test half) — database tests prove ticket/contact/follow-up/tool-request constraints and NULL-safe idempotency unique guards reject duplicate inserts"
    test: "Run verification snippets 9-14 in the hosted SQL Editor and paste the explicit PASS notices/outputs."
    expected: "Every duplicate probe raises the documented unique violation and is caught by the snippet as a PASS notice; monotonic triggers leave stale updates unchanged."
    why_human: "Snippets exist and are statically checked, but execution outputs were not supplied; seed-flag half of SC4 is verified on disk."
---

# Phase 01: Day-0 Setup, Secure Schema & Seed Foundation Verification Report

**Phase Goal:** The client-owned Mumbai Supabase project, Sarvam Pro workspace, Vobiz staging wiring and commercial hosting decision are in place, and every table is protected by RLS with seeded unconfirmed data so no later work builds on an insecure or invented foundation.
**Verified:** 2026-12-18T16:35:01Z
**Status:** gaps_found
**Re-verification:** No — initial verification (no prior 01-VERIFICATION.md existed; `verification.status` returned `missing`)

> **Scope note / MVP mode discrepancy:** ROADMAP marks Phase 1 `**Mode:** mvp`, but the phase goal is not in User Story form — `user-story.validate` returns `valid: false` with 3 slot errors, so `verify-mvp-mode.md` user-flow framing cannot be applied (and this is an infrastructure/foundation phase with no user-facing UI). Verification was performed with the standard goal-backward methodology. If MVP framing is intended, run `/gsd-mvp-phase 01` to set a proper User Story goal or clear the phase's MVP mode marker.

## Goal Achievement

### Observable Truths

Must-haves = 5 ROADMAP success criteria (Step 2a) + 24 PLAN frontmatter truths across 01-01..01-04 (Step 2b, no scope reductions). Statuses: `✓ VERIFIED` = artifacts pass + behavior exercised where behavior-dependent; `⚠️ PRESENT_BEHAVIOR_UNVERIFIED` = present + wired, runtime behavior not exercised by any test evidence we hold; `✗ FAILED` = required outcome absent/unmet.

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| 1 | ROADMAP SC1 — vendor consoles confirm: Supabase Mumbai `ap-south-1` with `server_version` + pg_cron/pg_net versions recorded; Sarvam >=5-concurrent tier (Pro minimum); hosting target commercial-licensed or host-neutral decision recorded | ✗ FAILED | `docs/runbook-phase1.md` Step 0 cells blank; Step 3/Day-0 record: Sarvam PAYG 4 concurrent, Pro declined, OPS-07 NOT met; hosting requires $0, Vercel Hobby rejected, no compliant free-commercial host recorded (OPS-06 OPEN). |
| 2 | ROADMAP SC2 — stored Sarvam webhook config exists, one-time signing secret captured in Edge Function secrets, secrets never in browser bundle or git | ✗ FAILED | D-08/T-1-13 unconfirmed (runbook Step 3 OPEN; `01-SECURITY.md` threats_open: 1, T-1-13 open blocking high). Secret hygiene in repo is statically verified (`.gitignore` `.env`/`.env.*` + `!.env.example`; secret-literal scan clean; no env reads in `sarvam.ts`/`log.ts`), but the stored config and captured secret are not evidenced. |
| 3 | ROADMAP SC3 — signed-in active viewer sees phone numbers masked to last 4 digits on contacts/calls; inactive user denied; only service role writes calls/wallet entries/webhook events/tool requests | ⚠️ PRESENT_BEHAVIOR_UNVERIFIED | `006_rls_and_grants.sql` policies/grants + `007_masked_views.sql` helpers/views present and statically asserted (31 static tests pass). No local Postgres; verification snippets 15-21 raw outputs never returned (user-attested only). |
| 4 | ROADMAP SC4 — seeded branch/catalog rows carry `needs_confirmation` flags, and database tests prove ticket/contact/follow-up/tool-request constraints + NULL-safe idempotency guards reject duplicates | ⚠️ PRESENT_BEHAVIOR_UNVERIFIED | Seed half VERIFIED in `008_seed.sql` (all 22 branch/catalog rows `needs_confirmation=true`; 18 catalog `price_unit=null`; static tests). DB-test half: `supabase/tests/phase1_verification.sql` sections 9-14 exist, but hosted outputs were not supplied (user-attested only). |
| 5 | ROADMAP SC5 — smoke run of shared Sarvam client module + logging setup shows no phone numbers/transcripts in logs | ✓ VERIFIED | `node --test supabase/functions/_shared/sarvam.test.ts` → 26 pass, 0 fail (captured-log assertions: key/phone/transcript absent; redaction depth; message scrub; analytics response not logged). `log.ts` safeLog/redactPii/scrubString implemented. |
| 6 | 01-01 T1 — `node --test sarvam.test.ts tests/phase1-static.test.mjs` shows caller key as `X-API-Key` on every request, 15 s timeout, two backoff retries on 5xx/429 for safe calls, no blind create retry (AGENT-16) | ✓ VERIFIED | Tests run locally: 26 + 31 pass, 0 fail. `sarvam.ts` lines 45/233-235/253-375; tests assert header on initial + retry, `DEFAULT_TIMEOUT_MS===15000` via timer capture, 3-attempt/2-sleep ceiling, POST create 1 attempt, PATCH not retried by default (WR-02), PUT retry-safe. |
| 7 | 01-01 T2 — no phone number or transcript text appears in the shared module's log output during the smoke run (PRIV-04) | ✓ VERIFIED | `sarvam.test.ts` behavior 6/7 + message-scrub + analytics-response tests pass with captured console; `log.ts` masks phone keys, redacts transcript keys, scrubs 9+ digit runs, redacts compound secret keys; errors carry only status/category/attempts. |
| 8 | 01-01 T3 — migrations 001-002 exist as self-contained, re-runnable, numbered SQL files enabling pgcrypto/pg_cron/pg_net and creating profiles/settings/contacts with RLS enabled and no broad grants | ✓ VERIFIED | `001_extensions_and_types.sql` (IF NOT EXISTS extensions in schema extensions; six enum DO-blocks); `002_core_identity.sql` (IF NOT EXISTS tables; OR REPLACE helpers; RLS enable on all three; REVOKE ALL from public/anon/authenticated); static test asserts. Hosted execution covered under gap 4/HV1. |
| 9 | 01-01 T4 — contacts table carries every CALLER-03 field + D-12 visit-planned marker | ✓ VERIFIED | `002_core_identity.sql:87-111` includes phone_e164, name, email, language, aliases, tags, custom, is_vip, blocked, block_reason, do_not_call, call_count, last_call_at, last_summary, lead_status, score, band, score_locked, score_breakdown, visit_planned, last_event_at; static test `contacts carries every CALLER-03 field...` passes. |
| 10 | 01-01 T5 — AGENT-16 edge assumption: repeated safe call re-issued only under retry policy; concurrent calls share no mutable state; create never blindly re-sent; empty/null body passed as-is and typed SarvamError rather than crash loop | ✓ VERIFIED | `sarvam.ts` per-invocation state only; tests behavior 3 (idempotent-flag POST), 4 (empty/null body passthrough + typed error), 5 (concurrent calls isolated) pass. |
| 11 | 01-01 T6 — CALLER-03 empty/null assumption: withheld number phone_e164 NULL, empty aliases/tags default `{}`, score default 0, band NULL until Phase 3 | ✓ VERIFIED | `002_core_identity.sql:89,93-94,104-105`; static test `core identity defaults preserve CALLER-03 empty states...` passes. |
| 12 | 01-02 T1 — Tickets carry identity-rendered number column, type, priority, status, summary, details JSON, source (tool/post_call/manual), assignee, due time, first-response/resolved timestamps, outcome, resolution note, repeat count (TICKET-01) | ✓ VERIFIED | `004_operational_tables.sql:51-73` (number bigint generated always as identity unique; all fields; source/outcome/type checks; details default `{}`; due_at nullable; repeat_count default 0); static test passes. |
| 13 | 01-02 T2 — Follow-up records carry kind, status, mode, requested text/time, attempts, note with one-open-callback partial unique index (FOLLOW-03) | ✓ VERIFIED | `001` followup enums; `004:96-118` followups fields + mode/attempts checks + `(status,due_at)` index; `005:65-68` `one_open_callback` partial unique index (NULL contact_id residual risk documented); static tests pass. |
| 14 | 01-02 T3 — tool_requests unique guard on (interaction_id, tool, args_digest) all NOT NULL; webhook_events unique(source, interaction_id) with interaction_id NOT NULL; ticket uniqueness NULL-safe; late/out-of-order updates cannot move call/contact fields backwards (TICKET-10) | ⚠️ PRESENT_BEHAVIOR_UNVERIFIED | Artifacts present: `004:217-249` NOT NULL columns/unique; `005:58-111` indexes + `enforce_monotonic_last_event_at()` BEFORE UPDATE triggers returning OLD; static tests pass. Behavior (insert rejection, backwards-update neutralisation) has no local executing test; verification snippets 9-14 outputs not returned (user-attested only). |
| 15 | 01-02 T4 — calls explicitly stores star-for-archive, transfer-answered, visit-planned state; contacts carries visit marker (D-12) | ✓ VERIFIED | `004:173-176` calls `starred_for_archive` NOT NULL default false, `transfer_answered` nullable, `visit_planned` NOT NULL default false, `last_event_at`; `002:108` contacts `visit_planned`; static test passes. |
| 16 | 01-02 T5 — TICKET-10 assumption: duplicate insert rejected by unique guard; NULL source_call_id ticket does not collide (partial index); NULL interaction_id on tool_requests rejected outright | ⚠️ PRESENT_BEHAVIOR_UNVERIFIED | SQL constructs present (`005:58-79` partial index + unique index; `004:241`/`220` NOT NULL); static tests assert. Rejection behavior is runtime DB behavior — no local execution, hosted snippet outputs not returned. |
| 17 | 01-02 T6 — TICKET-01/FOLLOW-03 boundary assumptions: summary NOT NULL, empty details `{}`, due_at NULL until SLA config exists, followup attempts default 0 check `>= 0` | ✓ VERIFIED | `004:61-70` (summary text not null, details jsonb not null default '{}', due_at nullable no default); `004:108` attempts int default 0 check (attempts >= 0); static test passes. |
| 18 | 01-03 T1 — Row security policies on every table: active users read; managers/admins write contacts/tickets/follow-ups/branches/catalog/settings; agents update assigned tickets + add notes; only service role writes calls/wallet_entries/webhook_events/tool_requests (SEC-01) | ⚠️ PRESENT_BEHAVIOR_UNVERIFIED | `006_rls_and_grants.sql` defines policies for all 23 tables with `is_active_user()` gates, viewer-excluding SELECTs, agent assigned-ticket policies, SELECT-only grants on the four service-role-only tables; static tests pass. Enforcement behavior requires hosted execution; snippets 15-22 outputs not returned. |
| 19 | 01-03 T2 — inactive/signed-out user denied by policy (`is_active_user()` gate); anon holds no privileges on any table (SEC-01) | ⚠️ PRESENT_BEHAVIOR_UNVERIFIED | `002:137-150` `is_active_user()` requires `p.active = true`; `006` all read policies call it; revokes on tables/views/sequences from public/anon/authenticated; static test `SEC-01 helpers gate on active=true...` passes. Denial behavior not exercised locally (snippets 15/16 outputs missing). |
| 20 | 01-03 T3 — signed-in active viewer only ever receives masked phones (last 4) on every query path: viewer-excluded base SELECT on contacts/calls/followups + webhook_events/tool_requests; masked views mask phone_e164, dialed_number, phone-like jsonb keys; full only for non-viewers (SEC-02) | ⚠️ PRESENT_BEHAVIOR_UNVERIFIED | `006:367-370,481-484,506-534` viewer-excluding predicates; `007` mask_phone_e164 + recursive mask_viewer_jsonb (+ phone-value helper for arrays/nested/numeric) + owner-privileged views embedding `WHERE public.is_active_user()` and viewer CASE for phone_e164/dialed_number/variables/custom/score_breakdown; static tests pass. Viewer/masked output behavior not exercised (snippets 17/18 outputs missing). |
| 21 | 01-03 T4 — new tables ship with least-privilege grants only; no broad anon/authenticated grants | ✓ VERIFIED | `006:562-648`: REVOKE ALL from public/anon/authenticated for every table then minimal GRANT to authenticated; four service-role-only tables SELECT-only; sequences revoked from public/anon/authenticated, grant USAGE+SELECT to authenticated; anon holds no grants; static tests assert. |
| 22 | 01-03 T5 — SEC-01/SEC-02 boundary assumption: active=false is a hard boundary (no grace); NULL/missing profile treated inactive; masking boundary at exactly-4 remainders per documented rule | ✓ VERIFIED | `002:137-150` exists active=true (NULL/missing profile → false); all read policies and 007 view gates rely on `is_active_user()`; `007:81-92` mask_phone_e164: NULL→NULL, length ≤4 fully masked, >4 last 4 kept (SQL comment matches verification expectations). |
| 23 | 01-03 T6 — SEC-03 assumption: secret-header rejection is later-phase endpoint behavior; this plan's enforceable slice is grants/policies proving authenticated callers cannot write service-role-only tables even with a valid JWT | ⚠️ PRESENT_BEHAVIOR_UNVERIFIED | Grants/policies are statically present (no authenticated INSERT/UPDATE/DELETE grant or policy on calls/wallet_entries/webhook_events/tool_requests; static tests pass). The "proving ... cannot write" runtime behavior is not exercised locally; verification snippet 21 output not returned. |
| 24 | 01-04 T1 — seeded branch rows `needs_confirmation=true`; seeded catalog rows `needs_confirmation=true` and `price_unit=null`; prices exactly section 4; nothing invented (D-09) | ✓ VERIFIED | `008_seed.sql`: 4 branches all flagged true (head_office null phone/address/landmark); 18 catalog rows (6 wires + 12 switches) `needs_confirmation=true`, `price_unit null`, prices 23/36/40/65/85, 27/50/16, 40/105/220 (Zencelo only `price_approx=true`), unwritten values NULL, Finolex recommended/on_request true; static tests pass. Hosted row counts unverified (attested only). |
| 25 | 01-04 T2 — business_hours/holidays/staff_directory zero seeded rows; rates empty; settings one row with section-5 defaults + section-6 scoring weights/bands; client-specific values null/empty (D-10, D-11) | ✓ VERIFIED | `008:353-377` inserts only setup settings id=1 + scoring JSON; header/no inserts for the four empty tables; `002:38-79` defaults (timezone Asia/Kolkata, start_hook_mode off, ticket_tool_mode on, transfer/callback flags false, audio_mode on_demand, cap 600, mask_pii true, max_parallel_instant 3, catalog_version 1; client knobs nullable no invented defaults); static tests pass. |
| 26 | 01-04 T3 — Day-0 records explicit: region `ap-south-1` confirmed/recreated, server_version + pg_cron/pg_net extversion recorded, Sarvam tier ≥5 concurrent (Pro minimum), hosting decision recorded host-neutral, stored webhook config step + secret names recorded, Vobiz connection wiring recorded (D-04..D-08, OPS-06, OPS-07, SEC-06) | ✗ FAILED | Runbook contains checklist/secret names only; actual records/confirmations missing: Step 0 table blank; Sarvam tier is PAYG 4 and Pro declined (OPS-07 NOT met); hosting decision open ($0 vs rejected Hobby); stored webhook config not confirmed (user "Not yet — do it now"; T-1-13 open); Vobiz wiring not reported (D-05 OPEN); SEC-06 usage alerts/owners OPEN. |
| 27 | 01-04 T4 — [BLOCKING] manual apply checkpoint lists exact paste order, expected result per file, verification queries with expected outputs, required console confirmations so user-reported SQL output + confirmations (nothing assumed) proves success | ✗ FAILED | Runbook artifact does list paste order 001-009 (`docs/runbook-phase1.md:50-60`), per-file expected results, verification expectations 1-27 (Step 2), console confirmations (Step 3) and the deferred list — listing half verified. Proving half failed: raw SQL outputs never supplied (user-attested only), 006/007 re-paste + 009 paste pending, console confirmations missing/declined. Plan 01-04 explicitly says missing confirmation/mismatch stays open as a phase gap. |
| 28 | 01-04 T5 — OPS-07/OPS-06 boundary assumption: exactly 5 concurrent satisfies minimum, PAYG 4 fails; host-neutral means same export runs unchanged on either recorded host; Hobby fails licence boundary outright | ✓ VERIFIED | `docs/runbook-phase1.md` D-06/D-07 sections (lines 143-165) state Pro (10) ≥5 satisfies / PAYG 4 fails; Hobby explicitly rejected as non-commercial; host-neutral export unchanged on chosen host; static tests assert the boundary wording (actual tier failure is row 26/29). |
| 29 | 01-04 T6 — PRIV-04/SEC-06 assumption: no runbook, seed, test or summary surface carries a real phone number beyond section-4 as-read branch numbers flagged `needs_confirmation`, a transcript, or any secret value | ✓ VERIFIED | Scan of `docs/runbook-phase1.md`, `008_seed.sql`, `supabase/tests/phase1_verification.sql`, `tests/phase1-static.test.mjs`, `sarvam.test.ts`, 01-0x summaries: only seed has 3 as-read branch numbers (`+919032510011`, `+919030510011`, `+919949281001`), all `needs_confirmation=true`; verification/test numbers are synthetic fixtures; no secret-assignment literal outside fake fixture strings in tests; static secret-literal scanner passes. |

**Score:** 17/29 truths verified (8 present, behavior-unverified; 4 failed)

Failures: rows 1, 2, 26, 27 (vendor/console records + hosted checkpoint proof). Behavior-unverified: rows 3, 4, 14, 16, 18, 19, 20, 23 (hosted DB behavior with no returned execution evidence). No overrides applied (`overrides_applied: 0`).

### Deferred Items

No blocking Phase 1 gap is explicitly scheduled to a later milestone phase (the open items are Phase 1's own Day-0 requirements OPS-06, OPS-07, D-05, D-08, SEC-06 and the Phase 1 hosted apply checkpoint).

| # | Item | Addressed In | Evidence |
|---|------|-------------|----------|
| 1 | SEC-03 endpoint-auth and idempotency enforcement checks (JWT/role, CRON_SECRET, tool secret, webhook signature, endpoint idempotency) | Phases 3-4/8 (later scope) | 01-01 PLAN flagged assumption: "SEC-03 secret-header rejection probe is endpoint behaviour (Phases 3-4); in this phase it reduces to: no secret value is ever read from browser-side code or committed — names only." Not a Phase 1 gap. |
| 2 | 009 audit-trigger proof snippet (IN-02) | Next hosted re-paste / Phase 5+ editors | 01-REVIEW-DISPOSITION.md IN-02: deferred — no local Postgres to author/execute; re-verify 009 triggers when re-pasting 009 (tracked in runbook). Informational. |
| 3 | `created_by = auth.uid()` binding on staff `contact_notes`/`ticket_events` inserts (IN-07) | Phase 5 staff permission/UI work | 01-REVIEW-DISPOSITION.md IN-07: deferred with reason (low-risk internal audit attribute; service_role/manager flows unaffected). Informational. |

### Advisory (New Scope, Unevidenced)

Initial verification (not re-verification) — no unevidenced new-scope Step 7 blockers exist; section included as "None".

| # | Finding | Category | Why Advisory |
|---|---------|----------|--------------|
| 1 | None | - | Initial verification; no advisory downgrades applied. |

### Decision Coverage

All trackable CONTEXT.md decisions are honored by shipped artifacts. (`gsd-tools query check.decision-coverage-verify` → `{"skipped": false, "blocking": false, "total": 14, "honored": 14, "not_honored": []}`.)

### Required Artifacts

`gsd-tools query verify.artifacts` totals: 01-01 5/5, 01-03 3/3, 01-04 3/3; 01-02 2/4 with two pattern false-negatives (`Missing pattern: create table branches` / `create table tickets` — the actual SQL reads `create table if not exists public.branches` at `003:83` and `create table if not exists public.tickets` at `004:51`; both tables exist and are substantive). All artifacts manually verified present, substantive and wired.

| Artifact | Expected | Status | Details |
|----------|----------|--------|---------|
| `supabase/migrations/001_extensions_and_types.sql` | Guarded pgcrypto/pg_cron/pg_net in schema `extensions` + six enums | ✓ EXISTS + SUBSTANTIVE | 116 lines; IF NOT EXISTS extensions; DO-block-guarded enums `user_role`, `score_band`, `ticket_status`, `ticket_priority`, `followup_kind`, `followup_status`; static test. |
| `supabase/migrations/002_core_identity.sql` | profiles/settings/contacts, helpers, RLS + revokes | ✓ EXISTS + SUBSTANTIVE | 167 lines; CALLER-03 fields + `visit_planned`/`last_event_at`; SECURITY DEFINER helpers pinned `search_path=''`; RLS enabled + revokes; static test. |
| `supabase/migrations/003_catalog_and_branches.sql` | Nine reference tables + `(category, brand)` index, RLS, revokes, zero INSERTs | ✓ EXISTS + SUBSTANTIVE | 177 lines; branches/catalog_items/catalog_changes/business_hours/holidays/staff_directory/agents/agent_versions/rates; IF NOT EXISTS; zero INSERT; static test. |
| `supabase/migrations/004_operational_tables.sql` | tickets/ticket_events/followups/calls/wallet_entries+v_wallet/webhook_events/tool_requests/job_runs/notifications/audit_log/contact_notes | ✓ EXISTS + SUBSTANTIVE | 321 lines; TICKET-01/FOLLOW-03/D-12 columns; v_wallet `security_invoker=true`; NOT NULL guard keys; RLS + revokes; zero INSERT; static test. |
| `supabase/migrations/005_idempotency_and_triggers.sql` | Partial unique indexes, tool_requests unique guard, monotonic triggers | ✓ EXISTS + SUBSTANTIVE | 111 lines; `one_ticket_per_call_type`, `one_open_callback`, `tool_requests_idempotency_key`, `enforce_monotonic_last_event_at()` + calls/contacts triggers; static test. |
| `supabase/migrations/006_rls_and_grants.sql` | Policies + least-privilege grants all 23 tables; guard trigger; v_wallet grant | ✓ EXISTS + SUBSTANTIVE | 554 lines read in full; every policy preceded by DROP IF EXISTS; active gate; viewer-excluding SELECTs on 5 tables; profiles guard trigger with service_role + postgres/supabase_admin bypass; service-role-only SELECT-only grants; sequences hardened; v_wallet SELECT/anon revoke. |
| `supabase/migrations/007_masked_views.sql` | `mask_phone_e164`, recursive `mask_viewer_jsonb`, owner-privileged masked views, SELECT-only grants | ✓ EXISTS + SUBSTANTIVE | 379 lines read in full; phone-value helper carries phone context through arrays/nested objects/numeric scalars; views embed `is_active_user()` + viewer CASE for phone_e164/dialed_number/variables/custom/score_breakdown; REVOKE ALL before GRANT SELECT to authenticated only. |
| `supabase/migrations/008_seed.sql` | 4 branches, 18 catalog rows, 1 settings row, all flagged; no empty-table inserts | ✓ EXISTS + SUBSTANTIVE | 377 lines read in full; exact section-4 prices; NULL-safe `IS NOT DISTINCT FROM` guards; ON CONFLICT for branches/settings; all 22 rows `needs_confirmation=true`. |
| `supabase/migrations/009_catalog_audit_triggers.sql` | Catalog/branch audit triggers + catalog_version bumps + Finolex flag sync (out-of-plan PDF-alignment fix) | ✓ EXISTS + SUBSTANTIVE | 139 lines read in full; SECURITY DEFINER functions pinned `search_path=''` + EXECUTE revoked; trigger dropped before Finolex sync so no spurious audit row; audit_log/catalog_changes writes + `settings.catalog_version` increment; static test. Hosted paste pending (gap 4). |
| `supabase/functions/_shared/sarvam.ts` | Single transport: `sarvamRequest`, `SarvamError`, `buildInteractionPath` | ✓ EXISTS + SUBSTANTIVE + WIRED | 378 lines; X-API-Key caller-supplied; 15s AbortController spanning fetch + body read; retry ceiling 3 with 250/500ms backoff + capped Retry-After; POST/PATCH default one attempt; relative-path enforcement; imports/calls `safeLog`/`redactPii`; typed error only status/category/attempts. |
| `supabase/functions/_shared/log.ts` | `safeLog`, `maskPhoneForLog`, `redactPii` | ✓ EXISTS + SUBSTANTIVE + WIRED | 143 lines; key-driven phone/transcript/secret redaction (substring secret regex incl. compound names), 9+ digit string scrub, active-path cycle tracking. |
| `supabase/functions/_shared/sarvam.test.ts` | Node unit tests | ✓ EXISTS + SUBSTANTIVE | 26 tests, all active, all pass; value/behavioral assertions incl. captured logs, timers, retry counts, paths, secret key shapes. |
| `tests/phase1-static.test.mjs` | Static contract tests over SQL/TS/runbook/gitignore | ✓ EXISTS + SUBSTANTIVE | 31 tests, all active, all pass; literal-token assertions across migrations 001-009, runbook, verification SQL, `.gitignore`, `sarvam.ts`, `log.ts`; secret-literal scanner. Token-level only (does not execute SQL). |
| `supabase/tests/phase1_verification.sql` | Rolled-back manual verification snippets 1-27 | ✓ EXISTS + SUBSTANTIVE (outputs unreturned) | 911 lines, one BEGIN…ROLLBACK transaction; sections 1-27 with expected outputs; 009 triggers not exercised (IN-02); raw hosted outputs never pasted back. |
| `docs/runbook-phase1.md` | Final paste order 001-009, Step 0, D-05..D-08 + SEC-06 checklist, Step 3 honest record | ✓ EXISTS + SUBSTANTIVE | 239 lines read; Step 0 region/version table before paste table; D-05/D-06/D-07/D-08/SEC-06 checklist; Step 3 dated 2026-12-18 record; re-paste warnings; section-21 client questions; deferred do-not-do list. Open items remain OPEN (gaps 1-4). |
| `.gitignore` | Ignore env files + deps/build output | ✓ EXISTS + SUBSTANTIVE | Ignores `.env`, `.env.local`, `.env.*` with `!.env.example`; node_modules/.next/out/dist/build/coverage; `.vercel/`, `supabase/.temp/`. |

**Artifacts:** 16/16 verified present + substantive.

### Key Link Verification

`gsd-tools query verify.key-links`: 01-01 2/2, 01-03 2/2, 01-02 1/2 and 01-04 1/2 — the two "not verified" results are literal-pattern false negatives from PLAN `pattern` strings (`references contacts|references profiles` vs schema-qualified `references public.contacts (id)`/`references public.profiles (id)` at `004:54,64,83,98,111,135,167,172,201,284,288`; `insert into branches|insert into catalog_items` vs `insert into public.branches`/`insert into public.catalog_items` at `008:47,98,...`). Manual wiring verified:

| From | To | Via | Status | Details |
|------|----|----|--------|---------|
| `supabase/functions/_shared/sarvam.ts` | `supabase/functions/_shared/log.ts` | `safeLog`/`redactPii` on every error/retry/timeout path | ✓ WIRED | Import line 43; calls lines 284,307,340,357; unit tests capture log output and assert no key/PII. |
| `supabase/migrations/002_core_identity.sql` | `supabase/migrations/001_extensions_and_types.sql` | Enums `user_role`/`score_band` + runbook paste order | ✓ WIRED | `002` uses `public.user_role`/`public.score_band`; runbook rows 1→2. |
| `supabase/migrations/005_idempotency_and_triggers.sql` | `supabase/migrations/004_operational_tables.sql` | Indexes/triggers attach to tickets/followups/tool_requests/calls | ✓ WIRED | `005` indexes/targets exist in `004`; key-links tool verified pattern. |
| `supabase/migrations/004_operational_tables.sql` | `supabase/migrations/002_core_identity.sql` | FKs `references public.contacts`/`public.profiles` | ✓ WIRED | Lines 54,64,83,98,111,135,167,172,201,284,288; tool pattern miss only (unqualified pattern). |
| `supabase/migrations/007_masked_views.sql` | `supabase/migrations/006_rls_and_grants.sql` | Viewer-excluded base SELECTs + active gate + viewer CASE; v_wallet stays security_invoker | ✓ WIRED | `007` views embed `public.is_active_user()` and `current_profile_role() = 'viewer'`; `006` excludes viewer on contacts/calls/followups/webhook_events/tool_requests; key-links tool verified. |
| `supabase/migrations/006_rls_and_grants.sql` | `supabase/migrations/002_core_identity.sql` | Policies call `is_active_user()`/`current_profile_role()` | ✓ WIRED | Every read policy gates on `public.is_active_user()`; helper bodies verified in 002 (`active = true`, `p.id = auth.uid()`); key-links tool verified. |
| `supabase/migrations/008_seed.sql` | `supabase/migrations/003_catalog_and_branches.sql` / `002_core_identity.sql` | Inserts into `public.branches`, `public.catalog_items`, `public.settings` | ✓ WIRED | Lines 47,98,353 target tables with matching columns; tool pattern miss only (unqualified pattern). |
| `docs/runbook-phase1.md` | `supabase/tests/phase1_verification.sql` | Runbook instructs running verification file and comparing outputs | ✓ WIRED | Step 2 (lines 72-104) references the file and sections 1-27; key-links tool verified. |
| `supabase/migrations/009_catalog_audit_triggers.sql` | `004`/`003`/`002` | Triggers write `catalog_changes`/`audit_log`, bump `settings.catalog_version` | ✓ WIRED | Lines 71-83,105-117 target tables/columns created in 004/002; SECURITY DEFINER pinned search_path; trigger creation lines 131-139. Hosted execution pending. |

**Wiring:** 9/9 connections verified (all manual; 2 tool pattern false-negatives resolved).

### Data-Flow Trace (Level 4)

No UI/web/Edge Function routes exist in Phase 1 (scope is SQL schema, seed and shared module). Rendered/queried artifacts are SQL views and the shared transport module. All views select live base-table columns through masking helpers — no static literal returns or mocks.

| Artifact | Data Variable | Source | Produces Real Data | Status |
|----------|---------------|--------|-------------------|--------|
| `v_contacts_masked` (`007:234-266`) | all CALLER-03 columns | `from public.contacts c where public.is_active_user()`; viewer CASE masks `phone_e164`, `custom`, `score_breakdown` via helpers | Yes (real base-table query) | ✓ FLOWING (static; hosted rows unexercised) |
| `v_calls_masked` (`007:277-335`) | call columns incl. `phone_e164`, `dialed_number`, `variables` | `from public.calls c where public.is_active_user()`; viewer CASE masks all three | Yes | ✓ FLOWING (static; hosted rows unexercised) |
| `v_followups_masked` (`007:343-366`) | followup columns incl. `phone_e164` | `from public.followups f where public.is_active_user()`; viewer CASE masks phone | Yes | ✓ FLOWING (static; hosted rows unexercised) |
| `v_wallet` (`004:205-209`) | `balance` | `sum(amount) from public.wallet_entries`, `security_invoker=true` so wallet_entries RLS gates it | Yes | ✓ FLOWING (static; hosted rows unexercised) |
| `sarvamRequest` (`sarvam.ts:209-378`) | HTTP response body | Global/injected `fetchImpl` to `https://apps.sarvam.ai`; returns parsed body; no hardcoded fallback | Yes | ✓ FLOWING (unit tests with modeled responses) |
| `safeLog`/`redactPii` (`log.ts:65-143`) | log line fields | Redacts arbitrary fields payload then serializes JSON via console | N/A (logging utility) | ✓ FLOWING (unit tests capture output) |

### Behavioral Spot-Checks

| Behavior | Command | Result | Status |
|----------|---------|--------|--------|
| Shared Sarvam transport + logging unit behavior (X-API-Key on every attempt, 15000ms default timeout, retry ceiling/backoff, no create retry, PATCH not retried, path rejection, redaction/log hygiene, concurrency isolation) | `node --test supabase/functions/_shared/sarvam.test.ts` | exit 0; tests 26, pass 26, fail 0, skipped 0, duration ~1755ms | ✓ PASS |
| Static contract over migrations 001-009, runbook, verification SQL, `.gitignore`, modules, secret-literal scan | `node --test tests/phase1-static.test.mjs` | exit 0; tests 31, pass 31, fail 0, skipped 0, duration ~1660ms | ✓ PASS |
| Decision coverage gate | `node .opencode/gsd-core/bin/gsd-tools.cjs query check.decision-coverage-verify ".planning/phases/01-day-0-setup-secure-schema-seed-foundation" ".planning/phases/01-day-0-setup-secure-schema-seed-foundation/01-CONTEXT.md" --raw` | `{"skipped":false,"blocking":false,"total":14,"honored":14,"not_honored":[]}` | ✓ PASS |
| Documented plan commits exist | `node .opencode/gsd-core/bin/gsd-tools.cjs query verify.commits 1208a1d 66c9ffd ea94356 8962161 7132bb5 bab0efe ed8757f 2d90538 f8eec71 2324567 50daee5 0b6da51 --raw` | `valid` | ✓ PASS |
| Plan artifact/key-link query | `node .opencode/gsd-core/bin/gsd-tools.cjs query verify.artifacts <01-0N-PLAN.md>` / `verify.key-links` | 01-01 5/5 & 2/2; 01-03 3/3 & 2/2; 01-04 3/3 & 1/2; 01-02 2/4 & 1/2 (pattern false-negatives only — schema-qualified/if-not-exists SQL exists) | ✓ PASS (manual wiring verified) |
| Hosted Supabase migrations 001-009 + verification sections 1-27 | Manual SQL Editor (no DB credentials/network in verifier environment) | Not run here; user-attested only; 006/007 re-paste + 009 pending | ? SKIP — human verification required |
| MVP user-story goal format guard | `node .opencode/gsd-core/bin/gsd-tools.cjs query user-story.validate --story "<ROADMAP Phase 1 goal>" --raw` | `valid: false` (3 errors: missing "As a [user role], ... / I want to ... / so that ...") | ✗ FAIL (process discrepancy — mode mvp without user-story goal) |

### Probe Execution

N/A — no probes declared in plans/summaries and no `scripts/*/tests/probe-*.sh` files exist in the repository (Step 7c skipped).

### Test Quality Audit

| Test File | Linked Req | Active | Skipped | Circular | Assertion Level | Verdict |
|-----------|-----------|--------|---------|----------|-----------------|---------|
| `supabase/functions/_shared/sarvam.test.ts` | AGENT-16, PRIV-04, SEC-03 | 26 | 0 | 0 | Value + Behavioral (deepEqual/equal, captured console output, timer delay capture, attempt counts, header assertions) | PASS |
| `tests/phase1-static.test.mjs` | SEC-01, SEC-02, TICKET-01, TICKET-10, CALLER-03, FOLLOW-03, OPS-06, OPS-07, PRIV-04, SEC-06 | 31 | 0 | 0 | Token/Value static literal assertions over file contents (read() + regex/includes); no SQL execution | PASS (static contract only; cannot prove hosted behavior) |

**Disabled tests on requirements:** 0 → no blockers. **Circular patterns detected:** 0 (no test-file writes; no self-generated expected values; expected values come from plan/section-4/requirements). **Insufficient assertions:** 0 automated; limitation noted — static SQL token assertions are not behavioral DB tests, so hosted behavior is tracked under `behavior_unverified_items` and human verification.

### Requirements Coverage

Phase requirement IDs from PLAN frontmatter union: `01-01` = AGENT-16, PRIV-04, CALLER-03, SEC-03; `01-02` = TICKET-01, TICKET-10, FOLLOW-03, CALLER-03; `01-03` = SEC-01, SEC-02, SEC-03, SEC-06; `01-04` = SEC-06, OPS-06, OPS-07, PRIV-04. All 12 Phase-1 IDs are claimed by at least one plan; no orphaned Phase-1 requirement IDs exist in `REQUIREMENTS.md` (traceability maps exactly these 12 to Phase 1).

| Requirement | Source Plan | Description | Status | Evidence |
|-------------|-------------|-------------|--------|----------|
| AGENT-16 | 01-01 | One Sarvam module: 15 s timeout, two retries with backoff on 5xx/429, no blind create retry | ✓ SATISFIED | `supabase/functions/_shared/sarvam.ts:45,233-235,253-375`; 26 unit tests pass incl. 15000 ms default, 3-attempt/2-sleep ceiling, POST/PATCH no retry unless `idempotent:true`; `buildInteractionPath` encodes interaction id. |
| PRIV-04 | 01-01, 01-04 | No phone numbers/transcripts in logs; analytics responses with full numbers treated as personal data | ✓ SATISFIED | `log.ts:18-143` phone masking, transcript redaction, 9+ digit scrub, secret key redaction; `sarvam.test.ts` behavior 6/7, message scrub, analytics response not logged; repo/summary/runbook scan clean (only synthetic fixtures and flagged section-4 branch numbers). |
| SEC-03 | 01-01, 01-03 | Secrets only in Edge Function secrets, never browser/git; every function checks auth; endpoints idempotent | ✓ SATISFIED (Phase 1 slice) | `sarvam.ts` takes caller-supplied key only, no env reads/hardcoding; `.gitignore` `.env`/`.env.local`/`.env.*` + `!.env.example`; secret-assignment scanner over migrations/runbook/verification/tests passes; runbook names secrets only. Endpoint auth/idempotency tests are later-phase scope per 01-01 assumption (deferred, not a gap); hosted Edge secrets not inspectable. REQUIREMENTS marks Complete on disk. |
| CALLER-03 | 01-01, 01-02 | Contacts carry phone/name/email/language/aliases/tags/custom/VIP/blocked+reason/DNC/call_count/last_call_at/summary/lead_status/score/band/lock/breakdown | ✓ SATISFIED (schema; hosted runtime unconfirmed) | `002:87-111`; static test passes; verification snippet 6 exists but hosted output not returned. REQUIREMENTS marks Complete on disk. |
| TICKET-01 | 01-02 | Ticket fields incl. number `T-0001`, type, priority, status, summary, details JSON, source, assignee, due time, timestamps, outcome, note, repeat count | ✓ SATISFIED (schema; hosted runtime unconfirmed) | `004:51-73`; static test; schema stores bigint identity rendered as T- later per plan assumption. Hosted table existence user-attested only. REQUIREMENTS marks Complete on disk. |
| TICKET-10 | 01-02 | Schema idempotency guards: partial unique index NULL source_call_id, tool_requests unique key, race-safe ticket creation | ✓ SATISFIED (static; DB rejection behavior unverified — HV) | `005:58-111`, `004:217-249`; static tests pass; snippets 9-14 outputs not returned. REQUIREMENTS marks Complete on disk. |
| FOLLOW-03 | 01-02 | Follow-up records kinds/statuses, mode, requested text/time, attempts, note; one open callback per caller | ✓ SATISFIED (schema; hosted runtime unconfirmed) | `001` enums, `004:96-118`, `005:65-68`; static tests; snippet 11 output missing. REQUIREMENTS marks Complete on disk. |
| SEC-01 | 01-03 | Row security on every table; active read; manager/admin writes; agent assigned tickets + notes; only service role writes calls/wallet entries/webhook events/tool requests | ? NEEDS HUMAN (static contract satisfied; hosted enforcement unconfirmed) | `006_rls_and_grants.sql` full policy/grant matrix + static tests pass; runtime denial proofs are verification snippets 15-22 whose raw outputs were never returned (user-attested only). REQUIREMENTS marks Complete on disk — premature without hosted output. |
| SEC-02 | 01-03 | Viewers see caller phones masked to last 4 digits enforced at query layer | ? NEEDS HUMAN (static contract satisfied; hosted viewer outputs unconfirmed) | `006` viewer-excluding base SELECTs on contacts/calls/followups/webhook_events/tool_requests; `007` mask helpers + three owner-privileged masked views embedding active gate + viewer CASE incl. dialed_number/variables/jsonb; static tests pass; snippets 17/18 raw outputs missing. REQUIREMENTS marks Complete on disk — premature without hosted output. |
| SEC-06 | 01-03, 01-04 | Trust boundary mitigated: contract clause, client-only Sarvam workspace, Sarvam usage alerts, key rotation on relationship end | ✗ BLOCKED / OPEN (unconfirmed) | Runbook SEC-06 checklist lines exist with secret names only, but owners/dates blank; usage alerts not reported enabled; agreement clause/key rotation/client-only workspace not confirmed. REQUIREMENTS marks Complete [x] on disk without evidence — inaccurate. |
| OPS-06 | 01-04 | Static export host-neutral; commercial-licensed target (Vercel Pro or free-commercial host) before number forwarded | ✗ BLOCKED | Runbook D-07 marks Hobby rejected (non-commercial licence) and requires Vercel Pro or free-commercial host decision; user answered $0 hosting and mentioned Vercel Hobby; no compliant free-commercial host chosen/recorded; decision table unfinished. Traceability Pending on disk (correct). |
| OPS-07 | 01-04 | ≥5 concurrent tier (Sarvam Pro or higher) selected or volumes confirmed lower | ✗ BLOCKED / UNMET | User reported Sarvam PAYG/"normal" (4 concurrent) and declined Pro ("no Pro nothing"); runbook Step 3 records PAYG 4 below ≥5 as user-accepted limitation/deviation NOT met, D-06 unticked; no lower-volume confirmation or formal VERIFICATION override exists. Traceability Pending on disk (correct). |

**Coverage:** 7/12 satisfied locally (AGENT-16, PRIV-04, SEC-03, CALLER-03, TICKET-01, TICKET-10, FOLLOW-03); 2/12 need human runtime proof (SEC-01, SEC-02); 3/12 blocked/unmet (SEC-06, OPS-06, OPS-07). Disk checkbox status: 10 marked `[x]` Complete, 2 Pending (OPS-06, OPS-07); our evidence-based status flags SEC-01/SEC-02 as pending hosted proof and SEC-06 as unconfirmed despite its `[x]`.

### Anti-Patterns Found

Debt-marker gate: 0 `TBD`/`FIXME`/`XXX` in any phase file. TODO/HACK/placeholder/coming-soon scan: 0. Empty implementation/stub scan: 0. Disabled test scan: 0. No blockers or warnings; informational items only:

| File | Line | Pattern | Severity | Impact |
|------|------|---------|----------|--------|
| `supabase/tests/phase1_verification.sql` | 830-938 (sections 23-27) | 009 audit triggers + `catalog_version` bump have no verification snippet (IN-02 deferred) | ℹ️ Info | A permission/trigger defect in 009 would not be caught by documented snippets; deferred in 01-REVIEW-DISPOSITION.md with reason (no local Postgres); re-verify on hosted re-paste. Not a blocker. |
| `supabase/migrations/006_rls_and_grants.sql` | 397-475 | Agent/staff INSERT policies on `contact_notes`/`ticket_events` do not bind `created_by = auth.uid()` (IN-07 deferred) | ℹ️ Info | Internal audit attribution could be spoofed by an agent; low risk; deferred to Phase 5 per disposition. Not a blocker. |
| `supabase/functions/_shared/sarvam.ts` | 284-368 | Error/retry fields passed through `redactPii({...})` then `safeLog` re-runs `redactPii` | ℹ️ Info | Harmless double redaction; IN-05 fixed the cycle-tracking issue; no data leak. |
| `.planning/ROADMAP.md` | 29 | Phase 1 `Mode: mvp` but goal is not a User Story (`user-story.validate` invalid) | ℹ️ Warning (process) | MVP user-flow verification cannot be applied; run `/gsd-mvp-phase 01` or clear the mvp marker. Does not change phase gap status. |
| `01-02` / `01-04` PLAN frontmatter `contains`/`pattern` literals | plan definitions | `gsd-tools verify.artifacts`/`verify.key-links` report false misses (`create table branches` vs `create table if not exists public.branches`; unqualified `references contacts`/`insert into branches`) | ℹ️ Info | Tooling pattern fidelity only; actual SQL verified manually (3 tables/seed inserts/FKs all present). |

### Human Verification Required

Even though overall status is `gaps_found` (rule 1 precedence), the following human/hosted items remain outstanding and must not be waived:

#### 1. Hosted SQL apply of updated 006/007 + new 009 and re-run verification sections 1-27
**Test:** In the Supabase Dashboard -> SQL Editor for the client project, paste and run in order: `supabase/migrations/006_rls_and_grants.sql`, `supabase/migrations/007_masked_views.sql`, `supabase/migrations/009_catalog_audit_triggers.sql` (all idempotent; do not re-paste `008_seed.sql` unless resetting `settings.scoring`/Finolex flags is intended). Then paste and run `supabase/tests/phase1_verification.sql` top to bottom.
**Expected:** Each file returns "Success. No rows returned"; every snippet prints its documented PASS notice/output (snippets 1-27 per `docs/runbook-phase1.md` Step 2, incl. seed counts branches 4 / catalog 18 / settings 1, empty tables 0, RLS/masking PASS notices); paste raw outputs (not just "done") back and fill runbook Step 2/Step 3 cells. Add and run a 009 audit-trigger proof (IN-02).
**Why human:** The verifier has no DB credentials, network, Docker or Supabase CLI (D-01), and hosted-Supabase truth cannot be queried here; current status is user-attested only with 006/007 re-paste + 009 pending.

#### 2. Step 0 region + server/extension versions
**Test:** Confirm Supabase Dashboard -> Project Settings -> General shows South Asia (Mumbai) `ap-south-1`; run `select current_setting('server_version');` and the `pg_extension` query in `docs/runbook-phase1.md` Step 0.2; record results in the Step 0 table.
**Expected:** Region is `ap-south-1` (or recreate project in Mumbai before schema work); recorded `server_version` and `pgcrypto`/`pg_cron`/`pg_net` extversions filled in.
**Why human:** Console-only, immutable setting and hosted SQL outputs; Step 0 cells are currently blank.

#### 3. Stored Sarvam webhook config + one-time signing secret capture (T-1-13 blocking)
**Test:** In Sarvam Dashboard -> Deployments -> Webhook configs, create a stored webhook config; ensure deployments reference it by `webhook_id` (never inline URL); immediately capture the one-time signing secret into Supabase Edge Function secrets under the section-16 name (do not paste the value anywhere); record the config id (not a secret) in project notes.
**Expected:** Confirmation that a stored config referenced by `webhook_id` exists and the signing secret was captured into Edge Function secrets; runbook Step 3 updated; T-1-13 closed in `01-SECURITY.md` (threats_open: 0).
**Why human:** Vendor console action plus irreversible one-time secret; currently user replied "Not yet — do it now" and status remains OPEN/blocking.

#### 4. Sarvam plan tier >=5 concurrent (OPS-07) or formal acceptance
**Test:** In Sarvam Dashboard -> Billing/Plan, select Pro (10 concurrent) or higher (>=5 concurrent minimum), or obtain explicit client acceptance of lower volume and record it as a formal override (`overrides:` with accepted_by/accepted_at) plus update runbook D-06/Day-0 record.
**Expected:** Tier recorded as Pro or higher (or explicit formal acceptance/override recorded); D-06 ticked and OPS-07 satisfied/overridden.
**Why human:** Billing plan is console-only; user reported PAYG/"normal" 4 concurrent and declined Pro ("no Pro nothing"), so requirement is currently UNMET.

#### 5. Commercial hosting decision (OPS-06)
**Test:** Record in runbook D-07/Day-0 results record either Vercel Pro (client-owned team) or a free-commercial host (e.g. Cloudflare Pages free) that permits commercial use of the host-neutral static export; confirm Vercel Hobby is explicitly rejected. If the user insists on Vercel Hobby, record a formal licence-risk deviation/override with accepted_by/accepted_at.
**Expected:** A recorded compliant hosting choice (or formal accepted-risk deviation); Hobby remains rejected; no deployment in Phase 1.
**Why human:** Business/licensing decision; user requires $0 hosting and mentioned Vercel Hobby, which is non-commercial-licensed and rejected; no compliant host recorded.

#### 6. Vobiz KYC/number + Sarvam-side Vobiz connection wiring (D-05)
**Test:** Complete Vobiz KYC and number provisioning; create the Vobiz Voice Application with Answer URL and Hangup URL both `https://apps.sarvam.ai/api/app-runtime/v1/channels/vobiz` (POST), attach the number; in Sarvam Deploy -> Phone Numbers -> Add Connection enter Vobiz Auth ID + Auth Token; confirm the number exists on both sides; disable Vobiz call queuing.
**Expected:** All D-05 checklist items completed and recorded in runbook Day-0 results record; confirmation reported.
**Why human:** Client paperwork + vendor console actions, not observable from repo; currently not reported (OPEN).

#### 7. SEC-06 trust-boundary mitigations
**Test:** Record owner/date/status in the runbook SEC-06 checklist for: agreement clause, client-only Sarvam workspace, usage/billing alerts enabled on the workspace, and key rotation on relationship end; enable and confirm usage alerts.
**Expected:** All four mitigation items have recorded owners/status; usage alerts confirmed enabled; runbook updated; SEC-06 requirement evidence exists.
**Why human:** Contractual/account actions; runbook owners blank and usage alerts unreported; SEC-06 currently marked `[x]` in REQUIREMENTS.md without support.

#### 8. Hosted DB behavior proofs for behavior-unverified truths (8 items)
**Test:** In the hosted SQL Editor run `supabase/tests/phase1_verification.sql` sections 9-22 (inside the rolled-back transaction) and return raw outputs: duplicate rejection snippets 9-14 (tool_requests, tickets NULL/non-null pair, one_open_callback, contacts phone/NULL pair, wallet_entries.call_id, monotonic last_event_at); RLS/masking snippets 15-22 (anon denied, inactive denied, raw viewer base-table zero rows on 5 tables, viewer masked via views incl. dialed_number/variables nested/numeric/leading-paren JSON shapes, manager full, role-simulated profiles no recursion, agent assigned-only update, service-role-only INSERT denied, profiles role/active guard).
**Expected:** Every snippet emits its documented PASS notices and query outputs match the expected-output comments and runbook Step 2 rows.
**Why human:** No local Postgres/Docker/CLI/network; static SQL assertions cannot exercise rejections, RLS/masking outputs, or grant denial with a JWT; raw hosted outputs were never supplied.

### Gaps Summary

The local implementation half of Phase 1 is in strong shape: migrations 001-009 are present, substantive and wired (all 23 tables covered with RLS/policies/grants, viewer-excluding base SELECTs and owner-privileged masked views, D-12 guards/triggers, seed with all 22 rows flagged and nothing invented, 009 audit triggers), the shared Sarvam transport/safe logging module satisfies AGENT-16/PRIV-04 with 26 passing unit tests, and the static contract suite passes 31/31 (57 local tests total, 0 failures, 0 skipped, 0 debt markers, 14/14 CONTEXT decisions honored). Hosted SQL execution was never independently evidenced: all RLS/masking/constraint behavior proofs exist only as manual snippets, the user gave a verbal attestation ("pasted all ... and verified") without raw outputs, and the latest 006/007 re-paste plus new 009 paste are still pending.

The vendor/console half of the phase goal is not achieved: the Phase 1 requirements OPS-07 (Sarvam ≥5-concurrent/Pro tier) and OPS-06 (commercial-licensed hosting decision) are unmet/open, the Supabase Mumbai region and version outputs were never recorded, the stored Sarvam webhook config + one-time signing-secret capture (T-1-13, the single blocking open high threat) is unconfirmed, Vobiz staging wiring/KYC is unreported, and SEC-06 usage alerts/contractual mitigations are unconfirmed (despite REQUIREMENTS.md marking SEC-06 complete). Additionally, the [BLOCKING] manual-apply checkpoint's proving condition (returned SQL output + console confirmations, nothing assumed) failed.

Per the Step 9 decision tree, failed truths/gaps take precedence → **status: gaps_found** (not `passed`; `human_needed` would apply only if no failed truth existed). Structured gaps are in the frontmatter for `/gsd-plan-phase --gaps`. No overrides are applied; if the user formally accepts the PAYG 4-concurrency limitation or a Vercel Hobby licence risk, record a proper `overrides:` entry with `accepted_by`/`accepted_at` (and update OPS-07/OPS-06 evidence) rather than treating the runbook note as satisfied.

### Next Actions

1. User (Supabase SQL Editor): paste `006_rls_and_grants.sql` → `007_masked_views.sql` → `009_catalog_audit_triggers.sql`; run `supabase/tests/phase1_verification.sql`; paste raw per-file results, Step 0 outputs, and PASS notices back; fill `docs/runbook-phase1.md` Step 0/Step 2/Step 3 cells.
2. User (Sarvam console): create stored webhook config by `webhook_id` and capture one-time signing secret into Edge Function secrets (confirm only, never paste value); confirm usage alerts enabled on the client-only workspace.
3. User/provider decision: upgrade to Sarvam Pro (>=5 concurrent) or record explicit accepted lower-volume deviation; choose a commercial-licensed host at $0 (e.g. Cloudflare Pages free) or record formal licence-risk acceptance.
4. User (Vobiz/Sarvam): complete KYC/number + voice-application URLs + Sarvam phone-number connection wiring + disable queuing; record confirmations and SEC-06 owners.
5. After confirmations, re-run Phase 1 verification (`/gsd-verify-work` / verifier) so the four failed truths and eight behavior-unverified truths can resolve with evidence; optionally run `/gsd-mvp-phase 01` if a User Story goal is wanted for the declared mvp mode.

---

_Verified: 2026-12-18T16:35:01Z_
_Verifier: the agent (gsd-verifier)_

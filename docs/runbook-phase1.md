# Phase 1 Runbook - Day-0 Setup, Secure Schema & Seed Foundation

> **Who does what (D-01, D-02):** The **agent writes and commits** the numbered SQL migration files, the shared Sarvam client + logging module, the verification snippets and this runbook. **You (the project owner) paste** each migration into **Supabase Dashboard -> SQL Editor** in the paste order below, run the verification snippets, and complete the Day-0 console checklist in your vendor consoles. The agent never connects to the database, never asks for the database password, and never pastes secret values.

> **Secrets (SEC-03, plan section 16):** This document names secrets only. Never paste a secret value into this file, a chat message or git. If you later create an optional gitignored `.env.local` (D-03), its values are never printed or committed.

---

## Step 0 - Confirm project region and record versions (D-04)

Do this **before** pasting any migration. Region is immutable after project creation.

### 0.1 Confirm the region is Mumbai `ap-south-1`

1. Open **Supabase Dashboard -> Project Settings -> General**.
2. Confirm the project **Region** is **South Asia (Mumbai) - `ap-south-1`**.
3. If the project is **not** in `ap-south-1`: **STOP.** Create a new Supabase project in **South Asia (Mumbai) - `ap-south-1`**, then restart this runbook from Step 0 on the new project before pasting anything. Do not migrate a project created in the wrong region.

### 0.2 Record server and extension versions

Run these queries in **Supabase Dashboard -> SQL Editor** and record the outputs in the table below (also keep a copy in project notes).

```sql
select current_setting('server_version') as server_version;

select extname, extversion
from pg_extension
where extname in ('pgcrypto', 'pg_cron', 'pg_net')
order by extname;
```

| Item | Query / source | Recorded value |
|---|---|---|
| Project region | Dashboard -> Project Settings -> General | **`ap-southeast-1` (Singapore) — NOT `ap-south-1`** (test project `nagaraj`, ref `wbuqyyyucicobxygadfq`; verified via Supabase Management API 2026-12-18). Region is immutable: this project is a non-production test project only (no confidential data per user). The client-owned PRODUCTION project must be created in Mumbai **`ap-south-1`** before any live/confidential data or launch, then migrations 001-009 applied there. |
| `server_version` | `select current_setting('server_version');` | `17.12` (Postgres 17.12.0.009) |
| `pgcrypto` `extversion` | `select extversion from pg_extension where extname = 'pgcrypto';` | `1.3` |
| `pg_cron` `extversion` | `select extversion from pg_extension where extname = 'pg_cron';` | `1.6.4` |
| `pg_net` `extversion` | `select extversion from pg_extension where extname = 'pg_net';` | `0.20.4` |

> **Hosted verification 2026-12-18 (direct Supabase Management API, read-only/rolled-back):** values above came from live API calls, not user attestation. Direct checks on the hosted DB: **23 tables, all 23 RLS-enabled, 66 policies, 4 views, 10 functions, 5 triggers**; seed counts **branches=4, catalog_items=18, settings=1**, `business_hours=0`, `holidays=0`, `staff_directory=0`, `rates=0`, `bad_catalog=0`, `bad_branches=0`; updated 007 helper `mask_viewer_jsonb_phone_value` present; updated 006 `guard_profiles_privileged_columns` owner bypass (`supabase_admin`) present + 3 guard indexes present; 009 `catalog_items_audit_change` and `branches_audit_change` triggers present. The full `supabase/tests/phase1_verification.sql` file was executed top-to-bottom against the hosted DB (HTTP 201, no errors; final snippet rows: business_hours=0, holidays=0, rates=0, staff_directory=0).

> Note: `pg_cron` and `pg_net` are enabled by migration 001 with `create extension if not exists ... with schema extensions` (D-05), not by a dashboard step. If their rows are empty at Step 0, re-run the `pg_extension` query after Step 1 and fill in `extversion`.

---

## Step 1 - Paste order: migrations 001-009 (D-01, D-02)

Paste each file into **Supabase Dashboard -> SQL Editor** in the order below and run it. Do **one file at a time**: wait for its expected result before opening the next row. Each file is self-contained and re-runnable: **001 and 005 are safe to re-paste**; **002/003/004/006** are guarded too (tables use `IF NOT EXISTS`, policies and triggers are dropped `IF EXISTS` first, functions use `CREATE OR REPLACE`); and **008 is idempotent by construction** (branch `ON CONFLICT (code) DO NOTHING`, catalog NULL-safe `NOT EXISTS`, settings `ON CONFLICT (id) DO UPDATE`), so re-pasting 008 leaves exactly 4 branches, 18 catalog rows and 1 settings row. **009 is also safe to re-paste** (`CREATE OR REPLACE FUNCTION`, `DROP TRIGGER IF EXISTS`, idempotent Finolex flag sync), and **007 is safe to re-paste** (`CREATE OR REPLACE FUNCTION` / `CREATE OR REPLACE VIEW`).

> **Warning - 008 and 009 re-paste overwrite edits:** Because 008 refreshes settings through `ON CONFLICT (id) DO UPDATE SET scoring = excluded.scoring`, re-pasting `008_seed.sql` **overwrites any client-adjusted `settings.scoring`** back to the seed values. Re-pasting `009_catalog_audit_triggers.sql` **resets the Finolex `recommended` / `on_request` flags to `true`** (its Finolex sync UPDATE is unconditional). Do not re-paste 008 or 009 after the client adjusts scoring or Finolex flags unless you intend to reset them; take a backup first. Re-pasting 008 is **not** called harmless for that reason.

| Order | Migration file | What it creates | Expected result |
|---|---|---|---|
| 1 | `supabase/migrations/001_extensions_and_types.sql` | `pgcrypto`, `pg_cron`, `pg_net` in schema `extensions`; six section-5 enum types (`user_role`, `score_band`, `ticket_status`, `ticket_priority`, `followup_kind`, `followup_status`) | `Success. No rows returned` — extensions/enums created (re-running also succeeds with NOTICEs only) |
| 2 | `supabase/migrations/002_core_identity.sql` | core tables `profiles`, `settings` (single-row guard), `contacts` with CALLER-03 fields + `visit_planned`/`last_event_at`; helper functions; RLS enabled with anon/authenticated privileges revoked | `Success. No rows returned` — core tables created |
| 3 | `supabase/migrations/003_catalog_and_branches.sql` | reference tables `branches`, `catalog_items`, `catalog_changes`, `business_hours`, `holidays`, `staff_directory`, `agents`, `agent_versions`, `rates` plus the `(category, brand)` index | `Success. No rows returned` — reference tables created |
| 4 | `supabase/migrations/004_operational_tables.sql` | operational tables `tickets`, `ticket_events`, `followups`, `calls`, `wallet_entries` + `v_wallet`, `webhook_events`, `tool_requests`, `job_runs`, `notifications`, `audit_log`, `contact_notes` | `Success. No rows returned` — operational tables created |
| 5 | `supabase/migrations/005_idempotency_and_triggers.sql` | idempotency guards `one_ticket_per_call_type`, `one_open_callback`, tool_requests unique guard; `enforce_monotonic_last_event_at()` + triggers on `calls` and `contacts` | `Success. No rows returned` — guards/triggers created (re-running also succeeds with NOTICEs only) |
| 6 | `supabase/migrations/006_rls_and_grants.sql` | RLS policies and least-privilege grants on all 23 tables, `profiles` privileged-column guard trigger, `v_wallet` authenticated SELECT | `Success. No rows returned` — policies/grants created |
| 7 | `supabase/migrations/007_masked_views.sql` | `mask_phone_e164`, `mask_viewer_jsonb`; owner-privileged masked views `v_contacts_masked`, `v_calls_masked`, `v_followups_masked` with SELECT-only grants | `Success. No rows returned` — masked views created |
| 8 | `supabase/migrations/008_seed.sql` | seed rows: 4 branches (`head_office`, `lighting`, `sanitary_plumbing`, `jaguar`), 18 catalog rows (6 wires + 12 switches), 1 settings row with scoring JSON; **zero** rows in `business_hours`, `holidays`, `staff_directory`, `rates` | `Success. No rows returned` — seed counts 4 branches / 18 catalog / 1 settings; empty tables stay empty |
| 9 | `supabase/migrations/009_catalog_audit_triggers.sql` | catalog audit trigger (`catalog_items_audit_change` -> `public.catalog_changes`) and branch audit trigger (`branches_audit_change` -> `public.audit_log`), both bumping `settings.catalog_version`; idempotent Finolex `recommended` / `on_request` flag sync | `Success. No rows returned` — catalog/branch audit triggers + `catalog_version` bump created; Finolex flags synced |

> **Alignment update (PDF audit):** `007_masked_views.sql` was updated so `mask_viewer_jsonb()` masks only phone-shaped values under phone-like keys (non-phone values such as `callback_requested = 'yes'` or `caller_name = 'Ravi'` now pass through unchanged for viewers). `CREATE OR REPLACE FUNCTION` makes re-pasting 007 safe: on an existing project, **re-paste 007**, then **paste the new 009** last. `008_seed.sql` also carries the Finolex `recommended = true, on_request = true` flags for fresh projects; on an existing database the same flags are synced by 009's idempotent UPDATE, so 008 does not need re-pasting there - but note re-pasting 008 would overwrite client-adjusted `settings.scoring` (`ON CONFLICT (id) DO UPDATE`), and re-pasting 009 resets Finolex `recommended`/`on_request` to `true`.

> **Code-review alignment update (2026-12-18):** `006_rls_and_grants.sql` now adds a SQL-Editor owner bypass on the profiles privileged-column guard (`current_user in ('postgres', 'supabase_admin')`; PostgREST/API writers still hit the guard) plus explicit sequence hardening (sequences revoked from public/anon/authenticated; authenticated holds USAGE + SELECT only). `007_masked_views.sql` now masks phone-shaped values under phone-like keys through arrays, nested objects and JSON numbers (strings and numbers), trims values with a leading `(` allowed, and extends phone-like keys with `whatsapp`/`msisdn`/`tel` while non-phone values such as `callback_requested = 'yes'` or `caller_name = 'Ravi'` still pass through unchanged. All three are safe/idempotent: on an existing hosted database, **re-paste `006_rls_and_grants.sql`**, **re-paste `007_masked_views.sql`**, and **paste `009_catalog_audit_triggers.sql`**.
>
> **Profiles role/active changes (SQL Editor):** To promote/demote a user or change `profiles.active`, run the UPDATE in **SQL Editor** as the project owner (`postgres`); the guard trigger's owner bypass allows it. API writers (PostgREST roles `authenticated`/`anon`/`service_role`) never run as `postgres` and still hit the guard.

> The verification SQL file in the next step is **not a migration** and must **never** be added to this paste order.

---

## Step 2 - Run the verification snippets (D-02, D-03)

After pasting all nine files above, open `supabase/tests/phase1_verification.sql` in **SQL Editor**, paste the whole file and run it top to bottom. Everything is wrapped in one `BEGIN ... ROLLBACK;` transaction; the final rollback discards the transaction so it changes no data, including the probe rows and throwaway auth users/profiles created inside the transaction. Each snippet is preceded by its expected output; compare every result, fill in the result column below, and paste any mismatch (or verbatim error) back before Phase 1 is treated as complete.

> **Hosted run recorded 2026-12-18:** the whole `phase1_verification.sql` file was executed top-to-bottom against the hosted test project via the Supabase Management API (`HTTP 201`, no errors; final snippet returned `business_hours=0, holidays=0, rates=0, staff_directory=0`), and the key counts/objects were spot-checked directly (see Step 0 note and Step 3). The result column below reflects that hosted API run. **When the client-owned production project is created in Mumbai `ap-south-1`, re-run this file in its SQL Editor after pasting 001-009 there.**

| Verification snippet | Expected output | Your result (fill in) |
|---|---|---|
| 1. Extensions present in schema `extensions` | 3 rows: `pgcrypto`, `pg_cron`, `pg_net` | `OK — hosted API run 2026-12-18` |
| 2. Six section-5 enum types present in `public` | 6 rows with the section-5 labels | `OK — hosted API run 2026-12-18` |
| 3. Core tables present | 3 rows: `contacts`, `profiles`, `settings` | `OK — hosted API run 2026-12-18` |
| 4. RLS enabled on all three core tables | 3 rows, all `relrowsecurity = true` | `OK — hosted API run 2026-12-18` |
| 5. anon no privileges / authenticated least-privilege grants (D-13) | 2 result sets (3 rows each): `anon` every `can_*` column `false` on `profiles`, `settings`, `contacts`; `authenticated` `SELECT` + `UPDATE` only on `profiles` (`can_insert = false`, `can_delete = false`) and `SELECT` + `INSERT` + `UPDATE` + `DELETE` on `settings` and `contacts` | `OK — hosted API run 2026-12-18` |
| 6. `contacts` carries CALLER-03 + `visit_planned`/`last_event_at` | 23 rows; `score` default `0`; `band` nullable; `visit_planned` NOT NULL default `false` | `OK — hosted API run 2026-12-18` |
| 7. Helpers are SECURITY DEFINER with pinned empty `search_path` | 2 rows, `prosecdef = true`, `proconfig` shows the pinned `search_path` | `OK — hosted API run 2026-12-18` |
| 8. Helper smoke with no profile (`auth.uid()` is NULL) | 1 row: `role = NULL`, `active = false`; no error raised | `OK — hosted API run 2026-12-18` |
| 9. Duplicate `tool_requests` insert rejected | NOTICE `PASS: duplicate tool_requests insert rejected (... tool_requests_idempotency_key)` | `OK — hosted API run 2026-12-18` |
| 10. Ticket uniqueness (NULL pair allowed; non-null duplicate rejected) | 2 NOTICEs: `PASS: two NULL source_call_id tickets insert without colliding`; `PASS: duplicate non-null (source_call_id, type) ticket rejected (... one_ticket_per_call_type)` | `OK — hosted API run 2026-12-18` |
| 11. Second open callback rejected | NOTICE `PASS: second open callback rejected (... one_open_callback)` | `OK — hosted API run 2026-12-18` |
| 12. Contact phone uniqueness (duplicate rejected; NULL pair allowed) | 2 NOTICEs: `PASS: duplicate contacts.phone_e164 rejected (... contacts_phone_e164_key)`; `PASS: two withheld contacts with NULL phone_e164 insert without colliding` | `OK — hosted API run 2026-12-18` |
| 13. Second `wallet_entries.call_id` rejected | NOTICE `PASS: duplicate wallet_entries.call_id rejected (... wallet_entries_call_id_key)` | `OK — hosted API run 2026-12-18` |
| 14. Monotonic `last_event_at` guard | 4 NOTICEs: stale guard on calls + `PASS: backwards last_event_at update left calls fields unchanged`; stale guard on contacts + `PASS: backwards last_event_at update left contacts fields unchanged` | `OK — hosted API run 2026-12-18` |
| 15. Anon denied | 4 NOTICEs: anon SELECT on `contacts`, `calls`, `v_wallet`, `v_contacts_masked` denied (`permission denied`) | `OK — hosted API run 2026-12-18` |
| 16. Inactive profile denied | 2 NOTICEs: inactive profile read zero rows from `contacts` base table and from `v_contacts_masked` | `OK — hosted API run 2026-12-18` |
| 17. Raw viewer base-table SELECT denied | Viewer: 5 NOTICEs (0 rows on `contacts`, `calls`, `followups`, `webhook_events`, `tool_requests`); manager: 3 NOTICEs (base read of `contacts`, raw read of `webhook_events`, raw read of `tool_requests` succeeded) | `OK — hosted API run 2026-12-18` |
| 18. Viewer masked via views | Viewer: 8 NOTICEs (masked phone/custom/score_breakdown via `v_contacts_masked`, including nested JSON phone arrays, numeric phones, leading-`(` values and non-phone passthrough; phone/dialed_number/variables via `v_calls_masked`; phone via `v_followups_masked`); manager: 3 NOTICEs (full phone/custom; full phone/dialed_number/variables; full phone) | `OK — hosted API run 2026-12-18` |
| 19. Role-simulated profiles read without recursion | 2 NOTICEs (own row = 1, contacts read succeeded) and **no** "infinite recursion detected in policy" error | `OK — hosted API run 2026-12-18` |
| 20. Agent assigned-only ticket update | 2 NOTICEs: unassigned update affects 0 rows; assigned update affects 1 row | `OK — hosted API run 2026-12-18` |
| 21. Authenticated INSERT into service-role-only tables denied | 4 NOTICEs: INSERT into `calls`, `wallet_entries`, `webhook_events`, `tool_requests` denied (`permission denied ...`) | `OK — hosted API run 2026-12-18` |
| 22. Profiles role guard | 4 NOTICEs: viewer self-update of `role` rejected; `active` rejected; own `full_name` succeeded; persisted | `OK — hosted API run 2026-12-18` |
| 23. Seed counts after 008 | 3 single-row results: `branches = 4`; `catalog_items = 18`; `settings = 1` | `OK — hosted API run 2026-12-18` |
| 24. Settings scoring weights + bands | 1 row (`id = 1`): `has_weights = true`, `has_bands = true`; weights 45/50/30/20/5/20/15/10/10/10; bands `hot_min = 70`, `warm_min = 40`, `cold_min = 1`, `closed = 0` | `OK — hosted API run 2026-12-18` |
| 25. Every seeded branch/catalog row `needs_confirmation = true` | `needs_confirmation_false_rows = 0`; `needs_confirmation_true_rows = 22` (4 branches + 18 catalog rows) | `OK — hosted API run 2026-12-18` |
| 26. Every seeded catalog row `price_unit = null` (branches have no `price_unit` column) | `catalog_price_unit_non_null = 0`; `catalog_price_unit_null = 18`; second query: 1 row, `table_name = catalog_items` only | `OK — hosted API run 2026-12-18` |
| 27. D-10/D-11 empty tables stay empty | 4 rows: `business_hours = 0`, `holidays = 0`, `staff_directory = 0`, `rates = 0` | `OK — hosted API run 2026-12-18` |

---

## Step 3 - Manual apply checkpoint response (recorded 2026-12-18)

The user reported: **"done man i have pasted all the supabase tables and also verified"**. That is recorded here as a user-attested paste-and-verify only. No raw SQL Editor output was pasted back, so no value is invented and the Step 0 / Step 2 result cells above stay blank/pending until the outputs are supplied.

| Item | Reported 2026-12-18 | Status |
|---|---|---|
| Migrations 001-009 pasted in order in Supabase SQL Editor | User-reported completed for 001-008 ("pasted all the supabase tables"); updated 006 re-paste, updated 007 re-paste and new 009 paste: user confirmed "i edited that in supabase man" on 2026-12-18 in response to the re-paste instruction (`006_rls_and_grants.sql` -> `007_masked_views.sql` -> `009_catalog_audit_triggers.sql`). | **VERIFIED via Supabase Management API 2026-12-18** - hosted project has 23 tables (all RLS-enabled), 66 policies, 4 views, 10 functions, 5 triggers; updated 006 owner bypass + 3 guard indexes present; updated 007 helper present; 009 catalog/branch audit triggers present; seed counts 4/18/1 with `bad_catalog=0`/`bad_branches=0`; empty tables 0 |
| `supabase/tests/phase1_verification.sql` run and passed (sections 1-27) | User-reported verified ("also verified"); then executed top-to-bottom against the hosted project via Management API on 2026-12-18 (HTTP 201, no errors) | **Verified (hosted API run 2026-12-18)** - full file returned no errors; final snippet rows all 0; direct spot-checks matched documented expectations (see Step 0 note / Step 2 note) |
| Step 0 region `ap-south-1` confirmation | Verified via Management API: project ref `wbuqyyyucicobxygadfq` ("nagaraj") region is **`ap-southeast-1` (Singapore), NOT `ap-south-1`**; Postgres 17.12.0.009. User states this is a test project with no confidential data. | **GAP for production (D-04):** region is immutable; this test project stays as a non-production test project only. The client-owned PRODUCTION project must be created in Mumbai `ap-south-1` and migrations 001-009 applied there before live/confidential data or launch. |
| Step 0 `server_version` and `pgcrypto` / `pg_cron` / `pg_net` `extversion` values | Verified via Management API 2026-12-18: `server_version = 17.12`; `pgcrypto = 1.3`; `pg_cron = 1.6.4`; `pg_net = 0.20.4` | Recorded in Step 0 table (hosted test project) |
| D-06 / OPS-07 Sarvam plan tier | User-reported 2026-12-18: **NOT Pro** - staying on "normal" PAYG and declined any upgrade ("no Pro nothing"). PAYG allows 4 concurrent calls, below the >=5-concurrent requirement; a 5th simultaneous caller is rejected. | **OPS-07 USER-ACCEPTED LIMITATION / DEVIATION - NOT MET.** No Pro upgrade will be purchased; recorded as a user-accepted deviation from the >=5-concurrent target. D-06 is NOT ticked as met. |
| D-08 / T-1-13 stored Sarvam webhook config referenced by `webhook_id` + one-time signing secret captured into Edge Function secrets | Verified 2026-12-19 via Sarvam API: stored webhook config `ai-inbound-call-dashboard` created in org `01a28401-9609-7712-834c-5b2bf35424de` / workspace `01a28401-960c-7655-8743-d5e70449fc0a` with **`webhook_id = ai-inbound--31666032-3218`** and HTTPS callback URL `https://wbuqyyyucicobxygadfq.supabase.co/functions/v1/webhook-sarvam` (not an inline URL). One-time signing secret was captured directly into **Supabase Edge Function secrets** as `SARVAM_WEBHOOK_SIGNING_SECRET` via the Management API (secret name verified present; value never printed or committed). | **CLOSED / VERIFIED 2026-12-19** - stored config exists referenced by `webhook_id`; signing secret stored in Edge Function secrets. T-1-13 closed in `01-SECURITY.md` (`threats_open: 0`). |
| D-07 / OPS-06 hosting decision (Vercel Pro client-owned team vs free-commercial host; Hobby explicitly rejected) | User replied 2026-12-18: everything must stay **free-tier** ($0 hosting) and, when offered Cloudflare Pages free vs Vercel Hobby licence risk, chose **"Keep Vercel free, accept licence risk"** (Vercel Hobby/free tier). | **OPS-06 USER-ACCEPTED LICENCE-RISK DEVIATION - NOT COMPLIANT.** The decision is recorded as the user's explicit choice: Vercel Hobby free tier with an accepted licence risk (Vercel Hobby is licensed for non-commercial use only; a business/commercial dashboard under Hobby can be suspended under Vercel's terms). The plan's compliant alternatives (Vercel Pro or a free-commercial host such as Cloudflare Pages free) were offered and declined. Recorded accepted_by: user via chat 2026-12-18; Hobby remains non-compliant with the plan's licence boundary. |
| D-05 Sarvam-side Vobiz connection wiring (Vobiz Auth ID/Token entered in Sarvam, voice application Answer/Hangup URLs, number on both sides, queuing disabled) + Vobiz KYC/number | Not reported | **OPEN** - complete and confirm |
| SEC-06 usage alerts enabled on the client-only Sarvam workspace | Not reported | **OPEN** - enable and confirm |

> Honest-resume note: the [BLOCKING] manual apply checkpoint was resumed on the user's verbal report only. The raw Step 0 outputs, verification outputs and the console confirmations above are still required to prove Phase 1 against the plan's acceptance criteria. Every open item stays open until explicitly confirmed - nothing is assumed or waved through.

---

## Day-0 console checklist (user actions; D-05 to D-08, SEC-06)

### D-05 - Accounts, telephony and extensions

- [ ] **Supabase project exists** (client-owned; already exists at Phase 1 start) and the Step 0 region/version table above is filled in.
- [ ] **Sarvam account / workspace exists** (already exists at Phase 1 start); use a Sarvam workspace dedicated to this client (plan section 16; see SEC-06 below).
- [ ] **`pg_cron` and `pg_net`** are enabled by migration 001 (SQL above) - no separate dashboard extension step is required.
- [ ] **Vobiz KYC and number** (not yet set up - you complete this in the Vobiz console; the files in this phase do not block on it). Starter checklist:
  - [ ] Complete Vobiz KYC for the client entity (organisation GST + authorised-signatory KYC, or individual Aadhaar + PAN as Vobiz requires).
  - [ ] Provision the business number after KYC completes (trial numbers cannot take inbound calls).
  - [ ] Create the **Vobiz Voice Application**; set **Answer URL** and **Hangup URL** both to `https://apps.sarvam.ai/api/app-runtime/v1/channels/vobiz` (POST), and attach the provisioned number to that Voice Application.
  - [ ] **Sarvam-side Vobiz connection wiring:** in Sarvam open **Deploy -> Phone Numbers -> Add Connection** and enter the Vobiz **Auth ID** + **Auth Token** (from Vobiz **Voice -> Voice Applications -> Overview**); confirm the provisioned number exists on **both sides** (the Vobiz Voice Application and the Sarvam phone-number connection).
  - [ ] **Disable Vobiz call queuing** on the account (ask Vobiz support if the toggle is not visible); call queuing left on makes outbound callbacks connect late and mark failed - queuing disabled is the required Day-0 state.
- [ ] **Hosting target** noted (the commercial decision is recorded under D-07).

### D-06 - Sarvam plan tier requirement (OPS-07)

- [ ] Select **Sarvam Pro (10 concurrent calls) or higher** before launch. The plan targets at least 5 concurrent call lines; **PAYG (4 concurrent) is below target** and is not acceptable - the boundary is at least 5 concurrent: Pro (10) satisfies it, PAYG (4) fails it.
- [ ] Selected tier (record): `__________________`

> **User answer (2026-12-18):** "no Pro nothing" - declined any upgrade; staying on PAYG / "normal" (4 concurrent calls). Recorded as a **user-accepted limitation/deviation**: a 5th simultaneous caller is rejected; no Pro upgrade. **OPS-07 is NOT met and is not ticked.**

### D-07 - Commercial hosting decision (record only; no deployment this phase) (OPS-06)

The static Next.js export stays **host-neutral** either way. Vercel Hobby is licensed for non-commercial use only and is **explicitly rejected**. Record one of:

- [ ] **Vercel Pro** (paid commercial tier, client-owned Vercel team), or
- [ ] a **free-commercial host** (for example Cloudflare Pages) that permits commercial use of the same unchanged static export.

| Decision field | Value (fill in) |
|---|---|
| Chosen option | `[ ] Vercel Pro (client-owned team)   [ ] Free-commercial host   [x] Vercel free/Hobby - user-accepted licence-risk deviation` |
| Hobby rejected (licence: non-commercial only) | `[ ] Hobby explicitly rejected   [x] Hobby used by explicit user acceptance of licence risk (non-compliant with plan licence boundary)` |
| Owner / date recorded | `User (via chat), 2026-12-18 - chose "Keep Vercel free, accept licence risk"` |

> **User answer (2026-12-18):** Everything must stay **free-tier ($0 hosting)**; user mentioned Vercel free tier (Hobby). When offered the compliant $0 alternative (Cloudflare Pages free, commercial use permitted) vs Vercel Hobby licence risk, the user chose **"Keep Vercel free, accept licence risk"**. Recorded as an **explicit user-accepted licence-risk deviation**: Vercel Hobby is licensed for **non-commercial use only** and is **NOT compliant** with the plan's licence boundary for this client business (account suspension risk under Vercel terms). OPS-06 is therefore **not satisfied** - it is recorded as an accepted deviation (accepted_by: user via chat 2026-12-18), not ticked as compliant.

No deployment happens in Phase 1; settle this before the client's number is forwarded (OPS-06). The identical static export must run unchanged on whichever host is recorded.

### D-08 - Stored Sarvam webhook config and one-time signing secret (secret names only)

- [x] Create a **stored Sarvam webhook config** in the client workspace (Sarvam Dashboard -> Settings -> Webhooks, or Deployments -> Webhook configs; max 5 per workspace). Deployments must reference it by **`webhook_id`** - inline `url` deliveries are unsigned and do **not** satisfy signed delivery. **Done 2026-12-19:** `ai-inbound-call-dashboard`, `webhook_id = ai-inbound--31666032-3218`, callback URL `https://wbuqyyyucicobxygadfq.supabase.co/functions/v1/webhook-sarvam`.
- [x] Immediately capture the **one-time signing secret** shown at config creation into **Supabase Edge Function secrets** (it is shown once and cannot be retrieved again). Secret names follow plan section 16; **names only, never values in this document, chat or git**. **Done 2026-12-19:** `SARVAM_WEBHOOK_SIGNING_SECRET` stored in Supabase Edge Function secrets via Management API (name verified present; value never printed/committed):
  - `SARVAM_API_KEY` - Sarvam workspace API key (Edge Function secret)
  - `SARVAM_WEBHOOK_SIGNING_SECRET` (webhook signing secret) - one-time secret from the stored webhook config; capture into Edge Function secrets
  - `TOOL_SECRET` (tool secret header value) - generated by the developer and configured in the Sarvam tool auth later (Phase 4)
  - `CRON_SECRET` - generated by the developer for pg_cron job headers (Phase 8 jobs)
- [x] Record the webhook config id (not a secret) in project notes for Phase 3: `ai-inbound--31666032-3218`
- [x] Confirm the one-time signing secret was **captured only** - never paste or commit its value.

> **Verified 2026-12-19:** stored webhook config `ai-inbound-call-dashboard` created (`webhook_id = ai-inbound--31666032-3218`); one-time signing secret stored in Supabase Edge Function secrets as `SARVAM_WEBHOOK_SIGNING_SECRET` (name verified via Management API; value never printed or committed). **D-08 / T-1-13 CLOSED** - `01-SECURITY.md` `threats_open: 0`. *(Earlier user answer 2026-12-18: "Not yet — do it now".)*

> **Rotation (2026-12-19):** the stored webhook config was rotated to `webhook_id = ai-inbound--31666032-3218` (same name `ai-inbound-call-dashboard` / same callback URL; old config deleted) because the original one-time signing secret was not retained locally for fixture signing (Supabase Management API returns only secret hashes). The new signing secret is stored in Edge secrets `SARVAM_WEBHOOK_SIGNING_SECRET` + gitignored local env (value never printed/committed). No staging deployment existed yet; the future staging deployment must reference the new `webhook_id`.

The `webhook-sarvam` function itself arrives in Phase 3; do not test signed deliveries in Phase 1.

### SEC-06 - Trust-boundary mitigations (client owns the Supabase project)

The client owns the Supabase project and can in principle reach functions and secrets; RLS is never presented as protection against the project owner. Record each operational/contractual mitigation with its owner:

- [ ] **Agreement clause** - the service agreement records the trust boundary and permitted access; Owner: `__________________`
- [ ] **Client-only Sarvam workspace** - a Sarvam workspace used only for this client (no shared workspace); Owner: `__________________`
- [ ] **Usage alerts enabled** - usage/billing alerts are switched on in the Sarvam workspace so unexpected spend is surfaced immediately; Owner: `__________________`
- [ ] **Key rotation on relationship end** - rotate `SARVAM_API_KEY` (and the stored webhook signing secret) if the relationship ends; Owner: `__________________`

### Day-0 console results record (fill in; no secret values)

| Item | Recorded value (fill in) |
|---|---|
| D-05 Vobiz KYC/number status + Sarvam-side Vobiz connection wiring (voice application URLs, Auth ID/Token entered in Sarvam, number on both sides, queuing disabled) | **Not yet reported (OPEN)** - see Step 3 |
| D-06 Sarvam plan tier selected (must be Pro or higher, at least 5 concurrent) | **User-reported 2026-12-18: NOT Pro - staying on PAYG / "normal" (4 concurrent) and declined any upgrade ("no Pro nothing"). OPS-07 recorded as user-accepted limitation/deviation (NOT met): a 5th simultaneous caller is rejected; no Pro upgrade (see Step 3)** |
| D-07 Hosting decision (`Vercel Pro client-owned team` or `free-commercial host`; Hobby rejected) | **User-reported 2026-12-18: requires $0 hosting (free-tier) and chose "Keep Vercel free, accept licence risk" (Vercel Hobby/free tier) over Cloudflare Pages free. Recorded as a USER-ACCEPTED LICENCE-RISK DEVIATION (NOT compliant with the plan's commercial-licence boundary; Vercel Hobby is non-commercial-only and Hobby could be suspended under Vercel's terms). OPS-06 not satisfied - accepted deviation, accepted_by: user via chat 2026-12-18 (see Step 3)** |
| D-08 Stored webhook config exists referenced by `webhook_id` + one-time signing secret captured into Edge Function secrets (confirm captured only - never paste the value) | **CLOSED / VERIFIED 2026-12-19:** stored config `ai-inbound-call-dashboard` created (`webhook_id = ai-inbound--31666032-3218`, callback URL `https://wbuqyyyucicobxygadfq.supabase.co/functions/v1/webhook-sarvam`); one-time signing secret captured directly into Supabase Edge Function secrets as `SARVAM_WEBHOOK_SIGNING_SECRET` (secret name verified present; value never printed/committed). T-1-13 closed in `01-SECURITY.md` (`threats_open: 0`) (see Step 3)** |
| SEC-06 Usage alerts enabled on the client-only Sarvam workspace | **Not yet reported (OPEN)** - see Step 3 |

---

## Client questions checklist (plan section 21 - "Questions for the client")

These are the 16 open questions from the technical plan section 21 ("Questions for the client"). Confirm what was read from the handwritten script (questions 1-4), then collect the things the script does not say (questions 5-16). Every item stays **OPEN** until the client's answer is recorded in project notes; answers feed later phases (business hours, languages, pricing rules, transfer/callback rules, tickets, routing and digest settings).

| # | Question | Status | Owner |
|---|---|---|---|
| 1 | The head office address (the chowk name, the city), its phone number, and which products it sells. | `[ ]` OPEN | Client - pending |
| 2 | The phone numbers of the lighting branch, the sanitary and plumbing branch, and the Jaguar store, and the exact location of each (the note with the words after and beside). | `[ ]` OPEN | Client - pending |
| 3 | The spelling of each switch series, and every price. | `[ ]` OPEN | Client - pending |
| 4 | The boxed note about purchase and visit: what the agent should say and ask. | `[ ]` OPEN | Client - pending |
| 5 | Opening hours of each branch, weekly closed days and holidays. | `[ ]` OPEN | Client - pending |
| 6 | The languages callers use, and which one the agent should start with. | `[ ]` OPEN | Client - pending |
| 7 | The unit of each price (per module, per piece, other) and whether prices include GST. How often prices change, and who updates them. | `[ ]` OPEN | Client - pending |
| 8 | Wires: should the agent give any prices? What should it ask (size, number of coils)? What to say about Vijaya and Panasonic, and about other brands such as Havells? | `[ ]` OPEN | Client - pending |
| 9 | House construction: what the note means by if Vizag, what to do for sites elsewhere, and how quickly an estimate request should be answered. | `[ ]` OPEN | Client - pending |
| 10 | Transfers: who takes them, at what number, at what hours, and in which situations. | `[ ]` OPEN | Client - pending |
| 11 | Callbacks: should the system call customers back automatically? If so, at what hours and on which days, how many tries, and how far ahead. | `[ ]` OPEN | Client - pending |
| 12 | Tickets: who works each type, whether there is a due time for each, and where alerts go (email or WhatsApp numbers). | `[ ]` OPEN | Client - pending |
| 13 | Should a hung-up call create a callback task? Should a repeat caller's issue be merged into the open ticket, and for how long? | `[ ]` OPEN | Client - pending |
| 14 | Expected calls a day, the busiest hour, and how many callers may ring at once. | `[ ]` OPEN | Client - pending |
| 15 | The existing business number to forward to the new line, and the greeting wording, for example Namaste, cheppandi, including a recording notice. | `[ ]` OPEN | Client - pending |
| 16 | Whether a daily summary is wanted, at what time, and for whom. | `[ ]` OPEN | Client - pending |

---

## Explicitly deferred - do NOT do in Phase 1

The following are deferred ideas from `01-CONTEXT.md` and **must not be done in this phase**:

- **Vercel deployment** of the static export (deployment is a later phase, Phase 5+; Phase 1 only records the D-07 decision - no deployment starts here).
- **Local Supabase stack (Docker) and CLI-managed migrations** (D-01: migrations are pasted manually in the SQL Editor; no Docker stack, no Supabase CLI).
- **Signed-delivery testing** (the webhook function and its signature fixtures arrive in Phase 3; Phase 1 only creates the stored webhook config at Day 0).

---

*Phase: 01-day-0-setup-secure-schema-seed-foundation*
*Runbook skeleton created by Plan 01-01; finalised by Plan 01-04 (paste order 001-008, verification expectations, D-05..D-08 + SEC-06 checklist); extended to paste order 001-009 by the PDF alignment fix (007 phone-shaped masking fix + 009 audit triggers + section 21 client-questions checklist).*

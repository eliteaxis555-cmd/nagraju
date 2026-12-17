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

| Item | Query / source | Recorded value (fill in) |
|---|---|---|
| Project region | Dashboard -> Project Settings -> General | `__________________` (must be `ap-south-1`) |
| `server_version` | `select current_setting('server_version');` | `__________________` |
| `pgcrypto` `extversion` | `select extversion from pg_extension where extname = 'pgcrypto';` | `__________________` |
| `pg_cron` `extversion` | `select extversion from pg_extension where extname = 'pg_cron';` | `__________________` |
| `pg_net` `extversion` | `select extversion from pg_extension where extname = 'pg_net';` | `__________________` |

> Note: `pg_cron` and `pg_net` are enabled by migration 001 with `create extension if not exists ... with schema extensions` (D-05), not by a dashboard step. If their rows are empty at Step 0, re-run the `pg_extension` query after Step 1 and fill in `extversion`.

---

## Step 1 - Paste order: numbered migrations (D-01, D-02)

Paste each file into **Supabase Dashboard -> SQL Editor** in the order below and run it. Each file is self-contained and re-runnable. Wait for "Success" before moving to the next row.

| Order | Migration file | What it creates | Expected result |
|---|---|---|---|
| 1 | `supabase/migrations/001_extensions_and_types.sql` | `pgcrypto`, `pg_cron`, `pg_net` in schema `extensions`; six section-5 enum types (`user_role`, `score_band`, `ticket_status`, `ticket_priority`, `followup_kind`, `followup_status`) | `Success. No rows returned` (re-running also succeeds with NOTICEs only) |
| 2 | `supabase/migrations/002_core_identity.sql` | `profiles`, `settings` (single-row guard), `contacts` with CALLER-03 fields + `visit_planned`/`last_event_at`; `current_profile_role()` / `is_active_user()`; RLS enabled on all three tables with anon/authenticated privileges revoked | `Success. No rows returned` (re-running also succeeds with NOTICEs only) |

Plans 01-02 through 01-04 **append** their migration rows (3+) below this table; do not renumber existing rows. The verification SQL file in the next step is **not a migration** and must **never** be added to this paste order.

---

## Step 2 - Run the verification snippets (D-02, D-03)

After pasting rows 1-2, open `supabase/tests/phase1_verification.sql` in **SQL Editor**, paste the whole file and run it. Everything is wrapped in `BEGIN ... ROLLBACK;` and changes no data. Each snippet is preceded by its expected output; fill in the result column below.

| Verification snippet | Expected output | Your result (fill in) |
|---|---|---|
| 1. Extensions present in schema `extensions` | 3 rows: `pgcrypto`, `pg_cron`, `pg_net` | `__________` |
| 2. Six section-5 enum types present in `public` | 6 rows with the section-5 labels | `__________` |
| 3. Core tables present | 3 rows: `contacts`, `profiles`, `settings` | `__________` |
| 4. RLS enabled on all three core tables | 3 rows, all `relrowsecurity = true` | `__________` |
| 5. anon/authenticated privileges revoked (D-13) | 6 rows, every `can_*` column `false` | `__________` |
| 6. `contacts` carries CALLER-03 + `visit_planned`/`last_event_at` | 23 rows; `score` default `0`; `band` nullable; `visit_planned` NOT NULL default `false` | `__________` |
| 7. Helpers are SECURITY DEFINER with pinned empty `search_path` | 2 rows, `prosecdef = true`, `proconfig` shows the pinned `search_path` | `__________` |
| 8. Helper smoke with no profile (`auth.uid()` is NULL) | 1 row: `role = NULL`, `active = false`; no error raised | `__________` |

Later plans append further snippets to `supabase/tests/phase1_verification.sql` (the role-simulated `profiles`/`contacts` read proving no recursive-RLS error arrives with the 006 policies in Plan 01-03).

---

## Day-0 console checklist (user actions; D-05 to D-08)

### D-05 - Accounts, telephony and extensions

- [ ] **Supabase project exists** (client-owned) and Step 0 region/version table above is filled in.
- [ ] **Sarvam account / workspace exists**; use a Sarvam workspace dedicated to this client (plan section 16).
- [ ] **Vobiz KYC and number** (not yet set up - you complete this in the Vobiz console; the files in this phase do not block on it). Starter checklist:
  - [ ] Complete Vobiz KYC for the client entity (organisation GST + authorised-signatory KYC, or individual Aadhaar + PAN as Vobiz requires).
  - [ ] Provision the business number after KYC completes (trial numbers cannot take inbound calls).
  - [ ] Create the Vobiz Voice Application; set **Answer URL** and **Hangup URL** both to `https://apps.sarvam.ai/api/app-runtime/v1/channels/vobiz` (POST) and attach the number.
  - [ ] Add the Vobiz Auth ID + Auth Token as a connection in Sarvam (Deploy -> Phone Numbers -> Add Connection).
  - [ ] Ask Vobiz support to **disable call queuing** on the account (otherwise outbound callbacks connect late and mark failed).
- [ ] **Hosting target** noted (the commercial decision is recorded under D-07).
- [ ] **`pg_cron` and `pg_net`** are enabled by migration 001 (SQL above) - no separate dashboard extension step is required.

### D-06 - Sarvam plan tier requirement

- [ ] Select **Sarvam Pro (10 concurrent calls) or higher** before launch. The plan targets at least 5 concurrent call lines; **PAYG (4 concurrent) is below target** and is not acceptable for launch.
- [ ] Selected tier (record): `__________________`

### D-07 - Commercial hosting decision (record only; no deployment this phase)

The static Next.js export is **host-neutral** either way. Vercel Hobby is licensed for non-commercial use only, so the decision is between:

- [ ] **Vercel Pro** (paid commercial tier), or
- [ ] a **free-commercial host** (for example Cloudflare Pages) that permits commercial use.

| Decision field | Value (fill in) |
|---|---|
| Chosen option | `[ ] Vercel Pro   [ ] Free-commercial host` |
| Owner / date recorded | `__________________` |

No deployment happens in Phase 1; settle this before the client's number is forwarded (OPS-06).

### D-08 - Stored Sarvam webhook config and one-time signing secret (secret names only)

- [ ] Create a **stored Sarvam webhook config** in the client workspace. Deployments must reference it by **`webhook_id`** - inline `url` deliveries are unsigned.
- [ ] Immediately capture the **one-time signing secret** shown at config creation into **Supabase Edge Function secrets** (it is shown once and cannot be retrieved again). Secret names follow plan section 16; **names only, never values in this document or git**:
  - `SARVAM_API_KEY`
  - webhook signing secret
  - tool secret header value
  - `CRON_SECRET`
- [ ] Record the webhook config id (not a secret) in project notes for Phase 3: `__________________`

The `webhook-sarvam` function itself arrives in Phase 3; do not test signed deliveries in Phase 1.

---

## Explicitly deferred - do NOT do in Phase 1

The following are deferred ideas from `01-CONTEXT.md` and **must not be done in this phase**:

- **Vercel deployment** of the static export (deployment is a later phase; Phase 1 only records the D-07 decision).
- **Local Supabase stack (Docker) and CLI-managed migrations** (D-01: migrations are pasted manually in the SQL Editor).
- **Signed-delivery testing** (the webhook function and its signature fixtures arrive in Phase 3; Phase 1 only creates the stored webhook config at Day 0).

---

*Phase: 01-day-0-setup-secure-schema-seed-foundation*
*Runbook skeleton created by Plan 01-01; Plans 01-02 through 01-04 extend this file in place.*

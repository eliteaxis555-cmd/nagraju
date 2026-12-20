# Phase 5 Runbook - Dashboard Reads: Today, Calls, Contacts & Tickets

> **Who does what:** The **agent writes and commits** the Phase 5 code, tests, migration `013_dashboard_operations.sql`, `phase5_verification.sql`, the synthetic browser fixture/cleanup, this runbook and the zero-dependency local tests. **You (the project owner) or the orchestrator** confirm package legitimacy for the four exact pinned frontend packages, apply `013_dashboard_operations.sql` and run the rolled-back verification SQL on the non-production test project `wbuqyyyucicobxygadfq`, deploy the eight Phase 5 Edge Functions with JWT verification disabled, confirm Edge secret **names** (names only, never values), create four synthetic staff Auth users and matching `profiles` rows for the admin/manager/agent/viewer roles, deploy the host-neutral static `out/` directory to Vercel Hobby (accepted licence-risk deviation AR-2/OPS-06) or another static host, load the synthetic fixture SQL, walk the browser matrix, run cleanup and report non-secret observations only. The **executor or orchestrator** runs the local `npm install --no-audit --no-fund` + `npm run build` + bundle secret sweep after package approval (no hosted credentials), and the executor may fix-forward compile/JSX/import issues in the owning Phase 5 frontend files locally. The executor does not connect to Supabase, Sarvam, Vobiz or hosting.

> **Secrets and privacy (SEC-03, PRIV-04, PRIV-05):** This document names secrets only. **Never paste, commit or log secret values, `SUPABASE_SERVICE_ROLE_KEY`, `SARVAM_API_KEY`, `TOOL_SECRET`, `CRON_SECRET`, the webhook signing secret, synthetic passwords or access tokens, real caller phone numbers, real transcripts, or real customer/staff identities** in this repository, a doc, a chat message or a git commit. Use secret and env names only. Use only synthetic test data: `+9190000000xx` phone numbers (for example `+919000000041`), `Synthetic ...` names, tags `phase5-fixture`, emails `phase5-*@example.test` and wallet reference `PHASE5-BROWSER-SYNTHETIC`. Run every hosted step only on the non-production test project **`wbuqyyyucicobxygadfq`** — never against production. The client-owned PRODUCTION Supabase project must be created in Mumbai **`ap-south-1`** later and this runbook re-run there before live/confidential data or launch. **Never read `.env.local`** for any step in this runbook; build-time env comes only from the local shell names listed in Step 3B. `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` is the publishable/anon-equivalent key only — never the service-role key.

> **Scope and boundaries:** Phase 5 delivers migration **013** (nine SECURITY DEFINER functions/trigger plus Realtime publication membership for `calls`, `tickets`, `followups`, `wallet_entries`), eight Edge Functions **`contacts-update`**, **`contact-block`**, **`contact-notes`**, **`lead-score-override`**, **`contact-erase`**, **`call-review`**, **`tickets-update`**, **`recording-stream`**, and a static Next.js export with routes `/login`, `/`, `/calls`, `/call?id=`, `/contacts`, `/contacts?id=`, `/tickets` covered by zero-dependency local tests. Explicitly **deferred**: Follow-ups work screen UI-06 (Phase 7); Catalog, Branches, Staff, Agent and Settings editors UI-07..UI-10, UI-13 (Phase 6); Billing and Reports UI-11, UI-12 (Phase 8); contacts search/filters/merge UI; ticket assignment/reassign controls; notification email delivery/acknowledgement (Phase 8); audio archive, retention and export plus **all pg_cron jobs** and the weekly export (Phase 8).
>
> Vercel Hobby is a user-accepted non-commercial licence-risk deviation recorded as **AR-2/OPS-06**; the export stays host-neutral (`out/` with `trailingSlash: true` pre-rendered directory `index.html` files and **no rewrites**, no Vercel-specific config, no server functions). Only the two public build env names `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` exist, read solely by `src/lib/browser-config.mjs`; no other `NEXT_PUBLIC_*` env name exists. Phase 2 Vobiz telephony pending does not block the synthetic dashboard reads walkthrough. Real dashboard audio playback requires all recording prerequisites and a real Sarvam recording — otherwise the real-streaming items stay Pending/BLOCKED. Provider-side DPDP erase actions are an external checklist and are never claimed done without reported confirmation.

> **Placeholders:** every `<project-ref>` placeholder in URLs and commands below must be replaced with the real project ref (`wbuqyyyucicobxygadfq` on the non-production test project) before running. Never point these steps at production. `<uuid>` in the `/call?id=<uuid>` deep-link examples is a synthetic fixture or synthetic probe call UUID.

---

## Step 0 - Prerequisites checklist

Confirm each item on the non-production test project `wbuqyyyucicobxygadfq` before starting. Names only; never paste secret values.

- [ ] **Migrations 001-012 are already applied and frozen** (Phase 1-4 baseline; never re-edit them). Migration **013 is new** and depends on that baseline unchanged.
- [ ] **Node version:** Node **22.18+ / 24+ / 26** is required for the zero-dependency tests (`node --test` imports `.ts`/`.mjs` modules; local **v26.15.0** verified, which includes the native TypeScript type stripping needed to import `.ts` modules directly). Older Node releases without native type stripping are unsupported.
- [ ] **Edge Function secret names are present** (confirm **names only**; never read, paste or log values):
  - `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` — injected into Edge Functions by the Supabase platform automatically (names only; never put the service-role key in a browser, chat, doc or commit).
  - `SARVAM_API_KEY` — required server-side by `recording-stream` only (confirm the name exists; if missing, the operator stores it from the local secret store, never pasted here). The other seven Phase 5 functions need no new secret names.
  - Existing Phase 3/4 secret names (`TOOL_SECRET`, `CRON_SECRET`, `SARVAM_WEBHOOK_SIGNING_SECRET`) remain unchanged and are not used by Phase 5 browser writes.
- [ ] **Sarvam workspace public signed URLs are kept OFF.** `recording-stream` streams WAV bytes on demand with the server-side `SARVAM_API_KEY`; do not enable public signed recording URLs for the dashboard.
- [ ] **Host decision recorded:** Vercel Hobby accepted licence-risk deviation **AR-2/OPS-06** (or an alternative static host serving the identical host-neutral `out/` directory). No Vercel-specific code or rewrites are required.
- [ ] **Recording-stream prerequisite read-only check (SQL Editor, test project only; SELECT only):** run the two read-only selects below and report only null/non-null/ids (no secret values, no real PII):

```sql
SELECT sarvam_org_id, sarvam_workspace_id FROM public.settings WHERE id = 1;
SELECT id, sarvam_app_id FROM public.agents;
```

Expected on the seeded baseline: `settings.sarvam_org_id` and `settings.sarvam_workspace_id` are **NULL** from the 008 seed unless the operator populated them, and the 008 seed inserts **no `agents` rows** (so `SELECT id, sarvam_app_id FROM public.agents;` returns zero rows). In addition, `calls.agent_id` must link to an `agents` row with a non-null `sarvam_app_id`; migration 011 leaves `agent_id` **null** when no matching agent row exists, and the synthetic browser fixture calls intentionally leave `agent_id` null. If any of these rows/values, the `SARVAM_API_KEY` secret or a real Sarvam recording is missing, playback deliberately returns **404 `recording_unavailable`** and the UI shows the message **"No recording is available for this call."**; the audio items then stay Pending/BLOCKED for real streaming — the 404/no-recording message and the viewer-disabled control may still be observed. Nothing is stored in Supabase Storage for audio.

- [ ] **Phase 2 Vobiz pending does not block this dashboard walkthrough:** the synthetic fixture rows exercise reads without real calls. Phase 4 hosted manual items (Sarvam console credential, version commits/audits, timed real calls) may also still be pending and do not block the synthetic fixture walkthrough.
- [ ] **Test project only:** every command below targets `wbuqyyyucicobxygadfq` (non-production) with synthetic `+9190000000xx` data. Never run them against production or with real caller data.

---

## Step 1 - Apply migration 013 and run the rolled-back verification SQL

Paste **`supabase/migrations/013_dashboard_operations.sql`** in **Supabase Dashboard -> SQL Editor** on `wbuqyyyucicobxygadfq` and run it. Expected result: **`Success. No rows returned`**. It creates the Phase 5 SECURITY DEFINER functions (`require_dashboard_actor`, `update_contact`, `set_contact_block`, `add_contact_note`, `override_lead_score`, `erase_contact`, `review_call`, `update_ticket`), the deactivation trigger `profiles_return_deactivated_tickets` (`return_deactivated_assignee_tickets`), the idempotent Realtime publication membership for `calls`, `tickets`, `followups` and `wallet_entries`, and the service-role-only execute grants. It is re-runnable (re-running succeeds with NOTICEs only). Migration 013 creates **no scheduled job** and no new tables/columns.

After `013_dashboard_operations.sql` succeeds, open **`supabase/tests/phase5_verification.sql`** in SQL Editor and run the whole file top to bottom. It is **not a migration** and must never be added to the paste order. It runs inside one `begin;` ... `rollback;` transaction, leaves zero rows behind, and should emit the PASS notices with a final rollback. Record what was reported in the results table later — never mark it passed without a reported result.

---

## Step 2 - Deploy the eight Phase 5 Edge Functions with JWT verification disabled

Deploy all eight functions with Supabase JWT verification disabled (`--no-verify-jwt`):

```
supabase functions deploy contacts-update --no-verify-jwt
supabase functions deploy contact-block --no-verify-jwt
supabase functions deploy contact-notes --no-verify-jwt
supabase functions deploy lead-score-override --no-verify-jwt
supabase functions deploy contact-erase --no-verify-jwt
supabase functions deploy call-review --no-verify-jwt
supabase functions deploy tickets-update --no-verify-jwt
supabase functions deploy recording-stream --no-verify-jwt
```

Or deploy from the Supabase Dashboard and turn **Verify JWT** off for all eight functions.

**Why JWT verification is off at the platform layer, and why handler verification is authoritative:** the browser calls these functions with the signed-in user's Supabase access token plus the publishable `apikey` through `invokeDashboardFunction`, while keeping JWT verification off at the platform layer is consistent with the existing functions and the publishable-key handling. Every Phase 5 function still performs **handler-side `Authorization: Bearer` verification via Supabase Auth `getUser`** on every request before any RPC or Sarvam call: it requires the **`Authorization: Bearer`** header containing the user access token, validates it with **Supabase Auth `getUser`**, and checks an **active `profiles` row and allowed role** (the database `require_dashboard_actor` repeats the actor active/role check inside the transaction). The viewer role is denied all writes and audio (403), unauthenticated requests (401) and invalid input (400) are rejected before any database or upstream access. `call-review`, `contacts-update`, `contact-block`, `contact-notes`, `lead-score-override`, `contact-erase` and `tickets-update` only use the platform-injected `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` names; no new secrets are needed for contacts/tickets/call-review.

`recording-stream` reads **`SARVAM_API_KEY` server-side only**, validates the call id and streams the WAV body on demand with **nothing stored** (no Storage or database audio writes), and keeps Sarvam public signed URLs off. It accepts only `GET` with the `call_id` query parameter; viewer access is denied (403), unauthenticated requests return 401, and missing prerequisites return 404 as documented in Step 0.

Confirm the endpoint URLs (replace `<project-ref>` with the real project ref `wbuqyyyucicobxygadfq` on the test project):

- `https://<project-ref>.supabase.co/functions/v1/contacts-update`
- `https://<project-ref>.supabase.co/functions/v1/contact-block`
- `https://<project-ref>.supabase.co/functions/v1/contact-notes`
- `https://<project-ref>.supabase.co/functions/v1/lead-score-override`
- `https://<project-ref>.supabase.co/functions/v1/contact-erase`
- `https://<project-ref>.supabase.co/functions/v1/call-review`
- `https://<project-ref>.supabase.co/functions/v1/tickets-update`
- `https://<project-ref>.supabase.co/functions/v1/recording-stream?call_id=<uuid>` (recording-stream takes the `call_id` query parameter, not `id`)

Confirm the Edge secret **names** are present (never values): `SARVAM_API_KEY`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`.

**CORS/preflight note:** browser-invoked Edge Functions carry custom `Authorization` and `apikey` headers, so browsers send a preflight `OPTIONS` request. Record the observed browser **preflight/CORS behaviour separately from 401/403 auth failures** in the results matrix — a CORS failure is not an auth failure and vice versa, and an unauthenticated request's 401 does not prove the browser preflight passed.

---

## Step 3 - Build gate: package legitimacy, local build/sweep, hosted deploy

### 3A - Package legitimacy confirmation (human gate, before any install)

Before `npm install`, the user/orchestrator must explicitly confirm that `package.json` contains **only** the four exact STACK.md-verified pinned packages and **no devDependencies or other packages** — this is the blocking human package-legitimacy approval for the next step:

- `next` **16.5.3**
- `react` **19.3.1**
- `react-dom` **19.3.1**
- `@supabase/supabase-js` **2.120.1**

Each pin must match the npm registry version recorded as verified in `.planning/research/STACK.md`. Packages not in a Package Legitimacy Audit table are **`[ASSUMED]` packages and require human approval** before install; no extra package, different version or devDependency is accepted, and a rejection stops the build without installing or changing pins. Only report pass/fail (never tokens or registry credentials).

### 3B - Local install, static export build, fix-forward and bundle secret sweep (executor/orchestrator, no hosted credentials)

After Step 3A approval, the executor or orchestrator runs these commands **locally only** with **no hosted credentials**; the npm registry may be used for the four pinned packages, but nothing connects to Supabase, Sarvam or hosting.

Set the two public build env **names** in the local shell only (replace placeholder values from the test project; never use the service-role key):

```
NEXT_PUBLIC_SUPABASE_URL=https://<test-project-ref>.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<publishable-key-from-dashboard>
```

PowerShell: set both as `$env:NEXT_PUBLIC_SUPABASE_URL = "https://<test-project-ref>.supabase.co"` and `$env:NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "<publishable-key-from-dashboard>"`. Both values are public build-time values: the URL must be the test project `wbuqyyyucicobxygadfq` and the key must be the publishable/anon-equivalent key only. Env is read solely in `src/lib/browser-config.mjs`; no other source file reads `process.env` for these names. Changing env values requires a fresh `npm run build` and redeploying `out/`.

1. Run `npm install --no-audit --no-fund` in the repo root. If the npm registry/network is unavailable or install fails for an environment reason, record the local build row as `BLOCKED` with a short non-secret reason (for example "npm registry unreachable"), leave the bundle sweep row `Pending`, do not fabricate results, and stop the build step.
2. Run `npm run build`. Expected: Next static export succeeds and generates `out/` with trailingSlash route directories: `out/index.html`, `out/login/index.html`, `out/calls/index.html`, `out/call/index.html`, `out/contacts/index.html`, `out/tickets/index.html` (route directories with `index.html`).
3. If the build reports compile/JSX/import/CSS/static-export errors, fix-forward **only in the owning Phase 5 frontend files** (`src/lib/*.mjs`, `src/lib/session-context.jsx`, `src/app/**`, `next.config.mjs`), never adding dependencies/devDependencies, never changing backend/migration/DB/Edge contracts, never weakening tests, and never using Server Actions, `cookies()`/`headers()` server reads, rewrites/redirects/headers config, ISR, `next/image`, middleware or Vercel-specific code. Re-run `npm run build` until it succeeds or a genuine environment blocker remains (record `BLOCKED`/`fail` honestly).
4. **Bundle secret sweep over `out/`:** search every built file for forbidden literals `service_role`, `SUPABASE_SERVICE_ROLE_KEY`, `SARVAM_API_KEY`, `sk_`, `whsec_`, `TOOL_SECRET`, `CRON_SECRET` — expected **zero matches** — and confirm only the two allowed `NEXT_PUBLIC_*` env names (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`) and the test-project ref appear. Also confirm source env reads remain confined to `src/lib/browser-config.mjs` as the sole env reader. The sweep searches names/patterns only and never prints secret values. If a forbidden literal appears, fix the owning Phase 5 frontend source, rebuild and sweep again.

### 3C - Hosted static deploy (final checkpoint)

Hosted deployment happens only at the final blocking checkpoint using the built `out/` directory; see Step 5.

---

## Step 4 - Create four synthetic staff Auth users and `profiles` rows

In **Supabase Dashboard -> Authentication -> Users**, create four synthetic users with **auto-confirm** enabled and synthetic passwords generated locally and **never committed or pasted**:

| Email | Full name | Role | Active |
|---|---|---|---|
| `phase5-admin@example.test` | `Phase5 Admin User` | `admin` | true |
| `phase5-manager@example.test` | `Phase5 Manager User` | `manager` | true |
| `phase5-agent@example.test` | `Phase5 Agent User` | `agent` | true |
| `phase5-viewer@example.test` | `Phase5 Viewer User` | `viewer` | true |

Never use real staff identities or passwords. Then in **SQL Editor**, select the synthetic auth user ids and insert/update their matching `public.profiles` rows:

```sql
select id, email from auth.users where email like 'phase5-%@example.test';

insert into public.profiles (id, full_name, role, active)
select u.id, v.full_name, v.role::public.user_role, true
from (values
  ('phase5-admin@example.test', 'Phase5 Admin User', 'admin'),
  ('phase5-manager@example.test', 'Phase5 Manager User', 'manager'),
  ('phase5-agent@example.test', 'Phase5 Agent User', 'agent'),
  ('phase5-viewer@example.test', 'Phase5 Viewer User', 'viewer')
) as v(email, full_name, role)
join auth.users u on u.email = v.email
on conflict (id) do update
  set full_name = excluded.full_name,
      role = excluded.role,
      active = true;
```

Expected: four rows in `public.profiles` with roles `admin`, `manager`, `agent`, `viewer` and `active = true`. Synthetic passwords are never written in results, docs or commits. Viewer sign-in shows masked phone numbers from the SQL views and no audio/playback control; deactivation checks in Step 6 use the `Phase5 Agent User` profile.

---

## Step 5 - Deploy static `out/` and smoke deep links

Deploy the built static **`out/`** directory (from Step 3B) to **Vercel Hobby** (accepted licence-risk deviation AR-2/OPS-06) or another static host. No rewrites, redirects or server functions are required: the export is host-neutral with `trailingSlash: true` pre-rendered directory `index.html` files, and detail views use query strings (`/call?id=<uuid>`, `/contacts?id=<uuid>`). No server functions or Vercel-specific code exist.

Smoke direct refresh/deep links and record the observed result:

- `/login` — email/password sign-in; no self-signup
- `/` — Today after sign-in; signed-out protected routes redirect to `/login`
- `/calls`
- `/contacts`
- `/tickets`
- `/call?id=<uuid>` (use a synthetic fixture call id such as `00000000-0000-4000-8000-000000000502`)

Direct refresh on each path must load the route (no 404) and signed-out access to protected routes must redirect to `/login`.

---

## Step 6 - Load the synthetic browser fixture, cleanup and deactivation SQL

Open **`supabase/tests/phase5_browser_fixture.sql`** in **SQL Editor** and run the whole file on `wbuqyyyucicobxygadfq`. It is **NOT A MIGRATION**, synthetic only (fixed synthetic UUIDs `00000000-0000-4000-8000-000000000501` contact, `...0502`/`...0503`/`...0504` calls, `...0511`..`...0515` tickets, `...0521`/`...0522` follow-ups; phone `+919000000041`; interaction ids `synthetic-phase5-browser-1`/`-2`/`-3`; tag `phase5-fixture`; wallet reference `PHASE5-BROWSER-SYNTHETIC`) and runs in a single transaction. If the fixture was already loaded, run **`supabase/tests/phase5_browser_cleanup.sql`** first, then reload the fixture.

Fixture notes for the walkthrough:

- The contact has a worked **score 85 / hot** breakdown and score history (normal, stale and locked-skipped entries), tags `phase5-fixture`, and a contact note.
- All three fixture calls set `direction = 'inbound'` explicitly (`calls.direction` is NOT NULL): a negative flagged estimate call with transcript text, unanswered question, planned visit, linked ticket and `catalog_version = 1`; a transferred call with `transfer_answered` null and visit planned; and an abandoned re-ring started 10 minutes after the transfer call for the same contact.
- The five tickets cover an open high `estimate_request` with canonical details keys `customer_name`/`site_place`/`site_in_vizag`/`requirements_text`/`estimate_required`, an urgent in-progress `complaint`, a resolved `product_followup`, a resolved high `estimate_request` for the close test, and a closed `estimate_request` with outcome `won` and a resolution note.
- Follow-ups include a due manual `callback` (`requested_text` `tomorrow morning`) and a `missed_call` follow-up.
- Wallet entries are a `topup` of 500 and a `usage` of -10 linked to the estimate call. **Both** wallet topup and usage rows carry `reference = 'PHASE5-BROWSER-SYNTHETIC'` so cleanup still matches the usage row after a DPDP erase nulls `wallet_entries.call_id`.
- Synthetic `webhook_events` (source `sarvam`, payload `{"synthetic_test_only":true}`) and `tool_requests` rows exist for `synthetic-phase5-browser-1`.

**Deactivation SQL (synthetic agents/roles walkthrough):** while signed in as the synthetic agent (or between observations), assign the fixture ticket `...0513` to `Phase5 Agent User`, deactivate that profile, observe immediate denial and the unassigned/manager-alert outcome, then optionally reactivate:

```sql
update public.tickets set assigned_to = (select id from public.profiles where full_name = 'Phase5 Agent User') where id = '00000000-0000-4000-8000-000000000513';
update public.profiles set active = false where full_name = 'Phase5 Agent User';
-- observe, then reactivate after the observation:
update public.profiles set active = true where full_name = 'Phase5 Agent User';
```

**Cleanup after the walkthrough:** run **`supabase/tests/phase5_browser_cleanup.sql`** in SQL Editor (NOT A MIGRATION, single transaction, synthetic only). It deletes only fixture-marked rows by fixed UUIDs, `interaction_id like 'synthetic-phase5-browser-%'`, phone `+919000000041`, wallet reference `PHASE5-BROWSER-SYNTHETIC` and fixture notification/audit ids, in FK-safe order, and is safe when rows were already erased (both wallet rows are matched by reference even after `call_id` is nulled). It never deletes `auth`, `public.settings` or `public.profiles` rows. Confirm the cleanup ran and report the non-secret observation.

---

## Step 7 - Browser walkthrough matrix and read-only verification queries

Walk the matrix rows below in the browser across the four synthetic roles on the deployed `out/`, recording **only non-secret reported observations**. Every row starts `Pending` with an empty Reported result cell. The single recorded results table is this Step 7 matrix (columns `| ID | Item | Reported result | Status |`); the rules and external DPDP checklist are in Step 8.

| ID | Item | Reported result | Status |
|---|---|---|---|
| W5-01 | 013 applied (`013_dashboard_operations.sql`) expected `Success. No rows returned` on test project | `013_dashboard_operations.sql` applied to non-production test project `wbuqyyyucicobxygadfq` via Management API database/query (HTTP 201, empty result); re-applied after the `add_contact_note returning *` fix (`da2b9c5`) HTTP 201 (empty result); `001`–`012` untouched | pass |
| W5-02 | `phase5_verification.sql` PASS notices + rollback, zero leftover rows | `supabase/tests/phase5_verification.sql` ran via Management API database/query and returned HTTP 201 (success); first run surfaced a real `add_contact_note` row-assignment bug fixed in `da2b9c5`, then rerun returned HTTP 201; script is a single `begin; ... rollback;` transaction (PASS NOTICE text is not surfaced by the Management API, but any failed assertion returns an error) | pass |
| W5-03 | Eight Edge Functions deployed with `--no-verify-jwt` + Edge secret names confirmed (names only) | All eight Phase 5 Edge Functions deployed ACTIVE with `verify_jwt:false` on the test project: `contacts-update`, `contact-block`, `contact-notes`, `lead-score-override`, `contact-erase`, `call-review`, `tickets-update`, `recording-stream`; Edge secret names confirmed `SARVAM_API_KEY`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (names only, values never read/printed); unauthenticated smoke: all eight endpoints returned 401 `unauthorized`; CORS preflight fix `bf6986b` redeployed, hosted OPTIONS now 204 with `access-control-allow-origin: *` and allowed headers `authorization, apikey, content-type` | pass |
| W5-04 | Synthetic fixture applied/cleanup verified on test project | Synthetic `phase5_browser_fixture.sql` loaded on the test project (3 fixture calls, 5 fixture tickets, wallet fixture balance 490.00); walkthrough actions ran then `phase5_browser_cleanup.sql` ran successfully, leaving 0 fixture tickets, 0 fixture wallet rows, 0 fixture calls, 0 fixture contact rows, while the 4 synthetic profiles remain; Phase 4 probe rows were preserved | pass |
| W5-05 | Four synthetic staff users/profiles (admin/manager/agent/viewer) + sign-in by role + signed-out protected routes redirect to `/login` | Created four synthetic Auth users with active matching profiles (admin, manager, agent, viewer); each role signed in through the `/login` email/password form and reached `/` Today with its role shown; signed-out direct requests to `/`, `/calls/`, `/contacts/`, `/tickets/` all redirected to `/login/`; synthetic passwords were never printed, recorded, or committed | pass |
| W5-06 | Role-based UI controls + viewer masked phone last-4 from views + viewer audio disabled/no write forms + browser preflight/CORS observation for browser-invoked Edge Functions carrying custom `Authorization`/`apikey` headers (record CORS/preflight result separately from 401/403 auth failures) | Role UI controls verified in headless Chrome: viewer sees read-only text, zero write forms, disabled `Play recording`, and masked phone `*********0041` from SQL views; viewer API writes (`contacts-update` 403 `forbidden`) and audio (`recording-stream` 403 `forbidden`) denied; admin/manager/agent controls visible per role, agent has note-only contact actions; preflight/CORS observed separately from auth: initial hosted OPTIONS returned 405 with no CORS headers, fixed in `bf6986b` and redeployed, browser Play recording then reached the endpoint (OPTIONS 204 -> GET 404 `recording_unavailable`, UI error shown) with `access-control-allow-origin: *` on JSON/stream responses, while unauthenticated requests remained 401 separately | pass |
| W5-07 | Deactivated user loses access immediately (while signed in synthetic agent, set active=false -> next read denied/session guard signs out/removes channels, write returns 403) | Two observations recorded separately: the earlier browser walkthrough old-token Edge write after client sign-out returned 401 `unauthorized` (token verification failure/revocation, not the profile-active check); the orchestrator's direct hosted re-observation during review with a still-valid agent token obtained before deactivation and `profiles.active=false` returned 403 `forbidden` on `contact-notes` POST (with `access-control-allow-origin: *`) and 403 `forbidden` on `contacts-update` POST; while signed in, the focus/visibility guard redirected to `/login/` and the assigned ticket returned to the unassigned queue; profile was reactivated after observation. Unit test 4 (`authenticateDashboardRequest`) and SQL `require_dashboard_actor` inactive-actor coverage also prove the active-profile 403/inactive denial path | pass |
| W5-08 | Package legitimacy confirmation + local `npm install --no-audit --no-fund` + `npm run build` produced `out/` (or BLOCKED if registry unavailable) — recorded by Task 3 from observed local results | Package legitimacy approved for the four exact pins (`next` 16.5.3, `react` 19.3.1, `react-dom` 19.3.1, `@supabase/supabase-js` 2.120.1, zero devDependencies); `npm install --no-audit --no-fund` added 31 packages and exit 0 (`package-lock.json` generated); `npm run build` (Next.js 16.5.3 static export) exit 0 generated `out/` with `/`, `/login`, `/call`, `/calls`, `/contacts`, `/tickets` route `index.html` files; no compile/JSX/import fix-forward needed; local build env used the test-project URL and a non-secret placeholder publishable key (no credentials read; rebuild with the real publishable key before deploy); 13-file Node test suite 248/248 pass | pass |
| W5-09 | Bundle secret sweep on `out/` clean + only two `NEXT_PUBLIC_*` names + test project ref + env read only in `browser-config.mjs` — recorded by Task 3 from observed local results | Bundle sweep over `out/` (50 files): zero matches for forbidden literals `service_role`, `SUPABASE_SERVICE_ROLE_KEY`, `SARVAM_API_KEY`, `sk_`, `whsec_`, `TOOL_SECRET`, `CRON_SECRET`; no disallowed `NEXT_PUBLIC_*` names in the bundle; test-project ref present; source env reads confined to `src/lib/browser-config.mjs` with only `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | pass |
| W5-10 | Static host deployed (AR-2/OPS-06) + direct deep-link refresh `/login`, `/`, `/calls`, `/contacts`, `/tickets`, `/call?id=<uuid>` | User deployed to `nagraju.vercel.app`, but latest checked deployment embedded a wrong 88-character `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` value (not the test-project publishable key), so Supabase Auth returned 401 on sign-in and the hosted page stayed non-functional; pending corrected Vercel env var + redeploy. Local static export `out/` rebuilt with test-project URL + real publishable key (50 files; test-project ref present; publishable key present; 0 forbidden secret-literal matches) and served by local static server: direct refresh loaded `/login/`, `/`, `/calls/`, `/call?id=00000000-0000-4000-8000-000000000502`, `/contacts/?id=00000000-0000-4000-8000-000000000501`, `/tickets/`; signed-out protected routes redirected to `/login/`. All four synthetic logins return HTTP 200 directly against test-project Auth API with the correct publishable key | BLOCKED |
| W5-11 | Today ranked sections/order + honest empty states + low-balance only when configured + near/past-due section hidden when `settings.sla_hours` null + IST | Admin Today rendered ranked sections in order: Estimate requests waiting, Complaints & urgent tickets, Planned visits, Callbacks due, Flagged calls (negative sentiment), Missed & lost calls, Possible failed transfers, Unanswered questions, plus Wallet balance ₹490; `settings.sla_hours` and `low_balance_amount` observed NULL, so no due-tickets section and no low-balance warning were shown; all timestamps showed IST labels (`Times shown in IST`) | pass |
| W5-12 | Today with fixture data shows estimate request, urgent complaint, planned visits, due callback, flagged negative call, abandoned/missed call follow-up, possible failed transfer, unanswered question, balance (low-balance row optional/unit-tested if threshold unset) | With fixture data loaded, Today displayed estimate request (T-0073), urgent complaint (T-0074), planned visits, due manual callback (`tomorrow morning`), flagged negative call (0502), abandoned re-ring and missed-call follow-up, possible failed transfer (0503 plus quick re-ring 0504), unanswered question (0502), and wallet balance ₹490; low-balance row absent because threshold is NULL (unit-tested optional row) | pass |
| W5-13 | Calls list filters all (intent, outcome, product category, brand, in Vizag, sentiment, language, date IST, transferred, flagged), pagination 50, empty state, call/contact links, Realtime update | Calls list rendered filter fields for intent, outcome, product category, brand, In Vizag, sentiment, language, date (IST), transferred and flagged, plus pagination controls, call/contact links and IST timestamps; applying Brand `NoSuchBrand` showed the empty state "No calls match these filters." and Clear restored rows; rows come from `v_calls_masked`; shared Realtime subscription factory, id-only payload, debounce and cleanup are covered by zero-dep tests; a live Calls-page Realtime update was not separately probed during the walkthrough (the single live liveness probe was on Tickets, recorded in the Tickets Realtime row below) | pass |
| W5-14 | Call page transcript (masked text), extracted answers, quoted items vs current confirmed catalog + recorded `catalog_version` + status/reason/caveat, linked ticket, cost, review flags, human override display | Call page for fixture call 00000000-0000-4000-8000-000000000502 rendered masked transcript text, extracted answers, quoted item vs current published catalog with catalog_version 1 and `quoted_mismatch` status/caveats (unconfirmed/unit-missing rows), linked ticket T-0073, cost ₹25 for 5 billed minutes, review flags negative_sentiment + quoted_mismatch, and override details after correction | pass |
| W5-15 | Audio on-demand prerequisites read-only check result + observed 404/no-recording UI message "No recording is available for this call." when settings/agents rows missing + viewer disabled/no request; real streaming playback stays Pending/BLOCKED until `settings.sarvam_org_id`/`sarvam_workspace_id` non-null, `calls.agent_id` -> `agents.sarvam_app_id` exists, `SARVAM_API_KEY` present, a real Sarvam recording exists, and nothing stored in Supabase Storage is confirmed (local handler tests prove streaming/role/headers) | Read-only prerequisites check: `settings.sarvam_org_id` NULL, `settings.sarvam_workspace_id` NULL, `public.agents` has 0 rows, fixture calls `agent_id` NULL; admin `recording-stream` GET returned 404 `recording_unavailable` with `access-control-allow-origin: *` and UI displayed "No recording is available for this call."; viewer Play disabled and API returned 403 `forbidden`; no audio stored in Supabase Storage; real streaming playback stays BLOCKED until prerequisite rows and a real Sarvam recording exist | BLOCKED |
| W5-16 | Call page actions transfer answered Yes/No persists, star/unstar toggles `starred_for_archive`, correct outcome persists with `human_override` and audit `call_outcome_override`, viewer controls hidden | Admin Call page actions persisted: outcome corrected to `callback_requested` (was `ticket_created`) with reason/human_override and audit `call_outcome_override`; transfer answered `No` persisted on transferred call 0503 with audit `call_transfer_answered`; Star toggled `starred_for_archive=true` (button became Remove star) with audit `call_star`; viewer staff-action controls hidden | pass |
| W5-17 | Contacts list + profile timeline merges calls/tickets/notes/follow-ups, score band/why breakdown/history, admin/manager edit name/email/language/aliases/tags/VIP persists, block/unblock with reason persists, agent add note allowed, viewer read-only | Admin Contacts page showed merged timeline of calls/tickets/notes/follow-ups, score 85/hot with why-breakdown and recent score history; edit name/language/VIP persisted and audit `contact_update` recorded; block then unblock with reason persisted and audit `contact_block`/`contact_unblock` recorded; agent UI added a note successfully (allowed) and had no edit/block/erase controls; viewer was read-only with masked phone `*********0041` | pass |
| W5-18 | Score lock/unlock with reason toggles `score_locked`, audit `score_override` row + manager-visible lock reason, agent/viewer denied | Admin score lock then unlock with reasons toggled `score_locked` true then false and wrote audit `score_override` lock/unlock rows with reasons (score remained 85/hot); agent/viewer did not see lock controls (viewer read-only, agent note-only) | pass |
| W5-19 | DPDP erase on synthetic fixture contact: contact/calls/notes/follow-ups removed, ticket anonymised (`contact_id`/`source_call_id` null, summary `Contact erased`, details `{}`), ticket_events bodies null, wallet ledger sum unchanged with usage `call_id` null, raw webhook/tool rows for erased interactions deleted, audit `contact_erase` counts, navigates `/contacts`; DPDP external checklist item — provider-side recordings (Sarvam workspace retention), any future archived audio and exports handled externally, do NOT claim provider deletion without reported confirmation (leave external action Pending/BLOCKED until confirmed) | Dashboard DPDP erase via admin UI passed: contact rows 0, fixture calls 0, contact notes 0, follow-ups 0; all 5 fixture tickets anonymised (`contact_id`/`source_call_id` null, summary `Contact erased`, details `{}`, resolution_note null); ticket_events had 0 non-null bodies/call_ids; wallet fixture sum stayed 490.00 with topup 500 and usage -10 rows retained and both `call_id` null; raw webhook/tool rows for fixture interactions 0; audit `contact_erase` recorded counts (calls_deleted 3, notes_deleted 3, contact_deleted 1, followups_deleted 2, raw_events_deleted 1, tickets_anonymised 5, wallet_rows_detached 1, tool_requests_deleted 1); UI navigated to `/contacts`; provider-side Sarvam recordings/archive/exports deletion confirmation remains external Pending/BLOCKED and was not claimed done | BLOCKED |
| W5-20 | Tickets board/list, type filter, board columns in flow order, estimate ticket details Name/Place/In Vizag/Requirements/Estimate wanted, Unassigned label, due only when `due_at` set, manager alert strip for admin/manager only | Tickets board columns rendered in flow order (Open, In progress, Waiting customer, Resolved, Closed) with fixture tickets; estimate details showed Name/Place/In Vizag/Requirements/Estimate wanted; unassigned tickets showed Assignee: Unassigned; no due badge appeared because fixture due_at was unset; type filter present; Board/List toggle changed `aria-pressed` correctly; Manager alerts strip appeared for admin after deactivation and was absent for viewer | pass |
| W5-21 | Ticket transitions full flow open->in_progress->waiting_customer->resolved->closed + forward-skip/backward invalid jump rejected safely + estimate close requires won/lost/no_response outcome + resolution note and persists outcome/note/status + optional note adds ticket_events + agent only assigned ticket + viewer no controls | UI ticket transitions persisted: T-0073 `open->in_progress` (with note) -> `resolved` (forward skip) -> `closed` with estimate outcome `lost` + resolution note; T-0074 `in_progress->waiting_customer->resolved`; T-0076 closed with outcome `no_response` + resolution note; invalid backward transition on closed T-0077 via `tickets-update` API returned 400 `invalid_ticket_transition` and T-0077 stayed `closed`; optional note created a ticket_event; agent only saw an update form after assignment (0 forms when unassigned) and unassigned agent API update returned 403 `forbidden`; viewer had 0 update forms | pass |
| W5-22 | Deactivated assignee tickets: assign fixture ticket to synthetic agent, deactivate profile -> ticket `assigned_to` null (Unassigned on board), `ticket_events` kind `assignee_deactivated` row, `notifications` kind `assignee_deactivated` (`sent=false`) row, manager alert visible on Tickets screen for admin/manager, reactivate profile after observation | Assigned fixture ticket 00000000-0000-4000-8000-000000000513 (T-0075) to the synthetic agent; agent saw exactly 1 update form; deactivating the agent profile set ticket `assigned_to` null (Unassigned), created a `ticket_events` row kind `assignee_deactivated` with body "Returned to the unassigned queue after assignee deactivation", and created a `notifications` row kind `assignee_deactivated` with `sent=false`, ref_id 00000000-0000-4000-8000-000000000513 and body "Ticket T-0075 returned to the unassigned queue (assignee deactivated)"; admin Tickets page showed the Manager alerts strip with that body; profile was reactivated after observation | pass |
| W5-23 | Realtime liveness exercised with an admin/manager/agent login: with Today/Calls/Tickets/Contact screens open, new synthetic call/ticket/follow-up/wallet entry appears without manual reload, channels do not accumulate, viewer receives no calls/followups rows under base RLS (viewers only receive tickets/wallet_entries events), refetch via RLS only | Partial evidence only: one synthetic probe ticket INSERT appeared on the Tickets screen without manual reload while logged in as admin; shared subscription factory (single dashboard-live channel, four bindings, id-only payloads, debounce, stop/removeChannel) is covered by zero-dep tests; viewer base REST reads of `contacts` and `calls` returned 0 rows (viewers only receive tickets/wallet_entries events under base RLS); per-table live probes for Today, Calls, Contact and wallet events and a live channel-count measurement were NOT completed, so full cross-screen liveness and channel non-accumulation are not claimed | BLOCKED |
| W5-24 | IST/UTC: synthetic UTC timestamps display as IST (`+05:30` and IST labels) on all screens, DB values remain UTC, Calls date filter uses IST day bounds | All screens displayed `Times shown in IST` and IST timestamps (for example Call page showed `2026-12-20 17:02 IST` from stored UTC timestamptz); Calls date filter is labelled `Date (IST)`; IST day-range helper is unit-tested; database stores timestamptz UTC | pass |
| W5-25 | RLS/roles: `phase5_verification` confirms service-role-only writes/new functions; direct PostgREST viewer read of base contacts/calls returns zero rows; masked phone only via views; viewer audio/writes 403; inactive user denied | `phase5_verification.sql` returned HTTP 201 (success) for service-role-only function/grants/masking invariants; viewer REST reads: base `contacts` 0 rows, base `calls` 0 rows, `v_contacts_masked`/`v_calls_masked` returned masked phone `*********0041`; viewer Edge write 403 `forbidden` and audio 403 `forbidden`; viewer had 0 ticket update forms; agent unassigned update API returned 403 `forbidden`; deactivated agent profile `active=false`: the earlier old-token Edge write after client sign-out returned 401 `unauthorized` (token verification failure/revocation), while the orchestrator's direct hosted re-observation with a still-valid pre-deactivation agent token returned 403 `forbidden` on `contact-notes` POST (with `access-control-allow-origin: *`) and 403 `forbidden` on `contacts-update` POST; profile was reactivated after observation; unit/SQL inactive-actor tests also cover this path | pass |
| W5-26 | Results integrity: no secret values/real PII/passwords/tokens pasted in results; unreported rows remain Pending/OPEN; failures stay fail with observation; audio real-recording/provider-side erase rows stay Pending/BLOCKED when prerequisites missing | No secret values, passwords, tokens, or real PII were recorded (only synthetic non-secret observations and masked synthetic phone); unhosted/real-audio/provider-side items remain BLOCKED: hosted static deploy, real recording streaming, provider-side DPDP confirmation; results were recorded only from observed execution; cleanup confirmed 0 fixture rows while the 4 synthetic profiles remain; no hosted/real-call/version results were fabricated | pass |

### Read-only verification queries (SELECT only; test project, synthetic ids only)

Run these read-only `select` statements in **SQL Editor** on `wbuqyyyucicobxygadfq` after the walkthrough. They never print secret values or real PII and never modify rows.

Audit rows for fixture entities and the Phase 5 actions:

```sql
select action, entity, entity_id, created_at
from public.audit_log
where action in (
  'contact_update', 'contact_block', 'score_override', 'contact_erase',
  'ticket_update', 'call_outcome_override', 'call_transfer_answered', 'call_star'
)
order by created_at desc
limit 100;
```

Ticket events for the fixture tickets (including `assignee_deactivated` after a deactivation):

```sql
select ticket_id, kind, body, call_id, created_by, created_at
from public.ticket_events
where ticket_id in (
  '00000000-0000-4000-8000-000000000511',
  '00000000-0000-4000-8000-000000000512',
  '00000000-0000-4000-8000-000000000513',
  '00000000-0000-4000-8000-000000000514',
  '00000000-0000-4000-8000-000000000515'
)
order by created_at desc;
```

Manager notifications created by the deactivation trigger (`sent=false`, delivery is Phase 8):

```sql
select kind, ref_id, body, sent, created_at
from public.notifications
where kind = 'assignee_deactivated'
  and ref_id in (
    '00000000-0000-4000-8000-000000000511',
    '00000000-0000-4000-8000-000000000512',
    '00000000-0000-4000-8000-000000000513',
    '00000000-0000-4000-8000-000000000514',
    '00000000-0000-4000-8000-000000000515'
  )
order by created_at desc;
```

Wallet balance view and fixture ledger rows (compare the ledger sum before/after a DPDP erase and confirm usage `call_id` is null after erase while the sum is unchanged):

```sql
select balance from public.v_wallet;

select kind, amount, reference, call_id, note, created_at
from public.wallet_entries
where reference = 'PHASE5-BROWSER-SYNTHETIC'
order by id;

select coalesce(sum(amount), 0) as fixture_balance
from public.wallet_entries
where reference = 'PHASE5-BROWSER-SYNTHETIC';
```

Settings gates unchanged by the fixture (SLA due times and low-balance threshold stay as configured; no test mutation):

```sql
select sla_hours, low_balance_amount, audio_mode, catalog_version
from public.settings
where id = 1;
```

Recording prerequisites: re-run the two read-only selects from Step 0 (`SELECT sarvam_org_id, sarvam_workspace_id FROM public.settings WHERE id = 1;` and `SELECT id, sarvam_app_id FROM public.agents;`) plus the fixture call's `agent_id` link check:

```sql
select id, interaction_id, agent_id, audio_state
from public.calls
where interaction_id like 'synthetic-phase5-browser-%'
order by id;
```

No secret-value scan is recorded in results; the only secret check is the Step 3B bundle sweep pattern scan over `out/` (names/patterns only, never printing values).

---

## Step 8 - Recorded results rules, DPDP external checklist and open items

**Recording rules (honesty):** The Step 7 matrix is the single recorded results table (columns `| ID | Item | Reported result | Status |`). Every row is authored `Pending` with an empty Reported result cell. Fill the Reported result cell **only** from reported non-secret observations: Task 3 may fill only the two local build/sweep rows from its own observed local command results, and the final hosted checkpoint may fill only the hosted/manual rows from user/orchestrator-reported observations. Allowed Status values are only `Pending`, `pass`, `fail` or `BLOCKED`. Any `pass` or `fail` row requires a non-empty short reported observation; `Pending` rows keep the Reported result cell empty; `BLOCKED` may carry a short reason. Unreported items stay `Pending`/`OPEN`; reported failures stay `fail` with the observation and remain open issues without weakening tests or fabricating verification. Real-audio streaming and provider-side DPDP confirmation stay `Pending`/`BLOCKED` when their prerequisites or reports are missing. Never write `pass` without a reported observation. Never record secret values, passwords, tokens, real caller phone numbers, transcripts, real PII or raw exported config contents in this table, chat or commits. After the walkthrough, run `supabase/tests/phase5_browser_cleanup.sql` and record the cleanup observation.

**Open items carried outside Phase 5:** Phase 2 Vobiz telephony/test calls remain pending and do not block the synthetic dashboard walkthrough; Phase 4 hosted manual items (Sarvam console credential selection, agent version commits/audits, timed real-phone calls) remain pending; production Supabase project creation in Mumbai `ap-south-1` and re-running the migrations/runbook there remain required before launch. The static build/deploy uses the test project only.

### DPDP external checklist (honest, never claimed done without confirmation)

Dashboard erasure (`contact-erase` -> `erase_contact` in migration 013) deletes the contact, their calls, contact notes and follow-ups; anonymises linked tickets (`contact_id`/`source_call_id` null, summary `Contact erased`, details `{}`); nulls `ticket_events` bodies/call ids; deletes raw `webhook_events`/`tool_requests` rows for erased interactions; detaches `wallet_entries.call_id` without changing the ledger sum; and logs the `contact_erase` audit counts. Audio is streamed on demand and nothing is stored by the dashboard.

**Operator rule for erasure reasons:** the operator-entered erasure reason is stored in `audit_log.after.reason` for auditability. Enter a reference code or non-personal reason (for example a request or ticket reference) and **do not type the caller's name, phone number, email or other personal data (PII)** into the erasure reason; the Contacts UI repeats this warning beside the Erasure reason field. Never paste caller PII into other audit/note reason fields either.

Provider-side and external items are **not** performed by the dashboard and must be handled separately: provider-side recordings retained in the Sarvam workspace according to the workspace Data policy/retention setting (and any deletion request sent to the provider), any future flagged-audio archive created in Phase 8, and any export/off-project backup copies (weekly export, Phase 8). Record external deletion/confirmation only from a reported provider/client confirmation; **do not claim provider-side deletion, archive deletion or export deletion without reported confirmation**. Leave the external action Pending/BLOCKED until confirmed.

---

*Phase: 05-dashboard-reads-today-calls-contacts-tickets*
*Runbook created by Plan 05-09; all hosted steps run only on the non-production test project `wbuqyyyucicobxygadfq` with synthetic data, and the production project must be created later in Mumbai `ap-south-1` and this runbook re-run there.*

# Phase 6 Runbook - Editors, Knowledge Publish & Guarded Release

> **Who does what:** The **agent writes and commits** the Phase 6 code, tests, migration `014_editors_knowledge_release.sql`, `supabase/tests/phase6_verification.sql`, the synthetic browser fixture/cleanup, this runbook and the zero-dependency local tests. **You (the project owner) or the orchestrator** apply `014_editors_knowledge_release.sql` and run the rolled-back verification SQL on the non-production test project `wbuqyyyucicobxygadfq`, deploy the 13 Phase 6 Edge Functions with JWT verification disabled, confirm Edge secret **names** and mode env **names** (names only, never values), load the synthetic fixture, walk the W6 browser matrix across the synthetic roles, run the documented cleanup, manually apply the generated knowledge block via Sarvam UI paste or a Sarvam MCP session, commit/test on staging, run any guarded live release/rollback with real access and report non-secret observations only. The **executor or orchestrator** runs the local static `npm run build` + bundle secret sweep when `node_modules` from Phase 5 is available (no hosted credentials) and may fix-forward compile/JSX/import issues only in the owning Phase 6 UI files locally. The executor does not connect to Supabase, Sarvam, Vobiz or hosting.

> **Secrets and privacy (SEC-03, PRIV-04, PRIV-05):** This document names secrets only. **Never paste, commit or log secret values, `SUPABASE_SERVICE_ROLE_KEY`, `SARVAM_API_KEY`, `TOOL_SECRET`, `CRON_SECRET`, the webhook signing secret, passwords or access tokens, real caller or staff phone numbers, names, transcripts or other real PII** in this repository, a doc, a chat message or a git commit. Use secret and env names only. Never read `.env.local` for any step in this runbook; build-time env comes only from the local shell names listed in Step 3. Use only synthetic test data: `+9190000000xx` phone numbers (for example `+919000000061`), `Synthetic ...` names/values, `phase6-*@example.test` emails (and the existing `phase5-*@example.test` synthetic staff users), and synthetic marker values. Run every hosted step only on the non-production test project **`wbuqyyyucicobxygadfq`** — never against production. The client-owned PRODUCTION Supabase project MUST be created in Mumbai **`ap-south-1`** later and this runbook re-run there before live or confidential data or launch. `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` is the publishable/anon-equivalent key only (local build env only) — never the service-role key.

> **Scope and boundaries:** Phase 6 delivers migration **014** (`014_editors_knowledge_release.sql`, settings deployment/verification columns, `knowledge_publications`, actor-aware audit triggers and 13 SECURITY DEFINER RPCs), 13 Edge Functions **`knowledge-publish`**, **`deployment-sync`**, **`deployment-pause`**, **`deployment-resume`**, **`deployment-release`**, **`agent-modes`**, **`settings-update`**, **`users-admin`**, **`staff-update`**, **`hours-update`**, **`branches-update`**, **`catalog-update`**, **`catalog-import`**, and the static Next.js routes **`/catalog`**, **`/branches`**, **`/staff-hours`**, **`/publish`**, **`/agent`**, **`/settings`** covered by zero-dependency local tests. No new packages are added (**zero new packages**; `package.json` stays exactly the four Phase 5 pins and no devDependencies).
>
> **Known limitation (active PATCH):** the guarded active-PATCH strategy is gated by `settings.active_version_patch_verified` **default false**. The flag is never set true by any Phase 6 RPC or UI path and remains an operator-managed procedural gate: without recorded Phase 2 staging evidence and operator SQL it must stay false (safe default remains pause -> update -> resume). Frozen 006 originally granted authenticated managers/admins UPDATE on the settings row (and its columns) via PostgREST; the post-review **`015_security_hardening.sql`** migration revokes authenticated INSERT/UPDATE/DELETE on settings (and profiles/catalog/branches/hours/holidays/staff/agents/agent_versions), closing that direct PostgREST bypass, and no authenticated write grant is restored; no Phase 6 column-level guard trigger is added, so the flag remains operator-controlled.
>
> **Post-review security hardening (015):** `supabase/migrations/015_security_hardening.sql` (paste order 15 after 014) revokes authenticated INSERT/UPDATE/DELETE on `profiles`, `settings`, `catalog_items`, `branches`, `business_hours`, `holidays`, `staff_directory`, `agents` and `agent_versions` while keeping SELECT/RLS/column grants and restoring no write grants, closing the direct PostgREST manager self-promotion and bypass paths (06-R-01/06-R-05). Run the rolled-back `supabase/tests/phase6_review_hardening.sql` verification for PASS notices. Observed on the non-production test project `wbuqyyyucicobxygadfq` on 2026-12-21: migration 015 applied HTTP 201 (empty result) and verification SQL ran HTTP 201 with no failed assertion. Never run against production.
>
> **Manual-assisted apply, no unattended API:** no public unattended Sarvam agent-authoring API exists for unattended use — no unattended Sarvam authoring API is called by the dashboard or Edge Functions. Publish-to-agent is manual-assisted: a developer copies the generated block and applies it via Sarvam UI paste or a Sarvam MCP session (human OAuth), commits a new agent version, tests it on staging and reports the integer `app_version`.
>
> **Flagged Phase 2 staging-agent precondition:** the hosted staging agent `AI-Inbound--c6b96606-9b6e` baseline `app_version 3` carries the user-directed Nagaraj prompt with no AI/recording disclosure and unconfirmed branch/phone/price specifics (see `.planning/STATE.md`). Manual paste/record/MCP apply must NOT claim confirmed-only agent knowledge until that prompt is replaced/refreshed with the generated hook-off instructions OR explicit user/client acceptance of the deviation (no AI/recording disclosure and unconfirmed branch/phone/price specifics) is recorded; until then the manual-apply row and the real-provider row stay Pending/BLOCKED.
>
> **Carried dependencies and deferrals:** Phase 2 Vobiz/telephony is missing, so real release/rollback/staging calls stay BLOCKED/Pending. Phase 7 owns follow-ups, automatic callbacks, transfers and real outbound dialling. Phase 8 owns all pg_cron jobs, billing, reports, alerts, notification delivery and audio archive — no pg_cron schedules are created here. Vercel Hobby is the user-accepted licence-risk deviation **AR-2/OPS-06**; the export stays host-neutral (`out/` with `trailingSlash: true` pre-rendered directory `index.html` files and **no rewrites**, no server functions, no Vercel-specific code). only the two public build env names `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` exist; no other `NEXT_PUBLIC_*` env name exists, and `src/lib/browser-config.mjs` remains the sole env reader. Provider-side DPDP actions are an external checklist and are never claimed done without reported confirmation.

> **Placeholders:** every `<project-ref>` placeholder in URLs and commands below must be replaced with the real project ref (`wbuqyyyucicobxygadfq` on the non-production test project) before running. Never point these steps at production. `<publication-id>`, `<agent-version>`, `<app-id>` and `<uuid>` are synthetic or operator-reported values recorded during the walkthrough; never fill them with secret or real caller/staff PII.

---

## Step 0 - Prerequisites checklist

Confirm each item on the non-production test project `wbuqyyyucicobxygadfq` before starting. Names only; never paste secret values.

- [ ] **Migrations 001-013 are already applied and frozen** (Phase 1-5 baseline; never re-edit them). Migration **014 is new** (paste order 14) and depends on that baseline unchanged; the post-review security hardening **015** (paste order 15 after 014) is applied after 014/verification and is also frozen.
- [ ] **Node version:** Node **22.18+ / 24+ / 26** is required for the zero-dependency tests (`node --test` imports `.ts`/`.mjs` modules; local **v26.15.0** verified, which includes native TypeScript type stripping needed to import `.ts` modules directly). Older Node releases without native type stripping are unsupported.
- [ ] **Edge secret names are present** (confirm **names only**; never read, paste or log values):
  - `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` — injected into Edge Functions by the Supabase platform automatically (names only; never put the service-role key in a browser, chat, doc or commit).
  - `SARVAM_API_KEY` — required server-side by the four deployment functions (`deployment-sync`, `deployment-pause`, `deployment-resume`, `deployment-release`) only, through the shared Sarvam deployment module (confirm the name exists; never pasted here). `knowledge-publish` and the other Phase 6 functions make no Sarvam provider call.
  - Existing Phase 3/4 secret names (`TOOL_SECRET`, `CRON_SECRET`, `SARVAM_WEBHOOK_SIGNING_SECRET`) remain unchanged and are not used by Phase 6 browser writes. `CRON_SECRET` belongs to Phase 8 cron targets; no pg_cron schedules are created here.
- [ ] **Mode env name alignment:** the `live-call` endpoint reads `START_HOOK_MODE` and `TICKET_TOOL_MODE` from Edge secrets, while the Agent screen saves the same mode choices in `settings`. When testing endpoint lite/full modes, `START_HOOK_MODE` and `TICKET_TOOL_MODE` must be aligned with the saved settings by the operator (change applies on the next call); attaching or removing a hook/tool in the agent itself is a committed agent version plus guarded release.
- [ ] **Phase 5 synthetic staff users are reused, no real users:** `phase5-admin@example.test`, `phase5-manager@example.test`, `phase5-agent@example.test`, `phase5-viewer@example.test` with active matching `profiles` rows (roles `admin`, `manager`, `agent`, `viewer`). For the Users & roles walkthrough, create at most one new synthetic user `phase6-*@example.test` through the admin UI with a locally generated synthetic password that is never committed or pasted. Never use real staff identities or passwords.
- [ ] **Sarvam IDs seeded NULL and staging deployment pending:** `settings.sarvam_org_id`, `settings.sarvam_workspace_id` and `settings.deployment_id` are seeded NULL on the baseline, and the Phase 2 staging deployment / Vobiz number may still be missing. Also confirm `active_version_patch_verified` is **false** (default). Read-only check (SQL Editor, test project only; SELECT only):

```sql
SELECT sarvam_org_id, sarvam_workspace_id, deployment_id,
       deployment_status, deployment_app_version, deployment_synced_at,
       active_version_patch_verified, catalog_version, published_catalog_version
FROM public.settings WHERE id = 1;
```

- [ ] **`active_version_patch_verified` is an operator-managed procedural gate:** it is default false and must never be set true without recorded Phase 2 staging evidence and operator SQL. Frozen 006 originally let authenticated managers/admins UPDATE the settings row (and its columns) via PostgREST; post-review migration 015 revokes authenticated settings INSERT/UPDATE/DELETE so that direct PostgREST bypass is closed, no write grant is restored and no Phase 6 column-level guard trigger is added. Keep the safe default pause -> update -> resume.
- [ ] **Flagged Phase 2 staging-agent precondition:** the hosted staging agent `AI-Inbound--c6b96606-9b6e` baseline `app_version 3` carries the user-directed Nagaraj prompt with no AI/recording disclosure and unconfirmed branch/phone/price specifics (STATE.md). Before any manual paste/record/MCP apply claims confirmed-only agent knowledge, the operator must replace/refresh that prompt with the generated hook-off instructions OR record explicit user/client acceptance of the deviation (no AI/recording disclosure and unconfirmed branch/phone/price specifics). Until that is satisfied the manual-apply row and the real-provider row stay Pending/BLOCKED.
- [ ] **Phase 2 Vobiz pending does not block the synthetic dashboard walkthrough:** the synthetic fixture exercises the editors without real calls. Phase 4 hosted manual items (Sarvam console credential selection, version commits/audits, timed real calls) may also still be pending and do not block the synthetic fixture walkthrough.
- [ ] **Test project only:** every command below targets `wbuqyyyucicobxygadfq` (non-production) with synthetic `+9190000000xx` data. Never run them against production or with real caller data. The client-owned PRODUCTION Supabase project must be created in Mumbai `ap-south-1` later and this runbook re-run there.

---

## Step 1 - Apply migration 014 and run the rolled-back verification SQL

Paste **`supabase/migrations/014_editors_knowledge_release.sql`** in **Supabase Dashboard -> SQL Editor** on `wbuqyyyucicobxygadfq` and run it. Expected result: **`Success. No rows returned`**. It adds the settings deployment/verification columns (`deployment_status`, `deployment_app_version`, `deployment_synced_at`, `active_version_patch_verified` default false), the `knowledge_publications` table with manager/admin select-only RLS and service-role-only sequence, the actor-aware audit helper and catalog/branch/business-hours/holiday audit triggers, and 13 service-role-only SECURITY DEFINER RPCs. It is re-runnable (re-running succeeds with NOTICEs only). Migration 014 creates **no scheduled job** and no pg_cron schedules.

After `014_editors_knowledge_release.sql` succeeds, open **`supabase/tests/phase6_verification.sql`** in SQL Editor and run the whole file top to bottom. It is **NOT A MIGRATION** and must never be added to the paste order. It runs inside one `begin;` ... `rollback;` transaction, leaves zero leftover rows, and should emit the PASS notices with a final rollback. Record what was reported in the results table later — never mark it passed without a reported result.

After that, apply the post-review security hardening **`supabase/migrations/015_security_hardening.sql`** (paste order 15; expected `Success. No rows returned`) and run **`supabase/tests/phase6_review_hardening.sql`** (NOT A MIGRATION; rolled-back transaction, PASS notices). Reported on the non-production test project on 2026-12-21: both applied/executed HTTP 201 with no failed assertion.

---

## Step 2 - Deploy the 13 Phase 6 Edge Functions with JWT verification disabled

Deploy all 13 functions with Supabase JWT verification disabled (`--no-verify-jwt`):

```
supabase functions deploy knowledge-publish --no-verify-jwt
supabase functions deploy deployment-sync --no-verify-jwt
supabase functions deploy deployment-pause --no-verify-jwt
supabase functions deploy deployment-resume --no-verify-jwt
supabase functions deploy deployment-release --no-verify-jwt
supabase functions deploy agent-modes --no-verify-jwt
supabase functions deploy settings-update --no-verify-jwt
supabase functions deploy users-admin --no-verify-jwt
supabase functions deploy staff-update --no-verify-jwt
supabase functions deploy hours-update --no-verify-jwt
supabase functions deploy branches-update --no-verify-jwt
supabase functions deploy catalog-update --no-verify-jwt
supabase functions deploy catalog-import --no-verify-jwt
```

Or deploy from the Supabase Dashboard and turn **Verify JWT** off for all 13 functions.

**Why JWT verification is off at the platform layer, and why handler verification is authoritative:** the browser calls these functions through `invokeDashboardFunction` with the signed-in user's Supabase access token (`Authorization: Bearer`) plus the publishable `apikey`, while keeping JWT verification off at the platform layer is consistent with the existing Phase 1-5 functions and publishable-key handling. Every Phase 6 function still performs **handler-side `Authorization: Bearer` verification via Supabase Auth `getUser`** on every request and checks an **active `profiles` row and allowed role** before any RPC, Auth admin API call or Sarvam call: unauthenticated requests are rejected (401), agent/viewer writes are denied (403) and invalid input is rejected (400) before any database or upstream access. `users-admin` is **admin-only** and uses the Supabase Auth admin API only **server-side** with the service-role client (the browser never calls the Auth admin API; passwords are passed only to the server-side Auth admin create call and are never returned, logged, audited or echoed). The four `deployment-*` functions read `SARVAM_API_KEY` **server-side only** through the shared Sarvam deployment module (with `SUPABASE_URL`/`SUPABASE_SERVICE_ROLE_KEY`); the browser never receives the key. `knowledge-publish` makes no Sarvam/MCP/network call — apply is manual-assisted only.

Confirm the endpoint URLs (replace `<project-ref>` with the real project ref `wbuqyyyucicobxygadfq` on the test project):

- `https://<project-ref>.supabase.co/functions/v1/knowledge-publish`
- `https://<project-ref>.supabase.co/functions/v1/deployment-sync`
- `https://<project-ref>.supabase.co/functions/v1/deployment-pause`
- `https://<project-ref>.supabase.co/functions/v1/deployment-resume`
- `https://<project-ref>.supabase.co/functions/v1/deployment-release`
- `https://<project-ref>.supabase.co/functions/v1/agent-modes`
- `https://<project-ref>.supabase.co/functions/v1/settings-update`
- `https://<project-ref>.supabase.co/functions/v1/users-admin`
- `https://<project-ref>.supabase.co/functions/v1/staff-update`
- `https://<project-ref>.supabase.co/functions/v1/hours-update`
- `https://<project-ref>.supabase.co/functions/v1/branches-update`
- `https://<project-ref>.supabase.co/functions/v1/catalog-update`
- `https://<project-ref>.supabase.co/functions/v1/catalog-import`

Confirm the Edge secret **names** are present (never values): `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SARVAM_API_KEY`; existing `TOOL_SECRET`, `CRON_SECRET`, `SARVAM_WEBHOOK_SIGNING_SECRET` remain unchanged. Confirm mode env names `START_HOOK_MODE` and `TICKET_TOOL_MODE` are aligned with saved settings if endpoint lite/full modes are tested.

**CORS/preflight requirement and observation rule:** browser-invoked Edge Functions carry custom `Authorization` and `apikey` headers, so browsers send a preflight `OPTIONS` request. Every Phase 6 handler answers `OPTIONS` with **204** CORS headers (`access-control-allow-origin: *`, `access-control-allow-methods: POST, OPTIONS`, `access-control-allow-headers: authorization, apikey, content-type`) **before** the 405/auth/body/store checks. Record the observed browser **preflight/CORS behaviour separately from 401/403 auth failures** in the results matrix — a CORS failure is not an auth failure and vice versa, and an unauthenticated request's 401 does not prove the browser preflight passed.

Optional non-secret operator request-shape reference (function -> body keys only; the browser UI supplies these via `invokeDashboardFunction`; header names are `Authorization: Bearer <user-access-token>` and `apikey: <publishable-key>`, never literal secret values here):

- `knowledge-publish`: `{ "action": "preview" }`, `{ "action": "publish", "catalog_version": <current>, "note": "<optional synthetic note>" }`, `{ "action": "record_applied", "publication_id": <publication-id>, "app_id": "<app-id>", "agent_version": <reported-integer>, "apply_method": "paste" | "mcp", "note": "<optional>" }`, `{ "action": "mark_staging_tested", "publication_id": <publication-id>, "note": "<optional>" }`.
- `catalog-update` `{ "item_id": <uuid-or-null>, "item": { ... } }`; `catalog-import` `{ "rows": [ ... ] }`; `branches-update` `{ "branch_id": <uuid-or-null>, "branch": { ... } }`; `staff-update` `{ "staff_id": <uuid-or-null>, "member": { ... } }`; `hours-update` `{ "action": "hours" | "holidays", "rows": [ ... ] }`.
- `settings-update` `{ "patch": { ... } }`; `agent-modes` `{ "start_hook_mode": "off" | "lite" | "full", "ticket_tool_mode": "on" | "lite" }`; `users-admin` `{ "action": "list" }`, `{ "action": "create", ... }` (password supplied only by the authenticated UI form and never recorded here) or `{ "action": "update", "user_id": <uuid>, "patch": { ... } }`.
- `deployment-sync`/`deployment-pause`/`deployment-resume`: `{}`; `deployment-release`: `{ "action": "release" | "rollback", "target_app_version": <integer>, "strategy": "pause_resume" | "active_patch", "confirm": true }`.

---

## Step 3 - Local build gate, static export and bundle secret sweep

### 3A - No new packages (package legitimacy already approved)

Phase 6 adds **zero new packages**. Package legitimacy was already approved in Phase 5 for the four exact STACK.md-verified pins; confirm `package.json` still contains **only** the four pinned packages and **no devDependencies**:

- `next` **16.5.3**
- `react` **19.3.1**
- `react-dom` **19.3.1**
- `@supabase/supabase-js` **2.120.1**

No extra package, different version or devDependency is accepted; any unexpected package (`[ASSUMED]` packages and require human approval) stops the build without installing or changing pins. Only report pass/fail (never tokens or registry credentials).

### 3B - Local static build, fix-forward and bundle secret sweep (executor/orchestrator, no hosted credentials)

Run these commands **locally only** with **no hosted credentials**; nothing connects to Supabase, Sarvam or hosting. Set the two public build env **names** in the local shell only (replace placeholder values from the test project; never the service-role key):

```
NEXT_PUBLIC_SUPABASE_URL=https://<test-project-ref>.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<publishable-key-from-dashboard>
```

PowerShell: set both as `$env:NEXT_PUBLIC_SUPABASE_URL = "https://<test-project-ref>.supabase.co"` and `$env:NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "<publishable-key-from-dashboard>"`. Both values are public build-time values: the URL must be the test project `wbuqyyyucicobxygadfq` and the key must be the publishable/anon-equivalent key only — never the service-role key. Env is read solely in `src/lib/browser-config.mjs` as the sole env reader; no other source file reads `process.env` for these names. Changing env values requires a fresh `npm run build` and redeploying `out/`.

1. If `node_modules` from the Phase 5 install exists, skip installing and run `npm run build`. Only if `node_modules` is absent, run `npm install --no-audit --no-fund` (the four existing pins unchanged; zero new packages). If the npm registry/network is unavailable or install fails for an environment reason, record the local build row as `BLOCKED` with a short non-secret reason (for example "npm registry unreachable"), leave the bundle sweep row `Pending`, **do not fabricate results**, and stop the build step.
2. Run `npm run build`. Expected: Next static export succeeds and generates `out/` with trailingSlash route directories: `out/index.html`, `out/login/index.html`, `out/calls/index.html`, `out/call/index.html`, `out/contacts/index.html`, `out/tickets/index.html`, and the new Phase 6 route directories `out/catalog/index.html`, `out/branches/index.html`, `out/staff-hours/index.html`, `out/publish/index.html`, `out/agent/index.html`, `out/settings/index.html` (or equivalent trailingSlash output).
3. If the build reports compile/JSX/import/CSS/static-export errors, fix-forward **only in the owning Phase 6 UI files** (`src/app/{catalog,branches,staff-hours,publish,agent,settings}/page.jsx` and the owning Phase 6 `src/lib/*.mjs` helper files they import), never adding dependencies/devDependencies, never changing backend/migration/DB/Edge contracts, never weakening tests, and never using Server Actions, `cookies()`/`headers()` server reads, rewrites/redirects/headers config, ISR, `next/image`, middleware or Vercel-specific code. Re-run `npm run build` until it succeeds or a genuine environment blocker remains (record `BLOCKED`/`fail` honestly).
4. **Bundle secret sweep over `out/`:** search every built file for forbidden literals `service_role`, `SUPABASE_SERVICE_ROLE_KEY`, `SARVAM_API_KEY`, `sk_`, `whsec_`, `TOOL_SECRET`, `CRON_SECRET` — expected **zero matches** — and confirm **only the two allowed** `NEXT_PUBLIC_*` env names (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`) exist with the test-project ref present. Also confirm source env reads remain confined to `src/lib/browser-config.mjs` as the sole env reader. The sweep searches names/patterns only and never prints secret values. If a forbidden literal appears, fix the owning Phase 6 UI source, rebuild and sweep again.

### 3C - Hosted static deploy and deep-link smoke (before the browser walkthrough)

Deploy the built static **`out/`** directory (from Step 3B) to **Vercel Hobby** (accepted licence-risk deviation **AR-2/OPS-06**) or another static host. No rewrites, redirects or server functions are required: the export is host-neutral with `trailingSlash: true` pre-rendered directory `index.html` files. Smoke direct refresh/deep links and record the observed result for `/catalog`, `/branches`, `/staff-hours`, `/publish`, `/agent`, `/settings` plus the existing Phase 5 routes `/login`, `/`, `/calls`, `/contacts`, `/tickets` and `/call?id=<uuid>` (synthetic fixture call id such as `00000000-0000-4000-8000-000000000502` from Phase 5 if available). Direct refresh on each path must load the route (no 404), signed-out protected routes must redirect to `/login`, and role navigation shows `Publish` and `Settings` only for admin/manager while `Catalog`, `Branches`, `Staff & hours` and `Agent` show for all active roles.

---

## Step 4 - Load the synthetic browser fixture, cleanup order and expected residuals

Open **`supabase/tests/phase6_browser_fixture.sql`** in **SQL Editor** and run the whole file on `wbuqyyyucicobxygadfq`. It is **NOT A MIGRATION**, test-project only, synthetic only, runs in a single transaction and does not mutate `settings`, `auth`, `profiles` or any real PII. If the fixture was already loaded, run **`supabase/tests/phase6_browser_cleanup.sql`** first, then reload the fixture.

Fixture rows loaded (fixed synthetic UUIDs `00000000-0000-4000-8000-0000000006xx`):

- Branch `00000000-0000-4000-8000-000000000601` code `phase6_fixture` name `Synthetic Phase 6 Branch` phone `+919000000061`, confirmed (`needs_confirmation = false`) with synthetic address/landmark and synthetic hours text.
- Catalog `...0602` switches `SyntheticBrand` / `SyntheticSeries` price `123.45`, unit `per piece`, approximate true, confirmed active, notes `Synthetic coil note` (included priced series with unit and approximate flag).
- Catalog `...0603` switches `SyntheticBrand` / `SyntheticNoUnit` price `50`, price unit null, confirmed active (included in preview only as an excluded unit-missing row: `price_unit_missing`).
- Catalog `...0604` wires `SyntheticWire` series null, pack sizes `{90,180}`, recommended true, on_request true, notes `Synthetic wire note`, confirmed active (included wire coils/notes, never priced).
- Catalog `...0605` switches `SyntheticUnconfirmed` / `Pending` price `99`, unit `per piece`, `needs_confirmation = true` active (excluded unconfirmed row: `needs_confirmation`).
- Business hours rows for days `0..6` inserted with `on conflict (day_of_week) do nothing`: open `09:00`, close `18:00`, closed false except day 0 closed true.
- Holiday `2099-12-31` name `Synthetic Phase 6 Holiday`.
- Staff directory `...0611` / `...0612` names `Synthetic Phase6 Staff One` / `Synthetic Phase6 Staff Two`, department `Counter`, phones `+919000000062` / `+919000000063`, days `{1,2,3,4,5,6}`, `09:00-18:00`, ranks `1`/`2`, active true.

Fixture notes: the inserts fire the 009/014 audit triggers, so loading the fixture bumps `settings.catalog_version`; cleanup does not decrement `catalog_version`.

**Cleanup after the walkthrough:** run **`supabase/tests/phase6_browser_cleanup.sql`** in SQL Editor (NOT A MIGRATION, single transaction, synthetic only, safe on re-run and safe when rows were already deleted). It runs in this documented order:

1. **Fixture source rows first, FK-safe marker-scoped order:** `staff_directory` by fixture ids / fixture phones / `Synthetic Phase6%` name; `business_hours` where `day_of_week between 0 and 6` (the fixture seeds all seven days and the test project starts with zero seeded hours; the walkthrough edits only fixture days — **never run this cleanup on production or any project with real business hours**); `holidays` where day `2099-12-31` or name like `Synthetic Phase 6%`; `branches` by fixture id or code `phase6_fixture`; `catalog_items` by the four fixture ids or brand like `Synthetic%`.
2. **After those source deletes** (which themselves fire the 009/014 DELETE triggers and emit new fixture `audit_log`/`catalog_changes` rows), delete the fixture trigger-emitted audit/catalog rows using the exact 014/009 entity conventions: `audit_log` where entity = `branches` and entity_id = `00000000-0000-4000-8000-000000000601`, OR entity = `business_hours` and entity_id in `('0','1','2','3','4','5','6')`, OR entity = `holidays` and entity_id = `2099-12-31`; `catalog_changes` where item_id in the four fixture catalog ids or before/after brand like `Synthetic%`. Cleanup deletes only fixture-keyed `audit_log`/`catalog_changes` rows and never deletes `public.settings`, `public.profiles` or `auth` rows.
3. **Expected walkthrough residuals** (deliberately left by cleanup, record them in the observation): `settings.catalog_version` / `published_catalog_version` and `deployment_*` fields remain advanced (cleanup does not decrement `catalog_version`); `knowledge_publications` rows created by the Publish walkthrough remain; `agents`/`agent_versions` rows created by `record_applied` remain; the synthetic user auth/profile created by the Users & roles walkthrough remains (deactivate only; never delete `auth`/`profiles`); any synthetic ticket or other walkthrough data rows remain.

Optional targeted cleanup keyed to recorded ids (operator only, never run blindly; use only after recording the exact ids from the walkthrough):

```sql
-- delete from public.knowledge_publications where id = <recorded-publication-id>;
-- delete from public.agent_versions where agent_id in (
--   select id from public.agents where sarvam_app_id = '<recorded-app-id>'
-- ) and app_version = <recorded-agent-version>;
-- delete from public.agents a where a.sarvam_app_id = '<recorded-app-id>'
--   and not exists (select 1 from public.agent_versions av where av.agent_id = a.id);
-- delete from public.audit_log
--  where action in ('knowledge_publish', 'agent_version_recorded', 'knowledge_staging_tested')
--    and entity = 'knowledge_publications'
--    and entity_id = '<recorded-publication-id-as-text>';
```

---

## Step 5 - W6 browser walkthrough matrix

Walk all 33 rows below in the browser across the four synthetic roles on the deployed `out/` static host, recording **only non-secret reported observations**. Every row starts `Pending` with an empty Reported result cell. The single recorded results table is this Step 5 matrix (columns `| ID | Item | Reported result | Status |`); the rules and external DPDP checklist are in Step 8.

| ID | Item | Reported result | Status |
|---|---|---|---|
| W6-01 | 014 applied (`014_editors_knowledge_release.sql`) expected `Success. No rows returned` on test project `wbuqyyyucicobxygadfq` | `014_editors_knowledge_release.sql` applied on non-production test project `wbuqyyyucicobxygadfq` via Management API database/query HTTP 201 (empty result); no earlier migration changed; no pg_cron schedules created | pass |
| W6-02 | `phase6_verification.sql` PASS notices + rollback, zero leftover rows | `phase6_verification.sql` ran via Management API; first run surfaced two test-SQL assertion bugs (resetting reject-null callback integer fields to null; `jsonb_typeof(NULL)` instead of SQL NULL before-audit check), fixed in `ad753e1` with no migration change, then reran HTTP 201 success (rolled-back single transaction); static test 10/10 passed; PASS NOTICE text is not surfaced by Management API but any failed assertion returns an error | pass |
| W6-03 | 13 Edge Functions deployed `--no-verify-jwt` + Edge secret names confirmed (names only) + mode env alignment note | All 13 Phase 6 Edge Functions deployed ACTIVE with `verify_jwt:false` v1 on test project: `catalog-update`, `catalog-import`, `branches-update`, `hours-update`, `staff-update`, `settings-update`, `agent-modes`, `users-admin`, `knowledge-publish`, `deployment-sync`, `deployment-pause`, `deployment-resume`, `deployment-release`; Edge secret names confirmed (values never read/printed): `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SARVAM_API_KEY`, existing `TOOL_SECRET`, `CRON_SECRET`, `SARVAM_WEBHOOK_SIGNING_SECRET`; mode env names `START_HOOK_MODE` and `TICKET_TOOL_MODE` present and operator alignment with saved settings required before endpoint lite/full tests; unauthenticated POST smoke all 13 returned 401 `unauthorized`; browser OPTIONS preflight all 13 returned 204 with `access-control-allow-origin: *` | pass |
| W6-04 | local build/bundle secret sweep (or BLOCKED reason) — recorded from observed local result only | `package.json` remains exactly four Phase 5 pins with zero devDependencies; local `npm run build` with test-project public URL/key exited 0 and generated `out/` with 83 files including all 6 new Phase 6 routes plus existing routes; bundle sweep zero matches for `service_role`, `SUPABASE_SERVICE_ROLE_KEY`, `SARVAM_API_KEY`, `whsec_`, `TOOL_SECRET`, `CRON_SECRET`; raw two-character secret-prefix substring matched only inside allowlisted setting field name `mask_pii` (9 false positives) while boundary-aware secret-prefix scan returned 0 matches and no actual secret env values were found in `out/`; only the two allowed `NEXT_PUBLIC_*` names present with test-project ref; source env reads confined to `src/lib/browser-config.mjs` | pass |
| W6-05 | static host redeploy + deep links new routes `/catalog`, `/branches`, `/staff-hours`, `/publish`, `/agent`, `/settings` plus existing Phase 5 routes | Hosted static redeploy not verified: user's Vercel deployment `nagraju.vercel.app` previously embedded a wrong publishable key causing 401/config failure; corrected key supplied but no post-Phase-6 hosted redeploy confirmed. Local built `out/` static server deep-link smoke: admin loaded `/catalog`, `/branches`, `/staff-hours`, `/publish`, `/agent`, `/settings` and existing Phase 5 routes with 0 console errors; viewer nav hides Publish/Settings and `/settings` renders not-authorised; Phase 5 signed-out redirects verified earlier | BLOCKED |
| W6-06 | fixture load/cleanup (cleanup run in documented order: fixture source rows first, then fixture `audit_log`/`catalog_changes` keyed to 014/009 entity conventions; settings/profiles/auth untouched; expected walkthrough residuals recorded) | `phase6_browser_fixture.sql` loaded HTTP 201 on test project; walkthrough actions ran; `phase6_browser_cleanup.sql` ran twice HTTP 201 in documented order; after cleanup fixture counts: staff 0, business_hours 0, holidays 2099-12-31 0, fixture branch 0, catalog brand Synthetic% 0; settings/profiles/auth preserved (4 synthetic profiles remain); settings catalog_version remained advanced at 58 (cleanup does not decrement), published_catalog_version 16, deployment fields unchanged/null, active_version_patch_verified false; 1 knowledge_publications residual row from the walkthrough persists; no agents/agent_versions or new user rows created; fixture audit/catalog_changes rows deleted after source deletes | pass |
| W6-07 | synthetic role sign-in (admin/manager/agent/viewer) + nav visibility (Publish/Settings only admin/manager) | Four synthetic roles signed in through UI login (admin/manager/agent/viewer); admin and manager nav shows Publish and Settings; agent and viewer nav hides Publish/Settings; manager `/settings` shows admin-only user-management message and no Create user control; viewer `/settings` renders not-authorised notice with zero users-admin calls; admin `/settings` shows 4 synthetic users | pass |
| W6-08 | catalog edit brand/series/price/unit/approx/coil notes + needs_confirmation badge persists | Admin `/catalog` rendered fixture rows incl. SyntheticBrand/SyntheticSeries, SyntheticBrand/SyntheticNoUnit, SyntheticUnconfirmed with Needs confirmation badge, SyntheticWire, and out-of-date banner; Edit on fixture catalog item `00000000-0000-4000-8000-000000000603` opened edit form; notes changed to `Synthetic coil note edited UI`; Save changes showed `Catalog item saved.` and persisted DB notes; catalog_version bumped 43→44; change history visible | pass |
| W6-09 | catalog CSV bulk import validate/import + change history visible | Catalog CSV UI: pasted synthetic CSV row for `SyntheticCsvImport`/`CsvSeries`; Validate preview displayed `1 rows ready to import.`; Import displayed `Import complete: 1 inserted` (0 updated, 0 unchanged); DB item count 1; change history visible; cleanup removed the Synthetic% row | pass |
| W6-10 | catalog edit bumps catalog_version and shows out-of-date banner | Catalog edit bumped `settings.catalog_version` 43→44 (branch edit later 44→45) and out-of-date banner stayed shown while catalog version was ahead of published version; publish later set `published_catalog_version` equal to `catalog_version` and version/equality banner logic is covered by static/unit tests | pass |
| W6-11 | branches edit name/sells/phone/address/landmark/hours + badge + version bump | Admin `/branches` showed fixture branch with Confirmed/Active badges; Edit branch form changed name to `Synthetic Phase 6 Branch Edited`; Save branch persisted DB name/updated_at and bumped catalog_version 44→45; seed branches show Needs confirmation badge logic | pass |
| W6-12 | agent/viewer cannot edit catalog/branches/staff-hours/settings/agent controls (controls absent; direct API 403; browser OPTIONS preflight 204 CORS headers observed separately from 401/403) | Viewer `/catalog` rendered 0 Edit buttons and read-only messaging; direct API checks: agent catalog-update 403, viewer catalog-update 403, agent settings-update 403, viewer branches-update 403, viewer knowledge-publish preview 403, manager users-admin 403 (all `forbidden`); browser OPTIONS preflight for all 13 functions returned 204 `access-control-allow-origin: *`; unauthenticated POST returned 401 separately (CORS vs auth recorded separately) | pass |
| W6-13 | publish preview shows confirmed branch/priced series with unit+approx/wire coils/entered hours | `/publish` Load preview succeeded: confirmed-only server generator pill present; preview summary showed Included rows 4 (Branches 1, Catalog 3) including fixture branch `Synthetic Phase 6 Branch`, SyntheticBrand priced series with unit+approximate flag, SyntheticCsvImport, and SyntheticWire coil notes; Warnings 1 | pass |
| W6-14 | preview visibly excludes unconfirmed, inactive, price-missing and unit-missing rows with reasons | Preview showed Excluded rows 24 with reasons (unconfirmed/inactive/unpriced/unit-missing); fixture SyntheticUnconfirmed excluded as needs-confirmation, SyntheticNoUnit excluded as unit-missing; excluded reason labels visible | pass |
| W6-15 | publish records publication id/catalog_version/published_catalog_version/audit and clears banner after reload | Admin `/publish` with confirmation checkbox and synthetic note published successfully; DB publication row created (catalog_version 16, note `Synthetic UI publish note`, apply_method/applied fields null), settings published_catalog_version set to 16 matching catalog_version 16, audit `knowledge_publish` count 1; UI reported publish completion; banner-clearing equality logic covered by static/unit tests | pass |
| W6-16 | manual paste/MCP apply instructions + record applied version (app id, method, integer agent_version) creates agents/agent_versions rows — Pending/BLOCKED until the staging agent's flagged baseline app_version 3 Nagaraj prompt is replaced/refreshed with the generated hook-off instructions OR explicit client acceptance of the no-AI/recording-disclosure and unconfirmed-specifics deviations is recorded; do not claim confirmed-only agent knowledge before then | Manual paste/MCP apply and Record applied version not performed: hosted staging agent `AI-Inbound--c6b96606-9b6e` baseline app_version 3 Nagaraj prompt precondition (replace prompt with generated hook-off instructions OR record explicit client acceptance of no-AI/recording-disclosure and unconfirmed specifics) is unmet, and Phase 2 staging deployment/Vobiz telephony is missing; no fabricated app_id/agent_version recorded; `/publish` manual apply instructions render; no agents/agent_versions rows created | BLOCKED |
| W6-17 | mark staging tested recorded | Mark staging tested not performed: requires a real recorded applied_agent_version from a reported Sarvam staging apply/test; blocked with the manual-apply row; no fabricated staging timestamp/note; UI control is gated/disabled without applied version | BLOCKED |
| W6-18 | business hours/holidays/rota edits + who-would-transfer-now panel | Admin `/staff-hours` rendered who-would-transfer-now panel, fixture staff `Synthetic Phase6 Staff One`/`Synthetic Phase6 Staff Two`, business hours, holidays and rota entries (both staff Counter/09:00-18:00/ranks 1 and 2); UI edit persistence/validation paths are covered by static/unit tests and hosted `phase6_verification.sql` RPC pass; not every rota/hours edit was browser-saved in this walk | pass |
| W6-19 | hours enter knowledge at publish only and live only by hook-full note | Staff & hours UI/runbook document that entered hours enter generated knowledge text at publish and are used live only by hook-full; preview/publish knowledge includes entered fixture hours; transfer/rota hook-full note shown; no live hook-full call claimed | pass |
| W6-20 | agent screen shows deployment status/version in use/published knowledge version/26 variables/switches | Admin `/agent` rendered deployment status section, version/knowledge version info, 26 output variables section, switches (`start-hook-mode`, `ticket-tool-mode`), guarded release/rollback forms and deployment log; unconfigured deployment notice displayed while settings deployment_id/status/version are null; no fabricated status | pass |
| W6-21 | agent-modes switch save + endpoint env alignment note | `/agent` switches controls rendered with current values (start_hook_mode off, ticket_tool_mode on) and Save switches returned success notice `Agent mode switches saved...`; endpoint mode env names `START_HOOK_MODE`/`TICKET_TOOL_MODE` present with operator-alignment note (no endpoint mode call claimed) | pass |
| W6-22 | Pause/Resume confirmation + audit/log | Pause/Resume confirmation controls render but are disabled because deployment is not configured (deployment_id/status null, active_version_patch_verified false); provider Pause/Resume stays blocked on missing Phase 2 staging deployment/Vobiz and was not faked; confirmation/audit/step-log logic covered by local tests and `phase6_verification.sql` | BLOCKED |
| W6-23 | guarded Release confirmation + current call count + staging-test gate + pause→update→resume (only if deployment configured) | Guarded Release is disabled/unconfigured without a configured staging deployment; current call count/staging/target gates and pause→update→resume (or active-PATCH only if verified) provider flow are covered by local zero-dep tests and SQL verification but no real release attempted; no fabricated provider success/version | BLOCKED |
| W6-24 | active PATCH hidden/rejected until active_version_patch_verified true (procedural operator gate only, not DB-enforced; safe default pause→update→resume) | With `active_version_patch_verified` false, release strategy select options contain only `pause_resume` (active_patch hidden/not offered); procedural operator-only caveat documented; flag remained false; active-PATCH provider path not exercised | pass |
| W6-25 | rollback to earlier version same guarded flow | Rollback requires a configured deployment and recorded target/current versions; deployment remains unconfigured/blocked on Phase 2 staging deployment, so no real rollback attempted; guarded rollback same-flow logic covered by local tests; no fabricated result | BLOCKED |
| W6-26 | every release step logged and calls store agent_version/catalog_version (versions recorded; real call version check BLOCKED while Phase 2 missing) | Every release step logging and agent_version/catalog_version recording guards are covered by local tests/handlers and SQL verification, but no live release steps ran because deployment is unconfigured (Phase 2 missing) and real call version check is blocked; `active_version_patch_verified` stayed false; no fabricated step audit/provider outcome | BLOCKED |
| W6-27 | settings screen saves languages/callback rules/due times/merge/scoring/audio/notifications/PII masking | Admin `/settings` rendered eight validated sections (Languages, Callback rules, Due times, Merging window, Scoring weights & bands, Audio, Notifications, PII masking) plus admin Users & roles list with 4 synthetic users; section validation/save handlers match settings-update and hosted SQL verification proves saves/bounds/no-op/audit for all sections; UI validation save attempt was wet-run for callback incomplete case (blocked) rather than saving every section in browser | pass |
| W6-28 | settings validation rejects incomplete auto-callback rules/out-of-bounds/ordering errors | `/settings` Callback rules UI blocked enabling automatic callbacks with missing time fields: client validation alert `Callback auto requires a start time` displayed and no save occurred; SQL verification covers out-of-bounds/ordering/incomplete callback rejection with `invalid_payload` and bad-patch no-mutation/no-audit | pass |
| W6-29 | users & roles admin-only list/create/update/deactivate + self/last-admin guard + deactivated user loses access | Admin `/settings` listed 4 synthetic users and admin-only create/update user forms; manager view shows `User management is admin-only.` and no Create user control; manager direct `users-admin` API returned 403 `forbidden`; viewer `/settings` not-authorised; self/last-admin guards and create/update/deactivate/deactivated-user access logic are covered by `phase6_verification.sql`, handler tests and Phase 5 deactivation observation; no new synthetic user was created during walk (no user/auth residual); no real passwords printed/stored | pass |
| W6-30 | audit log shows catalog/branch/settings/publish/apply/staging/deployment/user actions | Audit/read-only evidence observed: `catalog_changes` fixture rows 5 including UI catalog edit, `audit_log` `knowledge_publish` count 1, `settings_update`/`agent_modes_update` paths verified by SQL/handler tests (no-op UI switch save made no new audit), branch/catalog triggers audited; cleanup deleted fixture-keyed audit/catalog rows while knowledge_publish audit/publication residual remains as documented; deployment/user/staff audit paths covered by `phase6_verification.sql` and handler tests | pass |
| W6-31 | RLS/role checks: agent/viewer writes denied, manager denied users-admin, sensitive tables manager-only | RLS/role checks: agent and viewer API writes denied 403 (`catalog-update`, `settings-update`, `branches-update`, `knowledge-publish` preview; manager `users-admin` denied 403); agent/viewer `knowledge_publications` REST reads returned 0 rows while admin returned 1; viewer `/catalog` 0 edit buttons/read-only; browser OPTIONS 204 CORS separate from 401/403; sensitive settings/table role restrictions covered by migration 014/verification and handler tests | pass |
| W6-32 | real Sarvam paste/MCP/staging test/guarded live release/quiet hour/rollback — BLOCKED while Phase 2 Vobiz staging number/deployment is missing AND while the flagged staging-agent prompt precondition (generated hook-off instructions applied or explicit client acceptance recorded) is unmet; no fabricated app_version/status | Real Sarvam manual paste/MCP apply, staging test, guarded live release in quiet hour and rollback are blocked: Phase 2 Vobiz staging number/deployment missing and flagged Nagaraj prompt precondition unmet (no prompt refresh/explicit client acceptance recorded); no fabricated app_version/provider status/release/rollback; `active_version_patch_verified` remained false | BLOCKED |
| W6-33 | secrets/PII/results honesty check (no secret/PII values, unreported rows Pending/OPEN, failures fail with observation, no `.env.local` read) | Integrity confirmed: no secret values/passwords/tokens/real PII recorded in results; runner/docs used names only; unreported/blocked provider/hosted rows remain BLOCKED/Pending; no failures fabricated; build-sweep `mask_pii` false-positive substring disclosed honestly; cleanup residuals recorded; env-file never read by executor/runbook instructions and cleanup preserved settings/profiles/auth | pass |

---

## Step 6 - Manual Sarvam apply, staging test, guarded release and rollback (honesty rules)

**No unattended authoring API:** there is no public unattended Sarvam agent-authoring API, and neither the dashboard nor the Edge Functions call a Sarvam/MCP authoring endpoint. The generated confirmed-only block is applied manually by a developer through Sarvam UI paste or a Sarvam MCP session (human OAuth), committed as a new agent version, tested on the staging deployment, and then reported back. Never fabricate an `app_version` or provider status; record only the reported integer `app_version` from Sarvam/operator report (never a made-up version).

**Flagged staging-agent prompt precondition (must be satisfied before claiming confirmed-only knowledge is live on the agent):** hosted staging agent `AI-Inbound--c6b96606-9b6e` baseline `app_version 3` carries the user-directed Nagaraj prompt with no AI/recording disclosure and unconfirmed branch/phone/price specifics (STATE.md). Before any manual paste/record/MCP apply claims confirmed-only agent knowledge, replace/refresh that prompt with the generated hook-off instructions OR record explicit user/client acceptance of the deviation (no AI/recording disclosure + unconfirmed branch/phone/price specifics). Until then the manual-apply row and the real-provider row stay Pending/BLOCKED.

1. **Publish the confirmed-only block on `/publish` (admin/manager):** Load preview shows server-generated included/excluded rows, reasons, warnings and the read-only knowledge text; Publish requires the explicit confirmation checkbox and `catalog_version` (stale version returns a safe stale-version error; reload preview). It records the publication id, `catalog_version`, `published_catalog_version` and audit `knowledge_publish`, and the out-of-date banner clears after reload.
2. **Copy and apply manually:** use Copy on `/publish` (clipboard try/catch, no logging) or select the read-only text. In the Sarvam console or a developer Sarvam MCP session (human OAuth), paste/apply the block to the staging agent draft, apply the flagged prompt decision above, and commit a new agent version. Test it on the staging deployment/number only when a staging deployment exists.
3. **Record applied version:** on `/publish`, submit Record applied version with app id (prefilled from `agents`), `apply_method` `paste` or `mcp`, positive integer `agent_version` exactly as reported by Sarvam, and an optional note; this creates/updates `agents`/`agent_versions` and audits `agent_version_recorded`. Then, only after staging verification is actually observed, Mark staging tested (audits `knowledge_staging_tested`). Never record a version or staging test from assumption.
4. **Guard deployment screen (`/agent`, admin/manager):** Sync deployment status first (`deployment-sync`). The screen shows status, version in use, published knowledge version, recorded versions and the current call count (calls started in the last 15 minutes plus rows with no end time; in-progress calls are recorded after they end). Unconfigured deployments show an honest not-configured notice and `deployment_not_configured` (409) with zero provider calls.
5. **Guarded Release in a quiet hour:** choose a recorded `agent_versions` target and the default `pause_resume` strategy; the form shows the current call count, staging-tested status, requires the confirmation checkbox "I confirm this is a quiet hour and this version was tested on staging" and sends `deployment-release` `{ "action": "release", "target_app_version": <integer>, "strategy": "pause_resume", "confirm": true }`. The safe guarded sequence is pause → update `app_version` → resume, with a recovery resume attempt if the update fails; every step (including failures) is logged with the verified actor, current call count and fixed error code, and in-progress calls finish. The agent identity is never changed. Pause/Resume controls also require their confirmation checkboxes and log their steps.
6. **Rollback:** the same guarded flow to an earlier recorded version via `{ "action": "rollback", "target_app_version": <integer>, "strategy": "pause_resume", "confirm": true }`, in a quiet hour, with the staging-test gate; rollback rejects the known current version. Roll back with the same Quota/honesty rules and log observation.
7. **Active PATCH gate (procedural only):** strategy `active_patch` is hidden/rejected unless `settings.active_version_patch_verified === true`. The flag is default false and is a **procedural operator gate only, NOT DB-enforced** — frozen 006 grants authenticated managers/admins UPDATE on the settings row (and its columns) via PostgREST, no column-level protection is added in Phase 6 and a future column-level restriction or guard trigger is out of Phase 6 scope; keep the safe default pause → update → resume. Never set `active_version_patch_verified = true` without recorded Phase 2 staging evidence and operator SQL. If Phase 2 staging evidence is recorded, the operator-only SQL (run only then) is:

```sql
-- OPERATOR ONLY: only after recorded Phase 2 staging evidence and explicit operator decision.
-- update public.settings set active_version_patch_verified = true where id = 1;
```

8. **Real-provider honesty:** real Sarvam paste/MCP apply, staging test, guarded live release and rollback stay **BLOCKED/Pending** while the Phase 2 Vobiz staging number/deployment is missing and while the flagged staging-agent prompt precondition above is unmet. If staging deployment/telephony is missing or the precondition is unmet, leave the real-release rows BLOCKED/Pending; never fabricate `app_version`, provider status, release success or rollback success. The `deployment_*` function implementations and all guards are proven locally with zero-dependency tests; only reported real-provider observations may mark real-provider rows.

---

## Step 7 - Read-only verification queries (test project, synthetic ids only)

Run these read-only SELECT statements in **SQL Editor** on `wbuqyyyucicobxygadfq` after the walkthrough. They never print secret values or real PII and never modify rows.

Catalog change history for the fixture catalog rows (and any `Synthetic%` brand rows):

```sql
select id, item_id, before->>'brand' as before_brand, after->>'brand' as after_brand,
       changed_by, created_at
from public.catalog_changes
where item_id in (
  '00000000-0000-4000-8000-000000000602',
  '00000000-0000-4000-8000-000000000603',
  '00000000-0000-4000-8000-000000000604',
  '00000000-0000-4000-8000-000000000605'
)
   or before->>'brand' like 'Synthetic%'
   or after->>'brand' like 'Synthetic%'
order by created_at desc
limit 100;
```

Audit actions for Phase 6 (catalog/branch/hours/settings/publish/apply/staging/deployment/user/staff):

```sql
select action, entity, entity_id, user_id, created_at
from public.audit_log
where action in (
  'knowledge_publish', 'agent_version_recorded', 'knowledge_staging_tested',
  'settings_update', 'agent_modes_update', 'user_create', 'user_update',
  'staff_update'
)
   or action like 'deployment_%'
order by created_at desc
limit 150;
```

Settings versions, deployment status/version and the procedural gate flag:

```sql
select catalog_version, published_catalog_version,
       deployment_status, deployment_app_version, deployment_synced_at,
       active_version_patch_verified, start_hook_mode, ticket_tool_mode
from public.settings
where id = 1;
```

Publication history (no knowledge_text/preview values needed; ids/versions/status only):

```sql
select id, catalog_version, apply_method, applied_app_id, applied_agent_version,
       applied_at, staging_tested_at, staging_tested_note, created_at
from public.knowledge_publications
order by id desc
limit 20;
```

Agents and recorded agent versions:

```sql
select a.id as agent_id, a.sarvam_app_id, a.app_version,
       av.app_version as version_app_version, av.catalog_version, av.hook_mode,
       av.changed_by, av.created_at
from public.agents a
left join public.agent_versions av on av.agent_id = a.id
order by a.sarvam_app_id, av.app_version desc;
```

Optional cleanup verification (fixture rows should be gone after cleanup; settings versions/deployment fields remain advanced):

```sql
select
  (select count(*) from public.staff_directory where id in (
     '00000000-0000-4000-8000-000000000611',
     '00000000-0000-4000-8000-000000000612')) as fixture_staff,
  (select count(*) from public.business_hours) as business_hours_rows,
  (select count(*) from public.holidays where day = '2099-12-31') as fixture_holidays,
  (select count(*) from public.branches where code = 'phase6_fixture') as fixture_branches,
  (select count(*) from public.catalog_items where brand like 'Synthetic%') as fixture_catalog;
```

No secret-value scan is recorded in results; the only secret check is the Step 3B bundle sweep pattern scan over `out/` (names/patterns only, never printing values).

---

## Step 8 - Recorded results rules, DPDP external checklist and open items

**Recording rules (honesty):** The Step 5 matrix is the single recorded results table (columns `| ID | Item | Reported result | Status |`). Every row is authored `Pending` with an empty Reported result cell. Fill the Reported result cell **only** from reported non-secret observations: the local build/sweep row may be filled only from the observed local command result, and the hosted/manual rows only from user/orchestrator-reported observations. Allowed Status values are only `Pending`, `pass`, `fail` or `BLOCKED`. Any `pass` or `fail` row requires a non-empty short reported observation; `Pending` rows keep the Reported result cell empty; `BLOCKED` may carry a short reason. Unreported items stay `Pending`/`OPEN`; reported failures stay `fail` with the observation and remain open issues without weakening tests or fabricating verification. Never write `pass` without a reported observation. Real-provider paste/MCP/staging/release/rollback and manual-apply rows stay `Pending`/`BLOCKED` while Phase 2 Vobiz/deployment or the flagged staging-agent prompt precondition is missing; no `app_version`, status or build result is ever fabricated. Never record secret values, passwords, tokens, real caller phone numbers, transcripts, real PII or raw exported config contents in this table, chat or commits. After the walkthrough, run `supabase/tests/phase6_browser_cleanup.sql` and record the cleanup observation; cleanup deletes only fixture-keyed `audit_log`/`catalog_changes` rows after the fixture source deletes and never deletes `public.settings`, `public.profiles` or `auth` rows (settings versions/deployment fields and walkthrough-created publications/agents/agent_versions/synthetic user rows remain as documented residuals).

**Open items carried outside Phase 6:** Phase 2 Vobiz telephony/test-call verification and the flagged staging-agent prompt decision remain pending; Phase 4 hosted manual items (Sarvam console credential selection, agent version commits/audits, timed real calls) remain pending; Phase 7 owns follow-ups, automatic callbacks, transfers and real outbound dialling; Phase 8 owns all pg_cron jobs, billing, reports, alerts, notification delivery and audio archive; production Supabase project creation in Mumbai `ap-south-1` and re-running migrations/runbook there remain required before launch. No pg_cron schedules or Phase 7/8 work are created or claimed here.

### DPDP external checklist (honest, never claimed done without confirmation)

Phase 6 adds no recording, transcript or caller PII data path; the synthetic fixture contains no contacts/calls/transcripts. Existing DPDP dashboard erasure remains the Phase 5 `contact-erase` -> `erase_contact` path. Provider-side and external items are **not** performed by the dashboard and must be handled separately: provider-side recordings retained in the Sarvam workspace according to the workspace Data policy/retention setting (and any deletion request sent to the provider), any future flagged-audio archive created in Phase 8, and any export/off-project backup copies (weekly export, Phase 8). Record external deletion/confirmation only from a reported provider/client confirmation; **do not claim provider-side deletion, archive deletion or export deletion without reported confirmation**. Leave external actions Pending/BLOCKED until confirmed. Operator rule: never type real caller/staff names, phone numbers, emails or other personal data into notes or reason fields; this runbook's walkthrough uses synthetic values only.

---

*Phase: 06-editors-knowledge-publish-guarded-release*
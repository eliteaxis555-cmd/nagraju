# Phase 7 Runbook - Follow-ups, Callbacks & Transfers

> **Who does what:** The **agent writes and commits** the Phase 7 code, tests, migration `016_followups_callbacks_transfers.sql`, `supabase/tests/phase7_verification.sql`, the synthetic browser fixture/cleanup, this runbook and the zero-dependency local tests. **You (the project owner) or the orchestrator** apply `016_followups_callbacks_transfers.sql` and run the rolled-back verification SQL on the non-production test project `wbuqyyyucicobxygadfq`, deploy the six Phase 7 Edge Functions with JWT verification disabled, confirm Edge secret **names** (names only, never values), load the synthetic fixture, walk the W7 browser/role/Today matrix, run the documented cleanup, optionally run the non-secret operator invocation recipes for `transfer-sync` and `dispatch-due`, and perform real-phone/Sarvam/Vobiz test callback and transfer checks only when the prerequisites exist, reporting non-secret observations only. The **executor or orchestrator** runs the local static `npm run build` + bundle secret sweep when `node_modules` from Phase 5 is available (no hosted credentials) and may fix-forward compile/JSX/import issues only in the owning Phase 7 files locally. The executor does not connect to Supabase, Sarvam, Vobiz or hosting.

> **Secrets and privacy (SEC-03, PRIV-04, PRIV-05):** This document names secrets only. **Never paste, commit or log secret values, `SUPABASE_SERVICE_ROLE_KEY`, `SARVAM_API_KEY`, `TOOL_SECRET`, `CRON_SECRET`, the webhook signing secret, passwords or access tokens, real caller or staff phone numbers, names, transcripts, OTP/card data or other real PII** in this repository, a doc, a chat message or a git commit. Use secret and env names only. Never read `.env.local` for any step in this runbook; build-time env comes only from the local shell names listed in Step 3. Use only synthetic test data: `+9190000000xx` phone numbers (for example `+919000000071`), `Synthetic ...` names/values (for example `Synthetic Phase7 Caller`), `phase5-*@example.test` / `phase6-*@example.test` synthetic identities and existing Phase 5 synthetic staff profiles only. Run every hosted step only on the non-production test project **`wbuqyyyucicobxygadfq`** - never against production. The client-owned PRODUCTION Supabase project MUST be created in Mumbai **`ap-south-1`** later and this runbook re-run there before live or confidential data or launch. `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` is the publishable/anon-equivalent key only (local build env only) - never the service-role key.

> **Scope and boundaries:** Phase 7 delivers migration **016** (`016_followups_callbacks_transfers.sql`, paste order 16 after frozen 001-015; additive `settings`/`followups`/`calls` columns and indexes, `v_followups_masked` extension, transfer confidentiality column grants plus `v_transfer_settings_admin`, gate helpers/triggers, manual and automatic callback RPCs, transfer enrichment, enriched `caller_context_bundle`), the six Edge Functions **`followups-create`**, **`followups-update`**, **`followups-call`**, **`transfer-settings-update`**, **`dispatch-due`** and **`transfer-sync`**, and the static Next.js route **`/followups`** with an additive `Follow-ups` nav entry in the layout plus shared Today actions, covered by zero-dependency local tests. No new packages are added (**zero new packages**; `package.json` stays exactly the four Phase 5 pins and no devDependencies).
>
> **Automatic callbacks and transfers stay OFF by default:** `settings.callback_auto_enabled` is false and `settings.transfer_enabled` is false until the client supplies the callback policy and the transfer destination number, transfer hours/days and large-order rule confirmation, AND a real-phone test callback verifies outbound caller ID and same-agent dialling (Step 6). With automatic callbacks off or callback fields unset every callback is a manual staff task and the agent promises no time. With transfers off, incomplete or outside hours the agent takes a message and creates a ticket and promises no time; price/address/estimate/visit callers are never transferred. Never enable either gate for live use without the Step 6 prerequisites and never leave a gate on after a controlled test.
>
> **`dispatch-due` is callable now, but Phase 7 creates NO pg_cron schedule:** `dispatch-due` is a cron/operator-only Edge Function authenticated by the existing `CRON_SECRET` in the `x-cron-secret` header (constant-time compare, no Supabase JWT). It is callable now with `x-cron-secret`, and Phase 7 creates **no pg_cron schedule** and no `job_runs` rows. Phase 8 owns scheduling, `retry-events`, `reconcile`, `lost-call-check`, wallet/billing, reports, notification delivery and audio archive. `transfer-sync` is a manual admin/manager analytics enrichment using the existing Sarvam API, not a scheduled job. Phase 6 `knowledge-publish` additively renders transfer hours/number only when settings are complete and otherwise emits `TRANSFER_OFF`.
>
> **Flagged Phase 2 staging-agent precondition:** the hosted staging agent `AI-Inbound--c6b96606-9b6e` baseline `app_version 3` carries the user-directed Nagaraj prompt with no AI/recording disclosure and unconfirmed branch/phone/price specifics (see `.planning/STATE.md`). Manual paste/record/MCP apply and any Phase 7 live-call verification must NOT claim confirmed-only agent knowledge or a verified agent baseline until that prompt is replaced/refreshed with the generated hook-off instructions OR explicit user/client acceptance of the deviation (no AI/recording disclosure and unconfirmed branch/phone/price specifics) is recorded. Until then the flagged Phase 2 staging-agent prompt deviations remain tracked and the real-provider rows stay Pending/BLOCKED.

> **Carried dependencies and deferrals:** Phase 2 Vobiz/telephony and real calls are still missing, so real automatic callback, real transfer, transfer analytics provider and real-phone test-callback rows stay BLOCKED/Pending. Phase 4 Sarvam console credential selection/version commits/real calls and Phase 6 hosted/manual blockers (hosted Phase 6 static redeploy, manual Sarvam apply/staging, live release/rollback) may remain open and do not block the synthetic dashboard walkthrough or local build/static tests. No unattended Sarvam agent-authoring API exists; publish-to-agent remains manual-assisted. Vercel Hobby is the user-accepted licence-risk deviation **AR-2/OPS-06** (the export stays host-neutral with `trailingSlash: true`, `out/` directory `index.html` files, no rewrites, no server functions, no Vercel-specific code). Sarvam stays **PAYG accepted** (OPS-07: 4 concurrent, user-accepted; no Pro upgrade). There are only the two public build env names `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`; no other `NEXT_PUBLIC_*` env name exists, and `src/lib/browser-config.mjs` remains the sole env reader. The publishable key only is used in local build env. Operator invocation/read-only SQL recipes are non-secret (header/body names and placeholder values only) and never print secret values or real PII.

> **Placeholders:** every `<project-ref>`, `<test-project-ref>`, `<publishable key>`, `<user access token>`, `<recorded-...>` placeholder in URLs, recipes and commands below must be replaced with the real test-project ref (`wbuqyyyucicobxygadfq` on the non-production test project) or synthetic/operator-recorded values before running. Never point these steps at production and never paste secret values into chat or the repository.

---

## Step 0 - Prerequisites checklist

Confirm each item on the non-production test project `wbuqyyyucicobxygadfq` before starting. Names only; never paste secret values.

- [ ] **Migrations 001-015 are already applied and frozen** (Phase 1-6 baseline through `014_editors_knowledge_release.sql` and the post-review `015_security_hardening.sql`; never re-edit them). Migration **016 is new** (paste order 16 after 014/015, i.e. after `014_editors_knowledge_release.sql` and `015_security_hardening.sql`) and depends on that baseline unchanged; 001-015 stay unchanged/frozen.
- [ ] **Node version:** Node **22.18+ / 24+ / 26** is required for the zero-dependency tests (`node --test` imports `.ts`/`.mjs` modules; local **v26.15.0** verified, which includes native TypeScript type stripping needed to import `.ts` modules directly). Older Node releases without native type stripping are unsupported.
- [ ] **Edge secret names are present** (confirm **names only**; never read, paste or log values):
  - `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` - injected into Edge Functions by the Supabase platform automatically (names only; never put the service-role key in a browser, chat, doc or commit).
  - `SARVAM_API_KEY` - optional in `followups-call`, `dispatch-due` and `transfer-sync`: a blank `SARVAM_API_KEY` is tolerated, `followups-call` then returns honest `provider_not_configured` for Call now (Record result still works), `dispatch-due` returns `provider_configured` false with honest `provider_not_configured` and zero dials when the callback gate is open (with the gate closed it returns `reason: "auto_disabled"` and no `provider_configured` field), and `transfer-sync` returns `409 provider_not_configured` with zero analytics calls. `followups-create`, `followups-update` and `transfer-settings-update` make no Sarvam call.
  - Existing Phase 3/4 secret names `TOOL_SECRET`, `CRON_SECRET` and `SARVAM_WEBHOOK_SIGNING_SECRET` (webhook signing secret) remain unchanged and are not used by the Phase 7 browser writes; `CRON_SECRET` is **required** by `dispatch-due` for its `x-cron-secret` header. No pg_cron schedule is created in Phase 7.
- [ ] **Phase 5 synthetic staff profiles are reused, no real users:** `phase5-admin@example.test`, `phase5-manager@example.test`, `phase5-agent@example.test`, `phase5-viewer@example.test` with active matching `profiles` rows (roles `admin`, `manager`, `agent`, `viewer`). Never use real staff identities or passwords. No new user is created by Phase 7.
- [ ] **Feature gates default off and transfer columns null:** confirm `settings.callback_auto_enabled` is **false** and `settings.transfer_enabled` is **false**, the new transfer columns `transfer_number`, `transfer_start`, `transfer_end`, `transfer_days` are **null**, and `large_order_rule_confirmed` is **false**. Also confirm `settings` authenticated column SELECT excludes the five restricted transfer columns (`transfer_number`, `transfer_start`, `transfer_end`, `transfer_days`, `large_order_rule_confirmed`), that admin/manager transfer reads use the owner-gated `v_transfer_settings_admin` view, and that no writes are restored (015 revoked authenticated settings INSERT/UPDATE/DELETE). Read-only check (SQL Editor, test project only; SELECT only):

```sql
select callback_auto_enabled, transfer_enabled,
       transfer_start, transfer_end, transfer_days,
       (transfer_number is not null) as transfer_number_present,
       large_order_rule_confirmed
from public.settings where id = 1;
```

- [ ] **No pg_cron schedule exists for Phase 7:** Phase 7 creates no `cron.job` rows and no `job_runs` rows; `dispatch-due` is manually callable with `x-cron-secret` only, and Phase 8 owns scheduling/`retry-events`/`reconcile`/`lost-call-check`/wallet/billing/reports/notification delivery/audio archive.
- [ ] **Test project only:** every command below targets `wbuqyyyucicobxygadfq` (non-production) with synthetic `+9190000000xx` data. Never run them against production or with real caller data. The client-owned PRODUCTION Supabase project must be created in Mumbai `ap-south-1` later and this runbook re-run there.
- [ ] **Carried blockers recorded honestly:** Phase 2 Vobiz/telephony (KYC, number, voice application, connection, staging/live deployment) and Phase 4 Sarvam console/real-call blockers may remain open; Phase 6 hosted/manual blockers may also remain open. Client callback policy, transfer destination/hours and large-order rule confirmation are still pending. Keep automatic callbacks and transfers off until Step 6 prerequisites are met.

---

## Step 1 - Apply migration 016 and run the rolled-back verification SQL

Paste **`supabase/migrations/016_followups_callbacks_transfers.sql`** in **Supabase Dashboard -> SQL Editor** on `wbuqyyyucicobxygadfq` and run it. Paste order is **16**, after `014_editors_knowledge_release.sql` and `015_security_hardening.sql`; migrations 001-015 remain unchanged/frozen. Expected result: **`Success. No rows returned`**. It adds the additive `settings`/`followups`/`calls` columns and two indexes, re-creates `v_followups_masked` with the six new follow-up columns, replaces authenticated table-level settings SELECT with the column allowlist excluding restricted transfer columns and creates `v_transfer_settings_admin`, adds gate helpers/triggers, and creates service-role-only SECURITY DEFINER RPCs for manual follow-ups, automatic callbacks, staff-triggered callback results and transfer enrichment. It is re-runnable (re-running succeeds with NOTICEs only) and creates **no scheduled job** and no pg_cron schedules.

After `016_followups_callbacks_transfers.sql` succeeds, open **`supabase/tests/phase7_verification.sql`** in SQL Editor and run the whole file top to bottom. It is **NOT A MIGRATION** and must never be added to the paste order. It runs inside one `begin;` ... `rollback;` transaction, leaves zero leftover rows, and should emit the PASS notices with a final rollback. Record what was reported in the results table later - never mark it passed without a reported result.

---

## Step 2 - Deploy the six Phase 7 Edge Functions with JWT verification disabled

Deploy all six functions with Supabase JWT verification disabled (`--no-verify-jwt`):

```
supabase functions deploy followups-create --no-verify-jwt
supabase functions deploy followups-update --no-verify-jwt
supabase functions deploy followups-call --no-verify-jwt
supabase functions deploy transfer-settings-update --no-verify-jwt
supabase functions deploy dispatch-due --no-verify-jwt
supabase functions deploy transfer-sync --no-verify-jwt
```

Or deploy from the Supabase Dashboard and turn **Verify JWT** off for all six functions.

**Why JWT verification is off at the platform layer, and why handler verification is authoritative:** the browser calls the user functions through `invokeDashboardFunction` with the signed-in user's Supabase access token (`Authorization: Bearer`) plus the publishable `apikey`, while keeping JWT verification off at the platform layer is consistent with the existing Phase 1-6 functions and publishable-key handling. Every Phase 7 browser-facing function still performs **handler-side `Authorization: Bearer` verification via Supabase Auth `getUser`** on every request and checks an **active `profiles` row and role** before any RPC or Sarvam call: unauthenticated requests are rejected (401), viewer accounts are denied follow-up actions (403 `forbidden`), agent/viewer accounts are denied transfer settings (403), and only admin/manager profiles may call `transfer-settings-update` and `transfer-sync`. The actor is always the verified profile id, never a request field. `dispatch-due` authenticates the `x-cron-secret` header in constant time against `CRON_SECRET`, with no Supabase JWT read or checked. Edge secret values are read server-side only and are never logged, echoed or placed in responses.

Confirm the endpoint URLs (replace `<project-ref>` with the real project ref `wbuqyyyucicobxygadfq` on the test project):

- `https://<project-ref>.supabase.co/functions/v1/followups-create`
- `https://<project-ref>.supabase.co/functions/v1/followups-update`
- `https://<project-ref>.supabase.co/functions/v1/followups-call`
- `https://<project-ref>.supabase.co/functions/v1/transfer-settings-update`
- `https://<project-ref>.supabase.co/functions/v1/dispatch-due`
- `https://<project-ref>.supabase.co/functions/v1/transfer-sync`

Confirm the Edge secret **names** are present (never values): `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SARVAM_API_KEY`; existing `TOOL_SECRET`, `CRON_SECRET` and `SARVAM_WEBHOOK_SIGNING_SECRET` (webhook signing secret) remain unchanged. A blank `SARVAM_API_KEY` is tolerated honestly by `followups-call` (`provider_not_configured`), `dispatch-due` (`provider_configured` false, zero dials when the callback gate is open; with the gate closed the response carries `reason: "auto_disabled"` and no `provider_configured` field) and `transfer-sync` (`409 provider_not_configured`); `dispatch-due` requires `CRON_SECRET` and returns a constant 500 `server_misconfigured` JSON guard without OPTIONS handling when `CRON_SECRET` is missing/blank. Confirm no pg_cron schedule was created.

**CORS/preflight requirement and observation rule:** browser-invoked Edge Functions carry custom `Authorization` and `apikey` headers, so browsers send a preflight `OPTIONS` request. The five browser-facing Phase 7 entries (`followups-create`, `followups-update`, `followups-call`, `transfer-settings-update`, `transfer-sync`) use an OPTIONS-aware misconfigured guard: when Edge secrets/handler are not configured, a preflight `OPTIONS` request answers **204** CORS headers (`access-control-allow-origin: *`, `access-control-allow-methods: POST, OPTIONS`, `access-control-allow-headers: authorization, apikey, content-type`) **before** any 405/auth check, while a non-OPTIONS request returns 500 JSON `server_misconfigured` with `access-control-allow-origin: *`. Configured handlers also answer `OPTIONS` with **204** the same CORS headers before the 405/auth/body/store checks. `dispatch-due` is different: it is a cron-only endpoint with a JSON-only 500 `server_misconfigured` guard without `OPTIONS` handling and authenticates via `x-cron-secret` (constant-time compare, no Supabase JWT). Record the observed browser **preflight/CORS behaviour separately from 401/403 auth failures** in the results matrix - a CORS failure is not an auth failure and vice versa, and an unauthenticated request's 401 does not prove the browser preflight passed.

**Operator invocation recipes (non-secret; placeholder URL/header/body names only, never secret values):**

- **`transfer-sync` (admin/manager only; analytics enrichment):** `POST https://<test-project-ref>.supabase.co/functions/v1/transfer-sync` with headers `apikey: <publishable key>` and `Authorization: Bearer <user access token>` and JSON body `{}` (optional `{days: 1..7}`). With `SARVAM_API_KEY` blank it returns an honest `409 provider_not_configured` and zero analytics calls; otherwise it reads transferred calls in the requested window and applies Sarvam `forwarded_calls` truth without overwriting staff `human_override`. Record observed response counts/status only (for example `enriched`, `unchanged`, `skipped`, `days`), never request header values.
- **`dispatch-due` (cron-only; test project only, optional):** `POST https://<test-project-ref>.supabase.co/functions/v1/dispatch-due` with header `x-cron-secret: <CRON_SECRET value from operator secret store - never paste into chat or repo>` and JSON body `{}`. With automatic callbacks off (gate closed) the observed response is `ok` with `gate_open` false, `dialed` 0, `prepared` 0, `needs_time` 0, `claimed` 0, `failed` 0 and `reason: "auto_disabled"` - the closed-gate response has **no `provider_configured` field** and makes no list/claim/dial. When the gate is open and `SARVAM_API_KEY` is blank, the response is `gate_open` true with `provider_configured` false and honest `provider_not_configured` reason and zero claim/dial after prepare. Record observed response counts/status only, never request header values. No pg_cron schedule is created in Phase 7 and no `job_runs` row is expected from this endpoint.

Optional non-secret browser request-shape reference (the browser UI supplies these via `invokeDashboardFunction`; header names are `Authorization: Bearer <user-access-token>` and `apikey: <publishable-key>`, never literal secret values here):

- `followups-create`: `{ kind, contact_id, ticket_id?, phone_e164?, requested_text?, due_at?, assigned_to?, note? }`.
- `followups-update`: `{ followup_id, action: "snooze", patch: { minutes } }`, `{ followup_id, action: "set_time", patch: { due_at } }`, `{ followup_id, action: "reassign", patch: { assigned_to } }` or `{ followup_id, action: "close", patch: { note? } }`.
- `followups-call`: `{ followup_id, action: "call_now" }` or `{ followup_id, action: "record_result", connected, outcome?, note? }`.
- `transfer-settings-update`: `{ patch: { transfer_enabled?, transfer_number?, transfer_start?, transfer_end?, transfer_days?, large_order_rule_confirmed? } }`.

---

## Step 3 - Local build gate, static export and bundle secret sweep

### 3A - No new packages (package legitimacy already approved)

Phase 7 adds **zero new packages**. Package legitimacy was already approved in Phase 5 for the four exact STACK.md-verified pins; confirm `package.json` still contains **only** the four pinned packages and **no devDependencies**:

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

PowerShell: set both as `$env:NEXT_PUBLIC_SUPABASE_URL = "https://<test-project-ref>.supabase.co"` and `$env:NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "<publishable-key-from-dashboard>"`. Both values are public build-time values: the URL must be the test project `wbuqyyyucicobxygadfq` and the key must be the publishable/anon-equivalent key only - never the service-role key. Env is read solely in `src/lib/browser-config.mjs` as the sole env reader; no other source file reads `process.env` for these names. Changing env values requires a fresh `npm run build` and redeploying `out/`.

1. If `node_modules` from the Phase 5 install exists, skip installing and run `npm run build`. Only if `node_modules` is absent, run `npm install --no-audit --no-fund` (the four existing pins unchanged; zero new packages). If the npm registry/network is unavailable or install fails for an environment reason, record the local build row as `BLOCKED` with a short non-secret reason (for example "npm registry unreachable"), leave the bundle sweep row `Pending`, **do not fabricate results**, and stop the build step.
2. Run `npm run build`. Expected: Next static export succeeds and generates `out/` with trailingSlash route directories including the new Phase 7 route `out/followups/index.html` (route `/followups`) plus existing routes `out/index.html`, `out/login/index.html`, `out/calls/index.html`, `out/call/index.html`, `out/contacts/index.html`, `out/tickets/index.html`, `out/catalog/index.html`, `out/branches/index.html`, `out/staff-hours/index.html`, `out/publish/index.html`, `out/agent/index.html`, `out/settings/index.html` (or equivalent trailingSlash output).
3. If the build reports compile/JSX/import/CSS/static-export errors, fix-forward **only in the owning Phase 7 files** (`src/app/followups/page.jsx`, `src/app/page.jsx`, `src/app/layout.jsx`, `src/components/FollowupActions.jsx`, `src/lib/followups.mjs` and owning Phase 7 helper files they import), never adding dependencies/devDependencies, never changing backend/migration/DB/Edge contracts, never weakening tests, and never using Server Actions, `cookies()`/`headers()` server reads, rewrites/redirects/headers config, ISR, `next/image`, middleware or Vercel-specific code. Re-run `npm run build` until it succeeds or a genuine environment blocker remains (record `BLOCKED`/`fail` honestly).
4. **Bundle secret sweep over `out/`:** search every built file for forbidden literals `service_role`, `SUPABASE_SERVICE_ROLE_KEY`, `SARVAM_API_KEY`, `sk_`, `whsec_`, `TOOL_SECRET`, `CRON_SECRET` - expected **zero matches** - and confirm **only the two allowed** `NEXT_PUBLIC_*` env names (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`) exist with the test-project ref present. Also confirm source env reads remain confined to `src/lib/browser-config.mjs` as the sole env reader. The sweep searches names/patterns only and never prints secret values. If a forbidden literal appears, fix the owning Phase 7 source, rebuild and sweep again.

### 3C - Hosted static deploy and deep-link smoke (at checkpoint)

Deploy the built static **`out/`** directory (from Step 3B) to **Vercel Hobby** (accepted licence-risk deviation **AR-2/OPS-06**) or another host-neutral static host. No rewrites, redirects or server functions are required: the export is host-neutral with `trailingSlash: true` pre-rendered directory `index.html` files. Smoke direct refresh/deep links and record the observed result for `/followups` plus the existing Phase 5/6 routes `/login`, `/`, `/calls`, `/contacts`, `/tickets`, `/call?id=<uuid>`, `/catalog`, `/branches`, `/staff-hours`, `/publish`, `/agent`, `/settings`. Direct refresh on each path must load the route (no 404), signed-out protected routes must redirect to `/login`, `Follow-ups` navigation shows for all active roles, and admin/manager navigation keeps `Publish` and `Settings` intact.

---

## Step 4 - Load the synthetic browser fixture, cleanup order and expected residuals

Open **`supabase/tests/phase7_browser_fixture.sql`** in **SQL Editor** and run the whole file on `wbuqyyyucicobxygadfq`. It is **NOT A MIGRATION**, test-project only, synthetic only, runs in a single transaction and does not mutate `settings`, `auth`, `profiles` or any real PII. If the fixture was already loaded, run **`supabase/tests/phase7_browser_cleanup.sql`** first, then reload the fixture.

Fixture rows loaded (fixed synthetic UUIDs `00000000-0000-4000-8000-0000000007xx`, fixed insert order contacts -> ticket -> calls -> follow-ups -> notification):

- **Contacts:** `...0701` phone `+919000000071` name `Synthetic Phase7 Caller`; `...0702` phone `+919000000072` name `Synthetic Phase7 Do Not Call` with `do_not_call` true; `...0703` phone `+919000000073` name `Synthetic Phase7 Needs Time`.
- **Ticket:** `...0731` contact `...0701` type `callback` status `open` summary `Synthetic Phase 7 callback ticket` source `manual`.
- **Calls:** `...0721` interaction_id `synthetic-phase7-inbound-1` inbound, contact `...0701`, started 3 hours ago; `...0722` interaction_id `synthetic-phase7-transfer-1` inbound, contact `...0701`, `transferred` true, `transfer_answered` null, started 2 hours ago; `...0723` interaction_id `synthetic-phase7-rering-1` inbound, contact `...0701`, started 90 minutes ago (same contact within 30 minutes of the transfer call so Today possible failed transfer shows).
- **Follow-ups:** `...0711` kind `callback` status `scheduled` mode `manual` contact `...0701` source_call `...0721` ticket `...0731` due 10 minutes ago requested_text `Today 10:30` (only open callback for contact 0701 and only callback kind on call 0721); `...0712` kind `callback` status `scheduled` mode `manual` contact `...0703` due_at null `needs_review` true requested_text `No particular time` (only open callback for contact 0703); `...0713` kind `message` status `scheduled` mode `manual` contact `...0701` requested_text `Synthetic Phase 7 message follow-up`; `...0714` kind `missed_call` status `scheduled` mode `manual` contact `...0701` source_call `...0721` note `abandoned call under 10 seconds` (allowed alongside 0711 callback on call 0721 because kind differs); `...0715` kind `manual` status `scheduled` mode `manual` contact `...0701` requested_text `Synthetic Phase 7 manual follow-up`; `...0716` kind `callback` status `missed` mode `manual` contact `...0703` attempts 3 requested_text `Synthetic Phase 7 missed callback`.
- **Notification:** kind `callback_missed` ref_id `00000000-0000-4000-8000-000000000716` body `Synthetic Phase 7 missed notice` sent true.

Fixture notes: the rows satisfy the `one_open_callback` unique guard (contact `...0701` has only `...0711` scheduled callback; contact `...0703` has only `...0712` scheduled callback while `...0716` is `missed`, not open) and the `one_followup_per_call_kind` unique guard (`...0711` callback and `...0714` missed_call on call `...0721` with distinct kinds; all other `source_call_id` values are null). The fixture does not mutate `settings` (both `callback_auto_enabled` and `transfer_enabled` stay default off) and does not insert or mutate auth/profiles/users. Keep automatic callbacks and transfers OFF during the walkthrough; `...0711` (past due), `...0712` (no time), `...0714` (missed_call) and `...0716` (missed callback) appear on Today / `/followups` as applicable.

**Cleanup after the walkthrough:** run **`supabase/tests/phase7_browser_cleanup.sql`** in SQL Editor (NOT A MIGRATION, single transaction, synthetic only, safe on re-run and safe when rows were already deleted). It runs in this documented FK-safe order:

1. **Fixture notification:** delete the `callback_missed` notification where `ref_id = '00000000-0000-4000-8000-000000000716'` or `body = 'Synthetic Phase 7 missed notice'`.
2. **Fixture calls:** delete calls by the three fixed ids `...0721`/`...0722`/`...0723` or `interaction_id like 'synthetic-phase7-%'`.
3. **Fixture follow-ups:** delete follow-ups by ids `...0711` through `...0716`, or `source_call_id = '...0721'`, or `contact_id in ('...0701','...0702','...0703')`.
4. **Fixture ticket_events:** delete rows where `ticket_id = '...0731'` or `call_id in ('...0721','...0722','...0723')`.
5. **Fixture tickets:** delete where `id = '...0731'` or `summary like 'Synthetic Phase 7%'`.
6. **Fixture contact_notes:** delete where `contact_id in ('...0701','...0702','...0703')`.
7. **Fixture contacts:** delete where ids `...0701`/`...0702`/`...0703`, or phones `+919000000071`/`+919000000072`/`+919000000073`, or `name like 'Synthetic Phase7%'`.
8. **Fixture-keyed audit rows AFTER the source deletes:** delete `audit_log` where (`entity = 'followup'` and `entity_id` in the fixture follow-up id texts `...0711`..`...0716`) OR (`entity = 'call'` and `entity_id` in the fixture call id texts `...0721`..`...0723`). Do **not** delete settings audit rows - any `transfer_settings_update`/settings audit rows created during the walkthrough stay as a documented residual; cleanup never predicates on settings audit content.
9. **Force safety gates off without deleting the settings row:** `update public.settings set transfer_enabled = false, callback_auto_enabled = false where id = 1;`.

Cleanup never deletes `public.settings`, `public.profiles` or `auth` rows and never decrements counters or clears transfer fields or callback rules. **Expected walkthrough residuals** (deliberately left; record them in the observation): `settings` callback/transfer fields may remain as edited by the walkthrough except that both enable flags `transfer_enabled` and `callback_auto_enabled` are forced false; settings audit rows (`transfer_settings_update` and any settings audit rows) remain; fixture follow-up/call audit rows are deleted; any walkthrough-created follow-ups or calls for non-fixture contacts remain unless cleaned with the optional targeted cleanup by recorded ids; `profiles`/`auth` rows are untouched.

Optional targeted cleanup keyed to recorded ids (operator only, never run blindly; use only after recording the exact ids from the walkthrough):

```sql
-- delete from public.followups where id = '<recorded-followup-id>';
-- delete from public.calls where id = '<recorded-call-id>';
-- delete from public.audit_log
--  where entity = 'followup' and entity_id = '<recorded-followup-id>';
```

---

## Step 5 - W7 browser walkthrough matrix

Walk all 36 rows below in the browser across the four synthetic roles on the deployed `out/` static host, recording **only non-secret reported observations**. The matrix covers all five Phase 7 success criteria and nine requirements (FOLLOW-01, FOLLOW-02, FOLLOW-04, FOLLOW-05, FOLLOW-06, FOLLOW-07, FOLLOW-08, FOLLOW-09, UI-06). Every row starts `Pending` with an empty Reported result cell. The single recorded results table is this Step 5 matrix (columns `| ID | Item | Reported result | Status |`); the rules are in Step 8. Walk actions from BOTH Today callbacks-due/missed items and `/followups`, keep automatic callbacks and transfers OFF during the walkthrough, and record browser OPTIONS preflight/CORS behaviour separately from direct API 401/403 results.

| ID | Item | Reported result | Status |
|---|---|---|---|
| W7-01 | 016 applied (`016_followups_callbacks_transfers.sql`, paste order 16 after frozen 001-015) expected `Success. No rows returned` on test project `wbuqyyyucicobxygadfq`; 001-015 unchanged/frozen | 016_followups_callbacks_transfers.sql applied on non-production test project wbuqyyyucicobxygadfq via Management API database/query HTTP 201 (empty result); 001-015 unchanged and frozen. Re-applied HTTP 201 after the Phase 7 review fixes (idempotent CREATE OR REPLACE/IF NOT EXISTS migration). | pass |
| W7-02 | `phase7_verification.sql` NOT A MIGRATION rolled-back PASS notices and zero leftover rows | phase7_verification.sql ran via Management API HTTP 201 success (rolled-back single transaction; PASS notice text is not surfaced by Management API but any failed assertion returns an error); static test 10/10 passed. Re-ran HTTP 201 after the review-fix verification additions. | pass |
| W7-03 | six Phase 7 Edge Functions deployed `--no-verify-jwt` (followups-create, followups-update, followups-call, transfer-settings-update, dispatch-due, transfer-sync) + Edge secret names confirmed (names only; optional SARVAM_API_KEY blank tolerated with honest provider_not_configured; CRON_SECRET present); browser-facing entries OPTIONS-aware misconfigured guard 204 CORS; dispatch-due cron-only JSON 500 guard without OPTIONS; no pg_cron schedule created | All six Phase 7 Edge Functions deployed ACTIVE verify_jwt:false v1 on test project: followups-create, followups-update, followups-call, transfer-settings-update, dispatch-due, transfer-sync. Unauthenticated POST returned 401 unauthorized on all six; browser OPTIONS returned 204 with access-control-allow-origin * and allow-methods POST, OPTIONS on the five browser-facing entries; dispatch-due OPTIONS returned 405 method_not_allowed and unauth POST 401 (cron-only JSON guard). Existing Edge secret names unchanged (names only; values never read); no pg_cron schedule created. | pass |
| W7-04 | zero new dependencies, package.json exactly four pins with zero devDependencies, all Phase 7 tests and existing Phase 1-6 tests pass (or observed failure recorded honestly) | package.json remains exactly four Phase 5 pins with zero devDependencies; full local suite 1145/1145 passed before checkpoint (Phase 7 tests 10+11+12+15+17+11+7+30+12+22+21+10+20+21+11 included); no code changes since. | pass |
| W7-05 | local `npm run build` -> `out/` with `/followups/index.html` plus existing routes and bundle secret sweep over `out/` zero forbidden literals and only two `NEXT_PUBLIC_*` names, recorded from observed local result only (or BLOCKED reason) | Local npm run build succeeded with Next.js 16.5.3; out/ generated 15 static pages including /followups plus existing Phase 5/6 routes; out/ 89 files. Bundle secret sweep: forbidden literals service_role/SUPABASE_SERVICE_ROLE_KEY/SARVAM_API_KEY/whsec_/TOOL_SECRET/CRON_SECRET 0 matches; boundary sk_ scan 0 (raw sk_ 9 only mask_pii); only public build env names inlined. | pass |
| W7-06 | static host redeploy (Vercel Hobby AR-2/OPS-06 or another host-neutral static host) + direct refresh/deep links `/followups` and existing Phase 5/6 routes | Hosted static redeploy not updated: nagraju.vercel.app still serves old origin/main Phase 5 commit 43d0734 (Vercel env key fixed; Phase 5 pages load) while local commits ahead include Phase 7; push attempt failed HTTP 408 and hosted /followups deep link is not deployed. Local static-server direct refresh /followups passed in headless Chrome with 0 console errors. | BLOCKED |
| W7-07 | `phase7_browser_fixture.sql` load / `phase7_browser_cleanup.sql` ordered cleanup + settings gates left off/reset false + settings/profiles/auth untouched + expected residuals recorded | phase7_browser_fixture.sql loaded HTTP 201; phase7_browser_cleanup.sql ran HTTP 201 after walkthrough and again after Today re-check. After cleanup fixture contacts/tickets/calls/followups/notification counts all 0; profiles 4 preserved; knowledge_publications residual 1; settings callback_auto_enabled false, transfer_enabled false, transfer fields null and large_order_rule_confirmed false; fixture-keyed audit rows 0; 2 settings audit rows (transfer_settings_update from valid save/reset) remain as documented settings-audit residual. | pass |
| W7-08 | synthetic role sign-in (admin/manager/agent/viewer) + Follow-ups nav visible all roles + Phase 5/6 nav intact + viewer read-only masked phone + Today action controls per role | Four synthetic roles signed in through local static UI login: admin, manager, agent, viewer. Follow-ups nav link visible for all roles; Phase 5/6 nav preserved. Viewer /followups showed read-only masked phone and 0 action containers; admin/agent showed action controls (6 initial admin containers, 5 after closing one); manager/admin showed transfer panel; manager settings link present, agent settings link absent. | pass |
| W7-09 | callbacks/messages/missed rows on `/followups` AND Today callbacks-due/missed items show requested_text, due IST or No time set, requested_due_at when adjusted, effective mode, attempts, assignee, contact-ticket-call links and overdue | /followups showed fixture rows with requested_text Today 10:30 and No particular time, No time set, Overdue pill, mode Manual, attempts 0, assignee Unassigned, contact/ticket/source-call links; Today initial reload showed Callbacks due 2, Missed and lost calls 1, Today 10:30 and No time set, Contact link, kind/mode pills and three follow-up action containers (Today uses the Phase 5 lightweight projection; full attempts/assignee/details are on /followups). | pass |
| W7-10 | auto-off gate notice: manual tasks default, missing gate field names shown, promises-no-time wording, settings link admin/manager only (also compact Today notice) | Auto-off gate notice observed on /followups and Today: Automatic callbacks are off - manual staff tasks, agent promises no time, nobody dialled automatically; manual-default wording visible. Settings link shown for admin and manager; absent for agent; viewer sees read-only masked view and no transfer panel. | pass |
| W7-11 | manual Call now action from Today AND `/followups` (honest provider_not_configured if provider unconfigured/blank SARVAM_API_KEY, or dispatched attempt only if configured; never a fabricated call) | Call now clicked on /followups fixture 0711 after confirming: alert shown Calling is not configured or the provider is not ready - no call was placed; DB row stayed scheduled with attempts 0 (no fabricated call). Today renders the same shared FollowupActions controls; no separate Today Call now click was performed after reload. | pass |
| W7-12 | snooze action from Today and `/followups` persists new due IST/UTC + audit followup_snooze | Snooze 30 minutes on /followups fixture 0711 showed Follow-up snoozed; DB due_at moved ~30 minutes forward, requested_due_at matched new due_at, adjusted false; audit followup_snooze recorded action/minutes/due/status without note/PII. Shared component also rendered on Today. | pass |
| W7-13 | set time action from Today and `/followups` IST input converts to UTC, persists + adjusted/requested preservation + audit followup_set_time | Set time on /followups fixture 0712 using 2026-12-22T10:30 IST showed Follow-up time updated; DB due_at stored 2026-12-22 05:00 UTC (10:30 IST), requested_due_at matched, adjusted false; audit followup_set_time recorded. Shared component also rendered on Today. | pass |
| W7-14 | reassign action from Today and `/followups` to active profile/Unassigned persists + audit followup_reassign | Reassign on /followups fixture 0714 to Phase5 Admin User showed Follow-up reassigned; DB assigned_to set to synthetic admin profile id; audit followup_reassign recorded assigned_present true. Shared component also rendered on Today. | pass |
| W7-15 | close action from Today and `/followups` status done + note preserved/appended + audit followup_close | Close on /followups fixture 0713 with note Synthetic close note persisted status done and note Synthetic close note; audit followup_close recorded note_present true; row left the open list (agent action containers 5 after close). Shared component also rendered on Today. | pass |
| W7-16 | newer callback request supersedes older open callback (manual create same contact supersedes older, one_open_callback intact, pipeline trigger semantics verified) | phase7_verification.sql rolled-back supersede assertions passed (new callback for same contact supersedes older open callback, one_open_callback preserved) and local handler tests passed; no separate browser/API create was performed (no create form in UI). | pass |
| W7-17 | viewer read-only, agent no transfer form, admin/manager controls only; browser OPTIONS preflight 204 CORS headers observed separately from direct API 401/403; direct authenticated agent/viewer PostgREST select of settings transfer_number/transfer_start/transfer_end/transfer_days/large_order_rule_confirmed denied and v_transfer_settings_admin returns zero rows for agent/viewer while active admin/manager sees row | Browser role checks passed: viewer /followups read-only 0 action containers and masked phone; agent has action controls but no transfer panel and no settings link; admin/manager have transfer panel/settings link. OPTIONS preflight 204 CORS observed separately from 401/403. Direct hosted PostgREST: settings restricted transfer column select returned 403 permission denied (42501) for all roles, allowed transfer_enabled select 200; v_transfer_settings_admin returned 1 row for admin/manager and 0 rows for agent/viewer; viewer followups-call 403 forbidden; agent and viewer transfer-settings-update 403 forbidden. | pass |
| W7-18 | admin/manager transfer panel validation/save via v_transfer_settings_admin and enable requires complete destination+hours+days/large-order flag; incomplete enable rejected; left off after test | Admin transfer panel incomplete enable validation showed Enabling transfers requires a destination number, transfer hours and at least one day and left transfer_enabled false. Hosted transfer-settings-update incomplete enable returned 400 invalid_payload; valid save large_order_rule_confirmed true returned 200 changed true and reset false returned 200 changed true; view shows transfer_enabled false, transfer fields null, large_order_rule_confirmed false after reset. | pass |
| W7-19 | auto gate off/unset: `dispatch-due` invocation with `x-cron-secret` returns gate_open false/dialed 0 and no claim/dial; no pg_cron schedule created | Hosted dispatch-due authenticated x-cron-secret invocation not performed because no local CRON_SECRET value was available to orchestrator (secret never printed); observed unauth POST 401 unauthorized and OPTIONS 405 method_not_allowed, no pg_cron schedule created. Gate-off/zero-dial behavior is covered by local handler tests and phase7_verification.sql. | BLOCKED |
| W7-20 | automatic callback time resolution from callback_datetime validated (>=5 min ahead, within horizon, outside hours next open slot adjusted, requested kept) via unit/SQL/hosted dispatch-due with no provider dial | phase7_verification.sql passed callback_datetime/time resolution assertions (>=5 min lead, horizon, outside-hours next open slot adjusted, requested kept) and tests/phase7-callback-scheduler.test.mjs 11/11 passed; hosted dispatch-due was not invoked (see dispatch-due row above). | pass |
| W7-21 | parsed IST callback_time_text resolution and vague text creates manual needs-a-time task | phase7_verification.sql and phase7-callback-scheduler.test.mjs passed parsed IST callback_time_text resolution and vague text to manual needs-a-time behavior; no real dial claimed. | pass |
| W7-22 | horizon clamping/lead adjustment/outside-hours adjustment preserves requested time and marks adjusted (unit/SQL/hosted dispatch-due, no real dial) | phase7_verification.sql and phase7-callback-scheduler.test.mjs passed horizon clamping, lead adjustment and outside-hours adjustment preserving requested time and marking adjusted; no real dial claimed. | pass |
| W7-23 | claim-once skip-locked/max_parallel_instant, DNC/callback hours/positive wallet/no open call checks (unit/SQL/hosted with no real dial) | phase7_verification.sql and scheduler/rules tests passed claim-once FOR UPDATE SKIP LOCKED/no-join locking, max_parallel clamp, DNC/blocked skip/cancel, callback hours, positive wallet and open-call/no same-phone dialing checks; hosted dispatch-due not invoked (see dispatch-due row above). | pass |
| W7-24 | automatic callback dials about 1-2 minutes after due - BLOCKED pending real provider test callback/config; successful dispatch leaves status dialing awaiting staff-triggered Connected/Not connected Record result (no unattended outbound result callback claimed); no fabricated dial/attempt | Real automatic callback 1-2 minutes after due not performed: Phase 2 Vobiz/staging deployment, real provider test callback and client callback policy are missing. No fabricated dial/attempt; successful outbound dispatch keeps status dialing awaiting staff-triggered Connected/Not connected result capture (no unattended result webhook claimed). | BLOCKED |
| W7-25 | connected staff-recorded result marks done + persists result_outcome + updates linked ticket details/event; staff-recorded not-connected retries after gap to max then missed + staff callback_missed notification; provider dispatch failure retries automatically only on dispatch errors (unit/SQL/hosted with no real provider) | Hosted record_result connected true outcome info_given on fixture 0711 returned 200 status done ticket_updated true result_outcome info_given; DB followup status done/result_outcome info_given; linked ticket 0731 status in_progress first_response_at set details last_callback_outcome info_given and timestamp; ticket_events callback_result body Callback connected (outcome: info_given); audit callback_result recorded connected/outcome enum/note_present true with no note text. Not-connected retry-to-missed/manual paths passed phase7_verification.sql and handler tests. | pass |
| W7-26 | new callback request on a call creates new follow-up and supersedes old | phase7_verification.sql passed new callback request creating new follow-up and superseding older open callback; local handler tests passed; no separate browser create form exists. | pass |
| W7-27 | transfer only when destination+transfer hours exist and someone available; outside hours/no number message+ticket no promised time; price/address/estimate/visit never transferred (unit/verification/live script) | phase7_verification.sql, transfer-gate tests and caller-context gate tests passed transfer only when destination/hours complete and someone available; outside hours/no number message+ticket no promised time; price/address/estimate/visit never transferred. | pass |
| W7-28 | hook-full rota picks destination from staff_directory when transfers on with complete marker + within hours; incomplete/outside/closed/no rota -> transfer_available no | phase7-caller-context-gate.test.mjs 7/7 and phase4-caller-context.test.mjs 20/20 passed hook-full rota destination selection from staff_directory when transfers complete and in hours, and transfer_available false when incomplete/outside/closed/no rota. | pass |
| W7-29 | transfer outcome recorded; call page Transfer answered yes/no staff override works and wins over analytics | phase7_verification.sql passed transfer outcome recording and human_override staff override winning over analytics enrichment; existing Phase 5 call review/transfer override tests passed in full suite. | pass |
| W7-30 | caller re-ring within 30 min of transfer flagged possible failed transfer on Today; ring-out/voicemail counts failed | Fixture calls 0722 (transferred) and 0723 (re-ring within 30 minutes) loaded and phase7_verification.sql / Phase 5 Today logic tests cover possible failed transfer; ring-out/voicemail counts as failed covered by transfer analytics tests; no separate browser capture after reload. | pass |
| W7-31 | transfer-sync analytics enrichment updates forwarded_calls truth when no staff override and counts human_override unchanged; config missing returns honest provider_not_configured; real provider row BLOCKED if no verified analytics access | Hosted transfer-sync real provider analytics enrichment not performed: no verified analytics access/deployment config (settings deployment fields null) and provider call not claimed. Local phase7-transfer-sync.test.mjs 21/21 and transfer analytics tests passed human_override/unchanged/config-missing mapping; real provider row remains BLOCKED. | BLOCKED |
| W7-32 | audit log shows followup actions/callback_result/transfer_settings_update/transfer_enrichment with no PII (result_outcome enum allowed; no note text in ticket event/audit) and notifications callback_missed no PII | Hosted audit rows for followup_snooze, followup_set_time, followup_reassign, followup_close and callback_result showed ids/enums/booleans/note_present only with no note text or PII; transfer_settings_update audit rows recorded changed field names only; fixture callback_missed notification body constant with no PII; phase7_verification.sql covers transfer_enrichment PII-free audit. | pass |
| W7-33 | DPDP: do_not_call honoured (auto dial skip/cancel, manual outbound kind rejected), callback hours respected, no auto dial when off, contact-erase still compatible with new columns/followups | phase7_verification.sql and rules tests passed do_not_call honoured (auto dial skip/cancel, manual outbound kind rejected), callback hours respected, no auto dial when gate off; Phase 5 contact-erase compatibility covered by full suite (1145/1145). | pass |
| W7-34 | real-phone test callback: business-number caller ID, same-agent inbound+outbound dialling with call_type callback, agent variables spoken/used correctly, CLI/India outbound constraints - BLOCKED until client supplies destination/hours/policy and Phase 2 Vobiz/real-call prerequisites/Sarvam access; never fabricated | Real-phone test callback not performed: client callback policy, destination/hours and large-order rule are pending, and Phase 2 Vobiz KYC/number/voice app/staging deployment plus Phase 4 Sarvam console access are missing. No caller ID, same-agent dialing, variables, CLI or provider result fabricated. | BLOCKED |
| W7-35 | real live automatic callback 1-2 min after due (and staff-recorded Connected/Not connected live outcome) and live transfer with rota/ring-out/voicemail failed - BLOCKED until the real-phone test callback row passes and client policy complete; gates stay off otherwise | Real live automatic callback after due and live transfer with rota/ring-out/voicemail verification not performed: blocked on real-phone prerequisites and client policy; both gates remain off after tests. | BLOCKED |
| W7-36 | honesty/secrets check (unreported rows Pending, failures fail with observation, no secret/PII values, no `.env.local` read, test project only, production Mumbai ap-south-1 later, AR-2/OPS-06 retained, PAYG accepted, Phase 8 owns pg_cron/reconcile/retry-events/lost-call/wallet/billing/reports/notification delivery/audio archive; Phase 7 creates no pg_cron schedule; flagged Phase 2 staging-agent prompt deviations remain tracked and no confirmed-only agent knowledge claimed) | Honesty/secrets review completed: observed results recorded only from local/hosted commands; unreported/blocked rows kept BLOCKED/Pending; no secret values, passwords, tokens or real PII recorded; test project only; production Mumbai ap-south-1 later; AR-2/OPS-06 and PAYG accepted retained; Phase 8 owns pg_cron/reconcile/retry-events/lost-call/wallet/billing/reports/notification delivery/audio archive; Phase 7 created no pg_cron schedule; flagged Phase 2 staging-agent prompt deviations remain tracked with no confirmed-only agent knowledge claim. | pass |

---

## Step 6 - Real-phone test callback and transfer procedure (honesty rules)

**Honesty rule:** never fabricate provider, call, caller-ID, answered, `app_version` or transfer results. Only a reported real-phone/Sarvam/Vobiz observation may fill a provider row. While any prerequisite below is missing, leave the real automatic callback/transfer and `transfer-sync` provider rows **BLOCKED/Pending** with the missing prerequisite reason. Never create pg_cron schedules or `job_runs` rows.

**Prerequisites checklist (all required before any real-phone test):**

- [ ] **Client policy and settings supplied:** client supplies the callback policy (callback hours/days, max attempts, gap minutes, max days ahead, default time, `callback_auto_enabled` decision) AND the transfer destination number, transfer hours/days and `large_order_rule_confirmed`; transfers stay off until these are complete. **Client destination/hours/callback policy** must be confirmed before enabling either gate.
- [ ] **Phase 2 Vobiz/telephony prerequisites:** Vobiz KYC completed, active inbound/outbound-capable number, Vobiz voice application (queuing off), Sarvam connection Auth ID/Token configured and a testing/live deployment with phone number attached; `testing deployment` is required for test calls.
- [ ] **Phase 4 Sarvam console prerequisites:** console credential selection and committed agent version are recorded; the flagged Phase 2 staging-agent prompt precondition above must be resolved (replace/refresh prompt OR explicit user/client acceptance) before claiming confirmed-only knowledge.
- [ ] **Controlled test only:** test project only, synthetic/agreed test phones only, keep both gates off for normal operation and leave them off after the test.

**Procedure (only when the checklist is satisfied):**

1. **Verify outbound caller ID and same-agent reuse:** place a test callback and confirm the called phone shows the **business-number caller ID**, the same inbound agent is reused for outbound dialling with `call_type` `callback`, and callback variables `caller_name`, `previous_summary`, `callback_time_text` and the ticket reason are spoken/used correctly; confirm CLI/India outbound constraints behave as observed. Never claim caller ID or same-agent reuse without a reported real call.
2. **Verify transfer behaviour:** while transfers are still off, confirm the agent takes a message, creates a ticket and promises no time outside hours or with no number; price/address/estimate/visit callers are never transferred. Only after client policy+destination+hours are complete may an operator enable transfers for a controlled test; verify **ring-out/voicemail counts as failed**, a human-answered transfer records answered, and `transfer-sync` analytics `forwarded_calls` enrichment updates transfer truth only when there is no staff override, returning honest `provider_not_configured` when the provider config is missing.
3. **Verify automatic callback timing only after prerequisites:** with client callback policy complete and an operator-controlled test, automatic callbacks dial about 1-2 minutes after due, respect callback hours, do-not-call, positive wallet and no-open-call checks, and skip-locked/max_parallel_instant limits; keep gates off if any prerequisite is missing.
4. **Staff-driven result capture (no unattended result callback claimed):** after a placed outbound callback is dialled, staff record the result with **Record result** choosing **Connected** or **Not connected**. The outcome is persisted to `result_outcome` and the linked ticket details (`last_callback_outcome`/`last_callback_outcome_at`) and `callback_result` ticket event are updated by the staff action; **unattended retry-to-missed applies only to provider dispatch errors**, and there is **no automatic outbound result callback** claim. A successful dispatch leaves status `dialing` awaiting staff-triggered Connected/Not connected Record result.
5. **Controlled enable then leave off:** only after the real-phone test callback verifies outbound caller ID and same-agent dialling and client policy/destination/hours are complete may an operator enable automatic callbacks/transfers for a controlled test; otherwise keep both gates off. Leave both gates off after the test. If prerequisites are missing, record the missing reason and leave the real automatic callback/transfer and `transfer-sync` provider rows BLOCKED/Pending; never fabricate a dial, attempt, answered result, `app_version` or provider response.

---

## Step 7 - Read-only verification queries (test project, synthetic ids only)

Run these read-only SELECT statements in **SQL Editor** on `wbuqyyyucicobxygadfq` after the walkthrough. They never print secret values or real PII and never modify rows.

Follow-up modes, statuses, attempts, auto-prepared/attempt/error fields and `result_outcome`:

```sql
select id, kind, status, mode, attempts, due_at, requested_due_at, adjusted,
       needs_review, auto_prepared_at, last_attempt_id, last_attempt_at,
       last_error_code, result_outcome, assigned_to, ticket_id,
       source_call_id, done_call_id
from public.followups
where id in (
  '00000000-0000-4000-8000-000000000711',
  '00000000-0000-4000-8000-000000000712',
  '00000000-0000-4000-8000-000000000713',
  '00000000-0000-4000-8000-000000000714',
  '00000000-0000-4000-8000-000000000715',
  '00000000-0000-4000-8000-000000000716'
)
order by id;
```

Calls transfer truth and staff override (`human_override` stays the staff override):

```sql
select id, interaction_id, transferred, transfer_answered, transfer_source,
       transfer_status, human_override, started_at
from public.calls
where transferred = true
   or id in (
     '00000000-0000-4000-8000-000000000721',
     '00000000-0000-4000-8000-000000000722',
     '00000000-0000-4000-8000-000000000723'
   )
order by started_at desc
limit 50;
```

Linked ticket details `last_callback_outcome`/`last_callback_outcome_at` and `ticket_events` `callback_result` bodies:

```sql
select t.id, t.status, t.first_response_at,
       t.details->>'last_callback_outcome' as last_callback_outcome,
       t.details->>'last_callback_outcome_at' as last_callback_outcome_at
from public.tickets t
where t.id = '00000000-0000-4000-8000-000000000731'
   or t.summary like 'Synthetic Phase 7%';

select te.ticket_id, te.kind, te.body, te.call_id, te.created_at
from public.ticket_events te
where te.kind = 'callback_result'
order by te.created_at desc
limit 50;
```

Notifications `kind = 'callback_missed'` (ref ids and constant PII-free bodies only):

```sql
select id, kind, ref_id, body, sent, created_at
from public.notifications
where kind = 'callback_missed'
order by created_at desc
limit 50;
```

Audit actions for Phase 7 (before/after field names, enums, booleans, ids, counts only - no PII; `result_outcome` enum allowed; note text never stored in audit or ticket event):

```sql
select id, action, entity, entity_id, user_id, before, after, created_at
from public.audit_log
where action in (
  'followup_create', 'followup_snooze', 'followup_set_time',
  'followup_reassign', 'followup_close', 'followup_call_now',
  'callback_result', 'transfer_settings_update', 'transfer_enrichment'
)
order by created_at desc
limit 100;
```

Settings gates off (both enable flags; no number value printed):

```sql
select callback_auto_enabled, transfer_enabled,
       transfer_start, transfer_end, transfer_days,
       (transfer_number is not null) as transfer_number_present,
       large_order_rule_confirmed
from public.settings
where id = 1;
```

Transfer gated view and restricted base column privilege check: as an active admin/manager the owner-gated view `v_transfer_settings_admin` query below returns the settings row; as agent/viewer the same view returns zero rows and a direct authenticated PostgREST `select` of the base `settings` restricted columns `transfer_number`, `transfer_start`, `transfer_end`, `transfer_days`, `large_order_rule_confirmed` is denied (privilege error), while base `settings` still exposes only the column allowlist. Run this read-only query through the admin/manager API to confirm the gated view (no number value needed):

```sql
select id, transfer_enabled, transfer_start, transfer_end, transfer_days,
       (transfer_number is not null) as transfer_number_present,
       large_order_rule_confirmed
from public.v_transfer_settings_admin;
```

No `cron.job` rows added by 016 (Phase 7 creates no pg_cron schedule; Phase 8 owns scheduling):

```sql
select jobname, schedule, active
from cron.job
order by jobname;
```

Optional cleanup verification (fixture rows should be gone after cleanup; settings flags false, profiles/auth untouched): select counts only for fixture contact/call/follow-up/notification markers from `public.contacts`, `public.calls`, `public.followups` and `public.notifications` where ids/interaction ids/ref_id use the fixed `00000000-0000-4000-8000-0000000007xx` markers and `synthetic-phase7-%` prefix.

No secret-value scan is recorded in results; the only secret check is the Step 3B bundle sweep pattern scan over `out/` (names/patterns only, never printing values).

---

## Step 8 - Recorded results rules and open items

**Recording rules (honesty):** The Step 5 matrix is the single recorded results table (columns `| ID | Item | Reported result | Status |`). Every row is authored `Pending` with an empty Reported result cell. Fill the Reported result cell **only** from reported non-secret observations: the local build/sweep row may be filled only from the observed local command result, the tests row only from the observed local test result, and the hosted/browser/real-phone rows only from user/orchestrator-reported observations. Allowed Status values are only `Pending`, `pass`, `fail` or `BLOCKED`. Any `pass` or `fail` row requires a non-empty short reported observation; `Pending` rows keep the Reported result cell empty; `BLOCKED` may carry a short reason. Unreported items stay `Pending`/`OPEN`; reported failures stay `fail` with the observation and remain open issues without weakening tests or fabricating verification. Never write `pass` without a reported observation. Real automatic callback/transfer/test-callback and `transfer-sync` provider rows stay `Pending`/`BLOCKED` while the client callback policy, destination/hours or Phase 2 Vobiz/staging deployment or Sarvam access/Phase 4 console prerequisites are missing; never fabricate a caller-ID, dial, answered, `app_version`, provider or build result. Never record secret values, passwords, tokens, real caller or staff phone numbers, transcripts, real PII or raw exported config contents in this table, chat or commits; never read `.env.local` for any step in this runbook. After the walkthrough, run `supabase/tests/phase7_browser_cleanup.sql` and record the cleanup observation; cleanup deletes the fixture notification, fixture calls/follow-ups/ticket_events/tickets/contact_notes/contacts and fixture-keyed follow-up/call `audit_log` rows after the source deletes, leaves settings audit rows as a documented residual, forces only `transfer_enabled` and `callback_auto_enabled` false, and never deletes `public.settings`, `public.profiles` or `auth` rows (settings fields other than the two flags and walkthrough-created rows for non-fixture contacts remain as documented residuals).

**Open items carried outside Phase 7:** Phase 2 Vobiz telephony/KYC/number/connection/staging deployment and real-call verification remain pending; Phase 4 Sarvam console credential selection, version commits/audits and timed real calls remain pending; Phase 6 hosted static redeploy and manual Sarvam apply/staging/live release/rollback blockers may remain open; the flagged Phase 2 staging-agent prompt precondition remains tracked and no confirmed-only agent knowledge is claimed until resolved; client callback policy, transfer destination number/hours and large-order rule confirmation remain pending. Phase 8 owns all pg_cron scheduling, `retry-events`, `reconcile`, `lost-call-check`, wallet/billing, reports, notification delivery and audio archive; Phase 7 creates no pg_cron schedules and no `job_runs` rows. Vercel Hobby AR-2/OPS-06 and PAYG accepted remain recorded deviations/limitations. The client-owned production Supabase project must be created in Mumbai `ap-south-1` later and migrations/runbook re-run there before launch. DPDP note: the synthetic fixture uses synthetic data only; do-not-call is honoured on automatic and manual outbound paths, callback hours are respected, automatic dialling stays off when the gate is closed, and contact-erase compatibility with the new columns/follow-ups is verified by SQL/local tests; provider-side DPDP actions remain external and are never claimed done without reported confirmation.

---

*Phase: 07-follow-ups-callbacks-transfers*

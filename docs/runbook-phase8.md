# Phase 8 Runbook - Safety-Net Jobs, Wallet & Billing, Reports & Alerts

> **Who does what:** The **agent writes and commits** the Phase 8 code, tests, migrations `017_phase8_wallet_billing.sql` through `023_phase8_digest_backup.sql`, the seven rolled-back verification SQL files (`phase8_wallet_verification.sql`, `phase8_jobs_verification.sql`, `phase8_reports_verification.sql`, `phase8_pipeline_verification.sql`, `phase8_guards_verification.sql`, `phase8_retention_verification.sql`, `phase8_backup_verification.sql`), the synthetic browser fixture/cleanup, this runbook and the zero-dependency local tests. **You (the project owner) or the orchestrator** applies the Phase 8 migrations and verification SQL on the non-production test project `wbuqyyyucicobxygadfq`, creates the encrypted Vault secret **name** `phase8_cron_secret` and configures the non-secret DB settings using placeholder names only, deploys all 21 new Phase 8 Edge Functions with JWT verification disabled, confirms Edge secret **names** (names only, never values), runs the local build/bundle secret sweep when `node_modules` from Phase 5 is available, redeploys the static `out/` host, loads the synthetic browser fixture and cleans it up, walks the W8 browser/role/safety-net matrix, and runs real provider checks only when the prerequisites exist, reporting **non-secret observations only**. The **executor or orchestrator** may run the local static `npm run build` + bundle sweep locally with no hosted credentials and fix-forward compile/JSX/import issues only in the owning Phase 8 files. The executor does not connect to Supabase, Sarvam, Vobiz, Resend or hosting.

> **Secrets and privacy (SEC-03, PRIV-04, PRIV-05, T-8-56, T-8-61):** This document **names secrets only**. **Never paste, commit or log secret values**, `SUPABASE_SERVICE_ROLE_KEY`, `SARVAM_API_KEY`, `TOOL_SECRET`, `CRON_SECRET`, the webhook signing secret (`SARVAM_WEBHOOK_SIGNING_SECRET`), `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `DEVELOPER_BACKUP_EMAIL`, `VOBIZ_AUTH_ID`, `VOBIZ_AUTH_TOKEN`, passwords or access tokens, real caller or staff phone numbers, names, transcripts, emails, OTP/card data or other real PII in this repository, a doc, a chat message or a git commit. Use secret and env names only. **Never read `.env.local` for any step in this runbook**; build-time env comes only from the local shell names listed in Step 3. Use only synthetic test data: `+9190000000xx` phone numbers (for example `+919000000081`), `Synthetic ...` names/values (for example `Synthetic Phase8 Caller`), `phase8-*@example.test` synthetic identities and the existing Phase 5 synthetic staff profiles only. There are only the two public build env names `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`; no other `NEXT_PUBLIC_*` env name exists, and `src/lib/browser-config.mjs` remains the sole env reader. The publishable/anon-equivalent key only is used in local build env - never the service-role key. Run every hosted step only on the non-production test project **`wbuqyyyucicobxygadfq`** - never against production. The client-owned PRODUCTION Supabase project MUST be created in Mumbai **`ap-south-1`** later and this runbook re-run there before live or confidential data or launch. All provider results are operator facts, never fabricated from the dashboard.

> **Scope and boundaries:** Phase 8 delivers the additive migrations **`017_phase8_wallet_billing.sql`** through **`023_phase8_digest_backup.sql`** (paste order 17-23 after frozen 001-016), the seven rolled-back verification SQL files, and **21 new Edge functions**: `wallet-summary`, `wallet-topup`, `report-volume`, `report-intents`, `report-products`, `report-outcomes`, `report-unanswered`, `report-capacity`, `reconcile`, `lost-call-check`, `lost-call-import`, `wallet-guard`, `ticket-sla`, `capacity-watch`, `daily-maintenance`, `audio-archive`, `daily-digest`, `weekly-export`, `backup-export`, `health`, `heartbeat`. The existing `keep-warm`, `dispatch-due` and `retry-events` Edge entries remain **unchanged**, as do existing Phase 1-7 migrations 001-016. Phase 8 adds the routes **`/credit`** (Credit) and **`/reports`** (Reports) with additive navigation entries only; the PDF shell redesign is **out of scope**, the design prototype under `.planning/design/` is untouched and not imported, and there is **no `/billing` route**. Zero new packages are added: `package.json` keeps only the four Phase 5 pins (`next` 16.5.3, `react` 19.3.1, `react-dom` 19.3.1, `@supabase/supabase-js` 2.120.1) and no devDependencies; Tailwind, shadcn/ui, TanStack Table/Query/Virtual, react-hook-form, zod, Recharts, Lucide and a self-hosted Noto Sans Telugu fallback are **not installed**.
>
> **Vault secret and non-secret settings:** `CRON_SECRET` is stored encrypted in Supabase Vault under secret name **`phase8_cron_secret`** and mirrored in Edge secret **`CRON_SECRET`**, decrypted only at runtime by the `SECURITY DEFINER` dispatch helper for the `x-cron-secret` header and **never in `cron.job` commands, migrations, tables, repo, logs or plaintext database secret settings**. pg_net queues outbound requests internally while processing, so the runtime header is transiently visible to pg_net queue internals during dispatch (service-role/owner boundary); never widen pg_net or queue-table access. The secrets are names only in this runbook; the operator creates the Vault secret through the Vault UI or `vault.create_secret(...)` without recording the value. The non-secret runtime config keys **`phase8_functions_base_url`** and **`vobiz_cdr_enabled`** live in the service-role-only/operator-writable table **`public.phase8_runtime_config`** (RLS enabled, no public/anon/authenticated privileges); hosted Supabase `postgres` cannot `ALTER DATABASE`/`ALTER ROLE ... SET app.*` custom GUCs (permission denied 42501), so the durable table is the supported operator path. The legacy `app.phase8_functions_base_url` and `app.vobiz_cdr_enabled` session settings (for example a session-level `set_config`) are read only as fallback. The base URL is the test project **origin** `https://<test-project-ref>.supabase.co` and the dispatcher appends `/functions/v1/<job>` (normalizing a mistakenly appended `/functions/v1` back to origin); the Vobiz flag stays off/unset unless Vobiz CDR credentials and access are verified. **Dual-store rotation:** rotate the Vault secret `phase8_cron_secret` and the mirrored Edge secret `CRON_SECRET` together in one change window, then verify with a guarded dispatch/sample job; never rotate or paste only one store and never print either value. The dispatcher **no-ops** when the Vault secret or `phase8_functions_base_url` is blank.
>
> **Honesty and carried boundaries:** The external monitor, Resend domain/sender verification, Vobiz CDR access and Sarvam analytics/recordings are **real provider results and operator facts, never fabricated**. The dashboard cannot confirm inbox delivery or external monitor setup; provider accepted is not inbox delivery. There is no provider cost or margin stored in the client database, no notification inbox, no destructive UI actions, and WhatsApp is not available (v2). Phase 2 Vobiz/telephony and Phase 4 Sarvam console blockers remain tracked. Vercel Hobby is the user-accepted licence-risk deviation **AR-2/OPS-06** (the export stays host-neutral with `trailingSlash: true`, `no rewrites`, `no server functions`, no Vercel-specific code). Sarvam stays **PAYG 4-concurrent accepted** (OPS-07: 4 concurrent, user-accepted; no Pro upgrade) with no provider cost or margin in the DB.

> **Placeholders:** every `<project-ref>`, `<test-project-ref>`, `<publishable-key-from-dashboard>`, `<user access token>`, `<recorded-...>` placeholder in URLs, recipes and commands below must be replaced with the real test-project ref (`wbuqyyyucicobxygadfq` on the non-production test project) or synthetic/operator-recorded values before running. Never point these steps at production and never paste secret values into chat or the repository.

---

## Step 0 - Prerequisites checklist

Confirm each item on the non-production test project `wbuqyyyucicobxygadfq` before starting. Names only; never paste secret values.

- [ ] **Migrations 001-016 are already applied and frozen** (Phase 1-7 baseline through `015_security_hardening.sql` and `016_followups_callbacks_transfers.sql`; never re-edit them). Phase 7 is complete. Migrations **017-023 are new** (paste order 17-23 after `016_followups_callbacks_transfers.sql`) and depend on that baseline unchanged; **001-016 stay unchanged/frozen**.
- [ ] **Node version:** Node **22.18+ / 24+ / 26** is required for the zero-dependency tests (local **v26.15.0** verified, which includes native TypeScript type stripping needed to import `.ts` modules directly). Older Node releases without native type stripping are unsupported.
- [ ] **Edge secret names are present** (confirm **names only**; never read, paste or log values): `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SARVAM_API_KEY`, `TOOL_SECRET`, `CRON_SECRET`, `SARVAM_WEBHOOK_SIGNING_SECRET` (webhook signing secret), `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `DEVELOPER_BACKUP_EMAIL`, `VOBIZ_AUTH_ID`, `VOBIZ_AUTH_TOKEN`. `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are injected by the platform automatically (names only; never put the service-role key in a browser, chat, doc or commit). `SARVAM_API_KEY`, `RESEND_*`, `DEVELOPER_BACKUP_EMAIL` and `VOBIZ_*` are optional where noted in Step 2: blank values produce honest `not_configured` / `provider_configured: false` responses with zero provider calls.
- [ ] **Vault secret name `phase8_cron_secret` is created by the operator** through the Supabase Vault UI or `select vault.create_secret(...)` (see Step 2), holding the same value as Edge secret `CRON_SECRET`; **never record, print or commit the value**. The two stores are rotated together (dual-store rotation). The dispatcher no-ops when the Vault secret or `phase8_functions_base_url` runtime config is blank.
- [ ] **Non-secret runtime config (durable table rows only):** set **`phase8_functions_base_url`** in `public.phase8_runtime_config` to the test project **origin** `https://<test-project-ref>.supabase.co` only - never append `/functions/v1`; the dispatcher appends `/functions/v1/<job>` and normalizes a mistakenly suffixed base back to the origin. Set **`vobiz_cdr_enabled`** only when Vobiz CDR credentials/access are verified. These are non-secret operator-set placeholder values only; never place a secret value in this table or any setting. Hosted Supabase rejects `ALTER DATABASE`/`ALTER ROLE ... SET app.*` custom GUCs with permission denied (42501); a session-level `set_config('app.phase8_functions_base_url', ...)` works only for that session and is not durable, so use the table (the session GUC remains a legacy test fallback).
- [ ] **Settings defaults (gates off):** `digest_enabled` **false**, `digest_time` **null**, `alert_email` **null**, `alert_whatsapp` **null**, `low_balance_amount` **null**, `negative_grace` **null**, `audio_mode` **`on_demand`**, `audio_archive_cap_mb` **600**, `purchased_concurrency_limit` **null**, `transcript_retention_days` **null**, `sla_hours` **null**, `transfer_enabled` **false**, `callback_auto_enabled` **false**. Only set `purchased_concurrency_limit` after confirming the Sarvam plan concurrency limit, and `transcript_retention_days` only if the client chooses; keep `digest_enabled` false, `audio_mode` `on_demand`, and automatic callbacks/transfers off for the walkthrough. Read-only check (SQL Editor, test project only; SELECT only):

```sql
select digest_enabled, digest_time,
       (alert_email is not null) as alert_email_configured,
       (alert_whatsapp is not null) as alert_whatsapp_configured,
       low_balance_amount, negative_grace, audio_mode, audio_archive_cap_mb,
       purchased_concurrency_limit, transcript_retention_days,
       (sla_hours is not null) as sla_hours_configured,
       transfer_enabled, callback_auto_enabled
from public.settings where id = 1;
```

- [ ] **Phase 5 synthetic staff profiles are reused, no real users:** `phase5-admin@example.test`, `phase5-manager@example.test`, `phase5-agent@example.test`, `phase5-viewer@example.test` with active matching `profiles` rows (roles `admin`, `manager`, `agent`, `viewer`). Use synthetic `phase8-*@example.test` identities for operator-provided synthetic recipient checks only; never use real staff identities, passwords or real email/phone PII. No new user is created by Phase 8.
- [ ] **Test project only:** every command below targets `wbuqyyyucicobxygadfq` (non-production) with synthetic `+9190000000xx` data; production Mumbai `ap-south-1` later. Never run them against production or with real caller data.
- [ ] **Carried blockers recorded honestly:** Phase 2 Vobiz/telephony (KYC, number, voice application, connection, staging/live deployment) and Phase 4 Sarvam console/real-call blockers remain tracked. Vercel Hobby **AR-2/OPS-06** is accepted, Sarvam **PAYG 4-concurrent accepted**, WhatsApp is **not available**, no provider cost/margin is stored, there is no notification inbox and no destructive UI actions. Leave `app.vobiz_cdr_enabled` unset/off and provider-dependent rows Pending/BLOCKED until the prerequisites actually exist.

---

## Step 1 - Apply migrations 017-023 and run the seven rolled-back verification SQL files

Paste the seven Phase 8 migrations in **exact order 17-23** in **Supabase Dashboard -> SQL Editor** on `wbuqyyyucicobxygadfq`, each expecting **`Success. No rows returned`** (re-runnable with NOTICEs only). Migrations 001-016 remain unchanged/frozen.

1. **`supabase/migrations/017_phase8_wallet_billing.sql`** (paste order 17) - wallet ledger `idempotency_key`, partial unique index, kind/created index, service-role-only SECURITY DEFINER `wallet_summary` and `wallet_topup` RPCs; no pg_cron schedules.
2. **`supabase/migrations/018_phase8_jobs_alerts.sql`** (paste order 18) - job lattice (`phase8_runtime_config`, `job_dispatches`, notification delivery/dedupe columns, `phase8_job_guard`, `phase8_cron_secret` Vault reader, `phase8_dispatch_job`, `phase8_sync_job_dispatches`, alert triggers/claims, `phase8_health_ping`, `phase8_heartbeat_cycle`), 12 static pg_cron job entries plus the dynamic daily-digest schedule; commands carry job/path/explicit timeout only and never a secret literal.
3. **`supabase/migrations/019_phase8_reports.sql`** (paste order 19) - nullable `settings.purchased_concurrency_limit`, IST-aware report aggregate RPCs, `phase8_quoted_mismatch_reason` and `phase8_capacity_peak`.
4. **`supabase/migrations/020_phase8_pipeline_jobs.sql`** (paste order 20) - `phase8_missed_call_sources`, `calls_phone_started_idx`, reconciled-result marker RPC, quote-mismatch backfill RPC and lost-call ingest RPC.
5. **`supabase/migrations/021_phase8_guard_jobs.sql`** (paste order 21) - `tickets.sla_escalated_for_due_at`, `phase8_sla_gate_open`, wallet guard, ticket SLA and capacity watch RPCs.
6. **`supabase/migrations/022_phase8_retention_archive.sql`** (paste order 22) - `settings.transcript_retention_days`, audio archive columns/index, private `phase8-call-audio` and `phase8-weekly-backups` buckets, daily-maintenance and audio-archive RPCs.
7. **`supabase/migrations/023_phase8_digest_backup.sql`** (paste order 23) - digest summary, transcript-free backup export, job-run recorder and digest delivery RPCs, private backup bucket guard.

After all seven migrations succeed, run **each** verification file top to bottom in SQL Editor. They are **NOT A MIGRATION** and must never be added to the paste order. Each runs inside one `begin;` ... `rollback;` transaction, emits **PASS notices** and leaves **zero leftover rows**; record only what was reported (never mark passed without a reported result):

- **`supabase/tests/phase8_wallet_verification.sql`** (migration 017 scope)
- **`supabase/tests/phase8_jobs_verification.sql`** (migration 018 scope)
- **`supabase/tests/phase8_reports_verification.sql`** (migration 019 scope)
- **`supabase/tests/phase8_pipeline_verification.sql`** (migration 020 scope)
- **`supabase/tests/phase8_guards_verification.sql`** (migration 021 scope)
- **`supabase/tests/phase8_retention_verification.sql`** (migration 022 scope)
- **`supabase/tests/phase8_backup_verification.sql`** (migration 023 scope)

**Schedule check (read-only):** after 018 confirm the **expected 12 static `cron.job` rows** exist with their schedules and active state, and the dynamic `phase8-daily-digest` row is **absent while `digest_enabled` is false / `digest_time` is null** (it is created only when enabled at a client-set IST time). Confirm UTC/IST conversions: daily-maintenance is `30 21 * * *` (**21:30 UTC** = 03:00 IST next day), weekly-export is `30 20 * * 6` (**Sat 20:30 UTC** = Sunday 02:00 IST), keep-warm `*/5 * * * *`, dispatch-due `* * * * *`, retry-events `*/5 * * * *`, reconcile `*/15 * * * *`, lost-call-check `0 * * * *`, ticket-sla `*/5 * * * *`, wallet-guard `*/5 * * * *`, capacity-watch `*/15 * * * *`, audio-archive `*/5 * * * *`, heartbeat `0 * * * *`. Inspect only job names/schedules/active columns (commands omitted) and confirm **no secret value in `cron.job` commands**; see Step 7 for the read-only SELECT.

---

## Step 2 - Deploy the 21 new Phase 8 Edge Functions with JWT verification disabled, Vault secret and non-secret settings

Deploy all 21 new functions with Supabase JWT verification disabled (`--no-verify-jwt`):

```
supabase functions deploy wallet-summary --no-verify-jwt
supabase functions deploy wallet-topup --no-verify-jwt
supabase functions deploy report-volume --no-verify-jwt
supabase functions deploy report-intents --no-verify-jwt
supabase functions deploy report-products --no-verify-jwt
supabase functions deploy report-outcomes --no-verify-jwt
supabase functions deploy report-unanswered --no-verify-jwt
supabase functions deploy report-capacity --no-verify-jwt
supabase functions deploy reconcile --no-verify-jwt
supabase functions deploy lost-call-check --no-verify-jwt
supabase functions deploy lost-call-import --no-verify-jwt
supabase functions deploy wallet-guard --no-verify-jwt
supabase functions deploy ticket-sla --no-verify-jwt
supabase functions deploy capacity-watch --no-verify-jwt
supabase functions deploy daily-maintenance --no-verify-jwt
supabase functions deploy audio-archive --no-verify-jwt
supabase functions deploy daily-digest --no-verify-jwt
supabase functions deploy weekly-export --no-verify-jwt
supabase functions deploy backup-export --no-verify-jwt
supabase functions deploy health --no-verify-jwt
supabase functions deploy heartbeat --no-verify-jwt
```

Or deploy from the Supabase Dashboard and turn **Verify JWT** off for all 21 functions. Confirm the existing `keep-warm`, `dispatch-due` and `retry-events` Edge entries remain **unchanged** and were not redeployed/modified by Phase 8.

**Why JWT verification is off at the platform layer, and why handler verification is authoritative:** browser-facing entries (`wallet-summary`, `wallet-topup`, the six `report-*` functions, `lost-call-import`, `backup-export`) are called through `invokeDashboardFunction` with the signed-in user's Supabase access token (`Authorization: Bearer <user access token>`) plus the publishable `apikey`; every browser-facing function still performs **handler-side `Authorization: Bearer` verification via Supabase Auth `getUser`** and checks an **active `profiles` row and role** before any RPC or store read/write. Role rules: `wallet-summary` and `report-volume`/`report-intents`/`report-products`/`report-outcomes`/`report-unanswered` allow active admin/manager/agent/viewer (agent `report-outcomes` omits `cost`; viewer `report-products` omits `outside_estimates`; agent `report-capacity` is denied 403); `wallet-topup` is admin-only; `lost-call-import` and `backup-export` allow admin/manager only; `report-capacity` allows admin/manager/viewer only; unknown/inactive profiles are denied 403. Cron-only entries (`reconcile`, `lost-call-check`, `wallet-guard`, `ticket-sla`, `capacity-watch`, `daily-maintenance`, `audio-archive`, `daily-digest`, `weekly-export`, `heartbeat`) authenticate the `x-cron-secret` header in constant time against Edge secret `CRON_SECRET`, with **no Supabase JWT** read or checked; `health` is a public GET/HEAD endpoint calling the service-role health RPC. Edge secret values are read server-side only and are never logged, echoed or placed in responses.

**CORS/preflight vs cron JSON guard - observe separately:** browser-facing entries carry custom `Authorization` and `apikey` headers, so browsers send a preflight `OPTIONS` request; their OPTIONS-aware misconfigured guard answers **204** with CORS headers (`access-control-allow-origin: *`, `access-control-allow-methods: POST, OPTIONS`, `access-control-allow-headers: authorization, apikey, content-type`) before any 405/auth check, while non-OPTIONS requests return a constant JSON `500 server_misconfigured` when unconfigured. Cron-only entries are different: they answer `OPTIONS`/non-POST with **405 Allow POST** JSON (no CORS) and use a JSON-only constant misconfigured guard without `OPTIONS` handling; unauthenticated POST returns 401. Record browser **OPTIONS 204 CORS preflight separately from cron JSON guard and 401/403 auth failures** - an unauthenticated request's 401 does not prove the browser preflight passed and a CORS failure is not an auth failure.

**Email transport:** Resend is called over HTTPS (`https://api.resend.com/emails`) only; Edge Functions block SMTP ports 25/587, so SMTP is never used. Honest statuses are `provider_accepted`, `not_configured` (zero provider calls when key/from/recipient blank) or `failed`; `provider_accepted` is not proof of inbox delivery.

**Operator setup (placeholders only; never paste secret values):**

- **Vault secret:** create the encrypted Vault secret **name** `phase8_cron_secret` in the Supabase Vault UI, or with `select vault.create_secret('<CRON_SECRET value from the operator secret store - never paste into chat or repo>', 'phase8_cron_secret', 'Phase 8 cron dispatch secret');`. The value must equal Edge secret `CRON_SECRET`; never record or print it. **Dual-store rotation:** rotate Vault `phase8_cron_secret` and Edge `CRON_SECRET` together, then verify with a sample guarded dispatch; never store the value in `cron.job` commands, migrations, tables, repo, logs or plaintext database settings.
- **Edge secret names (names only):** `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SARVAM_API_KEY`, `TOOL_SECRET`, `CRON_SECRET`, `SARVAM_WEBHOOK_SIGNING_SECRET` (webhook signing secret), `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `DEVELOPER_BACKUP_EMAIL`, `VOBIZ_AUTH_ID`, `VOBIZ_AUTH_TOKEN`. Values are never printed, pasted or logged. Optional blanks give honest `provider_not_configured` / `provider_configured: false` with zero provider calls.
- **Non-secret runtime config (durable table; placeholder values only; run in SQL Editor as a new session):** hosted Supabase `postgres` cannot run `ALTER DATABASE`/`ALTER ROLE ... SET app.*` custom GUCs (permission denied 42501). Session `set_config` works only for that session. Write the durable non-secret rows instead:

```sql
insert into public.phase8_runtime_config (key, value)
values ('phase8_functions_base_url', 'https://wbuqyyyucicobxygadfq.supabase.co')
on conflict (key) do update set value = excluded.value;
-- only when Vobiz CDR credentials/access are verified:
insert into public.phase8_runtime_config (key, value)
values ('vobiz_cdr_enabled', 'off')
on conflict (key) do update set value = excluded.value;
```

`phase8_functions_base_url` must be the test project **origin** only (`https://wbuqyyyucicobxygadfq.supabase.co` on the test project; replace with the production project origin later when re-running there) - never append `/functions/v1`; the dispatcher appends the validated `/functions/v1/<job>` path; a mistakenly appended `/functions/v1` is normalized off so URLs never double-prefix. `vobiz_cdr_enabled` stays `off`/unset until Vobiz CDR credentials and access exist, then update that row to `on`. The dispatcher **no-ops** (returns null, zero HTTP) when the Vault secret or `phase8_functions_base_url` is blank; `lost-call-check` guard stays false unless `vobiz_cdr_enabled` is on/true/1. The legacy session GUCs `app.phase8_functions_base_url` and `app.vobiz_cdr_enabled` are read only as fallback.

Function URL pattern (base origin + `/functions/v1/<function-name>`; replace `<project-ref>` with `wbuqyyyucicobxygadfq`): `https://<project-ref>.supabase.co/functions/v1/<function-name>`, for example `https://<project-ref>.supabase.co/functions/v1/health`.

---

## Step 3 - Local build gate, static export and bundle secret sweep

### 3A - No new packages (zero new packages)

Phase 8 adds **zero new packages**. Confirm `package.json` still contains **only** the four pinned packages and **no devDependencies**:

- `next` **16.5.3**
- `react` **19.3.1**
- `react-dom` **19.3.1**
- `@supabase/supabase-js` **2.120.1**

No extra package, different version or devDependency is accepted; any unexpected package (`[ASSUMED]` packages and require human approval) stops the build without installing or changing pins. Tailwind, shadcn/ui, TanStack, Recharts and similar libraries are **not installed** and must not be added. Only report pass/fail (never tokens or registry credentials).

### 3B - Local static build, fix-forward and bundle secret sweep (executor/orchestrator, no hosted credentials)

Run these commands **locally only** with **no hosted credentials**; nothing connects to Supabase, Sarvam, Vobiz, Resend or hosting. Set the two public build env **names** in the local shell only (replace placeholder values from the test project; never the service-role key):

```
NEXT_PUBLIC_SUPABASE_URL=https://<test-project-ref>.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<publishable-key-from-dashboard>
```

PowerShell: set both as `$env:NEXT_PUBLIC_SUPABASE_URL = "https://<test-project-ref>.supabase.co"` and `$env:NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "<publishable-key-from-dashboard>"`. Both values are public build-time values: the URL must be the test project `wbuqyyyucicobxygadfq` and the key must be the publishable/anon-equivalent key only - **never the service-role key**. Env is read solely in `src/lib/browser-config.mjs` as the sole env reader; no other source file reads `process.env` for these names, and no other `NEXT_PUBLIC_*` env name exists. Changing env values requires a fresh `npm run build` and redeploying `out/`.

1. If `node_modules` from the Phase 5 install exists, skip installing and run `npm run build`. Only if `node_modules` is absent, run `npm install --no-audit --no-fund` (the four existing pins unchanged; zero new packages). If the npm registry/network is unavailable or install fails for an environment reason, record the local build row as `BLOCKED` with a short non-secret reason (for example "npm registry unreachable"), leave the bundle sweep row `Pending`, **do not fabricate results**, and stop the build step.
2. Run `npm run build`. Expected: Next static export succeeds and generates `out/` with trailingSlash route directories including the new Phase 8 routes `out/credit/index.html` (`/credit`) and `out/reports/index.html` (`/reports`) plus existing Phase 5/6/7 routes `out/index.html`, `out/login/index.html`, `out/calls/index.html`, `out/call/index.html`, `out/contacts/index.html`, `out/tickets/index.html`, `out/followups/index.html`, `out/catalog/index.html`, `out/branches/index.html`, `out/staff-hours/index.html`, `out/publish/index.html`, `out/agent/index.html`, `out/settings/index.html`.
3. If the build reports compile/JSX/import/CSS/static-export errors, fix-forward **only in the owning Phase 8 files** (`src/app/credit/page.jsx`, `src/app/reports/page.jsx`, `src/app/layout.jsx`, `src/styles/phase8.css`, `src/lib/format.mjs`, `src/lib/credit.mjs`, `src/lib/reports.mjs`, `src/lib/safety-net.mjs` and their owning Phase 8 helpers), never adding dependencies/devDependencies, never changing backend/migration/DB/Edge contracts, never weakening tests, and never using Server Actions, `cookies()`/`headers()` server reads, rewrites/redirects/headers config, ISR, `next/image`, middleware or Vercel-specific code. Re-run `npm run build` until it succeeds or a genuine environment blocker remains (record `BLOCKED`/`fail` honestly).
4. **Bundle secret sweep over `out/`:** search every built file for forbidden literals `service_role`, `SUPABASE_SERVICE_ROLE_KEY`, `SARVAM_API_KEY`, `sk_`, `whsec_`, `TOOL_SECRET`, `CRON_SECRET`, `RESEND_API_KEY`, `VOBIZ_AUTH_TOKEN` - expected **zero matches** - and confirm **only the two allowed** `NEXT_PUBLIC_*` env names (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`) exist with the test-project ref present. Confirm source env reads remain confined to `src/lib/browser-config.mjs` as the sole env reader. The sweep searches names/patterns only and never prints secret values. If a forbidden literal appears, fix the owning Phase 8 source, rebuild and sweep again.

### 3C - Hosted static deploy and deep-link smoke (at checkpoint)

Deploy the built static **`out/`** directory (from Step 3B) to **Vercel Hobby** (accepted licence-risk deviation **AR-2/OPS-06**) or another host-neutral static host. No rewrites, redirects or server functions are required: the export is host-neutral with `trailingSlash: true` pre-rendered directory `index.html` files and no Vercel-specific code. Smoke direct refresh/deep links and record observed results for `/credit` and `/reports` plus the existing Phase 5/6/7 routes `/login`, `/`, `/calls`, `/contacts`, `/tickets`, `/followups`, `/call?id=<uuid>`, `/catalog`, `/branches`, `/staff-hours`, `/publish`, `/agent`, `/settings`; confirm the additive nav shows **Credit** and **Reports** for all active roles and existing nav items remain intact. Direct refresh on each path must load the route (no 404), and signed-out protected routes must redirect to `/login`. Production Mumbai `ap-south-1` and the full shell redesign are later/out of scope.

---

## Step 4 - Load the synthetic browser fixture, cleanup order and expected residuals

Open **`supabase/tests/phase8_browser_fixture.sql`** in **SQL Editor** and run the whole file on `wbuqyyyucicobxygadfq`. It is **NOT A MIGRATION**, test-project only, synthetic only, runs in a single transaction, uses `on conflict (id) do nothing`, does not mutate `settings`, `auth` or `profiles`, and does not directly insert `notifications` or `job_runs`. Expected trigger side effect: inserting fixture estimate-request tickets `...0831`/`...0832` and complaint ticket `...0833` fires `phase8_ticket_alert_trigger`, creating pending `ticket_estimate_request`/`ticket_complaint` notification rows keyed to those fixture ticket ids; `phase8_browser_cleanup.sql` removes them by fixture `ref_id`. If the fixture was already loaded, run **`supabase/tests/phase8_browser_cleanup.sql`** first, then reload the fixture.

Fixture rows loaded (fixed synthetic UUIDs `00000000-0000-4000-8000-0000000008xx`, fixed insert order rate -> contacts -> tickets -> calls -> follow-up -> wallet entries):

- **Rate:** id `8000001`, effective_from `2020-01-01`, client_rate_per_min `10`, increment_sec `60`, on conflict do nothing.
- **Contacts:** `...0801` phone `+919000000081` name `Synthetic Phase8 Caller`; `...0802` phone `+919000000082` name `Synthetic Phase8 Do Not Call` with `do_not_call` true; `...0803` phone `+919000000083` name `Synthetic Phase8 Product Enquirer`; `...0804` phone `+919000000084` name `Synthetic Phase8 Outside Vizag`.
- **Tickets:** `...0831` contact `...0801` estimate request inside Vizag; `...0832` contact `...0804` estimate request outside Vizag; `...0833` contact `...0802` complaint; `...0834` contact `...0803` product follow-up; summaries `Synthetic Phase 8 ...`, detail includes synthetic site/requirements.
- **Calls:** `...0821`..`...0828` interaction ids `synthetic-phase8-...`, inbound, recent `started_at` relative to now, varied intent/outcome/sentiment/brand/series/product_category/quote/visit/unanswered; durations and charges consistent with synthetic rate 10/min increment 60 (for example 2 min = 20, 1 min = 10, 3 min = 30); call `...0826` has `visit_planned` true on branch `lighting`; call `...0827` deliberately quotes a clearly unpublished synthetic amount (`Synthetic Phase8 Unlisted Demo switch Rs 7777`) with `review_flags` including `quoted_mismatch` and `review_state` `flagged` (no catalog mutation); call `...0828` carries one synthetic Telugu unanswered question (`Synthetic Phase8 Telugu question: వైర్ ధర ఎంత?`).
- **Follow-up:** `...0811` kind `missed_call` status `scheduled` mode `manual` contact `...0801` source call `...0828` phone `+919000000081`, requested_text `Synthetic Phase 8 missed call follow-up`, note `Synthetic Phase 8 missed call task`.
- **Wallet entries:** explicit numeric bigserial ids **`800841`..`800846`** (**never UUID wallet ids**), reference `PHASE8-BROWSER-SYNTHETIC`, notes `Synthetic Phase 8 ...`: `800841` topup +5000.00 with GST 900.00; `800842` usage -20.00 linked call `...0821`; `800843` usage -10.00 linked call `...0822`; `800844` usage -30.00 linked call `...0823`; `800845` adjustment +50.00; `800846` refund -5.00.

**Cleanup after the walkthrough:** run **`supabase/tests/phase8_browser_cleanup.sql`** in SQL Editor (NOT A MIGRATION, single transaction, synthetic only, safe on re-run and safe when rows were already deleted). It runs in this documented FK-safe order and every delete has a WHERE clause:

1. **Fixture notifications:** delete notifications where `ref_id` is in the fixture ids (contacts/tickets/calls/follow-up `...0801`..`...0834`) or `dedupe_key like 'phase8_fixture_%'` or body like `Synthetic Phase 8%`; this also removes the pending `ticket_estimate_request`/`ticket_complaint` rows created by the ticket-alert trigger for fixture tickets `...0831`/`...0832`/`...0833`.
2. **Fixture wallet_entries:** delete wallet entries where id in (`800841`, `800842`, `800843`, `800844`, `800845`, `800846`) or reference = `PHASE8-BROWSER-SYNTHETIC` or note like `Synthetic Phase 8%`.
3. **Fixture missed-call source rows:** delete `phase8_missed_call_sources` rows where `followup_id` is the fixture follow-up `...0811` or `source_key` like `phase8-browser-%`, `synthetic-phase8-%` or `phase8-fixture-%` (use synthetic `phase8-browser-*` source keys for walkthrough CSV uploads so cleanup catches them).
4. **Fixture follow-ups:** delete follow-ups where id = `...0811` or `source_call_id` in the fixture calls `...0821`..`...0828` or `contact_id` in fixture contacts `...0801`..`...0804`.
5. **Fixture ticket_events:** delete ticket events where `ticket_id` in fixture tickets `...0831`..`...0834` or `call_id` in fixture calls `...0821`..`...0828`.
6. **Fixture calls:** delete calls where id in fixture calls `...0821`..`...0828` or `interaction_id like 'synthetic-phase8-%'`.
7. **Fixture tickets:** delete tickets where id in fixture tickets `...0831`..`...0834` or `summary like 'Synthetic Phase 8%'`.
8. **Fixture contact_notes:** delete contact notes where `contact_id` in fixture contacts `...0801`..`...0804`.
9. **Fixture contacts:** delete contacts where id in fixture contacts `...0801`..`...0804` or `phone_e164` in `+919000000081`..`+919000000084` or `name like 'Synthetic Phase8%'`.
10. **Fixture rate:** delete the rate where id = `8000001`.
11. **Fixture-keyed audit rows AFTER the source deletes:** delete `public.audit_log` rows where `entity` in (`call`, `followup`, `contact`, `ticket`) and `entity_id` in the fixture id texts; never predicate on settings audit content.
12. **Safe settings reset (never delete the settings row):** `update public.settings set digest_enabled = false, digest_time = null, alert_email = null, alert_whatsapp = null, low_balance_amount = null, negative_grace = null, audio_mode = 'on_demand', purchased_concurrency_limit = null, transcript_retention_days = null, transfer_enabled = false, callback_auto_enabled = false where id = 1;`.

Cleanup **never deletes `public.settings`, `public.profiles` or `auth` rows** and never deletes or updates profiles/auth. **Expected walkthrough residuals** (deliberately left; record them in the observation): settings audit rows created during the walkthrough remain; fixture audit rows are removed after the source deletes; walkthrough-created `job_runs` / `job_dispatches` / notifications for non-fixture ids remain; `phase8_missed_call_sources` rows from a walkthrough synthetic CSV upload whose `source_key` does not use a `phase8-browser-`/synthetic prefix remain unless removed with the recorded key (record synthetic upload source keys in the observation); optional Storage backup objects in `phase8-weekly-backups` remain unless the operator removes them; the Vault secret `phase8_cron_secret` and `cron.job` rows remain; settings fields outside the reset list (for example `sla_hours`, `audio_archive_cap_mb`) remain as edited; any walkthrough-created rows for non-fixture contacts remain unless cleaned with the optional targeted cleanup keyed to recorded ids.

Optional targeted cleanup SQL keyed to recorded ids (operator only, never run blindly; use only after recording the exact ids from the walkthrough):

```sql
-- delete from public.wallet_entries where id = <recorded-wallet-entry-id>;
-- delete from public.phase8_missed_call_sources where source_key = '<recorded-source-key>';
-- delete from public.followups where id = '<recorded-followup-id>';
-- delete from public.calls where id = '<recorded-call-id>';
-- delete from public.audit_log where entity = 'followup' and entity_id = '<recorded-followup-id>';
```

---

## Step 5 - W8 browser walkthrough matrix

Walk all **37 rows** below in the browser across the four synthetic roles on the deployed `out/` static host, recording **only non-secret reported observations**. The matrix covers all **22 Phase 8 requirements** (`JOB-02`, `JOB-03`, `JOB-04`, `JOB-05`, `JOB-06`, `JOB-07`, `JOB-08`, `JOB-09`, `JOB-10`, `PIPE-12`, `PIPE-13`, `PIPE-14`, `PIPE-15`, `WALLET-01`, `WALLET-03`, `WALLET-04`, `UI-11`, `UI-12`, `PRIV-03`, `PRIV-06`, `OPS-03`, `TICKET-04`) and all **five Phase 8 success criteria**: (1) failed webhook event reprocessed up to 5 times then alerts, 15-minute reconcile backfills missing Sarvam interactions/failed deliveries, hourly lost-call check correlates Vobiz CDR into missed-call follow-ups with weekly upload fallback; (2) every scheduled job follows the pg_cron SQL guard -> pg_net POST with runtime x-cron-secret and explicit timeout -> Edge Function -> `job_runs` from `net._http_response` pattern, UTC/IST correct, missed/failed runs alerted, external uptime monitor watches health endpoint because a paused project cannot alert on itself; (3) staff record wallet top-ups with reference and GST, billing shows balance, days of credit left, per-call charges and top-up history, alerts fire low/one-day/zero/grace, inbound is never hard-stopped, unconnected outbound calls are never charged, and no provider cost or margin is stored; (4) reports answer when callers call, intents, brands/series, price enquiries/quoted mismatch, estimate requests inside/outside Vizag, visits by branch, unanswered questions, outcomes, AHT, sentiment, repeat callers, peak concurrency against 70% of the purchased limit and cost per call; (5) daily maintenance purges raw payloads older than 7 days and old job logs and alerts at 80% of database/storage, flagged-only audio archive stays under cap evicting oldest unstarred first, weekly export keeps 4 off-project copies, daily digest sends only when enabled at the client-set time, and ticket/capacity/wallet guard jobs alert only within configured gates.

Every row starts `Pending` with an empty Reported result cell; columns are `| ID | Item | Reported result | Status |`; results rules are in Step 8. Keep gates off by default during the walkthrough (`digest_enabled` false, `audio_mode` `on_demand`, automatic callbacks/transfers off, `alert_email` null, `purchased_concurrency_limit` null, `transcript_retention_days` null).

| ID | Item | Reported result | Status |
|---|---|---|---|
| W8-01 | Prerequisites: migrations 001-016 frozen/unchanged, Phase 7 complete, migrations 017-023 new after 016, test project `wbuqyyyucicobxygadfq` only, Node 22.18+/24+/26, synthetic Phase 5 staff only, Phase 2/4 blockers tracked, AR-2/OPS-06 and PAYG accepted retained | Migrations 001-016 present unchanged and Phase 7 complete; 017-023 applied as new migrations on non-production test project wbuqyyyucicobxygadfq only; Node v26.15.0; 4 synthetic Phase 5 profiles; Phase 2/4 blockers tracked; AR-2/OPS-06 and PAYG accepted deviations retained. | pass |
| W8-02 | Apply migrations 017-023 in paste order 17-23 (each expected `Success. No rows returned`; frozen 001-016 unchanged) and run all seven phase8 verification SQL files (`phase8_wallet_verification.sql`, `phase8_jobs_verification.sql`, `phase8_reports_verification.sql`, `phase8_pipeline_verification.sql`, `phase8_guards_verification.sql`, `phase8_retention_verification.sql`, `phase8_backup_verification.sql`; NOT A MIGRATION, rolled-back, PASS notices, zero leftover rows) | Migrations 017-023 applied in order via Supabase Management API (HTTP 201 each); all seven phase8_*_verification.sql files returned HTTP 201 with rollback and zero leftover synthetic rows after repairing verification SQL defects and re-applying migration 019. | pass |
| W8-03 | `cron.job` shows expected 12 static schedules with correct UTC/IST values (`30 21 * * *` = 21:30 UTC daily-maintenance, `30 20 * * 6` = Sat 20:30 UTC weekly-export, hourly lost-call-check/heartbeat, 5-minute keep-warm/retry-events/ticket-sla/wallet-guard/audio-archive, 1-minute dispatch-due, 15-minute reconcile/capacity-watch), dynamic daily-digest schedule absent while disabled, no secret literal in commands (inspect names/schedules/active only; commands omitted) | cron.job shows 12 active static phase8 jobs with expected UTC/IST schedules (30 21 * * *, 30 20 * * 6, hourly lost-call-check/heartbeat, 5-minute jobs, 1-minute dispatch-due, 15-minute reconcile/capacity-watch); phase8-daily-digest absent while digest disabled; commands checked for allowed arguments only and no secret literal. | pass |
| W8-04 | Vault secret `phase8_cron_secret` and Edge secret `CRON_SECRET` confirmed by name only with value never shown/never stored in repo/cron commands/plaintext DB settings; non-secret runtime config rows `phase8_functions_base_url` (origin only) and `vobiz_cdr_enabled` set in `public.phase8_runtime_config` per placeholders (hosted ALTER DATABASE app.* is permission denied; session set_config is fallback only); dual-store rotation documented; dispatcher no-op checked when Vault secret or base URL blank | Vault secret phase8_cron_secret created via API with same value as Edge CRON_SECRET (values never printed); phase8_runtime_config row phase8_functions_base_url=https://wbuqyyyucicobxygadfq.supabase.co (origin only) and vobiz_cdr_enabled unset/off; Edge CRON_SECRET confirmed by name; dispatcher no-op/blank behaviour verified in phase8_jobs_verification.sql; dual-store rotation documented. | pass |
| W8-05 | 21 Edge Functions deployed with `--no-verify-jwt` (wallet-summary, wallet-topup, report-volume, report-intents, report-products, report-outcomes, report-unanswered, report-capacity, reconcile, lost-call-check, lost-call-import, wallet-guard, ticket-sla, capacity-watch, daily-maintenance, audio-archive, daily-digest, weekly-export, backup-export, health, heartbeat) + secret names confirmed names only + browser OPTIONS 204 CORS preflight observed separately from cron JSON guard (405 Allow POST/JSON 500/401) + existing keep-warm, dispatch-due, retry-events entries unchanged | 21 new Edge Functions deployed with --no-verify-jwt (52 total functions; Management API confirms verify_jwt false for all 21); existing keep-warm/dispatch-due/retry-events unchanged; Edge secret names confirmed (optional RESEND_*/VOBIZ_* absent); live browser OPTIONS /wallet-summary returned 204 with allow-origin * and POST/OPTIONS; cron OPTIONS /reconcile returned 405 and unauthenticated POST returned 401. | pass |
| W8-06 | Zero new dependencies; `package.json` exactly four pins (next 16.5.3, react 19.3.1, react-dom 19.3.1, `@supabase/supabase-js` 2.120.1) with zero devDependencies; all new Phase 8 tests and full suite pass (or reported failure recorded honestly) | package.json keeps exactly four pinned dependencies and zero devDependencies; full zero-dependency test suite passes 1461/1461 (includes Phase 8 review-fix, hosted verification-SQL fixes, Phase 9 plans and runbook tests). | pass |
| W8-07 | Local build/bundle sweep gate: `npm run build` succeeds to `out/` with `/credit` and `/reports` plus existing routes, bundle sweep over `out/` finds zero forbidden literals (service_role, SUPABASE_SERVICE_ROLE_KEY, SARVAM_API_KEY, sk_, whsec_, TOOL_SECRET, CRON_SECRET, RESEND_API_KEY, VOBIZ_AUTH_TOKEN), only the two public NEXT_PUBLIC_* names, sole env reader `src/lib/browser-config.mjs` - or BLOCKED with non-secret reason (npm registry/network unavailable); no fabricated result | npm run build succeeded with 24 static routes including /credit and /reports; bundle sweep over out/ found 0 forbidden secret literals; only the two public NEXT_PUBLIC_* env names exist; sole source env reader src/lib/browser-config.mjs. | pass |
| W8-08 | Static host redeploy of `out/` (Vercel Hobby accepted AR-2/OPS-06 or host-neutral alternative); direct refresh/deep links `/credit` and `/reports` load; nav shows Credit and Reports for all active roles; existing Phase 5/6/7 routes and nav preserved; signed-out protected routes redirect to `/login` | push to GitHub main (ccff880) triggered Vercel production deployment dpl_CHaqoXArwEo5zDLLZayQ1gGEBGLs READY; live https://nagraju.vercel.app/ 16 routes returned HTTP 200 including /credit/ and /reports/; signed-out auth gate renders login; nav Credit/Reports preserved; existing Phase 5/6/7 routes load. | pass |
| W8-09 | `phase8_browser_fixture.sql` load (single transaction, synthetic only, on conflict do nothing, no settings/auth/profiles mutation, no notifications/job_runs fabrication) + documented ordered `phase8_browser_cleanup.sql` (every delete WHERE-scoped, FK-safe order) + safe settings reset to listed defaults + never deletes settings/profiles/auth + residuals documented | phase8_browser_fixture.sql loaded cleanly (4 synthetic contacts, 8 calls, 6 wallet entries verified); phase8_browser_cleanup.sql ran in documented order and post-cleanup fixture contacts/calls/wallet entries/notifications counts are 0; settings reset never deletes settings/profiles/auth and residuals documented. | pass |
| W8-10 | WALLET-01/UI-11 admin `/credit`: balance/days of credit/rate/charges by day and per-call/top-ups/extended details; Record a top-up dialog care level 3 with consequence sentence and 1.5 s hold-to-confirm (`1500 ms`) + keyboard two-step `Confirm and record` + in-memory idempotency key + single invoke + no auto-retry; ledger append-only preserved (no edit/delete UI/path); Realtime `wallet_entries` subscription only for ledger roles | | Pending |
| W8-11 | WALLET-04/UI-11 `/credit`: balance, days of credit left, rate, charges by day and per-call, top-ups/adjustments/refunds, alert settings (admin/manager only; low threshold, negative grace, alert email/WhatsApp configured booleans, digest gate), GST recorded on top-up and invoiced outside the dashboard, no provider cost or margin stored or displayed | | Pending |
| W8-12 | WALLET-03 `/credit`: low-balance, about one-day-left, zero and negative-grace alerts repeat; negative balance allowed down to `negative_grace` (calls continue while balance is negative); inbound calls never auto-stopped; only an admin can pause the phone line; no automatic pause/stop control exists | | Pending |
| W8-13 | UI-11 role views on `/credit`: manager read-only with "Only admins can record a top-up."; viewer read-only overview with no alert settings and no credit guard job queries; agent balance-only view calling only `wallet-summary` with zero ledger/settings/job_runs queries; invalid/unauthenticated role no-permission notice with zero queries | | Pending |
| W8-14 | `/credit` states and accessibility: loading/empty/error/offline/partial/stale/toast, 360px phone layout, Telugu `lang="te"` CSS, focus rings, skip link, footer timezone shown once, no wallet/billing user-facing copy and no `/billing` route | | Pending |
| W8-15 | UI-12 `/reports`: nine report cards with exact section-12 questions (when callers call, what callers want, how calls end, brands/series asked, estimates in/outside Vizag, visits by branch, unanswered questions, what the line costs, are we near the call limit) + chart/table toggles/CSV export; date chips Today / 7 days / 30 days / Custom with Apply; supplementary quoted-price mismatch list, AHT, sentiment, repeat callers; card 8 cost per call and card 9 capacity/70% limit | | Pending |
| W8-16 | UI-12 role views on `/reports`: agent gets cards 1-7 only, no cost, no capacity/card 9, zero `report-capacity` calls; viewer gets full caller reports plus cost/capacity but no safety-net zone and zero safety-net queries; admin/manager get full reports plus Safety net and exports zone; invalid role gets no-permission with zero queries | | Pending |
| W8-17 | PIPE-15 quoted mismatch review list: counts/reasons/flags shown; synthetic quoted mismatch row (`Synthetic Phase8 Unlisted Demo switch Rs 7777`) appears with reason `quoted_amount_not_published` and `quoted_mismatch` flag; partial discrepancy state handled honestly; mismatch row never auto-corrected, no catalog mutation from review | | Pending |
| W8-18 | OPS-03 capacity card/scenarios: formula peak-hour calls x average minutes / 60, plan scenario table, alert at 70% of purchased limit, weekly peak-concurrency report for 8 weeks ending with selected range, limit configured shows thresholds/statuses, unknown/null limit hides chart and limit tables (no invented limit) while static scenarios remain | | Pending |
| W8-19 | TICKET-04: new estimate request or complaint always raises alert trigger/outbox notification (PII-free request-number body); near/past-due alerts and one-level escalation fire only when `sla_hours` has a positive numeric entry; gate off/on shown honestly (Off when no due times, Waiting for work when no run); no fake OK | | Pending |
| W8-20 | JOB-10 every job pattern verified: pg_cron SQL guard -> `phase8_dispatch_job` -> pg_net POST with runtime `x-cron-secret` from Vault and explicit timeout -> Edge Function -> `job_dispatches` synced with `net._http_response` into `job_runs` using safe allowlisted detail (no PII/secret); sample dispatch/guard shows job_runs row and safe detail; UTC/IST schedule integrity | Hosted cron dispatch pipeline observed: cron.job -> phase8_dispatch_job -> pg_net -> Edge functions wrote job_runs rows (keep-warm ok, wallet-guard ok, reconcile ok with allowlisted provider_configured:false detail) and job_dispatches sync; safe detail contains no PII or secret; schedules verified UTC/IST. | pass |
| W8-21 | JOB-02 heartbeat + public health endpoint `/functions/v1/health` response observed; jobs table shows heartbeat/job_runs; external uptime monitor row stays Pending/BLOCKED unless operator reports monitor setup; paused project cannot self-alert honesty; no fake monitor/health result | Public /functions/v1/health returned HTTP 200 {"ok":true,"status":"healthy"}; external uptime monitor is not configured/reported and cannot be confirmed from the dashboard (paused project cannot self-alert); heartbeat real run observation pending. | BLOCKED |
| W8-22 | PIPE-12 retry-events: failed webhook event reprocessed up to 5 tries then alerts; retry exhaustion notification dedupe; email delivery status shown honestly (provider_accepted/not_configured/failed); sample job run recorded; real provider row Pending/BLOCKED only if no provider access | | Pending |
| W8-23 | JOB-04 wallet-guard sample run: alert notification rows for low/one_day/zero/grace levels with repeat/dedupe; email delivery provider status honest (accepted/not_configured/failed); settings/wallet rows never mutated by guard; no automatic pause | | Pending |
| W8-24 | JOB-05 ticket-sla sample run: gate off with `sla_hours` null/empty returns zero DML/alerts; with a positive numeric SLA it alerts near/past-due and escalates one priority level once per due-at with constant ticket event; no PII | | Pending |
| W8-25 | JOB-06 capacity-watch sample run: null/non-positive `purchased_concurrency_limit` shows unconfigured with zero alerts; positive limit computes 15-minute peak concurrency against 70% threshold (`within`/`near`/`at_limit`) with alert notification; configured-vs-unknown honesty | | Pending |
| W8-26 | JOB-03/PRIV-06 daily-maintenance sample run: raw payloads older than 7 days purged while metadata/idempotency kept; old job logs/alerts purged (`job_dispatches` 7d, `job_runs` 30d, `notifications` 90d); DB/storage percent computed; 80% alert deduped per IST day; transcript retention trims oldest only when `transcript_retention_days` positive AND DB near limit (>=80%); no transcript trim when unset | | Pending |
| W8-27 | JOB-08/PRIV-03 audio-archive: default `audio_mode` `on_demand` idle shows Off/idle zeros and no provider calls; `flagged_only`/`all` pending criteria and archive copy/eviction verified; cap `audio_archive_cap_mb` (default 600 MB) evicts oldest unstarred audio first, starred never evicted; evicted calls become `audio_state` `evicted` with `audio_evicted_at` and are not re-selected or re-archived; `all` shows free-plan warning copy; real WAV archive row Pending/BLOCKED until provider/audio access exists | | Pending |
| W8-28 | JOB-07 daily-digest: disabled default (`digest_enabled` false) sends nothing and no schedule; enabled at client-set `digest_time` sends only when `alert_email` and Resend are configured; provider accepted/failed/not configured statuses shown honestly; no WhatsApp; no inbox-delivery claim; no PII in digest counts/body | | Pending |
| W8-29 | JOB-09 weekly-export: Sunday 02:00 IST schedule; keeps newest 4 private Storage copies in `phase8-weekly-backups`; export excludes transcripts (calls without transcript), profiles/settings/auth/webhook payloads/tool requests/secrets; developer email copy statuses honest (accepted/not_configured/failed), no inbox claim; sample run recorded | | Pending |
| W8-30 | Manual backup (`backup-export`): admin/manager only, care level 2 dialog, `{action:'manual'}` records job_runs under weekly-export with manual trigger; honest storage/email statuses and run id; agent/viewer get 403 and no UI; >10 s progress honest note; no destructive unconfirmed action | | Pending |
| W8-31 | PIPE-13 reconcile: runs every 15 minutes; backfills missing Sarvam interactions from last 24 hours via `apply_inbound_result` and retries failed webhook deliveries bounded to <=200; unconfigured (`SARVAM_API_KEY`/config blank) returns `provider_configured:false` with zero provider calls; real Sarvam provider row Pending/BLOCKED if no verified staging analytics access | Cron reconcile ran and recorded job_runs ok=true with detail provider_configured:false (zero provider calls); real Sarvam staging analytics access/deployment is missing, so real provider reconcile remains blocked. | BLOCKED |
| W8-32 | PIPE-14 lost-call-check: hourly cron guard keyed to `app.vobiz_cdr_enabled`; Vobiz CDR records compared to calls within time window, unmatched inbound creates missed_call follow-ups idempotently, duplicates/do_not_call honoured; fallback upload is fallback only; real Vobiz CDR row Pending/BLOCKED if credentials/records missing | VOBIZ_AUTH_ID/VOBIZ_AUTH_TOKEN are absent and app.vobiz_cdr_enabled is off; real Vobiz CDR lost-call check blocked pending Vobiz credentials/records. | BLOCKED |
| W8-33 | PIPE-14 lost-call-import fallback: admin/manager only, care level 2 dialog, CSV text <=5 MiB with raw cap, confirm counts exact (`rows_received`, `matched_existing_calls`, `missed_calls_created`, `followups_created`, `duplicates_skipped`, `invalid_rows`), no row preview/log/browser storage, mapped errors, sample synthetic CSV upload observed (or honest fail/blocked) | | Pending |
| W8-34 | Resend/email honesty: HTTPS API only (SMTP blocked), `not_configured`/`failed`/`provider_accepted` shown truthfully, provider accepted is not inbox delivery; domain/sender verification and developer recipient are operator rows Pending/BLOCKED unless operator reports setup; synthetic `phase8-*@example.test` only | Resend intentionally left unconfigured / email notifications off per user decision 2026-12-22 — not required for submission; digest remains disabled and email statuses honestly show `not_configured` with zero provider calls; add RESEND secrets later only if email delivery is wanted. | BLOCKED |
| W8-35 | Safety net zone `/reports` admin/manager only: 13 jobs shown with statuses `OK`, `Failed`, `Stale`, `Waiting for work`, `Off`, `No run recorded`, `Not configured` - never fake OK on zero rows/missing runs; detail allowlist and no PII; raw job ids admin only, manager sees plain labels only; agent/viewer zero queries; unconfigured reconcile/lost-call-check with `provider_configured:false` show `Not configured`, not OK | | Pending |
| W8-36 | `/reports` screen states/accessibility: loading/empty/error/partial/per-card retry, care level 2 dialogs with focus trap/Escape/focus return, CSV formula guard, Telugu `lang="te"`, phone cards use table semantics `th scope`, no console errors, no browser storage/direct writes, no `window.confirm`, no raw hex colors | | Pending |
| W8-37 | Honesty/secrets/residuals review: no secret/PII values in repo/logs/responses, never read `.env.local` for any step in this runbook, test project only, production Mumbai `ap-south-1` later, AR-2/OPS-06 retained, PAYG accepted retained, PDF shell migration out of scope and prototype untouched, no `/billing` route, no WhatsApp, visit next-7-days residual recorded, cleanup residuals and safe settings reset recorded, Phase 2/4/6 blockers remain tracked, Phase 9 owns go-live/acceptance | | Pending |

---

## Step 6 - Real provider checks and honesty procedure

**Honesty rule:** never fabricate provider, call, cron, email, archive, monitor or browser results. Only a reported real observation may fill a matrix row. While any prerequisite below is missing, leave the related rows **Pending/BLOCKED** with the missing prerequisite reason; keep gates off by default (`digest_enabled` false, `audio_mode` `on_demand`, `alert_email` null, `purchased_concurrency_limit` null, `transcript_retention_days` null, automatic callbacks/transfers off).

**Prerequisites checklist (only run each real check when its prerequisites exist):**

- [ ] **Sarvam staging analytics/recordings access:** staging deployment analytics API access, agents app id/config, and objects exist; otherwise `reconcile` real analytics backfill/delivery retry and real WAV recording archive rows stay Pending/BLOCKED (no provider call claimed).
- [ ] **Vobiz CDR API access or explicit fallback-only decision:** Vobiz Auth ID/Token and CDR API records accessible; otherwise set `app.vobiz_cdr_enabled` off and record the lost-call-check real CDR row Pending/BLOCKED with fallback upload noted as fallback only. Phase 2 Vobiz/telephony KYC/number/voice app still tracked.
- [ ] **Resend verified sender/domain and operator-approved synthetic test recipients:** `RESEND_FROM_EMAIL` verified domain/sender and `DEVELOPER_BACKUP_EMAIL`/`alert_email` are operator-provided synthetic/test or approved addresses only (`phase8-*@example.test`); the dashboard cannot verify sender/domain or inbox delivery. Record provider accepted/failed/not_configured honestly; provider accepted is not inbox delivery.
- [ ] **External uptime monitor:** operator confirms an external free monitor points at `https://<test-project-ref>.supabase.co/functions/v1/health`; the dashboard cannot confirm external monitor setup, and a paused project cannot alert on itself - leave this row Pending/BLOCKED unless the operator reports it.
- [ ] **Real recording/audio access and Phase 4 Sarvam console:** real WAV recording download/archive and Phase 4 Sarvam console credential/version status must be verified by the operator; otherwise audio archive real-copy row stays Pending/BLOCKED.
- [ ] **Test project only:** synthetic data only; no production or real caller PII; production Mumbai `ap-south-1` later.

**Procedure only when prerequisites exist:** observe reconcile backfill/delivery retry counts and `provider_configured` honesty; lost-call correlated missed-call followups/duplicates/do-not-call; audio archive copy/eviction under cap with starred protection; daily digest provider status and weekly/manual backup storage copy statuses (4 copies kept, developer email status) without claiming inbox delivery; external monitor reachability only as reported. If a check cannot run, record Pending/BLOCKED honestly with the missing prerequisite; fallback upload remains fallback only; gates stay off by default.

**Capacity measurement limitation (honest):** `phase8_capacity_peak` counts inbound call intervals from `public.calls`; rows with `ended_at` null are treated as ongoing through the window end (`p_to`), including null `duration_sec`, so they never collapse to zero length. However the only call INSERT path (`apply_inbound_result`) writes a call row after the call result is applied, so genuinely in-progress live calls are not present in `public.calls` until then and peak concurrency can be understated during a real overload. Treat capacity-watch/report peaks as a floor from recorded calls until a live call-start signal is added; do not describe a "within" status as proof of live concurrency.

---

## Step 7 - Read-only verification queries (test project, synthetic ids only)

Run these read-only SELECT statements in **SQL Editor** on `wbuqyyyucicobxygadfq` after the walkthrough. They never print secret values or real PII and never modify rows.

Schedule rows (job names/schedules/active columns only; **commands omitted**, never a secret value):

```sql
select jobname, schedule, active
from cron.job
order by jobname;
```

Recent job runs with safe detail only (no PII; `provider_configured` and allowlisted status fields):

```sql
select id, job, started_at, ok,
       detail->>'provider_configured' as provider_configured,
       detail->>'trigger' as trigger
from public.job_runs
order by started_at desc
limit 50;
```

Dispatch/response status only (no content/PII; never select `net._http_response.content`):

```sql
select request_id, job, path, timeout_ms, dispatched_at, synced_at,
       response_status, ok
from public.job_dispatches
order by dispatched_at desc
limit 50;

select id, status_code, timed_out
from net._http_response
order by id desc
limit 50;
```

Notification delivery status counts (no bodies/PII):

```sql
select kind, delivery_status, count(*) as total
from public.notifications
group by kind, delivery_status
order by kind, delivery_status;
```

Runtime config keys (non-secret; confirm base URL origin only and Vobiz flag off/unset unless verified):

```sql
select key, value
from public.phase8_runtime_config
where key in ('phase8_functions_base_url', 'vobiz_cdr_enabled')
order by key;
```

Settings gates/limits (booleans/null presence only; never print `alert_email`/`alert_whatsapp` values):

```sql
select digest_enabled, digest_time,
       (alert_email is not null) as alert_email_configured,
       (alert_whatsapp is not null) as alert_whatsapp_configured,
       low_balance_amount, negative_grace, audio_mode, audio_archive_cap_mb,
       purchased_concurrency_limit, transcript_retention_days,
       (sla_hours is not null) as sla_hours_configured,
       transfer_enabled, callback_auto_enabled
from public.settings
where id = 1;
```

Vault secret **name** only - **never select Vault decrypted secret values** (no `vault.decrypted_secrets` selection; never print a value):

```sql
select name
from vault.secrets
where name = 'phase8_cron_secret';
```

Storage metadata only (no export contents, no file bodies):

```sql
select id, name, public, file_size_limit
from storage.buckets
where name in ('phase8-call-audio', 'phase8-weekly-backups');

select bucket_id, name, created_at, (metadata->>'size')::bigint as size_bytes
from storage.objects
where bucket_id in ('phase8-call-audio', 'phase8-weekly-backups')
order by created_at desc
limit 50;
```

Fixture cleanup check (counts only, synthetic ids; fixture rows should be gone after cleanup; settings flags reset; profiles/auth untouched):

```sql
select
  (select count(*) from public.contacts where id::text like '00000000-0000-4000-8000-0000000008%') as fixture_contacts,
  (select count(*) from public.tickets where summary like 'Synthetic Phase 8%') as fixture_tickets,
  (select count(*) from public.calls where interaction_id like 'synthetic-phase8-%') as fixture_calls,
  (select count(*) from public.followups where id = '00000000-0000-4000-8000-000000000811') as fixture_followup,
  (select count(*) from public.wallet_entries where reference = 'PHASE8-BROWSER-SYNTHETIC') as fixture_wallet,
  (select count(*) from public.rates where id = 8000001) as fixture_rate;
```

No secret-value scan is printed in results; the only secret check is the Step 3B bundle sweep pattern scan over `out/` (names/patterns only, never printing values).

---

## Step 8 - Recorded results rules and open items

**Recording rules (honesty):** The Step 5 matrix is the single recorded results table (columns `| ID | Item | Reported result | Status |`). Every row is authored `Pending` with an empty Reported result cell. Fill the Reported result cell **only** from reported non-secret observations: the local build/sweep row may be filled only from the observed local command result, the tests row only from the observed local test result, and the hosted/browser/provider rows only from user/orchestrator-reported observations. Allowed Status values are only `Pending`, `pass`, `fail` or `BLOCKED`. Any `pass` or `fail` row requires a non-empty short reported observation; `Pending` rows keep the Reported result cell empty; `BLOCKED` may carry a short reason. Unreported items stay `Pending`; reported failures stay `fail` with the observation and remain open issues without weakening tests or fabricating verification. Never write `pass` without a reported observation. Real provider rows stay `Pending`/`BLOCKED` while their prerequisites (Phase 2 Vobiz/telephony, Phase 4 Sarvam console, Resend sender/domain/recipient, external monitor, Vobiz CDR access, real recordings) are missing; never fabricate a provider, email, cron, call or archive result. Never record secret values, passwords, tokens, real caller or staff phone numbers, transcripts, real PII or raw exported contents in this table, chat or commits; never read `.env.local` for any step in this runbook.

**Test contract:** `tests/phase8-runbook.test.mjs` is zero-dependency and state-agnostic by default, stays green for the authored all-Pending state and later mixed post-checkpoint states, parses the 4-cell W8 rows (statuses Pending/pass/fail/BLOCKED, Pending empty, pass/fail non-empty, BLOCKED optional reason), and additionally enforces every row Pending/empty when `EXPECT_PENDING_ROWS=1` is set in the environment during authoring verification.

**Open items carried outside Phase 8:** Phase 2 Vobiz/telephony (KYC/number/connection) and Phase 4 Sarvam console/real-call blockers remain tracked; Phase 6 hosted/manual blockers may remain open; the client-owned production Supabase project must be created in Mumbai `ap-south-1` later and this runbook re-run there. Vercel Hobby **AR-2/OPS-06** and **PAYG 4-concurrent accepted** remain recorded deviations/limitations; WhatsApp is not available (v2); no provider cost or margin is stored; there is no notification inbox; there are no destructive UI actions; no `/billing` route exists; the PDF shell migration is out of scope and the prototype is untouched; Phase 9 owns go-live/acceptance. After the walkthrough record the cleanup observation and cleanup residuals honestly: fixture rows deleted, safe settings reset, settings audit rows/job_runs/job_dispatches/notifications/optional Storage backup objects/Vault secret `phase8_cron_secret` and `cron.job` rows remain as documented residuals. DPDP note: synthetic fixture data only; do-not-call is honoured; no real PII is used or recorded. **DPDP contact erasure:** the admin/manager `contact-erase` flow now removes the erased contact's archived WAV objects from `phase8-call-audio` and the stored backup objects in `phase8-weekly-backups` that could contain the erased contact, and returns honest cleanup statuses (`audio`: `remote_not_stored`, `archived_deleted`, `archive_delete_failed` or `archive_status_unknown`; `backups`: `none`, `deleted`, `list_failed` or `delete_failed`; `emailed_backups`: `not_retractable`). Previously emailed backup copies cannot be retracted by the service — the operator must delete the sent developer email and any attachment copies per policy and record that follow-up. Contact erasure never deletes unrelated contacts or the audit trail; if cleanup reports a failure status, re-run targeted Storage removal before closing the request.

---

*Phase: 08-safety-net-jobs-wallet-billing-reports-alerts*

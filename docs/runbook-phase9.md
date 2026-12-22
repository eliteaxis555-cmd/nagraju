# Phase 9 Runbook - Hardening, Launch Acceptance & Go-Live

> **Who does what:** The **agent writes and commits** the Phase 9 hardening scripts `scripts/phase9-api-surface-audit.mjs` and `scripts/phase9-dpdp-check.mjs`, the operator contract `docs/phase9-api-surface.md`, migration `024_phase9_audit_hardening.sql`, the verification SQL files `supabase/tests/phase9_audit_coverage_verification.sql` and `supabase/tests/phase9_dpdp_verification.sql`, the tests `tests/phase9-api-surface.test.mjs`, `tests/phase9-audit-coverage.test.mjs`, `tests/phase9-dpdp-contract.test.mjs`, `tests/phase9-runbook.test.mjs`, and this runbook. The agent never connects to Supabase, Sarvam, Vobiz, Resend or hosting and never reads any environment file. **You (the user/project owner) or the orchestrator** applies SQL, deploys and verifies the 52 functions, runs local build/sweep and static-host redeploy when possible, performs the scripted staging then live acceptance calls, the audit drill, the DPDP walkthrough and provider checks only when prerequisites exist, handles number forwarding/watch/fallback, and reports **non-secret observations only**. The **executor or orchestrator** may run local static tests/scripts and the local static build with no hosted credentials and may fix-forward only within the plan's allowed Phase 9 files; it does not modify source/UI/migrations/Phase 1-8 files.

> **Secrets and privacy:** This document **names secrets only**. **Never paste, commit or log secret values**, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SARVAM_API_KEY`, `TOOL_SECRET`, `CRON_SECRET`, `SARVAM_WEBHOOK_SIGNING_SECRET` (webhook signing secret), `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `DEVELOPER_BACKUP_EMAIL`, `VOBIZ_AUTH_ID`, `VOBIZ_AUTH_TOKEN`, Vault secret name `phase8_cron_secret`, passwords, access tokens, real caller or staff phone numbers, names, transcripts, emails, OTP/card data or any other real PII in this repository, a doc, a chat message or a git commit. Use secret and env names only. Never read `.env.local` for any step in this runbook; build-time env comes only from the local shell names listed in Step 2. Use only synthetic test data: `+9190000000xx` phone numbers, `Synthetic ...` names/values, `phase5-*@example.test`, `phase6-*@example.test`, `phase7-*@example.test` and `phase8-*@example.test` synthetic identities, and existing Phase 5 synthetic staff profiles only. Run staging/test work only on the non-production test project **`wbuqyyyucicobxygadfq`** - never production. The client-owned PRODUCTION Supabase project MUST be created in Mumbai **`ap-south-1`** later and this runbook re-run there before live or confidential data or launch. All real provider/phone/hosted results are operator facts, never fabricated; no security, PII or secret values in results or commits.

> **Scope and boundaries:** Phase 9 adds only `scripts/phase9-api-surface-audit.mjs`, `scripts/phase9-dpdp-check.mjs`, `docs/phase9-api-surface.md`, migration `024_phase9_audit_hardening.sql` (paste order 24 after frozen 001-023), verification SQL files `supabase/tests/phase9_audit_coverage_verification.sql` and `supabase/tests/phase9_dpdp_verification.sql` (NOT migrations), tests `tests/phase9-*.test.mjs`, this runbook and its zero-dependency test. There are **no new Edge Functions**: 52 active functions = 31 existing + 21 Phase 8, deployed with `--no-verify-jwt` per the Phase 1-8 lists. Zero new packages: `package.json` keeps exactly the four pins (`next` 16.5.3, `react` 19.3.1, `react-dom` 19.3.1, `@supabase/supabase-js` 2.120.1) and zero devDependencies. Migrations 001-023 remain frozen. No UI redesign, PDF shell migration or prototype changes; the current UI (including Quiet Intelligence 2.0 design and Phase 8 Reports/Credit restyle) remains under separate user review. Accepted deviations remain recorded: AR-2/OPS-06 (Vercel Hobby non-commercial licence risk) and OPS-07 (Sarvam PAYG 4 concurrent accepted). The flagged Phase 2 Nagaraj staging baseline `app_version 3` lacks AI/recording disclosure and carries unconfirmed specifics; it is NOT cleared here. Phase 2 Vobiz/telephony, Phase 4 Sarvam console and Phase 6 manual/provider blockers remain tracked. No VPS. Real provider/phone/hosted results start Pending/BLOCKED and are never fabricated.

> **Placeholders:** every `<project-ref>`, `<test-project-ref>`, `<publishable-key-from-dashboard>`, `<owner placeholder>`, `<recorded-...>` placeholder in URLs, commands and tables must be replaced with the real test-project ref (`wbuqyyyucicobxygadfq` on the non-production test project) or synthetic/operator-recorded non-secret values before running. Never point hosted steps at production by accident, never paste secret values into chat or the repository, and never copy production data into docs, chat or commits.

---

## Step 0 - Prerequisites checklist and launch ownership matrix

Confirm each item on the non-production test project `wbuqyyyucicobxygadfq` before starting. Names only; never paste secret values.

- [ ] **Migrations 001-023 are already applied and frozen** through `023_phase8_digest_backup.sql` (Phase 1-8 baseline; never re-edit them). Migration **024 is new** (`024_phase9_audit_hardening.sql`, paste order 24 after `023_phase8_digest_backup.sql`) and depends on that baseline unchanged. Phase 7 is complete; Phase 8 08-10 results and any open Phase 8 blockers are considered honestly, not assumed passed.
- [ ] **Node version:** Node **22.18+ / 24+ / 26** is required for the zero-dependency tests (local **v26.15.0** verified, which includes native TypeScript type stripping). Older Node releases without native type stripping are unsupported.
- [ ] **Edge secret names are present (confirm names only; never read, paste or log values):** `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SARVAM_API_KEY`, `TOOL_SECRET`, `CRON_SECRET`, `SARVAM_WEBHOOK_SIGNING_SECRET`, `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `DEVELOPER_BACKUP_EMAIL`, `VOBIZ_AUTH_ID`, `VOBIZ_AUTH_TOKEN`. The Vault secret name `phase8_cron_secret` exists with the same value as Edge `CRON_SECRET` (dual-store rotation); never print or store either value in `cron.job` commands, migrations, tables, repo, logs or plaintext settings. Optional provider secrets that are blank produce honest `not_configured` / `provider_configured: false` statuses with zero provider calls.
- [ ] **Synthetic staff profiles only:** `phase5-admin@example.test`, `phase5-manager@example.test`, `phase5-agent@example.test`, `phase5-viewer@example.test` with active matching `profiles` rows (roles `admin`, `manager`, `agent`, `viewer`). Never use real staff identities, passwords or PII. Phase 9 creates no new user.
- [ ] **Test project vs production separation:** all staging/test steps target `wbuqyyyucicobxygadfq` (non-production, Singapore region) with synthetic `+9190000000xx` data only. The client-owned production Mumbai `ap-south-1` project is created later, migrations 001-024 are applied and verified there, 52 functions/secrets configured there, and this runbook re-run there before live or confidential data.
- [ ] **Accepted deviations and flagged baseline recorded:** AR-2/OPS-06 Vercel Hobby remains an accepted licence-risk deviation (host-neutral export only); OPS-07 Sarvam PAYG 4 concurrent remains accepted (no Pro upgrade) with capacity expectations documented; flagged Phase 2 Nagaraj staging baseline `app_version 3` lacks AI/recording disclosure and carries unconfirmed branch/phone/price specifics. Do not silently rewrite/revert that prompt or clear the flag without a reported refresh, commit, release and real-call verification.
- [ ] **Carried blockers tracked:** Phase 2 Vobiz/telephony (KYC, number, voice application, connection, staging/live deployment, real calls), Phase 4 Sarvam console credential/version commits/real calls and Phase 6 manual/hosted/provider release/rollback blockers remain tracked. Leave dependent rows Pending/BLOCKED until prerequisites actually exist.
- [ ] **Client answers:** section-21 client inputs (branch phones/addresses and hours, series spellings, every price + unit, languages + starting language, greeting wording, transfer destination/hours, callback policy, expected volume, digest preference) must be supplied OR the related feature must be verifiably off/null. Never invent an answer.
- [ ] **Suggested defaults for the drill:** keep gates off unless a controlled test requires them (`digest_enabled` false, `audio_mode` `on_demand`, `transfer_enabled` false, `callback_auto_enabled` false, `alert_email` null, `purchased_concurrency_limit` null, `transcript_retention_days` null); restore safe defaults after any controlled change.

### Launch ownership matrix (fill roles with placeholder names only; never real phone numbers or passwords)

| Owner role | Assigned owner (placeholder) | Responsibility in Phase 9 / go-live | Escalation path |
|---|---|---|---|
| Client business sign-off owner | `<client business sign-off owner placeholder>` | Supplies section-21 answers, signs off test-to-live acceptance, approves GO/NO-GO and old-line retirement | Rollback decision owner |
| Developer on-call owner | `<developer on-call owner placeholder>` | Runs first-day watch across dashboard/jobs/alerts and provider consoles; reports non-secret observations | Rollback decision owner |
| Telephony/forwarding owner | `<telephony/forwarding owner placeholder>` | Completes Vobiz KYC/number/voice application, disables call queuing, performs carrier forwarding of the existing number and keeps old line active | Rollback decision owner |
| Sarvam console/agent publisher owner | `<Sarvam console/agent publisher owner placeholder>` | Maintains agent workspace, applies refreshed prompt/knowledge via console/MCP, commits/releases/rolls back agent versions, verifies recording disclosure baseline | Rollback decision owner |
| Rollback decision owner | `<rollback decision owner placeholder>` | Decides pause/rollback or NO-GO when any hard gate fails or first-day watch triggers escalation; owns rollback drill | Client business sign-off owner |

---

## Step 1 - Apply migration 024, run both phase9 verification SQL files, and run local hardening checks

After frozen **`023_phase8_digest_backup.sql`**, paste **`supabase/migrations/024_phase9_audit_hardening.sql`** in **Supabase Dashboard -> SQL Editor** on `wbuqyyyucicobxygadfq` (or the later production Mumbai project). Paste order is **24**, after frozen `023_phase8_digest_backup.sql`; migrations **001-023 stay unchanged/frozen**. Expected result: **`Success. No rows returned`**. It is re-runnable (CREATE OR REPLACE / DROP TRIGGER IF EXISTS + CREATE TRIGGER / idempotent REVOKE; NOTICEs only on re-run), adds **no new tables**, **no new columns**, **no new pg_cron schedules** and only the two PII-free audit triggers `phase9_wallet_entry_audit` on `public.wallet_entries` and `phase9_backup_export_audit` on `public.job_runs` (`WHEN new.job = 'weekly-export'`). Confirm expected tables/triggers and no new schedules via read-only catalog select if needed.

Then run **both** verification files top to bottom in SQL Editor. They are **NOT A MIGRATION** and must never be added to the paste order. Each runs inside one `begin;` ... `rollback;` transaction, emits **PASS notices** and leaves **zero leftover rows**; record only what was reported (never mark passed without a reported result):

- **`supabase/tests/phase9_audit_coverage_verification.sql`** - migration 024 scope: trigger security/timing, wallet kinds topup/usage/adjustment/refund audit allowlists, manual and weekly backup-export audit rows, non-export exclusion, append-only audit_log and zero leftovers.
- **`supabase/tests/phase9_dpdp_verification.sql`** - SEC-05 DPDP DB guards: callback gate default-off and hours boundaries, settings gate validation, do-not-call cancellation/claim refusal, full contact erasure contract and zero leftovers.

Local hardening checks (executor/orchestrator; no hosted credentials, no environment-file read, no network/DB):

```
node scripts/phase9-api-surface-audit.mjs --json
node scripts/phase9-dpdp-check.mjs --json
node --test tests/phase9-api-surface.test.mjs tests/phase9-audit-coverage.test.mjs tests/phase9-dpdp-contract.test.mjs
node --test tests/phase9-runbook.test.mjs
node --test tests/*.test.mjs
```

Expected local observations: API audit CLI exits 0 with `ok: true`, `counts.total: 52`, 11 groups, `package_pins_ok: true`, source env reader check and bundle sweep fields recorded (`out_checked`, `out_status`, `src_files_scanned`, `out_files_scanned`, `bundle_violations`); an absent `out/` is honestly `skipped_unverified`, never reported clean. DPDP checker exits 0 with `ok: true`, all 10 local contract checks true, `forbidden_literals_found: 0`, and fixed honesty fields `hosted_walkthrough: 'pending_checkpoint'` and `launch_disclosure_gate: 'BLOCKED_PENDING_HOSTED_BASELINE_VERIFICATION'`; it never claims hosted compliance. Record observed test counts/failures honestly.

---

## Step 2 - Deploy/verify 52 functions, build/bundle sweep and static-host redeploy

### 2A - Verify deployed function surface and secret names

Confirm **52 active Edge Functions = 31 existing + 21 Phase 8**, all deployed with Supabase JWT verification disabled (`--no-verify-jwt`) per the Phase 1-8 lists. There are **no new Phase 9 Edge Functions** and no function directory added by Phase 9 (no `phase9-*` Edge function). Confirm browser entries still perform handler-side `Authorization` header verification through Supabase Auth `getUser` plus active `profiles` role checks; cron entries still authenticate `x-cron-secret` in constant time; `live-call` uses `x-tool-secret`; `webhook-sarvam` verifies `Sarvam-Signature`/`Sarvam-Timestamp`; `health` is public GET/HEAD only. Confirm Edge secret **names only** (`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SARVAM_API_KEY`, `TOOL_SECRET`, `CRON_SECRET`, `SARVAM_WEBHOOK_SIGNING_SECRET`, `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `DEVELOPER_BACKUP_EMAIL`, `VOBIZ_AUTH_ID`, `VOBIZ_AUTH_TOKEN`) and the Vault secret name `phase8_cron_secret`. Never print or paste values.

### 2B - Local build, bundle secret sweep and static-host redeploy

Run these commands **locally only** when `node_modules` is available; no hosted credentials are used. Set only the two public build env **names** in the local shell (placeholder values; never the service-role key):

```
NEXT_PUBLIC_SUPABASE_URL=https://<test-project-ref>.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<publishable-key-from-dashboard>
```

PowerShell: set both as `$env:NEXT_PUBLIC_SUPABASE_URL = "https://<test-project-ref>.supabase.co"` and `$env:NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "<publishable-key-from-dashboard>"`. No other `NEXT_PUBLIC_*` env name exists; `src/lib/browser-config.mjs` remains the sole env reader; the publishable key only, never the service-role key. If `node_modules` from Phase 5 exists, run `npm run build`; only if absent, `npm install --no-audit --no-fund` with the four pins unchanged and zero new packages. If the npm registry/network is unavailable or build fails for an environment reason, record the build row as `BLOCKED` with a short non-secret reason, leave dependent rows `Pending` and do not fabricate results.

Expected static export output: `out/` with trailingSlash directories for existing routes `/login`, `/`, `/calls`, `/call?id=<uuid>`, `/contacts`, `/tickets`, `/followups`, `/catalog`, `/branches`, `/staff-hours`, `/publish`, `/agent`, `/settings`, `/credit`, `/reports` (`out/index.html`, `out/login/index.html`, `out/calls/index.html`, `out/call/index.html`, `out/contacts/index.html`, `out/tickets/index.html`, `out/followups/index.html`, `out/catalog/index.html`, `out/branches/index.html`, `out/staff-hours/index.html`, `out/publish/index.html`, `out/agent/index.html`, `out/settings/index.html`, `out/credit/index.html`, `out/reports/index.html`). No UI redesign is required; the current UI remains under separate user review.

**Bundle secret sweep notes:** run `node scripts/phase9-api-surface-audit.mjs --json` after the build; it scans `src/` always and `out/` when present. Expect zero forbidden literals/patterns: `service_role`, `SUPABASE_SERVICE_ROLE_KEY`, `SARVAM_API_KEY`, `SARVAM_WEBHOOK_SIGNING_SECRET`, `TOOL_SECRET`, `CRON_SECRET`, `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `DEVELOPER_BACKUP_EMAIL`, `VOBIZ_AUTH_ID`, `VOBIZ_AUTH_TOKEN`, `phase8_cron_secret`, `x-tool-secret`, `x-cron-secret`, and the `sk_` / `whsec_` patterns of 10 or more alphanumeric characters. Confirm only the two allowed public env names appear and no extra `NEXT_PUBLIC_*` name exists; the sweep reports codes only and never prints secret values. Do not commit `out/`.

**Static-host redeploy and smoke:** redeploy `out/` to **Vercel Hobby** (accepted deviation **AR-2/OPS-06**) or a host-neutral alternative; the export has no rewrites, no server functions and no Vercel-specific code. Smoke direct refresh/deep links for the existing routes above; signed-out protected routes must redirect to `/login`. If hosting credentials/deploy access is unavailable, record the row **BLOCKED** with a non-secret reason and do not claim the redeploy happened.

---

## Step 3 - SEC-04 audit-log coverage drill (test project, synthetic only, safe settings restore)

Run this drill on non-production test project `wbuqyyyucicobxygadfq` with synthetic fixture/contact and synthetic values only. After each action, read the audit evidence with the **read-only SELECTs** below (action/entity/entity_id/created_at/counts only; never dump before/after payloads, reference/note text, transcript or PII). Restore safe defaults after any controlled settings or data change and record residuals (audit rows are append-only and remain).

1. **Score override lock/unlock:** using a synthetic contact, lock then unlock the lead score through the admin/manager `lead-score-override` path. Expect audit rows with action `score_override` (one per state change; repeat same state writes no second audit row).
2. **Wallet top-up and ledger entries:** make a synthetic top-up through admin `wallet-topup` (expect action `wallet_topup` from migration 017 plus action `wallet_entry` from migration 024 for kind `topup`), then create/observe synthetic `usage`, `adjustment` and `refund` ledger rows (via controlled synthetic call/record/SQL in the test project). Expect one `wallet_entry` audit row per inserted ledger row with allowlist keys only (`kind`, `amount`, `gst_amount`, presence booleans) and **no reference/note/idempotency text or PII** in the audit payload.
3. **Settings changes:** change a safe setting via `settings-update` (`settings_update`), a mode via `agent-modes` (`agent_modes_update`), and transfer settings via `transfer-settings-update` (`transfer_settings_update`), then restore safe defaults (gates off/null as in Step 0). Expect audit rows for each changed action and no row for an unchanged no-op repeat.
4. **Deployment release/rollback audit:** only if a staging deployment exists and real provider access is available, exercise guarded release/rollback and expect `deployment_` audit rows (for example `deployment_release` / `deployment_rollback`). If no staging deployment exists, record this item honestly **BLOCKED**; never fabricate provider release/rollback rows.
5. **Export audit (manual + weekly):** run manual backup export through admin/manager `backup-export` (job `weekly-export`, trigger `manual`). Expect action `backup_export`, entity `job_run`, with honest `storage_copy`/`email_copy` statuses; `not_configured` is **not** sent and must not be claimed as sent; `provider_accepted` is not proof of inbox delivery. Weekly cron/synced runs, when present, create the same `backup_export` audit shape; other job ids must not create `backup_export` rows.
6. **DPDP erasure audit:** erase a synthetic contact through `contact-erase`; expect action `contact_erase` and the contact/calls/notes/follow-ups deletion and ticket anonymisation described in Step 4, with wallet ledger preserved and no PII in the audit payload.
7. **Catalog/branch change triggers:** change a synthetic catalog item/branch through the editors/import path and expect catalog/branch audit rows in `audit_log` and rows in `catalog_changes` (branch actions `branch_insert`/`branch_update`/`branch_delete`; catalog changes recorded in `catalog_changes`/audit). Restore/revert synthetic changes where needed.

Read-only audit queries (SELECT only; counts and safe columns only):

```sql
select action, entity, count(*) as total, max(created_at) as latest_at
from public.audit_log
group by action, entity
order by action, entity;

select action, entity, entity_id, created_at
from public.audit_log
where action in (
  'score_override', 'wallet_topup', 'wallet_entry',
  'settings_update', 'agent_modes_update', 'transfer_settings_update',
  'backup_export', 'contact_erase', 'catalog_update', 'branch_update'
)
order by created_at desc
limit 50;
```

Confirm audit rows are append-only (no update/delete path added) and report counts/actions only.

---

## Step 4 - SEC-05 DPDP walkthrough (staging then live)

1. **Generated package disclosure check (local, no hosted call):** confirm `docs`/generated package includes the disclosure literal `This is an AI assistant, and this call may be recorded.` in the generated hook-off instructions, staging config greeting default and template placeholders; `versions.json` launch version remains `v1-hook-off`. Run `node scripts/phase9-dpdp-check.mjs --json` and record the honesty fields (`hosted_walkthrough: pending_checkpoint`, `launch_disclosure_gate: BLOCKED_PENDING_HOSTED_BASELINE_VERIFICATION`). Local checks do not prove hosted playback.
2. **Hosted recording/AI notice (staging then live):** on a real staging call, the hosted baseline must actually play the AI+recording notice in the greeting. The flagged Phase 2 Nagaraj staging baseline **`app_version 3`** (Nagaraj v3) has **no AI disclosure and no recording disclosure** and unconfirmed specifics; it is a **NO-GO** until it is refreshed with the generated hook-off instructions (or explicitly approved deviation recorded), committed, released and verified on a real call. Do not mark this pass from local files or from the old Nagaraj baseline. Live walkthrough is attempted only after the production Mumbai `ap-south-1` project and an agent baseline exist and staging passes.
3. **Do-not-call honoured:** with a synthetic `do_not_call=true` contact (or reported real DNC process), confirm no automatic dial is initiated (no auto dial), open outbound follow-ups are cancelled and callback claims are refused (`last_error_code='do_not_call'`); manual follow-up creation refuses DNC. Never contact a real DNC number.
4. **Callback hours/days/wallet/no-open-call gating:** automatic callbacks stay off by default; when enabled in a controlled test, claims occur only inside configured callback hours/days, with positive wallet, gate open and no open call. Outside hours/wallet non-positive/gate closed claims are zero; settings validation rejects incomplete callback configuration. Restore gate off after the drill.
5. **Erasure on request:** `contact-erase` on a synthetic contact removes/anonymises personal data (contacts/calls/notes/follow-ups removed; tickets anonymised `Contact erased`; raw rows removed where applicable), preserves wallet ledger totals with call links detached, writes one `contact_erase` audit row with counts/reason only and no PII. **Provider-side deletion** (Sarvam recordings/workspace, Vobiz CDR/recordings, Resend/emailed backups, any exported copy) is external to the dashboard and remains external **Pending/BLOCKED** until the provider/client confirms deletion; never claim provider-side deletion without a reported confirmation. Previously emailed backups are not retractable by the service; operator must handle them per policy.
6. **Never request card/OTP/password and transcript masking:** the generated prompt/rules must never ask for card numbers, OTPs or passwords and must politely stop/not repeat; stored transcripts must mask card-like digit runs and OTP-like numbers (`privacy.ts` masking tests), and `inbound-payload.ts` must apply masking when enabled. Verify with local tests plus real call observation when a real call is possible; real-call evidence stays BLOCKED/Pending until Phase 2/live prerequisites exist.
7. **Full walkthrough result:** record staging then live observations only from real reported checks; any unmet prerequisite stays BLOCKED/Pending.

---

## Step 5 - OPS-08 scripted acceptance matrix (staging then live)

Run the scripted matrix on **staging first**, then repeat on **live** (new Vobiz number) before any forwarding. Use synthetic identities/numbers where possible and report only non-secret observations. Every provider/real-call step stays **Pending/BLOCKED** if its prerequisite (Phase 2 Vobiz/staging number, Phase 4 Sarvam console/analytics, Phase 6 deployment, production project, real phone) is missing; never invent a result.

1. **Address/branch details:** caller asks branch address; agent reads only confirmed published block details digit-by-digit (offered repeat) and never unconfirmed or opening-hours details not in the block.
2. **Switch prices:** caller asks switch prices; agent follows brand -> series -> price from confirmed-unit published prices, says "around" where approximate, states the unit and never quotes totals.
3. **Wires:** caller asks wire prices; agent gives no price and applies the Gold/Silver rule.
4. **Unknown items:** unlisted or unit-less item gets "the team will confirm" plus a `product_followup` intent, never a guessed price.
5. **House construction:** caller with house construction (including outside Vizag/unsure) is collected place-first, never refused, and estimate intent is extracted.
6. **Purchase/visit:** buyer is invited to the right branch with branch and visit time recorded as a planned visit, not a ticket.
7. **Callbacks:** callback request creates one manual follow-up by default; automatic callback only when callback gates are open/configured and verified; DNC/callback hours respected.
8. **Complaint/transfer:** complaint creates/updates a complaint ticket with priority per the decision table; transfer only when enabled with complete destination/hours, otherwise agent takes a message/ticket and promises no time.
9. **Price change/publish/release and rollback:** change a synthetic catalog price, publish knowledge, run guarded release to a new committed agent version, verify the new answer, then roll back to the prior committed version; every step logged/audited. Real provider steps stay BLOCKED if no staging deployment/console access.
10. **Failure drills:** wrong tool secret (401/calm failure wording), slow provider/timeout, provider down/unavailable, and hook timings (start/end hook off/lite/full where applicable) — conversation continues with the calm fallback wording ("I have noted your request, the team will contact you.") and no lost ticket attempt.
11. **Duplicate/out-of-order/bad-signature fixture webhooks:** use the fixture syntax in `scripts/webhook-fixture.ts` / `supabase/staging/fixtures/webhook-fixtures/inbound-webhook-fixtures.json` with placeholder/non-secret values only. Duplicate delivery returns 200 without double-applying; out-of-order delivery does not move fields backwards; bad or expired signature/timestamp returns 401 with no data change.
12. **Capacity:** Sarvam is **PAYG 4 concurrent accepted** (OPS-07). With staging/live numbers available, observe 4 concurrent calls plus a 5th caller and record the provider's actual rejection/queuing behaviour honestly (do not assume success); if no real numbers, BLOCKED/Pending. Report the limitation in W9.
13. **Reconcile/lost-call:** run/observe `reconcile` backfilling missing Sarvam interactions/failed deliveries and `lost-call-check` correlating Vobiz CDR into missed-call follow-ups with duplicate/DNC protection; requires Sarvam analytics and Vobiz CDR prerequisites, otherwise honestly BLOCKED/Pending (weekly CSV upload remains fallback only).
14. **Billing reconciliation:** load/observe a synthetic 50-call batch (50 calls); verify usage-vs-minutes, rounding (per-minute upward pulse/increment), wallet entries/balance and low/one-day-left/zero/negative-grace wallet alerts against expected numbers; inbound is never hard-stopped and unconnected outbound is never charged.
15. **RLS/roles/Realtime/audit read matrix:** exercise admin/manager/agent/viewer synthetic roles plus inactive user: role-specific read/write permissions, viewer phone masking from the database layer, forbidden cross-role reads denied, Realtime subscriptions receive only allowed rows, audit read permissions and no raw payload/transcript exposure to unauthorized roles.
16. **Live repeat before forwarding:** repeat the scripted matrix on the production live deployment and **new Vobiz number** only after the production Mumbai `ap-south-1` project, migrations/functions/secrets and a verified recording-disclosure agent baseline exist; record versions and outcomes, never real caller PII. This live repeat must complete before forwarding the existing number.

Record synthetic cleanup/residuals after fixtures (e.g., synthetic test rows, audit rows, job rows) honestly; never copy production data into docs/chat.

---

## Step 6 - API-01 auth, idempotency and bundle verification procedure

Reference **`docs/phase9-api-surface.md`** and run `node scripts/phase9-api-surface-audit.mjs --json` plus `node --test tests/phase9-api-surface.test.mjs`. Record the observed JSON fields (counts, auth counts, group counts, `package_pins_ok`, `out_checked`, `out_status`, `src_files_scanned`, `out_files_scanned`, `bundle_violations`, `violations`) without printing file contents or secret values.

Hosted probes (operator only, when functions/secrets are deployed; report only HTTP status codes/counts, never headers/tokens/secret values):

- **Surface:** confirm 52 functions across 11 groups (Admin 10, Contacts 5, Tickets 1, Follow-ups 3, Calls 3, Live 2, Deployment 4, Wallet 2, Reports 7, Webhook 1, Cron 14) and 36 dashboard / 13 cron / 1 tool / 1 webhook / 1 public auth counts.
- **Dashboard auth:** unauthenticated request to a browser function returns **401**; wrong/inactive role returns **403**; allowed active role returns **200** per group (representative probes across Admin, Contacts, Tickets, Follow-ups, Calls, Live, Deployment, Wallet, Reports).
- **Cron auth:** cron entry without/with wrong `x-cron-secret` returns **401**; valid secret returns **200** (record status only; never record the header value). Non-POST/OPTIONS to cron entries returns **405 Allow POST** JSON with no CORS.
- **Tool secret:** `live-call` tool routes with wrong `x-tool-secret` return **401**; valid secret returns **200** and calm failure behaviour when provider/tool is unavailable; `/warm` remains auth-free GET/HEAD.
- **Webhook signature:** `webhook-sarvam` with bad/expired `Sarvam-Signature`/`Sarvam-Timestamp` returns **401**; valid signed fixture returns **200** (duplicate returns 200 without double apply).
- **Public health:** `health` GET/HEAD returns **200** unauthenticated with no-store behavior; no secret required.
- **OPTIONS preflight:** browser entries return **204** CORS preflight headers (`access-control-allow-origin: *`, allowed methods/headers) separately from auth failures/cron guards; record preflight result separately and never treat a 401 as proof preflight passed.
- **Representative idempotency double-invocation probes:** duplicate webhook delivery; duplicate live tool create-ticket request; wallet top-up same idempotency key; create follow-up supersede/one open callback; reconcile repeated on already-applied interaction. Confirm duplicate/state-guarded responses (200/duplicate or changed=false) with no double write/audit/call; record counts/status only.
- **Bundle secret sweep:** source scan always and `out/` sweep when built (see Step 2B); zero forbidden literals/patterns and only the two public env names; the audit CLI reports codes/paths only, never values.

---

## Step 7 - OPS-04 go-live: forwarding, watch, fallback, rollback and go/no-go checklist

### Launch go/no-go hard gates (ALL must pass; any open gate = NO-GO, do not forward)

- [ ] **Production Supabase project** created in Mumbai **`ap-south-1`**; migrations **001-024** applied and verified there (both phase9 verification SQL files plus prior phase verifications), 52 functions deployed `--no-verify-jwt`, Edge secret names configured, Vault `phase8_cron_secret` set, non-secret runtime config configured.
- [ ] **Vobiz telephony:** KYC completed, new Vobiz number provisioned, voice application Answer/Hangup URLs configured, call queuing OFF, number attached on both sides; Sarvam connection wired. (If not, NO-GO.)
- [ ] **Sarvam plan and agent baseline:** plan accepted with OPS-07 PAYG 4-concurrent deviation recorded (or client selects a plan meeting required concurrency); agent baseline refreshed to the generated hook-off instructions with AI/recording disclosure, committed, released and verified by a real call. The flagged Nagaraj `app_version 3` baseline is cleared only by that reported refresh/release/verification; otherwise NO-GO.
- [ ] **Staging acceptance complete:** scripted staging acceptance matrix, API/auth/idempotency/bundle checks, SEC-04 audit drill and SEC-05 DPDP walkthrough pass from reported observations; local build/bundle sweep/static-host redeploy completed or honest BLOCKED noted; production pre-go-live smoke completed.
- [ ] **Client answers:** client section-21 answers supplied OR related feature verifiably off/null; accepted deviations AR-2/OPS-06 and OPS-07 recorded; no invented client data.
- [ ] **Ownership:** developer on-call owner assigned for first-day watch; rollback decision owner assigned; first-week old-line fallback plan confirmed.

### Quiet-hour forwarding steps (only after ALL hard gates pass)

1. Schedule the forwarding change in a quiet hour with client business sign-off; keep the old line active and answering throughout.
2. At the client's current carrier, forward the **client's existing number** to the new Vobiz number (standard carrier call forwarding; MNP porting is support-led and is **not** a launch dependency).
3. Make a test call through the **existing number** and confirm it reaches the agent, plays the AI + recording disclosure, answers from the configured knowledge/version, and records the observed agent/catalog versions and call outcome (non-secret observations only).
4. Confirm old line remains active as the **first-week fallback**; record the forwarding confirmation and owner.

### First-day watch checklist and escalation

- Watch the dashboard across **Today, Calls, Tickets, Follow-ups, Credit, Reports** plus job health/alerts (`health` endpoint, heartbeat, reconcile, lost-call-check, wallet-guard, ticket-sla, capacity-watch, daily-maintenance, audio-archive, daily-digest, weekly-export, backup-export) and provider consoles (Supabase logs/quotas, Sarvam analytics/usage, Vobiz CDR/console, Resend delivery status if configured). Record counts/statuses only; never copy production data into docs, chat or commits; never copy PII/transcripts/secrets.
- **Escalation criteria:** wrong prices/addresses, missing AI/recording notice, DNC violation, out-of-hours automatic callback, failed webhooks/jobs, negative wallet beyond grace, capacity rejections, provider outage, or suspected secret/PII exposure. Developer on-call owner reports immediately to the rollback decision owner; a clearly broken caller experience triggers rollback without waiting.
- Record watch owner, log/observation times and escalation decisions in the results table; report only non-secret observations.

### Rollback path and first-week review

1. **Unforward/restore old line:** at the client carrier, remove forwarding/restore the existing number so the old line answers calls again.
2. **Pause Vobiz/Sarvam deployment** via the Phase 6 guarded action (`deployment-pause`) or provider console; the rollback decision owner decides pause/rollback and calls already in progress finish normally per provider behavior.
3. **Roll back agent version** to the prior committed version via guarded release/rollback (`deployment-release` rollback) or keep the old line answering; confirm a test call continues on the old line. Record only reported provider observations.
4. **First-week review:** monitor daily across dashboard/provider consoles; keep old line as fallback for the first week. Retire the old line only after client business sign-off and a stable week; extend fallback if any issue remains. Record the decision and owner.

---

## Step 8 - Read-only verification queries (test/staging and later production)

Run these **SELECT-only** queries in SQL Editor. They never modify rows and never select or print secret values, raw payloads, transcripts, Vault secrets, service keys or phone numbers. Never copy production data into docs, chat or commits.

Audit log counts and safe metadata only (no before/after payload dumps, no PII):

```sql
select action, entity, count(*) as total, max(created_at) as latest_at
from public.audit_log
group by action, entity
order by action, entity;

select action, entity, entity_id, created_at
from public.audit_log
order by created_at desc
limit 50;
```

Wallet balance/entry counts only (no reference/note/idempotency text):

```sql
select kind, count(*) as entries, sum(amount) as total_amount,
       sum(gst_amount) as total_gst
from public.wallet_entries
group by kind
order by kind;

select coalesce(sum(amount), 0) as balance
from public.wallet_entries;
```

Follow-up status counts:

```sql
select kind, status, count(*) as total
from public.followups
group by kind, status
order by kind, status;
```

Call versions and counts (no phone/summary/transcript columns):

```sql
select coalesce(agent_version::text, 'null') as agent_version,
       coalesce(catalog_version::text, 'null') as catalog_version,
       direction, coalesce(outcome, 'null') as outcome,
       count(*) as total
from public.calls
group by agent_version, catalog_version, direction, outcome
order by total desc;
```

Job runs, notifications and report aggregate counts (safe columns/status only):

```sql
select job, ok, count(*) as total
from public.job_runs
group by job, ok
order by job, ok;

select kind, delivery_status, count(*) as total
from public.notifications
group by kind, delivery_status
order by kind, delivery_status;

select coalesce(intent, 'null') as intent, coalesce(outcome, 'null') as outcome,
       count(*) as total
from public.calls
group by intent, outcome
order by total desc;
```

Settings gates/limits safe values (presence booleans, never print alert email/WhatsApp values):

```sql
select digest_enabled, digest_time,
       (alert_email is not null) as alert_email_configured,
       (alert_whatsapp is not null) as alert_whatsapp_configured,
       low_balance_amount, negative_grace, audio_mode,
       purchased_concurrency_limit, transcript_retention_days,
       (sla_hours is not null) as sla_hours_configured,
       transfer_enabled, callback_auto_enabled
from public.settings
where id = 1;
```

Vault secret **name** only - never select Vault decrypted secret values (no `vault.decrypted_secrets` selection; never print a value):

```sql
select name
from vault.secrets
where name = 'phase8_cron_secret';
```

---

## Step 9 - Recorded results rules and W9 results matrix

**Recording rules (honesty):** The table below is the single recorded results table (columns `| ID | Item | Reported result | Status |`). It has **44 rows**. Every row is authored `Pending` with an empty Reported result cell. Fill the Reported result cell **only** from reported non-secret observations: local rows only from observed local command results, hosted/browser/phone/provider rows only from user/orchestrator-reported observations. Allowed Status values are only `Pending`, `pass`, `fail` or `BLOCKED`. Any `pass` or `fail` row requires a non-empty short reported observation; `Pending` rows keep the Reported result cell empty; `BLOCKED` may carry a short reason. Unreported items stay `Pending`; reported failures stay `fail` with the observation and remain open issues without weakening tests or fabricating verification. Never write `pass` without a reported observation. Provider/real-phone/hosted/email/cron/audit rows stay `Pending`/`BLOCKED` while prerequisites are missing; never fabricate a provider, email, cron, real-call, browser, audit or DPDP result. Provider prerequisites are never invented; unreported provider/phone/hosted/real-call rows stay `Pending`/`BLOCKED`. Never record secret values, passwords, tokens, real caller or staff phone numbers, names, transcripts, emails, OTP/card data or other real PII, or raw exported contents in this table, chat or commits.

**Test contract:** `tests/phase9-runbook.test.mjs` is zero-dependency and state-agnostic by default, stays green for the authored all-Pending state and later mixed post-checkpoint states, parses the 4-cell rows (statuses Pending/pass/fail/BLOCKED, Pending empty result, pass/fail non-empty result, BLOCKED optional short reason), and additionally enforces every row Pending/empty when `EXPECT_PENDING_ROWS=1` is set in the environment during authoring verification.

**Coverage mapping:** All five Phase 9 requirement IDs are covered here: **OPS-04** (go-live forwarding/watch/fallback/rollback), **OPS-08** (staging and live scripted acceptance), **SEC-04** (audit log coverage), **SEC-05** (DPDP obligations) and **API-01** (Edge surface/auth/idempotency/bundle). All five Phase 9 success criteria are covered: (1) full scripted matrix on staging then live; (2) existing number forwarded, first day watched, old line fallback for first week and pause/rollback path known to on-call owner; (3) every API group exists with documented auth, idempotency and bundle sweep clean; (4) audit log shows score overrides/wallet entries/settings changes/releases/exports/erasures and DPDP walkthrough passes; (5) missing prerequisites honestly Pending/BLOCKED and accepted deviations/flagged baseline recorded, never fabricated.

| ID | Item | Reported result | Status |
|---|---|---|---|
| W9-01 | Prerequisites check: migrations 001-023 applied/frozen, migration 024 new after 023, Phase 7 complete, Phase 8 08-10 results considered, test project `wbuqyyyucicobxygadfq` only vs production Mumbai `ap-south-1` later, accepted deviations AR-2/OPS-06 and OPS-07 PAYG 4 recorded, flagged Nagaraj baseline `app_version 3` recorded (no AI/recording disclosure + unconfirmed specifics), Phase 2/4/6 blockers tracked, secret names only | | Pending |
| W9-02 | Hosted test project: apply `024_phase9_audit_hardening.sql` after frozen 023 (`Success. No rows returned`, re-runnable, no new tables/cron) and run both `phase9_audit_coverage_verification.sql` and `phase9_dpdp_verification.sql` rolled back (NOT A MIGRATION, PASS notices, zero leftover rows) | | Pending |
| W9-03 | Local verification: Phase 9 scripts/tests pass, full suite passes, exact four package pins and zero devDependencies, zero new packages (record observed counts or failure) | | Pending |
| W9-04 | Local build/bundle sweep/static host: `npm run build` to `out/` with existing routes, `out/` bundle sweep zero forbidden literals/patterns and only two public env names, redeploy `out/` to Vercel Hobby (AR-2/OPS-06) or host-neutral alternative and smoke deep links; or honest BLOCKED with non-secret reason if node_modules/hosting unavailable | | Pending |
| W9-05 | API surface audit: 52 functions across 11 groups (36 dashboard / 13 cron / 1 tool / 1 webhook / 1 public), docs/phase9-api-surface.md parity, pinned supabase-js import, source env reader check; record script output fields only | | Pending |
| W9-06 | Hosted auth/OPTIONS probes across function groups: unauthenticated 401, wrong role 403, allowed role 200, inactive denied; cron `x-cron-secret` 401/200 + 405 JSON; tool secret 401/calm 200; webhook bad valid signatures 401/200; public health GET/HEAD 200; browser OPTIONS preflight 204 CORS observed separately from auth failures | | Pending |
| W9-07 | Idempotency probes static and runtime: representative double-invocation checks for duplicate webhook, live tool create-ticket, wallet-topup key, follow-up supersede/claim, reconcile repeat and state-guarded updates (no double write/audit/call) | | Pending |
| W9-08 | Secret/PII hygiene: Edge secret names only (never values), Vault `phase8_cron_secret` name only, synthetic data only, no real PII or environment-file contents, bundle sweep clean; record no secret values in observations | | Pending |
| W9-09 | SEC-04 audit drill score override lock/unlock on test project: observed `score_override` audit row actions/counts only (no payload dumps) | | Pending |
| W9-10 | SEC-04 audit drill wallet entries: synthetic topup/usage/adjustment/refund produce `wallet_topup`/`wallet_entry` audit rows with allowlist only (no reference/note/idempotency/PII text) | | Pending |
| W9-11 | SEC-04 audit drill settings changes: `settings_update`, `agent_modes_update`, `transfer_settings_update` audit rows observed then safe defaults restored (gates off/null) | | Pending |
| W9-12 | SEC-04 audit drill deployment release/rollback: `deployment_` audit rows observed only if staging deployment/provider access exists; otherwise honestly BLOCKED with no fabricated provider result | | Pending |
| W9-13 | SEC-04 audit drill exports: manual `backup-export` (and weekly-export if present) creates `backup_export` audit row with honest `storage_copy`/`email_copy` statuses (`not_configured` not claimed sent) | | Pending |
| W9-14 | SEC-04 audit drill erasure: synthetic `contact-erase` creates `contact_erase` audit row and deletes/anonymises personal data while preserving wallet ledger | | Pending |
| W9-15 | SEC-04 audit drill price/branch changes: catalog/branch edits create `audit_log` rows and `catalog_changes` entries (branch insert/update/delete actions observed) | | Pending |
| W9-16 | SEC-04 overall audit coverage: read-only audit SELECTs action/entity/entity_id/created_at counts only; audit_log append-only, no update/delete path and no PII in payloads | | Pending |
| W9-17 | SEC-05 DPDP recording/AI disclosure hosted staging/live: actual greeting plays AI + recording notice; flagged Nagaraj baseline `app_version 3` is NO-GO until refreshed/committed/released and verified on a real call | | Pending |
| W9-18 | SEC-05 DPDP do-not-call honoured: synthetic DNC contact shows no auto dial, open outbound follow-ups cancelled, callback claim refused and no contact; manual follow-up refuses DNC | | Pending |
| W9-19 | SEC-05 DPDP callback hours/gates: controlled callback test respects configured hours/days, positive wallet, open gate and no open call; real dial stays BLOCKED/Pending without Phase 2/Vobiz | | Pending |
| W9-20 | SEC-05 DPDP erasure on request: `contact-erase` removes/anonymises/audits/preserves ledger; provider-side deletion (Sarvam/Vobiz/Resend/emailed backups) remains external Pending/BLOCKED unless reported confirmed | | Pending |
| W9-21 | SEC-05 DPDP never card/OTP/password and transcript masking: prompt rules verified locally and on real call when possible; stored transcripts mask card-like/OTP digits; real-call evidence BLOCKED/Pending without Phase 2/live | | Pending |
| W9-22 | SEC-05 full DPDP walkthrough staging then live (recording notice, DNC, callback hours, erasure + external provider honesty, never card/OTP/password, masking) with live only after production Mumbai project/baseline exists | | Pending |
| W9-23 | OPS-08 staging scripted acceptance: address/branch details read only from confirmed published block, digit-by-digit with repeat offered, no unconfirmed details | | Pending |
| W9-24 | OPS-08 staging scripted acceptance: switch prices follow brand -> series -> price from confirmed-unit published prices, approximate wording and unit stated, never totals | | Pending |
| W9-25 | OPS-08 staging scripted acceptance: wires get no price with the Gold/Silver rule applied | | Pending |
| W9-26 | OPS-08 staging scripted acceptance: Unknown items - unlisted/unit-less items get "the team will confirm" + `product_followup` intent, never a guessed price | | Pending |
| W9-27 | OPS-08 staging scripted acceptance: House construction collected place-first, never refused, estimate intent extracted (including outside Vizag/unsure) | | Pending |
| W9-28 | OPS-08 staging scripted acceptance: Purchase/visit buyer invited to right branch with branch/visit time recorded as planned visit, not a ticket | | Pending |
| W9-29 | OPS-08 staging scripted acceptance: Callbacks create one manual follow-up by default; automatic callback only when gates/hours/wallet configured and verified | | Pending |
| W9-30 | OPS-08 staging scripted acceptance: Complaint/transfer - complaint ticket priority correct and transfer only when enabled/complete destination/hours, otherwise message/ticket with no promised time | | Pending |
| W9-31 | OPS-08 staging scripted acceptance: Price change/publish/release and rollback to prior committed agent version; every step logged/audited, real provider rows BLOCKED if no deployment | | Pending |
| W9-32 | OPS-08 staging scripted acceptance failure drills: wrong tool secret, slow provider/timeout, provider down/unavailable and hook timings with calm fallback wording and conversation continuing | | Pending |
| W9-33 | OPS-08 staging scripted acceptance fixture webhooks: duplicate, out-of-order and bad/expired-signature webhook fixtures behave correctly (duplicate 200 no double apply, monotonic no regression, bad signature 401) using placeholder values only | | Pending |
| W9-34 | OPS-08 staging scripted acceptance capacity: PAYG 4 concurrent accepted + 5th caller observed/honestly recorded; requires real numbers else BLOCKED/Pending | | Pending |
| W9-35 | OPS-08 staging scripted acceptance reconcile/lost-call: reconcile backfills missing Sarvam interactions/failed deliveries; lost-call-check correlates Vobiz CDR into missed-call follow-ups with DNC/duplicate protection; prerequisites missing => BLOCKED/Pending | | Pending |
| W9-36 | OPS-08 staging scripted acceptance billing reconciliation: synthetic 50-call batch checks usage-vs-minutes, per-minute rounding, wallet entries/balance and low/one-day/zero/negative-grace wallet alerts; inbound never hard-stopped | | Pending |
| W9-37 | OPS-08 staging scripted acceptance RLS/roles/Realtime/audit read matrix: admin/manager/agent/viewer + inactive user permissions, viewer masking, forbidden reads denied, Realtime allowed rows only, audit read and no raw/transcript exposure | | Pending |
| W9-38 | OPS-08 live repeat of the scripted acceptance scenarios on the new Vobiz number before forwarding, only after production Mumbai `ap-south-1` project/migrations/functions/secrets and verified recording-disclosure agent baseline exist; otherwise Pending/BLOCKED | | Pending |
| W9-39 | OPS-04 live path/timing/versions: live answer timing, AI/recording notice, agent/catalog versions and quiet-hour release/rollback owner/path documented and reported from real observations | | Pending |
| W9-40 | OPS-04 existing number forwarded to new Vobiz number at carrier during quiet hour + test call via existing number reaches the agent with recorded versions + old line kept active as first-week fallback; MNP porting not a launch dependency | | Pending |
| W9-41 | OPS-04 first-day watch: on-call owner assigned and watch log across Today/Calls/Tickets/Follow-ups/Credit/Reports/job health/alerts and provider consoles with escalation criteria recorded | | Pending |
| W9-42 | OPS-04 first-week old-line fallback and pause/rollback: old line fallback kept for first week, pause via Phase 6 guarded action / rollback prior version path owned and drill outcome reported honestly | | Pending |
| W9-43 | OPS-04 launch go/no-go checklist + client sign-off: all hard gates (production Mumbai `ap-south-1`, Vobiz KYC/number/queuing off, Sarvam plan accepted, recording baseline verified/Nagaraj cleared, staging W9 acceptance/API/audit/DPDP pass, client section-21 answers or features verifiably off/null, accepted deviations recorded, on-call/rollback owners assigned) met or NO-GO recorded; never forward while any gate is open | | Pending |
| W9-44 | Results integrity/privacy/cleanup/residuals: only reported non-secret observations in W9 rows, unreported stay Pending empty, failures stay fail with observation, provider-missing stay BLOCKED/Pending, synthetic cleanup/residuals recorded, accepted deviations and open blockers recorded, no secret/PII/fabricated result in docs/chat/commits | | Pending |

**Open items carried outside Phase 9:** Phase 2 Vobiz/telephony and real-call verification, Phase 4 Sarvam console credential/version/real-call items and Phase 6 manual/hosted/provider blockers remain tracked. The flagged Nagaraj `app_version 3` prompt baseline remains flagged until refreshed or explicitly accepted and verified by real call. The client-owned production Mumbai `ap-south-1` project and re-run of this runbook remain mandatory before launch. AR-2/OPS-06 Vercel Hobby and OPS-07 PAYG 4-concurrent remain recorded deviations, not silent compliance. Real provider/phone/hosted results remain Pending/BLOCKED until reported by the operator.

---

*Phase: 09-hardening-launch-acceptance-go-live*

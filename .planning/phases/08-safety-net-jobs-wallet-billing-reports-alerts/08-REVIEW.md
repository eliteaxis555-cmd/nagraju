---
phase: 08-safety-net-jobs-wallet-billing-reports-alerts
reviewed: 2026-12-22T00:00:00Z
depth: standard
files_reviewed: 91
files_reviewed_list:
  - docs/runbook-phase8.md
  - src/app/credit/page.jsx
  - src/app/reports/page.jsx
  - src/lib/credit.mjs
  - src/lib/format.mjs
  - src/lib/reports.mjs
  - src/lib/safety-net.mjs
  - src/styles/phase8.css
  - supabase/functions/_shared/audio-archive-handler.ts
  - supabase/functions/_shared/audio-archive-rules.ts
  - supabase/functions/_shared/audio-archive-store-supabase.ts
  - supabase/functions/_shared/backup-export-core.ts
  - supabase/functions/_shared/backup-export-handler.ts
  - supabase/functions/_shared/backup-store-supabase.ts
  - supabase/functions/_shared/digest-handler.ts
  - supabase/functions/_shared/digest-store-supabase.ts
  - supabase/functions/_shared/guard-jobs-handlers.ts
  - supabase/functions/_shared/guard-store-supabase.ts
  - supabase/functions/_shared/heartbeat-handler.ts
  - supabase/functions/_shared/heartbeat-store-supabase.ts
  - supabase/functions/_shared/job-cron-auth.ts
  - supabase/functions/_shared/lost-call-handler.ts
  - supabase/functions/_shared/lost-call-rules.ts
  - supabase/functions/_shared/lost-call-store-supabase.ts
  - supabase/functions/_shared/notification-outbox.ts
  - supabase/functions/_shared/reconcile-handler.ts
  - supabase/functions/_shared/reconcile-rules.ts
  - supabase/functions/_shared/reconcile-sarvam.ts
  - supabase/functions/_shared/reconcile-store-supabase.ts
  - supabase/functions/_shared/report-handlers.ts
  - supabase/functions/_shared/report-rules.ts
  - supabase/functions/_shared/report-store-supabase.ts
  - supabase/functions/_shared/resend-email.ts
  - supabase/functions/_shared/retention-handlers.ts
  - supabase/functions/_shared/retention-store-supabase.ts
  - supabase/functions/_shared/sarvam-recording-bytes.ts
  - supabase/functions/_shared/vobiz-cdr.ts
  - supabase/functions/_shared/wallet.ts
  - supabase/functions/_shared/wallet-handlers.ts
  - supabase/functions/_shared/wallet-rules.ts
  - supabase/functions/_shared/wallet-store-supabase.ts
  - supabase/functions/audio-archive/index.ts
  - supabase/functions/backup-export/index.ts
  - supabase/functions/capacity-watch/index.ts
  - supabase/functions/daily-digest/index.ts
  - supabase/functions/daily-maintenance/index.ts
  - supabase/functions/health/index.ts
  - supabase/functions/heartbeat/index.ts
  - supabase/functions/lost-call-check/index.ts
  - supabase/functions/lost-call-import/index.ts
  - supabase/functions/reconcile/index.ts
  - supabase/functions/report-capacity/index.ts
  - supabase/functions/report-intents/index.ts
  - supabase/functions/report-outcomes/index.ts
  - supabase/functions/report-products/index.ts
  - supabase/functions/report-unanswered/index.ts
  - supabase/functions/report-volume/index.ts
  - supabase/functions/ticket-sla/index.ts
  - supabase/functions/wallet-guard/index.ts
  - supabase/functions/wallet-summary/index.ts
  - supabase/functions/wallet-topup/index.ts
  - supabase/functions/weekly-export/index.ts
  - supabase/migrations/017_phase8_wallet_billing.sql
  - supabase/migrations/018_phase8_jobs_alerts.sql
  - supabase/migrations/019_phase8_reports.sql
  - supabase/migrations/020_phase8_pipeline_jobs.sql
  - supabase/migrations/021_phase8_guard_jobs.sql
  - supabase/migrations/022_phase8_retention_archive.sql
  - supabase/migrations/023_phase8_digest_backup.sql
  - supabase/tests/phase8_backup_verification.sql
  - supabase/tests/phase8_browser_cleanup.sql
  - supabase/tests/phase8_browser_fixture.sql
  - supabase/tests/phase8_guards_verification.sql
  - supabase/tests/phase8_jobs_verification.sql
  - supabase/tests/phase8_pipeline_verification.sql
  - supabase/tests/phase8_reports_verification.sql
  - supabase/tests/phase8_retention_verification.sql
  - supabase/tests/phase8_wallet_verification.sql
  - tests/phase8-credit-ui.test.mjs
  - tests/phase8-digest-backup.test.mjs
  - tests/phase8-guard-jobs.test.mjs
  - tests/phase8-jobs-framework.test.mjs
  - tests/phase8-pipeline-jobs.test.mjs
  - tests/phase8-reports-edge.test.mjs
  - tests/phase8-reports-ui.test.mjs
  - tests/phase8-retention-archive.test.mjs
  - tests/phase8-runbook.test.mjs
  - tests/phase8-ui-helpers.test.mjs
  - tests/phase8-wallet-edge.test.mjs
  - tests/phase8-wallet-helpers.test.mjs
  - tests/phase8-wallet-migration.test.mjs
findings:
  critical: 3
  high: 4
  medium: 5
  low: 6
  info: 2
  warning: 9
  total: 20
  necessity: 0
status: issues_found
---

# Phase 8: Code Review Report

**Reviewed:** 2026-12-22T00:00:00Z
**Depth:** standard
**Files Reviewed:** 91
**Status:** issues_found

## Summary

Reviewed migrations 017-023, the seven rollback verification SQL files, all 21 Phase 8 Edge entries and shared modules, the Reports/Credit pages and pure helpers, the fixture/cleanup SQL, the runbook and the 240 new zero-dependency tests. The security model is generally careful (service-role-only SECURITY DEFINER RPCs with pinned `search_path`, handler-side Bearer/profile/role checks, constant-time cron secret compare, private Storage buckets, allowlisted job details, PII-free alert bodies, role-gated report shaping and safe fixed error codes). All 240 `tests/phase8-*.test.mjs` tests pass locally.

However, three blocking defects were found: migration 018 declares a duplicate PL/pgSQL variable that fails `CREATE FUNCTION` so the migration cannot apply as written; the runbook's `app.phase8_functions_base_url` includes `/functions/v1` while the dispatcher appends `/functions/v1/<job>`, producing a double-prefixed 404 URL for every cron job; and DPDP erasure does not delete Phase 8 archived audio objects or backup copies containing erased personal data. Four high-impact gaps follow: the agent ledger restriction is UI-only while RLS still exposes `wallet_entries` to every active user, capacity watch/report cannot see in-progress calls, evicted audio is immediately re-archived in `all` mode, and a transient alert-settings read failure permanently suppresses pending notifications. Medium findings cover blocked contacts in lost-call ingest, reconcile losing transfer/language context, digest status honesty, cron timeout mismatch, and bootstrap false missed-job alerts. The SQL verification files and all W8 checkpoint rows remain unexecuted, so the critical SQL/config defects were not caught by the static tests.

## Critical Issues

### CR-01: Duplicate PL/pgSQL declaration in migration 018 breaks `CREATE FUNCTION` and aborts the migration

**Severity:** Critical
**File:** `supabase/migrations/018_phase8_jobs_alerts.sql:456-465` (specifically line 460 and line 464)
**Issue:** `public.phase8_sync_job_dispatches()` declares `v_content text;` twice in the same `DECLARE` block (`:460` and `:464`). PL/pgSQL rejects duplicate local declarations in the same block at compile time (`duplicate declaration`), so applying migration 018 fails while creating this function. Because the failure aborts the migration, the later `phase8_dispatch_job`/claim/outbox functions, alert triggers, backfill and all 13 cron schedules in 018 never install; migrations 019-023 depend on `018`'s helpers and schedules. The Phase 8 verification SQL was never executed against Postgres, so this was not detected.
**Fix:** Remove the duplicate declaration at line 464 and apply 017-023 to a disposable Postgres/Supabase database before proceeding. Add a static check that no PL/pgSQL function block declares the same variable name twice.

### CR-02: Runbook `app.phase8_functions_base_url` produces a double `/functions/v1` URL so every cron dispatch 404s

**Severity:** Critical
**File:** `docs/runbook-phase8.md:25`, `docs/runbook-phase8.md:114-121`; `supabase/migrations/018_phase8_jobs_alerts.sql:592-595`, `614`
**Issue:** `phase8_dispatch_job` validates `p_path` as `/functions/v1/<job>` (`:592-595`) and builds the URL as `rtrim(v_base, '/') || v_path` (`:614`). The runbook instructs the operator to set `app.phase8_functions_base_url = 'https://<test-project-ref>.supabase.co/functions/v1'` (`:114`) and documents the function URL pattern as `https://<project-ref>.supabase.co/functions/v1/<function-name>` (`:121`). Following the runbook therefore calls `https://<ref>.supabase.co/functions/v1/functions/v1/<job>`, which is not a valid function route. All 12 static jobs plus daily-digest will receive 404s, `phase8_sync_job_dispatches` will record failed runs, and `phase8_claim_job_alerts` will emit `job_failed` alerts continuously.
**Fix:** Either set the runbook value to the origin only (`https://<test-project-ref>.supabase.co`) or normalize the base inside `phase8_dispatch_job` (reject/strip a trailing `/functions/v1` consistently). Add a verification assertion for the constructed URL (or a sample dispatched request captured without executing it) so the runbook and SQL cannot drift again.

### CR-03: DPDP contact erasure leaves archived call audio and backup exports containing erased personal data

**Severity:** Critical
**File:** `supabase/migrations/013_dashboard_operations.sql:621-623`, `724-725`, `760-774`; `supabase/migrations/022_phase8_retention_archive.sql:139-151`, `594-657`; `supabase/functions/_shared/backup-export-core.ts:248-307`, `320-364`
**Issue:** `erase_contact` deletes the contact, calls, notes and follow-ups, but returns `'audio': 'remote_not_stored'` (`013:773`) on the assumption that audio is streamed only. Phase 8 now stores archived WAVs in the private `phase8-call-audio` bucket (`022:139-151`, `594-657`) and copies full contacts/calls/tickets/wallet rows (PII, without transcripts) into `phase8-weekly-backups` and emails them (`backup-export-core.ts:248-364`; `023:186-388`). Erase does not return call IDs/audio paths, does not delete Storage objects, and no Phase 8 path removes or redacts the latest four backup copies containing the erased contact. This contradicts the project's India DPDP requirement to delete personal data on request and the `remote_not_stored` claim is now false whenever audio has been archived.
**Fix:** Extend the erasure flow (a new migration/RPC or the contact-erase Edge entry) to delete archived objects for the erased calls from `phase8-call-audio` (return archived call IDs/audio paths from the erase path or query before deleting calls), and define/enforce a retention or redaction rule for backups containing erased contacts (e.g., mark/delete affected backup objects and device copies per policy). Update the audio return value and runbook, and add a verification case that erasure leaves no readable WAV or backup copy for the erased contact.

## High Issues

### HI-01: Agent ledger restriction on `/credit` is UI-only; RLS still exposes all `wallet_entries` columns to every active user

**Severity:** High
**File:** `supabase/migrations/006_rls_and_grants.sql:515-518`, `615-617`; `src/lib/credit.mjs:134-137`; `src/app/credit/page.jsx:147-149`, `231-242`
**Issue:** The `/credit` UI intentionally hides the ledger (charges, top-ups, references, notes, GST) from `agent` and only calls `wallet-summary` for that role. However non-agent roles read `wallet_entries` directly through the Supabase browser client, and the existing RLS policy `wallet_entries_select_active` allows `SELECT` for every active profile including `agent` (`006:515-518`), with `SELECT` granted on all columns (`006:615-617`). An agent can bypass the UI with their own JWT and query `wallet_entries` directly (including `reference`, `note`, `call_id`, `gst_amount`, top-ups/usages). Similarly `settings_select_active` + the column grant exposes `alert_email`/thresholds to all active users.
**Fix:** Add a forward migration restricting `wallet_entries` SELECT to `admin`/`manager`/`viewer` (or a role-gated view/RPC exposing only the intended ledger columns) and ensure the agent balance path goes through `wallet-summary`; consider restricting sensitive settings columns similarly. Add an RLS/REST test proving an agent JWT gets zero ledger rows while `wallet-summary` still succeeds.

### HI-02: Capacity watch and capacity report cannot observe in-progress calls; peak concurrency can read 0 during overload

**Severity:** High
**File:** `supabase/migrations/011_apply_inbound_result.sql:380`; `supabase/migrations/019_phase8_reports.sql:252-326`; `supabase/migrations/021_phase8_guard_jobs.sql:361-439`
**Issue:** The only `INSERT INTO public.calls` in the repository is inside `apply_inbound_result` (`011:380`), which runs when a call result is applied after the call ends. There is no live-call row while calls are active. In addition `phase8_capacity_peak` treats an interval as `coalesce(ended_at, started_at + duration_sec)` and requires it to be `> started_at` (`019:287-301`), so any row with both `ended_at` and `duration_sec` null collapses to zero length and is ignored. `capacity_watch_cycle` only measures a 15-minute window of those completed call rows (`021:393-410`) and `report_capacity` burns the same helper (`019:1162`, `1176-1197`). During an actual concurrency spike the job can report `peak = 0 / status within` and `/reports` can show "Within threshold", which is a dangerous false OK for the call-limit watcher.
**Fix:** Record call start / active-call state when a call begins (or ingest active concurrency from the provider) so the 15-minute peak sees live calls; at minimum treat rows with `ended_at` null as ongoing and fix null-duration handling, and document the limitation until live data exists. Add a verification/test case with calls starting before and ending after the watch instant.

### HI-03: Audio archive immediately re-archives evicted calls in `all` mode, causing churn and never draining pending work

**Severity:** High
**File:** `supabase/migrations/022_phase8_retention_archive.sql:482-527`, `558-581`, `594-617`; `supabase/functions/_shared/audio-archive-handler.ts:230-345`
**Issue:** `phase8_audio_archive_evict_candidates` chooses oldest unstarred archived calls (`022:558-581`), and the handler removes their objects then calls `phase8_audio_archive_clear`, which sets `audio_state = 'remote'` and clears path/bytes (`022:608-614`). `phase8_audio_archive_pending` in `all` mode selects every call with `audio_state in ('remote','archive_pending')` ordered oldest first (`022:511-524`). Consequently an evicted old call becomes pending again on the next run and is re-downloaded/re-archived; archiving it forces eviction of another archived call, which becomes pending next run. Under cap pressure the job loops over evicted calls, never converges on new pending calls, and burns Sarvam/Storage bandwidth indefinitely. The `phase8_job_guard` also stays true due to those remote calls.
**Fix:** Introduce an explicit evicted state (e.g. `audio_state = 'evicted'`/`archive_evicted_at`) and exclude evicted calls from pending selection, or otherwise mark them ineligible for re-archiving. Update `phase8_audio_archive_state/pending/clear` and the UI copy accordingly, and add a verification case that runs archive -> evict -> next pending excludes the evicted call.

### HI-04: A transient `getAlertEmail` failure permanently suppresses pending notifications as `not_configured`

**Severity:** High
**File:** `supabase/functions/_shared/notification-outbox.ts:229-247`, `275-289`
**Issue:** `drainNotificationOutbox` claims pending rows first, then reads `settings.alert_email`. If `store.getAlertEmail()` throws or returns a failed result, it sets `recipient = null` (`:229-236`). Every claimed row then hits `recipient === null` and is classified `not_configured` (`:245-247`), and `finishNotification` persists `delivery_status = 'not_configured'` (`:275-289`). Claimed rows are no longer pending and will never be sent, so a transient database/transport error silently drops job-failed, wallet, ticket due, storage and digest alert emails. (Only the sender-unavailable config case should be permanently `not_configured`.)
**Fix:** Distinguish a recipient-read failure from an empty configured address: on read error call `finishNotification` with `'failed'` or leave the rows `sending` for the stale-reset path to retry, and only record `not_configured` when the settings query succeeded and returned a blank address or the email sender is genuinely unavailable. Add a test with a throwing `getAlertEmail()` asserting rows are not finalized as `not_configured`.

## Medium Issues

### MD-01: Lost-call ingest honours `do_not_call` but ignores `blocked` contacts

**Severity:** Medium
**File:** `supabase/migrations/020_phase8_pipeline_jobs.sql:371-402`
**Issue:** The ingest selects `c.id, coalesce(c.do_not_call, false)` and only skips follow-up creation when `do_not_call` is true (`:371-402`). `contacts.blocked` is never checked, unlike the callback dispatcher in migration 016 which cancels blocked/DNC contacts. A blocked contact with `do_not_call = false` supplied by Vobiz CDR or CSV upload gets a new `missed_call` follow-up (manual task) and appears as a callable task.
**Fix:** Select `coalesce(c.blocked, false)` too and treat `blocked OR do_not_call` as ineligible for follow-up creation (record source row for idempotency, do not increment created/followup counts), and test both flags in `phase8_pipeline_verification.sql`/unit tests.

### MD-02: Reconcile mapping drops `ended_by` and language/metadata, misclassifying transferred calls and losing language flags

**Severity:** Medium
**File:** `supabase/functions/_shared/reconcile-rules.ts:45-60`, `92-157`; `supabase/functions/_shared/inbound-payload.ts:279-291`
**Issue:** `mapReconcileInteraction` only allowlists `interaction_id/id, app_id, app_version, deployment_id, channel_direction, user_contact, started_at, created_at, ended_at, duration, duration_seconds, transcript, agent_variables` (`:45-60`) and emits no `metadata` and no `language`. The normaliser derives `transferred` from `call_outcome === 'transferred'` or `metadata.end_reason === 'CALL_TRANSFER'` (`inbound-payload.ts:289-291`) and language from `payload.language`/`metadata.language`/`metadata.language_name` (`:279-285`). Sarvam analytics exposes `ended_by` (including `CALL_TRANSFER`) and the interaction may carry language; reconciled interactions therefore lose transfer status (unless agent variables happened to say `call_outcome=transferred`) and language, changing outcomes/wrong-language review flags relative to the webhook path.
**Fix:** Allowlist and map `ended_by` (and `language`/language metadata where present) in `mapReconcileInteraction`, e.g. emit `metadata: { end_reason: raw.ended_by }` and `language`, or extend `normaliseInboundPayload` to read those reconciled fields. Add a reconcile-rules test for an interaction with `ended_by: 'CALL_TRANSFER'` and a language value.

### MD-03: Safety net shows Daily summary email as `OK` when email is unconfigured and nothing was sent

**Severity:** Medium
**File:** `supabase/functions/_shared/digest-handler.ts:276-283`; `supabase/migrations/018_phase8_jobs_alerts.sql:340-405`, `502-509`; `src/lib/safety-net.mjs:740-776`
**Issue:** When `alert_email` is blank or the Resend sender is unavailable, `daily-digest` records `not_configured, sent=false` and returns HTTP 200 `{ ok: true, sent: false, delivery_status: 'not_configured' }` (`digest-handler.ts:276-283`). `phase8_sync_job_dispatches` sees HTTP 2xx + `ok !== false` and stores `job_runs.ok = true` (`018:502-538`). `phase8_safe_job_detail` has no allowlisted `delivery_status`/`sent` keys, so the status is discarded; `summariseJobHealth` marks any latest run with `ok === true` as `OK` (`safety-net.mjs:740-776`). The jobs table can therefore show a green `OK` for the daily digest even though no digest email was ever sent, contrary to the "never fake OK" requirement (W8-35) and the honesty rule.
**Fix:** Add `delivery_status` and/or `sent` to the safe detail allowlist and map a `not_configured` digest run to `Not configured` in `summariseJobHealth` (or have the digest handler return `ok: false` with a distinct safe code when delivery is not configured). Add a test asserting the safety-net status is not `OK` when `delivery_status = not_configured`.

### MD-04: Cron dispatch timeouts (5-30s) are shorter than the handlers' worst-case work, causing false failures and overlapping runs

**Severity:** Medium
**File:** `supabase/migrations/018_phase8_jobs_alerts.sql:694-764` (e.g. audio-archive `:745`, reconcile `:715`, weekly-export `:757`); `supabase/functions/_shared/audio-archive-handler.ts:230-345`; `supabase/functions/_shared/reconcile-handler.ts:332-374`; `supabase/functions/_shared/backup-export-core.ts:223-364`
**Issue:** `audio-archive` is dispatched with a 20s pg_net timeout while the handler processes up to 10 pending calls and each Sarvam recording fetch has a 15s default timeout (`audio-archive-handler.ts:230-273`, `sarvam-recording-bytes.ts:21`), so a normal batch can exceed 20s. `reconcile` has a 20s timeout while it may process up to 1000 interactions with a sequential DB RPC per interaction plus provider calls (`reconcile-handler.ts:332-374`). `weekly-export` has 30s for a full DB JSON export, Storage upload, Resend send (15s timeout) and pruning. pg_net records `timed_out = true` at the dispatch timeout and `phase8_sync_job_dispatches` writes a failed `job_runs` row (`018:488-538`) while the Edge Function may still be running and mutating state; the next cron tick can start a second run concurrently.
**Fix:** Bound each run to a duration safely under its dispatch timeout (e.g. fewer archive candidates per run, paginated/chunked reconcile, smaller backup) or raise the timeout within the Edge wall-clock limit and make dispatch retries reflect still-running work. Add an explicit guard/lease or idempotency check for overlapping runs and test the worst-case timing assumptions.

### MD-05: First heartbeat emits false `job_missed` alerts for all always-on jobs (and guarded conditional jobs) because `v_latest is null` is treated as missed

**Severity:** Medium
**File:** `supabase/migrations/018_phase8_jobs_alerts.sql:974-1010`, `1013-1049`, `1070-1088`
**Issue:** Both missed-job loops use `if v_latest is null or v_latest < v_now - v_threshold then` (`:985`, `:1025`), and the digest check also treats `v_latest is null` as missed (`:1070-1072`). On a fresh deployment (no `job_runs` yet) the first heartbeat invocation immediately inserts `job_missed` notifications for all 7 always-on jobs (`keep-warm`, `reconcile`, `wallet-guard`, `capacity-watch`, `heartbeat`, `daily-maintenance`, `weekly-export`), plus conditional jobs whose guard is open, and drains/emails them. Weekly export's 8-day threshold and daily-maintenance's 26-hour threshold are irrelevant when `v_latest` is null; the same happens when enabling daily-digest before its first scheduled time.
**Fix:** Establish a bootstrap baseline (e.g. skip `v_latest is null` until the job's first schedule window has elapsed since deployment/enablement, or seed a baseline job_run/settings activation timestamp) and only alert when a run is actually overdue relative to that baseline. Add a verification case for a fresh database at heartbeat time asserting zero false `job_missed` alerts before the first threshold.

## Low Issues

### LW-01: Lost-call matching does not restrict to inbound calls and one existing call can satisfy multiple missed-call sources

**Severity:** Low
**File:** `supabase/migrations/020_phase8_pipeline_jobs.sql:346-367`
**Issue:** The `calls` lookup matches only `phone_e164` and `started_at` within ±120s (`:349-354`), without `direction = 'inbound'`. An outbound callback to the same number near the same time can mark a missed inbound CDR/CSV row as `matched_existing_calls` and suppress follow-up creation. The query also does not consume/track the matched call, so multiple distinct source keys within the window can all match the same call row.
**Fix:** Add `c.direction = 'inbound'` (and consider excluding already-matched calls via a source linkage) to the lookup; add a test with an outbound call at the same phone/time and with two source keys in one batch.

### LW-02: `digest_time` seconds are accepted and used in missed detection but dropped by the IST-to-cron converter

**Severity:** Low
**File:** `supabase/migrations/018_phase8_jobs_alerts.sql:308-318`, `1065-1068`; `supabase/migrations/014_editors_knowledge_release.sql:2885-2894`
**Issue:** `update_settings` accepts `HH:MM:SS` for `digest_time` (`014:2891`) and stores the seconds. `phase8_ist_time_to_cron_expr` only extracts hour/minute (`018:312-318`), so a value like `08:00:30` schedules the cron at `08:00` IST. `phase8_claim_job_alerts` computes `v_scheduled_today` using the full `v_digest_time` including seconds (`:1066-1067`); a job that dispatched at `08:00:00` has `v_latest < v_scheduled_today` and after the two-hour deadline is reported `missed` every day even though it ran.
**Fix:** Normalize `digest_time` to minute precision in `update_settings`/trigger/missed check (or include seconds consistently in schedule and comparison) and add a verification case with `digest_time = '08:00:30'`.

### LW-03: Backup `copies_kept` is misreported when listing fails, and `upsert:false` can fail same-second manual backups

**Severity:** Low
**File:** `supabase/functions/_shared/backup-export-core.ts:262-287`; `supabase/functions/_shared/backup-store-supabase.ts:173-197`, `199-224`
**Issue:** If `storage.listBackups()` throws or returns non-ok, `objects` stays `[]`, then the code pushes the current `path` and reports `copies_kept = 1` (`backup-export-core.ts:263-275`) even if the bucket already has four older copies; the UI/safety-net understates retained copies and the prune step is skipped. Separately, `uploadJson` uses `upsert: false` (`backup-store-supabase.ts:187-190`) with a timestamp to second precision; two manual backups (or a manual and weekly run) in the same UTC second produce the same path and the second upload fails as a duplicate.
**Fix:** Track a `listSucceeded` flag and report `copies_kept` as unknown/retain prior count on list failure (not 1); use millisecond or unique-suffix paths (or `upsert: true` with a collision-safe timestamp) for backup uploads. Add tests for list failure and same-second uploads.

### LW-04: Reports page and helper contain a dead `email_not_configured` branch that never matches the manual backup response

**Severity:** Low
**File:** `src/app/reports/page.jsx:1393-1404`; `src/lib/reports.mjs:905-916`; `supabase/functions/_shared/backup-export-handler.ts:253-269`
**Issue:** The manual `backup-export` handler returns HTTP 200 `{ ok: true, ... }` on success regardless of `email_copy` (`storage_copy`/`email_copy` are nested statuses), and returns only fixed errors `invalid_payload`/`forbidden`/`internal_error` on failure; it never returns `error: 'email_not_configured'`. The reports page branch checking `code === 'email_not_configured' && result.data.storage_copy === 'created'` and `mapBackupError('email_not_configured')` are unreachable/misleading dead paths, which can hide a real error shape if the handler contract changes.
**Fix:** Remove the dead branch and mapper, or align the handler error contract and page mapping if a distinct email failure response is intended. Keep the existing `email_copy` status warning rendering (`buildManualBackupResult`) as the single source.

### LW-05: Synthetic browser fixture inserts estimate/complaint tickets that fire the Phase 8 alert trigger, despite claiming no notifications are fabricated

**Severity:** Low
**File:** `supabase/tests/phase8_browser_fixture.sql:45-46`, `108-166`; `supabase/migrations/018_phase8_jobs_alerts.sql:769-811`; `supabase/tests/phase8_browser_cleanup.sql:75-96`
**Issue:** The fixture inserts an `estimate_request` ticket (`0831`, `0832`) and a `complaint` ticket (`0833`). Migration 018's `phase8_ticket_alert_trigger` fires `AFTER INSERT ON tickets` for those types and inserts pending `ticket_estimate_request`/`ticket_complaint` notifications (`018:791-800`), contradicting the fixture/runbook claim that it does not fabricate notifications. If a heartbeat/outbox run occurs before cleanup, synthetic alert emails are sent; cleanup does remove them by `ref_id` (`cleanup:75-94`), but the fixture is not side-effect-free. Also `phase8_missed_call_sources` rows created by an operator's synthetic CSV upload are not included in cleanup or the residual list.
**Fix:** Either document the trigger-generated notifications as expected walkthrough side effects, or disable the trigger for the fixture transaction / add them to the fixture description and cleanup list; add a cleanup predicate/residual note for `phase8_missed_call_sources` (keyed to synthetic source keys) as well.

### LW-06: Request body caps are enforced only after `request.text()` buffers the full body

**Severity:** Low
**File:** `supabase/functions/_shared/dashboard-auth.ts:253-298`; `supabase/functions/_shared/lost-call-handler.ts:241-270`
**Issue:** Both `readJsonBody` and `readJsonBodyWithCap` check `Content-Length` when present, but then call `await request.text()` before measuring UTF-8 byte length. A chunked/absent-content-length request larger than the 64 KiB (dashboard handlers) or 32 MiB (lost-call-import) cap is fully buffered in memory before rejection. Authenticated agents/viewers can hit the 64 KiB endpoints; any active user reaching `readJsonBody` can cause unnecessary Edge memory/CPU pressure (the 256 MB free limit).
**Fix:** Read the request body through a streaming reader with a hard byte counter and cancel the stream once the limit is exceeded (falling back to the current size check only for test doubles). Reject early when the declared `Content-Length` exceeds the cap, and add an oversized-chunked-body test.

## Info

### IN-01: Phase 8 tests are all static/fake and no SQL or hosted checkpoint was executed; the critical defects above escaped coverage

**Severity:** Info
**File:** `tests/phase8-*.test.mjs` (240 tests passing locally); `docs/runbook-phase8.md` (W8-01..W8-37 all `Pending`); `.planning/phases/08-safety-net-jobs-wallet-billing-reports-alerts/08-10-SUMMARY.md:127-132`
**Issue:** The 240 Phase 8 tests are zero-dependency static/regex or fake-port tests; migrations 017-023 and the seven verification SQL files have never been executed against Postgres/Supabase, and all W8 checkpoint rows remain Pending. Consequently CR-01 (duplicate PL/pgSQL variable), CR-02 (base URL join), CR-03 (erasure vs stored audio/backups), HI-01 (agent RLS), HI-02 (live-call capacity), HI-03 (audio eviction loop), MD-01 (blocked contacts), MD-02 (reconcile transfer metadata), MD-03 (digest `not_configured` honesty) and MD-05 (bootstrap missed alerts) have no failing test. Existing tests even assert the malformed migration text and runbook phrase without checking semantics.
**Fix:** Add a disposable Postgres/Supabase CI job that applies 017-023 and runs the verification SQL against a test project/local stack, plus targeted RLS tests for each role and small end-to-end fixtures for SQL RPCs (wallet, reports, pipeline, guards, retention, backup, digest). Update the verification SQLs to cover the missing cases; keep W8 rows Pending until reported.

### IN-02: `x-cron-secret` is passed to `net.http_post` headers, which pg_net queues transiently outside Vault

**Severity:** Info
**File:** `supabase/migrations/018_phase8_jobs_alerts.sql:615-625`; `docs/runbook-phase8.md:8-9`
**Issue:** `phase8_dispatch_job` puts the decrypted Vault secret into the `x-cron-secret` JSON header passed to `net.http_post` (`018:615-625`). pg_net queues requests internally (its request-queue table/rows exist until processing), so the decrypted secret is transiently persisted by pg_net rather than existing only in Vault/runtime memory, despite the runbook's "never ... tables" wording. The client-owns-Supabase trust boundary limits the practical impact, but the data-handling statement is inaccurate and any role that can read pg_net internals could observe the header during the queue window.
**Fix:** Document this transient pg_net exposure in the runbook/security notes, restrict access to the pg_net queue/response objects, and consider a short-lived/rotatable per-dispatch mechanism or alternative authentication that does not place the long-lived secret in a persisted HTTP queue. Verify what `net.http_request_queue` visibility exists in the target Supabase version.

---

_Reviewed: 2026-12-22T00:00:00Z_
_Reviewer: the agent (gsd-code-reviewer)_
_Depth: standard_

# Phase 8: Code Review Disposition

**Disposed at:** 2026-12-22
**Source review:** `.planning/phases/08-safety-net-jobs-wallet-billing-reports-alerts/08-REVIEW.md`
**Repository:** `C:\Users\Devarla Nithesh\Documents\school-business-dashboard-updated`

## Summary

- Findings in scope: 20 (3 Critical, 4 High, 5 Medium, 6 Low, 2 Info)
- Fixed: 19
- Accepted/deferred: 1 (`IN-01`, hosted SQL execution remains the pending 08-10 human checkpoint)
- Residual findings: 0 unaddressed (see notes for accepted residual limits)

All fixes were committed atomically on `main` in the main checkout. Phase 8 migrations 017-023 were edited in place because they had not yet been applied to any hosted project. Frozen migrations 001-016 and `024_phase9_audit_hardening.sql` were not edited; `024` remains the last numbered migration. No new dependencies, secrets or PII were added; untracked design/prototype/PDF files and `.planning/STATE.json`/`ROADMAP.md` were left untouched.

## Finding Disposition

### CR-01: Duplicate PL/pgSQL declaration in migration 018 breaks `CREATE FUNCTION`

**Severity:** Critical
**Status:** Fixed
**Commit:** `681d663`
**Fix:**
- Removed the duplicate `v_content text;` declaration from `public.phase8_sync_job_dispatches()` in `018_phase8_jobs_alerts.sql`.
- Added a static regression test scanning migrations 017-023 for duplicate local declarations in every PL/pgSQL `DECLARE` block and specifically asserting `v_content` is declared once.
**Test evidence:**
- `tests/phase8-review-hardening.test.mjs` CR-01 test; full suite 1449/1449 pass.

### CR-02: Runbook `app.phase8_functions_base_url` produced a double `/functions/v1` URL; hosted `ALTER DATABASE` also fails

**Severity:** Critical
**Status:** Fixed
**Commits:** `681d663` (origin-only URL + dispatch normalization), `31981ef` (hosted durable runtime config), `a02cf22`, `70f25a1`, `1b708fa`, `da08b9a` (runbook/test follow-ups)
**Fix:**
- `phase8_dispatch_job` now reads the base URL from a durable table `public.phase8_runtime_config` (key `phase8_functions_base_url`) and keeps a legacy session `current_setting('app.phase8_functions_base_url', true)` fallback.
- Added `public.phase8_runtime_config (key text primary key, value text not null)` in migration 018 with RLS enabled, all privileges revoked from public/anon/authenticated, and select granted only to service_role. `vobiz_cdr_enabled` uses the same table with GUC fallback (hosted `ALTER DATABASE`/`ALTER ROLE SET app.*` fails with 42501).
- Dispatch normalizes a trailing `/functions/v1` back to the origin, rejects non-http bases, still no-ops when secret/base are blank, and never places the cron secret in cron commands.
- Runbook operator step now uses `INSERT INTO public.phase8_runtime_config ... ON CONFLICT UPDATE` with the test-project origin `https://wbuqyyyucicobxygadfq.supabase.co` (no `/functions/v1`), documents the hosted 42501 error and session-only `set_config` fallback, and adds a read-only check query. All W8 rows remain Pending/empty.
**Test evidence:**
- `tests/phase8-review-hardening.test.mjs` CR-02 tests (runbook table insert, origin-only, SQL normalization, runtime-config table security); `tests/phase8-runbook.test.mjs`; `tests/phase8-jobs-framework.test.mjs`; `supabase/tests/phase8_jobs_verification.sql` runtime-config catalog/RLS checks.

### CR-03: DPDP contact erasure left archived call audio and backup copies

**Severity:** Critical
**Status:** Fixed
**Commit:** `39dab5e`
**Fix:**
- Added `supabase/functions/_shared/contact-erase-cleanup.ts` wrapping `createSupabaseDashboardStore.eraseContact` (used by the existing `contact-erase` Edge entry) to query the erased contact's `calls` audio paths and list stored backup objects before erasing, remove archived WAV objects from `phase8-call-audio` and stored backup objects from `phase8-weekly-backups` after a successful erase, and return honest statuses: `audio` = `remote_not_stored` / `archived_deleted` / `archive_delete_failed` / `archive_status_unknown`, plus `backups` = `none` / `deleted` / `list_failed` / `delete_failed`, deletion counts, and `emailed_backups: 'not_retractable'`.
- Public response never includes paths/PII; RPC failure leaves storage untouched; test doubles with only the RPC port remain a pass-through so Phase 5 contact-erase contracts/tests stay green.
- Updated `docs/runbook-phase8.md` with DPDP cleanup behavior and the operator follow-up for already-emailed backup copies (cannot be retracted by the service).
**Test evidence:**
- `tests/phase8-review-hardening.test.mjs` CR-03 tests cover archived audio + backup deletion, honest audio/backup statuses, RPC failure pass-through, no archived audio, storage remove failure and list/query failure; Phase 5/9 tests pass unchanged.

### HI-01: Agent ledger restriction on `/credit` was UI-only; RLS exposed all `wallet_entries`

**Severity:** High
**Status:** Fixed
**Commit:** `d46e00e`
**Fix:**
- Migration 017 now replaces `wallet_entries_select_active` with `wallet_entries_select_ledger_roles`, allowing SELECT only for active `admin`, `manager`, `viewer`; agent ledger rows are denied at RLS.
- Recreated aggregate `public.v_wallet` as an owner-privileged view gated by `public.is_active_user()` so the balance summary remains readable by active roles without exposing ledger columns; reasserted select-only authenticated grant and no write policies.
- `wallet_summary` remains the agent balance path.
- **Residual accepted:** sensitive `settings` columns (e.g. `alert_email`) remain readable by active authenticated users via the existing settings table grant/policy; restricting columns per role would require a broader RPC/view refactor and is not needed for PII/secret storage (settings are operator config, email values are not secret keys). Documented here for follow-up.
**Test evidence:**
- `supabase/tests/phase8_wallet_verification.sql` checks `pg_policy` qual for the ledger-only policy and no write policy, plus `v_wallet` option/active-user gating; `tests/phase8-wallet-migration.test.mjs`; `tests/phase8-review-hardening.test.mjs` HI-01 test.

### HI-02: Capacity watch/report could not see in-progress calls and collapsed null-duration rows

**Severity:** High
**Status:** Fixed
**Commit:** `6a4167c`
**Fix:**
- `phase8_capacity_peak` now treats a call with `ended_at is null` as ongoing through `p_to` when `duration_sec` is null or 0 (and uses `started_at + duration_sec` when positive), so null-ended rows count at candidate instants and never collapse to zero length.
- Documented the live-concurrency limitation honestly in migration 019/021 headers and the Phase 8 runbook: `apply_inbound_result` inserts call rows after call completion, so genuinely live in-progress calls are not present in `public.calls` until then and peaks can be understated; capacity status is a floor from recorded calls until a live call-start signal exists.
**Test evidence:**
- `supabase/tests/phase8_guards_verification.sql` section 6d inserts null-ended/null-duration calls and asserts peak 2; `tests/phase8-review-hardening.test.mjs` HI-02 test; existing guard/report verification and tests pass.

### HI-03: Audio archive immediately re-archived evicted calls in `all` mode

**Severity:** High
**Status:** Fixed
**Commit:** `84dc114`
**Fix:**
- Added `calls.audio_evicted_at timestamptz` in migration 022.
- `phase8_audio_archive_clear` now sets `audio_state = 'evicted'`, sets `audio_evicted_at = now()`, and clears path/bytes/archived_at instead of returning to `remote`.
- Pending selection remains only `remote`/`archive_pending`, so evicted calls are never re-selected/re-archived; mark accepts only remote/archive_pending. Included `c.audio_evicted_at` in the 023 backup export explicit column list.
- Updated reports UI copy and runbook W8-27 to state evicted calls are not re-archived.
**Test evidence:**
- `supabase/tests/phase8_retention_verification.sql` section 10 asserts evicted state/audio_evicted_at and exclusion from pending in all mode; `tests/phase8-retention-archive.test.mjs`; `tests/phase8-digest-backup.test.mjs`; `tests/phase8-review-hardening.test.mjs` HI-03 test.

### HI-04: Transient `getAlertEmail` failure permanently suppressed notifications as `not_configured`

**Severity:** High
**Status:** Fixed
**Commit:** `172c792`
**Fix:**
- `notification-outbox.ts` now separates a failed/malformed `getAlertEmail` read from a genuinely blank configured email. On read failure it leaves claimed rows in `sending` for `phase8_claim_notifications` stale-reset retry and counts `failed` without finalizing `not_configured`.
- `not_configured` is recorded only when settings read succeeds with a blank/null email or sender is unavailable.
**Test evidence:**
- `tests/phase8-jobs-framework.test.mjs` outbox tests cover throwing, `ok:false`, malformed results (zero finish calls, failed counts) and genuine blank email (`not_configured` finalized).

### MD-01: Lost-call ingest ignored `blocked` contacts

**Severity:** Medium
**Status:** Fixed
**Commit:** `aa7bc39`
**Fix:**
- `phase8_lost_call_ingest` now selects `coalesce(c.blocked, false)` with `do_not_call` and skips follow-up creation when `do_not_call OR blocked`, recording the source row for idempotency without incrementing created/followup counts.
**Test evidence:**
- `supabase/tests/phase8_pipeline_verification.sql` section 4b blocked-only contact (do_not_call false) records source row, creates no follow-up; static assertions in `tests/phase8-pipeline-jobs.test.mjs` and `tests/phase8-review-hardening.test.mjs`.

### MD-02: Reconcile mapping dropped `ended_by` and language

**Severity:** Medium
**Status:** Fixed
**Commit:** `570f01b`
**Fix:**
- `reconcile-sarvam.ts` allowlists `ended_by`, `language`, `language_name` and safe metadata subkeys (`language`, `language_name`, `end_reason`, `ended_by`) only; arbitrary metadata/phone content is dropped.
- `reconcile-rules.ts` maps `ended_by` to `metadata.end_reason` and maps language from raw/metadata into `language`, matching the webhook normaliser's transfer and wrong-language logic.
**Test evidence:**
- `tests/phase8-pipeline-jobs.test.mjs` reconcile tests assert `CALL_TRANSFER` -> transferred true/end_reason, language preservation and wrong_language flag, metadata allowlist dropping phone, and Sarvam port key allowlist.

### MD-03: Daily digest `not_configured` could show `OK`

**Severity:** Medium
**Status:** Fixed
**Commit:** `a0fd0c1`
**Fix:**
- Added `delivery_status` enum and `sent` boolean to `phase8_safe_job_detail` allowlist in 018.
- `safety-net.mjs` adds `delivery_status`/`sent` to daily-digest detail keys, maps a latest `delivery_status = not_configured` digest run to `Not configured` (never `OK`), adds honest digest detail text, and uses a digest-specific warning notice instead of the provider-call note.
**Test evidence:**
- `tests/phase8-ui-helpers.test.mjs` asserts digest not_configured is `Not configured`, never OK, and detail copy; `supabase/tests/phase8_jobs_verification.sql` safe-detail allowlist covers 23 keys including delivery_status/sent; `tests/phase8-review-hardening.test.mjs` MD-03.

### MD-04: Cron dispatch timeouts shorter than handler worst-case work

**Severity:** Medium
**Status:** Fixed
**Commit:** `a219bd4` (with initial timeout SQL in `681d663`)
**Fix:**
- Bounded audio-archive to 3 pending calls per run (`3 x 15s = 45s` under a 60s dispatch timeout); bounded reconcile apply work to 100 missing interactions per run under a 90s timeout; raised weekly-export and daily-maintenance dispatch timeouts to 90s; raised dispatch clamp max to 120000ms (under 150s Edge wall clock).
- Added an overlap guard in `phase8_dispatch_job`: after sync, skip dispatch if an earlier dispatch for the same job is still unsynced (bounded by timeout + 60s grace).
**Test evidence:**
- `tests/phase8-review-hardening.test.mjs` MD-04 asserts timeouts, clamp, batch constants and overlap guard; `tests/phase8-retention-archive.test.mjs` batch 3 test; `tests/phase8-pipeline-jobs.test.mjs` test 11b cap 100; `tests/phase8-jobs-framework.test.mjs` static SQL/timeout tests.

### MD-05: First heartbeat emitted false `job_missed` alerts on a fresh database

**Severity:** Medium
**Status:** Fixed
**Commit:** `31981ef`
**Fix:**
- Added `settings.phase8_jobs_baseline_at timestamptz not null default now()` and `settings.phase8_digest_baseline_at timestamptz` in 018. The digest trigger rebases `phase8_digest_baseline_at` on enable/time change.
- `phase8_claim_job_alerts` now treats a missing latest run as missed only after one threshold (or digest schedule window) since the relevant baseline, so fresh deployments emit zero false missed alerts.
**Test evidence:**
- `supabase/tests/phase8_jobs_verification.sql` section 9 fresh baseline check asserts zero missed alerts before threshold; `tests/phase8-jobs-framework.test.mjs` and `tests/phase8-review-hardening.test.mjs` MD-05 assertions.

### LW-01: Lost-call matching lacked inbound restriction and reused one call for multiple sources

**Severity:** Low
**Status:** Fixed
**Commit:** `aa7bc39`
**Fix:**
- Added `c.direction = 'inbound'` to the existing-call lookup and a `matched_call_id uuid references public.calls(id) on delete set null` column on `phase8_missed_call_sources`; matched calls are marked consumed so a second source key in the same batch does not reuse the same call. Outbound calls are never matched as missed inbound calls.
**Test evidence:**
- `supabase/tests/phase8_pipeline_verification.sql` section 4b outbound-call + two-source-key same-batch cases; `tests/phase8-review-hardening.test.mjs` MD-01/LW-01 test.

### LW-02: `digest_time` seconds accepted but dropped from cron schedule

**Severity:** Low
**Status:** Fixed
**Commit:** `fa74500`
**Fix:**
- `phase8_claim_job_alerts` normalizes `digest_time` to minute precision (`make_time(hour, minute, 0)`) before computing today's scheduled time/deadline, matching the minute-level cron expression; `HH:MM:SS` values no longer look missed when the job runs at `HH:MM:00`.
**Test evidence:**
- `supabase/tests/phase8_jobs_verification.sql` section 9b uses `digest_time = '08:00:30'` and a run at 08:00 IST and asserts no missed alert; static tests assert minute normalization.

### LW-03: Backup `copies_kept` misreported on list failure and same-second path collision

**Severity:** Low
**Status:** Fixed
**Commit:** `40d0301`
**Fix:**
- Backup core tracks list success; on list failure (`throws` or `ok:false`) it returns `copies_kept: null` (unknown) instead of guessing 1/0, on both upload success and upload failure paths; handlers preserve `null`.
- Backup object paths now include UTC milliseconds (`...-mmmZ.json`) so same-second manual/weekly backups do not collide under `upsert:false`.
**Test evidence:**
- `tests/phase8-digest-backup.test.mjs` tests 18b (list failure unknown), millisecond path test, and updated path expectations; `tests/phase8-review-hardening.test.mjs` LW-03.

### LW-04: Dead `email_not_configured` branch/mapper

**Severity:** Low
**Status:** Fixed
**Commit:** `e8e2f60`
**Fix:**
- Removed the unreachable `email_not_configured` branch from `/reports` manual-backup handling and the dead mapper branch from `src/lib/reports.mjs`; `ok:true` with nested `email_copy` status plus `buildManualBackupResult` is the single source.
**Test evidence:**
- `tests/phase8-ui-helpers.test.mjs`, `tests/phase8-reports-ui.test.mjs` (asserts page has no `email_not_configured`), `tests/phase8-review-hardening.test.mjs` LW-04.

### LW-05: Fixture triggered alert notifications and missed-call source cleanup gap

**Severity:** Low
**Status:** Fixed
**Commit:** `098443f`
**Fix:**
- Documented in fixture/runbook/cleanup that inserting estimate/complaint fixture tickets fires `phase8_ticket_alert_trigger`, creating pending ticket alert notifications as an expected side effect, removed by fixture `ref_id` cleanup; fixture still inserts no notifications/job_runs directly.
- Added cleanup delete for `phase8_missed_call_sources` (fixture followup / `phase8-browser-%` / `synthetic-phase8-%` / `phase8-fixture-%` keys) before follow-up deletes; documented residual source rows from CSV uploads with other keys and added optional targeted cleanup using recorded source keys.
**Test evidence:**
- `tests/phase8-runbook.test.mjs` tests 4/9/10 updated (11 ordered deletes including source cleanup, trigger side-effect docs); cleanup/fixture static checks pass.

### LW-06: Request body caps enforced only after full `request.text()` buffering

**Severity:** Low
**Status:** Fixed
**Commit:** `e5bd82d`
**Fix:**
- Added shared `readRequestTextWithCap` in `dashboard-auth.ts` using `request.body.getReader()` with a hard byte counter, streaming `TextDecoder`, and `reader.cancel()` on cap exceed or read failure; falls back to `request.text()` only for simple test doubles. Used by `readJsonBody` (64 KiB) and `lost-call-import` (32 MiB) with existing `Content-Length` early rejection kept.
**Test evidence:**
- `tests/phase8-review-hardening.test.mjs` LW-06 oversized chunked-body test asserts 413, single read and cancellation without `request.text()`; existing auth/lost-call cap tests pass.

### IN-01: Static/fake tests only; no hosted SQL or checkpoint executed

**Severity:** Info
**Status:** Accepted / deferred to the 08-10 hosted checkpoint
**Fix commit:** n/a (regression coverage added across the fix commits)
**Rationale:**
- No disposable Postgres/Supabase CI job is available in this local environment, and applying migrations 017-023 to the hosted test project remains the pending blocking human checkpoint in Phase 08-10. W8-01..W8-37 remain Pending/empty; no hosted execution is claimed.
- Static/unit regression tests were added for every review defect (duplicate PL/pgSQL declarations, runtime-config/origin URL, erasure cleanup, RLS ledger restriction, ongoing capacity, evicted state, outbound notification failures, digest honesty, blocked contacts, reconcile context, timeouts/batch bounds, bootstrap baseline, digest seconds, backup list failure/paths, streaming body caps) and the seven SQL verification files were updated for the hosted operator run.
- Residual risk: SQL syntax/runtime behavior of edited migrations 017-023 must still be proven by running them and the verification SQL on a disposable project or the test project before launch.

### IN-02: `x-cron-secret` transiently queued by pg_net

**Severity:** Info
**Status:** Fixed (documentation/guardrails; transient exposure accepted within project-owner trust boundary)
**Commit:** `168627f`
**Fix:**
- Documented in migration 018 header and runbook security banner that pg_net queues the outbound request internally so the runtime `x-cron-secret` header is transiently visible to pg_net queue internals, and that pg_net queue/response objects must remain restricted to project owner/service role (never granted to anon/authenticated). Long-lived secret remains only in Vault/Edge secrets and never in cron commands.
**Test evidence:**
- `tests/phase8-review-hardening.test.mjs` IN-02 static assertions.

## Verification

All verification ran locally in the main checkout (`C:\Users\Devarla Nithesh\Documents\school-business-dashboard-updated`), not in an isolated worktree:

- `node --test tests/*.test.mjs`: **1449 tests, 1449 pass, 0 fail** (includes Phase 8 and Phase 9 test suites).
- `EXPECT_PENDING_ROWS=1 node --test tests/phase8-runbook.test.mjs`: **11/11 pass**, all 37 W8 rows still `Pending` with empty reported-result cells.
- No hosted Supabase/Sarvam/Vobiz/Resend/network commands were run. Edited SQL migrations 017-023 and verification SQL files were statically validated and covered by static/unit tests; running them against the test project remains the Phase 08-10 operator checkpoint.
- Files changed were confined to Phase 8 scope (`docs/runbook-phase8.md`, Phase 8 UI/lib/Edge shared modules, migrations 017-023, Phase 8 verification/fixture/cleanup SQL, Phase 8 tests, and new `tests/phase8-review-hardening.test.mjs`). Frozen migrations 001-016 and `024_phase9_audit_hardening.sql` were not modified. No new dependencies were added.

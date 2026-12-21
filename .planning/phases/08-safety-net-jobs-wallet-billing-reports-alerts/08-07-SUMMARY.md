---
phase: 08-safety-net-jobs-wallet-billing-reports-alerts
plan: 07
subsystem: database
tags: [postgres, plpgsql, supabase, edge-functions, cron, digest, backup, resend, storage]
status: complete

requires:
  - phase: 08-safety-net-jobs-wallet-billing-reports-alerts
    provides: "08-02 migration 018 job_runs/notifications/schedules/safe job detail; 08-06 migration 022 retention/archive and private phase8-weekly-backups bucket; migrations 001-022 frozen"
provides:
  - "Migration 023: phase8_digest_summary, phase8_build_backup_export (no transcripts), phase8_record_job_run, phase8_record_digest_delivery and private phase8-weekly-backups bucket guard"
  - "Shared digest handler/store, backup export core/store/handlers and Resend-backed honest delivery statuses"
  - "Cron-only daily-digest and weekly-export Edge entries plus admin/manager manual backup-export Edge entry"
  - "Rolled-back phase8_backup_verification.sql and zero-dependency phase8-digest-backup.test.mjs"
affects: [08-09, 08-10]

actuals:
  tokens: 46778
  tasks: 3
  commits: 3
  plan_head_before: "abb9101"
  plan_head_after: "4e77013"

tech-stack:
  added: []
  patterns:
    - "SECURITY DEFINER plpgsql RPCs with pinned empty search_path and service_role-only execute"
    - "Guarded storage.buckets insert via to_regclass and dynamic EXECUTE only for the bucket guard"
    - "Cron-only Edge entries delegate constant-time x-cron-secret auth to job-cron-auth with injected stores/senders"
    - "Browser admin/manager entry uses authenticateDashboardRequest before body, strict 64 KiB body and fixed safe errors"
    - "Pure in-module UTF-8 base64 encoder with 10 MiB attachment pre-check and no Node imports"

key-files:
  created:
    - supabase/migrations/023_phase8_digest_backup.sql
    - supabase/functions/_shared/digest-handler.ts
    - supabase/functions/_shared/digest-store-supabase.ts
    - supabase/functions/_shared/backup-export-core.ts
    - supabase/functions/_shared/backup-store-supabase.ts
    - supabase/functions/_shared/backup-export-handler.ts
    - supabase/functions/daily-digest/index.ts
    - supabase/functions/weekly-export/index.ts
    - supabase/functions/backup-export/index.ts
    - supabase/tests/phase8_backup_verification.sql
    - tests/phase8-digest-backup.test.mjs
  modified: []

key-decisions:
  - "Digest summary treats p_day as an IST calendar day and returns only the seven count/day keys with missed_due gated by phase8_sla_gate_open()"
  - "Backup export selects explicit column lists for contacts/calls/tickets/followups/wallet_entries, ordering by id and omitting the calls transcript column entirely"
  - "Manual backup records job_runs under weekly-export with detail trigger manual (no separate manual-export job id) through phase8_record_job_run"
  - "Digest delivery dedupes one notifications row per IST day via dedupe_key daily_digest:<day> and builds a PII-free counts-only body"
  - "Backup core keeps newest 4 copies after successful upload, skips pruning on upload failure, and caps base64 attachment at 10 MiB before any provider call"
  - "Weekly response ok is true only when storage_copy is created and email_copy is accepted; manual response always ok true with honest statuses and run_id"

requirements-completed: [JOB-07, JOB-09]

coverage:
  - id: D1
    description: "Migration 023 digest summary IST counts/SLA gate, transcript-free deterministic backup export, 13-job manual job-run RPC and deduped digest delivery RPC"
    requirement: "JOB-07"
    verification:
      - kind: unit
        ref: "tests/phase8-digest-backup.test.mjs#migration 023"
        status: pass
    human_judgment: false
  - id: D2
    description: "Daily-digest gated handler/store and cron entry; weekly-export and manual backup-export shared core/handlers/stores with private upload, prune-to-4, attachment guard and honest statuses"
    requirement: "JOB-09"
    verification:
      - kind: unit
        ref: "tests/phase8-digest-backup.test.mjs#daily-digest/weekly-export/backup-export"
        status: pass
    human_judgment: false
  - id: D3
    description: "Rolled-back verification SQL and zero-dependency tests cover digest, backup export, job-run and delivery contracts plus entry purity"
    requirement: "JOB-09"
    verification:
      - kind: unit
        ref: "node --test tests/phase8-digest-backup.test.mjs tests/phase7-transfer-sync.test.mjs"
        status: pass
    human_judgment: false
  - id: D4
    description: "Hosted migration 023 apply, phase8_backup_verification.sql PASS output, real Resend acceptance/developer email, Storage copy/prune and hosted cron runs"
    verification: []
    human_judgment: true
    rationale: "Requires the hosted Supabase project, deployed Edge entries and real provider/Storage configuration scheduled for the Plan 08-10 checkpoint"
---

# Phase 08 Plan 07: Daily Digest and Weekly/Manual Backup Summary

**IST counts-only digest gated by digest_enabled/digest_time/alert_email, transcript-free backup export with 4-copy retention and 10 MiB email guard, three new Edge entries, rollback verification and 27 zero-dependency tests**

## Performance

- **Duration:** ~25 min
- **Tasks:** 3
- **Files modified:** 11 (all new; zero existing files changed)

## Accomplishments
- Migration `023_phase8_digest_backup.sql` adds the guarded private `phase8-weekly-backups` bucket insert and four SECURITY DEFINER pinned-search_path service_role-only RPCs: `phase8_digest_summary` (IST day inbound calls, tickets created, hot-band leads, planned visits, SLA-gated missed_due, counts only), `phase8_build_backup_export` (deterministic explicit-column export of contacts/calls-without-transcript/tickets/followups/wallet_entries), `phase8_record_job_run` (13 known job ids with safe detail filtering) and `phase8_record_digest_delivery` (deduped daily_digest notification per IST day with PII-free body). No pg_cron schedules, provider cost/margin fields or secret literals.
- `digest-handler.ts` and `digest-store-supabase.ts` gate on `digest_enabled` plus `digest_time`, return skipped `not_configured` with zero provider/notification calls when disabled, compute IST yesterday across midnight/year boundaries, send counts-only summaries with honesty notes, and record provider_accepted/not_configured/failed honestly. `daily-digest/index.ts` is a thin cron-only entry with exact env names and pinned supabase-js 2.120.1.
- `backup-export-core.ts`, `backup-store-supabase.ts` and `backup-export-handler.ts` share one upload/list/prune-to-4/email core: private `backups/<UTC>.json` upload, newest 4 kept, upload failure skips pruning, missing email config yields `not_configured` with zero provider calls, base64 attachment capped at 10 MiB before provider call, provider_accepted only sets `accepted`. `weekly-export` returns exact truthful keys; manual `backup-export` enforces OPTIONS 204 preflight, admin/manager auth before body, strict `{action:'manual'}` 64 KiB body, records job_runs under `weekly-export` with trigger `manual`, and returns statuses/run_id only.
- Added rollback-only synthetic `phase8_backup_verification.sql` and 27 zero-dependency tests; targeted verification passes 48/48, full suite `node --test tests/*.test.mjs` passes 1344/1344 and `npm run build` succeeds.

## Task Commits

1. **Task 1: Migration 023 digest/backup RPCs and bucket guard** - `5129926` (feat)
2. **Task 2: Digest and backup handlers/stores and three Edge entries** - `05bc45f` (feat)
3. **Task 3: Verification SQL and zero-dependency tests** - `4e77013` (test)

## Files Created

- `supabase/migrations/023_phase8_digest_backup.sql`
- `supabase/functions/_shared/digest-handler.ts`
- `supabase/functions/_shared/digest-store-supabase.ts`
- `supabase/functions/_shared/backup-export-core.ts`
- `supabase/functions/_shared/backup-store-supabase.ts`
- `supabase/functions/_shared/backup-export-handler.ts`
- `supabase/functions/daily-digest/index.ts`
- `supabase/functions/weekly-export/index.ts`
- `supabase/functions/backup-export/index.ts`
- `supabase/tests/phase8_backup_verification.sql`
- `tests/phase8-digest-backup.test.mjs`

## Decisions Made
- Manual backup uses the `weekly-export` job id with `trigger:'manual'` detail (there is no separate `manual-export` id), validated by `phase8_record_job_run`.
- Backup export orders every table by `id` and excludes the `transcript` column from calls explicitly; verification checks no calls object has a transcript key/value and that excluded tables/markers never appear.
- Backup core merges the just-uploaded object path into the listed copies if eventual listing omits it, so `copies_kept` reflects the new copy while still pruning to newest 4.
- Digest handler maps a sender-returned `not_configured` result to the not_configured delivery status (zero claim of sending), and treats all other non-accepted results as failed with `ok:false, error:'email_failed'`.

## Deviations from Plan
None - plan executed as written. (The Task 2 commit was amended once to include the backup-core merge refinement before Task 3 was committed; no existing files were modified and zero dependencies were added.)

## Issues Encountered
None. Hosted migration 023 apply, hosted `phase8_backup_verification.sql` PASS output, real Resend provider acceptance/developer email delivery, private Storage copy/prune observation and hosted cron runs remain pending for the Plan 08-10 checkpoint.

## User Setup Required
None for this plan. Hosted apply, Edge deployment, Vault/CRON_SECRET and Resend/developer email configuration are handled at Plan 08-10.

## Next Phase Readiness
- Migration 023, shared modules, three Edge entries, verification SQL and tests are committed and green; zero new dependencies and frozen migrations 001-022 untouched.
- Plan 08-10 can apply 023, deploy `daily-digest`, `weekly-export` and `backup-export`, and run `phase8_backup_verification.sql` for the hosted PASS output.

## Self-Check: PASSED
- All 11 created files exist on disk and are committed in `5129926`, `05bc45f`, `4e77013`.
- Targeted tests pass (48/48), full suite passes (1344/1344), and `npm run build` succeeds.

---
*Phase: 08-safety-net-jobs-wallet-billing-reports-alerts*
*Completed: 2026-12-21*

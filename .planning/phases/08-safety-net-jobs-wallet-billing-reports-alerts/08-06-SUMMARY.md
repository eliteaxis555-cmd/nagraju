---
phase: 08-safety-net-jobs-wallet-billing-reports-alerts
plan: 06
subsystem: database
tags: [postgres, plpgsql, supabase, edge-functions, cron, retention, storage, audio-archive]
status: complete

requires:
  - phase: 08-safety-net-jobs-wallet-billing-reports-alerts
    provides: "08-02 migration 018 notifications/dedupe/outbox/schedules; 08-05 migration 021 guard jobs; migrations 001-021 frozen"
provides:
  - "Migration 022: transcript_retention_days, audio_archived_bytes/at, calls_audio_archive_idx, private phase8-call-audio and phase8-weekly-backups buckets, phase8_daily_maintenance and audio archive state/pending/evict/clear/mark RPCs"
  - "Shared retention/archive handlers, stores, pure rules and injected-fetch 25 MiB recording bytes port"
  - "Cron-only daily-maintenance and audio-archive Edge entries"
  - "Rolled-back phase8_retention_verification.sql and zero-dependency phase8-retention-archive.test.mjs"
affects: [08-07, 08-09, 08-10]

actuals:
  tokens: 56544
  tasks: 3
  commits: 3

tech-stack:
  added: []
  patterns:
    - "SECURITY DEFINER plpgsql RPCs with pinned empty search_path and service_role-only execute"
    - "Guarded storage.buckets/storage.objects and cron.job_run_details access via to_regclass + dynamic EXECUTE"
    - "Cron-only Edge entries delegate auth/allowlisting to shared handler modules with injected stores and recording port"
    - "Incremental stream read with hard 25 MiB cap and cancel on overflow"

key-files:
  created:
    - supabase/migrations/022_phase8_retention_archive.sql
    - supabase/functions/_shared/retention-handlers.ts
    - supabase/functions/_shared/retention-store-supabase.ts
    - supabase/functions/_shared/audio-archive-rules.ts
    - supabase/functions/_shared/audio-archive-store-supabase.ts
    - supabase/functions/_shared/sarvam-recording-bytes.ts
    - supabase/functions/_shared/audio-archive-handler.ts
    - supabase/functions/daily-maintenance/index.ts
    - supabase/functions/audio-archive/index.ts
    - supabase/tests/phase8_retention_verification.sql
    - tests/phase8-retention-archive.test.mjs
  modified: []

key-decisions:
  - "Kept the 7/30/90-day purge boundaries strict (<) with 7-day raw payload clearing that preserves webhook rows/idempotency metadata and only nulls non-empty old tool requests"
  - "Guarded cron.job_run_details purge with to_regclass + dynamic EXECUTE, catching insufficient_privilege/undefined_table to zero and adding the deleted count into job_logs_purged"
  - "Split db/storage percentage formulas into secured helper RPCs phase8_db_percent/phase8_storage_percent so rolled-back verification can override them transaction-locally to exercise the 80% alert and transcript retention paths"
  - "Audio archive on_demand returns idle zeros before any provider config read; flagged_only/all require non-blank org/workspace + available port or return 502 provider_not_configured"
  - "Handler evicts oldest unstarred candidates before upload, stops when cap is held by starred audio, enforces 25 MiB cap/10 candidates per run and strips all counts from 502 error responses"

requirements-completed: [JOB-03, JOB-08, PRIV-03, PRIV-06]

coverage:
  - id: D1
    description: "Migration 022 daily maintenance purge/storage/transcript guardrail and audio archive state/pending/evict/clear/mark RPCs with private buckets"
    requirement: "JOB-03"
    verification:
      - kind: unit
        ref: "tests/phase8-retention-archive.test.mjs#migration 022"
        status: pass
    human_judgment: false
  - id: D2
    description: "Daily-maintenance and audio-archive handlers/stores/port and cron-only Edge entries implement auth, on_demand idle, old-unstarred eviction, 25 MiB guard and safe errors"
    requirement: "JOB-08"
    verification:
      - kind: unit
        ref: "tests/phase8-retention-archive.test.mjs#audio-archive handler"
        status: pass
    human_judgment: false
  - id: D3
    description: "Rolled-back verification SQL and zero-dependency tests cover 7/30/90-day purges, 80% alert dedupe, transcript trim guardrail, pending criteria, eviction and mark/clear"
    requirement: "PRIV-06"
    verification:
      - kind: unit
        ref: "node --test tests/phase8-retention-archive.test.mjs tests/phase5-recording-stream.test.mjs"
        status: pass
    human_judgment: false
  - id: D4
    description: "Hosted migration 022 apply, phase8_retention_verification.sql PASS output, private bucket checks and real WAV archive observation"
    verification: []
    human_judgment: true
    rationale: "Requires the hosted Supabase project, deployed Edge entries and Sarvam recording access scheduled for the Plan 08-10 checkpoint"
---

# Phase 08 Plan 06: Retention and Audio Archive Summary

**Free-plan retention/guardrail RPCs, private audio archive with oldest-unstarred eviction and 25 MiB cap, two cron-only Edge entries, rollback verification and 26 zero-dependency tests**

## Performance

- **Duration:** ~12 min
- **Tasks:** 3
- **Files modified:** 11 (all new; zero existing files changed)

## Accomplishments
- Migration `022_phase8_retention_archive.sql` adds `settings.transcript_retention_days`, `calls.audio_archived_bytes`, `calls.audio_archived_at`, `calls_audio_archive_idx`, idempotent private `phase8-call-audio`/`phase8-weekly-backups` buckets and SECURITY DEFINER pinned-search_path service_role-only RPCs for daily maintenance and audio archive state/pending/eviction/clear/mark.
- Daily maintenance clears raw payloads older than 7 days while keeping idempotency rows/metadata, purges job_dispatches 7 days, job_runs 30 days, notifications 90 days (excluding sending) and guarded `cron.job_run_details` 7 days with deleted count in `job_logs_purged`, alerts at 80% DB/storage with IST-day dedupe, and trims up to 500 oldest transcripts only when a positive retention period is set and DB usage is at least 80%.
- Audio archive remains idle in `on_demand`; `flagged_only`/`all` use the migration 022 pending join to `agents.sarvam_app_id`, evict oldest unstarred archived audio first under the cap, never evict starred calls, enforce a 25 MiB per-file streaming cap and process at most 10 pending candidates per run.
- Two cron-only entries (`daily-maintenance`, `audio-archive`) pin `@supabase/supabase-js@2.120.1`, read exact allowed env names (with optional blank `SARVAM_API_KEY` for audio), guard misconfiguration with constant JSON 500, and share constant-time `x-cron-secret` auth via `job-cron-auth`.
- Added rollback-only synthetic verification SQL and 26 zero-dependency tests; targeted verification passes 62/62, full suite `node --test tests/*.test.mjs` passes 1317/1317 and `npm run build` succeeds.

## Task Commits

1. **Task 1: Migration 022 retention/archive RPCs and buckets** - `c4703bd` (feat)
2. **Task 2: Shared handlers/stores/port and cron entries** - `28fa5fa` (feat)
3. **Task 3: Verification SQL and zero-dependency tests** - `1699197` (test)

## Files Created

- `supabase/migrations/022_phase8_retention_archive.sql`
- `supabase/functions/_shared/retention-handlers.ts`
- `supabase/functions/_shared/retention-store-supabase.ts`
- `supabase/functions/_shared/audio-archive-rules.ts`
- `supabase/functions/_shared/audio-archive-store-supabase.ts`
- `supabase/functions/_shared/sarvam-recording-bytes.ts`
- `supabase/functions/_shared/audio-archive-handler.ts`
- `supabase/functions/daily-maintenance/index.ts`
- `supabase/functions/audio-archive/index.ts`
- `supabase/tests/phase8_retention_verification.sql`
- `tests/phase8-retention-archive.test.mjs`

## Decisions Made
- Added secured helper RPCs `phase8_db_percent()` and `phase8_storage_percent()` (pinned search_path, service_role-only) so the 80% thresholds are computed consistently and can be transaction-locally overridden inside the rollback-only verification SQL for deterministic alert/transcript tests.
- Verification SQL includes a guarded synthetic `cron.job_run_details` old/new row attempt with permission-safe fallback to a static guard assertion when the table is absent or unwritable.
- Handler 502 error responses for provider/storage failures carry only `{ok:false,error}` (no counts); unexpected store errors map to 500 `internal_error` with no logs.

## Deviations from Plan
None - plan executed as written. (Helper split noted under Decisions; extra helpers are also pinned SECURITY DEFINER service_role-only.)

## Issues Encountered
None. Hosted migration 022 apply, hosted `phase8_retention_verification.sql` PASS notices, private bucket object checks and real WAV archive observations remain pending for the Plan 08-10 checkpoint.

## User Setup Required
None for this plan. Hosted apply, Edge deployment and real Sarvam recording observation are handled at Plan 08-10.

## Next Phase Readiness
- Migration 022, shared modules, two Edge entries, verification SQL and tests are committed and green; zero new dependencies and frozen migrations 001-021 untouched.
- Plan 08-07 can use the private `phase8-weekly-backups` bucket provisioned in migration 022; Plan 08-10 can apply 022 and run the verification file after deployment.

## Self-Check: PASSED
- All 11 created files exist on disk and are committed in `c4703bd`, `28fa5fa`, `1699197`.
- Targeted tests pass (62/62), full suite passes (1317/1317), and `npm run build` succeeds.

---
*Phase: 08-safety-net-jobs-wallet-billing-reports-alerts*
*Completed: 2026-12-21*

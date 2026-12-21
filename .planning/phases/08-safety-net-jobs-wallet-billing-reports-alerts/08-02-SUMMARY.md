---
phase: 08-safety-net-jobs-wallet-billing-reports-alerts
plan: 02
subsystem: database
tags: [postgres, supabase, migration, pg-cron, pg-net, vault, security-definer, edge-functions, resend, node-test]
requires:
  - phase: 08-safety-net-jobs-wallet-billing-reports-alerts
    plan: 01
    provides: "migration 017 wallet billing, Phase 8 migration ordering and Edge handler conventions"
  - phase: 07-follow-ups-callbacks-transfers
    provides: "frozen migrations 001-016, callback_auto_gate_open, settings column grants, SECURITY DEFINER service_role convention"
provides:
  - "supabase/migrations/018_phase8_jobs_alerts.sql: dispatch/sync framework, job_dispatches, all 13 pg_cron schedules, notification delivery/dedupe columns, PII-free ticket/retry triggers, claim/heartbeat/outbox RPCs"
  - "supabase/functions/_shared/job-cron-auth.ts, resend-email.ts, notification-outbox.ts, heartbeat-handler.ts, heartbeat-store-supabase.ts"
  - "supabase/functions/health/index.ts and heartbeat/index.ts"
  - "supabase/tests/phase8_jobs_verification.sql and tests/phase8-jobs-framework.test.mjs"
affects: [08-03, 08-04, 08-05, 08-06, 08-07, 08-08, 08-09, 08-10]
actuals:
  tokens: 55371
  tasks: 3
  commits: 3
tech-stack:
  added: []
  patterns:
    - "Named pg_cron upserts call a single phase8_dispatch_job helper; pg_net response sync maps safe detail into job_runs"
    - "CRON_SECRET stored encrypted in Supabase Vault (phase8_cron_secret), decrypted only at runtime inside SECURITY DEFINER helpers; no secret in cron commands/tables/repo"
    - "Cron-only Edge auth: 405 with Allow POST for OPTIONS/non-POST before auth, constant-time x-cron-secret compare, 401, no JWT/CORS"
    - "Public GET/HEAD health endpoint (no auth) calling a service-role health-ping RPC; constant JSON 500 misconfigured guard and no-store responses"
    - "Injected-fetch Resend HTTPS sender, injected-store notification outbox with not_configured zero-provider-call semantics and fixed subject labels"
    - "PII-free alert triggers and reclaimable notifications with dedupe keys and per-job IST-hour missed alerts"
key-files:
  created:
    - supabase/migrations/018_phase8_jobs_alerts.sql
    - supabase/functions/_shared/job-cron-auth.ts
    - supabase/functions/_shared/resend-email.ts
    - supabase/functions/_shared/notification-outbox.ts
    - supabase/functions/_shared/heartbeat-handler.ts
    - supabase/functions/_shared/heartbeat-store-supabase.ts
    - supabase/functions/health/index.ts
    - supabase/functions/heartbeat/index.ts
    - supabase/tests/phase8_jobs_verification.sql
    - tests/phase8-jobs-framework.test.mjs
  modified: []
key-decisions:
  - "Migration 018 is paste order 18 after 017_phase8_wallet_billing.sql; frozen migrations 001-017 and existing Phase 3/4/7 entries are untouched (no modifications to package.json, config, CSS or UI)."
  - "CRON_SECRET exists only in Supabase Vault as phase8_cron_secret (plus mirrored Edge secret) and is read at runtime by phase8_cron_secret/phase8_dispatch_job; cron commands contain only job/path/timeout."
  - "All 12 static schedules are named cron.schedule upserts; daily-digest is created/unscheduled dynamically by a settings trigger only when enabled with a time, using IST-to-UTC conversion."
  - "phase8_safe_job_detail is the only path from pg_net response JSON into job_runs.detail; it allows 21 keys with type/enum bounds and maps retry-events processed to retried."
  - "Alert bodies contain constant text/plain job labels/request numbers only; job_failed dedupes per run id and job_missed per job + IST hour."
  - "Health endpoint is public GET/HEAD (JWT off) with constant misconfigured 500; heartbeat is cron-only and returns exact counts only."
patterns-established:
  - "Rollback-only synthetic verification SQL with DO-block dynamic writes and zero bare DDL/DML outside DO blocks"
  - "Zero-dependency TS module tests using injected fetch/client/store/clock and Web Request/Response"
  - "Strict service_role-only SECURITY DEFINER functions with pinned search_path = '' and trigger functions left non-executable"
requirements-completed: [JOB-02, JOB-10, PIPE-12, TICKET-04]
coverage:
  - id: D1
    description: "Migration 018 job dispatch/sync framework, job_dispatches, notifications delivery columns, PII-free triggers and all pg_cron schedules"
    requirement: JOB-10
    verification:
      - kind: unit
        ref: "node --test tests/phase8-jobs-framework.test.mjs"
        status: pass
    human_judgment: true
    rationale: "Static migration contracts pass locally; applying 018, inspecting cron.job, Vault secret setup and running verification SQL against Postgres remain pending the Plan 08-10 checkpoint."
  - id: D2
    description: "Shared cron auth, Resend HTTPS sender, notification outbox, heartbeat store/handler and public health handler"
    requirement: JOB-02
    verification:
      - kind: unit
        ref: "node --test tests/phase8-jobs-framework.test.mjs"
        status: pass
    human_judgment: true
    rationale: "Fake-port runtime tests pass; deployed Edge endpoint reachability and real Resend provider acceptance are observed only at the Plan 08-10 checkpoint."
  - id: D3
    description: "Rolled-back phase8_jobs_verification.sql and zero-dependency framework tests covering schedules/guards/dispatch/sync/claims/outbox/health/heartbeat/entry stability"
    requirement: PIPE-12
    verification:
      - kind: unit
        ref: "node --test tests/phase8-jobs-framework.test.mjs tests/phase3-edge-entries.test.mjs tests/phase4-keep-warm.test.mjs tests/phase7-dispatch-due.test.mjs"
        status: pass
    human_judgment: true
    rationale: "Local zero-dependency tests and existing suites pass; hosted SQL verification and live provider checks remain pending if not yet reported at the checkpoint."
metrics:
  duration: 35min
  completed: 2026-12-21
  status: complete
---

# Phase 8 Plan 02: Safety-Net Jobs, Alerts & Notification Outbox Summary

**Migration 018 job lattice (dispatch/sync/guards/all 13 schedules/Vault cron secret/PII-free triggers) plus cron auth, Resend sender, notification outbox, public health endpoint and hourly heartbeat**

## Performance

- **Duration:** ~35 min
- **Completed:** 2026-12-21
- **Tasks:** 3/3
- **Files created:** 10 (no existing migration, Edge entry/handler, test, package/config or UI file modified)

## Accomplishments

- Added re-runnable `018_phase8_jobs_alerts.sql` (paste order 18 after 017; frozen 001-017 unchanged) with `notifications.delivery_status/dedupe_key/updated_at` + partial unique dedupe index and sent-row backfill, `job_runs.alerted_at` + job/start index, `webhook_events.exhausted_alerted_at`, and service-role-only `job_dispatches` with RLS enabled and all privileges revoked.
- Implemented `phase8_job_guard` for all 13 job ids, `phase8_ist_time_to_cron_expr` (03:00 IST → `30 21 * * *`; 00:00 → `30 18 * * *`; 08:00 → `30 2 * * *`), `phase8_safe_job_detail` allowlist/enum/boolean bounds with `processed` → `retried` mapping, Vault-only `phase8_cron_secret`, no-op-when-unconfigured `phase8_dispatch_job` with timeout clamp and `net.http_post`, and `phase8_sync_job_dispatches` mapping `net._http_response` into `job_runs`.
- Added 12 named static `cron.schedule` upserts (keep-warm, dispatch-due, retry-events, reconcile, lost-call-check, ticket-sla, wallet-guard, capacity-watch, audio-archive, daily-maintenance `30 21 * * *`, weekly-export `30 20 * * 6`, heartbeat) plus dynamic `phase8-daily-digest` scheduling/unscheduling via settings trigger; commands carry job/path/explicit timeout only and never a secret literal.
- Added PII-free ticket alert trigger (estimate_request/complaint only, request number body, dedupe by `ticket_new:<id>`), retry exhaustion trigger and idempotent backfill (`retry_exhausted:<event id>`, tries ≥ 5), `phase8_claim_job_alerts` with failed-row marking and always/conditional/digest missed thresholds deduped per job and IST hour, `phase8_health_ping`, `phase8_heartbeat_cycle`, stale-reset skip-locked `phase8_claim_notifications` (id/kind/ref_id/body only, clamp 1..50) and strict `phase8_finish_notification`.
- Added shared `job-cron-auth.ts`, injected-fetch HTTPS-only `resend-email.ts` (15 s timeout, attachments, honest provider_accepted/not_configured/failed), `notification-outbox.ts` (fixed subject labels, not_configured zero provider calls, per-row failure isolation, counts only), `heartbeat-handler.ts` (heartbeat + public health handlers) and `heartbeat-store-supabase.ts` (allowlisted `settings.alert_email` read and three RPCs).
- Added thin `health/index.ts` (public GET/HEAD, JWT off, env `SUPABASE_URL`/`SUPABASE_SERVICE_ROLE_KEY`) and `heartbeat/index.ts` (cron-only POST, env includes optional Resend names), both pinned `npm:@supabase/supabase-js@2.120.1` with constant JSON 500 misconfigured guards.
- Added rolled-back synthetic `supabase/tests/phase8_jobs_verification.sql` (12 DO-block sections, single begin/rollback) and zero-dependency `tests/phase8-jobs-framework.test.mjs` (18 tests across static contracts and fake-port runtime behavior).

## Task Commits

Each task was committed atomically on `main`:

1. **Task 1: Migration 018 — job dispatch/sync framework, all pg_cron schedules, notification columns and PII-free alert triggers** — `41ecc79` (feat)
2. **Task 2: Shared cron auth, Resend HTTPS sender, notification outbox, health and heartbeat entries** — `a4db9d1` (feat)
3. **Task 3: Rolled-back jobs verification SQL and zero-dependency framework tests** — `75ed0f9` (test)

## Files Created

- `supabase/migrations/018_phase8_jobs_alerts.sql` — Phase 8 job lattice, Vault-backed dispatch, sync into job_runs, 12 static + dynamic digest schedules, PII-free triggers, claim/heartbeat/outbox RPCs.
- `supabase/functions/_shared/job-cron-auth.ts` — cron-only guard (405 Allow POST, 401, constant-time secret, safe 500).
- `supabase/functions/_shared/resend-email.ts` — injected-fetch HTTPS Resend sender with timeout, attachments and safe fixed statuses.
- `supabase/functions/_shared/notification-outbox.ts` — claim/send/finish drain with fixed subject labels and counts-only result.
- `supabase/functions/_shared/heartbeat-handler.ts` — `createHeartbeatHandler` and `createHealthHandler` (public GET/HEAD health behavior is testable here).
- `supabase/functions/_shared/heartbeat-store-supabase.ts` — Supabase RPC/store adapter for heartbeat/outbox.
- `supabase/functions/health/index.ts` — public lightweight health Edge entry.
- `supabase/functions/heartbeat/index.ts` — cron-only hourly heartbeat Edge entry.
- `supabase/tests/phase8_jobs_verification.sql` — NOT A MIGRATION rollback-only verification SQL.
- `tests/phase8-jobs-framework.test.mjs` — 18 zero-dependency tests.

## Decisions Made

- `phase8_claim_job_alerts` counts `failed_alerts`/`missed_alerts` as new alert rows inserted and `alerts_created` as their sum; missed alerts use plain job labels and `job_missed:<job>:<YYYYMMDDHH24>` IST-hour buckets.
- Daily-digest missed detection follows the UI honesty rule: stale when no run in 26 h or, when enabled, after today's IST scheduled time + 2 h with no run at/after today's scheduled time.
- `phase8_health_ping` returns true after a `settings` row lookup; health handler treats missing RPC/error/non-true as 503 unhealthy with no DB text.
- Resend sender treats 2xx JSON object responses as `provider_accepted` (id string or null), malformed/non-2xx/throws/timeouts as fixed `failed`, and blanks as `not_configured` with zero fetch.

## Deviations from Plan

None functional. Health handler behavior lives in the listed shared `heartbeat-handler.ts` module (imported by `health/index.ts`) so it is testable without adding an unlisted file. No existing migration, Edge entry/handler, test, package.json, next.config.mjs, CSS or UI file was modified. An unrelated existing `docs(env)` commit (`8a9b160`) remained untouched on the branch.

## Issues Encountered

- Hosted Postgres migration apply, `cron.job` inspection, Vault secret creation, Edge deployment, real Resend delivery and health endpoint probing are intentionally not claimed here; they remain for the Plan 08-10 blocking checkpoint.
- `supabase/tests/phase8_jobs_verification.sql` was statically validated by tests but is not executed against Postgres in this environment.

## Test / Build Results

- `node --test tests/phase8-jobs-framework.test.mjs` → 18 tests, 18 pass, 0 fail.
- `node --test tests/phase8-jobs-framework.test.mjs tests/phase3-edge-entries.test.mjs tests/phase4-keep-warm.test.mjs tests/phase7-dispatch-due.test.mjs` → 59 tests, 59 pass, 0 fail.
- `node --test tests/*.test.mjs` → 1209 tests, 1209 pass, 0 fail (all existing Phase 1-8 suites remain green).
- `npm run build` → succeeded (Next.js 16.5.3 static export, 16 static pages).

## Next Phase Readiness

- Shared cron auth, Resend sender, notification outbox, health and heartbeat foundations are ready for later Phase 8 plans (report/guard/reconcile/retention/digest/backup handlers).
- ROADMAP.md and STATE.md were intentionally not updated (orchestrator owns tracking).
- Hosted verification and deployment remain pending Plan 08-10; no provider cost/margin fields exist and existing keep-warm/dispatch-due/retry-events entries are unchanged.

## Self-Check: PASSED

- Created files exist: all 10 files confirmed present via filesystem check.
- Commits exist: `41ecc79`, `a4db9d1`, `75ed0f9` confirmed in `git log`.

---
phase: 08-safety-net-jobs-wallet-billing-reports-alerts
plan: 04
subsystem: database
tags: [postgres, supabase, migration, security-definer, edge-functions, cron-jobs, csv-parser, vobiz-cdr, sarvam-analytics, node-test]
requires:
  - phase: 08-safety-net-jobs-wallet-billing-reports-alerts
    plan: 01
    provides: "migration 017 wallet billing and Phase 8 migration ordering"
  - phase: 08-safety-net-jobs-wallet-billing-reports-alerts
    plan: 02
    provides: "migration 018 job lattice, cron auth, Resend sender, notification outbox and heartbeat patterns"
  - phase: 08-safety-net-jobs-wallet-billing-reports-alerts
    plan: 03
    provides: "migration 019 report RPCs and phase8_quoted_mismatch_reason helper"
provides:
  - "supabase/migrations/020_phase8_pipeline_jobs.sql: missed-call source table/index, reconciled-result marker RPC, quote mismatch backfill RPC and idempotent lost-call ingest RPC"
  - "supabase/functions/_shared/reconcile-rules.ts, reconcile-sarvam.ts, reconcile-store-supabase.ts, reconcile-handler.ts and reconcile/index.ts"
  - "supabase/functions/_shared/lost-call-rules.ts, vobiz-cdr.ts, lost-call-store-supabase.ts, lost-call-handler.ts, lost-call-check/index.ts and lost-call-import/index.ts"
  - "supabase/tests/phase8_pipeline_verification.sql and tests/phase8-pipeline-jobs.test.mjs"
affects: [08-05, 08-06, 08-07, 08-08, 08-09, 08-10]
actuals:
  tokens: 67255
  tasks: 3
  commits: 3
tech-stack:
  added: []
  patterns:
    - "Service-role-only SECURITY DEFINER RPCs pinned to search_path='' with marker webhook_events row + apply_inbound_result inside one subtransaction so failures roll back the marker"
    - "Cron-only Edge entries using constant-time x-cron-secret, 405 on OPTIONS/non-POST, and honest {provider_configured:false} with zero provider calls when config/keys are blank"
    - "Cron reconcile job draining notification outbox, claiming alerts, running quote backfill, backfilling missing Sarvam interactions via normaliseInboundPayload and retrying <=200 failed deliveries"
    - "Browser admin/manager CSV fallback upload with 32 MiB raw JSON cap, 5 MiB decoded UTF-8 csv_text cap, strict {csv_text} body, RFC 4180 parsing, source-key dedupe and counts-only responses"
    - "Injected-fetch Vobiz CDR client with 15s AbortController timeout, single GET per page, allowlisted record extraction and fixed safe error categories"
    - "Zero-dependency node:test fake-port/fake-fetch tests and rollback-only DO-block verification SQL"
key-files:
  created:
    - supabase/migrations/020_phase8_pipeline_jobs.sql
    - supabase/tests/phase8_pipeline_verification.sql
    - supabase/functions/_shared/reconcile-rules.ts
    - supabase/functions/_shared/reconcile-sarvam.ts
    - supabase/functions/_shared/reconcile-store-supabase.ts
    - supabase/functions/_shared/reconcile-handler.ts
    - supabase/functions/reconcile/index.ts
    - supabase/functions/_shared/lost-call-rules.ts
    - supabase/functions/_shared/vobiz-cdr.ts
    - supabase/functions/_shared/lost-call-store-supabase.ts
    - supabase/functions/_shared/lost-call-handler.ts
    - supabase/functions/lost-call-check/index.ts
    - supabase/functions/lost-call-import/index.ts
    - tests/phase8-pipeline-jobs.test.mjs
  modified: []
key-decisions:
  - "Migration 020 is paste order 20 after 019_phase8_reports.sql; frozen migrations 001-019, existing Edge entries/handlers/tests, package.json, next.config.mjs and UI files are untouched; zero new dependencies."
  - "phase8_apply_reconciled_result commits only a minimal non-PII marker webhook_events row (source='sarvam_reconcile', payload={\"reconciled\":true}) together with apply_inbound_result; any failure rolls back the marker so committed markers are processed only and never retry-events failed/stale candidates."
  - "phase8_lost_call_ingest matches existing calls by exact phone_e164 and started_at within +-120 seconds without touching calls; do_not_call contacts record a null-followup source row and never inflate missed/followup created counts; audit rows carry only source and booleans."
  - "lost-call-rules generates a deterministic fallback source_key (phone + started_at + normalized business number) when the provider uuid is missing; CSV rows over 5000 data rows are rejected as invalid_file before RPC."
  - "reconcile handler makes zero Sarvam calls when org/workspace/deployment/app_id/API key is missing or blank, and counts backfilled only on ok processed RPC responses; per-interaction apply/mapping failures do not abort the batch."
  - "lost-call-import caps raw JSON at 32 MiB and decoded UTF-8 csv_text at 5 MiB with 413 too_large before any store read, and returns counts only (no CSV, phone, filename or provider auth)."
  - "Sarvam scheduling deliveries list query parameter names (status/from/to/limit) and Vobiz CDR/CSV provider response shapes remain provider-unverified until the Plan 08-10 checkpoint; missing configuration paths are kept honest with zero provider calls."
patterns-established:
  - "Marker-webhook idempotency: subtransaction insert + apply + catch-and-rollback prevents failed markers polluting retry-events"
  - "Provider-safe reconcile port over shared sarvamRequest with allowlisted interaction extraction and bounded retry batches"
  - "Pure RFC 4180 CSV parser with Vobiz alias map, E.164 normalization, destination/direction filtering and duplicate source-key detection"
  - "Injected-fetch provider clients with AbortController timeout and fixed safe error categories; handlers never log PII/tokens/raw bodies"
requirements-completed: [PIPE-13, PIPE-14, PIPE-15]
coverage:
  - id: D1
    description: "Migration 020 missed-call source table/index, reconciled-result marker RPC, quote mismatch backfill RPC and idempotent lost-call ingest RPC"
    requirement: PIPE-15
    verification:
      - kind: unit
        ref: "node --test tests/phase8-pipeline-jobs.test.mjs"
        status: pass
    human_judgment: true
    rationale: "Static migration contracts and zero-dependency tests pass locally; hosted migration apply and phase8_pipeline_verification.sql execution remain pending the Plan 08-10 checkpoint."
  - id: D2
    description: "Reconcile shared modules and cron entry: job bookkeeping/outbox drain/quote backfill, Sarvam 24h backfill, failed delivery retry bounded to 200, zero provider calls when unconfigured"
    requirement: PIPE-13
    verification:
      - kind: unit
        ref: "node --test tests/phase8-pipeline-jobs.test.mjs"
        status: pass
    human_judgment: true
    rationale: "Fake store/analytics handler tests and fake fetch port tests pass; real Sarvam analytics/deliveries responses remain pending the Plan 08-10 checkpoint."
  - id: D3
    description: "Lost-call rules, Vobiz CDR client, cron lost-call-check and admin/manager lost-call-import CSV fallback with caps, roles and counts-only responses"
    requirement: PIPE-14
    verification:
      - kind: unit
        ref: "node --test tests/phase8-pipeline-jobs.test.mjs"
        status: pass
    human_judgment: true
    rationale: "Pure parser/client/handler tests pass; live Vobiz CDR and weekly CSV provider observations remain pending the Plan 08-10 checkpoint."
metrics:
  duration: 35min
  completed: 2026-12-21
  status: complete
---

# Phase 8 Plan 04: Pipeline Safety-Net Jobs Summary

**Migration 020 pipeline RPCs, cron reconcile backfill/retry, hourly Vobiz lost-call check and admin/manager CSV fallback upload with audited idempotent missed-call follow-ups**

## Performance

- **Duration:** ~35 min
- **Completed:** 2026-12-21
- **Tasks:** 3/3
- **Files created:** 14 (no existing migration, Edge entry/handler, test, package/config or UI file modified)

## Accomplishments

- Added re-runnable `supabase/migrations/020_phase8_pipeline_jobs.sql` (paste order 20 after 019; frozen 001-019 unchanged) with `phase8_missed_call_sources` (PK source/source_key, followup FK on delete set null, RLS enabled, privileges revoked from public/anon/authenticated), `calls_phone_started_idx`, and three SECURITY DEFINER `search_path=''` service-role-only functions:
  - `phase8_apply_reconciled_result(text, jsonb)` inserts the non-PII `sarvam_reconcile` marker with payload `{"reconciled":true}`, calls `apply_inbound_result` in one subtransaction, returns `{ok:true, processed:true}`, returns `{ok:true, skipped:true}` for an already processed marker, and rolls the marker back returning `{ok:false, error:'apply_failed'}` on apply failure.
  - `phase8_quote_mismatch_backfill(int, int)` clamps limit 1..500 / days 1..365 and appends `quoted_mismatch` + flags only calls where `phase8_quoted_mismatch_reason` is non-null without touching already flagged rows.
  - `phase8_lost_call_ingest(text, jsonb)` validates source/array/5000-row bound, E.164 phone/start/source_key rows, matches calls by phone + +-120s window without overwriting, resolves/creates contacts, honours `do_not_call`, creates scheduled/manual `missed_call` follow-ups with constant notes, writes PII-free audit rows (source/booleans only), and returns exact counts.
- Added shared reconcile modules and `reconcile` cron entry: `reconcile-rules.ts` maps allowlisted inbound Sarvam analytics fields to the webhook-shaped payload; `reconcile-sarvam.ts` uses shared `sarvamRequest` for analytics interactions last 24h, failed deliveries list and bounded <=200 retry POST; `reconcile-store-supabase.ts` reads allowlisted settings/agents/rates/catalog/contact/calls and wraps the RPCs with no direct writes; `reconcile-handler.ts` guards cron auth, best-effort syncs/claims alerts, drains outbox, runs quote backfill, returns honest `provider_configured:false` with zero provider calls when unconfigured (including blank `agents.sarvam_app_id`), and otherwise backfills missing interactions and retries deliveries with counts-only responses and fixed 502/500 safe errors.
- Added shared lost-call modules and entries: `lost-call-rules.ts` (RFC 4180 CSV parser, Vobiz header alias map, E.164/business-number/direction filtering, deterministic fallback source keys, duplicate detection, max 5000 rows, count shapers); `vobiz-cdr.ts` (exact `https://api.vobiz.ai/api/v1/Account/{auth_id}/cdr` GET, X-Auth-ID/X-Auth-Token headers, query from/to/call_direction/limit/page, 15s AbortController timeout, allowlisted record extraction, safe fixed error categories); `lost-call-store-supabase.ts` and `lost-call-handler.ts` (cron check with 5-page/100-limit bound and unconfigured honesty; admin/manager import with 32 MiB raw JSON cap, 5 MiB decoded UTF-8 csv_text cap, strict `{csv_text}` body, OPTIONS/405/role gating and counts-only responses).
- Added rolled-back synthetic `supabase/tests/phase8_pipeline_verification.sql` (single begin/rollback, DO blocks/dynamic EXECUTE only, zero leftovers) covering grants/RLS/index, all function security, marker/apply idempotency/failure rollback/retry-events coexistence, quote backfill reason/clamp/no-ref lag, and lost-call ingest validation/matching/duplicates/do_not_call/audit/notification hygiene; plus zero-dependency `tests/phase8-pipeline-jobs.test.mjs` (23 tests).
- Verified the full suite remains green and static export builds. No existing tests or Edge entries were modified; existing retry-events/webhook behavior is unchanged because committed `sarvam_reconcile` markers are always state `processed`.

## Task Commits

Commits on `main` for this plan (the environment auto-committed intermediate edits as the first two commits; final hardening was committed with exact-path `git add` + `git commit --only`):

1. **Tasks 1-3 initial implementation** — `2378a9c` (`feat(08): add reconcile and lost-call safety-net jobs, migration 020 and tests`)
2. **Verification/test refinements** — `867e357` (`test(08): refine pipeline verification SQL and job edge tests`)
3. **Migration/RPC validation hardening and verification checks** — `996d908` (`fix(08-04): harden pipeline RPC validation and verification checks`)

## Files Created

- `supabase/migrations/020_phase8_pipeline_jobs.sql` — Phase 8 pipeline safety-net schema and RPCs.
- `supabase/functions/_shared/reconcile-rules.ts` — pure analytics-interaction to inbound-payload mapping rules.
- `supabase/functions/_shared/reconcile-sarvam.ts` — Sarvam analytics/deliveries port over shared `sarvamRequest`.
- `supabase/functions/_shared/reconcile-store-supabase.ts` — injected-client reconcile store adapter (RPCs + allowlisted reads).
- `supabase/functions/_shared/reconcile-handler.ts` — `createReconcileHandler` cron pipeline.
- `supabase/functions/reconcile/index.ts` — thin pinned cron entry with exact env names and misconfigured guard.
- `supabase/functions/_shared/lost-call-rules.ts` — pure CSV/Vobiz normalization, alias map, dedupe and count builders.
- `supabase/functions/_shared/vobiz-cdr.ts` — injected-fetch Vobiz CDR page client.
- `supabase/functions/_shared/lost-call-store-supabase.ts` — business_number read and ingest RPC wrapper.
- `supabase/functions/_shared/lost-call-handler.ts` — `createLostCallCheckHandler` and `createLostCallImportHandler`.
- `supabase/functions/lost-call-check/index.ts` — thin pinned cron entry (Vobiz credentials optional).
- `supabase/functions/lost-call-import/index.ts` — thin pinned composable `createClient` entry with OPTIONS-aware misconfigured guard.
- `supabase/tests/phase8_pipeline_verification.sql` — NOT A MIGRATION rollback-only synthetic verification SQL.
- `tests/phase8-pipeline-jobs.test.mjs` — 23 zero-dependency tests.

## Decisions Made

- Reconciliation uses a `sarvam_reconcile` marker row with payload `{"reconciled":true}` and no PII; the marker insert + `apply_inbound_result` execute in one subtransaction so any apply exception rolls the marker back.
- Existing call matching uses exact `phone_e164` with a +-120 second inclusive `started_at` window and never updates calls; `do_not_call` contacts still get a source row with `followup_id null` so re-runs skip them without created counts.
- CSV fallback counts are merged: parser-level invalid/deduplicated rows are added to the RPC counts, while `rows_received` reports the total input data rows (max 5000).
- Unconfigured reconcile/lost-call-check paths make zero provider calls and return `provider_configured:false` with zero counts; missing `agents.sarvam_app_id` is treated as unconfigured just like missing org/workspace/deployment.
- Lost-call-import rejects raw JSON above 32 MiB (including declared content-length) and decoded `csv_text` above 5 MiB with 413 `too_large` before any store access; strict `{csv_text}` body errors return 400 `invalid_payload`.

## Deviations from Plan

None functional. No existing migration, Edge entry/handler, test, `package.json`, `next.config.mjs`, CSS or UI file was modified; zero dependencies were added.

## Issues Encountered

- Hosted Postgres migration 020 apply, `phase8_pipeline_verification.sql` PASS execution, and real Sarvam analytics/deliveries + Vobiz CDR/CSV observations are intentionally not claimed here; they remain for the Plan 08-10 blocking checkpoint.
- Sarvam scheduling deliveries list query parameter names (`status`, `from`, `to`, `limit`) and provider response wrappers are implemented to the documented list/retry contract and need live verification at 08-10.
- Final hardening edits were committed with exact-path `git add` and `git commit --only` (`996d908`); the two preceding commits were auto-created by the environment during implementation.

## Test / Build Results

- `node --test tests/phase8-pipeline-jobs.test.mjs` → 23 tests, 23 pass, 0 fail.
- `node --test tests/phase8-pipeline-jobs.test.mjs tests/phase3-webhook-handler.test.mjs tests/phase3-webhook-store.test.mjs tests/phase7-transfer-sync.test.mjs` → 81 tests, 81 pass, 0 fail.
- `node --test tests/*.test.mjs` → 1251 tests, 1251 pass, 0 fail (all existing Phase 1-8 suites green).
- `npm run build` → succeeded (Next.js 16.5.3 static export, 16 static pages).

## Next Phase Readiness

- Reconcile, lost-call-check and lost-call-import functions and migration 020 are ready for `/reports` safety-net wiring and the Plan 08-10 deployment/verification checkpoint.
- ROADMAP.md and STATE.md were intentionally not updated by this executor (orchestrator owns tracking).

## Self-Check: PASSED

- Created files exist: all 14 files confirmed present via filesystem check.
- Commits exist: `2378a9c`, `867e357`, `996d908` confirmed as ancestors of HEAD.

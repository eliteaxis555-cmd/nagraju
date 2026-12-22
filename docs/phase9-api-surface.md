# Phase 9 API Surface & Hardening Contract

> **Requirement:** API-01 (Edge Function surface across groups with documented authentication), with SEC-03/SEC-04 hardening evidence.
> **Companion artifacts:** `scripts/phase9-api-surface-audit.mjs` (zero-dependency local audit CLI) and `tests/phase9-api-surface.test.mjs` (zero-dependency parity and fail-closed fixture tests).
> **Scope:** This is the operator-facing, local, static contract for the Phase 9 API surface. It audits existing repository source, package pins, browser source and an optional local `out/` build. Hosted, provider and real-phone checks belong to the Phase 9 Plan 09-04 runbook W9 matrix; this document does not claim they ran.

## Scope and fixed constraints

- Static Next.js export (`output: 'export'`, host-neutral). No server runtime is added.
- `package.json` pins exactly four dependencies: `next` 16.5.3, `react` 19.3.1, `react-dom` 19.3.1 and `@supabase/supabase-js` 2.120.1. There are zero devDependencies and zero new packages.
- Migrations `001` through `023` are frozen. Phase 8 owns `017` through `023`; Plan 09-02 adds only the single hardening migration `024` after `023`. This plan creates no migration.
- No UI redesign or `src/` changes are made by this plan. The audit only reads current browser source and the built bundle when present.
- Secrets and environment values are named only, never printed, never stored, and never loaded from an environment file. This document contains no secret values, no real personal data and no instruction to access `.env.local`.

## Method (local only)

Run from the repository root:

```text
node scripts/phase9-api-surface-audit.mjs --json
node --test tests/phase9-api-surface.test.mjs
node --test tests/*.test.mjs
```

The audit CLI imports Node built-ins only. It performs no network request, fetch, database access, hosted credential use, subprocess call or environment-file read, and it prints violation codes and paths only — never file contents or matched secret values. Test-only flags `--root`, `--src-root`, `--out-dir` and `--package-json` point the same checks at temporary fixture trees.

The `--json` output shape is:

```text
{ ok, counts: { total, by_group, by_auth }, functions: [{ name, group, auth, idempotency }],
  violations: [{ code, function?, file?, message }], package_pins_ok, src_files_scanned,
  out_files_scanned, out_checked, out_status, bundle_violations }
```

The CLI exits `0` only when every manifest, function-tree, auth, idempotency-evidence, pinned-import, package-pin, source-env and bundle check passes. A missing `out/` directory is reported as `out_checked: false` with `out_status: "skipped_unverified"` — never as clean — while a present `out/` directory is scanned and must have zero bundle violations.

## Group summary

| Group | Functions | Count |
|---|---|---|
| Admin | `users-admin`, `settings-update`, `staff-update`, `hours-update`, `branches-update`, `catalog-update`, `catalog-import`, `transfer-settings-update`, `transfer-sync`, `agent-modes` | 10 |
| Contacts | `contacts-update`, `contact-block`, `contact-notes`, `contact-erase`, `lead-score-override` | 5 |
| Tickets | `tickets-update` | 1 |
| Follow-ups | `followups-create`, `followups-update`, `followups-call` | 3 |
| Calls | `call-review`, `recording-stream`, `lost-call-import` | 3 |
| Live | `live-call`, `knowledge-publish` | 2 |
| Deployment | `deployment-sync`, `deployment-pause`, `deployment-resume`, `deployment-release` | 4 |
| Wallet | `wallet-summary`, `wallet-topup` | 2 |
| Reports | `report-volume`, `report-intents`, `report-products`, `report-outcomes`, `report-unanswered`, `report-capacity`, `backup-export` | 7 |
| Webhook | `webhook-sarvam` | 1 |
| Cron | `keep-warm`, `dispatch-due`, `retry-events`, `reconcile`, `lost-call-check`, `wallet-guard`, `ticket-sla`, `capacity-watch`, `daily-maintenance`, `audio-archive`, `daily-digest`, `weekly-export`, `heartbeat`, `health` | 14 |
| **Total** | **11 groups** | **52** |

## Authentication model

- **Browser dashboard entries (36):** deployed with Supabase JWT verification disabled (`--no-verify-jwt`). Handler-side verification is authoritative: every dashboard entry's source closure contains `createSupabaseDashboardAuth` / `authenticateDashboardRequest`, verifies the `Authorization: Bearer` user token through Supabase Auth `getUser`, loads an active `profiles` row and enforces a role allowlist before any store call. Browser writes never go directly to tables; they call these Edge RPC handlers, which call service-role RPCs. `OPTIONS` preflight returns 204 CORS headers before auth. Roles per function are in the per-function table below.
- **Cron-only entries (13):** `keep-warm`, `dispatch-due`, `retry-events`, `reconcile`, `lost-call-check`, `wallet-guard`, `ticket-sla`, `capacity-watch`, `daily-maintenance`, `audio-archive`, `daily-digest`, `weekly-export`, `heartbeat`. They authenticate `x-cron-secret` in constant time against Edge secret `CRON_SECRET`; they do not read or check a Supabase JWT. Non-POST methods and `OPTIONS` return 405 JSON with `Allow: POST` and no CORS preflight.
- **Live-call tool (`live-call`, 1):** `x-tool-secret` compared in constant time against Edge secret `TOOL_SECRET` on `/tool-create-ticket` and `/caller-context`; the same entry also keeps the auth-free GET/HEAD `/warm` route used by `keep-warm`.
- **Webhook (`webhook-sarvam`, 1):** raw-body HMAC-SHA256 `Sarvam-Signature` over `"<timestamp>.<raw body>"` with a five-minute `Sarvam-Timestamp` window, using Edge secret `SARVAM_WEBHOOK_SIGNING_SECRET`.
- **Public (`health`, 1):** unauthenticated GET/HEAD only, calling the read-only `phase8_health_ping` RPC with `cache-control: no-store`; it is the public uptime endpoint supporting the Cron monitoring group.

Edge secret/env **names** only (never values): `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SARVAM_API_KEY`, `TOOL_SECRET`, `CRON_SECRET`, `SARVAM_WEBHOOK_SIGNING_SECRET`, `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `DEVELOPER_BACKUP_EMAIL`, `VOBIZ_AUTH_ID`, `VOBIZ_AUTH_TOKEN`, plus the two browser public build names `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`.

## Per-function contract

Every row below matches `API_SURFACE_MANIFEST` in `scripts/phase9-api-surface-audit.mjs` row-for-row.

| Function | Group | Auth model and roles/constraint | Idempotency contract/evidence | Source entry |
|---|---|---|---|---|
| `users-admin` | Admin | dashboard — admin | State-guarded save_user_profile RPC returns changed=false on unchanged repeat and forbids self-change/last-admin; auth create rolls back profile on failure. | `supabase/functions/users-admin/index.ts` |
| `settings-update` | Admin | dashboard — admin, manager | State-guarded update_settings RPC: same-value patch is a no-op changed=false with no DML or audit row. | `supabase/functions/settings-update/index.ts` |
| `staff-update` | Admin | dashboard — admin, manager | save_staff_member RPC diffs allowlisted fields and returns changed=false on a no-op repeat. | `supabase/functions/staff-update/index.ts` |
| `hours-update` | Admin | dashboard — admin, manager | Diff-based save_business_hours/save_holidays replace-set RPCs return changed=false and skip DML/trigger/catalog bump on same-value save. | `supabase/functions/hours-update/index.ts` |
| `branches-update` | Admin | dashboard — admin, manager | save_branch upsert keyed by id/code returns changed=false with no UPDATE or audit/catalog trigger on unchanged repeat. | `supabase/functions/branches-update/index.ts` |
| `catalog-update` | Admin | dashboard — admin, manager | save_catalog_item RPC returns changed=false on unchanged repeat with no audit/catalog_changes row. | `supabase/functions/catalog-update/index.ts` |
| `catalog-import` | Admin | dashboard — admin, manager | import_catalog_items upserts by NULL-safe (category, brand, series) and counts unchanged rows without rewriting them. | `supabase/functions/catalog-import/index.ts` |
| `transfer-settings-update` | Admin | dashboard — admin, manager | update_transfer_settings same-value patch is a no-op changed=false with no audit; audit stores changed field names only. | `supabase/functions/transfer-settings-update/index.ts` |
| `transfer-sync` | Admin | dashboard — admin, manager | apply_transfer_enrichment returns changed=false on identical values and reason=human_override; re-applying analytics is a no-op. | `supabase/functions/transfer-sync/index.ts` |
| `agent-modes` | Admin | dashboard — admin, manager | update_agent_modes RPC no-op changed=false with no audit row when modes are unchanged. | `supabase/functions/agent-modes/index.ts` |
| `contacts-update` | Contacts | dashboard — admin, manager | update_contact RPC returns changed=false with no audit row on unchanged repeat; allowlisted patch only. | `supabase/functions/contacts-update/index.ts` |
| `contact-block` | Contacts | dashboard — admin, manager | set_contact_block state-guarded RPC returns changed=false when already in the requested block state. | `supabase/functions/contact-block/index.ts` |
| `contact-notes` | Contacts | dashboard — admin, manager, agent | State-guarded append-only add_contact_note RPC validates actor and contact before one transactional note + audit insert; repeats append distinct notes by design. | `supabase/functions/contact-notes/index.ts` |
| `contact-erase` | Contacts | dashboard — admin, manager | State-guarded erase_contact RPC runs one transactional delete/anonymise; repeat finds no contact and raises contact_not_found with no second audit. | `supabase/functions/contact-erase/index.ts` |
| `lead-score-override` | Contacts | dashboard — admin, manager | override_lead_score RPC is idempotent: same lock state returns changed=false with no second audit row. | `supabase/functions/lead-score-override/index.ts` |
| `tickets-update` | Tickets | dashboard — admin, manager, agent (assigned-only for agents) | update_ticket state-guarded RPC: same-status/unchanged repeats write no ticket_event or audit row; forward-only transitions enforced. | `supabase/functions/tickets-update/index.ts` |
| `followups-create` | Follow-ups | dashboard — admin, manager, agent | create_followup RPC supersedes older open callbacks (one_open_callback partial unique index) and returns changed/superseded counts. | `supabase/functions/followups-create/index.ts` |
| `followups-update` | Follow-ups | dashboard — admin, manager, agent | update_followup state-guarded RPC returns changed=false with no audit on no-op; invalid states rejected. | `supabase/functions/followups-update/index.ts` |
| `followups-call` | Follow-ups | dashboard — admin, manager, agent | claim_followup_call_now atomic claim RPC rejects repeat claims of a dialing/settled follow-up; one claim per call attempt. | `supabase/functions/followups-call/index.ts` |
| `call-review` | Calls | dashboard — admin, manager, agent | review_call RPC merges human_override and returns changed=false on idempotent repeat with no second audit row. | `supabase/functions/call-review/index.ts` |
| `recording-stream` | Calls | dashboard — admin, manager, agent (GET only) | Read-only GET audio stream: one upstream request per call, no database writes and no stored audio/persistence. | `supabase/functions/recording-stream/index.ts` |
| `lost-call-import` | Calls | dashboard — admin, manager | phase8_lost_call_ingest ingests csv_upload rows deduped by phase8_missed_call_sources (source, source_key); duplicate keys skipped. | `supabase/functions/lost-call-import/index.ts` |
| `live-call` | Live | tool — x-tool-secret tool routes; /warm auth-free GET/HEAD | create_ticket idempotent on tool_requests (interaction_id, tool, args_digest) via apply_ticket_tool returning duplicate=true; caller-context off/lite reads no DB. | `supabase/functions/live-call/index.ts` |
| `knowledge-publish` | Live | dashboard — admin, manager | publish_knowledge_block returns changed=false with no duplicate publication when catalog_version and knowledge_text are identical; staging-test mark is changed=false for identical note. | `supabase/functions/knowledge-publish/index.ts` |
| `deployment-sync` | Deployment | dashboard — admin, manager | Read-only provider status sync recorded as an idempotent sync step through apply_deployment_step; no deployment mutation beyond observed status. | `supabase/functions/deployment-sync/index.ts` |
| `deployment-pause` | Deployment | dashboard — admin, manager | Guarded pause step logs through apply_deployment_step and only updates recorded deployment state on provider success. | `supabase/functions/deployment-pause/index.ts` |
| `deployment-resume` | Deployment | dashboard — admin, manager | Guarded resume step logs through apply_deployment_step and only updates recorded deployment state on provider success. | `supabase/functions/deployment-resume/index.ts` |
| `deployment-release` | Deployment | dashboard — admin, manager | Guarded release/rollback requires confirm, recorded staging test and distinct target version (already_on_version refusal); every step logged via apply_deployment_step. | `supabase/functions/deployment-release/index.ts` |
| `wallet-summary` | Wallet | dashboard — admin, manager, agent, viewer | Read-only wallet_summary RPC computes balance/alerts without writes. | `supabase/functions/wallet-summary/index.ts` |
| `wallet-topup` | Wallet | dashboard — admin | wallet_entries.idempotency_key unique partial index; wallet_topup returns the existing entry on duplicate key with no second insert/audit. | `supabase/functions/wallet-topup/index.ts` |
| `report-volume` | Reports | dashboard — admin, manager, agent, viewer | Read-only report_volume aggregate RPC; deterministic query over date range with no writes. | `supabase/functions/report-volume/index.ts` |
| `report-intents` | Reports | dashboard — admin, manager, agent, viewer | Read-only report_intents aggregate RPC; deterministic query over date range with no writes. | `supabase/functions/report-intents/index.ts` |
| `report-products` | Reports | dashboard — admin, manager, agent, viewer (viewer omits outside_estimates) | Read-only report_products aggregate RPC; deterministic query over date range with no writes. | `supabase/functions/report-products/index.ts` |
| `report-outcomes` | Reports | dashboard — admin, manager, agent, viewer (agent omits cost) | Read-only report_outcomes aggregate RPC; deterministic query over date range with no writes. | `supabase/functions/report-outcomes/index.ts` |
| `report-unanswered` | Reports | dashboard — admin, manager, agent, viewer | Read-only report_unanswered aggregate RPC; deterministic query over date range with no writes. | `supabase/functions/report-unanswered/index.ts` |
| `report-capacity` | Reports | dashboard — admin, manager, viewer (agent denied) | Read-only report_capacity aggregate RPC; deterministic query over date range with no writes. | `supabase/functions/report-capacity/index.ts` |
| `backup-export` | Reports | dashboard — admin, manager | Deterministic phase8_build_backup_export content; upload and prune keep newest MAX_BACKUP_COPIES (4) with no prune on upload failure. | `supabase/functions/backup-export/index.ts` |
| `webhook-sarvam` | Webhook | webhook — Sarvam-Signature HMAC-SHA256 + 5-minute Sarvam-Timestamp | webhook_events unique (source, interaction_id) makes duplicate deliveries return 200 immediately; apply_inbound_result is monotonic and exactly-once per event. | `supabase/functions/webhook-sarvam/index.ts` |
| `keep-warm` | Cron | cron — x-cron-secret vs CRON_SECRET; no supabase-js import | Read-only single GET ping to live-call /warm with timeout; no writes or job state. | `supabase/functions/keep-warm/index.ts` |
| `dispatch-due` | Cron | cron — x-cron-secret vs CRON_SECRET; no Supabase JWT | claim_due_callbacks atomic skip-locked claim plus commit_callback_plan changed guard; only rows changed by this invocation count. | `supabase/functions/dispatch-due/index.ts` |
| `retry-events` | Cron | cron — x-cron-secret vs CRON_SECRET; no Supabase JWT | Failed/stale webhook events reprocessed through the same duplicate-guarded webhook_events/apply_inbound_result path, capped at MAX_EVENT_TRIES (5). | `supabase/functions/retry-events/index.ts` |
| `reconcile` | Cron | cron — x-cron-secret vs CRON_SECRET; no Supabase JWT | Skips interaction ids already present in calls; phase8_apply_reconciled_result applies via apply_inbound_result with event marker; job dispatch sync/claim idempotent. | `supabase/functions/reconcile/index.ts` |
| `lost-call-check` | Cron | cron — x-cron-secret vs CRON_SECRET; no Supabase JWT | phase8_lost_call_ingest dedupes missed-call sources by phase8_missed_call_sources (source, source_key) PK; duplicate keys skipped. | `supabase/functions/lost-call-check/index.ts` |
| `wallet-guard` | Cron | cron — x-cron-secret vs CRON_SECRET; no Supabase JWT | phase8_wallet_guard_cycle raises deduped alerts per job/IST window; gated no-op when thresholds unset. | `supabase/functions/wallet-guard/index.ts` |
| `ticket-sla` | Cron | cron — x-cron-secret vs CRON_SECRET; no Supabase JWT | phase8_ticket_sla_cycle escalates each due ticket once and dedupes alerts; SQL gate closed unless due times set. | `supabase/functions/ticket-sla/index.ts` |
| `capacity-watch` | Cron | cron — x-cron-secret vs CRON_SECRET; no Supabase JWT | phase8_capacity_watch_cycle measures fixed 15-minute window and raises deduped capacity alerts; unconfigured no-op. | `supabase/functions/capacity-watch/index.ts` |
| `daily-maintenance` | Cron | cron — x-cron-secret vs CRON_SECRET; no Supabase JWT | phase8_daily_maintenance deterministic purge/dedupe via job_runs and guarded windows; safe to rerun. | `supabase/functions/daily-maintenance/index.ts` |
| `audio-archive` | Cron | cron — x-cron-secret vs CRON_SECRET; no Supabase JWT | phase8_audio_archive_state/pending/evict/clear/mark with changed flags; cap eviction recomputed per run, already-archived rows skipped. | `supabase/functions/audio-archive/index.ts` |
| `daily-digest` | Cron | cron — x-cron-secret vs CRON_SECRET; no Supabase JWT | phase8_digest_summary computes yesterday IST counts; phase8_record_digest_delivery records one delivery status per day; disabled returns skipped with zero writes. | `supabase/functions/daily-digest/index.ts` |
| `weekly-export` | Cron | cron — x-cron-secret vs CRON_SECRET; no Supabase JWT | Deterministic phase8_build_backup_export content; upload/prune keeps newest MAX_BACKUP_COPIES (4) with no prune on failure. | `supabase/functions/weekly-export/index.ts` |
| `heartbeat` | Cron | cron — x-cron-secret vs CRON_SECRET; no Supabase JWT | phase8_heartbeat_cycle claims job alerts and runs health ping in one transaction; notification claim/finish return changed booleans. | `supabase/functions/heartbeat/index.ts` |
| `health` | Cron | public — GET/HEAD unauthenticated public uptime endpoint | Read-only GET/HEAD health check calling phase8_health_ping; no writes, cache-control no-store. | `supabase/functions/health/index.ts` |

## Section 14 to built surface mapping

The technical plan section 14 list is mapped to the built surface honestly; name adaptations below are documented rather than invented as new endpoints:

- **`contacts-merge`** — not a separate endpoint and no merge screen is promised. Aliases, tags and VIP are maintained through `contacts-update` (spoken names are stored as aliases and never overwrite); `contact-erase` handles deletion requests.
- **`tickets-create` / `ticket-events`** — no separate `tickets-create` endpoint: ticket creation is realized by the `live-call` create-ticket route (`/tool-create-ticket`), the signed `webhook-sarvam` post-call pipeline (`apply_inbound_result`) and `tickets-update` state transitions/events; this plan adds `tickets-update` only in the Tickets group.
- **`export-calls`** — no server CSV endpoint exists. Calls export is realized by report-screen client-side CSV generation, while `backup-export` (manual admin/manager backup in Reports) and `weekly-export` (scheduled Cron) provide the backup exports.
- **`tool-create-ticket` and `caller-context`** — routes on the single `live-call` entry: `POST /tool-create-ticket` and `POST /caller-context`, plus the auth-free GET/HEAD `/warm` route. They are not separate function directories.
- **`report-sla`** — represented by the `ticket-sla` Cron job and SLA fields in `report-outcomes` / related report fields rather than a separate report endpoint.
- **`agent-modes`** — section 14 lists it under Live; the Phase 9 manifest groups it under Admin (10) with roles admin/manager. The endpoint name is unchanged.
- **Phase 7 additions** — `transfer-settings-update` and `transfer-sync` are built entries added for transfer settings and analytics enrichment; they appear in the Admin group.
- **Phase 8 additions** — Wallet: `wallet-summary`, `wallet-topup`; Reports: `report-volume`, `report-intents`, `report-products`, `report-outcomes`, `report-unanswered`, `report-capacity`, `backup-export`; Cron: `reconcile`, `lost-call-check`, `lost-call-import`, `wallet-guard`, `ticket-sla`, `capacity-watch`, `daily-maintenance`, `audio-archive`, `daily-digest`, `weekly-export`, `health`, `heartbeat`. `lost-call-import` is the browser admin/manager fallback upload in Calls; `backup-export` is the browser admin/manager manual backup in Reports; `health` is the public GET/HEAD uptime endpoint supporting Cron monitoring.
- **No group is silently omitted** — all 11 groups (Admin, Contacts, Tickets, Follow-ups, Calls, Live, Deployment, Wallet, Reports, Webhook, Cron) appear with every one of the 52 function directories verified present.

## Idempotency contracts by pattern

- **Unique webhook event key + monotonic apply:** `webhook_events (source, interaction_id)` unique guard makes duplicate deliveries return 200 immediately; `apply_inbound_result` is monotonic and exactly-once per event (`webhook-sarvam`, `retry-events`).
- **Unique tool request key:** `tool_requests (interaction_id, tool, args_digest)` via `apply_ticket_tool` returns `duplicate=true` on repeat (`live-call`).
- **Wallet ledger key:** `wallet_entries.idempotency_key` unique partial index; `wallet_topup` returns the existing entry on duplicate key (`wallet-topup`).
- **Conditional changed=false / state-guarded RPCs:** `update_contact`, `set_contact_block`, `override_lead_score`, `review_call`, `update_ticket`, `save_*`, `update_settings`, `update_agent_modes`, `publish_knowledge_block`, `update_transfer_settings`, `apply_transfer_enrichment`, `update_followup`, `erase_contact`; `add_contact_note` is a state-guarded append-only RPC that intentionally appends distinct notes on repeat.
- **Unique open callback + supersede:** `one_open_callback` partial unique index; `create_followup` supersedes older open callbacks; `claim_followup_call_now` and `claim_due_callbacks` claim atomically.
- **Guarded deployment steps:** `deployment-sync`, `deployment-pause`, `deployment-resume`, `deployment-release` require confirmation/staging/version gates (`already_on_version`) and log every step through `apply_deployment_step`.
- **Read-only paths:** `recording-stream` (on-demand GET, no writes), `wallet-summary`, all six `report-*` aggregate RPCs, `health` GET/HEAD and `keep-warm` single GET ping.
- **Deterministic/pruned backup export:** `backup-export` and `weekly-export` use `phase8_build_backup_export` deterministic output and `MAX_BACKUP_COPIES` (4) pruning with no prune on upload failure.
- **Missed-call source dedupe:** `phase8_missed_call_sources` primary key `(source, source_key)` dedupes `lost-call-check` (`vobiz_cdr`) and `lost-call-import` (`csv_upload`).
- **Job dispatch/sync and deduped alerts:** `phase8_job_guard`, `phase8_dispatch_job`, `phase8_sync_job_dispatches`, `phase8_claim_notifications`/`phase8_finish_notification`, `phase8_wallet_guard_cycle`, `phase8_ticket_sla_cycle`, `phase8_capacity_watch_cycle`, `phase8_heartbeat_cycle`, `phase8_digest_summary`/`phase8_record_digest_delivery`, `phase8_audio_archive_*` changed flags, and `phase8_daily_maintenance` guarded windows.

## Bundle secret sweep and package pin federation

- **Scan roots:** `src/` is always scanned (extensions `.js`, `.mjs`, `.jsx`, `.ts`, `.tsx`, `.json`, `.html`, `.css`, `.txt`). `out/` is scanned only when the local build directory is present; nothing is followed outside the root symlinks.
- **Forbidden literals:** `service_role`, `SUPABASE_SERVICE_ROLE_KEY`, `SARVAM_API_KEY`, `SARVAM_WEBHOOK_SIGNING_SECRET`, `TOOL_SECRET`, `CRON_SECRET`, `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `DEVELOPER_BACKUP_EMAIL`, `VOBIZ_AUTH_ID`, `VOBIZ_AUTH_TOKEN`, `phase8_cron_secret`, `x-tool-secret`, `x-cron-secret`; plus pattern classes `sk_` followed by 10 or more alphanumerics and `whsec_` followed by 10 or more alphanumerics.
- **Allowed public env names:** exactly `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. Any other `NEXT_PUBLIC_*` name is a violation.
- **Sole env reader:** `src/lib/browser-config.mjs` is the only source file allowed to reference `process.env` / `import.meta.env` / `Deno.env`; it may reference only the two allowed public names.
- **Package pin rule:** `package.json` must contain exactly the four pinned dependencies with zero devDependencies and no extra top-level keys. Negative fixtures prove wrong versions, extra dependencies, devDependencies and extra keys fail closed.
- **Bundle result honesty:** scanBundleText returns violation codes only and never echoes matched text. When `out/` is absent the result is `out_checked: false`, `out_status: "skipped_unverified"` — absent `out/` is unverified, never reported as clean without scanning. When `out/` is present the result reports `out_checked: true`, `out_status: "checked"`, the scanned file count and requires zero bundle violations. Local build output is never committed by this plan.
- **No-echo tests:** synthetic fixture strings exercise each forbidden literal class and extra `NEXT_PUBLIC_*` name; tests assert the CLI exits non-zero with `ok: false` and never echoes the synthetic secret in stdout, stderr or assertion messages.

## Runbook handoff for Plan 09-04

- Plan 09-04's W9 matrix and go/no-go checklist reference this document, `scripts/phase9-api-surface-audit.mjs` and `tests/phase9-api-surface.test.mjs` as the local API surface/auth/idempotency/bundle evidence.
- Hosted deployments (`--no-verify-jwt`), provider consoles, real phone calls, hosted browser walkthroughs and hosted secret scans remain operator steps in the Phase 9 runbook. This plan is local static evidence only and does not claim hosted, provider or phone checks ran.
- The operator records the actual `node scripts/phase9-api-surface-audit.mjs --json` output fields (`out_checked`, `out_status`, `src_files_scanned`, `out_files_scanned`, `bundle_violations`) on the runbook; an absent `out/` stays honestly unverified until a local build or hosted step provides a bundle.

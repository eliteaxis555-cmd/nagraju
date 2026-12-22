---
phase: 09-hardening-launch-acceptance-go-live
plan: 01
subsystem: security-api-surface
tags: [api-01, sec-03, sec-04, api-surface, bundle-sweep, idempotency, zero-dependency, node-test]
requires:
  - 07-07
  - 08-01
  - 08-02
  - 08-03
  - 08-04
  - 08-05
  - 08-06
  - 08-07
  - 08-08
  - 08-09
  - 08-10
provides:
  - Zero-dependency Phase 9 API surface/auth/idempotency/bundle-secret audit CLI with 52-function manifest
  - Operator-facing API surface contract covering 11 groups, auth models, idempotency contracts, section-14 mapping and bundle sweep rules
  - Zero-dependency static, docs-parity and fail-closed negative-fixture tests for API-01
affects:
  - 09-04 runbook/go-no-go W9 matrix and checklist (references this audit CLI, doc and tests; hosted/provider/phone checks remain operator steps)
tech-stack:
  added: []
  patterns:
    - Zero-dependency Node ESM audit CLI using node:fs, node:path and node:url only (no network, database, subprocess or env-file reads)
    - Source-closure evidence verification for auth and idempotency markers plus exact pinned npm:@supabase/supabase-js@2.120.1 imports
    - Browser bundle secret sweep over src/ always and out/ when present, returning violation codes without echoing matched text
key-files:
  created:
    - scripts/phase9-api-surface-audit.mjs
    - docs/phase9-api-surface.md
    - tests/phase9-api-surface.test.mjs
  modified: []
key-decisions:
  - Surface manifest fixes 52 functions across 11 groups (Admin 10, Contacts 5, Tickets 1, Follow-ups 3, Calls 3, Live 2, Deployment 4, Wallet 2, Reports 7, Webhook 1, Cron 14) with auth counts 36 dashboard / 13 cron / 1 tool / 1 webhook / 1 public; keep-warm is the explicit no-supabase-import allowlist entry.
  - Evidence markers are verified in each entry's local source closure rather than trusting labels; contact-notes is documented honestly as a state-guarded append-only RPC (repeats append distinct notes by design).
  - Bundle scanner emits opaque codes only (never matched literals/values); absent out/ is reported out_checked:false/out_status:skipped_unverified, never clean.
  - Section-14 mappings document adaptations honestly (contacts-merge via contacts-update; tickets-create/ticket-events via live-call + webhook-sarvam + tickets-update; export-calls via client CSV + backup-export/weekly-export; tool-create-ticket/caller-context routes on live-call; report-sla via ticket-sla/report fields; Phase 7 transfer entries and Phase 8 Wallet/Reports/Cron additions including health).
metrics:
  duration: 28 min
  completed: 2026-12-22
status: complete
actuals:
  tokens: 29574
  tasks: 3
  commits: 3
  plan_head_before: "78a62dd"
  plan_head_after: "8871463"
requirements-completed:
  - API-01
coverage:
  - id: D1
    description: "Zero-dependency audit CLI discovers 52 functions in 11 groups, checks exact auth model source markers, grounded idempotency evidence, pinned npm:@supabase/supabase-js@2.120.1 imports (51 entries; keep-warm allowlisted), docs side of API-01, and emits machine-readable JSON with no secret/file-content printing"
    requirement: "API-01"
    verification:
      - kind: unit
        ref: "node --test tests/phase9-api-surface.test.mjs (18/18 pass)"
        status: pass
      - kind: unit
        ref: "node scripts/phase9-api-surface-audit.mjs --json (exit 0; ok true; 52 functions; 36/13/1/1/1 auth counts)"
        status: pass
    human_judgment: false
  - id: D2
    description: "docs/phase9-api-surface.md documents 11 groups, all 52 functions row-for-row with auth/roles/idempotency/source entry, fixed constraints, section-14 adaptations, idempotency patterns, bundle rules and Plan 09-04 handoff with no secret values, real PII, .env.local access instruction, TBD/TODO or provider/phone pass claims"
    requirement: "API-01"
    verification:
      - kind: unit
        ref: "tests/phase9-api-surface.test.mjs docs parity and hybrid hygiene tests"
        status: pass
    human_judgment: false
  - id: D3
    description: "Package pins, sole env reader src/lib/browser-config.mjs, browser bundle secret sweep over src/ always and out/ when present with honest skipped_unverified status when absent, and fail-closed negative fixtures without echoing synthetic secrets"
    requirement: "SEC-03"
    verification:
      - kind: unit
        ref: "tests/phase9-api-surface.test.mjs negative fixture tests (missing/extra/group/auth/idempotency/evidence/package/bundle/out/env-reader)"
        status: pass
      - kind: unit
        ref: "node scripts/phase9-api-surface-audit.mjs --json (package_pins_ok true; src_files_scanned 51; out_files_scanned 135; out_checked true; bundle_violations [])"
        status: pass
    human_judgment: false
---

# Phase 9 Plan 01: API Surface Hardening Audit Summary

Zero-dependency Phase 9 API surface hardening audit: a local audit CLI with a 52-function/11-group manifest, handler-side auth and source-closure idempotency evidence checks, exact pinned supabase-js/package checks, browser bundle secret sweep with honest out/ status, an operator-facing API surface contract and exhaustive parity/fail-closed tests. No UI, source, package.json, migration or Phase 8 file was modified; no hosted/provider/network action was performed.

## What Shipped

- **`scripts/phase9-api-surface-audit.mjs`** — zero-dependency ESM CLI (`--json`, optional `--root`, `--src-root`, `--out-dir`, `--package-json` for tests only) exporting `API_SURFACE_MANIFEST`, `validateManifest`, `classifyViolations`, `validatePackagePins`, `collectBundleFiles`, `scanBundleText`, `checkSourceEnvReaders`, `collectFunctionEntries`, `readImportedSources` and `auditScope`. Verifies 52 functions across 11 groups, auth counts 36 dashboard / 13 cron / 1 tool / 1 webhook / 1 public, the documented auth markers, non-empty grounded idempotency contracts/evidence in each source closure, the exact pinned import `npm:@supabase/supabase-js@2.120.1` for 51 client-using entries with `keep-warm` explicitly allowlisted, exact four package pins with zero devDependencies, the sole env reader `src/lib/browser-config.mjs` with only the two allowed `NEXT_PUBLIC_*` names, and the bundle sweep over `src/` always and `out/` when present. Violation records/JSON carry codes and paths only, never matched text or secret values. Exit 0 only when all checks pass.
- **`docs/phase9-api-surface.md`** — operator-facing `Phase 9 API Surface & Hardening Contract`: title/API-01 scope, fixed constraints (static export, four pinned packages, zero devDependencies/new packages, frozen migrations 001-023, Phase 8 owns 017-023, Plan 09-02 adds only migration 024, no UI/src changes), local method/JSON shape, 11-group summary, auth model with `--no-verify-jwt` + handler-side Bearer/role authoritative note, env/secret names only, per-function table matching the manifest row-for-row, section-14 mapping for `contacts-merge`, `tickets-create`, `ticket-events`, `export-calls`, `tool-create-ticket`, `caller-context`, `report-sla`, Phase 7/8 additions and `health`, idempotency pattern summary, bundle sweep forbidden literals/patterns/allowed env names/out honesty, and Plan 09-04 runbook handoff. Contains no secret values, real PII, `.env.local` access instruction, TBD/TODO placeholder or hosted/provider/phone pass claims.
- **`tests/phase9-api-surface.test.mjs`** — 18 zero-dependency `node:test` tests covering manifest/group/auth counts, CLI JSON/exact counts/no secret output, pinned import and allowlist checks, repository audit scope, script source purity (Node built-ins only, no network/env-file/console/eval patterns), docs parity and hygiene, package pin drift, all forbidden literal/pattern classes without echo, synthetic src/out bundle fixtures, absent-out `skipped_unverified`, extra `NEXT_PUBLIC_*` name, outside env reader, package devDependency drift, and synthetic manifest function-tree/evidence/auth/idempotency failure modes.

## Verification

- `node --test tests/phase9-api-surface.test.mjs` → **18 tests, 18 pass, 0 fail, 0 skipped**.
- `node --test tests/*.test.mjs` → **1431 tests, 1431 pass, 0 fail, 0 skipped** (includes the 18 new tests plus concurrently committed Phase 9-02/09-03 workspace tests; earlier baseline before this plan was 1407 + concurrent files).
- `node scripts/phase9-api-surface-audit.mjs --json` → exit **0**, `ok: true`, `counts.total: 52`, by_group exact (Admin 10, Contacts 5, Tickets 1, Follow-ups 3, Calls 3, Live 2, Deployment 4, Wallet 2, Reports 7, Webhook 1, Cron 14), by_auth exact (36 dashboard / 13 cron / 1 tool / 1 webhook / 1 public), `package_pins_ok: true`, `src_files_scanned: 51`, `out_files_scanned: 135`, `out_checked: true`, `out_status: "checked"`, `bundle_violations: []`, `violations: []`; no secrets or file contents printed.

## Coverage of Must-Haves

- **Truth 1 (CLI/surface/imports)**: zero-dependency Node built-ins script; scans `supabase/functions/<name>/index.ts` excluding `_shared`; exact 52 functions mapped to 11 groups; fails closed on missing/extra/unclassified/duplicate names via manifest/tree validation; exact pinned `npm:@supabase/supabase-js@2.120.1` required in 51 entries with `keep-warm` as the sole no-import allowlist and unpinned/pre-release occurrences rejected; every manifest record has a non-empty idempotency contract and evidence markers; `health` public GET/HEAD, `lost-call-import` browser fallback in Calls and `backup-export` browser manual backup in Reports documented.
- **Truth 2 (auth/idempotency)**: all 36 dashboard entries source-checked for `authenticateDashboardRequest`/`createSupabaseDashboardAuth`/OPTIONS/role markers; all 13 cron entries for `x-cron-secret`/`CRON_SECRET`/`createJobCronHandler` + `constantTimeEqualString` with no dashboard JWT auth in entry; `live-call` for `x-tool-secret`/`TOOL_SECRET` + `/warm`; `webhook-sarvam` for `Sarvam-Signature`/`Sarvam-Timestamp`/`verifySarvamSignature`/`SARVAM_WEBHOOK_SIGNING_SECRET`; `health` for GET/HEAD + `phase8_health_ping` + no auth requirement; evidence source markers verified in each entry's imported closure for every function (webhook events/apply_inbound_result, tool_requests/apply_ticket_tool, wallet_topup/idempotency_key, changed-false/state-guarded RPCs, callback supersede/claim, deployment guarded steps, read-only reports/stream/health/warm, deterministic/pruned backup export, missed-call source dedupe, job dispatch/sync idempotency).
- **Truth 3 (doc)**: complete 11-group/52-function contract, fixed constraints, auth/roles/cron/tool/webhook/public status, idempotency mechanisms, env/secret names only, honest section-14 adaptations, bundle sweep rule and local commands; no secret values/PII/`.env.local` read instruction/TBD/provider-phone pass claims.
- **Truth 4 (tests)**: imports/exports audit script and runs CLI as child process; all positive repo and negative fixture checks; no-echo assertions; bundle sweep tested both with `out/` absent and synthetic `out/`; docs parity row-for-row; script source purity.

## Deviations from Plan

- **Concurrent workspace commit base**: while this plan executed, other Phase 9 executors committed 09-02/09-03 artifacts in the shared main workspace; HEAD moved from the prompt's `e2f0bcb` to `78a62dd` before our first commit. Our three implementation commits are `0de36bc` (feat script), `d9e0b6d` (docs contract), `8871463` (test file); no other files were staged or modified, and no history rewrite was attempted.
- **`out/` freshness**: a pre-existing local `out/` build directory was present (not rebuilt by this plan). It was scanned as-is: 135 text bundle files, zero forbidden literals/patterns/extra env names (`out_checked: true`, `out_status: "checked"`), and no build output was committed. The CLI still reports `skipped_unverified` honestly when `out/` is absent (covered by negative test). No `npm run build` was required because no stale-build violation occurred.
- **Script wording for scanner hygiene**: the `recording-stream` idempotency text was made `upstream request per call` (and the doc row updated to match) so the audit script itself contains no `fetch` token, keeping the script-purity test strict. The original intent (single read-only upstream request per call, no writes/persistence) is unchanged.
- **Contact-notes honesty**: `add_contact_note` is documented as a state-guarded append-only RPC (actor/contact validation + single transactional note/audit insert; repeats append distinct notes by design) rather than falsely claiming duplicate suppression.

## Deferred / Not Done (per assignment)

- No STATE.md or ROADMAP.md update was performed (explicitly excluded by assignment).
- No hosted/provider/phone action, no `.env.local` access, no migration/UI/source/package.json/Phase 8 file changes, and no build output committed.

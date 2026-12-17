---
phase: 01-day-0-setup-secure-schema-seed-foundation
plan: 01
subsystem: database-and-shared-backend
tags: [postgres, supabase, rls, sql-migrations, sarvam, typescript, node-test, runbook, privacy]

requires: []
provides:
  - "001_extensions_and_types.sql: guarded pgcrypto/pg_cron/pg_net in schema extensions + six section-5 enums"
  - "002_core_identity.sql: profiles, settings (single-row guard), contacts (CALLER-03 + visit_planned/last_event_at) with RLS enabled, anon/authenticated privileges revoked, SECURITY DEFINER helpers with pinned empty search_path"
  - "supabase/functions/_shared/sarvam.ts: sarvamRequest, SarvamError, buildInteractionPath (caller-supplied X-API-Key, 15 s timeout, 2 retries on 429/5xx for safe calls, no create retry, capped Retry-After, PII-safe logging)"
  - "supabase/functions/_shared/log.ts: safeLog, maskPhoneForLog, redactPii (deep phone/transcript redaction)"
  - "docs/runbook-phase1.md: Step 0 region check, paste order, verification slots, Day-0 D-05..D-08 checklist"
  - "supabase/tests/phase1_verification.sql: transaction-wrapped read-only verification snippets for 001-002 objects"
  - "tests/phase1-static.test.mjs: zero-dependency static contract tests"
  - ".gitignore: .env/.env.local/.env.*.local plus node_modules and build output ignored"
affects: [01-02 schema expansion, 01-03 RLS policies, 01-04 seed + runbook + apply checkpoint, phases 2-8 Edge Functions]

actuals:
  tokens: 18139
  tasks: 3
  commits: 3
plan_head_before: 171f1a799437d6b3625057eeaa7893ec7280493b
plan_head_after: ea9435630c7a50068fda53966663d0cfd0fd0487

tech-stack:
  added: []
  patterns:
    - "Numbered, self-contained, re-runnable SQL migration files pasted manually in Supabase SQL Editor (D-01/D-02)"
    - "SECURITY DEFINER SQL helpers with SET search_path = '' and fully-qualified references (public.profiles, auth.uid())"
    - "Enable-RLS-with-no-policy + revoke anon/authenticated privileges as the safe intermediate schema state (D-13)"
    - "Single Sarvam transport module: caller-supplied X-API-Key on every attempt, AbortController timeout, 2 deterministic retries on 429/5xx for safe calls, POST create default single attempt"
    - "safeLog + redactPii structured JSON logging: phone-keyed values masked to last 4, transcript-keyed values redacted, embedded phone-like digit runs scrubbed"
    - "Zero-dependency Node built-in test runner running erasable TypeScript natively (node --test)"

key-files:
  created:
    - supabase/migrations/001_extensions_and_types.sql
    - supabase/migrations/002_core_identity.sql
    - supabase/functions/_shared/sarvam.ts
    - supabase/functions/_shared/log.ts
    - supabase/functions/_shared/sarvam.test.ts
    - tests/phase1-static.test.mjs
    - supabase/tests/phase1_verification.sql
    - docs/runbook-phase1.md
    - .gitignore
  modified: []

key-decisions:
  - "log.ts redacts by key (phone-like keys masked last-4, transcript keys replaced, secret/header keys redacted) and also scrubs phone-like digit runs (>=9 digits) in any string, leaving counts/ids/statuses intact"
  - "sarvam.ts treats non-POST methods as retry-safe; POST defaults to one attempt and requires explicit idempotent: true to get the 3-attempt ceiling; timeouts and network throws are never retried"
  - "429 Retry-After (numeric seconds or HTTP-date) is honoured only when present and parseable and is capped at the caller's timeoutMs; otherwise deterministic exponential backoff 250 ms then 500 ms applies"
  - "Task 2 RED/GREEN cycle ran in the working tree (15 pass/1 fail -> 16 pass) and committed as one task commit because plan-level tdd mode is inactive"
  - "Migration 002 uses fully-qualified public.* references and revokes from public, anon and authenticated; EXECUTE on the two helpers is revoked from public then granted to authenticated, anon and service_role"

patterns-established:
  - "Migration file header states paste order, re-runnability and expected result line"
  - "Runbook keeps user console actions (paste SQL, vendor console steps) separate from agent-written files (D-01)"
  - "Every new migration or static test extends the existing 001/002 series and tests/phase1-static.test.mjs rather than creating parallel files"

requirements-completed: [AGENT-16, PRIV-04, CALLER-03, SEC-03]

coverage:
  - id: D1
    description: "Hardened shared Sarvam transport: caller-supplied X-API-Key on every attempt, 15 s timeout, two deterministic retries on 429/5xx for safe calls, no blind create retry, capped Retry-After, concurrency isolation, typed SarvamError carrying status/category/attempts only"
    requirement: "AGENT-16"
    verification:
      - kind: unit
        ref: "node --test supabase/functions/_shared/sarvam.test.ts (16 tests passing)"
        status: pass
    human_judgment: false
  - id: D2
    description: "Safe logging helper and Sarvam smoke run with no phone numbers, transcripts or key values in log output or errors"
    requirement: "PRIV-04"
    verification:
      - kind: unit
        ref: "supabase/functions/_shared/sarvam.test.ts#sarvam.ts log output never contains the key, a fixture phone number or fixture transcript text"
        status: pass
      - kind: unit
        ref: "supabase/functions/_shared/sarvam.test.ts#behaviour 6: redactPii strips phone-like and transcript-keyed values at any nesting depth while leaving counts, ids and statuses intact"
        status: pass
      - kind: unit
        ref: "supabase/functions/_shared/sarvam.test.ts#behaviour 7: every attempt carries X-API-Key with the caller-supplied key and error/retry logs contain neither key nor fixture PII"
        status: pass
    human_judgment: false
  - id: D3
    description: "Migrations 001-002 SQL files: guarded extensions, six section-5 enums, profiles/settings/contacts with every CALLER-03 field, visit_planned marker and last_event_at, score int default 0 with nullable band, section-5 indexes"
    requirement: "CALLER-03"
    verification:
      - kind: unit
        ref: "tests/phase1-static.test.mjs#migration 001 guards pgcrypto, pg_cron and pg_net in schema extensions and creates all six section-5 enums"
        status: pass
      - kind: unit
        ref: "tests/phase1-static.test.mjs#contacts carries every CALLER-03 field, the D-12 visit_planned marker, score int default 0 and nullable band"
        status: pass
    human_judgment: false
  - id: D4
    description: "RLS enabled on profiles/settings/contacts with anon/authenticated privileges revoked, and SECURITY DEFINER helpers current_profile_role()/is_active_user() with pinned empty search_path and EXECUTE grants"
    requirement: "SEC-03"
    verification:
      - kind: unit
        ref: "tests/phase1-static.test.mjs#migration 002 creates profiles, settings and contacts, enables RLS on each and revokes anon/authenticated privileges"
        status: pass
      - kind: unit
        ref: "tests/phase1-static.test.mjs#both SQL helpers are SECURITY DEFINER with pinned empty search_path and explicit EXECUTE grants"
        status: pass
    human_judgment: false
  - id: D5
    description: "Runbook skeleton (Step 0 region check before paste order, verification slots, Day-0 D-05..D-08 checklist, secret names only), transaction-wrapped verification SQL, static test harness and .gitignore env guard"
    requirement: "SEC-03"
    verification:
      - kind: unit
        ref: "tests/phase1-static.test.mjs#runbook Step 0 region confirmation precedes the paste-order table and names D-06/D-07/D-08 without secret values"
        status: pass
      - kind: unit
        ref: "tests/phase1-static.test.mjs#.gitignore ignores the D-03 local env file plus node_modules and build output"
        status: pass
      - kind: unit
        ref: "tests/phase1-static.test.mjs#verification SQL is transaction-wrapped, read-only, not a migration and covers the 001-002 objects"
        status: pass
    human_judgment: false
  - id: D6
    description: "Hosted Supabase apply of migrations 001-002 and recording of runbook verification-snippet outputs"
    verification: []
    human_judgment: true
    rationale: "No Supabase CLI or DB access in this environment (D-01); the user pastes 001-002 in the SQL Editor and records verification outputs at the Plan 01-04 manual checkpoint. Static tests prove the file contract but not hosted execution."

metrics:
  duration: 12 min
  completed: 2026-12-17
  status: complete
---

# Phase 01 Plan 01: Tracer Slice — Extensions/Core Tables, Shared Sarvam Transport & Safe Logging Summary

**Numbered 001-002 migrations (extensions/enums/profiles/settings/contacts with RLS enabled and grants revoked), hardened shared Sarvam transport (X-API-Key, 15 s timeout, 2 retries, no create retry) with PII-redacting structured logging, runbook skeleton, verification SQL and static Node test harness — 24 tests passing with zero installs.**

## Performance

- **Duration:** 12 min (12m 21s)
- **Started:** 2026-12-17T16:06:55Z
- **Completed:** 2026-12-17T16:19:16Z
- **Tasks:** 3 completed
- **Files created:** 9

## Accomplishments

- Migration `001_extensions_and_types.sql`: `pgcrypto`, `pg_cron`, `pg_net` guarded with `if not exists` in schema `extensions`, plus all six section-5 enums created inside re-runnable `DO` blocks.
- Migration `002_core_identity.sql`: `profiles` (auth.users FK, role default viewer, active default true), `settings` (single-row `id = 1` guard, every section-5 default incl. `start_hook_mode='off'`, `ticket_tool_mode='on'`), `contacts` with every CALLER-03 field plus D-12 `visit_planned` and `last_event_at`, `score int default 0`, nullable `band`, tags GIN and band/score indexes; both `current_profile_role()` and `is_active_user()` are `SECURITY DEFINER` with `SET search_path = ''`, fully-qualified references and EXECUTE grants; RLS enabled on all three tables with `public`/`anon`/`authenticated` privileges revoked (D-13).
- Shared Sarvam transport `supabase/functions/_shared/sarvam.ts` exports `sarvamRequest`, `SarvamError` and `buildInteractionPath`: caller-supplied `X-API-Key` on every attempt, 15 s default AbortController timeout, 3-attempt ceiling with deterministic 250/500 ms backoff on 429/5xx for safe calls, capped `Retry-After` on 429, POST create default single attempt (no blind retry), typed error carrying status/category/attempts only, independent per-invocation state, and all error/retry/timeout logs via `safeLog`/`redactPii`.
- Shared logging helper `supabase/functions/_shared/log.ts` exports `safeLog`, `maskPhoneForLog` and `redactPii`; deep phone-keyed masking (last 4), transcript-keyed redaction and embedded phone-like scrubbing while leaving counts/ids/statuses intact.
- Zero-dependency Node tests: `sarvam.test.ts` covers Task 1 smoke cases plus behaviour 1-7 and Retry-After (16 tests); `tests/phase1-static.test.mjs` asserts the SQL/TS/runbook/gitignore contracts (8 tests). Combined run: 24 pass, 0 fail, exit 0.
- `docs/runbook-phase1.md`: who-does-what banner, Step 0 `ap-south-1` region confirmation and `server_version`/`extversion` recording table before the paste-order table, rows for 001-002 with expected results, verification slots, Day-0 D-05..D-08 checklist (Vobiz KYC starter, Sarvam Pro tier, Vercel Pro vs free-commercial host decision, stored `webhook_id` config + one-time signing secret captured under section-16 secret names) and explicit deferred items.
- `supabase/tests/phase1_verification.sql`: `BEGIN ... ROLLBACK` read-only snippets with expected-output comments for extensions, enums, tables, RLS flags, revoked privileges, contacts shape, helper definitions and the no-profile helper smoke call; explicitly marked NOT a migration.
- `.gitignore` ignores `.env`, `.env.local`, `.env.*.local`, `node_modules/`, `.next/`, `out/`, `dist/`, `build/`.

## Task Commits

Each task was committed atomically:

1. **Task 1: End-to-end foundation slice — extensions/core tables, Sarvam transport and safe logging smoke-run** - `1208a1d` (feat)
2. **Task 2: Harden the shared Sarvam transport contract for later Edge Functions** - `66c9ffd` (feat)
3. **Task 3: Runbook skeleton, verification harness and gitignore guard** - `ea94356` (feat)

**Plan metadata:** committed separately as `docs(01-01): complete tracer slice plan`.

_Note: Task 2 RED (15 pass / 1 fail on Retry-After) and GREEN (16 pass) were run locally before its single task commit because plan-level tdd mode is inactive._

## Files Created/Modified

- `supabase/migrations/001_extensions_and_types.sql` - guarded pgcrypto/pg_cron/pg_net + six section-5 enums
- `supabase/migrations/002_core_identity.sql` - profiles, settings, contacts; indexes; SECURITY DEFINER helpers; RLS + revokes
- `supabase/functions/_shared/sarvam.ts` - shared Sarvam transport (`sarvamRequest`, `SarvamError`, `buildInteractionPath`)
- `supabase/functions/_shared/log.ts` - `safeLog`, `maskPhoneForLog`, `redactPii`
- `supabase/functions/_shared/sarvam.test.ts` - 16 Node tests for transport, retry/timeout policy, redaction and log hygiene
- `tests/phase1-static.test.mjs` - 8 static contract tests over SQL/TS/runbook/gitignore files
- `supabase/tests/phase1_verification.sql` - manual read-only verification snippets for 001-002 objects
- `docs/runbook-phase1.md` - runbook skeleton with Step 0 region check, paste order, verification slots and Day-0 checklist
- `.gitignore` - env-file and build-output guards (SEC-03)

## Decisions Made

- Redaction is key-driven plus value-scrubbing: phone-like keys masked to last 4, transcript/speech keys replaced with `[redacted]`, secret/header keys redacted, and any string containing a >=9-digit phone-like run scrubbed.
- Retry safety is explicit: non-POST methods retry on 429/5xx; POST defaults to `idempotent: false` (one attempt); callers may opt in with `idempotent: true`. Timeouts and network failures are never retried.
- `Retry-After` on 429 is honoured only when present and parseable (numeric seconds or HTTP-date) and capped at `timeoutMs`; otherwise deterministic 250 ms then 500 ms exponential backoff is used.
- Migration helpers use fully-qualified `public.profiles` / `auth.uid()` with `SET search_path = ''`; EXECUTE is revoked from `public` then granted to `authenticated`, `anon` and `service_role`.

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered

None.

## Auth Gates

None - no vendor console, network, CLI or database access was required (D-01).

## User Setup Required

The plan's `user_setup` items (confirm Supabase region `ap-south-1`, record `server_version` and `pg_cron`/`pg_net` `extversion`) are captured as runbook **Step 0** in `docs/runbook-phase1.md`; no separate `01-USER-SETUP.md` was generated (the runbook is the user-facing checklist for this phase and is extended by Plans 01-02..01-04). SQL files are applied later at the Plan 01-04 manual checkpoint.

## Threat Flags

None beyond the plan's `<threat_model>` mitigations (T-1-01 key handling, T-1-02 PII logging, T-1-03 retry policy, T-1-04 RLS/revoked grants are all implemented and test-covered).

## Known Stubs

None. The runbook's blank result fields and "Plans 01-02..01-04 append rows/snippets" notes are intentional skeleton slots per the plan, not unimplemented code paths.

## Next Phase Readiness

- Wave 2 (Plan 01-02) can extend the numbered migration series (003+) and append schema tests to `tests/phase1-static.test.mjs`; 001-002 names (`profiles`, `settings`, `contacts`, enums, helpers) are fixed per the plan.
- Plan 01-03 adds RLS policies/least-privilege grants and the role-simulated profiles/contacts read to `supabase/tests/phase1_verification.sql`.
- Plan 01-04 completes the runbook/Day-0 checklist and the [BLOCKING] manual SQL Editor apply; hosted execution of 001-002 is not yet performed (no DB access here).

---
*Phase: 01-day-0-setup-secure-schema-seed-foundation*
*Completed: 2026-12-17*

## Self-Check: PASSED

- All 9 created files exist on disk (verified via `Test-Path`).
- Task commits `1208a1d`, `66c9ffd`, `ea94356` are reachable ancestors of HEAD (verified via `git merge-base --is-ancestor`).
- `node --test supabase/functions/_shared/sarvam.test.ts` exits 0 (16 pass, 0 fail).
- `node --test tests/phase1-static.test.mjs` exits 0 (8 pass, 0 fail).

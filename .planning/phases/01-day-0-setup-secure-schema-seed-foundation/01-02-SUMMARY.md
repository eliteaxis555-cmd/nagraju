---
phase: 01-day-0-setup-secure-schema-seed-foundation
plan: 02
subsystem: database-schema
tags: [postgres, supabase, sql-migrations, rls, idempotency, unique-indexes, triggers, monotonic-upsert, node-test]

requires:
  - phase: 01-01
    provides: "001 extensions/enums, 002 profiles/settings/contacts (visit_planned, last_event_at), static test harness and verification SQL skeleton"
provides:
  - "003_catalog_and_branches.sql: branches, catalog_items (+ (category, brand) index), catalog_changes, business_hours, holidays, staff_directory, agents, agent_versions, rates; RLS enabled, anon/authenticated privileges revoked, zero INSERTs"
  - "004_operational_tables.sql: tickets (TICKET-01), ticket_events, followups (FOLLOW-03), calls (section 5 + D-12 starred_for_archive/transfer_answered/visit_planned/last_event_at), wallet_entries + security_invoker v_wallet, webhook_events (NOT NULL interaction_id under unique (source, interaction_id)), tool_requests (args_normalised + NOT NULL tool/interaction_id/args_digest), job_runs, notifications, audit_log, contact_notes; RLS enabled, privileges revoked, zero INSERTs"
  - "005_idempotency_and_triggers.sql: one_ticket_per_call_type and one_open_callback partial unique indexes, tool_requests (interaction_id, tool, args_digest) unique guard, enforce_monotonic_last_event_at() BEFORE UPDATE triggers on calls and contacts"
  - "supabase/tests/phase1_verification.sql sections 9-14: rolled-back DO-block proof snippets for duplicate tool_requests, NULL-safe ticket uniqueness, one_open_callback, contacts phone + withheld NULL pair, wallet_entries.call_id and monotonic last_event_at"
  - "tests/phase1-static.test.mjs: extended 003/004/005 and verification-snippet assertions (13 tests passing)"
affects: [01-03 RLS policies and grants, 01-04 seed + runbook + manual apply, phases 3-8 Edge Functions and dashboard reads]

actuals:
  tokens: 15604
  tasks: 3
  commits: 3
plan_head_before: a73d6284c670880530076de510f3a7552eb2c59d
plan_head_after: bab0efedb6fb4481cc7e6de238099a3cdaefc727

tech-stack:
  added: []
  patterns:
    - "Every new table/index guarded with IF NOT EXISTS; views use CREATE OR REPLACE VIEW; triggers dropped IF EXISTS before CREATE TRIGGER (D-02 re-runnable migrations)"
    - "Enable RLS + REVOKE ALL from public/anon/authenticated as the safe intermediate schema state until Plan 01-03 adds policies and least-privilege grants (D-13)"
    - "NULL-safe uniqueness: partial unique indexes where NULL keys are legitimate; NOT NULL declared on every key column of composite unique guards"
    - "Row-keep monotonic guard: BEFORE UPDATE trigger returns OLD + RAISE NOTICE when NEW.last_event_at < OLD.last_event_at"
    - "Rolled-back verification proof snippets written as DO blocks with dynamic EXECUTE so the file keeps no bare DML lines while proving duplicate rejection"

key-files:
  created:
    - supabase/migrations/003_catalog_and_branches.sql
    - supabase/migrations/004_operational_tables.sql
    - supabase/migrations/005_idempotency_and_triggers.sql
  modified:
    - tests/phase1-static.test.mjs
    - supabase/tests/phase1_verification.sql

key-decisions:
  - "Migration 003 keeps price_unit nullable with no default, seeds no rows, and leaves business_hours/holidays/staff_directory/rates empty (D-09/D-10/D-11); rates carries the client rate only, no provider cost or margin columns"
  - "calls carries the D-12 storage columns explicitly: starred_for_archive boolean not null default false, transfer_answered nullable boolean (unknown until answered/Phase 3 analytics), visit_planned boolean not null default false, last_event_at timestamptz"
  - "webhook_events.interaction_id and tool_requests.tool/interaction_id/args_digest are declared NOT NULL in 004 so no NULL can defeat the 005 composite unique guards; 005 documents these declarations without redeclaring them"
  - "v_wallet is CREATE OR REPLACE VIEW public.v_wallet WITH (security_invoker = true) summing wallet_entries; all privileges revoked from public/anon/authenticated until Plan 01-03 grants authenticated SELECT"
  - "Monotonic guard implementation shape is row-keep: enforce_monotonic_last_event_at() raises a NOTICE and returns OLD when NEW.last_event_at < OLD.last_event_at, so a stale event write is neutralised as a whole on both calls and contacts"
  - "Verification snippets 9-14 use DO blocks with dynamic EXECUTE and exception handlers so every duplicate probe rolls back inside the transaction and the file keeps no bare DDL/DML lines (preserving the 01-01 static assertion)"

patterns-established:
  - "Migration headers state paste order, D-decisions honoured, re-runnability and expected SQL Editor result"
  - "Each plan task extends the existing numbered migration series, the single tests/phase1-static.test.mjs file and appends sections to supabase/tests/phase1_verification.sql before the final rollback"
  - "Partial unique indexes stay NULL-safe by construction; composite unique guards pair with NOT NULL key columns; monotonic triggers use RAISE NOTICE + RETURN OLD"

requirements-completed: [TICKET-01, TICKET-10, FOLLOW-03, CALLER-03]

coverage:
  - id: D1
    description: "Migration 003 creates branches, catalog_items with (category, brand) index, catalog_changes, business_hours, holidays, staff_directory, agents, agent_versions and rates with section-5 shape, RLS enabled, anon/authenticated privileges revoked and zero INSERT rows"
    verification:
      - kind: unit
        ref: "tests/phase1-static.test.mjs#migration 003 creates all nine catalog/branch reference tables with section-5 shape, RLS enabled, revoked privileges and zero INSERT rows"
        status: pass
    human_judgment: false
  - id: D2
    description: "Migration 004 creates tickets (TICKET-01 fields), followups (FOLLOW-03 fields), calls (section-5 extracted-answer columns plus D-12 starred_for_archive/transfer_answered/visit_planned/last_event_at)"
    requirement: "TICKET-01"
    verification:
      - kind: unit
        ref: "tests/phase1-static.test.mjs#migration 004 creates tickets, followups and calls with section-5 TICKET-01/FOLLOW-03 fields and D-12 storage columns"
        status: pass
      - kind: unit
        ref: "tests/phase1-static.test.mjs#migration 004 creates wallet/v_wallet, webhook_events, tool_requests and supporting tables with locked-down privileges and zero INSERT rows"
        status: pass
    human_judgment: false
  - id: D3
    description: "Migration 004 creates wallet_entries with unique call_id, security_invoker v_wallet, webhook_events with NOT NULL interaction_id under unique (source, interaction_id), tool_requests with args_normalised and NOT NULL tool/interaction_id/args_digest, and the supporting audit/notification/ticket-event tables with RLS enabled and privileges revoked"
    requirement: "FOLLOW-03"
    verification:
      - kind: unit
        ref: "tests/phase1-static.test.mjs#migration 004 creates wallet/v_wallet, webhook_events, tool_requests and supporting tables with locked-down privileges and zero INSERT rows"
        status: pass
    human_judgment: false
  - id: D4
    description: "Migration 005 defines one_ticket_per_call_type and one_open_callback partial unique indexes, the tool_requests (interaction_id, tool, args_digest) unique guard, and monotonic last_event_at BEFORE UPDATE triggers on calls and contacts"
    requirement: "TICKET-10"
    verification:
      - kind: unit
        ref: "tests/phase1-static.test.mjs#migration 005 defines the NULL-safe idempotency guards, NOT NULL key checks and monotonic last_event_at triggers on calls and contacts"
        status: pass
    human_judgment: false
  - id: D5
    description: "supabase/tests/phase1_verification.sql appends rolled-back proof snippets 9-14 covering duplicate tool_requests, NULL vs non-null source_call_id tickets, second open callback, contacts phone duplicate vs withheld NULL pair, duplicate wallet_entries.call_id and backwards last_event_at updates"
    requirement: "TICKET-10"
    verification:
      - kind: unit
        ref: "tests/phase1-static.test.mjs#verification SQL appends rolled-back proof snippets for every idempotency guard and the monotonic trigger"
        status: pass
    human_judgment: false
  - id: D6
    description: "Hosted Supabase SQL Editor apply of migrations 003-005 and observed output of verification snippets 9-14"
    verification: []
    human_judgment: true
    rationale: "No Supabase CLI or database access in this environment (D-01); the user pastes 003-005 in order and records verification outputs at the Plan 01-04 manual checkpoint. Static tests prove the file contract but not hosted execution."

metrics:
  duration: 6 min
  completed: 2026-12-17
  status: complete
---

# Phase 01 Plan 02: Full Section-5 Schema with D-12 Idempotency Guards Summary

**Migrations 003-005 create the catalog/branch reference tables, the operational ticket/followup/call/wallet/audit tables and the D-12 unique guards plus monotonic last_event_at triggers, with rolled-back verification snippets and 13 static tests passing.**

## Performance

- **Duration:** 6 min (6m 07s)
- **Started:** 2026-12-17T16:32:12Z
- **Completed:** 2026-12-17T16:38:19Z
- **Tasks:** 3 completed
- **Files modified:** 5 (3 created, 2 extended)

## Accomplishments

- Migration `003_catalog_and_branches.sql`: `branches`, `catalog_items` (category check list, price/price_unit nullable/price_approx, pack_sizes, recommended/on_request, needs_confirmation default true, updated_by FK + `(category, brand)` index), `catalog_changes` (before/after jsonb), `business_hours` (day_of_week 0-6 primary key), `holidays`, `staff_directory`, `agents` (sarvam_app_id unique not null), `agent_versions` (unique agent_id+app_version), `rates` (effective_from, client_rate_per_min, increment_sec default 60, gst_pct only) — every create guarded `IF NOT EXISTS`, RLS enabled on all nine tables, public/anon/authenticated privileges revoked, zero INSERT rows.
- Migration `004_operational_tables.sql`: `tickets` with identity `number`, type/priority/status/origin/outcome checks and `(status, priority)` index; `ticket_events`; `followups` with mode check default manual, `attempts >= 0` check, requested_text, adjusted/needs_review, `(status, due_at)` index; `calls` with every section-5 column plus D-12 `starred_for_archive`, nullable `transfer_answered`, `visit_planned`, `last_event_at` and section-5 indexes incl. GIN on variables; `wallet_entries` with unique `call_id` FK and `v_wallet` created `WITH (security_invoker = true)`; `webhook_events` with NOT NULL `interaction_id` under `unique (source, interaction_id)`; `tool_requests` with `args_normalised` and NOT NULL `tool`/`interaction_id`/`args_digest`; `job_runs`, `notifications`, `audit_log`, `contact_notes`; RLS enabled everywhere, privileges revoked including v_wallet, zero INSERT rows, no provider cost/margin columns.
- Migration `005_idempotency_and_triggers.sql`: `one_ticket_per_call_type` partial unique index on tickets (source_call_id, type) WHERE source_call_id IS NOT NULL; `one_open_callback` partial unique index on followups (contact_id) WHERE kind = 'callback' AND status IN ('scheduled','dialing','needs_review'); `tool_requests_idempotency_key` unique index on (interaction_id, tool, args_digest) with the NOT NULL key columns documented in 004; `enforce_monotonic_last_event_at()` returning OLD with a NOTICE for stale `last_event_at`, attached via `calls_monotonic_last_event_at` and `contacts_monotonic_last_event_at` BEFORE UPDATE triggers.
- `supabase/tests/phase1_verification.sql`: appended sections 9-14 inside the existing `BEGIN ... ROLLBACK` transaction — each a DO block with expected-output comment and `PASS:` notices proving duplicate tool_requests rejection, NULL source_call_id ticket pair allowed plus duplicate non-null (source_call_id, type) rejected, second open callback rejected (with NULL-contact residual-risk note), duplicate contacts phone rejected plus two withheld NULL phones allowed, duplicate wallet_entries.call_id rejected, and backwards last_event_at update neutralised on both calls and contacts.
- `tests/phase1-static.test.mjs`: extended from 8 to 13 tests (all 01-01 tests untouched and still passing) asserting the nine 003 tables/RLS/revokes/index/zero INSERTs, 004 tables shapes including TICKET-01/FOLLOW-03/D-12 columns, v_wallet security_invoker + revoke, NOT NULL guard keys, zero INSERTs, 005 guards/trigger definitions and the appended verification snippets.

## Verification

- `node --test tests/phase1-static.test.mjs` — exit 0, **13 pass, 0 fail** (8 prior 01-01 test cases + 5 new 01-02 test cases).
- No database connection attempted (D-01): migrations are static files pasted manually in Supabase SQL Editor in the 003 -> 004 -> 005 order at the Plan 01-04 checkpoint.

## Task Commits

Each task was committed atomically:

1. **Task 1: Catalog, branch and reference tables (migration 003)** - `8962161` (feat)
2. **Task 2: Operational tables — tickets, follow-ups, calls, wallet and audit (migration 004)** - `7132bb5` (feat)
3. **Task 3: Idempotency guards, monotonic triggers and verification snippets (migration 005)** - `bab0efe` (feat)

**Plan metadata:** committed separately as `docs(01-02): complete full schema plan`.

## Files Created/Modified

- `supabase/migrations/003_catalog_and_branches.sql` - nine catalog/branch/reference tables, (category, brand) index, RLS + revokes, no seed rows
- `supabase/migrations/004_operational_tables.sql` - tickets/ticket_events/followups/calls/wallet_entries + v_wallet/webhook_events/tool_requests/job_runs/notifications/audit_log/contact_notes with D-12 columns, guard-key NOT NULLs, RLS + revokes
- `supabase/migrations/005_idempotency_and_triggers.sql` - one_ticket_per_call_type, one_open_callback, tool_requests idempotency guard, monotonic last_event_at trigger function + calls/contacts triggers
- `tests/phase1-static.test.mjs` - 5 new static contract tests covering 003-005 and appended verification snippets (13 total)
- `supabase/tests/phase1_verification.sql` - sections 9-14 rolled-back proof snippets for the idempotency guards and monotonic trigger

## Decisions Made

- Migration 003 keeps `price_unit` nullable with no default and inserts no rows; seed content belongs to Plan 01-04 migration 008 and business_hours/holidays/staff_directory/rates stay empty (D-09/D-10/D-11).
- `calls` stores the D-12 flags explicitly: `starred_for_archive` and `visit_planned` are NOT NULL default false, `transfer_answered` stays nullable because the answer is unknown until the staff button or Phase 3 analytics enrichment, and `last_event_at` carries the monotonic guard timestamp.
- `webhook_events.interaction_id` and `tool_requests.tool`/`interaction_id`/`args_digest` are declared NOT NULL in 004 so no NULL can defeat the composite unique guards; 005 documents (does not redeclare) those declarations, and documents `args_digest` as the always-computed digest of normalised arguments (empty object for empty args; trimmed enum values, normalised E.164 number, stable key order; one shared normaliser in the Phase 4 tool route).
- `v_wallet` is `CREATE OR REPLACE VIEW public.v_wallet WITH (security_invoker = true)` summing `wallet_entries`; privileges are revoked from public/anon/authenticated until Plan 01-03 grants authenticated SELECT.
- Monotonic guard implementation shape is row-keep: the BEFORE UPDATE trigger function raises a NOTICE and returns OLD when NEW.last_event_at < OLD.last_event_at, neutralising stale/out-of-order writes on both calls and contacts (staff edits that leave last_event_at untouched pass through).
- Verification snippets 9-14 use PL/pgSQL DO blocks with dynamic EXECUTE and `exception when unique_violation` handlers so every duplicate probe catches the violation, stays inside the single rolled-back transaction, and preserves the 01-01 static assertion forbidding bare DDL/DML lines.

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered

None.

## Auth Gates

None - no vendor console, network, CLI or database access was required (D-01).

## User Setup Required

None beyond the Phase 1 runbook (`docs/runbook-phase1.md`, finalised in Plan 01-04): migrations 003-005 are pasted in order after 002 at the Plan 01-04 manual SQL Editor checkpoint; verification snippets 9-14 are run manually after paste and never added to the migration paste order.

## Threat Flags

None beyond the plan's `<threat_model>` mitigations (T-1-05 NULL-safe ticket uniqueness + NOT NULL composite guard keys, T-1-06 monotonic triggers, T-1-07 RLS enabled + privileges revoked with zero INSERTs are all implemented and test-covered).

## Known Stubs

None.

## Next Phase Readiness

- Wave 3 (Plan 01-03) can add RLS policies, least-privilege grants and the masked views against all 23 tables from migrations 002-004, including the authenticated SELECT grant on existing security-invoker `v_wallet`.
- Wave 4 (Plan 01-04) can seed branches/catalog/settings into migration 008 (all target columns exist), finalise the runbook paste order 001-008 and run the manual SQL Editor apply plus verification snippets.
- Hosted execution of 003-005 has not been performed here (no DB access, D-01) and remains a manual checkpoint item.

---
*Phase: 01-day-0-setup-secure-schema-seed-foundation*
*Completed: 2026-12-17*

## Self-Check: PASSED

- All 3 created files exist on disk (`supabase/migrations/003_catalog_and_branches.sql`, `004_operational_tables.sql`, `005_idempotency_and_triggers.sql`) and both extended files exist.
- Task commits `8962161`, `7132bb5`, `bab0efe` are reachable ancestors of HEAD.
- `node --test tests/phase1-static.test.mjs` exits 0 (13 pass, 0 fail), including all prior 01-01 tests.

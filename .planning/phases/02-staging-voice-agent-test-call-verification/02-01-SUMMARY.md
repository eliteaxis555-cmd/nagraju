---
phase: 02-staging-voice-agent-test-call-verification
plan: 01
subsystem: agent-knowledge
tags: [sarvam, supabase, postgres, knowledge-block, node-test, erasable-typescript, sql-editor]

requires:
  - phase: 01-day-0-setup-secure-schema-seed-foundation
    provides: "Unconfirmed seed rows (008_seed.sql), branches/catalog_items/settings/business_hours/holidays schema (002/003), read-only SQL verification style"

provides:
  - "Shared confirmed-only knowledge block builder (buildKnowledgeBlock, formatPhoneSpoken) reusable by Phase 6 Publish-to-agent"
  - "Seed-parity staging data example snapshot and read-only SQL Editor export query producing the same JSON shape"
  - "Node v26 native-TS generator CLI (scripts/build-staging-agent.ts, composeKnowledgeOutputs) writing deterministic knowledge-block-v1.md, knowledge-preview.md and knowledge-manifest.json"
  - "Synthetic fixture-only confirmed snapshot and 20-test zero-dependency suite covering AGENT-03/06/07/08/12 gates"

affects: [02-03, phase-06-publish-to-agent, phase-02-regeneration-checkpoint]

actuals:
  tokens: 22593
  tasks: 3
  commits: 5

tech-stack:
  added: []
  patterns:
    - "Confirmed-only gate: active !== false AND needs_confirmation === false for every branch and wire row; non-wire prices additionally need price and non-empty price_unit"
    - "Wire rows never render a price or rupee symbol; a wire price in data is recorded in preview as wire_never_priced"
    - "Erasable TypeScript shared module with zero env reads, Node imports or network, directly importable by Node tests and Deno later"
    - "Deterministic generated outputs (sorted rows, no timestamps) with a manifest recording knowledge_source for byte-identical regeneration parity"
    - "Dataset string sanitiser (trim, collapse whitespace, strip control characters) prevents field newlines becoming instruction lines"
    - "Read-only SQL Editor query (SELECT only, NOT a migration) exports the exact snapshot JSON shape"

key-files:
  created:
    - supabase/functions/_shared/knowledge-block.ts
    - supabase/staging/staging-data.example.json
    - supabase/staging/export-staging-data.sql
    - scripts/build-staging-agent.ts
    - supabase/agent/staging/generated/knowledge-block-v1.md
    - supabase/agent/staging/generated/knowledge-preview.md
    - supabase/agent/staging/generated/knowledge-manifest.json
    - tests/fixtures/staging-data.confirmed-fixture.json
    - tests/phase2-knowledge-block.test.mjs
  modified: []

key-decisions:
  - "Example snapshot stays exactly seed-parity (all 4 branches and 18 catalog rows unconfirmed, every price_unit null, no hours/holidays) so the default generated block is honestly pending; confirmed-row behaviour is proven only with the fixture-only synthetic snapshot."
  - "Preview records omitted branch fields as field-missing and every excluded/price reason (needs_confirmation, inactive, price_unit_missing, price_missing, wire_never_priced)."
  - "Confirmed but unpriced or unit-less switch rows appear only under TEAM WILL CONFIRM by brand/series with never a price; approximate prices render 'around ₹N unit (approximate)'."
  - "Transfer is ON only when settings.transfer_enabled === true AND transfer.enabled === true AND number and hours are non-empty; otherwise TRANSFER_OFF and the never-transfer sentence."
  - "The manifest records knowledge_source so committed-file parity follows the recorded snapshot after a future regeneration rather than pinning the example snapshot."
  - "Parallel execution with plan 02-02 on the same branch: task commits were staged individually and commit counts actuals are the five plan-own commits (hashes below), not a shared branch range."

patterns-established:
  - "Confirmed-only knowledge generation: snapshot JSON -> buildKnowledgeBlock -> block text + preview + manifest"
  - "Fixture-only synthetic test data clearly marked _fixture_only and never referenced as a CLI default"
  - "Read-only SQL Editor export pattern: one SELECT returning jsonb_build_object with coalesce agg arrays"

requirements-completed: [AGENT-03, AGENT-06, AGENT-07, AGENT-08, AGENT-12]

coverage:
  - id: D1
    description: "Confirmed-only knowledge block builder gates branches, switches/prices, wires, hours and transfers; honest pending-client block for the unconfirmed example snapshot"
    requirement: "AGENT-03"
    verification:
      - kind: unit
        ref: "node --test tests/phase2-knowledge-block.test.mjs (20 pass, 0 fail; pending-client + behaviour 1-8 + sanitisation tests)"
        status: pass
    human_judgment: false
  - id: D2
    description: "Seed-parity staging-data.example.json, build-staging-agent CLI and deterministic generated knowledge-block-v1.md / knowledge-preview.md / knowledge-manifest.json"
    requirement: "AGENT-06"
    verification:
      - kind: unit
        ref: "tests/phase2-knowledge-block.test.mjs#committed generated files equal composeKnowledgeOutputs on the snapshot recorded in knowledge-manifest.json"
        status: pass
      - kind: unit
        ref: "tests/phase2-knowledge-block.test.mjs#staging-data.example.json mirrors 008_seed.sql exactly"
        status: pass
    human_judgment: false
  - id: D3
    description: "Read-only SQL Editor export query producing the exact snapshot JSON keys and columns for a real data export"
    requirement: "AGENT-08"
    verification:
      - kind: unit
        ref: "tests/phase2-knowledge-block.test.mjs#export-staging-data.sql is a single read-only SELECT, not a migration, and emits exactly the snapshot keys and columns the generator reads"
        status: pass
    human_judgment: false

duration: "~8 min"
completed: 2026-12-18
status: complete
commits: 5
---

# Phase 2 Plan 01: Confirmed-only Knowledge Block Generator Summary

**Confirmed-only staging knowledge builder flow from SQL snapshot through erasable-TS gate into deterministic block, inclusion/exclusion preview and manifest, proven by 20 local Node tests with honest pending seed output and fixture-only confirmed gates**

## Performance

- **Duration:** ~8 min (first artifact 18:42:20 +05:30 to summary 18:50:40 +05:30)
- **Started:** 2026-12-18T18:42:20+05:30
- **Completed:** 2026-12-18T18:50:40+05:30
- **Tasks:** 3/3
- **Files modified/created:** 9 (all created)
- **Test result:** `node --test tests/phase2-knowledge-block.test.mjs` → 20 tests, 20 pass, 0 fail, exit 0

## Accomplishments
- Shared `supabase/functions/_shared/knowledge-block.ts` with `buildKnowledgeBlock` and `formatPhoneSpoken`: erasable TypeScript only, no env reads/Node imports/network; branch/switch/wire gates, `around ₹N unit (approximate)`, TEAM WILL CONFIRM sub-list, wire no-price rule, day-name hours with closed days/branch hours/holidays, transfer ON/OFF rule, never-guess NOT IN THIS BLOCK rule, field sanitiser and deterministic sorted output.
- `scripts/build-staging-agent.ts` Node v26 native-TS CLI (`composeKnowledgeOutputs` pure helper, guarded main, `--data`/`--out-dir`, non-zero exit for missing/invalid snapshot) generating `knowledge-block-v1.md`, `knowledge-preview.md` and `knowledge-manifest.json` under `supabase/agent/staging/generated/`.
- `supabase/staging/staging-data.example.json` mirrors `008_seed.sql` exactly (4 branches, 18 catalog rows, all unconfirmed, all `price_unit: null`, Zencelo the only `price_approx: true`, empty `business_hours`/`holidays`); the default generated block speaks no seeded branch detail, price, hour or wire brand/note.
- `supabase/staging/export-staging-data.sql` is a single read-only SELECT (`jsonb_build_object`, `coalesce` aggregates, NOT A MIGRATION) returning branches, catalog_items, settings, business_hours and holidays with the exact snapshot keys and columns, plus copy/paste instructions for `supabase/staging/staging-data.json` and the generator command.
- `tests/fixtures/staging-data.confirmed-fixture.json` (`_fixture_only: true`, never a CLI default) plus 20-test suite covering pending warnings, gate parity, CLI error path, deterministic outputs, no secrets/caller PII, eight confirmed-gate behaviours, SQL safety and seed parity.

## Task Commits

Each task was committed atomically (parallel sibling plan 02-02 also committed on the same branch between these):

1. **Task 1: End-to-end confirmed-only knowledge block (tracer)** - `7656133` (feat)
2. **Task 2: Confirmation, unit, approximate-price, wire, hours and transfer gates (fixture-proven, tdd=true)** 
   - RED: `1ba21ca` (test) — fixture + eight behaviour tests, 3 failing
   - GREEN: `bafda46` (feat) — gate implementation, 17/17 passing; generated example files unchanged byte-for-byte
3. **Task 3: Read-only staging export SQL and seed-parity guard** - `b3cff94` (feat)
4. **Extra T-2-02 sanitisation proof (within Task 1 threat mitigation)** - `d01836b` (test) — 20/20 passing

_Note: Task 2 was `tdd="true"` and followed RED → GREEN as separate commits. An extra test commit proves dataset string sanitisation against newline/heading injection (threat T-2-02)._

## Files Created/Modified
- `supabase/functions/_shared/knowledge-block.ts` - Confirmed-only knowledge block builder, preview generator, sanitiser, phone formatting
- `supabase/staging/staging-data.example.json` - Seed-parity snapshot (all rows unconfirmed, no units, no hours)
- `supabase/staging/export-staging-data.sql` - Read-only SQL Editor export query (NOT a migration, SELECT only)
- `scripts/build-staging-agent.ts` - Native-TS generator CLI + `composeKnowledgeOutputs`
- `supabase/agent/staging/generated/knowledge-block-v1.md` - Honest pending-client knowledge text from the example snapshot
- `supabase/agent/staging/generated/knowledge-preview.md` - Inclusion/exclusion preview with reasons and warnings
- `supabase/agent/staging/generated/knowledge-manifest.json` - Deterministic manifest with `knowledge_source`, counts, excluded entries, warnings
- `tests/fixtures/staging-data.confirmed-fixture.json` - Synthetic fixture-only confirmed snapshot (never a CLI default)
- `tests/phase2-knowledge-block.test.mjs` - Zero-dependency `node:test` suite (20 tests)

## Decisions Made
- The default example snapshot stays seed-parity pending, so the committed generated example block is honestly empty/pending with all five warning codes; confirmed-row rendering is exercised only with the clearly marked fixture-only snapshot.
- `knowledge-block-v1.md` keeps wire prices out of all spoken text even when a confirmed wire row carries a price/unit in data; the price is recorded only in the preview as excluded reason `wire_never_priced`.
- Approximate prices include both the `around` word and an `(approximate)` marker; confirmed rows without price or unit go only to the TEAM WILL CONFIRM sub-list by brand/series.
- Transfer ON requires `settings.transfer_enabled === true`, `transfer.enabled === true`, non-empty number and non-empty hours.
- Manifest records `knowledge_source` so committed generated-file parity tests regenerate from the recorded snapshot path (example at plan time; a future post-checkpoint export follows the recorded path).

## Deviations from Plan

None - plan executed as written.

### Notes (not deviations)
- **TDD split:** Task 2 (`tdd="true"`) produced a RED test commit `1ba21ca` (3 failing behaviour assertions) then a GREEN feat commit `bafda46` (17/17 passing). Generated example artifacts stayed byte-identical after the extended gates, so they required no diff.
- **Extra test commit:** `d01836b` adds one test asserting dataset string sanitisation (newline/control-char/heading injection cannot add instruction lines) to prove the threat-model mitigation T-2-02; no production code changed.
- **Parallel execution:** Plan 02-02 committed concurrently on the same branch. Every commit staged only 02-01's exact files; `actuals.commits` counts the five 02-01 commits by hash, not a shared branch range. STATE.md/ROADMAP.md/REQUIREMENTS.md were intentionally not updated (orchestrator owns shared tracking).

## Issues Encountered
None. Both Node native TypeScript imports and the zero-dependency `node --test` runs worked on Node v26.15.0.

## User Setup Required
None for this plan. Later (outside this plan's local scope), the user may paste `supabase/staging/export-staging-data.sql` into Supabase Dashboard → SQL Editor to export real staging rows to `supabase/staging/staging-data.json`; as tested, the example snapshot stays pending until the client confirms branch/catalog rows.

## Next Phase Readiness
- `buildKnowledgeBlock` / `formatPhoneSpoken` exports are stable for Plan 02-03 (agent config/instructions cast/scope) and Phase 6 Publish-to-agent reuse.
- Generator CLI can accept `--data supabase/staging/staging-data.json` with a real export; committed generated files are byte-identical to `composeKnowledgeOutputs` on the manifest-recorded snapshot.
- Committed example outputs contain no unconfirmed branch, price, hours or wire text; all confirmed gates are fixture-proven.

## Self-Check: PASSED
- Files verified present: `supabase/functions/_shared/knowledge-block.ts`, `supabase/staging/staging-data.example.json`, `supabase/staging/export-staging-data.sql`, `scripts/build-staging-agent.ts`, `supabase/agent/staging/generated/knowledge-block-v1.md`, `knowledge-preview.md`, `knowledge-manifest.json`, `tests/fixtures/staging-data.confirmed-fixture.json`, `tests/phase2-knowledge-block.test.mjs`
- Commits verified reachable from HEAD: `7656133`, `1ba21ca`, `bafda46`, `b3cff94`, `d01836b`
- `node --test tests/phase2-knowledge-block.test.mjs` exits 0 with 20 passing, 0 failing

---
*Phase: 02-staging-voice-agent-test-call-verification*
*Completed: 2026-12-18*

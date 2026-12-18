---
phase: 01-day-0-setup-secure-schema-seed-foundation
plan: 04
subsystem: database-seed-and-runbook
tags: [postgres, supabase, sql-migrations, seed, needs-confirmation, runbook, verification-sql, node-test, manual-checkpoint]
requires:
  - phase: 01-01
    provides: "001 extensions/enums, 002 profiles/settings/contacts, verification SQL skeleton, static test harness and runbook skeleton"
  - phase: 01-02
    provides: "003-004 reference/operational tables, 005 idempotency guards and monotonic triggers, verification sections 9-14"
  - phase: 01-03
    provides: "006 RLS policies and least-privilege grants, 007 masked views, verification sections 15-22"
provides:
  - "supabase/migrations/008_seed.sql: 4 branches (head_office, lighting, sanitary_plumbing, jaguar) and 18 catalog rows (6 wires + 12 switches) all needs_confirmation = true, catalog price_unit = null, Zencelo the only price_approx row; one settings id = 1 row with scoring weights/bands JSON; zero rows in business_hours, holidays, staff_directory and rates"
  - "docs/runbook-phase1.md: finalised 001-008 paste order with expected results, Step 2 verification expectations (sections 1-27), completed Day-0 console checklist D-05..D-08 + SEC-06 (incl. Sarvam-side Vobiz wiring), deferred-items list, secret names only, plus the 2026-12-18 honest record of the manual apply checkpoint response and open console items"
  - "supabase/tests/phase1_verification.sql sections 23-27: seed count/flags/price_unit/empty-table verification with documented expected outputs"
  - "tests/phase1-static.test.mjs: seed + runbook static contract assertions (21 tests total passing)"
affects: [Phase 1 verification gates, Phase 2 staging setup (Sarvam tier OPS-07 unresolved), Phase 3 webhook (stored webhook config D-08 unconfirmed), Phase 5 hosting deployment (OPS-06 decision unconfirmed), Phase 6 publish (needs_confirmation gate)]

actuals:
  tokens: 16367
  tasks: 3
  commits: 3
plan_head_before: 5f15fed8ac7e687a230e4f693d15f591545937be
plan_head_after: 0b6da514fba9a1225f4778ce0407f87f9619eb04

tech-stack:
  added: []
  patterns:
    - "Seed idempotency without a natural unique key: NULL-safe NOT EXISTS guard comparing (category, brand, series) with IS NOT DISTINCT FROM, because Finolex, Vijaya and Panasonic carry series NULL; branches use ON CONFLICT (code) DO NOTHING; settings uses ON CONFLICT (id) DO UPDATE SET scoring = EXCLUDED.scoring"
    - "As-read-only seeding: every branch/catalog row carries needs_confirmation = true, every catalog row price_unit = null, unwritten/illegible values stay NULL, Zencelo is the only price_approx = true"
    - "Runbook open-gap recording: every console/query item is either user-reported with its exact status or explicitly OPEN - no value is invented and unmet checkboxes are never ticked"
    - "Verification file remains one BEGIN ... ROLLBACK transaction with expected-output comments and no bare DDL/DML"

key-files:
  created:
    - supabase/migrations/008_seed.sql
  modified:
    - docs/runbook-phase1.md
    - supabase/tests/phase1_verification.sql
    - tests/phase1-static.test.mjs

key-decisions:
  - "008 seeds only section-4 as-read data: all 22 branch/catalog rows needs_confirmation = true, catalog price_unit = null on all 18 rows (branches have no price_unit column), unwritten values stay NULL (head-office phone/address/landmark, Vijaya/Panasonic details, wire prices), Zencelo (220) is the only price_approx row"
  - "Catalog re-paste safety uses a NULL-safe NOT EXISTS guard on (category, brand, series) with IS NOT DISTINCT FROM so Finolex, Vijaya and Panasonic NULL-series rows are not duplicated; branches use ON CONFLICT (code) DO NOTHING; settings uses ON CONFLICT (id) DO UPDATE SET scoring = EXCLUDED.scoring"
  - "Settings is one row id = 1 relying on section-5 defaults with the section-6 scoring weights (45/50/30/20/5/20/15/10/10/10) and bands (70/40/1/0); business_hours, holidays, staff_directory and rates receive zero rows (D-10/D-11)"
  - "The manual apply checkpoint is recorded as user-attested on 2026-12-18 (user reported pasting all Supabase tables and verifying); raw Step 0/verification outputs were not supplied so those cells stay blank and no value is invented"
  - "Sarvam plan tier is user-reported NOT Pro (normal/PAYG, 4 concurrent) - below the >=5-concurrent requirement - so OPS-07 is recorded as an OPEN gap: upgrade to Pro before launch or obtain explicit client acceptance"
  - "Stored webhook config + one-time signing secret capture (D-08), hosting decision (D-07/OPS-06), Sarvam-side Vobiz connection wiring (D-05) and usage alerts (SEC-06) were not reported and are recorded as OPEN items in the runbook Step 3 table"

patterns-established:
  - "Seed migration header comments state D-09/D-10/D-11 and name the four tables that receive no rows"
  - "Runbook records manual-checkpoint responses with a dated Step 3 table: reported vs OPEN per item, never a fabricated value"
  - "Static tests pin seed literals (branch codes, 18 catalog rows, prices, flags, guard shape) and runbook checklist content"

requirements-completed: [SEC-06, PRIV-04]

coverage:
  - id: D1
    description: "Migration 008 seeds 4 branches and 18 catalog rows exactly as written with needs_confirmation = true on all 22 rows, price_unit = null on the 18 catalog rows, Zencelo as the only price_approx row, and one settings id = 1 row carrying the scoring weights/bands JSON; zero rows in business_hours/holidays/staff_directory/rates"
    verification:
      - kind: unit
        ref: "tests/phase1-static.test.mjs#migration 008 seeds 4 branches and 18 catalog rows exactly as written with needs_confirmation true and price_unit null, plus one settings row with scoring (D-09, D-10, D-11)"
        status: pass
      - kind: unit
        ref: "tests/phase1-static.test.mjs#migration 008 preserves the Task 2 seed contract: branch codes, zero empty-table inserts, price literals and NULL-safe catalog guard"
        status: pass
    human_judgment: false
  - id: D2
    description: "Finalised runbook lists 001-008 paste order with expected results, Step 0 region/version first, verification expectations sections 1-27, D-05..D-08 + SEC-06 checklist including Sarvam-side Vobiz wiring, deferred do-not-do items and secret names only; verification SQL appends seed sections 23-27"
    requirement: "SEC-06"
    verification:
      - kind: unit
        ref: "tests/phase1-static.test.mjs#finalised runbook lists paste order 001-008 with Step 0 first, D-05..D-08 + SEC-06 checklist and Sarvam-side Vobiz wiring (secret names only)"
        status: pass
      - kind: unit
        ref: "tests/phase1-static.test.mjs#verification SQL seed section expects branches=4, catalog=18, settings=1, needs_confirmation/price_unit flags and empty tables=0"
        status: pass
      - kind: unit
        ref: "tests/phase1-static.test.mjs#no migration, runbook, verification file or test file contains a secret-assignment-shaped literal"
        status: pass
    human_judgment: false
  - id: D3
    description: "Hosted Supabase SQL Editor apply of migrations 001-008 and run of supabase/tests/phase1_verification.sql sections 1-27, with raw outputs recorded"
    requirement: "PRIV-04"
    verification: []
    human_judgment: true
    rationale: "No Supabase CLI, DB credentials or network access exist in this environment (D-01). The checkpoint was resumed on the user's verbal report (2026-12-18: pasted all tables and verified); raw server_version/extversion values and verification query outputs were never pasted back, so the runbook cells remain blank and the result stays user-attested only."
  - id: D4
    description: "Day-0 console confirmations: Sarvam plan tier Pro or higher (>=5 concurrent, OPS-07), stored webhook config by webhook_id with one-time signing secret captured (D-08), hosting decision Vercel Pro or free-commercial host with Hobby rejected (D-07/OPS-06), Sarvam-side Vobiz connection wiring (D-05) and usage alerts enabled (SEC-06)"
    requirement: "OPS-07"
    verification: []
    human_judgment: true
    rationale: "Console-only actions cannot be observed from the repo. User reported the Sarvam plan is NOT Pro (normal/PAYG, 4 concurrent) and did not report the stored webhook config/secret capture, hosting decision, Vobiz wiring or usage alerts - all are recorded OPEN in docs/runbook-phase1.md Step 3; OPS-06 and OPS-07 remain pending."

metrics:
  duration: 23 min
  completed: 2026-12-18
  status: complete
---

# Phase 01 Plan 04: Section-4 Seed, Final Runbook and Manual Apply Checkpoint Summary

**Migration 008 seeds only the section-4 as-read branches, catalog and settings with every row flagged `needs_confirmation`, the runbook is finalised as the single 001-008 paste-order + Day-0 console document, and the manual SQL Editor checkpoint is recorded as user-attested with console gaps left OPEN (Sarvam tier is PAYG/not Pro - OPS-07).**

## Performance

- **Duration:** 23 min (Tasks 1-2 ~15 min on 2026-12-17; Task 3 continuation on 2026-12-18)
- **Started:** 2026-12-17T17:06:55Z
- **Completed:** 2026-12-18T10:14:04Z
- **Tasks:** 3 completed
- **Files modified:** 4 (1 created, 3 extended)

## Accomplishments

- `supabase/migrations/008_seed.sql`: seeds 4 branches (`head_office`, `lighting`, `sanitary_plumbing`, `jaguar`) with `ON CONFLICT (code) DO NOTHING`, 18 catalog rows (6 wires + 12 switches) with NULL-safe `NOT EXISTS` guards on `(category, brand, series)`, and 1 `settings` row (`id = 1`, `ON CONFLICT (id) DO UPDATE SET scoring = EXCLUDED.scoring`). All 22 branch/catalog rows carry `needs_confirmation = true`; all 18 catalog rows carry `price_unit = null` (branches have no `price_unit` column). Prices are exactly as written (23/36/40/65/85, 27/50/16, 40/105/220-approx) with Zencelo the only `price_approx` row. Unwritten values stay NULL: head-office phone/address/landmark, wire prices, Vijaya and Panasonic details. `settings.scoring` carries the section-6 weights and bands; zero rows are inserted into `business_hours`, `holidays`, `staff_directory` or `rates` (D-09/D-10/D-11).
- `docs/runbook-phase1.md`: finalised single operator document - Step 0 region `ap-south-1`/version check before the paste table, Step 1 paste order 001-008 with per-file expected results (001 and 005 safe to re-paste; 008 idempotent by construction), Step 2 verification expectations for sections 1-27, Day-0 console checklist D-05 (Vobiz KYC/number + Sarvam-side connection wiring, voice application Answer/Hangup URLs, Auth ID/Token into Sarvam, number on both sides, queuing disabled), D-06 (Pro-or-higher, PAYG 4 insufficient), D-07 (Vercel Pro or free-commercial host, Hobby explicitly rejected, host-neutral, no deployment), D-08 (stored webhook config by `webhook_id` + one-time signing secret captured, secret names only), SEC-06 trust-boundary mitigations as owned lines, and deferred do-not-do-in-Phase-1 items.
- `supabase/tests/phase1_verification.sql` sections 23-27: seed count queries (`branches = 4`, `catalog_items = 18`, `settings = 1`), settings scoring weights/bands, `needs_confirmation` false/true counts (`0`/`22`), catalog `price_unit` non-null/null counts (`0`/`18`), and zero-count queries for `business_hours`/`holidays`/`staff_directory`/`rates` - each with expected-output comments, inside the existing `BEGIN ... ROLLBACK` transaction.
- `tests/phase1-static.test.mjs`: extended with seed literal/guard/flag assertions and finalised-runbook assertions; 21 tests total pass (0 fail).

## Manual Apply Checkpoint (Task 3) - user-attested outcome

- **User resume signal (2026-12-18):** "done man i have pasted all the supabase tables and also verified".
- **Recorded in `docs/runbook-phase1.md` Step 3 (dated 2026-12-18):** migrations 001-008 pasted in order and verification run reported passed - recorded as **user-attested only**. Raw `server_version`/`extversion` values and verification query outputs were **not supplied**, so the Step 0 / Step 2 result cells remain blank/pending; no value was invented.
- **Sarvam plan tier:** user-reported **NOT Pro** - "normal"/PAYG (4 concurrent). This is below the >=5-concurrent requirement, so **OPS-07 is an OPEN GAP** (action: upgrade to Sarvam Pro (10 concurrent) or higher before launch, or obtain explicit client acceptance of a lower volume). The D-06 checkbox was not ticked.
- **Not reported / still OPEN:** stored Sarvam webhook config by `webhook_id` + one-time signing secret captured into Edge Function secrets (D-08); hosting decision Vercel Pro vs free-commercial host with Hobby rejected (D-07/OPS-06); Sarvam-side Vobiz connection wiring incl. Vobiz KYC/number (D-05); usage alerts enabled on the client-only Sarvam workspace (SEC-06).
- **Honest status:** Phase 1 is **not fully verified** against the plan's console/acceptance criteria until those confirmations and raw outputs are supplied. Nothing was assumed or waved through, and the runbook marks every item OPEN or reported exactly as stated.

## Verification

- `node --test tests/phase1-static.test.mjs` - exit 0, **21 pass, 0 fail** after Task 3 runbook edits (same 21 tests as after Tasks 1-2).
- No database connection, network call or vendor console access was attempted (D-01).
- Prefix honesty: migrations 001-007, `sarvam.ts`/`log.ts` and their tests were not modified in this plan; only the four plan-listed files changed.

## Task Commits

Each task was committed atomically:

1. **Task 1: Seed migration 008 - branches, catalog and settings exactly as written (D-09, D-10, D-11)** - `2324567` (feat)
2. **Task 2: Finalise the runbook and seed verification section** - `50daee5` (docs)
3. **Task 3: [BLOCKING] Manual apply checkpoint response recorded honestly (user-attested, open console items)** - `0b6da51` (docs)

**Plan metadata:** committed separately as `docs(01-04): complete seed, runbook and checkpoint plan`.

## Files Created/Modified

- `supabase/migrations/008_seed.sql` - 4 branches, 18 catalog rows (6 wires + 12 switches), 1 settings row with scoring JSON; idempotent guards; zero rows in the four empty tables
- `docs/runbook-phase1.md` - finalised paste order 001-008 + expected results, verification expectations, Day-0 console checklist (D-05..D-08, SEC-06), deferred items, and the 2026-12-18 Step 3 checkpoint response with OPEN items
- `supabase/tests/phase1_verification.sql` - sections 23-27 seed verification with expected outputs
- `tests/phase1-static.test.mjs` - seed and runbook static contract tests (21 total passing)

## Decisions Made

- 008 seeds only section-4 as-read data: all 22 branch/catalog rows `needs_confirmation = true`, catalog `price_unit = null` on all 18 rows, unwritten values NULL, Zencelo the only `price_approx` row.
- Catalog re-paste safety uses NULL-safe `NOT EXISTS` with `IS NOT DISTINCT FROM` on `(category, brand, series)` so Finolex, Vijaya and Panasonic NULL-series rows are not duplicated; branches use `ON CONFLICT (code) DO NOTHING`; settings uses `ON CONFLICT (id) DO UPDATE SET scoring = EXCLUDED.scoring`.
- Settings is one row `id = 1` relying on section-5 defaults with the section-6 scoring weights (45/50/30/20/5/20/15/10/10/10) and bands (70/40/1/0); `business_hours`, `holidays`, `staff_directory` and `rates` receive zero rows.
- Manual apply checkpoint recorded as user-attested on 2026-12-18; raw Step 0/verification outputs not supplied, so cells remain blank and nothing is invented.
- Sarvam plan tier user-reported NOT Pro (normal/PAYG, 4 concurrent) - OPS-07 recorded as OPEN gap: upgrade to Pro before launch or obtain explicit client acceptance.
- Stored webhook config + signing secret capture (D-08), hosting decision (D-07/OPS-06), Sarvam-side Vobiz wiring (D-05) and usage alerts (SEC-06) not reported - recorded as OPEN in runbook Step 3.

## Deviations from Plan

1. **[Honest-resume deviation] Task 3 resumed on user attestation without pasted raw outputs**
   - **Found during:** Task 3 (manual apply checkpoint continuation)
   - **Issue:** The checkpoint required pasted per-file success lines, Step 0 `server_version`/`extversion` values, verification query outputs and console confirmations. The user replied only "done man i have pasted all the supabase tables and also verified" and supplied none of the raw outputs.
   - **Handling:** Recorded exactly what was reported (paste + verify, user-attested) and marked every unsupplied value/confirmation OPEN in `docs/runbook-phase1.md` Step 3; did not fabricate outputs or tick unmet boxes. Phase 1 remains not fully verified against the console criteria until the confirmations are supplied.
   - **Files modified:** `docs/runbook-phase1.md`
   - **Committed in:** `0b6da51` (Task 3 commit).

2. **[Plan-boundary gap] Sarvam plan tier is PAYG/not Pro - OPS-07 unmet**
   - **Found during:** Task 3 (manual apply checkpoint continuation)
   - **Issue:** User reported the Sarvam plan is "normal" (not Pro) - PAYG at 4 concurrent calls, below the plan's >=5-concurrent requirement.
   - **Handling:** Recorded as OPS-07 GAP OPEN in the runbook Day-0 results record and Step 3 table; requirement OPS-07 left pending with a STATE.md blocker. Action: upgrade to Sarvam Pro (10 concurrent) or higher before launch, or obtain explicit client acceptance of lower volume.
   - **Files modified:** `docs/runbook-phase1.md`
   - **Committed in:** `0b6da51` (Task 3 commit).

**Total deviations:** 2 recorded-issues (1 honest-resume attestation, 1 unmet requirement gap); 0 auto-fixed.
**Impact on plan:** No code/seed scope changed; Phase 1 requirements OPS-06 and OPS-07 remain pending and the console confirmations remain open items for the orchestrator's verification gates.

## Open Gaps / Issues Encountered

- **OPS-07 (Sarvam plan tier) - GAP OPEN:** Sarvam plan is PAYG/"normal" (4 concurrent), below the >=5-concurrent requirement. Upgrade to Pro (10 concurrent) or higher before launch or obtain explicit client acceptance.
- **OPS-06 (hosting decision) - OPEN:** D-07 hosting decision (Vercel Pro client-owned team or free-commercial host; Hobby explicitly rejected) not yet reported/recorded.
- **D-08 (stored webhook config + secret capture) - OPEN:** not yet reported that the stored Sarvam webhook config exists referenced by `webhook_id` and that the one-time signing secret was captured into Edge Function secrets (confirm captured only; never paste the value).
- **D-05 (Sarvam-side Vobiz connection wiring + Vobiz KYC/number) - OPEN:** not yet reported.
- **SEC-06 (usage alerts enabled on client-only Sarvam workspace) - OPEN:** not yet reported.
- **Raw manual-apply outputs - NOT SUPPLIED:** per-file paste success lines, Step 0 region/`server_version`/`pgcrypto`/`pg_cron`/`pg_net` `extversion` values and verification outputs (sections 1-27) were not pasted back; the runbook Step 0/Step 2 cells remain blank.
- **Phase 1 verification status:** not fully verified against those console/acceptance criteria until the above are supplied; the orchestrator should treat these as open phase gaps.

## Auth Gates

None - no vendor console, CLI, network or database access was required (D-01). The manual SQL Editor apply was performed by the user.

## User Setup Required

Beyond the Phase 1 runbook (`docs/runbook-phase1.md`), the user still needs to supply/confirm the open items listed above (Sarvam Pro upgrade or explicit volume acceptance; Step 0 and verification raw outputs; stored webhook config + secret capture confirmation; hosting decision; Vobiz wiring; usage alerts) so the Phase 1 verification gates can close.

## Threat Flags

None beyond the plan's `<threat_model>` mitigations (T-1-11 secret names only in runbook/Step 3 with no secret values; T-1-12 seed needs_confirmation/price_unit flags and NULL unknowns preserved; T-1-13 stored webhook config by `webhook_id` remains an OPEN console item recorded as not inline-eligible; T-1-14 hosting decision recorded as Hobby-rejected but still OPEN).

## Known Stubs

None.

## Next Phase Readiness

- Seed migration 008, finalised runbook and seed verification sections are on disk and locally test-proven (21 static tests passing).
- Do **not** treat Phase 1 as fully verified: OPS-07 (Sarvam tier) is an open gap and OPS-06 plus the D-05/D-08/SEC-06 console confirmations and raw Step 0/verification outputs are still open. The orchestrator runs Phase 1 verification gates next and should surface these blockers.
- Hosted apply is user-attested only (no raw output pasted); once the user supplies the raw outputs and console confirmations, update the runbook Step 0/Step 2 cells and Step 3 table and close OPS-06/OPS-07 accordingly.

---
*Phase: 01-day-0-setup-secure-schema-seed-foundation*
*Completed: 2026-12-18*

## Self-Check: PASSED

- All plan files exist on disk (`supabase/migrations/008_seed.sql`, `docs/runbook-phase1.md`, `supabase/tests/phase1_verification.sql`, `tests/phase1-static.test.mjs`) and the SUMMARY exists at `.planning/phases/01-day-0-setup-secure-schema-seed-foundation/01-04-SUMMARY.md`.
- Task commits `2324567`, `50daee5` and `0b6da51` are reachable ancestors of HEAD; `git rev-list --count 5f15fed8ac7e687a230e4f693d15f591545937be..0b6da514fba9a1225f4778ce0407f87f9619eb04` = 3 (measured).
- `node --test tests/phase1-static.test.mjs` exits 0 (21 pass, 0 fail).

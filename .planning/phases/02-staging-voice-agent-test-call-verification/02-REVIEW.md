---
phase: 02-staging-voice-agent-test-call-verification
reviewed: 2026-12-18T14:12:55Z
depth: standard
files_reviewed: 32
files_reviewed_list:
  - docs/runbook-phase2.md
  - docs/staging-agent/provider-findings.md
  - docs/staging-agent/test-call-matrix.md
  - docs/staging-agent/test-call-results.md
  - scripts/build-staging-agent.ts
  - scripts/staging-probe.ts
  - supabase/agent/staging/agent-instructions.template.md
  - supabase/agent/staging/generated/agent-instructions-v1-hook-off.md
  - supabase/agent/staging/generated/agent-instructions-v2-hook-on.md
  - supabase/agent/staging/generated/knowledge-block-v1.md
  - supabase/agent/staging/generated/knowledge-manifest.json
  - supabase/agent/staging/generated/knowledge-preview.md
  - supabase/agent/staging/generated/output-variables.json
  - supabase/agent/staging/generated/package-manifest.json
  - supabase/agent/staging/staging-config.json
  - supabase/agent/staging/versions.json
  - supabase/functions/_shared/agent-variables.ts
  - supabase/functions/_shared/knowledge-block.ts
  - supabase/functions/_shared/ticket-rules.ts
  - supabase/functions/_shared/transfer-rules.ts
  - supabase/staging/export-staging-data.sql
  - supabase/staging/fixtures/extraction-fixtures.json
  - supabase/staging/staging-data.example.json
  - tests/fixtures/staging-config.confirmed-fixture.json
  - tests/fixtures/staging-data.confirmed-fixture.json
  - tests/phase2-agent-package.test.mjs
  - tests/phase2-agent-variables.test.mjs
  - tests/phase2-decision-rules.test.mjs
  - tests/phase2-extraction-fixtures.test.mjs
  - tests/phase2-knowledge-block.test.mjs
  - tests/phase2-staging-probe.test.mjs
  - tests/phase2-staging-runbook.test.mjs
findings:
  critical: 1
  warning: 4
  info: 2
  total: 7
  necessity: 0
status: issues_found
---

# Phase 2: Code Review Report

**Reviewed:** 2026-12-18T14:12:55Z
**Depth:** standard
**Files Reviewed:** 32
**Status:** issues_found

## Summary

I reviewed the full Phase 2 staging-agent package at standard depth: the shared knowledge-block/variable/decision modules, the staging generator and probe CLI, the generated instruction/manifest artifacts, the runbook/matrix/findings/results documents, the read-only export SQL, fixtures, and the seven zero-dependency test suites. All 101 Phase 2 tests pass locally (`node --test` over the seven files), and the confirmed-only gates, enum/variable contract, probe allowlisting, and generated package parity behave as documented. The committed generated instructions contain the AI + recording greeting disclosure and no confirmed branch/price/hour or caller PII data; `staging-probe.ts` has no raw fetch and its allowlisted summaries do not leak `user_contact`, transcripts, audio URLs, or agent-variable values. I also read the necessity-review rubric; no necessity findings were identified (`necessity: 0`).

Top findings:

1. **Critical — the runbook's client-confirmation SQL template cannot execute against the real schema.** It updates a non-existent column `price_approximate` instead of `price_approx`, assigns plain text literals to `text[]` (`sells`) and `jsonb` (`hours`) columns, and cannot target the null-`series` catalog rows. This blocks the only documented path to producing a confirmed snapshot.
2. **Warning — config-derived strings are embedded into generated agent instructions without control-character/newline sanitisation.** A `greeting_wording`, `business_name`, or `languages` entry containing a newline injects new instruction lines into the generated prompt (reproduced). Dataset strings are sanitised, but the config path is not.
3. **Warning — the generated v2 hook-on instructions contradict themselves on the greeting.** The template says "Open every call with exactly this greeting, verbatim" / "Do not invent or alter the greeting", while the hook section says to use `caller_name` only if non-empty. That conflicts with plan rule 1 and makes the CS-02 hook-probe outcome unreliable.
4. **Warning — validation gaps in the generator:** blank-only or malformed `languages` is silently treated as pending instead of rejected, and `validateVersionsConfig` accepts contradictory v1/v2 hook/launch flags (both `is_launch: true`, v1 `hook_attached: true`), which can generate a `v1-hook-off` instruction file that says `Start hook: ON`.
5. **Info — minor edge issues:** a holiday-only snapshot emits both "Opening hours have not been entered" and a holiday-closure line, and `parseCliArgs` consumes a following `--flag` as a value for `--data`/`--config`/etc.

## Critical Issues

### CR-01: Runbook confirmation SQL template references a non-existent column and type-incompatible literals

**File:** `docs/runbook-phase2.md:53-72` (specifically line 69 `price_approximate`, line 57 `sells`, line 61 `hours`, line 71 `series`)
**Issue:** The Step 2.2 SQL template that operators are instructed to run to confirm client-supplied branch/catalog values cannot succeed against the Phase 1 schema:
- `price_approximate = <true|false>` names a column that does not exist. The schema column is `price_approx` (`supabase/migrations/003_catalog_and_branches.sql:114`), the export query selects `price_approx` (`supabase/staging/export-staging-data.sql:54`), and `knowledge-block.ts` reads `price_approx`. Executing the catalog update fails with `column "price_approximate" of relation "catalog_items" does not exist`.
- `sells = '<client-confirmed what this branch sells>'` assigns a plain text literal to a `text[]` column (`003_catalog_and_branches.sql:87`). PostgreSQL array input rejects a non-array literal (`malformed array literal`); the template must use array literal syntax.
- `hours = '<client-confirmed hours text>'` assigns a plain text literal to a `jsonb` column (`003_catalog_and_branches.sql:91`). Unless the value is already valid JSON (for example `'{"weekdays":"9:30 to 19:00"}'`), the update fails with `invalid input syntax for type json`. The template does not show the required JSON shape.
- `where category = '<category>' and brand = '<brand>' and series = '<series>'` cannot match the seeded Finolex, Vijaya, or Panasonic rows because their `series` is `NULL` (see `008_seed.sql:33,112,191,340`, which deliberately uses `is not distinct from` for this reason). `series = NULL` is never true, so confirming those rows silently affects zero rows.

This is the only documented path to produce a confirmed `supabase/staging/staging-data.json` (runbook Steps 2.2–2.3), so the failure blocks the phase's confirmed-data regeneration/checkpoint path.

**Fix:**
```sql
update public.branches
set name = '<client-confirmed branch name>',
    sells = array['<client-confirmed item 1>', '<client-confirmed item 2>'],
    phone_e164 = '<client-confirmed branch phone in E.164>',
    address = '<client-confirmed address>',
    landmark = '<client-confirmed landmark>',
    hours = '{"weekdays":"<client-confirmed hours text>"}'::jsonb,
    needs_confirmation = false
where code = '<branch code>';

update public.catalog_items
set price = <client-confirmed price number>,
    price_unit = '<client-confirmed unit>',
    price_approx = <true|false>,
    needs_confirmation = false
where category = '<category>' and brand = '<brand>'
  and series is not distinct from <'<series>'::text or null>;
```
Use the `series is not distinct from null` form for Finolex/Vijaya/Panasonic (or provide a separate `series is null` template) and state the required array/JSON literal shapes in the surrounding prose.

## Warnings

### WR-01: Client-editable config strings are not sanitised before embedding into generated instructions

**File:** `scripts/build-staging-agent.ts:191-196`, `:209-216`, `:247-250`, `:292-314`, `:558-588`
**Issue:** `validateStagingConfig` only trims `greeting_wording`, `business_name`, and `languages`; it does not strip control characters or collapse newlines, unlike the dataset sanitisation in `knowledge-block.ts:158-168`. `composeAgentInstructions` then inserts `validation.resolved.greeting`, `validation.resolved.businessName`, `languages.join(', ')`, and `versionId` directly into the instruction template (`buildBusinessNameLine`, `buildLanguageSection`, `buildHookSection`, and the `{{GREETING}}` replacement). I verified that a config with `greeting_wording` containing a newline plus an injected heading (`\n## INJECTED INSTRUCTION`) still satisfies the AI/recording disclosure regex, passes validation with no errors, and produces a generated instruction file containing that line as a new instruction heading; the same happens with a newline inside a language entry or business name. Separately, `composeAgentInstructions` performs sequential token replacements, so a config value containing a later token name (for example `{{TOOL_SECTION}}`) is re-expanded into that section (or a stray `{{` triggers the unresolved-token throw). These are client-editable trust-boundary values crossing into the agent prompt and break the intended "no raw newline becomes a new instruction line" protection applied to the snapshot.
**Fix:** Reuse a control-character/newline strip + whitespace-collapse sanitiser (or reject `[\u0000-\u001F\u007F-\u009F]` and line separators) on resolved `greeting`, `businessName`, `languages`, and `versionId` inside `validateStagingConfig` / before composition, returning a validation error such as `CONFIG_TEXT_INVALID` for embedded control characters/newlines, and make `composeAgentInstructions` a single-pass replacement (or reject `{{` in resolved config values). Add tests for newline/control-character and `{{` injection in config values.

### WR-02: v2 hook-on instructions conflict on whether caller_name may alter the greeting

**File:** `supabase/agent/staging/agent-instructions.template.md:5-8`, `scripts/build-staging-agent.ts:316-335`, `supabase/agent/staging/generated/agent-instructions-v2-hook-on.md:6-8,17`
**Issue:** The generated v2 hook-on instructions tell the agent "Open every call with exactly this greeting, verbatim:" and "Do not invent or alter the greeting.", while the Start Hook section says "use caller_name only if non-empty; otherwise use the plain greeting without a caller name." Those are contradictory instructions for the hook-on probe: an agent following the "exactly this greeting, verbatim" rule will not include `caller_name` even when the hook supplies it. Plan section 4 rule 1 and plan 02-03 Task 2 require the greeting rule to be hook-mode aware ("when the start hook is OFF never speak a caller name in the greeting; when ON use caller_name only if it is non-empty"), and matrix CS-02 expects the caller name to be spoken only when supplied on v2. The template currently contains no hook-conditional greeting wording; only the separate hook section mentions `caller_name`.
**Fix:** Generate the greeting rule conditionally from `hookMode` (for example as a `{{GREETING_RULE}}` token): for hook-off, "Open every call with exactly this greeting, verbatim; never speak a caller name in the greeting." For hook-on, "Open with this greeting; if the hook supplies a non-empty caller_name, greet the caller by that name, otherwise use this greeting verbatim; do not otherwise alter the greeting." Update the tests to assert v1 forbids caller names and v2 explicitly permits `caller_name` in the greeting.

### WR-03: Blank-only or malformed `languages` config is silently treated as pending instead of rejected

**File:** `scripts/build-staging-agent.ts:205-233`
**Issue:** `hasBlankLanguage` is recorded while iterating `rawLanguages`, but the `LANGUAGE_ENTRY_INVALID` error is only pushed inside the `else` branch when `normalizedLanguages.length > 0`. As a result:
- `languages: ["   "]` (or `["", null]`) produces `errors: []` and only the pending warnings `LANGUAGES_NOT_SET` / `START_LANGUAGE_NOT_SET`, so the generator silently emits the `PENDING CLIENT Q6` marker instead of rejecting a malformed non-empty client answer.
- A non-array `languages` value (for example `"Telugu"`) is likewise treated as empty with no validation error.
I confirmed the `["   "]` and `"Telugu"` cases return empty `errors` arrays. This weakens the config validation gate (a bad operator entry looks like a legitimate pending answer) and the plan requires each supplied language to be non-empty and trimmed.
**Fix:** Track whether `languages` was supplied as an array/non-empty value, and push `LANGUAGE_ENTRY_INVALID` whenever any supplied entry is blank or non-string even if no valid entries remain; reject a non-null non-array `languages` with a distinct error. Keep `[]`/`null` as the intentional pending case, and add tests for `["   "]`, `[null]`, and `"Telugu"`.

### WR-04: `validateVersionsConfig` does not enforce hook-off launch / v2-not-launch invariants

**File:** `scripts/build-staging-agent.ts:684-737`, `:872-899`
**Issue:** `validateVersionsConfig` checks `agent_key`, exactly two entries, non-empty ids and `instructions_file`, id order, `ticket_tool === 'not_installed'`, `launch_version`, and only that *some* version matching `launch_version` has `is_launch === true`. It does not check:
- that `v1-hook-off` has `hook_attached === false` and `hook_mode === 'off'`, or that `v2-hook-on` has `hook_attached === true` and `hook_mode === 'lite'`;
- that `v2-hook-on` has `is_launch === false`, or that only one entry is marked `is_launch: true`;
- that each entry's `instructions_file` matches the generated file for that version.
I confirmed a crafted versions object with both entries `is_launch: true` and `v1-hook-off` marked `hook_attached: true, hook_mode: 'on'` returns `{ errors: [], ids: ["v1-hook-off", "v2-hook-on"] }`. `main` then derives the composed hook mode with `v1Entry.hook_attached === true ? 'on' : 'off'`, so an invalid `versions.json` can generate `agent-instructions-v1-hook-off.md` containing `Start hook: ON` while still presenting it as launch `v1-hook-off`. That violates LIVE-07/T-2-09 (launch stays hook-off) and the plan requirement that an invalid `versions.json` makes the CLI exit non-zero.
**Fix:** Enforce the exact two-slot contract in `validateVersionsConfig`: v1 `hook_attached === false`, `hook_mode === 'off'`, `is_launch === true`; v2 `hook_attached === true`, `hook_mode === 'lite'`, `is_launch === false`; exactly one entry has `is_launch === true`; `launch_version` equals the v1 id; and each `instructions_file` equals its expected generated path. In `main`, derive `hookMode` from validated `hook_mode` (or reject a mismatch between `hook_mode` and `hook_attached`) rather than trusting `hook_attached` alone. Add CLI rejection tests for these malformed variants.

## Info

### IN-01: Holiday-only snapshots emit contradictory "hours not entered" text and warning

**File:** `supabase/functions/_shared/knowledge-block.ts:439-458`, `:507-517`
**Issue:** `hoursEntered` is computed from `hourLines.length > 0 || branchHourLines.length > 0` and does not consider `holidays`. When a snapshot has holiday rows but no `business_hours`/branch hours, the block still emits `HOURS_NOT_ENTERED`, prints "Opening hours have not been entered. Never state or guess opening hours...", and then immediately lists `- Holiday closure: ...`. I verified this output with a holidays-only dataset. The contradictory prompt could make the agent claim hours are unknown while holiday closure data exists, and the warning misreports that no hours-related data was entered.
**Fix:** Either count holiday data in the hours-status logic (and adjust the "not entered" sentence/warning), or render holiday closures outside the `if (!hoursEntered)` branch with wording that does not claim no hours data exists.

### IN-02: `parseCliArgs` treats a following `--flag` as the value for value-taking options

**File:** `scripts/build-staging-agent.ts:739-783` (lines 746-750, 754-758, 762-766, 770-774)
**Issue:** For `--data`, `--config`, `--versions`, and `--out-dir`, the parser takes `argv[i + 1]` whenever it is truthy and never checks `value.startsWith('--')`. For example, `parseCliArgs(['--data', '--config', 'foo.json'])` sets `data` to `--config` and then throws `Unknown argument: foo.json`; `['--data', '--config']` instead attempts to read a snapshot path literally named `--config`, producing a misleading "snapshot file not found: --config" error rather than "Missing value for --data". `scripts/staging-probe.ts:parseFlags` already handles this case with `next.startsWith('--')`, so the CLI behavior is inconsistent.
**Fix:** In `parseCliArgs`, reject a missing next value when `value === undefined || value.startsWith('--')` (throwing `Missing value for --data` etc.), matching the probe CLI pattern, and add a parse test.

---

_Reviewed: 2026-12-18T14:12:55Z_
_Reviewer: the agent (gsd-code-reviewer)_
_Depth: standard_

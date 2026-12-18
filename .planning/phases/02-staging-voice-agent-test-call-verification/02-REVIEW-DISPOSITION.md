---
phase: "02"
slug: "staging-voice-agent-test-call-verification"
review: "02-REVIEW.md"
updated: "2026-12-18"
---

# Phase 02 — Code Review Disposition Ledger

Every finding in `02-REVIEW.md` with its disposition.

| Finding | Severity | Disposition | Source / Reason |
|---------|----------|-------------|-----------------|
| CR-01 | critical | fixed | 3fac8af — runbook confirmation SQL templates rewritten to real schema: `price_approx` (not `price_approximate`), `sells = array[...]`, `hours = jsonb_build_object(...)`, NULL-safe `series is not distinct from '<series>'::text` + separate `series is null` template; static schema assertions added to runbook tests |
| WR-01 | warning | fixed | 4a18b15 — prompt-text sanitisation/rejection (`CONFIG_TEXT_INVALID`) for newlines/control/line-separator/invisible chars and `{{` in greeting/business name/languages/start language/transfer strings; single-pass template token replacement prevents re-expansion injection; regression tests added |
| WR-02 | warning | fixed | 4a18b15 — hook-mode-aware `{{GREETING_RULE}}`: v1 hook-off greeting verbatim and never speaks a caller name; v2 hook-on explicitly allows only a non-empty hook-supplied `caller_name` before the greeting; both generated instruction files regenerated + assertions added |
| WR-03 | warning | fixed | 4a18b15 — blank/non-string language entries raise `LANGUAGE_ENTRY_INVALID`; non-array non-null `languages` raises `LANGUAGES_FIELD_INVALID`; only `[]`/`null` stays pending; tests added |
| WR-04 | warning | fixed | 4a18b15 — `validateVersionsConfig` enforces exact slots: v1 `hook_attached:false`, `hook_mode:"off"`, `is_launch:true`, exact instructions path; v2 `hook_attached:true`, `hook_mode:"lite"`, `is_launch:false`, exact instructions path; exactly one launch entry; CLI rejection tests added |
| IN-01 | info | fixed | 4a18b15 — holiday rows count as hours data; holiday-only snapshot no longer emits contradictory "hours not entered" text; test added |
| IN-02 | info | fixed | 4a18b15 — `parseCliArgs` treats `--`-prefixed or empty following values as missing (`Missing value for --flag`), including `--flag=` values starting with `--`; tests added |

**Summary:** 0 critical open · 4/4 warnings fixed · 2/2 info fixed · 108/108 Phase 2 tests passing across seven test files after fixes (`node --test tests/phase2-*.test.mjs`; Phase 1 static test still 31/31).

**Generated package regenerated with:** `node scripts/build-staging-agent.ts --data supabase/staging/staging-data.example.json --config supabase/agent/staging/staging-config.json` (honest pending config snapshot; v1-hook-off + v2-hook-on instructions updated).

**Manual checkpoint status:** Plan 02-04 is paused at its first `[BLOCKING]` human-verification checkpoint (Task 3) — awaiting user client answers, Vobiz/Sarvam staging setup, two committed versions (`v1-hook-off`, `v2-hook-on`), staging deployment, then Task 4 scripted real-phone calls + provider probes. Nothing code-side blocks the user from pasting the regenerated instructions into Sarvam now.

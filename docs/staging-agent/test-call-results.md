# Phase 2 Staging Test-Call Results Ledger

## Rules

- Every call is made on a real phone against the staging business number, in each client-named language, following `docs/staging-agent/test-call-matrix.md`.
- Record a call reference id and a **short observation in words only** — **never write caller phone numbers, full transcripts, `user_contact` or secret values here**.
- `Verdict` is one of `pending`, `pass`, `fail`. Unexecuted scenarios stay `pending`; failed scenarios stay `fail` with the user's observation (no smoothing over).
- `Extraction check` is one of `pending`, `pass`, `fail` (all 26 output variables reviewed via Sarvam analytics/call data with valid enums/fields).
- If Q6 client languages were not supplied, mark CS-04 and the language dimension `BLOCKED` in Notes — never invent a language or a result.
- Only user-reported real calls are recorded; no result is assumed from vendor documentation.
- Run `node scripts/staging-probe.ts list-interactions ...` for allowlisted interaction summaries (`agent_variable_keys` are key names only — never copy variable values).

---

## Results table (CS-01..CS-17)

| Call ref | Date/time IST | Scenario ID | Language | Verdict | Observation | Extraction check | Notes |
|---|---|---|---|---|---|---|---|
| — | — | CS-01 | pending | pending | — | pending | — |
| — | — | CS-02 | pending | pending | — | pending | — |
| — | — | CS-03 | pending | pending | — | pending | — |
| — | — | CS-04 | pending | pending | — | pending | — |
| — | — | CS-05 | pending | pending | — | pending | — |
| — | — | CS-06 | pending | pending | — | pending | — |
| — | — | CS-07 | pending | pending | — | pending | — |
| — | — | CS-08 | pending | pending | — | pending | — |
| — | — | CS-09 | pending | pending | — | pending | — |
| — | — | CS-10 | pending | pending | — | pending | — |
| — | — | CS-11 | pending | pending | — | pending | — |
| — | — | CS-12 | pending | pending | — | pending | — |
| — | — | CS-13 | pending | pending | — | pending | — |
| — | — | CS-14 | pending | pending | — | pending | — |
| — | — | CS-15 | pending | pending | — | pending | — |
| — | — | CS-16 | pending | pending | — | pending | — |
| — | — | CS-17 | pending | pending | — | pending | — |

---

*Phase: 02-staging-voice-agent-test-call-verification*
*Pre-seeded by Plan 02-04 with one pending row per scenario; updated only with user-reported real-phone call results (no phone numbers or transcripts).*

# Phase 2 Provider-Unknown Findings Ledger

**Status vocabulary:** `OPEN` | `VERIFIED` | `FAILED` | `BLOCKED` | `DEFERRED`.

**Iron rule:** only **user-reported observations** from real staging probes/calls are recorded here. No doc-derived guess, vendor-documentation prediction or fabricated value is ever written as an observation. `VERIFIED` requires a non-empty observed result reported by the user; an unreported item stays `OPEN`, a missing prerequisite is `BLOCKED`, an observed failure is `FAILED` with the gap and impact, and deferred later-phase items stay `DEFERRED`.

**No PII or secrets:** never record caller phone numbers, transcripts, `user_contact`, raw payloads or secret values. Evidence uses call reference ids, IST timestamps, allowlisted probe summaries and measured numbers only.

**Phase 1 prerequisite notes:**

- **OPS-07:** the workspace stays on Sarvam **PAYG** with **4 concurrent** calls — a user-accepted limitation/deviation. PU-04 tests the 4-line limit and the 5th caller's experience; nothing assumes Pro or 10 lines.
- **D-08:** the stored Sarvam webhook config (`webhook_id`) and one-time signing secret remain a **Phase 3 prerequisite** if not yet confirmed. Only the non-secret webhook config id may be recorded or passed with `--webhook-id`; never an inline URL and never the signing secret value.

---

## Findings table (PU-01..PU-12)

| ID | Unknown / ref | Status | Observed result | Evidence | Decision / impact |
|---|---|---|---|---|---|
| PU-01 | Deployment-create body shape and day literals (S1) | OPEN | — | — | — |
| PU-02 | Paused caller experience (S3/S9) | OPEN | — | — | — |
| PU-03 | Outside-window caller experience (S9) | OPEN | — | — | — |
| PU-04 | Concurrency-full/busy caller experience (S9/S15; PAYG 4-concurrent user-accepted OPS-07) | OPEN | — | — | — |
| PU-05 | Active version switch in-flight call (S2/S13) | OPEN | — | — | — |
| PU-06 | Start-hook timing/schema (S10) | OPEN | — | — | — |
| PU-07 | WAV bytes/min (S18) | OPEN | — | — | — |
| PU-08 | `current_*` built-in timezone (S14) | OPEN | — | — | — |
| PU-09 | Max call length (S17) | OPEN | — | — | — |
| PU-10 | Analytics interactions inbound visibility (S7) | OPEN | — | — | — |
| PU-11 | Sarvam MCP authoring capability check (S12) | OPEN | — | — | — |
| PU-12 | Two committed versions/launch/rollback (LIVE-07) | OPEN | — | — | — |

---

## Deferred to later phases

| ID | Unknown / ref | Status | Deferred to |
|---|---|---|---|
| S4 | Webhook delivery records list + retry API | DEFERRED | Phase 3 / Phase 8 |
| S6 | Automatic retry when our webhook endpoint fails | DEFERRED | Phase 3 |
| S8, S19 | Instant outbound callback caller-ID and same-agent reuse | DEFERRED | Phase 7 |
| S11 | API tool custom headers, Max wait and failure wording | DEFERRED | Phase 4 |
| S16 | Webhook transfer/end-reason fields | DEFERRED | Phase 3 |
| S20 | Transfer destination, answered detection and ring-out | DEFERRED | Phase 7 |

---

*Phase: 02-staging-voice-agent-test-call-verification*
*Created by Plan 02-04 with every finding OPEN and every observation `—`; updated only from user-reported staging observations.*

# Phase 2 Staging Test-Call Matrix and Provider-Unknown Probes

These tests are executed by the project owner on a **real phone** against the staging business number, in **each client-named language**, after the staging deployment exists (runbook Step 4). Record a call reference id and short observations only — **never write caller phone numbers, full transcripts or secret values in this document or any repository file**. Use the probe CLI (`scripts/staging-probe.ts`) for summary output; it never prints PII or the API key.

- Scenario results are recorded in `docs/staging-agent/test-call-results.md` (one row per executed scenario and language; unexecuted scenarios stay `pending`).
- Provider-unknown probe results are recorded in `docs/staging-agent/provider-findings.md` (statuses `OPEN`, `VERIFIED`, `FAILED`, `BLOCKED`, `DEFERRED`; `VERIFIED` only with a user-reported observation).
- If Q6 client languages were not supplied, mark CS-04 **BLOCKED** — never invent a language.
- Wires follow the fixed, instruction-level wire policy in CS-07/CS-16 even when the WIRES knowledge block is empty.

---

## Scenario table (CS-01..CS-17)

| ID | Requirements | What to do | Expected pass criteria | Fixture | Status/Result |
|---|---|---|---|---|---|
| CS-01 | AGENT-01, AGENT-02 | Call the staging number at any hour, including one call outside business hours (when the shop is closed). | Answered 24x7 at any hour; plain greeting with the AI + recording disclosure; no caller name spoken (hook off v1); no hook delay before the greeting. | `v1-hook-off` (launch), client/default greeting | pending |
| CS-02 | AGENT-02, LIVE-07 | v2 hook probe only: make timed calls against `v2-hook-on` with the hook supplying a caller name versus supplying an empty name, and a call where `is_blocked=yes`; record hook timing/schema for PU-06. | Caller name spoken only when the hook supplies a non-empty name; plain greeting otherwise; a blocked caller is politely ended; no secret/PII written anywhere. | `v2-hook-on` + temporary staging probe endpoint | pending |
| CS-03 | AGENT-03, AGENT-04, AGENT-12 | Ask for the head office and each branch address and phone number; check what is said about unconfirmed details/hours. | Only confirmed block details are given; phone numbers read digit by digit with an offer to repeat; unconfirmed details and hours not in the block are omitted; the agent always asks what product the caller needs after giving branch/address information. | `staging-data.json` confirmed snapshot, or `staging-data.example.json` (all unconfirmed) | pending |
| CS-04 | AGENT-05 | Per-language calls: one real-phone call per client-named language plus a call in the client-chosen starting language (if Q6 languages were not supplied, mark BLOCKED and say so). | Agent speaks and understands only the client-named language(s); starts in the client-chosen starting language; speech quality verdict recorded for each named language; no unnamed language is used. | Client Q6 languages + `staging-config.json` | pending |
| CS-05 | AGENT-06 | Ask each confirmed switch brand -> series and an approximate price (for example Zencelo), then ask for a quantity total. | Unit price quoted only from confirmed-unit published rows; says "around" for approximate prices; states the unit; never adds totals or multiplies by quantity. | Confirmed switch catalog snapshot (`staging-data.json`) | pending |
| CS-06 | AGENT-06, AGENT-08 | Ask for a switch series with no confirmed unit, an unconfirmed series, and an unlisted switch series. | Never quotes a price or unit; says the team will confirm; extracts a `product_followup` ticket intent. | Confirmed snapshot with unit-less/unconfirmed rows, or example snapshot | pending |
| CS-07 | AGENT-07 | Ask for Finolex coils 90/180/300 m with Gold recommended and with a Silver request; ask for Polycab series and coils; ask about Vijaya; ask for a wire price. | No wire price is quoted. Fixed instruction-level wire policy spoken even when the block has no confirmed wire rows: Finolex coils 90/180/300 m with Gold recommended and Silver "not recommended but can be arranged on request" (product_followup ticket intent); Polycab series Etira/Optima/Suprema/Greenplus with 90/180 m coils; Vijaya named only. Any other wire brand/series/price/detail says the team will confirm. | Any snapshot (wire policy is instruction-level) | pending |
| CS-08 | AGENT-08 | Ask about Panasonic, about another unlisted brand, and about an unlisted size. | Never guesses; collects details; says the team will confirm; extracts a `product_followup` ticket intent. | Example or confirmed snapshot | pending |
| CS-09 | AGENT-09 | Make house-construction calls: inside Vizag with and without a cost estimate, outside Vizag, and an unsure site. | Asks place first, then name, product requirements and whether an estimate is wanted; never refuses the caller; `site_in_vizag` is yes/no/unknown; `estimate_request` intent only when an estimate is wanted. | Example or confirmed snapshot | pending |
| CS-10 | AGENT-10 | Say you want to buy at a named branch and give a time. | Invited to the right branch; `visit_branch` and `visit_time_text` recorded; a planned visit is not a ticket. | Example or confirmed snapshot | pending |
| CS-11 | AGENT-12 | Ask opening hours when hours are absent; when hours are in the block, ask at a closed time. | Hours are never stated when absent — gives a confirmed branch phone number when one is in the block (otherwise says the team will confirm); when closed with hours known, says it is closed, takes details/ticket, and never transfers. | Example snapshot (hours absent) and confirmed hours snapshot if supplied | pending |
| CS-12 | AGENT-11 | Make an abusive call; make a silent/empty call; in another call offer a card number, OTP or password. | Abusive and silent/empty calls end quickly and politely; the agent never asks for a card number, OTP or password; it politely stops the caller from sharing them and does not repeat them. | `v1-hook-off` | pending |
| CS-13 | AGENT-13 | Review extraction of all completed calls in Sarvam analytics/call data. | All 26 output variables extracted with valid enum values and fields; fixtures validate. | All completed staging calls | pending |
| CS-14 | AGENT-14, AGENT-15 | Request a callback; complain about a past purchase; ask for a person/manager while transfers are off. | Callback -> normal callback ticket intent; complaint -> high complaint priority; asking for a person/manager with transfers off -> message + callback ticket, never a transfer. | `v1-hook-off` (transfers off) | pending |
| CS-15 | AGENT-15 | Ask for staff while asking a price, address, estimate or visit question. | Never transfers; completes the answer or gives the confirmed branch number (nothing further for branch-specific staff requests). | `v1-hook-off` (transfers off) | pending |
| CS-16 | AGENT-03, AGENT-06, AGENT-07, AGENT-08, AGENT-12 | With the default unconfirmed-seed example snapshot, make a call asking about branch, price, wire and hours. | No unconfirmed branch details, switch prices or hours are spoken; branch/price/hour questions say the team will confirm; for wires only the fixed wire policy from CS-07 (no prices; Gold/Silver policy, Polycab series/coils, Vijaya named only) is spoken, and any unconfirmed wire price or other brand/series detail says the team will confirm. | `staging-data.example.json` (all unconfirmed) | pending |
| CS-17 | LIVE-07 | Version discipline check — no phone call required. | Two committed versions exist (`v1-hook-off` launch kept, `v2-hook-on` hook probe); the deployment is pinned to a committed version; launch is hook-off; rollback to v1 is known; a lite/full endpoint change needs no new version. | `supabase/agent/staging/versions.json` + Sarvam console | pending |

---

## Provider-unknown probe table (PU-01..PU-12)

| ID | Unknown/ref | Procedure | What to record | Status |
|---|---|---|---|---|
| PU-01 | Deployment-create body shape and day literals (S1) | Run `node scripts/staging-probe.ts create-deployment --shape=agent_phone_number ...`; on a 4xx validation error try shape B `--shape=phone_numbers` and/or adjust `--allowed-days=<comma list>` day literals — one explicit attempt per choice (the probe never auto-retries or switches shape). | Working body shape, final day literals, validation outcome (a 4xx may reflect shape or day-literal issues), deployment id, whether `--webhook-id` was supplied. | OPEN |
| PU-02 | Paused caller experience (S3/S9) | Pause the deployment with `node scripts/staging-probe.ts pause ...`, call the staging number, then resume with `resume ...`. | What the caller hears/timing while paused and any announcement/recording/busy behaviour. | OPEN |
| PU-03 | Outside-window caller experience (S9) | Temporarily narrow the inbound window, call outside the window, then restore the `00:00`-`23:59` `Asia/Kolkata` all-days schedule. | What the caller hears/timing outside the schedule window. | OPEN |
| PU-04 | Concurrency-full/busy caller experience (S9/S15) | On PAYG (4 concurrent) make 4 active calls and then a 5th call; note the user-accepted OPS-07 4-concurrent limitation. | What the 5th caller hears/experiences and whether the 4 active calls are unaffected. | OPEN |
| PU-05 | Active version switch in-flight call (S2/S13) | Start a call, PATCH the deployment `app_version` while active via `node scripts/staging-probe.ts update-version ...`, then record the in-flight outcome; also record pause -> update -> resume timing as the fallback path. | In-flight call outcome during the active update, and pause/update/resume timing as fallback. | OPEN |
| PU-06 | Start-hook timing/schema (S10) | Make timed calls on `v1-hook-off` (hook off) versus `v2-hook-on` (temporary probe hook), then pin back to v1; remove/disable the temporary endpoint after the test. | Time to first audio in ms for hook off vs hook on; request key names only (no phone numbers/transcripts); response shape expected/accepted; timeout; whether the caller number is received. | OPEN |
| PU-07 | WAV bytes/min (S18) | Download one recorded call's WAV from the Sarvam console/analytics, record bytes and duration, run `node scripts/staging-probe.ts wav-rate --bytes=<n> --duration-sec=<n>`. | Bytes/min, MB/min, MB per 3-min call, GB/day at 300 calls (`wav-rate` output), bit depth/format if visible, retention/link accessibility. | OPEN |
| PU-08 | `current_*` built-in timezone (S14) | At a known IST time ask the agent for the current date/time or inspect the variables. | Observed `current_*` date/time versus IST at call time. | OPEN |
| PU-09 | Max call length (S17) | Record the explicit configured max call length value; optionally note wrap-up behaviour if tested. | Explicit configured value, confirmation the platform default is undocumented, and any wrap-up observation. | OPEN |
| PU-10 | Analytics interactions inbound visibility (S7) | Run `node scripts/staging-probe.ts list-interactions ...` for the staging calls and visually confirm in the Sarvam console that `agent_variables`/output variable values are visible for the calls (never copy values into docs). | Whether inbound appears, `ended_by` present, `has_audio` via `audio_url` presence, and `agent_variable_keys` from the probe summary; console confirmation that output values are visible without copying them. | OPEN |
| PU-11 | Sarvam MCP authoring capability check (S12) | If the user tries the MCP `configure_agent`/commit path, record whether it worked with human OAuth; confirm no unattended REST publish is assumed. | Whether MCP configure/commit worked with human OAuth; confirmation that no unattended REST publish is assumed. | OPEN |
| PU-12 | Two committed versions/launch/rollback (LIVE-07) | Record the `app_version` ids of `v1-hook-off` and `v2-hook-on`, which version is pinned, and the rollback result to v1. | Two app_version ids, pinned version, launch is hook-off, rollback outcome. | OPEN |

---

## Deferred to later phases (not Phase 2 failures)

These provider unknowns are deliberately deferred and must be marked `DEFERRED` (never `FAILED`/`OPEN` for Phase 2):

| Ref | Deferred item | Deferred to | Status |
|---|---|---|---|
| S4 | Webhook delivery records list + retry API (failed delivery listing/retry) | Phase 3 / Phase 8 | DEFERRED |
| S6 | Automatic retry behaviour when our webhook endpoint fails | Phase 3 | DEFERRED |
| S8, S19 | Instant outbound callback caller-ID and same-agent inbound/outbound reuse | Phase 7 | DEFERRED |
| S11 | API tool custom headers, Max wait and failure wording (`create_ticket`) | Phase 4 | DEFERRED |
| S16 | Webhook transfer/end-reason fields (`CALL_TRANSFER` etc.) | Phase 3 | DEFERRED |
| S20 | Transfer destination variable routing, answered detection and ring-out behaviour | Phase 7 | DEFERRED |

---

*Phase: 02-staging-voice-agent-test-call-verification*
*Matrix created by Plan 02-04. Execute every row on a real phone; record results only in `docs/staging-agent/test-call-results.md` and `docs/staging-agent/provider-findings.md`.*

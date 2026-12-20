---
phase: 04-live-ticket-tool-hook-shell-call-path-safety
review: 04-REVIEW.md
reviewed: 2026-12-20
disposition: all_fixed
findings_total: 7
findings_fixed: 7
findings_wont_fix: 0
findings_deferred: 0
---

# Phase 4 Code Review Disposition

**Review:** `.planning/phases/04-live-ticket-tool-hook-shell-call-path-safety/04-REVIEW.md`
**Date:** 2026-12-20
**Verdict:** `issues_found` (0 critical, 0 high, 2 medium, 4 low, 1 info)
**Disposition:** **ALL 7 findings fixed**, committed atomically, then re-verified locally and on the non-production hosted test project.

| ID | Severity | Finding (short) | Fix commit | Resolution | Verified |
|---|---|---|---|---|---|
| CR-04-01 | Medium | Overnight hours/rota windows evaluated on wrong calendar day (post-midnight half attributed to same day's row) | `32ad68f` | Overnight window belongs to its start day: pre-midnight matches today's row, post-midnight matches previous day's row; rota `days` treated as shift-start days; closed-today does not override previous overnight continuation; tests updated/added (Fri/Sat, Sunday→Monday, exclusive end). | Local tests + hosted live-call redeployed with fix |
| CR-04-02 | Medium | Concurrent merge/reopen race in `apply_ticket_tool` (stale priority rank, no row locks, duplicate event risk) | `8408b1f` | Added per contact+type advisory lock `ticket:<contact_id>:<ticket_type>` (mirrored in 011), `FOR UPDATE` row locks on merge/reopen ticket selects, priority compared against current row inside UPDATE; verification SQL section 9 proves urgent is not downgraded by lower-priority repeat; static assertions added. | Local tests + hosted `011`/`012` re-applied HTTP 201 + `phase4_verification.sql` HTTP 201 |
| CR-04-03 | Low | SQL trimmed idempotency keys for validation but used raw values in lock/lookup/insert; unreachable null checks | `8408b1f` | Canonical trimmed `v_interaction_id`/`v_digest` used for validation, advisory lock, replay lookup and `tool_requests` insert; unreachable NULL checks removed; verification SQL proves whitespace-padded keys collapse to one ticket/one tool_requests row. | Local tests + hosted `phase4_verification.sql` HTTP 201 |
| CR-04-04 | Low | Probe CLI had no fetch timeout and weaker pass criteria than runbook | `d57271a` | Added 10 s AbortController timeout with sanitized timeout/failure errors; `ticket_create`/`ticket_duplicate`/`ticket_lite`/`hook_lite`/`hook_full` expectations tightened to runbook parity (duplicate:true, exact `EMPTY_CALLER_CONTEXT`, allowlisted enum/presence fields); tests extended. | Local tests + all stricter hosted probes exit 0 |
| CR-04-05 | Low | Probe CLI accepted credentialed `--base-url` (echoed in dry-run) and read real secret env values during dry-run | `d57271a` | Rejects base URLs with username/password (flag-only error, no echo); dry-run uses fixed placeholders without touching `TOOL_SECRET`/`CRON_SECRET` env values; dry-run URL sanitized; tests added. | Local tests + hosted dry-run exit 0 |
| CR-04-06 | Low | LIVE-03 inline-secret scan missed `secret`, `client_secret`, `auth.value`, `headers['x-tool-secret']` et al. | `52efc2a` | Broadened recursive key matching with metadata allowlist and auth/headers non-metadata string detection; mutation tests added for secret/client_secret/webhook_secret/credential/auth.value/auth.secret/auth.tokens/headers; expected snapshots still pass. | Local tests |
| CR-04-07 | Info | Runbook wording imprecisions (P4-08 VIP implication, keep-warm `ok` field, P4 BLOCKED rows missing Step 5 version prerequisite) | `1e49270` | P4-08 clarifies VIP stays in bundle and is never emitted (nine variables); keep-warm response lists `ok:true`; Step 6 intro and P4-01..P4-09 BLOCKED observations list both missing Vobiz telephony and uncommitted Step 5 agent versions/tool-hook config (hook-probe version for P4-07..P4-09); Step 8 statuses unchanged (18 pass / 13 BLOCKED). | Runbook static tests |

## Post-fix verification

- **Local tests:** Phase 4 all 11 files → **121 pass, 0 fail**; full suite `node --test tests` → **376 pass, 0 fail**; Phase 3 suite → **116 pass, 0 fail**; frozen migrations `001`–`010` and `supabase/agent/staging/**` untouched.
- **Hosted test project (`wbuqyyyucicobxygadfq`, non-production):** updated `011_apply_inbound_result.sql` then `012_live_call.sql` re-applied HTTP 201; updated `supabase/tests/phase4_verification.sql` (new section 9) ran HTTP 201 with no exceptions using an in-transaction cleanup prefix so the preserved synthetic probe rows did not collide with verification fixtures (prefix rolled back; probe rows remained 2 tool tickets T-0045/T-0046, 2 tool_requests, 1 synthetic probe call); `live-call` redeployed ACTIVE verify_jwt false version 10 (picks up overnight fix); `keep-warm` unchanged v1.
- **Strict hosted probes re-run (all exit 0):** `ticket_create` estimate T-0045 and complaint T-0046 mode on (duplicate:true on replay); `ticket_duplicate` both 200 same ticket T-0045 `duplicate:true` `same_ticket:true`; `ticket_wrong_secret` 401; `ticket_lite` mode lite plain noted reply no ticket number; `hook_lite` nine keys `empty_context_match:true`; `hook_full` nine keys safe enums + synthetic context; `warm` 200; `keep_warm` 200 `live_ok:true` `live_status:200` `latency_ms:218`; endpoint modes restored `TICKET_TOOL_MODE=on`, `START_HOOK_MODE=off`.
- **Step 8 runbook:** statuses remain **18 pass / 13 BLOCKED**; `versions.json` slots remain `pending-commit` (no new agent version committed). The 13 BLOCKED rows are manual/environmental: LIVE-03 launch/probe audits x2 + launch/probe agent version commits x2 (Sarvam MCP server refuses attaching stored credential to non-allowlisted URL; user must select `x-tool-secret` credential in Sarvam console, configure/commit versions, export snapshots, run audit CLI), and P4-01..P4-09 real-phone calls x9 (Phase 2 Vobiz staging number/deployment missing; P4-07..P4-09 also need hook-probe version). P4-10 keep-warm operator probe passed.

**Open/won't-fix:** no code-review findings open or deferred. Residual manual blockers are tracked in `docs/runbook-phase4.md` Step 8 and carried to Phase 5/9 handover.

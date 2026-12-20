---
phase: 04-live-ticket-tool-hook-shell-call-path-safety
reviewed: 2026-12-19T15:05:00Z
depth: deep
files_reviewed: 32
files_reviewed_list:
  - supabase/migrations/012_live_call.sql
  - supabase/tests/phase4_verification.sql
  - supabase/functions/_shared/tool-request.ts
  - supabase/functions/_shared/live-tool-handler.ts
  - supabase/functions/_shared/live-store-supabase.ts
  - supabase/functions/_shared/caller-context.ts
  - supabase/functions/_shared/live-hook-handler.ts
  - supabase/functions/_shared/keep-warm.ts
  - supabase/functions/_shared/review-list.ts
  - supabase/functions/_shared/agent-config-audit.ts
  - supabase/functions/live-call/index.ts
  - supabase/functions/keep-warm/index.ts
  - supabase/agent/phase4/tool-config.json
  - supabase/agent/phase4/hook-config.json
  - supabase/agent/phase4/versions.json
  - supabase/agent/phase4/expected-launch-config.json
  - supabase/agent/phase4/expected-hook-probe-config.json
  - scripts/live-config-audit.ts
  - scripts/live-probe.ts
  - supabase/staging/fixtures/live-probe-fixtures.json
  - docs/runbook-phase4.md
  - tests/phase4-ticket-tool.test.mjs
  - tests/phase4-live-store.test.mjs
  - tests/phase4-live-entries.test.mjs
  - tests/phase4-migration-static.test.mjs
  - tests/phase4-caller-context.test.mjs
  - tests/phase4-keep-warm.test.mjs
  - tests/phase4-review-list.test.mjs
  - tests/phase4-agent-package.test.mjs
  - tests/phase4-config-audit.test.mjs
  - tests/phase4-live-probe.test.mjs
  - tests/phase4-runbook.test.mjs
findings:
  critical: 0
  high: 0
  medium: 2
  low: 4
  info: 1
  total: 7
status: issues_found
---

# Phase 4: Code Review Report - Live Ticket Tool, Hook Shell & Call-Path Safety

**Verdict:** **issues_found** - the Phase 4 slice is well structured and security-conscious (constant-time header auth before any body/store work, zero-DB `lite`/`off` paths, always-calm 200 fallbacks with no `error` key, timer-cleaned timeout races, PII-free logs, service-role-only `SECURITY DEFINER` SQL with pinned `search_path`, `security_invoker` review view, safe probe/audit CLIs, honest runbook). All 11 Phase 4 test files (119 tests) and the full local suite (374 tests) pass, frozen migrations 001-011 and Phase 2 `supabase/agent/staging/**` are untouched, and the 18 pass / 13 BLOCKED hosted checkpoint is reported honestly. However there are **2 medium**, **4 low** and **1 info** findings: an overnight-window calendar-day bug in the caller-context evaluator (with a test that codifies the wrong semantics), a concurrent merge/reopen race in `apply_ticket_tool` that can downgrade ticket priority and duplicate events, an idempotency-key trim inconsistency in the SQL, and probe-CLI robustness/assertion/URL hygiene gaps.

**Note on hosted checkpoint:** All hosted observations are **orchestrator-reported** (Step 8 of `docs/runbook-phase4.md`) and were **not re-executed** by this review. No `.env.local`, credentials, network or hosted database access was used. The 13 BLOCKED rows (LIVE-03 launch/probe audits x2, launch/probe version commits x2, P4-01..P4-09 real-phone calls x9) are treated as documented manual/environmental blockers (Sarvam MCP credential allow-list refusal; missing Phase 2 Vobiz staging number/deployment), not code defects, except where the runbook text is imprecise (see CR-04-07).

---

## Findings Summary

| ID | Severity | Category | File:Line | Issue | Impact | Suggested Fix | Requirement / Threat |
|---|---|---|---|---|---|---|---|
| CR-04-01 | **Medium** | Bug / correctness | `supabase/functions/_shared/caller-context.ts:180-227, 253-263` (test: `tests/phase4-caller-context.test.mjs:267-283`) | Overnight windows (`close < open`) are applied to **the same calendar day's** row: 00:00-02:00 is attributed to the row whose `day_of_week`/`days` is the current day, not the previous day. Verified: Sunday row `22:00→02:00` at Monday 01:00 IST returns `unknown`; Friday 01:00 IST is asserted `open`; rota `days:[0], 22:00→02:00` is `no` at Monday 01:00 and `yes` at Sunday 23:00. | Business-hours/rota entered by the client as a cross-midnight window (e.g. 22:00-02:00) report the wrong `business_status` and `transfer_available`/`transfer_number` between 00:00 and close, and overnight shifts listed on their start day vanish after midnight. Dormant at launch only because `business_hours`/`staff_directory` are empty. | Treat an overnight window as spanning into the next day: for `minutes < close`, match the **previous** day's row (and for rota require previous day `(dow+6)%7` in `days`); for `minutes >= open`, match today's row. Update test 4/6 assertions (Friday 22→02 covers Saturday 01:00, not Friday 01:00) and add cases for both sides of midnight. | LIVE-05, LIVE-06, CALLER-04 (FOLLOW-09); T-4-08 |
| CR-04-02 | **Medium** | Bug / data integrity (concurrency) | `supabase/migrations/012_live_call.sql:139-144, 252-332` (also compare 011 merge/reopen) | Advisory lock key is only `tool:interaction_id:digest`, so two concurrent tool calls for the same contact with different interaction ids (or changed args digest) — or a live tool call racing the post-call `apply_inbound_result` — do not serialise. `select ... into v_merge_ticket` / `v_reopen_ticket` has **no `FOR UPDATE`**, and the dedupe `if not exists` on `ticket_events` is check-then-insert. The priority CASE uses the **stale** `v_existing_rank` read before the update. | Concurrent calls can insert duplicate identical `repeat_call`/`reopen` events; a lower-priority concurrent update can overwrite a priority raised to `urgent` by another (e.g. `urgent` → `high`) because the stale rank says `normal→high is a raise`; reopen can double-increment/duplicate events. `urgent` complaint priority is a TICKET-02 requirement. | Add `for update` to both merge/reopen ticket selects (holding the row lock across the event check + update), and compute the priority comparison against the current row inside the UPDATE (e.g. rank `t.priority` in the CASE, not `v_existing_rank`). Alternatively take an advisory lock over contact+type. Add a two-session/verification note for priority monotonicity and event dedupe. | LIVE-02, LIVE-04, TICKET-02/03/06/07/09; T-4-02 |
| CR-04-03 | **Low** | Bug / idempotency normalisation + dead code | `supabase/migrations/012_live_call.sql:117-131, 139-144, 148-154, 363-371` | `v_interaction_id`/`v_digest` are `btrim`-validated but **never used**; the advisory lock, replay lookup and `tool_requests` insert all use the raw `p_interaction_id`/`p_args_digest`. The two `is null` checks at 121-123 and 129-131 are unreachable after `coalesce`/`btrim`. | Service-role/direct RPC inputs (or a provider `interaction_id` with surrounding whitespace) treat `' x '` and `'x'` as different idempotency keys and create two tickets; the handler trims `interaction_id` before calling the RPC, so Phase 3 `apply_inbound_result` linking on the raw provider interaction id could also miss a trimmed tool row. | Use `v_interaction_id` and `v_digest` in the lock, lookup and insert (or reject inputs where `btrim(v) <> v`); store the trimmed values; delete the unreachable NULL checks. Add a whitespace-key duplicate proof to verification SQL. | LIVE-02, TICKET-10; T-4-02 |
| CR-04-04 | **Low** | Robustness / verification tooling | `scripts/live-probe.ts:634-657, 514-548, 662-672` | The probe CLI's `fetch` has **no timeout/AbortSignal**, so a hung endpoint (the P4-05 slow/down drill) hangs the operator terminal indefinitely. Scenario assertions are weaker than the runbook: `ticket_duplicate` exits 0 if both responses are 200 with the same ticket number even when `duplicate` is `false`; `hook_lite`/`hook_full` only check nine key names, not `hook_lite` empty safe defaults or `hook_full` safe enum values. | Operator CLI can hang with no diagnostic; a regression that stops setting `duplicate:true` or returns non-empty/dangerous values in `hook_lite`/`hook_full` can still exit 0 and be reported as a pass. | Wrap each `fetch` with `AbortSignal.timeout(...)`/`AbortController` + `clearTimeout`, report a sanitized timeout error and exit 1. Require `second.duplicate === true` (and `first.duplicate === false` unless already duplicated), `hook_lite` deep-equals `EMPTY_CALLER_CONTEXT`, and `hook_full` allowlisted enum values in `scenarioExpectationMet`; extend CLI tests. | OPS-05, LIVE-06; T-4-11 |
| CR-04-05 | **Low** | Security hygiene / CLI URL & secret handling | `scripts/live-probe.ts:182-197, 585-587, 360-382` | `parseLiveProbeArgs` accepts a `--base-url` with URL userinfo (`https://user:pass@host/...`; confirmed `new URL` accepts and preserves it) and does not restrict host/port; dry-run prints `url` verbatim, and fetch errors include the URL, so credentials could be echoed to stdout/stderr. `--dry-run` also reads the real `TOOL_SECRET`/`CRON_SECRET` env values into request headers (not printed) even though it should need no secrets. | Credential leakage into terminal output/logs if an operator supplies a credentialed URL; unnecessary exposure of real secret values in the dry-run request objects (defence-in-depth deviation from "no secret needed"). | Reject `parsedBase.username`/`parsedBase.password` (and optionally non-default ports / non-`supabase.co` hosts unless explicitly intended) with a flag-only error; in `args.dryRun` use fixed placeholders unconditionally without reading `process.env`. Add tests. | T-4-11, PRIV-04, SEC-03 |
| CR-04-06 | **Low** | Security / audit coverage | `supabase/functions/_shared/agent-config-audit.ts:62-63, 196-205` | Inline-secret detection only matches exact keys `secret_value|api_key_value|api_key|password|token|bearer|authorization|cookie` with a non-empty string. A hosted snapshot carrying an inline secret under `secret`, `client_secret`, `auth.value`, a `headers` map (`{"x-tool-secret":"..."}`), or similar keys passes LIVE-03 audit. | The LIVE-03 gate can approve a snapshot containing an inline secret under a common alternate shape; if the operator keeps/shares that snapshot the secret can leak. (The audit output itself does not echo the value.) | Broaden the recursive scan to key patterns matching `secret|api[_-]?key|token|passwd|password|bearer|authorization|cookie|credential` while excluding documented metadata keys (`secret_env`, `header_name`, `type`, `auth.type`) and treat non-empty string values under `auth`/`headers` other than metadata as `inline_secret_present`; add mutation tests. | LIVE-03, SEC-03 |
| CR-04-07 | **Info** | Documentation accuracy | `docs/runbook-phase4.md:62, 230, 339-348` | Three wording/status inaccuracies: (a) P4-08 says "blocked/VIP/last summary/open ticket supplied" but `is_vip` is intentionally **not** emitted (nine variables only, read in bundle); (b) keep-warm described as returning "`live_ok`, `live_status` and `latency_ms` only" while the body also includes `ok:true`; (c) all P4-01..P4-09 BLOCKED cells attribute the block solely to the missing Phase 2 Vobiz number/deployment, omitting that real calls also require the uncommitted launch/hook-probe agent versions + tool/hook config from Step 5 (itself BLOCKED on Sarvam console credential selection), with P4-07..P4-09 requiring the hook-probe version. | Operators reading the results table may think VIP is passed to the agent (privacy/prompt expectation mismatch) and may attribute the P4 blockers only to telephony, obscuring the second prerequisite. | Reword P4-08 to omit VIP (or say VIP stays in the bundle and is not emitted); say keep-warm returns `ok`, `live_ok`, `live_status`, `latency_ms`; add the Step 5 version/config dependency alongside the Vobiz dependency in the P4-01..P4-09 rows (and Step 6 intro). | LIVE-05/OPS-05/runbook honesty |

---

## Detailed Findings and Evidence

### CR-04-01 - Overnight hours/rota windows are evaluated on the wrong calendar day (Medium)

**Evidence (`supabase/functions/_shared/caller-context.ts`):**

- `minutesWithinWindow` (lines 180-191) treats `fromMinutes > toMinutes` as an overnight window (`minutes >= from || minutes < to`), which is correct only if the row in question represents the shift that **started the previous night** when `minutes < to`.
- `computeBusinessStatus` (lines 210-224) first selects the row whose `day_of_week` equals **today's** IST weekday, then applies that row's overnight window to today's minutes. So a Sunday row `22:00→02:00` is used at Sunday 00:00-02:00 and Sunday 22:00-24:00, and Monday 01:00 falls through to **Monday's** row (missing → `unknown`), not Sunday's shift.
- `selectRotaTransfer` (lines 254-263) similarly requires `row.days` to contain **today's** weekday before checking the overnight window, so a rota row `days:[5], from 17:00, to 02:00` stops matching after midnight.

Local reproduction (read-only Node probe):

```
computeBusinessStatus([{day_of_week:0, open_time:'22:00:00', close_time:'02:00:00', closed:false}], [], 2026-12-20T19:30:00Z /* Mon 01:00 IST */) => 'unknown'
selectRotaTransfer({settings:{transfer_enabled:true}, contact:null, staff_directory:[{days:[0], from_time:'22:00:00', to_time:'02:00:00', phone_e164:'+919000000001', active:true}]}, 2026-12-20T19:30:00Z, 'open') => { available: 'no', number: '' }
same rota at 2026-12-20T17:30:00Z /* Sun 23:00 IST */ => { available: 'yes', number: '+919000000001' }
```

**Test codification:** `tests/phase4-caller-context.test.mjs:267-283` (test 4) asserts Friday 01:00 IST is `open` for a Friday `22:00→02:00` row and Saturday 01:00 is `unknown` — i.e. the early-morning half is assigned to the wrong day. Test 6 (`overnightBundle`) only tests Friday 17:30 IST, so it never exercises the post-midnight half. The `overnight supported` claim in the module comment and plan is therefore misleading for a real cross-midnight shift/hours window.

**Impact:** Once the client enters business hours or a staff rota with a cross-midnight window (a natural convention for late-night shifts / 24h-style hours), `business_status` reports `unknown`/`closed` and `transfer_available` reports `no` after midnight, and may report `open`/available at 00:00-02:00 on a day whose previous day's row does not cover it. Tables are empty at launch (verified in `phase4_verification.sql`), so this is dormant until hours/rota rows are entered.

**Fix direction:** For a row with `close < open`: match the pre-midnight portion (`minutes >= open`) against the current day's row, and the post-midnight portion (`minutes < close`) against the **previous** day's row (for `business_hours`, the row with `day_of_week = (dow+6)%7`; for `staff_directory`, a row whose `days` contains `(dow+6)%7`, or treat `days` explicitly as shift-start days and document it). Update test 4/6 to assert Saturday 01:00 for a Friday 22:00→02:00 row and `closed`/`no` for Friday 01:00 when Thursday has no row.

---

### CR-04-02 - Concurrent merge/reopen can duplicate events and downgrade raised priority (Medium)

**Evidence (`supabase/migrations/012_live_call.sql`):**

- Lines 139-144: `pg_advisory_xact_lock(hashtextextended(p_tool || ':' || p_interaction_id || ':' || p_args_digest, 0))`. Two calls with different interaction ids, or the same call with a different normalised-args digest (e.g. the agent calls `create_ticket` twice with different summaries), take **different** locks. The post-call `apply_inbound_result` (011) takes no such lock either.
- Lines 253-261 and 291-299: `select t.* into v_merge_ticket/v_reopen_ticket ... order by ... limit 1;` — no `FOR UPDATE`. Two concurrent transactions can both select the same open/resolved ticket.
- Lines 264-274 and 317-327: `if not exists (select 1 from public.ticket_events ... kind='repeat_call'/'reopen' ...)` followed by `insert`. Under READ COMMITTED both transactions can pass the check and insert identical events (same summary body, `call_id null`).
- Lines 276-286 and 302-315: `v_existing_rank` is computed from the pre-update snapshot, then the UPDATE uses `when v_priority_rank > v_existing_rank then v_priority else t.priority end`. If T1 raises `normal → urgent` and T2 (concurrent, priority `high`) had read `normal` (rank 2) before T1 committed, T2 sees `3 > 2` and sets `priority = 'high'`, **downgrading** the ticket from `urgent`. The event/update also runs without holding a row lock on the ticket.

**Impact:** Ticket events lose audit integrity (duplicate `repeat_call`/`reopen` rows) and a TICKET-02 priority raise can be undone by a concurrent call. Bounded to concurrent calls for the same contact within the merge window, but the live tool and the post-call webhook can overlap across one call boundary. The existing `phase4_verification.sql` merge/reopen proofs are single-session serial calls and do not cover this.

**Fix direction:** Add `for update` to both ticket `select ... into` statements so the event existence check and update happen while holding the row lock; compute the raise against the current row's priority inside the UPDATE (e.g. a CASE on rank of `t.priority`) rather than the stale `v_existing_rank`; and consider a partial unique index or a contact+type advisory lock to serialise merges for the same contact/type. Mirror the stale-rank fix in the same shared logic if 011 later changes.

---

### CR-04-03 - Idempotency key trims for validation but stores/locks raw values; unreachable NULL checks (Low)

**Evidence (`supabase/migrations/012_live_call.sql`):**

```
117  v_interaction_id := btrim(coalesce(p_interaction_id, ''));
118  if v_interaction_id = '' then raise exception 'invalid_interaction_id'; end if;
121  if p_interaction_id is null then raise exception 'invalid_interaction_id'; end if;  -- unreachable
125  v_digest := btrim(coalesce(p_args_digest, ''));
129  if p_args_digest is null then raise exception 'invalid_args_digest'; end if;          -- unreachable
139-144  pg_advisory_xact_lock(hashtextextended(... coalesce(p_interaction_id,'') ... coalesce(p_args_digest,'')))
148-154  where tr.interaction_id = p_interaction_id ... and tr.args_digest = p_args_digest
363-371  values (p_tool, p_interaction_id, v_args, v_response, v_args, p_args_digest, true, null)
```

`v_interaction_id` and `v_digest` are validated and then unused. `apply_ticket_tool('create_ticket', ' x ', ..., 'd1')` and `('create_ticket', 'x', ..., 'd1')` hash to different advisory locks, miss each other's replay lookup, and can create two tickets/`tool_requests` rows for the same logical key. The handler trims `interaction_id` in `normaliseTicketArguments` before the RPC, so a whitespace-bearing provider interaction id would also diverge from the raw id used by Phase 3's `apply_inbound_result` link query. The two `is null` checks can never fire because `coalesce(...,'')`/`btrim` already converted NULL to `''` and the preceding check raised.

**Fix direction:** Use `v_interaction_id` and `v_digest` in the advisory lock, replay lookup and `insert into tool_requests`, storing the trimmed values; remove the unreachable null checks (or drop `coalesce` and keep explicit null checks). Add a whitespace-key duplicate assertion to `phase4_verification.sql`.

---

### CR-04-04 - Probe CLI has no request timeout and weaker pass criteria than the runbook (Low)

**Evidence (`scripts/live-probe.ts`):**

- Lines 634-657: `const response = await fetch(request.url, init);` / `await response.text();` with no `AbortSignal`/timeout. If a hosted function hangs or the network stalls (the exact P4-05 slow/down drill), the CLI waits indefinitely.
- `scenarioExpectationMet` lines 536-540: for `hook_full` and `hook_lite` it only checks `variable_keys.length === 9` and that the nine names are included; it does not require `hook_lite` to return the safe defaults (`caller_known:'no'`, `business_status:'unknown'`, `transfer_available:'no'`, `is_blocked:'no'`, empty strings) or `hook_full` to return allowlisted enum values, although `docs/runbook-phase4.md:128-129` states those as the expected results.
- Lines 662-672: `ticket_duplicate` exit 0 requires `first.http_status === 200 && second.http_status === 200 && sameTicket`; it never requires `duplicate === true` on the repeat (runbook line 115 expects `duplicate:true`). A regression that returns the same ticket number with `duplicate:false` would still exit 0.

**Impact:** Operator tooling can hang with no safe failure, and can report a false pass for important LIVE-06/duplicate behaviours. This is tooling-only (product handlers already return the correct values in unit tests), hence Low.

**Fix direction:** Wrap the fetch loop in an `AbortController` with a bounded timeout (e.g. 10 s; clear the timer in `finally`) and map aborts to a sanitized `Error: probe request timed out` + exit 1. In `scenarioExpectationMet`, require `second.duplicate === true` for duplicate, deep-equal `EMPTY_CALLER_CONTEXT` (imported from `caller-context.ts`) for `hook_lite`, and valid enum values in `hook_full`; extend `phase4-live-probe.test.mjs` to cover a hanging fetch (injected) and failing expectations. (No network in tests.)

---

### CR-04-05 - Probe CLI accepts credentialed base URLs and reads secrets during dry-run (Low)

**Evidence (`scripts/live-probe.ts`):**

- Lines 182-197 validate only `https:` protocol, non-empty, no query/hash; `parsedBase`'s `username`/`password` and host/port are not checked. Local check:

```
new URL('https://user:pass@abc.supabase.co/functions/v1') -> OK username=user password=pass host=abc.supabase.co
```

  `summariseDryRun` (line 376) prints `request.url` verbatim (e.g. `https://user:pass@.../live-call/warm`), and Node `fetch` error messages can echo the URL, so a pasted/accidental credentialed base URL leaks credentials to terminal output/logs.
- Lines 585-587: in `--dry-run`, `toolSecret = process.env.TOOL_SECRET || 'dry-run-placeholder'` and the same for `CRON_SECRET`. Real secret env values are read and injected into request header objects even though dry-run needs none (only header names are printed), contradicting "needs no secret" in line 18 and the plan.

**Fix direction:** In `parseLiveProbeArgs`, reject `parsedBase.username !== '' || parsedBase.password !== ''` with a flag-only error (and consider rejecting non-default ports / non-`*.supabase.co` hosts unless intentionally allowed); in dry-run always use fixed placeholder strings without touching `process.env` (or skip secret resolution entirely since `summariseDryRun` only prints header names). Add tests for credentialed base URLs and for dry-run not reading env values.

---

### CR-04-06 - Inline-secret scan in LIVE-03 audit misses common alternate key shapes (Low)

**Evidence (`supabase/functions/_shared/agent-config-audit.ts:62-63, 196-205`):**

```
INLINE_SECRET_KEY_RE = /^(secret_value|api_key_value|api_key|password|token|bearer|authorization|cookie)$/i
...
if (INLINE_SECRET_KEY_RE.test(key) && typeof entry === 'string' && entry.trim() !== '') return true;
```

Keys such as `secret`, `client_secret`, `webhook_secret`, `auth.value`, `auth.secret`, or a headers map `{"x-tool-secret": "<value>"}` (key `x-tool-secret` does not match the anchored regex; `headers` is a nested object so the leaf key `x-tool-secret` is checked against the regex and fails) are not flagged. The inline scan therefore does not catch every realistic inline-secret shape an exported/transcribed snapshot might contain.

**Impact:** Defence-in-depth gap in the manual LIVE-03 audit gate; audit output never echoes values, but a snapshot with an inline secret under `value`/`secret`/`x-tool-secret` could be approved as `ok:true`. Tests only mutate `secret_value`/`password`/`token`/`bearer`.

**Fix direction:** Broaden the recursive detector: match key names against `/(secret|api[_-]?key|token|passwd|password|bearer|authorization|cookie|credential)/i` with an explicit allowlist of metadata keys (`secret_env`, `header_name`, `type`), and treat a non-empty string under an `auth`/`headers`/`headers.*` value (other than allowed metadata) as `inline_secret_present`. Add mutation tests for `secret`, `client_secret`, `auth.value`, and `auth.headers['x-tool-secret']`.

---

### CR-04-07 - Runbook wording/status attribution imprecisions (Info)

**Evidence (`docs/runbook-phase4.md`):**

- Line 230 (P4-08): "caller identity, business status, rota transfer target, blocked/**VIP**/last summary/open ticket supplied in one round trip" — `caller-context.ts` intentionally **never emits** `is_vip` (nine variables only; `caller_context_bundle` includes it but it is ignored). The runbook elsewhere correctly lists the nine variables; this cell implies VIP reaches the agent.
- Line 62: "returns HTTP **`200`** with `live_ok`, `live_status` and `latency_ms` only" — actual keep-warm body is `{ok:true, live_ok, live_status, latency_ms}` (`keep-warm.ts:128`). Row 334 does show `ok:true`.
- Lines 339-348 (P4-01..P4-09 BLOCKED cells): each attributes the block solely to "Phase 2 Vobiz staging number/deployment missing". P4-01..P4-09 also depend on the launch/hook-probe agent versions and tool/hook config from Step 5 (hosted agent remains baseline `app_version 3`, slots pending/null, blocked on Sarvam console credential selection), and P4-07..P4-09 require the hook-probe version. Step 5 rows record that blocker, but the P4 rows do not mention it.

**Fix direction:** Remove "VIP" from the P4-08 expected observation (or state VIP stays in the bundle and is not an emitted variable); add `ok` to line 62's field list; in the P4-01..P4-09 rows (and Step 6 intro), list both blockers — missing Vobiz telephony **and** uncommitted Step 5 versions/tool config (hook-probe version for P4-07..P4-09) — or reference the Step 5 BLOCKED rows explicitly.

---

## Verified Strengths / Coverage Summary

**Security & auth (tool / hook / keep-warm)**
- `live-tool-handler.ts` and `live-hook-handler.ts` reject misconfigured secret/mode with a constant 500, non-POST with 405, and missing/wrong `x-tool-secret` with 401 via `constantTimeEqualString` **before any body read or store call**; tests assert zero store calls. `lite`/`off` modes return fixed safe bodies with zero store calls and (for hook) without reading the body. `full` makes exactly one `caller_context_bundle` call; `on` makes exactly one `apply_ticket_tool` call inside `Promise.race` timeout races with timers cleared in `finally`. Any malformed JSON, invalid args, store error/throw, bad result or timeout yields HTTP 200 calm/default JSON with **no `error` key**; success shapes carry only `ok/ticket_id/ticket_number/reply/duplicate/mode` or the exact nine variables. `is_vip` is never emitted. Logs only carry tool/outcome/mode/duplicate/keys/ms through `safeLog` (plus `redactPii`), never phone/summary/name/secret, verified by console-capturing tests.
- `keep-warm.ts` checks constant-time `x-cron-secret` before any fetch, makes one GET to the injected https URL with an `AbortController` timeout + race, returns `{ok, live_ok, live_status, latency_ms}` only, and never logs or returns the URL/secret. Entry reads only `SUPABASE_URL`/`CRON_SECRET`, validates https, builds `/functions/v1/live-call/warm`; `/warm` is an auth-free constant GET/HEAD response with zero DB/store access, and unknown routes 404. No pg_cron/job_runs/alerts code exists in Phase 4.
- Edge entries are thin: pinned `npm:@supabase/supabase-js@2.120.1`, env names only (`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `TOOL_SECRET`, `TICKET_TOOL_MODE`, `START_HOOK_MODE`; keep-warm `SUPABASE_URL`, `CRON_SECRET`), no console/fetch/`.from(`/JWT checks/secret literals, constant misconfigured response with no interpolation.

**SQL migration 012 & verification SQL**
- `apply_ticket_tool` and `caller_context_bundle` are plpgsql `SECURITY DEFINER` with `set search_path = ''`, schema-qualified tables/types, no dynamic SQL, EXECUTE revoked from public/anon/authenticated and granted only to `service_role`. `v_review_block_suggestions` is `WITH (security_invoker = true)`, SELECT only to authenticated, anon revoked, and the existing `calls` RLS (`calls_select_active_non_viewer`) gates rows (viewers get zero rows; Phase 5 owns UI masking, no policy change). Indexes are `IF NOT EXISTS`; grants/replacements are re-runnable; no scheduling.
- `apply_ticket_tool` validates tool/ids/args, serialises same-key requests with an advisory lock, replays stored responses with `duplicate:true` without new rows, resolves/creates contacts only from a valid E.164 `caller_number` (withheld/blank → `contact_id NULL`, no anonymous contact), writes `source='tool'`/`source_call_id NULL`, validated type/priority, 1000-char summary, 12 allowlisted detail fields matching 011, SLA `due_at` only when configured, merge/reopen only when `merge_tickets_hours > 0` with repeat/reopen events, and a `tool_requests` row whose `response` carries `ticket_id`/`ticket_number`/`reply`/`ok`/`duplicate` matching Phase 3's link query (hosted read-only query confirmed the tool ticket linked to the call after the signed webhook with zero duplicate `post_call` ticket).
- `caller_context_bundle` returns exactly the six allowlisted keys, tolerates null/blank/unknown phone, filters `staff_directory` to active rows, orders hours/holidays/staff, and defaults settings when missing. Verification SQL is one `BEGIN ... ROLLBACK`, synthetic `+9190000000xx` only, DO-block-only DML/DDL, covers grants/definitions/defaults, create/duplicate/rejected/new-key/withheld/SLA/merge/reopen/priority/dedupe, bundle six keys known/unknown/null, and the >10-per-IST-day view boundary (11 suggested, 10 not, split-day not, outbound/withheld excluded). Phase 3 tests and frozen migrations 001-011 remain untouched.

**Pure modules / review-list / agent package / CLIs**
- `tool-request.ts` is pure erasable TS importing unchanged `ticketPriority`/`normalisePhoneE164`; caller identity comes only from call-context fields; ticket type/urgency/sentiment/detail normalisation, summary fallback, stable recursive key-sorted JSON, lowercase SHA-256 digest excluding `interaction_id`, exact reply/timeout constants; never mutates frozen input. `review-list.ts` reuses `istDateFromTimestamp`, flags strictly `>10` per IST day, excludes outbound/withheld/invalid rows, and sorts deterministically, matching the 012 view contract (view groups raw stored phone; helper trims blank phones — acceptable as stored phones are normalised E.164/null). `agent-config-audit.ts` validates placeholder-aware https URLs (concrete `*.supabase.co` parsed with `new URL`, placeholder host matched explicitly; no userinfo/query/hash/port/suffix-trick host), only `create_ticket`, exact 26 output variables in all three shapes, nine ordered hook variables, locked built-ins, null on-end hook/transfer, canonical-key precedence/aliases, secret-free summary/violations, never throws. `scripts/live-config-audit.ts` is guarded, env-free, network-free, prints only the safe verdict, exits 0/1 correctly, never echoes config. `scripts/live-probe.ts` covers all eight scenarios, uses `CALM_FAILURE_REPLY`/`LITE_TICKET_REPLY`, keeps secrets in guarded main only, uses a fixed wrong-secret literal, has a single fetch after dry-run, reduces responses to allowlisted booleans/enums/key names and never raw reply/name/phone/secret; findings CR-04-04/05 note the remaining gaps. Fixtures are synthetic-only and `supabase/agent/phase4/*.json` leave `supabase/agent/staging/**` untouched (verified empty diff).

**Runbook / scope / tests**
- Runbook has who-does-what and secrets/privacy banners, correct Step 1/2 order and JWT-off deploy commands, exact routes/env/header/secret names, all eight probe scenarios and lite/fallback drills, audit schema/aliases, MCP/console version steps retaining the Nagaraj prompt with flagged disclosure/unconfirmed-specifics deviations and no fabricated `app_version`, P4-01..P4-10 matrix, read-only queries, and an honest Step 8 table: 18 `pass` rows + 13 `BLOCKED` rows (LIVE-03 audits x2, version commits x2, P4-01..P4-09 x9), `versions.json` slots cleanly `pending-commit` with null `sarvam_app_version`/`committed_at`, no secret values/pasted secrets, no pg_cron schedule (JOB-10 carry-over explicit). No `TODO`/`TBD`/secret-shaped literals/env-file reads. `docs/runbook-phase3.md` differs from the baseline only by the pre-existing Phase 3 checkpoint commit `9529422`, not a Phase 4 edit. No npm/package/lock changes; no Phase 5 implementation (untracked Phase 5 planning files ignored).
- Tests (11 files, 119 tests) are non-vacuous and cover constants, normaliser/digest purity/determinism, every handler auth/mode/fallback/timeout/no-error/no-PII path, store RPC allowlists/sanitisation, entry static source constraints, migration 012 static/security/frozen-file checks, verification SQL rollback/synthetic/no-bare-DML checks, complete config-audit mutation matrix (URL/secret/builtins/output vars/hook/hosted aliases/canonical precedence/CLI smoke), probe helpers/dry-run/secret privacy, keep-warm abort path, review-list boundary/IST midnight, runbook coverage/status honesty, and no real phone/secret literals. Gaps noted: `phase4_verification.sql` runs as the SQL-editor owner, so it does not exercise the `security_invoker` view as an `authenticated` viewer vs non-viewer role; no verification proof for CR-04-01 (overnight), CR-04-02 (concurrency) or CR-04-03 (whitespace key); `hook_lite`/`hook_full`/`ticket_duplicate` CLI pass criteria are weaker than runbook expectations (CR-04-04).

---

## Test Run Summary

| Check | Command | Result |
|---|---|---|
| All 11 Phase 4 test files | `node --test tests/phase4-ticket-tool.test.mjs tests/phase4-live-store.test.mjs tests/phase4-live-entries.test.mjs tests/phase4-migration-static.test.mjs tests/phase4-caller-context.test.mjs tests/phase4-keep-warm.test.mjs tests/phase4-review-list.test.mjs tests/phase4-agent-package.test.mjs tests/phase4-config-audit.test.mjs tests/phase4-live-probe.test.mjs tests/phase4-runbook.test.mjs` | **119 tests, 119 pass, 0 fail** (duration ~12.6 s) |
| Full local suite | `node --test tests` | **374 tests, 374 pass, 0 fail** (duration ~20.7 s) |
| Frozen migrations / 012 history | `git diff --name-status a5d3e28..HEAD -- supabase/migrations`; `git log --oneline -- supabase/migrations/012_live_call.sql` | Only `A supabase/migrations/012_live_call.sql`; 001-011 untouched; 012 created once in `6e9f6e6` and not modified after (frozen) |
| Phase 2 staging package untouched | `git diff --name-status a5d3e28..HEAD -- supabase/agent/staging` | **empty** |
| Diff scope | `git diff --name-status a5d3e28..HEAD` | Only Phase 4 new source/config/CLI/tests/runbook/verification SQL + `.planning` Phase 3/4 artifacts + `ROADMAP.md`/`STATE.md` + `docs/runbook-phase3.md` (Phase 3 checkpoint commit `9529422`); no package/lock changes; no Phase 5+ implementation |
| Local edge probes (read-only) | `node --input-type=module -e` importing `caller-context.ts`; `node -e "new URL(...)"` | Confirmed CR-04-01 overnight outputs (`unknown` / `{available:'no'}` after midnight) and CR-04-05 credentialed base URL accepted by `new URL` |
| Hosted checkpoint | Orchestrator-reported in `docs/runbook-phase4.md` Step 8 (not re-executed) | 18 `pass` rows + 13 `BLOCKED` rows consistent with prompt; versions.json slots `pending-commit` with null app_version; no secret values recorded; no schedule created |

---

*Review performed read-only against source, tests and static analysis only; no `.env.local`, credentials, network or hosted database access was used. No source files were modified and nothing was committed (only this `04-REVIEW.md` was written).*

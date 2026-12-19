---
phase: 03-atomic-post-call-pipeline-call-recording
reviewed: 2026-12-19T00:00:00Z
depth: deep
files_reviewed: 28
files_reviewed_list:
  - supabase/migrations/010_pipeline_schema_additions.sql
  - supabase/migrations/011_apply_inbound_result.sql
  - supabase/tests/phase3_verification.sql
  - supabase/functions/_shared/webhook-signature.ts
  - supabase/functions/_shared/phone.ts
  - supabase/functions/_shared/privacy.ts
  - supabase/functions/_shared/scoring.ts
  - supabase/functions/_shared/wallet.ts
  - supabase/functions/_shared/quote-check.ts
  - supabase/functions/_shared/callback-time.ts
  - supabase/functions/_shared/inbound-payload.ts
  - supabase/functions/_shared/webhook-processor.ts
  - supabase/functions/_shared/webhook-store-supabase.ts
  - supabase/functions/webhook-sarvam/index.ts
  - supabase/functions/retry-events/index.ts
  - supabase/staging/fixtures/webhook-fixtures/inbound-webhook-fixtures.json
  - scripts/webhook-fixture.ts
  - docs/runbook-phase3.md
  - tests/phase3-webhook-security.test.mjs
  - tests/phase3-scoring-wallet.test.mjs
  - tests/phase3-inbound-payload.test.mjs
  - tests/phase3-migration-static.test.mjs
  - tests/phase3-webhook-handler.test.mjs
  - tests/phase3-webhook-store.test.mjs
  - tests/phase3-edge-entries.test.mjs
  - tests/phase3-fixtures.test.mjs
  - tests/phase3-fixture-cli.test.mjs
  - tests/phase3-runbook.test.mjs
findings:
  critical: 0
  warning: 10
  info: 2
  total: 12
  necessity: 0
status: issues_found
---

# Phase 3: Code Review Report — Atomic Post-Call Pipeline & Call Recording

**Phase:** `03-atomic-post-call-pipeline-call-recording`
**Reviewed:** 2026-12-19
**Depth:** deep (cross-file SQL bindings + TS/Deno handler + CLI/runbook/test contracts)
**Scope / commit range:** baseline `1729922` through `415926f` (Plans 03-01..03-04 Tasks 1–3; Plans 03-01/02/03 SUMMARYs read; 03-04 SUMMARY pending the hosted checkpoint). Frozen migrations `001`–`009` confirmed unchanged (`git diff --name-only 1729922 -- supabase/migrations/001..009` empty). `a384ebc` also carries two pre-staged docs files per the 03-02 SUMMARY deviation; no Phase 3 code was found in them.
**Verdict:** **issues_found** — implementation is well structured, security-first, and the full local suite passes (112/112), but there is one high-severity out-of-order data-corruption path, four medium-severity correctness/privacy/integration gaps (including the confirmed `--expired` clock-boundary test defect), and four low-severity hardening issues.

---

## Findings Summary

| ID | Severity | Category | File:Line | Issue | Impact | Suggested Fix | Requirement / Threat |
|---|---|---|---|---|---|---|---|
| CR-03-01 | **High** | Bug / correctness | `supabase/migrations/011_apply_inbound_result.sql:745-751` | Step (6) supersedes **every** other open callback follow-up for the contact regardless of call age; an out-of-order/late older event replaces a newer call's open callback. | Staff call the wrong (older) time/number; the newer callback request is marked `superseded` and lost from the open queue. Violates PIPE-02 "no field goes backwards on late/out-of-order events" and PIPE-06. | Supersede only callbacks whose source call is older than the current event (`source call started_at < coalesce(v_started_at, v_event_time)`), and skip/reject insertion if a newer open callback exists (or merge deliberately) so `one_open_callback` is not violated. Add a late-older-call verification test. | PIPE-02, PIPE-06; T-3-08/Pitfall 6 |
| CR-03-02 | **Medium** | Bug / verification security | `scripts/webhook-fixture.ts:238` (also comments `15-16`, `215-216`) | `--expired` uses `nowSec - 301` while the server accepts an inclusive ±300 s window (`webhook-signature.ts:155`). Any client/server `Math.floor` boundary or ≥1 s clock skew makes the `--expired` request valid (difference ≤ 300). Confirmed by the hosted observation: `--expired` returned 200 duplicate while explicit `-302/-305/-400` timestamps returned 401 expired. | The runbook's mandatory negative check can falsely pass as accepted (or appear to prove expiry is broken); an operator cannot distinguish clock skew from a real verification regression. Server security itself still rejects >300 s old deliveries. | Use a safe margin such as `nowSec - 330` (or `- 600`) in `buildSignedFixtureRequest` and export a constant; update comments, `tests/phase3-fixture-cli.test.mjs:208-209,508-510`, and runbook `docs/runbook-phase3.md:117,314`. Keep the server's inclusive 300 s boundary per plan/tests (`phase3-webhook-security.test.mjs:212-215`). | PIPE-01; T-3-01/T-3-13 |
| CR-03-03 | **Medium** | Bug / idempotency | `supabase/migrations/011_apply_inbound_result.sql:951-955, 982-986` | `mark_webhook_event_failed` and `mark_webhook_event_ignored` update any event row by id with no `state <> 'processed'` guard. A late/concurrent failure mark can flip a processed event back to `failed`/`ignored`. | On a later retry, `apply_inbound_result` no longer sees `processed`, so it re-runs the whole pipeline (breaking the replay short-circuit; for withheld callers see CR-03-04). | Add `and state <> 'processed'` to both updates (return current tries/row or raise `webhook_event_not_processed` when already processed); add a verification-SQL proof that failed/ignored helpers cannot change a processed row. | PIPE-02, PIPE-11; T-3-09/T-3-15 |
| CR-03-04 | **Medium** | Bug / correctness | `supabase/migrations/011_apply_inbound_result.sql:400-447` (with `235-241`) | Existing-call update keeps `calls.contact_id = coalesce(c.contact_id, v_contact_id)` but then `v_call_contact_id` is effectively discarded: line 447 is `coalesce(v_contact_id, v_call_contact_id)` and `v_contact_id` is never null (checked at 269). For a withheld caller every apply creates a **new** anonymous contact in step (1), so a second apply for an existing `interaction_id` (different `webhook_events.source`, or after CR-03-03 resets state) leaves the call with the old contact while ticket/followup/score/counters update the new orphan contact. | Duplicate/orphan anonymous contacts (CALLER-01), tickets/followups linked to wrong contact, wrong contact DNC/score updated. | Capture the existing call's contact id before contact resolution, or after the existing-call UPDATE set `v_contact_id := coalesce(v_call_contact_id, v_contact_id)` and remove the just-created anonymous contact when unused (or skip anonymous insert when the call already exists). Add an idempotency test for a withheld interaction applied twice from different sources. | PIPE-02, CALLER-01, TICKET-09; Pitfall 7 |
| CR-03-05 | **Medium** | Bug / integration gap | `supabase/functions/_shared/webhook-store-supabase.ts:124-134` + `quote-check.ts:135-151` | `getConfirmedCatalog()` sends only `needs_confirmation = false AND active = true` rows to `detectQuotedMismatch`, but `quote-check`'s `quoted_item_unconfirmed_or_unitless` branch requires **ineligible** rows in the same catalog array to detect unconfirmed/inactive names. In the deployed handler that branch is unreachable for unconfirmed/inactive rows. A mention-only quote of an unconfirmed item (e.g. `quoted_items: "Schneider Zencelo"` with no amount) returns `mismatch:false` because `allKnownNames` is empty. | PIPE-09/PIPE-15 quote safety net misses unconfirmed/inactive series/brand mentions without a numeric amount (and the unitless branch only works for confirmed-but-unitless rows because those pass the store filter). | Fetch all catalog rows for quote checking (catalog is small) and let `detectQuotedMismatch`'s `isEligible` filter decide amounts, or add a second lightweight query for unconfirmed/inactive brand/series names and pass both lists into the context. Update store/processor tests to cover an unconfirmed mention without an amount. | PIPE-09, PIPE-15; T-3-05 |
| CR-03-06 | **Medium** | Security / privacy (PRIV-01) | `supabase/functions/_shared/privacy.ts:14, 27` | Card regex only allows a single space or hyphen between digits, so common grouped forms (`4111.1111.1111.1111`, `4111 - 1111 - 1111 - 1111`, double-space groups) are not masked. OTP regex caps at 19 digits with lookarounds, so a 20+ digit number immediately after `OTP`/`PIN` is left **completely unmasked**. | PRIV-01 false negatives let card/OTP-like digits be stored raw in `calls.transcript` when `mask_pii` is on. | Allow common card separators (e.g. `[ .-]{1,3}` between digits, total 13–19 digits) and remove/raise the OTP upper bound (mask any run of 4+ digits after the keyword, preserving separators). Add tests for dot, spaced-hyphen, double-space, and 20+ digit OTP cases. | PRIV-01; T-3-03 |
| CR-03-07 | **Low** | Robustness / retry cap | `supabase/functions/_shared/webhook-store-supabase.ts:149-159` + `webhook-processor.ts:448-452` | `markEventFailed` swallows RPC errors returning `{}` without logging, and the retry handler derives `exhausted` from the pre-read `event.tries` (`event.tries + 1`) instead of the persisted `mark_webhook_event_failed` return value. | If the mark RPC fails, DB `tries` stays < 5 while the handler still reports `failed/exhausted` and the event is retried indefinitely; exhaustion state is not authoritative. | Use the `{ tries }` returned by the RPC/store to compute exhaustion (or return persisted tries from `processStoredEvent`), and emit a safe id-only log when marking fails. | PIPE-11/PIPE-12 boundary; T-3-18 |
| CR-03-08 | **Low** | Bug / boundary normalization | `scripts/webhook-fixture.ts:235-252` + `webhook-signature.ts:142, 160-164` | The verifier canonicalises the timestamp to an integer (`String(parsedTimestamp)`) before HMAC, while the CLI signs the explicit `--timestamp` string verbatim; `parseFixtureCliArgs` allows leading zeros (`^\d+$`). `--timestamp=01766100000` is signed over the leading-zero string and then rejected as `bad_signature`. | Operator confusion only; fail-closed (not a production bypass). | Canonicalise the timestamp in `buildSignedFixtureRequest`/`parseFixtureCliArgs` (`String(Number(...))`, or reject leading zeros) before computing headers/HMAC; add a test. Server-side trimming/`Math.floor` and symmetric future-skew rejection are otherwise correct. | PIPE-01; T-3-01 |
| CR-03-09 | **Low** | Robustness / payload parsing | `supabase/functions/_shared/inbound-payload.ts:145-148` (compare `132-143`) | `parseDurationSec` accepts only `typeof value === 'number'`, while `app_version` accepts numeric strings. A Sarvam payload with `"duration": "61"` becomes `duration_sec:null`, losing the talk-time score signal and the wallet charge (silent under-billing). | Correctness/revenue risk if the provider serialises duration as a string (normaliser does not treat it as withheld; call is still stored with no duration/bill). | Parse finite non-negative numeric strings for `duration` (matching `parseIntegerOrNull` behavior) and reject NaN/negative/Infinity; add a test. | PIPE-02, WALLET-02, CALLER-05; T-3-06 |
| CR-03-10 | **Low** | Security hardening | `supabase/functions/_shared/webhook-processor.ts:284-289, 276-304` | The public `webhook-sarvam` route (JWT verification off) reads the entire raw body via `request.text()` before verifying signature/JSON with no explicit size cap. | Unauthenticated large-body requests consume Edge memory/CPU before the 401 gate (platform-level protections are the only current bound). | Reject requests with `Content-Length` (or streamed byte count) above a sensible cap (e.g. 1 MB) before HMAC/JSON parsing, returning 413/401 without store calls; document the cap. | PIPE-01; T-3-13 |
| CR-03-11 | **Info** | Documentation / contract | `docs/runbook-phase3.md:182, 243-251` (compare `004_operational_tables.sql:147`, `inbound-payload.ts:223,399`) | Runbook Step 5.8 says "transcript text contains masked card digits" and Step 5.3 says score history "carries the latest breakdown". Actual `calls.transcript` is `jsonb` holding an array of turn objects `{role,en_text,indic_text}`; `score_history` entries carry `score/band/signals`, while `score_breakdown` is the separate column. | Operators may misread the SQL result or search a string column that is actually jsonb; no functional defect. | Clarify the schema in the runbook and use `transcript::text`/`jsonb_pretty(transcript)` (or inspect `en_text`) in the Step 5.8 query; adjust the Step 5.3 wording to reference `score_breakdown` separately. | PRIV-01/dashboard contract clarity |
| CR-03-12 | **Info** | Code quality / dead code | `webhook-processor.ts:149, 431`; `011_apply_inbound_result.sql:441, 447`; `inbound-payload.ts:20, 27-29` | Unused/no-op code: `processStoredEvent` ignores `options` (`void options`), retry handler passes `now` that is never consumed; `v_call_contact_id` is assigned but the `coalesce` at 447 is a no-op (see CR-03-04); local import of `isRepeatCallerWithin7Days` is only silenced with `void` while the re-export supplies the public symbol. | Maintainability noise; can hide the intended behavior of the contact/now parameters. | Remove the unused `now` wiring or use it; drop the `void` import by keeping only `export { isRepeatCallerWithin7Days } from './scoring.ts';`; fix `v_call_contact_id` per CR-03-04. | Code quality / PIPE-02 |

**Counts:** Critical 0 · High 1 · Medium 5 · Low 4 · Info 2 · Total 12. Necessity findings: 0 (all guards reviewed defend reachable trust-boundary or idempotency states; no impossible-state/phantom-requirement findings).

---

## Detailed Findings and Concrete Fixes

### CR-03-01 — Late/out-of-order older call supersedes a newer open callback (High)

**Evidence:** `supabase/migrations/011_apply_inbound_result.sql:738-766`:

```sql
if coalesce((p_result->'callback'->>'requested')::boolean, false) and not v_do_not_call then
  if not exists (
    select 1 from public.followups f
     where f.source_call_id = v_call_id and f.kind = 'callback'
  ) then
    update public.followups f
       set status = 'superseded', updated_at = now()
     where f.contact_id = v_contact_id
       and f.kind = 'callback'
       and f.status in ('scheduled','dialing','needs_review')
       and f.source_call_id is distinct from v_call_id;   -- no age comparison
    insert into public.followups (...) values (...);
```

An older call A's event can be applied after newer call B (for example A's event was marked `failed` and is replayed by `retry-events`, while B was already processed). The call UPDATE is neutralised by the 005 monotonic trigger, but step (6) is independent and supersedes B's `scheduled` callback before inserting A's. Because `one_open_callback` is unique per contact, simply skipping supersede is also not enough: the function must decide which callback wins. `phase3_verification.sql:1451-1591` only tests newer-supersedes-older; the stale path is untested.

**Fix direction:**
```sql
-- supersede only callbacks whose source call is older than this call
and coalesce(
      (select ca.started_at from public.calls ca where ca.id = f.source_call_id),
      f.created_at
    ) < coalesce(v_started_at, v_event_time)
```
Then guard the insert so an open callback from a **newer** call is never displaced; either return without inserting (keeping the newer callback) or deliberately attach a note/event to it. Add a verification-SQL section that processes a late older event after a newer callback exists and asserts the newer callback remains `scheduled`.

### CR-03-02 — `--expired` at 301 s is accepted at the inclusive 300 s boundary (Medium) — **CONFIRMED**

**Evidence:** `scripts/webhook-fixture.ts:238` sets `timestamp = String(Math.trunc(Number(safe.nowSec)) - 301)`. The server check is:

```ts
// supabase/functions/_shared/webhook-signature.ts:155
if (Math.abs(nowSec - parsedTimestamp) > tolerance) return { ok: false, reason: 'expired' };
```

With `tolerance = SIGNATURE_TOLERANCE_SEC = 300`, a request signed at client `nowSec - 301` is accepted whenever the Edge server's `Math.floor(Date.now()/1000)` is at least 1 second behind the client (difference becomes exactly 300, which is not `> 300`). The hosted observation is exactly this: `--expired` returned 200 duplicate while explicit `-302/-305/-400` timestamps returned 401 `expired`. The server behaviour matches the plan's explicit "timestamp exactly 300 s old -> ok" contract and `tests/phase3-webhook-security.test.mjs:212-215`; the defect is the CLI/test/runbook margin, not the server window.

**Fix:** use a safe margin in `buildSignedFixtureRequest`, e.g. `nowSec - 330` (30 s protects against normal clock drift; 600 s if strict), export the constant so tests/runbook stay aligned, and update:
- `scripts/webhook-fixture.ts:15-16, 215-216, 238`
- `tests/phase3-fixture-cli.test.mjs:208-209` (exact `NOW_SEC - 301`) and `508-510` (bounds)
- `docs/runbook-phase3.md:117, 314` (state the safe margin, keep expected 401 `reason: "expired"`)
- optionally `tests/phase3-fixtures.test.mjs:588-596` and `tests/phase3-webhook-handler.test.mjs:573-575` (injected clocks are deterministic, but use the same constant for consistency).

Do not change the server tolerance to an exclusive comparison: it still only moves the boundary by 1 s and contradicts the plan's exactly-300 s test.

Other boundary checks verified: future timestamps >300 s are rejected as `expired` (`webhook-signature.ts:155`); timestamp strings are trimmed and required to be decimal integers (`parseTimestampSeconds`, lines 88-101); non-canonical timestamp headers fail closed because HMAC is computed over the canonical integer string (see CR-03-08).

### CR-03-03 — Bookkeeping helpers can overwrite `processed` events (Medium)

`supabase/migrations/011_apply_inbound_result.sql:951-955` and `982-986` update `public.webhook_events` by `id = p_event_id` with no state predicate. A failure/ignore RPC racing with a committed apply (or an operator calling the helper directly) can turn `processed` into `failed` or `ignored`. Once state is `failed`, `apply_inbound_result` no longer hits the `processed` short-circuit and runs the pipeline again.

**Fix:** restrict both helpers to non-processed rows (`and state <> 'processed'`, or `state in ('received','failed')` for failed and `state in ('received','failed')` for ignored), and return/raise a clear marker when the row was already processed. Add a rolled-back verification proof that calling either helper on a processed event leaves it processed.

### CR-03-04 — Existing-call contact mismatch / orphan anonymous contacts on repeat apply (Medium)

`011_apply_inbound_result.sql:235-241` always inserts a new anonymous contact for withheld callers. In the existing-call UPDATE branch, line 401 preserves the existing `calls.contact_id`, but line 447 `v_contact_id := coalesce(v_contact_id, v_call_contact_id)` is a no-op because `v_contact_id` was validated non-null at line 269. Subsequent steps (contact counters/flags, callback/followup, score, ticket contact) use the **new** orphan contact while the call belongs to the old contact. This is reachable through a second `webhook_events` row with the same `interaction_id` and a different `source` (unique is only `(source, interaction_id)`), via Phase 8 reconcile reusing the RPC, or via the state-reset path in CR-03-03. Known-phone callers resolve the same contact, so this is specific to withheld/anonymous contacts (and malformed existing calls).

**Fix:** look up the existing call's `contact_id` before contact creation (or after the existing-call UPDATE set `v_contact_id := v_call_contact_id`), and if an anonymous contact was just created but is unused, delete it in the same transaction (or skip creation). Add a verification proof applying two events with different sources for one withheld interaction and asserting one anonymous contact and consistent ticket/followup/contact links.

### CR-03-05 — Unconfirmed/inactive quoted-item mention branch unreachable from the webhook store (Medium)

`webhook-store-supabase.ts:124-134` selects only `needs_confirmation = false` and `active = true`. `quote-check.ts:135-151` only flags `quoted_item_unconfirmed_or_unitless` when an ineligible row's brand/series appears in the quote. With the store-filtered catalog, those rows are absent, so:
- a quote with an amount still flags `quoted_amount_not_published` (safety outcome preserved), but
- a mention-only quote (no currency amount), e.g. `Schneider Zencelo`, returns `mismatch:false` even though Zencelo is an unconfirmed catalog row.

**Fix:** either pass all catalog rows (the quote module already filters eligibility for amounts and has `isEligible`), or load a second name-only set of unconfirmed/inactive rows and include it in the `publishedCatalog` context. Update `tests/phase3-webhook-store.test.mjs` query assertions and add a processor-level test with an unconfirmed mention without an amount.

### CR-03-06 — PRIV-01 masking misses common card/OTP formats (Medium)

`privacy.ts:14`: `/\d(?:[ -]?\d)*/g` does not match `4111.1111.1111.1111`, `4111 - 1111 - 1111 - 1111`, or double-space grouping. `privacy.ts:27`: OTP pattern `\d(?: ?\d){3,18}` plus `(?! ?\d)` leaves a 20+ digit run after `OTP`/`PIN` completely unmasked (and only single-space grouping is accepted).

**Fix:** broaden card separators between digits (e.g. `[ .-]{1,3}` with the 13–19 total digit guard) and remove the OTP 19-digit ceiling (or mask all 4+ digit runs after the keyword without an upper cap while preserving separators). Add regression tests for dot, spaced-hyphen, double-space, and long-number cases.

### CR-03-07 — Retry exhaustion can drift from persisted tries (Low)

`webhook-store-supabase.ts:149-159` returns `{}` when `mark_webhook_event_failed` errors, silently. `webhook-processor.ts:448-452` computes `tries = event.tries + 1` from the candidate snapshot rather than the updated DB value, and ignores the `{ tries }` result. If marking fails, the event remains `tries < 5` in DB and is retried indefinitely while each run still reports `exhausted` once the pre-read value reaches 4.

**Fix:** surface the persisted tries from `markEventFailed` (e.g. return it through `processStoredEvent` or have the handler use the store's returned `{ tries }`), log a safe event-id-only error when marking fails, and count `exhausted` only when persisted tries ≥ `MAX_EVENT_TRIES`.

### CR-03-08 — Leading-zero `--timestamp` fails CLI/server canonicalisation (Low)

`scripts/webhook-fixture.ts:235-252` signs the raw explicit timestamp string; `webhook-signature.ts:142,160-164` parses and re-stringifies the timestamp before computing the expected HMAC. `--timestamp=01766100000` therefore signs over `"01766100000.<body>"` while the server verifies over `"1766100000.<body>"` → 401 `bad_signature`. This is fail-closed and only affects an operator override.

**Fix:** canonicalise (`String(Number(trimmed))`) or reject leading zeros in `parseFixtureCliArgs`/`buildSignedFixtureRequest` before signing; add a test.

### CR-03-09 — Numeric-string duration is dropped (Low)

`parseDurationSec` (`inbound-payload.ts:145-148`) accepts only `typeof value === 'number'`; compare `parseIntegerOrNull` (`132-143`) which accepts numeric strings for `app_version`. If `raw.duration` arrives as `"61"`, the plan gets `duration_sec:null`, losing the `talk_time_ge_60s` score and `wallet_plan.charge` (no DB charge).

**Fix:** parse finite non-negative numeric strings as duration (reject NaN/negative/Infinity), and add a normaliser test.

### CR-03-10 — Unbounded pre-auth raw body read on public webhook (Low)

`webhook-processor.ts:284-289` calls `request.text()` before signature verification on a route deployed with JWT verification disabled. There is no repo-level size cap (only whatever the Edge platform imposes), so an unauthenticated caller can force large body handling/CPU before the 401. Add an early `Content-Length`/byte cap (e.g. 1 MB) returning 413/401 before HMAC and JSON parsing, and document it.

### CR-03-11 — Runbook schema wording (Info)

`docs/runbook-phase3.md:243-251` refers to "transcript text" while `calls.transcript` is `jsonb` (`004_operational_tables.sql:147`) holding an array of turn objects written from `interaction_transcript` (`inbound-payload.ts:223,399`); similarly Step 5.3 line 182 implies score history carries the latest breakdown, while `score_history` entries hold `signals` and the separate `score_breakdown` column holds the breakdown. Clarify the query (`transcript::text` or `jsonb_pretty` / inspect `en_text`) and wording. No code defect.

### CR-03-12 — Dead/no-op code (Info)

- `webhook-processor.ts:149` `void options;` (the `now` option passed at `:431` is never used).
- `inbound-payload.ts:20,27-29`: the local `isRepeatCallerWithin7Days` import is unused except `void`; keep only the re-export (`export { isRepeatCallerWithin7Days } from './scoring.ts';`).
- `011_apply_inbound_result.sql:441,447`: `v_call_contact_id` assignment/coalesce is effectively a no-op pending CR-03-04.

---

## Verified Strengths / Coverage Summary

**Security & crypto**
- `webhook-signature.ts` computes HMAC-SHA256 over the exact `${timestamp}.${rawBody}` string via Web Crypto (no Node imports), validates `sha256=` + 64 hex, uses a length-safe constant-time loop, enforces a symmetric ±300 s window, returns only `{ok, reason}` (never secret/signature/body), and treats non-canonical timestamp strings as fail-closed. Unit tests cross-check an independent `node:crypto` HMAC and cover valid/tampered/uppercase/malformed/missing/expired/future/prefixed-secret/length-safe cases.
- `webhook-processor.ts` verifies before JSON parse, interaction-id extraction and **any** store call; 401 before DB is proven by handler tests asserting zero store calls. Missing secret → 500 misconfigured; invalid JSON/non-object/missing interaction_id → 400 with no DB write; duplicate → 200 without re-apply; only raw-save failure → 500; apply/context failures → 200 + sanitised capped `markEventFailed`; unknown deployment → 200 ignored. Logs use `safeLog`/`redactPii` with IDs/counts only and tests capture console to assert no phone digits, secret, or transcript text.
- `retry-events` enforces POST + constant-time `x-cron-secret` compare against `CRON_SECRET`, fails closed when misconfigured, clamps batch size 1–10, processes failed and stale-received candidates with `tries < 5`, returns counts only, and contains no pg_cron/job_runs/alert code. Edge entries are thin Deno wiring with env names only, constant misconfig guard, pinned `npm:@supabase/supabase-js@2.120.1`, no JWT check on webhook, no direct table reads.

**SQL migrations (010/011) & verification**
- Frozen `001`–`009` confirmed untouched. `010` is re-runnable (`ADD COLUMN IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`, `CREATE OR REPLACE VIEW`, revoke-before-grant), adds `score_history`/`review_flags`, the partial unique `one_followup_per_call_kind`, review indexes, and exact 007 view copies plus only appended columns; owner-privileged views retain `is_active_user()` + viewer masking and authenticated SELECT-only grants.
- `011` is `SECURITY DEFINER` with `set search_path = ''`, schema-qualified objects, `EXECUTE` revoked from public/anon/authenticated and granted only to `service_role` for all three functions. The single transaction covers processed-event short-circuit/lock, known/withheld caller resolution, alias/name rules, monotonic call+contact upserts (relying on the 005 trigger), always-run contact `call_count` recount, wallet once-per-call with `gst_amount 0` and no cost/margin/provider fields, tool-ticket link/create/merge/reopen with SLA/merge settings gating, callback supersede/DNC/abandoned missed-call, score lock/stale/empty handling, `raw_out_of_enum`, review flags, `audio_state` archive modes, and PII-free summary. `phase3_verification.sql` is one BEGIN…ROLLBACK transaction with dynamic EXECUTE writes, expected-output comments, and 13 sections / 71 PASS notices; it covers replay idempotency, stale monotonic fields, withheld anonymous contacts, aliases, tool link, ticket priority/due/merge/reopen, callback/DNC, abandoned, scoring lock/spam, review/audio, wallet rate freeze.

**Pure modules**
- Phone normalisation handles Indian `+91`/`91`/`0`/10-digit forms, generic E.164, withheld markers and unparseable values as one anonymous identity per call. Scoring matches the seeded `008_seed.sql` weights/bands, worked example, spam/DNC forcing, empty-extraction unchanged, and repeat-7-day window. Wallet uses ceil minutes, IST date boundary (`18:30Z` → next day), effective-date rate selection, skips zero duration/missing rate/unconnected outbound. Callback time strictly accepts `+05:30` ISO and returns UTC or null while preserving verbatim text. `normaliseInboundPayload` reuses Phase 2 `validateExtractedVariables`/`ticketDecisionFromVariables`/`ticketPriority`, is deep-frozen-input safe, returns the exact 45-key envelope, and enforces sorted unique flags. The documented deviation (unconfirmed-mention reason checked before amount reason) matches the plan's required Zencelo test and is recorded in 03-01-SUMMARY.

**CLI / fixtures / runbook**
- `scripts/webhook-fixture.ts` reuses shared `computeSarvamSignature` (no duplicated HMAC), guarded main via `import.meta.url`, env only `SARVAM_WEBHOOK_SIGNING_SECRET`, no secret/signature/body output (dry-run summary strips URL query), `--tamper` signs original body and appends one space, `--no-signature` omits signature and secret requirement, `fetch` only after dry-run return. Fixtures are 15 synthetic-only fixtures with `+9190000000xx` numbers, all 26 variables, section-3 payload fields, and explicit expected outcomes; end-to-end mocked handler test covers processed/duplicate/tamper/expired/missing-signature and log privacy. Runbook has correct 010→011 paste order, `phase3_verification.sql`, `--no-verify-jwt` deploy for both functions, secret names only, fixture commands, optional rate row, read-only queries, retry curl, Phase 4 (`tool_requests.response.ticket_id`/`ticket_number`) and Phase 8 (forwarded_calls transfer enrichment, pg_cron/job_runs/alerting) boundaries, no `TBD`/secret literals/`.env.local`, and an honest all-`Pending` Step 8 table (expected until 03-04 executor records hosted results; not treated as a pass).
- The hosted observation of `normal_price_enquiry_legrand_allzy` landing on the review list with `quoted_mismatch` on the default all-unconfirmed seed catalog is correctly explained in runbook Step 3's Catalog note; confirmed-catalog context clears it.
- Coverage holes noted: no verification-SQL proof for CR-03-01 (late older callback), CR-03-03 (processed-state guard), CR-03-04 (withheld repeat apply), or store-level CR-03-05 unconfirmed mention.

**Scope observation:** `docs/runbook-phase3.md` Step 8 remains all `Pending` as expected while Plan 03-04's blocking checkpoint awaits executor results-table updates; this review does not alter it.

---

## Test Run Summary

| Check | Command | Result |
|---|---|---|
| All Phase 3 local tests | `node --test tests/phase3-webhook-security.test.mjs tests/phase3-scoring-wallet.test.mjs tests/phase3-inbound-payload.test.mjs tests/phase3-migration-static.test.mjs tests/phase3-webhook-handler.test.mjs tests/phase3-webhook-store.test.mjs tests/phase3-edge-entries.test.mjs tests/phase3-fixtures.test.mjs tests/phase3-fixture-cli.test.mjs tests/phase3-runbook.test.mjs` | **112 tests, 112 pass, 0 fail** (duration ~3.35 s) |
| Frozen migrations check | `git diff --name-only 1729922 -- supabase/migrations/001..009` | **empty** (001–009 untouched) |
| Scope/history check | `git log --oneline -20`, `git diff --stat 1729922 -- . ':(exclude).planning'` | Confirmed Phase 3 files in range; only `a384ebc` carries the two pre-staged docs files per 03-02 SUMMARY; source review did not modify files |
| Hosted behavior | Prompt-reported observations (not re-run; read-only review) | 010/011 applied, verification HTTP 201 no exceptions, 15 processed, duplicate 200, tamper/no-signature 401, explicit expired 401, 7 tickets, 3 followups, 15 wallet usage rows, masked transcript stored; `--expired` returned 200 duplicate (see CR-03-02) |

**Known `--expired` issue: CONFIRMED** — cause, severity (Medium), affected files/tests/runbook lines, and fix are in CR-03-02.

---

*Review performed read-only against source/tests/static analysis only; no `.env.local`, credentials, network or hosted database access was used. No source files were modified and nothing was committed.*

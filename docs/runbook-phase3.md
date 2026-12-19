# Phase 3 Runbook - Atomic Post-Call Pipeline & Call Recording

> **Who does what:** The **agent writes and commits** the Phase 3 code, migrations, synthetic fixtures, the fixture CLI, this runbook and the local tests. **You (the project owner) or the orchestrator** apply the migrations in Supabase Dashboard -> SQL Editor, run the rolled-back verification SQL, deploy the Edge Functions, set or confirm Edge secret **names**, run the fixture CLI locally with the signing secret in your own shell only, run the read-only verification queries and report non-secret results. The executor has no credentials and does not connect to Supabase or Sarvam.

> **Secrets and privacy (SEC-03, PRIV-04):** This document names secrets only. **Never paste secret values, the service-role key, the signing secret, `CRON_SECRET`, real caller phone numbers, real transcripts, real customer names or card/OTP data into this repository, a doc, a chat message or a git commit.** All fixtures are synthetic test data marked `synthetic_test_only: true`, using only `+9190000000xx` numbers, `Synthetic ...` names and synthetic transcript text. Run these steps only on the non-production hosted test project **`wbuqyyyucicobxygadfq`** — never run them against production. The client-owned PRODUCTION Supabase project must be created in Mumbai **`ap-south-1`** later per Phase 1 and this runbook re-run there.

> **Scope guard:** Phase 3 delivers the `webhook-sarvam` and `retry-events` Edge Functions, the `apply_inbound_result` SQL function and migrations 010-011. **pg_cron schedules, `job_runs` rows, alert sending and the `reconcile` / `lost-call-check` jobs belong to Phase 8 (PIPE-12/13/14) and are not created here.** The live `create_ticket` tool arrives in **Phase 4**. Enrichment of `calls.transfer_answered` from analytics `forwarded_calls.status` belongs to Phase 8 reconcile. This runbook creates **no scheduled jobs**.

---

## Step 0 - Prerequisites checklist

Confirm each item on the non-production test project `wbuqyyyucicobxygadfq` before starting. Names only; never paste secret values.

- [ ] **Migrations 001-009 are already applied** (frozen Phase 1/2 baseline; do not re-edit them). Migrations 010 and 011 depend on that baseline unchanged.
- [ ] **Stored Sarvam webhook config exists** and deployments reference it by **`webhook_id`** (for example `ai-inbound--31666032-3218`), with callback URL `https://<project-ref>.supabase.co/functions/v1/webhook-sarvam`. Never use an inline `url` — inline deliveries are unsigned and the signature gate cannot be satisfied.
- [ ] **Edge Function secret names are present** (confirm names only; never read, paste or log values):
  - `SARVAM_WEBHOOK_SIGNING_SECRET` — one-time signing secret already captured into Edge secrets from the stored webhook config.
  - `CRON_SECRET` — generate a random value, store it in Supabase Edge secrets as `CRON_SECRET`, and keep the same value in your local shell only for the Step 6 `x-cron-secret` check. The value is never written in this document.
  - `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` — injected into Edge Functions by the Supabase platform automatically (names only; never put the service-role key in a browser, chat, doc or commit).
- [ ] **Test project only:** every command below targets `wbuqyyyucicobxygadfq` (non-production). Never run them against a production project or with real caller data.

---

## Step 1 - Apply migrations 010 and 011, then run the rolled-back verification SQL

Paste one file at a time in **Supabase Dashboard -> SQL Editor** on `wbuqyyyucicobxygadfq` in this exact order:

1. **`supabase/migrations/010_pipeline_schema_additions.sql`** — expected result: **`Success. No rows returned`**. Adds `contacts.score_history`, `calls.review_flags`, the `one_followup_per_call_kind` partial unique index, the review-list indexes and the re-created masked views. Re-runnable safely (idempotent DDL).
2. **`supabase/migrations/011_apply_inbound_result.sql`** — expected result: **`Success. No rows returned`**. Creates `apply_inbound_result` plus the bookkeeping helpers `mark_webhook_event_failed` and `mark_webhook_event_ignored`. Re-runnable safely (`CREATE OR REPLACE FUNCTION`, `REVOKE`/`GRANT`).

After both files succeed, open **`supabase/tests/phase3_verification.sql`** in SQL Editor and run the whole file top to bottom. It is **not a migration** and must never be added to the paste order. It runs inside one `begin;` ... `rollback;` transaction, leaves zero rows behind, and should emit the PASS notices with a final rollback. Record what was reported in the Step 8 table — do not mark it passed without a reported result.

---

## Step 2 - Deploy the Edge Functions with JWT verification disabled

Deploy both functions with Supabase JWT verification disabled (`--no-verify-jwt`):

```
supabase functions deploy webhook-sarvam --no-verify-jwt
supabase functions deploy retry-events --no-verify-jwt
```

Or deploy from the Supabase Dashboard and turn **Verify JWT** off for both functions.

**Why JWT verification is off:** Sarvam sends no Supabase JWT. `webhook-sarvam` authenticates every delivery with the raw-body HMAC in `Sarvam-Signature` and the five-minute `Sarvam-Timestamp` window; `retry-events` authenticates the operator/cron caller with the `x-cron-secret` header matched against `CRON_SECRET`. No other public route is deployed in Phase 3.

**Body size cap:** `webhook-sarvam` reads at most **1 MB (1,048,576 bytes)** of request body before signature verification and JSON parsing; a larger `Content-Length` or streamed body is rejected early with HTTP **`413`** and body `{"ok":false,"error":"payload_too_large"}` without any store call. This bounds unauthenticated pre-auth work on the public route.

Confirm the endpoint URLs (replace `<project-ref>` only with the test project ref `wbuqyyyucicobxygadfq`):

- `https://<project-ref>.supabase.co/functions/v1/webhook-sarvam`
- `https://<project-ref>.supabase.co/functions/v1/retry-events`

Confirm the Edge secret **names** are present (never values): `SARVAM_WEBHOOK_SIGNING_SECRET`, `CRON_SECRET`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`.

---

## Step 3 - Send signed synthetic fixtures

Set `SARVAM_WEBHOOK_SIGNING_SECRET` in your **local shell only** for the fixture CLI. Never commit, paste or print its value.

PowerShell:

```powershell
$env:SARVAM_WEBHOOK_SIGNING_SECRET = "<signing-secret-from-your-local-secret-store>"
```

bash:

```bash
export SARVAM_WEBHOOK_SIGNING_SECRET="<signing-secret-from-your-local-secret-store>"
```

The synthetic fixtures live in `supabase/staging/fixtures/webhook-fixtures/inbound-webhook-fixtures.json` (15 fixtures, all `synthetic_test_only: true`, synthetic `+9190000000xx` numbers only). Send each fixture once:

```
node scripts/webhook-fixture.ts --fixture=basic_branch_info --url="https://<project-ref>.supabase.co/functions/v1/webhook-sarvam"
node scripts/webhook-fixture.ts --fixture=normal_price_enquiry_legrand_allzy --url="https://<project-ref>.supabase.co/functions/v1/webhook-sarvam"
node scripts/webhook-fixture.ts --fixture=normal_house_construction_estimate --url="https://<project-ref>.supabase.co/functions/v1/webhook-sarvam"
node scripts/webhook-fixture.ts --fixture=complaint_urgent_negative --url="https://<project-ref>.supabase.co/functions/v1/webhook-sarvam"
node scripts/webhook-fixture.ts --fixture=callback_requested_manual --url="https://<project-ref>.supabase.co/functions/v1/webhook-sarvam"
node scripts/webhook-fixture.ts --fixture=visit_planned_purchase --url="https://<project-ref>.supabase.co/functions/v1/webhook-sarvam"
node scripts/webhook-fixture.ts --fixture=withheld_number_callback --url="https://<project-ref>.supabase.co/functions/v1/webhook-sarvam"
node scripts/webhook-fixture.ts --fixture=empty_extraction_abandoned --url="https://<project-ref>.supabase.co/functions/v1/webhook-sarvam"
node scripts/webhook-fixture.ts --fixture=spam_call --url="https://<project-ref>.supabase.co/functions/v1/webhook-sarvam"
node scripts/webhook-fixture.ts --fixture=do_not_call_requested --url="https://<project-ref>.supabase.co/functions/v1/webhook-sarvam"
node scripts/webhook-fixture.ts --fixture=quoted_price_mismatch --url="https://<project-ref>.supabase.co/functions/v1/webhook-sarvam"
node scripts/webhook-fixture.ts --fixture=out_of_enum_extraction --url="https://<project-ref>.supabase.co/functions/v1/webhook-sarvam"
node scripts/webhook-fixture.ts --fixture=unknown_item_product_followup --url="https://<project-ref>.supabase.co/functions/v1/webhook-sarvam"
node scripts/webhook-fixture.ts --fixture=transferred_call --url="https://<project-ref>.supabase.co/functions/v1/webhook-sarvam"
node scripts/webhook-fixture.ts --fixture=callback_requested_time_unclear --url="https://<project-ref>.supabase.co/functions/v1/webhook-sarvam"
```

**Expected for every first send:** CLI exit 0 and a JSON summary with `status: 200`, `ok: true`, `state: "processed"` — for example `{"fixture_id":"basic_branch_info","status":200,"ok":true,"state":"processed","duplicate":null,"error":null,"response_bytes":...}`.

### Duplicate check

Run `basic_branch_info` a second time:

```
node scripts/webhook-fixture.ts --fixture=basic_branch_info --url="https://<project-ref>.supabase.co/functions/v1/webhook-sarvam"
```

Expected: `status: 200`, `ok: true`, `duplicate: true` (the CLI summary shows `duplicate:true` with `state:null`), and **no second call, wallet row, ticket or follow-up** is created.

### Signature security checks

Use `basic_branch_info` for each negative check:

```
node scripts/webhook-fixture.ts --fixture=basic_branch_info --url="https://<project-ref>.supabase.co/functions/v1/webhook-sarvam" --tamper
node scripts/webhook-fixture.ts --fixture=basic_branch_info --url="https://<project-ref>.supabase.co/functions/v1/webhook-sarvam" --expired
node scripts/webhook-fixture.ts --fixture=basic_branch_info --url="https://<project-ref>.supabase.co/functions/v1/webhook-sarvam" --no-signature
```

- `--tamper` signs the original body then sends the body with one trailing space -> expected HTTP status **`401`**, `ok: false`, `error: "unauthorized"`, `reason: "bad_signature"`.
- `--expired` signs a timestamp 330 seconds old (a safe margin beyond the server's inclusive 300-second window, so ordinary clock skew cannot make the negative check valid) -> expected HTTP status **`401`**, `reason: "expired"`.
- `--no-signature` omits the signature header -> expected HTTP status **`401`**, `reason: "missing_signature"`.

Each rejected request must leave **no new `webhook_events` row**. The CLI supports `--dry-run` (prints only the safe summary and sends nothing) and `--timestamp=<unix-seconds>` (explicit integer timestamp override).

**Failure semantics:** only failure to save the raw payload returns HTTP status **`500`** (`raw_save_failed`) — a storage/database failure path. Apply failures still return HTTP **`200`** with the stored event marked `failed` for `retry-events` to reprocess.

**Catalog note:** on the default all-unconfirmed seed catalog, `normal_price_enquiry_legrand_allzy` will also land on the review list with review flag `quoted_mismatch` (expected until a manager confirms that catalog row). `basic_branch_info` is the clean path with no review flags. Under a confirmed-catalog test row (Legrand Allzy, ₹23 per module, confirmed unit) the quote matches and has no `quoted_mismatch`.

**Synthetic transcript masking check:** confirm the stored `normal_price_enquiry_legrand_allzy` call transcript contains masked card digits (`**** **** **** ****`) and masked OTP digits (`OTP is ******`) — no raw 16-digit run and no raw OTP digits. Query in Step 5 item 8.

---

## Step 4 - Optional wallet verification (test project only)

`rates` is empty at launch (D-11), so calls store no charge row by design. To prove WALLET-02 on the non-production test project only, an admin may insert one synthetic rate row in **SQL Editor** on `wbuqyyyucicobxygadfq`:

```sql
insert into public.rates (effective_from, client_rate_per_min, increment_sec)
values ('2026-01-01', 5.00, 60);
```

Insert this row **before the first send** of `callback_requested_manual` (for example before Step 3, or skip that fixture in Step 3 and send it after this insert). Then `callback_requested_manual` (duration 61 s) yields `billed_minutes` 2, `charge` 10.00 and exactly **one** negative usage `wallet_entries` row with `amount` `-10.00` and `gst_amount` 0. A duplicate resend of an already processed fixture only returns `duplicate` and does not re-charge. Past calls keep their stored charge when the rate later changes or events are replayed.

---

## Step 5 - Read-only verification queries (SELECT only; test project only)

Run these read-only `select` statements in **SQL Editor** on `wbuqyyyucicobxygadfq` (replace `<...>` placeholders only for ids). Expected values reference the fixture expectations.

### 5.1 webhook_events counts grouped by state and error presence

```sql
select state, (error is not null) as has_error, count(*) as events
from public.webhook_events
where source = 'sarvam'
group by state, (error is not null)
order by state, has_error;
```

Expected after a clean Step 3 run: `processed` rows matching the fixture sends, no `failed`/`ignored` rows; the 401 security checks add no rows.

### 5.2 Synthetic calls with outcome, transfer, review, audio and billing fields

```sql
select interaction_id, outcome, transferred, review_state, review_flags,
       audio_state, billed_minutes, charge, agent_version, catalog_version, ticket_id
from public.calls
where interaction_id like '20261218/synthetic-%'
order by interaction_id;
```

Expected: one row per fixture interaction id. `complaint_urgent_negative` has `review_flags` containing `complaint`, `high_urgency` and `negative_sentiment` and `review_state = 'flagged'`; `quoted_price_mismatch` has `quoted_mismatch`; `out_of_enum_extraction` has `invalid_extraction`; `empty_extraction_abandoned` has outcome `abandoned` and `empty_extraction`; `spam_call` has outcome `spam`; `transferred_call` has `transferred = true`; `visit_planned_purchase` has outcome `visit_planned`; `normal_price_enquiry_legrand_allzy` has no review flags under a confirmed catalog row. `audio_state` is normally `remote` at the default on-demand audio mode (`archive_pending` only when the configured archive mode requires it). `billed_minutes` and `charge` are populated only when a rate was in force (Step 4).

### 5.3 Contacts (synthetic numbers) with name, aliases, counters, score and flags

```sql
select phone_e164, name, aliases, call_count, score, band,
       jsonb_array_length(score_history) as score_history_count,
       do_not_call, visit_planned
from public.contacts
where phone_e164 like '+9190000000%'
order by phone_e164;
```

Expected: `spam_call` and `do_not_call_requested` contacts have `score = 0` and `band = 'closed'`; `normal_house_construction_estimate` has score 75 band hot; `visit_planned_purchase` has `visit_planned = true`; `do_not_call_requested` has `do_not_call = true`; `score_history_count` increments once per scored call and each `score_history` entry carries `score`, `band` and `signals` (stale or locked entries record the skip instead); the latest score breakdown is held in the separate `score_breakdown` column, not in `score_history`. Withheld callers are not matched by the phone pattern; check them separately:

```sql
select id, name, phone_e164
from public.contacts
where phone_e164 is null
order by created_at;
```

Expected: each withheld call creates its own anonymous contact (never a shared row); `withheld_number_callback` creates one anonymous contact with `phone_e164` NULL.

### 5.4 Tickets joined to synthetic calls (source, type, priority, status, due_at, repeat_count)

```sql
select c.interaction_id, t.source, t.type, t.priority, t.status, t.due_at, t.repeat_count
from public.tickets t
join public.calls c on c.id = t.source_call_id
where c.interaction_id like '20261218/synthetic-%'
order by c.interaction_id;
```

Expected: `complaint_urgent_negative` -> type `complaint`, priority `urgent`, source `post_call`; `normal_house_construction_estimate` -> type `estimate_request`, priority `high`; `unknown_item_product_followup` -> type `product_followup`, priority `normal`; `callback_requested_manual`, `callback_requested_time_unclear` and `withheld_number_callback` -> type `callback`, priority `normal`; `transferred_call` -> type `complaint`, priority `urgent`. `due_at` is NULL unless `settings.sla_hours` sets a due time for that priority (for example high = event time + `sla_hours.high` hours; NULL with the seeded settings).

### 5.5 Follow-ups joined to synthetic calls (kind, mode, status, requested_text, due_at, phone presence)

```sql
select c.interaction_id, f.kind, f.mode, f.status, f.requested_text, f.due_at,
       (f.phone_e164 is not null) as has_phone
from public.followups f
join public.calls c on c.id = f.source_call_id
where c.interaction_id like '20261218/synthetic-%'
order by c.interaction_id;
```

Expected: `callback_requested_manual` -> kind `callback`, mode `manual`, status `scheduled`, requested_text `tomorrow at 5 pm`, due_at `2026-12-20 11:30:00+00`; `callback_requested_time_unclear` -> requested_text `sometime next week`, due_at NULL; `withheld_number_callback` -> requested_text `tomorrow morning`, due_at NULL, `has_phone = true` (stored callback number `+919000000009`). `do_not_call_requested` flags the contact and cancels open outbound follow-ups for that contact. `empty_extraction_abandoned` creates a `missed_call` follow-up only when `settings.missed_call_task` is on, the caller number is known and the contact is not do-not-call (seeded setting is off by default).

### 5.6 Wallet entries joined to synthetic calls (kind, amount, gst_amount)

```sql
select c.interaction_id, w.kind, w.amount, w.gst_amount
from public.wallet_entries w
join public.calls c on c.id = w.call_id
where c.interaction_id like '20261218/synthetic-%'
order by c.interaction_id;
```

Expected: no rows before a rate exists; after the Step 4 synthetic rate, `callback_requested_manual` (and calls sent after the rate) has one `usage` row with negative amount (`-10.00` for 2 billed minutes at 5.00/min) and `gst_amount = 0`; never more than one usage row per call.

### 5.7 Masked view column checks

```sql
select table_name, column_name
from information_schema.columns
where table_schema = 'public'
  and ((table_name = 'v_calls_masked' and column_name = 'review_flags')
    or (table_name = 'v_contacts_masked' and column_name = 'score_history'))
order by table_name;
```

Expected: 2 rows (`v_contacts_masked.score_history` and `v_calls_masked.review_flags`).

### 5.8 Transcript masking check for the price-enquiry fixture

`calls.transcript` is a `jsonb` column holding an array of turn objects (`role`, `en_text`, `indic_text`), not a plain text column. Pretty-print it (or inspect `en_text`/`indic_text`):

```sql
select interaction_id, jsonb_pretty(transcript) as transcript
from public.calls
where interaction_id = '20261218/synthetic-normal-price-enquiry-legrand-allzy';
```

Expected: the turn text (`en_text`/`indic_text`) contains masked card digits (`**** **** **** ****`) and masked OTP digits (`OTP is ******`), with no raw 16-digit card run and no raw OTP digits (`482913` must not appear).

---

## Step 6 - retry-events operator check

`retry-events` requires POST and authenticates with a constant-time compare of the `x-cron-secret` header against `CRON_SECRET`. Keep `CRON_SECRET` in your local shell only; never paste its value.

Without the header (or with a wrong value), expect HTTP **`401`**:

```
curl -i -X POST "https://<project-ref>.supabase.co/functions/v1/retry-events"
```

With the header from your local shell, expect HTTP **`200`** and a counts-only JSON body:

```
curl -X POST "https://<project-ref>.supabase.co/functions/v1/retry-events" -H "x-cron-secret: <CRON_SECRET from local shell>"
```

Expected body shape: `{"ok":true,"scanned":N,"processed":N,"failed":N,"ignored":N,"exhausted":N}` (counts only; no payloads, phone numbers, transcripts, errors or secrets).

Failed events are reprocessed in batches of at most 10, up to 5 tries (`tries < 5`); an event that fails on its fifth try is reported in `exhausted`. **Phase 8 owns** scheduling this function every 5 minutes with pg_cron, writing `job_runs` rows, alerting on exhausted events, and the `reconcile` / `lost-call-check` jobs (PIPE-12/13/14). This runbook creates no scheduled jobs.

---

## Step 7 - Later-phase contracts and boundaries

- **Phase 4 (`create_ticket` live tool):** the tool must write `tool_requests.response` containing `ticket_id` (a uuid) and `ticket_number` so `apply_inbound_result` links the tool-created ticket to the call instead of creating a post-call duplicate. Phase 3 does not install the live tool.
- **Phase 8 (reconcile and jobs):** enriches `calls.transfer_answered` from Sarvam analytics `forwarded_calls.status` (the staff yes/no button remains the override), schedules `retry-events`, writes `job_runs`, sends alerts and notifications, runs `reconcile` and `lost-call-check`, and may refine the quoted-items mismatch heuristic (PIPE-15).
- Phase 3 deploys no other route, schedules no jobs and sends no alerts.

---

## Step 8 - Recorded results and open items

Record **only** user/orchestrator-reported non-secret observations in this table. Every row starts **`Pending`**; unreported items stay **`Pending` / `OPEN`**. Never write `pass` without a reported observation; a reported failure stays `fail` with the short reported result. Never record secret values, the service-role key, the signing secret, `CRON_SECRET`, or real caller phone numbers/transcripts here, in chat or in commits.

| Step | Item | Reported result (fill only from reported observations) | Status |
|---|---|---|---|
| 1 | 010 applied (`010_pipeline_schema_additions.sql`) | Management API apply -> HTTP 201; schema objects confirmed | pass |
| 1 | 011 applied (`011_apply_inbound_result.sql`) | Management API apply -> HTTP 201; updated post-review version re-applied -> HTTP 201 | pass |
| 1 | Verification SQL PASS (`phase3_verification.sql`) | Rolled-back script -> HTTP 201, no exceptions (all PASS checks); re-ran after cleanup and after updated 011 -> HTTP 201 | pass |
| 2 | `webhook-sarvam` deployed with JWT verification disabled | Deployed via Management API, ACTIVE, `verify_jwt: false`; updated version 4 redeployed | pass |
| 2 | `retry-events` deployed with JWT verification disabled | Deployed via Management API, ACTIVE, `verify_jwt: false`; updated version 4 redeployed | pass |
| 2 | Edge secret names confirmed (`SARVAM_WEBHOOK_SIGNING_SECRET`, `CRON_SECRET`; names only) | Both secret names present (values never printed/pasted); stored Sarvam webhook config rotated to `ai-inbound--31666032-3218` (same name/URL, old config deleted) and docs updated in `21d8f7f` | pass |
| 3 | Fixture send: `basic_branch_info` | HTTP 200, `ok:true`, `state:"processed"` (post-redeploy smoke also 200 processed) | pass |
| 3 | Fixture send: `normal_price_enquiry_legrand_allzy` | HTTP 200, `ok:true`, `state:"processed"` | pass |
| 3 | Fixture send: `normal_house_construction_estimate` | HTTP 200, `ok:true`, `state:"processed"` | pass |
| 3 | Fixture send: `complaint_urgent_negative` | HTTP 200, `ok:true`, `state:"processed"` | pass |
| 3 | Fixture send: `callback_requested_manual` | HTTP 200, `ok:true`, `state:"processed"` | pass |
| 3 | Fixture send: `visit_planned_purchase` | HTTP 200, `ok:true`, `state:"processed"` | pass |
| 3 | Fixture send: `withheld_number_callback` | HTTP 200, `ok:true`, `state:"processed"` | pass |
| 3 | Fixture send: `empty_extraction_abandoned` | HTTP 200, `ok:true`, `state:"processed"` | pass |
| 3 | Fixture send: `spam_call` | HTTP 200, `ok:true`, `state:"processed"` | pass |
| 3 | Fixture send: `do_not_call_requested` | HTTP 200, `ok:true`, `state:"processed"` | pass |
| 3 | Fixture send: `quoted_price_mismatch` | HTTP 200, `ok:true`, `state:"processed"` | pass |
| 3 | Fixture send: `out_of_enum_extraction` | HTTP 200, `ok:true`, `state:"processed"` | pass |
| 3 | Fixture send: `unknown_item_product_followup` | HTTP 200, `ok:true`, `state:"processed"` | pass |
| 3 | Fixture send: `transferred_call` | HTTP 200, `ok:true`, `state:"processed"` | pass |
| 3 | Fixture send: `callback_requested_time_unclear` | HTTP 200, `ok:true`, `state:"processed"` | pass |
| 3 | Duplicate `basic_branch_info` returns 200 `{ok:true,duplicate:true}` | Second send HTTP 200 `{ok:true,duplicate:true}`; no second call/wallet/ticket/follow-up; `webhook_events` stayed 15 processed (0 failed/ignored) | pass |
| 3 | `--tamper` returns 401 and no new webhook_events row | HTTP 401 `unauthorized`, reason `bad_signature`; no new row | pass |
| 3 | `--expired` returns 401 and no new webhook_events row | After CLI margin fix (330 s old) HTTP 401 `unauthorized`, reason `expired`; no new row (pre-fix 301 s attempt accepted at exactly 300 s due <1 s clock skew; fixed in `346a2c0`) | pass |
| 3 | `--no-signature` returns 401 and no new webhook_events row | HTTP 401 `unauthorized`, reason `missing_signature`; no new row | pass |
| 3 | Transcript masking check (masked card and OTP digits stored, no raw digits) | Stored `normal_price_enquiry_legrand_allzy` transcript jsonb contains masked card `**** **** **** ****` and `OTP is ******`; no raw card/OTP digits (`482913` absent) | pass |
| 4 | Optional synthetic rate row + `callback_requested_manual` wallet charge (2 billed minutes, 10.00, one -10.00 usage row) | Synthetic `rates` row (`2026-01-01`, 5.00/min, 60 s increment): `callback_requested_manual` 61 s -> `billed_minutes` 2, `charge` 10.00, one `usage` row -10.00 with `gst_amount` 0; later calls one row each; duplicate re-send did not re-charge | pass |
| 5 | Read-only verification queries match fixture expectations | 15 `webhook_events` all processed (0 failed/ignored); 15 synthetic calls, scores/bands, 7 tickets, 3 manual callbacks, 15 wallet usage rows and 2 masked view columns matched expectations; `normal_price_enquiry_legrand_allzy` `quoted_mismatch` per documented default unconfirmed-catalog note; masked transcript stored; synthetic fixture rows and synthetic rate cleaned back to seed baseline (events 0, synthetic_calls 0, synthetic_contacts 0, rates 0) and `phase3_verification.sql` passed HTTP 201 on clean baseline | pass |
| 6 | `retry-events` curl: 401 without/wrong `x-cron-secret`, 200 counts JSON with header | Without header HTTP 401 `{"ok":false,"error":"unauthorized"}`; with `x-cron-secret` HTTP 200 `{"ok":true,"scanned":0,"processed":0,"failed":0,"ignored":0,"exhausted":0}` (counts only) | pass |

---

*Phase: 03-atomic-post-call-pipeline-call-recording*
*Runbook created by Plan 03-04; the blocking hosted checkpoint records only reported non-secret results against the non-production test project `wbuqyyyucicobxygadfq`.*

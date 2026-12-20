# Phase 4 Runbook - Live Ticket Tool, Hook Shell & Call-Path Safety

> **Who does what:** The **agent writes and commits** the Phase 4 code, migration, synthetic fixtures, probe/audit CLIs, agent-config package, this runbook and the local tests. **You (the project owner) or the orchestrator** apply migration 012 in Supabase Dashboard -> SQL Editor, run the rolled-back verification SQL, deploy the `live-call` and `keep-warm` Edge Functions with JWT verification disabled, confirm Edge secret **names** and mode env values, run the probe and audit CLIs locally with secrets only in your own local shell environment, apply the tool/hook configuration and commit agent versions via the Sarvam MCP/console session, make the timed real-phone calls on the staging number, and report non-secret results. The executor has no credentials and does not connect to Supabase, Sarvam or Vobiz and cannot make calls.

> **Secrets and privacy (SEC-03, PRIV-04):** This document names secrets only. **Never paste secret values, `TOOL_SECRET`, `CRON_SECRET`, the service-role key, `SUPABASE_SERVICE_ROLE_KEY`, `SARVAM_API_KEY`, the webhook signing secret, real caller phone numbers, transcripts, real customer names or raw exported agent configs containing secrets into this repository, a doc, a chat message or a git commit.** You must never paste secret values anywhere; the runbook uses secret and env names only. Reports use non-secret status values, short word observations, timings and synthetic test data only. All fixtures are synthetic test data using only `+9190000000xx` numbers and `Synthetic ...` names. Run these steps only on the non-production hosted test project **`wbuqyyyucicobxygadfq`** — never run them against production. The client-owned PRODUCTION Supabase project must be created in Mumbai **`ap-south-1`** later per Phase 1, and the migration and verification steps re-run there.

> **Scope guard:** Phase 4 delivers the live `create_ticket` tool endpoint/store/handler, migration 012, the `caller-context` start-hook shell with `off`/`lite`/`full` modes, the `keep-warm` endpoint and operator probe plus the auth-free `/warm` route, the `v_review_block_suggestions` review-list helper/view for CALLER-04, the agent configuration package, the LIVE-03 audit and the live-probe CLI. **The every-5-minute pg_cron schedule, `job_runs` bookkeeping and missed-run alerting for keep-warm are explicitly carried to Phase 8 JOB-10 — not dropped — and are not created here.** This runbook creates **no scheduled jobs**.
>
> - Only `create_ticket` is the live mid-call tool; there is no branch/price lookup tool, no callback tool, no on-end hook and no live transfer.
> - With the start hook **off**, blocking a caller is done **at the phone provider when supported**; the dashboard contact-block UI belongs to **Phase 5**.
> - **Phase 5** renders the review list and owns role-aware UI masking and contact-block UI. `v_review_block_suggestions` returns the stored phone to authenticated non-viewers, while viewers get zero rows via the base `calls` RLS.
> - **Phase 6** owns the agent-modes switches UI, knowledge publish and guarded release/rollback.
> - **Phase 7** owns automatic callbacks and transfers.
> - **Phase 8** owns every pg_cron schedule including keep-warm every 5 minutes, `job_runs`, alerting, reconcile, heartbeat and external monitoring.
> - **LIVE-07 two-level switch mechanics:** `lite` modes are endpoint behaviour changes that apply on the next call with no agent version change; whether the agent calls the endpoint at all is a committed agent version plus a guarded release. Launch is always the hook-off version.

> **Placeholders:** every `<project-ref>` placeholder in URLs and `--base-url` commands below must be replaced with the real project ref (`wbuqyyyucicobxygadfq` on the non-production test project) before running. Probe commands fail on an unreplaced placeholder. Never point these steps at production.

---

## Step 0 - Prerequisites checklist

Confirm each item on the non-production test project `wbuqyyyucicobxygadfq` and the staging Sarvam agent before starting. Names only; never paste secret values.

- [ ] **Migrations 001-011 are already applied and frozen** (Phase 1-3 baseline; do not re-edit them). Migration **012 is new** and depends on that baseline unchanged.
- [ ] **Phase 3 webhook exists:** the `webhook-sarvam` Edge Function is deployed per `docs/runbook-phase3.md`. Phase 4 does not re-run Phase 3 steps, but post-call ticket creation/linking checks (Step 7) depend on the Phase 3 webhook being live.
- [ ] **Stored Sarvam webhook config exists** and deployments reference it by **`webhook_id`** (for example `ai-inbound--31666032-3218`), with callback URL `https://<project-ref>.supabase.co/functions/v1/webhook-sarvam`. Never use an inline `url` — inline deliveries are unsigned.
- [ ] **Edge Function secret names are present** (confirm names only; never read, paste or log values):
  - `TOOL_SECRET` — generate a random value, store it in Supabase Edge secrets as `TOOL_SECRET`, and enter the same value only into Sarvam's masked tool/hook auth secret store and your local shell environment when running probes. The value is never written in this document.
  - `CRON_SECRET` — confirm it exists as a Supabase Edge secret and set it if Phase 3 did not store it. It is used later by the Phase 8 schedules and read only from your local shell for the `keep_warm` probe.
  - `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` — injected into Edge Functions by the Supabase platform automatically (names only; never put the service-role key in a browser, chat, doc or commit).
- [ ] **Optional mode env names and defaults:** `TICKET_TOOL_MODE` defaults to `on` when unset (allowed values `on`, `lite`); `START_HOOK_MODE` defaults to `off` when unset (allowed values `off`, `lite`, `full`). These mirror the settings columns `ticket_tool_mode` / `start_hook_mode`; the settings row stays `ticket_tool_mode = 'on'` and `start_hook_mode = 'off'` at launch. Changing the endpoint mode for drills means updating the function env name and restoring it afterwards; the Phase 6 agent-modes UI owns switches later.
- [ ] **Hosted staging agent baseline:** agent id `AI-Inbound--c6b96606-9b6e`, committed baseline **`app_version` 3** — the Nagaraj prompt (25,207 chars, Aparna persona), exact 26 output variables from `supabase/agent/staging/generated/output-variables.json`, no custom/API tools (placeholder `create_ticket` deleted), `on_start_config` null and `on_end_config` null. **Flagged deviations retained for sign-off:** the Nagaraj prompt has **no AI disclosure** and the greeting has **no recording disclosure** (conflicts PDF/ROADMAP Phase 2 success criterion 1), and the prompt carries unconfirmed branch/phone/price specifics versus the confirmed-only rule. These need explicit user/client approval and sign-off before launch/publish; do not silently rewrite or revert the Nagaraj prompt. The approved minimal tool-use overlay in Step 5 requires explicit approval before it is applied.
- [ ] **Test project only:** every command below targets `wbuqyyyucicobxygadfq` (non-production) with synthetic `+9190000000xx` data. Never run them against a production project or with real caller data.

---

## Step 1 - Apply migration 012 and run the rolled-back verification SQL

Paste **`supabase/migrations/012_live_call.sql`** in **Supabase Dashboard -> SQL Editor** on `wbuqyyyucicobxygadfq` and run it. Expected result: **`Success. No rows returned`**. It creates the SECURITY DEFINER functions `apply_ticket_tool` and `caller_context_bundle`, the `security_invoker` view `v_review_block_suggestions`, the lookup indexes and the function/view grants; it is re-runnable (re-running succeeds with NOTICEs only). Migration 012 creates no scheduled job.

After that file succeeds, open **`supabase/tests/phase4_verification.sql`** in SQL Editor and run the whole file top to bottom. It is **not a migration** and must never be added to the paste order. It runs inside one `begin;` ... `rollback;` transaction, leaves zero rows behind, and should emit the PASS notices with a final rollback. Record what was reported in the Step 8 table — do not mark it passed without a reported result.

---

## Step 2 - Deploy `live-call` and `keep-warm` with JWT verification disabled

Deploy both functions with Supabase JWT verification disabled (`--no-verify-jwt`):

```
supabase functions deploy live-call --no-verify-jwt
supabase functions deploy keep-warm --no-verify-jwt
```

Or deploy from the Supabase Dashboard and turn **Verify JWT** off for both functions.

**Why JWT verification is off:** Sarvam sends no Supabase JWT. Inside the functions:

- `live-call` routes:
  - `POST /functions/v1/live-call/tool-create-ticket` and `POST /functions/v1/live-call/caller-context` require the **`x-tool-secret`** header matched against `TOOL_SECRET`; missing or wrong returns **`401`** before any database access.
  - `GET`/`HEAD` `/functions/v1/live-call/warm` is an **auth-free constant** response `{"ok":true,"warm":true}` that touches no database and no data. Unknown routes return **`404`**.
- `keep-warm` route: `POST /functions/v1/keep-warm` requires the **`x-cron-secret`** header matched against `CRON_SECRET`; missing or wrong returns **`401`**. A valid request makes exactly one GET to `https://<project-ref>.supabase.co/functions/v1/live-call/warm` and returns HTTP **`200`** with `ok:true`, `live_ok`, `live_status` and `latency_ms` only. There must be no 401s on the warm path.

Confirm the endpoint URLs (replace `<project-ref>` with the real project ref `wbuqyyyucicobxygadfq` on the test project):

- `https://<project-ref>.supabase.co/functions/v1/live-call/tool-create-ticket`
- `https://<project-ref>.supabase.co/functions/v1/live-call/caller-context`
- `https://<project-ref>.supabase.co/functions/v1/live-call/warm`
- `https://<project-ref>.supabase.co/functions/v1/keep-warm`

Confirm the Edge secret **names** are present (never values): `TOOL_SECRET`, `CRON_SECRET`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`. Confirm the optional mode env defaults: `TICKET_TOOL_MODE=on`, `START_HOOK_MODE=off` (mode values only, never secret values).

---

## Step 3 - Hosted endpoint probes with `scripts/live-probe.ts`

The probe CLI uses only synthetic fixtures from `supabase/staging/fixtures/live-probe-fixtures.json` — fixture ids `ticket_estimate`, `ticket_complaint` and `hook_probe` (all `synthetic_test_only: true`, synthetic `+9190000000xx` numbers and `Synthetic ...` names). No `--fixture` override is needed for the defaults: ticket scenarios default to `ticket_estimate`, hook scenarios default to `hook_probe`. To exercise a specific fixture pass `--fixture=ticket_estimate`, `--fixture=ticket_complaint` or `--fixture=hook_probe` as shown below.

Export the secrets in your **local shell environment only** (never commit, paste or print values):

PowerShell:

```powershell
$env:TOOL_SECRET = "<tool-secret-from-local-secret-store>"
$env:CRON_SECRET = "<cron-secret-from-local-secret-store>"
```

bash:

```bash
export TOOL_SECRET="<tool-secret-from-local-secret-store>"
export CRON_SECRET="<cron-secret-from-local-secret-store>"
```

Replace `<project-ref>` in every `--base-url` with the real project ref before running. The CLI prints only allowlisted safe summaries and never logs secrets, raw bodies, caller names, phones, transcripts or reply text.

### 3.1 Dry-run first (needs no secret and sends nothing)

```
node scripts/live-probe.ts --scenario=warm --base-url="https://<project-ref>.supabase.co/functions/v1" --dry-run
```

Expected: exit 0 with a safe summary listing the request URL, method and header **names** only (`dry_run: true`); no network call is made.

### 3.2 Tool route scenarios (mode `on`)

```
node scripts/live-probe.ts --scenario=ticket_create --fixture=ticket_estimate --base-url="https://<project-ref>.supabase.co/functions/v1"
node scripts/live-probe.ts --scenario=ticket_create --fixture=ticket_complaint --base-url="https://<project-ref>.supabase.co/functions/v1"
node scripts/live-probe.ts --scenario=ticket_duplicate --base-url="https://<project-ref>.supabase.co/functions/v1"
node scripts/live-probe.ts --scenario=ticket_wrong_secret --base-url="https://<project-ref>.supabase.co/functions/v1"
```

- `--scenario=ticket_create` (with `TICKET_TOOL_MODE=on`): expected HTTP **`200`**, `ok: true`, `mode: "on"`, a ticket number matching `T-xxxx` (for example `T-0001`), `ticket_id_present: true` and CLI **exit 0**. Repeating the same fixture uses the same idempotency key.
- `--scenario=ticket_duplicate`: expected **both** requests HTTP **`200`**, the **same ticket number**, `same_ticket: true` and `duplicate: true` on the repeat; no second ticket is created. CLI exit 0.
- `--scenario=ticket_wrong_secret`: sends a fixed wrong literal (never the real secret); expected HTTP **`401`** and CLI exit 0 when the expected 401 is observed.
- `--scenario=ticket_lite`: requires the endpoint env `TICKET_TOOL_MODE=lite` for the lite drill — see 3.5.

### 3.3 Start-hook route scenarios (`hook_lite`, `hook_full`)

Temporarily set the Edge env `START_HOOK_MODE` for the drill, then restore `START_HOOK_MODE=off` afterwards:

```
node scripts/live-probe.ts --scenario=hook_lite --fixture=hook_probe --base-url="https://<project-ref>.supabase.co/functions/v1"
node scripts/live-probe.ts --scenario=hook_full --fixture=hook_probe --base-url="https://<project-ref>.supabase.co/functions/v1"
```

- With `START_HOOK_MODE=lite`, `--scenario=hook_lite --fixture=hook_probe` expects HTTP **`200`** with exactly the **nine** variable keys (`caller_name`, `caller_known`, `language`, `previous_summary`, `open_ticket`, `business_status`, `transfer_available`, `transfer_number`, `is_blocked`) and empty safe defaults; no database read. CLI exit 0.
- With `START_HOOK_MODE=full`, `--scenario=hook_full --fixture=hook_probe` expects HTTP **`200`** with the same **nine** variable keys and safe enum values for `business_status`, `caller_known`, `transfer_available` and `is_blocked`. CLI exit 0.
- **Restore `START_HOOK_MODE=off`** after the drills. The launch agent remains hook-off.

### 3.4 Warm and keep-warm probes

```
node scripts/live-probe.ts --scenario=warm --base-url="https://<project-ref>.supabase.co/functions/v1"
node scripts/live-probe.ts --scenario=keep_warm --base-url="https://<project-ref>.supabase.co/functions/v1"
```

- `--scenario=warm`: sends an unauthenticated GET to `/live-call/warm`; expected HTTP **`200`**, `warm: true` (`{"ok":true,"warm":true}`), **no auth needed** and no **`401`**. CLI exit 0.
- `--scenario=keep_warm` (needs `CRON_SECRET` in the local shell only): expected HTTP **`200`** with `live_ok: true`, `live_status: 200` and a numeric `latency_ms`. CLI exit 0.
- Missing or wrong `x-cron-secret`: a direct POST without the header (or with a wrong value) returns HTTP **`401`**. Check with:
  `curl -i -X POST "https://<project-ref>.supabase.co/functions/v1/keep-warm"`
  Expected HTTP **`401`** and no outbound warm call.
- Budget note: pinging every 5 minutes is about **8,600** invocations/month, well inside the free 500,000 invocations/month allowance. Phase 4 delivers the endpoint and probe only; scheduling, `job_runs` and missed-run alerting are carried to **Phase 8 JOB-10**, not dropped — no schedule is created here.

### 3.5 Ticket lite mode drill and fallback drill

Ticket lite mode drill: temporarily set the Edge env `TICKET_TOOL_MODE=lite`, then run:

```
node scripts/live-probe.ts --scenario=ticket_lite --base-url="https://<project-ref>.supabase.co/functions/v1"
```

Expected: HTTP **`200`**, `mode: "lite"`, a plain noted reply `I have noted your request.` (`reply_is_lite_noted: true`), no ticket_number returned (`ticket_number: null`) and CLI **exit 0**. No live ticket is created in lite mode; the post-call webhook creates the ticket from the extracted answers. **Restore `TICKET_TOOL_MODE=on`** afterwards — the `ticket_create` scenario stays strict and expects `mode: "on"` plus a ticket number.

Fallback drill notes: the `ticket_wrong_secret` probe proves the 401 path, and Sarvam's configured **If it fails** sentence gives the caller the calm wording when the tool call is rejected. Local handler tests prove the slow/DB-down path: on mode times out slow work at 2500 ms (inside Sarvam's 3000 ms Max wait) and returns HTTP **`200`** with the calm fallback reply and no error key. The hosted slow/down real-phone drill is in Step 6 (P4-05). No secret values are ever pasted or printed during these probes.

---

## Step 4 - LIVE-03 configuration audit against an exported hosted snapshot

Export the hosted agent configuration from the **Sarvam MCP/console session** as a **non-secret JSON snapshot** to a local path **outside the repository** (for example a local temp path). Never commit the actual exported config; the CLI reads it locally and prints only the safe verdict.

The snapshot schema accepted by `auditAgentLiveConfig` is:

- `agent_id`; optional `app_version`.
- `custom_tools` (aliases `tools`, `api_tools`): an array of `{name (or tool_name), type, enabled, method, url, auth: {type, header_name}, max_wait_ms, if_it_fails, save_reply_into_variable}`.
- `built_in_tools` (alias `builtin_tools`): an object mapping each built-in tool name to a boolean (`end_interaction`, `handle_voicemail`, `change_output_language`, `query_knowledge_base`, `call_transfer`).
- `start_hook` (alias `on_start_config`): `null` or `{attached, timing, method, url, auth: {type, header_name}, variables}`.
- `on_end_hook` (aliases `on_end_config`, `on_end`): must be `null`.
- `transfer` (alias `call_transfer_config`): `null` or disabled.
- `output_variables`: the exact 26 names as a string array, or an array of `{name}` objects, or a plain object map of the 26 names.

Canonical keys take precedence over aliases. If the exported console shape uses different field names, transcribe only these documented fields into a local snapshot file (never commit it).

Run the audit CLI on the launch version snapshot and on the hook-probe version snapshot (replace `<local snapshot path>` with your local file path):

```
node scripts/live-config-audit.ts --config=<local snapshot path> --profile=launch_hook_off
node scripts/live-config-audit.ts --config=<local snapshot path> --profile=hook_probe
```

Expected output JSON: `{"profile":"...","ok":true,"violations":[],"summary":{...}}` and exit 0. The audit checks:

- only `create_ticket` custom tool enabled, with a placeholder-aware HTTPS URL on `<project-ref>.supabase.co` or a concrete `*.supabase.co` host (no query, hash or userinfo) ending `/functions/v1/live-call/tool-create-ticket`;
- no branch/price lookup tool and no callback tool;
- built-in tools only `end_interaction`, `handle_voicemail` and `change_output_language` enabled (`query_knowledge_base` and `call_transfer` must be false);
- `on_end_hook` null; `transfer` null/disabled;
- exact 26 output variables matching `OUTPUT_VARIABLE_NAMES`;
- no inline secret values anywhere in the snapshot;
- launch `start_hook` null; probe `start_hook` is `on_start` with the exact nine variables and the `x-tool-secret` header.

The local snapshots `supabase/agent/phase4/expected-launch-config.json` and `supabase/agent/phase4/expected-hook-probe-config.json` are expected-contract snapshots only, not hosted observations. Record only the audit verdict (ok/violations) in Step 8, never the exported config contents.

---

## Step 5 - Sarvam agent configuration and version commits via MCP/console

This step is manual-assisted via the Sarvam MCP session (`configure_agent`/commit) or the console — there is no unattended REST publish (S12). Never paste secret values; the auth header value is entered only in Sarvam's masked secret store.

### 5.1 Launch version: `launch-ticket-tool-hook-off`

1. **Keep the Nagaraj prompt unchanged** and add only the approved minimal tool-use instruction overlay from `supabase/agent/phase4/tool-config.json` (`prompt_instruction`): say a short line first before calling `create_ticket`; call `create_ticket` only when the ticket decision table calls for a ticket; repeat back only the ticket number the tool returns; if the tool fails or returns no ticket number say exactly `I have noted your request, the team will contact you.` The overlay requires explicit user approval; record the approval, do not rewrite or revert the Nagaraj prompt.
2. Configure the **`create_ticket`** API tool per `supabase/agent/phase4/tool-config.json`: replace `<project-ref>` in the URL with the actual project ref; method `POST`; auth type `api_key` with custom header name `x-tool-secret` and the value from `TOOL_SECRET` entered only in Sarvam's masked secret store; **Max wait 3000 ms** (the endpoint times out slow work at 2500 ms and returns calm 200 inside this wait); calm **If it fails** sentence `I have noted your request, the team will contact you.`; **Save reply into variable `ticket_number`** — `ticket_number` is only the tool reply agent-variable mapping, **not** an extra output variable.
3. Keep output variables **exactly the 26** in `supabase/agent/staging/generated/output-variables.json` (**exact 26 output variables**). Do not add branch/price lookup, callback tool, on-end hook, transfer or on-end config — **no on-end hook** and only `create_ticket` is the live mid-call tool.
4. Commit a new **launch version with start hook OFF**. Record the **reported integer `app_version`** and `committed_at` in `supabase/agent/phase4/versions.json` under slot `launch-ticket-tool-hook-off` with `status: "committed"` **only from the report**; the `app_version` is recorded only from the report. Keep earlier committed versions as history. Launch stays this hook-off version. Never record an `app_version` that was not reported — unreported stays null/pending.

### 5.2 Separate hook probe version: `probe-ticket-tool-hook-on`

1. Configure the on-start hook per `supabase/agent/phase4/hook-config.json`: URL `https://<project-ref>.supabase.co/functions/v1/live-call/caller-context`, header `x-tool-secret`, the nine ordered variables (`caller_name`, `caller_known`, `language`, `previous_summary`, `open_ticket`, `business_status`, `transfer_available`, `transfer_number`, `is_blocked`) and the rules, including `is_blocked=yes` politely ends the call while the call is still logged by the post-call webhook.
2. Keep the same exact 26 output variables and the `create_ticket` tool; **no on-end hook**.
3. Commit this separate hook-on version. Record the reported integer `app_version` in `supabase/agent/phase4/versions.json` under slot `probe-ticket-tool-hook-on` with `status: "committed"` only from the report.
4. Never point the launch deployment at the hook-on version until timed `off`/`lite`/`full` calls pass and the user signs off. The `response_schema_note` in `hook-config.json` (S10/PU-06) is **UNVERIFIED** and must be confirmed by timed calls.

---

## Step 6 - Timed real-phone call matrix and failure drills (P4-01..P4-10)

These calls require **both** the **Phase 2 Vobiz staging number and staging deployment** (`docs/runbook-phase2.md`) **and** the Step 5 agent versions/tool and hook config committed on the staging agent (the hosted agent remains baseline `app_version 3` until the Sarvam console credential selection unblocks Step 5); P4-07..P4-09 also require the committed hook-probe version. If either prerequisite is still missing, explicitly report which one is missing and mark **all P4 rows `BLOCKED`/`Pending`** — never invent a result. Follow the Phase 2 matrix conventions: report call reference ids, short word observations and measured numbers only; never paste caller phone numbers or transcripts. Enable the hook-on version only after the timed `off`/`lite`/`full` calls pass and the user signs off. Keep the launch version hook-off throughout.

| Call ID | Scenario | Expected observation | If a prerequisite is missing (Vobiz staging number/deployment and/or Step 5 versions/tool-hook config) |
|---|---|---|---|
| P4-01 | Ticket holding line and ticket number readback (estimate, callback, complaint) | Caller hears a short holding line first before the tool call, then the created ticket number repeated back; the matching DB ticket exists (`source = 'tool'`) and is linked after the webhook | `BLOCKED` / `Pending` |
| P4-02 | Repeated tool call / idempotency check | A repeated same tool call returns the same ticket number; DB/verification query shows one ticket and one `tool_requests` row per `(interaction_id, tool, args_digest)` | `BLOCKED` / `Pending` |
| P4-03 | Ticket lite mode (`TICKET_TOOL_MODE=lite` on the test endpoint) | Caller hears the plain noted reply with no ticket number during the call; the ticket is created post-call from the extracted answers; restore `TICKET_TOOL_MODE=on` afterwards | `BLOCKED` / `Pending` |
| P4-04 | Wrong-secret failure drill | Caller hears the calm sentence, the conversation continues, and the post-call webhook creates a ticket; local handler tests prove the 200 calm JSON fallback for authenticated failures | `BLOCKED` / `Pending` |
| P4-05 | Slow / endpoint-down failure drill | Caller hears the calm sentence and the conversation continues; the post-call webhook creates a ticket (for example temporarily misconfigure the tool URL/secret on a probe agent version or use a documented staging-only disruption, then restore afterwards) | `BLOCKED` / `Pending` |
| P4-06 | Hook off launch greeting timing baseline | Timed time to first audio on the launch version with the start hook off | `BLOCKED` / `Pending` |
| P4-07 | Hook lite timed call | Endpoint set `START_HOOK_MODE=lite`: instant empty answer, no DB read, measured greeting delay | `BLOCKED` / `Pending` |
| P4-08 | Hook full timed call | Endpoint set `START_HOOK_MODE=full`: caller identity, business status, rota transfer target, blocked flag, last summary and open ticket supplied in one round trip (VIP stays in the contact bundle only and is never emitted — the hook emits the nine variables only); measured greeting delay and schema accepted | `BLOCKED` / `Pending` |
| P4-09 | Blocked caller with hook full | Contact has `blocked = true` on the test project: agent ends the call politely and the call is still logged by the webhook. Note: with hook off, blocking is done **at the phone provider when supported**; the dashboard contact-block UI is **Phase 5** | `BLOCKED` / `Pending` |
| P4-10 | Keep-warm ping no 401 and warm latency | Operator CLI/curl result shows `live_ok: true`, `live_status: 200`, no `401`; ~**8,600**/month invocation budget noted. Phase 4 delivers the keep-warm endpoint/probe; the every-5-minute pg_cron schedule, `job_runs` and missed-run alerting are explicitly carried to **Phase 8 JOB-10**, not dropped — no schedule is created here | `BLOCKED` / `Pending` |

Restore `START_HOOK_MODE=off` and `TICKET_TOOL_MODE=on` after any drill.

---

## Step 7 - Read-only verification queries (SELECT only; test project only)

Run these read-only `select` statements in **SQL Editor** on `wbuqyyyucicobxygadfq`. Use only synthetic ids/numbers (`20261218/synthetic-%`, `+9190000000xx`); replace placeholder ids only with synthetic ids from your reported probes.

### 7.1 Recent `tool_requests` for synthetic probe interactions

```sql
select tool, interaction_id, ok,
       response->>'ticket_number' as ticket_number,
       response->>'ticket_id' as ticket_id,
       coalesce((response->>'duplicate')::boolean, false) as duplicate
from public.tool_requests
where interaction_id like '20261218/synthetic-%'
order by created_at desc
limit 20;
```

Expected after a clean Step 3 run: one `create_ticket` row for the ticket fixture with `ok = true`, a `T-xxxx` ticket number and a ticket id; the duplicate probe leaves the row count unchanged.

### 7.2 Tool-created tickets and post-call linking

```sql
select t.number, t.type, t.priority, t.status, t.contact_id, t.source_call_id,
       c.interaction_id, c.ticket_id
from public.tickets t
left join public.calls c on c.ticket_id = t.id
where t.source = 'tool'
order by t.created_at desc
limit 20;
```

Expected: the tool-created ticket has `source = 'tool'`, `source_call_id` null before the webhook, and after the post-call webhook the matching synthetic call row has `calls.ticket_id` linking to this ticket (no duplicate post-call ticket).

### 7.3 One `tool_requests` row per repeated call

```sql
select interaction_id, tool, args_digest, count(*) as rows_per_key
from public.tool_requests
where interaction_id like '20261218/synthetic-%'
group by interaction_id, tool, args_digest
having count(*) > 1;
```

Expected: **zero rows** — one `tool_requests` row per `(interaction_id, tool, args_digest)` even when the call repeated the tool.

### 7.4 Review-list suggestions for synthetic over-threshold data

```sql
select phone_e164, call_date, call_count
from public.v_review_block_suggestions
where phone_e164 like '+9190000000%'
order by call_date desc, phone_e164;
```

Expected: rows appear only for synthetic callers with **more than 10** (`>10`) inbound calls on one Asia/Kolkata calendar day; callers with 10 or fewer calls, split-day callers, outbound-only callers and withheld (null phone) calls are absent. The view returns the stored phone to authenticated non-viewers, while viewers get zero rows via the base `calls` RLS; Phase 5 renders the review list with role-aware masking.

### 7.5 Caller-context bundle smoke (optional)

```sql
select public.caller_context_bundle('+919000000001');
```

Expected: a JSON object with exactly the six allowlisted keys `contact`, `open_ticket`, `business_hours`, `holidays`, `staff_directory` and `settings`; unknown/null phones tolerate without error.

### 7.6 Launch defaults and no schedule created

```sql
select start_hook_mode, ticket_tool_mode, transfer_enabled
from public.settings
where id = 1;
```

Expected: `start_hook_mode = 'off'`, `ticket_tool_mode = 'on'`, `transfer_enabled = false`. Confirm **no scheduled job exists for keep-warm** in Phase 4 (the schedule and `job_runs` bookkeeping are Phase 8 JOB-10).

---

## Step 8 - Recorded results and open items

Record **only** user/orchestrator-reported non-secret observations in this table. Every row starts **`Pending`**; unreported items stay **`Pending` / `OPEN`**. Never write `pass` without a reported observation; a reported failure stays `fail` with the short reported result. Real-phone P4 rows may remain **`BLOCKED`** when the Phase 2 Vobiz number/deployment is missing — never invent a result. Never record secret values, `TOOL_SECRET`, `CRON_SECRET`, the service-role key, real caller phone numbers, transcripts or raw exported agent config contents here, in chat or in commits. Only `Pending`, `pass`, `fail` or `BLOCKED` is allowed in the Status column.

| Step | Item | Reported result (fill only from reported observations) | Status |
|---|---|---|---|
| 0 | Prerequisites: 001-011 frozen, 012 new, stored webhook config `webhook_id` and Edge secret/mode names | 001-011 applied (001-010 frozen; 011 updated by Phase 4 review fixes and re-applied); 012 applied (updated by review fixes and re-applied); stored webhook config `webhook_id ai-inbound--31666032-3218`; Edge secret names `TOOL_SECRET`/`CRON_SECRET` (+ platform `SUPABASE_URL`/`SUPABASE_SERVICE_ROLE_KEY`) confirmed present (names only, no values); mode env defaults `TICKET_TOOL_MODE=on`, `START_HOOK_MODE=off` confirmed | pass |
| 1 | 012 applied (`012_live_call.sql`) | Applied via Supabase Management API -> HTTP 201; functions/view/indexes/grants created; updated review-fixed 012 re-applied -> HTTP 201 | pass |
| 1 | phase4_verification.sql PASS (Verification SQL, rolled back, zero leftover rows) | Rolled-back verification SQL ran -> HTTP 201, no exceptions, zero leftover rows; post-review rerun with new section 9 -> HTTP 201 (in-transaction rollback cleanup prefix so preserved synthetic probe rows did not collide; all rolled back) | pass |
| 2 | `live-call` deployed with JWT verification disabled | Deployed ACTIVE, `verify_jwt:false`, version 2 included `/tool-create-ticket`, `/caller-context`, `/warm`; later redeployed version 10 after review fixes (overnight/context) | pass |
| 2 | `keep-warm` deployed with JWT verification disabled | Deployed ACTIVE, `verify_jwt:false`, version 1 | pass |
| 2 | Edge secret names confirmed (`TOOL_SECRET`, `CRON_SECRET`; names only, no values) | Names `TOOL_SECRET` and `CRON_SECRET` present (names only; values never printed/pasted); platform names `SUPABASE_URL`/`SUPABASE_SERVICE_ROLE_KEY` available; stored webhook config rotated to `webhook_id ai-inbound--31666032-3218` | pass |
| 2 | Mode env defaults confirmed (`TICKET_TOOL_MODE=on`, `START_HOOK_MODE=off`) | `TICKET_TOOL_MODE=on` and `START_HOOK_MODE=off` confirmed; restored to `on`/`off` after drills | pass |
| 3 | `ticket_create` probe HTTP 200 with ticket number and exit 0 | `--scenario=ticket_create --fixture=ticket_estimate` -> HTTP 200, `ok:true`, `mode:"on"`, ticket `T-0045`, `ticket_id_present:true`, exit 0; `--fixture=ticket_complaint` -> HTTP 200, `ok:true`, `mode:"on"`, ticket `T-0046`, exit 0 | pass |
| 3 | `ticket_duplicate` probe both 200 same ticket / `duplicate` true / `same_ticket` true | Both HTTP 200, same ticket `T-0045`, `same_ticket:true`, `duplicate:true`, exit 0; no second ticket/tool_requests row (duplicate-key query zero rows) | pass |
| 3 | `ticket_wrong_secret` probe HTTP 401 | Fixed wrong literal -> HTTP 401, `ok:false`, expected-401 exit 0 | pass |
| 3 | `ticket_lite` scenario probe exit 0 with `mode: lite`, plain noted reply and no ticket number | With `TICKET_TOOL_MODE=lite`: HTTP 200, `ok:true`, `mode:"lite"`, `reply_is_lite_noted:true`, `ticket_number:null`, `ticket_id_present:false`, exit 0; restored `TICKET_TOOL_MODE=on`; no live ticket created | pass |
| 3 | `hook_lite` probe HTTP 200 empty nine keys / no DB read | With `START_HOOK_MODE=lite`: HTTP 200, exactly nine keys, empty/safe defaults (`caller_known:"no"`, `business_status:"unknown"`, `transfer_available:"no"`, `is_blocked:"no"`), exit 0 | pass |
| 3 | `hook_full` probe HTTP 200 nine keys with safe enum values | With `START_HOOK_MODE=full`: HTTP 200, same nine keys only, safe enum values, synthetic fixture context reflected (`caller_known:"yes"`, `open_ticket_present:true`, `caller_name_present:true`, `business_status:"unknown"`, `transfer_available:"no"`, `is_blocked:"no"`), exit 0; restored `START_HOOK_MODE=off` | pass |
| 3 | `warm` probe HTTP 200 no auth / no 401 | Unauthenticated GET `/live-call/warm` -> HTTP 200 `{"ok":true,"warm":true}`, no auth/401, exit 0 | pass |
| 3 | `keep_warm` probe 401 without header / 200 `live_ok:true` `live_status:200` with `x-cron-secret` | With `CRON_SECRET`: HTTP 200 `ok:true`, `live_ok:true`, `live_status:200`, `latency_ms:1354`, exit 0; direct POST without/wrong `x-cron-secret` -> HTTP 401 unauthorized (no outbound warm call) | pass |
| 4 | LIVE-03 audit launch snapshot (`launch_hook_off`) `ok:true` / `violations:[]` | Blocked: Sarvam MCP refused attaching credential to non-allowlisted tool URL; user must select `x-tool-secret` credential in Sarvam console, then commit and export hosted snapshot for audit. Hosted agent unchanged at `app_version 3`; audit not yet run | BLOCKED |
| 4 | LIVE-03 audit hook probe snapshot (`hook_probe`) `ok:true` / `violations:[]` | Blocked: same Sarvam MCP credential allow-list blocker; no hook-probe version committed; user console credential selection then commit/export snapshot for audit required; audit not yet run | BLOCKED |
| 5 | Launch agent version committed (reported integer `app_version` recorded in `versions.json`, hook-off, Nagaraj prompt + approved overlay) | Blocked: no new launch version committed; hosted agent remains baseline committed `app_version 3`; `versions.json` slot remains `pending-commit` with null fields. Sarvam MCP refused tool credential attachment for non-allowlisted URL; console credential selection required before configuring/committing launch version; Nagaraj prompt untouched on hosted, no overlay applied, user/client sign-off still pending | BLOCKED |
| 5 | Hook probe agent version committed (reported integer `app_version` recorded in `versions.json`, on_start nine variables) | Blocked: same MCP credential allow-list blocker; no hook-probe version committed; `versions.json` slot remains `pending-commit` with null fields | BLOCKED |
| 6 | P4-01 timed call: ticket holding line and ticket number readback (estimate/callback/complaint) | Blocked: Phase 2 Vobiz staging number/deployment missing AND Step 5 launch agent version/tool config uncommitted (hosted baseline `app_version 3`, console credential selection pending); timed call not run (holding line/ticket readback matrix pending) | BLOCKED |
| 6 | P4-02 repeated tool call / idempotency check | Blocked: Phase 2 Vobiz staging number/deployment missing AND Step 5 launch agent version/tool config uncommitted (hosted baseline `app_version 3`, console credential selection pending); repeated-call idempotency real-call check not run | BLOCKED |
| 6 | P4-03 ticket lite mode (plain noted reply, no ticket number during call, post-call ticket) | Blocked: Phase 2 Vobiz staging number/deployment missing AND Step 5 launch agent version/tool config uncommitted (hosted baseline `app_version 3`, console credential selection pending); ticket lite real-call drill not run | BLOCKED |
| 6 | P4-04 wrong-secret failure drill (calm sentence, conversation continues, post-call ticket) | Blocked: Phase 2 Vobiz staging number/deployment missing AND Step 5 launch agent version/tool config uncommitted (hosted baseline `app_version 3`, console credential selection pending); wrong-secret failure real-call drill not run | BLOCKED |
| 6 | P4-05 slow / endpoint-down failure drill (calm sentence, conversation continues, post-call ticket) | Blocked: Phase 2 Vobiz staging number/deployment missing AND Step 5 launch agent version/tool config uncommitted (hosted baseline `app_version 3`, console credential selection pending); slow/endpoint-down real-call drill not run | BLOCKED |
| 6 | P4-06 hook off launch greeting timing baseline | Blocked: Phase 2 Vobiz staging number/deployment missing AND Step 5 launch agent version/tool config uncommitted (hosted baseline `app_version 3`, console credential selection pending); hook-off greeting timing baseline not run | BLOCKED |
| 6 | P4-07 hook lite timed call (instant empty answer, no DB read, measured greeting delay) | Blocked: Phase 2 Vobiz staging number/deployment missing AND Step 5 hook-probe agent version/hook config uncommitted (hosted baseline `app_version 3`, console credential selection pending); hook lite timed real call not run | BLOCKED |
| 6 | P4-08 hook full timed call (one round trip, measured greeting delay, schema accepted) | Blocked: Phase 2 Vobiz staging number/deployment missing AND Step 5 hook-probe agent version/hook config uncommitted (hosted baseline `app_version 3`, console credential selection pending); hook full timed real call not run | BLOCKED |
| 6 | P4-09 blocked caller with hook full (`is_blocked=yes` politely ended, still logged; hook-off blocks at phone provider when supported; contact-block UI Phase 5) | Blocked: Phase 2 Vobiz staging number/deployment missing AND Step 5 hook-probe agent version/hook config uncommitted (hosted baseline `app_version 3`, console credential selection pending); blocked-caller real call not run (hook-off blocks at the phone provider when supported; contact-block UI stays Phase 5) | BLOCKED |
| 6 | P4-10 keep-warm ping no 401 and warm latency (`live_ok:true`, `live_status:200`; schedule carried to Phase 8 JOB-10, not dropped) | Hosted operator probe: GET `/live-call/warm` HTTP 200 `{"ok":true,"warm":true}` no auth/no 401; `keep_warm` with `x-cron-secret` HTTP 200 `live_ok:true`, `live_status:200`, `latency_ms:1354`; missing/wrong header HTTP 401; `cron.job` matches 0; schedule/job_runs/missed-run alerting carried to Phase 8 JOB-10 (not dropped) | pass |
| 7 | Read-only verification queries match expectations (`tool_requests`, `tickets`, `v_review_block_suggestions`, settings defaults, no schedule) | Observed on test project: (a) `tool_requests` has two `create_ticket` rows both `ok:true`, tickets `T-0045` and `T-0046` with ticket ids present; duplicate-key query returned zero rows; (b) tool tickets have `source='tool'`; estimate ticket linked after signed post-call webhook (`source_call_id` set, `calls.ticket_id` set, zero duplicate `post_call` tickets); complaint ticket unlinked before webhook as expected; (c) `v_review_block_suggestions` for synthetic pattern returned 0 rows (single probe call, below strict >10/day threshold); (d) `caller_context_bundle` returned exactly the six keys with synthetic contact, open ticket `T-0045`, empty hours/holidays/staff, settings timezone `Asia/Kolkata` and `transfer_enabled` false; (e) settings `start_hook_mode='off'`, `ticket_tool_mode='on'`, `transfer_enabled=false`; (f) no keep-warm cron job (`cron.job` matches 0; Phase 8 JOB-10) | pass |
| 8 | Confirmation no secret values were pasted | Only non-secret observations/names recorded; no secret values, signing secret, `TOOL_SECRET`, `CRON_SECRET`, service-role key, real caller PII/transcripts or raw hosted config contents were pasted or committed | pass |

> **Honesty note:** only reported observations are recorded here; unreported rows stay `Pending` / `OPEN`; reported failures stay `fail`; real-phone rows remain `Pending`/`BLOCKED` when the Phase 2 Vobiz staging number/deployment is missing. Phase 4 does not re-run Phase 3 steps — the Phase 3 `webhook-sarvam` function must already be deployed for post-call ticket creation/linking checks.

---

*Phase: 04-live-ticket-tool-hook-shell-call-path-safety*
*Runbook created by Plan 04-04; the blocking hosted checkpoint records only reported non-secret results against the non-production test project `wbuqyyyucicobxygadfq` and staging agent `AI-Inbound--c6b96606-9b6e`.*

# Phase 2 Runbook - Staging Voice Agent Setup, Deployment & Test-Call Verification

> **Who does what:** The **agent writes and commits** the generated staging agent package, the staging probe CLI, this runbook, the test-call matrix and the two ledgers. **You (the project owner)** complete the vendor consoles (Vobiz and Sarvam), run the staging probe CLI locally in your own shell with `SARVAM_API_KEY` set as a local shell environment variable, make real-phone calls to the staging number, and report observations back. The executor has no credentials, does not connect to Supabase, Sarvam or Vobiz, and cannot make calls.

> **Secrets and privacy (SEC-03, PRIV-04):** This document and every repository file name secrets only. **Never paste secret values, caller phone numbers or transcripts into this repository, a doc, a chat message or a git commit.** That includes `SARVAM_API_KEY`, the one-time webhook signing secret and any caller's number or transcript text. Reports use call reference ids, short word descriptions, IST timestamps and measured numbers only.

> **Scope guard:** Phase 2 does **not** enable transfers, does **not** attach the start hook to the launch version, does **not** install `create_ticket` (create_ticket arrives Phase 4), and adds **no on-end hook**. The staging agent is `v1-hook-off` as launch plus `v2-hook-on` only for the hook timing/schema probe.

---

## Step 0 - Vendor prerequisites (from Phase 1 open items)

Complete these in the vendor consoles before creating the staging deployment. Confirm each item back when reporting; never paste secret values.

- [ ] **Vobiz KYC and business number:** complete Vobiz KYC for the client entity and provision the staging business number. Trial numbers cannot take inbound calls.
- [ ] **Vobiz Voice Application:** create a Vobiz Voice Application with **Answer URL** and **Hangup URL** both set to `https://apps.sarvam.ai/api/app-runtime/v1/channels/vobiz` (POST), and attach the provisioned staging number to that Voice Application.
- [ ] **Sarvam-side Vobiz connection:** in Sarvam open **Deploy -> Phone Numbers -> Add Connection** and enter the Vobiz **Auth ID** and **Auth Token** (from Vobiz **Voice -> Voice Applications -> Overview**). Confirm the staging number exists on **both sides** (Vobiz Voice Application and Sarvam phone-number connection).
- [ ] **Disable Vobiz call queuing** on the account (ask Vobiz support if the toggle is not visible). Call queuing left on makes outbound calls connect late and mark failed; queuing disabled is the required Day-0 state.
- [ ] **D-08 stored webhook config (Phase 3 prerequisite, not a Phase 2 failure):** if a stored Sarvam webhook config exists, record only its **non-secret config id** (`webhook_id`, for example `<webhook-config-id>`) for the `--webhook-id` flag. Deployments must reference a stored config by `webhook_id` — never an inline URL (inline URLs are unsigned). If the stored config does not exist yet, confirm that and record D-08 as an open Phase 3 prerequisite; do not block Phase 2 on it. Never paste the one-time signing secret value.
- [ ] **Plan tier note (OPS-07):** the workspace stays on Sarvam **PAYG**, which allows **4 concurrent** calls. This is a user-accepted limitation; the busy/concurrency probe (PU-04) tests the 4-line limit and the 5th caller's experience. Nothing in Phase 2 assumes Pro or 10 lines.

---

## Step 1 - Collect client staging answers (never invent)

Fill `supabase/agent/staging/staging-config.json` **only** with answers the client actually supplied. If an answer has not arrived, leave the field pending — do not guess a language, greeting, business name or call length. Report the answers back in your checkpoint reply and the executor records them.

| Field in `staging-config.json` | Client question | Rule |
|---|---|---|
| `languages` | Q6 — the languages callers use | List of client-named languages only. Leave `[]` when unanswered. |
| `start_language` | Q6 — which language the agent starts with | Must be one of `languages`. Leave `null` when unanswered. |
| `greeting_wording` | Q15 — greeting wording | Only if the client supplied wording; it **must** contain the AI disclosure and the recording notice, otherwise the generator fails with `GREETING_MISSING_DISCLOSURE`. Leave `null` when unanswered (the honest `greeting_default` is used). |
| `business_name` | Client-supplied business name | Only when supplied; leave `null` otherwise and never invent a business name. |
| `max_call_length_min` | S17 / client confirmation | Positive integer minutes 1-60. Staging default is `15` (S17: set explicitly; platform default is undocumented). |
| `max_call_length_client_confirmed` | Client acceptance of the max call length | `true` only when the client confirms the value; otherwise leave `false`. |

Keep `ticket_tool` as `not_installed` (create_ticket arrives Phase 4) and `transfer.enabled` as `false` in Phase 2 (transfers stay off).

**If Q6 languages or the Q15 greeting are not supplied:** leave them pending, still build/commit the agent with the pending markers, and mark **CS-04 language calls and AGENT-05 BLOCKED** in `docs/staging-agent/test-call-results.md` — never invent a language and never mark them pass.

---

## Step 2 - Confirmed data snapshot, build and package regeneration

### 2.1 Understand the default snapshot

The default example snapshot `supabase/staging/staging-data.example.json` is seed-parity and **every branch and catalog row is unconfirmed** (`needs_confirmation = true`). With it the generated knowledge block is empty and the first staging agent honestly answers branch/price/wire/hour questions with "the team will confirm" (wires still speak only the fixed instruction-level wire policy). That is the expected honest baseline (CS-16).

### 2.2 Apply client-confirmed rows (only when the client confirmed values)

If and only if the client confirmed branch/catalog values, run template `UPDATE` statements in **Supabase Dashboard -> SQL Editor** using **only** the client-confirmed values in place of the placeholders. Never confirm a row the client has not confirmed. If the client confirmed only some fields of a row, delete the unconfirmed columns from the `SET` list instead of pasting placeholder text.

The templates match the Phase 1 schema (`supabase/migrations/003_catalog_and_branches.sql`): `sells` is a `text[]` array, `hours` is `jsonb`, and the catalog approximation column is `price_approx`. `series` is nullable, so use the first catalog template for named series (for example Legrand Allzy, Polycab Etira) and the second NULL-series catalog template for the rows where `series` is `NULL` in `008_seed.sql` (Finolex, Vijaya and Panasonic). Do not use `series = '<series>'` for those rows — it never matches a NULL.

```sql
-- Branch template: replace placeholders ONLY with client-confirmed values.
-- sells is text[]: one quoted array item per confirmed product group.
-- hours is jsonb: jsonb_build_object builds the stored object shape, e.g.
-- {"weekdays":"9:30 to 19:00"}; if no hours were confirmed, omit the hours line.
update public.branches
set name = '<client-confirmed branch name>',
    sells = array['<client-confirmed item 1>', '<client-confirmed item 2>'],
    phone_e164 = '<client-confirmed branch phone in E.164>',
    address = '<client-confirmed address>',
    landmark = '<client-confirmed landmark>',
    hours = jsonb_build_object('weekdays', '<client-confirmed hours text>'),
    needs_confirmation = false
where code = '<branch code>';

-- Catalog price template for a named series: only with a client-confirmed
-- price AND a confirmed unit.
update public.catalog_items
set price = <client-confirmed price number>,
    price_unit = '<client-confirmed unit>',
    price_approx = <true|false>,
    needs_confirmation = false
where category = '<category>' and brand = '<brand>'
  and series is not distinct from '<series>'::text;

-- Catalog price template for a NULL-series row (Finolex, Vijaya, Panasonic):
update public.catalog_items
set price = <client-confirmed price number>,
    price_unit = '<client-confirmed unit>',
    price_approx = <true|false>,
    needs_confirmation = false
where category = '<category>' and brand = '<brand>'
  and series is null;
```

Each statement should return `UPDATE 1`; `UPDATE 0` means the `where` placeholders did not match — re-check the branch `code`, `category`/`brand`, and whether the row's `series` is `NULL` (use the NULL-series template for Finolex, Vijaya and Panasonic). Leave unconfirmed rows untouched. Then run the read-only export query `supabase/staging/export-staging-data.sql` in SQL Editor, copy the single JSON cell it returns, review it, and save it as `supabase/staging/staging-data.json`. (Do not commit rows you do not want in git; the query never selects contacts, calls, tickets, followups, webhooks, profiles or secrets.)

### 2.3 Build the generated staging agent package

First build from the example snapshot and inspect the preview:

```
node scripts/build-staging-agent.ts --data supabase/staging/staging-data.example.json --config supabase/agent/staging/staging-config.json
```

Inspect `supabase/agent/staging/generated/knowledge-preview.md` (included/excluded rows and reasons) and `supabase/agent/staging/generated/package-manifest.json` (`knowledge_warnings`, `config_warnings` for pending client answers). When a client-confirmed `staging-data.json` has been supplied, regenerate from it:

```
node scripts/build-staging-agent.ts --data supabase/staging/staging-data.json --config supabase/agent/staging/staging-config.json
```

Run the Phase 2 package checks after generating:

```
node --test tests/phase2-knowledge-block.test.mjs tests/phase2-agent-variables.test.mjs tests/phase2-decision-rules.test.mjs tests/phase2-extraction-fixtures.test.mjs tests/phase2-agent-package.test.mjs tests/phase2-staging-probe.test.mjs tests/phase2-staging-runbook.test.mjs
```

The generated files to use in the Sarvam console are under `supabase/agent/staging/generated/`:

- `agent-instructions-v1-hook-off.md` — paste-ready launch instructions (hook off)
- `agent-instructions-v2-hook-on.md` — hook-probe instructions (hook on, not launch)
- `output-variables.json` — the 26 output variable definitions
- `knowledge-preview.md` and `package-manifest.json` — review/evidence

---

## Step 3 - Sarvam agent setup: v1 hook-off (launch) and v2 hook-on (probe)

### 3.1 Commit `v1-hook-off` (launch version)

1. In the Sarvam console create the staging agent app.
2. Paste the full instructions from `supabase/agent/staging/generated/agent-instructions-v1-hook-off.md`.
3. Configure all **26 output variables** from `supabase/agent/staging/generated/output-variables.json` with their exact names, types and enum values.
4. Set the agent languages to the **client-named languages only** (from Step 1). If Q6 is still pending, do not add or invent any language; leave language test calls BLOCKED until supplied.
5. Conversation setting: set **one explicit max call length** of **15 minutes** (staging default, S17; record the final value if the client confirms a different one). The platform default is undocumented — do not rely on it.
6. Confirm **Start hook: OFF** (v1 has no hook variables), **no on-end hook**, and **no tools** — `create_ticket` arrives Phase 4, so no ticket tool is installed in Phase 2.
7. Commit the version. Record the integer `app_version` the Sarvam console shows in `supabase/agent/staging/versions.json` under the `v1-hook-off` entry: `sarvam_app_version`, `committed_at`, `status: "committed"`. Keep `"launch_version": "v1-hook-off"` and `"is_launch": true`.

> **Hosted setup completed via Sarvam MCP (2026-12-19):** A **new staging agent** was created (existing workspace agents left untouched): `app_id = AI-Inbound--c6b96606-9b6e`, name **"AI Inbound Staging - Hook Off"**. Applied from the generated package: full `agent-instructions-v1-hook-off.md` prompt; intro greeting `Namaste, cheppandi. This is an AI assistant, and this call may be recorded. How can I help you?`; all **26 output variables** from `output-variables.json` (all `update_post_interaction: true`, enum values set, template `user_name` removed); `interaction_config.max_interaction_time_seconds = 900` (15 min); `on_start_config = null`, `on_end_config = null`; `call_transfer_config = null`; no custom/API tools added (built-in core `end_interaction` + `handle_voicemail` + `change_output_language` enabled; `query_knowledge_base` + `call_transfer` disabled). **Committed `v1-hook-off` = integer `app_version` 1** (description: "v1-hook-off staging launch version (hook OFF, no tools, 15-min max) — Committed via Voice Agents MCP"; recorded in `versions.json`). **Languages left at template defaults pending client Q6:** initial `Hindi`, supported `Hindi, Bengali, English, Gujarati, Kannada, Malayalam, Marathi, Odia, Punjabi, Tamil, Telugu` — not invented/confirmed. MCP `configure_agent`/commit path worked with human OAuth (**PU-11 evidence**). `v2-hook-on`, staging deployment (needs a phone number), and real test calls remain **pending**.

> **User-directed change — hosted staging agent now follows the "Nagaraj template" (2026-12-19):** Per user instruction ("follow that nagaraj template... it should not say that it is an AI assistant... language Telugu start language"), the newly created staging agent `AI-Inbound--c6b96606-9b6e` was updated via MCP to mirror the existing workspace agent **`Store-Inbou-7f107fc8-35b3` "Natraj Electricals Inbound Assistant"** (the Nagaraj template — that existing agent was left untouched). Copied: exact 25,231-char prompt (verified `prompt_equals_nat: true`; persona **Aparna**; contains the "never describes itself as an AI assistant, bot or virtual assistant" line), **language_config Telugu start with supported `[Telugu, Hindi, English]`**, intro audio `Namaste, cheppandi. You have called Natraj Electricals. How can I help you?`, voice `01a0cf16-8d27-75e7-a4f8-f71f57f86443` pace 1.15, all **41 agent variables** (superset of the 26: adds `caller_name`, `caller_known`, `language`, `previous_summary`, `open_ticket`, `business_status`, `transfer_available`, `transfer_number`, `is_blocked`, `ticket_number`, `products_requested`, `construction_type`, `caller_location`, `purchase_mode`, `whatsapp_status`), and the `create_ticket` placeholder webhook tool (`https://example.com/api/tools/create-ticket`; failed call falls back to "I have noted your request, the team will contact you."). `on_start_config`/`on_end_config` null; `call_transfer_config` null; max 900s; `query_knowledge_base` disabled; `handle_voicemail` + `change_output_language` enabled. **Committed as `app_version = 2`** (description: "v2: follow Natraj Electricals Nagaraj template (Aparna persona, Telugu/Hindi/English, 41 variables, Nagaraj prompt/voice/greeting) per user direction; create_ticket placeholder copied — Committed via Voice Agents MCP"); latest draft is v3. Earlier committed `app_version = 1` remains the prior generated-package version (our `versions.json` currently records that v1 commit; **hosted launch candidate is now app_version 2**).
>
> **Deviations flagged (user-directed, NOT silently waved through):** (1) **No AI disclosure** — the copied Nagaraj prompt persona explicitly presents as Aparna, a Natraj Electricals team member, and never as an AI assistant; (2) **No recording disclosure** — copied intro is `Namaste, cheppandi. You have called Natraj Electricals. How can I help you?` with neither AI nor recording notice, whereas PDF/ROADMAP Phase 2 success criterion 1 requires the greeting to include AI + recording disclosure; (3) **Unconfirmed data in prompt** — Nagaraj prompt contains branch/address/phone/price specifics that conflict with Phase 1's `needs_confirmation` seed / confirmed-only knowledge-block staging rule; (4) **`create_ticket` placeholder tool enabled** (Phase 4 live-tool boundary; points at `example.com` placeholder); (5) languages Telugu/Hindi/English (Telugu start) taken from Nagaraj template per user instruction (partial Q6 answer; other Q21 client answers still pending). These deviations need explicit user/client acceptance and must be revisited before launch/publish.
>
> **Plan-alignment correction (2026-12-19):** User clarified they meant only the **Nagaraj prompt** (not its variables/tool). The staging agent was corrected via MCP: prompt kept = Nagaraj prompt (25,207 chars; Aparna; no AI disclosure; `tool:create_ticket` reference auto-cleaned when tool deleted), **all 41 Nagaraj variables replaced by our plan's exact 26 output variables** from `output-variables.json` (extras `caller_name`, `caller_known`, `language`, `previous_summary`, `open_ticket`, `business_status`, `transfer_available`, `transfer_number`, `is_blocked`, `ticket_number`, `products_requested`, `construction_type`, `caller_location`, `purchase_mode`, `whatsapp_status` removed), and the **placeholder `create_ticket` tool deleted** (no custom/API tools; built-in core only: `end_interaction`, `handle_voicemail`, `change_output_language` enabled, `query_knowledge_base`/`call_transfer` disabled). Language Telugu start + supported `[Telugu, Hindi, English]`; intro `Namaste, cheppandi. You have called Natraj Electricals. How can I help you?`; voice `01a0cf16-8d27-75e7-a4f8-f71f57f86443` pace 1.15; `on_start_config`/`on_end_config` null; `call_transfer_config` null; max 900s. **Committed as `app_version = 3`** (description: "v3: Nagaraj prompt (Aparna persona, Telugu start, no AI disclosure per user) + plan 26 output variables restored; extra Nagaraj variables and placeholder create_ticket tool removed per plan alignment — Committed via Voice Agents MCP"); latest draft is v4. Fixed conflicts: variable/tool plan deviations (3)/(4) above are resolved. Remaining user-directed deviation: **no AI + no recording disclosure** in the Nagaraj persona/greeting (vs PDF/ROADMAP SC1) and Nagaraj prompt still contains branch/phone/price specifics that conflict with the confirmed-only staging rule — flagged for user/client sign-off before launch.

### 3.2 Commit `v2-hook-on` (hook timing/schema probe only)

1. Provide a temporary staging probe endpoint that returns JSON and logs **only request key names** — never phone numbers, transcripts or raw bodies. It is used only for the hook timing/schema probe PU-06 and should be removed or disabled after the timing test. (Phase 4 builds the real `caller-context` route.)
2. Create a second committed version of the same agent app: paste `supabase/agent/staging/generated/agent-instructions-v2-hook-on.md`, keep the same 26 output variables, same languages, same max call length, **no tools**, and attach the **on-start hook** to the temporary staging probe endpoint.
3. Commit this version and record its integer `app_version` in `supabase/agent/staging/versions.json` under the `v2-hook-on` entry (`sarvam_app_version`, `committed_at`, `status: "committed"`). Keep `is_launch: false`.
4. Keep two committed versions: `v1-hook-off` remains the launch version; use `v2-hook-on` only for hook timing/schema PU-06. After the probe, pin the deployment back to `v1-hook-off`.

---

## Step 4 - Create the staging deployment and settle the create body shape

Set `SARVAM_API_KEY` **only** in your local shell environment for the probe CLI; never commit, paste or print its value. The probe reads `SARVAM_API_KEY` from the local environment only, prints allowlisted summaries, never logs the key or PII, and never auto-retries a deployment create or switches shape by itself.

### 4.1 Try shape A (`agent_phone_number`) first

```
node scripts/staging-probe.ts create-deployment --shape=agent_phone_number --org=<org-id> --workspace=<workspace-id> --app-id=<app-id> --app-version=<v1-app-version> --connection-id=<connection-id> --phone=<staging-e164-number> --name="staging launch"
```

### 4.2 If a 4xx validation error occurs, adjust one explicit choice at a time

A 4xx validation error may reflect the **body shape** (docs types say `agent_phone_number`, examples say `phone_numbers`) or the `allowed_days` literals (`MON`..`SUN`). Make one explicit attempt per choice — the CLI never auto-switches shape and never retries a create by itself:

```
node scripts/staging-probe.ts create-deployment --shape=phone_numbers --org=<org-id> --workspace=<workspace-id> --app-id=<app-id> --app-version=<v1-app-version> --connection-id=<connection-id> --phone=<staging-e164-number> --name="staging launch"
```

If the validation error points at the day literals, pass an explicit comma list override, for example:

```
node scripts/staging-probe.ts create-deployment --shape=phone_numbers --allowed-days=MON,TUE,WED,THU,FRI,SAT,SUN --org=<org-id> --workspace=<workspace-id> --app-id=<app-id> --app-version=<v1-app-version> --connection-id=<connection-id> --phone=<staging-e164-number> --name="staging launch"
```

If a stored webhook config exists (Step 0), pass its non-secret config id via `--webhook-id=<webhook-config-id>`; never use an inline URL. The probe only emits `webhook_config: { webhook_id }`.

### 4.3 Confirm and record

- Confirm the inbound schedule in the created deployment is **`00:00`-`23:59` `Asia/Kolkata` every day** (the create body sets all seven days by default).
- Record the **working shape**, **final day literals**, **deployment id** (non-secret), whether `--webhook-id` was supplied and the validation outcome in `docs/staging-agent/provider-findings.md` (PU-01) and `supabase/agent/staging/versions.json` (`staging_deployment.deployment_id`, `create_body_shape`, `pinned_version`, `status`).
- Check deployment state and pin the launch version with `deployment-status` and `update-version` if needed (commands in the appendix).
- Report whether the Sarvam MCP `configure_agent`/commit path was tried and whether it worked with human OAuth (PU-11); no unattended REST publish is assumed.

### 4.4 LIVE-07 two-level switch mechanics (what changes what)

- **Lite modes** change only **our endpoint behaviour** (for example the hook `lite` response) and apply on the **next call** — no new agent version is needed.
- **Attaching or removing a hook or a tool** is an **agent-version change**: it requires a committed version and a guarded release.
- Two committed versions are kept: `v1-hook-off` (launch, hook OFF) and `v2-hook-on` (hook probe, not launch). Launch is always the **hook-off** version; rollback back to `v1-hook-off` is known and recorded (PU-12).
- No on-end hook and no tools are attached in Phase 2 (`create_ticket` arrives Phase 4).

---

## Step 5 - Scripted real-phone calls and provider probes

1. Follow the full scenario matrix in `docs/staging-agent/test-call-matrix.md`: execute **every CS-01..CS-17 scenario** on a real phone against the staging number, **in each client-named language** (CS-04 covers per-language calls; if languages were not supplied, mark CS-04 BLOCKED), and run **every PU-01..PU-12 provider probe**.
2. Record the results in `docs/staging-agent/test-call-results.md` (one row per executed call/scenario+language; unexecuted scenarios stay `pending`) and update `docs/staging-agent/provider-findings.md` (allowed statuses `OPEN`, `VERIFIED`, `FAILED`, `BLOCKED`, `DEFERRED`; `VERIFIED` only with a user-reported observation; unreported rows stay `OPEN`).
3. Reporting format: for each CS scenario id — language, verdict `pass`/`fail`, a short observation (what the agent said/asked, in words; **never paste caller phone numbers or full transcripts**), and the extraction check (all 26 variables reviewed via Sarvam analytics/call data); for each PU id — the measured or observed value (timings in ms, WAV bytes/duration, `wav-rate` output, request key names only, `agent_variable_keys` from the probe summary).
4. Never paste secret values, caller phone numbers or transcripts into any repository file, this runbook, the ledgers, a chat message or a commit. The probe outputs allowlisted summaries only; `list-interactions` never emits `user_contact`, transcripts or raw audio URLs.
5. Any call or probe that was not actually performed stays `pending`/`OPEN`; any failure is recorded as `fail`/`FAILED` with the observed gap, not smoothed over. No result is assumed from vendor documentation.

---

## Step 6 - Done criteria and open-items list

Phase 2 Task 3 (setup) is done when:

- Client staging answers (languages/start language/greeting/business name/max call length) are reported and recorded in `staging-config.json` — or explicitly remain pending;
- Vobiz/Sarvam prerequisites are confirmed, including `webhook_id` status (non-secret id only) and queuing disabled;
- `v1-hook-off` (launch, start hook OFF, no on-end hook, no tools) and `v2-hook-on` (probe only) are committed with both integer `app_version` values recorded in `versions.json`;
- The staging deployment exists with a recorded deployment id, working create body shape, and the `00:00`-`23:59` `Asia/Kolkata` all-days schedule;
- All repository tests pass and no secret value is pasted anywhere.

Phase 2 Task 4 (calls) is done when the CS-01..CS-17 results and PU-01..PU-12 findings are recorded from real user-reported calls/probes, with every unresolved item explicitly listed as `pending`/`OPEN`/`FAILED`/`BLOCKED` in the final report.

Open items to carry forward (do not silently close):

- Any unanswered client question (especially Q6 languages and Q15 greeting) keeps AGENT-05 and CS-04 `BLOCKED`/`OPEN`.
- D-08 stored webhook config/one-time signing secret remains a Phase 3 prerequisite if not confirmed.
- OPS-07 stays a user-accepted limitation: PAYG with 4 concurrent calls; PU-04 tests the 5th caller's experience.
- Deferred later-phase provider items S4, S6, S8, S11, S16, S19 and S20 are marked `DEFERRED`, not Phase 2 failures.

---

## Appendix - Staging probe CLI command reference (run locally with `SARVAM_API_KEY` in your shell only)

Always set `SARVAM_API_KEY` as a local shell environment variable (never commit or paste the value). The probe never logs the key and prints only allowlisted summaries.

Check deployment status:

```
node scripts/staging-probe.ts deployment-status --org=<org-id> --workspace=<workspace-id> --deployment-id=<deployment-id>
```

Update the pinned version on an active or paused deployment (PATCH flagged idempotent):

```
node scripts/staging-probe.ts update-version --org=<org-id> --workspace=<workspace-id> --deployment-id=<deployment-id> --app-version=<app-version>
```

Pause and resume the deployment:

```
node scripts/staging-probe.ts pause --org=<org-id> --workspace=<workspace-id> --deployment-id=<deployment-id>
node scripts/staging-probe.ts resume --org=<org-id> --workspace=<workspace-id> --deployment-id=<deployment-id>
```

List interactions through the analytics summary (transcript excluded, forwarded-call flag included, allowlisted fields only, `agent_variable_keys` sorted key names only):

```
node scripts/staging-probe.ts list-interactions --org=<org-id> --workspace=<workspace-id> --app-id=<app-id> --from=<ISO-from-in-IST> --to=<ISO-to-in-IST> --limit=100
```

Compute WAV storage rates from one measured recording (no API key needed):

```
node scripts/staging-probe.ts wav-rate --bytes=<measured-bytes> --duration-sec=<measured-duration-seconds>
```

The `wav-rate` output reports `bytes_per_min`, `mb_per_min`, `mb_per_3min_call` (a fixed 3-minute call at the measured rate) and `gb_per_300_calls_day` using decimal MB (1,000,000 bytes).

---

*Phase: 02-staging-voice-agent-test-call-verification*
*Runbook created by Plan 02-04; operator actions settle the two blocking checkpoints (client answers + Sarvam/Vobiz setup, then scripted calls and provider probes).*

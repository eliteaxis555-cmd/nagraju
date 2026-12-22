# Manual Integrations & Testing Checklist

Marked down **2026-12-22** from the Phase 8/9 handover state. These are the only remaining manual/provider items before full call and browser testing can run. Everything code-side and hosted Supabase-side that does not need a human provider step is already complete and verified.

> Do not paste secrets, tokens, API keys, or OTPs into chat or commit them to the repo. Put credentials in `.env.local` and Supabase Edge Function secrets, and complete console sign-ins yourself.

## Current baseline

- Hosted test Supabase project `wbuqyyyucicobxygadfq`: migrations `017`-`024` applied, 52 Edge Functions deployed (21 Phase 8 functions with `verify_jwt:false`), 12 cron jobs active, Vault `phase8_cron_secret` stored, runtime base URL set, health endpoint returns `200 {"ok":true,"status":"healthy"}`.
- Hosted site `https://nagraju.vercel.app`: production deploy connected to `main`; all 16 routes return HTTP 200.
- Full automated suite passes (`1461/1461`) and static export builds 24 routes.
- Resend/email is **intentionally deferred/off** per user decision. Email shows `not_configured` honestly, the daily digest is off, and in-app alerts / job status still work. This is not one of the 5 blockers below.

## The 5 manual items

**Update 2026-12-22 (later session):** The Sarvam telephony connection, number `+917965864577`, signed webhook and inbound deployment `nagraju-4175b3dc-7e79` are connected through Sarvam MCP. **Deployment was restored to the user's original agent version 5** after the agent was briefly switched to new versions created by MCP edits. Version 5 is the original AI Inbound Staging agent; tickets are created after the call by the signed webhook using its extracted output variables. Branch rows and business hours were corrected to match the version 5 agent prompt.

| # | Item | Owner / where | Status | What blocks testing |
|---|---|---|---|---|
| 1 | **Vobiz -> Sarvam connection + business number** | Sarvam workspace connection + number | **DONE** — connection `e1877d5d-ba-994a4980-7199` is `connection_successful`; number `+917965864577` is attached. No separate Vobiz secrets needed. | Nothing; live inbound number is ready |
| 2 | **Sarvam staging deployment** | Sarvam workspace | **DONE** — deployment `nagraju-4175b3dc-7e79` is `active`, agent `AI-Inbound--c6b96606-9b6e` at the user's deployed **version 5**, 24/7 Asia/Kolkata, signed webhook `ai-inbound--31666032-3218` attached. | Nothing; webhook smoke test returned `processed` |
| 3 | **Sarvam `create_ticket` tool + prompt overlay** | Sarvam workspace + Supabase | **NOT ACTIVE ON THE DEPLOYED VERSION** — a ticket tool was configured on later MCP-created agent versions 6/7 and tested there, but the deployment was restored to the user's original version 5. Version 5 has no in-call ticket tool; the signed webhook creates tickets after the call from the agent's extracted output variables. | Revisit only if the user wants in-call ticket number read-back (requires switching deployment to a newer committed version) |
| 4 | **Browser test login/role walkthrough** | Supabase Auth synthetic profiles or user-driven login | Open | Admin/manager/agent/viewer browser walkthrough and mobile checks cannot be run by the agent |
| 5 | **Production Mumbai (`ap-south-1`) Supabase project** | Client-owned Supabase org at launch | Open (not needed for testing) | Final production launch only; current project is Singapore `ap-southeast-1` and is a test project |

**Current live state after re-check:** hosted settings point to deployment `nagraju-4175b3dc-7e79` / status `active` / version `5`; test Supabase is clean of synthetic calls, tickets and contacts (0 calls, 0 tickets, 0 contacts, 0 webhook_events, 0 tool_requests, 0 notifications) so the next real call starts the dashboard fresh. Branches and business hours now match the agent prompt: Head office `+919246410011` (One Town, Samarangam Chowk, Main Road), Lighting `+919032510011` (opposite head office), Sanitary/plumbing/fans/appliances store `+919030510011` (opposite head office), Jaguar `+919492810011` (after ten shops, beside HDFC Bank); open 09:30-20:30 Mon-Sat, closed Sunday.

**Recording fix (2026-12-22):** the first real call created ticket `T-0182` and was saved with `calls.agent_id = null` because `public.agents` had no row for the MCP-configured app. Recording playback therefore returned "No recording is available". Added the `agents` row for `AI-Inbound--c6b96606-9b6e` (AI Inbound Staging, version 5) and backfilled the existing call's `agent_id`. Verified `recording-stream` now returns `200 audio/wav` for the real call. Future calls will link automatically via `apply_inbound_result`.

## 1. Vobiz connection and number

- [ ] Complete Vobiz **KYC** for the client entity.
- [ ] Provision a business phone number in Vobiz.
- [ ] Copy Vobiz **Auth ID** and **Auth Token** (do not paste them in chat).
- [ ] Create a Vobiz **Voice Application** with:
  - Answer URL: `https://apps.sarvam.ai/api/app-runtime/v1/channels/vobiz` (POST)
  - Hangup URL: `https://apps.sarvam.ai/api/app-runtime/v1/channels/vobiz` (POST)
- [ ] Attach the provisioned number to that Voice Application.
- [ ] Ask Vobiz support to **disable call queuing** on the account (Sarvam warns queued outbound calls connect late and mark failed).
- [ ] Add Edge Function secrets `VOBIZ_AUTH_ID` and `VOBIZ_AUTH_TOKEN` to Supabase project `wbuqyyyucicobxygadfq`.
- [ ] Connect the Vobiz credentials to Sarvam under Deploy -> Phone Numbers -> Add Connection, and attach the number.
- [ ] After credentials are present, set `vobiz_cdr_enabled` in `phase8_runtime_config` and verify the `lost-call-check` / `reconcile` jobs can read Vobiz CDRs.

Acceptance: Sarvam shows a connection and number; inbound test call rings the agent; Vobiz call appears in CDR; `vobiz_cdr_enabled` is on and `lost-call-check` no longer reports provider-not-configured.

## 2. Sarvam staging deployment

- [ ] Confirm agent `AI-Inbound--c6b96606-9b6e` and a committed version are selected.
- [ ] Create the inbound deployment on the Vobiz number.
- [ ] Schedule `00:00`-`23:59` `Asia/Kolkata`, all days for staging.
- [ ] Attach the stored signed webhook config `ai-inbound--31666032-3218` (do not use inline URL; inline deliveries are unsigned).
- [ ] Resolve the deployment-create body shape on the first real create call (`phone_numbers` vs `agent_phone_number`; docs disagree).
- [ ] Keep Vobiz forwarding / old line as fallback for the first week of any live-number switch.

Acceptance: deployment is active; a real test call produces a signed webhook delivery; `reconcile` can list/retry failed deliveries; first test call reveals paused / outside-window / busy behaviour.

## 3. Sarvam `create_ticket` tool, prompt and knowledge sign-off

- [ ] Create/attach `create_ticket` tool to agent `AI-Inbound--c6b96606-9b6e` (Sarvam MCP refuses secret auth on tools, so the tenant must select the credential once in the Sarvam console).
- [ ] Tool URL: `https://wbuqyyyucicobxygadfq.supabase.co/functions/v1/live-call/tool-create-ticket`
- [ ] Select auth header `x-tool-secret` in Sarvam console (secret value is in Supabase Edge secrets; do not paste it).
- [ ] Set Max wait to `3000` ms, the calm failure sentence, and reply variable `ticket_number`.
- [ ] Add prompt overlay: say a short line before the tool call, repeat only the returned ticket number, and use the calm fallback sentence if the tool fails.
- [ ] Decide prompt/disclosure status:
  - Current staging prompt is the Nagaraj/Aparna prompt and has **no AI or recording disclosure**.
  - It also contains **unconfirmed branch/phone/price details**.
  - Choose either: staging-only acceptance with this prompt, or update to the confirmed-only knowledge block plus disclosure before demo/testing.
- [ ] Confirm knowledge publish content with the client. Catalogue rows remain `needs_confirmation = true`; no unconfirmed prices/branches should be published as confirmed knowledge.

Acceptance: test call triggers `create_ticket`; staff see ticket; only the returned `ticket_number` is read back; fallback sentence works when the tool is slow/fails; client has signed off on disclosure and knowledge wording.

## 4. Browser test login and role walkthrough

- [ ] Phase 5 synthetic staff profiles exist (`admin`, `manager`, `agent`, `viewer`), but their passwords/operator login are not available to the agent.
- [ ] Either add usable test login details to `.env.local` or log in/drive the browser yourself while the agent guides the walkthrough.
- [ ] Walkthrough scope once logged in:
  - Today, Calls, Call detail, Contacts, Tickets, Follow-ups, Review, Reports/Analytics, Credit/Billing, Safety net.
  - Admin/manager/agent/viewer role gates and read-only viewer behaviour.
  - CSV export, lost-call upload dialog, manual backup dialog, mobile layout (390px) and keyboard/focus checks.
- [ ] Real-phone test call matrix (language/greeting, pricing, estimate, callback, complaint, ticket readback, transfer rules) after items 1-3.

Acceptance: all four roles exercised in browser; no permission errors; mobile analytics compact/tabbed; real-phone scripted calls pass and are recorded honestly in the runbook.

## 5. Production Mumbai project (launch only, not testing)

- [ ] Create the client-owned Supabase production project in **Mumbai `ap-south-1`** (region is immutable after creation).
- [ ] Re-apply all migrations, Edge Functions, secrets, Vault secret, runtime config and 12 cron jobs.
- [ ] Re-verify hosted health, cron runs, RLS and DPDP checks.
- [ ] Move production webhook config / Vobiz number / callback URLs only at launch.

Note: the current test project is in `ap-southeast-1` (Singapore) and has no confidential data. Do not treat it as production.

## After all 5 are cleared

1. Synthetic signed webhook test (ingestion, ticket fallback, wallet charge, score, alerts).
2. Real test call to the Vobiz number (full call script matrix).
3. Browser role walkthrough with synthetic profiles.
4. Safety-net job checks (reconcile, lost-call-check/import, wallet-guard, ticket-sla, capacity-watch, maintenance, archive, digest-off, weekly backup storage only).
5. Phase 9 DPDP / audit / health / go-no-go acceptance matrix.

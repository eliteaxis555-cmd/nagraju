# API Coverage — Sarvam Voice Agents

Phase 1 builds only the shared Sarvam client module and logging helper (D-14, AGENT-16); endpoint-specific calls arrive in their roadmap phases. Every capability below is decided; OPT-OUT rows are not-needed-yet in Phase 1, not dropped from the project.

| capability | decision | reason |
|---|---|---|
| REST auth via `X-API-Key` header on every call | INTEGRATE | Shared transport in `supabase/functions/_shared/sarvam.ts` built in Phase 1 (D-14) |
| Deployments: create (staging/live) | OPT-OUT | Not needed in Phase 1 — staging deployment and body-shape verification belong to Phase 2 |
| Deployments: update (PATCH `app_version`) | OPT-OUT | Not needed in Phase 1 — guarded release belongs to Phase 6, after Phase 2 staging tests |
| Deployments: pause/resume status | OPT-OUT | Not needed in Phase 1 — operator release controls belong to Phase 6 |
| Deployments: read status/version (sync) | OPT-OUT | Not needed in Phase 1 — deployment-sync belongs to Phase 6 |
| Webhook configs: create stored config referenced by `webhook_id` | INTEGRATE | Day-0 console step only in Phase 1 (D-08): create config, capture one-time signing secret; no API call code yet |
| Webhook deliveries: list (incl. failed) | OPT-OUT | Not needed in Phase 1 — reconcile backfill belongs to Phase 8 |
| Webhook deliveries: retry (≤200 attempt_ids) | OPT-OUT | Not needed in Phase 1 — retry/reconcile safety net belongs to Phase 8 |
| Analytics: interactions list (inbound, 24h window) | OPT-OUT | Not needed in Phase 1 — reconcile pull belongs to Phases 3 and 8 |
| Analytics: transcript by `interaction_id` | OPT-OUT | Not needed in Phase 1 — transcript storage belongs to Phase 3 |
| Analytics: recording WAV stream by `interaction_id` | OPT-OUT | Not needed in Phase 1 — on-demand recording-stream belongs to Phase 5 |
| Instant outbound calls (callbacks) | OPT-OUT | Not needed in Phase 1 — manual-first callbacks and gated auto-dial belong to Phase 7 |
| Agent authoring REST (edit instructions, commit version) | OPT-OUT | No public unattended REST exists (STACK S12) — publish is manual paste/MCP in Phase 6 |
| Agent authoring via Sarvam MCP (`configure_agent`, commit) | OPT-OUT | Human OAuth operator tool only, no unattended credential — used manually in Phase 6 |
| Vobiz CDR API (list/export) for lost-call check | OPT-OUT | Not needed in Phase 1 — lost-call-check belongs to Phase 8 |

Telephony note (not Sarvam): Vobiz number/KYC and the Sarvam-side Vobiz connection (Auth ID/Token, voice application, call queuing off) are user console checklist items recorded in Phase 1 (D-05); no Vobiz API code is built in this phase.

---
phase: "01"
slug: "day-0-setup-secure-schema-seed-foundation"
status: verified
# threats_open = count of OPEN threats at or above workflow.security_block_on severity (the blocking gate)
threats_open: 0
asvs_level: 1
created: "2026-12-18"
verified: "2026-12-19"
---

# Phase 01 — Security

> Per-phase security contract: threat register, accepted risks, and audit trail.

---

## Trust Boundaries

| Boundary | Description | Data Crossing |
|----------|-------------|---------------|
| Sarvam REST -> shared module (`_shared/sarvam.ts`) | API key crosses here; must never reach logs, errors, browser code or git | Sarvam API key (secret), request/response bodies |
| Browser/PostgREST -> Supabase tables/views | RLS + grants + masked views are the only enforcement | Caller phone numbers, transcripts, raw Sarvam payloads |
| SQL files -> hosted Supabase project | User pastes in SQL Editor (D-01); no CLI/password path in this phase | Schema, RLS policies, seed data |
| Local env file -> repo | Optional user-provided project URL/keys (D-03) stay gitignored and unprinted | Project URL / keys (secret) |
| Runbook/console -> secrets | One-time webhook signing secret and API keys cross here once into Edge Function secrets; names only in repo | Secret values (never committed) |

---

## Threat Register

| Threat ID | Category | Component | Severity | Disposition | Mitigation | Status |
|-----------|----------|-----------|----------|-------------|------------|--------|
| T-1-01 | Spoofing | `supabase/functions/_shared/sarvam.ts` | high | mitigate | API key is a caller-supplied parameter sent as `X-API-Key` on every attempt; module never reads env/hardcodes; `SarvamError` carries status/category/attempt only; tests assert header presence and key absence from logs/errors | closed |
| T-1-02 | Information Disclosure | `supabase/functions/_shared/log.ts` + `sarvam.ts` | high | mitigate | `safeLog` routes every fields payload through `redactPii`; `maskPhoneForLog` keeps last 4 only; tests assert fixture phone/transcript/key substrings absent from log output | closed |
| T-1-03 | Tampering | `_shared/sarvam.ts` retry path | medium | mitigate | POST creates default to one attempt; retries only for safe methods or explicitly idempotent-flagged calls, ceiling initial + 2; tests cover no-retry-on-create and 3-attempt ceiling | closed |
| T-1-04 | Elevation of Privilege | `supabase/migrations/002_core_identity.sql` | high | mitigate | RLS enabled on `profiles`/`settings`/`contacts` with public/anon/authenticated privileges revoked until 006 policies/grants; static test asserts | closed |
| T-1-05 | Tampering | `tickets one_ticket_per_call_type` + `tool_requests` guard | high | mitigate | Partial unique `one_ticket_per_call_type` NULL-safe; `tool_requests(interaction_id, tool, args_digest)` unique with all three key columns NOT NULL; `webhook_events.interaction_id` NOT NULL under `unique (source, interaction_id)`; tests + verification snippets 9/10/13 | closed |
| T-1-06 | Tampering | `calls`/`contacts` monotonic triggers | medium | mitigate | `enforce_monotonic_last_event_at()` BEFORE UPDATE triggers raise NOTICE and `return old` when `last_event_at` goes backwards; static test + verification snippet 14 | closed |
| T-1-07 | Elevation of Privilege | 003/004 tables pre-policy state | high | mitigate | RLS enabled + public/anon/authenticated privileges revoked on every 003/004 table (incl. `v_wallet`); static tests assert | closed |
| T-1-08 | Elevation of Privilege | `supabase/migrations/006_rls_and_grants.sql` | high | mitigate | `is_active_user()` gate on every read policy; per-role policy matrix; least-privilege grants; four service-role-only write tables get SELECT-only grants + zero write policies; `guard_profiles_privileged_columns()` trigger; viewer-excluding SELECTs on phone/raw tables | closed |
| T-1-09 | Information Disclosure | `supabase/migrations/007_masked_views.sql` | high | mitigate | `mask_phone_e164` + `mask_viewer_jsonb` (phone-shaped values under phone-like keys only); owner-privileged masked views embed `where public.is_active_user()` and viewer CASE (dialed_number + variables/jsonb masked); `revoke all from anon, authenticated` before `grant select to authenticated` only | closed |
| T-1-10 | Spoofing | `profiles.active` deactivation path | medium | mitigate | `is_active_user()` requires `active = true`; all 006 SELECT policies gated on it; 007 views embed the same gate; inactive read denied per verification snippet 16; Realtime socket revocation deferred to Phase 5 | closed |
| T-1-11 | Information Disclosure | `docs/runbook-phase1.md` + pasted-back outputs | high | mitigate | Secret names only, never values; Step 0 queries return only version/extension info; `.gitignore` ignores `.env*` local files; static tests assert no secret-assignment-shaped literal | closed |
| T-1-12 | Tampering | `supabase/migrations/008_seed.sql` | high | mitigate | All 22 seeded branch/catalog rows `needs_confirmation = true`; all 18 catalog rows `price_unit = null`; prices exactly as written; only Zencelo `price_approx = true`; illegible/unwritten values NULL; static tests + verification snippets 23–27 | closed |
| T-1-13 | Spoofing | Sarvam stored webhook config (Day-0 step) | high | mitigate | **Closed 2026-12-19:** stored Sarvam webhook config `ai-inbound-call-dashboard` created via API referenced by `webhook_id` `ai-inbound--31666032-3218` with HTTPS callback `https://wbuqyyyucicobxygadfq.supabase.co/functions/v1/webhook-sarvam` (never inline URL); one-time signing secret captured directly into Supabase Edge Function secrets as `SARVAM_WEBHOOK_SIGNING_SECRET` (verified secret name present; value never printed/persisted in repo). Runbook Step 3 / D-08 updated. **Rotated 2026-12-19** to `ai-inbound--31666032-3218` (same name/URL; old config deleted; new signing secret stored in Edge secrets + gitignored local env, value never printed; future deployment must reference new webhook_id) | closed |
| T-1-14 | Tampering | hosting decision (Vercel Hobby) | medium | accept | Decision recorded 2026-12-18: user requires $0 hosting and explicitly chose **"Keep Vercel free, accept licence risk"** (Vercel Hobby/free tier) over compliant alternatives (Vercel Pro / free-commercial host such as Cloudflare Pages free). Recorded as a **user-accepted licence-risk deviation** — Hobby is non-commercial-only and NOT compliant with the plan's licence boundary; accepted risk logged below (AR-2) | closed |
| T-1-SC (01-01) | Tampering | package installs | low | accept | Zero-dependency design verified: no package.json/lockfile, Node built-ins + native fetch only; accepted risk logged below | closed |
| T-1-SC (01-02) | Tampering | package installs | low | accept | Zero-dependency design verified: no package.json/lockfile, Node built-ins only; accepted risk logged below | closed |
| T-1-SC (01-03) | Tampering | package installs | low | accept | Zero-dependency design verified: no package.json/lockfile, Node built-ins only; accepted risk logged below | closed |
| T-1-SC (01-04) | Tampering | package installs | low | accept | Zero-dependency design verified: no package.json/lockfile, Node built-ins only; accepted risk logged below | closed |

*Status: open / closed / open — below block_on threshold (non-blocking)*
*Severity: critical > high > medium > low — only open threats at or above `workflow.security_block_on` (high) count toward `threats_open`*
*Disposition: mitigate (implementation required) / accept (documented risk) / transfer (third-party)*

---

## Open Threats

None — `threats_open: 0`. T-1-13 was closed on 2026-12-19 when the stored Sarvam webhook config + Supabase Edge secret capture were verified directly. T-1-14 is closed via the user-accepted licence-risk deviation recorded in the runbook (AR-2).

---

## Accepted Risks Log

| Risk ID | Threat Ref | Rationale | Accepted By | Date |
|---------|------------|-----------|-------------|------|
| AR-1-SC | T-1-SC (01-01..01-04) | Zero third-party dependencies in Phase 1: no package installs exist (Node built-ins and native fetch only), so package-install tampering surface is nil. Re-evaluate if a dependency is introduced in a later phase. | GSD security audit (ASVS L1, block_on high) | 2026-12-18 |
| AR-2 | T-1-14 | Hosting licence risk: user explicitly chose free-tier Vercel Hobby (non-commercial licence only) over Vercel Pro or a free-commercial host such as Cloudflare Pages free. Commercial use on Hobby may lead to account suspension under Vercel's terms; accepted_by: user via chat 2026-12-18. Revisit if the client requires a compliant host before launch. | User (via chat) | 2026-12-18 |

---

## Security Audit Trail

| Audit Date | Threats Total | Closed | Open | Run By |
|------------|---------------|--------|------|--------|
| 2026-12-18 | 18 | 16 | 2 (1 at/above high — T-1-13 blocking; 1 medium below threshold — T-1-14) | gsd-security-auditor |
| 2026-12-18 | 18 | 17 | 1 (T-1-13 at/above high — blocking) | orchestrator update: T-1-14 closed via user-accepted licence-risk deviation AR-2 |
| 2026-12-19 | 18 | 18 | 0 | orchestrator update: T-1-13 closed — stored webhook config `ai-inbound--31666032-3218` created and signing secret stored in Supabase Edge secrets `SARVAM_WEBHOOK_SIGNING_SECRET` (verified name present) |

---

## Sign-Off

- [x] All threats have a disposition (mitigate / accept / transfer)
- [x] Accepted risks documented in Accepted Risks Log
- [x] `threats_open: 0` confirmed — T-1-13 closed 2026-12-19
- [x] `status: verified` set in frontmatter

**Approval:** verified 2026-12-19 — `threats_open: 0` (T-1-13 closed with stored webhook config + signing secret captured in Edge Function secrets; T-1-14 closed as user-accepted licence-risk deviation AR-2)

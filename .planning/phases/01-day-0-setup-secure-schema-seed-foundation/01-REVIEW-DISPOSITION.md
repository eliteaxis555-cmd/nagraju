---
phase: "01"
slug: "day-0-setup-secure-schema-seed-foundation"
review: "01-REVIEW.md"
updated: "2026-12-18"
---

# Phase 01 — Code Review Disposition Ledger

Every finding in `01-REVIEW.md` with its disposition. `fixed` = resolved in a commit on this branch; `deferred` = consciously postponed with a reason.

| Finding | Severity | Disposition | Source / Reason |
|---------|----------|-------------|-----------------|
| WR-01 | warning | fixed | 7a88957 — timeout stays active through 2xx body read; body-read return + error typed/logged; tests added |
| WR-02 | warning | fixed | 7a88957 — retry only GET/HEAD/OPTIONS/PUT/DELETE unless `idempotent: true`; PATCH default 1 attempt; tests added |
| WR-03 | warning | fixed | 7a88957 — absolute/scheme/`//` URLs rejected with SarvamError config before fetch; origin assertion; tests added |
| WR-04 | warning | fixed | 0a53c37 — guard bypass for `current_user in ('postgres','supabase_admin')`; runbook note; static tokens preserved |
| WR-05 | warning | fixed | 0a53c37 — verification snippet 5 split (anon all false; authenticated real post-006 grants); runbook row 5 aligned |
| WR-06 | warning | fixed | 0a53c37 — `mask_viewer_jsonb_phone_value` helper carries phone-key context through arrays/nested objects, masks numeric/leading-paren phones, key regex adds whatsapp/msisdn/tel; tests + snippet 18 updated |
| WR-07 | warning | fixed | 0a53c37 — .gitignore ignores `.env`, `.env.local`, `.env.*`, keeps `!.env.example` |
| WR-08 | warning | fixed | 7a88957 — SECRET_KEY_RE substring-based covers compound secret names; tests added |
| IN-01 | info | fixed | 0a53c37 — sequence grants hardened in 006 (revoke from public/anon/authenticated; grant usage,select to authenticated) |
| IN-02 | info | deferred | Deferred: no local Postgres to author/execute a 009 audit-trigger proof snippet; re-verify 009 triggers against hosted DB when re-pasting 009 (tracked in runbook) |
| IN-03 | info | fixed | 0a53c37 — runbook warns re-pasting 008 overwrites client-adjusted scoring and 009 resets Finolex flags |
| IN-04 | info | fixed | 7a88957 — non-2xx bodies drained/cancelled before retry/throw |
| IN-05 | info | fixed | 7a88957 — redactPii tracks active recursion path (`seen.delete`), shared non-cyclic objects redact normally |
| IN-06 | info | fixed | 0a53c37 — verification header + runbook scope updated to 001–009, guarded/re-runnable wording |
| IN-07 | info | deferred | Deferred: `created_by` binding on staff note/event inserts is revisited with the Phase 5 staff permission/UI work (low-risk internal audit attribute; service_role/manager flows unaffected) |

**Summary:** 0 critical · 8/8 warnings fixed · 5/7 info fixed · 2 info deferred (with reasons) · 57/57 local tests passing after fixes (`node --test supabase/functions/_shared/sarvam.test.ts` 26 pass; `node --test tests/phase1-static.test.mjs` 31 pass).

**Re-paste reminder for existing hosted DB:** re-paste `supabase/migrations/006_rls_and_grants.sql`, then `supabase/migrations/007_masked_views.sql`, then paste `supabase/migrations/009_catalog_audit_triggers.sql` (all idempotent). Do not re-paste `008_seed.sql` unless client-adjusted `settings.scoring` may be reset.

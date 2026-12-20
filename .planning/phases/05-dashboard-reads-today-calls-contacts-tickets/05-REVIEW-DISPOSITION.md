# Phase 05: Code Review Disposition

**Source review:** `.planning/phases/05-dashboard-reads-today-calls-contacts-tickets/05-REVIEW.md` (commit `a40ca5c`)
**Disposition date:** 2026-12-20
**Scope:** CR-05-01 through CR-05-13 (4 Medium, 6 Low, 3 Info)

## Finding Disposition

| ID | Severity | Status | Commit | Summary |
|---|---|---|---|---|
| CR-05-01 | Medium | fixed | `045b8f2` | Separated initial load from background/Realtime refresh on Today, Tickets, Call, Contacts and Calls pages: loading gate only before first data; existing content, `TicketActions` forms and `<audio>` stay mounted; background errors do not clear rendered data; Call audio id-reset only on explicit id change; static tests assert the contract. |
| CR-05-02 | Medium | fixed | `6258bb6` | Contacts now resets all contact-scoped state (`eraseConfirm`, `eraseReason`, `blockReason`, `scoreReason`, `noteBody`, `notice`, `actionError`, edit form, loaded detail rows) in a `useEffect` keyed on `contactId`, covering A -> list -> B and erase navigation; static test asserts every reset call. |
| CR-05-03 | Medium | fixed | `3265487` | `review_call` now recomputes derived `transferred` from corrected outcome and stored `end_reason`, includes `transferred` in returned call payloads, clears `transfer_answered` when no longer transferred, and rejects `transfer_answered` on non-transferred calls with mapped `call_not_transferred` (400); added SQL verification cases for to/from transferred, CALL_TRANSFER end reason and guard, plus mapping/UI tests. |
| CR-05-04 | Medium | fixed | `56086c4` | Added pure `fetchAllRows` range-paging helper (`src/lib/paging.mjs`) and replaced `.limit(1000/500)` reads on Today, Tickets and Call catalog with complete paging; loop advances ranges, terminates on short page and reports `pagination_limit_exceeded` rather than silently truncating; pure + static tests added. |
| CR-05-05 | Low | fixed | `6258bb6` | Contacts edit form now initializes from `contact?.id` only (via `editFormFromValues`) and explicitly re-syncs after a successful profile save; background refreshes with fresh `aliases`/`tags` array references no longer wipe unsaved edits; static test asserts the dependency/save contract. |
| CR-05-06 | Low | fixed | `459f9d6` | `update_ticket` rejects `outcome`/`resolution_note` unless the effective status is `closed` and the ticket is `estimate_request`, using mapped `invalid_ticket_close`; mirrored `validateTicketUpdate`; SQL negative cases cover open estimate, open complaint and non-estimate close with outcome; static/pure tests added. |
| CR-05-07 | Low | fixed | `6fbf3e8` | Call `playAudio` now uses `AbortController` + request sequence + active call id refs; aborts on unmount, id change, Stop/Cancel and new Play; stale checks discard late responses and revoke late object URLs; audio state resets on id change; Cancel button added while loading; static tests added. |
| CR-05-08 | Low | fixed | `90fae60` | All eight Edge entry `misconfiguredResponse` guards now return `access-control-allow-origin: *` on the constant 500 `server_misconfigured` body and answer `OPTIONS` with 204 + allow-methods/allow-headers (GET/POST as appropriate), keeping a single constant Response construction with no env interpolation; entry static tests updated. |
| CR-05-09 | Low | fixed | `8930338` | Migration static test now slices the `return_deactivated_assignee_tickets()` function body and asserts the exact `set assigned_to = null, updated_at = now() where t.id = v_ticket.id` update plus non-closed selection; vacuous `v_device`/`v_contact` alternatives removed. |
| CR-05-10 | Low | resolved-in-docs | `5ee4e46` | Runbook W5-07/W5-25 now distinguish the earlier post-sign-out old-token 401 `unauthorized` (token verification/revocation) from the orchestrator's direct hosted re-observation with a valid pre-deactivation token + `profiles.active=false` returning 403 `forbidden` on `contact-notes` (with CORS allow-origin) and `contacts-update`; cites unit/SQL inactive-actor coverage. |
| CR-05-11 | Info | resolved-in-docs | `5ee4e46` | Runbook W5-13 narrowed to observed filters/empty-state/clear/rows plus shared Realtime factory tests (no separate live Calls probe); W5-23 narrowed to the single synthetic ticket INSERT observed on Tickets plus shared factory tests, with per-table probes/channel-count marked not completed and status changed to `BLOCKED`. |
| CR-05-12 | Info | fixed | `fd2f593` | Replaced non-synthetic phone-shaped literals in `tests/phase5-today.test.mjs` and `tests/phase5-recording-stream.test.mjs` with the allowed synthetic `+919000000054` while preserving leak assertions. |
| CR-05-13 | Info | fixed | `5ee4e46` | Added explicit UI helper text beside Erasure reason warning not to enter caller name/phone/email/PII (use a reference code), and added runbook DPDP operator guidance that `audit_log.after.reason` retains the reason; preserved `erase_contact` stored-reason contract and verification SQL expectation. No sanitization contract change. |

## Verification Evidence

- **Phase 5 12 test files + Phase 1 static (13-file command from `05-09-PLAN.md`):** `258 tests, 258 pass, 0 fail` (~9.7 s).
- **Full local suite:** `node --test tests` -> `603 tests, 603 pass, 0 fail` (~26.8 s).
- **Sarvam transport tests:** `node --test supabase/functions/_shared/sarvam.test.ts` -> `26 tests, 26 pass, 0 fail`.
- **Local static build:** `npm run build` -> Next.js 16.5.3 static export succeeded, compiled and generated 8 static pages (`/`, `/_not-found`, `/call`, `/calls`, `/contacts`, `/login`, `/tickets`). No hosted env/secrets were supplied or printed by the fixer (Next printed its automatic `.env.local` environment name only).
- **SQL/migration static checks:** `tests/phase5-migration-static.test.mjs` 8/8 pass after migration 013/verification SQL edits; frozen migrations 001-012 untouched; only `supabase/migrations/013_dashboard_operations.sql` changed.
- **Working tree hygiene:** per-finding commits staged only exact task paths; untracked `.opencode/`, `.planning/state.json`, phase 06 planner directory and copied PDF were left untouched; no generated `out/`/`.next/`/`node_modules/` artifacts committed.

## Notes

- **INFO findings not requiring contract changes:** CR-05-11/CR-05-13 were addressed as honesty/privacy guidance; CR-05-12 as test-hygiene replacement. No INFO finding required weakening a test or changing the `erase_contact` stored reason contract. The `05-09-PLAN.md` `confidence: low` estimate was an authoring-confidence note, not a source finding; no code change required for it.
- **Review positives / already-fixed items preserved:** the review's verified strengths (SECURITY DEFINER/search_path/grants, actor checks, viewer/agent denials, handler auth/CORS, masking, RLS-only frontend reads, static-export guardrails) remain intact. The previously fixed orchestrator items `da2b9c5` (`add_contact_note returning * into v_note`) and `bf6986b` (handler-level CORS preflight/allow-origin) were not re-reported and are unchanged.
- **Residual issues/PRs:** none of CR-05-01..13 remain open in local code/tests/docs. Hosted re-verification is still required because this fixer performed no hosted/Supabase/Sarvam/MCP/network actions.

## Required Orchestrator Follow-up (not performed here)

1. Re-apply `supabase/migrations/013_dashboard_operations.sql` on the non-production test project and re-run `supabase/tests/phase5_verification.sql` (rolled back) — new `transferred`/`call_not_transferred` and ticket close-scope assertions are included.
2. Redeploy all eight Phase 5 Edge Functions with `--no-verify-jwt`: `contacts-update`, `contact-block`, `contact-notes`, `lead-score-override`, `contact-erase`, `call-review`, `tickets-update`, `recording-stream` (entry CORS misconfigured guards and shared modules updated locally).
3. Rebuild the static `out/` directory with the real public build env and redeploy/host-smoke the browser flows; re-observe any hosted walkthrough rows affected by corrected behavior as needed.

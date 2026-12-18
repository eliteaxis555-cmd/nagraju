---
phase: 01-day-0-setup-secure-schema-seed-foundation
reviewed: 2026-12-18T12:00:00Z
depth: standard
files_reviewed: 16
files_reviewed_list:
  - .gitignore
  - docs/runbook-phase1.md
  - supabase/functions/_shared/log.ts
  - supabase/functions/_shared/sarvam.test.ts
  - supabase/functions/_shared/sarvam.ts
  - supabase/migrations/001_extensions_and_types.sql
  - supabase/migrations/002_core_identity.sql
  - supabase/migrations/003_catalog_and_branches.sql
  - supabase/migrations/004_operational_tables.sql
  - supabase/migrations/005_idempotency_and_triggers.sql
  - supabase/migrations/006_rls_and_grants.sql
  - supabase/migrations/007_masked_views.sql
  - supabase/migrations/008_seed.sql
  - supabase/migrations/009_catalog_audit_triggers.sql
  - supabase/tests/phase1_verification.sql
  - tests/phase1-static.test.mjs
findings:
  critical: 0
  warning: 8
  info: 7
  total: 15
  necessity: 0
status: issues_found
---

# Phase 1: Code Review Report

**Reviewed:** 2026-12-18T12:00:00Z
**Depth:** standard
**Files Reviewed:** 16
**Status:** issues_found

## Summary

Reviewed all 16 Phase 1 source files: the nine SQL migrations (extensions/types, core identity, catalog/branches, operational tables, idempotency/triggers, RLS/grants, masked views, seed, catalog/branch audit triggers), the manual verification SQL, the shared Sarvam transport and safe-logging modules, their Node smoke tests, the static contract test harness, the runbook and `.gitignore`.

Assessment of intent: D-12/D-13 hardening (NOT NULL idempotency keys, partial unique indexes, monotonic triggers, owner-privileged masked views with an embedded `is_active_user()` gate, viewer-excluding base-table policies, service-role-only write tables) matches the plans and was **not** flagged. The schema, grants and RLS matrix are largely sound: every table has RLS enabled, anon holds no table/view/function grants, the four service-role-only write tables carry no authenticated write grant or policy, the SECURITY DEFINER helpers pin `search_path = ''`, and 009's audit triggers are ordered so a re-paste does not log the Finolex sync.

Tool run: `node --test supabase/functions/_shared/sarvam.test.ts tests/phase1-static.test.mjs` — 50/50 pass.

No Critical findings. The main problems are: (1) the Sarvam transport clears its abort timer before reading the response body, leaving a stalled body unbounded and a body-read error outside the typed/logged error path; (2) the profiles guard trigger has no `postgres`/SQL-editor bypass, so the project owner cannot change `profiles.role`/`active` from the SQL Editor; (3) verification snippet 5 (and runbook row 5) expects every `authenticated` privilege to be `false`, which is false once 006 is applied; (4) several viewer-masking edge shapes escape `mask_viewer_jsonb`; (5) `.gitignore` and `log.ts` secret-key redaction are narrower than the secrets they are meant to protect. `necessity-review.md` was read and no necessity findings were identified (necessity: 0).

## Warnings

### WR-01: Timeout is cleared before the response body is read

**File:** `supabase/functions/_shared/sarvam.ts:258-264`
**Severity:** Warning
**Issue:** `clearTimeout(timer)` runs as soon as `fetchImpl` resolves (line 258), and only then is `await readResponseBody(res)` awaited (line 264). In real fetch (`await fetch()` resolves on headers), a response whose body stalls or streams endlessly is never aborted by `timeoutMs`, breaking the 15-second-per-attempt contract. A rejection from `res.text()` on a 2xx response also escapes as a raw error — it is neither wrapped in `SarvamError` nor logged through `safeLog`, contradicting the module contract that every error path is typed and redacted. The tests only use response mocks whose `text()` resolves immediately, so this path is unexercised.
**Fix:** Keep the timer alive until the body is consumed and wrap the body read:
```ts
if (status >= 200 && status < 300) {
  try {
    return (await readResponseBody(res)) as T;
  } catch {
    const aborted = controller.signal.aborted;
    safeLog(aborted ? 'warn' : 'error',
      aborted ? 'sarvam_request_timeout' : 'sarvam_request_network_error',
      { method: upperMethod, path: safePath, attempt, maxAttempts, timeoutMs });
    throw new SarvamError(aborted ? 'timeout' : 'network',
      aborted ? `Sarvam request timed out after ${timeoutMs}ms`
              : 'Sarvam request failed while reading the response body',
      null, attempt);
  } finally {
    clearTimeout(timer);
  }
}
clearTimeout(timer); // non-2xx branches below
```

### WR-02: Retry policy treats PUT/PATCH/DELETE as retry-safe (`!isPost`)

**File:** `supabase/functions/_shared/sarvam.ts:14-18,207-209,267`
**Severity:** Warning
**Issue:** `const canRetry = !isPost || options.idempotent === true;` retries every non-POST method, including `PATCH`. The plan/D-14 wording is "safe methods and explicitly-flagged calls retry"; HTTP `PATCH` is neither safe nor guaranteed idempotent, and Sarvam's deployment update is a `PATCH` (`/deployments/{id}`). A 5xx retry can replay a partially applied non-idempotent PATCH. Current Sarvam PATCH payloads are probably idempotent in effect, but the transport must not assume that for callers in Phase 6.
**Fix:** Whitelist the idempotent/safe methods and require the explicit flag otherwise:
```ts
const SAFE_TO_RETRY = new Set(['GET', 'HEAD', 'OPTIONS', 'PUT', 'DELETE']);
const canRetry = SAFE_TO_RETRY.has(upperMethod) || options.idempotent === true;
```
Update the module header comment and the behaviour-3 test accordingly.

### WR-03: `resolveUrl` forwards absolute URLs while still attaching the API key

**File:** `supabase/functions/_shared/sarvam.ts:111-115,216,236`
**Severity:** Warning
**Issue:** `if (/^https?:\/\//i.test(path)) return path;` lets any absolute URL pass through, and `sarvamRequest` then sends the caller's `X-API-Key` header to that host. The module is the single secret-bearing Sarvam gateway; if a later caller builds `path` from config/DB/user-influenced data, this becomes an SSRF / API-key exfiltration path. The tests never cover an absolute path.
**Fix:** Reject non-relative paths (or strip the origin unconditionally):
```ts
function resolveUrl(path: string): string {
  if (/^[a-z][a-z0-9+.-]*:/i.test(path) || path.startsWith('//')) {
    throw new SarvamError('config', 'Sarvam path must be relative to https://apps.sarvam.ai', null, 0);
  }
  return `${SARVAM_BASE_URL}${path.startsWith('/') ? '' : '/'}${path}`;
}
```
Use `new URL(url).origin === SARVAM_BASE_URL` as a defensive assertion before the fetch.

### WR-04: Profiles privileged-column guard locks the project owner out of `profiles.role` / `active` updates in the SQL Editor

**File:** `supabase/migrations/006_rls_and_grants.sql:97-117`
**Severity:** Warning
**Issue:** `guard_profiles_privileged_columns()` bypasses only when `auth.role() = 'service_role'`. When the project owner runs an UPDATE in Supabase SQL Editor (role `postgres`, no JWT), `auth.role()` is NULL and `public.current_profile_role()` is NULL, so the trigger raises `42501` for any change to `profiles.role` or `profiles.active` — including promoting the first admin, deactivating a leaver, or migration data fixes. Table ownership bypasses RLS, not triggers. The only workarounds are inserting a new row, disabling the trigger, or setting fake JWT claims. This is an operational lockout not described in the runbook.
**Fix:** Add a database-admin/owner bypass that cannot be reached by PostgREST requests (PostgREST runs as `authenticator` then `SET ROLE authenticated/anon/service_role`, never `postgres`):
```sql
if auth.role() = 'service_role'
   or current_user in ('postgres', 'supabase_admin') then
  return new;
end if;
```
and add a runbook note that role changes can be made in SQL Editor as `postgres`.

### WR-05: Verification snippet 5 and runbook row 5 expect all `authenticated` privileges to be `false`, contradicting migration 006

**File:** `supabase/tests/phase1_verification.sql:64-76` (also `docs/runbook-phase1.md:76`)
**Severity:** Warning
**Issue:** The runbook tells the operator to paste all nine migrations and then run the verification file, and every file/runbook expectation is checked against returned output. Snippet 5 queries `has_table_privilege` for both `anon` and `authenticated` on `profiles`, `settings` and `contacts`, with expected output "6 rows (2 roles x 3 tables), every `can_*` column = false". After `006_rls_and_grants.sql`, `authenticated` holds `SELECT, UPDATE` on `profiles` (006:551) and `SELECT, INSERT, UPDATE, DELETE` on `settings` and `contacts` (006:554,584), so the three `authenticated` rows report `true` values. The operator will see a mismatch and, per the runbook's own rule, treat Phase 1 as incomplete. The static harness only asserts section 5 exists, not its expectation, so this drift is not caught.
**Fix:** Change snippet 5 to assert the real final state — e.g. assert `anon` is all `false` on the three tables (keep the 3-row anon expectation), and add a second result asserting `authenticated` has `SELECT, UPDATE` (no INSERT/DELETE) on `profiles` and all four on `settings`/`contacts`. Update runbook Step 2 row 5 to match.

### WR-06: `mask_viewer_jsonb` viewer-masking gaps leak phone numbers for several JSON shapes

**File:** `supabase/migrations/007_masked_views.sql:104-152` (key/value checks at `125-127`, array branch at `140-147`)
**Severity:** Warning
**Issue:** `mask_viewer_jsonb` only masks a **string** value whose **direct object key** is phone-like. Concrete bypass shapes in `calls.variables` and `contacts.custom` / `score_breakdown`:
- Array under a phone-like key loses the key context when recursing: `{"phones": ["+919876543210"]}` reaches the array branch, recurses on the string element via the `else` path and returns it unchanged.
- Nested object under a phone-like key: `{"contact": {"value": "+919876543210"}}` recurses with key `value`, so it is not masked.
- Phone-shaped regex `'^[+0-9][0-9() .-]{4,}$'` rejects leading `(` or whitespace: `"(040) 2755 1234"` or `" +919876543210"` pass through unmasked even under key `phone`.
- Only `jsonb_typeof(...) = 'string'` is masked, so a numeric phone under a phone-like key (`{"callback_number": 9876543210}`) is returned unchanged.
- The key regex `(phone|number|caller|callback|contact|mobile)` omits `whatsapp` and `msisdn`, which `log.ts` (`PHONE_KEY_RE`, line 18) does treat as phone keys — inconsistent policy between the two redaction layers.
**Fix:** Carry a boolean "phone-like key context" through the recursive walk (mask direct string/number scalars when the context is set, and pass the context into arrays), trim the value before testing and allow a leading `(` in the phone-shaped regex, mask JSON-number scalars via their `#>> '{}'` text, and extend the key regex to `(phone|number|caller|callback|contact|mobile|whatsapp|msisdn|tel)`. Add verification cases for `{"phones":[...]}`, `{"callback_number": 9876543210}` and `"(040) ..."` in the viewer session.

### WR-07: `.gitignore` misses non-`.local` `.env` variants

**File:** `.gitignore:1-4`
**Severity:** Warning
**Issue:** Only `.env`, `.env.local` and `.env.*.local` are ignored. Files such as `.env.production`, `.env.development`, `.env.staging` (or a Supabase CLI `supabase/.env.production`) are not ignored, despite the header "never commit keys (D-03, SEC-03)". Next.js projects commonly create `.env.production` and a static-export build could inline or stash values there.
**Fix:** Ignore the whole family and allow only an example file:
```gitignore
.env
.env.*
!.env.example
```

### WR-08: `log.ts` secret-key redaction is anchored to exact short names and misses the project's compound secret key names

**File:** `supabase/functions/_shared/log.ts:20-22,49-58`
**Severity:** Warning
**Issue:** `SECRET_KEY_RE = /^(x-api-key|api[_-]?key|apikey|authorization|token|secret|password|credential)$/i` is anchored. Keys shaped like the secrets named in the runbook — `sarvam_api_key`, `webhook_signing_secret`, `signing_secret`, `tool_secret`, `cron_secret`, `x_api_key`, or `cookie`/`set-cookie` under a non-`headers` parent — do not match, so their values fall through to `redactPii` → `scrubString`, which only masks 9+ digit runs. An alphanumeric secret logged under such a key is emitted verbatim. The header claim "redacts secret/header-shaped keys" overstates the implementation; the tests only exercise `apiKey` and `X-API-Key`.
**Fix:** Match on key substrings rather than whole names, e.g. `/(secret|api[_-]?key|apikey|token|password|passwd|authorization|cookie|credential)/i` (keep a narrow allowlist for known non-secret keys if false positives appear), and add a test logging `{ sarvam_api_key: '...' }` / `{ cron_secret: '...' }`.

## Info

### IN-01: Sequences created by `bigserial` are never revoked/granted in 006

**File:** `supabase/migrations/006_rls_and_grants.sql:543-628` (comment `606`/`60`: "anon holds no privileges anywhere"); sequences from `003_catalog_and_branches.sql:31,51` and `004_operational_tables.sql:82,194,239,255,263,273,283`
**Severity:** Info
**Issue:** 006 revokes/grants tables and `v_wallet` only. Every `bigserial` column creates a sequence that retains Supabase's default `ALL` grants for `anon`, `authenticated` and `service_role`, so "anon holds no privileges anywhere" is not strictly true (`anon` can call `nextval`), and authenticated inserts into bigserial tables allowed by policy (`rates`, `agent_versions`, `ticket_events`, `contact_notes`) work only because those unstated defaults exist.
**Fix:** Add explicit sequence hardening: `revoke all on all sequences in schema public from public, anon, authenticated; grant usage, select on all sequences in schema public to authenticated;` (or convert `bigserial` primary keys to `generated always as identity`, which needs no sequence grant).

### IN-02: Migration 009's audit triggers and `catalog_version` bump have no verification snippet

**File:** `supabase/migrations/009_catalog_audit_triggers.sql:131-139`; `supabase/tests/phase1_verification.sql:830-938`; `docs/runbook-phase1.md:108`
**Severity:** Info
**Issue:** Sections 23–27 only read seed counts/settings and never update `catalog_items` or `branches`, so the 009 triggers, their SECURITY DEFINER writes into `catalog_changes`/`audit_log`, and the `settings.catalog_version` increment are never exercised against the hosted database (and Step 3 records 009 as not yet run). A permission or trigger-firing defect in 009 would pass the documented verification.
**Fix:** Append a rolled-back section 28 that updates a branch and a catalog item as a role-simulated manager, asserts a new `audit_log` row, a new `catalog_changes` row and `catalog_version` incremented by 2, and re-runs 009 on paper asserting no extra rows are logged by the Finolex sync.

### IN-03: Re-pasting 008 silently overwrites client-adjusted scoring (and re-pasting 009 resets Finolex flags)

**File:** `supabase/migrations/008_seed.sql:353-377`; `supabase/migrations/009_catalog_audit_triggers.sql:51-58`; `docs/runbook-phase1.md:46,60,351`
**Severity:** Info
**Issue:** `ON CONFLICT (id) DO UPDATE SET scoring = excluded.scoring` replaces whatever scoring the client/manager has since saved; 009's unconditional Finolex UPDATE resets `recommended`/`on_request` to `true` even if staff changed them. The runbook calls 008 re-paste "harmless" and "refreshes only scoring" without warning that edits are discarded.
**Fix:** Either use `ON CONFLICT (id) DO NOTHING` after initial seed (moving the Finolex/scoring backfill to a clearly one-shot migration), or add an explicit warning to the runbook that re-pasting overwrites client edits.

### IN-04: Non-2xx response bodies are never consumed or cancelled on retry/error paths

**File:** `supabase/functions/_shared/sarvam.ts:267-305`
**Severity:** Info
**Issue:** On 429/5xx retry (and terminal error), the failed response body is never read or cancelled before the next attempt/throw. In Deno/Node fetch this keeps the socket/stream open until GC and can produce "body not consumed" warnings or pool pressure inside Edge Functions.
**Fix:** Before sleeping/throwing, call `await res.text().catch(() => {})` or `try { await res.body?.cancel?.(); } catch {}` (guarding the optional methods on the response-like interface).

### IN-05: `redactPii` mislabels shared references as `[Circular]` and `sarvam.ts` double-redacts

**File:** `supabase/functions/_shared/log.ts:72-76,99-108`; `supabase/functions/_shared/sarvam.ts:247-254,274-281,291-298`
**Severity:** Info
**Issue:** `seen.add(value)` is never removed after recursing, so any object referenced twice (non-cyclic) becomes `[Circular]` on later occurrences — misleading logs for shared references. Also `sarvam.ts` calls `redactPii({...})` and then passes the result to `safeLog`, which runs `redactPii(fields)` again (redundant work and makes test fixtures that inspect intermediate state harder to reason about).
**Fix:** Track only the active recursion path (delete from `seen` after the object's entries are processed), and pass the raw fields object to `safeLog` from `sarvam.ts` (or export a `redact` option) so redaction happens exactly once.

### IN-06: Verification file/runbook documentation has drifted from the nine-migration scope

**File:** `supabase/tests/phase1_verification.sql:2-11`; `docs/runbook-phase1.md:46`
**Severity:** Info
**Issue:** The verification header still says "core 001-002 objects only" and "AFTER pasting migrations 001 and 002", although sections 9–27 require 003–008 (and 009 is not covered). It also says "changes no data", while sections 9–22 insert probe rows and auth users inside the transaction (rolled back — functionally true, but misleading wording). Separately, runbook line 46 singles out "001 and 005 are safe to re-paste" although 002/003/004/006/007/009 are all written to be re-runnable; an operator could think a mid-way failure in those files requires manual cleanup.
**Fix:** Update the header to "paste migrations 001–009 then run this file; rolled back in one transaction", and state that all nine migrations are guarded/re-runnable.

### IN-07: Staff INSERT policies do not bind `created_by` to the acting user

**File:** `supabase/migrations/006_rls_and_grants.sql:385-389,446-463`; columns at `supabase/migrations/004_operational_tables.sql:87,288`
**Severity:** Info
**Issue:** `contact_notes_insert_staff` and `ticket_events_insert_staff` allow agents (and managers/admins) to insert rows with an arbitrary `created_by` value, so an agent can attribute a note/event to another profile. For an internal audit trail, the actor should be server-derived or constrained.
**Fix:** Add `created_by = auth.uid()` to the agent branches of the WITH CHECK clauses (and consider a `DEFAULT auth.uid()` or explicit `created_by = auth.uid()` requirement for staff inserts; keep service_role inserts unrestricted).

---

_Reviewed: 2026-12-18T12:00:00Z_
_Reviewer: the agent (gsd-code-reviewer)_
_Depth: standard_

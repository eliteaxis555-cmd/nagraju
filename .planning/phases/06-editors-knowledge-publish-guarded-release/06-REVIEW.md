# Phase 06: Code Review Report — Editors, Knowledge Publish & Guarded Release

**Reviewed:** 2026-12-21
**Depth:** deep (single-pass adversarial review)
**Files Reviewed:** 63 source/test/migration/workflow files (Phase 6 scope + Harbour UI shared files)
**Verdict:** **Issues found — 1 CRITICAL security finding (inherited from frozen 006 RLS, contradicted by Phase 6's admin-only user management), 3 HIGH functional/robustness bugs, 2 MEDIUM defects, several LOW/INFO items.** No CRITICAL blocker was found in the *new* Phase 6 code itself; the CRITICAL item is an authorization bypass reachable through the existing `profiles` table policy/trigger that defeats the Phase 6 admin-only `users-admin` / `save_user_profile` boundary and can only be closed with a later migration (frozen 006 and applied 014 must not be edited).

---

## Scope / Commits Reviewed

Diff range `b00bda5..6c63387` (Phase 5 closure → Phase 6 completion), excluding `.planning/` and design-only docs.

- **Phase 6 code commits reviewed:** `82d375d`, `2ef97fe`, `b84d71f`, `ac57e6e`, `6f507e6`, `ad753e1`, `985e481`, `7f153fa`, `e18d642`, `8a3028e`, `7969bc2`, `10661d8`, `5496280`, `b7b5c8e`, `444ed8a`, `df55cf9`, `0257de6`, `5f7efb1`, `c5ebedd`, `cc31d5b`, `995f746`, `a28fe46`, `176e45b`, `b97e537`, `42f6b04`, `cae7cc8`, `2dab4a2`, `1a80a9d`, `935a296`, `7fc6e6e`, `6f70fc8`, `1862f1b`, `95f0eb4`, `328b716`, `d527280`, `dea1f5a`, `9f85b93`, `791dc8b`, `a2a183e`, `fb352ac`, `53d9a0e`, `4ad091b`, `971a1c3`, `ef6565d`, `3f0c299`, `df12ca0`, `6c63387`.
- **Harbour UI redesign commits reviewed for regressions:** `d574b8c`, `5968d62`, `5cfd04d`, `c5d1cf4`, `2d705a8`, `087def5`, `95f0dd9` (`src/app/*` Phase 5 pages, `layout.jsx`, `globals.css`).
- **Backend:** `supabase/migrations/014_editors_knowledge_release.sql`, `supabase/tests/phase6_verification.sql`, 13 Edge entries (`catalog-update`, `catalog-import`, `branches-update`, `hours-update`, `staff-update`, `settings-update`, `agent-modes`, `users-admin`, `knowledge-publish`, `deployment-sync`, `deployment-pause`, `deployment-resume`, `deployment-release`), shared modules `_shared/{admin-store-supabase,catalog-handlers,deployment-handlers,deployment-sarvam,editor-rules,knowledge-publish-handler,org-handlers,settings-handlers,users-handlers,users-store-supabase}.ts` (+ existing `dashboard-auth*.ts`, `knowledge-block.ts`, `sarvam.ts`, and `006`/`003`/`013` read for context only).
- **Frontend:** `src/lib/{admin-capabilities,agent,editors,hours,knowledge}.mjs`, `src/app/{catalog,branches,staff-hours,publish,agent,settings}/page.jsx`, `src/app/layout.jsx`, `src/app/globals.css`, touched Phase 5 pages (`page.jsx`, `call`, `calls`, `contacts`, `login`, `tickets`).
- **Tests:** `tests/phase6-*.test.mjs` (15 files, 303 tests).
- **Runbook & fixture:** `docs/runbook-phase6.md`, `supabase/tests/phase6_browser_fixture.sql`, `supabase/tests/phase6_browser_cleanup.sql`.

---

## Commands Run and Results

| Command / check | Result |
|---|---|
| `node --test tests/phase6-*.test.mjs` | **303 passed, 0 failed** (~9.1s) |
| `node --test tests/*.test.mjs` | **906 passed, 0 failed** (~28.7s) — no Phase 1–5 regression |
| Node probe: `validateSettingsForm('callback', settingsFormFromRow(seedRow))` → `validateSettingsPatch(patch)` | UI `ok: true`; server `ok: false, invalid_payload` — **reproduces 06-R-02** |
| Node probe: 300 minimal CSV rows through `parseCatalogCsv` | payload **69,500 bytes** > 65,536-byte Edge body cap; 500 rows with notes = 128,790 bytes — **reproduces 06-R-04** |
| Node probe: `validateReleaseForm({action:'rollback', stagingTested:false, ...})` | `ok: true` (no staging/recorded-target check for rollback) — documents 06-R-06 |
| `out/` inspection | 83 files; `catalog`, `branches`, `staff-hours`, `publish`, `agent`, `settings` `index.html` present; forbidden literal scan (`service_role`, `SUPABASE_SERVICE_ROLE_KEY`, `SARVAM_API_KEY`, `whsec_`, `TOOL_SECRET`, `CRON_SECRET`) = **0 matches**; raw `sk_` = 9 matches, all on `mask_pii` lines (known benign); `process.env` reads confined to `src/lib/browser-config.mjs` |
| `npm run build` | **Not re-run** (review is read-only; `out/` already present with 83 files / 6 new routes, matching the recorded build). No source was modified. |
| Grep: `dangerouslySetInnerHTML`/`innerHTML`/`eval`/`new Function`/`document.write`/storage in `src/` | 0 matches |
| Grep: `console.`/`debugger`/`TODO`/`FIXME` in Phase 6 source & shared/Edge files | 0 matches |

---

## Findings

### CRITICAL

#### 06-R-01 — Manager can self-promote to admin (and deactivate admins) directly through PostgREST `profiles`, defeating the Phase 6 admin-only user-management boundary

- **Files / evidence:**
  - `supabase/migrations/006_rls_and_grants.sql:94-98` — policy `profiles_update_managers` allows **any active admin or manager** to UPDATE any `profiles` row (`using (is_active_user() and current_profile_role() in ('admin','manager'))`).
  - `supabase/migrations/006_rls_and_grants.sql:108-128` — trigger `guard_profiles_privileged_columns()` permits `id`/`role`/`active` changes whenever `current_profile_role() in ('admin','manager')`, with no self-check and no last-admin check; only non-managers are rejected.
  - `supabase/migrations/006_rls_and_grants.sql:563` — `grant select, update on table public.profiles to authenticated;` (table is exposed by PostgREST; the browser already queries `profiles` via supabase-js).
  - Phase 6 explicitly makes user management **admin-only** and adds guards that exist only on the service-role RPC path: `supabase/migrations/014_editors_knowledge_release.sql:3136-3148` (`save_user_profile` via `require_dashboard_actor(p_actor, array['admin'])`; self-change and last-admin guards at `3239-3257`), `supabase/functions/_shared/users-handlers.ts:388-391` (`roles: ['admin']`), and the runbook/verification claim “only admin accounts are allowed” (`docs/runbook-phase6.md` W6-29/W6-31).
- **Concrete impact:** A signed-in **manager** can open browser devtools (publishable key + own access token are already client-side) and run `supabase.from('profiles').update({ role: 'admin' }).eq('id', <own id>)`, or deactivate the last admin / demote other admins. This is a genuine authorization bypass: manager → admin elevation, admin account lockout (no `last_admin_required` guard on the table path), and full takeover of the admin-only user-management surface. Phase 6 verification only proved the Edge function 403 for managers; it never checked the direct table route.
- **Fix:** **Cannot be fixed by editing frozen 006 or applied 014.** Add a new migration (e.g. `015_*.sql`) that:
  1. tightens `guard_profiles_privileged_columns()` so `role`/`active`/`id` changes require `current_profile_role() = 'admin'` (not manager), rejects self role/active changes, and rejects demoting/deactivating the last active admin (or revokes direct UPDATE on `profiles` from `authenticated` entirely, keeping SELECT and using the service-role `save_user_profile` RPC for writes); and
  2. re-runs `supabase/tests/phase6_verification.sql` (or a new verification block) proving a manager JWT/POST cannot change `role`/`active`.
  Alternatively/additionally restrict the `profiles_update_managers` policy. Re-apply the new migration on the hosted test project and record it honestly in the runbook.
- **Actionable:** Needs later migration + hosted apply/verification (manual), plus local verification SQL/static test additions. No local Phase 6 source edit fixes the DB route.

---

### HIGH

#### 06-R-02 — Settings “Callback rules” section cannot be saved on the baseline/nullable data (client accepts blanks, Edge + 014 reject `null`)

- **Files / evidence:**
  - `src/lib/editors.mjs:1407-1418` — `validateCallbackSection` treats blank `callback_max_attempts` / `callback_gap_minutes` / `callback_max_days_ahead` as valid (`parseOptionalIntegerInput('') → {blank:true,value:null}`), and `src/lib/editors.mjs:1431-1444` always writes those keys into the patch as `null` (even when `callback_auto_enabled` is false).
  - `supabase/functions/_shared/editor-rules.ts:697-705` — `validateSettingsPatch` rejects `null` for all three keys (`!isIntInRange(raw,1,10)` etc. → `invalid_payload`); `supabase/migrations/014_editors_knowledge_release.sql:2619-2662` does the same in `update_settings`.
  - `src/app/settings/page.jsx:325-339` — maps the resulting `invalid_request` to the misleading generic message “Check the form and try again.”
  - Reproduced: with the seeded settings row (all three columns are nullable and seeded `NULL` — `002_core_identity.sql:52-54`, `008_seed.sql`), `validateSettingsForm('callback', settingsFormFromRow(row))` returns `ok:true` with `callback_max_attempts:null, callback_gap_minutes:null, callback_max_days_ahead:null`, and `validateSettingsPatch` returns `ok:false invalid_payload`.
- **Concrete impact:** On a fresh/baseline project, any save of the Callback rules section (e.g. toggling `missed_call_task`, or saving start/end times) fails with a generic error unless the admin also fills all three integer fields. The hosted walkthrough only “wet-ran” the blocked incomplete-auto case and never browser-saved this section, so the defect was not surfaced. Also, existing values cannot be cleared back to blank through the UI (server does not accept null for these keys).
- **Fix (actionable in local code now):** In `validateCallbackSection`, only include `callback_max_attempts`, `callback_gap_minutes`, `callback_max_days_ahead` in `patch` when the parsed value is non-null (keep the auto=true completeness check unchanged). Example:
  ```js
  const patch = {
    callback_auto_enabled: auto,
    callback_start: start.value,
    callback_end: end.value,
    callback_days: days.value.length > 0 ? days.value : null,
    callback_default_time: defaultTime.value,
    missed_call_task: missedCallTask,
  };
  if (attempts.value !== null) patch.callback_max_attempts = attempts.value;
  if (gap.value !== null) patch.callback_gap_minutes = gap.value;
  if (maxDaysAhead.value !== null) patch.callback_max_days_ahead = maxDaysAhead.value;
  ```
  Add a pure contract test that runs `validateSettingsForm(section, settingsFormFromRow(seedRow))` → `validateSettingsPatch(patch)` and expects `ok:true` for all eight sections (this class of bug is currently uncovered). If clearing a previously-set value must be supported, that needs a later migration to allow `null` in 014’s `update_settings` (cannot edit 014 now).

#### 06-R-03 — Guarded release leaves the live deployment paused if a step-audit write fails after a successful pause or update

- **Files / evidence:**
  - `supabase/functions/_shared/deployment-handlers.ts:664-682` — after provider `pause` succeeds, if `logDeploymentStep(pause succeeded)` fails, the handler returns immediately; no update and **no recovery resume**.
  - `supabase/functions/_shared/deployment-handlers.ts:757-776` — after provider `updateVersion` succeeds (deployment still paused), if `logDeploymentStep(update_version succeeded)` fails, the handler returns at line 776 **before** the `resume` call at line 779. The recovery-resume comment at lines 707-709 (“Always attempt to resume live calls after a failed update, even when the failed-step audit write itself failed”) shows recovery was intended for provider failure but was not extended to audit-write failure.
  - `tests/phase6-deployment.test.mjs:2127-2179` — test `2w` only fails the first step-log (the pause log) and asserts `run.sarvamCalls === [{setStatus: pause}]` (“stops after failed pause log without update/resume”), enshrining the buggy behavior for the pause log and not testing the post-update log failure at all.
- **Concrete impact:** A transient store/RPC failure precisely after pause or after the provider version update returns an error to the operator while the Sarvam deployment remains **paused**, so inbound calls are not answered until someone manually runs Resume (or re-syncs). During a guarded release this is the worst state to leave the phone line in.
- **Fix (actionable in local code now):** Once a provider pause has succeeded, any abort before a confirmed resume (including `pauseLog` and `updateLog` write failures) must attempt `sarvam.setStatus(target, 'resume')` and best-effort log the recovery attempt, then return the original error response. Update test `2w` to assert a recovery resume call/log after pause-log and update-log failures; add a case for the post-update log failure.

#### 06-R-04 — Catalog bulk import of up to 500 rows is impossible above ~285 rows: client/validator limit exceeds the 64 KiB Edge body cap, and the UI shows a misleading error

- **Files / evidence:**
  - `src/lib/editors.mjs:465-470, 522-527` — `parseCatalogCsv` default `maxRows = 500`; `supabase/functions/_shared/editor-rules.ts:401-407` — RPC validator accepts up to 500 rows; `014_editors_knowledge_release.sql:731-734` allows 1..500.
  - `supabase/functions/_shared/dashboard-auth.ts:97, 253-286` — `readJsonBody` rejects any body over **65,536 bytes** with `413 {"error":"payload_too_large"}` before validation/store calls.
  - Measured with `parseCatalogCsv`: 300 minimal rows (`category,brand,series,price,price_unit` only) serialize to **69,500 bytes**; 500 rows with short notes = **128,790 bytes**. So roughly ~283+ minimal rows (far fewer with notes/pack sizes) fail.
  - `src/app/catalog/page.jsx:44-52` — `CATALOG_IMPORT_ERRORS` does not map `payload_too_large`; `handleImportCsv` (lines 322-348) displays “Could not import catalog rows. Try again.” with no hint that the CSV is too large.
- **Concrete impact:** A valid CSV within the advertised 500-row/20-error contract is rejected by the transport with 413 and a generic, non-actionable message; large real imports cannot be performed at all.
- **Fix (actionable in local code now):** Either (a) lower the client/server row cap to fit 64 KiB and document the real limit (client pre-check `JSON.stringify({rows}).length` and return a clear “CSV too large — split into batches under N rows” error), or (b) chunk imports client-side into multiple `catalog-import` calls (the RPC is per-batch atomic), or (c) raise the cap only for `catalog-import` in the handler (`readJsonBody(request, <higher>)`) with matching UI message. Also add `payload_too_large: 'The CSV is too large. Split it into smaller imports.'` to the error map.

---

### MEDIUM

#### 06-R-05 — Managers/admins can bypass Phase 6 RPC allowlists/audits and version invariants via direct PostgREST table writes (only `active_version_patch_verified` is acknowledged)

- **Files / evidence:**
  - Frozen `006_rls_and_grants.sql` policies + grants let managers/admins directly INSERT/UPDATE/DELETE `settings` (grants at `565-566`, policy `settings_update_managers` `150-154`), `catalog_items`, `branches`, `business_hours`, `holidays`, `staff_directory`, `agents`, `agent_versions` (policies `194-358`, grants below `565`).
  - `014_editors_knowledge_release.sql:16-23` and `docs/runbook-phase6.md:9,42` acknowledge only that `active_version_patch_verified` is not DB-enforced. The other columns/tables are not discussed.
- **Concrete impact:** A manager/admin using their own JWT can, for example: set `settings.published_catalog_version` without any `knowledge_publications` record (or set `settings.catalog_version` to hide the out-of-date banner and defeat the stale-publish check); set `settings.transfer_enabled = true` (forbidden by `update_settings`) or arbitrary `deployment_*` fields (`deployment_status`, `deployment_app_version`) without deployment audit rows; write `staff_directory` rows without the `staff_update` audit (no trigger exists on that table); or write `agents`/`agent_versions` without `agent_version_recorded`. The Phase 6 Edge/RPC validation is therefore not a database-enforced boundary for these roles.
- **Fix:** Later migration (e.g. `015_*.sql`) revoking direct `INSERT/UPDATE/DELETE` on `settings`, `catalog_items`, `branches`, `business_hours`, `holidays`, `staff_directory`, `agents`, `agent_versions` from `authenticated` (keep `SELECT`; all writes already go through service-role RPCs/Edge functions), or adding guard triggers mirroring `update_settings`/allowlists. Frozen 006 must not be edited. Re-verify in the runbook/verification SQL that `authenticated` lacks write grants.
- **Actionable:** Later migration + hosted apply/verification; no local source change required. (Partially accepted: the `active_version_patch_verified` limitation is explicitly documented.)

#### 06-R-06 — Rollback guards do not match the documentation/UI wording: rollback verifies neither a recorded target version nor a staging test

- **Files / evidence:**
  - `supabase/functions/_shared/deployment-handlers.ts:596-608` — for `action === 'release'` it checks `getAgentVersion(target)` exists and `hasStagingTest(target)`; for `rollback` it only rejects `target === currentVersion` when known. Any other positive integer is sent to `sarvam.updateVersion` (provider will reject an unknown version).
  - `src/lib/agent.mjs:180-190` — client `validateReleaseForm` also only blocks rollback to current; `src/app/agent/page.jsx:1340-1342` rollback confirmation text says “this version was tested on staging”.
  - `docs/runbook-phase6.md:238` — “Rollback: the same guarded flow to an earlier recorded version … in a quiet hour, with the staging-test gate” (also W6-25 “same guarded flow”). Neither the recorded-target check nor a staging-test gate is enforced for rollback.
- **Concrete impact:** Not a data-loss bug (provider rejects an unknown version; the safe pause→update→resume path still runs), but the documented guard is overstated and an operator/direct API caller can attempt rollback to an unrecorded or untested version. Either the code should enforce `getAgentVersion(target) !== null` for rollback, or the runbook/UI text should state the actual rollback guards (confirmed, known-current rejection, quiet hour, step logging).
- **Fix (actionable in local code now for docs/UI; small handler change if enforcement is desired):** Preferred: require a recorded target version for rollback too (reuse `readAgentVersion`) and update tests/runbook; alternatively correct runbook Step 6.6/W6-25 and the rollback checkbox label to remove the “recorded / tested on staging” claim.

---

### LOW

#### 06-R-07 — `record_knowledge_applied` overwrites the publication’s publish `note` with the apply note

- **Files / evidence:** `supabase/migrations/014_editors_knowledge_release.sql:1253-1256` (unchanged check compares `v_pub.note` — the publish note — against the apply note) and `1266-1274` (`set ... note = v_note`); `publish/page.jsx:1154-1159` renders `publication.note` in the history “Note” column.
- **Impact:** After applying with a note, the operator’s original publication note is silently replaced by the apply note (or erased to `null` when the apply note is blank). This matches the 06-01 plan’s single-`note` wording, so it is a design/data-model defect rather than an implementation slip; it makes publication history misleading.
- **Fix:** Later migration adding a separate `applied_note` column (stop overwriting `note`), or stop sending `note` on apply and relabel the UI. Actionable: later migration + small UI change; document in the meantime.

#### 06-R-08 — Agent release/rollback UI derives staging-tested state from only the latest 10 publications

- **Files / evidence:** `src/app/agent/page.jsx:261-269` (`.limit(10)` on `knowledge_publications`), `116-119` (`stagingTestedForVersion` checks that array), used at `537`, `602`, `708` to pre-validate release; server `hasStagingTest` (`admin-store-supabase.ts:435-456`) checks all publications.
- **Impact:** If the staging-tested publication for the selected target version is older than the latest 10, the UI displays “Not staging tested” and `validateReleaseForm` blocks the release client-side even though the server would accept it. Low frequency (needs >10 publications since the tested one).
- **Fix:** Query publications for the chosen target version (or fetch `applied_agent_version, staging_tested_at` without the 10-row cap) instead of relying on the display list; or let the server be authoritative for the test flag. Actionable in local code now.

#### 06-R-09 — Catalog CSV bulk-import help does not document the semicolon separator for `pack_sizes`

- **Files / evidence:** `src/app/catalog/page.jsx:741-747` CSV hint mentions only quoting and `needs_confirmation`; `src/lib/editors.mjs:586-600` splits `pack_sizes` on `;` only, while the edit-form hint (`catalog/page.jsx:645`) says “Comma-separated”. The 06-03/06-09 plans asked for the semicolon rule to be documented in the CSV header help.
- **Impact:** A user entering `90 m,180 m` in a quoted CSV `pack_sizes` cell gets one combined cone-length entry (“90 m,180 m”) rather than two, and the agent knowledge text reads it as one coil length.
- **Fix:** Extend the CSV helper hint to: “`pack_sizes` is semicolon-separated in CSV (`90 m;180 m`); the edit form uses commas.” Actionable in local code now.

#### 06-R-10 — Runbook/fixture/cleanup hygiene nits

- `docs/runbook-phase6.md:277-282` — the Step 7 audit SELECT puts `'deployment_%'` inside `action in (...)`; inside `IN` it only matches the literal string `'deployment_%'` (harmless because `or action like 'deployment_%'` covers it). Remove it from the `IN` list for clarity.
- `supabase/tests/phase6_browser_cleanup.sql:112-115` — deletes **all** `audit_log` rows for `business_hours` entity_ids `'0'..'6'` (documented test-project-only, acceptable) and has no cleanup for `staff_update` audit rows keyed to fixture staff ids if the walkthrough edited staff; those remain as undocumented walkthrough residuals. Add a marker-scoped delete or list them under residuals.
- **Fix:** Doc/SQL wording tweaks; actionable in local docs/fixture now (no production effect).

---

### INFO

#### 06-R-11 — Edge positive-integer bounds exceed PostgreSQL `int` range for int-typed RPC parameters

- `editor-rules.ts:218-225` (`isPositiveInt` up to `Number.MAX_SAFE_INTEGER`) accepts values far above `2,147,483,647` for `catalog_version`, `publication_id` (bigint is fine), `agent_version` (`014` parameter `int`), `target_app_version`, etc. Extreme values would make the RPC raise an out-of-range numeric cast and map to `500 internal_error` instead of `400 invalid_request`. Not realistically reachable with real Sarvam versions or sequences.
- **Fix (optional):** Cap int-typed fields at `2147483647` in `validateKnowledgePublishRequest` / `validateReleaseInput` / `validateCatalogImportRows`.

#### 06-R-12 — `getAgentAppId()` resolves an arbitrary `agents` row when more than one exists

- `supabase/functions/_shared/admin-store-supabase.ts:458-474` selects `agents.sarvam_app_id limit 1 maybeSingle()` without ordering; used only when `record_applied` omits `app_id`. The UI always sends/prefills `app_id` and requires it, so only direct API calls omitting `app_id` are affected.
- **Fix:** Order by `app_version desc nulls last` (or require `app_id`) for deterministic behavior.

#### 06-R-13 — Edge scoring band-order check merges supplied bands with seed defaults, not with current settings

- `editor-rules.ts:751-783` validates `closed <= cold_min <= warm_min <= hot_min` against `DEFAULT_BAND_VALUES` for any band key not in the patch, while `014 update_settings` merges with the existing row (authoritative). For a partial `bands` patch via direct API, the Edge can reject a valid update (if current bands differ from defaults) or pass one SQL then rejects; the UI always sends all four bands so it is unreachable from the page.
- **Fix (optional):** Have the Edge load current bands or defer band ordering to SQL for partial patches.

#### 06-R-14 — Test coverage gaps behind the defects above

- The new Phase 6 UI tests (`phase6-*-ui.test.mjs`) are static source-regex assertions only; there is no contract test chaining a browser validator output into the Edge validator/server bounds (which would have caught 06-R-02), and no test asserting the seeded settings row can be re-saved section-by-section.
- `tests/phase6-deployment.test.mjs` `2w` covers only the first step-log failure; no test for a failed `update_version` log after a successful pause + update (06-R-03), and the test asserts the non-recovering behavior.
- No boundary test for `catalog-import` JSON size vs the 64 KiB body cap (06-R-04).
- Direct-PostgREST authorization/invariant bypasses (06-R-01, 06-R-05) are not covered by verification SQL (the Edge 403 test does not prove the table route).
- **Fix:** Add pure contract tests now (all eight settings sections round-trip + import size threshold + deployment log-failure recovery); add RLS/trigger assertions for `profiles` manager updates and direct write grants in the follow-up migration’s verification SQL.

#### 06-R-15 — Minor concurrency edges in 014

- `save_user_profile` last-admin guard (`014:3239-3251`) counts other admins under READ COMMITTED without locking the admin set; two admins demoting/deactivating each other concurrently could both pass and leave zero active admins.
- `save_holidays` reads `v_existing_days` (`014:2013-2015`) before taking the table lock (`2017`), so a concurrent holiday insert/update could be diffed against a slightly stale snapshot.
- **Fix (later migration, low priority):** serialise admin-affecting profile updates (e.g. advisory lock or lock all admin rows) and take the `holidays` lock before reading existing rows.

#### 06-R-16 — Privacy observation: `/staff-hours` exposes staff directory names/phones to all active roles including viewers

- `supabase/migrations/006_rls_and_grants.sql:342-344` (`staff_directory_select_active` for any active user) and `src/app/staff-hours/page.jsx` (reads `staff_directory` for every role). This is per the 06-10 plan (“read under RLS”) and pre-existing, but a viewer account can see staff personal phone numbers; worth a conscious DPDP decision (e.g., mask or restrict to manager/non-viewer in a later migration/RLS policy). Not a Phase 6 code regression.

---

## Reviewed and Found Acceptable

- **Edge auth/role pipeline:** All 13 Phase 6 entries are thin Deno wiring, read only their documented env names, return constant `server_misconfigured` 500 without interpolation, use `--no-verify-jwt` documented, and delegate to handler-side `authenticateDashboardRequest` (`Authorization: Bearer` → `auth.getUser` → active profile → role allowlist) before body parsing/store/provider calls; `OPTIONS` returns 204 CORS before 405/401/403; non-POST returns 405; body cap 64 KiB; error mapping never echoes tokens, bodies, or raw DB/provider text. `users-admin` is admin-only, runs Auth admin calls only server-side, never returns/logs passwords, and cleans up a created auth user when profile save fails.
- **014 migration hygiene:** All 18 functions are `SECURITY DEFINER` with `search_path = ''`; 14 RPCs/helper are service_role-only, 4 trigger functions revoked from public/anon/authenticated; `knowledge_publications` has RLS, manager/admin select-only policy, no write grants, sequence revoked; settings columns are `add column if not exists` with `active_version_patch_verified` default false; re-runnable patterns; no pg_cron; audits store only ids/counts/field names/booleans/versions and no PII or knowledge text; no-op idempotency (`changed=false`) works for catalog/branch/hours/holidays/staff/settings/modes/profiles/publish/apply/staging; `updated_at`/`updated_by` are server-managed and excluded from client allowlists; `save_catalog_item`/`import_catalog_items` set `updated_by` from verified actor; `publish_knowledge_block` checks stale `catalog_version` under `settings ... for update`; documentation honestly notes the procedural-only `active_version_patch_verified` gate.
- **Knowledge generator/publish correctness:** `knowledge-publish-handler` generates only via the existing confirmed-only `buildKnowledgeBlock` (transfer null/TRANSFER_OFF in Phase 6), reads the pinned `{ok:true,dataset}` shape, preview is write-free, publish rejects stale versions before writes, `record_applied` resolves/validates a manual-assisted app version only (no provider call, no fabrication), `mark_staging_tested` returns the pinned changed true/false shape; browser never rebuilds the block; copy uses clipboard try/catch without logging; out-of-date rules match between browser (`outOfDateState`/`outOfDateBanner`) and server (`isOutOfDate`, fail-safe when either side is unparseable).
- **Sarvam deployment port/guards:** Path/body/summary builders mirror `scripts/staging-probe.ts`; API key only via injected `sarvamRequest` header; responses reduced to allowlisted `DeploymentSummary`; PATCH uses `idempotent: true`, status uses PUT `/status`; unconfigured deployments return honest `not_configured` (sync) / 409 `deployment_not_configured` (pause/resume/release/rollback) with zero provider calls; `confirm:true`, active-patch rejection unless operator-verified, release requires recorded version + staging test, rollback rejects known current; pause→update→resume order and failure logging/recovery-on-update-failure match plan; every step is audited with verified actor, fixed error codes, and no secrets/PII; active-PATCH option hidden in UI unless verified.
- **Catalog parsing/validation/UI:** Hand-written CSV parser handles quoted fields, embedded commas/newlines, CRLF/LF, BOM, case-insensitive trimmed headers, required/unknown/duplicate headers, blank-line skipping, row error cap (20), `maxRows`, boolean aliases, semicolon `pack_sizes`, and never throws; edit form validation mirrors server bounds; import preview/result counts render safely; catalog/branches/staff-hours pages gate edit controls on role, use allowlisted RLS columns, IST formatting, loading/error/empty states and `role=status`/`role=alert`.
- **Hours/rota parity:** `hours.mjs` IST math, holiday precedence, closed/unknown status, overnight continuation, transfer_enabled gate, active staff only, rank→name→phone tie-break and reason codes are parity-tested against `caller-context.ts`; staff-hours page uses them correctly and documents the hook-full/publish-only behavior.
- **Static export / bundle hygiene:** `output: 'export'`, `trailingSlash: true`; `out/` has 83 files with the 6 new route `index.html` files; no server actions/cookies/rewrites/`next/image`/new deps; no `dangerouslySetInnerHTML`/`innerHTML`/`eval`/`new Function`/storage/logging in Phase 6 UI/helpers; forbidden-secret bundle scan zero matches (`sk_` only inside `mask_pii` field name); env reads confined to `src/lib/browser-config.mjs`; `package.json` remains the four Phase 5 pins, no devDependencies.
- **UI state/accessibility basics:** All new pages are `'use client'` with hooks at top level before early returns (no conditional-hook issues in layout or pages); manager-only nav items; `/publish` and `/settings` render not-authorised notices without data calls for other roles; tables use `scope="col"`, scroll wrappers are focusable with `aria-label`, headings/labels/`htmlFor` correct, status/alert regions used; bulk-action buttons disable while saving; no fabricated provider state (unconfigured deployment, call count explanation, not-applied/not-tested states honest).
- **Harbour UI redesign regressions:** Phase 5 page diffs are presentational; auth/session guards and hooks unchanged, `useLiveRefresh` still subscribed on `/calls`, balanced JSX verified by the passing full 906-test suite and existing static build output; no XSS vectors introduced.
- **Runbook & fixture/cleanup (overall):** User/privacy banners, test-project-only markers, synthetic IDs/phones/emails, 13-function deploy list with `--no-verify-jwt`, CORS-vs-401 separation, honest BLOCKED handling for the missing Phase 2 deployment/Vobiz and flagged Nagaraj prompt precondition, single-transaction fixture with `on conflict do nothing`, cleanup ordered source-rows-first then trigger-emitted audit/catalog rows, marker-scoped deletes, no settings/profiles/auth deletion, documented residuals and optional targeted cleanup, DPDP external checklist; no secret-shaped literals or `.env.local` reads.
- **Known/accepted state not re-litigated:** Hosted verification 25 pass / 8 honest BLOCKED; test-project residuals (catalog_version 58, published_catalog_version 16, 1 publication row, 4 synthetic profiles, deployment fields null, `active_version_patch_verified` false); 303 Phase 6 tests passing; `mask_pii` `sk_` false-positive disclosure.

---

_Reviewed: 2026-12-21_
_Reviewer: the agent (gsd-code-reviewer)_
_Depth: deep_

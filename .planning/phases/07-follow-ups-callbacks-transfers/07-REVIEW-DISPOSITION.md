# Phase 7: Code Review Disposition

**Disposed at:** 2026-12-21
**Source review:** `.planning/phases/07-follow-ups-callbacks-transfers/07-REVIEW.md`
**Repository:** `C:\Users\Devarla Nithesh\Documents\school-business-dashboard-updated`

## Summary

- Findings in scope: 9 (2 Critical, 3 Warning, 4 Info)
- Fixed: 9
- Accepted/deferred: 0
- Residual findings: 0

All fixes were committed atomically in the main checkout with exact-path staging.
No hosted, network, Supabase, Sarvam or Vobiz commands were run, and no secret or
`.env.local` file was read.

## Finding Disposition

### CR-01: Reactivating or claiming a missed callback collides with `one_open_callback` and returns HTTP 500

**Status:** Fixed
**Commits:** `15bf257` (SQL guards), `6b66c66` (dispatch store error mapping)
**Fix:**
- `update_followup` now rejects `snooze`/`set_time` on a `callback` row when
  another `scheduled`/`dialing`/`needs_review` callback exists for the same
  contact, raising the mapped `invalid_followup_state` error.
- `claim_followup_call_now` applies the same open-callback conflict guard before
  transitioning a missed callback to `dialing`.
- `retry_or_miss_callback` applies the same conflict guard before scheduling.
- The `snooze`/`set_time` updates and the call-now update catch
  `unique_violation` as a safety net and map it to `invalid_followup_state`.
- Handlers already map `invalid_followup_state` to HTTP 409; the dispatch store
  now also recognises `invalid_followup_state` instead of collapsing it to
  `rpc_error`.
**Test evidence:**
- `supabase/tests/phase7_verification.sql` section 13b covers a contact with an
  open scheduled callback and a missed callback: snooze, set_time and call now
  all raise `invalid_followup_state` and leave the missed row untouched.
- `tests/phase7-migration-static.test.mjs` asserts the conflict guards and
  `unique_violation` handling in migration 016.
- `tests/phase7-followups-edge.test.mjs` covers `invalid_followup_state` mapping
  on call-now claim and dispatch failures.
- `node --test tests/phase7-*.test.mjs`: 234/234 pass.

### CR-02: Retry/missed helper has no state guard and can resurrect a closed follow-up (or duplicate missed notifications)

**Status:** Fixed
**Commits:** `15bf257` (SQL guards), `6b66c66` (store/edge mapping)
**Fix:**
- `retry_or_miss_callback` now requires the locked row to be `scheduled` or
  `dialing`; terminal, closed or `missed` rows raise `invalid_followup_state`
  without mutating or notifying.
- `record_callback_dispatch` requires the row to be `dialing` before either
  success or failure mutation, so a closed/done row is left untouched.
- `record_callback_result` rejects `missed` rows with `invalid_followup_state`,
  preventing resurrection and duplicate `callback_missed` notifications.
**Test evidence:**
- `supabase/tests/phase7_verification.sql` section 13b covers closing a dialing
  row before a dispatch failure, dispatch success on a closed row, and
  `record_callback_result` / `retry_or_miss_callback` on a missed auto row;
  asserts zero row mutation and zero duplicate notifications.
- `tests/phase7-migration-static.test.mjs` asserts the status guards in all
  three SQL functions.
- `tests/phase7-followups-edge.test.mjs` covers 409 mapping for dispatch and
  not-connected result capture on a missed row.
- `node --test tests/phase7-*.test.mjs`: 234/234 pass.

### WR-01: Non-finite/erroring clock in `dispatch-due` commits destructive `needs_time` plans before failing

**Status:** Fixed
**Commit:** `6b66c66`
**Fix:**
- `callback-dispatch-handler.ts` reads and validates the clock once after the
  open-gate check and before any list/commit/claim call. A throwing, `NaN` or
  non-finite clock returns fixed HTTP 500 `{ ok: false, error: 'clock_failed' }`
  with zero list, commit, claim or outbound calls.
- The validated `nowMs` is reused for planning, retry calculation and the claim
  timestamp.
**Test evidence:**
- `tests/phase7-dispatch-due.test.mjs` test 18 uses non-empty list rows and
  throwing / `NaN` / `Infinity` clocks, asserting 500 `clock_failed` and zero
  list/commit/claim/outbound calls.
- Static handler test asserts `clock_failed` is present.
- `node --test tests/phase7-*.test.mjs`: 234/234 pass.

### WR-02: `/followups` refresh resets the transfer form and discards unsaved admin/manager edits

**Status:** Fixed
**Commit:** `eb368c5`
**Fix:**
- `/followups` tracks transfer-form dirtiness and seeds `transferForm` only on
  initial load, profile role change, or after a successful transfer save.
- Follow-up-only reloads (Refresh button, Realtime refresh, `FollowupActions`
  `onChanged={load}`) update follow-up data without overwriting unsaved transfer
  edits.
- All transfer form field handlers go through `updateTransferForm` which marks
  the form dirty.
**Test evidence:**
- `tests/phase7-followups-ui.test.mjs` asserts dirty/seed refs, gated seeding,
  save-triggered seed before reload, and that follow-up-only reload paths still
  call plain `load()`.
- `node --test tests/phase7-*.test.mjs`: 234/234 pass.

### WR-03: SQL gate completeness (`callback_auto_gate_open` / `settings_gate_guard` / `transfer_gate_open`) diverges from the TS/browser gate validation

**Status:** Fixed
**Commit:** `15bf257`
**Fix:**
- `callback_auto_gate_open` now requires callback days 0..6, max attempts 1..10,
  gap 1..1440 and max days ahead 1..60.
- `settings_gate_guard` rejects out-of-range callback policy values with
  `callback_gate_incomplete`.
- `transfer_gate_open` and `settings_gate_guard` require transfer days 0..6 and
  non-equal start/end times; `update_transfer_settings` rejects enabling with
  equal start/end as `invalid_payload`.
**Test evidence:**
- `supabase/tests/phase7_verification.sql` section 3b covers out-of-range
  attempts/gap/horizon/days, out-of-range transfer days, equal transfer
  start/end and `update_transfer_settings` equal-time rejection.
- `tests/phase7-migration-static.test.mjs` asserts every SQL bound in the three
  gate helpers/guard.
- `node --test tests/phase7-*.test.mjs`: 234/234 pass.
**Note:** The existing TS `transferGateOpen` completeness contract still
documents equal start/end as accepted by completeness while
`isWithinTransferWindow` always returns false for it; the SQL gate/guard/enable
path now rejects persisting an enabled equal-time window.

### IN-01: Today KPI card always claims "Manual tasks · no auto-dial" even when automatic callbacks are enabled

**Status:** Fixed
**Commit:** `eb368c5`
**Fix:**
- Today's `due_callbacks` KPI meta is now neutral honest wording:
  `Scheduled callbacks due`.
**Test evidence:**
- `tests/phase7-followups-ui.test.mjs` asserts the old misleading string is gone
  and the neutral wording is present.
- `node --test tests/phase7-*.test.mjs`: 234/234 pass.

### IN-02: `dispatch-due` counts rows as `prepared`/`needs_time` even when `commit_callback_plan` reports `changed:false`

**Status:** Fixed
**Commit:** `6b66c66`
**Fix:**
- `dispatch-due` increments `prepared` or `needs_time` only when
  `commit_callback_plan` returns `ok: true` and `changed === true`; no-op commits
  are ignored rather than overstating counts.
**Test evidence:**
- `tests/phase7-dispatch-due.test.mjs` test 11a returns `changed: false` for a
  datetime row and a needs-time row plus one `changed: true` row, asserting
  `prepared: 1`, `needs_time: 0`, `failed: 0` and three commit calls.
- `node --test tests/phase7-*.test.mjs`: 234/234 pass.

### IN-03: Runbook `dispatch-due` recipe wording conflates gate-closed and blank-key responses

**Status:** Fixed
**Commit:** `c7bc0b2`
**Fix:**
- `docs/runbook-phase7.md` now states that the gate-closed response has
  `reason: "auto_disabled"` and no `provider_configured` field, while
  `provider_configured` false with `provider_not_configured` is the gate-open
  blank-`SARVAM_API_KEY` response. The same distinction is clarified in the
  Step 0 secret note and Step 2 secret confirmation.
**Test evidence:**
- `tests/phase7-runbook.test.mjs` asserts the new wording (`auto_disabled`,
  no `provider_configured` field, `provider_configured` false).
- `node --test tests/phase7-*.test.mjs`: 234/234 pass.

### IN-04: Transfer time form silently truncates stored seconds

**Status:** Fixed
**Commit:** `eb368c5`
**Fix:**
- Moved `transferFormFromRow` into `src/lib/followups.mjs` and stopped slicing
  stored times to five characters; `HH:MM:SS` values are preserved verbatim.
- Transfer start/end inputs use `step="1"` so seconds remain editable instead of
  being silently dropped on load/save.
**Test evidence:**
- `tests/phase7-ui-helpers.test.mjs` unit-tests `transferFormFromRow` with
  `09:00:30` / `18:15:45`, minute-only values and malformed defaults.
- `tests/phase7-followups-ui.test.mjs` asserts no `.slice(0, 5)` truncation and
  `step="1"` on the time inputs.
- `node --test tests/phase7-*.test.mjs`: 234/234 pass.

## Accepted / Deferred Items

None.

## Verification

All verification ran locally in the main checkout
(`C:\Users\Devarla Nithesh\Documents\school-business-dashboard-updated`), not in
an isolated worktree:

- `node --test tests/phase7-*.test.mjs`: 234 tests, 234 pass, 0 fail.
- `node --test tests/*.test.mjs`: 1149 tests, 1149 pass, 0 fail.
- `npm run build`: Next.js 16.5.3 static export compiled successfully, 15 static
  routes generated including `/followups`.
- No hosted Supabase/Sarvam/Vobiz/network commands were run. Therefore
  `supabase/tests/phase7_verification.sql` was updated and statically validated
  (rollback-only, DO-block wrapped, synthetic fixtures, PASS-notice assertions)
  but not executed against a hosted database; its runtime execution remains the
  operator step documented in the Phase 7 runbook.

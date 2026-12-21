---
phase: 07-follow-ups-callbacks-transfers
reviewed: 2026-12-21T00:00:00Z
depth: standard
files_reviewed: 48
files_reviewed_list:
  - docs/runbook-phase7.md
  - src/app/followups/page.jsx
  - src/app/layout.jsx
  - src/app/page.jsx
  - src/components/FollowupActions.jsx
  - src/lib/followups.mjs
  - supabase/functions/_shared/callback-dispatch-handler.ts
  - supabase/functions/_shared/callback-dispatch-store-supabase.ts
  - supabase/functions/_shared/callback-scheduler.ts
  - supabase/functions/_shared/caller-context.ts
  - supabase/functions/_shared/followups-handlers.ts
  - supabase/functions/_shared/followups-rules.ts
  - supabase/functions/_shared/followups-store-supabase.ts
  - supabase/functions/_shared/knowledge-publish-handler.ts
  - supabase/functions/_shared/outbound-sarvam.ts
  - supabase/functions/_shared/outbound-store-supabase.ts
  - supabase/functions/_shared/transfer-analytics.ts
  - supabase/functions/_shared/transfer-gate.ts
  - supabase/functions/_shared/transfer-handlers.ts
  - supabase/functions/_shared/transfer-store-supabase.ts
  - supabase/functions/_shared/transfer-sync-handler.ts
  - supabase/functions/_shared/transfer-sync-store-supabase.ts
  - supabase/functions/dispatch-due/index.ts
  - supabase/functions/followups-call/index.ts
  - supabase/functions/followups-create/index.ts
  - supabase/functions/followups-update/index.ts
  - supabase/functions/knowledge-publish/index.ts
  - supabase/functions/transfer-settings-update/index.ts
  - supabase/functions/transfer-sync/index.ts
  - supabase/migrations/016_followups_callbacks_transfers.sql
  - supabase/tests/phase7_browser_cleanup.sql
  - supabase/tests/phase7_browser_fixture.sql
  - supabase/tests/phase7_verification.sql
  - tests/phase7-callback-scheduler.test.mjs
  - tests/phase7-caller-context-gate.test.mjs
  - tests/phase7-dispatch-due.test.mjs
  - tests/phase7-followups-edge.test.mjs
  - tests/phase7-followups-rules.test.mjs
  - tests/phase7-followups-ui.test.mjs
  - tests/phase7-knowledge-transfer.test.mjs
  - tests/phase7-migration-static.test.mjs
  - tests/phase7-outbound-sarvam.test.mjs
  - tests/phase7-runbook.test.mjs
  - tests/phase7-transfer-analytics.test.mjs
  - tests/phase7-transfer-gate.test.mjs
  - tests/phase7-transfer-settings.test.mjs
  - tests/phase7-transfer-sync.test.mjs
  - tests/phase7-ui-helpers.test.mjs
findings:
  critical: 2
  warning: 3
  info: 4
  total: 9
  necessity: 0
status: issues_found
---

# Phase 7: Code Review Report

**Reviewed:** 2026-12-21T00:00:00Z
**Depth:** standard
**Files Reviewed:** 48
**Status:** issues_found

## Summary

Reviewed the Phase 7 migration 016, the six new Edge Functions and shared modules, the `/followups` static route, the shared `FollowupActions` component, the Today/layout additive integrations, the fixture/cleanup/verification SQL, and the runbook. The security model (service-role-only SECURITY DEFINER RPCs, handler-side Bearer/profile/role verification, restricted settings column grants, owner-gated `v_transfer_settings_admin`, PII-free audit/notification payloads, constant-time cron-secret compare, and fail-closed provider paths) is generally sound, and the provided fixture/cleanup and runbook are substantially honest about BLOCKED/Pending provider work.

Two critical state-transition defects were found in migration 016: reactivating/claiming a missed callback can violate `one_open_callback` and surface as an unmapped 500 error (directly reproducible with the supplied fixture), and the retry/missed helper has no state guard and can resurrect a terminal/closed follow-up when a provider-dispatch failure races with staff action. Warnings cover destructive dispatch-due behavior on a non-finite clock, loss of unsaved transfer-form edits on every follow-up refresh, and SQL/TS gate-validation parity gaps.

## Critical Issues

### CR-01: Reactivating or claiming a missed callback collides with `one_open_callback` and returns HTTP 500

**File:** `supabase/migrations/016_followups_callbacks_transfers.sql:1184-1218` (also `1372-1399`, `1879-1888`)
**Issue:** `update_followup` allows `snooze`/`set_time` on a `missed` callback and then sets `status = 'scheduled'` without checking whether another open callback already exists for the same contact. `claim_followup_call_now` likewise allows `missed` and sets `status = 'dialing'`, and the manual branch of `retry_or_miss_callback` (called from `record_callback_result` not-connected) sets `status = 'scheduled'`. The partial unique index `one_open_callback` (`005_idempotency_and_triggers.sql:65-68`) covers `scheduled`, `dialing` and `needs_review`, so each of these updates raises `23505 duplicate key value violates unique constraint "one_open_callback"`. That raw error maps through `followups-store-supabase.ts` to `rpc_error` and through `mapFollowupFailure` to HTTP 500 `internal_error`. This is directly reproducible with the supplied browser fixture: contact `...0703` has scheduled callback `...0712` and missed callback `...0716`; the default `/followups` open filter includes `missed` (`FOLLOWUP_OPEN_STATUSES`), so clicking Snooze or Set time on `...0716` fails with a 500. The same happens for Call now on `...0716`.
**Fix:** Before any transition to `scheduled`/`dialing` on a `callback` row, reject a conflicting open callback for the contact with a clean mapped error (or explicitly decide to supersede it):
```sql
if v_old.kind = 'callback'
   and exists (
     select 1 from public.followups f2
      where f2.id <> p_followup_id
        and f2.contact_id = v_old.contact_id
        and f2.kind = 'callback'
        and f2.status in ('scheduled','dialing','needs_review')
   ) then
  raise exception 'invalid_followup_state';
end if;
```
Apply the same guard in `claim_followup_call_now` and the manual branch of `retry_or_miss_callback` (and optionally catch `unique_violation` to return the same mapped error), then add verification/fixture coverage for snooze/set-time/call-now on missed callback `...0716`.

### CR-02: Retry/missed helper has no state guard and can resurrect a closed follow-up (or duplicate missed notifications)

**File:** `supabase/migrations/016_followups_callbacks_transfers.sql:1828-1895` (called from `record_callback_dispatch` at `1976-1981` and `record_callback_result` at `2187-2192`)
**Issue:** `retry_or_miss_callback` locks the row but only checks `mode`, gate, and attempt count. It never checks the current `status`. A provider-dispatch failure recorded after the row was closed/done (update_followup allows `close` on `dialing`, and staff can record a connected result while an outbound request is in flight) will overwrite that terminal status: the auto branch sets `status = 'scheduled'` or `'missed'`, and the manual branch sets `status = 'scheduled'`. This can re-dial a customer after staff marked the follow-up done/cancelled, or produce a duplicate `callback_missed` notification when invoked on an already-`missed` auto row (which `record_callback_result` currently permits because it only blocks done/cancelled/superseded). `record_callback_dispatch` also writes `last_attempt_id`/`last_attempt_at` to terminal rows on success.
**Fix:** In `retry_or_miss_callback` after the `FOR UPDATE` select, guard the status:
```sql
if v_f.status::text not in ('scheduled', 'dialing') then
  raise exception 'invalid_followup_state' using errcode = 'P0001';
end if;
```
Also have `record_callback_dispatch` require the row to be `dialing` before mutating it (or make terminal-row results a no-op), and reject or no-op `record_callback_result` on `missed` rows unless intentionally retrying without duplicating the notification. Add a verification case for closing a dialing row before recording a dispatch failure.

## Warnings

### WR-01: Non-finite/erroring clock in `dispatch-due` commits destructive `needs_time` plans before failing

**File:** `supabase/functions/_shared/callback-dispatch-handler.ts:208-218`, `279-328`, `366-369`
**Issue:** `readNowMs()` returns `NaN` when the injected clock throws or resolves non-finite. That value is passed into `planAutoCallback` inside the prepare loop; for any row with a valid `requested_due_at`/`due_at`/parseable text, `planAutoCallback` returns `{ needsTime: true, dueAtMs: null, requestedAtMs: <requested> }` when `nowMs` is not finite (`callback-scheduler.ts:594-601`). The handler then commits `commit_callback_plan(..., needs_time: true)`, which clears `due_at` and downgrades every listed automatic callback to manual `needs_review` before the later `claimNowMs` check returns 500 `claim_failed`. A clock/dependency failure therefore corrupts the scheduling state of pending automatic callbacks.
**Fix:** Read and validate the clock once before the prepare loop and return a fixed 500 (e.g. `clock_failed`) before any `list`/`commit` call when non-finite; alternatively make `planAutoCallback` distinguish invalid/infinite `nowMs` from a missing requested time so callers cannot interpret it as `needs_time`. Add a test with non-empty `listUnpreparedAutoCallbacks` rows and a throwing/NaN clock asserting zero commits.

### WR-02: `/followups` refresh resets the transfer form and discards unsaved admin/manager edits

**File:** `src/app/followups/page.jsx:144-153`, `176`, `349`, `526`
**Issue:** `load()` unconditionally calls `setTransferForm(transferFormFromRow(transferRow))`. `load` is invoked on the initial load, the Refresh button, `useLiveRefresh(client, ['followups'], load)` realtime events, and after any `FollowupActions` mutation (`onChanged={load}`). While an admin/manager is editing transfer settings, any follow-up activity or action triggers a reload and silently overwrites their unsaved `transferForm` state with the database row.
**Fix:** Track whether the transfer form is dirty (or split `load()` into followup data loading and transfer-settings loading). Seed `transferForm` only on the initial load, profile role change, or after an explicit successful transfer save; do not overwrite dirty form state on followup-only refreshes.

### WR-03: SQL gate completeness (`callback_auto_gate_open` / `settings_gate_guard` / `transfer_gate_open`) diverges from the TS/browser gate validation

**File:** `supabase/migrations/016_followups_callbacks_transfers.sql:263-283`, `290-309`, `370-402`
**Issue:** The SQL gate helpers only check non-null/cardinality, while `callbackAutoGateOpen` (`callback-scheduler.ts:254-271`) and `callbackGateStatus` (`followups.mjs:288-316`) enforce value bounds (`callback_max_attempts` 1..10, gap 1..1440, max days 1..60) and valid day values 0..6. `settings_gate_guard` likewise accepts `callback_days = [7]`, `callback_max_attempts = 0`, negative/zero gap/horizon, and out-of-range `transfer_days` as long as the array is non-empty. Existing RPC/UI paths validate these ranges, but direct SQL/operator edits (the client owns the Supabase project) can put the DB into a state where `followup_auto_mode` marks new callbacks `mode = 'auto'` while `dispatch-due` reports `gate_open: false`, leaving rows unexpectedly auto/stuck without any automatic dialing.
**Fix:** Mirror the TS bounds in the SQL helpers and guard trigger (validate days are 0..6, attempts 1..10, gap 1..1440, max_days_ahead 1..60; for transfers validate days 0..6 and optionally reject `start = end`), or centralise the definition so both layers cannot disagree. Add verification coverage for out-of-range values.

## Info

### IN-01: Today KPI card always claims "Manual tasks · no auto-dial" even when automatic callbacks are enabled

**File:** `src/app/page.jsx:312`
**Issue:** The `due_callbacks` KPI meta text is static: `meta: 'Manual tasks · no auto-dial'`. When the callback auto gate is enabled (`callback_auto_enabled` true and complete), automatic callbacks are dialled; Today still labels the section as manual-only/no auto-dial. This is misleading copy for the supported gate-enabled path.
**Fix:** Derive the meta text from the callback gate settings (or use a neutral wording such as "Scheduled callbacks due") so it is honest when the gate is on.

### IN-02: `dispatch-due` counts rows as `prepared`/`needs_time` even when `commit_callback_plan` reports `changed:false`

**File:** `supabase/functions/_shared/callback-dispatch-handler.ts:319-327`
**Issue:** The handler increments `prepared` or `needsTimeCount` whenever the commit RPC returns `ok: true`, ignoring `commitResult.data.changed === false`. If a concurrent change already prepared/authored the row or another worker downgraded it, the reported counts overstate what this invocation changed. This weakens the operator-facing counts-only response used for verification.
**Fix:** Only increment `prepared`/`needs_time` when `commitResult.data.changed === true`; count no-op commits separately if useful.

### IN-03: Runbook `dispatch-due` recipe wording conflates gate-closed and blank-key responses

**File:** `docs/runbook-phase7.md:89`
**Issue:** The runbook says that with automatic callbacks off the response is `gate_open:false`/`dialed:0`, and then that "a blank `SARVAM_API_KEY` ... returns `provider_configured` false with honest `provider_not_configured` reason and zero dials." In the handler, a closed gate returns early with `reason: 'auto_disabled'` and no `provider_configured` field; `provider_configured:false`/`provider_not_configured` is only returned after the gate opens. An operator running the recipe with the gate off and a blank key will not observe `provider_configured:false`.
**Fix:** State explicitly that the gate-closed response has `reason: 'auto_disabled'`, while `provider_configured:false`/`provider_not_configured` is the response when the gate is open with a blank key.

### IN-04: Transfer time form silently truncates stored seconds

**File:** `src/app/followups/page.jsx:45-47`
**Issue:** `transferFormFromRow` does `transfer_start.slice(0, 5)` and `transfer_end.slice(0, 5)`. The server accepts and stores `HH:MM:SS` times, but an admin/manager saving any transfer change from the UI silently drops the seconds (e.g., `09:00:30` becomes `09:00`), shifting the transfer window.
**Fix:** Either preserve the full `HH:MM:SS` value in the form/server contract or intentionally normalise all transfer times to minutes at the server boundary and reject seconds; do not silently truncate on load/save.

---

_Reviewed: 2026-12-21T00:00:00Z_
_Reviewer: the agent (gsd-code-reviewer)_
_Depth: standard_

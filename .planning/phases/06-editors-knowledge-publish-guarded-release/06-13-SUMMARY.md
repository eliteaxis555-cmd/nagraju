---
phase: 06-editors-knowledge-publish-guarded-release
plan: 13
subsystem: ui
tags: [nextjs, static-export, settings, users-admin, password-hygiene, zero-dependency-tests]

# Dependency graph
requires:
  - phase: 06-editors-knowledge-publish-guarded-release
    provides: Plan 06-03 pure browser helpers (admin-capabilities canManage, editors settingsFormFromRow/validateSettingsForm/SCORING_*/SLA_*/DAY_LABELS/seeds); Plan 06-06 settings-update/users-admin Edge handlers and response/error contracts; Plan 06-01 migration 014 settings columns and save_user_profile guards; Harbour design system and Phase 5 page patterns
provides:
  - src/app/settings/page.jsx — admin/manager Settings screen with RLS settings read, eight validated section forms saving via settings-update, and admin-only users & roles list/create/update via users-admin with password hygiene
  - tests/phase6-settings-ui.test.mjs — 16 zero-dependency static/pure UI contract tests for UI-13
affects: [06-14, phase-7, phase-8]

# Actuals (#2632) — same estimateTokens scale (chars/4 over realized files)
actuals:
  tokens: 24027
  tasks: 2
  commits: 2

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Client page role gate via canManage(profile?.role,'viewSettings'/'manageSettings'/'manageUsers') in effects and handlers; non-authorised active roles render plain notice with zero Supabase/invoke calls"
    - "Single form state initialised by settingsFormFromRow(row); per-section Save validates with validateSettingsForm(section, form) before invoking invokeDashboardFunction(client,'settings-update',{patch: value.patch}) once, then reloads settings under RLS"
    - "Immutable nested form updates for SLA/scoring/callback days; scoring reset-to-seed uses SCORING_SEED_WEIGHTS/SCORING_SEED_BANDS; audio free-plan warning when mode is all"
    - "Admin-only users section: users-admin list on load and after create/update; create form validates email/full_name/role/password 8..72, sends exact body, clears password after submit; update form sends only changed full_name/role/active keys; self role/active controls disabled with hint"
    - "Safe fixed error maps for settings-update (forbidden/invalid_request/invalid_payload/generic) and users-admin (email_exists/last_admin_required/self_change_forbidden/user_not_found/forbidden/invalid_request/invalid_payload/auth_error/generic)"

key-files:
  created:
    - src/app/settings/page.jsx
    - tests/phase6-settings-ui.test.mjs
  modified: []

key-decisions:
  - "Settings route is gated with both canManage(profile?.role,'viewSettings') and canManage(profile?.role,'manageSettings'); loadSettings early-returns before any Supabase read unless active, client present and viewSettings allowed, so agent/viewer render a plain not-authorised notice with zero data calls. The effect uses the same guard."
  - "The settings read is a single RLS query on settings id=1 via maybeSingle() with exactly the 22 allowlisted columns from Plan 06-13; initial form state is null until the row arrives, loading shows role=status, load failure shows role=alert with Retry, and the header carries 'Times shown in IST'."
  - "Form state comes only from settingsFormFromRow(row), and each of the eight sections (languages, callback, sla, merge, scoring, audio, notifications, pii) validates with validateSettingsForm(section, form) before any invoke. Save uses one settings-update call with {patch: value.patch}; a non-empty savingSection disables Save buttons, validation errors render inline role=alert, success renders role=status and reloads settings through RLS. No server-managed/deployment/mode keys are ever sent."
  - "Scoring reset-to-seed is a client-only helper that copies SCORING_SEED_WEIGHTS and SCORING_SEED_BANDS from src/lib/editors.mjs into string form inputs; no other defaults are invented (audio mode and all other values come from the loaded settings row). The audio section warns about free-plan 1 GB storage when mode is 'all' and always notes Phase 8 archive/eviction jobs."
  - "Users & roles renders only for canManage(profile?.role,'manageUsers'); manager sees the exact notice 'User management is admin-only.' and no users-admin call because both the effect and loadUsers guard on the admin-only capability and the create/update handlers repeat the guard. Admin loads {action:'list'} on mount and after create/update successes, and the table shows email, full name, role, active, created IST via formatIst with loading/empty/error+Retry states."
  - "Create user validates email shape (<=320), trimmed full_name 1..200, role in admin/manager/agent/viewer, and password length 8..72; submits exactly {action:'create', email, full_name, role, active:true, password} once; clears the password on success and in finally; never logs, stores, prefills (initial '', no defaultValue) or echoes the password in notices/errors. Update builds patch only from changed full_name/role/active keys and submits {action:'update', user_id, patch}; self row disables role and active controls with a hint (server self_change_forbidden guard mirrored client-side) while own full_name remains editable because migration 014 permits it."
  - "Users error codes map to fixed safe messages without raw backend/Auth text; deactivated-users-lose-access-immediately note appears under Users & roles; buttons disable while creating/saving."

patterns-established:
  - "Section-per-form settings editing with shared form state, per-section validation/notice/error maps and one allowlisted patch per Save"
  - "Admin-only user administration page flow using Edge actions list/create/update with controlled password input hygiene and self-row role/active guards"

requirements-completed: [UI-13]

coverage:
  - id: D1
    description: "Admin/manager Settings screen: role gate, allowlisted RLS settings read with loading/error+Retry and IST, eight validated section forms saving through settings-update with safe error/status mapping"
    requirement: "UI-13"
    verification:
      - kind: unit
        ref: "tests/phase6-settings-ui.test.mjs (tests 1-11: role gate, select columns, sections, validators, saves, callback/sla/scoring/audio/notifications/pii, hygiene)"
        status: pass
      - kind: unit
        ref: "node --test tests/phase6-settings-ui.test.mjs (16 pass)"
        status: pass
    human_judgment: false
  - id: D2
    description: "Admin-only Users & roles list/create/update via users-admin with manager notice/no calls, password hygiene, self-row guard hint and safe error mapping"
    requirement: "UI-13"
    verification:
      - kind: unit
        ref: "tests/phase6-settings-ui.test.mjs (tests 12-16: admin-only gate/manager notice, list table/states, create validation/body/password clearing, update changed-key patch/self guard, error/hygiene mapping)"
        status: pass
    human_judgment: false
  - id: D3
    description: "Rendered Settings screen browser walkthrough plus hosted settings-update/users-admin calls (RLS read, settings save, real Auth admin user create/deactivate) in Plan 06-14's blocking checkpoint"
    verification: []
    human_judgment: true
    rationale: "Static and pure tests cannot render the React page, exercise hosted Supabase RLS/deployed Edge functions or perform real Auth admin user creation/deactivation; these are Plan 06-14's blocking human-verify checkpoint steps (W6-27..W6-29) and were not run by this executor."

# Metrics
duration: 11min
completed: 2026-12-20
status: complete
---

# Phase 6 Plan 13: Settings Screen with Admin-only Users Management Summary

**Role-gated Settings screen with eight validated forms saving through `settings-update`, admin-only users & roles list/create/update through `users-admin` with password hygiene and self-row guards, and 16 zero-dependency tests.**

## Performance

- **Duration:** 11 min
- **Started:** 2026-12-20T17:21:57Z
- **Completed:** 2026-12-20T17:34:00Z (plan summary)
- **Tasks:** 2 completed
- **Files modified:** 2 created (0 modified)

## Accomplishments

- **Task 1 — Settings role gate, RLS read and eight validated sections** (`src/app/settings/page.jsx`, `tests/phase6-settings-ui.test.mjs`): `'use client'` static route gated to admin/manager with `canManage(profile?.role,'viewSettings')`/`'manageSettings'`; agent/viewer see a plain not-authorised notice and make zero Supabase/invoke calls (guards in effect and `loadSettings`). Admin/manager read `settings` id=1 under RLS with exactly the 22 allowlisted columns via `maybeSingle()`, rendering loading (`role=status`), error with Retry (`role=alert`) and `Times shown in IST`.
- Eight section forms built from `settingsFormFromRow`: Languages (comma-separated textarea + agent go-live/speech-test note), Callback rules (auto checkbox default off + Phase 7/manual note, start/end/default times, Sun–Sat day checkboxes, max attempts, gap minutes, max days ahead, missed-call task, auto-completeness hint), Due times (urgent/high/normal/low SLA inputs, blank=not set, configured-only note), Merging window (blank=off), Scoring weights & bands (ten weight + four band inputs with ordering validation, 0–100/spam/do-not-call forced-closed copy, reset-to-seed using `SCORING_SEED_WEIGHTS`/`SCORING_SEED_BANDS`), Audio (`on_demand` default/`flagged_only`/`all` select, free-plan 1 GB and all-mode warning, cap MB, Phase 8 note), Notifications (digest enabled/time, alert email/WhatsApp, low balance, negative grace, Phase 8 delivery note), PII masking (default-on transcript masking note; audio not masked).
- Each section Save validates via `validateSettingsForm(section, form)` before sending, invokes `invokeDashboardFunction(client,'settings-update',{patch: value.patch})` exactly once, disables Save buttons while saving, shows inline `role=alert` errors or `role=status` success mapped to fixed safe messages (`forbidden`/`invalid_request`/`invalid_payload`/generic), reloads settings through RLS, and never sends server-managed/deployment/mode keys.
- **Task 2 — Admin-only Users & roles** (`src/app/settings/page.jsx`, extended `tests/phase6-settings-ui.test.mjs`): ordered by `canManage(profile?.role,'manageUsers')`; manager sees the exact `User management is admin-only.` notice and makes zero `users-admin` calls. Admin calls `invokeDashboardFunction(client,'users-admin',{action:'list'})` on load and after create/update, rendering a semantic table (Email, Full name, Role, Active, Created (IST) via `formatIst`) with loading/empty/error+Retry states.
- Create form validates email shape (≤320), full name 1..200, role enum admin/manager/agent/viewer and password 8..72; sends exactly `{action:'create', email, full_name, role, active:true, password}` once, disables while creating, clears the password on success and in `finally`, and never pre-fills, logs, stores or echoes the password. Per-user update form covers full name, role and active, sends `{action:'update', user_id, patch}` with only changed `full_name`/`role`/`active` keys, disables while saving, and disables the self row's role/active controls with a refusal hint plus client-side guard. Safe error mapping covers `email_exists`, `last_admin_required`, `self_change_forbidden`, `user_not_found`, `forbidden`, `invalid_request`, `invalid_payload`, `auth_error` and generic; success uses `role=status` notices and reloads the list.
- `tests/phase6-settings-ui.test.mjs`: 16 zero-dependency `node --test` tests (static + pure helper assertions) covering role gates/no pre-auth calls, exact 22-column settings select, all eight sections/labels/notes/Save handlers, `settingsFormFromRow`/`validateSettingsForm` usage and pure callback completeness/SLA/merge/scoring ordering/audio/notifications/PII cases, per-section `settings-update {patch}` count/disabled-while-saving/error mapping/reload, admin-only users section/manager notice zero calls, exact `users-admin` list/create/update bodies, table columns/IST/states, password hygiene, self-row guard hint, error mapping and no direct writes/logging/storage/injection/env/secrets/next-image/new deps.

## Task Commits

Each task was committed atomically (exact owned paths only; parallel plans' files untouched):

1. **Task 1: Settings page: role gate, RLS settings load and eight validated section forms saving via settings-update** - `4ad091b` (feat)
2. **Task 2: Settings page: admin-only users & roles list/create/update with password hygiene and tests** - `971a1c3` (feat)

**Plan metadata:** `docs(06-13): complete phase 6 settings ui plan` (this SUMMARY commit)

## Files Created/Modified

- `src/app/settings/page.jsx` — `'use client'` Settings route: role gate, RLS settings read (22 allowlisted columns), loading/error+Retry, eight validated section forms with per-section `settings-update` saves and safe error/status mapping, Users & roles admin-only list/create/update via `users-admin` with password hygiene and self-row role/active guard; Harbour/legacy CSS classes/tokens only.
- `tests/phase6-settings-ui.test.mjs` — 16 zero-dependency static/pure tests for UI-13 covering Tasks 1–2 and hygiene/contract assertions.

## Decisions Made

See `key-decisions` frontmatter. Key points: dual `viewSettings`/`manageSettings` gate in effect + handlers; single controlled form state initialised only from `settingsFormFromRow`; per-section validation before one allowlisted `{patch}` invoke, global save disable while saving, RLS reload; scoring reset-to-seed only from documented seed constants; audio warning and Phase 8 notes; admin-only users flow with exact `users-admin` bodies, password cleared after submit and never shown/logged/stored, self role/active controls disabled/hinted while own full-name edit remains allowed (matches migration 014 `save_user_profile` which only refuses self role/active changes).

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered

None - all task verifications (`node --test tests/phase6-settings-ui.test.mjs`, exit 0, 16 passing) and the required Phase 5 regression files (`tests/phase5-scaffold.test.mjs`, `tests/phase5-today.test.mjs`, `tests/phase5-calls-ui.test.mjs`, `tests/phase5-contacts-ui.test.mjs`, `tests/phase5-tickets-ui.test.mjs`) passed in a combined run (122 tests, 122 pass). Parallel executors (`06-09`..`06-12`) were committing other untracked paths on the shared branch; only the two owned files were staged/committed via `git commit --only` exact paths. No `npm install`, `npm run build`, hosted/Supabase/Sarvam/MCP/network actions, `.env.local` reads or STATE/ROADMAP/REQUIREMENTS tracking updates were performed.

## Authentication Gates

None.

## User Setup Required

None for local execution. Plan 06-14's blocking checkpoint should deploy `settings-update` and `users-admin` with `--no-verify-jwt` (per Plan 06-06), load the synthetic Phase 6 fixture/seed settings, and run the W6-27..W6-29 browser walkthrough (settings saves/validation, admin users list/create/update/deactivate/self+last-admin guards, manager admin-only notice, deactivated user loses access) plus the optional local static build/bundle sweep.

## Next Phase Readiness

- Ready for Plan 06-14 walkthrough and hosted checks. No contract mismatches found: page sends `settings-update` `{patch}` matching `settings-handlers.ts`/`validateSettingsPatch`, `users-admin` `{action:'list'|'create'|'update', ...}` matching `users-handlers.ts`, and maps the documented error codes (`forbidden`, `invalid_request`/`invalid_payload`, `email_exists`, `auth_error`, `last_admin_required`, `self_change_forbidden`, `user_not_found`).
- Browser rendering and hosted RLS/Edge/Auth-admin execution were intentionally not run by this plan (Plan 06-14 checkpoint; no build run per executor instructions), so rendered UI/real user creation/deactivation remain human-verified later and are flagged in coverage D3.
- Notes for orchestrator: parallel 06-09..06-12 commits interleaved on the shared branch; our commits are `4ad091b` and `971a1c3` only (both touch solely `src/app/settings/page.jsx` and `tests/phase6-settings-ui.test.mjs`). Page relies on Phase 5/Phase 6 existing classes/tokens only and expects no other file changes.

---

*Phase: 06-editors-knowledge-publish-guarded-release*
*Completed: 2026-12-20*

## Self-Check: PASSED

- Created files exist: `src/app/settings/page.jsx` and `tests/phase6-settings-ui.test.mjs` found on disk.
- Commits exist on HEAD: `4ad091b` and `971a1c3` verified as ancestors of HEAD.
- Verification: `node --test tests/phase6-settings-ui.test.mjs` -> 16 tests, 16 pass, 0 fail; combined Phase 5 regression run -> 122 tests, 122 pass, 0 fail; Babel JSX syntax parse of the page OK.

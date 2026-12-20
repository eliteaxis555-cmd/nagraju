---
phase: 06-editors-knowledge-publish-guarded-release
plan: 09
subsystem: ui
tags: [nextjs, react, supabase, rls, catalog, csv-import, zero-dependency-tests]

# Dependency graph
requires:
  - phase: 06-editors-knowledge-publish-guarded-release
    provides: Plan 06-03 pure browser helpers (admin-capabilities, editors CSV/form/banner/change helpers); Plan 06-04 catalog-update and catalog-import Edge functions/handlers and migration 014 catalog RPC contracts
  - phase: 05-dashboard-reads-today-calls-contacts-tickets
    provides: Phase 5 protected Harbour shell, session context, edge-client invokeDashboardFunction, IST helpers and calls.mjs formatCurrencyINR
provides:
  - src/app/layout.jsx - additive Phase 6 nav (Catalog, Branches, Staff & hours, Agent for all active users) with Publish/Settings appended only when isManagerOrAdmin(role)
  - src/app/catalog/page.jsx - Catalog editor screen with RLS reads, out-of-date banner, needs-confirmation/active badges, admin-manager edit/add form, CSV bulk import preview/import, manager-only change history and roles/IST states
  - tests/phase6-catalog-ui.test.mjs - 13 zero-dependency pure-helper and static layout/catalog contract tests
affects: [06-14]

# Actuals (#2632) — same estimateTokens scale (chars/4 over realized files)
actuals:
  tokens: 18145
  tasks: 2
  commits: 2

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Additive role-aware layout nav: base NAV_ITEMS + MANAGER_NAV_ITEMS appended via isManagerOrAdmin(role), mobile bottom bar restricted to MOBILE_NAV_HREFS (four core routes) while the drawer/sidebar carries all destinations"
    - "Client page reads supabase-js under RLS with request sequence guarding and initial-only loading; manager-only tables queried only inside canManage(profile?.role,'manageCatalog') conditionals"
    - "All mutations via invokeDashboardFunction (catalog-update {item_id,item}; catalog-import {rows}); client validateCatalogForm/parseCatalogCsv mirror backend UX only"
    - "Safe error-code allowlist mapping, text-node rendering only, formatIst timestamps and formatCurrencyINR prices imported from calls.mjs"

key-files:
  created:
    - src/app/catalog/page.jsx
    - tests/phase6-catalog-ui.test.mjs
  modified:
    - src/app/layout.jsx

key-decisions:
  - "Layout keeps the existing Harbour shell, session gate, role badge, IST label, sign-out and inline SVG icons; adds Catalog/Branches/Staff & hours/Agent to NAV_ITEMS for all active users and appends Publish/Settings only when isManagerOrAdmin(role) is true, with pageTitle computed from the role-aware navItems"
  - "Mobile bottom bar stays the four core routes (Today/Calls/Contacts/Tickets) per the Harbour redesign spec; Phase 6 routes remain available in the sidebar drawer, and all new inline SVG icon paths are defined locally"
  - "Catalog screen uses canManage(profile?.role,'manageCatalog') as canEditCatalog: gates the Publish to agent link, edit/add form, bulk import panel, change history panel and Edit action column; catalog_changes/profiles are read only in the manager conditional queries, and agent/viewer see a read-only notice with no controls"
  - "Prices use the existing pure formatCurrencyINR from src/lib/calls.mjs (calls.mjs unmodified); every timestamp uses formatIst; no local Intl formatters or browser timezone formatting are used"
  - "Catalog edit/add validates with validateCatalogForm(form,{isCreate}) and invokes catalog-update exactly once with {item_id: editingId, item: check.value}; import re-parses CSV on click with parseCatalogCsv, invokes catalog-import with {rows: parsed.rows}, shows inserted/updated/unchanged counts and keeps safe mapped errors"
  - "No Realtime subscription was added for the Catalog screen: 06-UI-SPEC states Realtime is not required for Phase 6 editor data, and src/lib/realtime.mjs LIVE_TABLES only allowlists Phase 5 tables (calls, tickets, followups, wallet_entries), so rows reload via RLS after writes"
  - "Change history shows latest 50 catalog_changes with brand/series item label, catalogChangeFields changed field names, profile full_name actor or em dash and IST time, with an honest empty state"

patterns-established:
  - "Phase 6 editor pages follow Phase 5 client-page structure: requestSeqRef abort guard, loadedRef initial-only spinner, role/session early-return, semantic labelled controls and role=alert/role=status notices"
  - "Zero-dependency UI contract tests combine pure helper behavior checks with exact static source assertions for imports, RLS columns, role-gated queries, invokeDashboardFunction payloads and hygiene bans"

requirements-completed: [UI-07, KNOW-01]

coverage:
  - id: D1
    description: "Additive Phase 6 navigation in layout.jsx with non-manager routes for all active users and role-gated Publish/Settings, preserving the Phase 5 shell and hooks order"
    requirement: "UI-07"
    verification:
      - kind: unit
        ref: "node --test tests/phase6-catalog-ui.test.mjs (13/13 pass; layout static tests 1-3) and node --test tests/phase5-scaffold.test.mjs (30/30 pass)"
        status: pass
    human_judgment: false
  - id: D2
    description: "Catalog editor page /catalog with RLS reads, out-of-date banner, badges, admin/manager edit/add, CSV bulk import preview/import and manager-only change history"
    requirement: "KNOW-01"
    verification:
      - kind: unit
        ref: "node --test tests/phase6-catalog-ui.test.mjs (13/13 pass; pure helper and catalog static tests)"
        status: pass
    human_judgment: false
  - id: D3
    description: "Zero-dependency catalog UI test file and preserved Phase 5 shell tests"
    requirement: "UI-07"
    verification:
      - kind: unit
        ref: "node --test tests/phase6-catalog-ui.test.mjs tests/phase5-scaffold.test.mjs tests/phase5-today.test.mjs tests/phase5-calls-ui.test.mjs tests/phase5-contacts-ui.test.mjs tests/phase5-tickets-ui.test.mjs (119/119 pass)"
        status: pass
    human_judgment: false
  - id: D4
    description: "Rendered browser walkthrough of /catalog and role-gated nav visibility for admin, manager, agent and viewer"
    verification: []
    human_judgment: true
    rationale: "No build, hosted or browser action was run in this plan (forbidden here). Plan 06-14's blocking checkpoint must build/walk through the rendered layout nav and /catalog for each role, including live hosted catalog-update/catalog-import RLS behavior."

# Metrics
duration: 25min
completed: 2026-12-20
status: complete
---

# Phase 6 Plan 09: Catalog Editor UI & Role-Gated Nav Summary

**Additive Harbour shell nav with manager-only Publish/Settings plus a `/catalog` editor using RLS reads, `formatCurrencyINR` prices, out-of-date banner, admin/manager edit/add, CSV bulk import and manager-only change history — 13 zero-dependency tests**

## Performance

- **Duration:** 25min
- **Started:** 2026-12-20T22:32:00Z
- **Completed:** 2026-12-20T22:57:57Z
- **Tasks:** 2
- **Files created/modified:** 3

## Accomplishments

- `src/app/layout.jsx` keeps the Phase 5 Harbour sidebar/topbar/mobile shell, session gate, role badge, `Times shown in IST`, sign-out and all existing hooks above early returns; adds `Catalog`, `Branches`, `Staff & hours` and `Agent` to base `NAV_ITEMS` and appends `Publish` `/publish` and `Settings` `/settings` only when `isManagerOrAdmin(role)` is true, with inline SVG icons and the mobile bottom bar kept to the four core routes.
- `src/app/catalog/page.jsx` is a `'use client'` route that reads allowlisted `catalog_items` columns and `settings.catalog_version, published_catalog_version` under RLS, and reads `catalog_changes` (latest 50) plus `profiles.id, full_name` only in manager/admin-gated queries. Loading (`role="status"`), error (`role="alert"` + Retry), empty and success states are present.
- Catalog table renders category, brand, series, price via `formatCurrencyINR` (`→ —` when empty), unit, Approximate badge, coil lengths from `pack_sizes`, Recommended/On request labels, notes, `Needs confirmation`/`Confirmed`, Active/Inactive and IST `updated_at`; the `.notice-warn` out-of-date banner uses `outOfDateBanner` with current/published versions and a manager-only `Publish to agent` link to `/publish`.
- Admin/manager-only edit/add form uses `CATALOG_CATEGORIES`, `validateCatalogForm(form,{isCreate})`, inline `role="alert"` errors and invokes `catalog-update` exactly once with `{ item_id: editingId, item: check.value }`, then reloads via RLS. CSV bulk import uses `parseCatalogCsv` preview (rows table or error list) and `catalog-import` with `{ rows: parsed.rows }`, showing inserted/updated/unchanged counts and the needs-confirmation default note. Change history lists item, `catalogChangeFields` names, actor name or `—`, and IST time; agent/viewer controls are omitted entirely with a read-only notice.
- `tests/phase6-catalog-ui.test.mjs` adds 13 zero-dependency tests (pure CSV/form/banner/change/currency/capability helpers + static layout/catalog contract assertions) and all 119 targeted Phase 5 + Phase 6 UI tests pass.

## Task Commits

Each task was committed atomically (exact owned paths only):

1. **Task 1: Additive Phase 6 nav in layout with role-gated Publish/Settings and static tests** - `7fc6e6e` (feat)
2. **Task 2: Catalog editor page: RLS reads, banner/badges, admin-manager edit/add, CSV bulk import, change history** - `6f70fc8` (feat)

**Plan metadata:** `docs(06-09): complete phase 6 catalog ui plan` (this SUMMARY commit)

## Files Created/Modified

- `src/app/layout.jsx` - additive Phase 6 nav items, manager-only Publish/Settings, new inline SVG icon paths, pageTitle from role-aware navItems, core-four mobile bottom bar preserved
- `src/app/catalog/page.jsx` - Catalog editor client route (RLS reads, banner, badges, edit/add, CSV import, change history, role gates, IST/currency helpers, states)
- `tests/phase6-catalog-ui.test.mjs` - 13 zero-dependency pure-helper and static contract tests

## Decisions Made

See `key-decisions` frontmatter. Key points: Publish/Settings appended via `isManagerOrAdmin(role)` while the mobile bottom bar stays the four core routes; `canManage(profile?.role,'manageCatalog')` gates every edit/import/history/Publish control and the manager-only queries; `formatCurrencyINR` imported from `calls.mjs`; no Realtime subscription because 06-UI-SPEC says it is not required for Phase 6 editor data and `LIVE_TABLES` only allowlists Phase 5 tables.

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered

- None. No hosted/Supabase/Sarvam/MCP/network actions, no `npm install`, and no `npm run build` were run in this plan; static tests are the only verification executed here.

## User Setup Required

None - no external service configuration required. Browser/build walkthrough remains part of Plan 06-14's blocking checkpoint.

## Next Phase Readiness

- Plan 06-14 (or the orchestrator) can build and walk through `/catalog` for admin, manager, agent and viewer: verify the out-of-date banner and Publish link visibility, edit/add via `catalog-update`, CSV preview/import via `catalog-import`, manager-only change history, and sidebar/drawer nav visibility (mobile bottom bar intentionally keeps four core routes).
- Backend contract alignment confirmed by reading source: `catalog-update` accepts `{ item_id, item }` with allowlisted fields; `catalog-import` accepts `{ rows }` and returns `inserted`/`updated`/`unchanged`; catalog reads use `catalog_items` and `settings` RLS, with `catalog_changes`/`profiles` only queried for admin/manager.
- Wave 3 sibling pages (`/branches`, `/staff-hours`, `/publish`, `/agent`, `/settings`) remain owned by their parallel plans; this plan only touched `layout.jsx`, `catalog/page.jsx` and `tests/phase6-catalog-ui.test.mjs`.

---

*Phase: 06-editors-knowledge-publish-guarded-release*
*Completed: 2026-12-20*

## Self-Check: PASSED

- `src/app/layout.jsx`, `src/app/catalog/page.jsx`, `tests/phase6-catalog-ui.test.mjs` and this SUMMARY exist
- Commits `7fc6e6e` and `6f70fc8` are ancestors of HEAD
- `node --test tests/phase6-catalog-ui.test.mjs` exits 0 with 13 passing tests
- Targeted Phase 5 + Phase 6 UI tests exit 0 with 119 passing tests

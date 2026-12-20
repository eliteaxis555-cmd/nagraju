# Phase 6 UI Specification Extension — Editors, Knowledge Publish & Guarded Release

**Scope:** Phase 6 extends the Phase 5 static Next.js dashboard (UI-07, UI-08, UI-09, UI-10,
UI-13, KNOW-01..04, OPS-01, OPS-02). It reuses `05-UI-SPEC.md` tokens, layout, spacing,
responsive rules, accessibility and state rules without duplicating them.

**Fixed constraints (inherited from Phase 5)**
- Static Next.js export (`output: 'export'`, `trailingSlash: true`), pinned packages only
  (`next` 16.5.3, `react` 19.3.1, `react-dom` 19.3.1, `@supabase/supabase-js` 2.120.1), zero
  new dependencies/devDependencies, no Server Actions, no `cookies()`/`headers()`, no rewrites,
  no ISR, no `next/image`, no dynamic route params, no chart/editor libraries.
- Reads use `supabase-js` under RLS. **Every write goes through an Edge Function via
  `invokeDashboardFunction()`** (`src/lib/edge-client.mjs`). Pages never perform direct table
  writes or RPC calls. Service-role/Sarvam keys never appear in browser source, bundle or config.
- Only `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` exist in build env;
  `src/lib/browser-config.mjs` remains the sole env reader.
- Times are stored UTC and rendered in IST via `src/lib/ist.mjs`; every page shows
  "Times shown in IST". Never use the browser timezone.
- Text-node rendering only; no HTML injection; no `console` logging of rows/tokens/secrets;
  no transcripts/audio/passwords in localStorage/sessionStorage.

## Routes added (pre-rendered directories, no dynamic routes)

| Route | Screen | Read data (RLS) | Writes (`invokeDashboardFunction`) | Roles |
|---|---|---|---|---|
| `/catalog` | Catalog editor (UI-07) | `catalog_items` (all columns incl. `needs_confirmation`, `active`, `pack_sizes`, `updated_at`), `settings(catalog_version, published_catalog_version)`, managers only `catalog_changes` + `profiles(full_name)` for history | `catalog-update` (`save`), `catalog-import` | Read: all active. Edit/import: admin, manager only |
| `/branches` | Branches editor (UI-08) | `branches` (all columns), `settings(catalog_version, published_catalog_version)` | `branches-update` | Read: all active. Edit: admin, manager only |
| `/staff-hours` | Staff & hours (UI-09, OPS-01) | `business_hours`, `holidays`, `staff_directory`, `settings(transfer_enabled)` | `hours-update` (`hours`/`holidays`), `staff-update` | Read: all active. Edit: admin, manager only |
| `/publish` | Knowledge publish (KNOW-02/03, UI-07 Publish button target) | `settings(catalog_version, published_catalog_version)`, `knowledge_publications` (managers only), `agents(sarvam_app_id, app_version)` | `knowledge-publish` (`preview`, `publish`, `record_applied`, `mark_staging_tested`) | admin, manager only; other roles see a plain not-authorised notice and make no data calls |
| `/agent` | Agent screen (UI-10, KNOW-04, OPS-02) | `settings(deployment_id, deployment_status, deployment_app_version, deployment_synced_at, active_version_patch_verified, catalog_version, published_catalog_version, start_hook_mode, ticket_tool_mode)`, `agents`, `agent_versions`, managers only `knowledge_publications` + `audit_log` deployment actions | `deployment-sync`, `deployment-pause`, `deployment-resume`, `deployment-release` (`release`/`rollback`), `agent-modes` | Read: all active. Controls: admin, manager only |
| `/settings` | Settings (UI-13) | `settings` (editable columns), admin only `profiles` via `users-admin list` | `settings-update`, `users-admin` (`list`/`create`/`update`) | admin, manager only (users section admin only); other roles see a plain not-authorised notice |

Navigation (`src/app/layout.jsx`, additive only, Phase 5 links unchanged): always show
`Catalog`, `Branches`, `Staff & hours`, `Agent`; show `Publish` and `Settings` only for
admin/manager (`isManagerOrAdmin(profile.role)` from `src/lib/admin-capabilities.mjs`).

## Phase 6 capability matrix (`src/lib/admin-capabilities.mjs`)

`session.mjs` `CAPABILITIES` is frozen by Phase 5 tests and must not be modified. Phase 6 uses
its own pure module with `PHASE6_CAPABILITIES` and `canManage(role, capability)`:

| Capability | admin | manager | agent | viewer |
|---|---|---|---|---|
| View Catalog, Branches, Staff & hours, Agent | yes | yes | yes | yes |
| Edit catalog / bulk import (`manageCatalog`) | yes | yes | no | no |
| Edit branches (`manageBranches`) | yes | yes | no | no |
| Edit business hours, holidays, rota (`manageStaffHours`) | yes | yes | no | no |
| View Publish and Publish (`publishKnowledge`) | yes | yes | no | no |
| Save settings (`manageSettings`, view `/settings`) | yes | yes | no | no |
| Manage users and roles (`manageUsers`) | yes | no | no | no |
| Start-hook / ticket-tool switches (`manageAgentModes`) | yes | yes | no | no |
| Pause/Resume/Release/Rollback (`manageRelease`) | yes | yes | no | no |

UI mirrors backend/RLS; backend handlers and SQL remain authoritative. Agent/viewer edit
controls are omitted entirely (not merely disabled); viewer/agent never see Settings/Publish
nav entries or data.

## Screen contracts

### Catalog editor (`/catalog`)
- **Out-of-date banner** (`.notice-warn`, visible to all active roles): when
  `settings.catalog_version > settings.published_catalog_version` or
  `published_catalog_version` is null, show "Agent knowledge is out of date" with current and
  published versions; admin/manager see a `Publish to agent` link/button to `/publish`.
  Helper `outOfDateBanner()` from `src/lib/editors.mjs`.
- **Catalog table/cards**: category, brand, series, price (INR), price unit, approximate flag,
  coil lengths (`pack_sizes`), recommended/on-request notes, `needs_confirmation` badge
  (`Needs confirmation` vs `Confirmed`), active/inactive badge, last updated IST. Empty state
  when no rows.
- **Edit form** (admin/manager only): category select (`CATALOG_CATEGORIES`), brand, series,
  price, price unit, approximate checkbox, pack sizes (comma-separated), recommended,
  on-request, notes, `needs_confirmation` checkbox, active checkbox; add-new-item form. Client
  validation via `validateCatalogForm`; submit invokes `catalog-update` with
  `{item_id, item}`; reload via RLS on success; inline `role="alert"` errors and `role="status"`
  confirmation.
- **Bulk import** (admin/manager only): textarea for CSV with header
  `category,brand,series,price,price_unit,price_approx,pack_sizes,recommended,on_request,notes,needs_confirmation`
  (quoted fields supported); "Validate preview" uses `parseCatalogCsv()` (client) showing row
  count/errors; "Import" invokes `catalog-import` with `{rows}` after client validation; server
  re-validates and is atomic. Imported rows default `needs_confirmation = true` unless the CSV
  explicitly says `false`; import result shows inserted/updated/unchanged counts.
- **Change history** (admin/manager only; conditional query because RLS is manager-only):
  latest 50 `catalog_changes` rows with item label (brand/series from before/after), changed
  field names via `catalogChangeFields()`, actor name (from `profiles`), IST time. Never show
  raw phone or caller PII.

### Branches editor (`/branches`)
- Branch cards with name, code, sells list, phone, address, landmark, hours text, head-office
  marker, sort, active badge and `needs_confirmation` badge; out-of-date banner + link to
  `/publish` when catalog version is ahead.
- Edit form (admin/manager only): name, sells (comma-separated), phone, address, landmark,
  hours (free-text field stored as JSONB string; helper `branchHoursText()` displays existing
  string/object), active, `needs_confirmation`, sort; code read-only. Client validation via
  `validateBranchForm()`; submit invokes `branches-update` with `{branch_id, branch}`; reload
  on success. Agent/viewer read-only.

### Staff & hours (`/staff-hours`)
- **Who would a transfer go to now?** panel (all active roles): uses
  `whoIsOnRotaNow({businessHours, holidays, staffDirectory, settings}, Date.now())` from
  `src/lib/hours.mjs` (pure mirror of `caller-context.ts`). Shows business status
  (open/closed/holiday/unknown), transfers enabled/off, and target name/department/phone or
  the reason none (transfers disabled, closed, holiday, unknown hours, no rota coverage).
  Explicit note: "Hours enter the agent knowledge text at publish; live use is only by the
  start hook in hook-full mode."
- **Business hours** (admin/manager edit; all active read): seven day rows (Sunday..Saturday)
  with closed checkbox, open/close time inputs; save invokes `hours-update`
  `{action:'hours', rows}` after `validateHoursForm()`.
- **Holidays** (admin/manager edit): date + name list with add/remove; save invokes
  `hours-update` `{action:'holidays', rows}` after `validateHolidaysForm()`.
- **Rota** (admin/manager edit): staff list (name, department, phone, days, from/to, rank,
  active) with add/edit form; save invokes `staff-update` `{staff_id, member}` after
  `validateStaffForm()`; deactivate via active checkbox (no hard delete).

### Knowledge publish (`/publish`, admin/manager only)
- Header shows `catalog_version` and `published_catalog_version` plus out-of-date banner when
  they differ.
- **Load preview** invokes `knowledge-publish {action:'preview'}`; server builds the block with
  `buildKnowledgeBlock` from confirmed rows only. Render: included entries (branches; priced
  series with price/unit/approximate; wire coils/notes; hours when entered), excluded entries
  with humanised reasons (`needs_confirmation`, `inactive`, `price_missing`,
  `price_unit_missing`, `wire_never_priced`), warnings, and the generated knowledge text in a
  scrollable read-only text block. Never generate the block client-side.
- **Publish** button (requires an explicit confirmation checkbox "I have reviewed the preview
  and understand unconfirmed and unit-less rows are excluded") invokes
  `knowledge-publish {action:'publish', catalog_version: preview.catalog_version, note?}`;
  shows saved publication id, version, IST time, and clears the out-of-date banner after
  reload. A stale catalog version error is shown safely; user reloads preview.
- **Manual-assisted apply** instructions: state plainly that no unattended Sarvam authoring API
  is called; a developer copies the block (Copy button using `navigator.clipboard` with a
  try/catch and no logging) and applies it via paste or a Sarvam MCP session, commits a new
  agent version and tests it on staging. **Record applied version** form: `app_id` (prefilled
  from `agents`), `apply_method` (`paste`/`mcp`), `agent_version` (positive integer), optional
  note; invokes `knowledge-publish {action:'record_applied', ...}`.
- **Mark staging tested** form (note optional; enabled only after applied version recorded)
  invokes `knowledge-publish {action:'mark_staging_tested', ...}`; shows recorded state/IST.
- **Publication history** table: id, catalog version, created IST, apply method, applied app
  version, staging tested IST/note; no fabricated versions; loading/empty/error states.

### Agent screen (`/agent`)
- **Deployment status**: status (`settings.deployment_status` or "Not configured"/"Not synced"),
  version in use (`settings.deployment_app_version` or "Unknown"), last sync IST, current call
  count from `deployment-sync` (explained as calls started in the last 15 minutes plus rows
  with no end time; in-progress calls are recorded after they end). Admin/manager have
  "Sync deployment status" (`deployment-sync`); unconfigured (missing org/workspace/deployment
  id) shows an honest not-configured notice, never a fabricated status.
- **Knowledge versions**: `catalog_version`, `published_catalog_version`, out-of-date banner
  with link `/publish`; latest publication (managers) including applied agent version and
  staging tested state.
- **Variables**: 26 output variable names from `src/lib/agent.mjs`
  (`AGENT_OUTPUT_VARIABLE_NAMES`, parity-tested with `agent-variables.ts`); agent records
  (`agents`: app id, current app version) and recorded `agent_versions` list.
- **Switches** (admin/manager only): start-hook select `off|lite|full` and ticket-tool select
  `on|lite`; save invokes `agent-modes` with both values. Helper text: lite/endpoint mode is
  recorded in `settings`; the `live-call` endpoint reads `START_HOOK_MODE`/`TICKET_TOOL_MODE`
  from Edge secrets (operator aligns them; change applies on the next call); attaching or
  removing the hook/tool in the agent itself is a committed agent version plus guarded release
  (LIVE-07).
- **Pause / Resume** (admin/manager): confirmation checkbox, invoke `deployment-pause` /
  `deployment-resume`; show provider result/errors honestly; reload settings/status.
- **Guarded Release** (admin/manager): target version select from recorded `agent_versions`;
  strategy select `pause_resume` (default/safe) with `active_patch` offered only when
  `settings.active_version_patch_verified === true` (otherwise shown as unavailable with the
  note "Active PATCH not verified — pause → update → resume only"); display current call count
  from a fresh sync; staging-tested status; confirmation checkbox "I confirm this is a quiet
  hour and this version was tested on staging"; submit invokes
  `deployment-release {action:'release', target_app_version, strategy, confirm:true}` via
  `validateReleaseForm()`. **Rollback** form: target earlier version, same strategy/confirm
  rules, invokes `{action:'rollback', ...}`.
- **Recent deployment log** (managers; `audit_log` where action starts `deployment_`): step,
  status, from/to versions, call count, IST time. Loading/empty/error states; viewer/agent see
  read-only data and no controls.

### Settings (`/settings`, admin/manager only; users section admin only)
- **Users & roles** (admin only; `users-admin`): table of users (email, full name, role,
  active, created IST) loaded with `{action:'list'}`; create form (email, full name, role,
  initial password input `type="password"` — never echoed, never logged, cleared after submit,
  never stored in state/output); update controls (full name, role, active); self row controls
  explain self-deactivation/demotion is refused; errors mapped safely (`last_admin_required`,
  `forbidden`, `email_exists`). Manager sees "User management is admin-only" and makes no
  `users-admin` call.
- **Languages**: comma-separated language names (trimmed, deduped); note agent cannot go live
  until languages are named and speech tested in each.
- **Callback rules**: `callback_auto_enabled` (default off; note automatic callbacks are
  delivered in Phase 7 and stay manual until enabled there), `callback_start`,
  `callback_end`, `callback_days` (Sun..Sat checkboxes), `callback_max_attempts`,
  `callback_gap_minutes`, `callback_max_days_ahead`, `callback_default_time`,
  `missed_call_task`. Enabling auto requires all gating fields complete (client + server).
- **Due times**: `sla_hours` inputs for urgent/high/normal/low in hours (blank = not set);
  note due times are set only when configured.
- **Merge window**: `merge_tickets_hours` (blank = off).
- **Scoring weights & bands**: ten seed weight inputs and four band inputs with safe bounds
  and band ordering validation; reset-to-seed helper mirrors `DEFAULT_SCORING` values; copy
  explains score 0–100, spam/do-not-call forced closed.
- **Audio**: `audio_mode` (`on_demand` default, `flagged_only`, `all` with a free-plan storage
  warning) and `audio_archive_cap_mb`; note archive/eviction jobs are Phase 8.
- **Notifications**: `digest_enabled`, `digest_time`, `alert_email`, `alert_whatsapp`,
  `low_balance_amount`, `negative_grace`; note delivery (Resend/Phase 8) is not wired here.
- **PII masking**: `mask_pii` checkbox (default on; transcripts masked before saving; audio is
  not masked).
- Each section has its own Save button and sends only its allowlisted fields to
  `settings-update {patch}` after `validateSettingsForm()`; reload via RLS on success; inline
  `role="alert"` errors and `role="status"` success; no secret/PII values in notices.

## States, accessibility, hygiene
- Every screen has loading (`role="status"` `aria-live="polite"`), empty, error
  (`role="alert"` + Retry) and success/notice states; never fake data.
- Semantic headings (`h1` per page, `h2` per section), labelled controls (`<label htmlFor>`),
  keyboard-reachable buttons, visible focus, ≥4.5:1 contrast, tables use `<th scope>`.
- Responsive reuse of `.table-wrap`, `.grid-2`/`.grid-3`, `.card`, `.notice`,
  `.notice-warn`, `.notice-error`, `.notice-ok`, `.pill`, `.btn`, `.input`, `.select`,
  `.textarea`; no new CSS framework or external assets.
- Realtime: not required for Phase 6 editor data; reload through RLS after writes; if using
  `useLiveRefresh`, only the Phase 5 allowlisted tables and signal-only handling apply.
- No page imports `@supabase/supabase-js` directly except through existing client modules;
  pure helper modules stay dependency-free for zero-dep Node tests.

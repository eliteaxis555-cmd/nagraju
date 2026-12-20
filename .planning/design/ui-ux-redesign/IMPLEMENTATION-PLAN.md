# UI/UX Redesign — Low-risk Implementation Plan

**Purpose:** Apply the Harbour design system to the static dashboard without changing backend/security behavior or blocking Phase 6. This is a staged implementation proposal; no live source is modified by this design artifact.

## Guardrails before implementation

- Keep static export `output: 'export'` + `trailingSlash: true`, pinned four dependencies, no Server Actions/cookies/rewrites/ISR/default image loader/middleware/Vercel-specific source, no external assets, no new dependencies.
- Keep all routes and query-string detail routes. The visual shell must not change active path resolution or route semantics.
- Keep every RLS query path, masked `v_*_masked` view, Realtime hook, `invokeDashboardFunction` write, `formatIst` call, and capability gate. CSS is not authorization.
- Do not touch SQL, Edge Functions, `src/lib/session.mjs` capability map, `.planning/phases/06-*` plans, or non-UI project tracking.
- Never display synthetic preview data in production UI. `preview.html` remains a static design artifact.
- Preserve the Phase 5 and Phase 6 work that may be in flight. Inspect current diff before each integration slice; do not overwrite concurrent edits.

## Recommended sequencing

### Slice A — Freeze a UI baseline and test inventory

1. Record a local screenshot set for `/login`, `/`, `/calls`, `/call?id=…`, `/contacts`, `/contacts?id=…`, `/tickets` at 1440px and 390px. Use fixture/synthetic data; do not include real caller PII in screenshots.
2. Run the existing 13-file Phase 5 test set from the repository’s documented zero-dependency commands, plus current Phase 6 tests available at that time. Tests are Node static/pure contracts; no `npm install` is required. The exact Phase 6 suite is the plan-generated `phase6-*-ui.test.mjs` files plus relevant pure helper tests.
3. Inventory `tests/phase5-scaffold.test.mjs` exact string and class expectations before changing JSX/CSS. Maintain a checklist of assertions around layout, Today, Calls, Contacts, Tickets, DPDP, role controls, labels, and aria attributes.

### Slice B — CSS-only foundation

1. Review `globals-redesign.css` against the current `src/app/globals.css` and use it as the full replacement/extension candidate. Copy contents into `src/app/globals.css` only after review; do not delete legacy classes or tokens.
2. Check focus, hover, disabled, warning, success, error, reduced-motion, and responsive styles in Chrome at 1440px, 1024px, 820px, and 390px. Verify no horizontal body overflow; table/board overflow stays inside its wrapper.
3. Confirm no `@import`, `url()`, external font/image, or unsupported app feature was added. CSS may use inline gradients and safe-area `env()` only as CSS layout enhancements; do not introduce runtime environment readers.
4. Run all available zero-dependency test files. At this stage no source markup should change, so all exact selectors remain valid.

### Slice C — Shell integration, coordinated with Phase 6 Plan 06-09

`06-09` changes `src/app/layout.jsx` additively to insert four always-visible links and manager/admin-only Publish/Settings links. Avoid racing that edit:

1. Do not make a competing `layout.jsx` edit while `06-09` is being executed. Coordinate/serialize the shell merge after its additive nav change has landed, or make a separate UI commit on top of it.
2. Preserve all Phase 5 nav links and strings exactly: hrefs `/`, `/calls`, `/contacts`, `/tickets`; “AI Inbound Call Dashboard”; “Signed in as”; “Times shown in IST”; “Sign out”; active route semantics; session gate, config error, sign-out handler and `/login` behavior.
3. Add shell semantics/classes around the existing contract: `<aside className="app-sidebar">`, `.app-main`, `.app-topbar`, and `.page`. Use `Link` for destinations and a real button for drawer controls. Keep Phase 6 role gating via `isManagerOrAdmin`/`canManage` exactly as planned.
4. To keep static tests green, retain current literal labels/accessibility and `DashboardSessionProvider` placement. Add a dedicated `aria-label="Primary"` and accurate `aria-current`. Test `/call?id=`→Calls and `/contacts?id=`→Contacts active state.
5. Drawer behavior requires React state in `layout.jsx`; keep `usePathname`, `useRouter`, and session logic unchanged. Add Escape handling and focus return only if correctly implemented and tested; otherwise ship a keyboard-operable drawer with clear close control before adding focus management.
6. Merge the `06-09` nav edit first, then adapt it—do not cherry-pick or copy an older layout over it.

### Slice D — Phase 5 screen refinement (one page/PR slice at a time)

For each page, preserve business logic and change only presentation markup/classes:

1. **Today:** keep data selection exactly lightweight, `buildTodayViewModel()` called once, returned section order unchanged, no `.sort()`/`.reverse()` in JSX, same `SECTION_DESCRIPTIONS`, labels, low-balance/SLA gates, Realtime call, loading/error/Retry, empty copy, and links. Add a KPI strip only by deriving counts from `view.sections`; render the existing section order.
2. **Calls:** preserve query/filter URL mapping, all ten controls, query spec, 50-row page, transfer tri-state, flags, star, charge, masked view, links, header names and viewer masking notice. A card fallback must preserve all fields and be accessible; never mask phone in React.
3. **Call detail:** preserve `useSearchParams()` in `<Suspense>`, safe transcript text nodes, recording fetch/abort/object URL cleanup, role-disabled audio state, comparison helper semantics, historical catalog version, buttons with `aria-pressed`, exact Edge Function payloads and mapped messages.
4. **Contacts:** preserve list and profile queries, masked views, `can()` gates, reset behavior on contact ID changes, note/edit/block/score-lock/erase validators/payloads, exact DPDP explanation, PII audit-reason warning and confirmation checkbox. Use a danger-zone visual treatment without replacing/removing existing warning copy.
5. **Tickets:** preserve board/list toggle `aria-pressed`, helper-produced columns/transitions, manager-only alerts query, ticket update payload allowlist, estimate close outcome + required note, and viewer/action hidden behavior. Do not introduce drag-and-drop or reassign controls.

For each slice, run its related pure/static tests, then all Phase 5 UI tests. Add no new packages. Treat a failing static assertion as a deliberate contract change requiring test review, not as “brittle test cleanup.”

### Slice E — Phase 6 screens adopt shared tokens/components

Phase 6 screens are being implemented independently. Prefer CSS support and use the exact planned interfaces; do not rewrite or relocate their pages while their plans execute.

- Catalog: `.notice-warn`, tables, confirmation badges, editor forms, import preview/errors, change history; admin/manager controls only.
- Branches: branch cards/detail list and out-of-date notice; code read-only and no invented data.
- Staff & hours: informational transfer-target card labeled as a preview; separate hours/holiday/rota forms and own save/error states.
- Publish: server preview only, explicit included/excluded reasons, confirmation checkbox, copy/manual paste/MCP steps, record applied/staging-tested/history states.
- Agent: status/version/count, switches, pause/resume confirmation, guarded release/rollback dialog with recorded target, call count, staging test, quiet-hour confirmation, safe strategy gate and audit log.
- Settings: eight named sections; per-section save; admin-only Users & roles; initial password remains password-only and cleared after submit.

If a Phase 6 component’s markup conflicts with an expected selector, add a CSS compatibility selector rather than changing query logic or backend interface. Keep each route’s role gate, “no data calls before authorized role” behavior, and error semantics.

### Slice F — QA and release checks

1. Automated: all 13 Phase 5 test files; all Phase 6 test files delivered by the time of integration; pure helper contract tests; static-export scaffold assertions. Use the repository’s zero-dependency Node commands. Do not install dependencies as part of this design track.
2. Browser visual: Chrome screenshots at desktop 1440×900, tablet 820×1024, mobile 390×844. Capture Today, Calls list, Call detail, Contacts profile, Tickets board, Catalog, Publish, Agent, Settings, Login.
3. Browser interaction: keyboard-only tab order; visible focus; drawer open/close via keyboard; no focus trap unless correct; modal/dialog focus if used; `aria-current`, `aria-pressed`, `aria-expanded`, label associations; table horizontal scroll by keyboard; mobile touch target audit.
4. Accessibility: check the token contrast table in `UI-UX-REDESIGN-SPEC.md`; run a manual screen-reader pass for nav/landmarks/headings/forms/status/errors. Verify forced-colors/high contrast remains usable.
5. Runtime: no console errors/warnings, no unexpected network requests, no horizontal body overflow, no sticky-header focus obstruction, and Realtime refresh does not unmount forms/audio. Verify viewer sees SQL-masked values and no audio; verify role-only controls and pages remain permission-correct.
6. Functional: confirm existing write buttons still invoke only existing Edge Functions; confirm no new direct Supabase `.insert/.update/.delete/.upsert/.rpc`; verify timestamps still include IST; verify no action has been added that backend does not support.
7. Release: merge CSS, shell, then page-specific changes in small commits/PRs. No backend changes are part of these slices. Do not commit design artifacts until the owner requests it.

## Suggested commit/PR slices

1. `style: add Harbour dashboard tokens and compatibility CSS` — CSS only + test/static review.
2. `style: adopt responsive operations shell` — shell markup/layout integration after 06-09; retain all Phase 5 strings, active nav and role gates.
3. `style: refine Today and calls work queues` — one small visual pass for priority summaries and calls table/filter layout.
4. `style: refine call and contact review surfaces` — details, recording/transcript, quote compare, timeline and DPDP danger zone.
5. `style: refine ticket workflow board and list` — board, alert strip, form grouping and mobile behavior.
6. `style: unify Phase 6 editor and operations screens` — only after each corresponding Phase 6 screen exists; no plan interface changes.
7. `test: add responsive and accessibility UI contracts` — static checks for added classes/ARIA plus any browser-driven tests already supported by the repo; preserve pure `.mjs` zero-dependency imports.

## Expected quality improvement

| Screen / area | Expected improvement |
|---|---|
| Shell/navigation | High: persistent workspace location, focused brand/identity, clear active/role states, deliberate mobile navigation |
| Today | High: queue ranking and “what needs action” become scannable; status semantics and priority hierarchy improve |
| Calls | High: denser, clearer table/filter grouping with better mobile containment and review cues |
| Call detail | High: separates evidence, quote trust, linked work, and staff actions; reduces the current flat-stack feeling |
| Contacts | High: profile identity, score explanation, timeline, notes, and destructive DPDP actions become distinct |
| Tickets | High: stronger board/list structure and safer form progression without changing transition rules |
| Phase 6 | High: editors, knowledge preview, deployment safety, and settings share one consistent interaction system |
| Login | Medium-high: professional, quiet, readable staff sign-in with no unsupported affordances |

## Brand inputs and risks

- **Brand name/logo:** No approved retailer name or logo was supplied. Default is neutral “Inbound operations” + abstract “N” monogram; keep existing accessible product name until approval.
- **Color preference:** Proposed deep blue (`#2457C5`) is a safe neutral operations accent. Client may prefer deep teal; if so, recalculate the entire semantic palette and contrast evidence first.
- **Mobile navigation:** Default proposal is a drawer plus Today/Calls/Contacts/Tickets bottom navigation; test against staff device usage before finalizing.
- **Potential test coupling:** `phase5-scaffold.test.mjs` intentionally checks shell strings/CSS vocabulary; preserve all or explicitly revise tests with a reason. The strongest regression risk is replacing `layout.jsx` wholesale while Phase 6 Plan 06-09 is editing it.
- **No asset fallback required:** The design is complete with CSS, text and inline SVG/system fonts; no model, external image, CDN, or font is needed.
- **No backend/security changes:** This plan does not alter privacy, RLS, authorization, reads, writes, data model, or provider behavior.

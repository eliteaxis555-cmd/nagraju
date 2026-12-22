# CallDesk — Quiet Intelligence prototype

Design-only clickable prototype built from the supplied **Complete UI/UX Design Plan v1.0** (sections 1–36). No production `src/` files were changed. All data is synthetic and no network calls are made.

## Open

Double-click `index.html` (or open in Chrome/Edge). Hash routes:

- `#/today` — Today dashboard
- `#/calls`, `#/call/C-1050` — Calls list + call details
- `#/tickets` — Tickets list/board + ticket drawer
- `#/contacts`, `#/contacts/k_ravi` — Contacts + customer profile
- `#/followups` — Follow-ups
- `#/review` — Review queue workspace
- `#/catalog` — Product catalog + edit drawer
- `#/publish` — 4-step publish workflow
- `#/branches` — Branches
- `#/agent` — AI agent overview/behaviour/versions/advanced
- `#/staff` — Staff directory, hours, holidays, transfers
- `#/billing` — Wallet/billing + top-up modal
- `#/reports` — Reports tabs (Overview/Calls/Products/Enquiries/AI quality/Costs)
- `#/settings` — Settings sections
- `#/setup` — Setup checklist
- `#/login` — Sign-in screen

## Implemented design rules

- Tokens from section 36: primary `#2456D5`, background `#F7F8FA`, white surfaces, `#E4E7EC` borders, `#171B26` headings, `#344054` body, semantic soft badges, 8px controls, 12px cards, 14px modals.
- White 236px sidebar collapsing to 68px; 64px top bar; 32px page padding; 12-column grid; 20px gap.
- Inter family stack with system fallback; tabular figures for money/counts; Telugu transcript lines use the Indic stack.
- White sidebar groups: Workspace, Intelligence, Knowledge, Management; action counts only on Tickets, Follow-ups and Review queue; agent status and account block at the bottom.
- Top bar: collapse button, global search (opens command palette; `Ctrl/Cmd + K`), wallet balance, bell drawer, account menu with role preview.
- Today: four clickable KPI cards, Needs attention tabs + five priority rows, Callbacks, Recent calls, Planned visits, Call review / Missed & transfers / Unanswered questions cards.
- Calls: list tabs, toolbar, filters drawer, applied filter chips, table with review badges; mobile cards below 768px.
- Call details: AI summary, sticky recording card, transcript with Telugu/English and search, right column call info/customer/linked ticket/billing/price verification/transfer verification/extracted info.
- Tickets: list default + board toggle, right-side detail drawer, outside-Vizag notice, resolve modal.
- Other modules follow the same card/table/form system; no gradients, no glass, no decorative animations, no colourful boxes.
- Motion limited to 120–220ms hover/drawer/modal transitions; reduced-motion respected.
- Responsive: sidebar collapses at 1279px; sidebar hidden with 5-item bottom nav below 1023px; phone layout below 768px with 44px controls and stacked rows.

## Files

- `index.html` — shell
- `styles.css` — tokens + components + responsive rules
- `app.js` — views, synthetic data, overlays, routing
- `screenshots/` — desktop 1280, mobile 390 and overlay captures

## Honest scope notes

- Design prototype only; buttons that would call providers, record real payments, release versions or change data show a simulated toast or static state.
- Phase 8 `/credit` and `/reports` production implementation is running separately; this prototype uses the design-plan terminology (Billing, Reports) and synthetic sample data.

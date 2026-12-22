i a want to e speciic verufy that design iwth thsi codes man   if anything missing add from these kay this just veriication nothing inn 2nd rehaul pla changed but if sometihing mismatched use rom thsi code  Absolutely, man. Let's do the **entire CallDesk application**, not just the dashboard.

I'm giving you a single-file HTML frontend prototype covering all the major pages of your actual software, using the premium design direction we discussed.

## What's included

| # | Page | Included |
|---|---|---|
| 01 | Overview dashboard | ✅ |
| 02 | Call history | ✅ |
| 03 | Call details and transcript | ✅ |
| 04 | Ticket management | ✅ |
| 05 | Kanban ticket board | ✅ |
| 06 | Follow-ups and callbacks | ✅ |
| 07 | Customer contacts | ✅ |
| 08 | Customer profile | ✅ |
| 09 | AI review queue | ✅ |
| 10 | Analytics and reports | ✅ |
| 11 | Product catalog | ✅ |
| 12 | Branch management | ✅ |
| 13 | AI receptionist management | ✅ |
| 14 | Staff and working hours | ✅ |
| 15 | Billing and wallet | ✅ |
| 16 | Settings | ✅ |
| 17 | Login screen | ✅ |
| 18 | Setup checklist | ✅ |
| 19 | Notifications | ✅ |
| 20 | Global search | ✅ |

### Design features

- Premium Geist typography.
- Minimal graphite and indigo palette.
- Custom dashboard composition.
- Midnight AI receptionist card.
- Interactive navigation.
- Charts and sparklines.
- Slide-over detail panels.
- Customer avatars.
- Search and filters.
- Modal forms.
- Responsive layouts.
- Compact laptop optimisation.
- Subtle animations.
- Collapsible sidebar.

**Important:** This is a frontend design prototype with sample data and simulated interactions. It does not connect to Supabase, Sarvam, Vobiz, your production wallet or your existing database. Some controls demonstrate the intended design rather than performing real operations.

---

# How to run it

1. Create a folder called `CallDesk-Preview`.
2. Create a file called `index.html`.
3. Copy the complete code below.
4. Open it in Chrome.
5. Navigate between the pages using the sidebar.

No npm installation is required. Internet access is needed for the fonts, icons and charts.

# Complete HTML — CallDesk Premium UI

<details open>
<summary><strong>PART 1 — HTML structure and complete design system</strong></summary>

Copy this first part into `index.html`. Append the remaining parts directly underneath it.

```html
<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>CallDesk — AI Business Workspace</title>

<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>

<link href="https://fonts.googleapis.com/css2?family=Geist:wght@400;450;500;550;600;650;700&family=Geist+Mono:wght@400;500&display=swap"
rel="stylesheet">

<script src="https://unpkg.com/lucide@0.468.0/dist/umd/lucide.min.js"></script>
<script src="https://cdn.jsdelivr.net/npm/chart.js@4.4.7/dist/chart.umd.min.js"></script>

<style>
:root {
  --bg:#f6f7f9;
  --surface:#ffffff;
  --soft:#fafafc;
  --text:#1c1d25;
  --secondary:#535662;
  --muted:#747783;
  --line:#e7e8ee;
  --line-soft:#f0f0f4;
  --accent:#5549d9;
  --accent-dark:#4338ca;
  --accent-soft:#f0efff;
  --midnight:#1d1e30;
  --green:#187a52;
  --green-bg:#edf8f2;
  --red:#b33d3d;
  --red-bg:#fff0ef;
  --orange:#a36a21;
  --orange-bg:#fff6e8;
  --radius:16px;
  --sidebar:218px;
  --topbar:59px;
  --shadow:0 1px 2px rgba(20,20,40,.02),
           0 3px 6px rgba(20,20,40,.012);
  --ease:cubic-bezier(.22,1,.36,1);
}

* {
  box-sizing:border-box;
  margin:0;
  padding:0;
}

body {
  font-family:'Geist',Arial,sans-serif;
  background:var(--bg);
  color:var(--text);
  font-size:14px;
  -webkit-font-smoothing:antialiased;
}

button,input,select,textarea {
  font:inherit;
}

button,a {
  -webkit-tap-highlight-color:transparent;
}

button {
  cursor:pointer;
  color:inherit;
}

button:disabled {
  opacity:.45;
  cursor:not-allowed;
}

a {
  text-decoration:none;
  color:inherit;
}

button,input,select,textarea {
  outline:none;
}

:focus-visible {
  outline:2px solid var(--accent);
  outline-offset:3px;
}

svg.lucide {
  width:17px;
  height:17px;
  stroke-width:1.7;
  flex-shrink:0;
}

::-webkit-scrollbar {
  width:6px;
  height:6px;
}

::-webkit-scrollbar-thumb {
  background:#d9dbe3;
  border-radius:10px;
}

::-webkit-scrollbar-track {
  background:transparent;
}

h1,h2,h3,h4 {
  font-weight:600;
}

h1 {
  font-size:28px;
  letter-spacing:-1.1px;
  line-height:1.25;
}

h2 {
  font-size:20px;
  letter-spacing:-.65px;
}

h3 {
  font-size:16px;
  letter-spacing:-.4px;
}

p {
  line-height:1.6;
}

small {
  font-size:12px;
}

strong {
  font-weight:550;
}

.muted {
  color:var(--muted);
  font-size:13px;
}

.secondary {
  color:var(--secondary);
}

.mono {
  font-family:'Geist Mono',monospace;
  font-size:12px;
}

.flex {
  display:flex;
  align-items:center;
  gap:10px;
}

.between {
  display:flex;
  align-items:center;
  justify-content:space-between;
  gap:14px;
}

.wrap {
  flex-wrap:wrap;
}

.stack {
  display:flex;
  flex-direction:column;
  gap:16px;
}

.grow {
  flex:1;
  min-width:0;
}

.mt {
  margin-top:18px;
}

.mb {
  margin-bottom:18px;
}

.divider {
  height:1px;
  background:var(--line);
  margin:20px 0;
}

.hidden {
  display:none!important;
}

.sidebar {
  width:var(--sidebar);
  background:#fff;
  border-right:1px solid var(--line);
  position:fixed;
  top:0;
  bottom:0;
  left:0;
  z-index:30;
  display:flex;
  flex-direction:column;
  transition:width .25s var(--ease),transform .25s var(--ease);
}

.brand {
  height:64px;
  display:flex;
  align-items:center;
  gap:10px;
  padding:0 21px;
  flex-shrink:0;
}

.logo {
  width:34px;
  height:34px;
  border-radius:10px;
  background:#24253a;
  color:#fff;
  display:grid;
  place-items:center;
  flex-shrink:0;
}

.logo svg.lucide {
  width:21px;
  height:21px;
}

.wordmark {
  font-size:20px;
  font-weight:650;
  letter-spacing:-.9px;
}

.nav {
  flex:1;
  overflow-y:auto;
  padding:0 12px 15px;
  scrollbar-width:thin;
  scrollbar-color:#e4e5eb transparent;
}

.nav-title {
  padding:19px 12px 8px;
  color:#828591;
  font-size:10.5px;
  font-weight:550;
  letter-spacing:.75px;
  text-transform:uppercase;
}

.nav-item {
  width:100%;
  height:37px;
  border:0;
  background:none;
  display:flex;
  align-items:center;
  gap:11px;
  color:#555965;
  font-size:13.5px;
  font-weight:450;
  padding:0 12px;
  border-radius:8px;
  margin-bottom:2px;
  white-space:nowrap;
  transition:150ms;
}

.nav-item:hover {
  background:#f6f6f8;
  color:#22232d;
}

.nav-item.active {
  background:var(--accent-soft);
  color:var(--accent-dark);
  font-weight:550;
}

.nav-count {
  margin-left:auto;
  background:#eff0f4;
  color:#6a6d78;
  font-size:11px;
  font-weight:550;
  padding:2px 7px;
  border-radius:6px;
}

.nav-item.active .nav-count {
  background:#e2e0ff;
  color:var(--accent);
}

.userbox {
  display:flex;
  align-items:center;
  padding:15px 17px;
  gap:10px;
  border-top:1px solid var(--line);
  flex-shrink:0;
  cursor:pointer;
}

.avatar {
  width:35px;
  height:35px;
  border-radius:50%;
  background:#eeedfc;
  color:#5f5997;
  display:grid;
  place-items:center;
  font-size:12px;
  font-weight:600;
  flex-shrink:0;
  letter-spacing:-.3px;
}

.avatar.large {
  width:62px;
  height:62px;
  font-size:20px;
}

.avatar.dark {
  background:#282a3c;
  color:white;
}

.user-name {
  font-size:13px;
  font-weight:550;
  white-space:nowrap;
}

.user-role {
  font-size:11.5px;
  color:var(--muted);
  margin-top:3px;
}

.app {
  margin-left:var(--sidebar);
  transition:margin .25s var(--ease);
}

.topbar {
  height:var(--topbar);
  position:sticky;
  top:0;
  z-index:20;
  background:#fff;
  border-bottom:1px solid var(--line);
  display:flex;
  align-items:center;
  justify-content:space-between;
  padding:0 27px;
}

.breadcrumb {
  display:flex;
  align-items:center;
  gap:12px;
  font-size:13px;
  color:#868894;
}

.breadcrumb strong {
  font-weight:500;
  color:#30323e;
}

.search-trigger {
  display:flex;
  align-items:center;
  gap:9px;
  width:265px;
  height:35px;
  padding:0 11px;
  background:#f8f8fa;
  border:1px solid #eeeef2;
  color:#818490;
  font-size:13px;
  border-radius:9px;
}

kbd {
  font-family:inherit;
  margin-left:auto;
  background:white;
  font-size:10px;
  border:1px solid #e4e5eb;
  padding:2px 6px;
  border-radius:5px;
  color:#7e8190;
}

.iconbtn {
  width:33px;
  height:33px;
  background:transparent;
  border:0;
  border-radius:8px;
  display:grid;
  place-items:center;
  color:#626572;
  flex-shrink:0;
  transition:150ms;
}

.iconbtn:hover {
  background:#f3f3f6;
}

.bell {
  position:relative;
}

.bell:after {
  content:"";
  position:absolute;
  right:6px;
  top:4px;
  width:6px;
  height:6px;
  border-radius:50%;
  background:var(--accent);
  border:2px solid white;
}

.content {
  padding:26px 30px 40px;
  max-width:1640px;
  margin:auto;
  min-height:calc(100vh - var(--topbar));
  animation:appear .25s var(--ease);
}

@keyframes appear {
  from {opacity:.4;transform:translateY(4px)}
  to {opacity:1;transform:translateY(0)}
}

.page-header {
  display:flex;
  align-items:center;
  justify-content:space-between;
  gap:18px;
  margin-bottom:23px;
}

.page-subtitle {
  font-size:13px;
  color:var(--muted);
  margin-top:5px;
  line-height:1.5;
}

.btn {
  height:37px;
  display:inline-flex;
  justify-content:center;
  align-items:center;
  gap:8px;
  border-radius:9px;
  padding:0 14px;
  border:1px solid #e0e2e9;
  background:#fff;
  font-weight:500;
  font-size:13px;
  white-space:nowrap;
  box-shadow:0 1px 2px #17182a05;
  transition:150ms;
}

.btn:hover {
  background:#f7f7fa;
  border-color:#d5d7df;
}

.btn:active {
  transform:scale(.98);
}

.btn.primary {
  background:#22232f;
  border-color:#22232f;
  color:white;
}

.btn.primary:hover {
  background:#383a4b;
}

.btn.accent {
  background:var(--accent);
  border-color:var(--accent);
  color:white;
}

.btn.danger {
  background:#fff;
  color:var(--red);
  border-color:#f1ceca;
}

.btn.small {
  height:31px;
  font-size:12px;
  border-radius:8px;
  padding:0 11px;
}

.btn svg.lucide {
  width:15px;
  height:15px;
}

.link {
  border:0;
  background:none;
  display:inline-flex;
  align-items:center;
  gap:5px;
  color:#696d7c;
  font-size:12.5px;
  font-weight:500;
  white-space:nowrap;
}

.link:hover {
  color:var(--accent);
}

.link svg.lucide {
  width:14px;
  height:14px;
}

.card {
  background:white;
  border:1px solid var(--line);
  border-radius:var(--radius);
  box-shadow:var(--shadow);
  min-width:0;
}

.panel {
  padding:22px 23px;
}

.panel-head {
  display:flex;
  align-items:center;
  justify-content:space-between;
  gap:10px;
}

.panel-title {
  display:flex;
  align-items:center;
  gap:8px;
  font-size:16px;
  font-weight:600;
  letter-spacing:-.45px;
}

.grid-main {
  display:grid;
  grid-template-columns:minmax(0,1.85fr) minmax(280px,1fr);
  gap:18px;
  margin-bottom:18px;
}

.grid2 {
  display:grid;
  grid-template-columns:repeat(2,minmax(0,1fr));
  gap:18px;
}

.grid3 {
  display:grid;
  grid-template-columns:repeat(3,minmax(0,1fr));
  gap:18px;
}

.metrics {
  display:grid;
  grid-template-columns:repeat(4,minmax(0,1fr));
  padding:21px 0;
  margin-bottom:18px;
}

.metric {
  padding:0 23px;
  min-width:0;
  border:0;
  background:none;
  text-align:left;
  cursor:pointer;
  transition:150ms;
}

.metric+.metric {
  border-left:1px solid #ececf1;
}

.metric:hover .metric-number {
  color:var(--accent);
}

.metric-label {
  display:flex;
  align-items:center;
  gap:7px;
  font-size:13px;
  color:#676a76;
  font-weight:500;
}

.metric-label svg.lucide {
  width:16px;
  height:16px;
  color:#858895;
}

.metric-data {
  display:flex;
  align-items:center;
  justify-content:space-between;
  gap:5px;
  margin:10px 0 5px;
}

.metric-number {
  font-size:35px;
  font-weight:600;
  letter-spacing:-1.7px;
  line-height:1.1;
  font-variant-numeric:tabular-nums;
  transition:150ms;
}

.metric-sub {
  color:#757986;
  font-size:12px;
  line-height:1.5;
}

.spark {
  width:77px;
  height:35px;
}

.positive {
  color:var(--green);
  font-weight:550;
}

.negative {
  color:var(--red);
}

.badge {
  display:inline-flex;
  gap:5px;
  align-items:center;
  padding:4px 8px;
  border-radius:6px;
  background:#f0f1f5;
  color:#606472;
  font-size:11.5px;
  font-weight:500;
  white-space:nowrap;
}

.badge.green {
  background:var(--green-bg);
  color:var(--green);
}

.badge.red {
  background:var(--red-bg);
  color:var(--red);
}

.badge.orange {
  background:var(--orange-bg);
  color:var(--orange);
}

.badge.indigo {
  background:var(--accent-soft);
  color:#574ab9;
}

.dot {
  width:6px;
  height:6px;
  border-radius:50%;
  background:currentColor;
  flex-shrink:0;
}

.chart-box {
  height:190px;
  position:relative;
  margin-top:15px;
}

.chart-stat {
  display:flex;
  align-items:center;
  gap:12px;
  margin-top:13px;
}

.chart-stat strong {
  font-size:27px;
  font-weight:600;
  letter-spacing:-1px;
}

.agent-card {
  border:1px solid #27283d;
  border-radius:var(--radius);
  background:#1d1e30;
  color:white;
  padding:23px;
  position:relative;
  display:flex;
  flex-direction:column;
  justify-content:space-between;
  overflow:hidden;
  gap:15px;
}

.agent-card .muted {
  color:#adb0c6;
}

.agent-card .iconbtn {
  color:#c1c3d8;
}

.agent-card .iconbtn:hover {
  background:#ffffff12;
}

.agent-status {
  display:inline-flex;
  align-items:center;
  gap:7px;
  padding:6px 10px;
  background:#ffffff0c;
  border:1px solid #ffffff10;
  border-radius:20px;
  color:#d0e1db;
  font-size:11.5px;
  margin-top:13px;
}

.agent-status .dot {
  background:#81d5ac;
}

.wave {
  height:62px;
  display:flex;
  align-items:center;
  justify-content:space-between;
  gap:3px;
}

.wave span {
  background:#b2b3de;
  border-radius:5px;
  flex:1;
  max-width:4px;
}

.agent-info {
  border-bottom:1px solid #ffffff16;
  padding-bottom:16px;
  font-size:12px;
  color:#b8bad0;
}

.balance {
  font-size:27px;
  font-weight:550;
  letter-spacing:-.9px;
  margin-top:4px;
}

.tabs {
  display:flex;
  align-items:center;
  gap:24px;
  overflow:auto;
  border-bottom:1px solid var(--line);
  margin-top:15px;
}

.tab {
  display:flex;
  align-items:center;
  gap:6px;
  padding:9px 0 13px;
  background:none;
  border:0;
  color:#797c89;
  font-size:13px;
  font-weight:450;
  white-space:nowrap;
  position:relative;
}

.tab.active {
  color:#262833;
  font-weight:550;
}

.tab.active:after {
  content:"";
  height:2px;
  background:#282936;
  border-radius:5px;
  position:absolute;
  left:0;
  right:0;
  bottom:0;
}

.list-row {
  display:flex;
  align-items:center;
  gap:12px;
  padding:16px 0;
  border-bottom:1px solid var(--line-soft);
}

.list-row:last-child {
  border-bottom:0;
  padding-bottom:0;
}

.clickable {
  cursor:pointer;
  transition:background .15s;
}

.clickable:hover {
  background:#fafafd;
}

.row-title {
  font-size:13.5px;
  font-weight:550;
  letter-spacing:-.15px;
  line-height:1.4;
}

.row-sub {
  color:var(--muted);
  font-size:12.5px;
  margin-top:4px;
  line-height:1.4;
}

.row-meta {
  text-align:right;
  flex-shrink:0;
}

.row-time {
  display:block;
  color:#868996;
  font-size:11.5px;
  margin-top:5px;
}

.timeline {
  margin-top:23px;
}

.event {
  display:grid;
  grid-template-columns:61px 16px 1fr;
  gap:10px;
  min-height:79px;
}

.event:last-child {
  min-height:48px;
}

.event-time {
  color:#767987;
  font-size:12px;
  padding-top:2px;
  font-weight:500;
}

.event-line {
  position:relative;
}

.event-line:after {
  content:"";
  position:absolute;
  width:1px;
  background:#e4e5ec;
  left:5px;
  top:14px;
  bottom:-3px;
}

.event:last-child .event-line:after {
  display:none;
}

.event-dot {
  width:11px;
  height:11px;
  border:2px solid #8177dd;
  border-radius:50%;
  margin-top:4px;
  background:white;
}

.event-dot.neutral {
  border-color:#afb3c2;
}

.table-card {
  overflow:hidden;
}

.table-head {
  padding:20px 23px;
}

.table-scroll {
  overflow:auto;
}

table {
  width:100%;
  border-collapse:collapse;
  text-align:left;
  white-space:nowrap;
}

th {
  padding:13px 21px;
  font-size:12px;
  background:#fafafc;
  border-top:1px solid #eeeef3;
  border-bottom:1px solid #eeeef3;
  color:#797d8b;
  font-weight:500;
}

td {
  padding:15px 21px;
  font-size:13px;
  color:#525563;
  border-bottom:1px solid #f0f0f4;
  vertical-align:middle;
}

tr:last-child td {
  border-bottom:0;
}

tbody tr {
  transition:.15s;
}

tbody tr:hover {
  background:#fafafd;
}

td strong {
  color:#252733;
}

td small {
  display:block;
  color:#848795;
  font-size:11.5px;
  margin-top:3px;
}

.table-foot {
  border-top:1px solid var(--line-soft);
  padding:15px 21px;
  display:flex;
  justify-content:space-between;
  align-items:center;
  gap:12px;
  color:var(--muted);
  font-size:12px;
}

.toolbar {
  display:flex;
  align-items:center;
  justify-content:space-between;
  flex-wrap:wrap;
  gap:12px;
  margin-bottom:18px;
}

.input-wrap {
  border:1px solid #e0e2e9;
  border-radius:9px;
  height:38px;
  display:flex;
  align-items:center;
  gap:8px;
  padding:0 12px;
  background:#fff;
  color:#878996;
  min-width:230px;
}

.input-wrap input {
  border:0;
  background:transparent;
  width:100%;
  min-width:0;
  font-size:13px;
}

.input-wrap:focus-within {
  border-color:var(--accent);
  box-shadow:0 0 0 3px #5549d912;
}

input.field,
select.field,
textarea.field {
  width:100%;
  min-height:40px;
  border:1px solid #dfe1e8;
  border-radius:9px;
  padding:10px 12px;
  background:white;
  color:var(--text);
  font-size:13px;
}

input.field:focus,
select.field:focus,
textarea.field:focus {
  border-color:var(--accent);
  box-shadow:0 0 0 3px #5549d912;
}

textarea.field {
  resize:vertical;
  min-height:100px;
}

.form-group {
  display:flex;
  flex-direction:column;
  gap:7px;
}

.form-group label {
  font-size:13px;
  font-weight:500;
}

.form-grid {
  display:grid;
  grid-template-columns:1fr 1fr;
  gap:16px;
}

.segment {
  display:flex;
  background:#eceef3;
  border-radius:9px;
  padding:3px;
  gap:3px;
}

.segment button {
  border:0;
  background:transparent;
  border-radius:7px;
  display:flex;
  align-items:center;
  gap:6px;
  padding:7px 12px;
  color:#777a87;
  font-size:12.5px;
}

.segment button.active {
  background:#fff;
  color:#262834;
  box-shadow:0 1px 3px #18182a0b;
}

.board {
  display:grid;
  grid-template-columns:repeat(5,minmax(245px,1fr));
  gap:14px;
  overflow:auto;
  padding-bottom:15px;
}

.board-col {
  background:#eeeff3;
  border-radius:14px;
  padding:12px;
  min-height:440px;
}

.board-title {
  display:flex;
  align-items:center;
  gap:8px;
  padding:5px 4px 15px;
  font-size:13px;
  font-weight:550;
}

.board-ticket {
  background:white;
  border:1px solid #e7e8ee;
  border-radius:12px;
  padding:16px;
  margin-bottom:11px;
  box-shadow:var(--shadow);
  cursor:pointer;
  transition:.2s;
}

.board-ticket:hover {
  border-color:#c8c5e8;
  transform:translateY(-2px);
}

.board-ticket h4 {
  font-size:14px;
  margin-top:13px;
  margin-bottom:7px;
  line-height:1.5;
  font-weight:550;
}

.progress {
  height:6px;
  background:#eceef3;
  border-radius:10px;
  overflow:hidden;
}

.progress span {
  display:block;
  height:100%;
  background:#6b60d9;
  border-radius:inherit;
}

.icon-box {
  width:40px;
  height:40px;
  background:#f3f3f7;
  border:1px solid #ededf2;
  border-radius:11px;
  display:grid;
  place-items:center;
  color:#646779;
  flex-shrink:0;
}

.icon-box.indigo {
  background:#f0efff;
  color:#6559c9;
  border-color:#e9e7fc;
}

.info-row {
  display:flex;
  justify-content:space-between;
  align-items:center;
  gap:18px;
  padding:13px 0;
  border-bottom:1px solid var(--line-soft);
  font-size:13px;
}

.info-row:last-child {
  border-bottom:0;
}

.info-row>span:first-child {
  color:var(--muted);
}

.info-row>strong {
  text-align:right;
  overflow-wrap:anywhere;
}

.notice {
  display:flex;
  gap:12px;
  align-items:flex-start;
  background:#f1f1fc;
  color:#575195;
  border:1px solid #e6e5f8;
  padding:15px 17px;
  border-radius:12px;
  font-size:13px;
  line-height:1.6;
  margin-bottom:18px;
}

.notice.warning {
  background:#fffbf2;
  border-color:#f5e8d0;
  color:#946625;
}

.notice svg {
  margin-top:2px;
}

.toggle {
  width:37px;
  height:22px;
  background:#dfe1e8;
  border:0;
  border-radius:20px;
  padding:3px;
  position:relative;
  transition:.2s;
  flex-shrink:0;
}

.toggle:after {
  content:"";
  display:block;
  width:16px;
  height:16px;
  border-radius:50%;
  background:#fff;
  box-shadow:0 1px 3px #0002;
  transition:.2s;
}

.toggle.on {
  background:#6257d7;
}

.toggle.on:after {
  transform:translateX(15px);
}

.settings-layout {
  display:grid;
  grid-template-columns:220px minmax(0,1fr);
  gap:23px;
}

.settings-nav {
  display:flex;
  flex-direction:column;
  gap:4px;
}

.setting-link {
  border:0;
  background:none;
  text-align:left;
  color:#686b78;
  font-size:13.5px;
  border-radius:9px;
  padding:11px 13px;
}

.setting-link.active {
  background:#eaeaf2;
  color:#272936;
  font-weight:550;
}

.setting-link:hover {
  background:#eeeeF4;
}

.conversation {
  display:flex;
  flex-direction:column;
  gap:24px;
  margin-top:23px;
}

.message {
  display:flex;
  align-items:flex-start;
  gap:13px;
}

.message-body {
  max-width:85%;
  font-size:14px;
  line-height:1.75;
  color:#444754;
}

.message-body strong {
  display:block;
  margin-bottom:5px;
  font-size:13px;
  color:#292b38;
}

.ai-summary {
  background:#f7f7fc;
  border:1px solid #edecf6;
  border-radius:13px;
  padding:19px;
  line-height:1.75;
  font-size:14px;
  color:#4d5062;
}

.audio {
  display:flex;
  align-items:center;
  gap:16px;
  padding:18px;
  border-radius:14px;
  background:#f7f7fa;
}

.audio .wave {
  height:44px;
  flex:1;
}

.audio .wave span {
  background:#7775aa;
}

.play {
  width:42px;
  height:42px;
  border-radius:50%;
  border:0;
  background:#2c2e42;
  color:white;
  display:grid;
  place-items:center;
}

.overlay {
  position:fixed;
  inset:0;
  background:#16172c42;
  z-index:80;
  opacity:0;
  visibility:hidden;
  transition:opacity .2s,visibility .2s;
}

.overlay.open {
  opacity:1;
  visibility:visible;
}

.drawer {
  position:fixed;
  top:0;
  right:0;
  bottom:0;
  width:min(540px,100%);
  background:white;
  z-index:90;
  transform:translateX(105%);
  transition:transform .3s var(--ease);
  display:flex;
  flex-direction:column;
  box-shadow:-12px 0 50px #16172c12;
}

.drawer.open {
  transform:translateX(0);
}

.drawer-head {
  padding:20px 24px;
  border-bottom:1px solid var(--line);
  display:flex;
  align-items:center;
  justify-content:space-between;
}

.drawer-body {
  padding:24px;
  overflow:auto;
  flex:1;
}

.modal {
  width:min(500px,calc(100% - 32px));
  max-height:90vh;
  overflow:auto;
  background:white;
  border:1px solid var(--line);
  box-shadow:0 22px 70px #15162c20;
  border-radius:19px;
  position:fixed;
  top:50%;
  left:50%;
  transform:translate(-50%,-47%) scale(.98);
  z-index:95;
  opacity:0;
  visibility:hidden;
  transition:.22s var(--ease);
}

.modal.open {
  opacity:1;
  visibility:visible;
  transform:translate(-50%,-50%) scale(1);
}

.modal-body {
  padding:23px;
}

.modal-foot {
  display:flex;
  gap:10px;
  justify-content:flex-end;
  border-top:1px solid var(--line);
  padding:17px 23px;
}

.toast {
  position:fixed;
  z-index:120;
  bottom:24px;
  left:50%;
  transform:translate(-50%,15px);
  background:#252739;
  color:#fff;
  padding:13px 19px;
  border-radius:11px;
  font-size:13px;
  box-shadow:0 10px 30px #17182c20;
  opacity:0;
  visibility:hidden;
  transition:.25s;
  max-width:90%;
}

.toast.open {
  transform:translate(-50%,0);
  opacity:1;
  visibility:visible;
}

.empty {
  min-height:180px;
  display:flex;
  align-items:center;
  justify-content:center;
  flex-direction:column;
  text-align:center;
  gap:10px;
  color:var(--muted);
  padding:26px;
}

.empty h3 {
  color:var(--text);
}

.login-layout {
  min-height:100vh;
  display:grid;
  grid-template-columns:1fr 1fr;
  background:white;
}

.login-visual {
  background:#1d1e30;
  color:white;
  display:flex;
  flex-direction:column;
  justify-content:space-between;
  padding:55px;
  position:relative;
  overflow:hidden;
}

.login-visual h1 {
  font-size:50px;
  line-height:1.18;
  letter-spacing:-2px;
  max-width:500px;
}

.login-visual p {
  color:#b5b8cf;
  margin-top:20px;
  max-width:420px;
  font-size:16px;
}

.login-form {
  display:grid;
  place-items:center;
  padding:32px;
}

.login-inner {
  width:min(100%,370px);
}

.login-inner h1 {
  font-size:31px;
}

.login-inner .btn {
  width:100%;
  height:44px;
}

.login-mode .sidebar,
.login-mode .topbar {
  display:none;
}

.login-mode .app {
  margin-left:0;
}

.login-mode .content {
  padding:0;
  max-width:none;
}

.demo-tag {
  font-size:10px;
  font-weight:500;
  color:#777a89;
  background:#f3f3f6;
  border:1px solid #ededf2;
  padding:4px 7px;
  border-radius:5px;
}

body.compact {
  --sidebar:68px;
}

body.compact .nav-title,
body.compact .nav-item span,
body.compact .wordmark,
body.compact .userbox .grow,
body.compact .userbox>svg {
  display:none;
}

body.compact .nav-item {
  justify-content:center;
  padding:0;
  margin-bottom:7px;
}

body.compact .brand {
  justify-content:center;
  padding:0;
}

body.compact .userbox {
  justify-content:center;
  padding:15px 0;
}

.mobile-only {
  display:none;
}

@media(max-height:800px) and (min-width:901px){
  :root {--topbar:56px}
  .brand {height:57px}
  .nav-title {padding:12px 12px 6px}
  .nav-item {height:34px;margin-bottom:1px}
  .userbox {padding:12px 17px}
}

@media(max-width:1400px){
  .content {padding:23px 25px 34px}
  .panel {padding:20px}
  .metrics {padding:19px 0;margin-bottom:16px}
  .metric {padding:0 19px}
  .metric-number {font-size:33px}
  .grid-main,.grid2,.grid3 {gap:16px}
  .grid-main {margin-bottom:16px}
  .spark {width:65px}
  .chart-box {height:165px}
  .agent-card {padding:21px}
}

@media(max-width:1150px){
  .spark {display:none}
  .metric-label {font-size:12px}
  .metric {padding:0 15px}
  .grid-main{
    grid-template-columns:minmax(0,1.65fr) minmax(255px,1fr)
  }
  .grid3 {grid-template-columns:repeat(2,minmax(0,1fr))}
}

@media(max-width:900px){
  :root {--sidebar:0px}
  .sidebar {
    width:230px;
    transform:translateX(-100%);
  }
  .sidebar.mobile-open {
    transform:translateX(0);
    box-shadow:10px 0 50px #17182a25;
  }
  .app {margin-left:0!important}
  .grid-main {grid-template-columns:1fr}
  .settings-layout {grid-template-columns:1fr}
  .settings-nav {flex-direction:row;overflow:auto}
  .setting-link {white-space:nowrap}
  .search-trigger {width:200px}
  .content {padding:22px}
  .login-layout {grid-template-columns:1fr}
  .login-visual {display:none}
  .mobile-only {display:flex}
}

@media(max-width:650px){
  .content {padding:19px 15px 35px}
  .topbar {padding:0 15px}
  .page-header {align-items:flex-start;flex-wrap:wrap}
  h1 {font-size:25px}
  .page-header .flex {flex-wrap:wrap}
  .metrics {
    grid-template-columns:repeat(2,minmax(0,1fr));
    row-gap:25px;
  }
  .metric:nth-child(3) {border-left:0}
  .metric-number {font-size:30px}
  .metric-sub {font-size:11.5px}
  .grid2,.grid3,.form-grid {grid-template-columns:1fr}
  .breadcrumb span,.search-trigger span,.search-trigger kbd,
  .demo-tag {display:none}
  .search-trigger {
    width:34px;
    background:none;
    border:0;
    padding:0;
    justify-content:center;
  }
  .panel {padding:17px}
  .agent-card {min-height:280px}
  .table-head {padding:17px}
  th,td {padding:14px 16px}
  .toolbar .input-wrap {width:100%}
  .input-wrap {min-width:0}
  .chart-box {height:190px}
  .tabs {gap:19px}
  .list-row {gap:9px}
  .row-title {font-size:13px}
  .row-sub {font-size:12px}
  .drawer-body {padding:18px}
  .btn {min-height:39px}
  .login-form {padding:24px}
}

@media(prefers-reduced-motion:reduce){
  * {
    animation:none!important;
    transition:none!important;
  }
}
</style>
</head>

<body>

<aside class="sidebar" id="sidebar">

  <div class="brand">
    <div class="logo">
      <i data-lucide="audio-lines"></i>
    </div>
    <div class="wordmark">CallDesk</div>
  </div>

  <nav class="nav" id="navigation"></nav>

  <div class="userbox" onclick="profileMenu()">
    <div class="avatar dark">AK</div>
    <div class="grow">
      <div class="user-name">Arun Kumar</div>
      <div class="user-role">Administrator</div>
    </div>
    <i data-lucide="chevrons-up-down"></i>
  </div>

</aside>

<main class="app">

  <header class="topbar">

    <div class="flex">
      <button class="iconbtn" onclick="toggleSidebar()"
        aria-label="Toggle navigation">
        <i data-lucide="panel-left"></i>
      </button>

      <div class="breadcrumb">
        <span>Workspace</span>
        <span style="color:#c4c6d0">/</span>
        <strong id="breadcrumb">Overview</strong>
      </div>
    </div>

    <div class="flex">

      <span class="demo-tag">Design preview</span>

      <button class="search-trigger" onclick="globalSearch()">
        <i data-lucide="search"></i>
        <span>Search anything...</span>
        <kbd>Ctrl K</kbd>
      </button>

      <button class="iconbtn bell" onclick="notifications()"
        aria-label="Notifications">
        <i data-lucide="bell"></i>
      </button>

      <button class="avatar" style="border:0"
        onclick="profileMenu()">AK</button>

    </div>

  </header>

  <div class="content" id="content"></div>

</main>

<div class="overlay" id="overlay" onclick="closePanels()"></div>

<aside class="drawer" id="drawer"
  role="dialog" aria-modal="true" aria-label="Details">
</aside>

<section class="modal" id="modal"
  role="dialog" aria-modal="true" aria-label="Form">
</section>

<div class="toast" id="toast" role="status"></div>
```

</details>

---

# PART 2 — Navigation, data and reusable UI components

Append directly underneath Part 1.

<details open>
<summary><strong>Complete application engine and sample data</strong></summary>

```html
<script>
const $ = id => document.getElementById(id);

const icon = name => `<i data-lucide="${name}"></i>`;

const esc = value => String(value ?? "")
  .replaceAll("&","&amp;")
  .replaceAll("<","&lt;")
  .replaceAll(">","&gt;")
  .replaceAll('"',"&quot;")
  .replaceAll("'","&#39;");

const routes = [
  {
    title:"Workspace",
    items:[
      ["overview","Overview","layout-dashboard"],
      ["calls","Calls","phone"],
      ["tickets","Tickets","ticket",8],
      ["followups","Follow-ups","calendar-clock",3],
      ["contacts","Contacts","users"]
    ]
  },
  {
    title:"Insights",
    items:[
      ["review","Review queue","list-checks",2],
      ["analytics","Analytics","chart-no-axes-combined"]
    ]
  },
  {
    title:"Knowledge",
    items:[
      ["catalog","Product catalog","package"],
      ["branches","Branches","store"]
    ]
  },
  {
    title:"Management",
    items:[
      ["agent","AI agent","audio-lines"],
      ["staff","Staff & hours","contact-round"],
      ["billing","Billing","wallet"],
      ["settings","Settings","settings-2"]
    ]
  }
];

const contacts = [
  {
    name:"Ravi Kumar",phone:"•••• 1024",score:85,
    location:"Madhurawada",calls:5,
    interest:"House construction",status:"Hot"
  },
  {
    name:"Suresh Rao",phone:"•••• 6142",score:72,
    location:"Gajuwaka",calls:3,
    interest:"Lighting",status:"Hot"
  },
  {
    name:"Anil Madhav",phone:"•••• 4821",score:55,
    location:"Vizag",calls:2,
    interest:"Finolex wires",status:"Warm"
  },
  {
    name:"Priya Reddy",phone:"•••• 9045",score:90,
    location:"MVP Colony",calls:6,
    interest:"Switches",status:"Hot"
  },
  {
    name:"Venkat Rao",phone:"•••• 7412",score:45,
    location:"Anakapalle",calls:2,
    interest:"Sanitary products",status:"Warm"
  },
  {
    name:"Lakshmi Devi",phone:"•••• 3120",score:25,
    location:"Vizag",calls:1,
    interest:"Branch information",status:"Cold"
  },
  {
    name:"Kiran Kumar",phone:"•••• 2745",score:68,
    location:"NAD",calls:4,
    interest:"Lighting",status:"Warm"
  },
  {
    name:"Deepak Sharma",phone:"•••• 8294",score:80,
    location:"Vizag",calls:3,
    interest:"Electrical estimate",status:"Hot"
  }
];

const calls = [
  [0,"House construction","Ticket created","03:24","10:42 AM","Inbound","Telugu"],
  [1,"Branch information","Answered","01:18","10:28 AM","Inbound","English"],
  [2,"Product enquiry","Callback requested","02:46","10:12 AM","Inbound","Telugu"],
  [3,"Price enquiry","Answered","03:15","09:58 AM","Inbound","English"],
  [4,"Customer complaint","Transferred","04:12","09:45 AM","Inbound","Telugu"],
  [5,"Branch information","Answered","00:57","09:28 AM","Inbound","Telugu"],
  [6,"Lighting enquiry","Visit planned","02:38","09:12 AM","Inbound","English"],
  [7,"Estimate follow-up","Message taken","01:49","08:56 AM","Outbound","English"]
];

const tickets = [
  {
    id:"T-0048",contact:4,
    title:"Product delivery complaint",
    priority:"Urgent",status:"Open",
    type:"Complaint",time:"12 min ago",owner:"Arun Kumar"
  },
  {
    id:"T-0047",contact:0,
    title:"House wiring estimate",
    priority:"High",status:"In progress",
    type:"Estimate",time:"24 min ago",owner:"Sana"
  },
  {
    id:"T-0046",contact:2,
    title:"Finolex Silver availability",
    priority:"Normal",status:"Open",
    type:"Product",time:"42 min ago",owner:"Unassigned"
  },
  {
    id:"T-0045",contact:3,
    title:"Switchboard quotation",
    priority:"High",status:"Waiting customer",
    type:"Estimate",time:"1 hour ago",owner:"Arun Kumar"
  },
  {
    id:"T-0044",contact:1,
    title:"Lighting product details",
    priority:"Normal",status:"In progress",
    type:"Product",time:"2 hours ago",owner:"Sana"
  },
  {
    id:"T-0043",contact:6,
    title:"Request for callback",
    priority:"Normal",status:"Open",
    type:"Callback",time:"3 hours ago",owner:"Unassigned"
  },
  {
    id:"T-0042",contact:7,
    title:"Electrical goods estimate",
    priority:"High",status:"Resolved",
    type:"Estimate",time:"Yesterday",owner:"Arun Kumar"
  },
  {
    id:"T-0041",contact:5,
    title:"Branch contact verification",
    priority:"Low",status:"Closed",
    type:"Product",time:"Yesterday",owner:"Sana"
  }
];

const followups = [
  [0,"10:30 AM","House wiring estimate","Due now","Callback"],
  [1,"11:30 AM","Lighting branch","Scheduled","Visit"],
  [2,"02:30 PM","Finolex Silver enquiry","Scheduled","Callback"],
  [3,"04:00 PM","Switch price confirmation","Scheduled","Callback"],
  [4,"Not set","Customer complaint","Needs a time","Callback"],
  [6,"Tomorrow","Lighting enquiry","Scheduled","Callback"]
];

const products = [
  ["Finolex","Gold","Wires","—","90 / 180 / 300 m","Needs confirmation"],
  ["Finolex","Silver","Wires","—","On request","Needs confirmation"],
  ["Polycab","Etira","Wires","—","90 / 180 m","Needs confirmation"],
  ["Polycab","Optima","Wires","—","90 / 180 m","Needs confirmation"],
  ["Polycab","Suprema","Wires","—","90 / 180 m","Needs confirmation"],
  ["Polycab","Greenplus","Wires","—","90 / 180 m","Needs confirmation"],
  ["Legrand","Allzy","Switches","₹23","Unit pending","Needs confirmation"],
  ["Legrand","Mylinc","Switches","₹36","Unit pending","Needs confirmation"],
  ["Legrand","Lyncus","Switches","₹40","Unit pending","Needs confirmation"],
  ["Legrand","Myrius","Switches","₹65","Unit pending","Needs confirmation"],
  ["Legrand","Arteor","Switches","₹85","Unit pending","Needs confirmation"],
  ["Anchor","Penta Zen","Switches","₹27","Unit pending","Needs confirmation"],
  ["Anchor","Roma Urban","Switches","₹50","Unit pending","Needs confirmation"],
  ["Anchor","Ziva","Switches","₹16","Unit pending","Needs confirmation"],
  ["Schneider","Livia","Switches","₹40","Unit pending","Needs confirmation"],
  ["Schneider","Unica Pure","Switches","₹105","Unit pending","Needs confirmation"],
  ["Schneider","Zencelo","Switches","~₹220","Unit pending","Needs confirmation"]
];

const branches = [
  {
    name:"Head office",icon:"building-2",
    products:"Electrical goods",
    address:"1 Town, Main Road — exact address pending"
  },
  {
    name:"Lighting branch",icon:"lightbulb",
    products:"Lighting and fixtures",
    address:"Opposite head office — confirmation pending"
  },
  {
    name:"Sanitary & plumbing",icon:"droplets",
    products:"Sanitary, plumbing, fans and appliances",
    address:"Location pending confirmation"
  },
  {
    name:"Jaguar exclusive store",icon:"store",
    products:"Exclusive sanitary products",
    address:"Beside HDFC Bank — confirmation pending"
  }
];

const staff = [
  ["Arun Kumar","Administrator","Head office","Active"],
  ["Sana Reddy","Manager","Lighting branch","Active"],
  ["Vikram Rao","Agent","Head office","Active"],
  ["Nisha Kumar","Agent","Sanitary & plumbing","Active"],
  ["Harish Babu","Viewer","All locations","Invited"]
];

let current = "overview";
let boardMode = false;
let chartInstances = [];
let toastTimer;
let lastFocus;

function refreshIcons(){
  if(window.lucide) lucide.createIcons();
}

function avatar(name,index=0,size=""){
  const initials = String(name).split(" ")
    .map(s=>s[0]).join("").slice(0,2).toUpperCase();

  const colors = [
    ["#eeeefb","#5d5894"],
    ["#e8f1ec","#527660"],
    ["#f5ece8","#96685a"],
    ["#e9eff9","#526d95"],
    ["#f4edf7","#846293"]
  ];

  const c = colors[index%colors.length];

  return `<div class="avatar ${size}"
    style="background:${c[0]};color:${c[1]}">
    ${esc(initials)}
  </div>`;
}

function person(index){
  const c = contacts[index];

  return `
    <div class="flex">
      ${avatar(c.name,index)}
      <div>
        <strong>${esc(c.name)}</strong>
        <small>${esc(c.phone)}</small>
      </div>
    </div>`;
}

function badge(text){
  let color = "";

  if(["Active","Answered","Resolved","Completed",
    "Published","Won"].includes(text)) color="green";

  if(["Urgent","Missed","Complaint",
    "Due now","Failed"].includes(text)) color="red";

  if(["High","Waiting customer","Needs confirmation",
    "Needs a time","Callback requested","Warm"].includes(text))
    color="orange";

  if(["In progress","Ticket created","Hot",
    "Visit planned","Scheduled"].includes(text))
    color="indigo";

  return `<span class="badge ${color}">${esc(text)}</span>`;
}

function btn(text,ico="",action="preview()",type=""){
  return `<button class="btn ${type}" onclick="${action}">
    ${ico?icon(ico):""}${esc(text)}
  </button>`;
}

function link(text,action){
  return `<button class="link" onclick="${action}">
    ${esc(text)} ${icon("arrow-up-right")}
  </button>`;
}

function pageHead(title,subtitle,actions=""){
  return `
  <div class="page-header">
    <div>
      <h1>${esc(title)}</h1>
      <div class="page-subtitle">${esc(subtitle)}</div>
    </div>
    <div class="flex wrap">${actions}</div>
  </div>`;
}

function panelHead(title,actions=""){
  return `
  <div class="panel-head">
    <div class="panel-title">${title}</div>
    ${actions}
  </div>`;
}

function info(label,value){
  return `<div class="info-row">
    <span>${esc(label)}</span>
    <strong>${value}</strong>
  </div>`;
}

function notice(text,type=""){
  return `<div class="notice ${type}">
    ${icon(type==="warning"?"circle-alert":"info")}
    <div>${text}</div>
  </div>`;
}

function empty(title,description){
  return `
  <div class="empty">
    <div class="icon-box">${icon("inbox")}</div>
    <h3>${title}</h3>
    <p>${description}</p>
  </div>`;
}

function wave(){
  const heights=[
    6,10,7,14,18,10,9,17,27,32,20,14,20,36,47,
    29,18,34,45,22,12,19,33,25,12,19,30,44,52,
    35,22,14,25,37,26,15,23,14,10,18,11,7,10,5
  ];

  return `<div class="wave" aria-hidden="true">${
    heights.map((h,i)=>`
      <span style="height:${h}px;
      opacity:${.35+.55*Math.sin(Math.PI*i/heights.length)}">
      </span>`).join("")
  }</div>`;
}

function spark(color="#796ce1"){
  return `
  <svg class="spark" viewBox="0 0 90 38">
    <path d="M1 30 L10 23 L18 27 L27 15 L36 20
      L45 10 L54 17 L63 9 L72 13 L80 5 L89 8"
      fill="none" stroke="${color}" stroke-width="1.9"
      stroke-linecap="round" stroke-linejoin="round"/>
  </svg>`;
}

function metrics(items){
  return `<div class="card metrics">${
    items.map((m,i)=>`
      <button class="metric" onclick="go('${m[4]||current}')">
        <div class="metric-label">${icon(m[0])}${m[1]}</div>
        <div class="metric-data">
          <div class="metric-number">${m[2]}</div>
          ${m[5]?spark(i===0?"#7568de":"#a6a8bd"):""}
        </div>
        <div class="metric-sub">${m[3]}</div>
      </button>`).join("")
  }</div>`;
}

function table(headers,rows,title="",id="dataRows"){
  return `
  <section class="card table-card">
    ${title?`<div class="table-head">${panelHead(title)}</div>`:""}
    <div class="table-scroll">
      <table>
        <thead>
          <tr>${headers.map(h=>`<th>${h}</th>`).join("")}</tr>
        </thead>
        <tbody id="${id}">${rows.join("")}</tbody>
      </table>
    </div>
    <div class="table-foot">
      <span id="${id}Count">${rows.length} sample records</span>
      <div class="flex">
        <button class="iconbtn" disabled>${icon("chevron-left")}</button>
        <span>1</span>
        <button class="iconbtn" disabled>${icon("chevron-right")}</button>
      </div>
    </div>
  </section>`;
}

function toolbar(placeholder,actions=""){
  return `
  <div class="toolbar">
    <div class="input-wrap">
      ${icon("search")}
      <input placeholder="${esc(placeholder)}"
        oninput="filterTable(this.value)">
    </div>
    <div class="flex wrap">
      ${actions}
    </div>
  </div>`;
}

function filterTable(value,id="dataRows"){
  const body=$(id);
  if(!body)return;

  let n=0;

  [...body.rows].forEach(row=>{
    const show=row.innerText.toLowerCase()
      .includes(value.toLowerCase());

    row.hidden=!show;
    if(show)n++;
  });

  const count=$(id+"Count");
  if(count)count.textContent=n+" matching records";
}

function tabBar(items,fn,selected=0){
  return `<div class="tabs">${
    items.map((item,i)=>`
    <button class="tab ${i===selected?"active":""}"
      onclick="selectTab(this);${fn}(${i})">
      ${esc(item)}
    </button>`).join("")
  }</div>`;
}

function selectTab(el){
  el.parentElement.querySelectorAll(".tab")
    .forEach(t=>t.classList.remove("active"));
  el.classList.add("active");
}

function formField(label,placeholder="",type="text",value=""){
  return `
    <div class="form-group">
      <label>${esc(label)}</label>
      <input class="field" type="${type}"
        aria-label="${esc(label)}"
        placeholder="${esc(placeholder)}"
        value="${esc(value)}">
    </div>`;
}

function selectField(label,values){
  return `
  <div class="form-group">
    <label>${esc(label)}</label>
    <select class="field" aria-label="${esc(label)}">
      ${values.map(v=>`<option>${esc(v)}</option>`).join("")}
    </select>
  </div>`;
}

function toggle(label,description,on=false){
  return `
  <div class="list-row">
    <div class="grow">
      <div class="row-title">${esc(label)}</div>
      <div class="row-sub">${esc(description)}</div>
    </div>
    <button role="switch" aria-label="${esc(label)}"
      aria-checked="${on}"
      class="toggle ${on?"on":""}"
      onclick="this.classList.toggle('on');
      this.setAttribute('aria-checked',this.classList.contains('on'));
      toast('Preview preference changed')"></button>
  </div>`;
}

function toast(text){
  clearTimeout(toastTimer);
  $("toast").textContent=text;
  $("toast").classList.add("open");
  toastTimer=setTimeout(()=>$("toast").classList.remove("open"),2800);
}

function preview(){
  toast("Design preview — no production changes made");
}

function closePanels(){
  $("overlay").classList.remove("open");
  $("drawer").classList.remove("open");
  $("modal").classList.remove("open");
  document.body.style.overflow="";
  if(lastFocus && lastFocus.isConnected)lastFocus.focus();
}

function openDrawer(title,body){
  lastFocus=document.activeElement;
  $("modal").classList.remove("open");

  $("drawer").innerHTML=`
    <div class="drawer-head">
      <h2>${esc(title)}</h2>
      <button class="iconbtn" onclick="closePanels()"
        aria-label="Close">${icon("x")}</button>
    </div>
    <div class="drawer-body">${body}</div>`;

  $("overlay").classList.add("open");
  $("drawer").classList.add("open");
  document.body.style.overflow="hidden";
  refreshIcons();
  $("drawer").querySelector("button").focus();
}

function openModal(title,body,saveText="Save changes",
  action="savePreview()"){
  lastFocus=document.activeElement;
  $("drawer").classList.remove("open");

  $("modal").innerHTML=`
    <div class="drawer-head">
      <h2>${esc(title)}</h2>
      <button class="iconbtn" onclick="closePanels()"
        aria-label="Close">${icon("x")}</button>
    </div>
    <div class="modal-body">${body}</div>
    <div class="modal-foot">
      ${btn("Cancel","","closePanels()")}
      ${saveText?btn(saveText,"",action,"primary"):""}
    </div>`;

  $("overlay").classList.add("open");
  $("modal").classList.add("open");
  document.body.style.overflow="hidden";
  refreshIcons();
  $("modal").querySelector("button").focus();
}

function savePreview(){
  closePanels();
  toast("Preview only — changes are not saved to a database");
}

function toggleSidebar(){
  if(window.innerWidth<=900){
    $("sidebar").classList.toggle("mobile-open");
  }else{
    document.body.classList.toggle("compact");
  }
}

function go(route){
  closePanels();
  $("sidebar").classList.remove("mobile-open");

  if(location.hash==="#"+route){
    render();
  }else{
    location.hash=route;
  }
}

function renderNavigation(){
  const selected={
    "call-detail":"calls",
    "contact-detail":"contacts"
  }[current]||current;

  $("navigation").innerHTML=routes.map(group=>`
    <div class="nav-title">${group.title}</div>
    ${group.items.map(item=>`
      <button class="nav-item ${selected===item[0]?"active":""}"
        title="${item[1]}" onclick="go('${item[0]}')">
        ${icon(item[2])}
        <span>${item[1]}</span>
        ${item[3]?`<span class="nav-count">${item[3]}</span>`:""}
      </button>`).join("")}
  `).join("");
}

function chart(id,type,labels,datasets){
  const canvas=$(id);

  if(!canvas)return;

  if(!window.Chart){
    canvas.parentElement.innerHTML=
      empty("Chart unavailable","Connect to the internet to load charts.");
    return;
  }

  const ctx=canvas.getContext("2d");
  const gradient=ctx.createLinearGradient(0,0,0,220);

  gradient.addColorStop(0,"rgba(102,88,218,.18)");
  gradient.addColorStop(1,"rgba(102,88,218,0)");

  const instance=new Chart(ctx,{
    type,
    data:{
      labels,
      datasets:datasets.map((d,i)=>({
        label:d.label,
        data:d.data,
        borderColor:i===0?"#695cda":"#b5b9cc",
        backgroundColor:type==="bar"
          ? (i===0?"#8176da":"#d9dbe7")
          : (i===0?gradient:"transparent"),
        borderWidth:type==="bar"?0:2.3,
        borderRadius:5,
        tension:.4,
        pointRadius:0,
        pointHoverRadius:5,
        fill:type==="line"&&i===0,
        borderDash:i===1?[5,5]:[]
      }))
    },
    options:{
      maintainAspectRatio:false,
      responsive:true,
      animation:{duration:450},
      interaction:{mode:"index",intersect:false},
      plugins:{
        legend:{display:false},
        tooltip:{
          backgroundColor:"#242638",
          padding:12,
          cornerRadius:10,
          displayColors:false
        }
      },
      scales:{
        x:{
          border:{display:false},
          grid:{display:false},
          ticks:{
            color:"#858997",
            font:{size:11,family:"Geist"}
          }
        },
        y:{
          beginAtZero:true,
          border:{display:false},
          grid:{color:"#eeeeF3"},
          ticks:{
            maxTicksLimit:5,
            color:"#858997",
            font:{size:11,family:"Geist"}
          }
        }
      }
    }
  });

  chartInstances.push(instance);
}

function activityChart(){
  chart("activityChart","line",
    ["Tue","Wed","Thu","Fri","Sat","Sun","Mon"],
    [
      {label:"Calls",data:[85,112,138,93,120,166,128]},
      {label:"Previous week",data:[72,90,112,79,95,125,102]}
    ]
  );
}

function showTicketsForm(){
  openModal("Create ticket",`
    <div class="stack">
      ${formField("Customer","Search or enter a customer")}
      ${formField("Ticket title","What needs attention?")}
      <div class="form-grid">
        ${selectField("Type",["Estimate","Product","Complaint","Callback"])}
        ${selectField("Priority",["Normal","High","Urgent","Low"])}
      </div>
      ${selectField("Assign to",["Unassigned","Arun Kumar","Sana Reddy"])}
      <div class="form-group">
        <label>Description</label>
        <textarea class="field" placeholder="Add customer requirements..."></textarea>
      </div>
    </div>
  `,"Create ticket");
}

function globalSearch(){
  const items=[
    ...routes.flatMap(g=>g.items.map(i=>[i[1],i[0],i[2]])),
    ...contacts.map((c,i)=>[c.name,"contact-detail/"+i,"user"]),
    ...tickets.map((t,i)=>[t.id+" · "+t.title,"tickets","ticket"])
  ];

  openModal("Search workspace",`
    <div class="input-wrap" style="width:100%">
      ${icon("search")}
      <input id="globalQuery" placeholder="Find customers, pages or tickets..."
        oninput="document.querySelectorAll('.search-result').forEach(
        r=>r.hidden=!r.textContent.toLowerCase().includes(this.value.toLowerCase()))">
    </div>
    <div style="max-height:350px;overflow:auto;margin-top:12px">
      ${items.map(item=>`
        <div class="search-result">
          <button class="nav-item"
            onclick="go('${item[1]}')">
            ${icon(item[2])}
            ${esc(item[0])}
          </button>
        </div>`).join("")}
    </div>
  `,"");

  $("globalQuery").focus();
}

function profileMenu(){
  openDrawer("Your account",`
    <div class="flex mb">
      ${avatar("Arun Kumar",0,"large")}
      <div>
        <h2>Arun Kumar</h2>
        <p class="muted">Administrator · Preview</p>
      </div>
    </div>
    <div class="divider"></div>
    <div class="stack">
      ${btn("Account settings","settings","go('settings')")}
      ${btn("Setup checklist","list-checks","go('setup')")}
      ${btn("View login design","log-out","go('login')")}
    </div>
  `);
}

function notifications(){
  openDrawer("Notifications",`
    <div class="muted mb">Recent workspace updates</div>
    ${[
      ["circle-alert","Urgent complaint","A customer complaint needs a staff response.","tickets"],
      ["phone-call","Callback due","Ravi Kumar is waiting for a callback.","followups"],
      ["package","Catalog changes","Product details require confirmation.","catalog"],
      ["list-checks","Calls to review","Two calls need a quality review.","review"]
    ].map(n=>`
      <div class="list-row clickable" onclick="go('${n[3]}')">
        <div class="icon-box">${icon(n[0])}</div>
        <div class="grow">
          <div class="row-title">${n[1]}</div>
          <div class="row-sub">${n[2]}</div>
        </div>
        ${icon("chevron-right")}
      </div>`).join("")}
  `);
}

document.addEventListener("keydown",e=>{
  if(e.key==="Escape")closePanels();

  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="k"){
    e.preventDefault();
    globalSearch();
  }
});
</script>
```

</details>

---

# PART 3 — Overview, calls, transcripts, tickets and Kanban

<details open>
<summary><strong>Main operational workspace</strong></summary>

```html
<script>
function agentCard(){
  return `
  <section class="agent-card">

    <div>
      <div class="panel-head">
        <div class="panel-title">
          ${icon("audio-lines")} AI receptionist
        </div>
        <button class="iconbtn" onclick="go('agent')">
          ${icon("arrow-up-right")}
        </button>
      </div>

      <div class="agent-status">
        <span class="dot"></span>
        Agent active · Demo
      </div>
    </div>

    ${wave()}

    <div class="between agent-info">
      <span>Sarvam</span>
      <span>Production preview · v2.4</span>
    </div>

    <div class="between">
      <div>
        <div class="muted">Available balance</div>
        <div class="balance">₹4,280.00</div>
      </div>
      <button class="iconbtn"
        style="background:#ffffff0e;border:1px solid #ffffff18"
        onclick="go('billing')">
        ${icon("wallet")}
      </button>
    </div>
  </section>`;
}

function ticketRow(t){
  const c=contacts[t.contact];
  const id=tickets.indexOf(t);

  return `
  <div class="list-row clickable" onclick="ticketDetails(${id})">
    ${avatar(c.name,t.contact)}
    <div class="grow">
      <div class="row-title">${esc(c.name)}</div>
      <div class="row-sub">${esc(t.title)}</div>
    </div>
    <div class="row-meta">
      ${badge(t.priority)}
      <span class="row-time">${t.time}</span>
    </div>
  </div>`;
}

function filterAttention(i){
  const filtered=tickets.filter(t=>{
    if(i===1)return t.priority==="Urgent";
    if(i===2)return t.type==="Estimate";
    if(i===3)return t.type==="Complaint";
    return true;
  });

  $("attentionRows").innerHTML=filtered.slice(0,3)
    .map(ticketRow).join("")
    ||empty("All caught up","No matching tickets.");

  refreshIcons();
}

function schedule(){
  return `
  <section class="card panel">
    ${panelHead("Today's schedule",
      link("View all","go('followups')"))}

    <div class="timeline">
      ${followups.slice(0,3).map(f=>`
        <div class="event">
          <div class="event-time">${f[1]}</div>
          <div class="event-line">
            <div class="event-dot ${f[4]==="Visit"?"neutral":""}"></div>
          </div>
          <div>
            <div class="row-title">${contacts[f[0]].name}</div>
            <div class="row-sub">${f[2]}</div>
            <div class="flex muted" style="margin-top:6px;font-size:11.5px">
              ${icon(f[4]==="Visit"?"store":"phone")}
              ${f[4]==="Visit"?"Planned visit":"Callback"}
            </div>
          </div>
        </div>`).join("")}
    </div>
  </section>`;
}

function callRows(records){
  return records.map(c=>{
    const id=calls.indexOf(c);

    return `
    <tr class="clickable" onclick="go('call-detail/${id}')">
      <td>${person(c[0])}</td>
      <td>${c[1]}</td>
      <td>${badge(c[2])}</td>
      <td>${c[3]}</td>
      <td>${c[4]}</td>
      <td>${icon("chevron-right")}</td>
    </tr>`;
  });
}

function overview(){
  return `
  ${pageHead(
    "Overview",
    "Monday, 21 December 2026 · IST",
    btn("Today","calendar-days","preview()")+
    btn("New ticket","plus","showTicketsForm()","primary")
  )}

  ${metrics([
    ["phone-incoming","Inbound calls","128",
      "<span class='positive'>↗ 12.4%</span> vs yesterday","calls",true],
    ["file-text","Estimates waiting","24",
      "6 high priority","tickets",true],
    ["clock-3","Callbacks due","8",
      "3 due now","followups"],
    ["store","Planned visits","12",
      "Across 4 locations","followups"]
  ])}

  <div class="grid-main">

    <section class="card panel">

      ${panelHead("Call activity",
        btn("Last 7 days","chevron-down","preview()","small"))}

      <div class="chart-stat">
        <strong>842</strong>
        <span class="badge green">↗ 18.6%</span>
        <span class="muted">vs previous week</span>
      </div>

      <div class="chart-box">
        <canvas id="activityChart"></canvas>
      </div>

    </section>

    ${agentCard()}

  </div>

  <div class="grid-main">

    <section class="card panel">

      ${panelHead(
        "Needs attention <span class='badge'>8</span>",
        link("View all","go('tickets')")
      )}

      ${tabBar(
        ["All","Urgent","Estimates","Complaints"],
        "filterAttention"
      )}

      <div id="attentionRows">
        ${tickets.slice(0,3).map(ticketRow).join("")}
      </div>

    </section>

    ${schedule()}

  </div>

  <div class="card panel mb">
    ${panelHead("AI quality & exceptions",
      link("View report","go('analytics')"))}

    <div class="grid3 mt">
      ${[
        ["list-checks","Calls to review","02","review"],
        ["phone-missed","Missed & transfers","01","calls"],
        ["message-circle-question","Unanswered questions","04","review"]
      ].map(item=>`
        <div class="flex clickable"
          onclick="go('${item[3]}')">
          <div class="icon-box">${icon(item[0])}</div>
          <div class="grow">
            <div class="muted">${item[1]}</div>
            <h2 style="margin-top:4px">${item[2]}</h2>
          </div>
          ${icon("arrow-up-right")}
        </div>`).join("")}
    </div>
  </div>

  ${table(
    ["Caller","Enquiry","Outcome","Duration","Time",""],
    callRows(calls.slice(0,4)),
    "Recent conversations"
  )}
  `;
}

function callsPage(){
  return `
  ${pageHead(
    "Calls",
    "Explore conversations handled by your AI receptionist.",
    btn("Export","download","preview()")+
    btn("Date range","calendar-days","preview()")
  )}

  ${metrics([
    ["phone-incoming","Total calls","842","Last 7 days","calls"],
    ["check-check","Answered","798","94.8% answer rate","calls"],
    ["clock-3","Avg. duration","2:48","Minutes per call","calls"],
    ["list-checks","Needs review","02","Pending review","review"]
  ])}

  ${toolbar("Search callers and enquiries...",
    btn("Filters","sliders-horizontal","callFilters()")+
    btn("Columns","columns-3","preview()")
  )}

  <div class="card panel mb">
    ${panelHead("Conversations")}

    ${tabBar(
      ["All calls","Inbound","Outbound","Flagged","Archived"],
      "filterCalls"
    )}
  </div>

  ${table(
    ["Caller","Enquiry","Outcome","Duration","Time",""],
    callRows(calls)
  )}
  `;
}

function filterCalls(i){
  let filtered=calls;

  if(i===1)filtered=calls.filter(c=>c[5]==="Inbound");
  if(i===2)filtered=calls.filter(c=>c[5]==="Outbound");
  if(i===3)filtered=[calls[2],calls[4]];
  if(i===4)filtered=[];

  $("dataRows").innerHTML=callRows(filtered).join("")
    ||`<tr><td colspan="6">${empty("No calls","No matching conversations.")}</td></tr>`;

  $("dataRowsCount").textContent=filtered.length+" sample records";
  refreshIcons();
}

function callFilters(){
  openDrawer("Filter calls",`
    <div class="stack">
      ${selectField("Direction",["All","Inbound","Outbound"])}
      ${selectField("Intent",["All","House construction","Price enquiry","Complaint"])}
      ${selectField("Outcome",["All","Answered","Ticket created","Transferred"])}
      ${selectField("Language",["All configured languages"])}
      ${formField("Start date","","date")}
      ${formField("End date","","date")}
      ${btn("Apply filters","sliders-horizontal","savePreview()","primary")}
    </div>
  `);
}

function callDetail(index){
  const c=calls[index]||calls[0];
  const personData=contacts[c[0]];

  const transcripts=[
    ["AI receptionist",
      "Hello, I am the AI receptionist. This call may be recorded. How can I help you today?"],
    [personData.name,
      "I am constructing a house and need an estimate for electrical wiring."],
    ["AI receptionist",
      "Certainly. Could you tell me where the construction site is located?"],
    [personData.name,
      "It is in Madhurawada, Visakhapatnam."],
    ["AI receptionist",
      "Thank you. What products would you like included in your estimate?"],
    [personData.name,
      "Finolex wires and Legrand switches for the entire house."],
    ["AI receptionist",
      "I will record your requirements for the team to review and follow up."]
  ];

  return `
  <div class="mb">
    ${btn("Back to calls","arrow-left","go('calls')")}
  </div>

  ${pageHead(
    personData.name,
    `${c[5]} call · 21 Dec 2026 · ${c[4]} · ${c[3]}`,
    badge(c[2])+btn("Create ticket","plus","showTicketsForm()","primary")
  )}

  <div class="grid-main">

    <div class="stack">

      <section class="card panel">
        ${panelHead("Recording",badge(c[3]))}

        <div class="audio mt">
          <button class="play"
            onclick="toast('Sample recording is not attached')"
            aria-label="Play recording">
            ${icon("play")}
          </button>
          ${wave()}
          <span class="muted">00:00</span>
          <span class="badge">1×</span>
        </div>

        <p class="muted mt">Recording player preview · No audio attached</p>
      </section>

      <section class="card panel">
        ${panelHead("Conversation summary",icon("sparkles"))}

        <div class="ai-summary mt">
          ${index===0
            ?"The customer is constructing a new house in Madhurawada and requested an electrical estimate covering Finolex wires and Legrand switches. Staff follow-up is required."
            :`This sample conversation relates to ${c[1].toLowerCase()}. The recorded outcome is ${c[2].toLowerCase()}.`}
        </div>
      </section>

      <section class="card panel">

        ${panelHead("Conversation")}

        ${tabBar(["Transcript","Extracted details"],"conversationTab")}

        <div id="transcriptContent">
          ${index===0?`
            <div class="conversation">
              ${transcripts.map((m,i)=>`
                <div class="message">
                  ${i%2===0
                    ?`<div class="icon-box indigo">${icon("audio-lines")}</div>`
                    :avatar(personData.name,c[0])}
                  <div class="message-body">
                    <strong>${esc(m[0])}</strong>
                    ${esc(m[1])}
                  </div>
                </div>`).join("")}
            </div>`:
            empty("Transcript preview",
              "The complete example transcript is available on the first sample call.")}
        </div>

        <div id="extractedContent" class="hidden">
          ${info("Intent",c[1])}
          ${info("Customer",esc(personData.name))}
          ${info("Location",esc(personData.location))}
          ${info("Interest",esc(personData.interest))}
          ${info("Estimate requested",index===0?"Yes":"Not recorded")}
          ${info("Outcome",badge(c[2]))}
        </div>
      </section>

    </div>

    <div class="stack">

      <section class="card panel">
        ${panelHead("Customer")}

        <div class="flex mt">
          ${avatar(personData.name,c[0],"large")}
          <div>
            <h3>${esc(personData.name)}</h3>
            <div class="muted">${personData.phone}</div>
          </div>
        </div>

        <div class="divider"></div>

        <div class="between">
          <strong>Enquiry score</strong>
          ${badge(personData.status)}
        </div>

        <div class="metric-number mt">${personData.score}
          <span class="muted">/ 100</span>
        </div>

        <div class="progress mt">
          <span style="width:${personData.score}%"></span>
        </div>

        <div class="mt">
          ${link("View customer profile",`go('contact-detail/${c[0]}')`)}
        </div>
      </section>

      <section class="card panel">
        ${panelHead("Call details")}
        ${info("Direction",c[5])}
        ${info("Language",c[6])}
        ${info("Duration",c[3])}
        ${info("Agent version","v2.4 · Demo")}
        ${info("Catalog version","v2.1 · Demo")}
        ${info("Review status",badge("Pending"))}
      </section>

      <section class="card panel">
        ${panelHead("Linked tickets")}
        <div class="mt">
          ${tickets.filter(t=>t.contact===c[0])
            .map(ticketRow).join("")||empty("No ticket","No associated ticket.")}
        </div>
      </section>

    </div>

  </div>`;
}

function conversationTab(i){
  $("transcriptContent").classList.toggle("hidden",i!==0);
  $("extractedContent").classList.toggle("hidden",i!==1);
}

function ticketsPage(){
  return `
  ${pageHead(
    "Tickets",
    "Manage customer enquiries, complaints and estimates.",
    `<div class="segment">
      <button class="${!boardMode?"active":""}"
        onclick="boardMode=false;render()">
        ${icon("list")} List
      </button>
      <button class="${boardMode?"active":""}"
        onclick="boardMode=true;render()">
        ${icon("columns-3")} Board
      </button>
    </div>`+
    btn("New ticket","plus","showTicketsForm()","primary")
  )}

  ${boardMode?"":metrics([
    ["inbox","Open tickets","08","Awaiting resolution","tickets"],
    ["circle-alert","Urgent","01","Immediate attention","tickets"],
    ["file-text","Estimates","03","Customer quotations","tickets"],
    ["check-check","Resolved","12","Last 7 days","tickets"]
  ])}

  <div class="toolbar">
    <div class="input-wrap">
      ${icon("search")}
      <input placeholder="Find a ticket..."
        oninput="filterTicketsSearch(this.value)">
    </div>

    <div class="flex">
      ${btn("Assignee","user-round","preview()")}
      ${btn("Filters","sliders-horizontal","preview()")}
    </div>
  </div>

  ${boardMode?ticketBoard():`
    <section class="card panel mb">
      ${tabBar(["All tickets","My tickets","Unassigned","Estimates","Complaints"],
        "ticketFilter")}
    </section>
    ${ticketTable(tickets)}
  `}
  `;
}

function ticketTable(records){
  return table(
    ["Ticket","Customer","Priority","Status","Assignee","Updated",""],
    records.map(t=>`
      <tr class="clickable" onclick="ticketDetails(${tickets.indexOf(t)})">
        <td>
          <strong>${esc(t.title)}</strong>
          <small class="mono">${t.id}</small>
        </td>
        <td>${person(t.contact)}</td>
        <td>${badge(t.priority)}</td>
        <td>${badge(t.status)}</td>
        <td>${t.owner}</td>
        <td>${t.time}</td>
        <td>${icon("chevron-right")}</td>
      </tr>`)
  );
}

function ticketFilter(i){
  const records=tickets.filter(t=>
    i===0||
    (i===1&&t.owner==="Arun Kumar")||
    (i===2&&t.owner==="Unassigned")||
    (i===3&&t.type==="Estimate")||
    (i===4&&t.type==="Complaint")
  );

  document.querySelector(".table-card").outerHTML=ticketTable(records);
  refreshIcons();
}

function filterTicketsSearch(value){
  if(!boardMode){
    filterTable(value);
    return;
  }

  document.querySelectorAll(".board-ticket").forEach(el=>{
    el.hidden=!el.textContent.toLowerCase().includes(value.toLowerCase());
  });
}

function ticketBoard(){
  const statuses=["Open","In progress","Waiting customer","Resolved","Closed"];

  return `
  <div class="board">
    ${statuses.map((s,i)=>{
      const items=tickets.filter(t=>t.status===s);

      return `
      <section class="board-col">
        <div class="board-title">
          <span class="dot" style="color:${[
            "#989cab","#776bd7","#c49c5c","#5b9876","#aaaab5"
          ][i]}"></span>
          ${s}
          <span class="badge">${items.length}</span>
        </div>

        ${items.map(t=>`
          <div class="board-ticket" onclick="ticketDetails(${tickets.indexOf(t)})">
            <div class="between">
              <span class="mono muted">${t.id}</span>
              ${icon("ellipsis")}
            </div>

            <h4>${esc(t.title)}</h4>

            <div class="muted">${esc(contacts[t.contact].name)}</div>

            <div class="between mt">
              ${badge(t.priority)}
              ${avatar(t.owner,t.contact)}
            </div>
          </div>`).join("")}

        <button class="link" onclick="showTicketsForm()">
          ${icon("plus")} Add ticket
        </button>
      </section>`;
    }).join("")}
  </div>`;
}

function ticketDetails(index){
  const t=tickets[index];
  const c=contacts[t.contact];

  openDrawer(t.id,`
    <div class="stack">
      <div>
        <div class="flex mb">${badge(t.priority)}${badge(t.status)}</div>
        <h2>${esc(t.title)}</h2>
        <p class="muted mt">Updated ${t.time}</p>
      </div>

      <div class="flex">
        ${avatar(c.name,t.contact)}
        <div class="grow">
          <strong>${esc(c.name)}</strong>
          <div class="muted">${c.phone}</div>
        </div>
        ${link("Profile",`go('contact-detail/${t.contact}')`)}
      </div>

      <div class="divider"></div>

      <div class="form-grid">
        <div class="form-group">
          <label>Status</label>
          <select class="field" id="ticketStatus">
            ${["Open","In progress","Waiting customer","Resolved","Closed"]
              .map(s=>`<option ${s===t.status?"selected":""}>${s}</option>`).join("")}
          </select>
        </div>

        <div class="form-group">
          <label>Priority</label>
          <select class="field" id="ticketPriority">
            ${["Urgent","High","Normal","Low"]
              .map(s=>`<option ${s===t.priority?"selected":""}>${s}</option>`).join("")}
          </select>
        </div>
      </div>

      ${selectField("Assigned to",[t.owner,"Arun Kumar","Sana","Unassigned"])}

      <div>
        ${info("Ticket type",t.type)}
        ${info("Customer location",esc(c.location))}
        ${info("Product interest",esc(c.interest))}
      </div>

      ${t.type==="Estimate"?`
        <div class="form-group">
          <label>Estimate outcome</label>
          <select id="ticketOutcome" class="field">
            <option value="">Not decided</option>
            <option>Won</option>
            <option>Lost</option>
            <option>No response</option>
          </select>
        </div>`:""}

      <div class="form-group">
        <label>Internal note</label>
        <textarea class="field" placeholder="Add an update..."></textarea>
      </div>

      ${btn("Update preview","check",`updateTicket(${index})`,"primary")}
      ${btn("Schedule follow-up","calendar-clock","followupForm()")}
    </div>
  `);
}

function updateTicket(index){
  const t=tickets[index];
  const next=$("ticketStatus").value;

  if(t.type==="Estimate"&&next==="Closed"&&!$("ticketOutcome").value){
    toast("Select an estimate outcome before closing.");
    return;
  }

  t.status=next;
  t.priority=$("ticketPriority").value;

  closePanels();
  render();
  toast("Ticket status updated for this preview session");
}
</script>
```

</details>

---

# PART 4 — Follow-ups, contacts, CRM, review queue and analytics

<details open>
<summary><strong>Customer management and business intelligence</strong></summary>

```html
<script>
function followupForm(){
  openModal("Schedule follow-up",`
    <div class="stack">
      ${formField("Customer","Search contacts...")}
      ${selectField("Type",["Callback","Message","Manual follow-up"])}
      ${formField("Requested time","Customer's original wording")}
      ${formField("Scheduled date and time","","datetime-local")}
      ${selectField("Assigned to",["Unassigned","Arun Kumar","Sana Reddy"])}
      ${formField("Notes","Add any instructions")}
      ${notice("All scheduled times are displayed in IST.")}
    </div>
  `,"Schedule");
}

function followupTable(records){
  return table(
    ["Customer","Requested time","Reason","Type","Status","Actions"],
    records.map(f=>`
      <tr>
        <td>${person(f[0])}</td>
        <td><strong>${f[1]}</strong></td>
        <td>${f[2]}</td>
        <td>${f[4]}</td>
        <td>${badge(f[3])}</td>
        <td>
          <div class="flex">
            ${f[4]==="Callback"
              ?btn("Call now","phone","preview()","small")
              :btn("Details","store",`go('contact-detail/${f[0]}')`,"small")}
            <button class="iconbtn" onclick="followupForm()">
              ${icon("calendar-clock")}
            </button>
          </div>
        </td>
      </tr>`)
  );
}

function followupsPage(){
  return `
  ${pageHead(
    "Follow-ups",
    "Organise callbacks, messages and customer visit intentions.",
    btn("Schedule follow-up","plus","followupForm()","primary")
  )}

  ${metrics([
    ["clock-3","Due today","08","3 waiting now","followups"],
    ["calendar-days","Upcoming","14","Next 7 days","followups"],
    ["circle-help","Needs a time","03","Manual scheduling","followups"],
    ["check-check","Completed","32","This week","followups"]
  ])}

  ${notice("Manual callback mode · Automatic customer calls are not enabled in this preview.")}

  <div class="card panel mb">
    ${panelHead("Schedule",
      btn("Calendar","calendar-days","preview()","small"))}

    ${tabBar(
      ["All","Callbacks","Planned visits","Needs a time"],
      "followupFilter"
    )}
  </div>

  ${followupTable(followups)}
  `;
}

function followupFilter(i){
  const records=followups.filter(f=>
    i===0||
    (i===1&&f[4]==="Callback")||
    (i===2&&f[4]==="Visit")||
    (i===3&&f[3]==="Needs a time")
  );

  document.querySelector(".table-card").outerHTML=followupTable(records);
  refreshIcons();
}

function contactsPage(){
  return `
  ${pageHead(
    "Contacts",
    "Understand customers, enquiries and purchase intentions.",
    btn("Export","download","preview()")+
    btn("Add contact","user-plus","contactForm()","primary")
  )}

  ${metrics([
    ["users","Total contacts","1,284","Across all locations","contacts"],
    ["flame","Hot enquiries","86","Score of 70 or above","contacts"],
    ["repeat-2","Repeat callers","246","Last 30 days","contacts"],
    ["store","Visit intentions","42","Last 30 days","contacts"]
  ])}

  ${toolbar("Search names, numbers and interests...",
    btn("Tags","tag","preview()")+
    btn("Filters","sliders-horizontal","preview()")
  )}

  <section class="card panel mb">
    ${tabBar(["All contacts","Hot","Warm","Cold"],"contactsFilter")}
  </section>

  ${contactsTable(contacts)}
  `;
}

function contactsTable(records){
  return table(
    ["Customer","Location","Interest","Enquiry score","Calls","Status",""],
    records.map(c=>{
      const i=contacts.indexOf(c);

      return `
      <tr class="clickable" onclick="go('contact-detail/${i}')">
        <td>${person(i)}</td>
        <td>${esc(c.location)}</td>
        <td>${esc(c.interest)}</td>
        <td>
          <div class="flex">
            <div class="progress" style="width:65px">
              <span style="width:${c.score}%"></span>
            </div>
            <strong>${c.score}</strong>
          </div>
        </td>
        <td>${c.calls}</td>
        <td>${badge(c.status)}</td>
        <td>${icon("chevron-right")}</td>
      </tr>`;
    })
  );
}

function contactsFilter(i){
  const selected=["","Hot","Warm","Cold"][i];
  const records=contacts.filter(c=>!selected||c.status===selected);
  document.querySelector(".table-card").outerHTML=contactsTable(records);
  refreshIcons();
}

function contactForm(){
  openModal("Add customer",`
    <div class="stack">
      ${formField("Full name","Customer name")}
      ${formField("Phone number","+91","tel")}
      ${formField("Location","City or area")}
      ${formField("Tags","VIP, estimate, lighting...")}
      <div class="form-group">
        <label>Notes</label>
        <textarea class="field" placeholder="Customer information"></textarea>
      </div>
    </div>
  `,"Add contact");
}

function contactDetail(i){
  const c=contacts[i]||contacts[0];

  return `
  <div class="mb">${btn("Back to contacts","arrow-left","go('contacts')")}</div>

  ${pageHead(
    c.name,
    "Customer profile and interaction history",
    btn("Edit customer","pencil","contactForm()")+
    btn("Schedule callback","phone","followupForm()","primary")
  )}

  <div class="grid-main"
    style="grid-template-columns:minmax(250px,1fr) minmax(0,1.85fr)">

    <div class="stack">

      <section class="card panel">
        ${avatar(c.name,i,"large")}

        <h2 class="mt">${esc(c.name)}</h2>
        <p class="muted">${c.phone}</p>

        <div class="divider"></div>

        ${info("Location",esc(c.location))}
        ${info("Interest",esc(c.interest))}
        ${info("Total calls",c.calls)}
        ${info("Enquiry status",badge(c.status))}

        <div class="divider"></div>

        ${toggle("VIP customer","Prioritise staff attention")}
        ${toggle("Do not call","Prevent outbound follow-ups")}
        ${toggle("Block inbound","Requires supported blocking integration")}
      </section>

      <section class="card panel">
        ${panelHead("Enquiry score",badge(c.status))}

        <div class="metric-number mt">
          ${c.score}<span class="muted"> / 100</span>
        </div>

        <div class="progress mt">
          <span style="width:${c.score}%"></span>
        </div>

        ${i===0?`
          <div class="mt">
            ${info("House construction","+45")}
            ${info("Estimate requested","+20")}
            ${info("Quantity provided","+10")}
            ${info("Call over 60 seconds","+10")}
          </div>`:""}

        <div class="mt">
          ${btn("Review score","sliders-horizontal","preview()","small")}
        </div>
      </section>

    </div>

    <div class="stack">

      <section class="card panel">
        ${panelHead("Customer activity")}

        <div class="timeline">

          ${[
            ["Today","phone","Customer conversation",c.interest],
            ["Today","ticket","Enquiry recorded","Staff attention requested"],
            ["Yesterday","message-square","Internal note","Customer requirements reviewed"],
            ["18 Dec","user-plus","Contact created","First recognised customer call"]
          ].map(e=>`
            <div class="event" style="min-height:95px">
              <div class="event-time">${e[0]}</div>
              <div class="event-line">
                <div class="event-dot"></div>
              </div>
              <div class="flex" style="align-items:flex-start">
                <div class="icon-box">${icon(e[1])}</div>
                <div>
                  <div class="row-title">${e[2]}</div>
                  <div class="row-sub">${esc(e[3])}</div>
                </div>
              </div>
            </div>`).join("")}

        </div>
      </section>

      <section class="card panel">
        ${panelHead("Associated tickets",
          btn("New","plus","showTicketsForm()","small"))}

        ${tickets.filter(t=>t.contact===i)
          .map(ticketRow).join("")||empty("No tickets","No associated tickets.")}
      </section>

      <section class="card panel">
        ${panelHead("Internal notes")}

        <textarea class="field mt" placeholder="Write a customer note..."></textarea>

        <div class="mt">${btn("Save note","check","preview()","primary")}</div>
      </section>

    </div>

  </div>`;
}

function reviewPage(){
  return `
  ${pageHead(
    "Review queue",
    "Investigate conversations that need human attention.",
    btn("Review history","history","preview()")
  )}

  ${metrics([
    ["list-checks","Pending review","02","Needs attention","review"],
    ["message-circle-question","Unanswered","04","Knowledge gaps","review"],
    ["phone-forwarded","Transfer checks","01","Outcome unverified","review"],
    ["check-check","Reviewed","28","Last 7 days","review"]
  ])}

  <div class="grid-main">

    <section class="card panel">
      ${panelHead("Flagged conversations")}

      <div class="mt">
        ${[
          [4,"Negative sentiment","Customer complaint requires review","Urgent"],
          [2,"Product availability","Finolex Silver availability unknown","High"]
        ].map((r,i)=>`
          <div class="list-row clickable"
            onclick="reviewDetails(${i})">

            ${avatar(contacts[r[0]].name,r[0])}

            <div class="grow">
              <div class="row-title">${contacts[r[0]].name}</div>
              <div class="row-sub">${r[1]} · ${r[2]}</div>
            </div>

            ${badge(r[3])}
            ${icon("chevron-right")}

          </div>`).join("")}
      </div>

      <div class="divider"></div>

      ${panelHead("Unanswered questions")}

      ${[
        "Is Finolex Silver available?",
        "What is the current price of a wire coil?",
        "Is the requested switch series in stock?",
        "Can delivery be arranged outside Vizag?"
      ].map(q=>`
        <div class="list-row">
          <div class="icon-box">${icon("message-circle-question")}</div>
          <div class="grow row-title">${q}</div>
          ${link("Catalog","go('catalog')")}
        </div>`).join("")}
    </section>

    <section class="card panel">
      ${panelHead("Review guidance")}

      <div class="mt">
        ${notice("Only confirmed and published product information may be quoted.")}
      </div>

      ${[
        ["headphones","Listen to the call","Check the recording where available."],
        ["file-text","Verify extraction","Compare the summary and transcript."],
        ["pencil","Correct the outcome","Record a reason for any correction."],
        ["check-check","Complete review","Close the flag after validation."]
      ].map(r=>`
        <div class="list-row">
          <div class="icon-box">${icon(r[0])}</div>
          <div>
            <div class="row-title">${r[1]}</div>
            <div class="row-sub">${r[2]}</div>
          </div>
        </div>`).join("")}

    </section>

  </div>
  `;
}

function reviewDetails(i){
  openDrawer("Review conversation",`
    <div class="stack">
      ${notice(i===0?"Negative sentiment detected":"Product information unavailable","warning")}
      <h2>${i===0?"Venkat Rao":"Anil Madhav"}</h2>
      ${btn("Open call","phone",`go('call-detail/${i===0?4:2}')`)}
      ${selectField("Corrected outcome",[
        "Keep current outcome","Ticket created","Callback requested",
        "Transferred","Message taken","Other"
      ])}

      <div class="form-group">
        <label>Review notes</label>
        <textarea class="field" placeholder="Describe what you checked..."></textarea>
      </div>

      ${btn("Mark reviewed","check","savePreview()","primary")}
    </div>
  `);
}

function analyticsPage(){
  return `
  ${pageHead(
    "Analytics",
    "Understand call demand, customer intent and AI performance.",
    btn("Last 30 days","calendar-days","preview()")+
    btn("Export report","download","preview()","primary")
  )}

  ${metrics([
    ["phone","Total conversations","3,428",
      "<span class='positive'>↗ 16.2%</span> previous month","analytics",true],
    ["file-text","Estimate requests","286",
      "8.3% of conversations","tickets"],
    ["store","Planned visits","164",
      "Customer intentions","followups"],
    ["clock-3","Average duration","2:48",
      "Across completed calls","calls"]
  ])}

  <div class="grid-main">

    <section class="card panel">
      ${panelHead("Conversation volume",
        btn("Weekly","chevron-down","preview()","small"))}

      <div class="chart-stat">
        <strong>842</strong>
        ${badge("Last 7 days")}
      </div>

      <div class="chart-box" style="height:235px">
        <canvas id="activityChart"></canvas>
      </div>
    </section>

    <section class="card panel">
      ${panelHead("Enquiry breakdown")}

      <div class="stack mt">
        ${[
          ["Product enquiries",34],
          ["House construction",26],
          ["Price enquiries",18],
          ["Branch information",12],
          ["Callbacks",7],
          ["Other",3]
        ].map(r=>`
          <div>
            <div class="between mb" style="margin-bottom:8px">
              <span class="secondary">${r[0]}</span>
              <strong>${r[1]}%</strong>
            </div>
            <div class="progress">
              <span style="width:${r[1]*2.5}%"></span>
            </div>
          </div>`).join("")}
      </div>
    </section>

  </div>

  <div class="grid2 mb">

    <section class="card panel">
      ${panelHead("Product demand")}

      <div class="chart-box" style="height:240px">
        <canvas id="productsChart"></canvas>
      </div>
    </section>

    <section class="card panel">
      ${panelHead("Operational performance")}

      ${info("AI answered conversations","94.8%")}
      ${info("Staff follow-up required","18.2%")}
      ${info("Repeat callers","246")}
      ${info("Outside-Vizag estimates","42")}
      ${info("Peak concurrent calls","06")}
      ${info("Average billed cost","₹8.40")}
      ${info("Customer complaints","18")}

    </section>

  </div>

  ${table(
    ["Brand","Enquiries","Estimates","Visit intentions","Demand"],
    [
      ["Finolex",286,104,42,86],
      ["Legrand",218,84,38,68],
      ["Polycab",192,76,29,57],
      ["Anchor",164,53,18,48],
      ["Schneider",98,38,14,34]
    ].map(r=>`
      <tr>
        <td><strong>${r[0]}</strong></td>
        <td>${r[1]}</td>
        <td>${r[2]}</td>
        <td>${r[3]}</td>
        <td>
          <div class="progress" style="width:110px">
            <span style="width:${r[4]}%"></span>
          </div>
        </td>
      </tr>`),
    "Most requested brands"
  )}
  `;
}
</script>
```

</details>

---

# PART 5 — Product catalog, branches and AI receptionist

<details open>
<summary><strong>Business knowledge and AI controls</strong></summary>

```html
<script>
function catalogPage(){
  return `
  ${pageHead(
    "Product catalog",
    "Manage the product information your receptionist can use.",
    btn("Import CSV","upload","preview()")+
    btn("Add product","plus","productForm()","primary")
  )}

  ${notice(
    "<strong>Knowledge requires confirmation.</strong> Draft prices and units must be verified before publication. Editing a product does not automatically update the live agent.",
    "warning"
  )}

  ${metrics([
    ["package","Product records",products.length,"Preview catalog","catalog"],
    ["check-check","Confirmed","0","Ready for publication","catalog"],
    ["circle-alert","Need confirmation",products.length,"Draft information","catalog"],
    ["files","Categories","02","Wires and switches","catalog"]
  ])}

  ${toolbar("Search brand or series...",
    btn("Review changes","git-compare","knowledgePreview()")+
    btn("Publish knowledge","upload-cloud","knowledgePreview()","primary")
  )}

  <div class="card panel mb">
    ${tabBar(
      ["All products","Wires","Switches","Needs confirmation"],
      "catalogFilter"
    )}
  </div>

  ${productTable(products)}
  `;
}

function productTable(records){
  return table(
    ["Brand","Series","Category","Draft price","Unit / Size","Status",""],
    records.map(p=>`
      <tr class="clickable"
        onclick="productForm(${products.indexOf(p)})">
        <td><strong>${p[0]}</strong></td>
        <td>${p[1]}</td>
        <td>${p[2]}</td>
        <td><strong>${p[3]}</strong></td>
        <td>${p[4]}</td>
        <td>${badge(p[5])}</td>
        <td>${icon("pencil")}</td>
      </tr>`)
  );
}

function catalogFilter(i){
  const records=products.filter(p=>
    i===0||(i===1&&p[2]==="Wires")||
    (i===2&&p[2]==="Switches")||
    (i===3&&p[5]==="Needs confirmation")
  );

  document.querySelector(".table-card").outerHTML=productTable(records);
  refreshIcons();
}

function productForm(index=-1){
  const p=products[index]||["","","Switches","","",""];

  openDrawer(index===-1?"Add product":"Product details",`
    <div class="stack">

      ${notice("Unconfirmed data is excluded from live AI knowledge.","warning")}

      ${formField("Brand","Product brand","text",p[0])}
      ${formField("Series","Product series","text",p[1])}

      ${selectField("Category",
        [p[2],p[2]==="Wires"?"Switches":"Wires","Other"])}

      ${formField("Draft price","Enter amount","text",p[3]==="—"?"":p[3])}
      ${formField("Price unit","Per item / metre / coil")}

      ${formField("Available sizes","90 m, 180 m, 300 m")}

      ${toggle("Approximate price","Use wording such as around",p[1]==="Zencelo")}
      ${toggle("Recommended","Include in product recommendations",p[1]==="Gold")}
      ${toggle("Available on request","Require staff confirmation",p[1]==="Silver")}

      <div class="form-group">
        <label>Internal notes</label>
        <textarea class="field" placeholder="Product-specific instructions"></textarea>
      </div>

      <div class="flex wrap">
        ${btn("Save draft","save","savePreview()","primary")}
        ${btn("Review confirmation","check-check","preview()")}
      </div>

    </div>
  `);
}

function knowledgePreview(){
  openDrawer("Review knowledge",`
    ${notice("No confirmed products are ready for publication in this preview.","warning")}

    <div class="stack">
      <h3>Release preparation</h3>

      ${[
        ["1","Confirm products","Verify prices, price units and brand names."],
        ["2","Confirm branches","Review addresses, numbers and opening hours."],
        ["3","Preview knowledge","Only verified records may be included."],
        ["4","Test on staging","Validate supported languages and answers."],
        ["5","Release","Use an authorised production release procedure."]
      ].map(s=>`
        <div class="list-row">
          <div class="avatar">${s[0]}</div>
          <div>
            <div class="row-title">${s[1]}</div>
            <div class="row-sub">${s[2]}</div>
          </div>
        </div>`).join("")}

      <button class="btn primary" disabled>
        Production release unavailable
      </button>
    </div>
  `);
}

function branchesPage(){
  return `
  ${pageHead(
    "Branches",
    "Manage business locations, contact information and opening hours.",
    btn("Add branch","plus","branchForm()","primary")
  )}

  ${notice(
    "Branch addresses, contact numbers and business hours require client confirmation before publication.",
    "warning"
  )}

  <div class="grid2">
    ${branches.map((b,i)=>`
      <section class="card panel">

        <div class="between">
          <div class="icon-box indigo">${icon(b.icon)}</div>
          ${badge("Needs confirmation")}
        </div>

        <h2 class="mt">${b.name}</h2>
        <p class="muted" style="margin-top:6px">${b.products}</p>

        <div class="divider"></div>

        <div class="flex" style="align-items:flex-start">
          ${icon("map-pin")}
          <p class="secondary">${b.address}</p>
        </div>

        <div class="flex mt">
          ${icon("phone")}
          <span class="muted">Phone number pending verification</span>
        </div>

        <div class="flex mt">
          ${icon("clock-3")}
          <span class="muted">Opening hours not configured</span>
        </div>

        <div class="divider"></div>

        <div class="between">
          ${btn("Edit branch","pencil",`branchForm(${i})`)}
          ${link("Manage hours","go('staff')")}
        </div>

      </section>`).join("")}
  </div>`;
}

function branchForm(index=-1){
  const b=branches[index]||{name:"",address:"",products:""};

  openDrawer(index===-1?"Add branch":"Edit branch",`
    <div class="stack">
      ${formField("Branch name","Branch name","text",b.name)}
      ${formField("Products","Categories sold","text",b.products)}
      ${formField("Phone number","+91","tel")}
      ${formField("Address","Complete address","text",b.address)}
      ${formField("Landmark","Nearby landmark")}
      ${formField("City","City name")}

      ${toggle("Details confirmed","Client has verified this location")}

      ${notice("Unconfirmed branch information cannot be published.")}

      ${btn("Save branch","save","savePreview()","primary")}
    </div>
  `);
}

function agentPage(){
  return `
  ${pageHead(
    "AI receptionist",
    "Manage knowledge, behaviour, deployment and version history.",
    btn("Setup checklist","list-checks","go('setup')")+
    btn("Review release","git-branch","knowledgePreview()","primary")
  )}

  ${notice(
    "Deployment states shown here are design examples. No live provider connection has been made."
  )}

  <div class="grid-main">

    <section class="card panel">
      ${panelHead("Agent overview",badge("Demo"))}

      <div class="flex mt">
        <div class="icon-box indigo"
          style="width:56px;height:56px;border-radius:16px">
          ${icon("audio-lines")}
        </div>

        <div>
          <h2>Business receptionist</h2>
          <p class="muted">Inbound customer assistance</p>
        </div>
      </div>

      <div class="divider"></div>

      ${info("Voice provider","Sarvam")}
      ${info("Telephony provider","Vobiz")}
      ${info("Deployment","Production preview")}
      ${info("Agent version","v2.4 · Example")}
      ${info("Knowledge version","v2.1 · Example")}
      ${info("Supported languages",badge("Pending setup"))}
      ${info("Concurrent capacity","Not verified")}

      <div class="flex wrap mt">
        ${btn("Test agent","phone","preview()")}
        ${btn("Deployment controls","settings-2","deploymentPanel()")}
      </div>

    </section>

    ${agentCard()}

  </div>

  <div class="card panel mb">
    ${tabBar(
      ["Behaviour","Knowledge","Versions","Advanced"],
      "agentTab"
    )}
    <div id="agentTabContent" class="mt">${agentBehaviour()}</div>
  </div>
  `;
}

function agentBehaviour(){
  return `
    <h3>Conversation behaviour</h3>

    ${toggle(
      "Create tickets during calls",
      "Allow the agent to create a customer ticket when required.",
      true
    )}

    ${toggle(
      "Recognise returning callers",
      "Requires a configured and tested call-start integration."
    )}

    ${toggle(
      "Transfer to staff",
      "Requires authorised phone numbers and availability hours."
    )}

    ${toggle(
      "Automatic callbacks",
      "Enable only after provider support and calling hours are verified."
    )}

    <div class="divider"></div>

    <div class="form-group">
      <label>Greeting preview</label>
      <textarea class="field" placeholder="Approved greeting and AI disclosure">Greeting awaiting client confirmation.</textarea>
    </div>

    <div class="mt">
      ${btn("Save draft","save","preview()","primary")}
    </div>`;
}

function agentTab(i){
  const sections=[
    agentBehaviour(),
    `
      <h3>Knowledge management</h3>
      <p class="muted mt">Draft changes do not automatically update the live agent.</p>
      ${info("Product records",products.length)}
      ${info("Verified products","0")}
      ${info("Locations awaiting verification","4")}
      <div class="flex wrap mt">
        ${btn("View catalog","package","go('catalog')")}
        ${btn("Review knowledge","files","knowledgePreview()","primary")}
      </div>
    `,
    `
      <h3>Example release history</h3>
      ${["v2.4","v2.3","v2.2"].map((v,i)=>`
        <div class="list-row">
          <div class="icon-box">${icon("git-commit-horizontal")}</div>
          <div class="grow">
            <div class="row-title">${v}</div>
            <div class="row-sub">${["21 Dec","18 Dec","14 Dec"][i]} 2026 · Demo history</div>
          </div>
          ${badge(i===0?"Current preview":"Previous")}
          ${btn("Details","","preview()","small")}
        </div>`).join("")}
    `,
    `
      <h3>Advanced configuration</h3>
      ${info("Call-start hook",badge("Off"))}
      ${info("Ticket tool",badge("Preview enabled"))}
      ${info("Webhook connection","Not verified")}
      ${info("Recording retention","Not verified")}
      ${info("Provider capacity","Not verified")}
      ${notice("Provider credentials must remain server-side.")}
    `
  ];

  $("agentTabContent").innerHTML=sections[i];
  refreshIcons();
}

function deploymentPanel(){
  openModal("Deployment controls",`
    ${notice(
      "Pausing a production deployment can prevent new customer calls from being answered.",
      "warning"
    )}

    ${info("Provider connection","Not verified")}
    ${info("Active calls","Unknown")}
    ${info("Release readiness","Not ready")}

    <button class="btn primary mt" disabled>
      Production controls unavailable
    </button>
  `,"");
}
</script>
```

</details>

---

# PART 6 — Staff, billing, settings and onboarding

<details open>
<summary><strong>Administration and financial workspace</strong></summary>

```html
<script>
function staffPage(){
  return `
  ${pageHead(
    "Staff & hours",
    "Manage your team, business availability and transfer schedules.",
    btn("Invite staff","user-plus","inviteStaff()","primary")
  )}

  ${metrics([
    ["users","Team members","05","Across all locations","staff"],
    ["user-check","Active","04","Current preview","staff"],
    ["mail","Invitations","01","Awaiting acceptance","staff"],
    ["store","Locations","04","Including head office","branches"]
  ])}

  <section class="card panel mb">
    ${tabBar(
      ["Team members","Business hours","Holidays","Transfers"],
      "staffTab"
    )}
  </section>

  <div id="staffContent">${staffTable()}</div>`;
}

function staffTable(){
  return table(
    ["Team member","Role","Location","Status",""],
    staff.map((s,i)=>`
      <tr>
        <td>
          <div class="flex">
            ${avatar(s[0],i)}
            <strong>${s[0]}</strong>
          </div>
        </td>
        <td>${s[1]}</td>
        <td>${s[2]}</td>
        <td>${badge(s[3])}</td>
        <td>${btn("Manage","settings-2","inviteStaff()","small")}</td>
      </tr>`)
  );
}

function inviteStaff(){
  openModal("Invite staff member",`
    <div class="stack">
      ${formField("Full name","Employee name")}
      ${formField("Email address","name@company.com","email")}
      ${selectField("Role",["Agent","Manager","Viewer","Administrator"])}
      ${selectField("Branch",branches.map(b=>b.name))}
      ${notice("Invitations are simulated in this design preview.")}
    </div>
  `,"Send invitation");
}

function staffTab(i){
  const sections=[
    staffTable(),
    `
      <section class="card panel">
        ${panelHead("Branch working hours",
          btn("Copy hours","copy","preview()","small"))}

        <div class="mt">
          ${selectField("Location",branches.map(b=>b.name))}
        </div>

        ${["Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday"]
          .map(day=>`
            <div class="list-row wrap">
              <strong class="grow">${day}</strong>
              <select class="field" style="width:130px">
                <option>Not set</option>
                <option>Open</option>
                <option>Closed</option>
              </select>
              <input type="time" class="field" style="width:130px">
              <input type="time" class="field" style="width:130px">
            </div>`).join("")}

        <div class="mt">
          ${notice("Unconfigured hours must not be treated as open or closed.")}
          ${btn("Save hours","save","preview()","primary")}
        </div>
      </section>
    `,
    `
      <section class="card panel">
        ${panelHead("Holidays",btn("Add holiday","plus","preview()"))}
        ${empty("No holidays configured","Add confirmed business holidays here.")}
      </section>
    `,
    `
      <section class="card panel">
        ${panelHead("Transfer routing")}

        ${toggle("Enable live transfers","Requires client authorisation and a verified destination.")}

        <div class="stack mt">
          ${formField("Transfer destination","+91","tel")}
          ${selectField("Routing",["Fixed destination","Staff rota"])}
          ${formField("Available from","","time")}
          ${formField("Available until","","time")}
          ${notice("Branch hours and staff transfer availability are separate settings.")}
          ${btn("Save transfer settings","save","preview()","primary")}
        </div>
      </section>
    `
  ];

  $("staffContent").innerHTML=sections[i];
  refreshIcons();
}

const transactions=[
  ["21 Dec 2026","Inbound conversations","Usage","−₹128.00","₹4,280.00"],
  ["20 Dec 2026","Inbound conversations","Usage","−₹186.00","₹4,408.00"],
  ["19 Dec 2026","Callback conversations","Usage","−₹96.00","₹4,594.00"],
  ["18 Dec 2026","Inbound conversations","Usage","−₹310.00","₹4,690.00"],
  ["17 Dec 2026","Wallet top-up","Credit","+₹5,000.00","₹5,000.00"]
];

function billingPage(){
  return `
  ${pageHead(
    "Billing",
    "Track your prepaid balance, call charges and usage.",
    btn("Export ledger","download","preview()")+
    btn("Record top-up","plus","topupForm()","primary")
  )}

  <div class="grid-main">

    <section class="card panel">
      ${panelHead("Usage over time",
        btn("Last 7 days","chevron-down","preview()","small"))}

      <div class="chart-stat">
        <strong>₹720.00</strong>
        <span class="muted">Illustrative usage</span>
      </div>

      <div class="chart-box" style="height:220px">
        <canvas id="billingChart"></canvas>
      </div>
    </section>

    <section class="agent-card">

      <div>
        <div class="panel-title">${icon("wallet")} Prepaid wallet</div>
        <p class="muted mt">Available balance</p>
        <div style="font-size:38px;font-weight:550;letter-spacing:-1.5px;margin-top:6px">
          ₹4,280.00
        </div>
      </div>

      <div>
        <div class="between agent-info">
          <span>Estimated coverage</span>
          <strong>18 days · Demo</strong>
        </div>

        <div class="between mt">
          <span class="muted">Usage today</span>
          <strong>₹128.00</strong>
        </div>
      </div>

      <button class="btn" onclick="topupForm()">
        ${icon("plus")} Record top-up
      </button>

    </section>

  </div>

  <section class="card panel mb">
    ${tabBar(
      ["Transactions","Call charges","Top-ups","Alert settings"],
      "billingTab"
    )}
  </section>

  <div id="billingContent">
    ${ledgerTable(transactions)}
  </div>
  `;
}

function ledgerTable(records){
  return table(
    ["Date","Description","Type","Amount","Balance"],
    records.map(t=>`
      <tr>
        <td>${t[0]}</td>
        <td><strong>${t[1]}</strong></td>
        <td>${badge(t[2])}</td>
        <td class="${t[2]==="Credit"?"positive":""}">
          ${t[3]}
        </td>
        <td><strong>${t[4]}</strong></td>
      </tr>`)
  );
}

function billingTab(i){
  if(i===0){
    $("billingContent").innerHTML=ledgerTable(transactions);
  }

  if(i===1){
    $("billingContent").innerHTML=table(
      ["Call","Duration","Billed duration","Charge"],
      calls.slice(0,5).map((c,i)=>`
        <tr>
          <td class="mono">CALL-00${i+1}</td>
          <td>${c[3]}</td>
          <td>${["4 min","2 min","3 min","4 min","5 min"][i]}</td>
          <td>₹${[12,6,9,12,15][i]}.00</td>
        </tr>`),
      "Illustrative call charges"
    );
  }

  if(i===2){
    $("billingContent").innerHTML=
      ledgerTable(transactions.filter(t=>t[2]==="Credit"));
  }

  if(i===3){
    $("billingContent").innerHTML=`
      <section class="card panel">
        ${panelHead("Balance alerts")}
        <div class="stack mt">
          ${formField("Low-credit threshold","Amount in ₹","number","1000")}
          ${toggle("Low balance notifications","Notify administrators when credit is running low.",true)}
          ${toggle("One-day warning","Estimate remaining credit from usage.",true)}
          ${notice("A zero wallet balance does not automatically pause inbound calls.")}
          ${btn("Save settings","check","preview()","primary")}
        </div>
      </section>`;
  }

  refreshIcons();
}

function topupForm(){
  openModal("Record wallet top-up",`
    <div class="stack">

      ${notice("Administrator preview only. This does not process payments or credit a real wallet.")}

      ${info("Current sample balance","₹4,280.00")}

      <div class="form-group">
        <label>Top-up amount (₹)</label>
        <input class="field" type="number" min="0"
          placeholder="Enter amount"
          oninput="updateTopupPreview(this.value)">
      </div>

      ${formField("GST amount","As per invoice","number")}
      ${formField("Transaction reference","Payment reference")}
      ${formField("Internal note","Optional description")}

      <div class="between">
        <strong>Preview balance</strong>
        <h2 id="topupBalance">₹4,280.00</h2>
      </div>

    </div>
  `,"Preview top-up");
}

function updateTopupPreview(value){
  const amount=Math.max(0,Number(value)||0);

  $("topupBalance").textContent=
    new Intl.NumberFormat("en-IN",{
      style:"currency",currency:"INR"
    }).format(4280+amount);
}

const settingNames=[
  "General","Users & roles","Languages","Callback rules",
  "Ticket rules","Enquiry scoring","Notifications","Recordings",
  "Privacy","Audit history"
];

function settingsPage(){
  return `
  ${pageHead("Settings","Manage workspace preferences and business rules.")}

  <div class="settings-layout">

    <nav class="settings-nav">
      ${settingNames.map((s,i)=>`
        <button class="setting-link ${i===0?"active":""}"
          onclick="settingsTab(${i},this)">${s}</button>`).join("")}
    </nav>

    <section class="card panel" style="max-width:820px">
      <div id="settingsContent">${settingSection(0)}</div>
    </section>

  </div>`;
}

function settingsTab(i,el){
  document.querySelectorAll(".setting-link")
    .forEach(b=>b.classList.remove("active"));

  el.classList.add("active");
  $("settingsContent").innerHTML=settingSection(i);
  refreshIcons();
}

function settingSection(i){
  const sections=[
    `
      ${formField("Workspace name","Business name","text","CallDesk")}
      ${formField("Business contact","Business phone number")}
      ${selectField("Timezone",["Asia/Kolkata (IST)"])}
      ${selectField("Currency",["Indian Rupee (₹)"])}
      ${selectField("Date format",["21 Dec 2026","21/12/2026"])}
    `,
    `
      ${notice("Only authorised administrators should manage roles.")}
      ${staff.map(s=>info(s[0],badge(s[1]))).join("")}
      ${btn("Manage staff","users","go('staff')")}
    `,
    `
      ${notice("Language confirmation and testing are required before go-live.","warning")}
      ${selectField("Default language",["Not confirmed","Telugu","English","Hindi"])}
      ${toggle("Telugu","Example language — requires testing")}
      ${toggle("English","Example language — requires testing")}
      ${toggle("Hindi","Example language — requires testing")}
    `,
    `
      ${toggle("Automatic callbacks","Requires verified provider capabilities.")}
      ${formField("Calling starts","","time")}
      ${formField("Calling ends","","time")}
      ${formField("Maximum attempts","Not configured","number")}
      ${formField("Retry gap in minutes","Not configured","number")}
      ${formField("Maximum parallel calls","3","number")}
      ${toggle("Missed-call follow-ups","Create follow-ups for missed calls.")}
    `,
    `
      ${formField("Service deadline in hours","Not configured","number")}
      ${formField("Repeat-ticket merge window","Not configured","number")}
      ${toggle("Complaint escalation","Raise priority for urgent complaints.",true)}
      ${notice("Deadlines and ticket merging remain inactive until configured.")}
    `,
    `
      ${formField("House construction score","","number","45")}
      ${formField("Purchase or visit score","","number","50")}
      ${formField("Estimate requested bonus","","number","20")}
      ${formField("Visit time bonus","","number","15")}
      ${formField("Hot enquiry threshold","","number","70")}
      ${formField("Warm enquiry threshold","","number","40")}
      ${notice("Score values shown are proposed configuration examples.")}
    `,
    `
      ${toggle("Urgent complaints","Notify managers immediately.",true)}
      ${toggle("High-priority estimates","Notify the assigned staff member.",true)}
      ${toggle("Scheduled callbacks","Receive callback reminders.",true)}
      ${toggle("Low wallet balance","Notify administrators.",true)}
      ${toggle("Daily digest","Send a summary at a configured time.")}
    `,
    `
      ${selectField("Recording archive policy",
        ["Selected only","Flagged calls only","All calls"])}
      ${formField("Archive storage cap (MB)","","number","600")}
      ${toggle("Mask sensitive transcript details","Hide sensitive sequences in text.",true)}
      ${notice("Audio is not redacted by transcript masking.","warning")}
    `,
    `
      ${toggle("Mask phone numbers for viewers","Only show the last four digits.",true)}
      ${toggle("Restrict exports","Limit exports to authorised roles.",true)}
      ${notice("Erasing customer information is a sensitive administrative action.","warning")}
      ${btn("Review erasure policy","shield-check","preview()")}
    `,
    `
      ${[
        ["Catalog draft edited","Arun Kumar · 10:42 AM"],
        ["Ticket priority updated","Sana Reddy · 10:28 AM"],
        ["Staff account invited","Arun Kumar · Yesterday"],
        ["Wallet credit recorded","Administrator · 17 Dec"]
      ].map(a=>`
        <div class="list-row">
          <div class="icon-box">${icon("history")}</div>
          <div>
            <div class="row-title">${a[0]}</div>
            <div class="row-sub">${a[1]} · Sample</div>
          </div>
        </div>`).join("")}
    `
  ];

  return `
    ${panelHead(settingNames[i])}
    <div class="divider"></div>
    <div class="stack">
      ${sections[i]}
      ${i!==9?`
        <div class="flex">
          ${btn("Save changes","check","preview()","primary")}
          ${btn("Cancel","","render()")}
        </div>`:""}
    </div>`;
}

function setupPage(){
  const tasks=[
    ["Business information","Confirm your business details.","settings",true],
    ["Staff accounts","Invite the initial management team.","staff",true],
    ["Provider connections","Verify telephony and AI services.","agent",false],
    ["Branch details","Confirm addresses and phone numbers.","branches",false],
    ["Product knowledge","Verify prices, series and units.","catalog",false],
    ["Supported languages","Confirm and test supported languages.","settings",false],
    ["Staging test","Validate calls, tickets and callbacks.","agent",false],
    ["Production release","Authorised final deployment.","agent",false]
  ];

  return `
  ${pageHead(
    "Let's get your receptionist ready",
    "Complete the required steps before production launch.",
    btn("Back to overview","arrow-left","go('overview')")
  )}

  <div class="grid-main">

    <section class="card panel">
      ${panelHead("Setup checklist",badge("2 of 8 · Demo"))}

      <div class="progress mt" style="height:8px">
        <span style="width:25%"></span>
      </div>

      <div class="mt">
        ${tasks.map(t=>`
          <div class="list-row clickable" onclick="go('${t[2]}')">
            <div class="icon-box" style="${t[3]
              ?"background:#edf8f2;color:#187a52":""}">
              ${icon(t[3]?"circle-check":"circle")}
            </div>
            <div class="grow">
              <div class="row-title">${t[0]}</div>
              <div class="row-sub">${t[1]}</div>
            </div>
            ${icon("chevron-right")}
          </div>`).join("")}
      </div>
    </section>

    <div class="stack">

      <section class="agent-card" style="min-height:290px">
        <div>
          <div class="panel-title">${icon("audio-lines")} AI receptionist</div>
          <div class="agent-status">Setup in progress</div>
        </div>

        ${wave()}

        <div>
          <h2>Not ready for launch</h2>
          <p class="muted mt">
            Complete the remaining verification steps before enabling production.
          </p>
        </div>
      </section>

      <section class="card panel">
        ${panelHead("Launch requirements")}
        ${info("Business information",badge("Pending"))}
        ${info("Language testing",badge("Pending"))}
        ${info("Knowledge verification",badge("Pending"))}
        ${info("Provider checks",badge("Pending"))}
      </section>

    </div>

  </div>
  `;
}
</script>
```

</details>

---

# PART 7 — Login, page routing and final application startup

This is the final part. Append it directly underneath Part 6.

<details open>
<summary><strong>Login design and application initialisation</strong></summary>

```html
<script>
function loginPage(){
  return `
  <div class="login-layout">

    <section class="login-visual">

      <div class="flex">
        <div class="logo" style="background:#ffffff12">
          ${icon("audio-lines")}
        </div>
        <span class="wordmark">CallDesk</span>
      </div>

      <div>
        <h1>Every conversation.<br>In one place.</h1>

        <p>
          Manage customer enquiries, AI conversations,
          estimates and business knowledge from one calm workspace.
        </p>

        <div style="max-width:460px;margin-top:65px">
          ${wave()}
        </div>
      </div>

      <div style="color:#a4a8c2;font-size:12px">
        AI-powered business workspace
      </div>

    </section>

    <section class="login-form">

      <div class="login-inner">

        <div class="flex mb">
          <div class="logo">${icon("audio-lines")}</div>
          <div class="wordmark">CallDesk</div>
        </div>

        <div style="height:24px"></div>

        <h1>Welcome back</h1>

        <p class="muted" style="margin-top:8px">
          Sign in to your business workspace.
        </p>

        <div class="stack" style="margin-top:30px">

          ${formField("Email address","name@company.com","email")}

          <div class="form-group">
            <div class="between">
              <label>Password</label>
              <button class="link" onclick="forgotPassword()">
                Forgot password?
              </button>
            </div>

            <input class="field" type="password"
              placeholder="Enter your password"
              autocomplete="off">
          </div>

          <button class="btn primary" onclick="go('overview')">
            Open demo workspace ${icon("arrow-right")}
          </button>

          <p class="muted" style="text-align:center;font-size:12px">
            Design preview only. Do not enter real credentials.
          </p>

        </div>

      </div>

    </section>

  </div>`;
}

function forgotPassword(){
  openModal("Reset password",`
    <div class="stack">
      <p class="muted">
        Enter your registered email address to request a password reset.
      </p>
      ${formField("Email address","name@company.com","email")}
      ${notice("No email will be sent from this prototype.")}
    </div>
  `,"Preview request");
}

function render(){
  chartInstances.forEach(instance=>instance.destroy());
  chartInstances=[];

  const parts=location.hash.replace("#","").split("/");
  current=parts[0]||"overview";

  const recordId=Number(parts[1])||0;

  const pages={
    "overview":overview,
    "calls":callsPage,
    "call-detail":()=>callDetail(recordId),
    "tickets":ticketsPage,
    "followups":followupsPage,
    "contacts":contactsPage,
    "contact-detail":()=>contactDetail(recordId),
    "review":reviewPage,
    "analytics":analyticsPage,
    "catalog":catalogPage,
    "branches":branchesPage,
    "agent":agentPage,
    "staff":staffPage,
    "billing":billingPage,
    "settings":settingsPage,
    "setup":setupPage,
    "login":loginPage
  };

  if(!pages[current])current="overview";

  const names={
    "overview":"Overview",
    "calls":"Calls",
    "call-detail":"Conversation details",
    "tickets":"Tickets",
    "followups":"Follow-ups",
    "contacts":"Contacts",
    "contact-detail":"Customer profile",
    "review":"Review queue",
    "analytics":"Analytics",
    "catalog":"Product catalog",
    "branches":"Branches",
    "agent":"AI receptionist",
    "staff":"Staff & hours",
    "billing":"Billing",
    "settings":"Settings",
    "setup":"Setup checklist",
    "login":"Login"
  };

  document.body.classList.toggle("login-mode",current==="login");

  $("breadcrumb").textContent=names[current];

  document.title=names[current]+" — CallDesk";

  renderNavigation();

  $("content").innerHTML=pages[current]();

  refreshIcons();

  window.scrollTo({top:0,behavior:"instant"});

  requestAnimationFrame(()=>{
    if(current==="overview"||current==="analytics"){
      activityChart();
    }

    if(current==="analytics"){
      chart(
        "productsChart",
        "bar",
        ["Wires","Switches","Lighting","Sanitary","Fans"],
        [
          {label:"Enquiries",data:[286,245,176,128,92]}
        ]
      );
    }

    if(current==="billing"){
      chart(
        "billingChart",
        "bar",
        ["Tue","Wed","Thu","Fri","Sat","Sun","Mon"],
        [
          {label:"Usage (₹)",data:[62,84,110,76,132,128,128]}
        ]
      );
    }
  });
}

window.addEventListener("hashchange",render);

window.addEventListener("resize",()=>{
  if(window.innerWidth<=900){
    document.body.classList.remove("compact");
  }else{
    $("sidebar").classList.remove("mobile-open");
  }
});

document.addEventListener("click",e=>{
  if(
    window.innerWidth<=900&&
    $("sidebar").classList.contains("mobile-open")&&
    !$("sidebar").contains(e.target)&&
    !e.target.closest(".topbar")
  ){
    $("sidebar").classList.remove("mobile-open");
  }
});

render();
</script>

</body>
</html>
```

</details>

---

# How to explore the complete design

After combining all seven parts in the same HTML file, open it using your browser.

You can also directly open individual screens by changing the URL suffix.

| Page | URL |
|---|---|
| Dashboard | `index.html#overview` |
| Calls | `index.html#calls` |
| Conversation details | `index.html#call-detail/0` |
| Tickets | `index.html#tickets` |
| Follow-ups | `index.html#followups` |
| Contacts | `index.html#contacts` |
| Customer profile | `index.html#contact-detail/0` |
| Review queue | `index.html#review` |
| Reports | `index.html#analytics` |
| Catalog | `index.html#catalog` |
| Branches | `index.html#branches` |
| AI management | `index.html#agent` |
| Staff | `index.html#staff` |
| Billing | `index.html#billing` |
| Settings | `index.html#settings` |
| Setup checklist | `index.html#setup` |
| Login | `index.html#login` |

## Interactions you should try

- Click the sidebar navigation.
- Click the sidebar collapse button.
- Press **Ctrl + K** to open global search.
- Click a customer in the contacts table.
- Open the first call to see the sample transcript.
- Switch tickets between List and Board.
- Open a ticket and change its preview status.
- Click the notification bell.
- Try the product editing drawer.
- Explore the billing top-up calculator.
- Change settings categories.
- Open the AI agent behaviour and version tabs.
- Click your profile to access the login and setup screens.

# Where this fits into your actual software

Since you already have a functioning application running locally, use this HTML as a **visual reference implementation**, not as a replacement for your existing project.

Give your coding agent the resulting `index.html` file along with this instruction:

> Use this HTML prototype as the visual design reference for my existing CallDesk application. Recreate its design system, typography, spacing, cards, tables, sidebar, charts, drawers, forms, navigation and page composition within the existing frontend architecture.
>
> Do not replace my existing backend, database connections, authentication, permissions, Edge Functions, business rules, real-time subscriptions or production integrations.
>
> Replace all prototype sample records, charts, counts, balances, agent states and customer values with actual authorised application data. Implement proper loading, empty, error and unavailable states.
>
> Maintain the visual quality consistently across every page. Do not simply style the dashboard and leave the other pages unchanged.
>
> Optimise the application specifically for my 1366 × 768 laptop display as well as larger screens.
>
> First implement the global design system and Overview page. Compare the rendered result against the reference before proceeding with the remaining pages.

**One honest note:** I have written this prototype here, but I haven't executed or visually inspected it in a browser. It is a substantial frontend reference, not a browser-tested production release.

My recommendation is to open the Overview, Calls, Customer profile, AI receptionist, Billing and Login screens first. Those six screens will give you the clearest impression of the overall design direction before you make changes to your actual application. 
# AI Inbound Call Dashboard — Complete UI/UX Design Plan

**Design specification v1.0 · Based on your 39-page technical implementation plan**

I have gone through your complete software plan. This is not simply an AI calling dashboard. It combines an **AI receptionist, customer relationship management system, enquiry management, product knowledge management, staff operations, analytics and prepaid billing system.**

The interface needs to feel like expensive, professionally designed business software while remaining simple enough for a shop owner or non-technical employee to use every day.

My recommendation is a **premium, minimal, light-themed enterprise SaaS design** inspired by the clarity of Linear, Stripe Dashboard, Attio and modern business banking applications, while giving your software its own identity.

No unnecessary colours. No neon lights. No futuristic AI graphics. No distracting animations. No oversized cards wasting screen space.

The software should communicate professionalism, reliability and control.

---

# 1. Overall Design Direction

## Design concept: Quiet Intelligence

| Attribute | Design decision |
|---|---|
| Design style | Modern minimal enterprise SaaS |
| Theme | Light mode first |
| Primary colour | Deep refined blue |
| Background | Very light cool grey |
| Cards | Pure white |
| Typography | Inter |
| Icons | Lucide Icons |
| Corners | Soft 8–12px radius |
| Shadows | Extremely subtle |
| Navigation | Fixed collapsible sidebar |
| Information density | Medium, optimised for daily work |
| Animations | Short, functional transitions |
| Charts | Minimal, mostly monochromatic blue |
| Overall feeling | Premium, calm, trustworthy and efficient |

### Visual inspiration

- **Linear:** Navigation, spacing and interaction quality.
- **Stripe:** Financial information, tables and forms.
- **Attio:** Customer profiles and activity timelines.
- **Vercel:** Configuration screens and deployment controls.
- **Notion:** Readability and content organisation.

We will take inspiration from their usability principles, not copy their interfaces.

### Things we will strictly avoid

- Rainbow-coloured dashboard cards.
- Purple and pink AI gradients.
- Glowing buttons.
- Glassmorphism.
- Floating robot illustrations.
- Oversized welcome banners.
- Excessive rounded pill buttons.
- Colourful backgrounds behind every icon.
- Unnecessary pie charts.
- Heavy shadows.
- Excessive animations.
- Technical database terminology visible to normal staff.
- Making every piece of information look like a separate card.

**The premium feeling should come from typography, spacing, alignment, hierarchy and attention to detail.**

---

# 2. Complete Colour Palette

## 2.1 Primary brand colours

I recommend a mature, slightly muted blue as the single main brand colour.

| Colour | HEX | Usage |
|---|---|---|
| Primary 950 | `#172554` | Deep brand elements |
| Primary 900 | `#1E3A8A` | Strong selected elements |
| Primary 700 | `#1D4ED8` | Button hover |
| **Primary 600** | **`#2456D5`** | Main buttons, links, active controls |
| Primary 500 | `#3B6DE0` | Chart lines and indicators |
| Primary 200 | `#BFDBFE` | Selected borders |
| Primary 100 | `#DBEAFE` | Soft highlights |
| Primary 50 | `#EFF5FF` | Active navigation background |

Blue will appear mainly where users can interact or where information deserves emphasis.

## 2.2 Neutral colours

These colours will cover approximately 90% of the application.

| Token | HEX | Usage |
|---|---|---|
| App background | `#F7F8FA` | Main application canvas |
| Surface | `#FFFFFF` | Cards, sidebar, tables |
| Surface secondary | `#F9FAFB` | Table headers, nested sections |
| Surface hover | `#F3F5F8` | Hover states |
| Primary text | `#171B26` | Titles and important information |
| Body text | `#344054` | General content |
| Secondary text | `#596579` | Descriptions and metadata |
| Muted text | `#667085` | Supporting information |
| Border default | `#E4E7EC` | Cards, tables and dividers |
| Border strong | `#CBD2DC` | Stronger separation |
| Control outline | `#8792A3` | Form outlines requiring strong contrast |
| Disabled background | `#F2F4F7` | Disabled inputs |

## 2.3 Semantic colours

These colours communicate the state of something. They are not decorative colours.

| Status | Text | Background |
|---|---|---|
| Success / Active | `#166534` | `#ECFDF3` |
| Warning / Pending | `#92400E` | `#FFFAEB` |
| Danger / Urgent | `#B42318` | `#FEF3F2` |
| Information | `#1D4ED8` | `#EFF5FF` |
| Neutral / Closed | `#475467` | `#F2F4F7` |

### Colour distribution

- **75%** white and near-white surfaces.
- **15%** grey typography, borders and neutral elements.
- **7%** primary blue.
- **3%** meaningful status colours.

There should never be a situation where the dashboard looks like a collection of coloured boxes.

---

# 3. Typography System

## Primary font: Inter Variable

Inter is a strong choice for this application because the software contains large volumes of:

- Customer names.
- Phone numbers.
- Product prices.
- Ticket numbers.
- Timestamps.
- Financial information.
- AI-generated transcripts.
- Tables and reports.

It remains readable at small sizes without looking outdated.

### Font families

```css
--font-primary:
  "Inter", -apple-system, BlinkMacSystemFont,
  "Segoe UI", sans-serif;

--font-mono:
  "Geist Mono", "SFMono-Regular", monospace;

--font-indic:
  "Noto Sans Telugu", "Noto Sans Devanagari",
  sans-serif;
```

Use appropriate Indic font fallbacks for multilingual transcripts whenever those languages are supported.

## Typography hierarchy

| Element | Font size | Weight | Line height |
|---|---:|---:|---:|
| Page heading | 26px | 600 | 34px |
| Large financial value | 32px | 600 | 40px |
| Dashboard KPI number | 28px | 600 | 36px |
| Section heading | 18px | 600 | 26px |
| Card heading | 16px | 600 | 24px |
| Modal heading | 20px | 600 | 28px |
| Table primary text | 14px | 500 | 20px |
| Body text | 14px | 400 | 22px |
| Sidebar navigation | 14px | 500 | 20px |
| Button label | 14px | 500 | 20px |
| Form label | 13px | 500 | 20px |
| Supporting text | 13px | 400 | 20px |
| Badge | 12px | 500 | 18px |
| Transcript | 15px | 400 | 25px |
| Technical identifier | 12px | 400 | 18px |

### Typography rules

- Avoid unnecessary bold text.
- Use sentence case instead of ALL CAPS for headings.
- Use slightly negative letter spacing for large headings.
- Use tabular numbers for prices, durations and financial data.
- Keep paragraphs short.
- Never make important information light grey.
- Use monospace only for identifiers, versions and technical values.

Examples:

```text
Today                         26px / 600

128                           28px / 600
Inbound calls                 14px / 500
12 more than yesterday        13px / 400
```

---

# 4. Spacing, Borders and Elevation

## 4.1 Spacing system

Use a consistent 4px-based spacing system.

| Token | Size | Usage |
|---|---:|---|
| 1 | 4px | Icon and label adjustments |
| 2 | 8px | Related controls |
| 3 | 12px | Small component spacing |
| 4 | 16px | Card content spacing |
| 5 | 20px | Card padding |
| 6 | 24px | Section spacing |
| 8 | 32px | Page margins |
| 10 | 40px | Major section separation |
| 12 | 48px | Large separation |

## 4.2 Border radius

| Component | Radius |
|---|---:|
| Buttons | 8px |
| Inputs | 8px |
| Dropdowns | 8px |
| Small cards | 10px |
| Main dashboard cards | 12px |
| Tables | 12px |
| Modals | 14px |
| Tooltips | 6px |
| Status badges | 6px |
| User avatars | 50% |

Avoid unnecessarily rounded 20–30px cards. They make business software feel more like a consumer mobile app.

## 4.3 Shadows

```css
--shadow-card:
  0 1px 2px rgba(16, 24, 40, 0.035);

--shadow-dropdown:
  0 4px 12px rgba(16, 24, 40, 0.08);

--shadow-modal:
  0 16px 48px rgba(16, 24, 40, 0.14);

--shadow-drawer:
  -8px 0 32px rgba(16, 24, 40, 0.08);
```

Cards should primarily be separated by borders, not shadows.

---

# 5. Main Application Layout

The application should use a professional desktop-first layout that also works beautifully on tablets and mobile devices.

## Desktop dimensions

| Element | Specification |
|---|---:|
| Expanded sidebar | 236px |
| Collapsed sidebar | 68px |
| Top navigation height | 64px |
| Main content horizontal padding | 32px |
| Main content vertical padding | 28px |
| Grid columns | 12 |
| Grid gap | 20px |
| Preferred desktop width | 1440px |
| Maximum main content width | 1680px |
| Standard card padding | 20px |
| Table row height | 56–64px |
| Standard input height | 40px |
| Standard button height | 38–40px |

## Overall layout wireframe

```text
┌─────────────────────┬─────────────────────────────────────────────────────┐
│                     │                                                     │
│  Logo  CallDesk     │  Search calls, contacts, tickets...     Bell   JD   │
│                     │                                                     │
├─────────────────────┼─────────────────────────────────────────────────────┤
│                     │                                                     │
│  WORKSPACE          │  Today                             + New ticket     │
│                     │  Thursday, 17 December 2026                         │
│  Today              │                                                     │
│  Calls              │  ┌───────────┐ ┌───────────┐ ┌───────────┐ ┌──────┐│
│  Tickets        12  │  │           │ │           │ │           │ │      ││
│  Follow-ups      6  │  │    128    │ │    12     │ │     6     │ │   8  ││
│  Contacts           │  │   Calls   │ │ Estimates │ │ Callbacks │ │Visits││
│                     │  └───────────┘ └───────────┘ └───────────┘ └──────┘│
│  INTELLIGENCE       │                                                     │
│                     │  ┌──────────────────────────────┐ ┌────────────────┐│
│  Review queue    4  │  │                              │ │                ││
│  Reports            │  │    Needs attention           │ │  Callbacks     ││
│                     │  │                              │ │                ││
│  KNOWLEDGE          │  │    Priority work queue       │ │  Due today     ││
│                     │  │                              │ │                ││
│  Product catalog    │  │                              │ │                ││
│  Branches           │  └──────────────────────────────┘ └────────────────┘│
│                     │                                                     │
│  MANAGEMENT         │  ┌──────────────────────────────┐ ┌────────────────┐│
│                     │  │                              │ │                ││
│  AI agent           │  │    Recent calls              │ │  Planned visits││
│  Staff & hours      │  │                              │ │                ││
│  Billing            │  │                              │ │                ││
│  Settings           │  └──────────────────────────────┘ └────────────────┘│
│                     │                                                     │
│  ● Agent active     │                                                     │
└─────────────────────┴─────────────────────────────────────────────────────┘
```

*CallDesk is a placeholder product name. All dashboard counts, customer names, monetary examples and operational states below are illustrative design data, not confirmed client information.*

---

# 6. Sidebar Design

The sidebar should be white, not dark navy or black.

This makes the application feel more spacious and creates a consistent visual experience across all pages.

## Sidebar structure

| Group | Navigation item | Lucide icon |
|---|---|---|
| Workspace | Today | `LayoutDashboard` |
| Workspace | Calls | `PhoneIncoming` |
| Workspace | Tickets | `Tickets` |
| Workspace | Follow-ups | `CalendarClock` |
| Workspace | Contacts | `Users` |
| Intelligence | Review queue | `ListChecks` |
| Intelligence | Reports | `ChartNoAxesCombined` |
| Knowledge | Product catalog | `Package` |
| Knowledge | Branches | `Store` |
| Management | AI agent | `AudioLines` |
| Management | Staff & hours | `ContactRound` |
| Management | Billing | `Wallet` |
| Management | Settings | `Settings2` |

### Sidebar component styling

- White background.
- 1px right border.
- 16px internal horizontal padding.
- 40px navigation item height.
- 18px outline icons.
- 8px active navigation radius.
- 24px gap between navigation groups.
- Small, muted group labels.
- Smooth collapse and expand.

### Active navigation item

```text
┌────────────────────────────┐
│  ▦   Today                 │
└────────────────────────────┘
```

- Background: `#EFF5FF`
- Text: `#1D4ED8`
- Icon: `#1D4ED8`
- Weight: 600

### Notification counts

Only show counts for things requiring action.

```text
Tickets                  12
Follow-ups                6
Review queue              4
```

Do not put unnecessary counters beside every menu item.

### Sidebar bottom

```text
────────────────────────────

●  AI agent active
   Version 12

────────────────────────────

JD  John Doe
    Administrator         ⌄
```

The agent status must reflect actual deployment information. If its latest status cannot be verified, display **Status unavailable**, rather than showing a misleading green indicator.

---

# 7. Top Navigation Bar

The top navigation must remain clean across all screens.

```text
┌─────────────────────────────────────────────────────────────────────────┐
│                                                                         │
│  ☰   [ Search calls, contacts, tickets...       Ctrl K ]   ₹4,850   🔔 JD│
│                                                                         │
└─────────────────────────────────────────────────────────────────────────┘
```

### Left side

- Sidebar collapse button.
- Global search.

### Right side

- Wallet balance, where permitted.
- Notification bell with unread count.
- Profile avatar and dropdown.

### Global search

The user should be able to search by:

- Customer name.
- Phone number.
- Ticket number.
- Product brand.
- Product series.
- Branch.
- Call identifier.

Search opens a keyboard-friendly command palette.

```text
┌────────────────────────────────────────────────────┐
│ Search everything...                          Esc │
├────────────────────────────────────────────────────┤
│                                                    │
│ Contacts                                           │
│   RK   Ravi Kumar                     •••• 4521    │
│                                                    │
│ Tickets                                            │
│   T-1042   Electrical estimate request              │
│                                                    │
│ Products                                           │
│   Legrand / Myrius                                 │
│                                                    │
│ Recent searches                                    │
│   Lighting branch                                  │
│                                                    │
└────────────────────────────────────────────────────┘
```

Keyboard shortcut: `Ctrl + K` or `Cmd + K`.

Search results must respect user roles and phone-number masking.

---

# 8. Today Dashboard — Most Important Screen

This should be the most thoughtfully designed screen in the application.

The biggest mistake would be to make this page a large collection of charts.

Your client does not open the dashboard primarily to admire analytics. They open it to understand:

1. Who needs to be called?
2. Which customers want estimates?
3. Are there any complaints?
4. Who is planning to visit?
5. Did the AI make any mistakes?
6. Is the AI answering calls?
7. Is there sufficient wallet balance?

The dashboard should answer these questions immediately.

## 8.1 Page header

```text
Today                                              + New ticket

Thursday, 17 December 2026 · IST
```

No large greeting banner. No decorative background. No animated AI illustration.

A small secondary line can show the latest data refresh when useful.

---

## 8.2 Row one — Summary cards

Four equal-width cards.

```text
┌─────────────────────┐ ┌─────────────────────┐
│ Inbound calls    ↙  │ │ Estimates waiting  ▤│
│                     │ │                     │
│ 128                 │ │ 12                  │
│                     │ │                     │
│ 12 more than        │ │ 4 unassigned        │
│ yesterday so far    │ │                     │
└─────────────────────┘ └─────────────────────┘

┌─────────────────────┐ ┌─────────────────────┐
│ Callbacks due    ◷  │ │ Planned visits    ⌂ │
│                     │ │                     │
│ 6                   │ │ 8                   │
│                     │ │                     │
│ 2 need a time       │ │ Across 3 branches   │
└─────────────────────┘ └─────────────────────┘
```

### Card specifications

| Property | Value |
|---|---|
| Background | White |
| Border | 1px solid `#E4E7EC` |
| Radius | 12px |
| Minimum height | 136px |
| Padding | 20px |
| Icon | 18px, neutral grey |
| Number | 28px, weight 600 |
| Label | 14px, weight 500 |
| Description | 13px, weight 400 |

### Card behaviour

Every metric card opens its corresponding filtered page.

| Card | Click action |
|---|---|
| Inbound calls | Calls filtered to today |
| Estimates waiting | Active estimate tickets |
| Callbacks due | Follow-ups due today |
| Planned visits | Planned visits list |

Do not display percentage changes if there is insufficient historical data. Compare calls against the same elapsed period yesterday, not a complete previous day.

---

## 8.3 Row two — Needs attention and callbacks

Use an 8-column / 4-column split.

### Left card: Needs attention

This is the primary operational component.

```text
┌───────────────────────────────────────────────────────────────┐
│ Needs attention                                 View all  →   │
│                                                               │
│ All  9     Urgent  2     Estimates  5     Complaints  2       │
├───────────────────────────────────────────────────────────────┤
│                                                               │
│  !  Delivery complaint                              Urgent    │
│     Ravi Kumar · T-1042                    12 min ago      ›   │
│                                                               │
├───────────────────────────────────────────────────────────────┤
│                                                               │
│  ▤  House electrical estimate                         High    │
│     Suresh Rao · Madhurawada               25 min ago      ›   │
│                                                               │
├───────────────────────────────────────────────────────────────┤
│                                                               │
│  ▤  Plumbing material estimate                        High    │
│     Kiran Kumar · Outside Vizag            40 min ago      ›   │
│                                                               │
├───────────────────────────────────────────────────────────────┤
│                                                               │
│  □  Confirm Finolex wire price                       Normal    │
│     Anil Sharma · Unassigned                1 hr ago       ›   │
│                                                               │
└───────────────────────────────────────────────────────────────┘
```

### Features

- Maximum five rows on the dashboard.
- Priority badge.
- Customer name.
- Ticket ID.
- Short meaningful summary.
- Time since creation.
- Assignee where applicable.
- Click to open ticket detail drawer.
- View all opens the filtered ticket list.

### Priority order

1. Urgent complaints and urgent tickets.
2. Overdue tickets, if due times are configured.
3. High-priority estimate requests and complaints.
4. Tickets approaching their configured deadline.
5. Other pending work.

No fake deadlines when the client has not configured due times.

### Right card: Callbacks

```text
┌────────────────────────────────┐
│ Callbacks             View all │
│                                │
│ Today · 6                      │
│                                │
│ 10:30 AM                       │
│ Ravi Kumar                     │
│ Switch price confirmation      │
│ [ Call now ]              •••  │
│ ────────────────────────────── │
│ 11:00 AM                       │
│ Suresh Rao                     │
│ Construction estimate          │
│ [ Call now ]              •••  │
│ ────────────────────────────── │
│ Needs a time                   │
│ Kiran Kumar                    │
│ “Call me in the evening”       │
│ [ Set time ]              •••  │
└────────────────────────────────┘
```

Show the actual requested wording when the callback time is unclear.

The user should not have to open five screens just to return a customer call.

---

## 8.4 Row three — Recent calls and planned visits

### Recent calls

```text
┌─────────────────────────────────────────────────────────────────┐
│ Recent calls                                      All calls  →  │
├─────────────────────────────────────────────────────────────────┤
│ Customer        Enquiry             Outcome          Time       │
├─────────────────────────────────────────────────────────────────┤
│ Ravi Kumar      House estimate      Ticket created   10:42 AM   │
│ Anil Sharma     Switch prices       Info given       10:38 AM   │
│ Kiran Rao       Branch address      Info given       10:31 AM   │
│ Suresh          Lighting            Visit planned    10:25 AM   │
│ Unknown caller  —                   Abandoned        10:21 AM   │
└─────────────────────────────────────────────────────────────────┘
```

Show the most recent five to eight completed calls.

### Planned visits

```text
┌─────────────────────────────────┐
│ Planned visits        View all  │
│                                 │
│ Lighting branch                 │
│ Ravi Kumar                      │
│ “Today around 4 PM”             │
│                                 │
│ ─────────────────────────────── │
│ Head office                     │
│ Anil Sharma                     │
│ “After lunch”                   │
│                                 │
│ ─────────────────────────────── │
│ Jaguar exclusive store          │
│ Kiran                           │
│ Time not specified              │
└─────────────────────────────────┘
```

A planned visit is not a confirmed sale or ticket. The UI must preserve that distinction.

---

## 8.5 Row four — Review and operational information

Three compact cards.

| Card | Information |
|---|---|
| Call review | Flagged calls, price mismatches, negative sentiment |
| Missed & transfers | Abandoned calls, provider-only missed calls, possible failed transfers |
| Unanswered questions | Questions the AI could not answer, with links to source calls |

A manager can use these cards to improve the product catalog and AI instructions.

## 8.6 Conditional alert banners

These should appear only when necessary.

```text
┌────────────────────────────────────────────────────────────────────┐
│ !  Wallet balance is low. Approximately one day of credit remains. │
│                                              View billing  →       │
└────────────────────────────────────────────────────────────────────┘
```

Other banner types:

- Agent paused.
- Knowledge changes not yet released.
- Required language testing incomplete.
- Dashboard data temporarily unavailable.
- Callback dispatch unavailable.
- Capacity approaching configured limit.

Do not permanently show five different alert banners. Group lower-priority alerts into a compact notification summary.

---

# 9. Calls Management Page

The Calls section should feel like a polished professional data-management tool.

## Layout

```text
Calls                                              [ Export CSV ]

View and review your customer conversations.

All calls     Inbound     Outbound     Flagged     Archived

[ Search calls... ]    [ Date ] [ Outcome ] [ Filters ] [ Columns ]

┌────────────────────────────────────────────────────────────────────┐
│ Customer     Intent        Outcome       Duration    Time      ⋮   │
├────────────────────────────────────────────────────────────────────┤
│ Ravi Kumar   Estimate      Ticket made   03:42       10:42 AM  ›   │
│ Anil Rao     Price         Info given    01:20       10:37 AM  ›   │
│ Suresh       Complaint     Transferred   04:12       10:29 AM  ›   │
│ Unknown      —             Abandoned     00:06       10:25 AM  ›   │
└────────────────────────────────────────────────────────────────────┘

Showing 1–25 of 1,280                             ‹ Previous  Next ›
```

## Default table columns

- Customer.
- Call intent.
- Product or category.
- Outcome.
- Duration.
- Date and time.
- Review indicator.
- Actions.

## Optional columns

- Language.
- Sentiment.
- Direction.
- Brand.
- Ticket ID.
- Call charge.
- Agent version.
- Catalog version.

### Filter panel

Clicking **Filters** opens a right-side panel.

- Date range.
- Call direction.
- Intent.
- Outcome.
- Product category.
- Brand.
- Site inside/outside Vizag/unknown.
- Sentiment.
- Language.
- Transferred.
- Flagged for review.
- Recording archive state.

Applied filters appear as removable chips above the table.

```text
[ Last 7 days × ] [ Switches × ] [ Flagged × ]    Clear all
```

### Important UX behaviour

- Preserve filters when returning from call details.
- Preserve scroll position.
- Do not move table rows while someone is interacting with them.
- If new calls arrive, show a small **3 new calls** indicator.
- Support 25, 50 or 100 rows per page.

---

# 10. Individual Call Details Page

This should be one of the signature screens of your software.

It should make it easy to understand an entire conversation without listening to the full recording.

## Layout

```text
Calls / Call details

Ravi Kumar                                  [ Archive ] [ ••• ]
•••• 4521 · Inbound call · 10:42 AM

──────────────────────────────────────────────────────────────────

┌───────────────────────────────────────┐ ┌────────────────────────┐
│                                       │ │ Call information       │
│ AI summary                            │ │                        │
│                                       │ │ Duration       03:42   │
│ Customer requested electrical goods   │ │ Language       Telugu  │
│ for a new house in Madhurawada and    │ │ Sentiment      Neutral │
│ requested a cost estimate.            │ │ Intent         Estimate│
│                                       │ │ Outcome        Ticket  │
├───────────────────────────────────────┤ │                        │
│                                       │ └────────────────────────┘
│ Call recording                        │
│                                       │ ┌────────────────────────┐
│ ▶  ━━━┃━━━━━━━━━━━━━━━━  01:12 / 03:42│ │ Customer               │
│                  -15s  +15s   1.0x    │ │ Ravi Kumar             │
│                                       │ │ Score 85 / 100 · Hot   │
├───────────────────────────────────────┤ │ View profile →         │
│                                       │ └────────────────────────┘
│ Transcript                            │
│                                       │ ┌────────────────────────┐
│ [ Search transcript... ]              │ │ Linked ticket          │
│                                       │ │ T-1042                 │
│ AI assistant                          │ │ Estimate request       │
│ Namaste, how can I help you?          │ │ High · Open            │
│                                       │ │ View ticket →          │
│ Customer                              │ └────────────────────────┘
│ I need electrical materials for...    │
│                                       │ ┌────────────────────────┐
│ AI assistant                          │ │ Billing                │
│ Where is your construction site?      │ │ Billed minutes    4    │
│                                       │ │ Charge            ₹—   │
└───────────────────────────────────────┘ └────────────────────────┘
```

### Layout ratio

- Left: 8 columns.
- Right: 4 columns.
- Sticky recording player while scrolling through long transcripts.

## 10.1 AI summary card

Use a white surface with a subtle grey section divider.

Do not use a purple gradient or a large sparkle icon to indicate AI.

Contents:

- One-sentence summary.
- Caller intent.
- Important requirements.
- Outcome.
- Unanswered questions.
- Review reason, if any.

## 10.2 Audio player

Professional, minimal audio player with:

- Play/pause.
- Actual audio progress.
- Seek control.
- Current time.
- Total duration.
- Skip backwards 15 seconds.
- Skip forwards 15 seconds.
- Playback speed.
- Archive action.
- Volume control on desktop.

Use a waveform only if it can be generated from the actual audio. Otherwise, use a simple progress bar.

### Audio states

- Ready to play.
- Loading recording.
- Recording unavailable.
- Archived.
- Archiving.
- Access restricted.

Recordings should load on demand, matching your backend plan.

## 10.3 Transcript design

Use a readable conversation layout instead of colourful chat bubbles.

```text
AI assistant

Which products are you looking for?

Customer

I am constructing a house and need switches
and wiring for two floors.

AI assistant

Could you tell me where your site is located?
```

Features:

- Search within transcript.
- Original language / English, when both are available.
- Highlight search results.
- Copy permitted text.
- Speaker labels.
- Timestamp navigation when reliable turn timestamps are available.
- Sensitive data masking.
- Expand long conversations.

## 10.4 Extracted information

Display structured information in meaningful sections.

```text
Construction enquiry

Customer name            Ravi Kumar
Site location            Madhurawada
Inside Vizag             Yes
Estimate requested       Yes
Requirements             Switches and electrical wiring
Quantity                 12 boxes
```

Hide irrelevant empty sections instead of displaying a long list of empty fields.

## 10.5 Price verification card

A particularly important feature for your application.

```text
Price verification                              Needs review

Product                    Quoted        Published

Example series             ₹45/unit      ₹40/unit

Catalog used on call: v8

The quoted price differs from the published price.

[ Review conversation ]             [ Mark reviewed ]
```

Always compare against the catalog version used during that specific call, not the latest draft catalog.

## 10.6 Transfer verification

```text
Transfer verification

The call was transferred to a staff member.
Was the transfer answered?

[ Yes, answered ]   [ No, unanswered ]   [ Not sure ]
```

Do not automatically show a transfer as successfully answered if the provider only confirms the transfer occurred.

---

# 11. Ticket Management

Tickets should be designed as a dedicated operational workspace.

The user should be able to switch between:

- List view.
- Board view.

**List view should be the default**, because staff can scan more information and manage larger volumes efficiently.

## 11.1 Tickets header

```text
Tickets                                             + New ticket

All tickets   My tickets   Unassigned   Estimates   Complaints

[ Search tickets... ]   [ Priority ] [ Assignee ] [ Filters ]

                                      [ List ] [ Board ]
```

## 11.2 List view

| Ticket | Customer | Type | Priority | Status | Assigned |
|---|---|---|---|---|---|
| T-1042 | Ravi Kumar | Estimate | High | Open | Unassigned |
| T-1041 | Anil Rao | Complaint | Urgent | In progress | Priya |
| T-1040 | Suresh | Product | Normal | Waiting | Kiran |

## 11.3 Board view

```text
Open  8           In progress  4       Waiting  3       Resolved  12

┌──────────────┐  ┌──────────────┐    ┌──────────────┐  ┌─────────────┐
│ T-1042       │  │ T-1038       │    │ T-1027       │  │ T-1012      │
│              │  │              │    │              │  │             │
│ Electrical   │  │ Confirm wire │    │ Customer     │  │ Estimate    │
│ estimate     │  │ availability │    │ confirmation │  │ completed   │
│              │  │              │    │              │  │             │
│ Ravi Kumar   │  │ Anil Rao     │    │ Suresh       │  │ Kiran       │
│              │  │              │    │              │  │             │
│ High     JD  │  │ Normal   PR  │    │ Normal   AK  │  │ Won     PR  │
└──────────────┘  └──────────────┘    └──────────────┘  └─────────────┘
```

Board columns:

1. Open.
2. In progress.
3. Waiting for customer.
4. Resolved.
5. Closed.

Provide horizontal scrolling when necessary.

### Ticket card design

- Width: minimum 260px.
- Padding: 16px.
- Border radius: 10px.
- White surface.
- Ticket ID in muted monospace.
- Maximum two lines of summary.
- Customer name.
- Priority badge.
- Assigned staff avatar.
- Due date only if configured.
- Repeat-call indicator when applicable.

Allow drag-and-drop where authorised, but also include an accessible status dropdown.

---

# 12. Ticket Detail Drawer

For day-to-day work, staff should not have to leave the ticket list every time they inspect an enquiry.

Clicking a ticket opens a **560–640px right-side drawer**.

```text
┌───────────────────────────────────────────────┐
│ T-1042                   Open in full page  × │
│                                               │
│ House electrical estimate                     │
│                                               │
│ [ High ]                  [ Open          ⌄ ]  │
│                                               │
│ Assigned to               [ Select staff  ⌄ ]  │
│                                               │
│ ───────────────────────────────────────────── │
│                                               │
│ Customer                                      │
│ Ravi Kumar                                    │
│ •••• 4521                                     │
│                                               │
│ ───────────────────────────────────────────── │
│                                               │
│ Estimate details                              │
│                                               │
│ Construction site        Madhurawada          │
│ Inside Vizag             Yes                  │
│ Estimate requested       Yes                  │
│                                               │
│ Requirements                                  │
│ Electrical wiring and switches for two floors.│
│                                               │
│ ───────────────────────────────────────────── │
│                                               │
│ Activity                                      │
│                                               │
│ ● Ticket created from inbound call            │
│ │                                             │
│ ● Assigned to Priya                           │
│ │                                             │
│ ● Customer requested a revised estimate      │
│                                               │
│ [ Add an internal note...                   ] │
│                                               │
├───────────────────────────────────────────────┤
│ [ Schedule follow-up ]       [ Resolve ticket ]│
└───────────────────────────────────────────────┘
```

## Estimate resolution modal

```text
Resolve estimate request

What was the outcome?

○ Won
○ Lost
○ No response

Resolution note

[                                              ]
[                                              ]

                    [ Cancel ]   [ Resolve ticket ]
```

For estimate requests, the outcome should be required before finalising the resolution.

### Outside Vizag handling

```text
!  Site outside Vizag

This enquiry requires a staff decision.
The customer has not been refused service.
```

The UI must not interpret an outside-Vizag flag as an automatic rejection.

---

# 13. Contacts — Customer CRM

The Contacts page should feel like a lightweight, professional CRM instead of a phonebook.

## 13.1 Contacts list

```text
Contacts                                          + Add contact

All contacts   Hot enquiries   VIP   Visit planned   Blocked

[ Search by name or number... ]           [ Filters ] [ Columns ]
```

### Columns

- Customer.
- Phone.
- Enquiry score.
- Latest enquiry.
- Total calls.
- Open tickets.
- Last interaction.
- Tags.

## 13.2 Customer profile

Use a two-column layout.

```text
┌──────────────────────────┐ ┌────────────────────────────────────────┐
│                          │ │                                        │
│          RK              │ │ Activity                               │
│                          │ │                                        │
│ Ravi Kumar               │ │ All   Calls   Tickets   Notes   Tasks  │
│ •••• 4521                │ │                                        │
│                          │ │ ────────────────────────────────────── │
│ [ Call ] [ Add note ]    │ │                                        │
│                          │ │ Today                                  │
│ ──────────────────────── │ │                                        │
│                          │ │ ● Inbound call · 03:42                 │
│ Customer information     │ │ │ Requested house construction        │
│                          │ │ │ estimate.                            │
│ Language       Telugu    │ │ │                                      │
│ Calls          5         │ │ ● Ticket T-1042 created                │
│ Open tickets   1         │ │ │ High priority estimate request       │
│                          │ │ │                                      │
│ ──────────────────────── │ │ ● Internal note added                  │
│                          │ │   Customer needs a callback.           │
│ Enquiry score            │ │                                        │
│                          │ │ Yesterday                              │
│ 85 / 100       Hot       │ │                                        │
│ ━━━━━━━━━━━━━━━━─────    │ │ ● Product price enquiry                │
│                          │ │                                        │
│ View score breakdown  →  │ │                                        │
└──────────────────────────┘ └────────────────────────────────────────┘
```

## 13.3 Enquiry score card

Do not use a large speedometer animation or colourful circular gauge.

Use a simple numerical value and a thin horizontal progress bar.

```text
Enquiry score

85 / 100                                    Hot

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━─────

Score breakdown

House construction                         +45
Estimate requested                         +20
Quantity provided                          +10
Call longer than 60 seconds                +10

Total                                       85
```

Score bands based on your proposed scoring system:

| Score | Label |
|---|---|
| 70–100 | Hot |
| 40–69 | Warm |
| 1–39 | Cold |
| 0 | Closed |

The score breakdown must reflect the actual configured weights rather than hardcoded values.

### Additional customer actions

- Edit contact.
- Mark as VIP.
- Manage tags.
- View aliases.
- Merge duplicate contacts.
- Lock score with reason.
- Block caller.
- Mark do not call.
- Erase personal data, restricted to authorised users.

**Do not call** should be visually distinct from **Blocked** because these actions have different consequences.

---

# 14. Follow-ups and Callback Management

This screen should behave like a simple task manager.

## 14.1 Layout

```text
Follow-ups                                      + New follow-up

Today       Upcoming       Needs a time       Missed       Completed

[ Search... ]           [ Type ] [ Assigned to ] [ Mode ]

Due now
───────────────────────────────────────────────────────────────────

10:30 AM    Ravi Kumar          Estimate follow-up
            Manual              [ Call now ] [ Snooze ] [ ••• ]

11:00 AM    Kiran Rao           Product confirmation
            Automatic           Scheduled

Later today
───────────────────────────────────────────────────────────────────

03:30 PM    Suresh              Switch enquiry
            Manual              [ Call now ] [ Snooze ] [ ••• ]
```

## Follow-up row information

- Scheduled time.
- Customer name.
- Original requested wording.
- Reason.
- Linked ticket.
- Callback mode.
- Number of attempts, if applicable.
- Assignee.
- Current status.
- Quick actions.

## Follow-up actions

- Call now.
- Snooze.
- Set a time.
- Reassign.
- Add note.
- Mark complete.
- Cancel.

### Snooze dropdown

```text
Snooze until

15 minutes
30 minutes
1 hour
Later today
Tomorrow
Custom date and time
```

### Adjusted callback time

```text
Scheduled for: Tomorrow, 10:00 AM

Requested: “Call me tonight at 9.”

Time adjusted to the next permitted callback window.
```

### Important business rules

- Manual callbacks are the default.
- Automatic calling must not appear enabled until configured and supported.
- Do-not-call contacts cannot be dialled.
- Vague requests receive a **Needs a time** label.
- A newer callback replacing an older request must be visible in history.
- During dialling, prevent a second click from starting a duplicate call.
- Show the reason when an action is unavailable.

---

# 15. Review Queue

I strongly recommend giving the review queue its own sidebar item because AI quality monitoring is an important part of your product.

This can become one of the strongest differentiators of the software.

## Page layout

```text
Review queue

Review conversations that may require human attention.

All    Price issues    Complaints    Transfers    Missing details

┌──────────────────────────────────────────────────────────────────┐
│ Review reason       Customer       Call time       Action        │
├──────────────────────────────────────────────────────────────────┤
│ Price mismatch      Ravi Kumar     10:32 AM        Review  →     │
│ Negative sentiment  Anil Sharma    10:18 AM        Review  →     │
│ Possible failed     Suresh         09:55 AM        Review  →     │
│ transfer                                                         │
│ Missing extraction  Unknown        09:41 AM        Review  →     │
└──────────────────────────────────────────────────────────────────┘
```

### Review categories

- Quoted price mismatch.
- Price not in published catalog.
- Negative sentiment.
- Complaint.
- High urgency.
- Missing extracted answers.
- Invalid extracted values.
- Possible failed transfer.
- Unclear conversation.
- Possible spam or abuse.

## Individual review workspace

```text
┌─────────────────────────┬──────────────────────────────────────┐
│ Review queue            │ Selected conversation                │
│                         │                                      │
│ Price mismatch          │ Why this was flagged                  │
│ Ravi Kumar              │                                      │
│                         │ The quoted price differs from the    │
│ Negative sentiment      │ price published for this call.       │
│ Anil                    │                                      │
│                         │ Recording                             │
│ Possible failed transfer│ Transcript                            │
│ Suresh                  │ Extracted information                 │
│                         │                                      │
│                         │ [ Correct outcome ] [ Mark reviewed ]│
└─────────────────────────┴──────────────────────────────────────┘
```

The user can review multiple calls without repeatedly navigating back to the main list.

---

# 16. Product Catalog

This screen is especially important because incorrect pricing directly affects your client's customers.

The catalog should feel more like a clean spreadsheet with powerful editing than an e-commerce product gallery.

**Do not use product image cards.** The core purpose is managing verified product knowledge.

## 16.1 Main catalog page

```text
Product catalog                         [ Import CSV ] [ + Add item ]

Manage the product information available to your AI agent.

┌────────────────────────────────────────────────────────────────────┐
│ !  Your AI agent is using an earlier catalog version.               │
│    4 changes are waiting to be published.                           │
│                                     [ Review changes ] [ Publish ] │
└────────────────────────────────────────────────────────────────────┘

All products    Switches    Wires    Needs confirmation    History

[ Search brand or series... ]                    [ Brand ] [ Status ]

┌────────────────────────────────────────────────────────────────────┐
│ Brand        Series      Price        Unit        Status           │
├────────────────────────────────────────────────────────────────────┤
│ Legrand      Allzy       ₹23          Not set     Needs confirmation│
│ Legrand      Mylinc      ₹36          Not set     Needs confirmation│
│ Schneider    Zencelo     ~₹220        Not set     Needs confirmation│
│ Finolex      Gold        —            —           Needs confirmation│
│ Polycab      Etira       —            —           Needs confirmation│
└────────────────────────────────────────────────────────────────────┘
```

The above entries reflect the draft details from your script. They are not treated as approved quotation data.

## 16.2 Catalog summary strip

Instead of four large statistic cards, use one horizontal summary bar.

```text
Total items          Confirmed          Need confirmation       Draft changes

24                   15                 9                       4
```

## 16.3 Product edit drawer

```text
Edit product                                      ×

Product details

Category
[ Switches                                    ⌄ ]

Brand
[ Legrand                                       ]

Series
[ Allzy                                         ]

Price                         Price unit
[ ₹ 23                  ]     [ Select unit    ⌄ ]

□ This is an approximate price

──────────────────────────────────────────────────

Agent behaviour

□ Recommended product
□ Available on request

Additional notes
[                                              ]
[                                              ]

──────────────────────────────────────────────────

Confirmation

□ I have verified the product details and price unit.

! The agent will not quote this price until
  the unit is confirmed and the catalog is released.

                       [ Cancel ] [ Save changes ]
```

For wires, additional fields appear automatically:

- Coil lengths.
- Recommended series.
- On-request series.
- Product-specific instructions.

Example:

```text
Available coil lengths

[ 90 m × ] [ 180 m × ] [ 300 m × ] [ + Add ]
```

This keeps the form short and relevant.

---

# 17. Publish to AI Agent — Critical UX Workflow

Your technical plan has an important distinction: **saving a product price is not the same as making it live for callers.**

The interface needs to make that impossible to misunderstand.

## Publishing states

| State | Meaning |
|---|---|
| Needs confirmation | Information is not approved |
| Confirmed | Information is eligible for publication |
| Draft changes | Saved locally, not yet released |
| Ready for testing | Agent draft prepared |
| Tested | Staging validation completed |
| Live | Confirmed production version |
| Release failed | Production change was not completed |

## Step-by-step publishing interface

```text
Publish changes to AI agent

1. Review changes
2. Preview agent knowledge
3. Test version
4. Release
```

### Step 1 — Review changes

```text
Catalog changes

Live catalog       v8
Draft catalog      v9

3 products updated
1 branch updated
2 entries excluded because they need confirmation

Product             Previous value        New value
Example series      ₹40 / unit            ₹45 / unit
```

### Step 2 — Preview agent knowledge

Display human-readable knowledge grouped by:

- Branches.
- Switches.
- Wires.
- Recommendations.
- Opening hours.
- Transfer availability.
- Excluded entries.

### Step 3 — Test version

```text
Staging validation

□ Branch information checked
□ Product prices checked
□ Price units checked
□ Transfer behaviour checked
□ Languages tested

[ Prepare staging version ]
```

Where automated agent authoring is not yet supported, clearly show a manual preparation step and allow the developer to copy the generated knowledge text.

### Step 4 — Release confirmation

```text
Release agent version 13?

Current version       12
New version           13
Catalog version       9
Active calls          0

New incoming calls may not be answered during
the short deployment pause.

Calls already in progress will finish normally.

□ I understand the temporary service interruption.

                   [ Cancel ] [ Release version ]
```

If a reliable current-call count is unavailable, display **Unknown** with a caution rather than pretending it is zero.

After release, confirm the deployment is active on the expected version before showing success.

---

# 18. Branch Management

There are four business locations in the supplied plan, so a card layout works well here.

Use a 2 × 2 grid on desktop.

```text
Branches                                           + Add branch

Manage locations, contact details and business information.

┌───────────────────────────────┐ ┌───────────────────────────────┐
│ Head office               ⋮  │ │ Lighting branch            ⋮  │
│ Needs confirmation           │ │ Needs confirmation           │
│                               │ │                               │
│ Products                      │ │ Products                      │
│ Electrical goods              │ │ Lighting                      │
│                               │ │                               │
│ Phone                         │ │ Phone                         │
│ Not provided                  │ │ Requires verification         │
│                               │ │                               │
│ Hours                         │ │ Hours                         │
│ Not configured                │ │ Not configured                │
│                               │ │                               │
│ [ Review details ]            │ │ [ Review details ]            │
└───────────────────────────────┘ └───────────────────────────────┘

┌───────────────────────────────┐ ┌───────────────────────────────┐
│ Sanitary & plumbing       ⋮  │ │ Jaguar exclusive store     ⋮  │
│ Needs confirmation           │ │ Needs confirmation           │
│                               │ │                               │
│ Sanitary, plumbing, fans      │ │ Jaguar products               │
│ and appliances                │ │                               │
└───────────────────────────────┘ └───────────────────────────────┘
```

## Branch edit screen

Fields:

- Branch name.
- Branch type.
- Products sold.
- Phone number.
- Address.
- Landmark.
- Weekly opening hours.
- Active/inactive.
- Confirmation status.

### Important state handling

When hours have not been entered:

```text
Opening hours not configured
```

Never show:

```text
Closed
```

Unknown is not the same as closed. This distinction must remain throughout the product.

---

# 19. AI Agent Management

This screen should feel like a professional control panel, not an intimidating developer console.

## Main layout

```text
AI agent                                      [ Refresh status ]

Manage the AI assistant answering your business calls.

┌──────────────────────────────────────────────────────────────────┐
│                                                                  │
│  Inbound receptionist                              ● Active      │
│                                                                  │
│  Business number       Agent version       Live catalog          │
│  •••• 1024             v12                 v8                    │
│                                                                  │
│  Answering schedule    Languages           Last release          │
│  24 hours              2 configured        14 Dec, 04:30 PM       │
│                                                                  │
│                                [ Pause agent ] [ Manage release ]│
└──────────────────────────────────────────────────────────────────┘

Overview       Knowledge       Behaviour       Versions       Advanced
```

## 19.1 Overview

- Deployment status.
- Business phone number.
- Active version.
- Published knowledge.
- Last successful release.
- Languages configured.
- Recent operational warnings.
- Capacity information when available.

## 19.2 Behaviour settings

Translate backend language into business-friendly terms.

| Technical term | User-facing label |
|---|---|
| Start hook | Recognise returning callers |
| Ticket tool | Create tickets during calls |
| Lite mode | Reduced processing |
| Callback auto enabled | Automatic callbacks |
| Transfer enabled | Transfer calls to staff |
| Catalog version | Product knowledge version |
| SLA hours | Ticket response deadlines |
| Merge ticket hours | Combine repeat enquiries |

### Returning caller recognition

```text
Recognise returning callers

Use previous customer information when answering a call.

[ Off ]        [ Lite ]        [ Full ]

Off
The agent uses the standard greeting without checking caller history.

Recommended for faster answering.
```

### Ticket creation

```text
Create tickets during calls

[ Standard ]       [ Reduced processing ]

Standard
The agent creates a ticket and can share its ticket number.

Reduced processing
The request is acknowledged and the ticket is created after the call.
```

The UI must distinguish between:

- Changes that affect the next call immediately.
- Changes requiring a new agent version and release.

Do not use an instant toggle for a configuration that actually requires deployment.

## 19.3 Version history

| Version | Knowledge | Released by | Date | Status |
|---|---|---|---|---|
| v12 | Catalog v8 | Admin | 14 Dec | Live |
| v11 | Catalog v7 | Admin | 12 Dec | Previous |
| v10 | Catalog v6 | Admin | 08 Dec | Archived |

Each version provides:

- View details.
- View changes.
- View release notes.
- Roll back, where authorised.

## 19.4 Pause agent confirmation

```text
Pause incoming calls?

The AI agent will stop answering new incoming calls.

Existing calls will continue until they finish.

You can resume the agent at any time.

                       [ Cancel ] [ Pause agent ]
```

This is a dangerous operational action, so use a red confirmation button only inside the confirmation dialog.

---

# 20. Staff and Business Hours

Use four tabs:

```text
Staff directory     Business hours     Holidays     Transfers
```

## 20.1 Staff directory

| Staff member | Department | Available days | Hours | Status |
|---|---|---|---|---|
| Priya | Sales | Mon–Sat | Configured | Active |
| Kiran | Support | Mon–Fri | Configured | Active |

Each staff member has:

- Name.
- Department.
- Transfer destination.
- Available days.
- Start time.
- End time.
- Transfer priority.
- Active status.

## 20.2 Business hours editor

```text
Business hours

Timezone: Asia/Kolkata (IST)

Monday       [ Open  ⌄ ]    [ 09:00 AM ]  to  [ 06:00 PM ]
Tuesday      [ Open  ⌄ ]    [ 09:00 AM ]  to  [ 06:00 PM ]
Wednesday    [ Open  ⌄ ]    [ 09:00 AM ]  to  [ 06:00 PM ]
Thursday     [ Open  ⌄ ]    [ 09:00 AM ]  to  [ 06:00 PM ]
Friday       [ Open  ⌄ ]    [ 09:00 AM ]  to  [ 06:00 PM ]
Saturday     [ Not set ⌄ ]
Sunday       [ Closed ⌄ ]

[ Copy hours to selected days ]

                                        [ Save changes ]
```

These are sample values. The actual initial state should be **Not set** until the client provides hours.

## 20.3 Transfer configuration

```text
Call transfers                                     Off

Allow the AI agent to transfer calls to available staff.

Transfer destination
[ Enter phone number                              ]

Available days
[ Select days                                     ]

Transfer hours
[ Start time            ]   [ End time            ]

! A destination number and availability hours are
  required before transfers can be enabled.
```

Distinguish between the fixed destination configuration and dynamic staff rota routing, depending on actual supported agent configuration.

---

# 21. Wallet and Billing

This page should look like a professional financial dashboard.

No cartoon wallet illustration. No oversized credit card graphics.

## 21.1 Main layout

```text
Billing                                        [ Record top-up ]

Monitor your prepaid credit and call usage.

┌──────────────────────────────┐ ┌────────────────┐ ┌────────────────┐
│ Available balance            │ │ Usage today    │ │ Credit left    │
│                              │ │                │ │                │
│ ₹4,850.00                    │ │ ₹186.00        │ │ ~26 days       │
│                              │ │                │ │                │
│ Prepaid wallet               │ │ 124 billed min │ │ Estimated      │
└──────────────────────────────┘ └────────────────┘ └────────────────┘

┌──────────────────────────────────────────────────────────────────┐
│ Daily usage                                      Last 30 days ⌄ │
│                                                                  │
│                       Minimal usage chart                        │
│                                                                  │
└──────────────────────────────────────────────────────────────────┘

Transactions     Call charges     Top-ups     Alert settings

┌──────────────────────────────────────────────────────────────────┐
│ Date         Description          Reference    Amount    Balance │
│ 17 Dec       Inbound call         Call 124     -₹6.00    ₹4,850  │
│ 17 Dec       Wallet top-up        REF-104      +₹5,000   ₹4,856  │
└──────────────────────────────────────────────────────────────────┘
```

## 21.2 Main balance card

This can be slightly larger than the other cards.

- White background.
- 32px balance.
- Tabular currency numbers.
- Clear prepaid label.
- Low balance warning only when applicable.
- Estimated days remaining based on historical usage.

## 21.3 Record top-up modal

Admin only.

```text
Record wallet top-up

Credit amount
[ ₹                                            ]

GST amount
[ ₹                                            ]

Payment reference
[                                              ]

Internal note
[                                              ]

Current balance                ₹4,850.00
Credit added                   ₹5,000.00
New wallet balance             ₹9,850.00

                     [ Cancel ] [ Record top-up ]
```

This is a top-up recording screen, not an invented online payment gateway.

### Billing UX rules

- Never expose provider cost or profit margin.
- Historical call charges remain unchanged after rate changes.
- Distinguish usage, top-ups, refunds and adjustments.
- Show billing increments clearly.
- Link each usage transaction to its corresponding call.
- Do not suggest that inbound calls automatically stop at zero balance.

At zero or negative balance:

```text
Your wallet balance is below zero.

Incoming calls remain active. Automatic callbacks require
a positive wallet balance.
```

---

# 22. Reports and Analytics

This is where the larger charts belong.

Instead of putting every possible chart on one long dashboard, separate reports into focused sections.

## Reports navigation

```text
Overview    Calls    Products    Enquiries    AI quality    Costs
```

### Global reports toolbar

```text
[ Last 30 days ⌄ ]   [ Compare period ]   [ Filters ]   [ Export ]
```

## 22.1 Overview report

Summary:

- Total inbound calls.
- Unique callers.
- Average call duration.
- New tickets.
- Estimate requests.
- Planned visits.

Charts:

- Call volume over time.
- Call outcomes.
- Top enquiry categories.
- New and repeat callers.
- Distribution by hour.

## 22.2 Calls report

- Calls per day.
- Calls by hour.
- Average handling time.
- Abandoned calls.
- Transfers.
- Repeat callers.
- Language distribution.
- Peak simultaneous calls.
- Capacity utilisation.

## 22.3 Product intelligence

This is a valuable business feature for an electrical and plumbing retailer.

```text
Most requested brands                     Last 30 days

Legrand       ━━━━━━━━━━━━━━━━━━━━━━━━   124
Finolex       ━━━━━━━━━━━━━━━━━━━         98
Polycab       ━━━━━━━━━━━━━━━             76
Anchor        ━━━━━━━━━━━                 58
Schneider     ━━━━━━━━━                   46
```

Additional information:

- Most requested switch series.
- Wire brand enquiries.
- Product category demand.
- Price enquiry frequency.
- Products without confirmed prices.
- Products requested but not available in agent knowledge.
- Branch interest.

Use ranked horizontal bar charts with direct numeric labels.

## 22.4 Enquiries report

- Estimate requests.
- Estimates inside Vizag.
- Estimates outside Vizag.
- Site location unknown.
- Won estimates.
- Lost estimates.
- No-response estimates.
- Ticket resolution time.
- Planned visits by branch.
- Ticket response performance, when deadlines are configured.

Do not present planned visits as actual store visits or completed purchases.

## 22.5 AI quality report

- Unanswered questions.
- Price mismatches.
- Calls requiring review.
- Negative sentiment.
- Transfer follow-up results.
- Missing extracted answers.
- Information-given outcomes.
- Frequent customer questions.

### Unanswered questions table

| Question | Frequency | Category | Action |
|---|---:|---|---|
| What is the price of Finolex Gold? | 18 | Wires | Review catalog |
| Is Panasonic available? | 12 | Switches | Review catalog |
| Do you deliver to other cities? | 8 | Delivery | Review script |

These are illustrative examples, but this design turns unanswered calls into actionable business improvements.

---

# 23. Chart Design System

All charts should follow the same visual language.

## Chart palette

| Usage | Colour |
|---|---|
| Primary series | `#2456D5` |
| Secondary series | `#7899DF` |
| Comparison series | `#98A2B3` |
| Area fill | `#EFF5FF` |
| Grid lines | `#EAECF0` |
| Axis labels | `#667085` |
| Tooltip text | `#171B26` |

### Chart selection

| Data | Recommended chart |
|---|---|
| Call volume | Line chart |
| Daily spending | Bar chart |
| Brand popularity | Horizontal bar chart |
| Call outcomes | Horizontal stacked bar |
| Enquiry categories | Ranked bars |
| Hourly call distribution | Vertical bars |
| Peak capacity | Line with threshold marker |
| Weekly demand | Subtle single-hue heatmap |
| Branch visits | Horizontal bars |
| Estimate outcomes | Stacked bar with labels |

### Chart styling

- 2px line stroke.
- White tooltip background.
- No gradients.
- No 3D charts.
- No unnecessary legends.
- No glowing chart lines.
- No animated drawing every time a filter changes.
- Direct labels where possible.
- Accessible data-table alternative.
- Comparison lines use dashed strokes as well as different colours.

---

# 24. Settings Page

Settings should use secondary navigation rather than one enormous form.

```text
Settings

┌─────────────────────────┬────────────────────────────────────────┐
│                         │                                        │
│ General                 │ General settings                       │
│ Users & roles           │                                        │
│ Languages               │ Business information                   │
│ Callback rules          │                                        │
│ Ticket rules            │ Business name                          │
│ Enquiry scoring         │ [                                    ] │
│ Notifications           │                                        │
│ Recordings              │ Timezone                               │
│ Privacy                 │ [ Asia/Kolkata                       ] │
│ Audit history           │                                        │
│                         │                        [ Save changes ]│
└─────────────────────────┴────────────────────────────────────────┘
```

## Settings sections

| Section | Configuration |
|---|---|
| General | Business information and timezone |
| Users & roles | Admin, manager, agent and viewer |
| Languages | Supported and default languages, testing status |
| Callback rules | Manual/automatic, hours, days, retry limits |
| Ticket rules | Deadlines, repeat enquiry merging, missed-call tasks |
| Enquiry scoring | Weights, thresholds and score preview |
| Notifications | Email, WhatsApp, alert preferences, digest |
| Recordings | On-demand mode, flagged archive, storage limits |
| Privacy | Sensitive-information masking and data requests |
| Audit history | Authorised changes and significant actions |

### Settings design rules

- Maximum form width: 760px.
- Sections separated by dividers.
- Clear labels with one-line explanations.
- Related fields revealed only when needed.
- Save button enabled only after changes.
- Unsaved changes warning.
- Dangerous actions placed in a separate section.
- No technical secrets displayed.

---

# 25. First-Time Setup Experience

Your PDF contains many unanswered client questions. Rather than leaving the client to discover missing settings across multiple screens, create a dedicated setup checklist.

```text
Complete your setup

3 of 7 sections completed

━━━━━━━━━━━━━━━━━──────────────────

✓ Business phone connected
✓ Branch information imported
✓ Product catalog imported

○ Confirm branch details                     Review →
○ Confirm product prices and units           Review →
○ Configure and test languages               Set up →
○ Test and release your AI agent             Set up →
```

## Setup classification

| Setup item | Treatment |
|---|---|
| Test calling languages | Required before go-live |
| Business number and deployment | Required |
| Greeting and recording notice | Required |
| Branch details | Unconfirmed information excluded |
| Product prices and units | Unconfirmed prices excluded |
| Opening hours | Optional; agent does not state unknown hours |
| Automatic callbacks | Optional; manual by default |
| Transfers | Optional; disabled by default |
| Ticket due times | Optional; no deadlines by default |
| Digest notifications | Optional; off by default |

Avoid forcing clients to configure optional features before using the core application.

---

# 26. Authentication Screens

## Login design

A minimal centred login card.

```text
                     [ Logo ]

              Sign in to your workspace

           ┌──────────────────────────────┐
           │                              │
           │ Email address                │
           │ [                          ] │
           │                              │
           │ Password                     │
           │ [                      ◉   ] │
           │                              │
           │ Forgot password?             │
           │                              │
           │ [         Sign in          ] │
           │                              │
           └──────────────────────────────┘
```

- Maximum card width: 400px.
- White background.
- 32px padding.
- 12px radius.
- No unnecessary illustration.
- No marketing copy.
- No public sign-up unless deliberately enabled.

Additional screens:

- Forgot password.
- Reset password.
- Accept staff invitation.
- Session expired.
- Access denied.
- Account inactive.

---

# 27. Complete Reusable Component Design System

Every page should use the same component library. This prevents the application from looking like different developers designed different screens.

## 27.1 Buttons

| Type | Appearance | Usage |
|---|---|---|
| Primary | Blue background, white text | Save, create, confirm |
| Secondary | White, grey border | Export, edit, cancel |
| Tertiary | Transparent background | Less important actions |
| Link | Blue text | Navigation |
| Danger | Dark red fill | Confirm destructive action |
| Icon | Transparent or outlined | More actions, close, refresh |

### Button dimensions

| Size | Height | Horizontal padding |
|---|---:|---:|
| Small | 32px | 12px |
| Default | 40px | 16px |
| Large | 44px | 20px |

- Font weight: 500.
- Radius: 8px.
- Icon size: 16px.
- Icon-to-text gap: 8px.
- Loading spinner within the button.
- Disable repeated submissions.

Generally use one visually dominant primary action per screen or form.

## 27.2 Inputs

```text
Customer name

[ Ravi Kumar                                     ]

Enter the customer's preferred name.
```

- Height: 40px.
- Radius: 8px.
- Horizontal padding: 12px.
- White background.
- Clearly visible border.
- Blue focus outline.
- Labels above fields.
- Validation message below the field.
- Never rely on placeholders as labels.

## 27.3 Status badges

Keep badges compact.

| Status | Appearance |
|---|---|
| Open | Soft blue |
| In progress | Soft blue with appropriate label |
| Waiting for customer | Soft amber |
| Resolved | Soft green |
| Closed | Neutral grey |
| Urgent | Soft red |
| High | Soft amber |
| Normal | Neutral grey |
| Active | Soft green |
| Paused | Soft amber |
| Needs confirmation | Soft amber |
| Draft | Neutral grey |
| Failed | Soft red |

Badge styling:

```css
font-size: 12px;
font-weight: 500;
line-height: 18px;
padding: 2px 8px;
border-radius: 6px;
```

Always use text or icons alongside colour so that status remains understandable without colour recognition.

## 27.4 Tables

All application tables should share these properties:

- White background.
- 1px outer border.
- Light grey header background.
- 44px table header height.
- 56px standard row height.
- 64px row height for two-line content.
- Subtle horizontal dividers.
- No vertical grid lines unless necessary.
- Row hover background.
- Sticky header for long tables.
- Right-aligned financial values.
- Row actions on the right.
- Sortable column headers.
- Accessible pagination.

## 27.5 Dropdowns

- White background.
- Radius: 8px.
- 6px internal padding.
- 36–40px item height.
- Search for long lists.
- Keyboard navigation.
- Selected item checkmark.
- Separator before destructive actions.

## 27.6 Modal sizes

| Modal | Width |
|---|---:|
| Small confirmation | 400–440px |
| Standard form | 480–520px |
| Complex form | 640px |
| Import preview | 860px |
| Knowledge preview | 960px |
| Mobile modal | Full width or bottom sheet |

## 27.7 Drawers

| Drawer | Width |
|---|---:|
| Filters | 360px |
| Notifications | 400px |
| Contact editing | 480px |
| Product editing | 520px |
| Ticket details | 600px |
| Call preview | 680px |

Include:

- Sticky header.
- Close button.
- Scrollable content area.
- Sticky footer for essential actions.
- Unsaved changes protection.
- Keyboard focus management.

---

# 28. Card Component Library

These are the principal reusable card types needed throughout the application.

| Card component | Where used | Main content |
|---|---|---|
| `MetricCard` | Today, Reports | Label, number, secondary context |
| `WorkQueueCard` | Today | Priority tasks |
| `CallbackCard` | Today, Follow-ups | Caller, time, action |
| `RecentCallsCard` | Today | Compact call table |
| `PlannedVisitsCard` | Today | Branch, customer, time |
| `ReviewSummaryCard` | Today | Review categories and counts |
| `AgentStatusCard` | AI agent | Status, versions, schedule |
| `BalanceCard` | Billing | Wallet information |
| `UsageCard` | Billing | Usage and historical comparison |
| `ChartCard` | Reports, Billing | Chart, date range, legend |
| `ContactIdentityCard` | Contacts | Customer information |
| `LeadScoreCard` | Contacts | Score and breakdown |
| `ActivityTimelineCard` | Contacts, Tickets | Chronological events |
| `TicketBoardCard` | Ticket board | Ticket information |
| `EstimateDetailsCard` | Ticket details | Construction requirements |
| `CallSummaryCard` | Call details | AI-generated summary |
| `AudioPlayerCard` | Call details | Recording controls |
| `TranscriptCard` | Call details | Conversation |
| `ExtractedDataCard` | Call details | Structured answers |
| `PriceVerificationCard` | Review, Calls | Quoted vs published prices |
| `TransferReviewCard` | Call details | Transfer outcome |
| `BranchCard` | Branches | Branch information |
| `KnowledgeVersionCard` | Catalog, AI agent | Draft and live versions |
| `ReleaseHistoryCard` | AI agent | Release events |
| `ConfigurationCard` | Settings | Related settings |
| `SetupChecklistCard` | Onboarding | Setup progress |
| `AlertBanner` | Global | Actionable warnings |
| `EmptyState` | All pages | Missing data and next action |

### Shared card design

```css
.card {
  background: #FFFFFF;
  border: 1px solid #E4E7EC;
  border-radius: 12px;
  box-shadow: 0 1px 2px rgba(16, 24, 40, 0.035);
  padding: 20px;
}

.card-title {
  color: #171B26;
  font-size: 16px;
  font-weight: 600;
  line-height: 24px;
}

.card-description {
  color: #596579;
  font-size: 13px;
  line-height: 20px;
}
```

Avoid putting cards inside cards inside cards. Use section dividers for nested information.

---

# 29. Notification Centre

Clicking the top-right bell opens a notification drawer.

```text
Notifications                      Mark all as read

All       Unread       Important

Today

● New estimate request
  Ravi Kumar requested an electrical estimate.
  5 minutes ago

● Price mismatch detected
  A call requires your review.
  18 minutes ago

● Callback requested
  Customer requested a callback after lunch.
  32 minutes ago

Yesterday

  Catalog changes saved
  Your changes have not yet been released.
```

Notification types:

- New estimate.
- Complaint.
- Urgent ticket.
- Hot enquiry.
- Callback requested.
- Failed callback.
- Flagged call.
- Low balance.
- Missed deadline, when configured.
- Deployment failure.
- Catalog awaiting publication.
- Capacity warning.

Each notification should open the exact relevant record.

Avoid interrupting staff with popups for every incoming call.

---

# 30. Empty, Loading and Error States

Professional software design is not complete until these states are designed.

## Empty state

```text
             [ Outline phone icon ]

                 No calls yet

      Completed calls will appear here after
      your AI agent receives its first call.
```

## No search results

```text
No matching calls

Try a different search term or remove your filters.

[ Clear filters ]
```

## Loading state

Use subtle skeleton placeholders that match the final layout.

Do not show a large spinning loader in the middle of the entire application for every page request.

## Data error

```text
We couldn't load your calls.

Your previous data is still displayed.
Last updated at 10:42 AM.

[ Try again ]
```

An unavailable metric should show `—` rather than `0`.

## Saving confirmation

```text
✓ Ticket updated successfully.
```

## Catalog save confirmation

```text
✓ Product changes saved.

These changes are not live yet.

[ Review changes ]
```

## Connection lost

```text
Live updates are temporarily unavailable.
Showing information from 10:42 AM.         [ Retry ]
```

Because your architecture has separate call and dashboard paths, the interface must not claim the phone agent is offline just because the dashboard has lost connectivity.

---

# 31. Animation and Micro-interactions

Keep motion subtle and functional.

| Interaction | Duration |
|---|---:|
| Button hover | 120ms |
| Navigation hover | 120ms |
| Dropdown opening | 150ms |
| Tooltip | 150ms |
| Modal opening | 180ms |
| Drawer opening | 200–240ms |
| Sidebar collapse | 200ms |
| Toast notification | 180ms |
| Tab change | 120ms |

Recommended easing:

```css
cubic-bezier(0.2, 0, 0, 1)
```

### Allowed interactions

- Soft background change on hover.
- Small icon colour change.
- Drawer sliding from right.
- Smooth dropdown appearance.
- Checkmark after successful save.
- Brief highlight on a newly received record.

### Avoid

- Bouncing cards.
- Floating elements.
- Continuously pulsing AI indicators.
- Spinning decorative icons.
- Animated gradients.
- Large page transitions.
- Counting numbers from zero every time a page opens.

Respect reduced-motion preferences.

---

# 32. Responsive Design

Although this is primarily desktop business software, the owner will likely check calls, tickets and estimates from a phone.

Mobile cannot be an afterthought.

## Breakpoints

| Screen size | Layout |
|---|---|
| 1440px and above | Full desktop |
| 1280–1439px | Standard desktop |
| 1024–1279px | Compact desktop |
| 768–1023px | Tablet |
| Below 768px | Mobile |
| 360–390px | Small mobile optimisation |

## Desktop

- Full sidebar.
- Four KPI cards.
- 8/4 content split.
- Complete table views.
- Side drawers.

## Tablet

- Collapsed sidebar.
- Two KPI cards per row.
- Reduced horizontal padding.
- Two-column layout where space permits.
- Hide secondary table columns.

## Mobile

Remove the permanent sidebar and use bottom navigation.

```text
┌──────────────────────────────┐
│                              │
│ Today                   Bell │
│ Thu, 17 December             │
│                              │
│ ┌────────────┐ ┌───────────┐ │
│ │ Calls      │ │ Estimates │ │
│ │ 128        │ │ 12        │ │
│ └────────────┘ └───────────┘ │
│                              │
│ ┌────────────┐ ┌───────────┐ │
│ │ Callbacks  │ │ Visits    │ │
│ │ 6          │ │ 8         │ │
│ └────────────┘ └───────────┘ │
│                              │
│ Needs attention              │
│                              │
│ Delivery complaint           │
│ Ravi Kumar · Urgent          │
│                              │
│ ──────────────────────────── │
│ Electrical estimate          │
│ Suresh Rao · High            │
│                              │
│ Callbacks                    │
│                              │
│ 10:30 AM · Ravi Kumar        │
│ [ Call now ]     [ Snooze ]  │
│                              │
├──────────────────────────────┤
│ Today Calls Tickets Tasks More│
└──────────────────────────────┘
```

### Mobile bottom navigation

1. Today.
2. Calls.
3. Tickets.
4. Follow-ups.
5. More.

### Mobile rules

- Minimum 44px touch targets.
- 16px page padding.
- 16px form input text.
- Replace wide tables with structured list rows.
- Full-screen detail drawers.
- Bottom sheets for filters.
- Sticky save buttons.
- Tap-friendly contact actions.
- Financial amounts never clipped.
- No hover-only actions.
- No horizontal page scrolling.

---

# 33. Role-Based Interface

Your technical plan contains four roles. The UI should adapt to each one.

| Function | Admin | Manager | Agent | Viewer |
|---|---|---|---|---|
| View dashboard | Yes | Yes | Yes | Yes |
| View calls | Yes | Yes | Yes | Masked |
| View contacts | Yes | Yes | Yes | Masked |
| Manage contacts | Yes | Yes | Notes only | No |
| Update tickets | Yes | Yes | Assigned only | No |
| Add notes | Yes | Yes | Yes | No |
| Manage follow-ups | Yes | Yes | As authorised | No |
| Edit catalog | Yes | Yes | No | No |
| Edit branches | Yes | Yes | No | No |
| Record top-up | Yes | No | No | No |
| Manage users | Yes | Subject to policy | No | No |
| Release AI version | Authorised | If explicitly granted | No | No |

This is the recommended UI permission model; any additional permissions must be aligned with the final server-side access rules.

The interface should hide actions the user is never allowed to perform rather than filling the screen with disabled buttons.

Backend authorisation must still enforce these permissions independently of the UI.

---

# 34. Accessibility and Professional Details

These small decisions make software feel properly engineered.

- Target WCAG 2.2 AA accessibility.
- Maintain sufficient text contrast.
- Include visible keyboard focus indicators.
- Provide labels for icon-only buttons.
- Support keyboard navigation through tables and forms.
- Never communicate status through colour alone.
- Support browser zoom to 200%.
- Use Indian currency formatting, such as `₹1,25,000.00`.
- Display timestamps consistently in IST.
- Use `17 Dec 2026` instead of ambiguous numeric dates.
- Show exact timestamps alongside relative times on demand.
- Use masked phone numbers for restricted users.
- Provide confirmation for irreversible actions.
- Restore focus after closing a modal or drawer.
- Show who made important changes and when.

---

# 35. Recommended Frontend Technology for This Design

This fits your existing Next.js, Supabase and Cloudflare Pages architecture.

| Requirement | Recommendation |
|---|---|
| Frontend | Next.js with static export |
| Language | TypeScript |
| Styling | Tailwind CSS |
| Component foundation | shadcn/ui |
| Accessible primitives | Radix UI |
| Icons | Lucide React |
| Typography | Inter Variable |
| Charts | Recharts |
| Data tables | TanStack Table |
| Data fetching | TanStack Query |
| Forms | React Hook Form |
| Validation | Zod |
| Date handling | date-fns with timezone support |
| Notifications | Sonner |
| Command palette | cmdk |
| Board drag-and-drop | dnd-kit |
| Audio | Native HTML5 audio with custom controls |
| Advanced waveform | WaveSurfer.js, optional |
| Realtime | Supabase Realtime |

Do not use the default styling of a component library without customising it. Create your own consistent tokens and component variants.

For your static export architecture, keep dynamic application data client-loaded and route protected operations through the backend functions already specified in your technical plan.

---

# 36. Developer-Ready Design Tokens

This can be the starting point for your application's global stylesheet.

```css
:root {
  /* Brand */
  --primary: #2456d5;
  --primary-hover: #1d4ed8;
  --primary-active: #1e3a8a;
  --primary-soft: #eff5ff;
  --primary-foreground: #ffffff;

  /* Surfaces */
  --background: #f7f8fa;
  --surface: #ffffff;
  --surface-secondary: #f9fafb;
  --surface-hover: #f3f5f8;
  --surface-disabled: #f2f4f7;

  /* Typography */
  --text-primary: #171b26;
  --text-body: #344054;
  --text-secondary: #596579;
  --text-muted: #667085;

  /* Borders */
  --border: #e4e7ec;
  --border-strong: #cbd2dc;
  --border-control: #8792a3;
  --focus-ring: #2456d5;

  /* Semantic */
  --success: #166534;
  --success-soft: #ecfdf3;
  --warning: #92400e;
  --warning-soft: #fffaeb;
  --danger: #b42318;
  --danger-soft: #fef3f2;
  --info: #1d4ed8;
  --info-soft: #eff5ff;

  /* Layout */
  --sidebar-width: 236px;
  --sidebar-collapsed: 68px;
  --header-height: 64px;
  --page-padding: 32px;
  --grid-gap: 20px;
  --card-padding: 20px;

  /* Radius */
  --radius-sm: 6px;
  --radius-md: 8px;
  --radius-lg: 10px;
  --radius-card: 12px;
  --radius-modal: 14px;

  /* Controls */
  --input-height: 40px;
  --button-height: 40px;
  --table-row-height: 56px;

  /* Shadows */
  --shadow-card:
    0 1px 2px rgba(16, 24, 40, 0.035);

  --shadow-dropdown:
    0 4px 12px rgba(16, 24, 40, 0.08);

  --shadow-modal:
    0 16px 48px rgba(16, 24, 40, 0.14);

  /* Motion */
  --duration-fast: 120ms;
  --duration-normal: 180ms;
  --duration-drawer: 220ms;
  --ease-default: cubic-bezier(0.2, 0, 0, 1);
}

body {
  margin: 0;
  background: var(--background);
  color: var(--text-body);
  font-family: "Inter", system-ui, sans-serif;
  font-size: 14px;
  line-height: 1.57;
  -webkit-font-smoothing: antialiased;
}

h1, h2, h3 {
  color: var(--text-primary);
  font-weight: 600;
  letter-spacing: -0.02em;
}

.numeric {
  font-variant-numeric: tabular-nums;
}

:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 3px;
}

@media (max-width: 767px) {
  :root {
    --page-padding: 16px;
    --grid-gap: 16px;
    --card-padding: 16px;
    --button-height: 44px;
    --input-height: 44px;
  }
}

@media (prefers-reduced-motion: reduce) {
  *,
  *::before,
  *::after {
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
    scroll-behavior: auto !important;
  }
}
```

---

# 37. Complete Screen Inventory

The design should cover all of these screens and functional states.

| Module | Screens and views |
|---|---|
| Authentication | Login, forgot password, reset password, invitation, access denied |
| Onboarding | Setup checklist, confirmation workflow, launch readiness |
| Today | Main dashboard, planned visits, attention queue |
| Calls | Calls list, call details, advanced filters, archived calls, export |
| Tickets | Ticket list, board, details drawer, create, edit, resolution |
| Contacts | Contact list, profile, editing, score breakdown, merge, privacy actions |
| Follow-ups | Today, upcoming, needs time, missed, completed, creation, scheduling |
| Review | Review list, individual review workspace, correction form |
| Catalog | Catalog list, product editor, confirmation, CSV import, history |
| Publishing | Changes preview, knowledge preview, staging, release confirmation |
| Branches | Branch grid, branch editor, hours configuration |
| AI agent | Overview, behaviour, knowledge, variables, versions, rollback |
| Staff | Directory, staff editor, business hours, holidays, transfers |
| Billing | Overview, transactions, charges, top-ups, alerts |
| Reports | Overview, calls, products, enquiries, AI quality, costs |
| Settings | General, users, languages, callbacks, tickets, scoring, notifications, privacy |
| Operations | Provider call-report import, reconciliation summary, authorised audit history |
| Global | Search palette, notifications, profile, errors, loading and empty states |

Capabilities that depend on unresolved provider support should have honest pending or manual states, rather than non-functional controls that imply the integration is complete.

---

# 38. UI/UX Implementation Priority

I recommend building the frontend in this order, coordinated with your technical implementation schedule.

## Phase 1 — Design foundation

- Colour tokens.
- Typography.
- Layout grid.
- Sidebar.
- Top navigation.
- Authentication.
- Buttons and forms.
- Table component.
- Card components.
- Modals and drawers.
- Status badges.

## Phase 2 — Core calling workspace

- Calls list.
- Call details.
- Recording player.
- Transcript.
- Customer profile.
- Search.

## Phase 3 — Daily business operations

- Today dashboard.
- Tickets.
- Ticket board.
- Estimate details.
- Follow-ups.
- Planned visits.
- Notifications.

## Phase 4 — Agent knowledge

- Product catalog.
- Branches.
- Import workflow.
- Change history.
- Publishing workflow.
- Confirmation management.

## Phase 5 — Management and reporting

- AI agent.
- Staff and hours.
- Wallet and billing.
- Review queue.
- Analytics.
- Settings.

## Phase 6 — Professional finishing

- Mobile responsiveness.
- Loading skeletons.
- Error handling.
- Empty states.
- Keyboard shortcuts.
- Permissions.
- Accessibility.
- Cross-browser testing.
- Final spacing and alignment audit.

---

# 39. Final Design Verdict

If I were responsible for the complete product design of your software, these are the decisions I would lock in:

| Design element | Final selection |
|---|---|
| Visual style | Minimal premium enterprise SaaS |
| Main font | Inter Variable |
| Primary colour | `#2456D5` |
| Background | `#F7F8FA` |
| Card colour | `#FFFFFF` |
| Main text | `#171B26` |
| Borders | `#E4E7EC` |
| Card radius | 12px |
| Button radius | 8px |
| Sidebar | White, 236px |
| Icons | Lucide outline |
| Dashboard grid | 12 columns |
| Dashboard KPI cards | Four |
| Main dashboard focus | Pending operational work |
| Ticket default | List view |
| Detail editing | Right-side drawers |
| Analytics | Dedicated reports section |
| Mobile navigation | Five-item bottom bar |
| Theme support | Light first, dark mode later |
| AI representation | Simple audio and conversation elements |
| Animation | Restrained and functional |

**The most important design principle for your application is that the AI should feel powerful without the interface looking complicated.**

The owner should open the software and immediately understand what happened in their business, what customers want, what staff need to do next and whether the AI is performing correctly.

The staff member should be able to open an estimate request, understand the customer's requirements, return a call, add a note and resolve the ticket without needing technical training.

That is how we make this feel like a mature, premium commercial software product rather than another generic AI dashboard template. man thsi what just create protiptye i wil verify that okay 
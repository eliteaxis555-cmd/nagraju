# Feature Research

**Domain:** AI inbound call agent (Sarvam + Vobiz) plus staff dashboard on Supabase — single-client (head office + 3 branches), Vizag electrical/lighting/sanitary-plumbing retailer
**Researched:** 2026-12-17
**Confidence:** HIGH for feature inventory vs. the plan (plan text is the sole authority here); MEDIUM for likely-phase mapping (inferred from plan §19 day plan); LOW only where the plan itself flags a provider behaviour `[VERIFY]` (§20)

> **Scope rule for this document:** Scope is FIXED by the client-approved plan (`technical-plan-v2.txt` v2.0) and `PROJECT.md`. Nothing below adds a feature. Items marked **[inferred]** are my mapping/complexity/phase judgement, not plan text. Items marked **[VERIFY]** are plan-flagged unknowns (§20) that cannot be treated as confirmed behaviour. No competitor/outside-norm scope has been imported — the plan is authoritative.

## How to read this inventory

**Categories**

- **Table stakes (TS)** — must work at launch or the product fails its core value in `PROJECT.md` ("every inbound call answered, correctly understood, turned into a right answer or a staff action — nothing invented, nothing lost").
- **Differentiators (DIF)** — plan features that go beyond a generic call log/CRM: caller-context hook, published-knowledge safety net, lead scoring, merge/reopen, reconcile/lost-call, capacity watch, never-hard-stop wallet, deep reports, automatic callbacks. *(No competitor data exists in the plan; "differentiator" here means competitive advantage within this fixed scope, not a market claim.)*
- **Anti-features (ANT)** — deliberately NOT built, per plan §0/§2/§3/§7/§9/§13 defaults and `PROJECT.md` Out of Scope. Not backlog — exclusions.

**Gate legend — what v1 can ship before the client answers (critical for roadmap)**

| Code | Meaning | v1 posture |
|---|---|---|
| `CORE` | Works with plan defaults; no client answer needed to build and enable | Ship enabled |
| `CONFIRM` | Value/wording read from the handwritten script is illegible or unconfirmed (§4, §21 Q1–4, Q7, Q15). Agent speaks it only after client confirmation; rows seeded `needs_confirmation=true` and excluded from knowledge text until confirmed (§5) | Build editor + seeded data; ship **excluded from speech** |
| `OFF` | Default-off/manual/null switch in `settings` (§5). Feature is built but dormant until client supplies inputs + turns it on | Build; ship **disabled** |
| `CLIENT` | Explicit client policy decision pending (§21 Q5–Q16) — not just data entry | Build configurable default; await decision |
| `PROPOSED` | In the plan but **not in the client's script** — client must approve (§4 ticket/transfer tables) | Build behind the same OFF gates; do not enable by default |
| `VERIFY` | Sarvam/Vobiz/Supabase behaviour unconfirmed (§20). Feature design depends on the answer (incl. a manual fallback in some cases) | Build with the plan's stated fallback; test on staging before live |

**Complexity:** `L` single-table/screen/function CRUD · `M` multi-table/stateful or scheduled logic · `H` live-call/latency-critical, atomic multi-write, time-parsing/dispatch, reconciliation, or guarded release safety.

**Likely phase owner:** mapped from the plan's own 10-day build plan (§19, Days 1–10) as **[inferred]** phase groupings for roadmap creation — Day 1 agent+schema, Day 2 webhook/contacts/wallet, Day 3 ticket tool+knowledge+hook, Day 4 frontend shell/Calls/Contacts/Branches/Catalog, Day 5 Tickets/Today, Day 6 Follow-ups/callback engine/transfer rota, Day 7 Billing/Reports/review list, Day 8 reconcile/lost-call/capacity/release/digest/export/hardening, Days 9–10 scripted tests + go-live. Phase numbers are the roadmap's to assign.

---

## Feature Landscape

### Table Stakes (Users Expect These)

#### TS-A. Agent & telephony behaviour — greeting, branches, prices, wires, house construction, visit (§0, §3, §4)

| ID | Feature | Plan § | Gate / default | Cx | Depends on / notes |
|---|---|---|---|---|---|
| TS-01 | 24×7 inbound answering on the Vobiz number via Sarvam deployment (schedule window pinned 00:00–23:59 IST so Sarvam always answers; §10) | §1, §3, §10, §19 D0–1, D10 | `CORE` + `VERIFY` (number forwarding/porting, Vobiz KYC — §19 Day 0) | M | Requires client number-forwarding decision (§21 Q15) to go live; old line kept as fallback week 1 (§10, §18.17) |
| TS-02 | Plain greeting with **AI disclosure + recording notice** ("Namaste, cheppandi" example), works with no hook; if hook supplied a name, use it | §0 dec.6, §4 flow step 1 + rule 1, §7, §12, §16 | `CONFIRM` exact wording incl. recording notice (§21 Q15) — buildable, not speakable until confirmed | L | Languages gate TS-05 blocks live speech. Greeting must not wait on any live API call (hook off default, §7) |
| TS-03 | Branch knowledge spoken **only from generated knowledge block** (name, sells, phone, address, landmark, hours-if-entered); phone numbers digit-by-digit + offer to repeat; everything unconfirmed omitted | §4 places table + rules 2–3, §7 knowledge block | `CONFIRM` all branch phones/addresses (§21 Q1–2). Seeded `needs_confirmation=true` (§5) | M | Depends on DIF-04 publish flow + Branches editor (TS-63). Never from agent memory (§4 rule 2) |
| TS-04 | Always ask "what product do you need?" after giving branch/address info | §4 rule 3 | `CORE` | L | Agent instruction only |
| TS-05 | **Client-named languages only**, incl. which language the agent starts with; language switching per Sarvam platform (§3) | §0, §4 rule 14, §21 Q6, §20 | `CLIENT` + `VERIFY` (speech/voice quality per language). **Setup blocker: agent cannot go live until named and tested** (§0) | H | Blocks live go-live, not the build. Named languages stored in `settings.languages` (§5). Testing = §18 scripted calls per language |
| TS-06 | Switch guidance: brand → series → price, **only prices in the published block with confirmed unit**; say "around" if `price_approx`; give unit; **never add totals** (quote unit price, offer estimate) | §4 products table + rule 5, §17 | `CONFIRM` series spellings, every price, price unit (§21 Q3, Q7). Unconfirmed unit ⇒ price not quoted, staff follow-up offered (§0) | M | Depends on Catalog (TS-64) + publish (DIF-04). Brands in script: Legrand, Anchor, Schneider, Panasonic (no price/details for Panasonic) |
| TS-07 | Wire guidance with **no wire prices** (none in script): Finolex coils 90/180/300 m, Gold recommended, Silver "not recommended but can be arranged on request" → `product_followup` ticket; Polycab series (Etira/Optima/Suprema/Greenplus) coils 90/180 m; Vijaya named, nothing else | §4 products + rule 6, §17 | `CORE` for coil/Gold/Silver wording as written; `CLIENT` whether any wire price should ever be given, what to ask (size/coils) (§21 Q8) | L | Agent instruction + knowledge text (§7). Silver wording is script-derived; client to confirm (§21 Q8) |
| TS-08 | Unknown/unlisted item handling (Panasonic, Vijaya detail, any unlisted brand/size/series, price with no unit): never guess, take details, `product_followup` ticket, "team will confirm" | §4 rule 7, §17, §18.3–4 | `CORE` | L | Feeds TS-14 ticket rules |
| TS-09 | House-construction flow: ask **place first**, then name, product requirements, estimate wanted? Outside Vizag / unsure ⇒ collect everything anyway, flag `outside_vizag`, never refuse (settings default `collect_and_flag`) | §0, §4 flow step 4 + rule 4, §5, §17 | `CORE` default; `CLIENT` meaning of "if Vizag", outside-Vizag policy, estimate response expectation (§21 Q9) | M | Captures `site_place`, `site_in_vizag`, `requirements_text`, `estimate_required` output vars (§4) |
| TS-10 | Purchase/visit invite: when caller wants to buy, invite to the right branch, note **which branch + when** (`visit_branch`, `visit_time_text`); saved on call + caller, shown as "visit planned" on Today (not a ticket) | §4 flow step 6 + rule 8, §6 Visits | `CONFIRM/PROPOSED` — read from a boxed note, interpretation to confirm (§21 Q4) | L | Depends on Today page (TS-58) for surfacing. Order-by-phone/delivery asks (not in script) ⇒ details + `product_followup`, no delivery promise (§17) |
| TS-11 | Never ask for card numbers, OTPs or passwords; end abusive/empty calls quickly; suggest blocking numbers calling >10×/day via review list | §4 rule 13, §13, §16 | `CORE` | L | DPDP/compliance (TS-73) |
| TS-12 | Opening-hours speech rule: do not mention hours unless in the knowledge block; if hours unknown and caller asks, give confirmed branch number; if closed and hours known, say so, take details/ticket, do not transfer | §0, §4 rule 11, §10, §17 | `OFF` until hours entered (`business_hours` empty ⇒ agent silent on hours) + `VERIFY` agent has current time with hook off (§10, §20) | M | Depends on TS-48 hours/holidays + DIF-04 publish, or hook-full live status (DIF-01) |
| TS-13 | Output-variable extraction after every call: `call_intent`, `call_outcome`, `product_category`, `brand/series/quantity_text`, `customer_name`, `site_*`, `estimate_required`, `requirements_text`, `visit_*`, `quoted_items`, `ticket_needed/type/summary`, `unanswered_question`, `sentiment`, `urgency`, `callback_*`, `do_not_call`, `call_summary` (enums as in §4) | §4 output-variable table, §3 | `CORE` (agent config, Day 1) | M | Validity enforced downstream: empty/out-of-enum ⇒ stored raw, treated empty, review list (§8, §17). All dashboard/report features depend on this schema |

#### TS-B. Tickets — rules (§4 table), lifecycle, priorities, due times, merge/reopen, outcome (§6)

Complete §4 decision table (client approves; complaint row is `PROPOSED` — "not in the script"):

| Situation (§4) | Ticket? | Type / priority |
|---|---|---|
| Address / branch / phone / directions only | No — call logged only | — |
| Price in list, answered | No — logged with quoted prices; raises lead score | — |
| Price/size/brand/availability not in list (any wire price, Panasonic, Vijaya, other sizes/brands), or wants staff to confirm | Yes | `product_followup` / normal |
| House construction + wants cost estimate | Yes | `estimate_request` / **high** |
| House construction, no estimate wanted | No — details kept on call + lead | — |
| Wants to buy / will visit | No — branch+time saved; "visit planned" on Today | — |
| Asks for a person to call back | Yes | `callback` / normal (+ follow-up task with caller's time, TS-46) |
| Complaint / problem with past purchase, delivery or bill | Yes (`PROPOSED`, not in script) | `complaint` / **high** (+ transfer if available, TS-44) |
| Silent / cut off / hung up in seconds | No (optional missed-call task only if client turns it on) | — |
| Wrong number / spam / sales pitch | No (block if repeats) | — |
| Same caller + same type as an open ticket (when merging is set) | No new ticket — event added to open ticket | — |

| ID | Feature | Plan § | Gate / default | Cx | Depends on / notes |
|---|---|---|---|---|---|
| TS-14 | Ticket creation rules above, enforced at both decision points: the live `create_ticket` call (TS-29) and the post-call pipeline fallback (TS-36) — unique index one ticket per (call, type) prevents tool+webhook double-creation | §4 table, §6, §8 | `CORE` (complaint row `PROPOSED`) | M | Depends on TS-13 extraction + TS-29 live tool. Precedence if extraction disagrees with tool: **unspecified — see Gap G-08** |
| TS-15 | Ticket fields shown/worked: number (`T-0001`), type, priority, status, summary, details (estimate: name/place/in-Vizag/requirements/estimate-wanted), source (`tool`/`post_call`/`manual`), assignee, due time, first-response/resolved timestamps, repeat count | §5 `tickets`, §15 Tickets | `CORE` | L | Estimate-ticket detail layout is specified in §15 |
| TS-16 | Priority rules: `estimate_request` + `complaint` = high; `urgency=high`, or negative sentiment on a complaint, raises one level (→ urgent exists in enum); everything else normal | §6 Priority | `CORE` | L | `urgent` otherwise unused by §4 table — **[inferred]** reachable only via the raise rule (Gap G-09) |
| TS-17 | Due times / SLA **only if** `settings.sla_hours` is set per priority; otherwise no due time and no overdue alerts | §0, §5, §6 Due time | `OFF` (`sla_hours` null default) + `CLIENT` (§21 Q12: due time per type?, who works each type) | M | Enables TS-18 alerts + `ticket-sla` job (DIF-15). Shape of `sla_hours` (by priority vs type) unspecified (Gap G-09) |
| TS-18 | Ticket alerts: new estimate request or complaint (always); near/past due **only if** due times set | §6 Alerts, §8 Notify | `CORE` for estimate/complaint; `OFF`-gated for due alerts. Alert *channel* (email/WhatsApp) is `CLIENT` (§21 Q12) — see Gap G-13 | M | Delivery mechanism for real-time alerts has no §14 function (Gap G-13) |
| TS-19 | Status flow `open → in_progress → waiting_customer → resolved → closed`; estimate tickets close with outcome `won` / `lost` / `no_response` (+ resolution note) | §5 enums, §6 Status flow, §15 | `CORE` | L | Outcome enum on all ticket types in schema; §6/§15 name it for estimate tickets — **[inferred]** applied there primarily |
| TS-20 | Repeat-caller merge: **only if** `merge_tickets_hours` set — same caller + open ticket of same type inside window ⇒ add event, raise `repeat_count`, no new ticket | §4 last row, §6 Repeat callers, §17 | `OFF` (null = no merging) + `CLIENT` (§21 Q13) | M | Depends on TS-23 contact identity |
| TS-21 | Reopen: a resolved ticket reopens if caller rings about it inside the same window | §6 Reopen | `OFF` (rides on same `merge_tickets_hours`) | M | Whether the reopen window is literally the merge value, and whether `closed` (vs `resolved`) reopens: unspecified (Gap G-09) |
| TS-22 | Assignee-deactivated handling: ticket returns to unassigned queue + manager alerted | §17 | `CORE` | L | Depends on profiles active flag (TS-68) |

#### TS-C. Callers & lead scoring (§6)

| ID | Feature | Plan § | Gate / default | Cx | Depends on / notes |
|---|---|---|---|---|---|
| TS-23 | Caller identity: contact created on first contact by E.164 number; withheld number ⇒ one anonymous contact per call; identity always from call context, never from spoken claim (live path, §7) | §6 Callers, §7, §17 | `CORE` | M | Anonymous contacts need the `callback_number` extraction path when a callback is needed (§17) |
| TS-24 | Name rules: spoken name fills record only if none known; a *different* name is stored as **alias, never overwrite** (also covers shared numbers — multiple aliases, per-call summaries) | §6, §17 | `CORE` | L | `contacts.aliases[]` (§5) |
| TS-25 | Contact record: phone, name, email, language, aliases, tags, custom JSON, VIP, blocked + reason, `do_not_call`, call count, last call/summary, lead status/score/band, score lock + breakdown | §5 `contacts` | `CORE` | L | VIP/block/tags edited in Contacts screen (TS-60) |
| TS-26 | Blocked-caller treatment: hook-on ⇒ `is_blocked=yes` and agent politely ends call, call still logged; hook-off (default) ⇒ block at phone provider *if it allows* | §4 rule 12, §6, §17 | `OFF`-adjacent: full in-system blocking requires hook-full (DIF-01); hook-off enforcement is `VERIFY` provider capability | M | See Gap G-06 — do not roadmap "blocking" as unconditional |
| TS-27 | Lead score 0–100 computed after every connected call from `settings.scoring` weights — proposed weights (§6): intent house_construction/purchase_visit 45/50; price/product enquiry with named series 30 / without 20; branch_info only 5; estimate wanted +20; visit time given +15; quantity given +10; talk ≥60 s +10; same caller in last 7 days +10; spam/`do_not_call` ⇒ score 0, band closed | §6 scoring table | `CLIENT` weights are "proposals for the client to adjust"; schema default `scoring '{}'` — who seeds the §6 table at setup is unspecified (Gap G-10) | M | Depends on TS-13 extraction + TS-38 pipeline step. Worked example in plan: 45+20+10+10=85 hot |
| TS-28 | Bands hot ≥70 / warm 40–69 / cold 1–39 / closed 0; **breakdown + history stored per score**; human can correct a call's outcome or lock a score with a reason, both logged (`score_locked`, `human_override`, audit) | §5, §6, §14 `lead-score-override`, §16 | `CORE` | M | Override UI surface: call page "correct outcome" (TS-59) + contacts override function. Lock-vs-recompute interaction on later calls unspecified (Gap G-10) |

#### TS-D. Live call path & switches (§7) — the minimal path

| ID | Feature | Plan § | Gate / default | Cx | Depends on / notes |
|---|---|---|---|---|---|
| TS-29 | `create_ticket` — the **only** mid-call tool. Agent says a short line first, tool has short Sarvam Max-wait, failure message = calm sentence ("I have noted your request, the team will contact you"), reply saved to variables, agent repeats back only the returned number | §4 live tool, §7, §0 dec.3 | `CORE`, mode `on` default (DIF-02) | H | Latency-critical. One DB round trip; >~3 s ⇒ answer safely (§7). Depends on tool secret auth (TS-71) |
| TS-30 | Idempotent live tool: key = interaction_id + tool + normalised arguments in `tool_requests`; repeat call returns same answer, creates nothing twice; caller identity from call context only | §7 rules, §5 | `CORE` | M | Also covers tool+webhook double-ticket (TS-14) |
| TS-31 | No other live behaviour: branch/price/callback questions use **no live tool** (knowledge text / post-call extraction); no on-end hook (signed webhook delivers result) | §4, §7 "What is live and what is not" | `CORE` (by design — see ANT-03/04) | — | Design constraint, not a build item |
| TS-32 | Live function hygiene: one Edge Function kept warm (TS-76), secret-header auth (reject anything else), **never returns an error to the agent** — calm sentence on any failure, post-call step records everything | §7 rules, §14 | `CORE` + `VERIFY` custom headers on tools/hooks (§20) | M | Failure drill in §18.10 |

#### TS-E. Call result pipeline (§8) — "nothing lost, exactly once"

| ID | Feature | Plan § | Gate / default | Cx | Depends on / notes |
|---|---|---|---|---|---|
| TS-33 | Webhook intake (`webhook-sarvam`): verify signature + timestamp (reject >5 min old, bad ⇒ 401 `[VERIFY]` signed deliveries for deployments); insert raw payload into `webhook_events` with unique (`source`, `interaction_id`) — duplicate ⇒ 200 immediately; normalise payload; resolve callback time (§9 order) in code | §8 steps 1–3, §3, §16 | `CORE` + `VERIFY` | H | Raw payload is the safety copy for everything downstream. Unknown deployment id ⇒ ignored + logged (§17) |
| TS-34 | Atomic apply step 1 — caller + call: one Postgres function `apply_inbound_result` in **one transaction** — find-or-create contact (or anonymous if withheld), apply name/alias rules, update `call_count`/`last_call_at`/`last_summary`; upsert call by `interaction_id` (times, duration, transcript, variables, intent, outcome, sentiment, urgency, language, summary, product/brand/series, quoted items, visit fields); set `transferred` when outcome=transferred or end_reason=`CALL_TRANSFER`; store agent + published catalog version in force | §8 step 4, §6 Calls, §0 dec.11 | `CORE` | H | Depends on TS-33 + TS-23/24. Late/out-of-order events: upsert, no field goes backwards (§17) |
| TS-35 | Abandoned handling: duration <10 s with no extracted answers ⇒ `abandoned`; **only if** `missed_call_task` is on and number known ⇒ manual `missed_call` follow-up | §8 step 4, §0, §4, §17 | `OFF` for the follow-up (`missed_call_task=false`); abandoned marking `CORE` | M | Distinct from lost calls (DIF-09) — an abandoned call *did* reach the agent |
| TS-36 | Ticket step in pipeline: link the ticket the live tool created; if none and (`ticket_needed=yes` OR outcome is `ticket_created`/`message_taken`) create with source `post_call`; apply merge (TS-20) + priority (TS-16) rules; unique (call, type) index makes the two paths converge to one ticket | §8 step 4, §4, §6 | `CORE` | H | This is the fallback that makes live-tool failure invisible to callers (§18.10) |
| TS-37 | Callback step in pipeline: if `callback_requested=yes` and tool did not already create one, create the follow-up (manual by default, TS-46) | §8 step 4, §9 | `CORE` (manual) | M | Auto path is DIF-06 |
| TS-38 | Lead-scoring step: for new enquiries compute score/band/history (TS-27/28); empty extraction ⇒ score unchanged + review flag (§17) | §8 step 4 | `CORE` | M | Weights `CLIENT` (TS-27) |
| TS-39 | `do_not_call` step: flag contact, cancel open outbound follow-ups | §8 step 4, §9, §12, §16 | `CORE` | M | DPDP (TS-73). Also re-checked at dispatch time in auto mode (DIF-06) |
| TS-40 | Review-list flags: negative sentiment, high urgency, complaint, empty extraction, quoted price ≠ published list (DIF-05), wrong-language/unclear transcript (§17) ⇒ call lands on review list (`review_state`) for human correction (TS-28) | §8 Flags, §6, §17 | `CORE` | M | Review list surfaces on Today (TS-58) + §19 Day 7. Suggested block for >10 calls/day numbers (§13) also lands here |
| TS-41 | Audio step: mark `archive_pending` if audio mode requires it (DIF-11) | §8 step 4, §12 | `CORE` | L | Default `on_demand` ⇒ normally nothing pending |
| TS-42 | Failure semantics: any apply failure ⇒ event marked `failed` + error, raw payload already saved, function still answers **200**; only if saving the raw payload itself fails ⇒ 500 so Sarvam retries `[VERIFY]` retry rule | §8 step 5, §17 | `CORE` + `VERIFY` | M | Chicken-and-egg risk if Sarvam never retries and no raw row exists — Gap G-04 |
| TS-43 | Reconcile: every 15 min list Sarvam interactions (last 24 h) + failed webhook deliveries, backfill missing calls through the *same* `apply_inbound_result` `[VERIFY]` list includes inbound calls | §8 step 7, §11 | `CORE` + `VERIFY` | H | Depends on TS-34 idempotency. Backfill window vs downtime >24 h unspecified (Gap G-04) |

#### TS-F. Transfers & callbacks/follow-ups — manual defaults (§9)

Transfer situations (§4, all `PROPOSED` — script does not mention transfers; client confirms):

| Situation (§4) | Transfer? | Otherwise |
|---|---|---|
| Caller asks for a person / owner / manager | Yes, if on + someone available | Message + ticket |
| Complaint or dispute | Yes, if available, after noting problem | `complaint` ticket |
| Payment / billing / delivery / exchange / warranty | Yes, if available | `product_followup` or `complaint` ticket |
| Large/contractor order needing negotiation (client to confirm) | Yes, if available | `estimate_request` ticket |
| Agent could not answer after two tries | Yes, if available | `product_followup` ticket |
| Caller wants a particular branch | **No** — give that branch's confirmed number | — |
| Address, listed price, estimate details, visit planning | **Never** — agent completes these | — |

| ID | Feature | Plan § | Gate / default | Cx | Depends on / notes |
|---|---|---|---|---|---|
| TS-44 | Transfer execution (hook-off path): one **fixed** destination number in the agent's transfer setting; knowledge text states allowed hours once client gives them; outside hours or no number ⇒ agent takes details, creates ticket, tells caller team will call **without promising a time** | §9 Transfer, §4 rule 10 | `OFF` until client supplies destination + transfer hours (§0, §4, §21 Q10); `transfer_enabled=false` default | H | Requires Vobiz (supported E2E; not self-serve on Exotel, §3/§9) + real-phone testing — ring-out/voicemail counts as failed (§17). "Agent says one short line first" (§4 rule 10) |
| TS-45 | Transfer outcome recorded (`transferred`, end_reason); call page carries one-click **"Transfer answered? yes/no"** (system cannot see pickup) | §9, §15 Call page | `CORE` (storage field unspecified — Gap G-14) | L | Depends on TS-34. Automated failed-transfer *detection* is DIF-08 |
| TS-46 | Callbacks/follow-ups — **manual by default**: sources are post-call extraction (`callback_requested`, `callback_time_text`, `callback_datetime`), missed/lost call (only if TS-35 on), ticket needing a call, manual entry. If auto off **or** callback hours/days unset ⇒ every callback is a manual staff task; staff see `requested_text`; agent promises no time; **nobody is dialled automatically** | §9 Callbacks 1–2, §0 | `CORE` manual; auto is `OFF`+`CLIENT` (DIF-06) | M | No mid-call callback tool exists (ANT-03) |
| TS-47 | Follow-up record & lifecycle: kinds `callback`/`message`/`missed_call`/`manual`; statuses `scheduled`/`dialing`/`done`/`missed`/`needs_review`/`superseded`/`cancelled`; mode auto/manual; **one open callback per caller** (newer supersedes older); staff actions — Call now, snooze, set a time, reassign, close (from Today/Follow-ups) | §5 `followups`, §9 item 4, §15 | `CORE` (manual actions); `Call now` dialling itself rides on DIF-06 outbound capability `[VERIFY]` | M | `due_at` nullable in manual mode **[inferred]** — requested time kept as text (§9) |

#### TS-G. Business hours, schedule, releases — data side (§10)

| ID | Feature | Plan § | Gate / default | Cx | Depends on / notes |
|---|---|---|---|---|---|
| TS-48 | Hours/holidays data: per-day `business_hours` + per-branch `branches.hours` + `holidays` table; **no rows until client gives hours**; written into knowledge text at publish, or used live by hook-full; holiday with hook off is a note in published text (add before the day) or switch hook on | §5, §10, §15 Staff & hours | `OFF` (empty) + `CLIENT` per-branch hours/closed days/holidays (§21 Q5) | M | Feeds TS-12 speech rule + DIF-01 `business_status` (`open`/`closed`/`holiday`/`unknown`) |
| TS-49 | Deployment schedule pinned open 24×7 (00:00–23:59 IST) regardless of shop hours; shop-closed behaviour is agent speech (TS-12), never Sarvam schedule | §0 dec.7, §10 | `CORE` | L | What callers hear outside window/paused/busy is `[VERIFY]` (§20) — relevant to release pauses |

#### TS-H. Recordings, transcripts & privacy — storage side (§12)

| ID | Feature | Plan § | Gate / default | Cx | Depends on / notes |
|---|---|---|---|---|---|
| TS-50 | Transcripts stored on the call; with `mask_pii` on (**default true**) card-like digit runs and numbers after OTP/PIN-like words are masked **before saving** (audio is not masked) | §12, §5 settings, §15 Settings | `CORE` default-on, toggleable in Settings | M | Where masking runs in the pipeline is **[inferred]** `apply_inbound_result`/webhook normalisation — plan does not name the step (Gap G-15) |
| TS-51 | **Audio on demand (default):** play button → `recording-stream` checks role, fetches WAV from Sarvam by `interaction_id` (URL-encoded — id contains a slash), streams it; **nothing stored**; if Sarvam's interactions-list audio link opens in a browser, hand that out instead `[VERIFY]` | §12, §14, §0 dec.12 | `CORE` (`audio_mode='on_demand'`) + `VERIFY` | M | Why: WAV 1–2 MB/min `[VERIFY]` would fill the free 1 GB in a day or two (§2, §12). Sarvam-side retention unknown `[VERIFY]` — archive important calls early (DIF-11) |
| TS-52 | Personal-data handling of provider data: analytics responses contain full numbers ⇒ treat as personal data; no phone numbers or transcripts in logs | §12, §16 | `CORE` | L | Applies to Edge Function logs + `tool_requests` audit payloads — tension noted in Gap G-15 |
| TS-53 | **Contact erase (DPDP right):** `contact-erase` removes a person's contact, calls, notes and audio on request; tickets kept but anonymised | §12, §14, §16 | `CORE` | M | FK conflicts (wallet `call_id`, ticket links) unspecified — Gap G-15. Audit-logged (TS-72) |
| TS-54 | Retention & size guardrails: raw webhook payloads deleted after 7 days; oldest transcripts trimmed under a client-chosen retention period if DB nears limit; alert at 80% of DB/storage | §2, §11 daily-maintenance, §12 | Purge `CORE`; transcript-retention period `CLIENT` — **no settings column exists for it** (Gap G-16) | M | Runs as `daily-maintenance` job (TS-78) |

#### TS-I. Wallet & billing (§13)

| ID | Feature | Plan § | Gate / default | Cx | Depends on / notes |
|---|---|---|---|---|---|
| TS-55 | Prepaid ledger: `wallet_entries` kinds `topup`/`usage`/`adjustment`/`refund`; balance = sum (view `v_wallet`); admin-recorded top-ups with reference; GST recorded on top-up entries, invoiced **outside** the dashboard | §13, §5, §14 wallet | `CORE` | M | Depends on `rates` table (client rate/min, increment default 60 s, `gst_pct`, `effective_from` — rate changes never rewrite past calls) |
| TS-56 | Per-call charging in pipeline: billed minutes = ceil(duration ÷ increment); charge = minutes × client rate in force; one usage row per call (unique `call_id`); unconnected outbound callbacks not charged | §8 Wallet step, §13 | `CORE` | M | Whether short/inbound abandoned/spam calls with a duration are charged is **[inferred]** yes (duration-based) — confirm via §18.15 billing test (Gap G-17). Provider cost/margin **never** stored here (ANT-07) |
| TS-57 | **Inbound never hard-stops:** below `low_balance_amount` alert; at ~1 day credit another alert; at zero balance may go negative to `negative_grace` while alerts repeat; **nothing switches off automatically** — an admin decides whether to pause the deployment | §13, §0 dec.10, §17 | `CORE`; thresholds `CLIENT` (`low_balance_amount`/`negative_grace` null defaults) | M | `wallet-guard` job (TS-80) + Billing alert settings (TS-65). Asymmetry: auto-callback dispatch *does* require positive wallet (DIF-06) |

#### TS-J. Dashboard screens — core operational surface (§15, §1 frontend rules)

Frontend platform rules for all screens: static Next.js; reads via supabase-js under RLS; **every write through an Edge Function**; times shown IST, stored UTC; Realtime subscriptions on calls, tickets, follow-ups, wallet entries (§15). Full per-screen bullet inventory is in Appendix C — rows below are the categorised core.

| ID | Feature | Plan § | Gate / default | Cx | Depends on / notes |
|---|---|---|---|---|---|
| TS-58 | **Today page** (first screen): estimate requests waiting; complaints + urgent tickets; planned visits; callbacks due; flagged calls (negative sentiment); missed/lost calls; possible failed transfers; unanswered questions; low balance; near/past-due tickets **only if** due times set | §15 Today, §19 D5 | `CORE`; due widget `OFF`-gated (TS-17); lost/failed-transfer widgets depend on DIF-08/09 data existing | M | Aggregates TS-14/17/39/40/46/57. "Visit planned" has no contact field — **[inferred]** derived from calls (Gap G-14) |
| TS-59 | **Calls list + Call page:** filters (intent, outcome, category, brand, in-Vizag, sentiment, language, date, transferred, flagged); page shows audio (TS-51), transcript, extracted answers, quoted items + catalog version in force, linked ticket, cost; actions: correct outcome, transfer-answered yes/no, star for archive | §15 Calls, §14 call-review | `CORE`; star storage `[VERIFY]`-spec gap (Gap G-14) | H | §19 Day 4. Quoted-vs-published comparison shown here is fed by DIF-05 |
| TS-60 | **Contacts screen:** profile + timeline (calls, tickets, notes, follow-ups); VIP / block / tags; score-and-why (TS-27/28 breakdown); notes; erase entry point (TS-53) | §15 Contacts, §14 contacts-* | `CORE` | M | §19 Day 4 |
| TS-61 | **Tickets screen:** board by status + list; filter by type; estimate ticket shows name/place/in-Vizag/requirements/estimate-wanted; close with won/lost/no_response | §15 Tickets, §19 D5 | `CORE` | M | Depends on TS-14–19 |
| TS-62 | **Follow-ups screen:** callbacks/messages/missed calls with requested time, mode, Call now, snooze, set-a-time (full action set also on Today, §9) | §15 Follow-ups, §19 D6 | `CORE` manual; Call-now dialling `VERIFY` (DIF-06) | M | Depends on TS-46/47 |
| TS-63 | **Branches editor:** name, sells, phone, address, landmark, hours per branch + `needs_confirmation` badge; writes via `branches-update`, change-history/audit + catalog_version bump | §15 Branches, §5, §19 D4 | `CORE` editor; values `CONFIRM` | M | Feeds TS-03 knowledge block. Editing restricted to managers/admins (§15 Catalog note + §16 RLS) |
| TS-64 | **Catalog editor:** brands/series/prices/**units**/approximate flags/coil lengths (`pack_sizes`)/recommended/on-request notes; `needs_confirmation` badge; **bulk import** (`catalog-import`); change history (`catalog_changes`); out-of-date banner when published version lags | §15 Catalog, §5, §14 | `CORE` editor; values `CONFIRM` (series spellings, prices, units — §21 Q3/Q7) | H | §19 Day 4. Price quoted only when unit set **and** confirmed (§5). Publish action itself is DIF-04 |
| TS-65 | **Billing screen:** balance, days-of-credit-left, per-call charges, top-up history, alert settings (thresholds TS-57) | §15 Billing, §19 D7 | `CORE`; thresholds `CLIENT` | M | Depends on TS-55/56 |
| TS-66 | **Settings screen:** users & roles, languages, callback rules, due times, merging window, scoring weights, audio mode, notifications, PII masking (`settings-update`) | §15 Settings, §5, §14 | `CORE` screen; most values `CLIENT`/`OFF` defaults (see gate column per setting in §5) | M | Single row `settings.id=1`. This screen is where most `OFF` gates get turned on later — roadmap should treat it as the gate-control surface |
| TS-67 | **Agent screen (shell):** deployment status, version in use, published knowledge version, variables; Pause/Resume; guarded Release button; start-hook/ticket-tool switches (mechanics DIF-02/03) | §15 Agent, §14 deployment-*/agent-modes | `CORE` shell; Release `VERIFY` pause behaviour (§10/§20) | H | §19 Day 8 for release button. Status read via `deployment-sync` |

#### TS-K. Security, compliance & RLS (§16, §5 access rules)

| ID | Feature | Plan § | Gate / default | Cx | Depends on / notes |
|---|---|---|---|---|---|
| TS-68 | Auth + roles `admin`/`manager`/`agent`/`viewer` with `profiles.active` (deactivated ⇒ access ends immediately) | §5, §16, §17, §15 Settings | `CORE` | M | User admin function `users-admin` (§14, Appendix A) |
| TS-69 | **RLS on every table:** signed-in active users can read; managers/admins write contacts, tickets, follow-ups, branches, price list, settings; agents (client staff) update *assigned* tickets + add notes; **service role only** writes calls, wallet entries, webhook events, tool requests | §5 Access rules | `CORE` | H | §18.16 tests each role × every table/function. Viewer-read scope (raw payloads? wallet?) only narrowed by masking TS-70 — Gap G-19 |
| TS-70 | Viewer number masking: phone numbers shown masked to last 4 digits for `viewer` role | §12, §16, §18.16 | `CORE` | M | Distinct from transcript PII masking (TS-50) |
| TS-71 | Secrets & endpoint auth: Edge secrets `SARVAM_API_KEY`, webhook signing secret, tool secret header value, `CRON_SECRET` — never in browser/git; webhook = signature + 5-min window; tools/hooks = secret header; cron functions require `CRON_SECRET`; user functions check JWT + role; **all endpoints idempotent** | §16, §14 preamble, §7 | `CORE` + `VERIFY` header support (§20) | M | Depends on Sarvam `[VERIFY]` items |
| TS-72 | Audit log: score overrides, wallet entries, settings changes, releases, exports, erasures; every price/branch change to `catalog_changes`/`audit_log` **and** raises `settings.catalog_version` | §5, §16 | `CORE` | M | `catalog_version` bump drives TS-64 out-of-date banner + DIF-04 publish |
| TS-73 | India DPDP compliance set: recording notice in greeting (TS-02); honour `do_not_call` (TS-39); keep to callback hours (DIF-06); delete personal data on request (TS-53); never ask card/OTP/password (TS-11) | §16, §12 | `CORE`; callback-hours enforcement `OFF` until hours entered | M | — |
| TS-74 | Client-owned-project trust boundary mitigations: contract clause, client-only Sarvam workspace, Sarvam usage alerts, key rotation if relationship ends (RLS protects against mistakes, **not** against the project owner) | §16, §0 | `CORE` (contract/process, not code) + `VERIFY` Mumbai region availability | L | Plan's later step — gateway project holding the Sarvam key — is **future, not v1** (see Future Consideration) |
| TS-75 | Free-plan survivability on the call path: callers do not depend on Supabase while talking (hook off + ticket-tool fallback ⇒ agent works from its own instructions; webhook/reconcile record everything when project is back); hourly heartbeat + keep-warm + external uptime monitor alert the developer (a paused project cannot alert on itself) | §2, §11 | `CORE`; external monitor is an external free service `[VERIFY]` free tier exists | M | This is why TS-31 minimal-live-path is table-stakes-grade |

#### TS-L. Scheduled-jobs core subset (§11) — full 13-job inventory in Appendix B

Each job = pg_cron SQL check → pg_net POST to an Edge Function with `CRON_SECRET` (function invoked only when there is work); pg_cron runs UTC (03:00 IST = 21:30 UTC prior day). `job_runs` row per run.

| ID | Feature | Plan § | Gate / default | Cx | Depends on / notes |
|---|---|---|---|---|---|
| TS-76 | `keep-warm` every 5 min (always): pings the live function so tools answer fast (~8,600 calls/mo, inside free 500k) | §11, §7 | `CORE` | L | Keeps TS-29 latency viable |
| TS-77 | `retry-events` every 5 min (when a failed event exists): reprocesses `webhook_events` failures — §8: up to 5 tries then alert | §11, §8 step 6 | `CORE` | M | Pairs with TS-42 |
| TS-78 | `daily-maintenance` 03:00 IST (always): purge raw payloads >7 days + old job logs; DB/storage size check, alert at 80% | §11, §2 | `CORE` | M | Implements TS-54 |
| TS-79 | `heartbeat` hourly (always): touches the API, records a `job_runs` row (external monitor is TS-75) | §11, §2 | `CORE` | L | Free-plan 7-day inactivity-pause protection, backed by daily call traffic itself (§2) |
| TS-80 | `wallet-guard` every 5 min (always in §11 table): low-balance + grace-limit alerts | §11, §13 | `CORE` mechanism; thresholds `CLIENT`/null until set (TS-57) | L | Feeds TS-58 low-balance widget |

### Differentiators (Competitive Advantage)

These are plan features beyond a generic call log: they deliver caller-aware conversations, a safe publish discipline for spoken prices, self-healing ingestion, and billing/capacity intelligence — while defaulting to off until the client supplies the inputs that make them safe.

| ID | Feature | Value proposition | Plan § | Gate / default | Cx | Depends on / notes |
|---|---|---|---|---|---|---|
| DIF-01 | **Start-of-call hook — `lite` and `full` modes** (`caller-context` function). Lite: hook exists but endpoint answers instantly with empty values, reads nothing (one round-trip delay remains). Full: normalise number → contact lookup → `business_status` from hours/holidays (`unknown` if none) → transfer target from rota only if transfers on + someone available now → blocked/VIP/last summary/open ticket. Input variables: `caller_name`, `caller_known`, `language`, `previous_summary`, `open_ticket`, `business_status`, `transfer_available`, `transfer_number`, `is_blocked`. Unknown callers get safe defaults, created after the call | Personalised greeting ("Namaste, <name>…"), live open/closed/holiday truth, rota-accurate transfers, in-system blocking — the only caller-memory the agent can have | §4 input vars, §7 (modes + full-mode steps), §3, §19 D3 ("optional extra") | `OFF` default (`start_hook_mode='off'`); full mode `VERIFY` response format/timeout/receives caller number (§20) + timed greeting-delay test (§18.10) | H | Depends on TS-23/24/48 + staff rota (Staff & hours screen). `language` variable source unspecified (Gap G-04). Enabling full on/off is DIF-03 |
| DIF-02 | **Ticket-tool `lite` mode:** endpoint answers instantly with a plain "noted" reply; ticket is created after the call from extracted answers | Removes the mid-call pause entirely while keeping tickets reliable — the plan's named quick-fix if the tool pause is ever too long (§7) | §7 switches, §19 D3 | `on` default; `lite` switchable from dashboard, applies next call (DIF-03) | M | Depends on TS-36 post-call creation being trustworthy — which is why lite is safe |
| DIF-03 | **Two-level switch mechanics:** (a) *Lite* modes change only our endpoint ⇒ dashboard change, immediate next call, nothing in Sarvam. (b) Fully turning a hook/tool on/off is agent configuration ⇒ new committed agent version; deployment version changes only while paused ⇒ **guarded Release** (DIF-04) in a quiet hour with a short pause `[VERIFY]`. Keep two committed versions (with/without hook). Recommended launch: hook-off version live | Lets staff tune latency live without releases, while keeping full on/off changes versioned, tested and reversible | §7, §10, §14 `agent-modes` | `CORE` mechanism; full toggles `VERIFY`-dependent | H | Depends on DIF-04 release/rollback. "Keep two versions" is an operational requirement for the roadmap, not just code |
| DIF-04 | **Publish-to-agent workflow:** edit branches/prices (raises `catalog_version`, out-of-date banner TS-64) → Publish builds knowledge block from **confirmed rows only, with preview** → applied to a draft agent `[VERIFY]` Sarvam authoring API/MCP, else developer pastes → commit version → **test on staging number** with §18 scripted calls → release to live in quietest hour (pause → update `app_version` → resume; in-progress calls finish) → published + agent versions recorded, every call stores the version it ran on. **Rollback** = same steps with earlier version; guarded button shows confirmation + current call count | Spoken prices/branches are always traceable to a published snapshot; a bad release is reversible in minutes; price changes are deliberate, not accidental | §7 publish workflow, §10 releases, §14 `knowledge-publish` + `deployment-release`, §19 D3/D8 | `CORE` workflow; application step `VERIFY` (manual-paste fallback); pause behaviour `VERIFY` what callers hear | H | Depends on TS-63/64 editors + staging deployment (TS-01). Manual-paste path is developer-ops, not a dashboard feature (Gaps G-04/G-14) |
| DIF-05 | **Quoted-price safety net:** each call's extracted `quoted_items` compared with the published list; missing/differing price ⇒ call flagged to review list (TS-40). No live lookup exists, so this audit is the proof of what was actually said vs. what should have been said | Catches hallucinated/mis-priced quotes the same day, before they become disputes; feeds Catalog corrections via Reports (DIF-13) | §0 dec.5, §7 safety net, §8 Flags | `CORE` | M | Depends on TS-13 `quoted_items` fidelity + DIF-04 published snapshot. Matching/parsing rules for free-text quotes unspecified (Gap G-18) |
| DIF-06 | **Automatic callbacks engine** (all of it gated): client enables `callback_auto_enabled` + enters hours/days/gap/max-attempts/max-days-ahead. *Time resolution* (in pipeline, in order): valid `callback_datetime` → `callback_time_text` parsed relative to call start IST → unclear ⇒ manual needs-a-time follow-up. *Validate/adjust:* ≥5 min ahead, within max-days-ahead; outside callback hours/days ⇒ moved to next open slot, marked `adjusted`, requested time kept. *Dispatch:* pg_cron every minute → `dispatch-due` locks due rows (skip locked), ≤ `max_parallel_instant` (default 3), checks not `do_not_call`, inside callback hours, **wallet positive**, no open call to that number → `dialing` → instant outbound call carrying `caller_name`, `previous_summary`, ticket reason, `callback_time_text`, `call_type=callback` (~1–2 min after due). *Result:* connected ⇒ done + ticket updated; not connected ⇒ retry after gap to max ⇒ missed + staff notified; new request on the call ⇒ new follow-up | Callers who asked get called back without staff triage; every guard (hours, wallet, do-not-call, concurrency) is checked before dialling | §9 Callbacks 3–4, §11 dispatch-due, §19 D6 ("manual first, automatic when client's rules are in") | `OFF` + `CLIENT` (§21 Q11) + `VERIFY` outbound-capable connection, same agent inbound+outbound, caller-ID presentation (§20) | H | Depends on TS-46/47 + TS-13 callback extraction + TS-55 wallet. "Next slot" granularity/overnight rule unspecified (Gap G-11) |
| DIF-07 | **Rota-picked transfer destination (hook-full only):** hook picks destination from `staff_directory` (department, days, from/to, rank) at that moment instead of the single fixed number | Transfers reach a person who is actually available, per branch/department rota | §7 full hook, §9, §5 `staff_directory`, §15 Staff & hours | `OFF` (needs DIF-01 full + TS-44 gate) + `VERIFY` Sarvam one-destination/fixed-vs-variable (§20) | H | See Gap G-07 — plan asserts both one-fixed-destination (hook-off) and rota-picked (hook-on); the variable mechanism is `[VERIFY]` |
| DIF-08 | **Possible-failed-transfer detection:** caller who rings again within 30 min of a transfer is flagged; surfaces on Today; ring-out/voicemail destination counts as failed | Staff can rescue callers whose transfer silently failed — the system otherwise cannot see pickup (TS-45) | §9, §15 Today | `CORE` detection over TS-45 data | M | Depends on TS-34 transferred flag accuracy `[VERIFY]` webhook shows transfer (§20) |
| DIF-09 | **Lost-call check:** hourly compare of phone-provider (Vobiz) call records for the business number vs. our calls; inbound record with no match ⇒ `missed_call` follow-up. If provider has no records API/export ⇒ client uploads call report **weekly on a screen built for it** `[VERIFY]` | Finds calls that never reached the agent (busy lines, provider faults) — no webhook will ever announce them | §8 step 8, §11 lost-call-check, §0 dec.9 | `OFF` until a provider records source exists (`VERIFY` Vobiz API/export, §20); weekly-upload screen has no §15 screen (Gap G-12) | H | Depends on Vobiz records access. Whether creation is also gated by `missed_call_task` is ambiguous (Gap G-12) |
| DIF-10 | **Capacity watch:** estimate concurrent calls from overlapping start/end times; alert at 70% of plan limit; weekly peak-concurrency report. Sizing formula: peak-hour calls × avg minutes ÷ 60 (30/hr × 3 min = 1.5 avg ⇒ plan ≥5 lines) | Warns before callers hit busy/no-answer; evidence for asking Sarvam for a higher limit pre-launch | §2 Capacity, §10, §11 capacity-watch, §15 Reports | `CORE` mechanism; limit itself `VERIFY` Sarvam plan concurrency + inbound pricing (§20); volume inputs `CLIENT` (§21 Q14 — scenarios until then) | M | §19 D8. Scenario table §2 (50/150/300 calls/day) is the until-then sizing |
| DIF-11 | **Audio archive modes beyond on-demand:** `flagged_only` (complaints, negative sentiment, urgent, starred) or `all`; archive job copies within `audio_archive_cap_mb` (default 600 MB) and evicts oldest **unstarred** first; Sarvam retention unknown ⇒ archive early | Keeps legally/operationally important audio inside the free-plan storage cap without hoarding every WAV | §12, §5 `audio_mode`, §8 Audio step, §11 audio-archive | `on_demand` default; mode choice `CLIENT`. `all` explicitly "not suitable for the free plan" (§12) | M | Depends on TS-41 `archive_pending` + TS-59 star **[inferred]** star field gap (G-14). Default-mode wording tension: G-20 |
| DIF-12 | **Daily digest:** at client-set time, yesterday's calls/tickets/hot leads/planned visits (+ missed due times if set) by email or WhatsApp — only if client turns it on | Owner visibility without logging into the dashboard | §11 daily-digest, §0, §21 Q16 | `OFF` (`digest_enabled=false`, time/recipients null) + `CLIENT`; WhatsApp sender entirely unspecified (Gap G-13) | M | §19 D8. §11 "runs when: Always" vs default-off ⇒ **[inferred]** job no-ops when disabled |
| DIF-13 | **Deep Reports screen** (`report-volume/outcomes/intents/sla/capacity/products/unanswered` functions): calls by hour/day; intents; brands/series asked about; price enquiries + what was quoted; estimate requests in/outside Vizag; visits planned by branch; unanswered questions (feeds price-list/script fixes); outcomes (AI-resolved/transferred/ticket/callback); AHT; sentiment; repeat callers; peak concurrency; cost per call | Turns the call log into buying-demand intelligence: what to stock, what to price, what the agent couldn't answer | §15 Reports, §14 Reports, §19 D7 | `CORE` set; `report-sla` output `OFF`-gated with TS-17; cost-per-call is *client-rate* cost (TS-56) — provider cost stays outside (ANT-07) | H | Depends on TS-13/34 data quality. Function↔metric mapping is not 1:1 in the plan (Gap G-18) |
| DIF-14 | **Weekly backup export + off-project copy:** Sun 02:00 IST export (contacts, calls **without transcripts**, tickets, follow-ups, wallet), keep 4, copy sent to the developer; plus manual export before any major change. Substitute for the free plan's lack of backups | A survivable copy exists outside the client project if it is deleted/paused/corrupted | §2, §11 weekly-export, §16 Backups | `CORE`; copy delivery `VERIFY` a free email sender (§11/§20) | M | §19 D8. Export-without-transcripts scope vs. restore completeness: Gap G-16 |
| DIF-15 | **Ticket-SLA job:** every 5 min, SQL-only until action is needed → alerts + escalates near/past-due tickets | SLA enforcement without a server | §11 ticket-sla, §6 | `OFF` until `sla_hours` set (TS-17); escalation target unspecified (Gap G-09) | M | Depends on TS-17 settings shape |
| DIF-16 | **Human-correction loop as a working surface:** review list (TS-40) + correct-outcome (TS-59) + score lock/override with reason (TS-28) + audit (TS-72) — mis-extractions and mis-scores are fixable same-day and the fix is logged | Keeps extracted data trustworthy as the source for tickets, scores and Reports | §6, §8, §14 `call-review`/`lead-score-override`, §19 D7 | `CORE` | M | Depends on TS-34/38. Whether corrections re-run scoring/pricing audits is unspecified (Gap G-10) |

### Anti-Features (Deliberately NOT Built)

From `PROJECT.md` Out of Scope and the plan's defaults-off decisions. These are exclusions to defend in roadmap/planning reviews — **not** deferred backlog (except where the plan itself names a later possibility).

| ID | Anti-feature | Why avoid (plan reason) | What the plan does instead | Source |
|---|---|---|---|---|
| ANT-01 | VPS / any always-on server | Central constraint: all backend lives in Supabase Edge Functions + pg_cron/pg_net; a server adds cost/ops and the agreed free plan covers the load | Static Next.js + Supabase only; jobs via pg_cron → pg_net → Edge Function | §0 dec.1, §1, PROJECT.md |
| ANT-02 | Mid-call branch/price lookup tools | Every live call adds a pause; branch/price data in instructions adds no noticeable delay | Data baked into generated knowledge text; changes land at next release (DIF-04) | §0 dec.3–4, §4, §7 |
| ANT-03 | Mid-call callback tool | Callback requests are captured reliably as extracted answers after the call; a live tool would pause the line for no benefit | `callback_requested`/`callback_time_text` extraction → follow-up (TS-37/46) | §4 live tool, §7, §9 |
| ANT-04 | On-end hook | Redundant: the signed post-call webhook already delivers the result with its own retry/reconcile net | `webhook-sarvam` pipeline (TS-33–43) | §7 "What is live and what is not" |
| ANT-05 | Known-callers CSV upload to Sarvam | Exists on the platform but goes stale; the start hook reads our DB live when enabled | DIF-01 hook (when on); nothing when off (accepted) | §3, §7 |
| ANT-06 | Multiple transfer destinations per agent / department routing in one agent | Sarvam allows one destination per agent; departments would need separate numbers **and deployments** — a later step | One fixed number (TS-44) or hook-picked variable (DIF-07 `[VERIFY]`) | §3, §9 |
| ANT-07 | Storing our provider cost/margin in the client's database | Commercial separation: the client owns the project and can in principle read everything in it | Wallet holds client rate only (TS-55); our cost-per-minute tracked outside, weekly usage reconciliation done on our side | §0 dec.10, §13, §16 |
| ANT-08 | Instant price changes during a live call | Accepted trade for the no-live-lookup design (ANT-02); instant push would require live tools | Next-release publish (DIF-04); `quoted_items` + published version prove what was said. *Only if the client later needs instant changes:* a live lookup tool behind its own switch (§7 step 5) | §0 dec.4, §7, §17 |
| ANT-09 | Hard-stopping inbound calls at zero credit / auto-pausing deployment on balance | A caller must never be dropped because of billing | Negative grace + repeating alerts; only a human admin may pause (TS-57). (Outbound auto-callbacks *do* gate on positive wallet — DIF-06) | §13, §0 dec.10 |
| ANT-10 | Agent inventing: unconfirmed branch details, unit-less or unlisted prices, wire prices (none in script), price totals, hours when unentered, guesses for unknown items | "Nothing invented" is the core value; the script is silent/illegible in many places and unknowns stay null/off | Speak only the confirmed published block (TS-03/06/12); unknown/unlisted ⇒ take details + ticket (TS-08); totals never added — unit price + estimate offer | §0, §4 rules 2/5/7/11, §17 |
| ANT-11 | Refusing (or dead-ending) house-construction callers outside Vizag | Script is silent; refusing loses leads staff could judge | Collect everything, flag `outside_vizag`, staff decide, agent never refuses (TS-09) | §0, §4 step 4, §5 |
| ANT-12 | Automatic outbound dialling while auto-callbacks are off or callback hours/days unset; promising a callback time in manual mode; dialling a `do_not_call` contact | Client hasn't agreed the policy; DPDP + honouring the caller's stated preference | Manual staff tasks only, no time promised (TS-46); auto engine DIF-06 checks hours + `do_not_call` before every dial | §0, §9, §16 |
| ANT-13 | Storing all call audio by default | WAV at 1–2 MB/min fills the free 1 GB tier in a day or two | On-demand streaming default; archive only flagged/chosen within cap (TS-51, DIF-11). `audio_mode='all'` is selectable but plan-flagged unsuitable | §2, §12 |
| ANT-14 | Multi-tenant support (tenant column, shared project across clients) | One project per client is the deployment model; tenant machinery would be pure overhead and leak risk | Single-client schema, no tenant column; separate project per client | §5, PROJECT.md |
| ANT-15 | Depending on paid Supabase plan features | Agreed budget is the free plan; a paused/slow free project must not hurt callers | Design survives pause/slowness (TS-75); weekly export replaces absent backups (DIF-14) | §2, PROJECT.md |
| ANT-16 | Answering live in languages the client hasn't named and tested | Speech quality per language is `[VERIFY]`; wrong-language greeting/understanding destroys trust | Setup blocker: named + tested on staging before live (TS-05) | §0, §20, §21 Q6 |
| ANT-17 | Defaulting ticket due times, merge windows, or missed-call tasks when the client hasn't set them | Invented SLAs create false overdue alerts and wrong merges | Null/false ⇒ feature off, no alerts (TS-17/20/35). Unknowns are null/off, never defaulted (plan §5 principle) | §0 table, §5 settings |
| ANT-18 | Overwriting a contact's known name with a spoken name (or trusting spoken number/name for identity) | Shared/family numbers and mis-heard names are normal; identity must come from call context | Alias-never-overwrite (TS-24); identity from call context only (TS-23/29) | §6, §7, §17 |
| ANT-19 | Building dashboard features on Sarvam's knowledge-base / voicemail-detection / A-B experiments platform capabilities | §3 lists them as platform features, but **no §4–15 feature uses them** — scope here is the generated instruction block, not KB tooling | Not in v1 scope. Flagged as unspecified in Gap G-20 — roadmap must not silently add KB/voicemail/A-B screens | §3 (absence in §§4–15) |
| ANT-20 | Our-own gateway project holding the Sarvam key (called out in §16 trust boundary) | Explicitly "a later step" — v1 relies on contract/workspace/rotation mitigations (TS-74) | Deferred by the plan itself; listed under Future Consideration, **not** v1 backlog | §16 |

## Appendix A — Edge Function inventory (§14)

Auth model (§14 preamble): user-facing functions check JWT + role; cron functions require `CRON_SECRET`; live-call routes check the tool secret. All Sarvam API calls go through **one client module** (15 s timeout, 2 retries with backoff on 5xx/429, no blind retry of create calls).

| Group | Functions (as named in §14) | Auth | Serves feature IDs |
|---|---|---|---|
| Admin | `users-admin`, `settings-update`, `staff-update` (rota), `hours-update` (business hours + holidays), `branches-update`, `catalog-update`, `catalog-import` | JWT + role | TS-63/64/66/68, TS-48, Settings gate surface |
| Contacts | `contacts-update`, `contacts-merge`, `contact-notes`, `contact-block`, `contact-erase`, `lead-score-override` | JWT + role | TS-25/28/53/60. *Merge semantics beyond the name are unspecified — Gap G-15* |
| Tickets | `tickets-create`, `tickets-update` (status, priority, assignee, resolution), `ticket-events` | JWT + role | TS-14–22/61 |
| Follow-ups | `followups-create`, `followups-update` (time, snooze, reassign, close), `followups-call` | JWT + role | TS-46/47/62; `followups-call` dialling rides on DIF-06 `[VERIFY]` |
| Calls | `call-review` (correct outcome, transfer-answered), `recording-stream`, `export-calls` | JWT + role | TS-51/59; export-calls ↔ DIF-14 export scope |
| Live | `tool-create-ticket` (only mid-call tool), `caller-context` (only if start hook on), `knowledge-publish` (builds knowledge text, prepares release), `agent-modes` (hook/tool switches) | Tool secret header | TS-29/30/32, DIF-01/02/03/04. §14 heads this "one function, several routes" — deployed-function count is **[inferred]** 1 live function with 4 routes, matching §7 "one Edge Function, kept warm" |
| Deployment | `deployment-sync` (status/version), `deployment-pause`, `deployment-resume`, `deployment-release` (guarded pause → version update → resume, with rollback) | JWT + role (release: admin-guarded per §10) | TS-67, DIF-03/04 |
| Wallet | `wallet-topup` (admin), `wallet-summary` | JWT + role (topup admin-only) | TS-55/65 |
| Reports | `report-volume`, `report-outcomes`, `report-intents`, `report-sla`, `report-capacity`, `report-products`, `report-unanswered` | JWT + role | TS-59, DIF-10/13/15 |
| Webhook | `webhook-sarvam` | Signature + 5-min window (TS-71) | TS-33–43 |
| Cron only | `keep-warm`, `dispatch-due`, `retry-events`, `reconcile`, `lost-call-check`, `ticket-sla`, `wallet-guard`, `capacity-watch`, `daily-digest`, `audio-archive`, `daily-maintenance`, `weekly-export`, `heartbeat` | `CRON_SECRET` | Appendix B (13 jobs) |

**Count note:** 53 named endpoints/functions across groups, with the Live-group caveat above. **[inferred]** — the roadmap should budget the live function as one latency-critical deployable, not four.

## Appendix B — Scheduled jobs: all 13 (§11)

Pattern for every job: pg_cron SQL check → pg_net POST to Edge Function with `CRON_SECRET` (invoked only when there is work). Times: pg_cron is UTC (03:00 IST = 21:30 UTC previous day). Each run writes a `job_runs` row. "Runs when" below is quoted from §11; where §11 says "Always" but a settings gate exists, the gate column governs actual behaviour **[inferred no-op]**.

| # | Job | Schedule (§11) | Runs when (§11) | Does (§11) | Category / gate |
|---|---|---|---|---|---|
| 1 | `keep-warm` | Every 5 min | Always | Pings live function so tools answer fast | TS-76 `CORE` |
| 2 | `dispatch-due` | Every minute | A follow-up is due | Places (auto) callbacks | DIF-06 `OFF`+`CLIENT`+`VERIFY` |
| 3 | `retry-events` | Every 5 min | A failed event exists | Reprocesses failed webhook events | TS-77 `CORE` |
| 4 | `reconcile` | Every 15 min | Always | Backfills missed calls (pull last 24 h + failed deliveries) | TS-43 `CORE`+`VERIFY` |
| 5 | `lost-call-check` | Hourly | A provider-records source exists | Finds calls that never reached the agent | DIF-09 `OFF` until source exists |
| 6 | `ticket-sla` | Every 5 min | A ticket is near/past due (SQL-only until action needed) | Alerts and escalates | DIF-15 `OFF` until `sla_hours` set |
| 7 | `wallet-guard` | Every 5 min | Always | Low-balance alerts, grace-limit alert | TS-80 mechanism `CORE`; thresholds `CLIENT` |
| 8 | `capacity-watch` | Every 15 min | Always | Concurrency vs plan limit (alert 70%) | DIF-10 `CORE` mechanism; limit `VERIFY` |
| 9 | `daily-digest` | Client-set time | Always (§11) — but digest off by default (§0) | Yesterday's calls/tickets/hot leads/planned visits (+ missed due times if set), email/WhatsApp, only if client turns it on | DIF-12 `OFF`+`CLIENT` |
| 10 | `audio-archive` | Every 5 min | Audio is pending | Copies chosen audio within cap | DIF-11 `on_demand` default ⇒ rarely pending |
| 11 | `daily-maintenance` | 03:00 IST | Always | Deletes raw payloads >7 days + old job logs; DB/file-storage check, alert at 80% | TS-78 `CORE` |
| 12 | `weekly-export` | Sunday 02:00 IST | Always | Backup export (contacts, calls w/o transcripts, tickets, follow-ups, wallet); keeps 4; copy to developer | DIF-14 `CORE`+`VERIFY` email sender |
| 13 | `heartbeat` | Hourly | Always | Touches the API, records a `job_runs` row | TS-79 `CORE` (+ external monitor TS-75) |

Sizing note (§2/§11): keep-warm ≈ 8,600 function calls/month; total Edge Function use ≈ 6k/22k/45k per month at 50/150/300 calls/day — all far inside the free 500k/month. Job count is **not** a cost risk; webhook/retry call volume is the one to watch under `reconcile` storms **[inferred]**.

## Appendix C — Frontend screens: all 13 (§15)

Static Next.js (host per PROJECT.md decision — see Gap G-02). Reads under RLS via supabase-js; every write via Edge Function; IST display / UTC storage; Realtime on calls, tickets, follow-ups, wallet entries.

| # | Screen (§15) | Contents (§15 verbatim scope) | Category / gate |
|---|---|---|---|
| 1 | Today | Estimate requests waiting; complaints + urgent; expected visits; callbacks due; flagged calls; missed/lost calls; possible failed transfers; unanswered questions; low balance; near/past-due tickets if due times set | TS-58 `CORE` (conditional widgets gated as noted) |
| 2 | Calls | Filters: intent, outcome, product category, brand, in-Vizag, sentiment, language, date, transferred, flagged | TS-59 `CORE` |
| 3 | Call page | Audio; transcript; extracted answers; quoted prices + catalog version; linked ticket; cost; correct-the-outcome; transfer-answered yes/no; star (archive) | TS-59 `CORE`; star field Gap G-14 |
| 4 | Contacts | Caller profile + timeline (calls/tickets/notes/follow-ups); VIP/block/tags; score + why | TS-60 `CORE` |
| 5 | Tickets | Board by status + list; filter by type; estimate ticket detail (name/place/in-Vizag/requirements/estimate-wanted); close won/lost/no-response | TS-61 `CORE` |
| 6 | Follow-ups | Callbacks/messages/missed calls; requested time; mode; Call now; snooze; set a time | TS-62 `CORE` manual |
| 7 | Catalog | Brands/series/prices/units/approx flags/coil lengths/recommended/on-request; needs-confirmation badge; bulk import; change history; out-of-date banner + Publish-to-agent button; managers/admins only | TS-64 editor `CORE`; values `CONFIRM`; Publish = DIF-04 |
| 8 | Branches | Name, sells, phone, address, landmark, hours per branch; needs-confirmation badge | TS-63 editor `CORE`; values `CONFIRM` |
| 9 | Staff & hours | Rota; business hours; holidays; who a transfer goes to now | TS-81 **[inferred ID]** — data `OFF`/`CLIENT` (TS-48); "who now" needs DIF-01/07 |
| 10 | Agent | Deployment status; version in use; published knowledge version; variables; start-hook + ticket-tool switches; Pause/Resume; guarded Release | TS-67 shell `CORE`; switches DIF-02/03; Release DIF-04 |
| 11 | Billing | Balance; days of credit left; per-call charges; top-up history; alert settings | TS-65 `CORE` |
| 12 | Reports | Volume by hour/day; intents; brands/series asked; price enquiries + quoted; estimates in/outside Vizag; visits by branch; unanswered questions; outcomes; AHT; sentiment; repeat callers; peak concurrency; cost per call | DIF-13 `CORE` |
| 13 | Settings | Users/roles; languages; callback rules; due times; merging; scoring weights; audio mode; notifications; PII masking | TS-66 `CORE` screen — the gate-control surface for all `OFF` items |

## Feature Dependencies

```
[Editors: Branches TS-63 + Catalog TS-64 + needs_confirmation]
    └──requires──> [Publish DIF-04: confirmed-only knowledge block]
                        └──requires──> [Staging deployment + §18 scripted tests]
                                            └──requires──> [Guarded Release / Rollback]
[Agent config: instructions + TS-13 output vars (§19 D1)]
    ├──requires──> [Knowledge block DIF-04]        (agent speaks only published text)
    └──requires──> [Named languages TS-05]          (go-live blocker, not build blocker)
[Webhook TS-33] ──requires──> [apply_inbound_result TS-34 atomic]
    ├──requires──> [Ticket linking/creation TS-36] <──enhances── [Live tool TS-29 (on/lite DIF-02)]
    ├──requires──> [Manual follow-ups TS-46/47] ──enhances──> [Auto callbacks DIF-06]
    ├──requires──> [Lead scoring TS-27/28]     ├──requires──> [Wallet usage TS-56]
    └──requires──> [Review flags TS-40] ──enhances──> [Reports DIF-13 + corrections DIF-16]
[Start hook full DIF-01] ──requires──> [Hours/holidays TS-48 + Rota TS-81]
    └──enhances──> [Transfers TS-44 → rota destination DIF-07] · [Blocking TS-26]
[Transfers TS-44] ──requires──> [Client destination + hours (CLIENT)] · [Vobiz E2E VERIFY]
[Reconcile TS-43] ──requires──> [TS-34 idempotency] · [Lost-call DIF-09] requires [Vobiz records VERIFY]
[Every dashboard screen] ──requires──> [TS-34 stored calls + RLS TS-69]
[Lite switches DIF-02/03] ──conflicts──> [Full on/off without release]  (full toggles need a new agent version)
[Audio on-demand TS-51] ──conflicts──> [audio_mode=all on free plan]     (ANT-13)
```

### Dependency Notes

- **Publish (DIF-04) requires the editors first:** without Branches/Catalog + confirmation badges there is nothing safe to publish; conversely the agent must never speak editor data that hasn't gone through publish → staging test → release. Roadmap order: editors (Day 4) can precede publish tooling (Day 3 in §19 builds the builder early against seeded data) — either way, *speech* enablement is last.
- **Everything operational requires the atomic pipeline:** Tickets, Today, Calls, Contacts timeline, scoring, wallet usage, Reports and all alerts are projections of `apply_inbound_result` (TS-34). The §19 order (webhook Day 2 before frontend Day 4) is dependency-correct and should be preserved at phase level.
- **Live tool (TS-29) enhances, never replaces, post-call creation (TS-36):** lite mode (DIF-02) is safe precisely because TS-36 exists. Deleting the fallback to "simplify" would break DIF-02 and TS-42.
- **Hook-full (DIF-01) requires hours + rota data that ship empty:** building it before TS-48/TS-81 have *any* client data yields a feature whose every branch returns `unknown`/unavailable. It is correctly an "optional extra" (§19 Day 3), not a launch dependency — greeting, tickets and transfers all work hook-off (TS-02/36/44).
- **Auto callbacks (DIF-06) require manual follow-ups (TS-46/47) first** — manual is the permanent fallback state for unclear times and disabled auto mode. Roadmap must not phase auto-dispatch before the manual queue + `needs_review` path exist.
- **Transfers engage only when three independent gates open:** client destination+hours, Vobiz E2E support, *and* (for rota picking) hook-full. Any one missing ⇒ TS-44 message+ticket path, which must be built and tested first (§18.8).
- **Reconcile (TS-43) and lost-call (DIF-09) are complements, not substitutes:** reconcile recovers calls that reached Sarvam; lost-call finds calls that never did. Neither replaces the webhook (TS-33).
- **Conflicts to keep explicit in planning:** hook-full vs greeting latency (mitigated by lite/empty-response pattern); `audio_mode='all'` vs free storage (ANT-13); full switch toggles vs no-release expectation (DIF-03 — only lite is instant).

## MVP Definition

### Launch With (v1) — enabled at launch under plan defaults

- [ ] 24×7 Sarvam agent on Vobiz number: plain greeting with AI disclosure + recording notice *(wording `CONFIRM`)*, branch knowledge and switch prices **only from the published block of confirmed rows** (TS-01–08, TS-48/49)
- [ ] House-construction capture (incl. outside-Vizag collect-and-flag) + purchase/visit recording (TS-09/10)
- [ ] `create_ticket` live tool (`on`) with calm fallback, idempotency, secret auth (TS-29–32); branch/price/callback questions stay tool-free
- [ ] Signed webhook → atomic `apply_inbound_result`: caller (aliases), call, abandoned, ticket link/create, manual callback, lead score + breakdown, `do_not_call`, review flags, wallet usage, event processed (TS-33–43)
- [ ] Ticket rules/lifecycle for the 4 types (estimate/high, product_followup/normal, complaint/high `[PROPOSED]`, callback/normal); merge/reopen/SLA/due **present but inert** until settings are given (TS-14–22)
- [ ] Manual callbacks/follow-ups only; agent promises no time; transfers **off** until destination+hours exist, then fixed-number path (TS-44–47)
- [ ] Dashboard: Today, Calls + Call page (on-demand audio, transcript, extracted, quoted vs published, correct-outcome, transfer-answered), Contacts (score-and-why, VIP/block/tags/aliases), Tickets, Follow-ups, Catalog + Branches editors with confirmation badges/change history, Staff & hours, Agent (status/switches/pause/resume), Billing, Reports (core set), Settings (TS-58–67, TS-81, Appendix C)
- [ ] Wallet ledger at client rate, never-hard-stop alerts (TS-55–57); RLS roles + viewer masking + audit + DPDP basics (TS-68–75)
- [ ] Jobs: keep-warm, retry-events, reconcile, wallet-guard, daily-maintenance, heartbeat (TS-76–80) + capacity-watch/dispatch/lost-call/sla/digest/archive/export **built, dormant where gated** (Appendix B)
- [ ] Publish → staging test → guarded release/rollback with per-call version recording (DIF-04/05) and the §18 scripted test pass before number forwarding (go-live mechanics §10/§19 Day 10)

### Ship Built-But-Disabled — awaiting client answers (no extra build later, config only)

These are **inside v1 scope** (the plan builds the mechanism Day 3/6/8); "deferred" here means *disabled at launch*, not unbuilt:

- [ ] Start hook `lite`/`full` (DIF-01) — awaiting language/hours/rota data + `[VERIFY]` timing tests; launch recommendation is hook-off version live (DIF-03)
- [ ] Automatic callbacks (DIF-06) — awaiting §21 Q11 policy + `[VERIFY]` outbound path
- [ ] Transfers + rota picking (TS-44/DIF-07) — awaiting destination + hours (Q10)
- [ ] SLA due times + `ticket-sla` escalation (TS-17/DIF-15), merge/reopen windows (TS-20/21), missed-call tasks (TS-35) — awaiting Q12/Q13 settings
- [ ] Daily digest (DIF-12) — awaiting Q16 (time/recipients/channel; sender `[VERIFY]`)
- [ ] Lost-call check (DIF-09) — awaiting Vobiz records API/export or weekly-upload routine
- [ ] Audio `flagged_only` archiving (DIF-11) — awaiting client audio-mode choice
- [ ] Opening-hours speech (TS-12) — awaiting hours entry (Q5); until then the agent is silent on hours by design

### Add After Validation (v1.x) — turn-ons triggered by evidence, not dates

- [ ] Hook `full` — trigger: greeting-delay timings (§18.10) acceptable **and** client supplies hours/rota/languages
- [ ] Ticket-tool `lite` as standing mode — trigger: measured mid-call pause complaints/data, or endpoint incidents (§18.10 drills)
- [ ] Auto callbacks — trigger: Q11 answered + test callback §18.7 passes (incl. outside-hours/vague/no-answer cases)
- [ ] Transfers on — trigger: destination+hours entered + §18.8 real-phone tests (free transfer, ring-out, nobody-free)
- [ ] Reports-driven Catalog/script fixes — trigger: first weeks of `unanswered_question` + quoted-price audit data (DIF-05/13) reviewed with client

### Future Consideration (v2+) — only where the plan itself defers

- [ ] Gateway project holding the Sarvam key (§16 "a later step") — trust-boundary hardening beyond v1 mitigations (ANT-20)
- [ ] Separate deployments/numbers per department for multiple transfer destinations (§9 "a later step") (ANT-06)
- [ ] Live price-lookup tool behind its own switch *only if* the client later needs instant price changes (§7 step 5) (ANT-08)
- [ ] Knowledge-base / voicemail-detection / A-B experiments (§3 platform features with no §4–15 feature) — **not planned**; would require amending the fixed plan (ANT-19/Gap G-20)

## Feature Prioritization Matrix

Epic-level roll-up for roadmap ordering **[inferred from §19 + dependencies]** — detail lives in the TS/DIF tables above.

| Epic (feature IDs) | User value | Implementation cost | Priority |
|---|---|---|---|
| Schema, RLS, seeded branches/catalog (`needs_confirmation`), agent config + extraction (TS-13/63/64/69) | HIGH | MEDIUM | P1 — Day 1 foundation |
| Webhook + atomic apply + contacts + wallet usage + fixtures (TS-33–43/56) | HIGH | HIGH | P1 — Day 2; everything projects from this |
| Live `create_ticket` (+lite) + knowledge builder/publish + hook-as-extra (TS-29–32, DIF-01–05) | HIGH | HIGH | P1 core on/lite; P2 hook-full |
| Dashboard shell, Calls/Call page, Contacts, Catalog/Branches editors (TS-58–64) | HIGH | HIGH | P1 — Day 4 |
| Tickets board + Today + alerts (TS-14–22/58) | HIGH | MEDIUM | P1 — Day 5 |
| Follow-ups manual + callback engine skeleton (TS-46/47) | HIGH | MEDIUM | P1 — Day 6 (auto part P2-gated) |
| Billing, Reports, review list (TS-40/65, DIF-13/16) | MEDIUM | MEDIUM | P1 basic — Day 7 |
| Reconcile, lost-call, capacity, release button, digest, export, hardening (TS-43, DIF-04/09/10/12/14) | MEDIUM | HIGH | P1 reconcile/release; P2 gated jobs — Day 8 |
| Scripted real-phone tests, billing match, RLS tests, go-live forwarding (TS-01, §18) | HIGH | MEDIUM | P1 — Days 9–10; blocks live speech until languages confirmed |

**Priority key:** P1 = must have for launch · P2 = gated turn-on designed-in (build dormant, enable on client answer/`[VERIFY]` pass) · P3 = plan-deferred future only.

## Competitor Feature Analysis

Not applicable within this fixed scope: the plan contains no competitor set and the brief forbids importing outside norms to expand scope. "Table stakes / differentiator" above are judged against the plan's own core value and defaults, not against market products. No web research was needed or performed for this dimension.

## Plan Gaps / Inconsistencies to Resolve

Grouped, short form. None of these expand scope — each is a question the roadmap/requirements phase must put to the client or Sarvam/Vobiz before the affected feature can be *enabled* (most do not block building the dormant mechanism).

- **G-01 Live-speech blockers (client, §21):** languages to answer in + starting language (Q6 — agent **cannot go live** until named/tested, §0); exact greeting + recording-notice wording (Q15); head-office address/city/phone (Q1); lighting/sanitary/Jaguar phones + exact locations incl. the illegible "after and beside" note (Q2); series spellings + every price (Q3); boxed purchase/visit note meaning (Q4). Until confirmed: seeded `needs_confirmation`, excluded from speech.
- **G-02 Hosting contradiction:** plan §1/§19/§20 specifies Cloudflare Pages (free = commercial OK) vs. `PROJECT.md` Key Decision choosing Vercel (Hobby = non-commercial risk, keep export host-neutral, settle at deploy). Roadmap must record the deploy-time tier decision; feature scope unaffected.
- **G-03 Policy decisions pending (client, §21 Q5–Q16):** per-branch hours/closed days/holidays; price units + GST-included? + change frequency/owner; wire prices ever? / Vijaya/Panasonic/Havells handling; "if Vizag" meaning; transfer who/number/hours/situations; auto-callback yes/no + hours/days/retries/horizon; ticket owners, due times, alert destinations; hung-up tasks? merge window how long?; expected volume/peak/concurrency; number to forward; digest wanted/time/for whom. (Catalog schema has no GST-included flag for Q7.)
- **G-04 Sarvam `[VERIFY]` cluster (§20):** signed webhook deliveries for deployments; hook request/response format, timeout, caller-number delivery, greeting delay (off/lite/full timings), source of the hook `language` variable; tool custom headers + Max-wait limits; agent authoring API/MCP for automatic publish (else manual paste); version change without pause?; what callers hear paused/outside-window/busy; agent's current date/time for hook-off hours logic; transfer = one destination, fixed vs from variable, answered-transfer detection; interactions list includes inbound + end reason?; webhook shows transfers?; max call length; recording size/retention/browser-link; webhook retry behaviour; concurrency limit + inbound pricing vs client rate; same agent for inbound + instant outbound; per-language speech quality.
- **G-05 Platform/provider `[VERIFY]`:** Vobiz records API/export + outbound caller ID + provider-side blocking + number forwarding/porting plan; pg_cron/pg_net availability on the client-owned free project; Mumbai region availability; a free email sender (weekly export/digest) and **any WhatsApp sender** (see G-13); our cost/minute < client rate (inbound telephony charges).
- **G-06 Blocked-callers tension:** §6 presents blocking as hook-driven ("never helped"); §17 admits hook-off (the default launch) blocking depends on the phone provider allowing it. Roadmap must not promise in-system blocking at hook-off launch (TS-26).
- **G-07 Transfer-destination tension:** hook-off = one fixed number in agent settings (§9); hook-on = rota-picked number (§7/§9) — but Sarvam allows one destination per agent, fixed *or from a variable* `[VERIFY]` (§3/§20). The variable mechanism is the unresolved hinge for DIF-07.
- **G-08 Ticket-authority precedence:** if mid-call tool and post-call extraction disagree (type/priority/change), which wins is unspecified; likewise which ticket type an outcome-only `message_taken` creates, and what `ticket_type='other'` maps to (TS-36). The §4 transfer table's fallback types (`product_followup` vs `complaint` for billing/delivery; `estimate_request` for large orders) are `PROPOSED` and need client approval row by row.
- **G-09 SLA/merge/reopen shapes:** `sla_hours` keyed by priority or by type? Is `urgent` reachable only via the §6 raise rule? Is the reopen window literally `merge_tickets_hours`, and does `closed` (vs `resolved`) reopen? Escalation target for `ticket-sla`? (TS-17/20/21)
- **G-10 Scoring seeds & overrides:** schema default `settings.scoring='{}'` vs. the §6 proposed weights — who seeds what at setup? Does `score_locked` freeze the contact score across later calls or one call? Do human outcome corrections re-run scoring/quoted-price audit? Where is breakdown history stored (contact vs call)?
- **G-11 Callback resolution details:** "next open slot" granularity (end-of-day? next window start? overnight?) when adjusting outside hours; manual-mode `due_at` semantics (null vs requested_text only); what creates a follow-up from "a ticket that needs a call" (§9 source 3); how dispatch detects "no call to that number is open".
- **G-12 Lost-call ambiguities:** §8/§11 say unmatched provider records become `missed_call` follow-ups, but §0/§4 gate missed-call tasks behind `missed_call_task` — which governs lost calls? Match key between CDR and calls unspecified; the weekly-upload fallback screen (§8) appears in **no** §15 screen list — it needs an owner (Today? Settings? new screen = plan amendment).
- **G-13 Notifications have no delivery design:** §6/§8 require alerts (estimate/complaint/due/hot/flagged/callback/low-balance) and a `notifications` table exists (§5), but §14 defines **no notify function**, no email/WhatsApp provider, and `alert_email`/`alert_whatsapp` are single free-text fields. Real-time alerts vs digest-only delivery is undecided.
- **G-14 Unspecified storage/UI hints:** call-page "star for archive" and "transfer answered yes/no" have no columns in the §5 `calls` schema (`review_state`, `human_override`, `audio_state` are the nearest neighbours); "visit planned" caller marking (TS-58 Today widget) has no contact field — derived from calls **[inferred]**, incl. whether past visits drop off; `review_state` allowed values beyond `none` unstated; publish **preview** screen owner unstated (Catalog banner vs Agent screen).
- **G-15 Contact merge/erase semantics:** `contacts-merge` (§14) has no rules in §6 (duplicate numbers? anonymous→known adoption? alias collisions?); `contact-erase` (TS-53) vs FKs from wallet entries/tickets (`call_id` unique) — delete, anonymise, or retain? And transcript masking (TS-50) step placement vs `tool_requests` payloads that may contain numbers — in tension with "no numbers/transcripts in logs" (§16).
- **G-16 Retention & backup completeness:** client-chosen transcript-retention period has **no settings column**; trim criteria (oldest-first? flagged exempt?) unstated; weekly export excludes transcripts (DIF-14) — restore/redo implications for a transcript-gone recovery unstated; manual pre-change export trigger is human process.
- **G-17 Billing edges & seeds:** are short/abandoned/spam inbound calls with duration charged (§18.15's 50-call match is the test)? Initial `rates` row seeded from what client rate? Behaviour when `low_balance_amount`/`negative_grace` are still null (TS-57 alerts)? GST on usage entries (only top-ups carry it, §13) for invoicing reconciliation outside the dashboard?
- **G-18 Accuracy specs missing:** `quoted_items` free-text matching rules for DIF-05 (aliases, approximate-price tolerance, unit mismatch, totals attempted); Reports definitions (AHT = talk time or total? cost/call = client charge average? repeat-caller window?); §14's 7 report functions vs §15's 13 metrics mapping (see DIF-13).
- **G-19 RLS/user-admin scope:** viewer may "read" under §5 but sees masked numbers (TS-70) — do viewers read wallet? webhook raw payloads? transcripts (JSON) masked how? `users-admin` deactivate/delete flow vs Supabase Auth users (TS-68) unspecified beyond §17's active-flag effect.
- **G-20 Platform capabilities with no feature:** §3 lists Sarvam knowledge base, voicemail detection, language switching, versions/experiments (A/B) as "features we rely on", but §§4–15 build none of KB/voicemail/A-B as dashboard/agent features. Confirm explicitly out of v1 scope (ANT-19) so the roadmap doesn't inherit them by accident. *Also:* §12's "only flagged calls are archived" stance vs `audio_mode` default `on_demand` (schema) — the launch default must be stated explicitly (schema default recommended).

## Sources

- `.planning/PROJECT.md` — project framing, Active/Out-of-Scope lists, Key Decisions (incl. Vercel-vs-Cloudflare note, Gap G-02)
- `.planning/reference/technical-plan-v2.txt` — "Technical Implementation Plan: AI Inbound Call Dashboard" v2.0 (17 Dec 2026), §§0–21. Used section-by-section: §0 defaults/decisions, §1 architecture, §2 limits/sizing, §3 Sarvam contract, §4 script/agent/ticket+transfer tables/variables/rules, §5 data model + RLS, §6 callers/tickets/scoring, §7 live path/switches/publish, §8 pipeline, §9 transfers/callbacks, §10 hours/capacity/releases, §11 jobs, §12 recordings/privacy, §13 wallet, §14 Edge Functions, §15 frontend, §16 security/compliance, §17 edge cases, §18 test plan, §19 ten-day build plan, §20 `[VERIFY]` list, §21 client questions
- `.opencode/gsd-core/templates/research-project/FEATURES.md` — template structure (adapted: competitor section retained as explicit N/A per fixed-scope brief)

No web sources were used: the method brief makes the plan authoritative and permits web search only to clarify standard expectations; no such clarification was needed because every categorised item above traces to a plan section. Confidence: **HIGH** (inventory vs. plan), **MEDIUM** (phase mapping from §19, complexity and TS/DIF borderline calls), **LOW** only for `[VERIFY]` provider behaviours, which are reported as open questions, not findings.

---
*Feature research for: AI Inbound Call Dashboard (FEATURES dimension)*
*Researched: 2026-12-17*








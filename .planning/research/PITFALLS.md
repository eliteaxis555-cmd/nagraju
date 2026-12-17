# Pitfalls Research

**Domain:** AI inbound call dashboard — Sarvam voice agent + Vobiz telephony, all backend in client-owned Supabase (free plan, Edge Functions, pg_cron/pg_net), static Next.js on Vercel
**Researched:** 2026-12-17
**Confidence:** MEDIUM — platform behaviours below are HIGH where marked verified against Supabase/Sarvam/Vercel/Next.js docs; Sarvam/Vobiz items the client plan §20 leaves open stay UNRESOLVED and are flagged as such, never guessed.

> **Scope note:** Architecture and scope are fixed by the client-approved plan (v2.0, 17 Dec 2026). Nothing here redesigns it or adds features. Every pitfall is phrased as "what commonly goes wrong when building *this* design, how to detect it early, how to prevent it" — aligned to the plan's own warnings and `[VERIFY]` items. Road phases below use the plan §19 ten-day shape (Day 0 setup → Days 1–2 core → Day 3 live path → Days 4–5 dashboard → Day 6 callbacks/transfers → Day 7 billing/reports → Day 8 jobs/hardening → Days 9–10 test/go-live); renumber to the roadmap's phases when mapping.

## Top 10 Risks (ranked)

1. **Live call path pauses on the line** — start hook delays the greeting; full-mode hook and ticket tool add cold-start + DB latency mid-conversation. Callers hear silence and hang up. (Plan §7, §18 test 10.)
2. **Free project pauses or gets quota-restricted (402) with no self-alert** — 7-day inactivity pause, 500 MB DB / 1 GB storage / 5 GB egress caps are organisation-wide; a paused project runs no pg_cron and cannot alert on itself. (Plan §2, §11; Supabase KB verified below.)
3. **pg_net jobs look "succeeded" while the Edge Function timed out or never ran** — async queue, short default timeout, response kept ~6 hours. Every scheduled job inherits this blind spot. (Plan §11; Supabase pg_net docs verified.)
4. **Webhook accepted but unusable, or rejected as stale** — inline-URL deliveries are unsigned; only a stored `webhook_id` config is signed; the signing secret is shown once; HMAC is over the *raw* body; 5-minute replay window collides with retries/clock skew. (Sarvam docs verified.)
5. **Duplicate / out-of-order webhook or double tool call creates a second ticket, call, or wallet charge** — unique keys only protect rows where the key is non-null; the mid-call tool and the post-call webhook race on the same ticket. (Plan §5–§8.)
6. **Wrong price, number, or hours spoken because CONFIRM data was guessed** — handwritten phones (two numbers differ by one digit), price units, languages, and hours were never confirmed or arrived late. The plan's whole defence is "unknown = null/off." (Plan §0, §4, §21.)
7. **Publish-to-agent goes wrong or stale** — deployment version can only change while paused; callers during the pause may hear nothing (UNRESOLVED what exactly); draft-vs-committed and catalog-vs-published version drift quotes yesterday's prices. (Plan §7, §10, §20.)
8. **RLS theatre: service-role in Edge Functions bypasses every policy** — one missing role check in a function = full database access; viewer masking done only in the UI leaks full numbers via PostgREST/Realtime. (Plan §5, §16; Supabase RLS docs verified.)
9. **Callback/transfer/capacity unknowns surface at go-live** — concurrency cap, same-agent inbound+outbound, transfer "answered," Vobiz records/caller-ID, agent's sense of current time: all §20 `[VERIFY]`, all capable of blocking Day 10. (Plan §9, §20.)
10. **No restore path when (not if) something is lost** — free plan has no backups; the weekly export excludes transcripts by design, includes no Storage bytes, and needs a `[VERIFY]` free email sender; an untested export is not a backup. (Plan §2, §11, §16; Supabase pricing verified.)

---

## Critical Pitfalls

### Pitfall 1: The live path makes callers wait in silence

**What goes wrong:** The agent pauses before the greeting (start hook) or mid-sentence (ticket tool). The caller says "hello? hello?" and hangs up, or repeats themselves and the transcript corrupts every downstream extraction. Sarvam's own tool docs state the rule plainly: a mid-call API hit means a pause on the line, the agent should say something first, and timeouts should be kept tight ("configurable up to 30s"). The on-start hook is worse because it runs *before* the first words — there is no filler line to cover it.

**Why it happens:** Developers optimise for data richness ("personalise by name, show open status") instead of for the caller's ear. Cold starts and a full-mode DB read (contact + hours + rota + open ticket) stack on top of network latency, and nobody times the greeting until real callers complain.

**How to avoid:**
- Launch with the start hook **off** and only `create_ticket` live, exactly as plan §7 recommends. Treat turning the hook on as a release decision, not a settings toggle.
- Keep the live function to **one indexed DB round trip**; if work would exceed ~3 s (plan §7 sets this budget), answer safely instead. Set Sarvam's Max wait short; never accept the 30 s ceiling as a target.
- The agent says a short line *before* invoking the tool ("Let me note that down"), and the endpoint **never returns an error to the agent** — every failure path returns the calm fallback sentence (plan §7, §17 "Our endpoint is slow or down"). The post-call webhook recreates the record, so a failed tool call loses nothing.
- Time it: §18 test 10 requires measuring first-greeting latency with hook off / lite / full and the pause when the tool runs, on a real phone. Record the numbers; "felt fine on the playground" is not evidence — mock tools (Sarvam supports canned responses) hide latency entirely.
- Mind the two switch levels (plan §7): **lite modes** (endpoint answers instantly, creates nothing live) apply immediately in our dashboard; **fully on/off** is agent *version* configuration and needs pause → version update → resume. Confusing these is how a team believes the hook is off while the deployed version still waits on it.
- Keep-warm pings (§11, every 5 min ≈ 8,600 calls/month) only help if they hit the actual live route without auth failing; a ping that 401s warms nothing. Verify warm-path latency, don't assume it.

**Warning signs:** Greeting delay measured in seconds on staging; tool latency p95 creeping toward the Max-wait setting; callers hanging up within seconds of the tool line (abandoned-call rate rises after ticket-worthy moments); transcripts where the caller repeats their request.

**Phase to address:** Day 0 (decide hook-off launch, staging number) → Day 3 (tool + lite modes + fallbacks) → Days 9–10 (§18 failure drills are the gate).

---

### Pitfall 2: Free-plan pause and quota restriction take the dashboard down silently

**What goes wrong:** Three distinct failures wear one disguise ("the dashboard is down"): (a) the project **pauses after ~7 days of low activity** — verified: Supabase pricing/KB state free projects pause after 1 week of inactivity, with email warnings ~a week before and after; (b) the **organisation** exceeds a quota (500 MB DB/project, 1 GB storage, 5+5 GB egress, 500k Edge invocations — all verified on Supabase's pricing page) and, after a grace period, APIs return **402** until usage drops or the plan upgrades (verified in Supabase's egress/billing KBs); (c) the Nano compute (shared CPU, 500 MB RAM) simply gets slow under load.

**Why it happens:** The plan's protections are all *inside* the project being protected. pg_cron heartbeat and keep-warm stop when the project is paused — a paused project cannot ping itself awake or alert anyone. Developers set an internal "80% storage alert" (plan §2) and assume the alerting path survives the failure it alerts about. It doesn't.

**How to avoid:**
- The **external** uptime monitor (plan §11) is not optional garnish; it is the only alerting path that works during a pause. It must ping a health endpoint and alert a human (developer), because the restore action ("Resume project") needs the project *owner* — the client, in the client's own organisation. Agree in writing who restores, how fast, and what happens to calls meanwhile (they still get answered — plan §2's core promise — but tickets/webhooks queue nowhere until reconcile runs).
- Do not assume keep-warm/heartbeat counts as "database activity" that prevents pausing. Supabase does not publish an exact activity threshold, and community reports describe projects paused despite regular trivial pings. Daily real calls are the reliable keep-alive (plan §2); a quiet week (festival closure, off-season) is exactly when a pause lands. Mitigation is monitoring + a named human, not a cleverer ping.
- Remember quotas are **per organisation, averaged over the billing cycle** for DB/storage size. Deleting rows/objects lowers the average only gradually — a restriction does **not** lift the moment you clean up (verified in Supabase's storage/402 KBs). The 80% alerts (plan §2, §11 daily-maintenance) must fire early enough that cleanup precedes restriction, and raw-payload purge at 7 days + transcript trimming must actually run.
- Watch the **2-active-free-projects** limit (verified): warm compute counts active projects per owner/admin across organisations. A staging project eats the same budget as production. Plan the deployment count before creating anything.
- Audio is the storage landmine: WAV at the plan's ~1–2 MB/min (UNRESOLVED exact size, plan §12) × 150 calls/day × 3 min fills 1 GB in 1–2 days if archived wholesale. On-demand streaming + capped flagged-only archive (plan §12) is a correctness requirement, not an optimisation.

**Warning signs:** Pause-warning emails arriving (they go to the *owner's* inbox — confirm the developer is copied or monitoring console usage weekly); DB size trend line vs the 400 MB alert; storage average climbing during the month even while the live size looks fine; external monitor silent for >1 cycle (monitor itself dead?).

**Phase to address:** Day 0 (organisation/project count, Mumbai region `ap-south-1` chosen explicitly — see Integration Gotchas) → Day 8 (heartbeat, external monitor, size alerts, weekly export) → go-live handover (named restore owner).

---

### Pitfall 3: pg_cron + pg_net "success" that never reached the Edge Function

**What goes wrong:** Every scheduled job in §11 queues an HTTP request via `net.http_post` and immediately reports success. The request is sent **after the transaction commits**, can be **cancelled at a short default timeout** (Supabase's pg_net page lists 2,000 ms default; newer pg_net 0.8+ uses 5,000 ms — the discrepancy itself is the lesson: **always pass `timeout_milliseconds` explicitly**), and its outcome lands in `net._http_response`, retained only ~6 hours. From then on, a job that "ran" may have timed out, 500'd, or queued behind a crashed database (the pg_net queue is unlogged; pending requests are lost on an unclean shutdown).

**Why it happens:** The natural check — `cron.job_run_details` — records the *scheduler* run, which succeeds the instant the request is queued. Teams green-tick a dashboard of cron successes while `dispatch-due` has silently not dialled anything for a day.

**How to avoid:**
- Each Edge Function writes its own result row (the plan's `job_runs` table) with started/finished/error, and alerting reads *that* plus `net._http_response` within its 6-hour window — never cron history alone.
- Set `timeout_milliseconds` deliberately per job (above the function's real p99, not the default), and keep functions fast: if a function legitimately needs longer, have it answer 202 quickly and finish inside the Edge wall-clock (150 s free plan — verified; see Pitfall 4) — or do the work in SQL and use the function only for external calls.
- **Timezone:** pg_cron runs in UTC (verified; `cron.timezone` defaults GMT). Plan §11 already does the conversion — 03:00 IST = 21:30 UTC *the previous day* — and the classic bug is scheduling "03:00" and running maintenance at 08:30 IST, or firing the Sunday 02:00 IST weekly export on Saturday morning IST. Convert every schedule, write the IST equivalent next to it in the runbook, and sanity-check one job's actual fire time on staging. Mind that a job name, once created, cannot be renamed (recreate instead), and pg_cron never runs a job concurrently with itself — a 20-minute job on a 15-minute schedule falls permanently behind (Supabase recommends ≤10 min per job, ≤8 concurrent).
- **Secrets in job definitions:** a CRON_SECRET pasted into the `cron.schedule(...)` SQL sits readable in `cron.job` (and queued requests sit in `net.http_request_queue` with headers visible). Store secrets in Vault and read them in the scheduled statement; after `cron.schedule`, the *definition* still shows the SQL — review who can read it (the client owns the project; see Pitfall 13).
- `cron.job_run_details` is **never auto-cleaned**; a `*/5` job writes ~8,600 rows/month/job. The daily-maintenance job must purge old run history or the 500 MB DB fills with scheduler bookkeeping.
- Design every job to **catch up**: after a pause/outage, the next run processes *everything overdue*, not just its interval window (plan §8 reconcile uses a rolling 24 h window for the same reason).

**Warning signs:** `job_runs` rows missing for a scheduled time; `net._http_response` showing `timed_out`/5xx while cron history shows green; jobs firing at "wrong" local times; DB growth dominated by `cron.job_run_details`.

**Phase to address:** Day 8 (all twelve §11 jobs) — but the pattern (explicit timeout, result-row, catch-up) must be set on the *first* job built, not retrofitted across twelve.

---

### Pitfall 4: Edge Function runtime limits kill long or heavy work

**What goes wrong:** A function that streams a WAV, archives audio, builds the weekly export, or reconciles 24 h of calls dies mid-work: **150 s wall-clock on free** (400 s paid), **2 s CPU per worker**, **256 MB memory**, 150 s request-idle timeout → 504, bundle ≤20 MB via CLI (verified in Supabase's Edge limits docs). Buffering an entire WAV with `arrayBuffer()` is fine at 5 MB and fatal at 300 MB.

**Why it happens:** "It worked with three test calls." Limits are invisible at demo scale and absolute at production scale; the first long call or busy Monday is the load test.

**How to avoid:** Stream recording responses instead of buffering (plan §12 `recording-stream`); batch reconcile/archive/export work with LIMITs and resumable checkpoints (the plan's own pattern: archive stays under `audio_archive_cap_mb`, evicts oldest unstarred); keep the Sarvam client module's retry policy (plan §14: 15 s timeout, two retries with backoff on 5xx/429, **no blind retry of create calls**) so a slow Sarvam doesn't eat the whole wall-clock; and remember outbound ports 25/587 are blocked — the weekly-export email copy (§11 `[VERIFY a free email sender]`) must go through an HTTP email API, never SMTP from a function.

**Warning signs:** 546 "wall clock time limit reached" / "CPU Time exceeded" errors in function logs; archive jobs perpetually "pending"; reconcile windows silently shrinking as calls grow.

**Phase to address:** Day 2 (webhook + archive paths) → Day 8 (export/reconcile batching).

---
### Pitfall 5: Webhook signature checks that reject real calls — or accept unsigned ones

**What goes wrong:** Verified Sarvam behaviour (docs, Dec 2026): deliveries are signed **only when the deployment references a stored webhook config (`webhook_id`)**. An inline `url` in `webhook_config` produces **unsigned** deliveries — your server takes them on trust. Signed deliveries carry `Sarvam-Signature: sha256=<hex>` = HMAC-SHA256 over `"<timestamp>.<raw body>"` plus `Sarvam-Timestamp`; the signing secret is returned **once, at config creation, and never again**. Teams fail here in four ways: (1) they configure an inline URL and "verify" nothing; (2) they copy the secret from a screenshot/email and lose it; (3) they re-serialize parsed JSON before HMAC (byte differences → every verification fails, or someone "fixes" it by disabling verification); (4) they apply the 5-minute replay window blindly — Sarvam docs say reject timestamps older than five minutes — so genuinely late retries or clock-skewed deliveries reject, and reconcile backfills get rejected by their own receiver.

**Why it happens:** The plan (§8 step 1: "Verify the signature and timestamp (older than 5 minutes is rejected). Bad: 401 `[VERIFY signed deliveries for deployments]`") states the *intent*; the mechanism (stored config, raw-body HMAC, shown-once secret) lives in Sarvam's docs and is easy to miss end-to-end. Workspace limit matters too: **max 5 saved webhooks per workspace** (verified) — staging + production + experiments exhaust it silently.

**How to avoid:**
- Create the deployment with a **stored webhook config** (`webhook_id`), store the signing secret immediately in Edge Function secrets (never in the browser, never in git — plan §16), and test the four fixtures from §18 test 11: valid, tampered-byte (must 401), missing signature (must reject — do not silently accept after migration), expired timestamp.
- Compute HMAC over the **raw request bytes before any JSON parsing**, compare constant-time, include the full secret (Sarvam notes the `whsec_` prefix is part of it).
- Decide explicitly, and document, how *our own* reconcile/retry replays are handled: re-delivered Sarvam events get fresh timestamps from Sarvam (retry endpoint verified: `POST .../deployments/{id}/webhooks/retry`, up to 200 `attempt_ids`, returns 202) — but calls *we* fetch via analytics and push through `apply_inbound_result` are internal, not signed deliveries, and must not be rejected by a timestamp check designed for the public edge. The 5-minute rule guards the public door; the database unique key guards idempotency inside.
- Save the raw payload to `webhook_events` **before** processing (plan §8 step 2), answer 200 on processing failure (payload is safe; `retry-events` job reprocesses ≤5 times), and answer 500 only if saving the raw payload itself fails — *if* Sarvam retries on 500. Whether Sarvam auto-retries failed deliveries is UNRESOLVED (§20 "Whether Sarvam retries failed webhook deliveries") — verify with a deliberate failing endpoint during staging; do not design the retry posture on a guess. Our own `retry-events` + `reconcile` jobs exist regardless, which is the correct belt-and-braces posture.
- A lost signing secret means creating a new webhook config and repointing deployments — rehearse where the replacement secret will be stored *before* go-live.

**Warning signs:** Signature headers absent on staging deliveries (inline URL in use); verification passing in staging but 401-ing in production (wrong secret/workspace config); reconcile backfills rejected as "stale"; webhook_events filling with `signature_ok = false` for real calls.

**Phase to address:** Day 0 (create stored config, capture secret) → Day 2 (`webhook-sarvam` + fixtures) → Day 9 (§18 tests 11, 14).

---

### Pitfall 6: Duplicates, races, and out-of-order events double-charge or double-ticket

**What goes wrong:** The same call arrives twice (Sarvam retry + reconcile backfill), the ticket tool fires twice mid-call, and the webhook then creates the ticket the tool already created. Each path alone is "handled"; together they produce two tickets for one complaint, two wallet usage rows, a contact's `call_count` incremented twice, and a lead score that jumps on replay. Out-of-order is subtler: an older event overwrites newer fields (outcome, summary, `last_call_at`) because a naive upsert has no monotonicity.

**Why it happens:** Postgres `UNIQUE(source, interaction_id)` and `UNIQUE(source_call_id, type)` and `wallet_entries.call_id UNIQUE` (plan §5) only constrain **non-null** keys — NULLs are distinct in a unique index, so a ticket created by the tool *before* the call row exists (source_call_id NULL) is invisible to the ("one ticket per call+type") partial unique index, and the webhook happily creates a second ticket with `source='post_call'`. `tool_requests` (plan §5) as drawn has **no unique constraint at all** — an advisory log, not an idempotency guard. Two concurrent tool calls with the same interaction_id can both pass a "check-then-insert."

**How to avoid:**
- Enforce idempotency in the database, not in hope: `webhook_events` unique `(source, interaction_id)` with a guard that a null interaction_id is itself an error path (store + alert + review list, never silently processed); calls upserted by `interaction_id` (plan §8) inside the single `apply_inbound_result` transaction; wallet usage keyed by `call_id UNIQUE` so a replayed webhook cannot re-charge (and rate lookup uses the rate effective at call time — see Pitfall 9 — so even a legitimate reprocess charges the same amount).
- Make the ticket race structurally impossible: the tool-created ticket and the webhook-created ticket must converge on one row. Ensure the tool path resolves/creates the contact and records the interaction_id association so the webhook's `source_call_id` matches; treat the partial unique index as the last line, not the design. Add the missing unique guard on `tool_requests (interaction_id, tool, normalised-args hash)` matching plan §7's stated key ("interaction id plus tool plus normalised arguments") — "normalised" must be defined once (trimmed enum values, normalised number) or the same call with different whitespace defeats the key.
- **Monotonic upserts:** on conflict, later-arriving *older* events must not move fields backwards. Compare `ended_at`/event time and only overwrite with same-or-newer data; `last_call_at` = max(...), score recomputed from the stored breakdown (or left unchanged on empty extraction per §17), `call_count` incremented exactly once per unique call (derive it, or increment only on true insert).
- Linkage order: webhook pipeline steps (plan §8) run caller → call → wallet → ticket → callback → score → flags → notify in **one transaction**. A failure mid-transaction (e.g. callback unique-index violation — see Pitfall 10) must not leave a charged wallet with no ticket; log the failed event with raw payload and let `retry-events` re-run the whole function (it is designed to be safe to repeat — plan decision 11 — keep it that way; notifications inside the transaction are the classic repeat-safety breaker: queue them, send after commit, or make sends idempotent too).

**Warning signs:** Two open tickets same contact+type; wallet entries ≠ calls with duration; `call_count` > count of call rows; score history showing a jump with no new call; review list showing the same interaction_id twice.

**Phase to address:** Day 1–2 (schema keys + `apply_inbound_result`) → Day 3 (tool idempotency) → Day 9 (fixture duplicates/out-of-order, §18 test 11).

---

### Pitfall 7: Caller identity silently merges strangers or splits one person in two

**What goes wrong:** Contacts are keyed on `phone_e164 UNIQUE` (plan §5). Real Indian call data breaks the normalisation assumptions: `+91…` vs `0…` vs bare 10-digit vs spaces/dashes from different sources (Sarvam webhook `user_phone_number` is documented E.164, but callback numbers, staff entry, and Vobiz records are not); withheld/private numbers arrive null/empty; a shared family/shop phone serves several humans; the caller speaks a *different* name than the record (plan §6: becomes an alias, never an overwrite — the inverse bug, overwriting, destroys history). Get normalisation wrong and one person becomes three contacts (scores reset, merge windows miss), or three people become one (blocked-caller logic ends the wrong person's call; DPDP erase deletes a stranger's data).

**Why it happens:** Each source "helpfully" formats numbers differently, and the merge logic is written against the happiest path. The start hook (when on) and the webhook normalise *separately* and drift.

**How to avoid:**
- One normaliser, used everywhere (hook, webhook, callback dispatch, imports, staff editors): strip to E.164 (`+91` + 10 digits for India), reject/store-as-null anything else, and treat null/empty/withheld as **one anonymous contact per call** (plan §6), never a shared "unknown" contact accumulating everyone's calls. If a callback number is collected mid-call (`callback_number` output variable), store it on the call *and* use it for the follow-up — do not retro-merge it into the contact key without staff confirmation.
- Caller identity for tickets/tools comes from **call context (the real calling number), never from what the caller says** (plan §7 rule) — a caller claiming to be someone else must not attach tickets to another contact.
- Name rules exactly as §6: spoken name fills an empty record only; a different name is appended to `aliases[]`; summaries stay per-call. VIP/block/tags and `do_not_call` live on the contact — a wrong merge poisons all of them.
- `contacts-merge` (plan §14) is a dangerous convenience: require manager/admin, log before/after in `audit_log`, and re-point calls/tickets/follow-ups atomically. Mass-merge by fuzzy name match is how a blocklist gets un-blocked.
- Blocked callers with the hook **off** (launch default) are not stopped by us at all — plan §17 says block at the phone provider if it allows. UNRESOLVED until verified with Vobiz: don't promise the client blocked callers are turned away at launch.

**Warning signs:** Same human with multiple contact rows (search by last-4 reveals twins); anonymous contacts accumulating many calls; alias lists growing with spellings of one name; a blocked number still reaching the agent.

**Phase to address:** Day 2 (normaliser + contact resolution in `apply_inbound_result`) → Day 3 (hook path reuses it) → Day 9 (withheld-number fixture).

---

### Pitfall 8: Publishing prices/hours that were never confirmed — or publishing and not releasing

**What goes wrong:** Two mirror-image failures. (a) **Speaking unconfirmed data:** the handwritten script's branch phones are near-identical (90325 10011 lighting vs 90305 10011 sanitary "as read"), the Jaguar number "may have one more digit," the head-office city/chowk is illegible, series spellings (Allzy/Mylinc/Lyncus…) and every price unit (per module? per piece?) are CONFIRM items (plan §4, §21). A helpful developer "cleans up" a digit, assumes the unit, or publishes rows with `needs_confirmation = true` still set — and the agent fluently speaks a wrong number or a price in the wrong unit to real customers. (b) **Stale knowledge:** the client edits a price in the dashboard; the catalog banner says the agent is out of date; nobody publishes/releases; the agent keeps quoting the old price for weeks while the dashboard shows the new one — and `quoted_items` comparison quietly flags every call.

**Why it happens:** The design's defence is discipline, not machinery: only confirmed rows (with units) enter the generated knowledge block (plan §5, §7); unknowns are null/off (PROJECT.md). Under deadline pressure (ten-day plan!), "probably right" feels shippable. On the release side, the mechanics bite: the agent-authoring API/MCP for automatic Publish is `[VERIFY]` (plan §7 step 2) — if unavailable, a human pastes the block into a draft, commits, tests, then pause → update version → resume in a quiet hour. Manual pasting plus version confusion is a publishing incident waiting to happen. And the deployment's version **can only change while paused** (plan §3, §7, §10); what callers hear during that pause is UNRESOLVED (§20) — they are simply not answered.

**How to avoid:**
- Hard gate in the builder: generated block includes a row only if `needs_confirmation = false` **and** (for prices) `price_unit` is set — render the excluded-rows list in the Publish preview so the client sees exactly what the agent will and won't say (plan §7 build step, preview per §7). Treat any hand-edit of the generated block as a defect.
- Keep three versions distinct and visible: `catalog_version` (edited), `published_catalog_version` (sent), deployed `app_version` (live). Every call stores the version it ran on (plan §§6–7) so a misquote dispute is answerable. The out-of-date banner must be unmissable and the Publish button the *only* path forward — staff will otherwise keep editing a catalog the agent can't hear.
- Rehearse the release on staging (§18 test 13: pause → update → resume → **roll back**) before the first production publish. Keep the previous committed version deployable. Schedule publishes in the quietest hour, keep pauses to minutes, and confirm live with test calls (§18 test 9 includes the negative test: edit without publishing → old price still spoken + banner shows).
- The price-safety net (§7): compare each call's extracted `quoted_items` against the published list; mismatch → review list. But extraction of `quoted_items` is free text from the agent — expect false flags (formatting, "around ₹220" for Zencelo) and true misses (agent says a plausible-but-wrong price confidently). Tune the comparison to series+amount, keep the raw text for humans, and never auto-"correct" a stored quote.
- Agent knowledge size: the block is small by design (plan §4); bloating it with notes/history reintroduces latency and dilution. Keep it factual and compact.

**Warning signs:** Published block containing a `needs_confirmation` row; catalog_version ≠ published for >1 day with no release planned; quoted-price flags spiking after a publish; support hearing "the rate changed" from customers before staff hear it internally.

**Phase to address:** Day 0 (client CONFIRM answers — before the clock, plan §19) → Day 3 (builder + preview + publish flow) → Day 9 (price-change tests, release drill).

---

### Pitfall 9: Wallet and scoring arithmetic that drifts from reality

**What goes wrong:** Small formula errors compound into money disputes: billed minutes = `ceil(duration_sec / increment)` with increment 60 s (plan §13) — apply ceil to minutes-as-float, forget the increment setting, or charge a 4-second abandoned call a full minute inconsistently; charge **callbacks that never connected** (plan: not charged — but "connected" detection is an outcome field that can lie); apply **today's rate** to last month's calls on reprocess (plan: `rates.effective_from` pins old calls to their charge — reprocessing must reuse the *stored* charge or look up rate by call date in IST, where a date-boundary slip re-rates midnight calls); double-charge on webhook replay (Pitfall 6); GST double-counted (plan: GST recorded on top-ups, invoiced outside the dashboard — a developer adding GST to usage rows invents a second ledger). Meanwhile the commercial check that protects *us* — client rate vs our actual Sarvam+Vobiz cost per minute, including any inbound telephony charge (§20 UNRESOLVED) — is skipped, and every call loses money politely.

Scoring has the same shape: weights from `settings.scoring` (plan §6 table: house_construction 45, estimate +20, visit +15…) summed over a 0–100 scale where the worked example hits 85 — a config typo (`purchase_visit` 50 + estimate 20 + quantity 10 + time 10 + repeat 10 = 100) saturates bands; spam/`do_not_call` must force 0/closed *after* summation or a spammy house-construction call scores hot; repeat-caller bonus needs the 7-day window against `last_call_at` *before* this call updates it; human override/lock must not be silently overwritten by the next call's recompute.

**Why it happens:** Billing and scoring are "just arithmetic" until a replay, a rate change, or a timezone boundary meets them. There is no second system to reconcile against except Sarvam's own usage and the Vobiz bill — which nobody schedules a check against.

**How to avoid:**
- Tests before trust: §18 test 15 (50 real calls; wallet usage must match Sarvam minutes) is the acceptance gate, run weekly per plan §13 ("a weekly check that wallet usage matches Sarvam's real usage") — automate the comparison where Sarvam usage is listable, manual otherwise; either way calendar it.
- Charge exactly once (`wallet_entries.call_id UNIQUE`), amount derived from the rate row effective at the call's start (mind IST date vs UTC timestamp), `increment_sec` from the same rate row; no duration → no charge; outbound callback `not_connected` → no charge; abandoned inbound → charge per duration with ceil (decide once, document, test the boundary: 59 s, 60 s, 61 s).
- Never hard-stop inbound at zero (plan §13): alerts repeat, balance may go to `negative_grace`, and only an admin pauses the deployment. Code that "helpfully" pauses at zero converts a billing event into dropped customers — and a wrongly-paused deployment is Pitfall 8's release path misused.
- Top-ups: admin-only, mandatory reference, duplicate-reference guard; balance is `SUM(amount)` over the ledger (plan §5 view) — never a mutable balance column that can drift from entries. Reconciliation view in Billing showing per-call charges vs Sarvam minutes side by side.
- Scoring: compute from extracted fields with allowlisted enum values (out-of-list values = treated empty + review flag, §17), store the full breakdown JSON every time, force spam/do_not_call → 0/closed last, band from score after clamping 0–100, and respect `score_locked` + human outcome override (§6) — log overrides in `audit_log`.

**Warning signs:** Wallet debits ≠ Sarvam minutes in the weekly check; charges at midnight using yesterday's/tomorrow's rate; hot leads that are spam; scores changing for calls whose extraction didn't change.

**Phase to address:** Day 2 (usage rows in pipeline) → Day 7 (billing screens/alerts, scoring display) → Day 9 (test 15) → ongoing (weekly reconciliation habit handed over).

---
### Pitfall 10: Callbacks and transfers that dial nobody, dial wrongly, or vanish

**What goes wrong:** Automatic callbacks are a chain of unverified links (plan §9, §20 — most still UNRESOLVED): the same agent may not serve inbound + instant outbound; the outbound caller ID may not show the business number; Vobiz may have no records API for the lost-call check; `callback_datetime` extraction is "best effort" ISO-IST text and `callback_time_text` ("tomorrow morning", "after 6") needs parsing relative to call start in IST, then validation (≥5 min ahead, within allowed days, inside callback hours/days else bump to next slot marked `adjusted`). Break any link and the failure is silent: a follow-up sits `dialing` forever (marked before Sarvam accepts, no reaper), or `scheduled` while its due time passed during a project pause, or two dispatches race past the `one_open_callback` partial unique index — note that index keys on `contact_id`: a NULL contact (withheld number with a spoken callback number) slips past it entirely, and "a newer one replaces the old" needs a supersede transaction, not an insert-and-hope.

Transfers fail more visibly but just as quietly in data: plan §9 records `transferred` outcome but **we cannot see whether a person answered** — the call page's manual "Transfer answered yes/no" and the "rang again within 30 min → possible failed transfer" flag (§9) are the detection system. Skip building/testing them and failed transfers are invisible. One destination per agent (verified in plan §3/§9) means after-hours vs branches can't be rota-picked with the hook off; the fixed number + knowledge-text hours are the whole policy until the full hook exists `[VERIFY]` (plan §9).

**Why it happens:** Manual mode (the launch default when hours/auto are unset, plan §9) works in demos, so the automatic path gets built last, tested least, and switched on by optimism. Time parsing gets tested with well-formed input; real callers say "kal subah" or "shaam ko phone karo."

**How to avoid:**
- Ship manual callbacks first (plan §19 Day 6 agrees) and keep the agent promising **no time** ("the team will call") until auto is proven — the prompt must not outrun the machinery.
- `dispatch-due` (§11, every minute): claim rows `FOR UPDATE SKIP LOCKED`, cap at `max_parallel_instant`, re-check inside the claim: not `do_not_call`, inside callback hours/days, wallet positive, no open call to that number. Mark `dialing` with a claim timestamp and a reaper that returns stale `dialing` rows to `scheduled`/`needs_review` — a stuck `dialing` row must count as an alert, not a resting state. Result handling: connected → done + outcome on ticket; not connected → retry after `callback_gap_minutes` ≤ `callback_max_attempts` → `missed` + notify; a fresh callback request on the outbound call supersedes properly.
- Unclear times go to a **needs-a-time manual queue** (plan §9), never a guessed default. Vague-but-parseable times keep the caller's words (`requested_text`) beside the resolved `due_at` and `adjusted` flag so staff can see the interpretation. DST doesn't apply to IST, but IST↔UTC slips do — all callback arithmetic in IST at the edges, UTC in storage.
- Test §18 test 7's full matrix (auto off, auto on ±1–2 min, vague, outside-hours, no-answer) and test 8's transfer matrix (off / on-with-person / on-nobody-free / destination unanswered) on real phones, including actually letting a transfer ring out.
- Concurrency: confirm Sarvam's simultaneous-call limit before launch (plan §2: alert at 70%, example needs ≥5 lines for 30 peak-hour calls at 3 min) — UNRESOLVED. Beyond the cap callers get busy/no-answer; the lost-call check is the only thing that notices. `capacity-watch` (§11) estimates overlap from start/end times; make sure abandoned/unended calls don't inflate it forever.

**Warning signs:** Follow-ups aged in `dialing`/`scheduled` past due; callbacks dialled outside callback hours (IST!) or to `do_not_call` contacts; repeated manual "Call now" because auto never fires; transfer-outcome calls with no answered flag days later.

**Phase to address:** Day 6 (follow-ups manual → auto, transfer rota) → Day 8 (`dispatch-due` hardening, capacity-watch) → Day 9 (tests 7–8, 12).

---

### Pitfall 11: Security that depends on the UI — RLS holes, service-role misuse, PII in logs

**What goes wrong:** The plan's access model (§5 RLS, §16) is sound on paper: RLS on every table; only the service role (Edge Functions) writes calls/wallet/webhook/tool rows; roles admin/manager/agent/viewer; viewers see numbers masked to last 4. The common failures are mechanical:

- **Default grants:** new tables in `public` arrive with broad privileges for `anon`/`authenticated` (verified Supabase RLS docs) — enabling RLS without revoking grants leaves insert paths open. Policies must be paired with least-privilege grants, tested as each role *and* as anon via direct PostgREST, not just through the app's happy path.
- **Service-role = bypass:** the secret/service_role key resolves to `service_role` with `BYPASSRLS` (verified) — RLS simply does not apply. Every Edge Function that uses it must do its own JWT + role check *first* (plan §14: user-facing functions check JWT and role; cron functions require `CRON_SECRET`; live routes check the tool secret). One function that trusts a client-supplied `role` or `contact_id` is a full-database hole. Worse: a secret key shipped in the browser (e.g. a `NEXT_PUBLIC_` slip — Next.js inlines `NEXT_PUBLIC_*` vars into the client bundle at build time, verified Next.js docs) hands that bypass to anyone who opens DevTools. Publishable key + RLS in the browser; secret key only in functions (which, per current Supabase guidance, should obtain it via the `@supabase/server` SDK rather than env plumbing that invites accidental exposure — either way: never client-side, never in git).
- **RLS does not save Realtime DELETEs:** Postgres-changes events for DELETE are not RLS-filtered (no old row to check) — verified in Supabase Realtime docs. Any subscription carrying full phone numbers/transcripts in payloads can leak on delete (e.g. `contact-erase`). Publish minimal columns to Realtime; re-fetch rows through RLS'd queries.
- **Masking only in React:** a viewer who can call PostgREST directly with their JWT gets whatever RLS + grants allow. Masking must hold at the data layer the viewer queries (per-role views/policies or function-mediated reads) — test it as the viewer role, raw.
- **PII in logs/URLs:** plan §16 forbids numbers/transcripts in logs; Edge logs have size/event caps anyway (Pitfall 4). Recording-stream URLs embed `interaction_id` (contains a slash — URL-encode it, plan §12; unencoded, the Sarvam analytics path 404s or, worse, addresses a different resource). Sarvam "public signed URLs" for recordings (verified changelog, Nov 2026: workspace setting, **off by default**, links work for *anyone holding them*, expire after 14 days) must not be enabled casually to make playback "just work" — a link in a CRM field/export/log is a capability leak, and enabling the setting does not secure the webhook (separate systems, frequently confused).
- **Client-owned trust boundary (plan §16):** the client owns the Supabase project and can in principle reach functions/secrets/secrets-in-Vault. Mitigations are contractual + a client-only Sarvam workspace + usage alerts + key rotation at relationship end (and the plan's later "gateway project we own" option is explicitly later). Pretending RLS protects against the project owner is the pitfall; document the boundary instead.
- **pg_cron/pg_net secret visibility** (Pitfall 3) and **tool-secret custom headers** — Sarvam tools support static headers (verified in tool docs) but confirm on staging that the configured header actually reaches our endpoint on *both* tool and hook routes, and that a wrong secret yields the calm fallback, not a 500 the agent vocalises.
- **DPDP erase is a system-wide operation** (§12 `contact-erase`, §16): contact + calls + notes + audio removed, tickets anonymised — but copies also live in weekly exports sent to the developer, `audit_log`, Sarvam's own retention (UNRESOLVED §20), and any archived WAV. Erase that only deletes the `contacts` row is compliance theatre; maintain an erase checklist covering exports/backups and Sarvam-side deletion (or documented inability). `do_not_call` must also cancel *open* outbound follow-ups (§8 pipeline) and block auto-dispatch (Pitfall 10), not just set a flag.

**Why it happens:** RLS tests are usually "log in as admin, see data, log in as viewer, numbers look masked." Attacker-shaped tests (anon key + raw REST, viewer + direct query, expired JWT on Realtime, function called without JWT) are scheduled for "later."

**How to avoid:** §18 test 16 as a gate: every role × every table × every function, plus anon; a secrets sweep of the built JS bundle and repo before deploy; `profiles.active=false` killing access immediately (§17) including live Realtime sockets after JWT expiry (Realtime caches permissions per connection — force re-auth/close on deactivation). Audit-log the sensitive actions the plan lists: score overrides, wallet entries, settings, releases, exports, erasures.

**Warning signs:** Any `NEXT_PUBLIC_` variable beyond URL + publishable key; functions without an auth check in review; viewer able to see full numbers in network tab; transcripts appearing in function logs while debugging.

**Phase to address:** Day 1 (schema + RLS + grants) → Day 2 (function auth patterns) → Day 8 (hardening) → Day 9 (test 16).

---

### Pitfall 12: Static-export frontend that works locally and 404s / leaks in production

**What goes wrong:** `output: 'export'` (plan §15) has a hard unsupported list (verified Next.js docs): Server Actions, middleware/proxy, `cookies()`/`headers()` server reads, ISR/revalidation, default `next/image` optimisation, dynamic routes without `generateStaticParams`, request-time route handlers, Draft Mode, intercepting routes — and `headers()`/`redirects()`/`rewrites()` in config silently do nothing (host must implement them). The build fails loudly for some, but **silently degrades** for others (e.g. `revalidate` looks alive in build output; the served file is frozen). Build-time env is the other trap: `NEXT_PUBLIC_*` values are inlined at `next build` — changing Vercel env without redeploying changes nothing, and a staging build shipped to production carries staging keys.

Hosting adds a licensing trap the plan already flagged (§1: "Vercel's free Hobby plan is meant for non-commercial use `[VERIFY terms]`") — now verified: Vercel's ToS §4 restricts Hobby to personal/non-commercial use and reserves the right to disable deployments *without notice*; the Fair Use guidelines define commercial use to include deployments benefiting anyone paid in production (including a paid developer/consultant) — i.e. this client dashboard on Hobby is squarely commercial. PROJECT.md records the user's Vercel choice with the tier "to settle at deploy time": the pitfall is letting Day 10 arrive with that unsettled, or worse, discovering a disabled deployment after the client's number is forwarded. Keep the export host-neutral (plan's original Cloudflare Pages allows commercial free use) so the tier/host decision is a deploy-time switch, not a refactor.

**Why it happens:** `next dev` supports all the server features; the gap only appears at export/build or, worse, at first production deep-link (SPA fallback vs per-route HTML depending on `trailingSlash`, host rewrites). Realtime + Auth in a pure static SPA work, but only if designed client-first from the start.

**How to avoid:**
- Client-component architecture from day one: all reads via supabase-js under RLS, all writes via Edge Functions (plan §15) — no Server Actions, no middleware auth, no `cookies()` session reads. Auth state lives in Supabase Auth client-side; route guards are UX, Edge Functions are enforcement.
- Dynamic detail pages (call page, contact page) are client-rendered routes, not `generateStaticParams` pages with build-time data. Decide trailing-slash/fallback behaviour *with* the host in staging: refresh/deep-link every route type and confirm no 404 community.
- Env discipline: only `NEXT_PUBLIC_SUPABASE_URL` + publishable key client-side; build staging and production separately with their own env; after any env change, **redeploy** and verify the built bundle (search it for secret-shaped strings — Pitfall 11).
- Times: store UTC, render IST explicitly everywhere (`Asia/Kolkata` formatting, not browser-local) — staff laptops in other timezones, and India has no DST to "absorb" mistakes; callback due times and SLA views (§15 Today page) are where a UTC display bug becomes a missed callback. Realtime subscriptions (§15) on calls/tickets/followups/wallet: respect free-plan ceilings (verified: 200 concurrent connections, 100 msgs/s, 2M msgs/month) — fine for branch staff numbers, but per-tab connections multiply, and leaked channels that are never `removeChannel()`d hit the 100-channels-per-connection cap; subscribe narrowly, unsubscribe on unmount.
- Large transcripts: render virtually/lazily; a year of call pages must not ship transcript JSON in list payloads (egress, Pitfall 2 — 5 GB/month organisation-wide includes every PostgREST/Realtime byte). Paginate calls/contacts; Reports (§15) aggregate in SQL/functions, never fetch-all-then-reduce in the browser.

**Warning signs:** Build passes but a feature "does nothing" in production; deep-link refresh 404s on one host; bundle containing non-publishable keys; Realtime channels accumulating across navigation; Today page times off by 5:30.

**Phase to address:** Day 0 (host/tier decision recorded as a named risk with owner) → Day 4 (frontend shell proves static-export constraints early) → Day 10 (deploy + deep-link smoke test before number forwarding).

---

### Pitfall 13: Integration unknowns (§20) discovered at go-live instead of Day 0–1

**What goes wrong:** The plan lists the unknowns honestly; the pitfall is scheduling them as if they were knowns. Each is a potential Day-9/10 blocker with a client number already forwarded:

| Unknown (§20) | Failure if assumed wrong | Check (plan §20 method) |
|---|---|---|
| Signed deliveries for deployments | Unsigned trust, or 401 storms | §20: create deployment + stored webhook config (Pitfall 5) |
| Start-hook delay + request/response format + timeout + caller number receipt | Greeting silence; hook silently empty | Timed test calls off/lite/full; hooks docs |
| Tool custom headers, Max-wait limits, failure speech | Unauthenticated tool endpoint; agent blurts errors | Tools docs + test call with wrong secret (§18 test 10) |
| Agent authoring API/MCP for auto-Publish | Manual paste errors (Pitfall 8) | API reference before promising automation |
| Version change without pause (2nd deployment) | Unnecessary caller-dropping pauses, or a broken "no-pause" release | Update-deployment reference + staging test |
| What callers hear when paused / outside window / all lines busy | Clients discover dropped-call behaviour live | Test call in each state |
| Agent has current date/time for hours logic (§10) | Agent states open/closed wrongly with hook off | Built-in variables check + test call |
| Concurrency limit + inbound pricing incl. telephony charge | Busy tone at peak; negative margin per call (Pitfall 9) | Sarvam plan/billing pages; confirm before launch |
| Analytics list includes inbound + end reason; webhook shows transfer | Reconcile backfill blind; transferred detection absent | Analytics reference + test call |
| Vobiz records API/export; outbound caller ID | No lost-call check; callbacks show unknown number | Vobiz docs |
| Same agent for inbound + instant outbound | Auto-callbacks impossible as designed | Test callback |
| Transfer: one destination, fixed vs variable, answered-detection | Mis-routed or silently failed transfers | Transfer docs + real-phone test (§18 test 8) |
| Max call length default | Very long calls cut without summary (mitigations in §17) | Docs/support |
| Recording size/retention; browser-openable link | Archive assumptions false; leaks (Pitfall 11) | Test call; interactions response |
| Sarvam retries failed deliveries | Retry posture built on air (Pitfall 5) | Docs + delivery list with a failing endpoint |
| Speech quality in client's languages | Agent unintelligible in Telugu/Hindi/etc. — go-live blocker (§0, §21) | Test calls per language |
| pg_cron/pg_net on client project; Mumbai region; free email sender | Jobs/region/export sender unavailable at Day 8 | Project setup checks Day 0 (Mumbai `ap-south-1` verified available as a *region choice* — creation-time capacity still to confirm; pick the specific region, not general "APAC" which deploys to Singapore; region is immutable after creation) |
| Number forwarding/porting plan | Go-live mechanics fail on Day 10 | Client's carrier, before launch |

**Why it happens:** "We'll verify during the build" without an owner/date, while the ten-day clock (§19) silently consumes the slack. Day 0 exists precisely to burn these down *before* the clock starts — plan §19 Day 0 lists Vobiz KYC, voice app, Mumbai project, hosting project, Sarvam workspace, and §21 client answers as preconditions. Treat any unchecked §20 row touching the launch path as a schedule risk with a name attached, and re-check it at the Day-8 hardening gate.

**Warning signs:** §20 items still marked "verify later" in week 2; staging behaviour differing from docs without explanation; a feature (auto-callback, auto-publish, lost-call check) whose enabling dependency has never been exercised end-to-end.

**Phase to address:** Day 0 (burn-down list assigned) → Days 1–3 (Sarvam contract proofs on staging number) → Day 8 (gate: no launch-path UNRESOLVED remaining).

---

### Pitfall 14: Testing and go-live theatre — mock success, staging skipped, fallback forwarded away

**What goes wrong:** The plan's test plan (§18) is unusually complete — scripted real-phone calls per script branch, failure drills, fixture webhooks, capacity and release drills, a 50-call billing reconciliation, per-role RLS tests, forwarding with a one-week fallback. The pitfalls are skips that feel harmless: testing with Sarvam **mock tools** (canned responses, zero latency/failure behaviour); testing on the playground instead of the **staging number/deployment** (§7, §10, §18 preamble: "tested on a staging deployment with its own number" before live); treating §21 CONFIRM answers as "client will send them Friday" while Days 9–10 tests compress into an afternoon; forwarding the client's existing number to Vobiz (§10 go-live) *before* the release/rollback drill, so the rollback path is the client's live number; and declaring success after Day-10 morning calls without watching the first day (§18 test 17) or keeping the old line as fallback for the week.

**Why it happens:** Ten days (§19) rewards building over drilling; handwritten-script ambiguities ("CONFIRM" items, §4/§21) surface *during* scripted calls — the boxed purchase/visit note is itself a **[CONFIRM re-reading]** — and re-running the full §18 matrix after each fix feels unaffordable. It is the only affordable option; the alternative is the client's customers running the tests.

**How to avoid:**
- Order the work so drills are gates, not epilogues: fixture webhooks (§18 test 11) on Day 2 with the pipeline; failure drills (wrong secret / slow endpoint / endpoint down + greeting timing, test 10) on Day 3 with the tool; release + rollback drill on staging (test 13) **before** first production publish; reconcile drill — webhook off 10 minutes, pull fills the gap (test 14) — on Day 8 with the jobs.
- Language + script fidelity: every scripted branch in §18 tests 1–8 gets a real-phone call, in each client-named language, with spoken-detail verification against the dashboard (addresses/numbers digit-by-digit per §4 instruction rule 2). Illegible items stay unspoken until confirmed — a test that "passes" because the agent improvised a plausible address is a fail.
- Client-answer SLA from Day 0: §21 has 16 questions; hours/languages/units/transfer/greeting are launch blockers (§0 table), the rest degrade gracefully to null/off. Chase list with owners and dates; if answers slip, the *scope* slips (features stay off), never the standard ("agent speaks only confirmed values", PROJECT.md).
- Go-live mechanics (§10, §18 test 17): forward existing → Vobiz only after staging sign-off; keep old line as fallback week one; watch first day (volumes, flags, wallet, transfer-answered review); named human watching the external monitor through week one; handover includes the restore procedure (paused project), the export location, and the release runbook — not just credentials.
- Capacity test (test 12): 5 simultaneous + one very long call, against the confirmed concurrency cap (Pitfall 10/13), including what the 6th caller hears.

**Warning signs:** Test evidence is screenshots of the playground; CONFIRM items "confirmed verbally" with no dashboard update; number forwarded before rollback drill; no one assigned to first-day watch.

**Phase to address:** Day 0 (staging number, client-answer chase) → each build day (its §18 tests with it) → Days 9–10 (full matrix + forwarding).

---
## Technical Debt Patterns

Shortcuts that seem reasonable but create long-term problems — all within the fixed architecture; listed so the roadmap prices them consciously, not so they get redesigned away.

| Shortcut | Immediate Benefit | Long-term Cost | When Acceptable |
|----------|-------------------|----------------|-----------------|
| Manual paste of knowledge block into agent draft (if authoring API/MCP unavailable, §7 `[VERIFY]`) | Publish works Day 3 without integration | Human transcription errors in prices/numbers; no diff/audit of what shipped; every publish is a typing exercise | Only until authoring API proven; mitigate with preview diff + read-back from committed version + staging test call per publish |
| Weekly export **without transcripts** (§11) as the only backup | Small export files; export job simple | A restore loses the interrogable history (transcripts, quotes) needed for disputes; "backup" overstates recoverability | Acceptable per plan if named honestly as partial; test-restore it; manual pre-change export includes transcripts |
| CSV/manual upload for lost-call check (if Vobiz has no records API, §8 `[VERIFY]`) | Lost-call detection ships without API | Weekly latency; staff burden; unanswered-call follow-ups stale | Interim only; the upload screen must reconcile by number+time with dedupe or it creates phantom missed calls |
| Manual "Transfer answered yes/no" (§9) | Ships without provider answered-signal (which may not exist) | Staff forget; failed-transfer flag (30-min re-ring) becomes the only detector | Acceptable — it's the plan's design; put the prompt on Today page for unflagged transfers |
| Keep-warm ping instead of guaranteed activity (Pitfall 2) | Appears to prevent pausing | False confidence; pause lands during quiet weeks | Never as sole protection; pair with external monitor + named restore owner |
| Free-tier email sender for backup copy (§11 `[VERIFY]`) | No new service Day 8 | Silent sender failure = no off-project backup copy (the copy that matters in a pause/restriction) | Only with a delivery-confirmation check in `job_runs` + alert on absence |
| Storing provider cost/margin outside client's DB (§13) | Commercial separation per plan | Weekly manual reconciliation habit depends on one person's discipline | Per plan; calendar the weekly check or margin leaks silently |

## Integration Gotchas

| Integration | Common Mistake | Correct Approach |
|-------------|----------------|------------------|
| Sarvam webhook | Inline `url` → unsigned deliveries; secret lost (shown once); HMAC over re-serialised JSON | Stored `webhook_id` config; secret into function secrets Day 0; HMAC over raw bytes, constant-time compare, 5-min window at the public edge |
| Sarvam webhook | Assuming auto-retry on failure | UNRESOLVED — verify §20 with failing endpoint on staging; ship our own retry-events + reconcile regardless |
| Sarvam tools/hooks | Mock-tool success mistaken for production behaviour; unknown custom-header/timeout semantics | Real staging calls; wrong-secret drill; short Max wait; calm fallback sentence; caller number from call context only |
| Sarvam agent versions | Editing draft and assuming live changed; updating deployment while unpaused | Commit → staging test → pause → update `app_version` → resume; rollback = same with prior version; record version per call |
| Sarvam analytics/recording | Assuming list includes inbound; buffering WAV; unencoded `interaction_id` (contains slash) | Verify §20; stream don't buffer; `encodeURIComponent`; treat analytics responses as PII |
| Sarvam recordings | Enabling public signed URLs to fix playback | Capability links (anyone with link hears it, 14-day expiry, off by default — verified changelog): keep off unless sharing is a requirement; stream via role-checked function instead |
| Vobiz telephony | Assuming records API, outbound caller ID, blocklist, same-agent outbound | All §20 UNRESOLVED — verify Day 0–1; design fallbacks (manual lost-call upload, manual callbacks) already exist in plan |
| Vobiz KYC/number activation | Starting Day 1 without activated number/voice app | Day-0 precondition (§19); forwarding fallback kept for week one (§10) |
| Supabase pg_cron/pg_net | Trusting cron "succeeded"; default `timeout_milliseconds`; UTC schedules written as IST; secrets in job SQL | Result rows + `net._http_response`; explicit timeout; IST↔UTC conversion table in runbook; Vault-read secrets; catch-up semantics |
| Supabase Edge Functions | Long/heavy work in-request; SMTP to ports 25/587 | Stream/batch/checkpoint within 150 s wall / 2 s CPU / 256 MB; HTTP email API only |
| Supabase regions | Picking general "APAC" (= Singapore) or discovering region is immutable late | Choose specific `ap-south-1` (Mumbai) at creation — verified available; confirm creation capacity Day 0 |
| Supabase free quotas | Treating limits as per-project or instant | Organisation-wide, cycle-averaged; 402 restriction after grace; cleanup takes a cycle to lift — alert at 80% |
| Next.js static export | Server Actions/middleware/`cookies()`/`next/image` defaults; `revalidate` theatre | Client-only data paths; host-implemented redirects/headers; verify deep links on the real host |
| Vercel Hobby | Deploying commercial dashboard on non-commercial tier | Verified ToS §4 + Fair-Use: Hobby = personal/non-commercial, disableable without notice. Settle Pro (or host-neutral fallback, e.g. Cloudflare Pages per original plan) **before** forwarding the client's number |

## Performance Traps

| Trap | Symptoms | Prevention | When It Breaks |
|------|----------|------------|----------------|
| Live-path latency (hook full mode, tool DB reads, cold starts) | Greeting delay; mid-call silence; hang-ups | Hook off at launch; one indexed round trip; ~3 s budget then safe-answer; short Max wait; timed staging calls (§18 test 10) | First real call — breaks immediately regardless of scale |
| pg_net default timeout kills slow functions | Cron green, work absent | Explicit `timeout_milliseconds` > function p99; result-row alerting | First job whose function exceeds 2–5 s (reconcile, export, archive will) |
| Reconcile/archive/export unbounded scans | 150 s wall-clock kills; 546 errors | Batched LIMITs, checkpoints, rolling 24 h reconcile window (§8) | Busy Mondays / 300-calls-a-day scenario (§2) |
| Audio archiving (all calls) | 1 GB storage full in 1–2 days; egress burn streaming through functions | On-demand default; flagged-only archive under cap with eviction (§12) | Day 2 of "archive everything" at 150 calls/day |
| Transcript-heavy lists/reports in browser | Egress (5 GB/mo org-wide) exhausted; slow pages | SQL aggregation, pagination, lazy transcript fetch; never fetch-all-reduce client-side | ~Weeks in, as transcript JSON accumulates (DB ~8 KB/call base, transcripts dominate) |
| Realtime fan-out (200 conn / 100 msg·s⁻¹ free ceilings, verified) | Disconnects under many tabs; channel leaks | Narrow subscriptions, unsubscribe on unmount, minimal payloads, refetch via RLS | Multi-tab staff + leaky channels; DELETE events unfiltered by RLS (Pitfall 11) |
| `cron.job_run_details` + raw payloads + logs growth | 500 MB DB fills with bookkeeping | Daily-maintenance purges (§11): raw payloads 7 d, old job logs; 80% DB/storage alerts | Months in — deliberately slow, therefore missed |
| Keep-warm + heartbeat invocation creep | Approaching 500k/mo org quota via retry loops | Budget maths per §2 scenarios (≈8.6k keep-warm); alert on retry storms; no blind create-retries (§14) | When a failing job retries every cycle unbounded |

## Security Mistakes

| Mistake | Risk | Prevention |
|---------|------|------------|
| Secret/service-role key in browser bundle (`NEXT_PUBLIC_` slip) or git | Total DB bypass — `service_role` ignores RLS (verified) | Publishable key only client-side; bundle secret-sweep pre-deploy; functions obtain privileged client without exposing key |
| Edge Function trusts client-supplied role/IDs, skips JWT check | Any caller = admin-equivalent writes incl. wallet | JWT + role check first in every user function (§14); CRON_SECRET for cron; tool secret for live routes; service-role writes only after checks |
| RLS enabled but grants not revoked; anon PostgREST untested | Open insert/read paths despite "RLS on" | Least-privilege grants + per-role **and** anon tests (§18 test 16) |
| Viewer masking in UI only | Full numbers via direct API/Realtime | Masking enforced at query layer; test as viewer role raw; minimal Realtime payloads (DELETE unfiltered) |
| PII (numbers/transcripts/recordings links) in logs, errors, exports | DPDP exposure; log retention outside control | Plan §16 rule; log failure *categories* + correlation ids only; recording-stream role-checked, URL-encoded id |
| Public signed recording URLs enabled for convenience | Anyone holding link plays call audio for 14 days | Keep workspace setting off; stream via function; treat any shared link as disclosure |
| Webhook secret lost / rotated without repointing config | Verification outage or forced unsigned fallback | Secret captured Day 0 into function secrets; rotation rehearsed; new config → repoint deployments |
| CRON_SECRET/API keys pasted into `cron.schedule` SQL or migration text | Readable in `cron.job`/queue by project members | Vault-stored secrets read at schedule time |
| DPDP erase = delete contact row only | PII persists in calls/transcripts/audio/exports/audit | Erase runbook across DB + storage + exports + Sarvam side; tickets anonymised, rest removed (§12) |
| Client-owner boundary ignored | Owner reaches functions/secrets; surprises at handover | §16 mitigations: contract clause, client-only Sarvam workspace, usage alerts, rotation on exit — documented, not assumed away |
| `do_not_call` honoured only in auto-dispatch | Manual "Call now" dials opted-out numbers | Check flag in every dispatch path incl. manual; cancel open follow-ups in pipeline (§8) |

## UX Pitfalls

| Pitfall | User Impact | Better Approach |
|---------|-------------|-----------------|
| Today page as undifferentiated dump (§15 lists 11 tile types) | Estimate/complaint urgency buried under noise | Rank: estimate requests + complaints/urgent + due callbacks first; low-balance/failed-transfer as alerts; empty states honest about unknowns (no due times → no overdue theatre) |
| UTC-vs-IST display slips | Staff call at wrong hour; SLA/due confusion | Store UTC, format `Asia/Kolkata` explicitly in one shared helper; never browser-local default |
| Callback time shown only as resolved `due_at` | Staff can't see what caller actually said ("tomorrow morning") | Always pair `requested_text` + adjusted flag with resolved time (§9) |
| Score shown without breakdown | Staff distrust/ignore hot leads; overrides unexplained | Score-and-why (§15 Contacts) from stored breakdown; override requires reason, logged |
| `needs_confirmation` badges eventually ignored | Unconfirmed data read as approved | Editors refuse publish-inclusion while flagged (Pitfall 8); badge + excluded-rows preview on Publish |
| Out-of-date catalog banner fatigue | Banner becomes wallpaper; stale prices spoken for weeks | Banner + one-click Publish path; stale state blocks nothing silently — show *which* rows excluded and since when |
| Viewer role sees masked numbers but actions need dialling | Viewers click-to-call a number they cannot read | Role-appropriate actions: viewers read-only incl. masked; managers+ get call actions |
| Flagged-call review as infinite queue | False-positive quoted-price flags train ignoring | Tune comparison (§7), show agent-quoted vs published side-by-side, one-click correct-outcome (§15) |

## "Looks Done But Isn't" Checklist

- [ ] **Signed webhooks actually on:** deployment references stored `webhook_id` (not inline URL); staging delivery shows `Sarvam-Signature`; tampered/expired fixtures 401 (§18 test 11)
- [ ] **Signing secret persisted:** in function secrets, retrievable by the team (not one person's notes); rotation path written down
- [ ] **pg_net timeouts explicit** on every job; `job_runs` result rows exist and alerting reads them, not cron history
- [ ] **Cron schedules converted:** each §11 job documented with IST + UTC expression; one fire-time spot-checked on staging; 03:00 IST maintenance = 21:30 UTC previous day
- [ ] **Pause drill done:** external monitor alerts a human; named owner can Resume project; handbook says calls still answer but pipeline queues until reconcile
- [ ] **Backup actually restores:** weekly export test-restored into a scratch project once (incl. knowing transcripts are excluded unless manual export); off-project copy verified delivered, not just sent
- [ ] **RLS tested as attacker:** anon key raw PostgREST, viewer direct query (masking holds), agent cross-tenant writes denied, function without JWT rejected (§18 test 16)
- [ ] **Bundle secret sweep:** production JS contains publishable key only; no `CRON_SECRET`/tool secret/signing secret strings
- [ ] **Duplicate fixtures pass:** same webhook twice → one call/one charge/one ticket; tool twice → one ticket; out-of-order → no field moves backwards (§18 test 11)
- [ ] **Wallet reconciled:** 50 real calls vs Sarvam minutes match (§18 test 15); boundary durations (59/60/61 s) tested; rate-change call charges at old rate
- [ ] **Publish gate:** block excludes `needs_confirmation`/unit-less rows and preview shows exclusions; edit-without-publish still speaks old price (§18 test 9)
- [ ] **Release + rollback rehearsed on staging** (test 13) before first live publish; pause-behaviour (what callers hear) observed and recorded
- [ ] **Recording playback real:** slash-containing interaction_id encoded; seek/play on real WAV; no public signed URLs enabled by accident; retention unknown → flagged calls archived early (§12)
- [ ] **Static export smoke:** deep-link refresh on every route type on the actual host; env change → redeploy verified; host tier/licence settled (Vercel Hobby ≠ commercial)
- [ ] **Callbacks matrix green:** auto off/on, vague, outside-hours, no-answer retries, do-not-call cancellation (§18 test 7); transfers matrix incl. ring-out (test 8)
- [ ] **Capacity:** concurrency cap confirmed in writing; 5-simultaneous + long-call test done (test 12); 70% alert wired
- [ ] **CONFIRM ledger closed or explicitly off:** every §21 blocker either confirmed in dashboard or feature verifiably off (hours silent, transfers off, unit-less prices unquoted, languages tested)
- [ ] **Go-live fallback:** old line retained week one; first-day watch roster named; external monitor + restore owner awake

## Recovery Strategies

| Pitfall | Recovery Cost | Recovery Steps |
|---------|---------------|----------------|
| Project paused (Pitfall 2) | LOW if monitored / HIGH if not | Owner clicks Resume; reconcile backfills calls; external-monitor post-mortem: who was alerted, how long dashboard was dark while calls still answered |
| Quota restriction 402 (Pitfall 2) | MEDIUM | Reduce usage (purge payloads/transcripts, evict archive) — note cycle-averaged lift is gradual; last-resort upgrade lifts immediately but plan §2 forbids depending on paid features: treat as client decision, not silent fix |
| Lost signing secret (Pitfall 5) | LOW–MEDIUM | Create new webhook config, store secret, repoint deployments, delete old config; verify deliveries resume (workspace 5-config cap — free a slot first if needed) |
| Duplicate tickets/charges (Pitfall 6) | MEDIUM | Merge tickets via `contacts-merge`-style admin path with audit trail; refund/adjustment wallet rows (never edit history); fix key/normalisation, replay-safe reprocess from stored raw payloads (`retry-events`) |
| Wrong price/number spoken (Pitfall 8) | HIGH (customer trust) | Correct + republish + release; review flagged calls between bad-version and fix; owner decides customer callback using stored `quoted_items` + version per call |
| Bad agent release (Pitfall 8) | MEDIUM | Guarded rollback: pause → prior version → resume (rehearsed on staging); calls during pause unanswered — communicate window to client |
| pg_net silent job failure (Pitfall 3) | LOW if result-rows alert / HIGH if discovered by customers | Read `net._http_response` (6 h) + `job_runs`; fix timeout/function; jobs catch up on next run by design |
| Callback stuck `dialing` (Pitfall 10) | LOW | Reaper returns to scheduled; staff manual Call-now from Today page meanwhile |
| RLS/secret exposure (Pitfall 11) | HIGH | Rotate secret key + tool/cron/webhook secrets immediately; audit `audit_log`/usage; assume viewer-visible data exposed if masking was UI-only |
| Hosting disabled (Vercel Hobby, Pitfall 12) | MEDIUM | Host-neutral export redeployed to fallback host (Cloudflare Pages per original plan) — hours, not rebuild, *if* env/host config kept portable |
| Data loss, no backup (Top risk 10) | HIGH–IRRECOVERABLE for transcripts | Restore from latest weekly/manual export; Sarvam analytics backfill for retained window (retention UNRESOLVED — another reason to export before changes) |

## Pitfall-to-Phase Mapping

How roadmap phases should address these pitfalls (plan §19 day shape; renumber freely).

| Pitfall | Prevention Phase | Verification |
|---------|------------------|--------------|
| 1 Live-path latency | Day 3 (tool/lite/fallbacks); Day 0 hook-off decision | §18 test 10 timed greetings + pause; failure drills |
| 2 Pause/quota/402 | Day 0 (org/project count, region); Day 8 (monitor, alerts, purges) | External monitor fires on induced silence; usage dashboards reviewed; restore drill |
| 3 pg_net false success + UTC | Day 8 jobs (pattern from first job) | `job_runs` + `net._http_response` checked; fire-time spot-check IST |
| 4 Edge runtime limits | Day 2 (webhook/archive); Day 8 (export/reconcile batching) | No 546s under §2 300/day simulation; streaming playback works |
| 5 Webhook signing | Day 0 (stored config + secret); Day 2 (receiver) | Fixtures: valid/tampered/missing/expired (§18 test 11) |
| 6 Idempotency/monotonicity | Days 1–2 (keys, `apply_inbound_result`); Day 3 (tool key) | Duplicate/out-of-order fixtures; wallet ≡ calls |
| 7 Caller identity | Day 2 (one normaliser); Day 3 (hook reuse) | Withheld/shared-number fixtures; alias rules tests |
| 8 Confirm/publish/release | Day 0 (CONFIRM chase); Day 3 (builder gate); Day 9 (drills) | Excluded-rows preview; edit-without-publish test; rollback rehearsed |
| 9 Wallet/scoring arithmetic | Day 2 (usage rows); Day 7 (billing/scoring UI) | 50-call reconciliation (§18 test 15); boundary-duration tests |
| 10 Callbacks/transfers/capacity | Day 6 (manual→auto, rota); Day 8 (dispatcher hardening) | §18 tests 7, 8, 12 on real phones |
| 11 RLS/service-role/PII/DPDP | Day 1 (grants+policies); Day 2 (function auth); Day 8 (hardening) | §18 test 16 per-role + anon; bundle sweep; erase walkthrough |
| 12 Static export/Vercel licence | Day 0 (tier decision); Day 4 (shell proves constraints) | Deep-link smoke on real host; licence/tier documented pre-forwarding |
| 13 §20 unknowns | Day 0 burn-down; Days 1–3 staging proofs; Day 8 gate | No launch-path UNRESOLVED rows at Day 8 gate |
| 14 Testing/go-live theatre | Every day (its §18 tests); Days 9–10 (full matrix, forwarding) | Real-phone scripted calls signed off; rollback before forwarding |

## Sources

Internal (authoritative for this build):
- `.planning/PROJECT.md` — fixed architecture, constraints, key decisions (incl. Vercel ⚠️ decision)
- `.planning/reference/technical-plan-v2.txt` — client plan v2.0 §§0–21; esp. §2 limits, §5 schema/RLS, §6 scoring, §7 live path/switches/publish, §8 pipeline, §9 callbacks/transfers, §11 jobs (UTC/IST), §12 recordings/privacy, §13 wallet, §16 security/DPDP, §17 edge cases, §18 tests, §19 ten-day plan, §20 `[VERIFY]` list, §21 client questions

Verified platform behaviour (checked 2026-12-17):
- Supabase Pricing (free: 500 MB DB, 1 GB storage, 5+5 GB egress, 500k Edge invocations, 2 active projects, paused after 1 week inactivity, no automatic backups) — https://supabase.com/pricing
- Supabase KB: free-project pausing (warning emails, no published activity threshold, dashboard restore) — https://supabase.com/kb/faqs/platform/free-project-pausing
- Supabase KB/Billing FAQ: quota exceedance → grace → 402 restriction, organisation-wide, cycle-averaged storage/DB (cleanup lifts gradually) — https://supabase.com/kb/faqs/platform/exceed-egress-quota , https://supabase.com/docs/guides/platform/billing-faq
- Supabase pg_net docs: async (starts after commit), `timeout_milliseconds` default listed 2,000 ms (newer pg_net 5,000 ms — pass explicitly), responses retained ~6 h — https://supabase.com/docs/guides/database/extensions/pg_net
- Supabase Cron docs + pg_cron behaviour (UTC/GMT default, ≤10 min jobs, ≤8 concurrent, no self-overlap, history not auto-cleaned) — https://supabase.com/docs/guides/cron
- Supabase Edge Function limits (150 s wall free / 400 s paid, 2 s CPU, 256 MB, 150 s idle→504, bundle caps) — https://supabase.com/docs/guides/functions/limits
- Supabase RLS/API-keys docs (default grants on new tables; publishable vs secret keys; `service_role` BYPASSRLS; secret key never in browser; pg_net sends secret on `apikey` header) — https://supabase.com/docs/guides/database/postgres/row-level-security , https://supabase.com/docs/guides/getting-started/api-keys
- Supabase Realtime limits (free: 200 concurrent connections, 100 msg/s) + Postgres Changes RLS notes (DELETE not RLS-filtered) — https://supabase.com/docs/guides/realtime/limits , https://supabase.com/docs/guides/realtime/postgres-changes
- Supabase Regions (specific `ap-south-1` Mumbai available; general APAC = Singapore; region immutable) — https://supabase.com/docs/guides/platform/regions
- Sarvam docs: inbound webhook payload + verifying delivery (stored-config signing, HMAC over `timestamp.rawBody`, 5-min replay rejection, inline URL unsigned, secret shown once) — https://docs.sarvam.ai/voice-agents/api/deployments/webhooks/webhook-payload
- Sarvam docs: webhook configs (max 5/workspace) + settings page — https://docs.sarvam.ai/voice-agents/api/webhook-configs/overview
- Sarvam docs: API tool (mid-call pause guidance, Max wait ≤30 s advice, static headers, on_start/on_end lifecycle) — https://docs.sarvam.ai/voice-agents/build/tools/https-tool
- Sarvam changelog 2026-11-16: signed webhook deliveries + public signed recording URLs (opt-in, off by default, 14-day expiry, anyone-with-link) — https://docs.sarvam.ai/changelog/2026/11/16
- Sarvam API ref: deployment webhook retry (≤200 attempt_ids, 202) — https://docs.sarvam.ai/api-reference/v-1-webhooks/retry-deployment-webhook-deliveries
- Vercel Fair Use Guidelines + ToS §4 (Hobby = non-commercial only; paid-produced deployments count as commercial; disableable without notice) — https://vercel.com/docs/limits/fair-use-guidelines , https://vercel.com/terms
- Next.js docs: static exports unsupported-feature list; `NEXT_PUBLIC_*` inlined at build time — https://nextjs.org/docs/app/guides/static-exports , https://nextjs.org/docs/app/guides/environment-variables

UNRESOLVED (verify per plan §20 before depending on them): Sarvam auto-retry behaviour on webhook failure; start-hook exact format/timeout/delay; tool Max-wait floor/ceiling behaviour on timeout; agent-authoring API/MCP availability for auto-Publish; version change without pause; caller experience during pause/busy/outside-window; agent current-time awareness; concurrency limit and inbound pricing; analytics-list inbound coverage + transfer end-reason; recording size/retention/browser link; max call length; Vobiz records API/export, outbound caller ID, provider blocklist, same-agent inbound+outbound; free email sender for weekly export; Mumbai creation-time capacity.

---
*Pitfalls research for: AI Inbound Call Dashboard (Sarvam + Vobiz + Supabase free + static Next.js)*
*Researched: 2026-12-17*




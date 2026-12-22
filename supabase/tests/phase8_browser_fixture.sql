-- ============================================================================
-- phase8_browser_fixture.sql
--
-- NOT A MIGRATION. Operator-run synthetic fixture for the Phase 8 manual
-- browser walkthrough. Run manually in Supabase Dashboard -> SQL Editor on the
-- non-production test project only (wbuqyyyucicobxygadfq); never add this
-- file to the migration paste order and never run it on production.
--
-- Test-project only and synthetic only: every row below is synthetic test
-- data (fixed synthetic UUIDs 00000000-0000-4000-8000-0000000008xx,
-- synthetic phones +919000000081..+919000000084, synthetic names/values,
-- synthetic rate id 8000001 and numeric wallet_entries ids 800841..800846 -
-- wallet_entries.id is bigserial, never a UUID). No real caller or staff PII,
-- no secrets, and no settings, auth or profile rows are created or modified
-- here. No notification or job_runs rows are inserted directly by this file;
-- however inserting the fixture estimate_request tickets 0831/0832 and the
-- complaint ticket 0833 fires Phase 8 phase8_ticket_alert_trigger, which
-- creates pending ticket_estimate_request/ticket_complaint notification rows
-- keyed to those fixture ticket ids as an expected side effect. Cleanup
-- removes them by fixture ref_id; no job_runs are fabricated.
--
-- Reload rule: if the fixture was already loaded before, run
-- supabase/tests/phase8_browser_cleanup.sql first, then re-run this file.
--
-- Pinned FK-safe insert order (satisfies unique guards):
--   1. rates (id 8000001, effective_from 2020-01-01, rate 10/min/60s)
--   2. contacts (0801..0804; 0802 is do_not_call true)
--   3. tickets (0831..0834: estimate inside, estimate outside, complaint,
--      product follow-up)
--   4. calls (0821..0828, interaction ids synthetic-phase8-...)
--   5. followups (0811 missed_call attached to fixture call 0828)
--   6. wallet_entries (numeric ids 800841..800846, reference
--      PHASE8-BROWSER-SYNTHETIC)
--
-- Notes:
--   * Calls 0821..0828 cover branch_info, product_enquiry, price_enquiry,
--     house_construction inside and outside Vizag, purchase_visit, a
--     deliberate quoted mismatch and an unanswered synthetic Telugu question.
--   * Call 0827 deliberately quotes a clearly unpublished synthetic amount
--     ('Synthetic Phase8 Unlisted Demo switch Rs 7777') with review_flags
--     including quoted_mismatch and review_state flagged; no catalog row is
--     mutated (the quote backfill/report flags it as quoted_amount_not_published).
--   * Durations and charges are consistent with synthetic rate 10/min with a
--     60-second increment: 0821 120s/2/20, 0822 60s/1/10, 0823 180s/3/30,
--     0824 45s/1/10, 0825 240s/4/40, 0826 150s/3/30, 0827 90s/2/20,
--     0828 30s/1/10.
--   * Wallet entries: 800841 topup 5000.00 GST 900.00; 800842/800843/800844
--     negative usage linked to fixture calls 0821/0822/0823 (-20/-10/-30);
--     800845 adjustment 50.00; 800846 refund -5.00.
--   * This fixture does NOT mutate settings, auth or profiles and does NOT
--     insert notification or job_runs rows directly. The estimate/complaint
--     ticket inserts fire phase8_ticket_alert_trigger, creating pending
--     ticket_estimate_request/ticket_complaint notification rows keyed to
--     fixture tickets 0831/0832/0833 as an expected Phase 8 side effect;
--     phase8_browser_cleanup.sql removes those fixture notifications by
--     ref_id. Keep gates off by default during the walkthrough (digest_enabled
--     false, audio_mode on_demand, automatic callbacks/transfers off) and run
--     supabase/tests/phase8_browser_cleanup.sql after the walkthrough.
--   * Single transaction: all inserts commit together or none do. Every
--     fixed-id insert uses on conflict (id) do nothing so reloads are safe
--     after cleanup.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Synthetic rate in force for fixture calls (rate 10/min, 60s increment)
-- ----------------------------------------------------------------------------
insert into public.rates (id, effective_from, client_rate_per_min, increment_sec) values (
  8000001,
  '2020-01-01',
  10,
  60
)
on conflict (id) do nothing;

-- ----------------------------------------------------------------------------
-- 2. Synthetic contacts (0801 caller, 0802 do-not-call, 0803 product
--    enquirer, 0804 outside Vizag)
-- ----------------------------------------------------------------------------
insert into public.contacts (id, phone_e164, name, do_not_call) values (
  '00000000-0000-4000-8000-000000000801',
  '+919000000081',
  'Synthetic Phase8 Caller',
  false
)
on conflict (id) do nothing;

insert into public.contacts (id, phone_e164, name, do_not_call) values (
  '00000000-0000-4000-8000-000000000802',
  '+919000000082',
  'Synthetic Phase8 Do Not Call',
  true
)
on conflict (id) do nothing;

insert into public.contacts (id, phone_e164, name, do_not_call) values (
  '00000000-0000-4000-8000-000000000803',
  '+919000000083',
  'Synthetic Phase8 Product Enquirer',
  false
)
on conflict (id) do nothing;

insert into public.contacts (id, phone_e164, name, do_not_call) values (
  '00000000-0000-4000-8000-000000000804',
  '+919000000084',
  'Synthetic Phase8 Outside Vizag',
  false
)
on conflict (id) do nothing;

-- ----------------------------------------------------------------------------
-- 3. Synthetic tickets (0831 estimate inside Vizag, 0832 estimate outside
--    Vizag, 0833 complaint, 0834 product follow-up)
-- ----------------------------------------------------------------------------
insert into public.tickets (
  id, contact_id, source_call_id, type, priority, status, summary, details, source
) values (
  '00000000-0000-4000-8000-000000000831',
  '00000000-0000-4000-8000-000000000801',
  '00000000-0000-4000-8000-000000000824',
  'estimate_request',
  'normal',
  'open',
  'Synthetic Phase 8 estimate request inside Vizag',
  '{"site_in_vizag":"yes","requirements_text":"Synthetic Phase 8 house wiring estimate inside Vizag"}'::jsonb,
  'post_call'
)
on conflict (id) do nothing;

insert into public.tickets (
  id, contact_id, source_call_id, type, priority, status, summary, details, source
) values (
  '00000000-0000-4000-8000-000000000832',
  '00000000-0000-4000-8000-000000000804',
  '00000000-0000-4000-8000-000000000825',
  'estimate_request',
  'normal',
  'open',
  'Synthetic Phase 8 estimate request outside Vizag',
  '{"site_in_vizag":"no","site_place":"Synthetic Phase8 Outside Vizag Site","requirements_text":"Synthetic Phase 8 house construction estimate outside Vizag"}'::jsonb,
  'post_call'
)
on conflict (id) do nothing;

insert into public.tickets (
  id, contact_id, source_call_id, type, priority, status, summary, details, source
) values (
  '00000000-0000-4000-8000-000000000833',
  '00000000-0000-4000-8000-000000000802',
  null,
  'complaint',
  'high',
  'open',
  'Synthetic Phase 8 complaint',
  '{"note":"Synthetic Phase 8 complaint detail"}'::jsonb,
  'post_call'
)
on conflict (id) do nothing;

insert into public.tickets (
  id, contact_id, source_call_id, type, priority, status, summary, details, source
) values (
  '00000000-0000-4000-8000-000000000834',
  '00000000-0000-4000-8000-000000000803',
  '00000000-0000-4000-8000-000000000822',
  'product_followup',
  'normal',
  'open',
  'Synthetic Phase 8 product follow-up',
  '{"product_category":"switches","note":"Synthetic Phase 8 product follow-up detail"}'::jsonb,
  'post_call'
)
on conflict (id) do nothing;

-- ----------------------------------------------------------------------------
-- 4. Synthetic calls (0821..0828) with varied intent/outcome/sentiment/
--    product/brand/series, one planned visit, one quoted mismatch and one
--    synthetic Telugu unanswered question
-- ----------------------------------------------------------------------------
insert into public.calls (
  id, interaction_id, direction, purpose, phone_e164, contact_id,
  started_at, ended_at, duration_sec, billed_minutes, charge,
  intent, outcome, sentiment, language, product_category, brand, series,
  quantity_text, site_in_vizag, estimate_required, quoted_items,
  visit_branch, visit_time_text, unanswered_question, summary,
  visit_planned, review_flags, review_state, variables
) values (
  '00000000-0000-4000-8000-000000000821',
  'synthetic-phase8-branch-1',
  'inbound',
  'inbound',
  '+919000000081',
  '00000000-0000-4000-8000-000000000801',
  now() - interval '2 hours',
  now() - interval '1 hour 58 minutes',
  120,
  2,
  20,
  'branch_info',
  'info_given',
  'positive',
  'en-IN',
  'wires',
  'Polycab',
  'Etira',
  null,
  null,
  null,
  null,
  null,
  null,
  null,
  'Synthetic Phase 8 branch information call',
  false,
  array[]::text[],
  'none',
  null
)
on conflict (id) do nothing;

insert into public.calls (
  id, interaction_id, direction, purpose, phone_e164, contact_id,
  started_at, ended_at, duration_sec, billed_minutes, charge,
  intent, outcome, sentiment, language, product_category, brand, series,
  quantity_text, site_in_vizag, estimate_required, quoted_items,
  visit_branch, visit_time_text, unanswered_question, summary,
  visit_planned, review_flags, review_state, variables
) values (
  '00000000-0000-4000-8000-000000000822',
  'synthetic-phase8-product-1',
  'inbound',
  'inbound',
  '+919000000081',
  '00000000-0000-4000-8000-000000000801',
  now() - interval '3 hours',
  now() - interval '2 hours 59 minutes',
  60,
  1,
  10,
  'product_enquiry',
  'ticket_created',
  'neutral',
  'en-IN',
  'switches',
  'Legrand',
  'Mylinc',
  null,
  null,
  null,
  null,
  null,
  null,
  null,
  'Synthetic Phase 8 product enquiry call',
  false,
  array[]::text[],
  'none',
  null
)
on conflict (id) do nothing;

insert into public.calls (
  id, interaction_id, direction, purpose, phone_e164, contact_id,
  started_at, ended_at, duration_sec, billed_minutes, charge,
  intent, outcome, sentiment, language, product_category, brand, series,
  quantity_text, site_in_vizag, estimate_required, quoted_items,
  visit_branch, visit_time_text, unanswered_question, summary,
  visit_planned, review_flags, review_state, variables
) values (
  '00000000-0000-4000-8000-000000000823',
  'synthetic-phase8-price-1',
  'inbound',
  'inbound',
  '+919000000082',
  '00000000-0000-4000-8000-000000000802',
  now() - interval '4 hours',
  now() - interval '3 hours 57 minutes',
  180,
  3,
  30,
  'price_enquiry',
  'info_given',
  'positive',
  'en-IN',
  'switches',
  'Anchor',
  'Roma Urban',
  null,
  null,
  null,
  null,
  null,
  null,
  null,
  'Synthetic Phase 8 price enquiry call',
  false,
  array[]::text[],
  'none',
  null
)
on conflict (id) do nothing;

insert into public.calls (
  id, interaction_id, direction, purpose, phone_e164, contact_id,
  started_at, ended_at, duration_sec, billed_minutes, charge,
  intent, outcome, sentiment, language, product_category, brand, series,
  quantity_text, site_in_vizag, estimate_required, quoted_items,
  visit_branch, visit_time_text, unanswered_question, summary,
  visit_planned, review_flags, review_state, variables
) values (
  '00000000-0000-4000-8000-000000000824',
  'synthetic-phase8-estimate-inside-1',
  'inbound',
  'inbound',
  '+919000000083',
  '00000000-0000-4000-8000-000000000803',
  now() - interval '5 hours',
  now() - interval '4 hours 59 minutes 15 seconds',
  45,
  1,
  10,
  'house_construction',
  'ticket_created',
  'neutral',
  'en-IN',
  'wires',
  'Finolex',
  null,
  null,
  'yes',
  'yes',
  null,
  null,
  null,
  null,
  'Synthetic Phase 8 estimate request inside Vizag call',
  false,
  array[]::text[],
  'none',
  '{"site_place":"Synthetic Phase8 Vizag Site","requirements_text":"Synthetic Phase 8 house wiring estimate inside Vizag"}'::jsonb
)
on conflict (id) do nothing;

insert into public.calls (
  id, interaction_id, direction, purpose, phone_e164, contact_id,
  started_at, ended_at, duration_sec, billed_minutes, charge,
  intent, outcome, sentiment, language, product_category, brand, series,
  quantity_text, site_in_vizag, estimate_required, quoted_items,
  visit_branch, visit_time_text, unanswered_question, summary,
  visit_planned, review_flags, review_state, variables
) values (
  '00000000-0000-4000-8000-000000000825',
  'synthetic-phase8-estimate-outside-1',
  'inbound',
  'inbound',
  '+919000000084',
  '00000000-0000-4000-8000-000000000804',
  now() - interval '6 hours',
  now() - interval '5 hours 56 minutes',
  240,
  4,
  40,
  'house_construction',
  'ticket_created',
  'negative',
  'en-IN',
  'lighting',
  null,
  null,
  null,
  'no',
  'yes',
  null,
  null,
  null,
  null,
  'Synthetic Phase 8 estimate request outside Vizag call',
  false,
  array[]::text[],
  'none',
  '{"site_place":"Synthetic Phase8 Outside Vizag Site","requirements_text":"Synthetic Phase 8 house construction estimate outside Vizag"}'::jsonb
)
on conflict (id) do nothing;

insert into public.calls (
  id, interaction_id, direction, purpose, phone_e164, contact_id,
  started_at, ended_at, duration_sec, billed_minutes, charge,
  intent, outcome, sentiment, language, product_category, brand, series,
  quantity_text, site_in_vizag, estimate_required, quoted_items,
  visit_branch, visit_time_text, unanswered_question, summary,
  visit_planned, review_flags, review_state, variables
) values (
  '00000000-0000-4000-8000-000000000826',
  'synthetic-phase8-visit-1',
  'inbound',
  'inbound',
  '+919000000083',
  '00000000-0000-4000-8000-000000000803',
  now() - interval '7 hours',
  now() - interval '6 hours 57 minutes 30 seconds',
  150,
  3,
  30,
  'purchase_visit',
  'visit_planned',
  'positive',
  'en-IN',
  'lighting',
  'Legrand',
  'Arteor',
  null,
  null,
  null,
  null,
  'lighting',
  'Tomorrow 11:00',
  null,
  'Synthetic Phase 8 planned visit call',
  true,
  array[]::text[],
  'none',
  null
)
on conflict (id) do nothing;

insert into public.calls (
  id, interaction_id, direction, purpose, phone_e164, contact_id,
  started_at, ended_at, duration_sec, billed_minutes, charge,
  intent, outcome, sentiment, language, product_category, brand, series,
  quantity_text, site_in_vizag, estimate_required, quoted_items,
  visit_branch, visit_time_text, unanswered_question, summary,
  visit_planned, review_flags, review_state, variables
) values (
  '00000000-0000-4000-8000-000000000827',
  'synthetic-phase8-quote-mismatch-1',
  'inbound',
  'inbound',
  '+919000000084',
  '00000000-0000-4000-8000-000000000804',
  now() - interval '8 hours',
  now() - interval '7 hours 58 minutes 30 seconds',
  90,
  2,
  20,
  'price_enquiry',
  'info_given',
  'neutral',
  'en-IN',
  'switches',
  'Synthetic Phase8 Unlisted',
  'Demo',
  null,
  null,
  null,
  'Synthetic Phase8 Unlisted Demo switch Rs 7777',
  null,
  null,
  null,
  'Synthetic Phase 8 quoted mismatch call',
  false,
  array['quoted_mismatch']::text[],
  'flagged',
  null
)
on conflict (id) do nothing;

insert into public.calls (
  id, interaction_id, direction, purpose, phone_e164, contact_id,
  started_at, ended_at, duration_sec, billed_minutes, charge,
  intent, outcome, sentiment, language, product_category, brand, series,
  quantity_text, site_in_vizag, estimate_required, quoted_items,
  visit_branch, visit_time_text, unanswered_question, summary,
  visit_planned, review_flags, review_state, variables
) values (
  '00000000-0000-4000-8000-000000000828',
  'synthetic-phase8-unanswered-te-1',
  'inbound',
  'inbound',
  '+919000000081',
  '00000000-0000-4000-8000-000000000801',
  now() - interval '9 hours',
  now() - interval '8 hours 59 minutes 30 seconds',
  30,
  1,
  10,
  'other',
  'abandoned',
  'negative',
  'te-IN',
  'sanitary_plumbing',
  null,
  null,
  null,
  null,
  null,
  null,
  null,
  null,
  'Synthetic Phase8 Telugu question: వైర్ ధర ఎంత?',
  'Synthetic Phase 8 unanswered Telugu question call',
  false,
  array[]::text[],
  'none',
  null
)
on conflict (id) do nothing;

-- ----------------------------------------------------------------------------
-- 5. Synthetic follow-up (0811 missed_call attached to fixture call 0828)
-- ----------------------------------------------------------------------------
insert into public.followups (
  id, kind, status, mode, contact_id, source_call_id, ticket_id, phone_e164,
  due_at, requested_text, needs_review, attempts, note
) values (
  '00000000-0000-4000-8000-000000000811',
  'missed_call',
  'scheduled',
  'manual',
  '00000000-0000-4000-8000-000000000801',
  '00000000-0000-4000-8000-000000000828',
  null,
  '+919000000081',
  now() - interval '5 minutes',
  'Synthetic Phase 8 missed call follow-up',
  false,
  0,
  'Synthetic Phase 8 missed call task'
)
on conflict (id) do nothing;

-- ----------------------------------------------------------------------------
-- 6. Synthetic wallet entries with explicit numeric bigint ids 800841..800846
--    (never UUIDs): topup, three negative usage rows linked to fixture calls,
--    one adjustment and one refund; reference PHASE8-BROWSER-SYNTHETIC
-- ----------------------------------------------------------------------------
insert into public.wallet_entries (id, kind, amount, gst_amount, reference, note, call_id) values (
  800841,
  'topup',
  5000.00,
  900.00,
  'PHASE8-BROWSER-SYNTHETIC',
  'Synthetic Phase 8 top-up',
  null
)
on conflict (id) do nothing;

insert into public.wallet_entries (id, kind, amount, gst_amount, reference, note, call_id) values (
  800842,
  'usage',
  -20.00,
  0,
  'PHASE8-BROWSER-SYNTHETIC',
  'Synthetic Phase 8 usage charge',
  '00000000-0000-4000-8000-000000000821'
)
on conflict (id) do nothing;

insert into public.wallet_entries (id, kind, amount, gst_amount, reference, note, call_id) values (
  800843,
  'usage',
  -10.00,
  0,
  'PHASE8-BROWSER-SYNTHETIC',
  'Synthetic Phase 8 usage charge',
  '00000000-0000-4000-8000-000000000822'
)
on conflict (id) do nothing;

insert into public.wallet_entries (id, kind, amount, gst_amount, reference, note, call_id) values (
  800844,
  'usage',
  -30.00,
  0,
  'PHASE8-BROWSER-SYNTHETIC',
  'Synthetic Phase 8 usage charge',
  '00000000-0000-4000-8000-000000000823'
)
on conflict (id) do nothing;

insert into public.wallet_entries (id, kind, amount, gst_amount, reference, note, call_id) values (
  800845,
  'adjustment',
  50.00,
  0,
  'PHASE8-BROWSER-SYNTHETIC',
  'Synthetic Phase 8 adjustment',
  null
)
on conflict (id) do nothing;

insert into public.wallet_entries (id, kind, amount, gst_amount, reference, note, call_id) values (
  800846,
  'refund',
  -5.00,
  0,
  'PHASE8-BROWSER-SYNTHETIC',
  'Synthetic Phase 8 refund',
  null
)
on conflict (id) do nothing;

commit;

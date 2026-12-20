-- ============================================================================
-- phase5_browser_fixture.sql
--
-- NOT A MIGRATION. Operator-run synthetic fixture for the Phase 5 manual
-- browser walkthrough. Run manually in Supabase Dashboard -> SQL Editor on the
-- non-production test project only; never add this file to the migration paste
-- order and never run it on production.
--
-- Test-project only and synthetic only: every row below is synthetic test data
-- (fixed synthetic UUIDs 00000000-0000-4000-8000-0000000005xx, synthetic phone
-- +919000000041, synthetic names, interaction ids prefixed
-- synthetic-phase5-browser-, tags phase5-fixture and wallet reference
-- PHASE5-BROWSER-SYNTHETIC). No real caller/staff PII and no settings, auth or
-- profile rows are created or modified here.
--
-- Reload rule: if the fixture was already loaded before, run
-- supabase/tests/phase5_browser_cleanup.sql first, then re-run this file.
--
-- Notes:
--   * calls.direction is NOT NULL and every fixture call sets direction =
--     'inbound' explicitly.
--   * BOTH wallet_entries rows (topup 500 and usage -10 linked to call ...0502)
--     carry reference = 'PHASE5-BROWSER-SYNTHETIC' so the cleanup still matches
--     the usage row after a DPDP erase nulls wallet_entries.call_id.
--   * ticket numbers are bigint identity values and are intentionally omitted.
--   * timestamps use now() UTC offsets relative to load time.
--   * single transaction: all inserts commit together or none do.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- Contact: synthetic caller with a worked score 85 / hot breakdown + history
-- ----------------------------------------------------------------------------
insert into public.contacts (
  id, phone_e164, name, email, language, aliases, tags, is_vip, blocked,
  do_not_call, call_count, last_call_at, last_summary, lead_status, score,
  band, score_locked, score_breakdown, score_history, visit_planned,
  last_event_at, created_at
) values (
  '00000000-0000-4000-8000-000000000501',
  '+919000000041',
  'Synthetic Phase5 Caller',
  'synthetic.caller@example.test',
  'te',
  array['Synthetic Caller Alias'],
  array['phase5-fixture'],
  false,
  false,
  false,
  3,
  now() - interval '40 minutes',
  'Synthetic Phase 5 browser fixture caller with estimate, transfer and re-ring calls',
  'open',
  85,
  'hot',
  false,
  '{"weights":{"house_construction":45,"purchase_visit":20,"visit_time_given":15,"talk_time_ge_60s":5},"signals":[{"name":"house_construction","points":45},{"name":"purchase_visit","points":20},{"name":"visit_time_given","points":15},{"name":"talk_time_ge_60s","points":5}],"total":85,"score":85,"band":"hot"}'::jsonb,
  '[{"at":"2026-12-19T09:00:00.000Z","interaction_id":"synthetic-phase5-browser-1","score":85,"band":"hot","signals":[{"name":"house_construction","points":45},{"name":"purchase_visit","points":20},{"name":"visit_time_given","points":15},{"name":"talk_time_ge_60s","points":5}]},{"at":"2026-12-18T08:00:00.000Z","interaction_id":"synthetic-phase5-browser-history-stale","stale":true,"score":40,"band":"warm","signals":[]},{"at":"2026-12-18T07:00:00.000Z","interaction_id":"synthetic-phase5-browser-history-locked","locked":true,"skipped":true,"would_be_score":30,"would_be_band":"cold"}]'::jsonb,
  true,
  now() - interval '40 minutes',
  now() - interval '2 hours 10 minutes'
);

-- ----------------------------------------------------------------------------
-- Tickets: five synthetic tickets covering Today, board/list, transitions,
-- estimate close and closed outcome/note display
-- ----------------------------------------------------------------------------
insert into public.tickets (
  id, contact_id, source_call_id, type, priority, status, summary, details,
  source, assigned_to, due_at, first_response_at, resolved_at, outcome,
  resolution_note, repeat_count, created_at, updated_at
) values (
  '00000000-0000-4000-8000-000000000511',
  '00000000-0000-4000-8000-000000000501',
  '00000000-0000-4000-8000-000000000502',
  'estimate_request',
  'high',
  'open',
  'Synthetic estimate request ticket',
  '{"customer_name":"Synthetic Phase5 Caller","site_place":"Synthetic Site Vizag","site_in_vizag":"yes","requirements_text":"Synthetic house wiring estimate requirements","estimate_required":"yes"}'::jsonb,
  'post_call',
  null,
  null,
  null,
  null,
  null,
  null,
  0,
  now() - interval '2 hours',
  now() - interval '2 hours'
);

insert into public.tickets (
  id, contact_id, source_call_id, type, priority, status, summary, details,
  source, assigned_to, due_at, first_response_at, resolved_at, outcome,
  resolution_note, repeat_count, created_at, updated_at
) values (
  '00000000-0000-4000-8000-000000000512',
  '00000000-0000-4000-8000-000000000501',
  null,
  'complaint',
  'urgent',
  'in_progress',
  'Synthetic urgent complaint ticket',
  '{"note":"Synthetic urgent complaint detail"}'::jsonb,
  'post_call',
  null,
  null,
  now() - interval '2 hours 50 minutes',
  null,
  null,
  null,
  0,
  now() - interval '3 hours',
  now() - interval '2 hours 50 minutes'
);

insert into public.tickets (
  id, contact_id, source_call_id, type, priority, status, summary, details,
  source, assigned_to, due_at, first_response_at, resolved_at, outcome,
  resolution_note, repeat_count, created_at, updated_at
) values (
  '00000000-0000-4000-8000-000000000513',
  '00000000-0000-4000-8000-000000000501',
  null,
  'product_followup',
  'normal',
  'resolved',
  'Synthetic resolved product follow-up ticket',
  '{}'::jsonb,
  'post_call',
  null,
  null,
  now() - interval '5 hours 30 minutes',
  now() - interval '4 hours',
  null,
  null,
  0,
  now() - interval '6 hours',
  now() - interval '4 hours'
);

insert into public.tickets (
  id, contact_id, source_call_id, type, priority, status, summary, details,
  source, assigned_to, due_at, first_response_at, resolved_at, outcome,
  resolution_note, repeat_count, created_at, updated_at
) values (
  '00000000-0000-4000-8000-000000000514',
  '00000000-0000-4000-8000-000000000501',
  null,
  'estimate_request',
  'high',
  'resolved',
  'Synthetic resolved estimate ticket for close test',
  '{"customer_name":"Synthetic Phase5 Caller","site_place":"Synthetic Site Vizag","site_in_vizag":"yes","requirements_text":"Synthetic estimate close test requirements","estimate_required":"yes"}'::jsonb,
  'post_call',
  null,
  null,
  now() - interval '4 hours 30 minutes',
  now() - interval '2 hours',
  null,
  null,
  0,
  now() - interval '5 hours',
  now() - interval '2 hours'
);

insert into public.tickets (
  id, contact_id, source_call_id, type, priority, status, summary, details,
  source, assigned_to, due_at, first_response_at, resolved_at, outcome,
  resolution_note, repeat_count, created_at, updated_at
) values (
  '00000000-0000-4000-8000-000000000515',
  '00000000-0000-4000-8000-000000000501',
  null,
  'estimate_request',
  'normal',
  'closed',
  'Synthetic closed estimate ticket',
  '{"customer_name":"Synthetic Phase5 Caller","site_place":"Synthetic Site Vizag","site_in_vizag":"yes","requirements_text":"Synthetic closed estimate requirements","estimate_required":"yes"}'::jsonb,
  'post_call',
  null,
  null,
  now() - interval '9 hours',
  now() - interval '8 hours',
  'won',
  'Synthetic resolution note for won estimate',
  0,
  now() - interval '10 hours',
  now() - interval '8 hours'
);

-- ----------------------------------------------------------------------------
-- Calls: three inbound synthetic calls for the same contact
--   ...0502 = negative flagged estimate call (transcript, unanswered question,
--             visit planned, linked ticket ...0511, catalog_version 1)
--   ...0503 = transferred call (transfer_answered null, visit planned)
--   ...0504 = abandoned re-ring started 10 minutes after ...0503
-- Every row sets direction = 'inbound' explicitly (NOT NULL column).
-- ----------------------------------------------------------------------------
insert into public.calls (
  id, interaction_id, direction, contact_id, phone_e164, started_at, ended_at,
  duration_sec, billed_minutes, charge, transcript, variables, intent, outcome,
  sentiment, urgency, language, product_category, brand, series, quantity_text,
  site_in_vizag, estimate_required, quoted_items, visit_branch, visit_time_text,
  unanswered_question, summary, transferred, ticket_id, review_state,
  review_flags, audio_state, catalog_version, starred_for_archive,
  visit_planned, transfer_answered, last_event_at, created_at
) values (
  '00000000-0000-4000-8000-000000000502',
  'synthetic-phase5-browser-1',
  'inbound',
  '00000000-0000-4000-8000-000000000501',
  '+919000000041',
  now() - interval '2 hours',
  now() - interval '1 hour 55 minutes',
  300,
  5,
  25.00,
  '[{"role":"user","en_text":"Synthetic caller asks for a switch estimate and visit","indic_text":"Synthetic Telugu transcript"},{"role":"agent","en_text":"Synthetic agent confirms a Saturday visit"}]'::jsonb,
  '{"synthetic_test_only":true}'::jsonb,
  'house_construction',
  'ticket_created',
  'negative',
  'high',
  'te',
  'switches',
  'SyntheticBrand',
  'SyntheticSeries',
  '20',
  'yes',
  'yes',
  'Synthetic quoted switch 20A',
  'head_office',
  'Saturday 11am',
  'Synthetic unanswered question about bulk switch pricing',
  'Synthetic estimate request with planned visit and unanswered question',
  false,
  '00000000-0000-4000-8000-000000000511',
  'flagged',
  array['negative_sentiment', 'quoted_mismatch'],
  'remote',
  1,
  false,
  true,
  null,
  now() - interval '1 hour 55 minutes',
  now() - interval '2 hours'
);

insert into public.calls (
  id, interaction_id, direction, contact_id, phone_e164, started_at, ended_at,
  duration_sec, billed_minutes, charge, transcript, variables, intent, outcome,
  sentiment, urgency, language, product_category, brand, series, quantity_text,
  site_in_vizag, estimate_required, quoted_items, visit_branch, visit_time_text,
  unanswered_question, summary, transferred, ticket_id, review_state,
  review_flags, audio_state, catalog_version, starred_for_archive,
  visit_planned, transfer_answered, last_event_at, created_at
) values (
  '00000000-0000-4000-8000-000000000503',
  'synthetic-phase5-browser-2',
  'inbound',
  '00000000-0000-4000-8000-000000000501',
  '+919000000041',
  now() - interval '50 minutes',
  now() - interval '45 minutes',
  240,
  4,
  20.00,
  '[{"role":"user","en_text":"Synthetic caller asks to be transferred and plans a visit","indic_text":"Synthetic Telugu transcript"}]'::jsonb,
  '{"synthetic_test_only":true}'::jsonb,
  'price_or_product',
  'transferred',
  'neutral',
  'normal',
  'te',
  'switches',
  'SyntheticBrand',
  'SyntheticSeries',
  '10',
  'yes',
  'no',
  'Synthetic quoted switch 10A',
  'head_office',
  'Saturday 11am',
  null,
  'Synthetic transferred call with planned visit',
  true,
  null,
  'none',
  '{}'::text[],
  'remote',
  1,
  false,
  true,
  null,
  now() - interval '45 minutes',
  now() - interval '50 minutes'
);

insert into public.calls (
  id, interaction_id, direction, contact_id, phone_e164, started_at, ended_at,
  duration_sec, billed_minutes, charge, transcript, variables, intent, outcome,
  sentiment, urgency, language, product_category, brand, series, quantity_text,
  site_in_vizag, estimate_required, quoted_items, visit_branch, visit_time_text,
  unanswered_question, summary, transferred, ticket_id, review_state,
  review_flags, audio_state, catalog_version, starred_for_archive,
  visit_planned, transfer_answered, last_event_at, created_at
) values (
  '00000000-0000-4000-8000-000000000504',
  'synthetic-phase5-browser-3',
  'inbound',
  '00000000-0000-4000-8000-000000000501',
  '+919000000041',
  now() - interval '40 minutes',
  now() - interval '40 minutes' + interval '8 seconds',
  8,
  1,
  5.00,
  '[{"role":"user","en_text":"Synthetic re-ring greeting"}]'::jsonb,
  '{"synthetic_test_only":true}'::jsonb,
  'other',
  'abandoned',
  'neutral',
  'normal',
  'te',
  null,
  null,
  null,
  null,
  null,
  null,
  null,
  null,
  null,
  null,
  'Synthetic abandoned re-ring call 10 minutes after transfer',
  false,
  null,
  'none',
  '{}'::text[],
  'remote',
  1,
  false,
  false,
  null,
  now() - interval '40 minutes' + interval '8 seconds',
  now() - interval '40 minutes'
);

-- ----------------------------------------------------------------------------
-- Contact note, follow-ups, wallet entries, synthetic webhook/tool rows
-- ----------------------------------------------------------------------------
insert into public.contact_notes (contact_id, body, created_by)
values (
  '00000000-0000-4000-8000-000000000501',
  'Synthetic Phase 5 fixture contact note',
  null
);

insert into public.followups (
  id, contact_id, kind, status, mode, phone_e164, requested_text, due_at,
  source_call_id, created_at
) values (
  '00000000-0000-4000-8000-000000000521',
  '00000000-0000-4000-8000-000000000501',
  'callback',
  'scheduled',
  'manual',
  '+919000000041',
  'tomorrow morning',
  now() - interval '10 minutes',
  '00000000-0000-4000-8000-000000000502',
  now() - interval '2 hours'
);

insert into public.followups (
  id, contact_id, kind, status, mode, phone_e164, requested_text, due_at,
  source_call_id, created_at
) values (
  '00000000-0000-4000-8000-000000000522',
  '00000000-0000-4000-8000-000000000501',
  'missed_call',
  'scheduled',
  'manual',
  '+919000000041',
  'Synthetic missed call follow-up',
  null,
  '00000000-0000-4000-8000-000000000504',
  now() - interval '40 minutes'
);

insert into public.wallet_entries (kind, amount, reference, note, call_id, created_at)
values ('topup', 500.00, 'PHASE5-BROWSER-SYNTHETIC', 'Synthetic Phase 5 browser topup', null, now() - interval '1 day');

insert into public.wallet_entries (kind, amount, reference, note, call_id, created_at)
values ('usage', -10.00, 'PHASE5-BROWSER-SYNTHETIC', 'Synthetic Phase 5 browser usage', '00000000-0000-4000-8000-000000000502', now() - interval '1 hour 55 minutes');

insert into public.webhook_events (source, interaction_id, payload, state, signature_ok)
values ('sarvam', 'synthetic-phase5-browser-1', '{"synthetic_test_only":true}'::jsonb, 'processed', true);

insert into public.tool_requests (
  tool, interaction_id, args_digest, args_normalised, request, response, ok
) values (
  'create_ticket',
  'synthetic-phase5-browser-1',
  'synthetic-phase5-fixture-digest',
  '{}'::jsonb,
  '{}'::jsonb,
  '{}'::jsonb,
  true
);

commit;

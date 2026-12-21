-- ============================================================================
-- phase7_browser_fixture.sql
--
-- NOT A MIGRATION. Operator-run synthetic fixture for the Phase 7 manual
-- browser walkthrough. Run manually in Supabase Dashboard -> SQL Editor on the
-- non-production test project only; never add this file to the migration paste
-- order and never run it on production.
--
-- Test-project only and synthetic only: every row below is synthetic test data
-- (fixed synthetic UUIDs 00000000-0000-4000-8000-0000000007xx, synthetic
-- phones +919000000071/+919000000072/+919000000073, synthetic names/values/
-- requested text/note/notification body). No real caller or staff PII, no
-- secrets, and no settings, auth or profile rows are created or modified
-- here.
--
-- Reload rule: if the fixture was already loaded before, run
-- supabase/tests/phase7_browser_cleanup.sql first, then re-run this file.
--
-- Ordering (pinned FK-safe insert order):
--   1. contacts (0701/0702/0703)
--   2. ticket (0731, contact 0701)
--   3. calls (0721/0722/0723, contact 0701)
--   4. followups (0711..0716, satisfying one_open_callback and
--      one_followup_per_call_kind)
--   5. notification (callback_missed, ref_id ...0716)
--
-- Notes:
--   * Contact ...0702 is do_not_call true (manual outbound callback/message/
--     missed_call kinds are rejected; campaign/task paths honour it).
--   * Call ...0722 (transferred true, transfer_answered null) and call ...0723
--     (same contact, started within 30 minutes of the transfer call) let the
--     Today possible-failed-transfer flag show; ...0721 is the source call for
--     follow-ups ...0711 (callback) and ...0714 (missed_call).
--   * Follow-up ...0711 is due in the past with requested_text 'Today 10:30';
--     ...0712 has due_at null, needs_review true and requested_text
--     'No particular time'; ...0714 is a missed_call and ...0716 is a missed
--     callback. These appear on Today and /followups as applicable.
--   * Uniqueness guards: one_open_callback allows only one open scheduled/
--     dialing/needs_review callback per contact - contact ...0701 has only
--     ...0711 (scheduled callback) and contact ...0703 has only ...0712
--     (scheduled callback) while ...0716 is missed (not open). Contact
--     ...0702 has no callback follow-up. one_followup_per_call_kind allows one
--     row per (source_call_id, kind) where source_call_id is not null - call
--     ...0721 has ...0711 callback and ...0714 missed_call with distinct
--     kinds; all other source_call_id values are null.
--   * This fixture does NOT mutate settings (callback_auto_enabled and
--     transfer_enabled stay at their default off values) and does not insert
--     or mutate auth/profiles/users rows. Keep both gates off during the
--     walkthrough and run supabase/tests/phase7_browser_cleanup.sql after it.
--   * single transaction: all inserts commit together or none do; fixed-id
--     inserts use on conflict (id) do nothing so reloads are safe after
--     cleanup.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Synthetic contacts (0701 caller, 0702 do-not-call, 0703 needs-time)
-- ----------------------------------------------------------------------------
insert into public.contacts (id, phone_e164, name, do_not_call) values (
  '00000000-0000-4000-8000-000000000701',
  '+919000000071',
  'Synthetic Phase7 Caller',
  false
)
on conflict (id) do nothing;

insert into public.contacts (id, phone_e164, name, do_not_call) values (
  '00000000-0000-4000-8000-000000000702',
  '+919000000072',
  'Synthetic Phase7 Do Not Call',
  true
)
on conflict (id) do nothing;

insert into public.contacts (id, phone_e164, name, do_not_call) values (
  '00000000-0000-4000-8000-000000000703',
  '+919000000073',
  'Synthetic Phase7 Needs Time',
  false
)
on conflict (id) do nothing;

-- ----------------------------------------------------------------------------
-- 2. Synthetic callback ticket for contact 0701
-- ----------------------------------------------------------------------------
insert into public.tickets (
  id, contact_id, type, status, summary, source
) values (
  '00000000-0000-4000-8000-000000000731',
  '00000000-0000-4000-8000-000000000701',
  'callback',
  'open',
  'Synthetic Phase 7 callback ticket',
  'manual'
)
on conflict (id) do nothing;

-- ----------------------------------------------------------------------------
-- 3. Synthetic calls: inbound source call, transfer call and re-ring call
-- ----------------------------------------------------------------------------
insert into public.calls (
  id, interaction_id, direction, purpose, phone_e164, contact_id,
  started_at, ended_at
) values (
  '00000000-0000-4000-8000-000000000721',
  'synthetic-phase7-inbound-1',
  'inbound',
  'inbound',
  '+919000000071',
  '00000000-0000-4000-8000-000000000701',
  now() - interval '3 hours',
  now() - interval '2 hours 55 minutes'
)
on conflict (id) do nothing;

insert into public.calls (
  id, interaction_id, direction, purpose, phone_e164, contact_id,
  transferred, transfer_answered, started_at, ended_at
) values (
  '00000000-0000-4000-8000-000000000722',
  'synthetic-phase7-transfer-1',
  'inbound',
  'inbound',
  '+919000000071',
  '00000000-0000-4000-8000-000000000701',
  true,
  null,
  now() - interval '2 hours',
  now() - interval '1 hour 55 minutes'
)
on conflict (id) do nothing;

insert into public.calls (
  id, interaction_id, direction, purpose, phone_e164, contact_id,
  started_at, ended_at
) values (
  '00000000-0000-4000-8000-000000000723',
  'synthetic-phase7-rering-1',
  'inbound',
  'inbound',
  '+919000000071',
  '00000000-0000-4000-8000-000000000701',
  now() - interval '90 minutes',
  now() - interval '85 minutes'
)
on conflict (id) do nothing;

-- ----------------------------------------------------------------------------
-- 4. Six synthetic follow-ups (0711..0716) satisfying the unique guards
-- ----------------------------------------------------------------------------
-- 0711: open callback for contact 0701 on source call 0721 (ticket 0731)
insert into public.followups (
  id, kind, status, mode, contact_id, source_call_id, ticket_id, phone_e164,
  due_at, requested_text, needs_review, attempts, note
) values (
  '00000000-0000-4000-8000-000000000711',
  'callback',
  'scheduled',
  'manual',
  '00000000-0000-4000-8000-000000000701',
  '00000000-0000-4000-8000-000000000721',
  '00000000-0000-4000-8000-000000000731',
  '+919000000071',
  now() - interval '10 minutes',
  'Today 10:30',
  false,
  0,
  null
)
on conflict (id) do nothing;

-- 0712: open callback for contact 0703 with no time (needs review)
insert into public.followups (
  id, kind, status, mode, contact_id, source_call_id, ticket_id, phone_e164,
  due_at, requested_text, needs_review, attempts, note
) values (
  '00000000-0000-4000-8000-000000000712',
  'callback',
  'scheduled',
  'manual',
  '00000000-0000-4000-8000-000000000703',
  null,
  null,
  '+919000000073',
  null,
  'No particular time',
  true,
  0,
  null
)
on conflict (id) do nothing;

-- 0713: message follow-up for contact 0701
insert into public.followups (
  id, kind, status, mode, contact_id, source_call_id, ticket_id, phone_e164,
  due_at, requested_text, needs_review, attempts, note
) values (
  '00000000-0000-4000-8000-000000000713',
  'message',
  'scheduled',
  'manual',
  '00000000-0000-4000-8000-000000000701',
  null,
  null,
  '+919000000071',
  null,
  'Synthetic Phase 7 message follow-up',
  false,
  0,
  null
)
on conflict (id) do nothing;

-- 0714: missed_call task for contact 0701 on source call 0721 (different kind
-- from 0711 callback, so one_followup_per_call_kind is satisfied)
insert into public.followups (
  id, kind, status, mode, contact_id, source_call_id, ticket_id, phone_e164,
  due_at, requested_text, needs_review, attempts, note
) values (
  '00000000-0000-4000-8000-000000000714',
  'missed_call',
  'scheduled',
  'manual',
  '00000000-0000-4000-8000-000000000701',
  '00000000-0000-4000-8000-000000000721',
  null,
  '+919000000071',
  null,
  null,
  false,
  0,
  'abandoned call under 10 seconds'
)
on conflict (id) do nothing;

-- 0715: manual follow-up for contact 0701
insert into public.followups (
  id, kind, status, mode, contact_id, source_call_id, ticket_id, phone_e164,
  due_at, requested_text, needs_review, attempts, note
) values (
  '00000000-0000-4000-8000-000000000715',
  'manual',
  'scheduled',
  'manual',
  '00000000-0000-4000-8000-000000000701',
  null,
  null,
  '+919000000071',
  null,
  'Synthetic Phase 7 manual follow-up',
  false,
  0,
  null
)
on conflict (id) do nothing;

-- 0716: missed callback for contact 0703 after 3 attempts (not open, so it
-- does not conflict with 0712 under one_open_callback)
insert into public.followups (
  id, kind, status, mode, contact_id, source_call_id, ticket_id, phone_e164,
  due_at, requested_text, needs_review, attempts, note
) values (
  '00000000-0000-4000-8000-000000000716',
  'callback',
  'missed',
  'manual',
  '00000000-0000-4000-8000-000000000703',
  null,
  null,
  '+919000000073',
  null,
  'Synthetic Phase 7 missed callback',
  false,
  3,
  null
)
on conflict (id) do nothing;

-- ----------------------------------------------------------------------------
-- 5. Synthetic callback_missed notification for fixture follow-up 0716
--    (idempotent on re-run via where not exists; no fixed bigserial id)
-- ----------------------------------------------------------------------------
insert into public.notifications (kind, ref_id, body, sent)
select
  'callback_missed',
  '00000000-0000-4000-8000-000000000716',
  'Synthetic Phase 7 missed notice',
  true
where not exists (
  select 1
  from public.notifications n
  where n.kind = 'callback_missed'
    and n.ref_id = '00000000-0000-4000-8000-000000000716'
    and n.body = 'Synthetic Phase 7 missed notice'
);

commit;

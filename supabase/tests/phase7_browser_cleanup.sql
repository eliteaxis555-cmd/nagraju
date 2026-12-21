-- ============================================================================
-- phase7_browser_cleanup.sql
--
-- NOT A MIGRATION. Operator-run synthetic cleanup for the Phase 7 browser
-- walkthrough fixture. Run manually in Supabase Dashboard -> SQL Editor on the
-- non-production test project only after the walkthrough (and before reloading
-- supabase/tests/phase7_browser_fixture.sql). Never add this file to the
-- migration paste order and never run it on production.
--
-- Test-project only and synthetic only: every delete below is scoped to the
-- fixed fixture markers (UUIDs 00000000-0000-4000-8000-0000000007xx,
-- interaction_id prefix synthetic-phase7-, synthetic phones
-- +919000000071/+919000000072/+919000000073, names like Synthetic Phase7%,
-- ticket summary like Synthetic Phase 7%, notification ref_id ...0716/body
-- 'Synthetic Phase 7 missed notice', and the exact followup/call audit entity
-- conventions below).
--
-- Pinned FK-safe cleanup order:
--   1. fixture notification (kind callback_missed, ref_id ...0716 or marker
--      body);
--   2. fixture calls (0721/0722/0723 or interaction_id like synthetic-phase7-%);
--   3. fixture followups (0711..0716 or source_call_id 0721 or fixture
--      contact_ids 0701/0702/0703);
--   4. fixture ticket_events (ticket_id 0731 or call_id 0721/0722/0723);
--   5. fixture tickets (id 0731 or summary like Synthetic Phase 7%);
--   6. fixture contact_notes (contact_ids 0701/0702/0703);
--   7. fixture contacts (ids 0701/0702/0703, fixture phones or name like
--      Synthetic Phase7%);
--   8. AFTER those source deletes, delete fixture-keyed audit_log rows:
--      entity = 'followup' with entity_id in the fixture followup id texts
--      00000000-0000-4000-8000-000000000711..00000000-0000-4000-8000-000000000716,
--      OR entity = 'call' with entity_id in the fixture call id texts
--      00000000-0000-4000-8000-000000000721..00000000-0000-4000-8000-000000000723.
--      This cleanup NEVER deletes settings audit rows and NEVER predicates on
--      settings audit content - any transfer_settings_update/settings audit rows created during the walkthrough stay as a documented residual.
--   9. Force safety gates off WITHOUT deleting the settings row:
--      update public.settings set transfer_enabled = false,
--      callback_auto_enabled = false where id = 1;
--
-- This cleanup never deletes public.settings, public.profiles or auth rows.
-- It does not clear transfer_number/start/end/days, large_order_rule_confirmed,
-- callback rules or any other settings fields.
--
-- Expected walkthrough residuals (deliberately left by cleanup; record them):
--   * settings callback/transfer fields may remain as edited by the
--     walkthrough except that both enable flags transfer_enabled and
--     callback_auto_enabled are forced false;
--   * settings audit rows (transfer_settings_update and any settings audit
--     rows created during the walkthrough) remain;
--   * fixture followup/call audit rows are deleted;
--   * any walkthrough-created followups or calls for non-fixture contacts
--     remain unless cleaned with the optional targeted cleanup below;
--   * profiles/auth rows are untouched.
--
-- Optional targeted cleanup SQL keyed to recorded ids (operator only, never
-- run blindly; run only after recording the exact ids from the walkthrough):
--   delete from public.followups where id = '<recorded-followup-id>';
--   delete from public.calls where id = '<recorded-call-id>';
--   delete from public.audit_log
--    where entity = 'followup' and entity_id = '<recorded-followup-id>';
--
-- Safe on re-run and safe when rows were already deleted: every delete and the
-- settings safety update are WHERE-scoped and idempotent inside one
-- transaction; no delete runs without a WHERE clause.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Fixture notification
-- ----------------------------------------------------------------------------
delete from public.notifications
 where kind = 'callback_missed'
   and (
     ref_id = '00000000-0000-4000-8000-000000000716'
     or body = 'Synthetic Phase 7 missed notice'
   );

-- ----------------------------------------------------------------------------
-- 2. Fixture calls
-- ----------------------------------------------------------------------------
delete from public.calls
 where id in (
   '00000000-0000-4000-8000-000000000721',
   '00000000-0000-4000-8000-000000000722',
   '00000000-0000-4000-8000-000000000723'
 )
    or interaction_id like 'synthetic-phase7-%';

-- ----------------------------------------------------------------------------
-- 3. Fixture followups (ticket_id FK -> tickets; delete before tickets)
-- ----------------------------------------------------------------------------
delete from public.followups
 where id in (
   '00000000-0000-4000-8000-000000000711',
   '00000000-0000-4000-8000-000000000712',
   '00000000-0000-4000-8000-000000000713',
   '00000000-0000-4000-8000-000000000714',
   '00000000-0000-4000-8000-000000000715',
   '00000000-0000-4000-8000-000000000716'
 )
    or source_call_id = '00000000-0000-4000-8000-000000000721'
    or contact_id in (
      '00000000-0000-4000-8000-000000000701',
      '00000000-0000-4000-8000-000000000702',
      '00000000-0000-4000-8000-000000000703'
    );

-- ----------------------------------------------------------------------------
-- 4. Fixture ticket_events (before tickets)
-- ----------------------------------------------------------------------------
delete from public.ticket_events
 where ticket_id = '00000000-0000-4000-8000-000000000731'
    or call_id in (
      '00000000-0000-4000-8000-000000000721',
      '00000000-0000-4000-8000-000000000722',
      '00000000-0000-4000-8000-000000000723'
    );

-- ----------------------------------------------------------------------------
-- 5. Fixture tickets (contact_id FK -> contacts; delete before contacts)
-- ----------------------------------------------------------------------------
delete from public.tickets
 where id = '00000000-0000-4000-8000-000000000731'
    or summary like 'Synthetic Phase 7%';

-- ----------------------------------------------------------------------------
-- 6. Fixture contact_notes (before contacts)
-- ----------------------------------------------------------------------------
delete from public.contact_notes
 where contact_id in (
   '00000000-0000-4000-8000-000000000701',
   '00000000-0000-4000-8000-000000000702',
   '00000000-0000-4000-8000-000000000703'
 );

-- ----------------------------------------------------------------------------
-- 7. Fixture contacts
-- ----------------------------------------------------------------------------
delete from public.contacts
 where id in (
   '00000000-0000-4000-8000-000000000701',
   '00000000-0000-4000-8000-000000000702',
   '00000000-0000-4000-8000-000000000703'
 )
    or phone_e164 in ('+919000000071', '+919000000072', '+919000000073')
    or name like 'Synthetic Phase7%';

-- ----------------------------------------------------------------------------
-- 8. AFTER the fixture source deletes: delete fixture-keyed audit_log rows.
--    Never delete settings audit rows (they remain as a documented residual)
--    and never predicate on settings audit content.
-- ----------------------------------------------------------------------------
delete from public.audit_log
 where (
   entity = 'followup'
   and entity_id in (
     '00000000-0000-4000-8000-000000000711',
     '00000000-0000-4000-8000-000000000712',
     '00000000-0000-4000-8000-000000000713',
     '00000000-0000-4000-8000-000000000714',
     '00000000-0000-4000-8000-000000000715',
     '00000000-0000-4000-8000-000000000716'
   )
 )
    or (
      entity = 'call'
      and entity_id in (
        '00000000-0000-4000-8000-000000000721',
        '00000000-0000-4000-8000-000000000722',
        '00000000-0000-4000-8000-000000000723'
      )
    );

-- ----------------------------------------------------------------------------
-- 9. Force safety gates off without deleting the settings row
--    (never deletes settings/profiles/auth; does not clear other fields).
-- ----------------------------------------------------------------------------
update public.settings
   set transfer_enabled = false,
       callback_auto_enabled = false
 where id = 1;

commit;

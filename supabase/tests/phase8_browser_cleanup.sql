-- ============================================================================
-- phase8_browser_cleanup.sql
--
-- NOT A MIGRATION. Operator-run synthetic cleanup for the Phase 8 browser
-- walkthrough fixture. Run manually in Supabase Dashboard -> SQL Editor on the
-- non-production test project only after the walkthrough (and before reloading
-- supabase/tests/phase8_browser_fixture.sql). Never add this file to the
-- migration paste order and never run it on production.
--
-- Test-project only and synthetic only: every delete below is scoped to the
-- fixed fixture markers (UUIDs 00000000-0000-4000-8000-0000000008xx,
-- interaction_id prefix synthetic-phase8-, contract summaries/notes/names like
-- Synthetic Phase 8%/Synthetic Phase8%, synthetic phones
-- +919000000081..+919000000084, reference PHASE8-BROWSER-SYNTHETIC, numeric
-- wallet_entries ids 800841..800846 and rate id 8000001).
--
-- Pinned FK-safe cleanup order (every delete has a WHERE clause):
--   1. fixture notifications: ref_id in fixture ids or dedupe_key like
--      'phase8_fixture_%' or body like 'Synthetic Phase 8%';
--   2. fixture wallet_entries: id in (800841..800846) or reference
--      PHASE8-BROWSER-SYNTHETIC or note like 'Synthetic Phase 8%';
--   3. fixture missed-call source rows: followup_id = fixture followup 0811
--      or synthetic source keys (phase8-browser-%, synthetic-phase8-%,
--      phase8-fixture-%);
--   4. fixture followups: id 0811 or source_call_id in fixture calls or
--      contact_id in fixture contacts;
--   5. fixture ticket_events: ticket_id in fixture tickets or call_id in
--      fixture calls;
--   6. fixture calls: id in fixture calls or interaction_id like
--      'synthetic-phase8-%';
--   7. fixture tickets: id in fixture tickets or summary like
--      'Synthetic Phase 8%';
--   8. fixture contact_notes: contact_id in fixture contacts;
--   9. fixture contacts: id in fixture contacts or phone_e164 in fixture
--      phones or name like 'Synthetic Phase8%';
--  10. fixture rate: id 8000001;
--  11. AFTER those source deletes: fixture-keyed audit_log rows where entity
--      in (call, followup, contact, ticket) and entity_id in fixture id texts;
--  12. safe settings reset WITHOUT deleting the settings row:
--      update public.settings set digest_enabled = false, digest_time = null,
--      alert_email = null, alert_whatsapp = null, low_balance_amount = null,
--      negative_grace = null, audio_mode = 'on_demand',
--      purchased_concurrency_limit = null, transcript_retention_days = null,
--      transfer_enabled = false, callback_auto_enabled = false where id = 1;
--
-- Trigger side effect note: inserting fixture tickets 0831/0832 (estimate
-- request) and 0833 (complaint) fires Phase 8 phase8_ticket_alert_trigger,
-- which creates pending ticket_estimate_request/ticket_complaint notification
-- rows keyed to those fixture ticket ids. Step 1 removes them by fixture
-- ref_id. The fixture itself inserts no notification or job_runs rows.
--
-- This cleanup NEVER deletes public.settings, public.profiles or auth rows and
-- never modifies profiles/auth rows. It is safe on re-run and safe when rows
-- were already deleted (every delete and the settings reset are WHERE-scoped
-- and idempotent inside one transaction).
--
-- Expected walkthrough residuals (deliberately left by cleanup; record them):
--   * settings audit rows created during the walkthrough remain;
--   * fixture audit rows are deleted after the fixture source deletes;
--   * walkthrough job_runs / job_dispatches / notifications for non-fixture
--     ids remain (plus optional operator cleanup by recorded ids/windows);
--   * phase8_missed_call_sources rows from a walkthrough synthetic CSV upload
--     whose source_key does not match the synthetic prefixes above remain;
--     record the uploaded source keys and delete them with the optional
--     targeted cleanup below;
--   * optional Storage backup objects in phase8-weekly-backups remain unless
--     the operator removes them;
--   * the Vault secret phase8_cron_secret and cron.job rows remain;
--   * settings fields outside the reset list (e.g. sla_hours,
--     audio_archive_cap_mb) remain as edited;
--   * any walkthrough-created rows for non-fixture contacts remain unless
--     cleaned with the optional targeted cleanup keyed to recorded ids.
--
-- Optional targeted cleanup SQL keyed to recorded ids (operator only, never
-- run blindly; run only after recording the exact ids from the walkthrough):
--   delete from public.wallet_entries where id = <recorded-wallet-entry-id>;
--   delete from public.phase8_missed_call_sources where source_key = '<recorded-source-key>';
--   delete from public.followups where id = '<recorded-followup-id>';
--   delete from public.calls where id = '<recorded-call-id>';
--   delete from public.audit_log
--    where entity = 'followup' and entity_id = '<recorded-followup-id>';
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Fixture notifications (never jobs/outbox fabrication; only fixture keys)
-- ----------------------------------------------------------------------------
delete from public.notifications
 where ref_id in (
   '00000000-0000-4000-8000-000000000801',
   '00000000-0000-4000-8000-000000000802',
   '00000000-0000-4000-8000-000000000803',
   '00000000-0000-4000-8000-000000000804',
   '00000000-0000-4000-8000-000000000811',
   '00000000-0000-4000-8000-000000000821',
   '00000000-0000-4000-8000-000000000822',
   '00000000-0000-4000-8000-000000000823',
   '00000000-0000-4000-8000-000000000824',
   '00000000-0000-4000-8000-000000000825',
   '00000000-0000-4000-8000-000000000826',
   '00000000-0000-4000-8000-000000000827',
   '00000000-0000-4000-8000-000000000828',
   '00000000-0000-4000-8000-000000000831',
   '00000000-0000-4000-8000-000000000832',
   '00000000-0000-4000-8000-000000000833',
   '00000000-0000-4000-8000-000000000834'
 )
    or dedupe_key like 'phase8_fixture_%'
    or body like 'Synthetic Phase 8%';

-- ----------------------------------------------------------------------------
-- 2. Fixture wallet_entries (before calls; numeric ids, never UUIDs)
-- ----------------------------------------------------------------------------
delete from public.wallet_entries
 where id in (800841, 800842, 800843, 800844, 800845, 800846)
    or reference = 'PHASE8-BROWSER-SYNTHETIC'
    or note like 'Synthetic Phase 8%';

-- ----------------------------------------------------------------------------
-- 3. Fixture missed-call source rows (before followups; synthetic keys only)
-- ----------------------------------------------------------------------------
delete from public.phase8_missed_call_sources
 where followup_id = '00000000-0000-4000-8000-000000000811'
    or source_key like 'phase8-browser-%'
    or source_key like 'synthetic-phase8-%'
    or source_key like 'phase8-fixture-%';

-- ----------------------------------------------------------------------------
-- 4. Fixture followups (before tickets/contacts)
-- ----------------------------------------------------------------------------
delete from public.followups
 where id = '00000000-0000-4000-8000-000000000811'
    or source_call_id in (
      '00000000-0000-4000-8000-000000000821',
      '00000000-0000-4000-8000-000000000822',
      '00000000-0000-4000-8000-000000000823',
      '00000000-0000-4000-8000-000000000824',
      '00000000-0000-4000-8000-000000000825',
      '00000000-0000-4000-8000-000000000826',
      '00000000-0000-4000-8000-000000000827',
      '00000000-0000-4000-8000-000000000828'
    )
    or contact_id in (
      '00000000-0000-4000-8000-000000000801',
      '00000000-0000-4000-8000-000000000802',
      '00000000-0000-4000-8000-000000000803',
      '00000000-0000-4000-8000-000000000804'
    );

-- ----------------------------------------------------------------------------
-- 5. Fixture ticket_events (before tickets)
-- ----------------------------------------------------------------------------
delete from public.ticket_events
 where ticket_id in (
   '00000000-0000-4000-8000-000000000831',
   '00000000-0000-4000-8000-000000000832',
   '00000000-0000-4000-8000-000000000833',
   '00000000-0000-4000-8000-000000000834'
 )
    or call_id in (
      '00000000-0000-4000-8000-000000000821',
      '00000000-0000-4000-8000-000000000822',
      '00000000-0000-4000-8000-000000000823',
      '00000000-0000-4000-8000-000000000824',
      '00000000-0000-4000-8000-000000000825',
      '00000000-0000-4000-8000-000000000826',
      '00000000-0000-4000-8000-000000000827',
      '00000000-0000-4000-8000-000000000828'
    );

-- ----------------------------------------------------------------------------
-- 6. Fixture calls (after wallet_entries/ticket_events; before tickets)
-- ----------------------------------------------------------------------------
delete from public.calls
 where id in (
   '00000000-0000-4000-8000-000000000821',
   '00000000-0000-4000-8000-000000000822',
   '00000000-0000-4000-8000-000000000823',
   '00000000-0000-4000-8000-000000000824',
   '00000000-0000-4000-8000-000000000825',
   '00000000-0000-4000-8000-000000000826',
   '00000000-0000-4000-8000-000000000827',
   '00000000-0000-4000-8000-000000000828'
 )
    or interaction_id like 'synthetic-phase8-%';

-- ----------------------------------------------------------------------------
-- 7. Fixture tickets (contact FK -> contacts; delete before contacts)
-- ----------------------------------------------------------------------------
delete from public.tickets
 where id in (
   '00000000-0000-4000-8000-000000000831',
   '00000000-0000-4000-8000-000000000832',
   '00000000-0000-4000-8000-000000000833',
   '00000000-0000-4000-8000-000000000834'
 )
    or summary like 'Synthetic Phase 8%';

-- ----------------------------------------------------------------------------
-- 8. Fixture contact_notes (before contacts)
-- ----------------------------------------------------------------------------
delete from public.contact_notes
 where contact_id in (
   '00000000-0000-4000-8000-000000000801',
   '00000000-0000-4000-8000-000000000802',
   '00000000-0000-4000-8000-000000000803',
   '00000000-0000-4000-8000-000000000804'
 );

-- ----------------------------------------------------------------------------
-- 9. Fixture contacts
-- ----------------------------------------------------------------------------
delete from public.contacts
 where id in (
   '00000000-0000-4000-8000-000000000801',
   '00000000-0000-4000-8000-000000000802',
   '00000000-0000-4000-8000-000000000803',
   '00000000-0000-4000-8000-000000000804'
 )
    or phone_e164 in ('+919000000081', '+919000000082', '+919000000083', '+919000000084')
    or name like 'Synthetic Phase8%';

-- ----------------------------------------------------------------------------
-- 10. Fixture rate
-- ----------------------------------------------------------------------------
delete from public.rates
 where id = 8000001;

-- ----------------------------------------------------------------------------
-- 11. AFTER the fixture source deletes: delete fixture-keyed audit_log rows
--     only (call/followup/contact/ticket entity ids). Settings audit rows stay
--     as a documented residual and this never predicates on settings audit
--     content.
-- ----------------------------------------------------------------------------
delete from public.audit_log
 where entity in ('call', 'followup', 'contact', 'ticket')
   and entity_id in (
     '00000000-0000-4000-8000-000000000801',
     '00000000-0000-4000-8000-000000000802',
     '00000000-0000-4000-8000-000000000803',
     '00000000-0000-4000-8000-000000000804',
     '00000000-0000-4000-8000-000000000811',
     '00000000-0000-4000-8000-000000000821',
     '00000000-0000-4000-8000-000000000822',
     '00000000-0000-4000-8000-000000000823',
     '00000000-0000-4000-8000-000000000824',
     '00000000-0000-4000-8000-000000000825',
     '00000000-0000-4000-8000-000000000826',
     '00000000-0000-4000-8000-000000000827',
     '00000000-0000-4000-8000-000000000828',
     '00000000-0000-4000-8000-000000000831',
     '00000000-0000-4000-8000-000000000832',
     '00000000-0000-4000-8000-000000000833',
     '00000000-0000-4000-8000-000000000834'
   );

-- ----------------------------------------------------------------------------
-- 12. Safe settings reset without deleting the settings row (never deletes
--     settings/profiles/auth; resets only the listed Phase 8 gate fields).
-- ----------------------------------------------------------------------------
update public.settings
   set digest_enabled = false,
       digest_time = null,
       alert_email = null,
       alert_whatsapp = null,
       low_balance_amount = null,
       negative_grace = null,
       audio_mode = 'on_demand',
       purchased_concurrency_limit = null,
       transcript_retention_days = null,
       transfer_enabled = false,
       callback_auto_enabled = false
 where id = 1;

commit;

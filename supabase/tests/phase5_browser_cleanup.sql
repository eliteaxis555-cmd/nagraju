-- ============================================================================
-- phase5_browser_cleanup.sql
--
-- NOT A MIGRATION. Operator-run synthetic cleanup for the Phase 5 browser
-- walkthrough fixture. Run manually in Supabase Dashboard -> SQL Editor on the
-- non-production test project only after the walkthrough (and before reloading
-- supabase/tests/phase5_browser_fixture.sql). Never add this file to the
-- migration paste order and never run it on production.
--
-- Test-project only and synthetic only: every delete is scoped to the fixture
-- markers (fixed UUIDs 00000000-0000-4000-8000-0000000005xx, interaction ids
-- like synthetic-phase5-browser-%, synthetic phone +919000000041, wallet
-- reference PHASE5-BROWSER-SYNTHETIC and the fixture ticket notification ids).
-- No settings, auth or profile rows are touched.
--
-- Safe on re-run and safe when the contact was already erased: DPDP erase
-- deletes the contact/calls/notes/follow-ups and nulls wallet_entries.call_id,
-- but the fixed ticket ids remain anonymised and both wallet rows still match
-- reference = 'PHASE5-BROWSER-SYNTHETIC'. Deletes run in FK-safe order inside
-- one transaction, and every delete has a WHERE clause.
-- ============================================================================

begin;

-- Manager notifications referencing fixture ticket ids (text ref_id)
delete from public.notifications
 where ref_id in (
   '00000000-0000-4000-8000-000000000511',
   '00000000-0000-4000-8000-000000000512',
   '00000000-0000-4000-8000-000000000513',
   '00000000-0000-4000-8000-000000000514',
   '00000000-0000-4000-8000-000000000515'
 );

-- Ticket events for fixture tickets or fixture calls
delete from public.ticket_events
 where ticket_id in (
   '00000000-0000-4000-8000-000000000511',
   '00000000-0000-4000-8000-000000000512',
   '00000000-0000-4000-8000-000000000513',
   '00000000-0000-4000-8000-000000000514',
   '00000000-0000-4000-8000-000000000515'
 )
    or call_id in (
   '00000000-0000-4000-8000-000000000502',
   '00000000-0000-4000-8000-000000000503',
   '00000000-0000-4000-8000-000000000504'
 );

-- Wallet rows: both topup and usage carry the fixture reference, so the usage
-- row is still removed even after an erase nulls call_id.
delete from public.wallet_entries
 where reference = 'PHASE5-BROWSER-SYNTHETIC'
    or call_id in (
   '00000000-0000-4000-8000-000000000502',
   '00000000-0000-4000-8000-000000000503',
   '00000000-0000-4000-8000-000000000504'
 );

-- Raw synthetic Sarvam webhook rows for fixture interactions
delete from public.webhook_events
 where source = 'sarvam'
   and interaction_id like 'synthetic-phase5-browser-%';

-- Raw synthetic tool request rows for fixture interactions
delete from public.tool_requests
 where interaction_id like 'synthetic-phase5-browser-%';

-- Fixture contact notes
delete from public.contact_notes
 where contact_id = '00000000-0000-4000-8000-000000000501';

-- Fixture calls (before tickets/contacts because calls references both)
delete from public.calls
 where id in (
   '00000000-0000-4000-8000-000000000502',
   '00000000-0000-4000-8000-000000000503',
   '00000000-0000-4000-8000-000000000504'
 )
    or interaction_id like 'synthetic-phase5-browser-%';

-- Fixture follow-ups (contact, fixture call links or fixed follow-up ids)
delete from public.followups
 where id in (
   '00000000-0000-4000-8000-000000000521',
   '00000000-0000-4000-8000-000000000522'
 )
    or contact_id = '00000000-0000-4000-8000-000000000501'
    or source_call_id in (
   '00000000-0000-4000-8000-000000000502',
   '00000000-0000-4000-8000-000000000503',
   '00000000-0000-4000-8000-000000000504'
 )
    or done_call_id in (
   '00000000-0000-4000-8000-000000000502',
   '00000000-0000-4000-8000-000000000503',
   '00000000-0000-4000-8000-000000000504'
 );

-- Fixture tickets (including any anonymised by a DPDP erase)
delete from public.tickets
 where id in (
   '00000000-0000-4000-8000-000000000511',
   '00000000-0000-4000-8000-000000000512',
   '00000000-0000-4000-8000-000000000513',
   '00000000-0000-4000-8000-000000000514',
   '00000000-0000-4000-8000-000000000515'
 );

-- Fixture contact by fixed id or synthetic phone
delete from public.contacts
 where id = '00000000-0000-4000-8000-000000000501'
    or phone_e164 = '+919000000041';

-- Audit rows recorded against fixture contacts, calls or tickets during the walkthrough
delete from public.audit_log
 where entity_id in (
   '00000000-0000-4000-8000-000000000501',
   '00000000-0000-4000-8000-000000000502',
   '00000000-0000-4000-8000-000000000503',
   '00000000-0000-4000-8000-000000000504',
   '00000000-0000-4000-8000-000000000511',
   '00000000-0000-4000-8000-000000000512',
   '00000000-0000-4000-8000-000000000513',
   '00000000-0000-4000-8000-000000000514',
   '00000000-0000-4000-8000-000000000515'
 );

commit;

-- ============================================================================
-- phase6_browser_cleanup.sql
--
-- NOT A MIGRATION. Operator-run synthetic cleanup for the Phase 6 browser
-- walkthrough fixture. Run manually in Supabase Dashboard -> SQL Editor on the
-- non-production test project only after the walkthrough (and before reloading
-- supabase/tests/phase6_browser_fixture.sql). Never add this file to the
-- migration paste order and never run it on production or any project with
-- real business hours.
--
-- Test-project only and synthetic only: every delete below is scoped to the
-- fixed fixture markers (UUIDs 00000000-0000-4000-8000-0000000006xx, code
-- phase6_fixture, synthetic phones +919000000062/+919000000063, holiday
-- 2099-12-31, brands like Synthetic%, staff names like Synthetic Phase6%, and
-- the exact 014/009 audit/catalog entity conventions below).
--
-- Ordering (important):
--   1. Delete the fixture source rows first, FK-safe and marker-scoped. Those
--      source DELETE statements themselves fire the 009/014 DELETE triggers,
--      which emit new fixture audit_log/catalog_changes rows and bump
--      settings.catalog_version.
--   2. AFTER the source deletes, delete the fixture trigger-emitted audit and
--      catalog rows using the exact 014/009 entity conventions: audit_log
--      entity = 'branches' with entity_id = fixture branch id text,
--      entity = 'business_hours' with entity_id = day_of_week text '0'..'6',
--      entity = 'holidays' with entity_id = '2099-12-31', and fixture-keyed
--      staff_update rows entity = 'staff_directory' with entity_id in the
--      fixture staff ids 00000000-0000-4000-8000-000000000611/612 (so
--      staff_update audit rows written by walkthrough edits are cleaned, not
--      left as residuals); catalog_changes item_id in the four fixture
--      catalog ids (or before/after brand like 'Synthetic%').
--   3. This cleanup never deletes public.settings, public.profiles or auth
--      rows and never decrements settings.catalog_version. It DOES delete the
--      fixture-keyed audit_log/catalog_changes rows in step 2.
--
-- business_hours note: the fixture seeds all seven days 0..6 and the test
-- project starts with zero seeded hours; the walkthrough edits only fixture
-- days. The business_hours delete removes days 0..6, so NEVER run this cleanup on production or a project with real business hours.
--
-- Expected walkthrough residuals (deliberately left by cleanup; record them):
--   * settings.catalog_version / published_catalog_version and deployment_*
--     fields remain advanced (cleanup does not decrement catalog_version);
--   * knowledge_publications rows created by the Publish walkthrough remain;
--   * agents/agent_versions rows created by record_applied remain;
--   * the synthetic user auth/profile created by the Users & roles walkthrough
--     remains (deactivate only; cleanup never deletes auth/profiles rows);
--   * any synthetic ticket or other walkthrough data rows remain.
--
-- Optional targeted cleanup SQL keyed to recorded ids (operator only, never
-- run blindly; run only after recording the exact ids):
--   delete from public.knowledge_publications
--    where id = <recorded-publication-id>;
--   delete from public.agent_versions
--    where agent_id in (
--      select id from public.agents where sarvam_app_id = '<recorded-app-id>'
--    )
--      and app_version = <recorded-agent-version>;
--   delete from public.agents a
--    where a.sarvam_app_id = '<recorded-app-id>'
--      and not exists (
--        select 1 from public.agent_versions av where av.agent_id = a.id
--      );
--   delete from public.audit_log
--    where action in (
--      'knowledge_publish', 'agent_version_recorded', 'knowledge_staging_tested'
--    )
--      and entity = 'knowledge_publications'
--      and entity_id = '<recorded-publication-id-as-text>';
--
-- Safe on re-run and safe when rows were already deleted: every statement is a
-- WHERE-scoped idempotent delete inside one transaction.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Fixture source rows first (these deletes fire the 009/014 DELETE
--    triggers and emit new fixture audit/catalog rows).
-- ----------------------------------------------------------------------------
delete from public.staff_directory
 where id in (
   '00000000-0000-4000-8000-000000000611',
   '00000000-0000-4000-8000-000000000612'
 )
    or phone_e164 in ('+919000000062', '+919000000063')
    or name like 'Synthetic Phase6%';

-- Fixture seeds all seven days on the test project and the project starts with
-- zero seeded hours; never run this cleanup on production or a real-hours
-- project.
delete from public.business_hours
 where day_of_week between 0 and 6;

delete from public.holidays
 where day = '2099-12-31'
    or name like 'Synthetic Phase 6%';

delete from public.branches
 where id = '00000000-0000-4000-8000-000000000601'
    or code = 'phase6_fixture';

delete from public.catalog_items
 where id in (
   '00000000-0000-4000-8000-000000000602',
   '00000000-0000-4000-8000-000000000603',
   '00000000-0000-4000-8000-000000000604',
   '00000000-0000-4000-8000-000000000605'
 )
    or brand like 'Synthetic%';

-- ----------------------------------------------------------------------------
-- 2. AFTER the source deletes: remove fixture trigger-emitted audit and
--    catalog rows using the exact 014/009 entity conventions. Fixture-keyed
--    staff_update rows (entity = 'staff_directory', entity_id = fixture staff
--    id text, written by save_staff_member) are cleaned here too so the
--    walkthrough leaves no staff audit residuals. Deletions stay marker-scoped
--    and never touch settings/profiles/auth rows.
-- ----------------------------------------------------------------------------
delete from public.audit_log
 where (entity = 'branches' and entity_id = '00000000-0000-4000-8000-000000000601')
    or (entity = 'business_hours' and entity_id in ('0', '1', '2', '3', '4', '5', '6'))
    or (entity = 'holidays' and entity_id = '2099-12-31')
    or (entity = 'staff_directory' and entity_id in ('00000000-0000-4000-8000-000000000611', '00000000-0000-4000-8000-000000000612'));

delete from public.catalog_changes
 where item_id in (
   '00000000-0000-4000-8000-000000000602',
   '00000000-0000-4000-8000-000000000603',
   '00000000-0000-4000-8000-000000000604',
   '00000000-0000-4000-8000-000000000605'
 )
    or before->>'brand' like 'Synthetic%'
    or after->>'brand' like 'Synthetic%';

commit;

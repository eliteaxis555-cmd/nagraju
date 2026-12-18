-- ============================================================================
-- 009_catalog_audit_triggers.sql
-- Phase 1 - Day-0 Setup, Secure Schema & Seed Foundation
-- Paste order: 9 (last - run after 008_seed.sql)
--
-- Purpose: satisfy technical plan section 5 - "Every price or branch change
-- is written to catalog_changes or audit_log and raises
-- settings.catalog_version."
--
-- Creates two AFTER INSERT/UPDATE/DELETE row triggers:
--   * public.catalog_items -> public.log_catalog_item_change(), which writes
--     public.catalog_changes (item_id, before, after, changed_by = auth.uid())
--     and bumps public.settings.catalog_version by 1;
--   * public.branches -> public.log_branch_change(), which writes
--     public.audit_log (user_id = auth.uid(), action = branch_insert /
--     branch_update / branch_delete, entity = 'branches', entity_id,
--     before, after) and bumps public.settings.catalog_version by 1.
--
-- Data sync for databases seeded before this fix: the Finolex wires row
-- carries "Gold recommended, Silver on request" in its notes, so its
-- recommended / on_request flags are synced to true. Only that row is
-- touched.
--
-- ORDERING (important for a clean audit baseline): any catalog audit trigger
-- left by a previous paste is dropped before the Finolex UPDATE, and the
-- catalog trigger is (re)created after the UPDATE. On a fresh paste the
-- trigger does not exist yet; on a re-paste dropping it first stops the sync
-- UPDATE from firing a spurious catalog_changes row or bumping
-- catalog_version. Existing seeded rows are therefore never re-logged by this
-- file.
--
-- Re-runnable (D-02): functions use CREATE OR REPLACE FUNCTION, triggers are
-- dropped IF EXISTS before CREATE TRIGGER, and the Finolex sync UPDATE is
-- naturally idempotent (it only sets the two flags on the one Finolex row).
-- Trigger functions are SECURITY DEFINER with a pinned empty search_path and
-- direct EXECUTE is revoked from public/anon/authenticated (trigger execution
-- still works for the invoking user).
--
-- Expected result: "Success. No rows returned." on a fresh project and on a
-- re-paste. After pasting 009, every branch or catalog edit is audited and
-- bumps settings.catalog_version; the Finolex sync itself is not logged.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Keep the seeded Finolex row's flags aligned with its notes ("Gold
-- recommended, Silver on request"). Runs before the catalog audit trigger
-- below so the sync is not written to catalog_changes and does not bump
-- settings.catalog_version.
-- Drop any catalog trigger left by a previous paste first (re-paste safety).
-- ----------------------------------------------------------------------------
drop trigger if exists catalog_items_audit_change on public.catalog_items;

update public.catalog_items
set recommended = true,
    on_request = true
where category = 'wires'
  and brand = 'Finolex'
  and series is null;

-- ----------------------------------------------------------------------------
-- log_catalog_item_change()
-- ----------------------------------------------------------------------------
create or replace function public.log_catalog_item_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.catalog_changes (item_id, before, after, changed_by)
    values (new.id, null, to_jsonb(new), auth.uid());
  elsif tg_op = 'UPDATE' then
    insert into public.catalog_changes (item_id, before, after, changed_by)
    values (new.id, to_jsonb(old), to_jsonb(new), auth.uid());
  elsif tg_op = 'DELETE' then
    insert into public.catalog_changes (item_id, before, after, changed_by)
    values (old.id, to_jsonb(old), null, auth.uid());
  end if;

  update public.settings
  set catalog_version = catalog_version + 1
  where id = 1;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

revoke all on function public.log_catalog_item_change() from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- log_branch_change()
-- ----------------------------------------------------------------------------
create or replace function public.log_branch_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.audit_log (user_id, action, entity, entity_id, before, after)
    values (auth.uid(), 'branch_insert', 'branches', new.id::text, null, to_jsonb(new));
  elsif tg_op = 'UPDATE' then
    insert into public.audit_log (user_id, action, entity, entity_id, before, after)
    values (auth.uid(), 'branch_update', 'branches', new.id::text, to_jsonb(old), to_jsonb(new));
  elsif tg_op = 'DELETE' then
    insert into public.audit_log (user_id, action, entity, entity_id, before, after)
    values (auth.uid(), 'branch_delete', 'branches', old.id::text, to_jsonb(old), null);
  end if;

  update public.settings
  set catalog_version = catalog_version + 1
  where id = 1;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

revoke all on function public.log_branch_change() from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- Triggers
-- ----------------------------------------------------------------------------
drop trigger if exists catalog_items_audit_change on public.catalog_items;
create trigger catalog_items_audit_change
  after insert or update or delete on public.catalog_items
  for each row execute function public.log_catalog_item_change();

drop trigger if exists branches_audit_change on public.branches;
create trigger branches_audit_change
  after insert or update or delete on public.branches
  for each row execute function public.log_branch_change();

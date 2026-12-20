-- ============================================================================
-- 014_editors_knowledge_release.sql
-- Phase 6 - Editors, Knowledge Publish & Guarded Release
-- Paste order: 14 (run after 013_dashboard_operations.sql; frozen 001-012 and
-- 013 are unchanged - no earlier migration is edited)
--
-- NEW migration after frozen 001-013. Defines the Phase 6 database surface
-- consumed by the editor, publish, settings, user and guarded-release Edge
-- Functions and UI screens (KNOW-01, KNOW-02, KNOW-03, KNOW-04, UI-07,
-- UI-08, UI-09, UI-10, UI-13, OPS-01, OPS-02):
--
--   1. Settings deployment/verification columns (add column if not exists):
--      deployment_status text, deployment_app_version int,
--      deployment_synced_at timestamptz, active_version_patch_verified
--      boolean not null default false.
--      active_version_patch_verified is a PROCEDURAL operator gate ONLY: the
--      operator sets it true only after Phase 2 staging evidence, and the safe
--      default stays pause -> update -> resume. Frozen 006 grants
--      authenticated managers/admins UPDATE on the settings row (and its
--      columns) via PostgREST, so Phase 6 cannot and does not add DB-level
--      column protection for this flag; a future column-level restriction or
--      guard trigger is out of Phase 6 scope. Never treat this flag as
--      DB-enforced.
--
--   2. public.knowledge_publications - publication history (confirmed-only
--      knowledge block generated in Phase 6 Edge Functions) with select-only
--      manager/admin RLS and no authenticated write grants. The id sequence is
--      revoked from public/anon/authenticated and granted to service_role.
--
--   3. Actor-aware audit/version triggers:
--        - public.audit_actor_id() returns coalesce(auth.uid(), app.actor_id)
--          so SECURITY DEFINER RPCs attribute trigger rows to the verified
--          profile (service_role requests set app.actor_id transaction-locally).
--        - public.log_catalog_item_change() and public.log_branch_change()
--          are replaced additively (same catalog_changes/audit_log shape and
--          settings.catalog_version increment as 009) using audit_actor_id().
--          Entity conventions pinned: branches entity='branches',
--          entity_id=id::text; catalog_changes.item_id=catalog id.
--        - public.log_business_hours_change() and
--          public.log_holiday_change() write audit_log actions
--          business_hours_insert|update|delete /
--          holiday_insert|update|delete and bump catalog_version. Pinned
--          conventions: entity='business_hours', entity_id=day_of_week::text;
--          entity='holidays', entity_id=to_char(day,'YYYY-MM-DD').
--      Trigger functions are revoked from public/anon/authenticated.
--
--   4. Catalog, import, knowledge publish/apply/staging RPCs (SECURITY DEFINER,
--      pinned search_path = '', service_role-only execute):
--      save_catalog_item, import_catalog_items, publish_knowledge_block,
--      record_knowledge_applied, mark_knowledge_staging_tested.
--      Catalog writes store server-managed updated_at = pg_catalog.now() and
--      updated_by = verified actor (both outside the client allowlist and
--      excluded from no-op comparison). Audit rows store ids/counts/field names
--      only - never knowledge text, previews, notes, emails, names or phones.
--
--   5. Remaining editor/settings/user/release RPCs (same SECURITY DEFINER,
--      pinned search_path = '', service_role-only execute and actor check via
--      require_dashboard_actor):
--      save_branch (server-managed updated_at only; branches has no updated_by
--      column), save_business_hours, save_holidays, save_staff_member,
--      update_settings (strict allowlist incl. scoring merge, callback
--      completeness, band ordering; rejects empty patch and disallowed keys
--      such as transfer_enabled/start_hook_mode/ticket_tool_mode/versions/
--      deployment fields), update_agent_modes, save_user_profile (admin only,
--      self_change_forbidden and last_admin_required guards) and
--      apply_deployment_step (append-only deployment audit rows and settings
--      deployment_* status/version/sync updates only on succeeded steps;
--      active_version_patch_verified is never written).
--      No remaining table (business_hours, holidays, staff_directory,
--      settings, agents, agent_versions) has updated_at/updated_by columns,
--      so those RPCs never set them; no updated_at/updated_by columns are
--      added by this migration.
--
-- No new tables are created beyond knowledge_publications. No new pg_cron
-- schedules are created (Phase 8 owns scheduled jobs) and no cron schedule
-- statement appears here. No provider cost or margin columns are added. No
-- earlier migration is edited; existing table RLS/grants on other tables are
-- unchanged (only the knowledge_publications policy/grants and settings
-- columns are added).
--
-- Security (T-6-01..T-6-04): every RPC and trigger function is SECURITY
-- DEFINER with pinned search_path = '' and schema-qualified references.
-- Actors are validated in-database through public.require_dashboard_actor
-- (013 helper; admin/manager for Phase 6 RPCs, admin only for
-- save_user_profile) - never from client-supplied role claims. EXECUTE is
-- revoked from public, anon and authenticated for every function; the RPCs
-- and audit_actor_id are granted only to service_role and trigger functions
-- are not user-executable.
--
-- Re-runnable: ADD COLUMN IF NOT EXISTS, CREATE TABLE IF NOT EXISTS,
-- CREATE INDEX IF NOT EXISTS, CREATE OR REPLACE FUNCTION, DROP TRIGGER IF
-- EXISTS / CREATE TRIGGER, DROP POLICY IF EXISTS / CREATE POLICY and
-- REVOKE/GRANT are idempotent.
--
-- Expected result: "Success. No rows returned" on a fresh project. Re-running
-- the file also succeeds (NOTICEs only).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Step 1: settings deployment / verification columns
-- ----------------------------------------------------------------------------
alter table public.settings add column if not exists deployment_status text;
alter table public.settings add column if not exists deployment_app_version int;
alter table public.settings add column if not exists deployment_synced_at timestamptz;
alter table public.settings add column if not exists active_version_patch_verified boolean not null default false;

-- active_version_patch_verified stays default false. It is a procedural
-- operator gate only (set true by operator SQL only after Phase 2 staging
-- evidence). Frozen 006 lets authenticated managers/admins update the settings
-- row via PostgREST, so Phase 6 does not claim or add DB-level protection for
-- this column; the safe default remains pause -> update -> resume.

-- ----------------------------------------------------------------------------
-- Step 2: knowledge_publications (publication history, manager-only read RLS)
-- ----------------------------------------------------------------------------
create table if not exists public.knowledge_publications (
  id bigserial primary key,
  catalog_version int not null,
  knowledge_text text not null,
  preview text not null,
  included jsonb not null default '[]',
  excluded jsonb not null default '[]',
  warnings jsonb not null default '[]',
  created_by uuid references public.profiles (id),
  created_at timestamptz default now(),
  apply_method text check (apply_method in ('paste', 'mcp')),
  applied_app_id text,
  applied_agent_version int,
  applied_by uuid references public.profiles (id),
  applied_at timestamptz,
  staging_tested_at timestamptz,
  staging_tested_by uuid references public.profiles (id),
  staging_tested_note text,
  note text
);

create index if not exists knowledge_publications_catalog_idx
  on public.knowledge_publications (catalog_version, created_at desc);

alter table public.knowledge_publications enable row level security;

revoke all on table public.knowledge_publications from public, anon, authenticated;
grant select on table public.knowledge_publications to authenticated;

drop policy if exists knowledge_publications_select_managers on public.knowledge_publications;
create policy knowledge_publications_select_managers on public.knowledge_publications
  for select to authenticated
  using (public.is_active_user() and public.current_profile_role() in ('admin', 'manager'));

revoke all on sequence public.knowledge_publications_id_seq from public, anon, authenticated;
grant usage, select on sequence public.knowledge_publications_id_seq to service_role;

-- ----------------------------------------------------------------------------
-- Step 3: actor-aware audit helper and audit/version trigger functions
-- audit_actor_id() prefers auth.uid() (direct PostgREST writes) and falls back
-- to the transaction-local app.actor_id set by SECURITY DEFINER RPCs.
-- ----------------------------------------------------------------------------
create or replace function public.audit_actor_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    auth.uid(),
    nullif(pg_catalog.current_setting('app.actor_id', true), '')::uuid
  );
$$;

revoke all on function public.audit_actor_id() from public, anon, authenticated;
grant execute on function public.audit_actor_id() to service_role;

-- log_catalog_item_change(): additive replacement of 009 shape; changed_by
-- now comes from audit_actor_id() so Edge RPC writes attribute the verified
-- profile. Writes catalog_changes (item_id = catalog item id) and bumps
-- settings.catalog_version by 1.
create or replace function public.log_catalog_item_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.catalog_changes (item_id, before, after, changed_by)
    values (new.id, null, to_jsonb(new), public.audit_actor_id());
  elsif tg_op = 'UPDATE' then
    insert into public.catalog_changes (item_id, before, after, changed_by)
    values (new.id, to_jsonb(old), to_jsonb(new), public.audit_actor_id());
  elsif tg_op = 'DELETE' then
    insert into public.catalog_changes (item_id, before, after, changed_by)
    values (old.id, to_jsonb(old), null, public.audit_actor_id());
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

-- log_branch_change(): additive replacement of 009 shape; user_id comes from
-- audit_actor_id(). Keeps entity='branches', entity_id=id::text and bumps
-- settings.catalog_version by 1.
create or replace function public.log_branch_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.audit_log (user_id, action, entity, entity_id, before, after)
    values (public.audit_actor_id(), 'branch_insert', 'branches', new.id::text, null, to_jsonb(new));
  elsif tg_op = 'UPDATE' then
    insert into public.audit_log (user_id, action, entity, entity_id, before, after)
    values (public.audit_actor_id(), 'branch_update', 'branches', new.id::text, to_jsonb(old), to_jsonb(new));
  elsif tg_op = 'DELETE' then
    insert into public.audit_log (user_id, action, entity, entity_id, before, after)
    values (public.audit_actor_id(), 'branch_delete', 'branches', old.id::text, to_jsonb(old), null);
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

-- log_business_hours_change(): audits business_hours_insert/update/delete with
-- entity='business_hours', entity_id=day_of_week::text (before/after), and
-- bumps settings.catalog_version by 1.
create or replace function public.log_business_hours_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_action text;
begin
  if tg_op = 'INSERT' then
    v_action := 'business_hours_insert';
  elsif tg_op = 'UPDATE' then
    v_action := 'business_hours_update';
  else
    v_action := 'business_hours_delete';
  end if;

  if tg_op = 'INSERT' then
    insert into public.audit_log (user_id, action, entity, entity_id, before, after)
    values (public.audit_actor_id(), v_action, 'business_hours', new.day_of_week::text, null, to_jsonb(new));
  elsif tg_op = 'UPDATE' then
    insert into public.audit_log (user_id, action, entity, entity_id, before, after)
    values (public.audit_actor_id(), v_action, 'business_hours', new.day_of_week::text, to_jsonb(old), to_jsonb(new));
  elsif tg_op = 'DELETE' then
    insert into public.audit_log (user_id, action, entity, entity_id, before, after)
    values (public.audit_actor_id(), v_action, 'business_hours', old.day_of_week::text, to_jsonb(old), null);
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

revoke all on function public.log_business_hours_change() from public, anon, authenticated;

-- log_holiday_change(): audits holiday_insert/update/delete with
-- entity='holidays', entity_id=to_char(day,'YYYY-MM-DD'), and bumps
-- settings.catalog_version by 1.
create or replace function public.log_holiday_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_action text;
begin
  if tg_op = 'INSERT' then
    v_action := 'holiday_insert';
  elsif tg_op = 'UPDATE' then
    v_action := 'holiday_update';
  else
    v_action := 'holiday_delete';
  end if;

  if tg_op = 'INSERT' then
    insert into public.audit_log (user_id, action, entity, entity_id, before, after)
    values (public.audit_actor_id(), v_action, 'holidays', to_char(new.day, 'YYYY-MM-DD'), null, to_jsonb(new));
  elsif tg_op = 'UPDATE' then
    insert into public.audit_log (user_id, action, entity, entity_id, before, after)
    values (public.audit_actor_id(), v_action, 'holidays', to_char(new.day, 'YYYY-MM-DD'), to_jsonb(old), to_jsonb(new));
  elsif tg_op = 'DELETE' then
    insert into public.audit_log (user_id, action, entity, entity_id, before, after)
    values (public.audit_actor_id(), v_action, 'holidays', to_char(old.day, 'YYYY-MM-DD'), to_jsonb(old), null);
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

revoke all on function public.log_holiday_change() from public, anon, authenticated;

-- Triggers: drop IF EXISTS then recreate (idempotent re-run).
drop trigger if exists catalog_items_audit_change on public.catalog_items;
create trigger catalog_items_audit_change
  after insert or update or delete on public.catalog_items
  for each row execute function public.log_catalog_item_change();

drop trigger if exists branches_audit_change on public.branches;
create trigger branches_audit_change
  after insert or update or delete on public.branches
  for each row execute function public.log_branch_change();

drop trigger if exists business_hours_audit_change on public.business_hours;
create trigger business_hours_audit_change
  after insert or update or delete on public.business_hours
  for each row execute function public.log_business_hours_change();

drop trigger if exists holidays_audit_change on public.holidays;
create trigger holidays_audit_change
  after insert or update or delete on public.holidays
  for each row execute function public.log_holiday_change();

-- ----------------------------------------------------------------------------
-- Step 4: save_catalog_item(p_actor uuid, p_item_id uuid, p_item jsonb)
-- Admin/manager catalog item create/update (UI-07). Allowlisted keys only:
-- category, brand, series, price, price_unit, price_approx, pack_sizes,
-- recommended, on_request, notes, needs_confirmation, active. updated_at and
-- updated_by are server-managed and outside the client allowlist. No-op
-- repeats return changed=false with no UPDATE, catalog_changes row or
-- catalog_version bump. Existing 014 trigger attributes catalog_changes to
-- the verified actor and bumps catalog_version on real changes.
-- ----------------------------------------------------------------------------
create or replace function public.save_catalog_item(p_actor uuid, p_item_id uuid, p_item jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor public.profiles%rowtype;
  v_key text;
  v_elem jsonb;
  v_item text;
  v_arr text[];
  v_has_category boolean := false;
  v_category text;
  v_has_brand boolean := false;
  v_brand text;
  v_has_series boolean := false;
  v_series text;
  v_has_price boolean := false;
  v_price numeric;
  v_has_price_unit boolean := false;
  v_price_unit text;
  v_has_price_approx boolean := false;
  v_price_approx boolean;
  v_has_pack_sizes boolean := false;
  v_pack_sizes text[];
  v_has_recommended boolean := false;
  v_recommended boolean;
  v_has_on_request boolean := false;
  v_on_request boolean;
  v_has_notes boolean := false;
  v_notes text;
  v_has_needs_confirmation boolean := false;
  v_needs_confirmation boolean;
  v_has_active boolean := false;
  v_active boolean;
  v_old public.catalog_items%rowtype;
  v_row public.catalog_items%rowtype;
  v_changed boolean;
  v_result_changed boolean;
begin
  v_actor := public.require_dashboard_actor(p_actor, array['admin', 'manager']);
  perform pg_catalog.set_config('app.actor_id', v_actor.id::text, true);

  if p_item is null or jsonb_typeof(p_item) <> 'object' then
    raise exception 'invalid_payload';
  end if;

  for v_key in
    select k
      from jsonb_object_keys(p_item) as t(k)
  loop
    if v_key not in (
      'category', 'brand', 'series', 'price', 'price_unit', 'price_approx',
      'pack_sizes', 'recommended', 'on_request', 'notes',
      'needs_confirmation', 'active'
    ) then
      raise exception 'invalid_payload';
    end if;
  end loop;

  if p_item ? 'category' then
    if jsonb_typeof(p_item -> 'category') <> 'string' then
      raise exception 'invalid_payload';
    end if;
    v_category := lower(btrim(p_item ->> 'category'));
    if v_category not in (
      'wires', 'switches', 'lighting', 'sanitary_plumbing',
      'fans_appliances', 'jaguar', 'other'
    ) then
      raise exception 'invalid_payload';
    end if;
    v_has_category := true;
  end if;

  if p_item ? 'brand' then
    if jsonb_typeof(p_item -> 'brand') <> 'string' then
      raise exception 'invalid_payload';
    end if;
    v_brand := nullif(btrim(p_item ->> 'brand'), '');
    if v_brand is null or length(v_brand) > 200 then
      raise exception 'invalid_payload';
    end if;
    v_has_brand := true;
  end if;

  if p_item ? 'series' then
    if jsonb_typeof(p_item -> 'series') = 'null' then
      v_series := null;
    elsif jsonb_typeof(p_item -> 'series') = 'string' then
      v_series := nullif(btrim(p_item ->> 'series'), '');
      if v_series is not null and length(v_series) > 200 then
        raise exception 'invalid_payload';
      end if;
    else
      raise exception 'invalid_payload';
    end if;
    v_has_series := true;
  end if;

  if p_item ? 'price' then
    if jsonb_typeof(p_item -> 'price') = 'null' then
      v_price := null;
    elsif jsonb_typeof(p_item -> 'price') = 'number' then
      v_price := (p_item ->> 'price')::numeric;
      if v_price < 0 or v_price > 9999999 then
        raise exception 'invalid_payload';
      end if;
    else
      raise exception 'invalid_payload';
    end if;
    v_has_price := true;
  end if;

  if p_item ? 'price_unit' then
    if jsonb_typeof(p_item -> 'price_unit') = 'null' then
      v_price_unit := null;
    elsif jsonb_typeof(p_item -> 'price_unit') = 'string' then
      v_price_unit := nullif(btrim(p_item ->> 'price_unit'), '');
      if v_price_unit is not null and length(v_price_unit) > 40 then
        raise exception 'invalid_payload';
      end if;
    else
      raise exception 'invalid_payload';
    end if;
    v_has_price_unit := true;
  end if;

  if p_item ? 'price_approx' then
    if jsonb_typeof(p_item -> 'price_approx') <> 'boolean' then
      raise exception 'invalid_payload';
    end if;
    v_price_approx := (p_item ->> 'price_approx')::boolean;
    v_has_price_approx := true;
  end if;

  if p_item ? 'pack_sizes' then
    if jsonb_typeof(p_item -> 'pack_sizes') = 'null' then
      v_pack_sizes := null;
    elsif jsonb_typeof(p_item -> 'pack_sizes') = 'array' then
      v_arr := '{}'::text[];
      for v_elem in
        select elem
          from jsonb_array_elements(p_item -> 'pack_sizes') as t(elem)
      loop
        if jsonb_typeof(v_elem) <> 'string' then
          raise exception 'invalid_payload';
        end if;
        v_item := btrim(v_elem #>> '{}');
        if v_item <> '' then
          if length(v_item) > 20 then
            raise exception 'invalid_payload';
          end if;
          if not (v_item = any (v_arr)) then
            v_arr := array_append(v_arr, v_item);
            if cardinality(v_arr) > 20 then
              raise exception 'invalid_payload';
            end if;
          end if;
        end if;
      end loop;
      v_pack_sizes := v_arr;
    else
      raise exception 'invalid_payload';
    end if;
    v_has_pack_sizes := true;
  end if;

  if p_item ? 'recommended' then
    if jsonb_typeof(p_item -> 'recommended') <> 'boolean' then
      raise exception 'invalid_payload';
    end if;
    v_recommended := (p_item ->> 'recommended')::boolean;
    v_has_recommended := true;
  end if;

  if p_item ? 'on_request' then
    if jsonb_typeof(p_item -> 'on_request') <> 'boolean' then
      raise exception 'invalid_payload';
    end if;
    v_on_request := (p_item ->> 'on_request')::boolean;
    v_has_on_request := true;
  end if;

  if p_item ? 'notes' then
    if jsonb_typeof(p_item -> 'notes') = 'null' then
      v_notes := null;
    elsif jsonb_typeof(p_item -> 'notes') = 'string' then
      v_notes := nullif(btrim(p_item ->> 'notes'), '');
      if v_notes is not null and length(v_notes) > 1000 then
        raise exception 'invalid_payload';
      end if;
    else
      raise exception 'invalid_payload';
    end if;
    v_has_notes := true;
  end if;

  if p_item ? 'needs_confirmation' then
    if jsonb_typeof(p_item -> 'needs_confirmation') <> 'boolean' then
      raise exception 'invalid_payload';
    end if;
    v_needs_confirmation := (p_item ->> 'needs_confirmation')::boolean;
    v_has_needs_confirmation := true;
  end if;

  if p_item ? 'active' then
    if jsonb_typeof(p_item -> 'active') <> 'boolean' then
      raise exception 'invalid_payload';
    end if;
    v_active := (p_item ->> 'active')::boolean;
    v_has_active := true;
  end if;

  if p_item_id is null then
    if not v_has_category or not v_has_brand then
      raise exception 'invalid_payload';
    end if;

    insert into public.catalog_items (
      category, brand, series, price, price_unit, price_approx,
      pack_sizes, recommended, on_request, notes, needs_confirmation,
      active, updated_by, updated_at
    )
    values (
      v_category,
      v_brand,
      case when v_has_series then v_series else null end,
      case when v_has_price then v_price else null end,
      case when v_has_price_unit then v_price_unit else null end,
      case when v_has_price_approx then v_price_approx else false end,
      case when v_has_pack_sizes then v_pack_sizes else null end,
      case when v_has_recommended then v_recommended else false end,
      case when v_has_on_request then v_on_request else false end,
      case when v_has_notes then v_notes else null end,
      case when v_has_needs_confirmation then v_needs_confirmation else true end,
      case when v_has_active then v_active else true end,
      v_actor.id,
      pg_catalog.now()
    )
    returning * into v_row;

    v_result_changed := true;
  else
    select *
      into v_old
      from public.catalog_items ci
     where ci.id = p_item_id
       for update;

    if not found then
      raise exception 'item_not_found' using errcode = 'P0002';
    end if;

    v_changed :=
      (v_has_category and v_category is distinct from v_old.category)
      or (v_has_brand and v_brand is distinct from v_old.brand)
      or (v_has_series and v_series is distinct from v_old.series)
      or (v_has_price and v_price is distinct from v_old.price)
      or (v_has_price_unit and v_price_unit is distinct from v_old.price_unit)
      or (v_has_price_approx and v_price_approx is distinct from v_old.price_approx)
      or (v_has_pack_sizes and v_pack_sizes is distinct from v_old.pack_sizes)
      or (v_has_recommended and v_recommended is distinct from v_old.recommended)
      or (v_has_on_request and v_on_request is distinct from v_old.on_request)
      or (v_has_notes and v_notes is distinct from v_old.notes)
      or (v_has_needs_confirmation and v_needs_confirmation is distinct from v_old.needs_confirmation)
      or (v_has_active and v_active is distinct from v_old.active);

    if not v_changed then
      v_row := v_old;
      v_result_changed := false;
    else
      update public.catalog_items ci
         set category = case when v_has_category then v_category else ci.category end,
             brand = case when v_has_brand then v_brand else ci.brand end,
             series = case when v_has_series then v_series else ci.series end,
             price = case when v_has_price then v_price else ci.price end,
             price_unit = case when v_has_price_unit then v_price_unit else ci.price_unit end,
             price_approx = case when v_has_price_approx then v_price_approx else ci.price_approx end,
             pack_sizes = case when v_has_pack_sizes then v_pack_sizes else ci.pack_sizes end,
             recommended = case when v_has_recommended then v_recommended else ci.recommended end,
             on_request = case when v_has_on_request then v_on_request else ci.on_request end,
             notes = case when v_has_notes then v_notes else ci.notes end,
             needs_confirmation = case when v_has_needs_confirmation then v_needs_confirmation else ci.needs_confirmation end,
             active = case when v_has_active then v_active else ci.active end,
             updated_by = v_actor.id,
             updated_at = pg_catalog.now()
       where ci.id = p_item_id
      returning * into v_row;

      v_result_changed := true;
    end if;
  end if;

  return jsonb_build_object(
    'ok', true,
    'changed', v_result_changed,
    'item', jsonb_build_object(
      'id', v_row.id,
      'category', v_row.category,
      'brand', v_row.brand,
      'series', v_row.series,
      'price', v_row.price,
      'price_unit', v_row.price_unit,
      'price_approx', coalesce(v_row.price_approx, false),
      'pack_sizes', to_jsonb(v_row.pack_sizes),
      'recommended', coalesce(v_row.recommended, false),
      'on_request', coalesce(v_row.on_request, false),
      'notes', v_row.notes,
      'needs_confirmation', coalesce(v_row.needs_confirmation, true),
      'active', coalesce(v_row.active, true),
      'updated_at', v_row.updated_at,
      'updated_by', v_row.updated_by
    )
  );
end;
$$;

revoke all on function public.save_catalog_item(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.save_catalog_item(uuid, uuid, jsonb) to service_role;

-- ----------------------------------------------------------------------------
-- import_catalog_items(p_actor uuid, p_items jsonb) -> jsonb
-- Admin/manager atomic bulk import (UI-07). Array of 1..500 objects validated
-- with the save_catalog_item rules before any DML (any invalid row raises
-- invalid_import and applies nothing). Defaults needs_confirmation=true,
-- active=true, price_approx=false, recommended=false, on_request=false.
-- Upserts by NULL-safe (category, brand, series), updates only changed rows,
-- leaves unchanged rows untouched and writes server-managed updated_at /
-- updated_by outside the allowlist.
-- ----------------------------------------------------------------------------
create or replace function public.import_catalog_items(p_actor uuid, p_items jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor public.profiles%rowtype;
  v_key text;
  v_elem jsonb;
  v_ps jsonb;
  v_item text;
  v_arr text[];
  v_rows int;
  v_norm jsonb := '[]'::jsonb;
  v_category text;
  v_brand text;
  v_series text;
  v_price numeric;
  v_price_unit text;
  v_price_approx boolean;
  v_pack_sizes text[];
  v_recommended boolean;
  v_on_request boolean;
  v_notes text;
  v_needs_confirmation boolean;
  v_active boolean;
  v_existing public.catalog_items%rowtype;
  v_inserted int := 0;
  v_updated int := 0;
  v_unchanged int := 0;
begin
  v_actor := public.require_dashboard_actor(p_actor, array['admin', 'manager']);
  perform pg_catalog.set_config('app.actor_id', v_actor.id::text, true);

  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'invalid_import';
  end if;
  v_rows := jsonb_array_length(p_items);
  if v_rows < 1 or v_rows > 500 then
    raise exception 'invalid_import';
  end if;

  -- Validate every row before any DML so a bad row applies nothing.
  for v_elem in
    select elem
      from jsonb_array_elements(p_items) as t(elem)
  loop
    if jsonb_typeof(v_elem) <> 'object' then
      raise exception 'invalid_import';
    end if;

    for v_key in
      select k
        from jsonb_object_keys(v_elem) as t(k)
    loop
      if v_key not in (
        'category', 'brand', 'series', 'price', 'price_unit', 'price_approx',
        'pack_sizes', 'recommended', 'on_request', 'notes',
        'needs_confirmation', 'active'
      ) then
        raise exception 'invalid_import';
      end if;
    end loop;

    v_category := null;
    v_brand := null;
    v_series := null;
    v_price := null;
    v_price_unit := null;
    v_price_approx := false;
    v_pack_sizes := null;
    v_recommended := false;
    v_on_request := false;
    v_notes := null;
    v_needs_confirmation := true;
    v_active := true;

    if not (v_elem ? 'category') or jsonb_typeof(v_elem -> 'category') <> 'string' then
      raise exception 'invalid_import';
    end if;
    v_category := lower(btrim(v_elem ->> 'category'));
    if v_category not in (
      'wires', 'switches', 'lighting', 'sanitary_plumbing',
      'fans_appliances', 'jaguar', 'other'
    ) then
      raise exception 'invalid_import';
    end if;

    if not (v_elem ? 'brand') or jsonb_typeof(v_elem -> 'brand') <> 'string' then
      raise exception 'invalid_import';
    end if;
    v_brand := nullif(btrim(v_elem ->> 'brand'), '');
    if v_brand is null or length(v_brand) > 200 then
      raise exception 'invalid_import';
    end if;

    if v_elem ? 'series' then
      if jsonb_typeof(v_elem -> 'series') = 'null' then
        v_series := null;
      elsif jsonb_typeof(v_elem -> 'series') = 'string' then
        v_series := nullif(btrim(v_elem ->> 'series'), '');
        if v_series is not null and length(v_series) > 200 then
          raise exception 'invalid_import';
        end if;
      else
        raise exception 'invalid_import';
      end if;
    end if;

    if v_elem ? 'price' then
      if jsonb_typeof(v_elem -> 'price') = 'null' then
        v_price := null;
      elsif jsonb_typeof(v_elem -> 'price') = 'number' then
        v_price := (v_elem ->> 'price')::numeric;
        if v_price < 0 or v_price > 9999999 then
          raise exception 'invalid_import';
        end if;
      else
        raise exception 'invalid_import';
      end if;
    end if;

    if v_elem ? 'price_unit' then
      if jsonb_typeof(v_elem -> 'price_unit') = 'null' then
        v_price_unit := null;
      elsif jsonb_typeof(v_elem -> 'price_unit') = 'string' then
        v_price_unit := nullif(btrim(v_elem ->> 'price_unit'), '');
        if v_price_unit is not null and length(v_price_unit) > 40 then
          raise exception 'invalid_import';
        end if;
      else
        raise exception 'invalid_import';
      end if;
    end if;

    if v_elem ? 'price_approx' then
      if jsonb_typeof(v_elem -> 'price_approx') <> 'boolean' then
        raise exception 'invalid_import';
      end if;
      v_price_approx := (v_elem ->> 'price_approx')::boolean;
    end if;

    if v_elem ? 'pack_sizes' then
      if jsonb_typeof(v_elem -> 'pack_sizes') = 'null' then
        v_pack_sizes := null;
      elsif jsonb_typeof(v_elem -> 'pack_sizes') = 'array' then
        v_arr := '{}'::text[];
        for v_ps in
          select elem
            from jsonb_array_elements(v_elem -> 'pack_sizes') as t(elem)
        loop
          if jsonb_typeof(v_ps) <> 'string' then
            raise exception 'invalid_import';
          end if;
          v_item := btrim(v_ps #>> '{}');
          if v_item <> '' then
            if length(v_item) > 20 then
              raise exception 'invalid_import';
            end if;
            if not (v_item = any (v_arr)) then
              v_arr := array_append(v_arr, v_item);
              if cardinality(v_arr) > 20 then
                raise exception 'invalid_import';
              end if;
            end if;
          end if;
        end loop;
        v_pack_sizes := v_arr;
      else
        raise exception 'invalid_import';
      end if;
    end if;

    if v_elem ? 'recommended' then
      if jsonb_typeof(v_elem -> 'recommended') <> 'boolean' then
        raise exception 'invalid_import';
      end if;
      v_recommended := (v_elem ->> 'recommended')::boolean;
    end if;

    if v_elem ? 'on_request' then
      if jsonb_typeof(v_elem -> 'on_request') <> 'boolean' then
        raise exception 'invalid_import';
      end if;
      v_on_request := (v_elem ->> 'on_request')::boolean;
    end if;

    if v_elem ? 'notes' then
      if jsonb_typeof(v_elem -> 'notes') = 'null' then
        v_notes := null;
      elsif jsonb_typeof(v_elem -> 'notes') = 'string' then
        v_notes := nullif(btrim(v_elem ->> 'notes'), '');
        if v_notes is not null and length(v_notes) > 1000 then
          raise exception 'invalid_import';
        end if;
      else
        raise exception 'invalid_import';
      end if;
    end if;

    if v_elem ? 'needs_confirmation' then
      if jsonb_typeof(v_elem -> 'needs_confirmation') <> 'boolean' then
        raise exception 'invalid_import';
      end if;
      v_needs_confirmation := (v_elem ->> 'needs_confirmation')::boolean;
    end if;

    if v_elem ? 'active' then
      if jsonb_typeof(v_elem -> 'active') <> 'boolean' then
        raise exception 'invalid_import';
      end if;
      v_active := (v_elem ->> 'active')::boolean;
    end if;

    v_norm := v_norm || jsonb_build_array(jsonb_build_object(
      'category', v_category,
      'brand', v_brand,
      'series', v_series,
      'price', v_price,
      'price_unit', v_price_unit,
      'price_approx', v_price_approx,
      'pack_sizes', case when v_pack_sizes is null then null else to_jsonb(v_pack_sizes) end,
      'recommended', v_recommended,
      'on_request', v_on_request,
      'notes', v_notes,
      'needs_confirmation', v_needs_confirmation,
      'active', v_active
    ));
  end loop;

  -- Apply validated rows: upsert by NULL-safe (category, brand, series).
  for v_elem in
    select elem
      from jsonb_array_elements(v_norm) as t(elem)
  loop
    v_category := v_elem ->> 'category';
    v_brand := v_elem ->> 'brand';
    v_series := case when jsonb_typeof(v_elem -> 'series') = 'null' then null else v_elem ->> 'series' end;
    v_price := case when jsonb_typeof(v_elem -> 'price') = 'null' then null else (v_elem ->> 'price')::numeric end;
    v_price_unit := case when jsonb_typeof(v_elem -> 'price_unit') = 'null' then null else v_elem ->> 'price_unit' end;
    v_price_approx := (v_elem ->> 'price_approx')::boolean;
    if jsonb_typeof(v_elem -> 'pack_sizes') = 'array' then
      select coalesce(array_agg(x order by ord), '{}'::text[])
        into v_pack_sizes
        from jsonb_array_elements_text(v_elem -> 'pack_sizes') with ordinality as t(x, ord);
    else
      v_pack_sizes := null;
    end if;
    v_recommended := (v_elem ->> 'recommended')::boolean;
    v_on_request := (v_elem ->> 'on_request')::boolean;
    v_notes := case when jsonb_typeof(v_elem -> 'notes') = 'null' then null else v_elem ->> 'notes' end;
    v_needs_confirmation := (v_elem ->> 'needs_confirmation')::boolean;
    v_active := (v_elem ->> 'active')::boolean;

    select *
      into v_existing
      from public.catalog_items ci
     where ci.category is not distinct from v_category
       and ci.brand is not distinct from v_brand
       and ci.series is not distinct from v_series
     order by ci.id
     limit 1
       for update;

    if not found then
      insert into public.catalog_items (
        category, brand, series, price, price_unit, price_approx,
        pack_sizes, recommended, on_request, notes, needs_confirmation,
        active, updated_by, updated_at
      )
      values (
        v_category, v_brand, v_series, v_price, v_price_unit, v_price_approx,
        v_pack_sizes, v_recommended, v_on_request, v_notes, v_needs_confirmation,
        v_active, v_actor.id, pg_catalog.now()
      );
      v_inserted := v_inserted + 1;
    else
      if v_existing.price is not distinct from v_price
         and v_existing.price_unit is not distinct from v_price_unit
         and v_existing.price_approx is not distinct from v_price_approx
         and v_existing.pack_sizes is not distinct from v_pack_sizes
         and v_existing.recommended is not distinct from v_recommended
         and v_existing.on_request is not distinct from v_on_request
         and v_existing.notes is not distinct from v_notes
         and v_existing.needs_confirmation is not distinct from v_needs_confirmation
         and v_existing.active is not distinct from v_active then
        v_unchanged := v_unchanged + 1;
      else
        update public.catalog_items ci
           set price = v_price,
               price_unit = v_price_unit,
               price_approx = v_price_approx,
               pack_sizes = v_pack_sizes,
               recommended = v_recommended,
               on_request = v_on_request,
               notes = v_notes,
               needs_confirmation = v_needs_confirmation,
               active = v_active,
               updated_by = v_actor.id,
               updated_at = pg_catalog.now()
         where ci.id = v_existing.id;
        v_updated := v_updated + 1;
      end if;
    end if;
  end loop;

  return jsonb_build_object(
    'ok', true,
    'processed', v_rows,
    'inserted', v_inserted,
    'updated', v_updated,
    'unchanged', v_unchanged
  );
end;
$$;

revoke all on function public.import_catalog_items(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.import_catalog_items(uuid, jsonb) to service_role;

-- ----------------------------------------------------------------------------
-- publish_knowledge_block(p_actor uuid, p_catalog_version int,
--   p_knowledge_text text, p_preview text, p_included jsonb, p_excluded jsonb,
--   p_warnings jsonb, p_note text) -> jsonb
-- Admin/manager publish record (KNOW-02, KNOW-03). Requires the exact current
-- settings.catalog_version (else stale_catalog_version). Idempotent when the
-- latest publication already has the same catalog_version and identical
-- knowledge_text (ensures published_catalog_version and returns changed=false
-- with no duplicate row/audit). On insert, sets published_catalog_version and
-- audits knowledge_publish with entity='knowledge_publications',
-- entity_id=publication.id::text and counts/ids only (never text/preview/note).
-- ----------------------------------------------------------------------------
create or replace function public.publish_knowledge_block(
  p_actor uuid,
  p_catalog_version int,
  p_knowledge_text text,
  p_preview text,
  p_included jsonb,
  p_excluded jsonb,
  p_warnings jsonb,
  p_note text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor public.profiles%rowtype;
  v_settings public.settings%rowtype;
  v_latest public.knowledge_publications%rowtype;
  v_pub public.knowledge_publications%rowtype;
  v_note text;
begin
  v_actor := public.require_dashboard_actor(p_actor, array['admin', 'manager']);
  perform pg_catalog.set_config('app.actor_id', v_actor.id::text, true);

  if p_knowledge_text is null or length(btrim(p_knowledge_text)) = 0 then
    raise exception 'invalid_payload';
  end if;
  if p_preview is null or length(btrim(p_preview)) = 0 then
    raise exception 'invalid_payload';
  end if;
  if p_included is null or jsonb_typeof(p_included) <> 'array' then
    raise exception 'invalid_payload';
  end if;
  if p_excluded is null or jsonb_typeof(p_excluded) <> 'array' then
    raise exception 'invalid_payload';
  end if;
  if p_warnings is null or jsonb_typeof(p_warnings) <> 'array' then
    raise exception 'invalid_payload';
  end if;
  v_note := nullif(btrim(coalesce(p_note, '')), '');
  if v_note is not null and length(v_note) > 500 then
    raise exception 'invalid_payload';
  end if;

  select *
    into v_settings
    from public.settings s
   where s.id = 1
     for update;

  if not found then
    raise exception 'stale_catalog_version';
  end if;
  if p_catalog_version is null or p_catalog_version <> v_settings.catalog_version then
    raise exception 'stale_catalog_version';
  end if;

  select *
    into v_latest
    from public.knowledge_publications kp
   order by kp.id desc
   limit 1;

  if found
     and v_latest.catalog_version = p_catalog_version
     and v_latest.knowledge_text = p_knowledge_text then
    if v_settings.published_catalog_version is distinct from p_catalog_version then
      update public.settings s
         set published_catalog_version = p_catalog_version
       where s.id = 1;
    end if;
    return jsonb_build_object(
      'ok', true,
      'changed', false,
      'publication', jsonb_build_object(
        'id', v_latest.id,
        'catalog_version', v_latest.catalog_version,
        'created_at', v_latest.created_at,
        'apply_method', v_latest.apply_method,
        'applied_app_id', v_latest.applied_app_id,
        'applied_agent_version', v_latest.applied_agent_version,
        'applied_at', v_latest.applied_at,
        'staging_tested_at', v_latest.staging_tested_at,
        'staging_tested_note', v_latest.staging_tested_note,
        'note', v_latest.note
      )
    );
  end if;

  insert into public.knowledge_publications (
    catalog_version, knowledge_text, preview, included, excluded, warnings,
    created_by, note
  )
  values (
    p_catalog_version, p_knowledge_text, p_preview, p_included, p_excluded,
    p_warnings, v_actor.id, v_note
  )
  returning * into v_pub;

  update public.settings s
     set published_catalog_version = p_catalog_version
   where s.id = 1;

  insert into public.audit_log (user_id, action, entity, entity_id, before, after)
  values (
    p_actor,
    'knowledge_publish',
    'knowledge_publications',
    v_pub.id::text,
    null,
    jsonb_build_object(
      'publication_id', v_pub.id,
      'catalog_version', v_pub.catalog_version,
      'included_count', coalesce(jsonb_array_length(v_pub.included), 0),
      'excluded_count', coalesce(jsonb_array_length(v_pub.excluded), 0),
      'warnings_count', coalesce(jsonb_array_length(v_pub.warnings), 0)
    )
  );

  return jsonb_build_object(
    'ok', true,
    'changed', true,
    'publication', jsonb_build_object(
      'id', v_pub.id,
      'catalog_version', v_pub.catalog_version,
      'created_at', v_pub.created_at,
      'apply_method', v_pub.apply_method,
      'applied_app_id', v_pub.applied_app_id,
      'applied_agent_version', v_pub.applied_agent_version,
      'applied_at', v_pub.applied_at,
      'staging_tested_at', v_pub.staging_tested_at,
      'staging_tested_note', v_pub.staging_tested_note,
      'note', v_pub.note
    )
  );
end;
$$;

revoke all on function public.publish_knowledge_block(uuid, int, text, text, jsonb, jsonb, jsonb, text) from public, anon, authenticated;
grant execute on function public.publish_knowledge_block(uuid, int, text, text, jsonb, jsonb, jsonb, text) to service_role;

-- ----------------------------------------------------------------------------
-- record_knowledge_applied(p_actor uuid, p_publication_id bigint,
--   p_app_id text, p_agent_version int, p_apply_method text, p_note text)
--   -> jsonb
-- Admin/manager manual-assisted apply record (KNOW-03). Requires an existing
-- publication. Upserts agents by sarvam_app_id (app_version reported integer)
-- and agent_versions (agent_id, app_version, catalog_version=publication
-- catalog_version, hook_mode=settings.start_hook_mode, note, changed_by) on
-- conflict updating catalog_version/hook_mode/note. Updates publication
-- applied_* fields and audits agent_version_recorded with entity=
-- 'knowledge_publications', entity_id=publication id text and ids/versions/
-- method only. Unchanged repeat returns changed=false with no audit.
-- ----------------------------------------------------------------------------
create or replace function public.record_knowledge_applied(
  p_actor uuid,
  p_publication_id bigint,
  p_app_id text,
  p_agent_version int,
  p_apply_method text,
  p_note text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor public.profiles%rowtype;
  v_pub public.knowledge_publications%rowtype;
  v_app_id text;
  v_method text;
  v_note text;
  v_hook_mode text;
  v_agent_id uuid;
begin
  v_actor := public.require_dashboard_actor(p_actor, array['admin', 'manager']);
  perform pg_catalog.set_config('app.actor_id', v_actor.id::text, true);

  v_app_id := nullif(btrim(coalesce(p_app_id, '')), '');
  if v_app_id is null or length(v_app_id) > 200 then
    raise exception 'invalid_payload';
  end if;
  if p_agent_version is null or p_agent_version <= 0 then
    raise exception 'invalid_payload';
  end if;
  v_method := lower(btrim(coalesce(p_apply_method, '')));
  if v_method not in ('paste', 'mcp') then
    raise exception 'invalid_payload';
  end if;
  v_note := nullif(btrim(coalesce(p_note, '')), '');
  if v_note is not null and length(v_note) > 500 then
    raise exception 'invalid_payload';
  end if;

  select *
    into v_pub
    from public.knowledge_publications kp
   where kp.id = p_publication_id
     for update;

  if not found then
    raise exception 'publication_not_found' using errcode = 'P0002';
  end if;

  insert into public.agents (sarvam_app_id, app_version)
  values (v_app_id, p_agent_version)
  on conflict (sarvam_app_id) do update
    set app_version = excluded.app_version
  returning id into v_agent_id;

  select s.start_hook_mode
    into v_hook_mode
    from public.settings s
   where s.id = 1;

  insert into public.agent_versions (
    agent_id, app_version, catalog_version, hook_mode, note, changed_by
  )
  values (
    v_agent_id, p_agent_version, v_pub.catalog_version, v_hook_mode, v_note, v_actor.id
  )
  on conflict (agent_id, app_version) do update
    set catalog_version = excluded.catalog_version,
        hook_mode = excluded.hook_mode,
        note = excluded.note;

  if v_pub.applied_app_id is not distinct from v_app_id
     and v_pub.applied_agent_version is not distinct from p_agent_version
     and v_pub.apply_method is not distinct from v_method
     and v_pub.note is not distinct from v_note then
    return jsonb_build_object(
      'ok', true,
      'changed', false,
      'publication_id', v_pub.id,
      'agent_id', v_agent_id,
      'app_version', p_agent_version
    );
  end if;

  update public.knowledge_publications kp
     set applied_app_id = v_app_id,
         applied_agent_version = p_agent_version,
         applied_by = v_actor.id,
         applied_at = pg_catalog.now(),
         apply_method = v_method,
         note = v_note
   where kp.id = p_publication_id
  returning * into v_pub;

  insert into public.audit_log (user_id, action, entity, entity_id, before, after)
  values (
    p_actor,
    'agent_version_recorded',
    'knowledge_publications',
    p_publication_id::text,
    null,
    jsonb_build_object(
      'publication_id', v_pub.id,
      'agent_id', v_agent_id,
      'app_id', v_app_id,
      'app_version', p_agent_version,
      'catalog_version', v_pub.catalog_version,
      'apply_method', v_method
    )
  );

  return jsonb_build_object(
    'ok', true,
    'changed', true,
    'publication_id', v_pub.id,
    'agent_id', v_agent_id,
    'app_version', p_agent_version
  );
end;
$$;

revoke all on function public.record_knowledge_applied(uuid, bigint, text, int, text, text) from public, anon, authenticated;
grant execute on function public.record_knowledge_applied(uuid, bigint, text, int, text, text) to service_role;

-- ----------------------------------------------------------------------------
-- mark_knowledge_staging_tested(p_actor uuid, p_publication_id bigint,
--   p_note text) -> jsonb
-- Admin/manager staging verification record (OPS-02). Publication must exist
-- and carry an applied_agent_version (else invalid_payload). Records
-- staging_tested_at = pg_catalog.now(), staging_tested_by = actor, note and
-- audits knowledge_staging_tested with entity='knowledge_publications',
-- entity_id=publication id text and publication/app/catalog ids only. When
-- staging is already recorded with the identical note (null equals null) it
-- returns {ok:true, changed:false, publication_id, staging_tested_at}
-- preserving the existing staging_tested_at with no UPDATE and no audit row.
-- ----------------------------------------------------------------------------
create or replace function public.mark_knowledge_staging_tested(p_actor uuid, p_publication_id bigint, p_note text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor public.profiles%rowtype;
  v_pub public.knowledge_publications%rowtype;
  v_note text;
begin
  v_actor := public.require_dashboard_actor(p_actor, array['admin', 'manager']);
  perform pg_catalog.set_config('app.actor_id', v_actor.id::text, true);

  v_note := nullif(btrim(coalesce(p_note, '')), '');
  if v_note is not null and length(v_note) > 500 then
    raise exception 'invalid_payload';
  end if;

  select *
    into v_pub
    from public.knowledge_publications kp
   where kp.id = p_publication_id
     for update;

  if not found then
    raise exception 'publication_not_found' using errcode = 'P0002';
  end if;
  if v_pub.applied_agent_version is null then
    raise exception 'invalid_payload';
  end if;

  if v_pub.staging_tested_at is not null
     and v_pub.staging_tested_note is not distinct from v_note then
    return jsonb_build_object(
      'ok', true,
      'changed', false,
      'publication_id', v_pub.id,
      'staging_tested_at', v_pub.staging_tested_at
    );
  end if;

  update public.knowledge_publications kp
     set staging_tested_at = pg_catalog.now(),
         staging_tested_by = v_actor.id,
         staging_tested_note = v_note
   where kp.id = p_publication_id
  returning * into v_pub;

  insert into public.audit_log (user_id, action, entity, entity_id, before, after)
  values (
    p_actor,
    'knowledge_staging_tested',
    'knowledge_publications',
    p_publication_id::text,
    null,
    jsonb_build_object(
      'publication_id', v_pub.id,
      'app_id', v_pub.applied_app_id,
      'catalog_version', v_pub.catalog_version
    )
  );

  return jsonb_build_object(
    'ok', true,
    'changed', true,
    'publication_id', v_pub.id,
    'staging_tested_at', v_pub.staging_tested_at
  );
end;
$$;

revoke all on function public.mark_knowledge_staging_tested(uuid, bigint, text) from public, anon, authenticated;
grant execute on function public.mark_knowledge_staging_tested(uuid, bigint, text) to service_role;

-- ----------------------------------------------------------------------------
-- save_branch(p_actor uuid, p_branch_id uuid, p_branch jsonb) -> jsonb
-- Admin/manager branch create/update (UI-08). Create requires a unique code
-- slug (1..40, lower-case letters/digits/underscore/hyphen) and name; update
-- keeps code immutable. Allowlisted keys: code, name, sells, phone_e164,
-- address, landmark, hours (null or trimmed string <=500 stored as a JSONB
-- string), is_head_office, needs_confirmation, active, sort (-1000..1000).
-- updated_at is server-managed (pg_catalog.now()) and outside the allowlist;
-- frozen 003 branches has NO updated_by column. No-op repeats return
-- changed=false with no UPDATE and no trigger/audit/version bump. Existing
-- 014 branch trigger audits entity='branches' (entity_id=id::text) and bumps
-- settings.catalog_version.
-- ----------------------------------------------------------------------------
create or replace function public.save_branch(p_actor uuid, p_branch_id uuid, p_branch jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor public.profiles%rowtype;
  v_key text;
  v_elem jsonb;
  v_item text;
  v_arr text[];
  v_has_code boolean := false;
  v_code text;
  v_has_name boolean := false;
  v_name text;
  v_has_sells boolean := false;
  v_sells text[];
  v_has_phone boolean := false;
  v_phone text;
  v_has_address boolean := false;
  v_address text;
  v_has_landmark boolean := false;
  v_landmark text;
  v_has_hours boolean := false;
  v_hours jsonb;
  v_hours_text text;
  v_has_head boolean := false;
  v_is_head boolean;
  v_has_needs boolean := false;
  v_needs boolean;
  v_has_active boolean := false;
  v_active boolean;
  v_has_sort boolean := false;
  v_sort int;
  v_old public.branches%rowtype;
  v_row public.branches%rowtype;
  v_changed boolean;
  v_result_changed boolean;
begin
  v_actor := public.require_dashboard_actor(p_actor, array['admin', 'manager']);
  perform pg_catalog.set_config('app.actor_id', v_actor.id::text, true);

  if p_branch is null or jsonb_typeof(p_branch) <> 'object' then
    raise exception 'invalid_payload';
  end if;

  for v_key in
    select k
      from jsonb_object_keys(p_branch) as t(k)
  loop
    if v_key not in (
      'code', 'name', 'sells', 'phone_e164', 'address', 'landmark',
      'hours', 'is_head_office', 'needs_confirmation', 'active', 'sort'
    ) then
      raise exception 'invalid_payload';
    end if;
  end loop;

  if p_branch ? 'code' then
    if jsonb_typeof(p_branch -> 'code') <> 'string' then
      raise exception 'invalid_payload';
    end if;
    v_code := btrim(p_branch ->> 'code');
    if length(v_code) < 1 or length(v_code) > 40 or v_code !~ '^[a-z0-9][a-z0-9_-]*$' then
      raise exception 'invalid_payload';
    end if;
    v_has_code := true;
  end if;

  if p_branch ? 'name' then
    if jsonb_typeof(p_branch -> 'name') <> 'string' then
      raise exception 'invalid_payload';
    end if;
    v_name := nullif(btrim(p_branch ->> 'name'), '');
    if v_name is null or length(v_name) > 120 then
      raise exception 'invalid_payload';
    end if;
    v_has_name := true;
  end if;

  if p_branch ? 'sells' then
    if jsonb_typeof(p_branch -> 'sells') = 'null' then
      v_sells := null;
    elsif jsonb_typeof(p_branch -> 'sells') = 'array' then
      v_arr := '{}'::text[];
      for v_elem in
        select elem
          from jsonb_array_elements(p_branch -> 'sells') as t(elem)
      loop
        if jsonb_typeof(v_elem) <> 'string' then
          raise exception 'invalid_payload';
        end if;
        v_item := btrim(v_elem #>> '{}');
        if v_item <> '' then
          if length(v_item) > 80 then
            raise exception 'invalid_payload';
          end if;
          if not (v_item = any (v_arr)) then
            v_arr := array_append(v_arr, v_item);
            if cardinality(v_arr) > 20 then
              raise exception 'invalid_payload';
            end if;
          end if;
        end if;
      end loop;
      v_sells := v_arr;
    else
      raise exception 'invalid_payload';
    end if;
    v_has_sells := true;
  end if;

  if p_branch ? 'phone_e164' then
    if jsonb_typeof(p_branch -> 'phone_e164') = 'null' then
      v_phone := null;
    elsif jsonb_typeof(p_branch -> 'phone_e164') = 'string' then
      v_phone := nullif(btrim(p_branch ->> 'phone_e164'), '');
      if v_phone is not null and v_phone !~ '^\+[1-9][0-9]{7,14}$' then
        raise exception 'invalid_payload';
      end if;
    else
      raise exception 'invalid_payload';
    end if;
    v_has_phone := true;
  end if;

  if p_branch ? 'address' then
    if jsonb_typeof(p_branch -> 'address') = 'null' then
      v_address := null;
    elsif jsonb_typeof(p_branch -> 'address') = 'string' then
      v_address := nullif(btrim(p_branch ->> 'address'), '');
      if v_address is not null and length(v_address) > 300 then
        raise exception 'invalid_payload';
      end if;
    else
      raise exception 'invalid_payload';
    end if;
    v_has_address := true;
  end if;

  if p_branch ? 'landmark' then
    if jsonb_typeof(p_branch -> 'landmark') = 'null' then
      v_landmark := null;
    elsif jsonb_typeof(p_branch -> 'landmark') = 'string' then
      v_landmark := nullif(btrim(p_branch ->> 'landmark'), '');
      if v_landmark is not null and length(v_landmark) > 300 then
        raise exception 'invalid_payload';
      end if;
    else
      raise exception 'invalid_payload';
    end if;
    v_has_landmark := true;
  end if;

  if p_branch ? 'hours' then
    if jsonb_typeof(p_branch -> 'hours') = 'null' then
      v_hours := null;
    elsif jsonb_typeof(p_branch -> 'hours') = 'string' then
      v_hours_text := btrim(p_branch ->> 'hours');
      if length(v_hours_text) > 500 then
        raise exception 'invalid_payload';
      end if;
      if v_hours_text = '' then
        v_hours := null;
      else
        v_hours := to_jsonb(v_hours_text);
      end if;
    else
      raise exception 'invalid_payload';
    end if;
    v_has_hours := true;
  end if;

  if p_branch ? 'is_head_office' then
    if jsonb_typeof(p_branch -> 'is_head_office') <> 'boolean' then
      raise exception 'invalid_payload';
    end if;
    v_is_head := (p_branch ->> 'is_head_office')::boolean;
    v_has_head := true;
  end if;

  if p_branch ? 'needs_confirmation' then
    if jsonb_typeof(p_branch -> 'needs_confirmation') <> 'boolean' then
      raise exception 'invalid_payload';
    end if;
    v_needs := (p_branch ->> 'needs_confirmation')::boolean;
    v_has_needs := true;
  end if;

  if p_branch ? 'active' then
    if jsonb_typeof(p_branch -> 'active') <> 'boolean' then
      raise exception 'invalid_payload';
    end if;
    v_active := (p_branch ->> 'active')::boolean;
    v_has_active := true;
  end if;

  if p_branch ? 'sort' then
    if jsonb_typeof(p_branch -> 'sort') <> 'number' then
      raise exception 'invalid_payload';
    end if;
    if (p_branch ->> 'sort') !~ '^-?[0-9]{1,5}$' then
      raise exception 'invalid_payload';
    end if;
    v_sort := (p_branch ->> 'sort')::int;
    if v_sort < -1000 or v_sort > 1000 then
      raise exception 'invalid_payload';
    end if;
    v_has_sort := true;
  end if;

  if p_branch_id is null then
    if not v_has_code or not v_has_name then
      raise exception 'invalid_payload';
    end if;
    if exists (select 1 from public.branches b where b.code = v_code) then
      raise exception 'invalid_payload';
    end if;

    begin
      insert into public.branches (
        code, name, sells, phone_e164, address, landmark, hours,
        is_head_office, needs_confirmation, active, sort, updated_at
      )
      values (
        v_code,
        v_name,
        case when v_has_sells then v_sells else null end,
        case when v_has_phone then v_phone else null end,
        case when v_has_address then v_address else null end,
        case when v_has_landmark then v_landmark else null end,
        case when v_has_hours then v_hours else null end,
        case when v_has_head then v_is_head else false end,
        case when v_has_needs then v_needs else true end,
        case when v_has_active then v_active else true end,
        case when v_has_sort then v_sort else 0 end,
        pg_catalog.now()
      )
      returning * into v_row;
    exception when unique_violation then
      raise exception 'invalid_payload';
    end;

    v_result_changed := true;
  else
    select *
      into v_old
      from public.branches b
     where b.id = p_branch_id
       for update;

    if not found then
      raise exception 'branch_not_found' using errcode = 'P0002';
    end if;

    if v_has_code and v_code is distinct from v_old.code then
      raise exception 'invalid_payload';
    end if;

    v_changed :=
      (v_has_name and v_name is distinct from v_old.name)
      or (v_has_sells and v_sells is distinct from v_old.sells)
      or (v_has_phone and v_phone is distinct from v_old.phone_e164)
      or (v_has_address and v_address is distinct from v_old.address)
      or (v_has_landmark and v_landmark is distinct from v_old.landmark)
      or (v_has_hours and v_hours is distinct from v_old.hours)
      or (v_has_head and v_is_head is distinct from v_old.is_head_office)
      or (v_has_needs and v_needs is distinct from v_old.needs_confirmation)
      or (v_has_active and v_active is distinct from v_old.active)
      or (v_has_sort and v_sort is distinct from v_old.sort);

    if not v_changed then
      v_row := v_old;
      v_result_changed := false;
    else
      update public.branches b
         set name = case when v_has_name then v_name else b.name end,
             sells = case when v_has_sells then v_sells else b.sells end,
             phone_e164 = case when v_has_phone then v_phone else b.phone_e164 end,
             address = case when v_has_address then v_address else b.address end,
             landmark = case when v_has_landmark then v_landmark else b.landmark end,
             hours = case when v_has_hours then v_hours else b.hours end,
             is_head_office = case when v_has_head then v_is_head else b.is_head_office end,
             needs_confirmation = case when v_has_needs then v_needs else b.needs_confirmation end,
             active = case when v_has_active then v_active else b.active end,
             sort = case when v_has_sort then v_sort else b.sort end,
             updated_at = pg_catalog.now()
       where b.id = p_branch_id
      returning * into v_row;

      v_result_changed := true;
    end if;
  end if;

  return jsonb_build_object(
    'ok', true,
    'changed', v_result_changed,
    'branch', jsonb_build_object(
      'id', v_row.id,
      'code', v_row.code,
      'name', v_row.name,
      'sells', to_jsonb(v_row.sells),
      'phone_e164', v_row.phone_e164,
      'address', v_row.address,
      'landmark', v_row.landmark,
      'hours', v_row.hours,
      'is_head_office', coalesce(v_row.is_head_office, false),
      'needs_confirmation', coalesce(v_row.needs_confirmation, true),
      'active', coalesce(v_row.active, true),
      'sort', coalesce(v_row.sort, 0),
      'updated_at', v_row.updated_at
    )
  );
end;
$$;

revoke all on function public.save_branch(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.save_branch(uuid, uuid, jsonb) to service_role;

-- ----------------------------------------------------------------------------
-- save_business_hours(p_actor uuid, p_hours jsonb) -> jsonb
-- Admin/manager business hours replace-all editor (UI-09, OPS-01). Accepts an
-- array of 0..7 unique day objects {day_of_week 0..6, closed bool default
-- false, open_time/close_time HH:MM or HH:MM:SS}; closed=false requires both
-- times; an empty array clears all rows. Diffs against existing rows (upsert
-- changed/insert new/delete absent) so a same-value save returns changed=false
-- with no DML, no trigger audit and no catalog_version bump. Triggers write
-- business_hours_insert|update|delete with entity='business_hours',
-- entity_id=day_of_week::text and bump settings.catalog_version.
-- ----------------------------------------------------------------------------
create or replace function public.save_business_hours(p_actor uuid, p_hours jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor public.profiles%rowtype;
  v_key text;
  v_elem jsonb;
  v_row_count int;
  v_seen boolean[] := array_fill(false, array[7]);
  v_has boolean[] := array_fill(false, array[7]);
  v_closed_arr boolean[] := array_fill(false, array[7]);
  v_open_arr time[] := array_fill(null::time, array[7]);
  v_close_arr time[] := array_fill(null::time, array[7]);
  v_ex_has boolean[] := array_fill(false, array[7]);
  v_ex_closed boolean[] := array_fill(false, array[7]);
  v_ex_open time[] := array_fill(null::time, array[7]);
  v_ex_close time[] := array_fill(null::time, array[7]);
  v_day int;
  v_idx int;
  v_closed boolean;
  v_open time;
  v_close time;
  v_open_text text;
  v_close_text text;
  v_ins int := 0;
  v_upd int := 0;
  v_del int := 0;
  v_rec record;
  v_result jsonb;
begin
  v_actor := public.require_dashboard_actor(p_actor, array['admin', 'manager']);
  perform pg_catalog.set_config('app.actor_id', v_actor.id::text, true);

  if p_hours is null or jsonb_typeof(p_hours) <> 'array' then
    raise exception 'invalid_payload';
  end if;
  v_row_count := jsonb_array_length(p_hours);
  if v_row_count > 7 then
    raise exception 'invalid_payload';
  end if;

  for v_elem in
    select elem
      from jsonb_array_elements(p_hours) as t(elem)
  loop
    if jsonb_typeof(v_elem) <> 'object' then
      raise exception 'invalid_payload';
    end if;

    for v_key in
      select k
        from jsonb_object_keys(v_elem) as t(k)
    loop
      if v_key not in ('day_of_week', 'closed', 'open_time', 'close_time') then
        raise exception 'invalid_payload';
      end if;
    end loop;

    if not (v_elem ? 'day_of_week')
       or jsonb_typeof(v_elem -> 'day_of_week') <> 'number'
       or (v_elem ->> 'day_of_week') !~ '^[0-6]$' then
      raise exception 'invalid_payload';
    end if;
    v_day := (v_elem ->> 'day_of_week')::int;
    if v_seen[v_day + 1] then
      raise exception 'invalid_payload';
    end if;
    v_seen[v_day + 1] := true;

    v_closed := false;
    if v_elem ? 'closed' then
      if jsonb_typeof(v_elem -> 'closed') <> 'boolean' then
        raise exception 'invalid_payload';
      end if;
      v_closed := (v_elem ->> 'closed')::boolean;
    end if;

    v_open := null;
    v_close := null;
    if v_elem ? 'open_time' then
      if jsonb_typeof(v_elem -> 'open_time') = 'null' then
        v_open := null;
      elsif jsonb_typeof(v_elem -> 'open_time') = 'string' then
        v_open_text := btrim(v_elem ->> 'open_time');
        if v_open_text !~ '^([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$' then
          raise exception 'invalid_payload';
        end if;
        v_open := v_open_text::time;
      else
        raise exception 'invalid_payload';
      end if;
    end if;
    if v_elem ? 'close_time' then
      if jsonb_typeof(v_elem -> 'close_time') = 'null' then
        v_close := null;
      elsif jsonb_typeof(v_elem -> 'close_time') = 'string' then
        v_close_text := btrim(v_elem ->> 'close_time');
        if v_close_text !~ '^([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$' then
          raise exception 'invalid_payload';
        end if;
        v_close := v_close_text::time;
      else
        raise exception 'invalid_payload';
      end if;
    end if;

    if not v_closed and (v_open is null or v_close is null) then
      raise exception 'invalid_payload';
    end if;

    v_has[v_day + 1] := true;
    v_closed_arr[v_day + 1] := v_closed;
    v_open_arr[v_day + 1] := v_open;
    v_close_arr[v_day + 1] := v_close;
  end loop;

  perform 1 from public.business_hours bh for update;
  for v_rec in
    select bh.day_of_week, bh.open_time, bh.close_time, coalesce(bh.closed, false) as closed
      from public.business_hours bh
  loop
    v_idx := v_rec.day_of_week + 1;
    v_ex_has[v_idx] := true;
    v_ex_closed[v_idx] := v_rec.closed;
    v_ex_open[v_idx] := v_rec.open_time;
    v_ex_close[v_idx] := v_rec.close_time;
  end loop;

  for v_day in 0..6 loop
    v_idx := v_day + 1;
    if v_has[v_idx] then
      if not v_ex_has[v_idx] then
        insert into public.business_hours (day_of_week, open_time, close_time, closed)
        values (v_day, v_open_arr[v_idx], v_close_arr[v_idx], v_closed_arr[v_idx]);
        v_ins := v_ins + 1;
      elsif v_ex_closed[v_idx] is distinct from v_closed_arr[v_idx]
         or v_ex_open[v_idx] is distinct from v_open_arr[v_idx]
         or v_ex_close[v_idx] is distinct from v_close_arr[v_idx] then
        update public.business_hours bh
           set open_time = v_open_arr[v_idx],
               close_time = v_close_arr[v_idx],
               closed = v_closed_arr[v_idx]
         where bh.day_of_week = v_day;
        v_upd := v_upd + 1;
      end if;
    elsif v_ex_has[v_idx] then
      delete from public.business_hours bh where bh.day_of_week = v_day;
      v_del := v_del + 1;
    end if;
  end loop;

  select coalesce(
           jsonb_agg(
             jsonb_build_object(
               'day_of_week', bh.day_of_week,
               'open_time', bh.open_time,
               'close_time', bh.close_time,
               'closed', coalesce(bh.closed, false)
             )
             order by bh.day_of_week
           ),
           '[]'::jsonb
         )
    into v_result
    from public.business_hours bh;

  return jsonb_build_object(
    'ok', true,
    'changed', (v_ins + v_upd + v_del) > 0,
    'hours', v_result
  );
end;
$$;

revoke all on function public.save_business_hours(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.save_business_hours(uuid, jsonb) to service_role;

-- ----------------------------------------------------------------------------
-- save_holidays(p_actor uuid, p_holidays jsonb) -> jsonb
-- Admin/manager holiday list editor (UI-09, OPS-01). Accepts an array of
-- 0..200 unique objects {day YYYY-MM-DD real calendar date, name nullable
-- <=120}; an empty array clears all rows. Diffs existing rows; a same-value
-- save returns changed=false with no DML/trigger/bump. Triggers write
-- holiday_insert|update|delete with entity='holidays',
-- entity_id=to_char(day,'YYYY-MM-DD') and bump settings.catalog_version.
-- ----------------------------------------------------------------------------
create or replace function public.save_holidays(p_actor uuid, p_holidays jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor public.profiles%rowtype;
  v_key text;
  v_elem jsonb;
  v_row_count int;
  v_day_text text;
  v_day date;
  v_name text;
  v_days date[] := '{}'::date[];
  v_names text[] := '{}'::text[];
  v_existing_days date[] := '{}'::date[];
  v_idx int;
  v_ins int := 0;
  v_upd int := 0;
  v_del int := 0;
  v_rec record;
  v_result jsonb;
begin
  v_actor := public.require_dashboard_actor(p_actor, array['admin', 'manager']);
  perform pg_catalog.set_config('app.actor_id', v_actor.id::text, true);

  if p_holidays is null or jsonb_typeof(p_holidays) <> 'array' then
    raise exception 'invalid_payload';
  end if;
  v_row_count := jsonb_array_length(p_holidays);
  if v_row_count > 200 then
    raise exception 'invalid_payload';
  end if;

  for v_elem in
    select elem
      from jsonb_array_elements(p_holidays) as t(elem)
  loop
    if jsonb_typeof(v_elem) <> 'object' then
      raise exception 'invalid_payload';
    end if;

    for v_key in
      select k
        from jsonb_object_keys(v_elem) as t(k)
    loop
      if v_key not in ('day', 'name') then
        raise exception 'invalid_payload';
      end if;
    end loop;

    if not (v_elem ? 'day') or jsonb_typeof(v_elem -> 'day') <> 'string' then
      raise exception 'invalid_payload';
    end if;
    v_day_text := btrim(v_elem ->> 'day');
    if v_day_text !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
      raise exception 'invalid_payload';
    end if;
    begin
      v_day := v_day_text::date;
    exception when others then
      raise exception 'invalid_payload';
    end;

    if v_day = any (v_days) then
      raise exception 'invalid_payload';
    end if;

    v_name := null;
    if v_elem ? 'name' then
      if jsonb_typeof(v_elem -> 'name') = 'null' then
        v_name := null;
      elsif jsonb_typeof(v_elem -> 'name') = 'string' then
        v_name := nullif(btrim(v_elem ->> 'name'), '');
        if v_name is not null and length(v_name) > 120 then
          raise exception 'invalid_payload';
        end if;
      else
        raise exception 'invalid_payload';
      end if;
    end if;

    v_days := array_append(v_days, v_day);
    v_names := array_append(v_names, v_name);
  end loop;

  select coalesce(array_agg(h.day order by h.day), '{}'::date[])
    into v_existing_days
    from public.holidays h;

  perform 1 from public.holidays h for update;
  for v_rec in
    select h.day, h.name
      from public.holidays h
  loop
    v_idx := array_position(v_days, v_rec.day);
    if v_idx is null then
      delete from public.holidays h where h.day = v_rec.day;
      v_del := v_del + 1;
    elsif v_rec.name is distinct from v_names[v_idx] then
      update public.holidays h
         set name = v_names[v_idx]
       where h.day = v_rec.day;
      v_upd := v_upd + 1;
    end if;
  end loop;

  if cardinality(v_days) > 0 then
    for v_idx in 1..cardinality(v_days) loop
      if not (v_days[v_idx] = any (v_existing_days)) then
        insert into public.holidays (day, name)
        values (v_days[v_idx], v_names[v_idx]);
        v_ins := v_ins + 1;
      end if;
    end loop;
  end if;

  select coalesce(
           jsonb_agg(
             jsonb_build_object('day', h.day, 'name', h.name)
             order by h.day
           ),
           '[]'::jsonb
         )
    into v_result
    from public.holidays h;

  return jsonb_build_object(
    'ok', true,
    'changed', (v_ins + v_upd + v_del) > 0,
    'holidays', v_result
  );
end;
$$;

revoke all on function public.save_holidays(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.save_holidays(uuid, jsonb) to service_role;

-- ----------------------------------------------------------------------------
-- save_staff_member(p_actor uuid, p_staff_id uuid, p_member jsonb) -> jsonb
-- Admin/manager staff rota create/update (UI-09, OPS-01). Insert requires
-- name (<=120), phone_e164 (E.164), days (non-empty unique ints 0..6),
-- from_time/to_time valid times and from != to; department<=80, rank 1..99
-- (default 1), active (default true) are optional. Update allows partial
-- allowlisted keys and returns changed=false on a no-op. Staff directory has
-- no updated_at/updated_by columns and staff edits do NOT bump
-- catalog_version. Audit staff_update stores field names/days_count/rank/
-- active only - never name or phone.
-- ----------------------------------------------------------------------------
create or replace function public.save_staff_member(p_actor uuid, p_staff_id uuid, p_member jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor public.profiles%rowtype;
  v_key text;
  v_elem jsonb;
  v_item text;
  v_has_name boolean := false;
  v_name text;
  v_has_department boolean := false;
  v_department text;
  v_has_phone boolean := false;
  v_phone text;
  v_has_days boolean := false;
  v_days int[];
  v_has_from boolean := false;
  v_from time;
  v_has_to boolean := false;
  v_to time;
  v_has_rank boolean := false;
  v_rank int;
  v_has_active boolean := false;
  v_active boolean;
  v_int int;
  v_int_arr int[];
  v_time_text text;
  v_old public.staff_directory%rowtype;
  v_row public.staff_directory%rowtype;
  v_from_eff time;
  v_to_eff time;
  v_changed boolean;
  v_result_changed boolean;
begin
  v_actor := public.require_dashboard_actor(p_actor, array['admin', 'manager']);
  perform pg_catalog.set_config('app.actor_id', v_actor.id::text, true);

  if p_member is null or jsonb_typeof(p_member) <> 'object' then
    raise exception 'invalid_payload';
  end if;

  for v_key in
    select k
      from jsonb_object_keys(p_member) as t(k)
  loop
    if v_key not in (
      'name', 'department', 'phone_e164', 'days', 'from_time', 'to_time',
      'rank', 'active'
    ) then
      raise exception 'invalid_payload';
    end if;
  end loop;

  if p_member ? 'name' then
    if jsonb_typeof(p_member -> 'name') <> 'string' then
      raise exception 'invalid_payload';
    end if;
    v_name := nullif(btrim(p_member ->> 'name'), '');
    if v_name is null or length(v_name) > 120 then
      raise exception 'invalid_payload';
    end if;
    v_has_name := true;
  end if;

  if p_member ? 'department' then
    if jsonb_typeof(p_member -> 'department') = 'null' then
      v_department := null;
    elsif jsonb_typeof(p_member -> 'department') = 'string' then
      v_department := nullif(btrim(p_member ->> 'department'), '');
      if v_department is not null and length(v_department) > 80 then
        raise exception 'invalid_payload';
      end if;
    else
      raise exception 'invalid_payload';
    end if;
    v_has_department := true;
  end if;

  if p_member ? 'phone_e164' then
    if jsonb_typeof(p_member -> 'phone_e164') <> 'string' then
      raise exception 'invalid_payload';
    end if;
    v_phone := nullif(btrim(p_member ->> 'phone_e164'), '');
    if v_phone is null or v_phone !~ '^\+[1-9][0-9]{7,14}$' then
      raise exception 'invalid_payload';
    end if;
    v_has_phone := true;
  end if;

  if p_member ? 'days' then
    if jsonb_typeof(p_member -> 'days') <> 'array' then
      raise exception 'invalid_payload';
    end if;
    v_int_arr := '{}'::int[];
    for v_elem in
      select elem
        from jsonb_array_elements(p_member -> 'days') as t(elem)
    loop
      if jsonb_typeof(v_elem) <> 'number' or (v_elem #>> '{}') !~ '^[0-6]$' then
        raise exception 'invalid_payload';
      end if;
      v_int := (v_elem #>> '{}')::int;
      if v_int = any (v_int_arr) then
        raise exception 'invalid_payload';
      end if;
      v_int_arr := array_append(v_int_arr, v_int);
    end loop;
    if cardinality(v_int_arr) = 0 then
      raise exception 'invalid_payload';
    end if;
    select coalesce(array_agg(x order by x), '{}'::int[])
      into v_int_arr
      from unnest(v_int_arr) x;
    v_days := v_int_arr;
    v_has_days := true;
  end if;

  if p_member ? 'from_time' then
    if jsonb_typeof(p_member -> 'from_time') <> 'string' then
      raise exception 'invalid_payload';
    end if;
    v_time_text := btrim(p_member ->> 'from_time');
    if v_time_text !~ '^([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$' then
      raise exception 'invalid_payload';
    end if;
    v_from := v_time_text::time;
    v_has_from := true;
  end if;

  if p_member ? 'to_time' then
    if jsonb_typeof(p_member -> 'to_time') <> 'string' then
      raise exception 'invalid_payload';
    end if;
    v_time_text := btrim(p_member ->> 'to_time');
    if v_time_text !~ '^([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$' then
      raise exception 'invalid_payload';
    end if;
    v_to := v_time_text::time;
    v_has_to := true;
  end if;

  if p_member ? 'rank' then
    if jsonb_typeof(p_member -> 'rank') <> 'number'
       or (p_member ->> 'rank') !~ '^[0-9]{1,2}$' then
      raise exception 'invalid_payload';
    end if;
    v_rank := (p_member ->> 'rank')::int;
    if v_rank < 1 or v_rank > 99 then
      raise exception 'invalid_payload';
    end if;
    v_has_rank := true;
  end if;

  if p_member ? 'active' then
    if jsonb_typeof(p_member -> 'active') <> 'boolean' then
      raise exception 'invalid_payload';
    end if;
    v_active := (p_member ->> 'active')::boolean;
    v_has_active := true;
  end if;

  if p_staff_id is null then
    if not v_has_name or not v_has_phone or not v_has_days
       or not v_has_from or not v_has_to then
      raise exception 'invalid_payload';
    end if;
    if v_from = v_to then
      raise exception 'invalid_payload';
    end if;

    insert into public.staff_directory (
      name, department, phone_e164, days, from_time, to_time, rank, active
    )
    values (
      v_name,
      case when v_has_department then v_department else null end,
      v_phone,
      v_days,
      v_from,
      v_to,
      case when v_has_rank then v_rank else 1 end,
      case when v_has_active then v_active else true end
    )
    returning * into v_row;

    v_result_changed := true;

    insert into public.audit_log (user_id, action, entity, entity_id, before, after)
    values (
      p_actor,
      'staff_update',
      'staff_directory',
      v_row.id::text,
      null,
      jsonb_build_object(
        'changed_fields', (
          select coalesce(jsonb_agg(k order by k), '[]'::jsonb)
            from jsonb_object_keys(p_member) as t(k)
        ),
        'days_count', coalesce(cardinality(v_row.days), 0),
        'rank', v_row.rank,
        'active', coalesce(v_row.active, true)
      )
    );
  else
    select *
      into v_old
      from public.staff_directory sd
     where sd.id = p_staff_id
       for update;

    if not found then
      raise exception 'staff_not_found' using errcode = 'P0002';
    end if;

    if v_has_from or v_has_to then
      v_from_eff := case when v_has_from then v_from else v_old.from_time end;
      v_to_eff := case when v_has_to then v_to else v_old.to_time end;
      if v_from_eff is null or v_to_eff is null or v_from_eff = v_to_eff then
        raise exception 'invalid_payload';
      end if;
    end if;

    v_changed :=
      (v_has_name and v_name is distinct from v_old.name)
      or (v_has_department and v_department is distinct from v_old.department)
      or (v_has_phone and v_phone is distinct from v_old.phone_e164)
      or (v_has_days and v_days is distinct from v_old.days)
      or (v_has_from and v_from is distinct from v_old.from_time)
      or (v_has_to and v_to is distinct from v_old.to_time)
      or (v_has_rank and v_rank is distinct from v_old.rank)
      or (v_has_active and v_active is distinct from v_old.active);

    if not v_changed then
      v_row := v_old;
      v_result_changed := false;
    else
      update public.staff_directory sd
         set name = case when v_has_name then v_name else sd.name end,
             department = case when v_has_department then v_department else sd.department end,
             phone_e164 = case when v_has_phone then v_phone else sd.phone_e164 end,
             days = case when v_has_days then v_days else sd.days end,
             from_time = case when v_has_from then v_from else sd.from_time end,
             to_time = case when v_has_to then v_to else sd.to_time end,
             rank = case when v_has_rank then v_rank else sd.rank end,
             active = case when v_has_active then v_active else sd.active end
       where sd.id = p_staff_id
      returning * into v_row;

      v_result_changed := true;

      insert into public.audit_log (user_id, action, entity, entity_id, before, after)
      values (
        p_actor,
        'staff_update',
        'staff_directory',
        v_row.id::text,
        jsonb_build_object(
          'days_count', coalesce(cardinality(v_old.days), 0),
          'rank', v_old.rank,
          'active', coalesce(v_old.active, true)
        ),
        jsonb_build_object(
          'changed_fields', (
            select coalesce(jsonb_agg(k order by k), '[]'::jsonb)
              from jsonb_object_keys(p_member) as t(k)
          ),
          'days_count', coalesce(cardinality(v_row.days), 0),
          'rank', v_row.rank,
          'active', coalesce(v_row.active, true)
        )
      );
    end if;
  end if;

  return jsonb_build_object(
    'ok', true,
    'changed', v_result_changed,
    'staff', jsonb_build_object(
      'id', v_row.id,
      'name', v_row.name,
      'department', v_row.department,
      'phone_e164', v_row.phone_e164,
      'days', to_jsonb(v_row.days),
      'from_time', v_row.from_time,
      'to_time', v_row.to_time,
      'rank', v_row.rank,
      'active', coalesce(v_row.active, true)
    )
  );
end;
$$;

revoke all on function public.save_staff_member(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.save_staff_member(uuid, uuid, jsonb) to service_role;

-- ----------------------------------------------------------------------------
-- update_settings(p_actor uuid, p_patch jsonb) -> jsonb
-- Admin/manager settings editor (UI-13). Strict 22-key allowlist only:
-- languages, callback_auto_enabled, callback_start, callback_end,
-- callback_days, callback_max_attempts, callback_gap_minutes,
-- callback_max_days_ahead, callback_default_time, sla_hours,
-- merge_tickets_hours, missed_call_task, scoring, audio_mode,
-- audio_archive_cap_mb, digest_enabled, digest_time, alert_email,
-- alert_whatsapp, low_balance_amount, negative_grace, mask_pii.
-- Rejects an empty patch ({}) and every other key (including transfer_enabled,
-- start_hook_mode, ticket_tool_mode, versions and deployment fields) with
-- invalid_payload. Enforces safe bounds, callback auto completeness on the
-- effective post-patch state and scoring merge/band ordering
-- (closed <= cold_min <= warm_min <= hot_min). Same-value patch returns
-- changed=false with no DML/audit. Audit settings_update stores changed field
-- NAMES only (never values, including alert_email/alert_whatsapp).
-- ----------------------------------------------------------------------------
create or replace function public.update_settings(p_actor uuid, p_patch jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor public.profiles%rowtype;
  v_key text;
  v_key_count int := 0;
  v_old public.settings%rowtype;
  v_elem jsonb;
  v_item text;
  v_arr text[];
  v_int int;
  v_int_arr int[];
  v_time_text text;
  v_time time;
  v_num numeric;
  v_bool boolean;
  v_sla jsonb;
  v_sla_new jsonb;
  v_scoring jsonb;
  v_scoring_new jsonb;
  v_weights jsonb;
  v_bands jsonb;
  v_changed_fields text[] := '{}'::text[];
  v_languages text[];
  v_callback_auto boolean;
  v_callback_start time;
  v_callback_end time;
  v_callback_days int[];
  v_callback_max_attempts int;
  v_callback_gap_minutes int;
  v_callback_max_days_ahead int;
  v_callback_default_time time;
  v_sla_hours jsonb;
  v_merge_hours int;
  v_missed boolean;
  v_audio_mode text;
  v_audio_cap int;
  v_digest_enabled boolean;
  v_digest_time time;
  v_alert_email text;
  v_alert_whatsapp text;
  v_low_balance numeric;
  v_negative_grace numeric;
  v_mask_pii boolean;
begin
  v_actor := public.require_dashboard_actor(p_actor, array['admin', 'manager']);
  perform pg_catalog.set_config('app.actor_id', v_actor.id::text, true);

  if p_patch is null or jsonb_typeof(p_patch) <> 'object' then
    raise exception 'invalid_payload';
  end if;

  for v_key in
    select k
      from jsonb_object_keys(p_patch) as t(k)
  loop
    v_key_count := v_key_count + 1;
    if v_key not in (
      'languages', 'callback_auto_enabled', 'callback_start', 'callback_end',
      'callback_days', 'callback_max_attempts', 'callback_gap_minutes',
      'callback_max_days_ahead', 'callback_default_time', 'sla_hours',
      'merge_tickets_hours', 'missed_call_task', 'scoring', 'audio_mode',
      'audio_archive_cap_mb', 'digest_enabled', 'digest_time',
      'alert_email', 'alert_whatsapp', 'low_balance_amount',
      'negative_grace', 'mask_pii'
    ) then
      raise exception 'invalid_payload';
    end if;
  end loop;

  if v_key_count = 0 then
    raise exception 'invalid_payload';
  end if;

  select *
    into v_old
    from public.settings s
   where s.id = 1
     for update;

  if not found then
    raise exception 'invalid_payload';
  end if;

  -- Resolved target values default to the existing row; each present key
  -- validates and overrides its resolved local, recording a changed field name
  -- when the resolved value differs from the stored value.
  v_languages := v_old.languages;
  v_callback_auto := coalesce(v_old.callback_auto_enabled, false);
  v_callback_start := v_old.callback_start;
  v_callback_end := v_old.callback_end;
  v_callback_days := v_old.callback_days;
  v_callback_max_attempts := v_old.callback_max_attempts;
  v_callback_gap_minutes := v_old.callback_gap_minutes;
  v_callback_max_days_ahead := v_old.callback_max_days_ahead;
  v_callback_default_time := v_old.callback_default_time;
  v_sla_hours := v_old.sla_hours;
  v_merge_hours := v_old.merge_tickets_hours;
  v_missed := coalesce(v_old.missed_call_task, false);
  v_scoring := coalesce(v_old.scoring, '{}'::jsonb);
  v_audio_mode := v_old.audio_mode;
  v_audio_cap := v_old.audio_archive_cap_mb;
  v_digest_enabled := coalesce(v_old.digest_enabled, false);
  v_digest_time := v_old.digest_time;
  v_alert_email := v_old.alert_email;
  v_alert_whatsapp := v_old.alert_whatsapp;
  v_low_balance := v_old.low_balance_amount;
  v_negative_grace := v_old.negative_grace;
  v_mask_pii := coalesce(v_old.mask_pii, true);

  if p_patch ? 'languages' then
    if jsonb_typeof(p_patch -> 'languages') = 'null' then
      v_arr := null;
    elsif jsonb_typeof(p_patch -> 'languages') = 'array' then
      v_arr := '{}'::text[];
      for v_elem in
        select elem
          from jsonb_array_elements(p_patch -> 'languages') as t(elem)
      loop
        if jsonb_typeof(v_elem) <> 'string' then
          raise exception 'invalid_payload';
        end if;
        v_item := btrim(v_elem #>> '{}');
        if v_item <> '' then
          if length(v_item) > 40 then
            raise exception 'invalid_payload';
          end if;
          if not (v_item = any (v_arr)) then
            v_arr := array_append(v_arr, v_item);
            if cardinality(v_arr) > 20 then
              raise exception 'invalid_payload';
            end if;
          end if;
        end if;
      end loop;
    else
      raise exception 'invalid_payload';
    end if;
    if v_arr is distinct from v_old.languages then
      v_changed_fields := array_append(v_changed_fields, 'languages');
    end if;
    v_languages := v_arr;
  end if;

  if p_patch ? 'callback_auto_enabled' then
    if jsonb_typeof(p_patch -> 'callback_auto_enabled') <> 'boolean' then
      raise exception 'invalid_payload';
    end if;
    v_bool := (p_patch ->> 'callback_auto_enabled')::boolean;
    if v_bool is distinct from v_old.callback_auto_enabled then
      v_changed_fields := array_append(v_changed_fields, 'callback_auto_enabled');
    end if;
    v_callback_auto := v_bool;
  end if;

  if p_patch ? 'callback_start' then
    v_time := null;
    if jsonb_typeof(p_patch -> 'callback_start') = 'null' then
      v_time := null;
    elsif jsonb_typeof(p_patch -> 'callback_start') = 'string' then
      v_time_text := btrim(p_patch ->> 'callback_start');
      if v_time_text !~ '^([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$' then
        raise exception 'invalid_payload';
      end if;
      v_time := v_time_text::time;
    else
      raise exception 'invalid_payload';
    end if;
    if v_time is distinct from v_old.callback_start then
      v_changed_fields := array_append(v_changed_fields, 'callback_start');
    end if;
    v_callback_start := v_time;
  end if;

  if p_patch ? 'callback_end' then
    v_time := null;
    if jsonb_typeof(p_patch -> 'callback_end') = 'null' then
      v_time := null;
    elsif jsonb_typeof(p_patch -> 'callback_end') = 'string' then
      v_time_text := btrim(p_patch ->> 'callback_end');
      if v_time_text !~ '^([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$' then
        raise exception 'invalid_payload';
      end if;
      v_time := v_time_text::time;
    else
      raise exception 'invalid_payload';
    end if;
    if v_time is distinct from v_old.callback_end then
      v_changed_fields := array_append(v_changed_fields, 'callback_end');
    end if;
    v_callback_end := v_time;
  end if;

  if p_patch ? 'callback_days' then
    if jsonb_typeof(p_patch -> 'callback_days') = 'null' then
      v_int_arr := null;
    elsif jsonb_typeof(p_patch -> 'callback_days') = 'array' then
      v_int_arr := '{}'::int[];
      for v_elem in
        select elem
          from jsonb_array_elements(p_patch -> 'callback_days') as t(elem)
      loop
        if jsonb_typeof(v_elem) <> 'number' or (v_elem #>> '{}') !~ '^[0-6]$' then
          raise exception 'invalid_payload';
        end if;
        v_int := (v_elem #>> '{}')::int;
        if v_int = any (v_int_arr) then
          raise exception 'invalid_payload';
        end if;
        v_int_arr := array_append(v_int_arr, v_int);
      end loop;
      select coalesce(array_agg(x order by x), '{}'::int[])
        into v_int_arr
        from unnest(v_int_arr) x;
    else
      raise exception 'invalid_payload';
    end if;
    if v_int_arr is distinct from v_old.callback_days then
      v_changed_fields := array_append(v_changed_fields, 'callback_days');
    end if;
    v_callback_days := v_int_arr;
  end if;

  if p_patch ? 'callback_max_attempts' then
    if jsonb_typeof(p_patch -> 'callback_max_attempts') <> 'number'
       or (p_patch ->> 'callback_max_attempts') !~ '^[0-9]{1,3}$' then
      raise exception 'invalid_payload';
    end if;
    v_int := (p_patch ->> 'callback_max_attempts')::int;
    if v_int < 1 or v_int > 10 then
      raise exception 'invalid_payload';
    end if;
    if v_int is distinct from v_old.callback_max_attempts then
      v_changed_fields := array_append(v_changed_fields, 'callback_max_attempts');
    end if;
    v_callback_max_attempts := v_int;
  end if;

  if p_patch ? 'callback_gap_minutes' then
    if jsonb_typeof(p_patch -> 'callback_gap_minutes') <> 'number'
       or (p_patch ->> 'callback_gap_minutes') !~ '^[0-9]{1,4}$' then
      raise exception 'invalid_payload';
    end if;
    v_int := (p_patch ->> 'callback_gap_minutes')::int;
    if v_int < 1 or v_int > 1440 then
      raise exception 'invalid_payload';
    end if;
    if v_int is distinct from v_old.callback_gap_minutes then
      v_changed_fields := array_append(v_changed_fields, 'callback_gap_minutes');
    end if;
    v_callback_gap_minutes := v_int;
  end if;

  if p_patch ? 'callback_max_days_ahead' then
    if jsonb_typeof(p_patch -> 'callback_max_days_ahead') <> 'number'
       or (p_patch ->> 'callback_max_days_ahead') !~ '^[0-9]{1,3}$' then
      raise exception 'invalid_payload';
    end if;
    v_int := (p_patch ->> 'callback_max_days_ahead')::int;
    if v_int < 1 or v_int > 60 then
      raise exception 'invalid_payload';
    end if;
    if v_int is distinct from v_old.callback_max_days_ahead then
      v_changed_fields := array_append(v_changed_fields, 'callback_max_days_ahead');
    end if;
    v_callback_max_days_ahead := v_int;
  end if;

  if p_patch ? 'callback_default_time' then
    v_time := null;
    if jsonb_typeof(p_patch -> 'callback_default_time') = 'null' then
      v_time := null;
    elsif jsonb_typeof(p_patch -> 'callback_default_time') = 'string' then
      v_time_text := btrim(p_patch ->> 'callback_default_time');
      if v_time_text !~ '^([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$' then
        raise exception 'invalid_payload';
      end if;
      v_time := v_time_text::time;
    else
      raise exception 'invalid_payload';
    end if;
    if v_time is distinct from v_old.callback_default_time then
      v_changed_fields := array_append(v_changed_fields, 'callback_default_time');
    end if;
    v_callback_default_time := v_time;
  end if;

  if p_patch ? 'sla_hours' then
    if jsonb_typeof(p_patch -> 'sla_hours') = 'null' then
      v_sla := null;
    elsif jsonb_typeof(p_patch -> 'sla_hours') = 'object' then
      v_sla := '{}'::jsonb;
      for v_key in
        select k
          from jsonb_object_keys(p_patch -> 'sla_hours') as t(k)
      loop
        if v_key not in ('urgent', 'high', 'normal', 'low') then
          raise exception 'invalid_payload';
        end if;
        v_elem := (p_patch -> 'sla_hours') -> v_key;
        if jsonb_typeof(v_elem) = 'null' then
          continue;
        elsif jsonb_typeof(v_elem) = 'number' then
          v_num := (v_elem #>> '{}')::numeric;
          if v_num <= 0 or v_num > 720 then
            raise exception 'invalid_payload';
          end if;
          v_sla := v_sla || jsonb_build_object(v_key, v_num);
        else
          raise exception 'invalid_payload';
        end if;
      end loop;
    else
      raise exception 'invalid_payload';
    end if;
    if v_sla is distinct from v_old.sla_hours then
      v_changed_fields := array_append(v_changed_fields, 'sla_hours');
    end if;
    v_sla_hours := v_sla;
  end if;

  if p_patch ? 'merge_tickets_hours' then
    if jsonb_typeof(p_patch -> 'merge_tickets_hours') = 'null' then
      v_int := null;
    elsif jsonb_typeof(p_patch -> 'merge_tickets_hours') = 'number'
          and (p_patch ->> 'merge_tickets_hours') ~ '^[0-9]{1,3}$' then
      v_int := (p_patch ->> 'merge_tickets_hours')::int;
      if v_int < 1 or v_int > 720 then
        raise exception 'invalid_payload';
      end if;
    else
      raise exception 'invalid_payload';
    end if;
    if v_int is distinct from v_old.merge_tickets_hours then
      v_changed_fields := array_append(v_changed_fields, 'merge_tickets_hours');
    end if;
    v_merge_hours := v_int;
  end if;

  if p_patch ? 'missed_call_task' then
    if jsonb_typeof(p_patch -> 'missed_call_task') <> 'boolean' then
      raise exception 'invalid_payload';
    end if;
    v_bool := (p_patch ->> 'missed_call_task')::boolean;
    if v_bool is distinct from v_old.missed_call_task then
      v_changed_fields := array_append(v_changed_fields, 'missed_call_task');
    end if;
    v_missed := v_bool;
  end if;

  if p_patch ? 'scoring' then
    if jsonb_typeof(p_patch -> 'scoring') <> 'object' then
      raise exception 'invalid_payload';
    end if;
    for v_key in
      select k
        from jsonb_object_keys(p_patch -> 'scoring') as t(k)
    loop
      if v_key not in ('weights', 'bands') then
        raise exception 'invalid_payload';
      end if;
    end loop;

    v_weights := '{}'::jsonb;
    v_bands := '{}'::jsonb;

    if (p_patch -> 'scoring') ? 'weights' then
      if jsonb_typeof((p_patch -> 'scoring') -> 'weights') <> 'object' then
        raise exception 'invalid_payload';
      end if;
      for v_key in
        select k
          from jsonb_object_keys((p_patch -> 'scoring') -> 'weights') as t(k)
      loop
        if v_key not in (
          'house_construction', 'purchase_visit',
          'price_or_product_with_series', 'price_or_product_without_series',
          'branch_info', 'estimate_required', 'visit_time_given',
          'quantity_given', 'talk_time_ge_60s', 'repeat_caller_7d'
        ) then
          raise exception 'invalid_payload';
        end if;
        v_elem := ((p_patch -> 'scoring') -> 'weights') -> v_key;
        if jsonb_typeof(v_elem) <> 'number' then
          raise exception 'invalid_payload';
        end if;
        v_num := (v_elem #>> '{}')::numeric;
        if v_num < 0 or v_num > 100 then
          raise exception 'invalid_payload';
        end if;
        v_weights := v_weights || jsonb_build_object(v_key, v_num);
      end loop;
    end if;

    if (p_patch -> 'scoring') ? 'bands' then
      if jsonb_typeof((p_patch -> 'scoring') -> 'bands') <> 'object' then
        raise exception 'invalid_payload';
      end if;
      for v_key in
        select k
          from jsonb_object_keys((p_patch -> 'scoring') -> 'bands') as t(k)
      loop
        if v_key not in ('hot_min', 'warm_min', 'cold_min', 'closed') then
          raise exception 'invalid_payload';
        end if;
        v_elem := ((p_patch -> 'scoring') -> 'bands') -> v_key;
        if jsonb_typeof(v_elem) <> 'number' then
          raise exception 'invalid_payload';
        end if;
        v_num := (v_elem #>> '{}')::numeric;
        if v_num < 0 or v_num > 100 then
          raise exception 'invalid_payload';
        end if;
        v_bands := v_bands || jsonb_build_object(v_key, v_num);
      end loop;
    end if;

    v_scoring_new := coalesce(v_old.scoring, '{}'::jsonb);
    if (v_scoring_new ? 'weights') and jsonb_typeof(v_scoring_new -> 'weights') <> 'object' then
      v_scoring_new := v_scoring_new - 'weights';
    end if;
    if (v_scoring_new ? 'bands') and jsonb_typeof(v_scoring_new -> 'bands') <> 'object' then
      v_scoring_new := v_scoring_new - 'bands';
    end if;
    v_scoring_new := v_scoring_new || jsonb_build_object(
      'weights', coalesce(v_scoring_new -> 'weights', '{}'::jsonb) || v_weights,
      'bands', coalesce(v_scoring_new -> 'bands', '{}'::jsonb) || v_bands
    );

    if (v_scoring_new -> 'bands') ? 'closed'
       and (v_scoring_new -> 'bands') ? 'cold_min'
       and (v_scoring_new -> 'bands') ? 'warm_min'
       and (v_scoring_new -> 'bands') ? 'hot_min' then
      if ((v_scoring_new -> 'bands') ->> 'closed')::numeric
           > ((v_scoring_new -> 'bands') ->> 'cold_min')::numeric
         or ((v_scoring_new -> 'bands') ->> 'cold_min')::numeric
           > ((v_scoring_new -> 'bands') ->> 'warm_min')::numeric
         or ((v_scoring_new -> 'bands') ->> 'warm_min')::numeric
           > ((v_scoring_new -> 'bands') ->> 'hot_min')::numeric then
        raise exception 'invalid_payload';
      end if;
    end if;

    if v_scoring_new is distinct from coalesce(v_old.scoring, '{}'::jsonb) then
      v_changed_fields := array_append(v_changed_fields, 'scoring');
    end if;
    v_scoring := v_scoring_new;
  end if;

  if p_patch ? 'audio_mode' then
    if jsonb_typeof(p_patch -> 'audio_mode') <> 'string' then
      raise exception 'invalid_payload';
    end if;
    v_item := lower(btrim(p_patch ->> 'audio_mode'));
    if v_item not in ('on_demand', 'flagged_only', 'all') then
      raise exception 'invalid_payload';
    end if;
    if v_item is distinct from v_old.audio_mode then
      v_changed_fields := array_append(v_changed_fields, 'audio_mode');
    end if;
    v_audio_mode := v_item;
  end if;

  if p_patch ? 'audio_archive_cap_mb' then
    if jsonb_typeof(p_patch -> 'audio_archive_cap_mb') <> 'number'
       or (p_patch ->> 'audio_archive_cap_mb') !~ '^[0-9]{1,4}$' then
      raise exception 'invalid_payload';
    end if;
    v_int := (p_patch ->> 'audio_archive_cap_mb')::int;
    if v_int < 50 or v_int > 1024 then
      raise exception 'invalid_payload';
    end if;
    if v_int is distinct from v_old.audio_archive_cap_mb then
      v_changed_fields := array_append(v_changed_fields, 'audio_archive_cap_mb');
    end if;
    v_audio_cap := v_int;
  end if;

  if p_patch ? 'digest_enabled' then
    if jsonb_typeof(p_patch -> 'digest_enabled') <> 'boolean' then
      raise exception 'invalid_payload';
    end if;
    v_bool := (p_patch ->> 'digest_enabled')::boolean;
    if v_bool is distinct from v_old.digest_enabled then
      v_changed_fields := array_append(v_changed_fields, 'digest_enabled');
    end if;
    v_digest_enabled := v_bool;
  end if;

  if p_patch ? 'digest_time' then
    v_time := null;
    if jsonb_typeof(p_patch -> 'digest_time') = 'null' then
      v_time := null;
    elsif jsonb_typeof(p_patch -> 'digest_time') = 'string' then
      v_time_text := btrim(p_patch ->> 'digest_time');
      if v_time_text !~ '^([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$' then
        raise exception 'invalid_payload';
      end if;
      v_time := v_time_text::time;
    else
      raise exception 'invalid_payload';
    end if;
    if v_time is distinct from v_old.digest_time then
      v_changed_fields := array_append(v_changed_fields, 'digest_time');
    end if;
    v_digest_time := v_time;
  end if;

  if p_patch ? 'alert_email' then
    if jsonb_typeof(p_patch -> 'alert_email') = 'null' then
      v_alert_email := null;
    elsif jsonb_typeof(p_patch -> 'alert_email') = 'string' then
      v_alert_email := nullif(btrim(p_patch ->> 'alert_email'), '');
      if v_alert_email is not null
         and (length(v_alert_email) > 320
              or v_alert_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') then
        raise exception 'invalid_payload';
      end if;
    else
      raise exception 'invalid_payload';
    end if;
    if v_alert_email is distinct from v_old.alert_email then
      v_changed_fields := array_append(v_changed_fields, 'alert_email');
    end if;
  end if;

  if p_patch ? 'alert_whatsapp' then
    if jsonb_typeof(p_patch -> 'alert_whatsapp') = 'null' then
      v_alert_whatsapp := null;
    elsif jsonb_typeof(p_patch -> 'alert_whatsapp') = 'string' then
      v_alert_whatsapp := nullif(btrim(p_patch ->> 'alert_whatsapp'), '');
      if v_alert_whatsapp is not null and length(v_alert_whatsapp) > 40 then
        raise exception 'invalid_payload';
      end if;
    else
      raise exception 'invalid_payload';
    end if;
    if v_alert_whatsapp is distinct from v_old.alert_whatsapp then
      v_changed_fields := array_append(v_changed_fields, 'alert_whatsapp');
    end if;
  end if;

  if p_patch ? 'low_balance_amount' then
    if jsonb_typeof(p_patch -> 'low_balance_amount') = 'null' then
      v_low_balance := null;
    elsif jsonb_typeof(p_patch -> 'low_balance_amount') = 'number' then
      v_num := (p_patch ->> 'low_balance_amount')::numeric;
      if v_num < 0 or v_num > 9999999 then
        raise exception 'invalid_payload';
      end if;
      v_low_balance := v_num;
    else
      raise exception 'invalid_payload';
    end if;
    if v_low_balance is distinct from v_old.low_balance_amount then
      v_changed_fields := array_append(v_changed_fields, 'low_balance_amount');
    end if;
  end if;

  if p_patch ? 'negative_grace' then
    if jsonb_typeof(p_patch -> 'negative_grace') = 'null' then
      v_negative_grace := null;
    elsif jsonb_typeof(p_patch -> 'negative_grace') = 'number' then
      v_num := (p_patch ->> 'negative_grace')::numeric;
      if v_num < 0 or v_num > 9999999 then
        raise exception 'invalid_payload';
      end if;
      v_negative_grace := v_num;
    else
      raise exception 'invalid_payload';
    end if;
    if v_negative_grace is distinct from v_old.negative_grace then
      v_changed_fields := array_append(v_changed_fields, 'negative_grace');
    end if;
  end if;

  if p_patch ? 'mask_pii' then
    if jsonb_typeof(p_patch -> 'mask_pii') <> 'boolean' then
      raise exception 'invalid_payload';
    end if;
    v_bool := (p_patch ->> 'mask_pii')::boolean;
    if v_bool is distinct from v_old.mask_pii then
      v_changed_fields := array_append(v_changed_fields, 'mask_pii');
    end if;
    v_mask_pii := v_bool;
  end if;

  -- Effective callback_auto_enabled completeness (checked after applying the
  -- patch to the existing values).
  if v_callback_auto is true then
    if v_callback_start is null
       or v_callback_end is null
       or v_callback_days is null
       or cardinality(v_callback_days) = 0
       or v_callback_max_attempts is null
       or v_callback_gap_minutes is null
       or v_callback_max_days_ahead is null then
      raise exception 'invalid_payload';
    end if;
  end if;

  if cardinality(v_changed_fields) = 0 then
    return jsonb_build_object(
      'ok', true,
      'changed', false,
      'changed_fields', '[]'::jsonb
    );
  end if;

  update public.settings s
     set languages = v_languages,
         callback_auto_enabled = v_callback_auto,
         callback_start = v_callback_start,
         callback_end = v_callback_end,
         callback_days = v_callback_days,
         callback_max_attempts = v_callback_max_attempts,
         callback_gap_minutes = v_callback_gap_minutes,
         callback_max_days_ahead = v_callback_max_days_ahead,
         callback_default_time = v_callback_default_time,
         sla_hours = v_sla_hours,
         merge_tickets_hours = v_merge_hours,
         missed_call_task = v_missed,
         scoring = v_scoring,
         audio_mode = v_audio_mode,
         audio_archive_cap_mb = v_audio_cap,
         digest_enabled = v_digest_enabled,
         digest_time = v_digest_time,
         alert_email = v_alert_email,
         alert_whatsapp = v_alert_whatsapp,
         low_balance_amount = v_low_balance,
         negative_grace = v_negative_grace,
         mask_pii = v_mask_pii
   where s.id = 1;

  insert into public.audit_log (user_id, action, entity, entity_id, before, after)
  values (
    p_actor,
    'settings_update',
    'settings',
    '1',
    null,
    jsonb_build_object('changed_fields', to_jsonb(v_changed_fields))
  );

  return jsonb_build_object(
    'ok', true,
    'changed', true,
    'changed_fields', to_jsonb(v_changed_fields)
  );
end;
$$;

revoke all on function public.update_settings(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.update_settings(uuid, jsonb) to service_role;

-- ----------------------------------------------------------------------------
-- update_agent_modes(p_actor uuid, p_start_hook_mode text,
-- p_ticket_tool_mode text) -> jsonb
-- Admin/manager agent switches (UI-10, LIVE-07). start_hook_mode in
-- off|lite|full, ticket_tool_mode in on|lite. No-op changed=false with no
-- audit. Audit agent_modes_update stores the two modes only.
-- ----------------------------------------------------------------------------
create or replace function public.update_agent_modes(p_actor uuid, p_start_hook_mode text, p_ticket_tool_mode text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor public.profiles%rowtype;
  v_old public.settings%rowtype;
  v_start text;
  v_ticket text;
begin
  v_actor := public.require_dashboard_actor(p_actor, array['admin', 'manager']);
  perform pg_catalog.set_config('app.actor_id', v_actor.id::text, true);

  v_start := lower(btrim(coalesce(p_start_hook_mode, '')));
  if v_start not in ('off', 'lite', 'full') then
    raise exception 'invalid_payload';
  end if;

  v_ticket := lower(btrim(coalesce(p_ticket_tool_mode, '')));
  if v_ticket not in ('on', 'lite') then
    raise exception 'invalid_payload';
  end if;

  select *
    into v_old
    from public.settings s
   where s.id = 1
     for update;

  if not found then
    raise exception 'invalid_payload';
  end if;

  if v_old.start_hook_mode = v_start and v_old.ticket_tool_mode = v_ticket then
    return jsonb_build_object(
      'ok', true,
      'changed', false,
      'start_hook_mode', v_start,
      'ticket_tool_mode', v_ticket
    );
  end if;

  update public.settings s
     set start_hook_mode = v_start,
         ticket_tool_mode = v_ticket
   where s.id = 1;

  insert into public.audit_log (user_id, action, entity, entity_id, before, after)
  values (
    p_actor,
    'agent_modes_update',
    'settings',
    '1',
    jsonb_build_object(
      'start_hook_mode', v_old.start_hook_mode,
      'ticket_tool_mode', v_old.ticket_tool_mode
    ),
    jsonb_build_object(
      'start_hook_mode', v_start,
      'ticket_tool_mode', v_ticket
    )
  );

  return jsonb_build_object(
    'ok', true,
    'changed', true,
    'start_hook_mode', v_start,
    'ticket_tool_mode', v_ticket
  );
end;
$$;

revoke all on function public.update_agent_modes(uuid, text, text) from public, anon, authenticated;
grant execute on function public.update_agent_modes(uuid, text, text) to service_role;

-- ----------------------------------------------------------------------------
-- save_user_profile(p_actor uuid, p_user_id uuid, p_patch jsonb) -> jsonb
-- Admin ONLY user/profile create/update (UI-13, users-admin). Keys: full_name
-- (null/trimmed<=200), role (admin|manager|agent|viewer), active (boolean);
-- at least one key required. Existing profile: self role/active changes raise
-- self_change_forbidden; demoting/deactivating the last active admin raises
-- last_admin_required. Insert when missing (FK to auth.users maps unknown user
-- to user_not_found). Audit user_create/user_update stores changed field names
-- and role/active booleans only - never full_name or email.
-- ----------------------------------------------------------------------------
create or replace function public.save_user_profile(p_actor uuid, p_user_id uuid, p_patch jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor public.profiles%rowtype;
  v_old public.profiles%rowtype;
  v_row public.profiles%rowtype;
  v_key text;
  v_key_count int := 0;
  v_has_full_name boolean := false;
  v_full_name text;
  v_has_role boolean := false;
  v_role text;
  v_has_active boolean := false;
  v_active boolean;
  v_new_role text;
  v_new_active boolean;
  v_other_admins int;
  v_changed boolean;
  v_result_changed boolean;
  v_changed_fields jsonb;
begin
  v_actor := public.require_dashboard_actor(p_actor, array['admin']);
  perform pg_catalog.set_config('app.actor_id', v_actor.id::text, true);

  if p_user_id is null then
    raise exception 'invalid_payload';
  end if;
  if p_patch is null or jsonb_typeof(p_patch) <> 'object' then
    raise exception 'invalid_payload';
  end if;

  for v_key in
    select k
      from jsonb_object_keys(p_patch) as t(k)
  loop
    v_key_count := v_key_count + 1;
    if v_key not in ('full_name', 'role', 'active') then
      raise exception 'invalid_payload';
    end if;
  end loop;

  if v_key_count = 0 then
    raise exception 'invalid_payload';
  end if;

  if p_patch ? 'full_name' then
    if jsonb_typeof(p_patch -> 'full_name') = 'null' then
      v_full_name := null;
    elsif jsonb_typeof(p_patch -> 'full_name') = 'string' then
      v_full_name := nullif(btrim(p_patch ->> 'full_name'), '');
      if v_full_name is not null and length(v_full_name) > 200 then
        raise exception 'invalid_payload';
      end if;
    else
      raise exception 'invalid_payload';
    end if;
    v_has_full_name := true;
  end if;

  if p_patch ? 'role' then
    if jsonb_typeof(p_patch -> 'role') <> 'string' then
      raise exception 'invalid_payload';
    end if;
    v_role := lower(btrim(p_patch ->> 'role'));
    if v_role not in ('admin', 'manager', 'agent', 'viewer') then
      raise exception 'invalid_payload';
    end if;
    v_has_role := true;
  end if;

  if p_patch ? 'active' then
    if jsonb_typeof(p_patch -> 'active') <> 'boolean' then
      raise exception 'invalid_payload';
    end if;
    v_active := (p_patch ->> 'active')::boolean;
    v_has_active := true;
  end if;

  select *
    into v_old
    from public.profiles p
   where p.id = p_user_id
     for update;

  if found then
    v_new_role := case when v_has_role then v_role else v_old.role::text end;
    v_new_active := case when v_has_active then v_active else coalesce(v_old.active, false) end;

    -- Last active admin guard (evaluated before self-change so both errors are
    -- observable for the single remaining admin).
    if v_old.role::text = 'admin'
       and coalesce(v_old.active, false) is true
       and (v_new_role <> 'admin' or v_new_active is not true) then
      select count(*)::int
        into v_other_admins
        from public.profiles p
       where p.id <> p_user_id
         and p.role = 'admin'
         and p.active = true;
      if v_other_admins = 0 then
        raise exception 'last_admin_required';
      end if;
    end if;

    if p_user_id = p_actor
       and ((v_has_role and v_role is distinct from v_old.role::text)
            or (v_has_active and v_active is distinct from v_old.active)) then
      raise exception 'self_change_forbidden';
    end if;

    v_changed :=
      (v_has_full_name and v_full_name is distinct from v_old.full_name)
      or (v_has_role and v_role is distinct from v_old.role::text)
      or (v_has_active and v_active is distinct from v_old.active);

    if not v_changed then
      v_row := v_old;
      v_result_changed := false;
    else
      update public.profiles p
         set full_name = case when v_has_full_name then v_full_name else p.full_name end,
             role = case when v_has_role then v_role::public.user_role else p.role end,
             active = case when v_has_active then v_active else p.active end
       where p.id = p_user_id
      returning * into v_row;

      v_result_changed := true;
      v_changed_fields := (
        select coalesce(jsonb_agg(k order by k), '[]'::jsonb)
          from jsonb_object_keys(p_patch) as t(k)
      );

      insert into public.audit_log (user_id, action, entity, entity_id, before, after)
      values (
        p_actor,
        'user_update',
        'user',
        p_user_id::text,
        jsonb_build_object(
          'role', v_old.role::text,
          'active', coalesce(v_old.active, false)
        ),
        jsonb_build_object(
          'changed_fields', v_changed_fields,
          'role', v_row.role::text,
          'active', coalesce(v_row.active, false)
        )
      );
    end if;
  else
    begin
      insert into public.profiles (id, full_name, role, active)
      values (
        p_user_id,
        case when v_has_full_name then v_full_name else null end,
        coalesce(v_role, 'viewer')::public.user_role,
        coalesce(v_active, true)
      )
      returning * into v_row;
    exception when foreign_key_violation then
      raise exception 'user_not_found' using errcode = 'P0002';
    end;

    v_result_changed := true;
    v_changed_fields := (
      select coalesce(jsonb_agg(k order by k), '[]'::jsonb)
        from jsonb_object_keys(p_patch) as t(k)
    );

    insert into public.audit_log (user_id, action, entity, entity_id, before, after)
    values (
      p_actor,
      'user_create',
      'user',
      p_user_id::text,
      null,
      jsonb_build_object(
        'changed_fields', v_changed_fields,
        'role', v_row.role::text,
        'active', coalesce(v_row.active, false)
      )
    );
  end if;

  return jsonb_build_object(
    'ok', true,
    'changed', v_result_changed,
    'profile', jsonb_build_object(
      'id', v_row.id,
      'full_name', v_row.full_name,
      'role', v_row.role::text,
      'active', coalesce(v_row.active, false),
      'created_at', v_row.created_at
    )
  );
end;
$$;

revoke all on function public.save_user_profile(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.save_user_profile(uuid, uuid, jsonb) to service_role;

-- ----------------------------------------------------------------------------
-- apply_deployment_step(p_actor uuid, p_step jsonb) -> jsonb
-- Admin/manager deployment step log (UI-10, OPS-02). Strict keys: step in
-- sync|pause|resume|update_version|release|rollback|active_patch, status in
-- succeeded|failed, deployment_id<=200, optional strategy null|pause_resume|
-- active_patch, positive-int or null versions, <=40 or null statuses,
-- current_call_count>=0 or null, error_code null|[a-z0-9_]{1,64}, note<=500.
-- Inserts audit_log action deployment_<step>, entity='deployment',
-- entity_id=deployment_id with versions/statuses/strategy/current_call_count/
-- error_code/step/status and no PII (note_present boolean only). When status
-- is succeeded updates settings.deployment_status (observed_status else
-- paused for pause / active for resume|release|rollback), deployment_app_version
-- (observed_app_version else to_app_version) and deployment_synced_at=
-- pg_catalog.now(). Failed steps leave settings unchanged. Never writes
-- active_version_patch_verified.
-- ----------------------------------------------------------------------------
create or replace function public.apply_deployment_step(p_actor uuid, p_step jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor public.profiles%rowtype;
  v_key text;
  v_step_text text;
  v_status text;
  v_deployment_id text;
  v_strategy text;
  v_from_version int;
  v_to_version int;
  v_observed_version int;
  v_from_status text;
  v_to_status text;
  v_observed_status text;
  v_call_count int;
  v_error_code text;
  v_note text;
  v_settings public.settings%rowtype;
  v_new_status text;
  v_new_version int;
  v_deploy_status text;
  v_deploy_version int;
  v_deploy_synced timestamptz;
begin
  v_actor := public.require_dashboard_actor(p_actor, array['admin', 'manager']);
  perform pg_catalog.set_config('app.actor_id', v_actor.id::text, true);

  if p_step is null or jsonb_typeof(p_step) <> 'object' then
    raise exception 'invalid_payload';
  end if;

  for v_key in
    select k
      from jsonb_object_keys(p_step) as t(k)
  loop
    if v_key not in (
      'step', 'status', 'deployment_id', 'strategy', 'from_app_version',
      'to_app_version', 'observed_app_version', 'from_status', 'to_status',
      'observed_status', 'current_call_count', 'error_code', 'note'
    ) then
      raise exception 'invalid_payload';
    end if;
  end loop;

  if not (p_step ? 'step') or jsonb_typeof(p_step -> 'step') <> 'string' then
    raise exception 'invalid_payload';
  end if;
  v_step_text := lower(btrim(p_step ->> 'step'));
  if v_step_text not in (
    'sync', 'pause', 'resume', 'update_version', 'release', 'rollback',
    'active_patch'
  ) then
    raise exception 'invalid_payload';
  end if;

  if not (p_step ? 'status') or jsonb_typeof(p_step -> 'status') <> 'string' then
    raise exception 'invalid_payload';
  end if;
  v_status := lower(btrim(p_step ->> 'status'));
  if v_status not in ('succeeded', 'failed') then
    raise exception 'invalid_payload';
  end if;

  if not (p_step ? 'deployment_id')
     or jsonb_typeof(p_step -> 'deployment_id') <> 'string' then
    raise exception 'invalid_payload';
  end if;
  v_deployment_id := nullif(btrim(p_step ->> 'deployment_id'), '');
  if v_deployment_id is null or length(v_deployment_id) > 200 then
    raise exception 'invalid_payload';
  end if;

  v_strategy := null;
  if p_step ? 'strategy' then
    if jsonb_typeof(p_step -> 'strategy') = 'null' then
      v_strategy := null;
    elsif jsonb_typeof(p_step -> 'strategy') = 'string' then
      v_strategy := lower(btrim(p_step ->> 'strategy'));
      if v_strategy not in ('pause_resume', 'active_patch') then
        raise exception 'invalid_payload';
      end if;
    else
      raise exception 'invalid_payload';
    end if;
  end if;

  v_from_version := null;
  if p_step ? 'from_app_version' then
    if jsonb_typeof(p_step -> 'from_app_version') = 'null' then
      v_from_version := null;
    elsif jsonb_typeof(p_step -> 'from_app_version') = 'number'
          and (p_step ->> 'from_app_version') ~ '^[1-9][0-9]{0,8}$' then
      v_from_version := (p_step ->> 'from_app_version')::int;
    else
      raise exception 'invalid_payload';
    end if;
  end if;

  v_to_version := null;
  if p_step ? 'to_app_version' then
    if jsonb_typeof(p_step -> 'to_app_version') = 'null' then
      v_to_version := null;
    elsif jsonb_typeof(p_step -> 'to_app_version') = 'number'
          and (p_step ->> 'to_app_version') ~ '^[1-9][0-9]{0,8}$' then
      v_to_version := (p_step ->> 'to_app_version')::int;
    else
      raise exception 'invalid_payload';
    end if;
  end if;

  v_observed_version := null;
  if p_step ? 'observed_app_version' then
    if jsonb_typeof(p_step -> 'observed_app_version') = 'null' then
      v_observed_version := null;
    elsif jsonb_typeof(p_step -> 'observed_app_version') = 'number'
          and (p_step ->> 'observed_app_version') ~ '^[1-9][0-9]{0,8}$' then
      v_observed_version := (p_step ->> 'observed_app_version')::int;
    else
      raise exception 'invalid_payload';
    end if;
  end if;

  v_from_status := null;
  if p_step ? 'from_status' then
    if jsonb_typeof(p_step -> 'from_status') = 'null' then
      v_from_status := null;
    elsif jsonb_typeof(p_step -> 'from_status') = 'string' then
      v_from_status := nullif(btrim(p_step ->> 'from_status'), '');
      if v_from_status is not null and length(v_from_status) > 40 then
        raise exception 'invalid_payload';
      end if;
    else
      raise exception 'invalid_payload';
    end if;
  end if;

  v_to_status := null;
  if p_step ? 'to_status' then
    if jsonb_typeof(p_step -> 'to_status') = 'null' then
      v_to_status := null;
    elsif jsonb_typeof(p_step -> 'to_status') = 'string' then
      v_to_status := nullif(btrim(p_step ->> 'to_status'), '');
      if v_to_status is not null and length(v_to_status) > 40 then
        raise exception 'invalid_payload';
      end if;
    else
      raise exception 'invalid_payload';
    end if;
  end if;

  v_observed_status := null;
  if p_step ? 'observed_status' then
    if jsonb_typeof(p_step -> 'observed_status') = 'null' then
      v_observed_status := null;
    elsif jsonb_typeof(p_step -> 'observed_status') = 'string' then
      v_observed_status := nullif(btrim(p_step ->> 'observed_status'), '');
      if v_observed_status is not null and length(v_observed_status) > 40 then
        raise exception 'invalid_payload';
      end if;
    else
      raise exception 'invalid_payload';
    end if;
  end if;

  v_call_count := null;
  if p_step ? 'current_call_count' then
    if jsonb_typeof(p_step -> 'current_call_count') = 'null' then
      v_call_count := null;
    elsif jsonb_typeof(p_step -> 'current_call_count') = 'number'
          and (p_step ->> 'current_call_count') ~ '^[0-9]{1,9}$' then
      v_call_count := (p_step ->> 'current_call_count')::int;
    else
      raise exception 'invalid_payload';
    end if;
  end if;

  v_error_code := null;
  if p_step ? 'error_code' then
    if jsonb_typeof(p_step -> 'error_code') = 'null' then
      v_error_code := null;
    elsif jsonb_typeof(p_step -> 'error_code') = 'string' then
      v_error_code := btrim(p_step ->> 'error_code');
      if v_error_code !~ '^[a-z0-9_]{1,64}$' then
        raise exception 'invalid_payload';
      end if;
    else
      raise exception 'invalid_payload';
    end if;
  end if;

  v_note := null;
  if p_step ? 'note' then
    if jsonb_typeof(p_step -> 'note') = 'null' then
      v_note := null;
    elsif jsonb_typeof(p_step -> 'note') = 'string' then
      v_note := nullif(btrim(p_step ->> 'note'), '');
      if v_note is not null and length(v_note) > 500 then
        raise exception 'invalid_payload';
      end if;
    else
      raise exception 'invalid_payload';
    end if;
  end if;

  insert into public.audit_log (user_id, action, entity, entity_id, before, after)
  values (
    p_actor,
    'deployment_' || v_step_text,
    'deployment',
    v_deployment_id,
    jsonb_build_object(
      'from_app_version', v_from_version,
      'from_status', v_from_status
    ),
    jsonb_build_object(
      'step', v_step_text,
      'status', v_status,
      'strategy', v_strategy,
      'to_app_version', v_to_version,
      'observed_app_version', v_observed_version,
      'to_status', v_to_status,
      'observed_status', v_observed_status,
      'current_call_count', v_call_count,
      'error_code', v_error_code,
      'note_present', v_note is not null
    )
  );

  select *
    into v_settings
    from public.settings s
   where s.id = 1
     for update;

  if not found then
    raise exception 'invalid_payload';
  end if;

  if v_status = 'succeeded' then
    v_new_status := coalesce(
      v_observed_status,
      case v_step_text
        when 'pause' then 'paused'
        when 'resume' then 'active'
        when 'release' then 'active'
        when 'rollback' then 'active'
        else null
      end,
      v_settings.deployment_status
    );
    v_new_version := coalesce(
      v_observed_version,
      v_to_version,
      v_settings.deployment_app_version
    );

    update public.settings s
       set deployment_status = v_new_status,
           deployment_app_version = v_new_version,
           deployment_synced_at = pg_catalog.now()
     where s.id = 1
    returning * into v_settings;
  end if;

  v_deploy_status := v_settings.deployment_status;
  v_deploy_version := v_settings.deployment_app_version;
  v_deploy_synced := v_settings.deployment_synced_at;

  return jsonb_build_object(
    'ok', true,
    'step', v_step_text,
    'status', v_status,
    'deployment', jsonb_build_object(
      'status', v_deploy_status,
      'app_version', v_deploy_version,
      'synced_at', v_deploy_synced
    )
  );
end;
$$;

revoke all on function public.apply_deployment_step(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.apply_deployment_step(uuid, jsonb) to service_role;

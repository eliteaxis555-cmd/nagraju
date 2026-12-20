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
      v_pack_sizes := array(select jsonb_array_elements_text(v_elem -> 'pack_sizes'));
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

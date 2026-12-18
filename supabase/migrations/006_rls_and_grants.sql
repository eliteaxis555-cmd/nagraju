-- ============================================================================
-- 006_rls_and_grants.sql
-- Phase 1 - Day-0 Setup, Secure Schema & Seed Foundation
-- Paste order: 6 (run after 005_idempotency_and_triggers.sql)
--
-- Locks down every table created in 002_core_identity.sql,
-- 003_catalog_and_branches.sql and 004_operational_tables.sql (23 tables):
-- row level security policies + least-privilege grants per D-13 / SEC-01 /
-- SEC-02 / SEC-03 groundwork.
--
-- ROLE MATRIX (D-13):
--   profiles       - active signed-in users read; a user updates only their
--                    own row's safe field full_name; managers/admins update
--                    role/active. guard_profiles_privileged_columns() BEFORE
--                    UPDATE trigger rejects id/role/active changes by a
--                    non-manager on any row (including their own), with a
--                    service_role bypass via auth.role() = 'service_role'.
--                    It also bypasses for current_user in ('postgres',
--                    'supabase_admin') so the project owner can change
--                    profiles.role/active in the SQL Editor; PostgREST runs
--                    as authenticator then SETs ROLE authenticated/anon/
--                    service_role, so API writers never reach that bypass.
--   settings       - active users read; managers/admins write.
--   rates, agents, agent_versions, business_hours, holidays, branches,
--   catalog_items, staff_directory
--                  - active users read; managers/admins write.
--   catalog_changes, audit_log, job_runs, notifications
--                  - append-by-system: managers/admins read only; no
--                    authenticated INSERT (later Edge Functions use the
--                    service role).
--   contacts       - base-table SELECT only for active non-viewer roles
--                    (admin/manager/agent) so a viewer raw PostgREST SELECT
--                    (including phone_e164) matches zero rows; managers/
--                    admins write; viewers read only v_contacts_masked (007).
--   contact_notes  - active users read; managers/admins write; agents INSERT
--                    notes only (no update/delete); no standalone delete.
--   tickets        - active users read; managers/admins full write; agents
--                    UPDATE only rows where assigned_to = auth.uid() and
--                    INSERT nothing via PostgREST (ticket creation is
--                    service-role/tool only).
--   ticket_events  - active users read; managers/admins and agents (on a
--                    ticket they may update) INSERT events only.
--   followups      - base-table SELECT only for active non-viewer roles
--                    (viewer raw SELECT returns zero rows); managers/admins
--                    write only; agents hold no write privilege on followups.
--   calls          - base-table SELECT only for active non-viewer roles;
--                    viewers read only v_calls_masked (007).
--   wallet_entries - active users read under is_active_user(); v_wallet
--                    (security_invoker from 004) is gated by this policy.
--   webhook_events, tool_requests
--                  - base-table SELECT only for active non-viewer roles
--                    because payload/request/response are raw Sarvam JSON
--                    holding E.164 numbers and transcripts; viewers get zero
--                    rows and no masked view exposes them (SEC-02).
--
-- SERVICE-ROLE-ONLY WRITE TABLES (SEC-01): calls, wallet_entries,
-- webhook_events, tool_requests. Only the service role (Edge Functions)
-- writes these: NO insert/update/delete policy and NO insert/update/delete
-- grant for anon or authenticated exists on these four tables, so an
-- authenticated write fails at grants before policy is even consulted.
--
-- Every read policy is gated on public.is_active_user() so inactive or
-- signed-out users match no rows (no grace window). A viewer receives caller
-- phone numbers only through the masked views in 007 (query-layer masking,
-- never React). anon holds no privileges anywhere: tables, views and
-- sequences are all revoked from public/anon/authenticated first, and
-- sequences created by bigserial/serial columns grant only USAGE + SELECT to
-- authenticated (so inserts into bigserial tables allowed by policy work).
--
-- Re-runnable: every policy is dropped IF EXISTS first and recreated; the
-- trigger is dropped IF EXISTS first; REVOKE/GRANT statements are idempotent
-- (D-02). service_role keeps platform defaults untouched. No INSERT data rows
-- live in this file.
--
-- Expected result: "Success. No rows returned" on a fresh project. Re-running
-- the file also succeeds (NOTICEs only).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- profiles: active users read; own row update; managers/admins update
-- role/active is enforced by the guard trigger below plus the manager policy
-- ----------------------------------------------------------------------------
drop policy if exists profiles_select_active on public.profiles;
create policy profiles_select_active on public.profiles
  for select to authenticated
  using (public.is_active_user());

drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles
  for update to authenticated
  using (id = auth.uid() and public.is_active_user())
  with check (id = auth.uid() and public.is_active_user());

drop policy if exists profiles_update_managers on public.profiles;
create policy profiles_update_managers on public.profiles
  for update to authenticated
  using (public.is_active_user() and public.current_profile_role() in ('admin', 'manager'))
  with check (public.is_active_user() and public.current_profile_role() in ('admin', 'manager'));

-- Privileged-column guard: id, role and active may only change when the
-- caller is an admin/manager. A plain own-row UPDATE policy plus the table
-- UPDATE grant cannot separate own-row writers from managers, so this trigger
-- (not column grants) carries the rule. service_role bypasses it so Edge
-- Functions keep working, and current_user in ('postgres', 'supabase_admin')
-- bypasses it so the project owner can promote/demote/deactivate profiles in
-- the SQL Editor (PostgREST never runs as postgres, so API writers still hit
-- the guard).
create or replace function public.guard_profiles_privileged_columns()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if auth.role() = 'service_role'
     or current_user in ('postgres', 'supabase_admin') then
    return new;
  end if;
  if new.id is distinct from old.id
     or new.role is distinct from old.role
     or new.active is distinct from old.active then
    if public.current_profile_role() is null
       or public.current_profile_role() not in ('admin', 'manager') then
      raise exception 'profiles privileged columns (id, role, active) may only be changed by an admin or manager'
        using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_guard_privileged_columns on public.profiles;
create trigger profiles_guard_privileged_columns
  before update on public.profiles
  for each row
  execute function public.guard_profiles_privileged_columns();

-- ----------------------------------------------------------------------------
-- settings: active users read; managers/admins write
-- ----------------------------------------------------------------------------
drop policy if exists settings_select_active on public.settings;
create policy settings_select_active on public.settings
  for select to authenticated
  using (public.is_active_user());

drop policy if exists settings_insert_managers on public.settings;
create policy settings_insert_managers on public.settings
  for insert to authenticated
  with check (public.is_active_user() and public.current_profile_role() in ('admin', 'manager'));

drop policy if exists settings_update_managers on public.settings;
create policy settings_update_managers on public.settings
  for update to authenticated
  using (public.is_active_user() and public.current_profile_role() in ('admin', 'manager'))
  with check (public.is_active_user() and public.current_profile_role() in ('admin', 'manager'));

drop policy if exists settings_delete_managers on public.settings;
create policy settings_delete_managers on public.settings
  for delete to authenticated
  using (public.is_active_user() and public.current_profile_role() in ('admin', 'manager'));

-- ----------------------------------------------------------------------------
-- rates: active users read; managers/admins write
-- ----------------------------------------------------------------------------
drop policy if exists rates_select_active on public.rates;
create policy rates_select_active on public.rates
  for select to authenticated
  using (public.is_active_user());

drop policy if exists rates_insert_managers on public.rates;
create policy rates_insert_managers on public.rates
  for insert to authenticated
  with check (public.is_active_user() and public.current_profile_role() in ('admin', 'manager'));

drop policy if exists rates_update_managers on public.rates;
create policy rates_update_managers on public.rates
  for update to authenticated
  using (public.is_active_user() and public.current_profile_role() in ('admin', 'manager'))
  with check (public.is_active_user() and public.current_profile_role() in ('admin', 'manager'));

drop policy if exists rates_delete_managers on public.rates;
create policy rates_delete_managers on public.rates
  for delete to authenticated
  using (public.is_active_user() and public.current_profile_role() in ('admin', 'manager'));

-- ----------------------------------------------------------------------------
-- agents: active users read; managers/admins write
-- ----------------------------------------------------------------------------
drop policy if exists agents_select_active on public.agents;
create policy agents_select_active on public.agents
  for select to authenticated
  using (public.is_active_user());

drop policy if exists agents_insert_managers on public.agents;
create policy agents_insert_managers on public.agents
  for insert to authenticated
  with check (public.is_active_user() and public.current_profile_role() in ('admin', 'manager'));

drop policy if exists agents_update_managers on public.agents;
create policy agents_update_managers on public.agents
  for update to authenticated
  using (public.is_active_user() and public.current_profile_role() in ('admin', 'manager'))
  with check (public.is_active_user() and public.current_profile_role() in ('admin', 'manager'));

drop policy if exists agents_delete_managers on public.agents;
create policy agents_delete_managers on public.agents
  for delete to authenticated
  using (public.is_active_user() and public.current_profile_role() in ('admin', 'manager'));

-- ----------------------------------------------------------------------------
-- agent_versions: active users read; managers/admins write
-- ----------------------------------------------------------------------------
drop policy if exists agent_versions_select_active on public.agent_versions;
create policy agent_versions_select_active on public.agent_versions
  for select to authenticated
  using (public.is_active_user());

drop policy if exists agent_versions_insert_managers on public.agent_versions;
create policy agent_versions_insert_managers on public.agent_versions
  for insert to authenticated
  with check (public.is_active_user() and public.current_profile_role() in ('admin', 'manager'));

drop policy if exists agent_versions_update_managers on public.agent_versions;
create policy agent_versions_update_managers on public.agent_versions
  for update to authenticated
  using (public.is_active_user() and public.current_profile_role() in ('admin', 'manager'))
  with check (public.is_active_user() and public.current_profile_role() in ('admin', 'manager'));

drop policy if exists agent_versions_delete_managers on public.agent_versions;
create policy agent_versions_delete_managers on public.agent_versions
  for delete to authenticated
  using (public.is_active_user() and public.current_profile_role() in ('admin', 'manager'));

-- ----------------------------------------------------------------------------
-- business_hours: active users read; managers/admins write
-- ----------------------------------------------------------------------------
drop policy if exists business_hours_select_active on public.business_hours;
create policy business_hours_select_active on public.business_hours
  for select to authenticated
  using (public.is_active_user());

drop policy if exists business_hours_insert_managers on public.business_hours;
create policy business_hours_insert_managers on public.business_hours
  for insert to authenticated
  with check (public.is_active_user() and public.current_profile_role() in ('admin', 'manager'));

drop policy if exists business_hours_update_managers on public.business_hours;
create policy business_hours_update_managers on public.business_hours
  for update to authenticated
  using (public.is_active_user() and public.current_profile_role() in ('admin', 'manager'))
  with check (public.is_active_user() and public.current_profile_role() in ('admin', 'manager'));

drop policy if exists business_hours_delete_managers on public.business_hours;
create policy business_hours_delete_managers on public.business_hours
  for delete to authenticated
  using (public.is_active_user() and public.current_profile_role() in ('admin', 'manager'));

-- ----------------------------------------------------------------------------
-- holidays: active users read; managers/admins write
-- ----------------------------------------------------------------------------
drop policy if exists holidays_select_active on public.holidays;
create policy holidays_select_active on public.holidays
  for select to authenticated
  using (public.is_active_user());

drop policy if exists holidays_insert_managers on public.holidays;
create policy holidays_insert_managers on public.holidays
  for insert to authenticated
  with check (public.is_active_user() and public.current_profile_role() in ('admin', 'manager'));

drop policy if exists holidays_update_managers on public.holidays;
create policy holidays_update_managers on public.holidays
  for update to authenticated
  using (public.is_active_user() and public.current_profile_role() in ('admin', 'manager'))
  with check (public.is_active_user() and public.current_profile_role() in ('admin', 'manager'));

drop policy if exists holidays_delete_managers on public.holidays;
create policy holidays_delete_managers on public.holidays
  for delete to authenticated
  using (public.is_active_user() and public.current_profile_role() in ('admin', 'manager'));

-- ----------------------------------------------------------------------------
-- branches: active users read; managers/admins write
-- ----------------------------------------------------------------------------
drop policy if exists branches_select_active on public.branches;
create policy branches_select_active on public.branches
  for select to authenticated
  using (public.is_active_user());

drop policy if exists branches_insert_managers on public.branches;
create policy branches_insert_managers on public.branches
  for insert to authenticated
  with check (public.is_active_user() and public.current_profile_role() in ('admin', 'manager'));

drop policy if exists branches_update_managers on public.branches;
create policy branches_update_managers on public.branches
  for update to authenticated
  using (public.is_active_user() and public.current_profile_role() in ('admin', 'manager'))
  with check (public.is_active_user() and public.current_profile_role() in ('admin', 'manager'));

drop policy if exists branches_delete_managers on public.branches;
create policy branches_delete_managers on public.branches
  for delete to authenticated
  using (public.is_active_user() and public.current_profile_role() in ('admin', 'manager'));

-- ----------------------------------------------------------------------------
-- catalog_items: active users read; managers/admins write
-- ----------------------------------------------------------------------------
drop policy if exists catalog_items_select_active on public.catalog_items;
create policy catalog_items_select_active on public.catalog_items
  for select to authenticated
  using (public.is_active_user());

drop policy if exists catalog_items_insert_managers on public.catalog_items;
create policy catalog_items_insert_managers on public.catalog_items
  for insert to authenticated
  with check (public.is_active_user() and public.current_profile_role() in ('admin', 'manager'));

drop policy if exists catalog_items_update_managers on public.catalog_items;
create policy catalog_items_update_managers on public.catalog_items
  for update to authenticated
  using (public.is_active_user() and public.current_profile_role() in ('admin', 'manager'))
  with check (public.is_active_user() and public.current_profile_role() in ('admin', 'manager'));

drop policy if exists catalog_items_delete_managers on public.catalog_items;
create policy catalog_items_delete_managers on public.catalog_items
  for delete to authenticated
  using (public.is_active_user() and public.current_profile_role() in ('admin', 'manager'));

-- ----------------------------------------------------------------------------
-- catalog_changes: append-by-system - managers/admins read only, no
-- authenticated INSERT (Edge Functions write with the service role)
-- ----------------------------------------------------------------------------
drop policy if exists catalog_changes_select_managers on public.catalog_changes;
create policy catalog_changes_select_managers on public.catalog_changes
  for select to authenticated
  using (public.is_active_user() and public.current_profile_role() in ('admin', 'manager'));

-- ----------------------------------------------------------------------------
-- staff_directory: active users read; managers/admins write
-- ----------------------------------------------------------------------------
drop policy if exists staff_directory_select_active on public.staff_directory;
create policy staff_directory_select_active on public.staff_directory
  for select to authenticated
  using (public.is_active_user());

drop policy if exists staff_directory_insert_managers on public.staff_directory;
create policy staff_directory_insert_managers on public.staff_directory
  for insert to authenticated
  with check (public.is_active_user() and public.current_profile_role() in ('admin', 'manager'));

drop policy if exists staff_directory_update_managers on public.staff_directory;
create policy staff_directory_update_managers on public.staff_directory
  for update to authenticated
  using (public.is_active_user() and public.current_profile_role() in ('admin', 'manager'))
  with check (public.is_active_user() and public.current_profile_role() in ('admin', 'manager'));

drop policy if exists staff_directory_delete_managers on public.staff_directory;
create policy staff_directory_delete_managers on public.staff_directory
  for delete to authenticated
  using (public.is_active_user() and public.current_profile_role() in ('admin', 'manager'));

-- ----------------------------------------------------------------------------
-- contacts: base-table SELECT excludes the viewer role (a viewer raw
-- PostgREST SELECT on contacts including phone_e164 matches zero rows);
-- managers/admins write; viewers read only v_contacts_masked in 007
-- ----------------------------------------------------------------------------
drop policy if exists contacts_select_active_non_viewer on public.contacts;
create policy contacts_select_active_non_viewer on public.contacts
  for select to authenticated
  using (public.is_active_user() and public.current_profile_role() in ('admin', 'manager', 'agent'));

drop policy if exists contacts_insert_managers on public.contacts;
create policy contacts_insert_managers on public.contacts
  for insert to authenticated
  with check (public.is_active_user() and public.current_profile_role() in ('admin', 'manager'));

drop policy if exists contacts_update_managers on public.contacts;
create policy contacts_update_managers on public.contacts
  for update to authenticated
  using (public.is_active_user() and public.current_profile_role() in ('admin', 'manager'))
  with check (public.is_active_user() and public.current_profile_role() in ('admin', 'manager'));

drop policy if exists contacts_delete_managers on public.contacts;
create policy contacts_delete_managers on public.contacts
  for delete to authenticated
  using (public.is_active_user() and public.current_profile_role() in ('admin', 'manager'));

-- ----------------------------------------------------------------------------
-- contact_notes: active users read; managers/admins write; agents INSERT
-- notes only (no update/delete for agents, no standalone delete)
-- ----------------------------------------------------------------------------
drop policy if exists contact_notes_select_active on public.contact_notes;
create policy contact_notes_select_active on public.contact_notes
  for select to authenticated
  using (public.is_active_user());

drop policy if exists contact_notes_insert_staff on public.contact_notes;
create policy contact_notes_insert_staff on public.contact_notes
  for insert to authenticated
  with check (public.is_active_user() and public.current_profile_role() in ('admin', 'manager', 'agent'));

drop policy if exists contact_notes_update_managers on public.contact_notes;
create policy contact_notes_update_managers on public.contact_notes
  for update to authenticated
  using (public.is_active_user() and public.current_profile_role() in ('admin', 'manager'))
  with check (public.is_active_user() and public.current_profile_role() in ('admin', 'manager'));

drop policy if exists contact_notes_delete_managers on public.contact_notes;
create policy contact_notes_delete_managers on public.contact_notes
  for delete to authenticated
  using (public.is_active_user() and public.current_profile_role() in ('admin', 'manager'));

-- ----------------------------------------------------------------------------
-- tickets: active users read; managers/admins full write; agents UPDATE only
-- rows assigned to themselves and INSERT nothing via PostgREST (ticket
-- creation is service-role/tool only)
-- ----------------------------------------------------------------------------
drop policy if exists tickets_select_active on public.tickets;
create policy tickets_select_active on public.tickets
  for select to authenticated
  using (public.is_active_user());

drop policy if exists tickets_insert_managers on public.tickets;
create policy tickets_insert_managers on public.tickets
  for insert to authenticated
  with check (public.is_active_user() and public.current_profile_role() in ('admin', 'manager'));

drop policy if exists tickets_update_managers on public.tickets;
create policy tickets_update_managers on public.tickets
  for update to authenticated
  using (public.is_active_user() and public.current_profile_role() in ('admin', 'manager'))
  with check (public.is_active_user() and public.current_profile_role() in ('admin', 'manager'));

drop policy if exists tickets_update_assigned_agent on public.tickets;
create policy tickets_update_assigned_agent on public.tickets
  for update to authenticated
  using (public.is_active_user()
         and public.current_profile_role() = 'agent'
         and assigned_to = auth.uid())
  with check (public.is_active_user()
              and public.current_profile_role() = 'agent'
              and assigned_to = auth.uid());

drop policy if exists tickets_delete_managers on public.tickets;
create policy tickets_delete_managers on public.tickets
  for delete to authenticated
  using (public.is_active_user() and public.current_profile_role() in ('admin', 'manager'));

-- ----------------------------------------------------------------------------
-- ticket_events: active users read; managers/admins and agents (on a ticket
-- they may update) INSERT events only
-- ----------------------------------------------------------------------------
drop policy if exists ticket_events_select_active on public.ticket_events;
create policy ticket_events_select_active on public.ticket_events
  for select to authenticated
  using (public.is_active_user());

drop policy if exists ticket_events_insert_staff on public.ticket_events;
create policy ticket_events_insert_staff on public.ticket_events
  for insert to authenticated
  with check (
    public.is_active_user()
    and (
      public.current_profile_role() in ('admin', 'manager')
      or (
        public.current_profile_role() = 'agent'
        and exists (
          select 1
          from public.tickets t
          where t.id = ticket_id
            and t.assigned_to = auth.uid()
        )
      )
    )
  );

-- ----------------------------------------------------------------------------
-- followups: base-table SELECT excludes the viewer role; managers/admins
-- write only; agents hold no write privilege on followups at all
-- ----------------------------------------------------------------------------
drop policy if exists followups_select_active_non_viewer on public.followups;
create policy followups_select_active_non_viewer on public.followups
  for select to authenticated
  using (public.is_active_user() and public.current_profile_role() in ('admin', 'manager', 'agent'));

drop policy if exists followups_insert_managers on public.followups;
create policy followups_insert_managers on public.followups
  for insert to authenticated
  with check (public.is_active_user() and public.current_profile_role() in ('admin', 'manager'));

drop policy if exists followups_update_managers on public.followups;
create policy followups_update_managers on public.followups
  for update to authenticated
  using (public.is_active_user() and public.current_profile_role() in ('admin', 'manager'))
  with check (public.is_active_user() and public.current_profile_role() in ('admin', 'manager'));

drop policy if exists followups_delete_managers on public.followups;
create policy followups_delete_managers on public.followups
  for delete to authenticated
  using (public.is_active_user() and public.current_profile_role() in ('admin', 'manager'));

-- ----------------------------------------------------------------------------
-- calls: base-table SELECT excludes the viewer role; NO authenticated write
-- policy (service-role-only writes, SEC-01)
-- ----------------------------------------------------------------------------
drop policy if exists calls_select_active_non_viewer on public.calls;
create policy calls_select_active_non_viewer on public.calls
  for select to authenticated
  using (public.is_active_user() and public.current_profile_role() in ('admin', 'manager', 'agent'));

-- ----------------------------------------------------------------------------
-- wallet_entries: active users read; NO authenticated write policy (service
-- role writes). v_wallet is security_invoker from 004 so this policy gates it.
-- ----------------------------------------------------------------------------
drop policy if exists wallet_entries_select_active on public.wallet_entries;
create policy wallet_entries_select_active on public.wallet_entries
  for select to authenticated
  using (public.is_active_user());

-- ----------------------------------------------------------------------------
-- webhook_events and tool_requests: raw Sarvam JSON holds E.164 numbers and
-- transcripts, so base-table SELECT excludes the viewer role (viewer raw read
-- returns zero rows; no masked view exposes these tables); NO authenticated
-- write policy (service-role-only writes, SEC-01/SEC-02)
-- ----------------------------------------------------------------------------
drop policy if exists webhook_events_select_active_non_viewer on public.webhook_events;
create policy webhook_events_select_active_non_viewer on public.webhook_events
  for select to authenticated
  using (public.is_active_user() and public.current_profile_role() in ('admin', 'manager', 'agent'));

drop policy if exists tool_requests_select_active_non_viewer on public.tool_requests;
create policy tool_requests_select_active_non_viewer on public.tool_requests
  for select to authenticated
  using (public.is_active_user() and public.current_profile_role() in ('admin', 'manager', 'agent'));

-- ----------------------------------------------------------------------------
-- job_runs, notifications, audit_log: append-by-system - managers/admins read
-- only, no authenticated INSERT (Edge Functions use the service role)
-- ----------------------------------------------------------------------------
drop policy if exists job_runs_select_managers on public.job_runs;
create policy job_runs_select_managers on public.job_runs
  for select to authenticated
  using (public.is_active_user() and public.current_profile_role() in ('admin', 'manager'));

drop policy if exists notifications_select_managers on public.notifications;
create policy notifications_select_managers on public.notifications
  for select to authenticated
  using (public.is_active_user() and public.current_profile_role() in ('admin', 'manager'));

drop policy if exists audit_log_select_managers on public.audit_log;
create policy audit_log_select_managers on public.audit_log
  for select to authenticated
  using (public.is_active_user() and public.current_profile_role() in ('admin', 'manager'));

-- ============================================================================
-- LEAST-PRIVILEGE GRANTS (D-13, SEC-01, SEC-03 groundwork)
-- Revoke ALL from public/anon/authenticated on every table first, then grant
-- only the minimum required privileges to authenticated. anon holds nothing.
-- service_role keeps platform defaults untouched.
-- ============================================================================

revoke all on table public.profiles from public, anon, authenticated;
grant select, update on table public.profiles to authenticated;

revoke all on table public.settings from public, anon, authenticated;
grant select, insert, update, delete on table public.settings to authenticated;

revoke all on table public.rates from public, anon, authenticated;
grant select, insert, update, delete on table public.rates to authenticated;

revoke all on table public.agents from public, anon, authenticated;
grant select, insert, update, delete on table public.agents to authenticated;

revoke all on table public.agent_versions from public, anon, authenticated;
grant select, insert, update, delete on table public.agent_versions to authenticated;

revoke all on table public.business_hours from public, anon, authenticated;
grant select, insert, update, delete on table public.business_hours to authenticated;

revoke all on table public.holidays from public, anon, authenticated;
grant select, insert, update, delete on table public.holidays to authenticated;

revoke all on table public.branches from public, anon, authenticated;
grant select, insert, update, delete on table public.branches to authenticated;

revoke all on table public.catalog_items from public, anon, authenticated;
grant select, insert, update, delete on table public.catalog_items to authenticated;

revoke all on table public.catalog_changes from public, anon, authenticated;
grant select on table public.catalog_changes to authenticated;

revoke all on table public.staff_directory from public, anon, authenticated;
grant select, insert, update, delete on table public.staff_directory to authenticated;

revoke all on table public.contacts from public, anon, authenticated;
grant select, insert, update, delete on table public.contacts to authenticated;

revoke all on table public.contact_notes from public, anon, authenticated;
grant select, insert, update, delete on table public.contact_notes to authenticated;

revoke all on table public.tickets from public, anon, authenticated;
grant select, insert, update, delete on table public.tickets to authenticated;

revoke all on table public.ticket_events from public, anon, authenticated;
grant select, insert on table public.ticket_events to authenticated;

revoke all on table public.followups from public, anon, authenticated;
grant select, insert, update, delete on table public.followups to authenticated;

-- calls: service-role-only writes - SELECT only for authenticated (no
-- INSERT/UPDATE/DELETE grant or policy exists; SEC-01)
revoke all on table public.calls from public, anon, authenticated;
grant select on table public.calls to authenticated;

-- wallet_entries: service-role-only writes - SELECT only for authenticated
revoke all on table public.wallet_entries from public, anon, authenticated;
grant select on table public.wallet_entries to authenticated;

-- webhook_events: service-role-only writes - SELECT only for authenticated
revoke all on table public.webhook_events from public, anon, authenticated;
grant select on table public.webhook_events to authenticated;

-- tool_requests: service-role-only writes - SELECT only for authenticated
revoke all on table public.tool_requests from public, anon, authenticated;
grant select on table public.tool_requests to authenticated;

revoke all on table public.job_runs from public, anon, authenticated;
grant select on table public.job_runs to authenticated;

revoke all on table public.notifications from public, anon, authenticated;
grant select on table public.notifications to authenticated;

revoke all on table public.audit_log from public, anon, authenticated;
grant select on table public.audit_log to authenticated;

-- Sequences created by bigserial/serial columns are separate grant objects.
-- Revoke ALL from public/anon/authenticated and grant only USAGE + SELECT to
-- authenticated so inserts into bigserial tables allowed by policy still work
-- while anon holds no nextval privilege. service_role keeps platform defaults
-- untouched. Re-runnable (REVOKE/GRANT are idempotent).
revoke all on all sequences in schema public from public, anon, authenticated;
grant usage, select on all sequences in schema public to authenticated;

-- v_wallet keeps the WITH (security_invoker = true) definition from 004, so
-- wallet_entries RLS (wallet_entries_select_active, is_active_user()) gates
-- every balance read: no inactive, signed-out or anon caller can read it.
revoke all on table public.v_wallet from public, anon, authenticated;
grant select on table public.v_wallet to authenticated;

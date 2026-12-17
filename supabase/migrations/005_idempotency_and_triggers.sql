-- ============================================================================
-- 005_idempotency_and_triggers.sql
-- Phase 1 - Day-0 Setup, Secure Schema & Seed Foundation
-- Paste order: 5 (run after 004_operational_tables.sql)
--
-- D-12 hardening: in-database idempotency guards and monotonic upserts
-- (TICKET-10, TICKET-01, FOLLOW-03). Indexes and triggers attach to the
-- tables created in 004.
--
-- 1. one_ticket_per_call_type - partial unique index on tickets
--    (source_call_id, type) WHERE source_call_id IS NOT NULL. NULL-safe by
--    construction: a tool-created ticket that precedes the call row
--    (source_call_id NULL) does not collide with a later post-call ticket.
--    The tool-vs-webhook convergence itself is owned by Phase 3/4 logic;
--    this index is the last-line backstop.
--
-- 2. one_open_callback - partial unique index on followups (contact_id)
--    WHERE kind = 'callback' AND status IN ('scheduled', 'dialing',
--    'needs_review'). Residual risk (documented, owned by Phase 3): a
--    callback follow-up with NULL contact_id (withheld caller who gave a
--    callback number) is not constrained because NULLs are distinct in a
--    unique index; Phase 3 supersede logic owns the NULL-contact path.
--
-- 3. tool_requests unique guard on (interaction_id, tool, args_digest).
--    Every key column is declared NOT NULL in 004 (tool, interaction_id,
--    args_digest), so no NULL can defeat this composite guard (PostgreSQL
--    treats NULLs as distinct in a unique index). args_digest is ALWAYS
--    computed by the writer, even for empty arguments: it is the digest of
--    the normalised empty object. The single shared normaliser in the
--    Phase 4 tool route defines the digest - trimmed enum values, normalised
--    E.164 number, stable key order - so the same call with different
--    whitespace cannot defeat the key. Phase 4 catches the unique violation
--    and answers the repeated tool call idempotently.
--    Likewise webhook_events.interaction_id is declared NOT NULL in 004
--    under its unique (source, interaction_id) guard: a delivery with no
--    interaction_id is a malformed-delivery error path for Phase 3, never a
--    silent save. Those NOT NULL declarations stay in 004; they are not
--    redeclared here.
--
-- 4. enforce_monotonic_last_event_at() - BEFORE UPDATE trigger function
--    attached to calls and contacts. When an incoming update carries a
--    last_event_at earlier than the stored one (late/out-of-order event or
--    webhook replay), the trigger raises a NOTICE and returns OLD so the
--    stale write is neutralised as a whole and no field moves backwards.
--    Updates that do not set an earlier last_event_at (including staff edits
--    that leave last_event_at untouched) pass through unchanged.
--
-- Re-runnable: index creations use IF NOT EXISTS, the function uses CREATE OR
-- REPLACE, and triggers are dropped IF EXISTS before creation (D-02).
--
-- Expected result: "Success. No rows returned" on a fresh project. Re-running
-- the file also succeeds (NOTICEs only).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. One ticket per (source_call_id, type) when the call is linked
-- ----------------------------------------------------------------------------
create unique index if not exists one_ticket_per_call_type
  on public.tickets (source_call_id, type)
  where source_call_id is not null;

-- ----------------------------------------------------------------------------
-- 2. One open callback follow-up per contact
-- ----------------------------------------------------------------------------
create unique index if not exists one_open_callback
  on public.followups (contact_id)
  where kind = 'callback'
    and status in ('scheduled', 'dialing', 'needs_review');

-- ----------------------------------------------------------------------------
-- 3. tool_requests idempotency guard
-- interaction_id, tool and args_digest are NOT NULL in 004; args_digest is
-- the always-computed digest of the normalised arguments (digest of the
-- normalised empty object for empty arguments): trimmed enum values,
-- normalised E.164 number, stable key order - computed by the one shared
-- normaliser in the Phase 4 tool route, never NULL.
-- ----------------------------------------------------------------------------
create unique index if not exists tool_requests_idempotency_key
  on public.tool_requests (interaction_id, tool, args_digest);

-- ----------------------------------------------------------------------------
-- 4. Monotonic last_event_at guard for calls and contacts
-- ----------------------------------------------------------------------------
create or replace function public.enforce_monotonic_last_event_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.last_event_at is not null
     and old.last_event_at is not null
     and new.last_event_at < old.last_event_at then
    raise notice 'monotonic guard: ignoring stale last_event_at % older than % on % (row kept unchanged)',
      new.last_event_at, old.last_event_at, tg_table_name;
    return old;
  end if;
  return new;
end;
$$;

drop trigger if exists calls_monotonic_last_event_at on public.calls;
create trigger calls_monotonic_last_event_at
  before update on public.calls
  for each row
  execute function public.enforce_monotonic_last_event_at();

drop trigger if exists contacts_monotonic_last_event_at on public.contacts;
create trigger contacts_monotonic_last_event_at
  before update on public.contacts
  for each row
  execute function public.enforce_monotonic_last_event_at();

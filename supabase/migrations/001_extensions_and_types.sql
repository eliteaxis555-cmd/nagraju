-- ============================================================================
-- 001_extensions_and_types.sql
-- Phase 1 - Day-0 Setup, Secure Schema & Seed Foundation
-- Paste order: 1 (run in Supabase Dashboard -> SQL Editor, D-01 / D-02)
--
-- Creates the required extensions in schema `extensions` (D-05) and the six
-- section-5 enum types. Self-contained and re-runnable: every extension uses
-- IF NOT EXISTS and every enum is guarded by a DO block.
--
-- Expected result: "Success. No rows returned" on a fresh project. Re-running
-- the file also succeeds (NOTICEs only).
-- ============================================================================

-- Extensions (schema `extensions` per D-05; no paid-plan features required)
create extension if not exists pgcrypto with schema extensions;
create extension if not exists pg_cron with schema extensions;
create extension if not exists pg_net with schema extensions;

-- Section 5 enum types (guarded so this file is safe to re-run)
do $$
begin
  if not exists (
    select 1
    from pg_type t
    join pg_namespace n on n.oid = t.typnamespace
    where t.typname = 'user_role'
      and n.nspname = 'public'
  ) then
    create type public.user_role as enum ('admin', 'manager', 'agent', 'viewer');
  end if;
end
$$;

do $$
begin
  if not exists (
    select 1
    from pg_type t
    join pg_namespace n on n.oid = t.typnamespace
    where t.typname = 'score_band'
      and n.nspname = 'public'
  ) then
    create type public.score_band as enum ('hot', 'warm', 'cold', 'closed');
  end if;
end
$$;

do $$
begin
  if not exists (
    select 1
    from pg_type t
    join pg_namespace n on n.oid = t.typnamespace
    where t.typname = 'ticket_status'
      and n.nspname = 'public'
  ) then
    create type public.ticket_status as enum (
      'open',
      'in_progress',
      'waiting_customer',
      'resolved',
      'closed'
    );
  end if;
end
$$;

do $$
begin
  if not exists (
    select 1
    from pg_type t
    join pg_namespace n on n.oid = t.typnamespace
    where t.typname = 'ticket_priority'
      and n.nspname = 'public'
  ) then
    create type public.ticket_priority as enum ('urgent', 'high', 'normal', 'low');
  end if;
end
$$;

do $$
begin
  if not exists (
    select 1
    from pg_type t
    join pg_namespace n on n.oid = t.typnamespace
    where t.typname = 'followup_kind'
      and n.nspname = 'public'
  ) then
    create type public.followup_kind as enum ('callback', 'message', 'missed_call', 'manual');
  end if;
end
$$;

do $$
begin
  if not exists (
    select 1
    from pg_type t
    join pg_namespace n on n.oid = t.typnamespace
    where t.typname = 'followup_status'
      and n.nspname = 'public'
  ) then
    create type public.followup_status as enum (
      'scheduled',
      'dialing',
      'done',
      'missed',
      'needs_review',
      'superseded',
      'cancelled'
    );
  end if;
end
$$;

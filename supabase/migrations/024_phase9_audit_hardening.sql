-- ============================================================================
-- 024_phase9_audit_hardening.sql
-- Phase 9 - Hardening, Launch Acceptance & Go-Live
-- Paste order: 24 (run after 023_phase8_digest_backup.sql; frozen 001-023
-- are unchanged - no earlier migration is edited)
--
-- Requirement mapping: SEC-04 (audit log records score overrides, wallet
-- entries, settings changes, releases, exports and erasures; price and branch
-- changes are logged to catalog_changes/audit_log).
--
-- Phase 8 plans audit top-ups only (017 wallet_topup action 'wallet_topup')
-- and add no audit row for weekly/manual backup exports or non-topup wallet
-- ledger entries. This single Phase 9 hardening migration closes those two
-- SEC-04 gaps without touching frozen migrations 001-023 or Phase 8 handlers:
--
--   1. public.phase9_audit_wallet_entry() returns trigger
--      SECURITY DEFINER, language plpgsql, set search_path = ''.
--      Attached as phase9_wallet_entry_audit AFTER INSERT ON
--      public.wallet_entries FOR EACH ROW.
--      Inserts one append-only public.audit_log row per inserted ledger entry:
--        user_id = new.created_by (null is allowed for system usage rows),
--        action = 'wallet_entry',
--        entity = 'wallet_entry',
--        entity_id = new.id::text,
--        before = null,
--        after = strict allowlist JSON object with exactly:
--          kind, amount, gst_amount, call_id_present, reference_present,
--          has_note, idempotency_key_present.
--      The presence booleans are derived with "is not null" only; the after
--      payload never carries reference text, note text, idempotency key
--      values, phone numbers, caller names, transcripts, user_contact or any
--      other PII. Every inserted kind (topup/usage/adjustment/refund) is
--      covered, including pipeline usage rows from 011 and top-up rows from
--      017.
--
--   2. public.phase9_audit_backup_export() returns trigger
--      SECURITY DEFINER, language plpgsql, set search_path = ''.
--      Attached as phase9_backup_export_audit AFTER INSERT ON public.job_runs
--      FOR EACH ROW WHEN (new.job = 'weekly-export').
--      Inserts one append-only public.audit_log row per weekly-export job run:
--        user_id = null,
--        action = 'backup_export',
--        entity = 'job_run',
--        entity_id = new.id::text,
--        before = null,
--        after = strict allowlist JSON object with exactly:
--          job, ok, trigger, storage_copy, email_copy, copies_kept.
--      The allowlisted detail comes only from
--      public.phase8_safe_job_detail(new.detail) (null-safe), never the raw
--      new.detail, export payload, transcripts, contacts/calls, email
--      recipient, storage path/URL, signed URL, API key or secret.
--      This covers weekly-export cron runs (recorded by 018 dispatch sync) and
--      manual backup-export runs (recorded by 08-07 as job 'weekly-export'
--      with detail trigger 'manual'); other job ids do not produce
--      backup_export audit rows.
--
-- Security: both functions are SECURITY DEFINER with pinned empty
-- search_path and schema-qualified references. EXECUTE is revoked from
-- public, anon and authenticated (trigger functions are not exposed as
-- callable RPCs and receive no service_role execute grant either). Existing
-- audit_log append-only role/RLS/grants from 006 remain untouched; no
-- update/delete path to audit_log is added.
--
-- Scope limits: no new tables or columns, no new pg_cron schedules and no
-- cron.schedule statement, no secret literals, no provider cost or margin
-- fields, no RLS policy changes and no authenticated/anon/public write
-- grants. PG15-17 compatible.
--
-- Re-runnable: CREATE OR REPLACE FUNCTION, DROP TRIGGER IF EXISTS then
-- CREATE TRIGGER, and idempotent REVOKE statements are safe to re-run.
--
-- Expected result: "Success. No rows returned" on a fresh project. Re-running
-- the file also succeeds (NOTICEs only).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Step 1: wallet entry append-only audit trigger function
-- PII-free allowlist: kind/amount/gst plus presence booleans only.
-- ----------------------------------------------------------------------------
create or replace function public.phase9_audit_wallet_entry()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.audit_log (user_id, action, entity, entity_id, before, after)
  values (
    new.created_by,
    'wallet_entry',
    'wallet_entry',
    new.id::text,
    null,
    jsonb_build_object(
      'kind', new.kind,
      'amount', new.amount,
      'gst_amount', new.gst_amount,
      'call_id_present', (new.call_id is not null),
      'reference_present', (new.reference is not null),
      'has_note', (new.note is not null),
      'idempotency_key_present', (new.idempotency_key is not null)
    )
  );
  return new;
end;
$$;

revoke all on function public.phase9_audit_wallet_entry() from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- Step 2: backup export append-only audit trigger function
-- Uses only phase8_safe_job_detail(new.detail); never raw detail/export data.
-- ----------------------------------------------------------------------------
create or replace function public.phase9_audit_backup_export()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_safe jsonb := coalesce(public.phase8_safe_job_detail(new.detail), '{}'::jsonb);
begin
  insert into public.audit_log (user_id, action, entity, entity_id, before, after)
  values (
    null,
    'backup_export',
    'job_run',
    new.id::text,
    null,
    jsonb_build_object(
      'job', new.job,
      'ok', new.ok,
      'trigger', v_safe -> 'trigger',
      'storage_copy', v_safe -> 'storage_copy',
      'email_copy', v_safe -> 'email_copy',
      'copies_kept', v_safe -> 'copies_kept'
    )
  );
  return new;
end;
$$;

revoke all on function public.phase9_audit_backup_export() from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- Step 3: triggers (drop if exists then create for idempotent re-paste)
-- ----------------------------------------------------------------------------
drop trigger if exists phase9_wallet_entry_audit on public.wallet_entries;
create trigger phase9_wallet_entry_audit
  after insert on public.wallet_entries
  for each row
  execute function public.phase9_audit_wallet_entry();

drop trigger if exists phase9_backup_export_audit on public.job_runs;
create trigger phase9_backup_export_audit
  after insert on public.job_runs
  for each row
  when (new.job = 'weekly-export')
  execute function public.phase9_audit_backup_export();

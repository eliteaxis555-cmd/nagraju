-- ============================================================================
-- 026_wallet_clear_topup_history.sql
-- Admin-only ability to clear the visible top-up history without changing the
-- wallet balance (entries stay in the ledger, only hidden from history).
-- Additive and re-runnable.
-- ============================================================================

alter table public.wallet_entries
  add column if not exists history_cleared boolean not null default false;

create or replace function public.wallet_clear_topup_history(p_actor uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor public.profiles%rowtype;
  v_count integer := 0;
begin
  v_actor := public.require_dashboard_actor(p_actor, array['admin']);

  update public.wallet_entries
     set history_cleared = true
   where kind = 'topup'
     and history_cleared = false;
  get diagnostics v_count = row_count;

  insert into public.audit_log (user_id, action, entity, entity_id, before, after)
  values (
    v_actor.id,
    'wallet_clear_topup_history',
    'wallet_entry',
    null,
    null,
    jsonb_build_object('cleared_count', v_count)
  );

  return jsonb_build_object('ok', true, 'cleared_count', v_count);
end;
$$;

revoke all on function public.wallet_clear_topup_history(uuid) from public, anon, authenticated;
grant execute on function public.wallet_clear_topup_history(uuid) to service_role;

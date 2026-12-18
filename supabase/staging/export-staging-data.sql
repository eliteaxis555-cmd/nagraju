-- ============================================================================
-- export-staging-data.sql
-- Phase 2 - Staging Voice Agent Test-Call Verification (Plan 02-01)
--
-- NOT A MIGRATION. Never add this file to the migration paste order. This is
-- a single read-only SELECT query for Supabase Dashboard -> SQL Editor; it
-- creates, alters and changes nothing.
--
-- What to do with the result:
--   1. Run this single query in the SQL Editor.
--   2. Copy the single JSON cell it returns.
--   3. Save that JSON as supabase/staging/staging-data.json (review it first;
--      do not commit rows you do not want in git).
--   4. Run:
--        node scripts/build-staging-agent.ts --data supabase/staging/staging-data.json
--
-- The result is one JSON object with exactly the snapshot keys the generator
-- reads: branches, catalog_items, settings, business_hours and holidays.
-- Every object uses the same column names as staging-data.example.json so a
-- real export is drop-in compatible.
--
-- Business tables only: this query never selects contacts, calls, tickets,
-- followups, webhooks, profiles or secrets. Empty tables yield [].
-- ============================================================================

select jsonb_build_object(
  'branches', coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'code', b.code,
        'name', b.name,
        'sells', b.sells,
        'phone_e164', b.phone_e164,
        'address', b.address,
        'landmark', b.landmark,
        'hours', b.hours,
        'is_head_office', b.is_head_office,
        'needs_confirmation', b.needs_confirmation,
        'active', b.active,
        'sort', b.sort
      )
      order by b.sort, b.code
    )
    from public.branches b
  ), '[]'::jsonb),
  'catalog_items', coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'category', c.category,
        'brand', c.brand,
        'series', c.series,
        'price', c.price,
        'price_unit', c.price_unit,
        'price_approx', c.price_approx,
        'pack_sizes', c.pack_sizes,
        'recommended', c.recommended,
        'on_request', c.on_request,
        'notes', c.notes,
        'needs_confirmation', c.needs_confirmation,
        'active', c.active
      )
      order by c.category, c.brand, c.series nulls last
    )
    from public.catalog_items c
  ), '[]'::jsonb),
  'settings', coalesce((
    select jsonb_build_object(
      'catalog_version', s.catalog_version,
      'languages', s.languages,
      'transfer_enabled', s.transfer_enabled,
      'start_hook_mode', s.start_hook_mode,
      'timezone', s.timezone
    )
    from public.settings s
    where s.id = 1
  ), '{}'::jsonb),
  'business_hours', coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'day_of_week', h.day_of_week,
        'open_time', h.open_time,
        'close_time', h.close_time,
        'closed', h.closed
      )
      order by h.day_of_week
    )
    from public.business_hours h
  ), '[]'::jsonb),
  'holidays', coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'day', d.day,
        'name', d.name
      )
      order by d.day
    )
    from public.holidays d
  ), '[]'::jsonb)
) as staging_data;

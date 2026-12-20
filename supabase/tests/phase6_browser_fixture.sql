-- ============================================================================
-- phase6_browser_fixture.sql
--
-- NOT A MIGRATION. Operator-run synthetic fixture for the Phase 6 manual
-- browser walkthrough. Run manually in Supabase Dashboard -> SQL Editor on the
-- non-production test project only; never add this file to the migration paste
-- order and never run it on production.
--
-- Test-project only and synthetic only: every row below is synthetic test data
-- (fixed synthetic UUIDs 00000000-0000-4000-8000-0000000006xx, synthetic phones
-- +919000000061/+919000000062/+919000000063, synthetic names, synthetic
-- brand/series values and synthetic hours/notes). No real caller or staff PII,
-- no secrets, and no settings, auth or profile rows are created or modified
-- here.
--
-- Reload rule: if the fixture was already loaded before, run
-- supabase/tests/phase6_browser_cleanup.sql first, then re-run this file.
--
-- Notes:
--   * These inserts fire the 014 catalog/branch/business_hours/holiday audit
--     triggers, so loading this file bumps settings.catalog_version; cleanup
--     does not decrement catalog_version.
--   * business_hours seeds all seven days 0..6 using
--     on conflict (day_of_week) do nothing. The test project starts with zero
--     seeded business hours; never run the cleanup on a production or
--     real-hours project.
--   * single transaction: all inserts commit together or none do.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- Branch: confirmed synthetic branch with hours text
-- ----------------------------------------------------------------------------
insert into public.branches (
  id, code, name, sells, phone_e164, address, landmark, hours,
  is_head_office, needs_confirmation, active, sort, updated_at
) values (
  '00000000-0000-4000-8000-000000000601',
  'phase6_fixture',
  'Synthetic Phase 6 Branch',
  array['Synthetic Goods'],
  '+919000000061',
  'Synthetic Phase 6 Address',
  'Synthetic Phase 6 Landmark',
  to_jsonb('Mon-Sat 9:00-18:00'::text),
  false,
  false,
  true,
  6,
  now()
)
on conflict do nothing;

-- ----------------------------------------------------------------------------
-- Catalog: confirmed priced row (included), unit-less row (excluded),
-- confirmed wire row (included wire coils/notes, never priced) and
-- unconfirmed row (excluded)
-- ----------------------------------------------------------------------------
insert into public.catalog_items (
  id, category, brand, series, price, price_unit, price_approx, pack_sizes,
  recommended, on_request, notes, needs_confirmation, active, updated_by,
  updated_at
) values (
  '00000000-0000-4000-8000-000000000602',
  'switches',
  'SyntheticBrand',
  'SyntheticSeries',
  123.45,
  'per piece',
  true,
  null,
  false,
  false,
  'Synthetic coil note',
  false,
  true,
  null,
  now()
)
on conflict (id) do nothing;

insert into public.catalog_items (
  id, category, brand, series, price, price_unit, price_approx, pack_sizes,
  recommended, on_request, notes, needs_confirmation, active, updated_by,
  updated_at
) values (
  '00000000-0000-4000-8000-000000000603',
  'switches',
  'SyntheticBrand',
  'SyntheticNoUnit',
  50,
  null,
  false,
  null,
  false,
  false,
  null,
  false,
  true,
  null,
  now()
)
on conflict (id) do nothing;

insert into public.catalog_items (
  id, category, brand, series, price, price_unit, price_approx, pack_sizes,
  recommended, on_request, notes, needs_confirmation, active, updated_by,
  updated_at
) values (
  '00000000-0000-4000-8000-000000000604',
  'wires',
  'SyntheticWire',
  null,
  null,
  null,
  false,
  array['90', '180'],
  true,
  true,
  'Synthetic wire note',
  false,
  true,
  null,
  now()
)
on conflict (id) do nothing;

insert into public.catalog_items (
  id, category, brand, series, price, price_unit, price_approx, pack_sizes,
  recommended, on_request, notes, needs_confirmation, active, updated_by,
  updated_at
) values (
  '00000000-0000-4000-8000-000000000605',
  'switches',
  'SyntheticUnconfirmed',
  'Pending',
  99,
  'per piece',
  false,
  null,
  false,
  false,
  null,
  true,
  true,
  null,
  now()
)
on conflict (id) do nothing;

-- ----------------------------------------------------------------------------
-- Business hours: all seven days 0..6, open 09:00 close 18:00; Sunday (0)
-- closed. Existing rows are never overwritten (do nothing).
-- ----------------------------------------------------------------------------
insert into public.business_hours (day_of_week, open_time, close_time, closed) values
  (0, '09:00', '18:00', true),
  (1, '09:00', '18:00', false),
  (2, '09:00', '18:00', false),
  (3, '09:00', '18:00', false),
  (4, '09:00', '18:00', false),
  (5, '09:00', '18:00', false),
  (6, '09:00', '18:00', false)
on conflict (day_of_week) do nothing;

-- ----------------------------------------------------------------------------
-- Holiday: far-future synthetic holiday
-- ----------------------------------------------------------------------------
insert into public.holidays (day, name) values (
  '2099-12-31',
  'Synthetic Phase 6 Holiday'
)
on conflict do nothing;

-- ----------------------------------------------------------------------------
-- Staff directory: two synthetic counter staff for the rota/transfer preview
-- ----------------------------------------------------------------------------
insert into public.staff_directory (
  id, name, department, phone_e164, days, from_time, to_time, rank, active
) values (
  '00000000-0000-4000-8000-000000000611',
  'Synthetic Phase6 Staff One',
  'Counter',
  '+919000000062',
  array[1, 2, 3, 4, 5, 6],
  '09:00',
  '18:00',
  1,
  true
)
on conflict do nothing;

insert into public.staff_directory (
  id, name, department, phone_e164, days, from_time, to_time, rank, active
) values (
  '00000000-0000-4000-8000-000000000612',
  'Synthetic Phase6 Staff Two',
  'Counter',
  '+919000000063',
  array[1, 2, 3, 4, 5, 6],
  '09:00',
  '18:00',
  2,
  true
)
on conflict do nothing;

commit;

-- ============================================================================
-- 008_seed.sql
-- Phase 1 - Day-0 Setup, Secure Schema & Seed Foundation
-- Paste order: 8 (last - run after 007_masked_views.sql)
--
-- Seeds ONLY what the handwritten script actually says (plan section 4, D-09):
--   * 4 branch rows  - head_office, lighting, sanitary_plumbing, jaguar
--   * 18 catalog rows - 6 wires (Finolex, Polycab x4, Vijaya) and
--                       12 switches (Legrand x5, Anchor x3, Schneider x3,
--                       Panasonic x1)
--   * 1 settings row (id = 1) with the section-6 proposed scoring JSON
--     (weights + bands) so the client can adjust it (D-10)
--
-- Every seeded branch row and every seeded catalog row carries
-- needs_confirmation = true. Every catalog row carries price_unit = null
-- (branches have no price_unit column): the unit was never written, so no
-- price is ever quoted until the client confirms both the price and the unit.
-- Prices are exactly as written - nothing invented or "cleaned up"; illegible
-- or unwritten values stay NULL (D-09). Zencelo's "around 220" is the only row
-- with price_approx = true.
--
-- D-10 / D-11: business_hours, holidays, staff_directory and rates receive NO
-- rows in this file. Those tables stay empty until the client answers
-- (section 21), and rates stays empty until the client rate is agreed.
-- Settings client-specific values (languages, callback window fields,
-- sla_hours, merge_tickets_hours, low_balance_amount, negative_grace,
-- digest_time, alert contacts) are left NULL/empty by relying on the
-- section-5 column defaults; only id = 1 and scoring are supplied.
--
-- Re-runnable (D-02): branches use ON CONFLICT (code) DO NOTHING; every
-- catalog row is guarded by NOT EXISTS with a NULL-safe IS NOT DISTINCT FROM
-- comparison on (category, brand, series) because catalog_items has no natural
-- unique key and Finolex, Vijaya and Panasonic legitimately carry series NULL;
-- settings uses ON CONFLICT (id) DO UPDATE SET scoring = EXCLUDED.scoring so a
-- re-paste refreshes only the scoring proposal.
--
-- Expected result: "Success. No rows returned" on a fresh project. Re-running
-- the file also succeeds; re-pasting leaves 4 branches, 18 catalog rows and
-- 1 settings row.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Branches (4 rows; every row needs_confirmation = true; phone numbers stored
-- exactly as read and flagged; head-office phone/address/landmark never
-- written so they stay NULL - D-09).
-- ----------------------------------------------------------------------------
insert into public.branches (
  code, name, sells, phone_e164, address, landmark,
  is_head_office, needs_confirmation, sort
)
values (
  'head_office', 'Head office', array['Electrical goods'],
  null, null, null,
  true, true, 0
)
on conflict (code) do nothing;

insert into public.branches (
  code, name, sells, phone_e164, address, landmark,
  is_head_office, needs_confirmation, sort
)
values (
  'lighting', 'Lighting branch', array['Lighting'],
  '+919032510011', null, 'Opposite the head office',
  false, true, 1
)
on conflict (code) do nothing;

insert into public.branches (
  code, name, sells, phone_e164, address, landmark,
  is_head_office, needs_confirmation, sort
)
values (
  'sanitary_plumbing', 'Sanitary and plumbing branch',
  array['Sanitary', 'Plumbing', 'Fans and appliances'],
  '+919030510011', null, 'Opposite the head office',
  false, true, 2
)
on conflict (code) do nothing;

insert into public.branches (
  code, name, sells, phone_e164, address, landmark,
  is_head_office, needs_confirmation, sort
)
values (
  'jaguar', 'Jaguar exclusive store', array['Jaguar products'],
  '+919949281001', null, 'Beside HDFC Bank',
  false, true, 3
)
on conflict (code) do nothing;

-- ----------------------------------------------------------------------------
-- Catalog items - wires (6 rows): no wire price was written, so price stays
-- NULL on every wire row. price_unit is NULL on every catalog row. The
-- Finolex row carries recommended = true and on_request = true because its
-- notes say Gold is recommended and Silver is available on request.
-- ----------------------------------------------------------------------------
insert into public.catalog_items (
  category, brand, series, price, price_unit, price_approx,
  pack_sizes, recommended, on_request, notes, needs_confirmation
)
select
  'wires', 'Finolex', null, null, null, false,
  array['90', '180', '300'],
  true, true,
  'Coils of 90, 180 and 300 metres. Only Gold (premium) is recommended. Silver is not recommended but can be made if requested.',
  true
where not exists (
  select 1 from public.catalog_items
  where category is not distinct from 'wires'
    and brand is not distinct from 'Finolex'
    and series is not distinct from null
);

insert into public.catalog_items (
  category, brand, series, price, price_unit, price_approx,
  pack_sizes, notes, needs_confirmation
)
select
  'wires', 'Polycab', 'Etira', null, null, false,
  array['90', '180'],
  'Coils of 90 and 180 metres.',
  true
where not exists (
  select 1 from public.catalog_items
  where category is not distinct from 'wires'
    and brand is not distinct from 'Polycab'
    and series is not distinct from 'Etira'
);

insert into public.catalog_items (
  category, brand, series, price, price_unit, price_approx,
  pack_sizes, notes, needs_confirmation
)
select
  'wires', 'Polycab', 'Optima', null, null, false,
  array['90', '180'],
  'Coils of 90 and 180 metres.',
  true
where not exists (
  select 1 from public.catalog_items
  where category is not distinct from 'wires'
    and brand is not distinct from 'Polycab'
    and series is not distinct from 'Optima'
);

insert into public.catalog_items (
  category, brand, series, price, price_unit, price_approx,
  pack_sizes, notes, needs_confirmation
)
select
  'wires', 'Polycab', 'Suprema', null, null, false,
  array['90', '180'],
  'Coils of 90 and 180 metres.',
  true
where not exists (
  select 1 from public.catalog_items
  where category is not distinct from 'wires'
    and brand is not distinct from 'Polycab'
    and series is not distinct from 'Suprema'
);

insert into public.catalog_items (
  category, brand, series, price, price_unit, price_approx,
  pack_sizes, notes, needs_confirmation
)
select
  'wires', 'Polycab', 'Greenplus', null, null, false,
  array['90', '180'],
  'Coils of 90 and 180 metres.',
  true
where not exists (
  select 1 from public.catalog_items
  where category is not distinct from 'wires'
    and brand is not distinct from 'Polycab'
    and series is not distinct from 'Greenplus'
);

insert into public.catalog_items (
  category, brand, series, price, price_unit, price_approx,
  pack_sizes, notes, needs_confirmation
)
select
  'wires', 'Vijaya', null, null, null, false,
  null, null,
  true
where not exists (
  select 1 from public.catalog_items
  where category is not distinct from 'wires'
    and brand is not distinct from 'Vijaya'
    and series is not distinct from null
);

-- ----------------------------------------------------------------------------
-- Catalog items - switches (12 rows): prices exactly as written (no unit was
-- written, so price_unit is NULL and needs_confirmation is true on every row).
-- Zencelo ("around 220") is the only price_approx = true row.
-- ----------------------------------------------------------------------------
insert into public.catalog_items (
  category, brand, series, price, price_unit, price_approx,
  pack_sizes, notes, needs_confirmation
)
select 'switches', 'Legrand', 'Allzy', 23, null, false, null, null, true
where not exists (
  select 1 from public.catalog_items
  where category is not distinct from 'switches'
    and brand is not distinct from 'Legrand'
    and series is not distinct from 'Allzy'
);

insert into public.catalog_items (
  category, brand, series, price, price_unit, price_approx,
  pack_sizes, notes, needs_confirmation
)
select 'switches', 'Legrand', 'Mylinc', 36, null, false, null, null, true
where not exists (
  select 1 from public.catalog_items
  where category is not distinct from 'switches'
    and brand is not distinct from 'Legrand'
    and series is not distinct from 'Mylinc'
);

insert into public.catalog_items (
  category, brand, series, price, price_unit, price_approx,
  pack_sizes, notes, needs_confirmation
)
select 'switches', 'Legrand', 'Lyncus', 40, null, false, null, null, true
where not exists (
  select 1 from public.catalog_items
  where category is not distinct from 'switches'
    and brand is not distinct from 'Legrand'
    and series is not distinct from 'Lyncus'
);

insert into public.catalog_items (
  category, brand, series, price, price_unit, price_approx,
  pack_sizes, notes, needs_confirmation
)
select 'switches', 'Legrand', 'Myrius', 65, null, false, null, null, true
where not exists (
  select 1 from public.catalog_items
  where category is not distinct from 'switches'
    and brand is not distinct from 'Legrand'
    and series is not distinct from 'Myrius'
);

insert into public.catalog_items (
  category, brand, series, price, price_unit, price_approx,
  pack_sizes, notes, needs_confirmation
)
select 'switches', 'Legrand', 'Arteor', 85, null, false, null, null, true
where not exists (
  select 1 from public.catalog_items
  where category is not distinct from 'switches'
    and brand is not distinct from 'Legrand'
    and series is not distinct from 'Arteor'
);

insert into public.catalog_items (
  category, brand, series, price, price_unit, price_approx,
  pack_sizes, notes, needs_confirmation
)
select 'switches', 'Anchor', 'Penta Zen', 27, null, false, null, null, true
where not exists (
  select 1 from public.catalog_items
  where category is not distinct from 'switches'
    and brand is not distinct from 'Anchor'
    and series is not distinct from 'Penta Zen'
);

insert into public.catalog_items (
  category, brand, series, price, price_unit, price_approx,
  pack_sizes, notes, needs_confirmation
)
select 'switches', 'Anchor', 'Roma Urban', 50, null, false, null, null, true
where not exists (
  select 1 from public.catalog_items
  where category is not distinct from 'switches'
    and brand is not distinct from 'Anchor'
    and series is not distinct from 'Roma Urban'
);

insert into public.catalog_items (
  category, brand, series, price, price_unit, price_approx,
  pack_sizes, notes, needs_confirmation
)
select 'switches', 'Anchor', 'Ziva', 16, null, false, null, null, true
where not exists (
  select 1 from public.catalog_items
  where category is not distinct from 'switches'
    and brand is not distinct from 'Anchor'
    and series is not distinct from 'Ziva'
);

insert into public.catalog_items (
  category, brand, series, price, price_unit, price_approx,
  pack_sizes, notes, needs_confirmation
)
select 'switches', 'Schneider', 'Livia', 40, null, false, null, null, true
where not exists (
  select 1 from public.catalog_items
  where category is not distinct from 'switches'
    and brand is not distinct from 'Schneider'
    and series is not distinct from 'Livia'
);

insert into public.catalog_items (
  category, brand, series, price, price_unit, price_approx,
  pack_sizes, notes, needs_confirmation
)
select 'switches', 'Schneider', 'Unica Pure', 105, null, false, null, null, true
where not exists (
  select 1 from public.catalog_items
  where category is not distinct from 'switches'
    and brand is not distinct from 'Schneider'
    and series is not distinct from 'Unica Pure'
);

insert into public.catalog_items (
  category, brand, series, price, price_unit, price_approx,
  pack_sizes, notes, needs_confirmation
)
select 'switches', 'Schneider', 'Zencelo', 220, null, true, null, null, true
where not exists (
  select 1 from public.catalog_items
  where category is not distinct from 'switches'
    and brand is not distinct from 'Schneider'
    and series is not distinct from 'Zencelo'
);

insert into public.catalog_items (
  category, brand, series, price, price_unit, price_approx,
  pack_sizes, notes, needs_confirmation
)
select 'switches', 'Panasonic', null, null, null, false, null, null, true
where not exists (
  select 1 from public.catalog_items
  where category is not distinct from 'switches'
    and brand is not distinct from 'Panasonic'
    and series is not distinct from null
);

-- ----------------------------------------------------------------------------
-- Settings - one row id = 1 relying on the section-5 column defaults
-- (timezone Asia/Kolkata, start_hook_mode off, ticket_tool_mode on,
-- transfer_enabled false, callback_auto_enabled false, missed_call_task false,
-- outside_vizag_rule collect_and_flag, audio_mode on_demand,
-- audio_archive_cap_mb 600, mask_pii true, max_parallel_instant 3,
-- catalog_version 1). Client-specific values are left NULL/empty.
-- scoring carries the section-6 proposed weights and bands (D-10) so the
-- client can adjust them; re-paste refreshes only scoring.
-- ----------------------------------------------------------------------------
insert into public.settings (id, scoring)
values (
  1,
  '{
    "weights": {
      "house_construction": 45,
      "purchase_visit": 50,
      "price_or_product_with_series": 30,
      "price_or_product_without_series": 20,
      "branch_info": 5,
      "estimate_required": 20,
      "visit_time_given": 15,
      "quantity_given": 10,
      "talk_time_ge_60s": 10,
      "repeat_caller_7d": 10
    },
    "bands": {
      "hot_min": 70,
      "warm_min": 40,
      "cold_min": 1,
      "closed": 0
    }
  }'::jsonb
)
on conflict (id) do update set scoring = excluded.scoring;

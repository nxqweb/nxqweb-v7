-- DRAFT 89, NOT APPLIED. A store with many orders or products opens its pages at once. Found with a load test on 2026-12-28: get_my_commerce_orders() answers every order ever made, with items
-- and history. At 100,000 orders that is a 96 MB answer and the page dies; the start page asks the same thing only to count.
--   1. get_my_commerce_orders_page()    NEW: the newest orders in steps of 50 (at most 500), with a search by name, email or number and four views (all, open, unpaid, to send).
--   2. get_my_commerce_order_numbers()  NEW: only the few numbers the start pages show, and the 20 paid orders that wait longest.
--   3. get_my_commerce_store_numbers()  NEW: the store's name, state and product counts for the start pages, which read the whole product list for that until now (24 MB at 20,000 products).
--   4. All three go on the list of what a staff login with that area may look at (migration 348).
-- get_my_commerce_orders() and get_my_commerce_catalog() stay as they are. The pages ask the new ones first and the old one when they are not there, so the order of site publish and migration does not matter.
-- Test: 89_big_stores_open_at_once.test.sql, scripts/test-order-attention.mjs. Rollback: drop the three functions and delete the three rows.

create or replace function public.get_my_commerce_orders_page(p_show text default 'all', p_search text default '', p_limit integer default 50)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  store uuid; most integer := least(greatest(coalesce(p_limit, 50), 1), 500); shown text := coalesce(p_show, 'all'); found uuid[]; matching bigint;
  words text[] := array(select '%' || replace(replace(replace(w, '\', '\\'), '%', '\%'), '_', '\_') || '%' from regexp_split_to_table(lower(left(coalesce(p_search, ''), 80)), '\s+') w where w <> '');
begin
  if public.current_client_id() is null then raise exception 'Client workspace not found.'; end if;
  if shown not in ('all', 'open', 'unpaid', 'to_send') then raise exception 'Unknown view.'; end if;
  store := public.ensure_my_commerce_storefront();

  with fits as (
    select o.id, coalesce(o.placed_at, o.created_at) as at from public.commerce_orders o
    where o.storefront_id = store
      and case shown
        when 'open' then o.fulfillment_stage in ('new', 'processing', 'ready_for_pickup', 'shipped')
        when 'unpaid' then not coalesce(o.is_test, false) and o.payment_status not in ('paid', 'refunded', 'partially_refunded') and o.fulfillment_stage not in ('cancelled', 'refunded')
        when 'to_send' then not coalesce(o.is_test, false) and o.payment_status in ('paid', 'partially_refunded') and o.fulfillment_stage in ('new', 'processing')
        else true end
      and (words = '{}' or lower(concat_ws(' ', o.order_number, o.customer_name, o.customer_email)) like all (words))
  )
  select (select count(*) from fits), array(select f.id from fits f order by f.at desc, f.id limit most) into matching, found;

  return jsonb_build_object(
    'matching', matching,
    'summary', (select jsonb_build_object('orders', count(*), 'new_orders', count(*) filter (where o.fulfillment_stage = 'new'),
        'open_orders', count(*) filter (where o.fulfillment_stage in ('new', 'processing', 'ready_for_pickup', 'shipped')), 'completed_orders', count(*) filter (where o.fulfillment_stage = 'delivered'))
      from public.commerce_orders o where o.storefront_id = store),
    -- The same fields as get_my_commerce_orders().
    'orders', coalesce((select jsonb_agg(jsonb_build_object(
        'id', o.id, 'order_number', o.order_number, 'customer_name', coalesce(o.customer_name, 'Customer'), 'customer_email', o.customer_email, 'currency', o.currency_code,
        'subtotal', o.subtotal, 'total', o.grand_total, 'payment_status', o.payment_status, 'fulfillment_status', o.fulfillment_stage, 'tracking_number', o.tracking_number,
        'fulfillment_note', o.fulfillment_note, 'is_test', o.is_test, 'placed_at', coalesce(o.placed_at, o.created_at), 'updated_at', o.updated_at,
        'items', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'product_name', i.product_name, 'variant_title', i.variant_name, 'sku', i.sku, 'quantity', i.quantity,
          'unit_price', i.unit_price, 'line_total', i.line_total) order by i.created_at) from public.commerce_order_items i where i.order_id = o.id), '[]'::jsonb),
        'events', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'event_type', e.event_type, 'from_status', e.from_status, 'to_status', e.to_status, 'note', e.note,
          'created_at', e.created_at) order by e.created_at desc) from public.commerce_order_events e where e.order_id = o.id), '[]'::jsonb)
      ) order by coalesce(o.placed_at, o.created_at) desc, o.id) from public.commerce_orders o where o.id = any (found)), '[]'::jsonb)
  );
end;
$$;

-- p_day_start: when today began where the person looking is.
create or replace function public.get_my_commerce_order_numbers(p_day_start timestamptz default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  store uuid; today timestamptz := coalesce(p_day_start, date_trunc('day', now()));
begin
  if public.current_client_id() is null then raise exception 'Client workspace not found.'; end if;
  store := public.ensure_my_commerce_storefront();
  return (
    with o as (select k.id, k.order_number, k.payment_status as paid, k.fulfillment_stage as stage, coalesce(k.is_test, false) as practice, coalesce(k.placed_at, k.created_at) as at from public.commerce_orders k where k.storefront_id = store)
    select jsonb_build_object(
      'ever', count(*), 'orders', count(*) filter (where not practice), 'placed_today', count(*) filter (where not practice and at >= today),
      'unpaid', count(*) filter (where not practice and paid not in ('paid', 'refunded', 'partially_refunded') and stage not in ('cancelled', 'refunded')),
      'awaiting_payment', count(*) filter (where not practice and paid = 'pending' and stage in ('new', 'processing')),
      'to_send', count(*) filter (where not practice and paid in ('paid', 'partially_refunded') and stage in ('new', 'processing')),
      'ready_for_pickup', count(*) filter (where not practice and stage = 'ready_for_pickup'),
      'to_send_next', coalesce((select jsonb_agg(jsonb_build_object('id', n.id, 'order_number', n.order_number, 'placed_at', n.at) order by n.at, n.id)
        from (select * from o where not practice and paid in ('paid', 'partially_refunded') and stage in ('new', 'processing') order by at, id limit 20) n), '[]'::jsonb))
    from o
  );
end;
$$;

-- The storefront and summary parts of get_my_commerce_catalog(), without the products.
create or replace function public.get_my_commerce_store_numbers()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  store uuid;
begin
  if public.current_client_id() is null then raise exception 'Client workspace not found.'; end if;
  store := public.ensure_my_commerce_storefront();
  return jsonb_build_object(
    'storefront', (select jsonb_build_object('id', s.id, 'store_name', s.store_name, 'status', s.status, 'inventory_tracking_enabled', s.inventory_tracking_enabled) from public.commerce_storefronts s where s.id = store),
    'summary', (select jsonb_build_object('products', count(*), 'draft_products', count(*) filter (where p.status = 'draft')) from public.commerce_products p where p.storefront_id = store)
      || (select jsonb_build_object('low_stock_variants', count(*) filter (where v.inventory_quantity - v.reserved_quantity <= v.low_stock_threshold),
            'out_of_stock_variants', count(*) filter (where v.inventory_quantity - v.reserved_quantity <= 0)) from public.commerce_product_variants v where v.storefront_id = store and v.is_active)
  );
end;
$$;

revoke all on function public.get_my_commerce_orders_page(text, text, integer), public.get_my_commerce_order_numbers(timestamptz), public.get_my_commerce_store_numbers() from public, anon;
grant execute on function public.get_my_commerce_orders_page(text, text, integer), public.get_my_commerce_order_numbers(timestamptz), public.get_my_commerce_store_numbers() to authenticated;

insert into public.client_staff_actions(action, area, level, label) values
  ('get_my_commerce_orders_page', 'orders', 'see', null),
  ('get_my_commerce_order_numbers', 'orders', 'see', null),
  ('get_my_commerce_store_numbers', 'products', 'see', null)
on conflict (action) do update set area = excluded.area, level = excluded.level, label = excluded.label;

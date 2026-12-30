-- Regression test for draft 89 (big stores open at once). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
begin;
select set_config('request.jwt.claim.role', 'service_role', true);
insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data)
select ('eeeeeeee-0000-0000-0000-0000000089a' || i)::uuid,'00000000-0000-0000-0000-000000000000','authenticated','authenticated','bigstore-' || i || '@synthetic.invalid','',now(),'{}',
  case when i < 3 then jsonb_build_object('business_name','Big store ' || i,'product_family_slug','commerce','product_tier_key','starter') else '{}'::jsonb end from generate_series(1,3) i;
insert into public.commerce_storefronts(client_id, store_name, store_slug) select id, 'Big store', 'big-store-' || right(auth_user_id::text, 1) from public.clients where auth_user_id::text like 'eeeeeeee-0000-0000-0000-0000000089a%' on conflict do nothing;

-- Store 1: every mix of payment and stage, once for real and once as a practice order. Store 2: one order.
create temp table store_of as select s.id, s.client_id, right(c.auth_user_id::text, 1) as n from public.commerce_storefronts s join public.clients c on c.id = s.client_id where c.auth_user_id::text like 'eeeeeeee-0000-0000-0000-0000000089a%';
insert into public.commerce_orders(client_id, storefront_id, order_number, status, payment_status, fulfillment_status, fulfillment_stage, customer_name, customer_email, is_test, placed_at)
  select s.client_id, s.id, 'BIG-1-' || row_number() over (), 'pending', p, 'unfulfilled', f, 'Ada 100% Shopper', 'ada_' || p || '@synthetic.invalid', t, now() - (row_number() over ()) * interval '1 hour'
  from store_of s cross join unnest(array['pending','paid','refunded','partially_refunded']) p cross join unnest(array['new','processing','ready_for_pickup','shipped','delivered','cancelled','refunded']) f cross join unnest(array[false,true]) t where s.n = '1';
insert into public.commerce_orders(client_id, storefront_id, order_number, status, payment_status, fulfillment_status, customer_name) select client_id, id, 'BIG-2-1', 'pending', 'pending', 'unfulfilled', 'Other Shopper' from store_of where n = '2';
insert into public.commerce_order_items(client_id, storefront_id, order_id, product_name, quantity, unit_price, line_total) select o.client_id, o.storefront_id, o.id, 'Candle ' || k, k, 5, 5 * k from public.commerce_orders o cross join generate_series(1, 2) k where o.order_number like 'BIG-1-%';

create or replace function pg_temp.asked(n text, what text) returns jsonb language plpgsql as $f$
declare got jsonb; uid text := 'eeeeeeee-0000-0000-0000-0000000089a' || n;
begin
  perform set_config('request.jwt.claim.sub', uid, true), set_config('request.jwt.claim.role', 'authenticated', true), set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  set local role authenticated; execute 'select ' || what into got; reset role; return got;
end $f$;
create or replace function pg_temp.ids(list jsonb) returns text language sql as $f$ select coalesce(string_agg(x, ',' order by x), '') from (select e->>'id' as x from jsonb_array_elements(list) e) y $f$;

do $$
declare old jsonb; page jsonb; numbers jsonb; shop jsonb; list jsonb; was jsonb; v record; n bigint;
begin
  old := pg_temp.asked('1', 'public.get_my_commerce_orders()'); page := pg_temp.asked('1', $q$public.get_my_commerce_orders_page('all', '', 500)$q$);
  if jsonb_array_length(old->'orders') <> 56 then raise exception 'the test store should have 56 orders, has %', jsonb_array_length(old->'orders'); end if;

  -- The same orders with the same fields, items and history as the function that answers everything, newest first. Draft 90 adds the location to it.
  if (select jsonb_agg(e order by e->>'id') from jsonb_array_elements(old->'orders') e) is distinct from (select jsonb_agg(e - 'location_id' order by e->>'id') from jsonb_array_elements(page->'orders') e) then raise exception 'an order looks different than before'; end if;
  if page->'summary' is distinct from old->'summary' then raise exception 'the summary differs: % / %', old->'summary', page->'summary'; end if;
  if (page->>'matching')::int <> 56 or page->'orders'->0->>'order_number' <> 'BIG-1-1' then raise exception 'wrong count, or not newest first'; end if;

  -- The views hold exactly what the old answer holds under the same rule.
  for v in select * from (values
    ('open', $w$e->>'fulfillment_status' in ('new','processing','ready_for_pickup','shipped')$w$),
    ('unpaid', $w$not (e->>'is_test')::boolean and e->>'payment_status' = 'pending' and e->>'fulfillment_status' not in ('cancelled','refunded')$w$),
    ('to_send', $w$not (e->>'is_test')::boolean and e->>'payment_status' in ('paid','partially_refunded') and e->>'fulfillment_status' in ('new','processing')$w$)) x(name, rule) loop
    execute format('select jsonb_agg(e) from jsonb_array_elements($1) e where %s', v.rule) into was using old->'orders';
    list := pg_temp.asked('1', format('public.get_my_commerce_orders_page(%L, null, 500)', v.name));
    if was is null or pg_temp.ids(list->'orders') <> pg_temp.ids(was) or (list->>'matching')::int <> jsonb_array_length(was) then raise exception 'the view "%" holds the wrong orders', v.name; end if;
  end loop;

  -- Steps and limits: the count stays whole, silly limits are brought back into range.
  list := pg_temp.asked('1', $q$public.get_my_commerce_orders_page('all', '', 10)$q$);
  if jsonb_array_length(list->'orders') <> 10 or (list->>'matching')::int <> 56 or list->'orders'->9->>'order_number' <> 'BIG-1-10' then raise exception 'a step is wrong'; end if;
  if jsonb_array_length(pg_temp.asked('1', $q$public.get_my_commerce_orders_page('all', '', -5)$q$)->'orders') <> 1 or jsonb_array_length(pg_temp.asked('1', 'public.get_my_commerce_orders_page(null, null, null)')->'orders') <> 50 then raise exception 'a silly limit is not brought into range'; end if;

  -- Search: every word has to fit, big and small letters are the same, and % or _ are plain characters.
  if (pg_temp.asked('1', $q$public.get_my_commerce_orders_page('all', '  ADA   ada_paid ', 50)$q$)->>'matching')::int <> 14 then raise exception 'search by name and email is wrong'; end if;
  if (pg_temp.asked('1', $q$public.get_my_commerce_orders_page('all', '100%', 50)$q$)->>'matching')::int <> 56 or (pg_temp.asked('1', $q$public.get_my_commerce_orders_page('all', 'a%z', 50)$q$)->>'matching')::int <> 0
    or (pg_temp.asked('1', $q$public.get_my_commerce_orders_page('all', 'b_g', 50)$q$)->>'matching')::int <> 0 or (pg_temp.asked('1', $q$public.get_my_commerce_orders_page('all', '\', 50)$q$)->>'matching')::int <> 0 then raise exception 'a special character is not searched as itself'; end if;
  begin perform pg_temp.asked('1', $q$public.get_my_commerce_orders_page('everything', '', 50)$q$); raise exception 'NOT REFUSED'; exception when others then reset role; if sqlerrm <> 'Unknown view.' then raise exception 'an unknown view gives: %', sqlerrm; end if; end;

  -- The numbers for the start pages. The day starts five and a half hours ago: orders 1 to 5, of which every second one is practice.
  numbers := pg_temp.asked('1', 'public.get_my_commerce_order_numbers(now() - interval ''330 minutes'')');
  if (numbers->>'ever')::int <> 56 or (numbers->>'orders')::int <> 28 then raise exception 'wrong totals: %', numbers; end if;
  select count(*) into n from jsonb_array_elements(old->'orders') e where not (e->>'is_test')::boolean and (e->>'placed_at')::timestamptz >= now() - interval '330 minutes';
  if (numbers->>'placed_today')::int <> n then raise exception 'placed today is %, not %', numbers->>'placed_today', n; end if;
  if (numbers->>'unpaid')::int <> 5 or (numbers->>'awaiting_payment')::int <> 2 or (numbers->>'to_send')::int <> 4 or (numbers->>'ready_for_pickup')::int <> 4 then raise exception 'wrong numbers: %', numbers; end if;
  if jsonb_array_length(numbers->'to_send_next') <> 4 or (numbers->'to_send_next'->0->>'placed_at')::timestamptz > (numbers->'to_send_next'->3->>'placed_at')::timestamptz then raise exception 'the longest waiting order is not first'; end if;

  -- Name, state and counts: the same as in the full product list.
  shop := pg_temp.asked('1', 'public.get_my_commerce_store_numbers()'); was := pg_temp.asked('1', 'public.get_my_commerce_catalog()');
  if not (was->'storefront') @> (shop->'storefront') or shop->'storefront'->>'store_name' is null then raise exception 'the store differs: %', shop; end if;
  if not (was->'summary') @> (shop->'summary') or not (shop->'summary') ?& array['products','draft_products','low_stock_variants','out_of_stock_variants'] then raise exception 'the product counts differ: % / %', was->'summary', shop->'summary'; end if;

  -- Only the own store, nothing for a login without a business, nothing for a visitor.
  if (pg_temp.asked('2', $q$public.get_my_commerce_orders_page('all', '', 500)$q$)->>'matching')::int <> 1 or (pg_temp.asked('2', $q$public.get_my_commerce_orders_page('all', 'ada', 500)$q$)->>'matching')::int <> 0
    or (pg_temp.asked('2', 'public.get_my_commerce_order_numbers()')->>'ever')::int <> 1 then raise exception 'a store sees another store''s orders'; end if;
  for v in select unnest(array['public.get_my_commerce_orders_page()', 'public.get_my_commerce_order_numbers()', 'public.get_my_commerce_store_numbers()']) as call loop
    begin perform pg_temp.asked('3', v.call); raise exception 'NOT REFUSED'; exception when others then reset role; if sqlerrm <> 'Client workspace not found.' then raise exception '% without a business gives: %', v.call, sqlerrm; end if; end;
  end loop;
  if has_function_privilege('anon', 'public.get_my_commerce_orders_page(text, text, integer)', 'execute') or has_function_privilege('anon', 'public.get_my_commerce_order_numbers(timestamptz)', 'execute') or has_function_privilege('anon', 'public.get_my_commerce_store_numbers()', 'execute') then raise exception 'a visitor may call one of them'; end if;

  -- A staff login may look, in the area the page belongs to.
  select count(*) into n from public.client_staff_actions where level = 'see' and (action, area) in (('get_my_commerce_orders_page', 'orders'), ('get_my_commerce_order_numbers', 'orders'), ('get_my_commerce_store_numbers', 'products'));
  if n <> 3 then raise exception 'a function is missing on the staff list'; end if;
end $$;
select 'DRAFT_TEST_OK';
rollback;

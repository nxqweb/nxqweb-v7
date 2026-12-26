-- Regression test for migration 350 (promoted from draft 77) (bigger stores): what a small and a big store answer, what stays private, and the limits. Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
begin;
select set_config('request.jwt.claim.role', 'service_role', true);
insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
 ('eeeeeeee-0000-0000-0000-0000000073a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','bigger-one@synthetic.invalid','',now(),'{}','{"business_name":"Bigger One","product_family_slug":"business"}'),
 ('eeeeeeee-0000-0000-0000-0000000073a2','00000000-0000-0000-0000-000000000000','authenticated','authenticated','bigger-two@synthetic.invalid','',now(),'{}','{"business_name":"Bigger Two","product_family_slug":"business"}'),
 ('eeeeeeee-0000-0000-0000-0000000073b9','00000000-0000-0000-0000-000000000000','authenticated','authenticated','bigger-owner@synthetic.invalid','',now(),'{}','{}');
insert into public.owner_users(auth_user_id) values ('eeeeeeee-0000-0000-0000-0000000073b9');

create function pg_temp.as_user(uid uuid) returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claim.sub', coalesce(uid::text, ''), true);
  perform set_config('request.jwt.claim.role', case when uid is null then 'service_role' else 'authenticated' end, true);
  perform set_config('request.jwt.claims', json_build_object('sub', coalesce(uid::text, ''), 'role', case when uid is null then 'service_role' else 'authenticated' end)::text, true);
end $f$;
create function pg_temp.fails(sql text, expected text) returns boolean language plpgsql as $f$
begin execute sql; return false; exception when others then
  if sqlerrm like '%' || expected || '%' then return true; end if;
  raise notice 'refused for another reason: %', sqlerrm; return false; end $f$;
-- Made-up products from number a to number b, each with one option.
create function pg_temp.fill(c uuid, s uuid, a integer, b integer, state text) returns void language sql as $f$
  with made as (insert into public.commerce_products(client_id, storefront_id, name, slug, short_description, description, status, base_price, track_inventory, image_urls)
    select c, s, 'Item ' || n, 'item-' || n, 'Short ' || n, repeat('long words ', 40), state, n, true, '[]' from generate_series(a, b) n returning id, client_id, storefront_id, base_price)
  insert into public.commerce_product_variants(client_id, storefront_id, product_id, title, price, inventory_quantity, is_default) select client_id, storefront_id, id, 'Default', base_price, 5, true from made $f$;

do $$
declare
  u_one uuid := 'eeeeeeee-0000-0000-0000-0000000073a1'; u_two uuid := 'eeeeeeee-0000-0000-0000-0000000073a2'; u_owner uuid := 'eeeeeeee-0000-0000-0000-0000000073b9';
  c uuid; c2 uuid; s uuid; cat uuid; top uuid; res jsonb; part jsonb; ids text[] := '{}'; first_id text; hidden uuid; option_id uuid; i integer; used integer;
begin
  select id into c from public.clients where auth_user_id = u_one;
  select id into c2 from public.clients where auth_user_id = u_two;
  update public.clients set status = 'approved', billing_status = 'active' where id in (c, c2);
  insert into public.client_products(client_id, product_family_slug, tier_key, status, source) values (c, 'commerce', 'starter', 'active', 'owner'), (c2, 'commerce', 'starter', 'active', 'owner') on conflict do nothing;
  insert into public.commerce_storefronts(client_id, store_name, store_slug, status, settings) values (c, 'Bigger One', 'bigger-one-73', 'active', '{"venmo_url":"https://venmo.com/u/x"}') on conflict (client_id) do update set store_name = excluded.store_name, store_slug = excluded.store_slug, status = 'active', settings = excluded.settings returning id into s;
  insert into public.commerce_categories(client_id, storefront_id, name, slug) values (c, s, 'Home', 'home-73') returning id into top;
  insert into public.commerce_categories(client_id, storefront_id, name, slug, parent_category_id) values (c, s, 'Lamps', 'lamps-73', top) returning id into cat;
  perform pg_temp.fill(c, s, 1, 200, 'active');
  perform pg_temp.fill(c, s, 9001, 9001, 'draft');
  select id into hidden from public.commerce_products where storefront_id = s and slug = 'item-9001';

  -- ===== a small store: every product, no shelf =====
  res := public.get_public_commerce_storefront('bigger-one-73');
  if jsonb_array_length(res->'products') <> 200 or res ? 'shelf' then raise exception 'a store with 200 products is answered whole, as before'; end if;
  if res->'products' @> jsonb_build_array(jsonb_build_object('id', hidden)) then raise exception 'a draft product is shown'; end if;

  -- ===== a big store: 48 products and the shelf =====
  perform pg_temp.fill(c, s, 201, 230, 'active');
  update public.commerce_products set category_id = cat where storefront_id = s and base_price <= 10;
  update public.commerce_products set featured = true, compare_at_price = 999 where storefront_id = s and slug = 'item-7';
  update public.commerce_product_variants v set inventory_quantity = 0 from public.commerce_products p where p.id = v.product_id and p.storefront_id = s and p.slug = 'item-8';
  res := public.get_public_commerce_storefront('bigger-one-73');
  if jsonb_array_length(res->'products') <> 48 or res->'products'->0->>'slug' <> 'item-7' then raise exception 'a big store sends 48 products, the featured one first: %', jsonb_array_length(res->'products'); end if;
  if (res->'shelf'->>'total')::int <> 230 or not (res->'shelf'->>'on_sale')::boolean or not (res->'shelf'->>'sold_out')::boolean then raise exception 'the shelf numbers are wrong: %', res->'shelf'; end if;
  if (res->'shelf'->'prices'->>0)::numeric <> 1 or (res->'shelf'->'prices'->>4)::numeric <> 230 then raise exception 'the price steps are wrong: %', res->'shelf'->'prices'; end if;
  if res->'shelf'->'categories'->0->>'slug' <> 'lamps-73' or (res->'shelf'->'categories'->0->>'count')::int <> 10 or res->'shelf'->'categories'->0->'parents'->0->>'slug' <> 'home-73' then raise exception 'the shelf categories are wrong: %', res->'shelf'->'categories'; end if;

  -- all parts together: every live product once, never a draft
  for i in 1..7 loop
    part := public.get_public_store_shelf_part('bigger-one-73', i, 7);
    ids := ids || array(select value->>'id' from jsonb_array_elements(part));
  end loop;
  if cardinality(ids) <> 230 or (select count(distinct x) from unnest(ids) x) <> 230 or hidden::text = any(ids) then raise exception 'the parts do not add up: %', cardinality(ids); end if;
  part := public.get_public_store_shelf_part('bigger-one-73', 1, 1);
  if exists (select 1 from jsonb_array_elements(part) row_value where length(row_value->>'text') > 160 or row_value ? 'description' or row_value ? 'sku') then raise exception 'the short form holds more than it should'; end if;
  if not pg_temp.fails('select public.get_public_store_shelf_part(''bigger-one-73'', 1, 5000)', 'Unknown part') or not pg_temp.fails('select public.get_public_store_shelf_part(''bigger-one-73'', 0, 3)', 'Unknown part') then raise exception 'odd parts are refused'; end if;

  -- one product by address, or by the option in a cart
  select v.id into option_id from public.commerce_product_variants v join public.commerce_products p on p.id = v.product_id where p.slug = 'item-5' and p.storefront_id = s;
  res := public.get_public_store_products('bigger-one-73', array['item-3', 'item-9001', 'nothing'], array[option_id]);
  if jsonb_array_length(res) <> 2 or not res @> '[{"slug":"item-3"},{"slug":"item-5"}]' then raise exception 'asking for products by address and option: %', res; end if;
  if not pg_temp.fails('select public.get_public_store_products(''bigger-one-73'')', '1 to 50') or not pg_temp.fails('select public.get_public_store_products(''bigger-one-73'', array(select ''a'' || n from generate_series(1, 51) n))', '1 to 50') then raise exception 'no more than 50 products at once'; end if;

  -- a closed store says nothing at all
  update public.commerce_storefronts set status = 'draft' where id = s;
  if public.get_public_commerce_storefront('bigger-one-73') is not null or public.get_public_store_shelf_part('bigger-one-73', 1, 1) is not null or public.get_public_store_products('bigger-one-73', array['item-3']) is not null then raise exception 'a closed store still answers'; end if;
  update public.commerce_storefronts set status = 'active' where id = s;

  -- ===== limits =====
  perform pg_temp.fill(c, s, 231, 499, 'active');
  perform pg_temp.as_user(u_one);
  res := public.get_commerce_usage_summary(null);
  if (res->>'products_live')::int <> 499 or (res->>'products_total')::int <> 500 or (res->>'live_product_limit')::int <> 500 or (res->>'start_products_left')::int <> 0 then raise exception 'the usage numbers are wrong: %', res; end if;
  perform public.set_my_commerce_product_live(hidden, true);
  perform pg_temp.as_user(null);
  perform pg_temp.fill(c, s, 9002, 9002, 'draft');
  select id::text into first_id from public.commerce_products where storefront_id = s and slug = 'item-9002';
  perform pg_temp.as_user(u_one);
  if not pg_temp.fails(format('select public.set_my_commerce_product_live(%L, true)', first_id), 'has reached its live product limit') then raise exception 'product 501 goes live without more room'; end if;
  if not pg_temp.fails(format('select public.owner_set_store_limits(%L, 9000, 9000)', c), 'Owner access required') then raise exception 'a client can raise their own limit'; end if;

  perform pg_temp.as_user(u_owner);
  if not pg_temp.fails(format('select public.owner_set_store_limits(%L, 10001, null)', c), 'between 1 and 10,000') then raise exception 'a limit past 10,000 is refused'; end if;
  res := public.owner_set_store_limits(c, 1000, 2);
  if (res->>'live_product_limit')::int <> 1000 or (res->>'monthly_product_limit')::int <> 2 then raise exception 'the owner can not raise a limit: %', res; end if;
  if not public.get_owner_commerce_usage_summaries() @> jsonb_build_array(jsonb_build_object('client_id', c, 'live_product_override', 1000, 'monthly_product_override', 2)) then raise exception 'the owner list misses a store that was added to a website'; end if;

  perform pg_temp.as_user(u_one);
  perform public.set_my_commerce_product_live(first_id::uuid, true);
  -- past the first 500 products the monthly number counts again
  perform public.save_my_commerce_product('{"name":"Extra one","base_price":3}'); perform public.save_my_commerce_product('{"name":"Extra two","base_price":3}');
  if not pg_temp.fails('select public.save_my_commerce_product(''{"name":"Extra three","base_price":3}'')', 'product limit reached') then raise exception 'the monthly number no longer counts'; end if;
  if (public.get_commerce_usage_summary(null)->>'products_used')::int <> 2 then raise exception 'new products are not counted'; end if;

  -- a new store: the first products are free, whatever the monthly number says, and photos are still counted by their own rule
  perform pg_temp.as_user(u_owner);
  perform public.owner_set_store_limits(c2, null, 1);
  perform pg_temp.as_user(u_two);
  for i in 1..5 loop perform public.save_my_commerce_product(jsonb_build_object('name', 'Start ' || i, 'base_price', 3)); end loop;
  select count(*) into used from public.commerce_usage_events where client_id = c2 and usage_type = 'product_created';
  if used <> 0 or (public.get_commerce_usage_summary(null)->>'start_products_left')::int <> 495 then raise exception 'the first products of a store are counted: %', used; end if;
  if exists (select 1 from public.commerce_products where client_id = c2 and status = 'active') then raise exception 'a new product is live by itself'; end if;
  if not pg_temp.fails(format('select public.get_commerce_usage_summary(%L)', c), 'Owner access required') then raise exception 'one client reads the numbers of another'; end if;

  -- ===== who may call what =====
  if has_function_privilege('anon', 'public.owner_set_store_limits(uuid,integer,integer)', 'execute') or has_function_privilege('authenticated', 'public.nxq_store_products_in_full(uuid,uuid[])', 'execute') or has_function_privilege('anon', 'public.nxq_store_shelf(uuid)', 'execute')
     or has_function_privilege('anon', 'public.nxq_store_category(uuid,uuid)', 'execute') or has_function_privilege('authenticated', 'public.nxq_live_product_limit(uuid)', 'execute') then raise exception 'an inside helper can be called from outside'; end if;
  if not has_function_privilege('anon', 'public.get_public_store_shelf_part(text,integer,integer)', 'execute') or not has_function_privilege('anon', 'public.get_public_store_products(text,text[],uuid[])', 'execute') or not has_function_privilege('anon', 'public.get_public_commerce_storefront(text)', 'execute') then raise exception 'a shopper can not read an open store'; end if;
end $$;
select 'DRAFT_TEST_OK';
rollback;

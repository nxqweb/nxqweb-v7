-- Regression test for migration 351 (promoted from draft 81; changing a product that customers can see). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
begin;
select set_config('request.jwt.claim.role', 'service_role', true);
insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
 ('eeeeeeee-0000-0000-0000-0000000081a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','edit-one@synthetic.invalid','',now(),'{}','{"business_name":"Edit One","product_family_slug":"business"}'),
 ('eeeeeeee-0000-0000-0000-0000000081a2','00000000-0000-0000-0000-000000000000','authenticated','authenticated','edit-two@synthetic.invalid','',now(),'{}','{"business_name":"Edit Two","product_family_slug":"business"}'),
 ('eeeeeeee-0000-0000-0000-0000000081a9','00000000-0000-0000-0000-000000000000','authenticated','authenticated','edit-owner@synthetic.invalid','',now(),'{}','{}');
insert into public.owner_users(auth_user_id) values ('eeeeeeee-0000-0000-0000-0000000081a9');
create function pg_temp.as_user(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claim.role', 'authenticated', true), set_config('request.jwt.claim.sub', uid::text, true),
         set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', uid)::text, true);
$$;
do $$
declare
  u1 uuid := 'eeeeeeee-0000-0000-0000-0000000081a1'; u2 uuid := 'eeeeeeee-0000-0000-0000-0000000081a2'; ow uuid := 'eeeeeeee-0000-0000-0000-0000000081a9';
  one uuid; two uuid; store uuid; prod uuid; twin uuid; small_id uuid; big_id uuid; ord uuid; place uuid; p public.commerce_products%rowtype; v public.commerce_product_variants%rowtype; old_slug text; r jsonb; n int;
begin
  select id into one from public.clients where auth_user_id = u1;
  select id into two from public.clients where auth_user_id = u2;
  if has_function_privilege('anon', 'public.save_my_commerce_product(jsonb)', 'execute') or has_function_privilege('anon', 'public.get_owner_commerce_reviews()', 'execute') then raise exception 'must not be public'; end if;
  perform pg_temp.as_user(ow);
  perform public.owner_set_client_product(one, 'commerce', 'starter', 'active', 'Store on top of the website');

  -- the owner sees a store that was added to a website, and only stores
  r := public.get_owner_commerce_reviews();
  if not r @> jsonb_build_array(jsonb_build_object('client_id', one)) or r @> jsonb_build_array(jsonb_build_object('client_id', two)) then raise exception 'the list must show the added store and nobody else: %', r; end if;

  perform pg_temp.as_user(u1);
  r := public.save_my_commerce_product('{"name":"Lavender soap","base_price":"8","sku":"LAV","variants":[{"title":"Small","sku":"LAV-S","price":"8","inventory_quantity":"5","reserved_quantity":"4"},{"title":"Big","sku":"LAV-B","price":"12","inventory_quantity":"9"}]}');
  prod := (r->>'id')::uuid;
  if r->>'status' <> 'draft' then raise exception 'a new product starts hidden'; end if;
  select id into small_id from public.commerce_product_variants where product_id = prod and title = 'Small';
  select id into big_id from public.commerce_product_variants where product_id = prod and title = 'Big';
  if (select reserved_quantity from public.commerce_product_variants where id = small_id) <> 0 then raise exception 'a form must not reserve stock'; end if;
  perform public.set_my_commerce_product_live(prod, true, null);
  select * into p from public.commerce_products where id = prod; old_slug := p.slug; store := p.storefront_id;

  -- an open order for two small ones, and stock counted at a place
  perform set_config('request.jwt.claim.role', 'service_role', true);
  update public.commerce_storefronts set status = 'active' where id = store;
  insert into public.commerce_orders(client_id, storefront_id, order_number, customer_email, placed_at, grand_total) values (one, store, 'ED-1', 'a@synthetic.invalid', now(), 16) returning id into ord;
  insert into public.commerce_order_items(client_id, storefront_id, order_id, product_id, variant_id, product_name, quantity, unit_price, line_total) values (one, store, ord, prod, small_id, 'Lavender soap', 2, 8, 16);
  update public.commerce_product_variants set reserved_quantity = 2, option_values = '{"size":"small"}' where id = small_id;
  insert into public.commerce_locations(client_id, storefront_id, name) values (one, store, 'Barn') returning id into place;
  insert into public.commerce_location_stock(client_id, location_id, variant_id, quantity) values (one, place, small_id, 5);

  -- the form was opened at 5, one was sold elsewhere since (4 left), the client sets 7: that is two more than they saw
  update public.commerce_product_variants set inventory_quantity = 4 where id = small_id;
  perform pg_temp.as_user(u1);
  r := public.save_my_commerce_product(jsonb_build_object('id', prod, 'name', 'Lavender soap bar', 'base_price', '8.50', 'sku', 'LAV', 'variants', jsonb_build_array(
    jsonb_build_object('id', big_id, 'title', 'Large', 'sku', 'LAV-S', 'price', '12.50', 'inventory_quantity', '9'),
    jsonb_build_object('id', small_id, 'title', 'Small', 'sku', 'LAV-B', 'price', '8.50', 'inventory_quantity', '7', 'inventory_quantity_shown', '5', 'reserved_quantity', '0', 'option_values', '{}'::jsonb),
    jsonb_build_object('title', 'Gift box', 'price', '20', 'inventory_quantity', '3'))));
  select * into p from public.commerce_products where id = prod;
  if r->>'status' <> 'active' or p.status <> 'active' then raise exception 'a visible product must stay visible: %', r; end if;
  if p.slug <> old_slug then raise exception 'the address must not change: % to %', old_slug, p.slug; end if;
  if p.name <> 'Lavender soap bar' or p.base_price <> 8.50 then raise exception 'the change must be saved'; end if;
  select * into v from public.commerce_product_variants where id = small_id;
  if v.id is null or v.reserved_quantity <> 2 or v.inventory_quantity <> 6 or v.price <> 8.50 or v.sku <> 'LAV-B' or v.option_values <> '{"size":"small"}' or v.is_default then raise exception 'the small one was not changed in place: %', v; end if;
  if not exists (select 1 from public.commerce_location_stock where variant_id = small_id and quantity = 5) then raise exception 'stock per place must stay'; end if;
  if not exists (select 1 from public.commerce_order_items where order_id = ord and variant_id = small_id) then raise exception 'the open order must keep its choice'; end if;
  if not exists (select 1 from public.commerce_inventory_movements where variant_id = small_id and quantity_delta = 2 and quantity_after = 6) then raise exception 'the stock change must be in the history'; end if;
  if (select count(*) from public.commerce_product_variants where product_id = prod) <> 3 or not (select is_default from public.commerce_product_variants where id = big_id) then raise exception 'three choices, the first one is the default'; end if;

  -- taking choices out: the one in an open order is switched off, the other is gone
  perform public.save_my_commerce_product(jsonb_build_object('id', prod, 'name', 'Lavender soap bar', 'base_price', '8.50', 'variants', jsonb_build_array(jsonb_build_object('id', big_id, 'title', 'Large', 'inventory_quantity', '9'))));
  if (select is_active from public.commerce_product_variants where id = small_id) is distinct from false then raise exception 'a choice in an open order must be switched off, not lost'; end if;
  if (select count(*) from public.commerce_product_variants where product_id = prod) <> 2 then raise exception 'the gift box must be gone'; end if;

  -- no choices sent: they stay
  perform public.save_my_commerce_product(jsonb_build_object('id', prod, 'name', 'Lavender soap bar', 'base_price', '9'));
  if not exists (select 1 from public.commerce_product_variants where id = big_id and is_active and is_default and inventory_quantity = 9) then raise exception 'a form without choices must leave them alone'; end if;

  -- a second product with the same name can be made and changed
  r := public.save_my_commerce_product('{"name":"Lavender soap bar","base_price":"5"}'); twin := (r->>'id')::uuid;
  r := public.save_my_commerce_product(jsonb_build_object('id', twin, 'name', 'Lavender soap bar', 'base_price', '6'));
  if r->>'status' <> 'draft' then raise exception 'a hidden product stays hidden'; end if;
  select count(*) into n from public.commerce_product_variants where product_id = twin;
  if n <> 1 then raise exception 'one default choice expected, got %', n; end if;

  -- somebody else's product or choice cannot be touched
  perform pg_temp.as_user(ow); perform public.owner_set_client_product(two, 'commerce', 'starter', 'active', 'Another store');
  perform pg_temp.as_user(u2);
  begin
    perform public.save_my_commerce_product(jsonb_build_object('id', prod, 'name', 'Taken', 'base_price', '1'));
    raise exception 'not theirs';
  exception when others then if sqlerrm not like '%not found in this client workspace%' then raise; end if; end;
  r := public.save_my_commerce_product('{"name":"Mine","base_price":"1"}');
  perform public.save_my_commerce_product(jsonb_build_object('id', r->>'id', 'name', 'Mine', 'base_price', '1', 'variants', jsonb_build_array(jsonb_build_object('id', big_id, 'title', 'Stolen', 'inventory_quantity', '1'))));
  if (select title from public.commerce_product_variants where id = big_id) <> 'Large' then raise exception 'another store''s choice was changed'; end if;
end $$;
select 'DRAFT_TEST_OK';
rollback;

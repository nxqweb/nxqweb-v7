-- Regression test for migration 354 (promoted from draft 82; finishing an order that got stuck). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
begin;
select set_config('request.jwt.claim.role', 'service_role', true);
insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
 ('eeeeeeee-0000-0000-0000-0000000082a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','finish-one@synthetic.invalid','',now(),'{}','{"business_name":"Finish One","product_family_slug":"business"}'),
 ('eeeeeeee-0000-0000-0000-0000000082a2','00000000-0000-0000-0000-000000000000','authenticated','authenticated','finish-two@synthetic.invalid','',now(),'{}','{"business_name":"Finish Two","product_family_slug":"business"}'),
 ('eeeeeeee-0000-0000-0000-0000000082a9','00000000-0000-0000-0000-000000000000','authenticated','authenticated','finish-owner@synthetic.invalid','',now(),'{}','{}');
insert into public.owner_users(auth_user_id) values ('eeeeeeee-0000-0000-0000-0000000082a9');
create function pg_temp.as_user(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claim.role', 'authenticated', true), set_config('request.jwt.claim.sub', uid::text, true),
         set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', uid)::text, true);
$$;
-- one order with these choices, paid outside the store unless told otherwise
create function pg_temp.new_order(client uuid, store uuid, num text, pay text, items jsonb) returns uuid language plpgsql as $$
declare ord uuid;
begin
  insert into public.commerce_orders(client_id, storefront_id, order_number, customer_email, placed_at, grand_total, payment_provider, payment_status)
  values (client, store, num, num || '@synthetic.invalid', now(), 10, 'direct_link_manual_confirmation', pay) returning id into ord;
  insert into public.commerce_order_items(client_id, storefront_id, order_id, product_id, variant_id, product_name, quantity, unit_price, line_total)
  select client, store, ord, v.product_id, v.id, 'Thing', (i.value)::int, 1, (i.value)::int from jsonb_each_text(items) i join public.commerce_product_variants v on v.id = i.key::uuid;
  return ord;
end $$;
create function pg_temp.refused(ord uuid, step text, words text) returns void language plpgsql as $$
begin
  begin perform public.update_my_commerce_order(ord, step, null, null);
  exception when others then if sqlerrm like '%' || words || '%' then return; end if; raise; end;
  raise exception 'step % should be refused', step;
end $$;
do $$
declare
  u1 uuid := 'eeeeeeee-0000-0000-0000-0000000082a1'; u2 uuid := 'eeeeeeee-0000-0000-0000-0000000082a2'; ow uuid := 'eeeeeeee-0000-0000-0000-0000000082a9';
  one uuid; two uuid; store uuid; soap uuid; cake uuid; soap_v uuid; cake_v uuid; ord uuid; o public.commerce_orders%rowtype; v public.commerce_product_variants%rowtype; n int;
begin
  if has_function_privilege('anon', 'public.update_my_commerce_order(uuid, text, text, text)', 'execute') then raise exception 'must not be public'; end if;
  select id into one from public.clients where auth_user_id = u1;
  select id into two from public.clients where auth_user_id = u2;
  perform pg_temp.as_user(ow);
  perform public.owner_set_client_product(one, 'commerce', 'starter', 'active', 'Store');
  perform public.owner_set_client_product(two, 'commerce', 'starter', 'active', 'Store');
  perform pg_temp.as_user(u1);
  soap := (public.save_my_commerce_product('{"name":"Soap","base_price":"8","variants":[{"title":"Default","price":"8","inventory_quantity":"5"}]}')->>'id')::uuid;
  cake := (public.save_my_commerce_product('{"name":"Cake to order","base_price":"20","track_inventory":false,"variants":[{"title":"Default","price":"20","inventory_quantity":"0"}]}')->>'id')::uuid;
  select id into soap_v from public.commerce_product_variants where product_id = soap;
  select id into cake_v from public.commerce_product_variants where product_id = cake;
  select storefront_id into store from public.commerce_products where id = soap;
  perform set_config('request.jwt.claim.role', 'service_role', true);
  update public.commerce_storefronts set status = 'active' where id = store;
  update public.commerce_product_variants set reserved_quantity = 2 where id = soap_v;

  -- made to order and counted in one order: it can be finished, and only the counted one goes down
  ord := pg_temp.new_order(one, store, 'FI-1', 'paid', jsonb_build_object(soap_v, 2, cake_v, 1));
  perform pg_temp.as_user(u1);
  perform public.update_my_commerce_order(ord, 'processing', null, null);
  perform pg_temp.refused(ord, 'refunded', 'not allowed');
  perform public.update_my_commerce_order(ord, 'shipped', 'T-1', null);
  perform public.update_my_commerce_order(ord, 'delivered', 'T-1', null);
  select * into v from public.commerce_product_variants where id = soap_v;
  if v.inventory_quantity <> 3 or v.reserved_quantity <> 0 then raise exception 'counted stock is wrong: % held %', v.inventory_quantity, v.reserved_quantity; end if;
  select * into v from public.commerce_product_variants where id = cake_v;
  if v.inventory_quantity <> 0 or v.reserved_quantity <> 0 then raise exception 'stock that is not counted must not move: % held %', v.inventory_quantity, v.reserved_quantity; end if;
  select count(*) into n from public.commerce_inventory_movements where reference_id = ord and movement_type = 'sale';
  if n <> 1 then raise exception 'one stock line expected, got %', n; end if;
  perform public.update_my_commerce_order(ord, 'refunded', null, null);
  select * into o from public.commerce_orders where id = ord;
  if o.payment_status <> 'refunded' or o.fulfillment_status <> 'fulfilled' or o.status <> 'refunded' then raise exception 'a delivered order refunded as before: %', o; end if;

  -- too little counted stock is still refused, and nothing changes
  ord := pg_temp.new_order(one, store, 'FI-2', 'paid', jsonb_build_object(cake_v, 1, soap_v, 4));
  perform public.update_my_commerce_order(ord, 'processing', null, null); perform public.update_my_commerce_order(ord, 'shipped', null, null);
  perform pg_temp.refused(ord, 'delivered', 'Inventory conflict');

  -- counting switched off after the order: the held one is let go, the number stays
  update public.commerce_products set track_inventory = false where id = soap;
  update public.commerce_product_variants set reserved_quantity = 4 where id = soap_v;
  perform public.update_my_commerce_order(ord, 'delivered', null, null);
  select * into v from public.commerce_product_variants where id = soap_v;
  if v.inventory_quantity <> 3 or v.reserved_quantity <> 0 then raise exception 'held units must be let go: % held %', v.inventory_quantity, v.reserved_quantity; end if;

  -- paid, then cancelled: the refund can be written down, once, and it stays a cancelled order
  ord := pg_temp.new_order(one, store, 'FI-3', 'paid', jsonb_build_object(cake_v, 1));
  perform public.update_my_commerce_order(ord, 'cancelled', null, 'Changed their mind');
  perform pg_temp.refused(ord, 'processing', 'not allowed');
  perform public.update_my_commerce_order(ord, 'refunded', null, 'Sent back');
  select * into o from public.commerce_orders where id = ord;
  if o.payment_status <> 'refunded' or o.fulfillment_stage <> 'refunded' or o.fulfillment_status <> 'cancelled' or o.fulfilled_at is not null or o.cancelled_at is null then raise exception 'cancelled and refunded: %', o; end if;
  perform pg_temp.refused(ord, 'cancelled', 'not allowed');

  -- never paid, then cancelled: there is nothing to refund
  ord := pg_temp.new_order(one, store, 'FI-4', 'pending', jsonb_build_object(cake_v, 1));
  perform public.update_my_commerce_order(ord, 'cancelled', null, null);
  perform pg_temp.refused(ord, 'refunded', 'not allowed');

  -- a card order keeps to its Refund button
  ord := pg_temp.new_order(one, store, 'FI-5', 'paid', jsonb_build_object(cake_v, 1));
  perform public.update_my_commerce_order(ord, 'cancelled', null, null);
  perform set_config('session_replication_role', 'replica', true);
  update public.commerce_orders set payment_provider = 'stripe_checkout' where id = ord;
  perform set_config('session_replication_role', 'origin', true);
  perform pg_temp.refused(ord, 'refunded', 'not allowed');

  -- another store cannot touch it
  perform pg_temp.as_user(u2);
  perform pg_temp.refused(ord, 'refunded', 'Order not found');
end $$;
select 'DRAFT_TEST_OK';
rollback;

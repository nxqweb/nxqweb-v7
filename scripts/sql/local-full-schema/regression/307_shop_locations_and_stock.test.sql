-- Sidecar test for draft 20 (shop locations, spots and stock). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
begin;
-- These made-up clients have a store: draft 66 (parts of one site) only opens a store for a client who has the Store product.
create function pg_temp.has_a_store() returns trigger language plpgsql as $has$ begin insert into public.client_products (client_id, product_family_slug) values (new.id, 'commerce') on conflict do nothing; return new; end $has$;
create trigger zz_test_has_a_store after insert on public.clients for each row execute function pg_temp.has_a_store();
select set_config('request.jwt.claim.role', 'service_role', true);

insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
 ('ffffffff-0000-0000-0000-0000000020a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','stock-one@synthetic.invalid','',now(),'{}','{"business_name":"Stock One Co","product_family":"commerce"}'),
 ('ffffffff-0000-0000-0000-0000000020a2','00000000-0000-0000-0000-000000000000','authenticated','authenticated','stock-two@synthetic.invalid','',now(),'{}','{"business_name":"Stock Two Co","product_family":"commerce"}'),
 ('ffffffff-0000-0000-0000-0000000020a9','00000000-0000-0000-0000-000000000000','authenticated','authenticated','stock-owner@synthetic.invalid','',now(),'{}','{}');
insert into public.owner_users(auth_user_id) values ('ffffffff-0000-0000-0000-0000000020a9');

create or replace function pg_temp.as_user(uid uuid) returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claim.sub', coalesce(uid::text, ''), true);
  perform set_config('request.jwt.claim.role', case when uid is null then 'anon' else 'authenticated' end, true);
  perform set_config('request.jwt.claims', json_build_object('sub', coalesce(uid::text, ''), 'role', case when uid is null then 'anon' else 'authenticated' end)::text, true);
end $f$;
create or replace function pg_temp.refused_as(uid uuid, stmt text, expected text) returns boolean language plpgsql as $f$
begin
  perform pg_temp.as_user(uid);
  execute 'set local role authenticated';
  begin
    execute stmt;
  exception when others then
    reset role;
    return position(expected in sqlerrm) > 0;
  end;
  reset role;
  return false;
end $f$;


create or replace function pg_temp.count_as(uid uuid, tbl text) returns integer language plpgsql as $f$
declare n integer;
begin
  perform pg_temp.as_user(uid);
  execute 'set local role authenticated';
  execute 'select count(*) from ' || tbl into n;
  reset role;
  return n;
end $f$;

do $$
declare
  u1 uuid := 'ffffffff-0000-0000-0000-0000000020a1';
  u2 uuid := 'ffffffff-0000-0000-0000-0000000020a2';
  ow uuid := 'ffffffff-0000-0000-0000-0000000020a9';
  c1 uuid; c2 uuid; f1 uuid; f2 uuid; pr1 uuid; pr2 uuid; v1 uuid; v2 uuid; loc1 uuid; loc2 uuid; loc3 uuid; sp1 uuid; ordA uuid; ordP uuid; ordX uuid;
  r jsonb; n integer; q integer; rq integer; txt text; ord1 uuid := gen_random_uuid(); ord2 uuid := gen_random_uuid();
begin
  select id into c1 from public.clients where auth_user_id = u1;
  select id into c2 from public.clients where auth_user_id = u2;
  if c1 is null or c2 is null then raise exception 'client fixtures missing (test would be vacuous)'; end if;
  insert into public.commerce_storefronts(client_id, store_name, store_slug, status) values (c1, 'Stock One', 'stock-one', 'active') returning id into f1;
  insert into public.commerce_storefronts(client_id, store_name, store_slug, status) values (c2, 'Stock Two', 'stock-two', 'active') returning id into f2;
  insert into public.commerce_products(client_id, storefront_id, name, slug) values (c1, f1, 'Candle', 'candle') returning id into pr1;
  insert into public.commerce_products(client_id, storefront_id, name, slug) values (c2, f2, 'Soap', 'soap') returning id into pr2;
  insert into public.commerce_product_variants(client_id, storefront_id, product_id, title) values (c1, f1, pr1, 'Large') returning id into v1;
  insert into public.commerce_product_variants(client_id, storefront_id, product_id, title) values (c2, f2, pr2, 'Bar') returning id into v2;
  insert into public.commerce_locations(client_id, storefront_id, name, city) values (c1, f1, 'Main Street', 'Portland') returning id into loc1;
  insert into public.commerce_locations(client_id, storefront_id, name, city) values (c2, f2, 'Other Place', 'Seattle') returning id into loc2;
  insert into public.commerce_locations(client_id, storefront_id, name, city) values (c1, f1, 'Second Street', 'Portland') returning id into loc3;
  insert into public.commerce_spots(client_id, location_id, kind, public_label, private_label) values (c1, loc1, 'aisle', 'Aisle 7', 'Back storage shelf C') returning id into sp1;

  -- table rules
  begin insert into public.commerce_locations(client_id, storefront_id, name) values (c1, f1, '  main street '); raise exception 'duplicate location name accepted'; exception when unique_violation then null; end;
  begin insert into public.commerce_spots(client_id, location_id, kind) values (c1, loc1, 'shelf'); raise exception 'spot with no label accepted'; exception when check_violation then null; end;
  begin insert into public.commerce_location_stock(client_id, location_id, variant_id, quantity) values (c1, loc1, v1, -1); raise exception 'negative stock accepted'; exception when check_violation then null; end;
  begin insert into public.commerce_location_stock_movements(client_id, location_id, variant_id, delta, quantity_after, reason) values (c1, loc1, v1, 0, 0, 'count'); raise exception 'zero movement accepted'; exception when check_violation then null; end;
  begin insert into public.commerce_location_stock_movements(client_id, location_id, variant_id, delta, quantity_after, reason) values (c1, loc1, v1, 1, 1, 'stolen-ish'); raise exception 'unknown reason accepted'; exception when check_violation then null; end;

  -- the client's own adjustments
  perform pg_temp.as_user(u1); set local role authenticated;
  r := public.commerce_location_adjust_stock(loc1, v1, 10, 'received', 'first delivery', 'key-received-0001');
  reset role;
  if (r ->> 'quantity_after')::int <> 10 or (r ->> 'repeated')::boolean then raise exception 'receive failed: %', r; end if;
  perform pg_temp.as_user(u1); set local role authenticated;
  r := public.commerce_location_adjust_stock(loc1, v1, 10, 'received', 'first delivery', 'key-received-0001');
  reset role;
  if (r ->> 'quantity_after')::int <> 10 or not (r ->> 'repeated')::boolean then raise exception 'the same key applied twice: %', r; end if;
  select quantity into q from public.commerce_location_stock where location_id = loc1 and variant_id = v1;
  if q <> 10 then raise exception 'repeated key changed the stock to %', q; end if;
  if not pg_temp.refused_as(u1, format('select public.commerce_location_adjust_stock(%L, %L, -3, ''received'', null, null)', loc1, v1), 'Received stock must add') then raise exception 'negative receive allowed'; end if;
  if not pg_temp.refused_as(u1, format('select public.commerce_location_adjust_stock(%L, %L, 3, ''theft'', null, null)', loc1, v1), 'must remove') then raise exception 'positive theft allowed'; end if;
  if not pg_temp.refused_as(u1, format('select public.commerce_location_adjust_stock(%L, %L, -999, ''damaged'', null, null)', loc1, v1), 'below zero') then raise exception 'stock went below zero'; end if;
  if not pg_temp.refused_as(u1, format('select public.commerce_location_adjust_stock(%L, %L, 0, ''count'', null, null)', loc1, v1), 'must not be zero') then raise exception 'zero change allowed'; end if;
  if not pg_temp.refused_as(u1, format('select public.commerce_location_adjust_stock(%L, %L, 1, ''sale'', null, null)', loc1, v1), 'not allowed here') then raise exception 'the reserved reason sale was accepted from a client'; end if;
  perform pg_temp.as_user(u1); set local role authenticated;
  r := public.commerce_location_adjust_stock(loc1, v1, -3, 'theft', 'taken from the counter', 'key-theft-000001');
  reset role;
  if (r ->> 'quantity_after')::int <> 7 then raise exception 'theft: %', r; end if;
  perform pg_temp.as_user(u1); set local role authenticated;
  r := public.commerce_location_count_stock(loc1, v1, 5, 'shelf count', 'key-count-000001');
  reset role;
  if (r ->> 'quantity_after')::int <> 5 or not (r ->> 'changed')::boolean then raise exception 'count: %', r; end if;
  perform pg_temp.as_user(u1); set local role authenticated;
  r := public.commerce_location_count_stock(loc1, v1, 5);
  reset role;
  if (r ->> 'changed')::boolean then raise exception 'a matching count was logged as a change'; end if;
  select count(*) into n from public.commerce_location_stock_movements where location_id = loc1 and variant_id = v1;
  if n <> 3 then raise exception 'expected 3 logged movements (receive, theft, count), got %', n; end if;
  select sum(delta) into q from public.commerce_location_stock_movements where location_id = loc1 and variant_id = v1;
  if q <> 5 then raise exception 'the log does not add up to the stock (%)', q; end if;

  -- nobody writes the tables directly
  if not pg_temp.refused_as(u1, format('update public.commerce_location_stock set quantity = 999 where location_id = %L', loc1), 'permission denied') then raise exception 'a client updated stock directly'; end if;
  if not pg_temp.refused_as(u1, format('insert into public.commerce_locations(client_id, storefront_id, name) values (%L, %L, ''Sneaky'')', c1, f1), 'permission denied') then raise exception 'a client inserted a location directly'; end if;
  if not pg_temp.refused_as(u1, format('delete from public.commerce_location_stock_movements where location_id = %L', loc1), 'permission denied') then raise exception 'a client deleted the log'; end if;
  if not pg_temp.refused_as(null, format('select public.commerce_location_adjust_stock(%L, %L, 1, ''received'', null, null)', loc1, v1), 'Client access required') then raise exception 'anon adjusted stock'; end if;
  perform pg_temp.as_user(null);
  begin
    set local role anon;
    perform public.commerce_location_adjust_stock(loc1, v1, 1, 'received', null, null);
    reset role;
    raise exception 'the real anon role could call the adjust function';
  exception when insufficient_privilege then reset role;
  end;

  -- a different client sees and touches nothing
  if pg_temp.count_as(u2, 'public.commerce_locations') <> 1 then raise exception 'client two sees the wrong number of locations'; end if;
  if pg_temp.count_as(u2, 'public.commerce_location_stock') <> 0 or pg_temp.count_as(u2, 'public.commerce_spots') <> 0 or pg_temp.count_as(u2, 'public.commerce_location_stock_movements') <> 0 then raise exception 'client two can read client one rows'; end if;
  if not pg_temp.refused_as(u2, format('select public.commerce_location_adjust_stock(%L, %L, 1, ''received'', null, null)', loc1, v1), 'location was not found') then raise exception 'client two adjusted client one location'; end if;
  if not pg_temp.refused_as(u2, format('select public.commerce_location_adjust_stock(%L, %L, 1, ''received'', null, null)', loc2, v1), 'product was not found') then raise exception 'client two used client one product'; end if;
  if pg_temp.count_as(ow, 'public.commerce_location_stock') <> 1 then raise exception 'the owner cannot read stock'; end if;

  -- what shoppers see
  update public.commerce_location_stock set spot_id = sp1, low_threshold = 2 where location_id = loc1 and variant_id = v1;
  perform pg_temp.as_user(null); set local role anon;
  select to_jsonb(a)::text into txt from public.commerce_public_availability('stock-one', v1) a limit 1;
  reset role;
  if txt is null then raise exception 'shoppers see no availability'; end if;
  if txt not like '%Aisle 7%' or txt not like '%in_stock%' then raise exception 'public row wrong: %', txt; end if;
  if txt like '%Back storage%' or txt like '%private%' or txt like '%quantity%' then raise exception 'private data leaked to shoppers: %', txt; end if;
  perform pg_temp.as_user(null); set local role anon;
  select count(*) into n from public.commerce_public_availability('stock-one', v2);
  reset role;
  if n <> 0 then raise exception 'a product from another store showed up (%)', n; end if;
  update public.commerce_location_stock set quantity = 2 where location_id = loc1 and variant_id = v1;
  perform pg_temp.as_user(null); set local role anon;
  select availability into txt from public.commerce_public_availability('stock-one', v1);
  reset role;
  if txt <> 'low' then raise exception 'expected low, got %', txt; end if;
  update public.commerce_location_stock set quantity = 0 where location_id = loc1 and variant_id = v1;
  perform pg_temp.as_user(null); set local role anon;
  select availability into txt from public.commerce_public_availability('stock-one', v1);
  reset role;
  if txt <> 'out' then raise exception 'expected out, got %', txt; end if;
  update public.commerce_storefronts set status = 'paused' where id = f1;
  perform pg_temp.as_user(null); set local role anon;
  select count(*) into n from public.commerce_public_availability('stock-one', v1);
  reset role;
  if n <> 0 then raise exception 'a paused store still shows availability'; end if;
  update public.commerce_storefronts set status = 'active' where id = f1;
  perform pg_temp.as_user(null);
  begin
    set local role anon;
    perform * from public.commerce_location_low_stock();
    reset role;
    raise exception 'the real anon role could read the low-stock list';
  exception when insufficient_privilege then reset role;
  end;

  -- low stock list: own rows only
  update public.commerce_location_stock set quantity = 1 where location_id = loc1 and variant_id = v1;
  perform pg_temp.as_user(u1); set local role authenticated;
  select count(*) into n from public.commerce_location_low_stock();
  reset role;
  if n <> 1 then raise exception 'low-stock list for the owner of the stock has % rows', n; end if;
  perform pg_temp.as_user(u2); set local role authenticated;
  select count(*) into n from public.commerce_location_low_stock();
  reset role;
  if n <> 0 then raise exception 'client two sees client one low stock'; end if;

  -- reservations (order path only): hold stock without changing what is on hand
  update public.commerce_location_stock set quantity = 10, reserved_quantity = 0, low_threshold = 2 where location_id = loc1 and variant_id = v1;
  perform set_config('request.jwt.claim.role', 'service_role', true);
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  r := public.commerce_location_reserve_stock(loc1, v1, 3, null, 'reserve-key-0001');
  if (r->>'reserved_after')::int <> 3 or (r->>'repeated')::boolean then raise exception 'first reserve wrong: %', r; end if;
  r := public.commerce_location_reserve_stock(loc1, v1, 3, null, 'reserve-key-0001');
  if (r->>'reserved_after')::int <> 3 or not (r->>'repeated')::boolean then raise exception 'repeated reserve key applied twice: %', r; end if;
  select reserved_quantity into q from public.commerce_location_stock where location_id = loc1 and variant_id = v1;
  if q <> 3 then raise exception 'reserved is % after a repeated key, expected 3', q; end if;
  begin
    perform public.commerce_location_reserve_stock(loc1, v1, 8, null, 'reserve-key-0002');
    raise exception 'reserved more than available';
  exception when others then if position('Not enough stock to reserve' in sqlerrm) = 0 then raise; end if;
  end;
  select quantity into q from public.commerce_location_stock where location_id = loc1 and variant_id = v1;
  if q <> 10 then raise exception 'on-hand quantity changed by a reservation (%)', q; end if;
  perform public.commerce_location_reserve_stock(loc1, v1, 5, null, 'reserve-key-0003');
  perform pg_temp.as_user(null); set local role anon;
  select availability into txt from public.commerce_public_availability('stock-one', v1);
  reset role;
  if txt <> 'low' then raise exception 'available 2 of threshold 2 should be low, got %', txt; end if;
  perform set_config('request.jwt.claim.role', 'service_role', true);
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform public.commerce_location_reserve_stock(loc1, v1, 2, null, 'reserve-key-0004');
  perform pg_temp.as_user(null); set local role anon;
  select availability into txt from public.commerce_public_availability('stock-one', v1);
  reset role;
  if txt <> 'out' then raise exception 'a fully reserved item should show out, got %', txt; end if;
  if not pg_temp.refused_as(u1, format('select public.commerce_location_adjust_stock(%L, %L, -1, ''correction'', null, null)', loc1, v1), 'already reserved') then raise exception 'stock was lowered below what is reserved'; end if;
  begin
    update public.commerce_location_stock set reserved_quantity = 11 where location_id = loc1 and variant_id = v1;
    raise exception 'the table allowed reserved to exceed on-hand';
  exception when check_violation then null;
  end;
  perform set_config('request.jwt.claim.role', 'service_role', true);
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  r := public.commerce_location_release_stock(loc1, v1, 4, null, 'release-key-0001');
  if (r->>'reserved_after')::int <> 6 then raise exception 'release wrong: %', r; end if;
  r := public.commerce_location_release_stock(loc1, v1, 4, null, 'release-key-0001');
  if (r->>'reserved_after')::int <> 6 or not (r->>'repeated')::boolean then raise exception 'repeated release key applied twice: %', r; end if;
  begin
    perform public.commerce_location_release_stock(loc1, v1, 7, null, 'release-key-0002');
    raise exception 'released more than reserved';
  exception when others then if position('Cannot release more' in sqlerrm) = 0 then raise; end if;
  end;
  select count(*) into n from public.commerce_location_stock_movements where location_id = loc1 and variant_id = v1 and reason in ('reserve','release') and delta = 0;
  if n <> 4 then raise exception 'expected 4 reserve and release log rows with no on-hand change, got %', n; end if;
  -- consume: a reservation becomes a real sale (quantity 10, reserved 6 at this point)
  r := public.commerce_location_consume_stock(loc1, v1, 2, ord1, 'sale-key-0001');
  if (r->>'quantity_after')::int <> 8 or (r->>'reserved_after')::int <> 4 or (r->>'repeated')::boolean then raise exception 'first sale wrong: %', r; end if;
  r := public.commerce_location_consume_stock(loc1, v1, 2, ord1, 'sale-key-0001');
  if (r->>'quantity_after')::int <> 8 or (r->>'reserved_after')::int <> 4 or not (r->>'repeated')::boolean then raise exception 'repeated sale key applied twice: %', r; end if;
  select quantity, reserved_quantity into q, rq from public.commerce_location_stock where location_id = loc1 and variant_id = v1;
  if q <> 8 or rq <> 4 then raise exception 'sale left quantity % reserved %, expected 8 and 4', q, rq; end if;
  begin
    perform public.commerce_location_consume_stock(loc1, v1, 5, ord1, 'sale-key-0002');
    raise exception 'sold more than was reserved';
  exception when others then if position('Cannot sell more than is reserved' in sqlerrm) = 0 then raise; end if;
  end;
  begin
    perform public.commerce_location_consume_stock(loc1, v1, 0, ord1, 'sale-key-0003');
    raise exception 'a zero sale was accepted';
  exception when others then if position('more than zero' in sqlerrm) = 0 then raise; end if;
  end;
  -- return: only up to what that order sold, only once per key
  r := public.commerce_location_return_stock(loc1, v1, 1, ord1, 'return-key-0001');
  if (r->>'quantity_after')::int <> 9 or (r->>'repeated')::boolean then raise exception 'first return wrong: %', r; end if;
  r := public.commerce_location_return_stock(loc1, v1, 1, ord1, 'return-key-0001');
  if (r->>'quantity_after')::int <> 9 or not (r->>'repeated')::boolean then raise exception 'repeated return key applied twice: %', r; end if;
  begin
    perform public.commerce_location_return_stock(loc1, v1, 2, ord1, 'return-key-0002');
    raise exception 'returned more than the order sold';
  exception when others then if position('Cannot return more than was sold' in sqlerrm) = 0 then raise; end if;
  end;
  begin
    perform public.commerce_location_return_stock(loc1, v1, 1, ord2, 'return-key-0003');
    raise exception 'returned against an order that sold nothing';
  exception when others then if position('Cannot return more than was sold' in sqlerrm) = 0 then raise; end if;
  end;
  begin
    perform public.commerce_location_return_stock(loc1, v1, 1, null, 'return-key-0004');
    raise exception 'a return with no order was accepted';
  exception when others then if position('must name the order' in sqlerrm) = 0 then raise; end if;
  end;
  select quantity, reserved_quantity into q, rq from public.commerce_location_stock where location_id = loc1 and variant_id = v1;
  if q <> 9 or rq <> 4 then raise exception 'after the return quantity % reserved %, expected 9 and 4', q, rq; end if;
  select count(*) into n from public.commerce_location_stock_movements where location_id = loc1 and variant_id = v1 and order_id = ord1 and ((reason = 'sale' and delta = -2 and reserved_delta = -2) or (reason = 'return' and delta = 1 and reserved_delta = 0));
  if n <> 2 then raise exception 'expected exactly one sale row and one return row in the log, got %', n; end if;
  if not pg_temp.refused_as(u1, format('select public.commerce_location_consume_stock(%L, %L, 1, %L, ''sale-key-0009'')', loc1, v1, ord1), 'permission denied') then raise exception 'a client could sell stock'; end if;
  if not pg_temp.refused_as(u1, format('select public.commerce_location_return_stock(%L, %L, 1, %L, ''return-key-0009'')', loc1, v1, ord1), 'permission denied') then raise exception 'a client could return stock'; end if;
  if not pg_temp.refused_as(u1, format('select public.commerce_location_reserve_stock(%L, %L, 1, null, ''reserve-key-0009'')', loc1, v1), 'permission denied') then raise exception 'a client could reserve stock'; end if;
  if not pg_temp.refused_as(u1, format('select public.commerce_location_release_stock(%L, %L, 1, null, ''release-key-0009'')', loc1, v1), 'permission denied') then raise exception 'a client could release stock'; end if;
  -- transfers between the client's own locations (loc1 has quantity 9, reserved 4, so 5 are free)
  perform pg_temp.as_user(u1); set local role authenticated;
  r := public.commerce_location_transfer_stock(loc1, loc3, v1, 3, 'to the second shop', 'transfer-key-0001');
  reset role;
  if (r->>'from_after')::int <> 6 or (r->>'to_after')::int <> 3 or (r->>'repeated')::boolean then raise exception 'first transfer wrong: %', r; end if;
  perform pg_temp.as_user(u1); set local role authenticated;
  r := public.commerce_location_transfer_stock(loc1, loc3, v1, 3, 'to the second shop', 'transfer-key-0001');
  reset role;
  if (r->>'from_after')::int <> 6 or (r->>'to_after')::int <> 3 or not (r->>'repeated')::boolean then raise exception 'repeated transfer key applied twice: %', r; end if;
  select coalesce(sum(quantity), 0) into q from public.commerce_location_stock where variant_id = v1 and location_id in (loc1, loc3);
  if q <> 9 then raise exception 'transfers must not change the total, got %', q; end if;
  select quantity, reserved_quantity into q, rq from public.commerce_location_stock where location_id = loc1 and variant_id = v1;
  if q <> 6 or rq <> 4 then raise exception 'source after transfer: quantity % reserved %, expected 6 and 4', q, rq; end if;
  if not pg_temp.refused_as(u1, format('select public.commerce_location_transfer_stock(%L, %L, %L, 3, null, ''transfer-key-0002'')', loc1, loc3, v1), 'Not enough free stock') then raise exception 'reserved units were moved'; end if;
  if not pg_temp.refused_as(u1, format('select public.commerce_location_transfer_stock(%L, %L, %L, 1, null, ''transfer-key-0003'')', loc1, loc1, v1), 'two different locations') then raise exception 'a transfer to the same place was accepted'; end if;
  if not pg_temp.refused_as(u1, format('select public.commerce_location_transfer_stock(%L, %L, %L, 1, null, ''transfer-key-0004'')', loc1, loc2, v1), 'location was not found') then raise exception 'a transfer into another business''s location was accepted'; end if;
  -- a business moving stock OUT of another business's location into its own (its own product has a stock row planted at that location)
  insert into public.commerce_location_stock (client_id, location_id, variant_id, quantity) values (c1, loc1, v2, 5);
  if not pg_temp.refused_as(u2, format('select public.commerce_location_transfer_stock(%L, %L, %L, 1, null, ''transfer-key-0010'')', loc1, loc2, v2), 'location was not found') then raise exception 'another business pulled stock out of this business''s location'; end if;
  delete from public.commerce_location_stock where location_id = loc1 and variant_id = v2;
  if not pg_temp.refused_as(u2, format('select public.commerce_location_transfer_stock(%L, %L, %L, 1, null, ''transfer-key-0005'')', loc1, loc3, v1), 'location was not found') then raise exception 'another business moved this business''s stock'; end if;
  if not pg_temp.refused_as(u1, format('select public.commerce_location_transfer_stock(%L, %L, %L, 1, null, ''transfer-key-0006'')', loc1, loc3, v2), 'product was not found') then raise exception 'another business''s product was moved'; end if;
  if not pg_temp.refused_as(u1, format('select public.commerce_location_transfer_stock(%L, %L, %L, 0, null, ''transfer-key-0007'')', loc1, loc3, v1), 'more than zero') then raise exception 'a zero transfer was accepted'; end if;
  if not pg_temp.refused_as(u1, format('select public.commerce_location_transfer_stock(%L, %L, %L, 1, null, null)', loc1, loc3, v1), 'key of 8 to 100') then raise exception 'a transfer with no key was accepted'; end if;
  update public.commerce_locations set is_active = false where id = loc3;
  if not pg_temp.refused_as(u1, format('select public.commerce_location_transfer_stock(%L, %L, %L, 1, null, ''transfer-key-0008'')', loc1, loc3, v1), 'location was not found') then raise exception 'a transfer into an inactive location was accepted'; end if;
  update public.commerce_locations set is_active = true where id = loc3;
  select count(*) into n from public.commerce_location_stock_movements where variant_id = v1 and ((reason = 'transfer_out' and location_id = loc1 and delta = -3 and idempotency_key = 'transfer-key-0001:out') or (reason = 'transfer_in' and location_id = loc3 and delta = 3 and idempotency_key = 'transfer-key-0001:in'));
  if n <> 2 then raise exception 'expected one transfer_out and one transfer_in row, got %', n; end if;
  select count(*) into n from public.commerce_location_stock_movements where reason in ('transfer_out','transfer_in');
  if n <> 2 then raise exception 'refused transfers must log nothing, got % transfer rows', n; end if;
  if not pg_temp.refused_as(u1, format('select public.commerce_location_adjust_stock(%L, %L, 1, ''transfer_in'', null, null)', loc1, v1), 'not allowed here') then raise exception 'a client used a transfer reason directly'; end if;
  perform pg_temp.as_user(null);
  begin
    set local role anon;
    perform public.commerce_location_transfer_stock(loc1, loc3, v1, 1, null, 'transfer-key-0009');
    reset role;
    raise exception 'anon could transfer stock';
  exception when insufficient_privilege then reset role;
  end;
  -- owner action: return to stock (loc1 / v1 now has quantity 6, reserved 4)
  insert into public.commerce_orders(client_id, storefront_id, order_number, customer_name, fulfillment_status, fulfillment_stage) values (c1, f1, 'RTS-1', 'Sample Buyer', 'fulfilled', 'delivered') returning id into ordA;
  insert into public.commerce_orders(client_id, storefront_id, order_number, customer_name, fulfillment_status, fulfillment_stage) values (c1, f1, 'RTS-2', 'Sample Buyer', 'unfulfilled', 'processing') returning id into ordP;
  insert into public.commerce_orders(client_id, storefront_id, order_number, customer_name, fulfillment_status, fulfillment_stage) values (c2, f2, 'RTS-3', 'Sample Buyer', 'fulfilled', 'delivered') returning id into ordX;
  perform set_config('request.jwt.claim.role', 'service_role', true);
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform public.commerce_location_reserve_stock(loc1, v1, 2, ordA, 'rts-reserve-0001');
  perform public.commerce_location_consume_stock(loc1, v1, 2, ordA, 'rts-sale-0001');
  perform pg_temp.as_user(u1); set local role authenticated;
  r := public.commerce_owner_return_to_stock(ordA, loc1, v1, 1, 'customer sent it back', 'rts-return-0001');
  reset role;
  if (r->>'quantity_after')::int <> 5 or (r->>'repeated')::boolean then raise exception 'owner return wrong: %', r; end if;
  perform pg_temp.as_user(u1); set local role authenticated;
  r := public.commerce_owner_return_to_stock(ordA, loc1, v1, 1, 'customer sent it back', 'rts-return-0001');
  reset role;
  if (r->>'quantity_after')::int <> 5 or not (r->>'repeated')::boolean then raise exception 'repeated owner return applied twice: %', r; end if;
  select count(*) into n from public.commerce_location_stock_movements where order_id = ordA and reason = 'return' and delta = 1 and note = 'customer sent it back';
  if n <> 1 then raise exception 'expected one logged return with its note, got %', n; end if;
  if not pg_temp.refused_as(u1, format('select public.commerce_owner_return_to_stock(%L, %L, %L, 2, null, ''rts-return-0002'')', ordA, loc1, v1), 'Cannot return more than was sold') then raise exception 'owner returned more than the order sold'; end if;
  if not pg_temp.refused_as(u1, format('select public.commerce_owner_return_to_stock(%L, %L, %L, 1, null, ''rts-return-0003'')', ordP, loc1, v1), 'Only a delivered or refunded') then raise exception 'an order that is not delivered was returned to stock'; end if;
  if not pg_temp.refused_as(u2, format('select public.commerce_owner_return_to_stock(%L, %L, %L, 1, null, ''rts-return-0004'')', ordA, loc1, v1), 'order was not found') then raise exception 'another business returned this business''s order'; end if;
  if not pg_temp.refused_as(u1, format('select public.commerce_owner_return_to_stock(%L, %L, %L, 1, null, ''rts-return-0005'')', ordX, loc1, v1), 'order was not found') then raise exception 'a client used another business''s order'; end if;
  if not pg_temp.refused_as(u1, format('select public.commerce_owner_return_to_stock(%L, %L, %L, 1, null, ''rts-return-0006'')', ordA, loc2, v1), 'location was not found') then raise exception 'a client used another business''s location'; end if;
  if not pg_temp.refused_as(u1, format('select public.commerce_owner_return_to_stock(%L, %L, %L, 1, null, null)', ordA, loc1, v1), 'key of 8 to 120') then raise exception 'an owner return with no key was accepted'; end if;
  if not pg_temp.refused_as(u1, format('select public.commerce_location_return_stock_core(%L, %L, 1, %L, ''rts-return-0008'', null)', loc1, v1, ordA), 'permission denied') then raise exception 'a client called the internal return function directly'; end if;
  select quantity into q from public.commerce_location_stock where location_id = loc1 and variant_id = v1;
  if q <> 5 then raise exception 'refused owner returns changed stock, quantity %', q; end if;
  perform pg_temp.as_user(null);
  begin
    set local role anon;
    perform public.commerce_owner_return_to_stock(ordA, loc1, v1, 1, null, 'rts-return-0009');
    reset role;
    raise exception 'anon could return to stock';
  exception when insufficient_privilege then reset role;
  end;
  perform pg_temp.as_user(null);
  begin
    set local role anon;
    perform public.commerce_location_reserve_stock(loc1, v1, 1, null, 'reserve-key-0008');
    reset role;
    raise exception 'anon could reserve stock';
  exception when insufficient_privilege then reset role;
  end;
  begin
    set local role anon;
    perform public.commerce_location_consume_stock(loc1, v1, 1, ord1, 'sale-key-0008');
    reset role;
    raise exception 'anon could sell stock';
  exception when insufficient_privilege then reset role;
  end;
  begin
    set local role anon;
    perform public.commerce_location_return_stock(loc1, v1, 1, ord1, 'return-key-0008');
    reset role;
    raise exception 'anon could return stock';
  exception when insufficient_privilege then reset role;
  end;
end $$;

select 'DRAFT_TEST_OK';
rollback;

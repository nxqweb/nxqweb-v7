-- Regression test for migration 310 (shop places setup, depends on 307). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
begin;
-- These made-up clients have a store: draft 66 (parts of one site) only opens a store for a client who has the Store product.
create function pg_temp.has_a_store() returns trigger language plpgsql as $has$ begin insert into public.client_products (client_id, product_family_slug) values (new.id, 'commerce') on conflict do nothing; return new; end $has$;
create trigger zz_test_has_a_store after insert on public.clients for each row execute function pg_temp.has_a_store();
select set_config('request.jwt.claim.role', 'service_role', true);

insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
 ('ffffffff-0000-0000-0000-0000000031a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','places-one@synthetic.invalid','',now(),'{}','{"business_name":"Places One Co","product_family":"commerce"}'),
 ('ffffffff-0000-0000-0000-0000000031a2','00000000-0000-0000-0000-000000000000','authenticated','authenticated','places-two@synthetic.invalid','',now(),'{}','{"business_name":"Places Two Co","product_family":"commerce"}'),
 ('ffffffff-0000-0000-0000-0000000031a3','00000000-0000-0000-0000-000000000000','authenticated','authenticated','places-three@synthetic.invalid','',now(),'{}','{"business_name":"Places Three Co","product_family":"commerce"}');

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
create or replace function pg_temp.call_as(uid uuid, stmt text) returns jsonb language plpgsql as $f$
declare r jsonb;
begin
  perform pg_temp.as_user(uid);
  execute 'set local role authenticated';
  execute stmt into r;
  reset role;
  return r;
end $f$;

do $$
declare
  u1 uuid := 'ffffffff-0000-0000-0000-0000000031a1';
  u2 uuid := 'ffffffff-0000-0000-0000-0000000031a2';
  u3 uuid := 'ffffffff-0000-0000-0000-0000000031a3';
  c1 uuid; c2 uuid; f1 uuid; f2 uuid; pr1 uuid; pr2 uuid; v1 uuid; v2 uuid; locA uuid; locB uuid; spA uuid; spB uuid; r jsonb; n integer; q integer; t integer; i integer;
begin
  select id into c1 from public.clients where auth_user_id = u1;
  select id into c2 from public.clients where auth_user_id = u2;
  if c1 is null or c2 is null then raise exception 'client fixtures missing (test would be vacuous)'; end if;
  insert into public.commerce_storefronts(client_id, store_name, store_slug, status) values (c1, 'Places One', 'places-one', 'active') returning id into f1;
  insert into public.commerce_storefronts(client_id, store_name, store_slug, status) values (c2, 'Places Two', 'places-two', 'active') returning id into f2;
  insert into public.commerce_products(client_id, storefront_id, name, slug) values (c1, f1, 'Candle', 'candle') returning id into pr1;
  insert into public.commerce_products(client_id, storefront_id, name, slug) values (c2, f2, 'Soap', 'soap') returning id into pr2;
  insert into public.commerce_product_variants(client_id, storefront_id, product_id, title) values (c1, f1, pr1, 'Large') returning id into v1;
  insert into public.commerce_product_variants(client_id, storefront_id, product_id, title) values (c2, f2, pr2, 'Bar') returning id into v2;

  -- creating places
  r := pg_temp.call_as(u1, $q$select public.commerce_location_save(null, '  Main Street ', '1 Main St', 'Portland', 'OR', 'US', 'America/Los_Angeles', true)$q$);
  locA := (r ->> 'location_id')::uuid;
  if locA is null or not (r ->> 'created')::boolean then raise exception 'create failed: %', r; end if;
  select count(*) into n from public.commerce_locations where id = locA and client_id = c1 and storefront_id = f1 and name = 'Main Street' and is_active;
  if n <> 1 then raise exception 'the new place is not stored under the right client, store and trimmed name'; end if;
  if not pg_temp.refused_as(u1, $q$select public.commerce_location_save(null, ' main street')$q$, 'already have a place with that name') then raise exception 'duplicate name (different case) accepted'; end if;
  if not pg_temp.refused_as(u1, $q$select public.commerce_location_save(null, '   ')$q$, 'needs a name') then raise exception 'empty name accepted'; end if;
  if not pg_temp.refused_as(u1, $q$select public.commerce_location_save(null, 'X', null, null, null, 'us')$q$, 'two capital letters') then raise exception 'lowercase country accepted'; end if;
  if not pg_temp.refused_as(u1, $q$select public.commerce_location_save(null, 'X', null, null, null, null, 'Nowhere/Land')$q$, 'time zone') then raise exception 'unknown time zone accepted'; end if;
  if not pg_temp.refused_as(null, $q$select public.commerce_location_save(null, 'Anon place')$q$, 'Client access required') then raise exception 'anon created a place'; end if;
  if not pg_temp.refused_as(u3, $q$select public.commerce_location_save(null, 'No store yet')$q$, 'Set up your store first') then raise exception 'a client with no store created a place'; end if;
  r := pg_temp.call_as(u1, $q$select public.commerce_location_save(null, 'Stockroom')$q$);
  locB := (r ->> 'location_id')::uuid;

  -- editing: own only
  r := pg_temp.call_as(u1, format($q$select public.commerce_location_save(%L, 'Main Street Shop', null, 'Portland', 'OR', 'US', 'America/Los_Angeles', true)$q$, locA));
  select count(*) into n from public.commerce_locations where id = locA and name = 'Main Street Shop' and address_line is null;
  if n <> 1 then raise exception 'edit did not apply'; end if;
  if not pg_temp.refused_as(u2, format($q$select public.commerce_location_save(%L, 'Hijacked')$q$, locA), 'location was not found') then raise exception 'another business edited my place'; end if;
  if not pg_temp.refused_as(u1, format($q$select public.commerce_location_save(%L, 'Stockroom')$q$, locA), 'already have a place with that name') then raise exception 'rename onto an existing name accepted'; end if;

  -- limit of 20 active places
  for i in 1..18 loop perform pg_temp.call_as(u1, format($q$select public.commerce_location_save(null, 'Extra %s')$q$, i)); end loop;
  select count(*) into n from public.commerce_locations where client_id = c1 and is_active;
  if n <> 20 then raise exception 'expected 20 active places, got %', n; end if;
  if not pg_temp.refused_as(u1, $q$select public.commerce_location_save(null, 'One too many')$q$, 'at most 20') then raise exception 'a 21st active place was accepted'; end if;

  -- switching off: refused while stock is there
  insert into public.commerce_location_stock(client_id, location_id, variant_id, quantity) values (c1, locB, v1, 4);
  if not pg_temp.refused_as(u1, format($q$select public.commerce_location_save(%L, 'Stockroom', null, null, null, null, null, false)$q$, locB), 'still has stock') then raise exception 'a place with stock was switched off'; end if;
  update public.commerce_location_stock set quantity = 0 where location_id = locB;
  r := pg_temp.call_as(u1, format($q$select public.commerce_location_save(%L, 'Stockroom', null, null, null, null, null, false)$q$, locB));
  select count(*) into n from public.commerce_locations where id = locB and not is_active;
  if n <> 1 then raise exception 'an empty place could not be switched off'; end if;
  r := pg_temp.call_as(u1, format($q$select public.commerce_location_save(%L, 'Stockroom', null, null, null, null, null, true)$q$, locB));
  select count(*) into n from public.commerce_locations where id = locB and is_active;
  if n <> 1 then raise exception 'a place could not be switched back on'; end if;
  delete from public.commerce_locations where client_id = c1 and name like 'Extra %';

  -- spots
  r := pg_temp.call_as(u1, format($q$select public.commerce_spot_save(%L, null, 'shelf', null, 'Back wall, shelf C')$q$, locA));
  spA := (r ->> 'spot_id')::uuid;
  if spA is null then raise exception 'spot with only a private label refused: %', r; end if;
  if not pg_temp.refused_as(u1, format($q$select public.commerce_spot_save(%L, null, 'shelf', '  ', null)$q$, locA), 'public or a private label') then raise exception 'spot with no label accepted'; end if;
  if not pg_temp.refused_as(u1, format($q$select public.commerce_spot_save(%L, null, 'closet', 'x', null)$q$, locA), 'not allowed') then raise exception 'unknown spot kind accepted'; end if;
  if not pg_temp.refused_as(u2, format($q$select public.commerce_spot_save(%L, null, 'aisle', 'Aisle 1', null)$q$, locA), 'location was not found') then raise exception 'spot added to another business place'; end if;
  r := pg_temp.call_as(u1, format($q$select public.commerce_spot_save(%L, %L, 'aisle', 'Aisle 7', 'Back wall, shelf C')$q$, locA, spA));
  select count(*) into n from public.commerce_spots where id = spA and kind = 'aisle' and public_label = 'Aisle 7';
  if n <> 1 then raise exception 'spot edit did not apply'; end if;
  if not pg_temp.refused_as(u2, format($q$select public.commerce_spot_save(%L, %L, 'aisle', 'Mine now', null)$q$, locA, spA), 'location was not found') then raise exception 'another business edited my spot'; end if;
  r := pg_temp.call_as(u1, format($q$select public.commerce_spot_save(%L, null, 'shelf', 'Shelf 2', null)$q$, locB));
  spB := (r ->> 'spot_id')::uuid;
  if not pg_temp.refused_as(u1, format($q$select public.commerce_spot_save(%L, %L, 'aisle', 'Moved', null)$q$, locA, spB), 'spot was not found') then raise exception 'a spot of one place was edited through another place'; end if;

  -- low-stock mark and spot per product per place
  r := pg_temp.call_as(u1, format($q$select public.commerce_location_set_stock_settings(%L, %L, 3, %L)$q$, locA, v1, spA));
  select count(*), max(low_threshold), max(quantity) into n, q, t from public.commerce_location_stock where location_id = locA and variant_id = v1 and spot_id = spA;
  if n <> 1 or q <> 3 or t <> 0 then raise exception 'settings not stored (n=%, mark=%, qty=%)', n, q, t; end if;
  update public.commerce_location_stock set quantity = 9 where location_id = locA and variant_id = v1;
  r := pg_temp.call_as(u1, format($q$select public.commerce_location_set_stock_settings(%L, %L, 5, null)$q$, locA, v1));
  select low_threshold, quantity, (spot_id is null)::int into q, t, n from public.commerce_location_stock where location_id = locA and variant_id = v1;
  if q <> 5 or t <> 9 or n <> 1 then raise exception 'changing the mark changed the quantity or kept the spot (mark=%, qty=%, spot cleared=%)', q, t, n; end if;
  if not pg_temp.refused_as(u1, format($q$select public.commerce_location_set_stock_settings(%L, %L, -1, null)$q$, locA, v1), 'between 0 and 100000') then raise exception 'negative mark accepted'; end if;
  if not pg_temp.refused_as(u1, format($q$select public.commerce_location_set_stock_settings(%L, %L, 1, %L)$q$, locA, v1, spB), 'spot was not found') then raise exception 'a spot from another place was attached'; end if;
  if not pg_temp.refused_as(u1, format($q$select public.commerce_location_set_stock_settings(%L, %L, 1, null)$q$, locA, v2), 'product was not found') then raise exception 'another business product was used'; end if;
  if not pg_temp.refused_as(u2, format($q$select public.commerce_location_set_stock_settings(%L, %L, 1, null)$q$, locA, v2), 'location was not found') then raise exception 'another business place was used'; end if;
  if not pg_temp.refused_as(null, format($q$select public.commerce_location_set_stock_settings(%L, %L, 1, null)$q$, locA, v1), 'Client access required') then raise exception 'anon changed settings'; end if;

  -- the new functions are not open to visitors, and tables stay closed to direct writes
  if has_function_privilege('anon', 'public.commerce_location_save(uuid, text, text, text, text, text, text, boolean)', 'execute') then raise exception 'anon can call location_save'; end if;
  if has_function_privilege('anon', 'public.commerce_spot_save(uuid, uuid, text, text, text)', 'execute') then raise exception 'anon can call spot_save'; end if;
  if has_function_privilege('anon', 'public.commerce_location_set_stock_settings(uuid, uuid, integer, uuid)', 'execute') then raise exception 'anon can call set_stock_settings'; end if;
  if not pg_temp.refused_as(u1, format($q$update public.commerce_spots set public_label = 'x' where id = %L$q$, spA), 'permission denied') then raise exception 'a client wrote a spot directly'; end if;
end
$$;

select 'DRAFT_TEST_OK';
rollback;

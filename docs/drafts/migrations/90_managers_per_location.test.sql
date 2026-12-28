-- Regression test for draft 90 (managers per location). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
-- One business with two locations and one of everything at each, a second business, and every way a person tied to one location could look over the fence.
begin;
create function pg_temp.has_products() returns trigger language plpgsql as $has$ begin insert into public.client_products (client_id, product_family_slug) values (new.id, 'commerce'), (new.id, 'booking'), (new.id, 'business') on conflict do nothing; return new; end $has$;
create trigger zz_test_has_products after insert on public.clients for each row execute function pg_temp.has_products();
select set_config('request.jwt.claim.role', 'service_role', true);
insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
 ('90000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','places-a@synthetic.invalid','',now(),'{}','{"business_name":"Places A","product_family_slug":"commerce","product_tier_key":"growth"}'),
 ('90000000-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','places-b@synthetic.invalid','',now(),'{}','{"business_name":"Places B","product_family_slug":"commerce","product_tier_key":"growth"}');
insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data)
 select ('90000000-0000-0000-0000-00000000001' || n)::uuid,'00000000-0000-0000-0000-000000000000','authenticated','authenticated', 'places-' || who || '@synthetic.invalid','',now(),'{}','{}' from unnest(array['north','whole','viewer']) with ordinality x(who, n);

create or replace function pg_temp.as_user(uid uuid) returns void language plpgsql as $f$
declare who text := case when uid is null then 'service_role' else 'authenticated' end;
begin
  perform set_config('request.jwt.claim.sub', coalesce(uid::text, ''), true), set_config('request.jwt.claim.role', who, true),
    set_config('request.jwt.claims', json_build_object('sub', coalesce(uid::text, ''), 'role', who, 'aal', 'aal1')::text, true);
end $f$;
create or replace function pg_temp.must_fail(stmt text, expected text) returns void language plpgsql as $f$
begin
  begin execute stmt; exception when others then if position(expected in sqlerrm) = 0 then raise exception 'wrong refusal for %: %', stmt, sqlerrm; end if; return; end;
  raise exception 'must be refused: %', stmt;
end $f$;
create or replace function pg_temp.reads(what text) returns text language plpgsql as $f$ -- with the real row rules
declare got text; begin set local role authenticated; execute what into got; reset role; return coalesce(got, ''); end $f$;
create or replace function pg_temp.joins(main uuid, person uuid, role text, places uuid[]) returns uuid language plpgsql as $f$
declare code text; mail text := (select email from auth.users where id = person);
begin
  perform pg_temp.as_user(main); code := public.client_invite_staff(mail, 'Person', role, places)->>'code';
  perform pg_temp.as_user(person); perform public.accept_staff_invite(code);
  return (select id from public.nxq_enterprise_members where auth_user_id = person);
end $f$;
create or replace function pg_temp.names(list jsonb, key text) returns text language sql as $f$ select coalesce(string_agg(e->>key, ',' order by e->>key), '') from jsonb_array_elements(list) e $f$;

do $$
declare
  a uuid := '90000000-0000-0000-0000-0000000000a1'; b uuid := '90000000-0000-0000-0000-0000000000b1'; north uuid := '90000000-0000-0000-0000-000000000011'; whole uuid := '90000000-0000-0000-0000-000000000012'; viewer uuid := '90000000-0000-0000-0000-000000000013';
  ca uuid; cb uuid; sa uuid; pa uuid; ln uuid; ls uuid; lo uuid; proj uuid; ws uuid; kim uuid; on1 uuid; os1 uuid; ow uuid; rn uuid; rs uuid; bn uuid; bs uuid; bk uuid; an uuid; as1 uuid; ledn uuid; leds uuid; mn uuid; mw uuid; x record; r jsonb; n bigint; act text;
begin
  select id into ca from public.clients where auth_user_id = a; select id into cb from public.clients where auth_user_id = b;
  update public.clients set monthly_price = 100, billing_status = 'active', billing_provider = 'manual', status = 'active' where id in (ca, cb);
  update public.client_staff_seats set seats = 5 where tier_key = 'growth';
  alter table public.client_locations disable trigger user; -- how many locations a plan holds is not the question here
  insert into public.client_locations(client_id, location_code, display_name, seo_slug, is_primary) values (ca, 'N', 'North', 'north', true) returning id into ln;
  insert into public.client_locations(client_id, location_code, display_name, seo_slug) values (ca, 'S', 'South', 'south') returning id into ls;
  insert into public.client_locations(client_id, location_code, display_name, seo_slug) values (cb, 'O', 'Other', 'other') returning id into lo;
  insert into public.commerce_storefronts(client_id, store_name, store_slug, status) values (ca, 'Places A', 'places-a-90', 'active') on conflict (client_id) do update set status = 'active' returning id into sa;
  insert into public.commerce_products(client_id, storefront_id, name, slug, status, base_price) values (ca, sa, 'Candle', 'candle', 'active', 10) returning id into pa;
  select id into proj from public.projects where client_id = ca limit 1;
  if proj is null then insert into public.projects(client_id, project_name) values (ca, 'Places') returning id into proj; end if;
  insert into public.booking_workspaces(client_id, project_id, status, public_slug, public_enabled, display_name) values (ca, proj, 'ready', 'places-a-90', true, 'Places A')
    on conflict (project_id) do update set status = 'ready', public_slug = excluded.public_slug, public_enabled = true returning id into ws;
  insert into public.booking_staff_profiles(workspace_id, client_id, project_id, staff_key, display_name, status) values (ws, ca, proj, 'kim', 'Kim', 'active') returning id into kim;

  -- ===== 1. without locations in use nothing is different =====
  insert into public.commerce_orders(client_id, storefront_id, order_number, customer_name, fulfillment_stage, payment_status, is_test) values (ca, sa, 'W-1', 'Ann', 'new', 'paid', false) returning id into ow;
  if (select location_id from public.commerce_orders where id = ow) is not null then raise exception 'an order got a location from nowhere'; end if;
  perform pg_temp.as_user(a);
  if (public.my_places()->>'in_use')::boolean or pg_temp.names(public.my_places()->'places', 'name') <> 'North,South' then raise exception 'my_places is wrong at the start: %', public.my_places(); end if;

  -- ===== 2. new work goes where the rule says =====
  perform pg_temp.must_fail(format('select public.save_my_place_rules(%L)', lo), 'not yours');
  perform public.save_my_place_rules(ls, ls, ls);
  if not (public.my_places()->>'in_use')::boolean or public.my_places()->'rules'->>'leads' <> ls::text then raise exception 'the rule was not kept'; end if;
  perform pg_temp.must_fail(format('select public.place_my_booking_person(%L, %L)', kim, lo), 'not yours');
  perform public.place_my_booking_person(kim, ln);
  perform pg_temp.as_user(b); perform pg_temp.must_fail(format('select public.place_my_booking_person(%L, %L)', kim, lo), 'not found');
  perform pg_temp.must_fail(format('select public.place_my_order(%L, %L)', ow, lo), 'not found'); perform pg_temp.must_fail(format('select public.place_my_order(%L, %L)', ow, ln), 'not yours');
  perform pg_temp.as_user(null);
  insert into public.commerce_orders(client_id, storefront_id, order_number, customer_name, fulfillment_stage, payment_status, is_test) values (ca, sa, 'S-1', 'Sue', 'new', 'paid', false) returning id into os1;
  insert into public.commerce_orders(client_id, storefront_id, order_number, customer_name, fulfillment_stage, payment_status, is_test, location_id) values (ca, sa, 'N-1', 'Nia', 'new', 'paid', false, ln) returning id into on1;
  insert into public.commerce_customer_requests(client_id, request_type, customer_name, customer_email, product_name, description) values (ca, 'custom_order', 'Sue', 's@synthetic.invalid', 'Big candle', 'South please') returning id into rs;
  insert into public.commerce_customer_requests(client_id, request_type, customer_name, customer_email, product_name, description, location_id) values (ca, 'custom_order', 'Nia', 'n@synthetic.invalid', 'Red candle', 'North please', ln) returning id into rn;
  insert into public.client_leads(client_id, contact_name, message) values (ca, 'Sue', 'Hello') returning id into leds;
  insert into public.client_leads(client_id, contact_name, message, location_id) values (ca, 'Nia', 'From the North page', ln) returning id into ledn;
  insert into public.client_leads(client_id, contact_name, message, location_id) values (ca, 'Odd', 'A page of somebody else', lo);
  insert into public.booking_appointment_requests(workspace_id, client_id, project_id, idempotency_key, requested_start_at, requested_end_at, timezone, contact_name, contact_email)
    values (ws, ca, proj, 'places-south-0001', now() + interval '3 days', now() + interval '3 days 1 hour', 'America/Los_Angeles', 'Sue', 's@synthetic.invalid') returning id into bs;
  insert into public.booking_appointment_requests(workspace_id, client_id, project_id, staff_profile_id, idempotency_key, requested_start_at, requested_end_at, timezone, contact_name, contact_email)
    values (ws, ca, proj, kim, 'places-north-0001', now() + interval '3 days', now() + interval '3 days 1 hour', 'America/Los_Angeles', 'Nia', 'n@synthetic.invalid') returning id into bn;
  if (select location_id from public.commerce_orders where id = os1) is distinct from ls or (select location_id from public.commerce_customer_requests where id = rs) is distinct from ls or (select assigned_location_id from public.client_leads where id = leds) is distinct from ls
    or (select location_id from public.booking_appointment_requests where id = bs) is distinct from ls then raise exception 'new work did not follow the rule'; end if;
  if (select assigned_location_id from public.client_leads where id = ledn) is distinct from ln then raise exception 'a lead from a location''s page belongs there'; end if;
  if (select assigned_location_id from public.client_leads where contact_name = 'Odd') is distinct from ls then raise exception 'a page of another business must not count'; end if;
  if (select location_id from public.booking_appointment_requests where id = bn) is distinct from ln then raise exception 'an appointment goes where the booked person works'; end if;

  -- ===== 3. tying a person to a location =====
  perform pg_temp.as_user(a);
  perform pg_temp.must_fail(format($q$select public.client_invite_staff('places-north@synthetic.invalid', 'N', 'manager', array[%L]::uuid[])$q$, lo), 'not yours');
  perform pg_temp.must_fail(format($q$select public.client_invite_staff('places-north@synthetic.invalid', 'N', 'products', array[%L]::uuid[])$q$, ln), 'the same at every location');
  mn := pg_temp.joins(a, north, 'manager', array[ln]); mw := pg_temp.joins(a, whole, 'manager', null); perform pg_temp.joins(a, viewer, 'viewer', array[ls]);
  perform pg_temp.as_user(a); r := public.client_team();
  if (select e->'places' from jsonb_array_elements(r->'members') e where e->>'id' = mn::text) <> jsonb_build_array(ln) or (select e->'places' from jsonb_array_elements(r->'members') e where e->>'id' = mw::text) <> '[]' then raise exception 'the team page does not show who works where'; end if;

  -- ===== 4. what the North manager sees =====
  perform pg_temp.as_user(north); r := public.my_staff_access();
  if (r->>'everywhere')::boolean or pg_temp.names(r->'places', 'name') <> 'North' or r->'areas'->>'products' <> 'see' or r->'areas' ? 'reports' or r->'areas'->>'orders' <> 'change' or r->'areas'->>'money' <> 'change' then raise exception 'wrong access: %', r; end if;
  r := public.staff_do('get_my_commerce_orders_page');
  if pg_temp.names(r->'orders', 'order_number') <> 'N-1' or (r->>'matching')::int <> 1 or (r->'summary'->>'orders')::int <> 1 then raise exception 'orders of another location are visible: %', r; end if;
  if (public.staff_do('get_my_commerce_orders_page', '{"p_search":"Sue"}')->>'matching')::int <> 0 then raise exception 'searching finds another location'; end if;
  r := public.staff_do('get_my_commerce_order_numbers'); if (r->>'ever')::int <> 1 or jsonb_array_length(r->'to_send_next') <> 1 then raise exception 'the numbers count another location: %', r; end if;
  if pg_temp.names(public.staff_do('list_my_commerce_customer_requests'), 'customer_name') <> 'Nia' then raise exception 'requests of another location are visible'; end if;
  if pg_temp.names(public.staff_do('list_my_booking_requests'), 'contact_name') <> 'Nia' then raise exception 'bookings of another location are visible'; end if;
  if (public.staff_do('get_my_booking_setup')->>'new_requests')::int <> 1 then raise exception 'the count of new bookings is about the whole business'; end if;
  if pg_temp.names(public.staff_do('current_client_leads_page', '{"target_view":"all"}')->'rows', 'contact_name') <> 'Nia' then raise exception 'leads of another location are visible'; end if;
  if pg_temp.reads('select string_agg(order_number, '','') from public.commerce_orders') <> 'N-1' then raise exception 'the read rule shows orders of another location'; end if;
  if pg_temp.names(public.staff_do('get_my_commerce_catalog')->'products', 'name') <> 'Candle' then raise exception 'products can be looked at'; end if;

  -- ===== 5. what they may do =====
  perform public.staff_do('update_my_commerce_order', jsonb_build_object('order_uuid', on1, 'next_fulfillment_status', 'processing'));
  perform public.staff_do('update_my_commerce_customer_request', jsonb_build_object('request_id', rn, 'new_status', 'reviewing'));
  perform public.staff_do('current_client_update_lead_status', jsonb_build_object('target_lead_id', ledn, 'target_status', 'contacted'));
  perform public.staff_do('confirm_my_booking_request', jsonb_build_object('p_request_id', bn));
  select id into an from public.booking_confirmed_appointments where request_id = bn;
  if (select location_id from public.booking_confirmed_appointments where id = an) is distinct from ln then raise exception 'the appointment is not where its request is'; end if;
  if nullif(current_setting('request.jwt.claims', true), '')::jsonb ? 'staff_places' then raise exception 'the locations stayed in the request after the call'; end if;

  -- ===== 6. and what not: everything that names a thing of South or of nobody =====
  perform pg_temp.as_user(a); perform public.confirm_my_booking_request(bs); select id into as1 from public.booking_confirmed_appointments where request_id = bs; perform pg_temp.as_user(north);
  if pg_temp.reads('select count(*)::text from public.booking_confirmed_appointments') <> '1' then raise exception 'the read rule shows appointments of another location'; end if;
  for x in select * from (values ('update_my_commerce_order', jsonb_build_object('order_uuid', os1, 'next_fulfillment_status', 'processing')), ('update_my_commerce_order', jsonb_build_object('order_uuid', ow, 'next_fulfillment_status', 'processing')),
      ('confirm_my_direct_payment_order', jsonb_build_object('order_uuid', os1)), ('confirm_my_late_direct_payment', jsonb_build_object('order_uuid', os1)),
      ('update_my_commerce_customer_request', jsonb_build_object('request_id', rs, 'new_status', 'reviewing')), ('update_my_booking_request', jsonb_build_object('request_id_value', bs, 'status_value', 'declined')),
      ('confirm_my_booking_request', jsonb_build_object('p_request_id', bs)), ('cancel_my_booking_appointment', jsonb_build_object('p_appointment_id', as1)), ('move_my_booking_appointment', jsonb_build_object('p_appointment_id', as1, 'p_starts_at', now() + interval '5 days')),
      ('mark_my_booking_visit', jsonb_build_object('p_appointment_id', as1, 'p_outcome', 'came')), ('current_client_update_lead_status', jsonb_build_object('target_lead_id', leds, 'target_status', 'spam')),
      ('current_client_update_lead_status', '{"target_lead_id":null,"target_status":"spam"}'::jsonb)) v(act, given) loop
    perform pg_temp.must_fail(format('select public.staff_do(%L, %L)', x.act, x.given), 'belongs to another location');
  end loop;
  -- Every action on the list that is not about one location is closed: the old order list, all product changes, giving work away, and whatever is added later.
  insert into public.client_staff_actions(action, area, level, label) values ('zz_later_function', 'orders', 'see', null);
  for act in select a2.action from public.client_staff_actions a2 where a2.places is null loop
    perform pg_temp.must_fail(format('select public.staff_do(%L, ''{}'')', act), 'whole business');
  end loop;
  select count(*) into n from public.client_staff_actions where (level = 'change' and coalesce(places, 'item') <> 'item') or (area = 'products' and level = 'change' and places is not null) or (level = 'see' and places = 'item');
  if n <> 0 then raise exception 'an action that changes something is open without looking at the location'; end if;
  -- Reports are closed for them and open for a manager of the whole business.
  if public.nxq_staff_client('reports') is not null then raise exception 'reports are about the whole business'; end if;
  perform pg_temp.must_fail(format('select public.client_change_staff(%L, null, null, ''{}'')', mn), 'main account'); perform pg_temp.must_fail('select public.save_my_place_rules()', 'main account');

  -- ===== 7. the manager of the whole business, and a look-only person at South =====
  perform pg_temp.as_user(whole);
  if (public.staff_do('get_my_commerce_orders_page')->>'matching')::int <> 3 or not (public.my_staff_access()->>'everywhere')::boolean or public.nxq_staff_client('reports') is distinct from ca or public.my_staff_access()->'areas'->>'products' <> 'change' then raise exception 'the whole-business manager lost something'; end if;
  perform public.staff_do('place_my_order', jsonb_build_object('order_uuid', ow, 'p_location_id', ln)); perform public.staff_do('place_my_customer_request', jsonb_build_object('request_id', rs, 'p_location_id', ln));
  perform public.staff_do('place_my_lead', jsonb_build_object('target_lead_id', leds, 'p_location_id', ln)); perform public.staff_do('place_my_booking_request', jsonb_build_object('p_request_id', bs, 'p_location_id', ln));
  perform pg_temp.must_fail(format('select public.staff_do(''place_my_order'', %L)', jsonb_build_object('order_uuid', ow, 'p_location_id', lo)), 'not yours');
  perform pg_temp.as_user(viewer);
  if (public.staff_do('get_my_commerce_orders_page')->>'matching')::int <> 1 then raise exception 'the South person sees South'; end if;
  perform pg_temp.must_fail(format('select public.staff_do(''update_my_commerce_order'', %L)', jsonb_build_object('order_uuid', os1, 'next_fulfillment_status', 'processing')), 'Your role cannot');
  perform pg_temp.as_user(north);
  if (public.staff_do('get_my_commerce_orders_page')->>'matching')::int <> 2 or pg_temp.reads('select count(*)::text from public.booking_confirmed_appointments') <> '2' or jsonb_array_length(public.staff_do('current_client_leads_page', '{"target_view":"all"}')->'rows') <> 2 then raise exception 'what was given to North is not there'; end if;
  if not exists (select 1 from public.client_staff_activity where client_id = ca and what = 'Gave an order to a location' and about = 'W-1') then raise exception 'the team log does not say who gave it'; end if;

  -- ===== 8. changes later on =====
  perform pg_temp.as_user(a);
  perform pg_temp.must_fail(format('select public.client_change_staff(%L, ''products'')', mn), 'whole business first');
  perform public.client_change_staff(mn, 'orders'); -- three details, as the page sends today: the locations stay
  if (select location_scope from public.nxq_enterprise_members where id = mn) <> jsonb_build_array(ln) then raise exception 'changing the role freed the person from the location'; end if;
  perform public.client_change_staff(mn, null, null, array[ln, ls]); perform pg_temp.as_user(north);
  if (public.staff_do('get_my_commerce_orders_page')->>'matching')::int <> 3 then raise exception 'two locations'; end if;
  perform pg_temp.as_user(a); perform public.client_change_staff(mn, null, null, array[ln]);
  update public.client_locations set status = 'closed' where id = ln; -- a closed location keeps its open work and its people
  perform pg_temp.as_user(north); if (public.staff_do('get_my_commerce_orders_page')->>'matching')::int <> 2 then raise exception 'a closed location still has work to finish'; end if;
  perform pg_temp.as_user(null); delete from public.client_locations where id = ln; -- deleted: nothing, never everything
  perform pg_temp.as_user(north);
  if (public.staff_do('get_my_commerce_orders_page')->>'matching')::int <> 0 or pg_temp.reads('select count(*)::text from public.commerce_orders') <> '0' or (public.my_staff_access()->>'everywhere')::boolean then raise exception 'a deleted location opened the whole business'; end if;
  if (select count(*) from public.commerce_orders where client_id = ca and location_id is null) <> 2 then raise exception 'work of a deleted location goes back to the whole business'; end if;
  perform pg_temp.as_user(a); perform public.client_change_staff(mn, null, null, '{}'); perform pg_temp.as_user(north);
  if (public.staff_do('get_my_commerce_orders_page')->>'matching')::int <> 3 then raise exception 'back to the whole business'; end if;
end $$;
do $$ begin
  if exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('my_places','save_my_place_rules','place_my_booking_person','place_my_order','place_my_customer_request','place_my_booking_request','place_my_lead','client_invite_staff','client_change_staff',
      'nxq_staff_places','nxq_work_places','nxq_places_in_use','nxq_staff_item_here','nxq_check_places') and has_function_privilege('anon', p.oid, 'execute')) then raise exception 'a visitor may call one of them'; end if;
end $$;
select 'DRAFT_TEST_OK';
rollback;

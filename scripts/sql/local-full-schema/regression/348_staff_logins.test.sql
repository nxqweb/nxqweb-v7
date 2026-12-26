-- Regression test for migration 348 (promoted from draft 76) (staff logins). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
-- Two made-up businesses, one login per role in the first, and every way in that must stay shut.
begin;
create function pg_temp.has_products() returns trigger language plpgsql as $has$ begin insert into public.client_products (client_id, product_family_slug) values (new.id, 'commerce'), (new.id, 'booking') on conflict do nothing; return new; end $has$;
create trigger zz_test_has_products after insert on public.clients for each row execute function pg_temp.has_products();
select set_config('request.jwt.claim.role', 'service_role', true);
insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
 ('72000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','main-a@synthetic.invalid','',now(),'{}','{"business_name":"Team A","product_family_slug":"commerce","product_tier_key":"growth"}'),
 ('72000000-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','main-b@synthetic.invalid','',now(),'{}','{"business_name":"Team B","product_family_slug":"commerce","product_tier_key":"starter"}'),
 ('72000000-0000-0000-0000-0000000000f9','00000000-0000-0000-0000-000000000000','authenticated','authenticated','platform-owner@synthetic.invalid','',now(),'{}','{}');
insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data)
 select ('72000000-0000-0000-0000-00000000001' || n)::uuid,'00000000-0000-0000-0000-000000000000','authenticated','authenticated', who || '@synthetic.invalid','', case when who <> 'unconfirmed' then now() end,'{}','{}'
 from unnest(array['manager','orders','products','bookings','viewer','unconfirmed','stranger']) with ordinality x(who, n);
insert into public.owner_users(auth_user_id) values ('72000000-0000-0000-0000-0000000000f9');

create or replace function pg_temp.as_user(uid uuid, level text default 'aal1') returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claim.sub', coalesce(uid::text, ''), true);
  perform set_config('request.jwt.claim.role', case when uid is null then 'service_role' else 'authenticated' end, true);
  perform set_config('request.jwt.claims', json_build_object('sub', coalesce(uid::text, ''), 'role', case when uid is null then 'service_role' else 'authenticated' end, 'aal', level)::text, true);
end $f$;
create or replace function pg_temp.must_fail(stmt text, expected text) returns void language plpgsql as $f$
begin
  begin execute stmt; exception when others then
    if position(expected in sqlerrm) = 0 then raise exception 'wrong refusal for %: %', stmt, sqlerrm; end if; return;
  end;
  raise exception 'must be refused: %', stmt;
end $f$;
-- how many rows a signed-in person reads from a table, with the real row rules
create or replace function pg_temp.reads(tbl text) returns bigint language plpgsql as $f$
declare n bigint;
begin
  set local role authenticated;
  execute format('select count(*) from public.%I', tbl) into n;
  reset role;
  return n;
exception when insufficient_privilege then reset role; return 0;
end $f$;
-- the whole invitation: the main account makes it, the person uses it
create or replace function pg_temp.joins(main uuid, person uuid, role text) returns uuid language plpgsql as $f$
declare code text; mail text := (select email from auth.users where id = person);
begin
  perform pg_temp.as_user(main);
  code := public.client_invite_staff(upper(mail), initcap(split_part(mail, '@', 1)), role)->>'code';
  perform pg_temp.as_user(person);
  perform public.accept_staff_invite(code);
  return (select id from public.nxq_enterprise_members where auth_user_id = person);
end $f$;

do $$
declare
  a uuid := '72000000-0000-0000-0000-0000000000a1'; b uuid := '72000000-0000-0000-0000-0000000000b1'; boss uuid := '72000000-0000-0000-0000-0000000000f9';
  manager uuid := '72000000-0000-0000-0000-000000000011'; orders uuid := '72000000-0000-0000-0000-000000000012'; products uuid := '72000000-0000-0000-0000-000000000013';
  bookings uuid := '72000000-0000-0000-0000-000000000014'; viewer uuid := '72000000-0000-0000-0000-000000000015'; unconfirmed uuid := '72000000-0000-0000-0000-000000000016'; stranger uuid := '72000000-0000-0000-0000-000000000017';
  ca uuid; cb uuid; sa uuid; sb uuid; pa uuid; pb uuid; oa uuid; ob uuid; la uuid; lb uuid; m uuid; r jsonb; code text; t text; person uuid; x record; n bigint;
begin
  select id into ca from public.clients where auth_user_id = a; select id into cb from public.clients where auth_user_id = b;
  if ca is null or cb is null then raise exception 'client fixtures missing'; end if;
  update public.clients set monthly_price = 100, billing_status = 'active', billing_provider = 'manual', status = 'active' where id in (ca, cb);
  insert into public.commerce_storefronts(client_id, store_name, store_slug, status) values (ca, 'Team A', 'team-a-72', 'active') on conflict (client_id) do update set status = 'active' returning id into sa;
  insert into public.commerce_storefronts(client_id, store_name, store_slug, status) values (cb, 'Team B', 'team-b-72', 'active') on conflict (client_id) do update set status = 'active' returning id into sb;
  insert into public.commerce_products(client_id, storefront_id, name, slug, status, base_price) values (ca, sa, 'Candle', 'candle', 'active', 10) returning id into pa;
  insert into public.commerce_products(client_id, storefront_id, name, slug, status, base_price) values (cb, sb, 'Soap', 'soap', 'active', 10) returning id into pb;
  insert into public.commerce_orders(client_id, storefront_id, order_number, customer_name, fulfillment_stage, is_test) values (ca, sa, 'A-1', 'Ann', 'new', false) returning id into oa;
  insert into public.commerce_orders(client_id, storefront_id, order_number, customer_name, fulfillment_stage, is_test) values (cb, sb, 'B-1', 'Bob', 'new', false) returning id into ob;
  insert into public.client_leads(client_id, contact_name, message) values (ca, 'Lea', 'Hello') returning id into la;
  insert into public.client_leads(client_id, contact_name, message) values (cb, 'Leb', 'Hello') returning id into lb;

  -- ===== 1. off until the owner types a number =====
  perform pg_temp.as_user(a);
  perform pg_temp.must_fail($q$select public.client_invite_staff('manager@synthetic.invalid', 'Mia', 'manager')$q$, 'not part of your plan');
  perform pg_temp.must_fail('select public.owner_save_staff_seats(''[]'')', 'Owner access required');
  perform pg_temp.must_fail('select public.owner_staff_seats()', 'Owner access required');
  perform pg_temp.as_user(boss);
  perform pg_temp.must_fail('select public.owner_save_staff_seats(''[{"tier":"growth","seats":-1}]'')', 'whole number');
  perform pg_temp.must_fail('select public.owner_save_staff_seats(''[{"tier":"gold","seats":3}]'')', 'Unknown plan');
  r := public.owner_save_staff_seats('[{"tier":"growth","seats":5},{"tier":"starter","seats":1}]');
  if r->'plans'->1->>'seats' <> '5' then raise exception 'the owner reads back what was saved: %', r; end if;

  -- ===== 2. invitations =====
  perform pg_temp.as_user(a);
  perform pg_temp.must_fail($q$select public.client_invite_staff('nope', 'Mia', 'manager')$q$, 'full email');
  perform pg_temp.must_fail($q$select public.client_invite_staff('manager@synthetic.invalid', 'Mia', 'boss')$q$, 'Choose a role');
  perform pg_temp.must_fail($q$select public.client_invite_staff('manager@synthetic.invalid', '<b>', 'manager')$q$, 'without <');
  perform pg_temp.must_fail($q$select public.client_invite_staff('Main-A@synthetic.invalid', 'Me', 'manager')$q$, 'your own login');
  code := public.client_invite_staff('unconfirmed@synthetic.invalid', 'Uma', 'viewer')->>'code';
  if length(code) <> 64 or exists (select 1 from public.client_staff_invites where code_hash = code) then raise exception 'the code must be long and never stored'; end if;
  perform pg_temp.as_user(unconfirmed);
  perform pg_temp.must_fail(format('select public.accept_staff_invite(%L)', code), 'Confirm your email');
  perform pg_temp.as_user(stranger);
  perform pg_temp.must_fail(format('select public.accept_staff_invite(%L)', code), 'another email');
  perform pg_temp.must_fail('select public.accept_staff_invite(''abc'')', 'run out');
  perform pg_temp.must_fail('select public.accept_staff_invite(null)', 'run out');
  update public.client_staff_invites set expires_at = now() - interval '1 minute' where client_id = ca;
  update auth.users set email_confirmed_at = now() where id = unconfirmed;
  perform pg_temp.as_user(unconfirmed);
  perform pg_temp.must_fail(format('select public.accept_staff_invite(%L)', code), 'run out');
  if public.my_staff_access() is not null then raise exception 'nobody is staff without an accepted invitation'; end if;
  perform pg_temp.as_user(a);
  if jsonb_array_length(public.client_team()->'invites') <> 0 then raise exception 'an invitation that ran out must be gone'; end if;
  -- a login with its own business, and the owner's, never become staff
  code := public.client_invite_staff('main-b@synthetic.invalid', 'Bea', 'manager')->>'code';
  perform pg_temp.as_user(b);
  perform pg_temp.must_fail(format('select public.accept_staff_invite(%L)', code), 'business of its own');
  perform pg_temp.as_user(a);
  code := public.client_invite_staff('platform-owner@synthetic.invalid', 'Boss', 'viewer')->>'code';
  perform pg_temp.as_user(boss);
  perform pg_temp.must_fail(format('select public.accept_staff_invite(%L)', code), 'business of its own');
  perform pg_temp.as_user(a);
  -- another business cannot touch these invitations
  select (i->>'id')::uuid into m from jsonb_array_elements(public.client_team()->'invites') i limit 1;
  perform pg_temp.as_user(b);
  if public.client_cancel_staff_invite(m) then raise exception 'another business cancelled the invitation'; end if;
  perform pg_temp.as_user(a);
  for x in select (i->>'id')::uuid id from jsonb_array_elements(public.client_team()->'invites') i loop if not public.client_cancel_staff_invite(x.id) then raise exception 'cancel failed'; end if; end loop;

  perform pg_temp.joins(a, manager, 'manager'); perform pg_temp.joins(a, orders, 'orders'); perform pg_temp.joins(a, products, 'products'); perform pg_temp.joins(a, bookings, 'bookings'); perform pg_temp.joins(a, viewer, 'viewer');
  perform pg_temp.as_user(a);
  perform pg_temp.must_fail($q$select public.client_invite_staff('stranger@synthetic.invalid', 'Sam', 'viewer')$q$, 'in use');
  perform pg_temp.must_fail($q$select public.client_invite_staff('manager@synthetic.invalid', 'Mia', 'viewer')$q$, 'already on your team');
  r := public.client_team();
  if jsonb_array_length(r->'members') <> 5 or (r->>'seats')::int <> 5 then raise exception 'five on the team: %', r; end if;
  perform pg_temp.as_user(b);
  if jsonb_array_length(public.client_team()->'members') <> 0 then raise exception 'a business sees another team'; end if;

  -- ===== 3. what each person is told =====
  perform pg_temp.as_user(orders);
  r := public.my_staff_access();
  if r->>'business_name' <> 'Team A' or r->'areas'->>'orders' <> 'change' or r->'areas' ? 'money' or r->'areas' ? 'reports' or (r->'parts'->>'store')::boolean is not true then raise exception 'wrong access: %', r; end if;
  if public.my_staff_access()::text ~* 'price|billing|main-a@' then raise exception 'staff are told too much: %', r; end if;

  -- ===== 4. the everyday work, in the right business only =====
  r := public.staff_do('get_my_commerce_orders');
  if jsonb_array_length(r->'orders') <> 1 or r->'orders'->0->>'order_number' <> 'A-1' then raise exception 'wrong orders: %', r; end if;
  if auth.uid() is distinct from orders or auth.jwt()->>'sub' <> orders::text then raise exception 'after the call the person must be themselves again'; end if;
  perform public.staff_do('update_my_commerce_order', jsonb_build_object('order_uuid', oa, 'next_fulfillment_status', 'processing', 'tracking_value', null, 'fulfillment_note_value', 'Packed'));
  if (select fulfillment_stage from public.commerce_orders where id = oa) <> 'processing' then raise exception 'the order did not change'; end if;
  perform pg_temp.must_fail(format('select public.staff_do(''update_my_commerce_order'', %L)', jsonb_build_object('order_uuid', ob, 'next_fulfillment_status', 'processing')), 'Order not found');
  if auth.uid() is distinct from orders then raise exception 'after a refused call the person must be themselves again'; end if;
  if (select fulfillment_stage from public.commerce_orders where id = ob) <> 'new' then raise exception 'another business was changed'; end if;
  perform public.staff_do('current_client_update_lead_status', jsonb_build_object('target_lead_id', la, 'target_status', 'contacted'));
  perform pg_temp.must_fail(format('select public.staff_do(''current_client_update_lead_status'', %L)', jsonb_build_object('target_lead_id', lb, 'target_status', 'contacted')), 'not found');
  if public.staff_do('current_client_leads_page', '{"target_view":"all","page_limit":10,"page_offset":0}')::text like '%Leb%' then raise exception 'leads of another business'; end if;

  -- ===== 5. roles =====
  perform pg_temp.must_fail(format('select public.staff_do(''save_my_commerce_product'', %L)', jsonb_build_object('product_payload', jsonb_build_object('name', 'X'))), 'Your role cannot');
  perform pg_temp.must_fail(format('select public.staff_do(''confirm_my_direct_payment_order'', %L)', jsonb_build_object('order_uuid', oa)), 'Your role cannot');
  perform pg_temp.must_fail(format('select public.staff_do(''update_my_commerce_order'', %L)', jsonb_build_object('order_uuid', oa, 'next_fulfillment_status', 'refunded')), 'Your role cannot');
  perform pg_temp.as_user(products);
  perform pg_temp.must_fail('select public.staff_do(''get_my_commerce_orders'')', 'Your role cannot');
  perform pg_temp.must_fail('select public.staff_do(''current_client_leads_page'')', 'Your role cannot');
  r := public.staff_do('save_my_commerce_product', jsonb_build_object('product_payload', jsonb_build_object('name', 'New candle', 'base_price', '12')));
  if (select client_id from public.commerce_products where id = (r->>'id')::uuid) <> ca then raise exception 'the product landed in the wrong business'; end if;
  perform public.staff_do('set_my_commerce_product_live', jsonb_build_object('product_uuid', r->>'id', 'make_active', true));
  perform pg_temp.must_fail(format('select public.staff_do(''set_my_commerce_product_live'', %L)', jsonb_build_object('product_uuid', pb, 'make_active', false)), 'not found');
  select v.id into m from public.commerce_product_variants v where v.product_id = (r->>'id')::uuid;
  perform public.staff_do('adjust_my_commerce_inventory', jsonb_build_object('target_variant_id', m, 'quantity_delta', 5, 'movement_type', 'adjustment', 'movement_note', 'count')); -- the name exists twice: the arguments decide
  perform public.staff_do('adjust_my_commerce_inventory', jsonb_build_object('variant_uuid', m, 'quantity_delta', 2, 'adjustment_note', 'count'));
  perform pg_temp.must_fail(format('select public.staff_do(''adjust_my_commerce_inventory'', %L)', jsonb_build_object('quantity_delta', 2)), 'not available');
  perform pg_temp.must_fail(format('select public.staff_do(''get_my_commerce_catalog'', %L)', jsonb_build_object('surprise', 2)), 'not available');
  perform pg_temp.as_user(bookings);
  perform public.staff_do('get_my_booking_setup');
  perform pg_temp.must_fail('select public.staff_do(''get_my_commerce_catalog'')', 'Your role cannot');
  perform pg_temp.as_user(viewer);
  perform public.staff_do('get_my_commerce_orders'); perform public.staff_do('get_my_commerce_catalog'); perform public.staff_do('current_client_leads_page');
  for x in select a2.action from public.client_staff_actions a2 where a2.level = 'change' loop perform pg_temp.must_fail(format('select public.staff_do(%L)', x.action), 'Your role cannot'); end loop;

  -- ===== 6. never, for any role: everything that is not on the list =====
  foreach person in array array[manager, orders, products, bookings, viewer] loop
    perform pg_temp.as_user(person);
    foreach t in array array['save_my_stripe_ready_storefront_settings', 'request_client_plan_change', 'current_client_payment_options', 'confirm_current_account_deletion', 'submit_current_account_data_request', 'delete_my_commerce_category',
      'delete_my_booking_request', 'client_invite_staff', 'client_remove_staff', 'client_change_staff', 'client_team', 'staff_do', 'owner_save_staff_seats', 'nxq_erase_client', 'update_my_contact_details', 'pg_sleep', 'nothing_like_this', 'get_my_commerce_orders; drop table x'] loop
      perform pg_temp.must_fail(format('select public.staff_do(%L)', t), 'Only the main account');
    end loop;
    perform pg_temp.must_fail('select public.staff_do(null)', 'Only the main account');
    -- the normal way in stays shut
    perform pg_temp.must_fail('select public.get_my_commerce_orders()', 'Client workspace not found');
    perform pg_temp.must_fail('select public.client_team()', 'Only the main account');
    perform pg_temp.must_fail($q$select public.client_invite_staff('x@synthetic.invalid', 'X', 'manager')$q$, 'Only the main account');
    if public.current_client_id() is not null then raise exception 'staff must never be the client'; end if;
    -- tables: only the ones their role reads, and only this business
    if pg_temp.reads('clients') <> 0 or pg_temp.reads('payment_records') <> 0 or pg_temp.reads('client_files') <> 0 or pg_temp.reads('client_leads') <> 0 or pg_temp.reads('commerce_products') <> 0 or pg_temp.reads('commerce_customers') <> 0
       or pg_temp.reads('client_staff_activity') <> 0 or pg_temp.reads('client_staff_invites') <> 0 or pg_temp.reads('client_messages') <> 0 then raise exception 'a table is open to staff'; end if;
    if pg_temp.reads('nxq_enterprise_members') <> 1 then raise exception 'staff see only their own membership'; end if;
    if pg_temp.reads('commerce_orders') <> (person in (manager, orders, viewer))::int then raise exception 'wrong orders for %', person; end if;
    set local role authenticated;
    begin update public.commerce_orders set tracking_number = 'x'; get diagnostics n = row_count; exception when insufficient_privilege then n := 0; end;
    reset role;
    if n <> 0 then raise exception 'staff changed a table directly'; end if;
  end loop;
  -- every table: a staff login sees no row of the clients' world beyond the ones named above
  perform pg_temp.as_user(manager);
  for x in select c.relname::text rel from pg_class c join pg_attribute at on at.attrelid = c.oid and at.attname = 'client_id' and not at.attisdropped
    where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname not in ('commerce_orders', 'booking_confirmed_appointments', 'website_monthly_reports', 'website_maintenance_plans', 'client_improvement_recommendations', 'nxq_enterprise_members') loop
    if pg_temp.reads(x.rel) <> 0 then raise exception 'staff read rows from %', x.rel; end if;
  end loop;

  -- ===== 7. the manager =====
  perform public.staff_do('update_my_commerce_order', jsonb_build_object('order_uuid', oa, 'next_fulfillment_status', 'shipped'));
  perform public.staff_do('update_my_commerce_order', jsonb_build_object('order_uuid', oa, 'next_fulfillment_status', 'delivered'));
  perform public.staff_do('update_my_commerce_order', jsonb_build_object('order_uuid', oa, 'next_fulfillment_status', 'refunded'));

  -- ===== 8. product photos: the business's own photo folder, product pictures only =====
  perform pg_temp.as_user(products);
  t := ca::text || '/store-photos/a.jpg';
  perform pg_temp.must_fail(format('select public.staff_do(''nxq_authorize_storage_upload'', %L)', jsonb_build_object('target_bucket_id', 'client-files', 'target_object_path', ca::text || '/contract.pdf', 'target_file_size', 10, 'target_mime_type', 'application/pdf')), 'Only the main');
  perform pg_temp.must_fail(format('select public.staff_do(''nxq_authorize_storage_upload'', %L)', jsonb_build_object('target_bucket_id', 'client-files', 'target_object_path', cb::text || '/store-photos/a.jpg', 'target_file_size', 10, 'target_mime_type', 'image/jpeg')), 'Only the main');
  if public.nxq_staff_photo_pass(t) then raise exception 'no photo without a pass'; end if;
  r := public.staff_do('nxq_authorize_storage_upload', jsonb_build_object('target_bucket_id', 'client-files', 'target_object_path', t, 'target_file_size', 10, 'target_mime_type', 'image/jpeg'));
  if not public.nxq_staff_photo_pass(t) or public.nxq_staff_photo_pass(ca::text || '/store-photos/b.jpg') then raise exception 'the pass is for exactly one photo'; end if;
  perform pg_temp.as_user(orders); if public.nxq_staff_photo_pass(t) then raise exception 'the pass is only for people who may change products'; end if;
  perform pg_temp.as_user(b); if public.nxq_staff_photo_pass(t) then raise exception 'the pass works for another business'; end if;
  perform pg_temp.as_user(products);
  insert into storage.objects(bucket_id, name) values ('client-files', t);
  perform public.staff_do('nxq_complete_storage_upload_ticket', jsonb_build_object('target_ticket_id', r->>'ticket_id'));
  perform pg_temp.must_fail(format('select public.staff_do(''current_client_register_store_photo'', %L)', jsonb_build_object('target_storage_path', t, 'target_file_name', 'a.jpg', 'target_file_type', 'image/jpeg', 'target_file_size', 10, 'target_purpose', 'logo')), 'Only the main');
  r := public.staff_do('current_client_register_store_photo', jsonb_build_object('target_storage_path', t, 'target_file_name', 'a.jpg', 'target_file_type', 'image/jpeg', 'target_file_size', 10, 'target_purpose', 'product', 'target_product_id', pa));
  if r->>'state' <> 'checking' then raise exception 'a staff photo must wait for the safety check: %', r; end if;

  -- ===== 9. who did what =====
  perform pg_temp.as_user(a);
  r := public.client_team()->'activity';
  if not exists (select 1 from jsonb_array_elements(r) l where l->>'who' = 'Orders' and l->>'what' = 'Updated an order' and l->>'about' = 'A-1')
     or not exists (select 1 from jsonb_array_elements(r) l where l->>'who' = 'Manager' and l->>'what' = 'Marked an order as refunded')
     or not exists (select 1 from jsonb_array_elements(r) l where l->>'about' = 'New candle') then raise exception 'the log misses something: %', r; end if;
  if r::text ~ 'Ann|Lea|Packed' then raise exception 'the log holds customer details: %', r; end if;
  perform pg_temp.as_user(b); if jsonb_array_length(public.client_team()->'activity') <> 0 then raise exception 'another business reads the log'; end if;

  -- ===== 10. two-step login for the whole team =====
  perform pg_temp.as_user(a); perform public.client_set_staff_two_step(true);
  perform pg_temp.as_user(viewer);
  if (public.my_staff_access()->>'needs_two_step')::boolean is not true then raise exception 'they must be told'; end if;
  perform pg_temp.must_fail('select public.staff_do(''get_my_commerce_orders'')', 'two-step');
  if pg_temp.reads('commerce_orders') <> 0 then raise exception 'tables must wait for the second step too'; end if;
  perform pg_temp.as_user(viewer, 'aal2'); perform public.staff_do('get_my_commerce_orders');
  if pg_temp.reads('commerce_orders') <> 1 then raise exception 'with the second step it works'; end if;
  perform pg_temp.as_user(a); perform public.client_set_staff_two_step(false);

  -- ===== 11. change, pause, remove: at once, and only one's own team =====
  select id into m from public.nxq_enterprise_members where auth_user_id = viewer;
  perform pg_temp.as_user(b);
  perform pg_temp.must_fail(format('select public.client_change_staff(%L, ''manager'')', m), 'not on your team');
  if public.client_remove_staff(m) then raise exception 'another business removed a member'; end if;
  perform pg_temp.as_user(a); perform public.client_change_staff(m, 'products');
  perform pg_temp.as_user(viewer); perform pg_temp.must_fail('select public.staff_do(''get_my_commerce_orders'')', 'Your role cannot');
  perform pg_temp.as_user(a); perform public.client_change_staff(m, null, true);
  perform pg_temp.as_user(viewer); perform pg_temp.must_fail('select public.staff_do(''get_my_commerce_catalog'')', 'no access');
  if (public.my_staff_access()->>'paused')::boolean is not true then raise exception 'a paused person is told so'; end if;
  perform pg_temp.as_user(a); perform public.client_change_staff(m, null, false);
  perform pg_temp.as_user(viewer); perform public.staff_do('get_my_commerce_catalog');
  perform pg_temp.as_user(a); perform public.client_remove_staff(m);
  perform pg_temp.as_user(viewer); perform pg_temp.must_fail('select public.staff_do(''get_my_commerce_catalog'')', 'no access');
  if public.my_staff_access() is not null then raise exception 'a removed person is nobody'; end if;
  perform pg_temp.as_user(bookings); if not public.staff_leave() then raise exception 'leaving failed'; end if;
  perform pg_temp.must_fail('select public.staff_do(''get_my_booking_setup'')', 'no access');

  -- ===== 12. the switches =====
  perform pg_temp.as_user(null); update public.clients set cancelled_at = now() where id = ca;
  perform pg_temp.as_user(manager); perform pg_temp.must_fail('select public.staff_do(''get_my_commerce_orders'')', 'no access');
  if pg_temp.reads('commerce_orders') <> 0 then raise exception 'a cancelled business is closed to staff'; end if;
  perform pg_temp.as_user(null); update public.clients set cancelled_at = null where id = ca;
  -- the business of the platform owner's own account never has staff
  insert into public.owner_users(auth_user_id) values (a);
  perform pg_temp.as_user(manager); perform pg_temp.must_fail('select public.staff_do(''get_my_commerce_orders'')', 'no access');
  perform pg_temp.as_user(a); perform pg_temp.must_fail($q$select public.client_invite_staff('stranger@synthetic.invalid', 'Sam', 'viewer')$q$, 'owner account');
  delete from public.owner_users where auth_user_id = a;
  perform pg_temp.as_user(manager); perform public.staff_do('get_my_commerce_orders');
  perform pg_temp.as_user(boss); perform public.owner_save_staff_seats('[{"tier":"growth","seats":0}]');
  perform pg_temp.as_user(manager); perform pg_temp.must_fail('select public.staff_do(''get_my_commerce_orders'')', 'no access');
  if pg_temp.reads('commerce_orders') <> 0 then raise exception 'zero logins switches everything off'; end if;

  -- ===== 13. the list itself =====
  for x in select l.action, (select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = l.action) as there,
      (select bool_and(p.prosecdef and not p.proretset) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = l.action) as safe from public.client_staff_actions l loop
    if x.there = 0 then raise exception 'on the list but not in the database: %', x.action; end if;
    if not x.safe then raise exception 'must check the business by itself: %', x.action; end if;
    if x.action ~ '^(delete_|owner_|client_)|billing|plan|erase|deletion|domain|contact_details|stripe' then raise exception 'never for staff: %', x.action; end if;
  end loop;
  if has_function_privilege('anon', 'public.staff_do(text, jsonb)', 'execute') or has_function_privilege('anon', 'public.accept_staff_invite(text)', 'execute') or has_function_privilege('authenticated', 'public.nxq_staff_me()', 'execute') then raise exception 'too many may call this'; end if;
end $$;
select 'DRAFT_TEST_OK';
rollback;

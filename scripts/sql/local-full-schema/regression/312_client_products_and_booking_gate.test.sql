-- Regression test for migration 312 (per-client products and the Booking gate; promoted from draft 25). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
begin;
select set_config('request.jwt.claim.role', 'service_role', true);

insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
 ('ffffffff-0000-0000-0000-0000000025a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','gate-has@synthetic.invalid','',now(),'{}','{"business_name":"Gate Has Booking","product_family_slug":"business"}'),
 ('ffffffff-0000-0000-0000-0000000025a2','00000000-0000-0000-0000-000000000000','authenticated','authenticated','gate-none@synthetic.invalid','',now(),'{}','{"business_name":"Gate No Booking","product_family_slug":"business"}'),
 ('ffffffff-0000-0000-0000-0000000025a9','00000000-0000-0000-0000-000000000000','authenticated','authenticated','gate-owner@synthetic.invalid','',now(),'{}','{}');
insert into public.owner_users(auth_user_id) values ('ffffffff-0000-0000-0000-0000000025a9');
insert into public.projects(client_id, project_name) select c.id, 'Gate test site' from public.clients c where c.auth_user_id in ('ffffffff-0000-0000-0000-0000000025a1','ffffffff-0000-0000-0000-0000000025a2');
update public.clients set status = 'approved' where auth_user_id in ('ffffffff-0000-0000-0000-0000000025a1','ffffffff-0000-0000-0000-0000000025a2');

create or replace function pg_temp.as_user(uid uuid) returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claim.sub', coalesce(uid::text, ''), true);
  perform set_config('request.jwt.claim.role', case when uid is null then 'anon' else 'authenticated' end, true);
  perform set_config('request.jwt.claims', json_build_object('sub', coalesce(uid::text, ''), 'role', case when uid is null then 'anon' else 'authenticated' end)::text, true);
end $f$;
create or replace function pg_temp.fails(sql text, expected text) returns boolean language plpgsql as $f$
begin
  execute sql;
  return false;
exception when others then
  return sqlerrm like '%' || expected || '%';
end $f$;

do $$
declare
  u_has uuid := 'ffffffff-0000-0000-0000-0000000025a1';
  u_none uuid := 'ffffffff-0000-0000-0000-0000000025a2';
  u_owner uuid := 'ffffffff-0000-0000-0000-0000000025a9';
  c_has uuid; c_none uuid; p_has uuid; w uuid;
  stage text := 'start'; res jsonb; n integer; t text;
begin
  select id into c_has from public.clients where auth_user_id = u_has;
  select id into c_none from public.clients where auth_user_id = u_none;
  select id into p_has from public.projects where client_id = c_has;

  stage := 'the table is deny-by-default';
  if not (select relrowsecurity from pg_class where oid = 'public.client_products'::regclass) then raise exception 'RLS is off'; end if;
  if has_table_privilege('authenticated', 'public.client_products', 'select') or has_table_privilege('anon', 'public.client_products', 'select') then raise exception 'signed-in users or visitors can read the table directly'; end if;
  if has_function_privilege('authenticated', 'public.client_has_product(uuid, text)', 'execute') then raise exception 'signed-in users can probe any client''s products'; end if;

  stage := 'the main plan is mirrored for new clients';
  select count(*) into n from public.client_products where client_id in (c_has, c_none) and product_family_slug = 'business' and status = 'active' and source = 'plan';
  if n <> 2 then raise exception 'sign-up did not mirror the main product (% of 2 rows)', n; end if;
  -- a client the owner or a service creates directly (no sign-up) is mirrored on insert too
  insert into public.clients (business_name, contact_email, business_type, status, product_family_id, product_tier_id)
  select 'Gate Direct Insert', 'gate-direct@synthetic.invalid', 'Synthetic', 'needs_owner_review', pf.id, pft.id
  from public.product_families pf join public.product_family_tiers pft on pft.product_family_id = pf.id and pft.tier_key = 'growth' where pf.slug = 'business';
  select count(*) into n from public.client_products cp join public.clients c on c.id = cp.client_id
  where c.contact_email = 'gate-direct@synthetic.invalid' and cp.product_family_slug = 'business' and cp.tier_key = 'growth' and cp.status = 'active' and cp.source = 'plan';
  if n <> 1 then raise exception 'a directly inserted client was not mirrored (% rows)', n; end if;
  if public.client_has_product(c_has, 'booking') or public.client_has_product(c_none, 'booking') then raise exception 'a new client has Booking without anyone adding it'; end if;

  stage := 'a client without Booking is refused on every owner path';
  perform pg_temp.as_user(u_none);
  res := public.get_my_booking_setup();
  if coalesce((res->>'available')::boolean, true) or coalesce((res->>'has_workspace')::boolean, true) then raise exception 'setup read does not say "not available": %', res; end if;
  if not pg_temp.fails($q$select public.ensure_my_booking_workspace('America/Los_Angeles')$q$, 'not available for your account') then raise exception 'a client without Booking can create a booking workspace'; end if;
  if not pg_temp.fails($q$select public.set_my_booking_public(true)$q$, 'not available for your account') then raise exception 'a client without Booking can switch a page on'; end if;
  if not pg_temp.fails($q$select public.list_my_booking_requests(null, 10)$q$, 'not available for your account') then raise exception 'a client without Booking can list requests'; end if;
  select jsonb_agg(x->>'product') into res from jsonb_array_elements(public.list_my_products()) x;
  if res is null or not (res ? 'business') or res ? 'booking' then raise exception 'list_my_products is wrong for a client without Booking: %', res; end if;

  stage := 'a plain client cannot give themselves Booking';
  if not pg_temp.fails(format('select public.owner_set_client_product(%L, %L, %L, %L)', c_none, 'booking', 'starter', 'active'), 'Owner access required') then raise exception 'a client can add a product to themselves'; end if;
  if not pg_temp.fails(format('select public.owner_list_client_products(%L)', c_has), 'Owner access required') then raise exception 'a client can read another client''s products'; end if;
  perform pg_temp.as_user(null);
  if has_function_privilege('anon', 'public.list_my_products()', 'execute') then raise exception 'visitors can call list_my_products'; end if;
  if has_function_privilege('anon', 'public.owner_set_client_product(uuid, text, text, text, text)', 'execute') or has_function_privilege('anon', 'public.owner_list_client_products(uuid)', 'execute') then raise exception 'visitors can call the owner product functions'; end if;
  if public.list_my_products() <> '[]'::jsonb then raise exception 'list_my_products answers a visitor with data'; end if;

  stage := 'the owner adds Booking and the client can set it up';
  perform pg_temp.as_user(u_owner);
  res := public.owner_set_client_product(c_has, 'booking', 'starter', 'active', 'Bought Booking');
  if res->>'status' <> 'active' or res->>'source' <> 'owner' then raise exception 'owner add returned %', res; end if;
  if not pg_temp.fails(format('select public.owner_set_client_product(%L, %L, %L, %L)', c_has, 'booking', 'platinum', 'active'), 'Unknown tier') then raise exception 'a made-up tier is accepted'; end if;
  if not pg_temp.fails(format('select public.owner_set_client_product(%L, %L, %L, %L)', c_has, 'spaceships', 'starter', 'active'), 'Unknown product') then raise exception 'a made-up product is accepted'; end if;
  if not pg_temp.fails(format('select public.owner_set_client_product(%L, %L, %L, %L, %L)', c_has, 'booking', 'starter', 'active', '<b>x</b>'), 'without < or >') then raise exception 'markup in the note is accepted'; end if;
  perform pg_temp.as_user(u_has);
  res := public.get_my_booking_setup();
  if not coalesce((res->>'available')::boolean, false) then raise exception 'setup read says not available after the owner added Booking: %', res; end if;
  res := public.ensure_my_booking_workspace('America/Los_Angeles');
  if not coalesce((res->>'has_workspace')::boolean, false) then raise exception 'workspace was not created: %', res; end if;
  select id into w from public.booking_workspaces where client_id = c_has;
  if w is null then raise exception 'no workspace row'; end if;
  res := public.get_my_booking_setup();
  if not coalesce((res->>'available')::boolean, false) or not coalesce((res->>'has_workspace')::boolean, false) then raise exception 'setup read after creating: %', res; end if;
  select jsonb_agg(x->>'product') into res from jsonb_array_elements(public.list_my_products()) x;
  if not (res ? 'booking' and res ? 'business') then raise exception 'list_my_products does not show both products: %', res; end if;
  perform pg_temp.as_user(u_none);
  select jsonb_agg(x->>'product') into res from jsonb_array_elements(public.list_my_products()) x;
  if res ? 'booking' or jsonb_array_length(res) <> 1 then raise exception 'a client sees another client''s products: %', res; end if;
  if not pg_temp.fails($q$select public.ensure_my_booking_workspace('America/Los_Angeles')$q$, 'not available for your account') then raise exception 'another client got Booking when the owner added it for one client'; end if;

  stage := 'pausing Booking closes the public page at once';
  perform set_config('request.jwt.claim.role', 'service_role', true);
  update public.booking_workspaces set public_slug = 'gate-has-booking', display_name = 'Gate Has Booking', public_enabled = true, status = 'ready' where id = w;
  perform pg_temp.as_user(null);
  res := public.get_public_booking_page('gate-has-booking');
  if res is null or res->>'display_name' <> 'Gate Has Booking' then raise exception 'the open page does not load before the pause: %', res; end if;
  perform pg_temp.as_user(u_owner);
  perform public.owner_set_client_product(c_has, 'booking', 'starter', 'paused');
  perform pg_temp.as_user(null);
  if not pg_temp.fails($q$select public.submit_public_booking_request('gate-has-booking', 'x', now() + interval '3 days', 'Pat', 'pat@synthetic.invalid', null, null, 'gate-key-1', null)$q$, 'not open right now') then raise exception 'the request form still accepts while Booking is paused'; end if;
  res := public.get_public_booking_page('gate-has-booking');
  if res is not null then raise exception 'the public page still shows while Booking is paused: %', res; end if;
  perform pg_temp.as_user(u_has);
  if not pg_temp.fails($q$select public.set_my_booking_public(true)$q$, 'not available for your account') then raise exception 'a paused client can switch the page back on'; end if;
  res := public.get_my_booking_setup();
  if coalesce((res->>'available')::boolean, true) then raise exception 'setup read still says available while paused'; end if;
  select x::text into t from jsonb_array_elements(public.list_my_products()) x where x->>'product' = 'booking';
  if t is null or (t::jsonb->>'status') <> 'paused' or (t::jsonb->>'usable')::boolean then raise exception 'a paused Booking must be listed as paused and not usable (got %)', t; end if;
  select x::text into t from jsonb_array_elements(public.list_my_products()) x where x->>'product' = 'business';
  if t is null or not (t::jsonb->>'usable')::boolean then raise exception 'pausing Booking changed the main product (got %)', t; end if;

  stage := 'a plan change moves the main product and leaves owner-added products alone';
  perform set_config('request.jwt.claim.role', 'service_role', true);
  -- a real plan change moves the family and the tier together (migration 246's policy trigger insists the tier belongs to the family)
  update public.clients set product_family_id = pf.id, product_tier_id = pft.id
  from public.product_families pf join public.product_family_tiers pft on pft.product_family_id = pf.id and pft.tier_key = 'starter'
  where pf.slug = 'commerce' and public.clients.id = c_has;
  if not found then raise exception 'test setup: no commerce starter tier to move to'; end if;
  select status into t from public.client_products where client_id = c_has and product_family_slug = 'business';
  if t <> 'cancelled' then raise exception 'the old main product is still %', t; end if;
  select status into t from public.client_products where client_id = c_has and product_family_slug = 'commerce';
  if t is distinct from 'active' then raise exception 'the new main product is %', t; end if;
  select status into t from public.client_products where client_id = c_has and product_family_slug = 'booking';
  if t <> 'paused' then raise exception 'the plan change touched the owner-added Booking row (now %)', t; end if;
  perform pg_temp.as_user(u_has);
  select jsonb_agg(x->>'product') into res from jsonb_array_elements(public.list_my_products()) x;
  if res ? 'business' or not (res ? 'commerce') or not (res ? 'booking') then raise exception 'list_my_products after the plan change: %', res; end if;

  stage := 'a tier change is mirrored, and rows the owner manages are never overwritten by the plan';
  perform set_config('request.jwt.claim.role', 'service_role', true);
  update public.clients set product_family_id = pf.id, product_tier_id = pft.id
  from public.product_families pf join public.product_family_tiers pft on pft.product_family_id = pf.id and pft.tier_key = 'growth'
  where pf.slug = 'business' and public.clients.id = c_none;
  if not found then raise exception 'test setup: no business growth tier'; end if;
  select tier_key into t from public.client_products where client_id = c_none and product_family_slug = 'business' and source = 'plan' and status = 'active';
  if t is distinct from 'growth' then raise exception 'the tier change was not mirrored (tier %)', t; end if;
  perform pg_temp.as_user(u_owner);
  perform public.owner_set_client_product(c_none, 'business', 'growth', 'paused', 'Paused by hand');
  perform set_config('request.jwt.claim.role', 'service_role', true);
  update public.clients set product_tier_id = pft.id
  from public.product_families pf join public.product_family_tiers pft on pft.product_family_id = pf.id and pft.tier_key = 'starter'
  where pf.slug = 'business' and public.clients.id = c_none;
  select status || '/' || tier_key into t from public.client_products where client_id = c_none and product_family_slug = 'business';
  if t <> 'paused/growth' then raise exception 'the plan mirror overwrote a row the owner manages (now %)', t; end if;
  update public.clients set product_family_id = pf.id, product_tier_id = pft.id
  from public.product_families pf join public.product_family_tiers pft on pft.product_family_id = pf.id and pft.tier_key = 'starter'
  where pf.slug = 'commerce' and public.clients.id = c_none;
  select status into t from public.client_products where client_id = c_none and product_family_slug = 'business';
  if t <> 'paused' then raise exception 'a plan change cancelled a row the owner manages (now %)', t; end if;

  stage := 'the old public rules still apply on top of the product (a paused account is closed even with Booking)';
  perform pg_temp.as_user(u_owner);
  perform public.owner_set_client_product(c_has, 'booking', 'starter', 'active');
  perform set_config('request.jwt.claim.role', 'service_role', true);
  if not public.nxq_booking_client_ok(c_has) then raise exception 'an approved client with active Booking is refused'; end if;
  perform pg_temp.as_user(u_has);
  select count(*)::text || '/' || coalesce(bool_and((x->>'usable')::boolean)::text, 'none') into t from jsonb_array_elements(public.list_my_products()) x;
  if t <> '2/true' then raise exception 'an account in good standing should list 2 usable products (got %)', t; end if;
  perform set_config('request.jwt.claim.role', 'service_role', true);
  update public.clients set paused_at = now() where id = c_has;
  if public.nxq_booking_client_ok(c_has) then raise exception 'a paused account passes the public check'; end if;
  perform pg_temp.as_user(u_has);
  select count(*)::text || '/' || coalesce(bool_or((x->>'usable')::boolean)::text, 'none') into t from jsonb_array_elements(public.list_my_products()) x;
  if t <> '2/false' then raise exception 'a paused account should list 2 products, none usable (got %)', t; end if;
  perform set_config('request.jwt.claim.role', 'service_role', true);
  update public.clients set paused_at = null, status = 'needs_owner_review' where id = c_has;
  if public.nxq_booking_client_ok(c_has) then raise exception 'a client not yet approved passes the public check'; end if;

  stage := 'the owner reads a client''s products';
  perform pg_temp.as_user(u_owner);
  res := public.owner_list_client_products(c_has);
  if jsonb_array_length(res) < 3 then raise exception 'owner list is short: %', res; end if;
exception when others then
  raise exception 'migration 312 test failed at stage "%": %', stage, sqlerrm;
end $$;

select 'DRAFT_TEST_OK';
rollback;

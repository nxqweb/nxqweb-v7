-- Regression test for migration 344 (promoted from draft 66) (parts of one site): every mix of website, store and booking. Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
begin;
select set_config('request.jwt.claim.role', 'service_role', true);

insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
 ('ffffffff-0000-0000-0000-0000000066a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','parts-web@synthetic.invalid','',now(),'{}','{"business_name":"Parts Web First","product_family_slug":"business"}'),
 ('ffffffff-0000-0000-0000-0000000066a2','00000000-0000-0000-0000-000000000000','authenticated','authenticated','parts-store@synthetic.invalid','',now(),'{}','{"business_name":"Parts Store First","product_family_slug":"business"}'),
 ('ffffffff-0000-0000-0000-0000000066a3','00000000-0000-0000-0000-000000000000','authenticated','authenticated','parts-plain@synthetic.invalid','',now(),'{}','{"business_name":"Parts Website Only","product_family_slug":"business"}'),
 ('ffffffff-0000-0000-0000-0000000066a4','00000000-0000-0000-0000-000000000000','authenticated','authenticated','parts-noform@synthetic.invalid','',now(),'{}','{"business_name":"Parts No Form","product_family_slug":"business"}'),
 ('ffffffff-0000-0000-0000-0000000066a9','00000000-0000-0000-0000-000000000000','authenticated','authenticated','parts-owner@synthetic.invalid','',now(),'{}','{}');
insert into public.owner_users(auth_user_id) values ('ffffffff-0000-0000-0000-0000000066a9');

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
create function pg_temp.family(slug_value text) returns uuid language sql as $f$ select id from public.product_families where slug = slug_value $f$;
create function pg_temp.tier(slug_value text, key_value text) returns uuid language sql as $f$ select t.id from public.product_family_tiers t join public.product_families f on f.id = t.product_family_id where f.slug = slug_value and t.tier_key = key_value $f$;
create function pg_temp.main_plan(c uuid) returns text language sql as $f$ select f.slug || ' ' || t.tier_key || ' ' || c1.monthly_price::int from public.clients c1 join public.product_families f on f.id = c1.product_family_id join public.product_family_tiers t on t.id = c1.product_tier_id where c1.id = c $f$;
create function pg_temp.parts(c uuid) returns text language sql as $f$ select string_agg(product_family_slug || ':' || status || ':' || source, ' ' order by product_family_slug) from public.client_products where client_id = c $f$;
create function pg_temp.store(c uuid) returns text language sql as $f$ select status from public.commerce_storefronts where client_id = c $f$;
create function pg_temp.visitor_sees(c uuid) returns boolean language sql as $f$ select public.get_public_commerce_storefront(store_slug) is not null from public.commerce_storefronts where client_id = c $f$;
create function pg_temp.open_store() returns text language sql as $f$ select public.save_my_live_storefront_settings('Parts store', 'https://paypal.me/parts', null, null, true)->>'status' $f$;

do $$
declare
  u_web uuid := 'ffffffff-0000-0000-0000-0000000066a1'; u_store uuid := 'ffffffff-0000-0000-0000-0000000066a2'; u_plain uuid := 'ffffffff-0000-0000-0000-0000000066a3';
  u_noform uuid := 'ffffffff-0000-0000-0000-0000000066a4'; u_owner uuid := 'ffffffff-0000-0000-0000-0000000066a9';
  web uuid; store uuid; plain uuid; noform uuid; store_project uuid; res jsonb; n integer; item uuid; slug_now text;
begin
  select id into web from public.clients where auth_user_id = u_web;
  select id into store from public.clients where auth_user_id = u_store;
  select id into plain from public.clients where auth_user_id = u_plain;
  select id into noform from public.clients where auth_user_id = u_noform;
  update public.clients set contact_name = 'Test Person', contact_phone = '555-0100', business_type = 'Studio', service_area = 'Town' where id in (web, store, plain, noform);
  insert into public.projects(client_id, project_name, product_family_id, product_tier_id) select c, 'Parts project', pg_temp.family('business'), pg_temp.tier('business', 'starter') from unnest(array[web, store, plain, noform]) c;
  insert into public.client_intakes(client_id, business_name, contact_name, contact_email, services, goals, desired_style) values (store, 'Parts Store First', 'Test Person', 'parts-store@synthetic.invalid', 'Pots', 'Sell pots', 'Bright');
  insert into public.owner_approval_requests(client_id, request_type, title, summary, status) values (store, 'website_setup_review', 'Website setup', 'Synthetic', 'accepted');
  update public.clients set status = 'approved', billing_status = 'active' where id in (web, store, plain, noform);
  -- these two moved to a store plan, the way a plan change does it
  update public.clients set product_family_id = pg_temp.family('commerce'), product_tier_id = pg_temp.tier('commerce', 'growth'), monthly_price = 100 where id in (store, noform);
  update public.projects set product_family_id = pg_temp.family('commerce'), product_tier_id = pg_temp.tier('commerce', 'growth') where client_id in (store, noform);
  select id into store_project from public.projects where client_id = store;
  insert into public.project_deployment_configs(project_id, client_id, github_owner, github_repo) values (store_project, store, 'synthetic', 'parts-store-first-12345678-website');

  -- ===== a website and nothing else =====
  perform pg_temp.as_user(u_plain);
  if (public.get_my_commerce_access()->>'allowed')::boolean is not false then raise exception 'a client who never bought a store sees the store area'; end if;
  if not pg_temp.fails('select pg_temp.open_store()', 'not part of your plan') then raise exception 'a client who never bought a store can open one'; end if;
  if (public.ensure_my_commerce_onboarding()->>'provisioned')::boolean then raise exception 'a client who never bought a store got its setup sheet'; end if;
  if not pg_temp.fails(format('select public.owner_set_client_product(%L, %L, %L, %L)', plain, 'commerce', 'starter', 'active'), 'Owner access required') then raise exception 'a client can give themselves a store'; end if;

  -- ===== website, and the owner adds a store =====
  perform pg_temp.as_user(u_owner);
  res := public.owner_set_client_product(web, 'commerce', 'growth', 'active');
  if (res->>'website_is_main')::boolean or pg_temp.main_plan(web) <> 'business starter 50' then raise exception 'adding a store changed the main plan or the price: %', pg_temp.main_plan(web); end if;
  perform pg_temp.as_user(u_web);
  res := public.get_my_commerce_access();
  if not (res->>'allowed')::boolean or res->>'setup_status' is distinct from 'draft' or res->>'family_slug' <> 'business' then raise exception 'the added store has no store area or setup sheet: %', res; end if;
  if public.get_commerce_usage_limits(web)->>'tier_key' <> 'growth' then raise exception 'the store''s own level is not used for its limits'; end if;
  if pg_temp.open_store() <> 'active' or not pg_temp.visitor_sees(web) then raise exception 'the added store does not open'; end if;
  item := (public.save_my_commerce_product('{"name":"Rain bowl","base_price":20}'::jsonb)->>'id')::uuid;

  -- pausing closes it for visitors at once, keeps what is in it, and the client can not open it around the pause
  perform pg_temp.as_user(u_owner); perform public.owner_set_client_product(web, 'commerce', 'growth', 'paused');
  if pg_temp.store(web) <> 'paused' or pg_temp.visitor_sees(web) then raise exception 'a paused store is still open'; end if;
  if not exists (select 1 from public.commerce_products where id = item) then raise exception 'pausing lost a product'; end if;
  if not pg_temp.fails(format('insert into public.commerce_customer_requests(client_id, request_type, customer_name, customer_email, product_name, description) values (%L, %L, %L, %L, %L, %L)', web, 'custom_product', 'Visitor', 'visitor@synthetic.invalid', 'Bowl', 'A big one'), 'not taking requests') then raise exception 'a paused store still takes requests'; end if;
  perform pg_temp.as_user(u_web);
  if not pg_temp.fails('select pg_temp.open_store()', 'not part of your plan') then raise exception 'a client can open a paused store'; end if;
  if (public.get_my_commerce_access()->>'allowed')::boolean then raise exception 'the store area is open while the store is paused'; end if;
  perform pg_temp.as_user(u_owner); perform public.owner_set_client_product(web, 'commerce', 'growth', 'active');
  if pg_temp.store(web) <> 'active' or not pg_temp.visitor_sees(web) then raise exception 'the store did not come back after the pause'; end if;
  select count(*) into n from public.commerce_intakes where client_id = web;
  if n <> 1 then raise exception 'switching the store back on made % setup sheets', n; end if;
  -- a store the client closed by themselves stays closed
  update public.commerce_storefronts set status = 'draft' where client_id = web;
  perform public.owner_set_client_product(web, 'commerce', 'growth', 'paused'); perform public.owner_set_client_product(web, 'commerce', 'growth', 'active');
  if pg_temp.store(web) <> 'draft' then raise exception 'a store the client closed opened by itself'; end if;
  -- closed for the client, then changed by hand: also stays closed
  update public.commerce_storefronts set status = 'active' where client_id = web;
  perform public.owner_set_client_product(web, 'commerce', 'growth', 'cancelled');
  update public.commerce_storefronts set status = 'draft' where client_id = web;
  update public.commerce_storefronts set status = 'paused' where client_id = web;
  perform public.owner_set_client_product(web, 'commerce', 'growth', 'active');
  if pg_temp.store(web) <> 'paused' then raise exception 'a store changed by hand while it was closed opened by itself'; end if;

  -- ===== all three =====
  perform public.owner_set_client_product(web, 'booking', 'starter', 'active');
  if pg_temp.parts(web) <> 'booking:active:owner business:active:plan commerce:active:owner' or not public.nxq_booking_client_ok(web) then raise exception 'three parts do not live together: %', pg_temp.parts(web); end if;

  -- ===== features: the main plan or an added part, never anything else =====
  perform pg_temp.as_user(null);
  if not (public.client_feature_access(web, 'commerce_storefront')->>'allowed')::boolean or not (public.client_feature_access(web, 'managed_website')->>'allowed')::boolean then raise exception 'a website client with a store misses a feature of one of them'; end if;
  if (public.client_feature_access(plain, 'commerce_storefront')->>'allowed')::boolean then raise exception 'a store feature without a store'; end if;
  if (public.client_feature_access(web, 'mouse_tracking')->>'allowed')::boolean or (public.client_feature_access(web, 'made_up_feature')->>'allowed')::boolean then raise exception 'an added part opened a feature of a higher plan'; end if;
  if public.client_feature_access(web, 'made_up_feature')->>'reason' <> 'feature_not_entitled' then raise exception 'the reason for a refusal changed'; end if;
  if not pg_temp.fails(format('select public.nxq_authorize_paid_capability(%L, %L, %L, 1, %L)', plain, 'commerce_storefront', '{}', 'parts-test-plain'), 'subscription tier') then raise exception 'paid store work for a client without a store'; end if;
  if pg_temp.fails(format('select public.nxq_authorize_paid_capability(%L, %L, %L, 1, %L)', web, 'commerce_storefront', '{}', 'parts-test-web'), 'subscription tier') then raise exception 'paid store work is refused for an added store'; end if;
  update public.client_products set status = 'paused' where client_id = web and product_family_slug = 'commerce';
  if (public.client_feature_access(web, 'commerce_storefront')->>'allowed')::boolean then raise exception 'a paused part still opens its features'; end if;

  -- a website part at the lowest level opens that level only, not a higher one
  insert into public.client_products(client_id, product_family_slug, tier_key, status) values (noform, 'business', 'starter', 'active') on conflict (client_id, product_family_slug) do update set status = 'active', tier_key = 'starter';
  if not (public.client_feature_access(noform, 'managed_website')->>'allowed')::boolean or (public.client_feature_access(noform, 'mouse_tracking')->>'allowed')::boolean then raise exception 'an added part does not follow its own level'; end if;
  delete from public.client_products where client_id = noform and product_family_slug = 'business';
  delete from public.automation_jobs where client_id = store and job_type = 'prepare_build_plan'; -- a client who never had a website planned

  -- ===== a store first, then a website =====
  perform pg_temp.as_user(u_store);
  if pg_temp.open_store() <> 'active' then raise exception 'a store client can not open a store'; end if;
  perform pg_temp.as_user(u_owner);
  res := public.owner_set_client_product(store, 'business', 'growth', 'active', 'Website added');
  if not (res->>'website_is_main')::boolean or pg_temp.main_plan(store) <> 'business growth 100' then raise exception 'the website is not the main plan, or the price moved: % %', res, pg_temp.main_plan(store); end if;
  if pg_temp.parts(store) <> 'business:active:plan commerce:active:owner' then raise exception 'adding a website ended the store: %', pg_temp.parts(store); end if;
  if pg_temp.store(store) <> 'active' or not pg_temp.visitor_sees(store) then raise exception 'adding a website closed the store'; end if;
  if (select product_family_id from public.projects where id = store_project) <> pg_temp.family('business') then raise exception 'the project is still a store project, so the website builder refuses it'; end if;
  if not exists (select 1 from public.automation_jobs where client_id = store and project_id = store_project and job_type = 'prepare_build_plan' and idempotency_key like '%:v2') then raise exception 'no website plan was started'; end if;
  if public.get_commerce_usage_limits(store)->>'tier_key' <> 'growth' then raise exception 'the store lost its level'; end if;
  perform pg_temp.as_user(null);
  if not (public.client_feature_access(store, 'managed_website')->>'allowed')::boolean then raise exception 'the website builder would refuse this client'; end if;
  perform pg_temp.as_user(u_owner);
  perform public.owner_set_client_product(store, 'commerce', 'growth', 'cancelled');
  if pg_temp.store(store) <> 'paused' or pg_temp.main_plan(store) <> 'business growth 100' then raise exception 'ending the store touched the website, or the store stayed open'; end if;

  -- what can not work is refused in plain words and changes nothing
  if not pg_temp.fails(format('select public.owner_set_client_product(%L, %L, %L, %L)', noform, 'business', 'starter', 'active'), 'no approved website form') then raise exception 'a website without a form was started'; end if;
  insert into public.owner_approval_requests(client_id, request_type, title, summary, status) values (noform, 'website_setup_review', 'Website setup', 'Synthetic', 'accepted');
  insert into public.project_deployment_configs(project_id, client_id, github_owner, github_repo) select id, client_id, 'synthetic', 'parts-no-form-12345678-storefront' from public.projects where client_id = noform;
  if not pg_temp.fails(format('select public.owner_set_client_product(%L, %L, %L, %L)', noform, 'business', 'starter', 'active'), 'made for a store only') then raise exception 'a website was started in a store project'; end if;
  if pg_temp.main_plan(noform) <> 'commerce growth 100' then raise exception 'a refused change left something behind'; end if;
  -- pausing the website product of a store client, or noting it as cancelled, never makes it the main plan
  perform public.owner_set_client_product(noform, 'business', 'starter', 'paused');
  if pg_temp.main_plan(noform) <> 'commerce growth 100' then raise exception 'a paused website became the main plan'; end if;

  -- ===== a plan change away from the store closes it =====
  perform pg_temp.as_user(u_noform);
  if pg_temp.open_store() <> 'active' then raise exception 'setup'; end if;
  perform pg_temp.as_user(u_owner);
  delete from public.client_products where client_id = noform and product_family_slug = 'business';
  update public.clients set product_family_id = pg_temp.family('business'), product_tier_id = pg_temp.tier('business', 'starter') where id = noform;
  if pg_temp.store(noform) <> 'paused' then raise exception 'the store stayed open after a change to a website plan'; end if;

  -- nobody but the server can call the helpers
  if has_function_privilege('authenticated', 'public.nxq_client_part_entitlement(uuid, text)', 'execute') or has_function_privilege('anon', 'public.nxq_client_part_entitlement(uuid, text)', 'execute')
    or has_function_privilege('anon', 'public.owner_set_client_product(uuid, text, text, text, text)', 'execute') then raise exception 'a helper is open to visitors or clients'; end if;
end $$;
select 'DRAFT_TEST_OK parts of one site';
rollback;

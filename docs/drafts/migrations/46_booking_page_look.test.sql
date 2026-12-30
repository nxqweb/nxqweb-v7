-- Sidecar test for draft 46 (the look of a client's booking page). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
begin;
select set_config('request.jwt.claim.role', 'service_role', true);

insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
 ('eeeeeeee-0000-0000-0000-0000000045a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','look-one@synthetic.invalid','',now(),'{}','{"business_name":"Look Salon One","product_family_slug":"business"}'),
 ('eeeeeeee-0000-0000-0000-0000000045a2','00000000-0000-0000-0000-000000000000','authenticated','authenticated','look-two@synthetic.invalid','',now(),'{}','{"business_name":"Look Salon Two","product_family_slug":"business"}');
insert into public.projects(client_id, project_name) select c.id, 'Look test site' from public.clients c where c.auth_user_id in ('eeeeeeee-0000-0000-0000-0000000045a1','eeeeeeee-0000-0000-0000-0000000045a2');
update public.clients set status = 'approved' where auth_user_id in ('eeeeeeee-0000-0000-0000-0000000045a1','eeeeeeee-0000-0000-0000-0000000045a2');
insert into public.client_products (client_id, product_family_slug, tier_key, status, source)
select c.id, 'booking', 'starter', 'active', 'owner' from public.clients c where c.auth_user_id = 'eeeeeeee-0000-0000-0000-0000000045a1' on conflict (client_id, product_family_slug) do nothing;
insert into public.booking_workspaces(client_id, project_id, status, public_slug, public_enabled)
select c.id, p.id, 'ready', 'look-salon-one', true from public.clients c join public.projects p on p.client_id = c.id where c.auth_user_id = 'eeeeeeee-0000-0000-0000-0000000045a1' limit 1;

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
  o1 uuid := 'eeeeeeee-0000-0000-0000-0000000045a1';
  o2 uuid := 'eeeeeeee-0000-0000-0000-0000000045a2';
  good jsonb := '{"theme_key":"warm_earth","color_mode":"light","logo_spot":"badge","logo_size":"large","opening":"block","services":"tiles","fonts":"classic","corners":"round","brand_color":"#7a1f3d","logo":"data:image/png;base64,iVBORw0KGgo="}';
  bad jsonb;
begin
  if has_function_privilege('anon', 'public.get_my_booking_look()', 'execute') or has_function_privilege('anon', 'public.save_my_booking_look(jsonb)', 'execute') then raise exception 'visitors must not call the owner functions'; end if;
  if not has_function_privilege('anon', 'public.get_public_booking_look(text)', 'execute') then raise exception 'visitors must be able to read the look of an open page'; end if;
  if has_function_privilege('authenticated', 'public.nxq_booking_look_ok(jsonb)', 'execute') then raise exception 'the checker is for the server only'; end if;
  if has_column_privilege('anon', 'public.booking_workspaces', 'page_look', 'select') or has_column_privilege('authenticated', 'public.booking_workspaces', 'page_look', 'update') then raise exception 'the column must not be open for visitors or direct writes'; end if;

  perform pg_temp.as_user(null);
  if not pg_temp.fails('select public.get_my_booking_look()', 'Client workspace not found') then raise exception 'signed-out read must be refused'; end if;
  if public.get_public_booking_look('look-salon-one') is not null then raise exception 'a page without a look must return nothing'; end if;
  perform pg_temp.as_user(o2);
  if not pg_temp.fails(format('select public.save_my_booking_look(%L)', good), 'not available for your account') then raise exception 'a client without the Booking product must be refused'; end if;
  insert into public.client_products (client_id, product_family_slug, tier_key, status, source) select c.id, 'booking', 'starter', 'active', 'owner' from public.clients c where c.auth_user_id = o2;
  if not pg_temp.fails(format('select public.save_my_booking_look(%L)', good), 'Set up booking first') then raise exception 'a client without a booking page must be refused'; end if;

  update public.projects set build_plan = '{"site_options":{"theme_key":"ocean_blue"}}' where client_id = (select id from public.clients where auth_user_id = o1);
  perform pg_temp.as_user(o1);
  if public.get_my_booking_look()->'look' is distinct from 'null'::jsonb or public.get_my_booking_look()->>'business_name' is distinct from 'Look Salon One' or public.get_my_booking_look()#>>'{website,theme_key}' is distinct from 'ocean_blue' then raise exception 'first read is wrong: %', public.get_my_booking_look(); end if;
  if public.save_my_booking_look(good)->'look' is distinct from good then raise exception 'save failed'; end if;
  if public.get_my_booking_look()->'look' is distinct from good then raise exception 'read back failed'; end if;

  foreach bad in array array[
    good - 'fonts', good || '{"extra":"x"}', good || '{"theme_key":"red; background:url(x)"}', good || '{"opening":"SPLIT"}', good || '{"color_mode":null}', good || '{"brand_color":"red"}', good || '{"brand_color":"#7A1F3D"}', good || '{"logo_size":3}',
    good || '{"logo":"https://example.com/a.png"}', good || '{"logo":"data:image/svg+xml;base64,AAAA"}', good || '{"logo":"data:image/png;base64,AA\" onload=\"x"}', '[]'::jsonb, '"x"'::jsonb, '{}'::jsonb
  ] loop
    if not pg_temp.fails(format('select public.save_my_booking_look(%L)', bad), 'choice we do not know') then raise exception 'must be refused: %', bad; end if;
  end loop;
  if not pg_temp.fails(format('select public.save_my_booking_look(%L)', good || jsonb_build_object('logo', 'data:image/png;base64,' || repeat('A', 90000))), 'picture is too big') then raise exception 'a huge logo must be refused'; end if;
  if public.get_my_booking_look()->'look' is distinct from good then raise exception 'a refused save changed the look'; end if;
  if public.save_my_booking_look(good || '{"brand_color":"","logo":""}')#>>'{look,logo}' is distinct from '' then raise exception 'no color and no logo must be allowed'; end if;
  perform public.save_my_booking_look(good);

  perform pg_temp.as_user(null);
  if public.get_public_booking_look(' Look-Salon-One ') is distinct from good then raise exception 'an open page must show its look'; end if;
  if public.get_public_booking_look('nobody-here') is not null or public.get_public_booking_look(null) is not null then raise exception 'an unknown address must return nothing'; end if;
  update public.booking_workspaces set public_enabled = false where public_slug = 'look-salon-one';
  if public.get_public_booking_look('look-salon-one') is not null then raise exception 'a page that is off must return nothing'; end if;
  update public.booking_workspaces set public_enabled = true, status = 'ready' where public_slug = 'look-salon-one';
  update public.clients set billing_status = 'frozen' where auth_user_id = o1;
  if public.get_public_booking_look('look-salon-one') is not null then raise exception 'a frozen client must return nothing'; end if;
  update public.clients set billing_status = 'active' where auth_user_id = o1;

  perform pg_temp.as_user(o1);
  if public.save_my_booking_look(null)->'look' is distinct from 'null'::jsonb then raise exception 'the reset answer is wrong'; end if;
  if (select page_look from public.booking_workspaces where public_slug = 'look-salon-one') is not null then raise exception 'back to the standard look failed'; end if;
  perform public.save_my_booking_look(good);
  if public.save_my_booking_look('null'::jsonb)->'look' is distinct from 'null'::jsonb then raise exception 'a JSON null must also reset'; end if;
end $$;
select 'DRAFT_TEST_OK';
rollback;

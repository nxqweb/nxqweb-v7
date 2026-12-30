-- Regression test for migration 317 (staff list, step 1; promoted from draft 30). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
begin;
select set_config('request.jwt.claim.role', 'service_role', true);

insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
 ('ffffffff-0000-0000-0000-0000000030a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','staff-one@synthetic.invalid','',now(),'{}','{"business_name":"Staff Barbers One","product_family_slug":"business"}'),
 ('ffffffff-0000-0000-0000-0000000030a2','00000000-0000-0000-0000-000000000000','authenticated','authenticated','staff-two@synthetic.invalid','',now(),'{}','{"business_name":"Staff Barbers Two","product_family_slug":"business"}');
insert into public.projects(client_id, project_name) select c.id, 'Staff test site' from public.clients c where c.auth_user_id in ('ffffffff-0000-0000-0000-0000000030a1','ffffffff-0000-0000-0000-0000000030a2');
update public.clients set status = 'approved' where auth_user_id in ('ffffffff-0000-0000-0000-0000000030a1','ffffffff-0000-0000-0000-0000000030a2');
insert into public.client_products (client_id, product_family_slug, tier_key, status, source)
select c.id, 'booking', 'starter', 'active', 'owner' from public.clients c where c.auth_user_id in ('ffffffff-0000-0000-0000-0000000030a1','ffffffff-0000-0000-0000-0000000030a2')
on conflict (client_id, product_family_slug) do nothing;
insert into public.booking_workspaces(client_id, project_id, status, public_slug, public_enabled)
select c.id, p.id, 'ready', case c.auth_user_id when 'ffffffff-0000-0000-0000-0000000030a1' then 'staff-barbers-one' else 'staff-barbers-two' end, true
from public.clients c join public.projects p on p.client_id = c.id where c.auth_user_id in ('ffffffff-0000-0000-0000-0000000030a1','ffffffff-0000-0000-0000-0000000030a2');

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
  o1 uuid := 'ffffffff-0000-0000-0000-0000000030a1';
  o2 uuid := 'ffffffff-0000-0000-0000-0000000030a2';
  w1 uuid; w2 uuid; res jsonb; ida uuid; idb uuid; n integer; pub integer; stage text := 'start';
begin
  select id into w1 from public.booking_workspaces where public_slug = 'staff-barbers-one';
  select id into w2 from public.booking_workspaces where public_slug = 'staff-barbers-two';
  update public.booking_workspaces set timezone = 'America/Los_Angeles' where id in (w1, w2);

  stage := 'anon is refused';
  perform pg_temp.as_user(null); set local role anon;
  if not pg_temp.fails('select public.add_my_booking_staff(''Maria'')', 'permission denied') then raise exception 'anon could add staff'; end if;
  if not pg_temp.fails('select public.get_my_booking_staff()', 'permission denied') then raise exception 'anon could read the owner list'; end if;
  reset role;

  stage := 'owner one adds people';
  perform pg_temp.as_user(o1); set local role authenticated;
  res := public.add_my_booking_staff('  Maria Lopez ');
  if res->>'staff_key' is distinct from 'maria-lopez' then raise exception 'key % ', res; end if;
  ida := (res->>'id')::uuid;
  res := public.add_my_booking_staff('Tony');
  idb := (res->>'id')::uuid;
  if not pg_temp.fails('select public.add_my_booking_staff(''maria lopez'')', 'already on your list') then raise exception 'duplicate name allowed'; end if;
  if not pg_temp.fails('select public.add_my_booking_staff(''A'')', '2 to 60') then raise exception 'one-letter name allowed'; end if;
  if not pg_temp.fails('select public.add_my_booking_staff(null)', '2 to 60') then raise exception 'null name allowed'; end if;
  if not pg_temp.fails('select public.add_my_booking_staff(repeat(''x'', 61))', '2 to 60') then raise exception 'long name allowed'; end if;
  res := public.add_my_booking_staff('Tony!');
  if res->>'staff_key' is distinct from 'tony-2' then raise exception 'key clash not handled %', res; end if;
  if jsonb_array_length(public.get_my_booking_staff()) <> 3 then raise exception 'list should hold 3'; end if;
  reset role;

  stage := 'owner two sees nothing of owner one and cannot touch it';
  perform pg_temp.as_user(o2); set local role authenticated;
  if jsonb_array_length(public.get_my_booking_staff()) <> 0 then raise exception 'cross-business leak'; end if;
  if not pg_temp.fails(format('select public.rename_my_booking_staff(%L, ''Hacked'')', ida), 'not found') then raise exception 'renamed another business staff'; end if;
  if not pg_temp.fails(format('select public.set_my_booking_staff_status(%L, ''inactive'')', ida), 'not found') then raise exception 'changed another business staff'; end if;
  reset role;

  stage := 'rename and status';
  perform pg_temp.as_user(o1); set local role authenticated;
  perform public.rename_my_booking_staff(idb, 'Tony B');
  if not pg_temp.fails(format('select public.rename_my_booking_staff(%L, ''maria lopez'')', idb), 'already on your list') then raise exception 'rename onto an existing name'; end if;
  if not pg_temp.fails(format('select public.set_my_booking_staff_status(%L, ''away'')', idb), 'active or inactive') then raise exception 'odd status allowed'; end if;
  reset role;

  stage := 'public list shows only active names, no ids';
  update public.booking_workspaces set public_enabled = true where id = w1;
  perform pg_temp.as_user(null); set local role anon;
  select count(*) into pub from public.get_public_booking_staff('staff-barbers-one');
  if pub <> 3 then raise exception 'public should list 3, got %', pub; end if;
  reset role;
  update public.booking_staff_profiles set status = 'inactive' where id = idb;
  set local role anon;
  select count(*) into pub from public.get_public_booking_staff('STAFF-BARBERS-ONE');
  if pub <> 2 then raise exception 'inactive person still public (%)', pub; end if;
  reset role;
  update public.booking_workspaces set public_enabled = false where id = w1;
  set local role anon;
  select count(*) into pub from public.get_public_booking_staff('staff-barbers-one');
  if pub <> 0 then raise exception 'private business listed staff'; end if;
  select count(*) into pub from public.get_public_booking_staff('no-such-shop');
  if pub <> 0 then raise exception 'unknown shop listed staff'; end if;
  reset role;
  update public.booking_workspaces set public_enabled = true where id = w1;

  stage := 'a person with an upcoming appointment cannot be made inactive';
  insert into public.booking_confirmed_appointments (workspace_id, client_id, project_id, resource_id, starts_at, ends_at, blocked_during)
  select w1, client_id, project_id, ida, now() + interval '2 days', now() + interval '2 days 1 hour', tstzrange(now() + interval '2 days', now() + interval '2 days 1 hour') from public.booking_workspaces where id = w1;
  perform pg_temp.as_user(o1); set local role authenticated;
  if not pg_temp.fails(format('select public.set_my_booking_staff_status(%L, ''inactive'')', ida), 'upcoming appointments') then raise exception 'made inactive with a booking'; end if;
  reset role;
  update public.booking_confirmed_appointments set status = 'cancelled', cancelled_at = now() where resource_id = ida;
  perform pg_temp.as_user(o1); set local role authenticated;
  perform public.set_my_booking_staff_status(ida, 'inactive');
  reset role;

  stage := '50 person limit';
  perform pg_temp.as_user(o1); set local role authenticated;
  for n in 1 .. 47 loop perform public.add_my_booking_staff('Person ' || n); end loop;
  if not pg_temp.fails('select public.add_my_booking_staff(''One too many'')', 'up to 50') then raise exception 'limit not enforced'; end if;
  reset role;
exception when others then
  raise exception 'migration 317 test failed at stage "%": %', stage, sqlerrm;
end $$;

rollback;
select 'DRAFT_TEST_OK';

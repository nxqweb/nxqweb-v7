-- Sidecar test for draft 33 (per-person working hours). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
begin;
select set_config('request.jwt.claim.role', 'service_role', true);

insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
 ('ffffffff-0000-0000-0000-0000000033a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','hrs-one@synthetic.invalid','',now(),'{}','{"business_name":"Hours Barbers One","product_family_slug":"business"}'),
 ('ffffffff-0000-0000-0000-0000000033a2','00000000-0000-0000-0000-000000000000','authenticated','authenticated','hrs-two@synthetic.invalid','',now(),'{}','{"business_name":"Hours Barbers Two","product_family_slug":"business"}');
insert into public.projects(client_id, project_name) select c.id, 'Hours test site' from public.clients c where c.auth_user_id in ('ffffffff-0000-0000-0000-0000000033a1','ffffffff-0000-0000-0000-0000000033a2');
update public.clients set status = 'approved' where auth_user_id in ('ffffffff-0000-0000-0000-0000000033a1','ffffffff-0000-0000-0000-0000000033a2');
insert into public.client_products (client_id, product_family_slug, tier_key, status, source)
select c.id, 'booking', 'starter', 'active', 'owner' from public.clients c where c.auth_user_id in ('ffffffff-0000-0000-0000-0000000033a1','ffffffff-0000-0000-0000-0000000033a2')
on conflict (client_id, product_family_slug) do nothing;
insert into public.booking_workspaces(client_id, project_id, status, public_slug, public_enabled)
select c.id, p.id, 'ready', case c.auth_user_id when 'ffffffff-0000-0000-0000-0000000033a1' then 'hrs-barbers-one' else 'hrs-barbers-two' end, true
from public.clients c join public.projects p on p.client_id = c.id where c.auth_user_id in ('ffffffff-0000-0000-0000-0000000033a1','ffffffff-0000-0000-0000-0000000033a2');

create temp sequence pg_temp.seq33;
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
create or replace function pg_temp.subp(slug text, s timestamptz, who text) returns jsonb language plpgsql as $f$
declare n bigint := nextval('pg_temp.seq33');
begin
  return public.submit_public_booking_request_for_person(slug, 'cut', s, who, 'Pat Visitor', 'visitor' || n || '@synthetic.invalid', null, null, 'k33-' || md5(n::text || random()::text), null);
end $f$;
create or replace function pg_temp.pl(slug text, d date, t timestamptz, who text) returns boolean language sql as $f$
  select exists (select 1 from public.get_public_booking_slots_for_person(slug, 'cut', d, d, who) where slot_start = t)
$f$;

do $$
declare
  o1 uuid := 'ffffffff-0000-0000-0000-0000000033a1';
  tz text := 'America/Los_Angeles';
  w1 uuid; w2 uuid; c1 uuid; p1 uuid; c2 uuid; p2 uuid; maria uuid; tony uuid; olga uuid;
  d date := (now() at time zone 'America/Los_Angeles')::date + 10;
  stage text := 'start'; res jsonb; n integer;
  wd integer;
  function_hours jsonb;
begin
  select id, client_id, project_id into w1, c1, p1 from public.booking_workspaces where public_slug = 'hrs-barbers-one';
  select id, client_id, project_id into w2, c2, p2 from public.booking_workspaces where public_slug = 'hrs-barbers-two';
  update public.booking_workspaces set timezone = tz, maximum_advance_days = 730, minimum_lead_minutes = 0, parallel_slots = 3 where id in (w1, w2);
  insert into public.booking_service_definitions(workspace_id, client_id, project_id, service_key, name, duration_minutes) values (w1, c1, p1, 'cut', 'Haircut', 60), (w2, c2, p2, 'cut', 'Haircut', 60);
  insert into public.booking_availability_rules(workspace_id, client_id, project_id, weekday, start_local, end_local) select w1, c1, p1, x, time '09:00', time '14:00' from generate_series(0, 6) x;
  insert into public.booking_availability_rules(workspace_id, client_id, project_id, weekday, start_local, end_local) select w2, c2, p2, x, time '09:00', time '14:00' from generate_series(0, 6) x;
  insert into public.booking_staff_profiles(workspace_id, client_id, project_id, staff_key, display_name) values (w1, c1, p1, 'maria', 'Maria') returning id into maria;
  insert into public.booking_staff_profiles(workspace_id, client_id, project_id, staff_key, display_name) values (w1, c1, p1, 'tony', 'Tony') returning id into tony;
  insert into public.booking_staff_profiles(workspace_id, client_id, project_id, staff_key, display_name) values (w2, c2, p2, 'olga', 'Olga') returning id into olga;
  wd := extract(dow from d)::integer;

  stage := 'grants';
  if has_function_privilege('anon', 'public.set_my_booking_staff_hours(uuid,jsonb)', 'execute') or has_function_privilege('anon', 'public.get_my_booking_staff_hours(uuid)', 'execute') then raise exception 'anon must not reach the owner functions'; end if;
  if not has_function_privilege('authenticated', 'public.set_my_booking_staff_hours(uuid,jsonb)', 'execute') then raise exception 'signed-in owners must reach it'; end if;
  if has_function_privilege('anon', 'public.nxq_booking_person_in_hours(uuid,uuid,timestamptz,timestamptz)', 'execute') or has_function_privilege('authenticated', 'public.nxq_booking_person_in_hours(uuid,uuid,timestamptz,timestamptz)', 'execute') then raise exception 'the hours helper must be server-only'; end if;

  stage := 'a person with no hours of their own works the business hours';
  perform pg_temp.as_user(null);
  if not pg_temp.pl('hrs-barbers-one', d, (d + time '09:00') at time zone tz, 'maria') then raise exception 'Maria with no hours should see 09:00'; end if;

  stage := 'owner sets Maria 10:00 to 12:00 on one weekday';
  perform pg_temp.as_user(o1);
  res := public.set_my_booking_staff_hours(maria, jsonb_build_array(jsonb_build_object('weekday', wd, 'start', '10:00', 'end', '12:00')));
  if (res->>'ranges') is distinct from '1' then raise exception 'set answer: %', res; end if;
  function_hours := public.get_my_booking_staff_hours(maria);
  if function_hours is distinct from jsonb_build_array(jsonb_build_object('weekday', wd, 'start', '10:00', 'end', '12:00')) then raise exception 'get answer: %', function_hours; end if;
  perform pg_temp.as_user(null);
  if pg_temp.pl('hrs-barbers-one', d, (d + time '09:00') at time zone tz, 'maria') then raise exception 'Maria must not be offered 09:00'; end if;
  if not pg_temp.pl('hrs-barbers-one', d, (d + time '10:00') at time zone tz, 'maria') then raise exception 'Maria must be offered 10:00'; end if;
  if not pg_temp.pl('hrs-barbers-one', d, (d + time '11:00') at time zone tz, 'maria') then raise exception 'a booking that ends exactly at 12:00 fits'; end if;
  if pg_temp.pl('hrs-barbers-one', d, (d + time '11:15') at time zone tz, 'maria') then raise exception 'a booking that would end after 12:00 must not be offered'; end if;
  if not pg_temp.pl('hrs-barbers-one', d, (d + time '09:00') at time zone tz, 'tony') then raise exception 'Tony still works the business hours'; end if;
  if pg_temp.pl('hrs-barbers-one', d + 1, (d + 1 + time '10:00') at time zone tz, 'maria') then raise exception 'Maria has no range on the next weekday, so no times'; end if;

  stage := 'a request outside her hours is refused, inside is accepted';
  if not pg_temp.fails(format('select pg_temp.subp(%L, %L, %L)', 'hrs-barbers-one', (d + time '09:00') at time zone tz, 'maria'), 'no longer available') then raise exception 'request at 09:00 accepted'; end if;
  res := pg_temp.subp('hrs-barbers-one', (d + time '10:00') at time zone tz, 'maria');
  if (res->>'ok') is distinct from 'true' then raise exception 'request at 10:00: %', res; end if;
  res := pg_temp.subp('hrs-barbers-one', (d + time '09:00') at time zone tz, 'tony');
  if (res->>'ok') is distinct from 'true' then raise exception 'Tony at 09:00: %', res; end if;

  stage := 'her hours can narrow the business hours, never widen them';
  perform pg_temp.as_user(o1);
  perform public.set_my_booking_staff_hours(maria, jsonb_build_array(jsonb_build_object('weekday', wd, 'start', '07:00', 'end', '09:00')));
  perform pg_temp.as_user(null);
  select count(*) into n from public.get_public_booking_slots_for_person('hrs-barbers-one', 'cut', d, d, 'maria');
  if n <> 0 then raise exception 'hours before the business opens must offer nothing (got %)', n; end if;

  stage := 'saving the business hours leaves her own hours alone';
  perform pg_temp.as_user(o1);
  perform public.save_my_booking_hours(jsonb_build_array(jsonb_build_object('weekday', wd, 'start', '09:00', 'end', '14:00')));
  perform pg_temp.as_user(null);
  if (select count(*) from public.booking_availability_rules where staff_profile_id = maria) <> 1 then raise exception 'person hours were deleted by saving the business hours'; end if;

  stage := 'bad input is refused with plain words';
  perform pg_temp.as_user(o1);
  if not pg_temp.fails(format('select public.set_my_booking_staff_hours(%L, %L::jsonb)', maria, '[{"weekday":7,"start":"09:00","end":"10:00"}]'), 'weekday') then raise exception 'weekday 7 accepted'; end if;
  if not pg_temp.fails(format('select public.set_my_booking_staff_hours(%L, %L::jsonb)', maria, '[{"weekday":1,"start":"9am","end":"10:00"}]'), 'times like') then raise exception 'bad time accepted'; end if;
  if not pg_temp.fails(format('select public.set_my_booking_staff_hours(%L, %L::jsonb)', maria, '[{"weekday":1,"start":"10:00","end":"10:00"}]'), 'end after') then raise exception 'empty range accepted'; end if;
  if not pg_temp.fails(format('select public.set_my_booking_staff_hours(%L, %L::jsonb)', maria, '[{"weekday":1,"start":"09:00","end":"11:00"},{"weekday":1,"start":"10:00","end":"12:00"}]'), 'overlap') then raise exception 'overlap accepted'; end if;
  if not pg_temp.fails(format('select public.set_my_booking_staff_hours(%L, %L::jsonb)', maria, '{"a":1}'), 'as a list') then raise exception 'non-list accepted'; end if;
  if not pg_temp.fails(format('select public.set_my_booking_staff_hours(%L, (select jsonb_agg(jsonb_build_object(''weekday'', 1, ''start'', ''09:00'', ''end'', ''10:00'')) from generate_series(1, 29)))', maria), 'at most 28') then raise exception '29 ranges accepted'; end if;
  if not pg_temp.fails(format('select public.set_my_booking_staff_hours(%L, ''[]''::jsonb)', olga), 'not found') then raise exception 'other business person changed'; end if;
  if not pg_temp.fails(format('select public.get_my_booking_staff_hours(%L)', olga), 'not found') then raise exception 'other business person read'; end if;
  if (select count(*) from public.booking_availability_rules where staff_profile_id = maria) <> 1 then raise exception 'a refused set must change nothing'; end if;

  stage := 'an empty list removes her own hours (back to the business hours)';
  perform public.set_my_booking_staff_hours(maria, '[]'::jsonb);
  perform pg_temp.as_user(null);
  if not pg_temp.pl('hrs-barbers-one', d, (d + time '09:00') at time zone tz, 'maria') then raise exception 'Maria back on business hours'; end if;
  if (select count(*) from public.booking_availability_rules where staff_profile_id = maria) <> 0 then raise exception 'rules not removed'; end if;
exception when others then
  raise exception 'draft 33 test failed at stage "%": %', stage, sqlerrm;
end $$;

rollback;
select 'DRAFT_TEST_OK';

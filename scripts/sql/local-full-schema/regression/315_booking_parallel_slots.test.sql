-- Regression test for migration 315 (how many people can be booked at the same time; promoted from draft 28). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
begin;
select set_config('request.jwt.claim.role', 'service_role', true);

insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
 ('ffffffff-0000-0000-0000-0000000028a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','par-one@synthetic.invalid','',now(),'{}','{"business_name":"Parallel Barbers One","product_family_slug":"business"}'),
 ('ffffffff-0000-0000-0000-0000000028a2','00000000-0000-0000-0000-000000000000','authenticated','authenticated','par-two@synthetic.invalid','',now(),'{}','{"business_name":"Parallel Barbers Two","product_family_slug":"business"}');
insert into public.projects(client_id, project_name) select c.id, 'Parallel test site' from public.clients c where c.auth_user_id in ('ffffffff-0000-0000-0000-0000000028a1','ffffffff-0000-0000-0000-0000000028a2');
update public.clients set status = 'approved' where auth_user_id in ('ffffffff-0000-0000-0000-0000000028a1','ffffffff-0000-0000-0000-0000000028a2');
insert into public.client_products (client_id, product_family_slug, tier_key, status, source)
select c.id, 'booking', 'starter', 'active', 'owner' from public.clients c where c.auth_user_id in ('ffffffff-0000-0000-0000-0000000028a1','ffffffff-0000-0000-0000-0000000028a2')
on conflict (client_id, product_family_slug) do nothing;
insert into public.booking_workspaces(client_id, project_id, status, public_slug, public_enabled)
select c.id, p.id, 'ready', case c.auth_user_id when 'ffffffff-0000-0000-0000-0000000028a1' then 'par-barbers-one' else 'par-barbers-two' end, true
from public.clients c join public.projects p on p.client_id = c.id where c.auth_user_id in ('ffffffff-0000-0000-0000-0000000028a1','ffffffff-0000-0000-0000-0000000028a2');

create temp sequence pg_temp.seq28;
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
create or replace function pg_temp.sub(slug text, svc text, s timestamptz) returns jsonb language plpgsql as $f$
declare n bigint := nextval('pg_temp.seq28');
begin
  return public.submit_public_booking_request(slug, svc, s, 'Pat Visitor', 'visitor' || n || '@synthetic.invalid', null, null, 'k28-' || md5(n::text || random()::text), null);
end $f$;
create or replace function pg_temp.rid(res jsonb) returns uuid language sql as $f$ select id from public.booking_appointment_requests where request_code = res->>'request_code' $f$;
create or replace function pg_temp.age_all() returns void language sql as $f$ update public.booking_appointment_requests set created_at = now() - interval '3 days' $f$;
create or replace function pg_temp.sub_fails(slug text, svc text, s timestamptz, expected text) returns boolean language sql as $f$
  select pg_temp.fails(format('select pg_temp.sub(%L,%L,%L)', slug, svc, s), expected)
$f$;
create or replace function pg_temp.listed(slug text, svc text, d date, t timestamptz) returns boolean language sql as $f$
  select exists (select 1 from public.get_public_booking_slots(slug, svc, d, d) where slot_start = t)
$f$;
create or replace function pg_temp.lane_of(rid uuid) returns uuid language sql as $f$ select resource_id from public.booking_confirmed_appointments where request_id = rid and status = 'confirmed' $f$;

-- migration 316: the request form now refuses a request once every place is used (open requests count). These tests still need EXTRA open requests for one time to prove the confirmation rules
-- (a confirmation is refused by the database even when the form was bypassed), so this helper sends the request for a free parking day and then moves it to the wanted time.
create or replace function pg_temp.sub_hold(slug text, svc text, s timestamptz) returns jsonb language plpgsql as $f$
declare n bigint := nextval('pg_temp.seq28'); res jsonb; park timestamptz; dur interval;
begin
  park := ((now() at time zone 'America/Los_Angeles')::date + 30 + n::integer + time '10:00') at time zone 'America/Los_Angeles';
  res := public.submit_public_booking_request(slug, svc, park, 'Pat Visitor', 'hold' || n || '@synthetic.invalid', null, null, 'k28-' || md5(n::text || random()::text), null);
  update public.booking_appointment_requests set requested_start_at = s, requested_end_at = s + (requested_end_at - requested_start_at) where request_code = res->>'request_code';
  return res;
end $f$;

do $$
declare
  o1 uuid := 'ffffffff-0000-0000-0000-0000000028a1';
  o2 uuid := 'ffffffff-0000-0000-0000-0000000028a2';
  tz text := 'America/Los_Angeles';
  w1 uuid; w2 uuid; c1 uuid; p1 uuid; c2 uuid; p2 uuid; staff_a uuid;
  d date := (now() at time zone 'America/Los_Angeles')::date + 10;
  d2 date := (now() at time zone 'America/Los_Angeles')::date + 11;
  d3 date := (now() at time zone 'America/Los_Angeles')::date + 12;
  stage text := 'start'; res jsonb; ra uuid; rb uuid; rc uuid; rd uuid; n integer; appt_a uuid; busy record; cnt integer;
begin
  select id, client_id, project_id into w1, c1, p1 from public.booking_workspaces where public_slug = 'par-barbers-one';
  select id, client_id, project_id into w2, c2, p2 from public.booking_workspaces where public_slug = 'par-barbers-two';
  if w1 is null or w2 is null then raise exception 'workspace fixtures missing'; end if;
  update public.booking_workspaces set timezone = tz, maximum_advance_days = 730, minimum_lead_minutes = 0 where id in (w1, w2);
  insert into public.booking_service_definitions(workspace_id, client_id, project_id, service_key, name, duration_minutes) values (w1, c1, p1, 'cut', 'Haircut', 60), (w2, c2, p2, 'cut', 'Haircut', 60);
  insert into public.booking_staff_profiles(workspace_id, client_id, project_id, staff_key, display_name) values (w1, c1, p1, 'ana', 'Ana') returning id into staff_a;
  insert into public.booking_availability_rules(workspace_id, client_id, project_id, weekday, start_local, end_local) select w1, c1, p1, wd, time '09:00', time '14:00' from generate_series(0, 6) wd;
  insert into public.booking_availability_rules(workspace_id, client_id, project_id, weekday, start_local, end_local) select w2, c2, p2, wd, time '09:00', time '14:00' from generate_series(0, 6) wd;

  stage := 'privileges';
  if has_function_privilege('anon', 'public.set_my_booking_parallel_slots(integer)', 'execute') then raise exception 'visitors must not set the number'; end if;
  if has_function_privilege('anon', 'public.get_my_booking_parallel_slots()', 'execute') then raise exception 'visitors must not read the owner setting'; end if;
  if not has_function_privilege('authenticated', 'public.set_my_booking_parallel_slots(integer)', 'execute') then raise exception 'clients must be able to set the number'; end if;
  if has_function_privilege('authenticated', 'public.nxq_booking_lane(uuid,integer)', 'execute') or has_function_privilege('anon', 'public.nxq_booking_lane(uuid,integer)', 'execute') then raise exception 'the lane helper is server-side only'; end if;
  if not has_function_privilege('anon', 'public.get_public_booking_slots(text,text,date,date)', 'execute') then raise exception 'visitors must still read the free times'; end if;

  stage := 'default is one place: nothing changes';
  if (select parallel_slots from public.booking_workspaces where id = w1) <> 1 then raise exception 'the default must be 1'; end if;
  perform pg_temp.as_user(null);
  res := pg_temp.sub('par-barbers-one', 'cut', (d + time '10:00') at time zone tz); ra := pg_temp.rid(res);
  res := pg_temp.sub_hold('par-barbers-one', 'cut', (d + time '10:00') at time zone tz); rb := pg_temp.rid(res);
  perform pg_temp.as_user(o1);
  perform public.confirm_my_booking_request(ra);
  if pg_temp.lane_of(ra) <> w1 then raise exception 'with one place the appointment sits on the business calendar itself'; end if;
  if not pg_temp.fails(format('select public.confirm_my_booking_request(%L)', rb), 'already taken') then raise exception 'with one place a second confirmation at the same time must be refused'; end if;
  perform pg_temp.as_user(null);
  if pg_temp.listed('par-barbers-one', 'cut', d, (d + time '10:00') at time zone tz) then raise exception 'with one place a confirmed time must leave the free list'; end if;
  if not pg_temp.sub_fails('par-barbers-one', 'cut', (d + time '10:00') at time zone tz, 'That time is no longer available') then raise exception 'with one place the form must refuse the taken time'; end if;
  select count(*) into cnt from public.get_public_booking_busy('par-barbers-one', (d + time '00:00') at time zone tz, (d + time '23:59') at time zone tz);
  if cnt <> 1 then raise exception 'with one place the busy list is the plain appointment list'; end if;
  perform pg_temp.age_all();

  -- migration 316: the held request rb (refused at confirmation) would still be an open request and fill the second place, so it is declined before the number is raised.
  update public.booking_appointment_requests set status = 'declined' where id = rb;

  stage := 'the owner sets the number';
  perform pg_temp.as_user(o1);
  if public.get_my_booking_parallel_slots() <> 1 then raise exception 'reading the number'; end if;
  if not pg_temp.fails('select public.set_my_booking_parallel_slots(0)', 'from 1 to 200') then raise exception '0 must be refused'; end if;
  if not pg_temp.fails('select public.set_my_booking_parallel_slots(201)', 'from 1 to 200') then raise exception '201 must be refused (migration 316 raised the limit from 20 to 200)'; end if;
  if not pg_temp.fails('select public.set_my_booking_parallel_slots(null)', 'from 1 to 200') then raise exception 'null must be refused'; end if;
  perform public.set_my_booking_parallel_slots(2);
  if (select parallel_slots from public.booking_workspaces where id = w1) <> 2 then raise exception 'the number must be saved'; end if;
  if (select parallel_slots from public.booking_workspaces where id = w2) <> 1 then raise exception 'one business must never change another business''s number'; end if;
  perform pg_temp.as_user(o2);
  perform public.set_my_booking_parallel_slots(3);
  if (select parallel_slots from public.booking_workspaces where id = w1) <> 2 then raise exception 'the second business must not touch the first'; end if;

  stage := 'two places: the first time already confirmed in lane 1 is not yet full';
  perform pg_temp.as_user(null);
  if not pg_temp.listed('par-barbers-one', 'cut', d, (d + time '10:00') at time zone tz) then raise exception 'with 2 places and 1 taken the time must be free again'; end if;
  res := pg_temp.sub('par-barbers-one', 'cut', (d + time '10:00') at time zone tz);
  if (res->>'ok') is distinct from 'true' then raise exception 'a time with a free place must be accepted: %', res; end if;
  rb := pg_temp.rid(res);
  res := pg_temp.sub_hold('par-barbers-one', 'cut', (d + time '10:00') at time zone tz); rc := pg_temp.rid(res);
  perform pg_temp.age_all();
  perform pg_temp.as_user(o1);
  perform public.confirm_my_booking_request(rb);
  if pg_temp.lane_of(rb) = w1 or pg_temp.lane_of(rb) is null then raise exception 'the second person must land in a different place'; end if;
  if pg_temp.lane_of(rb) <> public.nxq_booking_lane(w1, 2) then raise exception 'the second place is lane 2'; end if;
  if not pg_temp.fails(format('select public.confirm_my_booking_request(%L)', rc), 'already taken') then raise exception 'a third confirmation with 2 places must be refused'; end if;
  perform pg_temp.as_user(null);
  if pg_temp.listed('par-barbers-one', 'cut', d, (d + time '10:00') at time zone tz) then raise exception 'when every place is taken the time must leave the free list'; end if;
  if not pg_temp.sub_fails('par-barbers-one', 'cut', (d + time '10:00') at time zone tz, 'That time is no longer available') then raise exception 'when every place is taken the form must refuse'; end if;
  if not pg_temp.listed('par-barbers-one', 'cut', d, (d + time '09:00') at time zone tz) then raise exception 'other times stay free'; end if;
  select count(*) into cnt from public.get_public_booking_busy('par-barbers-one', (d + time '00:00') at time zone tz, (d + time '23:59') at time zone tz);
  if cnt <> 1 then raise exception 'with 2 places both taken 10-11 the busy list has exactly one range, got %', cnt; end if;
  select busy_from, busy_until into busy from public.get_public_booking_busy('par-barbers-one', (d + time '00:00') at time zone tz, (d + time '23:59') at time zone tz);
  if busy.busy_from <> (d + time '10:00') at time zone tz or busy.busy_until <> (d + time '11:00') at time zone tz then raise exception 'the busy range must be 10:00 to 11:00, got % to %', busy.busy_from, busy.busy_until; end if;

  stage := 'cancelling frees the place for the next confirmation';
  perform pg_temp.as_user(o1);
  select id into appt_a from public.booking_confirmed_appointments where request_id = ra and status = 'confirmed';
  perform public.cancel_my_booking_appointment(appt_a);
  perform public.confirm_my_booking_request(rc);
  if pg_temp.lane_of(rc) <> w1 then raise exception 'the freed place (lane 1) must be reused'; end if;

  stage := 'overlapping times: the list shows only the range where every place is taken';
  perform pg_temp.as_user(null);
  res := pg_temp.sub('par-barbers-one', 'cut', (d2 + time '10:00') at time zone tz); ra := pg_temp.rid(res);
  res := pg_temp.sub('par-barbers-one', 'cut', (d2 + time '10:30') at time zone tz); rb := pg_temp.rid(res);
  res := pg_temp.sub_hold('par-barbers-one', 'cut', (d2 + time '10:00') at time zone tz); rc := pg_temp.rid(res);
  perform pg_temp.age_all();
  perform pg_temp.as_user(o1);
  perform public.confirm_my_booking_request(ra);
  perform public.confirm_my_booking_request(rb);
  if pg_temp.lane_of(ra) = pg_temp.lane_of(rb) then raise exception 'overlapping appointments must use different places'; end if;
  if not pg_temp.fails(format('select public.confirm_my_booking_request(%L)', rc), 'already taken') then raise exception '10:00 collides with both (10:00 to 11:00 and 10:30 to 11:30)'; end if;
  perform pg_temp.as_user(null);
  select busy_from, busy_until into busy from public.get_public_booking_busy('par-barbers-one', (d2 + time '00:00') at time zone tz, (d2 + time '23:59') at time zone tz);
  select count(*) into cnt from public.get_public_booking_busy('par-barbers-one', (d2 + time '00:00') at time zone tz, (d2 + time '23:59') at time zone tz);
  if cnt <> 1 or busy.busy_from <> (d2 + time '10:30') at time zone tz or busy.busy_until <> (d2 + time '11:00') at time zone tz then raise exception 'only 10:30 to 11:00 has both places taken, got % ranges, % to %', cnt, busy.busy_from, busy.busy_until; end if;
  if not pg_temp.listed('par-barbers-one', 'cut', d2, (d2 + time '11:00') at time zone tz) then raise exception '11:00 is free in lane 1 (the 10:00 one ended), so it must be listed'; end if;
  if pg_temp.listed('par-barbers-one', 'cut', d2, (d2 + time '10:00') at time zone tz) then raise exception '10:00 overlaps both places'; end if;

  stage := 'lowering the number is refused while a lane would disappear';
  perform pg_temp.as_user(o1);
  if not pg_temp.fails('select public.set_my_booking_parallel_slots(1)', 'Cancel or move them first') then raise exception 'lowering must be refused while an upcoming appointment sits in lane 2'; end if;
  if (select parallel_slots from public.booking_workspaces where id = w1) <> 2 then raise exception 'a refused change must not change the number'; end if;
  select id into appt_a from public.booking_confirmed_appointments where request_id = rb and status = 'confirmed';
  perform public.cancel_my_booking_appointment(appt_a);
  select id into appt_a from public.booking_confirmed_appointments where workspace_id = w1 and status = 'confirmed' and resource_id = public.nxq_booking_lane(w1, 2) and ends_at > now();
  if appt_a is not null then perform public.cancel_my_booking_appointment(appt_a); end if;
  perform public.set_my_booking_parallel_slots(1);
  if (select parallel_slots from public.booking_workspaces where id = w1) <> 1 then raise exception 'lowering must work once lane 2 is empty'; end if;

  stage := 'a named person keeps their own calendar';
  perform pg_temp.as_user(null);
  res := pg_temp.sub('par-barbers-one', 'cut', (d3 + time '10:00') at time zone tz); rd := pg_temp.rid(res);
  reset role;
  update public.booking_appointment_requests set staff_profile_id = staff_a where id = rd;
  perform pg_temp.as_user(o1);
  perform public.confirm_my_booking_request(rd, staff_a);
  if pg_temp.lane_of(rd) <> staff_a then raise exception 'a named person''s appointment stays on that person''s calendar'; end if;
  perform pg_temp.as_user(null);
  res := pg_temp.sub('par-barbers-one', 'cut', (d3 + time '10:00') at time zone tz);
  if (res->>'ok') is distinct from 'true' then raise exception 'a named person must not block the shared form: %', res; end if;

  stage := 'old rules still hold';
  if not pg_temp.sub_fails('par-barbers-one', 'cut', (d + time '15:00') at time zone tz, 'outside the business') then raise exception 'opening hours must still be enforced'; end if;
  if not pg_temp.sub_fails('par-barbers-one', 'cut', (d + time '10:03') at time zone tz, '5-minute mark') then raise exception 'five minute marks must still be enforced'; end if;
  if exists (select 1 from pg_proc p where p.proname in ('confirm_my_booking_request','get_public_booking_slots','get_public_booking_busy','submit_public_booking_request') and pg_get_functiondef(p.oid) not like '%parallel_slots%') then raise exception 'all four replaced functions must read parallel_slots'; end if;
exception when others then raise exception 'migration 315 test failed at [%]: %', stage, sqlerrm;
end $$;

select 'DRAFT_TEST_OK';
rollback;

-- Regression test for migration 316 (open requests count toward the number; cap raised to 200; promoted from draft 29). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
begin;
select set_config('request.jwt.claim.role', 'service_role', true);

insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
 ('ffffffff-0000-0000-0000-0000000029a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','pend-one@synthetic.invalid','',now(),'{}','{"business_name":"Pending Barbers One","product_family_slug":"business"}'),
 ('ffffffff-0000-0000-0000-0000000029a2','00000000-0000-0000-0000-000000000000','authenticated','authenticated','pend-two@synthetic.invalid','',now(),'{}','{"business_name":"Pending Barbers Two","product_family_slug":"business"}');
insert into public.projects(client_id, project_name) select c.id, 'Pending test site' from public.clients c where c.auth_user_id in ('ffffffff-0000-0000-0000-0000000029a1','ffffffff-0000-0000-0000-0000000029a2');
update public.clients set status = 'approved' where auth_user_id in ('ffffffff-0000-0000-0000-0000000029a1','ffffffff-0000-0000-0000-0000000029a2');
insert into public.client_products (client_id, product_family_slug, tier_key, status, source)
select c.id, 'booking', 'starter', 'active', 'owner' from public.clients c where c.auth_user_id in ('ffffffff-0000-0000-0000-0000000029a1','ffffffff-0000-0000-0000-0000000029a2')
on conflict (client_id, product_family_slug) do nothing;
insert into public.booking_workspaces(client_id, project_id, status, public_slug, public_enabled)
select c.id, p.id, 'ready', case c.auth_user_id when 'ffffffff-0000-0000-0000-0000000029a1' then 'pend-barbers-one' else 'pend-barbers-two' end, true
from public.clients c join public.projects p on p.client_id = c.id where c.auth_user_id in ('ffffffff-0000-0000-0000-0000000029a1','ffffffff-0000-0000-0000-0000000029a2');

create temp sequence pg_temp.seq29;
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
declare n bigint := nextval('pg_temp.seq29');
begin
  return public.submit_public_booking_request(slug, svc, s, 'Pat Visitor', 'visitor' || n || '@synthetic.invalid', null, null, 'k29-' || md5(n::text || random()::text), null);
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

do $$
declare
  o1 uuid := 'ffffffff-0000-0000-0000-0000000029a1';
  o2 uuid := 'ffffffff-0000-0000-0000-0000000029a2';
  tz text := 'America/Los_Angeles';
  w1 uuid; w2 uuid; c1 uuid; p1 uuid; c2 uuid; p2 uuid;
  d date := (now() at time zone 'America/Los_Angeles')::date + 10;
  d2 date := (now() at time zone 'America/Los_Angeles')::date + 11;
  d3 date := (now() at time zone 'America/Los_Angeles')::date + 12;
  stage text := 'start'; res jsonb; ra uuid; rb uuid; rc uuid;
begin
  select id, client_id, project_id into w1, c1, p1 from public.booking_workspaces where public_slug = 'pend-barbers-one';
  select id, client_id, project_id into w2, c2, p2 from public.booking_workspaces where public_slug = 'pend-barbers-two';
  if w1 is null or w2 is null then raise exception 'workspace fixtures missing'; end if;
  update public.booking_workspaces set timezone = tz, maximum_advance_days = 730, minimum_lead_minutes = 0 where id in (w1, w2);
  insert into public.booking_service_definitions(workspace_id, client_id, project_id, service_key, name, duration_minutes) values (w1, c1, p1, 'cut', 'Haircut', 60), (w2, c2, p2, 'cut', 'Haircut', 60);
  insert into public.booking_availability_rules(workspace_id, client_id, project_id, weekday, start_local, end_local) select w1, c1, p1, wd, time '09:00', time '14:00' from generate_series(0, 6) wd;
  insert into public.booking_availability_rules(workspace_id, client_id, project_id, weekday, start_local, end_local) select w2, c2, p2, wd, time '09:00', time '14:00' from generate_series(0, 6) wd;

  stage := 'the number can go past 20 and stops at 200';
  perform pg_temp.as_user(o1);
  perform public.set_my_booking_parallel_slots(150);
  if public.get_my_booking_parallel_slots() <> 150 then raise exception '150 must be accepted'; end if;
  perform public.set_my_booking_parallel_slots(200);
  if not pg_temp.fails('select public.set_my_booking_parallel_slots(201)', 'from 1 to 200') then raise exception '201 must be refused'; end if;
  if not pg_temp.fails('select public.set_my_booking_parallel_slots(0)', 'from 1 to 200') then raise exception '0 must be refused'; end if;
  perform public.set_my_booking_parallel_slots(2);
  if has_function_privilege('anon', 'public.nxq_booking_peak_load(uuid,timestamptz,timestamptz)', 'execute') or has_function_privilege('authenticated', 'public.nxq_booking_peak_load(uuid,timestamptz,timestamptz)', 'execute') then raise exception 'the load helper is server-side only'; end if;

  stage := 'two places: the third request for one hour is refused';
  perform pg_temp.as_user(null);
  res := pg_temp.sub('pend-barbers-one', 'cut', (d + time '10:00') at time zone tz); ra := pg_temp.rid(res);
  res := pg_temp.sub('pend-barbers-one', 'cut', (d + time '10:00') at time zone tz); rb := pg_temp.rid(res);
  if (res->>'ok') is distinct from 'true' then raise exception 'the second request must be accepted: %', res; end if;
  if pg_temp.listed('pend-barbers-one', 'cut', d, (d + time '10:00') at time zone tz) then raise exception 'two open requests fill two places: the time must leave the free list'; end if;
  if not pg_temp.sub_fails('pend-barbers-one', 'cut', (d + time '10:00') at time zone tz, 'no longer available') then raise exception 'a third request for the same hour must be refused'; end if;
  if not pg_temp.sub_fails('pend-barbers-one', 'cut', (d + time '10:30') at time zone tz, 'no longer available') then raise exception 'an overlapping half-hour start must also be refused'; end if;

  stage := 'a request that does not overlap is unaffected';
  if not pg_temp.listed('pend-barbers-one', 'cut', d, (d + time '11:00') at time zone tz) then raise exception 'the next hour must still be free'; end if;
  res := pg_temp.sub('pend-barbers-one', 'cut', (d + time '11:00') at time zone tz);
  if (res->>'ok') is distinct from 'true' then raise exception 'an adjacent hour must be accepted: %', res; end if;
  rc := pg_temp.rid(res);
  if not pg_temp.listed('pend-barbers-one', 'cut', d, (d + time '12:00') at time zone tz) then raise exception 'one open request at 11:00 must not hide 12:00'; end if;
  perform pg_temp.age_all();

  stage := 'declining frees the place at once';
  perform pg_temp.as_user(o1);
  perform public.update_my_booking_request(ra, 'declined');
  perform pg_temp.as_user(null);
  if not pg_temp.listed('pend-barbers-one', 'cut', d, (d + time '10:00') at time zone tz) then raise exception 'after a decline the time must be free again'; end if;
  res := pg_temp.sub('pend-barbers-one', 'cut', (d + time '10:00') at time zone tz);
  if (res->>'ok') is distinct from 'true' then raise exception 'a freed place must be accepted again: %', res; end if;
  perform pg_temp.age_all();

  stage := 'a confirmed request is counted once, not twice';
  perform pg_temp.as_user(o1);
  perform public.confirm_my_booking_request(rb);
  perform pg_temp.as_user(null);
  if (select count(*) from public.booking_confirmed_appointments where workspace_id = w1 and status = 'confirmed') <> 1 then raise exception 'one appointment expected'; end if;
  if pg_temp.listed('pend-barbers-one', 'cut', d, (d + time '10:00') at time zone tz) then raise exception 'one confirmed plus one open request fill two places'; end if;
  perform pg_temp.as_user(o1);
  perform public.update_my_booking_request((select id from public.booking_appointment_requests where workspace_id = w1 and status = 'requested' and id <> rb and requested_start_at = (d + time '10:00') at time zone tz limit 1), 'declined');
  perform pg_temp.as_user(null);
  if not pg_temp.listed('pend-barbers-one', 'cut', d, (d + time '10:00') at time zone tz) then raise exception 'one confirmed alone leaves one place free'; end if;

  stage := 'one place: an open request holds the time';
  perform pg_temp.as_user(null);
  res := pg_temp.sub('pend-barbers-two', 'cut', (d2 + time '10:00') at time zone tz);
  if (res->>'ok') is distinct from 'true' then raise exception 'the first request must be accepted: %', res; end if;
  if pg_temp.listed('pend-barbers-two', 'cut', d2, (d2 + time '10:00') at time zone tz) then raise exception 'with one place an open request must hold the time'; end if;
  if not pg_temp.sub_fails('pend-barbers-two', 'cut', (d2 + time '10:00') at time zone tz, 'no longer available') then raise exception 'with one place a second request for the same time must be refused'; end if;

  stage := 'two adjacent requests are never counted as two at once';
  perform pg_temp.as_user(null);
  res := pg_temp.sub('pend-barbers-one', 'cut', (d3 + time '10:00') at time zone tz);
  res := pg_temp.sub('pend-barbers-one', 'cut', (d3 + time '11:00') at time zone tz);
  res := pg_temp.sub('pend-barbers-one', 'cut', (d3 + time '10:30') at time zone tz);
  if (res->>'ok') is distinct from 'true' then raise exception '10:00 and 11:00 never overlap each other, so 10:30 has a free place: %', res; end if;
  if not pg_temp.listed('pend-barbers-one', 'cut', d3, (d3 + time '12:00') at time zone tz) then raise exception '12:00 only touches the 11:00 request and must stay free'; end if;
  perform pg_temp.age_all();

  stage := 'cancelling a confirmed appointment frees the time (the request does not become an open hold)';
  perform pg_temp.as_user(null);
  res := pg_temp.sub('pend-barbers-two', 'cut', (d3 + time '13:00') at time zone tz); rc := pg_temp.rid(res);
  perform pg_temp.as_user(o2);
  res := public.confirm_my_booking_request(rc);
  perform pg_temp.as_user(null);
  if pg_temp.listed('pend-barbers-two', 'cut', d3, (d3 + time '13:00') at time zone tz) then raise exception 'a confirmed time must leave the free list'; end if;
  perform pg_temp.as_user(o2);
  perform public.cancel_my_booking_appointment((res->>'appointment_id')::uuid);
  perform pg_temp.as_user(null);
  if not pg_temp.listed('pend-barbers-two', 'cut', d3, (d3 + time '13:00') at time zone tz) then raise exception 'after cancelling the appointment the time must be free again, even though the request is still New'; end if;

  stage := 'lowering the number is still refused while a confirmed appointment would be removed';
  perform pg_temp.as_user(null);
  res := pg_temp.sub('pend-barbers-one', 'cut', (d3 + time '09:00') at time zone tz); ra := pg_temp.rid(res);
  res := pg_temp.sub('pend-barbers-one', 'cut', (d3 + time '09:00') at time zone tz); rb := pg_temp.rid(res);
  perform pg_temp.as_user(o1);
  perform public.confirm_my_booking_request(ra);
  perform public.confirm_my_booking_request(rb);
  if (select parallel_slots from public.booking_workspaces where id = w1) <> 2 then raise exception 'the number should still be 2 here'; end if;
  if not pg_temp.fails('select public.set_my_booking_parallel_slots(1)', 'Cancel or move them first') then raise exception 'lowering must be refused while an upcoming appointment sits in the place being removed'; end if;
  if (select parallel_slots from public.booking_workspaces where id = w1) <> 2 then raise exception 'a refused change must not change the number'; end if;
  perform public.set_my_booking_parallel_slots(3);

  stage := 'functions are still granted correctly';
  if not has_function_privilege('anon', 'public.submit_public_booking_request(text,text,timestamptz,text,text,text,text,text,text)', 'execute') then raise exception 'visitors must still send requests'; end if;
  if not has_function_privilege('anon', 'public.get_public_booking_slots(text,text,date,date)', 'execute') then raise exception 'visitors must still read the free times'; end if;
exception when others then raise exception 'migration 316 test failed at [%]: %', stage, sqlerrm;
end $$;

select 'DRAFT_TEST_OK';
rollback;

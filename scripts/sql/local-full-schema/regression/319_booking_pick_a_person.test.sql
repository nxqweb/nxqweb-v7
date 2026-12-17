-- Regression test for migration 319 (a visitor picks a person; promoted from draft 32). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
begin;
select set_config('request.jwt.claim.role', 'service_role', true);

insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
 ('ffffffff-0000-0000-0000-0000000032a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','pick-one@synthetic.invalid','',now(),'{}','{"business_name":"Pick Barbers One","product_family_slug":"business"}'),
 ('ffffffff-0000-0000-0000-0000000032a2','00000000-0000-0000-0000-000000000000','authenticated','authenticated','pick-two@synthetic.invalid','',now(),'{}','{"business_name":"Pick Barbers Two","product_family_slug":"business"}');
insert into public.projects(client_id, project_name) select c.id, 'Pick test site' from public.clients c where c.auth_user_id in ('ffffffff-0000-0000-0000-0000000032a1','ffffffff-0000-0000-0000-0000000032a2');
update public.clients set status = 'approved' where auth_user_id in ('ffffffff-0000-0000-0000-0000000032a1','ffffffff-0000-0000-0000-0000000032a2');
insert into public.client_products (client_id, product_family_slug, tier_key, status, source)
select c.id, 'booking', 'starter', 'active', 'owner' from public.clients c where c.auth_user_id in ('ffffffff-0000-0000-0000-0000000032a1','ffffffff-0000-0000-0000-0000000032a2')
on conflict (client_id, product_family_slug) do nothing;
insert into public.booking_workspaces(client_id, project_id, status, public_slug, public_enabled)
select c.id, p.id, 'ready', case c.auth_user_id when 'ffffffff-0000-0000-0000-0000000032a1' then 'pick-barbers-one' else 'pick-barbers-two' end, true
from public.clients c join public.projects p on p.client_id = c.id where c.auth_user_id in ('ffffffff-0000-0000-0000-0000000032a1','ffffffff-0000-0000-0000-0000000032a2');

create temp sequence pg_temp.seq32;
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
create or replace function pg_temp.subp(slug text, s timestamptz, who text, key text default null) returns jsonb language plpgsql as $f$
declare n bigint := nextval('pg_temp.seq32');
begin
  return public.submit_public_booking_request_for_person(slug, 'cut', s, who, 'Pat Visitor', 'visitor' || n || '@synthetic.invalid', null, null, coalesce(key, 'k32-' || md5(n::text || random()::text)), null);
end $f$;
create or replace function pg_temp.suba(slug text, s timestamptz) returns jsonb language plpgsql as $f$
declare n bigint := nextval('pg_temp.seq32');
begin
  return public.submit_public_booking_request(slug, 'cut', s, 'Any Visitor', 'any' || n || '@synthetic.invalid', null, null, 'a32-' || md5(n::text || random()::text), null);
end $f$;
create or replace function pg_temp.pl(slug text, d date, t timestamptz, who text) returns boolean language sql as $f$
  select exists (select 1 from public.get_public_booking_slots_for_person(slug, 'cut', d, d, who) where slot_start = t)
$f$;
create or replace function pg_temp.al(slug text, d date, t timestamptz) returns boolean language sql as $f$
  select exists (select 1 from public.get_public_booking_slots(slug, 'cut', d, d) where slot_start = t)
$f$;

do $$
declare
  o1 uuid := 'ffffffff-0000-0000-0000-0000000032a1';
  tz text := 'America/Los_Angeles';
  w1 uuid; w2 uuid; c1 uuid; p1 uuid; c2 uuid; p2 uuid; maria uuid; tony uuid; zed uuid;
  d date := (now() at time zone 'America/Los_Angeles')::date + 10;
  stage text := 'start'; res jsonb; code text; rid uuid; res2 jsonb; t10 timestamptz; t11 timestamptz; staff_on_row uuid;
begin
  select id, client_id, project_id into w1, c1, p1 from public.booking_workspaces where public_slug = 'pick-barbers-one';
  select id, client_id, project_id into w2, c2, p2 from public.booking_workspaces where public_slug = 'pick-barbers-two';
  update public.booking_workspaces set timezone = tz, maximum_advance_days = 730, minimum_lead_minutes = 0, parallel_slots = 2 where id in (w1, w2);
  insert into public.booking_service_definitions(workspace_id, client_id, project_id, service_key, name, duration_minutes) values (w1, c1, p1, 'cut', 'Haircut', 60), (w2, c2, p2, 'cut', 'Haircut', 60);
  insert into public.booking_availability_rules(workspace_id, client_id, project_id, weekday, start_local, end_local) select w1, c1, p1, wd, time '09:00', time '14:00' from generate_series(0, 6) wd;
  insert into public.booking_availability_rules(workspace_id, client_id, project_id, weekday, start_local, end_local) select w2, c2, p2, wd, time '09:00', time '14:00' from generate_series(0, 6) wd;
  insert into public.booking_staff_profiles(workspace_id, client_id, project_id, staff_key, display_name) values (w1, c1, p1, 'maria', 'Maria') returning id into maria;
  insert into public.booking_staff_profiles(workspace_id, client_id, project_id, staff_key, display_name) values (w1, c1, p1, 'tony', 'Tony') returning id into tony;
  insert into public.booking_staff_profiles(workspace_id, client_id, project_id, staff_key, display_name, status) values (w1, c1, p1, 'zed', 'Zed', 'inactive') returning id into zed;
  insert into public.booking_staff_profiles(workspace_id, client_id, project_id, staff_key, display_name) values (w2, c2, p2, 'olga', 'Olga');
  t10 := (d + time '10:00') at time zone tz; t11 := (d + time '11:00') at time zone tz;

  stage := 'grants';
  if not has_function_privilege('anon', 'public.get_public_booking_slots_for_person(text,text,date,date,text)', 'execute') or not has_function_privilege('anon', 'public.submit_public_booking_request_for_person(text,text,timestamptz,text,text,text,text,text,text,text)', 'execute') then raise exception 'anon must reach both'; end if;
  if has_function_privilege('anon', 'public.nxq_booking_person_busy(uuid,uuid,timestamptz,timestamptz)', 'execute') or has_function_privilege('authenticated', 'public.nxq_booking_person_busy(uuid,uuid,timestamptz,timestamptz)', 'execute') then raise exception 'the busy helper must be server-only'; end if;

  stage := 'everyone sees the same free times at first';
  perform pg_temp.as_user(null);
  if not pg_temp.pl('pick-barbers-one', d, t10, 'maria') or not pg_temp.pl('pick-barbers-one', d, t10, 'TONY') then raise exception 'both people free at 10:00'; end if;
  if (select count(*) from public.get_public_booking_slots_for_person('pick-barbers-one', 'cut', d, d, 'maria')) <> (select count(*) from public.get_public_booking_slots('pick-barbers-one', 'cut', d, d)) then raise exception 'person list should equal the shared list when nothing is booked'; end if;

  stage := 'unknown, paused, other-business and blank people get no times';
  if pg_temp.pl('pick-barbers-one', d, t10, 'zed') then raise exception 'paused person listed'; end if;
  if pg_temp.pl('pick-barbers-one', d, t10, 'nobody') then raise exception 'unknown person listed'; end if;
  if pg_temp.pl('pick-barbers-one', d, t10, 'olga') then raise exception 'other business person listed'; end if;
  if pg_temp.pl('pick-barbers-one', d, t10, '') or pg_temp.pl('pick-barbers-one', d, t10, null) then raise exception 'blank person listed'; end if;

  stage := 'asking for Maria hides 10:00 for Maria only';
  res := pg_temp.subp('pick-barbers-one', t10, 'maria');
  if (res->>'ok') is distinct from 'true' then raise exception 'request for Maria: %', res; end if;
  code := res->>'request_code';
  select id, staff_profile_id into rid, staff_on_row from public.booking_appointment_requests where request_code = code;
  if staff_on_row is distinct from maria then raise exception 'the request must record Maria, got %', staff_on_row; end if;
  if pg_temp.pl('pick-barbers-one', d, t10, 'maria') then raise exception 'Maria is taken at 10:00'; end if;
  if not pg_temp.pl('pick-barbers-one', d, t10, 'tony') then raise exception 'Tony must still be free at 10:00'; end if;
  if not pg_temp.al('pick-barbers-one', d, t10) then raise exception 'with two places, anyone still sees 10:00'; end if;
  if pg_temp.pl('pick-barbers-one', d, (d + time '10:30') at time zone tz, 'maria') then raise exception 'overlapping half hour hidden for Maria'; end if;
  if not pg_temp.pl('pick-barbers-one', d, t11, 'maria') then raise exception 'Maria is free at 11:00 (back to back)'; end if;

  stage := 'a second request for Maria at 10:00 is refused with the friendly sentence; Tony is accepted';
  if not pg_temp.fails(format('select pg_temp.subp(%L, %L, %L)', 'pick-barbers-one', t10, 'maria'), 'no longer available') then raise exception 'double-booked Maria'; end if;
  res2 := pg_temp.subp('pick-barbers-one', t10, 'tony');
  if (res2->>'ok') is distinct from 'true' then raise exception 'Tony request: %', res2; end if;

  stage := 'the shared number still caps the total (two places, both used)';
  if not pg_temp.fails(format('select pg_temp.suba(%L, %L)', 'pick-barbers-one', t10), 'no longer available') then raise exception 'third request at 10:00 must be refused by the shared number'; end if;
  if pg_temp.al('pick-barbers-one', d, t10) then raise exception 'anyone no longer sees 10:00'; end if;

  stage := 'a retry with the same key is not refused because of itself';
  res := public.submit_public_booking_request_for_person('pick-barbers-one', 'cut', t11, 'maria', 'Pat Retry', 'retry@synthetic.invalid', null, null, 'retry-key-32-abcdefghij', null);
  res2 := public.submit_public_booking_request_for_person('pick-barbers-one', 'cut', t11, 'maria', 'Pat Retry', 'retry@synthetic.invalid', null, null, 'retry-key-32-abcdefghij', null);
  if res->>'request_code' is distinct from res2->>'request_code' then raise exception 'retry must return the same code'; end if;

  stage := 'refusals for bad person, bad service, closed page';
  if not pg_temp.fails(format('select pg_temp.subp(%L, %L, %L)', 'pick-barbers-one', t10, 'zed'), 'not available') then raise exception 'paused person accepted'; end if;
  if not pg_temp.fails(format('select pg_temp.subp(%L, %L, %L)', 'pick-barbers-one', t10, 'olga'), 'not available') then raise exception 'other business person accepted'; end if;
  if not pg_temp.fails(format('select pg_temp.subp(%L, %L, %L)', 'no-such-shop', t10, 'maria'), 'not available') then raise exception 'unknown shop accepted'; end if;
  if not pg_temp.fails(format('select public.submit_public_booking_request_for_person(%L,%L,%L,%L,%L,%L,null,null,%L,null)', 'pick-barbers-one', 'nope', t11, 'maria', 'Pat', 'p@synthetic.invalid', 'k32-bad-service-key-123456'), 'listed services') then raise exception 'bad service accepted'; end if;

  stage := 'confirming books that person; the person stays blocked, anyone is not';
  perform pg_temp.as_user(o1);
  perform public.confirm_my_booking_request(rid);
  perform pg_temp.as_user(null);
  if not exists (select 1 from public.booking_confirmed_appointments where request_id = rid and status = 'confirmed' and resource_id = maria) then raise exception 'the appointment must sit on Maria''s calendar'; end if;
  if pg_temp.pl('pick-barbers-one', d, t10, 'maria') then raise exception 'Maria is still blocked after confirm'; end if;

  stage := 'declining frees Maria again';
  perform pg_temp.as_user(o1);
  perform public.update_my_booking_request(rid, 'declined');
  perform pg_temp.as_user(null);
  if not pg_temp.pl('pick-barbers-one', d, t10, 'maria') then raise exception 'Maria must be free after the decline'; end if;

  stage := 'cancelling a confirmed appointment frees the person (the request itself stays as it was)';
  res := pg_temp.subp('pick-barbers-one', t10, 'maria');
  select id into rid from public.booking_appointment_requests where request_code = res->>'request_code';
  perform pg_temp.as_user(o1);
  perform public.confirm_my_booking_request(rid);
  perform public.cancel_my_booking_appointment((select id from public.booking_confirmed_appointments where request_id = rid and status = 'confirmed'));
  perform pg_temp.as_user(null);
  if not pg_temp.pl('pick-barbers-one', d, t10, 'maria') then raise exception 'Maria must be free after the appointment is cancelled'; end if;

  stage := 'the honeypot still looks like success and stores nothing';
  res := public.submit_public_booking_request_for_person('pick-barbers-one', 'cut', t11, 'tony', 'Bot', 'bot@synthetic.invalid', null, null, 'k32-honeypot-key-1', 'http://spam');
  if res->>'request_code' is distinct from 'BOOK-RECEIVED' then raise exception 'honeypot answer: %', res; end if;
  if exists (select 1 from public.booking_appointment_requests where idempotency_key = 'k32-honeypot-key-1') then raise exception 'honeypot stored a request'; end if;
exception when others then
  raise exception 'migration 319 test failed at stage "%": %', stage, sqlerrm;
end $$;

rollback;
select 'DRAFT_TEST_OK';

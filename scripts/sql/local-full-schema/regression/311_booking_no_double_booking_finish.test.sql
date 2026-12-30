-- Regression test for migration 311 (the request form refuses a taken time; declining or cancelling a request frees its time). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
begin;
select set_config('request.jwt.claim.role', 'service_role', true);

insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
 ('ffffffff-0000-0000-0000-0000000024a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','fin-one@synthetic.invalid','',now(),'{}','{"business_name":"Finish Salon One","product_family_slug":"business"}'),
 ('ffffffff-0000-0000-0000-0000000024a2','00000000-0000-0000-0000-000000000000','authenticated','authenticated','fin-two@synthetic.invalid','',now(),'{}','{"business_name":"Finish Salon Two","product_family_slug":"business"}');
insert into public.projects(client_id, project_name) select c.id, 'Finish test site' from public.clients c where c.auth_user_id in ('ffffffff-0000-0000-0000-0000000024a1','ffffffff-0000-0000-0000-0000000024a2');
update public.clients set status = 'approved' where auth_user_id in ('ffffffff-0000-0000-0000-0000000024a1','ffffffff-0000-0000-0000-0000000024a2');
-- Since migration 312 a business needs the Booking product to use booking (decisions G1, G2). Every business in this test is a booking client.
insert into public.client_products (client_id, product_family_slug, tier_key, status, source)
select c.id, 'booking', 'starter', 'active', 'owner' from public.clients c where c.auth_user_id in ('ffffffff-0000-0000-0000-0000000024a1','ffffffff-0000-0000-0000-0000000024a2')
on conflict (client_id, product_family_slug) do nothing;
insert into public.booking_workspaces(client_id, project_id, status, public_slug, public_enabled)
select c.id, p.id, 'ready', case c.auth_user_id when 'ffffffff-0000-0000-0000-0000000024a1' then 'fin-salon-one' else 'fin-salon-two' end, true
from public.clients c join public.projects p on p.client_id = c.id where c.auth_user_id in ('ffffffff-0000-0000-0000-0000000024a1','ffffffff-0000-0000-0000-0000000024a2');

create temp sequence pg_temp.seq24;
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
-- a visitor's request through the real public function (unique email and key every time, so the per-person brakes never fire)
create or replace function pg_temp.sub(slug text, svc text, s timestamptz, key text default null) returns jsonb language plpgsql as $f$
declare n bigint := nextval('pg_temp.seq24');
begin
  return public.submit_public_booking_request(slug, svc, s, 'Pat Visitor', 'visitor' || n || '@synthetic.invalid', null, null, coalesce(key, 'k24-' || md5(n::text || random()::text)), null);
end $f$;
create or replace function pg_temp.rid(res jsonb) returns uuid language sql as $f$ select id from public.booking_appointment_requests where request_code = res->>'request_code' $f$;
-- the hourly brake counts recent requests; age them so a long test never trips it
create or replace function pg_temp.age_all() returns void language sql as $f$ update public.booking_appointment_requests set created_at = now() - interval '3 days' $f$;
create or replace function pg_temp.sub_fails(slug text, svc text, s timestamptz, expected text) returns boolean language sql as $f$
  select pg_temp.fails(format('select pg_temp.sub(%L,%L,%L)', slug, svc, s), expected)
$f$;
create or replace function pg_temp.appt_status(rid uuid) returns text language sql as $f$ select status from public.booking_confirmed_appointments where request_id = rid $f$;

do $$
declare
  o1 uuid := 'ffffffff-0000-0000-0000-0000000024a1';
  o2 uuid := 'ffffffff-0000-0000-0000-0000000024a2';
  tz text := 'America/Los_Angeles';
  w1 uuid; w2 uuid; c1 uuid; p1 uuid; c2 uuid; p2 uuid; staff_a uuid;
  d date := (now() at time zone 'America/Los_Angeles')::date + 10;
  d2 date := (now() at time zone 'America/Los_Angeles')::date + 11;
  d3 date := (now() at time zone 'America/Los_Angeles')::date + 12;
  d4 date := (now() at time zone 'America/Los_Angeles')::date + 13;
  stage text := 'start'; res jsonb; r uuid; r2 uuid; r3 uuid; n integer; k text; code1 text; slot record; first_slot timestamptz; last_slot timestamptz; appt uuid;
begin
  select id, client_id, project_id into w1, c1, p1 from public.booking_workspaces where public_slug = 'fin-salon-one';
  select id, client_id, project_id into w2, c2, p2 from public.booking_workspaces where public_slug = 'fin-salon-two';
  if w1 is null or w2 is null then raise exception 'workspace fixtures missing'; end if;
  update public.booking_workspaces set timezone = tz, maximum_advance_days = 730, minimum_lead_minutes = 0 where id in (w1, w2);
  insert into public.booking_service_definitions(workspace_id, client_id, project_id, service_key, name, duration_minutes) values (w1, c1, p1, 'cut', 'Haircut', 60), (w2, c2, p2, 'cut', 'Haircut', 60);
  insert into public.booking_service_definitions(workspace_id, client_id, project_id, service_key, name, duration_minutes, buffer_before_minutes, buffer_after_minutes) values (w1, c1, p1, 'colour', 'Colour', 60, 15, 30);
  insert into public.booking_staff_profiles(workspace_id, client_id, project_id, staff_key, display_name) values (w1, c1, p1, 'ana', 'Ana') returning id into staff_a;
  insert into public.booking_availability_rules(workspace_id, client_id, project_id, weekday, start_local, end_local) select w1, c1, p1, wd, time '09:00', time '14:00' from generate_series(0, 6) wd;
  insert into public.booking_availability_rules(workspace_id, client_id, project_id, weekday, start_local, end_local) select w2, c2, p2, wd, time '09:00', time '14:00' from generate_series(0, 6) wd;

  stage := 'privileges are unchanged: visitors submit, only signed-in cl';
  -- ---- privileges are unchanged: visitors submit, only signed-in clients manage
  if not has_function_privilege('anon', 'public.submit_public_booking_request(text,text,timestamptz,text,text,text,text,text,text)', 'execute') then raise exception 'visitors must still be able to submit'; end if;
  if has_function_privilege('anon', 'public.update_my_booking_request(uuid,text,text)', 'execute') then raise exception 'visitors must not manage requests'; end if;
  if not has_function_privilege('authenticated', 'public.update_my_booking_request(uuid,text,text)', 'execute') then raise exception 'clients must still manage requests'; end if;

  stage := 'an open day takes requests as before';
  -- ---- an open day takes requests as before
  perform pg_temp.as_user(null);
  res := pg_temp.sub('fin-salon-one', 'cut', (d + time '10:00') at time zone tz);
  if (res->>'ok') is distinct from 'true' then raise exception 'an open time must be accepted: %', res; end if;
  r := pg_temp.rid(res);

  stage := 'the same form sent again after its time got confirmed still ';
  -- ---- the same form sent again after its time got confirmed still answers with the first result (no new refusal)
  k := 'k24-repeat-' || md5('repeat');
  res := pg_temp.sub('fin-salon-one', 'cut', (d + time '12:00') at time zone tz, k);
  code1 := res->>'request_code';
  r2 := pg_temp.rid(res);
  perform pg_temp.as_user(o1);
  perform public.confirm_my_booking_request(r2);
  perform pg_temp.as_user(null);
  res := public.submit_public_booking_request('fin-salon-one', 'cut', (d + time '12:00') at time zone tz, 'Pat Visitor', 'visitor' || currval('pg_temp.seq24') || '@synthetic.invalid', null, null, k, null);
  if (res->>'ok') is distinct from 'true' or res->>'request_code' is distinct from code1 then raise exception 'a repeated send must return the first answer, got %', res; end if;

  stage := 'confirm the 10:00 request (shared calendar, 10:00-11:00)';
  -- ---- confirm the 10:00 request (shared calendar, 10:00-11:00)
  perform pg_temp.as_user(o1);
  res := public.confirm_my_booking_request(r);
  if (res->>'ok') is distinct from 'true' then raise exception 'confirm failed: %', res; end if;
  perform pg_temp.as_user(null);

  stage := 'G1: the form refuses a taken time';
  -- ---- G1: the form refuses a taken time
  if not pg_temp.sub_fails('fin-salon-one', 'cut', (d + time '10:00') at time zone tz, 'That time is no longer available') then raise exception 'the exact same time must be refused'; end if;
  if not pg_temp.sub_fails('fin-salon-one', 'cut', (d + time '10:55') at time zone tz, 'That time is no longer available') then raise exception 'a five minute overlap at the end must be refused'; end if;
  if not pg_temp.sub_fails('fin-salon-one', 'cut', (d + time '09:05') at time zone tz, 'That time is no longer available') then raise exception 'a five minute overlap at the start must be refused'; end if;
  if not pg_temp.sub_fails('fin-salon-one', 'cut', (d + time '10:30') at time zone tz, 'That time is no longer available') then raise exception 'a time inside the booked hour must be refused'; end if;
  res := pg_temp.sub('fin-salon-one', 'cut', (d + time '11:00') at time zone tz);
  if (res->>'ok') is distinct from 'true' then raise exception 'back to back after the booking must be accepted: %', res; end if;
  res := pg_temp.sub('fin-salon-one', 'cut', (d + time '09:00') at time zone tz);
  if (res->>'ok') is distinct from 'true' then raise exception 'back to back before the booking must be accepted: %', res; end if;
  res := pg_temp.sub('fin-salon-one', 'cut', (d2 + time '10:00') at time zone tz);
  if (res->>'ok') is distinct from 'true' then raise exception 'the same time on another day must be accepted: %', res; end if;
  res := pg_temp.sub('fin-salon-two', 'cut', (d + time '10:00') at time zone tz);
  if (res->>'ok') is distinct from 'true' then raise exception 'another business must be unaffected: %', res; end if;
  -- a refused request stores nothing
  reset role;
  select count(*) into n from public.booking_appointment_requests where workspace_id = w1 and requested_start_at = (d + time '10:30') at time zone tz; if n <> 0 then raise exception 'a refused request must not be stored'; end if;
  perform pg_temp.age_all();
  -- migration 316: an open request now holds its time, so the earlier open requests are declined here before the buffer checks below start from a clean calendar (the buffer rules themselves are unchanged).
  update public.booking_appointment_requests set status = 'declined' where workspace_id = w1 and status = 'requested' and not exists (select 1 from public.booking_confirmed_appointments a where a.request_id = booking_appointment_requests.id);

  stage := 'G1: buffers count. A ''colour'' service blocks 15 minutes be';
  -- ---- G1: buffers count. A 'colour' service blocks 15 minutes before and 30 after
  perform pg_temp.as_user(o1);
  res := pg_temp.sub('fin-salon-one', 'colour', (d2 + time '12:00') at time zone tz);
  perform public.confirm_my_booking_request(pg_temp.rid(res));
  perform pg_temp.as_user(null);
  if not pg_temp.sub_fails('fin-salon-one', 'cut', (d2 + time '11:00') at time zone tz, 'That time is no longer available') then raise exception 'the 15 minutes before a colour must be blocked (11:00-12:00 collides with 11:45)'; end if;
  res := pg_temp.sub('fin-salon-one', 'cut', (d2 + time '10:45') at time zone tz);
  if (res->>'ok') is distinct from 'true' then raise exception 'ending exactly where the buffer starts must be accepted: %', res; end if;
  if not pg_temp.sub_fails('fin-salon-one', 'cut', (d2 + time '13:00') at time zone tz, 'That time is no longer available') then raise exception 'the 30 minutes after a colour must be blocked (13:00 starts inside 13:30 end)'; end if;
  if not pg_temp.sub_fails('fin-salon-one', 'colour', (d2 + time '10:45') at time zone tz, 'That time is no longer available') then raise exception 'a colour whose own buffer reaches the booking must be refused'; end if;

  stage := 'G1: a named person''s appointment does not block the shared ';
  -- ---- G1: the REQUESTED service's own before-buffer counts too (a colour needs 15 minutes free before it)
  stage := 'the requested services own before-buffer counts';
  perform pg_temp.as_user(null);
  res := pg_temp.sub('fin-salon-one', 'cut', (d4 + time '10:00') at time zone tz);
  perform pg_temp.as_user(o1);
  perform public.confirm_my_booking_request(pg_temp.rid(res));
  perform pg_temp.as_user(null);
  if not pg_temp.sub_fails('fin-salon-one', 'colour', (d4 + time '11:05') at time zone tz, 'That time is no longer available') then raise exception 'a colour starting 5 minutes after a booking ends needs its 15 minute lead-in, so it must be refused'; end if;
  res := pg_temp.sub('fin-salon-one', 'colour', (d4 + time '11:15') at time zone tz);
  if (res->>'ok') is distinct from 'true' then raise exception 'a colour whose lead-in ends exactly where the booking ends must be accepted: %', res; end if;
  perform pg_temp.age_all();

  -- ---- G1: a named person's appointment does not block the shared calendar (the public form has no person picker)
  perform pg_temp.as_user(null);
  res := pg_temp.sub('fin-salon-one', 'cut', (d3 + time '10:00') at time zone tz);
  r3 := pg_temp.rid(res);
  reset role;
  update public.booking_appointment_requests set staff_profile_id = staff_a where id = r3;
  perform pg_temp.as_user(o1);
  perform public.confirm_my_booking_request(r3, staff_a);
  perform pg_temp.as_user(null);
  res := pg_temp.sub('fin-salon-one', 'cut', (d3 + time '10:00') at time zone tz);
  if (res->>'ok') is distinct from 'true' then raise exception 'a named person''s appointment must not block the shared form: %', res; end if;
  perform pg_temp.age_all();

  stage := 'G1 and the free-times list agree: every listed time is accep';
  -- ---- G1 and the free-times list agree: every listed time is accepted by the form (first, last and a middle one)
  perform pg_temp.as_user(null);
  select min(slot_start), max(slot_start) into first_slot, last_slot from public.get_public_booking_slots('fin-salon-one', 'cut', d, d);
  if first_slot is null then raise exception 'the free list must not be empty on this day'; end if;
  foreach k in array array['first', 'last', 'middle'] loop
    select slot_start into slot from public.get_public_booking_slots('fin-salon-one', 'cut', d, d) order by slot_start offset (case k when 'first' then 0 when 'last' then (select count(*) - 1 from public.get_public_booking_slots('fin-salon-one', 'cut', d, d)) else (select count(*) / 2 from public.get_public_booking_slots('fin-salon-one', 'cut', d, d)) end) limit 1; -- migration 316: the middle time is taken from the CURRENT list, far from the two already requested (an open request holds its time)
    res := pg_temp.sub('fin-salon-one', 'cut', slot.slot_start);
    if (res->>'ok') is distinct from 'true' then raise exception 'a listed time (%) must be accepted: %', k, res; end if;
  end loop;
  perform pg_temp.age_all();

  stage := 'old rules still hold';
  -- ---- old rules still hold
  if not pg_temp.sub_fails('fin-salon-one', 'cut', (d + time '15:00') at time zone tz, 'outside the business') then raise exception 'opening hours must still be enforced'; end if;
  if not pg_temp.sub_fails('fin-salon-one', 'cut', (d + time '10:03') at time zone tz, '5-minute mark') then raise exception 'five minute marks must still be enforced'; end if;
  if not pg_temp.sub_fails('fin-salon-one', 'nope', (d + time '10:00') at time zone tz, 'choose one of the listed services') then raise exception 'unknown services must still be refused'; end if;
  res := public.submit_public_booking_request('fin-salon-one', 'cut', (d + time '10:00') at time zone tz, 'Bot', 'bot@synthetic.invalid', null, null, 'k24-honeypot-' || md5('h'), 'http://spam');
  if (res->>'ok') is distinct from 'true' then raise exception 'the hidden field must still give bots a fake success'; end if;
  reset role;
  if exists (select 1 from public.booking_appointment_requests where contact_email = 'bot@synthetic.invalid') then raise exception 'the hidden field must store nothing'; end if;

  stage := 'G3: declining a confirmed request frees its time';
  -- ---- G3: declining a confirmed request frees its time
  reset role;
  perform pg_temp.as_user(null);
  res := pg_temp.sub('fin-salon-one', 'cut', (d3 + time '12:00') at time zone tz);
  r := pg_temp.rid(res);
  perform pg_temp.as_user(o1);
  perform public.confirm_my_booking_request(r);
  if pg_temp.appt_status(r) <> 'confirmed' then raise exception 'confirm must create a confirmed appointment'; end if;
  perform pg_temp.as_user(null);
  if not pg_temp.sub_fails('fin-salon-one', 'cut', (d3 + time '12:00') at time zone tz, 'That time is no longer available') then raise exception 'precondition: the time is taken'; end if;
  perform pg_temp.as_user(o1);
  res := public.update_my_booking_request(r, 'declined', 'sorry');
  if (res->>'ok') is distinct from 'true' then raise exception 'decline failed: %', res; end if;
  if pg_temp.appt_status(r) <> 'cancelled' then raise exception 'declining must cancel the appointment, status is %', pg_temp.appt_status(r); end if;
  if (select cancelled_at from public.booking_confirmed_appointments where request_id = r) is null then raise exception 'the cancel time must be set'; end if;
  perform pg_temp.as_user(null);
  res := pg_temp.sub('fin-salon-one', 'cut', (d3 + time '12:00') at time zone tz);
  if (res->>'ok') is distinct from 'true' then raise exception 'after declining, the time must be free again: %', res; end if;
  if (select status from public.booking_appointment_requests where id = r) <> 'declined' then raise exception 'the request itself must read declined'; end if;

  stage := 'G3: cancelling a confirmed request does the same, with the n';
  -- ---- G3: cancelling a confirmed request does the same, with the note kept
  perform pg_temp.age_all();
  res := pg_temp.sub('fin-salon-one', 'cut', (d3 + time '13:00') at time zone tz);
  r := pg_temp.rid(res);
  perform pg_temp.as_user(o1);
  perform public.confirm_my_booking_request(r);
  perform public.update_my_booking_request(r, 'cancelled');
  if pg_temp.appt_status(r) <> 'cancelled' then raise exception 'cancelling must cancel the appointment'; end if;

  stage := 'G3: moving a request to new or in progress never confirms or';
  -- ---- G3: moving a request to new or in progress never confirms or cancels anything
  perform pg_temp.as_user(null);
  res := pg_temp.sub('fin-salon-one', 'cut', (d3 + time '09:00') at time zone tz);
  r := pg_temp.rid(res);
  perform pg_temp.as_user(o1);
  perform public.update_my_booking_request(r, 'needs_review');
  if exists (select 1 from public.booking_confirmed_appointments where request_id = r) then raise exception 'in progress must never create an appointment'; end if;
  perform public.confirm_my_booking_request(r);
  perform public.update_my_booking_request(r, 'needs_review');
  if pg_temp.appt_status(r) <> 'confirmed' then raise exception 'moving a confirmed request to in progress must leave the appointment alone'; end if;
  perform public.update_my_booking_request(r, 'requested');
  if pg_temp.appt_status(r) <> 'confirmed' then raise exception 'moving a confirmed request back to new must leave the appointment alone'; end if;

  stage := 'G3: another business cannot decline this request, and its ap';
  -- ---- G3: another business cannot decline this request, and its appointment stays
  perform pg_temp.as_user(o2);
  if not pg_temp.fails(format('select public.update_my_booking_request(%L, %L)', r, 'declined'), 'Request not found') then raise exception 'another business must not decline this request'; end if;
  if pg_temp.appt_status(r) <> 'confirmed' then raise exception 'another business must not touch the appointment'; end if;
  -- another business declining ITS OWN request does not touch business one's appointments
  perform pg_temp.as_user(null);
  res := pg_temp.sub('fin-salon-two', 'cut', (d3 + time '09:00') at time zone tz);
  perform pg_temp.as_user(o2);
  perform public.confirm_my_booking_request(pg_temp.rid(res));
  perform public.update_my_booking_request(pg_temp.rid(res), 'declined');
  if pg_temp.appt_status(r) <> 'confirmed' then raise exception 'declining in one business must not cancel another business''s appointment'; end if;

  stage := 'G3: a bad status is still refused and nothing is cancelled; ';
  -- ---- G3: a bad status is still refused and nothing is cancelled; erasing a request keeps its appointment blocking the time
  perform pg_temp.as_user(o1);
  if not pg_temp.fails(format('select public.update_my_booking_request(%L, %L)', r, 'confirmed'), 'You can mark a request') then raise exception 'confirmed is not a status the business may set here'; end if;
  if pg_temp.appt_status(r) <> 'confirmed' then raise exception 'a refused status change must not cancel anything'; end if;
  perform public.delete_my_booking_request(r);
  if (select status from public.booking_confirmed_appointments where starts_at = (d3 + time '09:00') at time zone tz and workspace_id = w1) <> 'confirmed' then raise exception 'erasing a request must keep its appointment'; end if;
  perform pg_temp.as_user(null);
  if not pg_temp.sub_fails('fin-salon-one', 'cut', (d3 + time '09:00') at time zone tz, 'That time is no longer available') then raise exception 'an erased request''s appointment must still block the time'; end if;
exception when others then raise exception 'draft 24 test failed at [%]: %', stage, sqlerrm;
end $$;

select 'DRAFT_TEST_OK';
rollback;

-- Sidecar test for draft 21 (confirmed booking appointments that cannot overlap). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
begin;
select set_config('request.jwt.claim.role', 'service_role', true);

insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
 ('ffffffff-0000-0000-0000-0000000021a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','appt-one@synthetic.invalid','',now(),'{}','{"business_name":"Appt Salon One","product_family_slug":"business"}'),
 ('ffffffff-0000-0000-0000-0000000021a2','00000000-0000-0000-0000-000000000000','authenticated','authenticated','appt-two@synthetic.invalid','',now(),'{}','{"business_name":"Appt Salon Two","product_family_slug":"business"}');
insert into public.projects(client_id, project_name) select c.id, 'Appointment test site' from public.clients c where c.auth_user_id in ('ffffffff-0000-0000-0000-0000000021a1','ffffffff-0000-0000-0000-0000000021a2');
update public.clients set status = 'approved' where auth_user_id in ('ffffffff-0000-0000-0000-0000000021a1','ffffffff-0000-0000-0000-0000000021a2');
-- Since migration 312 a business needs the Booking product to use booking (decisions G1, G2). Every business in this test is a booking client.
insert into public.client_products (client_id, product_family_slug, tier_key, status, source)
select c.id, 'booking', 'starter', 'active', 'owner' from public.clients c where c.auth_user_id in ('ffffffff-0000-0000-0000-0000000021a1','ffffffff-0000-0000-0000-0000000021a2')
on conflict (client_id, product_family_slug) do nothing;
insert into public.booking_workspaces(client_id, project_id, status, public_slug, public_enabled)
select c.id, p.id, 'ready', case c.auth_user_id when 'ffffffff-0000-0000-0000-0000000021a1' then 'appt-salon-one' else 'appt-salon-two' end, c.auth_user_id = 'ffffffff-0000-0000-0000-0000000021a1'
from public.clients c join public.projects p on p.client_id = c.id where c.auth_user_id in ('ffffffff-0000-0000-0000-0000000021a1','ffffffff-0000-0000-0000-0000000021a2');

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
create or replace function pg_temp.req(ws uuid, svc uuid, staff uuid, s timestamptz, e timestamptz, status_value text default 'requested') returns uuid language plpgsql as $f$
declare cid uuid; pid uuid; rid uuid;
begin
  select client_id, project_id into cid, pid from public.booking_workspaces where id = ws;
  insert into public.booking_appointment_requests(workspace_id, client_id, project_id, service_definition_id, staff_profile_id, idempotency_key, status, requested_start_at, requested_end_at, timezone, contact_name, contact_email)
  values (ws, cid, pid, svc, staff, gen_random_uuid()::text, status_value, s, e, 'America/Los_Angeles', 'Pat Visitor', 'visitor@synthetic.invalid') returning id into rid;
  return rid;
end $f$;

do $$
declare
  o1 uuid := 'ffffffff-0000-0000-0000-0000000021a1';
  o2 uuid := 'ffffffff-0000-0000-0000-0000000021a2';
  c1 uuid; c2 uuid; p1 uuid; w1 uuid; w2 uuid;
  svc_plain uuid; svc_buf uuid; svc_group uuid;
  staff_a uuid; staff_b uuid; staff_off uuid; staff_other uuid;
  t0 timestamptz := date_trunc('day', now() + interval '10 days') + interval '10 hours';
  r1 uuid; r2 uuid; r3 uuid; r4 uuid; r5 uuid; r6 uuid; r7 uuid; rpast uuid;
  res jsonb; res2 jsonb; appt uuid; shared_appt uuid; n integer; busy_n integer; txt text;
begin
  select id, project_id into w1, p1 from public.booking_workspaces where public_slug = 'appt-salon-one';
  select id into w2 from public.booking_workspaces where public_slug = 'appt-salon-two';
  if w1 is null or w2 is null then raise exception 'workspace fixtures missing'; end if;
  select client_id into c1 from public.booking_workspaces where id = w1;
  select client_id into c2 from public.booking_workspaces where id = w2;

  insert into public.booking_service_definitions(workspace_id, client_id, project_id, service_key, name, duration_minutes) select id, client_id, project_id, 'cut', 'Haircut', 60 from public.booking_workspaces where id = w1 returning id into svc_plain;
  insert into public.booking_service_definitions(workspace_id, client_id, project_id, service_key, name, duration_minutes, buffer_before_minutes, buffer_after_minutes) select id, client_id, project_id, 'colour', 'Colour', 60, 15, 30 from public.booking_workspaces where id = w1 returning id into svc_buf;
  insert into public.booking_service_definitions(workspace_id, client_id, project_id, service_key, name, duration_minutes, capacity) select id, client_id, project_id, 'class', 'Group class', 60, 8 from public.booking_workspaces where id = w1 returning id into svc_group;
  insert into public.booking_staff_profiles(workspace_id, client_id, project_id, staff_key, display_name) select id, client_id, project_id, 'ana', 'Ana' from public.booking_workspaces where id = w1 returning id into staff_a;
  insert into public.booking_staff_profiles(workspace_id, client_id, project_id, staff_key, display_name) select id, client_id, project_id, 'ben', 'Ben' from public.booking_workspaces where id = w1 returning id into staff_b;
  insert into public.booking_staff_profiles(workspace_id, client_id, project_id, staff_key, display_name, status) select id, client_id, project_id, 'cy', 'Cy', 'inactive' from public.booking_workspaces where id = w1 returning id into staff_off;
  insert into public.booking_staff_profiles(workspace_id, client_id, project_id, staff_key, display_name) select id, client_id, project_id, 'zed', 'Zed' from public.booking_workspaces where id = w2 returning id into staff_other;

  -- ---- privileges
  if has_function_privilege('anon', 'public.confirm_my_booking_request(uuid,uuid)', 'execute') or has_function_privilege('anon', 'public.cancel_my_booking_appointment(uuid)', 'execute') then raise exception 'anon must not confirm or cancel'; end if;
  if not has_function_privilege('authenticated', 'public.confirm_my_booking_request(uuid,uuid)', 'execute') or not has_function_privilege('authenticated', 'public.cancel_my_booking_appointment(uuid)', 'execute') then raise exception 'signed-in clients must be able to confirm and cancel'; end if;
  if not has_function_privilege('anon', 'public.get_public_booking_busy(text,timestamptz,timestamptz)', 'execute') then raise exception 'the public busy list must be readable by visitors'; end if;
  if has_table_privilege('anon', 'public.booking_confirmed_appointments', 'select') or has_table_privilege('authenticated', 'public.booking_confirmed_appointments', 'insert') or has_table_privilege('authenticated', 'public.booking_confirmed_appointments', 'update') or has_table_privilege('authenticated', 'public.booking_confirmed_appointments', 'delete') then raise exception 'the appointments table must be read-only to clients and closed to anon'; end if;

  -- ---- requests used below (same staff, Ana, unless noted)
  r1 := pg_temp.req(w1, svc_plain, staff_a, t0, t0 + interval '60 minutes');                      -- 10:00-11:00
  r2 := pg_temp.req(w1, svc_plain, staff_a, t0 + interval '30 minutes', t0 + interval '90 minutes'); -- 10:30-11:30 overlaps r1
  r3 := pg_temp.req(w1, svc_plain, staff_a, t0 + interval '60 minutes', t0 + interval '120 minutes'); -- 11:00-12:00 back to back
  r4 := pg_temp.req(w1, svc_plain, staff_b, t0, t0 + interval '60 minutes');                      -- Ben at the same time
  r5 := pg_temp.req(w1, svc_buf, staff_a, t0 + interval '5 hours', t0 + interval '6 hours');       -- 15:00-16:00 with 15 before and 30 after (14:45-16:30)
  r6 := pg_temp.req(w1, svc_plain, staff_a, t0 + interval '6 hours 15 minutes', t0 + interval '7 hours 15 minutes'); -- 16:15 starts inside r5's buffer
  r7 := pg_temp.req(w1, svc_plain, staff_a, t0 + interval '6 hours 30 minutes', t0 + interval '7 hours 30 minutes'); -- 16:30 right after r5's buffer
  rpast := pg_temp.req(w1, svc_plain, staff_a, now() - interval '2 days', now() - interval '2 days' + interval '1 hour');

  -- ---- signed out / wrong client
  perform pg_temp.as_user(null);
  if not pg_temp.fails(format('select public.confirm_my_booking_request(%L)', r1), 'Client workspace not found') then raise exception 'signed-out confirm must be refused'; end if;
  perform pg_temp.as_user(o2);
  if not pg_temp.fails(format('select public.confirm_my_booking_request(%L)', r1), 'Request not found') then raise exception 'another business must not confirm this request'; end if;

  -- ---- confirm, overlap, back to back, other person
  perform pg_temp.as_user(o1);
  res := public.confirm_my_booking_request(r1);
  if (res->>'ok') is distinct from 'true' or (res->>'repeated') is distinct from 'false' then raise exception 'first confirm failed: %', res; end if;
  appt := (res->>'appointment_id')::uuid;
  res2 := public.confirm_my_booking_request(r1);
  if (res2->>'repeated') is distinct from 'true' or (res2->>'appointment_id')::uuid is distinct from appt then raise exception 'confirming twice must return the first result'; end if;
  reset role;
  select count(*) into n from public.booking_confirmed_appointments where request_id = r1; if n <> 1 then raise exception 'confirming twice wrote % rows', n; end if;
  if not pg_temp.fails(format('select public.confirm_my_booking_request(%L)', r2), 'That time is already taken') then raise exception 'overlapping appointment for the same person must be refused'; end if;
  perform pg_temp.as_user(o1);
  if not pg_temp.fails(format('select public.confirm_my_booking_request(%L)', r2), 'That time is already taken') then raise exception 'overlap (as the business) must be refused'; end if;
  res := public.confirm_my_booking_request(r3); if (res->>'ok') is distinct from 'true' then raise exception 'back to back must be allowed'; end if;
  res := public.confirm_my_booking_request(r4); if (res->>'ok') is distinct from 'true' then raise exception 'a different person at the same time must be allowed'; end if;

  -- a one minute overlap is still an overlap
  reset role;
  r2 := pg_temp.req(w1, svc_plain, staff_a, t0 + interval '119 minutes', t0 + interval '179 minutes');
  perform pg_temp.as_user(o1);
  if not pg_temp.fails(format('select public.confirm_my_booking_request(%L)', r2), 'That time is already taken') then raise exception 'a one minute overlap must be refused'; end if;

  -- ---- the same rule also holds at the table itself (no function needed)
  reset role;
  begin
    insert into public.booking_confirmed_appointments(workspace_id, client_id, project_id, resource_id, starts_at, ends_at, blocked_during)
    values (w1, c1, p1, staff_a, t0 + interval '10 minutes', t0 + interval '20 minutes', tstzrange(t0 + interval '10 minutes', t0 + interval '20 minutes', '[)'));
    raise exception 'the table itself must refuse an overlap';
  exception when exclusion_violation then null;
  end;

  -- ---- buffers
  perform pg_temp.as_user(o1);
  res := public.confirm_my_booking_request(r5); if (res->>'ok') is distinct from 'true' then raise exception 'buffered service confirm failed'; end if;
  if not pg_temp.fails(format('select public.confirm_my_booking_request(%L)', r6), 'That time is already taken') then raise exception 'a time inside the after-buffer must be refused'; end if;
  res := public.confirm_my_booking_request(r7); if (res->>'ok') is distinct from 'true' then raise exception 'a time right after the buffer must be allowed'; end if;
  reset role;
  select count(*) into n from public.booking_confirmed_appointments where request_id = r5 and blocked_during = tstzrange(t0 + interval '4 hours 45 minutes', t0 + interval '6 hours 30 minutes', '[)');
  if n <> 1 then raise exception 'the blocked range must include the before and after buffers'; end if;

  -- ---- other rules
  perform pg_temp.as_user(o1);
  if not pg_temp.fails(format('select public.confirm_my_booking_request(%L)', rpast), 'already passed') then raise exception 'a past time must be refused'; end if;
  reset role;
  r2 := pg_temp.req(w1, svc_group, staff_a, t0 + interval '2 days', t0 + interval '2 days 1 hour');
  perform pg_temp.as_user(o1);
  if not pg_temp.fails(format('select public.confirm_my_booking_request(%L)', r2), 'Group services') then raise exception 'a group service must be refused'; end if;
  reset role;
  r2 := pg_temp.req(w1, svc_plain, null, t0 + interval '3 days', t0 + interval '3 days 1 hour', 'declined');
  perform pg_temp.as_user(o1);
  if not pg_temp.fails(format('select public.confirm_my_booking_request(%L)', r2), 'Only a new or in-progress') then raise exception 'a declined request must not be confirmable'; end if;
  reset role;
  r2 := pg_temp.req(w1, svc_plain, null, t0 + interval '4 days', t0 + interval '4 days 1 hour');
  perform pg_temp.as_user(o1);
  if not pg_temp.fails(format('select public.confirm_my_booking_request(%L, %L)', r2, staff_off), 'staff member was not found') then raise exception 'an inactive person must be refused'; end if;
  if not pg_temp.fails(format('select public.confirm_my_booking_request(%L, %L)', r2, staff_other), 'staff member was not found') then raise exception 'another business''s person must be refused'; end if;
  -- no person chosen: the whole business is one resource, so two such requests at one time collide
  res := public.confirm_my_booking_request(r2); if (res->>'ok') is distinct from 'true' then raise exception 'shared-resource confirm failed'; end if;
  shared_appt := (res->>'appointment_id')::uuid;
  reset role;
  r3 := pg_temp.req(w1, svc_plain, null, t0 + interval '4 days 30 minutes', t0 + interval '4 days 90 minutes');
  perform pg_temp.as_user(o1);
  if not pg_temp.fails(format('select public.confirm_my_booking_request(%L)', r3), 'That time is already taken') then raise exception 'the shared resource must not be double booked'; end if;

  -- ---- cancel frees the time; cancelling twice is fine; other business cannot cancel
  perform pg_temp.as_user(o2);
  if not pg_temp.fails(format('select public.cancel_my_booking_appointment(%L)', appt), 'Appointment not found') then raise exception 'another business must not cancel this appointment'; end if;
  perform pg_temp.as_user(null);
  if not pg_temp.fails(format('select public.cancel_my_booking_appointment(%L)', appt), 'Client workspace not found') then raise exception 'signed-out cancel must be refused'; end if;
  perform pg_temp.as_user(o1);
  res := public.cancel_my_booking_appointment(appt); if (res->>'changed') is distinct from 'true' then raise exception 'cancel must change the appointment'; end if;
  res := public.cancel_my_booking_appointment(appt); if (res->>'changed') is distinct from 'false' then raise exception 'cancelling twice must change nothing'; end if;
  reset role;
  r2 := pg_temp.req(w1, svc_plain, staff_a, t0 + interval '20 minutes', t0 + interval '50 minutes');
  perform pg_temp.as_user(o1);
  res := public.confirm_my_booking_request(r2); if (res->>'ok') is distinct from 'true' then raise exception 'the freed time must be bookable again'; end if;

  -- ---- erasing a request's contact data does not free the time
  reset role;
  select (res->>'appointment_id')::uuid into appt;
  delete from public.booking_appointment_requests where id = r2;
  select count(*) into n from public.booking_confirmed_appointments where id = appt and status = 'confirmed' and request_id is null;
  if n <> 1 then raise exception 'deleting the request must keep the appointment, link set to null'; end if;
  r2 := pg_temp.req(w1, svc_plain, staff_a, t0 + interval '25 minutes', t0 + interval '45 minutes');
  perform pg_temp.as_user(o1);
  if not pg_temp.fails(format('select public.confirm_my_booking_request(%L)', r2), 'That time is already taken') then raise exception 'an erased request must still block its time'; end if;

  -- ---- who can read the table
  reset role;
  select count(*) into n from public.booking_confirmed_appointments where workspace_id = w1; if n < 5 then raise exception 'fixture rows missing'; end if;
  perform pg_temp.as_user(o2); execute 'set local role authenticated';
  select count(*) into n from public.booking_confirmed_appointments; reset role;
  if n <> 0 then raise exception 'another business can read % appointments', n; end if;
  perform pg_temp.as_user(o1); execute 'set local role authenticated';
  select count(*) into n from public.booking_confirmed_appointments; reset role;
  if n < 5 then raise exception 'a business must read its own appointments'; end if;

  -- ---- public busy list: shared-business time ranges only, public + ready workspaces only, at most 31 days, no internal ids
  perform pg_temp.as_user(null); execute 'set local role anon';
  select count(*) into busy_n from public.get_public_booking_busy('appt-salon-one', t0 - interval '1 day', t0 + interval '5 days');
  if busy_n <> 1 then raise exception 'the public busy list must show exactly the one shared-business booking (got %)', busy_n; end if;
  select count(*) into n from public.get_public_booking_busy('appt-salon-one', t0 - interval '1 day', t0 + interval '1 day');
  if n <> 0 then raise exception 'a named person''s appointments must not show in the public busy list (got %)', n; end if;
  select count(*) into n from public.get_public_booking_busy('appt-salon-two', t0 - interval '1 day', t0 + interval '5 days'); if n <> 0 then raise exception 'other business leaks into the busy list'; end if;
  select count(*) into n from public.get_public_booking_busy('appt-salon-one', t0 - interval '1 day', t0 + interval '40 days'); if n <> 0 then raise exception 'a range over 31 days must return nothing'; end if;
  select count(*) into n from public.get_public_booking_busy('appt-salon-one', t0 + interval '5 days', t0 - interval '1 day'); if n <> 0 then raise exception 'a backwards range must return nothing'; end if;
  reset role;
  select string_agg(unnest, ',' order by unnest) into txt from (select unnest(proargnames) from pg_proc where proname = 'get_public_booking_busy') s;
  if txt is distinct from 'busy_from,busy_until,p_from,p_slug,p_to' then raise exception 'the public busy list may only expose two times (and take a slug and a range): %', txt; end if;
  -- a business that switched public off shows nothing
  update public.booking_workspaces set public_enabled = false where id = w1;
  perform pg_temp.as_user(null); execute 'set local role anon';
  select count(*) into n from public.get_public_booking_busy('appt-salon-one', t0 - interval '1 day', t0 + interval '5 days'); reset role;
  if n <> 0 then raise exception 'a non-public business must show no busy time'; end if;
  update public.booking_workspaces set public_enabled = true where id = w1;
  update public.booking_workspaces set status = 'paused' where id = w1;
  perform pg_temp.as_user(null); execute 'set local role anon';
  select count(*) into n from public.get_public_booking_busy('appt-salon-one', t0 - interval '1 day', t0 + interval '5 days'); reset role;
  if n <> 0 then raise exception 'a business that is not ready must show no busy time'; end if;
  update public.booking_workspaces set status = 'ready' where id = w1;
  -- cancelled time does not show
  perform pg_temp.as_user(o1);
  res := public.cancel_my_booking_appointment(shared_appt);
  reset role;
  perform pg_temp.as_user(null); execute 'set local role anon';
  select count(*) into n from public.get_public_booking_busy('appt-salon-one', t0 - interval '1 day', t0 + interval '5 days'); reset role;
  if n <> 0 then raise exception 'cancelled time must leave the public busy list (got %)', n; end if;
end $$;

select 'DRAFT_TEST_OK';
rollback;

-- Sidecar test for draft 22 (public free times). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
begin;
select set_config('request.jwt.claim.role', 'service_role', true);

insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
 ('ffffffff-0000-0000-0000-0000000022a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','free-one@synthetic.invalid','',now(),'{}','{"business_name":"Free Salon One","product_family_slug":"business"}'),
 ('ffffffff-0000-0000-0000-0000000022a2','00000000-0000-0000-0000-000000000000','authenticated','authenticated','free-two@synthetic.invalid','',now(),'{}','{"business_name":"Free Salon Two","product_family_slug":"business"}');
insert into public.projects(client_id, project_name) select c.id, 'Free times test site' from public.clients c where c.auth_user_id in ('ffffffff-0000-0000-0000-0000000022a1','ffffffff-0000-0000-0000-0000000022a2');
update public.clients set status = 'approved' where auth_user_id in ('ffffffff-0000-0000-0000-0000000022a1','ffffffff-0000-0000-0000-0000000022a2');
-- Since migration 312 a business needs the Booking product to use booking (decisions G1, G2). Every business in this test is a booking client.
insert into public.client_products (client_id, product_family_slug, tier_key, status, source)
select c.id, 'booking', 'starter', 'active', 'owner' from public.clients c where c.auth_user_id in ('ffffffff-0000-0000-0000-0000000022a1','ffffffff-0000-0000-0000-0000000022a2')
on conflict (client_id, product_family_slug) do nothing;
insert into public.booking_workspaces(client_id, project_id, status, public_slug, public_enabled)
select c.id, p.id, 'ready', case c.auth_user_id when 'ffffffff-0000-0000-0000-0000000022a1' then 'free-salon-one' else 'free-salon-two' end, true
from public.clients c join public.projects p on p.client_id = c.id where c.auth_user_id in ('ffffffff-0000-0000-0000-0000000022a1','ffffffff-0000-0000-0000-0000000022a2');

create or replace function pg_temp.as_user(uid uuid) returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claim.sub', coalesce(uid::text, ''), true);
  perform set_config('request.jwt.claim.role', case when uid is null then 'anon' else 'authenticated' end, true);
  perform set_config('request.jwt.claims', json_build_object('sub', coalesce(uid::text, ''), 'role', case when uid is null then 'anon' else 'authenticated' end)::text, true);
end $f$;
create or replace function pg_temp.req(ws uuid, svc uuid, staff uuid, s timestamptz, e timestamptz) returns uuid language plpgsql as $f$
declare cid uuid; pid uuid; rid uuid;
begin
  select client_id, project_id into cid, pid from public.booking_workspaces where id = ws;
  insert into public.booking_appointment_requests(workspace_id, client_id, project_id, service_definition_id, staff_profile_id, idempotency_key, status, requested_start_at, requested_end_at, timezone, contact_name, contact_email)
  values (ws, cid, pid, svc, staff, gen_random_uuid()::text, 'requested', s, e, 'America/Los_Angeles', 'Pat Visitor', 'visitor@synthetic.invalid') returning id into rid;
  return rid;
end $f$;
create or replace function pg_temp.nslots(slug text, svc text, f date, t date) returns integer language sql as $f$
  select count(*)::integer from public.get_public_booking_slots(slug, svc, f, t)
$f$;

do $$
declare
  o1 uuid := 'ffffffff-0000-0000-0000-0000000022a1';
  tz text := 'America/Los_Angeles';
  w1 uuid; w2 uuid; c1 uuid; p1 uuid;
  svc_plain uuid; svc_buf uuid; svc_group uuid; svc_off uuid; staff_a uuid;
  d date := (now() at time zone 'America/Los_Angeles')::date + 10;
  dst date; r uuid; n integer; ts timestamptz; first_slot timestamptz; last_slot timestamptz; res jsonb; txt text; k integer := 0; rec record; bs public.billing_status;
begin
  select id, client_id, project_id into w1, c1, p1 from public.booking_workspaces where public_slug = 'free-salon-one';
  select id into w2 from public.booking_workspaces where public_slug = 'free-salon-two';
  if w1 is null or w2 is null then raise exception 'workspace fixtures missing'; end if;
  update public.booking_workspaces set timezone = tz, maximum_advance_days = 730 where id in (w1, w2);

  insert into public.booking_service_definitions(workspace_id, client_id, project_id, service_key, name, duration_minutes) select id, client_id, project_id, 'cut', 'Haircut', 60 from public.booking_workspaces where id = w1 returning id into svc_plain;
  insert into public.booking_service_definitions(workspace_id, client_id, project_id, service_key, name, duration_minutes, buffer_before_minutes, buffer_after_minutes) select id, client_id, project_id, 'colour', 'Colour', 60, 15, 30 from public.booking_workspaces where id = w1 returning id into svc_buf;
  insert into public.booking_service_definitions(workspace_id, client_id, project_id, service_key, name, duration_minutes, capacity) select id, client_id, project_id, 'class', 'Group class', 60, 8 from public.booking_workspaces where id = w1 returning id into svc_group;
  insert into public.booking_service_definitions(workspace_id, client_id, project_id, service_key, name, duration_minutes, active) select id, client_id, project_id, 'old', 'Retired', 60, false from public.booking_workspaces where id = w1 returning id into svc_off;
  insert into public.booking_staff_profiles(workspace_id, client_id, project_id, staff_key, display_name) select id, client_id, project_id, 'ana', 'Ana' from public.booking_workspaces where id = w1 returning id into staff_a;

  -- opening hours, every day 09:00-12:00 (workspace wide), plus traps that must add NOTHING:
  insert into public.booking_availability_rules(workspace_id, client_id, project_id, weekday, start_local, end_local) select w1, c1, p1, wd, time '09:00', time '12:00' from generate_series(0, 6) wd;
  insert into public.booking_availability_rules(workspace_id, client_id, project_id, weekday, start_local, end_local) select w1, c1, p1, wd, time '10:00', time '11:00' from generate_series(0, 6) wd;               -- overlapping rule: no duplicate times
  insert into public.booking_availability_rules(workspace_id, client_id, project_id, weekday, start_local, end_local) select w1, c1, p1, wd, time '13:07', time '14:30' from generate_series(0, 6) wd;               -- odd start: not on a five-minute mark
  insert into public.booking_availability_rules(workspace_id, client_id, project_id, weekday, start_local, end_local, effective_until) select w1, c1, p1, wd, time '15:00', time '17:00', d - 1 from generate_series(0, 6) wd; -- expired rule
  insert into public.booking_availability_rules(workspace_id, client_id, project_id, weekday, start_local, end_local, active) select w1, c1, p1, wd, time '17:00', time '19:00', false from generate_series(0, 6) wd;      -- switched-off rule
  insert into public.booking_availability_rules(workspace_id, client_id, project_id, staff_profile_id, weekday, start_local, end_local) select w1, c1, p1, staff_a, wd, time '19:00', time '21:00' from generate_series(0, 6) wd; -- one person's own hours: not the shared list

  -- ---- privileges
  if not has_function_privilege('anon', 'public.get_public_booking_slots(text,text,date,date)', 'execute') then raise exception 'visitors must be able to read free times'; end if;

  -- ---- the plain day: 09:00 .. 11:00 every 15 minutes = 9 start times, nothing else
  n := pg_temp.nslots('free-salon-one', 'cut', d, d);
  if n <> 9 then raise exception 'expected 9 free times on an open day, got %', n; end if;
  select min(slot_start), max(slot_start) into first_slot, last_slot from public.get_public_booking_slots('free-salon-one', 'cut', d, d);
  if first_slot <> (d + time '09:00') at time zone tz or last_slot <> (d + time '11:00') at time zone tz then raise exception 'first and last free time are wrong: % %', first_slot, last_slot; end if;
  if (select count(*) from public.get_public_booking_slots('free-salon-one', 'cut', d, d) where slot_end - slot_start <> interval '60 minutes') <> 0 then raise exception 'every slot must last the service length'; end if;
  if pg_temp.nslots('free-salon-one', 'cut', d, d + 13) <> 14 * 9 then raise exception 'a 14 day range must give 14 x 9 times'; end if;

  -- ---- a named person's confirmed appointment does NOT hide the shared list
  perform pg_temp.as_user(o1);
  r := pg_temp.req(w1, svc_plain, staff_a, (d + time '09:00') at time zone tz, (d + time '10:00') at time zone tz);
  perform public.confirm_my_booking_request(r);
  if pg_temp.nslots('free-salon-one', 'cut', d, d) <> 9 then raise exception 'a named person''s appointment must not hide shared times'; end if;

  -- ---- a confirmed shared appointment 10:00-11:00 hides every start that would collide, but not back-to-back
  r := pg_temp.req(w1, svc_plain, null, (d + time '10:00') at time zone tz, (d + time '11:00') at time zone tz);
  res := public.confirm_my_booking_request(r);
  if pg_temp.nslots('free-salon-one', 'cut', d, d) <> 2 then raise exception 'after a 10:00-11:00 booking only 09:00 and 11:00 may remain, got %', pg_temp.nslots('free-salon-one', 'cut', d, d); end if;
  if exists (select 1 from public.get_public_booking_slots('free-salon-one', 'cut', d, d) g where g.slot_start not in ((d + time '09:00') at time zone tz, (d + time '11:00') at time zone tz)) then raise exception 'the wrong two times remain'; end if;
  -- the same booking with buffers: 15 before and 30 after means nothing fits that morning
  if pg_temp.nslots('free-salon-one', 'colour', d, d) <> 0 then raise exception 'a buffered service must find no room next to that booking, got % (%)', pg_temp.nslots('free-salon-one', 'colour', d, d), (select string_agg(to_char(g.slot_start at time zone tz, 'MM-DD HH24:MI'), ', ') from public.get_public_booking_slots('free-salon-one', 'colour', d, d) g); end if;
  -- other days are untouched
  if pg_temp.nslots('free-salon-one', 'cut', d + 1, d + 1) <> 9 then raise exception 'another day must be untouched'; end if;
  -- cancelling puts the time back
  perform public.cancel_my_booking_appointment((res->>'appointment_id')::uuid);
  if pg_temp.nslots('free-salon-one', 'cut', d, d) <> 9 then raise exception 'cancelling must free the times again'; end if;
  if pg_temp.nslots('free-salon-one', 'colour', d, d) <> 9 then raise exception 'buffered service must also be free again'; end if;

  -- ---- things that show nothing
  if pg_temp.nslots('free-salon-one', 'class', d, d) <> 0 then raise exception 'a group service shows no times yet'; end if;
  if pg_temp.nslots('free-salon-one', 'old', d, d) <> 0 then raise exception 'a retired service shows no times'; end if;
  if pg_temp.nslots('free-salon-one', 'nope', d, d) <> 0 then raise exception 'an unknown service shows no times'; end if;
  if pg_temp.nslots('free-salon-two', 'cut', d, d) <> 0 then raise exception 'another business must not show this business''s services'; end if;
  if pg_temp.nslots('no-such-slug', 'cut', d, d) <> 0 then raise exception 'an unknown business shows nothing'; end if;
  if pg_temp.nslots('free-salon-one', 'cut', d, d + 14) <> 0 then raise exception 'a range over 14 days must return nothing'; end if;
  if pg_temp.nslots('free-salon-one', 'cut', d + 1, d) <> 0 then raise exception 'a backwards range must return nothing'; end if;
  if pg_temp.nslots('free-salon-one', 'cut', null, d) <> 0 then raise exception 'a missing date must return nothing'; end if;
  update public.booking_workspaces set minimum_lead_minutes = 43200 where id = w1;   -- 30 days notice
  if pg_temp.nslots('free-salon-one', 'cut', d, d) <> 0 then raise exception 'the notice time must hide too-soon times'; end if;
  update public.booking_workspaces set minimum_lead_minutes = 120, maximum_advance_days = 5 where id = w1;
  if pg_temp.nslots('free-salon-one', 'cut', d, d) <> 0 then raise exception 'the how-far-ahead limit must hide too-far times'; end if;
  update public.booking_workspaces set maximum_advance_days = 730 where id = w1;
  update public.booking_workspaces set public_enabled = false where id = w1;
  if pg_temp.nslots('free-salon-one', 'cut', d, d) <> 0 then raise exception 'a non-public business must show nothing'; end if;
  update public.booking_workspaces set public_enabled = true, status = 'paused' where id = w1;
  if pg_temp.nslots('free-salon-one', 'cut', d, d) <> 0 then raise exception 'a business that is not ready must show nothing'; end if;
  update public.booking_workspaces set status = 'ready' where id = w1;
  if pg_temp.nslots('free-salon-one', 'cut', d, d) <> 9 then raise exception 'fixture restore failed'; end if;
  select billing_status into bs from public.clients where id = c1;
  update public.clients set billing_status = 'frozen' where id = c1;
  if pg_temp.nslots('free-salon-one', 'cut', d, d) <> 0 then raise exception 'a frozen account must show nothing'; end if;
  update public.clients set billing_status = bs where id = c1;
  if pg_temp.nslots('free-salon-one', 'cut', d, d) <> 9 then raise exception 'billing restore failed'; end if;

  -- ---- columns: two timestamps only
  select string_agg(a, ',' order by a) into txt from (select unnest(proargnames) a from pg_proc where proname = 'get_public_booking_slots') s;
  if txt not like '%slot_start%' or txt like '%client_id%' or txt like '%request%' or txt like '%contact%' or txt like '%resource%' then raise exception 'free times may only expose times: %', txt; end if;

  -- ---- the first clock-change day (spring forward) in the next year
  select min(x.day::date) into dst from generate_series((d + 1)::timestamp, (d + 400)::timestamp, interval '1 day') x(day)
   where ((x.day + time '12:00') - (((x.day + time '12:00') at time zone tz) at time zone 'UTC')) > (((x.day - interval '1 day') + time '12:00') - ((((x.day - interval '1 day') + time '12:00') at time zone tz) at time zone 'UTC'));
  if dst is null then raise exception 'no spring-forward day found in test window'; end if;
  insert into public.booking_availability_rules(workspace_id, client_id, project_id, weekday, start_local, end_local, effective_from, effective_until)
  values (w1, c1, p1, extract(dow from dst)::integer, time '00:00', time '06:00', dst, dst);
  -- 60 minute service on 15 minute steps from 00:00 to 05:00 = 21 starts. 01:00-02:45 cannot finish on the same wall clock hour or do not exist, so 4 + 9 = 13 remain.
  select count(*) into n from public.get_public_booking_slots('free-salon-one', 'cut', dst, dst) g where (g.slot_start at time zone tz)::time < time '06:00';
  if n <> 13 then raise exception 'clock-change day must show 13 early times, got %', n; end if;
  if exists (select 1 from public.get_public_booking_slots('free-salon-one', 'cut', dst, dst) g where (g.slot_start at time zone tz)::time >= time '01:00' and (g.slot_start at time zone tz)::time < time '03:00') then raise exception 'times around the missing hour must not be shown'; end if;

  -- ---- every listed time is accepted by the real request form (so the list never offers something the form refuses)
  perform pg_temp.as_user(null);
  execute 'set local role anon';
  if pg_temp.nslots('free-salon-one', 'cut', d, d) <> 9 then raise exception 'visitors (anon) must read free times'; end if;
  -- migration 316: an open request holds its time, so each submission takes the EARLIEST time still listed (the list shrinks as requests come in) instead of walking a frozen list of overlapping times.
  for i in 1 .. 3 loop
    select slot_start into rec from public.get_public_booking_slots('free-salon-one', 'cut', d, d) order by 1 limit 1;
    if not found then raise exception 'a free time must be listed for request %', i; end if;
    k := k + 1;
    perform public.submit_public_booking_request('free-salon-one', 'cut', rec.slot_start, 'Pat Visitor', 'free' || k || '@synthetic.invalid', null, null, 'free-times-key-' || repeat('a', 12) || k, null);
  end loop;
  loop
    select slot_start into rec from public.get_public_booking_slots('free-salon-one', 'cut', dst, dst) g where (g.slot_start at time zone tz)::time < time '06:00' order by 1 limit 1;
    exit when not found;
    k := k + 1;
    perform public.submit_public_booking_request('free-salon-one', 'cut', rec.slot_start, 'Pat Visitor', 'free' || k || '@synthetic.invalid', null, null, 'free-times-key-' || repeat('b', 12) || k, null);
    exit when k > 40;
  end loop;
  reset role;
  if k < 5 or k > 40 then raise exception 'expected a handful of form submissions (every listed time was accepted when listed), did %', k; end if;
end $$;

select 'DRAFT_TEST_OK';
rollback;

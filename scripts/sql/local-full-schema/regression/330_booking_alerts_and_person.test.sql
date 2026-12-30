-- Regression test for migration 330 (promoted from draft 50; booking alerts, the picked person, confirmed is not new). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
begin;
select set_config('request.jwt.claim.role', 'service_role', true);
insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
 ('eeeeeeee-0000-0000-0000-0000000050a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','bell-one@synthetic.invalid','',now(),'{}','{"business_name":"Bell Barbers","product_family_slug":"business"}');
insert into public.projects(client_id, project_name) select c.id, 'Bell site' from public.clients c where c.auth_user_id = 'eeeeeeee-0000-0000-0000-0000000050a1';
update public.clients set status = 'approved' where auth_user_id = 'eeeeeeee-0000-0000-0000-0000000050a1';
insert into public.client_products (client_id, product_family_slug, tier_key, status, source)
select c.id, 'booking', 'starter', 'active', 'owner' from public.clients c where c.auth_user_id = 'eeeeeeee-0000-0000-0000-0000000050a1' on conflict (client_id, product_family_slug) do nothing;
insert into public.booking_workspaces(client_id, project_id, status, public_slug, public_enabled, timezone, minimum_lead_minutes, parallel_slots)
select c.id, p.id, 'ready', 'bell-barbers', true, 'America/Los_Angeles', 0, 3 from public.clients c join public.projects p on p.client_id = c.id where c.auth_user_id = 'eeeeeeee-0000-0000-0000-0000000050a1' limit 1;
create function pg_temp.as_user(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claim.sub', coalesce(uid::text, ''), true), set_config('request.jwt.claim.role', case when uid is null then 'anon' else 'authenticated' end, true),
         set_config('request.jwt.claims', json_build_object('sub', coalesce(uid::text, ''), 'role', case when uid is null then 'anon' else 'authenticated' end)::text, true);
$$;

do $$
declare
  me uuid := 'eeeeeeee-0000-0000-0000-0000000050a1'; w public.booking_workspaces%rowtype; r1 jsonb; r2 jsonb; list jsonb; note record; n integer; rid uuid;
  d date := (now() at time zone 'America/Los_Angeles')::date + 10; t timestamptz := ((d::text || ' 10:00')::timestamp at time zone 'America/Los_Angeles');
begin
  select * into w from public.booking_workspaces where public_slug = 'bell-barbers';
  insert into public.booking_service_definitions(workspace_id, client_id, project_id, service_key, name, duration_minutes) values (w.id, w.client_id, w.project_id, 'cut', 'Haircut', 60);
  insert into public.booking_availability_rules(workspace_id, client_id, project_id, weekday, start_local, end_local) select w.id, w.client_id, w.project_id, wd, time '09:00', time '17:00' from generate_series(0, 6) wd;
  insert into public.booking_staff_profiles(workspace_id, client_id, project_id, staff_key, display_name, status) values (w.id, w.client_id, w.project_id, 'maria', 'Maria', 'active');

  perform pg_temp.as_user(null);
  r1 := public.submit_public_booking_request_for_person('bell-barbers', 'cut', t, 'maria', 'Pat Visitor', 'pat@synthetic.invalid', null, null, 'key-fifty-one-000000000001', null);
  perform public.submit_public_booking_request_for_person('bell-barbers', 'cut', t, 'maria', 'Pat Visitor', 'pat@synthetic.invalid', null, null, 'key-fifty-one-000000000001', null); -- the same press again
  r2 := public.submit_public_booking_request('bell-barbers', 'cut', t + interval '2 hours', 'Any Visitor', 'any@synthetic.invalid', null, null, 'key-fifty-two-000000000002', null);
  select count(*) into n from public.notification_deliveries where client_id = w.client_id and template_key = 'booking_request_new';
  if n <> 2 then raise exception 'one message per request expected, got %', n; end if;
  for note in select * from public.notification_deliveries where client_id = w.client_id and template_key = 'booking_request_new' loop
    if note.recipient_kind <> 'client' or note.channel <> 'in_app' or note.body not like '%Haircut%' or note.body not like '%:00 AM%' and note.body not like '%:00 PM%' then raise exception 'unclear message: %', note.body; end if;
    if (note.subject || note.body || note.metadata::text) ~* 'pat|visitor|synthetic' then raise exception 'the message must not hold customer details: %', note.body; end if;
  end loop;

  perform pg_temp.as_user(me);
  list := public.list_my_booking_requests(null, 50);
  if (select x ->> 'staff_name' from jsonb_array_elements(list) x where x ->> 'request_code' = r1 ->> 'request_code') is distinct from 'Maria' then raise exception 'the picked person must show: %', list; end if;
  if (select x ->> 'staff_name' from jsonb_array_elements(list) x where x ->> 'request_code' = r2 ->> 'request_code') is not null then raise exception 'anyone means no name'; end if;
  if (public.get_my_booking_setup() ->> 'new_requests')::integer <> 2 then raise exception 'two new requests expected'; end if;
  select (x ->> 'id')::uuid into rid from jsonb_array_elements(list) x where x ->> 'request_code' = r1 ->> 'request_code';
  perform public.confirm_my_booking_request(rid);
  if (public.get_my_booking_setup() ->> 'new_requests')::integer <> 1 then raise exception 'a confirmed request is not new'; end if;
  if not (select (x ->> 'confirmed')::boolean from jsonb_array_elements(public.list_my_booking_requests(null, 50)) x where x ->> 'id' = rid::text) then raise exception 'the list must say confirmed'; end if;

  -- the business cancelling its own request is no news, the customer cancelling is
  perform public.update_my_booking_request((select (x ->> 'id')::uuid from jsonb_array_elements(list) x where x ->> 'request_code' = r2 ->> 'request_code'), 'cancelled', null);
  if exists (select 1 from public.notification_deliveries where client_id = w.client_id and template_key = 'booking_request_cancelled') then raise exception 'no message for your own click'; end if;
  perform pg_temp.as_user(null);
  perform public.cancel_my_public_booking('bell-barbers', r1 ->> 'request_code', 'pat@synthetic.invalid');
  perform public.cancel_my_public_booking('bell-barbers', r1 ->> 'request_code', 'pat@synthetic.invalid');
  select count(*) into n from public.notification_deliveries where client_id = w.client_id and template_key = 'booking_request_cancelled';
  if n <> 1 then raise exception 'one cancel message expected, got %', n; end if;

  -- a burst is capped, and a booking still goes through
  insert into public.notification_deliveries(client_id, channel, recipient_kind, template_key, subject, body) select w.client_id, 'in_app', 'client', 'booking_request_new', 'x', 'x' from generate_series(1, 20);
  select count(*) into n from public.notification_deliveries where client_id = w.client_id;
  perform public.submit_public_booking_request('bell-barbers', 'cut', t + interval '4 hours', 'Late Visitor', 'late@synthetic.invalid', null, null, 'key-fifty-three-0000000003', null);
  if (select count(*) from public.notification_deliveries where client_id = w.client_id) <> n then raise exception 'the cap must hold'; end if;
end $$;
select 'DRAFT_TEST_OK';
rollback;

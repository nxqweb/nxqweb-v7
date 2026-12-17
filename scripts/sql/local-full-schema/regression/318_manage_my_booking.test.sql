-- Regression test for migration 318 (manage my booking; promoted from draft 31). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
begin;
select set_config('request.jwt.claim.role', 'service_role', true);

insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
 ('ffffffff-0000-0000-0000-0000000031a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','mine-one@synthetic.invalid','',now(),'{}','{"business_name":"Mine Barbers One","product_family_slug":"business"}'),
 ('ffffffff-0000-0000-0000-0000000031a2','00000000-0000-0000-0000-000000000000','authenticated','authenticated','mine-two@synthetic.invalid','',now(),'{}','{"business_name":"Mine Barbers Two","product_family_slug":"business"}');
insert into public.projects(client_id, project_name) select c.id, 'Mine test site' from public.clients c where c.auth_user_id in ('ffffffff-0000-0000-0000-0000000031a1','ffffffff-0000-0000-0000-0000000031a2');
update public.clients set status = 'approved' where auth_user_id in ('ffffffff-0000-0000-0000-0000000031a1','ffffffff-0000-0000-0000-0000000031a2');
insert into public.client_products (client_id, product_family_slug, tier_key, status, source)
select c.id, 'booking', 'starter', 'active', 'owner' from public.clients c where c.auth_user_id in ('ffffffff-0000-0000-0000-0000000031a1','ffffffff-0000-0000-0000-0000000031a2')
on conflict (client_id, product_family_slug) do nothing;
insert into public.booking_workspaces(client_id, project_id, status, public_slug, public_enabled)
select c.id, p.id, 'ready', case c.auth_user_id when 'ffffffff-0000-0000-0000-0000000031a1' then 'mine-barbers-one' else 'mine-barbers-two' end, true
from public.clients c join public.projects p on p.client_id = c.id where c.auth_user_id in ('ffffffff-0000-0000-0000-0000000031a1','ffffffff-0000-0000-0000-0000000031a2');

create temp sequence pg_temp.seq31;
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
create or replace function pg_temp.sub(slug text, s timestamptz, em text) returns jsonb language plpgsql as $f$
declare n bigint := nextval('pg_temp.seq31');
begin
  return public.submit_public_booking_request(slug, 'cut', s, 'Pat Visitor', em, null, null, 'k31-' || md5(n::text || random()::text), null);
end $f$;
create or replace function pg_temp.listed(slug text, d date, t timestamptz) returns boolean language sql as $f$
  select exists (select 1 from public.get_public_booking_slots(slug, 'cut', d, d) where slot_start = t)
$f$;

do $$
declare
  o1 uuid := 'ffffffff-0000-0000-0000-0000000031a1';
  tz text := 'America/Los_Angeles';
  w1 uuid; w2 uuid; c1 uuid; p1 uuid; c2 uuid; p2 uuid;
  d date := (now() at time zone 'America/Los_Angeles')::date + 10;
  stage text := 'start'; res jsonb; code text; code2 text; rid uuid; r2 uuid; lk jsonb; t10 timestamptz;
begin
  select id, client_id, project_id into w1, c1, p1 from public.booking_workspaces where public_slug = 'mine-barbers-one';
  select id, client_id, project_id into w2, c2, p2 from public.booking_workspaces where public_slug = 'mine-barbers-two';
  update public.booking_workspaces set timezone = tz, maximum_advance_days = 730, minimum_lead_minutes = 0 where id in (w1, w2);
  insert into public.booking_service_definitions(workspace_id, client_id, project_id, service_key, name, duration_minutes) values (w1, c1, p1, 'cut', 'Haircut', 60), (w2, c2, p2, 'cut', 'Haircut', 60);
  insert into public.booking_availability_rules(workspace_id, client_id, project_id, weekday, start_local, end_local) select w1, c1, p1, wd, time '09:00', time '14:00' from generate_series(0, 6) wd;
  insert into public.booking_availability_rules(workspace_id, client_id, project_id, weekday, start_local, end_local) select w2, c2, p2, wd, time '09:00', time '14:00' from generate_series(0, 6) wd;
  t10 := (d + time '10:00') at time zone tz;

  stage := 'grants: anon may call both, nothing else is open';
  if not has_function_privilege('anon', 'public.lookup_my_public_booking(text,text,text)', 'execute') or not has_function_privilege('anon', 'public.cancel_my_public_booking(text,text,text)', 'execute') then raise exception 'anon must be able to use both'; end if;

  stage := 'a request can be looked up with its code and email';
  perform pg_temp.as_user(null);
  res := pg_temp.sub('mine-barbers-one', t10, 'Pat@Synthetic.invalid');
  code := res->>'request_code';
  select id into rid from public.booking_appointment_requests where request_code = code;
  lk := public.lookup_my_public_booking('mine-barbers-one', lower(code), '  pat@synthetic.INVALID ');
  if (lk->>'found') is distinct from 'true' or (lk->>'status_label') is distinct from 'Waiting for the business' or (lk->>'service') is distinct from 'Haircut' or (lk->>'can_cancel') is distinct from 'true' then raise exception 'lookup answer wrong: %', lk; end if;
  if lk ? 'id' or lk ? 'contact_email' or lk ? 'contact_name' or lk ? 'metadata' or lk ? 'notes' or lk ? 'workspace_id' then raise exception 'lookup leaks a field: %', lk; end if;

  stage := 'every mismatch gets the same not-found answer';
  if public.lookup_my_public_booking('mine-barbers-one', code, 'other@synthetic.invalid') <> '{"found": false}'::jsonb then raise exception 'wrong email must not match'; end if;
  if public.lookup_my_public_booking('mine-barbers-one', 'BOOK-000000000000', 'pat@synthetic.invalid') <> '{"found": false}'::jsonb then raise exception 'wrong code must not match'; end if;
  if public.lookup_my_public_booking('mine-barbers-two', code, 'pat@synthetic.invalid') <> '{"found": false}'::jsonb then raise exception 'another business must not see it'; end if;
  if public.lookup_my_public_booking(null, null, null) <> '{"found": false}'::jsonb then raise exception 'nulls must be not-found'; end if;
  if public.lookup_my_public_booking('mine-barbers-one', code, '') <> '{"found": false}'::jsonb then raise exception 'blank email must not match'; end if;
  if not pg_temp.fails(format('select public.cancel_my_public_booking(%L, %L, %L)', 'mine-barbers-one', code, 'other@synthetic.invalid'), 'could not find that booking') then raise exception 'wrong-email cancel'; end if;
  if not pg_temp.fails(format('select public.cancel_my_public_booking(%L, %L, %L)', 'mine-barbers-two', code, 'pat@synthetic.invalid'), 'could not find that booking') then raise exception 'cross-business cancel'; end if;
  if (select status from public.booking_appointment_requests where id = rid) <> 'requested' then raise exception 'a refused cancel changed the request'; end if;

  stage := 'a confirmed booking: cancelling frees the time';
  perform pg_temp.as_user(o1);
  perform public.confirm_my_booking_request(rid);
  perform pg_temp.as_user(null);
  lk := public.lookup_my_public_booking('mine-barbers-one', code, 'pat@synthetic.invalid');
  if (lk->>'status_label') is distinct from 'Confirmed' then raise exception 'confirmed label: %', lk; end if;
  if pg_temp.listed('mine-barbers-one', d, t10) then raise exception 'the confirmed time should be taken'; end if;
  res := public.cancel_my_public_booking('mine-barbers-one', code, 'pat@synthetic.invalid');
  if (res->>'status_label') is distinct from 'Cancelled' then raise exception 'cancel answer: %', res; end if;
  if exists (select 1 from public.booking_confirmed_appointments where request_id = rid and status = 'confirmed') then raise exception 'appointment still confirmed'; end if;
  if not pg_temp.listed('mine-barbers-one', d, t10) then raise exception 'the time must be free again'; end if;
  if (select metadata->>'cancelled_by' from public.booking_appointment_requests where id = rid) is distinct from 'customer' then raise exception 'cancelled_by not recorded'; end if;
  lk := public.lookup_my_public_booking('mine-barbers-one', code, 'pat@synthetic.invalid');
  if (lk->>'status_label') is distinct from 'Cancelled' or (lk->>'can_cancel') is distinct from 'false' then raise exception 'after cancel: %', lk; end if;

  stage := 'cancelling twice is harmless';
  res := public.cancel_my_public_booking('mine-barbers-one', code, 'pat@synthetic.invalid');
  if (res->>'ok') is distinct from 'true' then raise exception 'second cancel: %', res; end if;

  stage := 'an open (never confirmed) request frees its place when cancelled';
  perform pg_temp.as_user(o1);
  perform public.set_my_booking_parallel_slots(1);
  perform pg_temp.as_user(null);
  res := pg_temp.sub('mine-barbers-one', t10, 'sam@synthetic.invalid'); code2 := res->>'request_code';
  if pg_temp.listed('mine-barbers-one', d, t10) then raise exception 'one open request on one place fills it'; end if;
  perform public.cancel_my_public_booking('mine-barbers-one', code2, 'sam@synthetic.invalid');
  if not pg_temp.listed('mine-barbers-one', d, t10) then raise exception 'cancel must free the place'; end if;

  stage := 'a declined request cannot be cancelled here, and shows plain words';
  update public.booking_appointment_requests set created_at = now() - interval '3 days';
  res := pg_temp.sub('mine-barbers-one', t10, 'dee@synthetic.invalid'); code2 := res->>'request_code';
  select id into r2 from public.booking_appointment_requests where request_code = code2;
  perform pg_temp.as_user(o1);
  perform public.update_my_booking_request(r2, 'declined');
  perform pg_temp.as_user(null);
  lk := public.lookup_my_public_booking('mine-barbers-one', code2, 'dee@synthetic.invalid');
  if (lk->>'status_label') is distinct from 'Not accepted' or (lk->>'can_cancel') is distinct from 'false' then raise exception 'declined: %', lk; end if;
  if not pg_temp.fails(format('select public.cancel_my_public_booking(%L, %L, %L)', 'mine-barbers-one', code2, 'dee@synthetic.invalid'), 'cannot be cancelled here') then raise exception 'declined cancel allowed'; end if;

  stage := 'a booking that already started cannot be cancelled here';
  update public.booking_appointment_requests set requested_start_at = now() - interval '1 hour', requested_end_at = now(), status = 'requested' where id = r2;
  if not pg_temp.fails(format('select public.cancel_my_public_booking(%L, %L, %L)', 'mine-barbers-one', code2, 'dee@synthetic.invalid'), 'already started') then raise exception 'past cancel allowed'; end if;
  if (public.lookup_my_public_booking('mine-barbers-one', code2, 'dee@synthetic.invalid')->>'can_cancel') is distinct from 'false' then raise exception 'past can_cancel'; end if;

  stage := 'a request without an email can never be found';
  update public.booking_appointment_requests set contact_email = null, contact_phone = '555-0100' where id = r2;
  if public.lookup_my_public_booking('mine-barbers-one', code2, '') <> '{"found": false}'::jsonb then raise exception 'no-email request matched a blank email'; end if;
exception when others then
  raise exception 'migration 318 test failed at stage "%": %', stage, sqlerrm;
end $$;

rollback;
select 'DRAFT_TEST_OK';

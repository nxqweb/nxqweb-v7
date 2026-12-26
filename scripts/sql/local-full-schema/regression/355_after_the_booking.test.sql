-- Regression test for migration 355 (promoted from draft 83; moving an appointment, came or did not come, cancelling). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
begin;
select set_config('request.jwt.claim.role', 'service_role', true);
insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
 ('eeeeeeee-0000-0000-0000-0000000083a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','after-one@synthetic.invalid','',now(),'{}','{"business_name":"After Barbers","product_family_slug":"business"}'),
 ('eeeeeeee-0000-0000-0000-0000000083a2','00000000-0000-0000-0000-000000000000','authenticated','authenticated','after-two@synthetic.invalid','',now(),'{}','{"business_name":"Other Barbers","product_family_slug":"business"}');
insert into public.projects(client_id, project_name) select c.id, 'After test site' from public.clients c where c.auth_user_id::text like 'eeeeeeee-0000-0000-0000-0000000083a%';
update public.clients set status = 'approved', billing_status = 'active' where auth_user_id::text like 'eeeeeeee-0000-0000-0000-0000000083a%';
insert into public.client_products(client_id, product_family_slug, tier_key, status, source) select c.id, 'booking', 'starter', 'active', 'owner' from public.clients c where c.auth_user_id::text like 'eeeeeeee-0000-0000-0000-0000000083a%' on conflict (client_id, product_family_slug) do nothing;
insert into public.booking_workspaces(client_id, project_id, status, public_slug, public_enabled, display_name)
 select c.id, p.id, 'ready', case when c.auth_user_id::text like '%a1' then 'after-barbers' else 'other-barbers' end, true, case when c.auth_user_id::text like '%a1' then 'After Barbers' else 'Other Barbers' end
 from public.clients c join public.projects p on p.client_id = c.id where c.auth_user_id::text like 'eeeeeeee-0000-0000-0000-0000000083a%';
create function pg_temp.ask(n integer, person uuid default null) returns uuid language sql as $f$
  insert into public.booking_appointment_requests(workspace_id, client_id, project_id, staff_profile_id, idempotency_key, requested_start_at, requested_end_at, timezone, contact_name, contact_email)
  select w.id, w.client_id, w.project_id, person, 'after-test-' || n || coalesce(person::text, ''), date_trunc('hour', now()) + make_interval(days => n), date_trunc('hour', now()) + make_interval(days => n, mins => 30), 'America/Los_Angeles', 'Pat', 'pat' || n || '@synthetic.invalid'
  from public.booking_workspaces w where w.public_slug = 'after-barbers' returning id
$f$;
create function pg_temp.appt(rid uuid) returns public.booking_confirmed_appointments language sql as $f$ select a from public.booking_confirmed_appointments a where a.request_id = rid order by a.created_at desc, a.status = 'confirmed' desc limit 1 $f$;
create function pg_temp.mails(rid uuid) returns text language sql as $f$
  select coalesce(string_agg(subject, ',' order by run_after, subject), '') from public.notification_deliveries where metadata->>'booking_request_id' = rid::text and template_key like 'booking\_customer\_%' and status = 'queued' $f$;
create function pg_temp.look(rid uuid) returns text language sql as $f$
  select public.lookup_my_public_booking('after-barbers', q.request_code, q.contact_email)->>'status_label' from public.booking_appointment_requests q where q.id = rid $f$;
create function pg_temp.must_fail(what text, words text) returns void language plpgsql as $f$
begin
  begin execute what; exception when others then if sqlerrm like '%' || words || '%' then return; end if; raise; end;
  raise exception 'should be refused: %', what;
end $f$;
do $$
declare
  u1 uuid := 'eeeeeeee-0000-0000-0000-0000000083a1'; u2 uuid := 'eeeeeeee-0000-0000-0000-0000000083a2'; ws public.booking_workspaces%rowtype; kim uuid;
  a uuid; b uuid; c uuid; d uuid; k uuid; x public.booking_confirmed_appointments%rowtype; y public.booking_confirmed_appointments%rowtype; at timestamptz; r jsonb; m record; q public.booking_appointment_requests%rowtype; reviews boolean;
begin
  select * into ws from public.booking_workspaces where public_slug = 'after-barbers';
  insert into public.booking_staff_profiles(workspace_id, client_id, project_id, staff_key, display_name, status) values (ws.id, ws.client_id, ws.project_id, 'kim', 'Kim', 'active') returning id into kim;
  a := pg_temp.ask(1); b := pg_temp.ask(2); c := pg_temp.ask(3); d := pg_temp.ask(4); k := pg_temp.ask(5, kim);
  perform set_config('request.jwt.claim.sub', u1::text, true), set_config('request.jwt.claim.role', 'authenticated', true);
  perform public.record_worker_heartbeat('dispatch-notifications', 'provider', 'healthy', '{"email_on":true}', null);
  perform public.confirm_my_booking_request(a); perform public.confirm_my_booking_request(b); perform public.confirm_my_booking_request(c); perform public.confirm_my_booking_request(k);
  x := pg_temp.appt(a);

  -- moved: same length, the request follows, the customer gets one email with the new time instead of the one that had not gone out yet
  at := date_trunc('hour', now()) + interval '6 days 3 hours';
  r := public.move_my_booking_appointment(x.id, at);
  y := pg_temp.appt(a); select * into q from public.booking_appointment_requests where id = a;
  if y.id <> x.id or y.starts_at <> at or y.ends_at <> at + interval '30 minutes' or not y.blocked_during @> at or y.blocked_during @> x.starts_at then raise exception 'moved wrong: %', y; end if;
  if q.requested_start_at <> at or q.requested_end_at <> y.ends_at or (q.metadata->>'first_asked_for')::timestamptz <> x.starts_at or q.status <> 'requested' then raise exception 'the request must follow: %', q; end if;
  if not (r->>'customer_emailed')::boolean or pg_temp.mails(a) <> 'Your appointment has a new time' then raise exception 'one email about the new time: % / %', r, pg_temp.mails(a); end if;
  select * into m from public.notification_deliveries where metadata->>'booking_request_id' = a::text and status = 'queued' and template_key like 'booking\_customer\_%';
  if m.template_key <> 'booking_customer_confirmed' or m.body not like 'After Barbers moved your appointment%New time: %' or m.body like '%synthetic.invalid%' then raise exception 'email: % %', m.template_key, m.body; end if;
  if pg_temp.look(a) <> 'Confirmed' then raise exception 'still confirmed for the customer'; end if;
  -- moved again before it went out: only the newest time is sent; the first wish is kept
  perform public.move_my_booking_appointment(x.id, at + interval '1 hour');
  if pg_temp.mails(a) <> 'Your appointment has a new time' or (select metadata->>'first_asked_for' from public.booking_appointment_requests where id = a)::timestamptz <> x.starts_at then raise exception 'moved twice'; end if;
  if (public.move_my_booking_appointment(x.id, at + interval '1 hour')->>'changed')::boolean then raise exception 'the same time is no change'; end if;
  -- a few minutes later is fine even though it touches its own old time
  perform public.move_my_booking_appointment(x.id, at + interval '70 minutes');

  -- never on top of another one, never into the past
  y := pg_temp.appt(b);
  perform pg_temp.must_fail(format('select public.move_my_booking_appointment(%L, %L)', x.id, y.starts_at + interval '10 minutes'), 'already taken');
  if (pg_temp.appt(a)).starts_at <> at + interval '70 minutes' then raise exception 'a refused move changes nothing'; end if;
  perform pg_temp.must_fail(format('select public.move_my_booking_appointment(%L, %L)', x.id, now() - interval '1 hour'), 'already passed');
  perform pg_temp.must_fail(format('select public.move_my_booking_appointment(%L, null)', x.id), 'already passed');
  perform pg_temp.must_fail(format('select public.move_my_booking_appointment(%L, %L)', x.id, now() + interval '3 years'), 'too far');
  -- two at the same time allowed: the second place gets it; a person keeps their own calendar
  perform public.set_my_booking_parallel_slots(2);
  perform public.move_my_booking_appointment(x.id, y.starts_at);
  if (pg_temp.appt(a)).resource_id = y.resource_id then raise exception 'the second place expected'; end if;
  perform pg_temp.must_fail(format('select public.move_my_booking_appointment(%L, %L)', (pg_temp.appt(c)).id, y.starts_at), 'already taken');
  perform public.move_my_booking_appointment((pg_temp.appt(k)).id, y.starts_at);
  if (pg_temp.appt(k)).resource_id <> kim then raise exception 'Kim keeps the appointment'; end if;

  -- came or not: only after it started. Where draft 43 is applied too, nobody who stayed away is asked for a review
  perform pg_temp.must_fail(format('select public.mark_my_booking_visit(%L, ''no_show'')', y.id), 'not started');
  update public.booking_confirmed_appointments set starts_at = starts_at - interval '9 days', ends_at = ends_at - interval '9 days', blocked_during = tstzrange(starts_at - interval '9 days', ends_at - interval '9 days', '[)') where id = y.id;
  reviews := to_regprocedure('public.list_my_review_asks()') is not null;
  if reviews then execute 'select public.list_my_review_asks()' into r; if not r->'people' @> jsonb_build_array(jsonb_build_object('appointment_id', y.id)) then raise exception 'a finished visit is on the review list'; end if; end if;
  perform public.mark_my_booking_visit(y.id, 'no_show');
  if reviews then execute 'select public.list_my_review_asks()' into r; if r->'people' @> jsonb_build_array(jsonb_build_object('appointment_id', y.id)) then raise exception 'no review from somebody who did not come'; end if; end if;
  perform pg_temp.must_fail(format('select public.mark_my_booking_visit(%L, ''late'')', y.id), 'Choose came');
  perform public.mark_my_booking_visit(y.id, 'came'); perform public.mark_my_booking_visit(y.id, null);
  if (pg_temp.appt(b)).visit_outcome is not null then raise exception 'the note can be taken away'; end if;
  -- did not come and gets a new time: the note is gone
  perform public.mark_my_booking_visit(y.id, 'no_show'); perform public.move_my_booking_appointment(y.id, now() + interval '20 days');
  if (pg_temp.appt(b)).visit_outcome is not null then raise exception 'a new time starts clean'; end if;

  -- the business cancels: the customer reads Cancelled, hears it once, and the request can be opened again
  update public.notification_deliveries set status = 'delivered' where metadata->>'booking_request_id' = c::text;
  perform public.cancel_my_booking_appointment((pg_temp.appt(c)).id);
  if pg_temp.look(c) <> 'Cancelled' or pg_temp.mails(c) <> 'Your appointment is cancelled' or (pg_temp.appt(c)).status <> 'cancelled' then raise exception 'cancelled by the business: % / %', pg_temp.look(c), pg_temp.mails(c); end if;
  perform public.update_my_booking_request(c, 'requested', null);
  if pg_temp.look(c) <> 'Waiting for the business' then raise exception 'opened again'; end if;
  perform public.confirm_my_booking_request(c);
  if pg_temp.look(c) <> 'Confirmed' then raise exception 'confirmed again'; end if;

  -- cancelled by the customer, opened again, then cancelled by the business: now the customer does hear it
  perform public.cancel_my_public_booking('after-barbers', (select request_code from public.booking_appointment_requests where id = d), 'pat4@synthetic.invalid');
  perform public.update_my_booking_request(d, 'requested', 'Called, wants it after all');
  if (select metadata ? 'cancelled_by' or metadata->>'owner_note' is distinct from 'Called, wants it after all' from public.booking_appointment_requests where id = d) then raise exception 'the old cancel must be forgotten, the note kept'; end if;
  perform public.confirm_my_booking_request(d); perform public.cancel_my_booking_appointment((pg_temp.appt(d)).id);
  if pg_temp.mails(d) <> 'Your appointment is cancelled' then raise exception 'told: %', pg_temp.mails(d); end if;
  if public.nxq_staff_about(ws.client_id, 'move_my_booking_appointment', jsonb_build_object('p_appointment_id', x.id)) <> (select request_code from public.booking_appointment_requests where id = a) then raise exception 'the team log names the request'; end if;

  -- another business and visitors
  perform set_config('request.jwt.claim.sub', u2::text, true);
  perform pg_temp.must_fail(format('select public.move_my_booking_appointment(%L, %L)', x.id, now() + interval '8 days'), 'not found');
  perform pg_temp.must_fail(format('select public.mark_my_booking_visit(%L, ''came'')', x.id), 'not found');
  if has_function_privilege('anon', 'public.move_my_booking_appointment(uuid, timestamptz)', 'execute') or has_function_privilege('anon', 'public.mark_my_booking_visit(uuid, text)', 'execute')
     or has_function_privilege('authenticated', 'public.nxq_email_booking_customer(uuid,text)', 'execute') or has_function_privilege('authenticated', 'public.nxq_staff_about(uuid,text,jsonb)', 'execute') then raise exception 'rights'; end if;
  if (select count(*) from public.client_staff_actions where action in ('move_my_booking_appointment', 'mark_my_booking_visit') and area = 'bookings' and level = 'change') <> 2 then raise exception 'staff who handle bookings can use both'; end if;
end $$;
select 'DRAFT_TEST_OK';
rollback;

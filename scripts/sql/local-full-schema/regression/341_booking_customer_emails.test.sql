-- Regression test for migration 341 (promoted from draft 72) (booking emails to customers). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
begin;
select set_config('request.jwt.claim.role', 'service_role', true);
insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
 ('eeeeeeee-0000-0000-0000-0000000072a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','mail-one@synthetic.invalid','',now(),'{}','{"business_name":"Mail Barbers","product_family_slug":"business"}');
insert into public.projects(client_id, project_name) select c.id, 'Mail test site' from public.clients c where c.auth_user_id = 'eeeeeeee-0000-0000-0000-0000000072a1';
update public.clients set status = 'approved', billing_status = 'active' where auth_user_id = 'eeeeeeee-0000-0000-0000-0000000072a1';
insert into public.client_products (client_id, product_family_slug, tier_key, status, source) select c.id, 'booking', 'starter', 'active', 'owner' from public.clients c where c.auth_user_id = 'eeeeeeee-0000-0000-0000-0000000072a1' on conflict (client_id, product_family_slug) do nothing;
insert into public.booking_workspaces(client_id, project_id, status, public_slug, public_enabled, display_name) select c.id, p.id, 'ready', 'mail-barbers', true, 'Mail Barbers' from public.clients c join public.projects p on p.client_id = c.id where c.auth_user_id = 'eeeeeeee-0000-0000-0000-0000000072a1';

create or replace function pg_temp.ask(n integer, mail text) returns uuid language sql as $f$
  insert into public.booking_appointment_requests(workspace_id, client_id, project_id, idempotency_key, requested_start_at, requested_end_at, timezone, contact_name, contact_email, contact_phone, notes)
  select w.id, w.client_id, w.project_id, 'mail-test-' || n, now() + make_interval(days => n), now() + make_interval(days => n, mins => 30), 'America/Los_Angeles', 'Visit https://bad.example now', mail, '555 0100', 'Click https://bad.example' from public.booking_workspaces w where w.public_slug = 'mail-barbers' returning id
$f$;
-- the answers waiting for one request, newest last
create or replace function pg_temp.waiting(rid uuid) returns text language sql as $f$
  select coalesce(string_agg(replace(template_key, 'booking_customer_', ''), ',' order by run_after, template_key), '') from public.notification_deliveries where metadata->>'booking_request_id' = rid::text and template_key like 'booking\_customer\_%' and status = 'queued'
$f$;
create or replace function pg_temp.sent(rid uuid) returns void language sql as $f$
  update public.notification_deliveries set status = 'delivered', created_at = created_at - interval '5 minutes' where metadata->>'booking_request_id' = rid::text and status = 'queued' and template_key like 'booking\_customer\_%'
$f$;
do $$
declare a uuid; b uuid; c uuid; d uuid; e uuid; m record; i integer; x uuid;
begin
  a := pg_temp.ask(1, 'pat@synthetic.invalid'); b := pg_temp.ask(2, 'pat@synthetic.invalid'); c := pg_temp.ask(3, null); d := pg_temp.ask(4, 'pat@synthetic.invalid'); e := pg_temp.ask(5, 'pat@synthetic.invalid');
  if pg_temp.waiting(a) <> '' then raise exception 'filling in the form never sends an email'; end if;
  perform set_config('request.jwt.claim.sub', 'eeeeeeee-0000-0000-0000-0000000072a1', true); perform set_config('request.jwt.claim.role', 'authenticated', true);
  -- the sender does not say that email is on: nothing is promised, nothing is queued
  if public.get_my_booking_customer_emails() <> '{"on":true,"working":false}'::jsonb or public.get_public_booking_emails('mail-barbers') then raise exception 'no promise without a working sender'; end if;
  perform public.update_my_booking_request(b, 'declined', null);
  if pg_temp.waiting(b) <> '' then raise exception 'nothing is queued while email is off'; end if;
  perform public.update_my_booking_request(b, 'requested', null);
  perform public.record_worker_heartbeat('dispatch-notifications', 'provider', 'healthy', '{"email_on":true}', null);
  if public.get_my_booking_customer_emails() <> '{"on":true,"working":true}'::jsonb or not public.get_public_booking_emails(' MAIL-barbers ') or public.get_public_booking_emails('nobody') then raise exception 'working state'; end if;

  perform public.confirm_my_booking_request(a);
  if pg_temp.waiting(a) <> 'confirmed' then raise exception 'confirming sends one email, got %', pg_temp.waiting(a); end if;
  select * into m from public.notification_deliveries where metadata->>'booking_request_id' = a::text and template_key = 'booking_customer_confirmed';
  if m.recipient_reference is not null or m.body like '%synthetic.invalid%' or m.body like '%bad.example%' or m.metadata::text like '%Pat%' or m.recipient_kind <> 'lead' or m.channel <> 'email' or m.run_after <= now() then raise exception 'no address and nothing a visitor typed is stored: %', m.body; end if;
  if m.body not like 'Mail Barbers confirmed your appointment.%Request code: BOOK-%' then raise exception 'body: %', m.body; end if;

  -- a wrong click put right within three minutes: only the last answer goes out
  perform public.update_my_booking_request(a, 'cancelled', null);
  if pg_temp.waiting(a) <> 'cancelled' then raise exception 'only the newest answer waits, got %', pg_temp.waiting(a); end if;
  perform public.update_my_booking_request(a, 'needs_review', null);
  if pg_temp.waiting(a) <> '' then raise exception 'back in progress means no answer yet, got %', pg_temp.waiting(a); end if;

  -- declined, no address, cancelled by the customer
  perform public.update_my_booking_request(b, 'declined', null); perform public.update_my_booking_request(c, 'declined', null);
  if pg_temp.waiting(b) <> 'declined' or pg_temp.waiting(c) <> '' then raise exception 'declined'; end if;
  perform public.confirm_my_booking_request(d); perform pg_temp.sent(d);
  perform public.cancel_my_public_booking('mail-barbers', (select request_code from public.booking_appointment_requests where id = d), 'pat@synthetic.invalid');
  if pg_temp.waiting(d) <> '' then raise exception 'a customer who cancels is not told what they did, got %', pg_temp.waiting(d); end if;
  -- the business cancels only the appointment
  perform public.confirm_my_booking_request(e); perform pg_temp.sent(e);
  select id into x from public.booking_confirmed_appointments where request_id = e and status = 'confirmed'; perform public.cancel_my_booking_appointment(x);
  if pg_temp.waiting(e) <> 'cancelled' then raise exception 'cancelling an appointment is told, got %', pg_temp.waiting(e); end if;

  -- switched off: what waits is dropped and nothing new is added
  if (public.set_my_booking_customer_emails(false)->>'on')::boolean then raise exception 'off'; end if;
  if pg_temp.waiting(e) <> '' or public.get_public_booking_emails('mail-barbers') then raise exception 'off drops what waits'; end if;
  perform public.update_my_booking_request(b, 'requested', null); perform public.update_my_booking_request(b, 'declined', null);
  if pg_temp.waiting(b) <> '' then raise exception 'off means off'; end if;
  perform public.set_my_booking_customer_emails(true);
  -- at most four emails about one request, at most forty a day
  for i in 1..6 loop perform public.update_my_booking_request(b, 'requested', null); perform public.update_my_booking_request(b, 'declined', null); perform pg_temp.sent(b); end loop;
  if (select count(*) from public.notification_deliveries where metadata->>'booking_request_id' = b::text and template_key like 'booking\_customer\_%' and status = 'delivered') <> 4 then raise exception 'four per request'; end if;
  for i in 10..60 loop x := pg_temp.ask(i, 'pat@synthetic.invalid'); perform public.update_my_booking_request(x, 'declined', null); end loop;
  if (select count(*) from public.notification_deliveries where template_key like 'booking\_customer\_%' and status <> 'cancelled' and client_id = (select client_id from public.booking_workspaces where public_slug = 'mail-barbers')) <> 40 then raise exception 'forty a day'; end if;

  if has_function_privilege('anon', 'public.get_my_booking_customer_emails()', 'execute') or has_function_privilege('authenticated', 'public.nxq_email_booking_customer(uuid,text)', 'execute')
     or has_function_privilege('authenticated', 'public.nxq_booking_emails_work(uuid)', 'execute') or not has_function_privilege('anon', 'public.get_public_booking_emails(text)', 'execute') then raise exception 'rights'; end if;
end $$;
select 'DRAFT_TEST_OK';
rollback;

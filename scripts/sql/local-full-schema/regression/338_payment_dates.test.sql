-- Regression test for migration 338 (promoted from draft 69) (payment dates). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
begin;
select set_config('request.jwt.claim.role', 'service_role', true);
insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data)
select ('eeeeeeee-0000-0000-0000-0000000069a' || i)::uuid,'00000000-0000-0000-0000-000000000000','authenticated','authenticated','dates-' || i || '@synthetic.invalid','',now(),'{}',
  jsonb_build_object('business_name','Dates ' || i,'product_family_slug','business','product_tier_key','starter') from generate_series(1,4) i;
insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values ('eeeeeeee-0000-0000-0000-0000000069b9','00000000-0000-0000-0000-000000000000','authenticated','authenticated','dates-owner@synthetic.invalid','',now(),'{}','{}');
insert into public.owner_users(auth_user_id) values ('eeeeeeee-0000-0000-0000-0000000069b9');
create or replace function pg_temp.as_user(uid uuid) returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claim.sub', uid::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', uid::text, 'role', 'authenticated')::text, true);
end $f$;
create or replace function pg_temp.notices(cid uuid, key text) returns bigint language sql as $f$ select count(*) from public.notification_deliveries where client_id = cid and template_key = key and channel = 'in_app' $f$;
create or replace function pg_temp.must_fail(stmt text, expected text) returns void language plpgsql as $f$
begin
  begin execute stmt; exception when others then
    if position(expected in sqlerrm) = 0 then raise exception 'wrong refusal for %: %', stmt, sqlerrm; end if; return;
  end;
  raise exception 'should have been refused: %', stmt;
end $f$;

do $$
declare
  u1 uuid := 'eeeeeeee-0000-0000-0000-0000000069a1'; u2 uuid := 'eeeeeeee-0000-0000-0000-0000000069a2'; ow uuid := 'eeeeeeee-0000-0000-0000-0000000069b9';
  c1 uuid; c2 uuid; c3 uuid; c4 uuid; k uuid := gen_random_uuid(); res jsonb; due timestamptz; ev uuid; fee uuid; fn text; before_count bigint;
begin
  select id into c1 from public.clients where auth_user_id = u1; select id into c2 from public.clients where auth_user_id = u2;
  select id into c3 from public.clients where auth_user_id = 'eeeeeeee-0000-0000-0000-0000000069a3'; select id into c4 from public.clients where auth_user_id = 'eeeeeeee-0000-0000-0000-0000000069a4';
  update public.clients set status = 'approved' where id in (c1, c2, c3, c4);

  -- the day of the month
  if public.nxq_due_day('2027-01-15 05:00+00', 1) <> '2027-02-14 20:00+00' then raise exception 'late evening in California is still the day before'; end if;
  if public.nxq_due_day('2027-01-31 20:00+00', 1) <> '2027-03-01 20:00+00' or public.nxq_due_day('2027-03-01 20:00+00', 12) <> '2028-03-01 20:00+00' then raise exception 'the 31st becomes the first, and stays there'; end if;

  -- who may call it, and what is refused
  perform pg_temp.as_user(u1);
  perform pg_temp.must_fail(format('select public.owner_record_payment(%L, %L, 50, ''Zelle'')', c1, k), 'Owner access required');
  perform pg_temp.must_fail('select public.owner_payment_dates()', 'Owner access required');
  perform pg_temp.must_fail(format('select public.owner_set_next_payment(%L, current_date + 5, false)', c1), 'Owner access required');
  perform pg_temp.as_user(ow);
  perform pg_temp.must_fail(format('select public.owner_record_payment(%L, %L, 0, ''Zelle'')', c1, k), 'more than 0');
  perform pg_temp.must_fail(format('select public.owner_record_payment(%L, %L, 50, ''Bitcoin'')', c1, k), 'how the money arrived');
  perform pg_temp.must_fail(format('select public.owner_record_payment(%L, %L, 50, ''Zelle'', 50)', c1, k), 'less than the payment');
  perform pg_temp.must_fail(format('select public.owner_record_payment(%L, %L, 50, ''Zelle'', 0, 13)', c1, k), '1 to 12 months');
  perform pg_temp.must_fail(format('select public.owner_record_payment(%L, %L, 50, ''Zelle'', 0, 1, ''<b>'')', c1, k), 'plain text');

  -- a first payment switches the plan on, gives a date, and pressing twice adds nothing
  res := public.owner_record_payment(c1, k, 54.13, 'Zelle', 4.13);
  if res->>'billing_status' <> 'active' or (res->>'next_payment_at')::timestamptz <> public.nxq_due_day(now(), 1) then raise exception 'first payment: %', res; end if;
  res := public.owner_record_payment(c1, k, 54.13, 'Zelle', 4.13);
  if res->>'already_applied' <> 'true' or (select count(*) from public.payment_records where client_id = c1) <> 1 then raise exception 'the same payment must be saved once'; end if;
  if pg_temp.notices(c1, 'billing_payment_succeeded') <> 1 or not exists (select 1 from public.notification_deliveries where client_id = c1 and template_key = 'billing_payment_succeeded' and body like '%$50.00 plus $4.13 sales tax%') then raise exception 'one receipt with its tax'; end if;
  if (select next_charge_at from public.billing_subscriptions where client_id = c1) is not null then raise exception 'a client who pays by hand must not reach the automatic charger'; end if;

  -- the next month on time, for a client who is not late (this used to be refused), and three months at once
  due := (select billing_due_at from public.clients where id = c1);
  perform public.owner_record_payment(c1, gen_random_uuid(), 50, 'Cash');
  if (select billing_due_at from public.clients where id = c1) <> public.nxq_due_day(due, 1) then raise exception 'an early payment moves on from the old date'; end if;
  due := (select billing_due_at from public.clients where id = c1);
  perform public.owner_record_payment(c1, gen_random_uuid(), 150, 'Check', 0, 3);
  if (select billing_due_at from public.clients where id = c1) <> public.nxq_due_day(due, 3) then raise exception 'three months move it three months'; end if;
  perform pg_temp.as_user(u1);
  res := public.current_client_payment_receipts();
  if jsonb_array_length(res) <> 3 or not exists (select 1 from jsonb_array_elements(res) r where (r->>'paid_until')::timestamptz = public.nxq_due_day(due, 3) and r->>'kind' = 'plan') then raise exception 'receipts say what they cover: %', res; end if;

  -- the daily check: soon, due, late, each once
  perform set_config('request.jwt.claim.role', 'service_role', true);
  update public.clients set billing_due_at = now() + interval '4 days' where id = c1; perform public.nxq_check_payment_dates();
  if pg_temp.notices(c1, 'billing_payment_due_soon') <> 0 then raise exception 'four days before is too early'; end if;
  update public.clients set billing_due_at = now() + interval '2 days' where id = c1; perform public.nxq_check_payment_dates(); perform public.nxq_check_payment_dates();
  if pg_temp.notices(c1, 'billing_payment_due_soon') <> 1 then raise exception 'one early reminder'; end if;
  update public.clients set billing_due_at = now() - interval '1 hour' where id = c1; perform public.nxq_check_payment_dates(); perform public.nxq_check_payment_dates();
  if pg_temp.notices(c1, 'billing_payment_due') <> 1 or (select billing_status::text from public.clients where id = c1) <> 'active' then raise exception 'one notice on the day, and not late yet'; end if;
  update public.clients set billing_due_at = now() - interval '5 days 1 hour' where id = c1; perform public.nxq_check_payment_dates(); perform public.nxq_check_payment_dates();
  if (select billing_status::text from public.clients where id = c1) <> 'past_due' or pg_temp.notices(c1, 'billing_past_due_reminder') <> 1 or pg_temp.notices(c1, 'account_owner_payment_late') <> 1 then raise exception 'late after five days, told once each'; end if;
  update public.clients set billing_overdue_since = now() - interval '6 days' where id = c1; perform public.nxq_check_payment_dates(); perform public.nxq_check_payment_dates();
  if pg_temp.notices(c1, 'billing_past_due_reminder') <> 2 then raise exception 'one more reminder on the fifth day'; end if;
  update public.clients set billing_overdue_since = now() - interval '15 days' where id = c1; perform public.advance_billing_grace_period(); perform public.nxq_check_payment_dates(); perform public.nxq_check_payment_dates();
  if (select billing_status::text from public.clients where id = c1) <> 'freeze_review' or pg_temp.notices(c1, 'billing_freeze_review_owner_attention') <> 1 then raise exception 'after the fourteen days the owner is asked once, nothing is stopped'; end if;
  -- paying makes it right again, from the old date
  due := (select billing_due_at from public.clients where id = c1);
  perform pg_temp.as_user(ow);
  perform public.owner_record_payment(c1, gen_random_uuid(), 50, 'Zelle');
  if (select billing_status::text || (billing_due_at = public.nxq_due_day(due, 1)) || (billing_overdue_since is null) from public.clients where id = c1) <> 'activetruetrue' then raise exception 'a late payment restores the plan and keeps the day'; end if;
  update public.clients set billing_due_at = now() - interval '70 days' where id = c1;
  perform public.owner_record_payment(c1, gen_random_uuid(), 50, 'Zelle');
  if (select billing_due_at from public.clients where id = c1) <> public.nxq_due_day(now(), 1) then raise exception 'after a long gap the month starts on the day they paid'; end if;

  -- the pay card: hidden while nothing is due, shown in the last week, never with the link that starts a monthly card payment
  perform public.owner_plan_payment_settings('{"starter_url":"https://buy.stripe.com/starter123"}');
  perform pg_temp.as_user(u1);
  if public.current_client_payment_options()->>'payment_due' <> 'false' then raise exception 'nothing is due for a month'; end if;
  update public.clients set billing_due_at = now() + interval '6 days' where id = c1;
  res := public.current_client_payment_options();
  if res->>'payment_due' <> 'true' or res->>'pay_url' is not null then raise exception 'in the last week the client sees what is due, without the monthly link: %', res; end if;
  perform pg_temp.as_user(ow);

  -- a client who pays by card through Stripe: no reminder ever, the owner is told once when nothing was seen
  perform public.owner_record_payment(c2, gen_random_uuid(), 50, 'Stripe payment link');
  perform set_config('request.jwt.claim.role', 'service_role', true);
  update public.clients set billing_due_at = now() - interval '6 days' where id = c2; perform public.nxq_check_payment_dates(); perform public.nxq_check_payment_dates();
  if (select billing_status::text from public.clients where id = c2) <> 'active' or pg_temp.notices(c2, 'account_owner_payment_missing') <> 1
     or exists (select 1 from public.notification_deliveries where client_id = c2 and template_key ~ '^billing_(payment_due|past_due)') then raise exception 'a card client is never reminded'; end if;
  perform pg_temp.as_user(u2);
  if public.current_client_payment_options()->>'payment_due' <> 'false' then raise exception 'a card client never sees the pay card'; end if;
  perform set_config('request.jwt.claim.role', 'service_role', true);
  due := (select billing_due_at from public.clients where id = c2);
  insert into public.billing_provider_events(provider_key, provider_event_id, client_id, event_type, amount, currency, occurred_at) values ('stripe', 'evt_dates_0', c2, 'payment_succeeded', 12, 'USD', now() - interval '2 hours') returning id into ev;
  perform public.apply_verified_billing_provider_event(ev);
  if (select billing_due_at from public.clients where id = c2) <> due then raise exception 'a small extra amount is not a month'; end if;
  update public.payment_records set created_at = now() - interval '36 days' where client_id = c2;
  insert into public.billing_provider_events(provider_key, provider_event_id, client_id, event_type, amount, currency, occurred_at) values ('stripe', 'evt_dates_1', c2, 'payment_succeeded', 50, 'USD', now() - interval '1 hour') returning id into ev;
  perform public.apply_verified_billing_provider_event(ev); perform public.apply_verified_billing_provider_event(ev);
  if (select billing_due_at from public.clients where id = c2) <> public.nxq_due_day(due, 1) then raise exception 'a confirmed card payment moves the date once'; end if;
  perform pg_temp.as_user(ow);
  perform public.owner_record_payment(c2, gen_random_uuid(), 50, 'Stripe payment link');
  if (select billing_due_at from public.clients where id = c2) <> public.nxq_due_day(due, 1) then raise exception 'the same money recorded by hand must not move it again'; end if;

  -- a one-time amount for a plan change: shown until paid, never a month, never switches a plan on
  perform public.owner_set_next_payment(c3, current_date + 20, false);
  perform pg_temp.as_user('eeeeeeee-0000-0000-0000-0000000069a3');
  perform public.request_client_plan_change('business', 'growth', null);
  perform pg_temp.as_user(ow);
  perform public.resolve_client_plan_change((select id from public.owner_approval_requests where client_id = c3 and request_type = 'client_plan_change'), 'accepted', 'Approved', 33.33, null);
  select id into fee from public.client_plan_change_requests where client_id = c3;
  perform pg_temp.must_fail(format('select public.owner_record_payment(%L, gen_random_uuid(), 33.33, ''Zelle'', 0, 1, null, %L)', c1, fee), 'no such one-time amount');
  perform pg_temp.as_user('eeeeeeee-0000-0000-0000-0000000069a3');
  res := public.current_client_next_payment();
  if (res->'one_time'->0->>'amount')::numeric <> 33.33 or res->>'pays_by_itself' <> 'false' then raise exception 'the client sees the one-time amount: %', res; end if;
  perform pg_temp.as_user(ow);
  due := (select billing_due_at from public.clients where id = c3);
  res := public.owner_record_payment(c3, gen_random_uuid(), 33.33, 'Zelle', 0, 1, null, fee);
  if (select billing_status::text from public.clients where id = c3) = 'active' or (select billing_due_at from public.clients where id = c3) <> due then raise exception 'a one-time payment is not a month and switches nothing on: %', res; end if;
  perform pg_temp.must_fail(format('select public.owner_record_payment(%L, gen_random_uuid(), 33.33, ''Zelle'', 0, 1, null, %L)', c3, fee), 'already marked as paid');
  perform pg_temp.as_user('eeeeeeee-0000-0000-0000-0000000069a3');
  if jsonb_array_length(public.current_client_next_payment()->'one_time') <> 0 or public.current_client_payment_receipts()->0->>'kind' <> 'one_time' then raise exception 'a paid one-time amount is gone from the list and has its receipt'; end if;

  -- left alone: no date, free of charge, paused, cancelled
  perform set_config('request.jwt.claim.role', 'service_role', true);
  update public.clients set billing_status = 'active', billing_due_at = null where id = c4;
  select count(*) into before_count from public.notification_deliveries where client_id = c4 and template_key ~ 'payment|past_due|freeze';
  perform public.nxq_check_payment_dates();
  update public.clients set billing_due_at = now() - interval '9 days', billing_provider = 'complimentary' where id = c4; perform public.nxq_check_payment_dates();
  update public.clients set billing_provider = 'manual', paused_at = now() where id = c4; perform public.nxq_check_payment_dates();
  update public.clients set paused_at = null, cancelled_at = now() where id = c4; perform public.nxq_check_payment_dates();
  if (select billing_status::text from public.clients where id = c4) <> 'active' or (select count(*) from public.notification_deliveries where client_id = c4 and template_key ~ 'payment|past_due|freeze') <> before_count then raise exception 'these clients must be left alone'; end if;
  perform pg_temp.as_user(ow);
  perform pg_temp.must_fail(format('select public.owner_record_payment(%L, gen_random_uuid(), 50, ''Zelle'')', c4), 'cancelled');
  perform pg_temp.must_fail(format('select public.owner_set_next_payment(%L, current_date - 9, false)', c1), 'Choose a day');
  if (select count(*) from jsonb_array_elements(public.owner_payment_dates()) r where (r->>'client_id')::uuid in (c1, c2)) <> 2 or exists (select 1 from jsonb_array_elements(public.owner_payment_dates()) r where (r->>'client_id')::uuid = c4) then raise exception 'the owner list shows paying clients only'; end if;

  foreach fn in array array['public.owner_record_payment(uuid,uuid,numeric,text,numeric,integer,text,uuid)', 'public.owner_payment_dates()', 'public.owner_set_next_payment(uuid,date,boolean)', 'public.current_client_next_payment()', 'public.current_client_payment_receipts()'] loop
    if has_function_privilege('anon', fn, 'execute') or not has_function_privilege('authenticated', fn, 'execute') then raise exception 'wrong grants on %', fn; end if;
  end loop;
  foreach fn in array array['public.nxq_check_payment_dates()', 'public.nxq_move_due_date(uuid,timestamptz,integer)', 'public.nxq_client_pays_by_itself(uuid)', 'public.nxq_open_one_time_amounts(uuid)', 'public.nxq_payment_date_notice(uuid,text,text,text,text,text)'] loop
    if has_function_privilege('authenticated', fn, 'execute') or has_function_privilege('anon', fn, 'execute') then raise exception 'clients must not call %', fn; end if;
  end loop;
end $$;
select 'DRAFT_TEST_OK';
rollback;

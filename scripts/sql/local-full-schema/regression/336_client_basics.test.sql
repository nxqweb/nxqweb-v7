-- Regression test for migration 336 (promoted from draft 55) (forms stay on during updates, notices to the owner and the client, how to pay, receipts). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
begin;
select set_config('request.jwt.claim.role', 'service_role', true);
insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
 ('eeeeeeee-0000-0000-0000-0000000054a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','basics-one@synthetic.invalid','',now(),'{}','{"business_name":"Basics One","product_family_slug":"business","product_tier_key":"starter"}'),
 ('eeeeeeee-0000-0000-0000-0000000054a2','00000000-0000-0000-0000-000000000000','authenticated','authenticated','basics-two@synthetic.invalid','',now(),'{}','{"business_name":"Basics Two","product_family_slug":"business","product_tier_key":"growth"}'),
 ('eeeeeeee-0000-0000-0000-0000000054a9','00000000-0000-0000-0000-000000000000','authenticated','authenticated','basics-owner@synthetic.invalid','',now(),'{}','{}');
insert into public.owner_users(auth_user_id) values ('eeeeeeee-0000-0000-0000-0000000054a9');

create or replace function pg_temp.as_user(uid uuid) returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claim.sub', uid::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', uid::text, 'role', 'authenticated')::text, true);
end $f$;
create or replace function pg_temp.notices(cid uuid, key text) returns bigint language sql as $f$ select count(*) from public.notification_deliveries where client_id = cid and template_key = key $f$;
create or replace function pg_temp.must_fail(stmt text, expected text) returns void language plpgsql as $f$
begin
  begin execute stmt; exception when others then
    if position(expected in sqlerrm) = 0 then raise exception 'wrong refusal for %: %', stmt, sqlerrm; end if; return;
  end;
  raise exception 'should have been refused: %', stmt;
end $f$;

do $$
declare
  u1 uuid := 'eeeeeeee-0000-0000-0000-0000000054a1'; u2 uuid := 'eeeeeeee-0000-0000-0000-0000000054a2'; ow uuid := 'eeeeeeee-0000-0000-0000-0000000054a9';
  c1 uuid; c2 uuid; p1 uuid; pay uuid; ev uuid; res jsonb; n text; fn text;
begin
  select id into c1 from public.clients where auth_user_id = u1;
  select id into c2 from public.clients where auth_user_id = u2;

  -- 2 and 3: notices
  if pg_temp.notices(c1, 'account_owner_new_signup') <> 1 then raise exception 'a signup must tell the owner once'; end if;
  perform pg_temp.as_user(u1);
  perform public.send_client_portal_message('[Activation request] I have paid for my plan.');
  perform public.send_client_portal_message('[Activation request] I have paid for my plan.');
  perform public.send_client_portal_message('[Payment request] How do I pay?');
  perform public.send_client_portal_message('[Cancellation request] I would like to cancel my plan.');
  perform public.send_client_portal_message('Hello');
  perform public.send_client_portal_message('Hello again');
  foreach n in array array['account_owner_client_paid', 'account_owner_payment_link', 'account_owner_cancel_request', 'account_owner_client_message'] loop
    if pg_temp.notices(c1, n) <> 1 then raise exception '% must be written exactly once, got %', n, pg_temp.notices(c1, n); end if;
  end loop;
  if exists (select 1 from public.notification_deliveries where client_id = c1 and body like '%Hello%') then raise exception 'a notice must never repeat what the client typed'; end if;
  if pg_temp.notices(c1, 'account_team_message') <> 0 then raise exception 'a client message is not a team message'; end if;
  perform pg_temp.as_user(ow);
  perform public.send_owner_portal_reply(c1, 'Thanks, looking now');
  perform public.request_targeted_more_info(c1, 'services', 'Services', 'Please list your prices');
  if pg_temp.notices(c1, 'account_team_message') <> 1 or pg_temp.notices(c1, 'account_more_info_needed') <> 1 then raise exception 'the client must be told about a reply and about a question'; end if;
  if exists (select 1 from public.notification_deliveries where client_id = c1 and template_key like 'account_owner%' and recipient_kind <> 'owner')
     or exists (select 1 from public.notification_deliveries where client_id = c1 and template_key in ('account_team_message', 'account_more_info_needed') and recipient_kind <> 'client') then raise exception 'a notice went to the wrong side'; end if;
  insert into public.owner_approval_requests(client_id, title, summary, request_type, status) values (c1, 'Setup', 'Setup', 'website_setup_review', 'pending'), (c2, 'Setup', 'Setup', 'website_setup_review', 'accepted');
  if pg_temp.notices(c1, 'account_owner_setup_sent') <> 1 or pg_temp.notices(c2, 'account_owner_setup_sent') <> 0 then raise exception 'only a setup that waits for the owner is announced'; end if;

  -- 4: how to pay
  perform pg_temp.as_user(u1);
  perform pg_temp.must_fail('select public.owner_plan_payment_settings()', 'Owner access required');
  perform pg_temp.must_fail(format('select public.owner_set_payment_tax(%L, 1)', gen_random_uuid()), 'Owner access required');
  res := public.current_client_payment_options();
  if res->>'payment_due' <> 'true' or (res->>'amount')::numeric <> 50 or res->>'pay_url' is not null or coalesce(res->>'reference', '') = '' then raise exception 'an unpaid client sees the price, and no link before one is saved: %', res; end if;
  perform pg_temp.as_user(ow);
  perform pg_temp.must_fail($q$select public.owner_plan_payment_settings('{"starter_url":"https://buy.stripe.com.evil.example/abc123"}')$q$, 'Use a Stripe payment link');
  perform pg_temp.must_fail($q$select public.owner_plan_payment_settings('{"pay_note":"<b>hi</b>"}')$q$, 'Use a Stripe payment link');
  perform public.owner_plan_payment_settings('{"starter_url":" https://buy.stripe.com/starter123 ","growth_url":"https://buy.stripe.com/growth123","pay_note":"Zelle works too."}');
  perform pg_temp.as_user(u1);
  res := public.current_client_payment_options();
  if res->>'pay_url' is distinct from 'https://buy.stripe.com/starter123' or res->>'pay_note' is distinct from 'Zelle works too.' then raise exception 'the starter client gets the starter link: %', res; end if;
  perform pg_temp.as_user(u2);
  if public.current_client_payment_options()->>'pay_url' is distinct from 'https://buy.stripe.com/growth123' then raise exception 'the growth client gets the growth link'; end if;
  update public.clients set billing_status = 'past_due' where id = c2;
  res := public.current_client_payment_options();
  if res->>'payment_due' <> 'true' or res->>'pay_url' is not null then raise exception 'a late client is told what is due but never gets a link that starts a second monthly payment: %', res; end if;
  update public.clients set billing_status = 'not_configured' where id = c2;
  update public.clients set monthly_price = 80 where id = c2;
  if public.current_client_payment_options()->>'pay_url' is not null then raise exception 'a special price must never get the list-price link'; end if;

  -- payments, tax and receipts
  perform pg_temp.as_user(ow);
  pay := (public.owner_record_first_payment(c1, 54.13, 'Zelle', null)->>'payment_record_id')::uuid;
  perform public.owner_set_payment_tax(pay, 4.13);
  perform pg_temp.must_fail(format('select public.owner_set_payment_tax(%L, 54.13)', pay), 'less than the payment');
  perform pg_temp.must_fail(format('select public.owner_set_payment_tax(%L, -1)', pay), 'must be 0 or more');
  if pg_temp.notices(c1, 'billing_payment_succeeded') <> 1 then raise exception 'a payment by hand must tell the client once'; end if;
  if not exists (select 1 from public.notification_deliveries where client_id = c1 and template_key = 'billing_payment_succeeded' and body like '%$54.13 on %($50.00 plus $4.13 sales tax)%R-' || upper(left(replace(pay::text, '-', ''), 8)) || '%') then raise exception 'the notice is the receipt: amount, tax, day and number'; end if;
  perform pg_temp.as_user(u1);
  if public.current_client_payment_options()->>'payment_due' <> 'false' then raise exception 'a paid client is not asked to pay'; end if;
  res := public.current_client_payment_receipts();
  if jsonb_array_length(res) <> 1 or (res->0->>'amount')::numeric <> 54.13 or (res->0->>'tax_amount')::numeric <> 4.13 or res->0 ? 'note' then raise exception 'one receipt with its tax and no owner note: %', res; end if;
  perform pg_temp.as_user(u2);
  if jsonb_array_length(public.current_client_payment_receipts()) <> 0 then raise exception 'nobody sees another client''s receipts'; end if;

  -- a payment Stripe confirmed: a receipt for the client, a notice for the owner, once; the same money recorded by hand is not listed twice
  perform set_config('request.jwt.claim.role', 'service_role', true);
  insert into public.billing_provider_events(provider_key, provider_event_id, client_id, event_type, amount, currency, occurred_at) values ('stripe', 'evt_basics_1', c2, 'payment_succeeded', 100, 'USD', now() - interval '2 hours') returning id into ev;
  perform public.apply_verified_billing_provider_event(ev);
  perform public.apply_verified_billing_provider_event(ev);
  insert into public.billing_provider_events(provider_key, provider_event_id, client_id, event_type, amount, currency, occurred_at) values ('stripe', 'evt_basics_2', c2, 'payment_failed', 100, 'USD', now() - interval '1 hour') returning id into ev;
  perform public.apply_verified_billing_provider_event(ev);
  if pg_temp.notices(c2, 'billing_payment_succeeded') <> 1 or pg_temp.notices(c2, 'account_owner_payment_received') <> 1 or pg_temp.notices(c2, 'billing_payment_failed') <> 1 then raise exception 'a confirmed payment and a failed one must each be told once'; end if;
  perform pg_temp.as_user(u2);
  if jsonb_array_length(public.current_client_payment_receipts()) <> 1 then raise exception 'a card payment has a receipt too'; end if;
  insert into public.payment_records(client_id, provider, status, amount) values (c2, 'manual', 'active', 100);
  if jsonb_array_length(public.current_client_payment_receipts()) <> 1 then raise exception 'the same money must not be listed twice'; end if;

  -- 1: the contact form
  perform set_config('request.jwt.claim.role', 'service_role', true);
  update public.clients set status = 'approved' where id = c1;
  select id into p1 from public.projects where client_id = c1 limit 1;
  if p1 is null then insert into public.projects(client_id, project_name) values (c1, 'Basics site') returning id into p1; end if;
  insert into public.business_lead_forms(client_id, project_id, status) values (c1, p1, 'paused');
  insert into public.project_deployment_configs(project_id, client_id, last_deployment_status) values (p1, c1, 'building');
  if (select status from public.business_lead_forms where project_id = p1) <> 'paused' then raise exception 'a site that was never live keeps its form off'; end if;
  update public.project_deployment_configs set production_url = 'https://basics.example', last_deployment_status = 'published' where project_id = p1;
  foreach n in array array['building', 'failed', 'building', 'published'] loop
    update public.project_deployment_configs set last_deployment_status = n where project_id = p1;
    if (select status || allowed_origins::text from public.business_lead_forms where project_id = p1) <> 'active{https://basics.example}' then raise exception 'the form must stay on while the status is %', n; end if;
  end loop;
  update public.project_deployment_configs set last_deployment_status = 'not_configured' where project_id = p1;
  if (select status from public.business_lead_forms where project_id = p1) <> 'paused' then raise exception 'a site that is gone turns its form off'; end if;

  -- who may call what
  foreach fn in array array['public.owner_plan_payment_settings(jsonb)', 'public.current_client_payment_options()', 'public.current_client_payment_receipts()', 'public.owner_set_payment_tax(uuid,numeric)'] loop
    if has_function_privilege('anon', fn, 'execute') or not has_function_privilege('authenticated', fn, 'execute') then raise exception 'wrong grants on %', fn; end if;
  end loop;
  foreach fn in array array['public.nxq_account_notice(uuid,text,text,text,text,interval)', 'public.nxq_notify_client_message()', 'public.nxq_site_stays_live(text,text)', 'public.nxq_notify_provider_payment()', 'public.nxq_receipt_text(numeric,numeric,text,timestamptz,uuid)'] loop
    if has_function_privilege('authenticated', fn, 'execute') then raise exception 'clients must not call %', fn; end if;
  end loop;
  if has_table_privilege('authenticated', 'public.plan_payment_settings', 'select') then raise exception 'the settings table is reached only through its functions'; end if;
end $$;
select 'DRAFT_TEST_OK';
rollback;

-- Regression test for draft 86 (the first card payment switches the plan on). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
begin;
select set_config('request.jwt.claim.role', 'service_role', true);
insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data)
select ('eeeeeeee-0000-0000-0000-0000000086a' || i)::uuid,'00000000-0000-0000-0000-000000000000','authenticated','authenticated','firstpay-' || i || '@synthetic.invalid','',now(),'{}',
  jsonb_build_object('business_name','First pay ' || i,'product_family_slug','business','product_tier_key','starter') from generate_series(1,5) i;
create or replace function pg_temp.as_user(uid uuid) returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claim.sub', uid::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', uid::text, 'role', 'authenticated')::text, true);
end $f$;
create or replace function pg_temp.as_server() returns void language sql as $f$ select set_config('request.jwt.claim.role', 'service_role', true), set_config('request.jwt.claims', '{"role":"service_role"}', true) $f$;
create or replace function pg_temp.notices(cid uuid, key text) returns bigint language sql as $f$ select count(*) from public.notification_deliveries where client_id = cid and template_key = key and channel = 'in_app' $f$;
create or replace function pg_temp.look(res jsonb, why text) returns void language plpgsql as $f$
begin
  if res->>'outcome' <> 'needs_look' or res->>'reason' <> why then raise exception 'expected a look because of %, got %', why, res; end if;
end $f$;

do $$
declare
  u uuid[]; c uuid[]; res jsonb; code text; other text; ev uuid; fn text; n integer; opened integer := (select count(*) from public.automation_escalations where escalation_type = 'plan_payment_needs_look');
  t timestamptz := date_trunc('second', now() - interval '3 hours');
begin
  for i in 1..5 loop
    u[i] := ('eeeeeeee-0000-0000-0000-0000000086a' || i)::uuid; c[i] := (select k.id from public.clients k where k.auth_user_id = u[i]);
    update public.clients set billing_status = 'activation_pending', monthly_price = 50, client_code = 'TER-TEST' || i where id = c[i];
  end loop;
  update public.product_family_tiers set monthly_price = 50 where id = (select product_tier_id from public.clients where id = c[1]);
  update public.plan_payment_settings set starter_url = 'https://buy.stripe.com/test_firstpay' where singleton;

  -- the pay code: with the link only, always the same, different for everybody, and not readable anywhere else
  perform pg_temp.as_user(u[1]); res := public.current_client_payment_options(); code := res->>'reference';
  if res->>'pay_url' is null or code !~ '^TER-TEST1-[0-9a-f]{32}$' or public.current_client_payment_options()->>'reference' <> code or (res->>'by_itself')::boolean then raise exception 'a pay code with the link, and no promise before it worked once: %', res; end if;
  perform pg_temp.as_user(u[2]); other := public.current_client_payment_options()->>'reference';
  if right(other, 32) = right(code, 32) then raise exception 'codes must differ'; end if;
  begin perform public.nxq_connect_paying_client(code, 'cus_firstpay01', 50, 'USD', 'cs_test_firstpay1'); raise exception 'open'; exception when others then if sqlerrm not like '%ervice-role%' then raise; end if; end;

  -- whatever does not fit: nothing is switched on, one open item for each payment page
  perform pg_temp.as_server();
  perform pg_temp.look(public.nxq_connect_paying_client(null, 'cus_firstpay01', 50, 'usd', 'cs_test_look0001'), 'unknown');
  perform pg_temp.look(public.nxq_connect_paying_client('TER-TEST1-' || repeat('0', 32), 'cus_firstpay01', 50, 'usd', 'cs_test_look0002'), 'unknown');
  perform pg_temp.look(public.nxq_connect_paying_client('TER-TEST2-' || right(code, 32), 'cus_firstpay01', 50, 'usd', 'cs_test_look0003'), 'unknown');
  perform pg_temp.look(public.nxq_connect_paying_client(code, 'cus_firstpay01', 25, 'usd', 'cs_test_look0004'), 'amount');
  perform pg_temp.look(public.nxq_connect_paying_client(code, 'cus_firstpay01', 25, 'usd', 'cs_test_look0004'), 'amount');
  perform pg_temp.look(public.nxq_connect_paying_client(code, 'cus_firstpay01', 50, 'eur', 'cs_test_look0005'), 'amount');
  perform pg_temp.as_user(u[5]); other := public.current_client_payment_options()->>'reference'; perform pg_temp.as_server();
  update public.clients set billing_status = 'cancelled' where id = c[5];
  perform pg_temp.look(public.nxq_connect_paying_client(other, 'cus_firstpay05', 50, 'usd', 'cs_test_look0006'), 'client_closed');
  select count(*) - opened into n from public.automation_escalations where escalation_type = 'plan_payment_needs_look';
  if n <> 6 or exists (select 1 from public.billing_provider_customer_links where client_id = any(c)) or (select billing_status::text from public.clients where id = c[1]) <> 'activation_pending' then raise exception 'six items and nothing changed, got %', n; end if;

  -- the real thing: connected, and the payment (with tax) switches the plan on, with one receipt and a next date
  res := public.nxq_connect_paying_client(code, 'cus_firstpay01', 50, 'usd', 'cs_test_firstpay1');
  if res->>'outcome' <> 'connected' or (res->>'client_id')::uuid <> c[1] or (public.nxq_connect_paying_client(code, 'cus_firstpay01', 50, 'usd', 'cs_test_firstpay1')->>'already')::boolean is not true then raise exception 'connected, also when Stripe repeats itself: %', res; end if;
  insert into public.billing_provider_events(provider_key, provider_event_id, client_id, event_type, amount, tax_amount, currency, occurred_at, normalized_payload)
  values ('stripe', 'evt_first_1', c[1], 'payment_succeeded', 54.13, 4.13, 'USD', t, '{"invoice_id":"in_firstpay1"}') returning id into ev;
  perform public.apply_verified_billing_provider_event(ev);
  if (select billing_status::text || billing_auto_pay from public.clients where id = c[1]) <> 'activetrue' or (select billing_due_at from public.clients where id = c[1]) is null or pg_temp.notices(c[1], 'billing_payment_succeeded') <> 1
     or not exists (select 1 from public.notification_deliveries where client_id = c[1] and template_key = 'billing_payment_succeeded' and body like '%$54.13%$4.13 sales tax%') then raise exception 'plan on, next date, one notice with the tax'; end if;
  begin
    insert into public.billing_provider_events(provider_key, provider_event_id, client_id, event_type, amount, occurred_at, normalized_payload) values ('stripe', 'evt_first_2', c[1], 'payment_succeeded', 54.13, t, '{"invoice_id":"in_firstpay1"}');
    raise exception 'the same invoice must not count twice';
  exception when unique_violation then null; end;
  perform pg_temp.as_user(u[1]); res := public.current_client_payment_receipts();
  if jsonb_array_length(res) <> 1 or (res->0->>'tax_amount')::numeric <> 4.13 or public.current_client_payment_options()->>'payment_due' <> 'false' then raise exception 'one receipt with its tax, nothing due: %', res; end if;
  perform pg_temp.as_user(u[2]); res := public.current_client_payment_options(); other := res->>'reference';
  if not (res->>'by_itself')::boolean then raise exception 'after it worked once the next client may be told'; end if;

  -- somebody else's card, and a second monthly payment
  perform pg_temp.as_server();
  perform pg_temp.look(public.nxq_connect_paying_client(other, 'cus_firstpay01', 50, 'usd', 'cs_test_look0007'), 'customer_taken');
  perform pg_temp.look(public.nxq_connect_paying_client(code, 'cus_firstpay99', 50, 'usd', 'cs_test_look0008'), 'second_subscription');

  -- messages in the same second, in the other order: the plan is on and the money still counts; an old payment never undoes a newer failure or a cancellation
  insert into public.billing_provider_events(provider_key, provider_event_id, client_id, event_type, occurred_at) values ('stripe', 'evt_first_3', c[2], 'subscription_active', t) returning id into ev;
  perform public.apply_verified_billing_provider_event(ev);
  insert into public.billing_provider_events(provider_key, provider_event_id, client_id, event_type, amount, currency, occurred_at) values ('stripe', 'evt_first_4', c[2], 'payment_succeeded', 50, 'USD', t) returning id into ev;
  res := public.apply_verified_billing_provider_event(ev); perform public.apply_verified_billing_provider_event(ev);
  if (res->>'ignored')::boolean or pg_temp.notices(c[2], 'billing_payment_succeeded') <> 1 or (select billing_due_at from public.clients where id = c[2]) is null then raise exception 'a payment in the same second counts once: %', res; end if;
  foreach fn in array array['payment_failed', 'subscription_cancelled'] loop
    n := case fn when 'payment_failed' then 3 else 4 end;
    insert into public.billing_provider_events(provider_key, provider_event_id, client_id, event_type, amount, occurred_at) values ('stripe', 'evt_new_' || n, c[n], fn, 50, t) returning id into ev; perform public.apply_verified_billing_provider_event(ev);
    code := (select billing_status::text from public.clients where id = c[n]);
    insert into public.billing_provider_events(provider_key, provider_event_id, client_id, event_type, amount, occurred_at) values ('stripe', 'evt_old_' || n, c[n], 'payment_succeeded', 50, t - interval '1 minute') returning id into ev; perform public.apply_verified_billing_provider_event(ev);
    if (select billing_status::text from public.clients where id = c[n]) <> code or code not in ('past_due', 'cancelled') then raise exception 'an old payment must not change the newer status %', code; end if;
    insert into public.billing_provider_events(provider_key, provider_event_id, client_id, event_type, occurred_at) values ('stripe', 'evt_older_' || n, c[n], 'subscription_active', t - interval '2 minutes') returning id into ev;
    if public.apply_verified_billing_provider_event(ev)->>'reason' <> 'stale_or_out_of_order_event' then raise exception 'other old messages are still ignored'; end if;
  end loop;

  -- who may call what
  if has_function_privilege('authenticated', 'public.nxq_connect_paying_client(text,text,numeric,text,text)', 'execute') or not has_function_privilege('service_role', 'public.nxq_connect_paying_client(text,text,numeric,text,text)', 'execute')
     or has_function_privilege('authenticated', 'public.nxq_client_pay_code(uuid)', 'execute') or has_table_privilege('authenticated', 'public.client_pay_codes', 'select')
     or has_function_privilege('anon', 'public.current_client_payment_options()', 'execute') or not has_function_privilege('authenticated', 'public.current_client_payment_options()', 'execute') then raise exception 'wrong rights'; end if;
end $$;
select 'DRAFT_TEST_OK' as result;
rollback;

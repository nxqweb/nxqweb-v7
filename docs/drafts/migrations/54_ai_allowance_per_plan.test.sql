-- Sidecar test for draft 54 (allowance per plan). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK. The amounts are made up for the test.
begin;
select set_config('request.jwt.claim.role', 'service_role', true);

insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
 ('eeeeeeee-0000-0000-0000-0000000054a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','allow-one@synthetic.invalid','',now(),'{}','{"business_name":"Allowance One Co","product_family_slug":"business","product_tier_key":"starter"}'),
 ('eeeeeeee-0000-0000-0000-0000000054a2','00000000-0000-0000-0000-000000000000','authenticated','authenticated','allow-two@synthetic.invalid','',now(),'{}','{"business_name":"Allowance Two Co","product_family_slug":"business","product_tier_key":"starter"}'),
 ('eeeeeeee-0000-0000-0000-0000000054a9','00000000-0000-0000-0000-000000000000','authenticated','authenticated','allow-owner@synthetic.invalid','',now(),'{}','{}');
insert into public.owner_users(auth_user_id) values ('eeeeeeee-0000-0000-0000-0000000054a9');
update public.clients c set product_family_id = f.id, product_tier_id = t.id, monthly_price = 50, status = 'approved', billing_status = 'active'
from public.product_families f join public.product_family_tiers t on t.product_family_id = f.id and t.tier_key = 'starter'
where f.slug = 'business' and c.auth_user_id in ('eeeeeeee-0000-0000-0000-0000000054a1','eeeeeeee-0000-0000-0000-0000000054a2');

create or replace function pg_temp.as_user(uid uuid) returns void language plpgsql as $f$
declare who text := case when uid is null then 'service_role' else 'authenticated' end;
begin
  perform set_config('request.jwt.claim.sub', coalesce(uid::text, ''), true);
  perform set_config('request.jwt.claim.role', who, true);
  perform set_config('request.jwt.claims', json_build_object('sub', coalesce(uid::text, ''), 'role', who)::text, true);
end $f$;
create or replace function pg_temp.fails(sql text, expected text) returns boolean language plpgsql as $f$
begin
  execute sql;
  return false;
exception when others then
  return position(expected in sqlerrm) > 0;
end $f$;

do $$
declare
  u1 uuid := 'eeeeeeee-0000-0000-0000-0000000054a1';
  u2 uuid := 'eeeeeeee-0000-0000-0000-0000000054a2';
  ow uuid := 'eeeeeeee-0000-0000-0000-0000000054a9';
  c1 uuid; c2 uuid; res jsonb; w record; bad text; n_ integer;
begin
  select id into c1 from public.clients where auth_user_id = u1;
  select id into c2 from public.clients where auth_user_id = u2;
  if c1 is null or c2 is null then raise exception 'client fixtures missing'; end if;

  -- who may call
  if has_function_privilege('anon', 'public.get_my_ai_allowance()', 'execute') or has_function_privilege('anon', 'public.owner_save_ai_allowances(jsonb, integer)', 'execute')
     or has_function_privilege('authenticated', 'public.nxq_client_allowance_window(uuid)', 'execute')
     or has_function_privilege('authenticated', 'public.nxq_reserve_economic_usage(uuid, integer, text, text, jsonb)', 'execute')
     or has_function_privilege('authenticated', 'public.nxq_record_usage_credit_purchase(uuid, text, text, integer, jsonb)', 'execute') then raise exception 'a function is open to the wrong people'; end if;

  -- no amounts yet: the old share rule, word for word
  perform pg_temp.as_user(u1);
  if public.get_my_ai_allowance() is distinct from '{"on": false}'::jsonb then raise exception 'nothing may show before the owner set amounts'; end if;
  perform pg_temp.as_user(null);
  res := public.nxq_reserve_economic_usage(c2, 500, 'old-rule-1');
  if (res->>'allowed')::boolean is distinct from true or (res->>'included_budget_cents')::integer <> 500 then raise exception 'old rule changed: %', res; end if;
  res := public.nxq_reserve_economic_usage(c2, 1, 'old-rule-2');
  if res->>'reason' is distinct from 'usage_credit_required' then raise exception 'old rule changed (credit): %', res; end if;
  res := public.nxq_reserve_economic_usage(c2, 251, 'old-rule-3');
  if res->>'reason' is distinct from 'minimum_margin_ceiling_exceeded' then raise exception 'old rule changed (ceiling): %', res; end if;

  -- the owner's settings
  perform pg_temp.as_user(u1);
  if not pg_temp.fails('select public.owner_get_ai_allowances()', 'Owner access required') or not pg_temp.fails('select public.owner_save_ai_allowances(''[{"tier":"starter"}]'', 100)', 'Owner access required') then raise exception 'a client reached the owner settings'; end if;
  perform pg_temp.as_user(ow);
  foreach bad in array array['[{"tier":"starter","first_month_cents":900,"monthly_cents":1000}]', '[{"tier":"starter","first_month_cents":900}]', '[{"tier":"nope","first_month_cents":9,"monthly_cents":9}]',
    '[{"tier":"starter","first_month_cents":1501,"monthly_cents":100}]', '[{"tier":"starter","first_month_cents":-5,"monthly_cents":-6}]', '[{"tier":"starter","first_month_cents":"9.5","monthly_cents":1}]', '[]', '{}'] loop
    if not pg_temp.fails(format('select public.owner_save_ai_allowances(%L, 100)', bad), '') or (select count(*) from public.nxq_tier_economic_policies where monthly_allowance_cents is not null) <> 0 then raise exception 'accepted: %', bad; end if;
  end loop;
  if not pg_temp.fails('select public.owner_save_ai_allowances(''[{"tier":"starter","first_month_cents":900,"monthly_cents":300}]'', 301)', 'at most 30 percent') then raise exception 'a pack that costs too much was accepted'; end if;
  res := public.owner_save_ai_allowances('[{"tier":"starter","first_month_cents":900,"monthly_cents":300}]', 250);
  if (res->>'pack_usable_cents')::integer <> 250 or res#>>'{plans,0,first_month_cents}' is distinct from '900' or res#>>'{plans,1,monthly_cents}' is not null then raise exception 'settings not saved: %', res; end if;

  -- no payment on record: the calendar month, and the lower amount
  perform pg_temp.as_user(null);
  select * into w from public.nxq_client_allowance_window(c1);
  if w.is_first or w.starts_at <> date_trunc('month', now()) then raise exception 'a client without a payment got a first month'; end if;
  -- the first payment opens the first month
  insert into public.payment_records(client_id, provider, status, amount, currency, created_at) values (c1, 'manual', 'active', 50, 'USD', now() - interval '3 days');
  select * into w from public.nxq_client_allowance_window(c1);
  if not w.is_first or w.starts_at <> now() - interval '3 days' or w.ends_at <> now() - interval '3 days' + interval '1 month' then raise exception 'first month is wrong'; end if;

  res := public.nxq_reserve_economic_usage(c1, 600, 'design-one');
  if (res->>'allowed')::boolean is distinct from true or (res->>'included_budget_cents')::integer <> 900 then raise exception 'first month amount not used: %', res; end if;
  if (public.nxq_reserve_economic_usage(c1, 600, 'design-one')->>'idempotent')::boolean is distinct from true then raise exception 'the same step was counted twice'; end if;
  if public.nxq_reserve_economic_usage(c1, 301, 'design-two')->>'reason' is distinct from 'usage_credit_required' then raise exception 'one cent over must stop'; end if;
  perform public.nxq_finalize_economic_usage(c1, 'design-one', 450);
  perform pg_temp.as_user(u1);
  res := public.get_my_ai_allowance();
  if (res->>'used_percent')::integer <> 50 or (res->>'first_month')::boolean is distinct from true or (res->>'extra_left')::boolean is distinct from false or res ? 'included_budget_cents' then raise exception 'client view wrong: %', res; end if;
  perform pg_temp.as_user(null);
  if (public.nxq_reserve_economic_usage(c1, 450, 'design-three')->>'allowed')::boolean is distinct from true then raise exception 'the exact rest must fit'; end if;

  -- past the allowance: only with bought credit, and only what was bought
  if not pg_temp.fails(format('select public.nxq_record_usage_credit_purchase(%L, ''test'', ''evt-0'', 999)', c1), 'must be exactly') then raise exception 'a wrong price was accepted'; end if;
  res := public.nxq_record_usage_credit_purchase(c1, 'test', 'evt-1', 1000);
  if (res->>'usable_credit_cents')::integer <> 250 then raise exception 'pack credit wrong: %', res; end if;
  perform public.nxq_record_usage_credit_purchase(c1, 'test', 'evt-1', 1000);
  if (select sum(amount_cents) from public.nxq_usage_credit_ledger where client_id = c1) <> 250 then raise exception 'one payment was credited twice'; end if;
  if (public.nxq_reserve_economic_usage(c1, 200, 'extra-one')->>'paid_credit_spent_cents')::integer is distinct from 200 then raise exception 'credit not used'; end if;
  if public.nxq_reserve_economic_usage(c1, 51, 'extra-two')->>'reason' is distinct from 'usage_credit_required' then raise exception 'more than the bought credit was allowed'; end if;
  perform public.nxq_finalize_economic_usage(c1, 'extra-one', null, true);
  if (public.nxq_reserve_economic_usage(c1, 250, 'extra-three')->>'allowed')::boolean is distinct from true then raise exception 'a step that never ran must give its credit back'; end if;

  -- the second month: the lower amount, and old use no longer counts
  update public.payment_records set created_at = now() - interval '40 days' where client_id = c1;
  update public.nxq_economic_usage_reservations set occurred_at = now() - interval '35 days' where client_id = c1;
  res := public.nxq_reserve_economic_usage(c1, 300, 'month-two');
  if (res->>'allowed')::boolean is distinct from true or (res->>'included_budget_cents')::integer <> 300 then raise exception 'second month wrong: %', res; end if;
  if public.nxq_reserve_economic_usage(c1, 1, 'month-two-b')->>'reason' is distinct from 'usage_credit_required' then raise exception 'second month has no stop'; end if;

  -- a client who pays less than the plan price never uses more than 30 percent of what they pay
  update public.clients set monthly_price = 20 where id = c2;
  insert into public.payment_records(client_id, provider, status, amount, currency) values (c2, 'manual', 'active', 20, 'USD');
  delete from public.nxq_economic_usage_reservations where client_id = c2;
  if (public.nxq_reserve_economic_usage(c2, 600, 'half-price')->>'included_budget_cents')::integer is distinct from 600 or public.nxq_reserve_economic_usage(c2, 1, 'half-price-b')->>'reason' is distinct from 'usage_credit_required' then raise exception 'the 30 percent floor did not hold'; end if;

  -- nothing before the first payment, nothing for a stopped client
  update public.clients set billing_status = 'activation_pending' where id = c2;
  if not pg_temp.fails(format('select public.nxq_reserve_economic_usage(%L, 1, ''unpaid-client'')', c2), 'billing state') then raise exception 'an unpaid client used AI'; end if;

  -- small amounts: many tiny answers add up to whole cents only when they have to
  update public.clients set billing_status = 'active', monthly_price = 50 where id = c2;
  delete from public.nxq_economic_usage_reservations where client_id = c2;
  update public.nxq_platform_cost_settings set enabled = false;
  if public.nxq_ai_hold(c2, 'site_assistant', 900, 'answer-off')->>'reason' is distinct from 'switched_off' then raise exception 'the main switch does not stop AI'; end if;
  insert into public.nxq_platform_cost_settings(singleton) values (true) on conflict (singleton) do nothing;
  update public.nxq_platform_cost_settings set enabled = true, emergency_stop = false, monthly_limit_cents = 1000;
  for n in 1..40 loop
    res := public.nxq_ai_hold(c2, 'site_assistant', 9000, 'answer-' || n || '-xx');
    if (res->>'allowed')::boolean is distinct from true then raise exception 'small hold % refused: %', n, res; end if;
    perform public.nxq_ai_settle(c2, 'answer-' || n || '-xx', 500);
  end loop;
  if (select micros from public.nxq_ai_meter where client_id = c2 and feature = 'site_assistant') <> 20000 then raise exception 'the small amounts do not add up'; end if;
  select coalesce(sum(coalesce(actual_provider_cost_cents, estimated_provider_cost_cents)), 0) into n_ from public.nxq_economic_usage_reservations where client_id = c2 and status <> 'released';
  if n_ not between 2 and 3 then raise exception '40 answers of a twentieth of a cent took % cents', n_; end if;
  if (public.nxq_ai_hold(c2, 'site_assistant', 9000, 'answer-1-xx')->>'repeated')::boolean is distinct from true then raise exception 'the same answer was held twice'; end if;
  if not pg_temp.fails(format('select public.nxq_ai_settle(%L, ''nobody-knows'', 1)', c2), 'not found') then raise exception 'settled a hold that is not there'; end if;
  perform public.nxq_ai_hold(c2, 'site_assistant', 100, 'too-much-1');
  if not pg_temp.fails(format('select public.nxq_ai_settle(%L, ''too-much-1'', 101)', c2), 'outside what was held') then raise exception 'more than held was accepted'; end if;
  perform public.nxq_ai_settle(c2, 'too-much-1', null);
  -- a feature's own share: 20 percent of 900 cents is 180 cents, 2 are used
  if public.nxq_ai_hold(c2, 'site_assistant', 1780001, 'share-over', 20)->>'reason' is distinct from 'feature_share_used' then raise exception 'the share did not hold'; end if;
  if (public.nxq_ai_hold(c2, 'site_assistant', 1780000, 'share-fits', 20)->>'allowed')::boolean is distinct from true then raise exception 'the share refused what fits'; end if;
  -- one big step next to it: the total is one pot
  if public.nxq_ai_hold(c2, 'site_designer', 7300000, 'design-too-big')->>'reason' is distinct from 'allowance_used' then raise exception 'two features got more than one allowance'; end if;
  if (public.nxq_ai_hold(c2, 'site_designer', 7000000, 'design-fits')->>'allowed')::boolean is distinct from true then raise exception 'the rest must fit'; end if;
  perform public.nxq_ai_settle(c2, 'design-fits', 1234567);
  if (select cents_taken from public.nxq_ai_meter where client_id = c2 and feature = 'site_designer') <> 124 then raise exception 'unused cents did not go back'; end if;
  perform public.nxq_ai_settle(c2, 'share-fits', null);
  select coalesce(sum(coalesce(actual_provider_cost_cents, estimated_provider_cost_cents)), 0) into n_ from public.nxq_economic_usage_reservations where client_id = c2 and status <> 'released';
  if n_ not between 126 and 127 then raise exception 'the pot should hold 126 cents, it holds %', n_; end if;
  if has_table_privilege('authenticated', 'public.nxq_ai_holds', 'select') or has_table_privilege('anon', 'public.nxq_ai_meter', 'select') or has_function_privilege('authenticated', 'public.nxq_ai_hold(uuid, text, bigint, text, integer)', 'execute')
     or has_function_privilege('authenticated', 'public.nxq_ai_settle(uuid, text, bigint)', 'execute') then raise exception 'the AI counter is open to clients'; end if;
  update public.clients set billing_status = 'activation_pending' where id = c2;
  if public.nxq_ai_hold(c2, 'site_designer', 1, 'before-paying')->>'reason' is distinct from 'not_paid' then raise exception 'AI before the first payment'; end if;

  -- back to the old rule
  perform pg_temp.as_user(ow);
  perform public.owner_save_ai_allowances('[{"tier":"starter","first_month_cents":null,"monthly_cents":null}]', 250);
  if exists (select 1 from public.nxq_tier_economic_policies where monthly_allowance_cents is not null) then raise exception 'could not go back'; end if;
end $$;
select 'DRAFT_TEST_OK';
rollback;

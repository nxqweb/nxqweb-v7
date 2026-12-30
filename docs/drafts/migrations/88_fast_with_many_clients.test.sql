-- Regression test for draft 88 (fast with many clients). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
begin;
select set_config('request.jwt.claim.role', 'service_role', true);
insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data)
select ('eeeeeeee-0000-0000-0000-0000000088a' || i)::uuid,'00000000-0000-0000-0000-000000000000','authenticated','authenticated','manyclients-' || i || '@synthetic.invalid','',now(),'{}',
  case when i < 3 then jsonb_build_object('business_name','Many clients ' || i,'product_family_slug','commerce','product_tier_key','starter') else '{}'::jsonb end from generate_series(1,4) i;
insert into public.owner_users(auth_user_id) values ('eeeeeeee-0000-0000-0000-0000000088a3');
insert into public.commerce_storefronts(client_id, store_name, store_slug) select id, 'Many clients store', 'many-clients-' || right(auth_user_id::text, 1) from public.clients where auth_user_id::text like 'eeeeeeee-0000-0000-0000-0000000088a%' on conflict do nothing;
insert into public.commerce_orders(client_id, storefront_id, order_number, status, payment_status, fulfillment_status, customer_name)
  select s.client_id, s.id, 'MANY-' || right(c.auth_user_id::text, 1) || '-' || n, 'pending', 'pending', 'unfulfilled', 'Shopper' from public.commerce_storefronts s join public.clients c on c.id = s.client_id cross join generate_series(1, 3) n where c.auth_user_id::text like 'eeeeeeee-0000-0000-0000-0000000088a%';
create or replace function pg_temp.seen(uid uuid, what text) returns bigint language plpgsql as $f$
declare n bigint;
begin
  perform set_config('request.jwt.claim.sub', uid::text, true), set_config('request.jwt.claim.role', 'authenticated', true), set_config('request.jwt.claims', json_build_object('sub', uid::text, 'role', 'authenticated')::text, true);
  set local role authenticated; execute what into n; reset role; return n;
end $f$;

do $$
declare n bigint; line text; plan text := ''; u text := 'eeeeeeee-0000-0000-0000-0000000088a'; mine constant text := $q$select count(*) from public.commerce_orders where order_number like 'MANY-%'$q$;
begin
  -- No rule asks "who is this?" for every row anymore, and every rule still asks.
  select count(*) into n from pg_policies where schemaname = 'public' and (coalesce(qual, '') || ' ' || coalesce(with_check, '')) ~* '(?<!select )\m(current_client_id|is_nxq_owner|current_nxq_account_id)\(\)';
  if n <> 0 then raise exception '% row rules still ask for every row', n; end if;
  if not exists (select 1 from pg_policies where tablename = 'commerce_orders' and cmd = 'ALL' and qual ~ 'current_client_id' and with_check ~ 'current_client_id') then raise exception 'the store''s own rule on orders lost a part'; end if;

  -- The same people see the same rows: a store its own three, the owner all six, a stranger none.
  if pg_temp.seen((u || '1')::uuid, mine) <> 3 or pg_temp.seen((u || '2')::uuid, mine) <> 3 then raise exception 'a store does not see exactly its own orders'; end if;
  if pg_temp.seen((u || '1')::uuid, $q$select count(*) from public.commerce_orders where order_number like 'MANY-2-%'$q$) <> 0 then raise exception 'a store sees another store''s orders'; end if;
  if pg_temp.seen((u || '3')::uuid, mine) <> 6 then raise exception 'the owner does not see every order'; end if;
  if pg_temp.seen((u || '4')::uuid, mine) <> 0 then raise exception 'a stranger sees orders'; end if;

  -- A store cannot put a row into another store.
  begin
    perform pg_temp.seen((u || '1')::uuid, format($q$with x as (insert into public.commerce_orders(client_id, storefront_id, order_number, status, payment_status, fulfillment_status) select client_id, id, 'MANY-9-9', 'pending', 'pending', 'unfulfilled' from (values (%L::uuid, %L::uuid)) v(client_id, id) returning 1) select count(*) from x$q$,
      (select id from public.clients where auth_user_id = (u || '2')::uuid), (select s.id from public.commerce_storefronts s join public.clients c on c.id = s.client_id where c.auth_user_id = (u || '2')::uuid)));
    raise exception 'a store could write into another store';
  exception when insufficient_privilege then reset role; end;

  -- Once per question: the plan asks up front (InitPlan), not in the filter of each row.
  perform set_config('request.jwt.claim.sub', u || '1', true); set local role authenticated;
  for line in execute 'explain (costs off, verbose) select id from public.commerce_orders' loop plan := plan || line || E'\n'; end loop;
  reset role;
  if plan ~ '(Filter|Cond):[^\n]*(current_client_id|is_nxq_owner)\(' then raise exception 'orders still ask for every row: %', plan; end if;

  select count(*) into n from pg_indexes where schemaname = 'public' and indexname in ('payment_records_client_created_idx', 'client_intakes_client_idx', 'commerce_order_items_product_idx', 'commerce_product_variants_client_idx', 'website_automation_runs_client_idx');
  if n <> 5 then raise exception 'an index is missing'; end if;
end $$;
select 'DRAFT_TEST_OK';
rollback;

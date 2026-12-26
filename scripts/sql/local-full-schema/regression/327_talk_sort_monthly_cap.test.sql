-- Regression test for migration 327 (promoted from draft 47; monthly cap of the smart sorter). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
begin;
select set_config('request.jwt.claim.role', 'service_role', true);
insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
 ('eeeeeeee-0000-0000-0000-0000000047a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','talk-one@synthetic.invalid','',now(),'{}','{"business_name":"Talk Shop One","product_family_slug":"commerce"}'),
 ('eeeeeeee-0000-0000-0000-0000000047a2','00000000-0000-0000-0000-000000000000','authenticated','authenticated','talk-two@synthetic.invalid','',now(),'{}','{"business_name":"Talk Shop Two","product_family_slug":"commerce"}'),
 ('eeeeeeee-0000-0000-0000-0000000047a3','00000000-0000-0000-0000-000000000000','authenticated','authenticated','talk-three@synthetic.invalid','',now(),'{}','{"business_name":"Talk No Shop","product_family_slug":"business"}');
insert into public.client_products (client_id, product_family_slug, tier_key, status, source)
select c.id, 'commerce', 'starter', 'active', 'owner' from public.clients c where c.auth_user_id in ('eeeeeeee-0000-0000-0000-0000000047a1', 'eeeeeeee-0000-0000-0000-0000000047a2')
on conflict (client_id, product_family_slug) do update set status = 'active';

do $$
declare
  one uuid := (select id from public.clients where auth_user_id = 'eeeeeeee-0000-0000-0000-0000000047a1');
  two uuid := (select id from public.clients where auth_user_id = 'eeeeeeee-0000-0000-0000-0000000047a2');
  shopless uuid := (select id from public.clients where auth_user_id = 'eeeeeeee-0000-0000-0000-0000000047a3');
  last_month date := (date_trunc('month', now() at time zone 'utc') - interval '1 month')::date;
  answer jsonb;
begin
  if has_function_privilege('anon', 'public.nxq_talk_sort_take(uuid)', 'execute') or has_function_privilege('authenticated', 'public.nxq_talk_sort_take(uuid)', 'execute')
    or has_function_privilege('anon', 'public.nxq_talk_sort_give_back(uuid)', 'execute') or has_function_privilege('authenticated', 'public.nxq_talk_sort_give_back(uuid)', 'execute') then raise exception 'only the server may count'; end if;
  if not has_function_privilege('service_role', 'public.nxq_talk_sort_take(uuid)', 'execute') then raise exception 'the server must be able to count'; end if;
  if has_table_privilege('authenticated', 'public.client_talk_sorts', 'select') or has_table_privilege('authenticated', 'public.client_talk_sorts', 'update') or has_table_privilege('anon', 'public.client_talk_sorts', 'select') then raise exception 'no direct table access'; end if;
  if not (select relrowsecurity from pg_class where oid = 'public.client_talk_sorts'::regclass) then raise exception 'row level security must be on'; end if;

  insert into public.client_talk_sorts (client_id, month, used) values (one, last_month, 60);
  answer := public.nxq_talk_sort_take(one);
  if answer is distinct from '{"allowed": true, "left": 59}'::jsonb then raise exception 'a new month starts fresh: %', answer; end if;
  if exists (select 1 from public.client_talk_sorts where client_id = one and month = last_month) then raise exception 'old months must go'; end if;
  for i in 2..60 loop answer := public.nxq_talk_sort_take(one); end loop;
  if answer is distinct from '{"allowed": true, "left": 0}'::jsonb then raise exception 'the 60th is still allowed: %', answer; end if;
  answer := public.nxq_talk_sort_take(one);
  if answer is distinct from '{"allowed": false, "left": 0}'::jsonb then raise exception 'the 61st is not allowed: %', answer; end if;
  if (select used from public.client_talk_sorts where client_id = one) <> 60 then raise exception 'a refused try must not count'; end if;
  perform public.nxq_talk_sort_give_back(one);
  answer := public.nxq_talk_sort_take(one);
  if answer->>'allowed' <> 'true' then raise exception 'a given back use can be used again'; end if;

  if public.nxq_talk_sort_take(two)->>'left' <> '59' then raise exception 'each client has their own count'; end if;
  perform public.nxq_talk_sort_give_back(two); perform public.nxq_talk_sort_give_back(two);
  if (select used from public.client_talk_sorts where client_id = two) <> 0 then raise exception 'giving back never goes below zero'; end if;
  if public.nxq_talk_sort_take(shopless)->>'allowed' <> 'false' or public.nxq_talk_sort_take(null)->>'allowed' <> 'false' then raise exception 'only clients with a shop'; end if;
end $$;
rollback;
select 'DRAFT_TEST_OK';

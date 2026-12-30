-- Sidecar test for draft 94. Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
begin;
select set_config('request.jwt.claim.role', 'service_role', true), set_config('request.jwt.claims', '{"role":"service_role"}', true);
insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data)
select ('eeeeeeee-0000-0000-0000-0000000094a' || i)::uuid,'00000000-0000-0000-0000-000000000000','authenticated','authenticated','storejob-' || i || '@synthetic.invalid','',now(),'{}',
  jsonb_build_object('business_name','Store job ' || i,'product_family_slug','commerce','product_tier_key','growth') from generate_series(1,3) i;
do $$ declare c uuid[]; s uuid; p uuid; answer jsonb; begin
  delete from public.commerce_storefront_provisioning;
  for i in 1..3 loop
    c[i] := (select k.id from public.clients k where k.auth_user_id = ('eeeeeeee-0000-0000-0000-0000000094a' || i)::uuid);
    delete from public.projects where client_id = c[i]; insert into public.client_products(client_id, product_family_slug, tier_key) values (c[i], 'commerce', 'growth') on conflict do nothing;
    select id into s from public.commerce_storefronts where client_id = c[i];
    if s is null then insert into public.commerce_storefronts(client_id, store_name, store_slug) values (c[i], 'Store job ' || i, 'store-job-94-' || i) returning id into s; end if;
    delete from public.commerce_storefront_provisioning where client_id = c[i];
    insert into public.commerce_storefront_provisioning(client_id, storefront_id, status, requested_at, next_attempt_at) values (c[i], s, 'queued', now() - make_interval(hours => 10 - i), now() - interval '1 minute');
  end loop;
  -- 1: no project at all. 2: a project, but not paid. 3: a project (not on its row yet) and paid.
  insert into public.projects(client_id, project_name) values (c[2], 'Second'), (c[3], 'Third');
  update public.clients set status = 'active', billing_status = 'active' where id = c[3];
  update public.clients set status = 'active', billing_status = 'not_configured' where id = c[2];

  answer := public.claim_next_storefront_provisioning_job(gen_random_uuid());
  if (answer->>'client_id')::uuid is distinct from c[3] or answer->>'status' <> 'processing' or answer->>'project_id' is null or (answer->>'attempt_count')::int <> 1 then raise exception 'the store that can go on did not get its turn: %, rows: %', answer, (select jsonb_agg(to_jsonb(q)) from public.commerce_storefront_provisioning q); end if;
  if not exists (select 1 from public.commerce_storefront_provisioning where client_id = c[1] and status = 'queued' and error_step = 'waiting_for_project' and next_attempt_at > now() + interval '5 hours' and attempt_count = 0) then raise exception 'the store without a project'; end if;
  if not exists (select 1 from public.commerce_storefront_provisioning where client_id = c[2] and status = 'queued' and error_step = 'plan_check' and last_error like 'Paid capability denied%' and next_attempt_at > now() and attempt_count = 0) then raise exception 'the store that is not paid'; end if;
  if public.claim_next_storefront_provisioning_job(gen_random_uuid()) is not null then raise exception 'nothing is ready any more'; end if;

  -- Once the project is there and the wait is over, the first store goes on by itself.
  insert into public.projects(client_id, project_name) values (c[1], 'First'); update public.clients set status = 'active', billing_status = 'active' where id = c[1];
  update public.commerce_storefront_provisioning set next_attempt_at = now() - interval '1 minute' where client_id = c[1];
  answer := public.claim_next_storefront_provisioning_job(gen_random_uuid());
  if (answer->>'client_id')::uuid is distinct from c[1] then raise exception 'the first store did not go on: %', answer; end if;

  if has_function_privilege('anon', 'public.claim_next_storefront_provisioning_job(uuid)', 'execute') or has_function_privilege('authenticated', 'public.claim_next_storefront_provisioning_job(uuid)', 'execute')
     or not has_function_privilege('service_role', 'public.claim_next_storefront_provisioning_job(uuid)', 'execute') then raise exception 'who may run it changed'; end if;
end $$;
select 'DRAFT_TEST_OK' as result;
rollback;

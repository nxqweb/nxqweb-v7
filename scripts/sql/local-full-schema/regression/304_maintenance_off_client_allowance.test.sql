-- Regression test for migration 304 (was draft 19) (maintenance checks off the client's own allowance). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
begin;
select set_config('request.jwt.claim.role', 'service_role', true);

do $$
declare
  fam uuid; tier uuid;
  u_ok uuid := gen_random_uuid(); u_stopped uuid := gen_random_uuid();
  c_ok uuid := gen_random_uuid(); c_stopped uuid := gen_random_uuid();
  p_ok uuid; p_stopped uuid; plan_ok uuid; plan_stopped uuid;
  t_ok uuid := gen_random_uuid(); t_ok2 uuid := gen_random_uuid(); t_stopped uuid := gen_random_uuid();
  jobs_limit bigint; jobs_used bigint; res_before integer; res_after integer; eco_before integer; eco_after integer; err text; r jsonb;
begin
  select pf.id into fam from public.product_families pf where pf.slug='business' and pf.is_active=true;
  select pft.id into tier from public.product_family_tiers pft where pft.product_family_id=fam and pft.tier_key='growth' and pft.is_active=true;
  if fam is null or tier is null then raise exception 'business/growth catalog entry missing (test would be vacuous)'; end if;
  if not exists(select 1 from public.nxq_tier_entitlements where product_family_slug='business' and tier_key='growth' and feature_key='technical_maintenance' and enabled) then
    raise exception 'business/growth technical_maintenance entitlement missing (test would be vacuous)';
  end if;
  update public.nxq_platform_cost_settings set enabled=true, emergency_stop=false, monthly_limit_cents=500000, updated_at=now() where singleton;

  insert into auth.users (instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
  select '00000000-0000-0000-0000-000000000000',u,'authenticated','authenticated','d19-'||u::text||'@synthetic.invalid','',now(),'{"provider":"email","providers":["email"]}','{}',now(),now()
  from unnest(array[u_ok,u_stopped]) u;
  insert into public.clients (id,auth_user_id,business_name,contact_email,business_type,status,monthly_price,billing_status,billing_provider,product_family_id,product_tier_id,qa_only) values
    (c_ok,u_ok,'D19 Active','d19-'||u_ok::text||'@synthetic.invalid','Synthetic','approved',100,'active','synthetic',fam,tier,false),
    (c_stopped,u_stopped,'D19 Stopped','d19-'||u_stopped::text||'@synthetic.invalid','Synthetic','approved',100,'active','synthetic',fam,tier,false);
  update public.clients set pipeline_stopped_at=now() where id=c_stopped;
  insert into public.projects(client_id, project_name) values (c_ok, 'D19 site') returning id into p_ok;
  insert into public.projects(client_id, project_name) values (c_stopped, 'D19 stopped site') returning id into p_stopped;
  insert into public.website_maintenance_plans(client_id, project_id) values (c_ok, p_ok) returning id into plan_ok;
  insert into public.website_maintenance_plans(client_id, project_id) values (c_stopped, p_stopped) returning id into plan_stopped;
  insert into public.website_maintenance_tasks(id, maintenance_plan_id, client_id, project_id, task_type, idempotency_key) values
    (t_ok, plan_ok, c_ok, p_ok, 'uptime_check', 'd19-t1-' || t_ok::text),
    (t_ok2, plan_ok, c_ok, p_ok, 'ssl_check', 'd19-t2-' || t_ok2::text),
    (t_stopped, plan_stopped, c_stopped, p_stopped, 'uptime_check', 'd19-t3-' || t_stopped::text);

  -- Put the active client exactly AT its monthly job limit.
  select monthly_limit into jobs_limit from public.nxq_client_resource_policies where client_id=c_ok and resource_key='automation_jobs';
  if jobs_limit is null or jobs_limit <= 0 then raise exception 'automation_jobs policy missing for the test client (test would be vacuous)'; end if;
  perform public.nxq_reserve_client_resource(c_ok,'automation_jobs',jobs_limit,'d19-fill-'||gen_random_uuid()::text,'{}'::jsonb);
  select coalesce(sum(units),0) into jobs_used from public.nxq_client_resource_reservations where client_id=c_ok and resource_key='automation_jobs';
  if jobs_used <> jobs_limit then raise exception 'sanity: client should be exactly at its job limit (% of %)', jobs_used, jobs_limit; end if;

  -- CONTROL 1: the OLD maintenance reservation (1 job + 2 MB + 1 cent) is refused for a client at its limit. This is the F22 lock-out.
  begin
    perform public.nxq_authorize_paid_capability(c_ok,'technical_maintenance',jsonb_build_object('automation_jobs',1,'bandwidth_bytes',2097152),1,'d19-old-'||gen_random_uuid()::text,'{}'::jsonb);
    err := null;
  exception when others then err := sqlerrm; end;
  if err is null or err !~ 'resource limit' then raise exception 'control failed: the old maintenance reservation should be refused at the job limit (got: %)', err; end if;

  -- THE FIX: the same client's maintenance tasks now start running, and nothing is added to its allowance rows or economic cents.
  select count(*)::integer into res_before from public.nxq_client_resource_reservations where client_id=c_ok;
  select coalesce(sum(estimated_provider_cost_cents),0)::integer into eco_before from public.nxq_economic_usage_reservations where client_id=c_ok;
  update public.website_maintenance_tasks set status='running' where id=t_ok;
  update public.website_maintenance_tasks set status='running' where id=t_ok2;
  select count(*)::integer into res_after from public.nxq_client_resource_reservations where client_id=c_ok;
  select coalesce(sum(estimated_provider_cost_cents),0)::integer into eco_after from public.nxq_economic_usage_reservations where client_id=c_ok;
  if (select count(*) from public.website_maintenance_tasks where id in (t_ok,t_ok2) and status='running') <> 2 then raise exception 'maintenance tasks must start running for a client at its job limit'; end if;
  if res_after <> res_before then raise exception 'maintenance must add no allowance reservation rows (before %, after %)', res_before, res_after; end if;
  if eco_after <> eco_before then raise exception 'maintenance must add 0 cents to the economic ledger (before %, after %)', eco_before, eco_after; end if;

  -- Other paid work still counts: the same client is still refused a NON-maintenance job at its limit.
  begin
    perform public.nxq_authorize_paid_capability(c_ok,'technical_maintenance',jsonb_build_object('automation_jobs',1),0,'d19-other-'||gen_random_uuid()::text,'{}'::jsonb);
    err := null;
  exception when others then err := sqlerrm; end;
  if err is null or err !~ 'resource limit' then raise exception 'other jobs must still be refused at the limit (got: %)', err; end if;

  -- Every other check still applies to maintenance: a stopped client is refused by the lifecycle check.
  begin
    update public.website_maintenance_tasks set status='running' where id=t_stopped;
    err := null;
  exception when others then err := sqlerrm; end;
  if err is null or err !~ 'denied by client lifecycle' then raise exception 'a stopped client must still be refused (got: %)', err; end if;

  -- Privileges: the trigger function is still not callable by the API roles.
  if has_function_privilege('anon','public.nxq_guard_maintenance_transition()','execute') or has_function_privilege('authenticated','public.nxq_guard_maintenance_transition()','execute') then
    raise exception 'the trigger function must not be callable by API roles';
  end if;
end $$;

rollback;
select 'DRAFT_TEST_OK' as result;

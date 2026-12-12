-- Regression test for migration 305 (uptime check default 60 minutes). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
begin;
select set_config('request.jwt.claim.role', 'service_role', true);

do $$
declare
  fam uuid; tier uuid; u uuid := gen_random_uuid(); c uuid := gen_random_uuid();
  p1 uuid; p2 uuid; p3 uuid; plan_default uuid; plan_old uuid; plan_custom uuid;
  v_default integer; v_old integer; v_custom integer; err text;
begin
  select pf.id into fam from public.product_families pf where pf.slug='business' and pf.is_active=true;
  select pft.id into tier from public.product_family_tiers pft where pft.product_family_id=fam and pft.tier_key='growth' and pft.is_active=true;
  if fam is null or tier is null then raise exception 'business/growth catalog entry missing (test would be vacuous)'; end if;
  insert into auth.users (instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
    values ('00000000-0000-0000-0000-000000000000',u,'authenticated','authenticated','m305-'||u::text||'@synthetic.invalid','',now(),'{"provider":"email","providers":["email"]}','{}',now(),now());
  insert into public.clients (id,auth_user_id,business_name,contact_email,business_type,status,monthly_price,billing_status,billing_provider,product_family_id,product_tier_id,qa_only)
    values (c,u,'M305 Co','m305-'||u::text||'@synthetic.invalid','Synthetic','approved',100,'active','synthetic',fam,tier,false);
  insert into public.projects(client_id, project_name) values (c,'m305 a') returning id into p1;
  insert into public.projects(client_id, project_name) values (c,'m305 b') returning id into p2;
  insert into public.projects(client_id, project_name) values (c,'m305 c') returning id into p3;

  -- A new plan with no explicit interval gets the new default.
  insert into public.website_maintenance_plans(client_id, project_id) values (c,p1) returning id into plan_default;
  select uptime_interval_minutes into v_default from public.website_maintenance_plans where id=plan_default;
  if v_default is distinct from 60 then raise exception 'new plans must default to 60 minutes (got %)', v_default; end if;

  -- The one-time move: a plan still on the old 15-minute default becomes 60; a deliberate custom value (30) is left alone.
  insert into public.website_maintenance_plans(client_id, project_id, uptime_interval_minutes) values (c,p2,15) returning id into plan_old;
  insert into public.website_maintenance_plans(client_id, project_id, uptime_interval_minutes) values (c,p3,30) returning id into plan_custom;
  update public.website_maintenance_plans set uptime_interval_minutes = 60, updated_at = now() where uptime_interval_minutes = 15;
  select uptime_interval_minutes into v_old from public.website_maintenance_plans where id=plan_old;
  select uptime_interval_minutes into v_custom from public.website_maintenance_plans where id=plan_custom;
  if v_old is distinct from 60 then raise exception 'a plan on the old 15-minute default must move to 60 (got %)', v_old; end if;
  if v_custom is distinct from 30 then raise exception 'a deliberate custom interval must be left alone (got %)', v_custom; end if;

  -- The allowed range is unchanged: 4 minutes is still refused.
  begin
    update public.website_maintenance_plans set uptime_interval_minutes = 4 where id=plan_default;
    err := null;
  exception when others then err := sqlerrm; end;
  if err is null then raise exception 'the 5 to 1440 minute range must still be enforced'; end if;
end $$;

rollback;
select 'DRAFT_TEST_OK' as result;

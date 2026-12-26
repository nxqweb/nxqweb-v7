-- Regression test for migration 345 (promoted from draft 67) (the search check follows the plan: month, week, day). Rolled back. Must end by selecting DRAFT_TEST_OK.
begin;
select set_config('request.jwt.claim.role', 'service_role', true);
insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data)
select ('eeeeeeee-0000-0000-0000-0000000066a' || n)::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'search-' || n || '@synthetic.invalid', '', now(), '{}',
  jsonb_build_object('business_name', 'Search ' || n, 'product_family_slug', 'business') from generate_series(1, 5) n;
do $$
declare
  c uuid; p uuid; tier text; n int; hours int; soon timestamptz; plan_now record; i int := 0;
  expected jsonb := '{"starter": 720, "growth": 168, "intelligence": 168, "enterprise": 24, "none": 720}';
begin
  foreach tier in array array['starter', 'growth', 'intelligence', 'enterprise', 'none'] loop
    i := i + 1;
    select id into c from public.clients where auth_user_id = ('eeeeeeee-0000-0000-0000-0000000066a' || i)::uuid;
    update public.clients set product_tier_id = (select t.id from public.product_family_tiers t join public.product_families f on f.id = t.product_family_id where f.slug = 'business' and t.tier_key = tier) where id = c;
    if tier <> 'none' and (select product_tier_id from public.clients where id = c) is null then raise exception 'the % plan is missing, the test would prove nothing', tier; end if;
    insert into public.projects(client_id, project_name) values (c, 'Search site ' || i) returning id into p;
    insert into public.website_maintenance_plans(client_id, project_id, status, monitored_url) values (c, p, 'active', 'https://search-' || i || '.example.com');
    hours := (expected->>tier)::int;
    if public.nxq_seo_check_hours(c) <> hours then raise exception '% should be checked every % hours', tier, hours; end if;
  end loop;

  perform public.queue_due_website_maintenance();
  for plan_now in select mp.*, coalesce(t.tier_key, 'none') as tier_key from public.website_maintenance_plans mp join public.clients cl on cl.id = mp.client_id left join public.product_family_tiers t on t.id = cl.product_tier_id where mp.monitored_url like 'https://search-%' loop
    hours := (expected->>plan_now.tier_key)::int;
    if plan_now.next_seo_check_at <> now() + make_interval(hours => hours) then raise exception '%: next check at %, expected in % hours', plan_now.tier_key, plan_now.next_seo_check_at, hours; end if;
    select count(*) into n from public.website_maintenance_tasks where maintenance_plan_id = plan_now.id and task_type = 'seo_check';
    if n <> 1 then raise exception '%: the first check was not planned once, got %', plan_now.tier_key, n; end if;
  end loop;

  -- The bug this repairs: two checks inside one month. A week later there is a second one, and running twice on the same day adds nothing.
  select mp.id, mp.client_id into plan_now from public.website_maintenance_plans mp where mp.monitored_url = 'https://search-2.example.com';
  soon := date_trunc('month', now()) + interval '10 days';
  delete from public.website_maintenance_tasks where maintenance_plan_id = plan_now.id;
  for i in 0..1 loop
    update public.website_maintenance_plans set next_seo_check_at = soon - interval '60 days' + make_interval(days => 7 * i) where id = plan_now.id;
    perform public.queue_due_website_maintenance();
    update public.website_maintenance_plans set next_seo_check_at = soon - interval '60 days' + make_interval(days => 7 * i) where id = plan_now.id;
    perform public.queue_due_website_maintenance();
  end loop;
  select count(*) into n from public.website_maintenance_tasks where maintenance_plan_id = plan_now.id and task_type = 'seo_check';
  if n <> 2 then raise exception 'two weeks must give two checks, got %', n; end if;

  -- A move from Starter to Enterprise brings the next check forward to within a day. A move down leaves the planned one alone.
  select mp.id, mp.client_id into plan_now from public.website_maintenance_plans mp where mp.monitored_url = 'https://search-1.example.com';
  update public.clients set product_tier_id = (select product_tier_id from public.clients where auth_user_id = 'eeeeeeee-0000-0000-0000-0000000066a4') where id = plan_now.client_id;
  perform public.queue_due_website_maintenance();
  select next_seo_check_at into soon from public.website_maintenance_plans where id = plan_now.id;
  if soon <> now() + interval '24 hours' then raise exception 'after an upgrade the next check should come within a day, got %', soon; end if;
  update public.clients set product_tier_id = (select product_tier_id from public.clients where auth_user_id = 'eeeeeeee-0000-0000-0000-0000000066a2') where id = plan_now.client_id;
  perform public.queue_due_website_maintenance();
  if (select next_seo_check_at from public.website_maintenance_plans where id = plan_now.id) <> soon or (select seo_check_interval_hours from public.website_maintenance_plans where id = plan_now.id) <> 168 then raise exception 'a move down should only change the rhythm after the planned check'; end if;

  -- A paused plan is left alone, and only the server may use these.
  update public.website_maintenance_plans set status = 'paused', seo_check_interval_hours = 500 where id = plan_now.id;
  perform public.queue_due_website_maintenance();
  if (select seo_check_interval_hours from public.website_maintenance_plans where id = plan_now.id) <> 500 then raise exception 'a paused plan must be left alone'; end if;
  if has_function_privilege('anon', 'public.nxq_seo_check_hours(uuid)', 'execute') or has_function_privilege('authenticated', 'public.nxq_seo_check_hours(uuid)', 'execute') or has_function_privilege('authenticated', 'public.queue_due_website_maintenance()', 'execute') then raise exception 'these are for the server only'; end if;
end $$;
select 'DRAFT_TEST_OK';
rollback;

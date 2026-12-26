-- Regression test for migration 343 (promoted from draft 57) (the company's own website as a free house account). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
begin;
select set_config('request.jwt.claim.role', 'service_role', true);
insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
 ('eeeeeeee-0000-0000-0000-0000000057a9','00000000-0000-0000-0000-000000000000','authenticated','authenticated','house-owner@synthetic.invalid','',now(),'{}','{}'),
 ('eeeeeeee-0000-0000-0000-0000000057a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','house-client@synthetic.invalid','',now(),'{}','{"business_name":"Paying Client","product_family_slug":"business"}');
insert into public.owner_users(auth_user_id) values ('eeeeeeee-0000-0000-0000-0000000057a9') on conflict do nothing;
update public.clients set monthly_price = 100, billing_status = 'active', billing_provider = 'manual' where auth_user_id = 'eeeeeeee-0000-0000-0000-0000000057a1';

create or replace function pg_temp.as_user(uid uuid) returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claim.sub', uid::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', uid::text, 'role', 'authenticated')::text, true);
end $f$;
create or replace function pg_temp.refused(sql text, words text) returns void language plpgsql as $f$
begin
  begin execute sql; exception when others then
    if sqlerrm !~ words then raise exception 'wrong refusal for %: %', sql, sqlerrm; end if;
    return;
  end;
  raise exception 'not refused: %', sql;
end $f$;

do $$
declare
  owner_user uuid := 'eeeeeeee-0000-0000-0000-0000000057a9';
  client_user uuid := 'eeeeeeee-0000-0000-0000-0000000057a1';
  paying uuid := (select id from public.clients where auth_user_id = client_user);
  sha text := repeat('a', 40);
  good text;
  before_row record; after_row record; house public.clients%rowtype; site uuid; view jsonb; task jsonb;
begin
  good := format('select public.owner_watch_house_site(''https://Own.example/'', ''some-company/some-app'', ''release/live'', %L)', sha);

  -- who may
  perform pg_temp.as_user(client_user);
  perform pg_temp.refused(good, 'Owner access required');
  perform pg_temp.refused('select public.owner_house_site_overview()', 'Owner access required');
  if has_function_privilege('anon', 'public.owner_watch_house_site(text,text,text,text)', 'execute') or has_function_privilege('anon', 'public.owner_house_site_overview()', 'execute')
     or has_function_privilege('anon', 'public.owner_portal_summary()', 'execute') then raise exception 'visitors must not reach the owner functions'; end if;

  perform pg_temp.as_user(owner_user);
  if public.owner_house_site_overview() <> '{"watching": false}'::jsonb then raise exception 'nothing is watched yet'; end if;
  select * into before_row from public.owner_portal_summary();

  -- bad input
  perform pg_temp.refused(replace(good, 'https://Own.example/', 'http://own.example'), 'must look like https');
  perform pg_temp.refused(replace(good, 'https://Own.example/', 'https://own.example/page'), 'must look like https');
  perform pg_temp.refused(replace(good, 'https://Own.example/', 'https://localhost'), 'must look like https');
  perform pg_temp.refused(replace(good, 'some-company/some-app', 'some-app'), 'name/repository');
  perform pg_temp.refused(replace(good, 'release/live', '../main'), 'branch name');
  perform pg_temp.refused(replace(good, sha, 'newest'), 'published version');

  -- a client's own site can never be taken for the house site
  insert into public.projects(client_id, project_name) values (paying, 'Client site') returning id into site;
  insert into public.project_deployment_configs(project_id, client_id, github_owner, github_repo, production_url) values (site, paying, 'some-company', 'client-app', 'https://client.example');
  perform pg_temp.refused(replace(good, 'some-app', 'Client-App'), 'already belongs to a client');
  perform pg_temp.refused(replace(good, 'https://Own.example/', 'https://client.example/'), 'already belongs to a client');

  execute good;
  select * into strict house from public.clients where house_account;
  if house.status::text <> 'active' or house.billing_provider <> 'complimentary' or house.auth_user_id is not null or house.monthly_price <= 0 then raise exception 'house account is set up wrong: %', house; end if;
  if exists (select 1 from public.notification_deliveries where client_id = house.id) then raise exception 'the owner''s own button must not be announced as a signup'; end if;
  if house.first_month_started_at is not null then raise exception 'no free first month for the house account'; end if;

  -- not a client in any number
  select * into after_row from public.owner_portal_summary();
  if after_row is distinct from before_row then raise exception 'the owner numbers moved: % to %', before_row, after_row; end if;
  if public.owner_client_lifecycle_overview() ->> 'first_month' like '%' || house.id || '%' then raise exception 'the house account is on the first month list'; end if;

  -- watched, with the clean address, and a second press only changes it
  select p.id into strict site from public.projects p where p.client_id = house.id;
  view := public.owner_house_site_overview();
  if view ->> 'url' <> 'https://own.example' or not (view ->> 'watching')::boolean or view -> 'checks' <> '[]'::jsonb then raise exception 'overview after the start: %', view; end if;
  execute replace(good, 'https://Own.example/', 'https://www.own.example');
  if (select count(*) from public.clients where house_account) <> 1 or (select count(*) from public.projects where client_id = house.id) <> 1 or (select count(*) from public.website_maintenance_plans where project_id = site) <> 1 then
    raise exception 'a second press must not make a second account, site or plan'; end if;
  if public.owner_house_site_overview() ->> 'url' <> 'https://www.own.example' then raise exception 'the new address was not taken over'; end if;

  perform set_config('request.jwt.claim.role', 'service_role', true);
  -- the checks really run for it, and a saved version can be made
  update public.website_maintenance_plans set status = 'paused' where project_id <> site;
  perform public.queue_due_website_maintenance();
  update public.website_maintenance_tasks set scheduled_for = now() - interval '1 minute' where project_id = site;
  task := public.claim_next_website_maintenance_task('test-worker');
  if task is null or task ->> 'project_id' <> site::text then raise exception 'no check could be claimed: %', task; end if;
  perform public.complete_website_maintenance_task((task ->> 'id')::uuid, 'test-worker', '{"healthy": true}'::jsonb);
  perform public.create_verified_project_restore_point(site, 'full_project');

  -- nothing is billed
  perform public.queue_due_billing_attempts();
  if exists (select 1 from public.billing_payment_attempts where client_id = house.id) then raise exception 'the house account was billed'; end if;

  -- no website job of any kind, while a real client still gets one
  if public.enqueue_automation_job(house.id, site, 'website_prepare_safe_branch', 'test57:house') is not null or exists (select 1 from public.automation_jobs where client_id = house.id) then
    raise exception 'a job was created for the house account'; end if;
  if public.enqueue_automation_job(paying, null, 'create_onboarding_welcome', 'test57:client') is null then raise exception 'a real client must still get jobs'; end if;
  perform public.bootstrap_ready_website_automation();
  if exists (select 1 from public.website_automation_runs where client_id = house.id) then raise exception 'a website build was started for the house account'; end if;
  perform pg_temp.refused(format('update public.clients set status = ''approved'' where id = %L', house.id), 'clients_house_account_is_plain');
  perform pg_temp.refused(format('update public.clients set house_account = true, auth_user_id = null where id = %L', paying), 'clients_one_house_account_idx');

  perform pg_temp.as_user(owner_user);
  view := public.owner_house_site_overview();
  if jsonb_array_length(view -> 'checks') <> 1 or not (view -> 'checks' -> 0 ->> 'ok')::boolean or (view ->> 'saved_versions')::int <> 1 or view ->> 'last_saved_at' is null or (view ->> 'open_problems')::int <> 0 then
    raise exception 'overview after a check: %', view; end if;
end $$;
select 'DRAFT_TEST_OK';
rollback;

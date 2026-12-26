-- Regression test for migration 347 (promoted from draft 75) (words and facts for service, town and location pages, changed after the setup). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
begin;
select set_config('request.jwt.claim.role', 'service_role', true);
insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
 ('eeeeeeee-0000-0000-0000-0000000075a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','words-one@synthetic.invalid','',now(),'{}','{"business_name":"Words One","product_family_slug":"business","product_tier_key":"intelligence"}'),
 ('eeeeeeee-0000-0000-0000-0000000075a2','00000000-0000-0000-0000-000000000000','authenticated','authenticated','words-two@synthetic.invalid','',now(),'{}','{"business_name":"Words Two","product_family_slug":"business","product_tier_key":"growth"}');
create or replace function pg_temp.as_user(uid uuid) returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claim.sub', uid::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', uid::text, 'role', 'authenticated')::text, true);
end $f$;
create or replace function pg_temp.as_server() returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claim.role', 'service_role', true);
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
end $f$;
create or replace function pg_temp.refused(statement text, part text) returns void language plpgsql as $f$
begin
  begin execute statement; exception when others then
    if position(part in sqlerrm) = 0 then raise exception 'wrong reason for %: %', statement, sqlerrm; end if;
    return;
  end;
  raise exception 'must be refused: %', statement;
end $f$;

do $$
declare
  u1 uuid := 'eeeeeeee-0000-0000-0000-0000000075a1'; u2 uuid := 'eeeeeeee-0000-0000-0000-0000000075a2';
  c1 uuid; c2 uuid; p1 uuid; p2 uuid; got jsonb; jobs integer; loc uuid; loc2 uuid; fn text; i integer;
begin
  select id into c1 from public.clients where auth_user_id = u1;
  select id into c2 from public.clients where auth_user_id = u2;
  update public.clients set status = 'approved' where id in (c1, c2);
  select id into p1 from public.projects where client_id = c1 limit 1; if p1 is null then insert into public.projects(client_id, project_name) values (c1, 'One') returning id into p1; end if;
  select id into p2 from public.projects where client_id = c2 limit 1; if p2 is null then insert into public.projects(client_id, project_name) values (c2, 'Two') returning id into p2; end if;
  update public.projects set build_plan = '{"product_tier_key":"enterprise","website_template":"business-v2","services":["Roof repair","Gutters"],"service_details":[{"service":"Roof repair","text":"From the form"}],"town_details":[{"town":"Paradise","text":"From the form"}]}' where id = p1;
  update public.projects set build_plan = '{"product_tier_key":"growth","website_template":"business-v2","services":["Lawn"]}' where id = p2;

  -- before the website is live: saved, nothing queued
  perform pg_temp.as_user(u1);
  got := public.save_my_page_words('service', '  roof   repair ', E'We fix leaks.\r\nSame   day \u0007visits.  ');
  if got->'saved' <> '[{"kind":"service","name":"roof repair","words":"We fix leaks.\nSame day visits."}]'::jsonb then raise exception 'words must be kept tidy: %', got->'saved'; end if;
  if (got->>'live')::boolean or got->>'update_at' is not null or exists (select 1 from public.automation_jobs where client_id = c1 and payload->>'source' = 'page_words') then raise exception 'nothing to update before the website is live: %', got; end if;
  if got->'plan'->'services' <> '["Roof repair","Gutters"]'::jsonb or got->'plan'->'town_details'->0->>'town' <> 'Paradise' then raise exception 'the page needs the plan: %', got->'plan'; end if;

  -- live: one update for many edits
  perform pg_temp.as_server();
  insert into public.project_deployment_configs(client_id, project_id, github_owner, github_repo, production_url) values (c1, p1, 'clients', 'one', 'https://one.example.com')
    on conflict (project_id) do update set production_url = excluded.production_url;
  perform pg_temp.as_user(u1);
  got := public.save_my_page_words('service', 'Roof repair', 'Second version');
  if jsonb_array_length(got->'saved') <> 1 or got->'saved'->0->>'words' <> 'Second version' or (got->>'update_at')::timestamptz not between now() and now() + interval '12 minutes' then raise exception 'one row per name, and the update is on its way: %', got; end if;
  perform public.save_my_page_words('town', 'Oroville', 'Old houses by the river');
  select count(*) into jobs from public.automation_jobs where client_id = c1 and payload->>'source' = 'page_words' and job_type = 'website_project_seo_refresh' and payload->>'execution_target' = 'edge';
  if jobs <> 1 then raise exception 'edits close together are one update, not %', jobs; end if;

  -- emptied: a word from the setup form is overruled, an own one is simply gone
  got := public.save_my_page_words('town', 'paradise', ' ');
  if not got->'saved' @> '[{"kind":"town","name":"paradise","words":""}]'::jsonb then raise exception 'the setup form must be overruled: %', got->'saved'; end if;
  got := public.save_my_page_words('town', 'OROVILLE', '');
  if (got->'saved')::text ilike '%oroville%' then raise exception 'nothing to overrule, so no row: %', got->'saved'; end if;

  -- limits
  perform pg_temp.refused($q$select public.save_my_page_words('service', 'Not mine', 'x')$q$, 'not on your list');
  perform pg_temp.refused($q$select public.save_my_page_words('page', 'Home', 'x')$q$, 'Unknown kind');
  perform pg_temp.refused($q$select public.save_my_page_words('town', 'A = B', 'x')$q$, 'Enter a name');
  perform pg_temp.refused($q$select public.save_my_page_words('town', 'Biggs', 'see https://bad.example')$q$, 'web addresses');
  perform pg_temp.refused($q$select public.save_my_page_words('town', 'Biggs', '<b>x</b>')$q$, '< or >');
  perform pg_temp.refused(format('select public.save_my_page_words(%L, %L, %L)', 'town', 'Biggs', repeat('a', 1001)), '1,000');
  for i in 1..12 loop perform public.save_my_page_words('town', 'Town ' || i, 'Words'); end loop;
  perform pg_temp.refused($q$select public.save_my_page_words('town', 'Town 13', 'Words')$q$, 'up to 12');
  perform public.save_my_page_words('town', 'Town 12', 'Changed is fine');

  -- after six updates in a day the next one waits for tomorrow
  perform pg_temp.as_server();
  insert into public.automation_jobs(client_id, project_id, job_type, idempotency_key, payload) select c1, p1, 'website_project_seo_refresh', 'draft75:' || n, '{"source":"page_words"}' from generate_series(1, 5) n;
  perform pg_temp.as_user(u1);
  got := public.save_my_page_words('town', 'Town 1', 'One more');
  if (got->>'update_at')::timestamptz <> (date_trunc('day', now() at time zone 'utc') + interval '1 day 1 minute') at time zone 'utc' then raise exception 'the seventh waits for tomorrow: %', got->>'update_at'; end if;

  -- locations
  perform pg_temp.as_server();
  update public.clients set billing_status = 'active' where id = c1;
  insert into public.client_locations(client_id, location_code, display_name, status, city, state_region, seo_slug, structured_data) values (c1, 'LOC-75-A', 'Chico shop', 'active', 'Chico', 'CA', 'chico', '{"keep":1}') returning id into loc;
  perform pg_temp.as_user(u1);
  got := public.save_my_location_page(loc, '{"words":"Ring the bell.","phone":"(555) 010-3000","address_line":"12  Main St","customers_visit":true,"hours":[{"weekday":1,"start":"09:00","end":"17:00"}]}');
  if got->'locations'->0->'structured_data'->'page' <> '{"words":"Ring the bell.","hours":[{"weekday":1,"start":"09:00","end":"17:00"}],"by_appointment":false,"customers_visit":true}'::jsonb
     or got->'locations'->0->>'address_line1' <> '12 Main St' or got->'locations'->0->>'phone' <> '(555) 010-3000' then raise exception 'location details: %', got; end if;
  if (select structured_data->>'keep' from public.client_locations where id = loc) <> '1' then raise exception 'other data of the location stays'; end if;
  if not exists (select 1 from public.automation_jobs where client_id = c1 and job_type = 'website_location_seo_refresh') then raise exception 'the location lane must hear about it'; end if;
  perform pg_temp.refused(format('select public.save_my_location_page(%L, %L)', loc, '{"customers_visit":true}'), 'street address');
  perform pg_temp.refused(format('select public.save_my_location_page(%L, %L)', loc, '{"phone":"call me"}'), 'phone number');
  perform pg_temp.refused(format('select public.save_my_location_page(%L, %L)', loc, '{"hours":[{"weekday":1,"start":"17:00","end":"09:00"}]}'), 'end after it starts');

  -- another client: own words only, own locations only, own plan only
  perform pg_temp.as_user(u2);
  got := public.get_my_page_words();
  if got->'saved' <> '[]'::jsonb or got->'plan'->>'product_tier_key' <> 'growth' then raise exception 'clients must never see each other: %', got; end if;
  if jsonb_array_length(public.get_my_location_pages()->'locations') <> 0 then raise exception 'no locations of somebody else'; end if;
  perform pg_temp.refused(format('select public.save_my_location_page(%L, %L)', loc, '{}'), 'was not found');
  perform public.save_my_page_words('service', 'Lawn', 'We mow every week');
  perform pg_temp.refused($q$select public.save_my_page_words('town', 'Biggs', 'x')$q$, 'does not include');
  perform pg_temp.as_server();
  update public.projects set build_plan = build_plan || '{"product_tier_key":"starter"}' where id = p2;
  perform pg_temp.as_user(u2);
  perform pg_temp.refused($q$select public.save_my_page_words('service', 'Lawn', 'x')$q$, 'does not include');
  perform pg_temp.as_server();
  update public.clients set pipeline_stopped_at = now() where id = c2;
  perform pg_temp.as_user(u2);
  perform pg_temp.refused($q$select public.save_my_page_words('service', 'Lawn', 'x')$q$, 'not running');
  perform public.get_my_page_words();
  perform set_config('request.jwt.claim.sub', '', true); perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  perform pg_temp.refused('select public.get_my_page_words()', 'Sign in');

  -- who may call and read what
  foreach fn in array array['public.get_my_page_words()', 'public.save_my_page_words(text,text,text)', 'public.get_my_location_pages()', 'public.save_my_location_page(uuid,jsonb)'] loop
    if not has_function_privilege('authenticated', fn, 'execute') or has_function_privilege('anon', fn, 'execute') then raise exception 'wrong grants on %', fn; end if;
  end loop;
  foreach fn in array array['public.nxq_my_page_project(boolean)', 'public.nxq_clean_page_words(text)', 'public.nxq_clean_business_hours(jsonb)'] loop
    if has_function_privilege('authenticated', fn, 'execute') or has_function_privilege('anon', fn, 'execute') then raise exception 'helpers are not for visitors or clients: %', fn; end if;
  end loop;
  if has_table_privilege('authenticated', 'public.client_page_words', 'select') or has_table_privilege('anon', 'public.client_page_words', 'select') or not has_table_privilege('service_role', 'public.client_page_words', 'select')
     or not (select relrowsecurity from pg_class where oid = 'public.client_page_words'::regclass) then raise exception 'the table is closed for everybody but the server'; end if;
end $$;
select 'DRAFT_TEST_OK' as result;
rollback;

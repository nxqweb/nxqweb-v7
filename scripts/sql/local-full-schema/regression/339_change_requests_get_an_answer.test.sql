-- Regression test for migration 339 (promoted from draft 70) (change requests that wait get an answer). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
begin;
select set_config('request.jwt.claim.role', 'service_role', true);
insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
 ('eeeeeeee-0000-0000-0000-0000000070a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','change-one@synthetic.invalid','',now(),'{}','{"business_name":"Change One","product_family_slug":"business","product_tier_key":"starter"}'),
 ('eeeeeeee-0000-0000-0000-0000000070a2','00000000-0000-0000-0000-000000000000','authenticated','authenticated','change-two@synthetic.invalid','',now(),'{}','{"business_name":"Change Two","product_family_slug":"business","product_tier_key":"starter"}'),
 ('eeeeeeee-0000-0000-0000-0000000070b9','00000000-0000-0000-0000-000000000000','authenticated','authenticated','change-owner@synthetic.invalid','',now(),'{}','{}');
insert into public.owner_users(auth_user_id) values ('eeeeeeee-0000-0000-0000-0000000070b9');
create or replace function pg_temp.as_user(uid uuid) returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claim.sub', uid::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', uid::text, 'role', 'authenticated')::text, true);
end $f$;
create or replace function pg_temp.notices(cid uuid, key text) returns bigint language sql as $f$ select count(*) from public.notification_deliveries where client_id = cid and template_key = key and channel = 'in_app' $f$;
create or replace function pg_temp.st(rid uuid) returns text language sql as $f$ select status from public.website_change_requests where id = rid $f$;
create or replace function pg_temp.must_fail(stmt text, expected text) returns void language plpgsql as $f$
begin
  begin execute stmt; exception when others then
    if position(expected in sqlerrm) = 0 then raise exception 'wrong refusal for %: %', stmt, sqlerrm; end if; return;
  end;
  raise exception 'should have been refused: %', stmt;
end $f$;

do $$
declare
  u1 uuid := 'eeeeeeee-0000-0000-0000-0000000070a1'; u2 uuid := 'eeeeeeee-0000-0000-0000-0000000070a2'; ow uuid := 'eeeeeeee-0000-0000-0000-0000000070b9';
  c1 uuid; p1 uuid; a uuid; b uuid; d uuid; res jsonb; fn text; jobs bigint;
begin
  select id into c1 from public.clients where auth_user_id = u1;
  update public.clients set status = 'approved', billing_status = 'active' where auth_user_id in (u1, u2);
  insert into public.owner_approval_requests(client_id, title, summary, request_type, status) values (c1, 'Setup', 'Setup', 'website_setup_review', 'accepted');
  select id into p1 from public.projects where client_id = c1 limit 1; if p1 is null then insert into public.projects(client_id, project_name) values (c1, 'One') returning id into p1; end if;
  update public.projects set build_plan = '{"version":3,"product_family_slug":"business","product_tier_key":"starter","business":{"contact_phone":"555 000 0000"},"services":["Lawn"]}' where id = p1;
  perform pg_temp.as_user(u1);
  a := public.submit_current_client_change_request(p1, 'content', 'New phone', 'Our phone is different now', 'normal', '{"patch":{}}');
  if pg_temp.st(a) <> 'classifying' then raise exception 'a written request is sorted first: %', pg_temp.st(a); end if;

  -- the automatic sorting asks; the client answers; it is sorted again once
  perform set_config('request.jwt.claim.role', 'service_role', true);
  update public.website_change_requests set status = 'needs_info', automation_plan = '{"route":"needs_info","question":"Which number?"}' where id = a;
  perform pg_temp.as_user(u2);
  perform pg_temp.must_fail(format('select public.answer_current_client_change_request(%L, ''555'')', a), 'not found');
  perform pg_temp.must_fail('select public.owner_waiting_change_requests()', 'Owner access required');
  perform pg_temp.must_fail(format('select public.owner_decide_change_request(%L, ''done'')', a), 'Owner access required');
  perform pg_temp.as_user(u1);
  perform pg_temp.must_fail(format('select public.answer_current_client_change_request(%L, '' '')', a), 'Write an answer');
  select count(*) into jobs from public.automation_jobs where client_id = c1 and job_type = 'classify_website_change_request';
  perform public.answer_current_client_change_request(a, '555 111 2222');
  if pg_temp.st(a) <> 'classifying' or (select count(*) from public.automation_jobs where client_id = c1 and job_type = 'classify_website_change_request') <> jobs + 1
     or (select description from public.website_change_requests where id = a) not like '%Answer from the client: 555 111 2222' then raise exception 'the first answer is sorted again'; end if;
  perform pg_temp.must_fail(format('select public.answer_current_client_change_request(%L, ''again'')', a), 'already answered');
  perform set_config('request.jwt.claim.role', 'service_role', true);
  update public.website_change_requests set status = 'needs_info', automation_plan = automation_plan || '{"question":"Are you sure?"}' where id = a;
  perform pg_temp.as_user(u1);
  perform public.answer_current_client_change_request(a, 'Yes, really');
  if pg_temp.st(a) <> 'blocked' or pg_temp.notices(c1, 'account_owner_change_waiting') <> 1 then raise exception 'the second answer goes to a person, who is told'; end if;

  -- the owner sees it, asks, gets the answer back, and applies the fact
  perform pg_temp.as_user(ow);
  res := public.owner_waiting_change_requests();
  if jsonb_array_length((select r->'answers' from jsonb_array_elements(res) r where r->>'id' = a::text)) <> 2 then raise exception 'the owner sees both answers: %', res; end if;
  perform pg_temp.must_fail(format('select public.owner_decide_change_request(%L, ''apply'', null, ''{"contact_phone":"555 111 2222"}'')', a), 'has not been built yet');
  perform public.owner_decide_change_request(a, 'ask', 'Is this also your text number?');
  if pg_temp.st(a) <> 'needs_info' then raise exception 'asking waits for the client'; end if;
  perform pg_temp.as_user(u1);
  perform public.answer_current_client_change_request(a, 'Yes it is');
  if pg_temp.st(a) <> 'blocked' then raise exception 'an answer to the owner comes back to the owner'; end if;
  insert into public.website_automation_runs(client_id, project_id, status, source_branch) values (c1, p1, 'published', 'nxq/one');
  perform pg_temp.as_user(ow);
  foreach fn in array array['{}', '{"price":"5"}', '{"contact_email":"nope"}', '{"contact_phone":"call me"}', '{"add_services":"x"}', '{"add_services":[]}', '{"about":""}'] loop
    perform pg_temp.must_fail(format('select public.owner_decide_change_request(%L, ''apply'', null, %L)', a, fn), '');
  end loop;
  perform public.owner_decide_change_request(a, 'apply', null, '{"contact_phone":"555 111 2222","add_services":["Hedges"]}');
  if pg_temp.st(a) <> 'queued' or not exists (select 1 from public.automation_jobs where client_id = c1 and job_type = 'website_apply_change_request' and status = 'queued' and execution_target = 'edge') then raise exception 'the fact goes to the normal lane'; end if;
  perform set_config('request.jwt.claim.role', 'service_role', true);
  perform public.apply_structured_website_change_atomic(a, c1, p1);
  if (select build_plan->'business'->>'contact_phone' || (build_plan->'services')::text from public.projects where id = p1) <> '555 111 2222["Lawn", "Hedges"]' then raise exception 'the normal lane accepts it'; end if;
  -- it fails later: other facts can be applied on the same request
  update public.website_change_requests set status = 'failed', last_error = 'Build failed' where id = a;
  perform pg_temp.as_user(ow);
  perform public.owner_decide_change_request(a, 'apply', null, '{"contact_phone":"555 333 4444"}');
  perform set_config('request.jwt.claim.role', 'service_role', true);
  perform public.apply_structured_website_change_atomic(a, c1, p1);
  if (select build_plan->'business'->>'contact_phone' from public.projects where id = p1) <> '555 333 4444' then raise exception 'a second try must apply its own facts'; end if;

  -- rebuild: exactly one new build, and not while one runs
  perform pg_temp.as_user(u1);
  b := public.submit_current_client_change_request(p1, 'image', 'New photos', 'I uploaded new photos', 'normal', '{"patch":{}}');
  d := public.submit_current_client_change_request(p1, 'domain', 'Another domain', 'I want another address', 'normal', '{"patch":{}}');
  perform set_config('request.jwt.claim.role', 'service_role', true);
  update public.website_change_requests set status = 'cancelled' where id = a;
  update public.website_change_requests set status = 'blocked', last_error = 'Needs a person' where id in (b, d);
  perform pg_temp.as_user(ow);
  perform public.owner_decide_change_request(b, 'rebuild');
  perform pg_temp.must_fail(format('select public.owner_decide_change_request(%L, ''rebuild'')', b), 'not waiting any more');
  perform set_config('request.jwt.claim.role', 'service_role', true);
  perform public.bootstrap_ready_website_automation(); perform public.bootstrap_ready_website_automation();
  if (select count(*) from public.website_automation_runs where project_id = p1) <> 2 then raise exception 'one new build'; end if;
  perform pg_temp.as_user(ow);
  perform pg_temp.must_fail(format('select public.owner_decide_change_request(%L, ''rebuild'')', d), 'already running');

  -- no, and done by hand
  perform pg_temp.must_fail(format('select public.owner_decide_change_request(%L, ''decline'')', d), 'few words');
  perform public.owner_decide_change_request(d, 'decline', 'That address is taken');
  if pg_temp.st(d) <> 'cancelled' or pg_temp.notices(c1, 'account_change_declined') <> 1 or (select automation_plan->>'client_note' from public.website_change_requests where id = d) <> 'That address is taken' then raise exception 'the client hears the no and can read why'; end if;
  if exists (select 1 from public.notification_deliveries where client_id = c1 and body like '%address is taken%') then raise exception 'a notice never repeats typed text'; end if;
  perform set_config('request.jwt.claim.role', 'service_role', true);
  update public.website_change_requests set status = 'blocked' where id = d;
  perform pg_temp.as_user(ow);
  perform public.owner_decide_change_request(d, 'done', 'It works now');
  if pg_temp.st(d) <> 'published' or not exists (select 1 from public.notification_deliveries where client_id = c1 and body = 'The change you asked for is done.') then raise exception 'done by hand is told'; end if;
  if exists (select 1 from jsonb_array_elements(public.owner_waiting_change_requests()) r where r->>'id' in (a::text, b::text, d::text)) then raise exception 'nothing decided stays in the list'; end if;

  -- a request nobody sorted for a day shows up by itself
  perform pg_temp.as_user(u1);
  d := public.submit_current_client_change_request(p1, 'other', 'Something', 'Something else please', 'normal', '{"patch":{}}');
  perform pg_temp.as_user(ow);
  if exists (select 1 from jsonb_array_elements(public.owner_waiting_change_requests()) r where r->>'id' = d::text) then raise exception 'a new one is still being sorted'; end if;
  update public.website_change_requests set updated_at = now() - interval '25 hours' where id = d;
  if not exists (select 1 from jsonb_array_elements(public.owner_waiting_change_requests()) r where r->>'id' = d::text) then raise exception 'a stuck one must show up'; end if;

  foreach fn in array array['public.owner_waiting_change_requests()', 'public.owner_decide_change_request(uuid,text,text,jsonb)', 'public.answer_current_client_change_request(uuid,text)'] loop
    if has_function_privilege('anon', fn, 'execute') or not has_function_privilege('authenticated', fn, 'execute') then raise exception 'wrong grants on %', fn; end if;
  end loop;
end $$;

-- a client's own row starts at the beginning
select pg_temp.as_user('eeeeeeee-0000-0000-0000-0000000070a1');
grant execute on all functions in schema pg_temp to authenticated;
set local role authenticated;
do $$
declare c uuid; p uuid;
begin
  select id into c from public.clients limit 1; select id into p from public.projects where client_id = c limit 1;
  insert into public.website_change_requests(client_id, project_id, request_type, title, description, requested_by_auth_user_id) values (c, p, 'content', 'Plain one', 'A plain request', auth.uid());
  begin
    insert into public.website_change_requests(client_id, project_id, request_type, title, description, requested_by_auth_user_id, status, automation_plan) values (c, p, 'content', 'Skips ahead', 'A request that skips ahead', auth.uid(), 'queued', '{"atomic_change_applied":true}');
  exception when insufficient_privilege then return;
  end;
  raise exception 'a request must not skip ahead';
end $$;
reset role;
select 'DRAFT_TEST_OK';
rollback;

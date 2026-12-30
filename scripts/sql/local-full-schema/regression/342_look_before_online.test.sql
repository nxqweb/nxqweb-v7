-- Regression test for migration 342 (promoted from draft 73) (the client looks before the first website goes online). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
begin;
select set_config('request.jwt.claim.role', 'service_role', true);
insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
 ('eeeeeeee-0000-0000-0000-0000000073a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','look-one@synthetic.invalid','',now(),'{}','{"business_name":"Look One","product_family_slug":"business","product_tier_key":"starter"}'),
 ('eeeeeeee-0000-0000-0000-0000000073a2','00000000-0000-0000-0000-000000000000','authenticated','authenticated','look-two@synthetic.invalid','',now(),'{}','{"business_name":"Look Two","product_family_slug":"business","product_tier_key":"starter"}'),
 ('eeeeeeee-0000-0000-0000-0000000073b9','00000000-0000-0000-0000-000000000000','authenticated','authenticated','look-owner@synthetic.invalid','',now(),'{}','{}');
insert into public.owner_users(auth_user_id) values ('eeeeeeee-0000-0000-0000-0000000073b9');
create or replace function pg_temp.as_user(uid uuid) returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claim.sub', coalesce(uid::text, ''), true); perform set_config('request.jwt.claim.role', case when uid is null then 'service_role' else 'authenticated' end, true);
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', case when uid is null then 'service_role' else 'authenticated' end)::text, true);
end $f$;
create or replace function pg_temp.must_fail(stmt text, expected text) returns void language plpgsql as $f$
begin
  begin execute stmt; exception when others then if position(expected in sqlerrm) = 0 then raise exception 'wrong refusal for %: %', stmt, sqlerrm; end if; return; end;
  raise exception 'should have been refused: %', stmt;
end $f$;
create or replace function pg_temp.newest(pid uuid) returns uuid language sql as $f$ select id from public.website_automation_runs where project_id = pid order by (status in ('published','cancelled','failed')), started_at desc limit 1 $f$;
create or replace function pg_temp.st(rid uuid) returns text language sql as $f$ select status from public.website_automation_runs where id = rid $f$;
create or replace function pg_temp.promotions(rid uuid) returns bigint language sql as $f$ select count(*) from public.automation_jobs where job_type = 'website_promote_production' and payload->>'website_automation_run_id' = rid::text $f$;
-- what build-business-website does when the checked version is ready
create or replace function pg_temp.built(rid uuid) returns void language plpgsql as $f$
begin
  update public.website_automation_steps set status = 'completed' where run_id = rid and step_key = 'run_quality_checks';
  update public.website_automation_runs set status = 'preview_ready', current_step = 'client_review' where id = rid;
  update public.website_automation_steps set status = 'completed', output = '{"preview_url":"https://look.example.app","verified_preview_commit_sha":"abc"}' where run_id = rid and step_key = 'client_review';
end $f$;
-- a change whose facts are in the plan, the way apply-business-change-request leaves it
create or replace function pg_temp.applied(cid uuid) returns uuid language plpgsql as $f$
declare rid uuid;
begin
  update public.website_change_requests set status = 'queued', automation_plan = '{"atomic_change_applied":true}' where id = cid;
  perform public.bootstrap_ready_website_automation();
  select (automation_plan->>'website_automation_run_id')::uuid into rid from public.website_change_requests where id = cid;
  update public.website_change_requests set status = 'building' where id = cid;
  return rid;
end $f$;
do $$
declare u1 uuid := 'eeeeeeee-0000-0000-0000-0000000073a1'; u2 uuid := 'eeeeeeee-0000-0000-0000-0000000073a2'; ow uuid := 'eeeeeeee-0000-0000-0000-0000000073b9';
  c1 uuid; c2 uuid; p1 uuid; p2 uuid; r1 uuid; r2 uuid; r3 uuid; r4 uuid; x uuid; a uuid; b uuid; d uuid; res jsonb;
begin
  select id into c1 from public.clients where auth_user_id = u1; select id into c2 from public.clients where auth_user_id = u2;
  update public.clients set status = 'approved', billing_status = 'active' where id in (c1, c2);
  insert into public.owner_approval_requests(client_id, title, summary, request_type, status) values (c1, 'Setup', 'Setup', 'website_setup_review', 'accepted'), (c2, 'Setup', 'Setup', 'website_setup_review', 'accepted');
  select id into p1 from public.projects where client_id = c1 limit 1; if p1 is null then insert into public.projects(client_id, project_name) values (c1, 'One') returning id into p1; end if;
  select id into p2 from public.projects where client_id = c2 limit 1; if p2 is null then insert into public.projects(client_id, project_name) values (c2, 'Two') returning id into p2; end if;
  update public.projects set build_plan = '{"version":1,"product_family_slug":"business","product_tier_key":"starter"}' where id in (p1, p2);
  perform public.bootstrap_ready_website_automation(); r1 := pg_temp.newest(p1); x := pg_temp.newest(p2);

  -- switched off: exactly as before
  perform pg_temp.built(x);
  if pg_temp.st(x) <> 'preview_ready' or pg_temp.promotions(x) <> 1 or exists (select 1 from public.site_looks) then raise exception 'off changes nothing'; end if;

  perform pg_temp.as_user(u1);
  perform pg_temp.must_fail('select public.owner_site_looks()', 'Owner access'); perform pg_temp.must_fail(format('select public.owner_put_website_online(%L)', r1), 'Owner access');
  perform pg_temp.as_user(ow);
  perform pg_temp.must_fail('select public.owner_site_looks(''{"ask_first":true,"days":0}'')', '1 to 14'); perform pg_temp.must_fail('select public.owner_site_looks(''{"days":3}'')', 'on or off');
  res := public.owner_site_looks('{"ask_first":true,"days":3}'); if not (res->>'ask_first')::boolean or jsonb_array_length(res->'waiting') <> 0 then raise exception 'settings: %', res; end if;

  -- the first website waits, the client is told once, and nothing is promoted; a repeated last step changes nothing
  perform pg_temp.as_user(null); perform pg_temp.built(r1); perform pg_temp.built(r1);
  if pg_temp.st(r1) <> 'client_review' or pg_temp.promotions(r1) <> 0 then raise exception 'the first website waits'; end if;
  if (select count(*) from public.notification_deliveries where client_id = c1 and template_key = 'account_look_at_website') <> 1 then raise exception 'told once'; end if;
  perform pg_temp.as_user(u2);
  if public.current_client_site_look() is not null then raise exception 'another client sees nothing'; end if;
  perform pg_temp.must_fail('select public.decide_current_client_site_look(''ok'')', 'no website waiting');
  perform pg_temp.as_user(u1);
  res := public.current_client_site_look(); if res->>'preview_url' <> 'https://look.example.app' or res->>'state' <> 'waiting' or (res->>'rounds_left')::int <> 3 then raise exception 'look: %', res; end if;
  perform pg_temp.must_fail('select public.decide_current_client_site_look(''changes'', ''x'')', 'Write what you want'); perform pg_temp.must_fail('select public.decide_current_client_site_look(''maybe'')', 'Choose to put');

  -- round one: the client asks for a change; the waiting version stays until the change is ready to be built, then a new one is built and shown
  res := public.decide_current_client_site_look('changes', 'Please make the phone number bigger'); if res->>'state' <> 'changes' or (res->>'rounds_left')::int <> 2 then raise exception 'changes: %', res; end if;
  perform pg_temp.must_fail('select public.decide_current_client_site_look(''changes'', ''And one more thing'')', 'already working');
  select change_request_id into a from public.site_looks where run_id = r1;
  if (select title from public.website_change_requests where id = a) <> 'Changes before my website goes online' or pg_temp.st(r1) <> 'client_review' then raise exception 'a normal change request is made'; end if;
  perform pg_temp.as_user(null);
  update public.site_looks set goes_online_at = now() - interval '1 hour' where run_id = r1; perform public.nxq_check_site_looks();
  if pg_temp.st(r1) <> 'client_review' then raise exception 'time never overrules an open change'; end if;
  r2 := pg_temp.applied(a);
  if pg_temp.st(r1) <> 'cancelled' or r2 is null or r2 = r1 then raise exception 'the change replaces the waiting version'; end if;
  update public.website_automation_runs set started_at = now() + interval '1 second' where id = r2;
  perform pg_temp.built(r2); if pg_temp.st(r2) <> 'client_review' then raise exception 'the new version is shown again'; end if;

  -- round two: declined by the owner, so the client gets the choice back
  perform pg_temp.as_user(u1); perform public.decide_current_client_site_look('changes', 'Give me a free domain too'); select change_request_id into b from public.site_looks where run_id = r2;
  perform pg_temp.as_user(ow); perform public.owner_decide_change_request(b, 'decline', 'That is not part of the plan', null);
  perform pg_temp.as_user(u1); res := public.current_client_site_look(); if res->>'state' <> 'waiting' or (res->>'goes_online_at')::timestamptz < now() + interval '1 day' then raise exception 'after a no the client chooses again: %', res; end if;

  -- round three: the owner rebuilds it; the first change is finished together with it and is never called failed
  perform public.decide_current_client_site_look('changes', 'Then a warmer photo please'); select change_request_id into d from public.site_looks where run_id = r2;
  perform pg_temp.as_user(ow); perform public.owner_decide_change_request(d, 'rebuild', null, null);
  perform pg_temp.as_user(null); perform public.bootstrap_ready_website_automation(); r3 := (select (automation_plan->>'website_automation_run_id')::uuid from public.website_change_requests where id = d);
  if r3 is null or pg_temp.st(r2) <> 'cancelled' or (select status from public.website_change_requests where id = a) <> 'building' then raise exception 'round three: % %', r3, (select status from public.website_change_requests where id = a); end if;
  perform pg_temp.built(r3);
  perform pg_temp.as_user(ow); if jsonb_array_length(public.owner_site_looks()->'waiting') <> 1 then raise exception 'the owner sees who is looking'; end if;

  -- a reminder a day before, then online by itself, with the normal promotion
  perform pg_temp.as_user(null);
  update public.site_looks set goes_online_at = now() + interval '20 hours', created_at = now() - interval '2 days' where run_id = r3;
  perform public.nxq_check_site_looks(); perform public.nxq_check_site_looks();
  if (select count(*) from public.notification_deliveries where client_id = c1 and template_key = 'account_look_reminder') <> 1 then raise exception 'one reminder'; end if;
  update public.site_looks set goes_online_at = now() - interval '1 minute' where run_id = r3;
  update public.clients set pipeline_stopped_at = now() where id = c1; perform public.nxq_check_site_looks(); if pg_temp.st(r3) <> 'client_review' then raise exception 'a stopped client never goes online'; end if;
  update public.clients set pipeline_stopped_at = null where id = c1; perform public.nxq_check_site_looks();
  if pg_temp.st(r3) <> 'preview_ready' or pg_temp.promotions(r3) <> 1 or (select decision from public.site_looks where run_id = r3) <> 'time' then raise exception 'online by itself'; end if;
  update public.website_automation_runs set status = 'published', completed_at = now() where id = r3;
  if (select count(*) from public.website_change_requests where id in (a, d) and status = 'published') <> 2 then raise exception 'both changes are done'; end if;
  -- three rounds are used, and later updates of a live website never wait
  perform pg_temp.as_user(u1); b := public.submit_current_client_change_request(p1, 'content', 'Later change', 'A later change', 'normal', '{"patch":{}}');
  perform pg_temp.as_user(null); r4 := pg_temp.applied(b); perform pg_temp.built(r4);
  if pg_temp.st(r4) <> 'preview_ready' or pg_temp.promotions(r4) <> 1 then raise exception 'updates never wait'; end if;

  if has_function_privilege('anon', 'public.current_client_site_look()', 'execute') or has_function_privilege('authenticated', 'public.nxq_release_website(uuid,text)', 'execute') or has_function_privilege('authenticated', 'public.nxq_check_site_looks()', 'execute')
     or has_table_privilege('authenticated', 'public.site_looks', 'select') then raise exception 'rights'; end if;
end $$;
select 'DRAFT_TEST_OK';
rollback;

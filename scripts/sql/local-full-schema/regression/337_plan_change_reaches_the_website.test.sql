-- Regression test for migration 337 (promoted from draft 68) (an approved plan change reaches the website and the client). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
begin;
select set_config('request.jwt.claim.role', 'service_role', true);
insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
 ('eeeeeeee-0000-0000-0000-0000000068a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','plan-one@synthetic.invalid','',now(),'{}','{"business_name":"Plan One","product_family_slug":"business","product_tier_key":"starter"}'),
 ('eeeeeeee-0000-0000-0000-0000000068a2','00000000-0000-0000-0000-000000000000','authenticated','authenticated','plan-two@synthetic.invalid','',now(),'{}','{"business_name":"Plan Two","product_family_slug":"business","product_tier_key":"growth"}'),
 ('eeeeeeee-0000-0000-0000-0000000068a9','00000000-0000-0000-0000-000000000000','authenticated','authenticated','plan-owner@synthetic.invalid','',now(),'{}','{}');
insert into public.owner_users(auth_user_id) values ('eeeeeeee-0000-0000-0000-0000000068a9');
create or replace function pg_temp.as_user(uid uuid) returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claim.sub', uid::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', uid::text, 'role', 'authenticated')::text, true);
end $f$;
create or replace function pg_temp.approval(cid uuid) returns uuid language sql as $f$ select id from public.owner_approval_requests where client_id = cid and request_type = 'client_plan_change' and status = 'pending' $f$;

do $$
declare
  u1 uuid := 'eeeeeeee-0000-0000-0000-0000000068a1'; u2 uuid := 'eeeeeeee-0000-0000-0000-0000000068a2'; ow uuid := 'eeeeeeee-0000-0000-0000-0000000068a9';
  c1 uuid; c2 uuid; p1 uuid; p2 uuid; plan jsonb; req public.website_change_requests%rowtype; run_one uuid; body_text text; fn text;
begin
  select id into c1 from public.clients where auth_user_id = u1;
  select id into c2 from public.clients where auth_user_id = u2;
  update public.clients set status = 'approved' where id in (c1, c2);
  insert into public.owner_approval_requests(client_id, title, summary, request_type, status) values (c1, 'Setup', 'Setup', 'website_setup_review', 'accepted'), (c2, 'Setup', 'Setup', 'website_setup_review', 'accepted');
  select id into p1 from public.projects where client_id = c1 limit 1; if p1 is null then insert into public.projects(client_id, project_name) values (c1, 'One') returning id into p1; end if;
  select id into p2 from public.projects where client_id = c2 limit 1; if p2 is null then insert into public.projects(client_id, project_name) values (c2, 'Two') returning id into p2; end if;
  update public.projects set build_plan = '{"version":"v4-plan","product_family_slug":"business","product_tier_key":"starter","website_template":"business-v2","services":["Lawn"],"information_architecture":{"pages":["Home","Services","Contact"],"primary_cta":"Contact us"}}' where id = p1;
  insert into public.website_automation_runs(client_id, project_id, status, source_branch) values (c1, p1, 'published', 'nxq/one');

  -- up: starter to growth, on a website that exists
  perform pg_temp.as_user(u1);
  perform public.request_client_plan_change('business', 'growth', 'More pages please');
  perform pg_temp.as_user(ow);
  perform public.resolve_client_plan_change(pg_temp.approval(c1), 'accepted', 'Approved, thank you', 12.5, null);
  select build_plan into plan from public.projects where id = p1;
  if plan->>'product_tier_key' <> 'growth' or plan->'version' <> '2'::jsonb or plan->'information_architecture'->'pages' <> '["Home","Services","About","Contact"]'::jsonb
     or plan->'information_architecture'->>'primary_cta' <> 'Contact us' or plan->'services' <> '["Lawn"]'::jsonb then raise exception 'the website plan must follow and keep everything else: %', plan; end if;
  if (select count(*) from public.website_change_requests where client_id = c1) <> 1 then raise exception 'one website update must be queued'; end if;
  select * into req from public.website_change_requests where client_id = c1;
  if req.status <> 'queued' or req.automation_plan->>'atomic_change_applied' <> 'true' then raise exception 'the update must be ready for the normal lane: %', req.status; end if;
  perform set_config('request.jwt.claim.role', 'service_role', true);
  perform public.bootstrap_ready_website_automation();
  perform public.bootstrap_ready_website_automation();
  if (select count(*) from public.website_automation_runs where project_id = p1) <> 2 then raise exception 'exactly one new build must start'; end if;
  select id into run_one from public.website_automation_runs where project_id = p1 and status <> 'published';
  if (select input->'build_plan'->>'product_tier_key' from public.website_automation_steps where run_id = run_one and step_key = 'generate_website_draft') <> 'growth' then raise exception 'the new build must use the new plan'; end if;
  select body into body_text from public.notification_deliveries where client_id = c1 and template_key = 'account_plan_changed' and recipient_kind = 'client' and channel = 'in_app';
  if body_text is null or body_text not like '%Growth%$100.00 a month%$12.50%being updated%' then raise exception 'the client is told the plan, the price, the one-time amount and the update: %', body_text; end if;

  -- down, on a website that was never built: the plan follows, nothing is queued
  update public.projects set build_plan = '{"version":7,"product_family_slug":"business","product_tier_key":"growth","website_template":"business-v2","information_architecture":{"pages":["Home","Services","About","Contact"]}}' where id = p2;
  perform pg_temp.as_user(u2);
  perform public.request_client_plan_change('business', 'starter', null);
  perform pg_temp.as_user(ow);
  perform public.resolve_client_plan_change(pg_temp.approval(c2), 'accepted', 'Approved', null, null);
  select build_plan into plan from public.projects where id = p2;
  if plan->>'product_tier_key' <> 'starter' or plan->'version' <> '8'::jsonb then raise exception 'a smaller plan must follow too: %', plan; end if;
  if exists (select 1 from public.website_change_requests where client_id = c2) then raise exception 'a website that was never built needs no update'; end if;

  -- declined, and another product: the website plan stays, the client is told once
  perform pg_temp.as_user(u2);
  perform public.request_client_plan_change('business', 'intelligence', null);
  perform pg_temp.as_user(ow);
  perform public.resolve_client_plan_change(pg_temp.approval(c2), 'denied', 'Not possible right now', null, null);
  if (select build_plan->>'product_tier_key' from public.projects where id = p2) <> 'starter' or (select count(*) from public.notification_deliveries where client_id = c2 and template_key = 'account_plan_change_declined') <> 1 then raise exception 'a declined change must only tell the client'; end if;
  if exists (select 1 from public.notification_deliveries where client_id = c2 and body like '%Not possible right now%') then raise exception 'a notice never repeats typed text'; end if;
  perform pg_temp.as_user(u2);
  perform public.request_client_plan_change('commerce', 'growth', null);
  perform pg_temp.as_user(ow);
  perform public.resolve_client_plan_change(pg_temp.approval(c2), 'accepted', 'Approved', null, null);
  if (select build_plan->>'product_tier_key' from public.projects where id = p2) <> 'starter' or exists (select 1 from public.website_change_requests where client_id = c2) then raise exception 'another product must not rewrite the website plan'; end if;

  foreach fn in array array['public.nxq_build_plan_for_tier(jsonb,text)', 'public.nxq_plan_change_reaches_website(public.client_plan_change_requests)', 'public.nxq_after_plan_change_decision()'] loop
    if has_function_privilege('authenticated', fn, 'execute') or has_function_privilege('anon', fn, 'execute') then raise exception 'nobody calls % from outside', fn; end if;
  end loop;
end $$;
select 'DRAFT_TEST_OK';
rollback;

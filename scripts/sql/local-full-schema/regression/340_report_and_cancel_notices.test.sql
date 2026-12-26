-- Regression test for migration 340 (promoted from draft 71) (report ready, plan cancelled). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
begin;
select set_config('request.jwt.claim.role', 'service_role', true);
insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
 ('eeeeeeee-0000-0000-0000-0000000071a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','report-one@synthetic.invalid','',now(),'{}','{"business_name":"Report One","product_family_slug":"business","product_tier_key":"starter"}'),
 ('eeeeeeee-0000-0000-0000-0000000071b9','00000000-0000-0000-0000-000000000000','authenticated','authenticated','report-owner@synthetic.invalid','',now(),'{}','{}');
insert into public.owner_users(auth_user_id) values ('eeeeeeee-0000-0000-0000-0000000071b9');
create or replace function pg_temp.notices(cid uuid, key text) returns bigint language sql as $f$ select count(*) from public.notification_deliveries where client_id = cid and template_key = key and recipient_kind = 'client' $f$;
do $$
declare c uuid; p uuid; m uuid; this_month date := (date_trunc('month', now()) - interval '1 month')::date;
begin
  select id into c from public.clients where auth_user_id = 'eeeeeeee-0000-0000-0000-0000000071a1';
  update public.clients set status = 'approved', billing_status = 'active' where id = c;
  select id into p from public.projects where client_id = c limit 1; if p is null then insert into public.projects(client_id, project_name) values (c, 'One') returning id into p; end if;
  select id into m from public.website_maintenance_plans where project_id = p; if m is null then insert into public.website_maintenance_plans(client_id, project_id) values (c, p) returning id into m; end if;
  insert into public.website_monthly_reports(maintenance_plan_id, client_id, project_id, report_month) values (m, c, p, this_month), (m, c, p, (this_month - interval '5 months')::date);
  update public.website_monthly_reports set status = 'ready' where client_id = c and report_month <> this_month;
  if pg_temp.notices(c, 'account_report_ready') <> 0 then raise exception 'an old report is not news'; end if;
  update public.website_monthly_reports set status = 'ready' where client_id = c; update public.website_monthly_reports set status = 'draft' where client_id = c; update public.website_monthly_reports set status = 'ready' where client_id = c;
  if pg_temp.notices(c, 'account_report_ready') <> 1 then raise exception 'a new report is told once, got %', pg_temp.notices(c, 'account_report_ready'); end if;

  perform set_config('request.jwt.claim.sub', 'eeeeeeee-0000-0000-0000-0000000071b9', true); perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform public.owner_cancel_client(c, 'Asked to stop, all fine'); perform public.owner_cancel_client(c, 'Asked to stop, all fine');
  if pg_temp.notices(c, 'account_cancelled') <> 1 then raise exception 'a cancelled plan is told once'; end if;
  if exists (select 1 from public.notification_deliveries where client_id = c and body like '%all fine%') then raise exception 'the owner note stays with the owner'; end if;
  if has_function_privilege('authenticated', 'public.nxq_notify_cancelled()', 'execute') or has_function_privilege('authenticated', 'public.nxq_notify_report_ready()', 'execute') then raise exception 'nobody calls these from outside'; end if;
end $$;
select 'DRAFT_TEST_OK';
rollback;

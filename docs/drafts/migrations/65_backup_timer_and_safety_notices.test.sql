-- Sidecar test for draft 65 (missed backups and alerts about a live website reach the owner, once, never for a test client). Rolled back. Must end by selecting DRAFT_TEST_OK.
begin;
select set_config('request.jwt.claim.role', 'service_role', true);
insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
 ('eeeeeeee-0000-0000-0000-0000000056a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','safe-one@synthetic.invalid','',now(),'{}','{"business_name":"Safe One","product_family_slug":"business"}'),
 ('eeeeeeee-0000-0000-0000-0000000056a2','00000000-0000-0000-0000-000000000000','authenticated','authenticated','safe-two@synthetic.invalid','',now(),'{}','{"business_name":"Safe Two","product_family_slug":"business"}');
do $$
declare
  one uuid := (select id from public.clients where auth_user_id = 'eeeeeeee-0000-0000-0000-0000000056a1');
  two uuid := (select id from public.clients where auth_user_id = 'eeeeeeee-0000-0000-0000-0000000056a2');
  p1 uuid; p2 uuid; n int; row_now record;
begin
  insert into public.projects(client_id, project_name) values (one, 'Safe site') returning id into p1;
  insert into public.projects(client_id, project_name) values (two, 'Test site') returning id into p2;
  update public.clients set qa_only = true, monthly_price = 0, billing_status = 'not_configured', billing_provider = null, billing_due_at = null, billing_overdue_since = null, billing_frozen_at = null where id = two;

  perform public.nxq_watch_nightly_backup();
  select count(*) into n from public.notification_deliveries where template_key = 'security_owner_backup_missed';
  if n <> 0 then raise exception 'backups that were never switched on must stay quiet'; end if;
  perform public.record_worker_heartbeat('run-nightly-backup', 'scheduler', 'healthy', '{}', null);
  perform public.nxq_watch_nightly_backup();
  select count(*) into n from public.notification_deliveries where template_key = 'security_owner_backup_missed';
  if n <> 0 then raise exception 'a fresh backup must stay quiet'; end if;
  update public.automation_worker_heartbeats set last_success_at = now() - interval '27 hours' where worker_key = 'run-nightly-backup';
  perform public.record_worker_heartbeat('run-nightly-backup', 'scheduler', 'error', '{}', 'Backup storage answered 403 (PUT).');
  perform public.nxq_watch_nightly_backup(); perform public.nxq_watch_nightly_backup();
  select count(*) into n from public.notification_deliveries where template_key = 'security_owner_backup_missed' and recipient_kind = 'owner' and client_id is null;
  if n <> 1 then raise exception 'a missed backup must be told once, got %', n; end if;
  select public.notification_delivery_decision(id)->>'decision' as decision into row_now from public.notification_deliveries where template_key = 'security_owner_backup_missed';
  if row_now.decision <> 'immediate' then raise exception 'the notice must go out right away, got %', row_now.decision; end if;
  update public.notification_deliveries set status = 'sending' where template_key = 'security_owner_backup_missed'; -- the money guard must let it through

  insert into public.website_maintenance_alerts(client_id, project_id, severity, alert_type, summary) values (one, p1, 'critical', 'page_changed_without_update', 'changed'), (one, p1, 'critical', 'page_changed_without_update', 'changed again'), (two, p2, 'critical', 'page_changed_without_update', 'test client');
  insert into public.website_maintenance_alerts(client_id, project_id, severity, alert_type, summary, details) values (one, p1, 'high', 'maintenance_retry_exhausted', 'down', '{"task_type":"uptime_check"}'), (one, p1, 'warning', 'maintenance_retry_exhausted', 'links', '{"task_type":"broken_link_scan"}');
  select count(*) filter (where template_key = 'security_owner_site_changed') as changed, count(*) filter (where template_key = 'security_owner_site_down') as down, count(*) filter (where client_id = two) as test into row_now
    from public.notification_deliveries where template_key like 'security_owner_site%';
  if row_now.changed <> 1 or row_now.down <> 1 or row_now.test <> 0 then raise exception 'site alerts: one notice per kind, none for a test client, got %', row_to_json(row_now); end if;
  update public.notification_deliveries set status = 'sending' where template_key like 'security_owner_site%';
  perform public.dispatch_nightly_backup();
  if has_function_privilege('authenticated', 'public.dispatch_nightly_backup()', 'execute') or has_function_privilege('anon', 'public.nxq_owner_safety_notice(uuid,text,text,text,interval)', 'execute')
     or has_function_privilege('authenticated', 'public.nxq_watch_nightly_backup()', 'execute') then raise exception 'these are for the server only'; end if;
end $$;
-- What a signed-in client sees of it: nothing.
select set_config('request.jwt.claim.sub', 'eeeeeeee-0000-0000-0000-0000000056a1', true), set_config('request.jwt.claim.role', 'authenticated', true);
set local role authenticated;
do $$ begin if exists (select 1 from public.notification_deliveries where template_key like 'security_owner%') then raise exception 'a client must never see the owner''s safety notices'; end if; end $$;
reset role;
select 'DRAFT_TEST_OK';
rollback;

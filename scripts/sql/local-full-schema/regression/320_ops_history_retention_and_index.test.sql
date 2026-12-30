-- Regression test for migration 320 (promoted from draft 34; operational history retention + watchdog index). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
-- The four tables are emptied first INSIDE this transaction (rolled back at the end), so every count below is exact.
begin;
set local timezone = 'UTC';
select set_config('request.jwt.claim.role', 'service_role', true);

delete from public.automation_audit_log;
delete from public.website_maintenance_tasks;
delete from public.nxq_provider_health_events;
delete from public.nxq_platform_cost_reservations;

insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
 ('ffffffff-0000-0000-0000-0000000034a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','ret-qa-one@synthetic.invalid','',now(),'{}','{"business_name":"Retention QA One","product_family_slug":"business"}'),
 ('ffffffff-0000-0000-0000-0000000034a2','00000000-0000-0000-0000-000000000000','authenticated','authenticated','ret-real@synthetic.invalid','',now(),'{}','{"business_name":"Retention Real","product_family_slug":"business"}'),
 ('ffffffff-0000-0000-0000-0000000034a3','00000000-0000-0000-0000-000000000000','authenticated','authenticated','ret-qa-two@synthetic.invalid','',now(),'{}','{"business_name":"Retention QA Two","product_family_slug":"business"}');
insert into public.projects(client_id, project_name) select c.id, 'Retention test site' from public.clients c
where c.auth_user_id in ('ffffffff-0000-0000-0000-0000000034a1','ffffffff-0000-0000-0000-0000000034a2','ffffffff-0000-0000-0000-0000000034a3');
update public.clients set qa_only = true, monthly_price = 0, billing_status = 'not_configured', billing_provider = null, billing_due_at = null, billing_overdue_since = null, billing_frozen_at = null
where auth_user_id in ('ffffffff-0000-0000-0000-0000000034a1','ffffffff-0000-0000-0000-0000000034a3');
insert into public.website_maintenance_plans(client_id, project_id)
select p.client_id, p.id from public.projects p join public.clients c on c.id = p.client_id
where c.auth_user_id in ('ffffffff-0000-0000-0000-0000000034a1','ffffffff-0000-0000-0000-0000000034a2','ffffffff-0000-0000-0000-0000000034a3')
on conflict (project_id) do nothing;

create temp table t34(label text primary key, id uuid not null) on commit drop;
create or replace function pg_temp.fails(sql text, expected text) returns boolean language plpgsql as $f$
begin
  execute sql;
  return false;
exception when others then
  return sqlerrm like '%' || expected || '%';
end $f$;
create or replace function pg_temp.alive(lbl text) returns boolean language plpgsql as $f$
declare target uuid;
begin
  select id into target from t34 where label = lbl;
  if target is null then raise exception 'unknown label %', lbl; end if;
  return exists (select 1 from public.automation_audit_log where id = target)
      or exists (select 1 from public.website_maintenance_tasks where id = target)
      or exists (select 1 from public.nxq_provider_health_events where id = target)
      or exists (select 1 from public.nxq_platform_cost_reservations where id = target);
end $f$;
create or replace function pg_temp.audit(lbl text, kind text, actor text, age interval, request text default null) returns void language plpgsql as $f$
declare new_id uuid;
begin
  insert into public.automation_audit_log(event_type, actor_type, details, created_at)
  values (kind, actor, case when request is null then '{}'::jsonb else jsonb_build_object('request_id', request) end, now() - age)
  returning id into new_id;
  insert into t34 values (lbl, new_id);
end $f$;
create or replace function pg_temp.task(lbl text, owner_user uuid, kind text, final_status text, age interval) returns void language plpgsql as $f$
declare new_id uuid; plan_row record;
begin
  select mp.id, mp.client_id, mp.project_id into plan_row
  from public.website_maintenance_plans mp join public.clients c on c.id = mp.client_id where c.auth_user_id = owner_user;
  insert into public.website_maintenance_tasks(maintenance_plan_id, client_id, project_id, task_type, idempotency_key, created_at)
  values (plan_row.id, plan_row.client_id, plan_row.project_id, kind, 'test34:' || lbl, now() - age)
  returning id into new_id;
  update public.website_maintenance_tasks
  set status = final_status, completed_at = case when final_status = 'completed' then now() - age end, updated_at = now() - age
  where id = new_id;
  insert into t34 values (lbl, new_id);
end $f$;
create or replace function pg_temp.health(lbl text, conn uuid, health_status text, age interval) returns void language plpgsql as $f$
declare new_id uuid;
begin
  insert into public.nxq_provider_health_events(provider_connection_id, status, created_at) values (conn, health_status, now() - age) returning id into new_id;
  insert into t34 values (lbl, new_id);
end $f$;
create or replace function pg_temp.cost(lbl text, op text, idem text, meta jsonb, at timestamptz) returns void language plpgsql as $f$
declare new_id uuid;
begin
  insert into public.nxq_platform_cost_reservations(operation_key, idempotency_key, estimated_cost_cents, metadata, occurred_at)
  values (op, idem, 0, meta, at) returning id into new_id;
  insert into t34 values (lbl, new_id);
end $f$;

do $$
declare
  qa_one uuid := 'ffffffff-0000-0000-0000-0000000034a1';
  real_one uuid := 'ffffffff-0000-0000-0000-0000000034a2';
  qa_two uuid := 'ffffffff-0000-0000-0000-0000000034a3';
  conn_a uuid; conn_b uuid;
  stage text := 'start';
  res jsonb; plan_text text := ''; line record; i integer; newest_request text;
  qa json := '{"qa_only":true}';
begin
  stage := 'shape: the watchdog index exists, is partial, and lists exactly the watchdog event types';
  if not exists (
    select 1 from pg_indexes
    where schemaname = 'public' and tablename = 'automation_audit_log' and indexname = 'automation_audit_log_dispatch_recent_idx'
      and indexdef like '%(created_at DESC, id DESC)%'
      and indexdef like '%project_infrastructure_dispatch_requested%'
      and indexdef like '%build_plan_dispatch_requested%'
      and indexdef like '%business_website_dispatch_requested%'
      and indexdef like '%business_production_dispatch_requested%'
      and indexdef not like '%website_maintenance_dispatch_requested%'
  ) then raise exception 'watchdog index missing or wrong: %', (select indexdef from pg_indexes where indexname = 'automation_audit_log_dispatch_recent_idx'); end if;

  stage := 'shape: the pruning function is security definer with a fixed search_path and nobody but the owner can run it';
  if not exists (
    select 1 from pg_proc
    where oid = 'public.nxq_prune_ops_history(integer,timestamptz)'::regprocedure and prosecdef and proconfig @> array['search_path=public']
  ) then raise exception 'function must be security definer with search_path=public'; end if;
  if has_function_privilege('anon', 'public.nxq_prune_ops_history(integer,timestamptz)', 'execute') then raise exception 'anon can run the pruning function'; end if;
  if has_function_privilege('authenticated', 'public.nxq_prune_ops_history(integer,timestamptz)', 'execute') then raise exception 'signed-in users can run the pruning function'; end if;
  if has_function_privilege('service_role', 'public.nxq_prune_ops_history(integer,timestamptz)', 'execute') then raise exception 'service_role can run the pruning function'; end if;
  if exists (select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where p.oid = 'public.nxq_prune_ops_history(integer,timestamptz)'::regprocedure and a.grantee = 0) then
    raise exception 'PUBLIC still has execute on the pruning function';
  end if;

  stage := 'shape: the daily cron job exists exactly once (checked only where real pg_cron records jobs)';
  if exists (select 1 from pg_proc p join pg_language l on l.oid = p.prolang where p.pronamespace = 'cron'::regnamespace and p.proname = 'schedule' and l.lanname = 'c') then
    if (select count(*) from cron.job where jobname = 'nxq-ops-history-retention') <> 1 then raise exception 'retention cron job must exist exactly once'; end if;
    if not exists (select 1 from cron.job where jobname = 'nxq-ops-history-retention' and schedule = '23 10 * * *' and command like '%nxq_prune_ops_history()%') then raise exception 'retention cron job has the wrong schedule or command'; end if;
  else
    raise notice 'cron.schedule is the local stand-in (no jobs are recorded); the job count is proven separately with a recording stand-in.';
  end if;

  stage := 'bad input is refused with plain words';
  if not pg_temp.fails('select public.nxq_prune_ops_history(0)', 'Batch size must be a whole number from 1 to 100000') then raise exception 'batch 0 accepted'; end if;
  if not pg_temp.fails('select public.nxq_prune_ops_history(100001)', 'Batch size must be a whole number from 1 to 100000') then raise exception 'batch 100001 accepted'; end if;
  if not pg_temp.fails('select public.nxq_prune_ops_history(null)', 'Batch size') then raise exception 'null batch accepted'; end if;
  if not pg_temp.fails('select public.nxq_prune_ops_history(10, now() + interval ''1 day'')', 'as-of time must be now or in the past') then raise exception 'future as-of accepted'; end if;

  stage := 'seed audit rows';
  perform pg_temp.audit('a_old_1', 'website_maintenance_dispatch_requested', 'backend', interval '40 days');
  perform pg_temp.audit('a_old_2', 'website_maintenance_dispatch_requested', 'backend', interval '41 days');
  perform pg_temp.audit('a_old_3', 'build_plan_dispatch_requested', 'backend', interval '50 days', '101');
  perform pg_temp.audit('a_new_build', 'build_plan_dispatch_requested', 'backend', interval '1 day', '202');
  perform pg_temp.audit('a_new_maint', 'website_maintenance_dispatch_requested', 'backend', interval '1 hour');
  perform pg_temp.audit('a_only_of_type', 'onboarding_evaluated', 'backend', interval '45 days');
  perform pg_temp.audit('a_owner', 'website_maintenance_task_claimed', 'owner', interval '45 days');
  perform pg_temp.audit('a_new_claimed', 'website_maintenance_task_claimed', 'backend', interval '2 days');
  perform pg_temp.audit('a_not_listed', 'staging_readiness_evidence_recorded', 'backend', interval '90 days');
  perform pg_temp.audit('a_29_days', 'website_maintenance_task_completed', 'backend', interval '29 days');
  perform pg_temp.audit('a_31_days', 'website_maintenance_task_completed', 'backend', interval '31 days');

  stage := 'seed maintenance tasks';
  -- The touch trigger would stamp updated_at = now() on every seeded row; switch it off for seeding only so ages are realistic (rolled back).
  alter table public.website_maintenance_tasks disable trigger touch_website_maintenance_tasks;
  for i in 1..10 loop
    perform pg_temp.task('t_qa_recent_' || i, qa_one, 'uptime_check', 'completed', interval '1 day');
  end loop;
  perform pg_temp.task('t_qa_old_1', qa_one, 'uptime_check', 'completed', interval '40 days');
  perform pg_temp.task('t_qa_old_2', qa_one, 'uptime_check', 'completed', interval '41 days');
  perform pg_temp.task('t_qa_old_3', qa_one, 'uptime_check', 'completed', interval '42 days');
  perform pg_temp.task('t_qa_old_failed', qa_one, 'uptime_check', 'failed', interval '40 days');
  perform pg_temp.task('t_qa_old_ssl', qa_one, 'ssl_check', 'completed', interval '40 days');
  perform pg_temp.task('t_qa_old_alert', qa_one, 'uptime_check', 'completed', interval '40 days');
  insert into public.website_maintenance_alerts(maintenance_task_id, client_id, project_id, alert_type, summary)
  select t.id, t.client_id, t.project_id, 'uptime_down', 'Test alert' from public.website_maintenance_tasks t where t.id = (select id from t34 where label = 't_qa_old_alert');
  perform pg_temp.task('t_qa_29_days', qa_one, 'uptime_check', 'completed', interval '29 days');
  perform pg_temp.task('t_real_old', real_one, 'uptime_check', 'completed', interval '60 days');
  perform pg_temp.task('t_qa2_small_1', qa_two, 'uptime_check', 'completed', interval '60 days');
  perform pg_temp.task('t_qa2_small_2', qa_two, 'uptime_check', 'completed', interval '61 days');
  alter table public.website_maintenance_tasks enable trigger touch_website_maintenance_tasks;

  stage := 'seed provider health events';
  insert into public.nxq_provider_connections(provider_key, provider_category) values ('test34-provider-a', 'other') returning id into conn_a;
  insert into public.nxq_provider_connections(provider_key, provider_category) values ('test34-provider-b', 'other') returning id into conn_b;
  perform pg_temp.health('h_a_old_1', conn_a, 'healthy', interval '40 days');
  perform pg_temp.health('h_a_old_2', conn_a, 'healthy', interval '41 days');
  perform pg_temp.health('h_a_old_3', conn_a, 'healthy', interval '42 days');
  perform pg_temp.health('h_a_old_error', conn_a, 'error', interval '40 days');
  perform pg_temp.health('h_a_old_unauth', conn_a, 'unauthorized', interval '40 days');
  perform pg_temp.health('h_a_new', conn_a, 'healthy', interval '1 day');
  perform pg_temp.health('h_b_old_newest', conn_b, 'healthy', interval '40 days');
  perform pg_temp.health('h_b_old_older', conn_b, 'healthy', interval '45 days');

  stage := 'seed platform cost reservations';
  perform pg_temp.cost('c_qa_old_1', 'qa:technical_maintenance', 'qa:maintenance:test34-1', qa::jsonb, now() - interval '40 days');
  perform pg_temp.cost('c_qa_old_2', 'qa:technical_maintenance', 'qa:maintenance:test34-2', qa::jsonb, now() - interval '41 days');
  perform pg_temp.cost('c_qa_old_3', 'qa:technical_maintenance', 'qa:maintenance:test34-3', qa::jsonb, now() - interval '42 days');
  perform pg_temp.cost('c_qa_recent', 'qa:technical_maintenance', 'qa:maintenance:test34-4', qa::jsonb, now() - interval '20 days');
  perform pg_temp.cost('c_real_old', 'sales-discovery', 'sales-discovery:test34-real', '{}'::jsonb, now() - interval '60 days');
  perform pg_temp.cost('c_qa_unmarked', 'qa:technical_maintenance', 'qa:maintenance:test34-5', '{}'::jsonb, now() - interval '60 days');
  perform pg_temp.cost('c_month_inside', 'qa:technical_maintenance', 'qa:maintenance:test34-6', qa::jsonb, timestamptz '2026-10-01 06:00:00+00');
  perform pg_temp.cost('c_month_before', 'qa:technical_maintenance', 'qa:maintenance:test34-7', qa::jsonb, timestamptz '2026-09-30 06:00:00+00');

  stage := 'an earlier as-of time keeps rows of that calendar month even when older than 30 days';
  res := public.nxq_prune_ops_history(50000, timestamptz '2026-10-31 12:00:00+00');
  if res->'deleted' is distinct from '{"automation_audit_log":0,"website_maintenance_tasks":0,"nxq_provider_health_events":0,"nxq_platform_cost_reservations":1}'::jsonb then raise exception 'as-of run deleted %', res->'deleted'; end if;
  if not pg_temp.alive('c_month_inside') then raise exception 'a cost row inside the as-of month was deleted'; end if;
  if pg_temp.alive('c_month_before') then raise exception 'a cost row from the month before was kept'; end if;
  delete from public.nxq_platform_cost_reservations where id = (select id from t34 where label = 'c_month_inside');

  stage := 'first run with a batch limit of 2 deletes exactly 2 rows per table';
  res := public.nxq_prune_ops_history(2);
  if res->'deleted' is distinct from '{"automation_audit_log":2,"website_maintenance_tasks":2,"nxq_provider_health_events":2,"nxq_platform_cost_reservations":2}'::jsonb then raise exception 'batch run deleted %', res->'deleted'; end if;
  if (res->>'more_may_remain')::boolean is not true then raise exception 'a full batch must say more may remain: %', res; end if;
  if (res->>'batch_limit')::integer <> 2 then raise exception 'summary batch limit wrong: %', res; end if;

  stage := 'second run with the default batch finishes the rest';
  res := public.nxq_prune_ops_history();
  if res->'deleted' is distinct from '{"automation_audit_log":2,"website_maintenance_tasks":1,"nxq_provider_health_events":2,"nxq_platform_cost_reservations":1}'::jsonb then raise exception 'second run deleted %', res->'deleted'; end if;
  if (res->>'more_may_remain')::boolean is not false then raise exception 'a partial batch must not say more may remain: %', res; end if;

  stage := 'a third run deletes nothing (idempotent)';
  res := public.nxq_prune_ops_history();
  if res->'deleted' is distinct from '{"automation_audit_log":0,"website_maintenance_tasks":0,"nxq_provider_health_events":0,"nxq_platform_cost_reservations":0}'::jsonb then raise exception 'third run deleted %', res->'deleted'; end if;

  stage := 'exactly the right rows are gone';
  if pg_temp.alive('a_old_1') or pg_temp.alive('a_old_2') or pg_temp.alive('a_old_3') or pg_temp.alive('a_31_days') then raise exception 'an old noisy audit row survived'; end if;
  if pg_temp.alive('t_qa_old_1') or pg_temp.alive('t_qa_old_2') or pg_temp.alive('t_qa_old_3') then raise exception 'an old QA uptime task survived'; end if;
  if pg_temp.alive('h_a_old_1') or pg_temp.alive('h_a_old_2') or pg_temp.alive('h_a_old_3') or pg_temp.alive('h_b_old_older') then raise exception 'an old healthy event survived'; end if;
  if pg_temp.alive('c_qa_old_1') or pg_temp.alive('c_qa_old_2') or pg_temp.alive('c_qa_old_3') then raise exception 'an old QA cost row survived'; end if;

  stage := 'exactly the right rows are kept';
  if not pg_temp.alive('a_new_build') then raise exception 'a recent audit row was deleted'; end if;
  if not pg_temp.alive('a_new_maint') then raise exception 'the newest maintenance dispatch row was deleted'; end if;
  if not pg_temp.alive('a_only_of_type') then raise exception 'the newest (only) row of an event type was deleted'; end if;
  if not pg_temp.alive('a_owner') then raise exception 'an owner-written audit row was deleted'; end if;
  if not pg_temp.alive('a_new_claimed') then raise exception 'a recent claimed row was deleted'; end if;
  if not pg_temp.alive('a_not_listed') then raise exception 'an audit row of a type outside the allow-list was deleted'; end if;
  if not pg_temp.alive('a_29_days') then raise exception 'a 29-day-old audit row was deleted'; end if;
  for i in 1..10 loop
    if not pg_temp.alive('t_qa_recent_' || i) then raise exception 'a recent QA task was deleted'; end if;
  end loop;
  if not pg_temp.alive('t_qa_old_failed') then raise exception 'a failed task was deleted'; end if;
  if not pg_temp.alive('t_qa_old_ssl') then raise exception 'a task of another type was deleted'; end if;
  if not pg_temp.alive('t_qa_old_alert') then raise exception 'a task an alert points at was deleted'; end if;
  if (select maintenance_task_id from public.website_maintenance_alerts where client_id = (select client_id from public.website_maintenance_tasks where id = (select id from t34 where label = 't_qa_old_alert'))) is null then raise exception 'the alert lost its task link'; end if;
  if not pg_temp.alive('t_qa_29_days') then raise exception 'a 29-day-old task was deleted'; end if;
  if not pg_temp.alive('t_real_old') then raise exception 'a real client task was deleted'; end if;
  if not pg_temp.alive('t_qa2_small_1') or not pg_temp.alive('t_qa2_small_2') then raise exception 'one of a project''s newest 8 tasks was deleted'; end if;
  if not pg_temp.alive('h_a_old_error') or not pg_temp.alive('h_a_old_unauth') then raise exception 'a problem health event was deleted'; end if;
  if not pg_temp.alive('h_a_new') then raise exception 'a recent healthy event was deleted'; end if;
  if not pg_temp.alive('h_b_old_newest') then raise exception 'the newest healthy event of a connection was deleted'; end if;
  if not pg_temp.alive('c_qa_recent') then raise exception 'a recent QA cost row was deleted'; end if;
  if not pg_temp.alive('c_real_old') then raise exception 'a real cost row was deleted'; end if;
  if not pg_temp.alive('c_qa_unmarked') then raise exception 'a cost row not marked qa_only was deleted'; end if;
  if (select count(*) from public.automation_audit_log where event_type = 'ops_history_retention_completed') <> 4 then raise exception 'each run must leave one summary audit row'; end if;

  stage := 'the watchdog query uses the new index';
  insert into public.automation_audit_log(event_type, actor_type, details, created_at)
  select case when g % 10 < 7 then 'website_maintenance_dispatch_requested' when g % 10 < 9 then 'build_plan_dispatch_requested' else 'business_production_dispatch_requested' end,
         'backend', jsonb_build_object('request_id', (1000 + g)::text), now() - interval '20 days' + g * interval '1 second'
  from generate_series(1, 30000) g;
  analyze public.automation_audit_log;
  for line in execute $q$
    explain select a.id, a.event_type, a.details, a.created_at
    from public.automation_audit_log a
    where a.event_type in ('project_infrastructure_dispatch_requested','build_plan_dispatch_requested','business_website_dispatch_requested','business_production_dispatch_requested')
      and coalesce(a.details ->> 'request_id', '') ~ '^[0-9]+$'
    order by a.created_at desc, a.id desc
    limit 1
  $q$ loop
    plan_text := plan_text || line."QUERY PLAN" || E'\n';
  end loop;
  if plan_text not like '%Index Scan using automation_audit_log_dispatch_recent_idx%' or plan_text like '%Seq Scan%' or plan_text like '%Sort%' then
    raise exception 'watchdog query does not use the index: %', plan_text;
  end if;

  stage := 'the watchdog still finds the newest dispatch request';
  create table if not exists net._http_response(id bigint, status_code integer, error_msg text, created timestamptz default now());
  select details ->> 'request_id' into newest_request from public.automation_audit_log
  where event_type in ('project_infrastructure_dispatch_requested','build_plan_dispatch_requested','business_website_dispatch_requested','business_production_dispatch_requested')
  order by created_at desc, id desc limit 1;
  insert into net._http_response(id, status_code) values (newest_request::bigint, 200);
  res := public.monitor_internal_edge_dispatch_network();
  if res->>'request_id' is distinct from newest_request or (res->>'transport_reached')::boolean is not true then raise exception 'watchdog answer changed: % (expected request %)', res, newest_request; end if;
exception when others then
  raise exception 'migration 320 test failed at stage "%": %', stage, sqlerrm;
end $$;

rollback;
select 'DRAFT_TEST_OK';

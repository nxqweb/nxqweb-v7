-- Regression test for migration 322 (promoted from migration 322; quiet dispatchers and denied claims). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
-- Runs in the local full-schema harness, where pg_net and pg_cron are stand-ins: inside this transaction net.http_post is
-- replaced by a recorder (every outbound call is one row in t36_calls) and, when pg_cron is a stand-in, cron.schedule /
-- cron.unschedule are replaced by recorders too. Everything is rolled back at the end.
begin;
set local timezone = 'UTC';
select set_config('request.jwt.claim.role', 'service_role', true);

-- Recorders.
create table public.t36_calls(id bigserial primary key, url text, body jsonb);
create or replace function net.http_post(url text, body jsonb default '{}'::jsonb, params jsonb default '{}'::jsonb,
  headers jsonb default '{}'::jsonb, timeout_milliseconds int default 5000) returns bigint language plpgsql as $f$
declare new_id bigint;
begin
  insert into public.t36_calls(url, body) values (url, body) returning id into new_id;
  return new_id;
end $f$;
create table public.t36_cron(id bigserial primary key, op text, job_name text, job_schedule text, job_command text);

-- Every dispatcher needs its Vault entries before it may call out; add placeholders where the local database has none.
do $$
declare n text;
begin
  foreach n in array array['nxq_automation_edge_url','nxq_build_plan_edge_url','nxq_business_build_edge_url','nxq_business_production_edge_url',
    'nxq_maintenance_edge_url','nxq_business_seo_edge_url','nxq_change_classifier_edge_url','nxq_domain_edge_url',
    'nxq_privacy_processor_edge_url','nxq_automation_worker_token'] loop
    if not exists (select 1 from vault.decrypted_secrets where name = n and nullif(btrim(decrypted_secret), '') is not null) then
      perform vault.create_secret('https://local-placeholder.invalid/' || n, n, 'migration 322 test placeholder');
    end if;
  end loop;
end $$;

-- Nothing that already exists may be due during this test (rolled back at the end).
update public.automation_jobs set run_after = now() + interval '1 year' where status in ('queued','failed');
update public.website_maintenance_tasks set scheduled_for = now() + interval '1 year' where status in ('queued','failed');

create or replace function pg_temp.calls() returns bigint language sql as $f$ select count(*) from public.t36_calls $f$;
create or replace function pg_temp.audits() returns bigint language sql as $f$ select count(*) from public.automation_audit_log $f$;
create or replace function pg_temp.fails(sql text, expected text) returns boolean language plpgsql as $f$
begin
  execute sql;
  return false;
exception when others then
  return sqlerrm like '%' || expected || '%';
end $f$;

do $$
declare
  fam uuid; tier uuid;
  u_real uuid := gen_random_uuid(); u_qa uuid := gen_random_uuid(); u_owner uuid := gen_random_uuid(); u_paused uuid := gen_random_uuid();
  c_real uuid := gen_random_uuid(); c_qa uuid := gen_random_uuid(); c_paused uuid := gen_random_uuid();
  j_stuck uuid := gen_random_uuid(); j_qa uuid := gen_random_uuid(); j_v2 uuid := gen_random_uuid(); j_plain uuid := gen_random_uuid();
  j_dom uuid := gen_random_uuid(); j_priv_dead uuid := gen_random_uuid(); j_priv uuid := gen_random_uuid(); j_infra uuid := gen_random_uuid();
  j_cls_locked uuid := gen_random_uuid(); j_boom uuid := gen_random_uuid();
  r jsonb; row36 public.automation_jobs%rowtype; before_calls bigint; before_audits bigint; first_run_after timestamptz;
  item jsonb; fn text; i integer;
begin
  -- ---- A. Idle: no dispatcher calls out or writes an audit row when nothing is due ----------------------------------------
  before_audits := pg_temp.audits();
  foreach fn in array array['dispatch_business_website_worker','dispatch_build_plan_worker','dispatch_business_production_worker',
    'dispatch_project_infrastructure_worker','dispatch_internal_website_maintenance','dispatch_business_seo_artifacts',
    'dispatch_change_classifier_if_due','dispatch_domain_reconciliation','dispatch_privacy_request_processor'] loop
    execute format('select public.%I()', fn) into r;
    if pg_temp.calls() <> 0 then raise exception 'idle: % made an outbound call with nothing due (%)', fn, r; end if;
  end loop;
  if pg_temp.audits() <> before_audits then raise exception 'idle: a dispatcher wrote an audit row with nothing due'; end if;

  -- ---- Fixtures -------------------------------------------------------------------------------------------------------
  select pf.id into fam from public.product_families pf where pf.slug='business' and pf.is_active=true;
  select pft.id into tier from public.product_family_tiers pft where pft.product_family_id=fam and pft.tier_key='growth' and pft.is_active=true;
  if fam is null or tier is null then raise exception 'business/growth catalog entry missing (test would be vacuous)'; end if;
  update public.nxq_platform_cost_settings set enabled=true, emergency_stop=false, monthly_limit_cents=500, updated_at=now() where singleton;

  insert into auth.users (instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
  select '00000000-0000-0000-0000-000000000000',u,'authenticated','authenticated','d36-'||u::text||'@synthetic.invalid','',now(),'{"provider":"email","providers":["email"]}','{}',now(),now()
  from unnest(array[u_real,u_qa,u_owner,u_paused]) u;
  insert into public.owner_users(auth_user_id) values (u_owner);

  -- A real paying client whose monthly automation_jobs allowance is used up: the guard refuses exactly as on staging.
  insert into public.clients (id,auth_user_id,business_name,contact_email,business_type,status,monthly_price,billing_status,billing_provider,product_family_id,product_tier_id,qa_only) values
    (c_real,u_real,'D36 Real (limit used up)','d36-'||u_real::text||'@synthetic.invalid','Synthetic','approved',100,'active','stripe',fam,tier,false),
    (c_qa,u_qa,'D36 QA only','d36-'||u_qa::text||'@synthetic.invalid','Synthetic','approved',0,'not_configured',null,fam,tier,true),
    (c_paused,u_paused,'D36 Paused','d36-'||u_paused::text||'@synthetic.invalid','Synthetic','approved',0,'not_configured',null,fam,tier,true);
  -- Approval triggers may queue their own jobs for the new clients: park them so only this test's jobs can be due.
  update public.automation_jobs set run_after = now() + interval '1 year' where status in ('queued','failed') and client_id in (c_real, c_qa, c_paused);
  update public.nxq_client_resource_policies set monthly_limit = 0 where client_id = c_real and resource_key = 'automation_jobs';
  if not found then raise exception 'fixture: no automation_jobs resource policy was seeded for the real client'; end if;
  update public.client_automation_controls set automation_paused = true, pause_reason = 'd36 test' where client_id = c_paused;
  if not found then
    insert into public.client_automation_controls(client_id, automation_enabled, automation_paused, pause_reason) values (c_paused, true, true, 'd36 test');
  end if;

  -- ---- B. The stuck classifier job, as on staging: queued for two weeks, 0 attempts, refused by the guard -----------------
  insert into public.automation_jobs (id,client_id,job_type,priority,run_after,created_at,idempotency_key,execution_target,payload)
  values (j_stuck,c_real,'classify_website_change_request',50,now()-interval '14 days',now()-interval '14 days','d36-stuck-'||j_stuck::text,'ai','{"execution_target":"ai"}'::jsonb);

  r := public.dispatch_change_classifier_if_due();
  if pg_temp.calls() <> 1 or (r->>'dispatched')::boolean is not true then raise exception 'due work: classifier dispatcher must call out once, got % calls (%)', pg_temp.calls(), r; end if;

  r := public.claim_next_external_automation_job('ai','classify-business-change-request',array['classify_website_change_request']);
  if r is not null then raise exception 'refused job must not be handed to the worker: %', r; end if;
  select * into row36 from public.automation_jobs where id = j_stuck;
  if row36.status <> 'queued' or row36.attempts <> 0 then raise exception 'refused job must stay queued with 0 attempts, got % / %', row36.status, row36.attempts; end if;
  if row36.last_error not like 'Skipped by billing guard: Paid capability denied by automation_jobs resource limit.%[refused 1 time in a row; next automatic try in 15 minutes]' then
    raise exception 'refused job must carry a plain reason, got: %', row36.last_error;
  end if;
  if row36.run_after < now() + interval '14 minutes' or row36.run_after > now() + interval '16 minutes' then raise exception 'first refusal must back off 15 minutes: %', row36.run_after; end if;
  if not exists (select 1 from public.automation_worker_heartbeats where worker_key='classify-business-change-request' and status='healthy') then
    raise exception 'the claim must keep its healthy heartbeat (it is no longer rolled back by the refusal)';
  end if;
  first_run_after := row36.run_after;

  before_calls := pg_temp.calls();
  r := public.dispatch_change_classifier_if_due();
  if pg_temp.calls() <> before_calls or (r->>'dispatched')::boolean then raise exception 'after the refusal the classifier dispatcher must stay quiet: %', r; end if;
  r := public.claim_next_external_automation_job('ai','classify-business-change-request',array['classify_website_change_request']);
  select * into row36 from public.automation_jobs where id = j_stuck;
  if r is not null or row36.run_after <> first_run_after or row36.last_error not like '%[refused 1 time in a row%' then
    raise exception 'a backed-off job must not be tried again before its time: % / %', row36.run_after, row36.last_error;
  end if;

  -- Back-off doubles and stops at 6 hours.
  for i in 2..8 loop
    update public.automation_jobs set run_after = now() - interval '1 second' where id = j_stuck;
    r := public.claim_next_external_automation_job('ai','classify-business-change-request',array['classify_website_change_request']);
    select * into row36 from public.automation_jobs where id = j_stuck;
    if r is not null then raise exception 'refusal %: job must not be claimed', i; end if;
    if row36.last_error not like format('%%[refused %s times in a row; next automatic try in %s minutes]', i, least(360, 15 * power(2, i - 1)::integer)) then
      raise exception 'refusal %: wrong back-off text: %', i, row36.last_error;
    end if;
    if row36.run_after < now() + make_interval(mins => least(360, 15 * power(2, i - 1)::integer) - 1)
       or row36.run_after > now() + make_interval(mins => least(360, 15 * power(2, i - 1)::integer) + 1) then
      raise exception 'refusal %: wrong back-off time: %', i, row36.run_after;
    end if;
    if row36.attempts <> 0 or row36.status <> 'queued' then raise exception 'refusal %: attempts/status changed', i; end if;
  end loop;

  -- ---- C. The owner still sees it, in plain words, and can retry it -------------------------------------------------------
  perform set_config('request.jwt.claim.sub', u_owner::text, true);
  r := public.owner_exception_center();
  select e into item from jsonb_array_elements(r->'exceptions') e where e->>'id' = j_stuck::text;
  if item is null then raise exception 'owner exception center must list the refused job'; end if;
  if item->>'status' <> 'waiting_on_billing' or item->>'severity' <> 'warning' or item->>'title' <> 'Waiting on the client''s plan or billing'
     or item->>'summary' not like 'Skipped by billing guard: Paid capability denied%' or item->>'type' <> 'classify_website_change_request' then
    raise exception 'owner exception item is not plain enough: %', item;
  end if;
  if (r->>'needs_owner_attention')::integer < 1 then raise exception 'the refused job must count as needing the owner: %', r; end if;

  insert into public.automation_jobs (id,client_id,job_type,priority,run_after,idempotency_key,execution_target,payload)
  values (j_plain,c_qa,'domain_reconcile',50,now()+interval '1 year','d36-plain-'||j_plain::text,'edge','{"execution_target":"edge"}'::jsonb);
  if not pg_temp.fails(format('select public.owner_retry_automation_exception(%L)', j_plain), 'Only failed, blocked or billing-paused jobs') then
    raise exception 'owner retry must still refuse an ordinary queued job';
  end if;
  r := public.owner_retry_automation_exception(j_stuck);
  select * into row36 from public.automation_jobs where id = j_stuck;
  if (r->>'ok')::boolean is not true or row36.status <> 'queued' or row36.last_error is not null or row36.run_after > now() then
    raise exception 'owner retry must re-queue the refused job now: % / %', r, row36.last_error;
  end if;
  perform set_config('request.jwt.claim.sub', '', true);
  r := public.claim_next_external_automation_job('ai','classify-business-change-request',array['classify_website_change_request']);
  select * into row36 from public.automation_jobs where id = j_stuck;
  if r is not null or row36.last_error not like '%[refused 1 time in a row; next automatic try in 15 minutes]' then
    raise exception 'after an owner retry the guard runs again and the count starts over: %', row36.last_error;
  end if;

  -- ---- D. A refused job does not block the allowed job behind it; other errors still surface -----------------------------
  update public.automation_jobs set run_after = now() - interval '2 hours' where id = j_stuck;
  insert into public.automation_jobs (id,client_id,job_type,priority,run_after,created_at,idempotency_key,execution_target,payload)
  values (j_qa,c_qa,'classify_website_change_request',50,now()-interval '1 hour',now()-interval '1 hour','d36-qa-'||j_qa::text,'ai','{"execution_target":"ai"}'::jsonb);
  before_audits := pg_temp.audits();
  r := public.claim_next_external_automation_job('ai','classify-business-change-request',array['classify_website_change_request']);
  if r is null or (r->>'id')::uuid <> j_qa or r->>'status' <> 'running' or (r->>'attempts')::integer <> 1 then
    raise exception 'the allowed job behind the refused one must be claimed: %', r;
  end if;
  if pg_temp.audits() <> before_audits + 1 or not exists (select 1 from public.automation_audit_log where automation_job_id = j_qa and event_type = 'external_job_claimed') then
    raise exception 'a real claim must still write its one audit row';
  end if;
  select * into row36 from public.automation_jobs where id = j_stuck;
  if row36.last_error not like '%[refused 2 times in a row; next automatic try in 30 minutes]' then raise exception 'front job must have been refused again: %', row36.last_error; end if;

  insert into public.automation_jobs (id,client_id,job_type,priority,run_after,idempotency_key,execution_target,payload)
  values (j_boom,c_qa,'classify_website_change_request',1,now()-interval '1 minute','d36-boom-'||j_boom::text,'ai','{"execution_target":"ai"}'::jsonb);
  execute format($t$create function pg_temp.d36_boom() returns trigger language plpgsql as $b$ begin if new.id = %L::uuid and new.status = 'running' then raise exception 'd36 unrelated fault'; end if; return new; end $b$ $t$, j_boom);
  create trigger d36_boom before update on public.automation_jobs for each row execute function pg_temp.d36_boom();
  if not pg_temp.fails($q$select public.claim_next_external_automation_job('ai','classify-business-change-request',array['classify_website_change_request'])$q$, 'd36 unrelated fault') then
    raise exception 'a fault that is not the billing guard must still fail the claim';
  end if;
  drop trigger d36_boom on public.automation_jobs;
  update public.automation_jobs set status = 'completed', run_after = now() + interval '1 year' where id in (j_boom, j_qa);
  update public.automation_jobs set run_after = now() + interval '1 year' where id = j_stuck;

  -- ---- E. v2 claim uses the same back-off, and continues the count of an old-style reason (the staging infra job) ---------
  insert into public.automation_jobs (id,client_id,job_type,priority,run_after,idempotency_key,execution_target,last_error)
  values (j_v2,c_real,'prepare_build_plan',30,now()-interval '1 minute','d36-v2-'||j_v2::text,'ai','Skipped by billing guard: Paid capability denied by subscription tier.');
  r := public.claim_next_external_automation_job_v2('ai','d36-v2-test',array['prepare_build_plan']);
  select * into row36 from public.automation_jobs where id = j_v2;
  if r is not null or row36.attempts <> 0 or row36.status <> 'queued'
     or row36.last_error not like 'Skipped by billing guard: %[refused 2 times in a row; next automatic try in 30 minutes]'
     or row36.run_after < now() + interval '29 minutes' or row36.run_after > now() + interval '31 minutes' then
    raise exception 'v2 claim must back off with the shared helper: % / % / %', r, row36.last_error, row36.run_after;
  end if;
  update public.automation_jobs set run_after = now() + interval '1 year' where id = j_v2;

  -- ---- F. Due checks match what the worker can claim ----------------------------------------------------------------------
  -- Domain: a paused client's job is not due; the same job for an active client is.
  insert into public.automation_jobs (id,client_id,job_type,priority,run_after,idempotency_key,execution_target,payload)
  values (j_dom,c_paused,'domain_reconcile',50,now()-interval '1 minute','d36-dom-'||j_dom::text,'edge','{"execution_target":"edge"}'::jsonb);
  before_calls := pg_temp.calls(); before_audits := pg_temp.audits();
  r := public.dispatch_domain_reconciliation();
  if pg_temp.calls() <> before_calls or pg_temp.audits() <> before_audits then raise exception 'domain: a paused client''s job must not wake the worker: %', r; end if;
  update public.automation_jobs set client_id = c_qa where id = j_dom;
  r := public.dispatch_domain_reconciliation();
  if pg_temp.calls() <> before_calls + 1 or pg_temp.audits() <> before_audits + 1 then raise exception 'domain: due work must call out once and write one audit row: %', r; end if;
  update public.automation_jobs set run_after = now() + interval '1 year' where id = j_dom;

  -- Classifier: a paused client's job, and a failed job locked a minute ago, are not due.
  insert into public.automation_jobs (id,client_id,job_type,priority,run_after,idempotency_key,execution_target,payload)
  values (j_cls_locked,c_paused,'classify_website_change_request',50,now()-interval '1 minute','d36-cls-'||j_cls_locked::text,'ai','{"execution_target":"ai"}'::jsonb);
  before_calls := pg_temp.calls();
  r := public.dispatch_change_classifier_if_due();
  if pg_temp.calls() <> before_calls then raise exception 'classifier: a paused client''s job must not wake the worker: %', r; end if;
  update public.automation_jobs set client_id = c_qa, status = 'failed', attempts = 1, locked_at = now() - interval '1 minute' where id = j_cls_locked;
  r := public.dispatch_change_classifier_if_due();
  if pg_temp.calls() <> before_calls then raise exception 'classifier: a freshly locked job must not wake the worker: %', r; end if;
  update public.automation_jobs set locked_at = now() - interval '20 minutes' where id = j_cls_locked;
  r := public.dispatch_change_classifier_if_due();
  if pg_temp.calls() <> before_calls + 1 then raise exception 'classifier: an eligible job must wake the worker: %', r; end if;
  update public.automation_jobs set run_after = now() + interval '1 year' where id = j_cls_locked;

  -- Privacy: a failed job with no attempts left (the staging case) is not due; a fresh request is. No audit row either way.
  insert into public.automation_jobs (id,client_id,job_type,priority,run_after,idempotency_key,execution_target,status,attempts,max_attempts,payload)
  values (j_priv_dead,c_qa,'process_data_subject_request',50,now()-interval '70 days','d36-pd-'||j_priv_dead::text,'edge','queued',0,5,'{"execution_target":"edge"}'::jsonb);
  update public.automation_jobs set status = 'failed', attempts = 5 where id = j_priv_dead;
  before_calls := pg_temp.calls(); before_audits := pg_temp.audits();
  r := public.dispatch_privacy_request_processor();
  if pg_temp.calls() <> before_calls or (r->>'dispatched')::boolean then raise exception 'privacy: a job with no attempts left must not wake the worker: %', r; end if;
  insert into public.automation_jobs (id,client_id,job_type,priority,run_after,idempotency_key,execution_target,payload)
  values (j_priv,c_paused,'process_data_subject_request',50,now()-interval '1 minute','d36-p-'||j_priv::text,'edge','{"execution_target":"edge"}'::jsonb);
  r := public.dispatch_privacy_request_processor();
  if pg_temp.calls() <> before_calls then raise exception 'privacy: a paused client''s request must not wake the worker: %', r; end if;
  update public.automation_jobs set client_id = c_qa where id = j_priv;
  r := public.dispatch_privacy_request_processor();
  if pg_temp.calls() <> before_calls + 1 or (r->>'dispatched')::boolean is not true then raise exception 'privacy: a due request must wake the worker once: %', r; end if;
  if not exists (select 1 from public.t36_calls where id = (r->>'request_id')::bigint
                 and url = (select decrypted_secret from vault.decrypted_secrets where name = 'nxq_privacy_processor_edge_url' limit 1)) then
    raise exception 'privacy: the call must go to the privacy processor URL';
  end if;
  if pg_temp.audits() <> before_audits then raise exception 'privacy: the dispatcher must not write audit rows'; end if;
  update public.automation_jobs set run_after = now() + interval '1 year' where id in (j_priv, j_priv_dead);

  -- Control: an unchanged dispatcher (infrastructure) still calls out for due work.
  insert into public.automation_jobs (id,client_id,job_type,priority,run_after,idempotency_key,execution_target)
  values (j_infra,c_qa,'provision_project_infrastructure',50,now()-interval '1 minute','d36-i-'||j_infra::text,'edge');
  before_calls := pg_temp.calls();
  r := public.dispatch_project_infrastructure_worker();
  if pg_temp.calls() <> before_calls + 1 then raise exception 'control: infrastructure dispatcher must still call out for due work: %', r; end if;

  -- ---- G. Privileges ------------------------------------------------------------------------------------------------------
  if has_function_privilege('service_role','public.nxq_defer_guard_denied_job(uuid,text)','execute')
     or has_function_privilege('authenticated','public.nxq_defer_guard_denied_job(uuid,text)','execute')
     or has_function_privilege('anon','public.nxq_defer_guard_denied_job(uuid,text)','execute') then raise exception 'the back-off helper must be server-only'; end if;
  if has_function_privilege('service_role','public.nxq_apply_quiet_dispatch_schedules()','execute')
     or has_function_privilege('authenticated','public.nxq_apply_quiet_dispatch_schedules()','execute')
     or has_function_privilege('anon','public.nxq_apply_quiet_dispatch_schedules()','execute') then raise exception 'the schedule function must be owner-only'; end if;
  if not has_function_privilege('service_role','public.dispatch_privacy_request_processor()','execute')
     or has_function_privilege('authenticated','public.dispatch_privacy_request_processor()','execute')
     or has_function_privilege('anon','public.dispatch_privacy_request_processor()','execute') then raise exception 'privacy dispatcher: service role only'; end if;
  if not has_function_privilege('service_role','public.claim_next_external_automation_job(text,text,text[])','execute')
     or has_function_privilege('authenticated','public.claim_next_external_automation_job(text,text,text[])','execute')
     or has_function_privilege('anon','public.claim_next_external_automation_job(text,text,text[])','execute') then raise exception 'v1 claim: service role only'; end if;
  if not has_function_privilege('authenticated','public.owner_retry_automation_exception(uuid)','execute')
     or has_function_privilege('anon','public.owner_retry_automation_exception(uuid)','execute') then raise exception 'owner retry grants changed'; end if;
  if has_function_privilege('anon','public.owner_exception_center()','execute') then raise exception 'anon must not read the exception center'; end if;
  foreach fn in array array['nxq_defer_guard_denied_job(uuid,text)','claim_next_external_automation_job(text,text,text[])',
    'claim_next_external_automation_job_v2(text,text,text[])','owner_exception_center()','owner_retry_automation_exception(uuid)',
    'nxq_apply_quiet_dispatch_schedules()'] loop
    if not exists (select 1 from pg_proc where oid = ('public.' || fn)::regprocedure and prosecdef
                   and proconfig @> array['search_path=public']) then
      raise exception '% must be security definer with search_path = public', fn;
    end if;
  end loop;
end $$;

-- ---- H. Schedules ---------------------------------------------------------------------------------------------------------
do $$
declare
  expected jsonb := jsonb_build_object(
    'nxq-internal-maintenance-dispatch-every-minute', jsonb_build_array('1,6,11,16,21,26,31,36,41,46,51,56 * * * *', 'select public.dispatch_internal_website_maintenance();'),
    'nxq-domain-reconcile-dispatch-every-minute', jsonb_build_array('1,6,11,16,21,26,31,36,41,46,51,56 * * * *', 'select public.dispatch_domain_reconciliation();'),
    'nxq-business-seo-artifacts-every-minute', jsonb_build_array('2,7,12,17,22,27,32,37,42,47,52,57 * * * *', 'select public.dispatch_business_seo_artifacts();'),
    'nxq-process-data-subject-requests', jsonb_build_array('3,8,13,18,23,28,33,38,43,48,53,58 * * * *', 'select public.dispatch_privacy_request_processor();'),
    'nxq-extended-launch-readiness-every-five-minutes', jsonb_build_array('2 * * * *', 'select public.evaluate_extended_launch_readiness();'),
    'nxq-strict-ten-run-readiness-every-five-minutes', jsonb_build_array('44 * * * *', 'select public.evaluate_strict_ten_run_readiness();'),
    'nxq-staging-readiness-evidence-every-five-minutes', jsonb_build_array('7 * * * *', 'select public.evaluate_staging_readiness_evidence();'));
  k text; n integer;
  real_cron boolean := exists (select 1 from pg_extension where extname = 'pg_cron');
begin
  if real_cron then
    for k in select jsonb_object_keys(expected) loop
      if not exists (select 1 from cron.job where jobname = k and active and schedule = expected->k->>0 and btrim(command) = expected->k->>1) then
        raise exception 'schedule: % is not % / %', k, expected->k->>0, expected->k->>1;
      end if;
    end loop;
  else
    -- Stand-in pg_cron: record what the schedule function asks for. Two of the jobs "exist" already, so only they are unscheduled.
    execute $r$create or replace function cron.schedule(job_name text, schedule text, command text) returns bigint language plpgsql as $b$
      begin insert into public.t36_cron(op, job_name, job_schedule, job_command) values ('schedule', job_name, schedule, command); return 1; end $b$ $r$;
    execute $r$create or replace function cron.unschedule(job_name text) returns boolean language plpgsql as $b$
      begin insert into public.t36_cron(op, job_name) values ('unschedule', job_name); return true; end $b$ $r$;
    insert into cron.job(jobname, schedule, command) values
      ('nxq-process-data-subject-requests', '* * * * *', 'select 1'), ('nxq-staging-readiness-evidence-every-five-minutes', '*/5 * * * *', 'select 1');
    perform public.nxq_apply_quiet_dispatch_schedules();
    perform public.nxq_apply_quiet_dispatch_schedules();  -- re-runnable: the second run asks for the same thing
    select count(*) into n from public.t36_cron where op = 'schedule';
    if n <> 14 then raise exception 'schedule: expected 7 jobs scheduled per run, got % calls', n; end if;
    for k in select jsonb_object_keys(expected) loop
      if (select count(*) from public.t36_cron where op = 'schedule' and job_name = k and job_schedule = expected->k->>0 and job_command = expected->k->>1) <> 2 then
        raise exception 'schedule: % was not scheduled as % / %', k, expected->k->>0, expected->k->>1;
      end if;
    end loop;
    if (select array_agg(distinct job_name order by job_name) from public.t36_cron where op = 'unschedule')
       is distinct from array['nxq-process-data-subject-requests','nxq-staging-readiness-evidence-every-five-minutes'] then
      raise exception 'schedule: only jobs that exist may be unscheduled';
    end if;
  end if;
  -- Lanes where someone waits keep their every-minute timer: migration 322 must not touch them.
  if exists (select 1 from public.t36_cron where job_name in ('nxq-business-website-dispatch-every-minute','nxq-build-plan-dispatch-every-minute',
      'nxq-business-production-dispatch-every-minute','nxq-project-infrastructure-dispatch-every-minute','nxq-change-classifier-every-minute','nxq-dispatch-notifications')) then
    raise exception 'schedule: an every-minute lane that people wait on was changed';
  end if;
end $$;

rollback;
select 'DRAFT_TEST_OK' as result;

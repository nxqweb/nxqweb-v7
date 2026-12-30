-- Sidecar test for draft 18 (owner releases the reservations of one FAILED job). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
-- Comparisons on possibly-NULL values use "is distinct from" so a missing answer fails the test instead of silently passing.
begin;
select set_config('request.jwt.claim.role', 'service_role', true);

insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
 ('ffffffff-0000-0000-0000-0000000018a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','rr-one@synthetic.invalid','',now(),'{}','{"business_name":"Release One Co"}'),
 ('ffffffff-0000-0000-0000-0000000018a2','00000000-0000-0000-0000-000000000000','authenticated','authenticated','rr-two@synthetic.invalid','',now(),'{}','{"business_name":"Release Two Co"}'),
 ('ffffffff-0000-0000-0000-0000000018a9','00000000-0000-0000-0000-000000000000','authenticated','authenticated','rr-owner@synthetic.invalid','',now(),'{}','{}');
insert into public.owner_users(auth_user_id) values ('ffffffff-0000-0000-0000-0000000018a9');

create or replace function pg_temp.as_user(uid uuid) returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claim.sub', coalesce(uid::text, ''), true);
  perform set_config('request.jwt.claim.role', case when uid is null then 'anon' else 'authenticated' end, true);
  perform set_config('request.jwt.claims', json_build_object('sub', coalesce(uid::text, ''), 'role', case when uid is null then 'anon' else 'authenticated' end)::text, true);
end $f$;
create or replace function pg_temp.refused_as(uid uuid, stmt text, expected text) returns boolean language plpgsql as $f$
begin
  perform pg_temp.as_user(uid);
  execute 'set local role authenticated';
  begin
    execute stmt;
  exception when others then
    reset role;
    return position(expected in sqlerrm) > 0;
  end;
  reset role;
  return false;
end $f$;

do $$
declare
  u1 uuid := 'ffffffff-0000-0000-0000-0000000018a1';
  u2 uuid := 'ffffffff-0000-0000-0000-0000000018a2';
  ow uuid := 'ffffffff-0000-0000-0000-0000000018a9';
  c1 uuid; c2 uuid; p1 uuid; j_fail uuid; j_run uuid; j_other uuid; res jsonb; n integer; audits integer;
begin
  select id into c1 from public.clients where auth_user_id = u1;
  select id into c2 from public.clients where auth_user_id = u2;
  if c1 is null or c2 is null then raise exception 'client fixtures missing (test would be vacuous)'; end if;
  insert into public.projects(client_id, project_name, build_plan) values (c1, 'Release One site', '{}'::jsonb) returning id into p1;
  insert into public.nxq_client_resource_policies(client_id, resource_key, monthly_limit)
    values (c1, 'ai_tokens', 25000), (c2, 'ai_tokens', 25000) on conflict (client_id, resource_key) do nothing;
  insert into public.automation_jobs(client_id, project_id, job_type, status, idempotency_key) values (c1, p1, 'prepare_build_plan', 'failed', 'rr-test-failed') returning id into j_fail;
  insert into public.automation_jobs(client_id, project_id, job_type, status, idempotency_key) values (c1, p1, 'prepare_build_plan', 'running', 'rr-test-running') returning id into j_run;
  insert into public.automation_jobs(client_id, project_id, job_type, status, idempotency_key) values (c2, null, 'prepare_build_plan', 'failed', 'rr-test-other') returning id into j_other;
  -- two failed attempts of the failed job, one already consumed row that must stay, one row of the running job, one row of the OTHER client's failed job
  insert into public.nxq_client_resource_reservations(client_id, resource_key, units, idempotency_key, status) values
    (c1, 'ai_tokens', 10000, 'job:' || j_fail || ':attempt:1:ai_tokens', 'reserved'),
    (c1, 'ai_tokens', 10000, 'job:' || j_fail || ':attempt:2:ai_tokens', 'reserved'),
    (c1, 'ai_tokens', 500, 'job:' || j_fail || ':attempt:3:ai_tokens', 'consumed'),
    (c1, 'ai_tokens', 10000, 'job:' || j_run || ':attempt:1:ai_tokens', 'reserved'),
    (c2, 'ai_tokens', 10000, 'job:' || j_other || ':attempt:1:ai_tokens', 'reserved');
  insert into public.nxq_economic_usage_reservations(client_id, idempotency_key, estimated_provider_cost_cents, included_budget_cents, hard_subscription_cost_ceiling_cents, target_margin_percent, minimum_margin_percent, status)
    values (c1, 'job:' || j_fail || ':attempt:1', 5, 100, 100, 50, 20, 'reserved');
  select count(*) into audits from public.automation_audit_log where event_type = 'owner_released_failed_job_reservations';

  -- who may call
  if not pg_temp.refused_as(u1, format('select public.owner_release_failed_job_reservations(%L)', j_fail), 'owner access required') then raise exception 'a client could release reservations'; end if;
  if not pg_temp.refused_as(null, format('select public.owner_release_failed_job_reservations(%L)', j_fail), 'permission denied') and not pg_temp.refused_as(null, format('select public.owner_release_failed_job_reservations(%L)', j_fail), 'owner access requir') then raise exception 'an anonymous caller was not refused'; end if;

  -- refusals for the owner: the job must exist and be failed; a huge note is refused
  if not pg_temp.refused_as(ow, format('select public.owner_release_failed_job_reservations(%L)', gen_random_uuid()), 'was not found') then raise exception 'an unknown job was accepted'; end if;
  if not pg_temp.refused_as(ow, format('select public.owner_release_failed_job_reservations(%L)', j_run), 'Only a failed job') then raise exception 'a running job was released'; end if;
  if not pg_temp.refused_as(ow, format('select public.owner_release_failed_job_reservations(%L, %L)', j_fail, repeat('x', 1001)), 'too long') then raise exception 'a huge note was accepted'; end if;
  select count(*) into n from public.nxq_client_resource_reservations where status = 'released';
  if n <> 0 then raise exception 'a refused call released rows (%).', n; end if;

  -- the owner releases the failed job
  perform pg_temp.as_user(ow); set local role authenticated;
  res := public.owner_release_failed_job_reservations(j_fail, 'adapter rejected the request before any AI ran');
  reset role;
  if (res ->> 'resource_rows_released')::int is distinct from 2 then raise exception 'should release the two reserved rows, got %', res; end if;
  if (res ->> 'economic_rows_released')::int is distinct from 1 then raise exception 'should release the one economic row, got %', res; end if;
  if (select count(*) from public.nxq_client_resource_reservations where idempotency_key like 'job:' || j_fail || ':attempt:%' and status = 'released') <> 2 then raise exception 'the failed job rows are not released'; end if;
  if (select status from public.nxq_client_resource_reservations where idempotency_key = 'job:' || j_fail || ':attempt:3:ai_tokens') is distinct from 'consumed' then raise exception 'a consumed row was touched'; end if;
  if (select status from public.nxq_client_resource_reservations where idempotency_key = 'job:' || j_run || ':attempt:1:ai_tokens') is distinct from 'reserved' then raise exception 'another job of the same client was touched'; end if;
  if (select status from public.nxq_client_resource_reservations where idempotency_key = 'job:' || j_other || ':attempt:1:ai_tokens') is distinct from 'reserved' then raise exception 'another client was touched'; end if;
  if (select released_at from public.nxq_client_resource_reservations where idempotency_key = 'job:' || j_fail || ':attempt:1:ai_tokens') is null then raise exception 'released_at was not set'; end if;
  -- the freed tokens count again: the monthly sum of non-released rows drops from 30500 + ... to the consumed and running rows only
  if (select coalesce(sum(units), 0) from public.nxq_client_resource_reservations where client_id = c1 and resource_key = 'ai_tokens' and status <> 'released') is distinct from 10500 then raise exception 'the client usage did not drop as expected'; end if;
  if (select count(*) from public.automation_audit_log where event_type = 'owner_released_failed_job_reservations') <> audits + 1 then raise exception 'no audit row was written'; end if;

  -- running it twice is harmless
  perform pg_temp.as_user(ow); set local role authenticated;
  res := public.owner_release_failed_job_reservations(j_fail);
  reset role;
  if (res ->> 'resource_rows_released')::int is distinct from 0 or (res ->> 'economic_rows_released')::int is distinct from 0 then raise exception 'a second run released something again: %', res; end if;
end $$;

rollback;
select 'DRAFT_TEST_OK';

-- Sidecar test for draft 17 (scheduler lanes). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
begin;
select set_config('request.jwt.claim.role', 'service_role', true);

insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
 ('ffffffff-0000-0000-0000-0000000017a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','sch-client@synthetic.invalid','',now(),'{}','{"business_name":"Scheduler Client Co","product_family_slug":"business","product_tier_key":"starter"}'),
 ('ffffffff-0000-0000-0000-0000000017a9','00000000-0000-0000-0000-000000000000','authenticated','authenticated','sch-owner@synthetic.invalid','',now(),'{}','{}');
insert into public.owner_users(auth_user_id) values ('ffffffff-0000-0000-0000-0000000017a9');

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
  u1 uuid := 'ffffffff-0000-0000-0000-0000000017a1';
  ow uuid := 'ffffffff-0000-0000-0000-0000000017a9';
  c1 uuid; p1 uuid; due text[]; n integer; seen integer;
begin
  select id into c1 from public.clients where auth_user_id = u1;
  if c1 is null then raise exception 'client fixture missing (test would be vacuous)'; end if;
  insert into public.projects(client_id, project_name, build_plan) values (c1, 'Scheduler site', '{"version":"v1"}'::jsonb) returning id into p1;
  -- start from an empty queue so the test only sees its own jobs
  delete from public.automation_jobs;

  select count(*) into n from public.nxq_scheduler_lanes;
  if n <> 16 then raise exception 'expected 16 lanes, got %', n; end if;
  if (select enabled from public.nxq_scheduler_settings where singleton) is distinct from false then raise exception 'the switch must be OFF by default'; end if;

  -- switch off: nothing is due, even housekeeping
  due := public.nxq_scheduler_due_lanes();
  if cardinality(due) <> 0 then raise exception 'switch is off but lanes are due: %', due; end if;

  -- who may do what
  if not pg_temp.refused_as(u1, 'select public.owner_set_scheduler_enabled(true)', 'Owner access required') then raise exception 'a client could flip the switch'; end if;
  if not pg_temp.refused_as(u1, 'select public.nxq_scheduler_due_lanes()', 'permission denied') then raise exception 'a client could read the due lanes'; end if;
  if not pg_temp.refused_as(u1, 'select public.nxq_scheduler_record_call(''prepare-build-plan'', ''ok'')', 'permission denied') then raise exception 'a client could record a call'; end if;
  if not pg_temp.refused_as(null, 'select public.owner_set_scheduler_enabled(true)', 'Owner access required') then raise exception 'anon could flip the switch'; end if;
  if not pg_temp.refused_as(u1, 'insert into public.nxq_scheduler_lanes(lane, kind, job_types, min_gap_seconds) values (''evil-lane'', ''housekeeping'', ''{}'', 60)', 'permission denied') then raise exception 'a client could write a lane'; end if;
  perform pg_temp.as_user(u1); set local role authenticated;
  select count(*) into n from public.nxq_scheduler_lanes;
  reset role;
  if n <> 0 then raise exception 'a client can read the lane table (% rows)', n; end if;

  -- the owner can switch on and read
  perform pg_temp.as_user(ow); set local role authenticated;
  if public.owner_set_scheduler_enabled(true) is distinct from true then raise exception 'owner could not switch on'; end if;
  select count(*) into n from public.nxq_scheduler_lanes;
  reset role;
  if n <> 16 then raise exception 'the owner could not read the lanes (%)', n; end if;
  perform set_config('request.jwt.claim.role', 'service_role', true);

  -- switch on, empty queue: only housekeeping lanes are due (7 of them), no queue lane
  due := public.nxq_scheduler_due_lanes();
  if cardinality(due) <> 7 then raise exception 'expected 7 housekeeping lanes due, got % (%)', cardinality(due), due; end if;
  if 'prepare-build-plan' = any(due) then raise exception 'a queue lane with no work is due'; end if;

  -- a queued job wakes exactly its lane
  insert into public.automation_jobs(client_id, project_id, job_type, idempotency_key, execution_target) values (c1, p1, 'prepare_build_plan', 'sch-test-1', 'edge');
  due := public.nxq_scheduler_due_lanes();
  if not ('prepare-build-plan' = any(due)) then raise exception 'queued prepare_build_plan did not wake its lane: %', due; end if;
  if cardinality(due) <> 8 or 'apply-business-change-request' = any(due) then raise exception 'an unrelated queue lane woke: %', due; end if;

  -- a job that is not ready is not work: future run_after, no attempts left, wrong status
  update public.automation_jobs set run_after = now() + interval '1 hour' where idempotency_key = 'sch-test-1';
  if 'prepare-build-plan' = any(public.nxq_scheduler_due_lanes()) then raise exception 'a job scheduled for later woke the lane'; end if;
  update public.automation_jobs set run_after = now(), attempts = max_attempts where idempotency_key = 'sch-test-1';
  if 'prepare-build-plan' = any(public.nxq_scheduler_due_lanes()) then raise exception 'a job with no attempts left woke the lane'; end if;
  update public.automation_jobs set attempts = 0, status = 'completed' where idempotency_key = 'sch-test-1';
  if 'prepare-build-plan' = any(public.nxq_scheduler_due_lanes()) then raise exception 'a completed job woke the lane'; end if;
  update public.automation_jobs set status = 'failed' where idempotency_key = 'sch-test-1';
  if not ('prepare-build-plan' = any(public.nxq_scheduler_due_lanes())) then raise exception 'a failed job with attempts left must wake the lane (it is retried)'; end if;

  -- the multi-kind lane: either kind wakes it
  insert into public.automation_jobs(client_id, project_id, job_type, idempotency_key, execution_target) values (c1, p1, 'website_check_preview', 'sch-test-2', 'edge');
  if not ('build-business-website' = any(public.nxq_scheduler_due_lanes())) then raise exception 'website_check_preview did not wake build-business-website'; end if;

  -- recording a call: the lane waits out its gap, the log keeps only the status
  perform public.nxq_scheduler_record_call('prepare-build-plan', 'ok');
  if 'prepare-build-plan' = any(public.nxq_scheduler_due_lanes()) then raise exception 'a lane called a moment ago is due again before its gap'; end if;
  update public.nxq_scheduler_lanes set last_called_at = now() - interval '2 minutes' where lane = 'prepare-build-plan';
  if not ('prepare-build-plan' = any(public.nxq_scheduler_due_lanes())) then raise exception 'the lane did not come back after its gap'; end if;
  select count(*) into n from public.nxq_scheduler_call_log where lane = 'prepare-build-plan' and status = 'ok';
  if n <> 1 then raise exception 'call not logged (%)', n; end if;
  begin perform public.nxq_scheduler_record_call('no-such-lane', 'ok'); raise exception 'unknown lane accepted'; exception when others then if sqlerrm <> 'Unknown lane.' then raise; end if; end;
  begin perform public.nxq_scheduler_record_call('prepare-build-plan', 'with payload'); raise exception 'odd status accepted'; exception when others then if sqlerrm <> 'Unknown call status.' then raise; end if; end;

  -- a lane switched off by the owner is never due
  update public.nxq_scheduler_lanes set enabled = false where lane = 'build-business-website';
  if 'build-business-website' = any(public.nxq_scheduler_due_lanes()) then raise exception 'a disabled lane is due'; end if;

  -- the kill switch stops everything again
  perform pg_temp.as_user(ow); set local role authenticated;
  perform public.owner_set_scheduler_enabled(false);
  reset role;
  perform set_config('request.jwt.claim.role', 'service_role', true);
  if cardinality(public.nxq_scheduler_due_lanes()) <> 0 then raise exception 'the kill switch did not stop the scheduler'; end if;

  -- table rules
  begin insert into public.nxq_scheduler_lanes(lane, kind, job_types, min_gap_seconds) values ('bad-queue-lane', 'queue', '{}', 60); raise exception 'queue lane without job types accepted'; exception when check_violation then null; end;
  begin insert into public.nxq_scheduler_lanes(lane, kind, job_types, min_gap_seconds) values ('bad-gap-lane', 'housekeeping', '{}', 5); raise exception 'gap under 60 seconds accepted'; exception when check_violation then null; end;
  begin insert into public.nxq_scheduler_settings(singleton, enabled) values (false, true); raise exception 'second settings row accepted'; exception when check_violation or unique_violation then null; end;
end $$;

select 'DRAFT_TEST_OK';
rollback;

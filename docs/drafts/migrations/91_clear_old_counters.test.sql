-- Regression test for draft 91 (old counters are cleared). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
begin;
do $$
declare what text; n integer;
begin
  -- The stand-in database does not remember timers. Where they are remembered, there is exactly one, and what it runs is what is tested here.
  select command into what from cron.job where jobname = 'nxq-clear-old-counters-hourly' and schedule = '37 * * * *';
  if (select count(*) from cron.job where jobname = 'nxq-clear-old-counters-hourly') > 1 then raise exception 'there is more than one timer'; end if;
  what := coalesce(what, 'select public.cleanup_expired_nxq_ingress_capacity_windows();');
  perform set_config('request.jwt.claim.role', '', true), set_config('request.jwt.claims', '', true); -- a timer has no login
  insert into public.nxq_ingress_capacity_windows (scope_key, operation_key, identity_hash, window_started_at, window_seconds, limit_units, used_units)
  values ('draft-91', 'old', 'x', now() - interval '3 days', 3600, 5, 5), ('draft-91', 'today', 'x', date_trunc('day', now()), 86400, 5, 5), ('draft-91', 'yesterday', 'x', now() - interval '26 hours', 86400, 5, 5);
  execute what; -- exactly what the timer runs
  select count(*) into n from public.nxq_ingress_capacity_windows where scope_key = 'draft-91' and operation_key = 'old';
  if n <> 0 then raise exception 'an old counter is still there'; end if;
  select count(*) into n from public.nxq_ingress_capacity_windows where scope_key = 'draft-91';
  if n <> 2 then raise exception 'a counter that is still in use was cleared'; end if;
end $$;
select 'DRAFT_TEST_OK' as result;
rollback;

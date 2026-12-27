-- 357 (promoted from draft 87, owner yes 2026-12-27; NOT applied until the guarded staging run)
-- Draft 87 (2026-12-27, found by walking a made-up client through the app): two workers had no timer of their own and only ran when somebody started the dispatcher by hand.
--   apply-business-change-request   a client's simple change ("new phone number") said "It will be built soon" and then waited
--   build-business-location-pages   new pages for a client's locations
-- (provision-storefront has no timer either. Left out on purpose: stores open on /shop without it, and one row without a project would make it fail every five minutes.)
-- One small timer looks every five minutes and calls a worker only when something is waiting for it, the same way as the other worker timers do.
-- Going back: select cron.unschedule('nxq-waiting-workers-every-5-minutes'); drop function public.dispatch_waiting_workers();

create or replace function public.dispatch_waiting_workers()
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'vault', 'net'
as $$
declare
  base_url text;
  worker_token text;
  waiting text[];
  lane text;
begin
  select coalesce(array_agg(distinct w.worker order by w.worker), '{}') into waiting from (
    select case j.job_type when 'website_apply_change_request' then 'apply-business-change-request' else 'build-business-location-pages' end as worker
    from public.automation_jobs j
    left join public.client_automation_controls controls on controls.client_id = j.client_id
    where j.execution_target = 'edge'
      and j.job_type in ('website_apply_change_request', 'website_location_seo_refresh')
      and j.status in ('queued', 'failed')
      and j.run_after <= now()
      and j.attempts < j.max_attempts
      and coalesce(controls.automation_enabled, true)
      and not coalesce(controls.automation_paused, false)
      and (j.locked_at is null or j.locked_at < now() - interval '15 minutes')
  ) w;
  if cardinality(waiting) = 0 then return jsonb_build_object('ok', true, 'woken', '[]'::jsonb); end if;

  select decrypted_secret into base_url from vault.decrypted_secrets where name = 'nxq_runtime_function_base_url' order by created_at desc limit 1;
  select decrypted_secret into worker_token from vault.decrypted_secrets where name = 'nxq_automation_worker_token' order by created_at desc limit 1;
  if nullif(btrim(base_url), '') is null or nullif(btrim(worker_token), '') is null then
    return jsonb_build_object('ok', false, 'reason', 'missing_vault_configuration', 'waiting', to_jsonb(waiting));
  end if;

  foreach lane in array waiting loop
    perform net.http_post(
      url := rtrim(btrim(base_url), '/') || '/' || lane,
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-nxq-worker-token', worker_token),
      body := jsonb_build_object('source', 'nxq_waiting_workers_cron'),
      timeout_milliseconds := 20000
    );
  end loop;
  return jsonb_build_object('ok', true, 'woken', to_jsonb(waiting));
end;
$$;

revoke all on function public.dispatch_waiting_workers() from public, anon, authenticated;
grant execute on function public.dispatch_waiting_workers() to service_role;

select cron.schedule('nxq-waiting-workers-every-5-minutes', '4,9,14,19,24,29,34,39,44,49,54,59 * * * *', 'select public.dispatch_waiting_workers();');


-- Regression test for migration 357 (promoted from draft 87; two workers without a timer). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
begin;
select set_config('request.jwt.claim.role', 'service_role', true);
insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data)
values ('eeeeeeee-0000-0000-0000-0000000087a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','wake-1@synthetic.invalid','',now(),'{}','{"business_name":"Wake one","product_family_slug":"business","product_tier_key":"starter"}');

do $$
declare
  cid uuid := (select id from public.clients where auth_user_id = 'eeeeeeee-0000-0000-0000-0000000087a1');
  res jsonb; job uuid;
begin
  update public.automation_jobs set status = 'cancelled' where status in ('queued', 'failed') and job_type in ('website_apply_change_request', 'website_location_seo_refresh');
  delete from vault.secrets where name = 'nxq_runtime_function_base_url';

  res := public.dispatch_waiting_workers();
  if res <> '{"ok":true,"woken":[]}'::jsonb then raise exception 'nothing waits, so nothing is called: %', res; end if;

  insert into public.automation_jobs(client_id, job_type, execution_target, status, idempotency_key) values (cid, 'website_apply_change_request', 'edge', 'queued', 'wake-87-a') returning id into job;
  res := public.dispatch_waiting_workers();
  if (res->>'ok')::boolean or res->>'reason' <> 'missing_vault_configuration' then raise exception 'without an address it says so: %', res; end if;

  perform vault.create_secret('https://wake.supabase.co/functions/v1', 'nxq_runtime_function_base_url', 'test');
  if not exists (select 1 from vault.secrets where name = 'nxq_automation_worker_token') then perform vault.create_secret('test-only', 'nxq_automation_worker_token', 'test'); end if;
  res := public.dispatch_waiting_workers();
  if res->'woken' <> '["apply-business-change-request"]'::jsonb then raise exception 'a waiting change wakes its worker: %', res; end if;

  insert into public.automation_jobs(client_id, job_type, execution_target, status, idempotency_key) values (cid, 'website_location_seo_refresh', 'edge', 'queued', 'wake-87-b'), (cid, 'website_location_seo_refresh', 'edge', 'queued', 'wake-87-c');
  res := public.dispatch_waiting_workers();
  if res->'woken' <> '["apply-business-change-request", "build-business-location-pages"]'::jsonb then raise exception 'each worker once: %', res; end if;

  -- a job for later, a job that is used up, a job that is being worked on: nobody is called
  update public.automation_jobs set run_after = now() + interval '1 hour' where id = job;
  update public.automation_jobs set attempts = max_attempts where idempotency_key = 'wake-87-b';
  update public.automation_jobs set locked_at = now() where idempotency_key = 'wake-87-c';
  if public.dispatch_waiting_workers()->'woken' <> '[]'::jsonb then raise exception 'nothing is due'; end if;

  -- a paused client's jobs wait
  update public.automation_jobs set run_after = now() where id = job;
  insert into public.client_automation_controls(client_id, automation_paused) values (cid, true) on conflict (client_id) do update set automation_paused = true;
  if public.dispatch_waiting_workers()->'woken' <> '[]'::jsonb then raise exception 'a paused client is left alone'; end if;

  if has_function_privilege('authenticated', 'public.dispatch_waiting_workers()', 'execute') or has_function_privilege('anon', 'public.dispatch_waiting_workers()', 'execute') then raise exception 'only the database calls it'; end if;
end $$;
select 'DRAFT_TEST_OK' as result;
rollback;

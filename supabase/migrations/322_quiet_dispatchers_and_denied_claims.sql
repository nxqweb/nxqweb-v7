-- 322 (quiet dispatchers and denied claims): promoted from migration 322 on 2026-12-21 (owner chose Option A in chat). NOT applied until the guarded staging run. Needs 266 and 320 (both applied on staging).
-- Disk IO step 2 (owner chose Option A on 2026-12-21: "make the every-minute timers run every 5 minutes or skip when there's no
-- work, and stop the stuck job from retrying forever"). Three parts, one migration. No table, column or index change. No data deleted.
--
-- 1. Denied claims back off instead of retrying forever.
--    The shared Edge/AI claim (claim_next_external_automation_job, migration 143; used by the change classifier, the privacy
--    processor and the two SEO workers) had no handling for the paid-capability guard (migration 246): when the guard refused the
--    front job, the whole claim failed, nothing was recorded on the job, its run_after stayed in the past, and the every-minute
--    dispatcher called the worker again a minute later, forever (attempts never go up because the refusal happens first).
--    Now it works like the v2 claim (migration 266): it tries up to 25 candidates in order; a candidate the guard refuses is left
--    queued, attempts untouched, with a plain reason in last_error and a later run_after; the next candidate is tried.
--    Both claims now share one back-off helper: 15 minutes after the 1st refusal in a row, then 30, 60, 120, 240 and at most
--    6 hours. A successful claim or an owner retry clears last_error, which resets the count. Status is NOT changed, so the job
--    still runs by itself once the client's plan, billing or monthly limit allows it (a monthly limit resets on the 1st).
--    Because run_after moves into the future, every dispatcher's "is there due work?" check sees nothing due in between.
--    The job stays visible: the owner exception center now lists queued/failed jobs whose last_error starts with
--    'Skipped by billing guard:' (title "Waiting on the client's plan or billing", severity warning), and "Retry safely" now
--    accepts such a job (it only re-queues it; the guard runs again on the next claim).
--    One-time fix for the job that is stuck today: none is hardcoded. On the first worker call after this migration, the new
--    claim records the refusal on any such job (any queued job with 0 attempts that the guard refuses) and backs it off.
--
-- 2. Every dispatcher's due check matches what its worker can actually claim (skip when idle).
--    All ten every-minute dispatchers already return without an outbound call when nothing is due. Three counted work their
--    worker can never claim, so they called out every minute for nothing:
--    * privacy (inline cron command from migration 149): counted failed jobs with attempts >= max_attempts. Replaced by
--      dispatch_privacy_request_processor(), whose check is the claim's own filter (attempts left, client automation not
--      paused/disabled, not freshly locked). Still writes no audit row.
--    * change classifier (dispatch_change_classifier_if_due, migration 166): did not skip paused/disabled clients or freshly
--      locked jobs, which the claim skips. Now it does.
--    * domain (dispatch_domain_reconciliation, migration 128): did not skip paused/disabled clients, which the v2 claim skips.
--    No new index: the checks use automation_jobs_target_due_idx (execution_target, status, run_after, ...), which already exists.
--
-- 3. Lanes with no fast-start need run less often (same job names, so every readiness check that looks a job up by name still
--    finds it; the names now understate the interval). Applied by nxq_apply_quiet_dispatch_schedules(), owner-only, re-runnable:
--    * maintenance dispatch: every 5 minutes at minutes 1,6,..,56. Its tasks are created only by the 5-minute maintenance queue
--      job (minutes 0,5,..) and the hourly bootstrap; nothing a client or the owner clicks creates one. Running one minute after
--      the queue job starts new tasks within about a minute of creation, as today.
--    * domain dispatch: every 5 minutes at minutes 1,6,..,56. Its jobs are created only by the 5-minute domain queue job
--      (a client's "check again" sets next_check_at, which that queue job picks up), so the worst-case wait is unchanged.
--    * SEO artifacts: every 5 minutes at minutes 2,7,..,57. Post-launch SEO maintenance only; no one waits on screen. A full
--      refresh -> preview check -> promote -> production check chain takes about 15-20 minutes instead of about 4.
--    * privacy requests: every 5 minutes at minutes 3,8,..,58. Export/erasure requests have a deadline in days.
--    * three staging-only readiness evaluators: hourly. Their only readers are the readiness rows; the staging evidence suite
--      calls evaluate_staging_readiness_evidence() itself after recording fresh evidence. Extended readiness runs at minute 2,
--      two minutes after the 15-minute provider-health run, because its provider-health input needs a heartbeat under 10 minutes
--      old. Strict ten-run at minute 44 (since 301 every other writer derives that row from the strict count anyway). Staging
--      evidence at minute 7 (an expired evidence run can show as ready for up to an hour; it showed up to 5 minutes before).
--    Kept every minute (clients or the owner wait on them): website build, build plan, production, infrastructure, change
--    classifier, notifications. They already skip when idle.

-- ---------------------------------------------------------------------------------------------------------------------------
-- Part 1. Back-off helper shared by both claims. Server-only (no API role can run it).
create or replace function public.nxq_defer_guard_denied_job(target_job_id uuid, target_reason text)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  previous_error text;
  refusals integer;
  wait_for interval;
  next_try timestamptz;
begin
  select last_error into previous_error from public.automation_jobs where id = target_job_id;
  if not found then
    return null;
  end if;
  refusals := case
    when coalesce(previous_error, '') like 'Skipped by billing guard:%'
      then coalesce(substring(previous_error from '\[refused ([0-9]{1,4}) times? in a row'), '1')::integer + 1
    else 1
  end;
  refusals := least(refusals, 9999);
  wait_for := least(interval '6 hours', interval '15 minutes' * power(2, least(refusals - 1, 5))::integer);
  next_try := now() + wait_for;
  update public.automation_jobs
  set last_error = left('Skipped by billing guard: ' || left(coalesce(nullif(btrim(target_reason), ''), 'Paid capability denied.'), 1800), 1900)
        || format(' [refused %s %s in a row; next automatic try in %s minutes]',
                  refusals, case when refusals = 1 then 'time' else 'times' end, (extract(epoch from wait_for) / 60)::integer),
      run_after = next_try
  where id = target_job_id;
  return next_try;
end;
$$;
revoke all on function public.nxq_defer_guard_denied_job(uuid, text) from public, anon, authenticated, service_role;
comment on function public.nxq_defer_guard_denied_job(uuid, text) is
  'Server-only. Records why the paid-capability guard refused a job and backs it off (15 min doubling to 6 h). Status and attempts are untouched.';

-- Shared Edge/AI claim (v1). Same eligibility, order, heartbeat, lock rule, audit row and return shape as migration 143;
-- only the guard refusal is now handled per candidate (as in v2, migration 266).
create or replace function public.claim_next_external_automation_job(
  target_execution_target text,
  worker_name text,
  target_job_types text[] default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  candidate record;
  job_row public.automation_jobs%rowtype;
begin
  if target_execution_target not in ('edge','ai') then
    raise exception 'External workers may claim only edge or ai jobs.';
  end if;
  if nullif(trim(worker_name), '') is null then
    raise exception 'Worker name is required.';
  end if;

  perform public.record_worker_heartbeat(
    worker_name,
    target_execution_target,
    'healthy',
    jsonb_build_object('claim_invoked_at', now(), 'job_types', coalesce(to_jsonb(target_job_types), 'null'::jsonb)),
    null
  );

  for candidate in
    select j.id
    from public.automation_jobs j
    left join public.client_automation_controls controls on controls.client_id = j.client_id
    where j.execution_target = target_execution_target
      and j.status in ('queued','failed')
      and j.run_after <= now()
      and j.attempts < j.max_attempts
      and coalesce(controls.automation_enabled, true)
      and not coalesce(controls.automation_paused, false)
      and (target_job_types is null or j.job_type = any(target_job_types))
      and (j.locked_at is null or j.locked_at < now() - interval '15 minutes')
    order by j.priority asc, j.run_after asc, j.created_at asc
    for update of j skip locked
    limit 25
  loop
    begin
      update public.automation_jobs
      set status = 'running',
          attempts = attempts + 1,
          locked_at = now(),
          locked_by = worker_name,
          last_error = null
      where id = candidate.id
      returning * into job_row;
    exception when others then
      -- Only the paid-capability / cost guards are skipped (same rule as v2). Anything else is a real fault and must surface.
      if sqlerrm !~* '(capability denied|METERING_POLICY_BLOCKER|PLATFORM_COST_BLOCKER|usage limit|capability|entitlement)' then
        raise;
      end if;
      perform public.nxq_defer_guard_denied_job(candidate.id, sqlerrm);
      job_row := null;
      continue;
    end;

    if job_row.id is null then
      continue;
    end if;

    insert into public.automation_audit_log (
      client_id, project_id, automation_job_id, event_type, details
    ) values (
      job_row.client_id,
      job_row.project_id,
      job_row.id,
      'external_job_claimed',
      jsonb_build_object(
        'job_type', job_row.job_type,
        'execution_target', job_row.execution_target,
        'worker', worker_name,
        'attempts', job_row.attempts
      )
    );

    return to_jsonb(job_row);
  end loop;

  return null;
end;
$$;
revoke all on function public.claim_next_external_automation_job(text, text, text[]) from public, anon, authenticated;
grant execute on function public.claim_next_external_automation_job(text, text, text[]) to service_role;
comment on function public.claim_next_external_automation_job(text,text,text[]) is
  'Shared Edge/AI job claim. Records a worker heartbeat, then claims the first eligible job; a job the paid-capability guard refuses is backed off (migration 322) instead of failing the claim.';

-- v2 claim: identical to migration 266 except the refusal now uses the shared back-off helper (266 used a fixed 15 minutes).
create or replace function public.claim_next_external_automation_job_v2(
  target_execution_target text,
  worker_name text,
  target_job_types text[] default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  candidate record;
  job_row public.automation_jobs%rowtype;
  lease_token uuid := gen_random_uuid();
begin
  if auth.role() <> 'service_role' then
    raise exception 'Service-role access required.';
  end if;
  if target_execution_target not in ('edge','ai') then
    raise exception 'External workers may claim only edge or ai jobs.';
  end if;
  if nullif(trim(worker_name), '') is null then
    raise exception 'Worker name is required.';
  end if;

  for candidate in
    select j.id
    from public.automation_jobs j
    left join public.client_automation_controls controls on controls.client_id = j.client_id
    where j.execution_target = target_execution_target
      and j.status in ('queued','failed')
      and j.run_after <= now()
      and j.attempts < j.max_attempts
      and coalesce(controls.automation_enabled, true)
      and not coalesce(controls.automation_paused, false)
      and (target_job_types is null or j.job_type = any(target_job_types))
    order by j.priority asc, j.run_after asc, j.created_at asc
    for update of j skip locked
    limit 25
  loop
    begin
      update public.automation_jobs
      set status = 'running',
          attempts = attempts + 1,
          locked_at = now(),
          locked_by = worker_name,
          lock_token = lease_token,
          last_error = null
      where id = candidate.id
        and status in ('queued','failed')
      returning * into job_row;
    exception when others then
      if sqlerrm !~* '(capability denied|METERING_POLICY_BLOCKER|PLATFORM_COST_BLOCKER|usage limit|capability|entitlement)' then
        raise;
      end if;
      perform public.nxq_defer_guard_denied_job(candidate.id, sqlerrm);
      job_row := null;
      continue;
    end;

    if job_row.id is null then
      continue;
    end if;

    insert into public.automation_audit_log (
      client_id, project_id, automation_job_id, event_type, details
    ) values (
      job_row.client_id,
      job_row.project_id,
      job_row.id,
      'external_job_claimed_v2',
      jsonb_build_object(
        'job_type', job_row.job_type,
        'execution_target', job_row.execution_target,
        'worker', worker_name,
        'lease_token', lease_token,
        'attempts', job_row.attempts
      )
    );

    return to_jsonb(job_row);
  end loop;

  return null;
end;
$$;
revoke all on function public.claim_next_external_automation_job_v2(text,text,text[]) from public, anon, authenticated;
grant execute on function public.claim_next_external_automation_job_v2(text,text,text[]) to service_role;

-- Owner exception center (migration 216) plus one more kind of item: a job the billing guard keeps refusing.
create or replace function public.owner_exception_center()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  healthy_clients integer := 0;
  retrying_jobs integer := 0;
  owner_attention integer := 0;
  open_maintenance_alerts integer := 0;
  exception_items jsonb := '[]'::jsonb;
begin
  if not exists (
    select 1 from public.owner_users where owner_users.auth_user_id = auth.uid()
  ) then
    raise exception 'Owner access required.';
  end if;

  select count(*) into retrying_jobs
  from public.automation_jobs j
  where j.status in ('queued','failed')
    and j.attempts > 0
    and j.attempts < j.max_attempts
    and coalesce(j.last_error, '') not like 'EXTERNAL_PROVIDER_BILLING_BLOCKER:%'
    and coalesce(j.last_error, '') not like 'EXTERNAL_PROVIDER_CAPACITY_BLOCKER:%'
    and coalesce(j.last_error, '') not like 'Skipped by billing guard:%';

  select count(*) into open_maintenance_alerts
  from public.website_maintenance_alerts a
  where a.status in ('open','acknowledged');

  select count(*) into owner_attention
  from (
    select j.id
    from public.automation_jobs j
    where (j.status = 'failed' and j.attempts >= j.max_attempts)
       or j.status = 'blocked'
       or coalesce(j.last_error, '') like 'EXTERNAL_PROVIDER_BILLING_BLOCKER:%'
       or coalesce(j.last_error, '') like 'EXTERNAL_PROVIDER_CAPACITY_BLOCKER:%'
       or (j.status in ('queued','failed') and coalesce(j.last_error, '') like 'Skipped by billing guard:%')
    union all
    select a.id
    from public.website_maintenance_alerts a
    where a.status in ('open','acknowledged')
      and a.severity in ('high','critical')
  ) attention;

  select count(*) into healthy_clients
  from public.clients c
  where c.status::text in ('approved','active')
    and not exists (
      select 1 from public.website_maintenance_alerts a
      where a.client_id = c.id and a.status in ('open','acknowledged')
    )
    and not exists (
      select 1 from public.automation_jobs j
      where j.client_id = c.id
        and (
          (j.status = 'failed' and j.attempts >= j.max_attempts)
          or j.status = 'blocked'
          or coalesce(j.last_error, '') like 'EXTERNAL_PROVIDER_BILLING_BLOCKER:%'
          or coalesce(j.last_error, '') like 'EXTERNAL_PROVIDER_CAPACITY_BLOCKER:%'
          or (j.status in ('queued','failed') and coalesce(j.last_error, '') like 'Skipped by billing guard:%')
        )
    );

  select coalesce(jsonb_agg(item order by sort_at desc), '[]'::jsonb)
  into exception_items
  from (
    select
      a.created_at as sort_at,
      jsonb_build_object(
        'source', 'maintenance',
        'id', a.id,
        'client_id', a.client_id,
        'project_id', a.project_id,
        'business_name', c.business_name,
        'severity', a.severity,
        'status', a.status,
        'title', a.summary,
        'summary', coalesce(a.details->>'last_error', a.summary),
        'type', a.alert_type,
        'created_at', a.created_at,
        'details', a.details
      ) as item
    from public.website_maintenance_alerts a
    join public.clients c on c.id = a.client_id
    where a.status in ('open','acknowledged')

    union all

    select
      coalesce(j.updated_at, j.created_at) as sort_at,
      jsonb_build_object(
        'source', 'automation',
        'id', j.id,
        'client_id', j.client_id,
        'project_id', j.project_id,
        'business_name', c.business_name,
        'severity', case
          when coalesce(j.last_error, '') like 'EXTERNAL_PROVIDER_BILLING_BLOCKER:%' then 'warning'
          when coalesce(j.last_error, '') like 'EXTERNAL_PROVIDER_CAPACITY_BLOCKER:%' then 'warning'
          when j.status = 'blocked' then 'warning'
          when j.status in ('queued','failed') and coalesce(j.last_error, '') like 'Skipped by billing guard:%' then 'warning'
          else 'high'
        end,
        'status', case
          when coalesce(j.last_error, '') like 'EXTERNAL_PROVIDER_BILLING_BLOCKER:%' then 'provider_blocked'
          when coalesce(j.last_error, '') like 'EXTERNAL_PROVIDER_CAPACITY_BLOCKER:%' then 'provider_blocked'
          when j.status in ('queued','failed') and coalesce(j.last_error, '') like 'Skipped by billing guard:%' then 'waiting_on_billing'
          else j.status
        end,
        'title', case
          when coalesce(j.last_error, '') like 'EXTERNAL_PROVIDER_BILLING_BLOCKER:%' then 'External provider billing is blocking automation'
          when coalesce(j.last_error, '') like 'EXTERNAL_PROVIDER_CAPACITY_BLOCKER:%' then 'External provider capacity is blocking automation'
          when j.status = 'blocked' then 'Automation is blocked'
          when j.status in ('queued','failed') and coalesce(j.last_error, '') like 'Skipped by billing guard:%' then 'Waiting on the client''s plan or billing'
          else 'Automation retries exhausted'
        end,
        'summary', coalesce(j.last_error, 'Automation needs owner attention.'),
        'type', j.job_type,
        'execution_target', j.execution_target,
        'attempts', j.attempts,
        'max_attempts', j.max_attempts,
        'retry_at', j.run_after,
        'created_at', j.created_at
      ) as item
    from public.automation_jobs j
    join public.clients c on c.id = j.client_id
    where (j.status = 'failed' and j.attempts >= j.max_attempts)
       or j.status = 'blocked'
       or coalesce(j.last_error, '') like 'EXTERNAL_PROVIDER_BILLING_BLOCKER:%'
       or coalesce(j.last_error, '') like 'EXTERNAL_PROVIDER_CAPACITY_BLOCKER:%'
       or (j.status in ('queued','failed') and coalesce(j.last_error, '') like 'Skipped by billing guard:%')
  ) x;

  return jsonb_build_object(
    'healthy_clients', healthy_clients,
    'auto_retrying', retrying_jobs,
    'needs_owner_attention', owner_attention,
    'open_maintenance_alerts', open_maintenance_alerts,
    'exceptions', exception_items,
    'generated_at', now()
  );
end;
$$;
revoke all on function public.owner_exception_center() from public, anon;
grant execute on function public.owner_exception_center() to authenticated, service_role;
comment on function public.owner_exception_center() is
  'Owner-only operational read model including safely deferred external provider blockers and jobs the paid-capability guard keeps refusing.';

-- Owner retry (migration 169) also accepts a job the billing guard backed off. It only re-queues; the guard runs again on the next claim.
create or replace function public.owner_retry_automation_exception(target_job_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  job_row public.automation_jobs%rowtype;
begin
  if not exists(select 1 from public.owner_users where auth_user_id=auth.uid()) then
    raise exception 'Owner access required.';
  end if;

  select * into job_row from public.automation_jobs where id=target_job_id for update;
  if not found then raise exception 'Automation job not found.'; end if;
  if not (job_row.status in ('failed','blocked')
          or (job_row.status = 'queued' and coalesce(job_row.last_error,'') like 'Skipped by billing guard:%')) then
    raise exception 'Only failed, blocked or billing-paused jobs can be retried from the Exception Center.';
  end if;

  -- Retrying never bypasses automation governance or worker safety checks. The worker must reclaim
  -- and independently revalidate client status, approval, provider state, and publication invariants.
  update public.automation_jobs
  set status='queued',attempts=0,run_after=now(),last_error=null,locked_at=null,locked_by=null,completed_at=null
  where id=target_job_id;

  insert into public.automation_audit_log(client_id,project_id,automation_job_id,event_type,actor_type,details)
  values(job_row.client_id,job_row.project_id,job_row.id,'owner_exception_retry_requested','owner',jsonb_build_object('job_type',job_row.job_type,'execution_target',job_row.execution_target,'previous_status',job_row.status,'previous_attempts',job_row.attempts));

  return jsonb_build_object('ok',true,'job_id',job_row.id,'status','queued','execution_target',job_row.execution_target,'force_success',false);
end;
$$;
revoke all on function public.owner_retry_automation_exception(uuid) from public,anon;
grant execute on function public.owner_retry_automation_exception(uuid) to authenticated;
comment on function public.owner_retry_automation_exception(uuid) is 'Owner-only safe retry. Never marks work successful; it only requeues so normal safety checks run again (also for jobs the billing guard backed off).';

-- ---------------------------------------------------------------------------------------------------------------------------
-- Part 2. Due checks that match the claim. search_path keeps public, vault, net exactly as the live dispatchers (pg_net and
-- Vault are called schema-qualified; the setting is unchanged on purpose so pg_net behaves exactly as today).

-- Change classifier (migration 166): now also skips paused/disabled clients and freshly locked jobs, like the claim it wakes.
create or replace function public.dispatch_change_classifier_if_due()
returns jsonb
language plpgsql
security definer
set search_path=public,net,vault
as $$
declare
  worker_url text;
  worker_token text;
  request_id bigint;
begin
  if not exists(
    select 1 from public.automation_jobs j
    left join public.client_automation_controls controls on controls.client_id = j.client_id
    where j.status in ('queued','failed')
      and j.execution_target='ai'
      and j.job_type='classify_website_change_request'
      and j.run_after<=now()
      and j.attempts<j.max_attempts
      and coalesce(controls.automation_enabled, true)
      and not coalesce(controls.automation_paused, false)
      and (j.locked_at is null or j.locked_at < now() - interval '15 minutes')
  ) then
    return jsonb_build_object('ok',true,'dispatched',false,'reason','no_due_jobs');
  end if;

  select decrypted_secret into worker_url from vault.decrypted_secrets where name='nxq_change_classifier_edge_url' limit 1;
  select decrypted_secret into worker_token from vault.decrypted_secrets where name='nxq_automation_worker_token' limit 1;
  if nullif(btrim(worker_url),'') is null or nullif(btrim(worker_token),'') is null then
    return jsonb_build_object('ok',false,'dispatched',false,'reason','missing_vault_configuration');
  end if;

  select net.http_post(
    url:=worker_url,
    headers:=jsonb_build_object('Content-Type','application/json','x-nxq-worker-token',worker_token),
    body:='{}'::jsonb,
    timeout_milliseconds:=20000
  ) into request_id;
  return jsonb_build_object('ok',true,'dispatched',true,'request_id',request_id);
end;
$$;
revoke all on function public.dispatch_change_classifier_if_due() from public,anon,authenticated;
grant execute on function public.dispatch_change_classifier_if_due() to service_role;

-- Domain (migration 128): now also skips paused/disabled clients, like the v2 claim the domain worker uses.
create or replace function public.dispatch_domain_reconciliation()
returns jsonb
language plpgsql
security definer
set search_path = public, vault, net
as $$
declare
  worker_url text;
  worker_token text;
  due_count integer := 0;
  request_id bigint;
begin
  select count(*) into due_count
  from public.automation_jobs j
  left join public.client_automation_controls controls on controls.client_id = j.client_id
  where j.execution_target = 'edge'
    and j.job_type = 'domain_reconcile'
    and j.status in ('queued','failed')
    and j.run_after <= now()
    and j.attempts < j.max_attempts
    and coalesce(controls.automation_enabled, true)
    and not coalesce(controls.automation_paused, false);

  if due_count = 0 then
    return jsonb_build_object('ok', true, 'due_jobs', 0, 'dispatched', false);
  end if;

  select decrypted_secret into worker_url
  from vault.decrypted_secrets
  where name = 'nxq_domain_edge_url'
  order by created_at desc limit 1;

  select decrypted_secret into worker_token
  from vault.decrypted_secrets
  where name = 'nxq_automation_worker_token'
  order by created_at desc limit 1;

  if nullif(btrim(worker_url), '') is null or nullif(btrim(worker_token), '') is null then
    return jsonb_build_object('ok', false, 'configured', false, 'reason', 'domain_worker_vault_config_missing', 'due_jobs', due_count);
  end if;

  select net.http_post(
    url := worker_url,
    headers := jsonb_build_object('Content-Type','application/json','x-nxq-worker-token',worker_token),
    body := jsonb_build_object('source','nxq_domain_cron','requested_at',now())
  ) into request_id;

  insert into public.automation_audit_log (event_type, actor_type, details)
  values ('domain_reconciliation_dispatch_requested','backend',jsonb_build_object('request_id',request_id,'due_jobs',due_count));

  return jsonb_build_object('ok', true, 'configured', true, 'due_jobs', due_count, 'dispatched', true, 'request_id', request_id);
end;
$$;
revoke all on function public.dispatch_domain_reconciliation() from public, anon, authenticated;
grant execute on function public.dispatch_domain_reconciliation() to service_role;

-- Privacy (replaces the inline cron command of migration 149). Same Vault names, body and timeout; the check now matches the
-- claim (attempts left, client automation on, not freshly locked). Writes no audit row, like the inline command it replaces.
create or replace function public.dispatch_privacy_request_processor()
returns jsonb
language plpgsql
security definer
set search_path = public, vault, net
as $$
declare
  worker_url text;
  worker_token text;
  request_id bigint;
begin
  if not exists(
    select 1 from public.automation_jobs j
    left join public.client_automation_controls controls on controls.client_id = j.client_id
    where j.status in ('queued','failed')
      and j.job_type = 'process_data_subject_request'
      and j.execution_target = 'edge'
      and j.run_after <= now()
      and j.attempts < j.max_attempts
      and coalesce(controls.automation_enabled, true)
      and not coalesce(controls.automation_paused, false)
      and (j.locked_at is null or j.locked_at < now() - interval '15 minutes')
  ) then
    return jsonb_build_object('ok', true, 'dispatched', false, 'reason', 'no_due_jobs');
  end if;

  select decrypted_secret into worker_url from vault.decrypted_secrets where name = 'nxq_privacy_processor_edge_url' limit 1;
  select decrypted_secret into worker_token from vault.decrypted_secrets where name = 'nxq_automation_worker_token' limit 1;
  if nullif(btrim(worker_url), '') is null or nullif(btrim(worker_token), '') is null then
    return jsonb_build_object('ok', false, 'dispatched', false, 'reason', 'missing_vault_configuration');
  end if;

  select net.http_post(
    url := worker_url,
    headers := jsonb_build_object('Content-Type','application/json','x-nxq-worker-token',worker_token),
    body := '{}'::jsonb,
    timeout_milliseconds := 12000
  ) into request_id;
  return jsonb_build_object('ok', true, 'dispatched', true, 'request_id', request_id);
end;
$$;
revoke all on function public.dispatch_privacy_request_processor() from public, anon, authenticated;
grant execute on function public.dispatch_privacy_request_processor() to service_role;
comment on function public.dispatch_privacy_request_processor() is
  'Wakes the privacy request processor only when a privacy job it can actually claim is due (migration 322).';

-- ---------------------------------------------------------------------------------------------------------------------------
-- Part 3. Quieter schedules. Same job names; unschedule-if-exists then schedule, as every earlier migration does.
-- Owner-only (no API role can run it). Re-runnable: running it again gives the same schedules.
create or replace function public.nxq_apply_quiet_dispatch_schedules()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  plan record;
  applied jsonb := '[]'::jsonb;
begin
  for plan in
    select * from (values
      (1, 'nxq-internal-maintenance-dispatch-every-minute', '1,6,11,16,21,26,31,36,41,46,51,56 * * * *', 'select public.dispatch_internal_website_maintenance();'),
      (2, 'nxq-domain-reconcile-dispatch-every-minute', '1,6,11,16,21,26,31,36,41,46,51,56 * * * *', 'select public.dispatch_domain_reconciliation();'),
      (3, 'nxq-business-seo-artifacts-every-minute', '2,7,12,17,22,27,32,37,42,47,52,57 * * * *', 'select public.dispatch_business_seo_artifacts();'),
      (4, 'nxq-process-data-subject-requests', '3,8,13,18,23,28,33,38,43,48,53,58 * * * *', 'select public.dispatch_privacy_request_processor();'),
      (5, 'nxq-extended-launch-readiness-every-five-minutes', '2 * * * *', 'select public.evaluate_extended_launch_readiness();'),
      (6, 'nxq-strict-ten-run-readiness-every-five-minutes', '44 * * * *', 'select public.evaluate_strict_ten_run_readiness();'),
      (7, 'nxq-staging-readiness-evidence-every-five-minutes', '7 * * * *', 'select public.evaluate_staging_readiness_evidence();')
    ) as p(ord, job_name, job_schedule, job_command)
    order by ord
  loop
    if exists (select 1 from cron.job where jobname = plan.job_name) then
      perform cron.unschedule(plan.job_name);
    end if;
    perform cron.schedule(plan.job_name, plan.job_schedule, plan.job_command);
    applied := applied || jsonb_build_object('job', plan.job_name, 'schedule', plan.job_schedule);
  end loop;
  return jsonb_build_object('ok', true, 'applied', applied);
end;
$$;
revoke all on function public.nxq_apply_quiet_dispatch_schedules() from public, anon, authenticated, service_role;
comment on function public.nxq_apply_quiet_dispatch_schedules() is
  'Owner-only. Sets the quieter schedules of migration 322 (same job names). Re-runnable.';

do $$
begin
  perform public.nxq_apply_quiet_dispatch_schedules();
end;
$$;

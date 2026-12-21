-- 320: promoted from draft 34 on 2026-12-21 (owner chose Option A for D1 in chat). NOT applied until the guarded staging run. Cuts database disk reads and stops four operational history tables from growing without end.
-- Owner chose Option A for decision D1 in chat. Two parts, one migration:
--
-- 1. An index for the every-2-minutes dispatch network watchdog (public.monitor_internal_edge_dispatch_network(), migration 210).
--    It looks for the newest launch-critical dispatch row in automation_audit_log (four event types, newest first, LIMIT 1).
--    automation_audit_log had only its primary key, so every run read the whole table. The new index is PARTIAL: it holds only
--    the four event types that query asks for, in the exact order it sorts (created_at desc, id desc), so the query reads the
--    newest rows first and stops at the first usable one. The watchdog function itself is NOT changed.
--
-- 2. A daily retention job (pg_cron 'nxq-ops-history-retention', 10:23 UTC) that deletes ONLY rows no function reads any more,
--    at most max_rows_per_table rows per table per run (default 50000), so a run never makes a large burst of disk writes.
--    The rules (every reader of these tables in supabase/migrations and supabase/functions was checked first):
--    * automation_audit_log: only nine high-volume dispatch/claim/evaluation event types, older than 30 days, never rows
--      written by the owner (the QA lifecycle check reads owner rows), and never the newest row of each of those types.
--      The only SQL reader of those types is the watchdog above, which wants the newest row.
--    * website_maintenance_tasks: only COMPLETED uptime checks of QA-only (disposable test) clients, older than 30 days,
--      never a task an alert points at, and never one of the newest 8 tasks of its project (the client health page shows 8).
--      Real clients' tasks are never touched: their care-task count and the monthly report read them.
--    * nxq_provider_health_events: only 'healthy' rows older than 30 days, never the newest healthy row of a connection.
--      Nothing in the database reads this table; problem rows (error, timeout, unauthorized, ...) are kept.
--    * nxq_platform_cost_reservations: only QA rows (keys starting 'qa:' and marked qa_only), older than 30 days AND from an
--      earlier calendar month, so the current month's platform cost total (which the reserve function sums) never changes.
--      Real cost rows are never touched.
--    Each run writes one 'ops_history_retention_completed' row to automation_audit_log with the counts (that type is kept).
--
-- Lock note: the index is built inside the migration transaction (no CONCURRENTLY), so writes to automation_audit_log wait
-- while it builds; reads continue. On staging-sized data (about 700k rows, about 120 MB of table) expect a few seconds.
-- Deleted rows free space INSIDE the tables for new rows (autovacuum); the files do not shrink on disk by themselves.

create index if not exists automation_audit_log_dispatch_recent_idx
  on public.automation_audit_log (created_at desc, id desc)
  where event_type in (
    'project_infrastructure_dispatch_requested',
    'build_plan_dispatch_requested',
    'business_website_dispatch_requested',
    'business_production_dispatch_requested'
  );

comment on index public.automation_audit_log_dispatch_recent_idx is
  'Serves monitor_internal_edge_dispatch_network(): the newest launch-critical dispatch row, newest first. Keep the event type list identical to that function.';

create or replace function public.nxq_prune_ops_history(max_rows_per_table integer default 50000, as_of timestamptz default now())
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  noisy_audit_types constant text[] := array[
    'website_maintenance_dispatch_requested',
    'build_plan_dispatch_requested',
    'website_maintenance_task_claimed',
    'website_maintenance_task_completed',
    'onboarding_evaluated',
    'business_production_dispatch_requested',
    'provider_health_dispatch_requested',
    'business_website_dispatch_requested',
    'project_infrastructure_dispatch_requested'
  ];
  cutoff timestamptz;
  month_start timestamptz;
  keep_ids uuid[];
  deleted_audit integer := 0;
  deleted_tasks integer := 0;
  deleted_health integer := 0;
  deleted_cost integer := 0;
  summary jsonb;
begin
  if max_rows_per_table is null or max_rows_per_table < 1 or max_rows_per_table > 100000 then
    raise exception 'Batch size must be a whole number from 1 to 100000.';
  end if;
  if as_of is null or as_of > now() then
    raise exception 'The as-of time must be now or in the past.';
  end if;
  if not pg_try_advisory_xact_lock(hashtext('nxq-ops-history-retention')) then
    return jsonb_build_object('ok', true, 'skipped', 'Another retention run is still working.');
  end if;

  cutoff := as_of - interval '30 days';
  month_start := date_trunc('month', as_of);

  -- 1. automation_audit_log: noisy machine events only; keep the newest row of each type and every owner-written row.
  select coalesce(array_agg(newest.id), '{}'::uuid[]) into keep_ids
  from (
    select distinct on (a.event_type) a.id
    from public.automation_audit_log a
    where a.event_type = any(noisy_audit_types)
    order by a.event_type, a.created_at desc, a.id desc
  ) newest;

  delete from public.automation_audit_log a
  where a.id in (
    select x.id
    from public.automation_audit_log x
    where x.event_type = any(noisy_audit_types)
      and x.created_at < cutoff
      and x.actor_type is distinct from 'owner'
      and x.id <> all(keep_ids)
    limit max_rows_per_table
  );
  get diagnostics deleted_audit = row_count;

  -- 2. website_maintenance_tasks: completed uptime checks of QA-only clients; keep alert-linked tasks and each project's newest 8.
  select coalesce(array_agg(ranked.id), '{}'::uuid[]) into keep_ids
  from (
    select y.id,
      row_number() over (partition by y.project_id order by coalesce(y.completed_at, y.updated_at, y.created_at) desc, y.id desc) as position
    from public.website_maintenance_tasks y
    where y.client_id in (select c.id from public.clients c where c.qa_only)
  ) ranked
  where ranked.position <= 8;

  delete from public.website_maintenance_tasks t
  where t.id in (
    select x.id
    from public.website_maintenance_tasks x
    join public.clients c on c.id = x.client_id and c.qa_only
    where x.task_type = 'uptime_check'
      and x.status = 'completed'
      and x.created_at < cutoff
      and x.id <> all(keep_ids)
      and not exists (select 1 from public.website_maintenance_alerts al where al.maintenance_task_id = x.id)
    limit max_rows_per_table
  );
  get diagnostics deleted_tasks = row_count;

  -- 3. nxq_provider_health_events: healthy rows only; keep the newest healthy row of every connection.
  select coalesce(array_agg(newest.id), '{}'::uuid[]) into keep_ids
  from (
    select distinct on (e.provider_connection_id) e.id
    from public.nxq_provider_health_events e
    where e.status = 'healthy'
    order by e.provider_connection_id, e.created_at desc, e.id desc
  ) newest;

  delete from public.nxq_provider_health_events e
  where e.id in (
    select x.id
    from public.nxq_provider_health_events x
    where x.status = 'healthy'
      and x.created_at < cutoff
      and x.id <> all(keep_ids)
    limit max_rows_per_table
  );
  get diagnostics deleted_health = row_count;

  -- 4. nxq_platform_cost_reservations: QA rows from earlier calendar months only; real cost rows are never touched.
  delete from public.nxq_platform_cost_reservations r
  where r.id in (
    select x.id
    from public.nxq_platform_cost_reservations x
    where x.operation_key like 'qa:%'
      and x.idempotency_key like 'qa:%'
      and x.metadata ->> 'qa_only' = 'true'
      and x.occurred_at < cutoff
      and x.occurred_at < month_start
    limit max_rows_per_table
  );
  get diagnostics deleted_cost = row_count;

  summary := jsonb_build_object(
    'ok', true,
    'as_of', as_of,
    'cutoff', cutoff,
    'batch_limit', max_rows_per_table,
    'deleted', jsonb_build_object(
      'automation_audit_log', deleted_audit,
      'website_maintenance_tasks', deleted_tasks,
      'nxq_provider_health_events', deleted_health,
      'nxq_platform_cost_reservations', deleted_cost
    ),
    'more_may_remain', greatest(deleted_audit, deleted_tasks, deleted_health, deleted_cost) >= max_rows_per_table
  );

  insert into public.automation_audit_log (event_type, actor_type, details)
  values ('ops_history_retention_completed', 'backend', summary);

  return summary;
end;
$$;

revoke all on function public.nxq_prune_ops_history(integer, timestamptz) from public, anon, authenticated, service_role;

comment on function public.nxq_prune_ops_history(integer, timestamptz) is
  'Daily retention for operational history (migration 320): deletes at most max_rows_per_table old, unread rows per table from automation_audit_log (nine noisy machine event types), website_maintenance_tasks (QA-only completed uptime checks), nxq_provider_health_events (healthy rows) and nxq_platform_cost_reservations (QA rows of earlier months). Run by pg_cron only.';

do $$
begin
  if exists (select 1 from cron.job where jobname = 'nxq-ops-history-retention') then
    perform cron.unschedule('nxq-ops-history-retention');
  end if;
end;
$$;

select cron.schedule(
  'nxq-ops-history-retention',
  '23 10 * * *',
  $$select public.nxq_prune_ops_history();$$
);

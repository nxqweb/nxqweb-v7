-- 345 (promoted from draft 67, owner yes; NOT applied until the guarded staging run). How often a client's search setup is checked, per plan (owner chose "three honest steps", 2026-12-25):
--   Starter about once a month (as today), Growth and Intelligence every week, Enterprise every day. Any other or missing plan: once a month.
-- One new helper and ONE replaced function. No table changes, no new rows, no deletes.
-- public.queue_due_website_maintenance() below is the exact live definition (migration 260) with two changes, both about the search check only:
--   1. before the loop it takes over the plan's interval, and brings the next check forward after a move to a bigger plan;
--   2. the key of a planned check names the DAY. It named the month, so a second check in the same month was silently dropped.
-- The checks run in run-website-maintenance and cost no AI and no paid service. Undo: run the function of migration 260 again and drop the helper.

create or replace function public.nxq_seo_check_hours(client_uuid uuid)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select case coalesce((
      select tier.tier_key from public.clients client join public.product_family_tiers tier on tier.id = client.product_tier_id where client.id = client_uuid
    ), 'starter')
    when 'growth' then 168
    when 'intelligence' then 168
    when 'enterprise' then 24
    else 720
  end;
$$;
revoke all on function public.nxq_seo_check_hours(uuid) from public, anon, authenticated;
grant execute on function public.nxq_seo_check_hours(uuid) to service_role;

create or replace function public.queue_due_website_maintenance()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  plan_row public.website_maintenance_plans%rowtype;
  queued_count integer := 0;
  blocked_count integer := 0;
  due_key text;
  task_id uuid;
begin
  -- How often the search setup is read follows the plan. After a move to a bigger plan the next check comes forward; after a move down the one already planned stays.
  update public.website_maintenance_plans mp
  set seo_check_interval_hours = public.nxq_seo_check_hours(mp.client_id),
      next_seo_check_at = least(mp.next_seo_check_at, now() + make_interval(hours => public.nxq_seo_check_hours(mp.client_id)))
  where mp.status = 'active' and mp.seo_check_interval_hours is distinct from public.nxq_seo_check_hours(mp.client_id);

  for plan_row in
    select mp.*
    from public.website_maintenance_plans mp
    left join public.client_automation_controls controls on controls.client_id = mp.client_id
    where mp.status = 'active'
      and coalesce(controls.automation_enabled, true)
      and not coalesce(controls.automation_paused, false)
  loop
    if plan_row.uptime_enabled and plan_row.next_uptime_check_at <= now() then
      due_key := 'maintenance:' || plan_row.id::text || ':uptime:' || to_char(plan_row.next_uptime_check_at, 'YYYYMMDDHH24MI');
      insert into public.website_maintenance_tasks (
        maintenance_plan_id, client_id, project_id, task_type, status,
        requires_external_worker, provider_connected, priority, scheduled_for,
        idempotency_key, input, last_error
      ) values (
        plan_row.id, plan_row.client_id, plan_row.project_id, 'uptime_check', 'blocked',
        true, false, 10, plan_row.next_uptime_check_at,
        due_key, jsonb_build_object('url', plan_row.monitored_url),
        'Waiting for uptime-monitor provider connection.'
      ) on conflict (idempotency_key) do nothing returning id into task_id;
      if task_id is not null then blocked_count := blocked_count + 1; end if;
      update public.website_maintenance_plans
      set next_uptime_check_at = now() + make_interval(mins => uptime_interval_minutes)
      where id = plan_row.id;
      task_id := null;
    end if;

    if plan_row.ssl_enabled and plan_row.next_ssl_check_at <= now() then
      due_key := 'maintenance:' || plan_row.id::text || ':ssl:' || to_char(plan_row.next_ssl_check_at, 'YYYYMMDDHH24');
      insert into public.website_maintenance_tasks (
        maintenance_plan_id, client_id, project_id, task_type, status,
        requires_external_worker, provider_connected, priority, scheduled_for,
        idempotency_key, input, last_error
      ) values (
        plan_row.id, plan_row.client_id, plan_row.project_id, 'ssl_check', 'blocked',
        true, false, 20, plan_row.next_ssl_check_at,
        due_key, jsonb_build_object('url', plan_row.monitored_url),
        'Waiting for SSL-monitor provider connection.'
      ) on conflict (idempotency_key) do nothing returning id into task_id;
      if task_id is not null then blocked_count := blocked_count + 1; end if;
      update public.website_maintenance_plans
      set next_ssl_check_at = now() + make_interval(hours => ssl_interval_hours)
      where id = plan_row.id;
      task_id := null;
    end if;

    if plan_row.form_test_enabled and plan_row.next_form_test_at <= now() then
      due_key := 'maintenance:' || plan_row.id::text || ':form:' || to_char(plan_row.next_form_test_at, 'YYYYMMDDHH24');
      insert into public.website_maintenance_tasks (
        maintenance_plan_id, client_id, project_id, task_type, status,
        requires_external_worker, provider_connected, priority, scheduled_for,
        idempotency_key, input, last_error
      ) values (
        plan_row.id, plan_row.client_id, plan_row.project_id, 'form_test', 'blocked',
        true, false, 30, plan_row.next_form_test_at,
        due_key, jsonb_build_object('url', plan_row.monitored_url, 'submit_real_form', false),
        'Waiting for form-test worker connection.'
      ) on conflict (idempotency_key) do nothing returning id into task_id;
      if task_id is not null then blocked_count := blocked_count + 1; end if;
      update public.website_maintenance_plans
      set next_form_test_at = now() + make_interval(hours => form_test_interval_hours)
      where id = plan_row.id;
      task_id := null;
    end if;

    if plan_row.broken_link_enabled and plan_row.next_broken_link_check_at <= now() then
      due_key := 'maintenance:' || plan_row.id::text || ':links:' || to_char(plan_row.next_broken_link_check_at, 'IYYYIW');
      insert into public.website_maintenance_tasks (
        maintenance_plan_id, client_id, project_id, task_type, status,
        requires_external_worker, provider_connected, priority, scheduled_for,
        idempotency_key, input, last_error
      ) values (
        plan_row.id, plan_row.client_id, plan_row.project_id, 'broken_link_scan', 'blocked',
        true, false, 40, plan_row.next_broken_link_check_at,
        due_key, jsonb_build_object('url', plan_row.monitored_url),
        'Waiting for broken-link worker connection.'
      ) on conflict (idempotency_key) do nothing returning id into task_id;
      if task_id is not null then blocked_count := blocked_count + 1; end if;
      update public.website_maintenance_plans
      set next_broken_link_check_at = now() + make_interval(hours => broken_link_interval_hours)
      where id = plan_row.id;
      task_id := null;
    end if;

    if plan_row.security_scan_enabled and plan_row.next_security_scan_at <= now() then
      due_key := 'maintenance:' || plan_row.id::text || ':security:' || to_char(plan_row.next_security_scan_at, 'YYYYMMDDHH24');
      insert into public.website_maintenance_tasks (
        maintenance_plan_id, client_id, project_id, task_type, status,
        requires_external_worker, provider_connected, priority, scheduled_for,
        idempotency_key, input, last_error
      ) values (
        plan_row.id, plan_row.client_id, plan_row.project_id, 'security_scan', 'blocked',
        true, false, 15, plan_row.next_security_scan_at,
        due_key, jsonb_build_object('url', plan_row.monitored_url, 'non_destructive', true),
        'Waiting for security-scan provider connection.'
      ) on conflict (idempotency_key) do nothing returning id into task_id;
      if task_id is not null then blocked_count := blocked_count + 1; end if;
      update public.website_maintenance_plans
      set next_security_scan_at = now() + make_interval(hours => security_scan_interval_hours)
      where id = plan_row.id;
      task_id := null;
    end if;

    if plan_row.seo_check_enabled and plan_row.next_seo_check_at <= now() then
      due_key := 'maintenance:' || plan_row.id::text || ':seo:' || to_char(plan_row.next_seo_check_at, 'YYYYMMDD');
      insert into public.website_maintenance_tasks (
        maintenance_plan_id, client_id, project_id, task_type, status,
        requires_external_worker, provider_connected, priority, scheduled_for,
        idempotency_key, input, last_error
      ) values (
        plan_row.id, plan_row.client_id, plan_row.project_id, 'seo_check', 'blocked',
        true, false, 60, plan_row.next_seo_check_at,
        due_key, jsonb_build_object('url', plan_row.monitored_url),
        'Waiting for SEO-check worker connection.'
      ) on conflict (idempotency_key) do nothing returning id into task_id;
      if task_id is not null then blocked_count := blocked_count + 1; end if;
      update public.website_maintenance_plans
      set next_seo_check_at = now() + make_interval(hours => seo_check_interval_hours)
      where id = plan_row.id;
      task_id := null;
    end if;

    if plan_row.backup_check_enabled and plan_row.next_backup_check_at <= now() then
      due_key := 'maintenance:' || plan_row.id::text || ':backup:' || to_char(plan_row.next_backup_check_at, 'YYYYMMDD');
      insert into public.website_maintenance_tasks (
        maintenance_plan_id, client_id, project_id, task_type, status,
        requires_external_worker, provider_connected, priority, scheduled_for,
        idempotency_key, input, last_error
      ) values (
        plan_row.id, plan_row.client_id, plan_row.project_id, 'backup_check', 'blocked',
        true, false, 35, plan_row.next_backup_check_at,
        due_key, jsonb_build_object('project_id', plan_row.project_id),
        'Waiting for backup-verification worker connection.'
      ) on conflict (idempotency_key) do nothing returning id into task_id;
      if task_id is not null then blocked_count := blocked_count + 1; end if;
      update public.website_maintenance_plans
      set next_backup_check_at = now() + make_interval(hours => backup_check_interval_hours)
      where id = plan_row.id;
      task_id := null;
    end if;

    if plan_row.monthly_report_enabled and plan_row.next_monthly_report_at <= now() then
      insert into public.website_monthly_reports (
        maintenance_plan_id, client_id, project_id, report_month, status
      ) values (
        plan_row.id, plan_row.client_id, plan_row.project_id,
        (date_trunc('month', now()) - interval '1 month')::date, 'draft'
      ) on conflict (project_id, report_month) do nothing;

      due_key := 'maintenance:' || plan_row.id::text || ':monthly-report:' || to_char(now(), 'YYYYMM');
      insert into public.website_maintenance_tasks (
        maintenance_plan_id, client_id, project_id, task_type, status,
        requires_external_worker, provider_connected, priority, scheduled_for,
        idempotency_key, input, last_error
      ) values (
        plan_row.id, plan_row.client_id, plan_row.project_id, 'monthly_report', 'blocked',
        true, false, 80, plan_row.next_monthly_report_at,
        due_key, jsonb_build_object('report_month', (date_trunc('month', now()) - interval '1 month')::date),
        'Waiting for reporting/AI-summary worker connection.'
      ) on conflict (idempotency_key) do nothing returning id into task_id;
      if task_id is not null then blocked_count := blocked_count + 1; end if;
      update public.website_maintenance_plans
      set next_monthly_report_at = date_trunc('month', now()) + interval '1 month'
      where id = plan_row.id;
      task_id := null;
    end if;
  end loop;

  queued_count := 0;
  return jsonb_build_object(
    'ok', true,
    'queued', queued_count,
    'blocked_waiting_for_providers', blocked_count,
    'ran_at', now()
  );
end;
$function$;


revoke all on function public.queue_due_website_maintenance() from public, anon, authenticated;
grant execute on function public.queue_due_website_maintenance() to service_role;

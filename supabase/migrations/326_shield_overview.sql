-- 326 (Shield tab overview): promoted from draft 40 on 2026-12-22 (owner chose Option A on the decision card). NOT applied until the guarded staging run. Needs migration 323 (applied).
-- The read behind the client portal's Shield tab: what was stopped on this client's forms and what the website checks found, last 30 days.
--
-- One function, own client only, read only. It returns counts, times and plain status words: no visitor hash, no address, no message text, no
-- internal error text. Sources, all already kept for other reasons:
--   * business_lead_intake_attempts (the contact form on the website) and nxq_shield_activity (booking, orders, store requests; migration 323);
--   * website_maintenance_tasks (hourly uptime, daily lock, security and backup checks), project_restore_points, client_domains, alerts.
-- Honesty rules: a check that never ran is null, never "fine". A check that failed and then passed on its automatic retry counts as passed and is
-- also counted in `recovered`, so a hiccup is not hidden.
-- One index is added, because the contact form's attempts could only be looked up by form.

create index if not exists business_lead_intake_attempts_client_idx on public.business_lead_intake_attempts (client_id, created_at desc);

create or replace function public.get_my_shield()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  me uuid;
  project_uuid uuid;
  since timestamptz := now() - interval '30 days';
  stopped jsonb;
  totals jsonb;
  uptime jsonb;
  latest jsonb;
begin
  select c.id into me from public.clients c where c.auth_user_id = auth.uid() order by c.created_at desc limit 1;
  if me is null then raise exception 'Client account not found.'; end if;
  select p.id into project_uuid from public.projects p where p.client_id = me order by p.created_at desc limit 1;

  with activity as (
    select date_trunc('hour', a.created_at) as hour_start, 'contact'::text as form, a.request_fingerprint_hash as who, count(*)::integer as tries,
           min(a.created_at) as first_at, max(a.created_at) as last_at,
           case a.outcome when 'accepted' then 'passed' when 'spam' then 'trap' when 'rate_limited' then 'too_many' else 'failed_check' end as outcome
    from public.business_lead_intake_attempts a
    where a.client_id = me and a.created_at >= since
    group by 1, 3, 7
    union all
    select s.hour_start, s.form_kind, s.visitor_hash, s.tries, s.first_at, s.last_at, s.outcome
    from public.nxq_shield_activity s
    where s.client_id = me and s.hour_start >= since
  )
  select
    (select coalesce(jsonb_agg(jsonb_build_object('form', x.form, 'reason', x.outcome, 'tries', x.tries, 'first_at', x.first_at, 'last_at', x.last_at) order by x.last_at desc), '[]'::jsonb)
     from (select * from activity where outcome <> 'passed' order by last_at desc limit 25) x),
    jsonb_build_object(
      'passed', (select coalesce(sum(tries), 0) from activity where outcome = 'passed'),
      'trap', (select coalesce(sum(tries), 0) from activity where outcome = 'trap'),
      'too_many', (select coalesce(sum(tries), 0) from activity where outcome = 'too_many'),
      'failed_check', (select coalesce(sum(tries), 0) from activity where outcome = 'failed_check'))
  into stopped, totals;

  if project_uuid is not null then
    select jsonb_build_object(
        'passed', count(*) filter (where t.status = 'completed'),
        'recovered', count(*) filter (where t.status = 'completed' and t.attempts > 1),
        'failed', count(*) filter (where t.status in ('failed', 'blocked')))
      into uptime
      from public.website_maintenance_tasks t
      where t.project_id = project_uuid and t.task_type = 'uptime_check' and t.created_at >= since;

    -- the newest finished try of each kind of check
    select coalesce(jsonb_object_agg(q.task_type, jsonb_build_object('ok', q.ok, 'at', q.at) || q.extra), '{}'::jsonb)
      into latest
      from (
        select distinct on (t.task_type) t.task_type,
               t.status = 'completed' and coalesce((t.result ->> 'healthy')::boolean, true) as ok,
               coalesce(t.completed_at, t.updated_at) as at,
               case when t.task_type = 'security_scan' and jsonb_typeof(t.result -> 'security_headers') = 'object'
                    then jsonb_build_object('headers', t.result -> 'security_headers') else '{}'::jsonb end as extra
        from public.website_maintenance_tasks t
        where t.project_id = project_uuid and t.created_at >= since and t.status in ('completed', 'failed', 'blocked')
          and t.task_type in ('uptime_check', 'ssl_check', 'security_scan', 'backup_check', 'form_test')
        order by t.task_type, coalesce(t.completed_at, t.updated_at) desc
      ) q;
  end if;

  return jsonb_build_object(
    'since', since,
    'url', (select w.monitored_url from public.website_maintenance_plans w where w.project_id = project_uuid limit 1),
    'watching', coalesce((select w.status = 'active' from public.website_maintenance_plans w where w.project_id = project_uuid limit 1), false),
    'stopped', stopped,
    'totals', totals,
    'uptime', uptime,
    'latest', coalesce(latest, '{}'::jsonb),
    'open_alerts', (select count(*) from public.website_maintenance_alerts a where a.project_id = project_uuid and a.status in ('open', 'acknowledged')),
    'fixed', (select count(*) from public.website_maintenance_alerts a where a.project_id = project_uuid and a.resolved_at >= since),
    'restore_points', (select jsonb_build_object('count', count(*), 'latest_at', max(r.created_at)) from public.project_restore_points r
                       where r.project_id = project_uuid and r.status = 'verified' and (r.expires_at is null or r.expires_at > now())),
    'domain', (select jsonb_build_object('name', d.domain_name, 'automation_state', d.automation_state, 'ssl_status', d.ssl_status, 'checked_at', d.last_checked_at)
               from public.client_domains d where d.client_id = me order by d.created_at desc limit 1)
  );
end;
$$;

revoke all on function public.get_my_shield() from public, anon;
grant execute on function public.get_my_shield() to authenticated;

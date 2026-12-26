-- 343 (promoted from draft 57, owner yes; NOT applied until the guarded staging run). the company's own website is watched like a client's, as one free house account. Owner decision 2026-12-25 (UTC), Option A: watch the site as it is.
-- NOT a real migration: promote only with the owner's yes, as the next free number.
-- Test: 343_house_site.test.sql (same folder). Screen: src/components/OwnerHouseSite.tsx on /owner/client-lifecycle, which hides itself while this is missing.
--
-- WHY its own label: 'complimentary' (migration 280) already keeps a free account out of the revenue, but the account still counts as a client.
-- WHAT IT ADDS
--  * clients.house_account, true for at most one account. It has no login and is created by the owner's button, never by a signup.
--  * a gate on automation_jobs: no job that plans, builds, changes or publishes a website can be created for it, so nothing can write over the site's own code.
--    Skipped quietly (the enqueue function already treats "no new job" as normal), so a scheduled run over all clients is never stopped by it.
--  * owner_watch_house_site(...): starts watching, or changes the address. Owner only.
--  * owner_house_site_overview(): what the checks found. Owner only.
--  * owner_portal_summary() leaves the account out of total, active and pipeline clients. Same shape, same grants as migration 329.
-- The account is 'active', never 'approved': approval is what starts onboarding, the first month and builds. It keeps its plan's normal price on paper, because the
-- health checks refuse a client whose price is zero; 'complimentary' keeps that price out of every total and nothing is ever charged.
-- Rollback: set the plan of this account to 'paused'; the column and functions can stay.

alter table public.clients add column if not exists house_account boolean not null default false;
comment on column public.clients.house_account is 'The company''s own website, watched like a client''s. Not a customer: left out of client counts, never billed, never built by the website builder.';
create unique index if not exists clients_one_house_account_idx on public.clients (house_account) where house_account;
alter table public.clients drop constraint if exists clients_house_account_is_plain;
alter table public.clients add constraint clients_house_account_is_plain check (not house_account or (auth_user_id is null and not qa_only and status::text <> 'approved'));

create or replace function public.nxq_no_website_jobs_for_house_account()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if exists (select 1 from public.clients c where c.id = new.client_id and c.house_account) then
    return null;
  end if;
  return new;
end;
$$;
revoke all on function public.nxq_no_website_jobs_for_house_account() from public, anon, authenticated, service_role;
drop trigger if exists nxq_no_website_jobs_for_house_account on public.automation_jobs;
create trigger nxq_no_website_jobs_for_house_account before insert on public.automation_jobs
  for each row execute function public.nxq_no_website_jobs_for_house_account();

create or replace function public.owner_watch_house_site(
  site_url text,
  source_repository text,
  source_branch text,
  live_commit text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  url_value text := lower(regexp_replace(btrim(coalesce(site_url, '')), '/+$', ''));
  repository_value text := btrim(coalesce(source_repository, ''));
  branch_value text := btrim(coalesce(source_branch, ''));
  commit_value text := lower(btrim(coalesce(live_commit, '')));
  account_id uuid;
  site_id uuid;
begin
  if not exists (select 1 from public.owner_users where auth_user_id = auth.uid()) then
    raise exception 'Owner access required.';
  end if;
  if length(url_value) > 200 or url_value !~ '^https://([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$' then
    raise exception 'The address must look like https://example.com, with nothing after it.';
  end if;
  if repository_value !~ '^[A-Za-z0-9][A-Za-z0-9-]{0,38}/[A-Za-z0-9._-]{1,100}$' then raise exception 'The code repository must look like name/repository.'; end if;
  if length(branch_value) > 200 or branch_value !~ '^[A-Za-z0-9][A-Za-z0-9._/-]*$' or branch_value like '%..%' then raise exception 'That branch name is not valid.'; end if;
  if commit_value !~ '^[0-9a-f]{40}$' then raise exception 'The published version is not known yet. Publish the site once, then try again.'; end if;

  -- Two taps at once must not make two accounts.
  perform pg_advisory_xact_lock(hashtext('nxq-house-site'));
  if exists (
    select 1 from public.project_deployment_configs d join public.clients c on c.id = d.client_id
    where not c.house_account and (lower(d.github_owner || '/' || d.github_repo) = lower(repository_value) or lower(regexp_replace(coalesce(d.production_url, ''), '/+$', '')) = url_value)
  ) then
    raise exception 'That address or code already belongs to a client website.';
  end if;

  select c.id into account_id from public.clients c where c.house_account;
  if account_id is null then
    insert into public.clients (business_name, business_type, status, house_account, billing_status, billing_provider, monthly_price, product_family_id, product_tier_id)
    select public.brand_company_name(), 'Website company', 'active', true, 'active', 'complimentary', t.monthly_price, f.id, t.id
    from public.product_families f join public.product_family_tiers t on t.product_family_id = f.id
    where f.slug = 'business' and t.tier_key = 'starter'
    returning id into account_id;
    if account_id is null then raise exception 'The Starter plan was not found.'; end if;
    -- Every new account tells the owner about a signup (draft 55). This one is the owner's own button.
    delete from public.notification_deliveries where client_id = account_id;
  end if;

  select p.id into site_id from public.projects p where p.client_id = account_id order by p.created_at limit 1;
  if site_id is null then
    insert into public.projects (client_id, project_name, stage, product_family_id, product_tier_id)
    select c.id, c.business_name || ' website', 'live', c.product_family_id, c.product_tier_id from public.clients c where c.id = account_id
    returning id into site_id;
  end if;

  insert into public.project_deployment_configs as d (project_id, client_id, github_owner, github_repo, production_branch, production_url, last_deployed_commit, last_deployment_status, auto_publish_locked)
  values (site_id, account_id, split_part(repository_value, '/', 1), split_part(repository_value, '/', 2), branch_value, url_value, commit_value, 'published', true)
  on conflict (project_id) do update set github_owner = excluded.github_owner, github_repo = excluded.github_repo, production_branch = excluded.production_branch,
    production_url = excluded.production_url, last_deployed_commit = excluded.last_deployed_commit, last_deployment_status = 'published', auto_publish_locked = true;

  perform public.bootstrap_live_website_maintenance();
  update public.website_maintenance_plans set monitored_url = url_value, status = 'active', updated_at = now() where project_id = site_id;
  update public.website_security_profiles set monitored_url = url_value, monitoring_status = 'active', updated_at = now() where project_id = site_id;
  if not exists (select 1 from public.website_maintenance_plans where project_id = site_id and status = 'active') then
    raise exception 'The checks could not be started. Automation may be paused.';
  end if;

  insert into public.automation_audit_log (client_id, project_id, event_type, actor_type, details)
  values (account_id, site_id, 'owner_house_site_watched', 'owner', jsonb_build_object('url', url_value, 'owner_auth_user_id', auth.uid()));
  return jsonb_build_object('success', true, 'url', url_value, 'message', 'Watching ' || url_value || '. The first results show up within about an hour.');
end;
$$;

create or replace function public.owner_house_site_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  site_id uuid;
begin
  if not exists (select 1 from public.owner_users where auth_user_id = auth.uid()) then
    raise exception 'Owner access required.';
  end if;
  select p.id into site_id from public.projects p join public.clients c on c.id = p.client_id where c.house_account order by p.created_at limit 1;
  if site_id is null then return jsonb_build_object('watching', false); end if;
  return jsonb_build_object(
    'watching', coalesce((select m.status = 'active' from public.website_maintenance_plans m where m.project_id = site_id), false),
    'url', (select m.monitored_url from public.website_maintenance_plans m where m.project_id = site_id),
    'checks', coalesce((select jsonb_agg(jsonb_build_object('type', q.task_type, 'ok', q.ok, 'at', q.at) order by q.task_type) from (
        select distinct on (t.task_type) t.task_type, t.status = 'completed' and coalesce((t.result ->> 'healthy')::boolean, true) as ok, coalesce(t.completed_at, t.updated_at) as at
        from public.website_maintenance_tasks t
        where t.project_id = site_id and t.status in ('completed', 'failed', 'blocked') and t.attempts > 0 and t.task_type <> 'monthly_report' and t.created_at >= now() - interval '40 days'
        order by t.task_type, coalesce(t.completed_at, t.updated_at) desc) q), '[]'::jsonb),
    'open_problems', (select count(*) from public.website_maintenance_alerts a where a.project_id = site_id and a.status in ('open', 'acknowledged')),
    'saved_versions', (select count(*) from public.project_restore_points r where r.project_id = site_id and r.status = 'verified' and (r.expires_at is null or r.expires_at > now())),
    'last_saved_at', (select max(r.created_at) from public.project_restore_points r where r.project_id = site_id and r.status = 'verified')
  );
end;
$$;

create or replace function public.owner_portal_summary()
returns table (
  total_clients bigint,
  active_clients bigint,
  active_monthly_revenue numeric,
  pipeline_clients bigint,
  pipeline_monthly_value numeric,
  unread_client_messages bigint,
  pending_approvals bigint
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not exists (
    select 1 from public.owner_users ou where ou.auth_user_id = auth.uid()
  ) then
    raise exception 'Owner access required.';
  end if;

  return query
  with pipeline as (
    select c.monthly_price, c.billing_provider
    from public.clients c
    where c.status::text not in ('archived', 'denied', 'dormant')
      and c.billing_status::text in ('not_configured', 'activation_pending')
      and c.cancelled_at is null
      and coalesce(c.qa_only, false) = false
      and not c.house_account
  )
  select
    (select count(*) from public.clients c where not c.house_account)::bigint,
    (select count(*) from public.clients c where c.billing_status::text = 'active' and not c.house_account)::bigint,
    coalesce((select sum(c.monthly_price) from public.clients c where c.billing_status::text = 'active' and coalesce(c.billing_provider, '') <> 'complimentary' and not c.house_account), 0)::numeric,
    (select count(*) from pipeline)::bigint,
    coalesce((select sum(p.monthly_price) from pipeline p where coalesce(p.billing_provider, '') <> 'complimentary'), 0)::numeric,
    (select count(*) from public.client_messages m where m.sender_type::text = 'client' and m.owner_seen_at is null)::bigint,
    (select count(*) from public.owner_approval_requests a where a.status::text = 'pending')::bigint;
end;
$$;

revoke all on function public.owner_watch_house_site(text, text, text, text) from public, anon, authenticated, service_role;
grant execute on function public.owner_watch_house_site(text, text, text, text) to authenticated;
revoke all on function public.owner_house_site_overview() from public, anon, authenticated, service_role;
grant execute on function public.owner_house_site_overview() to authenticated;
revoke all on function public.owner_portal_summary() from public, anon;
grant execute on function public.owner_portal_summary() to authenticated, service_role;
comment on function public.owner_watch_house_site(text, text, text, text) is 'Owner-only: starts watching the company''s own website, or changes its address. Charges nobody, builds nothing, publishes nothing.';
comment on function public.owner_house_site_overview() is 'Owner-only: the newest result of each check on the company''s own website, open problems and saved versions.';

-- 342 (promoted from draft 73, owner yes; NOT applied until the guarded staging run). Needs drafts 55 (nxq_account_notice) and 70 first. The emails need dispatch-notifications deployed. SWITCHED OFF until the owner turns it on.
-- A client's very first website went online the moment it passed its checks; the client saw it only afterwards. With the switch on:
--   1. The first build stops at client_review (a state the build lane always had) and the client is asked to look. Later updates of a live website never wait.
--   2. "Put it online" goes on with the exact version that was checked. "I want something changed" makes a normal change request; the new version is shown again, three rounds at most.
--   3. No answer within the owner's number of days puts it online by itself, with a reminder a day before, so a website never stays stuck. The owner can put it online at any time.
-- Nothing in the build and promotion functions changes, so every existing gate still counts.
do $$ begin
  if to_regprocedure('public.nxq_account_notice(uuid,text,text,text,text,interval)') is null then raise exception 'Apply draft 55 (client basics) first.'; end if;
  if to_regprocedure('public.owner_decide_change_request(uuid,text,text,jsonb)') is null then raise exception 'Apply draft 70 (change requests) first.'; end if;
end $$;

create table if not exists public.site_look_settings (
  only_row boolean primary key default true check (only_row),
  ask_first boolean not null default false,
  days integer not null default 3 check (days between 1 and 14),
  updated_at timestamptz not null default now()
);
insert into public.site_look_settings default values on conflict do nothing;
create table if not exists public.site_looks (
  run_id uuid primary key references public.website_automation_runs(id) on delete cascade,
  client_id uuid not null references public.clients(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  goes_online_at timestamptz not null,
  decision text check (decision in ('client_ok', 'owner_ok', 'time', 'changes', 'replaced')),
  change_request_id uuid references public.website_change_requests(id) on delete set null,
  reminded_at timestamptz,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists site_looks_client_idx on public.site_looks(client_id, created_at desc);
alter table public.site_look_settings enable row level security;
alter table public.site_looks enable row level security;
revoke all on public.site_look_settings, public.site_looks from public, anon, authenticated;
grant select, insert, update, delete on public.site_look_settings, public.site_looks to service_role;

create or replace function public.nxq_hold_first_website()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare settings public.site_look_settings%rowtype; earlier public.site_looks%rowtype;
begin
  select * into earlier from public.site_looks where run_id = new.id;
  if found then
    -- Released, or the build only repeats its last step while the client is still looking.
    if earlier.decision is null or earlier.decision = 'changes' then new.status := 'client_review'; end if;
    return new;
  end if;
  select * into settings from public.site_look_settings;
  if not coalesce(settings.ask_first, false) then return new; end if;
  if exists (select 1 from public.website_automation_runs r where r.project_id = new.project_id and r.status = 'published')
     or exists (select 1 from public.project_deployment_configs d where d.project_id = new.project_id and d.last_deployment_status = 'published')
     or not exists (select 1 from public.projects p left join public.product_families f on f.id = p.product_family_id
                     where p.id = new.project_id and coalesce(f.slug, 'business') = 'business' and coalesce(p.website_status::text, '') not in ('live', 'maintenance'))
     or not exists (select 1 from public.clients c where c.id = new.client_id and c.auth_user_id is not null and not c.qa_only) then return new; end if;
  insert into public.site_looks(run_id, client_id, project_id, goes_online_at) values (new.id, new.client_id, new.project_id, now() + make_interval(days => settings.days));
  new.status := 'client_review';
  perform public.nxq_account_notice(new.client_id, 'client', 'account_look_at_website', 'Your website is ready to look at',
    'Your new website is ready. Look at it in your portal, then put it online or tell us what to change. Without an answer it goes online in ' || settings.days || case when settings.days = 1 then ' day.' else ' days.' end, interval '10 minutes');
  return new;
end;
$$;
revoke all on function public.nxq_hold_first_website() from public, anon, authenticated, service_role;
drop trigger if exists nxq_hold_first_website on public.website_automation_runs;
create trigger nxq_hold_first_website before update of status on public.website_automation_runs
  for each row when (new.status = 'preview_ready' and old.status is distinct from 'preview_ready') execute function public.nxq_hold_first_website();

-- Puts a waiting website online: the run goes back to preview_ready, and the normal promotion takes it from there.
create or replace function public.nxq_release_website(target_run_id uuid, why text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare look public.site_looks%rowtype;
begin
  select * into look from public.site_looks where run_id = target_run_id and coalesce(decision, 'changes') = 'changes' for update;
  if not found or not exists (select 1 from public.website_automation_runs where id = target_run_id and status = 'client_review') then return false; end if;
  if not exists (select 1 from public.clients c where c.id = look.client_id and c.status::text in ('approved', 'active') and c.pipeline_stopped_at is null and c.cancelled_at is null) then return false; end if;
  -- The build writes the address and the exact version just after it reports ready. Without them there is nothing to put online yet.
  if not exists (select 1 from public.website_automation_steps s where s.run_id = target_run_id and s.step_key = 'client_review' and s.status = 'completed' and s.output->>'preview_url' like 'https://%') then return false; end if;
  update public.site_looks set decision = why, decided_at = now() where run_id = target_run_id;
  update public.website_automation_runs set status = 'preview_ready', updated_at = now() where id = target_run_id;
  insert into public.automation_audit_log(client_id, project_id, event_type, actor_type, details)
  values (look.client_id, look.project_id, 'first_website_released', case why when 'client_ok' then 'client' when 'owner_ok' then 'owner' else 'backend' end, jsonb_build_object('run_id', target_run_id, 'why', why));
  return true;
end;
$$;
revoke all on function public.nxq_release_website(uuid, text) from public, anon, authenticated, service_role;

create or replace function public.nxq_look_json(look public.site_looks)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object('run_id', look.run_id, 'state', case when look.decision = 'changes' then 'changes' else 'waiting' end, 'goes_online_at', look.goes_online_at,
    'preview_url', (select s.output->>'preview_url' from public.website_automation_steps s where s.run_id = look.run_id and s.step_key = 'client_review' and s.status = 'completed' and s.output->>'preview_url' like 'https://%' limit 1),
    'rounds_left', greatest(0, 3 - (select count(*) from public.site_looks l where l.project_id = look.project_id and l.change_request_id is not null)))
$$;
revoke all on function public.nxq_look_json(public.site_looks) from public, anon, authenticated, service_role;

create or replace function public.current_client_site_look()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select public.nxq_look_json(l) from public.site_looks l join public.website_automation_runs r on r.id = l.run_id and r.status = 'client_review'
   join public.clients c on c.id = l.client_id where c.auth_user_id = auth.uid() and coalesce(l.decision, 'changes') = 'changes' order by l.created_at desc limit 1
$$;

create or replace function public.decide_current_client_site_look(decision_value text, words text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare look public.site_looks%rowtype; clean text := btrim(coalesce(words, '')); change_id uuid;
begin
  select l.* into look from public.site_looks l join public.website_automation_runs r on r.id = l.run_id and r.status = 'client_review' join public.clients c on c.id = l.client_id
   where c.auth_user_id = auth.uid() and coalesce(l.decision, 'changes') = 'changes' order by l.created_at desc limit 1 for update of l;
  if not found then raise exception 'There is no website waiting for you.'; end if;
  if decision_value = 'ok' then
    if not public.nxq_release_website(look.run_id, 'client_ok') then raise exception 'Your website cannot go online right now. Try again in a few minutes, or write to us.'; end if;
  elsif decision_value = 'changes' then
    if look.decision = 'changes' then raise exception 'We are already working on your changes.'; end if;
    if length(clean) not between 5 and 4000 then raise exception 'Write what you want changed, in 5 to 4,000 characters.'; end if;
    if (public.nxq_look_json(look)->>'rounds_left')::integer = 0 then raise exception 'Put your website online first. You can ask for more changes right after.'; end if;
    change_id := public.submit_current_client_change_request(look.project_id, 'other', 'Changes before my website goes online', clean, 'high', '{"patch":{}}'::jsonb);
    update public.site_looks set decision = 'changes', decided_at = now(), change_request_id = change_id where run_id = look.run_id;
  else raise exception 'Choose to put it online or to ask for a change.'; end if;
  return coalesce(public.current_client_site_look(), jsonb_build_object('state', 'online_soon'));
end;
$$;

-- A change that is ready to be built replaces the version that waits. A "no" or "done by hand" gives the client the choice again.
create or replace function public.nxq_look_follows_changes()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare held uuid;
begin
  if new.status = 'queued' and new.automation_plan->>'atomic_change_applied' = 'true' and nullif(new.automation_plan->>'website_automation_run_id', '') is null then
    select r.id into held from public.website_automation_runs r join public.site_looks l on l.run_id = r.id where r.project_id = new.project_id and r.status = 'client_review' for update of r;
    if held is not null then
      -- What an earlier round asked for is part of the next version too, so it is finished together with it instead of being called failed.
      update public.website_change_requests set automation_plan = automation_plan - 'website_automation_run_id' || jsonb_build_object('goes_with_change', new.id), updated_at = now()
       where project_id = new.project_id and id <> new.id and automation_plan->>'website_automation_run_id' = held::text and status not in ('published', 'cancelled', 'failed');
      update public.site_looks set decision = 'replaced', decided_at = now() where run_id = held;
      update public.website_automation_runs set status = 'cancelled', completed_at = now(), updated_at = now() where id = held;
    end if;
  elsif new.status is distinct from old.status and new.status in ('published', 'cancelled') then
    if new.status = 'published' then
      update public.website_change_requests set status = 'published', completed_at = now(), updated_at = now() where project_id = new.project_id and automation_plan->>'goes_with_change' = new.id::text and status not in ('published', 'cancelled');
    else
      -- The later change was dropped, but what this one asked for is already in the plan: build it after all.
      update public.website_change_requests set status = 'queued', automation_plan = automation_plan - 'goes_with_change', updated_at = now() where project_id = new.project_id and automation_plan->>'goes_with_change' = new.id::text and status not in ('published', 'cancelled');
    end if;
    update public.site_looks set decision = null, decided_at = null, reminded_at = null, goes_online_at = greatest(goes_online_at, now() + interval '2 days') where change_request_id = new.id and decision = 'changes';
  end if;
  return null;
end;
$$;
revoke all on function public.nxq_look_follows_changes() from public, anon, authenticated, service_role;
drop trigger if exists nxq_look_follows_changes on public.website_change_requests;
create trigger nxq_look_follows_changes after update on public.website_change_requests for each row when (new.status in ('queued', 'published', 'cancelled')) execute function public.nxq_look_follows_changes();

create or replace function public.nxq_check_site_looks()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare l record; released integer := 0; reminded integer := 0;
begin
  for l in select s.* from public.site_looks s join public.website_automation_runs r on r.id = s.run_id and r.status = 'client_review' where s.decision is null and s.goes_online_at < now() + interval '1 day' order by s.goes_online_at limit 50 loop
    if l.goes_online_at <= now() then
      if public.nxq_release_website(l.run_id, 'time') then released := released + 1; end if;
    elsif l.reminded_at is null and l.created_at < now() - interval '12 hours' then
      update public.site_looks set reminded_at = now() where run_id = l.run_id;
      perform public.nxq_account_notice(l.client_id, 'client', 'account_look_reminder', 'Your website goes online tomorrow', 'Your new website goes online by itself tomorrow. Look at it in your portal first if you want something changed.', interval '10 minutes');
      reminded := reminded + 1;
    end if;
  end loop;
  return jsonb_build_object('ok', true, 'released', released, 'reminded', reminded);
end;
$$;
revoke all on function public.nxq_check_site_looks() from public, anon, authenticated;
grant execute on function public.nxq_check_site_looks() to service_role;

create or replace function public.owner_site_looks(new_settings jsonb default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (select 1 from public.owner_users where auth_user_id = auth.uid()) then raise exception 'Owner access required.'; end if;
  if new_settings is not null then
    if jsonb_typeof(new_settings->'ask_first') is distinct from 'boolean' or coalesce(new_settings->>'days', '') !~ '^([1-9]|1[0-4])$' then raise exception 'Choose on or off, and 1 to 14 days.'; end if;
    update public.site_look_settings set ask_first = (new_settings->>'ask_first')::boolean, days = (new_settings->>'days')::integer, updated_at = now();
  end if;
  return (select jsonb_build_object('ask_first', s.ask_first, 'days', s.days, 'waiting', coalesce((
    select jsonb_agg(public.nxq_look_json(l) || jsonb_build_object('business_name', c.business_name) order by l.goes_online_at)
      from public.site_looks l join public.website_automation_runs r on r.id = l.run_id and r.status = 'client_review' join public.clients c on c.id = l.client_id where coalesce(l.decision, 'changes') = 'changes'), '[]'::jsonb))
    from public.site_look_settings s);
end;
$$;
create or replace function public.owner_put_website_online(target_run_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (select 1 from public.owner_users where auth_user_id = auth.uid()) then raise exception 'Owner access required.'; end if;
  if not public.nxq_release_website(target_run_id, 'owner_ok') then raise exception 'This website is not waiting, or its client is not active.'; end if;
  return public.owner_site_looks();
end;
$$;
revoke all on function public.current_client_site_look(), public.decide_current_client_site_look(text, text), public.owner_site_looks(jsonb), public.owner_put_website_online(uuid) from public, anon, authenticated, service_role;
grant execute on function public.current_client_site_look(), public.decide_current_client_site_look(text, text), public.owner_site_looks(jsonb), public.owner_put_website_online(uuid) to authenticated;

do $$ begin
  if exists (select 1 from cron.job where jobname = 'nxq-site-looks-hourly') then perform cron.unschedule('nxq-site-looks-hourly'); end if;
end $$;
select cron.schedule('nxq-site-looks-hourly', '25 * * * *', $$select public.nxq_check_site_looks();$$);

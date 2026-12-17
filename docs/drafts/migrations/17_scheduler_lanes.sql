-- DRAFT 17 (2026-12-04, NOT applied, NOT in supabase/migrations): the database half of the PRODUCTION scheduler (option B in docs/PRODUCTION_SCHEDULER_PLAN.md, owner choice 2026-12-04).
-- It answers one question: "which background workers have something to do right now?" so a scheduler wakes only those, instead of every lane every 5 minutes.
-- WHAT IS HERE: a lane table (the 16 worker functions the staging dispatcher wakes), a switch row that is OFF by default, a status-only call log, the "due lanes" function,
-- a "record call" function, and an owner kill switch. WHAT IS NOT HERE (each is its own gated step and needs facts checked against the provider's current documentation):
-- the pg_cron entry, the HTTP call, and the worker token in the vault. Nothing in this file calls any outside service or reads any secret.
-- Queue lanes are due only when automation_jobs holds a job of their kinds that the real claim function would accept (status queued or failed, run_after passed, attempts left).
-- Lanes that read other tables (files, notifications, storefronts, SEO, health, backup, maintenance) are "housekeeping": due after their own minimum gap.
create table if not exists public.nxq_scheduler_settings (
  singleton boolean primary key default true check (singleton),
  enabled boolean not null default false,
  updated_at timestamptz not null default now()
);
insert into public.nxq_scheduler_settings(singleton, enabled) values (true, false) on conflict (singleton) do nothing;

create table if not exists public.nxq_scheduler_lanes (
  lane text primary key check (lane ~ '^[a-z][a-z0-9-]{2,60}$'),
  kind text not null check (kind in ('queue', 'housekeeping')),
  job_types text[] not null default '{}',
  min_gap_seconds integer not null check (min_gap_seconds between 60 and 604800),
  enabled boolean not null default true,
  last_called_at timestamptz,
  check ((kind = 'queue' and cardinality(job_types) > 0) or (kind = 'housekeeping' and cardinality(job_types) = 0))
);

create table if not exists public.nxq_scheduler_call_log (
  id bigserial primary key,
  lane text not null references public.nxq_scheduler_lanes(lane) on delete cascade,
  called_at timestamptz not null default now(),
  status text not null check (status in ('ok', 'failed', 'skipped'))
);
create index if not exists nxq_scheduler_call_log_recent_idx on public.nxq_scheduler_call_log (called_at desc);

insert into public.nxq_scheduler_lanes(lane, kind, job_types, min_gap_seconds) values
  ('provision-project-infrastructure', 'queue', array['provision_project_infrastructure'], 60),
  ('prepare-build-plan', 'queue', array['prepare_build_plan'], 60),
  ('build-business-website', 'queue', array['website_prepare_safe_branch', 'website_check_preview'], 60),
  ('promote-business-production', 'queue', array['website_promote_production', 'website_check_production'], 60),
  ('classify-business-change-request', 'queue', array['classify_website_change_request'], 60),
  ('apply-business-change-request', 'queue', array['website_apply_change_request'], 60),
  ('build-business-location-pages', 'queue', array['website_location_seo_refresh'], 60),
  ('reconcile-domain', 'queue', array['domain_reconcile'], 60),
  ('process-data-subject-request', 'queue', array['process_data_subject_request'], 60),
  ('provision-storefront', 'housekeeping', '{}', 300),
  ('build-business-seo-artifacts', 'housekeeping', '{}', 300),
  ('scan-client-file', 'housekeeping', '{}', 120),
  ('dispatch-notifications', 'housekeeping', '{}', 300),
  ('check-provider-health', 'housekeeping', '{}', 900),
  ('run-website-maintenance', 'housekeeping', '{}', 3600),
  ('run-backup-restore-drill', 'housekeeping', '{}', 86400)
on conflict (lane) do nothing;

alter table public.nxq_scheduler_settings enable row level security;
alter table public.nxq_scheduler_lanes enable row level security;
alter table public.nxq_scheduler_call_log enable row level security;
revoke all on public.nxq_scheduler_settings, public.nxq_scheduler_lanes, public.nxq_scheduler_call_log from public, anon, authenticated;
revoke all on sequence public.nxq_scheduler_call_log_id_seq from public, anon, authenticated;
grant select on public.nxq_scheduler_settings, public.nxq_scheduler_lanes, public.nxq_scheduler_call_log to authenticated;
drop policy if exists nxq_scheduler_settings_owner_read on public.nxq_scheduler_settings;
create policy nxq_scheduler_settings_owner_read on public.nxq_scheduler_settings for select to authenticated using (exists (select 1 from public.owner_users o where o.auth_user_id = auth.uid()));
drop policy if exists nxq_scheduler_lanes_owner_read on public.nxq_scheduler_lanes;
create policy nxq_scheduler_lanes_owner_read on public.nxq_scheduler_lanes for select to authenticated using (exists (select 1 from public.owner_users o where o.auth_user_id = auth.uid()));
drop policy if exists nxq_scheduler_call_log_owner_read on public.nxq_scheduler_call_log;
create policy nxq_scheduler_call_log_owner_read on public.nxq_scheduler_call_log for select to authenticated using (exists (select 1 from public.owner_users o where o.auth_user_id = auth.uid()));

-- The lanes that are due right now (service role only; the scheduler calls this). Empty when the switch is off.
create or replace function public.nxq_scheduler_due_lanes()
returns text[]
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.role() <> 'service_role' then raise exception 'Service-role access required.'; end if;
  if not coalesce((select s.enabled from public.nxq_scheduler_settings s where s.singleton), false) then return '{}'::text[]; end if;
  return coalesce((
    select array_agg(l.lane order by l.lane)
    from public.nxq_scheduler_lanes l
    where l.enabled
      and (l.last_called_at is null or l.last_called_at <= now() - make_interval(secs => l.min_gap_seconds))
      and (
        l.kind = 'housekeeping'
        or exists (
          select 1 from public.automation_jobs j
          where j.job_type = any(l.job_types)
            and j.status in ('queued', 'failed')
            and j.run_after <= now()
            and j.attempts < j.max_attempts
        )
      )
  ), '{}'::text[]);
end $$;

-- The scheduler reports each call: only the lane name and ok / failed / skipped (never a payload).
create or replace function public.nxq_scheduler_record_call(target_lane text, call_status text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.role() <> 'service_role' then raise exception 'Service-role access required.'; end if;
  if call_status not in ('ok', 'failed', 'skipped') then raise exception 'Unknown call status.'; end if;
  update public.nxq_scheduler_lanes set last_called_at = now() where lane = target_lane;
  if not found then raise exception 'Unknown lane.'; end if;
  insert into public.nxq_scheduler_call_log(lane, status) values (target_lane, call_status);
  delete from public.nxq_scheduler_call_log where called_at < now() - interval '14 days';
end $$;

-- The owner's single kill switch (no deploy needed). Off by default for production until launch.
create or replace function public.owner_set_scheduler_enabled(new_enabled boolean)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (select 1 from public.owner_users o where o.auth_user_id = auth.uid()) then raise exception 'Owner access required.'; end if;
  if new_enabled is null then raise exception 'A true or false value is required.'; end if;
  update public.nxq_scheduler_settings set enabled = new_enabled, updated_at = now() where singleton;
  return new_enabled;
end $$;

revoke all on function public.nxq_scheduler_due_lanes() from public, anon, authenticated;
revoke all on function public.nxq_scheduler_record_call(text, text) from public, anon, authenticated;
revoke all on function public.owner_set_scheduler_enabled(boolean) from public, anon, authenticated;
grant execute on function public.nxq_scheduler_due_lanes() to service_role;
grant execute on function public.nxq_scheduler_record_call(text, text) to service_role;
grant execute on function public.owner_set_scheduler_enabled(boolean) to authenticated;

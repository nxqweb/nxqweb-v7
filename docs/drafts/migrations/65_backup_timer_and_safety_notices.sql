-- DRAFT 65 (2026-12-25, NOT applied): the timer for the nightly backup, and a notice to the owner when something about safety needs them. No table or column changes.
-- 1. Every night between 08:00 and 10:00 UTC (midnight to 2 AM Pacific in winter) the function run-nightly-backup is called eight times. The first call saves the
--    database, the next ones only finish files that did not fit. Without its settings the function answers "not set up", so this can be applied before or after them.
-- 2. When a backup once worked and then none worked for 26 hours, the owner gets one notice a day.
-- 3. When a check of a live website raises an alert (the site is down, its lock is broken, its saved copy is not the version we published, or its page changed
--    without an update from us), the owner gets a notice, at most one per website and kind every 12 hours.
-- The notices become emails through dispatch-notifications (same commit) once the owner's email switch is on. Without it they are in the owner pages.

create or replace function public.nxq_owner_safety_notice(target_client_id uuid, target_template text, target_subject text, target_body text, quiet_time interval)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if target_client_id is not null and exists (select 1 from public.clients where id = target_client_id and qa_only) then return; end if;
  if exists (select 1 from public.notification_deliveries n
              where n.template_key = target_template and n.recipient_kind = 'owner' and n.channel = 'in_app'
                and n.client_id is not distinct from target_client_id and n.created_at > now() - quiet_time) then return; end if;
  insert into public.notification_deliveries(client_id, channel, recipient_kind, template_key, subject, body, priority)
  values (target_client_id, 'in_app', 'owner', target_template, target_subject, target_body, 'urgent');
end;
$$;
revoke all on function public.nxq_owner_safety_notice(uuid, text, text, text, interval) from public, anon, authenticated, service_role;

create or replace function public.dispatch_nightly_backup()
returns void
language plpgsql
security definer
set search_path = public, vault, net
as $$
declare
  base_url text := (select decrypted_secret from vault.decrypted_secrets where name = 'nxq_runtime_function_base_url' order by created_at desc limit 1);
  worker_token text := (select decrypted_secret from vault.decrypted_secrets where name = 'nxq_automation_worker_token' order by created_at desc limit 1);
begin
  if nullif(btrim(base_url), '') is null or nullif(btrim(worker_token), '') is null then return; end if;
  perform net.http_post(
    url := base_url || '/run-nightly-backup',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-nxq-worker-token', worker_token),
    body := '{}'::jsonb,
    timeout_milliseconds := 5000 -- the function goes on by itself; the timer does not wait for it
  );
end;
$$;
revoke all on function public.dispatch_nightly_backup() from public, anon, authenticated, service_role;

create or replace function public.nxq_watch_nightly_backup()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare last_good timestamptz := (select last_success_at from public.automation_worker_heartbeats where worker_key = 'run-nightly-backup');
begin
  if last_good is null or last_good > now() - interval '26 hours' then return; end if;
  perform public.nxq_owner_safety_notice(null, 'security_owner_backup_missed', 'Last night''s backup did not work',
    'The last complete backup is from ' || to_char(last_good at time zone 'UTC', 'YYYY-MM-DD HH24:MI') || ' UTC. Older backups are still safe. Ask Claude to look at the backup worker.', interval '20 hours');
end;
$$;
revoke all on function public.nxq_watch_nightly_backup() from public, anon, authenticated, service_role;

create or replace function public.nxq_notify_site_alert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  who text := coalesce((select business_name from public.clients where id = new.client_id), 'A client');
  checked text := coalesce(new.details->>'task_type', '');
begin
  if new.alert_type = 'page_changed_without_update' then
    perform public.nxq_owner_safety_notice(new.client_id, 'security_owner_site_changed', 'A live website changed without an update from us',
      'The live website of ' || who || ' is not what we published. Open Exceptions in your owner pages, and put the last good version back if you did not change it yourself.', interval '12 hours');
  elsif checked = 'backup_check' then
    perform public.nxq_owner_safety_notice(new.client_id, 'security_owner_site_changed', 'A website''s saved files do not match',
      'The saved files of the website of ' || who || ' are not the version we published. Open Exceptions in your owner pages.', interval '12 hours');
  elsif checked in ('uptime_check', 'ssl_check') then
    perform public.nxq_owner_safety_notice(new.client_id, 'security_owner_site_down', 'A client website is not working',
      'The website of ' || who || ' did not pass its check, also after trying again. Open Exceptions in your owner pages.', interval '12 hours');
  end if;
  return null;
exception when others then return null; -- a notice must never stop the check itself
end;
$$;
revoke all on function public.nxq_notify_site_alert() from public, anon, authenticated, service_role;
drop trigger if exists nxq_notify_site_alert on public.website_maintenance_alerts;
create trigger nxq_notify_site_alert after insert on public.website_maintenance_alerts for each row execute function public.nxq_notify_site_alert();

do $$
begin
  if exists (select 1 from cron.job where jobname = 'nxq-nightly-backup') then perform cron.unschedule('nxq-nightly-backup'); end if;
  if exists (select 1 from cron.job where jobname = 'nxq-nightly-backup-watch') then perform cron.unschedule('nxq-nightly-backup-watch'); end if;
end $$;
select cron.schedule('nxq-nightly-backup', '7,22,37,52 8-9 * * *', $cron$select public.dispatch_nightly_backup();$cron$);
select cron.schedule('nxq-nightly-backup-watch', '12 * * * *', $cron$select public.nxq_watch_nightly_backup();$cron$);

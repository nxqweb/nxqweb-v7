-- 340 (promoted from draft 71, owner yes; NOT applied until the guarded staging run). Needs draft 55 (nxq_account_notice) first. The emails need dispatch-notifications deployed.
-- Two moments nobody was told about: the monthly website report being ready, and a cancelled plan. Two triggers, no table change. A notice can never stop the work itself.
do $$ begin
  if to_regprocedure('public.nxq_account_notice(uuid,text,text,text,text,interval)') is null then raise exception 'Apply draft 55 (client basics) first.'; end if;
end $$;

create or replace function public.nxq_notify_report_ready()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- An old report that is made again later is not news.
  if new.report_month < (date_trunc('month', now()) - interval '2 months')::date then return null; end if;
  if exists (select 1 from public.clients c where c.id = new.client_id and c.cancelled_at is null and c.billing_status::text in ('active', 'past_due')) then
    perform public.nxq_account_notice(new.client_id, 'client', 'account_report_ready', 'Your monthly report is ready', 'Your website report for ' || to_char(new.report_month, 'FMMonth YYYY') || ' is ready. Read it under Reports in your portal.', interval '20 days');
  end if;
  return null;
exception when others then return null;
end;
$$;
revoke all on function public.nxq_notify_report_ready() from public, anon, authenticated, service_role;
drop trigger if exists nxq_notify_report_ready on public.website_monthly_reports;
create trigger nxq_notify_report_ready after update of status on public.website_monthly_reports for each row when (new.status = 'ready' and old.status is distinct from 'ready') execute function public.nxq_notify_report_ready();

create or replace function public.nxq_notify_cancelled()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.nxq_account_notice(new.id, 'client', 'account_cancelled', 'Your plan is cancelled', 'Your plan is cancelled and you are not billed any more. Your website takes no new orders, requests or inquiries. You can still sign in and download your data. If this is a mistake, write to us in your portal.', interval '1 day');
  return null;
exception when others then return null;
end;
$$;
revoke all on function public.nxq_notify_cancelled() from public, anon, authenticated, service_role;
drop trigger if exists nxq_notify_cancelled on public.clients;
create trigger nxq_notify_cancelled after update of cancelled_at on public.clients for each row when (new.cancelled_at is not null and old.cancelled_at is null) execute function public.nxq_notify_cancelled();

-- Draft 91 (2026-12-29, found while building the free website check): nothing ever cleared the counters behind "how often may one visitor do this".
-- Migration 204 made the table and a clean-up that removes counters older than two days, but no timer ever called it, so the rows stay forever.
-- They hold no names or addresses, only scrambled codes, yet there is no reason to keep them, and with busy client sites the table would only grow.
-- One timer, once an hour at a quiet minute. Nothing else changes: a counter is only read during its own hour or day.
-- Going back: select cron.unschedule('nxq-clear-old-counters-hourly');

do $$
begin
  if exists (select 1 from cron.job where jobname = 'nxq-clear-old-counters-hourly') then
    perform cron.unschedule('nxq-clear-old-counters-hourly');
  end if;
end;
$$;

select cron.schedule('nxq-clear-old-counters-hourly', '37 * * * *', 'select public.cleanup_expired_nxq_ingress_capacity_windows();');

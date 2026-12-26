-- 305: written 2026-12-07 (owner chose "whatever you recommend" in chat); NOT applied until the owner approves the guarded run.
-- Site uptime checks default to every 15 minutes (about 2,900 runs a month per site). That is more often than a small-business site needs: an outage
-- is still caught within the hour, at a quarter of the load. After 304 these checks no longer count against a client's own allowance, but they still
-- cost NXQ real runs. New plans now default to 60 minutes, and existing plans still on the old 15-minute default move to 60 too.
-- Plans with any OTHER interval (a deliberate choice) are left alone. The allowed range (5 to 1440 minutes) is unchanged.
-- Rollback: alter the default back to 15 and update the plans from 60 to 15.
alter table public.website_maintenance_plans alter column uptime_interval_minutes set default 60;
update public.website_maintenance_plans set uptime_interval_minutes = 60, updated_at = now() where uptime_interval_minutes = 15;

-- 304: promoted from draft 19 on 2026-12-07 (owner chose Option A in chat); NOT applied until the owner approves the guarded run.
-- Site-health checks stop drawing from the client's own monthly allowance.
-- Why (finding F22, 2026-12-07): migration 246's nxq_guard_maintenance_transition() reserves 1 automation job, 2 MB of bandwidth and
-- 1 cent of provider cost EVERY time a maintenance task starts running. The default uptime check runs every 15 minutes (all 13 staging plans use the
-- default), which is about 2,900 runs a month. A Starter client has 100 jobs, 5 GB of bandwidth and a 1,000-cent cost cap per month, so uptime checks
-- alone would exhaust all three within about a day and then lock the client out of its OWN work (redesigns, classification, rebuilds). It has not bitten
-- yet only because the scheduled dispatcher has not been running (finding F21). Fixing F21 first would trigger the lock-out.
--
-- What this changes (same trigger, same privileges; only the function body):
--  * a maintenance task still must pass every other check inside nxq_authorize_paid_capability (client lifecycle, billing state, the tier entitlement
--    "technical_maintenance"), so a stopped, unpaid or unentitled client is still refused;
--  * it no longer reserves automation jobs or bandwidth from the client's monthly allowance, and it reserves 0 cents instead of 1 (the probe is NXQ's
--    own health check, not visitor traffic or client usage).
-- What it does NOT change: every other paid capability (builds, classification, AI, uploads...) still counts against the allowance exactly as before.
-- Rollback: re-create the function from migration 287.
-- The 15-minute default uptime interval itself is changed separately in 305.
create or replace function public.nxq_guard_maintenance_transition()
returns trigger language plpgsql security definer set search_path=public as $$
declare is_qa boolean;
begin
  if new.status='running' and old.status is distinct from 'running' then
    select coalesce(c.qa_only,false) into is_qa from public.clients c where c.id=new.client_id;
    if coalesce(is_qa,false) then
      begin
        perform public.nxq_authorize_paid_capability(new.client_id,'technical_maintenance','{}'::jsonb,0,
          'maintenance:'||new.id::text||':attempt:'||(old.attempts+1)::text,
          jsonb_build_object('task_id',new.id,'task_type',new.task_type));
      exception when others then
        -- Only the shared pool is excused for disposable QA clients (as in 287); any other refusal must still surface.
        if sqlerrm !~ 'PLATFORM_COST_BLOCKER' then raise; end if;
      end;
    else
      perform public.nxq_authorize_paid_capability(new.client_id,'technical_maintenance','{}'::jsonb,0,
        'maintenance:'||new.id::text||':attempt:'||(old.attempts+1)::text,
        jsonb_build_object('task_id',new.id,'task_type',new.task_type));
    end if;
  end if;
  return new;
end; $$;
revoke all on function public.nxq_guard_maintenance_transition() from public,anon,authenticated,service_role;

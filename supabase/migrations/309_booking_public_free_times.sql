-- 309: promoted from draft 22 on 2026-12-11 (owner approved in chat); NOT applied until the guarded staging run: the list of FREE start times a visitor may pick (design: docs/W4_BOOKING_REVIEW.md point 4).
-- Depends on 308 (confirmed appointments). ADDITIVE: one read-only function, nothing else; it does not change the request form or any table.
-- It follows the SAME rules the real request form (migration 283) already enforces, so a listed time is one the form accepts: the business's weekly opening hours in its own time zone,
-- the notice time and how-far-ahead limits, five-minute marks, an active one-place service. On top of that it removes any time that would collide with a confirmed appointment,
-- INCLUDING the service's buffer minutes before and after, using the same shared-business resource that confirming a request without a chosen person uses.
-- Times that do not exist or shift because of a clock change (spring-forward gap) are left out rather than shown wrong.
-- What it returns: two timestamps per row. No names, no contact data, no ids. At most 14 days per call. Anyone (including signed-out visitors) may call it, for public and ready businesses only.
-- Honest limits: the list is a convenience, not a lock. Two visitors can still ASK for the same time (requests are not holds); the database refuses the second CONFIRMATION (draft 21).
--   Appointments confirmed for a named staff member do not hide the shared list (the public form has no staff picker yet). Group services (more than one place) show no times yet.
--   The request form itself does not yet refuse a time that is already taken; that needs a separate, gated change to the applied migration 283 function.

create or replace function public.get_public_booking_slots(p_slug text, p_service_key text, p_date_from date, p_date_to date)
returns table (slot_start timestamptz, slot_end timestamptz)
language sql
security definer
stable
set search_path = public
as $$
  with w as (
    select x.* from public.booking_workspaces x
    where x.public_slug = lower(btrim(coalesce(p_slug, ''))) and x.public_enabled and x.status = 'ready' and public.nxq_booking_client_ok(x.client_id)
      and p_date_from is not null and p_date_to is not null and p_date_to >= p_date_from and p_date_to - p_date_from <= 13
  ), s as (
    select v.* from public.booking_service_definitions v join w on v.workspace_id = w.id
    where v.service_key = lower(btrim(coalesce(p_service_key, ''))) and v.active and v.capacity = 1
  ), cand as (
    select w.id as wid, w.timezone as tz, w.minimum_lead_minutes as lead, w.maximum_advance_days as adv,
           s.duration_minutes as dur, s.buffer_before_minutes as bb, s.buffer_after_minutes as ba, g as local_start
    from w cross join s
    cross join lateral generate_series(p_date_from::timestamp, p_date_to::timestamp, interval '1 day') as d(day)
    join public.booking_availability_rules r on r.workspace_id = w.id and r.staff_profile_id is null and r.active
      and r.weekday = extract(dow from d.day)::integer
      and (r.effective_from is null or r.effective_from <= d.day::date)
      and (r.effective_until is null or r.effective_until >= d.day::date)
    cross join lateral generate_series(d.day::date + r.start_local, d.day::date + r.end_local - make_interval(mins => s.duration_minutes), interval '15 minutes') as g
  ), utc as (
    select c.*, c.local_start at time zone c.tz as su from cand c
  )
  select distinct u.su, u.su + make_interval(mins => u.dur)
  from utc u
  where extract(second from u.local_start) = 0 and mod(extract(minute from u.local_start)::integer, 5) = 0
    and (u.su at time zone u.tz) = u.local_start
    and ((u.su + make_interval(mins => u.dur)) at time zone u.tz) = u.local_start + make_interval(mins => u.dur)
    and u.su >= now() + make_interval(mins => u.lead)
    and u.su <= now() + make_interval(days => u.adv)
    and not exists (
      select 1 from public.booking_confirmed_appointments a
      where a.workspace_id = u.wid and a.resource_id = u.wid and a.status = 'confirmed'
        and a.blocked_during && tstzrange(u.su - make_interval(mins => u.bb), u.su + make_interval(mins => u.dur + u.ba), '[)')
    )
  order by 1;
$$;

revoke all on function public.get_public_booking_slots(text, text, date, date) from public;
grant execute on function public.get_public_booking_slots(text, text, date, date) to anon, authenticated;

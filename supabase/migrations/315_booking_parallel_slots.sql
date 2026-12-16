-- 315: promoted from draft 28 on 2026-12-16 (owner approved in chat); NOT applied until the guarded staging run. "How many people can be booked at the same time" for the shared business calendar (owner idea, 2026-12-16: a shop with several barbers on shift).
-- Depends on 308, 309 and 311 (all applied on staging). Applying it is a gated step (read-only validation, the confirmation phrase, the owner's Approve click).
-- Test: scripts/sql/local-full-schema/regression/315_booking_parallel_slots.test.sql; planted-bug control: scripts/control-booking-parallel.mjs.
--
-- DESIGN (docs/BOOKING_PARALLEL_SLOTS_DESIGN.md): the shared calendar gets parallel_slots lanes (default 1, so nothing changes for any existing business). Lane 1 is the business id itself (exactly
-- the 308 calendar); lane 2 and up are derived ids, so the existing "no overlap per calendar" database rule still protects every lane. Confirming puts the appointment in the first free lane, the free-times list
-- and the request form call a time free while at least one lane is free, and the public busy list shows only the ranges where every lane is taken. A named staff member keeps one calendar (unchanged).
-- Replaces FOUR applied functions (confirm_my_booking_request from 308, get_public_booking_busy from 308, get_public_booking_slots from 309, submit_public_booking_request from 311); everything else in them is the
-- original text (checked by diff, see the test). Additive: one new column with a default, one helper, two owner functions. No new table, no policy change.
-- Rollback: re-create the four functions from 308, 309 and 311, then drop the column and the three new functions (lane 2+ appointments would first have to be cancelled).

alter table public.booking_workspaces add column if not exists parallel_slots integer not null default 1 check (parallel_slots between 1 and 20);

-- lane 1 is the business calendar itself; lane 2 and up are stable derived ids. Server-side helper only.
create or replace function public.nxq_booking_lane(p_workspace uuid, p_lane integer)
returns uuid
language sql
immutable
as $$
  select case when p_lane <= 1 then p_workspace else md5(p_workspace::text || ':lane:' || p_lane::text)::uuid end;
$$;
revoke all on function public.nxq_booking_lane(uuid, integer) from public, anon, authenticated;

create or replace function public.get_my_booking_parallel_slots()
returns integer
language plpgsql
security definer
stable
set search_path = public
as $$
declare
  ws public.booking_workspaces%rowtype;
begin
  ws := public.nxq_my_booking_workspace();
  if ws.id is null then raise exception 'Set up booking first.'; end if;
  return ws.parallel_slots;
end;
$$;

-- The owner sets how many people can be booked at once (1 to 20). Lowering it is refused while an upcoming confirmed appointment sits in a lane that would disappear.
create or replace function public.set_my_booking_parallel_slots(p_slots integer)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  ws public.booking_workspaces%rowtype;
begin
  ws := public.nxq_my_booking_workspace();
  if ws.id is null then raise exception 'Set up booking first.'; end if;
  if p_slots is null or p_slots < 1 or p_slots > 20 then raise exception 'Choose a number from 1 to 20.'; end if;
  if exists (
    select 1 from public.booking_confirmed_appointments a
    where a.workspace_id = ws.id and a.status = 'confirmed' and a.ends_at > now()
      and a.resource_id in (select public.nxq_booking_lane(ws.id, g) from generate_series(p_slots + 1, 20) g)
  ) then raise exception 'Some confirmed appointments use the places you are removing. Cancel or move them first.'; end if;
  update public.booking_workspaces set parallel_slots = p_slots, updated_at = now() where id = ws.id;
  return jsonb_build_object('ok', true, 'parallel_slots', p_slots);
end;
$$;

create or replace function public.confirm_my_booking_request(p_request_id uuid, p_staff_profile_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  ws public.booking_workspaces%rowtype;
  req public.booking_appointment_requests%rowtype;
  svc public.booking_service_definitions%rowtype;
  existing public.booking_confirmed_appointments%rowtype;
  res uuid;
  new_id uuid;
begin
  ws := public.nxq_my_booking_workspace();
  if ws.id is null then raise exception 'Set up booking first.'; end if;
  select * into req from public.booking_appointment_requests where id = p_request_id and workspace_id = ws.id for update;
  if not found then raise exception 'Request not found.'; end if;
  select * into existing from public.booking_confirmed_appointments where request_id = req.id and status = 'confirmed';
  if found then return jsonb_build_object('ok', true, 'appointment_id', existing.id, 'repeated', true); end if;
  if req.status not in ('requested', 'needs_review') then raise exception 'Only a new or in-progress request can be confirmed.'; end if;
  if req.requested_start_at <= now() then raise exception 'That time has already passed.'; end if;
  if req.service_definition_id is not null then
    select * into svc from public.booking_service_definitions where id = req.service_definition_id and workspace_id = ws.id;
    if svc.capacity > 1 then raise exception 'Group services with more than one place are not supported yet.'; end if;
  end if;
  if p_staff_profile_id is not null then
    if not exists (select 1 from public.booking_staff_profiles s where s.id = p_staff_profile_id and s.workspace_id = ws.id and s.status = 'active') then raise exception 'That staff member was not found.'; end if;
    res := p_staff_profile_id;
  elsif req.staff_profile_id is not null then res := req.staff_profile_id;
  else res := ws.id;
  end if;
  -- a named staff member keeps exactly one calendar (the 308 rule). The shared business calendar has parallel_slots lanes (default 1 = the 308 behaviour): the first free lane gets the appointment.
  for lane in 1 .. (case when p_staff_profile_id is null and req.staff_profile_id is null then ws.parallel_slots else 1 end) loop
    begin
      insert into public.booking_confirmed_appointments (workspace_id, client_id, project_id, request_id, service_definition_id, resource_id, starts_at, ends_at, blocked_during)
      values (ws.id, ws.client_id, ws.project_id, req.id, req.service_definition_id,
              case when p_staff_profile_id is null and req.staff_profile_id is null then public.nxq_booking_lane(ws.id, lane) else res end,
              req.requested_start_at, req.requested_end_at,
              tstzrange(req.requested_start_at - make_interval(mins => coalesce(svc.buffer_before_minutes, 0)), req.requested_end_at + make_interval(mins => coalesce(svc.buffer_after_minutes, 0)), '[)'))
      returning id into new_id;
      exit;
    exception when exclusion_violation then
      new_id := null;
    end;
  end loop;
  if new_id is null then raise exception 'That time is already taken for this person.'; end if;
  return jsonb_build_object('ok', true, 'appointment_id', new_id, 'repeated', false);
end;
$$;
create or replace function public.get_public_booking_busy(p_slug text, p_from timestamptz, p_to timestamptz)
returns table (busy_from timestamptz, busy_until timestamptz)
language sql
security definer
stable
set search_path = public
as $$
  -- parallel_slots = 1: exactly the 308 list. More lanes: only the time ranges where EVERY lane is taken (a sweep over the range boundaries, adjacent pieces merged).
  select lower(a.blocked_during), upper(a.blocked_during)
  from public.booking_workspaces w
  join public.booking_confirmed_appointments a on a.workspace_id = w.id and a.resource_id = w.id and a.status = 'confirmed'
  where w.parallel_slots = 1 and w.public_slug = lower(btrim(coalesce(p_slug, ''))) and w.public_enabled and w.status = 'ready' and public.nxq_booking_client_ok(w.client_id)
    and p_from is not null and p_to is not null and p_to > p_from and p_to - p_from <= interval '31 days'
    and a.blocked_during && tstzrange(p_from, p_to, '[)')
  union all
  select m.s, m.e from (
    with w as (
      select x.id, x.parallel_slots from public.booking_workspaces x
      where x.parallel_slots > 1 and x.public_slug = lower(btrim(coalesce(p_slug, ''))) and x.public_enabled and x.status = 'ready' and public.nxq_booking_client_ok(x.client_id)
        and p_from is not null and p_to is not null and p_to > p_from and p_to - p_from <= interval '31 days'
    ), r as (
      select lower(a.blocked_during) as s, upper(a.blocked_during) as e, a.resource_id, w.parallel_slots as n
      from w join public.booking_confirmed_appointments a on a.workspace_id = w.id and a.status = 'confirmed'
        and a.resource_id in (select public.nxq_booking_lane(w.id, g) from generate_series(1, w.parallel_slots) g)
        and a.blocked_during && tstzrange(p_from, p_to, '[)')
    ), pts as (
      select s as p from r union select e from r
    ), seg as (
      select p as a, lead(p) over (order by p) as b from pts
    ), full_seg as (
      select a, b from seg
      where b is not null and (select count(distinct r.resource_id) from r where r.s <= seg.a and r.e >= seg.b) >= (select max(n) from r)
    ), marked as (
      select a, b, case when a = lag(b) over (order by a) then 0 else 1 end as starts_new from full_seg
    ), grp as (
      select a, b, sum(starts_new) over (order by a) as g from marked
    )
    select min(a) as s, max(b) as e from grp group by g
  ) m
  order by 1;
$$;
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
    select w.id as wid, w.parallel_slots as lanes, w.timezone as tz, w.minimum_lead_minutes as lead, w.maximum_advance_days as adv,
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
    and (
      select count(distinct a.resource_id) from public.booking_confirmed_appointments a
      where a.workspace_id = u.wid and a.status = 'confirmed'
        and a.resource_id in (select public.nxq_booking_lane(u.wid, g) from generate_series(1, u.lanes) g)
        and a.blocked_during && tstzrange(u.su - make_interval(mins => u.bb), u.su + make_interval(mins => u.dur + u.ba), '[)')
    ) < u.lanes
  order by 1;
$$;
create or replace function public.submit_public_booking_request(
  slug_value text,
  service_key_value text,
  requested_start_value timestamptz,
  contact_name_value text,
  contact_email_value text default null,
  contact_phone_value text default null,
  notes_value text default null,
  idempotency_key_value text default null,
  website_value text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  workspace public.booking_workspaces%rowtype;
  service public.booking_service_definitions%rowtype;
  existing public.booking_appointment_requests%rowtype;
  created public.booking_appointment_requests%rowtype;
  clean_name text := regexp_replace(btrim(coalesce(left(contact_name_value, 200), '')), '\s+', ' ', 'g');
  clean_email text := nullif(lower(btrim(coalesce(left(contact_email_value, 300), ''))), '');
  clean_phone text := nullif(btrim(coalesce(left(contact_phone_value, 100), '')), '');
  clean_notes text := nullif(btrim(coalesce(left(notes_value, 1100), '')), '');
  clean_key text := btrim(coalesce(left(idempotency_key_value, 200), ''));
  email_key text;
  phone_key text;
  payload_hash text;
  local_start timestamp;
  local_end timestamp;
begin
  -- a hidden field real visitors never fill in: bots get a fake success and nothing is stored
  if nullif(btrim(coalesce(website_value, '')), '') is not null then
    return jsonb_build_object('ok', true, 'request_code', 'BOOK-RECEIVED', 'status', 'requested');
  end if;

  select * into workspace from public.booking_workspaces
  where public_slug = lower(btrim(coalesce(slug_value, ''))) and public_enabled and status = 'ready' and public.nxq_booking_client_ok(client_id);
  if workspace.id is null then raise exception 'This booking page is not open right now.'; end if;

  if length(clean_name) not between 2 and 120 or clean_name ~ '[<>]' or public.nxq_booking_bad_chars(clean_name) or clean_name ~ '^[=+@-]' then raise exception 'Please enter your name (2 to 120 characters, no < or > characters, and not starting with = + - or @).'; end if;
  if clean_email is null and clean_phone is null then raise exception 'Please give an email or a phone number so the business can reach you.'; end if;
  if clean_email is not null and (length(clean_email) > 254 or clean_email !~ '^[a-z0-9._+-]+@[a-z0-9.-]+\.[a-z]{2,}$' or clean_email ~ '\.\.' or clean_email ~ '(^|@)[.-]' or clean_email ~ '[.-](@|$)') then raise exception 'Please enter a valid email address.'; end if;
  if clean_phone is not null and (length(clean_phone) > 40 or clean_phone !~ '^[0-9+()\-. ]+$' or length(regexp_replace(clean_phone, '\D', '', 'g')) < 7) then raise exception 'Please enter a valid phone number.'; end if;
  if clean_notes is not null and (length(clean_notes) > 1000 or clean_notes ~ '[<>]' or public.nxq_booking_bad_chars(clean_notes, true)) then raise exception 'Your note must be 1000 characters or fewer with no < or > characters.'; end if;
  -- the form sends a long random key; short or odd keys are refused so keys cannot be guessed
  if length(clean_key) not between 20 and 160 or clean_key !~ '^[A-Za-z0-9_-]+$' then raise exception 'Something went wrong with your request. Please reload the page and try again.'; end if;

  email_key := public.nxq_booking_email_key(clean_email);
  phone_key := nullif(right(regexp_replace(coalesce(clean_phone, ''), '\D', '', 'g'), 10), '');
  payload_hash := md5(concat_ws('|', lower(btrim(coalesce(service_key_value, ''))), requested_start_value::text, clean_name, coalesce(clean_email, ''), coalesce(clean_phone, ''), coalesce(clean_notes, '')));

  -- one submission at a time per business, so the caps below cannot be raced past
  perform pg_advisory_xact_lock(hashtext('booking:' || workspace.id::text));

  -- sending the same form twice (same key AND same details) never creates a second request; the same key with different details is refused
  select * into existing from public.booking_appointment_requests where workspace_id = workspace.id and idempotency_key = clean_key;
  if existing.id is not null then
    if existing.metadata ->> 'payload_hash' is distinct from payload_hash then raise exception 'Something went wrong with your request. Please reload the page and try again.'; end if;
    return jsonb_build_object('ok', true, 'request_code', existing.request_code, 'status', 'requested');
  end if;

  select * into service from public.booking_service_definitions where workspace_id = workspace.id and service_key = lower(btrim(coalesce(service_key_value, ''))) and active;
  if service.id is null then raise exception 'Please choose one of the listed services.'; end if;

  if requested_start_value is null then raise exception 'Please choose a time.'; end if;
  if requested_start_value < now() + make_interval(mins => workspace.minimum_lead_minutes) then raise exception 'That time is too soon. Please choose a later time.'; end if;
  if requested_start_value > now() + make_interval(days => workspace.maximum_advance_days) then raise exception 'That time is too far ahead. Please choose an earlier time.'; end if;

  -- the time must sit inside the weekly opening hours, in the business's own time zone, on a 5-minute mark
  local_start := requested_start_value at time zone workspace.timezone;
  local_end := local_start + make_interval(mins => service.duration_minutes);
  if extract(second from local_start) <> 0 or mod(extract(minute from local_start)::integer, 5) <> 0 then raise exception 'Please choose a time on a 5-minute mark.'; end if;
  if local_end::date <> local_start::date
     or not exists (
       select 1 from public.booking_availability_rules r
       where r.workspace_id = workspace.id and r.staff_profile_id is null and r.active
         and r.weekday = extract(dow from local_start)::integer
         and r.start_local <= local_start::time and r.end_local >= local_end::time
         and (r.effective_from is null or r.effective_from <= local_start::date)
         and (r.effective_until is null or r.effective_until >= local_start::date)
     ) then raise exception 'That time is outside the business''s opening hours.'; end if;

  -- a time that a confirmed appointment already blocks (service buffers included, shared-business calendar) is refused. A courtesy check, not a lock: two visitors can still ASK for one time
  -- at once (requests are not holds); the database refuses the second CONFIRMATION. Same overlap test as the free-times list, so a listed time is always accepted.
  if ((
    select count(distinct a.resource_id) from public.booking_confirmed_appointments a
    where a.workspace_id = workspace.id and a.status = 'confirmed'
      and a.resource_id in (select public.nxq_booking_lane(workspace.id, g) from generate_series(1, workspace.parallel_slots) g)
      and a.blocked_during && tstzrange(requested_start_value - make_interval(mins => service.buffer_before_minutes), requested_start_value + make_interval(mins => service.duration_minutes + service.buffer_after_minutes), '[)')
  ) >= workspace.parallel_slots
  ) then raise exception 'That time is no longer available. Please choose another.'; end if;

  -- spam brakes (see the header: these slow abuse down, they do not stop a determined sender)
  if (select count(*) from public.booking_appointment_requests where workspace_id = workspace.id and created_at > now() - interval '1 hour') >= 30 then raise exception 'There are a lot of requests right now. Please try again later.'; end if;
  if email_key is not null and (select count(*) from public.booking_appointment_requests where workspace_id = workspace.id and metadata ->> 'email_key' = email_key and created_at > now() - interval '1 day') >= 3 then raise exception 'You already have several open requests. Please wait to hear back.'; end if;
  if phone_key is not null and (select count(*) from public.booking_appointment_requests where workspace_id = workspace.id and metadata ->> 'phone_key' = phone_key and created_at > now() - interval '1 day') >= 3 then raise exception 'You already have several open requests. Please wait to hear back.'; end if;

  insert into public.booking_appointment_requests
    (workspace_id, client_id, project_id, service_definition_id, idempotency_key, status, requested_start_at, requested_end_at, timezone, contact_name, contact_email, contact_phone, notes, metadata)
  values
    (workspace.id, workspace.client_id, workspace.project_id, service.id, clean_key, 'requested', requested_start_value, requested_start_value + make_interval(mins => service.duration_minutes), workspace.timezone, clean_name, clean_email, clean_phone, clean_notes,
     jsonb_strip_nulls(jsonb_build_object('payload_hash', payload_hash, 'email_key', email_key, 'phone_key', phone_key)))
  on conflict (workspace_id, idempotency_key) do nothing
  returning * into created;
  if created.id is null then
    select * into created from public.booking_appointment_requests where workspace_id = workspace.id and idempotency_key = clean_key;
  end if;

  return jsonb_build_object('ok', true, 'request_code', created.request_code, 'status', 'requested');
end;
$$;
revoke all on function public.get_my_booking_parallel_slots() from public, anon;
revoke all on function public.set_my_booking_parallel_slots(integer) from public, anon;
grant execute on function public.get_my_booking_parallel_slots() to authenticated;
grant execute on function public.set_my_booking_parallel_slots(integer) to authenticated;
revoke all on function public.confirm_my_booking_request(uuid, uuid) from public, anon;
grant execute on function public.confirm_my_booking_request(uuid, uuid) to authenticated;
revoke all on function public.get_public_booking_busy(text, timestamptz, timestamptz) from public;
grant execute on function public.get_public_booking_busy(text, timestamptz, timestamptz) to anon, authenticated;
revoke all on function public.get_public_booking_slots(text, text, date, date) from public;
grant execute on function public.get_public_booking_slots(text, text, date, date) to anon, authenticated;
revoke all on function public.submit_public_booking_request(text, text, timestamptz, text, text, text, text, text, text) from public;
grant execute on function public.submit_public_booking_request(text, text, timestamptz, text, text, text, text, text, text) to anon, authenticated;

-- 316: promoted from draft 29 on 2026-12-17 (owner approved in chat: "Promote draft 29", and decision A, apply to everyone); NOT applied until the guarded staging run.
-- From the owner's staging test of migration 315: two changes to the "people at the same time" number.
-- (1) The number is no longer capped at 20: any business can set 1 to 200.
-- (2) Open requests now count toward it. Before, only CONFIRMED appointments used up a place, so with two people working four customers could still ask for the same hour.
--     Now a time stays listed, and a request is accepted, only while the busiest moment inside it is below the number, counting confirmed appointments plus open requests
--     (New or In progress) that have not been confirmed. Declining, cancelling or deleting a request frees its place at once. A request that was ever confirmed is never counted as an open request: while the appointment stands it counts once (as the appointment), and cancelling the appointment frees the time.
-- Depends on 308, 309, 311 and 315 (all applied on staging). Replaces three applied 315 functions. Applying it is a gated step (read-only validation, the confirmation phrase, the owner's Approve click).
-- Test: scripts/sql/local-full-schema/regression/316_booking_pending_requests_count.test.sql; planted-bug control: scripts/control-booking-pending.mjs.

alter table public.booking_workspaces drop constraint if exists booking_workspaces_parallel_slots_check;
alter table public.booking_workspaces add constraint booking_workspaces_parallel_slots_check check (parallel_slots between 1 and 200);

-- Highest number of places in use at any one moment inside [p_from, p_to): confirmed appointments in the business's own places, plus open requests that have not been confirmed.
-- Server-only (never granted to anyone): the public functions below call it.
create or replace function public.nxq_booking_peak_load(p_workspace uuid, p_from timestamptz, p_to timestamptz)
returns integer
language sql
security definer
stable
set search_path = public
as $$
  with w as (select x.id, x.parallel_slots from public.booking_workspaces x where x.id = p_workspace),
  items as (
    select a.blocked_during as r
    from w join public.booking_confirmed_appointments a on a.workspace_id = w.id and a.status = 'confirmed'
      and a.resource_id in (select public.nxq_booking_lane(w.id, g) from generate_series(1, w.parallel_slots) g)
    where a.blocked_during && tstzrange(p_from, p_to, '[)')
    union all
    select tstzrange(q.requested_start_at - make_interval(mins => coalesce(sd.buffer_before_minutes, 0)), q.requested_end_at + make_interval(mins => coalesce(sd.buffer_after_minutes, 0)), '[)')
    from w join public.booking_appointment_requests q on q.workspace_id = w.id and q.status in ('requested', 'needs_review')
    left join public.booking_service_definitions sd on sd.id = q.service_definition_id
    where not exists (select 1 from public.booking_confirmed_appointments a2 where a2.request_id = q.id)
      and tstzrange(q.requested_start_at - make_interval(mins => coalesce(sd.buffer_before_minutes, 0)), q.requested_end_at + make_interval(mins => coalesce(sd.buffer_after_minutes, 0)), '[)') && tstzrange(p_from, p_to, '[)')
  ), pts as (
    select p_from as t
    union
    select lower(i.r) from items i where lower(i.r) > p_from and lower(i.r) < p_to
  )
  select coalesce(max(x.c), 0)::integer from (select (select count(*) from items i where i.r @> pts.t) as c from pts) x;
$$;
revoke all on function public.nxq_booking_peak_load(uuid, timestamptz, timestamptz) from public, anon, authenticated;

-- The owner sets how many people can be booked at once (1 to 200). Lowering it is still refused while an upcoming confirmed appointment sits in a place that would disappear.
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
  if p_slots is null or p_slots < 1 or p_slots > 200 then raise exception 'Choose a number from 1 to 200.'; end if;
  if exists (
    select 1 from public.booking_confirmed_appointments a
    where a.workspace_id = ws.id and a.status = 'confirmed' and a.ends_at > now()
      and a.resource_id in (select public.nxq_booking_lane(ws.id, g) from generate_series(p_slots + 1, 200) g)
  ) then raise exception 'Some confirmed appointments use the places you are removing. Cancel or move them first.'; end if;
  update public.booking_workspaces set parallel_slots = p_slots, updated_at = now() where id = ws.id;
  return jsonb_build_object('ok', true, 'parallel_slots', p_slots);
end;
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
    and public.nxq_booking_peak_load(u.wid, u.su - make_interval(mins => u.bb), u.su + make_interval(mins => u.dur + u.ba)) < u.lanes
  order by 1;
$$;

revoke all on function public.get_public_booking_slots(text, text, date, date) from public;
grant execute on function public.get_public_booking_slots(text, text, date, date) to anon, authenticated;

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
  if public.nxq_booking_peak_load(workspace.id, requested_start_value - make_interval(mins => service.buffer_before_minutes), requested_start_value + make_interval(mins => service.duration_minutes + service.buffer_after_minutes)) >= workspace.parallel_slots
  then raise exception 'That time is no longer available. Please choose another.'; end if;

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

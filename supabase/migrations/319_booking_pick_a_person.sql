-- 319 (staff list, step 2: a visitor picks a person): promoted from draft 32 on 2026-12-17 (owner approved in chat). NOT applied until the guarded staging run. Depends on the applied 317 (the names) and 316.
-- It ADDS two public functions and replaces nothing that is live:
--   get_public_booking_slots_for_person: the free times of the shared list, minus the times that person already has (a confirmed appointment or an open request for them).
--   submit_public_booking_request_for_person: checks the person is free, then calls the existing submit function (so every rule there still applies, including the shared "people at the same time" number), then records which person was asked for.
-- Business hours are still the shared hours: per-person hours are a later step. "Anyone" keeps using the two existing functions untouched.
-- A request for a person is still only a request. Confirming it books that person's own calendar (308), which the database refuses to double-book.

create or replace function public.nxq_booking_person_busy(p_workspace uuid, p_staff uuid, p_from timestamptz, p_to timestamptz)
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1 from public.booking_confirmed_appointments a
    where a.workspace_id = p_workspace and a.resource_id = p_staff and a.status = 'confirmed' and a.blocked_during && tstzrange(p_from, p_to, '[)')
  ) or exists (
    select 1
    from public.booking_appointment_requests q
    left join public.booking_service_definitions sd on sd.id = q.service_definition_id
    where q.workspace_id = p_workspace and q.staff_profile_id = p_staff and q.status in ('requested', 'needs_review')
      and not exists (select 1 from public.booking_confirmed_appointments a2 where a2.request_id = q.id)
      and tstzrange(q.requested_start_at - make_interval(mins => coalesce(sd.buffer_before_minutes, 0)), q.requested_end_at + make_interval(mins => coalesce(sd.buffer_after_minutes, 0)), '[)') && tstzrange(p_from, p_to, '[)')
  );
$$;
revoke all on function public.nxq_booking_person_busy(uuid, uuid, timestamptz, timestamptz) from public, anon, authenticated;

create or replace function public.get_public_booking_slots_for_person(p_slug text, p_service_key text, p_date_from date, p_date_to date, p_staff_key text)
returns table (slot_start timestamptz, slot_end timestamptz)
language sql
security definer
stable
set search_path = public
as $$
  with w as (
    select x.id from public.booking_workspaces x
    where x.public_slug = lower(btrim(coalesce(p_slug, ''))) and x.public_enabled and x.status = 'ready' and public.nxq_booking_client_ok(x.client_id)
  ), st as (
    select s.id from public.booking_staff_profiles s join w on s.workspace_id = w.id
    where s.staff_key = lower(btrim(coalesce(p_staff_key, ''))) and s.status = 'active'
  ), sv as (
    select v.buffer_before_minutes as bb, v.buffer_after_minutes as ba from public.booking_service_definitions v join w on v.workspace_id = w.id
    where v.service_key = lower(btrim(coalesce(p_service_key, ''))) and v.active
  )
  select f.slot_start, f.slot_end
  from public.get_public_booking_slots(p_slug, p_service_key, p_date_from, p_date_to) f
  cross join w cross join st cross join sv
  where not public.nxq_booking_person_busy(w.id, st.id, f.slot_start - make_interval(mins => sv.bb), f.slot_end + make_interval(mins => sv.ba))
  order by f.slot_start;
$$;

create or replace function public.submit_public_booking_request_for_person(
  slug_value text,
  service_key_value text,
  requested_start_value timestamptz,
  staff_key_value text,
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
  ws public.booking_workspaces%rowtype;
  st public.booking_staff_profiles%rowtype;
  sv public.booking_service_definitions%rowtype;
  clean_key text := btrim(coalesce(left(idempotency_key_value, 200), ''));
  res jsonb;
begin
  select * into ws from public.booking_workspaces x where x.public_slug = lower(btrim(coalesce(slug_value, ''))) and x.public_enabled and x.status = 'ready' and public.nxq_booking_client_ok(x.client_id);
  if ws.id is null then raise exception 'That booking page is not available.'; end if;
  select * into st from public.booking_staff_profiles s where s.workspace_id = ws.id and s.staff_key = lower(btrim(coalesce(staff_key_value, ''))) and s.status = 'active';
  if st.id is null then raise exception 'That person is not available. Please choose someone else or anyone.'; end if;
  select * into sv from public.booking_service_definitions v where v.workspace_id = ws.id and v.service_key = lower(btrim(coalesce(service_key_value, ''))) and v.active;
  if sv.id is null then raise exception 'Choose one of the listed services.'; end if;
  -- two visitors asking for the same person at the same moment are handled one after the other
  perform pg_advisory_xact_lock(hashtext('nxq-person-' || st.id::text));
  -- a retry of an earlier request (same idempotency key) must not be refused because of itself
  if length(clean_key) = 0 or not exists (select 1 from public.booking_appointment_requests q where q.workspace_id = ws.id and q.idempotency_key = clean_key) then
    if coalesce(btrim(website_value), '') = '' and public.nxq_booking_person_busy(ws.id, st.id, requested_start_value - make_interval(mins => sv.buffer_before_minutes), requested_start_value + make_interval(mins => sv.duration_minutes + sv.buffer_after_minutes)) then
      raise exception 'That time is no longer available. Please choose another.';
    end if;
  end if;
  res := public.submit_public_booking_request(slug_value, service_key_value, requested_start_value, contact_name_value, contact_email_value, contact_phone_value, notes_value, idempotency_key_value, website_value);
  if coalesce(res->>'request_code', '') not in ('', 'BOOK-RECEIVED') then
    update public.booking_appointment_requests set staff_profile_id = st.id
    where workspace_id = ws.id and request_code = res->>'request_code' and staff_profile_id is null;
  end if;
  return res;
end;
$$;

revoke all on function public.get_public_booking_slots_for_person(text, text, date, date, text) from public;
revoke all on function public.submit_public_booking_request_for_person(text, text, timestamptz, text, text, text, text, text, text, text) from public;
grant execute on function public.get_public_booking_slots_for_person(text, text, date, date, text) to anon, authenticated;
grant execute on function public.submit_public_booking_request_for_person(text, text, timestamptz, text, text, text, text, text, text, text) to anon, authenticated;

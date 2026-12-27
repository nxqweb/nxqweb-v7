-- DRAFT 33 (per-person working hours). NOT applied. Needs 317 (the names) and 319 (pick a person), both promoted.
-- A person with NO hours of their own keeps working the business hours (nothing changes for them). A person with hours is offered only inside them, and only inside the business hours too
-- (their hours can narrow the business hours, never widen them). The owner sets them per person; an empty list means "use the business hours".
-- It REPLACES two functions from 319 (the person's free times and the person's request), adds one server-only helper and two owner functions. Nothing else live changes.

create or replace function public.nxq_booking_person_in_hours(p_workspace uuid, p_staff uuid, p_start timestamptz, p_end timestamptz)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  tz text;
  ls timestamp;
  le timestamp;
begin
  if not exists (select 1 from public.booking_availability_rules r where r.workspace_id = p_workspace and r.staff_profile_id = p_staff and r.active) then return true; end if;
  select w.timezone into tz from public.booking_workspaces w where w.id = p_workspace;
  if tz is null then return false; end if;
  ls := p_start at time zone tz;
  le := p_end at time zone tz;
  if le::date <> ls::date then return false; end if;
  return exists (
    select 1 from public.booking_availability_rules r
    where r.workspace_id = p_workspace and r.staff_profile_id = p_staff and r.active
      and r.weekday = extract(dow from ls)::integer
      and (r.effective_from is null or r.effective_from <= ls::date)
      and (r.effective_until is null or r.effective_until >= ls::date)
      and ls::time >= r.start_local and le::time <= r.end_local
  );
end;
$$;
revoke all on function public.nxq_booking_person_in_hours(uuid, uuid, timestamptz, timestamptz) from public, anon, authenticated;

create or replace function public.get_my_booking_staff_hours(p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  ws public.booking_workspaces%rowtype;
begin
  ws := public.nxq_my_booking_workspace();
  if ws.id is null then raise exception 'Set up booking first.'; end if;
  if not exists (select 1 from public.booking_staff_profiles s where s.id = p_id and s.workspace_id = ws.id) then raise exception 'That person was not found.'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('weekday', r.weekday, 'start', to_char(r.start_local, 'HH24:MI'), 'end', to_char(r.end_local, 'HH24:MI')) order by r.weekday, r.start_local)
    from public.booking_availability_rules r where r.workspace_id = ws.id and r.staff_profile_id = p_id and r.active
  ), '[]'::jsonb);
end;
$$;

-- Replaces the person's whole weekly list. p_hours is a list of {weekday 0-6, start "HH:MM", end "HH:MM"}; at most 28 entries; no overlaps on one day. An empty list removes their own hours.
create or replace function public.set_my_booking_staff_hours(p_id uuid, p_hours jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  ws public.booking_workspaces%rowtype;
  item jsonb;
  wd integer;
  st time;
  en time;
  n integer := 0;
begin
  ws := public.nxq_my_booking_workspace();
  if ws.id is null then raise exception 'Set up booking first.'; end if;
  if not exists (select 1 from public.booking_staff_profiles s where s.id = p_id and s.workspace_id = ws.id) then raise exception 'That person was not found.'; end if;
  if p_hours is null or jsonb_typeof(p_hours) <> 'array' then raise exception 'Send the hours as a list.'; end if;
  if jsonb_array_length(p_hours) > 28 then raise exception 'Use at most 28 time ranges.'; end if;
  create temp table if not exists pg_temp.nxq_person_hours (weekday integer, start_local time, end_local time) on commit drop;
  delete from pg_temp.nxq_person_hours where true;
  for item in select * from jsonb_array_elements(p_hours) loop
    if jsonb_typeof(item) <> 'object' or coalesce(item->>'weekday', '') !~ '^[0-6]$' or coalesce(item->>'start', '') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' or coalesce(item->>'end', '') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then
      raise exception 'Each range needs a weekday (0 to 6) and start and end times like 09:00.';
    end if;
    wd := (item->>'weekday')::integer; st := (item->>'start')::time; en := (item->>'end')::time;
    if st >= en then raise exception 'Each range must end after it starts.'; end if;
    if exists (select 1 from pg_temp.nxq_person_hours h where h.weekday = wd and h.start_local < en and st < h.end_local) then raise exception 'Two ranges on the same day overlap.'; end if;
    insert into pg_temp.nxq_person_hours values (wd, st, en);
    n := n + 1;
  end loop;
  delete from public.booking_availability_rules where workspace_id = ws.id and staff_profile_id = p_id;
  insert into public.booking_availability_rules (workspace_id, client_id, project_id, staff_profile_id, weekday, start_local, end_local)
  select ws.id, ws.client_id, ws.project_id, p_id, h.weekday, h.start_local, h.end_local from pg_temp.nxq_person_hours h;
  return jsonb_build_object('ok', true, 'ranges', n);
end;
$$;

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
  where public.nxq_booking_person_in_hours(w.id, st.id, f.slot_start, f.slot_end)
    and not public.nxq_booking_person_busy(w.id, st.id, f.slot_start - make_interval(mins => sv.bb), f.slot_end + make_interval(mins => sv.ba))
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
  perform pg_advisory_xact_lock(hashtext('nxq-person-' || st.id::text));
  if length(clean_key) = 0 or not exists (select 1 from public.booking_appointment_requests q where q.workspace_id = ws.id and q.idempotency_key = clean_key) then
    if coalesce(btrim(website_value), '') = '' and (
      not public.nxq_booking_person_in_hours(ws.id, st.id, requested_start_value, requested_start_value + make_interval(mins => sv.duration_minutes))
      or public.nxq_booking_person_busy(ws.id, st.id, requested_start_value - make_interval(mins => sv.buffer_before_minutes), requested_start_value + make_interval(mins => sv.duration_minutes + sv.buffer_after_minutes))
    ) then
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

revoke all on function public.get_my_booking_staff_hours(uuid) from public, anon;
revoke all on function public.set_my_booking_staff_hours(uuid, jsonb) from public, anon;
grant execute on function public.get_my_booking_staff_hours(uuid) to authenticated;
grant execute on function public.set_my_booking_staff_hours(uuid, jsonb) to authenticated;

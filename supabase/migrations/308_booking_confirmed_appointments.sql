-- 308: promoted from draft 21 on 2026-12-11 (owner approved in chat); NOT applied until the guarded staging run; needs btree_gist on the hosted database: confirmed booking appointments that can never overlap (design: docs/W4_BOOKING_REVIEW.md, decision D8 = approval-first).
-- ADDITIVE: one new table and three functions. It does NOT change booking_appointment_requests, its guard (migration 188) or any existing function.
-- A visitor's request stays a request. When the business confirms it, a row is written here, and the DATABASE refuses an overlap for the same resource (a staff member, or the whole business when there is one shared resource), even when two confirmations land at the same instant.
-- Each row blocks the appointment PLUS the service's buffer minutes. Back-to-back (one ends exactly when the next starts) is allowed. Different staff at the same time is allowed. Cancelling frees the slot.
-- Erasing a request's contact data (the existing privacy delete) does NOT free the slot: the link to the request is set to null, the times stay.
-- NOT covered yet: services with more than one place (capacity above 1, like a class) are refused; free-time lists for visitors; reminders; showing 'confirmed' on the request itself (the 188 guard only allows that with provider evidence, so a later, separate, gated change must teach it about manual confirmation).
-- GATED to apply: needs the btree_gist extension on the hosting plan (works on local Postgres 16; hosted plan not yet checked, see docs/UNVERIFIED_FACTS.md).

create extension if not exists btree_gist;

create table if not exists public.booking_confirmed_appointments (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  client_id uuid not null,
  project_id uuid not null,
  request_id uuid references public.booking_appointment_requests(id) on delete set null,
  service_definition_id uuid,
  resource_id uuid not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  blocked_during tstzrange not null,
  status text not null default 'confirmed' check (status in ('confirmed','cancelled')),
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (workspace_id, client_id, project_id) references public.booking_workspaces(id, client_id, project_id) on delete cascade,
  check (ends_at > starts_at),
  check (not isempty(blocked_during) and lower(blocked_during) <= starts_at and upper(blocked_during) >= ends_at),
  exclude using gist (workspace_id with =, resource_id with =, blocked_during with &&) where (status = 'confirmed')
);
create unique index if not exists booking_confirmed_one_per_request on public.booking_confirmed_appointments (request_id) where status = 'confirmed' and request_id is not null;
create index if not exists booking_confirmed_lookup on public.booking_confirmed_appointments (workspace_id, starts_at);

alter table public.booking_confirmed_appointments enable row level security;
revoke all on public.booking_confirmed_appointments from public, anon, authenticated;
grant select on public.booking_confirmed_appointments to authenticated;
create policy booking_confirmed_own_or_owner_read on public.booking_confirmed_appointments for select to authenticated using (client_id = public.current_client_id() or public.is_nxq_owner());

-- Confirm a request. The business confirms only its own requests. Same request twice returns the first result (nothing is written twice).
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
  begin
    insert into public.booking_confirmed_appointments (workspace_id, client_id, project_id, request_id, service_definition_id, resource_id, starts_at, ends_at, blocked_during)
    values (ws.id, ws.client_id, ws.project_id, req.id, req.service_definition_id, res, req.requested_start_at, req.requested_end_at,
            tstzrange(req.requested_start_at - make_interval(mins => coalesce(svc.buffer_before_minutes, 0)), req.requested_end_at + make_interval(mins => coalesce(svc.buffer_after_minutes, 0)), '[)'))
    returning id into new_id;
  exception when exclusion_violation then
    raise exception 'That time is already taken for this person.';
  end;
  return jsonb_build_object('ok', true, 'appointment_id', new_id, 'repeated', false);
end;
$$;

-- Cancel a confirmed appointment (frees its time). Cancelling twice is fine.
create or replace function public.cancel_my_booking_appointment(p_appointment_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  ws public.booking_workspaces%rowtype;
  changed integer;
begin
  ws := public.nxq_my_booking_workspace();
  if ws.id is null then raise exception 'Set up booking first.'; end if;
  if not exists (select 1 from public.booking_confirmed_appointments where id = p_appointment_id and workspace_id = ws.id) then raise exception 'Appointment not found.'; end if;
  update public.booking_confirmed_appointments set status = 'cancelled', cancelled_at = now() where id = p_appointment_id and workspace_id = ws.id and status = 'confirmed';
  get diagnostics changed = row_count;
  return jsonb_build_object('ok', true, 'changed', changed > 0);
end;
$$;

-- What visitors may see of taken time: only the blocked time ranges of the SHARED-BUSINESS calendar of a PUBLIC, ready business, for at most 31 days.
-- No names, no contact data, no request ids, and no internal ids at all (not even a staff or business id). Appointments booked for a named staff member are not shown here:
-- the public form has no staff picker yet, so the visitor list works on the shared calendar only (draft 22 does the same). A later per-person list should be a separate function keyed by the public staff key.
create or replace function public.get_public_booking_busy(p_slug text, p_from timestamptz, p_to timestamptz)
returns table (busy_from timestamptz, busy_until timestamptz)
language sql
security definer
stable
set search_path = public
as $$
  select lower(a.blocked_during), upper(a.blocked_during)
  from public.booking_workspaces w
  join public.booking_confirmed_appointments a on a.workspace_id = w.id and a.resource_id = w.id and a.status = 'confirmed'
  where w.public_slug = lower(btrim(coalesce(p_slug, ''))) and w.public_enabled and w.status = 'ready' and public.nxq_booking_client_ok(w.client_id)
    and p_from is not null and p_to is not null and p_to > p_from and p_to - p_from <= interval '31 days'
    and a.blocked_during && tstzrange(p_from, p_to, '[)')
  order by 1;
$$;

revoke all on function public.confirm_my_booking_request(uuid, uuid) from public, anon;
revoke all on function public.cancel_my_booking_appointment(uuid) from public, anon;
grant execute on function public.confirm_my_booking_request(uuid, uuid) to authenticated;
grant execute on function public.cancel_my_booking_appointment(uuid) to authenticated;
revoke all on function public.get_public_booking_busy(text, timestamptz, timestamptz) from public;
grant execute on function public.get_public_booking_busy(text, timestamptz, timestamptz) to anon, authenticated;

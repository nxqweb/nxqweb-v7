-- 318 (manage my booking): promoted from draft 31 on 2026-12-17 (owner approved in chat). NOT applied until the guarded staging run. A visitor can look up their own request and cancel it, using the request code they were given plus the email they used.
-- No table change. Two public functions. Anything that does not match (wrong code, wrong email, wrong business address) gets the SAME "not found" answer, so nobody can probe for codes.
-- What a visitor learns: the service name, the start time, the plain status. Never the business's notes, never contact details, never any internal id.
-- Moving a booking is "cancel, then ask again": it keeps the approval-first rule (D8) and needs no new function.

create or replace function public.lookup_my_public_booking(p_slug text, p_code text, p_email text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  req public.booking_appointment_requests%rowtype;
  svc text;
  label text;
  has_appt boolean;
begin
  select q.* into req
  from public.booking_appointment_requests q
  join public.booking_workspaces w on w.id = q.workspace_id
  where w.public_slug = lower(btrim(coalesce(p_slug, '')))
    and q.request_code = upper(btrim(coalesce(p_code, '')))
    and q.contact_email is not null and lower(q.contact_email) = lower(btrim(coalesce(p_email, '')));
  if req.id is null then return jsonb_build_object('found', false); end if;
  select s.name into svc from public.booking_service_definitions s where s.id = req.service_definition_id;
  select exists (select 1 from public.booking_confirmed_appointments a where a.request_id = req.id and a.status = 'confirmed') into has_appt;
  label := case
    when req.status in ('cancelled') then 'Cancelled'
    when req.status = 'declined' then 'Not accepted'
    when has_appt then 'Confirmed'
    when req.status in ('requested', 'needs_review') then 'Waiting for the business'
    else 'Finished' end;
  return jsonb_build_object(
    'found', true,
    'service', coalesce(svc, ''),
    'starts_at', req.requested_start_at,
    'timezone', req.timezone,
    'status_label', label,
    'can_cancel', req.status in ('requested', 'needs_review') and req.requested_start_at > now()
  );
end;
$$;

create or replace function public.cancel_my_public_booking(p_slug text, p_code text, p_email text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  req public.booking_appointment_requests%rowtype;
begin
  select q.* into req
  from public.booking_appointment_requests q
  join public.booking_workspaces w on w.id = q.workspace_id
  where w.public_slug = lower(btrim(coalesce(p_slug, '')))
    and q.request_code = upper(btrim(coalesce(p_code, '')))
    and q.contact_email is not null and lower(q.contact_email) = lower(btrim(coalesce(p_email, '')))
  for update of q;
  if req.id is null then raise exception 'We could not find that booking. Check the code and the email you used.'; end if;
  if req.status = 'cancelled' then return jsonb_build_object('ok', true, 'status_label', 'Cancelled'); end if;
  if req.status not in ('requested', 'needs_review') then raise exception 'This booking cannot be cancelled here. Please contact the business.'; end if;
  if req.requested_start_at <= now() then raise exception 'This booking has already started. Please contact the business.'; end if;
  update public.booking_appointment_requests
  set status = 'cancelled', metadata = jsonb_set(metadata, '{cancelled_by}', '"customer"'::jsonb, true), updated_at = now()
  where id = req.id;
  -- a confirmed appointment for this request is released in the same transaction, so the time is free again at once
  update public.booking_confirmed_appointments set status = 'cancelled', cancelled_at = now()
  where request_id = req.id and status = 'confirmed';
  return jsonb_build_object('ok', true, 'status_label', 'Cancelled');
end;
$$;

revoke all on function public.lookup_my_public_booking(text, text, text) from public;
revoke all on function public.cancel_my_public_booking(text, text, text) from public;
grant execute on function public.lookup_my_public_booking(text, text, text) to anon, authenticated;
grant execute on function public.cancel_my_public_booking(text, text, text) to anon, authenticated;

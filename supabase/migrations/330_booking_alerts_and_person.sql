-- 330 (booking alerts and the picked person): promoted from draft 50 on 2026-12-24 (owner said yes in chat). NOT applied until the guarded staging run.
-- The business hears about new and cancelled booking requests, and sees which person the customer picked. Written 2026-12-23.
--  * nxq_booking_request_alert (new trigger function, two triggers): one portal message for a new request, one when the CUSTOMER cancels. The message holds the service and the
--    time, never the customer's name or contact details, so deleting a request still erases them everywhere. At most 20 an hour per business, so a burst cannot bury the portal.
--    A message that cannot be written never stops the booking itself.
--  * list_my_booking_requests: same as migration 283 plus staff_name (the person picked, or null) and confirmed (true when a confirmed appointment belongs to it).
--  * nxq_booking_setup_json: same as migration 283, but a confirmed request no longer counts as "new".
-- Undo: drop the two triggers and the trigger function, and run the two function texts from migration 283 again.

create or replace function public.nxq_booking_request_alert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  service_name text;
  when_text text;
begin
  if tg_op = 'UPDATE' and (new.status is distinct from 'cancelled' or old.status is not distinct from 'cancelled' or new.metadata ->> 'cancelled_by' is distinct from 'customer') then
    return null;
  end if;
  if (select count(*) from public.notification_deliveries n where n.client_id = new.client_id and n.template_key in ('booking_request_new', 'booking_request_cancelled') and n.created_at > now() - interval '1 hour') >= 20 then
    return null;
  end if;
  select s.name into service_name from public.booking_service_definitions s where s.id = new.service_definition_id;
  when_text := to_char(new.requested_start_at at time zone coalesce(new.timezone, 'UTC'), 'FMDay, FMMonth FMDD at FMHH12:MI AM');
  insert into public.notification_deliveries(client_id, project_id, channel, recipient_kind, template_key, subject, body, priority, metadata)
  values (new.client_id, new.project_id, 'in_app', 'client',
    case when tg_op = 'INSERT' then 'booking_request_new' else 'booking_request_cancelled' end,
    case when tg_op = 'INSERT' then 'New appointment request' else 'A customer cancelled' end,
    case when tg_op = 'INSERT'
      then 'Someone asked for ' || coalesce(service_name, 'an appointment') || ' on ' || when_text || '. Open Appointment requests to answer them.'
      else coalesce(service_name, 'An appointment') || ' on ' || when_text || ' was cancelled by the customer. That time is free again.' end,
    'high', jsonb_build_object('booking_request_id', new.id));
  return null;
exception when others then
  return null; -- a booking must never fail because of its message
end;
$$;
revoke all on function public.nxq_booking_request_alert() from public, anon, authenticated;

drop trigger if exists nxq_booking_request_alert_new on public.booking_appointment_requests;
create trigger nxq_booking_request_alert_new after insert on public.booking_appointment_requests
  for each row execute function public.nxq_booking_request_alert();
drop trigger if exists nxq_booking_request_alert_cancelled on public.booking_appointment_requests;
create trigger nxq_booking_request_alert_cancelled after update of status on public.booking_appointment_requests
  for each row execute function public.nxq_booking_request_alert();

create or replace function public.nxq_booking_setup_json(workspace_id_value uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'has_workspace', true,
    'status', w.status,
    'timezone', w.timezone,
    'public_slug', w.public_slug,
    'public_enabled', w.public_enabled,
    'display_name', w.display_name,
    'intro', w.intro,
    'minimum_lead_minutes', w.minimum_lead_minutes,
    'maximum_advance_days', w.maximum_advance_days,
    'cancellation_policy', w.cancellation_policy,
    'services', coalesce((select jsonb_agg(jsonb_build_object('service_key', s.service_key, 'name', s.name, 'duration_minutes', s.duration_minutes, 'active', s.active) order by s.created_at) from public.booking_service_definitions s where s.workspace_id = w.id), '[]'::jsonb),
    'hours', coalesce((select jsonb_agg(jsonb_build_object('weekday', r.weekday, 'start', to_char(r.start_local, 'HH24:MI'), 'end', to_char(r.end_local, 'HH24:MI')) order by r.weekday, r.start_local) from public.booking_availability_rules r where r.workspace_id = w.id and r.staff_profile_id is null and r.active), '[]'::jsonb),
    'new_requests', (select count(*) from public.booking_appointment_requests q where q.workspace_id = w.id and q.status = 'requested'
      and not exists (select 1 from public.booking_confirmed_appointments a where a.request_id = q.id and a.status = 'confirmed'))
  )
  from public.booking_workspaces w where w.id = workspace_id_value
$$;
revoke all on function public.nxq_booking_setup_json(uuid) from public, anon, authenticated;

create or replace function public.list_my_booking_requests(status_value text default null, limit_value integer default 50)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  workspace public.booking_workspaces%rowtype;
  wanted text := nullif(btrim(coalesce(status_value, '')), '');
begin
  workspace := public.nxq_my_booking_workspace();
  if workspace.id is null then return '[]'::jsonb; end if;
  if wanted is not null and wanted not in ('requested', 'needs_review', 'declined', 'cancelled') then raise exception 'Unknown request filter.'; end if;
  return coalesce((
    select jsonb_agg(row_json order by created_at desc) from (
      select q.created_at, jsonb_build_object(
        'id', q.id, 'request_code', q.request_code, 'status', q.status,
        'service_name', s.name, 'requested_start_at', q.requested_start_at, 'requested_end_at', q.requested_end_at, 'timezone', q.timezone,
        'contact_name', q.contact_name, 'contact_email', q.contact_email, 'contact_phone', q.contact_phone, 'notes', q.notes,
        'owner_note', q.metadata ->> 'owner_note', 'created_at', q.created_at,
        'staff_name', (select p.display_name from public.booking_staff_profiles p where p.id = q.staff_profile_id and p.workspace_id = q.workspace_id),
        'confirmed', exists (select 1 from public.booking_confirmed_appointments a where a.request_id = q.id and a.status = 'confirmed')) as row_json
      from public.booking_appointment_requests q
      left join public.booking_service_definitions s on s.id = q.service_definition_id
      where q.workspace_id = workspace.id and (wanted is null or q.status = wanted)
      order by q.created_at desc
      limit least(greatest(coalesce(limit_value, 50), 1), 200)
    ) latest
  ), '[]'::jsonb);
end;
$$;
revoke all on function public.list_my_booking_requests(text, integer) from public, anon;
grant execute on function public.list_my_booking_requests(text, integer) to authenticated;

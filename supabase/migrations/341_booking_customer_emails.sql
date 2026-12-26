-- 341 (promoted from draft 72, owner yes; NOT applied until the guarded staging run). Emails need dispatch-notifications deployed (same commit) and the owner's email switch on.
-- A person who asks for an appointment never heard back from the website. Now they get one short email when the BUSINESS answers: confirmed, not accepted, or cancelled.
--   * Nothing is ever sent because somebody filled in the form, so the form cannot be used to send mail to a stranger. No words a visitor typed are in the email.
--   * The address is not copied: the queue row only holds the id of the request, and the sender reads the address at the last moment. A deleted request is never emailed.
--   * An answer waits three minutes, so a wrong click can be put right. At most 40 a day per business and 4 per request.
--   * Each business can switch it off. Both pages only promise an email while the sender really sends them (nxq_booking_emails_work).
-- Undo: drop the two triggers and the functions, and the column email_customers.
alter table public.booking_workspaces add column if not exists email_customers boolean not null default true;

-- The sender writes in its heartbeat whether email is switched on. No sign of life for half an hour counts as off.
create or replace function public.nxq_booking_emails_work(target_workspace_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.booking_workspaces w join public.clients c on c.id = w.client_id where w.id = target_workspace_id and w.email_customers and not c.qa_only)
     and exists (select 1 from public.automation_worker_heartbeats h where h.worker_key = 'dispatch-notifications' and h.metadata->>'email_on' = 'true' and h.heartbeat_at > now() - interval '30 minutes')
$$;
revoke all on function public.nxq_booking_emails_work(uuid) from public, anon, authenticated, service_role;

create or replace function public.get_my_booking_customer_emails()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare ws public.booking_workspaces%rowtype := public.nxq_my_booking_workspace();
begin
  if ws.id is null then raise exception 'Set up booking first.'; end if;
  return jsonb_build_object('on', ws.email_customers, 'working', public.nxq_booking_emails_work(ws.id));
end;
$$;

create or replace function public.set_my_booking_customer_emails(enabled_value boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare ws public.booking_workspaces%rowtype := public.nxq_my_booking_workspace();
begin
  if ws.id is null then raise exception 'Set up booking first.'; end if;
  if enabled_value is null then raise exception 'Choose on or off.'; end if;
  update public.booking_workspaces set email_customers = enabled_value, updated_at = now() where id = ws.id;
  if not enabled_value then
    update public.notification_deliveries set status = 'cancelled', updated_at = now() where client_id = ws.client_id and template_key like 'booking\_customer\_%' and status = 'queued';
  end if;
  return public.get_my_booking_customer_emails();
end;
$$;

-- What the public page may promise. An unknown or closed page simply says no.
create or replace function public.get_public_booking_emails(slug_value text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select public.nxq_booking_emails_work(w.id) from public.booking_workspaces w
                    where w.public_slug = lower(btrim(coalesce(slug_value, ''))) and w.public_enabled and public.nxq_booking_client_ok(w.client_id)), false)
$$;

create or replace function public.nxq_email_booking_customer(target_request_id uuid, answer text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare r public.booking_appointment_requests%rowtype; ws public.booking_workspaces%rowtype; service_name text; when_text text; business text; lead text;
begin
  -- A newer answer replaces one that has not gone out yet.
  update public.notification_deliveries set status = 'cancelled', updated_at = now()
   where client_id = (select client_id from public.booking_appointment_requests where id = target_request_id) and template_key like 'booking\_customer\_%' and status = 'queued'
     and metadata->>'booking_request_id' = target_request_id::text and not (answer is not null and template_key = 'booking_customer_' || answer);
  if answer is null then return; end if;
  select * into r from public.booking_appointment_requests where id = target_request_id;
  if r.id is null or r.contact_email is null or r.requested_start_at <= now() then return; end if;
  select * into ws from public.booking_workspaces where id = r.workspace_id;
  if not public.nxq_booking_emails_work(ws.id) or not public.nxq_booking_client_ok(r.client_id) then return; end if;
  if exists (select 1 from public.notification_deliveries n where n.client_id = r.client_id and n.template_key = 'booking_customer_' || answer and n.metadata->>'booking_request_id' = r.id::text and n.status = 'queued') then return; end if;
  if (select count(*) from public.notification_deliveries n where n.client_id = r.client_id and n.template_key like 'booking\_customer\_%' and n.status <> 'cancelled' and n.created_at > now() - interval '1 day') >= 40
     or (select count(*) from public.notification_deliveries n where n.client_id = r.client_id and n.template_key like 'booking\_customer\_%' and n.status <> 'cancelled' and n.metadata->>'booking_request_id' = r.id::text) >= 4 then return; end if;
  select s.name into service_name from public.booking_service_definitions s where s.id = r.service_definition_id;
  business := coalesce(nullif(btrim(ws.display_name), ''), (select nullif(btrim(c.business_name), '') from public.clients c where c.id = r.client_id), 'The business');
  when_text := to_char(r.requested_start_at at time zone coalesce(r.timezone, 'UTC'), 'FMDay, FMMonth FMDD, YYYY at FMHH12:MI AM') || ' (' || replace(coalesce(r.timezone, 'UTC'), '_', ' ') || ' time)';
  lead := case answer
    when 'confirmed' then business || ' confirmed your appointment.'
    when 'declined' then business || ' could not accept the time you asked for. You are welcome to ask for another one on their booking page.'
    else business || ' cancelled this appointment. You are welcome to ask for another time on their booking page.' end;
  insert into public.notification_deliveries(client_id, project_id, channel, recipient_kind, template_key, subject, body, priority, run_after, metadata)
  values (r.client_id, r.project_id, 'email', 'lead', 'booking_customer_' || answer,
    case answer when 'confirmed' then 'Your appointment is confirmed' when 'declined' then 'About the time you asked for' else 'Your appointment is cancelled' end,
    lead || E'\n\nWhat: ' || coalesce(service_name, 'Appointment') || E'\nWhen: ' || when_text || E'\nRequest code: ' || r.request_code
      || case when answer = 'confirmed' then E'\n\nYou can check or cancel it on their booking page with this code and your email address.' else '' end
      || E'\n\nPlease do not reply to this email. If you have a question, contact ' || business || ' directly. If you did not ask for an appointment, you can ignore this email.',
    'high', now() + interval '3 minutes', jsonb_build_object('booking_request_id', r.id));
end;
$$;
revoke all on function public.nxq_email_booking_customer(uuid, text) from public, anon, authenticated, service_role;

create or replace function public.nxq_booking_answer_email()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare by_customer boolean;
begin
  if tg_table_name = 'booking_confirmed_appointments' then
    if new.request_id is null then return null; end if;
    if tg_op = 'INSERT' then perform public.nxq_email_booking_customer(new.request_id, 'confirmed'); return null; end if;
    -- The request itself was already declined or cancelled in this same step: that answer is on its way, or the customer cancelled and knows.
    if exists (select 1 from public.booking_appointment_requests q where q.id = new.request_id and q.status in ('declined', 'cancelled')) then return null; end if;
    perform public.nxq_email_booking_customer(new.request_id, 'cancelled');
    return null;
  end if;
  by_customer := new.status = 'cancelled' and new.metadata->>'cancelled_by' = 'customer';
  perform public.nxq_email_booking_customer(new.id, case when by_customer then null when new.status in ('declined', 'cancelled') then new.status end);
  return null;
exception when others then return null; -- an answer must never fail because of its email
end;
$$;
revoke all on function public.nxq_booking_answer_email() from public, anon, authenticated, service_role;

drop trigger if exists nxq_booking_answer_email_confirmed on public.booking_confirmed_appointments;
create trigger nxq_booking_answer_email_confirmed after insert on public.booking_confirmed_appointments for each row when (new.status = 'confirmed') execute function public.nxq_booking_answer_email();
drop trigger if exists nxq_booking_answer_email_cancelled on public.booking_confirmed_appointments;
create trigger nxq_booking_answer_email_cancelled after update of status on public.booking_confirmed_appointments for each row when (new.status = 'cancelled' and old.status = 'confirmed') execute function public.nxq_booking_answer_email();
drop trigger if exists nxq_booking_answer_email_request on public.booking_appointment_requests;
create trigger nxq_booking_answer_email_request after update of status on public.booking_appointment_requests for each row when (new.status is distinct from old.status) execute function public.nxq_booking_answer_email();

revoke all on function public.get_my_booking_customer_emails(), public.set_my_booking_customer_emails(boolean), public.get_public_booking_emails(text) from public, anon, authenticated, service_role;
grant execute on function public.get_my_booking_customer_emails(), public.set_my_booking_customer_emails(boolean) to authenticated;
grant execute on function public.get_public_booking_emails(text) to anon, authenticated;

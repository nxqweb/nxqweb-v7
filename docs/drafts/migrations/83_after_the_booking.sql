-- DRAFT 83 (2026-12-26, NOT applied): what happens to an appointment after it is confirmed. One new column, two new functions, small additions to five.
-- 1. Move: the business gives a confirmed appointment another time in one step. The new time is checked like any other, so nothing can overlap, and the customer hears it when emails to
--    customers are on. Until now the business had to cancel, and the customer had to ask again from the start.
-- 2. Came or did not come: written down after the start time. Somebody who did not come is not on the list of people to ask for a review.
-- 3. When the business cancels a confirmed appointment, the request is cancelled with it. Until now it went back to "new", and the customer who looked it up read "Waiting for the business".
-- 4. A request the customer once cancelled and the business opened again no longer counts as cancelled by the customer the next time, so the customer does hear about that.
-- The booking page works with and without this: it shows the new buttons only when the new column is there. No server function has to be deployed for it.

alter table public.booking_confirmed_appointments add column if not exists visit_outcome text check (visit_outcome in ('came', 'no_show'));
comment on column public.booking_confirmed_appointments.visit_outcome is 'Written down by the business after the start time. Empty: nothing noted.';

-- ---------------------------------------------------------------------------------------------------------------------------- the email about a new time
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
     and metadata->>'booking_request_id' = target_request_id::text and not (answer is not null and template_key = 'booking_customer_' || answer and answer <> 'moved' and coalesce(metadata->>'moved', '') <> 'true');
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
    when 'moved' then business || ' moved your appointment to a new time. If it does not suit you, please contact them.'
    when 'declined' then business || ' could not accept the time you asked for. You are welcome to ask for another one on their booking page.'
    else business || ' cancelled this appointment. You are welcome to ask for another time on their booking page.' end;
  insert into public.notification_deliveries(client_id, project_id, channel, recipient_kind, template_key, subject, body, priority, run_after, metadata)
  values (r.client_id, r.project_id, 'email', 'lead', 'booking_customer_' || case answer when 'moved' then 'confirmed' else answer end, -- the sender knows this name; "moved" is noted beside it
    case answer when 'confirmed' then 'Your appointment is confirmed' when 'moved' then 'Your appointment has a new time' when 'declined' then 'About the time you asked for' else 'Your appointment is cancelled' end,
    lead || E'\n\nWhat: ' || coalesce(service_name, 'Appointment') || case when answer = 'moved' then E'\nNew time: ' else E'\nWhen: ' end || when_text || E'\nRequest code: ' || r.request_code
      || case when answer in ('confirmed', 'moved') then E'\n\nYou can check or cancel it on their booking page with this code and your email address.' else '' end
      || E'\n\nPlease do not reply to this email. If you have a question, contact ' || business || ' directly. If you did not ask for an appointment, you can ignore this email.',
    'high', now() + interval '3 minutes', jsonb_build_object('booking_request_id', r.id) || case when answer = 'moved' then '{"moved": "true"}'::jsonb else '{}'::jsonb end);
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------------- another time
create or replace function public.move_my_booking_appointment(p_appointment_id uuid, p_starts_at timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  ws public.booking_workspaces%rowtype;
  appt public.booking_confirmed_appointments%rowtype;
  shift interval;
  moved boolean := false;
begin
  ws := public.nxq_my_booking_workspace();
  if ws.id is null then raise exception 'Set up booking first.'; end if;
  select * into appt from public.booking_confirmed_appointments where id = p_appointment_id and workspace_id = ws.id and status = 'confirmed' for update;
  if appt.id is null then raise exception 'Appointment not found.'; end if;
  if p_starts_at is null or p_starts_at <= now() then raise exception 'That time has already passed.'; end if;
  if p_starts_at > now() + interval '400 days' then raise exception 'That time is too far ahead.'; end if;
  if p_starts_at = appt.starts_at then return jsonb_build_object('ok', true, 'changed', false, 'customer_emailed', false); end if;
  shift := p_starts_at - appt.starts_at; -- the length and the time kept free around it stay the same
  -- The business may choose a time outside its opening hours, but never one that is taken. A person keeps their own calendar; on the shared one the first free place gets it.
  for lane in 1 .. (case when exists (select 1 from public.booking_staff_profiles s where s.id = appt.resource_id) then 1 else ws.parallel_slots end) loop
    begin
      update public.booking_confirmed_appointments
      set starts_at = appt.starts_at + shift, ends_at = appt.ends_at + shift, blocked_during = tstzrange(lower(appt.blocked_during) + shift, upper(appt.blocked_during) + shift, '[)'), visit_outcome = null,
          resource_id = case when exists (select 1 from public.booking_staff_profiles s where s.id = appt.resource_id) then appt.resource_id else public.nxq_booking_lane(ws.id, lane) end
      where id = appt.id;
      moved := true;
      exit;
    exception when exclusion_violation then null;
    end;
  end loop;
  if not moved then raise exception 'That time is already taken for this person.'; end if;
  if appt.request_id is not null then
    -- The request carries the time everywhere else: the customer's own page, the lists and the emails.
    update public.booking_appointment_requests
    set requested_start_at = appt.starts_at + shift, requested_end_at = appt.ends_at + shift,
        metadata = jsonb_set(metadata, '{first_asked_for}', coalesce(metadata->'first_asked_for', to_jsonb(requested_start_at)), true)
    where id = appt.request_id and workspace_id = ws.id;
    begin perform public.nxq_email_booking_customer(appt.request_id, 'moved'); exception when others then null; end; -- a move must never fail because of its email
  end if;
  return jsonb_build_object('ok', true, 'changed', true, 'customer_emailed', exists (
    select 1 from public.notification_deliveries n where n.client_id = ws.client_id and n.template_key = 'booking_customer_confirmed' and n.status = 'queued'
      and n.metadata->>'booking_request_id' = appt.request_id::text and n.metadata->>'moved' = 'true'));
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------------- came, or did not come
create or replace function public.mark_my_booking_visit(p_appointment_id uuid, p_outcome text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  ws public.booking_workspaces%rowtype;
  appt public.booking_confirmed_appointments%rowtype;
begin
  ws := public.nxq_my_booking_workspace();
  if ws.id is null then raise exception 'Set up booking first.'; end if;
  if p_outcome is not null and p_outcome not in ('came', 'no_show') then raise exception 'Choose came or did not come.'; end if;
  select * into appt from public.booking_confirmed_appointments where id = p_appointment_id and workspace_id = ws.id and status = 'confirmed' for update;
  if appt.id is null then raise exception 'Appointment not found.'; end if;
  if appt.starts_at > now() then raise exception 'This appointment has not started yet.'; end if;
  update public.booking_confirmed_appointments set visit_outcome = p_outcome where id = appt.id;
  return jsonb_build_object('ok', true, 'outcome', p_outcome);
end;
$$;

revoke all on function public.move_my_booking_appointment(uuid, timestamptz), public.mark_my_booking_visit(uuid, text) from public, anon;
grant execute on function public.move_my_booking_appointment(uuid, timestamptz), public.mark_my_booking_visit(uuid, text) to authenticated;
insert into public.client_staff_actions(action, area, level, label) values
  ('move_my_booking_appointment', 'bookings', 'change', 'Moved an appointment'),
  ('mark_my_booking_visit', 'bookings', 'change', 'Noted if a customer came')
on conflict (action) do nothing;

-- ---------------------------------------------------------------------------------------------------------------------------- existing functions, one addition each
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
  -- The request goes with it, first, so the customer hears it once and reads "Cancelled" when they look. "Mark new" still opens it again.
  update public.booking_appointment_requests q set status = 'cancelled', metadata = q.metadata - 'cancelled_by'
  where q.workspace_id = ws.id and q.status in ('requested', 'needs_review')
    and q.id = (select a.request_id from public.booking_confirmed_appointments a where a.id = p_appointment_id and a.workspace_id = ws.id and a.status = 'confirmed');
  update public.booking_confirmed_appointments set status = 'cancelled', cancelled_at = now() where id = p_appointment_id and workspace_id = ws.id and status = 'confirmed';
  get diagnostics changed = row_count;
  return jsonb_build_object('ok', true, 'changed', changed > 0);
end;
$$;

create or replace function public.update_my_booking_request(request_id_value uuid, status_value text, owner_note_value text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  workspace public.booking_workspaces%rowtype;
  clean_note text := nullif(btrim(coalesce(owner_note_value, '')), '');
  changed integer;
begin
  workspace := public.nxq_my_booking_workspace();
  if workspace.id is null then raise exception 'Set up booking first.'; end if;
  if status_value is null or status_value not in ('requested', 'needs_review', 'declined', 'cancelled') then raise exception 'You can mark a request as new, in progress, declined or cancelled.'; end if;
  if clean_note is not null and (length(clean_note) > 500 or clean_note ~ '[<>]' or public.nxq_booking_bad_chars(clean_note, true)) then raise exception 'Your note must be 500 characters or fewer with no < or > characters.'; end if;

  update public.booking_appointment_requests
  set status = status_value,
      metadata = (case when owner_note_value is null then metadata else jsonb_set(metadata, '{owner_note}', to_jsonb(coalesce(clean_note, '')), true) end)
        - (case when status is distinct from status_value then 'cancelled_by' else '' end) -- the business answered, so this step is not the customer's
  where id = request_id_value and workspace_id = workspace.id;
  get diagnostics changed = row_count;
  if changed = 0 then raise exception 'Request not found.'; end if;
  -- declining or cancelling a request frees its time: the linked confirmed appointment is cancelled in the same transaction (owner decision B2, 2026-12-11).
  -- Moving a request to new or in progress never confirms or cancels anything.
  if status_value in ('declined', 'cancelled') then
    update public.booking_confirmed_appointments set status = 'cancelled', cancelled_at = now()
    where request_id = request_id_value and workspace_id = workspace.id and status = 'confirmed';
  end if;
  return jsonb_build_object('ok', true, 'status', status_value);
end;
$$;

create or replace function public.list_my_review_asks()
returns jsonb
language plpgsql
stable security definer
set search_path = public
as $$
declare
  client_uuid uuid := public.current_client_id();
  settings public.client_review_settings%rowtype;
begin
  if client_uuid is null then raise exception 'Client workspace not found.'; end if;
  if not public.client_has_product(client_uuid, 'booking') then return jsonb_build_object('available', false); end if;
  select * into settings from public.client_review_settings where client_id = client_uuid;

  return (
    with ended as (
      select a.id, a.ends_at, w.timezone, q.contact_name, q.contact_email, q.contact_phone, coalesce(s.name, '') as service_name,
             public.nxq_review_contact_keys(client_uuid, q.contact_email, q.contact_phone) as keys
      from public.booking_confirmed_appointments a
      join public.booking_workspaces w on w.id = a.workspace_id
      join public.booking_appointment_requests q on q.id = a.request_id
      left join public.booking_service_definitions s on s.id = a.service_definition_id
      where a.client_id = client_uuid and a.status = 'confirmed' and a.ends_at <= now() and a.ends_at > now() - interval '30 days'
        and q.status not in ('cancelled', 'declined', 'no_show') and a.visit_outcome is distinct from 'no_show'
        and not exists (select 1 from public.client_review_asks k where k.appointment_id = a.id)
    ), open_asks as (
      select e.*, row_number() over (partition by e.keys[1] order by e.ends_at desc, e.id) as nth
      from ended e
      where cardinality(e.keys) > 0
        and not exists (
          select 1 from public.client_review_asks k
          where k.client_id = client_uuid and k.contact_keys && e.keys
            and (k.reason = 'do_not_contact' or (k.outcome = 'asked' and k.marked_at > now() - interval '180 days'))
        )
    ), listed as (
      select * from open_asks where nth = 1 order by ends_at desc, id limit 50
    )
    select jsonb_build_object(
      'available', true,
      'review_url', settings.review_url,
      'business_name', settings.business_name,
      'people', coalesce((select jsonb_agg(jsonb_build_object('appointment_id', l.id, 'name', l.contact_name, 'email', l.contact_email, 'phone', l.contact_phone,
        'service_name', l.service_name, 'ended_at', l.ends_at, 'timezone', l.timezone) order by l.ends_at desc, l.id) from listed l), '[]'::jsonb),
      'recent', coalesce((select jsonb_agg(jsonb_build_object('appointment_id', r.appointment_id, 'outcome', r.outcome, 'reason', r.reason, 'channel', r.channel, 'marked_at', r.marked_at, 'name', r.name) order by r.marked_at desc)
        from (select k.appointment_id, k.outcome, k.reason, k.channel, k.marked_at, q.contact_name as name
              from public.client_review_asks k
              left join public.booking_confirmed_appointments a on a.id = k.appointment_id
              left join public.booking_appointment_requests q on q.id = a.request_id
              where k.client_id = client_uuid order by k.marked_at desc limit 10) r), '[]'::jsonb),
      'asked_last_30_days', (select count(*) from public.client_review_asks k where k.client_id = client_uuid and k.outcome = 'asked' and k.marked_at > now() - interval '30 days')
    )
  );
end;
$$;

create or replace function public.nxq_staff_about(target_client_id uuid, act text, given jsonb)
returns text
language plpgsql
stable security definer
set search_path = public
as $$
declare found_text text; wanted text := coalesce(given->>'order_uuid', given->>'product_uuid', given->>'target_product_id', given->>'target_lead_id', given->>'request_id_value', given->>'p_request_id', given->'product_payload'->>'id');
begin
  if given ? 'order_uuid' then select o.order_number into found_text from public.commerce_orders o where o.client_id = target_client_id and o.id::text = wanted;
  elsif given ? 'variant_uuid' or given ? 'target_variant_id' then
    select p.name into found_text from public.commerce_product_variants v join public.commerce_products p on p.id = v.product_id where v.client_id = target_client_id and v.id::text = coalesce(given->>'variant_uuid', given->>'target_variant_id');
  elsif given ? 'target_lead_id' then select l.lead_code into found_text from public.client_leads l where l.client_id = target_client_id and l.id::text = wanted;
  elsif given ? 'request_id_value' or given ? 'p_request_id' then select b.request_code into found_text from public.booking_appointment_requests b where b.client_id = target_client_id and b.id::text = wanted;
  elsif given ? 'p_appointment_id' then
    select b.request_code into found_text from public.booking_confirmed_appointments a join public.booking_appointment_requests b on b.id = a.request_id where a.client_id = target_client_id and a.id::text = given->>'p_appointment_id';
  elsif given ? 'category_payload' then found_text := given->'category_payload'->>'name';
  else
    found_text := given->'product_payload'->>'name';
    if found_text is null then select p.name into found_text from public.commerce_products p where p.client_id = target_client_id and p.id::text = wanted; end if;
  end if;
  return nullif(left(btrim(coalesce(found_text, '')), 80), '');
end;
$$;

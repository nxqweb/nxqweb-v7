-- 311: promoted from draft 24 on 2026-12-12 (owner approved in chat); NOT applied until the guarded staging run. Finishes "no double booking" (design: docs/W4_BOOKING_GATED_CHANGES_DESIGN.md, G1 and G3; owner decisions B2 = auto-cancel, D8 = approval-first).
-- Depends on 308 (applied and read back on staging). It REPLACES two functions from the applied migration 283, so the apply is gated: read-only validation first, the confirmation phrase, the owner's Approve click.
--   G1 submit_public_booking_request: refuses a time that a confirmed appointment already blocks (buffers included). Everything else in the function is byte-for-byte the 283 text.
--   G3 update_my_booking_request: declining or cancelling a request also cancels its confirmed appointment in the same transaction. Everything else is the 283 text.
-- No table, policy, grant or signature changes. Rollback: re-create the two functions from supabase/migrations/283_booking_requests.sql (no data changes).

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
      metadata = case when owner_note_value is null then metadata else jsonb_set(metadata, '{owner_note}', to_jsonb(coalesce(clean_note, '')), true) end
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
  if exists (
    select 1 from public.booking_confirmed_appointments a
    where a.workspace_id = workspace.id and a.resource_id = workspace.id and a.status = 'confirmed'
      and a.blocked_during && tstzrange(requested_start_value - make_interval(mins => service.buffer_before_minutes), requested_start_value + make_interval(mins => service.duration_minutes + service.buffer_after_minutes), '[)')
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

revoke all on function public.update_my_booking_request(uuid, text, text) from public, anon;
grant execute on function public.update_my_booking_request(uuid, text, text) to authenticated;
revoke all on function public.submit_public_booking_request(text, text, timestamptz, text, text, text, text, text, text) from public;
grant execute on function public.submit_public_booking_request(text, text, timestamptz, text, text, text, text, text, text) to anon, authenticated;

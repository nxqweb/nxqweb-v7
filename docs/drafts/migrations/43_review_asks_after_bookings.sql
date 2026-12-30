-- DRAFT 43 (NOT a real migration, NOT applied): "Who to ask for a review" after a booking.
--
-- Why: the Reviews page (migration 273) has a link, a card and ready-to-send words, but the client still has to remember who to ask. This lists the customers whose
-- confirmed appointment has ended, so the client can send the ready message from their OWN phone or mail app and tick them off.
--
-- Nothing is sent from here. No email or text provider is needed, no visitor is contacted by the platform, and no scheduled job is added (the list is worked out when the page opens).
--
-- Fair-review rules built in (Google's contribution policy bans asking only happy customers and offering anything for a review; checked 2026-12-22):
--  * Every customer with an ended appointment is on the list. There is no rating, mood or "how did it go" field anywhere, so nobody can be filtered by it.
--  * Leaving somebody out needs one of three neutral reasons: did not show up, asked not to be contacted, or not a real customer.
--  * The same person is asked at most once in 180 days, and a person who asked not to be contacted is never listed again.
--
-- What it adds: one small table (row security on, no direct grants) and two functions for the signed-in client.
--   list_my_review_asks()                                       who can be asked now, with the review link and name from migration 273
--   mark_my_review_ask(appointment, outcome, channel, reason)   asked or left out; null outcome undoes the last mark
-- Privacy: names, emails and phone numbers are read from the booking request and never copied. The table keeps only a one-way fingerprint of the contact, so "do not contact me" survives
-- when the request itself is erased. Undo: drop the two functions, the helper and the table.

create table if not exists public.client_review_asks (
  appointment_id uuid primary key references public.booking_confirmed_appointments(id) on delete cascade,
  client_id uuid not null references public.clients(id) on delete cascade,
  outcome text not null check (outcome in ('asked', 'left_out')),
  channel text check (channel is null or channel in ('email', 'text', 'in_person')),
  reason text check (reason is null or reason in ('no_show', 'do_not_contact', 'not_a_customer')),
  contact_keys text[] not null default '{}',
  marked_at timestamptz not null default now(),
  check ((outcome = 'asked' and reason is null and channel is not null) or (outcome = 'left_out' and reason is not null and channel is null))
);
create index if not exists client_review_asks_client_idx on public.client_review_asks (client_id, marked_at desc);

alter table public.client_review_asks enable row level security;
revoke all on table public.client_review_asks from public, anon, authenticated;

-- One-way fingerprints of a contact, different for every client. The mailbox rule is the booking form's own (no +tag, no Gmail dots); phones count by their last 10 digits.
create or replace function public.nxq_review_contact_keys(p_client uuid, p_email text, p_phone text)
returns text[]
language sql
immutable
set search_path = public
as $$
  select array_remove(array[
    case when nullif(btrim(p_email), '') is not null then encode(extensions.digest(p_client::text || '|e|' || public.nxq_booking_email_key(btrim(p_email)), 'sha256'), 'hex') end,
    case when length(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g')) >= 7 then encode(extensions.digest(p_client::text || '|p|' || right(regexp_replace(p_phone, '\D', '', 'g'), 10), 'sha256'), 'hex') end
  ], null)
$$;
revoke all on function public.nxq_review_contact_keys(uuid, text, text) from public, anon, authenticated;

create or replace function public.list_my_review_asks()
returns jsonb
language plpgsql
stable
security definer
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
        and q.status not in ('cancelled', 'declined', 'no_show')
        and to_jsonb(a)->>'visit_outcome' is distinct from 'no_show' -- noted by the business (migration 355); reads as empty while that column is not there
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

create or replace function public.mark_my_review_ask(appointment_uuid uuid, outcome_value text default null, channel_value text default null, reason_value text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  client_uuid uuid := public.current_client_id();
  found_keys text[];
begin
  if client_uuid is null then raise exception 'Client workspace not found.'; end if;

  -- No outcome means "undo my last mark".
  if outcome_value is null then
    delete from public.client_review_asks where appointment_id = appointment_uuid and client_id = client_uuid;
    if not found then raise exception 'That customer was not found.'; end if;
    return public.list_my_review_asks();
  end if;

  if outcome_value not in ('asked', 'left_out') then raise exception 'Choose asked or left out.'; end if;
  if outcome_value = 'asked' and (channel_value is null or channel_value not in ('email', 'text', 'in_person')) then raise exception 'Say how you asked: email, text or in person.'; end if;
  if outcome_value = 'left_out' and (reason_value is null or reason_value not in ('no_show', 'do_not_contact', 'not_a_customer')) then
    raise exception 'Leaving somebody out needs a reason: did not show up, asked not to be contacted, or not a real customer.';
  end if;

  select public.nxq_review_contact_keys(client_uuid, q.contact_email, q.contact_phone) into found_keys
  from public.booking_confirmed_appointments a join public.booking_appointment_requests q on q.id = a.request_id
  where a.id = appointment_uuid and a.client_id = client_uuid and a.status = 'confirmed' and a.ends_at <= now();
  if found_keys is null then raise exception 'That customer was not found.'; end if;

  insert into public.client_review_asks (appointment_id, client_id, outcome, channel, reason, contact_keys)
  values (appointment_uuid, client_uuid, outcome_value, case when outcome_value = 'asked' then channel_value end, case when outcome_value = 'left_out' then reason_value end, found_keys)
  on conflict (appointment_id) do update set outcome = excluded.outcome, channel = excluded.channel, reason = excluded.reason, contact_keys = excluded.contact_keys, marked_at = now();
  return public.list_my_review_asks();
end;
$$;

revoke all on function public.list_my_review_asks() from public, anon;
revoke all on function public.mark_my_review_ask(uuid, text, text, text) from public, anon;
grant execute on function public.list_my_review_asks() to authenticated;
grant execute on function public.mark_my_review_ask(uuid, text, text, text) to authenticated;

comment on table public.client_review_asks is 'Who was asked for a review after a booking, or left out and why. Fingerprints only, no contact details (own-client functions only). Nothing is sent from here.';

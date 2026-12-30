-- DRAFT 84 (NOT a real migration, NOT applied): a business connects a calendar it already uses. Needs draft 60 (receptionist tab) first.
--
-- Why: our own calendar works with nothing connected. A business that lives in Google, Apple or Outlook wants the times it is busy there to block bookings here.
-- Two ways, both tested with made-up answers only (docs/drafts/functions/calendar-connect/):
--   link      the private calendar link every calendar app can make. Needs no key and no approval of anybody. We only read it.
--   account   a sign-in at Google with two small permissions: see WHEN the person is busy, and keep ONE own calendar called "Terium bookings". Needs our Google keys.
--
-- What it adds
--   client_calendar_connections  one row per business and calendar: how it is connected and whether it works. The link or sign-in itself is in Supabase Vault (encrypted), never in the row.
--   client_calendar_signins      one short-lived row while somebody is on Google's sign-in page (a fingerprint of the one-time code, 10 minutes, used once)
--   client_calendar_sent         which of our times are already in the "Terium bookings" calendar, as fingerprints
--   functions for the service role only, plus one read for the business (never the link or the sign-in)
-- Only busy times are kept, never a title, a place or a guest from somebody else's calendar. Disconnecting deletes the secret and every time that came from it, at once.
-- The assistant never asks Google or anybody else: plain code copies the times, and the assistant does not even see them (it only passes on a wish).
-- It switches nothing on and adds no timer: the timer is its own step (see the README of the function).
-- Undo: disconnect every business first (that gives the permission back to Google), then drop the functions, the trigger and the three tables.
-- Test: 84_connected_calendars.test.sql next to this file.

create table if not exists public.client_calendar_connections (
  client_id uuid not null references public.clients(id) on delete cascade,
  source text not null check (source in ('google', 'apple', 'outlook')),
  kind text not null check (kind in ('link', 'account')),
  secret_id uuid not null,
  own_calendar_id text check (own_calendar_id is null or length(own_calendar_id) between 3 and 300),
  status text not null default 'new' check (status in ('new', 'ok', 'failing', 'stopped')),
  problem text check (problem is null or problem in ('gone', 'unreachable', 'not_a_calendar', 'too_big', 'sign_in_again')),
  agreed_version text not null check (length(agreed_version) between 1 and 40),
  agreed_by uuid not null,
  connected_at timestamptz not null default now(),
  last_try_at timestamptz,
  last_ok_at timestamptz,
  next_try_at timestamptz not null default now(),
  failures integer not null default 0,
  busy_count integer not null default 0,
  primary key (client_id, source),
  check (kind = 'link' or source = 'google')
);
create index if not exists client_calendar_connections_due_idx on public.client_calendar_connections (next_try_at) where status <> 'stopped';
create table if not exists public.client_calendar_signins (
  client_id uuid primary key references public.clients(id) on delete cascade,
  user_id uuid not null,
  state_hash text not null unique check (state_hash ~ '^[0-9a-f]{64}$'),
  agreed_version text not null,
  expires_at timestamptz not null
);
create table if not exists public.client_calendar_sent (
  client_id uuid not null,
  source text not null default 'google',
  item_id uuid not null,
  mark text not null check (mark ~ '^[0-9a-f]{32}$'),
  primary key (client_id, source, item_id),
  foreign key (client_id, source) references public.client_calendar_connections (client_id, source) on delete cascade
);
alter table public.client_calendar_connections enable row level security;
alter table public.client_calendar_signins enable row level security;
alter table public.client_calendar_sent enable row level security;
revoke all on table public.client_calendar_connections, public.client_calendar_signins, public.client_calendar_sent from public, anon, authenticated;

-- Whichever way a connection goes (disconnect, a new one, the whole business removed), its secret and the times that came from it go too.
create or replace function public.nxq_calendar_connection_forget()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from vault.secrets where id = old.secret_id;
  delete from public.client_calendar_events where client_id = old.client_id and source = old.source;
  return old;
end;
$$;
drop trigger if exists client_calendar_connections_forget on public.client_calendar_connections;
create trigger client_calendar_connections_forget after delete on public.client_calendar_connections for each row execute function public.nxq_calendar_connection_forget();

create or replace function public.calendar_signin_start(p_client uuid, p_user uuid, p_state_hash text, p_agreed text)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.client_calendar_signins (client_id, user_id, state_hash, agreed_version, expires_at) values (p_client, p_user, p_state_hash, p_agreed, now() + interval '10 minutes')
  on conflict (client_id) do update set user_id = excluded.user_id, state_hash = excluded.state_hash, agreed_version = excluded.agreed_version, expires_at = excluded.expires_at
$$;
-- Uses up the one-time code. Null when it is wrong, old, already used or somebody else's.
create or replace function public.calendar_signin_take(p_client uuid, p_user uuid, p_state_hash text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare agreed text;
begin
  delete from public.client_calendar_signins s where s.client_id = p_client and s.user_id = p_user and s.state_hash = p_state_hash and s.expires_at > now() returning s.agreed_version into agreed;
  return agreed;
end;
$$;

-- Connecting again always starts clean: the old secret and the old times are gone first.
create or replace function public.calendar_connect(p_client uuid, p_user uuid, p_source text, p_kind text, p_secret text, p_agreed text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare secret_uuid uuid;
begin
  if coalesce(length(p_secret), 0) not between 10 and 2048 then raise exception 'The calendar connection was not complete.'; end if;
  perform 1 from public.clients where id = p_client for update;
  if not found then raise exception 'Client workspace not found.'; end if;
  delete from public.client_calendar_connections where client_id = p_client and source = p_source;
  secret_uuid := vault.create_secret(p_secret, 'nxq_calendar_' || p_source || '_' || p_client::text, 'Calendar connection of one client');
  insert into public.client_calendar_connections (client_id, source, kind, secret_id, agreed_version, agreed_by) values (p_client, p_source, p_kind, secret_uuid, p_agreed, p_user);
end;
$$;

-- Hands out connections to look at now, each to one worker only. The failure is counted BEFORE the work: a calendar that crashes the reader waits longer each time instead of coming back forever.
-- With a client given it is "Look again now" from the page: once a minute at most.
create or replace function public.calendar_claim(p_limit integer default 1, p_client uuid default null, p_source text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare answer jsonb;
begin
  if p_client is null then
    update public.client_calendar_connections set status = 'stopped' where failures >= 12 and next_try_at <= now() and status <> 'stopped';
  end if;
  with due as (
    select k.client_id, k.source from public.client_calendar_connections k join public.clients c on c.id = k.client_id and c.status::text not in ('denied', 'archived', 'dormant')
     where case when p_client is null then k.status <> 'stopped' and k.next_try_at <= now()
                else k.client_id = p_client and (p_source is null or k.source = p_source) and (k.last_try_at is null or k.last_try_at < now() - interval '1 minute') end
     order by k.next_try_at limit least(greatest(coalesce(p_limit, 1), 1), 20) for update of k skip locked
  ), taken as (
    update public.client_calendar_connections k set last_try_at = now(), failures = k.failures + 1, next_try_at = now() + least(interval '15 minutes' * power(2, least(k.failures, 7)), interval '1 day')
      from due where k.client_id = due.client_id and k.source = due.source returning k.client_id, k.source, k.kind, k.own_calendar_id, k.secret_id
  )
  select coalesce(jsonb_agg(jsonb_build_object('client_id', t.client_id, 'source', t.source, 'kind', t.kind, 'own_calendar_id', t.own_calendar_id, 'secret', s.decrypted_secret,
           'time_zone', coalesce((select w.timezone from public.booking_workspaces w where w.client_id = t.client_id and w.status <> 'disabled' order by w.created_at limit 1),
                                 (select r.time_zone from public.receptionist_settings r where r.client_id = t.client_id)))), '[]'::jsonb)
    into answer from taken t join vault.decrypted_secrets s on s.id = t.secret_id;
  return answer;
end;
$$;

-- The busy times as they are now. Only what changed is written, so looking every 15 minutes costs next to nothing.
create or replace function public.calendar_store_busy(p_client uuid, p_source text, p_rows jsonb)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare n integer; keys text[];
begin
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) > 2000 then raise exception 'Too many busy times.'; end if;
  perform 1 from public.client_calendar_connections where client_id = p_client and source = p_source for update;
  if not found then return 0; end if; -- disconnected while we were reading: nothing may come back
  select coalesce(array_agg(k), '{}') into keys from (select distinct md5((x->>'s') || '/' || (x->>'e')) as k from jsonb_array_elements(p_rows) x
    where (x->>'e')::timestamptz > (x->>'s')::timestamptz and (x->>'e')::timestamptz <= (x->>'s')::timestamptz + interval '366 days') good;
  delete from public.client_calendar_events e where e.client_id = p_client and e.source = p_source and not (e.external_id = any(keys));
  insert into public.client_calendar_events (client_id, source, external_id, title, starts_at, ends_at, blocks_booking)
    select p_client, p_source, md5((x->>'s') || '/' || (x->>'e')), '', (x->>'s')::timestamptz, (x->>'e')::timestamptz, true from jsonb_array_elements(p_rows) x
     where md5((x->>'s') || '/' || (x->>'e')) = any(keys) on conflict (client_id, source, external_id) do nothing;
  n := cardinality(keys);
  update public.client_calendar_connections set status = 'ok', problem = null, failures = 0, last_ok_at = now(), next_try_at = now() + interval '15 minutes', busy_count = n where client_id = p_client and source = p_source;
  return n;
end;
$$;

-- A look that did not work. The busy times we already know stay, because a free time shown by mistake is worse than a busy one. The business hears about it once.
create or replace function public.calendar_note_problem(p_client uuid, p_source text, p_problem text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare was text; now_is text; app text := case p_source when 'google' then 'Google' when 'apple' then 'Apple' else 'Outlook' end;
begin
  select status into was from public.client_calendar_connections where client_id = p_client and source = p_source for update;
  if not found then return; end if;
  -- A sign-in that was taken back never works again. A link gets three tries, because calendar apps have bad days too.
  update public.client_calendar_connections set problem = p_problem, status = case when p_problem = 'sign_in_again' or (p_problem in ('gone', 'not_a_calendar', 'too_big') and failures >= 3) then 'stopped' else 'failing' end
   where client_id = p_client and source = p_source returning status into now_is;
  if now_is = 'stopped' and was <> 'stopped' then
    begin
      insert into public.notification_deliveries(client_id, channel, recipient_kind, template_key, subject, body, priority, metadata)
      values (p_client, 'in_app', 'client', 'calendar_connection_stopped', 'Your ' || app || ' calendar is no longer connected',
        'We can no longer read your ' || app || ' calendar, so new things there do not block bookings here. Open Receptionist, then Calendar, and connect it again.', 'normal', jsonb_build_object('source', p_source));
    exception when others then null; -- a message that fails must never undo the record
    end;
  end if;
end;
$$;

create or replace function public.calendar_disconnect(p_client uuid, p_source text)
returns void
language sql
security definer
set search_path = public
as $$ delete from public.client_calendar_connections where client_id = p_client and source = p_source $$;
-- The sign-in itself, so the permission can be given back to Google before the row goes.
create or replace function public.calendar_secret(p_client uuid, p_source text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object('kind', k.kind, 'secret', s.decrypted_secret) from public.client_calendar_connections k join vault.decrypted_secrets s on s.id = k.secret_id where k.client_id = p_client and k.source = p_source
$$;

-- A new "Terium bookings" calendar starts empty, so nothing counts as sent yet.
create or replace function public.calendar_set_own(p_client uuid, p_calendar text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.client_calendar_connections set own_calendar_id = p_calendar where client_id = p_client and source = 'google' and kind = 'account';
  delete from public.client_calendar_sent where client_id = p_client and source = 'google';
end;
$$;

-- What the "Terium bookings" calendar still needs: times to write and times to take away. Service names only, never who booked: that stays here.
create or replace function public.calendar_outgoing(p_client uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with ours as (
    select a.id, a.starts_at, a.ends_at, coalesce(d.name, 'Appointment') as title from public.booking_confirmed_appointments a left join public.booking_service_definitions d on d.id = a.service_definition_id
     where a.client_id = p_client and a.status = 'confirmed' and a.ends_at > now() and a.starts_at < now() + interval '180 days'
    union all
    select e.id, e.starts_at, e.ends_at, case when e.source = 'call' then 'Asked by phone, not confirmed' else 'Blocked time' end from public.client_calendar_events e
     where e.client_id = p_client and e.source in ('client', 'call') and e.ends_at > now() and e.starts_at < now() + interval '180 days'
  ), marked as (select o.*, md5(o.title || '/' || o.starts_at::text || '/' || o.ends_at::text) as mark from ours o),
  sent as (select item_id, mark from public.client_calendar_sent where client_id = p_client and source = 'google')
  select jsonb_build_object(
    'write', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'title', m.title, 'starts_at', m.starts_at, 'ends_at', m.ends_at, 'mark', m.mark)), '[]'::jsonb)
                from (select m.* from marked m left join sent s on s.item_id = m.id where s.mark is distinct from m.mark order by m.starts_at limit 100) m),
    -- Past times simply fall out of the list; only a coming one that was cancelled or moved out of reach is taken away.
    'remove', (select coalesce(jsonb_agg(x.item_id), '[]'::jsonb) from (select s.item_id from sent s where not exists (select 1 from marked m where m.id = s.item_id)
                and not exists (select 1 from public.booking_confirmed_appointments a where a.id = s.item_id and a.status = 'confirmed' and a.ends_at <= now()) limit 100) x))
$$;
create or replace function public.calendar_mark_sent(p_client uuid, p_written jsonb, p_removed uuid[])
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (select 1 from public.client_calendar_connections where client_id = p_client and source = 'google' and kind = 'account') then return; end if;
  insert into public.client_calendar_sent (client_id, source, item_id, mark) select p_client, 'google', (x->>'id')::uuid, x->>'mark' from jsonb_array_elements(coalesce(p_written, '[]'::jsonb)) x
    on conflict (client_id, source, item_id) do update set mark = excluded.mark;
  delete from public.client_calendar_sent where client_id = p_client and source = 'google' and item_id = any(coalesce(p_removed, '{}'));
end;
$$;

-- For the page: what is connected and whether it works. Never the link, the sign-in or the Google calendar's id.
create or replace function public.client_my_calendar_connections()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object('source', k.source, 'kind', k.kind, 'status', k.status, 'problem', k.problem, 'last_ok_at', k.last_ok_at, 'busy_count', k.busy_count) order by k.source), '[]'::jsonb)
    from public.client_calendar_connections k where k.client_id = public.nxq_my_client_id()
$$;

do $$
declare fn text;
begin
  foreach fn in array array['calendar_signin_start(uuid,uuid,text,text)', 'calendar_signin_take(uuid,uuid,text)', 'calendar_connect(uuid,uuid,text,text,text,text)', 'calendar_claim(integer,uuid,text)', 'calendar_store_busy(uuid,text,jsonb)',
    'calendar_note_problem(uuid,text,text)', 'calendar_disconnect(uuid,text)', 'calendar_secret(uuid,text)', 'calendar_set_own(uuid,text)', 'calendar_outgoing(uuid)', 'calendar_mark_sent(uuid,jsonb,uuid[])', 'nxq_calendar_connection_forget()'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', fn);
    if fn not like 'nxq%' then execute format('grant execute on function public.%s to service_role', fn); end if;
  end loop;
end $$;
revoke all on function public.client_my_calendar_connections() from public, anon;
grant execute on function public.client_my_calendar_connections() to authenticated;

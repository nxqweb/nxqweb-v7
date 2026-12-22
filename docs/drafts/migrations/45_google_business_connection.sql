-- DRAFT 45 (NOT a real migration, NOT applied): a client's own connection to their Google Business Profile. Needs draft 44 (business details) first.
--
-- Why: with Google's approval for our API project, the details the client confirmed (draft 44) can be compared with their Google profile and sent there with their OK.
-- The client signs in at Google themselves; the platform never sees a Google password. The draft function docs/drafts/functions/google-business/ does the talking and is OFF by default.
--
-- What it adds:
--   client_google_profiles   one row per client: which Google location, what they agreed to, autopilot on or off, a fingerprint of what we last sent. NO Google content is kept here.
--   client_google_signins    one short-lived row while a client is at Google's sign-in page (a fingerprint of the one-time code, 10 minutes, used once)
--   client_google_log        what was sent or changed, and by whom (field names only)
--   seven functions for the service role ONLY (the draft function works out the client from the sign-in; browsers can call none of these)
-- The Google sign-in token is stored in Supabase Vault (encrypted). The profile row only points at it, and the token is deleted with the row.
-- Undo: disconnect every client first (that revokes their tokens at Google), then drop the functions, the trigger and the three tables.

create table if not exists public.client_google_profiles (
  client_id uuid primary key references public.clients(id) on delete cascade,
  status text not null default 'connected' check (status in ('connected', 'needs_reconnect')),
  token_secret_id uuid not null,
  location_id text check (location_id is null or location_id ~ '^locations/[0-9]{1,30}$'),
  consent_version text not null check (char_length(consent_version) between 1 and 40),
  consent_by uuid not null,
  consent_at timestamptz not null default now(),
  autopilot boolean not null default false,
  autopilot_consent_version text,
  autopilot_consent_at timestamptz,
  last_sent jsonb not null default '{}'::jsonb check (jsonb_typeof(last_sent) = 'object'),
  connected_at timestamptz not null default now(),
  check (not autopilot or (location_id is not null and autopilot_consent_version is not null and autopilot_consent_at is not null))
);
create unique index if not exists client_google_profiles_location_idx on public.client_google_profiles (location_id) where location_id is not null;

create table if not exists public.client_google_signins (
  client_id uuid primary key references public.clients(id) on delete cascade,
  user_id uuid not null,
  state_hash text not null unique check (state_hash ~ '^[0-9a-f]{64}$'),
  consent_version text not null,
  expires_at timestamptz not null
);

create table if not exists public.client_google_log (
  id bigint generated always as identity primary key,
  client_id uuid not null references public.clients(id) on delete cascade,
  happened_at timestamptz not null default now(),
  kind text not null check (kind in ('connected', 'location_chosen', 'autopilot_on', 'autopilot_off', 'sent', 'needs_ok', 'needs_reconnect', 'disconnected')),
  fields text[] not null default '{}' check (fields <@ array['hours', 'phone', 'website', 'description']),
  by_who text not null check (by_who in ('client', 'autopilot'))
);
create index if not exists client_google_log_client_idx on public.client_google_log (client_id, happened_at desc);

alter table public.client_google_profiles enable row level security;
alter table public.client_google_signins enable row level security;
alter table public.client_google_log enable row level security;
revoke all on table public.client_google_profiles, public.client_google_signins, public.client_google_log from public, anon, authenticated;

-- The encrypted token never outlives the row, whichever way the row goes (disconnect or the whole client being removed).
create or replace function public.nxq_google_profile_forget_token()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from vault.secrets where id = old.token_secret_id;
  return old;
end;
$$;
drop trigger if exists client_google_profiles_forget_token on public.client_google_profiles;
create trigger client_google_profiles_forget_token after delete on public.client_google_profiles for each row execute function public.nxq_google_profile_forget_token();

create or replace function public.google_profile_state(client_uuid uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'profile', (select jsonb_build_object('status', p.status, 'location_id', p.location_id, 'autopilot', p.autopilot, 'last_sent', p.last_sent, 'connected_at', p.connected_at, 'consent_at', p.consent_at)
                from public.client_google_profiles p where p.client_id = client_uuid),
    'log', coalesce((select jsonb_agg(jsonb_build_object('at', l.happened_at, 'kind', l.kind, 'fields', to_jsonb(l.fields), 'by', l.by_who) order by l.happened_at desc, l.id desc)
                     from (select * from public.client_google_log where client_id = client_uuid order by happened_at desc, id desc limit 20) l), '[]'::jsonb))
$$;

create or replace function public.google_signin_start(client_uuid uuid, user_uuid uuid, state_hash_value text, consent_version_value text)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.client_google_signins (client_id, user_id, state_hash, consent_version, expires_at)
  values (client_uuid, user_uuid, state_hash_value, consent_version_value, now() + interval '10 minutes')
  on conflict (client_id) do update set user_id = excluded.user_id, state_hash = excluded.state_hash, consent_version = excluded.consent_version, expires_at = excluded.expires_at
$$;

-- Uses up the one-time code. Returns the agreed text version, or null when the code is wrong, old, already used or belongs to somebody else.
create or replace function public.google_signin_take(client_uuid uuid, user_uuid uuid, state_hash_value text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  version_value text;
begin
  delete from public.client_google_signins s where s.client_id = client_uuid and s.user_id = user_uuid and s.state_hash = state_hash_value and s.expires_at > now()
  returning s.consent_version into version_value;
  return version_value;
end;
$$;

create or replace function public.google_profile_connect(client_uuid uuid, user_uuid uuid, token_value text, consent_version_value text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  secret_uuid uuid;
begin
  if coalesce(char_length(token_value), 0) not between 10 and 2048 then raise exception 'The Google sign-in was not complete.'; end if;
  perform 1 from public.clients where id = client_uuid for update;
  if not found then raise exception 'Client workspace not found.'; end if;
  -- Signing in again always starts clean: the location is picked again and autopilot is off until the client turns it on.
  delete from public.client_google_profiles where client_id = client_uuid;
  secret_uuid := vault.create_secret(token_value, 'nxq_google_profile_' || client_uuid::text, 'Google Business Profile sign-in of one client');
  insert into public.client_google_profiles (client_id, token_secret_id, consent_version, consent_by) values (client_uuid, secret_uuid, consent_version_value, user_uuid);
  insert into public.client_google_log (client_id, kind, by_who) values (client_uuid, 'connected', 'client');
end;
$$;

create or replace function public.google_profile_token(client_uuid uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select s.decrypted_secret from public.client_google_profiles p join vault.decrypted_secrets s on s.id = p.token_secret_id where p.client_id = client_uuid
$$;

create or replace function public.google_profile_choose(client_uuid uuid, location_value text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.client_google_profiles set location_id = location_value, last_sent = '{}'::jsonb, autopilot = false where client_id = client_uuid;
  if not found then return false; end if;
  insert into public.client_google_log (client_id, kind, by_who) values (client_uuid, 'location_chosen', 'client');
  return true;
exception when unique_violation then
  return false; -- that location already belongs to another client here
end;
$$;

-- Everything else that can happen, written down in one place. marks_value holds fingerprints of the values Google now has, per field.
create or replace function public.google_profile_event(client_uuid uuid, kind_value text, fields_value text[] default '{}', by_value text default 'client', marks_value jsonb default '{}'::jsonb, consent_version_value text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  names text;
begin
  if kind_value not in ('autopilot_on', 'autopilot_off', 'sent', 'needs_ok', 'needs_reconnect', 'disconnected') then raise exception 'Unknown event.'; end if;
  if kind_value = 'disconnected' then delete from public.client_google_profiles where client_id = client_uuid;
  elsif kind_value = 'needs_reconnect' then update public.client_google_profiles set status = 'needs_reconnect', autopilot = false where client_id = client_uuid and status = 'connected';
  elsif kind_value = 'autopilot_on' then
    update public.client_google_profiles set autopilot = true, autopilot_consent_version = consent_version_value, autopilot_consent_at = now(), last_sent = last_sent || marks_value where client_id = client_uuid;
  elsif kind_value = 'autopilot_off' then update public.client_google_profiles set autopilot = false where client_id = client_uuid;
  elsif kind_value = 'sent' then update public.client_google_profiles set last_sent = last_sent || marks_value where client_id = client_uuid;
  else perform 1 from public.client_google_profiles where client_id = client_uuid;
  end if;
  if not found then return; end if;

  -- The same open question is written down (and messaged) at most once in 3 days.
  if kind_value = 'needs_ok' and exists (select 1 from public.client_google_log l where l.client_id = client_uuid and l.kind = 'needs_ok' and l.fields = fields_value and l.happened_at > now() - interval '3 days') then return; end if;
  insert into public.client_google_log (client_id, kind, fields, by_who) values (client_uuid, kind_value, fields_value, by_value);

  -- Google asks that clients hear about changes made for them within 48 hours. They hear at once, in the portal.
  if (by_value = 'autopilot' and kind_value in ('sent', 'needs_ok')) or kind_value = 'needs_reconnect' then
    names := array_to_string(fields_value, ', ');
    begin
      insert into public.notification_deliveries(client_id, channel, recipient_kind, template_key, subject, body, priority, metadata)
      values (client_uuid, 'in_app', 'client', 'google_profile_' || kind_value,
        case kind_value when 'sent' then 'We updated your Google profile' when 'needs_ok' then 'Your Google profile needs your OK' else 'Please connect Google again' end,
        case kind_value when 'sent' then 'We sent your new details to Google: ' || names || '. Google may take a while to show them.'
          when 'needs_ok' then 'Google shows something different for: ' || names || '. Open the Google page in your portal to choose which one is right.'
          else 'Google no longer accepts the saved sign-in, so nothing is sent until you connect again.' end,
        'normal', '{}'::jsonb);
    exception when others then null; -- a message that fails must never undo the record
    end;
  end if;
end;
$$;

do $$
declare
  fn text;
begin
  foreach fn in array array['google_profile_state(uuid)', 'google_signin_start(uuid,uuid,text,text)', 'google_signin_take(uuid,uuid,text)', 'google_profile_connect(uuid,uuid,text,text)', 'google_profile_token(uuid)',
    'google_profile_choose(uuid,text)', 'google_profile_event(uuid,text,text[],text,jsonb,text)', 'nxq_google_profile_forget_token()'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', fn);
    if fn not like 'nxq%' then execute format('grant execute on function public.%s to service_role', fn); end if;
  end loop;
end $$;

comment on table public.client_google_profiles is 'A client''s own Google Business Profile connection (service role only). The sign-in token is in Vault; no Google content is stored.';

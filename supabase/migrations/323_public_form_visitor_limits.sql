-- 323 (public form visitor limits): promoted from draft 36 on 2026-12-21 (owner chose Option A on the decision card). NOT applied until the guarded staging run.
-- Bot protection for the public forms that write straight from the browser: booking requests, store orders and store requests.
-- (First cut 2026-12-21: the per-visitor limit. Same day, finished: the "what was stopped" record for the Shield tab and the form pass.)
--
-- 1. A limit per visitor connection. Before this, the only brakes were per business or per contact email, and a contact email is free to make up.
--    One BEFORE INSERT trigger per table. It acts only on public visitors (database role anon, or a signed-in shopper), never on the business
--    itself on its own pages, the owner, or server jobs. The visitor is a salted hash of cf-connecting-ip, which the network in front of the
--    platform sets and overwrites. x-forwarded-for is NOT used: its first entries can be typed by the caller. An IPv6 visitor is counted by
--    their /64 network, because one device can use a new address inside it for every request. The salt is random, made here, and never leaves
--    the database, so the hashes cannot be turned back into addresses by someone who only reads this file. No address is ever stored.
--    When no trusted address is visible the limit does nothing (the per-business and per-email limits still apply), so this can never lock
--    everyone out. `public_form_guard_status()` answers one yes/no question, "can the database see the visitor address?", so that can be
--    checked with one harmless call right after applying.
-- 2. What was stopped, for the business: `nxq_shield_activity`, one row per business, hour, form, reason and visitor hash. A flood updates one
--    row instead of writing thousands. Kept 90 days. Filled by the (separate, gated) check-public-form Edge function through
--    `nxq_shield_form_check`; a refused insert cannot record itself, because the refusal also undoes the record.
-- 3. The form pass: a one-use code that check-public-form hands to a visitor who passed the check, sent back with the form in the
--    x-nxq-form-pass header. Today a missing pass changes nothing. When the bot-check keys exist, the owner turns on `require_form_pass` and a
--    script that skips the check is refused here, in the database.
--
-- No existing table or function changes shape. Safe to run twice.

create table if not exists public.nxq_shield_config (
  only_row boolean primary key default true check (only_row),
  visitor_salt text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  require_form_pass boolean not null default false,
  updated_at timestamptz not null default now()
);
insert into public.nxq_shield_config (only_row) values (true) on conflict (only_row) do nothing;

create table if not exists public.nxq_shield_activity (
  id bigint generated always as identity primary key,
  client_id uuid not null references public.clients(id) on delete cascade,
  hour_start timestamptz not null,
  form_kind text not null check (form_kind in ('booking', 'order', 'request')),
  outcome text not null check (outcome in ('passed', 'trap', 'too_many', 'failed_check')),
  visitor_hash text not null default '',
  tries integer not null default 1 check (tries > 0),
  first_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  unique (client_id, hour_start, form_kind, outcome, visitor_hash)
);
create index if not exists nxq_shield_activity_age_idx on public.nxq_shield_activity (hour_start);

create table if not exists public.nxq_form_passes (
  pass_hash text primary key,
  client_id uuid not null references public.clients(id) on delete cascade,
  form_kind text not null check (form_kind in ('booking', 'order', 'request')),
  expires_at timestamptz not null
);
create index if not exists nxq_form_passes_expiry_idx on public.nxq_form_passes (expires_at);

alter table public.nxq_shield_config enable row level security;
alter table public.nxq_shield_activity enable row level security;
alter table public.nxq_form_passes enable row level security;
revoke all on public.nxq_shield_config, public.nxq_shield_activity, public.nxq_form_passes from public, anon, authenticated;
grant select, insert, update, delete on public.nxq_shield_config, public.nxq_shield_activity, public.nxq_form_passes to service_role;

-- The limits, in one place, read by both the trigger and the check. Orders get more room: shoppers on one phone network or one shop's wifi can
-- share an address, and a refused order costs the business more than a junk one.
create or replace function public.nxq_public_form_limits(p_kind text, out per_hour integer, out per_day integer, out plural text)
language sql
immutable
set search_path = public
as $$
  select case p_kind when 'order' then 12 else 6 end,
         case p_kind when 'order' then 60 else 30 end,
         case p_kind when 'booking' then 'booking requests' when 'order' then 'orders' else 'store requests' end;
$$;

create or replace function public.nxq_visitor_key(p_address text)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  addr inet;
  salt text;
begin
  begin
    addr := nullif(btrim(coalesce(p_address, '')), '')::inet;
  exception when others then
    return null;
  end;
  if addr is null then return null; end if;
  if family(addr) = 6 then addr := network(set_masklen(addr, 64)); end if;
  select c.visitor_salt into salt from public.nxq_shield_config c where c.only_row;
  if salt is null then return null; end if;
  return encode(extensions.digest(salt || '|' || host(addr), 'sha256'), 'hex');
end;
$$;

create or replace function public.nxq_request_header(p_name text)
returns text
language plpgsql
stable
set search_path = public
as $$
begin
  return nullif(btrim(nullif(current_setting('request.headers', true), '')::jsonb ->> p_name), '');
exception when others then
  return null;
end;
$$;

create or replace function public.nxq_public_visitor_limit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  kind text := tg_argv[0];
  limits record;
  visitor text;
  pass text;
  client_uuid uuid := (to_jsonb(new) ->> 'client_id')::uuid;
  hour_start timestamptz := date_trunc('hour', clock_timestamp());
  day_start timestamptz := date_trunc('day', clock_timestamp());
  used integer;
begin
  -- only public visitors: never server jobs, never the business on its own pages, never the owner
  if auth.role() not in ('anon', 'authenticated') then return new; end if;
  if auth.uid() is not null and (
       exists (select 1 from public.clients c where c.auth_user_id = auth.uid() and c.id = client_uuid)
    or exists (select 1 from public.owner_users o where o.auth_user_id = auth.uid())
  ) then return new; end if;

  select * into limits from public.nxq_public_form_limits(kind);

  if (select c.require_form_pass from public.nxq_shield_config c where c.only_row) then
    pass := public.nxq_request_header('x-nxq-form-pass');
    delete from public.nxq_form_passes p
    where p.pass_hash = encode(extensions.digest(coalesce(pass, ''), 'sha256'), 'hex')
      and p.client_id = client_uuid and p.form_kind = kind and p.expires_at > clock_timestamp();
    if not found then
      raise exception 'We could not confirm this was sent by a person. Please reload the page and try again.';
    end if;
  end if;

  visitor := public.nxq_visitor_key(public.nxq_request_header('cf-connecting-ip'));
  if visitor is null then return new; end if;

  insert into public.nxq_ingress_capacity_windows as w (scope_key, operation_key, identity_hash, window_started_at, window_seconds, limit_units, used_units)
  values ('public-visitor:' || client_uuid, kind || ':hour', visitor, hour_start, 3600, limits.per_hour, 1)
  on conflict (scope_key, operation_key, identity_hash, window_started_at, window_seconds)
  do update set used_units = w.used_units + 1, limit_units = excluded.limit_units, updated_at = now()
  returning w.used_units into used;
  if used > limits.per_hour then
    raise exception 'There have been a lot of % from your connection in the last hour. Please try again later.', limits.plural;
  end if;

  insert into public.nxq_ingress_capacity_windows as w (scope_key, operation_key, identity_hash, window_started_at, window_seconds, limit_units, used_units)
  values ('public-visitor:all', kind || ':day', visitor, day_start, 86400, limits.per_day, 1)
  on conflict (scope_key, operation_key, identity_hash, window_started_at, window_seconds)
  do update set used_units = w.used_units + 1, limit_units = excluded.limit_units, updated_at = now()
  returning w.used_units into used;
  if used > limits.per_day then
    raise exception 'There have been a lot of % from your connection today. Please try again tomorrow.', limits.plural;
  end if;

  return new;
end;
$$;

-- Adds to the hour's row. After 200 different visitors in one hour for one business, the rest share one row, so a botnet cannot fill the table.
create or replace function public.nxq_shield_record(p_client uuid, p_kind text, p_outcome text, p_visitor text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  this_hour timestamptz := date_trunc('hour', clock_timestamp());
  who text := case when p_outcome = 'passed' then '' else coalesce(p_visitor, '') end;
begin
  if who <> '' and (select count(*) from (select 1 from public.nxq_shield_activity a where a.client_id = p_client and a.hour_start = this_hour limit 200) few) >= 200 then
    who := 'others';
  end if;
  insert into public.nxq_shield_activity as a (client_id, hour_start, form_kind, outcome, visitor_hash)
  values (p_client, this_hour, p_kind, p_outcome, who)
  on conflict (client_id, hour_start, form_kind, outcome, visitor_hash)
  do update set tries = a.tries + 1, last_at = clock_timestamp();
end;
$$;

-- Called by the check-public-form Edge function only. p_verdict is what the function already found: 'ok', 'trap' (the hidden box was filled in)
-- or 'failed_check' (the bot check said no). An unknown page is allowed through, so the form's own function gives its own plain answer.
create or replace function public.nxq_shield_form_check(p_kind text, p_slug text, p_visitor_address text, p_verdict text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  slug text := lower(btrim(coalesce(p_slug, '')));
  client_uuid uuid;
  visitor text;
  limits record;
  checks jsonb;
  outcome text := 'passed';
  pass text;
begin
  if p_kind not in ('booking', 'order', 'request') or p_verdict not in ('ok', 'trap', 'failed_check') then raise exception 'Unknown form check.'; end if;
  if p_kind = 'booking' then
    select w.client_id into client_uuid from public.booking_workspaces w where w.public_slug = slug and w.public_enabled limit 1;
  else
    select s.client_id into client_uuid from public.commerce_storefronts s where s.store_slug = slug limit 1;
  end if;
  if client_uuid is null then return jsonb_build_object('allowed', true, 'known', false); end if;

  visitor := public.nxq_visitor_key(p_visitor_address);
  select * into limits from public.nxq_public_form_limits(p_kind);

  if p_verdict <> 'ok' then
    outcome := p_verdict;
  elsif visitor is not null then
    -- room for typing mistakes and retries: five checks for every form the visitor may send
    checks := public.nxq_reserve_ingress_capacity('form-check:' || client_uuid, p_kind || ':hour', visitor, 1, limits.per_hour * 5, 3600);
    if not (checks ->> 'allowed')::boolean
      or exists (select 1 from public.nxq_ingress_capacity_windows w where w.identity_hash = visitor and w.used_units >= limits.per_hour
           and w.scope_key = 'public-visitor:' || client_uuid and w.operation_key = p_kind || ':hour' and w.window_started_at = date_trunc('hour', clock_timestamp()))
      or exists (select 1 from public.nxq_ingress_capacity_windows w where w.identity_hash = visitor and w.used_units >= limits.per_day
           and w.scope_key = 'public-visitor:all' and w.operation_key = p_kind || ':day' and w.window_started_at = date_trunc('day', clock_timestamp()))
    then outcome := 'too_many'; end if;
  end if;

  perform public.nxq_shield_record(client_uuid, p_kind, outcome, visitor);
  delete from public.nxq_form_passes p where p.pass_hash in (select x.pass_hash from public.nxq_form_passes x where x.expires_at < clock_timestamp() limit 200);
  delete from public.nxq_shield_activity a where a.id in (select x.id from public.nxq_shield_activity x where x.hour_start < now() - interval '90 days' limit 200);
  if outcome <> 'passed' then return jsonb_build_object('allowed', false, 'known', true, 'reason', outcome); end if;

  pass := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  insert into public.nxq_form_passes (pass_hash, client_id, form_kind, expires_at)
  values (encode(extensions.digest(pass, 'sha256'), 'hex'), client_uuid, p_kind, clock_timestamp() + interval '10 minutes');
  return jsonb_build_object('allowed', true, 'known', true, 'pass', pass);
end;
$$;

-- One yes/no answer, no data: is the visitor address visible to the database? If this says false after applying, the visitor limit is asleep.
create or replace function public.public_form_guard_status()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object('visitor_address_seen', public.nxq_visitor_key(public.nxq_request_header('cf-connecting-ip')) is not null);
$$;

revoke all on function public.nxq_public_form_limits(text) from public, anon, authenticated;
revoke all on function public.nxq_visitor_key(text) from public, anon, authenticated;
revoke all on function public.nxq_request_header(text) from public, anon, authenticated;
revoke all on function public.nxq_public_visitor_limit() from public, anon, authenticated;
revoke all on function public.nxq_shield_record(uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.nxq_shield_form_check(text, text, text, text) from public, anon, authenticated;
grant execute on function public.nxq_shield_form_check(text, text, text, text) to service_role;
revoke all on function public.public_form_guard_status() from public;
grant execute on function public.public_form_guard_status() to anon, authenticated;

drop trigger if exists nxq_public_visitor_limit_booking on public.booking_appointment_requests;
create trigger nxq_public_visitor_limit_booking before insert on public.booking_appointment_requests
  for each row execute function public.nxq_public_visitor_limit('booking');
drop trigger if exists nxq_public_visitor_limit_orders on public.commerce_orders;
create trigger nxq_public_visitor_limit_orders before insert on public.commerce_orders
  for each row execute function public.nxq_public_visitor_limit('order');
drop trigger if exists nxq_public_visitor_limit_requests on public.commerce_customer_requests;
create trigger nxq_public_visitor_limit_requests before insert on public.commerce_customer_requests
  for each row execute function public.nxq_public_visitor_limit('request');

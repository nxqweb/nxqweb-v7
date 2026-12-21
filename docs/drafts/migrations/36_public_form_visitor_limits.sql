-- DRAFT 36 (NOT a real migration; promote only with the owner's explicit yes, one migration at a time).
-- Audit 1 bot protection, step 1 (2026-12-21): a per-visitor limit on the public forms that write straight from the browser
-- (booking requests, store orders, store requests). Today the only brakes are per business or per contact email, and a contact email is
-- free to make up. This adds a brake per visitor connection, so one sender cannot fill a business's quota and lock real customers out.
--
-- How: one BEFORE INSERT trigger per table. It acts only when the insert comes from a public visitor (database role anon, or a signed-in
-- shopper) and never for the business itself, the owner, or server jobs (service role). The visitor is identified by a salted hash of
-- cf-connecting-ip, which Cloudflare in front of the platform sets and overwrites. x-forwarded-for is NOT used: its first entries can be
-- typed by the caller, and which entry the platform appends is not verified. BEFORE PROMOTING: confirm on staging that public API calls
-- carry cf-connecting-ip (otherwise this draft is a safe no-op). No address is stored, only the hash, inside the existing private capacity
-- table (migration 204). When no trusted address is visible the trigger does nothing (the per-business and per-email limits still apply).
--
-- Step 2 (separate, gated: needs a key and a function deploy): a Turnstile check in front of these forms. This draft does not need it.
-- No existing table changes shape. Safe to run twice.

create or replace function public.nxq_public_visitor_key()
returns text
language plpgsql
stable
set search_path = public
as $$
declare
  headers jsonb;
  addr text;
begin
  begin
    headers := nullif(current_setting('request.headers', true), '')::jsonb;
  exception when others then
    return null;
  end;
  if headers is null then return null; end if;
  addr := nullif(btrim(headers ->> 'cf-connecting-ip'), '');
  if addr is null or length(addr) > 64 or addr !~ '^[0-9A-Fa-f:.]+$' then return null; end if;
  return encode(extensions.digest('nxq-public-visitor-v1|' || lower(addr), 'sha256'), 'hex');
end;
$$;
revoke all on function public.nxq_public_visitor_key() from public, anon, authenticated;

-- TG_ARGV[0] = what is being sent (for the message and the counter name), TG_ARGV[1] = per hour for one visitor at one business,
-- TG_ARGV[2] = per day for one visitor across all businesses.
create or replace function public.nxq_public_visitor_limit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  kind text := coalesce(tg_argv[0], 'requests');
  per_hour integer := greatest(1, coalesce(tg_argv[1], '6')::integer);
  per_day integer := greatest(1, coalesce(tg_argv[2], '30')::integer);
  visitor text;
  client_key text := coalesce(to_jsonb(new) ->> 'client_id', 'unknown');
  hour_start timestamptz := date_trunc('hour', clock_timestamp());
  day_start timestamptz := date_trunc('day', clock_timestamp());
  used integer;
begin
  -- only public visitors: never server jobs, never the business itself, never the owner
  if auth.role() not in ('anon', 'authenticated') then return new; end if;
  if auth.uid() is not null and (
       exists (select 1 from public.clients c where c.auth_user_id = auth.uid())
    or exists (select 1 from public.owner_users o where o.auth_user_id = auth.uid())
  ) then return new; end if;

  visitor := public.nxq_public_visitor_key();
  if visitor is null then return new; end if;

  insert into public.nxq_ingress_capacity_windows as w (scope_key, operation_key, identity_hash, window_started_at, window_seconds, limit_units, used_units)
  values ('public-visitor:' || client_key, kind || ':hour', visitor, hour_start, 3600, per_hour, 1)
  on conflict (scope_key, operation_key, identity_hash, window_started_at, window_seconds)
  do update set used_units = w.used_units + 1, limit_units = excluded.limit_units, updated_at = now()
  returning w.used_units into used;
  if used > per_hour then
    raise exception 'There have been a lot of % from your connection in the last hour. Please try again later.', kind;
  end if;

  insert into public.nxq_ingress_capacity_windows as w (scope_key, operation_key, identity_hash, window_started_at, window_seconds, limit_units, used_units)
  values ('public-visitor:all', kind || ':day', visitor, day_start, 86400, per_day, 1)
  on conflict (scope_key, operation_key, identity_hash, window_started_at, window_seconds)
  do update set used_units = w.used_units + 1, limit_units = excluded.limit_units, updated_at = now()
  returning w.used_units into used;
  if used > per_day then
    raise exception 'There have been a lot of % from your connection today. Please try again tomorrow.', kind;
  end if;

  return new;
end;
$$;
revoke all on function public.nxq_public_visitor_limit() from public, anon, authenticated;

drop trigger if exists nxq_public_visitor_limit_booking on public.booking_appointment_requests;
create trigger nxq_public_visitor_limit_booking before insert on public.booking_appointment_requests
  for each row execute function public.nxq_public_visitor_limit('booking requests', '6', '30');
drop trigger if exists nxq_public_visitor_limit_orders on public.commerce_orders;
create trigger nxq_public_visitor_limit_orders before insert on public.commerce_orders
  for each row execute function public.nxq_public_visitor_limit('orders', '6', '30');
drop trigger if exists nxq_public_visitor_limit_requests on public.commerce_customer_requests;
create trigger nxq_public_visitor_limit_requests before insert on public.commerce_customer_requests
  for each row execute function public.nxq_public_visitor_limit('store requests', '6', '30');

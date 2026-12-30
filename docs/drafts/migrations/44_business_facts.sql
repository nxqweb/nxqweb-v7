-- DRAFT 44 (NOT a real migration, NOT applied): one place for a client's business details (name, phone, website, description, address, opening hours).
--
-- Why: these details live in several places today (setup form, locations, booking hours), so a website, a Google profile and a booking page can disagree. Google compares them.
-- The client confirms them once on the "Google and local search" page; the page then checks them and gives copy-ready text for Google. The website builder can read the same row.
--
-- What it adds: one table (row security on, no direct grants for visitors or clients) and two functions for the signed-in client.
--   get_my_business_facts()              the saved details (or null) plus suggestions from what we already know
--   save_my_business_facts(facts jsonb)  checks and saves all of them
-- No Google account, key or approval is needed for this part and nothing leaves the database. No existing table or function changes.
-- Undo: drop the two functions, the hours helper and the table.

create table if not exists public.client_business_facts (
  client_id uuid primary key references public.clients(id) on delete cascade,
  name text not null check (char_length(name) between 2 and 100),
  phone text check (phone is null or phone ~ '^\+?[0-9 ().-]{7,30}$'),
  website text check (website is null or (char_length(website) <= 300 and website ~* '^https://[^[:space:]<>"''`@]+$')),
  description text check (description is null or char_length(description) <= 750),
  service_area text check (service_area is null or char_length(service_area) <= 160),
  customers_visit boolean not null default false,
  by_appointment boolean not null default false,
  address_line text check (address_line is null or char_length(address_line) <= 200),
  city text check (city is null or char_length(city) <= 100),
  region text check (region is null or char_length(region) <= 100),
  postal text check (postal is null or char_length(postal) <= 20),
  country text not null default 'US' check (country ~ '^[A-Z]{2}$'),
  hours jsonb not null default '[]'::jsonb check (jsonb_typeof(hours) = 'array'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.client_business_facts enable row level security;
revoke all on table public.client_business_facts from public, anon, authenticated;
grant select on table public.client_business_facts to service_role;

-- Opening periods [{"weekday":0-6 (0 = Sunday),"start":"09:00","end":"17:00"}]; an end of "24:00" is midnight. Returns them sorted, or explains what is wrong.
create or replace function public.nxq_clean_business_hours(hours_value jsonb)
returns jsonb
language plpgsql
immutable
set search_path = public
as $$
declare
  item jsonb;
  day_value integer;
  start_value time;
  end_value time;
  seen jsonb := '[]'::jsonb;
begin
  if hours_value is null or jsonb_typeof(hours_value) = 'null' then return seen; end if;
  if jsonb_typeof(hours_value) <> 'array' then raise exception 'Opening hours must be a list.'; end if;
  if jsonb_array_length(hours_value) > 28 then raise exception 'You can have up to 28 opening periods.'; end if;
  for item in select * from jsonb_array_elements(hours_value) loop
    begin
      day_value := (item ->> 'weekday')::integer;
      start_value := (item ->> 'start')::time;
      end_value := (item ->> 'end')::time;
    exception when others then raise exception 'Each opening period must have a day, a start and an end.'; end;
    if day_value is null or start_value is null or end_value is null or day_value not between 0 and 6 then raise exception 'Each opening period must have a day, a start and an end.'; end if;
    if start_value >= end_value then raise exception 'Each opening period must end after it starts. If you close after midnight, end the day at midnight and add the early hours to the next day.'; end if;
    if exists (select 1 from jsonb_array_elements(seen) s where (s ->> 'weekday')::integer = day_value and (s ->> 'start')::time < end_value and (s ->> 'end')::time > start_value) then raise exception 'Opening periods on the same day cannot overlap.'; end if;
    seen := seen || jsonb_build_array(jsonb_build_object('weekday', day_value, 'start', to_char(start_value, 'HH24:MI'), 'end', to_char(end_value, 'HH24:MI')));
  end loop;
  return coalesce((select jsonb_agg(s order by (s ->> 'weekday')::integer, s ->> 'start') from jsonb_array_elements(seen) s), '[]'::jsonb);
end;
$$;
revoke all on function public.nxq_clean_business_hours(jsonb) from public, anon, authenticated;

create or replace function public.get_my_business_facts()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  client_uuid uuid := public.current_client_id();
begin
  if client_uuid is null then raise exception 'Client workspace not found.'; end if;
  return jsonb_build_object(
    'saved', (select to_jsonb(f) - 'client_id' - 'created_at' from public.client_business_facts f where f.client_id = client_uuid),
    'suggested', (
      select jsonb_strip_nulls(jsonb_build_object(
        'name', c.business_name, 'phone', l.phone, 'service_area', l.service_area, 'address_line', nullif(btrim(concat_ws(', ', l.address_line1, l.address_line2)), ''),
        'city', l.city, 'region', l.state_region, 'postal', l.postal_code, 'country', l.country_code,
        'website', (select 'https://' || d.domain_name from public.client_domains d where d.client_id = client_uuid and d.automation_state = 'connected' order by d.created_at desc limit 1),
        'hours', (select jsonb_agg(jsonb_build_object('weekday', r.weekday, 'start', to_char(r.start_local, 'HH24:MI'), 'end', to_char(r.end_local, 'HH24:MI')) order by r.weekday, r.start_local)
                  from public.booking_availability_rules r where r.client_id = client_uuid and r.staff_profile_id is null and r.active)))
      from public.clients c
      left join lateral (select * from public.client_locations x where x.client_id = c.id and x.status <> 'closed' order by x.is_primary desc, x.created_at limit 1) l on true
      where c.id = client_uuid
    ),
    'review_url', (select s.review_url from public.client_review_settings s where s.client_id = client_uuid)
  );
end;
$$;

create or replace function public.save_my_business_facts(facts jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  client_uuid uuid := public.current_client_id();
  clean jsonb := '{}'::jsonb;
  field text;
  words text;
begin
  if client_uuid is null then raise exception 'Client workspace not found.'; end if;
  if facts is null or jsonb_typeof(facts) <> 'object' or octet_length(facts::text) > 20000 then raise exception 'Those details could not be read.'; end if;

  foreach field in array array['name', 'phone', 'website', 'description', 'service_area', 'address_line', 'city', 'region', 'postal', 'country'] loop
    words := nullif(btrim(regexp_replace(coalesce(facts ->> field, ''), '[[:space:]]+', ' ', 'g')), '');
    if words ~ '[<>]' then raise exception 'Your details cannot contain < or > characters.'; end if;
    clean := clean || jsonb_build_object(field, words);
  end loop;
  if clean ->> 'name' is null or char_length(clean ->> 'name') not between 2 and 100 then raise exception 'Enter your business name (2 to 100 characters).'; end if;
  if clean ->> 'phone' !~ '^\+?[0-9 ().-]{7,30}$' then raise exception 'Enter the phone number with digits only, for example (555) 010-1234.'; end if;
  if clean ->> 'website' !~* '^https://[^[:space:]<>"''`@]+$' or char_length(clean ->> 'website') > 300 then raise exception 'The website must start with https://'; end if;
  if char_length(clean ->> 'description') > 750 then raise exception 'Keep the description to 750 characters or fewer.'; end if;
  if coalesce(upper(clean ->> 'country'), 'US') !~ '^[A-Z]{2}$' then raise exception 'The country must be a two-letter code, for example US.'; end if;
  if char_length(clean ->> 'service_area') > 160 or char_length(clean ->> 'address_line') > 200 or char_length(clean ->> 'city') > 100 or char_length(clean ->> 'region') > 100 or char_length(clean ->> 'postal') > 20 then
    raise exception 'One of the address or area fields is too long.';
  end if;

  insert into public.client_business_facts as f (client_id, name, phone, website, description, service_area, customers_visit, by_appointment, address_line, city, region, postal, country, hours)
  values (client_uuid, clean ->> 'name', clean ->> 'phone', clean ->> 'website', clean ->> 'description', clean ->> 'service_area',
    facts -> 'customers_visit' is not distinct from 'true'::jsonb, facts -> 'by_appointment' is not distinct from 'true'::jsonb,
    clean ->> 'address_line', clean ->> 'city', clean ->> 'region', clean ->> 'postal', coalesce(upper(clean ->> 'country'), 'US'), public.nxq_clean_business_hours(facts -> 'hours'))
  on conflict (client_id) do update set name = excluded.name, phone = excluded.phone, website = excluded.website, description = excluded.description, service_area = excluded.service_area,
    customers_visit = excluded.customers_visit, by_appointment = excluded.by_appointment, address_line = excluded.address_line, city = excluded.city, region = excluded.region,
    postal = excluded.postal, country = excluded.country, hours = excluded.hours, updated_at = now();
  return public.get_my_business_facts();
end;
$$;

revoke all on function public.get_my_business_facts() from public, anon;
revoke all on function public.save_my_business_facts(jsonb) from public, anon;
grant execute on function public.get_my_business_facts() to authenticated;
grant execute on function public.save_my_business_facts(jsonb) to authenticated;

comment on table public.client_business_facts is 'The business details a client confirmed once (own-client functions only). Used for the website, the Google check-up and, later, the Google connection.';

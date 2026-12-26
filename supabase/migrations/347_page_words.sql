-- 347 (promoted from draft 75, owner yes; NOT applied until the guarded staging run). Needs no other draft. Useful once build-business-website, build-business-seo-artifacts, build-business-location-pages and run-website-maintenance are deployed.
-- A page per service, town and location is made only from the client's own words and facts. Until now the setup form was the only place to give them, and it is closed once the website exists.
-- With this a client can add, change or empty them at any time, and a live website is updated by the lane that already refreshes its search files (own branch, checked preview, then live).
--   1. client_page_words: what the client wrote about one service or one town. It wins over the setup form; an empty text means "no page for this one".
--   2. get_my_page_words() and save_my_page_words(kind, name, words) for the signed-in client.
--   3. get_my_location_pages() and save_my_location_page(location, details): phone, address, opening hours and words of one location. The existing trigger on client_locations does the rest.
-- Many edits become one update: everything saved within ten minutes goes live together, and after six updates in 24 hours the rest waits for the next day, so nobody can start builds without end.
-- Undo: drop the five functions (nxq_clean_business_hours only if draft 44 is not applied) and the table.

create table if not exists public.client_page_words (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  kind text not null check (kind in ('service', 'town')),
  name text not null check (char_length(name) between 2 and 120),
  words text not null default '' check (char_length(words) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists client_page_words_one_per_name on public.client_page_words (client_id, kind, lower(name));
alter table public.client_page_words enable row level security;
revoke all on table public.client_page_words from public, anon, authenticated;
grant select on table public.client_page_words to service_role;

-- Tidies a text the way the pages show it, and says what is wrong with it in plain words.
create or replace function public.nxq_clean_page_words(words text)
returns text
language plpgsql
immutable
set search_path = public
as $$
declare clean text := regexp_replace(replace(coalesce(words, ''), chr(13), ''), '[\x01-\x09\x0b-\x1f\x7f]', ' ', 'g');
begin
  clean := btrim(regexp_replace(regexp_replace(clean, ' {2,}', ' ', 'g'), '\n{3,}', E'\n\n', 'g'), E' \n');
  if char_length(clean) > 1000 then raise exception 'Keep the text to 1,000 characters or fewer.'; end if;
  if clean ~ '[<>]' then raise exception 'The text cannot contain < or > characters.'; end if;
  if clean ~* '(https?://|www\.|javascript:)' then raise exception 'Leave web addresses out of the text.'; end if;
  return clean;
end;
$$;
revoke all on function public.nxq_clean_page_words(text) from public, anon, authenticated, service_role;

-- The same helper as in draft 44, word for word, so either one can go in first.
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

-- The signed-in client and the website the pages belong to. For a change the account must be running.
create or replace function public.nxq_my_page_project(for_change boolean)
returns table (client_uuid uuid, project_uuid uuid, plan jsonb, live boolean)
language plpgsql
stable
security definer
set search_path = public
as $$
declare c public.clients%rowtype;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  select * into c from public.clients where auth_user_id = auth.uid() order by created_at desc limit 1;
  if c.id is null then raise exception 'Client workspace not found.'; end if;
  if for_change and (c.qa_only or c.pipeline_stopped_at is not null or c.status::text not in ('approved', 'active')) then raise exception 'Your account is not running right now, so the website cannot be changed.'; end if;
  return query select c.id, p.id, coalesce(p.build_plan, '{}'::jsonb), exists (select 1 from public.project_deployment_configs d where d.project_id = p.id and d.production_url is not null)
    from (select 1) one left join lateral (select x.id, x.build_plan from public.projects x where x.client_id = c.id order by x.created_at desc limit 1) p on true;
end;
$$;
revoke all on function public.nxq_my_page_project(boolean) from public, anon, authenticated, service_role;

create or replace function public.get_my_page_words()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare mine record;
begin
  select * into mine from public.nxq_my_page_project(false);
  return jsonb_build_object(
    'live', mine.live,
    'plan', jsonb_build_object('website_template', mine.plan->'website_template', 'product_tier_key', mine.plan->'product_tier_key', 'services', coalesce(mine.plan->'services', '[]'::jsonb),
      'service_details', coalesce(mine.plan->'service_details', '[]'::jsonb), 'town_details', coalesce(mine.plan->'town_details', '[]'::jsonb)),
    'saved', coalesce((select jsonb_agg(jsonb_build_object('kind', w.kind, 'name', w.name, 'words', w.words) order by w.created_at, w.name) from public.client_page_words w where w.client_id = mine.client_uuid), '[]'::jsonb));
end;
$$;

create or replace function public.save_my_page_words(page_kind text, page_name text, page_words text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  mine record; clean text; title text := btrim(regexp_replace(coalesce(page_name, ''), '[[:space:]]+', ' ', 'g')); tier text; planned boolean; job uuid;
  slot bigint := floor(extract(epoch from now()) / 600); busy boolean; run_at timestamptz; slot_name text;
begin
  if page_kind is null or page_kind not in ('service', 'town') then raise exception 'Unknown kind of page.'; end if;
  if char_length(title) not between 2 and 120 or title ~ '[<>=|]' then raise exception 'Enter a name of 2 to 120 letters.'; end if;
  clean := public.nxq_clean_page_words(page_words);
  select * into mine from public.nxq_my_page_project(true);
  if mine.project_uuid is null then raise exception 'Your website has no plan yet.'; end if;
  -- One save at a time per client, so the limits below cannot be passed by saving twice at once.
  perform pg_advisory_xact_lock(hashtextextended('page-words:' || mine.client_uuid::text, 0));
  tier := coalesce(mine.plan->>'product_tier_key', '');
  if tier not in ('intelligence', 'enterprise') and not (page_kind = 'service' and tier = 'growth') then raise exception 'Your plan does not include these pages.'; end if;

  if page_kind = 'service' then
    if not exists (select 1 from jsonb_array_elements_text(case when jsonb_typeof(mine.plan->'services') = 'array' then mine.plan->'services' else '[]'::jsonb end) s where lower(btrim(s)) = lower(title)) then raise exception 'This service is not on your list. Ask for a change to add it first.'; end if;
  elsif clean <> '' and (select count(*) from public.client_page_words w where w.client_id = mine.client_uuid and w.kind = 'town' and w.words <> '' and lower(w.name) <> lower(title)) >= 12 then
    raise exception 'You can describe up to 12 towns.';
  end if;

  planned := exists (select 1 from jsonb_array_elements(case when jsonb_typeof(mine.plan->(page_kind || '_details')) = 'array' then mine.plan->(page_kind || '_details') else '[]'::jsonb end) d where lower(btrim(d->>page_kind)) = lower(title));
  if clean = '' and not planned then
    -- Nothing in the setup form to overrule, so an emptied text needs no row.
    delete from public.client_page_words w where w.client_id = mine.client_uuid and w.kind = page_kind and lower(w.name) = lower(title);
  else
    insert into public.client_page_words as w (client_id, kind, name, words) values (mine.client_uuid, page_kind, title, clean)
    on conflict (client_id, kind, lower(name)) do update set words = excluded.words, name = excluded.name, updated_at = now();
  end if;

  if mine.live then
    -- One update for everything saved in the same ten minutes; it runs after they are over, so no save is missed. After six in 24 hours the next one waits for tomorrow.
    busy := (select count(*) from public.automation_jobs j where j.client_id = mine.client_uuid and j.job_type = 'website_project_seo_refresh' and j.payload->>'source' = 'page_words' and j.created_at > now() - interval '24 hours') >= 6;
    slot_name := case when busy then 'day:' || to_char(now() at time zone 'utc', 'YYYYMMDD') else slot::text end;
    run_at := case when busy then (date_trunc('day', now() at time zone 'utc') + interval '1 day 1 minute') at time zone 'utc' else to_timestamp((slot + 1) * 600) + interval '1 minute' end;
    job := public.enqueue_automation_job(mine.client_uuid, mine.project_uuid, 'website_project_seo_refresh', 'project:' || mine.project_uuid::text || ':page-words:' || slot_name,
      jsonb_build_object('execution_target', 'edge', 'requires_external_worker', true, 'source', 'page_words'), run_at, 45);
  end if;
  return public.get_my_page_words() || jsonb_build_object('update_at', case when job is null then null else run_at end);
end;
$$;

create or replace function public.get_my_location_pages()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare mine record;
begin
  select * into mine from public.nxq_my_page_project(false);
  return jsonb_build_object('live', mine.live, 'locations', coalesce((
    select jsonb_agg(jsonb_build_object('id', l.id, 'status', l.status, 'display_name', l.display_name, 'city', l.city, 'seo_slug', l.seo_slug, 'phone', l.phone, 'address_line1', l.address_line1,
      'structured_data', jsonb_build_object('page', coalesce(l.structured_data->'page', '{}'::jsonb))) order by l.created_at, l.id)
    from public.client_locations l where l.client_id = mine.client_uuid and l.status = 'active'), '[]'::jsonb));
end;
$$;

create or replace function public.save_my_location_page(target_location_id uuid, details jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  mine record; clean_words text; phone_value text; street text; visit boolean; appointment boolean; hours jsonb;
begin
  if details is null or jsonb_typeof(details) <> 'object' or octet_length(details::text) > 20000 then raise exception 'Those details could not be read.'; end if;
  select * into mine from public.nxq_my_page_project(true);
  clean_words := public.nxq_clean_page_words(details->>'words');
  phone_value := nullif(btrim(coalesce(details->>'phone', '')), '');
  street := nullif(btrim(regexp_replace(coalesce(details->>'address_line', ''), '[[:space:]]+', ' ', 'g')), '');
  visit := details->'customers_visit' is not distinct from 'true'::jsonb;
  appointment := details->'by_appointment' is not distinct from 'true'::jsonb;
  hours := public.nxq_clean_business_hours(details->'hours');
  if phone_value !~ '^\+?[0-9 ().-]{7,30}$' then raise exception 'Enter the phone number with digits only, for example (555) 010-1234.'; end if;
  if char_length(street) > 200 or street ~ '[<>]' then raise exception 'The street address is too long or has < or > in it.'; end if;
  if visit and street is null then raise exception 'Enter the street address customers can visit.'; end if;
  update public.client_locations l set phone = phone_value, address_line1 = street, updated_at = now(),
    structured_data = coalesce(l.structured_data, '{}'::jsonb) || jsonb_build_object('page', jsonb_build_object('words', clean_words, 'hours', hours, 'by_appointment', appointment, 'customers_visit', visit))
   where l.id = target_location_id and l.client_id = mine.client_uuid and l.status = 'active';
  if not found then raise exception 'This location was not found.'; end if;
  return public.get_my_location_pages();
end;
$$;

revoke all on function public.get_my_page_words() from public, anon, authenticated, service_role;
revoke all on function public.save_my_page_words(text, text, text) from public, anon, authenticated, service_role;
revoke all on function public.get_my_location_pages() from public, anon, authenticated, service_role;
revoke all on function public.save_my_location_page(uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.get_my_page_words() to authenticated;
grant execute on function public.save_my_page_words(text, text, text) to authenticated;
grant execute on function public.get_my_location_pages() to authenticated;
grant execute on function public.save_my_location_page(uuid, jsonb) to authenticated;

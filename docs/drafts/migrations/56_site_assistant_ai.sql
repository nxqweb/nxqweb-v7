-- DRAFT 56 (NOT a real migration, NOT applied): AI answers for the "Ask a question" button on a client's website.
--
-- Why: today the button only finds answers the business typed word for word (migration 278). With this, a client can also switch AI answers on: when none of their own answers
-- fits, an AI writes a short one from that business's own public facts, or the visitor is shown how to reach a person. The checks are in
-- supabase/functions/answer-site-question/ai-core.ts.
--
-- What it adds: two columns on client_assistant_settings (AI answers on or off, starts OFF; what the AI must not talk about), one small table that only counts (a client, a day,
-- an outcome, a number; no questions, no answers, no visitor), and these functions:
--   for the signed-in client, own data only:  get_my_assistant_ai(), save_my_assistant_ai(enabled, rules)
--   for the server only:                      site_assistant_ai_on(form key), site_assistant_ai_context(form key), site_assistant_ai_note(client, outcome)
-- The money is NOT counted here: every AI answer is paid from the client's one monthly AI allowance (draft 54).
-- The context function hands out only what the business's website, store and booking page show to everybody: no contact person, no goals or notes, no customers, no orders.
-- No existing function, policy or grant changes. Undo: drop the functions and the table, then the two columns.

alter table public.client_assistant_settings add column if not exists ai_enabled boolean not null default false;
alter table public.client_assistant_settings add column if not exists ai_rules text check (ai_rules is null or length(ai_rules) <= 500);

create table if not exists public.client_assistant_ai_days (
  client_id uuid not null references public.clients(id) on delete cascade,
  day date not null,
  outcome text not null check (outcome in ('answered', 'not_sure', 'wants_person', 'off_topic', 'trick', 'spam', 'failed')),
  times integer not null default 1 check (times > 0),
  primary key (client_id, day, outcome)
);
alter table public.client_assistant_ai_days enable row level security;
revoke all on table public.client_assistant_ai_days from public, anon, authenticated;

create or replace function public.get_my_assistant_ai()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare client_uuid uuid := public.nxq_assistant_client();
begin
  return jsonb_build_object(
    'enabled', coalesce((select s.ai_enabled from public.client_assistant_settings s where s.client_id = client_uuid), false),
    'rules', (select s.ai_rules from public.client_assistant_settings s where s.client_id = client_uuid),
    'this_month', coalesce((select jsonb_object_agg(q.outcome, q.times)
                            from (select d.outcome, sum(d.times) as times from public.client_assistant_ai_days d
                                  where d.client_id = client_uuid and d.day >= date_trunc('month', now() at time zone 'utc')::date group by d.outcome) q), '{}'::jsonb)
  );
end;
$$;

create or replace function public.save_my_assistant_ai(enabled_value boolean, rules_value text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  client_uuid uuid := public.nxq_assistant_client();
  clean_rules text := nullif(btrim(regexp_replace(coalesce(rules_value, ''), '\s+', ' ', 'g')), '');
begin
  if enabled_value is null then raise exception 'Choose on or off.'; end if;
  if clean_rules is not null and (length(clean_rules) > 500 or not public.nxq_assistant_text_ok(clean_rules)) then raise exception 'What the AI should not talk about must be plain text, 500 characters or fewer.'; end if;
  insert into public.client_assistant_settings (client_id, ai_enabled, ai_rules, updated_at) values (client_uuid, enabled_value, clean_rules, now())
  on conflict (client_id) do update set ai_enabled = excluded.ai_enabled, ai_rules = excluded.ai_rules, updated_at = now();
  return public.get_my_assistant_ai();
end;
$$;

-- Both switches have to be on: the assistant itself, and AI answers.
create or replace function public.site_assistant_ai_on(target_form_key text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.business_lead_forms f join public.client_assistant_settings s on s.client_id = f.client_id
    where f.form_key = btrim(coalesce(target_form_key, '')) and f.status = 'active' and s.enabled and s.ai_enabled
  );
$$;

-- Everything the AI may know about ONE business. The client is found through the form, never passed in.
create or replace function public.site_assistant_ai_context(target_form_key text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  client_uuid uuid;
  plan jsonb;
  booking_slug text;
begin
  if not public.site_assistant_ai_on(target_form_key) then return null; end if;
  select f.client_id into client_uuid from public.business_lead_forms f where f.form_key = btrim(target_form_key) and f.status = 'active';
  select p.build_plan into plan from public.projects p where p.client_id = client_uuid and jsonb_typeof(p.build_plan) = 'object' order by p.created_at desc limit 1;
  select w.public_slug into booking_slug from public.booking_workspaces w where w.client_id = client_uuid and w.public_enabled and w.status = 'ready' order by w.created_at desc limit 1;

  return jsonb_build_object(
    'client_id', client_uuid,
    'rules', (select s.ai_rules from public.client_assistant_settings s where s.client_id = client_uuid),
    'business', jsonb_build_object(
      'name', coalesce(nullif(btrim(plan #>> '{business,name}'), ''), (select c.business_name from public.clients c where c.id = client_uuid)),
      'type', plan #>> '{business,type}',
      'phone', plan #>> '{business,contact_phone}',
      'email', plan #>> '{business,contact_email}',
      'service_area', plan #>> '{business,service_area}',
      'about', plan #>> '{content_strategy,about_summary}'),
    'services', coalesce((
      select jsonb_agg(jsonb_build_object('name', left(x.name, 160), 'description', (
          select left(d.item ->> 'description', 500)
          from jsonb_array_elements(case when jsonb_typeof(plan #> '{content_strategy,service_descriptions}') = 'array' then plan #> '{content_strategy,service_descriptions}' else '[]'::jsonb end) d(item)
          where jsonb_typeof(d.item) = 'object' and lower(btrim(d.item ->> 'service')) = lower(btrim(x.name)) limit 1)) order by x.place)
      from jsonb_array_elements_text(case when jsonb_typeof(plan -> 'services') = 'array' then plan -> 'services' else '[]'::jsonb end) with ordinality x(name, place)
      where x.place <= 20), '[]'::jsonb),
    'booking', case when booking_slug is null then null else public.get_public_booking_page(booking_slug) end,
    'products', coalesce((
      select jsonb_agg(jsonb_build_object('name', q.name, 'price', q.base_price, 'currency', q.currency_code, 'description', left(coalesce(q.short_description, q.description, ''), 300), 'available', q.available) order by q.place)
      from (
        select p.name, p.base_price, s.currency_code, p.short_description, p.description,
               row_number() over (order by p.featured desc, p.created_at, p.id) as place,
               not exists (select 1 from public.commerce_product_variants v where v.product_id = p.id and v.is_active)
                 or not p.track_inventory
                 or exists (select 1 from public.commerce_product_variants v where v.product_id = p.id and v.is_active and (v.inventory_policy = 'continue' or v.inventory_quantity > v.reserved_quantity)) as available
        from public.commerce_storefronts s join public.commerce_products p on p.storefront_id = s.id
        where s.client_id = client_uuid and s.status = 'active' and p.status = 'active'
        order by p.featured desc, p.created_at, p.id limit 150
      ) q), '[]'::jsonb),
    'entries', coalesce((select jsonb_agg(jsonb_build_object('question', e.question, 'answer', e.answer) order by e.sort_order, e.created_at)
                         from public.client_assistant_entries e where e.client_id = client_uuid and e.enabled), '[]'::jsonb)
  );
end;
$$;

create or replace function public.site_assistant_ai_note(target_client_id uuid, outcome_value text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare today date := (now() at time zone 'utc')::date;
begin
  insert into public.client_assistant_ai_days as d (client_id, day, outcome) values (target_client_id, today, outcome_value)
  on conflict (client_id, day, outcome) do update set times = d.times + 1;
  delete from public.client_assistant_ai_days where client_id = target_client_id and day < today - 400;
end;
$$;

revoke all on function public.get_my_assistant_ai() from public, anon;
revoke all on function public.save_my_assistant_ai(boolean, text) from public, anon;
revoke all on function public.site_assistant_ai_on(text) from public, anon, authenticated;
revoke all on function public.site_assistant_ai_context(text) from public, anon, authenticated;
revoke all on function public.site_assistant_ai_note(uuid, text) from public, anon, authenticated;
grant execute on function public.get_my_assistant_ai() to authenticated;
grant execute on function public.save_my_assistant_ai(boolean, text) to authenticated;
grant execute on function public.site_assistant_ai_on(text) to service_role;
grant execute on function public.site_assistant_ai_context(text) to service_role;
grant execute on function public.site_assistant_ai_note(uuid, text) to service_role;

comment on table public.client_assistant_ai_days is 'How often AI answers on a client''s website worked, per day. Counts only: no question, answer or visitor is kept.';

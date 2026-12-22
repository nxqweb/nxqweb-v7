-- DRAFT 46 (2026-12-22, NOT a real migration, NOT applied): a client's own look for their public booking page (colors, lettering, corners, opening, service layout, logo and its spot).
-- Owner request 2026-12-21: every client's pages should look different. Until this is applied and docs/drafts/patches/46_booking_page_look.patch is in, every booking page keeps its standard look.
-- Test: 46_booking_page_look.test.sql; screen and drift tests: scripts/test-booking-look.mjs.
--
-- DESIGN: one new, empty column on booking_workspaces and three functions. The look is only a list of choices plus one small picture (a logo redrawn in the browser): every value is checked here against
-- a fixed list, so nothing a client sends can become page code. The choice names are the website mixer's (supabase/functions/_shared/design-mixer.mjs); the drift test compares the two lists.
-- Additive: no existing function, table rule or policy changes. Rollback: drop the three functions, the checker and the column.

alter table public.booking_workspaces add column if not exists page_look jsonb;
comment on column public.booking_workspaces.page_look is 'The client''s own look for the public booking page; null = the standard look. Written only by save_my_booking_look().';

-- True only for a complete look made of known choices.
create or replace function public.nxq_booking_look_ok(look jsonb)
returns boolean
language sql
immutable
set search_path = public
as $$
  select jsonb_typeof(look) = 'object'
    and (select count(*) = 10 and bool_and(jsonb_typeof(value) = 'string') from jsonb_each(look))
    and look ?& array['theme_key','color_mode','logo_spot','logo_size','opening','services','fonts','corners','brand_color','logo']
    and look->>'theme_key' = any (array['midnight_blue','charcoal_gold','forest_emerald','royal_violet','navy_gold','warm_earth','fresh_green','bold_red','soft_pastel','ocean_blue'])
    and look->>'color_mode' = any (array['light','dark'])
    and look->>'logo_spot' = any (array['header_panel','header','behind','centered','bar_center','bar_right','opening_left','footer','badge'])
    and look->>'logo_size' = any (array['small','medium','large'])
    and look->>'opening' = any (array['split','centered','photo','block','type'])
    and look->>'services' = any (array['cards','list','tiles'])
    and look->>'fonts' = any (array['crisp','classic','friendly','strong','crafted','sharp'])
    and look->>'corners' = any (array['sharp','soft','round'])
    and look->>'brand_color' ~ '^(#[0-9a-f]{6})?$'
    and look->>'logo' ~ '^(data:image/(png|webp|jpeg);base64,[A-Za-z0-9+/]+={0,2})?$'
$$;
revoke all on function public.nxq_booking_look_ok(jsonb) from public, anon, authenticated;

create or replace function public.get_my_booking_look()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  ws public.booking_workspaces%rowtype;
begin
  ws := public.nxq_my_booking_workspace();
  if ws.id is null then raise exception 'Set up booking first.'; end if;
  return jsonb_build_object(
    'look', ws.page_look,
    'business_name', (select c.business_name from public.clients c where c.id = ws.client_id),
    -- the client's own website choices, for "Match my website"
    'website', (select p.build_plan->'site_options' from public.projects p where p.client_id = ws.client_id and jsonb_typeof(p.build_plan->'site_options') = 'object' order by (p.id = ws.project_id) desc, p.created_at desc limit 1)
  );
end;
$$;

-- look_value null = back to the standard look.
create or replace function public.save_my_booking_look(look_value jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  ws public.booking_workspaces%rowtype;
  next_look jsonb := nullif(look_value, 'null'::jsonb);
begin
  ws := public.nxq_my_booking_workspace();
  if ws.id is null then raise exception 'Set up booking first.'; end if;
  if next_look is not null then
    if length(next_look->>'logo') > 90000 then raise exception 'That picture is too big.'; end if;
    if public.nxq_booking_look_ok(next_look) is not true then raise exception 'That look has a choice we do not know.'; end if;
  end if;
  update public.booking_workspaces set page_look = next_look, updated_at = now() where id = ws.id;
  return jsonb_build_object('look', next_look);
end;
$$;

-- Visitors: only for a page that is open, by the same rule as get_public_booking_page. Returns null for anything else, so it never says whether an address exists.
create or replace function public.get_public_booking_look(slug_value text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select w.page_look
  from public.booking_workspaces w
  where w.public_slug = lower(btrim(coalesce(slug_value, ''))) and w.public_enabled and w.status = 'ready' and public.nxq_booking_client_ok(w.client_id)
$$;

revoke all on function public.get_my_booking_look() from public, anon;
revoke all on function public.save_my_booking_look(jsonb) from public, anon;
revoke all on function public.get_public_booking_look(text) from public;
grant execute on function public.get_my_booking_look() to authenticated;
grant execute on function public.save_my_booking_look(jsonb) to authenticated;
grant execute on function public.get_public_booking_look(text) to anon, authenticated;

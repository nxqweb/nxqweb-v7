-- DRAFT 23 (2026-12-11, NOT applied, NOT in supabase/migrations; owner said yes in chat to building it locally). It stays a draft until 306 to 309 are applied so their apply lists exactly those four; then it would become the next real migration (310).
-- Lets a shop add and edit its own places (shop, stockroom, market stall), its spots (public label for shoppers, private storage label), and each product's low-stock mark and spot at a place.
-- 307 gave clients read access and stock changes only; without this a place could only be created by someone with database access.
-- ADDITIVE: three new functions, no table or policy changes. Writes stay function-only. A client can only touch its own rows. At most 20 active places per shop. A place with stock cannot be switched off (move or count it to zero first).

create or replace function public.commerce_location_save(p_location_id uuid, p_name text, p_address_line text default null, p_city text default null, p_region text default null, p_country_code text default null, p_timezone text default null, p_is_active boolean default true)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := public.current_client_id();
  store uuid; loc public.commerce_locations%rowtype; clean_name text := btrim(coalesce(p_name, '')); new_id uuid;
begin
  if auth.role() <> 'authenticated' or me is null then raise exception 'Client access required.'; end if;
  if length(clean_name) not between 1 and 120 then raise exception 'The place needs a name of 1 to 120 characters.'; end if;
  if p_address_line is not null and length(p_address_line) > 200 then raise exception 'The address is too long.'; end if;
  if p_city is not null and length(p_city) > 100 then raise exception 'The city is too long.'; end if;
  if p_region is not null and length(p_region) > 100 then raise exception 'The region is too long.'; end if;
  if p_country_code is not null and p_country_code !~ '^[A-Z]{2}$' then raise exception 'The country code must be two capital letters.'; end if;
  if p_timezone is not null and not exists (select 1 from pg_timezone_names z where z.name = p_timezone) then raise exception 'That time zone is not recognized.'; end if;
  if p_location_id is null then
    select id into store from public.commerce_storefronts where client_id = me;
    if store is null then raise exception 'Set up your store first.'; end if;
    if (select count(*) from public.commerce_locations where storefront_id = store and is_active) >= 20 then raise exception 'You can have at most 20 active places.'; end if;
    begin
      insert into public.commerce_locations(client_id, storefront_id, name, address_line, city, region, country_code, timezone, is_active)
      values (me, store, clean_name, nullif(btrim(coalesce(p_address_line, '')), ''), nullif(btrim(coalesce(p_city, '')), ''), nullif(btrim(coalesce(p_region, '')), ''), p_country_code, coalesce(p_timezone, 'America/Los_Angeles'), true)
      returning id into new_id;
    exception when unique_violation then raise exception 'You already have a place with that name.';
    end;
    return jsonb_build_object('ok', true, 'location_id', new_id, 'created', true);
  end if;
  select * into loc from public.commerce_locations where id = p_location_id and client_id = me for update;
  if not found then raise exception 'That location was not found.'; end if;
  if p_is_active is false and loc.is_active and exists (select 1 from public.commerce_location_stock s where s.location_id = loc.id and (s.quantity > 0 or s.reserved_quantity > 0)) then
    raise exception 'This place still has stock. Move it or count it down to zero first.';
  end if;
  if p_is_active is true and not loc.is_active and (select count(*) from public.commerce_locations where storefront_id = loc.storefront_id and is_active) >= 20 then raise exception 'You can have at most 20 active places.'; end if;
  begin
    update public.commerce_locations set name = clean_name, address_line = nullif(btrim(coalesce(p_address_line, '')), ''), city = nullif(btrim(coalesce(p_city, '')), ''), region = nullif(btrim(coalesce(p_region, '')), ''),
      country_code = p_country_code, timezone = coalesce(p_timezone, timezone), is_active = coalesce(p_is_active, is_active) where id = loc.id;
  exception when unique_violation then raise exception 'You already have a place with that name.';
  end;
  return jsonb_build_object('ok', true, 'location_id', loc.id, 'created', false);
end;
$$;

create or replace function public.commerce_spot_save(p_location_id uuid, p_spot_id uuid, p_kind text, p_public_label text default null, p_private_label text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := public.current_client_id();
  pub text := nullif(btrim(coalesce(p_public_label, '')), ''); priv text := nullif(btrim(coalesce(p_private_label, '')), ''); new_id uuid; kind_value text := coalesce(p_kind, 'other');
begin
  if auth.role() <> 'authenticated' or me is null then raise exception 'Client access required.'; end if;
  if kind_value not in ('aisle','shelf','counter','storage','other') then raise exception 'That kind of spot is not allowed.'; end if;
  if pub is null and priv is null then raise exception 'Give the spot a public or a private label.'; end if;
  if pub is not null and length(pub) > 80 then raise exception 'The public label is too long.'; end if;
  if priv is not null and length(priv) > 120 then raise exception 'The private label is too long.'; end if;
  if not exists (select 1 from public.commerce_locations l where l.id = p_location_id and l.client_id = me) then raise exception 'That location was not found.'; end if;
  if p_spot_id is null then
    insert into public.commerce_spots(client_id, location_id, kind, public_label, private_label) values (me, p_location_id, kind_value, pub, priv) returning id into new_id;
    return jsonb_build_object('ok', true, 'spot_id', new_id, 'created', true);
  end if;
  update public.commerce_spots set kind = kind_value, public_label = pub, private_label = priv where id = p_spot_id and client_id = me and location_id = p_location_id;
  if not found then raise exception 'That spot was not found.'; end if;
  return jsonb_build_object('ok', true, 'spot_id', p_spot_id, 'created', false);
end;
$$;

-- The low-stock mark and the spot for one product at one place. Creates the (empty) stock row if the product has none there yet. p_spot_id null clears the spot.
create or replace function public.commerce_location_set_stock_settings(p_location_id uuid, p_variant_id uuid, p_low_threshold integer, p_spot_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare me uuid := public.current_client_id();
begin
  if auth.role() <> 'authenticated' or me is null then raise exception 'Client access required.'; end if;
  if p_low_threshold is null or p_low_threshold < 0 or p_low_threshold > 100000 then raise exception 'The low-stock mark must be between 0 and 100000.'; end if;
  if not exists (select 1 from public.commerce_locations l where l.id = p_location_id and l.client_id = me and l.is_active) then raise exception 'That location was not found.'; end if;
  if not exists (select 1 from public.commerce_product_variants v where v.id = p_variant_id and v.client_id = me) then raise exception 'That product was not found.'; end if;
  if p_spot_id is not null and not exists (select 1 from public.commerce_spots s where s.id = p_spot_id and s.client_id = me and s.location_id = p_location_id) then raise exception 'That spot was not found.'; end if;
  insert into public.commerce_location_stock(client_id, location_id, variant_id, quantity, low_threshold, spot_id) values (me, p_location_id, p_variant_id, 0, p_low_threshold, p_spot_id)
  on conflict (location_id, variant_id) do update set low_threshold = excluded.low_threshold, spot_id = excluded.spot_id, updated_at = now();
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.commerce_location_save(uuid, text, text, text, text, text, text, boolean) from public, anon;
revoke all on function public.commerce_spot_save(uuid, uuid, text, text, text) from public, anon;
revoke all on function public.commerce_location_set_stock_settings(uuid, uuid, integer, uuid) from public, anon;
grant execute on function public.commerce_location_save(uuid, text, text, text, text, text, text, boolean) to authenticated;
grant execute on function public.commerce_spot_save(uuid, uuid, text, text, text) to authenticated;
grant execute on function public.commerce_location_set_stock_settings(uuid, uuid, integer, uuid) to authenticated;

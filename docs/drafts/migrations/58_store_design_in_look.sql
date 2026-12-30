-- Draft 58: a store's look can name its one-of-a-kind design (src/lib/storeDesigns.ts). NOT promoted, NOT applied; needs the owner's yes.
-- ON HOLD since 2026-12-26: the shop went back to the normal page. The update at the end would switch the bubble design on again, so remove it before any use.
-- Why: today the store page finds the glass bubble design by the shipped logo file of the shop it was made for. If that shop uploads its own logo, or the owner picks another file, the page
-- would fall back to the normal layout. With this the design is saved in the look itself and stays, whatever the logo is.
-- What: (1) the look may hold "design", from a fixed list (only "bubbles" for now); only the owner can set it. (2) Saving colors on the owner's look page keeps the design that is there.
-- (3) The one shop that has the design today gets it written down. No table, column, policy or grant changes. Both functions are the versions of migration 298 with only those lines added.

create or replace function public.nxq_store_look_problem(look jsonb)
returns text
language plpgsql
immutable
set search_path = public
as $$
declare
  k text; v text;
  color_keys text[] := array['bg','surface','tint','ink','muted','line','accent','accent_dark'];
  own_picture constant text := '^https://[a-z0-9][a-z0-9-]{0,62}\.supabase\.co/storage/v1/object/public/commerce-website-content/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/branding/[a-z0-9][a-z0-9._-]{0,80}\.(png|jpg|jpeg|webp)$';
begin
  if look is null or jsonb_typeof(look) <> 'object' then return 'The look must be an object.'; end if;
  for k in select jsonb_object_keys(look) loop
    if not (k = any (color_keys || array['logo','heading_font','background','background_overlay','design'])) then return 'Unknown look setting: ' || left(k, 40); end if;
  end loop;
  foreach k in array color_keys loop
    if look ? k then
      if jsonb_typeof(look -> k) <> 'string' or (look ->> k) !~ '^#[0-9a-fA-F]{6}$' then return k || ' must be a color like #1d2f4f.'; end if;
    end if;
  end loop;
  if look ? 'heading_font' and (look ->> 'heading_font') not in ('serif', 'sans') then return 'heading_font must be serif or sans.'; end if;
  if look ? 'design' and (jsonb_typeof(look -> 'design') <> 'string' or (look ->> 'design') not in ('bubbles')) then return 'That store design does not exist.'; end if;
  if look ? 'logo' then
    v := look ->> 'logo';
    if jsonb_typeof(look -> 'logo') <> 'string' or v like '%..%'
       or (v !~ '^/brand/[a-z0-9][a-z0-9._-]{0,80}\.(png|jpg|jpeg|webp|svg)$' and v !~ own_picture) then
      return 'The logo must be a file under /brand/ (for example /brand/shop-logo.png) or a picture uploaded to your own store folder.';
    end if;
  end if;
  if look ? 'background' then
    v := look ->> 'background';
    if jsonb_typeof(look -> 'background') <> 'string' or v like '%..%' or v !~ own_picture then
      return 'The background must be a PNG, JPEG or WEBP picture uploaded to your own store folder.';
    end if;
  end if;
  if look ? 'background_overlay' then
    if jsonb_typeof(look -> 'background_overlay') <> 'number' or (look ->> 'background_overlay')::numeric < 0 or (look ->> 'background_overlay')::numeric > 0.75 then
      return 'background_overlay must be a number from 0 to 0.75.';
    end if;
  end if;
  if look ? 'ink' and look ? 'bg' and public.nxq_contrast_ratio(look ->> 'ink', look ->> 'bg') < 4.5 then return 'Text (ink) on the page background is hard to read: it needs a contrast of at least 4.5.'; end if;
  if look ? 'muted' and look ? 'bg' and public.nxq_contrast_ratio(look ->> 'muted', look ->> 'bg') < 4.5 then return 'Soft text (muted) on the page background is hard to read: it needs a contrast of at least 4.5.'; end if;
  if look ? 'accent' and public.nxq_contrast_ratio(look ->> 'accent', '#ffffff') < 4.5 then return 'White text on the accent color is hard to read: the accent needs a contrast of at least 4.5 against white.'; end if;
  if look ? 'accent_dark' and public.nxq_contrast_ratio(look ->> 'accent_dark', '#ffffff') < 4.5 then return 'White text on the dark accent is hard to read: it needs a contrast of at least 4.5 against white.'; end if;
  return null;
end;
$$;
revoke all on function public.nxq_store_look_problem(jsonb) from public, anon, authenticated;

-- The owner's look page can only hold colors, the heading style and a shipped /brand/ logo. When the owner saves it, the client's own background (and their
-- uploaded logo, when the owner's save does not name a logo) must survive. Same function as migration 286 with ONE addition: those pictures are carried over.
-- Owner can still replace the logo by sending one, or remove everything with owner_clear_store_look.
create or replace function public.owner_set_store_look(store_slug_value text, look_value jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  selected public.commerce_storefronts%rowtype;
  problem text;
  cleaned jsonb := '{}'::jsonb;
  existing jsonb;
  k text;
begin
  if not exists (select 1 from public.owner_users where auth_user_id = auth.uid()) then raise exception 'Owner access required.'; end if;
  problem := public.nxq_store_look_problem(look_value);
  if problem is not null then raise exception '%', problem; end if;
  select * into selected from public.commerce_storefronts where store_slug = lower(btrim(coalesce(store_slug_value, ''))) for update;
  if not found then raise exception 'Store not found.'; end if;
  for k in select jsonb_object_keys(look_value) loop
    cleaned := cleaned || jsonb_build_object(k, case when k in ('logo', 'heading_font', 'background', 'background_overlay', 'design') then look_value -> k else to_jsonb(lower(look_value ->> k)) end);
  end loop;
  existing := coalesce(selected.settings -> 'look', '{}'::jsonb);
  if not (look_value ? 'background') and existing ? 'background' then cleaned := cleaned || jsonb_build_object('background', existing -> 'background'); end if;
  if not (look_value ? 'background_overlay') and existing ? 'background_overlay' and cleaned ? 'background' then cleaned := cleaned || jsonb_build_object('background_overlay', existing -> 'background_overlay'); end if;
  if not (look_value ? 'logo') and (existing ->> 'logo') like 'https://%' then cleaned := cleaned || jsonb_build_object('logo', existing -> 'logo'); end if;
  if not (look_value ? 'design') and existing ? 'design' then cleaned := cleaned || jsonb_build_object('design', existing -> 'design'); end if;
  update public.commerce_storefronts
     set settings = jsonb_set(coalesce(settings, '{}'::jsonb), '{look}', cleaned, true), updated_at = now()
   where id = selected.id;
  insert into public.activity_logs(client_id, actor_type, action, details)
  values (selected.client_id, 'owner', 'store_look_set', jsonb_build_object('store_slug', selected.store_slug, 'owner_auth_user_id', auth.uid()));
  return jsonb_build_object('success', true, 'store_slug', selected.store_slug, 'message', 'Saved the look for ' || selected.store_name || '. It shows on the store page right away.');
end;
$$;
revoke all on function public.owner_set_store_look(text, jsonb) from public, anon;
grant execute on function public.owner_set_store_look(text, jsonb) to authenticated;

-- The shop the design was made for keeps it from now on, found by the same shipped logo file the page uses today.
update public.commerce_storefronts
   set settings = jsonb_set(settings, '{look,design}', '"bubbles"'::jsonb, true), updated_at = now()
 where settings -> 'look' ->> 'logo' = '/brand/light-of-the-world-logo-v2.webp' and not (settings -> 'look' ? 'design');

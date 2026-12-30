-- 350 (promoted from draft 77, owner yes; NOT applied until the guarded staging run). Needs the owner's yes and its own guarded staging run.
-- A store can show more than 500 products and still open fast, and a new store can bring in its whole product list at once.
--
-- Order: publish the site of the same commit FIRST. The new page works with the old answer, but the old page would show only the first 48 products of a store with
-- more than 200 live ones. No function deploy is needed. Works before or after draft 66.
--
-- What changes:
--   1. get_public_commerce_storefront   up to 200 live products: exactly the answer of migration 331. Above that: the first 48 products plus "shelf", the numbers the
--                                       filter buttons need (how many products, categories with counts, price steps, anything on sale or sold out).
--   2. get_public_store_shelf_part      NEW, public: all live products of an open store in short form, in up to 10 parts. Asked for only when a shopper searches or filters.
--   3. get_public_store_products        NEW, public: up to 50 products of an open store in full, by address or by option. For one opened product and for a remembered cart.
--   4. set_my_commerce_product_live     the limit of 500 live products now comes from the client's own row, 500 when there is none.
--   5. commerce_usage_limit_overrides   one new empty column, live_product_limit (1 to 10,000), and owner_set_store_limits to fill it in from the owner page.
--   6. enforce_and_record_commerce_usage   the first 500 products of a store do not count against the monthly number of new products. Photos are counted as before.
--   7. get_commerce_usage_summary, get_owner_commerce_usage_summaries   a few more numbers for the pages; the owner's list also shows stores added on top of a website.
-- Nothing here charges anyone, and no visitor learns anything about a product that is not live in an open store.
-- Undo: run the function texts of 331 (1), 104 (4) and 51 (6, 7) again and drop the new functions and the column.

alter table public.commerce_usage_limit_overrides add column if not exists live_product_limit integer;
alter table public.commerce_usage_limit_overrides drop constraint if exists commerce_usage_limit_overrides_live_product_limit_check;
alter table public.commerce_usage_limit_overrides add constraint commerce_usage_limit_overrides_live_product_limit_check check (live_product_limit between 1 and 10000);

create or replace function public.nxq_live_product_limit(target_client_id uuid)
returns integer language sql stable security definer set search_path = public as $$
  select coalesce((select o.live_product_limit from public.commerce_usage_limit_overrides o where o.client_id = target_client_id), 500)
$$;

-- ---------------------------------------------------------------------------------------------------------------------------- what a shopper gets
-- The categories a store shows, each with the ones above it, nearest first (the rule of migration 331).
create or replace function public.nxq_store_category(category_uuid uuid, storefront_uuid uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('slug', c.slug, 'name', c.name, 'sort_order', c.sort_order, 'parents', coalesce((
    with recursive up as (
      select g.id, g.slug, g.name, g.sort_order, g.parent_category_id, 1 as step, array[c.id, g.id] as seen
      from public.commerce_categories g
      where g.id = c.parent_category_id and g.storefront_id = storefront_uuid and g.is_visible = true and g.id <> c.id
      union all
      select g.id, g.slug, g.name, g.sort_order, g.parent_category_id, up.step + 1, up.seen || g.id
      from up join public.commerce_categories g on g.id = up.parent_category_id
      where g.storefront_id = storefront_uuid and g.is_visible = true and not g.id = any(up.seen) and up.step < 5
    )
    select jsonb_agg(jsonb_build_object('slug', up.slug, 'name', up.name, 'sort_order', up.sort_order) order by up.step) from up
  ), '[]'::jsonb))
  from public.commerce_categories c
  where c.id = category_uuid and c.storefront_id = storefront_uuid and c.is_visible = true
$$;

-- Live products in full, in the store's own order. only_ids null = all of them.
create or replace function public.nxq_store_products_in_full(storefront_uuid uuid, only_ids uuid[])
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', p.id,
    'name', p.name,
    'slug', p.slug,
    'short_description', p.short_description,
    'description', p.description,
    'base_price', p.base_price,
    'compare_at_price', p.compare_at_price,
    'image_url', p.image_urls->>0,
    'image_urls', coalesce(p.image_urls, '[]'::jsonb),
    'attributes', '[]'::jsonb,
    'requires_shipping', p.requires_shipping,
    'category', public.nxq_store_category(p.category_id, storefront_uuid),
    'created_at', p.created_at,
    'variants', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', v.id,
        'title', v.title,
        'price', v.price,
        'available_quantity', greatest(v.inventory_quantity - v.reserved_quantity, 0),
        'inventory_policy', case when p.track_inventory then v.inventory_policy else 'continue' end
      ) order by v.is_default desc, v.created_at)
      from public.commerce_product_variants v
      where v.product_id = p.id and v.is_active = true
    ), '[]'::jsonb)
  ) order by p.featured desc, p.updated_at desc, p.id), '[]'::jsonb)
  from public.commerce_products p
  where p.storefront_id = storefront_uuid and p.status = 'active' and (only_ids is null or p.id = any(only_ids))
$$;

-- The numbers behind the filter buttons of a big store. prices: lowest, the three quarter marks, highest.
create or replace function public.nxq_store_shelf(storefront_uuid uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  with items as (
    select p.id, p.category_id, p.compare_at_price, coalesce(min(v.price), p.base_price) as price,
           coalesce(bool_or(not p.track_inventory or v.inventory_policy <> 'deny' or v.inventory_quantity - v.reserved_quantity > 0), false) as in_stock
    from public.commerce_products p
    left join public.commerce_product_variants v on v.product_id = p.id and v.is_active = true
    where p.storefront_id = storefront_uuid and p.status = 'active'
    group by p.id
  ), ranked as (
    select price, row_number() over (order by price) - 1 as place, count(*) over () as n from items where price > 0
  ), counted as materialized ( -- materialized: otherwise the category is looked up once per product instead of once per category
    select category_id, count(*) as n from items where category_id is not null group by category_id
  ), named as materialized (
    select public.nxq_store_category(counted.category_id, storefront_uuid) as category, counted.n from counted
  )
  select jsonb_build_object(
    'total', (select count(*) from items),
    'parts', (select greatest(1, least(10, ceil(count(*) / 1500.0)))::integer from items),
    'on_sale', (select coalesce(bool_or(compare_at_price > price and price > 0), false) from items),
    'sold_out', (select coalesce(bool_or(not in_stock), false) from items),
    'prices', coalesce((select jsonb_agg(price order by place) from ranked where place in (0, floor(n * 0.25), floor(n * 0.5), floor(n * 0.75), n - 1)), '[]'::jsonb),
    'categories', coalesce((select jsonb_agg(named.category || jsonb_build_object('count', named.n)) from named where named.category is not null), '[]'::jsonb)
  )
$$;

create or replace function public.get_public_commerce_storefront(store_slug_value text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $function$
  select jsonb_build_object(
    'store', jsonb_build_object(
      'name', s.store_name,
      'slug', s.store_slug,
      'currency', s.currency_code,
      'paypal_url', nullif(s.settings->>'paypal_url', ''),
      'venmo_url', nullif(s.settings->>'venmo_url', ''),
      'payment_note', s.public_payment_note
    ),
    'products', case when live.n <= 200 then public.nxq_store_products_in_full(s.id, null) else public.nxq_store_products_in_full(s.id, array(
      select p.id from public.commerce_products p where p.storefront_id = s.id and p.status = 'active' order by p.featured desc, p.updated_at desc, p.id limit 48
    )) end
  ) || case when live.n <= 200 then '{}'::jsonb else jsonb_build_object('shelf', public.nxq_store_shelf(s.id)) end
  from public.commerce_storefronts s
  cross join lateral (select count(*) as n from public.commerce_products p where p.storefront_id = s.id and p.status = 'active') live
  where s.store_slug = store_slug_value and s.status = 'active'
$function$;

-- One part of all live products in short form. The parts are cut by id, so they can be asked for at the same time and a product that changes in between is never missed or doubled.
create or replace function public.get_public_store_shelf_part(store_slug_value text, part_number integer, part_count integer)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  store_uuid uuid;
  from_id uuid;
  below_id uuid;
begin
  if part_count is null or part_number is null or part_count not between 1 and 10 or part_number not between 1 and part_count then raise exception 'Unknown part.'; end if;
  select id into store_uuid from public.commerce_storefronts where store_slug = store_slug_value and status = 'active';
  if store_uuid is null then return null; end if;
  from_id := (lpad(to_hex((part_number - 1) * 4294967296 / part_count), 8, '0') || '-0000-0000-0000-000000000000')::uuid;
  below_id := case when part_number < part_count then (lpad(to_hex(part_number * 4294967296 / part_count), 8, '0') || '-0000-0000-0000-000000000000')::uuid end;
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', p.id,
      'name', p.name,
      'slug', p.slug,
      'text', left(coalesce(nullif(btrim(p.short_description), ''), p.description), 160),
      'base_price', p.base_price,
      'compare_at_price', p.compare_at_price,
      'image_url', p.image_urls->>0,
      'requires_shipping', p.requires_shipping,
      'category', (select c.slug from public.commerce_categories c where c.id = p.category_id and c.storefront_id = store_uuid and c.is_visible = true),
      'featured', p.featured,
      'created_at', p.created_at,
      'updated_at', p.updated_at,
      'variants', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', v.id,
          'title', v.title,
          'price', v.price,
          'available_quantity', greatest(v.inventory_quantity - v.reserved_quantity, 0),
          'inventory_policy', case when p.track_inventory then v.inventory_policy else 'continue' end
        ) order by v.is_default desc, v.created_at)
        from public.commerce_product_variants v
        where v.product_id = p.id and v.is_active = true
      ), '[]'::jsonb)
    )), '[]'::jsonb)
    from public.commerce_products p
    where p.storefront_id = store_uuid and p.status = 'active' and p.id >= from_id and (below_id is null or p.id < below_id)
  );
end;
$$;

create or replace function public.get_public_store_products(store_slug_value text, product_slugs text[] default '{}', variant_ids uuid[] default '{}')
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  store_uuid uuid;
begin
  if coalesce(cardinality(product_slugs), 0) + coalesce(cardinality(variant_ids), 0) not between 1 and 50 then raise exception 'Ask for 1 to 50 products.'; end if;
  select id into store_uuid from public.commerce_storefronts where store_slug = store_slug_value and status = 'active';
  if store_uuid is null then return null; end if;
  return public.nxq_store_products_in_full(store_uuid, array(
    select p.id from public.commerce_products p where p.storefront_id = store_uuid and p.slug = any(product_slugs)
    union
    select v.product_id from public.commerce_product_variants v where v.id = any(variant_ids) and v.storefront_id = store_uuid
  ));
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------------- limits
create or replace function public.set_my_commerce_product_live(product_uuid uuid, make_active boolean, primary_image_url text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  client_uuid uuid;
  product_row public.commerce_products%rowtype;
  live_count integer;
  clean_image text;
begin
  client_uuid := public.current_client_id();
  if client_uuid is null then raise exception 'Client workspace not found.'; end if;

  select * into product_row from public.commerce_products
  where id = product_uuid and client_id = client_uuid for update;
  if product_row.id is null then raise exception 'Product was not found in this workspace.'; end if;

  clean_image := nullif(trim(coalesce(primary_image_url, '')), '');
  if clean_image is not null and clean_image !~* '^https://[^\s]+$' then
    raise exception 'Product image must be a valid HTTPS URL.';
  end if;

  if make_active then
    if product_row.base_price < 0 then raise exception 'Product price is invalid.'; end if;
    -- Many products can be shown at once: one at a time per client, so the count is right.
    perform pg_advisory_xact_lock(hashtextextended('live-products:' || client_uuid::text, 0));
    select count(*) into live_count from public.commerce_products
    where client_id = client_uuid and status = 'active' and id <> product_uuid;
    if live_count >= public.nxq_live_product_limit(client_uuid) then raise exception 'This workspace has reached its live product limit.'; end if;
  end if;

  update public.commerce_products
  set status = case when make_active then 'active' else 'draft' end,
      image_urls = case when clean_image is null then image_urls else jsonb_build_array(clean_image) end,
      updated_at = now()
  where id = product_uuid;

  return jsonb_build_object('ok', true, 'status', case when make_active then 'active' else 'draft' end);
end;
$$;

create or replace function public.enforce_and_record_commerce_usage()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  acting_client uuid;
  limits jsonb;
  used_count integer;
  limit_count integer;
  usage_name text;
begin
  acting_client := public.current_client_id();

  -- Owner, service-role, and system imports are governed by owner controls instead.
  if acting_client is null or acting_client <> new.client_id then
    return new;
  end if;

  -- NEW: filling a new store. The first 500 products are not counted; the monthly number is for what comes after.
  if tg_table_name = 'commerce_products' then
    if (select count(*) from public.commerce_products where client_id = new.client_id) < 500 then return new; end if;
  end if;

  limits := public.get_commerce_usage_limits(new.client_id);

  if tg_table_name = 'commerce_products' then
    usage_name := 'product_created';
    limit_count := (limits->>'monthly_product_limit')::integer;
  elsif tg_table_name = 'commerce_product_media' then
    usage_name := 'image_uploaded';
    limit_count := (limits->>'monthly_image_limit')::integer;

    if new.file_size is not null and new.file_size > (limits->>'max_image_bytes')::bigint then
      raise exception 'Image exceeds the % MB file limit.', round(((limits->>'max_image_bytes')::numeric / 1048576), 0);
    end if;
  else
    return new;
  end if;

  select count(*) into used_count
  from public.commerce_usage_events
  where client_id = new.client_id
    and usage_type = usage_name
    and occurred_at >= date_trunc('month', now())
    and occurred_at < date_trunc('month', now()) + interval '1 month';

  if used_count >= limit_count then
    raise exception 'Monthly Commerce % limit reached (%). Existing items can still be edited.',
      case when usage_name = 'product_created' then 'product' else 'image' end,
      limit_count;
  end if;

  insert into public.commerce_usage_events(client_id, usage_type, resource_id)
  values (new.client_id, usage_name, new.id)
  on conflict (usage_type, resource_id) do nothing;

  return new;
end;
$$;

create or replace function public.get_commerce_usage_summary(target_client_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  client_uuid uuid;
  limits jsonb;
  month_start timestamptz := date_trunc('month', now());
  next_month timestamptz := date_trunc('month', now()) + interval '1 month';
  products_used integer;
  images_used integer;
  products_total integer;
  products_live integer;
begin
  client_uuid := coalesce(target_client_id, public.current_client_id());

  if client_uuid is null then
    raise exception 'Client workspace not found.';
  end if;

  if target_client_id is not null
     and target_client_id <> public.current_client_id()
     and not public.is_nxq_owner() then
    raise exception 'Owner access required.';
  end if;

  limits := public.get_commerce_usage_limits(client_uuid);

  select count(*) filter (where usage_type = 'product_created'),
         count(*) filter (where usage_type = 'image_uploaded')
  into products_used, images_used
  from public.commerce_usage_events
  where client_id = client_uuid
    and occurred_at >= month_start
    and occurred_at < next_month;

  select count(*), count(*) filter (where status = 'active') into products_total, products_live from public.commerce_products where client_id = client_uuid;

  return limits || jsonb_build_object(
    'client_id', client_uuid,
    'month_start', month_start,
    'resets_at', next_month,
    'products_used', coalesce(products_used, 0),
    'images_used', coalesce(images_used, 0),
    'products_remaining', greatest((limits->>'monthly_product_limit')::integer - coalesce(products_used, 0), 0),
    'images_remaining', greatest((limits->>'monthly_image_limit')::integer - coalesce(images_used, 0), 0),
    'products_total', products_total,
    'products_live', products_live,
    'live_product_limit', public.nxq_live_product_limit(client_uuid),
    'start_products_left', greatest(500 - products_total, 0)
  );
end;
$$;

create or replace function public.get_owner_commerce_usage_summaries()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select case when public.is_nxq_owner() then coalesce(jsonb_agg(
    public.get_commerce_usage_summary(client.id)
    || jsonb_build_object(
      'business_name', client.business_name,
      'contact_email', client.contact_email,
      'monthly_price', client.monthly_price,
      'live_product_override', own.live_product_limit,
      'monthly_product_override', own.monthly_product_limit
    ) order by client.business_name
  ), '[]'::jsonb) else '[]'::jsonb end
  from public.clients client left join public.commerce_usage_limit_overrides own on own.client_id = client.id
  where exists (select 1 from public.product_families family where family.id = client.product_family_id and family.slug = 'commerce')
     or exists (select 1 from public.client_products part where part.client_id = client.id and part.product_family_slug = 'commerce' and part.status <> 'cancelled')
$$;

-- Null for a number = back to the normal one.
create or replace function public.owner_set_store_limits(target_client_id uuid, live_products integer, monthly_products integer)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_nxq_owner() then raise exception 'Owner access required.'; end if;
  if not exists (select 1 from public.clients where id = target_client_id) then raise exception 'Client not found.'; end if;
  if live_products is not null and live_products not between 1 and 10000 then raise exception 'Live products must be between 1 and 10,000.'; end if;
  if monthly_products is not null and monthly_products not between 1 and 10000 then raise exception 'New products a month must be between 1 and 10,000.'; end if;
  insert into public.commerce_usage_limit_overrides(client_id, live_product_limit, monthly_product_limit, updated_at, updated_by)
  values (target_client_id, live_products, monthly_products, now(), auth.uid())
  on conflict (client_id) do update set live_product_limit = excluded.live_product_limit, monthly_product_limit = excluded.monthly_product_limit, updated_at = now(), updated_by = auth.uid();
  return public.get_commerce_usage_summary(target_client_id);
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------------- who may call what
revoke all on function public.nxq_live_product_limit(uuid) from public, anon, authenticated;
revoke all on function public.nxq_store_category(uuid, uuid) from public, anon, authenticated;
revoke all on function public.nxq_store_products_in_full(uuid, uuid[]) from public, anon, authenticated;
revoke all on function public.nxq_store_shelf(uuid) from public, anon, authenticated;
revoke all on function public.get_public_store_shelf_part(text, integer, integer) from public;
revoke all on function public.get_public_store_products(text, text[], uuid[]) from public;
revoke all on function public.owner_set_store_limits(uuid, integer, integer) from public, anon;
grant execute on function public.get_public_store_shelf_part(text, integer, integer) to anon, authenticated;
grant execute on function public.get_public_store_products(text, text[], uuid[]) to anon, authenticated;
grant execute on function public.owner_set_store_limits(uuid, integer, integer) to authenticated;

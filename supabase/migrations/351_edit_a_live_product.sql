-- 351 (promoted from draft 81, owner yes 2026-12-26; NOT applied until the guarded staging run): changing a product no longer takes it out of the store. No table or column changes.
-- 1. Until now, saving a change to a product that customers could see hid it from the store, gave it a new web address, and threw its sizes and scents away to make new ones.
--    With them went their stock per location, their stock history and the link from open orders, so stock was counted wrong after that. Two products with the same name could not be
--    saved at all. Now a visible product stays visible, its address stays, and every choice is changed in place.
-- 2. The owner's list of stores also shows a store that was added to a website. It only knew clients whose main plan is a store.
-- The page works with and without this (it reads the status that comes back). The numbers in "inventory_quantity_shown" are sent by the page from the same commit on.

create or replace function public.save_my_commerce_product(product_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  client_uuid uuid;
  storefront_uuid uuid;
  product_uuid uuid;
  saved_product public.commerce_products%rowtype;
  product_name text;
  product_slug text;
  product_price numeric;
  attribute_item jsonb;
  variant_item jsonb;
  attribute_position integer := 0;
  variant_position integer := 0;
  -- NEW
  editing_variants boolean := false; -- a form that sends no choices leaves them as they are
  known_variant public.commerce_product_variants%rowtype;
  kept_variants uuid[] := '{}';
  new_quantity integer;
begin
  client_uuid := public.current_client_id();
  if client_uuid is null then
    raise exception 'Client workspace not found.';
  end if;

  if product_payload is null or jsonb_typeof(product_payload) <> 'object' then
    raise exception 'Product payload must be an object.';
  end if;

  storefront_uuid := public.ensure_my_commerce_storefront();
  product_name := nullif(trim(coalesce(product_payload->>'name', '')), '');
  if product_name is null then
    raise exception 'Product name is required.';
  end if;

  product_slug := lower(regexp_replace(product_name, '[^a-zA-Z0-9]+', '-', 'g'));
  product_slug := trim(both '-' from product_slug);
  if product_slug = '' then
    raise exception 'Product name must include letters or numbers.';
  end if;

  begin
    product_price := coalesce(nullif(product_payload->>'base_price', '')::numeric, 0);
  exception when invalid_text_representation then
    raise exception 'Product price must be a valid number.';
  end;
  if product_price < 0 then
    raise exception 'Product price cannot be negative.';
  end if;

  if nullif(product_payload->>'id', '') is not null then
    product_uuid := (product_payload->>'id')::uuid;
    select * into saved_product
    from public.commerce_products
    where id = product_uuid
      and client_id = client_uuid
      and storefront_id = storefront_uuid
    for update;

    if saved_product.id is null then
      raise exception 'Product was not found in this client workspace.';
    end if;

    editing_variants := jsonb_typeof(product_payload->'variants') = 'array' and jsonb_array_length(product_payload->'variants') > 0;
    -- NEW: a product that customers can see stays visible, and its web address never changes.
    update public.commerce_products
    set name = product_name,
        short_description = nullif(trim(coalesce(product_payload->>'short_description','')), ''),
        description = nullif(trim(coalesce(product_payload->>'description','')), ''),
        product_type = coalesce(nullif(product_payload->>'product_type',''), 'physical'),
        status = case when saved_product.status = 'active' then 'active' else 'draft' end,
        base_price = product_price,
        compare_at_price = nullif(product_payload->>'compare_at_price','')::numeric,
        sku = nullif(trim(coalesce(product_payload->>'sku','')), ''),
        track_inventory = coalesce((product_payload->>'track_inventory')::boolean, true),
        requires_shipping = coalesce((product_payload->>'requires_shipping')::boolean, true),
        taxable = coalesce((product_payload->>'taxable')::boolean, true),
        featured = coalesce((product_payload->>'featured')::boolean, false),
        seo_title = nullif(trim(coalesce(product_payload->>'seo_title','')), ''),
        seo_description = nullif(trim(coalesce(product_payload->>'seo_description','')), ''),
        updated_at = now()
    where id = product_uuid
    returning * into saved_product;

    delete from public.commerce_product_attributes where product_id = product_uuid;
    -- NEW: the choices (sizes, scents) are changed in place, see below. Their codes and the default mark are set again there.
    if editing_variants then update public.commerce_product_variants set is_default = false, sku = null where product_id = product_uuid; end if;
  else
    product_slug := product_slug || '-' || left(replace(gen_random_uuid()::text, '-', ''), 6);

    insert into public.commerce_products (
      client_id, storefront_id, name, slug, short_description, description,
      product_type, status, base_price, compare_at_price, sku, track_inventory,
      requires_shipping, taxable, featured, seo_title, seo_description
    ) values (
      client_uuid,
      storefront_uuid,
      product_name,
      product_slug,
      nullif(trim(coalesce(product_payload->>'short_description','')), ''),
      nullif(trim(coalesce(product_payload->>'description','')), ''),
      coalesce(nullif(product_payload->>'product_type',''), 'physical'),
      'draft',
      product_price,
      nullif(product_payload->>'compare_at_price','')::numeric,
      nullif(trim(coalesce(product_payload->>'sku','')), ''),
      coalesce((product_payload->>'track_inventory')::boolean, true),
      coalesce((product_payload->>'requires_shipping')::boolean, true),
      coalesce((product_payload->>'taxable')::boolean, true),
      coalesce((product_payload->>'featured')::boolean, false),
      nullif(trim(coalesce(product_payload->>'seo_title','')), ''),
      nullif(trim(coalesce(product_payload->>'seo_description','')), '')
    ) returning * into saved_product;
    product_uuid := saved_product.id;
  end if;

  if jsonb_typeof(coalesce(product_payload->'attributes', '[]'::jsonb)) <> 'array' then
    raise exception 'Product attributes must be an array.';
  end if;

  for attribute_item in select * from jsonb_array_elements(coalesce(product_payload->'attributes', '[]'::jsonb))
  loop
    if nullif(trim(coalesce(attribute_item->>'label','')), '') is not null
       and nullif(trim(coalesce(attribute_item->>'value','')), '') is not null then
      attribute_position := attribute_position + 1;
      insert into public.commerce_product_attributes (
        client_id, storefront_id, product_id, attribute_key,
        attribute_label, attribute_value, sort_order
      ) values (
        client_uuid,
        storefront_uuid,
        product_uuid,
        coalesce(
          nullif(trim(coalesce(attribute_item->>'key','')), ''),
          'detail_' || attribute_position::text
        ),
        trim(attribute_item->>'label'),
        trim(attribute_item->>'value'),
        attribute_position
      );
    end if;
  end loop;

  if jsonb_typeof(coalesce(product_payload->'variants', '[]'::jsonb)) <> 'array' then
    raise exception 'Product variants must be an array.';
  end if;

  for variant_item in select * from jsonb_array_elements(coalesce(product_payload->'variants', '[]'::jsonb))
  loop
    variant_position := variant_position + 1;

    -- NEW: a choice the store already has is updated. Its open orders, its stock per location and its history stay with it.
    known_variant := null;
    if editing_variants and coalesce(variant_item->>'id', '') ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then
      select * into known_variant from public.commerce_product_variants
      where id = (variant_item->>'id')::uuid and product_id = product_uuid and client_id = client_uuid and id <> all (kept_variants)
      for update;
    end if;

    if known_variant.id is not null then
      kept_variants := kept_variants || known_variant.id;
      new_quantity := greatest(coalesce(nullif(variant_item->>'inventory_quantity','')::integer, known_variant.inventory_quantity), 0);
      -- When the form says which number it was showing, only the difference counts: something may have been sold while it was open.
      if nullif(variant_item->>'inventory_quantity_shown','') is not null then
        new_quantity := greatest(known_variant.inventory_quantity + new_quantity - (variant_item->>'inventory_quantity_shown')::integer, 0);
      end if;
      update public.commerce_product_variants
      set title = coalesce(nullif(trim(variant_item->>'title'), ''), title),
          sku = nullif(trim(coalesce(variant_item->>'sku','')), ''),
          option_values = case when coalesce(variant_item->'option_values', '{}'::jsonb) = '{}'::jsonb then option_values else variant_item->'option_values' end,
          price = coalesce(nullif(variant_item->>'price','')::numeric, product_price),
          inventory_quantity = new_quantity,
          incoming_quantity = greatest(coalesce(nullif(variant_item->>'incoming_quantity','')::integer, incoming_quantity), 0),
          low_stock_threshold = greatest(coalesce(nullif(variant_item->>'low_stock_threshold','')::integer, low_stock_threshold), 0),
          reorder_point = greatest(coalesce(nullif(variant_item->>'reorder_point','')::integer, reorder_point), 0),
          inventory_location = nullif(trim(coalesce(variant_item->>'inventory_location','')), ''),
          inventory_policy = coalesce(nullif(variant_item->>'inventory_policy',''), inventory_policy),
          is_default = variant_position = 1,
          is_active = coalesce((variant_item->>'is_active')::boolean, true),
          updated_at = now()
      where id = known_variant.id;
      if new_quantity <> known_variant.inventory_quantity then
        insert into public.commerce_inventory_movements (client_id, storefront_id, product_id, variant_id, movement_type, quantity_delta, quantity_after, reference_type, note, actor_user_id)
        values (client_uuid, storefront_uuid, product_uuid, known_variant.id, 'adjustment', new_quantity - known_variant.inventory_quantity, new_quantity, 'client_portal', 'Changed on the product form.', auth.uid());
      end if;
      continue;
    end if;

    insert into public.commerce_product_variants (
      client_id, storefront_id, product_id, title, sku, option_values,
      price, inventory_quantity, reserved_quantity, incoming_quantity,
      low_stock_threshold, reorder_point, inventory_location,
      inventory_policy, is_default, is_active, created_at
    ) values (
      client_uuid,
      storefront_uuid,
      product_uuid,
      coalesce(nullif(trim(variant_item->>'title'), ''), case when variant_position = 1 then 'Default' else 'Variant ' || variant_position end),
      nullif(trim(coalesce(variant_item->>'sku','')), ''),
      coalesce(variant_item->'option_values', '{}'::jsonb),
      coalesce(nullif(variant_item->>'price','')::numeric, product_price),
      greatest(coalesce(nullif(variant_item->>'inventory_quantity','')::integer, 0), 0),
      0, -- NEW: only an order reserves stock, never a form
      greatest(coalesce(nullif(variant_item->>'incoming_quantity','')::integer, 0), 0),
      greatest(coalesce(nullif(variant_item->>'low_stock_threshold','')::integer, 5), 0),
      greatest(coalesce(nullif(variant_item->>'reorder_point','')::integer, 5), 0),
      nullif(trim(coalesce(variant_item->>'inventory_location','')), ''),
      coalesce(nullif(variant_item->>'inventory_policy',''), 'deny'),
      variant_position = 1,
      true,
      clock_timestamp() -- keeps the order they were written in
    ) returning id into known_variant.id;
    kept_variants := kept_variants || known_variant.id;
  end loop;

  -- NEW: choices the client took out. One that an open order or a bag still needs is only switched off.
  if editing_variants then
    update public.commerce_product_variants v set is_active = false, updated_at = now()
    where v.product_id = product_uuid and v.id <> all (kept_variants)
      and (exists (select 1 from public.commerce_cart_items c where c.variant_id = v.id)
        or exists (select 1 from public.commerce_order_items i join public.commerce_orders o on o.id = i.order_id
                   where i.variant_id = v.id and o.fulfillment_stage not in ('delivered', 'cancelled', 'refunded')));
    delete from public.commerce_product_variants v
    where v.product_id = product_uuid and v.id <> all (kept_variants) and v.is_active
      and not exists (select 1 from public.commerce_cart_items c where c.variant_id = v.id);
  end if;

  if variant_position = 0 and not exists (select 1 from public.commerce_product_variants where product_id = product_uuid) then
    insert into public.commerce_product_variants (
      client_id, storefront_id, product_id, title, sku, price,
      inventory_quantity, low_stock_threshold, reorder_point, is_default
    ) values (
      client_uuid,
      storefront_uuid,
      product_uuid,
      'Default',
      saved_product.sku,
      saved_product.base_price,
      0,
      5,
      5,
      true
    );
  end if;

  insert into public.activity_logs (client_id, actor_type, action, details)
  values (
    client_uuid,
    'client',
    'commerce_product_saved',
    jsonb_build_object('product_id', product_uuid, 'product_name', product_name, 'status', saved_product.status)
  );

  return jsonb_build_object(
    'id', product_uuid,
    'status', saved_product.status,
    'message', case when saved_product.status = 'active' then 'Product saved. Customers see the change now.' else 'Product draft saved.' end
  );
end;
$$;
revoke all on function public.save_my_commerce_product(jsonb) from public, anon;
grant execute on function public.save_my_commerce_product(jsonb) to authenticated;

create or replace function public.get_owner_commerce_reviews()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_nxq_owner() then
    raise exception 'Owner access required.';
  end if;

  return coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'client_id', c.id,
        'business_name', c.business_name,
        'contact_email', c.contact_email,
        'monthly_price', c.monthly_price,
        'intake', to_jsonb(i),
        'storefront_status', s.status,
        'product_count', (
          select count(*)
          from public.commerce_products p
          where p.client_id = c.id
        ),
        'missing_image_count', (
          select count(*)
          from public.commerce_products p
          where p.client_id = c.id
            and not exists (
              select 1
              from public.commerce_product_media m
              where m.product_id = p.id
            )
        ),
        'missing_category_count', (
          select count(*)
          from public.commerce_products p
          where p.client_id = c.id
            and p.category_id is null
        ),
        'low_stock_count', (
          select count(*)
          from public.commerce_product_variants v
          where v.client_id = c.id
            and v.is_active = true
            and greatest(v.inventory_quantity - v.reserved_quantity, 0) <= v.low_stock_threshold
        ),
        'out_of_stock_count', (
          select count(*)
          from public.commerce_product_variants v
          where v.client_id = c.id
            and v.is_active = true
            and greatest(v.inventory_quantity - v.reserved_quantity, 0) <= 0
        )
      )
      order by coalesce(i.submitted_at, i.updated_at) desc nulls last
    )
    from public.clients c
    left join public.commerce_intakes i
      on i.client_id = c.id
    left join public.commerce_storefronts s
      on s.client_id = c.id
    -- NEW: a store that was added to a website counts too, like on the usage page.
    where exists (select 1 from public.product_families f where f.id = c.product_family_id and f.slug = 'commerce')
       or exists (select 1 from public.client_products part where part.client_id = c.id and part.product_family_slug = 'commerce' and part.status <> 'cancelled')
  ), '[]'::jsonb);
end;
$$;
revoke all on function public.get_owner_commerce_reviews() from public, anon;
grant execute on function public.get_owner_commerce_reviews() to authenticated;

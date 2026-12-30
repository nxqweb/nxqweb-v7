-- Migration 324 (promoted from draft 41 on 2026-12-21, owner chose Option A on the decision card): the public store page learns each product's category and the day it was added.
--
-- Why: clients already sort their products into categories (migration 044), but the public store never sees them. With these two extra facts the store page
-- shows category buttons and a "Newest" sort. The screen code is already in src/ and simply shows no category buttons until this is applied.
--
-- What changes: one existing function is replaced, get_public_commerce_storefront. Its text is the version in force (migration 289) plus two fields per product:
--   category    { slug, name, sort_order } or null. Only a category the client marked visible, and only from the same store.
--   created_at  when the product was added
-- No table, policy, grant, price or stock rule changes. Undo: run the function text of migration 289 again.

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
    'products', coalesce((
      select jsonb_agg(jsonb_build_object(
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
        'category', (
          select jsonb_build_object('slug', c.slug, 'name', c.name, 'sort_order', c.sort_order)
          from public.commerce_categories c
          where c.id = p.category_id and c.storefront_id = s.id and c.is_visible = true
        ),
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
      ) order by p.featured desc, p.updated_at desc)
      from public.commerce_products p
      where p.storefront_id = s.id and p.status = 'active'
    ), '[]'::jsonb)
  )
  from public.commerce_storefronts s
  where s.store_slug = store_slug_value and s.status = 'active'
$function$;

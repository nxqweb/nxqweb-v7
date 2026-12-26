-- 331 (store subcategories): promoted from draft 51 on 2026-12-24 (owner said yes in chat). NOT applied until the guarded staging run.
-- The public store page learns which category a subcategory belongs to.
--
-- Why: clients can put a category under a "parent category", but the store shows them all in one flat row, and a parent does not include the products of its
-- subcategories. The screen code is already in src/ and shows the flat row until this is applied.
--
-- What changes: one existing function is replaced, get_public_commerce_storefront. Its text is the version in force (migration 324) plus one field:
--   category.parents   the categories above this one, nearest first: [{ slug, name, sort_order }]. Only visible ones of the same store; a hidden parent ends
--                      the list. At most 5 steps, and a circle (A under B under A) stops instead of looping.
-- No table, policy, grant, price or stock rule changes. Undo: run the function text of migration 324 again.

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
          select jsonb_build_object('slug', c.slug, 'name', c.name, 'sort_order', c.sort_order, 'parents', coalesce((
            with recursive up as (
              select g.id, g.slug, g.name, g.sort_order, g.parent_category_id, 1 as step, array[c.id, g.id] as seen
              from public.commerce_categories g
              where g.id = c.parent_category_id and g.storefront_id = s.id and g.is_visible = true and g.id <> c.id
              union all
              select g.id, g.slug, g.name, g.sort_order, g.parent_category_id, up.step + 1, up.seen || g.id
              from up join public.commerce_categories g on g.id = up.parent_category_id
              where g.storefront_id = s.id and g.is_visible = true and not g.id = any(up.seen) and up.step < 5
            )
            select jsonb_agg(jsonb_build_object('slug', up.slug, 'name', up.name, 'sort_order', up.sort_order) order by up.step) from up
          ), '[]'::jsonb))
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

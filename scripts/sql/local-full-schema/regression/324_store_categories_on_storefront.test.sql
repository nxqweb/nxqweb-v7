-- Regression test for migration 324 (promoted from draft 41; categories on the public store page). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
begin;
-- These made-up clients have a store: draft 66 (parts of one site) only opens a store for a client who has the Store product.
create function pg_temp.has_a_store() returns trigger language plpgsql as $has$ begin insert into public.client_products (client_id, product_family_slug) values (new.id, 'commerce') on conflict do nothing; return new; end $has$;
create trigger zz_test_has_a_store after insert on public.clients for each row execute function pg_temp.has_a_store();
select set_config('request.jwt.claim.role', 'service_role', true);

insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
 ('eeeeeeee-0000-0000-0000-0000000040a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','cat-one@synthetic.invalid','',now(),'{}','{"business_name":"Cat Shop One","product_family_slug":"business"}'),
 ('eeeeeeee-0000-0000-0000-0000000040a2','00000000-0000-0000-0000-000000000000','authenticated','authenticated','cat-two@synthetic.invalid','',now(),'{}','{"business_name":"Cat Shop Two","product_family_slug":"business"}');
insert into public.commerce_storefronts (client_id, store_name, store_slug, status, settings)
select c.id, v.name, v.slug, 'active', '{"paypal_url":"https://paypal.me/catshop"}'::jsonb
from (values ('eeeeeeee-0000-0000-0000-0000000040a1'::uuid, 'Cat Shop One', 'cat-shop-one'), ('eeeeeeee-0000-0000-0000-0000000040a2'::uuid, 'Cat Shop Two', 'cat-shop-two')) as v(uid, name, slug)
join public.clients c on c.auth_user_id = v.uid;
insert into public.commerce_categories (id, client_id, storefront_id, name, slug, sort_order, is_visible)
select v.id, s.client_id, s.id, v.name, v.slug, v.pos, v.shown
from (values ('eeeeeeee-0000-0000-0000-00000040c001'::uuid, 'cat-shop-one', 'Candles', 'candles', 2, true),
             ('eeeeeeee-0000-0000-0000-00000040c002'::uuid, 'cat-shop-one', 'Secret', 'secret', 1, false),
             ('eeeeeeee-0000-0000-0000-00000040c003'::uuid, 'cat-shop-two', 'Other store', 'other-store', 1, true)) as v(id, store, name, slug, pos, shown)
join public.commerce_storefronts s on s.store_slug = v.store;
insert into public.commerce_products (id, client_id, storefront_id, name, slug, status, category_id)
select v.id, s.client_id, s.id, v.name, v.slug, v.status, v.cat
from public.commerce_storefronts s,
     (values ('eeeeeeee-0000-0000-0000-00000040f001'::uuid, 'Vanilla', 'vanilla', 'active', 'eeeeeeee-0000-0000-0000-00000040c001'::uuid),
             ('eeeeeeee-0000-0000-0000-00000040f002'::uuid, 'Hidden cat', 'hidden-cat', 'active', 'eeeeeeee-0000-0000-0000-00000040c002'::uuid),
             ('eeeeeeee-0000-0000-0000-00000040f003'::uuid, 'No cat', 'no-cat', 'active', null),
             ('eeeeeeee-0000-0000-0000-00000040f004'::uuid, 'Wrong store cat', 'wrong-cat', 'active', 'eeeeeeee-0000-0000-0000-00000040c003'::uuid),
             ('eeeeeeee-0000-0000-0000-00000040f005'::uuid, 'Draft', 'draft-product', 'draft', 'eeeeeeee-0000-0000-0000-00000040c001'::uuid)) as v(id, name, slug, status, cat)
where s.store_slug = 'cat-shop-one';

do $$
declare
  r jsonb;
  item jsonb;
begin
  if not has_function_privilege('anon', 'public.get_public_commerce_storefront(text)', 'execute') then raise exception 'shoppers must still be able to read a store'; end if;
  -- through the function the page really calls
  r := public.get_public_stripe_ready_commerce_storefront('cat-shop-one');
  if jsonb_array_length(r->'products') <> 4 then raise exception 'only active products: %', r->'products'; end if;
  select p into item from jsonb_array_elements(r->'products') p where p->>'slug' = 'vanilla';
  if item->'category' is distinct from '{"slug":"candles","name":"Candles","sort_order":2,"parents":[]}'::jsonb then raise exception 'category wrong: %', item; end if;
  if (item->>'created_at')::timestamptz is null then raise exception 'created_at missing: %', item; end if;
  if exists (select 1 from jsonb_array_elements(r->'products') p where p->>'slug' <> 'vanilla' and jsonb_typeof(p->'category') <> 'null') then raise exception 'a hidden, missing or foreign category must be null: %', r->'products'; end if;
  if r::text ilike '%secret%' or r::text ilike '%other store%' then raise exception 'a hidden or foreign category name leaked'; end if;
  -- everything the page read before is still there
  if not (item ?& array['id','name','slug','short_description','description','base_price','compare_at_price','image_url','image_urls','attributes','requires_shipping','variants']) then raise exception 'an old field went missing: %', item; end if;
  if r->'store'->>'paypal_url' is distinct from 'https://paypal.me/catshop' then raise exception 'store block changed: %', r->'store'; end if;
  if public.get_public_commerce_storefront('no-such-store') is not null then raise exception 'an unknown store must return nothing'; end if;
end $$;

select 'DRAFT_TEST_OK';
rollback;

-- Regression test for migration 331 (promoted from draft 51; subcategories on the public store). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
begin;
select set_config('request.jwt.claim.role', 'service_role', true);
insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
 ('eeeeeeee-0000-0000-0000-0000000051a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','sub-one@synthetic.invalid','',now(),'{}','{"business_name":"Sub One","product_family_slug":"business"}');

do $$
declare
  one uuid; store uuid; top uuid; mid uuid; low uuid; hidden uuid; ans jsonb;
  function_text text := pg_get_functiondef('public.get_public_commerce_storefront(text)'::regprocedure);
begin
  if function_text not like '%security definer%' and function_text not like '%SECURITY DEFINER%' then raise exception 'must stay security definer'; end if;
  if not has_function_privilege('anon', 'public.get_public_commerce_storefront(text)', 'execute') then raise exception 'visitors must still be able to open a store'; end if;
  select id into one from public.clients where auth_user_id = 'eeeeeeee-0000-0000-0000-0000000051a1';
  alter table public.commerce_storefronts disable trigger user;
  insert into public.commerce_storefronts(client_id, store_name, store_slug, status) values (one, 'Sub One', 'sub-one-51', 'active') returning id into store;
  alter table public.commerce_storefronts enable trigger user;
  insert into public.commerce_categories(client_id, storefront_id, name, slug, sort_order) values (one, store, 'Home', 'home', 1) returning id into top;
  insert into public.commerce_categories(client_id, storefront_id, name, slug, parent_category_id) values (one, store, 'Candles', 'candles', top) returning id into mid;
  insert into public.commerce_categories(client_id, storefront_id, name, slug, parent_category_id) values (one, store, 'Soy', 'soy', mid) returning id into low;
  insert into public.commerce_products(client_id, storefront_id, category_id, name, slug, status, base_price) values (one, store, low, 'Soy candle', 'soy-candle', 'active', 10);

  ans := public.get_public_commerce_storefront('sub-one-51') #> '{products,0,category}';
  if ans ->> 'slug' <> 'soy' or ans -> 'parents' <> '[{"slug":"candles","name":"Candles","sort_order":0},{"slug":"home","name":"Home","sort_order":1}]'::jsonb then raise exception 'nearest parent first expected: %', ans; end if;

  update public.commerce_categories set is_visible = false where id = top;
  ans := public.get_public_commerce_storefront('sub-one-51') #> '{products,0,category,parents}';
  if ans #>> '{0,slug}' <> 'candles' or jsonb_array_length(ans) <> 1 then raise exception 'a hidden parent must not show: %', ans; end if;

  update public.commerce_categories set is_visible = true, parent_category_id = low where id = top; -- a circle
  ans := public.get_public_commerce_storefront('sub-one-51') #> '{products,0,category,parents}';
  if jsonb_array_length(ans) <> 2 then raise exception 'a circle must stop: %', ans; end if;

  update public.commerce_categories set parent_category_id = null;
  if public.get_public_commerce_storefront('sub-one-51') #> '{products,0,category,parents}' <> '[]'::jsonb then raise exception 'no parent means an empty list'; end if;
end $$;
select 'DRAFT_TEST_OK' as result;
rollback;

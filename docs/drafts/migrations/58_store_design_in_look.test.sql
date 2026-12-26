-- Sidecar test for draft 58 (a store's look can name its own design). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
begin;
-- These made-up clients have a store: draft 66 (parts of one site) only opens a store for a client who has the Store product.
create function pg_temp.has_a_store() returns trigger language plpgsql as $has$ begin insert into public.client_products (client_id, product_family_slug) values (new.id, 'commerce') on conflict do nothing; return new; end $has$;
create trigger zz_test_has_a_store after insert on public.clients for each row execute function pg_temp.has_a_store();
select set_config('request.jwt.claim.role', 'service_role', true);
insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
 ('ffffffff-0000-0000-0000-000000005801','00000000-0000-0000-0000-000000000000','authenticated','authenticated','design-one@synthetic.invalid','',now(),'{}','{"business_name":"Design One","product_family_slug":"commerce","product_tier_key":"starter"}'),
 ('ffffffff-0000-0000-0000-000000005809','00000000-0000-0000-0000-000000000000','authenticated','authenticated','design-owner@synthetic.invalid','',now(),'{}','{}');
insert into public.owner_users(auth_user_id) values ('ffffffff-0000-0000-0000-000000005809');
delete from public.commerce_storefronts where client_id = (select id from public.clients where auth_user_id = 'ffffffff-0000-0000-0000-000000005801');
insert into public.commerce_storefronts (client_id, store_name, store_slug, status, settings)
select id, 'Design One Store', 'design-one', 'active', '{"paypal_url":"https://paypal.me/designstore"}'::jsonb from public.clients where auth_user_id = 'ffffffff-0000-0000-0000-000000005801';

create or replace function pg_temp.as_user(uid uuid) returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claim.sub', uid::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', uid::text, 'role', 'authenticated')::text, true);
end $f$;
create or replace function pg_temp.fails(sql text, expected text) returns boolean language plpgsql as $f$
begin execute sql; return false; exception when others then return sqlerrm like '%' || expected || '%'; end $f$;

do $$
declare
  client_user uuid := 'ffffffff-0000-0000-0000-000000005801'; owner_user uuid := 'ffffffff-0000-0000-0000-000000005809';
  c uuid; own text; pub jsonb;
begin
  select id into c from public.clients where auth_user_id = client_user;
  own := 'https://abcdefgh.supabase.co/storage/v1/object/public/commerce-website-content/' || c || '/branding/logo-0123456789abcdef.png';
  if public.nxq_store_look_problem('{"design":"bubbles"}') is not null then raise exception 'bubbles must be allowed'; end if;
  if public.nxq_store_look_problem('{"design":"other"}') is null or public.nxq_store_look_problem('{"design":5}') is null or public.nxq_store_look_problem('{"design":null}') is null then raise exception 'unknown designs must be refused'; end if;
  perform pg_temp.as_user(owner_user);
  perform public.owner_set_store_look('design-one', '{"ink":"#1D2F4F","bg":"#fdf7f7","design":"bubbles","logo":"/brand/shop.png"}');
  pub := public.get_public_store_look('design-one');
  if pub ->> 'design' <> 'bubbles' or pub ->> 'ink' <> '#1d2f4f' then raise exception 'design and colors must be saved: %', pub; end if;
  perform public.owner_set_store_look('design-one', '{"ink":"#111111","bg":"#ffffff"}');
  if public.get_public_store_look('design-one') ->> 'design' is distinct from 'bubbles' then raise exception 'saving colors must keep the design'; end if;
  -- the shop's own logo keeps the design, and the shop itself can never set or change one
  perform pg_temp.as_user(client_user);
  perform public.save_my_store_media(jsonb_build_object('logo', own));
  pub := public.get_public_store_look('design-one');
  if pub ->> 'design' is distinct from 'bubbles' or pub ->> 'logo' <> own then raise exception 'an uploaded logo must keep the design: %', pub; end if;
  if not pg_temp.fails('select public.save_my_store_media(''{"design":"bubbles"}'')', '') or not pg_temp.fails('select public.owner_set_store_look(''design-one'', ''{"design":"bubbles"}'')', 'Owner access required') then raise exception 'a client must not set a design'; end if;
  if (select settings ->> 'paypal_url' from public.commerce_storefronts where store_slug = 'design-one') <> 'https://paypal.me/designstore' then raise exception 'other settings must stay'; end if;
  if has_function_privilege('anon', 'public.nxq_store_look_problem(jsonb)', 'execute') or has_function_privilege('anon', 'public.owner_set_store_look(text,jsonb)', 'execute') then raise exception 'grants must stay closed'; end if;
end $$;
select 'DRAFT_TEST_OK';
rollback;

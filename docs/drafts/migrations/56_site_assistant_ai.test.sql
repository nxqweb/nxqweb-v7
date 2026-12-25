-- Sidecar test for draft 56 (AI answers on client websites): both switches needed, one business only, public facts only, counts only. Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
begin;
-- These made-up clients have a store: draft 66 (parts of one site) only opens a store for a client who has the Store product.
create function pg_temp.has_a_store() returns trigger language plpgsql as $has$ begin insert into public.client_products (client_id, product_family_slug) values (new.id, 'commerce') on conflict do nothing; return new; end $has$;
create trigger zz_test_has_a_store after insert on public.clients for each row execute function pg_temp.has_a_store();
select set_config('request.jwt.claim.role', 'service_role', true);
insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
 ('eeeeeeee-0000-0000-0000-0000000055a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','ai-one@synthetic.invalid','',now(),'{}','{"business_name":"AI One Co","product_family_slug":"business","product_tier_key":"starter"}'),
 ('eeeeeeee-0000-0000-0000-0000000055a2','00000000-0000-0000-0000-000000000000','authenticated','authenticated','ai-two@synthetic.invalid','',now(),'{}','{"business_name":"AI Two Co","product_family_slug":"business","product_tier_key":"starter"}');

create or replace function pg_temp.as_user(uid uuid) returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claim.sub', coalesce(uid::text, ''), true);
  perform set_config('request.jwt.claim.role', case when uid is null then 'anon' else 'authenticated' end, true);
  perform set_config('request.jwt.claims', json_build_object('sub', coalesce(uid::text, ''), 'role', case when uid is null then 'anon' else 'authenticated' end)::text, true);
end $f$;
create or replace function pg_temp.fails(sql text, expected text) returns boolean language plpgsql as $f$
begin execute sql; return false; exception when others then return sqlerrm like '%' || expected || '%'; end $f$;

do $$
declare
  u1 uuid := 'eeeeeeee-0000-0000-0000-0000000055a1';
  u2 uuid := 'eeeeeeee-0000-0000-0000-0000000055a2';
  c1 uuid := (select id from public.clients where auth_user_id = 'eeeeeeee-0000-0000-0000-0000000055a1');
  c2 uuid := (select id from public.clients where auth_user_id = 'eeeeeeee-0000-0000-0000-0000000055a2');
  p1 uuid; p2 uuid; key1 text; key2 text; s1 uuid; prod uuid; r jsonb; f text;
begin
  if c1 is null or c2 is null then raise exception 'client fixtures missing (test would be vacuous)'; end if;
  delete from public.projects where client_id in (c1, c2);
  insert into public.projects(client_id, project_name, build_plan) values (c1, 'AI One site', '{"business":{"name":"AI One Trees","type":"Tree service","contact_name":"PRIVATE-PERSON","contact_phone":"(530) 555-0142","contact_email":"hello@one.example","service_area":"Chico"},"goals":"PRIVATE-GOALS","services":["Stump grinding","Pruning"],"content_strategy":{"about_summary":"A family crew.","positioning":"PRIVATE-POSITION","service_descriptions":[{"service":"stump grinding","description":"We grind stumps."}]}}') returning id into p1;
  insert into public.projects(client_id, project_name, build_plan) values (c2, 'AI Two site', '{"business":{"name":"SECOND-BUSINESS"},"services":["SECOND-SERVICE"]}') returning id into p2;
  insert into public.business_lead_forms(client_id, project_id, form_name, allowed_origins) values (c1, p1, 'Primary contact form', array['https://one.example.test']) returning form_key into key1;
  insert into public.business_lead_forms(client_id, project_id, form_name, allowed_origins) values (c2, p2, 'Primary contact form', array['https://two.example.test']) returning form_key into key2;

  -- closed to everyone but the right role
  foreach f in array array['public.site_assistant_ai_on(text)', 'public.site_assistant_ai_context(text)', 'public.site_assistant_ai_note(uuid, text)'] loop
    if has_function_privilege('anon', f, 'execute') or has_function_privilege('authenticated', f, 'execute') then raise exception '% must be for the server only', f; end if;
    if not has_function_privilege('service_role', f, 'execute') then raise exception 'the server must be able to call %', f; end if;
  end loop;
  if has_function_privilege('anon', 'public.get_my_assistant_ai()', 'execute') or has_function_privilege('anon', 'public.save_my_assistant_ai(boolean, text)', 'execute') then raise exception 'client functions must not be public'; end if;
  if has_table_privilege('authenticated', 'public.client_assistant_ai_days', 'select') or has_table_privilege('anon', 'public.client_assistant_ai_days', 'select') then raise exception 'the counts have no API grants'; end if;

  perform pg_temp.as_user(null);
  if not pg_temp.fails('select public.get_my_assistant_ai()', 'Client workspace not found') then raise exception 'signed out must be refused'; end if;

  -- starts off; both switches are needed
  perform pg_temp.as_user(u1);
  r := public.get_my_assistant_ai();
  if (r ->> 'enabled')::boolean or r -> 'this_month' <> '{}'::jsonb then raise exception 'AI answers must start off with no counts, got %', r; end if;
  if not pg_temp.fails('select public.save_my_assistant_ai(null, null)', 'Choose on or off') then raise exception 'on or off is needed'; end if;
  if not pg_temp.fails(format('select public.save_my_assistant_ai(true, %L)', repeat('x', 501)), '500 characters') then raise exception 'rules have a limit'; end if;
  if not pg_temp.fails(format('select public.save_my_assistant_ai(true, %L)', '<b>x</b>'), 'plain text') then raise exception 'rules are plain text'; end if;
  r := public.save_my_assistant_ai(true, E'  Never talk about\nthe move  ');
  if not (r ->> 'enabled')::boolean or r ->> 'rules' <> 'Never talk about the move' then raise exception 'saved settings must come back, got %', r; end if;
  if public.site_assistant_ai_on(key1) or public.site_assistant_ai_context(key1) is not null then raise exception 'AI must stay off while the assistant itself is off'; end if;
  perform public.save_my_assistant_entry(null, 'Do you give estimates?', '[]'::jsonb, 'Yes, estimates are free.', true);
  perform public.save_my_assistant_entry(null, 'Hidden one?', '[]'::jsonb, 'HIDDEN-ANSWER', false);
  perform public.save_my_assistant_settings(true, null, null);
  if not public.site_assistant_ai_on(key1) then raise exception 'both switches on: AI must be on'; end if;
  -- saving the old settings keeps the AI choice
  if not (public.get_my_assistant_ai() ->> 'enabled')::boolean then raise exception 'saving the greeting must not switch AI off'; end if;

  -- the other business is untouched
  perform pg_temp.as_user(u2);
  if (public.get_my_assistant_ai() ->> 'enabled')::boolean or public.site_assistant_ai_on(key2) then raise exception 'another client must not be switched on'; end if;

  -- what the AI may know
  perform set_config('request.jwt.claim.role', 'service_role', true);
  insert into public.commerce_storefronts(client_id, store_name, store_slug, status) values (c1, 'AI One store', 'ai-one-store-test', 'active')
    on conflict (client_id) do update set status = 'active' returning id into s1;
  insert into public.commerce_products(client_id, storefront_id, name, slug, base_price, status, short_description) values (c1, s1, 'Firewood', 'firewood', 12.50, 'active', 'Seasoned oak') returning id into prod;
  insert into public.commerce_product_variants(client_id, storefront_id, product_id, title, price, inventory_quantity, is_default) values (c1, s1, prod, 'Default', 12.50, 0, true);
  insert into public.commerce_products(client_id, storefront_id, name, slug, base_price, status) values (c1, s1, 'DRAFT-PRODUCT', 'draft-product', 5, 'draft');
  r := public.site_assistant_ai_context(key1);
  if (r ->> 'client_id')::uuid <> c1 or r #>> '{business,name}' <> 'AI One Trees' or r #>> '{business,phone}' <> '(530) 555-0142' or r #>> '{business,about}' <> 'A family crew.' then raise exception 'the public facts must be there, got %', r; end if;
  if r #>> '{services,0,description}' <> 'We grind stumps.' or jsonb_array_length(r -> 'services') <> 2 then raise exception 'services with their descriptions, got %', r -> 'services'; end if;
  if jsonb_array_length(r -> 'entries') <> 1 or jsonb_array_length(r -> 'products') <> 1 then raise exception 'only shown answers and active products, got %', r; end if;
  if (r #>> '{products,0,available}')::boolean then raise exception 'a product with none left is not available'; end if;
  if r::text ~ 'PRIVATE-|HIDDEN-ANSWER|DRAFT-PRODUCT|SECOND-' then raise exception 'private, hidden or another business''s words leaked: %', r; end if;
  update public.commerce_product_variants set inventory_quantity = 3 where product_id = prod;
  if not (public.site_assistant_ai_context(key1) #>> '{products,0,available}')::boolean then raise exception 'a product with some left is available'; end if;
  if public.site_assistant_ai_context('nope') is not null or public.site_assistant_ai_context(null) is not null then raise exception 'an unknown form gets nothing'; end if;
  update public.projects set build_plan = '{"services":"broken","business":5}' where id = p1;
  if public.site_assistant_ai_context(key1) #>> '{business,name}' <> 'AI One Co' then raise exception 'a broken plan must not break the lookup'; end if;
  update public.business_lead_forms set status = 'paused' where form_key = key1;
  if public.site_assistant_ai_context(key1) is not null then raise exception 'a paused form gets nothing'; end if;

  -- counting
  perform public.site_assistant_ai_note(c1, 'answered'); perform public.site_assistant_ai_note(c1, 'answered'); perform public.site_assistant_ai_note(c1, 'trick');
  if not pg_temp.fails(format('select public.site_assistant_ai_note(%L, %L)', c1, 'what a visitor typed'), 'check constraint') then raise exception 'only known outcomes can be counted'; end if;
  perform pg_temp.as_user(u1);
  r := public.get_my_assistant_ai() -> 'this_month';
  if (r ->> 'answered')::integer <> 2 or (r ->> 'trick')::integer <> 1 then raise exception 'counts must add up, got %', r; end if;
  perform pg_temp.as_user(u2);
  if public.get_my_assistant_ai() -> 'this_month' <> '{}'::jsonb then raise exception 'counts of another business must not show'; end if;
end $$;
select 'DRAFT_TEST_OK';
rollback;

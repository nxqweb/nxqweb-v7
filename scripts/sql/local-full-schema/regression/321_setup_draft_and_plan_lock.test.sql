-- Regression test for migration 321 (promoted from draft 35: server-saved setup draft + plan lock on the setup submit). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
begin;
select set_config('request.jwt.claim.role', 'service_role', true);

insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
 ('ffffffff-0000-0000-0000-0000000035a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','draft-one@synthetic.invalid','',now(),'{}','{"business_name":"Draft Test One","product_family_slug":"business","product_tier_key":"starter"}'),
 ('ffffffff-0000-0000-0000-0000000035a2','00000000-0000-0000-0000-000000000000','authenticated','authenticated','draft-two@synthetic.invalid','',now(),'{}','{"business_name":"Draft Test Two","product_family_slug":"business","product_tier_key":"starter"}');

create or replace function pg_temp.as_user(uid uuid) returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claim.sub', coalesce(uid::text, ''), true);
  perform set_config('request.jwt.claim.role', case when uid is null then 'anon' else 'authenticated' end, true);
  perform set_config('request.jwt.claims', json_build_object('sub', coalesce(uid::text, ''), 'role', case when uid is null then 'anon' else 'authenticated' end)::text, true);
end $f$;
create or replace function pg_temp.fails(sql text, expected text) returns boolean language plpgsql as $f$
begin
  execute sql;
  return false;
exception when others then
  return sqlerrm like '%' || expected || '%';
end $f$;
create or replace function pg_temp.report(tier_name text, price numeric) returns text language sql as $f$
  select 'NXQ WEB WEBSITE SETUP REPORT' || E'\n\nClient: Draft Test One\n' ||
         'Selected package: ' || tier_name || ' - $' || trunc(price)::bigint::text || '/mo' || E'\n' ||
         'Industry: Candles' || E'\n' || 'Services: hand-poured candles, gift sets, custom scents for weddings and events' || E'\n' ||
         repeat('Notes: synthetic setup line for the draft 35 test. ', 4) || E'\n' ||
         'Agreement accepted: Yes' || E'\nTyped signature: Pat Synthetic\n'
$f$;

do $$
declare
  u1 uuid := 'ffffffff-0000-0000-0000-0000000035a1';
  u2 uuid := 'ffffffff-0000-0000-0000-0000000035a2';
  c1 uuid; starter_id uuid; starter_name text; starter_price numeric; growth_name text; growth_price numeric;
  price_before numeric; tier_before uuid;
  res jsonb; stage text := 'start';
begin
  select id, product_tier_id, monthly_price into c1, tier_before, price_before from public.clients where auth_user_id = u1;
  select t.id, t.name, t.monthly_price into starter_id, starter_name, starter_price from public.product_family_tiers t join public.product_families f on f.id = t.product_family_id where f.slug = 'business' and t.tier_key = 'starter';
  select t.name, t.monthly_price into growth_name, growth_price from public.product_family_tiers t join public.product_families f on f.id = t.product_family_id where f.slug = 'business' and t.tier_key = 'growth';
  stage := 'fixture';
  if c1 is null or tier_before is distinct from starter_id or growth_name is null then raise exception 'draft 35 test fixture failed at %', stage; end if;

  -- 1. who may call what
  stage := 'grants';
  if has_table_privilege('authenticated', 'public.client_setup_drafts', 'select') or has_table_privilege('anon', 'public.client_setup_drafts', 'select') then raise exception 'draft 35: the table must not be readable directly'; end if;
  if has_function_privilege('anon', 'public.save_my_setup_draft(jsonb)', 'execute') or has_function_privilege('anon', 'public.get_my_setup_draft()', 'execute') then raise exception 'draft 35: anon must not reach the draft functions'; end if;
  if not has_function_privilege('authenticated', 'public.save_my_setup_draft(jsonb)', 'execute') or not has_function_privilege('authenticated', 'public.get_my_setup_draft()', 'execute') then raise exception 'draft 35: signed-in clients must reach the draft functions'; end if;
  perform pg_temp.as_user(null);
  if not pg_temp.fails('select public.get_my_setup_draft()', 'Authenticated client access required') then raise exception 'draft 35: anon get must fail'; end if;
  if not pg_temp.fails($q$select public.save_my_setup_draft('{"industry":"x"}'::jsonb)$q$, 'Authenticated client access required') then raise exception 'draft 35: anon save must fail'; end if;

  -- 2. save and read back, signature and agreement never kept
  stage := 'save';
  perform pg_temp.as_user(u1);
  res := public.save_my_setup_draft('{"industry":"Candles","reviewsText":"Great - Sam","typedSignature":"Pat","agreementAccepted":true}'::jsonb);
  if (res->>'ok')::boolean is not true or res->>'updated_at' is null then raise exception 'draft 35: save failed %', res; end if;
  res := public.get_my_setup_draft();
  if res->'draft'->>'industry' <> 'Candles' or res->'draft'->>'reviewsText' <> 'Great - Sam' or res->'draft' ? 'typedSignature' or res->'draft' ? 'agreementAccepted' or res->>'updated_at' is null then raise exception 'draft 35: read back wrong %', res; end if;
  res := public.save_my_setup_draft('{"industry":"Soap"}'::jsonb);
  if (select count(*) from public.client_setup_drafts where client_id = c1) <> 1 or (public.get_my_setup_draft())->'draft'->>'industry' <> 'Soap' then raise exception 'draft 35: a second save must replace the first'; end if;

  -- 3. another client sees nothing of it
  stage := 'isolation';
  perform pg_temp.as_user(u2);
  res := public.get_my_setup_draft();
  if res->'draft' <> '{}'::jsonb or res->>'updated_at' is not null then raise exception 'draft 35: client two saw client one''s draft %', res; end if;

  -- 4. bad input is refused
  stage := 'refusals';
  perform pg_temp.as_user(u1);
  if not pg_temp.fails($q$select public.save_my_setup_draft('[1,2]'::jsonb)$q$, 'must be an object') then raise exception 'draft 35: an array must be refused'; end if;
  if not pg_temp.fails('select public.save_my_setup_draft(null)', 'must be an object') then raise exception 'draft 35: null must be refused'; end if;
  if not pg_temp.fails($q$select public.save_my_setup_draft(jsonb_build_object('services', repeat('x', 70000)))$q$, 'too large') then raise exception 'draft 35: an oversized draft must be refused'; end if;
  if (public.get_my_setup_draft())->'draft'->>'industry' <> 'Soap' then raise exception 'draft 35: a refused save must not change the saved draft'; end if;

  -- 5. an empty save clears it
  stage := 'clear';
  res := public.save_my_setup_draft('{}'::jsonb);
  if (res->>'cleared')::boolean is not true or exists (select 1 from public.client_setup_drafts where client_id = c1) then raise exception 'draft 35: empty save must clear %', res; end if;

  -- 6. plan lock: another tier is refused and nothing changes
  stage := 'plan lock';
  if not pg_temp.fails(format('select public.submit_current_client_website_setup(%L, %L, %L, %L)', pg_temp.report(growth_name, growth_price), 'growth', 'Candles', 'Austin, Texas'), 'cannot be changed from the setup form') then raise exception 'draft 35: a different tier must be refused'; end if;
  if (select monthly_price from public.clients where id = c1) is distinct from price_before or (select product_tier_id from public.clients where id = c1) is distinct from tier_before then raise exception 'draft 35: a refused submit changed the plan or price'; end if;

  -- 7. the client's own tier still submits, plan and price unchanged
  stage := 'same tier';
  res := public.submit_current_client_website_setup(pg_temp.report(starter_name, starter_price), 'starter', 'Candles', 'Austin, Texas');
  if (res->>'ok')::boolean is not true then raise exception 'draft 35: the own-tier submit failed %', res; end if;
  if (select product_tier_id from public.clients where id = c1) is distinct from tier_before or (select monthly_price from public.clients where id = c1) is distinct from starter_price then raise exception 'draft 35: the own-tier submit moved the plan'; end if;
end $$;

select 'DRAFT_TEST_OK';
rollback;

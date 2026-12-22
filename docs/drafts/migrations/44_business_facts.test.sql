-- Sidecar test for draft 44 (business details in one place). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
begin;
select set_config('request.jwt.claim.role', 'service_role', true);

insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
 ('eeeeeeee-0000-0000-0000-0000000044a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','facts-one@synthetic.invalid','',now(),'{}','{"business_name":"Facts One","product_family_slug":"business"}'),
 ('eeeeeeee-0000-0000-0000-0000000044a2','00000000-0000-0000-0000-000000000000','authenticated','authenticated','facts-two@synthetic.invalid','',now(),'{}','{"business_name":"Facts Two","product_family_slug":"business"}');
-- The plan check on locations is not what this test is about, so it is off for this one row (rolled back at the end).
alter table public.client_locations disable trigger user;
insert into public.client_locations(client_id, location_code, display_name, is_primary, address_line1, city, state_region, postal_code, phone, service_area, seo_slug)
select c.id, 'main', 'Main shop', true, '1 Main St', 'Austin', 'TX', '78701', '(512) 555-0100', 'Greater Austin', 'main' from public.clients c where c.auth_user_id = 'eeeeeeee-0000-0000-0000-0000000044a1';
alter table public.client_locations enable trigger user;

create or replace function pg_temp.as_user(uid uuid) returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claim.sub', coalesce(uid::text, ''), true);
  perform set_config('request.jwt.claim.role', case when uid is null then 'anon' else 'authenticated' end, true);
  perform set_config('request.jwt.claims', json_build_object('sub', coalesce(uid::text, ''), 'role', case when uid is null then 'anon' else 'authenticated' end)::text, true);
end $f$;
create or replace function pg_temp.refused(facts jsonb, expected text) returns boolean language plpgsql as $f$
begin
  perform public.save_my_business_facts(facts);
  return false;
exception when raise_exception then
  return sqlerrm like '%' || expected || '%';
end $f$;

do $$
declare
  o1 uuid := 'eeeeeeee-0000-0000-0000-0000000044a1';
  o2 uuid := 'eeeeeeee-0000-0000-0000-0000000044a2';
  res jsonb;
  good jsonb := '{"name":"  Facts   One ","phone":"(512) 555-0100","website":"https://facts-one.example","description":"We fix bikes.","customers_visit":true,"address_line":"1 Main St","city":"Austin","region":"TX","postal":"78701","country":"us","hours":[{"weekday":1,"start":"13:00","end":"24:00"},{"weekday":1,"start":"09:00","end":"12:00"},{"weekday":0,"start":"10:00","end":"12:00"}]}';
begin
  if has_function_privilege('anon', 'public.get_my_business_facts()', 'execute') or has_function_privilege('anon', 'public.save_my_business_facts(jsonb)', 'execute') then raise exception 'visitors must not call these'; end if;
  if has_function_privilege('authenticated', 'public.nxq_clean_business_hours(jsonb)', 'execute') then raise exception 'the hours helper must stay internal'; end if;
  if has_table_privilege('authenticated', 'public.client_business_facts', 'select') or has_table_privilege('authenticated', 'public.client_business_facts', 'update') or has_table_privilege('anon', 'public.client_business_facts', 'select') then raise exception 'no direct table access'; end if;
  if not has_table_privilege('service_role', 'public.client_business_facts', 'select') then raise exception 'the website builder must be able to read it'; end if;
  if not (select relrowsecurity from pg_class where oid = 'public.client_business_facts'::regclass) then raise exception 'row level security must be on'; end if;

  perform pg_temp.as_user(null);
  begin perform public.get_my_business_facts(); raise exception 'BUG'; exception when raise_exception then if sqlerrm = 'BUG' then raise exception 'signed-out read must be refused'; end if; end;

  perform pg_temp.as_user(o1);
  res := public.get_my_business_facts();
  if res->'saved' is distinct from 'null'::jsonb or res->'suggested'->>'name' is distinct from 'Facts One' or res->'suggested'->>'city' is distinct from 'Austin' or res->'suggested'->>'phone' is distinct from '(512) 555-0100' then raise exception 'suggestions wrong: %', res; end if;

  if not pg_temp.refused(null, 'could not be read') or not pg_temp.refused('[]', 'could not be read') then raise exception 'odd input must be refused'; end if;
  if not pg_temp.refused(good || '{"name":""}', 'business name') then raise exception 'a name is needed'; end if;
  if not pg_temp.refused(good || '{"name":"<b>x</b>"}', '< or >') then raise exception 'markup must be refused'; end if;
  if not pg_temp.refused(good || '{"phone":"call me"}', 'phone number') then raise exception 'words are not a phone'; end if;
  if not pg_temp.refused(good || '{"website":"http://a.example"}', 'https://') or not pg_temp.refused(good || '{"website":"https://u@a.example"}', 'https://') then raise exception 'only plain https'; end if;
  if not pg_temp.refused(good || jsonb_build_object('description', repeat('x', 751)), '750') then raise exception 'long description'; end if;
  if not pg_temp.refused(good || '{"country":"USA"}', 'two-letter') then raise exception 'bad country'; end if;
  if not pg_temp.refused(good || jsonb_build_object('city', repeat('x', 101)), 'too long') then raise exception 'long city'; end if;
  if not pg_temp.refused(good || '{"hours":{"a":1}}', 'must be a list') or not pg_temp.refused(good || '{"hours":[{"weekday":7,"start":"09:00","end":"10:00"}]}', 'a day, a start') or not pg_temp.refused(good || '{"hours":[5]}', 'a day, a start')
     or not pg_temp.refused(good || '{"hours":[{"weekday":5,"start":"18:00","end":"02:00"}]}', 'after midnight') or not pg_temp.refused(good || '{"hours":[{"weekday":1,"start":"09:00","end":"12:00"},{"weekday":1,"start":"11:00","end":"13:00"}]}', 'overlap') then raise exception 'bad hours accepted'; end if;
  if public.get_my_business_facts()->'saved' is distinct from 'null'::jsonb then raise exception 'a refused save must change nothing'; end if;

  res := public.save_my_business_facts(good)->'saved';
  if res->>'name' is distinct from 'Facts One' or res->>'country' is distinct from 'US' or (res->>'customers_visit')::boolean is not true or (res->>'by_appointment')::boolean is not false or res ? 'client_id' then raise exception 'saved wrong: %', res; end if;
  if res->'hours' is distinct from '[{"weekday":0,"start":"10:00","end":"12:00"},{"weekday":1,"start":"09:00","end":"12:00"},{"weekday":1,"start":"13:00","end":"24:00"}]'::jsonb then raise exception 'hours wrong: %', res->'hours'; end if;
  -- "true" as text is not a yes: showing a street address must be a real choice
  res := public.save_my_business_facts('{"name":"Facts One","customers_visit":"true"}')->'saved';
  if (res->>'customers_visit')::boolean is not false or res->>'phone' is not null or res->'hours' is distinct from '[]'::jsonb then raise exception 'a second save must replace everything: %', res; end if;

  perform pg_temp.as_user(o2);
  if public.get_my_business_facts()->'saved' is distinct from 'null'::jsonb then raise exception 'another client sees the details'; end if;
end $$;

select 'DRAFT_TEST_OK';
rollback;

-- Sidecar test for draft 39 (customer value for the monthly report). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
begin;
select set_config('request.jwt.claim.role', 'service_role', true);

insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
 ('eeeeeeee-0000-0000-0000-0000000039a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','value-one@synthetic.invalid','',now(),'{}','{"business_name":"Value Shop One","product_family_slug":"business"}'),
 ('eeeeeeee-0000-0000-0000-0000000039a2','00000000-0000-0000-0000-000000000000','authenticated','authenticated','value-two@synthetic.invalid','',now(),'{}','{"business_name":"Value Shop Two","product_family_slug":"business"}');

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

do $$
declare
  o1 uuid := 'eeeeeeee-0000-0000-0000-0000000039a1';
  o2 uuid := 'eeeeeeee-0000-0000-0000-0000000039a2';
  bad integer;
begin
  if (select count(*) from public.clients where auth_user_id in (o1, o2)) is distinct from 2 then raise exception 'client fixtures missing'; end if;

  if has_function_privilege('anon', 'public.get_my_report_settings()', 'execute') or has_function_privilege('anon', 'public.save_my_report_settings(integer)', 'execute') then raise exception 'visitors must not call the report settings functions'; end if;
  if not has_function_privilege('authenticated', 'public.get_my_report_settings()', 'execute') or not has_function_privilege('authenticated', 'public.save_my_report_settings(integer)', 'execute') then raise exception 'signed-in clients must be able to call them'; end if;
  if has_table_privilege('anon', 'public.client_report_settings', 'select') or has_table_privilege('authenticated', 'public.client_report_settings', 'select') or has_table_privilege('authenticated', 'public.client_report_settings', 'insert') or has_table_privilege('authenticated', 'public.client_report_settings', 'update') then raise exception 'the table must have no direct grants'; end if;
  if not (select relrowsecurity from pg_class where oid = 'public.client_report_settings'::regclass) then raise exception 'row level security must be on'; end if;

  perform pg_temp.as_user(null);
  if not pg_temp.fails('select public.get_my_report_settings()', 'Client workspace not found') then raise exception 'signed-out read must be refused'; end if;
  if not pg_temp.fails('select public.save_my_report_settings(20000)', 'Client workspace not found') then raise exception 'signed-out save must be refused'; end if;

  perform pg_temp.as_user(o1);
  if public.get_my_report_settings() is distinct from '{"customer_value_cents": null}'::jsonb then raise exception 'a new client must have no number'; end if;
  if (public.save_my_report_settings(20000)->>'customer_value_cents')::integer is distinct from 20000 then raise exception 'save failed'; end if;
  if (public.save_my_report_settings(100)->>'customer_value_cents')::integer is distinct from 100 then raise exception 'the lowest value must be allowed'; end if;
  if (public.save_my_report_settings(10000000)->>'customer_value_cents')::integer is distinct from 10000000 then raise exception 'the highest value must be allowed'; end if;
  if (select count(*) from public.client_report_settings where client_id = (select id from public.clients where auth_user_id = o1)) <> 1 then raise exception 'must stay one row per client'; end if;
  foreach bad in array array[-1, 0, 99, 10000001] loop
    if not pg_temp.fails(format('select public.save_my_report_settings(%s)', bad), 'from 1 to 100,000 dollars') then raise exception 'must be refused: %', bad; end if;
  end loop;
  if (public.get_my_report_settings()->>'customer_value_cents')::integer is distinct from 10000000 then raise exception 'a refused save changed the number'; end if;

  perform pg_temp.as_user(o2);
  if public.get_my_report_settings()->>'customer_value_cents' is not null then raise exception 'client two must not see client one number'; end if;
  perform public.save_my_report_settings(5000);
  perform pg_temp.as_user(o1);
  if (public.get_my_report_settings()->>'customer_value_cents')::integer is distinct from 10000000 then raise exception 'client two overwrote client one'; end if;
  if public.save_my_report_settings(null)->>'customer_value_cents' is not null then raise exception 'null must remove the number'; end if;
  perform pg_temp.as_user(o2);
  if (public.get_my_report_settings()->>'customer_value_cents')::integer is distinct from 5000 then raise exception 'removing one number must not touch another client'; end if;
end $$;

select 'DRAFT_TEST_OK';
rollback;

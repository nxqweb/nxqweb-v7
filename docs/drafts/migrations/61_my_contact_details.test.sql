-- Sidecar test for draft 61 (a client changes their own contact name and phone). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
begin;
select set_config('request.jwt.claim.role', 'service_role', true);
insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
 ('eeeeeeee-0000-0000-0000-0000000061a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','contact-one@synthetic.invalid','',now(),'{}','{"business_name":"Contact One","product_family_slug":"business"}'),
 ('eeeeeeee-0000-0000-0000-0000000061a2','00000000-0000-0000-0000-000000000000','authenticated','authenticated','contact-two@synthetic.invalid','',now(),'{}','{"business_name":"Contact Two","product_family_slug":"business"}');

create or replace function pg_temp.as_user(uid uuid) returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claim.sub', coalesce(uid::text, ''), true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', coalesce(uid::text, ''), 'role', 'authenticated')::text, true);
end $f$;
create or replace function pg_temp.fails(sql text, expected text) returns boolean language plpgsql as $f$
begin
  execute sql;
  return false;
exception when others then
  return sqlerrm like '%' || expected || '%';
end $f$;
create temp table before_all as select * from public.clients where auth_user_id in ('eeeeeeee-0000-0000-0000-0000000061a1','eeeeeeee-0000-0000-0000-0000000061a2');

select pg_temp.as_user('eeeeeeee-0000-0000-0000-0000000061a1');
set local role authenticated;
select public.update_my_contact_details('  Ana Example ', ' (555) 010-1234 ');
reset role;
do $$
declare mine public.clients%rowtype; other public.clients%rowtype; changed integer;
begin
  select * into mine from public.clients where auth_user_id = 'eeeeeeee-0000-0000-0000-0000000061a1';
  if mine.contact_name is distinct from 'Ana Example' or mine.contact_phone is distinct from '(555) 010-1234' then raise exception 'the two details must be saved, trimmed'; end if;
  select count(*) into changed from before_all b join public.clients c on c.id = b.id
   where (to_jsonb(c) - 'contact_name' - 'contact_phone' - 'updated_at') is distinct from (to_jsonb(b) - 'contact_name' - 'contact_phone' - 'updated_at');
  if changed <> 0 then raise exception 'nothing else on the account may change'; end if;
  select * into other from public.clients where auth_user_id = 'eeeeeeee-0000-0000-0000-0000000061a2';
  if other.contact_name = 'Ana Example' then raise exception 'another client must not change'; end if;
  perform public.update_my_contact_details('Ana', '');
  if (select contact_phone from public.clients where id = mine.id) is not null then raise exception 'an empty phone is removed'; end if;
  if not pg_temp.fails($q$select public.update_my_contact_details(' ', '5550101234')$q$, 'Write a name') then raise exception 'a name is needed'; end if;
  if not pg_temp.fails($q$select public.update_my_contact_details('<b>Ana</b>', '')$q$, 'Write a name') then raise exception 'no angle brackets'; end if;
  if not pg_temp.fails($q$select public.update_my_contact_details(repeat('a', 121), '')$q$, 'Write a name') then raise exception 'no endless names'; end if;
  if not pg_temp.fails($q$select public.update_my_contact_details('Ana', 'call me')$q$, 'phone number') then raise exception 'a phone is digits'; end if;
  if not pg_temp.fails($q$select public.update_my_contact_details('Ana', '(((((((1')$q$, 'phone number') then raise exception 'a phone has 7 digits'; end if;
  perform pg_temp.as_user('eeeeeeee-0000-0000-0000-0000000061ff');
  if not pg_temp.fails($q$select public.update_my_contact_details('Ana', '')$q$, 'not found') then raise exception 'somebody without an account is refused'; end if;
  if has_function_privilege('anon', 'public.update_my_contact_details(text, text)', 'execute') then raise exception 'signed-in clients only'; end if;
end $$;
select 'DRAFT_TEST_OK';
rollback;

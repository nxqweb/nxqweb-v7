-- Sidecar test for draft 95. Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
begin;
insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data)
select ('eeeeeeee-0000-0000-0000-0000000095a' || i)::uuid,'00000000-0000-0000-0000-000000000000','authenticated','authenticated','follow-' || i || '@synthetic.invalid','',now(),'{}',
  jsonb_build_object('business_name','Follow ' || i,'product_family_slug','business','product_tier_key','growth') from generate_series(1,3) i;
do $$ declare a text; begin
  update public.clients set contact_email = 'office@synthetic.invalid' where auth_user_id = 'eeeeeeee-0000-0000-0000-0000000095a2';
  update public.clients set contact_email = 'Follow-1@synthetic.invalid' where auth_user_id = 'eeeeeeee-0000-0000-0000-0000000095a1';
  update auth.users set email = 'new-1@synthetic.invalid' where id = 'eeeeeeee-0000-0000-0000-0000000095a1';
  update auth.users set email = 'new-2@synthetic.invalid' where id = 'eeeeeeee-0000-0000-0000-0000000095a2';
  update auth.users set updated_at = now() where id = 'eeeeeeee-0000-0000-0000-0000000095a3';
  select contact_email into a from public.clients where auth_user_id = 'eeeeeeee-0000-0000-0000-0000000095a1'; if a is distinct from 'new-1@synthetic.invalid' then raise exception 'the address did not follow: %', a; end if;
  select contact_email into a from public.clients where auth_user_id = 'eeeeeeee-0000-0000-0000-0000000095a2'; if a is distinct from 'office@synthetic.invalid' then raise exception 'an address chosen on purpose was changed: %', a; end if;
  select contact_email into a from public.clients where auth_user_id = 'eeeeeeee-0000-0000-0000-0000000095a3'; if a is distinct from 'follow-3@synthetic.invalid' then raise exception 'somebody else changed: %', a; end if;
  if has_function_privilege('anon', 'public.follow_login_email()', 'execute') or has_function_privilege('authenticated', 'public.follow_login_email()', 'execute') then raise exception 'who may run it'; end if;
end $$;
select 'DRAFT_TEST_OK' as result;
rollback;

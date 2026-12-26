-- Regression test for migration 349 (promoted from draft 78) (Rewards opened twice at once). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
begin;
select set_config('request.jwt.claim.role', 'service_role', true);
insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
 ('eeeeeeee-0000-0000-0000-0000000078a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','rewards-one@synthetic.invalid','',now(),'{}','{"business_name":"Rewards One","product_family_slug":"business","product_tier_key":"starter"}'),
 ('eeeeeeee-0000-0000-0000-0000000078a2','00000000-0000-0000-0000-000000000000','authenticated','authenticated','rewards-two@synthetic.invalid','',now(),'{}','{"business_name":"Rewards Two","product_family_slug":"business","product_tier_key":"starter"}');
delete from public.nxq_referral_profiles where client_id in (select id from public.clients where auth_user_id::text like 'eeeeeeee-0000-0000-0000-0000000078a_');
-- The other tab: it saves its code in the moment between our look and our own insert.
create function pg_temp.other_tab() returns trigger language plpgsql as $f$
begin
  if new.referral_code <> 'OTHERTAB1' then insert into public.nxq_referral_profiles(client_id, referral_code) values (new.client_id, 'OTHERTAB1'); end if;
  return new;
end $f$;
create trigger zz_other_tab before insert on public.nxq_referral_profiles for each row execute function pg_temp.other_tab();
do $$
declare c1 uuid; c2 uuid; r jsonb; again jsonb;
begin
  select id into c1 from public.clients where auth_user_id = 'eeeeeeee-0000-0000-0000-0000000078a1';
  select id into c2 from public.clients where auth_user_id = 'eeeeeeee-0000-0000-0000-0000000078a2';
  perform set_config('request.jwt.claim.sub', 'eeeeeeee-0000-0000-0000-0000000078a1', true); perform set_config('request.jwt.claim.role', 'authenticated', true);
  r := public.nxq_ensure_referral_profile();
  if r->>'referral_code' <> 'OTHERTAB1' or r->>'client_id' <> c1::text or r->>'status' is null then raise exception 'both tabs must show the same saved code: %', r; end if;
  if (select count(*) from public.nxq_referral_profiles where client_id = c1) <> 1 then raise exception 'one code per client'; end if;

  alter table public.nxq_referral_profiles disable trigger zz_other_tab;
  perform set_config('request.jwt.claim.sub', 'eeeeeeee-0000-0000-0000-0000000078a2', true);
  r := public.nxq_ensure_referral_profile(); again := public.nxq_ensure_referral_profile();
  if r is distinct from again or length(r->>'referral_code') < 10 then raise exception 'a normal visit makes one code and keeps it: % %', r, again; end if;
  begin
    perform public.nxq_ensure_referral_profile(c1); raise exception 'should have been refused';
  exception when others then if sqlerrm <> 'Access denied.' then raise; end if; end;
  if has_function_privilege('anon', 'public.nxq_ensure_referral_profile(uuid)', 'execute') then raise exception 'visitors never call this'; end if;
end $$;
select 'DRAFT_TEST_OK';
rollback;

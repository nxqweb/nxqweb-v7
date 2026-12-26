-- Regression test for migration 346 (promoted from draft 74) (terms agreed at sign-up are written down). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
begin;
select set_config('request.jwt.claim.role', 'service_role', true);
insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
 ('eeeeeeee-0000-0000-0000-0000000074a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','terms-one@synthetic.invalid','',now(),'{}','{"business_name":"Terms One","product_family_slug":"business","product_tier_key":"starter","terms_version":"October 17, 2026"}'),
 ('eeeeeeee-0000-0000-0000-0000000074a2','00000000-0000-0000-0000-000000000000','authenticated','authenticated','terms-two@synthetic.invalid','',now(),'{}','{"business_name":"Terms Two","product_family_slug":"business","product_tier_key":"starter"}'),
 ('eeeeeeee-0000-0000-0000-0000000074a3','00000000-0000-0000-0000-000000000000','authenticated','authenticated','terms-three@synthetic.invalid','',now(),'{}','{"business_name":"Terms Three","product_family_slug":"business","product_tier_key":"starter","terms_version":"<b>anything</b>"}');
do $$
declare one uuid; seen bigint;
begin
  select id into one from public.clients where auth_user_id = 'eeeeeeee-0000-0000-0000-0000000074a1';
  if (select string_agg(consent_type, ',' order by consent_type) from public.privacy_consents where client_id = one and policy_version = 'October 17, 2026' and status = 'granted' and source = 'signup' and granted_at = now() and evidence = '{}') is distinct from 'privacy_policy,product_terms' then raise exception 'both are written down'; end if;
  if (select count(*) from public.clients where auth_user_id in ('eeeeeeee-0000-0000-0000-0000000074a2','eeeeeeee-0000-0000-0000-0000000074a3')) <> 2 then raise exception 'sign-up always works'; end if;
  if exists (select 1 from public.privacy_consents p join public.clients c on c.id = p.client_id where c.auth_user_id in ('eeeeeeee-0000-0000-0000-0000000074a2','eeeeeeee-0000-0000-0000-0000000074a3')) then raise exception 'nothing agreed, nothing written'; end if;
  update public.clients set business_name = 'Terms One B' where id = one;
  if (select count(*) from public.privacy_consents where client_id = one) <> 2 then raise exception 'only once'; end if;
  perform set_config('request.jwt.claim.sub', 'eeeeeeee-0000-0000-0000-0000000074a1', true); perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claims', '{"sub":"eeeeeeee-0000-0000-0000-0000000074a1","role":"authenticated"}', true);
  set local role authenticated; select count(*) into seen from public.privacy_consents; reset role;
  if seen <> 2 then raise exception 'the client can read their own: %', seen; end if;
end $$;
select 'DRAFT_TEST_OK';
rollback;

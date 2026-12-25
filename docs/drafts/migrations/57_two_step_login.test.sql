-- Sidecar test for draft 57 (a password alone opens nothing once a second step exists). Rolled back. Must end by selecting DRAFT_TEST_OK.
begin;
select set_config('request.jwt.claim.role', 'service_role', true);
insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
 ('eeeeeeee-0000-0000-0000-0000000057a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','step-client@synthetic.invalid','',now(),'{}','{"business_name":"Step One","product_family_slug":"business"}'),
 ('eeeeeeee-0000-0000-0000-0000000057a9','00000000-0000-0000-0000-000000000000','authenticated','authenticated','step-owner@synthetic.invalid','',now(),'{}','{}');
insert into public.owner_users(auth_user_id) values ('eeeeeeee-0000-0000-0000-0000000057a9') on conflict do nothing;
insert into storage.objects(bucket_id, name, owner) values ('client-files', 'step-test/file.pdf', 'eeeeeeee-0000-0000-0000-0000000057a9');

create function pg_temp.try_as(uid uuid, level text) returns text language plpgsql as $f$
declare api text := 'open'; owner_rows int; client_rows int;
begin
  perform set_config('request.jwt.claim.sub', uid::text, true), set_config('request.jwt.claim.role', 'authenticated', true),
          set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated', 'aal', level)::text, true);
  set local role authenticated;
  begin perform public.nxq_check_api_request(); exception when insufficient_privilege then api := 'refused'; end;
  select count(*) into owner_rows from public.owner_users where auth_user_id = uid;
  select count(*) into client_rows from public.clients where auth_user_id = uid;
  reset role;
  return format('%s owner=%s client=%s', api, owner_rows, client_rows);
end $f$;

do $$
declare client_id uuid := 'eeeeeeee-0000-0000-0000-0000000057a1'; owner_id uuid := 'eeeeeeee-0000-0000-0000-0000000057a9'; got text;
begin
  got := pg_temp.try_as(owner_id, 'aal1'); if got <> 'open owner=1 client=0' then raise exception 'before: the owner gets in with a password, got %', got; end if;
  got := pg_temp.try_as(client_id, 'aal1'); if got <> 'open owner=0 client=1' then raise exception 'before: the client gets in with a password, got %', got; end if;
  -- A second step that was started but never finished must not lock anyone out.
  insert into auth.mfa_factors(id, user_id, factor_type, status, created_at, updated_at) values (gen_random_uuid(), owner_id, 'totp', 'unverified', now(), now());
  got := pg_temp.try_as(owner_id, 'aal1'); if got <> 'open owner=1 client=0' then raise exception 'an unfinished second step must change nothing, got %', got; end if;
  update auth.mfa_factors set status = 'verified' where user_id = owner_id;
  insert into auth.mfa_factors(id, user_id, factor_type, status, created_at, updated_at) values (gen_random_uuid(), client_id, 'totp', 'verified', now(), now());
  got := pg_temp.try_as(owner_id, 'aal1'); if got <> 'refused owner=0 client=0' then raise exception 'the owner''s password alone must open nothing, got %', got; end if;
  got := pg_temp.try_as(client_id, 'aal1'); if got <> 'refused owner=0 client=0' then raise exception 'the client''s password alone must open nothing, got %', got; end if;
  got := pg_temp.try_as(owner_id, 'aal2'); if got <> 'open owner=1 client=0' then raise exception 'with the code the owner gets in, got %', got; end if;
  got := pg_temp.try_as(client_id, 'aal2'); if got <> 'open owner=0 client=1' then raise exception 'with the code the client gets in, got %', got; end if;
  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'nxq_two_step_files' and permissive = 'RESTRICTIVE') then raise exception 'stored files need the rule too'; end if;
  if not exists (select 1 from pg_db_role_setting where setrole = 'authenticator'::regrole and 'pgrst.db_pre_request=public.nxq_check_api_request' = any(setconfig)) then raise exception 'the check must stand in front of the data API'; end if;
end $$;
-- A visitor without a login (a shop, a booking page) is never asked.
select set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select public.nxq_check_api_request();
reset role;
select 'DRAFT_TEST_OK';
rollback;

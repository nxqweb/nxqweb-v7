-- Sidecar test for draft 45 (Google Business Profile connection). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
begin;
select set_config('request.jwt.claim.role', 'service_role', true);

insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
 ('eeeeeeee-0000-0000-0000-0000000045a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','google-one@synthetic.invalid','',now(),'{}','{"business_name":"Google One","product_family_slug":"business"}'),
 ('eeeeeeee-0000-0000-0000-0000000045a2','00000000-0000-0000-0000-000000000000','authenticated','authenticated','google-two@synthetic.invalid','',now(),'{}','{"business_name":"Google Two","product_family_slug":"business"}');

do $$
declare
  u1 uuid := 'eeeeeeee-0000-0000-0000-0000000045a1';
  u2 uuid := 'eeeeeeee-0000-0000-0000-0000000045a2';
  c1 uuid; c2 uuid; hash_a text := repeat('a', 64); hash_b text := repeat('b', 64); fn text; t text; s jsonb; first_secret uuid; n integer;
begin
  select id into c1 from public.clients where auth_user_id = u1; select id into c2 from public.clients where auth_user_id = u2;

  -- browsers can call and read nothing
  foreach fn in array array['google_profile_state(uuid)', 'google_signin_start(uuid,uuid,text,text)', 'google_signin_take(uuid,uuid,text)', 'google_profile_connect(uuid,uuid,text,text)', 'google_profile_token(uuid)', 'google_profile_choose(uuid,text)', 'google_profile_event(uuid,text,text[],text,jsonb,text)', 'nxq_google_profile_forget_token()'] loop
    if has_function_privilege('anon', 'public.' || fn, 'execute') or has_function_privilege('authenticated', 'public.' || fn, 'execute') then raise exception 'a browser can call %', fn; end if;
    if fn not like 'nxq%' and not has_function_privilege('service_role', 'public.' || fn, 'execute') then raise exception 'the function cannot call %', fn; end if;
  end loop;
  foreach t in array array['client_google_profiles', 'client_google_signins', 'client_google_log'] loop
    if has_table_privilege('authenticated', 'public.' || t, 'select') or has_table_privilege('anon', 'public.' || t, 'select') or not (select relrowsecurity from pg_class where oid = ('public.' || t)::regclass) then raise exception '% is not private', t; end if;
  end loop;

  -- the one-time code: right person, right code, once, not after 10 minutes, newest only
  perform public.google_signin_start(c1, u1, hash_a, 'v1');
  if public.google_signin_take(c1, u2, hash_a) is not null or public.google_signin_take(c2, u1, hash_a) is not null or public.google_signin_take(c1, u1, hash_b) is not null then raise exception 'a wrong person or code was accepted'; end if;
  if public.google_signin_take(c1, u1, hash_a) is distinct from 'v1' or public.google_signin_take(c1, u1, hash_a) is not null then raise exception 'the code must work exactly once'; end if;
  perform public.google_signin_start(c1, u1, hash_a, 'v1'); perform public.google_signin_start(c1, u1, hash_b, 'v1');
  if public.google_signin_take(c1, u1, hash_a) is not null then raise exception 'an older code still works'; end if;
  update public.client_google_signins set expires_at = now() - interval '1 second' where client_id = c1;
  if public.google_signin_take(c1, u1, hash_b) is not null then raise exception 'an old code was accepted'; end if;

  -- connect: token in the vault only
  perform public.google_profile_connect(c1, u1, 'pretend-token-one', 'v1');
  select token_secret_id into first_secret from public.client_google_profiles where client_id = c1;
  if public.google_profile_token(c1) is distinct from 'pretend-token-one' or public.google_profile_token(c2) is not null then raise exception 'token wrong'; end if;
  if exists (select 1 from public.client_google_profiles p where p::text like '%pretend-token%') or public.google_profile_state(c1)::text like '%pretend-token%' or public.google_profile_state(c1)::text like '%' || first_secret::text || '%' then raise exception 'the token leaked'; end if;

  -- location: one client per location, and autopilot needs a location
  begin perform public.google_profile_event(c1, 'autopilot_on', '{}', 'client', '{}', 'v1'); raise exception 'BUG'; exception when check_violation then null; end;
  if public.google_profile_choose(c2, 'locations/123') is not false then raise exception 'not connected yet'; end if;
  if public.google_profile_choose(c1, 'locations/123') is not true then raise exception 'choose failed'; end if;
  perform public.google_profile_connect(c2, u2, 'pretend-token-two', 'v1');
  if public.google_profile_choose(c2, 'locations/123') is not false then raise exception 'two clients took the same location'; end if;

  -- autopilot, sending, messages
  perform public.google_profile_event(c1, 'autopilot_on', '{}', 'client', '{"phone":"m1"}', 'v1');
  perform public.google_profile_event(c1, 'sent', array['hours'], 'autopilot', '{"hours":"m2"}');
  s := public.google_profile_state(c1);
  if s->'profile'->'last_sent' is distinct from '{"phone":"m1","hours":"m2"}'::jsonb or (s->'profile'->>'autopilot')::boolean is not true or s->'log'->0->>'kind' is distinct from 'sent' then raise exception 'state wrong: %', s; end if;
  select count(*) into n from public.notification_deliveries where client_id = c1 and template_key = 'google_profile_sent' and channel = 'in_app';
  if n <> 1 then raise exception 'the client must hear about an automatic change, got %', n; end if;
  perform public.google_profile_event(c1, 'sent', array['phone'], 'client', '{"phone":"m3"}');
  perform public.google_profile_event(c1, 'needs_ok', array['phone'], 'autopilot'); perform public.google_profile_event(c1, 'needs_ok', array['phone'], 'autopilot');
  if (select count(*) from public.notification_deliveries where client_id = c1 and template_key like 'google_profile_%') <> 2 then raise exception 'own changes must not message, and the same question only once'; end if;
  begin perform public.google_profile_event(c1, 'sent', array['name'], 'client'); raise exception 'BUG'; exception when check_violation then null; end;

  -- a refused sign-in stops autopilot
  perform public.google_profile_event(c1, 'needs_reconnect'); s := public.google_profile_state(c1);
  if s->'profile'->>'status' is distinct from 'needs_reconnect' or (s->'profile'->>'autopilot')::boolean is not false then raise exception 'reconnect state wrong'; end if;

  -- connecting again starts clean and removes the old token
  perform public.google_profile_connect(c1, u1, 'pretend-token-new', 'v2'); s := public.google_profile_state(c1);
  if exists (select 1 from vault.secrets where id = first_secret) or s->'profile'->>'location_id' is not null or public.google_profile_token(c1) is distinct from 'pretend-token-new' then raise exception 'connecting again must start clean'; end if;

  -- disconnect and client removal both delete the token
  perform public.google_profile_event(c1, 'disconnected');
  if public.google_profile_token(c1) is not null or exists (select 1 from vault.secrets where name = 'nxq_google_profile_' || c1::text) or public.google_profile_state(c1)->'log'->0->>'kind' is distinct from 'disconnected' then raise exception 'disconnect left something behind'; end if;
  delete from public.client_google_profiles where client_id = c2;
  if exists (select 1 from vault.secrets where name = 'nxq_google_profile_' || c2::text) then raise exception 'the token outlived the row'; end if;
end $$;

select 'DRAFT_TEST_OK';
rollback;

-- Sidecar test for draft 62 (site designs). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
begin;
select set_config('request.jwt.claim.role', 'service_role', true);
insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
 ('eeeeeeee-0000-0000-0000-0000000057a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','design-one@synthetic.invalid','',now(),'{}','{"business_name":"Design One Co","product_family":"business"}'),
 ('eeeeeeee-0000-0000-0000-0000000057a2','00000000-0000-0000-0000-000000000000','authenticated','authenticated','design-two@synthetic.invalid','',now(),'{}','{"business_name":"Design Two Co","product_family":"business"}');

do $$
declare c1 uuid; c2 uuid; first_ jsonb; second_ jsonb; fn text; who text;
begin
  select id into c1 from public.clients where auth_user_id = 'eeeeeeee-0000-0000-0000-0000000057a1';
  select id into c2 from public.clients where auth_user_id = 'eeeeeeee-0000-0000-0000-0000000057a2';
  if c1 is null or c2 is null then raise exception 'client fixtures missing'; end if;

  foreach who in array array['anon', 'authenticated'] loop
    foreach fn in array array['public.nxq_site_design_take(uuid, integer)', 'public.nxq_site_design_save(uuid, uuid, jsonb, jsonb, boolean)', 'public.nxq_site_design_marks(uuid)', 'public.nxq_site_drawing_put(uuid, uuid, text, jsonb)', 'public.nxq_site_drawing_get(uuid, text)'] loop
      if has_function_privilege(who, fn, 'execute') then raise exception '% may call %', who, fn; end if;
    end loop;
    if has_table_privilege(who, 'public.nxq_site_designs', 'select') or has_table_privilege(who, 'public.nxq_site_designs', 'insert') then raise exception '% reaches the table', who; end if;
  end loop;
  if not (select relrowsecurity from pg_class where oid = 'public.nxq_site_designs'::regclass) then raise exception 'row security is off'; end if;

  first_ := public.nxq_site_design_take(c1);
  if (first_->>'busy')::boolean or first_->'work' <> '{}'::jsonb then raise exception 'first visit: %', first_; end if;
  second_ := public.nxq_site_design_take(c1);
  if not (second_->>'busy')::boolean or second_ ? 'token' then raise exception 'a second tab got in: %', second_; end if;
  if public.nxq_site_design_save(c1, gen_random_uuid(), '{"v":1}') then raise exception 'saved without the lock'; end if;
  if public.nxq_site_design_save(c2, (first_->>'token')::uuid, '{"v":1}') then raise exception 'saved into another client'; end if;
  if not public.nxq_site_design_save(c1, (first_->>'token')::uuid, '{"v":1,"calls":1}') then raise exception 'could not save'; end if;
  if not (public.nxq_site_design_take(c1)->>'busy')::boolean then raise exception 'a save in between let go of the lock'; end if;
  if not public.nxq_site_design_save(c1, (first_->>'token')::uuid, '{"v":1,"calls":2}', '{"v":1,"bg":"one"}', true) then raise exception 'could not finish'; end if;
  second_ := public.nxq_site_design_take(c1);
  if (second_->>'busy')::boolean or second_->'work'->>'calls' <> '2' then raise exception 'the work was not kept: %', second_; end if;
  -- a save without work or mark keeps both
  if not public.nxq_site_design_save(c1, (second_->>'token')::uuid, null, null, true) then raise exception 'could not let go'; end if;
  if (select work->>'calls' from public.nxq_site_designs where client_id = c1) <> '2' or (select mark->>'bg' from public.nxq_site_designs where client_id = c1) <> 'one' then raise exception 'something was lost'; end if;
  -- a crashed visit lets go by itself
  second_ := public.nxq_site_design_take(c1); update public.nxq_site_designs set busy_until = now() - interval '1 second' where client_id = c1;
  if (public.nxq_site_design_take(c1)->>'busy')::boolean then raise exception 'an old lock still holds'; end if;

  -- drawings: only with the lock, a new one never replaces the kept one by itself
  second_ := public.nxq_site_design_take(c2);
  if public.nxq_site_drawing_put(c2, gen_random_uuid(), 'put', '{"v":1}') then raise exception 'a drawing without the lock'; end if;
  if public.nxq_site_drawing_put(c2, (second_->>'token')::uuid, 'take') then raise exception 'took a drawing that is not there'; end if;
  if not public.nxq_site_drawing_put(c2, (second_->>'token')::uuid, 'put', '{"v":1,"n":1}') then raise exception 'could not put a drawing'; end if;
  if public.nxq_site_drawing_get(c2) is not null or public.nxq_site_drawing_get(c2, 'new')->>'n' is distinct from '1' then raise exception 'a new drawing was not kept apart'; end if;
  if not public.nxq_site_drawing_put(c2, (second_->>'token')::uuid, 'take') then raise exception 'could not take the new drawing'; end if;
  if public.nxq_site_drawing_get(c2)->>'n' is distinct from '1' or public.nxq_site_drawing_get(c2, 'new') is not null then raise exception 'taking the new drawing'; end if;
  perform public.nxq_site_drawing_put(c2, (second_->>'token')::uuid, 'put', '{"v":1,"n":2}'); perform public.nxq_site_drawing_put(c2, (second_->>'token')::uuid, 'drop');
  if public.nxq_site_drawing_get(c2)->>'n' is distinct from '1' or public.nxq_site_drawing_get(c2, 'new') is not null then raise exception 'dropping the new drawing'; end if;
  if public.nxq_site_drawing_get(c1) is not null then raise exception 'a drawing of another client'; end if;
  begin perform public.nxq_site_drawing_put(c2, (second_->>'token')::uuid, 'burn'); raise exception 'an unknown act went through'; exception when others then if sqlerrm <> 'Invalid drawing request.' then raise; end if; end;

  if public.nxq_site_design_marks(c1) <> '[]'::jsonb or public.nxq_site_design_marks(c2) <> '[{"v":1,"bg":"one"}]'::jsonb then raise exception 'marks of the wrong clients'; end if;
end $$;
select 'DRAFT_TEST_OK' as result;
rollback;

-- Regression test for migration 329 (promoted from draft 49; missing setup answers, reactivate, pipeline numbers). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
begin;
select set_config('request.jwt.claim.role', 'service_role', true);
insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
 ('eeeeeeee-0000-0000-0000-0000000049a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','gap-one@synthetic.invalid','',now(),'{}','{"business_name":"Gap One","product_family_slug":"business"}'),
 ('eeeeeeee-0000-0000-0000-0000000049a2','00000000-0000-0000-0000-000000000000','authenticated','authenticated','gap-two@synthetic.invalid','',now(),'{}','{"business_name":"Gap Two","product_family_slug":"business"}'),
 ('eeeeeeee-0000-0000-0000-0000000049a9','00000000-0000-0000-0000-000000000000','authenticated','authenticated','gap-owner@synthetic.invalid','',now(),'{}','{}');
insert into public.owner_users(auth_user_id) values ('eeeeeeee-0000-0000-0000-0000000049a9');
create function pg_temp.as_user(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claim.role', 'authenticated', true), set_config('request.jwt.claim.sub', uid::text, true),
         set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', uid)::text, true);
$$;

do $$
declare
  one uuid; two uuid; owner_uid uuid := 'eeeeeeee-0000-0000-0000-0000000049a9'; ans jsonb; f text; before_row record; after_row record; c public.clients%rowtype;
begin
  select id into one from public.clients where auth_user_id = 'eeeeeeee-0000-0000-0000-0000000049a1';
  select id into two from public.clients where auth_user_id = 'eeeeeeee-0000-0000-0000-0000000049a2';
  foreach f in array array['get_my_missing_build_answers()', 'save_my_missing_build_answers(text,text)', 'owner_clients_missing_build_answers()', 'owner_reactivate_client(uuid,text)', 'owner_portal_summary()'] loop
    if has_function_privilege('anon', 'public.' || f, 'execute') then raise exception '% must not be public', f; end if;
  end loop;

  -- an approved client without a phone
  update public.clients set contact_phone = null, service_area = 'Sacramento', business_type = 'Trees', contact_name = 'Gail', contact_email = 'g@synthetic.invalid', monthly_price = 100, billing_status = 'active' where id = one;
  insert into public.client_intakes(client_id, business_name, contact_name, contact_email, business_type, services, service_area, desired_style, goals)
  values (one, 'Gap One', 'Gail', 'g@synthetic.invalid', 'Trees', 'Trimming', 'Sacramento', 'Clean', 'Grow');
  perform pg_temp.as_user('eeeeeeee-0000-0000-0000-0000000049a1');
  begin
    perform public.save_my_missing_build_answers('(555) 123-4567');
    raise exception 'an unapproved client has nothing to add';
  exception when others then if sqlerrm not like '%not approved yet%' then raise; end if; end;
  perform set_config('request.jwt.claim.role', 'service_role', true);
  alter table public.clients disable trigger user;
  update public.clients set status = 'approved' where id in (one, two);
  alter table public.clients enable trigger user;
  perform public.evaluate_client_onboarding(one);

  perform pg_temp.as_user('eeeeeeee-0000-0000-0000-0000000049a2');
  if public.get_my_missing_build_answers() <> '[]'::jsonb then raise exception 'another client must see nothing'; end if;
  begin
    perform public.owner_clients_missing_build_answers();
    raise exception 'owner only';
  exception when others then if sqlerrm <> 'Owner access required.' then raise; end if; end;

  perform pg_temp.as_user(owner_uid);
  ans := public.owner_clients_missing_build_answers();
  if not ans @> jsonb_build_array(jsonb_build_object('client_id', one, 'missing_fields', jsonb_build_array('contact_phone'))) then raise exception 'the owner must see who is stuck: %', ans; end if;

  perform pg_temp.as_user('eeeeeeee-0000-0000-0000-0000000049a1');
  if public.get_my_missing_build_answers() <> '["contact_phone"]'::jsonb then raise exception 'gap expected: %', public.get_my_missing_build_answers(); end if;
  begin
    perform public.save_my_missing_build_answers('call me');
    raise exception 'a phone needs digits';
  exception when others then if sqlerrm not like '%at least 7 digits%' then raise; end if; end;
  if public.save_my_missing_build_answers('(555)  123-4567', 'Somewhere else') <> '[]'::jsonb then raise exception 'nothing should be missing any more'; end if;
  select * into c from public.clients where id = one;
  if c.contact_phone <> '(555) 123-4567' or c.service_area <> 'Sacramento' then raise exception 'only the empty answer may be filled: % / %', c.contact_phone, c.service_area; end if;
  if not exists (select 1 from public.automation_jobs where client_id = one and job_type = 'prepare_build_plan') then raise exception 'the build must start again'; end if;

  -- pipeline numbers: a paying client is no pipeline, a test client neither, a new one is
  perform pg_temp.as_user(owner_uid);
  update public.clients set monthly_price = 50, billing_status = 'not_configured', billing_provider = null, qa_only = false where id = two;
  select * into before_row from public.owner_portal_summary();
  update public.clients set billing_status = 'active' where id = two;
  select * into after_row from public.owner_portal_summary();
  if before_row.pipeline_monthly_value - after_row.pipeline_monthly_value <> 50 or before_row.pipeline_clients - after_row.pipeline_clients <> 1
     or after_row.active_monthly_revenue - before_row.active_monthly_revenue <> 50 then raise exception 'a client who starts paying must move out of the pipeline'; end if;

  -- cancel and bring back
  perform public.owner_cancel_client(two, 'Asked to stop for now');
  begin
    perform public.owner_reactivate_client(two, 'short');
    raise exception 'a note is needed';
  exception when others then if sqlerrm not like '%at least 8 characters%' then raise; end if; end;
  ans := public.owner_reactivate_client(two, 'Clicked cancel by mistake');
  select * into c from public.clients where id = two;
  if c.cancelled_at is not null or c.paused_at is null or c.billing_status::text <> 'activation_pending' then raise exception 'must come back paused and unpaid: %', row_to_json(c); end if;
  if public.nxq_client_taking_submissions(two) then raise exception 'nothing may open by itself'; end if;
  perform public.owner_resume_client(two);
  if not public.nxq_client_taking_submissions(two) then raise exception 'Resume must open it again'; end if;
  if not (public.owner_reactivate_client(two, 'Pressed it twice')->>'already_applied')::boolean then raise exception 'a second press must do nothing'; end if;
  perform pg_temp.as_user('eeeeeeee-0000-0000-0000-0000000049a1');
  begin
    perform public.owner_reactivate_client(two, 'I am not the owner');
    raise exception 'owner only';
  exception when others then if sqlerrm <> 'Owner access required.' then raise; end if; end;
end $$;
select 'DRAFT_TEST_OK';
rollback;

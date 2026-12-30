-- Regression test for migration 353 (promoted from draft 79) (automatic messages in plain words, only for what a client has, never over and over). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
begin;
select set_config('request.jwt.claim.role', 'service_role', true);
insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
 ('eeeeeeee-0000-0000-0000-0000000079a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','plain-site@synthetic.invalid','',now(),'{}','{"business_name":"Plain Site","product_family_slug":"business","product_tier_key":"starter"}'),
 ('eeeeeeee-0000-0000-0000-0000000079a2','00000000-0000-0000-0000-000000000000','authenticated','authenticated','plain-store@synthetic.invalid','',now(),'{}','{"business_name":"Plain Store","product_family_slug":"commerce","product_tier_key":"starter"}');
create or replace function pg_temp.as_user(uid uuid) returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claim.sub', coalesce(uid::text, ''), true); perform set_config('request.jwt.claim.role', case when uid is null then 'service_role' else 'authenticated' end, true);
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', case when uid is null then 'service_role' else 'authenticated' end)::text, true);
end $f$;
create or replace function pg_temp.reminders(cid uuid) returns bigint language sql as $f$ select count(*) from public.client_messages where client_id = cid and message like 'We still need %' $f$;
create or replace function pg_temp.notices(cid uuid, t text) returns bigint language sql as $f$ select count(*) from public.notification_deliveries where client_id = cid and template_key = t $f$;
-- one hourly check, some days later
create or replace function pg_temp.check_after(cid uuid, days integer) returns void language plpgsql as $f$
begin
  update public.client_onboarding_state set last_reminder_at = last_reminder_at - make_interval(days => days) where client_id = cid;
  update public.client_messages set created_at = created_at - make_interval(days => days) where client_id = cid;
  perform public.run_onboarding_automation();
end $f$;
do $$
declare site uuid; store uuid; p1 uuid; p2 uuid; st public.client_onboarding_state%rowtype; j jsonb; w text; other bigint; cr uuid; n bigint;
begin
  if public.nxq_missing_answer_words('["contact_phone","desired_style"]') <> 'your business phone and the style you like' then raise exception 'words: %', public.nxq_missing_answer_words('["contact_phone","desired_style"]'); end if;
  if public.nxq_missing_answer_words('["contact_phone","services","goals"]') <> 'your business phone, your services and what makes you different' then raise exception 'three words'; end if;
  if public.nxq_missing_answer_words('[]') <> 'a few details' or public.nxq_missing_answer_words('["something_new"]') <> 'a few details' then raise exception 'a word we do not know never shows'; end if;

  select id into site from public.clients where auth_user_id = 'eeeeeeee-0000-0000-0000-0000000079a1'; select id into store from public.clients where auth_user_id = 'eeeeeeee-0000-0000-0000-0000000079a2';
  update public.clients set status = 'approved', billing_status = 'active', contact_phone = null where id in (site, store);
  delete from public.client_products where client_id in (site, store);
  insert into public.client_products(client_id, product_family_slug, tier_key, status) values (site, 'business', 'starter', 'active'), (store, 'commerce', 'starter', 'active');
  select id into p1 from public.projects where client_id = site limit 1; if p1 is null then insert into public.projects(client_id, project_name) values (site, 'Site') returning id into p1; end if;
  select id into p2 from public.projects where client_id = store limit 1; if p2 is null then insert into public.projects(client_id, project_name) values (store, 'Store') returning id into p2; end if;
  if not public.nxq_client_has_website_part(site) or public.nxq_client_has_website_part(store) then raise exception 'who has a website part'; end if;

  -- what the old check left behind on a store client is cleared, and no reminder is written
  update public.projects set current_blocker = 'Waiting for client onboarding information.', next_step = 'Complete the missing onboarding information: desired_style.' where id = p2;
  insert into public.client_onboarding_state(client_id, project_id, status, missing_fields, next_step, reminder_count, last_reminder_at)
  values (store, p2, 'needs_information', '["desired_style"]', 'Complete the missing onboarding information: desired_style.', 21, now() - interval '9 days')
  on conflict (client_id) do update set status = excluded.status, missing_fields = excluded.missing_fields, next_step = excluded.next_step, reminder_count = excluded.reminder_count, last_reminder_at = excluded.last_reminder_at;
  delete from public.client_messages where client_id in (site, store);
  perform public.run_onboarding_automation();
  select * into st from public.client_onboarding_state where client_id = store;
  if st.status <> 'completed' or st.missing_fields <> '[]' or st.next_step is not null then raise exception 'store left waiting: %', st; end if;
  if exists (select 1 from public.projects where id = p2 and (current_blocker is not null or next_step is not null)) then raise exception 'store project still blocked'; end if;
  if pg_temp.reminders(store) <> 0 or exists (select 1 from public.client_messages where client_id = store and message like '%onboarding%') then raise exception 'a store client is not asked for website answers'; end if;

  -- a website client: at once, after 3 days, after 7 more, then quiet
  if pg_temp.reminders(site) <> 1 then raise exception 'first reminder: %', pg_temp.reminders(site); end if;
  select message into w from public.client_messages where client_id = site and message like 'We still need %';
  if w ~ '_|onboarding' or w not like '%before we can build your website.%' then raise exception 'plain words: %', w; end if;
  perform pg_temp.check_after(site, 2); if pg_temp.reminders(site) <> 1 then raise exception 'not before 3 days'; end if;
  perform pg_temp.check_after(site, 2); if pg_temp.reminders(site) <> 2 then raise exception 'second after 3 days'; end if;
  perform pg_temp.check_after(site, 4); if pg_temp.reminders(site) <> 2 then raise exception 'third waits 7 days'; end if;
  perform pg_temp.check_after(site, 4); if pg_temp.reminders(site) <> 3 then raise exception 'third after 7 days'; end if;
  perform pg_temp.check_after(site, 60); if pg_temp.reminders(site) <> 3 then raise exception 'never a fourth'; end if;
  -- something else is missing: that may be told
  update public.client_onboarding_state set missing_fields = '["goals"]' where client_id = site;
  perform pg_temp.check_after(site, 60); if pg_temp.reminders(site) <> 4 then raise exception 'a new missing answer is told: %', pg_temp.reminders(site); end if;
  -- paused: left alone
  update public.clients set paused_at = now() where id = site; perform pg_temp.check_after(site, 60); if pg_temp.reminders(site) <> 4 then raise exception 'paused is left alone'; end if;

  -- open again, frozen, cancelled and back: each told once, only to that client
  update public.clients set paused_at = null where id = site; if pg_temp.notices(site, 'account_open_again') = 0 then raise exception 'open again'; end if;
  update public.clients set billing_status = 'frozen' where id = site; n := pg_temp.notices(site, 'account_service_paused'); if n = 0 then raise exception 'frozen'; end if;
  update public.clients set billing_status = 'frozen', contact_name = 'Same' where id = site; if pg_temp.notices(site, 'account_service_paused') <> n then raise exception 'frozen told twice'; end if;
  update public.clients set billing_status = 'active' where id = site;
  update public.clients set cancelled_at = now() where id = site;
  perform pg_temp.as_user('eeeeeeee-0000-0000-0000-0000000079a1'); j := public.current_client_launch_journey(); perform pg_temp.as_user(null);
  if j->>'stage_key' <> 'stopped' or j->>'stage_title' <> 'Your plan is cancelled' then raise exception 'cancelled journey: %', j; end if;
  update public.clients set cancelled_at = null, paused_at = now() where id = site; if pg_temp.notices(site, 'account_back') = 0 then raise exception 'back'; end if;
  update public.clients set paused_at = null where id = site;
  select count(*) into other from public.notification_deliveries where client_id = store and template_key in ('account_open_again', 'account_service_paused', 'account_back'); if other <> 0 then raise exception 'another client was told'; end if;

  -- a first website that waits for the client's look is the client's turn
  update public.clients set notes = 'NXQ WEB WEBSITE SETUP REPORT' where id = site; update public.client_onboarding_state set status = 'completed', missing_fields = '[]', next_step = null where client_id = site;
  update public.site_look_settings set ask_first = true where only_row;
  insert into public.website_automation_runs(client_id, project_id, status, current_step, source_branch) values (site, p1, 'client_review', 'client_review', 'nxq/plain') returning id into cr;
  insert into public.site_looks(run_id, client_id, project_id, goes_online_at) select cr, site, p1, now() + interval '3 days';
  perform pg_temp.as_user('eeeeeeee-0000-0000-0000-0000000079a1'); j := public.current_client_launch_journey();
  if j->'next_action'->>'title' is distinct from 'Look at your new website' or not (j->>'attention_required')::boolean then raise exception 'look journey: % / %', j, public.current_client_site_look(); end if;
  perform pg_temp.as_user(null);

  -- a question from the team is still announced as a question, in the new and in the old words
  delete from public.notification_deliveries where client_id = site and template_key in ('account_more_info_needed', 'account_team_message');
  insert into public.client_messages(client_id, sender_type, message) values (site, 'owner', 'We need one more detail from you. Business phone: which number?');
  if pg_temp.notices(site, 'account_more_info_needed') <> 1 or pg_temp.notices(site, 'account_team_message') <> 0 then raise exception 'the new question is announced as a question'; end if;
  delete from public.notification_deliveries where client_id = site and template_key = 'account_more_info_needed';
  insert into public.client_messages(client_id, sender_type, message) values (site, 'owner', public.brand_company_name() || ' needs more setup information — Business phone: which number?');
  if pg_temp.notices(site, 'account_more_info_needed') <> 1 then raise exception 'the old question too'; end if;
  -- no message these functions write names the company, in the old words or the new
  if exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('provision_commerce_onboarding', 'request_targeted_more_info', 'resolve_owner_commerce_review', 'route_data_subject_request', 'run_automation_worker', 'run_onboarding_automation')
      and regexp_replace(p.prosrc, 'NXQ (WEB WEBSITE SETUP REPORT|TARGETED MORE INFO REQUEST|MORE INFO REQUEST)', '', 'g') ~ '(^|[^A-Za-z0-9_-])(NXQX?|Terium)([^A-Za-z0-9_]|$)') then raise exception 'a company name is written by hand'; end if;

  if exists (select 1 from public.nxq_accounts where nxq_id like 'NXQ-%') or not exists (select 1 from public.nxq_accounts where nxq_id like 'TER-%') then raise exception 'account ids'; end if;
  if pg_get_functiondef('public.notify_change_request_state()'::regprocedure) ~ 'has a preview' then raise exception 'the two in-between messages are gone'; end if;
end $$;
do $$ begin
  if has_function_privilege('authenticated', 'public.nxq_client_has_website_part(uuid)', 'execute') or has_function_privilege('anon', 'public.nxq_missing_answer_words(jsonb)', 'execute') then raise exception 'only the server asks these'; end if;
end $$;
select 'DRAFT_TEST_OK' as result;
rollback;

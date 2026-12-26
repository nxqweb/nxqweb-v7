-- Regression test for migration 332 (promoted from draft 38; company name in one place for database messages). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
begin;
select set_config('request.jwt.claim.role', 'service_role', true);

do $$
declare
  fn text; def text; left_over text;
  changed text[] := array[
    'complete_client_file_security_scan','current_client_cancel_location_addon','current_client_close_location','current_client_enable_location_addon',
    'current_client_launch_journey','current_client_value_history','deny_website_setup','enforce_client_location_limit','ensure_my_commerce_storefront',
    'evaluate_client_onboarding','fail_client_file_security_scan','fail_website_maintenance_task','handle_new_client_signup',
    'nxq_create_due_sales_followup_drafts','prepare_notification_digests','queue_due_domain_reconciliation',
    'queue_new_order_owner_notification','record_billing_notification','resolve_domain_connection_review',
    'save_my_commerce_intake','save_my_commerce_product_images',
    'save_my_commerce_website_content','submit_current_account_data_request','submit_current_client_website_setup']; -- submit_domain_connection_request left this list with migration 335 and notify_change_request_state with 339; provision_commerce_onboarding, request_targeted_more_info, resolve_owner_commerce_review, route_data_subject_request and run_automation_worker with 353 (its test checks them): they write no company name any more
begin
  -- 1. today's names are unchanged
  if public.brand_company_name() <> 'Terium' or public.brand_product_name() <> 'Terium Web' then raise exception 'migration 332: the helpers must return today''s names'; end if;
  if exists (select 1 from public.product_families where name like 'NXQ%') or exists (select 1 from public.nxq_products where product_name like 'NXQ%') then raise exception 'migration 332: a stored display name still uses the old brand'; end if;
  if not exists (select 1 from public.product_families where slug = 'business' and name = 'Terium-Business') then raise exception 'migration 332: the Business family was not renamed'; end if;
  if not exists (select 1 from public.nxq_products where product_slug = 'web' and product_name = 'Terium Web') then raise exception 'migration 332: the Web product was not renamed'; end if;

  -- 2. the helpers are not part of the public API
  if has_function_privilege('anon', 'public.brand_company_name()', 'execute') or has_function_privilege('authenticated', 'public.brand_product_name()', 'execute') then
    raise exception 'migration 332: anon/authenticated must not call the brand helpers'; end if;
  if not has_function_privilege('service_role', 'public.brand_company_name()', 'execute') then raise exception 'migration 332: service_role must call the brand helpers'; end if;

  -- 3. no changed function still writes the brand word itself (saved markers, the order prefix and the launch phrase are kept on purpose)
  foreach fn in array changed loop
    select string_agg(prosrc, ' ') into def from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = fn;
    if def is null then raise exception 'migration 332: function % missing', fn; end if;
    if def !~ 'public\.brand_(company|product)_name\(\)' then raise exception 'migration 332: % does not use the brand helpers', fn; end if;
    left_over := regexp_replace(def, 'NXQ (WEB WEBSITE SETUP REPORT|TARGETED MORE INFO REQUEST|MORE INFO REQUEST|DOMAIN CONNECTION REVIEW)|''NXQ-''|APPROVE-NXQ-', '', 'g');
    if left_over ~ '(^|[^A-Za-z0-9_-])NXQ[X]?([^A-Za-z0-9_]|$)' then raise exception 'migration 332: % still writes the brand word: %', fn, substring(left_over from '.{0,40}NXQ[X]?.{0,40}'); end if;
  end loop;
  -- the saved markers readers depend on are still there
  if not exists (select 1 from pg_proc where proname = 'submit_current_client_website_setup' and prosrc like '%NXQ WEB WEBSITE SETUP REPORT%') then raise exception 'migration 332: the setup-report marker must be kept'; end if;
  if exists (select 1 from pg_proc where proname = 'submit_domain_connection_request' and prosrc like '%DOMAIN CONNECTION REVIEW%') then raise exception 'migration 335: a new domain must not write an approval card any more'; end if;

  -- 4. the two look-ups still find messages written with the OLD wording, and with any future name
  if not exists (select 1 from pg_proc where proname = 'run_automation_worker' and prosrc like '%message like ''Your project is approved. \% has started your onboarding workflow%') then raise exception 'migration 332: the welcome look-up must match any brand word'; end if;
  if not exists (select 1 from pg_proc where proname = 'provision_commerce_onboarding' and prosrc like '%message like ''Your \% Commerce plan is approved.\%''%') then raise exception 'migration 332: the Commerce look-up must match any brand word'; end if;
  if not ('Your project is approved. NXQ has started your onboarding workflow and will show your next required step in the Client Portal.' like 'Your project is approved. % has started your onboarding workflow and will show your next required step in the Client Portal.') then raise exception 'migration 332: an old welcome message would no longer be found'; end if;
  if not ('Your NXQ Commerce plan is approved. Your Commerce setup workspace is ready.' like 'Your % Commerce plan is approved.%') then raise exception 'migration 332: an old Commerce message would no longer be found'; end if;
end $$;

-- 5. rename day, rehearsed: redefine only the two helpers, then the messages follow
create or replace function public.brand_company_name() returns text language sql stable set search_path = '' as $b$ select 'Bright Wave'::text $b$;
create or replace function public.brand_product_name() returns text language sql stable set search_path = '' as $b$ select 'Bright Wave Studio'::text $b$;

insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
 ('ffffffff-0000-0000-0000-0000000038a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','brand-38@synthetic.invalid','',now(),'{}','{"business_name":"Brand Draft Co","product_family_slug":"business","product_tier_key":"starter"}');

do $$
declare c uuid; r jsonb; flat text; msg text;
begin
  select id into c from public.clients where auth_user_id = 'ffffffff-0000-0000-0000-0000000038a1';
  if c is null then raise exception 'migration 332: client fixture missing (test would be vacuous)'; end if;
  perform set_config('request.jwt.claim.sub', 'ffffffff-0000-0000-0000-0000000038a1', true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub','ffffffff-0000-0000-0000-0000000038a1','role','authenticated')::text, true);
  r := public.current_client_launch_journey();
  flat := r::text;
  if flat not like '%Bright Wave%' then raise exception 'migration 332: the journey did not pick up the new name: %', left(flat, 200); end if;
  if flat ~ '(^|[^A-Za-z0-9_-])NXQ[X]?([^A-Za-z0-9_]|$)' then raise exception 'migration 332: the journey still shows the old name: %', substring(flat from '.{0,40}NXQ[X]?.{0,40}'); end if;

  -- a RAISE message takes the name as an argument
  perform set_config('request.jwt.claim.sub', 'ffffffff-0000-0000-0000-0000000038ff', true);
  perform set_config('request.jwt.claims', json_build_object('sub','ffffffff-0000-0000-0000-0000000038ff','role','authenticated')::text, true);
  begin
    perform public.submit_current_account_data_request('export', '{}'::jsonb);
    raise exception 'migration 332: expected an error for a user without an account';
  exception when others then
    get stacked diagnostics msg = message_text;
    if msg <> 'Bright Wave account not found.' then raise exception 'migration 332: unexpected error text: %', msg; end if;
  end;

  -- new referral codes carry the company's first three letters
  perform set_config('request.jwt.claim.sub', 'ffffffff-0000-0000-0000-0000000038a1', true);
  perform set_config('request.jwt.claims', json_build_object('sub','ffffffff-0000-0000-0000-0000000038a1','role','authenticated')::text, true);
  delete from public.nxq_referral_profiles where client_id = c;
  r := public.nxq_ensure_referral_profile(c);
  if r->>'referral_code' !~ '^BRI[0-9A-F]{9}$' then raise exception 'migration 332: referral code should start with BRI, got %', r->>'referral_code'; end if;
end $$;

select 'DRAFT_TEST_OK';
rollback;

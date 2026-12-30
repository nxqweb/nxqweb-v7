-- Regression test for migration 356 (promoted from draft 85; the two owner saves that forgot their WHERE). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
begin;
insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
 ('eeeeeeee-0000-0000-0000-0000000085a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','saves-client@synthetic.invalid','',now(),'{}','{"business_name":"Saves Client","product_family_slug":"business"}'),
 ('eeeeeeee-0000-0000-0000-0000000085a9','00000000-0000-0000-0000-000000000000','authenticated','authenticated','saves-owner@synthetic.invalid','',now(),'{}','{}');
insert into public.owner_users(auth_user_id) values ('eeeeeeee-0000-0000-0000-0000000085a9');
create or replace function pg_temp.as_user(uid uuid) returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claim.sub', uid::text, true); perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', uid::text, 'role', 'authenticated')::text, true);
end $f$;
create or replace function pg_temp.must_fail(stmt text, expected text) returns void language plpgsql as $f$
begin
  begin execute stmt; exception when others then
    if position(expected in sqlerrm) = 0 then raise exception 'wrong refusal for %: %', stmt, sqlerrm; end if; return;
  end;
  raise exception 'should have been refused: %', stmt;
end $f$;

do $$
declare res jsonb; fn text;
begin
  perform pg_temp.as_user('eeeeeeee-0000-0000-0000-0000000085a9');
  res := public.owner_site_looks('{"ask_first":true,"days":5}');
  if not (res->>'ask_first')::boolean or (res->>'days')::int <> 5 then raise exception 'the look-first switch was not saved: %', res; end if;
  if not (public.owner_site_looks()->>'ask_first')::boolean then raise exception 'the switch did not stay on'; end if;
  res := public.owner_site_looks('{"ask_first":false,"days":3}');
  if (res->>'ask_first')::boolean then raise exception 'the switch could not be turned off again'; end if;
  perform pg_temp.must_fail('select public.owner_site_looks(''{"ask_first":true,"days":0}'')', '1 to 14');

  res := public.owner_plan_payment_settings('{"starter_url":" https://buy.stripe.com/test_starter123 ","growth_url":"","pay_note":"Bank transfer works too"}');
  if res->>'starter_url' <> 'https://buy.stripe.com/test_starter123' or res->>'growth_url' is not null or res->>'pay_note' <> 'Bank transfer works too' then raise exception 'the payment links were not saved: %', res; end if;
  if public.owner_plan_payment_settings()->>'starter_url' <> 'https://buy.stripe.com/test_starter123' then raise exception 'the link did not stay'; end if;
  perform pg_temp.must_fail('select public.owner_plan_payment_settings(''{"starter_url":"https://evil.example/pay"}'')', 'Use a Stripe payment link');

  perform pg_temp.as_user('eeeeeeee-0000-0000-0000-0000000085a1');
  perform pg_temp.must_fail('select public.owner_site_looks()', 'Owner access'); perform pg_temp.must_fail('select public.owner_plan_payment_settings()', 'Owner access');
  foreach fn in array array['public.owner_site_looks(jsonb)', 'public.owner_plan_payment_settings(jsonb)'] loop
    if has_function_privilege('anon', fn, 'execute') or not has_function_privilege('authenticated', fn, 'execute') or has_function_privilege('service_role', fn, 'execute') then raise exception 'wrong rights on %', fn; end if;
  end loop;
end $$;
select 'DRAFT_TEST_OK';
rollback;

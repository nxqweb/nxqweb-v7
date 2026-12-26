-- Regression test for migration 352 (promoted from draft 80; a client who pays again after a freeze or a cancel gets updates and checks back, and a full new month). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
begin;
select set_config('request.jwt.claim.role', 'service_role', true);
insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
 ('eeeeeeee-0000-0000-0000-0000000080a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','back-one@synthetic.invalid','',now(),'{}','{"business_name":"Back One","product_family_slug":"business"}'),
 ('eeeeeeee-0000-0000-0000-0000000080a9','00000000-0000-0000-0000-000000000000','authenticated','authenticated','back-owner@synthetic.invalid','',now(),'{}','{}');
insert into public.owner_users(auth_user_id) values ('eeeeeeee-0000-0000-0000-0000000080a9');
do $$
declare
  one uuid := (select id from public.clients where auth_user_id = 'eeeeeeee-0000-0000-0000-0000000080a1');
  k public.client_automation_controls%rowtype; due timestamptz; old_due timestamptz;
begin
  if has_function_privilege('anon', 'public.owner_reactivate_client(uuid,text)', 'execute') then raise exception 'bringing a client back must not be public'; end if;
  perform set_config('request.jwt.claim.role', 'authenticated', true), set_config('request.jwt.claim.sub', 'eeeeeeee-0000-0000-0000-0000000080a9', true),
          set_config('request.jwt.claims', '{"role":"authenticated","sub":"eeeeeeee-0000-0000-0000-0000000080a9"}', true);
  update public.clients set monthly_price = 50, billing_status = 'freeze_review', billing_due_at = now() - interval '20 days', billing_overdue_since = now() - interval '15 days' where id = one;

  -- frozen: paused. Paid: running again.
  perform public.owner_set_client_billing_state(one, 'frozen', 'manual', 'Not paid for weeks');
  select * into k from public.client_automation_controls where client_id = one;
  if not k.automation_paused or k.pause_reason <> 'Billing state: frozen' then raise exception 'a freeze must pause the work: %', k; end if;
  update public.clients set billing_status = 'active' where id = one;
  select * into k from public.client_automation_controls where client_id = one;
  if k.automation_paused or k.pause_reason is not null then raise exception 'a paid client must get updates and checks back: %', k; end if;
  if not exists (select 1 from public.automation_audit_log where client_id = one and event_type = 'automation_resumed_after_payment') then raise exception 'the restart must be on record'; end if;

  -- cancelled, then back within a month after the old date: still paused until the payment, then a whole new month
  update public.clients set billing_due_at = now() - interval '12 days' where id = one;
  perform public.owner_cancel_client(one, 'They moved away');
  perform public.owner_reactivate_client(one, 'They came back to us');
  select * into k from public.client_automation_controls where client_id = one;
  if not k.automation_paused then raise exception 'coming back without a payment must not start the work'; end if;
  if (select billing_due_at from public.clients where id = one) is not null then raise exception 'the old date must be gone'; end if;
  perform public.owner_record_payment(one, gen_random_uuid(), 50, 'Zelle');
  select billing_due_at into due from public.clients where id = one;
  if due is null or due < now() + interval '27 days' then raise exception 'a returning client must get a whole month, got %', due; end if;
  select * into k from public.client_automation_controls where client_id = one;
  if k.automation_paused then raise exception 'the first payment after coming back must start the work'; end if;

  -- days they had already paid for are kept
  old_due := due;
  perform public.owner_cancel_client(one, 'Changed their mind');
  perform public.owner_reactivate_client(one, 'Changed it back again');
  if (select billing_due_at from public.clients where id = one) is distinct from old_due then raise exception 'paid days must be kept'; end if;

  -- a pause set by hand for another reason survives a freeze and a payment
  update public.clients set billing_status = 'active' where id = one;
  update public.client_automation_controls set automation_paused = true, pause_reason = 'Owner looks at this by hand' where client_id = one;
  update public.clients set billing_status = 'frozen' where id = one;
  update public.clients set billing_status = 'active' where id = one;
  select * into k from public.client_automation_controls where client_id = one;
  if not k.automation_paused or k.pause_reason <> 'Owner looks at this by hand' then raise exception 'a pause set by hand must stay: %', k; end if;
end $$;
select 'DRAFT_TEST_OK';
rollback;

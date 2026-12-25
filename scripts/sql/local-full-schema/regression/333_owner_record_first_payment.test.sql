-- Regression test for migration 333 (promoted from draft 52; a first payment by hand becomes a payment record). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
-- Comparisons on possibly-NULL values use "is distinct from" so a missing answer fails the test instead of silently passing.
begin;
select set_config('request.jwt.claim.role', 'service_role', true);

insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
 ('ffffffff-0000-0000-0000-0000000052a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','fp-one@synthetic.invalid','',now(),'{}','{"business_name":"First Pay One Co"}'),
 ('ffffffff-0000-0000-0000-0000000052a2','00000000-0000-0000-0000-000000000000','authenticated','authenticated','fp-two@synthetic.invalid','',now(),'{}','{"business_name":"First Pay Two Co"}'),
 ('ffffffff-0000-0000-0000-0000000052a9','00000000-0000-0000-0000-000000000000','authenticated','authenticated','fp-owner@synthetic.invalid','',now(),'{}','{}');
insert into public.owner_users(auth_user_id) values ('ffffffff-0000-0000-0000-0000000052a9');

create or replace function pg_temp.as_user(uid uuid) returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claim.sub', coalesce(uid::text, ''), true);
  perform set_config('request.jwt.claim.role', case when uid is null then 'anon' else 'authenticated' end, true);
  perform set_config('request.jwt.claims', json_build_object('sub', coalesce(uid::text, ''), 'role', case when uid is null then 'anon' else 'authenticated' end)::text, true);
end $f$;
create or replace function pg_temp.refused_as(uid uuid, stmt text, expected text) returns boolean language plpgsql as $f$
begin
  perform pg_temp.as_user(uid);
  execute 'set local role ' || case when uid is null then 'anon' else 'authenticated' end;
  begin
    execute stmt;
  exception when others then
    reset role;
    return position(expected in sqlerrm) > 0;
  end;
  reset role;
  return false;
end $f$;

do $$
declare
  u1 uuid := 'ffffffff-0000-0000-0000-0000000052a1';
  u2 uuid := 'ffffffff-0000-0000-0000-0000000052a2';
  ow uuid := 'ffffffff-0000-0000-0000-0000000052a9';
  c1 uuid; c2 uuid; res jsonb; n integer; seen jsonb; bad text; call text := 'select public.owner_record_first_payment(%L, %s, %L, %L)';
begin
  select id into c1 from public.clients where auth_user_id = u1;
  select id into c2 from public.clients where auth_user_id = u2;
  if c1 is null or c2 is null then raise exception 'client fixtures missing (test would be vacuous)'; end if;
  if (select billing_status::text from public.clients where id = c1) not in ('not_configured', 'activation_pending') then raise exception 'a new client should not be billed yet'; end if;

  -- who may call
  if not pg_temp.refused_as(u1, format(call, c1, '49', 'Zelle', null), 'Owner access required') then raise exception 'a client could mark their own payment'; end if;
  if not pg_temp.refused_as(null, format(call, c1, '49', 'Zelle', null), 'permission denied') then raise exception 'an anonymous caller was not refused'; end if;

  -- what is refused for the owner
  foreach bad in array array['0', '-5', '49.999', '100000.01', 'null', '''NaN''::numeric'] loop
    if not pg_temp.refused_as(ow, format(call, c1, bad, 'Zelle', null), 'The amount must be') then raise exception 'amount % was accepted', bad; end if;
  end loop;
  if not pg_temp.refused_as(ow, format(call, c1, '49', 'Bitcoin', null), 'Choose how') then raise exception 'an unknown method was accepted'; end if;
  if not pg_temp.refused_as(ow, format(call, c1, '49', null, null), 'Choose how') then raise exception 'a missing method was accepted'; end if;
  if not pg_temp.refused_as(ow, format(call, c1, '49', 'Zelle', repeat('x', 81)), 'plain text') then raise exception 'a huge reference was accepted'; end if;
  if not pg_temp.refused_as(ow, format(call, c1, '49', 'Zelle', '<b>'), 'plain text') then raise exception 'markup in the reference was accepted'; end if;
  if not pg_temp.refused_as(ow, format(call, gen_random_uuid(), '49', 'Zelle', null), 'Client not found') then raise exception 'an unknown client was accepted'; end if;
  if exists (select 1 from public.payment_records where client_id in (c1, c2)) then raise exception 'a refused call saved a payment'; end if;

  -- the payment and the switch, in one step
  perform pg_temp.as_user(ow); set local role authenticated;
  res := public.owner_record_first_payment(c1, 49.50, 'Zelle', ' INV-42 ');
  reset role;
  if res ->> 'already_applied' is distinct from 'false' or res ->> 'payment_record_id' is null then raise exception 'unexpected answer %', res; end if;
  if not exists (select 1 from public.clients where id = c1 and billing_status = 'active' and billing_provider = 'manual') then raise exception 'billing was not switched on'; end if;
  if not exists (select 1 from public.payment_records where id = (res ->> 'payment_record_id')::uuid and client_id = c1 and amount = 49.50 and currency = 'USD' and provider = 'manual' and status = 'active'
      and note = 'First payment received by hand via Zelle. No online charge was processed.') then raise exception 'the payment record is wrong'; end if;
  if not exists (select 1 from public.activity_logs where client_id = c1 and action = 'billing_active' and details ->> 'note' = 'First payment received by hand: $49.50 via Zelle (ref: INV-42). No online charge was processed.')
    then raise exception 'the billing log line is missing or changed'; end if;

  -- a second tap saves nothing more
  perform pg_temp.as_user(ow); set local role authenticated;
  res := public.owner_record_first_payment(c1, 49.50, 'Zelle', 'INV-42');
  reset role;
  if res ->> 'already_applied' is distinct from 'true' then raise exception 'a repeat was not recognised: %', res; end if;
  select count(*) into n from public.payment_records where client_id = c1;
  if n <> 1 then raise exception 'a repeat saved another payment (%)', n; end if;
  if exists (select 1 from public.payment_records where client_id = c2) or (select billing_status::text from public.clients where id = c2) = 'active' then raise exception 'another client was touched'; end if;

  -- the client sees their own payment, the other client does not
  perform pg_temp.as_user(u1); set local role authenticated;
  seen := public.current_client_value_history();
  reset role;
  if (seen -> 'payments' -> 0 ->> 'amount')::numeric is distinct from 49.50 or jsonb_array_length(seen -> 'payments') is distinct from 1 or seen::text like '%INV-42%' then raise exception 'the client does not see the payment: %', seen -> 'payments'; end if;
  perform pg_temp.as_user(u2); set local role authenticated;
  seen := public.current_client_value_history();
  reset role;
  if jsonb_array_length(seen -> 'payments') is distinct from 0 then raise exception 'another client can read the payment: %', seen -> 'payments'; end if;
  if not pg_temp.refused_as(u1, format(call, c1, '49', 'Zelle', null), 'Owner access required') then raise exception 'a client could ask about an active client'; end if;

  -- a client who is behind or paused uses the other button, and a QA-only client is never billed
  perform set_config('request.jwt.claim.role', 'service_role', true);
  foreach bad in array array['past_due', 'freeze_review', 'frozen', 'cancelled'] loop
    update public.clients set billing_status = bad::public.billing_status where id = c1;
    if not pg_temp.refused_as(ow, format(call, c1, '49', 'Zelle', null), 'never switched on') then raise exception 'a % client was accepted', bad; end if;
  end loop;
  update public.clients set qa_only = true, monthly_price = 0, billing_status = 'not_configured', billing_provider = null, billing_due_at = null, billing_overdue_since = null, billing_frozen_at = null where id = c2;
  if not pg_temp.refused_as(ow, format(call, c2, '49', 'Zelle', null), 'non-billable') then raise exception 'a QA-only client was accepted'; end if;
  if (select count(*) from public.payment_records where client_id in (c1, c2)) <> 1 then raise exception 'a refused call saved a payment at the end'; end if;
end $$;
rollback;
select 'DRAFT_TEST_OK' as result;

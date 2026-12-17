-- Sidecar test for 14 (AI receptionist). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
-- NOTE for anyone editing: comparisons on possibly-NULL values use "is distinct from" so a missing answer fails the test instead of silently passing.
begin;
select set_config('request.jwt.claim.role', 'service_role', true);

insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
 ('ffffffff-0000-0000-0000-0000000014a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','rc-owner@synthetic.invalid','',now(),'{}','{}'),
 ('ffffffff-0000-0000-0000-0000000014c1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','rc-one@synthetic.invalid','',now(),'{}','{"business_name":"Reception One","product_family_slug":"business","product_tier_key":"starter"}'),
 ('ffffffff-0000-0000-0000-0000000014c2','00000000-0000-0000-0000-000000000000','authenticated','authenticated','rc-two@synthetic.invalid','',now(),'{}','{"business_name":"Reception Two","product_family_slug":"business","product_tier_key":"starter"}'),
 ('ffffffff-0000-0000-0000-0000000014c3','00000000-0000-0000-0000-000000000000','authenticated','authenticated','rc-qa@synthetic.invalid','',now(),'{}','{"business_name":"Reception QA","product_family_slug":"business","product_tier_key":"starter"}');
insert into public.owner_users(auth_user_id) values ('ffffffff-0000-0000-0000-0000000014a1');

create or replace function pg_temp.as_user(uid uuid) returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claim.sub', coalesce(uid::text, ''), true);
  perform set_config('request.jwt.claim.role', case when uid is null then 'anon' else 'authenticated' end, true);
  perform set_config('request.jwt.claims', json_build_object('sub', coalesce(uid::text, ''), 'role', case when uid is null then 'anon' else 'authenticated' end)::text, true);
end $f$;
create or replace function pg_temp.as_service() returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claim.role', 'service_role', true);
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
end $f$;
-- true when running the statement AS the given user is refused with the expected words
create or replace function pg_temp.refused_as(uid uuid, stmt text, expected text) returns boolean language plpgsql as $f$
begin
  perform pg_temp.as_user(uid);
  execute 'set local role authenticated';
  begin
    execute stmt;
    execute 'reset role';
    perform pg_temp.as_service();
    return false;
  exception when others then
    execute 'reset role';
    perform pg_temp.as_service();
    return sqlerrm like '%' || expected || '%';
  end;
end $f$;
create or replace function pg_temp.start(dialed text, caller text, call_id text) returns jsonb language sql as
  $f$ select public.nxq_receptionist_start_call(dialed, caller, 'pretend', call_id) $f$;

do $$
declare
  ow uuid := 'ffffffff-0000-0000-0000-0000000014a1';
  u1 uuid := 'ffffffff-0000-0000-0000-0000000014c1';
  u2 uuid := 'ffffffff-0000-0000-0000-0000000014c2';
  uq uuid := 'ffffffff-0000-0000-0000-0000000014c3';
  c1 uuid; c2 uuid; cq uuid; p1 uuid; ws uuid;
  r jsonb; r2 jsonb; n integer; call1 uuid; call2 uuid; lead1 uuid; used integer;
  n1 text := '+15550001111'; n2 text := '+15550002222';
begin
  select id into c1 from public.clients where auth_user_id = u1;
  select id into c2 from public.clients where auth_user_id = u2;
  select id into cq from public.clients where auth_user_id = uq;
  if c1 is null or c2 is null or cq is null then raise exception 'client fixtures missing (test would be vacuous)'; end if;
  update public.clients set status = 'active', billing_status = 'active', billing_provider = 'manual' where id in (c1, c2);
  update public.clients set monthly_price = 0, billing_status = 'not_configured', billing_provider = null, billing_due_at = null, billing_overdue_since = null, billing_frozen_at = null, qa_only = true where id = cq;

  -- ===== privileges =====
  if has_function_privilege('anon', 'public.nxq_receptionist_start_call(text,text,text,text)', 'execute') or has_function_privilege('authenticated', 'public.nxq_receptionist_start_call(text,text,text,text)', 'execute')
     or has_function_privilege('authenticated', 'public.nxq_receptionist_block_call(uuid,text)', 'execute') or has_function_privilege('authenticated', 'public.nxq_receptionist_expire_stuck(integer)', 'execute')
     or has_function_privilege('authenticated', 'public.nxq_receptionist_finish_call(uuid,integer,text,text,text,text,text,text,timestamptz,integer)', 'execute') then raise exception 'call functions must be service-role only'; end if;
  if not has_function_privilege('service_role', 'public.nxq_receptionist_start_call(text,text,text,text)', 'execute') then raise exception 'service role must be able to start a call'; end if;
  if has_function_privilege('anon', 'public.owner_set_receptionist_client(uuid,boolean,integer,integer)', 'execute') or has_function_privilege('anon', 'public.client_update_my_receptionist(boolean,text,text,text[])', 'execute') then raise exception 'anon must not reach owner or client functions'; end if;
  if has_table_privilege('service_role', 'public.receptionist_minutes_ledger', 'update') or has_table_privilege('service_role', 'public.receptionist_minutes_ledger', 'delete') then raise exception 'the minute ledger must be append-only, even for the service role'; end if;
  if has_table_privilege('anon', 'public.receptionist_calls', 'select') or has_table_privilege('authenticated', 'public.receptionist_calls', 'insert') or has_table_privilege('authenticated', 'public.receptionist_calls', 'update')
     or has_table_privilege('authenticated', 'public.receptionist_settings', 'update') or has_table_privilege('authenticated', 'public.receptionist_minutes_ledger', 'insert') then raise exception 'app users must not write receptionist tables or read them as anon'; end if;
  perform pg_temp.as_service();
  if (select enabled from public.receptionist_global_settings) then raise exception 'the receptionist must start switched OFF'; end if;

  -- ===== who may change what =====
  if not pg_temp.refused_as(u1, format('select public.owner_set_receptionist_global(true)'), 'Owner access required') then raise exception 'a client switched on the global switch'; end if;
  if not pg_temp.refused_as(u1, format('select public.owner_set_receptionist_client(%L, true, 100, 300)', c1), 'Owner access required') then raise exception 'a client allowed itself'; end if;
  if not pg_temp.refused_as(u1, format('select public.owner_set_receptionist_number(%L, %L)', c1, n1), 'Owner access required') then raise exception 'a client claimed a number'; end if;
  if not pg_temp.refused_as(ow, format('select public.owner_set_receptionist_client(%L, true, 100, 300)', cq), 'can never have a receptionist') then raise exception 'a QA-only client got a receptionist'; end if;
  if not pg_temp.refused_as(ow, format('select public.owner_set_receptionist_number(%L, %L)', c1, 'not a number'), 'A phone number looks like') then raise exception 'a bad number was accepted'; end if;

  -- ===== the global switch is first, and a refused-before-client call writes nothing =====
  r := pg_temp.start(n1, '+15557770001', 'call-off-0001');
  if r->>'reason' is distinct from 'switched_off' or (r->>'allowed')::boolean then raise exception 'global off must refuse first: %', r; end if;
  select count(*) into n from public.receptionist_calls;
  if n <> 0 then raise exception 'a switched-off call must write nothing, saw % rows', n; end if;

  -- owner sets everything up
  perform pg_temp.as_user(ow); execute 'set local role authenticated';
  perform public.owner_set_receptionist_global(true, 1, 2);
  perform public.owner_set_receptionist_number(c1, n1, true);
  perform public.owner_set_receptionist_client(c1, true, 10, 120);
  reset role; perform pg_temp.as_service();
  if pg_temp.refused_as(ow, format('select public.owner_set_receptionist_number(%L, %L)', c2, n1), 'already belongs') is not true then raise exception 'a number was claimed by two clients'; end if;

  r := pg_temp.start('+15559998888', '+15557770001', 'call-nonum-0001');
  if r->>'reason' is distinct from 'number_unknown' then raise exception 'unknown number must be refused: %', r; end if;
  r := pg_temp.start(n1, '+15557770001', 'call-notenabled-1');
  if r->>'reason' is distinct from 'client_not_enabled' then raise exception 'a client that has not switched it on must be refused: %', r; end if;

  -- client side: needs the owner's permission and a cap; can edit its own details; cannot touch the cap
  perform pg_temp.as_user(u2); execute 'set local role authenticated';
  r := public.client_update_my_receptionist(true);
  reset role; perform pg_temp.as_service();
  if r->>'reason' is distinct from 'not_set_up_by_owner' then raise exception 'a client with no owner setup turned it on: %', r; end if;

  perform pg_temp.as_user(u1); execute 'set local role authenticated';
  r := public.client_update_my_receptionist(true, 'Reception One', '+15559990000', array['flood','fire']);
  r2 := public.client_update_my_receptionist(null, null, 'abc');
  reset role; perform pg_temp.as_service();
  if not (r->>'ok')::boolean then raise exception 'an allowed client could not switch it on: %', r; end if;
  if r2->>'reason' is distinct from 'handoff_number_invalid' then raise exception 'a bad hand-off number was accepted: %', r2; end if;
  if (select handoff_number from public.receptionist_settings where client_id = c1) is distinct from '+15559990000' or (select cardinality(urgent_keywords) from public.receptionist_settings where client_id = c1) <> 2 then raise exception 'client edits not saved'; end if;
  if not pg_temp.refused_as(u1, format('update public.receptionist_settings set monthly_minute_cap = 99999 where client_id = %L', c1), 'permission denied') then raise exception 'a client wrote the table directly'; end if;

  -- ===== gate order after the client is known =====
  update public.receptionist_settings set monthly_minute_cap = 0 where client_id = c1;  -- service-side edit only for the test
  r := pg_temp.start(n1, '+15557779901', 'call-nocap-00001');
  if r->>'reason' is distinct from 'minute_cap_not_set' then raise exception 'cap 0 means not set: %', r; end if;
  update public.receptionist_settings set monthly_minute_cap = 10 where client_id = c1;

  update public.clients set billing_status = 'not_configured' where id = c1;
  r := pg_temp.start(n1, '+15557779902', 'call-nobill-0001');
  if r->>'reason' is distinct from 'plan_or_billing_blocked' or r->'handoff_number' <> 'null'::jsonb then raise exception 'unpaid client must be blocked with no forwarding: %', r; end if;
  update public.clients set billing_status = 'active' where id = c1;
  if (select count(*) from public.receptionist_calls where blocked_reason = 'plan_or_billing_blocked') <> 1 then raise exception 'a refusal after the client is known must be recorded'; end if;

  -- ===== a good call, and the same event delivered twice =====
  r := pg_temp.start(n1, '+15557770001', 'call-good-00001');
  if not (r->>'allowed')::boolean or (r->>'max_seconds')::int <> 120 or r->>'handoff_number' is distinct from '+15559990000' or r->>'greeting_name' is distinct from 'Reception One' then raise exception 'good call wrong: %', r; end if;
  call1 := (r->>'call_id')::uuid;
  r2 := pg_temp.start(n1, '+15557770001', 'call-good-00001');
  if (r2->>'call_id')::uuid <> call1 or not (r2->>'idempotent')::boolean then raise exception 'a repeated start event must return the same call: %', r2; end if;
  if (select count(*) from public.receptionist_calls where provider_call_id = 'call-good-00001') <> 1 then raise exception 'a repeated start event created a second call'; end if;

  -- concurrency: only one live call allowed; the second is refused but can be forwarded
  r := pg_temp.start(n1, '+15557770002', 'call-busy-00001');
  if r->>'reason' is distinct from 'busy' or r->>'handoff_number' is distinct from '+15559990000' then raise exception 'second live call must be busy and forwardable: %', r; end if;

  -- finishing: validation first
  if (public.nxq_receptionist_finish_call(call1, 30, 'not_an_outcome', null, null, null, null, null, null, null))->>'reason' is distinct from 'outcome_invalid' then raise exception 'bad outcome accepted'; end if;
  if (public.nxq_receptionist_finish_call(call1, 30, 'lead_created', null, null, null, null, null, null, null))->>'reason' is distinct from 'lead_outcome_without_details' then raise exception 'a lead with no details was accepted'; end if;
  if (public.nxq_receptionist_finish_call(gen_random_uuid(), 30, 'no_answer', null, null, null, null, null, null, null))->>'reason' is distinct from 'unknown_call' then raise exception 'unknown call accepted'; end if;
  if (public.nxq_receptionist_finish_call((select id from public.receptionist_calls where provider_call_id = 'call-busy-00001'), 30, 'no_answer', null, null, null, null, null, null, null))->>'reason' is distinct from 'call_blocked' then raise exception 'a blocked call was finished'; end if;

  -- a real finish: 61 seconds bills 2 minutes, hostile text is flattened, bad urgency and bad number are dropped safely
  r := public.nxq_receptionist_finish_call(call1, 61, 'lead_created', E'Wants a quote\nfor a fence', E'Sam\u0007 Rivera', '(555) 123 4567', E'Fence repair\r\nplease call back', 'sky-high', null, 12);
  if not (r->>'ok')::boolean or (r->>'billed_minutes')::int <> 2 or r->>'lead_id' is null then raise exception 'finish failed: %', r; end if;
  lead1 := (r->>'lead_id')::uuid;
  if not exists (select 1 from public.client_leads where id = lead1 and client_id = c1 and source = 'phone' and status = 'new' and urgency = 'normal' and contact_phone is null and contact_name = 'Sam  Rivera' and message = 'Fence repair  please call back' and metadata->>'receptionist_call_id' = call1::text) then raise exception 'lead not created as expected'; end if;
  if (select summary from public.receptionist_calls where id = call1) !~ '^Wants a quote for a fence$' then raise exception 'summary not flattened'; end if;
  r2 := public.nxq_receptionist_finish_call(call1, 61, 'lead_created', null, 'Sam', null, 'x', null, null, 12);
  if not (r2->>'already_applied')::boolean then raise exception 'a repeated finish must be a no-op: %', r2; end if;
  if (select count(*) from public.receptionist_minutes_ledger where call_id = call1) <> 1 or (select count(*) from public.client_leads where client_id = c1 and source = 'phone') <> 1 then raise exception 'a repeated finish billed or created twice'; end if;
  begin
    insert into public.receptionist_minutes_ledger(client_id, call_id, month, minutes_billed) values (c1, call1, date_trunc('month', now())::date, 1);
    raise exception 'one call billed twice';
  exception when unique_violation then null; end;

  -- a valid phone number is kept in the lead
  r := pg_temp.start(n1, '+15557770003', 'call-valid-00001');
  call2 := (r->>'call_id')::uuid;
  r := public.nxq_receptionist_finish_call(call2, 0, 'handed_off', 'Forwarded', 'Alex', '+15551234567', 'Urgent leak', 'urgent', null, 0);
  if (r->>'billed_minutes')::int <> 0 then raise exception 'a call with no talk time must bill nothing: %', r; end if;
  if not exists (select 1 from public.client_leads where id = (r->>'lead_id')::uuid and contact_phone = '+15551234567' and urgency = 'urgent') then raise exception 'valid number or urgency lost'; end if;

  -- billing is capped: a call that "ran" for a day bills the per-call limit plus the short grace, never more
  r := pg_temp.start(n1, '+15557770004', 'call-long-000001');
  r := public.nxq_receptionist_finish_call((r->>'call_id')::uuid, 86400, 'no_answer', null, null, null, null, null, null, 5);
  if (r->>'billed_minutes')::int <> 3 then raise exception 'long call must bill (120+30)s = 3 minutes, got %', r; end if;

  -- minute cap: used = 2 + 0 + 3 = 5 of 10; lower the cap to what is used and the next call is refused, forwardable
  select coalesce(sum(minutes_billed), 0) into used from public.receptionist_minutes_ledger where client_id = c1;
  if used <> 5 then raise exception 'ledger should hold 5 minutes, holds %', used; end if;
  r := pg_temp.start(n1, '+15557770009', 'call-lastmin-001');
  if (r->>'max_seconds')::int <> 120 then raise exception 'plenty of minutes left, limit should be the per-call 120: %', r; end if;
  perform public.nxq_receptionist_block_call((r->>'call_id')::uuid, 'cost_reservation_refused');
  if (select status from public.receptionist_calls where id = (r->>'call_id')::uuid) <> 'blocked' then raise exception 'block_call did not close the call'; end if;
  update public.receptionist_settings set monthly_minute_cap = 6 where client_id = c1;
  r := pg_temp.start(n1, '+15557770010', 'call-left-000001');
  if (r->>'max_seconds')::int <> 60 then raise exception 'one minute left means a 60 second call, got %', r; end if;
  perform public.nxq_receptionist_block_call((r->>'call_id')::uuid, 'test');
  update public.receptionist_settings set monthly_minute_cap = 5 where client_id = c1;
  r := pg_temp.start(n1, '+15557770011', 'call-capped-0001');
  if r->>'reason' is distinct from 'minute_cap_reached' or r->>'handoff_number' is distinct from '+15559990000' then raise exception 'used-up cap must refuse and be forwardable: %', r; end if;
  update public.receptionist_settings set monthly_minute_cap = 100 where client_id = c1;

  -- flood limit: the same caller (2 per hour in this test) is limited, whatever happened to the earlier calls
  r := pg_temp.start(n1, '+15558880002', 'call-flood-00001'); perform public.nxq_receptionist_finish_call((r->>'call_id')::uuid, 20, 'no_answer', null, null, null, null, null, null, 0);
  r := pg_temp.start(n1, '+1 (555) 888-0002', 'call-flood-00002'); perform public.nxq_receptionist_finish_call((r->>'call_id')::uuid, 20, 'no_answer', null, null, null, null, null, null, 0);
  r := pg_temp.start(n1, '+15558880002', 'call-flood-00003');
  if r->>'reason' is distinct from 'caller_rate_limited' or r->'handoff_number' <> 'null'::jsonb then raise exception 'a flooding caller must be refused without forwarding: %', r; end if;
  r := pg_temp.start(n1, '', 'call-anon-000001'); perform public.nxq_receptionist_finish_call((r->>'call_id')::uuid, 10, 'no_answer', null, null, null, null, null, null, 0);
  r := pg_temp.start(n1, null, 'call-anon-000002'); perform public.nxq_receptionist_finish_call((r->>'call_id')::uuid, 10, 'no_answer', null, null, null, null, null, null, 0);
  r := pg_temp.start(n1, 'withheld', 'call-anon-000003');
  if r->>'reason' is distinct from 'caller_rate_limited' then raise exception 'hidden numbers must share one flood bucket: %', r; end if;
  if exists (select 1 from public.receptionist_calls where caller_digest like '%5558880002%' or caller_digest like '%+1555%') then raise exception 'the caller number must not be stored in the call row'; end if;

  -- ===== booking: no workspace means a lead with a note, never a made-up appointment =====
  update public.receptionist_global_settings set per_caller_hourly_limit = 50, max_concurrent_calls = 5;
  r := pg_temp.start(n1, '+15557771001', 'call-book-000001');
  r2 := public.nxq_receptionist_finish_call((r->>'call_id')::uuid, 90, 'booking_requested', 'Wants Tuesday', 'Jo', '+15557771001', 'Tuesday 3pm please', 'normal', now() + interval '3 days', 8);
  if r2->>'outcome' is distinct from 'lead_created' or r2->>'booking_request_id' is not null or not exists (select 1 from public.client_leads where id = (r2->>'lead_id')::uuid and metadata->>'booking_request_skipped' = 'no_single_workspace') then raise exception 'no workspace must downgrade to a lead with a note: %', r2; end if;

  -- with exactly one workspace a REQUEST (not a confirmation) is created, once
  select id into p1 from public.projects where client_id = c1 limit 1;
  if p1 is null then insert into public.projects(client_id, project_name) values (c1, 'Reception One site') returning id into p1; end if;
  insert into public.booking_workspaces(client_id, project_id) values (c1, p1) returning id into ws;
  r := pg_temp.start(n1, '+15557771002', 'call-book-000002');
  r2 := public.nxq_receptionist_finish_call((r->>'call_id')::uuid, 90, 'booking_requested', 'Wants Tuesday', 'Jo', '+15557771002', 'Tuesday 3pm please', 'normal', now() + interval '3 days', 8);
  if r2->>'outcome' is distinct from 'booking_requested' or r2->>'booking_request_id' is null then raise exception 'one workspace must give a booking request: %', r2; end if;
  if not exists (select 1 from public.booking_appointment_requests where id = (r2->>'booking_request_id')::uuid and status = 'requested' and workspace_id = ws and idempotency_key = 'receptionist-' || (r->>'call_id')) then raise exception 'booking request wrong'; end if;
  r := pg_temp.start(n1, '+15557771003', 'call-book-000003');
  r2 := public.nxq_receptionist_finish_call((r->>'call_id')::uuid, 90, 'booking_requested', null, 'Jo', null, 'in the past', 'normal', now() - interval '1 day', 8);
  if r2->>'outcome' is distinct from 'lead_created' or r2->>'booking_request_id' is not null then raise exception 'a time in the past must not create a booking: %', r2; end if;

  -- ===== stuck calls =====
  begin perform public.nxq_receptionist_expire_stuck(10); raise exception 'too-short stuck age accepted'; exception when others then if sqlerrm not like '%at least 31 minutes%' then raise; end if; end;
  r := pg_temp.start(n1, '+15557772001', 'call-stuck-00001'); call2 := (r->>'call_id')::uuid;
  r := public.nxq_receptionist_expire_stuck(45);
  if (r->>'count')::int <> 0 then raise exception 'a fresh call must not be expired: %', r; end if;
  update public.receptionist_calls set started_at = now() - interval '50 minutes' where id = call2;
  r := public.nxq_receptionist_expire_stuck(45);
  if (r->>'count')::int <> 1 or (r->'call_ids'->>0)::uuid <> call2 or (select status from public.receptionist_calls where id = call2) <> 'unknown_end' then raise exception 'stuck call not expired: %', r; end if;
  r := public.nxq_receptionist_finish_call(call2, 45, 'no_answer', null, null, null, null, null, null, 0);
  if not (r->>'ok')::boolean or (select status from public.receptionist_calls where id = call2) <> 'finished' then raise exception 'a late end event must still settle an expired call: %', r; end if;

  -- ===== owner permission is the master switch for the client =====
  perform pg_temp.as_user(ow); execute 'set local role authenticated';
  perform public.owner_set_receptionist_client(c1, false);
  reset role; perform pg_temp.as_service();
  if (select enabled from public.receptionist_settings where client_id = c1) then raise exception 'removing owner permission must also switch the client OFF'; end if;
  r := pg_temp.start(n1, '+15557773001', 'call-revoked-0001');
  if r->>'reason' is distinct from 'client_not_enabled' then raise exception 'a revoked client must be refused: %', r; end if;
  perform pg_temp.as_user(u1); execute 'set local role authenticated';
  r := public.client_update_my_receptionist(true);
  reset role; perform pg_temp.as_service();
  if r->>'reason' is distinct from 'owner_has_not_allowed_it' then raise exception 'a client switched itself back on without permission: %', r; end if;
  -- a client can always switch itself OFF
  perform pg_temp.as_user(ow); execute 'set local role authenticated'; perform public.owner_set_receptionist_client(c1, true, 100); reset role; perform pg_temp.as_service();
  perform pg_temp.as_user(u1); execute 'set local role authenticated';
  perform public.client_update_my_receptionist(true); r := public.client_update_my_receptionist(false);
  reset role; perform pg_temp.as_service();
  if (select enabled from public.receptionist_settings where client_id = c1) then raise exception 'a client could not switch itself off'; end if;
  -- global off wins over everything
  perform pg_temp.as_user(u1); execute 'set local role authenticated'; perform public.client_update_my_receptionist(true); reset role; perform pg_temp.as_service();
  update public.receptionist_global_settings set enabled = false;
  r := pg_temp.start(n1, '+15557774001', 'call-alloff-0001');
  if r->>'reason' is distinct from 'switched_off' then raise exception 'global off must beat an allowed, enabled client: %', r; end if;

  -- ===== a QA-only or archived client can never be answered, even with a number and settings forced in =====
  insert into public.receptionist_numbers(phone_e164, client_id) values ('+15550003333', cq);
  insert into public.receptionist_settings(client_id, owner_allowed, enabled, monthly_minute_cap) values (cq, true, true, 50);
  update public.receptionist_global_settings set enabled = true;
  r := pg_temp.start('+15550003333', '+15557775001', 'call-qa-000001');
  if r->>'reason' is distinct from 'client_not_allowed' then raise exception 'a QA-only client must never be answered: %', r; end if;
  update public.clients set status = 'archived' where id = c2;
  insert into public.receptionist_numbers(phone_e164, client_id) values (n2, c2);
  insert into public.receptionist_settings(client_id, owner_allowed, enabled, monthly_minute_cap) values (c2, true, true, 50);
  r := pg_temp.start(n2, '+15557775002', 'call-arch-00001');
  if r->>'reason' is distinct from 'client_not_allowed' then raise exception 'an archived client must never be answered: %', r; end if;

  -- ===== who can read what =====
  perform pg_temp.as_user(u1); execute 'set local role authenticated';
  select count(*) into n from public.receptionist_calls where client_id <> c1;
  r2 := public.client_my_receptionist_usage();
  reset role; perform pg_temp.as_service();
  if n <> 0 then raise exception 'a client saw another client''s calls'; end if;
  if not (r2->>'ok')::boolean or (r2->>'monthly_minute_cap')::int <> 100 or (r2->>'minutes_used')::int < 5 then raise exception 'client usage wrong: %', r2; end if;
  perform pg_temp.as_user(u2); execute 'set local role authenticated';
  select count(*) into n from public.receptionist_calls; reset role; perform pg_temp.as_service();
  if n <> 0 then raise exception 'a client with no calls saw % calls', n; end if;
  perform pg_temp.as_user(ow); execute 'set local role authenticated';
  select count(*) into n from public.receptionist_calls; reset role; perform pg_temp.as_service();
  if n < 5 then raise exception 'the owner must see all calls, saw %', n; end if;
  perform pg_temp.as_user(uq); execute 'set local role authenticated';
  select count(*) into n from public.receptionist_global_settings; reset role; perform pg_temp.as_service();
  if n <> 0 then raise exception 'a client read the owner-only global settings'; end if;
end $$;

select 'DRAFT_TEST_OK';
rollback;

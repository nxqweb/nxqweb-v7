-- Regression test for migration 335 (promoted from draft 53; domains connect without an approval, the owner can stop one, live domains are checked daily). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
begin;
select set_config('request.jwt.claim.role', 'service_role', true);
insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
 ('eeeeeeee-0000-0000-0000-0000000053a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','domain-one@synthetic.invalid','',now(),'{}','{"business_name":"Domain One","product_family_slug":"business"}'),
 ('eeeeeeee-0000-0000-0000-0000000053a9','00000000-0000-0000-0000-000000000000','authenticated','authenticated','domain-owner@synthetic.invalid','',now(),'{}','{}'),
 ('eeeeeeee-0000-0000-0000-0000000053a2','00000000-0000-0000-0000-000000000000','authenticated','authenticated','domain-two@synthetic.invalid','',now(),'{}','{"business_name":"Domain Two","product_family_slug":"business"}');
update public.clients set status = 'approved' where auth_user_id in ('eeeeeeee-0000-0000-0000-0000000053a1','eeeeeeee-0000-0000-0000-0000000053a2');

do $$
declare
  c1 uuid := (select id from public.clients where auth_user_id = 'eeeeeeee-0000-0000-0000-0000000053a1');
  c2 uuid := (select id from public.clients where auth_user_id = 'eeeeeeee-0000-0000-0000-0000000053a2');
  live uuid; early uuid; stopped uuid; fresh uuid; orphan uuid; r record;
begin
  insert into public.projects(client_id, project_name) values (c1, 'Domain test site');
  delete from public.projects where client_id = c2;
  delete from public.owner_approval_requests where client_id in (c1, c2);
  insert into public.owner_approval_requests(client_id, title, summary, request_type, status) values (c1, 'Setup', 'Setup', 'website_setup_review', 'accepted');
  insert into public.client_domains(client_id, domain_name, ownership_confirmed, automation_state, next_check_at) values (c1, 'live.example', true, 'connected', now() - interval '1 minute') returning id into live;
  insert into public.client_domains(client_id, domain_name, ownership_confirmed, automation_state, next_check_at) values (c1, 'early.example', true, 'connected', now() + interval '5 hours') returning id into early;
  insert into public.client_domains(client_id, domain_name, ownership_confirmed, automation_state, automation_enabled, next_check_at) values (c1, 'stopped.example', true, 'stopped', false, now() - interval '1 minute') returning id into stopped;
  insert into public.client_domains(client_id, domain_name, ownership_confirmed, automation_state, next_check_at) values (c1, 'fresh.example', true, 'requested', now() - interval '1 minute') returning id into fresh;
  insert into public.client_domains(client_id, domain_name, ownership_confirmed, automation_state, next_check_at) values (c2, 'orphan.example', true, 'connected', now() - interval '1 minute') returning id into orphan;

  perform public.queue_due_domain_reconciliation();

  if (select count(*) from public.automation_jobs where job_type = 'domain_reconcile' and payload->>'domain_id' = live::text) <> 1 then raise exception 'a live domain that is due must be checked'; end if;
  select * into r from public.client_domains where id = live;
  if r.automation_state <> 'connected' or r.next_check_at < now() + interval '23 hours' then raise exception 'a live domain stays live and is checked daily, got % at %', r.automation_state, r.next_check_at; end if;
  if exists (select 1 from public.automation_jobs where job_type = 'domain_reconcile' and payload->>'domain_id' in (early::text, stopped::text, orphan::text)) then raise exception 'a domain that is not due, stopped or without a project must not be queued'; end if;
  select * into r from public.client_domains where id = orphan;
  if r.automation_state <> 'connected' then raise exception 'the queue itself must never take a live domain down'; end if;
  select * into r from public.client_domains where id = fresh;
  if r.automation_state <> 'queued' or r.next_check_at > now() + interval '16 minutes' then raise exception 'a new domain is still checked every 15 minutes'; end if;
  if has_function_privilege('anon', 'public.queue_due_domain_reconciliation()', 'execute') or has_function_privilege('authenticated', 'public.queue_due_domain_reconciliation()', 'execute') then raise exception 'the queue is for the server only'; end if;
end $$;
create or replace function pg_temp.as_user(uid uuid) returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claim.sub', uid::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', uid::text, 'role', 'authenticated')::text, true);
end $f$;
insert into public.owner_users(auth_user_id) values ('eeeeeeee-0000-0000-0000-0000000053a9') on conflict do nothing;

do $$
declare
  client_user uuid := 'eeeeeeee-0000-0000-0000-0000000053a1';
  owner_user uuid := 'eeeeeeee-0000-0000-0000-0000000053a9';
  c1 uuid := (select id from public.clients where auth_user_id = client_user);
  d uuid; r jsonb; row_now record; refused boolean := false;
begin
  perform pg_temp.as_user(client_user);
  r := public.submit_domain_connection_request('https://www.New-Shop.example/', 'GoDaddy', null, null, true);
  d := (r->>'domain_id')::uuid;
  select * into row_now from public.client_domains where id = d;
  if row_now.domain_name <> 'new-shop.example' or row_now.status <> 'waiting_dns' or not row_now.automation_enabled or row_now.next_check_at > now() then raise exception 'a new domain must be ready to connect, got %', row_to_json(row_now); end if;
  if exists (select 1 from public.owner_approval_requests where client_id = c1 and request_type = 'domain_connection_review') then raise exception 'no approval card for a domain'; end if;
  begin perform public.submit_domain_connection_request('other.example', null, null, null, false); exception when others then refused := sqlerrm like '%own or control%'; end;
  if not refused then raise exception 'the client must still confirm the domain is theirs'; end if;

  refused := false;
  begin perform public.owner_set_client_domain_stopped(d, true, 'Not theirs'); exception when others then refused := sqlerrm like '%owner access required%'; end;
  if not refused then raise exception 'a client must not stop or allow a domain'; end if;

  update public.client_domains set automation_state = 'connected', status = 'connected', next_check_at = now() + interval '1 day' where id = d;
  perform pg_temp.as_user(owner_user);
  r := public.owner_set_client_domain_stopped(d, true, 'Not theirs');
  select * into row_now from public.client_domains where id = d;
  if not (r->>'changed')::boolean or row_now.status <> 'failed' or row_now.automation_state <> 'stopping' or row_now.next_check_at > now() then raise exception 'a stopped domain must go to the worker right away'; end if;
  if (public.owner_set_client_domain_stopped(d, true, 'Again')->>'changed')::boolean then raise exception 'stopping twice changes nothing'; end if;
  perform set_config('request.jwt.claim.role', 'service_role', true);
  perform public.queue_due_domain_reconciliation();
  if not exists (select 1 from public.automation_jobs where job_type = 'domain_reconcile' and payload->>'domain_id' = d::text) then raise exception 'the worker must be asked to take a stopped domain down'; end if;
  update public.client_domains set automation_state = 'stopped', automation_enabled = false where id = d;
  perform pg_temp.as_user(owner_user);
  perform public.owner_set_client_domain_stopped(d, false, 'It is theirs after all');
  select * into row_now from public.client_domains where id = d;
  if row_now.status <> 'waiting_dns' or not row_now.automation_enabled or row_now.automation_state <> 'requested' then raise exception 'an allowed domain must start again'; end if;

  if position($q$domain_row.ssl_status in ('active','ready')$q$ in pg_get_functiondef('public.current_client_launch_journey()'::regprocedure)) = 0 then raise exception 'the domain step can never turn complete'; end if;
  if has_function_privilege('anon', 'public.owner_set_client_domain_stopped(uuid,boolean,text)', 'execute') then raise exception 'visitors must not reach the stop button'; end if;
end $$;
rollback;
select 'DRAFT_TEST_OK';

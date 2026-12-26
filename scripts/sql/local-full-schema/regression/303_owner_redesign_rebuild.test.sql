-- Sidecar test for draft 16 (owner approves a blocked redesign request so a rebuild starts). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
-- Comparisons on possibly-NULL values use "is distinct from" so a missing answer fails the test instead of silently passing.
begin;
select set_config('request.jwt.claim.role', 'service_role', true);

insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
 ('ffffffff-0000-0000-0000-0000000016a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','rb-one@synthetic.invalid','',now(),'{}','{"business_name":"Rebuild One Co","product_family_slug":"business","product_tier_key":"starter"}'),
 ('ffffffff-0000-0000-0000-0000000016a2','00000000-0000-0000-0000-000000000000','authenticated','authenticated','rb-two@synthetic.invalid','',now(),'{}','{"business_name":"Rebuild Two Co","product_family_slug":"business","product_tier_key":"starter"}'),
 ('ffffffff-0000-0000-0000-0000000016a9','00000000-0000-0000-0000-000000000000','authenticated','authenticated','rb-owner@synthetic.invalid','',now(),'{}','{}');
insert into public.owner_users(auth_user_id) values ('ffffffff-0000-0000-0000-0000000016a9');

create or replace function pg_temp.as_user(uid uuid) returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claim.sub', coalesce(uid::text, ''), true);
  perform set_config('request.jwt.claim.role', case when uid is null then 'anon' else 'authenticated' end, true);
  perform set_config('request.jwt.claims', json_build_object('sub', coalesce(uid::text, ''), 'role', case when uid is null then 'anon' else 'authenticated' end)::text, true);
end $f$;
create or replace function pg_temp.refused_as(uid uuid, stmt text, expected text) returns boolean language plpgsql as $f$
begin
  perform pg_temp.as_user(uid);
  execute 'set local role authenticated';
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
  u1 uuid := 'ffffffff-0000-0000-0000-0000000016a1';
  u2 uuid := 'ffffffff-0000-0000-0000-0000000016a2';
  ow uuid := 'ffffffff-0000-0000-0000-0000000016a9';
  c1 uuid; c2 uuid; p1 uuid; p2 uuid; r_ok uuid; r_content uuid; r_sub uuid; r_lead uuid; res jsonb; lst jsonb; n integer; before_audit integer; created integer;
begin
  select id into c1 from public.clients where auth_user_id = u1;
  select id into c2 from public.clients where auth_user_id = u2;
  if c1 is null or c2 is null then raise exception 'client fixtures missing (test would be vacuous)'; end if;
  insert into public.projects(client_id, project_name, build_plan) values (c1, 'Rebuild One site', '{"version":"v1"}'::jsonb) returning id into p1;
  insert into public.projects(client_id, project_name, build_plan) values (c2, 'Rebuild Two site', '{"version":"v1"}'::jsonb) returning id into p2;
  update public.clients set status = 'approved' where id = c1;   -- client two stays a lead (not eligible)
  insert into public.website_change_requests(client_id, project_id, request_type, title, description, status, last_error) values
    (c1, p1, 'design', 'Redesign my website', 'Please refresh the look.', 'blocked', 'Sent to owner review.') returning id into r_ok;
  insert into public.website_change_requests(client_id, project_id, request_type, title, description, status) values
    (c1, p1, 'content', 'Change my about text', 'New about text.', 'blocked') returning id into r_content;
  insert into public.website_change_requests(client_id, project_id, request_type, title, description, status) values
    (c1, p1, 'design', 'Still being sorted', 'Not blocked yet.', 'submitted') returning id into r_sub;
  insert into public.website_change_requests(client_id, project_id, request_type, title, description, status) values
    (c2, p2, 'design', 'Lead redesign', 'Client is not approved.', 'blocked') returning id into r_lead;

  -- who may call
  if not pg_temp.refused_as(u1, 'select public.owner_list_blocked_redesign_requests()', 'owner access required') then raise exception 'a client could list blocked requests'; end if;
  if not pg_temp.refused_as(u1, format('select public.owner_approve_redesign_rebuild(%L)', r_ok), 'owner access required') then raise exception 'a client could approve a rebuild'; end if;
  if not pg_temp.refused_as(null, 'select public.owner_list_blocked_redesign_requests()', 'permission denied') and not pg_temp.refused_as(null, 'select public.owner_list_blocked_redesign_requests()', 'owner access required') then raise exception 'anon could call the list'; end if;

  -- the owner list shows blocked DESIGN requests only, with the business name and the readiness flag
  perform pg_temp.as_user(ow); set local role authenticated;
  lst := public.owner_list_blocked_redesign_requests();
  reset role;
  select count(*) into n from jsonb_array_elements(lst) e where e ->> 'id' in (r_ok::text, r_lead::text);
  if n <> 2 then raise exception 'the list should show the two blocked design requests, saw %', n; end if;
  if exists (select 1 from jsonb_array_elements(lst) e where e ->> 'id' in (r_content::text, r_sub::text)) then raise exception 'the list shows a request that is not a blocked design request'; end if;
  if (select e ->> 'business_name' from jsonb_array_elements(lst) e where e ->> 'id' = r_ok::text) is distinct from 'Rebuild One Co' then raise exception 'business name missing from the list'; end if;
  if (select (e ->> 'client_ready')::boolean from jsonb_array_elements(lst) e where e ->> 'id' = r_ok::text) is distinct from true then raise exception 'approved client should be ready'; end if;
  if (select (e ->> 'client_ready')::boolean from jsonb_array_elements(lst) e where e ->> 'id' = r_lead::text) is distinct from false then raise exception 'a lead client must not be shown as ready'; end if;

  -- refusals for the owner
  if not pg_temp.refused_as(ow, format('select public.owner_approve_redesign_rebuild(%L)', r_content), 'Only a design request') then raise exception 'a non-design request was approved'; end if;
  if not pg_temp.refused_as(ow, format('select public.owner_approve_redesign_rebuild(%L)', r_sub), 'Only a blocked request') then raise exception 'a request that is not blocked was approved'; end if;
  if not pg_temp.refused_as(ow, format('select public.owner_approve_redesign_rebuild(%L)', r_lead), 'lifecycle does not allow') then raise exception 'a lead client was approved for a rebuild'; end if;
  if not pg_temp.refused_as(ow, format('select public.owner_approve_redesign_rebuild(%L)', gen_random_uuid()), 'was not found') then raise exception 'an unknown request was accepted'; end if;
  if not pg_temp.refused_as(ow, format('select public.owner_approve_redesign_rebuild(%L, %L)', r_ok, repeat('x', 1001)), 'too long') then raise exception 'a huge note was accepted'; end if;
  if (select status from public.website_change_requests where id = r_ok) <> 'blocked' then raise exception 'a refused call changed the request'; end if;

  -- the owner approves
  select count(*) into before_audit from public.automation_audit_log where event_type = 'owner_approved_redesign_rebuild';
  perform pg_temp.as_user(ow); set local role authenticated;
  res := public.owner_approve_redesign_rebuild(r_ok, 'proof run');
  reset role;
  if res ->> 'status' is distinct from 'queued' then raise exception 'status after approval: %', res ->> 'status'; end if;
  if (select (automation_plan ->> 'owner_approved_rebuild')::boolean from public.website_change_requests where id = r_ok) is distinct from true then raise exception 'owner marker missing'; end if;
  if (select (automation_plan ->> 'atomic_change_applied')::boolean from public.website_change_requests where id = r_ok) is distinct from true then raise exception 'bootstrap marker missing'; end if;
  if (select last_error from public.website_change_requests where id = r_ok) is not null then raise exception 'the old error text was kept'; end if;
  if (select count(*) from public.automation_audit_log where event_type = 'owner_approved_redesign_rebuild') <> before_audit + 1 then raise exception 'audit row missing'; end if;
  -- approving again changes nothing and writes nothing more
  perform pg_temp.as_user(ow); set local role authenticated;
  res := public.owner_approve_redesign_rebuild(r_ok, 'again');
  reset role;
  if (select count(*) from public.automation_audit_log where event_type = 'owner_approved_redesign_rebuild') <> before_audit + 1 then raise exception 'second approval wrote another audit row'; end if;
  if (select automation_plan ->> 'owner_note' from public.website_change_requests where id = r_ok) is distinct from 'proof run' then raise exception 'second approval overwrote the note'; end if;
  -- it no longer shows in the blocked list
  perform pg_temp.as_user(ow); set local role authenticated;
  lst := public.owner_list_blocked_redesign_requests();
  reset role;
  if exists (select 1 from jsonb_array_elements(lst) e where e ->> 'id' = r_ok::text) then raise exception 'an approved request is still listed as blocked'; end if;

  -- the REAL proof: the existing scheduled bootstrap now starts a rebuild run for it
  insert into public.owner_approval_requests(client_id, request_type, title, summary, status) values (c1, 'website_setup_review', 'Setup review', 'Fixture approval.', 'accepted');
  insert into public.website_automation_runs(client_id, project_id, status, source_branch, base_branch, current_step, build_plan_version, started_at)
    values (c1, p1, 'published', 'nxq/fixture-build', 'main', 'owner_publication_gate', 'v1', now());
  select (public.bootstrap_ready_website_automation() ->> 'created_runs')::integer into created;
  if coalesce(created, 0) < 1 then raise exception 'the bootstrap did not start a run for the approved request (got %)', created; end if;
  if nullif((select automation_plan ->> 'website_automation_run_id' from public.website_change_requests where id = r_ok), '') is null then raise exception 'the approved request was not tied to a new run'; end if;
  if not exists (select 1 from public.website_automation_runs w where w.project_id = p1 and w.status = 'queued') then raise exception 'no queued run exists for the project'; end if;
end $$;

select 'DRAFT_TEST_OK';
rollback;

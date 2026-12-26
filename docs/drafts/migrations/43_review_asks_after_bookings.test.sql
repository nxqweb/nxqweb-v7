-- Sidecar test for draft 43 (who to ask for a review after a booking). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
begin;
select set_config('request.jwt.claim.role', 'service_role', true);

insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
 ('eeeeeeee-0000-0000-0000-0000000043a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','ask-one@synthetic.invalid','',now(),'{}','{"business_name":"Ask Shop One","product_family_slug":"business"}'),
 ('eeeeeeee-0000-0000-0000-0000000043a2','00000000-0000-0000-0000-000000000000','authenticated','authenticated','ask-two@synthetic.invalid','',now(),'{}','{"business_name":"Ask Shop Two","product_family_slug":"business"}'),
 ('eeeeeeee-0000-0000-0000-0000000043a3','00000000-0000-0000-0000-000000000000','authenticated','authenticated','ask-three@synthetic.invalid','',now(),'{}','{"business_name":"No Booking Shop","product_family_slug":"business"}');
insert into public.projects(client_id, project_name) select c.id, 'Ask test site' from public.clients c where c.auth_user_id::text like 'eeeeeeee-0000-0000-0000-0000000043a%';
update public.clients set status = 'approved' where auth_user_id::text like 'eeeeeeee-0000-0000-0000-0000000043a%';
insert into public.client_products (client_id, product_family_slug, tier_key, status, source)
select c.id, 'booking', 'starter', 'active', 'owner' from public.clients c where c.auth_user_id in ('eeeeeeee-0000-0000-0000-0000000043a1','eeeeeeee-0000-0000-0000-0000000043a2')
on conflict (client_id, product_family_slug) do nothing;
insert into public.booking_workspaces(client_id, project_id, status, public_slug, public_enabled)
select c.id, p.id, 'ready', case c.auth_user_id when 'eeeeeeee-0000-0000-0000-0000000043a1' then 'ask-shop-one' else 'ask-shop-two' end, true
from public.clients c join public.projects p on p.client_id = c.id where c.auth_user_id in ('eeeeeeee-0000-0000-0000-0000000043a1','eeeeeeee-0000-0000-0000-0000000043a2');

create temp sequence pg_temp.seq43;
create or replace function pg_temp.as_user(uid uuid) returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claim.sub', coalesce(uid::text, ''), true);
  perform set_config('request.jwt.claim.role', case when uid is null then 'anon' else 'authenticated' end, true);
  perform set_config('request.jwt.claims', json_build_object('sub', coalesce(uid::text, ''), 'role', case when uid is null then 'anon' else 'authenticated' end)::text, true);
end $f$;
create or replace function pg_temp.fails(sql text, expected text) returns boolean language plpgsql as $f$
begin
  execute sql;
  return false;
exception when others then
  return sqlerrm like '%' || expected || '%';
end $f$;
-- A finished (or future) appointment with its request, written directly because the public form only takes future times.
create or replace function pg_temp.visit(slug text, who text, mail text, tel text, ended interval) returns uuid language plpgsql as $f$
declare ws public.booking_workspaces%rowtype; req uuid; appt uuid; n bigint := nextval('pg_temp.seq43'); fin timestamptz := now() - ended - n * interval '1 minute';
begin
  select * into ws from public.booking_workspaces where public_slug = slug;
  insert into public.booking_appointment_requests(workspace_id, client_id, project_id, idempotency_key, status, requested_start_at, requested_end_at, timezone, contact_name, contact_email, contact_phone)
  values (ws.id, ws.client_id, ws.project_id, 'ask-visit-' || n, 'requested', fin - interval '30 minutes', fin, ws.timezone, who, mail, tel) returning id into req;
  insert into public.booking_confirmed_appointments(workspace_id, client_id, project_id, request_id, resource_id, starts_at, ends_at, blocked_during)
  values (ws.id, ws.client_id, ws.project_id, req, gen_random_uuid(), fin - interval '30 minutes', fin, tstzrange(fin - interval '30 minutes', fin)) returning id into appt;
  return appt;
end $f$;
create or replace function pg_temp.names() returns text language sql as $f$
  select coalesce(string_agg(p->>'name', ',' order by p->>'name'), '') from jsonb_array_elements(public.list_my_review_asks()->'people') p
$f$;

do $$
declare
  o1 uuid := 'eeeeeeee-0000-0000-0000-0000000043a1';
  o2 uuid := 'eeeeeeee-0000-0000-0000-0000000043a2';
  o3 uuid := 'eeeeeeee-0000-0000-0000-0000000043a3';
  ann uuid; bob uuid; cat uuid; dan uuid; eve uuid; other uuid; ann_again uuid; res jsonb;
begin
  -- access
  if has_function_privilege('anon', 'public.list_my_review_asks()', 'execute') or has_function_privilege('anon', 'public.mark_my_review_ask(uuid,text,text,text)', 'execute') then raise exception 'visitors must not call these'; end if;
  if has_function_privilege('authenticated', 'public.nxq_review_contact_keys(uuid,text,text)', 'execute') then raise exception 'the fingerprint helper must stay internal'; end if;
  if has_table_privilege('authenticated', 'public.client_review_asks', 'select') or has_table_privilege('authenticated', 'public.client_review_asks', 'insert') or has_table_privilege('anon', 'public.client_review_asks', 'select') then raise exception 'the table must have no direct grants'; end if;
  if not (select relrowsecurity from pg_class where oid = 'public.client_review_asks'::regclass) then raise exception 'row level security must be on'; end if;

  ann := pg_temp.visit('ask-shop-one', 'Ann', 'ann.lee+book@gmail.com', '(555) 010-1111', '1 day');
  bob := pg_temp.visit('ask-shop-one', 'Bob', null, '+1 555 010 2222', '2 days');
  cat := pg_temp.visit('ask-shop-one', 'Cat', 'cat@synthetic.invalid', null, '3 days');
  dan := pg_temp.visit('ask-shop-one', 'Dan', 'dan@synthetic.invalid', null, '40 days');
  eve := pg_temp.visit('ask-shop-one', 'Eve', 'eve@synthetic.invalid', null, '-2 days');
  other := pg_temp.visit('ask-shop-two', 'Zed', 'zed@synthetic.invalid', null, '1 day');

  perform pg_temp.as_user(null);
  if not pg_temp.fails('select public.list_my_review_asks()', 'Client workspace not found') then raise exception 'signed-out read must be refused'; end if;
  perform pg_temp.as_user(o3);
  if public.list_my_review_asks() is distinct from '{"available": false}'::jsonb then raise exception 'a client without booking must be told so'; end if;

  -- the list: everybody whose visit ended in the last 30 days; not older, not future, not another business
  perform pg_temp.as_user(o1);
  if pg_temp.names() is distinct from 'Ann,Bob,Cat' then raise exception 'wrong list: %', pg_temp.names(); end if;
  if public.list_my_review_asks()->>'review_url' is not null then raise exception 'no review link was saved yet'; end if;
  perform public.save_my_review_settings('https://g.page/r/abc/review', 'Ask Shop One');
  if public.list_my_review_asks()->>'review_url' is distinct from 'https://g.page/r/abc/review' then raise exception 'the saved link must come along'; end if;

  -- marking
  if not pg_temp.fails(format('select public.mark_my_review_ask(%L, ''asked'')', ann), 'Say how you asked') then raise exception 'asked needs a channel'; end if;
  if not pg_temp.fails(format('select public.mark_my_review_ask(%L, ''left_out'')', ann), 'needs a reason') then raise exception 'left out needs a reason'; end if;
  if not pg_temp.fails(format('select public.mark_my_review_ask(%L, ''left_out'', null, ''unhappy'')', ann), 'needs a reason') then raise exception 'an unhappy customer is not a reason to be left out'; end if;
  if not pg_temp.fails(format('select public.mark_my_review_ask(%L, ''asked'', ''email'')', other), 'not found') then raise exception 'another business visit must not be markable'; end if;
  if not pg_temp.fails(format('select public.mark_my_review_ask(%L, ''asked'', ''email'')', eve), 'not found') then raise exception 'a visit that has not happened must not be markable'; end if;
  res := public.mark_my_review_ask(ann, 'asked', 'text');
  if pg_temp.names() is distinct from 'Bob,Cat' or (res->>'asked_last_30_days')::integer is distinct from 1 then raise exception 'marking failed: %', res; end if;
  if res->'recent'->0->>'name' is distinct from 'Ann' then raise exception 'the recent list must name the person while the request exists'; end if;

  -- the same person again: same mailbox written differently, or same phone written differently, is not asked twice in 180 days
  ann_again := pg_temp.visit('ask-shop-one', 'Ann Lee', 'annlee@gmail.com', null, '5 hours');
  if pg_temp.names() is distinct from 'Bob,Cat' then raise exception 'the same mailbox was listed again'; end if;
  perform pg_temp.visit('ask-shop-one', 'Ann Phone', null, '1-555-010-1111', '6 hours');
  if pg_temp.names() is distinct from 'Bob,Cat' then raise exception 'the same phone was listed again'; end if;
  update public.client_review_asks set marked_at = now() - interval '181 days' where appointment_id = ann;
  if pg_temp.names() not like '%Ann Lee%' then raise exception 'after 180 days the person may be asked again'; end if;
  update public.client_review_asks set marked_at = now() where appointment_id = ann;

  -- two visits by one person show once
  perform pg_temp.visit('ask-shop-one', 'Cat Again', 'cat@synthetic.invalid', null, '4 hours');
  if (select count(*) from jsonb_array_elements(public.list_my_review_asks()->'people') p where p->>'email' = 'cat@synthetic.invalid') <> 1 then raise exception 'one person must show once'; end if;

  -- do not contact is forever, even after the request is erased
  perform public.mark_my_review_ask(cat, 'left_out', null, 'do_not_contact');
  update public.client_review_asks set marked_at = now() - interval '3 years' where appointment_id = cat;
  perform public.delete_my_booking_request((select request_id from public.booking_confirmed_appointments where id = cat));
  perform pg_temp.visit('ask-shop-one', 'Cat Later', 'CAT@synthetic.invalid', null, '3 hours');
  if (select count(*) from jsonb_array_elements(public.list_my_review_asks()->'people') p where p->>'name' like 'Cat%') <> 0 then raise exception 'a person who asked not to be contacted was listed'; end if;

  -- a no-show only covers that visit
  perform public.mark_my_review_ask(bob, 'left_out', null, 'no_show');
  perform pg_temp.visit('ask-shop-one', 'Bob Came', null, '5550102222', '2 hours');
  if pg_temp.names() not like '%Bob Came%' then raise exception 'a later real visit must be listed'; end if;

  -- undo
  perform public.mark_my_review_ask(bob);
  if not pg_temp.fails(format('select public.mark_my_review_ask(%L)', bob), 'not found') then raise exception 'undo twice must say not found'; end if;

  -- nothing readable is stored
  if exists (select 1 from public.client_review_asks k where k::text ~* 'synthetic|gmail|0101111|ann') then raise exception 'contact details were copied'; end if;

  -- the other business is untouched and has its own fingerprints
  perform pg_temp.as_user(o2);
  if pg_temp.names() is distinct from 'Zed' then raise exception 'client two sees the wrong people'; end if;
  if public.nxq_review_contact_keys(gen_random_uuid(), 'a@b.co', null) = public.nxq_review_contact_keys(gen_random_uuid(), 'a@b.co', null) then raise exception 'fingerprints must differ per business'; end if;
end $$;

select 'DRAFT_TEST_OK';
rollback;

-- Sidecar test for draft 36 (per-visitor limit on public form inserts). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
begin;
select set_config('request.jwt.claim.role', 'service_role', true);

insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
 ('ffffffff-0000-0000-0000-0000000036a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','vis-one@synthetic.invalid','',now(),'{}','{"business_name":"Visitor Limit One","product_family_slug":"business"}'),
 ('ffffffff-0000-0000-0000-0000000036a2','00000000-0000-0000-0000-000000000000','authenticated','authenticated','vis-two@synthetic.invalid','',now(),'{}','{"business_name":"Visitor Limit Two","product_family_slug":"business"}');
insert into public.projects(client_id, project_name) select c.id, 'Visitor test site' from public.clients c where c.auth_user_id in ('ffffffff-0000-0000-0000-0000000036a1','ffffffff-0000-0000-0000-0000000036a2');
update public.clients set status = 'approved' where auth_user_id in ('ffffffff-0000-0000-0000-0000000036a1','ffffffff-0000-0000-0000-0000000036a2');
insert into public.client_products (client_id, product_family_slug, tier_key, status, source)
select c.id, 'booking', 'starter', 'active', 'owner' from public.clients c where c.auth_user_id in ('ffffffff-0000-0000-0000-0000000036a1','ffffffff-0000-0000-0000-0000000036a2')
on conflict (client_id, product_family_slug) do nothing;
insert into public.booking_workspaces(client_id, project_id, status, public_slug, public_enabled)
select c.id, p.id, 'ready', case c.auth_user_id when 'ffffffff-0000-0000-0000-0000000036a1' then 'vis-limit-one' else 'vis-limit-two' end, true
from public.clients c join public.projects p on p.client_id = c.id where c.auth_user_id in ('ffffffff-0000-0000-0000-0000000036a1','ffffffff-0000-0000-0000-0000000036a2');

create temp sequence pg_temp.seq36;
create or replace function pg_temp.as_visitor(headers jsonb) returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claim.role', 'anon', true);
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  perform set_config('request.headers', coalesce(headers::text, ''), true);
end $f$;
create or replace function pg_temp.as_client(uid uuid, headers jsonb) returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claim.sub', uid::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', uid::text, 'role', 'authenticated')::text, true);
  perform set_config('request.headers', coalesce(headers::text, ''), true);
end $f$;
-- one request at the next free 5-minute mark, with a fresh email each time so the per-email limit never decides the result
create or replace function pg_temp.req(slug text) returns text language plpgsql as $f$
declare n bigint := nextval('pg_temp.seq36'); d date := (now() at time zone 'America/Los_Angeles')::date + 10;
begin
  perform public.submit_public_booking_request(slug, 'cut', ((d + time '09:00') + make_interval(mins => 5 * (n::integer % 50))) at time zone 'America/Los_Angeles',
    'Pat Visitor', 'visitor36-' || n || '@synthetic.invalid', null, null, 'k36-' || md5(n::text || random()::text), null);
  return 'ok';
exception when others then
  return sqlerrm;
end $f$;

do $$
declare
  w1 uuid; w2 uuid; c1 uuid; p1 uuid; c2 uuid; p2 uuid; r text; i integer;
  ip_a jsonb := '{"cf-connecting-ip":"203.0.113.5"}';
begin
  select id, client_id, project_id into w1, c1, p1 from public.booking_workspaces where public_slug = 'vis-limit-one';
  select id, client_id, project_id into w2, c2, p2 from public.booking_workspaces where public_slug = 'vis-limit-two';
  update public.booking_workspaces set timezone = 'America/Los_Angeles', maximum_advance_days = 730, minimum_lead_minutes = 0, parallel_slots = 200 where id in (w1, w2);
  insert into public.booking_service_definitions(workspace_id, client_id, project_id, service_key, name, duration_minutes) values (w1, c1, p1, 'cut', 'Haircut', 30), (w2, c2, p2, 'cut', 'Haircut', 30);
  insert into public.booking_availability_rules(workspace_id, client_id, project_id, weekday, start_local, end_local) select w1, c1, p1, x, time '08:00', time '18:00' from generate_series(0, 6) x;
  insert into public.booking_availability_rules(workspace_id, client_id, project_id, weekday, start_local, end_local) select w2, c2, p2, x, time '08:00', time '18:00' from generate_series(0, 6) x;

  -- privileges: the helpers are internal
  if has_function_privilege('anon', 'public.nxq_public_visitor_key()', 'execute') or has_function_privilege('authenticated', 'public.nxq_public_visitor_key()', 'execute') then raise exception 'draft 36: the visitor key helper must not be callable from the API'; end if;

  -- 1. one visitor: six requests to one business pass, the seventh is stopped with a plain message
  perform pg_temp.as_visitor(ip_a);
  for i in 1..6 loop r := pg_temp.req('vis-limit-one'); if r <> 'ok' then raise exception 'draft 36: request % of 6 should pass, got %', i, r; end if; end loop;
  r := pg_temp.req('vis-limit-one');
  if r not like '%a lot of booking requests from your connection in the last hour%' then raise exception 'draft 36: the 7th request should be stopped, got %', r; end if;

  -- 2. the same visitor can still book at another business, and another visitor can still book at the first one
  r := pg_temp.req('vis-limit-two'); if r <> 'ok' then raise exception 'draft 36: another business must not be affected, got %', r; end if;
  perform pg_temp.as_visitor('{"cf-connecting-ip":"198.51.100.7"}');
  r := pg_temp.req('vis-limit-one'); if r <> 'ok' then raise exception 'draft 36: another visitor must not be affected, got %', r; end if;

  -- 3. x-forwarded-for is never trusted: it can be typed by the caller, so it neither counts nor escapes anything
  perform pg_temp.as_visitor('{"x-forwarded-for":"203.0.113.5"}');
  r := pg_temp.req('vis-limit-one'); if r <> 'ok' then raise exception 'draft 36: x-forwarded-for alone must not identify a visitor, got %', r; end if;
  perform pg_temp.as_visitor('{"cf-connecting-ip":"203.0.113.5","x-forwarded-for":"10.9.9.9"}');
  r := pg_temp.req('vis-limit-one');
  if r not like '%from your connection in the last hour%' then raise exception 'draft 36: a typed x-forwarded-for escaped the limit, got %', r; end if;

  -- 4. junk addresses and no headers: no per-visitor limit (the older per-business and per-email limits still apply)
  perform pg_temp.as_visitor('{"cf-connecting-ip":"<script>"}');
  r := pg_temp.req('vis-limit-one'); if r <> 'ok' then raise exception 'draft 36: a junk address must be ignored, got %', r; end if;
  perform pg_temp.as_visitor(null);
  r := pg_temp.req('vis-limit-one'); if r <> 'ok' then raise exception 'draft 36: no headers must mean no visitor limit, got %', r; end if;

  -- 5. the business itself is never limited (signed in as the client, same address as the stopped visitor)
  perform pg_temp.as_client('ffffffff-0000-0000-0000-0000000036a1', ip_a);
  r := pg_temp.req('vis-limit-one'); if r <> 'ok' then raise exception 'draft 36: the business itself must not be limited, got %', r; end if;

  -- 6. no address is stored, only the salted hash; a stopped attempt is not counted (it rolls back with the refused insert)
  if exists (select 1 from public.nxq_ingress_capacity_windows where identity_hash like '%203.0.113%' or identity_hash like '%198.51%' or scope_key like '%203.0%') then raise exception 'draft 36: a raw address was stored'; end if;
  if not exists (select 1 from public.nxq_ingress_capacity_windows where scope_key = 'public-visitor:' || c1 and operation_key = 'booking requests:hour' and used_units = 6 and length(identity_hash) = 64) then raise exception 'draft 36: the hourly counter was not kept as expected'; end if;
end $$;

select 'DRAFT_TEST_OK';
rollback;

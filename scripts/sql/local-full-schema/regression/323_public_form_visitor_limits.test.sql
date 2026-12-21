-- Regression test for migration 323 (promoted from draft 36; per-visitor limit on public form inserts). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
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
create or replace function pg_temp.as_server() returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claim.role', 'service_role', true);
  perform set_config('request.headers', '', true);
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
  j jsonb; pass text;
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
  if has_function_privilege('anon', 'public.nxq_visitor_key(text)', 'execute') or has_function_privilege('authenticated', 'public.nxq_visitor_key(text)', 'execute')
    or has_function_privilege('anon', 'public.nxq_shield_form_check(text,text,text,text)', 'execute') or has_function_privilege('authenticated', 'public.nxq_shield_form_check(text,text,text,text)', 'execute')
    or has_table_privilege('anon', 'public.nxq_shield_activity', 'select') or has_table_privilege('authenticated', 'public.nxq_shield_activity', 'select')
    or has_table_privilege('authenticated', 'public.nxq_shield_config', 'select') or has_table_privilege('authenticated', 'public.nxq_form_passes', 'select') then
    raise exception 'migration 323: the helpers and tables must not be reachable from the API'; end if;

  -- 1. one visitor: six requests to one business pass, the seventh is stopped with a plain message
  perform pg_temp.as_visitor(ip_a);
  for i in 1..6 loop r := pg_temp.req('vis-limit-one'); if r <> 'ok' then raise exception 'migration 323: request % of 6 should pass, got %', i, r; end if; end loop;
  r := pg_temp.req('vis-limit-one');
  if r not like '%a lot of booking requests from your connection in the last hour%' then raise exception 'migration 323: the 7th request should be stopped, got %', r; end if;

  -- 2. the same visitor can still book at another business, and another visitor can still book at the first one
  r := pg_temp.req('vis-limit-two'); if r <> 'ok' then raise exception 'migration 323: another business must not be affected, got %', r; end if;
  perform pg_temp.as_visitor('{"cf-connecting-ip":"198.51.100.7"}');
  r := pg_temp.req('vis-limit-one'); if r <> 'ok' then raise exception 'migration 323: another visitor must not be affected, got %', r; end if;

  -- 3. x-forwarded-for is never trusted: it can be typed by the caller, so it neither counts nor escapes anything
  perform pg_temp.as_visitor('{"x-forwarded-for":"203.0.113.5"}');
  r := pg_temp.req('vis-limit-one'); if r <> 'ok' then raise exception 'migration 323: x-forwarded-for alone must not identify a visitor, got %', r; end if;
  perform pg_temp.as_visitor('{"cf-connecting-ip":"203.0.113.5","x-forwarded-for":"10.9.9.9"}');
  r := pg_temp.req('vis-limit-one');
  if r not like '%from your connection in the last hour%' then raise exception 'migration 323: a typed x-forwarded-for escaped the limit, got %', r; end if;

  -- 4. junk addresses and no headers: no per-visitor limit (the older per-business and per-email limits still apply)
  perform pg_temp.as_visitor('{"cf-connecting-ip":"<script>"}');
  r := pg_temp.req('vis-limit-one'); if r <> 'ok' then raise exception 'migration 323: a junk address must be ignored, got %', r; end if;
  perform pg_temp.as_visitor(null);
  r := pg_temp.req('vis-limit-one'); if r <> 'ok' then raise exception 'migration 323: no headers must mean no visitor limit, got %', r; end if;

  -- 5. the business itself is never limited (signed in as the client, same address as the stopped visitor)
  perform pg_temp.as_client('ffffffff-0000-0000-0000-0000000036a1', ip_a);
  r := pg_temp.req('vis-limit-one'); if r <> 'ok' then raise exception 'migration 323: the business itself must not be limited, got %', r; end if;
  -- ...but having a business account is not a free pass to flood another business
  perform pg_temp.as_client('ffffffff-0000-0000-0000-0000000036a2', ip_a);
  r := pg_temp.req('vis-limit-one'); if r not like '%from your connection in the last hour%' then raise exception 'migration 323: another business account escaped the limit, got %', r; end if;

  -- 6. no address is stored, only the salted hash; a stopped attempt is not counted (it rolls back with the refused insert)
  if exists (select 1 from public.nxq_ingress_capacity_windows where identity_hash like '%203.0.113%' or identity_hash like '%198.51%' or scope_key like '%203.0%') then raise exception 'migration 323: a raw address was stored'; end if;
  if not exists (select 1 from public.nxq_ingress_capacity_windows where scope_key = 'public-visitor:' || c1 and operation_key = 'booking:hour' and used_units = 6 and length(identity_hash) = 64) then raise exception 'migration 323: the hourly counter was not kept as expected'; end if;

  -- 7. IPv6: one device can change its address for every request, so the whole /64 counts as one visitor; the next /64 is somebody else
  if public.nxq_visitor_key('2001:db8:1:2::1') is distinct from public.nxq_visitor_key('2001:db8:1:2:ffff:abcd::9') then raise exception 'migration 323: one IPv6 network must be one visitor'; end if;
  if public.nxq_visitor_key('2001:db8:1:2::1') = public.nxq_visitor_key('2001:db8:1:3::1') then raise exception 'migration 323: two IPv6 networks must be two visitors'; end if;
  if public.nxq_visitor_key('203.0.113.5') = encode(extensions.digest('|203.0.113.5', 'sha256'), 'hex') or public.nxq_visitor_key('junk') is not null or public.nxq_visitor_key(null) is not null then raise exception 'migration 323: the hash must be salted and junk refused'; end if;

  -- 8. the yes/no status answer
  perform pg_temp.as_visitor(ip_a);
  if public.public_form_guard_status() <> '{"visitor_address_seen": true}' then raise exception 'migration 323: the address should be seen'; end if;
  perform pg_temp.as_visitor(null);
  if public.public_form_guard_status() <> '{"visitor_address_seen": false}' then raise exception 'migration 323: no header means not seen'; end if;

  -- 9. the check behind the Edge function: it stops and records, and a clean visitor gets a one-use pass
  perform pg_temp.as_server();
  j := public.nxq_shield_form_check('booking', 'vis-limit-one', '203.0.113.5', 'ok');
  if j ->> 'reason' is distinct from 'too_many' or j ? 'pass' then raise exception 'migration 323: a visitor at the limit must be stopped by the check too, got %', j; end if;
  j := public.nxq_shield_form_check('booking', 'vis-limit-one', '192.0.2.44', 'trap');
  if j ->> 'reason' is distinct from 'trap' then raise exception 'migration 323: the hidden box must stop, got %', j; end if;
  perform public.nxq_shield_form_check('booking', 'vis-limit-one', '192.0.2.44', 'trap');
  j := public.nxq_shield_form_check('booking', 'vis-limit-one', '192.0.2.45', 'failed_check');
  if j ->> 'reason' is distinct from 'failed_check' then raise exception 'migration 323: a failed bot check must stop, got %', j; end if;
  j := public.nxq_shield_form_check('booking', 'no-such-page', '192.0.2.45', 'trap');
  if j <> '{"known": false, "allowed": true}' then raise exception 'migration 323: an unknown page is left to the form itself, got %', j; end if;
  if (select tries from public.nxq_shield_activity where client_id = c1 and outcome = 'trap') <> 2 or (select count(*) from public.nxq_shield_activity where client_id = c1 and outcome <> 'passed') <> 3 then raise exception 'migration 323: stopped tries were not recorded once per visitor and hour'; end if;
  if exists (select 1 from public.nxq_shield_activity where client_id = c2) then raise exception 'migration 323: the record landed on the wrong business'; end if;
  begin perform public.nxq_shield_form_check('login', 'vis-limit-one', '192.0.2.45', 'ok'); raise exception 'migration 323: an unknown form was accepted'; exception when others then if sqlerrm not like 'Unknown form check%' then raise; end if; end;

  -- 10. the pass: optional until the owner turns it on, then required, one use, one business, one form
  j := public.nxq_shield_form_check('booking', 'vis-limit-two', '192.0.2.50', 'ok'); pass := j ->> 'pass';
  if length(pass) <> 64 then raise exception 'migration 323: a clean visitor should get a pass, got %', j; end if;
  if exists (select 1 from public.nxq_form_passes where pass_hash = pass) then raise exception 'migration 323: the pass itself was stored'; end if;
  update public.nxq_shield_config set require_form_pass = true;
  perform pg_temp.as_visitor('{"cf-connecting-ip":"192.0.2.50"}');
  r := pg_temp.req('vis-limit-two'); if r not like 'We could not confirm%' then raise exception 'migration 323: no pass must be refused once required, got %', r; end if;
  perform pg_temp.as_visitor(jsonb_build_object('cf-connecting-ip', '192.0.2.50', 'x-nxq-form-pass', pass));
  r := pg_temp.req('vis-limit-one'); if r not like 'We could not confirm%' then raise exception 'migration 323: a pass for another business must be refused, got %', r; end if;
  r := pg_temp.req('vis-limit-two'); if r <> 'ok' then raise exception 'migration 323: a good pass should work, got %', r; end if;
  r := pg_temp.req('vis-limit-two'); if r not like 'We could not confirm%' then raise exception 'migration 323: a pass works once, got %', r; end if;
  perform pg_temp.as_client('ffffffff-0000-0000-0000-0000000036a1', null);
  r := pg_temp.req('vis-limit-one'); if r <> 'ok' then raise exception 'migration 323: the business itself needs no pass, got %', r; end if;
  perform pg_temp.as_server();
  j := public.nxq_shield_form_check('booking', 'vis-limit-two', '192.0.2.51', 'ok');
  update public.nxq_form_passes set expires_at = now() - interval '1 minute';
  perform pg_temp.as_visitor(jsonb_build_object('cf-connecting-ip', '192.0.2.51', 'x-nxq-form-pass', j ->> 'pass'));
  r := pg_temp.req('vis-limit-two'); if r not like 'We could not confirm%' then raise exception 'migration 323: an old pass must be refused, got %', r; end if;
  update public.nxq_shield_config set require_form_pass = false;

  -- 11. a flood of different addresses shares one row after 200, and old rows go
  perform pg_temp.as_server();
  for i in 1..205 loop perform public.nxq_shield_record(c2, 'order', 'trap', 'h' || i); end loop;
  if (select count(*) from public.nxq_shield_activity where client_id = c2 and form_kind = 'order') > 201 or (select sum(tries) from public.nxq_shield_activity where client_id = c2 and form_kind = 'order') <> 205 then raise exception 'migration 323: a botnet must not fill the table or lose the count'; end if;
  update public.nxq_shield_activity set hour_start = now() - interval '91 days' where client_id = c1;
  perform public.nxq_shield_form_check('booking', 'vis-limit-two', '192.0.2.60', 'ok');
  if exists (select 1 from public.nxq_shield_activity where client_id = c1) then raise exception 'migration 323: rows older than 90 days must be removed'; end if;

  -- 12. orders and store requests carry the same guard, each with its own kind, and orders get more room
  if (select count(*) from pg_trigger where tgfoid = 'public.nxq_public_visitor_limit'::regproc and tgrelid in ('public.commerce_orders'::regclass, 'public.commerce_customer_requests'::regclass, 'public.booking_appointment_requests'::regclass)) <> 3 then raise exception 'migration 323: a form is missing its guard'; end if;
  if (select per_hour from public.nxq_public_form_limits('order')) <> 12 or (select per_hour from public.nxq_public_form_limits('booking')) <> 6 then raise exception 'migration 323: limits moved'; end if;
end $$;

select 'DRAFT_TEST_OK';
rollback;

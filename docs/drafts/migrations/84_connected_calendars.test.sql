-- Sidecar test for draft 84 (connected calendars). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
begin;
select set_config('request.jwt.claim.role', 'service_role', true);
insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
 ('ffffffff-0000-0000-0000-0000000084c1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','cal-one@synthetic.invalid','',now(),'{}','{"business_name":"Cal One","product_family_slug":"business-website"}'),
 ('ffffffff-0000-0000-0000-0000000084c2','00000000-0000-0000-0000-000000000000','authenticated','authenticated','cal-two@synthetic.invalid','',now(),'{}','{"business_name":"Cal Two","product_family_slug":"business-website"}');
create or replace function pg_temp.as_client(uid uuid, stmt text) returns text language plpgsql as $f$
declare answer text;
begin
  perform set_config('request.jwt.claim.sub', uid::text, true); perform set_config('request.jwt.claim.role', 'authenticated', true); perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin execute stmt into answer; exception when others then answer := 'ERROR ' || sqlerrm; end;
  execute 'reset role';
  perform set_config('request.jwt.claim.sub', '', true); perform set_config('request.jwt.claim.role', 'service_role', true); perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  return answer;
end $f$;

do $$
declare
  u1 uuid := 'ffffffff-0000-0000-0000-0000000084c1'; u2 uuid := 'ffffffff-0000-0000-0000-0000000084c2'; c1 uuid; c2 uuid; p1 uuid; ws uuid; svc uuid; r jsonb; a text; fn text; h text := repeat('ab', 32); first_id uuid; ap uuid; ev uuid; secrets0 integer; i integer;
  t0 timestamptz := date_trunc('hour', now()) + interval '3 days';
begin
  select id into c1 from public.clients where auth_user_id = u1; select id into c2 from public.clients where auth_user_id = u2;
  if c1 is null or c2 is null then raise exception 'client fixtures missing'; end if;
  update public.clients set status = 'active' where id in (c1, c2);
  select count(*) into secrets0 from vault.secrets;

  -- rights: the browser can call one read and nothing else
  foreach fn in array array['calendar_signin_start(uuid,uuid,text,text)','calendar_signin_take(uuid,uuid,text)','calendar_connect(uuid,uuid,text,text,text,text)','calendar_claim(integer,uuid,text)','calendar_store_busy(uuid,text,jsonb)','calendar_note_problem(uuid,text,text)',
      'calendar_disconnect(uuid,text)','calendar_secret(uuid,text)','calendar_set_own(uuid,text)','calendar_outgoing(uuid)','calendar_mark_sent(uuid,jsonb,uuid[])','nxq_calendar_connection_forget()'] loop
    if has_function_privilege('authenticated', 'public.' || fn, 'execute') or has_function_privilege('anon', 'public.' || fn, 'execute') then raise exception '% is open to app users', fn; end if;
  end loop;
  if has_function_privilege('anon', 'public.client_my_calendar_connections()', 'execute') then raise exception 'visitors can read connections'; end if;
  foreach fn in array array['client_calendar_connections','client_calendar_signins','client_calendar_sent'] loop
    if has_table_privilege('authenticated', 'public.' || fn, 'select') or has_table_privilege('anon', 'public.' || fn, 'select') then raise exception 'table % is open', fn; end if;
  end loop;

  -- the sign-in code works once, for the person who started it
  perform public.calendar_signin_start(c1, u1, h, 'calendar-1');
  if public.calendar_signin_take(c2, u2, h) is not null or public.calendar_signin_take(c1, u2, h) is not null then raise exception 'somebody else used the code'; end if;
  if public.calendar_signin_take(c1, u1, h) is distinct from 'calendar-1' or public.calendar_signin_take(c1, u1, h) is not null then raise exception 'the code must work exactly once'; end if;
  perform public.calendar_signin_start(c1, u1, h, 'calendar-1'); update public.client_calendar_signins set expires_at = now() - interval '1 second';
  if public.calendar_signin_take(c1, u1, h) is not null then raise exception 'an old code worked'; end if;

  -- connecting: the secret is only in the vault, and one worker gets it
  perform public.calendar_connect(c1, u1, 'google', 'account', 'pretend-refresh-token-1', 'calendar-1');
  perform public.calendar_connect(c2, u2, 'apple', 'link', 'https://p01-caldav.icloud.com/published/2/PRETEND', 'calendar-1');
  begin perform public.calendar_connect(c2, u2, 'apple', 'account', 'pretend-refresh-token-1', 'calendar-1'); raise exception 'NOT_REFUSED'; exception when others then if sqlerrm = 'NOT_REFUSED' then raise; end if; end;
  if exists (select 1 from public.client_calendar_connections k where k::text like '%pretend%' or k::text like '%icloud%') then raise exception 'the secret is in the table'; end if;
  r := public.calendar_claim(20);
  if jsonb_array_length(r) <> 2 or r::text not like '%pretend-refresh-token-1%' then raise exception 'claim: %', r; end if;
  if public.calendar_claim(20) <> '[]' or public.calendar_claim(1, c1) <> '[]' then raise exception 'handed out twice'; end if;
  a := pg_temp.as_client(u1, 'select public.client_my_calendar_connections()');
  if a like '%pretend%' or a like '%secret%' or a not like '%"source": "google"%' or a like '%apple%' then raise exception 'the page sees: %', a; end if;

  -- busy times come in, change and go; nothing else is written
  perform public.calendar_store_busy(c1, 'google', jsonb_build_array(jsonb_build_object('s', t0, 'e', t0 + interval '1 hour'), jsonb_build_object('s', t0 + interval '5 hours', 'e', t0 + interval '6 hours'), jsonb_build_object('s', t0, 'e', t0)));
  select id into first_id from public.client_calendar_events where client_id = c1 and source = 'google' and starts_at = t0;
  if first_id is null or (select count(*) from public.client_calendar_events where client_id = c1) <> 2 or (select busy_count from public.client_calendar_connections where client_id = c1) <> 2 then raise exception 'busy times not stored'; end if;
  perform public.calendar_store_busy(c1, 'google', jsonb_build_array(jsonb_build_object('s', t0, 'e', t0 + interval '1 hour')));
  if (select id from public.client_calendar_events where client_id = c1) is distinct from first_id then raise exception 'an unchanged time must not be written again'; end if;
  if (select failures from public.client_calendar_connections where client_id = c1) <> 0 then raise exception 'a good look clears the count'; end if;
  if pg_temp.as_client(u2, 'select count(*) from public.client_calendar_events') <> '0' then raise exception 'busy times of somebody else are visible'; end if;

  -- they block the booking page
  select id into p1 from public.projects where client_id = c1 limit 1; if p1 is null then insert into public.projects(client_id, project_name) values (c1, 'Cal One site') returning id into p1; end if;
  insert into public.booking_workspaces(client_id, project_id, public_slug, public_enabled, status, timezone, minimum_lead_minutes, maximum_advance_days, parallel_slots) values (c1, p1, 'cal-one', true, 'ready', 'UTC', 0, 60, 2) returning id into ws;
  if public.nxq_booking_peak_load(ws, t0, t0 + interval '1 hour') < 2 or public.nxq_booking_peak_load(ws, t0 + interval '1 hour', t0 + interval '2 hours') <> 0 then raise exception 'a busy hour in Google must be full here'; end if;

  -- our times go out once, again when they move, and are taken away when they are cancelled. Never who booked.
  insert into public.booking_service_definitions(workspace_id, client_id, project_id, service_key, name, duration_minutes) values (ws, c1, p1, 'visit', 'Shop visit', 60) returning id into svc;
  insert into public.booking_confirmed_appointments(workspace_id, client_id, project_id, service_definition_id, resource_id, starts_at, ends_at, blocked_during)
    values (ws, c1, p1, svc, ws, t0 + interval '8 hours', t0 + interval '9 hours', tstzrange(t0 + interval '8 hours', t0 + interval '9 hours', '[)')) returning id into ap;
  ev := pg_temp.as_client(u1, format('select public.client_save_my_calendar_event(null, ''Dentist, private'', %L, %L)', t0 + interval '10 hours', t0 + interval '11 hours'))::uuid;
  perform public.calendar_set_own(c1, 'own@group.calendar.google.com');
  r := public.calendar_outgoing(c1);
  if jsonb_array_length(r->'write') <> 2 or r::text not like '%Shop visit%' or r::text like '%Dentist%' or r->'remove' <> '[]'::jsonb then raise exception 'outgoing: %', r; end if;
  perform public.calendar_mark_sent(c1, r->'write', '{}');
  if public.calendar_outgoing(c1) <> '{"write": [], "remove": []}'::jsonb then raise exception 'sent twice: %', public.calendar_outgoing(c1); end if;
  update public.booking_confirmed_appointments set status = 'cancelled' where id = ap; perform pg_temp.as_client(u1, format('select public.client_save_my_calendar_event(%L, ''Dentist'', %L, %L)', ev, t0 + interval '12 hours', t0 + interval '13 hours'));
  r := public.calendar_outgoing(c1);
  if r->'remove' <> jsonb_build_array(ap) or jsonb_array_length(r->'write') <> 1 or r->'write'->0->>'id' <> ev::text then raise exception 'a cancelled time must go, a moved one must be sent again: %', r; end if;
  perform public.calendar_mark_sent(c1, r->'write', array[ap]);
  if public.calendar_outgoing(c1) <> '{"write": [], "remove": []}'::jsonb then raise exception 'not settled'; end if;

  -- trouble: the known times stay, a link gets three tries, the business hears about it once
  perform public.calendar_store_busy(c2, 'apple', jsonb_build_array(jsonb_build_object('s', t0, 'e', t0 + interval '1 hour')));
  for i in 1..4 loop
    update public.client_calendar_connections set next_try_at = now() - interval '1 second' where client_id = c2;
    perform public.calendar_claim(20); perform public.calendar_note_problem(c2, 'apple', 'gone');
    if i = 2 and (select status from public.client_calendar_connections where client_id = c2) <> 'failing' then raise exception 'stopped too early'; end if;
  end loop;
  if (select status from public.client_calendar_connections where client_id = c2) <> 'stopped' or (select count(*) from public.client_calendar_events where client_id = c2) <> 1 then raise exception 'after three tries it stops and keeps what it knew'; end if;
  if (select count(*) from public.notification_deliveries where client_id = c2 and template_key = 'calendar_connection_stopped') <> 1 then raise exception 'told not exactly once'; end if;
  -- a calendar that crashes the reader every time (no answer is ever written) backs off and ends by itself
  update public.client_calendar_connections set failures = 12, next_try_at = now() - interval '1 second' where client_id = c1; perform public.calendar_claim(20);
  if (select status from public.client_calendar_connections where client_id = c1) <> 'stopped' then raise exception 'a calendar that always crashes must end'; end if;

  -- disconnecting takes the secret and the times along; the business's own events stay
  perform public.calendar_disconnect(c1, 'google'); perform public.calendar_disconnect(c2, 'apple');
  if exists (select 1 from public.client_calendar_events where source <> 'client' and client_id in (c1, c2)) or not exists (select 1 from public.client_calendar_events where id = ev) or (select count(*) from vault.secrets) <> secrets0 or exists (select 1 from public.client_calendar_sent where client_id = c1) then raise exception 'something was left behind'; end if;
  if public.calendar_store_busy(c1, 'google', jsonb_build_array(jsonb_build_object('s', t0, 'e', t0 + interval '1 hour'))) <> 0 or exists (select 1 from public.client_calendar_events where client_id = c1 and source = 'google') then raise exception 'times came back after disconnecting'; end if;
end $$;

select 'DRAFT_TEST_OK';
rollback;

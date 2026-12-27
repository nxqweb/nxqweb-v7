-- Sidecar test for draft 60 (receptionist tab). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
begin;
select set_config('request.jwt.claim.role', 'service_role', true);
insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
 ('ffffffff-0000-0000-0000-0000000060a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','tab-owner@synthetic.invalid','',now(),'{}','{}'),
 ('ffffffff-0000-0000-0000-0000000060c1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','tab-one@synthetic.invalid','',now(),'{}','{"business_name":"Tab One","product_family_slug":"business","product_tier_key":"starter"}'),
 ('ffffffff-0000-0000-0000-0000000060c2','00000000-0000-0000-0000-000000000000','authenticated','authenticated','tab-two@synthetic.invalid','',now(),'{}','{"business_name":"Tab Two","product_family_slug":"business","product_tier_key":"starter"}');
insert into public.owner_users(auth_user_id) values ('ffffffff-0000-0000-0000-0000000060a1');

create or replace function pg_temp.as_user(uid uuid) returns void language plpgsql as $f$
declare who text := case when uid is null then 'service_role' else 'authenticated' end;
begin
  perform set_config('request.jwt.claim.sub', coalesce(uid::text, ''), true);
  perform set_config('request.jwt.claim.role', who, true);
  perform set_config('request.jwt.claims', json_build_object('sub', coalesce(uid::text, ''), 'role', who)::text, true);
end $f$;
-- runs one statement as a signed-in user and returns its answer, or the error words
create or replace function pg_temp.run_as(uid uuid, stmt text) returns text language plpgsql as $f$
declare answer text;
begin
  perform pg_temp.as_user(uid);
  execute 'set local role authenticated';
  begin execute stmt into answer; exception when others then answer := 'ERROR ' || sqlerrm; end;
  execute 'reset role';
  perform pg_temp.as_user(null);
  return answer;
end $f$;
create or replace function pg_temp.start(caller text, call_id text, dialed text default '+15560001111') returns jsonb language sql as $f$ select public.nxq_receptionist_start_call(dialed, caller, 'pretend', call_id) $f$;
create or replace function pg_temp.done(r jsonb, seconds integer, outcome text, words text default null) returns jsonb language sql as
  $f$ select public.nxq_receptionist_finish_call((r->>'call_id')::uuid, seconds, outcome, words, case when words is null then null else 'Pat Caller' end, null, words, 'normal', null, 5) $f$;

do $$
declare
  ow uuid := 'ffffffff-0000-0000-0000-0000000060a1'; u1 uuid := 'ffffffff-0000-0000-0000-0000000060c1'; u2 uuid := 'ffffffff-0000-0000-0000-0000000060c2';
  c1 uuid; c2 uuid; p1 uuid; ws uuid; svc uuid; r jsonb; r2 jsonb; a text; id1 uuid; ev uuid; token text; token2 text; n integer; day0 date; slot timestamptz; sf uuid; o1 uuid; fn text;
begin
  select id into c1 from public.clients where auth_user_id = u1; select id into c2 from public.clients where auth_user_id = u2;
  if c1 is null or c2 is null then raise exception 'client fixtures missing'; end if;
  update public.clients set status = 'active', billing_status = 'active', billing_provider = 'manual' where id in (c1, c2);

  -- ===== rights =====
  foreach fn in array array['nxq_receptionist_note_spam(text,text,text,text)','nxq_calendar_feed(text)','nxq_receptionist_forget_old()','nxq_receptionist_number_loops(uuid,text)','nxq_receptionist_caller_digest(uuid,text)','nxq_my_client_id()',
      'nxq_receptionist_start_call(text,text,text,text)','nxq_receptionist_finish_call(uuid,integer,text,text,text,text,text,text,timestamptz,integer)','nxq_booking_peak_load(uuid,timestamptz,timestamptz)'] loop
    if has_function_privilege('authenticated', 'public.' || fn, 'execute') or has_function_privilege('anon', 'public.' || fn, 'execute') then raise exception '% must be closed to app users', fn; end if;
  end loop;
  foreach fn in array array['client_save_my_note(uuid,text,boolean)','client_my_receptionist_calls(text,text,timestamptz,integer)','client_my_summary(date,date,text)','client_new_my_calendar_link()','client_update_my_receptionist(boolean,text,text,text[])','owner_set_receptionist_lines(uuid,integer)'] loop
    if has_function_privilege('anon', 'public.' || fn, 'execute') or not has_function_privilege('authenticated', 'public.' || fn, 'execute') then raise exception '% has the wrong rights', fn; end if;
  end loop;
  if has_table_privilege('authenticated', 'public.client_calendar_links', 'select') or has_table_privilege('authenticated', 'public.receptionist_blocked_callers', 'select') or has_table_privilege('authenticated', 'public.client_notes', 'insert')
     or has_table_privilege('anon', 'public.client_notes', 'select') then raise exception 'a table is open to the wrong people'; end if;
  if (select enabled from public.receptionist_global_settings) then raise exception 'the draft must switch nothing on'; end if;

  -- ===== set up =====
  if pg_temp.run_as(u1, format('select public.owner_set_receptionist_lines(%L, 5)', c1)) not like '%Owner access required%' then raise exception 'a client changed its own lines'; end if;
  perform pg_temp.run_as(ow, 'select public.owner_set_receptionist_global(true, 20, 20)');
  perform pg_temp.run_as(ow, format('select public.owner_set_receptionist_number(%L, ''+15560001111'')', c1));
  perform pg_temp.run_as(ow, format('select public.owner_set_receptionist_number(%L, ''+15560002222'')', c2));
  perform pg_temp.run_as(ow, format('select public.owner_set_receptionist_client(%L, true, 50, 120)', c1));
  perform pg_temp.run_as(ow, format('select public.owner_set_receptionist_client(%L, true, 50, 120)', c2));

  -- ===== hand-off numbers that come straight back are refused, in both directions =====
  a := pg_temp.run_as(u1, 'select public.client_update_my_receptionist(true, ''Tab One'', ''+15560001111'')'); if a not like '%handoff_number_loops%' then raise exception 'own assistant number accepted: %', a; end if;
  a := pg_temp.run_as(u1, 'select public.client_update_my_receptionist(true, ''Tab One'', ''+15560002222'')'); if a not like '%handoff_number_loops%' then raise exception 'another assistant number accepted: %', a; end if;
  a := pg_temp.run_as(u1, 'select public.client_save_my_receptionist_options(''{"business_line":"+15560003333"}'')'); if a not like '%"ok": true%' then raise exception 'business line refused: %', a; end if;
  a := pg_temp.run_as(u1, 'select public.client_update_my_receptionist(true, ''Tab One'', ''+15560003333'')'); if a not like '%handoff_number_loops%' then raise exception 'the business line was accepted as hand-off: %', a; end if;
  a := pg_temp.run_as(u1, 'select public.client_update_my_receptionist(true, ''Tab One'', ''+15560004444'')'); if a not like '%"ok": true%' then raise exception 'a good hand-off was refused: %', a; end if;
  a := pg_temp.run_as(u1, 'select public.client_save_my_receptionist_options(''{"business_line":"+15560004444"}'')'); if a not like '%handoff_number_loops%' then raise exception 'the hand-off was accepted as business line: %', a; end if;
  perform pg_temp.run_as(u2, 'select public.client_update_my_receptionist(true, ''Tab Two'', ''+15560005555'')');
  -- options: bad values change nothing, good ones are saved, others stay
  foreach a in array array['{"ask_for":["card_number"]}','{"ask_for":"email"}','{"minute_limit":0}','{"minute_limit":"1.5"}','{"retention_days":10}','{"retention_days":91}','{"business_line":"abc"}'] loop
    if pg_temp.run_as(u1, format('select public.client_save_my_receptionist_options(%L)', a)) not like '%"ok": false%' then raise exception 'bad option accepted: %', a; end if;
  end loop;
  perform pg_temp.run_as(u1, 'select public.client_save_my_receptionist_options(''{"ask_for":["email","address","email"],"minute_limit":40,"retention_days":30}'')');
  if not exists (select 1 from public.receptionist_settings where client_id = c1 and business_line = '+15560003333' and ask_for @> array['email','address'] and cardinality(ask_for) = 2 and client_minute_limit = 40 and retention_days = 30 and block_spam) then raise exception 'options not saved'; end if;

  -- ===== the setup steps =====
  foreach a in array array['{"purposes":["selling"]}','{"purposes":"bookings"}','{"time_zone":"Mars/Base"}','{"open_hours":[{"d":1,"from":"09:00","to":"17:00"}]}','{"time_zone":"UTC","open_hours":[{"d":7,"from":"09:00","to":"17:00"}]}',
      '{"time_zone":"UTC","open_hours":[{"d":1,"from":"17:00","to":"09:00"}]}','{"time_zone":"UTC","open_hours":[1]}','{"time_zone":"UTC","open_hours":"always"}','{"avoid_topics":"x"}','{"avoid_topics":["1","2","3","4","5","6","7","8","9","10","11"]}'] loop
    if pg_temp.run_as(u1, format('select public.client_save_my_receptionist_setup(%L)', a)) not like '%"ok": false%' then raise exception 'bad setup accepted: %', a; end if;
  end loop;
  if not public.nxq_receptionist_open_now('[{"d":1,"from":"09:00","to":"17:00"}]', 'America/Los_Angeles', '2027-01-04 17:00Z') or public.nxq_receptionist_open_now('[{"d":1,"from":"09:00","to":"17:00"}]', 'America/Los_Angeles', '2027-01-05 01:00Z')
     or public.nxq_receptionist_open_now(null, 'UTC') is not null or public.nxq_receptionist_open_now('[]', 'UTC') then raise exception 'open now is wrong'; end if;
  a := pg_temp.run_as(u1, 'select public.client_save_my_receptionist_setup(''{"time_zone":"UTC","open_hours":[],"pass_on_when_closed":false,"avoid_topics":[" Staff names ","Staff names",""],"done":true}'')'); if a not like '%"ok": true%' then raise exception 'setup refused: %', a; end if;
  if not exists (select 1 from public.receptionist_settings where client_id = c1 and open_hours = '[]' and avoid_topics = array['Staff names'] and purposes = array['bookings','questions'] and setup_done_at is not null) then raise exception 'setup not saved'; end if;
  r := pg_temp.start('+15561119001', 'tab-closed-1');
  if r->'handoff_number' <> 'null'::jsonb or (r->>'open_now')::boolean or r->'avoid_topics' <> '["Staff names"]'::jsonb then raise exception 'closed, so nobody is rung: %', r; end if; perform pg_temp.done(r, 1, 'no_answer');
  perform pg_temp.run_as(u1, 'select public.client_save_my_receptionist_setup(''{"open_hours":null,"pass_on_when_closed":true}'')');
  if (select setup_done_at is null or open_hours is not null from public.receptionist_settings where client_id = c1) then raise exception 'hours could not be taken away again'; end if;

  -- a time asked for by phone, with no booking page: it is on the business's own calendar, blocks nothing, and the business can move or delete it
  r := pg_temp.start('+15561119002', 'tab-wish-1');
  r2 := public.nxq_receptionist_finish_call((r->>'call_id')::uuid, 40, 'booking_requested', 'Wants a visit', 'Robin Caller', '+15561119002', 'Visit', 'normal', now() + interval '2 days', 5);
  select id into ev from public.client_calendar_events where client_id = c1 and source = 'call' and external_id = r->>'call_id' and title = 'Asked by phone: Robin Caller' and not blocks_booking;
  if ev is null or r2->>'outcome' <> 'booking_requested' or r2->>'lead_id' is null or r2->>'booking_request_id' is not null then raise exception 'the wish is not on the calendar: %', r2; end if;
  r2 := pg_temp.start('+15561119004', 'tab-wish-same-time');
  perform public.nxq_receptionist_finish_call((r2->>'call_id')::uuid, 40, 'booking_requested', 'Wants a visit', 'Second Caller', '+15561119004', 'Visit', 'normal', now() + interval '2 days', 5);
  if not exists (select 1 from public.client_calendar_events where client_id = c1 and source = 'call' and title = 'Asked by phone, time is taken: Second Caller') then raise exception 'two wishes at the same time look free'; end if;
  delete from public.client_calendar_events where client_id = c1 and title like '%Second Caller';
  if jsonb_array_length(pg_temp.run_as(u1, 'select public.client_my_receptionist_calls(''bookings'')')::jsonb) <> 2 then raise exception 'the wish is missing from the bookings list'; end if;
  if pg_temp.run_as(u2, format('select public.client_delete_my_calendar_event(%L)::text', ev)) not like '%Event not found%' then raise exception 'another business deleted it'; end if;
  perform pg_temp.run_as(u1, format('select public.client_delete_my_calendar_event(%L)::text', ev)); if exists (select 1 from public.client_calendar_events where id = ev) then raise exception 'the wish could not be deleted'; end if;
  -- bookings switched off: the same call is a plain message
  perform pg_temp.run_as(u1, 'select public.client_save_my_receptionist_setup(''{"purposes":["questions"]}'')');
  r := pg_temp.start('+15561119003', 'tab-wish-2');
  r2 := public.nxq_receptionist_finish_call((r->>'call_id')::uuid, 40, 'booking_requested', 'Wants a visit', 'Robin Caller', '+15561119003', 'Visit', 'normal', now() + interval '2 days', 5);
  if r2->>'outcome' <> 'lead_created' or exists (select 1 from public.client_calendar_events where client_id = c1) then raise exception 'bookings are off: %', r2; end if;
  perform pg_temp.run_as(u1, 'select public.client_save_my_receptionist_setup(''{"purposes":["bookings","questions"]}'')');
  delete from public.receptionist_minutes_ledger where client_id = c1; delete from public.client_notes where client_id = c1; update public.receptionist_calls set started_at = now() - interval '2 hours' where client_id = c1;

  -- ===== live calls are counted per business =====
  r := pg_temp.start('+15561110001', 'tab-live-1'); if not (r->>'allowed')::boolean or r->>'handoff_number' is distinct from '+15560004444' or jsonb_array_length(r->'ask_for') <> 2 then raise exception 'first call: %', r; end if;
  r2 := pg_temp.start('+15561110002', 'tab-live-2'); if not (r2->>'allowed')::boolean then raise exception 'two at a time is the default: %', r2; end if;
  if pg_temp.start('+15561110003', 'tab-live-3')->>'reason' is distinct from 'busy' then raise exception 'the third live call must be busy'; end if;
  if not (pg_temp.start('+15561110004', 'tab-live-4', '+15560002222')->>'allowed')::boolean then raise exception 'one busy business must not make another one busy'; end if;
  perform pg_temp.run_as(ow, 'select public.owner_set_receptionist_global(null, 3, null)');
  if pg_temp.start('+15561110005', 'tab-live-5', '+15560002222')->>'reason' is distinct from 'busy' then raise exception 'the ceiling over everybody must still hold'; end if;
  perform pg_temp.run_as(ow, 'select public.owner_set_receptionist_global(null, 20, null)');
  perform pg_temp.done(r, 61, 'lead_created', 'Wants a cake for Friday'); perform pg_temp.done(r2, 9, 'no_answer');
  if (select billed_minutes from public.receptionist_calls where id = (r->>'call_id')::uuid) <> 2 or (select billed_minutes from public.receptionist_calls where id = (r2->>'call_id')::uuid) <> 0 then raise exception 'minutes: a real call counts, a 9 second empty one does not'; end if;
  r := pg_temp.start('+15561110006', 'tab-live-6'); perform pg_temp.done(r, 15, 'no_answer');
  if (select billed_minutes from public.receptionist_calls where id = (r->>'call_id')::uuid) <> 1 then raise exception '15 seconds counts as a minute'; end if;

  -- ===== a call that comes round again is never passed on twice =====
  r := pg_temp.start('+15562220001', 'tab-loop-1'); perform pg_temp.done(r, 30, 'handed_off', 'Wants a person');
  r := pg_temp.start('+15562220001', 'tab-loop-2');
  if not (r->>'allowed')::boolean or r->'handoff_number' <> 'null'::jsonb or not (r->>'loop_stopped')::boolean then raise exception 'coming back after a hand-off must be answered with no second hand-off: %', r; end if;
  r2 := pg_temp.start('+15562220001', 'tab-loop-3'); if r2->'handoff_number' <> 'null'::jsonb then raise exception 'same caller live twice must not be passed on: %', r2; end if;
  -- both places are taken now, so the next one is busy; the caller who was already passed on hears a message
  if pg_temp.start('+15562220001', 'tab-loop-4')->'handoff_number' <> 'null'::jsonb then raise exception 'busy must not pass a looping call on'; end if;
  if pg_temp.start('+15562220009', 'tab-loop-5')->>'handoff_number' is distinct from '+15560004444' then raise exception 'busy must still pass a new caller on'; end if;
  if pg_temp.start('+15562220009', 'tab-loop-6')->'handoff_number' <> 'null'::jsonb then raise exception 'busy passed the same caller on twice'; end if;
  if pg_temp.start('+15560004444', 'tab-loop-7')->'handoff_number' <> 'null'::jsonb then raise exception 'a call FROM the hand-off number must never go back to it'; end if;
  perform pg_temp.done(r, 1, 'no_answer'); perform pg_temp.done(r2, 1, 'no_answer');
  update public.receptionist_calls set passed_on_at = now() - interval '3 minutes', started_at = now() - interval '3 minutes' where client_id = c1 and passed_on_at is not null;
  r := pg_temp.start('+15562220001', 'tab-loop-8'); if r->>'handoff_number' is distinct from '+15560004444' then raise exception 'after two minutes a caller can be passed on again: %', r; end if; perform pg_temp.done(r, 1, 'no_answer');
  update public.receptionist_calls set passed_on_at = now() - interval '5 minutes' where id in (select id from public.receptionist_calls where client_id = c1 limit 10);
  r := pg_temp.start('+15562229999', 'tab-loop-9'); if r->'handoff_number' <> 'null'::jsonb then raise exception 'ten hand-offs in ten minutes must stop more'; end if; perform pg_temp.done(r, 1, 'no_answer');
  update public.receptionist_calls set passed_on_at = null where client_id = c1;
  -- a saved number that later becomes an assistant number is caught at call time
  insert into public.receptionist_numbers(phone_e164, client_id) values ('+15560004444', c2);
  r := pg_temp.start('+15562228888', 'tab-loop-10'); if r->'handoff_number' <> 'null'::jsonb then raise exception 'hand-off became an assistant number and was still used'; end if; perform pg_temp.done(r, 1, 'no_answer');
  delete from public.receptionist_numbers where phone_e164 = '+15560004444';

  -- ===== spam and blocked callers =====
  r := public.nxq_receptionist_note_spam('+15560001111', '+15563330001', 'pretend', 'tab-spam-1'); if not (r->>'refuse')::boolean then raise exception 'spam not refused: %', r; end if;
  perform public.nxq_receptionist_note_spam('+15560001111', '+15563330001', 'pretend', 'tab-spam-1');
  if (select count(*) from public.receptionist_calls where blocked_reason = 'spam_likely' and client_id = c1) <> 1 or exists (select 1 from public.receptionist_minutes_ledger l join public.receptionist_calls k on k.id = l.call_id where k.blocked_reason = 'spam_likely') then raise exception 'spam must be recorded once and use no minutes'; end if;
  perform pg_temp.run_as(u1, 'select public.client_save_my_receptionist_options(''{"block_spam":false}'')');
  if (public.nxq_receptionist_note_spam('+15560001111', '+15563330001', 'pretend', 'tab-spam-2')->>'refuse')::boolean then raise exception 'the filter was off'; end if;
  r := pg_temp.start('+15563330002', 'tab-nuis-1'); perform pg_temp.done(r, 30, 'message_left', 'Do you want solar panels'); id1 := (r->>'call_id')::uuid;
  if pg_temp.run_as(u2, format('select public.client_block_my_receptionist_caller(%L, true)', id1)) not like '%Call not found%' then raise exception 'one business blocked a caller of another'; end if;
  perform pg_temp.run_as(u1, format('select public.client_block_my_receptionist_caller(%L, true)', id1));
  if pg_temp.start('+15563330002', 'tab-nuis-2')->>'reason' is distinct from 'caller_blocked' then raise exception 'a blocked caller got through'; end if;
  r := pg_temp.start('+15563330002', 'tab-nuis-3', '+15560002222'); if not (r->>'allowed')::boolean then raise exception 'blocked at one business only'; end if; perform pg_temp.done(r, 1, 'no_answer');
  perform pg_temp.run_as(u1, format('select public.client_block_my_receptionist_caller(%L, false)', id1));
  r := pg_temp.start('+15563330002', 'tab-nuis-4'); if not (r->>'allowed')::boolean then raise exception 'unblock did not work'; end if; perform pg_temp.done(r, 1, 'no_answer');
  r := pg_temp.start(null, 'tab-hidden-1'); perform pg_temp.done(r, 30, 'message_left', 'Hidden number');
  if pg_temp.run_as(u1, format('select public.client_block_my_receptionist_caller(%L, true)', r->>'call_id')) not like '%caller_hidden%' then raise exception 'blocking one hidden number would block all of them'; end if;

  -- ===== the business's own lower limit =====
  perform pg_temp.run_as(u1, 'select public.client_save_my_receptionist_options(''{"minute_limit":1}'')');
  if pg_temp.start('+15564440001', 'tab-limit-1')->>'reason' is distinct from 'minute_cap_reached' then raise exception 'own limit ignored'; end if;
  a := pg_temp.run_as(u1, 'select public.client_my_receptionist_usage()'); if a not like '%"monthly_minute_cap": 1,%' and a not like '%"monthly_minute_cap": 1}%' or a not like '%"plan_minutes": 50%' then raise exception 'usage: %', a; end if;
  perform pg_temp.run_as(u1, 'select public.client_save_my_receptionist_options(''{"minute_limit":99999}'')');
  a := pg_temp.run_as(u1, 'select public.client_my_receptionist_usage()'); if a not like '%"monthly_minute_cap": 50%' then raise exception 'a client raised its own minutes: %', a; end if;

  -- ===== the call list =====
  a := pg_temp.run_as(u1, 'select public.client_my_receptionist_calls(''messages'', ''CAKE'')');
  if jsonb_array_length(a::jsonb) <> 1 or a not like '%Pat Caller%' or a like '%digest%' or a like '%cost%' or a like '%provider%' then raise exception 'call search: %', a; end if;
  if jsonb_array_length(pg_temp.run_as(u1, 'select public.client_my_receptionist_calls(''blocked'')')::jsonb) < 3 then raise exception 'blocked calls missing'; end if;
  if pg_temp.run_as(u2, 'select public.client_my_receptionist_calls(''messages'')') <> '[]' then raise exception 'one business saw another one''s messages'; end if;
  n := jsonb_array_length(pg_temp.run_as(u1, 'select public.client_my_receptionist_calls(''todo'')')::jsonb);
  perform pg_temp.run_as(u1, format('select public.client_mark_my_receptionist_call(%L, true)', id1));
  if jsonb_array_length(pg_temp.run_as(u1, 'select public.client_my_receptionist_calls(''todo'')')::jsonb) <> n - 1 then raise exception 'mark as done did not leave the to-do list'; end if;
  if pg_temp.run_as(u2, format('select public.client_mark_my_receptionist_call(%L, true)', id1)) not like '%Call not found%' then raise exception 'marked a call of somebody else'; end if;

  -- ===== notes =====
  if not exists (select 1 from public.client_notes where client_id = c1 and source = 'call' and body = 'Wants a cake for Friday') then raise exception 'the call note is missing'; end if;
  if exists (select 1 from public.client_notes where body like '%Pat Caller%') then raise exception 'a caller name was copied into a note'; end if;
  ev := pg_temp.run_as(u1, 'select public.client_save_my_note(null, ''Order more boxes'', true)')::uuid;
  if pg_temp.run_as(u2, format('select public.client_save_my_note(%L, ''hacked'')', ev)) not like '%Note not found%' or pg_temp.run_as(u2, format('select public.client_delete_my_note(%L)::text', ev)) not like '%Note not found%' then raise exception 'one business changed another one''s note'; end if;
  if pg_temp.run_as(u2, 'select count(*) from public.client_notes') <> '0' or pg_temp.run_as(ow, 'select count(*) from public.client_notes') <> '0' then raise exception 'notes must be private to the business'; end if;
  if pg_temp.run_as(u1, 'select public.client_save_my_note(null, ''  '')') not like '%1 to 2000%' then raise exception 'an empty note was saved'; end if;

  -- ===== forgetting =====
  update public.receptionist_calls set started_at = now() - interval '31 days' where id = id1;
  update public.client_notes set created_at = now() - interval '31 days' where client_id = c1;
  perform public.nxq_receptionist_forget_old();
  if exists (select 1 from public.receptionist_calls where id = id1 and (summary is not null or caller_digest <> 'removed' or billed_minutes is null)) then raise exception 'an old call kept its words or lost its count'; end if;
  if exists (select 1 from public.client_notes where client_id = c1 and source = 'call') or not exists (select 1 from public.client_notes where id = ev) then raise exception 'old call notes go, own notes stay'; end if;
  if not exists (select 1 from public.receptionist_calls where client_id = c1 and summary = 'Wants a cake for Friday') then raise exception 'a newer call lost its words'; end if;

  -- ===== blocked time and the booking page =====
  select id into p1 from public.projects where client_id = c1 limit 1;
  if p1 is null then insert into public.projects(client_id, project_name) values (c1, 'Tab One site') returning id into p1; end if;
  insert into public.booking_workspaces(client_id, project_id, public_slug, public_enabled, status, timezone, minimum_lead_minutes, maximum_advance_days, parallel_slots)
    values (c1, p1, 'tab-one', true, 'ready', 'America/Los_Angeles', 0, 60, 3) returning id into ws;
  insert into public.booking_service_definitions(workspace_id, client_id, project_id, service_key, name, duration_minutes) values (ws, c1, p1, 'visit', 'Shop visit', 60) returning id into svc;
  insert into public.booking_availability_rules(workspace_id, client_id, project_id, weekday, start_local, end_local) select ws, c1, p1, d, '09:00', '17:00' from generate_series(0, 6) d;
  if not public.nxq_booking_client_ok(c1) then insert into public.client_products(client_id, product_family_slug) values (c1, 'booking'); end if;
  day0 := (now() at time zone 'America/Los_Angeles')::date + 3; slot := (day0 + time '10:00') at time zone 'America/Los_Angeles';
  if not exists (select 1 from public.get_public_booking_slots('tab-one', 'visit', day0, day0) where slot_start = slot) then raise exception 'slot fixture missing (test would be vacuous)'; end if;
  ev := pg_temp.run_as(u1, format('select public.client_save_my_calendar_event(null, ''Dentist'', %L, %L)', slot, slot + interval '1 hour'))::uuid;
  if exists (select 1 from public.get_public_booking_slots('tab-one', 'visit', day0, day0) where slot_start = slot) then raise exception 'blocked time is still offered'; end if;
  if not exists (select 1 from public.get_public_booking_slots('tab-one', 'visit', day0, day0) where slot_start = slot + interval '1 hour') then raise exception 'the hour after the blocked time must stay free'; end if;
  begin
    perform public.submit_public_booking_request('tab-one', 'visit', slot, 'Sam', 'sam@synthetic.invalid', null, null, 'key-aaaaaaaaaaaaaaaaaaaaaaaa');
    raise exception 'a request on blocked time was accepted';
  exception when others then if sqlerrm not like '%no longer available%' then raise; end if; end;
  perform pg_temp.run_as(u1, format('select public.client_save_my_calendar_event(%L, ''Dentist'', %L, %L, false, false)', ev, slot, slot + interval '1 hour'));
  if not exists (select 1 from public.get_public_booking_slots('tab-one', 'visit', day0, day0) where slot_start = slot) then raise exception 'an event that does not block must not block'; end if;
  if pg_temp.run_as(u2, format('select public.client_delete_my_calendar_event(%L)::text', ev)) not like '%Event not found%' or pg_temp.run_as(u2, 'select count(*) from public.client_calendar_events') <> '0' or pg_temp.run_as(ow, 'select count(*) from public.client_calendar_events') <> '0' then raise exception 'events must be private to the business'; end if;
  if pg_temp.run_as(u1, format('select public.client_save_my_calendar_event(null, ''x'', %L, %L)', slot, slot)) not like '%after the start%' then raise exception 'an event with no length was saved'; end if;
  insert into public.client_calendar_events(client_id, source, external_id, title, starts_at, ends_at) values (c1, 'google', 'g-1', 'From Google', slot, slot + interval '1 hour') returning id into id1;
  if pg_temp.run_as(u1, format('select public.client_delete_my_calendar_event(%L)::text', id1)) not like '%Event not found%' then raise exception 'a synced event was deleted here'; end if;

  -- ===== a time asked for by phone on the booking page: free is a request, blocked is kept and marked =====
  r := pg_temp.start('+15561119010', 'tab-book-1');
  r2 := public.nxq_receptionist_finish_call((r->>'call_id')::uuid, 40, 'booking_requested', 'Visit', 'Robin Caller', '+15561119010', 'Visit', 'normal', slot + interval '5 hours', 5);
  if not exists (select 1 from public.booking_appointment_requests q where q.id = (r2->>'booking_request_id')::uuid and q.status = 'requested' and q.requested_start_at = slot + interval '5 hours') then raise exception 'phone booking: %', r2; end if;
  r := pg_temp.start('+15561119011', 'tab-book-2'); -- the hour that is busy in Google
  r2 := public.nxq_receptionist_finish_call((r->>'call_id')::uuid, 40, 'booking_requested', 'Visit', 'Robin Caller', '+15561119011', 'Visit', 'normal', slot, 5);
  if not exists (select 1 from public.booking_appointment_requests q where q.id = (r2->>'booking_request_id')::uuid and q.status = 'needs_review' and (q.metadata->>'time_taken')::boolean) then raise exception 'a taken time must be marked: %', r2; end if;
  if exists (select 1 from public.client_calendar_events where client_id = c1 and source = 'call') then raise exception 'with a booking page the wish lives there, not twice'; end if;

  -- ===== the private calendar link =====
  insert into public.booking_confirmed_appointments(workspace_id, client_id, project_id, service_definition_id, resource_id, starts_at, ends_at, blocked_during)
    values (ws, c1, p1, svc, ws, slot + interval '2 hours', slot + interval '3 hours', tstzrange(slot + interval '2 hours', slot + interval '3 hours', '[)'));
  token := pg_temp.run_as(u1, 'select public.client_new_my_calendar_link()');
  if token !~ '^[0-9a-f]{64}$' or exists (select 1 from public.client_calendar_links where token_hash = token) then raise exception 'the link itself must not be stored'; end if;
  r := public.nxq_calendar_feed(token);
  if jsonb_array_length(r) <> 2 or r::text not like '%Shop visit%' or r::text not like '%Busy%' or r::text like '%Dentist%' or r::text like '%Google%' then raise exception 'feed: %', r; end if;
  token2 := pg_temp.run_as(u1, 'select public.client_new_my_calendar_link()');
  if public.nxq_calendar_feed(token) is not null or public.nxq_calendar_feed(token2) is null or public.nxq_calendar_feed('nope') is not null then raise exception 'a new link must end the old one'; end if;
  perform pg_temp.run_as(u1, 'select public.client_end_my_calendar_link()::text');
  if public.nxq_calendar_feed(token2) is not null then raise exception 'an ended link still works'; end if;

  -- ===== the summary =====
  insert into public.commerce_storefronts(client_id, project_id, store_name, store_slug) values (c1, p1, 'Tab One store', 'tab-one-store') returning id into sf;
  day0 := (now() at time zone 'America/Los_Angeles')::date;
  insert into public.commerce_orders(client_id, storefront_id, order_number, payment_status, grand_total, paid_at, is_test, metadata) values
    (c1, sf, 'T-1', 'paid', 20.10, now(), false, '{}'), (c1, sf, 'T-2', 'partially_refunded', 10, now(), false, '{"card_payment":{"refunded":"4.05"}}'), (c1, sf, 'T-3', 'partially_refunded', 99, now(), false, '{}'),
    (c1, sf, 'T-4', 'paid', 99, now(), true, '{}'), (c1, sf, 'T-5', 'unpaid', 99, null, false, '{}'), (c1, sf, 'T-6', 'refunded', 99, now(), false, '{}'), (c1, sf, 'T-7', 'paid', 99, now() - interval '9 days', false, '{}');
  select id into o1 from public.commerce_orders where client_id = c1 and order_number = 'T-1';
  insert into public.commerce_order_items(client_id, storefront_id, order_id, product_name, variant_name, quantity, unit_price, line_total) values (c1, sf, o1, 'Candle', 'Large', 2, 10, 20);
  a := pg_temp.run_as(u1, format('select public.client_my_summary(%L, %L, ''America/Los_Angeles'')', day0, day0)); if a like 'ERROR%' then raise exception 'summary: %', a; end if; r := a::jsonb;
  if (r->'store'->>'orders')::int <> 2 or r->'store'->'totals' <> '[{"cents": 2605, "currency": "USD"}]'::jsonb or r->'store'->'items' <> '[{"name": "Candle (Large)", "quantity": 2}]'::jsonb then raise exception 'store numbers: %', r->'store'; end if;
  if (r->'calls'->>'messages')::int < 2 or (r->'calls'->>'spam')::int < 2 or (r->'calls'->>'minutes')::int < 3 then raise exception 'call numbers: %', r->'calls'; end if;
  if r::text like '%Pat Caller%' then raise exception 'the summary must hold counts only'; end if;
  r := pg_temp.run_as(u2, format('select public.client_my_summary(%L, %L, ''UTC'')', day0, day0))::jsonb;
  if r->'store' <> 'null'::jsonb or r->'bookings' <> 'null'::jsonb or (r->'calls'->>'messages')::int <> 0 then raise exception 'a product a business does not have must be null, not zero: %', r; end if;
  if pg_temp.run_as(u1, format('select public.client_my_summary(%L, %L, ''Mars/Base'')', day0, day0)) not like '%not known%' or pg_temp.run_as(u1, format('select public.client_my_summary(%L, %L, ''UTC'')', day0, day0 + 31)) not like '%1 to 31 days%' then raise exception 'bad range or zone accepted'; end if;
end $$;

select 'DRAFT_TEST_OK';
rollback;

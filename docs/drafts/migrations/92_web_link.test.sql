-- Regression test for draft 92 (Terium Web Link). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
-- Seven made-up companies. Every line and note carries a marker that says whose it is and who may see it; then everything each login can get is searched for every marker.
begin;
select set_config('request.jwt.claim.role', 'service_role', true);
insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data)
 select ('92000000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid,'00000000-0000-0000-0000-000000000000','authenticated','authenticated', 'link-' || who || '@synthetic.invalid','', case when who <> 'unproven' then now() end,'{}','{}'
 from unnest(array['run', 'pour', 'steel', 'truck', 'haul', 'city', 'outside', 'runmate', 'newbie', 'platform', 'unproven', 'nobody', 'pourmate']) with ordinality x(who, n);
insert into public.owner_users(auth_user_id) select id from auth.users where email = 'link-platform@synthetic.invalid';

create function pg_temp.who(called text) returns uuid language sql as $f$ select id from auth.users where email = 'link-' || called || '@synthetic.invalid' $f$;
create function pg_temp.as_user(called text) returns void language plpgsql as $f$
declare uid uuid := pg_temp.who(called); r text := case when called is null then 'anon' else 'authenticated' end;
begin
  if called is not null and uid is null then raise exception 'no such login: %', called; end if;
  perform set_config('request.jwt.claim.sub', coalesce(uid::text, ''), true), set_config('request.jwt.claim.role', r, true), set_config('request.jwt.claims', json_strip_nulls(json_build_object('sub', uid, 'role', r, 'aal', 'aal1'))::text, true);
end $f$;
create function pg_temp.must_fail(stmt text, expected text) returns void language plpgsql as $f$
begin
  begin execute stmt; exception when others then if position(expected in sqlerrm) = 0 then raise exception 'wrong refusal for %: %', stmt, sqlerrm; end if; return; end;
  raise exception 'must be refused (%): %', current_setting('request.jwt.claim.sub'), stmt;
end $f$;
-- The same refusal, asked with the real database role of a web visitor.
create function pg_temp.role_fails(r text, stmt text) returns void language plpgsql as $f$
declare got text := null;
begin
  execute format('set local role %I', r);
  begin execute stmt; exception when insufficient_privilege then got := sqlerrm; end;
  reset role;
  if got is null or got not like 'permission denied%' then raise exception '% must have no way to: % (%)', r, stmt, got; end if;
end $f$;
create function pg_temp.is(what text, got text, want text) returns void language plpgsql as $f$ begin if got is distinct from want then raise exception '%: got [%], want [%]', what, got, want; end if; end $f$;
create function pg_temp.joins(who text, inviter text, job uuid, side text, called text) returns uuid language plpgsql as $f$
declare r jsonb;
begin
  perform pg_temp.as_user(inviter); r := public.link_invite_company(job, called, 'link-' || who || '@synthetic.invalid', side, 'does ' || called);
  perform pg_temp.as_user(who); perform public.link_accept(r->>'code', 'Person of ' || called, called, null);
  return (r->>'seat_id')::uuid;
end $f$;
-- Everything one login can get out of a job, as one text: the job, the whole record, the list of jobs, its own company.
create function pg_temp.all_of(who text, job uuid) returns text language plpgsql as $f$
declare got text; page jsonb; last bigint;
begin
  perform pg_temp.as_user(who);
  got := public.link_job(job)::text || public.link_jobs()::text || public.link_me()::text || public.link_days(job)::text;
  loop page := public.link_history(job, last); exit when page = '[]'::jsonb; got := got || page::text; last := (page->-1->>'id')::bigint; end loop;
  return got;
end $f$;
create function pg_temp.marks(got text) returns text language sql as $f$ select coalesce(string_agg(distinct m[1], ' ' order by m[1]), '') from regexp_matches(got, '((?:mat|work|date|note)\.[a-z]+\.[a-z]+)', 'g') m $f$;
create function pg_temp.v(item uuid, more jsonb default '{}') returns jsonb language sql as $f$ select more || jsonb_build_object('version', (select version from public.link_materials where id = item)) $f$;
create function pg_temp.asked(got text) returns text language sql as $f$ select coalesce(string_agg(distinct m[1], ' ' order by m[1]), '') from regexp_matches(got, '(ask\.[a-z]+\.[a-z]+)', 'g') m $f$;
create function pg_temp.found(got text, start text) returns text language sql as $f$ select coalesce(string_agg(distinct m[1], ' ' order by m[1]), '') from regexp_matches(got, '(' || start || '\.[a-z]+\.[a-z]+)', 'g') m $f$;
create function pg_temp.say(job uuid, fix uuid, says text, words text default null, d date default null) returns void language sql as $f$ select public.link_fix_say(job, fix, (select version from public.link_fixes where id = fix), says, words, d) $f$;
create function pg_temp.fix(job uuid, fix uuid) returns jsonb language sql as $f$ select e from jsonb_array_elements(public.link_job(job)->'fixes') e where e->>'id' = fix::text $f$;
create function pg_temp.page(job uuid, whose text) returns jsonb language sql as $f$ select e from jsonb_array_elements(public.link_days(job)->'pages') e where e->>'done' like whose limit 1 $f$;
create function pg_temp.seat(who text, job uuid) returns uuid language sql as $f$ select s.id from public.link_seats s join public.link_people p on p.company_id = s.company_id where p.user_id = pg_temp.who(who) and s.job_id = job and s.status = 'active' $f$;

do $$
declare job uuid; other_job uuid; r jsonb; c text; k text; v text; ids jsonb := '{}'; item uuid; want text; got text; t text; f record; code text; n integer; s_pour uuid; s_steel uuid; s_truck uuid; s_haul uuid; s_city uuid; seats jsonb; old_row jsonb; other_item uuid; first_one uuid; second_one uuid; companies text[] := array['run', 'pour', 'steel']; kinds jsonb := '{"mat": "material", "work": "work", "date": "deadline"}';
begin
  -- 1. No way around the functions: not one table or helper can be reached with the roles a browser has.
  for t in select c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname like 'link\_%' loop
    if not (select relrowsecurity from pg_class where oid = ('public.' || t)::regclass) then raise exception 'row security is off on %', t; end if;
    if exists (select 1 from pg_policies where schemaname = 'public' and tablename = t) then raise exception 'a rule opens %', t; end if;
    foreach c in array array['anon', 'authenticated'] loop
      perform pg_temp.role_fails(c, format('select count(*) from public.%I', t)), pg_temp.role_fails(c, format('delete from public.%I where true', t)), pg_temp.role_fails(c, format('insert into public.%I default values', t));
    end loop;
  end loop;
  select count(*) into n from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname like 'link\_%'; perform pg_temp.is('number of tables', n::text, '17');
  for f in select p.oid, p.proname, p.prosecdef, p.proconfig from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname ~ '(^|_)link(_|$)' and p.proname ~ '^(link_|nxq_link_|owner_link|owner_save_link|owner_answer_link)' loop
    if has_function_privilege('anon', f.oid, 'execute') then raise exception 'a visitor may call %', f.proname; end if;
    if has_function_privilege('authenticated', f.oid, 'execute') <> (f.proname not like 'nxq\_%') then raise exception 'wrong rights on %', f.proname; end if;
    if not coalesce(f.proconfig::text like '%search_path=public%', false) then raise exception 'no fixed search path on %', f.proname; end if;
  end loop;

  -- 2. Off after applying, for everybody.
  perform pg_temp.as_user('run'); perform pg_temp.is('off', public.link_me()::text, '{"on": false}');
  perform pg_temp.must_fail('select public.link_start_company(''Run'', ''Ria'')', 'not open yet');
  perform pg_temp.must_fail('select public.link_jobs()', 'not open yet');
  perform pg_temp.must_fail('select public.owner_save_link(true)', 'Owner access'); perform pg_temp.must_fail('select public.owner_link()', 'Owner access'); perform pg_temp.must_fail('select public.owner_link_waiting()', 'Owner access'); perform pg_temp.must_fail('select public.owner_answer_link(gen_random_uuid(), now(), 1, ''x'')', 'Owner access');
  perform pg_temp.as_user(null); perform pg_temp.must_fail('select public.link_me()', 'sign in');
  perform pg_temp.as_user('platform'); perform public.owner_save_link(true);

  -- 3. Companies. Joining is free, running a job is not included until the owner says how many.
  perform pg_temp.must_fail('select public.link_start_company(''Terium'', ''Boss'')', 'owner login');
  perform pg_temp.as_user('unproven'); perform pg_temp.must_fail('select public.link_start_company(''U'', ''U'')', 'Confirm your email');
  perform pg_temp.as_user('nobody'); perform pg_temp.is('no company', public.link_me()->>'company', null); perform pg_temp.must_fail('select public.link_jobs()', 'does not belong');
  perform pg_temp.as_user('run'); perform pg_temp.must_fail('select public.link_start_company(''<b>'', ''Ria'')', 'without <'); perform pg_temp.must_fail('select public.link_start_company(null, null)', 'without <');
  perform public.link_start_company('Run', 'Ria'); perform pg_temp.must_fail('select public.link_start_company(''Run 2'', ''Ria'')', 'already belongs');
  perform pg_temp.must_fail('select public.link_save_job(null, ''{"name": "Bridge"}'')', 'not part of your plan');
  perform pg_temp.as_user('outside'); perform public.link_start_company('Outside', 'Olu');
  perform pg_temp.as_user('platform'); perform public.owner_save_link(null, (select id from public.link_companies where name in ('Run')), 1); perform public.owner_save_link(null, (select id from public.link_companies where name = 'Outside'), 1);
  perform pg_temp.must_fail('select public.owner_save_link(null, gen_random_uuid(), 1)', 'not found'); perform pg_temp.must_fail(format('select public.owner_save_link(null, %L, -1)', (select id from public.link_companies limit 1)), '0 to 1000');
  perform pg_temp.as_user('run'); job := public.link_save_job(null, '{"name": "Bridge", "place": "Pier 4", "starts_on": "2027-01-04", "ends_on": "2027-06-30"}');
  perform pg_temp.must_fail('select public.link_save_job(null, ''{"name": "Second"}'')', 'Finish one first');
  perform pg_temp.must_fail(format('select public.link_save_job(%L, ''{"ends_on": "2026-01-01"}'')', job), 'check the name and the dates');
  perform pg_temp.must_fail(format('select public.link_save_job(%L, ''{"company_id": "%s"}'')', job, gen_random_uuid()), 'cannot change this');
  perform pg_temp.as_user('outside'); other_job := public.link_save_job(null, '{"name": "Secret tower"}');
  perform public.link_save('material', other_job, null, '{"name": "mat.outside.job"}');

  -- 4. Invitations: one use, one address, the right company, no code left lying around.
  s_pour := pg_temp.joins('pour', 'run', job, 'partner', 'Pour'); s_steel := pg_temp.joins('steel', 'run', job, 'partner', 'Steel');
  s_haul := pg_temp.joins('haul', 'run', job, 'supplier', 'Haul'); s_city := pg_temp.joins('city', 'run', job, 'viewer', 'City');
  s_truck := pg_temp.joins('truck', 'pour', job, 'supplier', 'Truck');
  perform pg_temp.as_user('pour'); foreach t in array array['partner', 'viewer', 'runner'] loop perform pg_temp.must_fail(format('select public.link_invite_company(%L, ''X'', ''x@synthetic.invalid'', %L)', job, t), case t when 'runner' then 'Choose what' else 'Only the company that runs' end); end loop;
  foreach t in array array['truck', 'city', 'steel'] loop perform pg_temp.as_user(t); if t <> 'steel' then perform pg_temp.must_fail(format('select public.link_invite_company(%L, ''X'', ''x@synthetic.invalid'', ''supplier'')', job), 'Only the company that runs'); end if; end loop;
  perform pg_temp.as_user('outside'); perform pg_temp.must_fail(format('select public.link_invite_company(%L, ''Me'', ''link-outside@synthetic.invalid'', ''partner'')', job), 'not found');
  perform pg_temp.as_user('run'); r := public.link_invite_company(job, 'Late', 'link-newbie@synthetic.invalid', 'partner'); code := r->>'code';
  if exists (select 1 from public.link_invites i where i::text like '%' || code || '%') or exists (select 1 from public.link_events e where e::text like '%' || code || '%' or e::text like '%newbie%') then raise exception 'the code or the address is kept in plain words'; end if;
  perform pg_temp.as_user('outside'); perform pg_temp.must_fail(format('select public.link_accept(%L)', code), 'another email address'); perform pg_temp.must_fail(format('select public.link_read_invite(%L)', code), 'another email address');
  perform pg_temp.is('taking back the invitation of another company', public.link_cancel_invite((r->>'id')::uuid)::text, 'false');
  perform pg_temp.must_fail(format('select public.link_new_code(%L, ''link-outside@synthetic.invalid'')', r->>'seat_id'), 'not found');
  perform pg_temp.as_user('pour'); perform pg_temp.must_fail(format('select public.link_new_code(%L, ''link-pour@synthetic.invalid'')', r->>'seat_id'), 'not found');
  perform pg_temp.is('address of an invitation to others', (public.link_job(job)::text like '%newbie%')::text, 'false');
  perform pg_temp.as_user('newbie'); perform pg_temp.must_fail('select public.link_accept(''nonsense'')', 'run out'); perform pg_temp.must_fail('select public.link_accept(null)', 'run out');
  perform pg_temp.is('what an invitation says', public.link_read_invite(code)->>'job', 'Bridge');
  update public.link_invites set expires_at = now() - interval '1 second' where id = (r->>'id')::uuid; perform pg_temp.must_fail(format('select public.link_accept(%L)', code), 'run out');
  perform pg_temp.as_user('run'); code := public.link_new_code((r->>'seat_id')::uuid, 'link-newbie@synthetic.invalid')->>'code'; perform public.link_cancel_invite((select id from public.link_invites where seat_id = (r->>'seat_id')::uuid));
  perform pg_temp.as_user('newbie'); perform pg_temp.must_fail(format('select public.link_accept(%L)', code), 'run out');
  if exists (select 1 from public.link_seats where id = (r->>'seat_id')::uuid) then raise exception 'a line stays behind for an invitation that was taken back'; end if;
  -- A colleague: joins the company, no job of its own, and cannot do what a lead does.
  perform pg_temp.as_user('run'); code := public.link_invite_person('Mo', 'link-runmate@synthetic.invalid')->>'code'; perform pg_temp.as_user('runmate'); perform public.link_accept(code);
  perform pg_temp.must_fail(format('select public.link_accept(%L)', code), 'run out');
  foreach t in array array[format('select public.link_invite_company(%L, ''X'', ''x@synthetic.invalid'', ''partner'')', job), 'select public.link_invite_person(''X'', ''x@synthetic.invalid'')', 'select public.link_save_company(''Mine'')', format('select public.link_save_job(%L, ''{"name": "x"}'')', job),
    format('select public.link_leave_job(%L, %L)', job, s_pour), format('select public.link_remove_person(%L)', (select id from public.link_people where user_id = pg_temp.who('run'))), format('select public.link_set_role(%L, ''lead'')', (select id from public.link_people where user_id = pg_temp.who('runmate')))] loop
    perform pg_temp.must_fail(t, 'Only a lead'); end loop;
  perform pg_temp.is('colleague sees no addresses', public.link_me()->>'invited', '[]');

  -- 5. One line of every kind, for every company, for every audience, each with a private note and cost.
  foreach c in array companies loop
    perform pg_temp.as_user(c);
    for k in select jsonb_object_keys(kinds) loop foreach v in array array['job', 'runner', 'own'] loop
      item := public.link_save(kinds->>k, job, null, jsonb_build_object('name', k || '.' || c || '.' || v, 'seen_by', v) || case when k = 'date' then '{"due_on": "2027-03-01"}'::jsonb else '{}'::jsonb end);
      ids := ids || jsonb_build_object(k || '.' || c || '.' || v, item);
      perform public.link_save_note(kinds->>k, job, item, 'note.' || c || '.' || v, 777.25);
    end loop; end loop;
  end loop;
  -- What goes to a supplier: one of Pour's, for the job; one of Run's, private.
  perform pg_temp.as_user('pour'); perform public.link_save('material', job, (ids->>'mat.pour.job')::uuid, jsonb_build_object('supplier_id', s_truck, 'status', 'ordered'));
  perform pg_temp.as_user('run'); perform public.link_save('material', job, (ids->>'mat.run.own')::uuid, jsonb_build_object('supplier_id', s_haul));
  -- Others may write their own note at a shared line.
  perform pg_temp.as_user('steel'); perform public.link_save_note('material', job, (ids->>'mat.pour.job')::uuid, 'note.steel.job', null);
  perform pg_temp.as_user('truck'); perform public.link_save_note('material', job, (ids->>'mat.pour.job')::uuid, 'note.truck.job', 5);

  -- 6. THE WALL. Exactly these markers and no others, in everything a login can get.
  foreach c in array companies loop
    select string_agg(m, ' ' order by m) into want from (
      select k2 || '.' || c2 || '.' || v2 as m from unnest(array['mat', 'work', 'date', 'note']) k2, unnest(companies) c2, unnest(array['job', 'runner', 'own']) v2
      where c2 = c or (k2 <> 'note' and (v2 = 'job' or (c = 'run' and v2 = 'runner')))) x;
    perform pg_temp.is('what ' || c || ' sees', pg_temp.marks(pg_temp.all_of(c, job)), want);
  end loop;
  select string_agg(m, ' ' order by m) into want from (select k2 || '.' || c2 || '.' || v2 as m from unnest(array['mat', 'work', 'date', 'note']) k2, unnest(companies) c2, unnest(array['job', 'runner', 'own']) v2 where c2 = 'run' or (k2 <> 'note' and v2 <> 'own')) x;
  perform pg_temp.is('what a colleague at run sees', pg_temp.marks(pg_temp.all_of('runmate', job)), want);
  perform pg_temp.is('what a supplier of pour sees', pg_temp.marks(pg_temp.all_of('truck', job)), 'mat.pour.job note.truck.job');
  perform pg_temp.is('what a supplier of run sees', pg_temp.marks(pg_temp.all_of('haul', job)), 'mat.run.own');
  perform pg_temp.is('what a viewer sees', pg_temp.marks(pg_temp.all_of('city', job)), 'date.pour.job date.run.job date.steel.job');
  -- Costs: only the writer's own.
  perform pg_temp.is('costs for a viewer', (pg_temp.all_of('city', job) like '%777.25%')::text, 'false'); perform pg_temp.is('costs for a supplier', (pg_temp.all_of('truck', job) like '%777.25%')::text, 'false');
  if exists (select 1 from public.link_events e where e::text ~ '777\.25|note\.') then raise exception 'a note or a cost is in the record'; end if;
  -- Nobody finds the other company's job, and it does not show in any list.
  foreach c in array array['run', 'runmate', 'pour', 'steel', 'truck', 'haul', 'city'] loop
    if pg_temp.all_of(c, job) ~ 'Secret|Outside|outside' then raise exception '% can tell that another job exists', c; end if;
    foreach t in array array['select public.link_job(%L)', 'select public.link_history(%L)', 'select public.link_save(''material'', %L, null, ''{"name": "x"}'')', 'select public.link_leave_job(%L)', 'select public.link_save_seat(%L, gen_random_uuid(), ''{}'')'] loop
      perform pg_temp.must_fail(format(t, other_job), case when c = 'runmate' and t like '%leave%' then 'not found' else 'not found' end);
      perform pg_temp.must_fail(format(t, gen_random_uuid()), 'This job was not found'); end loop;
  end loop;
  foreach c in array array['outside', 'nobody', 'platform'] loop perform pg_temp.as_user(c);
    foreach t in array array['select public.link_job(%L)', 'select public.link_history(%L)', 'select public.link_save(''deadline'', %L, null, ''{"name": "x", "due_on": "2027-01-01"}'')', 'select public.link_remove(''material'', %L, gen_random_uuid())'] loop
      perform pg_temp.must_fail(format(t, job), case c when 'outside' then 'This job was not found' else 'does not belong' end); end loop; end loop;
  -- Using a line of this job through a job of one's own.
  perform pg_temp.as_user('outside');
  perform pg_temp.must_fail(format('select public.link_save(''material'', %L, %L, ''{"name": "x"}'')', other_job, ids->>'mat.run.job'), 'not found'); perform pg_temp.must_fail(format('select public.link_remove(''material'', %L, %L)', other_job, ids->>'mat.run.job'), 'not found');
  perform pg_temp.must_fail(format('select public.link_save_note(''material'', %L, %L, ''x'')', other_job, ids->>'mat.run.job'), 'not found');
  perform pg_temp.must_fail(format('select public.link_save(''material'', %L, null, ''{"name": "x", "supplier_id": "%s"}'')', other_job, s_haul), 'not on the job'); perform pg_temp.must_fail(format('select public.link_save(''work'', %L, null, ''{"name": "x", "waits_for": "%s"}'')', other_job, ids->>'mat.run.job'), 'not on the job');
  perform pg_temp.must_fail(format('select public.link_save(''material'', %L, null, ''{"name": "x", "holds_up": "%s"}'')', other_job, ids->>'work.run.job'), 'not on the job'); perform pg_temp.must_fail(format('select public.link_save(''deadline'', %L, null, ''{"name": "x", "due_on": "2027-01-01", "after_id": "%s"}'')', other_job, ids->>'date.run.job'), 'not on the job');

  -- 7. Who knows which company is on the job.
  select string_agg(e->>'name', ',' order by e->>'name') into got from jsonb_array_elements((select public.link_job(job) from (select pg_temp.as_user('run')) x)->'companies') e; perform pg_temp.is('companies for run', got, 'City,Haul,Pour,Run,Steel,Truck');
  perform pg_temp.as_user('pour'); select string_agg(e->>'name', ',' order by e->>'name') into got from jsonb_array_elements(public.link_job(job)->'companies') e; perform pg_temp.is('companies for pour', got, 'Pour,Run,Steel,Truck');
  perform pg_temp.as_user('steel'); select string_agg(e->>'name', ',' order by e->>'name') into got from jsonb_array_elements(public.link_job(job)->'companies') e; perform pg_temp.is('companies for steel', got, 'Pour,Run,Steel');
  perform pg_temp.is('steel learns of a supplier', (pg_temp.all_of('steel', job) ~ 'Truck|Haul|City')::text, 'false'); perform pg_temp.is('steel gets the id of a supplier', (pg_temp.all_of('steel', job) like '%' || s_truck || '%')::text, 'false');
  perform pg_temp.as_user('truck'); select string_agg(e->>'name', ',' order by e->>'name') into got from jsonb_array_elements(public.link_job(job)->'companies') e; perform pg_temp.is('companies for truck', got, 'Pour,Run,Truck');
  perform pg_temp.as_user('city'); select string_agg(e->>'name', ',' order by e->>'name') into got from jsonb_array_elements(public.link_job(job)->'companies') e; perform pg_temp.is('companies for city', got, 'City,Run');
  perform pg_temp.is('city gets names of companies at a date', (pg_temp.all_of('city', job) ~ 'Pour|Steel|Truck|Haul')::text, 'false');

  -- 8. Changing. Every login against every line: only the owner of the line and the one that runs the job, and only what they can see.
  foreach c in array array['run', 'pour', 'steel', 'truck', 'haul', 'city'] loop perform pg_temp.as_user(c);
    for t, item in select key, value::uuid from jsonb_each_text(ids) loop
      k := kinds->>split_part(t, '.', 1); v := split_part(t, '.', 3);
      want := case when split_part(t, '.', 2) = c or (c = 'run' and v <> 'own') then 'yes' else 'no' end;
      begin perform public.link_save(k, job, item, jsonb_build_object('name', t)); got := 'yes';
      exception when others then if sqlerrm !~ 'not found|can only look|Only the company|cannot change this' then raise exception 'odd refusal for % at %: %', c, t, sqlerrm; end if; got := 'no'; end;
      perform pg_temp.is(c || ' changes ' || t, got, want);
      if want = 'no' then
        begin perform public.link_remove(k, job, item); raise exception '% removed %', c, t; exception when no_data_found or insufficient_privilege then null; end;
      end if;
      if t !~ ('\.' || c || '\.') then begin perform public.link_save(k, job, item, '{"seen_by": "job"}'); raise exception '% opened % to everybody', c, t; exception when no_data_found or insufficient_privilege then null; end; end if;
      foreach got in array array['company_id', 'job_id', 'id', 'created_at', 'nonsense'] loop begin perform public.link_save(k, job, item, jsonb_build_object(got, gen_random_uuid())); raise exception '% moved % with %', c, t, got; exception when no_data_found or insufficient_privilege then null; end; end loop;
    end loop;
  end loop;
  perform pg_temp.as_user('truck'); perform pg_temp.must_fail(format('select public.link_save(''material'', %L, null, ''{"name": "x"}'')', job), 'can only look');
  item := (ids->>'mat.pour.job')::uuid;
  perform public.link_save('material', job, item, '{"status": "on_the_way", "left_from": "Yard 2", "miles": "41.5", "arrives_at": "2027-02-01T15:00:00Z", "arrives_guess": true}');
  perform pg_temp.is('steel learns of a supplier from what it did', (pg_temp.all_of('steel', job) ~ 'Truck|Haul|City')::text, 'false'); perform pg_temp.as_user('truck');
  foreach t in array array['on_site', 'used', 'returned', 'needed'] loop perform pg_temp.must_fail(format('select public.link_save(''material'', %L, %L, ''{"status": "%s"}'')', job, item, t), 'on the site says'); end loop;
  foreach t in array array['name', 'amount', 'needed_by', 'spot', 'supplier_id', 'holds_up', 'seen_by'] loop perform pg_temp.must_fail(format('select public.link_save(''material'', %L, %L, ''{"%s": null}'')', job, item, t), 'cannot change this'); end loop;
  perform pg_temp.as_user('run'); perform pg_temp.is('run sees where it is', (select e->>'miles' from jsonb_array_elements(public.link_job(job)->'materials') e where e->>'id' = item::text), '41.5');
  -- Two people at once, wrong values, dates that wait for each other.
  n := (select version from public.link_materials where id = item); perform public.link_save('material', job, item, jsonb_build_object('spot', 'Gate 1', 'version', n)); perform pg_temp.must_fail(format('select public.link_save(''material'', %L, %L, ''{"spot": "Gate 2", "version": %s}'')', job, item, n), 'a moment ago');
  foreach t in array array['{"name": "<script>"}', '{"name": ""}', '{"needed_by": "soon"}', '{"miles": "-1"}', '{"miles": "99999999999"}', '{"status": "lost"}', '{"supplier_id": "x"}', '{"seen_by": "world"}', '{"name": {"a": 1}}', '{"needed_by": "2027-02-31"}'] loop perform pg_temp.must_fail(format('select public.link_save(''material'', %L, %L, %L)', job, ids->>'mat.run.job', t), 'Please check'); end loop;
  foreach t in array array['[]', 'null', '"x"'] loop perform pg_temp.must_fail(format('select public.link_save(''material'', %L, %L, %L)', job, item, t), 'Nothing to save'); end loop;
  perform pg_temp.must_fail(format('select public.link_save(''people'', %L, null, ''{}'')', job), 'not something to save');
  perform public.link_save('deadline', job, (ids->>'date.run.runner')::uuid, jsonb_build_object('after_id', ids->>'date.run.job')); perform pg_temp.must_fail(format('select public.link_save(''deadline'', %L, %L, ''{"after_id": "%s"}'')', job, ids->>'date.run.job', ids->>'date.run.runner'), 'wait for each other');
  -- Pointing at something is no way to find out that it exists, and a link to something hidden is not shown.
  perform pg_temp.as_user('steel'); perform pg_temp.must_fail(format('select public.link_save(''work'', %L, null, ''{"name": "x", "waits_for": "%s"}'')', job, ids->>'mat.pour.own'), 'not on the job'); perform pg_temp.must_fail(format('select public.link_save(''material'', %L, null, ''{"name": "x", "supplier_id": "%s"}'')', job, s_truck), 'not on the job');
  perform pg_temp.as_user('pour'); perform public.link_save('work', job, (ids->>'work.pour.job')::uuid, jsonb_build_object('waits_for', ids->>'mat.pour.own'));
  perform public.link_save('work', job, (ids->>'work.pour.job')::uuid, jsonb_build_object('due_id', ids->>'date.pour.own', 'after_id', ids->>'work.pour.own'));
  foreach c in array array['run', 'steel'] loop if pg_temp.all_of(c, job) ~ ((ids->>'date.pour.own') || '|' || (ids->>'work.pour.own')) then raise exception '% gets the id of a private date or work', c; end if; end loop;
  foreach c in array array['run', 'steel'] loop if pg_temp.all_of(c, job) like '%' || (ids->>'mat.pour.own') || '%' then raise exception '% gets the id of a private line', c; end if; end loop;

  -- 9. The record. Hiding a line hides its past; opening one does not tell what it was called before.
  perform pg_temp.as_user('steel'); item := public.link_save('work', job, null, '{"name": "Quiet plan", "seen_by": "own"}'); perform public.link_save('work', job, item, '{"name": "Loud plan", "seen_by": "job"}');
  perform pg_temp.is('old private name', (pg_temp.all_of('pour', job) like '%Quiet plan%')::text, 'false'); perform pg_temp.is('new shared name', (pg_temp.all_of('pour', job) like '%Loud plan%')::text, 'true');
  perform pg_temp.as_user('steel'); perform public.link_save('work', job, item, '{"seen_by": "runner"}'); perform pg_temp.is('hidden again, for pour', (pg_temp.all_of('pour', job) like '%Loud plan%')::text, 'false'); perform pg_temp.is('hidden again, for run', (pg_temp.all_of('run', job) like '%Loud plan%')::text, 'true');
  perform pg_temp.as_user('run'); perform public.link_save('work', job, item, '{"people": 4}'); perform pg_temp.as_user('steel'); r := public.link_history(job)->0; perform pg_temp.is('who changed it', r->>'company', 'Run'); perform pg_temp.is('what changed', r->'changes'->0->>'to', '4');
  perform public.link_remove('work', job, item); perform pg_temp.is('removed stays hidden for pour', (pg_temp.all_of('pour', job) like '%Loud plan%')::text, 'false');
  perform pg_temp.as_user('truck'); perform pg_temp.is('record for a supplier', public.link_history(job)::text, '[]'); perform pg_temp.as_user('city'); perform pg_temp.is('record for a viewer', public.link_history(job)::text, '[]');
  -- A line at the top of a company.
  perform pg_temp.as_user('pour'); perform public.link_save_seat(job, s_pour, '{"contact_name": "Pat", "contact_phone": "+1 555 0100"}'); perform pg_temp.must_fail(format('select public.link_save_seat(%L, %L, ''{"does": "x"}'')', job, s_steel), 'Only the company itself'); perform pg_temp.must_fail(format('select public.link_save_seat(%L, %L, ''{"does": "x"}'')', job, s_haul), 'not found');
  foreach t in array array['side', 'status', 'company_id', 'invited_by', 'name'] loop perform pg_temp.must_fail(format('select public.link_save_seat(%L, %L, ''{"%s": "runner"}'')', job, s_pour, t), 'cannot change this'); end loop;
  perform pg_temp.as_user('run'); perform pg_temp.must_fail(format('select public.link_save_seat(%L, %L, ''{"contact_phone": "+1 555 0199"}'')', job, s_pour), 'cannot change this');
  perform public.link_save_seat(job, (select id from public.link_seats where job_id = job and side = 'runner'), '{"contact_phone": "+1 555 0177"}');
  perform pg_temp.is('phones for a viewer', (pg_temp.all_of('city', job) ~ '555 01')::text, 'false'); perform pg_temp.is('phone of its customer for a supplier', (pg_temp.all_of('truck', job) like '%555 0100%')::text, 'true');

  -- 9b. Running late. Every message carries a marker too: whoever sees the line gets it, nobody else.
  foreach c in array companies loop perform pg_temp.as_user(c);
    for k in select jsonb_object_keys(kinds) loop foreach v in array array['job', 'runner', 'own'] loop
      perform public.link_say_late(kinds->>k, job, (ids->>(k || '.' || c || '.' || v))::uuid, '{}', 'late.' || c || '.' || v || k);
    end loop; end loop;
  end loop;
  foreach c in array array['run', 'pour', 'steel', 'truck', 'haul', 'city'] loop
    select coalesce(string_agg(m, ' ' order by m), '') into want from (select 'late.' || c2 || '.' || v2 || k2 as m from unnest(array['mat', 'work', 'date']) k2, unnest(companies) c2, unnest(array['job', 'runner', 'own']) v2
      where case c when 'truck' then c2 = 'pour' and v2 = 'job' and k2 = 'mat' when 'haul' then c2 = 'run' and v2 = 'own' and k2 = 'mat' when 'city' then v2 = 'job' and k2 = 'date' else c2 = c or v2 = 'job' or (c = 'run' and v2 = 'runner') end) x;
    select coalesce(string_agg(distinct m[1], ' ' order by m[1]), '') into got from regexp_matches(pg_temp.all_of(c, job), '(late\.[a-z]+\.[a-z]+)', 'g') m;
    perform pg_temp.is('late messages for ' || c, got, want);
  end loop;
  perform pg_temp.is('viewer learns who says it', (pg_temp.all_of('city', job) ~ 'Pour|Steel|Truck|Haul')::text, 'false');
  -- Who may say it: the same as who may change the line. Not for something finished, not for an earlier day, only days.
  item := (ids->>'mat.pour.job')::uuid;
  perform pg_temp.as_user('steel'); perform pg_temp.must_fail(format('select public.link_say_late(''material'', %L, %L, ''{}'', ''x'')', job, item), 'Only the company it belongs to'); perform pg_temp.must_fail(format('select public.link_say_late(''material'', %L, %L, ''{}'', ''x'')', job, ids->>'mat.pour.own'), 'not found');
  perform pg_temp.as_user('city'); perform pg_temp.must_fail(format('select public.link_say_late(''deadline'', %L, %L, ''{}'')', job, ids->>'date.run.job'), 'can only look'); perform pg_temp.must_fail(format('select public.link_got_it(%L, %L, now())', job, ids->>'date.run.job'), 'can only look');
  perform pg_temp.as_user('outside'); perform pg_temp.must_fail(format('select public.link_say_late(''material'', %L, %L, ''{}'')', job, item), 'job was not found'); perform pg_temp.must_fail(format('select public.link_say_late(''material'', %L, %L, ''{}'')', other_job, item), 'not found'); perform pg_temp.must_fail(format('select public.link_got_it(%L, %L, now())', other_job, item), 'is gone');
  perform pg_temp.as_user('truck'); perform pg_temp.must_fail(format('select public.link_say_late(''material'', %L, %L, ''{"name": "x"}'')', job, item), 'cannot change this'); perform pg_temp.must_fail(format('select public.link_say_late(''material'', %L, %L, ''{"status": "on_site"}'')', job, item), 'cannot change this');
  perform pg_temp.must_fail(format('select public.link_say_late(''material'', %L, %L, ''{"arrives_at": "2027-02-01T14:00:00Z"}'')', job, item), 'not later'); perform pg_temp.must_fail(format('select public.link_say_late(''material'', %L, %L, ''{}'', ''<b>'')', job, item), 'The reason'); perform pg_temp.must_fail(format('select public.link_say_late(''material'', %L, %L, ''{}'', repeat(''x'', 301))', job, item), 'The reason'); perform pg_temp.must_fail(format('select public.link_say_late(''people'', %L, %L, ''{}'')', job, item), 'not something');
  perform pg_temp.must_fail(format('select public.link_say_late(''material'', %L, %L, ''{"arrives_at": "2027-02-09T14:00:00Z", "version": 1}'')', job, item), 'a moment ago');
  -- A supplier says it. Its customer's partner reads the news and not who the supplier is; the first day stays the one it is compared with.
  perform public.link_say_late('material', job, item, '{"arrives_at": "2027-02-01T18:00:00Z"}', 'Flat tire'); perform public.link_say_late('material', job, item, '{"arrives_at": "2027-02-02T09:00:00Z"}', 'Two flat tires');
  perform pg_temp.is('one message per line', (select count(*) from public.link_late_news where item_id = item)::text, '1');
  perform pg_temp.as_user('steel'); r := (select e from jsonb_array_elements(public.link_job(job)->'late') e where e->>'item_id' = item::text);
  perform pg_temp.is('news for a partner', concat_ws('|', r->>'why', (r->'was'->>'arrives_at')::timestamptz at time zone 'utc', r->>'day_open', coalesce(r->>'company', 'nobody'), r->>'for_us'), 'Two flat tires|2027-02-01 15:00:00|false|nobody|false');
  perform pg_temp.is('steel learns of a supplier from a message', (pg_temp.all_of('steel', job) ~ 'Truck|Haul|City')::text, 'false'); perform pg_temp.is('the record says it', (select e->>'what' || ' ' || coalesce(e->>'company', 'nobody') || (e->>'person' is null)::text from jsonb_array_elements(public.link_history(job)) e where e->>'item_id' = item::text limit 1), 'late nobodytrue');
  perform pg_temp.is('and why', (select e->'changes'->-1->>'to' from jsonb_array_elements(public.link_history(job)) e where e->>'item_id' = item::text limit 1), 'Two flat tires');
  -- What waits for it makes it news for a company, step by step, but never through a line it cannot see.
  perform pg_temp.as_user('pour'); perform public.link_save('work', job, (ids->>'work.pour.runner')::uuid, jsonb_build_object('waits_for', item)); perform pg_temp.as_user('run'); perform public.link_save('work', job, (ids->>'work.run.job')::uuid, jsonb_build_object('after_id', ids->>'work.pour.runner', 'due_id', ids->>'date.run.job'));
  perform pg_temp.as_user('steel'); perform public.link_save('deadline', job, (ids->>'date.steel.job')::uuid, jsonb_build_object('after_id', ids->>'date.run.job')); perform pg_temp.is('through a hidden line', (select e->>'for_us' from jsonb_array_elements(public.link_job(job)->'late') e where e->>'item_id' = item::text), 'false');
  perform pg_temp.is('hidden line named', ((select e from jsonb_array_elements(public.link_job(job)->'work') e where e->>'id' = ids->>'work.run.job')->>'after_id'), null);
  perform pg_temp.as_user('pour'); perform public.link_save('work', job, (ids->>'work.pour.runner')::uuid, '{"seen_by": "job"}'); perform pg_temp.as_user('steel'); perform pg_temp.is('material, work, work, date, date', (select e->>'for_us' from jsonb_array_elements(public.link_job(job)->'late') e where e->>'item_id' = item::text), 'true');
  n := (select e->>'late_news' from jsonb_array_elements(public.link_jobs()) e where e->>'id' = job::text)::integer;
  -- "Got it" is for the message that was on the screen, counts once, and shows only names one may know.
  perform pg_temp.must_fail(format('select public.link_got_it(%L, %L, now() - interval ''1 day'')', job, item), 'newer news'); perform pg_temp.must_fail(format('select public.link_got_it(%L, %L, null)', job, item), 'newer news'); perform pg_temp.must_fail(format('select public.link_got_it(%L, %L, now())', job, ids->>'mat.pour.own'), 'is gone');
  perform public.link_got_it(job, item, (select said_at from public.link_late_news where item_id = item)); perform public.link_got_it(job, item, (select said_at from public.link_late_news where item_id = item));
  perform pg_temp.is('one less to read', (select e->>'late_news' from jsonb_array_elements(public.link_jobs()) e where e->>'id' = job::text), (n - 1)::text);
  foreach c in array array['truck', 'pour', 'run'] loop perform pg_temp.as_user(c); perform public.link_got_it(job, item, (select said_at from public.link_late_news where item_id = item)); end loop;
  foreach c in array array['run', 'pour', 'steel', 'truck'] loop perform pg_temp.as_user(c); perform pg_temp.is(c || ' sees who knows', (select (e->'got_by')::text || (e->>'got') from jsonb_array_elements(public.link_job(job)->'late') e where e->>'item_id' = item::text), case c when 'truck' then '["Pour", "Run"]false' else '["Pour", "Run", "Steel"]true' end); end loop;
  perform pg_temp.as_user('truck'); perform public.link_say_late('material', job, item, '{}', 'Truck is stuck'); perform pg_temp.is('newer news is unread again', (select x.got::text || x.day_open::text from public.link_late_news x where item_id = item), '{}true');
  -- It goes by itself: a new day that is known, on time again, finished, more people, another supplier, removed.
  perform public.link_save('material', job, item, '{"left_from": "Yard 3"}'); perform pg_temp.is('still open', (select day_open::text from public.link_late_news where item_id = item), 'true');
  perform public.link_save('material', job, item, '{"arrives_at": "2027-02-03T09:00:00Z"}'); perform pg_temp.is('now a day is known', (select day_open::text from public.link_late_news where item_id = item), 'false');
  perform public.link_save('material', job, item, '{"arrives_at": "2027-02-01T15:00:00Z"}'); perform pg_temp.is('on time again', (select count(*)::text from public.link_late_news where item_id = item), '0');
  perform public.link_say_late('material', job, item, '{}'); perform public.link_save('material', job, item, '{"left_from": "Yard 4"}'); perform pg_temp.is('no new day yet, another field saved', (select day_open::text from public.link_late_news where item_id = item), 'true');
  perform public.link_say_late('material', job, item, '{"arrives_at": "2027-02-05T15:00:00Z"}'); perform pg_temp.as_user('pour'); perform public.link_save('material', job, item, '{"supplier_id": null}'); perform pg_temp.is('another supplier', (select count(*)::text from public.link_late_news where item_id = item), '0');
  perform public.link_say_late('material', job, item, '{"arrives_at": "2027-02-06T15:00:00Z"}'); perform public.link_save('material', job, item, '{"status": "on_site"}'); perform pg_temp.is('it is here', (select count(*)::text from public.link_late_news where item_id = item), '0'); perform pg_temp.must_fail(format('select public.link_say_late(''material'', %L, %L, ''{}'')', job, item), 'done already');
  perform public.link_save('material', job, item, jsonb_build_object('supplier_id', s_truck, 'status', 'on_the_way'));
  item := public.link_save('work', job, null, '{"name": "Finish", "seen_by": "own", "starts_on": "2027-03-01", "ends_on": "2027-03-03"}'); perform pg_temp.must_fail(format('select public.link_say_late(''work'', %L, %L, ''{"starts_on": "2027-03-01"}'')', job, item), 'not later'); perform pg_temp.must_fail(format('select public.link_say_late(''work'', %L, %L, ''{"ends_on": "2027-02-01"}'')', job, item), 'Please check');
  perform public.link_say_late('work', job, item, '{"ends_on": "2027-03-05"}', 'Our own trouble'); perform public.link_save('work', job, item, '{"seen_by": "job"}'); perform pg_temp.is('a private reason after opening the line', (pg_temp.all_of('run', job) like '%Our own trouble%')::text, 'false');
  perform pg_temp.as_user('pour'); perform public.link_say_late('work', job, item, '{"ends_on": "2027-03-08"}'); perform public.link_remove('work', job, item); perform pg_temp.is('removed', (select count(*)::text from public.link_late_news where item_id = item), '0');
  perform pg_temp.must_fail(format('select public.link_save(''work'', %L, %L, ''{"after_id": "%s"}'')', job, ids->>'work.pour.runner', ids->>'work.run.job'), 'wait for each other'); perform pg_temp.must_fail(format('select public.link_save(''work'', %L, %L, ''{"after_id": "%s"}'')', job, ids->>'work.pour.job', ids->>'work.pour.job'), 'wait for each other');
  foreach t in array array['after_id', 'due_id'] loop perform pg_temp.must_fail(format('select public.link_save(''work'', %L, null, ''{"name": "x", "%s": "%s"}'')', job, t, ids->>(case t when 'after_id' then 'work' else 'date' end || '.steel.own')), 'not on the job'); end loop;
  perform pg_temp.as_user('steel'); perform public.link_save('deadline', job, (ids->>'date.steel.job')::uuid, '{"after_id": null}'); perform pg_temp.as_user('pour'); perform public.link_save('work', job, (ids->>'work.pour.runner')::uuid, '{"seen_by": "runner"}');

  -- 9c. Signing for what came. Whoever takes it signs, never the one that brings it; what was wrong is not for the other partners.
  item := (ids->>'mat.pour.job')::uuid; other_item := (ids->>'mat.pour.own')::uuid;
  foreach c in array array['truck', 'steel', 'haul', 'city', 'outside'] loop perform pg_temp.as_user(c); perform pg_temp.must_fail(format('select public.link_sign(%L, %L, %L)', job, item, pg_temp.v(item)), case when c in ('truck', 'steel') then 'on the site says' when c = 'outside' then 'job was not found' else 'This was not found' end); end loop;
  perform pg_temp.must_fail(format('select public.link_sign(%L, %L, %L)', other_job, item, pg_temp.v(item)), 'This was not found');
  perform pg_temp.as_user('run'); perform pg_temp.must_fail(format('select public.link_sign(%L, %L, %L)', job, other_item, pg_temp.v(other_item)), 'This was not found');
  perform pg_temp.as_user('pour'); perform pg_temp.must_fail(format('select public.link_sign(%L, %L, ''{}'')', job, item), 'a moment ago'); perform pg_temp.must_fail(format('select public.link_sign(%L, %L, ''{"version": 1}'')', job, item), 'a moment ago');
  foreach t in array array['{"short": true}|what is wrong', '{"damaged": true, "words": " "}|what is wrong', '{"wrong": true}|what is wrong', '{"came_at": "2099-01-01T10:00:00Z"}|still to come', '{"came_at": "soon"}|Please check', '{"got": "<b>"}|Please check', '{"short": "maybe"}|Please check', '{"rest_on": "2027-02-10"}|Please check', '{"more_comes": true, "rest_on": "2020-01-01"}|before this delivery', '{"signed_name": "Somebody"}|cannot change this', '{"company_id": "x"}|cannot change this', '{"settled_at": "2027-01-01"}|cannot change this'] loop
    perform pg_temp.must_fail(format('select public.link_sign(%L, %L, %L)', job, item, pg_temp.v(item, split_part(t, '|', 1)::jsonb)), split_part(t, '|', 2)); end loop;
  perform public.link_say_late('material', job, item, '{}', 'soon here'); old_row := (select to_jsonb(x) from public.link_materials x where x.id = item);
  first_one := public.link_sign(job, item, pg_temp.v(item, '{"got": "6 of 8 loads", "ticket": "T-77", "spot": "Gate 3", "more_comes": true, "rest_on": "2027-02-10", "short": true, "words": "bad.pour.words"}'));
  perform pg_temp.is('the rest is still to come', (select concat_ws('|', x.status, x.promised_for, coalesce(x.arrives_at::text, '-'), coalesce(x.left_from, '-'), x.spot) from public.link_materials x where x.id = item), 'ordered|2027-02-10|-|-|Gate 3'); perform pg_temp.is('late message is done', (select count(*)::text from public.link_late_news where item_id = item), '0');
  foreach c in array array['run', 'pour', 'steel', 'truck', 'haul', 'city'] loop got := pg_temp.all_of(c, job);
    perform pg_temp.is('how much came, for ' || c, (got like '%6 of 8 loads%')::text, (c not in ('haul', 'city'))::text); perform pg_temp.is('what was wrong, for ' || c, (got ~ 'bad\.pour|T-77|Person of Pour')::text, case when c in ('run', 'pour', 'truck') then 'true' when c = 'steel' then (got like '%Person of Pour%')::text else 'false' end);
    if c = 'steel' and got ~ 'bad\.pour|T-77|signed_name|"short"|"damaged"|"wrong"' then raise exception 'another partner reads what was wrong'; end if; end loop;
  if exists (select 1 from public.link_events e where e::text ~ 'bad\.|T-77') then raise exception 'a problem is in the record'; end if;
  perform pg_temp.as_user('steel'); perform pg_temp.is('the record says it came', (select e->>'what' || ' ' || (e->'changes'->0->>'to') from jsonb_array_elements(public.link_history(job)) e where e->>'item_id' = item::text limit 1), 'came 6 of 8 loads');
  -- What was signed for stays: the line, who brought it, who sees it.
  foreach c in array array['pour', 'run'] loop perform pg_temp.as_user(c); perform pg_temp.must_fail(format('select public.link_remove(''material'', %L, %L)', job, item), 'signed for here'); perform pg_temp.must_fail(format('select public.link_save(''material'', %L, %L, ''{"supplier_id": null}'')', job, item), 'already signed for'); end loop;
  perform pg_temp.as_user('pour'); foreach t in array array['own', 'runner'] loop perform pg_temp.must_fail(format('select public.link_save(''material'', %L, %L, ''{"seen_by": "%s"}'')', job, item, t), 'stays open'); end loop; perform public.link_save('material', job, item, jsonb_build_object('supplier_id', s_truck, 'seen_by', 'job', 'amount', '8 loads'));
  -- The talk about a problem: answered by the one that brought it, settled by the side that took it.
  foreach c in array array['steel', 'pour', 'run'] loop perform pg_temp.as_user(c); perform pg_temp.must_fail(format('select public.link_answer_delivery(%L, %L, true)', job, first_one), 'not for your company'); end loop;
  foreach c in array array['steel', 'truck'] loop perform pg_temp.as_user(c); perform pg_temp.must_fail(format('select public.link_settle_delivery(%L, %L)', job, first_one), 'not for your company'); perform pg_temp.must_fail(format('select public.link_unsign(%L, %L)', job, first_one), 'not for your company'); end loop;
  foreach c in array array['haul', 'city', 'outside'] loop perform pg_temp.as_user(c); foreach t in array array['select public.link_answer_delivery(%L, %L, true)', 'select public.link_settle_delivery(%L, %L)', 'select public.link_unsign(%L, %L)'] loop perform pg_temp.must_fail(format(t, case c when 'outside' then other_job else job end, first_one), 'This was not found'); end loop; end loop;
  perform pg_temp.as_user('run'); perform pg_temp.must_fail(format('select public.link_unsign(%L, %L)', job, first_one), 'Only the company that signed');
  second_one := public.link_sign(job, item, pg_temp.v(item, '{"got": "2 loads"}')); perform pg_temp.is('all here', (select status || spot from public.link_materials where id = item), 'on_siteGate 3'); perform pg_temp.must_fail(format('select public.link_sign(%L, %L, %L)', job, item, pg_temp.v(item)), 'signed for already');
  perform pg_temp.must_fail(format('select public.link_settle_delivery(%L, %L)', job, second_one), 'Nobody said'); perform pg_temp.as_user('truck'); perform pg_temp.must_fail(format('select public.link_answer_delivery(%L, %L, true)', job, second_one), 'Nobody said');
  perform pg_temp.as_user('pour'); perform pg_temp.must_fail(format('select public.link_unsign(%L, %L)', job, first_one), 'no longer be taken back'); perform pg_temp.as_user('run'); perform public.link_unsign(job, second_one); perform pg_temp.is('taken back, waits for the rest again', (select status || '|' || promised_for from public.link_materials where id = item), 'ordered|2027-02-10');
  perform pg_temp.as_user('pour'); perform public.link_unsign(job, first_one); perform pg_temp.is('as it was before', (select (to_jsonb(x) - array['version', 'updated_at', 'amount'] = old_row - array['version', 'updated_at', 'amount'])::text from public.link_materials x where x.id = item), 'true');
  first_one := public.link_sign(job, item, pg_temp.v(item, '{"damaged": true, "words": "bad.pour.words"}')); perform public.link_save('material', job, item, '{"status": "used"}');
  perform pg_temp.as_user('truck'); perform pg_temp.must_fail(format('select public.link_answer_delivery(%L, %L, false)', job, first_one), 'how you see it'); perform pg_temp.must_fail(format('select public.link_answer_delivery(%L, %L, null, ''x'')', job, first_one), 'how you see it'); perform pg_temp.must_fail(format('select public.link_answer_delivery(%L, %L, true, repeat(''x'', 1001))', job, first_one), 'too long');
  perform public.link_answer_delivery(job, first_one, false, 'It was fine when it left'); perform pg_temp.as_user('pour'); perform pg_temp.must_fail(format('select public.link_unsign(%L, %L)', job, first_one), 'no longer be taken back');
  r := (select e->'came'->0 from jsonb_array_elements(public.link_job(job)->'materials') e where e->>'id' = item::text); perform pg_temp.is('the answer', concat_ws('|', r->>'answer', r->>'answer_agrees', r->>'answered_name', r->>'signed_name', r->>'mine'), 'It was fine when it left|false|Person of Truck|Person of Pour|true');
  perform public.link_settle_delivery(job, first_one); perform pg_temp.as_user('run'); perform public.link_settle_delivery(job, first_one); perform pg_temp.is('settled once', (select settled_name from public.link_deliveries where id = first_one), 'Person of Pour'); perform pg_temp.as_user('truck'); perform pg_temp.must_fail(format('select public.link_answer_delivery(%L, %L, true)', job, first_one), 'settled already');
  perform pg_temp.as_user('pour'); perform public.link_sign(job, other_item, pg_temp.v(other_item, '{"wrong": true, "words": "bad.pour.private"}')); foreach c in array array['run', 'steel', 'truck'] loop perform pg_temp.is('private delivery for ' || c, (pg_temp.all_of(c, job) like '%bad.pour.private%')::text, 'false'); end loop;

  -- 9d. Questions and changes: between two companies. Every login asks every other one; exactly these pairs may talk, and nobody else reads it.
  seats := jsonb_build_object('run', pg_temp.seat('run', job), 'pour', s_pour, 'steel', s_steel, 'truck', s_truck, 'haul', s_haul, 'city', s_city);
  foreach c in array array['run', 'pour', 'steel', 'truck', 'haul', 'city'] loop foreach v in array array['run', 'pour', 'steel', 'truck', 'haul', 'city'] loop perform pg_temp.as_user(c);
    want := (c <> v and ('run' in (c, v) or (c || v) in ('poursteel', 'steelpour', 'pourtruck', 'truckpour')))::text;
    begin perform public.link_ask(job, 'question', (seats->>v)::uuid, jsonb_build_object('title', 'ask.' || c || '.' || v)); got := 'true'; exception when no_data_found then got := 'false'; end;
    perform pg_temp.is(c || ' asks ' || v, got, want);
    perform pg_temp.is(c || ' is offered ' || v, coalesce((select e->>'ask' from jsonb_array_elements(public.link_job(job)->'companies') e where e->>'id' = seats->>v), 'false'), want);
  end loop; end loop;
  foreach c in array array['run', 'pour', 'steel', 'truck', 'haul', 'city'] loop
    select string_agg(split_part(title, ' ', 1), ' ' order by title) into want from public.link_asks where title like 'ask.' || c || '.%' or title like '%.' || c;
    perform pg_temp.is('questions for ' || c, pg_temp.asked(pg_temp.all_of(c, job)), want);
    perform pg_temp.is('waiting for ' || c, (select e->>'asks' from jsonb_array_elements(public.link_jobs()) e where e->>'id' = job::text), (select count(*)::text from public.link_asks where title like '%.' || c));
  end loop;
  perform pg_temp.as_user('outside'); perform pg_temp.must_fail(format('select public.link_ask(%L, ''question'', %L, ''{"title": "x"}'')', job, s_pour), 'job was not found'); perform pg_temp.must_fail(format('select public.link_ask(%L, ''question'', %L, ''{"title": "x"}'')', other_job, s_pour), 'not on the job');
  perform pg_temp.as_user('run'); r := public.link_invite_company(job, 'Slow', 'link-pourmate@synthetic.invalid', 'partner'); perform pg_temp.must_fail(format('select public.link_ask(%L, ''question'', %L, ''{"title": "x"}'')', job, r->>'seat_id'), 'has not joined yet'); perform public.link_cancel_invite((r->>'id')::uuid);
  -- Opened to the job: the one that runs it and the partners, never a supplier or a viewer, and never a talk with one of them.
  perform public.link_ask(job, 'question', s_pour, '{"title": "ask.all.open", "shared": true, "words": "Is 5 < 6?", "answer_by": "2027-01-20"}');
  foreach c in array array['run', 'pour', 'steel', 'truck', 'haul', 'city'] loop perform pg_temp.is('open question for ' || c, (pg_temp.all_of(c, job) like '%ask.all.open%')::text, (c in ('run', 'pour', 'steel'))::text); end loop;
  perform pg_temp.as_user('run'); perform pg_temp.must_fail(format('select public.link_ask(%L, ''question'', %L, ''{"title": "x", "shared": true}'')', job, s_haul), 'stays between you two'); perform pg_temp.must_fail(format('select public.link_ask(%L, ''question'', %L, ''{"title": "x", "shared": true}'')', job, s_city), 'stays between you two');
  item := (select id from public.link_asks where title = 'ask.all.open'); perform pg_temp.as_user('steel'); perform pg_temp.must_fail(format('select public.link_answer(%L, %L, ''answered'', ''x'')', job, item), 'not for your company'); perform pg_temp.must_fail(format('select public.link_answer(%L, %L, ''back'')', job, item), 'not for your company');
  perform pg_temp.as_user('run'); perform pg_temp.must_fail(format('select public.link_answer(%L, %L, ''answered'', ''x'')', job, item), 'not for your company'); perform pg_temp.as_user('pour'); perform pg_temp.must_fail(format('select public.link_answer(%L, %L, ''back'')', job, item), 'not for your company'); perform pg_temp.must_fail(format('select public.link_answer(%L, %L, ''yes'')', job, item), 'Choose an answer'); perform pg_temp.must_fail(format('select public.link_answer(%L, %L, null)', job, item), 'Choose an answer');
  perform pg_temp.must_fail(format('select public.link_answer(%L, %L, ''answered'', '' '')', job, item), 'Type your answer'); perform pg_temp.must_fail(format('select public.link_answer(%L, %L, ''answered'', repeat(''x'', 2001))', job, item), 'too long'); perform public.link_answer(job, item, 'answered', 'Yes, it is'); perform pg_temp.must_fail(format('select public.link_answer(%L, %L, ''answered'', ''No'')', job, item), 'already');
  perform pg_temp.is('answered, for all three', (select concat_ws('|', e->>'status', e->>'answer', e->>'answered_name', e->>'for_us', e->>'mine') from jsonb_array_elements(public.link_job(job)->'asks') e where e->>'id' = item::text), 'answered|Yes, it is|Person of Pour|true|false');
  -- A colleague may ask and answer, a change needs a lead. The one that sends it never says yes to it.
  perform pg_temp.as_user('runmate'); perform public.link_answer(job, (select id from public.link_asks where title = 'ask.steel.run'), 'answered', 'Gate 2'); perform pg_temp.must_fail(format('select public.link_ask(%L, ''change'', %L, ''{"title": "x", "cost": 1}'')', job, s_pour), 'Only a lead');
  perform pg_temp.as_user('pour'); item := public.link_ask(job, 'change', (seats->>'run')::uuid, '{"title": "ask.change.money", "words": "Thicker slab", "cost": "4200.55", "days": 3, "answer_by": "2027-01-15"}');
  foreach c in array array['run', 'pour', 'steel', 'truck', 'haul', 'city'] loop perform pg_temp.is('money of a change for ' || c, (pg_temp.all_of(c, job) ~ '4200\.55|Thicker')::text, (c in ('run', 'pour'))::text); end loop;
  foreach c in array array['steel', 'truck', 'city'] loop perform pg_temp.as_user(c); perform pg_temp.must_fail(format('select public.link_answer(%L, %L, ''yes'')', job, item), 'This was not found'); end loop; perform pg_temp.as_user('outside'); perform pg_temp.must_fail(format('select public.link_answer(%L, %L, ''yes'')', other_job, item), 'This was not found');
  perform pg_temp.as_user('pour'); perform pg_temp.must_fail(format('select public.link_answer(%L, %L, ''yes'')', job, item), 'not for your company'); perform pg_temp.as_user('runmate'); perform pg_temp.must_fail(format('select public.link_answer(%L, %L, ''yes'')', job, item), 'Only a lead');
  perform pg_temp.as_user('run'); perform pg_temp.must_fail(format('select public.link_answer(%L, %L, ''answered'', ''x'')', job, item), 'Choose an answer'); perform public.link_answer(job, item, 'yes'); perform pg_temp.must_fail(format('select public.link_answer(%L, %L, ''no'')', job, item), 'already'); perform pg_temp.as_user('pour'); perform pg_temp.must_fail(format('select public.link_answer(%L, %L, ''back'')', job, item), 'already');
  perform pg_temp.is('signed by both', (select concat_ws('|', e->>'status', e->>'asked_name', e->>'answered_name', e->>'cost', e->>'days', e->>'number') from jsonb_array_elements(public.link_job(job)->'asks') e where e->>'id' = item::text), 'yes|Person of Pour|Ria|4200.55|3|1');
  perform pg_temp.as_user('run'); item := public.link_ask(job, 'change', s_pour, '{"title": "ask.change.back", "cost": -4200.55}'); perform pg_temp.is('counted between two', (select number::text from public.link_asks where id = item), '2'); perform public.link_answer(job, item, 'back'); item := public.link_ask(job, 'change', s_steel, '{"title": "ask.change.other", "days": 0}'); perform pg_temp.is('tells nobody about others', (select number::text from public.link_asks where id = item), '1');
  foreach t in array array['{"title": ""}', '{"title": "<b>", "cost": 1}', '{"title": "x", "cost": "a lot"}', '{"title": "x", "cost": 1e15}', '{"title": "x", "days": 1.5}', '{"title": "x", "days": 5000}', '{"title": "x", "cost": 1, "answer_by": "soon"}', '{"cost": 1}', '{"title": "x", "cost": 1, "about_kind": "material"}'] loop perform pg_temp.must_fail(format('select public.link_ask(%L, ''change'', %L, %L)', job, s_pour, t), case t when '{"title": ""}' then 'Say what changes' else 'Please check' end); end loop;
  foreach t in array array['shared', 'status', 'answer', 'from_company', 'asked_name', 'number'] loop perform pg_temp.must_fail(format('select public.link_ask(%L, ''change'', %L, ''{"title": "x", "%s": "1"}'')', job, s_pour, t), 'cannot change this'); end loop; perform pg_temp.must_fail(format('select public.link_ask(%L, ''question'', %L, ''{"title": "x", "cost": 1}'')', job, s_pour), 'cannot change this'); perform pg_temp.must_fail(format('select public.link_ask(%L, null, %L, ''{}'')', job, s_pour), 'not something to ask');
  -- A company on two jobs reaches a question only through its own job.
  item := (select id from public.link_asks where title = 'ask.steel.pour'); begin perform pg_temp.joins('pour', 'outside', other_job, 'partner', 'Pour'); perform pg_temp.must_fail(format('select public.link_answer(%L, %L, ''answered'', ''x'')', other_job, item), 'This was not found'); perform pg_temp.is('list of the other job', public.link_job(other_job)->>'asks', '[]'); raise exception 'undo'; exception when raise_exception then if sqlerrm <> 'undo' then raise; end if; end;
  -- About a line: only one that both see. Hidden later, its name goes too.
  perform pg_temp.as_user('pour'); perform pg_temp.must_fail(format('select public.link_ask(%L, ''question'', %L, ''{"title": "x", "about_kind": "material", "about_id": "%s"}'')', job, seats->>'run', other_item), 'does not see this line'); perform pg_temp.must_fail(format('select public.link_ask(%L, ''question'', %L, ''{"title": "x", "about_kind": "work", "about_id": "%s"}'')', job, s_truck, ids->>'work.pour.job'), 'does not see this line');
  perform pg_temp.as_user('steel'); perform pg_temp.must_fail(format('select public.link_ask(%L, ''question'', %L, ''{"title": "x", "about_kind": "material", "about_id": "%s"}'')', job, s_pour, other_item), 'not on the job'); perform pg_temp.must_fail(format('select public.link_ask(%L, ''question'', %L, ''{"title": "x", "about_kind": "material", "about_id": "%s"}'')', job, s_pour, (select id from public.link_materials where job_id = other_job)), 'not on the job'); perform pg_temp.must_fail(format('select public.link_ask(%L, ''question'', %L, ''{"title": "x", "about_kind": "house", "about_id": "%s"}'')', job, s_pour, other_item), 'not on the job');
  perform pg_temp.as_user('outside'); perform public.link_save('material', other_job, null, '{"name": "Second"}'); perform pg_temp.as_user('pour'); item := public.link_ask(job, 'question', s_steel, jsonb_build_object('title', 'ask.about.line', 'about_kind', 'work', 'about_id', ids->>'work.pour.job'));
  perform pg_temp.as_user('steel'); perform pg_temp.is('about', (select e->'about'->>'name' from jsonb_array_elements(public.link_job(job)->'asks') e where e->>'id' = item::text), 'work.pour.job'); perform pg_temp.as_user('pour'); perform public.link_save('work', job, (ids->>'work.pour.job')::uuid, '{"seen_by": "own"}');
  perform pg_temp.as_user('steel'); perform pg_temp.is('about something hidden now', (select e->>'about' from jsonb_array_elements(public.link_job(job)->'asks') e where e->>'id' = item::text), null); perform pg_temp.as_user('pour'); perform public.link_save('work', job, (ids->>'work.pour.job')::uuid, '{"seen_by": "job"}');

  -- 9e. The fix list. Every login gives something to every other one and to itself; the same pairs as for a question, plus an own list for the one that runs the job and the partners.
  foreach c in array array['run', 'pour', 'steel', 'truck', 'haul', 'city'] loop foreach v in array array['run', 'pour', 'steel', 'truck', 'haul', 'city'] loop perform pg_temp.as_user(c);
    want := case when c = v then c in ('run', 'pour', 'steel') else 'run' in (c, v) or (c || v) in ('poursteel', 'steelpour', 'pourtruck', 'truckpour') end::text;
    begin perform public.link_fix(job, (seats->>v)::uuid, jsonb_build_object('title', 'fix.' || c || '.' || v, 'place', 'Deck 2', 'due_on', '2027-02-01')); got := 'true'; exception when no_data_found then got := 'false'; end;
    perform pg_temp.is(c || ' gives to ' || v, got, want);
  end loop; end loop;
  perform pg_temp.as_user('pour'); item := public.link_fix(job, s_pour, '{"title": "fix.pour.hidden", "private": true}'); perform pg_temp.must_fail(format('select public.link_fix(%L, %L, ''{"title": "x", "private": true}'')', job, s_steel), 'needs to see it');
  -- Read by the two it is between and by the one that runs the job, except what a company keeps on its own list.
  foreach c in array array['run', 'pour', 'steel', 'truck', 'haul', 'city'] loop
    select string_agg(title, ' ' order by title) into want from public.link_fixes where job_id = job and (title like 'fix.' || c || '.%' or title like '%.' || c or c = 'run') and (title <> 'fix.pour.hidden' or c = 'pour');
    perform pg_temp.is('fixes for ' || c, pg_temp.found(pg_temp.all_of(c, job), 'fix'), want);
    perform pg_temp.is('fixes waiting for ' || c, (select e->>'fixes' from jsonb_array_elements(public.link_jobs()) e where e->>'id' = job::text), (select count(*)::text from public.link_fixes where title like '%.' || c and title <> 'fix.' || c || '.' || c));
  end loop;
  perform pg_temp.as_user('run'); perform pg_temp.must_fail(format('select pg_temp.say(%L, %L, ''checked'')', job, item), 'This was not found'); perform pg_temp.as_user('outside'); perform pg_temp.must_fail(format('select public.link_fix(%L, %L, ''{"title": "x"}'')', job, s_pour), 'job was not found'); perform pg_temp.must_fail(format('select public.link_fix(%L, %L, ''{"title": "x"}'')', other_job, s_pour), 'not on the job');
  item := (select id from public.link_fixes where title = 'fix.run.pour'); perform pg_temp.must_fail(format('select pg_temp.say(%L, %L, ''fixed'')', other_job, item), 'This was not found'); foreach c in array array['steel', 'truck', 'city'] loop perform pg_temp.as_user(c); perform pg_temp.must_fail(format('select pg_temp.say(%L, %L, ''note'', ''x'')', job, item), 'This was not found'); end loop;
  -- The one that repairs it says fixed, never good. The one that gave it checks it, or sends it back.
  perform pg_temp.as_user('pour'); foreach t in array array['checked', 'again', 'back', 'day'] loop perform pg_temp.must_fail(format('select pg_temp.say(%L, %L, %L, ''x'')', job, item, t), 'not for your company'); end loop;
  perform pg_temp.must_fail(format('select pg_temp.say(%L, %L, ''not_ours'', '' '')', job, item), 'in a few words'); perform pg_temp.must_fail(format('select pg_temp.say(%L, %L, ''note'')', job, item), 'in a few words'); perform pg_temp.must_fail(format('select pg_temp.say(%L, %L, ''note'', repeat(''x'', 1001))', job, item), 'too long'); perform pg_temp.must_fail(format('select pg_temp.say(%L, %L, ''done'')', job, item), 'Choose what'); perform pg_temp.must_fail(format('select public.link_fix_say(%L, %L, 9, ''fixed'')', job, item), 'a moment ago'); perform pg_temp.must_fail(format('select public.link_fix_say(%L, %L, null, ''fixed'')', job, item), 'a moment ago');
  perform pg_temp.say(job, item, 'note', ' On Tuesday '); perform pg_temp.say(job, item, 'fixed'); perform pg_temp.must_fail(format('select pg_temp.say(%L, %L, ''fixed'')', job, item), 'not possible any more'); perform pg_temp.as_user('run'); foreach t in array array['fixed', 'not_ours'] loop perform pg_temp.must_fail(format('select pg_temp.say(%L, %L, %L, ''x'')', job, item, t), 'not for your company'); end loop;
  perform pg_temp.is('now it waits for the one that gave it', (select e->>'fixes' from jsonb_array_elements(public.link_jobs()) e where e->>'id' = job::text), '6'); perform pg_temp.must_fail(format('select pg_temp.say(%L, %L, ''again'')', job, item), 'in a few words'); perform pg_temp.must_fail(format('select pg_temp.say(%L, %L, ''day'', null, ''2027-02-03'')', job, item), 'not possible any more');
  perform pg_temp.say(job, item, 'again', 'Still leaks'); perform pg_temp.say(job, item, 'day', null, '2027-02-09'); perform pg_temp.as_user('pour'); r := pg_temp.fix(job, item);
  perform pg_temp.is('the talk, in order', (select string_agg(concat_ws('|', e->>'says', e->>'by', e->>'name', e->>'words', e->>'day'), ' ' order by x.pos) from jsonb_array_elements(r->'talk') with ordinality x(e, pos)), 'note|to|Person of Pour|On Tuesday fixed|to|Person of Pour again|from|Ria|Still leaks day|from|Ria|2027-02-09'); perform pg_temp.is('where it stands', concat_ws('|', r->>'status', r->>'due_on', r->>'mine', r->>'for_us', r->>'number'), 'open|2027-02-09|false|true|1');
  perform pg_temp.say(job, item, 'fixed'); perform pg_temp.as_user('run'); perform pg_temp.say(job, item, 'checked'); foreach t in array array['again', 'back', 'note', 'checked', 'day'] loop perform pg_temp.must_fail(format('select pg_temp.say(%L, %L, %L, ''x'')', job, item, t), 'not possible any more'); end loop;
  item := (select id from public.link_fixes where title = 'fix.run.steel'); perform pg_temp.as_user('steel'); perform pg_temp.say(job, item, 'not_ours', 'That was the painter'); perform pg_temp.as_user('run'); perform pg_temp.must_fail(format('select pg_temp.say(%L, %L, ''checked'')', job, item), 'not possible any more'); perform pg_temp.say(job, item, 'back'); perform pg_temp.is('taken back', pg_temp.fix(job, item)->>'status', 'back');
  -- On an own list fixed is the end. The one running the job reads what two others do, and says nothing for them.
  perform pg_temp.as_user('pour'); item := (select id from public.link_fixes where title = 'fix.pour.hidden'); perform pg_temp.must_fail(format('select pg_temp.say(%L, %L, ''not_ours'', ''x'')', job, item), 'your own list'); perform pg_temp.say(job, item, 'fixed'); perform pg_temp.is('own list', pg_temp.fix(job, item)->>'status', 'checked');
  perform pg_temp.as_user('run'); item := (select id from public.link_fixes where title = 'fix.steel.pour'); foreach t in array array['fixed', 'checked', 'back', 'note'] loop perform pg_temp.must_fail(format('select pg_temp.say(%L, %L, %L, ''x'')', job, item, t), 'not for your company'); end loop; perform pg_temp.is('numbers count between two', (select number::text from public.link_fixes where id = item), '2');
  -- Handed on to a supplier: the partner sees how far that one is, the one it came from does not learn of it by this item.
  perform pg_temp.as_user('pour'); first_one := (select id from public.link_fixes where title = 'fix.steel.pour'); item := public.link_fix(job, s_truck, jsonb_build_object('title', 'fix.handed.on', 'passed_from', first_one)); perform pg_temp.is('handed on', ((pg_temp.fix(job, first_one)->'passed_on'->0) - 'id')::text, '{"to": "Truck", "status": "open"}'); perform pg_temp.is('and back', pg_temp.fix(job, item)->>'passed_from', first_one::text);
  foreach c in array array['steel', 'truck', 'haul', 'city'] loop perform pg_temp.as_user(c); perform pg_temp.is(c || ' sees no link between the two', (public.link_job(job)::text ~ 'passed_(on|from)')::text, 'false'); end loop;
  perform pg_temp.as_user('run'); perform pg_temp.is('the one running the job sees both ends', concat_ws('|', pg_temp.fix(job, first_one)->'passed_on'->0->>'to', pg_temp.fix(job, item)->>'passed_from' = first_one::text), 'Truck|t');
  perform pg_temp.as_user('pour'); perform pg_temp.must_fail(format('select public.link_fix(%L, %L, ''{"title": "x", "passed_from": "%s"}'')', job, s_steel, first_one), 'no longer be handed on'); perform pg_temp.must_fail(format('select public.link_fix(%L, %L, ''{"title": "x", "passed_from": "%s"}'')', job, s_truck, (select id from public.link_fixes where title = 'fix.pour.steel')), 'no longer be handed on'); perform pg_temp.must_fail(format('select public.link_fix(%L, %L, ''{"title": "x", "passed_from": "%s"}'')', job, s_truck, (select id from public.link_fixes where title = 'fix.run.steel')), 'no longer be handed on'); perform pg_temp.must_fail(format('select public.link_fix(%L, %L, ''{"title": "x", "passed_from": "%s"}'')', job, s_truck, (select id from public.link_fixes where title = 'fix.run.pour')), 'no longer be handed on'); perform pg_temp.must_fail(format('select public.link_fix(%L, %L, ''{"title": "x", "passed_from": "%s"}'')', job, s_truck, (select id from public.link_fixes where title = 'fix.pour.pour')), 'no longer be handed on');
  -- About a line both see, and nothing that is not asked for.
  perform pg_temp.must_fail(format('select public.link_fix(%L, %L, ''{"title": "x", "about_kind": "material", "about_id": "%s"}'')', job, s_steel, ids->>'mat.pour.own'), 'does not see this line'); perform pg_temp.as_user('steel'); perform pg_temp.must_fail(format('select public.link_fix(%L, %L, ''{"title": "x", "about_kind": "material", "about_id": "%s"}'')', job, s_pour, ids->>'mat.pour.own'), 'not on the job');
  item := public.link_fix(job, s_pour, jsonb_build_object('title', 'fix.about.line', 'about_kind', 'work', 'about_id', ids->>'work.pour.job')); perform pg_temp.is('about', pg_temp.fix(job, item)->'about'->>'name', 'work.pour.job');
  foreach t in array array['{"title": ""}', '{"title": "<b>"}', '{"title": "x", "place": "<b>"}', '{"title": "x", "due_on": "soon"}', '{"title": "x", "urgent": "very"}', '{"title": "x", "about_kind": "material"}', '{"place": "x"}'] loop perform pg_temp.must_fail(format('select public.link_fix(%L, %L, %L)', job, s_pour, t), 'Please check the headline'); end loop;
  foreach t in array array['status', 'talk', 'from_company', 'asked_name', 'number', 'version_x'] loop perform pg_temp.must_fail(format('select public.link_fix(%L, %L, ''{"title": "x", "%s": "1"}'')', job, s_pour, t), 'cannot change this'); end loop;

  -- 9f. The daily log. An unfinished page is nobody else's; handed in it is read by those the company picked, and it stands.
  foreach c in array array['truck', 'haul', 'city'] loop perform pg_temp.as_user(c); perform pg_temp.must_fail(format('select public.link_save_day(%L, current_date, ''{"done": "x"}'')', job), 'does not keep a daily log'); end loop; perform pg_temp.as_user('outside'); perform pg_temp.must_fail(format('select public.link_save_day(%L, current_date, ''{"done": "x"}'')', job), 'job was not found'); perform pg_temp.must_fail(format('select public.link_days(%L)', job), 'job was not found');
  foreach c in array array['run', 'pour', 'steel'] loop perform pg_temp.as_user(c); n := 0;
    foreach v in array array['job', 'runner', 'own'] loop n := n + 1; perform public.link_save_day(job, current_date - n, jsonb_build_object('done', 'day.' || c || '.' || v, 'safety', 'safe.' || c || '.' || v, 'hurt', true, 'seen_by', v), true); end loop;
    perform public.link_save_day(job, current_date - 4, jsonb_build_object('done', 'day.' || c || '.draft', 'seen_by', 'job'));
  end loop;
  foreach c in array array['run', 'pour', 'steel', 'truck', 'haul', 'city'] loop got := pg_temp.all_of(c, job);
    want := case when c in ('truck', 'haul', 'city') then '' else (select string_agg(m, ' ' order by m) from (select 'day.' || o || '.' || v2 as m from unnest(array['run', 'pour', 'steel']) o, unnest(array['job', 'runner', 'own', 'draft']) v2 where o = c or v2 = 'job' or (c = 'run' and v2 = 'runner')) x) end;
    perform pg_temp.is('days for ' || c, pg_temp.found(got, 'day'), want);
    want := case when c in ('truck', 'haul', 'city') then '' else (select string_agg(m, ' ' order by m) from (select 'safe.' || o || '.' || v2 as m from unnest(array['run', 'pour', 'steel']) o, unnest(array['job', 'runner', 'own']) v2 where o = c or (c = 'run' and v2 in ('job', 'runner'))) x) end;
    perform pg_temp.is('safety for ' || c, pg_temp.found(got, 'safe'), want);
  end loop;
  perform pg_temp.as_user('steel'); perform pg_temp.is('not even that something happened', (pg_temp.page(job, 'day.pour.job') ?| array['hurt', 'safety', 'seen_by', 'version'])::text, 'false');
  -- Handed in, it stands. Within the hour it can be opened again, later only added to.
  perform pg_temp.as_user('pour'); item := (select id from public.link_days where done = 'day.pour.job'); perform pg_temp.must_fail(format('select public.link_save_day(%L, current_date - 1, ''{"done": "x", "version": "1"}'')', job), 'handed in already');
  foreach c in array array['steel', 'run'] loop perform pg_temp.as_user(c); perform pg_temp.must_fail(format('select public.link_day_back(%L, %L)', job, item), 'day was not found'); perform pg_temp.must_fail(format('select public.link_add_to_day(%L, %L, ''x'')', job, item), 'day was not found'); end loop;
  perform pg_temp.as_user('pour'); perform public.link_day_back(job, item); perform pg_temp.as_user('steel'); perform pg_temp.is('opened again, gone for the others', (pg_temp.page(job, 'day.pour.job') is null)::text, 'true'); perform pg_temp.as_user('pour'); perform pg_temp.must_fail(format('select public.link_add_to_day(%L, %L, ''x'')', job, item), 'not handed in yet'); perform public.link_save_day(job, current_date - 1, '{"version": 2}', true); perform pg_temp.is('the words stayed', (select concat_ws('|', done, signed_name, version) from public.link_days where id = item), 'day.pour.job|Person of Pour|3');
  perform pg_temp.must_fail(format('select public.link_add_to_day(%L, %L, '' '')', job, item), 'want to add'); perform pg_temp.must_fail(format('select public.link_add_to_day(%L, %L, repeat(''x'', 2001))', job, item), 'too long'); perform public.link_add_to_day(job, item, ' The pump came back '); perform pg_temp.must_fail(format('select public.link_day_back(%L, %L)', job, item), 'stands now'); perform pg_temp.as_user('steel'); perform pg_temp.is('added below', pg_temp.page(job, 'day.pour.job')->'added'->0->>'words', 'The pump came back');
  perform pg_temp.as_user('pour'); item := (select id from public.link_days where done = 'day.pour.runner'); update public.link_days set signed_at = now() - interval '61 minutes' where id = item; perform pg_temp.must_fail(format('select public.link_day_back(%L, %L)', job, item), 'stands now');
  -- Two colleagues on the same day, an unfinished page, and a day nobody may write on.
  perform pg_temp.must_fail(format('select public.link_save_day(%L, current_date - 4, ''{"done": "x"}'')', job), 'a moment ago'); perform pg_temp.must_fail(format('select public.link_save_day(%L, current_date - 4, ''{"done": "x", "version": "7"}'')', job), 'a moment ago'); item := (select id from public.link_days where done = 'day.pour.draft'); perform public.link_save_day(job, current_date - 4, '{"version": "1", "people": "9"}'); perform pg_temp.is('only what changed is written', (select concat_ws('|', id = item, done, people, seen_by) from public.link_days where job_id = job and day = current_date - 4 and done = 'day.pour.draft'), 't|day.pour.draft|9|job');
  perform public.link_day_back(job, item); perform pg_temp.is('a page only started goes away', (select count(*)::text from public.link_days where id = item), '0');
  perform pg_temp.must_fail(format('select public.link_save_day(%L, current_date + 2, ''{}'')', job), 'still to come'); perform pg_temp.must_fail(format('select public.link_save_day(%L, null, ''{}'')', job), 'still to come'); perform pg_temp.must_fail(format('select public.link_save_day(%L, current_date - 371, ''{}'')', job), 'more than a year'); perform pg_temp.must_fail(format('select public.link_save_day(%L, current_date, ''{"people": 4}'', true)', job), 'what got done'); perform pg_temp.must_fail(format('select public.link_save_day(%L, current_date, ''{"done": "x", "hurt": true}'', true)', job), 'what happened');
  foreach t in array array['{"people": -1}', '{"people": "many"}', '{"hours_lost": 25}', '{"hours_lost": 1000}', '{"sky": "blue"}', '{"seen_by": "all"}', '{"temperature": "<b>"}', '{"hurt": "maybe"}'] loop perform pg_temp.must_fail(format('select public.link_save_day(%L, current_date, %L)', job, t), 'Please check'); end loop; foreach t in array array['signed_at', 'signed_name', 'added', 'day', 'company_id'] loop perform pg_temp.must_fail(format('select public.link_save_day(%L, current_date, ''{"%s": "1"}'')', job, t), 'cannot change this'); end loop;
  perform public.link_save_day(job, current_date - 5, '{"done": "day.pour.unfinished", "seen_by": "job"}');
  insert into public.link_days(job_id, company_id, day, seen_by, done, signed_name, signed_at) select other_job, p.company_id, current_date - 6, 'job', 'day.other.job', 'O', now() from public.link_people p where p.user_id = pg_temp.who('outside');
  foreach c in array array['outside', 'run', 'pour'] loop perform pg_temp.is('a page of the other job for ' || c, (pg_temp.all_of(c, case when c = 'outside' then other_job else job end) like '%day.other.job%')::text, (c = 'outside')::text); end loop;
  -- Fourteen days at a time, without a hole and without a word about days that are not for you.
  perform pg_temp.as_user('run'); for n in 1..20 loop perform public.link_save_day(job, current_date - 100 - n, jsonb_build_object('done', 'x', 'seen_by', case when n = 20 then 'own' else 'job' end), true); end loop; r := public.link_days(job, current_date - 101); perform pg_temp.is('the first fourteen', concat_ws('|', jsonb_array_length(r->'pages'), r->'pages'->0->>'day' = (current_date - 101)::text, r->'pages'->-1->>'day' = (current_date - 114)::text, r->>'older'), '14|t|t|true');
  perform pg_temp.is('the rest', (select concat_ws('|', jsonb_array_length(x->'pages'), x->>'older') from public.link_days(job, current_date - 115) x), '6|false'); perform pg_temp.as_user('steel'); perform pg_temp.is('a hidden day does not show as older', (select concat_ws('|', jsonb_array_length(x->'pages'), x->>'older') from public.link_days(job, current_date - 106) x), '14|false');

  -- 10. Going off a job closes everything at once; what was private goes, what was shared stays.
  perform pg_temp.as_user('steel'); perform pg_temp.must_fail(format('select public.link_leave_job(%L, %L)', job, s_pour), 'Only the company that runs'); perform pg_temp.must_fail(format('select public.link_leave_job(%L, %L)', job, s_truck), 'not found'); perform pg_temp.must_fail(format('select public.link_save_job(%L, ''{"name": "x"}'')', job), 'Only the company that runs');
  perform pg_temp.as_user('run'); perform pg_temp.must_fail(format('select public.link_leave_job(%L)', job), 'stays on it'); perform public.link_leave_job(job, s_pour);
  perform pg_temp.as_user('pour'); foreach t in array array['select public.link_job(%L)', 'select public.link_history(%L)', 'select public.link_save(''material'', %L, null, ''{"name": "x"}'')'] loop perform pg_temp.must_fail(format(t, job), 'This job was not found'); end loop; perform pg_temp.is('no jobs left', public.link_jobs()::text, '[]');
  if exists (select 1 from public.link_notes where company_id = (select company_id from public.link_people where user_id = pg_temp.who('pour'))) or exists (select 1 from public.link_materials where id = (ids->>'mat.pour.own')::uuid) or exists (select 1 from public.link_events where name = 'mat.pour.own') or exists (select 1 from public.link_late_news where why like 'late.pour.own%') then raise exception 'private things of a company that left stay behind'; end if;
  perform pg_temp.is('nobody is left to answer', (select string_agg(distinct a.status, ' ' order by a.status) from public.link_asks a where a.job_id = job and (a.title like '%pour%' or a.title in ('ask.all.open', 'ask.change.money', 'ask.change.back', 'ask.about.line'))), 'answered back dropped yes'); perform pg_temp.is('no open fix with somebody who is gone', (select string_agg(distinct x.status, ' ' order by x.status) from public.link_fixes x where x.job_id = job and (x.title like '%pour%' or x.title like 'fix.handed%' or x.title like 'fix.about%')), 'checked dropped'); perform pg_temp.is('others stay open', (select string_agg(distinct status, ' ') from public.link_fixes where title in ('fix.steel.run', 'fix.haul.run')), 'open'); perform pg_temp.is('its pages', (select string_agg(done, ' ' order by done) from public.link_days where done like 'day.pour.%'), 'day.pour.job day.pour.runner'); perform pg_temp.is('and its own list', (select count(*)::text from public.link_fixes where private), '0'); perform pg_temp.is('others go on', (select status from public.link_asks where title = 'ask.run.steel'), 'open');
  perform pg_temp.is('shared line stays', (pg_temp.all_of('steel', job) like '%mat.pour.job%')::text, 'true');
  perform pg_temp.joins('pour', 'run', job, 'partner', 'Pour'); perform pg_temp.is('back again', pg_temp.marks(pg_temp.all_of('pour', job)), 'date.pour.job date.pour.runner date.run.job date.steel.job mat.pour.job mat.pour.runner mat.run.job mat.steel.job work.pour.job work.pour.runner work.run.job work.steel.job');
  perform pg_temp.as_user('run'); r := public.link_invite_company(job, 'Pour again', 'link-pour@synthetic.invalid', 'viewer'); perform pg_temp.as_user('pour'); perform pg_temp.must_fail(format('select public.link_accept(%L)', r->>'code'), 'already on this job');
  -- Changing sides: once a partner, now only a supplier. Its old lines do not open more than a supplier sees.
  perform pg_temp.as_user('run'); perform public.link_leave_job(job, s_steel); perform pg_temp.joins('steel', 'run', job, 'supplier', 'Steel'); perform pg_temp.is('partner turned supplier', pg_temp.marks(pg_temp.all_of('steel', job)), ''); perform pg_temp.is('an open question is closed to it', (pg_temp.all_of('steel', job) like '%ask.all.open%')::text, 'false'); perform pg_temp.is('its own talk stays', (pg_temp.all_of('steel', job) like '%ask.steel.pour%')::text, 'true');
  -- A person who leaves the company loses everything; a company keeps a lead.
  perform pg_temp.as_user('run'); perform pg_temp.must_fail(format('select public.link_set_role(%L, ''member'')', (select id from public.link_people where user_id = pg_temp.who('run'))), 'at least one lead'); perform pg_temp.must_fail(format('select public.link_remove_person(%L)', (select id from public.link_people where user_id = pg_temp.who('run'))), 'at least one lead');
  perform pg_temp.must_fail(format('select public.link_remove_person(%L)', (select id from public.link_people where user_id = pg_temp.who('pour'))), 'not found'); perform public.link_remove_person((select id from public.link_people where user_id = pg_temp.who('runmate')));
  perform pg_temp.as_user('runmate'); perform pg_temp.must_fail(format('select public.link_job(%L)', job), 'does not belong');
  -- 10. Buying. A lead asks, the owner answers in words with a payment link, the lead says it is paid, the owner opens the jobs. Nobody opens jobs for themselves.
  perform pg_temp.as_user('platform'); perform public.owner_save_link(null, (select id from public.link_companies where name = 'Outside'), 0);
  update auth.users set raw_user_meta_data = '{"terms_version": "March 3, 2027"}' where id = pg_temp.who('nobody'); update auth.users set raw_user_meta_data = '{"terms_version": "<b>yes</b>"}' where id = pg_temp.who('newbie') and not exists (select 1 from public.link_people where user_id = pg_temp.who('newbie'));
  perform pg_temp.as_user('nobody'); perform public.link_start_company('Buyer', 'Bo Buyer', 'Roofs'); perform pg_temp.is('terms written down', (select agreed_to from public.link_people where user_id = pg_temp.who('nobody')), 'March 3, 2027');
  perform pg_temp.is('no terms, nothing written', (select string_agg(coalesce(agreed_to, '-'), '') from public.link_people where user_id in (pg_temp.who('run'), pg_temp.who('pour'))), '--');
  perform pg_temp.is('a new company', (public.link_plan() - 'reference' = '{"jobs_allowed": 0, "jobs_running": 0, "asked": null, "offer": null, "said_paid_at": null, "stop_asked_at": null}'::jsonb)::text, 'true');
  perform pg_temp.is('the reference names the company', public.link_plan()->>'reference', 'link-' || (select id from public.link_companies where name = 'Buyer'));
  foreach t in array array['0', '1001', 'null'] loop perform pg_temp.must_fail(format('select public.link_ask_plan(%s)', t), '1 to 1000'); end loop; perform pg_temp.must_fail('select public.link_ask_plan(3, ''<b>'')', 'shorter note'); perform pg_temp.must_fail(format('select public.link_ask_plan(3, %L)', repeat('x', 601)), 'shorter note');
  perform pg_temp.must_fail('select public.link_said_paid(now())', 'no offer'); perform pg_temp.must_fail('select public.link_stop_plan()', 'no plan to stop');
  r := public.link_ask_plan(3, ' Two garages and a school '); perform pg_temp.is('asked', (r->'asked'->>'jobs') || (r->'asked'->>'note'), '3Two garages and a school'); perform pg_temp.is('asking opens nothing', r->>'jobs_allowed', '0'); perform pg_temp.must_fail('select public.link_save_job(null, ''{"name": "x"}'')', 'not part of your plan');
  perform public.link_ask_plan(10); perform pg_temp.is('the owner is told once an hour per company', (select string_agg(recipient_kind || '|' || channel || '|' || body, ';') from public.notification_deliveries where template_key = 'account_owner_link_asked' and metadata->>'link_company' = (select id::text from public.link_companies where name = 'Buyer')), 'owner|in_app|Buyer asks for 3 running jobs.');
  perform pg_temp.is('no news before an answer', public.link_me()->>'plan_news', 'false');
  -- What the owner gets: the ask and where to answer. An address of nobody else.
  perform pg_temp.as_user('platform'); r := public.owner_link(); perform pg_temp.is('who waits', (select string_agg(concat_ws('|', w->>'name', w->>'asked_jobs', w->>'asked_note', w->>'email'), ';') from jsonb_array_elements(r->'waiting') w), 'Buyer|10|link-nobody@synthetic.invalid');
  perform pg_temp.is('addresses in the list', (select count(*) from regexp_matches(r::text, '@', 'g'))::text, '1'); perform pg_temp.is('waiting', public.owner_link_waiting()::text, '1'); perform pg_temp.is('find', (select string_agg(x->>'name', ',') from jsonb_array_elements(public.owner_link(' BUY ')->'companies') x), 'Buyer'); perform pg_temp.is('find is no pattern', jsonb_array_length(public.owner_link('%')->'companies')::text, '0');
  item := (select id from public.link_companies where name = 'Buyer');
  perform pg_temp.must_fail(format('select public.owner_answer_link(%L, now() - interval ''1 day'', 10, ''x'')', item), 'changed or took back'); perform pg_temp.must_fail(format('select public.owner_answer_link(%L, null, 10, ''x'')', (select id from public.link_companies where name = 'Outside')), 'changed or took back');
  foreach t in array array['0, ''x''', '10, '' ''', '10, null', 'null, ''x''', '10, ''<b>''', '10, ''x'', ''https://buy.stripe.com.evil.example/abcdefgh''', '10, ''x'', ''javascript:alert(1)''', '10, ''x'', ''http://evil.example/https://buy.stripe.com/abcdefgh'''] loop perform pg_temp.must_fail(format('select public.owner_answer_link(%L, %L, %s)', item, (select asked_at from public.link_plans where company_id = item), t), 'Type a number of jobs'); end loop;
  perform public.owner_answer_link(item, (select asked_at from public.link_plans where company_id = item), 10, 'Our price in words', 'https://buy.stripe.com/test_abc123'); perform pg_temp.is('answered, waits no more', public.owner_link_waiting()::text, '0'); perform pg_temp.is('an answer opens nothing', (select jobs_allowed from public.link_companies where id = item)::text, '0');
  perform pg_temp.as_user('nobody'); r := public.link_plan(); perform pg_temp.is('the offer', (r->'offer'->>'jobs') || (r->'offer'->>'words') || (r->'offer'->>'url'), '10Our price in wordshttps://buy.stripe.com/test_abc123'); perform pg_temp.is('news', public.link_me()->>'plan_news', 'true');
  -- A price is for the leads of that one company.
  r := public.link_invite_person('Member', 'link-newbie@synthetic.invalid', 'member'); perform pg_temp.as_user('newbie');
  if exists (select 1 from public.link_people where user_id = pg_temp.who('newbie')) then delete from public.link_people where user_id = pg_temp.who('newbie'); end if; perform public.link_accept(r->>'code', 'Mem');
  perform pg_temp.is('news for a member', public.link_me()->>'plan_news', 'false'); perform pg_temp.is('nonsense is no version', (select agreed_to from public.link_people where user_id = pg_temp.who('newbie')), null);
  foreach t in array array['link_plan()', 'link_ask_plan(3)', 'link_take_back()', 'link_said_paid(now())', 'link_stop_plan()'] loop perform pg_temp.as_user('newbie'); perform pg_temp.must_fail('select public.' || t, 'Only a lead'); perform pg_temp.as_user('unproven'); perform pg_temp.must_fail('select public.' || t, 'does not belong'); end loop;
  perform pg_temp.as_user('outside'); perform pg_temp.is('another company', (public.link_plan()::text || public.link_me()::text ~ 'price|Buyer')::text, 'false'); perform pg_temp.is('news of another company', public.link_me()->>'plan_news', 'false');
  -- Paid, taken back, paid again. A changed offer has to be read first.
  perform pg_temp.as_user('nobody'); perform pg_temp.must_fail('select public.link_said_paid(now() - interval ''1 day'')', 'offer changed'); perform pg_temp.must_fail('select public.link_said_paid(null)', 'offer changed');
  r := public.link_said_paid((public.link_plan()->'offer'->>'at')::timestamptz); perform pg_temp.is('saying it opens nothing', r->>'jobs_allowed', '0'); perform pg_temp.must_fail('select public.link_ask_plan(5)', 'You said you paid'); perform pg_temp.is('the owner hears it', (select count(*) from public.notification_deliveries where template_key = 'account_owner_link_paid' and metadata->>'link_company' = (select id::text from public.link_companies where name = 'Buyer'))::text, '1');
  r := public.link_take_back(); perform pg_temp.is('taken back, offer stays', coalesce(r->>'said_paid_at', '-') || (r->'offer'->>'jobs'), '-10'); perform public.link_said_paid((r->'offer'->>'at')::timestamptz); perform pg_temp.is('no news after paying', public.link_me()->>'plan_news', 'false');
  perform pg_temp.as_user('platform'); perform pg_temp.is('waits again', public.owner_link_waiting()::text, '1');
  perform public.owner_save_link(null, item, 1); perform pg_temp.is('a number by hand leaves the ask', public.owner_link_waiting()::text, '1'); perform public.owner_save_link(null, item, 10, now() - interval '1 day'); perform pg_temp.is('another ask', public.owner_link_waiting()::text, '1');
  r := public.owner_save_link(null, item, 10, (select asked_at from public.link_plans where company_id = item)); perform pg_temp.is('settled', public.owner_link_waiting()::text || jsonb_array_length(r->'waiting'), '00'); perform pg_temp.is('since', ((select x->>'since' from jsonb_array_elements(r->'companies') x where x->>'name' = 'Buyer') is not null)::text, 'true'); perform pg_temp.is('its address is out of the list', (r::text like '%@%')::text, 'false');
  perform pg_temp.as_user('nobody'); perform public.link_save_job(null, '{"name": "Roof one"}'); perform pg_temp.is('open', (public.link_plan() - 'reference' = '{"jobs_allowed": 10, "jobs_running": 1, "asked": null, "offer": null, "said_paid_at": null, "stop_asked_at": null}'::jsonb)::text, 'true'); perform pg_temp.must_fail('select public.link_ask_plan(10)', 'already run');
  -- Stopping. Asked, taken back, asked, ended. The running job stays open, a new one does not start.
  perform public.link_ask_plan(20); perform pg_temp.must_fail('select public.link_stop_plan(null)', 'Nothing to save'); perform public.link_stop_plan(); perform pg_temp.is('stop asked', (public.link_stop_plan(false)->>'stop_asked_at'), null); r := public.link_stop_plan(); perform pg_temp.is('both stay', ((r->>'stop_asked_at') is not null)::text || (r->'asked'->>'jobs'), 'true20');
  perform pg_temp.is('asking again means staying', public.link_ask_plan(30)->>'stop_asked_at', null); perform public.link_take_back(); perform public.link_stop_plan();
  perform pg_temp.as_user('platform'); perform public.owner_save_link(null, item, 9); perform pg_temp.is('another number does not forget it', public.owner_link_waiting()::text, '1'); perform public.owner_save_link(null, item, 0); perform pg_temp.is('ended', public.owner_link_waiting()::text || coalesce((select since::text from public.link_plans where company_id = item), '-'), '0-');
  perform pg_temp.as_user('nobody'); perform pg_temp.is('its job stays', jsonb_array_length(public.link_jobs())::text, '1'); perform public.link_save_job((public.link_jobs()->0->>'id')::uuid, '{"place": "Pier 4"}'); perform pg_temp.must_fail('select public.link_save_job(null, ''{"name": "Two"}'')', 'not part of your plan');
  -- The answer goes to whoever asked, or to a lead of the same company once that person is gone. A new question takes the old answer away.
  perform public.link_set_role((select id from public.link_people where user_id = pg_temp.who('newbie')), 'lead'); update public.link_people set created_at = now() + interval '1 minute' where user_id = pg_temp.who('newbie'); perform pg_temp.as_user('newbie'); perform public.link_ask_plan(4);
  perform pg_temp.as_user('platform'); perform pg_temp.is('who asked', public.owner_link()->'waiting'->0->>'email', 'link-newbie@synthetic.invalid'); perform public.owner_answer_link(item, (select asked_at from public.link_plans where company_id = item), 4, 'First answer');
  perform pg_temp.as_user('nobody'); perform public.link_remove_person((select id from public.link_people where user_id = pg_temp.who('newbie'))); perform pg_temp.as_user('platform'); perform pg_temp.is('and when they are gone', public.owner_link()->'waiting'->0->>'email', 'link-nobody@synthetic.invalid');
  perform pg_temp.as_user('nobody'); perform pg_temp.is('a new question', public.link_ask_plan(5)->>'offer', null); perform public.link_take_back(); perform pg_temp.is('nothing left', coalesce(public.link_plan()->>'asked', '-'), '-');
  -- Ten messages an hour, however many companies ask; the ask itself still counts.
  insert into public.notification_deliveries(channel, recipient_kind, template_key, body) select 'in_app', 'owner', 'account_owner_link_stop', 'x' from generate_series(1, 20); delete from public.notification_deliveries where template_key = 'account_owner_link_asked'; insert into public.notification_deliveries(channel, recipient_kind, template_key, body) select 'in_app', 'owner', 'account_owner_link_asked', 'x' from generate_series(1, 10);
  perform pg_temp.as_user('outside'); perform public.link_ask_plan(2); perform pg_temp.is('no flood', (select count(*) from public.notification_deliveries where template_key = 'account_owner_link_asked')::text, '10'); perform pg_temp.as_user('platform'); perform pg_temp.is('the page still shows it', public.owner_link_waiting()::text, '1'); perform pg_temp.as_user('outside'); perform public.link_take_back();
  -- The owner sees how much it is used, never what is on a job; and the switch closes it for everybody.
  perform pg_temp.as_user('platform'); perform pg_temp.is('owner sees a job', (public.owner_link()::text ~ 'Bridge|Secret|mat\.|synthetic')::text, 'false'); perform public.owner_save_link(false);
  perform pg_temp.as_user('run'); perform pg_temp.must_fail(format('select public.link_job(%L)', job), 'not open yet');
end $$;
select 'DRAFT_TEST_OK';
rollback;

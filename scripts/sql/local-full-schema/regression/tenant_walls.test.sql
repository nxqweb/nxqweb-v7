-- One client can never read, change or delete another client's rows. Rolled back. Must end by selecting DRAFT_TEST_OK.
-- Two made-up clients get one made-up row each in EVERY table that has a client_id column (a new table is picked up by itself).
-- Then the first client signs in and tries to read, change and delete the second client's rows, and a visitor without a login tries the same.
-- Constraints and triggers are switched off only to fill the tables; the access rules under test are the real ones.
-- Needs a superuser (the local harness runs as one). Local only: this says nothing about a database it does not run on.
begin;
select set_config('request.jwt.claim.role', 'service_role', true);
insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
 ('aaaaaaaa-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','wall-a@synthetic.invalid','',now(),'{}','{"business_name":"Wall Test A"}'),
 ('bbbbbbbb-0000-0000-0000-0000000000b2','00000000-0000-0000-0000-000000000000','authenticated','authenticated','wall-b@synthetic.invalid','',now(),'{}','{"business_name":"Wall Test B"}');

set local session_replication_role = replica;
do $$
declare r record;
begin
  for r in select conrelid::regclass as tbl, conname from pg_constraint where contype = 'c' and connamespace = 'public'::regnamespace loop
    execute format('alter table %s drop constraint %I', r.tbl, r.conname);
  end loop;
end $$;

create temp table wall_tables(tbl text primary key, filled boolean) on commit drop;
do $$
declare t record; c record; who record; cols text; vals text; have boolean;
begin
  for t in select k.oid, k.relname from pg_class k where k.relnamespace = 'public'::regnamespace and k.relkind = 'r'
           and exists (select 1 from pg_attribute a where a.attrelid = k.oid and a.attname = 'client_id' and not a.attisdropped) loop
    for who in select id from public.clients where auth_user_id in ('aaaaaaaa-0000-0000-0000-0000000000a1', 'bbbbbbbb-0000-0000-0000-0000000000b2') loop
      execute format('select exists (select 1 from public.%I where client_id = %L)', t.relname, who.id) into have;
      continue when have; -- signing up already made this row
      cols := 'client_id'; vals := quote_literal(who.id);
      for c in
        select a.attname, format_type(a.atttypid, a.atttypmod) as ty, a.atttypid, y.typtype
        from pg_attribute a join pg_type y on y.oid = a.atttypid left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
        where a.attrelid = t.oid and a.attnum > 0 and not a.attisdropped and a.attname <> 'client_id' and a.attgenerated = '' and a.attidentity = ''
          and (d.adbin is null or a.attname ~ 'code|slug')
          and (a.attnotnull or exists (select 1 from pg_index i where i.indrelid = t.oid and i.indisunique and a.attnum = any (i.indkey)))
      loop
        cols := cols || ',' || quote_ident(c.attname);
        vals := vals || ',' || case
          when c.ty = 'uuid' then 'gen_random_uuid()'
          when c.ty like 'timestamp%' then 'now()'
          when c.ty = 'date' then 'current_date'
          when c.ty like 'time without%' then '''10:00'''
          when c.ty = 'tstzrange' then 'tstzrange(now(), now() + interval ''1 hour'')'
          when c.ty in ('integer', 'bigint', 'smallint') or c.ty like 'numeric%' then '1'
          when c.ty = 'boolean' then 'true'
          when c.ty in ('json', 'jsonb') or c.ty like '%[]' then '''{}'''
          when c.typtype = 'e' then format('(select enumlabel::%s from pg_enum where enumtypid = %s order by enumsortorder limit 1)', c.ty, c.atttypid)
          else 'left(md5(random()::text), 8)' end;
      end loop;
      begin
        execute format('insert into public.%I (%s) values (%s)', t.relname, cols, vals);
      exception when others then
        raise exception 'could not fill table % for the wall test (teach this test its column types): %', t.relname, sqlerrm;
      end;
    end loop;
    insert into wall_tables values (t.relname, true);
  end loop;
end $$;
set local session_replication_role = origin;

do $$
declare
  t record; b uuid; a uuid; n bigint; ro text; op text; own_seen int := 0; tables_checked int := 0; leaks text := '';
begin
  select id into a from public.clients where auth_user_id = 'aaaaaaaa-0000-0000-0000-0000000000a1';
  select id into b from public.clients where auth_user_id = 'bbbbbbbb-0000-0000-0000-0000000000b2';
  if a is null or b is null or a = b then raise exception 'wall test: the two clients were not set up'; end if;
  foreach ro in array array['authenticated', 'anon'] loop
    perform set_config('request.jwt.claim.role', ro, true);
    perform set_config('request.jwt.claim.sub', case when ro = 'anon' then '' else 'aaaaaaaa-0000-0000-0000-0000000000a1' end, true);
    for t in select tbl from wall_tables loop
      if ro = 'authenticated' then tables_checked := tables_checked + 1; end if;
      foreach op in array array['own', 'read', 'change', 'delete'] loop
        n := 0;
        begin
          execute 'set local role ' || ro;
          if op = 'own' then execute format('select count(*) from public.%I where client_id = %L', t.tbl, a) into n;
          elsif op = 'read' then execute format('select count(*) from public.%I where client_id = %L', t.tbl, b) into n;
          elsif op = 'change' then execute format('update public.%I set client_id = client_id where client_id = %L', t.tbl, b); get diagnostics n = row_count;
          else execute format('delete from public.%I where client_id = %L', t.tbl, b); get diagnostics n = row_count;
          end if;
        exception when insufficient_privilege then n := 0;
        end;
        reset role;
        if op = 'own' then
          if ro = 'authenticated' and n > 0 then own_seen := own_seen + 1; end if;
          if ro = 'anon' and n > 0 then leaks := leaks || format(' visitor reads %s;', t.tbl); end if;
        elsif n > 0 then leaks := leaks || format(' %s can %s %s;', ro, op, t.tbl);
        end if;
      end loop;
    end loop;
  end loop;
  if leaks <> '' then raise exception 'WALL BROKEN:%', leaks; end if;
  -- Not an empty test: plenty of tables were tried, and the client does see their OWN rows in many of them.
  if tables_checked < 140 or own_seen < 60 then raise exception 'wall test proves too little: % tables, own rows seen in %', tables_checked, own_seen; end if;
  raise notice 'walls hold: % tables, own rows seen in %', tables_checked, own_seen;
end $$;
select 'DRAFT_TEST_OK';
rollback;

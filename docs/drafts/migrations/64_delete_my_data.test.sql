-- Sidecar test for draft 64 (a deleted client is really gone from every table, everybody else is untouched, and nothing is deleted while the switch is off).
-- Fills EVERY table that has a client_id for two made-up clients, the same way as the tenant wall test. Rolled back. Must end by selecting DRAFT_TEST_OK.
begin;
select set_config('request.jwt.claim.role', 'service_role', true);
insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
 ('eeeeeeee-0000-0000-0000-0000000064a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','erase-a@synthetic.invalid','',now(),'{}','{"business_name":"Erase Test A","product_family_slug":"business"}'),
 ('eeeeeeee-0000-0000-0000-0000000064b2','00000000-0000-0000-0000-000000000000','authenticated','authenticated','erase-b@synthetic.invalid','',now(),'{}','{"business_name":"Erase Test B","product_family_slug":"business"}'),
 ('eeeeeeee-0000-0000-0000-0000000064c3','00000000-0000-0000-0000-000000000000','authenticated','authenticated','erase-owner@synthetic.invalid','',now(),'{}','{}');
insert into public.owner_users(auth_user_id) values ('eeeeeeee-0000-0000-0000-0000000064c3');

-- Rows that refuse to go while something points at them, so the order really is tested.
do $$
declare a uuid := (select id from public.clients where auth_user_id = 'eeeeeeee-0000-0000-0000-0000000064a1'); b uuid := (select id from public.clients where auth_user_id = 'eeeeeeee-0000-0000-0000-0000000064b2'); p uuid; ref uuid;
begin
  insert into public.projects(client_id, project_name) values (a, 'Erase site') returning id into p;
  insert into public.payment_records(client_id, provider, status, amount, currency, external_payment_id, note) values (a, 'stripe', 'active', 50, 'USD', 'pay-erase-1', 'paid by Someone Private');
  insert into public.nxq_waitlist_signups(email, source, consent_version, consent_at) values ('erase-a@synthetic.invalid', 'test', 'v1', now());
  set local session_replication_role = replica;
  insert into public.nxq_referral_attributions(referrer_client_id, referred_client_id, referral_code) values (b, a, 'ERASE') returning id into ref;
  insert into public.nxq_referral_credit_ledger(client_id, attribution_id, entry_type, status, amount, idempotency_key, description) values (b, ref, 'earned', 'available', 10, 'erase-test-1', 'reward');
  set local session_replication_role = origin;
end $$;

set local session_replication_role = replica;
do $$
declare r record;
begin
  for r in select conrelid::regclass as tbl, conname from pg_constraint where contype = 'c' and connamespace = 'public'::regnamespace loop
    execute format('alter table %s drop constraint %I', r.tbl, r.conname);
  end loop;
end $$;

create temp table erase_tables(tbl text primary key, filled boolean) on commit drop;
do $$
declare t record; c record; who record; cols text; vals text; have boolean;
begin
  for t in select k.oid, k.relname from pg_class k where k.relnamespace = 'public'::regnamespace and k.relkind = 'r'
           and exists (select 1 from pg_attribute a where a.attrelid = k.oid and a.attname = 'client_id' and not a.attisdropped) loop
    for who in select id from public.clients where auth_user_id in ('eeeeeeee-0000-0000-0000-0000000064a1', 'eeeeeeee-0000-0000-0000-0000000064b2') loop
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
        raise exception 'could not fill table % for the deletion test (teach this test its column types): %', t.relname, sqlerrm;
      end;
    end loop;
    insert into erase_tables values (t.relname, true);
  end loop;
end $$;
set local session_replication_role = origin;

-- A booking that holds on to its service, and a service that refuses to go while it does.
set local session_replication_role = replica;
update public.booking_appointment_requests q set service_definition_id = d.id, workspace_id = d.workspace_id, project_id = d.project_id
  from public.booking_service_definitions d join public.clients c on c.id = d.client_id where c.auth_user_id = 'eeeeeeee-0000-0000-0000-0000000064a1' and q.client_id = c.id;
set local session_replication_role = origin;
do $$ begin
  delete from public.booking_service_definitions d using public.clients c where c.id = d.client_id and c.auth_user_id = 'eeeeeeee-0000-0000-0000-0000000064a1';
  raise exception 'TEST: the service went although a booking holds on to it';
exception when foreign_key_violation or restrict_violation then null; end $$;

create temp table erase_before on commit drop as select tbl, 0::bigint as rows_b from erase_tables;
create function pg_temp.act_as(who text, role_name text, claims text) returns void language sql as $$
  select set_config('request.jwt.claim.sub', who, true), set_config('request.jwt.claim.role', role_name, true), set_config('request.jwt.claims', claims, true);
$$;
do $$
declare
  a uuid := (select id from public.clients where auth_user_id = 'eeeeeeee-0000-0000-0000-0000000064a1'); b uuid := (select id from public.clients where auth_user_id = 'eeeeeeee-0000-0000-0000-0000000064b2');
  t record; n bigint; answer jsonb; request_id uuid; kept text := ''; login constant text := 'eeeeeeee-0000-0000-0000-0000000064a1'; just_now text; long_ago text;
begin
  for t in select tbl from erase_tables loop execute format('select count(*) from public.%I where client_id = $1', t.tbl) into n using b; update erase_before set rows_b = n where tbl = t.tbl; end loop;
  delete from public.data_subject_requests where client_id = a;
  insert into public.data_subject_requests(client_id, request_type, status, result) values (a, 'export', 'ready', '{"client_profile":{"business_name":"Erase Test A"}}');
  perform set_config('session_replication_role', 'replica', true); update public.clients set billing_status = 'active', billing_provider = 'stripe', cancelled_at = null, status = 'approved' where id = a; perform set_config('session_replication_role', 'origin', true);
  just_now := json_build_object('sub', login, 'role', 'authenticated', 'aal', 'aal1', 'amr', json_build_array(json_build_object('method', 'password', 'timestamp', extract(epoch from now())::bigint - 30)))::text;
  long_ago := json_build_object('sub', login, 'role', 'authenticated', 'aal', 'aal1', 'amr', json_build_array(json_build_object('method', 'password', 'timestamp', extract(epoch from now())::bigint - 3600)))::text;

  -- Asking: only right after a password, never by an owner.
  perform pg_temp.act_as(login, 'authenticated', long_ago);
  begin perform public.confirm_current_account_deletion(); raise exception 'TEST: an old login was enough'; exception when others then if sqlerrm not like 'Enter your password again%' then raise; end if; end;
  perform pg_temp.act_as(login, 'authenticated', just_now);
  answer := public.confirm_current_account_deletion();
  if (answer->>'erase_after')::timestamptz < now() + interval '29 days' then raise exception 'there must be 30 days to change your mind, got %', answer; end if;
  if public.confirm_current_account_deletion()->>'request_code' <> answer->>'request_code' then raise exception 'asking twice must stay one request'; end if;
  select id into request_id from public.data_subject_requests where client_id = a and request_type = 'delete';
  if not public.cancel_current_account_deletion() then raise exception 'changing your mind must work'; end if;
  if (select status from public.data_subject_requests where id = request_id) <> 'cancelled' then raise exception 'changing your mind must work'; end if;
  answer := public.confirm_current_account_deletion();
  select id into request_id from public.data_subject_requests where client_id = a and request_type = 'delete' and status = 'queued';
  begin perform public.owner_data_deletions(); raise exception 'TEST: a client read the owner list'; exception when others then if sqlerrm not like 'Owner access%' then raise; end if; end;

  -- Nothing happens before the day, with the switch off, or while they still pay.
  perform pg_temp.act_as('', 'service_role', '{}');
  update public.nxq_data_deletion_settings set enabled = true;
  if public.nxq_next_due_deletion() is not null then raise exception 'deleted before the day'; end if;
  update public.data_subject_requests set due_at = now() - interval '1 minute' where id = request_id;
  if public.nxq_next_due_deletion() is not null then raise exception 'deleted a client who still pays'; end if;
  perform set_config('session_replication_role', 'replica', true); update public.clients set billing_status = 'cancelled', cancelled_at = now() where id = a; perform set_config('session_replication_role', 'origin', true);
  update public.nxq_data_deletion_settings set enabled = false;
  if public.nxq_next_due_deletion() is not null then raise exception 'deleted with the switch off'; end if;
  begin perform public.nxq_erase_client(request_id); raise exception 'TEST: erased with the switch off'; exception when others then if sqlerrm not like 'Deleting data is switched off%' then raise; end if; end;
  update public.nxq_data_deletion_settings set enabled = true;
  begin perform public.nxq_erase_client(request_id); raise exception 'TEST: erased before it was picked up'; exception when others then if sqlerrm not like 'This deletion is not due%' then raise; end if; end;
  if public.nxq_next_due_deletion()->>'request_id' <> request_id::text then raise exception 'a due deletion must be picked up'; end if;
  if public.nxq_next_due_deletion() is not null then raise exception 'picked up twice at the same time'; end if;
  begin perform public.nxq_finish_deletion(request_id); raise exception 'TEST: finished before the rows were gone'; exception when others then if sqlerrm not like 'This deletion is not finished%' then raise; end if; end;

  -- Files first.
  insert into storage.objects(bucket_id, name) values ('client-uploads', a::text || '/photo.jpg'), ('client-uploads', b::text || '/photo.jpg');
  if (select count(*) from public.nxq_deletion_files(request_id)) <> 1 then raise exception 'only their own files belong on the list'; end if;
  begin perform public.nxq_erase_client(request_id); raise exception 'TEST: rows went before the files'; exception when others then if sqlerrm not like 'Files must be removed first%' then raise; end if; end;
  delete from storage.objects where name like a::text || '/%';

  answer := public.nxq_erase_client(request_id);
  if answer->>'login' <> login then raise exception 'the login must go too, got %', answer; end if;
  if public.nxq_erase_client(request_id)->>'login' <> login then raise exception 'a run that was cut off must be able to go on'; end if;
  delete from auth.users where id = login::uuid; -- the worker does this through the login service
  perform public.nxq_finish_deletion(request_id);

  -- Gone everywhere: no table in the whole database still knows them. Kept: the payment, without contact details, and the note that they were deleted.
  for t in select relname as tbl from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' loop
    execute format('select count(*) from public.%I x where to_jsonb(x)::text ~* $1', t.tbl) into n using a::text || '|' || login || '|erase-a@synthetic|Someone Private';
    if n > 0 then kept := kept || format(' %s (%s)', t.tbl, n); end if;
  end loop;
  if kept <> '' then raise exception 'still there after the deletion:%', kept; end if;
  if (select count(*) from public.nxq_kept_payments where business_name = 'Erase Test A' and amount = 50 and payment_reference = 'pay-erase-1' and kept_until > current_date + 2500) <> 1 then raise exception 'the payment must be kept for tax law'; end if;
  if (select status from public.data_subject_requests where id = request_id) <> 'completed' then raise exception 'the request must end as completed'; end if;

  -- Everybody else has everything they had, also the reward they earned.
  for t in select tbl, rows_b from erase_before loop
    execute format('select count(*) from public.%I where client_id = $1', t.tbl) into n using b;
    if n <> t.rows_b then raise exception 'another client lost rows in %: % before, % after', t.tbl, t.rows_b, n; end if;
  end loop;
  if not exists (select 1 from storage.objects where name = b::text || '/photo.jpg') then raise exception 'another client lost a file'; end if;
  if (select count(*) from erase_before where rows_b > 0) < 140 then raise exception 'this test proves too little'; end if;

  -- Clients who left: only when the owner chose a number of days, told 30 days before, back out by coming back.
  perform set_config('session_replication_role', 'replica', true); update public.clients set billing_status = 'cancelled', cancelled_at = now() - interval '80 days', qa_only = false where id = b; perform set_config('session_replication_role', 'origin', true);
  delete from public.data_subject_requests where client_id = b;
  if public.nxq_schedule_left_clients() <> 0 then raise exception 'must stay off until the owner picks a number of days'; end if;
  update public.nxq_data_deletion_settings set delete_left_clients_after_days = 90;
  if public.nxq_schedule_left_clients() <> 1 or public.nxq_schedule_left_clients() <> 0 then raise exception 'one notice per client who left'; end if;
  if (select due_at from public.data_subject_requests where client_id = b) < now() + interval '29 days' then raise exception 'they must get 30 days'; end if;
  if not exists (select 1 from public.notification_deliveries where client_id = b and template_key = 'privacy_delete_scheduled') then raise exception 'they must be told'; end if;
  perform set_config('session_replication_role', 'replica', true); update public.clients set cancelled_at = null, billing_status = 'active' where id = b; perform set_config('session_replication_role', 'origin', true);
  perform public.nxq_schedule_left_clients();
  if (select status from public.data_subject_requests where client_id = b) <> 'cancelled' then raise exception 'whoever comes back is not deleted'; end if;

  -- The owner: sees the list, ticks off the work by hand, and can never be erased.
  perform pg_temp.act_as('eeeeeeee-0000-0000-0000-0000000064c3', 'authenticated', json_build_object('sub', 'eeeeeeee-0000-0000-0000-0000000064c3', 'role', 'authenticated')::text);
  if public.owner_data_deletions()->'requests'->0->>'business_name' <> 'Erase Test A' then raise exception 'the owner must see what is left to do by hand, got %', public.owner_data_deletions(); end if;
  perform public.owner_decide_data_deletion(request_id, 'steps_done');
  if exists (select 1 from public.data_subject_requests where id = request_id and result::text like '%Erase Test A%') then raise exception 'the name must be forgotten once the work is done'; end if;
  perform public.owner_set_data_deletion(false, null);
  begin perform public.confirm_current_account_deletion(); raise exception 'TEST: an owner asked'; exception when others then if sqlerrm not like 'An owner account%' then raise; end if; end;
  perform pg_temp.act_as('', 'service_role', '{}');
  perform public.dispatch_due_deletions();

  if has_function_privilege('authenticated', 'public.nxq_erase_client(uuid)', 'execute') or has_function_privilege('anon', 'public.confirm_current_account_deletion()', 'execute')
     or has_function_privilege('authenticated', 'public.nxq_next_due_deletion()', 'execute') or has_function_privilege('authenticated', 'public.nxq_finish_deletion(uuid)', 'execute')
     or has_function_privilege('authenticated', 'public.dispatch_due_deletions()', 'execute') or has_table_privilege('authenticated', 'public.nxq_data_deletion_settings', 'update') then raise exception 'these are for the server only'; end if;
end $$;
select 'DRAFT_TEST_OK';
rollback;

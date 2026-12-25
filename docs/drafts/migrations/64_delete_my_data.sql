-- DRAFT 64 (2026-12-25, NOT applied): "Delete my data" that really deletes. OFF after applying: the owner switches it on at /owner/security.
-- The way it goes: the client asks and proves it is them (a password or code entered in the last ten minutes) -> 30 days to download their data or change their mind ->
-- a worker removes their files, then every row that belongs to them, then their login. A client who is still paying is never erased: the owner stops the payment first.
-- Left on purpose: what was paid, when and how much tax (tax law), without contact details, for seven years. Backups still hold the data until they expire by themselves.
-- Clients who cancelled can be erased by themselves after a number of days the owner chooses (empty = never). They are told 30 days before.
-- Needs the process-data-subject-request function of the same commit. Works with or without draft 55.

create table if not exists public.nxq_data_deletion_settings (
  singleton boolean primary key default true check (singleton),
  enabled boolean not null default false,
  delete_left_clients_after_days integer check (delete_left_clients_after_days between 60 and 3650),
  updated_at timestamptz not null default now()
);
insert into public.nxq_data_deletion_settings(singleton) values (true) on conflict do nothing;
create table if not exists public.nxq_kept_payments (
  id uuid primary key,
  business_name text not null,
  amount numeric not null,
  tax_amount numeric not null default 0,
  currency text not null,
  provider text not null,
  payment_reference text,
  paid_at timestamptz not null,
  kept_until date not null
);
alter table public.nxq_data_deletion_settings enable row level security;
alter table public.nxq_kept_payments enable row level security;
revoke all on public.nxq_data_deletion_settings, public.nxq_kept_payments from public, anon, authenticated;
grant select on public.nxq_kept_payments to authenticated;
drop policy if exists nxq_kept_payments_owner_read on public.nxq_kept_payments;
create policy nxq_kept_payments_owner_read on public.nxq_kept_payments for select to authenticated using (exists (select 1 from public.owner_users o where o.auth_user_id = auth.uid()));
comment on table public.nxq_kept_payments is 'What erased clients paid, kept for tax law only. No contact details. Removed by itself after kept_until.';

-- Entered a password or a code in the last ten minutes? (the "amr" list Supabase puts in every session)
create or replace function public.nxq_just_signed_in()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from jsonb_array_elements(case when jsonb_typeof(auth.jwt()->'amr') = 'array' then auth.jwt()->'amr' else '[]'::jsonb end) step
    where jsonb_typeof(step) = 'object' and step->>'method' in ('password', 'totp') and (step->>'timestamp') ~ '^[0-9]{1,12}$'
      and (step->>'timestamp')::bigint > extract(epoch from now()) - 600);
$$;
revoke all on function public.nxq_just_signed_in() from public, anon, authenticated, service_role;

create or replace function public.nxq_tell_about_deletion(target_client_id uuid, target_kind text, target_template text, target_subject text, target_body text)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.notification_deliveries(client_id, channel, recipient_kind, template_key, subject, body, priority)
  values (target_client_id, 'in_app', target_kind, target_template, target_subject, target_body, 'high');
$$;
revoke all on function public.nxq_tell_about_deletion(uuid, text, text, text, text) from public, anon, authenticated, service_role;

create or replace function public.confirm_current_account_deletion()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare me public.clients%rowtype; found_request public.data_subject_requests%rowtype;
begin
  if auth.uid() is null then raise exception 'Please sign in.'; end if;
  if exists (select 1 from public.owner_users where auth_user_id = auth.uid()) then raise exception 'An owner account cannot be deleted here.'; end if;
  if not public.nxq_just_signed_in() then raise exception 'Enter your password again to confirm it is you.'; end if;
  select * into me from public.clients where auth_user_id = auth.uid() order by created_at desc limit 1 for update;
  if not found then raise exception 'There is no client account for this login.'; end if;
  select * into found_request from public.data_subject_requests
   where client_id = me.id and request_type = 'delete' and status in ('submitted', 'identity_check', 'queued', 'processing') order by requested_at desc limit 1 for update;
  if found_request.status in ('queued', 'processing') then return jsonb_build_object('request_code', found_request.request_code, 'erase_after', found_request.due_at); end if;
  if found_request.id is null then
    insert into public.data_subject_requests(nxq_account_id, client_id, request_type, status, requested_by_auth_user_id)
    values (me.nxq_account_id, me.id, 'delete', 'identity_check', auth.uid()) returning * into found_request;
  end if;
  update public.data_subject_requests
     set status = 'queued', due_at = now() + interval '30 days', scope = coalesce(scope, '{}'::jsonb) || jsonb_build_object('confirmed_at', now(), 'reason', 'asked'), result = '{}'::jsonb, updated_at = now()
   where id = found_request.id returning * into found_request;
  perform public.nxq_tell_about_deletion(me.id, 'client', 'privacy_delete_scheduled', 'Your data will be deleted',
    'Your account and everything in it will be deleted after ' || to_char(found_request.due_at, 'YYYY-MM-DD') || '. Until then you can download your data or stop this under Security and privacy.');
  perform public.nxq_tell_about_deletion(me.id, 'owner', 'security_owner_deletion_asked', 'A client asked to delete their data',
    coalesce(me.business_name, 'A client') || ' asked to delete their account. If they still pay, stop their payment first. It is listed on your Security page.');
  return jsonb_build_object('request_code', found_request.request_code, 'erase_after', found_request.due_at);
end;
$$;

create or replace function public.cancel_current_account_deletion()
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.data_subject_requests r set status = 'cancelled', updated_at = now()
   where r.request_type = 'delete' and r.status in ('submitted', 'identity_check', 'queued')
     and r.client_id in (select id from public.clients where auth_user_id = auth.uid());
  return found;
end;
$$;

-- Everything below is for the server and the owner.
create or replace function public.nxq_schedule_left_clients()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare wait_days integer := (select delete_left_clients_after_days from public.nxq_data_deletion_settings where enabled); c record; made integer := 0; erase_on timestamptz;
begin
  if wait_days is null then return 0; end if;
  -- Whoever came back is no longer on the list.
  update public.data_subject_requests r set status = 'cancelled', updated_at = now()
    from public.clients k where k.id = r.client_id and k.cancelled_at is null and r.request_type = 'delete' and r.status = 'queued' and r.scope->>'reason' = 'left';
  for c in select k.* from public.clients k
            where k.cancelled_at < now() - make_interval(days => wait_days - 30) and k.billing_status::text not in ('active', 'past_due', 'freeze_review', 'frozen') and not k.qa_only
              and not exists (select 1 from public.owner_users o where o.auth_user_id = k.auth_user_id)
              and not exists (select 1 from public.data_subject_requests r where r.client_id = k.id and r.request_type = 'delete' and r.requested_at > k.cancelled_at)
            limit 50 loop
    erase_on := greatest(c.cancelled_at + make_interval(days => wait_days), now() + interval '30 days');
    insert into public.data_subject_requests(nxq_account_id, client_id, request_type, status, requested_by_auth_user_id, due_at, scope)
    values (c.nxq_account_id, c.id, 'delete', 'queued', c.auth_user_id, erase_on, jsonb_build_object('reason', 'left', 'confirmed_at', now()));
    perform public.nxq_tell_about_deletion(c.id, 'client', 'privacy_delete_scheduled', 'Your data will be deleted',
      'You cancelled your plan a while ago, so we will delete your account and everything in it after ' || to_char(erase_on, 'YYYY-MM-DD') || '. Until then you can download your data or stop this under Security and privacy.');
    made := made + 1;
  end loop;
  return made;
end;
$$;

create or replace function public.nxq_next_due_deletion()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare r record;
begin
  if not coalesce((select enabled from public.nxq_data_deletion_settings), false) then return null; end if;
  select q.id into r
    from public.data_subject_requests q left join public.clients c on c.id = q.client_id
   where q.request_type = 'delete' and q.scope ? 'confirmed_at'
     and ((q.status = 'queued' and q.due_at <= now() and c.id is not null
           and (c.billing_status::text not in ('active', 'past_due', 'freeze_review', 'frozen') or coalesce(c.billing_provider, '') = 'complimentary' or c.cancelled_at is not null))
       or (q.status = 'processing' and q.updated_at < now() - interval '10 minutes')) -- a run that was cut off goes on where it stopped
   order by q.due_at limit 1 for update of q skip locked;
  if not found then return null; end if;
  update public.data_subject_requests set status = 'processing', updated_at = now() where id = r.id;
  return jsonb_build_object('request_id', r.id);
end;
$$;

-- Every upload path starts with the client's id, in every bucket.
create or replace function public.nxq_deletion_files(target_request_id uuid)
returns table(bucket text, path text)
language sql
stable
security definer
set search_path = public
as $$
  select o.bucket_id, o.name from public.data_subject_requests r join storage.objects o on o.name like r.client_id::text || '/%'
   where r.id = target_request_id and r.status = 'processing' and r.request_type = 'delete' and r.client_id is not null
   order by 1, 2 limit 500;
$$;

create or replace function public.nxq_erase_client(target_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.data_subject_requests%rowtype; me public.clients%rowtype; t record; steps jsonb; login uuid; login_email text; before integer; tables text[]; todo text[]; removed bigint := 0; n bigint;
begin
  -- One client can own a lot of rows; never wait on a busy table for long, the next run tries again.
  perform set_config('lock_timeout', '10s', true);
  if not coalesce((select enabled from public.nxq_data_deletion_settings), false) then raise exception 'Deleting data is switched off.'; end if;
  select * into r from public.data_subject_requests where id = target_request_id and request_type = 'delete' and status = 'processing' and scope ? 'confirmed_at' for update;
  if not found then raise exception 'This deletion is not due.'; end if;
  if r.client_id is null then return jsonb_build_object('already_erased', true, 'login', r.requested_by_auth_user_id); end if; -- cut off after the rows, before the login
  select * into me from public.clients where id = r.client_id for update;
  login := me.auth_user_id; select lower(email) into login_email from auth.users where id = login;
  if exists (select 1 from public.owner_users where auth_user_id = me.auth_user_id) then raise exception 'An owner account is never erased.'; end if;
  if exists (select 1 from public.nxq_deletion_files(target_request_id)) then raise exception 'Files must be removed first.'; end if;

  -- What the owner still has to remove by hand in other services. Forgotten again when the owner ticks it off.
  steps := jsonb_build_object(
    'business_name', me.business_name,
    'websites', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('netlify_site_id', d.netlify_site_id, 'github', nullif(concat_ws('/', d.github_owner, d.github_repo), ''), 'address', d.production_url))), '[]'::jsonb) from public.project_deployment_configs d where d.client_id = me.id),
    'stripe_customer', (select max(l.provider_customer_id) from public.billing_provider_customer_links l where l.client_id = me.id));

  insert into public.nxq_kept_payments(id, business_name, amount, tax_amount, currency, provider, payment_reference, paid_at, kept_until)
  select p.id, coalesce(me.business_name, 'Client'), p.amount, coalesce((to_jsonb(p)->>'tax_amount')::numeric, 0), coalesce(p.currency, 'USD'), coalesce(p.provider, 'manual'), p.external_payment_id, p.created_at, (p.created_at + interval '7 years')::date
    from public.payment_records p where p.client_id = me.id and p.amount > 0
  union all
  select e.id, coalesce(me.business_name, 'Client'), e.amount, 0, coalesce(e.currency, 'USD'), e.provider_key, e.provider_event_id, e.occurred_at, (e.occurred_at + interval '7 years')::date
    from public.billing_provider_events e where e.client_id = me.id and e.event_type = 'payment_succeeded' and e.applied and not e.ignored and e.amount > 0
  on conflict (id) do nothing;

  -- Another client's referral reward stays theirs; only the link to this client goes.
  update public.nxq_referral_credit_ledger l set attribution_id = null
    from public.nxq_referral_attributions a where a.id = l.attribution_id and me.id in (a.referrer_client_id, a.referred_client_id) and l.client_id <> me.id;
  delete from public.owner_ai_messages where related_client_id = me.id;

  -- Table by table. One that something else still points at waits for the next round.
  select array_agg(c.relname::text) into todo from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attname = 'client_id' and not a.attisdropped
   where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname not in ('data_subject_requests');
  loop
    tables := todo; todo := '{}'; before := cardinality(tables);
    for t in select unnest(tables) as name loop
      begin
        execute format('delete from public.%I where client_id = $1', t.name) using me.id;
        get diagnostics n = row_count; removed := removed + n;
      exception when foreign_key_violation or restrict_violation then todo := todo || t.name;
      end;
    end loop;
    exit when cardinality(todo) = 0 or cardinality(todo) = before;
  end loop;
  delete from public.data_subject_requests where client_id = me.id and id <> r.id; -- earlier downloads hold their data
  delete from public.clients where id = me.id;
  if exists (select 1 from public.clients where id = me.id) then raise exception 'The client could not be erased.'; end if;
  -- Kept outside their account: the waiting list and our own list of companies to write to. Whoever asked not to be contacted stays on that "do not contact" list.
  delete from public.nxq_waitlist_signups where lower(email) in (lower(me.contact_email), login_email);
  delete from public.nxq_sales_prospects where lower(contact_email) in (lower(me.contact_email), login_email) and do_not_contact_at is null;
  -- The login goes too, unless it opens something else.
  if r.requested_by_auth_user_id is distinct from me.auth_user_id or exists (select 1 from public.clients where auth_user_id = me.auth_user_id) then login := null; end if;
  update public.data_subject_requests set requested_by_auth_user_id = login, result = jsonb_build_object('erased_at', now(), 'rows_removed', removed, 'by_hand', steps), scope = scope - 'source', updated_at = now() where id = r.id;
  return jsonb_build_object('rows_removed', removed, 'login', login);
end;
$$;

create or replace function public.nxq_finish_deletion(target_request_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.data_subject_requests set status = 'completed', completed_at = now(), requested_by_auth_user_id = null, last_error = null, updated_at = now()
   where id = target_request_id and request_type = 'delete' and status = 'processing' and client_id is null;
  if not found then raise exception 'This deletion is not finished.'; end if;
  perform public.nxq_tell_about_deletion(null, 'owner', 'security_owner_deletion_done', 'A client''s data was deleted', 'Their website, its code and their Stripe customer still have to be removed by hand. The list is on your Security page.');
end;
$$;

create or replace function public.owner_data_deletions()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not exists (select 1 from public.owner_users where auth_user_id = auth.uid()) then raise exception 'Owner access required.'; end if;
  return jsonb_build_object(
    'enabled', (select enabled from public.nxq_data_deletion_settings),
    'left_after_days', (select delete_left_clients_after_days from public.nxq_data_deletion_settings),
    'requests', (select coalesce(jsonb_agg(item order by erase_after), '[]'::jsonb) from (
      select q.due_at as erase_after, jsonb_build_object('id', q.id, 'code', q.request_code, 'status', q.status, 'erase_after', q.due_at, 'reason', coalesce(q.scope->>'reason', 'asked'),
        'business_name', coalesce(c.business_name, q.result->'by_hand'->>'business_name'),
        'still_paying', c.id is not null and c.billing_status::text in ('active', 'past_due', 'freeze_review', 'frozen') and coalesce(c.billing_provider, '') <> 'complimentary' and c.cancelled_at is null,
        'by_hand', q.result->'by_hand', 'problem', q.last_error) as item
      from public.data_subject_requests q left join public.clients c on c.id = q.client_id
      where q.request_type = 'delete' and (q.status in ('submitted', 'identity_check', 'queued', 'processing') or (q.status = 'completed' and q.result ? 'by_hand'))
      order by q.due_at limit 100) list));
end;
$$;

create or replace function public.owner_set_data_deletion(target_enabled boolean, target_left_after_days integer default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (select 1 from public.owner_users where auth_user_id = auth.uid()) then raise exception 'Owner access required.'; end if;
  update public.nxq_data_deletion_settings set enabled = coalesce(target_enabled, false), delete_left_clients_after_days = target_left_after_days, updated_at = now() where singleton;
end;
$$;

-- 'stop' ends a deletion that has not started; 'steps_done' forgets the list of things to remove by hand.
create or replace function public.owner_decide_data_deletion(target_request_id uuid, target_decision text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (select 1 from public.owner_users where auth_user_id = auth.uid()) then raise exception 'Owner access required.'; end if;
  if target_decision = 'stop' then
    update public.data_subject_requests set status = 'cancelled', updated_at = now() where id = target_request_id and request_type = 'delete' and status in ('submitted', 'identity_check', 'queued');
  elsif target_decision = 'steps_done' then
    update public.data_subject_requests set result = result - 'by_hand', updated_at = now() where id = target_request_id and request_type = 'delete' and status = 'completed';
  else raise exception 'Unknown decision.';
  end if;
  if not found then raise exception 'That is no longer possible for this request.'; end if;
end;
$$;

create or replace function public.dispatch_due_deletions()
returns void
language plpgsql
security definer
set search_path = public, vault, net
as $$
declare
  base_url text := (select decrypted_secret from vault.decrypted_secrets where name = 'nxq_runtime_function_base_url' order by created_at desc limit 1);
  worker_token text := (select decrypted_secret from vault.decrypted_secrets where name = 'nxq_automation_worker_token' order by created_at desc limit 1);
begin
  delete from public.nxq_kept_payments where kept_until < current_date;
  if not coalesce((select enabled from public.nxq_data_deletion_settings), false) then return; end if;
  perform public.nxq_schedule_left_clients();
  if not exists (select 1 from public.data_subject_requests where request_type = 'delete' and status in ('queued', 'processing') and due_at <= now()) then return; end if;
  if nullif(btrim(base_url), '') is null or nullif(btrim(worker_token), '') is null then return; end if;
  perform net.http_post(url := base_url || '/process-data-subject-request', headers := jsonb_build_object('Content-Type', 'application/json', 'x-nxq-worker-token', worker_token), body := '{"mode":"deletions"}'::jsonb, timeout_milliseconds := 5000);
end;
$$;

revoke all on function public.confirm_current_account_deletion(), public.cancel_current_account_deletion(), public.owner_data_deletions(), public.owner_set_data_deletion(boolean, integer), public.owner_decide_data_deletion(uuid, text),
  public.nxq_schedule_left_clients(), public.nxq_next_due_deletion(), public.nxq_deletion_files(uuid), public.nxq_erase_client(uuid), public.nxq_finish_deletion(uuid), public.dispatch_due_deletions() from public, anon, authenticated, service_role;
grant execute on function public.confirm_current_account_deletion(), public.cancel_current_account_deletion(), public.owner_data_deletions(), public.owner_set_data_deletion(boolean, integer), public.owner_decide_data_deletion(uuid, text) to authenticated;
grant execute on function public.nxq_next_due_deletion(), public.nxq_deletion_files(uuid), public.nxq_erase_client(uuid), public.nxq_finish_deletion(uuid) to service_role;

do $$ begin if exists (select 1 from cron.job where jobname = 'nxq-due-deletions') then perform cron.unschedule('nxq-due-deletions'); end if; end $$;
-- After the nightly backup window, twice an hour for two hours, so that several deletions fit in one night.
select cron.schedule('nxq-due-deletions', '20,50 10-11 * * *', $cron$select public.dispatch_due_deletions();$cron$);

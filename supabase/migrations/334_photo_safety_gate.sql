-- 334 (promoted from draft 59, owner yes 2026-12-25; NOT applied until the guarded staging run): nothing a client uploads is shown, opened or downloaded before it passed the safety check.
-- Owner request 2026-12-25: "we need to close that up because we can't risk any viruses", "what do I do when I find a virus", and it must be impossible for the owner to open or download a caught file.
-- Test: 334_photo_safety_gate.test.sql; worker, screens and drift tests: scripts/test-photo-safety.mjs. Guide: docs/PHOTO_SAFETY_GATE.md.
--
-- WHAT IT DOES:
--  1. One door for every upload: the private folder whose files are all checked. No other folder takes a file from a client. A store picture is uploaded to the same private folder as every other file, with a note of where it should go.
--  2. The file check (Edge functions scan-client-file and check-my-upload) scans it, removes the hidden details (place, phone, date), puts the cleaned copy in the public folder and only then
--     calls finish_client_file_check(), which shows it on the product, as the logo or as the background. A caught file stays private and locked.
--     The same check looks for text written to an AI ("prompt injection"). Such a file is caught like a virus, with its own words for the client and the owner.
--  3. A caught file: the client gets one plain message, the owner gets one alert and a page with the facts, what was found and one button. Removing it needs the owner's press; the record is kept.
--     It can not be opened or downloaded by anyone: no button, no storage permission (only files that passed can be read, by the owner too), and the stored copy is scrambled into plain harmless text.
--  4. A stuck or unreachable virus check never releases a file: it is tried for about six hours, then waits for the owner's "check again".
--  5. A ceiling on how many uploads one client can send to the (paid) virus check.
-- ORDER, each with the owner's yes: this migration, then the functions deploy, then the site publish. In between, store pictures are refused with a plain message; nothing slips through.
-- Rollback: restore nxq_authorize_storage_upload (276), nxq_storage_upload_ticket_valid and its update policy (246), claim/fail/dispatch (144, 332), complete (332), the owner read policy (016). Take the files in <client>/locked/ out first.

-- 0. Animated product pictures (GIF) used to be allowed in the public folder, so the private folder accepts them too. Only the store picture function below registers one.
update storage.buckets set allowed_mime_types = array_append(allowed_mime_types, 'image/gif')
where id = 'client-files' and not ('image/gif' = any (coalesce(allowed_mime_types, '{}'::text[])));

-- 1. Where an uploaded store picture is meant to go, and how far it got.
create table if not exists public.store_photo_uploads (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  client_file_id uuid not null unique references public.client_files(id) on delete cascade,
  purpose text not null check (purpose in ('product', 'logo', 'background', 'page')),
  product_id uuid references public.commerce_products(id) on delete set null,
  background_overlay numeric(3,2) check (background_overlay is null or background_overlay between 0 and 0.75),
  -- checking: waits for the virus check. live: shown. caught: locked. unusable: not a real picture. not_needed: the product is gone or full, or a newer logo or background took its place.
  state text not null default 'checking' check (state in ('checking', 'live', 'caught', 'unusable', 'not_needed')),
  public_url text,
  notice_hidden boolean not null default false,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
create index if not exists store_photo_uploads_client_idx on public.store_photo_uploads (client_id, purpose, created_at desc);
create index if not exists store_photo_uploads_product_idx on public.store_photo_uploads (product_id, created_at desc) where product_id is not null;
alter table public.store_photo_uploads enable row level security;
revoke all on table public.store_photo_uploads from public, anon, authenticated;
grant select, insert, update, delete on table public.store_photo_uploads to service_role;
comment on table public.store_photo_uploads is 'Store pictures on their way through the virus check: where each one should be shown and how far it got. Read and written only through functions.';

-- 2. Uploads: migration 276's function with two changes (marked NEW). Everything else is the same text.
create or replace function public.nxq_authorize_storage_upload(
  target_bucket_id text,target_object_path text,target_file_size bigint,target_mime_type text
)
returns jsonb language plpgsql security definer set search_path=public as $$
declare c record; max_size bigint; ticket_id uuid; key_value text; reserve_result jsonb; uploads_day integer; uploads_month integer;
begin
  if auth.role()<>'authenticated' or auth.uid() is null then raise exception 'Authenticated client access required.'; end if;
  select cl.id,cl.status::text client_status,cl.billing_status::text billing_status,cl.pipeline_stopped_at,
    pf.slug family_slug,pft.tier_key into c from public.clients cl
  join public.product_families pf on pf.id=cl.product_family_id and pf.is_active=true
  join public.product_family_tiers pft on pft.id=cl.product_tier_id and pft.product_family_id=pf.id and pft.is_active=true
  where cl.auth_user_id=auth.uid() order by cl.created_at desc limit 1 for update of cl;
  if c.id is null or c.pipeline_stopped_at is not null or c.billing_status not in ('active','past_due') then
    raise exception 'Upload denied by account, tier, or billing state.';
  end if;
  if c.client_status not in ('approved','active','overdue') then
    -- Paid clients may upload website PHOTOS (images only, client-files bucket only) while they set up, before the owner approves the setup.
    -- Billing being active is what makes this safe: unpaid accounts still cannot upload anything. Every other bucket and file type keeps the old rule.
    if not (c.client_status in ('lead','intake_received','needs_owner_review')
            and target_bucket_id='client-files'
            and lower(btrim(coalesce(target_mime_type,''))) in ('image/jpeg','image/png','image/webp')) then
      raise exception 'Upload denied by account, tier, or billing state.';
    end if;
  end if;
  if split_part(target_object_path,'/',1)<>c.id::text or target_object_path like '%..%' or target_object_path like '/%' then raise exception 'Upload path is outside this client workspace.'; end if;
  if target_bucket_id='client-files' then max_size:=26214400;
  -- NEW: client-files is the one door, because it is the one folder whose files are all checked. Store pictures go there too, see current_client_register_store_photo().
  elsif target_bucket_id in ('commerce-product-images','commerce-website-content','commerce-product-media') then raise exception 'Store pictures go through the safety check first.';
  else raise exception 'Unsupported upload bucket.'; end if;
  if target_file_size<=0 or target_file_size>max_size or nullif(btrim(target_mime_type),'') is null then raise exception 'Upload size or type is invalid.'; end if;
  -- NEW: every file is sent to a virus check that is paid per file, so one account can never run up the bill. 200 in a day covers a full store set-up.
  if target_bucket_id='client-files' then
    select count(*) filter (where created_at>now()-interval '1 day'),count(*) into uploads_day,uploads_month
    from public.nxq_storage_upload_tickets
    where client_id=c.id and bucket_id='client-files' and status in ('issued','consumed') and created_at>now()-interval '30 days';
    if uploads_day>=200 or uploads_month>=500 then raise exception 'Upload denied by the limit on new files.'; end if;
  end if;
  with expired as (
    update public.nxq_storage_upload_tickets
    set status='expired'
    where client_id=c.id and status='issued' and expires_at<=now()
    returning resource_idempotency_key
  )
  update public.nxq_client_resource_reservations reservation
  set status='released',released_at=now(),updated_at=now()
  where reservation.client_id=c.id and reservation.resource_key='storage_bytes'
    and reservation.status='reserved'
    and reservation.idempotency_key in (select resource_idempotency_key from expired);
  key_value:='storage-upload:'||encode(extensions.digest(target_bucket_id||':'||target_object_path,'sha256'),'hex');
  reserve_result:=public.nxq_reserve_client_resource(c.id,'storage_bytes',target_file_size,key_value,jsonb_build_object('bucket_id',target_bucket_id));
  if not coalesce((reserve_result->>'allowed')::boolean,false) then raise exception 'Upload denied by monthly storage limit.'; end if;
  insert into public.nxq_storage_upload_tickets(client_id,bucket_id,object_path,file_size,mime_type,resource_idempotency_key)
  values(c.id,target_bucket_id,target_object_path,target_file_size,btrim(target_mime_type),key_value)
  on conflict(bucket_id,object_path) do update set expires_at=now()+interval '15 minutes'
    where public.nxq_storage_upload_tickets.client_id=c.id and public.nxq_storage_upload_tickets.status='issued'
  returning id into ticket_id;
  if ticket_id is null then raise exception 'Upload ticket could not be issued.'; end if;
  return jsonb_build_object('ok',true,'ticket_id',ticket_id,'expires_in_seconds',900);
end; $$;
revoke all on function public.nxq_authorize_storage_upload(text,text,bigint,text) from public,anon,authenticated,service_role;
grant execute on function public.nxq_authorize_storage_upload(text,text,bigint,text) to authenticated;

-- Second lock on the same door: even an upload pass that was handed out before this migration no longer opens another folder.
create or replace function public.nxq_storage_upload_ticket_valid(target_bucket_id text,target_object_path text)
returns boolean language sql stable security definer set search_path=public as $$
  select target_bucket_id='client-files'
    and exists(select 1 from public.nxq_storage_upload_tickets t join public.clients c on c.id=t.client_id
    where t.bucket_id=target_bucket_id and t.object_path=target_object_path and t.status='issued'
      and t.expires_at>now() and c.auth_user_id=auth.uid());
$$;
revoke all on function public.nxq_storage_upload_ticket_valid(text,text) from public,anon,authenticated,service_role;
grant execute on function public.nxq_storage_upload_ticket_valid(text,text) to authenticated;
-- A stored file is never replaced by its sender; the app always sends a new one.
drop policy if exists nxq_ticketed_paid_storage_update on storage.objects;

-- 3. The client registers a store picture that sits in their private folder. Same rules as current_client_register_uploaded_file (185), plus where it should be shown.
create or replace function public.current_client_register_store_photo(
  target_storage_path text,
  target_file_name text,
  target_file_type text,
  target_file_size bigint,
  target_purpose text,
  target_product_id uuid default null,
  target_overlay numeric default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, storage
as $$
declare
  client_row public.clients%rowtype;
  file_id uuid;
  path_value text := btrim(coalesce(target_storage_path, ''));
  name_value text := btrim(coalesce(target_file_name, ''));
  type_value text := lower(btrim(coalesce(target_file_type, '')));
  pictures integer;
begin
  if auth.role() <> 'authenticated' or auth.uid() is null then raise exception 'Authenticated client access required.'; end if;
  select * into client_row from public.clients where auth_user_id = auth.uid() for update;
  if not found then raise exception 'Client account was not found.'; end if;
  if client_row.qa_only or client_row.pipeline_stopped_at is not null or client_row.status::text not in ('approved', 'active', 'overdue') then
    raise exception 'Client lifecycle does not allow file uploads.';
  end if;
  if path_value not like client_row.id::text || '/store-photos/%' or path_value like '%..%' or path_value like '%//%' then raise exception 'Storage path does not match this client workspace.'; end if;
  if length(name_value) not between 1 and 255 or name_value like '%/%' or position(chr(92) in name_value) > 0 then raise exception 'File name is invalid.'; end if;
  if target_file_size is null or target_file_size < 1 or target_file_size > 8388608 then raise exception 'File size must be between 1 byte and 8 MB.'; end if;
  if type_value not in ('image/jpeg', 'image/png', 'image/webp', 'image/gif') then raise exception 'This file type is not supported.'; end if;
  if target_purpose is null or target_purpose not in ('product', 'logo', 'background', 'page') then raise exception 'Choose where the picture goes.'; end if;
  if not exists (select 1 from storage.objects where bucket_id = 'client-files' and name = path_value)
     or not exists (select 1 from public.nxq_storage_upload_tickets where bucket_id = 'client-files' and object_path = path_value and client_id = client_row.id and status = 'consumed') then
    raise exception 'Uploaded storage object was not found.';
  end if;
  if exists (select 1 from public.client_files where bucket_id = 'client-files' and storage_path = path_value) then raise exception 'This uploaded file is already registered.'; end if;

  if target_purpose = 'product' then
    select jsonb_array_length(coalesce(p.image_urls, '[]'::jsonb)) into pictures from public.commerce_products p where p.id = target_product_id and p.client_id = client_row.id for update;
    if not found then raise exception 'Product was not found.'; end if;
    select pictures + count(*) into pictures from public.store_photo_uploads where product_id = target_product_id and state = 'checking';
    if pictures >= 8 then raise exception 'A product can have up to 8 images.'; end if;
  elsif target_purpose in ('logo', 'background') then
    if not exists (select 1 from public.commerce_storefronts where client_id = client_row.id) then raise exception 'Create your store first.'; end if;
    if target_overlay is not null and (target_purpose <> 'background' or target_overlay < 0 or target_overlay > 0.75) then raise exception 'background_overlay must be a number from 0 to 0.75.'; end if;
  end if;

  insert into public.client_files(client_id, bucket_name, bucket_id, storage_path, file_name, file_type, file_size, status, uploaded_at, expires_at)
  values (client_row.id, 'client-files', 'client-files', path_value, name_value, type_value, target_file_size, 'uploaded', now(), now() + interval '30 days')
  returning id into file_id; -- the insert trigger from migration 144 queues the virus check in the same step
  insert into public.store_photo_uploads(client_id, client_file_id, purpose, product_id, background_overlay)
  values (client_row.id, file_id, target_purpose, case when target_purpose = 'product' then target_product_id end, case when target_purpose = 'background' then target_overlay end);
  insert into public.activity_logs(client_id, actor_type, action, details)
  values (client_row.id, 'client', 'store_photo_uploaded', jsonb_build_object('file_id', file_id, 'purpose', target_purpose, 'product_id', target_product_id, 'quarantine_required', true));
  return jsonb_build_object('ok', true, 'file_id', file_id, 'state', 'checking');
end;
$$;

-- What the client sees next to their pictures: the ones still being checked and the ones that did not make it, newest first, plus the last picture made ready for the custom page.
create or replace function public.list_my_store_photos(target_purpose text, target_product_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare client_uuid uuid := public.current_client_id();
begin
  if client_uuid is null then raise exception 'Client workspace not found.'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('file_id', u.client_file_id, 'purpose', u.purpose, 'state', u.state, 'file_name', f.file_name, 'public_url', u.public_url, 'created_at', u.created_at,
             'delayed', u.state = 'checking' and s.attempts >= 2) order by u.created_at desc)
    from (select * from public.store_photo_uploads x
          where x.client_id = client_uuid and x.purpose = target_purpose and (target_product_id is null or x.product_id = target_product_id)
            and not x.notice_hidden and x.created_at > now() - interval '30 days' and (x.state in ('checking', 'caught', 'unusable') or (x.state = 'live' and x.purpose = 'page'))
          order by x.created_at desc limit 40) u
    join public.client_files f on f.id = u.client_file_id
    left join public.client_file_security_scans s on s.client_file_id = u.client_file_id
  ), '[]'::jsonb);
end;
$$;

-- "Got it" on a message about a picture that was not used. Hides the message only; the locked file and the owner's page are untouched.
create or replace function public.hide_my_store_photo_notice(target_file_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.store_photo_uploads set notice_hidden = true
  where client_file_id = target_file_id and client_id = public.current_client_id() and state in ('caught', 'unusable');
  return jsonb_build_object('ok', found);
end;
$$;

-- 4. The check itself. claim_next (144) also picks up a check that died half way, and one named file can be claimed right after its upload.
create or replace function public.claim_next_client_file_security_scan(worker_name text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare scan_row public.client_file_security_scans%rowtype;
begin
  if nullif(btrim(worker_name), '') is null then raise exception 'Worker name is required.'; end if;
  perform public.record_worker_heartbeat(worker_name, 'provider', 'healthy', jsonb_build_object('file_scan_claim_invoked_at', now()), null);
  select s.* into scan_row
  from public.client_file_security_scans s
  join public.client_files f on f.id = s.client_file_id
  where ((s.status in ('pending', 'error') and s.run_after <= now() and s.attempts < s.max_attempts)
         or (s.status = 'scanning' and s.updated_at < now() - interval '10 minutes' and s.attempts <= s.max_attempts))
    and coalesce(f.status, '') <> 'deleted'
  order by s.run_after asc, s.created_at asc
  for update of s skip locked
  limit 1;
  if not found then return null; end if;
  update public.client_file_security_scans set status = 'scanning', attempts = attempts + 1, last_error = null, updated_at = now()
  where id = scan_row.id returning * into scan_row;
  return to_jsonb(scan_row);
end;
$$;

create or replace function public.claim_client_file_check(worker_name text, target_file_id uuid, target_client_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare scan_row public.client_file_security_scans%rowtype;
begin
  if auth.role() <> 'service_role' then raise exception 'Service-role access required.'; end if;
  update public.client_file_security_scans s set status = 'scanning', attempts = s.attempts + 1, last_error = null, updated_at = now()
  from public.client_files f
  where s.client_file_id = target_file_id and s.client_id = target_client_id and f.id = s.client_file_id and coalesce(f.status, '') <> 'deleted'
    and s.status in ('pending', 'error') and s.run_after <= now() and s.attempts < s.max_attempts
  returning s.* into scan_row;
  if scan_row.id is null then return null; end if;
  return to_jsonb(scan_row);
end;
$$;

-- An outage of the virus check is not the file's fault: twelve tries over about six hours instead of five in half an hour. The owner hears about it once, after the fifth.
alter table public.client_file_security_scans alter column max_attempts set default 12;
create or replace function public.fail_client_file_security_scan(target_scan_id uuid, target_error text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  scan_row public.client_file_security_scans%rowtype;
  retry_minutes integer;
begin
  if auth.role() <> 'service_role' then raise exception 'Service-role access required.'; end if;
  select * into scan_row from public.client_file_security_scans where id = target_scan_id for update;
  if not found or scan_row.status <> 'scanning' then raise exception 'Security scan is not running.'; end if;
  retry_minutes := least(60, greatest(2, power(2, least(scan_row.attempts, 5))::integer));
  update public.client_file_security_scans
  set status = 'error', quarantine_status = 'restricted', last_error = left(coalesce(target_error, 'Unknown file scan failure.'), 2000),
      run_after = case when attempts >= max_attempts then run_after else now() + make_interval(mins => retry_minutes) end, updated_at = now()
  where id = target_scan_id returning * into scan_row;
  if scan_row.attempts >= least(5, scan_row.max_attempts) and not exists (
    select 1 from public.automation_escalations e where e.escalation_type = 'client_file_scan_exhausted' and e.status in ('open', 'acknowledged') and e.details ->> 'scan_id' = scan_row.id::text
  ) then
    insert into public.automation_escalations (client_id, escalation_type, severity, title, summary, details)
    values (scan_row.client_id, 'client_file_scan_exhausted', 'high', 'The virus check is not answering for a file',
      'An uploaded file could not be checked yet, so nobody can open it and it is not shown anywhere. '||public.brand_company_name()||' tries again by itself for a few hours. Open Client files to start it again after that.',
      jsonb_build_object('scan_id', scan_row.id, 'client_file_id', scan_row.client_file_id, 'error', scan_row.last_error));
  end if;
  return to_jsonb(scan_row);
end;
$$;

create or replace function public.dispatch_client_file_security_scans()
returns jsonb
language plpgsql
security definer
set search_path = public, vault, net
as $$
declare
  worker_url text;
  worker_token text;
  due_count integer := 0;
  request_id bigint;
begin
  select count(*) into due_count
  from public.client_file_security_scans s
  join public.client_files f on f.id = s.client_file_id
  where ((s.status in ('pending', 'error') and s.run_after <= now() and s.attempts < s.max_attempts)
         or (s.status = 'scanning' and s.updated_at < now() - interval '10 minutes' and s.attempts <= s.max_attempts))
    and coalesce(f.status, '') <> 'deleted';
  if due_count = 0 then return jsonb_build_object('ok', true, 'due_scans', 0, 'dispatched', false); end if;
  select decrypted_secret into worker_url from vault.decrypted_secrets where name = 'nxq_file_scan_edge_url' order by created_at desc limit 1;
  select decrypted_secret into worker_token from vault.decrypted_secrets where name = 'nxq_automation_worker_token' order by created_at desc limit 1;
  if nullif(btrim(worker_url), '') is null or nullif(btrim(worker_token), '') is null then
    return jsonb_build_object('ok', false, 'configured', false, 'reason', 'file_scan_worker_vault_config_missing', 'due_scans', due_count);
  end if;
  select net.http_post(
    url := worker_url,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-nxq-worker-token', worker_token),
    body := jsonb_build_object('source', 'nxq_file_scan_cron', 'requested_at', now())
  ) into request_id;
  return jsonb_build_object('ok', true, 'configured', true, 'due_scans', due_count, 'dispatched', true, 'request_id', request_id);
end;
$$;

-- 5. The result. Same record keeping as migration 332; new are the plain words, the owner's own alert, and no "your file is ready" message for every single store picture.
create or replace function public.complete_client_file_security_scan(
  target_scan_id uuid,
  target_status text,
  target_provider_key text,
  target_provider_reference text default null,
  target_content_sha256 text default null,
  target_findings jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  scan_row public.client_file_security_scans%rowtype;
  next_quarantine text;
  from_shopper boolean;
  store_picture boolean;
  caught_title text;
  written_to_ai boolean := target_status = 'suspicious' and jsonb_typeof(target_findings -> 'hidden_instructions') = 'array' and target_findings -> 'hidden_instructions' <> '[]'::jsonb;
  business text;
begin
  if auth.role() <> 'service_role' then raise exception 'Service-role access required.'; end if;
  if target_status not in ('clean','suspicious','infected') then raise exception 'Unsupported scan result.'; end if;

  next_quarantine := case when target_status = 'clean' then 'released' else 'quarantined' end;

  update public.client_file_security_scans
  set status = target_status,
      quarantine_status = next_quarantine,
      provider_key = nullif(btrim(target_provider_key), ''),
      provider_reference = nullif(btrim(target_provider_reference), ''),
      content_sha256 = nullif(lower(btrim(target_content_sha256)), ''),
      findings = coalesce(target_findings, '{}'::jsonb),
      scanned_at = now(),
      released_at = case when target_status = 'clean' then now() else null end,
      last_error = null,
      updated_at = now()
  where id = target_scan_id and status = 'scanning'
  returning * into scan_row;
  if scan_row.id is null then raise exception 'Security scan is not in a completable state.'; end if;

  update public.automation_escalations set status = 'resolved', resolved_at = now()
  where escalation_type = 'client_file_scan_exhausted' and status in ('open', 'acknowledged') and details ->> 'scan_id' = scan_row.id::text;

  from_shopper := exists (select 1 from public.commerce_customer_request_reference_files where client_file_id = scan_row.client_file_id);
  store_picture := exists (select 1 from public.store_photo_uploads where client_file_id = scan_row.client_file_id);

  if target_status <> 'clean' then
    select business_name into business from public.clients where id = scan_row.client_id;
    caught_title := case when written_to_ai then 'A file with hidden orders for an AI was caught' else 'The virus check caught a file' end;
    insert into public.automation_escalations (client_id, escalation_type, severity, title, summary, details)
    values (scan_row.client_id, 'client_file_security_alert', case when target_status = 'infected' then 'critical' else 'high' end,
      caught_title,
      'The file is locked: nobody can open it and it is not on any website. Nothing is urgent. Open Client files to see it and remove it.',
      jsonb_build_object('client_file_id', scan_row.client_file_id, 'scan_id', scan_row.id, 'scan_status', target_status, 'provider_key', target_provider_key));
    insert into public.notification_deliveries(client_id, channel, recipient_kind, template_key, subject, body, priority, metadata)
    values (scan_row.client_id, 'in_app', 'owner', 'client_file_caught_owner', caught_title,
      'A file uploaded for '||left(regexp_replace(coalesce(business, 'a client'), '[[:cntrl:]<>]', ' ', 'g'), 80)||' was caught and is locked. Nobody can open it and it is not on any website. Sign in and open Client files to see it and remove it.',
      'high', jsonb_build_object('client_file_id', scan_row.client_file_id, 'scan_id', scan_row.id));
  end if;

  -- No file name in these messages: a shopper can choose one, and the client's message can also go out by email.
  if target_status <> 'clean' or not (store_picture or from_shopper) then
    insert into public.notification_deliveries(client_id,channel,recipient_kind,template_key,subject,body,priority,metadata)
    values (
      scan_row.client_id, 'in_app', 'client',
      case when target_status = 'clean' then 'client_file_released' else 'client_file_quarantined' end,
      case when target_status = 'clean' then 'Your uploaded file is ready' when from_shopper then 'We blocked a file a shopper sent you' else 'We blocked one of your files' end,
      case when target_status = 'clean' then 'Your uploaded file passed the safety check and is now available.'
        when written_to_ai and from_shopper then 'A shopper added a file to a request in your store with text in it that is written to an AI instead of to people. It is locked, so nobody can open it. You can still answer the request.'
        when written_to_ai then 'One of your files has text in it that is written to an AI instead of to people, so we locked it to be safe. It is not on your website or store, and nothing else changed. If you did not put that text there, use a fresh copy of the file. If it belongs there, send us a message and we will sort it out with you.'
        when from_shopper then 'A shopper added a picture to a request in your store and our virus check stopped it. It is locked, so nobody can open it. You can still answer the request; if you need the picture, ask the shopper to send a new one.'
        else 'Our virus check stopped a file you uploaded, so we locked it. It is not on your website or store, and nothing else changed. Please run a virus scan on the phone or computer it came from, then upload a fresh copy. '||public.brand_company_name()||' knows about it and removes the locked file.' end,
      case when target_status = 'clean' then 'normal' else 'high' end,
      jsonb_build_object('client_file_id', scan_row.client_file_id, 'scan_id', scan_row.id, 'status', target_status)
    );
  end if;

  insert into public.automation_audit_log (client_id, event_type, actor_type, details)
  values (scan_row.client_id, 'client_file_security_scan_completed', 'provider',
    jsonb_build_object('client_file_id', scan_row.client_file_id, 'scan_id', scan_row.id, 'status', target_status, 'quarantine_status', next_quarantine));
  return to_jsonb(scan_row);
end;
$$;

-- Records the result and, for a clean picture, puts the cleaned copy where it belongs, all in one step.
-- target_photo (null for a file that is not a photo, or was caught): usable, kind, size, location_removed,
--   private_path  the cleaned copy of a website file, in the same private folder
--   locked_path   the scrambled, harmless copy of a caught file; the original is taken away afterwards
--   public_bucket, public_path, public_url  the cleaned copy of a store picture, already stored
-- Answers {state, keep_public}: keep_public false tells the worker to take the public copy away again.
create or replace function public.finish_client_file_check(
  target_scan_id uuid,
  target_status text,
  target_provider_key text,
  target_provider_reference text,
  target_content_sha256 text,
  target_findings jsonb,
  target_photo jsonb default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  scan_row jsonb;
  file_row public.client_files%rowtype;
  photo_row public.store_photo_uploads%rowtype;
  store_row public.commerce_storefronts%rowtype;
  look_value jsonb;
  url_value text := target_photo ->> 'public_url';
  path_value text := target_photo ->> 'public_path';
  bucket_value text := target_photo ->> 'public_bucket';
  private_path text := target_photo ->> 'private_path';
  locked_path text := target_photo ->> 'locked_path';
  next_state text := 'live';
begin
  if auth.role() <> 'service_role' then raise exception 'Service-role access required.'; end if;
  scan_row := public.complete_client_file_security_scan(target_scan_id, target_status, target_provider_key, target_provider_reference, target_content_sha256, target_findings);
  select * into file_row from public.client_files where id = (scan_row ->> 'client_file_id')::uuid for update;
  select * into photo_row from public.store_photo_uploads where client_file_id = file_row.id for update;

  if target_status <> 'clean' and locked_path is not null then
    if locked_path <> file_row.client_id::text || '/locked/' || file_row.id::text || '.locked' then raise exception 'The locked copy is not where it belongs.'; end if;
    update public.client_file_security_scans set findings = findings || jsonb_build_object('original_path', file_row.storage_path) where id = target_scan_id;
    update public.client_files set storage_path = locked_path where id = file_row.id;
  end if;

  if photo_row.id is null then
    if target_status = 'clean' and private_path is not null then
      if private_path not like file_row.client_id::text || '/%' or private_path like '%..%' then raise exception 'The cleaned copy is outside this client workspace.'; end if;
      update public.client_file_security_scans
         set findings = findings || jsonb_build_object('original_path', file_row.storage_path, 'location_removed', coalesce((target_photo ->> 'location_removed')::boolean, false))
       where id = target_scan_id;
      update public.client_files set storage_path = private_path, file_size = (target_photo ->> 'size')::bigint, file_type = target_photo ->> 'kind' where id = file_row.id;
    end if;
    return jsonb_build_object('state', case when target_status = 'clean' then 'released' else 'caught' end, 'keep_public', false);
  end if;

  if target_status <> 'clean' then
    update public.store_photo_uploads set state = 'caught', finished_at = now() where id = photo_row.id;
    return jsonb_build_object('state', 'caught', 'keep_public', false);
  end if;

  if coalesce((target_photo ->> 'usable')::boolean, false) is not true then
    next_state := 'unusable';
  else
    if bucket_value is distinct from (case when photo_row.purpose = 'product' then 'commerce-product-images' else 'commerce-website-content' end)
       or path_value is null or path_value not like photo_row.client_id::text || '/%' or path_value like '%..%'
       or url_value is null or url_value not like 'https://%/storage/v1/object/public/' || bucket_value || '/' || path_value then
      raise exception 'The cleaned copy is not in this client''s public folder.';
    end if;
    if photo_row.purpose = 'product' then
      update public.commerce_products set image_urls = coalesce(image_urls, '[]'::jsonb) || to_jsonb(url_value), updated_at = now()
       where id = photo_row.product_id and client_id = photo_row.client_id and jsonb_array_length(coalesce(image_urls, '[]'::jsonb)) < 8;
      if not found then next_state := 'not_needed'; end if;
    elsif photo_row.purpose in ('logo', 'background') then
      if exists (select 1 from public.store_photo_uploads n where n.client_id = photo_row.client_id and n.purpose = photo_row.purpose and n.created_at > photo_row.created_at and n.state in ('checking', 'live')) then
        next_state := 'not_needed'; -- the client already sent a newer one
      else
        select * into store_row from public.commerce_storefronts where client_id = photo_row.client_id for update;
        look_value := coalesce(store_row.settings -> 'look', '{}'::jsonb) || jsonb_build_object(photo_row.purpose, url_value);
        if photo_row.purpose = 'background' then look_value := look_value || jsonb_build_object('background_overlay', coalesce(photo_row.background_overlay, 0)); end if;
        if store_row.id is null then next_state := 'not_needed';
        elsif public.nxq_store_look_problem(look_value) is not null then next_state := 'unusable'; -- for example an animated GIF as a logo
        else
          update public.commerce_storefronts set settings = jsonb_set(coalesce(settings, '{}'::jsonb), '{look}', look_value, true), updated_at = now() where id = store_row.id;
          insert into public.activity_logs(client_id, actor_type, action, details)
          values (photo_row.client_id, 'system', 'store_media_set', jsonb_build_object('store_slug', store_row.store_slug, 'changed', jsonb_build_array(photo_row.purpose)));
        end if;
      end if;
    end if;
  end if;

  update public.store_photo_uploads set state = next_state, public_url = case when next_state = 'live' then url_value end, finished_at = now() where id = photo_row.id;
  -- The private original (it can still hold the place it was taken) is not needed any more. The worker removes the file itself, see nxq_leftover_upload_copies().
  update public.client_files set status = 'deleted', deleted_at = now() where id = file_row.id;
  return jsonb_build_object('state', next_state, 'keep_public', next_state = 'live', 'public_url', case when next_state = 'live' then url_value end);
end;
$$;

-- Private originals whose cleaned (or, for a caught file, scrambled) copy took over, still in storage because a removal failed or was interrupted. The locked copy itself is never listed.
create or replace function public.nxq_leftover_upload_copies()
returns table (object_path text)
language sql
stable
security definer
set search_path = public, storage
as $$
  select o.name::text from storage.objects o
  join public.client_files f on f.storage_path = o.name and f.status = 'deleted'
  join public.store_photo_uploads u on u.client_file_id = f.id and u.state in ('live', 'unusable', 'not_needed')
  where o.bucket_id = 'client-files'
  union
  select o.name::text from storage.objects o
  join public.client_file_security_scans s on s.findings ->> 'original_path' = o.name
  join public.client_files f on f.id = s.client_file_id and f.storage_path <> o.name
  where o.bucket_id = 'client-files'
  limit 50;
$$;

-- 6. The owner's side of a caught file.
-- Only a file that passed the check can be read from the private folder, by the owner's own sign-in too: not one that was caught, and not one that is still waiting.
create or replace function public.nxq_client_file_released(target_path text)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_nxq_owner() and exists (select 1 from public.client_files f join public.client_file_security_scans s on s.client_file_id = f.id
    where f.bucket_id = 'client-files' and f.storage_path = target_path and s.status = 'clean' and s.quarantine_status = 'released' and s.released_at is not null);
$$;
-- Removing a locked file goes through the Edge function remove-locked-file.
drop policy if exists "Owners can read client file storage objects" on storage.objects;
create policy "Owners can read client file storage objects" on storage.objects for select to authenticated
using (bucket_id = 'client-files' and public.nxq_client_file_released(name));

create or replace function public.owner_caught_files()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_nxq_owner() then raise exception 'Owner access required.'; end if;
  return jsonb_build_object(
    'caught', coalesce((
      select jsonb_agg(row_value order by (row_value ->> 'removed')::boolean, row_value ->> 'caught_at' desc) from (
        select jsonb_build_object('file_id', f.id, 'client_id', f.client_id, 'business_name', c.business_name, 'file_name', f.file_name, 'file_type', f.file_type, 'file_size', f.file_size,
          'uploaded_at', f.uploaded_at, 'caught_at', s.scanned_at, 'result', s.status, 'removed', s.quarantine_status = 'deleted',
          'why', case when s.status = 'suspicious' and jsonb_typeof(s.findings -> 'hidden_instructions') = 'array' and s.findings -> 'hidden_instructions' <> '[]'::jsonb then 'instructions' else 'virus' end,
          'reasons', case when jsonb_typeof(s.findings -> 'hidden_instructions') = 'array' then s.findings -> 'hidden_instructions' else '[]'::jsonb end,
          'scrambled', f.storage_path like '%/locked/%',
          'names', coalesce((select jsonb_agg(distinct left(v ->> 'virus_name', 120)) from jsonb_array_elements(case when jsonb_typeof(s.findings -> 'found_viruses') = 'array' then s.findings -> 'found_viruses' else '[]'::jsonb end) v where nullif(v ->> 'virus_name', '') is not null), '[]'::jsonb),
          'meant_for', case when r.client_file_id is not null then 'shopper' when u.purpose is not null then u.purpose when p.role is not null then 'website' else 'file' end,
          'product_name', pr.name,
          'caught_from_client', (select count(*) from public.client_file_security_scans o where o.client_id = f.client_id and o.status in ('suspicious', 'infected') and o.scanned_at > now() - interval '90 days')) row_value
        from public.client_file_security_scans s
        join public.client_files f on f.id = s.client_file_id
        join public.clients c on c.id = f.client_id
        left join public.store_photo_uploads u on u.client_file_id = f.id
        left join public.commerce_products pr on pr.id = u.product_id
        left join public.client_site_photos p on p.client_file_id = f.id
        left join public.commerce_customer_request_reference_files r on r.client_file_id = f.id
        where s.quarantine_status = 'quarantined' or (s.quarantine_status = 'deleted' and s.status in ('suspicious', 'infected') and s.updated_at > now() - interval '30 days')
        order by s.scanned_at desc limit 100) listed
    ), '[]'::jsonb),
    'not_answering', (select count(*) from public.client_file_security_scans s join public.client_files f on f.id = s.client_file_id where s.status = 'error' and s.attempts >= least(5, s.max_attempts) and coalesce(f.status, '') <> 'deleted')
  );
end;
$$;

-- "Check again" after the virus check was unreachable. It only queues the check once more; it can never release a file.
create or replace function public.owner_retry_file_checks()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare queued integer;
begin
  if not public.is_nxq_owner() then raise exception 'Owner access required.'; end if;
  update public.client_file_security_scans s set status = 'pending', attempts = 0, run_after = now(), updated_at = now()
  from public.client_files f
  where f.id = s.client_file_id and s.status = 'error' and s.attempts >= least(5, s.max_attempts) and coalesce(f.status, '') <> 'deleted';
  get diagnostics queued = row_count;
  if queued > 0 then
    insert into public.automation_audit_log(event_type, actor_type, details) values ('client_file_checks_retried', 'owner', jsonb_build_object('owner_auth_user_id', auth.uid(), 'files', queued));
  end if;
  return jsonb_build_object('ok', true, 'queued', queued);
end;
$$;

-- Called by the Edge function remove-locked-file, for a caught file or one that never got through the check, after the owner's press and after the file itself is gone. The record stays: what was caught, when, from whom, who removed it.
create or replace function public.finish_locked_file_removal(target_file_id uuid, owner_auth_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, storage
as $$
declare scan_row public.client_file_security_scans%rowtype; file_row public.client_files%rowtype;
begin
  if auth.role() <> 'service_role' then raise exception 'Service-role access required.'; end if;
  if not exists (select 1 from public.owner_users o where o.auth_user_id = owner_auth_user_id) then raise exception 'Owner access required.'; end if;
  select * into scan_row from public.client_file_security_scans where client_file_id = target_file_id for update;
  if not found or scan_row.quarantine_status = 'released' then raise exception 'This file is not locked.'; end if;
  if scan_row.quarantine_status = 'deleted' then return jsonb_build_object('ok', true, 'already_removed', true); end if;
  if scan_row.status = 'scanning' and scan_row.updated_at > now() - interval '10 minutes' then raise exception 'This file is being checked right now.'; end if;
  select * into file_row from public.client_files where id = target_file_id for update;
  if exists (select 1 from storage.objects where bucket_id = file_row.bucket_id and name = file_row.storage_path) then raise exception 'The file is still in storage.'; end if;
  update public.client_file_security_scans set quarantine_status = 'deleted', updated_at = now() where id = scan_row.id;
  update public.client_files set status = 'deleted', deleted_at = now() where id = file_row.id;
  delete from public.client_site_photos where client_file_id = file_row.id;
  update public.store_photo_uploads set state = 'not_needed', finished_at = now() where client_file_id = file_row.id and state = 'checking';
  update public.automation_escalations set status = 'resolved', resolved_at = now()
  where escalation_type in ('client_file_security_alert', 'client_file_scan_exhausted') and status in ('open', 'acknowledged') and details ->> 'client_file_id' = target_file_id::text;
  insert into public.automation_audit_log(client_id, event_type, actor_type, details)
  values (file_row.client_id, 'locked_file_removed', 'owner', jsonb_build_object('client_file_id', target_file_id, 'owner_auth_user_id', owner_auth_user_id, 'scan_status', scan_row.status));
  return jsonb_build_object('ok', true, 'already_removed', false);
end;
$$;

-- Who may call what.
revoke all on function public.current_client_register_store_photo(text, text, text, bigint, text, uuid, numeric), public.list_my_store_photos(text, uuid), public.hide_my_store_photo_notice(uuid),
  public.owner_caught_files(), public.owner_retry_file_checks(), public.nxq_client_file_released(text) from public, anon, authenticated, service_role;
grant execute on function public.current_client_register_store_photo(text, text, text, bigint, text, uuid, numeric), public.list_my_store_photos(text, uuid), public.hide_my_store_photo_notice(uuid),
  public.owner_caught_files(), public.owner_retry_file_checks(), public.nxq_client_file_released(text) to authenticated;
revoke all on function public.claim_client_file_check(text, uuid, uuid), public.finish_client_file_check(uuid, text, text, text, text, jsonb, jsonb), public.nxq_leftover_upload_copies(),
  public.finish_locked_file_removal(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.claim_client_file_check(text, uuid, uuid), public.finish_client_file_check(uuid, text, text, text, text, jsonb, jsonb), public.nxq_leftover_upload_copies(),
  public.finish_locked_file_removal(uuid, uuid) to service_role;

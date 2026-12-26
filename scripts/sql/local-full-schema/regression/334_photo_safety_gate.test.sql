-- Regression test for migration 334 (promoted from draft 59; nothing a client uploads is shown before the virus check). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
begin;
-- These made-up clients have a store: draft 66 (parts of one site) only opens a store for a client who has the Store product.
create function pg_temp.has_a_store() returns trigger language plpgsql as $has$ begin insert into public.client_products (client_id, product_family_slug) values (new.id, 'commerce') on conflict do nothing; return new; end $has$;
create trigger zz_test_has_a_store after insert on public.clients for each row execute function pg_temp.has_a_store();
select set_config('request.jwt.claim.role', 'service_role', true);
insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
 ('ffffffff-0000-0000-0000-000000005901','00000000-0000-0000-0000-000000000000','authenticated','authenticated','gate-one@synthetic.invalid','',now(),'{}','{"business_name":"Gate One","product_family_slug":"commerce","product_tier_key":"starter"}'),
 ('ffffffff-0000-0000-0000-000000005902','00000000-0000-0000-0000-000000000000','authenticated','authenticated','gate-two@synthetic.invalid','',now(),'{}','{"business_name":"Gate Two","product_family_slug":"commerce","product_tier_key":"starter"}'),
 ('ffffffff-0000-0000-0000-000000005909','00000000-0000-0000-0000-000000000000','authenticated','authenticated','gate-owner@synthetic.invalid','',now(),'{}','{}');
insert into public.owner_users(auth_user_id) values ('ffffffff-0000-0000-0000-000000005909');

create or replace function pg_temp.as_user(uid uuid) returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claim.sub', coalesce(uid::text, ''), true);
  perform set_config('request.jwt.claim.role', case when uid is null then 'service_role' else 'authenticated' end, true);
  perform set_config('request.jwt.claims', json_build_object('sub', coalesce(uid::text, ''), 'role', case when uid is null then 'service_role' else 'authenticated' end)::text, true);
end $f$;
create or replace function pg_temp.fails(sql text, expected text) returns boolean language plpgsql as $f$
begin
  execute sql;
  return false;
exception when others then
  if sqlerrm like '%' || expected || '%' then return true; end if;
  raise notice 'got: %', sqlerrm;
  return false;
end $f$;
-- a picture sent the way the app does it: pass, stored privately, finished, registered
create or replace function pg_temp.send(uid uuid, client uuid, file text, purpose text, product uuid default null, softness numeric default null, mime text default 'image/jpeg') returns uuid language plpgsql as $f$
declare p text := client::text || '/store-photos/' || file; t uuid; r jsonb;
begin
  perform pg_temp.as_user(uid);
  t := (public.nxq_authorize_storage_upload('client-files', p, 1000::bigint, mime) ->> 'ticket_id')::uuid;
  if not public.nxq_storage_upload_ticket_valid('client-files', p) then raise exception 'the pass must open the private folder'; end if;
  insert into storage.objects(bucket_id, name) values ('client-files', p);
  perform public.nxq_complete_storage_upload_ticket(t);
  r := public.current_client_register_store_photo(p, file, mime, 1000::bigint, purpose, product, softness);
  return (r ->> 'file_id')::uuid;
end $f$;
-- the worker's side of one check
create or replace function pg_temp.check_file(fid uuid, client uuid, result text, photo jsonb default null, found jsonb default '[]') returns jsonb language plpgsql as $f$
declare s jsonb; r jsonb;
begin
  perform pg_temp.as_user(null);
  s := public.claim_client_file_check('test', fid, client);
  if s is null then raise exception 'the check could not be claimed for %', fid; end if;
  if photo ->> 'public_path' is not null then insert into storage.objects(bucket_id, name) values (photo ->> 'public_bucket', photo ->> 'public_path'); end if;
  r := public.finish_client_file_check((s ->> 'id')::uuid, result, 'malware-scan-adapter', 'scanii:' || repeat('a', 64), repeat('b', 64), jsonb_build_object('found_viruses', found), photo);
  return r;
end $f$;
create or replace function pg_temp.pub(client uuid, bucket text, path text) returns jsonb language sql as $f$
  select jsonb_build_object('usable', true, 'kind', 'image/jpeg', 'size', 900, 'location_removed', true, 'public_bucket', bucket, 'public_path', client::text || '/' || path,
    'public_url', 'https://abcdefgh.supabase.co/storage/v1/object/public/' || bucket || '/' || client::text || '/' || path);
$f$;

do $$
declare
  u1 uuid := 'ffffffff-0000-0000-0000-000000005901'; u2 uuid := 'ffffffff-0000-0000-0000-000000005902'; boss uuid := 'ffffffff-0000-0000-0000-000000005909';
  c1 uuid; c2 uuid; p1 uuid; p2 uuid; f uuid; g uuid; r jsonb; n integer; s jsonb; t text; i integer; mail record;
begin
  select id into c1 from public.clients where auth_user_id = u1;
  select id into c2 from public.clients where auth_user_id = u2;
  if c1 is null or c2 is null then raise exception 'client fixtures missing (test would be vacuous)'; end if;
  update public.clients set monthly_price = 100, billing_status = 'active', billing_provider = 'manual', status = 'active' where id in (c1, c2);
  insert into public.commerce_storefronts(client_id, store_name, store_slug, status, settings) values (c1, 'Gate One', 'gate-one', 'active', '{}'), (c2, 'Gate Two', 'gate-two', 'active', '{}');
  insert into public.commerce_products(client_id, storefront_id, name, slug, status, base_price) select c1, id, 'Candle', 'candle', 'active', 10 from public.commerce_storefronts where client_id = c1 returning id into p1;
  insert into public.commerce_products(client_id, storefront_id, name, slug, status, base_price) select c2, id, 'Soap', 'soap', 'active', 10 from public.commerce_storefronts where client_id = c2 returning id into p2;

  -- ===== 1. the public folders are closed =====
  perform pg_temp.as_user(u1);
  if not pg_temp.fails(format('select public.nxq_authorize_storage_upload(%L, %L, 1000::bigint, %L)', 'commerce-product-images', c1 || '/x/a.jpg', 'image/jpeg'), 'safety check first') then raise exception 'product pictures must not go straight to the public folder'; end if;
  if not pg_temp.fails(format('select public.nxq_authorize_storage_upload(%L, %L, 1000::bigint, %L)', 'commerce-website-content', c1 || '/branding/a.jpg', 'image/jpeg'), 'safety check first') then raise exception 'logos must not go straight to the public folder'; end if;
  if not pg_temp.fails(format('select public.nxq_authorize_storage_upload(%L, %L, 1000::bigint, %L)', 'commerce-product-media', c1 || '/x/a.jpg', 'image/jpeg'), 'safety check first') then raise exception 'the old catalog folder must be closed too'; end if;
  perform pg_temp.as_user(null);
  insert into public.nxq_storage_upload_tickets(client_id, bucket_id, object_path, file_size, mime_type, resource_idempotency_key) values (c1, 'commerce-product-images', c1 || '/x/old.jpg', 10, 'image/jpeg', 'gate-old-pass');
  perform pg_temp.as_user(u1);
  if public.nxq_storage_upload_ticket_valid('commerce-product-images', c1 || '/x/old.jpg') then raise exception 'an old pass must not open a public folder any more'; end if;
  if exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and cmd = 'UPDATE') then raise exception 'nobody signed in may replace a stored file'; end if;

  -- ===== 2. a clean product picture: private until the check, then on the product, private original gone =====
  f := pg_temp.send(u1, c1, 'one.jpg', 'product', p1);
  if (select image_urls from public.commerce_products where id = p1) <> '[]'::jsonb then raise exception 'nothing may show before the check'; end if;
  s := public.list_my_store_photos('product', p1);
  if jsonb_array_length(s) <> 1 or s -> 0 ->> 'state' <> 'checking' or (s -> 0 ->> 'public_url') is not null then raise exception 'the client must see it as being checked, got %', s; end if;
  r := pg_temp.check_file(f, c1, 'clean', pg_temp.pub(c1, 'commerce-product-images', p1 || '/one.jpg'));
  if r ->> 'state' <> 'live' or (r ->> 'keep_public')::boolean is not true then raise exception 'a clean picture goes live, got %', r; end if;
  if (select image_urls ->> 0 from public.commerce_products where id = p1) not like '%/commerce-product-images/' || c1 || '/' || p1 || '/one.jpg' then raise exception 'the cleaned copy must be on the product'; end if;
  if (select status from public.client_files where id = f) <> 'deleted' or not exists (select 1 from public.nxq_leftover_upload_copies() where object_path = c1 || '/store-photos/one.jpg') then raise exception 'the private original must be marked for removal'; end if;
  delete from storage.objects where name = c1 || '/store-photos/one.jpg';
  if exists (select 1 from public.nxq_leftover_upload_copies()) then raise exception 'nothing left over once it is removed'; end if;
  if exists (select 1 from public.notification_deliveries where client_id = c1 and template_key = 'client_file_released') then raise exception 'no message for every single store picture'; end if;
  if (select count(*) from public.client_file_security_scans where client_file_id = f and status = 'clean') <> 1 then raise exception 'the proof of the check must stay'; end if;

  -- ===== 3. a caught picture: locked, not shown, both people told, owner removes it, the record stays =====
  f := pg_temp.send(u1, c1, 'bad.jpg', 'product', p1);
  if not pg_temp.fails(format('select pg_temp.check_file(%L, %L, %L, %L)', f, c1, 'infected', jsonb_build_object('locked_path', c2 || '/locked/x.locked')), 'where it belongs') then raise exception 'the locked copy has one place only'; end if;
  insert into storage.objects(bucket_id, name) values ('client-files', c1 || '/locked/' || f || '.locked');
  r := pg_temp.check_file(f, c1, 'infected', jsonb_build_object('locked_path', c1 || '/locked/' || f || '.locked'), '[{"virus_name":"content.malicious.eicar-test-signature"}]');
  if r ->> 'state' <> 'caught' or (r ->> 'keep_public')::boolean then raise exception 'a caught picture is never public, got %', r; end if;
  if jsonb_array_length((select image_urls from public.commerce_products where id = p1)) <> 1 then raise exception 'a caught picture must not reach the product'; end if;
  if (select status || storage_path from public.client_files where id = f) <> 'uploaded' || c1 || '/locked/' || f || '.locked' then raise exception 'the caught file must point at its scrambled copy'; end if;
  if (select array_agg(object_path) from public.nxq_leftover_upload_copies()) is distinct from array[c1 || '/store-photos/bad.jpg'] then raise exception 'only the dangerous original is taken away, the locked copy waits for the owner'; end if;
  delete from storage.objects where name = c1 || '/store-photos/bad.jpg';
  select * into mail from public.notification_deliveries where client_id = c1 and template_key = 'client_file_quarantined';
  if mail.recipient_kind <> 'client' or mail.body not like '%not on your website or store%' or mail.body like '%bad.jpg%' then raise exception 'the client message is wrong: %', mail.body; end if;
  if (select count(*) from public.notification_deliveries where client_id = c1 and template_key = 'client_file_caught_owner' and recipient_kind = 'owner') <> 1 then raise exception 'the owner must get one alert'; end if;
  if (select count(*) from public.automation_escalations where client_id = c1 and escalation_type = 'client_file_security_alert' and status = 'open') <> 1 then raise exception 'the owner list must get one item'; end if;
  perform pg_temp.as_user(u1);
  if (public.list_my_store_photos('product', p1) -> 0 ->> 'state') <> 'caught' then raise exception 'the client must see that it was blocked'; end if;
  if not pg_temp.fails('select public.owner_caught_files()', 'Owner access') or not pg_temp.fails('select public.owner_retry_file_checks()', 'Owner access') then raise exception 'a client must not reach the owner functions'; end if;
  perform pg_temp.as_user(boss);
  if public.nxq_client_file_released(c1 || '/store-photos/bad.jpg') or public.nxq_client_file_released(c1 || '/locked/' || f || '.locked') then raise exception 'the owner must not be able to read a caught file'; end if;
  s := public.owner_caught_files() -> 'caught' -> 0;
  if s ->> 'business_name' <> 'Gate One' or s ->> 'meant_for' <> 'product' or s ->> 'product_name' <> 'Candle' or s -> 'names' ->> 0 not like '%eicar%' or (s ->> 'removed')::boolean or (s ->> 'caught_from_client')::int <> 1 or s ->> 'why' <> 'virus' or (s ->> 'scrambled')::boolean is not true then raise exception 'the owner page is missing facts: %', s; end if;
  perform pg_temp.as_user(null);
  if not pg_temp.fails(format('select public.finish_locked_file_removal(%L, %L)', f, boss), 'still in storage') then raise exception 'the record may only change after the file is gone'; end if;
  if not pg_temp.fails(format('select public.finish_locked_file_removal(%L, %L)', f, u1), 'Owner access') then raise exception 'a client id must not remove'; end if;
  delete from storage.objects where name = c1 || '/locked/' || f || '.locked';
  r := public.finish_locked_file_removal(f, boss);
  if (r ->> 'ok')::boolean is not true or (public.finish_locked_file_removal(f, boss) ->> 'already_removed')::boolean is not true then raise exception 'removal must work and be safe to repeat'; end if;
  if (select quarantine_status from public.client_file_security_scans where client_file_id = f) <> 'deleted' or exists (select 1 from public.automation_escalations where client_id = c1 and status = 'open') then raise exception 'removal must keep the record and close the alert'; end if;
  perform pg_temp.as_user(boss);
  if (public.owner_caught_files() -> 'caught' -> 0 ->> 'removed')::boolean is not true then raise exception 'a removed file stays on the page as removed'; end if;
  perform pg_temp.as_user(u2);
  if (public.hide_my_store_photo_notice(f) ->> 'ok')::boolean then raise exception 'another client must not touch the notice'; end if;
  perform pg_temp.as_user(u1);
  if (public.hide_my_store_photo_notice(f) ->> 'ok')::boolean is not true then raise exception 'the notice must close'; end if;
  if jsonb_array_length(public.list_my_store_photos('product', p1)) <> 0 then raise exception 'the client can put the notice away'; end if;
  -- text written to an AI: caught too, with its own words
  f := pg_temp.send(u1, c1, 'orders.jpg', 'page');
  perform pg_temp.as_user(null);
  s := public.claim_client_file_check('test', f, c1);
  r := public.finish_client_file_check((s ->> 'id')::uuid, 'suspicious', 'malware-scan-adapter', 'x', repeat('b', 64), '{"hidden_instructions":["speaks to an AI"],"instruction_check":"partly"}', null);
  if r ->> 'state' <> 'caught' then raise exception 'a file written to an AI is locked, got %', r; end if;
  if not exists (select 1 from public.notification_deliveries where client_id = c1 and template_key = 'client_file_quarantined' and body like '%written to an AI%') or exists (select 1 from public.notification_deliveries where client_id = c1 and body like '%written to an AI%' and body like '%virus%') then raise exception 'the client must hear the right reason'; end if;
  perform pg_temp.as_user(boss);
  s := public.owner_caught_files() -> 'caught' -> 0;
  if s ->> 'why' <> 'instructions' or s -> 'reasons' ->> 0 <> 'speaks to an AI' or (s ->> 'caught_from_client')::int <> 2 then raise exception 'the owner must see the right reason: %', s; end if;
  if public.nxq_client_file_released(c1 || '/store-photos/orders.jpg') then raise exception 'locked even while its scrambled copy is missing'; end if;
  perform pg_temp.as_user(null);
  delete from storage.objects where name = c1 || '/store-photos/orders.jpg';
  perform public.finish_locked_file_removal(f, boss);

  -- a clean file can not be removed through the caught-file door
  perform pg_temp.as_user(null);
  if not pg_temp.fails(format('select public.finish_locked_file_removal((select client_file_id from public.client_file_security_scans where client_id = %L and status = %L limit 1), %L)', c1, 'clean', boss), 'is not locked') then raise exception 'only caught files'; end if;

  -- ===== 4. logo and background: shown after the check, newest wins, anything odd is refused =====
  f := pg_temp.send(u1, c1, 'logo-old.png', 'logo', null, null, 'image/png');
  g := pg_temp.send(u1, c1, 'logo-new.png', 'logo', null, null, 'image/png');
  update public.store_photo_uploads set created_at = created_at - interval '1 minute' where client_file_id = f;
  r := pg_temp.check_file(g, c1, 'clean', pg_temp.pub(c1, 'commerce-website-content', 'branding/logo-new.png'));
  if r ->> 'state' <> 'live' or (select settings -> 'look' ->> 'logo' from public.commerce_storefronts where client_id = c1) not like '%/branding/logo-new.png' then raise exception 'the checked logo must show, got %', r; end if;
  r := pg_temp.check_file(f, c1, 'clean', pg_temp.pub(c1, 'commerce-website-content', 'branding/logo-old.png'));
  if r ->> 'state' <> 'not_needed' or (r ->> 'keep_public')::boolean or (select settings -> 'look' ->> 'logo' from public.commerce_storefronts where client_id = c1) not like '%/branding/logo-new.png' then raise exception 'an older logo must not replace a newer one, got %', r; end if;
  f := pg_temp.send(u1, c1, 'bg.jpg', 'background', null, 0.4);
  r := pg_temp.check_file(f, c1, 'clean', pg_temp.pub(c1, 'commerce-website-content', 'branding/background-1.jpg'));
  if r ->> 'state' <> 'live' or (select settings -> 'look' ->> 'background_overlay' from public.commerce_storefronts where client_id = c1) not like '0.4%' then raise exception 'the background keeps its softness, got %', r; end if;
  f := pg_temp.send(u1, c1, 'logo.gif', 'logo', null, null, 'image/gif');
  r := pg_temp.check_file(f, c1, 'clean', pg_temp.pub(c1, 'commerce-website-content', 'branding/logo-2.gif'));
  if r ->> 'state' <> 'unusable' then raise exception 'an animated picture is not a logo, got %', r; end if;
  f := pg_temp.send(u1, c1, 'notes.jpg', 'product', p1);
  r := pg_temp.check_file(f, c1, 'clean', '{"usable": false}');
  if r ->> 'state' <> 'unusable' then raise exception 'a file that is no picture is not shown, got %', r; end if;
  f := pg_temp.send(u1, c1, 'page.jpg', 'page');
  r := pg_temp.check_file(f, c1, 'clean', pg_temp.pub(c1, 'commerce-website-content', 'custom-page/p.jpg'));
  perform pg_temp.as_user(u1);
  if public.list_my_store_photos('page') -> 0 ->> 'public_url' not like '%/custom-page/p.jpg' then raise exception 'the page picture must be handed to the client'; end if;
  -- the worker can not point a picture at another client's folder or at another bucket
  f := pg_temp.send(u1, c1, 'cross.jpg', 'product', p1);
  if not pg_temp.fails(format('select pg_temp.check_file(%L, %L, %L, %L)', f, c1, 'clean', pg_temp.pub(c2, 'commerce-product-images', 'x/cross.jpg')), 'public folder') then raise exception 'cross-client copy must be refused'; end if;
  if not pg_temp.fails(format('select pg_temp.check_file(%L, %L, %L, %L)', f, c1, 'clean', pg_temp.pub(c1, 'commerce-website-content', 'x/cross.jpg')), 'public folder') then raise exception 'wrong bucket must be refused'; end if;
  if (select status from public.client_file_security_scans where client_file_id = f) <> 'pending' then raise exception 'a refused finish must change nothing'; end if;

  -- ===== 5. registering: only your own, finished uploads, your own product, at most 8 pictures counting the ones being checked =====
  perform pg_temp.as_user(u1);
  if not pg_temp.fails(format('select pg_temp.send(%L, %L, %L, %L, %L)', u1, c1, 'z.jpg', 'product', p2), 'Product was not found') then raise exception 'another client''s product must be refused'; end if;
  if not pg_temp.fails(format('select public.current_client_register_store_photo(%L, %L, %L, 1000::bigint, %L)', c2 || '/store-photos/a.jpg', 'a.jpg', 'image/jpeg', 'logo'), 'does not match') then raise exception 'another client''s folder must be refused'; end if;
  perform public.nxq_authorize_storage_upload('client-files', c1 || '/store-photos/open.jpg', 1000::bigint, 'image/jpeg');
  insert into storage.objects(bucket_id, name) values ('client-files', c1 || '/store-photos/open.jpg');
  if not pg_temp.fails(format('select public.current_client_register_store_photo(%L, %L, %L, 1000::bigint, %L)', c1 || '/store-photos/open.jpg', 'open.jpg', 'image/jpeg', 'logo'), 'was not found') then raise exception 'an upload whose pass is still open must be refused'; end if;
  if not pg_temp.fails(format('select pg_temp.send(%L, %L, %L, %L, null, null, %L)', u1, c1, 'a.svg', 'logo', 'image/svg+xml'), 'not supported') then raise exception 'SVG must be refused'; end if;
  for i in 1..6 loop perform pg_temp.send(u1, c1, 'many-' || i || '.jpg', 'product', p1); end loop; -- 1 live + 1 checking (cross) + 6
  if not pg_temp.fails(format('select pg_temp.send(%L, %L, %L, %L, %L)', u1, c1, 'ninth.jpg', 'product', p1), 'up to 8 images') then raise exception 'the ninth picture must be refused'; end if;
  -- a product deleted while its picture is being checked
  perform pg_temp.as_user(null);
  delete from public.commerce_products where id = p1;
  select client_file_id into f from public.store_photo_uploads where client_id = c1 and state = 'checking' order by created_at desc limit 1;
  r := pg_temp.check_file(f, c1, 'clean', pg_temp.pub(c1, 'commerce-product-images', 'gone/x.jpg'));
  if r ->> 'state' <> 'not_needed' or (r ->> 'keep_public')::boolean then raise exception 'no product, no picture, got %', r; end if;

  -- ===== 6. website files: the cleaned copy takes over, and the ceiling =====
  perform pg_temp.as_user(u2);
  r := public.nxq_authorize_storage_upload('client-files', c2 || '/site.jpg', 1000::bigint, 'image/png');
  insert into storage.objects(bucket_id, name) values ('client-files', c2 || '/site.jpg');
  perform public.nxq_complete_storage_upload_ticket((r ->> 'ticket_id')::uuid);
  f := (public.current_client_register_uploaded_file(c2 || '/site.jpg', 'site.jpg', 'image/png', 1000::bigint) -> 'file' ->> 'id')::uuid;
  perform pg_temp.as_user(boss);
  if public.nxq_client_file_released(c2 || '/site.jpg') then raise exception 'a file that still waits for its check must be closed for the owner too'; end if;
  if (select qual from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'Owners can read client file storage objects') not like '%nxq_client_file_released%' then raise exception 'the storage rule must use the check'; end if;
  if not pg_temp.fails(format('select pg_temp.check_file(%L, %L, %L, %L)', f, c2, 'clean', jsonb_build_object('usable', true, 'kind', 'image/jpeg', 'size', 5, 'private_path', c1 || '/evil.jpg')), 'outside this client') then raise exception 'the cleaned copy must stay in the client''s folder'; end if;
  insert into storage.objects(bucket_id, name) values ('client-files', c2 || '/site.checked.jpg');
  r := pg_temp.check_file(f, c2, 'clean', jsonb_build_object('usable', true, 'kind', 'image/jpeg', 'size', 900, 'location_removed', true, 'private_path', c2 || '/site.checked.jpg'));
  if (select storage_path || file_type || file_size from public.client_files where id = f) <> c2 || '/site.checked.jpgimage/jpeg900' then raise exception 'the file must point at the cleaned copy'; end if;
  perform pg_temp.as_user(boss);
  if not public.nxq_client_file_released(c2 || '/site.checked.jpg') or public.nxq_client_file_released(c2 || '/site.jpg') then raise exception 'the owner may read exactly the cleaned copy'; end if;
  perform pg_temp.as_user(u2);
  if public.nxq_client_file_released(c2 || '/site.checked.jpg') then raise exception 'the rule is for the owner only'; end if;
  perform pg_temp.as_user(null);
  if (select array_agg(object_path) from public.nxq_leftover_upload_copies() where object_path like c2 || '%') is distinct from array[c2 || '/site.jpg'] then raise exception 'only the original is left over'; end if;
  if not exists (select 1 from public.notification_deliveries where client_id = c2 and template_key = 'client_file_released') then raise exception 'website files keep their ready message'; end if;
  insert into public.nxq_storage_upload_tickets(client_id, bucket_id, object_path, file_size, mime_type, resource_idempotency_key, status)
  select c2, 'client-files', c2 || '/bulk-' || x, 1, 'image/jpeg', 'gate-bulk-' || x, 'consumed' from generate_series(1, 200) x;
  perform pg_temp.as_user(u2);
  if not pg_temp.fails(format('select public.nxq_authorize_storage_upload(%L, %L, 1000::bigint, %L)', 'client-files', c2 || '/more.jpg', 'image/jpeg'), 'limit on new files') then raise exception 'the daily ceiling must hold'; end if;

  -- ===== 7. a virus check that does not answer never releases anything, and the owner can start it again =====
  perform pg_temp.as_user(null);
  select client_file_id into f from public.store_photo_uploads where client_id = c1 and state = 'checking' limit 1;
  for i in 1..12 loop
    update public.client_file_security_scans set run_after = now() where client_file_id = f;
    s := public.claim_client_file_check('test', f, c1);
    if s is null then raise exception 'try % must be possible', i; end if;
    perform public.fail_client_file_security_scan((s ->> 'id')::uuid, 'not reachable');
  end loop;
  if public.claim_client_file_check('test', f, c1) is not null then raise exception 'it must stop after twelve tries'; end if;
  if (select quarantine_status from public.client_file_security_scans where client_file_id = f) <> 'restricted' then raise exception 'an unchecked file stays locked'; end if;
  if (select count(*) from public.automation_escalations where client_id = c1 and escalation_type = 'client_file_scan_exhausted') <> 1 then raise exception 'the owner hears about it exactly once'; end if;
  perform pg_temp.as_user(boss);
  if (public.owner_caught_files() ->> 'not_answering')::int <> 1 or (public.owner_retry_file_checks() ->> 'queued')::int <> 1 then raise exception 'the owner can start the check again'; end if;
  r := pg_temp.check_file(f, c1, 'clean', '{"usable": false}');
  if exists (select 1 from public.automation_escalations where client_id = c1 and status = 'open') then raise exception 'an answered check closes the alert'; end if;
  -- a check whose worker died is picked up again
  perform pg_temp.as_user(null);
  update public.client_file_security_scans set run_after = now() + interval '1 day' where status in ('pending', 'error');
  select client_file_id into f from public.store_photo_uploads where client_id = c1 and state = 'checking' limit 1;
  update public.client_file_security_scans set status = 'scanning', attempts = 1, updated_at = now() - interval '2 minutes' where client_file_id = f;
  if public.claim_next_client_file_security_scan('test') is not null then raise exception 'a running check must not be taken over early'; end if;
  update public.client_file_security_scans set updated_at = now() - interval '11 minutes' where client_file_id = f;
  if (public.claim_next_client_file_security_scan('test') ->> 'client_file_id')::uuid <> f then raise exception 'a dead check must be picked up'; end if;

  -- a file that never got through can be removed by the owner, but not while it is being checked
  if not pg_temp.fails(format('select public.finish_locked_file_removal(%L, %L)', f, boss), 'being checked') then raise exception 'not during a check'; end if;
  update public.client_file_security_scans set status = 'error' where client_file_id = f;
  delete from storage.objects where name = (select storage_path from public.client_files where id = f);
  if (public.finish_locked_file_removal(f, boss) ->> 'ok')::boolean is not true then raise exception 'a stuck file must be removable'; end if;
  if (select state from public.store_photo_uploads where client_file_id = f) <> 'not_needed' then raise exception 'a stuck file can be removed'; end if;

  -- ===== 8. who may call what =====
  foreach t in array array['claim_client_file_check(text,uuid,uuid)', 'finish_client_file_check(uuid,text,text,text,text,jsonb,jsonb)', 'nxq_leftover_upload_copies()', 'finish_locked_file_removal(uuid,uuid)', 'complete_client_file_security_scan(uuid,text,text,text,text,jsonb)', 'fail_client_file_security_scan(uuid,text)', 'claim_next_client_file_security_scan(text)'] loop
    if has_function_privilege('authenticated', 'public.' || t, 'execute') or has_function_privilege('anon', 'public.' || t, 'execute') then raise exception 'only the server may call %', t; end if;
  end loop;
  foreach t in array array['current_client_register_store_photo(text,text,text,bigint,text,uuid,numeric)', 'list_my_store_photos(text,uuid)', 'hide_my_store_photo_notice(uuid)', 'owner_caught_files()', 'owner_retry_file_checks()'] loop
    if has_function_privilege('anon', 'public.' || t, 'execute') then raise exception 'visitors must not call %', t; end if;
  end loop;
  if has_table_privilege('authenticated', 'public.store_photo_uploads', 'select') or not (select relrowsecurity from pg_class where oid = 'public.store_photo_uploads'::regclass) then raise exception 'the table must stay closed'; end if;
end $$;
select 'DRAFT_TEST_OK';
rollback;

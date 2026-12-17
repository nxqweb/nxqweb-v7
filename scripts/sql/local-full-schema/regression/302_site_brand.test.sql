-- Sidecar test for 15 (client logo and background). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
-- Comparisons on possibly-NULL values use "is distinct from" so a missing answer fails the test instead of silently passing.
begin;
select set_config('request.jwt.claim.role', 'service_role', true);

insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
 ('ffffffff-0000-0000-0000-0000000015a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','sb-owner@synthetic.invalid','',now(),'{}','{}'),
 ('ffffffff-0000-0000-0000-0000000015c1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','sb-one@synthetic.invalid','',now(),'{}','{"business_name":"Brand One Co","product_family_slug":"business","product_tier_key":"starter"}'),
 ('ffffffff-0000-0000-0000-0000000015c2','00000000-0000-0000-0000-000000000000','authenticated','authenticated','sb-two@synthetic.invalid','',now(),'{}','{"business_name":"Brand Two Co","product_family_slug":"business","product_tier_key":"starter"}'),
 ('ffffffff-0000-0000-0000-0000000015c3','00000000-0000-0000-0000-000000000000','authenticated','authenticated','sb-unpaid@synthetic.invalid','',now(),'{}','{"business_name":"Brand Unpaid Co","product_family_slug":"business","product_tier_key":"starter"}');
insert into public.owner_users(auth_user_id) values ('ffffffff-0000-0000-0000-0000000015a1');

create or replace function pg_temp.as_user(uid uuid) returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claim.sub', coalesce(uid::text, ''), true);
  perform set_config('request.jwt.claim.role', case when uid is null then 'anon' else 'authenticated' end, true);
  perform set_config('request.jwt.claims', json_build_object('sub', coalesce(uid::text, ''), 'role', case when uid is null then 'anon' else 'authenticated' end)::text, true);
end $f$;
create or replace function pg_temp.as_service() returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claim.role', 'service_role', true);
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
end $f$;
-- true when running the statement AS the given user is refused with the expected words
create or replace function pg_temp.refused_as(uid uuid, stmt text, expected text) returns boolean language plpgsql as $f$
begin
  perform pg_temp.as_user(uid);
  execute 'set local role authenticated';
  begin
    execute stmt;
    execute 'reset role';
    perform pg_temp.as_service();
    return false;
  exception when others then
    execute 'reset role';
    perform pg_temp.as_service();
    return sqlerrm like '%' || expected || '%';
  end;
end $f$;
-- run a statement that returns jsonb as the user and give the answer back
create or replace function pg_temp.call_as(uid uuid, stmt text) returns jsonb language plpgsql as $f$
declare answer jsonb;
begin
  perform pg_temp.as_user(uid);
  execute 'set local role authenticated';
  execute stmt into answer;
  execute 'reset role';
  perform pg_temp.as_service();
  return answer;
end $f$;
create or replace function pg_temp.mkfile(cid uuid, name text, mime text, size_bytes bigint default 1000) returns uuid language plpgsql as $f$
declare fid uuid;
begin
  insert into public.client_files (client_id, storage_path, file_name, file_type, file_size) values (cid, cid::text || '/' || name, name, mime, size_bytes) returning id into fid;
  return fid;
end $f$;
create or replace function pg_temp.release(fid uuid, hash char) returns void language plpgsql as $f$
begin
  update public.client_file_security_scans set status = 'clean', quarantine_status = 'released', content_sha256 = repeat(hash, 64) where client_file_id = fid;
end $f$;

do $$
declare
  ow uuid := 'ffffffff-0000-0000-0000-0000000015a1';
  u1 uuid := 'ffffffff-0000-0000-0000-0000000015c1';
  u2 uuid := 'ffffffff-0000-0000-0000-0000000015c2';
  u3 uuid := 'ffffffff-0000-0000-0000-0000000015c3';
  c1 uuid; c2 uuid; c3 uuid;
  logo1 uuid; logo2 uuid; bg1 uuid; pdf uuid; svg uuid; big uuid; theirs uuid; work1 uuid; fid uuid;
  r jsonb; n integer; i integer;
begin
  select id into c1 from public.clients where auth_user_id = u1;
  select id into c2 from public.clients where auth_user_id = u2;
  select id into c3 from public.clients where auth_user_id = u3;
  if c1 is null or c2 is null or c3 is null then raise exception 'client fixtures missing (test would be vacuous)'; end if;
  update public.clients set status = 'active', billing_status = 'active', billing_provider = 'manual' where id in (c1, c2);
  -- c3 stays unpaid (billing not configured)

  -- ===== privileges =====
  if has_function_privilege('anon', 'public.save_my_site_brand(text,uuid)', 'execute') or has_function_privilege('anon', 'public.list_my_site_brand()', 'execute')
     or has_function_privilege('anon', 'public.owner_set_site_brand_hidden(uuid,text,boolean)', 'execute') or has_function_privilege('anon', 'public.save_my_site_brand_settings(boolean,text)', 'execute')
     or has_function_privilege('anon', 'public.remove_my_site_brand(text)', 'execute') then raise exception 'anon must not call brand functions'; end if;
  if has_function_privilege('authenticated', 'public.get_site_brand_for_build(uuid)', 'execute') or has_function_privilege('anon', 'public.get_site_brand_for_build(uuid)', 'execute') then raise exception 'the builder read must be service-role only'; end if;
  if not has_function_privilege('service_role', 'public.get_site_brand_for_build(uuid)', 'execute') then raise exception 'service role must be able to read for the build'; end if;
  if has_table_privilege('authenticated', 'public.client_site_brand', 'insert') or has_table_privilege('authenticated', 'public.client_site_brand', 'update') or has_table_privilege('anon', 'public.client_site_brand', 'select') then raise exception 'brand settings must not be writable or anon-readable'; end if;

  -- ===== the new roles exist; the old photo path still refuses them =====
  logo1 := pg_temp.mkfile(c1, 'logo.png', 'image/png'); logo2 := pg_temp.mkfile(c1, 'logo2.webp', 'image/webp'); bg1 := pg_temp.mkfile(c1, 'bg.jpg', 'image/jpeg');
  pdf := pg_temp.mkfile(c1, 'doc.pdf', 'application/pdf'); svg := pg_temp.mkfile(c1, 'logo.svg', 'image/svg+xml'); big := pg_temp.mkfile(c1, 'huge.png', 'image/png', 10 * 1024 * 1024 + 1);
  work1 := pg_temp.mkfile(c1, 'w1.jpg', 'image/jpeg'); theirs := pg_temp.mkfile(c2, 'theirs.png', 'image/png');
  if not pg_temp.refused_as(u1, format('select public.save_my_site_photo(%L, %L, %L)', logo1, 'logo', 'x'), 'work or site') then raise exception 'the photo path must still refuse the brand roles'; end if;

  -- ===== who may save =====
  if not pg_temp.refused_as(u3, format('select public.save_my_site_brand(%L, %L)', 'logo', pg_temp.mkfile(c3, 'l.png', 'image/png')), 'active plan') then raise exception 'an unpaid client saved a logo'; end if;
  if not pg_temp.refused_as(u1, format('select public.save_my_site_brand(%L, %L)', 'banner', logo1), 'Choose logo or background') then raise exception 'a made-up kind was accepted'; end if;
  if not pg_temp.refused_as(u1, format('select public.save_my_site_brand(%L, %L)', 'logo', theirs), 'not found in your files') then raise exception 'a logo from another client was accepted'; end if;
  if not pg_temp.refused_as(u1, format('select public.save_my_site_brand(%L, %L)', 'logo', gen_random_uuid()), 'not found in your files') then raise exception 'an unknown file was accepted'; end if;
  if not pg_temp.refused_as(u1, format('select public.save_my_site_brand(%L, %L)', 'logo', pdf), 'JPG, PNG or WebP') then raise exception 'a PDF was accepted as a logo'; end if;
  if not pg_temp.refused_as(u1, format('select public.save_my_site_brand(%L, %L)', 'logo', svg), 'JPG, PNG or WebP') then raise exception 'an SVG was accepted as a logo'; end if;
  if not pg_temp.refused_as(u1, format('select public.save_my_site_brand(%L, %L)', 'background', big), 'smaller than 10 MB') then raise exception 'an oversize picture was accepted'; end if;
  if not pg_temp.refused_as(u1, format('select public.owner_set_site_brand_hidden(%L, %L, true)', c1, 'logo'), 'Owner access required') then raise exception 'a client hid a picture'; end if;
  if not pg_temp.refused_as(u1, format('select public.save_my_site_brand_settings(true, %L)', 'image'), 'Upload your background picture first') then raise exception 'mode image was accepted with no picture'; end if;

  -- ===== a good logo =====
  r := pg_temp.call_as(u1, format('select public.save_my_site_brand(%L, %L)', 'logo', logo1));
  if not (r->>'ok')::boolean then raise exception 'logo save failed: %', r; end if;
  if (select alt_text from public.client_site_photos where client_file_id = logo1) is distinct from 'Brand One Co' then raise exception 'the logo description should be the business name'; end if;
  r := pg_temp.call_as(u1, 'select public.list_my_site_brand()');
  if r->'logo'->>'file_name' is distinct from 'logo.png' or r->'logo'->>'scan_status' is distinct from 'pending' or (r->'logo'->>'released')::boolean or r->'background' <> 'null'::jsonb
     or (r->'settings'->>'logo_show_name')::boolean is not true or r->'settings'->>'background_mode' is distinct from 'none' then raise exception 'list wrong: %', r; end if;

  -- the builder sees nothing until the scan says clean AND released, and never an infected or hidden picture
  r := public.get_site_brand_for_build(c1);
  if jsonb_array_length(r->'files') <> 0 then raise exception 'an unscanned logo reached the builder: %', r; end if;
  update public.client_file_security_scans set status = 'clean', quarantine_status = 'restricted', content_sha256 = repeat('a', 64) where client_file_id = logo1;
  if jsonb_array_length((public.get_site_brand_for_build(c1))->'files') <> 0 then raise exception 'a clean but unreleased logo reached the builder'; end if;
  update public.client_file_security_scans set status = 'infected', quarantine_status = 'quarantined' where client_file_id = logo1;
  if jsonb_array_length((public.get_site_brand_for_build(c1))->'files') <> 0 then raise exception 'an infected logo reached the builder'; end if;
  perform pg_temp.release(logo1, 'a');
  r := public.get_site_brand_for_build(c1);
  if jsonb_array_length(r->'files') <> 1 or r->'files'->0->>'role' is distinct from 'logo' or r->'files'->0->>'content_sha256' is distinct from repeat('a', 64) or r->'files'->0->>'storage_path' is distinct from c1::text || '/logo.png' then raise exception 'a clean released logo should reach the builder: %', r; end if;
  -- the owner can hide it and show it again
  r := pg_temp.call_as(ow, format('select public.owner_set_site_brand_hidden(%L, %L, true)', c1, 'logo'));
  if not (r->>'changed')::boolean then raise exception 'hide changed nothing: %', r; end if;
  if jsonb_array_length((public.get_site_brand_for_build(c1))->'files') <> 0 then raise exception 'a hidden logo reached the builder'; end if;
  if (pg_temp.call_as(u1, 'select public.list_my_site_brand()'))->'logo'->>'owner_hidden' is distinct from 'true' then raise exception 'the client should see that the owner hid it'; end if;
  if (select count(*) from public.automation_audit_log where client_id = c1 and event_type = 'owner_site_brand_hidden_set') <> 1 then raise exception 'hiding must be audited'; end if;
  perform pg_temp.call_as(ow, format('select public.owner_set_site_brand_hidden(%L, %L, false)', c1, 'logo'));
  if jsonb_array_length((public.get_site_brand_for_build(c1))->'files') <> 1 then raise exception 'showing it again failed'; end if;

  -- a client lifecycle change stops it reaching the builder
  update public.clients set status = 'frozen' where id = c1;
  if jsonb_array_length((public.get_site_brand_for_build(c1))->'files') <> 0 then raise exception 'a frozen client reached the builder'; end if;
  update public.clients set status = 'active' where id = c1;

  -- ===== one logo and one background: choosing again replaces =====
  r := pg_temp.call_as(u1, format('select public.save_my_site_brand(%L, %L)', 'logo', logo2));
  if not (r->>'ok')::boolean then raise exception 'second logo failed: %', r; end if;
  if (select count(*) from public.client_site_photos where client_id = c1 and role = 'logo') <> 1 or exists (select 1 from public.client_site_photos where client_file_id = logo1) then raise exception 'a new logo must replace the old one'; end if;
  if not exists (select 1 from public.client_files where id = logo1 and coalesce(status, '') <> 'deleted') then raise exception 'the old logo FILE must stay in the client''s files'; end if;
  begin
    insert into public.client_site_photos(client_id, client_file_id, role) values (c1, logo1, 'logo');
    raise exception 'a second logo row was accepted';
  exception when unique_violation then null; end;
  -- the same file cannot be two things
  if not pg_temp.refused_as(u1, format('select public.save_my_site_brand(%L, %L)', 'background', logo2), 'already used somewhere else') then raise exception 'one file became both logo and background'; end if;
  perform pg_temp.call_as(u1, format('select public.save_my_site_photo(%L, %L, %L)', work1, 'work', 'A fence'));
  if not pg_temp.refused_as(u1, format('select public.save_my_site_brand(%L, %L)', 'logo', work1), 'already used somewhere else') then raise exception 'a gallery photo became the logo'; end if;

  -- ===== background and the choices =====
  r := pg_temp.call_as(u1, format('select public.save_my_site_brand(%L, %L)', 'background', bg1));
  if not (r->>'ok')::boolean then raise exception 'background save failed: %', r; end if;
  if (pg_temp.call_as(u1, 'select public.list_my_site_brand()'))->'settings'->>'background_mode' is distinct from 'image' then raise exception 'saving a background must switch the site to it'; end if;
  perform pg_temp.release(logo2, 'b'); perform pg_temp.release(bg1, 'c');
  r := public.get_site_brand_for_build(c1);
  if jsonb_array_length(r->'files') <> 2 or r->'settings'->>'background_mode' is distinct from 'image' then raise exception 'builder should get both pictures and the choice: %', r; end if;
  if not pg_temp.refused_as(u1, format('select public.save_my_site_brand_settings(null, %L)', 'sparkle'), 'Choose none') then raise exception 'a made-up background style was accepted'; end if;
  if not pg_temp.refused_as(u1, format('select public.save_my_site_brand_settings(null, %L)', 'javascript:alert(1)'), 'Choose none') then raise exception 'a hostile style value was accepted'; end if;
  r := pg_temp.call_as(u1, format('select public.save_my_site_brand_settings(false, %L)', 'aurora'));
  r := public.get_site_brand_for_build(c1);
  if (r->'settings'->>'logo_show_name')::boolean is not false or r->'settings'->>'background_mode' is distinct from 'aurora' then raise exception 'choices not saved: %', r; end if;
  perform pg_temp.call_as(u1, format('select public.save_my_site_brand_settings(null, %L)', 'image'));
  if (public.get_site_brand_for_build(c1))->'settings'->>'background_mode' is distinct from 'image' or (public.get_site_brand_for_build(c1))->'settings'->>'logo_show_name' is distinct from 'false' then raise exception 'a null argument must keep the other choice'; end if;
  -- removing the background puts the site back to its normal look
  r := pg_temp.call_as(u1, format('select public.remove_my_site_brand(%L)', 'background'));
  if not (r->>'removed')::boolean or (public.get_site_brand_for_build(c1))->'settings'->>'background_mode' is distinct from 'none' then raise exception 'removing the background must reset the choice: %', r; end if;
  -- ... but a built-in style stays when only a picture is removed
  perform pg_temp.call_as(u1, format('select public.save_my_site_brand_settings(null, %L)', 'grid'));
  perform pg_temp.call_as(u1, format('select public.remove_my_site_brand(%L)', 'background'));
  if (public.get_site_brand_for_build(c1))->'settings'->>'background_mode' is distinct from 'grid' then raise exception 'removing a picture that is not in use must not change a built-in style'; end if;
  if not pg_temp.refused_as(u1, format('select public.remove_my_site_brand(%L)', 'wallpaper'), 'Choose logo or background') then raise exception 'a made-up kind was accepted on remove'; end if;

  -- ===== the 24 website photo limit counts only work and site photos =====
  select count(*) into n from public.client_site_photos where client_id = c1 and role in ('work', 'site');
  for i in 1 .. 23 - n loop
    fid := pg_temp.mkfile(c1, 's' || i || '.webp', 'image/webp');
    perform pg_temp.call_as(u1, format('select public.save_my_site_photo(%L, %L, %L)', fid, 'site', 'Extra ' || i));
  end loop;
  -- the logo is still saved, the background was removed; save a background again so BOTH brand rows exist alongside 23 photos
  perform pg_temp.call_as(u1, format('select public.save_my_site_brand(%L, %L)', 'background', bg1));
  fid := pg_temp.mkfile(c1, 'last.webp', 'image/webp');
  r := pg_temp.call_as(u1, format('select public.save_my_site_photo(%L, %L, %L)', fid, 'site', 'The 24th'));
  if not (r->>'ok')::boolean then raise exception 'the 24th photo must be accepted even with a logo and a background saved: %', r; end if;
  if not pg_temp.refused_as(u1, format('select public.save_my_site_photo(%L, %L, %L)', pg_temp.mkfile(c1, 'over.webp', 'image/webp'), 'site', 'The 25th'), 'up to 24') then raise exception 'the 25th photo must be refused'; end if;

  -- ===== who can read what =====
  if (select count(*) from public.client_site_brand where client_id = c1) <> 1 then raise exception 'settings row missing'; end if;
  perform pg_temp.as_user(u2); execute 'set local role authenticated';
  select count(*) into n from public.client_site_brand; reset role; perform pg_temp.as_service();
  if n <> 0 then raise exception 'a client saw another client''s brand settings'; end if;
  perform pg_temp.as_user(u1); execute 'set local role authenticated';
  select count(*) into n from public.client_site_brand; reset role; perform pg_temp.as_service();
  if n <> 1 then raise exception 'a client must see its own brand settings, saw %', n; end if;
  perform pg_temp.as_user(ow); execute 'set local role authenticated';
  select count(*) into n from public.client_site_brand; reset role; perform pg_temp.as_service();
  if n < 1 then raise exception 'the owner must see brand settings'; end if;
  -- a client with no pictures gets an honest empty answer
  r := pg_temp.call_as(u2, 'select public.list_my_site_brand()');
  if r->'logo' <> 'null'::jsonb or r->'background' <> 'null'::jsonb or r->'settings'->>'background_mode' is distinct from 'none' then raise exception 'an empty client should get empty answers: %', r; end if;
  -- a client whose account is a QA fixture can never reach the builder, even with a clean, released logo
  perform pg_temp.call_as(u2, format('select public.save_my_site_brand(%L, %L)', 'logo', theirs));
  perform pg_temp.release(theirs, 'd');
  if jsonb_array_length((public.get_site_brand_for_build(c2))->'files') <> 1 then raise exception 'a normal paid client with a released logo should reach the builder'; end if;
  update public.clients set qa_only = true, monthly_price = 0, billing_status = 'not_configured', billing_provider = null, billing_due_at = null, billing_overdue_since = null, billing_frozen_at = null where id = c2;
  if jsonb_array_length((public.get_site_brand_for_build(c2))->'files') <> 0 then raise exception 'QA client reached the builder'; end if;
end $$;

select 'DRAFT_TEST_OK';
rollback;

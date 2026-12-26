-- DRAFT (not applied). Database side of "a client's logo and background on their Business website" (plan: docs/BUSINESS_SITE_BRAND_PLAN.md, owner chose Option A on 2026-12-02).
-- Builds on migration 276 (client_site_photos and the protected, malware-scanned upload path). Nothing here moves a file or talks to a provider.
--
-- What it adds:
--  * two new picture roles, 'logo' and 'background', in client_site_photos, with AT MOST ONE of each per client (partial unique indexes);
--  * an owner "hide" flag on a picture (the owner can take a picture off a live site with one call; the client's file is untouched);
--  * client_site_brand: the client's choices (show my name next to the logo; no background, one of three built-in styles, or my own picture);
--  * client functions: list / save / remove a logo or background, save the choices; one owner function: hide or show;
--  * get_site_brand_for_build(client): service role only; hands the builder ONLY pictures whose malware scan came back clean AND released, that the owner has not hidden,
--    for an approved, non-QA, running client (the same eligibility as get_site_photos_for_build in migration 276), plus the choices.
--  * save_my_site_photo is re-created with ONE change: the "24 website photos" limit no longer counts the logo and the background (otherwise a client with both could add only 22).
-- Rules the database enforces (so a bug in the portal cannot get around them): own files only, JPG / PNG / WebP only (no SVG), at most 10 MB, a file can have only one role,
-- active plan and a live account, no markup characters, and the built-in style names are a fixed list. New pictures go live automatically after the scan (owner decision),
-- and the owner can hide them. Would become the next real migration number on approval (301 or later; drafts 05, 13 and 14 are also waiting, so number on approval).

-- (1) The two new roles. The old check is found by what it checks (its generated name is not guaranteed) and replaced.
do $$
declare existing text;
begin
  select c.conname into existing from pg_constraint c
   where c.conrelid = 'public.client_site_photos'::regclass and c.contype = 'c' and pg_get_constraintdef(c.oid) like '%role%';
  if existing is not null then execute format('alter table public.client_site_photos drop constraint %I', existing); end if;
end $$;
alter table public.client_site_photos drop constraint if exists client_site_photos_role_check;
alter table public.client_site_photos add constraint client_site_photos_role_check check (role in ('work', 'site', 'logo', 'background'));
create unique index if not exists client_site_photos_one_logo_idx on public.client_site_photos (client_id) where role = 'logo';
create unique index if not exists client_site_photos_one_background_idx on public.client_site_photos (client_id) where role = 'background';
alter table public.client_site_photos add column if not exists owner_hidden boolean not null default false;

-- (2) The client's choices.
create table if not exists public.client_site_brand (
  client_id uuid primary key references public.clients(id) on delete cascade,
  logo_show_name boolean not null default true,
  background_mode text not null default 'none' check (background_mode in ('none', 'image', 'aurora', 'grid', 'spotlight')),
  updated_at timestamptz not null default now()
);
alter table public.client_site_brand enable row level security;
revoke all on table public.client_site_brand from public, anon, authenticated;
grant select, insert, update, delete on public.client_site_brand to service_role;
grant select on public.client_site_brand to authenticated;
drop policy if exists client_site_brand_read on public.client_site_brand;
create policy client_site_brand_read on public.client_site_brand for select to authenticated
  using (public.is_nxq_owner() or client_id in (select id from public.clients where auth_user_id = auth.uid()));

-- (3) The "24 website photos" limit counts only work and site photos (this is migration 276's function with that single line changed).
create or replace function public.save_my_site_photo(
  target_file_id uuid,
  target_role text,
  target_alt_text text default '',
  target_caption text default '',
  target_sort_order integer default 0
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  client_row public.clients%rowtype;
  file_row public.client_files%rowtype;
  role_value text := lower(btrim(coalesce(target_role, '')));
  alt_value text := left(regexp_replace(btrim(coalesce(target_alt_text, '')), '[[:cntrl:]]', ' ', 'g'), 160);
  caption_value text := left(regexp_replace(btrim(coalesce(target_caption, '')), '[[:cntrl:]]', ' ', 'g'), 160);
  order_value integer := coalesce(target_sort_order, 0);
  work_count integer;
  total_count integer;
begin
  if auth.role() <> 'authenticated' or auth.uid() is null then
    raise exception 'Authenticated client access required.';
  end if;
  select * into client_row from public.clients where auth_user_id = auth.uid() for update;
  if not found then raise exception 'Client account was not found.'; end if;
  if client_row.qa_only or client_row.pipeline_stopped_at is not null
     or client_row.status::text in ('denied', 'frozen', 'dormant', 'archived') then
    raise exception 'Client lifecycle does not allow website photos.';
  end if;
  if client_row.billing_status::text not in ('active', 'past_due') then
    raise exception 'Website photos need an active plan.';
  end if;
  if role_value not in ('work', 'site') then
    raise exception 'Choose where the photo goes: work or site.';
  end if;
  if order_value < 0 or order_value > 999 then
    raise exception 'The photo order must be between 0 and 999.';
  end if;
  if position('<' in alt_value || caption_value) > 0 or position('>' in alt_value || caption_value) > 0 then
    raise exception 'Photo descriptions cannot contain the characters < or >.';
  end if;

  select * into file_row from public.client_files
  where id = target_file_id and client_id = client_row.id and bucket_id = 'client-files' and coalesce(status, '') <> 'deleted';
  if not found then raise exception 'That photo was not found in your files.'; end if;
  if lower(coalesce(file_row.file_type, '')) not in ('image/jpeg', 'image/png', 'image/webp') then
    raise exception 'Only JPG, PNG or WebP pictures can be used on your website.';
  end if;

  select count(*) filter (where role = 'work' and client_file_id <> target_file_id), count(*) filter (where client_file_id <> target_file_id)
  into work_count, total_count from public.client_site_photos where client_id = client_row.id and role in ('work', 'site');
  if role_value = 'work' and work_count >= 12 then raise exception 'You can show up to 12 photos in Our work.'; end if;
  if total_count >= 24 then raise exception 'You can keep up to 24 website photos.'; end if;

  insert into public.client_site_photos (client_id, client_file_id, role, alt_text, caption, sort_order)
  values (client_row.id, file_row.id, role_value, alt_value, caption_value, order_value)
  on conflict (client_file_id) do update
    set role = excluded.role, alt_text = excluded.alt_text, caption = excluded.caption, sort_order = excluded.sort_order, updated_at = now();
  return jsonb_build_object('ok', true, 'file_id', file_row.id, 'role', role_value);
end;
$$;

-- (4) Client functions.
create or replace function public.list_my_site_brand()
returns jsonb
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  client_row public.clients%rowtype;
  settings public.client_site_brand%rowtype;
begin
  if auth.role() <> 'authenticated' or auth.uid() is null then raise exception 'Authenticated client access required.'; end if;
  select * into client_row from public.clients where auth_user_id = auth.uid();
  if not found then raise exception 'Client account was not found.'; end if;
  select * into settings from public.client_site_brand where client_id = client_row.id;
  return jsonb_build_object(
    'client_id', client_row.id,
    'logo', (select jsonb_build_object('file_id', p.client_file_id, 'file_name', f.file_name, 'storage_path', f.storage_path, 'scan_status', coalesce(s.status, 'pending'),
                                        'released', coalesce(s.quarantine_status, 'restricted') = 'released', 'owner_hidden', p.owner_hidden)
               from public.client_site_photos p join public.client_files f on f.id = p.client_file_id left join public.client_file_security_scans s on s.client_file_id = f.id
              where p.client_id = client_row.id and p.role = 'logo' and coalesce(f.status, '') <> 'deleted'),
    'background', (select jsonb_build_object('file_id', p.client_file_id, 'file_name', f.file_name, 'storage_path', f.storage_path, 'scan_status', coalesce(s.status, 'pending'),
                                              'released', coalesce(s.quarantine_status, 'restricted') = 'released', 'owner_hidden', p.owner_hidden)
                     from public.client_site_photos p join public.client_files f on f.id = p.client_file_id left join public.client_file_security_scans s on s.client_file_id = f.id
                    where p.client_id = client_row.id and p.role = 'background' and coalesce(f.status, '') <> 'deleted'),
    'settings', jsonb_build_object('logo_show_name', coalesce(settings.logo_show_name, true), 'background_mode', coalesce(settings.background_mode, 'none'))
  );
end;
$$;

create or replace function public.save_my_site_brand(target_kind text, target_file_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  client_row public.clients%rowtype;
  file_row public.client_files%rowtype;
  kind_value text := lower(btrim(coalesce(target_kind, '')));
  other_role text;
begin
  if auth.role() <> 'authenticated' or auth.uid() is null then raise exception 'Authenticated client access required.'; end if;
  select * into client_row from public.clients where auth_user_id = auth.uid() for update;
  if not found then raise exception 'Client account was not found.'; end if;
  if client_row.qa_only or client_row.pipeline_stopped_at is not null or client_row.status::text in ('denied', 'frozen', 'dormant', 'archived') then
    raise exception 'Client lifecycle does not allow website pictures.';
  end if;
  if client_row.billing_status::text not in ('active', 'past_due') then raise exception 'Website pictures need an active plan.'; end if;
  if kind_value not in ('logo', 'background') then raise exception 'Choose logo or background.'; end if;

  select * into file_row from public.client_files
   where id = target_file_id and client_id = client_row.id and bucket_id = 'client-files' and coalesce(status, '') <> 'deleted';
  if not found then raise exception 'That picture was not found in your files.'; end if;
  if lower(coalesce(file_row.file_type, '')) not in ('image/jpeg', 'image/png', 'image/webp') then
    raise exception 'Only JPG, PNG or WebP pictures can be used on your website.';
  end if;
  if coalesce(file_row.file_size, 0) < 1 or file_row.file_size > 10 * 1024 * 1024 then raise exception 'The picture must be smaller than 10 MB.'; end if;

  select role into other_role from public.client_site_photos where client_file_id = file_row.id and role <> kind_value;
  if other_role is not null then raise exception 'That picture is already used somewhere else on your website. Choose a different file.'; end if;

  -- One logo and one background: choosing a new one replaces the old one (the old file stays in the client's Files).
  delete from public.client_site_photos where client_id = client_row.id and role = kind_value and client_file_id <> file_row.id;
  insert into public.client_site_photos (client_id, client_file_id, role, alt_text, caption, sort_order)
  values (client_row.id, file_row.id, kind_value, case when kind_value = 'logo' then left(regexp_replace(btrim(client_row.business_name), '[<>[:cntrl:]]', ' ', 'g'), 160) else '' end, '', 0)
  on conflict (client_file_id) do update set updated_at = now();

  insert into public.client_site_brand (client_id) values (client_row.id) on conflict (client_id) do nothing;
  if kind_value = 'background' then
    update public.client_site_brand set background_mode = 'image', updated_at = now() where client_id = client_row.id;
  end if;
  return jsonb_build_object('ok', true, 'kind', kind_value, 'file_id', file_row.id);
end;
$$;

create or replace function public.remove_my_site_brand(target_kind text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  client_row public.clients%rowtype;
  kind_value text := lower(btrim(coalesce(target_kind, '')));
  removed integer;
begin
  if auth.role() <> 'authenticated' or auth.uid() is null then raise exception 'Authenticated client access required.'; end if;
  select * into client_row from public.clients where auth_user_id = auth.uid();
  if not found then raise exception 'Client account was not found.'; end if;
  if kind_value not in ('logo', 'background') then raise exception 'Choose logo or background.'; end if;
  delete from public.client_site_photos where client_id = client_row.id and role = kind_value;
  get diagnostics removed = row_count;
  -- Without the picture "my own picture" has nothing to show, so the site goes back to its normal look.
  if kind_value = 'background' then
    update public.client_site_brand set background_mode = 'none', updated_at = now() where client_id = client_row.id and background_mode = 'image';
  end if;
  return jsonb_build_object('ok', true, 'removed', removed > 0);
end;
$$;

create or replace function public.save_my_site_brand_settings(target_logo_show_name boolean default null, target_background_mode text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  client_row public.clients%rowtype;
  mode_value text := lower(btrim(coalesce(target_background_mode, '')));
begin
  if auth.role() <> 'authenticated' or auth.uid() is null then raise exception 'Authenticated client access required.'; end if;
  select * into client_row from public.clients where auth_user_id = auth.uid() for update;
  if not found then raise exception 'Client account was not found.'; end if;
  if client_row.qa_only or client_row.pipeline_stopped_at is not null or client_row.status::text in ('denied', 'frozen', 'dormant', 'archived') then
    raise exception 'Client lifecycle does not allow website pictures.';
  end if;
  if client_row.billing_status::text not in ('active', 'past_due') then raise exception 'Website pictures need an active plan.'; end if;
  if target_background_mode is not null and mode_value not in ('none', 'image', 'aurora', 'grid', 'spotlight') then
    raise exception 'Choose none, my own picture, or one of the built-in looks.';
  end if;
  if mode_value = 'image' and not exists (select 1 from public.client_site_photos where client_id = client_row.id and role = 'background') then
    raise exception 'Upload your background picture first.';
  end if;
  insert into public.client_site_brand (client_id) values (client_row.id) on conflict (client_id) do nothing;
  update public.client_site_brand
     set logo_show_name = coalesce(target_logo_show_name, logo_show_name),
         background_mode = case when target_background_mode is null then background_mode else mode_value end,
         updated_at = now()
   where client_id = client_row.id;
  return jsonb_build_object('ok', true);
end;
$$;

-- (5) Owner: hide or show a client's logo or background on their site (the file itself is untouched).
create or replace function public.owner_set_site_brand_hidden(target_client_id uuid, target_kind text, target_hidden boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare kind_value text := lower(btrim(coalesce(target_kind, ''))); changed integer;
begin
  if not public.is_nxq_owner() then raise exception 'Owner access required.'; end if;
  if kind_value not in ('logo', 'background') then raise exception 'Choose logo or background.'; end if;
  update public.client_site_photos set owner_hidden = coalesce(target_hidden, false), updated_at = now() where client_id = target_client_id and role = kind_value;
  get diagnostics changed = row_count;
  if changed > 0 then
    insert into public.automation_audit_log(client_id, event_type, actor_type, details)
    values (target_client_id, 'owner_site_brand_hidden_set', 'owner', jsonb_build_object('kind', kind_value, 'hidden', coalesce(target_hidden, false), 'owner_auth_user_id', auth.uid()));
  end if;
  return jsonb_build_object('ok', true, 'changed', changed > 0);
end;
$$;

-- (6) The builder's read. Same eligibility as get_site_photos_for_build (276), plus: only logo and background, and never one the owner hid.
create or replace function public.get_site_brand_for_build(target_client_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
stable
as $$
declare settings public.client_site_brand%rowtype;
begin
  if auth.role() <> 'service_role' then raise exception 'Service-role access required.'; end if;
  select * into settings from public.client_site_brand where client_id = target_client_id;
  return jsonb_build_object(
    'files', coalesce((
      select jsonb_agg(jsonb_build_object(
        'file_id', p.client_file_id, 'bucket_id', f.bucket_id, 'storage_path', f.storage_path, 'file_name', f.file_name, 'file_type', lower(f.file_type),
        'file_size', f.file_size, 'content_sha256', s.content_sha256, 'role', p.role, 'alt_text', p.alt_text) order by p.role)
      from public.client_site_photos p
      join public.client_files f on f.id = p.client_file_id
      join public.client_file_security_scans s on s.client_file_id = f.id
      join public.clients c on c.id = p.client_id
      where p.client_id = target_client_id and p.role in ('logo', 'background') and not p.owner_hidden
        and c.status::text in ('approved', 'active', 'overdue') and not coalesce(c.qa_only, false) and c.pipeline_stopped_at is null
        and coalesce(f.status, '') <> 'deleted' and f.bucket_id = 'client-files'
        and lower(coalesce(f.file_type, '')) in ('image/jpeg', 'image/png', 'image/webp')
        and s.status = 'clean' and s.quarantine_status = 'released'
    ), '[]'::jsonb),
    'settings', jsonb_build_object('logo_show_name', coalesce(settings.logo_show_name, true), 'background_mode', coalesce(settings.background_mode, 'none'))
  );
end;
$$;

revoke all on function public.save_my_site_photo(uuid, text, text, text, integer), public.list_my_site_brand(), public.save_my_site_brand(text, uuid), public.remove_my_site_brand(text),
  public.save_my_site_brand_settings(boolean, text), public.owner_set_site_brand_hidden(uuid, text, boolean), public.get_site_brand_for_build(uuid) from public, anon, authenticated, service_role;
grant execute on function public.save_my_site_photo(uuid, text, text, text, integer), public.list_my_site_brand(), public.save_my_site_brand(text, uuid), public.remove_my_site_brand(text),
  public.save_my_site_brand_settings(boolean, text), public.owner_set_site_brand_hidden(uuid, text, boolean) to authenticated;
grant execute on function public.get_site_brand_for_build(uuid) to service_role;

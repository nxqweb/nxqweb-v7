-- 317 (staff list, step 1 of 2): promoted from draft 30 on 2026-12-17 (owner approved in chat). NOT applied until the guarded staging run. Adds an owner-managed list of staff names for a booking business, plus a public read of the active names.
-- Step 2 (a later draft) lets a visitor pick a person; this draft changes no booking rule, so nothing a visitor sees changes yet.
-- Uses the existing booking_staff_profiles table (no table change). Appointments for a named person already keep one calendar each (308/315).

create or replace function public.get_my_booking_staff()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  ws public.booking_workspaces%rowtype;
begin
  ws := public.nxq_my_booking_workspace();
  if ws.id is null then raise exception 'Set up booking first.'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', s.id, 'staff_key', s.staff_key, 'display_name', s.display_name, 'status', s.status) order by s.created_at, s.id)
    from public.booking_staff_profiles s where s.workspace_id = ws.id
  ), '[]'::jsonb);
end;
$$;

create or replace function public.add_my_booking_staff(p_name text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  ws public.booking_workspaces%rowtype;
  nm text := btrim(coalesce(p_name, ''));
  base text;
  k text;
  n integer := 1;
  new_id uuid;
begin
  ws := public.nxq_my_booking_workspace();
  if ws.id is null then raise exception 'Set up booking first.'; end if;
  if length(nm) < 2 or length(nm) > 60 then raise exception 'Use a name of 2 to 60 characters.'; end if;
  if (select count(*) from public.booking_staff_profiles s where s.workspace_id = ws.id) >= 50 then raise exception 'You can list up to 50 people.'; end if;
  if exists (select 1 from public.booking_staff_profiles s where s.workspace_id = ws.id and lower(s.display_name) = lower(nm)) then raise exception 'That name is already on your list.'; end if;
  base := btrim(regexp_replace(lower(nm), '[^a-z0-9]+', '-', 'g'), '-');
  if base = '' then base := 'person'; end if;
  k := base;
  while exists (select 1 from public.booking_staff_profiles s where s.workspace_id = ws.id and s.staff_key = k) loop
    n := n + 1; k := base || '-' || n;
  end loop;
  insert into public.booking_staff_profiles (workspace_id, client_id, project_id, staff_key, display_name)
  values (ws.id, ws.client_id, ws.project_id, k, nm) returning id into new_id;
  return jsonb_build_object('ok', true, 'id', new_id, 'staff_key', k);
end;
$$;

create or replace function public.rename_my_booking_staff(p_id uuid, p_name text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  ws public.booking_workspaces%rowtype;
  nm text := btrim(coalesce(p_name, ''));
begin
  ws := public.nxq_my_booking_workspace();
  if ws.id is null then raise exception 'Set up booking first.'; end if;
  if length(nm) < 2 or length(nm) > 60 then raise exception 'Use a name of 2 to 60 characters.'; end if;
  if exists (select 1 from public.booking_staff_profiles s where s.workspace_id = ws.id and s.id <> p_id and lower(s.display_name) = lower(nm)) then raise exception 'That name is already on your list.'; end if;
  update public.booking_staff_profiles set display_name = nm, updated_at = now() where id = p_id and workspace_id = ws.id;
  if not found then raise exception 'That person was not found.'; end if;
  return jsonb_build_object('ok', true);
end;
$$;

-- Active or inactive. Making someone inactive is refused while they have an upcoming confirmed appointment.
create or replace function public.set_my_booking_staff_status(p_id uuid, p_status text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  ws public.booking_workspaces%rowtype;
begin
  ws := public.nxq_my_booking_workspace();
  if ws.id is null then raise exception 'Set up booking first.'; end if;
  if p_status is null or p_status not in ('active', 'inactive') then raise exception 'Choose active or inactive.'; end if;
  if not exists (select 1 from public.booking_staff_profiles s where s.id = p_id and s.workspace_id = ws.id) then raise exception 'That person was not found.'; end if;
  if p_status = 'inactive' and exists (
    select 1 from public.booking_confirmed_appointments a where a.workspace_id = ws.id and a.resource_id = p_id and a.status = 'confirmed' and a.ends_at > now()
  ) then raise exception 'This person has upcoming appointments. Cancel or move them first.'; end if;
  update public.booking_staff_profiles set status = p_status, updated_at = now() where id = p_id and workspace_id = ws.id;
  return jsonb_build_object('ok', true, 'status', p_status);
end;
$$;

-- Public: the names a visitor may pick from. Only active people of a public, ready business. No internal ids.
create or replace function public.get_public_booking_staff(p_slug text)
returns table (staff_key text, display_name text)
language sql
stable
security definer
set search_path = public
as $$
  select s.staff_key, s.display_name
  from public.booking_workspaces w
  join public.booking_staff_profiles s on s.workspace_id = w.id and s.status = 'active'
  where w.public_slug = lower(btrim(coalesce(p_slug, ''))) and w.public_enabled and w.status = 'ready' and public.nxq_booking_client_ok(w.client_id)
  order by s.created_at, s.id;
$$;

revoke all on function public.get_my_booking_staff() from public, anon;
revoke all on function public.add_my_booking_staff(text) from public, anon;
revoke all on function public.rename_my_booking_staff(uuid, text) from public, anon;
revoke all on function public.set_my_booking_staff_status(uuid, text) from public, anon;
revoke all on function public.get_public_booking_staff(text) from public;
grant execute on function public.get_my_booking_staff() to authenticated;
grant execute on function public.add_my_booking_staff(text) to authenticated;
grant execute on function public.rename_my_booking_staff(uuid, text) to authenticated;
grant execute on function public.set_my_booking_staff_status(uuid, text) to authenticated;
grant execute on function public.get_public_booking_staff(text) to anon, authenticated;

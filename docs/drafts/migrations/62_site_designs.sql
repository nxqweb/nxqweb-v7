-- DRAFT 62 (not applied). Where the AI designer keeps a client's designs, and the marks that keep two client sites from looking alike.
--
-- Why: a client describes their site, picks one of three ideas, and the AI draws their home page from zero in a room of its own (supabase/functions/design-client-site, switched off). That takes several visits
-- and up to an hour, so what is there has to be kept: nothing is paid twice, and a closed page loses nothing. Needs draft 54 for the AI allowance; this file itself does not depend on it.
--
-- What is new
--   nxq_site_designs                       one row per client: where they are ("work"), the drawing they have ("drawing"), a newer one they have not said yes to ("drawing_new"), and the mark of the kept one ("mark")
--   nxq_site_design_take(client, seconds)  server only: reads the work and locks it for a short time, so two open tabs cannot ask the AI at once
--   nxq_site_design_save(client, token, work, mark, finished)   server only: saves while the lock is held; "finished" lets go of it
--   nxq_site_design_marks(client)          server only: the marks of all OTHER clients. A mark holds a plain line about the picture without names, colors, dots and scrambled pieces, never a word a client said
--   nxq_site_drawing_put(client, token, act, drawing)   server only, while the lock is held: "put" a new drawing, "take" it (it becomes the kept one) or "drop" it
--   nxq_site_drawing_get(client, which)    server only: the "kept" or the "new" drawing, for the client's page and for the builder
-- Nobody but the server reaches any of it: row security is on without a single policy, and clients only see what the function hands them (pictures, never code).
-- Undo: drop the five functions and the table. Sites that are built already keep their pages, those files are in the website itself.

create table if not exists public.nxq_site_designs (
  client_id uuid primary key references public.clients(id) on delete cascade,
  work jsonb not null default '{}'::jsonb check (jsonb_typeof(work) = 'object' and pg_column_size(work) <= 262144),
  mark jsonb check (mark is null or (jsonb_typeof(mark) = 'object' and pg_column_size(mark) <= 16384)),
  drawing jsonb check (drawing is null or (jsonb_typeof(drawing) = 'object' and pg_column_size(drawing) <= 4194304)),
  drawing_new jsonb check (drawing_new is null or (jsonb_typeof(drawing_new) = 'object' and pg_column_size(drawing_new) <= 4194304)),
  busy_token uuid,
  busy_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.nxq_site_designs enable row level security;
revoke all on table public.nxq_site_designs from public, anon, authenticated;
grant select, insert, update, delete on table public.nxq_site_designs to service_role;

create or replace function public.nxq_site_design_take(target_client_id uuid, lock_seconds integer default 170)
returns jsonb language plpgsql security definer set search_path = public as $$
declare held public.nxq_site_designs%rowtype;
begin
  insert into public.nxq_site_designs (client_id) values (target_client_id) on conflict (client_id) do nothing;
  select * into held from public.nxq_site_designs where client_id = target_client_id for update;
  if held.busy_until > now() then return jsonb_build_object('busy', true, 'work', held.work); end if;
  update public.nxq_site_designs set busy_token = gen_random_uuid(), busy_until = now() + make_interval(secs => least(greatest(lock_seconds, 5), 300))
  where client_id = target_client_id returning * into held;
  return jsonb_build_object('busy', false, 'work', held.work, 'token', held.busy_token);
end;
$$;

create or replace function public.nxq_site_design_save(target_client_id uuid, lock_token uuid, new_work jsonb default null, new_mark jsonb default null, finished boolean default false)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  update public.nxq_site_designs set
    work = coalesce(new_work, work), mark = coalesce(new_mark, mark), updated_at = now(),
    busy_token = case when finished then null else busy_token end, busy_until = case when finished then null else busy_until end
  where client_id = target_client_id and busy_token = lock_token;
  return found;
end;
$$;

create or replace function public.nxq_site_design_marks(target_client_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(mark), '[]'::jsonb) from public.nxq_site_designs where mark is not null and client_id <> target_client_id;
$$;

create or replace function public.nxq_site_drawing_put(target_client_id uuid, lock_token uuid, act text, new_drawing jsonb default null)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if act is null or act not in ('put', 'take', 'drop') or (act = 'put') <> (new_drawing is not null) then raise exception 'Invalid drawing request.'; end if;
  update public.nxq_site_designs set
    drawing = case when act = 'take' then drawing_new else drawing end,
    drawing_new = case when act = 'put' then new_drawing else null end, updated_at = now()
  where client_id = target_client_id and busy_token = lock_token and (act <> 'take' or drawing_new is not null);
  return found;
end;
$$;

create or replace function public.nxq_site_drawing_get(target_client_id uuid, which text default 'kept')
returns jsonb language sql stable security definer set search_path = public as $$
  select case which when 'kept' then drawing when 'new' then drawing_new end from public.nxq_site_designs where client_id = target_client_id;
$$;

revoke all on function public.nxq_site_design_take(uuid, integer) from public, anon, authenticated;
revoke all on function public.nxq_site_design_save(uuid, uuid, jsonb, jsonb, boolean) from public, anon, authenticated;
revoke all on function public.nxq_site_design_marks(uuid) from public, anon, authenticated;
grant execute on function public.nxq_site_design_take(uuid, integer) to service_role;
grant execute on function public.nxq_site_design_save(uuid, uuid, jsonb, jsonb, boolean) to service_role;
grant execute on function public.nxq_site_design_marks(uuid) to service_role;
revoke all on function public.nxq_site_drawing_put(uuid, uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.nxq_site_drawing_get(uuid, text) from public, anon, authenticated;
grant execute on function public.nxq_site_drawing_put(uuid, uuid, text, jsonb) to service_role;
grant execute on function public.nxq_site_drawing_get(uuid, text) to service_role;

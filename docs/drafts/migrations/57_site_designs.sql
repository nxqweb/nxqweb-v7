-- DRAFT 57 (not applied). Where the AI designer keeps a client's designs, and the marks that keep two client sites from looking alike.
--
-- Why: a client describes their site, gets three designs, picks one and asks for changes (supabase/functions/design-client-site, switched off). That takes several visits and several AI calls, so what is there
-- already has to be kept: nothing is paid twice. Needs draft 54 for the AI allowance; this file itself does not depend on it.
--
-- What is new
--   nxq_site_designs                       one row per client: their words, the designs, the pick ("work"), and the mark of the picked design ("mark")
--   nxq_site_design_take(client, seconds)  server only: reads the work and locks it for a short time, so two open tabs cannot ask the AI at once
--   nxq_site_design_save(client, token, work, mark, finished)   server only: saves while the lock is held; "finished" lets go of it
--   nxq_site_design_marks(client)          server only: the marks of all OTHER clients. A mark holds choices, colors and scrambled word pairs, never a word a client said
-- Nobody but the server reaches any of it: row security is on without a single policy, and clients only see what the function hands them.
-- Undo: drop the three functions and the table. Sites that are built already keep their look, it is saved in their plan.

create table if not exists public.nxq_site_designs (
  client_id uuid primary key references public.clients(id) on delete cascade,
  work jsonb not null default '{}'::jsonb check (jsonb_typeof(work) = 'object' and pg_column_size(work) <= 262144),
  mark jsonb check (mark is null or (jsonb_typeof(mark) = 'object' and pg_column_size(mark) <= 16384)),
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

revoke all on function public.nxq_site_design_take(uuid, integer) from public, anon, authenticated;
revoke all on function public.nxq_site_design_save(uuid, uuid, jsonb, jsonb, boolean) from public, anon, authenticated;
revoke all on function public.nxq_site_design_marks(uuid) from public, anon, authenticated;
grant execute on function public.nxq_site_design_take(uuid, integer) to service_role;
grant execute on function public.nxq_site_design_save(uuid, uuid, jsonb, jsonb, boolean) to service_role;
grant execute on function public.nxq_site_design_marks(uuid) to service_role;

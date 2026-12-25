-- DRAFT 57 (2026-12-25, NOT applied): two-step login, enforced by the database. No table or column changes.
-- Whoever has set up a second step (an authenticator app) must have used it in this session. With a stolen password alone every request is refused.
-- An account without a second step works exactly as before, so applying this locks nobody out.
-- Three layers: (1) a check in front of every request to the data API (Supabase documents this as "pre-request function"; it covers tables and functions),
-- (2) the same rule on stored files, which do not go through that API, (3) the same rule on the owner list and the client list, which every other rule looks at (also for live updates).
-- The server functions have their own check: supabase/functions/_shared/two-step.ts.
-- Undo: alter role authenticator reset pgrst.db_pre_request; notify pgrst, 'reload config'; then drop the three policies.
-- A lost phone: the owner removes the second step of that account in Supabase, Authentication, Users.

create or replace function public.nxq_two_step_ok()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(auth.jwt()->>'aal', '') = 'aal2'
      or auth.uid() is null
      or not exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status::text = 'verified');
$$;
revoke all on function public.nxq_two_step_ok() from public;
grant execute on function public.nxq_two_step_ok() to anon, authenticated, service_role;
comment on function public.nxq_two_step_ok() is 'True unless the signed-in account has a second login step that this session has not used.';

create or replace function public.nxq_check_api_request()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.nxq_two_step_ok() then
    raise insufficient_privilege using message = 'Two-step code needed.', hint = 'Sign in again and enter the code from your authenticator app.';
  end if;
end;
$$;
revoke all on function public.nxq_check_api_request() from public;
grant execute on function public.nxq_check_api_request() to anon, authenticated, service_role;

do $$
declare present text := (select option from pg_db_role_setting s, unnest(s.setconfig) option where s.setrole = 'authenticator'::regrole and option like 'pgrst.db_pre_request=%' limit 1);
begin
  if present is not null and present not in ('pgrst.db_pre_request=public.nxq_check_api_request', 'pgrst.db_pre_request=') then
    raise exception 'Another pre-request function is already set (%). Call nxq_check_api_request() from it instead.', present;
  end if;
end $$;
alter role authenticator set pgrst.db_pre_request = 'public.nxq_check_api_request';
notify pgrst, 'reload config';

drop policy if exists nxq_two_step_files on storage.objects;
create policy nxq_two_step_files on storage.objects as restrictive for all to authenticated using ((select public.nxq_two_step_ok())) with check ((select public.nxq_two_step_ok()));
drop policy if exists nxq_two_step_owners on public.owner_users;
create policy nxq_two_step_owners on public.owner_users as restrictive for all to authenticated using ((select public.nxq_two_step_ok())) with check ((select public.nxq_two_step_ok()));
drop policy if exists nxq_two_step_clients on public.clients;
create policy nxq_two_step_clients on public.clients as restrictive for all to authenticated using ((select public.nxq_two_step_ok())) with check ((select public.nxq_two_step_ok()));

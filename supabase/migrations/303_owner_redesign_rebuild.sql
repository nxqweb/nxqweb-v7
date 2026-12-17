-- DRAFT 16 (2026-12-03, NOT applied, NOT in supabase/migrations): lets the OWNER see and approve a client's blocked "Redesign my website" request so a rebuild starts (audit finding F13).
-- Today such a request ends "blocked" (the classifier routes design changes to owner review, and staging has no external AI classifier) and NO screen lists it.
-- Two owner-only functions, no table or column change, no change to any existing function:
--   owner_list_blocked_redesign_requests()            read-only list (client name, what they asked, why it is blocked, whether a build is already running)
--   owner_approve_redesign_rebuild(request, note)     moves ONE blocked design request to 'queued' with the markers the EXISTING bootstrap_ready_website_automation() already looks for,
--                                                     so the normal scheduled lane starts a rebuild (the builder re-reads the client's saved logo and background). Nothing is published; the owner publication gate is unchanged.
-- Honest note: bootstrap_ready_website_automation() starts a successor run only for a request that is queued AND has automation_plan.atomic_change_applied = true. No content patch is applied here;
-- the marker is how the existing lane is told "start the next build", and owner_approved_rebuild = true records that this was a human decision. The redesign TEXT is not applied automatically: the owner still does the design change by hand.
create or replace function public.owner_list_blocked_redesign_requests()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.role() <> 'authenticated'
     or not exists (select 1 from public.owner_users ou where ou.auth_user_id = auth.uid()) then
    raise exception 'Authenticated owner access required.';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', r.id,
      'request_code', r.request_code,
      'client_id', r.client_id,
      'business_name', c.business_name,
      'title', left(r.title, 200),
      'description', left(r.description, 2000),
      'reason', left(coalesce(nullif(btrim(r.last_error), ''), 'Sent to owner review.'), 500),
      'created_at', r.created_at,
      'client_ready', (c.status::text in ('approved', 'active') and c.pipeline_stopped_at is null and not c.qa_only),
      'build_running', exists (
        select 1 from public.website_automation_runs w
        where w.project_id = r.project_id and w.status not in ('published', 'failed', 'cancelled')
      )
    ) order by r.created_at asc)
    from public.website_change_requests r
    join public.clients c on c.id = r.client_id
    where r.request_type = 'design' and r.status = 'blocked'
  ), '[]'::jsonb);
end;
$$;

create or replace function public.owner_approve_redesign_rebuild(target_request_id uuid, target_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  request_row public.website_change_requests%rowtype;
  note_value text := nullif(btrim(coalesce(target_note, '')), '');
begin
  if auth.role() <> 'authenticated'
     or not exists (select 1 from public.owner_users ou where ou.auth_user_id = auth.uid()) then
    raise exception 'Authenticated owner access required.';
  end if;
  if note_value is not null and length(note_value) > 1000 then raise exception 'The note is too long.'; end if;
  select * into request_row from public.website_change_requests where id = target_request_id for update;
  if not found then raise exception 'Change request was not found.'; end if;
  if request_row.request_type <> 'design' then raise exception 'Only a design request can be approved for a rebuild here.'; end if;
  -- Approving twice is harmless: the second call returns the same request and writes nothing.
  if request_row.status = 'queued' and coalesce((request_row.automation_plan ->> 'owner_approved_rebuild')::boolean, false) then
    return to_jsonb(request_row);
  end if;
  if request_row.status <> 'blocked' then raise exception 'Only a blocked request can be approved for a rebuild.'; end if;
  if not exists (
    select 1 from public.clients c
    where c.id = request_row.client_id and c.status::text in ('approved', 'active') and c.pipeline_stopped_at is null and not c.qa_only
  ) then
    raise exception 'The client lifecycle does not allow a rebuild.';
  end if;
  update public.website_change_requests set
    status = 'queued',
    last_error = null,
    automation_plan = coalesce(automation_plan, '{}'::jsonb) || jsonb_build_object(
      'atomic_change_applied', true,
      'owner_approved_rebuild', true,
      'owner_approved_by', auth.uid(),
      'owner_approved_at', now(),
      'owner_note', note_value
    ),
    updated_at = now()
  where id = request_row.id
  returning * into request_row;
  insert into public.automation_audit_log (client_id, project_id, event_type, actor_type, details)
  values (request_row.client_id, request_row.project_id, 'owner_approved_redesign_rebuild', 'owner', jsonb_build_object(
    'change_request_id', request_row.id, 'provider_action_performed', false, 'server_authoritative', true
  ));
  return to_jsonb(request_row);
end;
$$;

revoke all on function public.owner_list_blocked_redesign_requests() from public, anon, authenticated, service_role;
revoke all on function public.owner_approve_redesign_rebuild(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.owner_list_blocked_redesign_requests() to authenticated;
grant execute on function public.owner_approve_redesign_rebuild(uuid, text) to authenticated;

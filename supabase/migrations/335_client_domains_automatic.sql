-- 335 (promoted from draft 53, owner yes 2026-12-25; NOT applied until the guarded staging run). Client domains without an approval step (owner decision, 2026-12-25): a client enters a domain and it connects by itself once the domain
-- points at their website, which only someone who controls the domain can do (checked by the reconcile-domain function, not here). The owner can still stop one.
--   1. submit_domain_connection_request: no approval card any more.
--   2. owner_set_client_domain_stopped: new, owner only. Stops a domain, or allows it again.
--   3. queue_due_domain_reconciliation: a live domain is looked at once a day; it used to be skipped forever.
--   4. current_client_launch_journey: the domain step can turn complete (it waited for a word the worker never writes).
-- Functions 1, 3 and 4 were last defined in migration 332; their grants stay as they are. No table changes.
-- Deploy the reconcile-domain function of the same commit FIRST: the older one attaches a domain without checking who controls it.
-- The regression test of migration 332 expected the old approval text in function 1; it was updated in the same commit.

-- 1
CREATE OR REPLACE FUNCTION public.submit_domain_connection_request(requested_domain_name text, requested_registrar_name text DEFAULT NULL::text, requested_dns_provider text DEFAULT NULL::text, requested_client_notes text DEFAULT NULL::text, ownership_confirmed boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  clean_domain text;
  clean_registrar text;
  clean_dns_provider text;
  clean_notes text;
  linked_client_id uuid;
  inserted_domain_id uuid;
begin
  clean_domain := lower(trim(coalesce(requested_domain_name, '')));
  clean_domain := regexp_replace(clean_domain, '^https?://', '');
  clean_domain := regexp_replace(clean_domain, '^www\.', '');
  clean_domain := regexp_replace(clean_domain, '/.*$', '');
  clean_domain := regexp_replace(clean_domain, '\.+$', '');

  clean_registrar := nullif(trim(coalesce(requested_registrar_name, '')), '');
  clean_dns_provider := nullif(trim(coalesce(requested_dns_provider, '')), '');
  clean_notes := nullif(trim(coalesce(requested_client_notes, '')), '');

  if clean_domain = '' then
    raise exception 'Domain name is required.';
  end if;

  if clean_domain !~ '^[a-z0-9][a-z0-9-]*(\.[a-z0-9][a-z0-9-]*)+$' then
    raise exception 'Enter a valid domain like example.com.';
  end if;

  if ownership_confirmed is not true then
    raise exception 'You must confirm that you own or control this domain.';
  end if;

  select id
  into linked_client_id
  from public.clients
  where auth_user_id = auth.uid()
  limit 1;

  if linked_client_id is null then
    raise exception 'No client profile is linked to this login.';
  end if;

  insert into public.client_domains (
    client_id,
    domain_name,
    domain_type,
    status,
    registrar_name,
    dns_provider,
    ownership_confirmed,
    client_notes
  )
  values (
    linked_client_id,
    clean_domain,
    'client_owned',
    'waiting_dns',
    clean_registrar,
    clean_dns_provider,
    ownership_confirmed,
    clean_notes
  )
  returning id into inserted_domain_id;

  insert into public.activity_logs (
    client_id,
    actor_type,
    action,
    details
  )
  values (
    linked_client_id,
    'client',
    'domain_connection_requested',
    jsonb_build_object(
      'domain_id', inserted_domain_id,
      'domain_name', clean_domain,
      'registrar_name', clean_registrar,
      'dns_provider', clean_dns_provider,
      'source', 'client_portal_rpc'
    )
  );

  return jsonb_build_object(
    'ok', true,
    'message', 'Domain saved. It connects by itself once its settings point at the website.',
    'domain_id', inserted_domain_id,
    'domain_name', clean_domain
  );
end;
$function$;

update public.owner_approval_requests
set status = 'accepted', owner_response = 'Domains connect by themselves now. Nothing to decide.', resolved_at = now()
where request_type = 'domain_connection_review' and status = 'pending';

-- 2
create or replace function public.owner_set_client_domain_stopped(target_domain_id uuid, stop_domain boolean, reason_text text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  domain_row public.client_domains%rowtype;
  reason_value text := btrim(coalesce(reason_text, ''));
begin
  if auth.role() is distinct from 'authenticated'
     or not exists (select 1 from public.owner_users ou where ou.auth_user_id = auth.uid()) then
    raise exception 'Authenticated owner access required.';
  end if;
  if stop_domain is null then raise exception 'Choose stop or allow.'; end if;
  if length(reason_value) not between 1 and 500 then raise exception 'Write a reason of 1 to 500 characters.'; end if;

  select * into domain_row from public.client_domains where id = target_domain_id for update;
  if not found then raise exception 'Domain not found.'; end if;
  if (domain_row.status = 'failed') = stop_domain then
    return jsonb_build_object('ok', true, 'changed', false, 'message', domain_row.domain_name || case when stop_domain then ' is already stopped.' else ' is already allowed.' end);
  end if;

  -- Either way the worker does the rest at its next look: take the domain off the website, or start connecting it again.
  update public.client_domains
  set status = case when stop_domain then 'failed' else 'waiting_dns' end,
      automation_state = case when stop_domain then 'stopping' else 'requested' end,
      automation_enabled = true,
      next_check_at = now(),
      action_required_message = null,
      automation_error = null,
      owner_notes = reason_value,
      updated_at = now()
  where id = domain_row.id;

  insert into public.activity_logs (client_id, actor_type, action, details)
  values (domain_row.client_id, 'owner', case when stop_domain then 'domain_stopped' else 'domain_allowed_again' end,
    jsonb_build_object('domain_id', domain_row.id, 'domain_name', domain_row.domain_name, 'reason', reason_value));

  return jsonb_build_object('ok', true, 'changed', true, 'message', domain_row.domain_name || case when stop_domain then ' comes off the website in a few minutes.' else ' is connecting again.' end);
end;
$$;
revoke all on function public.owner_set_client_domain_stopped(uuid, boolean, text) from public, anon;
grant execute on function public.owner_set_client_domain_stopped(uuid, boolean, text) to authenticated;

-- 3
CREATE OR REPLACE FUNCTION public.queue_due_domain_reconciliation()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  domain_row record;
  project_uuid uuid;
  queued_count integer := 0;
  approval_ok boolean;
begin
  for domain_row in
    select d.id, d.client_id, d.domain_name, d.next_check_at, d.automation_state = 'connected' as is_live
    from public.client_domains d
    join public.clients c on c.id = d.client_id
    left join public.client_automation_controls controls on controls.client_id = d.client_id
    where d.automation_enabled = true
      and d.next_check_at <= now()
      and c.status::text in ('approved','active')
      and coalesce(controls.automation_enabled, true)
      and not coalesce(controls.automation_paused, false)
    order by d.next_check_at asc
    limit 50
  loop
    select p.id into project_uuid
    from public.projects p
    where p.client_id = domain_row.client_id
    order by p.created_at desc
    limit 1;

    -- A live domain keeps its state here; only a real look by the worker may change it.
    if project_uuid is null and domain_row.is_live then
      update public.client_domains set next_check_at = now() + interval '1 day' where id = domain_row.id;
      continue;
    end if;

    if project_uuid is null then
      update public.client_domains
      set automation_state = 'waiting_for_project',
          automation_error = public.brand_company_name()||' is waiting for the website project before connecting this domain.',
          next_check_at = now() + interval '15 minutes'
      where id = domain_row.id;
      continue;
    end if;

    select exists (
      select 1 from public.owner_approval_requests a
      where a.client_id = domain_row.client_id
        and a.request_type = 'website_setup_review'
        and a.status = 'accepted'
    ) into approval_ok;

    if not approval_ok and domain_row.is_live then
      update public.client_domains set next_check_at = now() + interval '1 day' where id = domain_row.id;
      continue;
    end if;

    if not approval_ok then
      update public.client_domains
      set automation_state = 'waiting_for_approval',
          automation_error = 'Accepted website setup approval is required before domain automation can run.',
          next_check_at = now() + interval '30 minutes'
      where id = domain_row.id;
      continue;
    end if;

    perform public.enqueue_automation_job(
      domain_row.client_id,
      project_uuid,
      'domain_reconcile',
      'domain:' || domain_row.id::text || ':reconcile:' || to_char(domain_row.next_check_at, 'YYYYMMDDHH24MI'),
      jsonb_build_object(
        'execution_target', 'edge',
        'requires_external_worker', true,
        'domain_id', domain_row.id,
        'domain_name', domain_row.domain_name,
        'source', 'domain_reconciliation_scheduler'
      ),
      now(),
      35
    );

    update public.client_domains
    set automation_state = case when automation_state = 'requested' then 'queued' else automation_state end,
        next_check_at = now() + case when domain_row.is_live then interval '1 day' else interval '15 minutes' end
    where id = domain_row.id;

    queued_count := queued_count + 1;
  end loop;

  return jsonb_build_object('ok', true, 'queued', queued_count, 'ran_at', now());
end;
$function$;

-- 4
do $$
declare
  old_text text := pg_get_functiondef('public.current_client_launch_journey()'::regprocedure);
  new_text text := replace(old_text, $q$domain_row.ssl_status='ready'$q$, $q$domain_row.ssl_status in ('active','ready')$q$);
begin
  if new_text = old_text then raise exception 'The domain step of current_client_launch_journey was not found.'; end if;
  execute new_text;
end $$;

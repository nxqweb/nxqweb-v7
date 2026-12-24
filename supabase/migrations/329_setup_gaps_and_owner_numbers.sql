-- 329 (setup gaps and owner numbers): promoted from draft 49 on 2026-12-24 (owner said yes in chat). NOT applied until the guarded staging run.
-- The last missing setup answers, a way back for a cancelled client, and honest pipeline numbers.
--  * get_my_missing_build_answers / save_my_missing_build_answers (new, own client only): an approved client sees which answer the build is waiting for and can type it in.
--    Saving only ever fills an EMPTY phone or service area; it never overwrites one, and then the normal onboarding check runs again.
--  * owner_clients_missing_build_answers (new, owner only): the same gaps for every approved client, so the owner sees who is stuck and on what.
--  * owner_reactivate_client (new, owner only): undoes a cancellation. The client comes back PAUSED, and cancelled billing goes to "activation pending", so nothing opens and
--    nothing counts as paid until the owner presses Resume and confirms the payment.
--  * owner_portal_summary: same shape as migration 280, but the pipeline counts only real clients who do not pay yet (no paying, cancelled or QA-only clients).
-- Undo: drop the four new functions and run the owner_portal_summary text from migration 280 again.

create or replace function public.get_my_missing_build_answers()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select s.missing_fields
    from public.client_onboarding_state s
    join public.clients c on c.id = s.client_id
    where c.auth_user_id = auth.uid() and c.status::text in ('approved', 'active') and c.cancelled_at is null
      and s.status in ('waiting_for_intake', 'needs_information') and jsonb_typeof(s.missing_fields) = 'array'
    limit 1
  ), '[]'::jsonb)
$$;

create or replace function public.save_my_missing_build_answers(contact_phone_value text default null, service_area_value text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me public.clients%rowtype;
  phone_clean text := nullif(regexp_replace(btrim(coalesce(contact_phone_value, '')), '\s+', ' ', 'g'), '');
  area_clean text := nullif(regexp_replace(btrim(coalesce(service_area_value, '')), '\s+', ' ', 'g'), '');
begin
  select * into me from public.clients where auth_user_id = auth.uid() for update;
  if me.id is null then raise exception 'Sign in as a client first.'; end if;
  if me.status::text not in ('approved', 'active') or me.cancelled_at is not null then raise exception 'Your website request is not approved yet, so there is nothing to add here.'; end if;
  if phone_clean is null and area_clean is null then raise exception 'Type the missing answer first.'; end if;
  if phone_clean is not null and (length(phone_clean) > 40 or length(regexp_replace(phone_clean, '\D', '', 'g')) < 7) then raise exception 'Enter a phone number with at least 7 digits.'; end if;
  if length(coalesce(area_clean, '')) > 500 then raise exception 'Keep the area under 500 characters.'; end if;

  update public.clients set
    contact_phone = coalesce(nullif(btrim(contact_phone), ''), phone_clean),
    service_area = coalesce(nullif(btrim(service_area), ''), area_clean),
    updated_at = now()
  where id = me.id;
  insert into public.activity_logs(client_id, actor_type, action, details)
  values (me.id, 'client', 'missing_setup_answers_added', jsonb_build_object('phone', phone_clean is not null, 'service_area', area_clean is not null));

  perform public.evaluate_client_onboarding(me.id);
  return public.get_my_missing_build_answers();
end;
$$;

create or replace function public.owner_clients_missing_build_answers()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not exists (select 1 from public.owner_users where auth_user_id = auth.uid()) then raise exception 'Owner access required.'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('client_id', x.id, 'business_name', x.business_name, 'missing_fields', x.missing_fields) order by x.updated_at)
    from (
      select c.id, c.business_name, s.missing_fields, s.updated_at
      from public.client_onboarding_state s
      join public.clients c on c.id = s.client_id
      where c.status::text in ('approved', 'active') and c.cancelled_at is null and coalesce(c.qa_only, false) = false
        and s.status in ('waiting_for_intake', 'needs_information')
        and jsonb_typeof(s.missing_fields) = 'array' and jsonb_array_length(s.missing_fields) > 0
      order by s.updated_at
      limit 50
    ) x
  ), '[]'::jsonb);
end;
$$;

create or replace function public.owner_reactivate_client(target_client_id uuid, note_value text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  selected public.clients%rowtype;
  note_clean text := nullif(btrim(coalesce(note_value, '')), '');
  billing_moved boolean;
begin
  if not exists (select 1 from public.owner_users where auth_user_id = auth.uid()) then raise exception 'Owner access required.'; end if;
  if note_clean is null or length(note_clean) < 8 then raise exception 'Write a note of at least 8 characters.'; end if;
  if length(note_clean) > 500 then raise exception 'The note must be 500 characters or fewer.'; end if;
  select * into selected from public.clients where id = target_client_id for update;
  if not found then raise exception 'Client not found.'; end if;
  if selected.cancelled_at is null then
    return jsonb_build_object('success', true, 'already_applied', true, 'client_id', selected.id, 'message', selected.business_name || ' is not cancelled.');
  end if;
  billing_moved := selected.billing_status::text = 'cancelled' and not coalesce(selected.qa_only, false);
  update public.clients set
    cancelled_at = null, site_taken_down_at = null,
    paused_at = coalesce(paused_at, now()), paused_reason = left('Brought back, not open yet: ' || note_clean, 500),
    billing_status = case when billing_moved then 'activation_pending'::public.billing_status else billing_status end,
    billing_updated_at = case when billing_moved then now() else billing_updated_at end,
    updated_at = now()
  where id = selected.id;
  insert into public.activity_logs(client_id, actor_type, action, details)
  values (selected.id, 'owner', 'client_reactivated', jsonb_build_object('note', note_clean, 'billing_moved', billing_moved, 'owner_auth_user_id', auth.uid()));
  insert into public.automation_audit_log(client_id, event_type, actor_type, details)
  values (selected.id, 'owner_client_reactivated', 'owner', jsonb_build_object('note', note_clean, 'billing_moved', billing_moved, 'cancelled_at', selected.cancelled_at,
    'site_was_taken_down', selected.site_taken_down_at is not null, 'owner_auth_user_id', auth.uid()));
  return jsonb_build_object('success', true, 'client_id', selected.id, 'billing_moved', billing_moved,
    'message', selected.business_name || ' is back, but still paused.'
      || case when billing_moved then ' Confirm the payment on the Billing page,' else ' When you are ready,' end || ' then press Resume.'
      || case when selected.site_taken_down_at is not null then ' You took this site down, so publish it again by hand.' else '' end);
end;
$$;

create or replace function public.owner_portal_summary()
returns table (
  total_clients bigint,
  active_clients bigint,
  active_monthly_revenue numeric,
  pipeline_clients bigint,
  pipeline_monthly_value numeric,
  unread_client_messages bigint,
  pending_approvals bigint
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not exists (
    select 1 from public.owner_users ou where ou.auth_user_id = auth.uid()
  ) then
    raise exception 'Owner access required.';
  end if;

  return query
  with pipeline as (
    select c.monthly_price, c.billing_provider
    from public.clients c
    where c.status::text not in ('archived', 'denied', 'dormant')
      and c.billing_status::text in ('not_configured', 'activation_pending')
      and c.cancelled_at is null
      and coalesce(c.qa_only, false) = false
  )
  select
    (select count(*) from public.clients)::bigint,
    (select count(*) from public.clients c where c.billing_status::text = 'active')::bigint,
    coalesce((select sum(c.monthly_price) from public.clients c where c.billing_status::text = 'active' and coalesce(c.billing_provider, '') <> 'complimentary'), 0)::numeric,
    (select count(*) from pipeline)::bigint,
    coalesce((select sum(p.monthly_price) from pipeline p where coalesce(p.billing_provider, '') <> 'complimentary'), 0)::numeric,
    (select count(*) from public.client_messages m where m.sender_type::text = 'client' and m.owner_seen_at is null)::bigint,
    (select count(*) from public.owner_approval_requests a where a.status::text = 'pending')::bigint;
end;
$$;

revoke all on function public.get_my_missing_build_answers() from public, anon;
revoke all on function public.save_my_missing_build_answers(text, text) from public, anon;
revoke all on function public.owner_clients_missing_build_answers() from public, anon;
revoke all on function public.owner_reactivate_client(uuid, text) from public, anon;
revoke all on function public.owner_portal_summary() from public, anon;
grant execute on function public.get_my_missing_build_answers() to authenticated;
grant execute on function public.save_my_missing_build_answers(text, text) to authenticated;
grant execute on function public.owner_clients_missing_build_answers() to authenticated;
grant execute on function public.owner_reactivate_client(uuid, text) to authenticated;
grant execute on function public.owner_portal_summary() to authenticated, service_role;

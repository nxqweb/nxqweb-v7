-- 352 (promoted from draft 80, owner yes 2026-12-26; NOT applied until the guarded staging run): when a frozen or cancelled client pays again, their service really comes back. No table or column changes.
-- 1. Freezing or cancelling pauses a client's automation (website updates and checks). Until now nothing lifted that pause, so a client who had paid again kept a website that
--    nobody updated or checked. Now the pause ends the moment billing is active again. A pause somebody set by hand for another reason stays, and keeps its reason.
-- 2. A client who comes back after a cancel starts a new month on the day they pay. Until now a payment within a month after the old date was counted from that old date,
--    so part of the new month was already gone. Days they had already paid for are kept.
-- 3. Clients who are active today but still carry such a pause are set free once.

create or replace function public.nxq_sync_billing_execution_state()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.billing_status is not distinct from old.billing_status then return new; end if;
  if new.billing_status::text in ('frozen', 'cancelled') then
    insert into public.client_automation_controls as k (client_id, automation_enabled, automation_paused, pause_reason, updated_at)
    values (new.id, true, true, 'Billing state: ' || new.billing_status::text, now())
    on conflict (client_id) do update set automation_paused = true, updated_at = now(),
      pause_reason = case when k.automation_paused and coalesce(k.pause_reason, '') not like 'Billing state:%' then k.pause_reason else excluded.pause_reason end;
    update public.website_analytics_profiles set status = 'disabled', updated_at = now() where client_id = new.id;
  elsif new.billing_status::text = 'active' then
    update public.client_automation_controls set automation_paused = false, pause_reason = null, updated_at = now()
     where client_id = new.id and automation_paused and pause_reason like 'Billing state:%';
    if found then
      insert into public.automation_audit_log (client_id, event_type, actor_type, details)
      values (new.id, 'automation_resumed_after_payment', 'backend', jsonb_build_object('previous_billing_status', old.billing_status, 'billing_status', new.billing_status));
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.nxq_sync_billing_execution_state() from public, anon, authenticated, service_role;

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
    billing_due_at = case when billing_moved and billing_due_at < now() then null else billing_due_at end, -- an old date must not eat into the new month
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
revoke all on function public.owner_reactivate_client(uuid, text) from public, anon;
grant execute on function public.owner_reactivate_client(uuid, text) to authenticated;

update public.client_automation_controls k set automation_paused = false, pause_reason = null, updated_at = now()
  from public.clients c
 where c.id = k.client_id and k.automation_paused and k.pause_reason like 'Billing state:%' and c.billing_status::text in ('active', 'past_due', 'freeze_review');

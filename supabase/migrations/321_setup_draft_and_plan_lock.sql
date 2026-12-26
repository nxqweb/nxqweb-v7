-- Migration 321 (promoted from draft 35 on 2026-12-21; the owner chose "Yes, promote 321 + dry run" in the project chat).
-- Audit 1 P0 trust fixes, 2026-12-21:
--   1. Setup answers are saved on the server, so a half-filled setup sheet comes back on any device (not only the browser it was typed in).
--      One row per client in a private table, reached only through two signed-in client functions. The signature and the agreement tick are
--      never stored. Size is capped. Saving an empty draft removes the row.
--   2. The setup submit no longer changes the client's plan or price: the tier sent must be the client's current tier.
-- No existing table changes shape. Safe to run twice.

create table if not exists public.client_setup_drafts (
  client_id uuid primary key references public.clients(id) on delete cascade,
  draft jsonb not null default '{}'::jsonb check (jsonb_typeof(draft) = 'object'),
  updated_at timestamptz not null default now()
);
alter table public.client_setup_drafts enable row level security;
revoke all on table public.client_setup_drafts from public, anon, authenticated;
comment on table public.client_setup_drafts is
  'Draft 35: the unfinished website setup sheet of one client, saved from the portal so it survives a device switch. Reached only through get_my_setup_draft and save_my_setup_draft.';

create or replace function public.get_my_setup_draft()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  client_uuid uuid;
  row_value public.client_setup_drafts%rowtype;
begin
  if auth.role() <> 'authenticated' or auth.uid() is null then
    raise exception 'Authenticated client access required.';
  end if;
  select c.id into client_uuid from public.clients c where c.auth_user_id = auth.uid();
  if client_uuid is null then raise exception 'No client profile is linked to this login.'; end if;
  select d.* into row_value from public.client_setup_drafts d where d.client_id = client_uuid;
  if row_value.client_id is null then
    return jsonb_build_object('draft', '{}'::jsonb, 'updated_at', null);
  end if;
  return jsonb_build_object('draft', row_value.draft, 'updated_at', row_value.updated_at);
end;
$$;

create or replace function public.save_my_setup_draft(p_draft jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  client_uuid uuid;
  clean jsonb;
  saved_at timestamptz;
begin
  if auth.role() <> 'authenticated' or auth.uid() is null then
    raise exception 'Authenticated client access required.';
  end if;
  if p_draft is null or jsonb_typeof(p_draft) <> 'object' then
    raise exception 'The setup draft must be an object.';
  end if;
  -- never keep the signature or the agreement tick, whatever the browser sends
  clean := p_draft - 'typedSignature' - 'agreementAccepted';
  if octet_length(clean::text) > 65536 then
    raise exception 'The setup draft is too large to save.';
  end if;
  select c.id into client_uuid from public.clients c where c.auth_user_id = auth.uid();
  if client_uuid is null then raise exception 'No client profile is linked to this login.'; end if;

  if clean = '{}'::jsonb then
    delete from public.client_setup_drafts where client_id = client_uuid;
    return jsonb_build_object('ok', true, 'updated_at', null, 'cleared', true);
  end if;

  insert into public.client_setup_drafts as d (client_id, draft, updated_at)
  values (client_uuid, clean, now())
  on conflict (client_id) do update set draft = excluded.draft, updated_at = excluded.updated_at
  returning d.updated_at into saved_at;
  return jsonb_build_object('ok', true, 'updated_at', saved_at, 'cleared', false);
end;
$$;

revoke all on function public.get_my_setup_draft() from public, anon;
revoke all on function public.save_my_setup_draft(jsonb) from public, anon;
grant execute on function public.get_my_setup_draft() to authenticated;
grant execute on function public.save_my_setup_draft(jsonb) to authenticated;

-- 2. Same function as migration 183, word for word, plus ONE check after the tier lookup (marked "Draft 35", now migration 321).
create or replace function public.submit_current_client_website_setup(
  target_setup_report text,
  target_tier_key text,
  target_business_type text,
  target_service_area text,
  target_submission_kind text default 'initial',
  target_requested_field_key text default null,
  target_requested_field_label text default null,
  target_requested_info text default null,
  target_client_answer text default null
)
returns jsonb
language plpgsql
security definer
set search_path=public
as $$
declare
  client_row public.clients%rowtype;
  tier_row public.product_family_tiers%rowtype;
  report_value text:=btrim(coalesce(target_setup_report,''));
  tier_key_value text:=lower(btrim(coalesce(target_tier_key,'')));
  business_type_value text:=btrim(coalesce(target_business_type,''));
  service_area_value text:=btrim(coalesce(target_service_area,''));
  submission_kind_value text:=lower(btrim(coalesce(target_submission_kind,'')));
  field_key_value text:=lower(btrim(coalesce(target_requested_field_key,'')));
  field_label_value text:=btrim(coalesce(target_requested_field_label,''));
  requested_info_value text:=btrim(coalesce(target_requested_info,''));
  client_answer_value text:=btrim(coalesce(target_client_answer,''));
  request_sections text[];
  active_request_value text;
  approval_uuid uuid;
  approval_title text;
  approval_summary text;
begin
  if auth.role()<>'authenticated' or auth.uid() is null then
    raise exception 'Authenticated client access required.';
  end if;
  if submission_kind_value not in ('initial','resubmission','targeted') then
    raise exception 'Unsupported website setup submission kind.';
  end if;
  if tier_key_value not in ('starter','growth','intelligence') then
    raise exception 'Unsupported Business tier.';
  end if;
  if length(business_type_value) not between 2 and 120 then
    raise exception 'Business type must be between 2 and 120 characters.';
  end if;
  if length(service_area_value) not between 1 and 500 then
    raise exception 'Service area must be between 1 and 500 characters.';
  end if;
  if length(report_value) not between 200 and 30000
     or position('NXQ WEB WEBSITE SETUP REPORT' in report_value)<>1 then
    raise exception 'A complete NXQ website setup report is required.';
  end if;

  select * into client_row
  from public.clients
  where auth_user_id=auth.uid()
  for update;
  if not found then raise exception 'No client profile is linked to this login.'; end if;
  if client_row.qa_only then raise exception 'Disposable QA clients cannot submit portal setup.'; end if;
  if client_row.pipeline_stopped_at is not null
     or client_row.status::text not in ('lead','intake_received','needs_owner_review') then
    raise exception 'Client lifecycle does not allow a website setup submission.';
  end if;
  if submission_kind_value<>'targeted'
     and (position('Agreement accepted: Yes' in report_value)=0
       or length(btrim(split_part(split_part(
         report_value,E'\nTyped signature: ',2
       ),E'\n',1)))<2) then
    raise exception 'A signed NXQ website setup report is required.';
  end if;
  if exists(
    select 1 from public.owner_approval_requests ar
    where ar.client_id=client_row.id
      and ar.request_type='website_setup_review'
      and ar.status::text='pending'
  ) then
    raise exception 'A website setup review is already pending.';
  end if;

  select tier.* into tier_row
  from public.product_family_tiers tier
  join public.product_families family on family.id=tier.product_family_id
  where family.slug='business'
    and family.is_active=true
    and family.public_status in ('available','beta')
    and tier.tier_key=tier_key_value
    and tier.is_active=true
    and tier.public_status in ('available','beta')
    and tier.monthly_price is not null
  limit 1;
  if not found then raise exception 'Selected Business tier is not currently available.'; end if;

  -- Draft 35 (audit P0): the setup form may NOT change the client's plan or price. The tier sent must be the client's current tier;
  -- a plan change goes through the reviewed plan-change flow instead. Clients with no tier yet keep the old behaviour.
  if client_row.product_tier_id is not null and client_row.product_tier_id<>tier_row.id then
    raise exception 'Your plan cannot be changed from the setup form. Ask for a plan change in Settings.';
  end if;

  if position(
    'Selected package: '||tier_row.name||' - $'||
    trunc(tier_row.monthly_price)::bigint::text||'/mo'
    in report_value
  )=0 then
    raise exception 'Setup report package details do not match the authoritative tier catalog.';
  end if;

  if submission_kind_value='targeted' then
    if client_row.status::text<>'needs_owner_review'
       or position('NXQ TARGETED MORE INFO REQUEST' in coalesce(client_row.notes,''))=0 then
      raise exception 'No targeted information request is active for this client.';
    end if;
    request_sections:=string_to_array(
      coalesce(client_row.notes,''),'NXQ TARGETED MORE INFO REQUEST'
    );
    active_request_value:='NXQ TARGETED MORE INFO REQUEST'||
      request_sections[array_upper(request_sections,1)];
    if position('Agreement accepted: Yes' in coalesce(client_row.notes,''))=0
       or length(btrim(split_part(split_part(
         coalesce(client_row.notes,''),E'\nTyped signature: ',2
       ),E'\n',1)))<2 then
      raise exception 'The original signed setup report could not be verified.';
    end if;
    if field_key_value not in (
      'preferred_contact_method','emergency_availability','business_hours','locations',
      'services','pages_needed','style_direction','assistant_rules','other'
    ) then raise exception 'Unsupported targeted information field.'; end if;
    if length(field_label_value) not between 1 and 80
       or length(requested_info_value) not between 5 and 1000
       or length(client_answer_value) not between 1 and 5000 then
      raise exception 'Targeted information response is incomplete.';
    end if;
    if position('Field key: '||field_key_value in active_request_value)=0
       or position('Field label: '||field_label_value in active_request_value)=0
       or position('Requested info: '||requested_info_value in active_request_value)=0 then
      raise exception 'Targeted response does not match the active requested field.';
    end if;
  end if;

  update public.clients
  set
    product_family_id=tier_row.product_family_id,
    product_tier_id=tier_row.id,
    monthly_price=tier_row.monthly_price,
    business_type=business_type_value,
    service_area=service_area_value,
    status='intake_received',
    notes=report_value,
    updated_at=now()
  where id=client_row.id;

  approval_title:=case submission_kind_value
    when 'targeted' then 'Website setup targeted update'
    when 'resubmission' then 'Website setup resubmitted'
    else 'Website setup submitted'
  end;
  approval_summary:=case submission_kind_value
    when 'targeted' then client_row.business_name||' answered the targeted setup request for '||field_label_value||'.'
    when 'resubmission' then client_row.business_name||' resubmitted an updated website setup for '||tier_row.name||'.'
    else client_row.business_name||' submitted a website setup for '||tier_row.name||'.'
  end;

  insert into public.owner_approval_requests(
    client_id,project_id,request_type,title,summary,recommended_action,risk_level,status
  ) values(
    client_row.id,null,'website_setup_review',approval_title,approval_summary,
    report_value,'low','pending'
  ) returning id into approval_uuid;

  insert into public.activity_logs(client_id,actor_type,action,details)
  values(client_row.id,'client',case when submission_kind_value='targeted'
    then 'targeted_more_info_submitted' else 'website_setup_submitted' end,jsonb_build_object(
    'approval_id',approval_uuid,'submission_kind',submission_kind_value,
    'product_tier_key',tier_key_value,'monthly_price',tier_row.monthly_price,
    'requested_field_key',nullif(field_key_value,''),'server_authoritative',true
  ));

  insert into public.automation_audit_log(client_id,event_type,actor_type,details)
  values(client_row.id,'client_website_setup_submitted','client',jsonb_build_object(
    'approval_id',approval_uuid,'submission_kind',submission_kind_value,
    'product_family_slug','business','product_tier_key',tier_key_value,
    'catalog_monthly_price',tier_row.monthly_price,'external_notification_sent',false
  ));

  return jsonb_build_object(
    'ok',true,'client_id',client_row.id,'client_status','intake_received',
    'approval_id',approval_uuid,'submission_kind',submission_kind_value,
    'product_tier_key',tier_key_value,'monthly_price',tier_row.monthly_price,
    'message',case when submission_kind_value='targeted'
      then 'Requested update submitted for owner review.'
      else 'Website setup submitted for owner review.' end
  );
end;
$$;

revoke all on function public.submit_current_client_website_setup(text,text,text,text,text,text,text,text,text)
from public,anon,authenticated,service_role;
grant execute on function public.submit_current_client_website_setup(text,text,text,text,text,text,text,text,text)
to authenticated;

comment on function public.submit_current_client_website_setup(text,text,text,text,text,text,text,text,text) is
  'Authenticated client setup boundary. Resolves Business tier pricing from the catalog and atomically creates one pending owner review. Draft 35: refuses a tier other than the client''s current one (no plan or price change from the setup form).';

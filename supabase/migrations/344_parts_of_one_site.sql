-- 344 (promoted from draft 66, owner yes; NOT applied until the guarded staging run). a client can hold a website, a store and booking in any mix, and each part follows what the client pays for.
-- Owner decision 2026-12-25: "One ticket" (website, store and booking on one site). This is the first step, the base; it changes no price and nothing a visitor sees.
-- Test: 344_parts_of_one_site.test.sql (every mix). Guide: docs/ONE_SITE_PARTS.md.
--
-- WHAT IT DOES:
--  1. The store follows client_products (migration 312) and no longer only the main plan: the store area, its setup sheet and its product limits work for a store that was added on top.
--  2. A store can only be open while the client has the Store product. Pausing or cancelling the product closes the store at once and keeps everything in it; switching the product
--     back on opens it again, but only if this closed it. A store the client closed stays closed.
--  3. Adding the Website product to a client who started with a store or booking makes the website the main plan and keeps the other part. The website builder only works from the
--     main plan, so before this such a website was never built. The price is not touched.
--  4. A feature is allowed when the main plan has it or when an added part has it. Nothing a client could do before is taken away.
-- NOT here: a price per part, a client asking for a part in the portal, the pages on the client's own address and the ticket itself. Each is its own step.
-- Rollback: put back get_my_commerce_access (043), provision_commerce_onboarding (332), get_commerce_usage_limits (246 or newer), client_feature_access and
-- nxq_authorize_paid_capability (246), owner_set_client_product (312); drop the three triggers below. The column can stay.

-- 0. Which plan row a feature check may use: the main plan first, then every added part that is on. One place, used by both checks in part 4.
create or replace function public.nxq_client_part_entitlement(target_client_id uuid, target_feature_key text)
returns public.nxq_tier_entitlements
language sql
stable
security definer
set search_path = public
as $$
  select e.*
  from (
    select pf.slug, pft.tier_key, 0 as step
    from public.clients c
    join public.product_families pf on pf.id = c.product_family_id and pf.is_active = true
    join public.product_family_tiers pft on pft.id = c.product_tier_id and pft.product_family_id = pf.id and pft.is_active = true
    where c.id = target_client_id
    union all
    select cp.product_family_slug, cp.tier_key, 1
    from public.client_products cp
    join public.product_families pf on pf.slug = cp.product_family_slug and pf.is_active = true
    join public.product_family_tiers pft on pft.product_family_id = pf.id and pft.tier_key = cp.tier_key and pft.is_active = true
    join public.clients c on c.id = cp.client_id
    where cp.client_id = target_client_id and cp.status = 'active' and cp.product_family_slug <> coalesce((select slug from public.product_families where id = c.product_family_id), '')
  ) plan
  join public.nxq_tier_entitlements e on e.product_family_slug = plan.slug and e.tier_key = plan.tier_key and e.feature_key = target_feature_key
  order by e.enabled desc, plan.step
  limit 1
$$;
revoke all on function public.nxq_client_part_entitlement(uuid, text) from public, anon, authenticated;
grant execute on function public.nxq_client_part_entitlement(uuid, text) to service_role;

-- 1. The store area. Same answer as before, but it asks for the product instead of the main plan.
create or replace function public.get_my_commerce_access()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  client_uuid uuid := public.current_client_id();
  main_slug text;
  intake_status text;
begin
  if client_uuid is null then return jsonb_build_object('allowed', false, 'reason', 'client_not_found'); end if;
  select family.slug into main_slug from public.clients client left join public.product_families family on family.id = client.product_family_id where client.id = client_uuid;
  select status into intake_status from public.commerce_intakes where client_id = client_uuid;
  return jsonb_build_object('allowed', public.client_has_product(client_uuid, 'commerce'), 'family_slug', main_slug, 'setup_status', intake_status);
end;
$$;

create or replace function public.provision_commerce_onboarding(target_client_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  client_row public.clients%rowtype;
  detection jsonb := '{}'::jsonb;
  detected boolean := false;
  detected_url text;
  detected_source text;
  intake_row public.commerce_intakes%rowtype;
begin
  select * into client_row
  from public.clients
  where id = target_client_id;

  if client_row.id is null then
    raise exception 'Client workspace not found.';
  end if;

  -- NEW: the product, not the main plan.
  if not public.client_has_product(client_row.id, 'commerce') then
    return jsonb_build_object('provisioned', false, 'reason', 'not_commerce');
  end if;

  begin
    detection := public.detect_client_existing_site(client_row.id);
    detected := coalesce((detection->>'detected')::boolean, false);
    detected_url := nullif(detection->>'url', '');
    detected_source := nullif(detection->>'source', '');
  exception when others then
    detected := false;
    detected_url := null;
    detected_source := null;
  end;

  insert into public.commerce_intakes (
    client_id,
    status,
    store_name,
    current_store_url,
    existing_site_detected,
    detected_site_url,
    detected_site_source,
    website_transition_mode,
    updated_at
  ) values (
    client_row.id,
    'draft',
    client_row.business_name,
    detected_url,
    detected,
    detected_url,
    detected_source,
    case when detected then 'nxq_review' else 'new_build' end,
    now()
  )
  on conflict (client_id) do update set
    store_name = coalesce(public.commerce_intakes.store_name, excluded.store_name),
    current_store_url = coalesce(public.commerce_intakes.current_store_url, excluded.current_store_url),
    existing_site_detected = excluded.existing_site_detected,
    detected_site_url = excluded.detected_site_url,
    detected_site_source = excluded.detected_site_source,
    website_transition_mode = case
      when public.commerce_intakes.website_transition_mode = 'not_selected'
        then excluded.website_transition_mode
      else public.commerce_intakes.website_transition_mode
    end,
    updated_at = now()
  returning * into intake_row;

  begin
    if not exists (
      select 1
      from public.client_messages
      where client_id = client_row.id
        and sender_type::text = 'system'
        and message like 'Your % Commerce plan is approved.%'
    ) then
      insert into public.client_messages (
        client_id,
        sender_type,
        message,
        needs_owner_review,
        ai_handled
      ) values (
        client_row.id,
        'system',
        case
          when detected then format(
            'Your '||public.brand_company_name()||' Commerce plan is approved. We found an existing website at %s, so your Commerce setup is ready with that information prefilled. Open Commerce Setup to choose how '||public.brand_company_name()||' should rebuild, replace, or safely migrate it.',
            detected_url
          )
          else 'Your '||public.brand_company_name()||' Commerce plan is approved. Your Commerce setup workspace is ready. Open Commerce Setup to define the storefront design, scrolling, checkout, fulfillment, and launch requirements.'
        end,
        false,
        true
      );
    end if;
  exception when others then
    null;
  end;

  begin
    if not exists (
      select 1 from public.activity_logs
      where client_id = client_row.id
        and action = 'commerce_onboarding_provisioned'
    ) then
      insert into public.activity_logs (client_id, actor_type, action, details)
      values (
        client_row.id,
        'system',
        'commerce_onboarding_provisioned',
        jsonb_build_object(
          'intake_id', intake_row.id,
          'existing_site_detected', detected,
          'detected_site_url', detected_url,
          'detected_site_source', detected_source
        )
      );
    end if;
  exception when others then
    null;
  end;

  return jsonb_build_object(
    'provisioned', true,
    'intake_id', intake_row.id,
    'existing_site_detected', detected,
    'detected_site_url', detected_url,
    'detected_site_source', detected_source
  );
end;
$function$;

-- How many products and pictures a store may add: the level of the Store product, or the main plan for a client without that row.
create or replace function public.get_commerce_usage_limits(target_client_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  tier_key_value text := 'starter';
  product_limit_value integer;
  image_limit_value integer;
  image_bytes_value bigint;
  override_row public.commerce_usage_limit_overrides%rowtype;
begin
  select coalesce(tier.tier_key, 'starter')
  into tier_key_value
  from public.clients client
  left join public.product_family_tiers tier on tier.id = client.product_tier_id
  where client.id = target_client_id;
  -- NEW: a store that was added on top has its own level.
  tier_key_value := coalesce((select cp.tier_key from public.client_products cp where cp.client_id = target_client_id and cp.product_family_slug = 'commerce' and cp.status <> 'cancelled'), tier_key_value, 'starter');

  product_limit_value := case tier_key_value
    when 'growth' then 75
    when 'intelligence' then 150
    when 'enterprise' then 500
    else 20
  end;

  image_limit_value := case tier_key_value
    when 'growth' then 300
    when 'intelligence' then 600
    when 'enterprise' then 2000
    else 100
  end;

  image_bytes_value := 8388608;

  select * into override_row
  from public.commerce_usage_limit_overrides
  where client_id = target_client_id;

  return jsonb_build_object(
    'tier_key', tier_key_value,
    'monthly_product_limit', coalesce(override_row.monthly_product_limit, product_limit_value),
    'monthly_image_limit', coalesce(override_row.monthly_image_limit, image_limit_value),
    'max_image_bytes', coalesce(override_row.max_image_bytes, image_bytes_value),
    'has_override', override_row.client_id is not null
  );
end;
$function$;

-- 2. The store is open only while the client has the product.
alter table public.commerce_storefronts add column if not exists closed_with_part boolean not null default false;
comment on column public.commerce_storefronts.closed_with_part is 'True when the store was open and closed because the Store product was paused or cancelled. Switching the product back on then opens it again.';

create or replace function public.nxq_store_needs_its_part()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status = 'active' and (tg_op = 'INSERT' or old.status is distinct from 'active') then
    if not public.client_has_product(new.client_id, 'commerce') then raise exception 'A store is not part of your plan right now. Please contact us.'; end if;
    new.closed_with_part := false;
  -- The client closed or changed the store by hand while it was closed for them: their choice wins, it does not open by itself later.
  elsif tg_op = 'UPDATE' and old.closed_with_part and new.closed_with_part and new.status is distinct from old.status then
    new.closed_with_part := false;
  end if;
  return new;
end;
$$;
revoke all on function public.nxq_store_needs_its_part() from public, anon, authenticated;
drop trigger if exists commerce_storefront_needs_its_part on public.commerce_storefronts;
create trigger commerce_storefront_needs_its_part before insert or update on public.commerce_storefronts
for each row execute function public.nxq_store_needs_its_part();

create or replace function public.nxq_store_follows_its_part()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    -- When the whole client is being removed there is nothing left to close.
    if old.product_family_slug = 'commerce' then
      update public.commerce_storefronts set status = 'paused', closed_with_part = true, updated_at = now() where client_id = old.client_id and status = 'active';
    end if;
    return old;
  end if;
  if new.product_family_slug <> 'commerce' then return new; end if;
  if new.status = 'active' then
    update public.commerce_storefronts set status = 'active', updated_at = now() where client_id = new.client_id and status = 'paused' and closed_with_part;
    if tg_op = 'INSERT' or old.status <> 'active' then
      -- The setup sheet and the welcome message. A problem there must never undo what the client bought.
      begin perform public.provision_commerce_onboarding(new.client_id); exception when others then raise warning 'Store setup was not prepared for client %: %', new.client_id, sqlerrm; end;
    end if;
  else
    update public.commerce_storefronts set status = 'paused', closed_with_part = true, updated_at = now() where client_id = new.client_id and status = 'active';
  end if;
  return new;
end;
$$;
revoke all on function public.nxq_store_follows_its_part() from public, anon, authenticated;
drop trigger if exists client_products_store_follows on public.client_products;
create trigger client_products_store_follows after insert or update of status or delete on public.client_products
for each row execute function public.nxq_store_follows_its_part();

-- The store's request form ("ask for a custom order") looks at its own switch and not at whether the store is open, so it gets the same check.
create or replace function public.nxq_store_request_needs_part()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.client_has_product(new.client_id, 'commerce') then raise exception 'This store is not taking requests right now.'; end if;
  return new;
end;
$$;
revoke all on function public.nxq_store_request_needs_part() from public, anon, authenticated;
drop trigger if exists commerce_request_needs_part on public.commerce_customer_requests;
create trigger commerce_request_needs_part before insert on public.commerce_customer_requests
for each row execute function public.nxq_store_request_needs_part();

-- Stores that exist today: an open store whose client never got the product row keeps running (same rule as migration 312 for booking);
-- an open store whose product is already paused or cancelled closes now.
insert into public.client_products (client_id, product_family_slug, tier_key, status, source, note)
select distinct s.client_id, 'commerce', 'starter', 'active', 'owner', 'Kept on when the store check arrived: this client already had an open store.'
from public.commerce_storefronts s where s.status = 'active' and s.client_id is not null
on conflict (client_id, product_family_slug) do nothing;
update public.commerce_storefronts s set status = 'paused', closed_with_part = true, updated_at = now()
where s.status = 'active' and not public.client_has_product(s.client_id, 'commerce');

-- 3. The owner adds a part. New: adding a website makes it the main plan, because the website builder, its reports and its limits all work from the main plan.
create or replace function public.owner_set_client_product(target_client_id uuid, family_slug text, tier_value text, status_value text, note_value text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  row_value public.client_products%rowtype;
  client_row public.clients%rowtype;
  main_slug text;
  family_id uuid;
  tier_id uuid;
  project_row public.projects%rowtype;
  repo_name text;
  clean_note text := nullif(btrim(coalesce(note_value, '')), '');
  website_is_main boolean := false;
begin
  if not public.is_nxq_owner() then raise exception 'Owner access required.'; end if;
  select * into client_row from public.clients where id = target_client_id for update;
  if client_row.id is null then raise exception 'Client not found.'; end if;
  if not exists (select 1 from public.product_families where slug = family_slug) then raise exception 'Unknown product.'; end if;
  if tier_value not in ('starter', 'growth', 'intelligence', 'enterprise') then raise exception 'Unknown tier.'; end if;
  if status_value not in ('active', 'paused', 'cancelled') then raise exception 'Status must be active, paused or cancelled.'; end if;
  if note_value is not null and (length(note_value) > 300 or note_value ~ '[<>]') then raise exception 'Keep the note under 300 characters, without < or >.'; end if;

  select slug into main_slug from public.product_families where id = client_row.product_family_id;
  if family_slug = 'business' and status_value = 'active' and main_slug is not null and main_slug <> 'business' then
    select pf.id, pft.id into family_id, tier_id
    from public.product_families pf join public.product_family_tiers pft on pft.product_family_id = pf.id and pft.tier_key = tier_value and pft.is_active = true
    where pf.slug = 'business' and pf.is_active = true;
    if tier_id is null then raise exception 'Unknown tier.'; end if;
    -- An approved client is past the website form, so without an accepted one there is nothing to build from. Say so instead of leaving them waiting.
    if client_row.status::text in ('approved', 'active', 'overdue') and not exists (
      select 1 from public.owner_approval_requests a where a.client_id = target_client_id and a.request_type = 'website_setup_review' and a.status::text = 'accepted'
    ) then raise exception 'This client has no approved website form yet, so a website cannot be started for them.'; end if;
    select * into project_row from public.projects where client_id = target_client_id order by created_at desc limit 1;
    select github_repo into repo_name from public.project_deployment_configs where project_id = project_row.id;
    if repo_name like '%-storefront' then raise exception 'This client''s project was made for a store only. It needs a new website project first.'; end if;

    -- What was the main plan becomes an added part, so the change below does not end it.
    update public.client_products set source = 'owner', updated_at = now() where client_id = target_client_id and product_family_slug = main_slug and source = 'plan';
    update public.clients set product_family_id = family_id, product_tier_id = tier_id, updated_at = now() where id = target_client_id;
    if project_row.id is not null then update public.projects set product_family_id = family_id, product_tier_id = tier_id, updated_at = now() where id = project_row.id; end if;
    insert into public.client_products (client_id, product_family_slug, tier_key, status, source, note)
    values (target_client_id, 'business', tier_value, 'active', 'plan', clean_note)
    on conflict (client_id, product_family_slug) do update set tier_key = excluded.tier_key, status = 'active', source = 'plan', note = excluded.note, updated_at = now()
    returning * into row_value;
    insert into public.activity_logs (client_id, actor_type, action, details)
    values (target_client_id, 'owner', 'website_added_to_client', jsonb_build_object('was_main', main_slug, 'tier', tier_value, 'price_changed', false));
    -- Starts the website plan when the client is approved; it answers "not approved" by itself for everyone else.
    perform public.evaluate_client_onboarding(target_client_id);
    website_is_main := true;
  else
    insert into public.client_products (client_id, product_family_slug, tier_key, status, source, note)
    values (target_client_id, family_slug, tier_value, status_value, 'owner', clean_note)
    on conflict (client_id, product_family_slug) do update
      set tier_key = excluded.tier_key, status = excluded.status, source = 'owner', note = excluded.note, updated_at = now()
    returning * into row_value;
  end if;
  return jsonb_build_object('client_id', row_value.client_id, 'product', row_value.product_family_slug, 'tier', row_value.tier_key, 'status', row_value.status, 'source', row_value.source, 'website_is_main', website_is_main);
end;
$$;
revoke all on function public.owner_set_client_product(uuid, text, text, text, text) from public, anon;
grant execute on function public.owner_set_client_product(uuid, text, text, text, text) to authenticated;

-- 4. The two feature checks. Same text as before except the line marked NEW.
create or replace function public.client_feature_access(target_client_id uuid, target_feature_key text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare client_row record; entitlement public.nxq_tier_entitlements%rowtype; billing_ok boolean;
begin
  if auth.role()<>'service_role' and not public.is_nxq_owner() then raise exception 'Owner or service-role access required.'; end if;
  select c.id,c.status::text client_status,c.billing_status::text billing_status,c.pipeline_stopped_at,coalesce(c.qa_only,false) qa_only,
    pf.slug family_slug,pft.tier_key into client_row
  from public.clients c join public.product_families pf on pf.id=c.product_family_id and pf.is_active=true
  join public.product_family_tiers pft on pft.id=c.product_tier_id and pft.product_family_id=pf.id and pft.is_active=true
  where c.id=target_client_id;
  if client_row.id is null then return jsonb_build_object('allowed',false,'reason','client_family_or_tier_missing'); end if;
  entitlement:=public.nxq_client_part_entitlement(target_client_id,target_feature_key); -- NEW: the main plan, or an added part
  billing_ok:=client_row.billing_status in ('active','past_due') or client_row.qa_only;
  return jsonb_build_object('allowed',coalesce(entitlement.enabled,false)
      and client_row.client_status in ('approved','active','overdue')
      and billing_ok and client_row.pipeline_stopped_at is null,
    'reason',case when client_row.pipeline_stopped_at is not null then 'pipeline_stopped'
      when client_row.client_status not in ('approved','active','overdue') then 'client_not_active'
      when not billing_ok then 'billing_not_active'
      when entitlement.id is null then 'feature_not_entitled' when not entitlement.enabled then 'tier_not_entitled' else 'allowed' end,
    'product_family_slug',client_row.family_slug,'tier_key',client_row.tier_key,
    'feature_key',target_feature_key,'limits',coalesce(entitlement.limits,'{}'::jsonb));
end; $function$;

create or replace function public.nxq_authorize_paid_capability(target_client_id uuid, target_feature_key text, target_resources jsonb, target_estimated_provider_cost_cents integer, target_idempotency_key text, target_metadata jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare c record; entitlement public.nxq_tier_entitlements%rowtype; item record; result jsonb;
begin
  if auth.role()<>'service_role' then raise exception 'Service-role access required.'; end if;
  if target_client_id is null or length(coalesce(target_idempotency_key,''))<8
     or jsonb_typeof(coalesce(target_resources,'{}'::jsonb))<>'object' then raise exception 'Invalid paid capability request.'; end if;
  select cl.id,cl.status::text client_status,cl.billing_status::text billing_status,cl.pipeline_stopped_at,
    coalesce(cl.qa_only,false) qa_only,pf.slug family_slug,pft.tier_key
  into c from public.clients cl
  join public.product_families pf on pf.id=cl.product_family_id and pf.is_active=true
  join public.product_family_tiers pft on pft.id=cl.product_tier_id and pft.product_family_id=pf.id and pft.is_active=true
  where cl.id=target_client_id for update of cl;
  if c.id is null then raise exception 'Paid capability denied: exact active family and tier are required.'; end if;
  if c.pipeline_stopped_at is not null or c.client_status not in ('approved','active','overdue') then raise exception 'Paid capability denied by client lifecycle.'; end if;
  if target_feature_key is not null then
    entitlement:=public.nxq_client_part_entitlement(target_client_id,target_feature_key); -- NEW: the main plan, or an added part
    if entitlement.id is null or not entitlement.enabled then raise exception 'Paid capability denied by subscription tier.'; end if;
  end if;
  if c.qa_only then
    return public.nxq_reserve_platform_usage('qa:'||coalesce(target_feature_key,'metered'),target_estimated_provider_cost_cents,
      'qa:'||target_idempotency_key,coalesce(target_metadata,'{}'::jsonb)||jsonb_build_object('qa_only',true));
  end if;
  if c.billing_status not in ('active','past_due') then raise exception 'Paid capability denied by billing state.'; end if;
  for item in select key,value from jsonb_each_text(coalesce(target_resources,'{}'::jsonb)) loop
    if item.value::bigint<=0 then raise exception 'Resource units must be positive.'; end if;
    result:=public.nxq_reserve_client_resource(target_client_id,item.key,item.value::bigint,
      target_idempotency_key||':'||item.key,coalesce(target_metadata,'{}'::jsonb));
    if not coalesce((result->>'allowed')::boolean,false) then raise exception 'Paid capability denied by % resource limit.',item.key; end if;
  end loop;
  result:=public.nxq_reserve_economic_usage(target_client_id,target_estimated_provider_cost_cents,
    target_idempotency_key,'provider_cost_cents',coalesce(target_metadata,'{}'::jsonb)||jsonb_build_object('resource_key','provider_cost_cents'));
  if not coalesce((result->>'allowed')::boolean,false) then raise exception 'Paid capability denied: usage credit is required.'; end if;
  return jsonb_build_object('ok',true,'allowed',true,'feature_key',target_feature_key,'family',c.family_slug,'tier',c.tier_key);
end; $function$;

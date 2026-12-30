-- 337 (promoted from draft 68, owner yes; NOT applied until the guarded staging run). Needs draft 55 (nxq_account_notice) first. No function deploy is needed for the change itself; the two emails need dispatch-notifications deployed.
-- Until now an approved plan change only moved the price and the feature switches. The website kept its old plan (its page count, service pages and visitor numbers are read
-- from projects.build_plan when it is built), and nobody told the client what was decided.
-- When the owner approves or declines, the same save now also:
--   1. writes the new plan into the website's build plan and queues ONE update of a website that was already built (the normal lane picks it up, with every existing gate);
--   2. tells the client, in the portal and by email.
-- resolve_client_plan_change itself is not touched, so prices, checks and the page that calls it stay the same.
do $$ begin
  if to_regprocedure('public.nxq_account_notice(uuid,text,text,text,text,interval)') is null then raise exception 'Apply draft 55 (client basics) first.'; end if;
end $$;

-- A website's build plan with another plan written into it. The Starter plan was planned with its own short page list, so a bigger plan gets every page that exists;
-- the builder still cuts the list to what the plan includes.
create or replace function public.nxq_build_plan_for_tier(plan jsonb, new_tier text)
returns jsonb
language sql
immutable
set search_path = public
as $$
  select case when new_tier <> 'starter' and plan->>'website_template' = 'business-v2' and jsonb_typeof(plan->'information_architecture') = 'object'
    then jsonb_set(plan, '{information_architecture,pages}', '["Home", "Services", "About", "Contact"]'::jsonb, true) else plan end || jsonb_build_object('product_tier_key', new_tier)
$$;
revoke all on function public.nxq_build_plan_for_tier(jsonb, text) from public, anon, authenticated, service_role;

create or replace function public.nxq_plan_change_reaches_website(change_row public.client_plan_change_requests)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  family_slug text; new_tier text; new_name text; project_row record; plan jsonb; version_number integer; queued_id uuid;
begin
  select f.slug, t.tier_key, t.name into family_slug, new_tier, new_name
    from public.product_family_tiers t join public.product_families f on f.id = t.product_family_id where t.id = change_row.requested_product_tier_id;
  -- Only a change inside the website product changes a website. Another product has its own setup.
  if family_slug is distinct from 'business' or change_row.current_product_family_id is distinct from change_row.requested_product_family_id then return null; end if;

  for project_row in
    select p.id, p.client_id, p.build_plan from public.projects p
     where p.client_id = change_row.client_id and jsonb_typeof(p.build_plan) = 'object' and p.build_plan <> '{}'::jsonb
       and coalesce(p.build_plan->>'product_family_slug', 'business') = 'business' and p.build_plan->>'product_tier_key' is distinct from new_tier
     order by p.created_at for update
  loop
    -- The same lock as the function that starts builds, so a build never starts from half a change.
    perform pg_advisory_xact_lock(hashtextextended(project_row.id::text, 0));
    version_number := case when coalesce(project_row.build_plan->>'version', '') ~ '^[0-9]{1,8}$' then greatest((project_row.build_plan->>'version')::integer, 1) + 1 else 2 end;
    plan := public.nxq_build_plan_for_tier(project_row.build_plan, new_tier) || jsonb_build_object('version', version_number, 'last_change_request_at', now()::text);
    update public.projects set build_plan = plan, updated_at = now() where id = project_row.id;

    -- A website that was never built takes the new plan from its first build. One that exists gets one update, asked for in the same way as an approved redesign.
    if exists (select 1 from public.website_automation_runs r where r.project_id = project_row.id)
       and exists (select 1 from public.clients c where c.id = project_row.client_id and c.status::text in ('approved', 'active') and c.pipeline_stopped_at is null and not c.qa_only) then
      insert into public.website_change_requests(client_id, project_id, request_type, title, description, status, requested_payload, automation_plan)
      values (project_row.client_id, project_row.id, 'other', 'Update my website to the ' || new_name || ' plan',
        'Made by the system when the plan change was approved: the website is updated to what the new plan includes.', 'queued', '{}'::jsonb,
        jsonb_build_object('route', 'plan_change', 'atomic_change_applied', true, 'owner_approved_rebuild', true, 'plan_change_request_id', change_row.id, 'build_plan_version', version_number))
      returning id into queued_id;
    end if;
  end loop;
  return queued_id;
end;
$$;
revoke all on function public.nxq_plan_change_reaches_website(public.client_plan_change_requests) from public, anon, authenticated, service_role;

create or replace function public.nxq_after_plan_change_decision()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare plan_name text; price_text text; website_update uuid;
begin
  if new.status = 'completed' then
    website_update := public.nxq_plan_change_reaches_website(new); -- on purpose not caught: a plan change that cannot reach the website must fail as a whole, not half
  elsif new.status <> 'denied' then
    return null;
  end if;
  begin
    select f.name || ' ' || t.name into plan_name from public.product_family_tiers t join public.product_families f on f.id = t.product_family_id where t.id = new.requested_product_tier_id;
    if new.status = 'completed' then
      price_text := case when coalesce(new.requested_monthly_price, 0) > 0 then ' It is ' || public.nxq_money_text(new.requested_monthly_price, 'USD') || ' a month, plus sales tax where it applies.' else '' end;
      perform public.nxq_account_notice(new.client_id, 'client', 'account_plan_changed', 'Your plan was changed',
        'You are on the ' || plan_name || ' plan now.' || price_text
        || case when coalesce(new.one_time_change_fee, 0) > 0 then ' There is also a one-time amount of ' || public.nxq_money_text(new.one_time_change_fee, 'USD') || ' for this change.' else '' end
        || case when website_update is not null then ' Your website is being updated to what the new plan includes.' else '' end, interval '1 minute');
    else
      perform public.nxq_account_notice(new.client_id, 'client', 'account_plan_change_declined', 'About the plan you asked for',
        'We could not make the change to the ' || plan_name || ' plan. Your plan stays the same. The reason is under Settings in your portal.', interval '1 minute');
    end if;
  exception when others then null; -- a notice can never stop a decision
  end;
  return null;
end;
$$;
revoke all on function public.nxq_after_plan_change_decision() from public, anon, authenticated, service_role;
drop trigger if exists nxq_after_plan_change_decision on public.client_plan_change_requests;
create trigger nxq_after_plan_change_decision after update of status on public.client_plan_change_requests
  for each row when (old.status = 'pending_owner_review' and new.status in ('completed', 'denied')) execute function public.nxq_after_plan_change_decision();

-- A website whose client changed plans before this update still has its old plan inside. Write the right plan in; the website itself follows at its next update.
update public.projects p set build_plan = public.nxq_build_plan_for_tier(p.build_plan, t.tier_key), updated_at = now()
  from public.clients c join public.product_family_tiers t on t.id = c.product_tier_id join public.product_families f on f.id = t.product_family_id
 where c.id = p.client_id and f.slug = 'business' and jsonb_typeof(p.build_plan) = 'object' and p.build_plan ? 'product_tier_key'
   and coalesce(p.build_plan->>'product_family_slug', 'business') = 'business' and p.build_plan->>'product_tier_key' is distinct from t.tier_key;

-- 332 (company name in one place, now Terium): promoted from draft 38 on 2026-12-24 (owner said yes in chat). NOT applied until the guarded staging run.
-- Customer-facing database messages read the company name from ONE place (owner chose Option A, 2026-12-21).
--
-- Why: about 30 database functions wrote the brand straight into their messages (portal notices, notification e-mail subjects,
-- billing notes, the launch journey), mostly with the OLDER word "NXQ". The code rename (scripts/rename-brand.mjs) cannot reach
-- applied migrations, so a company rename would have needed a big rewrite of every one of these functions.
-- After this migration: those messages call public.brand_company_name() / public.brand_product_name(). A rename is then one tiny
-- migration that redefines those two functions (scripts/rename-brand.mjs prints it), plus the stored display names.
--
-- What changes for customers right now: the company is renamed to Terium (owner decision 2026-12-23). Every "NXQ"/"NXQX" in those
-- messages becomes "Terium", "NXQX-Web" becomes "Terium Web", and the stored display names (product families, products, outreach
-- sender) are renamed at the end of this file. The code side was renamed with scripts/rename-brand.mjs the same day.
-- Bodies are the current definitions (pg_get_functiondef from a database built from every migration; matched staging line for
-- line apart from Windows line endings) with ONLY the brand word changed, plus:
--   * RAISE messages take the name as a % argument (RAISE needs a literal format string);
--   * two look-ups that find an earlier message now match any brand word ("like 'Your % Commerce plan is approved.%'",
--     "like 'Your project is approved. % has started ...'"), so old messages are still found after a rename;
--   * grants are untouched (CREATE OR REPLACE keeps them).
-- Left alone on purpose: saved markers ("NXQ WEB WEBSITE SETUP REPORT", "NXQ DOMAIN CONNECTION REVIEW", ...), the platform order
-- number prefix 'NXQ-', the owner launch phrase, internal vault/route descriptions, QA fixtures, owner-only error messages, and
-- messages already stored in rows (history).

create or replace function public.brand_company_name()
returns text
language sql
stable
set search_path = ''
as $brand$ select 'Terium'::text $brand$;

create or replace function public.brand_product_name()
returns text
language sql
stable
set search_path = ''
as $brand$ select 'Terium Web'::text $brand$;

comment on function public.brand_company_name() is 'Customer-facing company name used inside database messages. Renamed by one tiny migration (scripts/rename-brand.mjs prints it).';
comment on function public.brand_product_name() is 'Customer-facing product name used inside database messages. Renamed together with brand_company_name().';

-- Stored display names follow the rename (NXQX -> Terium). Prefix swap only; slugs, ids and table names do not change.
update public.product_families set name = 'Terium-' || substr(name, 6) where left(name, 5) = 'NXQX-';
update public.nxq_products set product_name = case when product_name = 'NXQX-Web' then 'Terium Web' else 'Terium-' || substr(product_name, 6) end where product_name = 'NXQX-Web' or left(product_name, 5) = 'NXQX-';
update public.nxq_sales_outreach_settings set sender_display_name = replace(sender_display_name, 'NXQX-Web', 'Terium Web'), sender_business_name = replace(sender_business_name, 'NXQX-Web', 'Terium Web'), updated_at = now() where singleton = true;

-- New referral codes start with the first three letters of the company name (Terium -> TER...) instead of NXQ. Existing codes keep
-- working unchanged (claims match the stored code exactly). Body is migration 229's with only that line changed; grants are kept.
create or replace function public.nxq_ensure_referral_profile(target_client_id uuid default null)
returns jsonb language plpgsql security definer set search_path=public as $$
declare c uuid; p public.nxq_referral_profiles%rowtype; candidate text;
begin
  c:=coalesce(target_client_id,public.current_client_id());
  if c is null then raise exception 'Client workspace not found.'; end if;
  if target_client_id is not null and target_client_id<>public.current_client_id() and not public.is_nxq_owner() and auth.role()<>'service_role' then raise exception 'Access denied.'; end if;
  select * into p from public.nxq_referral_profiles where client_id=c;
  if not found then
    candidate:=coalesce(nullif(upper(left(regexp_replace(public.brand_company_name(),'[^A-Za-z]','','g'),3)),''),'REF')||upper(substr(replace(gen_random_uuid()::text,'-',''),1,9));
    insert into public.nxq_referral_profiles(client_id,referral_code) values(c,candidate) returning * into p;
  end if;
  return jsonb_build_object('client_id',p.client_id,'referral_code',p.referral_code,'status',p.status);
end; $$;

-- Only server code needs them (the functions below run as their owner). Not callable through the public API.
revoke all on function public.brand_company_name() from public, anon, authenticated;
revoke all on function public.brand_product_name() from public, anon, authenticated;
grant execute on function public.brand_company_name() to service_role;
grant execute on function public.brand_product_name() to service_role;

-- complete_client_file_security_scan
CREATE OR REPLACE FUNCTION public.complete_client_file_security_scan(target_scan_id uuid, target_status text, target_provider_key text, target_provider_reference text DEFAULT NULL::text, target_content_sha256 text DEFAULT NULL::text, target_findings jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  scan_row public.client_file_security_scans%rowtype;
  next_quarantine text;
begin
  if auth.role() <> 'service_role' then raise exception 'Service-role access required.'; end if;
  if target_status not in ('clean','suspicious','infected') then raise exception 'Unsupported scan result.'; end if;

  next_quarantine := case when target_status = 'clean' then 'released' else 'quarantined' end;

  update public.client_file_security_scans
  set status = target_status,
      quarantine_status = next_quarantine,
      provider_key = nullif(btrim(target_provider_key), ''),
      provider_reference = nullif(btrim(target_provider_reference), ''),
      content_sha256 = nullif(lower(btrim(target_content_sha256)), ''),
      findings = coalesce(target_findings, '{}'::jsonb),
      scanned_at = now(),
      released_at = case when target_status = 'clean' then now() else null end,
      last_error = null,
      updated_at = now()
  where id = target_scan_id and status = 'scanning'
  returning * into scan_row;

  if scan_row.id is null then raise exception 'Security scan is not in a completable state.'; end if;

  if target_status in ('suspicious','infected') then
    insert into public.automation_escalations (
      client_id,
      escalation_type,
      severity,
      title,
      summary,
      details
    ) values (
      scan_row.client_id,
      'client_file_security_alert',
      case when target_status = 'infected' then 'critical' else 'high' end,
      'Uploaded client file was quarantined',
      public.brand_company_name()||' file security did not release an uploaded file.',
      jsonb_build_object(
        'client_file_id', scan_row.client_file_id,
        'scan_id', scan_row.id,
        'scan_status', target_status,
        'provider_key', target_provider_key
      )
    );
  end if;

  insert into public.notification_deliveries(
    client_id,channel,recipient_kind,template_key,subject,body,priority,metadata
  ) values (
    scan_row.client_id,
    'in_app','client',
    case when target_status = 'clean' then 'client_file_released' else 'client_file_quarantined' end,
    case when target_status = 'clean' then 'Your uploaded file is ready' else 'Your uploaded file needs attention' end,
    case when target_status = 'clean'
      then 'Your uploaded file passed security scanning and is now available.'
      else 'Your uploaded file could not be released after security scanning and remains restricted. '||public.brand_company_name()||' has been notified.'
    end,
    case when target_status = 'clean' then 'normal' else 'high' end,
    jsonb_build_object('client_file_id', scan_row.client_file_id, 'scan_id', scan_row.id, 'status', target_status)
  );

  insert into public.automation_audit_log (client_id, event_type, actor_type, details)
  values (
    scan_row.client_id,
    'client_file_security_scan_completed',
    'provider',
    jsonb_build_object(
      'client_file_id', scan_row.client_file_id,
      'scan_id', scan_row.id,
      'status', target_status,
      'quarantine_status', next_quarantine
    )
  );

  return to_jsonb(scan_row);
end;
$function$;

-- current_client_cancel_location_addon
CREATE OR REPLACE FUNCTION public.current_client_cancel_location_addon()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  client_row public.clients%rowtype;
  addon_row public.client_location_addons%rowtype;
  new_units integer;
  new_cap integer;
  active_count integer;
  billing_live boolean;
  base_price_cents bigint;
begin
  if auth.role() <> 'authenticated' or auth.uid() is null then
    raise exception 'Authenticated client access required.';
  end if;
  select * into client_row from public.clients where auth_user_id = auth.uid() for update;
  if not found then raise exception 'Client account was not found.'; end if;

  perform pg_advisory_xact_lock(hashtextextended('client-location-capacity:' || client_row.id::text, 0));

  select * into addon_row from public.client_location_addons where client_id = client_row.id for update;
  if not found or addon_row.enabled_units <= 0 then
    raise exception 'There is no active location add-on to cancel.';
  end if;

  new_units := addon_row.enabled_units - 1;
  new_cap := 1 + new_units;

  select count(*) into active_count from public.client_locations
  where client_id = client_row.id and status <> 'closed';

  if active_count > new_cap then
    raise exception 'You have % active locations but this plan would only allow %. Close a location first, then cancel this add-on. % never closes a location automatically.', active_count, new_cap, public.brand_company_name();
  end if;

  update public.client_location_addons
  set enabled_units = new_units, updated_at = now()
  where client_id = client_row.id;

  select coalesce((config->>'online_billing_enabled')::boolean, false) into billing_live
  from public.nxq_provider_connections
  where provider_key = 'stripe' and scope_type = 'global' and scope_id is null;

  insert into public.client_location_addon_events (client_id, event_type, unit_price_cents, resulting_enabled_units, billing_live_at_event)
  values (client_row.id, 'cancelled', 1000, new_units, coalesce(billing_live, false));

  base_price_cents := round(coalesce(client_row.monthly_price, 0) * 100);

  return jsonb_build_object(
    'ok', true,
    'enabled_units', new_units,
    'unit_price_cents', 1000,
    'base_price_cents', base_price_cents,
    'addon_amount_cents', new_units * 1000,
    'internal_total_cents', base_price_cents + new_units * 1000,
    'message', 'Location add-on cancelled immediately. Billing is currently off, so no refund is applicable.'
  );
end;
$function$;

-- current_client_close_location
CREATE OR REPLACE FUNCTION public.current_client_close_location(target_location_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  client_row public.clients%rowtype;
  location_row public.client_locations%rowtype;
  other_active_count integer;
begin
  if auth.role() <> 'authenticated' or auth.uid() is null then
    raise exception 'Authenticated client access required.';
  end if;
  select * into client_row from public.clients where auth_user_id = auth.uid() for update;
  if not found then raise exception 'Client account was not found.'; end if;

  select * into location_row from public.client_locations
  where id = target_location_id and client_id = client_row.id
  for update;
  if not found then raise exception 'Location not found.'; end if;
  if location_row.status = 'closed' then
    raise exception 'This location is already closed.';
  end if;

  if location_row.is_primary then
    select count(*) into other_active_count from public.client_locations
    where client_id = client_row.id and status <> 'closed' and id <> location_row.id;
    if other_active_count > 0 then
      raise exception 'Choose a non-primary location to close, or contact % to change your primary location first.', public.brand_company_name();
    end if;
  end if;

  update public.client_locations
  set status = 'closed', updated_at = now()
  where id = location_row.id;

  insert into public.automation_audit_log(client_id, event_type, actor_type, details)
  values (client_row.id, 'client_location_closed', 'client',
    jsonb_build_object('location_id', location_row.id, 'location_code', location_row.location_code));

  return jsonb_build_object('ok', true, 'location_id', location_row.id, 'status', 'closed');
end;
$function$;

-- current_client_enable_location_addon
CREATE OR REPLACE FUNCTION public.current_client_enable_location_addon()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  client_row public.clients%rowtype;
  tier_key_value text;
  addon_row public.client_location_addons%rowtype;
  new_units integer;
  billing_live boolean;
  base_price_cents bigint;
begin
  if auth.role() <> 'authenticated' or auth.uid() is null then
    raise exception 'Authenticated client access required.';
  end if;
  select * into client_row from public.clients where auth_user_id = auth.uid() for update;
  if not found then raise exception 'Client account was not found.'; end if;
  if client_row.qa_only or client_row.pipeline_stopped_at is not null
     or client_row.status::text not in ('approved','active') then
    raise exception 'Client lifecycle does not allow location add-on changes.';
  end if;

  select tier_key into tier_key_value from public.product_family_tiers
  where id = client_row.product_tier_id and product_family_id = client_row.product_family_id;
  if tier_key_value is null then raise exception 'An active Business tier is required.'; end if;
  if tier_key_value not in ('growth', 'intelligence') then
    raise exception 'Location add-ons are available on Growth and Intelligence plans. Starter includes one location; Enterprise already includes multi-location.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('client-location-capacity:' || client_row.id::text, 0));

  insert into public.client_location_addons (client_id, enabled_units)
  values (client_row.id, 0)
  on conflict (client_id) do nothing;

  select * into addon_row from public.client_location_addons where client_id = client_row.id for update;

  if 1 + addon_row.enabled_units >= 10 then
    raise exception 'Maximum self-serve locations reached (10 total). Contact % about Enterprise for more.', public.brand_company_name();
  end if;

  new_units := addon_row.enabled_units + 1;
  update public.client_location_addons
  set enabled_units = new_units, updated_at = now()
  where client_id = client_row.id;

  select coalesce((config->>'online_billing_enabled')::boolean, false) into billing_live
  from public.nxq_provider_connections
  where provider_key = 'stripe' and scope_type = 'global' and scope_id is null;

  insert into public.client_location_addon_events (client_id, event_type, unit_price_cents, resulting_enabled_units, billing_live_at_event)
  values (client_row.id, 'enabled', 1000, new_units, coalesce(billing_live, false));

  base_price_cents := round(coalesce(client_row.monthly_price, 0) * 100);

  return jsonb_build_object(
    'ok', true,
    'enabled_units', new_units,
    'unit_price_cents', 1000,
    'base_price_cents', base_price_cents,
    'addon_amount_cents', new_units * 1000,
    'internal_total_cents', base_price_cents + new_units * 1000,
    'message', 'Location add-on enabled. No charge has been made -- this will add $10/month to your bill only once '||public.brand_company_name()||' turns on live billing.'
  );
end;
$function$;

-- current_client_launch_journey
CREATE OR REPLACE FUNCTION public.current_client_launch_journey()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  client_row public.clients%rowtype;
  project_row public.projects%rowtype;
  approval_row public.owner_approval_requests%rowtype;
  onboarding_row public.client_onboarding_state%rowtype;
  run_row public.website_automation_runs%rowtype;
  deployment_row public.project_deployment_configs%rowtype;
  maintenance_row public.website_maintenance_plans%rowtype;
  domain_row public.client_domains%rowtype;
  intake_exists boolean := false;
  accepted boolean := false;
  denied boolean := false;
  build_plan_ready boolean := false;
  build_ready boolean := false;
  preview_ready boolean := false;
  live_ready boolean := false;
  care_ready boolean := false;
  clean_file_count integer := 0;
  restricted_file_count integer := 0;
  completed_count integer := 0;
  progress_value integer := 0;
  attention_required boolean := false;
  stage_key text := 'setup';
  stage_title text := 'Complete website setup';
  stage_detail text := 'Tell '||public.brand_company_name()||' what your business needs so the project can be reviewed.';
  action_owner text := 'client';
  action_title text := 'Complete website setup';
  action_detail text := 'Finish the setup sheet with your services, goals, contact details, and style direction.';
  action_href text := '/client';
  milestones jsonb;
  requirements jsonb;
begin
  select * into client_row
  from public.clients
  where auth_user_id = auth.uid()
  order by created_at desc
  limit 1;

  if not found then
    raise exception 'Client account not found.';
  end if;

  select (
    exists(select 1 from public.client_intakes i where i.client_id = client_row.id)
    or coalesce(client_row.notes, '') like '%NXQ WEB WEBSITE SETUP REPORT%'
  ) into intake_exists;

  select * into project_row
  from public.projects
  where client_id = client_row.id
  order by created_at desc
  limit 1;

  select * into approval_row
  from public.owner_approval_requests
  where client_id = client_row.id and request_type = 'website_setup_review'
  order by created_at desc
  limit 1;

  select * into onboarding_row
  from public.client_onboarding_state
  where client_id = client_row.id;

  if project_row.id is not null then
    select * into run_row
    from public.website_automation_runs
    where client_id = client_row.id and project_id = project_row.id
    order by created_at desc
    limit 1;

    select * into deployment_row
    from public.project_deployment_configs
    where client_id = client_row.id and project_id = project_row.id
    limit 1;

    select * into maintenance_row
    from public.website_maintenance_plans
    where client_id = client_row.id and project_id = project_row.id
    limit 1;
  end if;

  select * into domain_row
  from public.client_domains
  where client_id = client_row.id
  order by requested_at desc
  limit 1;

  select
    count(*) filter (where s.status = 'clean' and s.quarantine_status = 'released'),
    count(*) filter (where s.status in ('queued','scanning','failed') or s.quarantine_status in ('restricted','quarantined'))
  into clean_file_count, restricted_file_count
  from public.client_file_security_scans s
  where s.client_id = client_row.id;

  accepted := approval_row.status::text = 'accepted' or client_row.status::text in ('approved','active','overdue','frozen');
  denied := approval_row.status::text = 'denied' or client_row.status::text = 'denied';
  build_plan_ready := project_row.id is not null and coalesce(project_row.build_plan, '{}'::jsonb) <> '{}'::jsonb;
  build_ready := run_row.status in ('preview_ready','client_review','revision_required','production_audit','ready_for_owner','published');
  preview_ready := run_row.status in ('preview_ready','client_review','revision_required','production_audit','ready_for_owner','published');
  live_ready := deployment_row.last_deployment_status = 'published' or run_row.status = 'published' or project_row.website_status in ('live','maintenance');
  care_ready := live_ready and maintenance_row.status = 'active';

  completed_count :=
    (case when intake_exists then 1 else 0 end) +
    (case when accepted then 1 else 0 end) +
    (case when build_plan_ready then 1 else 0 end) +
    (case when build_ready then 1 else 0 end) +
    (case when live_ready then 1 else 0 end) +
    (case when care_ready then 1 else 0 end);
  progress_value := case when denied then 0 else round((completed_count::numeric / 6) * 100)::integer end;

  if denied then
    stage_key := 'stopped';
    stage_title := 'Website setup was not approved';
    stage_detail := coalesce(client_row.pipeline_stop_reason, 'The project is stopped and no new infrastructure will be created.');
    action_owner := 'client';
    action_title := 'Contact '||public.brand_product_name()||' with questions';
    action_detail := 'The setup is stopped. Contact support if you believe the decision needs another look.';
    action_href := 'mailto:NXQweb@protonmail.com';
  elsif client_row.billing_status::text in ('past_due','freeze_review','frozen') then
    attention_required := true;
    stage_key := case when live_ready then 'care' else 'paused' end;
    stage_title := case when client_row.billing_status::text = 'frozen' then 'Website service is paused' else 'Billing needs attention' end;
    stage_detail := 'Review the billing details shown in your portal. '||public.brand_company_name()||' never freezes service without an owner decision.';
    action_owner := 'client';
    action_title := 'Review billing';
    action_detail := 'Open your billing details to see the current status and next step.';
    action_href := '/client/billing';
  elsif not intake_exists then
    attention_required := true;
  elsif onboarding_row.status in ('waiting_for_intake','needs_information')
    or approval_row.status::text = 'more_info_requested' then
    attention_required := true;
    stage_key := 'setup';
    stage_title := public.brand_company_name()||' needs a little more information';
    stage_detail := coalesce(onboarding_row.next_step, 'Open the setup sheet and answer the requested question.');
    action_owner := 'client';
    action_title := 'Finish requested information';
    action_detail := coalesce(onboarding_row.next_step, 'Open the setup sheet and submit the missing details.');
    action_href := '/client';
  elsif domain_row.id is not null and (
    domain_row.automation_state = 'action_required' or domain_row.action_required_message is not null
  ) then
    attention_required := true;
    stage_key := case when live_ready then 'care' else 'launch' end;
    stage_title := 'Your domain needs one update';
    stage_detail := coalesce(domain_row.action_required_message, 'Your registrar needs a DNS change before the domain can finish connecting.');
    action_owner := 'client';
    action_title := 'Open domain instructions';
    action_detail := coalesce(domain_row.action_required_message, 'Follow the exact registrar instructions shown in Domain status.');
    action_href := '/client/domain';
  elsif care_ready then
    stage_key := 'care';
    stage_title := 'Live and protected';
    stage_detail := 'Your website is live and '||public.brand_company_name()||' maintenance is active.';
    action_owner := 'nxq';
    action_title := 'No action needed';
    action_detail := public.brand_company_name()||' is monitoring the website and will surface anything that genuinely needs you.';
    action_href := '/client/health';
  elsif live_ready then
    stage_key := 'care';
    stage_title := 'Website is live';
    stage_detail := public.brand_company_name()||' is finishing the monitoring and maintenance handoff.';
    action_owner := 'nxq';
    action_title := public.brand_company_name()||' is activating ongoing care';
    action_detail := 'No client action is required right now.';
    action_href := '/client/health';
  elsif preview_ready then
    stage_key := 'launch';
    stage_title := 'Final launch checks';
    stage_detail := 'The website build reached preview and '||public.brand_company_name()||' is completing protected launch checks.';
    action_owner := 'nxq';
    action_title := public.brand_company_name()||' is finishing launch checks';
    action_detail := 'You will see an action here only if '||public.brand_company_name()||' needs a domain update or clarification.';
    action_href := '/client/health';
  elsif run_row.id is not null then
    stage_key := 'build';
    stage_title := 'Website build in progress';
    stage_detail := coalesce(run_row.current_step, public.brand_company_name()||' is building and testing your website on a protected branch.');
    action_owner := 'nxq';
    action_title := public.brand_company_name()||' is building your website';
    action_detail := 'No action is required unless '||public.brand_company_name()||' asks for a specific detail.';
    action_href := '/client/health';
  elsif accepted and build_plan_ready then
    stage_key := 'build';
    stage_title := 'Build is being prepared';
    stage_detail := 'Your approved website plan is ready for the protected build worker.';
    action_owner := 'nxq';
    action_title := public.brand_company_name()||' is preparing the build';
    action_detail := 'No action is required right now.';
    action_href := '/client/health';
  elsif accepted then
    stage_key := 'plan';
    stage_title := 'Website plan in progress';
    stage_detail := coalesce(onboarding_row.next_step, project_row.next_step, public.brand_company_name()||' is turning your approved setup into a build plan.');
    action_owner := 'nxq';
    action_title := public.brand_company_name()||' is preparing your website plan';
    action_detail := 'No action is required unless a specific question appears here.';
    action_href := '/client/health';
  else
    stage_key := 'review';
    stage_title := 'Setup is under review';
    stage_detail := public.brand_company_name()||' has your setup and the owner decision is the next step.';
    action_owner := 'nxq';
    action_title := 'Waiting for '||public.brand_company_name()||' review';
    action_detail := 'Your information was received. You do not need to resubmit it.';
    action_href := '/client';
  end if;

  milestones := jsonb_build_array(
    jsonb_build_object('key','setup','title','Website setup','status',case when intake_exists then 'complete' else 'current' end,'detail',case when intake_exists then 'Your business details were received.' else 'Complete your business, services, goals, and style details.' end),
    jsonb_build_object('key','review','title',public.brand_company_name()||' review','status',case when denied then 'stopped' when accepted then 'complete' when intake_exists then 'current' else 'upcoming' end,'detail',case when denied then 'The project was not approved.' when accepted then 'The website setup was approved.' else public.brand_company_name()||' reviews the setup before automation begins.' end),
    jsonb_build_object('key','plan','title','Website plan','status',case when denied then 'stopped' when build_plan_ready then 'complete' when accepted then 'current' else 'upcoming' end,'detail',public.brand_company_name()||' converts the approved setup into a structured build plan.'),
    jsonb_build_object('key','build','title','Protected build','status',case when denied then 'stopped' when build_ready then 'complete' when run_row.id is not null or build_plan_ready then 'current' else 'upcoming' end,'detail','The website is generated and tested away from production.'),
    jsonb_build_object('key','launch','title','Launch','status',case when denied then 'stopped' when live_ready then 'complete' when preview_ready then 'current' else 'upcoming' end,'detail',public.brand_company_name()||' verifies the preview, deployment, domain, and production evidence.'),
    jsonb_build_object('key','care','title','Ongoing care','status',case when denied then 'stopped' when care_ready then 'complete' when live_ready then 'current' else 'upcoming' end,'detail','Monitoring, maintenance, security, SEO, and reporting continue after launch.')
  );

  requirements := jsonb_build_array(
    jsonb_build_object('key','setup','title','Website setup details','status',case when intake_exists then 'complete' else 'action_required' end,'detail',case when intake_exists then 'Received by '||public.brand_company_name()||'.' else 'Required before review can begin.' end,'href','/client'),
    jsonb_build_object('key','more_info','title','Requested follow-up','status',case when onboarding_row.status in ('waiting_for_intake','needs_information') or approval_row.status::text='more_info_requested' then 'action_required' else 'complete' end,'detail',case when onboarding_row.status in ('waiting_for_intake','needs_information') then coalesce(onboarding_row.next_step,public.brand_company_name()||' needs more information.') when approval_row.status::text='more_info_requested' then 'Answer the specific question in your setup sheet.' else 'Nothing else is requested right now.' end,'href','/client'),
    jsonb_build_object('key','assets','title','Logos, photos, and brand files','status',case when restricted_file_count>0 then 'processing' when clean_file_count>0 then 'complete' else 'optional' end,'detail',case when restricted_file_count>0 then restricted_file_count||' file(s) are still in security review.' when clean_file_count>0 then clean_file_count||' secure file(s) are ready for '||public.brand_company_name()||'.' else 'Optional unless '||public.brand_company_name()||' asks for a specific asset.' end,'href','/client/files'),
    jsonb_build_object('key','domain','title','Domain connection','status',case when domain_row.id is null then 'optional' when domain_row.automation_state='connected' and domain_row.ssl_status='ready' then 'complete' when domain_row.automation_state='action_required' or domain_row.action_required_message is not null then 'action_required' else 'processing' end,'detail',case when domain_row.id is null then 'You can submit a domain now or connect one later.' when domain_row.automation_state='connected' and domain_row.ssl_status='ready' then domain_row.domain_name||' is connected with SSL.' when domain_row.automation_state='action_required' or domain_row.action_required_message is not null then coalesce(domain_row.action_required_message,'Your registrar needs a DNS update.') else public.brand_company_name()||' is checking '||domain_row.domain_name||' automatically.' end,'href','/client/domain'),
    jsonb_build_object('key','billing','title','Billing','status',case when client_row.billing_status::text='active' then 'complete' when client_row.billing_status::text in ('past_due','freeze_review','frozen') then 'action_required' else 'processing' end,'detail',case when client_row.billing_status::text='active' then 'Billing is active.' when client_row.billing_status::text in ('past_due','freeze_review','frozen') then 'Open billing details to review the current status.' else public.brand_company_name()||' will show an action when billing setup is available.' end,'href','/client/billing')
  );

  return jsonb_build_object(
    'client_id', client_row.id,
    'business_name', client_row.business_name,
    'client_status', client_row.status,
    'project_id', project_row.id,
    'stage_key', stage_key,
    'stage_title', stage_title,
    'stage_detail', stage_detail,
    'progress_percent', progress_value,
    'attention_required', attention_required,
    'next_action', jsonb_build_object('owner',action_owner,'title',action_title,'detail',action_detail,'href',action_href),
    'milestones', milestones,
    'requirements', requirements,
    'generated_at', now()
  );
end;
$function$;

-- current_client_value_history
CREATE OR REPLACE FUNCTION public.current_client_value_history()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  client_row public.clients%rowtype; project_uuid uuid;
  published_deployments integer:=0; completed_maintenance integer:=0; published_changes integer:=0;
  delivered_reports integer:=0; recorded_payments integer:=0;
  events jsonb:='[]'::jsonb; payments jsonb:='[]'::jsonb;
begin
  select * into client_row from public.clients where auth_user_id=auth.uid() order by created_at desc limit 1;
  if not found then raise exception 'Client account not found.'; end if;
  select id into project_uuid from public.projects where client_id=client_row.id order by created_at desc limit 1;
  select count(*) into published_deployments from public.project_deployments where client_id=client_row.id and status='published';
  select count(*) into completed_maintenance from public.website_maintenance_tasks where client_id=client_row.id and status='completed';
  select count(*) into published_changes from public.website_change_requests where client_id=client_row.id and status='published';
  select count(*) into delivered_reports from public.client_monthly_business_reports where client_id=client_row.id and status in ('ready','delivered','archived');
  select count(*) into recorded_payments from public.payment_records where client_id=client_row.id;

  select coalesce(jsonb_agg(event order by occurred_at desc),'[]'::jsonb) into events from (
    select occurred_at,jsonb_build_object('key',event_key,'category',category,'title',title,'detail',detail,'status',status,'occurred_at',occurred_at,'href',href) event
    from (
      select 'client-created:'||client_row.id::text event_key,'account'::text category,(public.brand_product_name()||' workspace created')::text title,'Your secure client workspace was created.'::text detail,'complete'::text status,client_row.created_at occurred_at,'/client'::text href
      union all
      select 'approval:'||a.id::text,'approval',case when a.status::text='accepted' then 'Website setup approved' else 'Website setup decision recorded' end,case when a.status::text='accepted' then public.brand_company_name()||' approved the setup and released the protected automation path.' else 'The website setup was '||replace(a.status::text,'_',' ')||'.' end,a.status::text,coalesce(a.resolved_at,a.created_at),'/client/journey' from public.owner_approval_requests a where a.client_id=client_row.id and a.request_type='website_setup_review' and a.status::text in ('accepted','denied')
      union all
      select 'deployment:'||d.id::text,'deployment',case when d.deploy_kind='production' then 'Production website published' else 'Protected preview published' end,case when d.deploy_kind='production' then public.brand_company_name()||' recorded a verified production deployment.' else public.brand_company_name()||' recorded a protected preview deployment.' end,d.status,coalesce(d.completed_at,d.created_at),case when d.deploy_kind='production' then '/client/health' else '/client/journey' end from public.project_deployments d where d.client_id=client_row.id and d.status='published'
      union all
      select 'maintenance:'||t.id::text,'maintenance',initcap(replace(t.task_type,'_',' '))||' completed',public.brand_company_name()||' recorded a completed website care task.',t.status,coalesce(t.completed_at,t.updated_at,t.created_at),'/client/health' from public.website_maintenance_tasks t where t.client_id=client_row.id and t.status='completed'
      union all
      select 'change:'||r.id::text,'change','Website update published',r.title,r.status,coalesce(r.completed_at,r.updated_at,r.created_at),'/client/business/changes' from public.website_change_requests r where r.client_id=client_row.id and r.status='published'
      union all
      select 'report:'||r.id::text,'report','Monthly value report '||replace(r.status,'_',' '),to_char(r.report_month,'FMMonth YYYY')||' website evidence is available.',r.status,coalesce(r.delivered_at,r.generated_at,r.updated_at,r.created_at),'/client/business/reports' from public.client_monthly_business_reports r where r.client_id=client_row.id and r.status in ('ready','delivered','archived')
      union all
      select 'payment:'||p.id::text,'billing','Payment record added',trim(to_char(p.amount,'FM999999990.00'))||' '||upper(p.currency)||' · '||replace(p.status,'_',' '),p.status,p.created_at,'/client/billing' from public.payment_records p where p.client_id=client_row.id
    ) raw_events order by occurred_at desc limit 120
  ) history;

  select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'provider',p.provider,'status',p.status,'amount',p.amount,'currency',upper(p.currency),'recorded_at',p.created_at) order by p.created_at desc),'[]'::jsonb)
  into payments from public.payment_records p where p.client_id=client_row.id;
  return jsonb_build_object('client_id',client_row.id,'project_id',project_uuid,'business_name',client_row.business_name,'summary',jsonb_build_object('published_deployments',published_deployments,'completed_maintenance',completed_maintenance,'published_changes',published_changes,'delivered_reports',delivered_reports,'recorded_payments',recorded_payments),'events',events,'payments',payments,'claims_policy','recorded_evidence_only','generated_at',now());
end; $function$;

-- deny_website_setup
CREATE OR REPLACE FUNCTION public.deny_website_setup(approval_request_id uuid, denial_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  request_row public.owner_approval_requests%rowtype;
  client_row public.clients%rowtype;
  reason_value text:=btrim(coalesce(denial_reason,''));
begin
  if auth.role()<>'authenticated'
     or not exists(select 1 from public.owner_users ou where ou.auth_user_id=auth.uid()) then
    raise exception 'Authenticated owner access required.';
  end if;
  if approval_request_id is null then raise exception 'Approval request id is required.'; end if;
  if length(reason_value) not between 5 and 1000 then
    raise exception 'Denial reason must be between 5 and 1000 characters.';
  end if;

  select * into request_row
  from public.owner_approval_requests
  where id=approval_request_id
  for update;
  if not found then raise exception 'Website setup approval request not found.'; end if;
  if request_row.request_type<>'website_setup_review' then
    raise exception 'Only a website setup review can use the setup denial boundary.';
  end if;
  if request_row.client_id is null then
    raise exception 'Website setup approval is not linked to a client.';
  end if;

  select * into client_row from public.clients where id=request_row.client_id for update;
  if not found then raise exception 'Client for website setup approval was not found.'; end if;

  if request_row.status::text='denied'
     and client_row.status::text='denied'
     and client_row.pipeline_stopped_at is not null then
    return jsonb_build_object(
      'ok',true,'already_denied',true,'approval_id',request_row.id,
      'client_id',client_row.id,'client_status','denied',
      'pipeline_stopped',true,
      'message',client_row.business_name||': website setup was already denied and hard-stopped.'
    );
  end if;

  if request_row.status::text<>'pending' then
    raise exception 'Only a pending website setup review can be denied.';
  end if;

  -- Migration 129's deterministic trigger performs the hard stop in this same
  -- transaction. Any trigger failure rolls the decision back atomically.
  update public.owner_approval_requests
  set status='denied',owner_response=reason_value,resolved_at=now()
  where id=request_row.id;

  select * into client_row from public.clients where id=request_row.client_id;
  if client_row.status::text<>'denied' or client_row.pipeline_stopped_at is null then
    raise exception 'Website setup denial did not produce the required client hard stop.';
  end if;

  insert into public.notification_deliveries(
    client_id,channel,recipient_kind,template_key,subject,body,priority,metadata
  ) values (
    client_row.id,'in_app','client','business_setup_denied',
    'Your website setup was not approved',
    public.brand_company_name()||' reviewed your website setup and could not approve it at this time: '||reason_value,
    'high',
    jsonb_build_object('approval_id',request_row.id,'denial_reason',reason_value)
  );

  return jsonb_build_object(
    'ok',true,'already_denied',false,'approval_id',request_row.id,
    'client_id',client_row.id,'client_status','denied',
    'pipeline_stopped',true,'infrastructure_created',false,
    'message',client_row.business_name||': denied. The automation pipeline is hard-stopped.'
  );
end;
$function$;

-- enforce_client_location_limit
CREATE OR REPLACE FUNCTION public.enforce_client_location_limit()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  needs_check boolean;
  tier_key_value text;
  addon_units integer;
  effective_cap integer;
  active_count integer;
begin
  needs_check := tg_op = 'UPDATE' and new.status <> 'closed'
    and (old.status = 'closed' or old.client_id is distinct from new.client_id);

  if not needs_check then
    return new;
  end if;

  perform pg_advisory_xact_lock(hashtextextended('client-location-capacity:' || new.client_id::text, 0));

  select tier.tier_key into tier_key_value
  from public.clients c
  join public.product_family_tiers tier
    on tier.id = c.product_tier_id and tier.product_family_id = c.product_family_id
  where c.id = new.client_id;

  if tier_key_value is null then
    raise exception 'Client tier could not be resolved for location limit enforcement.';
  end if;

  select coalesce(enabled_units, 0) into addon_units
  from public.client_location_addons
  where client_id = new.client_id;

  effective_cap := case
    when tier_key_value = 'enterprise' then 100
    when tier_key_value in ('growth', 'intelligence') then 1 + coalesce(addon_units, 0)
    else 1
  end;

  select count(*) into active_count
  from public.client_locations
  where client_id = new.client_id
    and status <> 'closed'
    and id is distinct from new.id;

  if active_count + 1 > effective_cap then
    raise exception 'Location limit reached for this plan (%). Close an existing location, enable a self-serve add-on, or contact % about Enterprise.', effective_cap, public.brand_company_name();
  end if;

  return new;
end;
$function$;

-- ensure_my_commerce_storefront
CREATE OR REPLACE FUNCTION public.ensure_my_commerce_storefront()
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  client_uuid uuid;
  storefront_uuid uuid;
  client_name text;
  slug_base text;
  candidate_slug text;
  attempt integer := 0;
begin
  client_uuid := public.current_client_id();

  if client_uuid is null then
    raise exception 'Client workspace not found.';
  end if;

  select s.id
  into storefront_uuid
  from public.commerce_storefronts s
  where s.client_id = client_uuid
  limit 1;

  if storefront_uuid is not null then
    return storefront_uuid;
  end if;

  select c.business_name
  into client_name
  from public.clients c
  where c.id = client_uuid;

  slug_base := lower(regexp_replace(coalesce(client_name, 'nxq-store'), '[^a-zA-Z0-9]+', '-', 'g'));
  slug_base := trim(both '-' from slug_base);

  if slug_base = '' then
    slug_base := 'nxq-store';
  end if;

  slug_base := left(slug_base, 42);

  loop
    attempt := attempt + 1;

    candidate_slug := case
      when attempt = 1 then slug_base || '-' || replace(client_uuid::text, '-', '')
      else slug_base || '-' || replace(client_uuid::text, '-', '') || '-' || left(replace(gen_random_uuid()::text, '-', ''), 8)
    end;

    candidate_slug := left(candidate_slug, 96);

    begin
      insert into public.commerce_storefronts (
        client_id,
        store_name,
        store_slug,
        status,
        payment_mode
      ) values (
        client_uuid,
        coalesce(nullif(trim(client_name), ''), public.brand_company_name()||' Commerce Store'),
        candidate_slug,
        'setup_pending',
        'not_connected'
      )
      on conflict (client_id) do update
      set client_id = excluded.client_id
      returning id into storefront_uuid;

      exit;
    exception
      when unique_violation then
        select s.id
        into storefront_uuid
        from public.commerce_storefronts s
        where s.client_id = client_uuid
        limit 1;

        if storefront_uuid is not null then
          exit;
        end if;

        if attempt >= 5 then
          raise exception 'Commerce storefront could not be assigned a unique public address.';
        end if;
    end;
  end loop;

  if storefront_uuid is null then
    raise exception 'Commerce storefront could not be created or loaded.';
  end if;

  return storefront_uuid;
end;
$function$;

-- evaluate_client_onboarding
CREATE OR REPLACE FUNCTION public.evaluate_client_onboarding(target_client_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  client_row public.clients%rowtype;
  intake_row public.client_intakes%rowtype;
  project_row public.projects%rowtype;
  controls_row public.client_automation_controls%rowtype;
  missing jsonb := '[]'::jsonb;
  next_step_text text;
  onboarding_status text;
  queued_job_id uuid;
begin
  -- Serialize every onboarding evaluation for this client. The owner-approval
  -- trigger and scheduled recovery evaluator may otherwise observe no project
  -- concurrently and both insert one. The lock is transaction-scoped and does
  -- not weaken approval, tenant, billing, provider, or publication gates.
  perform pg_advisory_xact_lock(hashtextextended(target_client_id::text, 0));

  select * into client_row from public.clients where id = target_client_id;
  if not found then
    raise exception 'Client not found.';
  end if;

  if client_row.status::text not in ('approved','active') then
    return jsonb_build_object('ok', false, 'skipped', true, 'reason', 'client_not_approved');
  end if;

  insert into public.client_automation_controls (client_id)
  values (target_client_id)
  on conflict (client_id) do nothing;

  select * into controls_row
  from public.client_automation_controls
  where client_id = target_client_id;

  if controls_row.automation_paused or not controls_row.automation_enabled then
    insert into public.client_onboarding_state (client_id, status, next_step)
    values (target_client_id, 'paused', coalesce(controls_row.pause_reason, 'Automation is paused.'))
    on conflict (client_id) do update
      set status = 'paused',
          next_step = excluded.next_step;

    return jsonb_build_object('ok', true, 'paused', true);
  end if;

  select * into intake_row
  from public.client_intakes
  where client_id = target_client_id
  order by created_at desc
  limit 1;

  select * into project_row
  from public.projects
  where client_id = target_client_id
  order by created_at desc
  limit 1;

  if project_row.id is null then
    insert into public.projects (client_id, project_name, stage, build_plan, next_step)
    values (target_client_id, client_row.business_name || ' Website Project', 'planning', '{}'::jsonb, 'Complete onboarding information.')
    returning * into project_row;
  end if;

  if nullif(trim(coalesce(client_row.contact_name, intake_row.contact_name)), '') is null then
    missing := missing || jsonb_build_array('contact_name');
  end if;
  if nullif(trim(coalesce(client_row.contact_email, intake_row.contact_email)), '') is null then
    missing := missing || jsonb_build_array('contact_email');
  end if;
  if nullif(trim(coalesce(client_row.contact_phone, intake_row.contact_phone)), '') is null then
    missing := missing || jsonb_build_array('contact_phone');
  end if;
  if nullif(trim(coalesce(client_row.business_type, intake_row.business_type)), '') is null then
    missing := missing || jsonb_build_array('business_type');
  end if;
  if nullif(trim(coalesce(client_row.service_area, intake_row.service_area)), '') is null then
    missing := missing || jsonb_build_array('service_area');
  end if;
  if intake_row.id is null or nullif(trim(coalesce(intake_row.services, '')), '') is null then
    missing := missing || jsonb_build_array('services');
  end if;
  if intake_row.id is null or nullif(trim(coalesce(intake_row.goals, '')), '') is null then
    missing := missing || jsonb_build_array('goals');
  end if;
  if intake_row.id is null or nullif(trim(coalesce(intake_row.desired_style, '')), '') is null then
    missing := missing || jsonb_build_array('desired_style');
  end if;

  if jsonb_array_length(missing) > 0 then
    onboarding_status := case when intake_row.id is null then 'waiting_for_intake' else 'needs_information' end;
    next_step_text := 'Complete the missing onboarding information: ' || array_to_string(array(select jsonb_array_elements_text(missing)), ', ') || '.';

    insert into public.client_onboarding_state (client_id, project_id, status, missing_fields, next_step)
    values (target_client_id, project_row.id, onboarding_status, missing, next_step_text)
    on conflict (client_id) do update
      set project_id = excluded.project_id,
          status = excluded.status,
          missing_fields = excluded.missing_fields,
          next_step = excluded.next_step;

    update public.projects
    set stage = case when stage::text in ('intake','owner_review','planning') then 'planning'::public.project_stage else stage end,
        current_blocker = 'Waiting for client onboarding information.',
        next_step = next_step_text
    where id = project_row.id;

    return jsonb_build_object('ok', true, 'status', onboarding_status, 'missing_fields', missing, 'project_id', project_row.id);
  end if;

  next_step_text := public.brand_company_name()||' is preparing your website build plan.';

  insert into public.client_onboarding_state (
    client_id, project_id, status, missing_fields, next_step, intake_completed_at
  ) values (
    target_client_id, project_row.id, 'ready_for_build_plan', '[]'::jsonb, next_step_text, now()
  )
  on conflict (client_id) do update
    set project_id = excluded.project_id,
        status = case when client_onboarding_state.status in ('build_plan_queued','completed') then client_onboarding_state.status else 'ready_for_build_plan' end,
        missing_fields = '[]'::jsonb,
        next_step = excluded.next_step,
        intake_completed_at = coalesce(client_onboarding_state.intake_completed_at, now());

  update public.projects
  set stage = case when stage::text in ('intake','owner_review') then 'planning'::public.project_stage else stage end,
      current_blocker = null,
      next_step = next_step_text
  where id = project_row.id;

  queued_job_id := public.enqueue_automation_job(
    target_client_id,
    project_row.id,
    'prepare_build_plan',
    'client:' || target_client_id::text || ':prepare-build-plan:v2',
    jsonb_build_object('source', 'deterministic_onboarding_complete', 'requires_ai_worker', true),
    now(),
    30
  );

  update public.client_onboarding_state
  set status = case when queued_job_id is null then status else 'build_plan_queued' end,
      build_plan_queued_at = case when queued_job_id is null then build_plan_queued_at else coalesce(build_plan_queued_at, now()) end
  where client_id = target_client_id;

  insert into public.automation_audit_log (client_id, project_id, automation_job_id, event_type, details)
  values (
    target_client_id,
    project_row.id,
    queued_job_id,
    'onboarding_evaluated',
    jsonb_build_object('status', 'ready_for_build_plan', 'missing_fields', '[]'::jsonb)
  );

  return jsonb_build_object(
    'ok', true,
    'status', 'build_plan_queued',
    'missing_fields', '[]'::jsonb,
    'project_id', project_row.id,
    'automation_job_id', queued_job_id
  );
end;
$function$;

-- fail_client_file_security_scan
CREATE OR REPLACE FUNCTION public.fail_client_file_security_scan(target_scan_id uuid, target_error text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  scan_row public.client_file_security_scans%rowtype;
  exhausted boolean;
  retry_minutes integer;
begin
  if auth.role() <> 'service_role' then raise exception 'Service-role access required.'; end if;

  select * into scan_row
  from public.client_file_security_scans
  where id = target_scan_id
  for update;

  if not found or scan_row.status <> 'scanning' then raise exception 'Security scan is not running.'; end if;

  exhausted := scan_row.attempts >= scan_row.max_attempts;
  retry_minutes := least(60, greatest(2, power(2, least(scan_row.attempts, 5))::integer));

  update public.client_file_security_scans
  set status = 'error',
      quarantine_status = 'restricted',
      last_error = left(coalesce(target_error, 'Unknown file scan failure.'), 2000),
      run_after = case when exhausted then run_after else now() + make_interval(mins => retry_minutes) end,
      updated_at = now()
  where id = target_scan_id
  returning * into scan_row;

  if exhausted then
    insert into public.automation_escalations (
      client_id,
      escalation_type,
      severity,
      title,
      summary,
      details
    ) values (
      scan_row.client_id,
      'client_file_scan_exhausted',
      'high',
      'Client file scan needs owner attention',
      public.brand_company_name()||' could not verify an uploaded file after automatic retries, so access remains restricted.',
      jsonb_build_object('scan_id', scan_row.id, 'client_file_id', scan_row.client_file_id, 'error', scan_row.last_error)
    );
  end if;

  return to_jsonb(scan_row);
end;
$function$;

-- fail_website_maintenance_task
CREATE OR REPLACE FUNCTION public.fail_website_maintenance_task(target_task_id uuid, worker_name text, target_error text, target_details jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  task_row public.website_maintenance_tasks%rowtype;
  exhausted boolean;
  delay_minutes integer;
begin
  select * into task_row
  from public.website_maintenance_tasks
  where id = target_task_id
  for update;

  if not found then raise exception 'Maintenance task not found.'; end if;
  if task_row.status <> 'running' then raise exception 'Maintenance task is not running.'; end if;
  if coalesce(task_row.result->>'worker_name', '') <> worker_name then
    raise exception 'Worker does not own this maintenance task.';
  end if;

  exhausted := task_row.attempts >= task_row.max_attempts;
  delay_minutes := least(60, greatest(2, (power(2, least(task_row.attempts, 5))::integer)));

  update public.website_maintenance_tasks
  set status = case when exhausted then 'blocked' else 'failed' end,
      scheduled_for = case when exhausted then scheduled_for else now() + make_interval(mins => delay_minutes) end,
      last_error = left(coalesce(target_error, 'Unknown maintenance failure'), 2000),
      result = coalesce(task_row.result, '{}'::jsonb) || coalesce(target_details, '{}'::jsonb) || jsonb_build_object(
        'failed_at', now(),
        'retry_exhausted', exhausted,
        'next_retry_minutes', case when exhausted then null else delay_minutes end
      ),
      updated_at = now()
  where id = target_task_id
  returning * into task_row;

  update public.website_maintenance_plans
  set latest_error = task_row.last_error,
      status = case when exhausted then 'error' else status end,
      updated_at = now()
  where id = task_row.maintenance_plan_id;

  if exhausted then
    insert into public.website_maintenance_alerts (
      maintenance_task_id, maintenance_plan_id, client_id, project_id,
      severity, alert_type, summary, details
    ) values (
      task_row.id, task_row.maintenance_plan_id, task_row.client_id, task_row.project_id,
      case when task_row.task_type in ('uptime_check','ssl_check') then 'high' else 'warning' end,
      'maintenance_retry_exhausted',
      public.brand_company_name()||' could not complete ' || task_row.task_type || ' after automatic retries.',
      jsonb_build_object('last_error', task_row.last_error, 'attempts', task_row.attempts, 'task_type', task_row.task_type)
    ) on conflict (maintenance_task_id, alert_type) do update
      set status = 'open',
          severity = excluded.severity,
          summary = excluded.summary,
          details = excluded.details,
          created_at = now(),
          acknowledged_at = null,
          resolved_at = null;
  end if;

  insert into public.automation_audit_log (client_id, project_id, event_type, details)
  values (
    task_row.client_id,
    task_row.project_id,
    case when exhausted then 'website_maintenance_task_escalated' else 'website_maintenance_task_retry_scheduled' end,
    jsonb_build_object(
      'task_id', task_row.id,
      'task_type', task_row.task_type,
      'worker_name', worker_name,
      'attempts', task_row.attempts,
      'max_attempts', task_row.max_attempts,
      'error', task_row.last_error
    )
  );

  return to_jsonb(task_row);
end;
$function$;

-- handle_new_client_signup
CREATE OR REPLACE FUNCTION public.handle_new_client_signup()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  signup_business_name text;
  signup_contact_name text;
  signup_family_slug text;
  signup_tier_key text;
  selected_family public.product_families%rowtype;
  selected_tier public.product_family_tiers%rowtype;
begin
  signup_business_name := nullif(trim(new.raw_user_meta_data ->> 'business_name'), '');
  signup_contact_name := nullif(trim(new.raw_user_meta_data ->> 'contact_name'), '');
  signup_family_slug := coalesce(nullif(trim(new.raw_user_meta_data ->> 'product_family_slug'), ''), 'business');
  signup_tier_key := coalesce(nullif(trim(new.raw_user_meta_data ->> 'product_tier_key'), ''), 'starter');

  -- Supabase dashboard users and owner accounts do not become clients.
  if signup_business_name is null then
    return new;
  end if;

  select * into selected_family
  from public.product_families family
  where family.slug = signup_family_slug
    and family.is_active = true
    and family.public_status in ('available', 'beta')
  limit 1;

  if selected_family.id is null then
    select * into selected_family
    from public.product_families family
    where family.slug = 'business'
      and family.is_active = true
      and family.public_status in ('available', 'beta')
    limit 1;
  end if;

  if selected_family.id is null then
    raise exception 'No publicly available % product family is configured.', public.brand_company_name();
  end if;

  select * into selected_tier
  from public.product_family_tiers tier
  where tier.product_family_id = selected_family.id
    and tier.tier_key = signup_tier_key
    and tier.is_active = true
    and tier.public_status in ('available', 'beta')
  limit 1;

  if selected_tier.id is null then
    select * into selected_tier
    from public.product_family_tiers tier
    where tier.product_family_id = selected_family.id
      and tier.tier_key = 'starter'
      and tier.is_active = true
      and tier.public_status in ('available', 'beta')
    limit 1;
  end if;

  if selected_tier.id is null then
    raise exception 'No publicly available tier is configured for this product family.';
  end if;

  insert into public.clients (
    business_name,
    contact_name,
    contact_email,
    auth_user_id,
    product_family_id,
    product_tier_id,
    monthly_price
  ) values (
    signup_business_name,
    signup_contact_name,
    new.email,
    new.id,
    selected_family.id,
    selected_tier.id,
    coalesce(selected_tier.monthly_price, 0)
  )
  on conflict (auth_user_id) where auth_user_id is not null
  do nothing;

  return new;
end;
$function$;

-- notify_change_request_state
CREATE OR REPLACE FUNCTION public.notify_change_request_state()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  msg text;
begin
  if old.status is not distinct from new.status then return new; end if;
  msg := case new.status
    when 'queued' then public.brand_company_name()||' accepted your change request and queued safe automated work.'
    when 'building' then public.brand_company_name()||' is building your requested website change on a safe branch.'
    when 'preview_ready' then 'Your requested website change passed its build stage and has a preview.'
    when 'published' then 'Your website change has been published successfully.'
    when 'needs_info' then public.brand_company_name()||' needs more information before it can safely continue this change.'
    when 'blocked' then public.brand_company_name()||' paused this change because a safe automated path is not currently available.'
    when 'failed' then public.brand_company_name()||' could not complete this change automatically and has escalated it.'
    else null end;
  if msg is not null then
    insert into public.notification_deliveries(client_id,project_id,channel,recipient_kind,template_key,subject,body,priority,metadata)
    values(new.client_id,new.project_id,'in_app','client','website_change_status','Website change update',msg,
      case when new.status in ('failed','blocked') then 'high' else 'normal' end,
      jsonb_build_object('change_request_id',new.id,'request_code',new.request_code,'status',new.status));
  end if;
  return new;
end; $function$;

-- nxq_create_due_sales_followup_drafts
CREATE OR REPLACE FUNCTION public.nxq_create_due_sales_followup_drafts(target_limit integer DEFAULT 20)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare p record; next_step integer; created_count integer:=0; safe_limit integer:=least(greatest(target_limit,1),50);
begin
  if auth.role()<>'service_role' then raise exception 'Service-role access required.'; end if;
  for p in
    select prospect.* from public.nxq_sales_prospects prospect
    where prospect.status='contacted' and prospect.next_follow_up_at<=now()
      and prospect.do_not_contact_at is null
      and not exists(select 1 from public.nxq_sales_reply_events reply where reply.prospect_id=prospect.id and reply.classification not in ('out_of_office','unknown'))
      and not exists(select 1 from public.nxq_sales_suppressions suppression where suppression.prospect_id=prospect.id and suppression.permanent)
    order by prospect.next_follow_up_at,prospect.lead_score desc for update skip locked limit safe_limit
  loop
    select coalesce(max(sequence_step),0)+1 into next_step from public.nxq_sales_outreach_drafts where prospect_id=p.id and channel='email';
    if next_step between 2 and 3 then
      insert into public.nxq_sales_outreach_drafts(prospect_id,channel,sequence_step,subject,body,status,compliance_snapshot)
      values(p.id,'email',next_step,'Quick follow-up for '||left(p.business_name,120),'Hi '||coalesce(nullif(p.contact_name,''),'there')||E',\n\nI wanted to follow up on the website notes I shared for '||p.business_name||E'. If improving the site is not a priority, reply unsubscribe and I will close this out.\n\nChristian at '||public.brand_product_name()||'','needs_review',jsonb_build_object('owner_approval_required',true,'automatic_send',false,'follow_up',true,'created_at',now()))
      on conflict(prospect_id,channel,sequence_step) do nothing;
      update public.nxq_sales_prospects set status='draft_ready',next_follow_up_at=null,updated_at=now() where id=p.id;
      created_count:=created_count+1;
    else
      update public.nxq_sales_prospects set next_follow_up_at=null,updated_at=now() where id=p.id;
    end if;
  end loop;
  return jsonb_build_object('ok',true,'drafts_created',created_count,'owner_review_required',true,'external_delivery',false);
end; $function$;

-- prepare_notification_digests
CREATE OR REPLACE FUNCTION public.prepare_notification_digests()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r record; batch_uuid uuid; digest_count integer:=0; digest_key_value text; subject_value text; body_value text; delivery_uuid uuid; local_now timestamp; cadence_due boolean; digest_channel text;
begin
  for r in
    select p.*, d.client_id,
           array_agg(d.id order by d.created_at) as delivery_ids,
           count(*) as delivery_count,
           string_agg(coalesce(d.subject,d.template_key), E'\n• ' order by d.created_at) as subjects
    from public.notification_deliveries d
    join public.client_notification_preferences p on p.client_id=d.client_id
    where d.status='queued'
      and d.priority in ('low','normal')
      and d.recipient_kind='client'
      and d.channel in ('email','push')
      and d.template_key <> 'notification_digest'
      and p.digest_mode <> 'off'
      and (p.email_enabled or p.push_enabled)
      and d.run_after <= now()
    group by p.id,p.client_id,p.email_enabled,p.sms_enabled,p.push_enabled,p.in_app_enabled,p.digest_mode,p.digest_hour,p.quiet_hours_start,p.quiet_hours_end,p.timezone,p.allow_critical_override,p.created_at,p.updated_at,d.client_id
    having count(*)>0
    limit 100
  loop
    batch_uuid:=null; delivery_uuid:=null;
    local_now := timezone(r.timezone,now());
    cadence_due := case r.digest_mode
      when 'hourly' then extract(minute from local_now)::integer < 15
      when 'daily' then extract(hour from local_now)::integer = r.digest_hour and extract(minute from local_now)::integer < 15
      when 'weekly' then extract(isodow from local_now)::integer = 1 and extract(hour from local_now)::integer = r.digest_hour and extract(minute from local_now)::integer < 15
      else false end;
    if not cadence_due then continue; end if;

    digest_key_value := 'digest:'||r.client_id::text||':'||r.digest_mode||':'||to_char(local_now,case r.digest_mode when 'hourly' then 'YYYYMMDDHH24' when 'daily' then 'YYYYMMDD' else 'IYYYIW' end);
    subject_value := case when r.delivery_count=1 then 'Your '||public.brand_company_name()||' update' else 'Your '||public.brand_company_name()||' updates ('||r.delivery_count::text||')' end;
    body_value := 'Here are your latest '||public.brand_company_name()||' updates:'||E'\n• '||left(coalesce(r.subjects,''),6000);
    digest_channel:=case when r.email_enabled then 'email' when r.push_enabled then 'push' else null end;
    if digest_channel is null then continue; end if;

    insert into public.notification_digest_batches(client_id,digest_key,status,delivery_count,delivery_ids,subject,body,scheduled_for)
    values(r.client_id,digest_key_value,'open',r.delivery_count,r.delivery_ids,subject_value,body_value,now())
    on conflict(digest_key) do nothing
    returning id into batch_uuid;
    if batch_uuid is null then continue; end if;

    insert into public.notification_deliveries(client_id,channel,recipient_kind,template_key,subject,body,priority,status,metadata)
    values(r.client_id,digest_channel,'client','notification_digest',subject_value,body_value,'normal','queued',jsonb_build_object('digest_batch_id',batch_uuid,'source_delivery_ids',r.delivery_ids))
    returning id into delivery_uuid;

    update public.notification_digest_batches set status='queued',queued_delivery_id=delivery_uuid,updated_at=now() where id=batch_uuid;
    update public.notification_deliveries set status='cancelled',updated_at=now(),metadata=metadata||jsonb_build_object('batched_into_digest',batch_uuid)
    where id=any(r.delivery_ids) and status='queued';
    digest_count:=digest_count+1;
  end loop;
  return jsonb_build_object('ok',true,'digests_queued',digest_count,'ran_at',now());
end;
$function$;

-- provision_commerce_onboarding
CREATE OR REPLACE FUNCTION public.provision_commerce_onboarding(target_client_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  client_row public.clients%rowtype;
  family_slug text;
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

  select slug into family_slug
  from public.product_families
  where id = client_row.product_family_id;

  if family_slug <> 'commerce' then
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

-- queue_due_domain_reconciliation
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
    select d.id, d.client_id, d.domain_name, d.next_check_at
    from public.client_domains d
    join public.clients c on c.id = d.client_id
    left join public.client_automation_controls controls on controls.client_id = d.client_id
    where d.automation_enabled = true
      and d.automation_state <> 'connected'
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
        next_check_at = now() + interval '15 minutes'
    where id = domain_row.id;

    queued_count := queued_count + 1;
  end loop;

  return jsonb_build_object('ok', true, 'queued', queued_count, 'ran_at', now());
end;
$function$;

-- queue_new_order_owner_notification
CREATE OR REPLACE FUNCTION public.queue_new_order_owner_notification()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if new.is_test is true then return new; end if;
  begin
    insert into public.notification_deliveries(client_id, channel, recipient_kind, template_key, subject, body, priority, metadata)
    values (new.client_id, 'in_app', 'client', 'new_order', 'New store order',
            'You have a new order. Sign in to your '||public.brand_company_name()||' portal to see it and confirm payment.',
            'high', jsonb_build_object('order_id', new.id));
  exception when others then
    null; -- never block a shopper's order because a notification failed
  end;
  return new;
end;
$function$;

-- record_billing_notification
CREATE OR REPLACE FUNCTION public.record_billing_notification(target_client_id uuid, target_event_type text, target_idempotency_key text, target_payload jsonb DEFAULT '{}'::jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  saved_id uuid;
  is_new_event boolean;
  business_name_value text;
  recipient text;
  template_key_value text;
  subject_text text;
  body_text text;
  priority_text text := 'normal';
  amount_text text;
begin
  with upsert as (
    insert into public.billing_notification_events (
      client_id, event_type, idempotency_key, payload
    ) values (
      target_client_id,
      target_event_type,
      target_idempotency_key,
      coalesce(target_payload, '{}'::jsonb)
    )
    on conflict (idempotency_key) do update
      set idempotency_key = excluded.idempotency_key
    returning id, (xmax = 0) as inserted
  )
  select id, inserted into saved_id, is_new_event from upsert;

  if is_new_event then
    select business_name into business_name_value from public.clients where id = target_client_id;
    amount_text := '$' || to_char(coalesce((target_payload->>'amount')::numeric, 0), 'FM999999990.00');

    case target_event_type
      when 'payment_succeeded' then
        recipient := 'client';
        template_key_value := 'billing_payment_succeeded';
        subject_text := 'Payment received';
        body_text := public.brand_company_name()||' received your payment of ' || amount_text || '. Your account is active.';
      when 'payment_failed' then
        recipient := 'client';
        template_key_value := 'billing_payment_failed';
        subject_text := 'Payment could not be processed';
        body_text := public.brand_company_name()||' could not process your payment of ' || amount_text || '. Please check your payment method; '||public.brand_company_name()||' will retry automatically.';
        priority_text := 'high';
      when 'past_due_reminder' then
        recipient := 'client';
        template_key_value := 'billing_past_due_reminder';
        subject_text := 'Your account is past due';
        body_text := 'Your '||public.brand_company_name()||' billing is past due. Your website service remains available during the grace period while this is resolved.';
        priority_text := 'high';
      when 'billing_processor_connection_required' then
        recipient := 'owner';
        template_key_value := 'billing_processor_connection_required';
        subject_text := 'Billing processor not connected: ' || coalesce(business_name_value, 'a client');
        body_text := coalesce(business_name_value, 'A client') || ' had a billing charge attempt of ' || amount_text || ' blocked because no real payment processor is connected. No charge was attempted.';
      when 'freeze_review_owner_attention' then
        recipient := 'owner';
        template_key_value := 'billing_freeze_review_owner_attention';
        subject_text := 'Billing freeze review needed: ' || coalesce(business_name_value, 'a client');
        body_text := coalesce(business_name_value, 'A client') || '''s grace period has ended. A human freeze decision is needed; '||public.brand_company_name()||' has not frozen the account automatically.';
        priority_text := 'high';
      else
        recipient := null;
    end case;

    if recipient is not null then
      insert into public.notification_deliveries (
        client_id, channel, recipient_kind, template_key, subject, body, priority, metadata
      ) values (
        target_client_id, 'in_app', recipient, template_key_value, subject_text, body_text, priority_text,
        jsonb_build_object('billing_notification_event_id', saved_id, 'event_type', target_event_type) || coalesce(target_payload, '{}'::jsonb)
      );
    end if;
  end if;

  return saved_id;
end;
$function$;

-- request_targeted_more_info
CREATE OR REPLACE FUNCTION public.request_targeted_more_info(target_client_id uuid, requested_field_key text, requested_field_label text, requested_info text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  client_row public.clients%rowtype;
  field_key_value text:=lower(btrim(coalesce(requested_field_key,'')));
  field_label_value text:=btrim(coalesce(requested_field_label,''));
  request_value text:=btrim(coalesce(requested_info,''));
  message_value text;
  superseded_review_count integer:=0;
begin
  if auth.role()<>'authenticated'
     or not exists(select 1 from public.owner_users ou where ou.auth_user_id=auth.uid()) then
    raise exception 'Authenticated owner access required.';
  end if;

  if field_key_value not in (
    'preferred_contact_method','emergency_availability','business_hours','locations',
    'services','pages_needed','style_direction','assistant_rules','other'
  ) then
    raise exception 'Unsupported targeted information field.';
  end if;
  if length(field_label_value) not between 1 and 80 then
    raise exception 'Requested field label must be between 1 and 80 characters.';
  end if;
  if length(request_value) not between 5 and 1000 then
    raise exception 'Requested information must be between 5 and 1000 characters.';
  end if;

  select * into client_row from public.clients where id=target_client_id for update;
  if not found then raise exception 'Client not found.'; end if;
  if client_row.qa_only then
    raise exception 'Manual information requests are disabled for disposable QA clients.';
  end if;
  if client_row.status::text not in ('lead','intake_received','needs_owner_review') then
    raise exception 'Targeted setup information can only be requested before client approval.';
  end if;

  message_value:=public.brand_company_name()||' needs more setup information — '||field_label_value||': '||request_value;

  -- A targeted request supersedes the currently reviewable setup snapshot. The
  -- client response creates a new pending website_setup_review, so the owner can
  -- never approve the stale pre-request report while information is outstanding.
  update public.owner_approval_requests
  set
    status='more_info_requested',
    owner_response=message_value,
    resolved_at=now()
  where client_id=client_row.id
    and request_type='website_setup_review'
    and status::text='pending';

  get diagnostics superseded_review_count=row_count;

  update public.clients
  set
    status='needs_owner_review',
    notes=concat_ws(
      E'\n\n',
      nullif(btrim(coalesce(client_row.notes,'')),''),
      concat(
        'NXQ TARGETED MORE INFO REQUEST',E'\n',
        'Field key: ',field_key_value,E'\n',
        'Field label: ',field_label_value,E'\n',
        'Requested info: ',request_value
      )
    ),
    updated_at=now()
  where id=client_row.id;

  insert into public.client_messages(
    client_id,sender_type,message,needs_owner_review,ai_handled
  ) values(
    client_row.id,'owner',message_value,false,false
  );

  insert into public.activity_logs(client_id,actor_type,action,details)
  values(client_row.id,'owner','targeted_more_info_requested',jsonb_build_object(
    'field_key',field_key_value,'field_label',field_label_value,'request',request_value
  ));

  insert into public.automation_audit_log(client_id,event_type,actor_type,details)
  values(client_row.id,'targeted_setup_info_requested','owner',jsonb_build_object(
    'field_key',field_key_value,'field_label',field_label_value,
    'client_status','needs_owner_review',
    'superseded_pending_setup_reviews',superseded_review_count,
    'external_notification_sent',false
  ));

  return jsonb_build_object(
    'ok',true,'client_id',client_row.id,'client_status','needs_owner_review',
    'requested_field_key',field_key_value,
    'superseded_pending_setup_reviews',superseded_review_count,
    'message',client_row.business_name||': targeted setup information requested for '||field_label_value||'.'
  );
end;
$function$;

-- resolve_domain_connection_review
CREATE OR REPLACE FUNCTION public.resolve_domain_connection_review(target_approval_id uuid, decision_status text, owner_response_text text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  request_row public.owner_approval_requests%rowtype;
  domain_row public.client_domains%rowtype;
  decision_value text:=lower(btrim(coalesce(decision_status,'')));
  response_value text:=btrim(coalesce(owner_response_text,''));
  domain_name_value text;
begin
  if auth.role()<>'authenticated'
     or not exists(select 1 from public.owner_users ou where ou.auth_user_id=auth.uid()) then
    raise exception 'Authenticated owner access required.';
  end if;
  if decision_value not in ('accepted','denied') then
    raise exception 'Domain decision must be accepted or denied.';
  end if;
  if length(response_value) not between 1 and 1000 then
    raise exception 'Owner response must be between 1 and 1000 characters.';
  end if;

  select * into request_row
  from public.owner_approval_requests
  where id=target_approval_id
  for update;
  if not found then raise exception 'Approval request was not found.'; end if;
  if request_row.request_type<>'domain_connection_review' then
    raise exception 'This RPC only resolves domain connection reviews.';
  end if;
  if request_row.client_id is null then
    raise exception 'Domain review is not linked to a client.';
  end if;
  if request_row.status::text=decision_value then
    return jsonb_build_object(
      'ok',true,'already_decided',true,'approval_id',request_row.id,
      'decision_status',decision_value,'message','Domain review was already resolved.'
    );
  end if;
  if request_row.status::text<>'pending' then
    raise exception 'Only a pending domain review can be resolved.';
  end if;

  domain_name_value:=substring(
    concat_ws(E'\n',request_row.summary,request_row.recommended_action)
    from 'Domain:\s*([a-z0-9.-]+\.[a-z]{2,})'
  );
  if nullif(btrim(coalesce(domain_name_value,'')),'') is null then
    domain_name_value:=substring(
      concat_ws(E'\n',request_row.summary,request_row.recommended_action)
      from '\m([a-z0-9-]+\.[a-z]{2,})\M'
    );
  end if;
  domain_name_value:=lower(btrim(coalesce(domain_name_value,'')));
  domain_name_value:=regexp_replace(domain_name_value,'\.+$','');
  if domain_name_value='' then
    raise exception 'Could not find the domain name in the approval request.';
  end if;

  select * into domain_row
  from public.client_domains
  where client_id=request_row.client_id and domain_name=domain_name_value
  order by requested_at desc
  limit 1
  for update;
  if not found then raise exception 'Domain record was not found.'; end if;

  update public.client_domains
  set
    status=case when decision_value='accepted' then 'waiting_dns' else 'failed' end,
    reviewed_at=now(),
    dns_instructions=case when decision_value='accepted'
      then public.brand_company_name()||' approved this client-owned domain. Automated verification will continue; the client keeps ownership.'
      else dns_instructions end,
    owner_notes=response_value,
    updated_at=now()
  where id=domain_row.id;

  update public.owner_approval_requests
  set status=decision_value::public.approval_status,
      owner_response=response_value,
      resolved_at=now()
  where id=request_row.id;

  insert into public.activity_logs(client_id,actor_type,action,details)
  values(request_row.client_id,'owner','domain_connection_'||decision_value,jsonb_build_object(
    'approval_id',request_row.id,'domain_id',domain_row.id,
    'domain_name',domain_name_value,'owner_response',response_value,
    'server_authoritative',true
  ));

  insert into public.automation_audit_log(client_id,project_id,event_type,actor_type,details)
  values(request_row.client_id,request_row.project_id,'domain_connection_'||decision_value,'owner',jsonb_build_object(
    'approval_id',request_row.id,'domain_id',domain_row.id,
    'domain_name',domain_name_value,'external_notification_sent',false
  ));

  return jsonb_build_object(
    'ok',true,'already_decided',false,'approval_id',request_row.id,
    'domain_id',domain_row.id,'domain_name',domain_name_value,
    'decision_status',decision_value,
    'message',domain_name_value||case when decision_value='accepted'
      then ' moved to automated DNS verification.' else ' was denied.' end
  );
end;
$function$;

-- resolve_owner_commerce_review
CREATE OR REPLACE FUNCTION public.resolve_owner_commerce_review(target_client_id uuid, decision text, owner_note_text text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  intake_row public.commerce_intakes%rowtype;
  product_total integer;
  missing_images integer;
  missing_categories integer;
  blockers jsonb := '[]'::jsonb;
  plan jsonb;
begin
  if not public.is_nxq_owner() then
    raise exception 'Owner access required.';
  end if;

  if decision not in ('request_revisions','mark_ready') then
    raise exception 'Invalid Commerce review decision.';
  end if;

  select *
  into intake_row
  from public.commerce_intakes
  where client_id = target_client_id
  for update;

  if intake_row.id is null then
    raise exception 'Commerce intake not found.';
  end if;

  if decision = 'request_revisions' then
    update public.commerce_intakes
    set status = 'needs_more_info',
        owner_review_status = 'revisions_requested',
        owner_note = nullif(trim(owner_note_text), ''),
        owner_reviewed_at = now(),
        updated_at = now()
    where client_id = target_client_id;

    insert into public.client_messages (
      client_id, sender_type, message, needs_owner_review, ai_handled
    ) values (
      target_client_id,
      'owner',
      coalesce(
        nullif(trim(owner_note_text), ''),
        public.brand_company_name()||' needs a few Commerce setup revisions before the storefront build can begin.'
      ),
      false,
      false
    );

    return jsonb_build_object('status','revisions_requested');
  end if;

  select count(*)::integer
  into product_total
  from public.commerce_products
  where client_id = target_client_id;

  select count(*)::integer
  into missing_images
  from public.commerce_products p
  where p.client_id = target_client_id
    and not exists (
      select 1
      from public.commerce_product_media m
      where m.product_id = p.id
    );

  select count(*)::integer
  into missing_categories
  from public.commerce_products
  where client_id = target_client_id
    and category_id is null;

  if intake_row.status not in ('submitted','approved') then
    blockers := blockers || jsonb_build_array('Submit the Commerce setup sheet for owner review.');
  end if;

  if product_total <= 0 then
    blockers := blockers || jsonb_build_array('Add at least one product draft.');
  end if;

  if missing_images > 0 then
    blockers := blockers || jsonb_build_array(format('%s product(s) still need a photo.', missing_images));
  end if;

  if missing_categories > 0 then
    blockers := blockers || jsonb_build_array(format('%s product(s) still need a category.', missing_categories));
  end if;

  if jsonb_array_length(blockers) > 0 then
    raise exception 'Commerce workspace is not ready for build: %', blockers::text;
  end if;

  plan := jsonb_build_object(
    'store_name', intake_row.store_name,
    'website_transition_mode', intake_row.website_transition_mode,
    'layout_style', intake_row.layout_style,
    'scroll_behavior', intake_row.scroll_behavior,
    'animation_intensity', intake_row.animation_intensity,
    'fulfillment_methods', intake_row.fulfillment_methods,
    'shipping_regions', intake_row.shipping_regions,
    'payment_provider', intake_row.requested_payment_provider,
    'required_pages', intake_row.required_pages,
    'special_features', intake_row.special_features,
    'product_count', product_total,
    'generated_at', now()
  );

  update public.commerce_intakes
  set status = 'approved',
      owner_review_status = 'ready_for_build',
      owner_note = nullif(trim(owner_note_text), ''),
      owner_reviewed_at = now(),
      approved_at = now(),
      build_plan = plan,
      updated_at = now()
  where client_id = target_client_id;

  insert into public.client_messages (
    client_id, sender_type, message, needs_owner_review, ai_handled
  ) values (
    target_client_id,
    'owner',
    coalesce(
      nullif(trim(owner_note_text), ''),
      'Your Commerce setup is approved and ready for the storefront build phase.'
    ),
    false,
    false
  );

  return jsonb_build_object(
    'status','ready_for_build',
    'build_plan',plan
  );
end;
$function$;

-- route_data_subject_request
CREATE OR REPLACE FUNCTION public.route_data_subject_request()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if new.status <> 'submitted' then return new; end if;

  if new.request_type = 'delete' then
    update public.data_subject_requests
    set status='identity_check',
        result=coalesce(result,'{}'::jsonb)||jsonb_build_object(
          'automation_route','step_up_identity_required',
          'destructive_action_started',false,
          'reason','Account deletion requires identity re-verification before destructive processing.'
        ),
        updated_at=now()
    where id=new.id;

    if new.client_id is not null then
      insert into public.notification_deliveries(client_id,channel,recipient_kind,template_key,subject,body,priority,metadata)
      values(new.client_id,'in_app','client','privacy_delete_identity_check','Identity check required','Your deletion request was received. '||public.brand_company_name()||' requires identity verification before any destructive account action.', 'high', jsonb_build_object('data_request_id',new.id,'request_code',new.request_code));
    end if;
    return new;
  end if;

  update public.data_subject_requests set status='queued',updated_at=now() where id=new.id;

  perform public.enqueue_automation_job(
    new.client_id,
    null,
    'process_data_subject_request',
    'data-request:'||new.id::text||':process:v1',
    jsonb_build_object('execution_target','edge','requires_external_worker',true,'data_subject_request_id',new.id,'request_type',new.request_type),
    now(),30
  );

  return new;
end;
$function$;

-- run_automation_worker
CREATE OR REPLACE FUNCTION public.run_automation_worker(worker_name text DEFAULT 'nxq-backend-worker'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  job_row public.automation_jobs%rowtype;
  controls_row public.client_automation_controls%rowtype;
  processed_count integer := 0;
  completed_count integer := 0;
  failed_count integer := 0;
  active_project_id uuid;
begin
  for job_row in
    select j.*
    from public.automation_jobs j
    where j.execution_target = 'backend'
      and j.status in ('queued','failed')
      and j.run_after <= now()
      and j.attempts < j.max_attempts
    order by j.priority asc, j.run_after asc, j.created_at asc
    limit 25
    for update skip locked
  loop
    processed_count := processed_count + 1;

    select * into controls_row
    from public.client_automation_controls
    where client_id = job_row.client_id;

    if controls_row.automation_paused or not controls_row.automation_enabled then
      update public.automation_jobs
      set status = 'blocked', last_error = coalesce(controls_row.pause_reason, 'Client automation is paused or disabled.')
      where id = job_row.id;
      continue;
    end if;

    update public.automation_jobs
    set status = 'running', attempts = attempts + 1, locked_at = now(), locked_by = worker_name, last_error = null
    where id = job_row.id;

    begin
      if job_row.job_type = 'ensure_project_workspace' then
        select id into active_project_id
        from public.projects
        where client_id = job_row.client_id
        order by created_at desc
        limit 1;

        if active_project_id is null then
          insert into public.projects (client_id, project_name, stage, build_plan)
          select id, business_name || ' Website Project', 'planning', '{}'::jsonb
          from public.clients
          where id = job_row.client_id
          returning id into active_project_id;
        end if;

        update public.automation_jobs
        set project_id = active_project_id,
            status = 'completed',
            result = jsonb_build_object('project_id', active_project_id, 'workspace_ready', true),
            completed_at = now(), locked_at = null, locked_by = null
        where id = job_row.id;

      elsif job_row.job_type = 'create_onboarding_welcome' then
        if not exists (
          select 1
          from public.client_messages
          where client_id = job_row.client_id
            and sender_type::text = 'system'
            and message like 'Your project is approved. % has started your onboarding workflow and will show your next required step in the Client Portal.'
        ) then
          insert into public.client_messages (client_id, sender_type, message, needs_owner_review, ai_handled)
          values (
            job_row.client_id,
            'system',
            'Your project is approved. '||public.brand_company_name()||' has started your onboarding workflow and will show your next required step in the Client Portal.',
            false,
            true
          );
        end if;

        update public.automation_jobs
        set status = 'completed',
            result = jsonb_build_object('welcome_created', true),
            completed_at = now(), locked_at = null, locked_by = null
        where id = job_row.id;

      else
        update public.automation_jobs
        set status = 'blocked',
            last_error = 'No deterministic backend handler is registered for this backend job type.',
            locked_at = null, locked_by = null
        where id = job_row.id;
      end if;

      if exists (select 1 from public.automation_jobs where id = job_row.id and status = 'completed') then
        completed_count := completed_count + 1;
        update public.client_automation_controls
        set last_automation_at = now()
        where client_id = job_row.client_id;
      end if;

      insert into public.automation_audit_log (client_id, project_id, automation_job_id, event_type, details)
      select client_id, project_id, id, 'job_worker_result',
             jsonb_build_object('job_type', job_type, 'execution_target', execution_target, 'status', status, 'attempts', attempts)
      from public.automation_jobs where id = job_row.id;

    exception when others then
      failed_count := failed_count + 1;

      update public.automation_jobs
      set status = case when attempts >= max_attempts then 'failed' else 'queued' end,
          last_error = sqlerrm,
          run_after = now() + make_interval(mins => least(60, greatest(5, attempts * 5))),
          locked_at = null,
          locked_by = null
      where id = job_row.id;

      if (select attempts >= max_attempts from public.automation_jobs where id = job_row.id) then
        insert into public.automation_escalations (
          client_id, project_id, automation_job_id, escalation_type, severity, title, summary, details
        ) values (
          job_row.client_id,
          job_row.project_id,
          job_row.id,
          'automation_job_exhausted',
          'high',
          'Automation job needs owner attention',
          'A backend automation job exhausted its retry limit.',
          jsonb_build_object('job_type', job_row.job_type, 'execution_target', job_row.execution_target, 'error', sqlerrm)
        );
      end if;
    end;
  end loop;

  return jsonb_build_object(
    'ok', true,
    'processed', processed_count,
    'completed', completed_count,
    'failed', failed_count,
    'execution_target', 'backend',
    'worker', worker_name,
    'ran_at', now()
  );
end;
$function$;

-- save_my_commerce_intake
CREATE OR REPLACE FUNCTION public.save_my_commerce_intake(intake_payload jsonb, submit_for_review boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  client_uuid uuid;
  existing_row public.commerce_intakes%rowtype;
  saved_row public.commerce_intakes%rowtype;
  clean_store_name text;
  clean_status text;
  fulfillment_value jsonb;
  transition_value text;
  scroll_value text;
  animation_value text;
  reveal_value text;
  transition_style_value text;
  hover_value text;
  layout_value text;
begin
  client_uuid := public.current_client_id();

  if client_uuid is null then
    raise exception 'Client workspace not found.';
  end if;

  if intake_payload is null or jsonb_typeof(intake_payload) <> 'object' then
    raise exception 'Commerce intake payload must be an object.';
  end if;

  select * into existing_row
  from public.commerce_intakes
  where client_id = client_uuid
  for update;

  if existing_row.status in ('approved','archived') then
    raise exception 'This Commerce intake can no longer be edited by the client.';
  end if;

  clean_store_name := nullif(trim(coalesce(intake_payload->>'store_name', '')), '');

  if submit_for_review and clean_store_name is null then
    raise exception 'Store name is required before submission.';
  end if;

  fulfillment_value := coalesce(intake_payload->'fulfillment_methods', '[]'::jsonb);
  if jsonb_typeof(fulfillment_value) <> 'array' then
    raise exception 'Fulfillment methods must be an array.';
  end if;

  transition_value := coalesce(nullif(intake_payload->>'website_transition_mode',''), existing_row.website_transition_mode, 'not_selected');
  scroll_value := coalesce(nullif(intake_payload->>'scroll_behavior',''), 'smooth');
  animation_value := coalesce(nullif(intake_payload->>'animation_intensity',''), 'balanced');
  reveal_value := coalesce(nullif(intake_payload->>'section_reveal_style',''), 'fade_up');
  transition_style_value := coalesce(nullif(intake_payload->>'page_transition_style',''), 'fade');
  hover_value := coalesce(nullif(intake_payload->>'product_card_hover_style',''), 'lift');
  layout_value := coalesce(nullif(intake_payload->>'layout_style',''), 'modern_grid');

  if transition_value not in ('not_selected','new_build','replace_existing','rebuild_with_existing_content','connect_existing_supported_site','nxq_review') then
    raise exception 'Invalid website transition choice.';
  end if;
  if scroll_value not in ('standard','smooth','section_snap','custom') then raise exception 'Invalid scroll behavior.'; end if;
  if animation_value not in ('none','subtle','balanced','cinematic','custom') then raise exception 'Invalid animation intensity.'; end if;
  if reveal_value not in ('none','fade_up','slide_up','slide_side','scale','mixed','custom') then raise exception 'Invalid section reveal style.'; end if;
  if transition_style_value not in ('none','fade','slide','morph','custom') then raise exception 'Invalid page transition style.'; end if;
  if hover_value not in ('none','lift','image_swap','zoom','glow','custom') then raise exception 'Invalid product card hover style.'; end if;
  if layout_value not in ('modern_grid','editorial','minimal','luxury','bold','custom') then raise exception 'Invalid storefront layout style.'; end if;

  clean_status := case when submit_for_review then 'submitted' else 'draft' end;

  insert into public.commerce_intakes (
    client_id, status, store_name, business_model, product_count_range, product_types,
    category_plan, inventory_method, low_stock_rules, fulfillment_methods, shipping_regions,
    local_pickup_details, tax_requirements, customer_accounts_preference,
    guest_checkout_preference, returns_policy, refund_policy, payment_requirements,
    requested_payment_provider, current_store_url, product_data_source, integrations,
    storefront_style, brand_assets_notes, required_pages, special_features,
    launch_priority, additional_notes, website_transition_mode, scroll_behavior,
    animation_intensity, section_reveal_style, page_transition_style,
    product_card_hover_style, layout_style, parallax_enabled,
    sticky_sections_enabled, horizontal_scroll_enabled, reduce_motion_mobile,
    inspiration_urls, animation_notes, submitted_at, updated_at
  ) values (
    client_uuid,
    clean_status,
    clean_store_name,
    coalesce(nullif(intake_payload->>'business_model',''), 'physical_products'),
    nullif(trim(coalesce(intake_payload->>'product_count_range','')), ''),
    nullif(trim(coalesce(intake_payload->>'product_types','')), ''),
    nullif(trim(coalesce(intake_payload->>'category_plan','')), ''),
    coalesce(nullif(intake_payload->>'inventory_method',''), 'track_inventory'),
    nullif(trim(coalesce(intake_payload->>'low_stock_rules','')), ''),
    fulfillment_value,
    nullif(trim(coalesce(intake_payload->>'shipping_regions','')), ''),
    nullif(trim(coalesce(intake_payload->>'local_pickup_details','')), ''),
    nullif(trim(coalesce(intake_payload->>'tax_requirements','')), ''),
    coalesce(nullif(intake_payload->>'customer_accounts_preference',''), 'optional'),
    coalesce((intake_payload->>'guest_checkout_preference')::boolean, true),
    nullif(trim(coalesce(intake_payload->>'returns_policy','')), ''),
    nullif(trim(coalesce(intake_payload->>'refund_policy','')), ''),
    nullif(trim(coalesce(intake_payload->>'payment_requirements','')), ''),
    nullif(trim(coalesce(intake_payload->>'requested_payment_provider','')), ''),
    nullif(trim(coalesce(intake_payload->>'current_store_url','')), ''),
    nullif(trim(coalesce(intake_payload->>'product_data_source','')), ''),
    nullif(trim(coalesce(intake_payload->>'integrations','')), ''),
    nullif(trim(coalesce(intake_payload->>'storefront_style','')), ''),
    nullif(trim(coalesce(intake_payload->>'brand_assets_notes','')), ''),
    nullif(trim(coalesce(intake_payload->>'required_pages','')), ''),
    nullif(trim(coalesce(intake_payload->>'special_features','')), ''),
    nullif(trim(coalesce(intake_payload->>'launch_priority','')), ''),
    nullif(trim(coalesce(intake_payload->>'additional_notes','')), ''),
    transition_value,
    scroll_value,
    animation_value,
    reveal_value,
    transition_style_value,
    hover_value,
    layout_value,
    coalesce((intake_payload->>'parallax_enabled')::boolean, false),
    coalesce((intake_payload->>'sticky_sections_enabled')::boolean, false),
    coalesce((intake_payload->>'horizontal_scroll_enabled')::boolean, false),
    coalesce((intake_payload->>'reduce_motion_mobile')::boolean, true),
    nullif(trim(coalesce(intake_payload->>'inspiration_urls','')), ''),
    nullif(trim(coalesce(intake_payload->>'animation_notes','')), ''),
    case when submit_for_review then now() else null end,
    now()
  )
  on conflict (client_id) do update set
    status = excluded.status,
    store_name = excluded.store_name,
    business_model = excluded.business_model,
    product_count_range = excluded.product_count_range,
    product_types = excluded.product_types,
    category_plan = excluded.category_plan,
    inventory_method = excluded.inventory_method,
    low_stock_rules = excluded.low_stock_rules,
    fulfillment_methods = excluded.fulfillment_methods,
    shipping_regions = excluded.shipping_regions,
    local_pickup_details = excluded.local_pickup_details,
    tax_requirements = excluded.tax_requirements,
    customer_accounts_preference = excluded.customer_accounts_preference,
    guest_checkout_preference = excluded.guest_checkout_preference,
    returns_policy = excluded.returns_policy,
    refund_policy = excluded.refund_policy,
    payment_requirements = excluded.payment_requirements,
    requested_payment_provider = excluded.requested_payment_provider,
    current_store_url = excluded.current_store_url,
    product_data_source = excluded.product_data_source,
    integrations = excluded.integrations,
    storefront_style = excluded.storefront_style,
    brand_assets_notes = excluded.brand_assets_notes,
    required_pages = excluded.required_pages,
    special_features = excluded.special_features,
    launch_priority = excluded.launch_priority,
    additional_notes = excluded.additional_notes,
    website_transition_mode = excluded.website_transition_mode,
    scroll_behavior = excluded.scroll_behavior,
    animation_intensity = excluded.animation_intensity,
    section_reveal_style = excluded.section_reveal_style,
    page_transition_style = excluded.page_transition_style,
    product_card_hover_style = excluded.product_card_hover_style,
    layout_style = excluded.layout_style,
    parallax_enabled = excluded.parallax_enabled,
    sticky_sections_enabled = excluded.sticky_sections_enabled,
    horizontal_scroll_enabled = excluded.horizontal_scroll_enabled,
    reduce_motion_mobile = excluded.reduce_motion_mobile,
    inspiration_urls = excluded.inspiration_urls,
    animation_notes = excluded.animation_notes,
    submitted_at = case when submit_for_review then now() else public.commerce_intakes.submitted_at end,
    updated_at = now()
  returning * into saved_row;

  if submit_for_review then
    insert into public.owner_approval_requests (
      client_id, request_type, title, summary, recommended_action, risk_level, options
    )
    select
      client_uuid,
      'commerce_intake_review',
      'Commerce intake ready for review',
      format('Commerce setup for %s has been submitted. Transition: %s. Layout: %s. Motion: %s.', clean_store_name, transition_value, layout_value, animation_value),
      'Review migration, storefront design, motion settings, fulfillment, and checkout requirements before beginning the build.',
      'medium'::public.risk_level,
      '["review_commerce_intake"]'::jsonb
    where not exists (
      select 1 from public.owner_approval_requests
      where client_id = client_uuid
        and request_type = 'commerce_intake_review'
        and status = 'pending'
    );
  end if;

  return jsonb_build_object(
    'id', saved_row.id,
    'status', saved_row.status,
    'submitted_at', saved_row.submitted_at,
    'message', case
      when submit_for_review then 'Commerce intake submitted for '||public.brand_company_name()||' review.'
      else 'Commerce intake draft saved.'
    end
  );
end;
$function$;

-- save_my_commerce_product_images
CREATE OR REPLACE FUNCTION public.save_my_commerce_product_images(product_uuid uuid, image_urls_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  client_uuid uuid;
  image_url text;
  image_count integer;
begin
  client_uuid := public.current_client_id();
  if client_uuid is null then
    raise exception 'Client workspace not found.';
  end if;

  if jsonb_typeof(image_urls_payload) <> 'array' then
    raise exception 'Product images must be an array.';
  end if;

  image_count := jsonb_array_length(image_urls_payload);
  if image_count > 8 then
    raise exception 'A product can have up to 8 images.';
  end if;

  for image_url in select jsonb_array_elements_text(image_urls_payload)
  loop
    if image_url !~ '^https://[^[:space:]]+/storage/v1/object/public/commerce-product-images/' then
      raise exception 'Every product image must come from protected % product storage.', public.brand_company_name();
    end if;
  end loop;

  update public.commerce_products
  set image_urls = image_urls_payload,
      updated_at = now()
  where id = product_uuid and client_id = client_uuid;

  if not found then
    raise exception 'Product was not found.';
  end if;

  return jsonb_build_object(
    'ok', true,
    'product_id', product_uuid,
    'image_urls', image_urls_payload
  );
end;
$function$;

-- save_my_commerce_website_content
CREATE OR REPLACE FUNCTION public.save_my_commerce_website_content(content_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  client_uuid uuid;
  current_row public.commerce_website_content%rowtype;
  clean_slug text;
  clean_image text;
begin
  client_uuid := public.current_client_id();
  if client_uuid is null then raise exception 'Client workspace not found.'; end if;

  perform public.get_my_commerce_website_content();
  select * into current_row from public.commerce_website_content where client_id = client_uuid for update;

  clean_slug := lower(regexp_replace(trim(coalesce(content_payload->>'custom_page_slug', 'updates')), '[^a-zA-Z0-9-]+', '-', 'g'));
  clean_slug := trim(both '-' from clean_slug);
  if clean_slug = '' then clean_slug := 'updates'; end if;
  if clean_slug in ('products', 'store', 'cart', 'checkout', 'admin', 'client', 'owner') then
    raise exception 'Choose a different custom page URL.';
  end if;

  clean_image := trim(coalesce(content_payload->>'custom_page_image_url', ''));
  if clean_image <> '' and clean_image !~ '^https://[^[:space:]]+/storage/v1/object/public/commerce-website-content/' then
    raise exception 'The custom page image must come from % website content storage.', public.brand_company_name();
  end if;

  update public.commerce_website_content set
    announcement_enabled = coalesce((content_payload->>'announcement_enabled')::boolean, false),
    announcement_text = left(trim(coalesce(content_payload->>'announcement_text', '')), 300),
    homepage_message_enabled = coalesce((content_payload->>'homepage_message_enabled')::boolean, false),
    homepage_message_heading = left(trim(coalesce(content_payload->>'homepage_message_heading', '')), 120),
    homepage_message_body = left(trim(coalesce(content_payload->>'homepage_message_body', '')), 2000),
    verse_enabled = coalesce((content_payload->>'verse_enabled')::boolean, false),
    verse_text = left(trim(coalesce(content_payload->>'verse_text', '')), 1200),
    verse_reference = left(trim(coalesce(content_payload->>'verse_reference', '')), 120),
    verse_message = left(trim(coalesce(content_payload->>'verse_message', '')), 600),
    story_heading = left(trim(coalesce(content_payload->>'story_heading', '')), 160),
    story_body = left(trim(coalesce(content_payload->>'story_body', '')), 4000),
    contact_phone = left(trim(coalesce(content_payload->>'contact_phone', '')), 80),
    contact_email = left(lower(trim(coalesce(content_payload->>'contact_email', ''))), 200),
    business_hours = left(trim(coalesce(content_payload->>'business_hours', '')), 1000),
    pickup_details = left(trim(coalesce(content_payload->>'pickup_details', '')), 2000),
    shipping_policy = left(trim(coalesce(content_payload->>'shipping_policy', '')), 5000),
    returns_policy = left(trim(coalesce(content_payload->>'returns_policy', '')), 5000),
    custom_order_policy = left(trim(coalesce(content_payload->>'custom_order_policy', '')), 5000),
    instagram_url = left(trim(coalesce(content_payload->>'instagram_url', '')), 500),
    facebook_url = left(trim(coalesce(content_payload->>'facebook_url', '')), 500),
    tiktok_url = left(trim(coalesce(content_payload->>'tiktok_url', '')), 500),
    youtube_url = left(trim(coalesce(content_payload->>'youtube_url', '')), 500),
    custom_page_title = left(trim(coalesce(content_payload->>'custom_page_title', '')), 160),
    custom_page_slug = clean_slug,
    custom_page_body = left(trim(coalesce(content_payload->>'custom_page_body', '')), 12000),
    custom_page_image_url = clean_image,
    custom_page_button_text = left(trim(coalesce(content_payload->>'custom_page_button_text', '')), 80),
    custom_page_button_url = left(trim(coalesce(content_payload->>'custom_page_button_url', '')), 500),
    custom_page_show_in_menu = coalesce((content_payload->>'custom_page_show_in_menu')::boolean, false),
    custom_page_published = case when current_row.custom_page_addon_enabled then coalesce((content_payload->>'custom_page_published')::boolean, false) else false end,
    updated_at = now()
  where client_id = client_uuid;

  return (select to_jsonb(c) from public.commerce_website_content c where c.client_id = client_uuid);
end;
$function$;

-- submit_current_account_data_request
CREATE OR REPLACE FUNCTION public.submit_current_account_data_request(target_request_type text, target_scope jsonb DEFAULT '{}'::jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare account_uuid uuid; client_uuid uuid; request_uuid uuid;
begin
  if target_request_type not in ('export','delete','correct','restrict','consent_withdrawal') then raise exception 'Unsupported data request type.'; end if;
  account_uuid:=public.current_nxq_account_id();
  if account_uuid is null then raise exception '% account not found.', public.brand_company_name(); end if;
  select id into client_uuid from public.clients where auth_user_id=auth.uid() order by created_at desc limit 1;
  if exists(select 1 from public.data_subject_requests r where r.nxq_account_id=account_uuid and r.request_type=target_request_type and r.status in ('submitted','identity_check','queued','processing','ready')) then raise exception 'A request of this type is already active.'; end if;
  insert into public.data_subject_requests(nxq_account_id,client_id,request_type,requested_by_auth_user_id,scope,due_at)
  values(account_uuid,client_uuid,target_request_type,auth.uid(),coalesce(target_scope,'{}'::jsonb),now()+interval '30 days') returning id into request_uuid;
  return request_uuid;
end; $function$;

-- submit_current_client_website_setup
CREATE OR REPLACE FUNCTION public.submit_current_client_website_setup(target_setup_report text, target_tier_key text, target_business_type text, target_service_area text, target_submission_kind text DEFAULT 'initial'::text, target_requested_field_key text DEFAULT NULL::text, target_requested_field_label text DEFAULT NULL::text, target_requested_info text DEFAULT NULL::text, target_client_answer text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
    raise exception 'A complete % website setup report is required.', public.brand_company_name();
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
    raise exception 'A signed % website setup report is required.', public.brand_company_name();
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
$function$;

-- submit_domain_connection_request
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
  linked_client_name text;
  linked_project_id uuid;
  inserted_domain_id uuid;
  inserted_approval_id uuid;
  approval_text text;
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

  select id, business_name
  into linked_client_id, linked_client_name
  from public.clients
  where auth_user_id = auth.uid()
  limit 1;

  if linked_client_id is null then
    raise exception 'No client profile is linked to this login.';
  end if;

  select id
  into linked_project_id
  from public.projects
  where client_id = linked_client_id
  order by created_at desc
  limit 1;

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
    'owner_review',
    clean_registrar,
    clean_dns_provider,
    ownership_confirmed,
    clean_notes
  )
  returning id into inserted_domain_id;

  approval_text := concat_ws(
    E'\n',
    'NXQ DOMAIN CONNECTION REVIEW',
    '',
    'Client: ' || linked_client_name,
    'Domain: ' || clean_domain,
    'Domain type: client owned',
    'Status: owner review',
    'Registrar: ' || coalesce(clean_registrar, 'Not provided'),
    'DNS provider: ' || coalesce(clean_dns_provider, 'Not provided'),
    'Ownership confirmed: yes',
    '',
    'Client notes:',
    coalesce(clean_notes, 'No notes provided.'),
    '',
    'Owner safety rule:',
    'Client owns this domain. '||public.brand_company_name()||' may connect website hosting and provide DNS instructions, but '||public.brand_company_name()||' must not take ownership of the domain.',
    '',
    'Recommended owner action:',
    'Approve the domain connection only if the domain looks correct for this client. Then provide DNS instructions or mark as waiting for DNS.'
  );

  insert into public.owner_approval_requests (
    client_id,
    project_id,
    request_type,
    title,
    summary,
    recommended_action,
    risk_level,
    status
  )
  values (
    linked_client_id,
    linked_project_id,
    'domain_connection_review',
    'Domain connection review needed',
    linked_client_name || ' requested to connect ' || clean_domain || '. Client confirmed they own/control the domain.',
    approval_text,
    'medium',
    'pending'
  )
  returning id into inserted_approval_id;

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
      'approval_id', inserted_approval_id,
      'domain_name', clean_domain,
      'registrar_name', clean_registrar,
      'dns_provider', clean_dns_provider,
      'source', 'client_portal_rpc'
    )
  );

  return jsonb_build_object(
    'ok', true,
    'message', 'Domain request submitted for review.',
    'domain_id', inserted_domain_id,
    'approval_id', inserted_approval_id,
    'domain_name', clean_domain
  );
end;
$function$;

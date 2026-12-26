-- Migration 353 (promoted from draft 79 on 2026-12-26, owner said yes in chat). Automatic messages in plain words, only for things a client has, and not over and over.
-- Found 2026-12-26 on staging: a store client got the same reminder about a website they never bought every three days, with the database's own word for the missing answer.
-- What it changes:
--   1. The website check (evaluate_client_onboarding) leaves clients without a website part alone and clears what it left behind on them. Their project and store are not touched.
--   2. A reminder names the missing answers in plain words, is sent at most three times (at once, after 3 days, after 7 more), and starts over only when what is missing changes.
--      The owner still sees who is stuck (owner_clients_missing_build_answers).
--   3. Plain words in the other automatic messages: welcome, store plan approved, store setup answers, one more detail, delete request.
--   4. A website change writes two messages (accepted, live) and not four; questions, refusals and problems are still told.
--   5. A client is told when their service is paused for an open payment, when a cancelled plan is brought back, and when they are open again.
--   6. The launch journey knows two more moments: a cancelled plan, and a first website that waits for the client's look.
--   7. New account IDs start with TER- and existing NXQ- ones are renamed the same way. Nothing looks an account up by this text; rows are tied by their own id.
-- Messages already sent are not changed or deleted; the portal shows the old ones in plain words (src/lib/plainMessages.ts).
-- After it is applied: nothing to switch on. The pages work with and without it.
-- Undo: run the older text of the functions again (332, 335, 336, 339, 344), drop the trigger nxq_notify_account_state and the three new functions, and set the default of nxq_accounts.nxq_id back.

-- A website is part of what this client has: a website plan or part that is not cancelled, a website that is already online, or no list of products at all (older accounts).
create or replace function public.nxq_client_has_website_part(target_client_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select not exists (select 1 from public.client_products cp where cp.client_id = target_client_id)
    or exists (select 1 from public.client_products cp where cp.client_id = target_client_id and cp.status <> 'cancelled'
                and cp.product_family_slug in ('business', 'menu', 'property', 'multi-location', 'enterprise-systems'))
    or exists (select 1 from public.project_deployment_configs d where d.client_id = target_client_id and d.last_deployment_status = 'published')
$$;

-- "your business phone and the style you like": the same words as src/lib/missingBuildAnswers.ts.
create or replace function public.nxq_missing_answer_words(missing_fields jsonb)
returns text
language sql
immutable
set search_path = public
as $$
  with named as (
    select w.words, f.position, count(*) over () as total
    from jsonb_array_elements_text(missing_fields) with ordinality as f(field, position)
    join (values
      ('contact_name', 'your name'), ('contact_email', 'your email'), ('contact_phone', 'your business phone'), ('business_type', 'your industry'),
      ('service_area', 'the town or area you work in'), ('services', 'your services'), ('goals', 'what makes you different'), ('desired_style', 'the style you like')
    ) as w(field, words) on w.field = f.field
  ), numbered as (select words, total, row_number() over (order by position) as at from named)
  select coalesce(string_agg(case when at = 1 then '' when at = total then ' and ' else ', ' end || words, '' order by at), 'a few details') from numbered
$$;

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

  -- A client with only a store or a booking page has no website to plan. What an earlier check left on them is cleared, so nothing waits for an answer nobody needs.
  if not public.nxq_client_has_website_part(target_client_id) then
    update public.client_onboarding_state
    set status = 'completed', missing_fields = '[]'::jsonb, next_step = null, updated_at = now()
    where client_id = target_client_id and status in ('waiting_for_intake', 'needs_information');
    update public.projects
    set current_blocker = null, next_step = null
    where client_id = target_client_id and current_blocker = 'Waiting for client onboarding information.';
    return jsonb_build_object('ok', true, 'skipped', true, 'reason', 'no_website_part');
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
    next_step_text := 'We still need ' || public.nxq_missing_answer_words(missing) || ' before we can build your website.';

    insert into public.client_onboarding_state (client_id, project_id, status, missing_fields, next_step)
    values (target_client_id, project_row.id, onboarding_status, missing, next_step_text)
    on conflict (client_id) do update
      set project_id = excluded.project_id,
          status = excluded.status,
          -- Something else is missing now: that is a new story, so it may be told again.
          reminder_count = case when client_onboarding_state.missing_fields is distinct from excluded.missing_fields then 0 else client_onboarding_state.reminder_count end,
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

-- run_onboarding_automation
CREATE OR REPLACE FUNCTION public.run_onboarding_automation()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  client_row record;
  state_row public.client_onboarding_state%rowtype;
  evaluation jsonb;
  evaluated_count integer := 0;
  reminders_created_count integer := 0;
  reminder_message text;
begin
  for client_row in
    select id
    from public.clients
    where status::text in ('approved', 'active')
    order by created_at asc
  loop
    evaluation := public.evaluate_client_onboarding(client_row.id);
    evaluated_count := evaluated_count + 1;

    select * into state_row
    from public.client_onboarding_state
    where client_id = client_row.id;

    -- At most three times: at once, after 3 days, after 7 more. A cancelled or paused client is left alone.
    if state_row.status in ('waiting_for_intake', 'needs_information')
       and state_row.reminder_count < 3
       and (
         state_row.last_reminder_at is null
         or state_row.last_reminder_at <= now() - case when state_row.reminder_count >= 2 then interval '7 days' else interval '3 days' end
       )
       and not exists (select 1 from public.clients c where c.id = client_row.id and (c.cancelled_at is not null or c.paused_at is not null)) then
      reminder_message := coalesce(state_row.next_step, 'We still need a few details before we can build your website.')
        || case when state_row.missing_fields <@ '["contact_phone", "service_area"]'::jsonb then ' You can type it in at the top of your portal home.' else ' Please send it to us in a message.' end;

      if not exists (
        select 1
        from public.client_messages
        where client_id = client_row.id
          and sender_type::text = 'system'
          and message = reminder_message
          and created_at >= now() - interval '3 days'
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
          reminder_message,
          false,
          true
        );

        update public.client_onboarding_state as onboarding
        set reminder_count = onboarding.reminder_count + 1,
            last_reminder_at = now()
        where onboarding.client_id = client_row.id;

        insert into public.automation_audit_log (
          client_id, project_id, event_type, details
        ) values (
          client_row.id,
          state_row.project_id,
          'onboarding_reminder_created',
          jsonb_build_object('missing_fields', state_row.missing_fields)
        );

        reminders_created_count := reminders_created_count + 1;
      end if;
    end if;
  end loop;

  return jsonb_build_object(
    'ok', true,
    'evaluated_clients', evaluated_count,
    'reminders_created', reminders_created_count,
    'ran_at', now()
  );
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
            and (message like 'Your project is approved. % has started your onboarding workflow and will show your next required step in the Client Portal.'
              or message = 'You are approved and we have started. Your next step always shows on your portal home.')
        ) then
          insert into public.client_messages (client_id, sender_type, message, needs_owner_review, ai_handled)
          values (
            job_row.client_id,
            'system',
            'You are approved and we have started. Your next step always shows on your portal home.',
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

-- provision_commerce_onboarding
CREATE OR REPLACE FUNCTION public.provision_commerce_onboarding(target_client_id uuid)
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
        and (message like 'Your % Commerce plan is approved.%' or message like 'Your store plan is approved.%')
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
          when detected then format('Your store plan is approved. We found your website at %s and filled in what we could. Open Store to check it and add your products.', detected_url)
          else 'Your store plan is approved. Open Store to add your first product.'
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
        'We need a few changes to your store setup before we can go on. Open the setup form in Store.'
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
      'Your store setup is approved. We take it from here.'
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

  message_value:='We need one more detail from you. '||field_label_value||': '||request_value;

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

-- nxq_notify_client_message: it tells "one more detail needed" from an ordinary message by how the question starts, so it knows the new start too.
CREATE OR REPLACE FUNCTION public.nxq_notify_client_message()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare who text := coalesce((select business_name from public.clients where id = new.client_id), 'A client');
begin
  if new.client_id is null then return null; end if;
  if new.sender_type::text = 'client' then
    if new.message like '[Activation request]%' then
      perform public.nxq_account_notice(new.client_id, 'owner', 'account_owner_client_paid', 'A client says they paid', who || ' says they paid. Check the payment, then mark it received on your Billing page.', interval '1 hour');
    elsif new.message like '[Payment request]%' then
      perform public.nxq_account_notice(new.client_id, 'owner', 'account_owner_payment_link', 'A client wants to pay', who || ' asked how to pay for their plan.', interval '1 hour');
    elsif new.message like '[Cancellation request]%' then
      perform public.nxq_account_notice(new.client_id, 'owner', 'account_owner_cancel_request', 'A client asked to cancel', who || ' asked to cancel their plan.', interval '1 hour');
    else
      perform public.nxq_account_notice(new.client_id, 'owner', 'account_owner_client_message', 'New client message', who || ' sent a message.', interval '15 minutes');
    end if;
  elsif new.sender_type::text = 'owner' then
    if new.message like public.brand_company_name() || ' needs more setup information%' or new.message like 'We need one more detail from you. %' then
      perform public.nxq_account_notice(new.client_id, 'client', 'account_more_info_needed', 'One more detail needed', public.brand_company_name() || ' needs one more detail before your website can be built. The question is at the top of your portal.', interval '1 minute');
    else
      perform public.nxq_account_notice(new.client_id, 'client', 'account_team_message', 'New message from the team', 'The ' || public.brand_company_name() || ' team wrote to you. Read it under Messages in your portal.', interval '15 minutes');
    end if;
  end if;
  return null;
exception when others then return null;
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
      values(new.client_id,'in_app','client','privacy_delete_identity_check','We check that it is you','We got your request to delete your data. Before anything is deleted, we check that it is really you.', 'high', jsonb_build_object('data_request_id',new.id,'request_code',new.request_code));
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

-- notify_change_request_state
CREATE OR REPLACE FUNCTION public.notify_change_request_state()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare msg text;
begin
  if old.status is not distinct from new.status then return new; end if;
  msg := case new.status
    when 'queued' then 'Your website change is accepted and will be built.'
    when 'published' then case when new.automation_plan->>'owner_decision' = 'done' then 'The change you asked for is done.' else 'Your website change is live.' end
    when 'needs_info' then 'We have a question about your website change. Answer it under Website changes.'
    when 'blocked' then 'A person on our team looks at your website change. We tell you when it is decided.'
    when 'failed' then 'Your website change did not work the first time. A person on our team looks at it.'
    else null end;
  if msg is not null then
    insert into public.notification_deliveries(client_id,project_id,channel,recipient_kind,template_key,subject,body,priority,metadata)
    values(new.client_id,new.project_id,'in_app','client','website_change_status','Website change update',msg,
      case when new.status in ('failed','blocked') then 'high' else 'normal' end,
      jsonb_build_object('change_request_id',new.id,'request_code',new.request_code,'status',new.status));
  end if;
  return new;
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

  if client_row.cancelled_at is not null then
    stage_key := 'stopped';
    stage_title := 'Your plan is cancelled';
    stage_detail := 'Nothing is billed any more and nothing new is built. You can still sign in and download your data.';
    action_owner := 'client';
    action_title := 'Write to us if this is a mistake';
    action_detail := 'Send us a message from your portal home and we sort it out with you.';
    action_href := '/client';
  elsif denied then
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
  elsif public.current_client_site_look()->>'state' = 'waiting' then
    attention_required := true;
    stage_key := 'launch';
    stage_title := 'Your website is ready to look at';
    stage_detail := 'Have a look before it goes online. If you do nothing, it goes online by itself on the day shown on your portal home.';
    action_owner := 'client';
    action_title := 'Look at your new website';
    action_detail := 'Open it, then put it online or tell us what to change.';
    action_href := '/client';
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
    jsonb_build_object('key','domain','title','Domain connection','status',case when domain_row.id is null then 'optional' when domain_row.automation_state='connected' and domain_row.ssl_status in ('active','ready') then 'complete' when domain_row.automation_state='action_required' or domain_row.action_required_message is not null then 'action_required' else 'processing' end,'detail',case when domain_row.id is null then 'You can submit a domain now or connect one later.' when domain_row.automation_state='connected' and domain_row.ssl_status in ('active','ready') then domain_row.domain_name||' is connected with SSL.' when domain_row.automation_state='action_required' or domain_row.action_required_message is not null then coalesce(domain_row.action_required_message,'Your registrar needs a DNS update.') else public.brand_company_name()||' is checking '||domain_row.domain_name||' automatically.' end,'href','/client/domain'),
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

-- Three moments a client only noticed by opening the portal. Never stops the change itself.
create or replace function public.nxq_notify_account_state()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.billing_status::text = 'frozen' and old.billing_status::text is distinct from 'frozen' then
    perform public.nxq_account_notice(new.id, 'client', 'account_service_paused', 'Your service is paused', 'Your payment is still open, so new work waits until it is settled. Open Billing in your portal to see how to pay, or write to us if something is wrong.', interval '1 day');
  elsif old.cancelled_at is not null and new.cancelled_at is null then
    perform public.nxq_account_notice(new.id, 'client', 'account_back', 'Welcome back', 'Your plan is back. We are still switching things on, so new orders, requests and inquiries are not open yet. You get a message when they are.', interval '1 hour');
  elsif old.paused_at is not null and new.paused_at is null and new.cancelled_at is null then
    perform public.nxq_account_notice(new.id, 'client', 'account_open_again', 'You are open again', 'New orders, requests, inquiries and booking requests come in again.', interval '1 hour');
  end if;
  return null;
exception when others then return null;
end;
$$;

drop trigger if exists nxq_notify_account_state on public.clients;
create trigger nxq_notify_account_state
after update of billing_status, cancelled_at, paused_at on public.clients
for each row execute function public.nxq_notify_account_state();

revoke all on function public.nxq_client_has_website_part(uuid) from public, anon, authenticated;
revoke all on function public.nxq_missing_answer_words(jsonb) from public, anon, authenticated;
revoke all on function public.nxq_notify_account_state() from public, anon, authenticated;

alter table public.nxq_accounts alter column nxq_id set default ('TER-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 16)));
update public.nxq_accounts set nxq_id = 'TER-' || substr(nxq_id, 5) where nxq_id like 'NXQ-%';

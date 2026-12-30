-- 339 (promoted from draft 70, owner yes; NOT applied until the guarded staging run). Needs draft 55 (nxq_account_notice) first. The emails need dispatch-notifications deployed, and classify-business-change-request deployed so that a request
-- also reaches the owner when no AI is connected.
-- A change a client asks for in writing can stop in four ways: sent to owner review, waiting for an answer from the client, failed, or never sorted. Only redesigns had an owner
-- screen, and a client who was asked a question had no way to answer. Now:
--   1. owner_waiting_change_requests() lists everything that waits, and owner_decide_change_request() does something with it: ask the client, apply simple facts, rebuild the
--      website with what the client saved, mark it as done by hand, or say no with a reason. The existing build lane and all its checks stay the only way to a live website.
--   2. answer_current_client_change_request() lets the client answer. A question the automatic sorting asked is sorted again once; after that it goes to the owner, so it can never loop.
--   3. The owner hears about it when a request starts to wait, and the client hears it when the answer is no.
do $$ begin
  if to_regprocedure('public.nxq_account_notice(uuid,text,text,text,text,interval)') is null then raise exception 'Apply draft 55 (client basics) first.'; end if;
end $$;

-- A run in client_review only waits for the client's first look (draft 73); a change may go on then, and replaces it.
create or replace function public.owner_waiting_change_requests()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not exists (select 1 from public.owner_users where auth_user_id = auth.uid()) then raise exception 'Owner access required.'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', r.id, 'request_code', r.request_code, 'business_name', c.business_name, 'request_type', r.request_type, 'title', left(r.title, 200), 'description', left(r.description, 6000),
      'status', r.status, 'reason', left(nullif(btrim(coalesce(r.last_error, '')), ''), 500), 'question', left(r.automation_plan->>'question', 1000), 'answers', coalesce(r.automation_plan->'client_answers', '[]'::jsonb),
      'patch', coalesce(r.requested_payload->'patch', '{}'::jsonb), 'created_at', r.created_at, 'updated_at', r.updated_at,
      'client_ready', c.status::text in ('approved', 'active') and c.pipeline_stopped_at is null and not c.qa_only,
      'site_built', exists (select 1 from public.website_automation_runs w where w.project_id = r.project_id),
      'build_running', exists (select 1 from public.website_automation_runs w where w.project_id = r.project_id and w.status not in ('published', 'failed', 'cancelled', 'client_review'))
    ) order by (r.status = 'needs_info'), r.created_at)
    from public.website_change_requests r join public.clients c on c.id = r.client_id
    where r.status in ('blocked', 'failed', 'needs_info') or (r.status in ('submitted', 'classifying') and r.updated_at < now() - interval '1 day')
       or (r.status = 'queued' and coalesce(r.automation_plan->>'atomic_change_applied', '') <> 'true' and r.updated_at < now() - interval '1 day')), '[]'::jsonb);
end;
$$;
revoke all on function public.owner_waiting_change_requests() from public, anon, authenticated, service_role;
grant execute on function public.owner_waiting_change_requests() to authenticated;

create or replace function public.owner_decide_change_request(target_request_id uuid, decision text, words text default null, facts jsonb default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.website_change_requests%rowtype;
  clean text := nullif(btrim(coalesce(words, '')), '');
  clean_facts jsonb := '{}'::jsonb; item record; new_status text; job_id uuid; plan jsonb;
begin
  if not exists (select 1 from public.owner_users where auth_user_id = auth.uid()) then raise exception 'Owner access required.'; end if;
  if decision is null or decision not in ('ask', 'apply', 'rebuild', 'done', 'decline') then raise exception 'Unknown decision.'; end if;
  if length(clean) > 1000 then raise exception 'Write at most 1,000 characters.'; end if;
  if decision in ('ask', 'decline') and length(coalesce(clean, '')) < 5 then raise exception 'Write a few words for the client.'; end if;
  select * into r from public.website_change_requests where id = target_request_id for update;
  if not found then raise exception 'Change request was not found.'; end if;
  if r.status not in ('blocked', 'failed', 'needs_info', 'submitted', 'classifying', 'queued') or (r.status = 'queued' and coalesce(r.automation_plan->>'atomic_change_applied', '') = 'true') then
    raise exception 'This request is not waiting any more. Refresh the page.';
  end if;

  if decision in ('apply', 'rebuild') then
    if not exists (select 1 from public.clients c where c.id = r.client_id and c.status::text in ('approved', 'active') and c.pipeline_stopped_at is null and not c.qa_only) then
      raise exception 'This client is not approved or active, so their website cannot be updated.';
    end if;
    if not exists (select 1 from public.website_automation_runs w where w.project_id = r.project_id) then raise exception 'This website has not been built yet.'; end if;
    if exists (select 1 from public.website_automation_runs w where w.project_id = r.project_id and w.status not in ('published', 'failed', 'cancelled', 'client_review')) then
      raise exception 'A build is already running for this website. Try again when it is finished.';
    end if;
  end if;

  -- A new round starts clean: what an earlier build or an earlier try left behind must not be mistaken for this one.
  plan := coalesce(r.automation_plan, '{}'::jsonb) - array['website_automation_run_id', 'run_status', 'bootstrap_reserved', 'bootstrap_source', 'atomic_change_applied']
    || jsonb_build_object('owner_decision', decision, 'owner_decided_at', now());

  if decision = 'apply' then
    if jsonb_typeof(facts) is distinct from 'object' or facts = '{}'::jsonb then raise exception 'Fill in at least one fact to change.'; end if;
    for item in select key, value from jsonb_each(facts) loop
      if item.key in ('add_services', 'remove_services') then
        if jsonb_typeof(item.value) <> 'array' or jsonb_array_length(item.value) not between 1 and 12
           or exists (select 1 from jsonb_array_elements(item.value) v where jsonb_typeof(v) <> 'string' or length(btrim(v #>> '{}')) not between 1 and 120) then raise exception 'List 1 to 12 services, each at most 120 characters.'; end if;
      elsif item.key in ('contact_phone', 'contact_email', 'service_area', 'goals', 'desired_style', 'about') then
        if jsonb_typeof(item.value) <> 'string' or length(btrim(item.value #>> '{}')) not between 1 and (case when item.key in ('goals', 'about') then 2500 when item.key = 'desired_style' then 1800 when item.key = 'contact_email' then 180 when item.key = 'contact_phone' then 32 else 500 end) then
          raise exception 'One of the texts is empty or too long.'; end if;
        if item.key = 'contact_email' and btrim(item.value #>> '{}') !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then raise exception 'That is not an email address.'; end if;
        if item.key = 'contact_phone' and btrim(item.value #>> '{}') !~ '^[+() .0-9-]{7,32}$' then raise exception 'That is not a phone number.'; end if;
      else raise exception 'This fact cannot be changed here.'; end if;
      clean_facts := clean_facts || jsonb_build_object(item.key, item.value);
    end loop;
    job_id := public.enqueue_automation_job(r.client_id, r.project_id, 'website_apply_change_request', 'change-request:' || r.id || ':apply:owner:' || gen_random_uuid(),
      jsonb_build_object('execution_target', 'edge', 'change_request_id', r.id, 'requires_external_worker', true, 'risk_level', 'low', 'structured_safe', true, 'owner_approved', true), now(), 40);
    if job_id is null then raise exception 'Automatic work is paused for this client.'; end if;
    -- One request applies its facts to the website plan once. A second try with other facts needs that mark gone.
    update public.website_content_revisions set change_request_id = null where change_request_id = r.id and source = 'autonomous_safe_change';
    new_status := 'queued'; plan := plan || jsonb_build_object('route', 'owner_facts', 'risk_level', 'low', 'structured_safe', true);
  elsif decision = 'rebuild' then
    new_status := 'queued'; plan := plan || jsonb_build_object('route', 'owner_rebuild', 'atomic_change_applied', true, 'owner_approved_rebuild', true);
  elsif decision = 'ask' then
    new_status := 'needs_info'; plan := plan || jsonb_build_object('question', clean, 'asked_by', 'owner');
  elsif decision = 'done' then
    new_status := 'published';
  else
    new_status := 'cancelled';
  end if;
  if decision in ('done', 'decline') then plan := plan || jsonb_build_object('client_note', clean); end if;

  update public.website_change_requests set status = new_status, last_error = null, automation_plan = plan, updated_at = now(),
    risk_level = case when decision = 'apply' then 'low' else risk_level end,
    requested_payload = case when decision = 'apply' then jsonb_build_object('patch', clean_facts) else requested_payload end,
    completed_at = case when decision in ('done', 'decline') then now() else null end
   where id = r.id returning * into r;
  if decision = 'decline' then
    perform public.nxq_account_notice(r.client_id, 'client', 'account_change_declined', 'About the change you asked for', 'We could not make one of the changes you asked for. The reason is under Website changes in your portal.', interval '1 minute');
  end if;
  insert into public.automation_audit_log(client_id, project_id, event_type, actor_type, details)
  values (r.client_id, r.project_id, 'owner_decided_change_request', 'owner', jsonb_build_object('change_request_id', r.id, 'decision', decision, 'provider_action_performed', false));
  return jsonb_build_object('success', true, 'status', r.status);
end;
$$;
revoke all on function public.owner_decide_change_request(uuid, text, text, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.owner_decide_change_request(uuid, text, text, jsonb) to authenticated;

create or replace function public.answer_current_client_change_request(target_request_id uuid, answer_text text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare r public.website_change_requests%rowtype; clean text := btrim(coalesce(answer_text, '')); answers jsonb; plan jsonb; job_id uuid;
begin
  if length(clean) not between 2 and 2000 then raise exception 'Write an answer of 2 to 2,000 characters.'; end if;
  select q.* into r from public.website_change_requests q join public.clients c on c.id = q.client_id where q.id = target_request_id and c.auth_user_id = auth.uid() for update of q;
  if not found then raise exception 'Change request was not found.'; end if;
  if r.status <> 'needs_info' then raise exception 'This question is already answered.'; end if;
  answers := coalesce(r.automation_plan->'client_answers', '[]'::jsonb) || jsonb_build_object('question', r.automation_plan->>'question', 'answer', clean, 'at', now());
  plan := coalesce(r.automation_plan, '{}'::jsonb) - 'question' - 'asked_by' || jsonb_build_object('client_answers', answers);
  -- The first answer to a question the automatic sorting asked is sorted again. Everything else goes to a person: the owner asked, it is the second answer, or it no longer fits.
  if coalesce(r.automation_plan->>'asked_by', '') <> 'owner' and jsonb_array_length(answers) = 1 and length(r.description) + length(clean) < 5900 then
    job_id := public.enqueue_automation_job(r.client_id, r.project_id, 'classify_website_change_request', 'change-request:' || r.id || ':classify:answer:1',
      jsonb_build_object('execution_target', 'ai', 'change_request_id', r.id, 'requires_ai_worker', true, 'risk_level', r.risk_level, 'structured_safe', false, 'reason', 'client_answered'), now(), 35);
  end if;
  if job_id is not null then
    update public.website_change_requests set status = 'classifying', description = r.description || E'\n\nAnswer from the client: ' || clean, last_error = null, automation_plan = plan, updated_at = now() where id = r.id;
  else
    update public.website_change_requests set status = 'blocked', last_error = 'The client answered the question.', automation_plan = plan, updated_at = now() where id = r.id;
  end if;
  return jsonb_build_object('success', true);
end;
$$;
revoke all on function public.answer_current_client_change_request(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.answer_current_client_change_request(uuid, text) to authenticated;

create or replace function public.nxq_notify_waiting_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.nxq_account_notice(new.client_id, 'owner', 'account_owner_change_waiting', 'A website change waits for you',
    coalesce((select business_name from public.clients where id = new.client_id), 'A client') || case when new.status = 'failed' then ' asked for a website change that did not work.' else ' asked for a website change that needs you.' end || ' Open Exceptions to decide.', interval '15 minutes');
  return null;
exception when others then return null;
end;
$$;
revoke all on function public.nxq_notify_waiting_change() from public, anon, authenticated, service_role;
drop trigger if exists nxq_notify_waiting_change on public.website_change_requests;
create trigger nxq_notify_waiting_change after update of status on public.website_change_requests
  for each row when (new.status in ('blocked', 'failed') and old.status is distinct from new.status) execute function public.nxq_notify_waiting_change();

-- The same notices as before with plainer words: a person looks at a request that stopped, and nothing is said about "safe automated paths".
create or replace function public.notify_change_request_state()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare msg text;
begin
  if old.status is not distinct from new.status then return new; end if;
  msg := case new.status
    when 'queued' then 'Your website change is accepted and will be built.'
    when 'building' then 'We are building your website change now.'
    when 'preview_ready' then 'Your website change is built and has a preview.'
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
$$;

-- A client's own request always starts at the beginning, whatever way it is saved.
drop policy if exists client_insert_own_change_requests on public.website_change_requests;
create policy client_insert_own_change_requests on public.website_change_requests for insert to authenticated
with check (
  status = 'submitted' and automation_plan = '{}'::jsonb and last_error is null and completed_at is null and preview_url is null and published_url is null
  and requested_by_auth_user_id = auth.uid()
  and exists (select 1 from public.clients c where c.id = website_change_requests.client_id and c.auth_user_id = auth.uid())
  and exists (select 1 from public.projects p where p.id = website_change_requests.project_id and p.client_id = website_change_requests.client_id)
);

-- 306: promoted from draft 14 on 2026-12-11 (owner approved in chat); NOT applied until the guarded staging run. Database side of the NXQX AI receptionist (plan: docs/AI_RECEPTIONIST_PLAN.md, written 2026-12-02). Pairs with the draft Edge function
-- docs/drafts/functions/receptionist-call-webhook. Nothing here talks to a phone network or an AI provider; it decides WHO may be answered, counts minutes, records calls,
-- and turns a finished call into a lead (and, when exactly one booking workspace exists, a booking REQUEST, never a confirmation).
--
-- Rules the database enforces (so a bug in the function cannot get around them):
--  * Everything is OFF and fails closed: global switch off, no client allowed, minute cap 0 ("not set") until the OWNER sets them.
--  * Starting a call is ONE locked step (all checks plus the insert), so two calls arriving together cannot both slip under the concurrent-call limit.
--  * Order of checks: global switch, dialed number known, client allowed (not QA-only, denied, archived or dormant), owner permission AND client switch,
--    plan and billing (client_feature_access, 'lead_capture' for now, see README), minute cap set and not used up, concurrent calls, calls per caller per hour.
--  * A client can turn the receptionist OFF any time and can edit its own hand-off number and greeting; only the OWNER can allow it, set or raise the minute cap, or change the call limit.
--  * No audio and no transcript is stored in this draft. The caller's number is kept once, on the lead; calls keep only a one-way digest used for flood limits.
--  * The minute ledger is append-only (insert and read only, even for the service role) and one call can bill only once.
-- Additive: new tables and functions only. Drafts 05 and 13 stay parked.

create table if not exists public.receptionist_global_settings (
  singleton boolean primary key default true check (singleton),
  enabled boolean not null default false,
  max_concurrent_calls integer not null default 1 check (max_concurrent_calls between 0 and 20),
  per_caller_hourly_limit integer not null default 3 check (per_caller_hourly_limit between 1 and 50),
  updated_at timestamptz not null default now()
);
insert into public.receptionist_global_settings(singleton) values (true) on conflict (singleton) do nothing;

create table if not exists public.receptionist_numbers (
  id uuid primary key default gen_random_uuid(),
  phone_e164 text not null unique check (phone_e164 ~ '^\+[1-9][0-9]{6,14}$'),
  client_id uuid not null references public.clients(id) on delete cascade,
  status text not null default 'active' check (status in ('active', 'disabled')),
  created_at timestamptz not null default now()
);

create table if not exists public.receptionist_settings (
  client_id uuid primary key references public.clients(id) on delete cascade,
  owner_allowed boolean not null default false,
  enabled boolean not null default false,
  greeting_name text check (greeting_name is null or (length(btrim(greeting_name)) between 1 and 80 and greeting_name !~ '[[:cntrl:]]')),
  handoff_number text check (handoff_number is null or handoff_number ~ '^\+[1-9][0-9]{6,14}$'),
  monthly_minute_cap integer not null default 0 check (monthly_minute_cap between 0 and 100000),
  per_call_limit_seconds integer not null default 300 check (per_call_limit_seconds between 30 and 1800),
  urgent_keywords text[] not null default '{}' check (cardinality(urgent_keywords) <= 20),
  language text not null default 'en' check (language ~ '^[a-z]{2}(-[A-Z]{2})?$'),
  updated_at timestamptz not null default now(),
  check (not enabled or owner_allowed)
);

create table if not exists public.receptionist_calls (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  provider_key text not null check (provider_key ~ '^[a-z0-9_]{2,40}$'),
  provider_call_id text not null check (length(provider_call_id) between 4 and 200),
  status text not null default 'active' check (status in ('active', 'finished', 'blocked', 'unknown_end')),
  outcome text check (outcome is null or outcome in ('lead_created', 'booking_requested', 'handed_off', 'message_left', 'no_answer', 'error')),
  blocked_reason text check (blocked_reason is null or length(blocked_reason) <= 60),
  caller_digest text not null,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  duration_seconds integer check (duration_seconds is null or duration_seconds between 0 and 86400),
  billed_minutes integer check (billed_minutes is null or billed_minutes >= 0),
  summary text check (summary is null or length(summary) <= 500),
  lead_id uuid references public.client_leads(id) on delete set null,
  booking_request_id uuid references public.booking_appointment_requests(id) on delete set null,
  cost_cents integer check (cost_cents is null or cost_cents between 0 and 1000000),
  created_at timestamptz not null default now(),
  unique (provider_key, provider_call_id)
);
create index if not exists receptionist_calls_client_started_idx on public.receptionist_calls(client_id, started_at desc);
create index if not exists receptionist_calls_active_idx on public.receptionist_calls(started_at) where status = 'active';
create index if not exists receptionist_calls_digest_idx on public.receptionist_calls(caller_digest, started_at desc);

create table if not exists public.receptionist_minutes_ledger (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  call_id uuid not null unique references public.receptionist_calls(id) on delete cascade,
  month date not null,
  minutes_billed integer not null check (minutes_billed >= 0),
  created_at timestamptz not null default now()
);
create index if not exists receptionist_minutes_ledger_client_month_idx on public.receptionist_minutes_ledger(client_id, month);

alter table public.receptionist_global_settings enable row level security;
alter table public.receptionist_numbers enable row level security;
alter table public.receptionist_settings enable row level security;
alter table public.receptionist_calls enable row level security;
alter table public.receptionist_minutes_ledger enable row level security;
revoke all on table public.receptionist_global_settings, public.receptionist_numbers, public.receptionist_settings, public.receptionist_calls, public.receptionist_minutes_ledger from public, anon, authenticated;
grant select, insert, update, delete on public.receptionist_global_settings, public.receptionist_numbers, public.receptionist_settings, public.receptionist_calls to service_role;
-- The ledger can only grow: no update, no delete, not even for the service role. (Supabase gives service_role full rights on new tables by default, so they are taken away first.)
revoke all on table public.receptionist_minutes_ledger from service_role;
grant select, insert on public.receptionist_minutes_ledger to service_role;
grant select on public.receptionist_global_settings, public.receptionist_numbers, public.receptionist_settings, public.receptionist_calls, public.receptionist_minutes_ledger to authenticated;

drop policy if exists owner_read_receptionist_global on public.receptionist_global_settings;
create policy owner_read_receptionist_global on public.receptionist_global_settings for select to authenticated using (public.is_nxq_owner());
drop policy if exists owner_read_receptionist_numbers on public.receptionist_numbers;
create policy owner_read_receptionist_numbers on public.receptionist_numbers for select to authenticated using (public.is_nxq_owner());
drop policy if exists receptionist_settings_read on public.receptionist_settings;
create policy receptionist_settings_read on public.receptionist_settings for select to authenticated
  using (public.is_nxq_owner() or client_id in (select id from public.clients where auth_user_id = auth.uid()));
drop policy if exists receptionist_calls_read on public.receptionist_calls;
create policy receptionist_calls_read on public.receptionist_calls for select to authenticated
  using (public.is_nxq_owner() or client_id in (select id from public.clients where auth_user_id = auth.uid()));
drop policy if exists receptionist_ledger_read on public.receptionist_minutes_ledger;
create policy receptionist_ledger_read on public.receptionist_minutes_ledger for select to authenticated
  using (public.is_nxq_owner() or client_id in (select id from public.clients where auth_user_id = auth.uid()));

-- ---------------------------------------------------------------------------------------------------------------------------------
-- Service-role functions (called by the webhook function only)
-- ---------------------------------------------------------------------------------------------------------------------------------

-- Gate and insert in ONE locked step. Returns {ok, allowed, reason, call_id, ...}. A refusal after the client is known is also recorded (status blocked) so floods are counted.
create or replace function public.nxq_receptionist_start_call(target_dialed_number text, target_caller_number text, target_provider_key text, target_provider_call_id text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  g public.receptionist_global_settings%rowtype;
  num public.receptionist_numbers%rowtype;
  c public.clients%rowtype;
  s public.receptionist_settings%rowtype;
  existing public.receptionist_calls%rowtype;
  access jsonb;
  used integer;
  active_n integer;
  recent_n integer;
  digest text;
  new_id uuid;
  refusal text;
  forwardable boolean := false;
  left_minutes integer;
begin
  if auth.role() <> 'service_role' then raise exception 'Service-role access required.'; end if;
  if coalesce(target_provider_key, '') !~ '^[a-z0-9_]{2,40}$' or length(coalesce(target_provider_call_id, '')) not between 4 and 200 then
    return jsonb_build_object('ok', false, 'allowed', false, 'reason', 'call_identity_invalid');
  end if;
  perform pg_advisory_xact_lock(hashtext('nxq-receptionist-start-call'));

  select * into g from public.receptionist_global_settings where singleton;
  if not found or not g.enabled then return jsonb_build_object('ok', true, 'allowed', false, 'reason', 'switched_off'); end if;

  select * into num from public.receptionist_numbers where phone_e164 = btrim(coalesce(target_dialed_number, ''));
  if not found or num.status <> 'active' then return jsonb_build_object('ok', true, 'allowed', false, 'reason', 'number_unknown'); end if;
  select * into c from public.clients where id = num.client_id;
  if not found or c.qa_only or c.status::text in ('denied', 'archived', 'dormant') then
    return jsonb_build_object('ok', true, 'allowed', false, 'reason', 'client_not_allowed');
  end if;
  select * into s from public.receptionist_settings where client_id = c.id;
  if not found or not s.owner_allowed or not s.enabled then return jsonb_build_object('ok', true, 'allowed', false, 'reason', 'client_not_enabled'); end if;

  -- A repeated "call started" event (the provider retries) answers the same way and never starts a second call.
  select * into existing from public.receptionist_calls where provider_key = target_provider_key and provider_call_id = target_provider_call_id;
  if found then
    return jsonb_build_object('ok', true, 'allowed', existing.status = 'active', 'reason', case when existing.status = 'active' then 'allowed' else 'call_already_ended' end,
      'idempotent', true, 'call_id', existing.id, 'client_id', c.id);
  end if;

  digest := encode(sha256(convert_to(c.id::text || ':' || coalesce(nullif(regexp_replace(coalesce(target_caller_number, ''), '[^0-9]', '', 'g'), ''), 'anonymous'), 'utf8')), 'hex');
  select coalesce(sum(minutes_billed), 0) into used from public.receptionist_minutes_ledger where client_id = c.id and month = date_trunc('month', now())::date;
  select count(*) into active_n from public.receptionist_calls where status = 'active' and started_at > now() - interval '1 hour';
  select count(*) into recent_n from public.receptionist_calls where caller_digest = digest and started_at > now() - interval '1 hour';

  access := public.client_feature_access(c.id, 'lead_capture');
  if not coalesce((access->>'allowed')::boolean, false) then refusal := 'plan_or_billing_blocked';
  elsif s.monthly_minute_cap <= 0 then refusal := 'minute_cap_not_set';
  elsif used >= s.monthly_minute_cap then refusal := 'minute_cap_reached'; forwardable := true;
  elsif active_n >= g.max_concurrent_calls then refusal := 'busy'; forwardable := true;
  elsif recent_n >= g.per_caller_hourly_limit then refusal := 'caller_rate_limited';
  end if;

  if refusal is not null then
    insert into public.receptionist_calls(client_id, provider_key, provider_call_id, status, blocked_reason, caller_digest, ended_at)
    values (c.id, target_provider_key, target_provider_call_id, 'blocked', refusal, digest, now());
    return jsonb_build_object('ok', true, 'allowed', false, 'reason', refusal, 'client_id', c.id,
      'handoff_number', case when forwardable then s.handoff_number else null end);
  end if;

  insert into public.receptionist_calls(client_id, provider_key, provider_call_id, caller_digest)
  values (c.id, target_provider_key, target_provider_call_id, digest) returning id into new_id;
  -- A call can never be longer than the minutes the client has left.
  left_minutes := s.monthly_minute_cap - used;
  return jsonb_build_object('ok', true, 'allowed', true, 'reason', 'allowed', 'call_id', new_id, 'client_id', c.id,
    'greeting_name', s.greeting_name, 'handoff_number', s.handoff_number, 'urgent_keywords', to_jsonb(s.urgent_keywords), 'language', s.language,
    'max_seconds', least(s.per_call_limit_seconds, left_minutes * 60));
end;
$$;

-- The platform cost reservation was refused after the call started: close the call so it stops counting as a live call.
create or replace function public.nxq_receptionist_block_call(target_call_id uuid, target_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.role() <> 'service_role' then raise exception 'Service-role access required.'; end if;
  update public.receptionist_calls
     set status = 'blocked', blocked_reason = left(btrim(coalesce(target_reason, 'blocked')), 60), ended_at = now()
   where id = target_call_id and status = 'active';
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.nxq_receptionist_finish_call(
  target_call_id uuid, target_duration_seconds integer, target_outcome text, target_summary text,
  target_caller_name text, target_caller_number text, target_reason text, target_urgency text,
  target_requested_start timestamptz, target_cost_cents integer)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  call_row public.receptionist_calls%rowtype;
  s public.receptionist_settings%rowtype;
  outcome_value text := coalesce(target_outcome, '');
  seconds integer := least(greatest(coalesce(target_duration_seconds, 0), 0), 86400);
  billed_seconds integer;
  minutes integer;
  phone text := nullif(regexp_replace(coalesce(target_caller_number, ''), '[^0-9+]', '', 'g'), '');
  name_value text := nullif(left(btrim(regexp_replace(coalesce(target_caller_name, ''), '[[:cntrl:]]', ' ', 'g')), 120), '');
  reason_value text := nullif(left(btrim(regexp_replace(coalesce(target_reason, ''), '[[:cntrl:]]', ' ', 'g')), 1000), '');
  urgency_value text := case when target_urgency in ('low', 'normal', 'urgent', 'emergency') then target_urgency else 'normal' end;
  has_details boolean;
  new_lead uuid;
  new_booking uuid;
  workspace public.booking_workspaces%rowtype;
  workspace_count integer := 0;
  lead_meta jsonb := '{}'::jsonb;
begin
  if auth.role() <> 'service_role' then raise exception 'Service-role access required.'; end if;
  if outcome_value not in ('lead_created', 'booking_requested', 'handed_off', 'message_left', 'no_answer', 'error') then
    return jsonb_build_object('ok', false, 'reason', 'outcome_invalid');
  end if;
  select * into call_row from public.receptionist_calls where id = target_call_id for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'unknown_call'); end if;
  if call_row.status = 'finished' then return jsonb_build_object('ok', true, 'already_applied', true, 'call_id', call_row.id); end if;
  if call_row.status = 'blocked' then return jsonb_build_object('ok', false, 'reason', 'call_blocked'); end if;

  if phone is not null and phone !~ '^\+[1-9][0-9]{6,14}$' then phone := null; end if;
  has_details := phone is not null or name_value is not null or reason_value is not null;
  if outcome_value in ('lead_created', 'booking_requested') and not has_details then
    return jsonb_build_object('ok', false, 'reason', 'lead_outcome_without_details');
  end if;

  select * into s from public.receptionist_settings where client_id = call_row.client_id;
  -- Billing: never more than the per-call limit (plus a short grace), rounded UP to whole minutes, zero for a call that never connected.
  billed_seconds := least(seconds, coalesce(s.per_call_limit_seconds, 300) + 30);
  minutes := case when billed_seconds <= 0 then 0 else ceil(billed_seconds / 60.0)::integer end;

  if has_details and outcome_value in ('lead_created', 'booking_requested', 'handed_off', 'message_left') then
    if outcome_value = 'booking_requested' then
      select count(*) into workspace_count from public.booking_workspaces where client_id = call_row.client_id and status <> 'disabled';
      if workspace_count = 1 and target_requested_start is not null and target_requested_start > now() then
        select * into workspace from public.booking_workspaces where client_id = call_row.client_id and status <> 'disabled';
      else
        outcome_value := 'lead_created';
        lead_meta := jsonb_build_object('booking_request_skipped', case when workspace_count <> 1 then 'no_single_workspace' else 'no_valid_time' end,
                                        'requested_start', target_requested_start);
      end if;
    end if;
    insert into public.client_leads(client_id, source, status, urgency, contact_name, contact_phone, message, metadata)
    values (call_row.client_id, 'phone', 'new', urgency_value, name_value, phone, reason_value,
            lead_meta || jsonb_build_object('receptionist_call_id', call_row.id))
    returning id into new_lead;
    if workspace.id is not null then
      insert into public.booking_appointment_requests(workspace_id, client_id, project_id, idempotency_key, status, requested_start_at, requested_end_at, timezone,
                                                       contact_name, contact_phone, notes, metadata)
      values (workspace.id, call_row.client_id, workspace.project_id, 'receptionist-' || call_row.id::text, 'requested', target_requested_start,
              target_requested_start + interval '60 minutes', workspace.timezone, coalesce(name_value, 'Caller'), phone, left(reason_value, 500),
              jsonb_build_object('source', 'phone_receptionist', 'receptionist_call_id', call_row.id))
      returning id into new_booking;
    end if;
  end if;

  insert into public.receptionist_minutes_ledger(client_id, call_id, month, minutes_billed) values (call_row.client_id, call_row.id, date_trunc('month', now())::date, minutes);
  update public.receptionist_calls
     set status = 'finished', outcome = outcome_value, ended_at = now(), duration_seconds = seconds, billed_minutes = minutes,
         summary = nullif(left(btrim(regexp_replace(coalesce(target_summary, ''), '[[:cntrl:]]', ' ', 'g')), 500), ''),
         lead_id = new_lead, booking_request_id = new_booking, cost_cents = least(greatest(coalesce(target_cost_cents, 0), 0), 1000000)
   where id = call_row.id;
  insert into public.automation_audit_log(client_id, event_type, actor_type, details)
  values (call_row.client_id, 'receptionist_call_finished', 'backend', jsonb_build_object('call_id', call_row.id, 'outcome', outcome_value, 'minutes', minutes));
  return jsonb_build_object('ok', true, 'call_id', call_row.id, 'billed_minutes', minutes, 'lead_id', new_lead, 'booking_request_id', new_booking, 'outcome', outcome_value);
end;
$$;

-- A call whose "ended" event never arrived. It stops counting as live; the function releases or settles its cost reservation and alerts the owner.
create or replace function public.nxq_receptionist_expire_stuck(older_than_minutes integer default 45)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare ids uuid[];
begin
  if auth.role() <> 'service_role' then raise exception 'Service-role access required.'; end if;
  if older_than_minutes is null or older_than_minutes < 31 then raise exception 'Stuck-call age must be at least 31 minutes (the longest allowed call is 30).'; end if;
  with moved as (
    update public.receptionist_calls set status = 'unknown_end', outcome = 'error', ended_at = now()
     where status = 'active' and started_at < now() - make_interval(mins => older_than_minutes)
     returning id)
  select coalesce(array_agg(id), '{}') into ids from moved;
  return jsonb_build_object('ok', true, 'count', coalesce(cardinality(ids), 0), 'call_ids', to_jsonb(ids));
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------------------
-- Owner functions (signed-in owner only)
-- ---------------------------------------------------------------------------------------------------------------------------------

create or replace function public.owner_set_receptionist_global(target_enabled boolean default null, target_max_concurrent integer default null, target_per_caller_limit integer default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_nxq_owner() then raise exception 'Owner access required.'; end if;
  update public.receptionist_global_settings
     set enabled = coalesce(target_enabled, enabled), max_concurrent_calls = coalesce(target_max_concurrent, max_concurrent_calls),
         per_caller_hourly_limit = coalesce(target_per_caller_limit, per_caller_hourly_limit), updated_at = now()
   where singleton;
  insert into public.automation_audit_log(event_type, actor_type, details)
  values ('owner_receptionist_global_set', 'owner', jsonb_build_object('enabled', target_enabled, 'max_concurrent', target_max_concurrent, 'per_caller_limit', target_per_caller_limit, 'owner_auth_user_id', auth.uid()));
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.owner_set_receptionist_client(target_client_id uuid, target_owner_allowed boolean default null, target_monthly_cap integer default null, target_per_call_seconds integer default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare c public.clients%rowtype;
begin
  if not public.is_nxq_owner() then raise exception 'Owner access required.'; end if;
  select * into c from public.clients where id = target_client_id;
  if not found then raise exception 'Client not found.'; end if;
  if c.qa_only or c.status::text in ('denied', 'archived', 'dormant') then raise exception 'This client can never have a receptionist.'; end if;
  insert into public.receptionist_settings(client_id) values (c.id) on conflict (client_id) do nothing;
  update public.receptionist_settings
     set owner_allowed = coalesce(target_owner_allowed, owner_allowed),
         enabled = case when coalesce(target_owner_allowed, owner_allowed) then enabled else false end,
         monthly_minute_cap = coalesce(target_monthly_cap, monthly_minute_cap),
         per_call_limit_seconds = coalesce(target_per_call_seconds, per_call_limit_seconds), updated_at = now()
   where client_id = c.id;
  insert into public.automation_audit_log(client_id, event_type, actor_type, details)
  values (c.id, 'owner_receptionist_client_set', 'owner', jsonb_build_object('owner_allowed', target_owner_allowed, 'monthly_cap', target_monthly_cap, 'per_call_seconds', target_per_call_seconds, 'owner_auth_user_id', auth.uid()));
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.owner_set_receptionist_number(target_client_id uuid, target_number text, target_active boolean default true)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare c public.clients%rowtype; number_value text := btrim(coalesce(target_number, '')); existing public.receptionist_numbers%rowtype;
begin
  if not public.is_nxq_owner() then raise exception 'Owner access required.'; end if;
  if number_value !~ '^\+[1-9][0-9]{6,14}$' then raise exception 'A phone number looks like +15551234567.'; end if;
  select * into c from public.clients where id = target_client_id;
  if not found then raise exception 'Client not found.'; end if;
  if c.qa_only or c.status::text in ('denied', 'archived', 'dormant') then raise exception 'This client can never have a receptionist.'; end if;
  select * into existing from public.receptionist_numbers where phone_e164 = number_value;
  if found and existing.client_id <> c.id then raise exception 'That number already belongs to a different client.'; end if;
  if found then update public.receptionist_numbers set status = case when target_active then 'active' else 'disabled' end where id = existing.id;
  else insert into public.receptionist_numbers(phone_e164, client_id, status) values (number_value, c.id, case when target_active then 'active' else 'disabled' end); end if;
  insert into public.automation_audit_log(client_id, event_type, actor_type, details)
  values (c.id, 'owner_receptionist_number_set', 'owner', jsonb_build_object('number_hint', right(number_value, 4), 'active', target_active, 'owner_auth_user_id', auth.uid()));
  return jsonb_build_object('ok', true);
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------------------
-- Client functions (the signed-in client, only for its own business)
-- ---------------------------------------------------------------------------------------------------------------------------------

create or replace function public.client_update_my_receptionist(target_enabled boolean default null, target_greeting_name text default null, target_handoff_number text default null, target_keywords text[] default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare c public.clients%rowtype; s public.receptionist_settings%rowtype; handoff text;
begin
  select * into c from public.clients where auth_user_id = auth.uid();
  if not found then raise exception 'Client access required.'; end if;
  select * into s from public.receptionist_settings where client_id = c.id;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_set_up_by_owner'); end if;
  handoff := nullif(btrim(coalesce(target_handoff_number, '')), '');
  if handoff is not null and handoff !~ '^\+[1-9][0-9]{6,14}$' then return jsonb_build_object('ok', false, 'reason', 'handoff_number_invalid'); end if;
  -- Turning it OFF is always allowed. Turning it ON needs the owner's permission and a minute cap the owner has set.
  if target_enabled is true and (not s.owner_allowed or s.monthly_minute_cap <= 0) then return jsonb_build_object('ok', false, 'reason', 'owner_has_not_allowed_it'); end if;
  update public.receptionist_settings
     set enabled = coalesce(target_enabled, enabled),
         greeting_name = case when target_greeting_name is null then greeting_name else nullif(btrim(target_greeting_name), '') end,
         handoff_number = case when target_handoff_number is null then handoff_number else handoff end,
         urgent_keywords = coalesce(target_keywords, urgent_keywords), updated_at = now()
   where client_id = c.id;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.client_my_receptionist_usage()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare c public.clients%rowtype; s public.receptionist_settings%rowtype; used integer; calls integer;
begin
  select * into c from public.clients where auth_user_id = auth.uid();
  if not found then raise exception 'Client access required.'; end if;
  select * into s from public.receptionist_settings where client_id = c.id;
  select coalesce(sum(minutes_billed), 0) into used from public.receptionist_minutes_ledger where client_id = c.id and month = date_trunc('month', now())::date;
  select count(*) into calls from public.receptionist_calls where client_id = c.id and started_at >= date_trunc('month', now());
  return jsonb_build_object('ok', true, 'enabled', coalesce(s.enabled, false), 'minutes_used', used, 'monthly_minute_cap', coalesce(s.monthly_minute_cap, 0), 'calls_this_month', calls);
end;
$$;

revoke all on function public.nxq_receptionist_start_call(text, text, text, text) from public, anon, authenticated;
revoke all on function public.nxq_receptionist_block_call(uuid, text) from public, anon, authenticated;
revoke all on function public.nxq_receptionist_finish_call(uuid, integer, text, text, text, text, text, text, timestamptz, integer) from public, anon, authenticated;
revoke all on function public.nxq_receptionist_expire_stuck(integer) from public, anon, authenticated;
grant execute on function public.nxq_receptionist_start_call(text, text, text, text) to service_role;
grant execute on function public.nxq_receptionist_block_call(uuid, text) to service_role;
grant execute on function public.nxq_receptionist_finish_call(uuid, integer, text, text, text, text, text, text, timestamptz, integer) to service_role;
grant execute on function public.nxq_receptionist_expire_stuck(integer) to service_role;
revoke all on function public.owner_set_receptionist_global(boolean, integer, integer) from public, anon;
revoke all on function public.owner_set_receptionist_client(uuid, boolean, integer, integer) from public, anon;
revoke all on function public.owner_set_receptionist_number(uuid, text, boolean) from public, anon;
revoke all on function public.client_update_my_receptionist(boolean, text, text, text[]) from public, anon;
revoke all on function public.client_my_receptionist_usage() from public, anon;
grant execute on function public.owner_set_receptionist_global(boolean, integer, integer) to authenticated;
grant execute on function public.owner_set_receptionist_client(uuid, boolean, integer, integer) to authenticated;
grant execute on function public.owner_set_receptionist_number(uuid, text, boolean) to authenticated;
grant execute on function public.client_update_my_receptionist(boolean, text, text, text[]) to authenticated;
grant execute on function public.client_my_receptionist_usage() to authenticated;

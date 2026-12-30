-- Draft 60: the AI receptionist tab (plan: docs/AI_RECEPTIONIST_PLAN.md). DRAFT ONLY, not applied anywhere. Needs the owner's yes, its own number and a guarded run.
-- Depends on 306 (receptionist), 308, 315, 316 and 319 (booking). Replaces four functions of 306 and one of 316, each with the same name, arguments and rights.
--
-- What it adds
--  1. Calls: a limit on live calls per business (the global number stays as a ceiling over everybody), a caller who comes round again is never passed on twice, a hand-off
--     number that leads back to an assistant is refused, blocked callers and spam calls are turned away before anything is spent, and a very short empty call uses no minutes.
--  2. Tab: mark a call as done, search calls, block a caller, extra questions to ask, the business's own lower minute limit, how long call words are kept (30 to 90 days).
--  3. Notes: the business's own notes, plus one note per call that left something. Private to the business: the platform owner cannot read them.
--  4. Calendar: the business's own events. An event can block booking times. "source" and "external_id" are there so Google or Apple can be added later without a new table.
--  5. A private calendar link: only a fingerprint of the link is stored, a new link ends the old one, and the feed shows times and service names, never a customer.
--     A time a caller asked for lands on that calendar by itself when the business has no booking page, so there is nothing to connect.
--  6. The setup steps: what the assistant is for (bookings, questions; messages always), opening hours, passing calls on when closed, and topics it must stay away from.
--  7. A summary for any range of up to 31 days, counted live: calls, messages, bookings and store sales.
-- Everything stays OFF: this file switches nothing on, allows no client and sets no minutes.
-- Test: 60_receptionist_tab.test.sql next to this file.

-- ===== 1. new columns =====
alter table public.receptionist_settings
  add column if not exists max_concurrent_calls integer not null default 2 check (max_concurrent_calls between 1 and 20),
  add column if not exists business_line text check (business_line is null or business_line ~ '^\+[1-9][0-9]{6,14}$'),
  add column if not exists ask_for text[] not null default '{}' check (ask_for <@ array['address','email','best_time','how_heard','order_number','party_size']::text[] and cardinality(ask_for) <= 6),
  add column if not exists client_minute_limit integer check (client_minute_limit is null or client_minute_limit between 1 and 100000),
  add column if not exists retention_days integer not null default 90 check (retention_days between 30 and 90),
  add column if not exists block_spam boolean not null default true,
  -- the setup steps. Taking a message is always possible, so it is not a choice here.
  add column if not exists purposes text[] not null default '{bookings,questions}' check (purposes <@ array['bookings','questions']::text[] and cardinality(purposes) <= 2),
  add column if not exists open_hours jsonb check (open_hours is null or jsonb_typeof(open_hours) = 'array'), -- [{"d":1,"from":"09:00","to":"17:00"}], 0 is Sunday, null means "not told"
  add column if not exists time_zone text,
  add column if not exists pass_on_when_closed boolean not null default true,
  add column if not exists avoid_topics text[] not null default '{}' check (cardinality(avoid_topics) <= 10),
  add column if not exists setup_done_at timestamptz;
alter table public.receptionist_calls
  add column if not exists handled_at timestamptz,
  add column if not exists loop_stopped boolean not null default false,
  add column if not exists passed_on_at timestamptz;

-- The global number was "one live call for everybody". It is now only the ceiling over all businesses together.
-- Names and ids at the phone company, written by the server when the owner presses "Set up the phone side". No key and nothing secret.
alter table public.receptionist_global_settings add column if not exists phone_setup jsonb check (phone_setup is null or jsonb_typeof(phone_setup) = 'object');
alter table public.receptionist_global_settings drop constraint if exists receptionist_global_settings_max_concurrent_calls_check;
alter table public.receptionist_global_settings add constraint receptionist_global_settings_max_concurrent_calls_check check (max_concurrent_calls between 0 and 500);
update public.receptionist_global_settings set max_concurrent_calls = 20 where singleton and not enabled and max_concurrent_calls = 1;

create table if not exists public.receptionist_blocked_callers (
  client_id uuid not null references public.clients(id) on delete cascade,
  caller_digest text not null,
  created_at timestamptz not null default now(),
  primary key (client_id, caller_digest)
);
create table if not exists public.client_notes (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  source text not null default 'client' check (source in ('client', 'call')),
  call_id uuid unique references public.receptionist_calls(id) on delete set null,
  body text not null check (length(btrim(body)) between 1 and 2000),
  pinned boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists client_notes_client_idx on public.client_notes(client_id, pinned desc, updated_at desc);
create table if not exists public.client_calendar_events (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  source text not null default 'client' check (source in ('client', 'call', 'google', 'apple', 'outlook')),
  external_id text check (external_id is null or length(external_id) between 1 and 300),
  title text not null default '' check (length(title) <= 120 and title !~ '[[:cntrl:]]'),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  all_day boolean not null default false,
  blocks_booking boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at and ends_at <= starts_at + interval '366 days'),
  check ((source = 'client') = (external_id is null)),
  unique (client_id, source, external_id)
);
create index if not exists client_calendar_events_client_idx on public.client_calendar_events(client_id, ends_at, starts_at);
create table if not exists public.client_calendar_links (
  client_id uuid primary key references public.clients(id) on delete cascade,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now()
);

alter table public.receptionist_blocked_callers enable row level security;
alter table public.client_notes enable row level security;
alter table public.client_calendar_events enable row level security;
alter table public.client_calendar_links enable row level security;
revoke all on table public.receptionist_blocked_callers, public.client_notes, public.client_calendar_events, public.client_calendar_links from public, anon, authenticated;
grant select, insert, update, delete on public.receptionist_blocked_callers, public.client_notes, public.client_calendar_events, public.client_calendar_links to service_role;
grant select on public.client_notes, public.client_calendar_events to authenticated;
-- Only the business itself reads its notes and events. There is no owner rule on purpose.
drop policy if exists client_read_own_notes on public.client_notes;
create policy client_read_own_notes on public.client_notes for select to authenticated using (client_id in (select id from public.clients where auth_user_id = auth.uid()));
drop policy if exists client_read_own_calendar on public.client_calendar_events;
create policy client_read_own_calendar on public.client_calendar_events for select to authenticated using (client_id in (select id from public.clients where auth_user_id = auth.uid()));

-- ===== 2. the call gate =====
create or replace function public.nxq_receptionist_caller_digest(p_client uuid, p_caller text)
returns text
language sql
immutable
set search_path = public
as $$
  select encode(sha256(convert_to(p_client::text || ':' || coalesce(nullif(regexp_replace(coalesce(p_caller, ''), '[^0-9]', '', 'g'), ''), 'anonymous'), 'utf8')), 'hex');
$$;

-- True when passing a call to this number would bring it straight back to an assistant.
create or replace function public.nxq_receptionist_number_loops(p_client uuid, p_number text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_number is not null and (
    exists (select 1 from public.receptionist_numbers n where n.phone_e164 = p_number and n.status = 'active')
    or exists (select 1 from public.receptionist_settings s where s.client_id = p_client and s.business_line = p_number));
$$;

-- Is the business open at this moment? Null when it never told us its hours (or the time zone is not known), so nobody acts on a guess.
create or replace function public.nxq_receptionist_open_now(p_hours jsonb, p_zone text, p_at timestamptz default now())
returns boolean
language plpgsql
stable
set search_path = public
as $$
declare here timestamp;
begin
  if p_hours is null or jsonb_typeof(p_hours) <> 'array' or p_zone is null then return null; end if;
  begin here := p_at at time zone p_zone; exception when others then return null; end;
  return exists (select 1 from jsonb_array_elements(p_hours) h
                 where (h->>'d')::integer = extract(dow from here)::integer and h->>'from' <= to_char(here, 'HH24:MI') and h->>'to' > to_char(here, 'HH24:MI'));
end;
$$;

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
  client_active_n integer;
  recent_n integer;
  digest text;
  new_id uuid;
  refusal text;
  forwardable boolean := false;
  caller text;
  pass_to text;
  looped boolean := false;
  cap integer;
  left_minutes integer;
  open_now boolean;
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

  digest := public.nxq_receptionist_caller_digest(c.id, target_caller_number);
  caller := regexp_replace(coalesce(target_caller_number, ''), '[^0-9]', '', 'g');
  cap := least(s.monthly_minute_cap, coalesce(s.client_minute_limit, s.monthly_minute_cap));
  select coalesce(sum(minutes_billed), 0) into used from public.receptionist_minutes_ledger where client_id = c.id and month = date_trunc('month', now())::date;
  select count(*) into active_n from public.receptionist_calls where status = 'active' and started_at > now() - interval '1 hour';
  select count(*) into client_active_n from public.receptionist_calls where client_id = c.id and status = 'active' and started_at > now() - interval '1 hour';
  select count(*) into recent_n from public.receptionist_calls where caller_digest = digest and started_at > now() - interval '1 hour';

  -- A call that is coming round again is still answered, but it is never passed on a second time: the assistant takes a message instead.
  looped := exists (select 1 from public.receptionist_calls x where x.client_id = c.id and x.caller_digest = digest
                      and ((x.status = 'active' and x.started_at > now() - interval '10 minutes') or x.passed_on_at > now() - interval '2 minutes'))
    or (caller <> '' and caller in (regexp_replace(coalesce(s.handoff_number, ''), '[^0-9]', '', 'g'), regexp_replace(coalesce(s.business_line, ''), '[^0-9]', '', 'g')))
    or (select count(*) from public.receptionist_calls x where x.client_id = c.id and x.passed_on_at > now() - interval '10 minutes') >= 10;
  pass_to := case when looped or public.nxq_receptionist_number_loops(c.id, s.handoff_number) then null else s.handoff_number end;
  open_now := public.nxq_receptionist_open_now(s.open_hours, s.time_zone);
  if open_now is false and not s.pass_on_when_closed then pass_to := null; end if;

  access := public.client_feature_access(c.id, 'lead_capture');
  if not coalesce((access->>'allowed')::boolean, false) then refusal := 'plan_or_billing_blocked';
  elsif s.monthly_minute_cap <= 0 then refusal := 'minute_cap_not_set';
  elsif exists (select 1 from public.receptionist_blocked_callers b where b.client_id = c.id and b.caller_digest = digest) then refusal := 'caller_blocked';
  elsif recent_n >= g.per_caller_hourly_limit then refusal := 'caller_rate_limited';
  elsif used >= cap then refusal := 'minute_cap_reached'; forwardable := true;
  elsif client_active_n >= s.max_concurrent_calls or active_n >= g.max_concurrent_calls then refusal := 'busy'; forwardable := true;
  end if;

  if refusal is not null then
    insert into public.receptionist_calls(client_id, provider_key, provider_call_id, status, blocked_reason, caller_digest, ended_at, loop_stopped, passed_on_at)
    values (c.id, target_provider_key, target_provider_call_id, 'blocked', refusal, digest, now(), looped, case when forwardable and pass_to is not null then now() end);
    return jsonb_build_object('ok', true, 'allowed', false, 'reason', refusal, 'client_id', c.id,
      'handoff_number', case when forwardable then pass_to else null end);
  end if;

  insert into public.receptionist_calls(client_id, provider_key, provider_call_id, caller_digest, loop_stopped)
  values (c.id, target_provider_key, target_provider_call_id, digest, looped) returning id into new_id;
  -- A call can never be longer than the minutes the client has left.
  left_minutes := cap - used;
  return jsonb_build_object('ok', true, 'allowed', true, 'reason', 'allowed', 'call_id', new_id, 'client_id', c.id,
    'greeting_name', s.greeting_name, 'handoff_number', pass_to, 'loop_stopped', looped, 'ask_for', to_jsonb(s.ask_for), 'urgent_keywords', to_jsonb(s.urgent_keywords), 'language', s.language,
    'purposes', to_jsonb(s.purposes), 'open_hours', s.open_hours, 'time_zone', s.time_zone, 'open_now', open_now, 'avoid_topics', to_jsonb(s.avoid_topics),
    'max_seconds', least(s.per_call_limit_seconds, left_minutes * 60));
end;
$$;

-- The phone company marked the call as spam. Recorded so the business sees it, and nothing is spent. A business that switched the filter off gets the call as normal.
create or replace function public.nxq_receptionist_note_spam(target_dialed_number text, target_caller_number text, target_provider_key text, target_provider_call_id text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare s public.receptionist_settings%rowtype;
begin
  if auth.role() <> 'service_role' then raise exception 'Service-role access required.'; end if;
  if coalesce(target_provider_key, '') !~ '^[a-z0-9_]{2,40}$' or length(coalesce(target_provider_call_id, '')) not between 4 and 200 then return jsonb_build_object('ok', false, 'refuse', true); end if;
  select x.* into s from public.receptionist_settings x join public.receptionist_numbers n on n.client_id = x.client_id
   where n.phone_e164 = btrim(coalesce(target_dialed_number, '')) and n.status = 'active' and x.owner_allowed and x.enabled;
  if not found or not s.block_spam then return jsonb_build_object('ok', true, 'refuse', false); end if;
  insert into public.receptionist_calls(client_id, provider_key, provider_call_id, status, blocked_reason, caller_digest, ended_at)
  values (s.client_id, target_provider_key, target_provider_call_id, 'blocked', 'spam_likely', public.nxq_receptionist_caller_digest(s.client_id, target_caller_number), now())
  on conflict (provider_key, provider_call_id) do nothing;
  return jsonb_build_object('ok', true, 'refuse', true);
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
  note_body text;
  new_lead uuid;
  new_booking uuid;
  workspace public.booking_workspaces%rowtype;
  workspace_count integer := 0;
  lead_meta jsonb := '{}'::jsonb;
  time_ok boolean := target_requested_start is not null and target_requested_start > now() and target_requested_start < now() + interval '366 days';
  time_taken boolean := false;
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
  -- A wrong number or a silent caller costs the business nothing: under 15 seconds with nothing left behind uses no minutes.
  if billed_seconds < 15 and not has_details then minutes := 0; end if;

  if has_details and outcome_value in ('lead_created', 'booking_requested', 'handed_off', 'message_left') then
    if outcome_value = 'booking_requested' then
      select count(*) into workspace_count from public.booking_workspaces where client_id = call_row.client_id and status <> 'disabled';
      if not 'bookings' = any(s.purposes) then
        outcome_value := 'lead_created';
        lead_meta := jsonb_build_object('booking_request_skipped', 'bookings_off', 'requested_start', target_requested_start);
      elsif workspace_count = 1 and time_ok then
        select * into workspace from public.booking_workspaces where client_id = call_row.client_id and status <> 'disabled';
        -- The caller was only told "the business will reply", so a time that is already full is kept and marked, never dropped.
        time_taken := public.nxq_booking_peak_load(workspace.id, target_requested_start, target_requested_start + interval '60 minutes') >= workspace.parallel_slots;
      elsif workspace_count = 0 and time_ok then
        -- No booking page: the wish goes straight on the business's own calendar. It blocks nothing until the business says so.
        -- Something else at that time (their own entry, a connected calendar, an earlier wish) is said in the title, so nobody confirms two at once by mistake.
        time_taken := exists (select 1 from public.client_calendar_events e where e.client_id = call_row.client_id and (e.blocks_booking or e.source = 'call')
                              and e.starts_at < target_requested_start + interval '60 minutes' and e.ends_at > target_requested_start);
        insert into public.client_calendar_events(client_id, source, external_id, title, starts_at, ends_at, blocks_booking)
        values (call_row.client_id, 'call', call_row.id::text, left(case when time_taken then 'Asked by phone, time is taken: ' else 'Asked by phone: ' end || coalesce(name_value, phone, 'a caller'), 120), target_requested_start, target_requested_start + interval '60 minutes', false)
        on conflict (client_id, source, external_id) do nothing;
        lead_meta := jsonb_build_object('requested_start', target_requested_start, 'on_calendar', true, 'time_taken', time_taken);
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
      values (workspace.id, call_row.client_id, workspace.project_id, 'receptionist-' || call_row.id::text, case when time_taken then 'needs_review' else 'requested' end, target_requested_start,
              target_requested_start + interval '60 minutes', workspace.timezone, coalesce(name_value, 'Caller'), phone, left(reason_value, 500),
              jsonb_build_object('source', 'phone_receptionist', 'receptionist_call_id', call_row.id, 'time_taken', time_taken))
      returning id into new_booking;
    end if;
  end if;

  insert into public.receptionist_minutes_ledger(client_id, call_id, month, minutes_billed) values (call_row.client_id, call_row.id, date_trunc('month', now())::date, minutes);
  update public.receptionist_calls
     set status = 'finished', outcome = outcome_value, ended_at = now(), duration_seconds = seconds, billed_minutes = minutes,
         summary = nullif(left(btrim(regexp_replace(coalesce(target_summary, ''), '[[:cntrl:]]', ' ', 'g')), 500), ''),
         passed_on_at = case when outcome_value = 'handed_off' then now() else passed_on_at end, lead_id = new_lead, booking_request_id = new_booking, cost_cents = least(greatest(coalesce(target_cost_cents, 0), 0), 1000000)
   where id = call_row.id
  returning summary into note_body;
  -- What the caller wanted also lands in the business's notes. No name or number here: those stay on the lead.
  note_body := coalesce(note_body, reason_value);
  if has_details and note_body is not null then
    insert into public.client_notes(client_id, source, call_id, body) values (call_row.client_id, 'call', call_row.id, note_body) on conflict (call_id) do nothing;
  end if;
  insert into public.automation_audit_log(client_id, event_type, actor_type, details)
  values (call_row.client_id, 'receptionist_call_finished', 'backend', jsonb_build_object('call_id', call_row.id, 'outcome', outcome_value, 'minutes', minutes));
  return jsonb_build_object('ok', true, 'call_id', call_row.id, 'billed_minutes', minutes, 'lead_id', new_lead, 'booking_request_id', new_booking, 'outcome', outcome_value);
end;
$$;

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
  if handoff is not null and public.nxq_receptionist_number_loops(c.id, handoff) then return jsonb_build_object('ok', false, 'reason', 'handoff_number_loops'); end if;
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
  return jsonb_build_object('ok', true, 'enabled', coalesce(s.enabled, false), 'minutes_used', used, 'monthly_minute_cap', least(coalesce(s.monthly_minute_cap, 0), coalesce(s.client_minute_limit, s.monthly_minute_cap, 0)), 'plan_minutes', coalesce(s.monthly_minute_cap, 0), 'calls_this_month', calls);
end;
$$;

create or replace function public.owner_set_receptionist_lines(target_client_id uuid, target_lines integer)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_nxq_owner() then raise exception 'Owner access required.'; end if;
  if target_lines is null or target_lines not between 1 and 20 then raise exception 'Choose 1 to 20 calls at the same time.'; end if;
  update public.receptionist_settings set max_concurrent_calls = target_lines, updated_at = now() where client_id = target_client_id;
  if not found then raise exception 'Set this client up first.'; end if;
  insert into public.automation_audit_log(client_id, event_type, actor_type, details)
  values (target_client_id, 'owner_receptionist_lines_set', 'owner', jsonb_build_object('lines', target_lines, 'owner_auth_user_id', auth.uid()));
  return jsonb_build_object('ok', true);
end;
$$;

-- ===== 3. what the business does in its tab =====
-- The signed-in business, or an error. Used by every function below, so none of them can act for somebody else.
create or replace function public.nxq_my_client_id()
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
declare found_id uuid;
begin
  select id into found_id from public.clients where auth_user_id = auth.uid();
  if found_id is null then raise exception 'Client access required.'; end if;
  return found_id;
end;
$$;

-- Only the settings that are sent are changed. An empty business line or limit clears it.
create or replace function public.client_save_my_receptionist_options(p_options jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := public.nxq_my_client_id();
  s public.receptionist_settings%rowtype;
  o jsonb := coalesce(p_options, '{}'::jsonb);
  line text; asks text[]; lim integer; days integer;
begin
  select * into s from public.receptionist_settings where client_id = me for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_set_up_by_owner'); end if;
  line := s.business_line; asks := s.ask_for; lim := s.client_minute_limit; days := s.retention_days;
  if o ? 'business_line' then
    line := nullif(btrim(coalesce(o->>'business_line', '')), '');
    if line is not null and line !~ '^\+[1-9][0-9]{6,14}$' then return jsonb_build_object('ok', false, 'reason', 'business_line_invalid'); end if;
    if line is not null and line = s.handoff_number then return jsonb_build_object('ok', false, 'reason', 'handoff_number_loops'); end if;
  end if;
  if o ? 'ask_for' then
    if jsonb_typeof(o->'ask_for') <> 'array' then return jsonb_build_object('ok', false, 'reason', 'ask_for_invalid'); end if;
    select coalesce(array_agg(distinct v), '{}') into asks from jsonb_array_elements_text(o->'ask_for') v;
    if not asks <@ array['address','email','best_time','how_heard','order_number','party_size']::text[] then return jsonb_build_object('ok', false, 'reason', 'ask_for_invalid'); end if;
  end if;
  if o ? 'minute_limit' then
    if coalesce(o->>'minute_limit', '') = '' then lim := null;
    elsif o->>'minute_limit' !~ '^[1-9][0-9]{0,4}$' then return jsonb_build_object('ok', false, 'reason', 'minute_limit_invalid');
    else lim := (o->>'minute_limit')::integer; end if;
  end if;
  if o ? 'retention_days' then
    if coalesce(o->>'retention_days', '') !~ '^[0-9]{2}$' or (o->>'retention_days')::integer not between 30 and 90 then return jsonb_build_object('ok', false, 'reason', 'retention_invalid'); end if;
    days := (o->>'retention_days')::integer;
  end if;
  update public.receptionist_settings set business_line = line, ask_for = asks, client_minute_limit = lim, retention_days = days,
    block_spam = case when jsonb_typeof(o->'block_spam') = 'boolean' then (o->>'block_spam')::boolean else block_spam end, updated_at = now()
  where client_id = me;
  return jsonb_build_object('ok', true);
end;
$$;

-- The setup steps. Only what is sent changes; "done" true finishes the setup, and the steps can be opened again any time.
create or replace function public.client_save_my_receptionist_setup(p_setup jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := public.nxq_my_client_id();
  s public.receptionist_settings%rowtype;
  o jsonb := coalesce(p_setup, '{}'::jsonb);
  wants text[]; hours jsonb; zone text; topics text[];
begin
  select * into s from public.receptionist_settings where client_id = me for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_set_up_by_owner'); end if;
  wants := s.purposes; hours := s.open_hours; zone := s.time_zone; topics := s.avoid_topics;
  if o ? 'purposes' then
    if jsonb_typeof(o->'purposes') <> 'array' then return jsonb_build_object('ok', false, 'reason', 'purposes_invalid'); end if;
    select coalesce(array_agg(distinct v order by v), '{}') into wants from jsonb_array_elements_text(o->'purposes') v;
    if not wants <@ array['bookings','questions']::text[] then return jsonb_build_object('ok', false, 'reason', 'purposes_invalid'); end if;
  end if;
  if o ? 'time_zone' then
    zone := nullif(btrim(coalesce(o->>'time_zone', '')), '');
    if zone is not null and not exists (select 1 from pg_catalog.pg_timezone_names z where z.name = zone) then return jsonb_build_object('ok', false, 'reason', 'time_zone_invalid'); end if;
  end if;
  if o ? 'open_hours' then
    hours := nullif(o->'open_hours', 'null'::jsonb);
    if hours is not null then
      if jsonb_typeof(hours) <> 'array' or jsonb_array_length(hours) > 21
         or exists (select 1 from jsonb_array_elements(hours) h where jsonb_typeof(h) <> 'object' or coalesce(h->>'d', '') !~ '^[0-6]$'
                    or coalesce(h->>'from', '') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' or coalesce(h->>'to', '') !~ '^(([01][0-9]|2[0-3]):[0-5][0-9]|24:00)$' or h->>'to' <= h->>'from')
      then return jsonb_build_object('ok', false, 'reason', 'open_hours_invalid'); end if;
      select coalesce(jsonb_agg(jsonb_build_object('d', (h->>'d')::integer, 'from', h->>'from', 'to', h->>'to') order by (h->>'d')::integer, h->>'from'), '[]'::jsonb) into hours from jsonb_array_elements(hours) h;
    end if;
  end if;
  if hours is not null and zone is null then return jsonb_build_object('ok', false, 'reason', 'time_zone_invalid'); end if;
  if o ? 'avoid_topics' then
    if jsonb_typeof(o->'avoid_topics') <> 'array' then return jsonb_build_object('ok', false, 'reason', 'avoid_topics_invalid'); end if;
    select coalesce(array_agg(t), '{}') into topics from (select distinct btrim(regexp_replace(v, '[[:cntrl:]]', ' ', 'g')) as t from jsonb_array_elements_text(o->'avoid_topics') v) x where t <> '';
    if cardinality(topics) > 10 or exists (select 1 from unnest(topics) t where length(t) > 80) then return jsonb_build_object('ok', false, 'reason', 'avoid_topics_invalid'); end if;
  end if;
  update public.receptionist_settings set purposes = wants, open_hours = hours, time_zone = zone, avoid_topics = topics,
    pass_on_when_closed = case when jsonb_typeof(o->'pass_on_when_closed') = 'boolean' then (o->>'pass_on_when_closed')::boolean else pass_on_when_closed end,
    setup_done_at = case when o->'done' = 'true'::jsonb then coalesce(setup_done_at, now()) else setup_done_at end, updated_at = now()
  where client_id = me;
  return jsonb_build_object('ok', true);
end;
$$;

-- One page of calls, newest first, with who to call back. Never the caller fingerprint, the provider's ids or our cost.
create or replace function public.client_my_receptionist_calls(p_filter text default 'all', p_search text default null, p_before timestamptz default null, p_limit integer default 25)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with me as (select public.nxq_my_client_id() as id), q as (select nullif(lower(btrim(left(coalesce(p_search, ''), 80))), '') as word),
  rows as (
    select k.id, k.started_at, k.status, k.outcome, k.blocked_reason, k.duration_seconds, k.billed_minutes, k.summary, k.handled_at, k.loop_stopped,
           k.lead_id, k.booking_request_id, l.contact_name, l.contact_phone, l.urgency, l.message,
           exists (select 1 from public.receptionist_blocked_callers b where b.client_id = k.client_id and b.caller_digest = k.caller_digest) as caller_blocked,
           k.caller_digest = 'removed' or k.caller_digest = public.nxq_receptionist_caller_digest(k.client_id, null) as caller_hidden
    from me join public.receptionist_calls k on k.client_id = me.id cross join q
    left join public.client_leads l on l.id = k.lead_id and l.client_id = k.client_id
    where (p_before is null or k.started_at < p_before)
      and case coalesce(p_filter, 'all')
            when 'todo' then k.handled_at is null and k.status = 'finished' and (k.lead_id is not null or k.booking_request_id is not null)
            when 'messages' then k.lead_id is not null
            when 'bookings' then k.outcome = 'booking_requested'
            when 'blocked' then k.status = 'blocked'
            else true end
      and (q.word is null or position(q.word in lower(concat_ws(' ', k.summary, l.contact_name, l.contact_phone, l.message))) > 0)
    order by k.started_at desc
    limit least(greatest(coalesce(p_limit, 25), 1), 100)
  )
  select coalesce(jsonb_agg(to_jsonb(rows) order by rows.started_at desc), '[]'::jsonb) from rows;
$$;

create or replace function public.client_mark_my_receptionist_call(p_call_id uuid, p_done boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.receptionist_calls set handled_at = case when p_done then coalesce(handled_at, now()) end where id = p_call_id and client_id = public.nxq_my_client_id();
  if not found then raise exception 'Call not found.'; end if;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.client_block_my_receptionist_caller(p_call_id uuid, p_blocked boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare me uuid := public.nxq_my_client_id(); d text;
begin
  select caller_digest into d from public.receptionist_calls where id = p_call_id and client_id = me;
  if d is null then raise exception 'Call not found.'; end if;
  if not coalesce(p_blocked, false) then delete from public.receptionist_blocked_callers where client_id = me and caller_digest = d; return jsonb_build_object('ok', true); end if;
  -- Hidden numbers all look the same, so blocking one would block every customer who hides their number.
  if d = 'removed' or d = public.nxq_receptionist_caller_digest(me, null) then return jsonb_build_object('ok', false, 'reason', 'caller_hidden'); end if;
  if (select count(*) from public.receptionist_blocked_callers where client_id = me) >= 1000 then return jsonb_build_object('ok', false, 'reason', 'too_many_blocked'); end if;
  insert into public.receptionist_blocked_callers(client_id, caller_digest) values (me, d) on conflict do nothing;
  return jsonb_build_object('ok', true);
end;
$$;

-- ===== 4. notes =====
create or replace function public.client_save_my_note(p_id uuid, p_body text, p_pinned boolean default false)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare me uuid := public.nxq_my_client_id(); body_value text := btrim(coalesce(p_body, '')); out_id uuid;
begin
  if length(body_value) not between 1 and 2000 then raise exception 'A note is 1 to 2000 characters.'; end if;
  if p_id is not null then
    update public.client_notes set body = body_value, pinned = coalesce(p_pinned, false), updated_at = now() where id = p_id and client_id = me returning id into out_id;
    if out_id is null then raise exception 'Note not found.'; end if;
    return out_id;
  end if;
  if (select count(*) from public.client_notes where client_id = me and source = 'client') >= 2000 then raise exception 'You have 2000 notes. Delete some first.'; end if;
  insert into public.client_notes(client_id, body, pinned) values (me, body_value, coalesce(p_pinned, false)) returning id into out_id;
  return out_id;
end;
$$;

create or replace function public.client_delete_my_note(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.client_notes where id = p_id and client_id = public.nxq_my_client_id();
  if not found then raise exception 'Note not found.'; end if;
end;
$$;

-- ===== 5. calendar =====
create or replace function public.client_save_my_calendar_event(p_id uuid, p_title text, p_starts_at timestamptz, p_ends_at timestamptz, p_all_day boolean default false, p_blocks_booking boolean default true)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare me uuid := public.nxq_my_client_id(); title_value text := btrim(regexp_replace(coalesce(p_title, ''), '[[:cntrl:]]', ' ', 'g')); out_id uuid;
begin
  if length(title_value) > 120 then raise exception 'A title is at most 120 characters.'; end if;
  if p_starts_at is null or p_ends_at is null or p_ends_at <= p_starts_at then raise exception 'The end must be after the start.'; end if;
  if p_ends_at > p_starts_at + interval '366 days' then raise exception 'An event can last one year at most.'; end if;
  if p_id is not null then
    -- Events that come from a connected calendar are changed there, never here. A wish from a call is the business's own to move, keep or delete.
    update public.client_calendar_events set title = title_value, starts_at = p_starts_at, ends_at = p_ends_at, all_day = coalesce(p_all_day, false), blocks_booking = coalesce(p_blocks_booking, true), updated_at = now()
     where id = p_id and client_id = me and source in ('client', 'call') returning id into out_id;
    if out_id is null then raise exception 'Event not found.'; end if;
    return out_id;
  end if;
  if (select count(*) from public.client_calendar_events where client_id = me and ends_at > now()) >= 2000 then raise exception 'You have 2000 coming events. Delete some first.'; end if;
  insert into public.client_calendar_events(client_id, title, starts_at, ends_at, all_day, blocks_booking)
  values (me, title_value, p_starts_at, p_ends_at, coalesce(p_all_day, false), coalesce(p_blocks_booking, true)) returning id into out_id;
  return out_id;
end;
$$;

create or replace function public.client_delete_my_calendar_event(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.client_calendar_events where id = p_id and client_id = public.nxq_my_client_id() and source in ('client', 'call');
  if not found then raise exception 'Event not found.'; end if;
end;
$$;

-- Blocked time fills every place, so the public times list and the request form both refuse it. The business can still confirm a request by hand: that is its own choice.
create or replace function public.nxq_booking_peak_load(p_workspace uuid, p_from timestamptz, p_to timestamptz)
returns integer
language sql
security definer
stable
set search_path = public
as $$
  with w as (select x.id, x.parallel_slots from public.booking_workspaces x where x.id = p_workspace),
  items as (
    select a.blocked_during as r
    from w join public.booking_confirmed_appointments a on a.workspace_id = w.id and a.status = 'confirmed'
      and a.resource_id in (select public.nxq_booking_lane(w.id, g) from generate_series(1, w.parallel_slots) g)
    where a.blocked_during && tstzrange(p_from, p_to, '[)')
    union all
    select tstzrange(q.requested_start_at - make_interval(mins => coalesce(sd.buffer_before_minutes, 0)), q.requested_end_at + make_interval(mins => coalesce(sd.buffer_after_minutes, 0)), '[)')
    from w join public.booking_appointment_requests q on q.workspace_id = w.id and q.status in ('requested', 'needs_review')
    left join public.booking_service_definitions sd on sd.id = q.service_definition_id
    where not exists (select 1 from public.booking_confirmed_appointments a2 where a2.request_id = q.id)
      and tstzrange(q.requested_start_at - make_interval(mins => coalesce(sd.buffer_before_minutes, 0)), q.requested_end_at + make_interval(mins => coalesce(sd.buffer_after_minutes, 0)), '[)') && tstzrange(p_from, p_to, '[)')
  ), pts as (
    select p_from as t
    union
    select lower(i.r) from items i where lower(i.r) > p_from and lower(i.r) < p_to
  )
  -- time the business blocked in its own calendar counts as completely full, whatever the number of places
  select case when exists (select 1 from public.booking_workspaces bw join public.client_calendar_events e on e.client_id = bw.client_id
                           where bw.id = p_workspace and e.blocks_booking and e.starts_at < p_to and e.ends_at > p_from) then 1000000
    else (select coalesce(max(x.c), 0)::integer from (select (select count(*) from items i where i.r @> pts.t) as c from pts) x) end;
$$;

-- The link is shown once. Only its fingerprint is kept, and making a new one ends the old one.
create or replace function public.client_new_my_calendar_link()
returns text
language plpgsql
security definer
set search_path = public
as $$
declare me uuid := public.nxq_my_client_id(); token text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  insert into public.client_calendar_links(client_id, token_hash) values (me, encode(sha256(convert_to(token, 'utf8')), 'hex'))
  on conflict (client_id) do update set token_hash = excluded.token_hash, created_at = now();
  return token;
end;
$$;
create or replace function public.client_end_my_calendar_link()
returns void
language sql
security definer
set search_path = public
as $$ delete from public.client_calendar_links where client_id = public.nxq_my_client_id(); $$;
create or replace function public.client_my_calendar_link_since()
returns timestamptz
language sql
stable
security definer
set search_path = public
as $$ select created_at from public.client_calendar_links where client_id = public.nxq_my_client_id(); $$;

-- Read by the calendar-feed function only. Times and service names; a blocked time is just "Busy". Never a customer's name, number, email or note.
create or replace function public.nxq_calendar_feed(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare me uuid;
begin
  if auth.role() <> 'service_role' then raise exception 'Service-role access required.'; end if;
  if coalesce(p_token, '') !~ '^[0-9a-f]{64}$' then return null; end if;
  select k.client_id into me from public.client_calendar_links k join public.clients c on c.id = k.client_id and c.status::text not in ('denied', 'archived', 'dormant')
   where k.token_hash = encode(sha256(convert_to(p_token, 'utf8')), 'hex');
  if me is null then return null; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'starts_at', e.starts_at, 'ends_at', e.ends_at, 'title', e.title) order by e.starts_at), '[]'::jsonb) from (
    (select a.id, a.starts_at, a.ends_at, coalesce(d.name, 'Appointment') as title from public.booking_confirmed_appointments a
      left join public.booking_service_definitions d on d.id = a.service_definition_id
      where a.client_id = me and a.status = 'confirmed' and a.ends_at > now() - interval '30 days' and a.starts_at < now() + interval '180 days' order by a.starts_at limit 2000)
    union all
    (select v.id, v.starts_at, v.ends_at, case v.source when 'call' then 'Asked by phone' else 'Busy' end from public.client_calendar_events v
      where v.client_id = me and v.source in ('client', 'call') and v.ends_at > now() - interval '30 days' and v.starts_at < now() + interval '180 days' order by v.starts_at limit 2000)) e);
end;
$$;

-- ===== 6. the summary =====
-- Paid orders follow the monthly report's rule (supabase/functions/_shared/report-value.ts): no test, unpaid or refunded orders, and a part refund counts only when its amount is known.
create or replace function public.client_my_summary(p_from date, p_to date, p_timezone text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  me uuid := public.nxq_my_client_id();
  t0 timestamptz; t1 timestamptz;
  calls jsonb; bookings jsonb; store jsonb;
begin
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 30 then raise exception 'Choose 1 to 31 days.'; end if;
  begin
    t0 := p_from::timestamp at time zone p_timezone; t1 := (p_to + 1)::timestamp at time zone p_timezone;
  exception when others then t0 := null;
  end;
  if t0 is null or t1 is null then raise exception 'That time zone is not known.'; end if;

  if exists (select 1 from public.receptionist_settings where client_id = me) then
    select jsonb_build_object(
      'answered', count(*) filter (where k.status = 'finished' and coalesce(k.outcome, '') not in ('no_answer', 'error')),
      'messages', count(*) filter (where k.lead_id is not null), 'bookings', count(*) filter (where k.outcome = 'booking_requested'),
      'passed_on', count(*) filter (where k.passed_on_at is not null),
      'spam', count(*) filter (where k.status = 'blocked' and k.blocked_reason in ('spam_likely', 'caller_blocked', 'caller_rate_limited')),
      'missed', count(*) filter (where k.status = 'blocked' and k.passed_on_at is null and k.blocked_reason not in ('spam_likely', 'caller_blocked', 'caller_rate_limited')),
      'to_do', count(*) filter (where k.status = 'finished' and k.handled_at is null and (k.lead_id is not null or k.booking_request_id is not null)),
      'minutes', coalesce(sum(k.billed_minutes), 0))
    into calls from public.receptionist_calls k where k.client_id = me and k.started_at >= t0 and k.started_at < t1;
  end if;
  if exists (select 1 from public.booking_workspaces where client_id = me) then
    select jsonb_build_object(
      'requested', (select count(*) from public.booking_appointment_requests r where r.client_id = me and r.created_at >= t0 and r.created_at < t1 and r.status not in ('declined', 'cancelled')),
      'waiting', (select count(*) from public.booking_appointment_requests r where r.client_id = me and r.created_at >= t0 and r.created_at < t1 and r.status in ('requested', 'needs_review')
                    and not exists (select 1 from public.booking_confirmed_appointments a where a.request_id = r.id and a.status = 'confirmed')),
      'appointments', (select count(*) from public.booking_confirmed_appointments a where a.client_id = me and a.status = 'confirmed' and a.starts_at >= t0 and a.starts_at < t1))
    into bookings;
  end if;
  if exists (select 1 from public.commerce_storefronts where client_id = me) then
    with paid as (
      select o.id, o.currency_code, o.grand_total - x.refunded as kept
      from public.commerce_orders o
      cross join lateral (select case when o.payment_status = 'partially_refunded' then (case when o.metadata->'card_payment'->>'refunded' ~ '^[0-9]{1,9}(\.[0-9]{1,4})?$' then (o.metadata->'card_payment'->>'refunded')::numeric end) else 0 end as refunded) x
      where o.client_id = me and not o.is_test and o.payment_status in ('paid', 'partially_refunded') and o.paid_at >= t0 and o.paid_at < t1
        and (o.payment_status = 'paid' or x.refunded > 0) and o.grand_total > x.refunded
    )
    select jsonb_build_object(
      'orders', (select count(*) from paid),
      'totals', (select coalesce(jsonb_agg(jsonb_build_object('currency', z.currency_code, 'cents', z.cents) order by z.cents desc), '[]'::jsonb)
                 from (select currency_code, sum(round(kept * 100))::bigint as cents from paid group by currency_code) z),
      'items', (select coalesce(jsonb_agg(jsonb_build_object('name', z.name, 'quantity', z.quantity) order by z.quantity desc, z.name), '[]'::jsonb)
                from (select i.product_name || coalesce(' (' || nullif(btrim(i.variant_name), '') || ')', '') as name, sum(i.quantity)::bigint as quantity
                      from public.commerce_order_items i join paid on paid.id = i.order_id group by 1 order by 2 desc, 1 limit 200) z))
    into store;
  end if;
  return jsonb_build_object('from', p_from, 'to', p_to, 'timezone', p_timezone, 'calls', calls, 'bookings', bookings, 'store', store,
    'website_messages', (select count(*) from public.client_leads l where l.client_id = me and l.source is distinct from 'phone' and l.created_at >= t0 and l.created_at < t1));
end;
$$;

-- ===== 7. forgetting =====
-- After the days the business chose, a call keeps its date, length and result (the minute count needs them) and loses its words and the caller fingerprint. Call notes go too, unless pinned.
-- Messages in the lead list belong to the business and are not touched here.
create or replace function public.nxq_receptionist_forget_old()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare n_calls integer; n_notes integer;
begin
  update public.receptionist_calls k set summary = null, caller_digest = 'removed'
   where k.status <> 'active' and k.caller_digest <> 'removed'
     and k.started_at < now() - make_interval(days => coalesce((select s.retention_days from public.receptionist_settings s where s.client_id = k.client_id), 90));
  get diagnostics n_calls = row_count;
  delete from public.client_notes n
   where n.source = 'call' and not n.pinned
     and n.created_at < now() - make_interval(days => coalesce((select s.retention_days from public.receptionist_settings s where s.client_id = n.client_id), 90));
  get diagnostics n_notes = row_count;
  return jsonb_build_object('ok', true, 'calls', n_calls, 'notes', n_notes);
end;
$$;
select cron.schedule('nxq-receptionist-forget-old', '41 10 * * *', $$select public.nxq_receptionist_forget_old();$$);

-- ===== 8. who may call what =====
revoke all on function public.nxq_receptionist_open_now(jsonb, text, timestamptz), public.nxq_receptionist_caller_digest(uuid, text), public.nxq_receptionist_number_loops(uuid, text), public.nxq_my_client_id(),
  public.nxq_receptionist_note_spam(text, text, text, text), public.nxq_calendar_feed(text), public.nxq_receptionist_forget_old() from public, anon, authenticated;
grant execute on function public.nxq_receptionist_note_spam(text, text, text, text), public.nxq_calendar_feed(text), public.nxq_receptionist_forget_old() to service_role;
revoke all on function public.owner_set_receptionist_lines(uuid, integer), public.client_save_my_receptionist_options(jsonb), public.client_save_my_receptionist_setup(jsonb), public.client_my_receptionist_calls(text, text, timestamptz, integer),
  public.client_mark_my_receptionist_call(uuid, boolean), public.client_block_my_receptionist_caller(uuid, boolean), public.client_save_my_note(uuid, text, boolean), public.client_delete_my_note(uuid),
  public.client_save_my_calendar_event(uuid, text, timestamptz, timestamptz, boolean, boolean), public.client_delete_my_calendar_event(uuid), public.client_new_my_calendar_link(),
  public.client_end_my_calendar_link(), public.client_my_calendar_link_since(), public.client_my_summary(date, date, text) from public, anon;
grant execute on function public.owner_set_receptionist_lines(uuid, integer), public.client_save_my_receptionist_options(jsonb), public.client_save_my_receptionist_setup(jsonb), public.client_my_receptionist_calls(text, text, timestamptz, integer),
  public.client_mark_my_receptionist_call(uuid, boolean), public.client_block_my_receptionist_caller(uuid, boolean), public.client_save_my_note(uuid, text, boolean), public.client_delete_my_note(uuid),
  public.client_save_my_calendar_event(uuid, text, timestamptz, timestamptz, boolean, boolean), public.client_delete_my_calendar_event(uuid), public.client_new_my_calendar_link(),
  public.client_end_my_calendar_link(), public.client_my_calendar_link_since(), public.client_my_summary(date, date, text) to authenticated;

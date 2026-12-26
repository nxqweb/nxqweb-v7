-- 348 (promoted from draft 76, owner yes; NOT applied until the guarded staging run). staff logins. A client's business can have more than one login, each with a role.
-- OFF after applying: every plan starts with 0 staff logins. The owner types how many each plan gets on /owner/billing; 0 switches staff logins off for that plan at once.
--
-- How it works, and why it is safe
--   A staff member has their own email and password and is never the client: no existing rule or function lets them in, so everything stays closed unless it is opened here.
--   There is one door, staff_do(). It looks up who is asking, what their role may do, and only then runs one of the functions on a short list (client_staff_actions) for their own
--   business. A function that is not on the list cannot be reached, also one that is added later.
--   A few pages read tables directly. Those tables (orders, confirmed appointments, monthly reports) get one extra read-only rule each, for the same roles.
-- Never open to staff, whatever their role: billing and plan, the domain, account and security settings, deleting anything, card refunds, files, and managing staff.
-- Reuses the empty table nxq_enterprise_members (migration 244) for the members. Its location_scope column stays free for "only this location" later.
-- Two-step login: with draft 63 a staff member who set it up must use it. Here a business can also ask it of everybody on its team.
-- Undo: update public.client_staff_seats set seats = 0;

create table if not exists public.client_staff_seats (
  tier_key text primary key check (tier_key in ('starter', 'growth', 'intelligence', 'enterprise')),
  seats integer not null default 0 check (seats between 0 and 500),
  updated_at timestamptz not null default now()
);
insert into public.client_staff_seats(tier_key) values ('starter'), ('growth'), ('intelligence'), ('enterprise') on conflict do nothing;
comment on table public.client_staff_seats is 'How many staff logins a plan includes, typed by the owner. 0 = staff logins are off for that plan.';

create table if not exists public.client_staff_roles (
  role_key text not null check (role_key in ('manager', 'orders', 'products', 'bookings', 'viewer')),
  area text not null check (area in ('orders', 'money', 'products', 'bookings', 'leads', 'reports')),
  level text not null check (level in ('see', 'change')),
  primary key (role_key, area)
);
insert into public.client_staff_roles(role_key, area, level) values
  ('manager', 'orders', 'change'), ('manager', 'money', 'change'), ('manager', 'products', 'change'), ('manager', 'bookings', 'change'), ('manager', 'leads', 'change'), ('manager', 'reports', 'see'),
  ('orders', 'orders', 'change'), ('orders', 'products', 'see'), ('orders', 'bookings', 'change'), ('orders', 'leads', 'change'),
  ('products', 'products', 'change'),
  ('bookings', 'bookings', 'change'), ('bookings', 'leads', 'change'),
  ('viewer', 'orders', 'see'), ('viewer', 'products', 'see'), ('viewer', 'bookings', 'see'), ('viewer', 'leads', 'see'), ('viewer', 'reports', 'see')
on conflict (role_key, area) do update set level = excluded.level;

-- The short list. `label` is what the main account reads in "Who did what"; empty means it is only a small step of something else.
create table if not exists public.client_staff_actions (
  action text primary key,
  area text not null check (area in ('orders', 'money', 'products', 'bookings', 'leads', 'reports')),
  level text not null check (level in ('see', 'change')),
  label text
);
insert into public.client_staff_actions(action, area, level, label) values
  ('get_my_commerce_orders', 'orders', 'see', null),
  ('update_my_commerce_order', 'orders', 'change', 'Updated an order'),
  ('get_my_commerce_request_settings', 'orders', 'see', null),
  ('list_my_commerce_customer_requests', 'orders', 'see', null),
  ('update_my_commerce_customer_request', 'orders', 'change', 'Updated a customer request'),
  ('confirm_my_direct_payment_order', 'money', 'change', 'Marked an order as paid'),
  ('confirm_my_late_direct_payment', 'money', 'change', 'Marked a late order as paid'),
  ('get_my_commerce_catalog', 'products', 'see', null),
  ('get_my_commerce_categories', 'products', 'see', null),
  ('get_my_commerce_inventory', 'products', 'see', null),
  ('get_my_commerce_product_images', 'products', 'see', null),
  ('list_my_store_photos', 'products', 'see', null),
  ('save_my_commerce_product', 'products', 'change', 'Saved a product'),
  ('set_my_commerce_product_live', 'products', 'change', 'Showed or hid a product'),
  ('save_my_commerce_category', 'products', 'change', 'Saved a category'),
  ('assign_my_commerce_product_category', 'products', 'change', 'Changed a product''s category'),
  ('adjust_my_commerce_inventory', 'products', 'change', 'Changed the stock'),
  ('save_my_commerce_product_images', 'products', 'change', 'Changed a product''s photos'),
  ('nxq_authorize_storage_upload', 'products', 'change', null),
  ('nxq_complete_storage_upload_ticket', 'products', 'change', null),
  ('nxq_cancel_storage_upload_ticket', 'products', 'change', null),
  ('current_client_register_store_photo', 'products', 'change', 'Added a product photo'),
  ('hide_my_store_photo_notice', 'products', 'change', null),
  ('get_my_booking_setup', 'bookings', 'see', null),
  ('get_my_booking_customer_emails', 'bookings', 'see', null), -- draft 72. Before it is applied the answer is "not available", and the page says what it always said
  ('list_my_booking_requests', 'bookings', 'see', null),
  ('update_my_booking_request', 'bookings', 'change', 'Answered an appointment request'),
  ('confirm_my_booking_request', 'bookings', 'change', 'Confirmed an appointment'),
  ('cancel_my_booking_appointment', 'bookings', 'change', 'Cancelled an appointment'),
  ('current_client_leads_page', 'leads', 'see', null),
  ('current_client_update_lead_status', 'leads', 'change', 'Updated a lead')
on conflict (action) do update set area = excluded.area, level = excluded.level, label = excluded.label;

alter table public.nxq_enterprise_members add column if not exists display_name text check (length(display_name) between 1 and 80);
-- One login works for one business, so there is never a question which one is meant.
create unique index if not exists nxq_enterprise_members_one_business_idx on public.nxq_enterprise_members(auth_user_id) where status in ('active', 'suspended');

create table if not exists public.client_staff_invites (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  email text not null check (email = lower(btrim(email)) and length(email) between 5 and 254),
  display_name text not null check (length(display_name) between 1 and 80),
  role_key text not null,
  code_hash text not null unique, -- the code itself is shown once and never stored
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  unique (client_id, email)
);
create table if not exists public.client_staff_rules (
  client_id uuid primary key references public.clients(id) on delete cascade,
  require_two_step boolean not null default false,
  updated_at timestamptz not null default now()
);
-- Who did what, for the main account only. Kept 90 days. What was changed, never a customer's details.
create table if not exists public.client_staff_activity (
  id bigint generated always as identity primary key,
  client_id uuid not null references public.clients(id) on delete cascade,
  member_id uuid references public.nxq_enterprise_members(id) on delete set null,
  who text not null,
  what text not null,
  about text,
  created_at timestamptz not null default now()
);
create index if not exists client_staff_activity_client_idx on public.client_staff_activity(client_id, created_at desc);
create index if not exists client_staff_activity_member_idx on public.client_staff_activity(member_id);

alter table public.client_staff_seats enable row level security;
alter table public.client_staff_roles enable row level security;
alter table public.client_staff_actions enable row level security;
alter table public.client_staff_invites enable row level security;
alter table public.client_staff_rules enable row level security;
alter table public.client_staff_activity enable row level security;
revoke all on public.client_staff_seats, public.client_staff_roles, public.client_staff_actions, public.client_staff_invites, public.client_staff_rules, public.client_staff_activity from public, anon, authenticated;

-- ---- Who is asking ----
-- One row for a staff member whose access works right now, no row for everybody else.
-- An account that is also the platform owner's never has staff: working for it would open the owner's side.
create or replace function public.nxq_staff_me()
returns table (member_id uuid, client_id uuid, role_key text, who text, main_login uuid, needs_two_step boolean)
language sql stable security definer set search_path = public as $$
  select m.id, m.client_id, m.role_key, coalesce(m.display_name, 'Staff'), c.auth_user_id,
    coalesce((select r.require_two_step from public.client_staff_rules r where r.client_id = m.client_id), false) and coalesce(auth.jwt()->>'aal', '') <> 'aal2'
  from public.nxq_enterprise_members m
  join public.clients c on c.id = m.client_id and c.auth_user_id is not null and c.cancelled_at is null
  join public.product_family_tiers t on t.id = c.product_tier_id
  join public.client_staff_seats s on s.tier_key = t.tier_key and s.seats > 0
  where m.auth_user_id = auth.uid() and m.status = 'active'
    and not exists (select 1 from public.owner_users o where o.auth_user_id in (c.auth_user_id, m.auth_user_id));
$$;

-- For the read rules below: the business whose rows this person may see in one area, or nothing.
create or replace function public.nxq_staff_client(target_area text)
returns uuid language sql stable security definer set search_path = public as $$
  select me.client_id from public.nxq_staff_me() me
  where not me.needs_two_step and exists (select 1 from public.client_staff_roles r where r.role_key = me.role_key and r.area = target_area);
$$;

-- ---- The one door ----
create or replace function public.staff_do(action text, details jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare
  act text := staff_do.action; given jsonb := coalesce(staff_do.details, '{}'::jsonb);
  me record; rule public.client_staff_actions%rowtype; fn record; fn_id oid; fits integer; answer jsonb; about_value text;
  old_claims text := coalesce(current_setting('request.jwt.claims', true), ''); old_sub text := coalesce(current_setting('request.jwt.claim.sub', true), '');
begin
  if auth.uid() is null or auth.role() <> 'authenticated' then raise insufficient_privilege using message = 'Please sign in.'; end if;
  select * into me from public.nxq_staff_me();
  if not found then raise insufficient_privilege using message = 'This login has no access to a business right now.', hint = 'staff_no_access'; end if;
  if me.needs_two_step then raise insufficient_privilege using message = 'Your business asks for two-step login. Set it up first.', hint = 'staff_two_step'; end if;
  if jsonb_typeof(given) <> 'object' then raise exception 'Details must be an object.'; end if;

  select * into rule from public.client_staff_actions a where a.action = act;
  if rule.action is null then raise insufficient_privilege using message = 'Only the main account can do this.', hint = 'staff_not_allowed'; end if;
  -- An action that is on the list but asks for more than the everyday part of it.
  if act = 'update_my_commerce_order' and given->>'next_fulfillment_status' = 'refunded' then rule.area := 'money'; end if;
  if not exists (select 1 from public.client_staff_roles r where r.role_key = me.role_key and r.area = rule.area and (rule.level = 'see' or r.level = 'change')) then
    raise insufficient_privilege using message = 'Your role cannot do this. Ask the main account.', hint = 'staff_not_allowed';
  end if;
  -- Staff upload product photos only, through the same safety check as the main account.
  if (act = 'nxq_authorize_storage_upload' and (given->>'target_bucket_id' is distinct from 'client-files' or coalesce(given->>'target_object_path', '') not like me.client_id::text || '/store-photos/%' or coalesce(given->>'target_mime_type', '') not like 'image/%'))
     or (act in ('current_client_register_store_photo', 'list_my_store_photos') and given->>'target_purpose' is distinct from 'product')
     or (act in ('nxq_complete_storage_upload_ticket', 'nxq_cancel_storage_upload_ticket') and not exists (
          select 1 from public.nxq_storage_upload_tickets t where t.id::text = given->>'target_ticket_id' and t.client_id = me.client_id and t.object_path like me.client_id::text || '/store-photos/%')) then
    raise insufficient_privilege using message = 'Only the main account can do this.', hint = 'staff_not_allowed';
  end if;

  -- Exactly one function with these argument names, one that checks the business by itself (security definer), or nothing runs.
  select count(*), min(p.oid::bigint)::oid into fits, fn_id from public.nxq_staff_functions(act, given) p;
  if fits <> 1 then raise exception 'This is not available right now.'; end if;
  select coalesce(string_agg(format('%I := x.%I', u.name, u.name), ', '), '') as args, string_agg(format('%I %s', u.name, format_type(u.type, null)), ', ') as cols into fn
    from pg_catalog.pg_proc p cross join lateral unnest(p.proargnames[1:p.pronargs], p.proargtypes::oid[]) u(name, type) where p.oid = fn_id and given ? u.name;

  if rule.label is not null then about_value := public.nxq_staff_about(me.client_id, act, given); end if;

  -- From here to the end of the call the business's own functions see the business. They keep every check they have, and the member stays named in the log below.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', me.main_login, 'role', 'authenticated', 'aal', coalesce(auth.jwt()->>'aal', 'aal1'), 'staff_member', me.member_id)::text, true);
  perform set_config('request.jwt.claim.sub', me.main_login::text, true);
  execute format('select to_jsonb(public.%I(%s))%s', act, fn.args, case when fn.cols is null then '' else format(' from jsonb_to_record($1) as x(%s)', fn.cols) end) into answer using given;
  perform set_config('request.jwt.claims', old_claims, true);
  perform set_config('request.jwt.claim.sub', old_sub, true);

  if rule.level = 'change' and rule.label is not null then
    delete from public.client_staff_activity l where l.client_id = me.client_id and l.created_at < now() - interval '90 days';
    insert into public.client_staff_activity(client_id, member_id, who, what, about) values (me.client_id, me.member_id, me.who, case when rule.area = 'money' and act = 'update_my_commerce_order' then 'Marked an order as refunded' else rule.label end, about_value);
  end if;
  return answer;
end;
$$;

create or replace function public.nxq_staff_functions(target_action text, given jsonb)
returns table (oid oid) language sql stable security definer set search_path = public as $$
  select p.oid from pg_catalog.pg_proc p
  where p.pronamespace = 'public'::regnamespace and p.proname = target_action and p.prokind = 'f' and p.prosecdef and not p.proretset
    and p.prorettype <> 'void'::regtype and p.prorettype <> 'trigger'::regtype
    and not exists (select 1 from jsonb_object_keys(given) k where k <> all (coalesce(p.proargnames[1:p.pronargs], '{}'::text[])))
    and coalesce(p.proargnames[1:p.pronargs - p.pronargdefaults], '{}'::text[]) <@ array(select jsonb_object_keys(given));
$$;

-- The order number or product name for "Who did what". Always looked up inside the business.
create or replace function public.nxq_staff_about(target_client_id uuid, act text, given jsonb)
returns text language plpgsql stable security definer set search_path = public as $$
declare found_text text; wanted text := coalesce(given->>'order_uuid', given->>'product_uuid', given->>'target_product_id', given->>'target_lead_id', given->>'request_id_value', given->>'p_request_id', given->'product_payload'->>'id');
begin
  if given ? 'order_uuid' then select o.order_number into found_text from public.commerce_orders o where o.client_id = target_client_id and o.id::text = wanted;
  elsif given ? 'variant_uuid' or given ? 'target_variant_id' then
    select p.name into found_text from public.commerce_product_variants v join public.commerce_products p on p.id = v.product_id where v.client_id = target_client_id and v.id::text = coalesce(given->>'variant_uuid', given->>'target_variant_id');
  elsif given ? 'target_lead_id' then select l.lead_code into found_text from public.client_leads l where l.client_id = target_client_id and l.id::text = wanted;
  elsif given ? 'request_id_value' or given ? 'p_request_id' then select b.request_code into found_text from public.booking_appointment_requests b where b.client_id = target_client_id and b.id::text = wanted;
  elsif given ? 'category_payload' then found_text := given->'category_payload'->>'name';
  else
    found_text := given->'product_payload'->>'name';
    if found_text is null then select p.name into found_text from public.commerce_products p where p.client_id = target_client_id and p.id::text = wanted; end if;
  end if;
  return nullif(left(btrim(coalesce(found_text, '')), 80), '');
end;
$$;

-- What a signed-in person is on a team: null for everybody who is not staff. The pages use it to show only what works; the door above decides.
create or replace function public.my_staff_access()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare me record;
begin
  if auth.uid() is null then return null; end if;
  select * into me from public.nxq_staff_me();
  if not found then
    return case when exists (select 1 from public.nxq_enterprise_members m where m.auth_user_id = auth.uid() and m.status in ('active', 'suspended')) then jsonb_build_object('paused', true) end;
  end if;
  return jsonb_build_object('paused', false, 'client_id', me.client_id, 'business_name', (select c.business_name from public.clients c where c.id = me.client_id), 'name', me.who, 'role', me.role_key,
    'needs_two_step', me.needs_two_step,
    'areas', (select jsonb_object_agg(r.area, r.level) from public.client_staff_roles r where r.role_key = me.role_key),
    'parts', jsonb_build_object('store', public.client_has_product(me.client_id, 'commerce'), 'booking', public.client_has_product(me.client_id, 'booking'),
      'website', exists (select 1 from public.client_products p where p.client_id = me.client_id and p.status = 'active' and p.product_family_slug in ('business', 'menu', 'property', 'multi-location', 'enterprise-systems'))));
end;
$$;

create or replace function public.staff_leave()
returns boolean language plpgsql security definer set search_path = public as $$
begin
  delete from public.nxq_enterprise_members m where m.auth_user_id = auth.uid();
  return found;
end;
$$;

-- ---- The main account manages its team ----
create or replace function public.nxq_team_client()
returns public.clients language plpgsql security definer set search_path = public as $$
declare c public.clients%rowtype;
begin
  if auth.uid() is null or auth.role() <> 'authenticated' then raise insufficient_privilege using message = 'Please sign in.'; end if;
  select * into c from public.clients where auth_user_id = auth.uid() order by created_at desc limit 1 for update;
  if c.id is null then raise insufficient_privilege using message = 'Only the main account can manage the team.'; end if;
  if exists (select 1 from public.owner_users where auth_user_id = auth.uid()) then raise insufficient_privilege using message = 'An owner account cannot have staff logins.'; end if;
  return c;
end;
$$;

create or replace function public.nxq_team_seats(target_client_id uuid)
returns integer language sql stable security definer set search_path = public as $$
  select coalesce((select s.seats from public.clients c join public.product_family_tiers t on t.id = c.product_tier_id join public.client_staff_seats s on s.tier_key = t.tier_key where c.id = target_client_id), 0);
$$;

create or replace function public.client_team()
returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.clients%rowtype := public.nxq_team_client();
begin
  delete from public.client_staff_invites i where i.client_id = c.id and i.expires_at <= now();
  return jsonb_build_object(
    'seats', public.nxq_team_seats(c.id),
    'require_two_step', coalesce((select r.require_two_step from public.client_staff_rules r where r.client_id = c.id), false),
    'members', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'name', coalesce(m.display_name, 'Staff'), 'email', u.email, 'role', m.role_key, 'status', m.status, 'since', m.created_at,
        'two_step', exists (select 1 from auth.mfa_factors f where f.user_id = m.auth_user_id and f.status::text = 'verified')) order by m.created_at), '[]'::jsonb)
      from public.nxq_enterprise_members m join auth.users u on u.id = m.auth_user_id where m.client_id = c.id and m.status in ('active', 'suspended')),
    'invites', (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'name', i.display_name, 'email', i.email, 'role', i.role_key, 'expires_at', i.expires_at) order by i.created_at), '[]'::jsonb) from public.client_staff_invites i where i.client_id = c.id),
    'activity', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'who', l.who, 'what', l.what, 'about', l.about, 'at', l.created_at) order by l.id desc), '[]'::jsonb)
      from (select * from public.client_staff_activity a where a.client_id = c.id and a.created_at > now() - interval '90 days' order by a.id desc limit 100) l));
end;
$$;

-- Gives back a code once. The main account sends the link themselves; it works for seven days, one time, and only for a login with exactly this email address.
create or replace function public.client_invite_staff(target_email text, target_name text, target_role text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.clients%rowtype := public.nxq_team_client(); mail text := lower(btrim(coalesce(target_email, ''))); called text := btrim(coalesce(target_name, '')); seats integer; used integer; code text; ends timestamptz := now() + interval '7 days';
begin
  seats := public.nxq_team_seats(c.id);
  if seats = 0 then raise exception 'Staff logins are not part of your plan yet.'; end if;
  if c.cancelled_at is not null or c.billing_status::text not in ('active', 'past_due') then raise exception 'Your plan must be active to add staff.'; end if;
  if mail !~ '^[^@\s<>",;]+@[^@\s<>",;]+\.[^@\s<>",;]{2,}$' or length(mail) > 254 then raise exception 'Type a full email address.'; end if;
  if length(called) not between 1 and 80 or called ~ '[<>]' then raise exception 'Type a name of up to 80 characters, without < or >.'; end if;
  if not exists (select 1 from public.client_staff_roles r where r.role_key = target_role) then raise exception 'Choose a role.'; end if;
  if exists (select 1 from public.nxq_enterprise_members m join auth.users u on u.id = m.auth_user_id where m.client_id = c.id and m.status in ('active', 'suspended') and lower(u.email) = mail) then raise exception 'This person is already on your team.'; end if;
  if exists (select 1 from auth.users u where u.id = c.auth_user_id and lower(u.email) = mail) then raise exception 'That is your own login.'; end if;
  delete from public.client_staff_invites i where i.client_id = c.id and (i.expires_at <= now() or i.email = mail);
  select (select count(*) from public.nxq_enterprise_members m where m.client_id = c.id and m.status in ('active', 'suspended')) + (select count(*) from public.client_staff_invites i where i.client_id = c.id) into used;
  if used >= seats then raise exception 'All staff logins of your plan are in use.'; end if;
  code := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  insert into public.client_staff_invites(client_id, email, display_name, role_key, code_hash, expires_at) values (c.id, mail, called, target_role, encode(extensions.digest(code, 'sha256'), 'hex'), ends);
  return jsonb_build_object('code', code, 'expires_at', ends);
end;
$$;

create or replace function public.client_cancel_staff_invite(target_invite_id uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare c public.clients%rowtype := public.nxq_team_client();
begin
  delete from public.client_staff_invites i where i.id = target_invite_id and i.client_id = c.id;
  return found;
end;
$$;

create or replace function public.client_change_staff(target_member_id uuid, target_role text default null, target_paused boolean default null)
returns boolean language plpgsql security definer set search_path = public as $$
declare c public.clients%rowtype := public.nxq_team_client();
begin
  if target_role is not null and not exists (select 1 from public.client_staff_roles r where r.role_key = target_role) then raise exception 'Choose a role.'; end if;
  update public.nxq_enterprise_members m set role_key = coalesce(target_role, m.role_key), status = case when target_paused is null then m.status when target_paused then 'suspended' else 'active' end, updated_at = now()
   where m.id = target_member_id and m.client_id = c.id and m.status in ('active', 'suspended');
  if not found then raise exception 'This person is not on your team any more.'; end if;
  return true;
end;
$$;

-- Works from the next click on: every request looks the member up again.
create or replace function public.client_remove_staff(target_member_id uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare c public.clients%rowtype := public.nxq_team_client();
begin
  delete from public.nxq_enterprise_members m where m.id = target_member_id and m.client_id = c.id;
  return found;
end;
$$;

create or replace function public.client_set_staff_two_step(target_on boolean)
returns boolean language plpgsql security definer set search_path = public as $$
declare c public.clients%rowtype := public.nxq_team_client();
begin
  insert into public.client_staff_rules(client_id, require_two_step) values (c.id, coalesce(target_on, false)) on conflict (client_id) do update set require_two_step = excluded.require_two_step, updated_at = now();
  return coalesce(target_on, false);
end;
$$;

-- ---- The invited person ----
create or replace function public.accept_staff_invite(target_code text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare i public.client_staff_invites%rowtype; my_email text; c public.clients%rowtype;
begin
  if auth.uid() is null or auth.role() <> 'authenticated' then raise insufficient_privilege using message = 'Please sign in.'; end if;
  select lower(u.email) into my_email from auth.users u where u.id = auth.uid() and u.email_confirmed_at is not null;
  if my_email is null then raise exception 'Confirm your email address first.'; end if;
  select * into i from public.client_staff_invites where code_hash = encode(extensions.digest(coalesce(target_code, ''), 'sha256'), 'hex') and expires_at > now();
  if i.id is null then raise exception 'This invitation has run out or was already used. Ask for a new one.'; end if;
  if i.email <> my_email then raise exception 'This invitation was made for another email address.'; end if;
  select * into c from public.clients where id = i.client_id for update; -- one at a time per business, so the number of logins holds
  delete from public.client_staff_invites where id = i.id; -- used up, also when two tabs try it at once
  if not found then raise exception 'This invitation has run out or was already used. Ask for a new one.'; end if;
  if exists (select 1 from public.owner_users where auth_user_id = auth.uid()) or exists (select 1 from public.clients where auth_user_id = auth.uid()) then raise exception 'This login already has a business of its own. Ask for an invitation to another email address.'; end if;
  if exists (select 1 from public.nxq_enterprise_members m where m.auth_user_id = auth.uid() and m.status in ('active', 'suspended')) then raise exception 'This login is already on a team. Leave that team first.'; end if;
  if (select count(*) from public.nxq_enterprise_members m where m.client_id = i.client_id and m.status in ('active', 'suspended')) >= public.nxq_team_seats(i.client_id) then raise exception 'This team has no free login any more. Ask the main account.'; end if;
  insert into public.nxq_enterprise_members(client_id, auth_user_id, role_key, status, display_name) values (i.client_id, auth.uid(), i.role_key, 'active', i.display_name)
  on conflict (client_id, auth_user_id) do update set role_key = excluded.role_key, status = 'active', display_name = excluded.display_name, updated_at = now();
  return jsonb_build_object('business_name', c.business_name);
end;
$$;

-- ---- The owner: how many staff logins each plan gets ----
create or replace function public.owner_staff_seats()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not exists (select 1 from public.owner_users where auth_user_id = auth.uid()) then raise exception 'Owner access required.'; end if;
  return jsonb_build_object(
    'plans', (select jsonb_agg(jsonb_build_object('tier', s.tier_key, 'seats', s.seats) order by array_position(array['starter', 'growth', 'intelligence', 'enterprise'], s.tier_key)) from public.client_staff_seats s),
    'in_use', (select count(*) from public.nxq_enterprise_members m where m.status in ('active', 'suspended')), 'businesses', (select count(distinct m.client_id) from public.nxq_enterprise_members m where m.status in ('active', 'suspended')));
end;
$$;

create or replace function public.owner_save_staff_seats(plans jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare item jsonb;
begin
  if not exists (select 1 from public.owner_users where auth_user_id = auth.uid()) then raise exception 'Owner access required.'; end if;
  if jsonb_typeof(plans) is distinct from 'array' then raise exception 'Send one line for each plan.'; end if;
  for item in select value from jsonb_array_elements(plans) loop
    if coalesce(item->>'seats', '') !~ '^\d{1,3}$' then raise exception 'Type a whole number for each plan.'; end if;
    update public.client_staff_seats s set seats = (item->>'seats')::integer, updated_at = now() where s.tier_key = item->>'tier';
    if not found then raise exception 'Unknown plan.'; end if;
  end loop;
  return public.owner_staff_seats();
end;
$$;

-- ---- Rights ----
revoke all on function public.nxq_staff_me(), public.nxq_staff_client(text), public.nxq_staff_functions(text, jsonb), public.nxq_staff_about(uuid, text, jsonb), public.nxq_team_client(), public.nxq_team_seats(uuid),
  public.staff_do(text, jsonb), public.my_staff_access(), public.staff_leave(), public.client_team(), public.client_invite_staff(text, text, text), public.client_cancel_staff_invite(uuid),
  public.client_change_staff(uuid, text, boolean), public.client_remove_staff(uuid), public.client_set_staff_two_step(boolean), public.accept_staff_invite(text), public.owner_staff_seats(), public.owner_save_staff_seats(jsonb)
  from public, anon, authenticated;
grant execute on function public.nxq_staff_client(text), public.staff_do(text, jsonb), public.my_staff_access(), public.staff_leave(), public.client_team(), public.client_invite_staff(text, text, text), public.client_cancel_staff_invite(uuid),
  public.client_change_staff(uuid, text, boolean), public.client_remove_staff(uuid), public.client_set_staff_two_step(boolean), public.accept_staff_invite(text), public.owner_staff_seats(), public.owner_save_staff_seats(jsonb)
  to authenticated;

-- ---- Pages that read a table directly: read only, own business, right role ----
drop policy if exists staff_read_orders on public.commerce_orders;
create policy staff_read_orders on public.commerce_orders for select to authenticated using (client_id = (select public.nxq_staff_client('orders')));
drop policy if exists staff_read_appointments on public.booking_confirmed_appointments;
create policy staff_read_appointments on public.booking_confirmed_appointments for select to authenticated using (client_id = (select public.nxq_staff_client('bookings')));
drop policy if exists staff_read_monthly_reports on public.website_monthly_reports;
create policy staff_read_monthly_reports on public.website_monthly_reports for select to authenticated using (client_id = (select public.nxq_staff_client('reports')));
drop policy if exists staff_read_maintenance_plans on public.website_maintenance_plans;
create policy staff_read_maintenance_plans on public.website_maintenance_plans for select to authenticated using (client_id = (select public.nxq_staff_client('reports')));
drop policy if exists staff_read_recommendations on public.client_improvement_recommendations;
create policy staff_read_recommendations on public.client_improvement_recommendations for select to authenticated using (client_id = (select public.nxq_staff_client('reports')));

-- A staff member's product photo goes into the business's private folder with the pass staff_do() gave them, and is checked like every other upload.
create or replace function public.nxq_staff_photo_pass(target_path text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.nxq_staff_me() me join public.client_staff_roles r on r.role_key = me.role_key and r.area = 'products' and r.level = 'change'
    join public.nxq_storage_upload_tickets t on t.client_id = me.client_id and t.bucket_id = 'client-files' and t.object_path = target_path and t.status = 'issued' and t.expires_at > now()
    where not me.needs_two_step and target_path like me.client_id::text || '/store-photos/%');
$$;
revoke all on function public.nxq_staff_photo_pass(text) from public, anon, authenticated;
grant execute on function public.nxq_staff_photo_pass(text) to authenticated;
drop policy if exists staff_add_product_photos on storage.objects;
create policy staff_add_product_photos on storage.objects for insert to authenticated with check (bucket_id = 'client-files' and public.nxq_staff_photo_pass(name));
